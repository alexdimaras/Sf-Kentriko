'use strict';
// The program's data in the shared database (SFK_DATABASE_URL — Supabase): the live copy, the one source of truth.
// The same contract as lib/cloudsave.js (GitHub), which it replaces as the live copy:
//  • at start, before anything is answered, every data file is brought from the database to the program's folder;
//  • afterwards every file that changed (size / time on disk) is written back — over the version it was read at
//    (optimistic locking): if somebody else wrote it in between, nothing is overwritten and the screen says so;
//  • nothing is ever written before the data was read (a half-empty start must never replace the real data);
//  • the very first time, with an empty database, the data is brought once from GitHub (where it was kept until now);
//  • GitHub stays as a daily compressed copy (backup), when it is set (SFK_GITHUB_DATA / SFK_GITHUB_TOKEN).
const fs = require('fs');
const path = require('path');
const store = require('./store');
const db = require('./db');

const URL_ = String(process.env.SFK_DATABASE_URL || '').trim();
// kept in the database although the daily copies on a PC leave them out (as in the GitHub copy)
const KEEP = ['sessions', 'enrich-cache', 'types', 'accents', 'catalog-meta'];
// (25/12, B223) worked out again by every start in ~2′ from the data that is here: never in the database (a quarter of all
//  that was written to it — 40 MB each time anything changed)
const DERIVED = /^derived-/i;
// (25/12, B223) what the program finds by itself and can find again (research, prices, photos, catalogs of others): big files
//  that change all day while research runs. They stay on this PC's disk at every change; the database gets them now and then.
//  Everything else — a decision, a setting, a person's change, our products — goes there as before (30″ … 15′).
//  (match-checks, ai-hard, photo-checks, supplier-candidates hold a person's answers too: never in this list — test/outage.js)
const FOUND = /^(web-codes|web-trace-[\w-]+|market|market-changes|price-history|photo-(hashes|vision)|research-hosts|engine-stats|catalog-(health|trust)|events|ai-(log|findings|cache)|comp-[\w-]+|site-profile-[\w-]+|coord-jobs)\.json$/i;
const COMP = /^comp-[a-z0-9-]+$/i;
const NAME_OK = /^[a-z0-9][a-z0-9._-]{0,80}\.json$/i;
const EVERY = Math.max(10, Number(process.env.SFK_DB_SECONDS) || 30) * 1000;

const state = { enabled: !!URL_, where: 'βάση δεδομένων', loadedAt: null, savedAt: null, error: '', pending: false, waiting: 0, room: null, pruned: 0, blocked: false, away: false, detail: '', files: 0, size: 0, sent: 0, sentSize: 0, conflicts: [], backupAt: null };
const known = new Map(); // 'name.json' → { version, size, mtimeMs }
let pool = null, restored = false, saving = null, changes = 0;

// (null = not there · { unknown } = the disk does not say now, e.g. held by the antivirus: never taken for «not there»)
async function statOf(f) { try { const s = await fs.promises.stat(path.join(store.dir(), f)); return { size: s.size, mtimeMs: s.mtimeMs }; } catch (e) { return e.code === 'ENOENT' ? null : { unknown: true, size: 0, mtimeMs: 0 }; } }
const tell = (severity, code, message) => { try { require('./events').record({ severity, service: 'db', code, message }); } catch (_) { /* fine */ } };
/** The database's bytes into the program's folder: whole or not at all (a file held for a moment on Windows: tried again). */
async function bring(p, f) {
  let r = null;
  for (let i = 0; ; i++) {
    try { r = await db.docGetRaw(p, f); break; } catch (e) { if (i >= 2) throw e; await new Promise((x) => setTimeout(x, 2000 * (i + 1))); }
  }
  if (!r) return null;
  store.putFile(path.join(store.dir(), f), r.buf);
  const st = await statOf(f);
  known.set(f, { version: r.version, size: st.size, mtimeMs: st.mtimeMs });
  return r;
}
const keepNames = () => { let extra = []; try { extra = fs.readdirSync(store.dir()).filter((f) => f.endsWith('.json') && COMP.test(f.slice(0, -5))).map((f) => f.slice(0, -5)); } catch (_) { /* none */ } return KEEP.concat(extra); };

// (25/12, B218) one connection at a time, and after a failure a pause (4″ … 5′) before the next try: many parts of the
//  program ask for it, and Supabase closes the door for longer when it is asked again and again
//  (B222: a database that is only silent — a cut line, a sleeping project — is asked every 30″; nothing is refused there)
let connecting = null;
const cool = { until: 0, fails: 0, error: '' };
async function getPool(force) {
  if (pool) return pool;
  if (connecting) return connecting;
  if (!force && cool.until > Date.now()) throw Object.assign(new Error(cool.error), { code: 'DB_DOWN' });
  connecting = db.connect(URL_).then((p) => {
    pool = p; Object.assign(cool, { until: 0, fails: 0, error: '' });
    if (state.blocked && !recovering) setImmediate(() => recoverNow()); // (B222: the queue found it — the saving goes on with it, not up to 5′ later)
    return p;
  }, (e) => { cool.fails++; cool.until = Date.now() + (db.refused(e) ? db.waitOf(cool.fails) : Math.min(30000, db.waitOf(cool.fails))); cool.error = String(e.message || e).slice(0, 200); throw e; }).finally(() => { connecting = null; });
  return connecting;
}

/** At start: every data file from the database (or, the first time, from GitHub, and then into the database). */
async function restore() {
  if (!state.enabled) return null;
  for (let i = 0; ; i++) {
    try { const out = await restoreOnce(); restored = true; return out; } catch (e) {
      if (i >= 4) {
        state.blocked = true; state.blockedAt = Date.now();
        failed(e);
        recoverLater();
        throw e;
      }
      await new Promise((x) => setTimeout(x, (Number(process.env.SFK_DB_RESTORE_WAIT_MS) || 3000) * (i + 1)));
    }
  }
}
async function restoreOnce(o) {
  const keepAfter = (o && o.keepAfter) || 0; // (recovery: a file changed here since then stays as it is here)
  const t0 = Date.now();
  const p = await getPool(true);
  // (25/12, B222) the program is running: what waits in memory for its turn (store.writeSoon) goes to the disk first —
  //  «forgetAll» below threw it away, and the person's last change with it
  if (keepAfter) store.flushSoon();
  const list = (await db.docList(p)).filter((d) => NAME_OK.test(d.name));
  // a restore from a dated copy of GitHub (SFK_RESTORE_FROM=backup-YYYY-MM-DD), once: it replaces what the database holds
  const gh0 = require('./cloudsave');
  if (gh0.RESTORE_FROM && gh0.status().enabled) {
    const mark = list.find((d) => d.name === 'restore-mark.json') ? JSON.parse((await db.docGet(p, 'restore-mark.json')).text || '{}') : {};
    if (mark.from !== gh0.RESTORE_FROM) {
      const r = await gh0.restoreFrom(gh0.RESTORE_FROM);
      if (!r || !r.files) throw new Error('Το αντίγραφο ' + gh0.RESTORE_FROM + ' δεν βρέθηκε ή είναι άδειο.');
      store.forgetAll();
      store.write('restore-mark', { from: gh0.RESTORE_FROM, at: new Date().toISOString() });
      // every file is written over the database's version at the next save
      for (const d of list) known.set(d.name, { version: d.version, size: -1, mtimeMs: -1 });
      console.log(`Database: restored from ${gh0.RESTORE_FROM} (${r.files} files); written into the database now.`);
      state.loadedAt = new Date().toISOString(); state.pending = true; changes++;
      return { files: r.files, restoredFrom: gh0.RESTORE_FROM };
    }
  }
  if (!list.length) {
    // the first time: what was kept in GitHub until now comes over once
    const gh = require('./cloudsave');
    let from = null;
    if (gh.status().enabled) { from = await gh.restore(); console.log(`Database: first start — ${from && from.files ? from.files + ' files brought from GitHub' : 'nothing in GitHub either'}.`); }
    state.loadedAt = new Date().toISOString();
    state.pending = true; changes++;
    return { files: 0, first: true, fromGithub: from ? from.files || 0 : 0 };
  }
  // (2/12 [CRIT] «η αποθήκευση είναι σταματημένη: statement timeout») every start brought ALL the files (~100 MB) from the
  // database — the shop's PC has them on its own disk already; one slow answer stopped every save until the next restart.
  // Now a file is brought only when the database holds ANOTHER version than the one this folder was last in step with
  // (remembered in «.pg-known», next to the data); a file changed here since then keeps the local copy (it is written to
  // the database at the next save, over the version it was based on). Each file is asked up to 3 times.
  const pk = loadKnown();
  // (23/12) a power cut can leave a file of this folder as zeros or half — with the same size and time it had. It looked
  //  like «changed here» (or «the same») and was written over the good one of the database. Every file is looked at once
  //  before it is trusted: a damaged one is replaced by the database's.
  const damaged = new Set((await store.scan()).map((x) => x + '.json'));
  let size = 0, skipped = 0, n = 0;
  state.restoring = { done: 0, of: list.length };
  for (const [f, k] of Object.entries(pk)) if (k && k.at > (lastSent.get(f) || 0)) lastSent.set(f, k.at); // (a restart does not send everything big again)
  for (const d of list) {
    state.restoring.done = n++;
    if (DERIVED.test(d.name)) { skipped++; continue; } // (of an older version of the program: made again here)
    const was = pk[d.name], bad = damaged.has(d.name), st0 = bad ? null : await statOf(d.name);
    if (bad) { try { fs.copyFileSync(path.join(store.dir(), d.name), path.join(store.dir(), d.name + '.broken-' + Date.now())); } catch (_) { /* fine */ } }
    if (keepAfter && st0 && st0.mtimeMs >= keepAfter) { known.set(d.name, { version: d.version, size: -1, mtimeMs: -1 }); skipped++; continue; }
    // (2/12 «κάνει ώρα όταν ανοίγω») the first start after this change has no «.pg-known» yet: a local file of exactly the
    // size the database keeps for it is the same file (saved / brought here before) — not brought again
    if (!was && st0 && Number(d.size) > 0 && st0.size === Number(d.size)) { known.set(d.name, { version: d.version, size: st0.size, mtimeMs: st0.mtimeMs }); skipped++; continue; }
    if (was && st0 && was.version === d.version) {
      known.set(d.name, (was.size === st0.size && was.mtimeMs === st0.mtimeMs) ? { version: d.version, size: st0.size, mtimeMs: st0.mtimeMs } : { version: d.version, size: -1, mtimeMs: -1 });
      skipped++;
      continue;
    }
    const r = await bring(p, d.name);
    if (!r) continue;
    if (bad) tell('error', 'DATA_REPAIRED', `Το αρχείο δεδομένων «${d.name.replace(/\.json$/, '')}» ήταν χαλασμένο σε αυτόν τον υπολογιστή (διακοπή ρεύματος ή δίσκος) και επανήλθε από τη βάση.`);
    size += r.buf.length;
  }
  if (keepAfter) store.flushSoon(); // (B222: a change made while it was being read, still in memory)
  store.forgetAll();
  state.loadedAt = new Date().toISOString();
  state.files = list.length; state.size = size; state.restoring = null;
  saveKnown();
  return { files: list.length, size, skipped, ms: Date.now() - t0 };
}
/**
 * (2/12 [CRIT]) the reading failed at the start: before, nothing was saved until the next restart (hours). Now it is tried
 * again every 5′; what this program changed meanwhile is kept (never replaced by the database's older copy) and saved.
 */
let recoverT = null, recovering = null;
/** What the screens say while the database is away: its reason, and that nothing is lost. */
function failed(e) {
  state.away = db.isDown(e); state.detail = String((e && e.message) || e).slice(0, 200);
  state.error = `Η βάση (Supabase) ${db.whyDown(e)}.`;
}
function recoverLater() {
  if (recoverT) return;
  recoverT = setTimeout(() => { recoverT = null; recoverNow(); }, Number(process.env.SFK_DB_RECOVER_MS) || 5 * 60000);
  if (recoverT.unref) recoverT.unref();
}
/**
 * (25/12, B222) The reading again now: every 5′, when a person presses «Ξανά» (it showed the old error without asking
 * the database at all) and the moment the queue finds the database. One at a time. → true: read, and everything saved
 */
function recoverNow() {
  if (recovering) return recovering;
  clearTimeout(recoverT); recoverT = null;
  recovering = (async () => {
    try {
      db.wake(pool);
      await restoreOnce({ keepAfter: state.blockedAt || Date.now() });
      Object.assign(state, { blocked: false, away: false, detail: '', error: '', restoring: null, recoveredAt: new Date().toISOString() });
      restored = true;
    } catch (e) { state.restoring = null; failed(e); console.error('database:', e.message); recoverLater(); return false; }
    console.log('Database: διαβάστηκε τώρα — η αποθήκευση συνεχίζει.');
    tell('info', 'DB_READ_AGAIN', 'Η βάση διαβάστηκε ξανά: ό,τι άλλαξε στο μεταξύ σε αυτόν τον υπολογιστή αποθηκεύεται εκεί.');
    changes++;
    const r = await save('ανάκαμψη', { force: true });
    return !(r && r.error);
  })().finally(() => { recovering = null; });
  return recovering;
}
const KNOWN_FILE = () => path.join(store.dir(), '.pg-known');
function loadKnown() { try { const o = JSON.parse(fs.readFileSync(KNOWN_FILE(), 'utf8')); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } }
// (9/12) a file waiting to be written to the database (size -1: changed here since that version) is remembered too —
//  before, it was left out of «.pg-known», and if the program closed before its turn the next start took the database's
//  older copy over the change of this PC (seen as a risk with «Τερματισμός» at once; it was there with a crash too)
function saveKnown() { try { const o = {}; for (const [k, v] of known) if (v && (v.size >= 0 || (v.size === -1 && v.version > 0))) o[k] = lastSent.has(k) ? Object.assign({}, v, { at: lastSent.get(k) }) : v; fs.writeFileSync(KNOWN_FILE(), JSON.stringify(o)); } catch (_) { /* the next save tries again */ } }

const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);
/** A data file of this folder is damaged / gone while the program runs: from memory when it is there, else from the database. */
async function mend(p, f, what) {
  const name = f.replace(/\.json$/, '');
  if (store.loaded(name) && store.exists(name)) { store.write(name, store.read(name, null)); tell('warn', 'DATA_REPAIRED', `Το αρχείο δεδομένων «${name}» ${what === 'έλειπε' ? 'έλειπε από τον δίσκο (πιθανό: καραντίνα antivirus)' : 'ήταν χαλασμένο στον δίσκο'}· γράφτηκε ξανά από τη μνήμη.`); return; }
  const back = await bring(p, f);
  if (back) { store.forget(name); tell('warn', 'DATA_BROUGHT_BACK', `Το αρχείο δεδομένων «${name}» ${what === 'έλειπε' ? 'έλειπε από τον δίσκο (πιθανό: καραντίνα antivirus)' : 'ήταν χαλασμένο στον δίσκο'}· επανήλθε από τη βάση.`); } else known.delete(f);
}
/** Write back what changed since the last time (nothing is sent when nothing changed). */
// Large files are paced to avoid repeated full uploads while research is running; small changes save immediately.
const lastSent = new Map();
let knownDirty = false;
function gapOf(f, size) {
  if (FOUND.test(f)) return size >= 2e6 ? 3 * 3600e3 : size >= 3e5 ? 3600e3 : 15 * 60000;
  return size >= 2e6 ? 15 * 60000 : size >= 3e5 ? 5 * 60000 : 0;
}
function due(f, size, force) {
  // (almost full: only what a person decided; what can be found again waits on this PC, whoever asks)
  if (state.room && state.room.level === 'crit' && FOUND.test(f)) return false;
  if (force) return true;
  const gap = gapOf(f, size);
  return !gap || Date.now() - (lastSent.get(f) || 0) >= gap;
}
const ASKED = /χειροκίνητα|αυτοεπισκευή/; // (a person's «Ξανά» / the repair: a real try now, whatever the pause)
function save(reason, opts) {
  if (state.enabled && state.blocked && ASKED.test(String(reason || ''))) return recoverNow().then((ok) => (ok ? { saved: true, sent: state.sent } : { error: state.error }));
  if (!state.enabled || state.blocked || !restored) return Promise.resolve(null);
  if (ASKED.test(String(reason || ''))) db.wake(pool);
  const force = /χειροκίνητα/.test(String(reason || ''));
  // (what a person decided goes at once — also after an outage; what the program found, at its own time)
  const soon = force || !!(opts && opts.force) || /τέλος|αυτοεπισκευή|ανάκληση/.test(String(reason || ''));
  if (saving) return saving;
  const at = changes;
  saving = (async () => {
    const p = await getPool();
    const names = store.dataFiles(keepNames()).filter((f) => NAME_OK.test(f) && !DERIVED.test(f));
    let sent = 0, sentSize = 0, later = false, waiting = 0;
    const conflicts = [];
    for (const f of names) {
      const st = await statOf(f);
      if (!st || st.unknown) continue;
      const k = known.get(f);
      if (k && k.size === st.size && k.mtimeMs === st.mtimeMs) continue;
      if (state.conflicts.includes(f)) continue; // somebody else changed it: not overwritten (see below)
      if (!due(f, st.size, FOUND.test(f) ? force : soon)) { if (FOUND.test(f)) waiting++; else later = true; continue; }
      try {
        const buf = await fs.promises.readFile(path.join(store.dir(), f));
        // (23/12) a damaged file never goes to the database: written again from memory when the program has it, else
        //  brought back from the database (the good copy is there)
        if (!store.whole(buf)) { await mend(p, f, 'χαλασμένο'); continue; }
        const r = await db.docPutRaw(p, f, buf, k ? k.version : 0, reason || '');
        known.set(f, { version: r.version, size: st.size, mtimeMs: st.mtimeMs });
        lastSent.set(f, Date.now());
        knownDirty = true;
        sent++; sentSize += r.gz;
      } catch (e) {
        if (LOCKED.has(e.code)) { later = true; continue; } // (held for a moment by another program: at the next round)
        if (!e.conflict) throw e;
        // written by another program in between: kept as it is in the database; this copy is not written over it
        conflicts.push(f);
        console.error('database: ' + e.message);
        try { require('./events').record({ severity: 'error', service: 'db', code: 'DB_CONFLICT', message: e.message }); } catch (_) { /* fine */ }
      }
    }
    // (23/12) a file that is not in the folder any more NEVER leaves the database: the program never removes a data file
    //  (a removed competitor's is emptied, lib/compcat.js) — one that is gone was taken by something else (the antivirus'
    //  quarantine, a hand). Before, the database's good copy was deleted within 30″. Now it comes back.
    for (const f of [...known.keys()]) if (!DERIVED.test(f) && !names.includes(f) && !await statOf(f)) await mend(p, f, 'έλειπε');
    if (conflicts.length) { state.conflicts = [...new Set(state.conflicts.concat(conflicts))]; state.error = `Δεν γράφτηκαν ${conflicts.length} αρχεία: άλλαξαν στο μεταξύ από άλλο πρόγραμμα (${conflicts.slice(0, 3).join(', ')}). Κάνε επανεκκίνηση για να φορτωθούν τα νεότερα.`; }
    else state.error = '';
    state.away = false; state.detail = '';
    state.savedAt = new Date().toISOString();
    state.files = known.size; state.sent = sent; state.sentSize = sentSize;
    state.pending = changes !== at || later;
    state.waiting = waiting; // (found by the program, on this PC's disk: their turn comes)
    return { saved: true, files: known.size, sent, size: sentSize, later };
  })().catch((e) => { failed(e); state.pending = true; console.error('database save:', e.message); try { require('./events').record({ severity: 'error', service: 'db', code: 'DB_SAVE_FAILED', message: e.message }); } catch (_) { /* fine */ } return { error: state.error }; })
    .finally(() => { saving = null; if (knownDirty) { knownDirty = false; saveKnown(); } });
  return saving;
}

/** After the start: save after changes (every 30 s at most), and a daily copy to GitHub when it is set. */
let daily = null;
/** The daily copy to GitHub now (a safe self-repair when the last one is old): → { ok, error } */
async function backupNow() {
  const gh = require('./cloudsave');
  if (!gh.status().enabled) return { ok: false, error: 'Δεν έχει ρυθμιστεί αντίγραφο στο GitHub.' };
  if (!restored) return { ok: false, error: 'Τα δεδομένα δεν έχουν διαβαστεί ακόμα.' };
  gh.backupOnly();
  const r = await gh.save('ημερήσιο αντίγραφο (αυτοεπισκευή)');
  if (r && !r.error) { state.backupAt = new Date().toISOString(); require('./health').backupDone(state.backupAt); return { ok: true }; }
  return { ok: false, error: (r && r.error) || 'άγνωστο' };
}
/** (25/12, B223) every hour: old finished jobs leave the database, and how full it is is known BEFORE it stops taking writes. */
let roomTold = '';
async function tidy() {
  if (!state.enabled || state.blocked || !restored) return null;
  const p = await getPool();
  if (db.resting(p)) return null;
  const n = await db.pruneJobs(p);
  state.pruned += n;
  if (n) tell('info', 'DB_TIDY', `Η βάση καθάρισε ${n} παλιές τελειωμένες εργασίες (μένουν οι τελευταίες 300 και ό,τι είναι ως 3 ημερών).`);
  const r = state.room = await db.room(p);
  if (r.level !== 'ok' && r.level !== roomTold) tell(r.level === 'crit' ? 'error' : 'warn', 'DB_ROOM', `Η βάση γεμίζει: ${r.dataMB} MB δεδομένα από ${r.limitMB}${r.walMB != null ? ` · ${r.dataMB + r.walMB} MB στον δίσκο από ${r.diskMB}` : ''}.${r.level === 'crit' ? ' Μόνο αποφάσεις, ρυθμίσεις και προϊόντα γράφονται εκεί· τα ευρήματα της έρευνας μένουν σε αυτόν τον υπολογιστή.' : ''}`);
  roomTold = r.level;
  return { pruned: n, room: r };
}
function start() {
  if (!state.enabled) return;
  store.onWrite((name) => { if (name !== 'sessions') { changes++; state.pending = true; } });
  // (25/12) while the database is being left alone (it refused), nothing is sent: what changed waits, on this PC's disk
  setInterval(() => { if ((state.pending || state.waiting) && !db.resting(pool)) save('αλλαγές'); }, EVERY).unref();
  setTimeout(() => tidy().catch(() => {}), 3 * 60000).unref();
  setInterval(() => tidy().catch(() => {}), 60 * 60000).unref();
  setInterval(() => save('συνδέσεις'), 60 * 60000).unref();
  const gh = require('./cloudsave');
  if (gh.status().enabled) {
    daily = async () => {
      // (the time of the last good copy is kept in the data: a restart does not make one more, nor forget it)
      if (!state.backupAt) { const m = store.read('backup-meta', null); if (m && m.at) state.backupAt = m.at; }
      const last = state.backupAt ? new Date(state.backupAt).getTime() : 0;
      if (Date.now() - last < 23 * 36e5 || !restored) return;
      gh.backupOnly();
      const r = await gh.save('ημερήσιο αντίγραφο');
      if (r && !r.error) { state.backupAt = new Date().toISOString(); require('./health').backupDone(state.backupAt); }
    };
    setTimeout(daily, 10 * 60000).unref();
    setInterval(daily, 60 * 60000).unref();
  }
}

function status() { return Object.assign({}, state, { tls: require('./db').tlsMode() }); }
/** (9/12) the save on its way now (null: none) — «Τερματισμός» lets it end for a moment, never starts a full one */
function inFlight() { return saving; }
/**
 * (9/12) «Τερματισμός» at once: what was written to the database so far is remembered in «.pg-known» now. Every file that
 * changed on this PC since then stays on its disk and goes to the database at the next start (restoreOnce keeps a local
 * change over the version it was based on) — nothing waits for the network, nothing is lost.
 */
function flushKnown() { if (!restored) return; knownDirty = false; saveKnown(); }
/** The shared database's pool (the coordinator and the audit log use the same one). */
function poolNow() { return state.enabled ? getPool() : Promise.resolve(null); }

/** Tests only: as a new start (no connection yet). */
async function _again() { const p = pool; pool = null; restored = false; Object.assign(cool, { until: 0, fails: 0, error: '' }); if (p) await p.end().catch(() => {}); }

module.exports = { _again, tidy, gapOf, _state: state, _restoreOnce: (o) => restoreOnce(o), _known: known, recoverLater, restore, save, start, status, inFlight, flushKnown, poolNow, backupNow, KEEP };
