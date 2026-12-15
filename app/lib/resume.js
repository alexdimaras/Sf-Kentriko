'use strict';
// SF Κέντρο — ΣΥΝΕΧΕΙΑ ΜΕΤΑ ΤΟ ΚΛΕΙΣΙΜΟ (14/12 owner: «διασταύρωση μαρκών και AI θέλω να έχει μνήμη αν κλείνω και ανοίγω
// το πρόγραμμα … όπως θυμάται για την έρευνα και συνεχίζει. Να θυμάται για όλα τα άλλα»).
//
// The research already goes on after a restart: its work is in the queue (database). The other long works lived only in
// memory — «Έλεγξε όλες τις μάρκες», the AI's «όλα» buttons and their line, the search of the suppliers' pages… — and a
// close / «Ενημέρωση» / a crash forgot them: the person had to press again, and nobody said so.
//
// Now every such work writes here what is LEFT of it (e.g. the brands not checked yet), and takes it out only when it
// really ends: finished, or stopped by a person («Σταμάτα»). A close of the program, an update, a crash or «Παύση» keep
// it; at the next start (and at «Συνέχεια») each one is started again by its own starter with what was left — never
// from the beginning, never twice (one of each kind, as always).
const store = require('./store');

const KEY = 'resume-work';
const MAX_AGE_MS = 14 * 864e5; // older than two weeks: the world has changed, it is not started again by itself
const starters = new Map(); // kind → (args, rec) => result of the start
let holding = () => false; // closing / paused: an end now is not «finished»

function all() { const d = store.read(KEY, null); return d && typeof d === 'object' ? d : {}; }

/** A kind of work that can go on after a restart, and how to start it again with what was left. */
function register(kind, starter) { starters.set(kind, starter); }
/** While this says true (the program closes, «Παύση»), the works that stop are kept, not taken out. */
function setHolding(fn) { holding = typeof fn === 'function' ? fn : () => false; }

/**
 * Remember a work (or what is left of it). id: one per running work (e.g. the job's type); kind: its starter;
 * args: what the starter needs (small: names, ids — never product data). The same id again = the newer «what is left».
 */
function keep(id, kind, args, o) {
  if (!id || !kind) return null;
  o = o || {};
  const rec = { id: String(id), kind: String(kind), args: args == null ? null : args, label: String(o.label || '').slice(0, 160), auto: !!o.auto, by: String(o.by || '').slice(0, 60), left: Number(o.left) || 0, total: Number(o.total) || 0, startedAt: o.startedAt || new Date().toISOString(), at: new Date().toISOString() };
  // (many small updates — one per brand checked — become one write within 2″; the close flushes it)
  store.updateSoon(KEY, {}, (d) => { const prev = d[rec.id]; if (prev && prev.startedAt) rec.startedAt = prev.startedAt; if (prev && prev.restarts) rec.restarts = prev.restarts; d[rec.id] = rec; return d; }, 2000);
  return rec;
}
/**
 * The work ended. `how`: 'done' | 'stopped' (a person) | 'error' | 'interrupted' (the program closes / pauses).
 * Kept only when it was interrupted (also: an end while the program closes or is paused counts as interrupted).
 */
function end(id, how) {
  if (!id) return false;
  if (how === 'interrupted' || (how !== 'stopped' && holding())) return false;
  const d = all();
  if (!d[id]) return false;
  store.updateSoon(KEY, {}, (x) => { delete x[id]; return x; }, 500);
  return true;
}
function forget(id) { const d = all(); if (!d[id]) return false; store.updateSoon(KEY, {}, (x) => { delete x[id]; return x; }, 500); return true; }

/** What waits to go on (for the screens): newest first. */
function list() { return Object.values(all()).sort((a, b) => String(b.at).localeCompare(String(a.at))); }

/**
 * Start again every work that was left (at the start of the program, at «Συνέχεια»). Each starter gets its args and
 * answers like the button does. → [{ id, kind, label, ok, text }]
 */
function restoreAll(o) {
  o = o || {};
  const out = [];
  const now = Date.now();
  for (const rec of list()) {
    const age = now - (Date.parse(rec.at) || 0);
    if (age > MAX_AGE_MS) { forget(rec.id); out.push({ id: rec.id, kind: rec.kind, label: rec.label, ok: false, text: 'πολύ παλιό (πάνω από 2 εβδομάδες) — δεν ξεκινά μόνο του' }); continue; }
    if (rec.auto && o.skipAuto) continue;
    const fn = starters.get(rec.kind);
    if (!fn) continue; // (its starter is not registered in this program: it waits)
    let r = null;
    try { r = fn(rec.args, rec); } catch (e) { r = { error: true, text: e.message }; }
    const text = r && r.text ? String(r.text) : '';
    // nothing left to do (all done meanwhile): it is not kept for ever
    if (r && (r.nothing || (r.text && /τίποτα δεν μένει|καμία μάρκα δεν περιμένει/i.test(r.text)))) forget(rec.id);
    else store.updateSoon(KEY, {}, (d) => { if (d[rec.id]) d[rec.id].restarts = (d[rec.id].restarts || 0) + 1; return d; }, 2000);
    out.push({ id: rec.id, kind: rec.kind, label: rec.label, ok: !(r && r.error), text });
  }
  return out;
}

module.exports = { KEY, register, setHolding, keep, end, forget, list, restoreAll, _starters: starters };
