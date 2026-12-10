'use strict';
// SF Κέντρο — ΒΟΗΘΟΣ: «μιλάω στο AI» (1/12: «να μπορώ να του μιλάω, να του πω: δεν θα χρησιμοποιούμε από εδώ και πέρα
// τη λέξη διόπτρα, θα χρησιμοποιούμε οπτικό βοήθημα»).
//
// Ο άνθρωπος γράφει ελεύθερα. Το πρόγραμμα:
//   1. καταλαβαίνει με ΣΤΑΘΕΡΟΥΣ κανόνες τις συνηθισμένες φράσεις (χωρίς AI: γρήγορα, και όταν το PC είναι κλειστό)·
//   2. ό,τι δεν καταλάβει, το ρωτά το τοπικό AI (Ollama) με αυστηρό σχήμα JSON — το AI ΜΟΝΟ μεταφράζει σε μία από τις
//      γνωστές ενέργειες, δεν εκτελεί τίποτα·
//   3. δείχνει τι θα γίνει (πόσα προϊόντα αγγίζει, παραδείγματα) και ΠΕΡΙΜΕΝΕΙ «Επιβεβαίωση»· κάθε ενέργεια περνά από τον
//      ίδιο δρόμο με τις οθόνες (κανόνες λέξεων, μητρώο μαρκών, έρευνα) και αναιρείται από εκεί.
// Τίποτα δεν πάει στα sites: οι τίτλοι αλλάζουν ως προτάσεις στις Διορθώσεις, για έγκριση.
const store = require('./store');
const U = require('./util');

const KEY = 'assistant';
const KEEP = 200;

// the actions the assistant knows (the AI may only choose one of these)
const ACTIONS = {
  term: 'Κοινή λέξη για ένα είδος (τίτλοι)',
  foreign: 'Ξένη λέξη = λέξη του καταστήματος',
  brand_same: 'Δύο ονομασίες = η ίδια μάρκα',
  brand_distinct: 'Δύο μάρκες που μοιάζουν αλλά είναι διαφορετικές',
  research: 'Έρευνα στο internet για προϊόν',
  count: 'Πόσα προϊόντα (ερώτηση)',
  status: 'Κατάσταση του προγράμματος (ερώτηση)',
  forget: 'Αναίρεση κανόνα λέξης',
};
const up = (s) => U.greekUpper(String(s || '')).replace(/[«»"“”'’]/g, '').replace(/\s+/g, ' ').trim();
const phraseOf = (s) => require('./knowledge').phrase(s);

// ---------- 1. fixed rules for the usual sentences ----------
const USE = '(?:ΧΡΗΣΙΜΟΠΟΙΟΥΜΕ|ΧΡΗΣΙΜΟΠΟΙΗΣΕ|ΧΡΗΣΙΜΟΠΟΙΕΙΣ|ΓΡΑΦΟΥΜΕ|ΓΡΑΦΕ|ΓΡΑΨΕ|ΓΡΑΦΕΙΣ|ΛΕΜΕ|ΛΕΓΕ|ΒΑΖΟΥΜΕ|ΒΑΖΕ|ΒΑΛΕ|ΒΑΖΕΙΣ)';
const WORD = '(?:(?:ΤΗ|ΤΗΝ|ΤΟ|ΤΟΝ|ΤΙΣ|ΤΑ|ΤΟΥΣ)\\s+)?(?:(?:ΛΕΞΗ|ΛΕΞΕΙΣ|ΟΡΟ|ΟΝΟΜΑ|ΦΡΑΣΗ)\\s+)?';
const RX = [
  // «δεν θα χρησιμοποιούμε (από εδώ και πέρα) τη λέξη Χ, θα χρησιμοποιούμε Υ»
  { kind: 'term', re: new RegExp(`(?:ΔΕΝ|ΜΗΝ|ΜΗ)\\s+(?:ΘΑ\\s+)?${USE}\\s+(?:ΑΠΟ\\s+ΕΔΩ\\s+ΚΑΙ\\s+(?:ΠΕΡΑ|ΣΤΟ\\s+ΕΞΗΣ)\\s+)?${WORD}(.+?)\\s*(?:[,.;·]|\\s)\\s*(?:ΑΛΛΑ\\s+|ΘΑ\\s+|ΜΟΝΟ\\s+)*${USE}\\s+(?:ΑΠΟ\\s+ΕΔΩ\\s+ΚΑΙ\\s+ΠΕΡΑ\\s+)?${WORD}(.+?)\\s*[.!]?$`), from: 1, to: 2 },
  // «αντί για Χ (θα) γράφουμε Υ» / «αντί για Χ, Υ»
  { kind: 'term', re: new RegExp(`^(?:ΑΠΟ\\s+ΕΔΩ\\s+ΚΑΙ\\s+ΠΕΡΑ\\s+)?ΑΝΤΙ\\s+(?:ΓΙΑ|ΓΙ)\\s+${WORD}(.+?)\\s*,?\\s+(?:ΘΑ\\s+)?${USE}\\s+${WORD}(.+?)\\s*[.!]?$`), from: 1, to: 2 },
  { kind: 'term', re: new RegExp(`^(?:ΑΠΟ\\s+ΕΔΩ\\s+ΚΑΙ\\s+ΠΕΡΑ\\s+)?ΑΝΤΙ\\s+(?:ΓΙΑ|ΓΙ)\\s+${WORD}(.+?)\\s*,\\s*${WORD}(.+?)\\s*[.!]?$`), from: 1, to: 2 },
  // «Υ αντί για Χ»
  { kind: 'term', re: new RegExp(`^(?:${USE}\\s+)?${WORD}(.+?)\\s+ΑΝΤΙ\\s+(?:ΓΙΑ|ΓΙ)\\s+${WORD}(.+?)\\s*[.!]?$`), from: 2, to: 1 },
  // «το Χ να γίνει Υ» / «άλλαξε το Χ σε Υ»
  { kind: 'term', re: new RegExp(`^(?:ΑΛΛΑΞΕ\\s+)?${WORD}(.+?)\\s+(?:ΝΑ\\s+ΓΙΝΕΙ|ΝΑ\\s+ΓΙΝΟΥΝ|ΣΕ)\\s+${WORD}(.+?)\\s*[.!]?$`), from: 1, to: 2, needsAlter: true },
  // «PATCH σημαίνει ΔΙΑΚΡΙΤΙΚΟ»
  { kind: 'foreign', re: /^(?:Η\s+ΛΕΞΗ\s+|ΤΟ\s+)?([A-Z][A-Z0-9 -]{1,30}?)\s+(?:ΣΗΜΑΙΝΕΙ|ΕΙΝΑΙ\s+ΣΤΑ\s+ΕΛΛΗΝΙΚΑ|ΜΕΤΑΦΡΑΖΕΤΑΙ)\s+(.+?)\s*[.!]?$/, from: 1, to: 2 },
  // «η MIL-TEC και η MILTEC είναι (η) ίδια (μάρκα)»
  { kind: 'brand_same', re: /^(?:Η\s+|ΤΑ\s+|ΟΙ\s+)?(.+?)\s+ΚΑΙ\s+(?:Η\s+|ΤΟ\s+)?(.+?)\s+ΕΙΝΑΙ\s+(?:Η\s+)?(?:ΙΔΙΑ|ΙΔΙΟ|ΙΔΙΕΣ)(?:\s+ΜΑΡΚΑ)?\s*[.!]?$/, a: 1, b: 2 },
  { kind: 'brand_distinct', re: /^(?:Η\s+)?(.+?)\s+ΚΑΙ\s+(?:Η\s+)?(.+?)\s+(?:ΔΕΝ\s+ΕΙΝΑΙ\s+(?:Η\s+)?ΙΔΙΑ|ΕΙΝΑΙ\s+ΔΙΑΦΟΡΕΤΙΚΕΣ)(?:\s+ΜΑΡΚΕΣ|\s+ΜΑΡΚΑ)?\s*[.!]?$/, a: 1, b: 2 },
  // «ψάξε (στο internet) (για) το HS407K»
  { kind: 'research', re: /^(?:ΨΑΞΕ|ΕΡΕΥΝΑ|ΚΑΝΕ\s+ΕΡΕΥΝΑ|ΒΡΕΣ)\s+(?:ΣΤΟ\s+INTERNET\s+)?(?:ΓΙΑ\s+)?(?:ΤΟ\s+|ΤΗΝ\s+|ΤΟΝ\s+|ΤΑ\s+)?(?:ΠΡΟΪΟΝ\s+|ΠΡΟΙΟΝ\s+)?(.+?)\s*[.!]?$/, q: 1 },
  // «πόσα προϊόντα δεν έχουν EAN / χωρίς φωτογραφία»
  { kind: 'count', re: /ΠΟΣΑ\s+(?:ΠΡΟΪΟΝΤΑ|ΠΡΟΙΟΝΤΑ)?\s*(?:ΔΕΝ\s+ΕΧΟΥΝ|ΧΩΡΙΣ|ΛΕΙΠΕΙ|ΤΟΥΣ\s+ΛΕΙΠΕΙ)\s+(.+?)\s*[;?]?$/, what: 1 },
  { kind: 'status', re: /^(?:ΤΙ\s+ΚΑΝΕΙΣ|ΤΙ\s+ΓΙΝΕΤΑΙ|ΚΑΤΑΣΤΑΣΗ|ΠΩΣ\s+ΠΑΜΕ|ΤΙ\s+ΚΑΝΕΙ\s+ΤΟ\s+AI)\s*[;?]?$/ },
  { kind: 'forget', re: /^(?:ΞΕΧΑΣΕ|ΑΚΥΡΩΣΕ|ΣΒΗΣΕ|ΑΝΑΙΡΕΣΕ)\s+(?:ΤΟΝ\s+)?(?:ΚΑΝΟΝΑ\s+)?(?:ΓΙΑ\s+)?(?:ΤΗ\s+ΛΕΞΗ\s+|ΤΟ\s+)?(.+?)\s*[.!]?$/, word: 1 },
];
const clean = (s) => up(s).replace(/^(?:Η|Ο|ΤΟ|ΤΗ|ΤΗΝ|ΤΟΝ|ΤΑ|ΟΙ)\s+/, '').replace(/[,.;!?·]+$/, '').trim();

/** The usual sentences → the intent, or null (then the AI is asked). */
function parse(text) {
  const t = up(text);
  if (!t) return null;
  for (const r of RX) {
    const m = t.match(r.re);
    if (!m) continue;
    if (r.kind === 'term' || r.kind === 'foreign') {
      const from = clean(m[r.from]), to = clean(m[r.to]);
      if (!from || !to || from === to || from.split(' ').length > 4 || to.split(' ').length > 4) continue;
      if (r.needsAlter && !/^ΑΛΛΑΞΕ|ΝΑ\s+ΓΙΝ/.test(t)) continue;
      return { action: r.kind, from, to };
    }
    if (r.kind === 'brand_same' || r.kind === 'brand_distinct') { const a = clean(m[r.a]), b = clean(m[r.b]); if (a && b && a !== b) return { action: r.kind, a, b }; continue; }
    if (r.kind === 'research') return { action: 'research', q: clean(m[r.q]) };
    if (r.kind === 'count') return { action: 'count', what: clean(m[r.what]) };
    if (r.kind === 'status') return { action: 'status' };
    if (r.kind === 'forget') return { action: 'forget', word: clean(m[r.word]) };
  }
  return null;
}

// ---------- 2. the AI, only to translate a free sentence into one of the actions ----------
const SCHEMA = { type: 'object', properties: { action: { type: 'string', enum: Object.keys(ACTIONS).concat(['none']) }, from: { type: 'string' }, to: { type: 'string' }, a: { type: 'string' }, b: { type: 'string' }, q: { type: 'string' }, what: { type: 'string' }, word: { type: 'string' } }, required: ['action'] };
function promptOf(text) {
  return `Είσαι ο βοηθός ενός ελληνικού καταστήματος στρατιωτικών ειδών. Ο ιδιοκτήτης σού γράφει μια οδηγία.
Διάλεξε ΜΙΑ ενέργεια από τις: ${Object.entries(ACTIONS).map(([k, v]) => `${k} (${v})`).join(', ')}, ή none αν δεν ταιριάζει καμία.
- term: from = η λέξη που ΔΕΝ θέλει, to = η λέξη που θέλει (στην αρχή των τίτλων, π.χ. «ΣΗΜΑ» → «ΔΙΑΚΡΙΤΙΚΟ»).
- foreign: from = ξένη λέξη, to = η ελληνική λέξη του καταστήματος.
- brand_same / brand_distinct: a, b = οι δύο ονομασίες.
- research: q = το προϊόν (τίτλος ή κωδικός).
- count: what = τι λείπει (EAN, κωδικός, φωτογραφία, περιγραφή, μάρκα).
- forget: word = η λέξη του κανόνα.
Γράψε τις λέξεις με ΚΕΦΑΛΑΙΑ, όπως στους τίτλους. Μην εφευρίσκεις τίποτα που δεν γράφει.
Οδηγία: «${String(text).slice(0, 400)}»`;
}
function validate(o) {
  if (!o || !ACTIONS[o.action]) return o && o.action === 'none' ? { action: 'none' } : null;
  const c = (x) => clean(x || '');
  const r = { action: o.action, from: c(o.from), to: c(o.to), a: c(o.a), b: c(o.b), q: c(o.q), what: c(o.what), word: c(o.word) };
  if ((r.action === 'term' || r.action === 'foreign') && (!r.from || !r.to || r.from === r.to)) return null;
  if ((r.action === 'brand_same' || r.action === 'brand_distinct') && (!r.a || !r.b)) return null;
  if (r.action === 'research' && !r.q) return null;
  return r;
}
async function askAi(text) {
  const s = require('./settings').all();
  if (!(s.localAI && s.localAI.enabled)) return { none: 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).' };
  try {
    const localai = require('./localai');
    // (10/12) the «fast» ROLE is asked by the kind of question («chat»): modelFor('fast') is no kind → the strong (7B) model
    const model = await localai.modelFor('chat').catch(() => '');
    const r = await localai.askJson(promptOf(text), SCHEMA, validate, { maxTokens: 400, task: 'chat', model: model || undefined });
    return r && r.data ? Object.assign({ by: r.model || '' }, r.data) : { none: 'Το AI δεν έδωσε καθαρή απάντηση.' };
  } catch (e) { return { none: 'Το AI δεν απάντησε: ' + (e.message || e) }; }
}

// ---------- 3. what would happen → a proposal waiting for «Επιβεβαίωση» ----------
const startsWith = (title, ph) => { const t = phraseOf(title); return t === ph || t.startsWith(ph + ' '); };
function titlesStarting(ph, n) {
  const catalog = require('./catalog');
  let count = 0; const sample = [];
  for (const site of ['sf', 'st']) { let list = []; try { list = catalog.load(site).products || []; } catch (_) { list = []; } for (const p of list) { if (p.type === 'variation' || !startsWith(p.name, ph)) continue; count++; if (sample.length < (n || 3)) sample.push(p.name); } }
  return { count, sample };
}
const FIELD_WORDS = [[/EAN|BARCODE|ΓΡΑΜΜΩΤ/, 'ean', 'EAN'], [/ΚΩΔΙΚ|SKU/, 'sku', 'κωδικό (SKU)'], [/ΦΩΤΟ|ΕΙΚΟΝ/, 'images', 'φωτογραφία'], [/ΣΥΝΤΟΜ/, 'short', 'σύντομη περιγραφή'], [/ΠΕΡΙΓΡΑΦ/, 'desc', 'περιγραφή'], [/ΜΑΡΚ/, 'brand', 'μάρκα'], [/ΤΙΜ/, 'price', 'τιμή'], [/ΚΑΤΗΓΟΡ/, 'cats', 'κατηγορία']];
function countMissing(what) {
  const f = FIELD_WORDS.find(([re]) => re.test(up(what)));
  if (!f) return null;
  const catalog = require('./catalog');
  const res = {};
  for (const site of ['sf', 'st']) {
    let n = 0, all = 0;
    for (const p of (catalog.load(site).products || [])) {
      if (p.type === 'variation') continue;
      all++;
      const v = f[1] === 'images' ? (p.images || []).length : f[1] === 'cats' ? (p.cats || []).length : f[1] === 'price' ? Number(p.price) > 0 : f[1] === 'desc' ? String(p.desc || '').replace(/<[^>]+>/g, '').trim().length > 40 : String(p[f[1] === 'ean' ? 'ean' : f[1]] || '').trim();
      if (!v) n++;
    }
    res[site] = { n, all };
  }
  return { field: f[1], label: f[2], res };
}

async function plan(intent) {
  const K = require('./knowledge');
  const a = intent.action;
  if (a === 'term') {
    const from = phraseOf(intent.from), to = phraseOf(intent.to);
    if (!/[Α-Ω]/.test(to)) return { reply: `Η λέξη του καταστήματος γράφεται στα ελληνικά («${to}»). Αν εννοείς ξένη λέξη = ελληνική, γράψε π.χ. «${to} σημαίνει …».` };
    const t = titlesStarting(from, 3), back = titlesStarting(to, 0);
    // the owner's «one common name» rule turned the other way, instead of two rules fighting
    const owner = K.terms().rules.find((r) => r.owner && r.flippable && !r.pair && phraseOf((r.from || [])[0]) === to && phraseOf(r.to) === from);
    const same = K.terms().rules.find((r) => !r.removed && (r.from || []).map(phraseOf).includes(from) && phraseOf(r.to) === to);
    if (same) return { reply: `Αυτό ισχύει ήδη: «${to}» αντί για «${from}» (${same.source || 'κανόνας'}).` };
    return { proposal: { kind: 'term', from, to, flip: owner ? owner.id : '' },
      reply: `Θα γίνει κανόνας: στην αρχή των τίτλων **«${to}»** αντί για **«${from}»**.` +
        ` ${t.count ? `Αγγίζει ${t.count} τίτλους (π.χ. ${t.sample.join(' · ')}). Έρχονται ως προτάσεις στις Διορθώσεις, για έγκριση.` : 'Κανένας τίτλος σήμερα δεν ξεκινά έτσι· ισχύει για τους επόμενους.'}` +
        (owner ? ` (Αλλάζει τη φορά του κανόνα «ένα κοινό όνομα»: οι ${back.count} τίτλοι με «${to}» μένουν όπως είναι.)` : '') };
  }
  if (a === 'foreign') {
    const to = phraseOf(intent.to);
    if (!/[Α-Ω]/.test(to)) return { reply: 'Η λέξη του καταστήματος γράφεται στα ελληνικά.' };
    return { proposal: { kind: 'foreign', from: phraseOf(intent.from), to }, reply: `Θα γίνει κανόνας: η ξένη λέξη «${phraseOf(intent.from)}» σε τίτλο = «${to}» (το είδος μπαίνει πρώτο, για έγκριση).` };
  }
  if (a === 'brand_same' || a === 'brand_distinct') {
    const B = require('./brands');
    const already = a === 'brand_same' ? B.same(intent.a, intent.b) : B.distinct(intent.a, intent.b);
    if (already) return { reply: `Αυτό το ξέρει ήδη το μητρώο μαρκών.` };
    return { proposal: { kind: a, a: intent.a, b: intent.b }, reply: a === 'brand_same' ? `Θα γραφτεί στο μητρώο μαρκών: «${intent.a}» και «${intent.b}» είναι η ίδια μάρκα (κοινό όνομα: ${intent.a}). Οι προτάσεις μάρκας υπολογίζονται ξανά.` : `Θα γραφτεί στο μητρώο μαρκών: «${intent.a}» και «${intent.b}» είναι ΔΙΑΦΟΡΕΤΙΚΕΣ μάρκες (ποτέ «ίδιο προϊόν» μόνο από το όνομα).` };
  }
  if (a === 'research') {
    const catalog = require('./catalog');
    const rows = [];
    for (const site of ['sf', 'st']) { const r = catalog.productsView({ site, search: intent.q, per: 5 }); for (const x of (r.rows || []).slice(0, 5)) rows.push({ site, id: x.id, name: x.name }); }
    if (!rows.length) return { reply: `Δεν βρήκα προϊόν για «${intent.q}». Γράψε τον τίτλο ή τον κωδικό του.` };
    return { products: rows.slice(0, 6), reply: rows.length === 1 ? `Βρήκα: ${rows[0].name}. Πάτα «Έρευνα» για πλήρη έρευνα στο internet (το AI κρίνει τις αμφίβολες σελίδες).` : `Βρήκα ${rows.length} προϊόντα — διάλεξε ποιο να ερευνήσω:` };
  }
  if (a === 'count') {
    const c = countMissing(intent.what);
    if (!c) return { reply: 'Ρώτα για: EAN, κωδικό, φωτογραφία, περιγραφή, σύντομη περιγραφή, μάρκα, τιμή ή κατηγορία.' };
    const n = (s) => `${U.fmtNum ? U.fmtNum(c.res[s].n) : c.res[s].n} από ${c.res[s].all}`;
    return { reply: `Χωρίς ${c.label}: SpecialForces ${n('sf')} · Στρατιωτικά Είδη ${n('st')}. (Τα κύρια προϊόντα, όχι οι παραλλαγές.)`, link: { view: 'flow', label: 'Δες τα στη Ροή εργασίας' } };
  }
  if (a === 'status') {
    let h = null; try { h = require('./health').view(); } catch (_) { h = null; }
    let ai = null; try { ai = require('./aiactivity').view({}); } catch (_) { ai = null; }
    const lv = { ok: 'ΟΚ', warn: 'ΠΡΟΣΟΧΗ', crit: 'ΚΡΙΣΙΜΟ', unknown: 'άγνωστο' };
    const parts = h ? Object.entries(h.items || h).filter(([, x]) => x && x.level).map(([k, x]) => `${k}: ${lv[x.level] || x.level}`) : [];
    return { reply: (parts.length ? 'Υγεία: ' + parts.join(' · ') + '. ' : '') + (ai ? `AI (24 ώρες): έκρινε ${ai.counts.judged} σελίδες (${ai.counts.same} ίδιο προϊόν), κοίταξε ${ai.counts.vision} φωτογραφίες.` : ''), link: { view: 'ai', label: 'Δες τι κάνει το AI' } };
  }
  if (a === 'forget') {
    const w = phraseOf(intent.word);
    const r = K.terms().rules.find((x) => !x.owner && !x.removed && ((x.from || []).map(phraseOf).includes(w) || phraseOf(x.to) === w));
    if (!r) return { reply: `Δεν βρήκα δικό σου κανόνα για «${w}» (οι κανόνες του ιδιοκτήτη αλλάζουν φορά με «γράφουμε Χ αντί για Υ»).` };
    return { proposal: { kind: 'forget', id: r.id, from: (r.from || []).join(', '), to: r.to }, reply: `Θα αναιρεθεί ο κανόνας «${r.to}» αντί για «${(r.from || []).join(', ')}».` };
  }
  return { reply: 'Δεν κατάλαβα τι να κάνω.' };
}

const EXAMPLES = ['Δεν θα χρησιμοποιούμε τη λέξη διόπτρα, θα χρησιμοποιούμε οπτικό βοήθημα', 'Αντί για ΣΗΜΑ γράφε ΔΙΑΚΡΙΤΙΚΟ', 'PATCH σημαίνει ΔΙΑΚΡΙΤΙΚΟ', 'Η MIL-TEC και η MILTEC είναι ίδια μάρκα', 'Ψάξε το HS407K', 'Πόσα προϊόντα δεν έχουν EAN;', 'Τι κάνει το AI;'];

/** A message of the person → { reply, proposal?, products?, link?, by } (kept in the conversation). */
async function say(text, by) {
  const msg = String(text || '').trim().slice(0, 500);
  if (!msg) throw new Error('Γράψε κάτι.');
  let intent = parse(msg), how = 'κανόνες';
  if (!intent) { const ai = await askAi(msg); if (ai.none || ai.action === 'none' || !ai.action) { return remember(by, msg, { reply: (ai.none ? ai.none + ' ' : 'Δεν κατάλαβα. ') + 'Παραδείγματα: ' + EXAMPLES.map((x) => '«' + x + '»').join(' · '), how: ai.none ? 'κανόνες' : 'AI' }); } intent = ai; how = 'AI' + (ai.by ? ' (' + ai.by + ')' : ''); }
  const p = await plan(intent);
  return remember(by, msg, Object.assign({ how, intent }, p));
}
function remember(by, msg, out) {
  const id = U.uid('m');
  const row = { id, at: U.nowIso(), by: by || '', text: msg, reply: out.reply || '', how: out.how || '', proposal: out.proposal || null, products: out.products || null, link: out.link || null, state: out.proposal ? 'waiting' : '' };
  store.update(KEY, {}, (d) => { d.items = (d.items || []).concat([row]).slice(-KEEP); return d; });
  return row;
}

/** «Επιβεβαίωση» of a waiting proposal → what was done (through the same functions as the screens). */
function confirm(id, by) {
  const d = store.read(KEY, null) || {};
  const row = (d.items || []).find((x) => x.id === id);
  if (!row || !row.proposal) throw new Error('Δεν βρέθηκε η πρόταση.');
  if (row.state !== 'waiting') throw new Error(row.state === 'done' ? 'Έχει ήδη γίνει.' : 'Ακυρώθηκε.');
  const p = row.proposal;
  const K = require('./knowledge');
  let done = '';
  if (p.kind === 'term') {
    if (p.flip) { K.flip(p.flip, by); done = `Από τώρα: «${p.to}» αντί για «${p.from}» (και στον πληθυντικό).`; }
    else {
      // a person's opposite rule goes first (never two rules fighting)
      for (const r of K.terms().rules.filter((x) => !x.owner && !x.removed && (x.from || []).map(phraseOf).includes(p.to) && phraseOf(x.to) === p.from)) K.removeRule(r.id, by);
      K.addRule({ kind: 'preferred', from: [p.from], to: p.to }, by); done = `Από τώρα: «${p.to}» αντί για «${p.from}».`;
    }
  } else if (p.kind === 'foreign') { K.addRule({ kind: 'foreign', from: [p.from], to: p.to }, by); done = `Από τώρα: «${p.from}» = «${p.to}».`; }
  else if (p.kind === 'brand_same' || p.kind === 'brand_distinct') { require('./brands').decide({ names: [p.a, p.b], verdict: p.kind === 'brand_same' ? 'same' : 'distinct', canon: p.a, source: 'Βοηθός: ' + row.text }, by); done = 'Γράφτηκε στο μητρώο μαρκών.'; }
  else if (p.kind === 'forget') { K.removeRule(p.id, by); done = 'Ο κανόνας αναιρέθηκε.'; }
  else throw new Error('Άγνωστη ενέργεια.');
  store.update(KEY, {}, (x) => { const r = (x.items || []).find((y) => y.id === id); if (r) { r.state = 'done'; r.doneAt = U.nowIso(); r.doneBy = by || ''; r.done = done; } return x; });
  try { require('./checks').invalidate(); } catch (_) { /* fine */ }
  try { require('./fixes').invalidate(); } catch (_) { /* fine */ }
  return { ok: true, done };
}
function cancel(id) { store.update(KEY, {}, (x) => { const r = (x.items || []).find((y) => y.id === id); if (r && r.state === 'waiting') r.state = 'cancelled'; return x; }); return { ok: true }; }
function history(n) { return { items: ((store.read(KEY, null) || {}).items || []).slice(-(Number(n) || 30)), examples: EXAMPLES }; }

module.exports = { parse, plan, say, confirm, cancel, history, validate, ACTIONS, EXAMPLES, KEY };
