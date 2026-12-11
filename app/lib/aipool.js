'use strict';
// SF Κέντρο — (2/12: «κάνε κάτι με την ταχύτητα … και διασφάλισε την αποθήκευση και αξιοποίηση των δεδομένων από τα AI
// με ρόλους») δύο πράγματα κοινά σε κάθε παρτίδα του AI:
//
//  1. ΤΑΧΥΤΗΤΑ: οι ερωτήσεις μιας παρτίδας πάνε στο Ollama ΔΥΟ-ΔΥΟ (SFK_AI_PARALLEL, 1–4). Το Ollama απαντά παράλληλα όσες
//     χωράει η κάρτα γραφικών (OLLAMA_NUM_PARALLEL)· αν χωράει μία, τις βάζει απλώς στη σειρά — καμία ζημιά, καμία
//     αλλαγή στις απαντήσεις. Ό,τι έχει ήδη απαντηθεί δεν ξαναρωτιέται: η ΙΔΙΑ ερώτηση (ίδιο κείμενο) μέσα σε μια παρτίδα
//     ρωτιέται μία φορά και η απάντηση πάει σε όλα τα προϊόντα που την έχουν (π.χ. ίδιος τίτλος, ίδια κατηγορία, ίδια μάρκα).
//  2. ΑΠΟΘΗΚΕΥΣΗ / ΑΞΙΟΠΟΙΗΣΗ: κάθε απάντηση κρατά τον ρόλο του μοντέλου (γρήγορο / δυνατό / όραση), το μοντέλο, την
//     έκδοση ανάγνωσης και το ΑΚΑΤΕΡΓΑΣΤΟ κείμενο (σύντομο). Όταν διορθώνεται ο τρόπος ανάγνωσης (όπως 2/12: «Όχι αντίφαση»
//     διαβαζόταν ως αντίφαση), οι παλιές απαντήσεις ξαναδιαβάζονται από το κείμενό τους — χωρίς νέα ερώτηση στο AI.
//     Μετρητές: πόσες απαντήσεις ξαναχρησιμοποιήθηκαν αντί για ερώτηση (`saved`) — φαίνονται στη σελίδα AI.
const store = require('./store');
const U = require('./util');

// (11/12) by the computer: the card / the memory decide (aimodels.parallelFor), 2…6; SFK_AI_PARALLEL wins
let hwSeen = null;
function setHardware(hw) { if (hw && (hw.vramMB || hw.ramMB)) hwSeen = { ramMB: Number(hw.ramMB) || 0, vramMB: Number(hw.vramMB) || 0 }; }
const PARALLEL = () => require('./aimodels').parallelFor(hwSeen || { ramMB: Math.round(require('os').totalmem() / 1048576) });
const STATS = 'ai-reuse';

/**
 * Run `work(item)` over `items`, `parallel` at a time, in order of start. `stop()` true → no new item starts.
 * work returns anything; a thrown error with `fatal` stops the others from starting. → results (same order).
 */
// (2/12 «οι έρευνες δεν προχωράνε όλες μαζί») the research of the internet asks the SAME Ollama (one card, one model at a
// time): while it waits for an answer, the AI's own batches (photos, titles, matches) step aside for a moment before
// each next question — the research is never held behind a long batch. Set by the program (server.js).
let yieldFn = null;
function setYield(fn) { yieldFn = typeof fn === 'function' ? fn : null; }
async function yieldNow(maxMs) {
  if (!yieldFn) return 0;
  const t0 = Date.now(), lim = maxMs || 30000; // (11/12: ≤30″ — the batches step aside, they never stand still)
  let waited = false;
  try { while (yieldFn() && Date.now() - t0 < lim) { waited = true; await new Promise((r) => setTimeout(r, 1500)); } } catch (_) { /* never stops the batch */ }
  return waited ? Date.now() - t0 : 0;
}
async function pool(items, work, o) {
  const opt = o || {};
  const n = Math.max(1, Math.min(items.length || 1, opt.parallel || PARALLEL()));
  const out = new Array(items.length);
  let next = 0, halted = false;
  async function lane() {
    while (!halted) {
      const i = next++;
      if (i >= items.length) return;
      if (opt.stop && opt.stop()) { halted = true; return; }
      if (!opt.noYield) await yieldNow();
      try { out[i] = await work(items[i], i); } catch (e) { out[i] = { error: e }; if (e && e.fatal) halted = true; }
    }
  }
  await Promise.all(Array.from({ length: n }, lane));
  return out;
}

/** The same question asked once in a batch: key(item) → one promise shared by every item with that key. */
function sharer() {
  const m = new Map();
  let shared = 0;
  return {
    ask(key, fn) { if (m.has(key)) { shared++; return m.get(key); } const p = fn(); m.set(key, p); p.catch(() => m.delete(key)); return p; },
    get shared() { return shared; },
  };
}

/** What every kept AI answer carries: role, model, reading version, the raw text (short) — for re-reading later. */
function meta(task, a, v) {
  let role = '';
  try { role = require('./aimodels').roleOf(task); } catch (_) { role = ''; }
  return { role, model: (a && a.model) || '', v, raw: String((a && a.text) || '').replace(/\s+/g, ' ').slice(0, 240), ms: (a && a.ms) || undefined };
}

/** Count what was saved (answers reused instead of asked again, questions shared in a batch). */
function count(kind, n, what) {
  if (!n) return;
  try { store.update(STATS, { kinds: {} }, (d) => { d.kinds = d.kinds || {}; const k = d.kinds[kind] || (d.kinds[kind] = { reread: 0, shared: 0, since: U.nowIso() }); k[what] = (k[what] || 0) + n; k.at = U.nowIso(); return d; }); } catch (_) { /* a count only */ }
}
const stats = () => store.read(STATS, null) || { kinds: {} };

/**
 * «Τι κρατά το AI»: every place the AI's answers are kept — how many, by which role / model, how many with the raw text
 * (re-readable), how many are used now, the size, and whether they are in the database (they live through every
 * update / push). Read from what is kept: nothing is asked.
 */
function memory() {
  const fs = require('fs');
  const path = require('path');
  const AM = require('./aimodels');
  const ROLE = (AM.ROLES && Object.fromEntries(Object.entries(AM.ROLES).map(([k, v]) => [k, v.label]))) || {};
  const sizeOf = (key) => { try { return fs.statSync(path.join(store.dir(), key + '.json')).size; } catch (_) { return 0; } };
  const area = (id, label, key, items, roleDefault, used) => {
    const list = Object.values(items || {});
    const by = {};
    for (const x of list) { const r = x.role || roleDefault; const m = x.model || '—'; const k = r + '|' + m; (by[k] = by[k] || { role: r, roleLabel: ROLE[r] || r, model: m, n: 0 }).n++; }
    return { id, label, key, n: list.length, raw: list.filter((x) => x.raw).length, used: used == null ? list.length : used, errors: list.filter((x) => x.error || x.unclear).length,
      by: Object.values(by).sort((a, b) => b.n - a.n), kb: Math.round(sizeOf(key) / 1024), last: list.reduce((a, x) => (x.at && x.at > a ? x.at : a), '') };
  };
  const out = [];
  try { const sh = require('./aishift'); const items = (store.read(sh.REVIEW, null) || {}).items || {}; out.push(area('review', 'Έλεγχος εγκεκριμένων τίτλων', sh.REVIEW, items, 'fast', Object.values(items).filter((x) => x.v >= 2 && !x.unclear).length)); } catch (_) { /* none */ }
  try { const acc = require('./accuracy'); const items = (store.read(acc.KEY, null) || {}).ai || {}; out.push(area('matches', 'Δεύτερη γνώμη στις αντιστοιχίες τιμών', acc.KEY, items, 'strong', Object.values(items).filter((x) => x.v >= 2).length)); } catch (_) { /* none */ }
  try { const items = (store.read('photo-vision', null) || {}).items || {}; out.push(area('photos', 'Φωτογραφίες (όραση)', 'photo-vision', items, 'vision', Object.values(items).filter((x) => !x.error).length)); } catch (_) { /* none */ }
  try { const c = store.read('ai-cache', null) || {}; const items = {}; for (const [k, x] of Object.entries(c)) items[k] = { at: x.at, model: (x.v && x.v.model) || '', role: /^(judge1|queries|attrs|kind)/.test(k) ? 'fast' : 'strong' }; out.push(area('research', 'Έρευνα internet (κρίση σελίδων, ερωτήματα)', 'ai-cache', items, 'strong')); } catch (_) { /* none */ }
  let db = { enabled: false };
  try { const st = require('./pgsave').status(); db = { enabled: !!st.enabled, savedAt: st.savedAt, blocked: !!st.blocked }; } catch (_) { /* none */ }
  const st = stats().kinds || {};
  const saved = Object.values(st).reduce((a, x) => a + (x.reread || 0) + (x.shared || 0), 0);
  return { areas: out, saved, byKind: st, parallel: PARALLEL(), db,
    text: `${out.reduce((a, x) => a + x.n, 0).toLocaleString('el-GR')} απαντήσεις του AI φυλαγμένες${db.enabled ? ' στη βάση (μένουν σε κάθε ενημέρωση)' : ' στον φάκελο του προγράμματος'} · ${saved.toLocaleString('el-GR')} ερωτήσεις γλιτώθηκαν (ίδια ερώτηση / ξαναδιάβασμα) · ${PARALLEL()} ερωτήσεις ταυτόχρονα.` };
}

module.exports = { setHardware, pool, sharer, meta, count, stats, memory, setYield, yieldNow, PARALLEL, STATS };
