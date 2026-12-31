'use strict';
// Optional free AI that runs on the shop's own PC (Ollama, https://ollama.com). No subscription, no data leaves the PC.
//
// One path, the same everywhere:
//   • the address of Ollama: resolveUrl() — the address written in the settings (of this program, or of the worker
//     with «node worker.js ollama <address>»), else SFK_OLLAMA_URL, else http://127.0.0.1:11434;
//   • the model: pickModel() — the one chosen in the settings when it is installed (also «qwen2.5» = «qwen2.5:7b»),
//     else the first installed model that writes text (never an embedding model); a chosen model that is not
//     installed is said plainly, never swapped silently;
//   • the program in the cloud has no Ollama: setRemote() sends the question to a shop's computer that has it and
//     the chosen model (server.js · jobtypes «ai.call» · worker.js).
// test() checks every step for real: Ollama answers, models, the chosen model, and a real answer to a short question.
const settings = require('./settings');
const U = require('./util');

const DEFAULT_URL = 'http://127.0.0.1:11434';
const GEN_TIMEOUT = Number(process.env.SFK_AI_TIMEOUT_MS) || 300000; // a 7B model on a processor: up to a few minutes
// enough room for the facts and the answer (Ollama's default of 2048 tokens cut long Greek texts without a word)
// ONE context size for every question (28/11, RTX 3050 6 GB): Ollama loads the model again whenever it changes — two
// sizes (4096 for the research, 8192 for the texts) meant the ~5 GB model loaded again and again on a 6 GB card, the
// likeliest cause of the CUDA crashes. 4096 is enough: the texts are given in parts (translateFull), the research is short.
const NUM_CTX = Number(process.env.SFK_AI_CTX) || 4096;

function cfg() { return settings.all().localAI || {}; }

/** The address of Ollama: an address that was set (settings / worker.json) → SFK_OLLAMA_URL → the usual one. */
function resolveUrl(setting) {
  const clean = (u) => String(u || '').trim().replace(/\/+$/, '');
  const s = clean(setting);
  const env = clean(process.env.SFK_OLLAMA_URL);
  const pick = s && s !== DEFAULT_URL ? s : env || s || DEFAULT_URL;
  if (!/^https?:\/\/[^\s/]+/i.test(pick)) throw aiError('bad_url', `Η διεύθυνση του Ollama «${pick}» δεν είναι σωστή (π.χ. http://127.0.0.1:11434).`);
  return pick;
}
function aiError(code, msg, extra) { return Object.assign(new Error(msg), { code, ai: true }, extra || {}); }

/** Ollama's own words for what went wrong → a plain answer. */
function explain(status, body) {
  const m = String((body && body.error) || '').slice(0, 300);
  if (status === 404 && /model/i.test(m)) return aiError('model_missing', `Το μοντέλο δεν είναι εγκατεστημένο στο Ollama (${m}). Στο PC γράψε: ollama pull <μοντέλο>.`);
  // the graphics card's part of Ollama crashed (seen 24–28/11 on STUDIODESKTOP: «CUDA error: shared object initialization
  // failed», «llama runner process has terminated: exit status 0xc0000409»): the same question on the processor works
  if (/CUDA|cudaMalloc|0xc0000409|runner process (has )?terminated|llama-server|GGML_ASSERT|ggml_cuda/i.test(m)) return aiError('gpu_crash', `Η κάρτα γραφικών (CUDA) του Ollama σταμάτησε (${m.slice(0, 160)}). Οι ερωτήσεις γίνονται στον επεξεργαστή για 6 ώρες (πιο αργά, αλλά δουλεύει).`);
  // (1/12: 182 «failed» AI jobs) the model said the same word over and over and Ollama stopped it: an unclear ANSWER, not
  // a broken AI — asked again more firmly (other format, a penalty on repeats), never counted as a failure of the computer
  if (/repeat limit|prediction aborted/i.test(m)) return aiError('repeat', `Το μοντέλο «κόλλησε» (έγραφε τα ίδια ξανά και ξανά) και το Ollama το σταμάτησε.`);
  if (/memory|out of memory|insufficient/i.test(m)) return aiError('memory', `Δεν φτάνει η μνήμη του υπολογιστή για αυτό το μοντέλο (${m}). Κλείσε προγράμματα ή διάλεξε μικρότερο μοντέλο (π.χ. qwen2.5:3b).`);
  return aiError('http', `Το Ollama απάντησε με σφάλμα ${status}${m ? ': ' + m : ''}.`);
}

// after a crash of the graphics card's part: every question on the processor for a while (num_gpu 0), asked again once
const CPU_HOURS = 6;
let cpuOnlyUntil = 0;
const cpuOnly = () => Date.now() < cpuOnlyUntil;
/** One request to an Ollama (this computer's or the one at `base`) — with one retry on the processor after a GPU crash. */
async function ollamaFetch(base, path, body0, opts) {
  const gen = body0 && (path === '/api/generate' || path === '/api/chat');
  // (23/12) every question, from wherever it comes (the server, a worker, the tests of the computer), says «do not think
  // aloud»: see aimodels.bodyFor. An Ollama that refuses the word is asked again without it
  const body = gen ? require('./aimodels').bodyFor(body0.model, body0) : body0;
  if (gen && body0.think === undefined) {
    try { return await ollamaFetch0(base, path, body, opts); } catch (e) {
      if (!(e && e.code === 'http' && /\bthink/i.test(e.message))) throw e;
      return ollamaFetch0(base, path, body0, opts);
    }
  }
  return ollamaFetch0(base, path, body, opts);
}
async function ollamaFetch0(base, path, body, opts) {
  const gen = body && (path === '/api/generate' || path === '/api/chat');
  // (31/12, B227) one model at a time on a computer that holds one: in turns, the loaded one told to leave (lib/aiturn.js)
  if (gen && body.model && body.keep_alive !== 0) return require('./aiturn').run(base, body.model, () => ollamaFetchG(base, path, body, opts), { signal: opts && opts.signal });
  return ollamaFetchG(base, path, body, opts);
}
async function ollamaFetchG(base, path, body, opts) {
  const gen = body && (path === '/api/generate' || path === '/api/chat');
  const send = gen && cpuOnly() ? Object.assign({}, body, { options: Object.assign({}, body.options || {}, { num_gpu: 0 }) }) : body;
  try { return await ollamaFetch1(base, path, send, opts); } catch (e) {
    if (!(e && e.code === 'gpu_crash') || !gen || (send.options && send.options.num_gpu === 0)) throw e;
    cpuOnlyUntil = Date.now() + CPU_HOURS * 3600000;
    return ollamaFetch1(base, path, Object.assign({}, body, { options: Object.assign({}, body.options || {}, { num_gpu: 0 }) }), opts);
  }
}
async function ollamaFetch1(base, path, body, opts) {
  const o = opts || {};
  const sigs = [AbortSignal.timeout(o.timeout || GEN_TIMEOUT)];
  if (o.signal) sigs.push(o.signal);
  let r;
  try {
    r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.any(sigs) });
  } catch (e) {
    if (o.signal && o.signal.aborted) throw aiError('cancelled', 'Σταμάτησε.', { cancelled: true });
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw aiError('timeout', 'Το Ollama άργησε πολύ να απαντήσει (το μοντέλο φορτώνει ή είναι μεγάλο για αυτόν τον υπολογιστή). Δοκίμασε ξανά ή διάλεξε μικρότερο μοντέλο.');
    const c = String((e.cause && (e.cause.code || e.cause.message)) || e.message);
    if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ECONNRESET|fetch failed/i.test(c + e.message)) throw aiError('unreachable', `Δεν απαντά το Ollama στη διεύθυνση ${base}. Άνοιξε το Ollama (εικονίδιο κάτω δεξιά) ή εγκατάστησέ το από το ollama.com.`);
    throw aiError('unreachable', 'Το Ollama δεν απάντησε: ' + e.message);
  }
  const text = await r.text().catch(() => '');
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch (_) { j = null; }
  if (!r.ok) throw explain(r.status, j);
  if (!j || typeof j !== 'object') throw aiError('bad_response', `Στη διεύθυνση ${base} απαντά κάτι άλλο, όχι το Ollama.`);
  return j;
}

// ---------- models ----------
const isEmbedding = (m) => /embed|bge-|minilm|e5-|nomic-bert/i.test(m.name) || (m.families || []).some((f) => /bert/i.test(f));
/** The models of an /api/tags answer: [{ name, size, family, families, params, embedding }]. */
function modelsOf(tags) {
  return ((tags && tags.models) || []).filter((m) => m && m.name).map((m) => {
    const d = m.details || {};
    const x = { name: String(m.name), size: Number(m.size) || 0, family: String(d.family || ''), families: Array.isArray(d.families) ? d.families.map(String) : [], params: String(d.parameter_size || '') };
    x.embedding = isEmbedding(x);
    return x;
  });
}
const PREFERRED = /qwen|llama|gemma|mistral|aya|phi|granite|deepseek/i;
/**
 * The model to use. → { model, how, error } — how: 'chosen' (exactly the one in the settings), 'alias' (qwen2.5 =
 * qwen2.5:latest / qwen2.5:7b), 'auto' (nothing chosen: the first text model). error: the chosen one is not installed.
 */
function pickModel(models, wanted) {
  const list = (models || []).map((m) => (typeof m === 'string' ? { name: m, embedding: isEmbedding({ name: m }) } : m));
  const text = list.filter((m) => !m.embedding);
  const w = String(wanted || '').trim();
  if (w) {
    const lw = w.toLowerCase();
    const exact = list.find((m) => m.name === w) || list.find((m) => m.name.toLowerCase() === lw);
    if (exact) return { model: exact.name, how: 'chosen' };
    const alias = list.find((m) => m.name.toLowerCase() === lw + ':latest') || list.find((m) => !m.embedding && m.name.toLowerCase().startsWith(lw + (lw.includes(':') ? '' : ':'))) || list.find((m) => !m.embedding && lw.includes(':') && m.name.toLowerCase().startsWith(lw));
    if (alias) return { model: alias.name, how: 'alias' };
    return { model: '', how: 'missing', error: aiError('model_missing', `Το μοντέλο «${w}» δεν είναι εγκατεστημένο. ${text.length ? 'Εγκατεστημένα: ' + text.map((m) => m.name).join(', ') + '. Γράψε ένα από αυτά στις Ρυθμίσεις ή' : 'Στο PC'} τρέξε: ollama pull ${w}`) };
  }
  if (!text.length) return { model: '', how: 'none', error: aiError('no_model', list.length ? 'Στο Ollama υπάρχουν μόνο μοντέλα αναζήτησης (embedding), όχι μοντέλο που γράφει κείμενο. Στο PC τρέξε: ollama pull qwen2.5:7b' : 'Δεν υπάρχει εγκατεστημένο μοντέλο στο Ollama. Στο PC τρέξε: ollama pull qwen2.5:7b') };
  const best = text.find((m) => PREFERRED.test(m.name)) || text[0];
  return { model: best.name, how: 'auto' };
}

// ---------- here or on a shop's computer ----------
// In the cloud (server.js): { call(path, body, timeout, { model }), models() → [{ worker, name, models }], why() }
let remote = null;
function setRemote(r) { remote = typeof r === 'function' ? { call: r } : r; }
function where() { return remote ? 'computer' : 'local'; }
// (9/12) «Παύση» (lib/pause.js): a question nobody asked for (the AI's shift, the photos in the background) is not sent
//  while paused — said with code 'paused', never counted as a failure; a person's question is answered
const ASKS = /^\/api\/(generate|chat|embed)/;
async function call(path, body, timeout, meta) {
  if (ASKS.test(String(path || ''))) { const P = require('./pause'); if (P.blocks()) throw Object.assign(P.error('AI'), { ai: true }); }
  if (remote) return remote.call(path, body, timeout, meta || {});
  return ollamaFetch(resolveUrl(cfg().url), path, body && body.imageUrls ? await withImages(body) : body, { timeout });
}
/**
 * The pictures of a question, fetched where the AI runs and made readable by the vision models (lib/imageprep.js: WebP /
 * AVIF / GIF → JPEG, upright, ≤ 1344 px — JPEG / PNG as they are when they already fit), at most 4. (30/11: before, a
 * WebP was refused here and never reached the model.) A text-only model is never given pictures: said, not «answered».
 */
async function withImages(body) {
  const prep = require('./imageprep');
  const out = Object.assign({}, body);
  delete out.imageUrls;
  delete out.imageSide;
  if (body.model) {
    const cap = await capsOf(body.model).catch(() => null);
    if (cap && !cap.includes('vision')) throw aiError('not_vision', `Το μοντέλο «${body.model}» δεν βλέπει εικόνες (Ollama: χωρίς «vision»). Ρυθμίσεις → AI → ρόλος «Όραση» (π.χ. gemma3:4b ή qwen2.5vl:3b).`);
  }
  const imgs = [];
  const list = [].concat(body.imageUrls || []).slice(0, 4);
  const meta = { prepared: 0, passed: 0, converted: 0, cached: 0, failed: 0, byType: {} };
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    try { const v = await prep.prepare(String(u), body.imageSide ? { maxSide: body.imageSide } : undefined); imgs.push(v.b64); meta.prepared++; meta[v.cached ? 'cached' : /όπως είναι/.test((v.how || [])[0] || '') ? 'passed' : 'converted']++; meta.byType[v.type || 'unknown'] = (meta.byType[v.type || 'unknown'] || 0) + 1; } catch (e) {
      meta.failed++;
      const code = e && e.code ? e.code : 'image_download';
      // (1/12 audit: OUR photo gone (404) marked every candidate «gone») which picture failed travels with the error
      throw aiError(code, `Εικόνα ${String(u).slice(0, 90)}: ${e && e.message ? e.message : e}`, { imageIndex: i, imageUrl: String(u).slice(0, 500) });
    }
  }
  out.images = imgs;
  Object.defineProperty(out, 'imgMeta', { value: meta, enumerable: false }); // (not sent to Ollama; reported back)
  return out;
}
// what a model can do, as Ollama says (/api/show «capabilities»), kept 10 minutes
const capsMemo = new Map();
async function capsOf(model) {
  const hit = capsMemo.get(model);
  if (hit && Date.now() - hit.at < 600000) return hit.v;
  const sh = await ollamaFetch(resolveUrl(cfg().url), '/api/show', { model }, { timeout: 15000 });
  const v = Array.isArray(sh && sh.capabilities) ? sh.capabilities : null;
  capsMemo.set(model, { at: Date.now(), v });
  return v;
}
/**
 * Which installed models SEE pictures. Never assumed from the name alone when Ollama can say: its /api/show gives the
 * model's «capabilities» (vision) — a text model such as qwen2.5:7b has none. → [{ name, how }]
 */
const VISION_NAME = /llava|bakllava|moondream|minicpm-v|qwen2(\.5)?-?vl|llama3\.2-vision|gemma3(?!.*:1b)|gemma4|qwen3\.5|qwen3-?vl|granite3\.2-vision|mistral-small3\.1|llama4/i;
async function visionModels() {
  const st = await status();
  const out = [];
  for (const m of st.details.filter((x) => !x.embedding)) {
    let how = '';
    try {
      const sh = await call('/api/show', { model: m.name }, 15000);
      if (Array.isArray(sh && sh.capabilities)) { if (sh.capabilities.includes('vision')) how = 'Ollama: capabilities «vision»'; else continue; }
    } catch (_) { /* an older Ollama / a computer of an older worker: the model's families, then its name */ }
    if (!how && (m.families || []).some((f) => /clip|mllama/i.test(f))) how = 'Ollama: οικογένεια ' + m.families.join('+');
    if (!how && VISION_NAME.test(m.name)) how = 'όνομα μοντέλου (δεν επιβεβαιώθηκε από το Ollama)';
    if (how) out.push({ name: m.name, how });
  }
  return out;
}

async function status() {
  const r = await call('/api/tags', null, 15000);
  const models = modelsOf(r);
  return { ok: true, where: where(), url: remote ? '' : resolveUrl(cfg().url), models: models.map((m) => m.name), details: models };
}

/** The model this program uses now: from the computers' lists in the cloud (no round trip), else from Ollama. */
async function chooseModel() {
  const c = cfg();
  let names;
  if (remote && remote.models) names = [...new Set((await remote.models()).flatMap((w) => w.models || []))];
  if (!names || !names.length) names = (await status()).details;
  const p = pickModel(names, c.model);
  if (p.error) throw p.error;
  return p;
}

// ---------- the roles (lib/aimodels.js): which model answers which kind of question ----------
let rolesMemo = { at: 0, v: null, key: '' };
/**
 * The models of the computer(s) and which does which role → { fast, strong, vision, notes, models, hw, where }.
 * In the cloud from what the computers reported (no round trip); here from this Ollama. Kept a minute.
 */
async function roles(force) {
  // (kept a minute — a change in the settings is seen at once)
  const key = JSON.stringify([cfg().model || '', cfg().models || {}, cfg().url || '']);
  if (!force && rolesMemo.v && rolesMemo.key === key && Date.now() - rolesMemo.at < 60000) return rolesMemo.v;
  const aimodels = require('./aimodels');
  let details = [], vision = [], hw = {};
  if (remote && remote.models) {
    for (const w of await remote.models()) {
      const list = Array.isArray(w.details) && w.details.length ? w.details : (w.models || []).map((n) => ({ name: n }));
      for (const m of list) { if (!details.some((x) => x.name === m.name)) details.push(m); if (m.vision) vision.push(m.name); }
      if (!hw.ramMB || (w.gpu && w.gpu.vramMB)) hw = { ramMB: w.ramMB || 0, vramMB: (w.gpu && w.gpu.vramMB) || 0, gpu: (w.gpu && w.gpu.name) || '', computer: w.name || '' };
    }
  } else {
    details = (await status()).details;
    vision = (await visionModels().catch(() => [])).map((x) => x.name);
    hw = { ramMB: Math.round(require('os').totalmem() / 1048576), vramMB: 0 };
  }
  try { require('./aipool').setHardware(hw); } catch (_) { /* only the number of questions at once */ }
  const A = aimodels.assign(details, vision, cfg());
  const v = Object.assign(A, { models: details.map((m) => ({ name: m.name, size: m.size || 0, family: m.family || '', params: m.params || '', gb: m.size ? Math.round((m.size / 1073741824) * 10) / 10 : null, vision: vision.includes(m.name) })), hw, where: where(), recommend: aimodels.recommend(A, hw) });
  rolesMemo = { at: Date.now(), v, key };
  return v;
}
/**
 * The model for a kind of question. The person's choices win and are never swapped silently (a chosen model that is
 * not installed is an error, as before); the «fast» role falls back to the strong model; «vision» needs a model that sees.
 */
async function modelFor(task) {
  const aimodels = require('./aimodels');
  const role = aimodels.roleOf(task);
  const want = cfg().models || {};
  // (1/12 audit: with no model chosen, «the first suitable model of Ollama's list» answered — gemma3:4b while the screen
  // said «Δυνατό: qwen2.5:7b-8k») the strong role IS what the screen of roles shows; the older single choice still wins
  if (role === 'strong' && !want.strong && cfg().model) return (await chooseModel()).model;
  let R;
  try { R = await roles(); } catch (e) { if (role === 'vision') throw e; return (await chooseModel()).model; }
  if (role === 'strong' && !want.strong) return (R.strong && R.strong.model) || (await chooseModel()).model;
  if (want[role] && !(R[role] && R[role].model && R[role].how === 'επιλογή σου')) throw aiError('model_missing', (R.notes.find((n) => n.includes(want[role])) || `Το μοντέλο «${want[role]}» δεν είναι εγκατεστημένο.`) + ' (Ρυθμίσεις → AI → Ρόλοι)');
  if (role === 'vision') { if (!R.vision.model) throw aiError('no_vision', 'Κανένα εγκατεστημένο μοντέλο δεν βλέπει εικόνες (το qwen2.5:7b διαβάζει μόνο κείμενο). Στο PC: ollama pull gemma3:4b'); return R.vision.model; }
  if (role === 'fast' && R.fast && R.fast.model && !R.fast.shared) return R.fast.model;
  if (!want.strong && !cfg().model && R.strong && R.strong.model) return R.strong.model;
  return (await chooseModel()).model;
}

/**
 * (10/12 «να φυσάει») The model of a kind of question loaded in Ollama BEFORE the question: a person who opens the chat
 * gets the first answer without the seconds of loading (a 3B model on a CPU 2–5″, a 7B 5–15″). Ollama loads a model
 * when asked with no prompt (nothing is written, nothing counted). Only this computer's Ollama (never a job in the
 * queue for it), at most once every 2 minutes per model, never while paused (what a person opens passes).
 */
const warmAt = new Map();
const WARM_EVERY = 120000;
async function warm(task) {
  const c = cfg();
  if (!c.enabled || remote) return { skipped: 'off' };
  if (require('./pause').blocks()) return { skipped: 'paused' };
  let model = '';
  try { model = await modelFor(task || 'chat'); } catch (_) { return { skipped: 'no_model' }; }
  if (!model) return { skipped: 'no_model' };
  if (Date.now() - (warmAt.get(model) || 0) < WARM_EVERY) return { skipped: 'recent', model };
  warmAt.set(model, Date.now());
  const t0 = Date.now();
  try {
    await ollamaFetch(resolveUrl(c.url), '/api/generate', require('./aimodels').bodyFor(model, { model, keep_alive: '15m' }), { timeout: 60000 });
    return { warmed: true, model, ms: Date.now() - t0 };
  } catch (e) { warmAt.delete(model); return { error: e.message, model }; }
}

/** Strip a «thinking» model's reasoning (<think>…</think>) and the polite openings: only the text. */
function cleanAnswer(s) {
  return String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^<think>[\s\S]*$/i, '').replace(/^\s*(Φυσικά|Βεβαίως|Ορίστε|Εδώ είναι)[^\n]{0,80}:\s*\n/i, '').trim();
}

/** One answer. opts: { maxTokens, temperature, model, force (also when switched off: the test) } → { text, model, ms, tokens, cut } */
async function ask(prompt, opts) {
  const o = opts || {};
  const c = cfg();
  if (!c.enabled && !o.force) throw aiError('disabled', 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI: «Ενεργό»).');
  // (31/12, B228) «Σύγκρινε τα μοντέλα» runs: the program's own questions wait for its end (a person's are answered)
  if (o.task !== 'bench' && !require('./pause').person()) await require('./modelbench').idle();
  const model = o.model || (await modelFor(o.task || 'text'));
  const t0 = Date.now();
  const body = require('./aimodels').bodyFor(model, Object.assign({ model, prompt, stream: false, keep_alive: '15m', options: Object.assign({ temperature: o.temperature == null ? 0.3 : o.temperature, num_ctx: o.numCtx || ((Array.isArray(o.imageUrls) && o.imageUrls.length) || (Array.isArray(o.images) && o.images.length) ? Math.max(NUM_CTX, 8192) : NUM_CTX), num_predict: o.maxTokens || 1200 }, o.repeatPenalty ? { repeat_penalty: o.repeatPenalty } : {}) }, o.format ? { format: o.format } : {}, o.system ? { system: o.system } : {}, Array.isArray(o.imageUrls) && o.imageUrls.length ? Object.assign({ imageUrls: o.imageUrls.slice(0, 4) }, o.imageSide ? { imageSide: o.imageSide } : {}) : {}, Array.isArray(o.images) && o.images.length ? { images: o.images.slice(0, 2) } : {}));
  let r;
  try { r = await call('/api/generate', body, o.timeout || GEN_TIMEOUT, { model }); } catch (e) {
    // (into the program's log: which model, what went wrong — the test of «Σύστημα» says the same in words)
    if (e && e.code === 'paused') throw e; // (the pause: nothing was asked, nothing failed)
    logUse(o.task || 'text', { model, ms: Date.now() - t0, tokens: 0, ok: false });
    if (!o.quietLog) { try { require('./events').record({ severity: 'error', service: 'ai', code: 'AI_' + String(e.code || 'FAILED').toUpperCase(), message: `${model}: ${e.message}` }); } catch (_) { /* fine */ } }
    throw e;
  }
  const text = cleanAnswer(r.response);
  if (!text) throw aiError('empty', `Το μοντέλο ${model} δεν έδωσε απάντηση. Δοκίμασε ξανά ή άλλο μοντέλο.`);
  const ns = (v) => Math.round((Number(v) || 0) / 1e6);
  const out = { text, model, ms: Date.now() - t0, tokens: Number(r.eval_count) || 0, promptTokens: Number(r.prompt_eval_count) || 0, cut: r.done_reason === 'length',
    // Ollama's own measures (ms): the model's loading (0 when it was already in memory), reading, writing
    loadMs: ns(r.load_duration), promptMs: ns(r.prompt_eval_duration), evalMs: ns(r.eval_duration), totalMs: ns(r.total_duration) };
  logUse(o.task || 'text', out);
  return out;
}
/** (2/12) the questions a computer asked during one job, written as one line: { model, calls, ms, tokens, failed } */
function logBatch(task, a) {
  if (!a || !(a.calls || a.failed)) return;
  try {
    require('./store').update('ai-log', {}, (d) => {
      d.items = (d.items || []).concat([{ at: new Date().toISOString(), task: String(task).slice(0, 20), model: a.model, ms: a.ms, tokens: a.tokens, calls: a.calls, failed: a.failed || 0, where: a.where || '', ok: !(a.failed && !a.calls) }]).slice(-300);
      const t = (d.totals = d.totals || {})[task] || { calls: 0, ms: 0, tokens: 0 };
      t.calls += a.calls; t.ms += a.ms || 0; t.tokens += a.tokens || 0; d.totals[task] = t;
      return d;
    });
  } catch (_) { /* never in the way */ }
}
/** Every question to the AI written down (task, model, time, tokens): the screen shows what the AI costs. */
function logUse(task, a) {
  try {
    require('./store').update('ai-log', {}, (d) => {
      d.items = (d.items || []).concat([{ at: new Date().toISOString(), task: String(task).slice(0, 20), model: a.model, ms: a.ms, tokens: a.tokens, promptTokens: a.promptTokens || 0, ok: a.ok !== false }]).slice(-300);
      const t = (d.totals = d.totals || {})[task] || { calls: 0, ms: 0, tokens: 0 };
      t.calls++; t.ms += a.ms || 0; t.tokens += (a.tokens || 0) + (a.promptTokens || 0); d.totals[task] = t;
      return d;
    });
  } catch (_) { /* never in the way */ }
}

/**
 * A structured answer (Ollama structured outputs: the JSON Schema goes as «format»). The answer is parsed and checked
 * with validate(obj) → the clean object or null; one more try only when the answer is not valid JSON / not valid.
 * Older Ollama without schemas: asked again with format 'json'. → { data, model, ms, tokens, tries }
 */
/**
 * JSON out of a model's text, also when it is wrapped in ``` or words, or CUT at the end (a «why» that ran out of
 * tokens): the open string / object is closed, a half-written last field dropped. → object or null
 */
// (2/12) every answer of the local AI read through here: the texts inside without stray backslashes (U.deslashDeep)
function parseLoose(text) { const v = parseLoose0(text); return v ? require('./util').deslashDeep(v) : v; }
function parseLoose0(text) {
  const t0 = String(text || '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  const tryP = (x) => { try { const v = JSON.parse(x); return v && typeof v === 'object' ? v : null; } catch (_) { return null; } };
  let v = tryP(t0);
  if (v) return v;
  const i = t0.indexOf('{');
  if (i < 0) return null;
  const whole = t0.slice(i).match(/^\{[\s\S]*\}/);
  if (whole && (v = tryP(whole[0]))) return v;
  // cut: close what is open
  let t = t0.slice(i), inStr = false, esc = false;
  const stack = [];
  for (const ch of t) {
    if (esc) { esc = false; continue; }
    if (ch === '\\') { esc = inStr; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  const close = stack.slice().reverse().join('');
  if ((v = tryP(t + (inStr ? '"' : '') + close))) return v;
  // a half-written last field («, "why": "…» or «, "wh») dropped
  const cut = t.replace(/,\s*"[^"]*("\s*:\s*("([^"\\]|\\.)*)?)?\s*$/, '');
  if (cut !== t && (v = tryP(cut + close))) return v;
  return null;
}
async function askJson(prompt, schema, validate, opts) {
  const o = Object.assign({ temperature: 0, maxTokens: 500 }, opts || {});
  let last = null, tries = 0;
  // (1/12: «gemma3:4b δεν έδωσε απάντηση» / «δεν έδωσε έγκυρη δομημένη απάντηση») a strict schema first; then plain
  // JSON; then no format at all and the JSON taken out of the text — a model that answers empty or loosely to a schema
  // (some do with images) still gives its answer
  for (const fmt of [schema, 'json', '']) {
    tries++;
    let a;
    try { a = await ask(prompt, Object.assign({}, o, { format: fmt || undefined, quietLog: fmt !== '' ? true : o.quietLog })); } catch (e) {
      // a model stuck repeating itself: the next try with a penalty on repeats and a little freedom (it gets out of the loop)
      if (e.code === 'repeat') { last = aiError('bad_json', 'Το AI «κόλλησε» (έγραφε τα ίδια ξανά και ξανά) και δεν έδωσε καθαρή απάντηση.'); o.repeatPenalty = 1.25; o.temperature = 0.2; continue; }
      if ((/format|schema|invalid/i.test(e.message) || e.code === 'empty') && fmt !== '') { last = e; continue; }
      throw e;
    }
    const obj = parseLoose(a.text);
    const clean = obj && validate ? validate(obj) : obj;
    if (clean) return Object.assign({ data: clean, tries }, a);
    // (1/12: 0 of 3.253 titles checked — a Greek «why» ran past the few tokens allowed and the JSON was cut in the
    // middle) cut → the next try has twice the room; what it wrote is said (short), so the cause shows on the screen
    if (a.cut) o.maxTokens = Math.min(2000, (o.maxTokens || 500) * 2);
    const said = String(a.text || '').replace(/\s+/g, ' ').slice(0, 90);
    last = aiError('bad_json', `Το AI δεν έδωσε έγκυρη δομημένη απάντηση${a.cut ? ' (κόπηκε: λίγος χώρος)' : ''}${said ? ` — έγραψε: «${said}${a.text.length > 90 ? '…' : ''}»` : ''}.`);
  }
  throw last || aiError('bad_json', 'Το AI δεν έδωσε έγκυρη δομημένη απάντηση.');
}
/**
 * (1/12: «Το μοντέλο gemma3:4b δεν έδωσε απάντηση» again and again) WHY a model that sees gives nothing: asked the
 * simplest things — a word of text; the colour of a small red picture (sent as it is, nothing to download) — and the
 * Ollama version of the computer. → { model, version, text, image, why (in plain words), fix }
 */
const RED_JPG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx4BBQUFBwYHDggIDh4UERQeHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHv/AABEIAGAAYAMBEQACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/APPa+MP6YCgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoA//9k=';
const BLUE_JPG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx4BBQUFBwYHDggIDh4UERQeHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHv/AABEIAGAAYAMBEQACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/APIa/og+SCgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoAKACgAoA//9k=';
async function ollamaVersion() {
  try { if (remote && remote.models) { const ws = await remote.models(); const v = ws.map((w) => w.version).find(Boolean); if (v) return v; } } catch (_) { /* the computer's word */ }
  try { const j = await call('/api/version', null, 5000); return (j && j.version) || ''; } catch (_) { return ''; }
}
async function visionProbe(model) {
  const out = { model, version: await ollamaVersion(), text: null, image: null, at: new Date().toISOString() };
  try { const a = await ask('Γράψε μόνο τη λέξη: εντάξει', { model, maxTokens: 12, temperature: 0, quietLog: true, task: 'photo', timeout: 120000 }); out.text = !!a.text; } catch (e) { out.text = false; out.textErr = String(e.message || e).slice(0, 160); }
  try { const a = await ask('Τι χρώμα έχει αυτή η εικόνα; Απάντησε με μία λέξη.', { model, maxTokens: 12, temperature: 0, quietLog: true, task: 'photo', images: [RED_JPG], timeout: 120000 }); out.image = !!a.text; out.imageAnswer = String(a.text || '').slice(0, 40); } catch (e) { out.image = false; out.imageErr = String(e.message || e).slice(0, 160); }
  // (1/12: «απαντά και με εικόνα» — yet the real question gave nothing) the real one sends TWO pictures at once
  if (out.image) { try { const a = await ask('Δύο εικόνες. Τι χρώμα έχει η πρώτη και τι χρώμα η δεύτερη; Απάντησε με δύο λέξεις.', { model, maxTokens: 16, temperature: 0, quietLog: true, task: 'photo', images: [RED_JPG, BLUE_JPG], timeout: 120000 }); out.two = !!a.text; out.twoAnswer = String(a.text || '').slice(0, 40); } catch (e) { out.two = false; out.twoErr = String(e.message || e).slice(0, 160); } }
  const old = out.version && /^0\.(\d+)\./.test(out.version) && Number(out.version.split('.')[1]) < 6;
  if (out.text === false) { out.why = `Το ${model} δεν απαντά ούτε σε απλό κείμενο${out.textErr ? ' (' + out.textErr + ')' : ''}.`; out.fix = `Στο PC: κλείσε και άνοιξε το Ollama (εικονίδιο κάτω δεξιά). Αν συνεχίσει: «ollama pull ${model}» (ξανακατεβαίνει το μοντέλο).`; }
  else if (out.image === false) { out.why = `Το ${model} απαντά σε κείμενο, αλλά ΟΧΙ όταν του δίνεται εικόνα${out.version ? ` (Ollama ${out.version})` : ''}.`; out.fix = old ? 'Το Ollama του PC είναι παλιό για εικόνες: κατέβασε το νέο από ollama.com → Download και εγκατάστησέ το από πάνω (τα μοντέλα μένουν).' : `Στο PC: ενημέρωσε το Ollama (ollama.com → Download) και ξανακατέβασε το μοντέλο: «ollama pull ${model}».`; }
  else if (out.two === false) { out.why = `Το ${model} βλέπει μία εικόνα («${out.imageAnswer}») αλλά ΟΧΙ δύο μαζί${out.version ? ` (Ollama ${out.version})` : ''}.`; out.fix = 'Το πρόγραμμα κρίνει πλέον κάθε φωτογραφία μόνη της, με τον τίτλο του προϊόντος μας (χρώμα, μοντέλο, αξεσουάρ). Για σύγκριση δύο φωτογραφιών: νεότερο Ollama από ollama.com.'; }
  else { out.why = `Το ${model} βλέπει μία και δύο εικόνες («${out.imageAnswer}» · «${out.twoAnswer || ''}»)· η κενή απάντηση ήρθε με μεγάλες φωτογραφίες / μεγάλη ερώτηση.`; out.fix = 'Το πρόγραμμα ξαναδοκιμάζει με μία φωτογραφία κάθε φορά και μικρότερη ερώτηση.'; }
  return out;
}
async function generate(prompt, opts) { return (await ask(prompt, opts)).text; }

/**
 * The real test, step by step (what the «Δοκιμή» button shows): → { ok, where, url, steps: [{ id, ok, text }],
 * models, model, answer, ms }. It never throws: a failed step says what is missing.
 */
async function test() {
  const steps = [];
  // state: one word for what is wrong (never «not installed» when the computer is only off or its worker old):
  //   no_worker · offline · stale_worker · unreachable · no_model · model_missing · generation_failed · disabled · ok
  const out = { ok: false, state: '', where: where(), url: '', steps, models: [], model: '', answer: '', ms: 0, metrics: null, enabled: !!cfg().enabled };
  const step = (id, ok, text) => { steps.push({ id, ok, text }); return ok; };
  try {
    if (remote && remote.why) {
      const w = await remote.why();
      if (!step('computer', w.ok, w.text)) { out.state = w.state || 'no_worker'; return out; }
    } else if (!remote) {
      out.url = resolveUrl(cfg().url);
    }
    let tags;
    try { tags = await call('/api/tags', null, 15000); } catch (e) { step('reach', false, e.message); out.state = e.code === 'no_worker' ? 'no_worker' : 'unreachable'; return out; }
    const models = modelsOf(tags);
    out.models = models.map((m) => m.name);
    step('reach', true, remote ? 'Ο υπολογιστής που βοηθά βλέπει το Ollama.' : `Το Ollama απαντά (${out.url}).`);
    const p = pickModel(models, cfg().model);
    if (!models.some((m) => !m.embedding)) out.state = 'no_model';
    if (!step('models', models.some((m) => !m.embedding), models.length ? 'Εγκατεστημένα μοντέλα: ' + models.map((m) => m.name + (m.params ? ` (${m.params})` : '') + (m.embedding ? ' [μόνο αναζήτηση]' : '')).join(', ') : 'Κανένα μοντέλο. Στο PC τρέξε: ollama pull qwen2.5:7b')) return out;
    if (p.error) out.state = 'model_missing';
    if (!step('model', !p.error, p.error ? p.error.message : p.how === 'auto' ? `Κανένα μοντέλο δεν επιλέχθηκε: χρησιμοποιείται το ${p.model}.` : p.how === 'alias' ? `Το «${cfg().model}» είναι το εγκατεστημένο ${p.model}.` : `Το μοντέλο ${p.model} είναι εγκατεστημένο.`)) return out;
    out.model = p.model;
    // a real answer, short: the model is loaded and writes (the first time it loads, it may take a minute)
    let a;
    try { a = await ask('Απάντησε στα ελληνικά με μία μόνο λέξη: ποιο είναι το χρώμα του ουρανού μια καθαρή μέρα;', { model: p.model, maxTokens: 24, temperature: 0, force: true, timeout: 180000 }); } catch (e) { step('generate', false, 'Το μοντέλο δεν απάντησε: ' + e.message); out.state = 'generation_failed'; return out; }
    out.answer = a.text.slice(0, 200); out.ms = a.ms;
    out.metrics = { ms: a.ms, loadMs: a.loadMs || 0, promptMs: a.promptMs || 0, evalMs: a.evalMs || 0, totalMs: a.totalMs || 0, promptTokens: a.promptTokens || 0, tokens: a.tokens || 0,
      tokPerSec: a.evalMs ? Math.round((a.tokens / a.evalMs) * 10000) / 10 : 0 };
    if (!a.text.trim()) { step('generate', false, 'Το μοντέλο απάντησε κενό κείμενο.'); out.state = 'generation_failed'; return out; }
    step('generate', true, `Πραγματική απάντηση σε ${(a.ms / 1000).toFixed(1)}″: «${out.answer}»` + (a.totalMs ? ` · φόρτωση μοντέλου ${(a.loadMs / 1000).toFixed(1)}″ · ${a.promptTokens} λέξεις(tokens) ερώτησης, ${a.tokens} απάντησης${out.metrics.tokPerSec ? ' · ' + out.metrics.tokPerSec + ' tokens/″' : ''}` : ''));
    step('greek', /[Ͱ-Ͽ]/.test(a.text), /[Ͱ-Ͽ]/.test(a.text) ? 'Γράφει ελληνικά.' : 'Η απάντηση δεν ήταν στα ελληνικά: για ελληνικά κείμενα προτίμησε qwen2.5:7b ή aya-expanse.');
    if (!out.enabled) step('enabled', false, 'Όλα δουλεύουν, αλλά το AI είναι κλειστό: τσέκαρε «Ενεργό» και Αποθήκευση.');
    out.ok = steps.every((s) => s.ok || s.id === 'greek');
    out.state = out.ok ? 'ok' : !out.enabled ? 'disabled' : 'generation_failed';
    return out;
  } catch (e) {
    step('error', false, e.message);
    out.state = out.state || 'generation_failed';
    return out;
  }
}

// ---------- texts ----------
function toHtml(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  let html = '', inList = false;
  for (const l of lines) {
    if (!l) { if (inList) { html += '</ul>'; inList = false; } continue; }
    const li = l.match(/^(?:[-*•]|\d{1,2}[.)])\s+(.*)$/);
    if (li) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${U.escapeHtml(li[1].replace(/\*\*/g, ''))}</li>`; continue; }
    if (inList) { html += '</ul>'; inList = false; }
    html += `<p>${U.escapeHtml(l.replace(/\*\*/g, '').replace(/^#+\s*/, ''))}</p>`;
  }
  if (inList) html += '</ul>';
  return html;
}

// numbers are where a model invents most (weights, sizes, lumens, years): every number of the answer must be in the facts
const NUM = /\d+(?:[.,]\d+)?/g;
const numsOf = (s) => new Set((String(s || '').match(NUM) || []).map((n) => n.replace(',', '.').replace(/\.0+$/, '')));
/**
 * Keep only what the facts support: a list line or sentence with a number that is not in the facts is taken out.
 * → { text, removed: [lines] }
 */
// (14/12 #13.6) a material named by the text must be in the facts too (CORDURA, GORE-TEX, ΑΝΟΞΕΙΔΩΤΟ…): the same guard as
//  the numbers — a characteristic without a source is taken out, never a second mechanism
const MATERIALS = /(?<![\p{L}\d])(CORDURA|NYLON|POLYESTER|ΠΟΛΥΕΣΤΕΡ|GORE-?TEX|KEVLAR|ΚΕΒΛΑΡ|LEATHER|ΔΕΡΜΑ(?:ΤΙΝ\S*)?|COTTON|ΒΑΜΒΑΚ\S*|POLYCARBONATE|ΠΟΛΥΑΝΘΡΑΚ\S*|ALUMIN(?:I)?UM|ΑΛΟΥΜΙΝ\S*|STAINLESS|ΑΝΟΞΕΙΔΩΤ\S*|TITANIUM|ΤΙΤΑΝΙ\S*|G-?10|CARBON|ΑΝΘΡΑΚΟΝΗΜ\S*|NEOPRENE|ΝΕΟΠΡΕΝ\S*|MERINO|FLEECE|ΦΛΙΣ|SOFTSHELL|RIPSTOP|POLYMER|ΠΟΛΥΜΕΡ\S*|ZYTEL|MICROFIBER|ΜΙΚΡΟΙΝ\S*)(?![\p{L}\d])/giu;
const matKey = (m) => U.stripTonos(String(m)).toUpperCase().replace(/[^A-ZΑ-Ω0-9]/g, '').slice(0, 7);
function matsOf(s) { const out = new Set(); for (const m of U.stripTonos(String(s || '')).matchAll(MATERIALS)) out.add(matKey(m[1])); return out; }
function guardFacts(text, facts) {
  const known = numsOf(facts);
  const knownMat = matsOf(facts);
  const removed = [];
  const ORD = /^\s*\d{1,2}[.)]\s+/; // «1. …» a numbered list: the number is not a fact
  const bad = (s) => [...numsOf(String(s).replace(ORD, ''))].filter((n) => !known.has(n)).concat([...matsOf(s)].filter((m) => !knownMat.has(m)));
  const lines = String(text || '').split('\n').map((line) => {
    if (!bad(line).length) return line;
    if (/^\s*[-*•]/.test(line) || ORD.test(line)) { removed.push(line.trim()); return null; }
    const keep = line.split(/(?<=[.;!;])\s+/).filter((s) => { if (bad(s).length) { removed.push(s.trim()); return false; } return true; });
    return keep.join(' ');
  }).filter((l) => l !== null);
  return { text: lines.join('\n'), removed };
}

function factsOf(d) {
  const f = d.fields || {};
  return [
    'Προϊόν: ' + (d.displayTitle || d.title || ''),
    f.brand ? 'Μάρκα: ' + f.brand : '',
    f.model ? 'Μοντέλο: ' + f.model : '',
    (d.variations || []).length ? 'Μεγέθη/χρώματα: ' + [...new Set(d.variations.map((v) => [v.size, v.color].filter(Boolean).join(' ')).filter(Boolean))].join(', ') : '',
    ...(d.specs || []).slice(0, 25).map((s) => s.k + ': ' + s.v),
    ...(d.features || []).slice(0, 20).map((x) => '- ' + x),
    d.keyPoints ? 'Σημειώσεις καταστήματος: ' + d.keyPoints : '',
    d.descOfficial ? 'Επίσημο κείμενο του κατασκευαστή: ' + U.stripTags(d.descOfficial).slice(0, 3500) : '',
  ].filter(Boolean).join('\n');
}

/** A Greek description from the real facts of a product only. → { html, model, removed, notes } */
async function describeFull(d) {
  const facts = factsOf(d);
  if (facts.split('\n').length < 3 && !d.descOfficial) throw aiError('few_facts', 'Πολύ λίγα στοιχεία για περιγραφή: πρόσθεσε χαρακτηριστικά (ή διεύθυνση σελίδας του κατασκευαστή) και ξαναδοκίμασε. Το AI δεν γράφει τίποτα που δεν του δίνεται.');
  const prompt = `Γράψε περιγραφή προϊόντος στα ελληνικά για ηλεκτρονικό κατάστημα στρατιωτικών, τακτικών και κυνηγετικών ειδών.
Κανόνες:
- Χρησιμοποίησε ΜΟΝΟ τα στοιχεία που δίνονται παρακάτω. Μην προσθέσεις αριθμούς, υλικά, διαστάσεις, βάρη, πιστοποιήσεις ή χρήσεις που δεν αναφέρονται.
- Αν κάποιο στοιχείο είναι στα αγγλικά, μετάφρασέ το· κράτα όπως είναι μάρκες, μοντέλα, κωδικούς και μονάδες.
- Ύφος απλό, ξεκάθαρο, χωρίς υπερβολές και χωρίς τιμές.
Μορφή: 2 σύντομες παράγραφοι και μετά λίστα με παύλες (-) για τα χαρακτηριστικά. Χωρίς τίτλο.

ΣΤΟΙΧΕΙΑ:
${facts}`;
  const a = await ask(prompt, { maxTokens: 900 });
  const g = guardFacts(a.text, facts);
  const notes = [];
  if (g.removed.length) notes.push(`Αφαιρέθηκαν ${g.removed.length} φράσεις με αριθμούς που δεν υπάρχουν στα στοιχεία (το AI τα επινόησε).`);
  if (a.cut) notes.push('Η απάντηση κόπηκε στο όριο μήκους: διάβασέ τη πριν την έγκριση.');
  return { html: toHtml(g.text), model: a.model, removed: g.removed, notes };
}
async function describe(d) { return (await describeFull(d)).html; }

/** A translation into Greek, in pieces (a long text in one go used to be cut short). → { html, model, notes } */
async function translateFull(html) {
  const blocks = String(html || '').replace(/<\/(p|li|h\d|tr|div)>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<br\s*\/?>/gi, '\n');
  // line by line (stripTags joins everything into one line: a list lost its lines and a long text could not be split)
  const text = U.decodeEntities(blocks.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).split('\n').map((l) => U.collapse(l)).filter(Boolean).join('\n').slice(0, 9000);
  if (!text) throw aiError('empty_source', 'Δεν υπάρχει κείμενο για μετάφραση.');
  const parts = [];
  let cur = '';
  for (const line of text.split('\n')) { if (cur && cur.length + line.length > 1800) { parts.push(cur); cur = ''; } cur += (cur ? '\n' : '') + line; }
  if (cur) parts.push(cur);
  const out = [], notes = [];
  let model = '';
  for (const p of parts) {
    const a = await ask(`Μετάφρασε στα ελληνικά το παρακάτω κείμενο προϊόντος. Κράτα ονόματα μάρκας, μοντέλα, κωδικούς, αριθμούς και μονάδες όπως είναι. Κράτα τις γραμμές που ξεκινούν με παύλα. Μην προσθέσεις τίποτα. Επέστρεψε μόνο τη μετάφραση.\n\n${p}`, { maxTokens: 1800, temperature: 0.2 });
    model = a.model;
    const g = guardFacts(a.text, p);
    if (g.removed.length) notes.push(`Αφαιρέθηκαν ${g.removed.length} φράσεις με αριθμούς που δεν υπάρχουν στο πρωτότυπο.`);
    if (a.cut) notes.push('Ένα κομμάτι κόπηκε στο όριο μήκους.');
    out.push(g.text);
  }
  return { html: toHtml(out.join('\n\n')), model, notes };
}
async function translate(html) { return (await translateFull(html)).html; }

module.exports = { warm, resetWarm: () => warmAt.clear(), logBatch, parseLoose, visionProbe, ollamaVersion, roles, modelFor, resetRoles: () => { rolesMemo = { at: 0, v: null }; }, NUM_CTX, cpuOnly, resetCpuOnly: () => { cpuOnlyUntil = 0; }, visionModels, withImages, askJson, logUse, setRemote, status, generate, ask, test, describe, describeFull, translate, translateFull, pickModel, modelsOf, resolveUrl, ollamaFetch, guardFacts, cleanAnswer, toHtml, DEFAULT_URL, where };
