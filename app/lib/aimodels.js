'use strict';
// SF Κέντρο — which local model does which job (30/11: «Qwen για μαζικές εργασίες, Gemma για εικόνες, μοντέλο ανάλογα
// με τη δυσκολία»). Built on the one Ollama of the shop's computer — no new service, no subscription.
//
// Three ROLES, each a model installed in Ollama:
//   fast   — many small, easy questions (search phrases, a first look at a doubtful page): a small model (qwen2.5:3b)
//   strong — the questions that change something (a «same» taken away, texts, suggestions): the 7B (qwen2.5:7b)
//   vision — the photos (is it our model, our colour?): a model that SEES (gemma3:4b; qwen2.5vl as well)
// A fourth helper is a person's: Claude, by hand (lib/aiescalate.js — copy the hard cases, paste the answer back),
// never an API with a cost (rule 4).
//
// Who decides: the person's choice in Ρυθμίσεις → AI (per role), else the program from what is installed: never a
// model that is not there, never the vision role for a model Ollama does not say sees (capabilities «vision»), never an
// embedding model. With one model only, it does all the jobs (the roles just share it) — everything works as before.
// The AI is never proof and never approves: whatever the role, the answers only add doubt or wait for a person.
const ROLES = {
  fast: { label: 'Γρήγορο', text: 'μαζικές εύκολες ερωτήσεις: φράσεις αναζήτησης, πρώτη ματιά σε αμφίβολη σελίδα' },
  strong: { label: 'Δυνατό', text: 'ό,τι αλλάζει κάτι: κρίση «ίδιο / όχι ίδιο», κείμενα, προτάσεις τίτλου' },
  vision: { label: 'Όραση', text: 'φωτογραφίες: ίδιο μοντέλο, ίδιο χρώμα, άλλη έκδοση, αξεσουάρ' },
};
// what each kind of question needs (the task names written in the AI's log)
const TASK_ROLE = { chat: 'fast', review: 'fast', queries: 'fast', attrs: 'fast', kind: 'fast', judge1: 'fast', judge: 'strong', suggest: 'strong', text: 'strong', describe: 'strong', translate: 'strong', learn: 'strong', photo: 'vision', vision: 'vision' };
const roleOf = (task) => TASK_ROLE[String(task || '')] || 'strong';

// what is known of the models that suit this kind of computer (Ollama library, Q4 — the size is the download). «trial»:
// newer, not measured on this shop's questions yet — only offered for «Σύγκρινε τα μοντέλα» (lib/modelbench.js)
const CATALOG = [
  { name: 'qwen2.5:3b', role: 'fast', gb: 1.9, why: 'γρήγορο, καλό στα ελληνικά και στο JSON· χωράει δίπλα στο 7B στη μνήμη του υπολογιστή' },
  { name: 'qwen2.5:7b', role: 'strong', gb: 4.7, why: 'το σημερινό μοντέλο: η καλύτερη κρίση που χωράει σε κάρτα 6 GB' },
  { name: 'gemma3:4b', role: 'vision', gb: 3.3, why: 'βλέπει εικόνες (Google Gemma 3), καλό στα ελληνικά, χωράει σε κάρτα 6 GB' },
  { name: 'qwen2.5vl:3b', role: 'vision', gb: 3.2, why: 'βλέπει εικόνες (Qwen 2.5 VL)· εναλλακτικό του gemma3:4b' },
  { name: 'qwen3.5:4b', role: 'vision', gb: 3.3, why: 'νεότερο: βλέπει εικόνες και γράφει κείμενο, χωράει σε κάρτα 6 GB (θέλει ενημερωμένο Ollama)', trial: true },
];
const isEmbedding = (n) => /embed|bge-|minilm|e5-|nomic-bert/i.test(n);
const GB = 1073741824;

/** Which installed model sees: Ollama's word (capabilities), else the name is NOT enough (said as «unconfirmed»). */
function visionSet(vision) { return new Set((vision || []).map((v) => (typeof v === 'string' ? v : v.name))); }
function sizeOf(m) {
  if (m.size) return m.size;
  const p = String(m.params || m.name || '').match(/(\d+(?:\.\d+)?)\s*b\b/i);
  return p ? Number(p[1]) * 0.6 * GB : 0;
}
function find(models, wanted) {
  const w = String(wanted || '').trim().toLowerCase();
  if (!w) return null;
  return models.find((m) => m.name.toLowerCase() === w) || models.find((m) => m.name.toLowerCase() === w + ':latest') || models.find((m) => m.name.toLowerCase().startsWith(w + (w.includes(':') ? '' : ':'))) || null;
}

/**
 * The installed models → which does which role. models: [{ name, size, params }] or names · vision: the models Ollama
 * says see · cfg: settings.localAI ({ model, models: { fast, strong, vision } }) → { fast, strong, vision } each
 * { model, how, note } (model '' = nobody can do it), and notes[] (what to do — in words).
 */
function assign(models0, vision, cfg) {
  const c = cfg || {};
  const want = c.models || {};
  const models = (models0 || []).map((m) => (typeof m === 'string' ? { name: m } : m)).filter((m) => m && m.name && !isEmbedding(m.name) && !m.embedding);
  const sees = visionSet(vision);
  const out = { fast: null, strong: null, vision: null, notes: [] };
  // strong: the person's choice for the role → the model chosen before the roles (localAI.model) → the biggest text model
  // that fits a card of 6 GB (a 14B would crawl on its processor), the families that do Greek JSON well first
  const chosen = (role, name) => { const m = find(models, name); if (name && !m) out.notes.push(`Το μοντέλο «${name}» για «${ROLES[role].label}» δεν είναι εγκατεστημένο (ollama pull ${name}).`); return m; };
  let s = chosen('strong', want.strong) || chosen('strong', c.model);
  let how = s ? 'επιλογή σου' : '';
  if (!s) {
    const fit = models.filter((m) => sizeOf(m) <= 6.2 * GB && !(sees.has(m.name) && models.some((x) => !sees.has(x.name))));
    const pool = fit.length ? fit : models;
    s = pool.slice().sort((a, b) => (/qwen|gemma|llama|mistral/i.test(b.name) - /qwen|gemma|llama|mistral/i.test(a.name)) || sizeOf(b) - sizeOf(a))[0] || null;
    how = s ? 'αυτόματα (το μεγαλύτερο που χωράει)' : '';
  }
  out.strong = { model: s ? s.name : '', how };
  // fast: chosen, else a clearly smaller text model (not a toy: ≥ ~1 GB), else the strong one does both
  let f = chosen('fast', want.fast);
  how = f ? 'επιλογή σου' : '';
  if (!f && s) {
    const small = models.filter((m) => m.name !== s.name && !sees.has(m.name) && sizeOf(m) >= 1.0 * GB && sizeOf(m) <= 0.65 * sizeOf(s)).sort((a, b) => sizeOf(b) - sizeOf(a));
    f = small[0] || null;
    how = f ? 'αυτόματα (μικρότερο μοντέλο)' : '';
  }
  out.fast = f ? { model: f.name, how } : { model: s ? s.name : '', how: s ? 'το ίδιο με το «Δυνατό» (δεν υπάρχει μικρότερο)' : '', shared: true };
  // vision: only a model that really sees
  let v = want.vision ? find(models, want.vision) : null;
  if (want.vision && !v) out.notes.push(`Το μοντέλο «${want.vision}» για «Όραση» δεν είναι εγκατεστημένο (ollama pull ${want.vision}).`);
  if (v && sees.size && !sees.has(v.name)) { out.notes.push(`Το «${v.name}» δεν βλέπει εικόνες κατά το Ollama· η «Όραση» μένει κλειστή.`); v = null; }
  how = v ? 'επιλογή σου' : '';
  if (!v && !want.vision) { const vs = models.filter((m) => sees.has(m.name)).sort((a, b) => /gemma3/i.test(b.name) - /gemma3/i.test(a.name) || sizeOf(a) - sizeOf(b)); v = vs[0] || null; how = v ? 'αυτόματα (βλέπει εικόνες)' : ''; }
  out.vision = { model: v ? v.name : '', how };
  if (!s) out.notes.push('Κανένα μοντέλο κειμένου: στο PC τρέξε «ollama pull qwen2.5:7b».');
  return out;
}

/**
 * What to install on this computer for the roles that are missing (or shared), sized for its memory: { role, model,
 * gb, cmd, why }. hw: { ramMB, vramMB } (vramMB 0 = not known). Never more than the computer can hold.
 */
function recommend(A, hw) {
  const h = hw || {};
  const out = [];
  const vram = Number(h.vramMB) || 0, ram = Number(h.ramMB) || 0;
  const room = vram ? vram / 1024 : ram ? Math.min(8, ram / 1024 / 3) : 6;
  for (const role of ['strong', 'fast', 'vision']) {
    const cur = A[role];
    if (cur && cur.model && !cur.shared) continue;
    const pick = CATALOG.find((x) => x.role === role && !x.trial && x.gb <= room + 0.2);
    if (!pick) continue;
    out.push({ role, label: ROLES[role].label, model: pick.name, gb: pick.gb, cmd: 'ollama pull ' + pick.name, why: pick.why });
  }
  return out;
}

/**
 * The body of a question for Ollama: never think aloud. (23/12) Said to EVERY model, not by its name: the newer Ollama
 * makes a model that can think (Gemma 4, Qwen 3.5 …) do it by itself when it is not told otherwise — minutes instead of
 * seconds, and an answer cut before it begins. A model that cannot think, and an older Ollama, simply ignore it.
 */
function bodyFor(model, body) { return Object.assign({ think: false }, body); }

/**
 * The computer's AI queue: who goes next when several runners wait (one Ollama, one card). The model that is loaded
 * first — a change of model on a 6 GB card means unloading one and loading the other (seconds each time) — unless
 * someone has waited too long (fair: nobody waits forever). queue: [{ model, at }] → index.
 */
function nextIndex(queue, loaded, now, maxWait) {
  if (!queue.length) return -1;
  // (10/12 «κάθε εργασία AI αμέσως») what a person waits for (a question to the AI, the research of ONE product) goes
  //  before the research's own questions — the loaded model first among them
  const firsts = queue.map((x, i) => (x.first ? i : -1)).filter((i) => i >= 0);
  if (firsts.length) { if (loaded) { const k = firsts.find((i) => queue[i].model === loaded || !queue[i].model); if (k != null) return k; } return firsts[0]; }
  const t = now || Date.now(), mw = maxWait || 15000;
  if (t - (queue[0].at || t) >= mw) return 0;
  if (loaded) { const k = queue.findIndex((x) => x.model === loaded || !x.model); if (k >= 0) return k; }
  return 0;
}

/** Per role and model: questions, time, tokens, failures — from the AI's log (lib/localai logUse). */
function usage(log) {
  const items = (log && log.items) || [];
  const by = {};
  for (const x of items) {
    if (x.task === 'bench') continue; // (the comparison of the models: not work of the program)
    const r = roleOf(x.task);
    const k = r + '|' + (x.model || '');
    const b = by[k] || (by[k] = { role: r, model: x.model || '', calls: 0, ms: 0, tokens: 0, failed: 0 });
    b.calls += Number(x.calls) || 1; b.ms += Number(x.ms) || 0; b.tokens += (Number(x.tokens) || 0) + (Number(x.promptTokens) || 0); b.failed += x.calls != null ? Number(x.failed) || 0 : x.ok === false ? 1 : 0; // (a line of a job counts all its questions)
  }
  return Object.values(by).map((b) => Object.assign(b, { avgMs: b.calls ? Math.round(b.ms / b.calls) : 0 })).sort((a, b) => b.calls - a.calls);
}

/**
 * (11/12 «πολλές εργασίες AI μαζί») how many questions go to one Ollama at once, from what the computer HAS: the card's
 * memory first (each extra question needs room for its own context next to the model), else the computer's memory (CPU
 * only). SFK_AI_PARALLEL wins. Ollama keeps in its own line what does not fit — more never breaks, it only waits.
 * hw: { ramMB, vramMB } → 2…6
 */
function parallelFor(hw) {
  const env = Number(process.env.SFK_AI_PARALLEL);
  if (env > 0) return Math.max(1, Math.min(8, Math.floor(env)));
  const h = hw || {};
  const vram = Number(h.vramMB) || 0, ram = Number(h.ramMB) || 0;
  if (vram) return vram >= 16000 ? 6 : vram >= 10000 ? 4 : vram >= 6000 ? 3 : 2;
  return ram >= 64000 ? 4 : ram >= 32000 ? 3 : 2;
}
module.exports = { parallelFor, ROLES, TASK_ROLE, CATALOG, roleOf, assign, recommend, bodyFor, nextIndex, usage, sizeOf };
