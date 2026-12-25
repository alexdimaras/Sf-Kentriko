'use strict';
// The queue that goes on when the database is away (25/12, B218).
// Seen 25/12: Supabase refused the connection for ~8 hours («ECIRCUITBREAKER», then «connection to database not
// available»). The queue and the list of computers were only there: no computer could take work, the first screen gave
// an error, and after a restart the program fell back to a list of computers from a month ago — the shop's PC was
// «new» and stopped, and stayed so even when the database was back.
// Now: every computer's settings are kept on this PC too; after 20″ without the database the queue goes on from this
// PC's disk (the same computers, the same jobs); when the database answers again, what was done meanwhile goes there
// and the queue returns to it. Nobody has to do anything. One main PC runs the queue, so nobody else writes it meanwhile.
const store = require('./store');
const db = require('./db');

const OUTAGE = 'coord-outage'; // { at, base: { workerId: its settings when the database went away } }
const FIELDS = ['name', 'mode', 'when', 'perf', 'revoked', 'modeAt'];
const settingsOf = (w) => { const o = {}; for (const f of FIELDS) if (w[f] !== undefined) o[f] = w[f]; return o; };
const clone = (x) => JSON.parse(JSON.stringify(x));
const LIVE = new Set(['queued', 'assigned', 'running']);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** o: { file (the queue on the disk), poolNow() → pool | null, make(pool) → the queue in the database, waitMs, tell(severity, code, text) } */
function create(o) {
  const file = o.file, WAIT = o.waitMs != null ? o.waitMs : Number(process.env.SFK_DB_FAILOVER_MS) || 20000;
  const tell = o.tell || (() => {});
  let cur = file, pool = null, gate = null, back = null;
  const live = new Map(); // the jobs that are not finished, as this program last saw them
  let copied = '';
  const st = { mode: 'file', since: null, error: '' };

  /** The computers' settings on this PC too (written only when something of them changed, not at every «I am here»). */
  function mirror(list) {
    const print = JSON.stringify(list.map((w) => [w.id, w.tokenHash, settingsOf(w), w.caps && w.caps.rev]));
    if (print === copied) return;
    copied = print;
    try { store.write('coord-workers', clone(list)); } catch (_) { copied = ''; }
  }
  function see(m, args, r) {
    if (m === 'live') { live.clear(); for (const j of r || []) live.set(j.id, j); }
    else if (m === 'takeNext' && r) live.set(r.id, r);
    else if (m === 'save' && r !== false) { const j = args[0]; if (LIVE.has(j.status)) live.set(j.id, j); else live.delete(j.id); }
    else if (m === 'workers') mirror(r || []);
    else if (m === 'saveWorker' && !(args[1] && args[1].light)) Promise.resolve(cur.workers()).then((l) => { if (cur.kind === 'postgres') mirror(l); }).catch(() => {});
  }
  function toFile(why) {
    if (cur === file) return;
    cur = file;
    const list = store.read('coord-workers', []) || [];
    file.replace({ workers: clone(list), jobs: clone([...live.values()]) });
    begin(list, why);
    tell('error', 'DB_AWAY', `Η βάση δεν απαντά (${why}). Η δουλειά συνεχίζει κανονικά από αυτόν τον υπολογιστή, με τις ίδιες ρυθμίσεις· όταν η βάση επιστρέψει, ενημερώνεται μόνη της.`);
  }
  function begin(list, why) {
    // (a restart during the outage keeps the first record: what changed is counted from the moment the database went)
    if (!store.read(OUTAGE, null)) { const base = {}; for (const w of list) base[w.id] = settingsOf(w); store.write(OUTAGE, { at: new Date().toISOString(), base }); }
    Object.assign(st, { mode: 'local', since: (store.read(OUTAGE, null) || {}).at || new Date().toISOString(), error: String(why || '').slice(0, 200) });
  }
  /** The database is there again: what was done here goes to it, then the queue is the database's. */
  async function toDatabase(p) {
    let open; gate = new Promise((r) => { open = r; }); // (a change that began here waits, and is written after the move)
    try {
      const pg = o.make(p);
      const theirs = await pg.workers();
      const by = new Map(theirs.map((w) => [w.id, w]));
      const rec = store.read(OUTAGE, null);
      {
        // (no record: this PC worked without the database under an older version — a computer paired then is seen lately)
        const base = (rec && rec.base) || {}, since = rec ? rec.at : new Date(Date.now() - 3 * 864e5).toISOString();
        for (const w of await file.workers()) {
          const mine = by.get(w.id);
          if (mine && !rec) continue;
          if (mine) { // only what a person changed meanwhile
            const was = base[w.id] || {}, now = settingsOf(w), diff = {};
            for (const f of FIELDS) if (now[f] !== undefined && !same(now[f], was[f])) diff[f] = now[f];
            if (Object.keys(diff).length) await pg.saveWorker(Object.assign(mine, diff));
            continue;
          }
          if (w.revoked || String(w.lastSeen || '') < since) continue; // (an old line of this PC the database does not know: not brought back)
          // paired while the database was away. The same computer under its old line: it keeps the settings it had there
          const n = clone(w);
          const old = theirs.find((x) => !x.revoked && x.name === w.name && x.caps && w.caps && x.caps.cpuModel && x.caps.cpuModel === w.caps.cpuModel && x.caps.cpus === w.caps.cpus);
          if (old && !n.modeAt) for (const f of ['mode', 'when', 'perf']) if (old[f] !== undefined) n[f] = old[f];
          await pg.saveWorker(n);
          if (old) await pg.saveWorker(Object.assign(old, { revoked: true, online: false }));
        }
        const keys = new Set((await pg.live()).filter((j) => j.dedupKey).map((j) => j.dedupKey + '|' + j.id));
        const has = (j) => j.dedupKey && [...keys].some((k) => k.startsWith(j.dedupKey + '|') && k !== j.dedupKey + '|' + j.id);
        for (const j of rec ? await file.recent(5000) : []) {
          if (!LIVE.has(j.status) && String(j.completedAt || '') < rec.at) continue;
          if (j.status === 'queued' && has(j)) continue; // (the same work is already waiting there)
          await pg.save(clone(j));
        }
      }
      const was = st.mode === 'local';
      pool = p; cur = pg; live.clear(); copied = '';
      file.replace({ workers: [], jobs: [] });
      if (rec) store.write(OUTAGE, null);
      see('workers', [], await pg.workers());
      Object.assign(st, { mode: 'database', since: null, error: '' });
      if (was) tell('info', 'DB_BACK', 'Η βάση απαντά ξανά: ό,τι έγινε στο μεταξύ γράφτηκε εκεί και η ουρά συνεχίζει κανονικά.');
      return true;
    } finally { gate = null; open(); }
  }
  /** Asked every 30″ (and by the repair): is the database back? */
  function tryBack() {
    if (cur !== file) return Promise.resolve(true);
    if (!back) back = (async () => {
      try { const p = await o.poolNow(); if (!p) return false; await p.query('SELECT 1'); return await toDatabase(p); } catch (e) { st.error = String((e && e.message) || e).slice(0, 200); return false; }
    })().finally(() => { back = null; });
    return back;
  }
  async function call(m, args) {
    for (let i = 0; ; i++) {
      if (gate) await gate;
      const b = cur;
      try {
        const r = await b[m](...args);
        if (b.kind === 'postgres' && b === cur) see(m, args, r);
        return r;
      } catch (e) {
        if (b.kind !== 'postgres' || !db.isDown(e) || i > 1) throw e;
        if (cur === b) { if (db.downMs(pool) < WAIT) throw e; toFile(e.message); }
        // (again, now from this PC)
      }
    }
  }
  const out = {
    kind: 'safe', status: () => Object.assign({}, st), tryBack, flush() { if (cur === file && file.flush) file.flush(); },
    /** At the start: the database when it answers, else this PC. */
    async start() {
      if (await tryBack()) return st.mode;
      begin(await file.workers(), st.error || 'δεν απαντά');
      tell('error', 'DB_AWAY', `Η βάση δεν απαντά στο άνοιγμα (${st.error || 'χωρίς σύνδεση'}). Η δουλειά ξεκινά από αυτόν τον υπολογιστή με τις ρυθμίσεις που ήξερε· η σύνδεση ξαναδοκιμάζεται μόνη της.`);
      return st.mode;
    },
  };
  for (const m of ['save', 'job', 'findByKey', 'live', 'byWorker', 'recent', 'takeNext', 'worker', 'workers', 'workerByHash', 'saveWorker', 'savePairing', 'takePairing']) out[m] = (...a) => call(m, a);
  return out;
}
module.exports = { create };
