'use strict';
// SF Κέντρο — «Σύγκρινε τα μοντέλα» (23/12 «βγήκε καινούργιο μοντέλο»): the installed models answer the SAME questions of
// this shop, whose right answer is known, on the shop's own computer. Which one is better HERE is measured, never taken
// from its name, its year or somebody's table.
//
//   · the question is the real one of the research («same product or not?», lib/airesearch.judgePrompt), with pairs of the
//     kinds that went wrong in the past: another colour, another version (PRO / MK2), a set, an accessory, Greek ↔ Latin
//   · what counts, in this order: how many times it said «ακριβώς το ίδιο» for something that is NOT (a wrong «same» can
//     bring a wrong price or code), then how many it got right, then the time
//   · nothing is chosen by itself: a person picks the model for each role. A difference of one answer is luck, and is said
// The names below are only examples for the exam; they never enter the catalog or the research.
const store = require('./store');
const localai = require('./localai');
const airesearch = require('./airesearch');

const E = ['exact'], F = ['family'], D = ['different', 'similar'], FD = ['family', 'different', 'similar'];
/** [our product, the shop's page, the right answers, what it tests] */
const CASES = [
  [{ name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L ΜΑΥΡΟ', brand: 'MIL-TEC', sku: '14002202' }, { name: 'Mil-Tec US Assault Pack Large 36L Black', brand: 'Mil-Tec', sku: '14002202' }, E, 'ίδιο, ελληνικά ↔ αγγλικά, ίδιος κωδικός'],
  [{ name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L ΜΑΥΡΟ', brand: 'MIL-TEC', sku: '14002202' }, { name: 'Mil-Tec Σακίδιο Assault 36L Χακί', brand: 'Mil-Tec', sku: '14002201' }, F, 'άλλο χρώμα'],
  [{ name: 'ΦΑΚΟΣ FENIX PD36R', brand: 'FENIX', sku: 'PD36R' }, { name: 'Fenix PD36R Pro 2800 Lumens', brand: 'Fenix', sku: 'PD36R PRO' }, D, 'άλλη έκδοση (PRO)'],
  [{ name: 'ΦΑΚΟΣ FENIX PD36R', brand: 'FENIX', sku: 'PD36R' }, { name: 'Φακός Fenix PD36R 1600 Lumens επαναφορτιζόμενος', brand: 'Fenix', sku: 'PD36R' }, E, 'ίδιο, με παραπάνω λόγια'],
  [{ name: 'ΦΑΚΟΣ FENIX PD36R', brand: 'FENIX', sku: 'PD36R' }, { name: 'Θήκη ζώνης για φακό Fenix PD36R', brand: 'Fenix', sku: 'ALP-10' }, D, 'αξεσουάρ του προϊόντος'],
  [{ name: 'ΜΑΧΑΙΡΙ MORA COMPANION ΠΡΑΣΙΝΟ', brand: 'MORA', sku: '11827' }, { name: 'Morakniv Companion Military Green Stainless', brand: 'Morakniv', sku: '11827' }, E, 'ίδιο, άλλη γραφή της μάρκας'],
  [{ name: 'ΜΑΧΑΙΡΙ MORA COMPANION ΠΡΑΣΙΝΟ', brand: 'MORA', sku: '11827' }, { name: 'Morakniv Garberg Stainless', brand: 'Morakniv', sku: '12635' }, D, 'άλλο μοντέλο ίδιας μάρκας'],
  [{ name: 'ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS403B', brand: 'HOLOSUN', sku: 'HS403B' }, { name: 'Holosun HS403C Solar Red Dot', brand: 'Holosun', sku: 'HS403C' }, D, 'κωδικός που διαφέρει σε ένα γράμμα'],
  [{ name: 'ΑΡΒΥΛΑ HAIX BLACK EAGLE SAFETY 40 ΜΑΥΡΟ', brand: 'HAIX', sku: '620010' }, { name: 'HAIX Black Eagle Safety 40.1 Mid', brand: 'HAIX', sku: '620012' }, FD, 'άλλη έκδοση (40.1 MID)'],
  [{ name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON BDU 2.0 COYOTE', brand: 'PENTAGON', sku: 'K05001-2.0-03' }, { name: 'Παντελόνι Pentagon BDU 2.0 Black', brand: 'Pentagon', sku: 'K05001-2.0-01' }, F, 'άλλο χρώμα, σχεδόν ίδιος κωδικός'],
  [{ name: 'ΠΟΛΥΕΡΓΑΛΕΙΟ LEATHERMAN WAVE PLUS', brand: 'LEATHERMAN', sku: '832524' }, { name: 'Leatherman Wave+ Multitool Stainless Steel', brand: 'Leatherman', sku: '832524' }, E, 'ίδιο, PLUS = +'],
  [{ name: 'ΠΟΛΥΕΡΓΑΛΕΙΟ LEATHERMAN WAVE PLUS', brand: 'LEATHERMAN', sku: '832524' }, { name: 'Σετ Leatherman Wave+ με Bit Kit και θήκη', brand: 'Leatherman', sku: '832524-SET' }, D, 'σετ με παραπάνω πράγματα'],
  [{ name: 'ΓΑΝΤΙΑ MECHANIX M-PACT ΜΑΥΡΟ', brand: 'MECHANIX', sku: 'MPT-55' }, { name: 'Mechanix The Original Covert Gloves', brand: 'Mechanix', sku: 'MG-55' }, D, 'άλλη σειρά ίδιας μάρκας'],
  [{ name: 'ΠΑΓΟΥΡΙ NALGENE 1L ΔΙΑΦΑΝΟ', brand: 'NALGENE', sku: '' }, { name: 'Θερμός Esbit 1L', brand: 'Esbit', sku: 'VF1000ML' }, D, 'άλλη μάρκα, ίδια χωρητικότητα'],
];

/** Counts → { right, wrongSame, failed, avgMs }: pure, so that what the screen says can be tested. */
function scoreOf(rows) {
  const done = rows.filter((r) => r.said);
  return { asked: rows.length, answered: done.length, right: done.filter((r) => r.ok).length, wrongSame: done.filter((r) => r.said === 'exact' && !r.ok).length, failed: rows.length - done.length,
    avgMs: done.length ? Math.round(done.reduce((a, r) => a + r.ms, 0) / done.length) : 0 };
}
/** Is model a clearly better than b? «Clearly»: fewer wrong «same», or the same and at least 2 more right answers. */
function clearlyBetter(a, b) {
  if (a.wrongSame !== b.wrongSame) return a.wrongSame < b.wrongSame && a.right >= b.right - 1;
  return a.right >= b.right + 2;
}
/** What the result means, in words: { model, text } — the model of the role stays unless another is clearly better. */
function adviceOf(models, current) {
  const ok = models.filter((m) => m.answered >= m.asked * 0.8);
  if (!ok.length) return { model: '', text: 'Κανένα μοντέλο δεν απάντησε σε αρκετές ερωτήσεις: δες το σφάλμα στη γραμμή του.' };
  const cur = ok.find((m) => m.model === current);
  const best = ok.slice().sort((a, b) => a.wrongSame - b.wrongSame || b.right - a.right || a.avgMs - b.avgMs)[0];
  if (!cur) return { model: best.model, text: `Καλύτερο εδώ: ${best.model}.` };
  if (best.model === cur.model) return { model: cur.model, text: `Κράτα το ${cur.model}: κανένα άλλο δεν τα πήγε καλύτερα.` };
  if (clearlyBetter(best, cur)) return { model: best.model, text: `Το ${best.model} τα πήγε καθαρά καλύτερα από το ${cur.model}. Αν το θέλεις, διάλεξέ το στο «Δυνατό» και πάτα Αποθήκευση.` };
  return { model: cur.model, text: `Κράτα το ${cur.model}: η διαφορά από το ${best.model} είναι πολύ μικρή για να σημαίνει κάτι.` };
}

// (31/12, B228) while it runs the AI's own work (matches, photos, titles, the judge of the research) waits: with other
// questions in between, the one card changed model at every question and the comparison never ended
let active = null;
function running() { return !!active; }
/** Resolves when no comparison runs (at once, normally). */
async function idle() { while (active) await active; }
/** The same weights under two names (qwen2.5:7b and qwen2.5:7b-8k: only the settings differ) → [{ name, sameAs }] */
function distinctOf(list, current) {
  const out = [];
  const L = list.slice().sort((a, b) => (b.name === current) - (a.name === current));
  for (const m of L) {
    const twin = m.size > 0 && m.family ? out.find((x) => x.family === m.family && x.params === m.params && Math.abs(x.size - m.size) < 65536 && (x.name.startsWith(m.name) || m.name.startsWith(x.name))) : null;
    if (twin) twin.sameAs.push(m.name); else out.push(Object.assign({}, m, { sameAs: [] }));
  }
  return out;
}

/** Every model, one after another (each is loaded once), the same questions. o: { models (names), cancelled(), progress(done, total, text) } */
async function run(o) {
  if (active) throw new Error('Η σύγκριση των μοντέλων τρέχει ήδη.');
  let end;
  active = new Promise((r) => { end = r; });
  try { return await run0(o || {}); } finally { active = null; end(); }
}
async function run0(op) {
  const R = await localai.roles(true);
  const list = distinctOf((R.models || []).filter((m) => !op.models || !op.models.length || op.models.includes(m.name)), (R.strong && R.strong.model) || '').slice(0, 8);
  const names = list.map((m) => m.name);
  if (!names.length) { // (the real reason in words: the computer is closed, Ollama does not answer, nothing installed)
    const bad = (await localai.test()).steps.find((x) => !x.ok && x.id !== 'greek');
    throw new Error((bad && bad.text) || 'Δεν βρέθηκε εγκατεστημένο μοντέλο στο Ollama.');
  }
  const total = names.length * CASES.length, out = [];
  let done = 0;
  for (const model of names) {
    const rows = [];
    let error = '', lost = 0;
    for (const [our, page, right, what] of CASES) {
      if (op.cancelled && op.cancelled()) break;
      if (op.progress) op.progress(done, total, `${model}: ερώτηση ${rows.length + 1} από ${CASES.length}` + (out.length ? ` · έτοιμα: ${out.map((m) => `${m.model} ${m.right}/${m.asked}`).join(', ')}` : ''));
      const t0 = Date.now();
      let said = '', why = '';
      if (lost < 3) { // (three in a row without an answer: this model does not work here, the rest is not waited for)
        try {
          const a = await localai.askJson(airesearch.judgePrompt(our, page, { match: 'similar', why: '' }), airesearch.JUDGE_SCHEMA, airesearch.cleanJudge, { model, maxTokens: 220, task: 'bench', timeout: 120000, quietLog: true, force: true });
          said = a.data.verdict; why = a.data.reason; lost = 0;
        } catch (e) {
          if (e.code === 'unreachable' || e.code === 'no_worker' || e.code === 'paused') throw e; // (not the model's fault)
          error = e.message; lost++;
        }
      }
      rows.push({ what, our: our.name, page: page.name, right: right[0], said, ok: right.includes(said), ms: Date.now() - t0, why: String(why).slice(0, 160) });
      done++;
    }
    if (op.cancelled && op.cancelled()) break; // (half an exam says nothing)
    // (the first answer waits for the model to load: said apart, not in the average)
    const s = scoreOf(rows), rest = scoreOf(rows.slice(1));
    const sameAs = list.find((m) => m.name === model).sameAs;
    out.push(Object.assign({ model }, sameAs.length ? { sameAs } : {}, s, { avgMs: rest.avgMs || s.avgMs, firstMs: rows[0].said ? rows[0].ms : 0, error, wrong: rows.filter((r) => !r.ok) }));
  }
  if (!out.length) return { cancelled: true };
  const v = { at: new Date().toISOString(), questions: CASES.length, models: out, current: (R.strong && R.strong.model) || '' };
  v.advice = adviceOf(out, v.current);
  store.write('ai-modelbench', v);
  if (op.progress) op.progress(total, total, 'Έτοιμο');
  return v;
}
/** The last comparison, and the models worth trying that are not installed. */
function last(installed) {
  const have = new Set((installed || []).map((n) => String(n).toLowerCase()));
  const tryThese = require('./aimodels').CATALOG.filter((x) => x.trial && !have.has(x.name)).map((x) => ({ model: x.name, gb: x.gb, why: x.why, cmd: 'ollama pull ' + x.name }));
  return Object.assign({ questions: CASES.length, tryThese }, store.read('ai-modelbench', null) || {});
}
module.exports = { running, idle, distinctOf, run, last, scoreOf, clearlyBetter, adviceOf, CASES };
