'use strict';
// SF Κέντρο — (23/12/2026) whole catalogs read GENTLY: the pace follows the shop's own answers.
// A page of 100 products is heavy work for a shop (2–3″ of PHP and database). Reading ours at a steady pace, page 61 of
// 116 took 4″ instead of 2″, page 70 took 40″, and then the shop answered nobody for ~20 minutes: every answer that is
// late means the shop still works on it, and the next request is added on top. Before, a late page was asked AGAIN three
// times, two pages at once — the worst thing to do to a shop that has fallen behind. Now, for each shop by itself:
//   · an answer much slower than its first ones (3 times, over 2,5″) or over 8″ → one page at a time, and a rest as long
//     as the answer took (half the shop's time stays free for its customers) until 5 quick answers in a row
//   · no answer / an error of the shop → a real pause (30″, 90″) before the same page is asked again, alone
//   · still nothing → the reading stops and says so; the last whole catalog stays, and nothing is asked until later
// Cloudflare's own refusals and a suspended domain are not waited for here (lib/http.js says which one it is).
const http = require('./http');

const conf = () => {
  const n = (k, d) => { const v = Number(process.env[k]); return process.env[k] !== undefined && process.env[k] !== '' && v >= 0 ? v : d; };
  return {
    slow: n('SFK_GENTLE_SLOW_MS', 8000), floor: n('SFK_GENTLE_FLOOR_MS', 2500), restMax: n('SFK_GENTLE_REST_MS', 60000), timeout: n('SFK_GENTLE_TIMEOUT_MS', 0),
    // an error that came at once is tried after 3″, then 30″, then 90″ · a shop that did not answer in time: 30″, then 90″
    waits: (process.env.SFK_GENTLE_WAITS || '3000,30000,90000').split(',').map(Number).filter((x) => x >= 0),
  };
};
const hosts = new Map();
const hostOf = (u) => { try { return new URL(u).host; } catch (_) { return String(u); } };
function of(url) {
  const h = hostOf(url);
  let s = hosts.get(h);
  if (!s) { s = { host: h, active: 0, times: [], base: 0, slow: false, good: 0, until: 0, down: null, downAt: 0 }; hosts.set(h, s); }
  return s;
}
/** A new reading of this shop: its usual speed is measured anew. */
function begin(url) { const s = of(url); s.times = []; s.base = 0; s.slow = false; s.good = 0; s.until = 0; s.down = null; }

const stopped = () => new http.HttpError('Σταμάτησε.', { cancelled: true, fatal: true });
async function take(s, width, signal, cancelled) {
  for (;;) {
    if ((signal && signal.aborted) || (cancelled && cancelled())) throw stopped();
    // (the other page of the same reading has just given up on this shop: this one does not go on asking)
    if (s.down && Date.now() - s.downAt < 60000) throw s.down;
    const rest = s.until - Date.now();
    if (rest <= 0 && s.active < (s.slow ? 1 : width)) { s.active++; return; }
    await http.nap(Math.min(500, Math.max(rest, 25)), signal);
  }
}
function answered(s, ms, c, hooks) {
  if (s.times.length < 5) { s.times.push(ms); s.base = s.times.slice().sort((a, b) => a - b)[Math.floor(s.times.length / 2)]; }
  const late = ms > c.slow || (ms > c.floor && s.times.length >= 3 && ms > 3 * s.base);
  if (late) {
    if (!s.slow && hooks.onSlow) { try { hooks.onSlow(ms); } catch (_) { /* a message only */ } }
    s.slow = true; s.good = 0;
  } else if (s.slow && ++s.good >= 5) { s.slow = false; s.good = 0; if (hooks.onFast) { try { hooks.onFast(); } catch (_) { /* a message only */ } } }
  s.until = s.slow ? Date.now() + Math.min(ms, c.restMax) : 0;
}

/**
 * One page of a catalog, as JSON. opts: as lib/http.js (gap, timeout, headers, signal) · hooks: { width (2), cancelled,
 * onSlow(ms), onFast(), onPause(ms, error) }. Throws the shop's own error, or — after the pauses — one with `down: true`.
 */
async function getJson(url, opts, hooks) {
  hooks = hooks || {};
  const c = conf(), s = of(url), signal = opts && opts.signal;
  for (let i = 0; ; i++) {
    await take(s, hooks.width || 2, signal, hooks.cancelled);
    let err = null, r = null;
    try { r = await http.getJson(url, Object.assign({ timeout: 60000 }, opts, { retries: 0 }, c.timeout ? { timeout: c.timeout } : {})); } catch (e) { err = e; } finally { s.active--; }
    if (!err) { answered(s, r.ms, c, hooks); return r; }
    if (err.cancelled || err.cf || err.fatal || err.suspended || !(err.network || err.status >= 500 || err.status === 429)) throw err;
    // the shop did not manage: alone from now on, after a pause
    s.slow = true; s.good = 0;
    if (err.timeout && i === 0) i = 1; // (it had a whole minute: 3″ more is no pause)
    if (i >= c.waits.length) {
      s.until = 0; s.downAt = Date.now();
      s.down = new http.HttpError(`${err.message.replace(/\.$/, '')} — ζητήθηκε ξανά μετά από παύσεις και δεν απάντησε. Η ανάγνωση σταμάτησε για να μη φορτωθεί άλλο· κρατιέται ο προηγούμενος κατάλογος.`, { status: err.status, network: err.network, timeout: err.timeout, down: true, fatal: true });
      throw s.down;
    }
    const wait = Math.max(c.waits[i], Math.min(120000, (Number(err.retryAfter) || 0) * 1000));
    s.until = Math.max(s.until, Date.now() + wait);
    if (hooks.onPause) { try { hooks.onPause(wait, err); } catch (_) { /* a message only */ } }
  }
}

module.exports = { begin, getJson, _of: of };
