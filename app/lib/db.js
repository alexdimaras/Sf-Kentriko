'use strict';
// The shared database (PostgreSQL — Supabase in the cloud): the one place the truth is kept.
//
//   jobs       the queue of work (lib/coord.js): one row per job, taken by one computer at a time (row locks)
//   workers    the computers of the shops: what they can do, when they were last seen, a fingerprint of their token
//   pairings   one-off codes for adding a computer (fingerprints only)
//   documents  the program's data files (products, research, fixes, settings…), compressed, each with a version
//              number: a change is written only over the version it was made from (optimistic locking), so two
//              writers never lose each other's work without noticing
//   audit_log  who did what and when (approvals, exports, settings, users, computers)
//
// Only the cloud program talks to the database; the computers of the shops talk to the cloud program (they never
// hold the database password). Connection: SFK_DATABASE_URL (with SSL; SFK_DB_CA = the provider's certificate, to
// check that it is really the provider).
const zlib = require('zlib');

const SCHEMA = 2;
let pg = null;
// (a computer without npm — the program run on the shop's PC from the GitHub zip: the same library, packed in one file)
function lib() { if (!pg) { try { pg = require('pg'); } catch (e) { pg = require('../vendor/pg.js'); } } return pg; }

/** A small pool (free plans allow few connections). */
let tls = '';
/** How the connection is protected: 'verified' (certificate checked), 'encrypted' (not checked), 'local'. */
function tlsMode() { return tls; }
async function connect(url) {
  const { Pool } = lib();
  const local = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
  const ca = process.env.SFK_DB_CA ? String(process.env.SFK_DB_CA).replace(/\\n/g, '\n') : '';
  // always encrypted outside this machine; with the provider's certificate the server is also checked
  // the database's identity is checked with its certificate (SFK_DB_CA). Without it the connection is still encrypted,
  // but not checked — said plainly in Settings → Δεδομένα; SFK_DB_TLS=verify refuses to connect without it.
  if (!local && !ca && process.env.SFK_DB_TLS === 'verify') throw new Error('Η βάση δεν έχει πιστοποιητικό (SFK_DB_CA): η σύνδεση δεν γίνεται χωρίς έλεγχο ταυτότητας.');
  const ssl = local ? false : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false };
  tls = local ? 'local' : ca ? 'verified' : 'encrypted';
  // the ssl settings of a pasted address (?sslmode=require) would replace ours: they are taken out
  let clean = url;
  try { const u = new URL(url); for (const k of [...u.searchParams.keys()]) if (/^ssl/i.test(k)) u.searchParams.delete(k); clean = u.toString(); } catch (_) { /* not a URL: as given */ }
  // Keep the worker/server pool within Supabase's shared connection limit.
  const max = Number(process.env.SFK_DB_POOL) || (local ? 5 : 8);
  const pool = new Pool({ connectionString: clean, ssl, max, idleTimeoutMillis: 300000, connectionTimeoutMillis: Number(process.env.SFK_DB_CONNECT_MS) || 15000, keepAlive: true, application_name: 'sf-kentro' });
  pool.on('error', (e) => console.error('database:', e.message));
  require('./perfstats').wrapPool(pool); // (7/12) every query counted: how many, how long (a counter only)
  guard(pool);
  // (25/12) a connection that failed leaves nothing behind (every new try used to add one more pool)
  try { await migrate(pool); } catch (e) { pool.end().catch(() => {}); throw e; }
  return pool;
}

// ---------- a database that does not answer (25/12, B218) ----------
// 24–25/12: Supabase's «circuit breaker: too many authentication failures» for 8 hours, while the program asked it again
// thousands of times (10.832 errors) — each refused try can keep the door closed longer. Now: after a refusal the program
// leaves it alone for a while (4″ … 5′), one single question tries again, and everybody else is told at once.
const DOWN_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', '57P01', '57P02', '57P03', '53300', '28P01', '28000', 'DB_DOWN']);
const REFUSED = /EAUTHQUERY|ECIRCUITBREAKER|circuit breaker|too many authentication|password authentication failed|Tenant or user not found/i;
// (25/12, B223) the provider's disk is (almost) full: the database takes no writes («read-only transaction»), then it stops
const NO_WRITE = /read-only transaction|No space left on device|could not extend file/i;
const FULL_TEXT = 'Η βάση δεν δέχεται εγγραφές (μόνο ανάγνωση): συνήθως γέμισε ο δίσκος ή το όριο του πλάνου στο Supabase.';
function noWrite(e) { return !!e && (String(e.code) === '25006' || String(e.code) === '53100' || NO_WRITE.test(String(e.message || ''))); }
/** Is it the database that is away — and not a mistake in the question? */
function isDown(e) {
  if (!e) return false;
  const c = String(e.code || ''), m = String(e.message || '');
  if (noWrite(e)) return true;
  return DOWN_CODES.has(c) || /^08/.test(c) || REFUSED.test(m) || /connection to database not available|Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error|authentication query failed/i.test(m);
}
/** Does it refuse (password, circuit breaker)? Asked again and again it keeps the door closed longer. */
const refused = (e) => REFUSED.test(String((e && e.message) || ''));
const guards = new WeakMap();
const waitOf = (fails) => Math.min(5 * 60000, 1000 * Math.pow(2, Math.min(9, fails + 1)));
function guard(pool) {
  if (guards.has(pool)) return pool;
  const g = { since: 0, fails: 0, until: 0, error: '', ro: false };
  guards.set(pool, g);
  const q = pool.query.bind(pool);
  pool.query = async function (...a) {
    if (g.until > Date.now()) throw Object.assign(new Error(g.error || 'Η βάση δεν απαντά.'), { code: 'DB_DOWN' });
    if (g.until) g.until = Date.now() + 20000; // (its time came: this one asks, the others wait for its answer)
    try {
      // (it took no writes: a reading that works does not mean it is well — asked first whether it takes them again)
      if (g.ro) {
        const s = await q(`SELECT current_setting('transaction_read_only') AS ro`);
        if (s && s.rows && s.rows[0] && s.rows[0].ro === 'on') throw Object.assign(new Error(FULL_TEXT), { code: '25006' });
        g.ro = false;
      }
      const r = await q(...a);
      if (g.since) Object.assign(g, { since: 0, fails: 0, until: 0, error: '' });
      return r;
    } catch (e) {
      if (!isDown(e)) { if (g.since) Object.assign(g, { since: 0, fails: 0, until: 0, error: '' }); throw e; }
      if (!g.since) g.since = Date.now();
      const full = noWrite(e);
      if (full) g.ro = true;
      g.fails++; g.error = full ? FULL_TEXT : String(e.message || e).slice(0, 200);
      // (one lost connection is nothing: the next question opens a new one)
      if (full || g.fails >= 3 || REFUSED.test(g.error)) g.until = Date.now() + waitOf(g.fails);
      throw e;
    }
  };
  return pool;
}
/** For how long nothing got an answer (0 = it answers) · is it being left alone now? */
function downMs(pool) { const g = pool && guards.get(pool); return g && g.since ? Date.now() - g.since : 0; }
/** A person asks now: the pause ends for one question (the others still wait for its answer). */
function wake(pool) { const g = pool && guards.get(pool); if (g && g.until > Date.now()) g.until = 1; }
/** Why the database does not answer, in the owner's words (the technical message stays in the log and in Σύστημα). */
function whyDown(e) {
  const c = String((e && e.code) || ''), m = String((e && e.message) || e || '');
  if (noWrite(e) || m === FULL_TEXT) return 'δεν δέχεται εγγραφές (πιθανό: γέμισε ο δίσκος ή το όριο του πλάνου)';
  if (REFUSED.test(m) || c === '28P01' || c === '28000') return 'αρνείται τη σύνδεση';
  if (/ENOTFOUND|EAI_AGAIN/.test(c + m)) return 'δεν βρέθηκε (πιθανό: δεν υπάρχει internet)';
  if (/connection timeout|timeout exceeded when trying to connect|ETIMEDOUT/i.test(c + m)) return 'δεν απάντησε';
  if (isDown(e)) return 'έκοψε τη σύνδεση';
  return 'έδωσε σφάλμα: ' + m.replace(/[.\s]+$/, '');
}
function resting(pool) { const g = pool && guards.get(pool); return !!(g && g.until > Date.now()); }

async function migrate(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS sfk_schema (id int PRIMARY KEY, version int NOT NULL, at timestamptz NOT NULL DEFAULT now())`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jobs (
      id text PRIMARY KEY, type text NOT NULL, status text NOT NULL, priority int NOT NULL DEFAULT 0, auto boolean NOT NULL DEFAULT false,
      dedup_key text NOT NULL DEFAULT '', worker_id text NOT NULL DEFAULT '', lease_until bigint NOT NULL DEFAULT 0,
      attempts int NOT NULL DEFAULT 0, created_at text NOT NULL, completed_at text, idem text NOT NULL DEFAULT '', data jsonb NOT NULL);
    CREATE INDEX IF NOT EXISTS jobs_live ON jobs (status, priority DESC, auto, created_at) WHERE status IN ('queued','assigned','running');
    CREATE INDEX IF NOT EXISTS jobs_key ON jobs (dedup_key) WHERE dedup_key <> '';
    CREATE INDEX IF NOT EXISTS jobs_worker ON jobs (worker_id) WHERE status IN ('assigned','running');
    CREATE TABLE IF NOT EXISTS workers (id text PRIMARY KEY, token_hash text UNIQUE NOT NULL, revoked boolean NOT NULL DEFAULT false, data jsonb NOT NULL);
    CREATE TABLE IF NOT EXISTS pairings (hash text PRIMARY KEY, until bigint NOT NULL, data jsonb NOT NULL);
    CREATE TABLE IF NOT EXISTS documents (name text PRIMARY KEY, version bigint NOT NULL, size int NOT NULL, gz bytea NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS audit_log (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL, action text NOT NULL, target text NOT NULL DEFAULT '', detail jsonb);
    CREATE INDEX IF NOT EXISTS audit_at ON audit_log (at DESC);
  `);
  await pool.query(`INSERT INTO sfk_schema (id, version) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET version = GREATEST(sfk_schema.version, $1), at = now()`, [SCHEMA]);
}

/** Tests only: an empty queue. */
async function reset(pool) { await pool.query('TRUNCATE jobs, workers, pairings, audit_log'); const lcr = liveCaches.get(pool); if (lcr) { lcr.at = 0; lcr.p = null; } const c = workerCaches.get(pool); if (c) c.clear(); }

// (7/12, docs/BENCHMARK-RESEARCH.md: ~50 queries per researched product, 6 round trips per claim and 5 per «still
// working») The computers' rows are kept in memory too: only this program writes them, every write goes through here
// (write-through), and they are read again from the database at most once a minute (anything changed outside —
// a restore, a second program — is seen within that minute). A «still working» that only moves «last seen» is kept in
// memory (as the file backend does); the row itself is written at least once a minute (coord.touchWorker).
const WORKER_TTL_MS = Number(process.env.SFK_DB_WORKER_TTL_MS) || 60000;
const workerCaches = new WeakMap(); // pool → Map(id → { w, at })
function workerCache(pool) {
  let c = workerCaches.get(pool);
  if (!c) { c = new Map(); c.allAt = 0; c.writes = new Map(); const clear = c.clear.bind(c); c.clear = () => { clear(); c.allAt = 0; }; workerCaches.set(pool, c); }
  return c;
}

// ---------- the queue (same calls as lib/coord-store.js) ----------
const LIGHT_KEYS = ['status', 'workerId', 'workerName', 'leaseUntil', 'beatAt', 'progress', 'progressAt', 'restartGrace', 'notBefore', 'error', 'attempts']; // (23/12: not «cancel» — a «still working» read before «Σταμάτα» wrote it back to false)
function meter(k, n) { try { require('./bandwidth').add(k, n); } catch (_) { /* a counter only */ } }
// (10/12, docs/BENCHMARK-RESEARCH.md) the live jobs were read again ~once a second (the bar on every screen, «Τώρα», the
//  Κέντρο εργασιών, the queue's own checks): 200 reads in 4 minutes, ~67 ms each through Supabase. Reads within
//  LIVE_TTL_MS share one answer (each caller gets its own copy); every write of a job through this program forgets it.
const LIVE_TTL_MS = Math.max(0, Number(process.env.SFK_DB_LIVE_TTL_MS) || 1000);
const liveCaches = new WeakMap();
// (25/12, B223) the jobs' rows were read whole again and again — every waiting job with its list of products (~9 KB each) at
//  every question of every runner and at every refresh of a screen: 12,4 GB left Supabase in a month (free: 5). Now this
//  program remembers each row with the version PostgreSQL gives it (xmin) and says which ones it has: the database sends
//  only the rows that changed since. The answer is always the database's own — nothing is guessed, nothing is older.
const ROWS_MAX = 600;
const clone = (x) => JSON.parse(JSON.stringify(x));
function rowMemory(pool) {
  const mem = { full: new Map(), light: new Map() }; // id → { x: xmin, data }
  const put = (kind, id, x, data) => { const m = mem[kind]; m.delete(id); if (!x || !data) return; m.set(id, { x: String(x), data }); if (m.size > ROWS_MAX) m.delete(m.keys().next().value); };
  return {
    /** The rows of `tail` (WHERE … ORDER BY …; its parameters start at $3), each its own copy. light: without result / log ·
     *  of(row): only the remembered rows that can be in the answer are named to the database (the rest would come whole anyway). */
    async read(tail, params, light, of) {
      const kind = light ? 'light' : 'full', m = mem[kind], had = new Map(of ? [...m].filter(([, v]) => of(v.data)) : m);
      const col = light ? `j.data - 'result' - 'log'` : 'j.data';
      const r = await pool.query(`SELECT j.id, j.xmin::text AS x, k.id IS NOT NULL AS same, CASE WHEN k.id IS NULL THEN ${col} END AS data FROM jobs j LEFT JOIN unnest($1::text[], $2::text[]) AS k(id, x) ON k.id = j.id AND k.x = j.xmin::text ${tail}`, [[...had.keys()], [...had.values()].map((v) => v.x)].concat(params || []));
      return r.rows.map((o) => { const data = o.same ? had.get(o.id).data : o.data; put(kind, o.id, o.x, data); return clone(data); });
    },
    /** A row this program just wrote whole (text: exactly what was sent · r: … RETURNING xmin): known without reading it back. */
    wrote(id, text, r) { const o = r && r.rows && r.rows[0]; mem.light.delete(id); if (o && o.x) put('full', id, o.x, JSON.parse(text)); else mem.full.delete(id); },
    /** Only some of its fields were written, over the version `o.was`. */
    patched(id, patch, r) { const o = r && r.rows && r.rows[0], had = mem.full.get(id); mem.light.delete(id); if (o && had && had.x === String(o.was)) put('full', id, o.x, Object.assign({}, had.data, clone(patch))); else mem.full.delete(id); },
  };
}
const LIVE_SQL = `j.status IN ('queued','assigned','running')`;
const alive = (x) => x.status === 'queued' || x.status === 'assigned' || x.status === 'running';
function coordBackend(pool) {
  const row = (r) => (r ? r.data : null);
  const rows = rowMemory(pool);
  if (!liveCaches.has(pool)) liveCaches.set(pool, { at: 0, p: null });
  const lc = liveCaches.get(pool);
  const forget = () => { lc.at = 0; lc.p = null; };
  const copy = (list) => list.map((j) => (typeof structuredClone === 'function' ? structuredClone(j) : JSON.parse(JSON.stringify(j))));
  const wc = workerCache(pool);
  // (a row read again keeps its time: the cache is fresh for WORKER_TTL_MS from the last read or write)
  const keep = (w, bulk) => { const c = wc.get(w.id); wc.set(w.id, { w, at: Date.now(), dirty: false }); if (!bulk && !c) wc.allAt = 0; };
  // a row read again never loses what was kept only in memory (a light save not yet written): that stays, still to write
  const fresher = (w) => { const c = w && wc.get(w.id); if (!c || !c.dirty) return w; Object.assign(w, { lastSeen: c.w.lastSeen, online: c.w.online, caps: c.w.caps }); return w; };
  // (23/12) ONE object per computer in this program: a row read again is poured into the one everybody holds. Before, a
  //  «I am here» that held the old object wrote it back after a person had changed the mode on the new one — «Σταμάτα»
  //  of a computer undone a moment later. And a row read while a newer one was being written is not taken at all.
  const reread = (w, seen) => {
    const c = w && wc.get(w.id);
    if (!c) { keep(w); return w; }
    if ((wc.writes.get(w.id) || 0) !== seen.get(w.id)) return c.w;
    const dirty = !!c.dirty; fresher(w);
    if (c.w !== w) { for (const k of Object.keys(c.w)) if (!(k in w)) delete c.w[k]; Object.assign(c.w, w); }
    keep(c.w); if (dirty) wc.get(w.id).dirty = true;
    return c.w;
  };
  const wrote = (id) => wc.writes.set(id, (wc.writes.get(id) || 0) + 1);
  const seenNow = () => { const s = wc.writes; const m = new Map(s); return { get: (id) => m.get(id) || 0 }; };
  // (text: the job as it is at this moment — it may change here before the connection is free; what is remembered is what was sent)
  const put = (j, text) => (forget(), pool.query(
    `INSERT INTO jobs (id, type, status, priority, auto, dedup_key, worker_id, lease_until, attempts, created_at, completed_at, idem, data)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (id) DO UPDATE SET type=$2, status=$3, priority=$4, auto=$5, dedup_key=$6, worker_id=$7, lease_until=$8, attempts=$9, completed_at=$11, idem=$12, data=$13
     RETURNING xmin::text AS x`,
    [j.id, j.type, j.status, j.priority | 0, !!j.auto, j.dedupKey || '', j.workerId || '', Math.round(j.leaseUntil || 0), j.attempts | 0, j.createdAt, j.completedAt || null, j.idem || '', text]).then((r) => { rows.wrote(j.id, text, r); return r; }).finally(forget));
  return {
    kind: 'postgres',
    // a «still working» / a lease extended: only the few fields that change are sent (a patch merged into the row), not
    // the whole job with its list of products — 25/11: whole jobs every 15″ × 12 jobs used up the free bandwidth
    async save(j, o) {
      forget();
      if (o && o.light) {
        const patch = {};
        for (const k of LIGHT_KEYS) if (j[k] !== undefined) patch[k] = j[k];
        if (o.log) patch.log = j.log;
        // (23/12) only while the job is still this computer's, on this try, and not finished: a «still working» that arrives
        //  together with the result, or after the job was given to another, changes nothing (it used to bring a finished
        //  job back to «running» and the whole research was done again). → false: it is not its job any more
        // (o: the version it was written over, locked first — the memory of rows goes on from it without reading the row back)
        const r = await pool.query(`UPDATE jobs j SET status=$2, lease_until=$4, data = j.data || $6::jsonb FROM (SELECT id, xmin::text AS was FROM jobs WHERE id=$1 FOR UPDATE) o WHERE j.id=o.id AND j.status IN ('assigned','running') AND j.worker_id=$3 AND j.attempts=$5 RETURNING j.xmin::text AS x, o.was`, [j.id, j.status, j.workerId || '', Math.round(j.leaseUntil || 0), j.attempts | 0, JSON.stringify(patch)]);
        meter('db.jobs', 200 + JSON.stringify(patch).length);
        rows.patched(j.id, patch, r);
        forget();
        return r.rowCount === 1;
      }
      // (23/12) o.ifStatus: written only while the row still has this status (a waiting job somebody changes at the very
      //  moment a computer takes it) → false when it was taken meanwhile
      if (o && o.ifStatus) {
        const text = JSON.stringify(j);
        const r = await pool.query('UPDATE jobs SET status=$2, priority=$3, auto=$4, worker_id=$5, lease_until=$6, attempts=$7, completed_at=$8, data=$9 WHERE id=$1 AND status=$10 RETURNING xmin::text AS x', [j.id, j.status, j.priority | 0, !!j.auto, j.workerId || '', Math.round(j.leaseUntil || 0), j.attempts | 0, j.completedAt || null, text, o.ifStatus]);
        meter('db.jobs', 300 + text.length);
        rows.wrote(j.id, text, r);
        forget();
        return r.rowCount === 1;
      }
      const text = JSON.stringify(j);
      await put(j, text);
      meter('db.jobs', 300 + text.length);
      return true;
    },
    async job(id) { return (await rows.read('WHERE j.id = $3', [id], false, (x) => x.id === id))[0] || null; },
    // (the one still in line / running, and the last finished one: the only two the queue looks at — not the last 20 whole)
    async findByKey(key) { return rows.read(`WHERE j.dedup_key = $3 AND (${LIVE_SQL} OR j.status = 'completed') ORDER BY (${LIVE_SQL}) DESC, j.completed_at DESC NULLS LAST, j.created_at DESC LIMIT 2`, [key], false, (x) => x.dedupKey === key); },
    async live() {
      if (!LIVE_TTL_MS) return rows.read('WHERE ' + LIVE_SQL, [], false, alive);
      if (!lc.p || Date.now() - lc.at > LIVE_TTL_MS) {
        const p = rows.read('WHERE ' + LIVE_SQL, [], false, alive);
        lc.p = p; lc.at = Date.now();
        p.catch(() => { if (lc.p === p) forget(); });
      }
      return copy(await lc.p);
    },
    async byWorker(id) { return rows.read(`WHERE j.worker_id = $3 AND j.status IN ('assigned','running')`, [id], false, alive); },
    // (14/12 perf audit) «light»: for the screens (state, times) — without the results and logs of finished jobs, which
    //  made «Τι κάνει τώρα» read 80 whole research results over the internet (2,7″ on the owner's PC)
    async recent(n, light) { return rows.read('ORDER BY j.created_at DESC LIMIT $3', [n], light); },
    /**
     * The best queued job that passes `ok`, given out atomically: the update succeeds only while the job is still
     * queued (compare-and-set), so when two computers ask at the same moment one gets it and the other moves on to
     * the next — no job is ever given to two, and nobody waits for a lock.
     */
    // (7/12) only the kinds this computer may take, and only those whose time has come, are read (each queued job carries
    //  its whole list of products: 100 of them on every ask went over the internet to Supabase)
    async takeNext(ok, take, hint) {
      const types = hint && Array.isArray(hint.types) && hint.types.length ? hint.types.map(String) : null;
      const rs = types
        ? await rows.read(`WHERE j.status = 'queued' AND j.type = ANY($3::text[]) AND COALESCE(NULLIF(j.data->>'notBefore', '')::numeric, 0) <= $4 ORDER BY j.priority DESC, j.auto, j.created_at LIMIT 30`, [types, Date.now()], false, alive)
        : await rows.read(`WHERE j.status = 'queued' ORDER BY j.priority DESC, j.auto, j.created_at LIMIT 100`, [], false, alive);
      for (const j of rs) {
        if (!ok(j)) continue;
        take(j);
        forget();
        const text = JSON.stringify(j);
        const r = await pool.query(`UPDATE jobs SET status=$2, worker_id=$3, lease_until=$4, attempts=$5, data=$6 WHERE id=$1 AND status = 'queued' RETURNING id, xmin::text AS x`, [j.id, j.status, j.workerId || '', Math.round(j.leaseUntil || 0), j.attempts | 0, text]);
        rows.wrote(j.id, text, r);
        forget();
        if (r.rowCount === 1) return j;
      }
      return null;
    },
    async worker(id) {
      const c = wc.get(id);
      if (c && Date.now() - c.at < WORKER_TTL_MS) return c.w;
      const seen = seenNow();
      const w = row((await pool.query('SELECT data FROM workers WHERE id = $1', [id])).rows[0]);
      if (w) return reread(w, seen);
      if (!(wc.writes.get(id) || 0) || (wc.writes.get(id) || 0) === seen.get(id)) wc.delete(id);
      return null;
    },
    async workers() {
      if (wc.allAt && Date.now() - wc.allAt < WORKER_TTL_MS) return [...wc.values()].map((x) => x.w);
      const seen = seenNow();
      const list = (await pool.query('SELECT data FROM workers')).rows.map(row);
      // (a computer kept in memory with a newer «last seen» than its row keeps it: light saves are not written each time)
      const here = new Set(list.map((w) => w.id));
      const merged = list.map((w) => reread(w, seen));
      for (const id of [...wc.keys()]) if (!here.has(id) && (wc.writes.get(id) || 0) === seen.get(id)) wc.delete(id);
      for (const id of wc.keys()) if (!here.has(id)) merged.push(wc.get(id).w); // (added while this was being read)
      wc.allAt = Date.now();
      return merged;
    },
    async workerByHash(h) {
      for (const c of wc.values()) if (c.w.tokenHash === h && Date.now() - c.at < WORKER_TTL_MS) return c.w;
      const seen = seenNow();
      const w = row((await pool.query('SELECT data FROM workers WHERE token_hash = $1', [h])).rows[0]);
      return w ? reread(w, seen) : null;
    },
    async saveWorker(w, o) {
      // a light touch (last seen, within the minute): memory only — the next full save writes it
      if (o && o.light && wc.has(w.id)) { const c = wc.get(w.id); c.w = w; c.dirty = true; return; }
      wrote(w.id); // (a row being read at this moment is older than this one: reread)
      if (!wc.has(w.id)) keep(w); else wc.get(w.id).w = w;
      await pool.query('INSERT INTO workers (id, token_hash, revoked, data) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET token_hash=$2, revoked=$3, data=$4', [w.id, w.tokenHash, !!w.revoked, w]);
      wrote(w.id);
      keep(w);
    },
    async savePairing(p) { await pool.query('DELETE FROM pairings WHERE until < $1', [Date.now()]); await pool.query('INSERT INTO pairings (hash, until, data) VALUES ($1,$2,$3)', [p.hash, Math.round(p.until), p]); },
    async takePairing(h) { const r = await pool.query('DELETE FROM pairings WHERE hash = $1 RETURNING data', [h]); return row(r.rows[0]); },
    async close() { await pool.end(); },
  };
}

// ---------- the data files ----------
class Conflict extends Error { constructor(name, have, want) { super(`Το «${name}» άλλαξε στο μεταξύ από αλλού (έκδοση ${have}, γράφτηκε πάνω στην ${want}).`); this.conflict = true; this.name2 = name; this.have = have; } }
/** All documents: [{ name, version, size }] (no contents). */
async function docList(pool) { return (await pool.query('SELECT name, version, size, updated_at FROM documents ORDER BY name')).rows.map((r) => ({ name: r.name, version: Number(r.version), size: r.size, at: r.updated_at })); }
/** One document → { text, version } or null. */
async function docGet(pool, name) {
  const r = (await pool.query('SELECT version, gz FROM documents WHERE name = $1', [name])).rows[0];
  return r ? { text: zlib.gunzipSync(r.gz).toString('utf8'), version: Number(r.version) } : null;
}
/**
 * Write a document over the version it was read at (`base`: 0 = it must not exist yet). → the new version.
 * Someone else wrote it in between → Conflict (nothing is written).
 */
async function docPut(pool, name, text, base, by) {
  const gz = zlib.gzipSync(Buffer.from(String(text), 'utf8'), { level: 6 });
  if (!base) {
    const r = await pool.query(`INSERT INTO documents (name, version, size, gz, updated_by) VALUES ($1, 1, $2, $3, $4) ON CONFLICT (name) DO NOTHING RETURNING version`, [name, Buffer.byteLength(text), gz, by || '']);
    if (r.rows[0]) return 1;
  } else {
    const r = await pool.query(`UPDATE documents SET version = version + 1, size = $2, gz = $3, updated_at = now(), updated_by = $5 WHERE name = $1 AND version = $4 RETURNING version`, [name, Buffer.byteLength(text), gz, base, by || '']);
    if (r.rows[0]) return Number(r.rows[0].version);
  }
  const cur = (await pool.query('SELECT version FROM documents WHERE name = $1', [name])).rows[0];
  throw new Conflict(name, cur ? Number(cur.version) : 0, base);
}
/** The same with the file's bytes as they are on disk (no text conversion: big files stay light). */
async function docPutRaw(pool, name, buf, base, by) {
  const gz = await new Promise((ok, no) => zlib.gzip(buf, { level: buf.length > 4e6 ? 4 : 6 }, (e, r) => (e ? no(e) : ok(r))));
  try { require('./bandwidth').add('db.docs', gz.length + 300); } catch (_) { /* a counter only */ }
  if (!base) {
    const r = await pool.query(`INSERT INTO documents (name, version, size, gz, updated_by) VALUES ($1, 1, $2, $3, $4) ON CONFLICT (name) DO NOTHING RETURNING version`, [name, buf.length, gz, by || '']);
    if (r.rows[0]) return { version: 1, gz: gz.length };
  } else {
    const r = await pool.query(`UPDATE documents SET version = version + 1, size = $2, gz = $3, updated_at = now(), updated_by = $5 WHERE name = $1 AND version = $4 RETURNING version`, [name, buf.length, gz, base, by || '']);
    if (r.rows[0]) return { version: Number(r.rows[0].version), gz: gz.length };
  }
  const cur = (await pool.query('SELECT version FROM documents WHERE name = $1', [name])).rows[0];
  throw new Conflict(name, cur ? Number(cur.version) : 0, base);
}
/** One document's bytes → { buf, version } or null. */
async function docGetRaw(pool, name) {
  const r = (await pool.query('SELECT version, gz FROM documents WHERE name = $1', [name])).rows[0];
  if (!r) return null;
  const buf = await new Promise((ok, no) => zlib.gunzip(r.gz, (e, x) => (e ? no(e) : ok(x))));
  return { buf, version: Number(r.version) };
}
async function docDelete(pool, name) { await pool.query('DELETE FROM documents WHERE name = $1', [name]); }

// ---------- who did what ----------
async function audit(pool, actor, action, target, detail) {
  await pool.query('INSERT INTO audit_log (actor, action, target, detail) VALUES ($1,$2,$3,$4)', [String(actor || 'πρόγραμμα').slice(0, 80), String(action).slice(0, 80), String(target || '').slice(0, 200), detail == null ? null : detail]);
}
async function auditList(pool, n) { return (await pool.query('SELECT id, at, actor, action, target, detail FROM audit_log ORDER BY at DESC LIMIT $1', [n || 200])).rows; }
// ---------- the room of the database (25/12, B223) ----------
const KEEP_JOBS = 300, KEEP_JOBS_DAYS = 3;
/**
 * Finished jobs older than 3 days leave the database (the last 300 always stay, as on this PC's disk — lib/coord-store.js;
 * what they found is in the data long ago). They were never removed: with each its list of products, they alone would
 * fill a free database. A few at a time: one big delete would itself fill the disk with the database's own journal (WAL).
 */
async function pruneJobs(pool, o) {
  const p = o || {}, keep = p.keep != null ? p.keep : KEEP_JOBS, step = p.step || 200, max = p.max || 20000;
  const before = new Date(Date.now() - (p.days != null ? p.days : KEEP_JOBS_DAYS) * 864e5).toISOString();
  let n = 0;
  while (n < max) {
    const r = await pool.query(`DELETE FROM jobs WHERE id IN (SELECT id FROM jobs WHERE status NOT IN ('queued','assigned','running') AND COALESCE(completed_at, created_at) < $1
      AND id NOT IN (SELECT id FROM jobs WHERE status NOT IN ('queued','assigned','running') ORDER BY COALESCE(completed_at, created_at) DESC LIMIT $2) LIMIT $3)`, [before, keep, step]);
    n += r.rowCount || 0;
    if ((r.rowCount || 0) < step) break;
    if (p.pause !== 0) await new Promise((x) => setTimeout(x, p.pause || 500));
  }
  return n;
}
/** The plan's limits (free Supabase: 500 MB of data on a disk of 2 GB; a bigger plan: SFK_DB_LIMIT_MB / SFK_DB_DISK_MB). */
const limits = () => ({ data: Number(process.env.SFK_DB_LIMIT_MB) || 500, disk: Number(process.env.SFK_DB_DISK_MB) || 2048 });
/** How full it is: { dataMB, walMB (null: not said), level: ok | warn | crit } — the journal (WAL) is on the same disk. */
function roomOf(dataMB, walMB) {
  const L = limits(), d = dataMB / L.data, k = (dataMB + (walMB || 0)) / L.disk;
  return { dataMB, walMB, limitMB: L.data, diskMB: L.disk, level: d >= 0.96 || k >= 0.9 ? 'crit' : d >= 0.8 || k >= 0.75 ? 'warn' : 'ok' };
}
async function room(pool) {
  const dataMB = Math.round((await size(pool)) / 1048576);
  let walMB = null;
  try { walMB = Math.round(Number((await pool.query('SELECT COALESCE(sum(size), 0) AS b FROM pg_ls_waldir()')).rows[0].b) / 1048576); } catch (e) { if (isDown(e)) throw e; /* (not allowed to ask: the data alone) */ }
  return roomOf(dataMB, walMB);
}
/** Storage used, for the screen (free plans: 500 MB). */
async function size(pool) { return Number((await pool.query('SELECT pg_database_size(current_database()) AS b')).rows[0].b); }

/** Tests only: the computers' rows are read from the database again. */
function _dropWorkers(pool) { const c = workerCaches.get(pool); if (c) for (const x of c.values()) { x.at = 0; } if (c) c.allAt = 0; }

module.exports = { pruneJobs, room, roomOf, noWrite, FULL_TEXT, isDown, refused, guard, downMs, resting, wake, whyDown, waitOf, _dropWorkers, tlsMode, connect, migrate, reset, coordBackend, docList, docGet, docPut, docPutRaw, docGetRaw, docDelete, audit, auditList, size, Conflict, SCHEMA };
