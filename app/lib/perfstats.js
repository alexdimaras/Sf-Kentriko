'use strict';
// SF Κέντρο — where the time goes, measured (7/12, docs/BENCHMARK-RESEARCH.md §5): counters only, in memory, since the
// last start or `reset()`. Nothing here changes what the program does; it only counts it.
//
//   db       every query to PostgreSQL / Supabase: how many, how long, by kind (the first words of the statement)
//   store    every whole-file save of the data folder: how many, bytes, ms on the main thread
//   loop     the server's event-loop delay (perf_hooks histogram: p50 / p99 / max) and utilisation
//   queue    per job: waiting in line (created → given out) and the work (given out → done), per type
//   partial  the results handed in with a «still working» and the time the server spent taking them in
//   workers  what the computers measured (permit waits per engine / shop, AI lock waits), from their load report
//
// GET /api/system/perf → view(); ?reset=1 starts the counters again (a benchmark run starts from zero).
const { monitorEventLoopDelay, performance } = require('perf_hooks');

let since = Date.now();
const db = new Map();       // kind → { n, ms, max }
const store = new Map();    // file → { n, bytes, ms, max }
const queue = new Map();    // type → { waits: [], works: [] }
const partial = { n: 0, products: 0, ms: 0, max: 0 };
const counters = new Map(); // free counters: name → number
let loop = null, eluStart = null;
const RES = 10;

function startLoop() {
  if (loop) return;
  try { loop = monitorEventLoopDelay({ resolution: RES }); loop.enable(); eluStart = performance.eventLoopUtilization(); } catch (_) { loop = null; }
}

const kindOf = (sql) => String(sql || '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ').replace(/[^A-Za-z_ ]/g, '').toUpperCase().slice(0, 40) || 'SQL';
function dbQuery(sql, ms) {
  const k = kindOf(sql);
  const r = db.get(k) || { n: 0, ms: 0, max: 0 };
  r.n++; r.ms += ms; if (ms > r.max) r.max = ms;
  db.set(k, r);
}
/** Wrap a pg Pool so every query is counted (the pool works exactly as before). */
function wrapPool(pool) {
  if (!pool || pool.__sfkPerf) return pool;
  const q = pool.query.bind(pool);
  pool.query = function (sql, ...rest) {
    const t0 = performance.now();
    const text = typeof sql === 'string' ? sql : (sql && sql.text) || '';
    const p = q(sql, ...rest);
    if (p && typeof p.then === 'function') return p.finally(() => dbQuery(text, performance.now() - t0));
    return p;
  };
  pool.__sfkPerf = true;
  return pool;
}
function storeWrite(name, bytes, ms) {
  const r = store.get(name) || { n: 0, bytes: 0, ms: 0, max: 0 };
  r.n++; r.bytes += bytes || 0; r.ms += ms; if (ms > r.max) r.max = ms;
  store.set(name, r);
}
// (23/12) the waits for the disk itself (a save really on the disk before it takes the old one's place)
function storeSync(ms) { const r = store.get('(αναμονή δίσκου)') || { n: 0, bytes: 0, ms: 0, max: 0 }; r.n++; r.ms += ms; if (ms > r.max) r.max = ms; store.set('(αναμονή δίσκου)', r); }
function jobTimes(type, waitMs, workMs) {
  const r = queue.get(type) || (queue.set(type, { waits: [], works: [] }), queue.get(type));
  if (waitMs != null && waitMs >= 0) { r.waits.push(waitMs); if (r.waits.length > 5000) r.waits.shift(); }
  if (workMs != null && workMs >= 0) { r.works.push(workMs); if (r.works.length > 5000) r.works.shift(); }
}
function partialTaken(products, ms) { partial.n++; partial.products += products || 0; partial.ms += ms; if (ms > partial.max) partial.max = ms; }
function count(name, n) { counters.set(name, (counters.get(name) || 0) + (n == null ? 1 : n)); }

function pct(list, p) {
  if (!list.length) return null;
  const a = list.slice().sort((x, y) => x - y);
  return Math.round(a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]);
}
const round = (x) => Math.round(x * 10) / 10;
function view() {
  // (the histogram counts from its resolution, 10 ms: the delay BEYOND it is what the screens feel)
  const ms = (h) => (h ? Math.max(0, round(h / 1e6 - RES)) : 0);
  const lp = loop ? { p50: ms(loop.percentile(50)), p99: ms(loop.percentile(99)), max: ms(loop.max), mean: ms(loop.mean), elu: eluStart ? round(performance.eventLoopUtilization(eluStart).utilization * 100) : null } : null;
  const dbList = [...db.entries()].map(([kind, r]) => ({ kind, n: r.n, ms: Math.round(r.ms), avgMs: round(r.ms / r.n), maxMs: Math.round(r.max) })).sort((a, b) => b.ms - a.ms);
  return {
    since: new Date(since).toISOString(), seconds: Math.round((Date.now() - since) / 1000),
    loop: lp,
    db: { queries: dbList.reduce((a, x) => a + x.n, 0), ms: dbList.reduce((a, x) => a + x.ms, 0), kinds: dbList.slice(0, 25) },
    store: { writes: [...store.values()].reduce((a, r) => a + r.n, 0), mb: round([...store.values()].reduce((a, r) => a + r.bytes, 0) / 1048576), ms: Math.round([...store.values()].reduce((a, r) => a + r.ms, 0)),
      files: [...store.entries()].map(([name, r]) => ({ name, n: r.n, mb: round(r.bytes / 1048576), ms: Math.round(r.ms), maxMs: Math.round(r.max) })).sort((a, b) => b.ms - a.ms).slice(0, 15) },
    queue: Object.fromEntries([...queue.entries()].map(([t, r]) => [t, { jobs: r.works.length, waitP50: pct(r.waits, 50), waitP95: pct(r.waits, 95), workP50: pct(r.works, 50), workP95: pct(r.works, 95) }])),
    partial: { n: partial.n, products: partial.products, ms: Math.round(partial.ms), maxMs: Math.round(partial.max), avgMs: partial.n ? round(partial.ms / partial.n) : 0 },
    counters: Object.fromEntries(counters),
  };
}
function reset() {
  since = Date.now(); db.clear(); store.clear(); queue.clear(); counters.clear();
  Object.assign(partial, { n: 0, products: 0, ms: 0, max: 0 });
  if (loop) { loop.reset(); eluStart = performance.eventLoopUtilization(); }
}

/**
 * The waits of one computer (in the supervisor of app/worker.js): how long a runner waited for its turn at an engine /
 * a shop / the AI. Kept as a few numbers per key, sent with the load report.
 */
function waitMeter() {
  const by = new Map(); // key → { n, ms, max, list }
  return {
    add(key, ms) {
      const k = String(key).startsWith('site:') ? 'site' : String(key).slice(0, 20);
      const r = by.get(k) || { n: 0, ms: 0, max: 0, list: [] };
      r.n++; r.ms += ms; if (ms > r.max) r.max = ms; r.list.push(ms); if (r.list.length > 2000) r.list.shift();
      by.set(k, r);
    },
    view() { return Object.fromEntries([...by.entries()].slice(0, 20).map(([k, r]) => [k, { n: r.n, avgMs: Math.round(r.ms / r.n), p95: pct(r.list, 95), maxMs: Math.round(r.max), totalS: Math.round(r.ms / 1000) }])); },
    reset() { by.clear(); },
  };
}

/**
 * (10/12, D-10d) May a search take an EXTRA engine now (one more than the engine it waits for)? Only when no other
 * search of this computer waits in the line of THAT engine — its next turn would otherwise serve another product's
 * search. An engine nobody waits for (the PC's own SearXNG, mostly) is free to join: its turn would go unused.
 * pend: the supervisor's lines, key → waiting permits.
 */
function spareFree(pend, eng) {
  const l = pend && pend[eng];
  return !(Array.isArray(l) && l.length > 0);
}

/**
 * (25/12, B224) How long to leave SearXNG alone when no engine inside it answered. «Too many requests» is an engine
 * asking for a slower pace: SearXNG itself rests it for 180″ and answers every question meanwhile with nothing — so one
 * rest just over that, longer each time it is still silent right after (6′, 12′, 30′, 60′), from the beginning after an
 * answer. (Before: asked on during those 180″, and then the only engine that worked was closed for 1, 3, 6 hours.)
 * soft: it was only slow or the line was cut (no rest asked): half a minute, the first time.
 */
const INNER_BASE = Number(process.env.SFK_INNER_REST_MS) || 190000; // (tests: shorter)
const INNER_REST = [1, 1.9, 3.8, 9.5, 19].map((x) => Math.round(x * INNER_BASE)), INNER_SOFT = INNER_BASE / 9.5;
function restMeter() {
  let n = 0, slow = 0, until = 0;
  return {
    /** → ms to rest from `now` */
    silent(now, soft) {
      // (a long time after the last rest: from the beginning)
      if (until && now - until > 30 * 60000) { n = 0; slow = 0; }
      const ms = soft && !n && !slow ? (slow++, INNER_SOFT) : INNER_REST[Math.min(INNER_REST.length - 1, n++)];
      until = now + ms;
      return ms;
    },
    answered() { n = 0; slow = 0; until = 0; },
  };
}

module.exports = { restMeter, startLoop, wrapPool, dbQuery, storeWrite, storeSync, jobTimes, partialTaken, count, view, reset, waitMeter, spareFree, pct };
