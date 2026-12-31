'use strict';
// SF Κέντρο — (31/12 «βγάλε τους κωδικούς, να μην έχει όνομα χρήστη και κωδικό») who gets in without a password.
//  • THIS computer: the browser of the PC the program runs on. No question at all.
//  • Every other device (phone, another PC): it asks once and shows a number; a person who is already in presses «Ναι» for that
//    number. The device then stays in (lib/users.js sessions) until it is removed from Ρυθμίσεις → Συσκευές.
// Nothing here is written to disk: a question lives 10 minutes, in memory.
const crypto = require('crypto');

const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;
const LOCAL_NAME = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
// what a proxy or a tunnel on this computer adds: then the visitor is somewhere else, although the connection is ours
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'cf-connecting-ip', 'cf-ray', 'cf-visitor', 'cdn-loop', 'true-client-ip', 'via'];
/**
 * Is this request made by a browser of THIS computer? All of it must hold: the connection comes from this computer, the address
 * typed is this computer's own name (a made-up name that points here is refused), nothing says it was passed on from elsewhere,
 * and no other web page sent it.
 */
function isLocal(req) {
  const h = (req && req.headers) || {};
  if (!LOOPBACK.test((req.socket && req.socket.remoteAddress) || '')) return false;
  if (!LOCAL_NAME.test(String(h.host || ''))) return false;
  if (FORWARDED.some((k) => h[k] !== undefined)) return false;
  const site = String(h['sec-fetch-site'] || '');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  if (h.origin && h.origin !== 'http://' + h.host) return false;
  return true;
}

const LIVE_MS = 10 * 60000, REST_MS = 30 * 60000, PER_IP = 2, MAX = 12;
const asks = new Map(); // id → { id, secret, number, ip, ua, at, state }
const rest = new Map(); // ip → until (told «Όχι»)
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
let told = () => {};
/** fn(): called when the list of questions changes (the open screens are told at once). */
function whenChanged(fn) { told = fn; }
function sweep() {
  const now = Date.now();
  for (const [id, a] of asks) if (now - a.at > LIVE_MS) asks.delete(id);
  for (const [ip, t] of rest) if (t < now) rest.delete(ip);
}
function fail(msg, status) { const e = new Error(msg); e.status = status || 400; return e; }
/** A device asks to come in → { id, secret, number }: the number is shown there, and next to «Ναι» on the main computer. */
function ask(o) {
  sweep();
  const ip = String((o && o.ip) || '');
  if (rest.has(ip)) throw fail('Δεν δόθηκε άδεια από τον κύριο υπολογιστή. Δοκίμασε ξανά αργότερα.', 429);
  const mine = [...asks.values()].filter((a) => a.ip === ip && a.state === 'wait').sort((a, b) => a.at - b.at);
  while (mine.length >= PER_IP) asks.delete(mine.shift().id); // (the same device asked again: its older question goes)
  if ([...asks.values()].filter((a) => a.state === 'wait').length >= MAX) throw fail('Πολλές συσκευές ζητούν άδεια τώρα. Δοκίμασε ξανά σε λίγο.', 429);
  const used = new Set([...asks.values()].map((a) => a.number));
  let number; do { number = String(crypto.randomInt(10, 100)); } while (used.has(number));
  const id = crypto.randomBytes(9).toString('base64url'), secret = crypto.randomBytes(24).toString('base64url');
  // (kind 'pc': not a person's screen but a computer that offers to work for the program — lib of the worker, «join»)
  asks.set(id, { id, secret: sha(secret), number, ip, kind: o && o.kind === 'pc' ? 'pc' : 'screen', name: String((o && o.name) || '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 60), ua: String((o && o.ua) || '').slice(0, 160), at: Date.now(), state: 'wait' });
  told();
  return { id, secret, number, minutes: LIVE_MS / 60000 };
}
/** The device looks: { state: 'wait' | 'yes' | 'no' | 'gone', role }. A «yes» is taken once. */
function look(id, secret, kind) {
  sweep();
  const a = asks.get(String(id || ''));
  if (!a || a.kind !== (kind || 'screen') || !crypto.timingSafeEqual(a.secret, sha(secret || ''))) return { state: 'gone' };
  if (a.state === 'wait') return { state: 'wait' };
  asks.delete(a.id);
  return { state: a.state, role: a.role || 'admin' };
}
/** What waits for a person's «Ναι». */
function waiting() { sweep(); return [...asks.values()].filter((a) => a.state === 'wait').sort((a, b) => a.at - b.at).map((a) => ({ id: a.id, kind: a.kind, name: a.name, number: a.number, ip: a.ip, ua: a.ua, at: new Date(a.at).toISOString() })); }
function decide(id, yes, role) {
  sweep();
  const a = asks.get(String(id || ''));
  if (!a || a.state !== 'wait') throw fail('Η αίτηση έληξε. Ζήτα το ξανά από τη συσκευή.', 409);
  a.state = yes === true ? 'yes' : 'no';
  a.role = role === 'staff' ? 'staff' : 'admin';
  if (a.state === 'no') rest.set(a.ip, Date.now() + REST_MS);
  told();
  return { ok: true, state: a.state, kind: a.kind, name: a.name };
}
module.exports = { isLocal, ask, look, waiting, decide, whenChanged, _reset: () => { asks.clear(); rest.clear(); } };
