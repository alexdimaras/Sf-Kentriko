'use strict';
// SF Κέντρο — the health of the system, proved by real checks (audit 23/11): never green only because no error was
// written down. Four levels:
//   ok       — a real check passed lately (the database answered and a test write was read back, …)
//   warn     — it works with limits or old data (an old backup, one search engine paused, a catalog read in part)
//   crit     — a needed part fails or data may be lost (database not answering / not writing, a save conflict)
//   unknown  — no recent check: said so, never shown as fine
// probe() runs the checks (the database, the backup, the queue) — every 15 minutes by itself and with «Έλεγχος όλων»;
// view() puts the last results together, with when each was checked. Nothing here changes any data of the shops.
const store = require('./store');

const FRESH_MS = 30 * 60000;           // a check older than this is «unknown» again
const PROBE_DOC = '_health-probe';     // (no «.json»: never brought to the data folder, never in the backup)
const last = {};                       // id → { level, text, at, ms, evidence }

function set(id, level, text, evidence, ms) {
  const before = last[id] && last[id].level;
  last[id] = { level, text, at: new Date().toISOString(), ms: ms || 0, evidence: evidence || null };
  // a change of level is an event (worse: warn / error; back to ok: info) — not every check
  if (before !== level && (level === 'warn' || level === 'crit' || (before && before !== 'unknown' && level === 'ok'))) {
    try { require('./events').record({ severity: level === 'crit' ? 'error' : level === 'warn' ? 'warn' : 'info', service: id === 'db' || id === 'save' ? 'db' : id === 'backup' ? 'backup' : id === 'queue' ? 'queue' : 'health', code: 'HEALTH_' + id.toUpperCase() + '_' + level.toUpperCase(), message: text }); } catch (_) { /* fine */ }
  }
  return last[id];
}

/** The database: it answers (SELECT 1), a test document is written and read back, its size against the free plan. */
async function probeDb(pool) {
  if (!pool) return set('db', 'unknown', 'Δεν χρησιμοποιείται βάση δεδομένων (τα δεδομένα είναι σε αρχεία).');
  const db = require('./db');
  const t0 = Date.now();
  // (3/12) how full the pool was at the moment of the check: a slow «ping» with others waiting is the line, not the base
  const busy = { waiting: pool.waitingCount || 0, inUse: Math.max(0, (pool.totalCount || 0) - (pool.idleCount || 0)), max: (pool.options && pool.options.max) || 0 };
  try {
    await pool.query('SELECT 1');
    const ping = Date.now() - t0;
    const cur = await db.docGetRaw(pool, PROBE_DOC);
    const stamp = new Date().toISOString();
    await db.docPutRaw(pool, PROBE_DOC, Buffer.from(JSON.stringify({ at: stamp })), cur ? cur.version : 0, 'έλεγχος υγείας');
    const back = await db.docGetRaw(pool, PROBE_DOC);
    const okRead = back && JSON.parse(back.buf.toString('utf8')).at === stamp;
    if (!okRead) return set('db', 'crit', 'Η βάση δέχτηκε την εγγραφή αλλά δεν τη διάβασε πίσω ίδια.', { ping }, Date.now() - t0);
    let sizeMB = 0, room = null;
    try { room = await db.room(pool); sizeMB = room.dataMB; } catch (_) { /* not allowed: fine */ }
    const level = room ? room.level : 'ok';
    const line = busy.max ? ` · συνδέσεις σε χρήση ${busy.inUse}/${busy.max}${busy.waiting ? `, ${busy.waiting} περίμεναν σειρά` : ''}` : '';
    return set('db', level, `Η βάση απαντά (${ping} ms${line}), γράφει και διαβάζει σωστά${sizeMB ? ` · μέγεθος ${sizeMB} MB από ${room.limitMB} MB${room.walMB != null ? `, δίσκος ${sizeMB + room.walMB} MB από ${room.diskMB} MB` : ''}${level !== 'ok' ? ' — κοντά στο όριο του πλάνου' : ''}` : ''}.`, { ping, sizeMB, pool: busy }, Date.now() - t0);
  } catch (e) {
    if (e && e.conflict) return set('db', 'warn', 'Δοκιμαστική εγγραφή: άλλη εγγραφή στο μεταξύ (ξαναδοκιμάζει).', null, Date.now() - t0);
    return set('db', 'crit', 'Η βάση δεν απαντά ή δεν γράφει: ' + String(e && e.message || e).slice(0, 160), null, Date.now() - t0);
  }
}

/** The program's own saving to the database (or GitHub): last success, conflicts, a blocked start. */
function probeSave(saveStatus) {
  const c = saveStatus || {};
  if (!c.enabled) return set('save', 'warn', 'Δεν είναι ενεργή η αποθήκευση σε Supabase ή GitHub· έλεγξε τις ρυθμίσεις του κεντρικού PC.');
  if (c.blocked) return set('save', 'crit', 'Η αποθήκευση είναι σταματημένη: ' + (c.error || 'τα δεδομένα δεν διαβάστηκαν στην εκκίνηση') + (c.away ? ' Οι αλλαγές κρατιούνται σε αυτόν τον υπολογιστή.' : '') + (c.detail ? ` (${c.detail})` : ''));
  if ((c.conflicts || []).length) return set('save', 'crit', `Δεν γράφτηκαν ${c.conflicts.length} αρχεία (τα άλλαξε κάποιος άλλος στο μεταξύ): ${c.conflicts.slice(0, 3).join(', ')}.`);
  if (c.error) return set('save', 'crit', c.error);
  // (just started: the data came from the database and nothing changed since — nothing to save is not «unknown»)
  if (!c.savedAt && c.loadedAt && !c.pending) return set('save', 'ok', `Τα δεδομένα φορτώθηκαν από τη ${c.where || 'αποθήκευση'} ${new Date(c.loadedAt).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens' })} · καμία αλλαγή για αποθήκευση ακόμα.`);
  if (!c.savedAt) return set('save', process.uptime() < 600 ? 'unknown' : 'warn', process.uptime() < 600 ? 'Δεν έχει γίνει ακόμα αποθήκευση από την εκκίνηση (γίνεται μέσα σε λίγα λεπτά).' : 'Δεν έχει γίνει καμία αποθήκευση από την εκκίνηση.');
  const age = Date.now() - new Date(c.savedAt).getTime();
  if (c.pending && age > 10 * 60000) return set('save', 'warn', `Υπάρχουν αλλαγές που δεν έχουν σωθεί εδώ και ${Math.round(age / 60000)} λεπτά.`);
  return set('save', 'ok', `Σωσμένα στη ${c.where || 'αποθήκευση'}${c.savedAt ? ' · τελευταία φορά ' + new Date(c.savedAt).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens' }) : ''}.`);
}

/** The daily copy on GitHub: how old the last good one is (kept in the data, so it survives a restart). */
function probeBackup(ghEnabled) {
  // (29/11 master §15: «μην αρκεστείς στην ένδειξη OK») the program on the shop's PC: the truth is said — its own daily
  // copy (on this PC: when it was made, and whether it really opens), and the copy OUTSIDE the PC (GitHub, made by the
  // cloud) with its age. «OK» only when a copy of the last ~day exists AND was opened and read whole.
  if (!ghEnabled && process.env.SFK_LOCAL === '1') {
    const days = store.listBackups ? store.listBackups() : [];
    const v = store.read('backup-verify', null);
    const gh = store.read('backup-meta', null);
    const ghH = gh && gh.at ? (Date.now() - new Date(gh.at).getTime()) / 36e5 : null;
    const ghText = ghH == null ? 'αντίγραφο εκτός PC (GitHub): κανένα καταγεγραμμένο' : `αντίγραφο εκτός PC (GitHub): πριν από ${Math.round(ghH / 24) >= 1 ? Math.round(ghH / 24) + ' μέρες' : Math.round(ghH) + ' ώρες'} (το κάνει το cloud όταν λειτουργεί)`;
    const last = store.read('backup-last', null);
    const failed = last && last.ok === false ? ` · η τελευταία προσπάθεια απέτυχε: ${last.error}` : '';
    if (!days.length) return set('backup', 'crit', 'Δεν υπάρχει κανένα ημερήσιο αντίγραφο στον υπολογιστή' + failed + ' · ' + ghText + '. Τα δεδομένα είναι μόνο στη βάση (Supabase).');
    const lastH = (Date.now() - new Date(days[0] + 'T23:59:59Z').getTime()) / 36e5;
    const verified = v && v.day === days[0];
    const level = !verified ? 'warn' : !v.ok ? 'crit' : lastH > 48 ? 'warn' : ghH == null || ghH > 7 * 24 ? 'warn' : 'ok';
    const vText = !verified ? 'δεν έχει ελεγχθεί ακόμα ότι ανοίγει' : v.ok ? `ελέγχθηκε: ανοίγει και διαβάζεται (${v.files} αρχεία)` : `ΔΕΝ διαβάζεται ολόκληρο (${v.bad.join(', ')})`;
    return set('backup', level, `Τοπικό ημερήσιο αντίγραφο ${days[0]} (${days.length} μέρες κρατιούνται) · ${vText} · ${ghText}${level === 'warn' && (ghH == null || ghH > 7 * 24) && verified && v.ok ? ' — εκτός PC δεν υπάρχει πρόσφατο αντίγραφο: αν χαλάσει ο δίσκος του PC, μένει μόνο η βάση' : ''}.`, { local: days[0], verified: !!verified, ok: !!(v && v.ok), githubHours: ghH == null ? null : Math.round(ghH) });
  }
  if (!ghEnabled) return set('backup', 'warn', 'Δεν υπάρχει ημερήσιο αντίγραφο στο GitHub (δεν έχει ρυθμιστεί).');
  const m = store.read('backup-meta', null);
  if (!m || !m.at) return set('backup', 'unknown', 'Δεν έχει καταγραφεί ακόμα επιτυχημένο ημερήσιο αντίγραφο (γίνεται 10′ μετά την εκκίνηση και μετά μία φορά τη μέρα).');
  const h = (Date.now() - new Date(m.at).getTime()) / 36e5;
  const level = h > 72 ? 'crit' : h > 26 ? 'warn' : 'ok';
  return set('backup', level, `Τελευταίο ημερήσιο αντίγραφο στο GitHub πριν από ${h < 1 ? Math.round(h * 60) + ' λεπτά' : Math.round(h) + ' ώρες'}${level !== 'ok' ? ' — παλιό' : ''}.`, { hours: Math.round(h) });
}

/** The queue: work stuck (running with its lease long gone, waiting for days), failures of the last day. */
async function probeQueue(coord) {
  if (!coord) return set('queue', 'unknown', 'Η ουρά εργασιών δεν έχει ξεκινήσει ακόμα.');
  try {
    const q = await coord.healthOf();
    const recent = q.failedRecent == null ? q.failed : q.failedRecent;
    const level = q.stuck ? 'crit' : q.old || recent >= 3 ? 'warn' : 'ok';
    return set('queue', level, `${q.queued} σε αναμονή · ${q.running} τρέχουν` + (q.stuck ? ` · ${q.stuck} κολλημένες (έληξε ο χρόνος τους)` : '') + (q.old ? ` · ${q.old} περιμένουν πάνω από 2 μέρες` : '') + (q.failed ? ` · ${q.failed} απέτυχαν το τελευταίο 24ωρο` + (q.failedRecent != null ? (recent ? ` (${recent} τις τελευταίες 3 ώρες)` : ' (καμία τις τελευταίες 3 ώρες)') : '') : '') + '.', q);
  } catch (e) { return set('queue', 'crit', 'Η ουρά δεν απαντά: ' + String(e.message || e).slice(0, 160)); }
}

/** All the checks that cost little (no AI: that one runs with «Έλεγχος όλων»). */
async function probe(deps) {
  const d = deps || {};
  await probeDb(d.pool || null);
  probeSave(d.saveStatus);
  probeBackup(!!d.ghEnabled);
  await probeQueue(d.coord || null);
  return view();
}

/** The last result of each check; one older than 30 minutes is «unknown» again. */
function view() {
  const out = {};
  for (const [id, r] of Object.entries(last)) out[id] = Date.now() - new Date(r.at).getTime() > FRESH_MS ? Object.assign({}, r, { level: 'unknown', text: 'Δεν έχει ελεγχθεί πρόσφατα (τελευταία: ' + r.text + ')' }) : r;
  return out;
}

/** Record a good daily copy (called by the program after it). */
/**
 * (1/12, pack 10:20: ΚΡΙΣΙΜΟ «κανένα ημερήσιο αντίγραφο στον υπολογιστή» also with the newest version) Does THIS program
 * make its own daily copy on its disk? Yes whenever there is no daily copy on GitHub — also when the data live in the
 * database (the PC: Supabase + no GitHub). The old test was «no saving at all», and with the database the copy was never
 * made while the health check expected it. Not on the free cloud host (its disk is erased at every restart).
 */
function localCopyWanted(o) { return !o.github && !o.cloudHost; }
function backupDone(at) { store.write('backup-meta', { at: at || new Date().toISOString() }); }

/** The worst of some levels (crit > warn > unknown > ok). */
function worst(levels) { const o = { crit: 3, warn: 2, unknown: 1, ok: 0 }; return levels.reduce((a, b) => (o[b] > o[a] ? b : a), 'ok'); }

module.exports = { localCopyWanted, probe, probeDb, probeSave, probeBackup, probeQueue, view, backupDone, worst, set, FRESH_MS, PROBE_DOC };
