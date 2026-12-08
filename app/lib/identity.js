'use strict';
// SF Κέντρο — PRODUCT INTELLIGENCE: η ΤΑΥΤΟΤΗΤΑ ενός προϊόντος και η ΕΞΗΓΗΣΗ μιας αντιστοίχισης (2/12).
//
// identityOf(p, site) → ό,τι ξέρει το πρόγραμμα για ένα προϊόν, πεδίο-πεδίο, ΜΕ ΠΗΓΗ και ΚΑΤΑΣΤΑΣΗ:
//   confirmed  επιβεβαιωμένο   — δύο ανεξάρτητα στοιχεία συμφωνούν (π.χ. πεδίο μάρκας + τίτλος + μητρώο)
//   stated     δηλωμένο        — το λέει ένα πεδίο του καταστήματος (μάρκα, κωδικός, EAN, ιδιότητα)
//   inferred   υπόθεση         — βγαίνει από τον τίτλο / την κατηγορία, κανένα πεδίο δεν το λέει
//   conflict   αντίφαση        — δύο στοιχεία λένε άλλο πράγμα: ΔΕΝ διαλέγει μόνο του
//   unknown    άγνωστο         — δεν υπάρχει πουθενά (ποτέ «συμπλήρωση» από φαντασία)
// explainMatch(ours, theirs) → «γιατί το αναγνώρισα / γιατί όχι», διάσταση-διάσταση: μάρκα, μοντέλο, κωδικός, EAN,
//   είδος, χρώμα, μέγεθος, ποσότητα, φωτογραφία, αντιφάσεις — και η απόφαση: exact · family · similar · conflicting ·
//   unknown · none. Η απόφαση είναι ΤΗΣ market.compare (μία λογική για όλο το πρόγραμμα)· εδώ εξηγείται.
// Καμία εξήγηση δεν γράφεται από AI: όλες βγαίνουν από τα πραγματικά πεδία, τους κανόνες και το μητρώο μαρκών.
const U = require('./util');

const M = () => require('./market');
const B = () => require('./brands');
const STATUS = { confirmed: 'Επιβεβαιωμένο', stated: 'Δηλωμένο (πεδίο)', inferred: 'Υπόθεση', conflict: 'Αντίφαση', unknown: 'Άγνωστο' };
// materials / standards: what it is made of — never a model name (KYDEX, CORDURA…)
const MATERIAL = /^(KYDEX|CORDURA|KEVLAR|GORETEX|GORE|TEX|NYLON|RIPSTOP|NEOPRENE|POLYMER|POLYESTER|COTTON|LEATHER|CANVAS|DYNEEMA|TITANIUM|ALUMINIUM|ALUMINUM|G10|SOFTSHELL|FLEECE|ΔΕΡΜΑ|ΔΕΡΜΑΤΙΝ\w*|ΒΑΜΒΑΚ\w*|ΠΟΛΥΕΣΤΕΡ|ΝΑΪΛΟΝ|ΝΑΙΛΟΝ|ΑΛΟΥΜΙΝ\w*|ΑΤΣΑΛ\w*|ΑΝΟΞΕΙΔΩΤ\w*)$/;
const PIECES = /(\d+)\s*(ΤΕΜ|ΤΜΧ|PCS|PC|ΤΕΜΑΧΙΑ|PIECES|ΤΕΜΑΧΙΟ)\b/i;

function fact(field, label, value, status, source, how) { return { field, label, value: value == null ? '' : value, status, statusLabel: STATUS[status], source: source || '', how: how || '' }; }

/** The brand of a product: field, title, registry — agreed, contradicted or unknown. → { canon, status, how[], conflict, … } */
function brandOf(p) {
  const b = B();
  const field = String(p.brand || '').trim();
  const title = String(p.name || '');
  const out = { field, canon: '', status: 'unknown', how: [], registry: null, inTitle: false, others: [], compat: [] };
  const house = field && b.HOUSE.test(b.sq(field));
  const reg = field && !house ? b.resolve(field) : null;
  if (reg) out.registry = { canon: reg.canon, rel: reg.rel, conf: reg.entry && reg.entry.conf, sources: (reg.entry && reg.entry.sources) || [], site: reg.entry && reg.entry.site || '', maker: reg.entry && reg.entry.maker || '', note: reg.entry && reg.entry.note || '' };
  // the field's brand (or one of its official spellings) written in the title
  const spell = field && !house ? [field].concat(b.alts(field)) : [];
  out.inTitle = spell.some((n) => b.inTitle(title, n));
  // OTHER brands of the registry written in the title: after «ΓΙΑ / FOR» = what it fits (compatibility), else a contradiction
  const up = ' ' + U.foldKey(title) + ' ';
  for (const e of b.view().entries) {
    if (reg && e.canon === reg.canon) continue;
    for (const n of [e.canon].concat(e.names.filter((x) => x.rel === 'alias').map((x) => x.name))) {
      if (String(n).length < 3 || !b.inTitle(title, n)) continue;
      const k = U.foldKey(n);
      const compat = new RegExp(' (ΓIA|ΓΙΑ|FOR|GIA|ΣΥΜΒΑΤ\\S*|COMPATIBLE WITH) (\\S+ ){0,3}' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' ').test(up);
      if (b.same(n, field, { maker: true })) continue;
      (compat ? out.compat : out.others).push(e.canon);
      break;
    }
  }
  out.others = [...new Set(out.others)]; out.compat = [...new Set(out.compat)];
  if (house) {
    out.status = out.others.length ? 'inferred' : 'unknown';
    out.canon = out.others[0] || '';
    out.how.push(`Το πεδίο μάρκας έχει το όνομα του καταστήματος («${field}»), όχι μάρκα κατασκευαστή.`);
    if (out.others.length) out.how.push(`Ο τίτλος γράφει ${out.others[0]} — υπόθεση, όχι επιβεβαίωση.`);
    return out;
  }
  if (!field) {
    if (out.others.length === 1) { out.status = 'inferred'; out.canon = out.others[0]; out.how.push(`Κενό πεδίο μάρκας· ο τίτλος γράφει ${out.others[0]} (γνωστή μάρκα του μητρώου) — υπόθεση μέχρι να το επιβεβαιώσεις.`); }
    else if (out.others.length > 1) { out.status = 'conflict'; out.how.push(`Κενό πεδίο μάρκας και ο τίτλος γράφει δύο μάρκες (${out.others.join(', ')}): δεν διαλέγω μόνος μου.`); }
    else out.how.push('Κενό πεδίο μάρκας και καμία γνωστή μάρκα στον τίτλο: άγνωστη.');
    return out;
  }
  out.canon = reg ? reg.canon : b.canon(field);
  if (out.others.length) {
    out.status = 'conflict';
    out.how.push(`Το πεδίο μάρκας λέει ${field}, αλλά ο τίτλος γράφει ${out.others.join(', ')} (όχι μετά από «ΓΙΑ»): αντίφαση — δεν διαλέγω μόνος μου.`);
    return out;
  }
  out.how.push(`Το πεδίο μάρκας λέει «${field}»${reg && reg.canon !== field.toUpperCase() ? ` (= ${reg.canon} κατά το μητρώο: ${({ alias: 'άλλη επίσημη γραφή', abbr: 'συντομογραφία', misspelling: 'λάθος γραφή', manufacturer: 'κατασκευαστής', distributor: 'διανομέας', line: 'σειρά' })[reg.rel] || 'ίδια'})` : ''}.`);
  if (out.inTitle) out.how.push('Ο τίτλος γράφει την ίδια μάρκα.');
  else out.how.push('Ο τίτλος δεν τη γράφει (δεν είναι αντίφαση — πολλοί τίτλοι δεν έχουν μάρκα).');
  if (reg) out.how.push(`Το μητρώο μαρκών την ξέρει${(out.registry.sources || []).length ? ' (πηγή: ' + out.registry.sources[0] + ')' : ' (χωρίς εξωτερική πηγή ακόμα)'}.`);
  if (out.compat.length) out.how.push(`Αναφέρει και ${out.compat.join(', ')} μετά από «ΓΙΑ»: συμβατότητα, όχι μάρκα του προϊόντος.`);
  out.status = (out.inTitle && reg) || (out.inTitle && reg == null) ? (reg ? 'confirmed' : 'confirmed') : 'stated';
  if (!reg && out.inTitle) out.how.push('Πεδίο και τίτλος συμφωνούν (δύο στοιχεία) — δεν είναι ακόμα στο μητρώο μαρκών.');
  return out;
}

/** Everything the program knows about one product, with where each part comes from. p: a catalog product. */
function identityOf(p, site, o) {
  const m = M(), X = m._id;
  const opt = o || {};
  const f = m.features({ name: p.name || '', brand: p.brand || '', sku: p.sku || '', ean: p.ean || '', price: p.price || 0, attrs: p.attrs, images: p.images });
  const facts = [], conflicts = [], unknown = [], rules = [];
  const title = String(p.name || '');
  // the title, as read
  const norm = U.collapse(U.decodeEntities(title)).toUpperCase();
  // ---- brand
  const br = brandOf(p);
  facts.push(fact('brand', 'Μάρκα', br.canon || br.field || '', br.status, br.field ? 'πεδίο μάρκας' + (br.inTitle ? ' + τίτλος' : '') + (br.registry ? ' + μητρώο' : '') : br.canon ? 'τίτλος + μητρώο' : '', br.how.join(' ')));
  if (br.status === 'conflict') conflicts.push({ field: 'brand', text: br.how[br.how.length - 1] || br.how.join(' ') });
  if (br.status === 'unknown') unknown.push('μάρκα');
  rules.push('Μάρκα: πρώτα το πεδίο, μετά ο τίτλος, μετά το μητρώο· μάρκα μετά από «ΓΙΑ» = συμβατότητα.');
  // ---- product type (the first Greek word of the title: «ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ»)
  const kind = f.kind || '';
  facts.push(fact('kind', 'Είδος', kind, kind ? 'inferred' : 'unknown', kind ? 'πρώτη λέξη του τίτλου' : '', kind ? 'Οι τίτλοι του καταστήματος ξεκινούν με το είδος.' : ''));
  if (!kind) unknown.push('είδος (ο τίτλος δεν ξεκινά με ελληνική λέξη είδους)');
  // ---- model: the words that name the model (brand, colours, sizes, kind words, materials left out)
  // (the brand found in the title is not a model word; what follows «ΓΙΑ / FOR» is what it fits — compatibility)
  const brandWords = new Set([br.canon].concat(br.others || []).filter(Boolean).flatMap((x) => X.brandTokens(x).concat(X.tokensOf(x).map(X.ntok))));
  const compatWords = new Set();
  (f.seq || []).forEach((t, i) => { if (/^(ΓΙΑ|FOR|GIA)$/.test(t)) for (let j = i + 1; j <= i + 3 && j < f.seq.length; j++) { if ((/^[Α-Ω]+$/.test(f.seq[j]) && f.seq[j].length > 3) || MATERIAL.test(f.seq[j]) || m.coloursOf(f.seq[j]).size) break; compatWords.add(f.seq[j]); } });
  const keys = (f.keys || []).filter((k) => !MATERIAL.test(k) && !brandWords.has(k) && !compatWords.has(k));
  if (compatWords.size && !br.compat.length) facts.push(fact('compat', 'Συμβατό με', [...compatWords].join(' '), 'inferred', 'τίτλος («ΓΙΑ …»)', 'Ό,τι ακολουθεί το «ΓΙΑ» είναι αυτό που εξυπηρετεί — όχι το μοντέλο.'));
  const materials = (f.seq || []).filter((t) => MATERIAL.test(t));
  const model = keys.filter((k) => !X.MODIFIERS.has(k)).join(' ');
  facts.push(fact('model', 'Μοντέλο', model, model ? 'inferred' : 'unknown', model ? 'τίτλος' : '', model ? 'Λέξεις του τίτλου που δεν είναι μάρκα, είδος, χρώμα, μέγεθος, υλικό ή γενική λέξη.' : ''));
  if (!model) unknown.push('μοντέλο');
  if (materials.length) facts.push(fact('material', 'Υλικό', [...new Set(materials)].join(', '), 'inferred', 'τίτλος', 'Λέξη υλικού — ποτέ όνομα μοντέλου.'));
  const versions = (f.seq || []).filter((t) => X.MODIFIERS.has(t));
  if (versions.length) facts.push(fact('version', 'Έκδοση', versions.join(' '), 'inferred', 'τίτλος', 'Λέξη έκδοσης (PRO, MK2…): άλλη έκδοση = άλλο προϊόν.'));
  // ---- codes: shop SKU · base model code · variant part · EAN
  const sku = String(p.sku || '').trim();
  const cb = f.code;
  facts.push(fact('sku', 'Κωδικός (SKU καταστήματος)', sku, sku ? 'stated' : 'unknown', sku ? 'πεδίο SKU' : '', sku ? 'Ο κωδικός του καταστήματος· μπορεί να είναι και του κατασκευαστή (MPN), αλλά δεν το υποθέτω.' : ''));
  if (!sku) unknown.push('κωδικός (SKU)');
  if (cb) facts.push(fact('codeBase', 'Βασικός κωδικός μοντέλου', cb.base + (cb.tail ? ' · έκδοση/τύπωμα -' + cb.tail : '') + (cb.vtail ? ' · παραλλαγή -' + cb.vtail : ''), 'inferred', 'κωδικός SKU', 'Ο κωδικός χωρισμένος: βάση = μοντέλο, γράμματα = έκδοση/τύπωμα, αριθμός μετά = παραλλαγή (χρώμα / μέγεθος / συσκευασία).'));
  const titleCodes = (f.codes || []).filter((c) => !sku || U.normSku(c) !== U.normSku(sku));
  if (titleCodes.length) facts.push(fact('titleCode', 'Κωδικός μέσα στον τίτλο', titleCodes.join(', '), 'inferred', 'τίτλος', 'Οι τίτλοι δεν πρέπει να έχουν κωδικό (κανόνας του καταστήματος).'));
  const mpnAttr = (p.attrs || []).find((a) => /mpn|κατασκευαστ|part ?number|κωδικός κατ/i.test(a.name || ''));
  facts.push(fact('mpn', 'MPN κατασκευαστή', mpnAttr ? (mpnAttr.terms || []).join(', ') : '', mpnAttr ? 'stated' : 'unknown', mpnAttr ? 'ιδιότητα «' + mpnAttr.name + '»' : '', mpnAttr ? '' : 'Κανένα πεδίο δεν το λέει (το SKU δεν θεωρείται MPN).'));
  const eanRaw = String(p.ean || '').trim(), ean = m.gtinOf(eanRaw);
  if (eanRaw) facts.push(fact('ean', 'EAN / GTIN', eanRaw, ean ? 'stated' : 'conflict', 'πεδίο EAN', ean ? 'Σωστό ψηφίο ελέγχου.' : 'ΛΑΘΟΣ ψηφίο ελέγχου ή μήκος — δεν χρησιμοποιείται.'));
  else { facts.push(fact('ean', 'EAN / GTIN', '', 'unknown', '', '')); unknown.push('EAN'); }
  if (eanRaw && !ean) conflicts.push({ field: 'ean', text: `Το EAN «${eanRaw}» δεν είναι έγκυρο (ψηφίο ελέγχου / μήκος).` });
  // ---- colour: title and attributes
  const tc = [...m.coloursOf(title)];
  const colAttr = (p.attrs || []).find((a) => /χρωμ|χρώμ|colou?r/i.test(a.name || ''));
  const ac = colAttr ? [...new Set((colAttr.terms || []).flatMap((t) => [...m.coloursOf(String(t))]))] : [];
  if (tc.length && ac.length && !colAttr.variation && !tc.some((c) => ac.includes(c))) { facts.push(fact('colour', 'Χρώμα', tc.join(', ') + ' / ' + ac.join(', '), 'conflict', 'τίτλος ⇄ ιδιότητα', 'Ο τίτλος και η ιδιότητα χρώματος λένε άλλο χρώμα.')); conflicts.push({ field: 'colour', text: `Χρώμα: ο τίτλος λέει ${tc.join(', ')}, η ιδιότητα ${ac.join(', ')}.` }); }
  else if (tc.length || ac.length) facts.push(fact('colour', 'Χρώμα', (tc.length ? tc : ac).join(', ') + (colAttr && colAttr.variation ? ` (παραλλαγές: ${(colAttr.terms || []).length})` : ''), tc.length && ac.length ? 'confirmed' : ac.length ? 'stated' : 'inferred', tc.length && ac.length ? 'τίτλος + ιδιότητα' : ac.length ? 'ιδιότητα «' + colAttr.name + '»' : 'τίτλος', ''));
  else facts.push(fact('colour', 'Χρώμα', '', 'unknown', '', ''));
  // ---- size: attributes (variations) and the title
  const sizeAttr = (p.attrs || []).find((a) => /μέγεθ|μεγεθ|size|νούμερ/i.test(a.name || ''));
  const ts = (f.seq || []).filter((t) => X.SIZES.has(t) && !['ONE', 'SIZE', 'ONESIZE'].includes(t));
  if (sizeAttr) facts.push(fact('size', 'Μέγεθος', (sizeAttr.terms || []).slice(0, 12).join(', '), 'stated', 'ιδιότητα «' + sizeAttr.name + '»' + (sizeAttr.variation ? ' (παραλλαγές)' : ''), ''));
  else if (ts.length) facts.push(fact('size', 'Μέγεθος', ts.join(', '), 'inferred', 'τίτλος', 'Το μέγεθος πρέπει να είναι ιδιότητα / παραλλαγή, όχι στον τίτλο.'));
  else facts.push(fact('size', 'Μέγεθος', '', 'unknown', '', ''));
  // ---- gender / age, quantity / set, condition
  if (f.women || f.kids) facts.push(fact('gender', 'Φύλο / ηλικία', f.women ? 'γυναικείο' : 'παιδικό', 'inferred', 'τίτλος', ''));
  const pc = norm.match(PIECES);
  if (pc || f.bundle) facts.push(fact('pack', 'Ποσότητα / σετ', pc ? `${pc[1]} τεμάχια` : 'σετ / πακέτο', 'inferred', 'τίτλος', 'Άλλη ποσότητα = άλλο προϊόν (τιμή, EAN, φωτογραφία δεν μεταφέρονται).'));
  if (f.used) facts.push(fact('condition', 'Κατάσταση', 'μεταχειρισμένο', 'inferred', 'τίτλος', ''));
  if (br.compat.length) facts.push(fact('compat', 'Συμβατό με', br.compat.join(', '), 'inferred', 'τίτλος («ΓΙΑ …»)', 'Μάρκα που αναφέρεται για συμβατότητα — όχι η μάρκα του προϊόντος.'));
  // ---- categories, attributes, variations
  let cats = Array.isArray(p.catNames) && p.catNames.length ? p.catNames : [];
  if (!cats.length && site) { try { const idx = require('./catalog').categoryIndex(site); cats = (p.cats || []).map((id) => idx.pathOf(id).join(' › ')).filter(Boolean); } catch (_) { cats = []; } }
  facts.push(fact('cats', 'Κατηγορίες', cats.join(' · '), cats.length ? 'stated' : 'unknown', cats.length ? 'κατηγορίες του καταστήματος' : '', ''));
  if (!cats.length) unknown.push('κατηγορία');
  const attrs = (p.attrs || []).map((a) => ({ name: a.name, terms: (a.terms || []).slice(0, 20), variation: !!a.variation }));
  let variations = [];
  if (site && p.type === 'variable' && opt.variations !== false) {
    try { variations = require('./catalog').load(site).products.filter((x) => x.type === 'variation' && String(x.parent) === String(p.id)).slice(0, 60).map((v) => ({ id: v.id, name: v.name, sku: v.sku || '', ean: v.ean || '', price: v.price || 0, attrs: v.attrs || v.options || null })); } catch (_) { variations = []; }
  }
  // ---- the explanation, in words, from the facts above only
  const say = [];
  if (br.canon && br.status !== 'conflict') say.push(`Αναγνώρισα το προϊόν ως ${br.canon}: ${br.how.join(' ')}${br.status === 'confirmed' ? ' Δεν το συγχέω με άλλη μάρκα: καμία άλλη γνωστή μάρκα στον τίτλο (εκτός από συμβατότητα).' : ''}`);
  else if (br.status === 'conflict') say.push('Δεν αποφασίζω τη μάρκα: ' + br.how.join(' '));
  else say.push('Δεν ξέρω τη μάρκα: ' + br.how.join(' '));
  if (model) say.push(`Μοντέλο (από τον τίτλο): ${model}${cb ? ` · βασικός κωδικός ${cb.base}${cb.vtail ? ', παραλλαγή -' + cb.vtail : ''}` : ''}.`);
  if (kind) say.push(`Είδος: ${kind}${cats.length ? ' · κατηγορία: ' + cats[0] : ''}.`);
  if (unknown.length) say.push('Δεν ξέρω: ' + unknown.join(', ') + '.');
  // (the brand conflict is already the first sentence: not said twice)
  const restC = conflicts.filter((c) => c.field !== 'brand');
  if (restC.length) say.push('Αντιφάσεις: ' + restC.map((c) => c.text).join(' '));
  return {
    site: site || '', id: p.id, type: p.type || 'simple', title, normalized: norm, url: p.url || p.permalink || '',
    brand: br, facts, conflicts, unknown, attrs, variations, images: (p.images || []).length, rules, explain: say,
    counts: { confirmed: facts.filter((x) => x.status === 'confirmed').length, stated: facts.filter((x) => x.status === 'stated').length, inferred: facts.filter((x) => x.status === 'inferred').length, conflict: facts.filter((x) => x.status === 'conflict').length, unknown: facts.filter((x) => x.status === 'unknown').length },
  };
}

const VERDICT = { exact: 'Ίδιο προϊόν (αποδεδειγμένα)', family: 'Ίδιο μοντέλο, άλλη παραλλαγή', model: 'Ίδιο μοντέλο — η παραλλαγή δεν επιβεβαιώθηκε', similar: 'Πιθανώς σχετικό — ανεπαρκής απόδειξη', conflicting: 'Αντιφατικά στοιχεία — θέλει έλεγχο', unknown: 'Δεν υπάρχουν αρκετά στοιχεία', none: 'Διαφορετικό προϊόν' };
/**
 * «Γιατί το αναγνώρισα»: ours (a catalog product), theirs { name, brand, sku, mpn, ean, price, img, url, shop } →
 * { verdict, verdictLabel, dims: [{ id, label, state: agree|differ|unknown|partial, text }], reasons, conflicts }
 */
/**
 * (8/12) A stored offer → the page as the matching reads it. An offer of the internet research keeps what the research
 * read (its page's own code apart from the MPN and from the selected variant's code, the EAN it compared, every variant
 * of the page with its colour / size / code / EAN, where the code comes from, the sentences of its description the
 * matching reads): «Γιατί;» then reads the same page the research read.
 */
function offerAsPage(c) {
  const base = { name: c.name || c.title || '', brand: c.brand || '', sku: c.sku || '', mpn: c.mpn || '', ean: c.ean || '', price: c.price, img: c.img || '', url: c.url };
  if (!c.web || !c.codeFrom) return base;
  // (the variants kept — at most 30 — and every colour the page offered: a page of more variants keeps all its colours)
  const pvs = Array.isArray(c.pageVariants) ? c.pageVariants.map((v) => ({ color: v.colour || '', size: v.size || '', sku: v.sku || '', ean: v.ean || '' })) : [];
  const seen = new Set(pvs.map((v) => U.foldKey(v.color)));
  const variants = pvs.concat((c.colours || []).filter((x) => x && !seen.has(U.foldKey(x))).map((x) => ({ color: x })));
  return Object.assign(base, { sku: c.pageSku || '', ean: c.mEan || '', desc: c.desc || '', variants, codeFrom: c.codeFrom });
}
const SAME_KEYS = ['match', 'model', 'variant', 'package', 'size'];
// '' and 'unknown' both say «not confirmed»: neither side is shown as more certain than it was
const norm = (k, v) => (k !== 'match' && (!v || v === 'unknown') ? 'unknown' : v || '');
const cpKey = (x) => (x ? [x.code, x.kind, x.from, x.where].join('|') : '');
function differ(a, b) {
  return SAME_KEYS.filter((k) => norm(k, a[k]) !== norm(k, b[k])).concat(cpKey(a.codeProof) !== cpKey(b.codeProof) ? ['codeProof'] : []);
}
/** (8/12) Does the stored page still show what the FINAL decision of the research rested on? (never re-asks the AI) */
function evidenceOf(ours, offer, fin, rulesNow) {
  const U2 = U, flat = U2.normSku(ours.sku || ''), pv = offer.pageVariants || [];
  const ean = String(ours.ean || '').replace(/\D/g, '');
  switch (fin.source) {
    case 'ean': { const ok = !!ean && (offer.mEan === ean || offer.selEan === ean || pv.some((v) => v.ean === ean)); return { confirmed: ok, text: ok ? `Το EAN μας ${ean} υπάρχει στη σελίδα${pv.some((v) => v.sel && v.ean === ean) ? ' (στην παραλλαγή ' + [pv.find((v) => v.sel && v.ean === ean).colour, pv.find((v) => v.sel && v.ean === ean).size].filter(Boolean).join(' ') + ')' : pv.filter((v) => v.cand && v.ean === ean).length > 1 ? ` (σε ${pv.filter((v) => v.cand && v.ean === ean).length} παραλλαγές τους — καμία δεν επιλέχθηκε)` : ''}.` : 'Το EAN της απόφασης δεν φαίνεται πια στα στοιχεία της σελίδας.' }; }
    case 'variant-sku': { const vs = pv.filter((x) => (x.sel || x.cand) && U2.normSku(x.sku) === flat), v = vs[0]; return { confirmed: !!v, text: vs.length > 1 ? `Ο κωδικός μας ${ours.sku} είναι σε ${vs.length} παραλλαγές τους (${vs.map((x) => [x.colour, x.size].filter(Boolean).join(' ')).join(' · ')}) — καμία δεν επιλέχθηκε.` : v ? `Ο κωδικός μας ${ours.sku} είναι ο κωδικός της παραλλαγής τους ${[v.colour, v.size].filter(Boolean).join(' ')} (όχι ο κωδικός της σελίδας ${offer.pageSku || '—'}).` : 'Ο κωδικός παραλλαγής της απόφασης δεν φαίνεται πια στη σελίδα.' }; }
    // (whole codes only — the code field, the variants, a whole word of the title — as the research's own test: never a part of a longer code)
    case 'code': { const ok = !!flat && require('./codefind').sameCodeOf(ours, { name: offer.name || '', sku: offer.pageSku || offer.sku || '', code: offer.selSku || '', mpn: offer.mpn || '', variants: pv }); return { confirmed: !!ok, text: ok ? `Ο κωδικός μας ${ours.sku} γράφεται στη σελίδα.` : 'Ο κωδικός της απόφασης δεν φαίνεται πια στη σελίδα.' }; }
    case 'market': { const ok = rulesNow; return { confirmed: ok, text: ok ? 'Οι κανόνες ταυτότητας δίνουν σήμερα την ίδια απάντηση με τότε.' : 'Οι κανόνες ταυτότητας δίνουν σήμερα άλλη απάντηση από τότε.' }; }
    case 'ai': return { confirmed: false, text: 'Την τελική απόφαση την άλλαξε το AI (πιο προσεκτικά)· δεν ξαναρωτιέται εδώ.' };
    case 'conflict': return { confirmed: false, text: 'Αντίφαση: ' + (fin.why || 'ο ίδιος κωδικός / EAN με άλλη παραλλαγή') + ' — δεν κρατήθηκε ως «ίδιο».' };
    default: return { confirmed: false, text: 'Η τελική απόφαση ήρθε από έλεγχο της έρευνας (' + (fin.sourceLabel || fin.source || '—') + ').' };
  }
}
/**
 * (8/12) «Γιατί;» for a stored offer. The HEADLINE is the decision of the research (finalDecision: EAN, variant code,
 * same code, variant of the page, colours, version, AI, conflicts) — what the offer actually is. Today's rules, run on
 * what the research kept of the page, come next to it (`rules`, the dimensions): «the same decision as the research»
 * only when they equal the FINAL decision; rawMatch (market.score then) says whether a later step changed it, and the
 * evidence of the step that decided is checked again on the stored page.
 */
function explainOffer(ours, offer) {
  const e = explainMatch(ours, offerAsPage(offer));
  const fin = offer && offer.finalDecision, raw = offer && offer.rawMatch;
  if (!fin) return Object.assign(e, { research: null });
  const now = { match: e.match, model: e.model, variant: e.variant, package: e.package, size: e.size, codeProof: e.codeProof };
  const differs = differ(now, fin);
  const rulesNow = raw ? !differ(now, raw).length : false;
  const engineVsFinal = raw ? differ(raw, fin) : [];
  const finalBy = Object.assign({ source: fin.source || '', label: fin.sourceLabel || '' }, evidenceOf(ours, offer, fin, rulesNow));
  const rules = { verdict: e.verdict, verdictLabel: e.verdictLabel, match: e.match, model: e.model, variant: e.variant, package: e.package, size: e.size, codeProof: e.codeProof, reasons: e.reasons, conflicts: e.conflicts };
  let verdict = fin.conflict ? 'conflicting' : fin.match || 'none';
  if (verdict === 'similar' && fin.model === 'same' && (!fin.variant || fin.variant === 'unknown')) verdict = 'model';
  const ST = { exact: 'agree', family: 'partial', model: 'partial', similar: 'partial', conflicting: 'differ', none: 'differ' };
  const head = `${fin.sourceLabel || fin.source || 'έρευνα'}: ${fin.why || VERDICT[verdict]}`;
  return Object.assign(e, {
    verdict, verdictLabel: VERDICT[verdict], match: fin.match, model: fin.model || '', variant: fin.variant || '', package: fin.package || '', size: fin.size || '', codeProof: fin.codeProof || null,
    dims: [{ id: 'research', label: 'Απόφαση της έρευνας', state: ST[verdict] || 'unknown', text: head + (finalBy.text ? ' — ' + finalBy.text : '') }].concat(e.dims),
    reasons: [fin.why].filter(Boolean).concat(differs.length ? [`Οι κανόνες ταυτότητας σήμερα: ${e.verdictLabel}${e.reasons[0] ? ' (' + e.reasons[0] + ')' : ''}`] : []),
    conflicts: (fin.conflict && fin.why ? [fin.why] : []).concat(e.conflicts.filter((x) => x !== fin.why)),
    rules, research: { raw: raw || null, final: fin }, sameAsResearch: !differs.length, differs, rulesSameAsThen: rulesNow, engineVsFinal, finalBy,
  });
}
function explainMatch(ours, theirs) {
  const m = M(), X = m._id, b = B();
  const our = { name: ours.name || '', brand: ours.brand || '', sku: ours.sku || '', mpn: U.junkSku(ours.mpn) ? '' : ours.mpn || '', ean: ours.ean || '', price: Number(ours.price) || 0, images: ours.images || (ours.img ? [ours.img] : []), attrs: ours.attrs };
  // (7/12) the same reading of their page as the research: description, variants, where the code comes from
  const c = m.candOf({ name: theirs.name || '', sku: theirs.sku || '', brand: theirs.brand || '', price: Number(theirs.price) || 0, ean: theirs.ean || '', mpn: theirs.mpn || '', img: theirs.img || '', desc: theirs.desc || '', variants: theirs.variants, codeFrom: theirs.codeFrom || '' });
  const f = m.features(our), cf = m.candFeatures(c);
  const r = m.compare(f, c, cf);
  const dims = [];
  let reasonsCode = '';
  const dim = (id, label, state, text) => dims.push({ id, label, state, text });
  // brand
  const ob = our.brand, tb = theirs.brand || '';
  const house = (v) => v && b.HOUSE.test(b.sq(v));
  if (!ob || house(ob)) dim('brand', 'Μάρκα', 'unknown', 'Το δικό μας προϊόν δεν έχει μάρκα στο πεδίο.');
  else if (!tb) dim('brand', 'Μάρκα', f.bt.every((x) => cf.set.has(x)) ? 'partial' : 'unknown', f.bt.every((x) => cf.set.has(x)) ? `Το άλλο κατάστημα δεν δηλώνει μάρκα· ο τίτλος του γράφει ${ob}.` : 'Το άλλο κατάστημα δεν δηλώνει μάρκα και ο τίτλος του δεν τη γράφει.');
  else if (b.coreKey(ob) === b.coreKey(tb) || b.same(ob, tb, { maker: true }) || X.sameBrand(ob, tb)) dim('brand', 'Μάρκα', 'agree', b.coreKey(ob) === b.coreKey(tb) ? `Ίδια μάρκα (${ob}).` : `${ob} = ${tb} (μητρώο μαρκών / ίδια μάρκα άλλη γραφή).`);
  else dim('brand', 'Μάρκα', 'differ', `Άλλη μάρκα: εμείς ${ob}, εκείνοι ${tb}.`);
  // model words
  const hit = f.keys.filter((k) => cf.set.has(k)), miss = f.keys.filter((k) => !cf.set.has(k));
  dim('model', 'Μοντέλο', !f.keys.length ? 'unknown' : !miss.length ? 'agree' : hit.length ? 'partial' : 'differ', !f.keys.length ? 'Ο τίτλος μας δεν έχει λέξεις μοντέλου.' : `Κοινές λέξεις μοντέλου: ${hit.join(' ') || '—'}${miss.length ? ' · λείπουν από εκείνους: ' + miss.join(' ') : ''}.`);
  // codes
  if (f.sku && cf.sku && f.sku === cf.sku) dim('code', 'Κωδικός (SKU / MPN)', 'agree', `Ίδιος ολόκληρος κωδικός (${our.sku}).`);
  else if (f.code && (cf.code || cf.mpn)) {
    const tc = m.codeSame(f.code, cf.code) ? cf.code : m.codeSame(f.code, cf.mpn) ? cf.mpn : null;
    if (tc && f.code.vtail && tc.vtail && f.code.vtail !== tc.vtail && !((f.code.vtail + '-').startsWith(tc.vtail + '-') || (tc.vtail + '-').startsWith(f.code.vtail + '-'))) dim('code', 'Κωδικός (SKU / MPN)', 'differ', `Ίδιο μοντέλο (${f.code.base}), άλλη παραλλαγή: εμείς -${f.code.vtail}, εκείνοι -${tc.vtail}.`);
    else if (tc) dim('code', 'Κωδικός (SKU / MPN)', 'partial', `Ίδιος βασικός κωδικός μοντέλου (${f.code.base})${cf.mpn && tc === cf.mpn ? ' — από το MPN τους' : ''}: αποδεικνύει το μοντέλο, όχι την παραλλαγή.`);
    else if (cf.code && m.codeClash(f.code, cf.code)) dim('code', 'Κωδικός (SKU / MPN)', 'differ', `Άλλος κωδικός ίδιας μορφής: εμείς ${f.code.base}, εκείνοι ${cf.code.base}.`);
    else dim('code', 'Κωδικός (SKU / MPN)', 'unknown', 'Οι κωδικοί δεν συγκρίνονται (άλλο σύστημα κωδικών ανά κατάστημα).');
  } else dim('code', 'Κωδικός (SKU / MPN)', 'unknown', !our.sku ? 'Δεν έχουμε κωδικό.' : 'Εκείνοι δεν δείχνουν κωδικό.');
  // EAN
  if (f.gtin && cf.gtin) dim('ean', 'EAN', f.gtin === cf.gtin ? (r.conflict === 'ean-brand' ? 'partial' : 'agree') : 'differ', f.gtin === cf.gtin ? (r.conflict === 'ean-brand' ? `Ίδιο EAN (${f.gtin}), αλλά με άλλη μάρκα: ισχυρή ένδειξη, όχι απόδειξη εδώ.` : `Ίδιο έγκυρο EAN (${f.gtin}).`) : `Άλλο EAN: εμείς ${f.gtin}, εκείνοι ${cf.gtin}.`);
  else dim('ean', 'EAN', 'unknown', !f.gtin ? (our.ean ? 'Το δικό μας EAN δεν είναι έγκυρο.' : 'Δεν έχουμε EAN.') : 'Εκείνοι δεν δείχνουν EAN.');
  // type
  if (f.groups.size && cf.groups.size) { const same = [...f.groups].some((g) => cf.groups.has(g)); dim('type', 'Είδος', same ? 'agree' : 'differ', same ? 'Ίδιο είδος προϊόντος.' : 'Άλλο είδος προϊόντος (π.χ. παντελόνι ⇄ πουκάμισο).'); }
  else dim('type', 'Είδος', 'unknown', 'Το είδος δεν φαίνεται και στους δύο τίτλους.');
  // colour (the model's own colour words left out: BLACK EAGLE)
  const [fc, cc] = X.variantColours(f, cf);
  if (fc.size && cc.size) { const same = [...fc].some((x) => cc.has(x)) && ![...fc].some((x) => !cc.has(x)); dim('colour', 'Χρώμα', same ? 'agree' : 'differ', same ? `Ίδιο χρώμα (${[...fc].join(', ')}).` : `Άλλο χρώμα: εμείς ${[...fc].join(', ')}, εκείνοι ${[...cc].join(', ')}.`); }
  else dim('colour', 'Χρώμα', 'unknown', fc.size ? `Εμείς ${[...fc].join(', ')} · εκείνοι δεν γράφουν χρώμα.` : 'Ο τίτλος μας δεν γράφει χρώμα.');
  // size
  const sz = (x) => (x.seq || []).filter((t, i) => X.SIZES.has(t) && !['ONE', 'SIZE', 'ONESIZE'].includes(t) && !(t === 'S' && /^(MEN|WOMEN|KID)$/.test((x.seq || [])[i - 1] || '')));
  const sa = sz(f), sb = sz(cf);
  dim('size', 'Μέγεθος', sa.length && sb.length ? (sa.some((x) => sb.includes(x)) ? 'agree' : 'differ') : 'unknown', sa.length && sb.length ? `Εμείς ${sa.join(' ')}, εκείνοι ${sb.join(' ')}.` : 'Μέγεθος όχι και στους δύο τίτλους (συνήθως είναι παραλλαγή).');
  // quantity / set
  const pa = (our.name.toUpperCase().match(PIECES) || [])[1], pb = (String(theirs.name || '').toUpperCase().match(PIECES) || [])[1];
  if (f.bundle !== cf.bundle) dim('qty', 'Ποσότητα / σετ', 'differ', cf.bundle ? 'Εκείνοι πουλάνε σετ / πακέτο.' : 'Εμείς πουλάμε σετ / πακέτο.');
  else if (pa && pb) dim('qty', 'Ποσότητα / σετ', pa === pb ? 'agree' : 'differ', pa === pb ? `Ίδια ποσότητα (${pa} τεμ.).` : `Άλλη ποσότητα: εμείς ${pa}, εκείνοι ${pb} τεμ.`);
  else dim('qty', 'Ποσότητα / σετ', 'unknown', 'Καμία ένδειξη ποσότητας.');
  // photo
  dim('photo', 'Φωτογραφία', f.img && cf.img && f.img === cf.img ? 'agree' : 'unknown', f.img && cf.img && f.img === cf.img ? 'Ίδιο αρχείο φωτογραφίας.' : 'Η φωτογραφία δεν συγκρίθηκε εδώ (μόνο ένδειξη, ποτέ απόδειξη).');
  // (7/12) the variant and what comes in the box, as the matching itself judged them (one logic, said in words)
  const VS = { same: 'agree', different: 'differ', unknown: 'unknown' };
  dim('variant', 'Παραλλαγή', VS[r.variant] || 'unknown', r.variant === 'same' ? 'Ίδια παραλλαγή (χρώμα / έκδοση).' : r.variant === 'different' ? 'Άλλη παραλλαγή του ίδιου μοντέλου' + (r.why ? ': ' + r.why : '.') : r.model === 'same' ? 'Το μοντέλο είναι ίδιο· η παραλλαγή δεν επιβεβαιώθηκε' + (r.why ? ' (' + r.why + ')' : '.') : 'Η παραλλαγή δεν κρίνεται (δεν αποδείχθηκε ίδιο μοντέλο).');
  const PK = { same: ['agree', 'Ίδιο περιεχόμενο (το γράφουν και οι δύο τίτλοι).'], standard: ['agree', 'Η θήκη μας είναι το κανονικό περιεχόμενο: η περιγραφή τους γράφει ότι περιλαμβάνεται.'], extra: ['differ', 'Εκείνοι πουλάνε και κάτι επιπλέον (π.χ. πρόσθετη θήκη): άλλο πακέτο.'], different: ['differ', 'Άλλο περιεχόμενο (σετ / πακέτο, ή «δεν περιλαμβάνεται»).'], unknown: ['unknown', 'Δεν φαίνεται τι περιλαμβάνεται και στις δύο πλευρές.'] };
  const pk = PK[r.package] || PK.unknown;
  dim('package', 'Περιεχόμενο / θήκη', pk[0], pk[1]);
  if (r.codeProof) reasonsCode = `Κωδικός ${r.codeProof.code}: ${r.codeProof.kind === 'maker-model' ? 'κωδικός μοντέλου του κατασκευαστή (όχι παραλλαγής)' : r.codeProof.kind === 'model-base' ? 'βασικός κωδικός μοντέλου' : r.codeProof.kind === 'maker' ? 'κωδικός του κατασκευαστή' : 'κωδικός πηγής' + (r.codeProof.from ? ' (' + r.codeProof.from.replace(/^shop:/, '') + ')' : '')}${r.codeProof.where === 'περιγραφή' ? ', βρέθηκε στην περιγραφή' : ''}.`;
  // the verdict, from the one logic of the program
  const conflicts = [];
  if (r.conflict) conflicts.push(r.why);
  for (const d of dims) if (d.state === 'differ' && ['ean', 'code', 'brand'].includes(d.id) && r.match === 'exact') conflicts.push(d.text);
  let verdict = r.conflict ? 'conflicting' : r.match;
  // (7/12) «αναγνώρισα το μοντέλο, αλλά δεν έχω επιβεβαιώσει την παραλλαγή»
  if (verdict === 'similar' && r.model === 'same' && r.variant === 'unknown') verdict = 'model';
  if (verdict === 'none' && !dims.some((d) => d.state === 'differ') && !dims.some((d) => d.state === 'agree')) verdict = 'unknown';
  const reasons = [];
  if (r.why) reasons.push(r.why);
  for (const e of r.ev || []) if (!reasons.includes(e)) reasons.push(e);
  if (reasonsCode) reasons.push(reasonsCode);
  if (verdict === 'none' && !r.why) { const d = dims.find((x) => x.state === 'differ'); reasons.push(d ? 'Δεν είναι ίδιο προϊόν: ' + d.text : 'Δεν είναι ίδιο προϊόν: δεν ταιριάζουν οι λέξεις μοντέλου.'); }
  return { verdict, verdictLabel: VERDICT[verdict], match: r.match, score: r.score, how: r.how || '', model: r.model, variant: r.variant, package: r.package, size: r.size || '', codeProof: r.codeProof || null, dims, reasons, conflicts, matchVersion: m.MATCH_VERSION };
}

module.exports = { offerAsPage, explainOffer, identityOf, explainMatch, brandOf, STATUS, VERDICT, MATERIAL };
