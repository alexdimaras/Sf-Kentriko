'use strict';
// SF Κέντρο — how long the screens wait for the program, per request kind (3/12: «λέει συνέχεια Φορτώνει… / θέλω το
// καθετί να γίνεται πιο γρήγορα»). In memory only (since the last start), a few numbers per route: how many, average,
// slowest, how many slow (>2″), and how much of it was waiting for the data to be prepared after a start. A slow answer
// is written as an event once an hour per route (the diagnostics pack shows the slowest routes).
const SLOW_MS = 2000;
const by = new Map(); // route → { n, ms, max, slow, wait, at }
const told = new Map(); // route → last event time
let since = Date.now();

function record(route, ms, waitMs) {
  if (!route) return;
  const r = by.get(route) || { n: 0, ms: 0, max: 0, slow: 0, wait: 0, at: 0 };
  r.n++; r.ms += ms; r.wait += waitMs || 0; r.at = Date.now();
  if (ms > r.max) r.max = ms;
  if (ms > SLOW_MS) {
    r.slow++;
    const last = told.get(route) || 0;
    if (Date.now() - last > 3600e3) {
      told.set(route, Date.now());
      try {
        const w = waitMs > ms / 2 ? ` — από αυτά ${(waitMs / 1000).toFixed(1)}″ περίμενε την προετοιμασία των δεδομένων μετά από εκκίνηση` : '';
        require('./events').record({ severity: 'info', service: 'server', code: 'SLOW_REQUEST', message: `${route}: ${(ms / 1000).toFixed(1)}″${w}` });
      } catch (_) { /* a clock only */ }
    }
  }
  by.set(route, r);
}
/** The slowest routes first (by the time people waited in all). */
function view(limit) {
  const list = [...by.entries()].map(([route, r]) => ({ route, n: r.n, avgMs: Math.round(r.ms / r.n), maxMs: Math.round(r.max), slow: r.slow, waitMs: Math.round(r.wait / r.n), totalS: Math.round(r.ms / 1000) }))
    .sort((a, b) => b.totalS - a.totalS || b.maxMs - a.maxMs);
  return { since: new Date(since).toISOString(), slowMs: SLOW_MS, routes: list.slice(0, limit || 25) };
}
function reset() { by.clear(); told.clear(); since = Date.now(); }
module.exports = { record, view, reset, SLOW_MS };
