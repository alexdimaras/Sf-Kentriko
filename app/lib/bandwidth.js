'use strict';
// SF Κέντρο — how much the cloud SENDS out (28/11: Render suspended the whole workspace after the 5 GB of free
// outbound bandwidth of the month). Counted where it is sent: the answers to the screens and the computers (after
// compression), the writes to the database, the daily copy to GitHub. An estimate (Render also counts its own
// headers and encryption): shown as such, with a margin.
//
// Over a share of the month's allowance the program saves on its own (economy): the big data files are written to the
// database less often, the screens refresh more slowly, the GitHub copy waits — never a change of data, never a stop.
const store = require('./store');

const KEY = 'bandwidth'; // { months: { 'YYYY-MM': { total, by: { cat: bytes }, days: { 'DD': bytes } } } }
const LIMIT = (Number(process.env.SFK_BANDWIDTH_GB) || 5) * 1073741824;
const ECONOMY_AT = 0.6;  // from 60% of the allowance: economy (more slowly, the same work)
const STRICT_AT = 0.85;  // from 85%: only what must be sent (the GitHub copy waits for the next month)
const OVERHEAD = 1.08;   // headers, TLS, retries: what is counted here is a little less than what Render counts

let pending = {}, pendingTotal = 0, lastFlush = 0, cache = null;
const month = (d) => (d || new Date()).toISOString().slice(0, 7);

/** Count n bytes sent out, of a kind (http.screens, http.workers, db.jobs, db.docs, github…). */
function add(cat, n) {
  const b = Math.max(0, Math.round(Number(n) || 0));
  if (!b) return;
  pending[cat] = (pending[cat] || 0) + b;
  pendingTotal += b;
  if (Date.now() - lastFlush > 10 * 60000) flush();
}
/** Written to the data every 10 minutes at most (a write of its own costs bandwidth too). */
function flush() {
  lastFlush = Date.now();
  if (!pendingTotal) return;
  const p = pending, t = pendingTotal;
  pending = {}; pendingTotal = 0;
  const m = month(), day = new Date().toISOString().slice(8, 10);
  try {
    store.update(KEY, { months: {} }, (d) => {
      d.months = d.months || {};
      const x = d.months[m] || (d.months[m] = { total: 0, by: {}, days: {} });
      x.total += t;
      for (const [k, v] of Object.entries(p)) x.by[k] = (x.by[k] || 0) + v;
      x.days[day] = (x.days[day] || 0) + t;
      for (const k of Object.keys(d.months).sort().slice(0, -3)) delete d.months[k];
      return d;
    });
    cache = null;
  } catch (_) { /* a counter only */ }
}
/** This month so far → { used (estimate, with overhead), limit, share, level: ok|economy|strict, by, days, perDay, projected } */
function view() {
  if (cache && Date.now() - cache.at < 30000 && cache.pt === pendingTotal) return cache.v;
  const d = store.read(KEY, null) || { months: {} };
  const x = (d.months || {})[month()] || { total: 0, by: {}, days: {} };
  const used = Math.round((x.total + pendingTotal) * OVERHEAD);
  const by = Object.assign({}, x.by);
  for (const [k, v] of Object.entries(pending)) by[k] = (by[k] || 0) + v;
  const now = new Date();
  const dayOf = now.getUTCDate(), daysIn = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const perDay = used / Math.max(1, dayOf - 1 + now.getUTCHours() / 24);
  const share = used / LIMIT;
  const v = { month: month(), used, limit: LIMIT, share, level: share >= STRICT_AT ? 'strict' : share >= ECONOMY_AT ? 'economy' : 'ok', by, days: x.days, perDay, projected: Math.round(perDay * daysIn) };
  cache = { at: Date.now(), v, pt: pendingTotal };
  return v;
}
const level = () => view().level;
const economy = () => level() !== 'ok';
const strict = () => level() === 'strict';

module.exports = { add, flush, view, level, economy, strict, LIMIT, ECONOMY_AT, STRICT_AT, KEY };
