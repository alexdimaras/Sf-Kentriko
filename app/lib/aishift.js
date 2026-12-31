'use strict';
// SF Κέντρο — Η ΒΑΡΔΙΑ ΤΟΥ AI (1/12: «κάθε πότε δουλεύει το AI και τι κάνει; … βλέπω μια εφαρμογή λίγο στάσιμη»).
//
// Πριν: μία φορά κάθε 3 ώρες, 15 αντιστοιχίες + 12 φωτογραφίες. Τώρα: κάθε 5′, ΟΣΟ επιτρέπεται (το τοπικό AI ανοιχτό,
// καμία βαριά εργασία, και ο υπολογιστής με το μοντέλο ελεύθερος / νύχτα κατά το «Πότε στο φουλ» του), μία μικρή παρτίδα
// από την πρώτη δουλειά της σειράς που έχει κάτι να κάνει:
//   1. photos  — οι φωτογραφίες που περιμένουν στις Διορθώσεις (όραση: σωστό / άλλο χρώμα / αξεσουάρ…)
//   2. review  — οι ΕΓΚΕΚΡΙΜΕΝΟΙ τίτλοι: λέει ο τίτλος το ίδιο είδος με την κατηγορία και τη μάρκα του προϊόντος;
//                (αντίφαση → «Το AI διαφωνεί» στις Διορθώσεις, για ματιά· ποτέ αλλαγή μόνο του)
//   3. matches — δεύτερη γνώμη στις αντιστοιχίες της έρευνας τιμών (Ακρίβεια & εκμάθηση)
// Ό,τι κάνει / γιατί περιμένει / τι μένει: στη σελίδα «AI» (view()). Το AI μόνο προσθέτει αμφιβολία· δεν εγκρίνει.
const store = require('./store');
const U = require('./util');

const KEY = 'ai-shift';
const REVIEW = 'ai-review';
const EVERY_MS = Number(process.env.SFK_AI_SHIFT_MS) || 5 * 60000;
const KINDS = [
  { id: 'photos', label: 'Φωτογραφίες που περιμένουν', what: 'Η «όραση» κοιτάζει κάθε προτεινόμενη φωτογραφία: σωστό προϊόν, άλλο χρώμα, αξεσουάρ, συσκευασία, διπλή.' },
  { id: 'review', label: 'Έλεγχος εγκεκριμένων τίτλων', what: 'Λέει ο εγκεκριμένος τίτλος το ίδιο είδος με την κατηγορία και τη μάρκα; Αντίφαση → «Το AI διαφωνεί» στις Διορθώσεις.' },
  { id: 'matches', label: 'Αντιστοιχίες τιμών', what: 'Δεύτερη γνώμη: είναι πράγματι το ίδιο προϊόν στο άλλο κατάστημα; Όπου διαφωνεί, το βλέπεις στη σελίδα AI.' },
];
let deps = null, timer = null, busy = false;

function data() { return store.read(KEY, null) || { kinds: {}, last: null }; }
function note(id, row) { store.update(KEY, { kinds: {} }, (d) => { d.kinds = d.kinds || {}; d.kinds[id] = Object.assign({}, d.kinds[id], row); d.last = Object.assign({ kind: id }, row); return d; }); }
function waiting(why) { store.update(KEY, { kinds: {} }, (d) => { d.waiting = { why, at: U.nowIso() }; return d; }); }

// ---------- 2. the approved titles against their product ----------
const SCHEMA = { type: 'object', properties: { consistent: { type: 'boolean' }, why: { type: 'string' } }, required: ['consistent', 'why'] };
// (1/12 «δεν έδωσε έγκυρη δομημένη απάντηση») a small model may write "true" as text, «ναι» / «όχι», or name the key in Greek
// (1/12 audit: «Όχι αντίφαση» was read as «όχι» = inconsistent) a sentence about a contradiction is read by its meaning:
// «no / without / δεν υπάρχει … αντίφαση» = consistent, «αντίφαση» alone = not consistent
const yesNo = (v) => {
  if (typeof v === 'boolean') return v;
  const t = String(v || '').trim();
  // (1/12 review: «Δεν είναι συνεπής, αντίφαση μάρκας» / «not consistent» were read as consistent) «not consistent» first;
  // «no contradiction» only when the negation stands right before the noun; anything else unclear (asked again)
  if (/(δεν είναι|δεν ειναι|όχι|οχι|not|isn't|is not)\s+(συνεπ|consistent)|ασυνεπ|inconsistent/i.test(t)) return false;
  if (/(όχι|οχι|χωρίς|χωρις|καμία|καμια|καμιά|δεν υπάρχει|δεν υπαρχει|δεν βλέπω|δεν βλεπω|no|without|not any)\s+(καμία\s+|καμια\s+)?(αντίφασ|αντιφασ|αντιφατ|contradiction|conflict)/i.test(t)) return true;
  if (/αντίφασ|αντιφασ|αντιφατ|contradict|conflict/i.test(t)) return false;
  return /^(true|yes|ναι|σωστ|συνεπ|consistent)/i.test(t) ? true : /^(false|no|όχι|οχι|λάθος)(?=$|[\s,.!;:])/i.test(t) ? false : null;
};
const NOT_VERDICT = new Set(['why', 'reason', 'αιτία', 'γιατί', 'explanation', 'εξήγηση']);
const clean = (o) => {
  if (!o || typeof o !== 'object') return null;
  const key = ['consistent', 'συνεπής', 'συνεπες', 'ok', 'same', 'answer'].find((k) => k in o) || Object.keys(o).find((k) => !NOT_VERDICT.has(k) && yesNo(o[k]) !== null && typeof o[k] !== 'object');
  const v = key ? yesNo(o[key]) : null;
  return v === null ? null : { consistent: v, why: String(o.why || o.reason || o.αιτία || o.γιατί || '').slice(0, 200) };
};
function reviewPool() {
  const fixes = require('./fixes');
  const done = (store.read(REVIEW, null) || {}).items || {};
  // (1/12 audit) a title the AI answered unclearly is asked again after a week (another model / version may answer it)
  const settled = (x, c) => x && x.hash === hashOf(c) && believed(x) && !(x.unclear && Date.now() - new Date(x.at).getTime() > 7 * 864e5);
  return fixes.compute().items.filter((c) => c.field === 'name' && (c.status === 'approved' || c.status === 'exported') && typeof c.to === 'string' && !settled(done[c.id], c));
}
const hashOf = (c) => U.foldKey(String(c.to || '')).slice(0, 200);
// the product's category paths (the site's own names), also when the catalog keeps only their ids
function catsOf(site, p) {
  if ((p.catNames || []).length) return p.catNames;
  try { const idx = require('./catalog').categoryIndex(site); return (p.cats || []).map((id) => idx.pathOf(id).join(' > ')).filter(Boolean); } catch (_) { return []; }
}
function promptOf(c, p) {
  return `Κατάστημα στρατιωτικών / κυνηγετικών ειδών. Έλεγξε αν ο ΤΙΤΛΟΣ ενός προϊόντος λέει το ίδιο ΕΙΔΟΣ προϊόντος με την ΚΑΤΗΓΟΡΙΑ του και τη ΜΑΡΚΑ του.
Αντίφαση είναι μόνο κάτι ξεκάθαρο (π.χ. τίτλος «ΦΑΚΟΣ …» σε κατηγορία «ΜΑΧΑΙΡΙΑ», ή άλλη μάρκα στον τίτλο από τη μάρκα του προϊόντος). Συνώνυμα και πιο γενικές κατηγορίες ΔΕΝ είναι αντίφαση.
Τίτλος: ${c.to}
Κατηγορίες: ${catsOf(c.site, p).join(' · ') || '—'}
Μάρκα: ${p.brand || '—'}
Απάντησε JSON: {"consistent": true|false, "why": "έως 12 λέξεις στα ελληνικά"}`;
}
async function reviewRound(n, onStep) {
  rereadReviews();
  const pool = reviewPool();
  const out = { looked: 0, doubt: 0, left: pool.length, model: '' };
  if (!pool.length) return out;
  const localai = require('./localai');
  const catalog = require('./catalog');
  const AP = require('./aipool');
  const model = await localai.modelFor('review').catch(() => '');
  out.model = model;
  // (31/12) a model whose «no» means nothing is not asked thousands of times more: the card is free for the photos
  const mn = modelNo(model);
  if (mn.useless) { out.useless = true; out.left = 0; out.note = `Το μοντέλο ${model} διαφώνησε με ${mn.no} από ${mn.n} εγκεκριμένους τίτλους: η γνώμη του δεν μετράει εδώ. Ο έλεγχος τίτλων ξαναρχίζει με άλλο μοντέλο.`; return out; }
  let fails = 0, seen = 0;
  const batch = pool.slice(0, n || 10);
  const share = AP.sharer();
  // (2/12 «ταχύτητα») two questions at a time to Ollama; the SAME question (same title, categories, brand) asked once
  await AP.pool(batch, async (c) => {
    const p = catalog.byId(c.site).get(Number(c.pid));
    if (!p) return;
    if (onStep) onStep(seen++, batch.length, c.to);
    const prompt = promptOf(c, p);
    let r = null;
    try { r = await share.ask(prompt, () => localai.askJson(prompt, SCHEMA, clean, { task: 'review', model: model || undefined, maxTokens: 400 })); fails = 0; } catch (e) {
      // (1/12: 0 of 3.253 — ONE title the model could not answer stopped every batch, and came first again each time)
      // an unclear answer: that title is set aside as «unclear» and the batch goes on; the AI down / 3 in a row → stop
      if (!(e && e.code === 'bad_json') || ++fails >= 3) { out.error = e.message; e.fatal = true; throw e; }
      out.unclear = (out.unclear || 0) + 1;
      store.update(REVIEW, {}, (d) => { d.items = d.items || {}; d.items[c.id] = Object.assign(AP.meta('review', { model, text: e.said || '' }, REVIEW_V), { hash: hashOf(c), ok: null, unclear: true, why: 'Το AI δεν απάντησε καθαρά.', at: U.nowIso() }); return d; });
      return;
    }
    out.looked++;
    if (r && r.data && !r.data.consistent) out.doubt++;
    store.update(REVIEW, {}, (d) => { d.items = d.items || {}; d.items[c.id] = Object.assign(AP.meta('review', r, REVIEW_V), { hash: hashOf(c), ok: r && r.data ? r.data.consistent : null, why: r && r.data ? r.data.why : '', model: r ? r.model || model : model, at: U.nowIso() }); const ks = Object.keys(d.items); if (ks.length > 20000) for (const k of ks.slice(0, ks.length - 20000)) delete d.items[k]; return d; });
  }, { stop: () => halted() || (!(cur && cur.by === 'button') && deps && deps.allowed && !deps.allowed()) }); // (a person pressed the button: it runs — until «Παύση»)
  AP.count('review', share.shared, 'shared');
  out.shared = share.shared;
  out.left = Math.max(0, pool.length - out.looked - (out.unclear || 0));
  if (out.doubt) try { require('./fixes').invalidateSoon(); } catch (_) { /* fine */ }
  return out;
}
/**
 * (2/12 «αξιοποίηση των δεδομένων») an answer kept with its raw text but read with an older reading is read again from
 * that text — the AI is not asked again. Returns how many were re-read.
 */
function rereadReviews() {
  const d0 = store.read(REVIEW, null) || {};
  const old = Object.entries(d0.items || {}).filter(([, x]) => x && x.raw && !(x.v >= REVIEW_V));
  if (!old.length) return 0;
  const localai = require('./localai');
  let n = 0;
  store.update(REVIEW, {}, (d) => {
    for (const [id] of old) {
      const x = d.items[id];
      const r = clean(localai.parseLoose(x.raw));
      if (!r) continue;
      d.items[id] = Object.assign({}, x, { v: REVIEW_V, ok: r.consistent, why: r.why || x.why, unclear: undefined, reread: U.nowIso() });
      n++;
    }
    return d;
  });
  require('./aipool').count('review', n, 'reread');
  return n;
}
/** What the AI said about an approved title (for fixes.compute): { ok, why, model, at } when it is still the same title. */
// (2/12: «ενώ συμφωνεί με το αποτέλεσμά μου δείχνει διαφωνία») answers read before 1/12 could be «Όχι αντίφαση» taken as
// a contradiction: an old «disagrees» is not believed — the title is asked again with the right reading (v2)
const REVIEW_V = 2;
const believed = (x) => x && !(x.ok === false && !(x.v >= REVIEW_V));
// (31/12) measured on the real answers: qwen2.5:3b said «αντίφαση» for 4.216 of 4.346 approved titles — with reasons like
// «ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ δεν είναι ΔΙΟΠΤΡΑ». A model that disagrees with almost every title the owner approved says nothing about
// any of them: its «no» is not shown (its answers stay, and count again by themselves if a better model answers).
const NO_MAX = 0.35, NO_MIN_N = 40;
let noMemo = { items: null, by: new Map() };
function modelNo(model) {
  const items = (store.read(REVIEW, null) || {}).items || {};
  if (noMemo.items !== items) {
    const by = new Map();
    for (const x of Object.values(items)) { if (!x || x.ok == null || !believed(x)) continue; const e = by.get(x.model || '') || { n: 0, no: 0 }; e.n++; if (x.ok === false) e.no++; by.set(x.model || '', e); }
    noMemo = { items, by };
  }
  const e = noMemo.by.get(model || '') || { n: 0, no: 0 };
  return { n: e.n, no: e.no, useless: e.n >= NO_MIN_N && e.no / e.n > NO_MAX };
}
/** the AI's answer for this title as it was given (counts as «looked at», also when its «no» is not shown) */
function answerOf(c) { const x = ((store.read(REVIEW, null) || {}).items || {})[c.id]; return x && x.hash === hashOf(c) && believed(x) ? x : null; }
function reviewOf(c) { const x = ((store.read(REVIEW, null) || {}).items || {})[c.id]; return x && x.hash === hashOf(c) && believed(x) && !(x.ok === false && modelNo(x.model).useless) ? x : null; }

// ---------- the shift ----------
// (1/12 «να βλέπω οπτικά την πρόοδο του AI … να φαίνεται στο κουμπί») what the AI does THIS moment: which work, item i
// of n, which product, since when, started by the shift or by a button — for the bar on every screen and the buttons
let cur = null;
// (9/12) «Παύση»: what runs at that moment stops at its next question (also a run a person started earlier); what a
//  person starts AFTER the pause runs
let haltAt = 0;
// (11/12 «ό,τι ζητάς εσύ πριν από τα αυτόματα») a button pressed while the shift's own batch runs: that batch stops at
// its next question (what it did is kept) and the person's work starts — not after the whole batch
const halted = () => !!(cur && ((haltAt && cur.startedAt <= haltAt) || (cur.by === 'auto' && line.length > 0)));
/** «Παύση» pressed: every run stops now (the line too) → what was running */
function halt() { haltAt = Date.now(); line = []; if (all) all.stop = true; return cur ? Object.assign({}, cur) : null; }
const PAUSED = /σε παύση/i;
const step = (i, of, item) => { if (cur) { cur.did = i; cur.of = of || cur.of; cur.item = String(item || '').slice(0, 90); cur.stepAt = Date.now(); } };
const RUN = {
  photos: async () => { const r = await require('./photocheck').visionRound(Number(process.env.SFK_VISION_ROUND_N) || 30, { allowed: cur && cur.by === 'button' ? () => !halted() : () => !halted() && (!(deps && deps.allowed) || deps.allowed()), onStep: step }); return { did: r.looked || 0, skipped: (r.skipped || 0) + (r.errors || 0), left: r.left != null ? r.left : null /* (1/12 audit: visionRound's «left» already leaves out what it looked at) */, doubt: r.doubt || 0, error: r.error || '', model: r.model || '' }; },
  // (2/12 «να μην περιορίζεται σε τόσα τη φορά») a run to the end takes bigger batches (fewer pauses between them)
  review: async () => { const r = await reviewRound(40, step); return { did: r.looked, unclear: r.unclear || 0, left: r.left, doubt: r.doubt, error: r.error || '', model: r.model }; },
  matches: async () => { const r = await require('./accuracy').aiRound(Number(process.env.SFK_AI_ROUND_N) || 120, { onStep: step, stop: halted }); return { did: r.judged || 0, left: r.left != null ? r.left : null, error: r.error || '', model: '' }; },
};
const chain = {}; // kind → { done, total, at }: the automatic run of a kind, batch after batch
async function runTracked(k, by) {
  // (11/12 «βλέπω περιορισμούς 40, 12 — θέλω μία μεγάλη ουρά») the automatic work shows its WHOLE progress (done / all
  //  that was left when it began), not the small batch: «Τρέχει 340/14.000», never «12/12»
  let whole = null;
  if (all && all.kind === k.id) whole = { done: all.done, total: all.total };
  else if (by === 'auto') {
    const c = chain[k.id];
    if (!c || Date.now() - c.at > 3600e3) { let left = 0; try { left = ((eta().kinds || []).find((x) => x.id === k.id) || {}).left || 0; } catch (_) { left = 0; } chain[k.id] = { done: 0, total: left, at: Date.now() }; }
    whole = { done: chain[k.id].done, total: Math.max(chain[k.id].total, chain[k.id].done) };
  }
  cur = { kind: k.id, label: k.label, by, did: 0, of: 0, item: '', startedAt: Date.now(), stepAt: Date.now(), ...(whole && whole.total ? { all: whole } : {}) };
  const t0 = Date.now();
  try { const r = await RUN[k.id](); if (r && typeof r === 'object') { r.ms = Date.now() - t0; if (by === 'auto' && chain[k.id]) { chain[k.id].done += r.did || 0; chain[k.id].at = Date.now(); if (r.left === 0) delete chain[k.id]; } } return r; } finally { cur = null; }
}
/** What the AI does now (null = nothing): { kind, label, by, did, of, item, startedAt, stepAt } */
function current() { return cur ? Object.assign({}, cur) : null; }
/**
 * The button of a kind: started in the background (the screen follows it in the bar and on the button) — never a page that
 * waits minutes for an answer. → { started, text } or { running, text } (already busy: WHAT it does, how far)
 */
/**
 * (2/12: «δεν με ενδιαφέρει να πατάω το κουμπί κάθε φορά ή να κάνει ανά 5 λεπτά — θέλω να πατάω και να περιμένω να
 * τελειώσει») the button runs the WHOLE work, batch after batch, until nothing is left (or «Σταμάτα», or the AI stops
 * answering) — the bar and the button show «done / all».
 */
let all = null; // { kind, done, total, stop, startedAt }
// (2/12 «οι εργασίες προχωράνε μία-μία … πρέπει να πατάω ξανά») a second AI button while one runs: in LINE, and it starts
// by itself when the first ends. The AI works one job at a time on purpose — one model in the card's memory; changing
// model for every question (photos ⇄ titles) would make all of them slower. The research and the prices are not in
// this line: they go on beside it.
let line = []; // kinds waiting, in the order pressed
let lineTimer = null;
// (14/12 «το AI να έχει μνήμη αν κλείνω και ανοίγω το πρόγραμμα») the «όλα» that runs and the ones in line are written
// down (lib/resume.js): a close / update / «Παύση» keeps them, the next start goes on with them; «Σταμάτα» forgets them
function persist() {
  try {
    const RS = require('./resume');
    const kinds = [all && !all.stop ? all.kind : null].concat(line).filter(Boolean);
    if (kinds.length) RS.keep('ai-all', 'ai', { kind: kinds[0], line: kinds.slice(1) }, { label: 'AI: ' + kinds.map((k) => (KINDS.find((x) => x.id === k) || {}).label || k).join(' → '), left: all ? Math.max(0, all.total - all.done) : 0, total: all ? all.total : 0 });
    else RS.end('ai-all', 'done');
  } catch (_) { /* the work goes on anyway */ }
}
/** (14/12) after a restart: the «όλα» that was running, then the ones that waited in line, in the same order. */
function resumeAll(a) {
  const ks = [a && a.kind].concat((a && a.line) || []).filter((k) => k && RUN[k]);
  const said = [];
  for (const k of ks) { const r = startAll(k); said.push(r.text); }
  if (!ks.length) return { nothing: true, text: 'τίποτα δεν μένει' };
  return { text: said.filter(Boolean).join(' · ').slice(0, 300) || 'ξεκίνησε ξανά', nothing: said.every((t) => /τίποτα δεν μένει/.test(t || '')) };
}
function runAll() { return all ? Object.assign({}, all, { line: line.slice() }) : (line.length ? { line: line.slice() } : null); }
function queued() { return line.slice(); }
function stopAll() { try { require('./resume').end('ai-all', 'stopped'); } catch (_) { /* fine */ } const had = line.length; line = []; if (all) { all.stop = true; return { stopping: true, text: 'Σταματά μόλις τελειώσει η τρέχουσα μικρή παρτίδα' + (had ? ` · ${had} στη σειρά ακυρώθηκαν.` : '.') }; } return { text: had ? `${had} στη σειρά ακυρώθηκαν.` : 'Τίποτα δεν τρέχει.' }; }
function drainLine() {
  clearTimeout(lineTimer); lineTimer = null;
  if (!line.length || all) return;
  if (busy || cur) { lineTimer = setTimeout(drainLine, 5000); if (lineTimer.unref) lineTimer.unref(); return; } // (a small batch of the shift ends first)
  const id = line.shift();
  const r = startAll(id, { fromLine: true });
  if (r.error) note(id, { at: U.nowIso(), did: 0, error: r.text || '' });
  if (!all && line.length) drainLine();
}
function startAll(id, o) {
  if (!RUN[id]) throw new Error('Άγνωστη δουλειά του AI.');
  if (all && all.kind === id) return { running: true, text: `Τρέχει ήδη: ${(KINDS.find((x) => x.id === all.kind) || {}).label} ${all.done}/${all.total}. Η πρόοδος φαίνεται στο κουμπί.` };
  if (all || busy || cur) {
    const k0 = KINDS.find((x) => x.id === id) || {};
    if (!line.includes(id)) line.push(id);
    persist();
    if (!all) drainLine();
    return { queued: true, position: line.indexOf(id) + 1, text: `${k0.label}: μπήκε στη σειρά (${line.indexOf(id) + 1}η) — ξεκινά μόνο του μόλις τελειώσει ${all ? '«' + ((KINDS.find((x) => x.id === all.kind) || {}).label || '') + '»' : 'η μικρή παρτίδα που τρέχει'}. Η έρευνα και οι τιμές συνεχίζουν κανονικά.` };
  }
  void o;
  const s = require('./settings').all();
  if (!(s.localAI && s.localAI.enabled)) return { error: true, text: 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).' };
  const k = KINDS.find((x) => x.id === id);
  // (what can be done NOW: titles answered unclearly wait a week — they are not counted as work for the button)
  let total = 0; try { total = id === 'review' ? reviewPool().length : (coverage().areas.find((x) => x.id === id) || {}).left || 0; } catch (_) { total = 0; }
  if (!total) return { text: `${k.label}: τίποτα δεν μένει — όλα ελεγμένα.` };
  all = { kind: id, done: 0, total, stop: false, startedAt: Date.now() };
  persist();
  (async () => {
    let why = '';
    try {
      // (2/12 «σταματάει κάποιες διεργασίες και δεν τις ξαναξεκινά») a batch that moved nothing forward stopped the whole
      // run — e.g. a batch of titles all answered unclearly, or a moment the AI was busy with the research. Now it goes on
      // while ANYTHING moves (answered / set aside as unclear / skipped); only 3 batches in a row with nothing, an error
      // with nothing done, «Σταμάτα», or nothing left end it — and the reason is written on the line of the work
      let still = 0;
      for (let rounds = 0; rounds < 2000 && !all.stop; rounds++) {
        const r = await runKind(id);
        all.done += r.did || 0;
        if (r.did) persist();
        if (r.did && deps && deps.events) deps.events({ kind: id, label: k.label, r });
        const moved = (r.did || 0) + (r.unclear || 0) + (r.skipped || 0);
        if (r.error && !moved) { if (/δουλεύει ήδη|ήδη μια παρτίδα/.test(r.error) && still < 20) { still++; await new Promise((x) => setTimeout(x, 5000)); continue; } why = r.error; note(id, { at: U.nowIso(), did: 0, error: r.error }); break; }
        if (r.left === 0) break;
        if (!moved) { if (++still >= 3) { why = 'Τρεις παρτίδες στη σειρά χωρίς πρόοδο: σταμάτησε (δες τον λόγο στη γραμμή της δουλειάς).'; break; } await new Promise((x) => setTimeout(x, 3000)); continue; }
        still = 0;
      }
    } catch (e) { why = String((e && e.message) || e); }
    note(id, { at: U.nowIso(), finished: { done: all.done, total: all.total, stopped: !!all.stop, why, at: U.nowIso() } });
    all = null;
    persist();
    drainLine(); // (the next one in line starts by itself)
    if (!all && !line.length) nudge(); // (14/12) and after the last one the shift goes on by itself — not 5′ later
  })();
  return { started: true, text: `Ξεκίνησε: ${k.label} — όλα (${total}). Η πρόοδος φαίνεται στο κουμπί· τελειώνει μόνο του.` };
}
function startKind(id) {
  if (!RUN[id]) throw new Error('Άγνωστη δουλειά του AI.');
  if (busy && !cur) return { running: true, text: 'Το AI ετοιμάζει μια παρτίδα της βάρδιας (έλεγχος ότι απαντά): η πρόοδος φαίνεται σε λίγα δευτερόλεπτα στη γραμμή πάνω.' };
  if (cur) return { running: true, text: `Το AI δουλεύει ήδη: ${cur.label}${cur.of ? ` ${cur.did}/${cur.of}` : ''}. ${cur.kind === id ? 'Η πρόοδος φαίνεται στο κουμπί.' : 'Το δικό σου ξεκινά μόλις τελειώσει — πάτα ξανά σε λίγο.'}` };
  const s = require('./settings').all();
  if (!(s.localAI && s.localAI.enabled)) return { error: true, text: 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).' };
  const k = KINDS.find((x) => x.id === id);
  // (1/12 review) an answer before any work (AI closed / not answering / busy) is written on the line of the work — never silent
  runKind(id).then((r) => { if (r && r.did && deps && deps.events) deps.events({ kind: id, label: k.label, r }); else if (r && r.error && !r.did) note(id, { at: U.nowIso(), did: 0, error: r.error }); }).catch((e) => note(id, { at: U.nowIso(), did: 0, error: String((e && e.message) || e) }));
  return { started: true, text: `Ξεκίνησε: ${k.label}. Η πρόοδος φαίνεται στο κουμπί και στη γραμμή πάνω.` };
}
/**
 * (11/12 «έξυπνη προτεραιότητα: τα πιο χρήσιμα και γρήγορα πρώτα») the order of the shift's kinds: how useful (photos
 * wait for your approval, matches decide prices, titles already approved last) × how fast it went last time (answers
 * a minute, measured) + the time it has waited (none waits for ever behind a faster one). A kind never measured: by use.
 */
const USE = { photos: 3, matches: 2, review: 1 };
function order(d) {
  const now = Date.now();
  const score = (k) => {
    const st = ((d && d.kinds) || {})[k.id] || {};
    const rate = st.did && st.ms ? Math.min(30, st.did / (st.ms / 60000)) : 1;
    const waited = st.at ? (now - new Date(st.at).getTime()) / 1800000 : 6; // (+1 every 30′, no ceiling)
    return (USE[k.id] || 1) * Math.max(0.5, Math.sqrt(rate)) + waited;
  };
  return KINDS.slice().sort((a, b) => score(b) - score(a));
}
/** One step of the shift: the first kind with work, a small batch. → what was done, or why it waits. */
async function tick() {
  if (busy) return { skipped: 'busy' };
  const s = require('./settings').all();
  if (!(s.localAI && s.localAI.enabled)) { waiting('Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).'); return { waiting: 'off' }; }
  if (deps && deps.paused && deps.paused()) { waiting(require('./pause').TEXT); return { waiting: 'paused' }; }
  if (deps && deps.heavy && deps.heavy()) { waiting('Τρέχει βαριά εργασία (π.χ. ημερήσια ενημέρωση): συνεχίζει μετά.'); return { waiting: 'heavy' }; }
  if (deps && deps.allowed && !deps.allowed()) { waiting('Δουλεύεις στον υπολογιστή με το AI: συνεχίζει όταν είναι ελεύθερος ή τη νύχτα («Πότε στο φουλ» στην κάρτα του υπολογιστή).'); return { waiting: 'presence' }; }
  busy = true;
  try {
    // (1/12: three «σφάλμα» and then «όλα ελεγμένα» — the real cause was ONE: the Ollama of the PC did not answer)
    // the AI answers at all? If not: said once, plainly, and nothing is counted as done or failed
    if (!(deps && deps.skipReach)) {
      try { await Promise.race([require('./localai').status(), new Promise((_, rej) => setTimeout(() => rej(new Error('δεν απάντησε σε 15″')), 15000))]); } catch (e) {
        waiting('Το AI δεν απαντά: ' + String(e.message || e).slice(0, 220) + ' — ο υπολογιστής ξανανοίγει το Ollama μόνος του· ξαναδοκιμάζει σε 5′.');
        return { waiting: 'unreachable' };
      }
    }
    const d = data();
    const errs = [];
    // the first kind that is not known to have nothing left (a «nothing left» is asked again after an hour)
    for (const k of order(d)) {
      if (k.id === 'photos' && s.localAI.vision === false) continue;
      const st = (d.kinds || {})[k.id] || {};
      if (st.left === 0 && st.at && Date.now() - new Date(st.at).getTime() < 3600e3) continue;
      if (st.error && st.at && Date.now() - new Date(st.at).getTime() < 15 * 60e3) continue; // (a failure: the next kind; this one again in 15′)
      let r;
      try { r = await runTracked(k, 'auto'); } catch (e) { r = { did: 0, left: st.left == null ? null : st.left, error: e.message || String(e) }; }
      // (9/12) stopped by «Παύση»: what was done is kept; nothing is a failure (it goes on after «Συνέχεια»)
      if (r.error && PAUSED.test(r.error)) { if (r.did) note(k.id, { at: U.nowIso(), did: r.did, left: r.left, total: (st.total || 0) + r.did }); waiting(require('./pause').TEXT); return { waiting: 'paused' }; }
      note(k.id, Object.assign({ at: U.nowIso() }, r, { total: (st.total || 0) + (r.did || 0) }));
      store.update(KEY, { kinds: {} }, (x) => { x.waiting = null; return x; });
      if (r.did && deps && deps.events) deps.events({ kind: k.id, label: k.label, r });
      // (did something → that is this step's work · nothing to do here → the next kind · an error → said, the next kind)
      // (14/12 «η ουρά δεν προχωρά μόνη της») a batch that MOVED the work (answered unclearly / set aside) is work too:
      //  before, it counted as «nothing», the shift wrote «όλα ελεγμένα» and waited 5′ although work was left
      if (r.did || ((r.unclear || 0) + (r.skipped || 0) > 0 && r.left !== 0)) return Object.assign({ kind: k.id, moved: true }, r);
      if (r.error) errs.push(k.label + ': ' + r.error);
    }
    // an error is never «all checked»: said as it is
    if (errs.length) { waiting('Δεν προχώρησε: ' + errs.join(' · ').slice(0, 400)); return { waiting: 'error', errors: errs }; }
    const anyErr = KINDS.some((k) => ((data().kinds || {})[k.id] || {}).error);
    waiting(anyErr ? 'Σε αναμονή: μία δουλειά απέτυχε πριν από λίγο και ξαναδοκιμάζεται σε 15′ (δες τις γραμμές της).' : 'Τίποτα για το AI τώρα: όλα ελεγμένα. Ξανακοιτάζει κάθε ώρα.');
    return { idle: true };
  } finally { busy = false; }
}
/** One kind now (the button of the work centre): the AI answers? then a batch of that kind → what was done / why not. */
async function runKind(id) {
  if (!RUN[id]) throw new Error('Άγνωστη δουλειά του AI.');
  const s = require('./settings').all();
  if (!(s.localAI && s.localAI.enabled)) return { did: 0, error: 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).' };
  try { await Promise.race([require('./localai').status(), new Promise((_, rej) => setTimeout(() => rej(new Error('δεν απάντησε σε 15″')), 15000))]); } catch (e) { return { did: 0, error: 'Το AI δεν απαντά: ' + String(e.message || e).slice(0, 200) }; }
  if (busy) return { did: 0, error: 'Το AI δουλεύει ήδη μια παρτίδα: σε λίγο.' };
  busy = true;
  try {
    const st = (data().kinds || {})[id] || {};
    let r;
    try { r = await runTracked(KINDS.find((k) => k.id === id), 'button'); } catch (e) { r = { did: 0, left: st.left == null ? null : st.left, error: e.message || String(e) }; }
    if (r.error && PAUSED.test(r.error)) r.error = ''; // (9/12: stopped by «Παύση» — not a failure)
    note(id, Object.assign({ at: U.nowIso() }, r, { total: (st.total || 0) + (r.did || 0) }));
    return r;
  } finally { busy = false; }
}
// (11/12 «να τελειώσουν αυτές κάποια στιγμή, γιατί είναι πολλές») a step that did work is followed by the next one in
// 3″, not in 5′: the shift goes on, batch after batch, while there is work and it is allowed (Παύση / «Πότε στο φουλ» /
// a heavy job are asked again before every batch). Nothing left → back to a look every 5′.
let soonT = null;
const WAIT_SHORT = new Set(['paused', 'heavy', 'presence']);
function shiftStep() {
  return tick().then((r) => {
    if (r && r.kind && (r.did || r.moved) && !soonT) { soonT = setTimeout(() => { soonT = null; shiftStep(); }, Number(process.env.SFK_AI_SHIFT_NEXT_MS) || 3000); if (soonT.unref) soonT.unref(); }
    // (14/12) waiting for something that ends by itself (Παύση, a heavy job, you at the PC): asked again in 30″, not 5′ —
    //  the next batch starts as soon as the reason is gone (the check is light: no question to the AI)
    else if (r && WAIT_SHORT.has(r.waiting) && !soonT) { soonT = setTimeout(() => { soonT = null; shiftStep(); }, Number(process.env.SFK_AI_SHIFT_WAIT_MS) || 30000); if (soonT.unref) soonT.unref(); }
    return r;
  }).catch((e) => { console.error('ai shift:', e.message); return null; });
}
function nudge() { if (!soonT && !busy) { soonT = setTimeout(() => { soonT = null; shiftStep(); }, 1000); if (soonT.unref) soonT.unref(); } }
/**
 * (11/12 «όλα τα AI σε μία μεγάλη ουρά, εκεί κάτω στη σειρά») EVERY AI work in ONE line, in the order it will be done:
 * what runs now · what you pressed (first) · then the shift's own order (useful × fast + waited) — with what is left.
 */
function queueView() {
  const d = data();
  const e = eta();
  const leftOf = (id) => ((e.kinds || []).find((x) => x.id === id) || {}).left || 0;
  const perOf = (id) => ((e.kinds || []).find((x) => x.id === id) || {}).perMin || 0;
  const rows = [], seen = new Set();
  const add = (id, state, by) => { if (seen.has(id)) return; const k = KINDS.find((x) => x.id === id); if (!k) return; seen.add(id); rows.push({ id, label: k.label, what: k.what, state, by, left: leftOf(id), perMin: perOf(id) }); };
  const c = cur || (all ? { kind: all.kind, by: 'button' } : null);
  if (c) add(c.kind, 'now', c.by === 'auto' ? 'auto' : 'person');
  for (const id of line) add(id, 'next', 'person');
  for (const k of order(d)) if (leftOf(k.id)) add(k.id, rows.length ? 'line' : 'next', 'auto');
  return rows;
}
/**
 * (14/12 «αν σταματήσει, γράφει σε μία γραμμή ΓΙΑΤΙ και τι θα την ξεκινήσει») nothing runs while AI work is left →
 * { why, start } in plain words; null when it runs or nothing is left.
 */
const STARTS = [
  [/κλειστό/, 'Άνοιξε το τοπικό AI (Ρυθμίσεις → AI).'],
  [/Παύση|παύση/, 'Πάτα «Συνέχεια» πάνω.'],
  [/βαριά/, 'Ξεκινά μόνο του μόλις τελειώσει η βαριά εργασία.'],
  [/Δουλεύεις/, 'Ξεκινά μόνο του όταν αφήσεις τον υπολογιστή ή τη νύχτα· ή άνοιξε «Αυτόματα, συνεχώς».'],
  [/δεν απαντά/, 'Ξεκινά μόνο του μόλις απαντήσει το Ollama (ξαναδοκιμάζει σε 5′).'],
  [/απέτυχε|Δεν προχώρησε/, 'Ξαναδοκιμάζει μόνο του σε 15′· ή πάτα το κουμπί της δουλειάς.'],
];
function stopLine() {
  if (cur || all || busy || line.length) return null;
  const left = eta().left || 0;
  if (!left) return null;
  const w = data().waiting;
  if (!w || !w.why || /όλα ελεγμένα/.test(w.why)) return { why: `Μένουν ${left.toLocaleString('el-GR')} για το AI και δεν τρέχει τώρα.`, start: 'Η επόμενη παρτίδα ξεκινά μόνη της στον επόμενο έλεγχο (έως 5′)· ή πάτα το κουμπί της δουλειάς.' };
  const st = STARTS.find(([re]) => re.test(w.why));
  return { why: w.why, start: st ? st[1] : 'Ξεκινά μόνο του μόλις φύγει ο λόγος.' };
}
/** (11/12) what is left for the AI and when it ends, from the speed MEASURED in the last batch of each kind (kept 60″). */
let etaMemo = null;
function eta() {
  if (etaMemo && Date.now() - etaMemo.at < 60000) return etaMemo.v;
  const d = data();
  const kinds = [];
  let left = 0, mins = 0, unknown = false;
  for (const a of coverage().areas) {
    if (!a.left) continue;
    const st = (d.kinds || {})[a.id] || {};
    const perMin = st.did && st.ms ? Math.round((st.did / (st.ms / 60000)) * 10) / 10 : 0;
    if (!perMin) unknown = true; else mins += a.left / perMin;
    left += a.left;
    kinds.push({ id: a.id, label: a.label, left: a.left, perMin, hours: perMin ? Math.round((a.left / perMin / 60) * 10) / 10 : null });
  }
  const v = { left, hours: left ? Math.round((mins / 60) * 10) / 10 : 0, unknown, kinds };
  etaMemo = { at: Date.now(), v };
  return v;
}
function start(d) {
  deps = d || {};
  if (timer) return;
  setTimeout(() => shiftStep(), 3 * 60000).unref();
  timer = setInterval(() => shiftStep(), EVERY_MS);
  timer.unref();
}
/**
 * (1/12 «σε τι ποσοστό έχει καλύψει τα πάντα το AI… τι χρειάζεται περισσότερη κάλυψη, πόσες έρευνες ακόμα») per area:
 * how many things there are to look at, how many the AI (or you) already looked at, %, what is left, in how many
 * batches / hours of the shift. Counted from what is kept — nothing is asked anywhere.
 */
let resMemo = { at: 0, v: null };
function coverage() {
  const out = [];
  const batchesOf = (left, per) => Math.ceil(left / per);
  const hoursOf = (b) => Math.round((b * EVERY_MS) / 36e5 * 10) / 10;
  const row = (id, label, total, done, per, note) => { const left = Math.max(0, total - done); const b = batchesOf(left, per); out.push({ id, label, total, done, left, pct: total ? Math.round((100 * done) / total) : 100, batches: b, hours: hoursOf(b), note: note || '' }); };
  let items = [];
  try { items = require('./fixes').compute().items; } catch (_) { items = []; }
  // 1. the photos waiting in Διορθώσεις (only those the rules let through: «σωστό» / «αβέβαιο»)
  try {
    const pc = require('./photocheck');
    const seen = ((store.read(pc.VKEY, null) || {}).items) || {}, persons = ((store.read('photo-checks', null) || {}).items) || {};
    let total = 0, done = 0;
    for (const c of items) { if (c.field !== 'images' || c.status !== 'pending') continue; for (const ph of c.photos || []) { if (ph.category !== 'right' && ph.category !== 'maybe') continue; total++; const id = c.site + ':' + c.pid + '|' + ph.u; if ((seen[id] && !seen[id].error) || persons[id]) done++; } } // (1/12 review: a photo the AI failed on is not «checked»)
    row('photos', 'Φωτογραφίες που περιμένουν (όραση)', total, done, Number(process.env.SFK_VISION_ROUND_N) || 12, 'Ελεγμένη = την κοίταξε το AI ή εσύ.');
  } catch (_) { /* not measured */ }
  // 2. the approved / exported titles against their category and brand
  try {
    const titles = items.filter((c) => c.field === 'name' && (c.status === 'approved' || c.status === 'exported') && typeof c.to === 'string');
    row('review', 'Εγκεκριμένοι τίτλοι (αντιφάσεις)', titles.length, titles.filter((c) => { const r = answerOf(c); return r && !r.unclear; }).length, 10, 'Τίτλος ↔ κατηγορία ↔ μάρκα του προϊόντος.');
  } catch (_) { /* not measured */ }
  // 3. the price research's matches (a second opinion; the person's own checks count as looked at)
  try {
    const w = require('./accuracy').aiWork(); // (11/12: same EAN on both sides = proven, no question to the AI)
    row('matches', 'Αντιστοιχίες έρευνας τιμών', w.total, w.done, Number(process.env.SFK_AI_ROUND_N) || 15, 'Είναι το ίδιο προϊόν στο άλλο κατάστημα;' + (w.titles ? ` ${w.titles} τις ξεχώρισε το πρόγραμμα από τους τίτλους.` : '') + (w.proven ? ` ${w.proven} με ίδιο EAN ή κωδικό και στις δύο πλευρές: χωρίς ερώτηση.` : '') + (() => { const A = require('./accuracy'), e = A.examView(); return e ? ' ' + A.examText(e) : ''; })());
  } catch (_) { /* not measured */ }
  // 4. the internet research (the search itself, the AI judges only the doubtful pages in it)
  // (14/12 «να μη μπλοκάρει τίποτα», measured on the real catalogs: codefind.status() is a pass over the whole catalog,
  //  ~0,3″ in which nothing else is answered — workers' reports included — at EVERY call of the Κέντρο εργασιών, the AI
  //  page and the shift) the research's counts at most every 2′, as the other screens already take them
  if (resMemo.v && Date.now() - resMemo.at < (Number(process.env.SFK_RESEARCH_MEMO_MS) || 120000)) return { areas: out, research: resMemo.v, everyMin: Math.round(EVERY_MS / 60000) };
  let research = null;
  try {
    const st = require('./codefind').status();
    const by = st.byStatus || {};
    const all = Object.values(by).reduce((a, b) => a + b, 0);
    research = { looked: st.looked, withFinding: st.withCode, complete: by.complete || 0, partial: by.partial || 0, notFound: by.not_found || 0, noResults: by.no_results || 0, failed: st.failed || 0, waiting: st.waiting || 0, total: all,
      pct: all ? Math.round((100 * (by.complete || 0) + 50 * (by.partial || 0)) / all) : 0 };
  } catch (_) { research = null; }
  if (research) resMemo = { at: Date.now(), v: research };
  return { areas: out, research, everyMin: Math.round(EVERY_MS / 60000) };
}

/** The screen: every kind of work — what it does, last run, done in all, left, and why the AI waits now. */
function view() {
  const d = data();
  return { every: Math.round(EVERY_MS / 60000), waiting: d.waiting || null, last: d.last || null, current: current(),
    kinds: KINDS.map((k) => Object.assign({ id: k.id, label: k.label, what: k.what }, (d.kinds || {})[k.id] || {})) };
}

module.exports = { modelNo, resumeAll, _RUN: RUN, stopLine, queueView, order, eta, nudge, shiftStep, queued, rereadReviews, current, startKind, startAll, stopAll, halt, runAll, clean, runKind, coverage, tick, start, view, reviewOf, reviewRound, reviewPool, KINDS, KEY, REVIEW, setDeps: (d) => { deps = d; } };
