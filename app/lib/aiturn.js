'use strict';
// SF Κέντρο — one Ollama, one graphics card: ONE model at a time, in turns (31/12, B227).
//
// The owner's PC (6 GB card): Ollama holds one model. A question for ANOTHER model makes it «evict» the loaded one, but
// every new question for the loaded one (keep_alive 15′) keeps it there — and the other question then waits for ever:
// measured 17′40″ for one question, with the card idle. The photos (gemma3), the fast model and every question of «Σύγκρινε
// τα μοντέλα» ended «άργησε πολύ» (120–180″ each). Two rules, both here:
//   · inside this program the questions of one model go together; whoever waits for another model gets its turn after
//     TURN_MS, and the loaded model is told to leave (keep_alive 0: Ollama first finishes what it is answering)
//   · a question still unanswered while ANOTHER program (the worker) has its own model loaded: the same, every NUDGE_MS
// The time a question waits for its turn is not counted in its own time limit.
// Only for an Ollama of this computer that holds one model (memory < 24 GB, as when the worker starts it, or
// OLLAMA_MAX_LOADED_MODELS=1). SFK_AI_ONE_MODEL=0 / 1 decides by hand.
const TURN_MS = () => Number(process.env.SFK_AI_TURN_MS) || 20000;
const NUDGE_MS = () => Number(process.env.SFK_AI_NUDGE_MS) || 20000;

function oneModel(base) {
  if (process.env.SFK_AI_ONE_MODEL === '0') return false;
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(String(base || ''))) return false;
  if (process.env.SFK_AI_ONE_MODEL === '1') return true;
  if (Number(process.env.OLLAMA_MAX_LOADED_MODELS) > 0) return Number(process.env.OLLAMA_MAX_LOADED_MODELS) === 1;
  return require('os').totalmem() / 1048576 < 24000;
}
const same = (a, b) => String(a || '').replace(/:latest$/, '').toLowerCase() === String(b || '').replace(/:latest$/, '').toLowerCase();

/** The models loaded now that are not `model` are told to leave. Nothing when it is loaded already. → names told */
async function letGo(base, model) {
  const told = [];
  try {
    const r = await fetch(base + '/api/ps', { signal: AbortSignal.timeout(2000) });
    if (!r.ok) return told;
    const j = await r.json();
    const names = ((j && j.models) || []).map((m) => m.name || m.model).filter(Boolean);
    if (names.some((n) => same(n, model))) return told;
    await Promise.all(names.map((n) => fetch(base + '/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: n, keep_alive: 0 }), signal: AbortSignal.timeout(3000) }).then((x) => x.text()).then(() => { told.push(n); }, () => {})));
  } catch (_) { /* Ollama not there: the question itself says so */ }
  return told;
}

const lanes = new Map(); // address → { model, busy, line: [{ model, at, go }] }
const laneOf = (base) => lanes.get(base) || lanes.set(base, { model: '', busy: 0, line: [] }).get(base);
/** May a question for `model` go now? (its model's turn, and nobody waiting too long for another one) */
function open(L, model) {
  if (!L.busy) return true;
  return same(L.model, model) && !L.line.some((x) => !same(x.model, L.model) && Date.now() - x.at >= TURN_MS());
}
function pump(L) {
  while (L.line.length) {
    // (free: the one waiting longest chooses the model · busy: those of the same model, while its turn lasts)
    const i = !L.busy ? 0 : L.line.findIndex((x) => open(L, x.model));
    if (i < 0) return;
    const x = L.line.splice(i, 1)[0];
    x.go(take(L, x.model));
  }
}
function take(L, model) { const changed = !same(L.model, model); L.model = model; L.busy++; return changed; }

/** Ask fn() when it is the turn of `model` on this Ollama. o: { signal } */
async function run(base, model, fn, o) {
  if (!model || !oneModel(base)) return fn();
  const L = laneOf(base), signal = o && o.signal;
  let changed;
  if (!L.line.length && open(L, model)) changed = take(L, model);
  else if (L.busy && open(L, model)) changed = take(L, model);
  else {
    changed = await new Promise((res, rej) => {
      const x = { model, at: Date.now(), go: (c) => { if (signal) signal.removeEventListener('abort', off); res(c); } };
      const off = () => { const i = L.line.indexOf(x); if (i >= 0) { L.line.splice(i, 1); rej(Object.assign(new Error('Σταμάτησε.'), { code: 'cancelled', cancelled: true, ai: true })); } };
      if (signal) { if (signal.aborted) return rej(Object.assign(new Error('Σταμάτησε.'), { code: 'cancelled', cancelled: true, ai: true })); signal.addEventListener('abort', off, { once: true }); }
      L.line.push(x);
    });
  }
  let timer = null, done = false;
  const nudge = () => { timer = setTimeout(async () => { await letGo(base, model); if (!done) nudge(); }, NUDGE_MS()); if (timer.unref) timer.unref(); };
  try {
    if (changed) await letGo(base, model);
    nudge();
    return await fn();
  } finally { done = true; clearTimeout(timer); L.busy--; pump(L); }
}
module.exports = { run, letGo, oneModel };
