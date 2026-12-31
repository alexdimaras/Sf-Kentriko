'use strict';
// People and devices of the shared (server) mode.
//  • (31/12) No user name and no password: this computer comes in by itself, any other device after one «Ναι» (lib/devices.js).
//  • Sessions: a random id in an HttpOnly, SameSite=Strict cookie; only its hash is kept on disk, so a copy of the data folder
//    cannot be used to come in. A device stays in until it is removed, or unused for 400 days.
//  • Every call also needs the session's own CSRF token in a header (a page of another site cannot send it).
// (The password hashes of before stay in «users» untouched and unused: an older version of the program can still read them.)
const crypto = require('crypto');
const store = require('./store');
const U = require('./util');

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function all() { return store.read('users', []); }
function publicView(u) { return u ? { id: u.id, user: u.user, name: u.name, role: u.role, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null } : null; }
function list() { return all().map(publicView); }
function count() { return all().length; }
function byId(id) { return all().find((u) => u.id === id) || null; }

/** The person a device belongs to: the owner (administrator) or «Υπάλληλος» (all the work, no settings). Made when first needed. */
function person(role) {
  const r = role === 'staff' ? 'staff' : 'admin';
  const have = all().find((u) => u.role === r);
  if (have) return have;
  const name = (r === 'admin' && (process.env.SFK_ADMIN_NAME || process.env.SFK_ADMIN_USER)) || (r === 'admin' ? 'Ιδιοκτήτης' : 'Υπάλληλος');
  const u = { id: U.uid('u'), user: r === 'admin' ? String(process.env.SFK_ADMIN_USER || 'admin').toLowerCase() : 'staff', name, role: r, createdAt: U.nowIso() };
  store.update('users', [], (l) => { l.push(u); return l; });
  return u;
}
/** The name that is written next to the decisions. */
function rename(id, name) {
  const n = U.collapse(String(name || '')).slice(0, 60);
  if (!n) throw new Error('Γράψε ένα όνομα.');
  let out = null;
  store.update('users', [], (l) => { const u = l.find((x) => x.id === id); if (u) { u.name = n; out = publicView(u); } return l; });
  if (!out) throw new Error('Δεν βρέθηκε.');
  return out;
}

// ---------- sessions (one per device) ----------
const IDLE_DAYS = 400;
let sessions = null; // sha(sid) -> { uid, csrf, createdAt, lastSeen, ip, ua, local }
let dirty = false;
function load() {
  if (sessions) return sessions;
  sessions = new Map(Object.entries(store.read('sessions', {})));
  // (sessions of the version with passwords: the ones that had ended by its rules — 30 days, or an hour when not «remembered» — do
  //  not come back to life under the new rule; the rest stay in)
  const now = Date.now();
  for (const [k, s] of sessions) { if (s.local !== undefined) continue; if (now - s.lastSeen > (s.long ? 30 * 864e5 : 36e5)) sessions.delete(k); else s.local = false; dirty = true; }
  return sessions;
}
function flush() { if (!dirty || !sessions) return; dirty = false; store.write('sessions', Object.fromEntries(sessions)); }
setInterval(flush, 5 * 60 * 1000).unref();

const LOCAL_KEEP = 12; // (browsers and windows of this computer: it comes in again by itself, so the oldest ones simply leave)
/** @param {{ id: string }} u  @param {{ ip?: string, ua?: string, local?: boolean }} o */
function startSession(u, o) {
  load();
  const now = Date.now();
  for (const [k, s] of sessions) if (now - s.lastSeen > IDLE_DAYS * 864e5) sessions.delete(k);
  if (o && o.local) { const l = [...sessions].filter(([, s]) => s.local).sort((a, b) => b[1].lastSeen - a[1].lastSeen); for (const [k] of l.slice(LOCAL_KEEP - 1)) sessions.delete(k); }
  const sid = crypto.randomBytes(32).toString('base64url');
  const s = { uid: u.id, csrf: crypto.randomBytes(24).toString('base64url'), createdAt: now, lastSeen: now, ip: String((o && o.ip) || ''), ua: String((o && o.ua) || '').slice(0, 160), local: !!(o && o.local) };
  sessions.set(sha(sid), s);
  dirty = true; flush();
  store.update('users', [], (l) => { const x = l.find((y) => y.id === u.id); if (x) x.lastLoginAt = U.nowIso(); return l; });
  return { sid, csrf: s.csrf, user: publicView(byId(u.id)) };
}
/** The session of a cookie value, or null (removed, 400 days unused, person gone). */
function session(sid, touch) {
  if (!sid) return null;
  load();
  const k = sha(sid);
  const s = sessions.get(k);
  if (!s) return null;
  const now = Date.now();
  const u = byId(s.uid);
  if (!u || now - s.lastSeen > IDLE_DAYS * 864e5) { sessions.delete(k); dirty = true; return null; }
  if (touch) { s.lastSeen = now; dirty = true; }
  return { key: k, csrf: s.csrf, user: publicView(u), uid: u.id };
}
// A device taken away (a lost phone) must stay away after a restart: whoever keeps the data outside this machine is told at
// once (server.js saves it there and confirms).
const onEnd = [];
function whenEnded(fn) { onEnd.push(fn); }
function ended() { for (const fn of onEnd) { try { fn(); } catch (_) { /* a listener never breaks a removal */ } } }
/** Every other device out; the one that asks stays. */
function endOthers(currentKey) { load(); for (const k of [...sessions.keys()]) if (k !== currentKey) sessions.delete(k); dirty = true; flush(); ended(); }
/** One device out, by the short id the list shows. */
function endById(id) {
  load();
  const keys = [...sessions.keys()].filter((k) => id && String(id).length === 12 && k.startsWith(String(id)));
  if (keys.length !== 1) throw new Error('Η συσκευή δεν βρέθηκε (ίσως έχει ήδη βγει).');
  sessions.delete(keys[0]); dirty = true; flush(); ended();
}
/** The devices that are in; `current` = the one that asks, `local` = this computer. */
function active(currentKey) {
  load();
  const out = [];
  for (const [k, s] of sessions) { const u = byId(s.uid); if (u) out.push({ id: k.slice(0, 12), user: u.name, role: u.role, since: new Date(s.createdAt).toISOString(), lastSeen: new Date(s.lastSeen).toISOString(), ip: s.ip, ua: s.ua, local: !!s.local, current: k === currentKey }); }
  return out.sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
}

module.exports = { whenEnded, list, count, person, rename, session, startSession, endOthers, endById, active, flush, publicView, byId };
