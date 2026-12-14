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
// a finish of the surface / the lens (MATTE BLACK, STONEWASHED, DLC): what it looks like, never a line or a model
const FINISH = /^(MATTE|MATT|SATIN|GLOSS|GLOSSY|POLISHED|STONEWASH(ED)?|BLACKWASH(ED)?|CERAKOTE|DLC|PVD|ANODIZED|NITRIDE|PARKERIZED|BRUSHED|POLARIZED|IRIDIUM|MIRROR(ED)?)$/;
const MATERIAL = /^(KYDEX|CORDURA|KEVLAR|GORETEX|GORE|TEX|NYLON|RIPSTOP|NEOPRENE|POLYMER|POLYESTER|COTTON|LEATHER|CANVAS|DYNEEMA|TITANIUM|ALUMINIUM|ALUMINUM|G10|FRN|SOFTSHELL|FLEECE|ΔΕΡΜΑ|ΔΕΡΜΑΤΙΝ\w*|ΒΑΜΒΑΚ\w*|ΠΟΛΥΕΣΤΕΡ|ΝΑΪΛΟΝ|ΝΑΙΛΟΝ|ΑΛΟΥΜΙΝ\w*|ΑΤΣΑΛ\w*|ΑΝΟΞΕΙΔΩΤ\w*)$/;
const PIECES = /(\d+)\s*(ΤΕΜ|ΤΜΧ|PCS|PC|ΤΕΜΑΧΙΑ|PIECES|ΤΕΜΑΧΙΟ)\b/i;

function fact(field, label, value, status, source, how) { return { field, label, value: value == null ? '' : value, status, statusLabel: STATUS[status], source: source || '', how: how || '' }; }

/** The brand of a product: field, title, registry — agreed, contradicted or unknown. → { canon, status, how[], conflict, … } */
function brandOf(p) {
  const b = B();
  // (8/12) a brand the catalog read from the TITLE (the field was empty: brandSource 'title') is not a field: it is a
  // reading of the title, said as such — and after «ΓΙΑ» it is what the product fits (ΘΗΚΗ ΓΙΑ GLOCK is not a GLOCK)
  const fromTitle = p.brandSource === 'title' ? String(p.brand || '').trim() : '';
  const field = fromTitle ? '' : String(p.brand || '').trim();
  const title = String(p.name || '');
  const out = { field, canon: '', status: 'unknown', how: [], registry: null, inTitle: false, others: [], compat: [], fromTitle };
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
  if (fromTitle && !out.others.some((x) => b.same(x, fromTitle)) && !out.compat.some((x) => b.same(x, fromTitle))) {
    const k = U.foldKey(fromTitle).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(' (ΓIA|ΓΙΑ|FOR|GIA|ΣΥΜΒΑΤ\\S*|COMPATIBLE WITH) (\\S+ ){0,3}' + k + ' ').test(up)) out.compat.push(U.collapse(fromTitle).toUpperCase());
    else out.others.push(U.collapse(fromTitle).toUpperCase());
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
    if (out.others.length === 1) { out.status = 'inferred'; out.canon = out.others[0]; out.how.push(`Κενό πεδίο μάρκας· ο τίτλος γράφει ${out.others[0]} (${b.resolve(out.others[0]) ? 'γνωστή μάρκα του μητρώου' : 'μάρκα που έχουν στο πεδίο άλλα προϊόντα'}) — υπόθεση μέχρι να το επιβεβαιώσεις.`); }
    else if (out.others.length > 1) { out.status = 'conflict'; out.how.push(`Κενό πεδίο μάρκας και ο τίτλος γράφει δύο μάρκες (${out.others.join(', ')}): δεν διαλέγω μόνος μου.`); }
    else if (fromTitle && out.compat.length) out.how.push(`Κενό πεδίο μάρκας. Ο τίτλος γράφει ${out.compat.join(', ')} μετά από «ΓΙΑ»: είναι αυτό που εξυπηρετεί (συμβατότητα), όχι η μάρκα του — άγνωστη.`);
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
  facts.push(fact('brand', 'Μάρκα', br.canon || br.field || '', br.status, br.field ? 'πεδίο μάρκας' + (br.inTitle ? ' + τίτλος' : '') + (br.registry ? ' + μητρώο' : '') : br.canon ? (br.fromTitle && !B().resolve(br.canon) ? 'τίτλος' : 'τίτλος + μητρώο') : '', br.how.join(' ')));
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
  // (8/12: «Κατασκευαστής» is the maker's NAME — PENTAGON — never its part number)
  const mpnAttr = (p.attrs || []).find((a) => /mpn|part ?number|κωδικ\S* κατασκευαστ|κωδ\.? ?κατασκ/i.test(a.name || '') && !(a.terms || []).every((t) => p.brand && U.foldKey(t) === U.foldKey(p.brand)));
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
  // (8/12: a size is a word of its own — the M of «S&W M&P», the S of «S&W» are not sizes)
  const ts = (f.seq || []).filter((t) => X.SIZES.has(t) && !['ONE', 'SIZE', 'ONESIZE'].includes(t) && new RegExp('(^|[\\s,(/])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[\\s,)/])').test(U.foldKey(U.decodeEntities(String(p.name || '')))));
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


// =====================================================================================================================
// (8/12) ΚΑΤΑΝΟΗΣΗ ΠΡΟΪΟΝΤΟΣ — understand(p, site): ΕΝΑ προφίλ ανά προϊόν, πάνω στην ταυτότητα (identityOf) και όχι
// δίπλα της. Διαβάζει τίτλο, πεδία, ιδιότητες, κατηγορίες, περιγραφή (γραμμές «Κλειδί: τιμή»), ονόματα φωτογραφιών,
// το ίδιο προϊόν στο άλλο site, και ΤΟΝ ΙΔΙΟ ΤΟΝ ΚΑΤΑΛΟΓΟ (lexicon): μια λέξη που γράφεται σε προϊόντα πολλών μαρκών
// και πολλών ειδών (CORDURA, MOLLE, WATERPROOF) είναι χαρακτηριστικό / υλικό / τεχνολογία — ποτέ μάρκα ή μοντέλο — χωρίς
// λίστα περιπτώσεων· μια λέξη που ακολουθείται από διαφορετικά μοντέλα της ίδιας μάρκας είναι σειρά της (RUSH 12/24/72).
// Κάθε πεδίο έχει τιμή, κατάσταση (Επιβεβαιωμένο / Δηλωμένο / Υπόθεση / Αντίφαση / Άγνωστο), πηγή και «Γιατί;».
// Συμπληρώνεται ΜΟΝΟ ό,τι τεκμηριώνεται· το AI (αν ζητηθεί) μόνο προσθέτει υπόθεση με απόσπασμα του κειμένου.
// Τίποτα δεν αλλάζει εδώ: οι αλλαγές πάνε από τις Διορθώσεις (έγκριση ανθρώπου).
// =====================================================================================================================
const UFIELDS = [
  ['kind', 'Είδος'], ['brand', 'Μάρκα'], ['maker', 'Κατασκευαστής'], ['line', 'Σειρά'], ['model', 'Μοντέλο'], ['version', 'Έκδοση / γενιά'],
  ['codes', 'Κωδικοί μοντέλου / παραλλαγής'], ['colour', 'Χρώμα'], ['size', 'Μέγεθος'], ['gender', 'Φύλο / ηλικία'], ['material', 'Υλικό'],
  ['features', 'Χαρακτηριστικά / τεχνολογίες'], ['specs', 'Τεχνικά χαρακτηριστικά'], ['pack', 'Ποσότητα / συσκευασία'], ['use', 'Χρήση / λειτουργία'],
  ['compat', 'Συμβατότητα'], ['condition', 'Κατάσταση'],
];
const ULABEL = Object.fromEntries(UFIELDS);
const LEVEL = { good: 'Κατανοητό', partial: 'Μερικώς κατανοητό', poor: 'Δεν κατανοήθηκε' };
// the keys a description writes («Υλικό: Cordura 500D») → one meaning, whatever the wording (Greek / English)
const SPEC_KEYS = [
  ['material', 'Υλικό', /^(υλικ|συνθεσ|υφασμα|material|fabric|composition)/],
  ['weight', 'Βάρος', /^(βαρος|weight)/],
  ['dimensions', 'Διαστάσεις', /^(διαστασ|μηκος|πλατος|υψος|διαμετρ|παχος|dimension|length|width|height)/],
  ['capacity', 'Χωρητικότητα', /^(χωρητικ|ογκος|capacity|volume)/],
  ['colour', 'Χρώμα', /^(χρωμα|colou?r)/],
  ['use', 'Χρήση', /^(χρηση|εφαρμογ|usage|application|use)\b/],
  ['compat', 'Συμβατότητα', /^(συμβατ|ταιριαζ|compatib|fits)/],
  ['pack', 'Συσκευασία', /^(περιεχομεν|συσκευασ|περιλαμβαν|τεμαχι|ποσοτητ|includes|package|contents|quantity)/],
  ['origin', 'Χώρα κατασκευής', /^(χωρα|προελευσ|made in|origin|country)/],
  ['maker', 'Κατασκευαστής', /^(κατασκευαστ|manufacturer)/],
  ['brandk', 'Μάρκα', /^(μαρκα|brand)\b/],
  ['model', 'Μοντέλο', /^(μοντελο|model)\b/],
  ['code', 'Κωδικός', /^(κωδικ|code|sku|mpn|part)/],
  ['gender', 'Φύλο', /^(φυλο|gender)/],
  ['size', 'Μέγεθος', /^(μεγεθ|νουμερ|size)/],
  ['condition', 'Κατάσταση', /^(κατασταση|condition)/],
];
const NOTE = /^(σας |παρακαλ|σημειωσ|σημαντικ|προσοχ|note|warning|attention|disclaimer|τηλ|email|e-mail)/;
const HEADING = /^(τεχνικα|χαρακτηριστικ|προδιαγραφ|specifications?|features?|details|λεπτομερει)/;
// units written in a title: what they measure (a number with its unit is a fact of the product, never a model word)
const UNITS = [
  [/^(\d+(?:[.,]\d+)?)(MM)$/, 'Διάσταση / διαμέτρημα'], [/^(\d+(?:[.,]\d+)?)(CM|ΕΚ)$/, 'Διάσταση'], [/^(\d+(?:[.,]\d+)?)(ML|LT|L|ΛΙΤ|ΛΙΤΡΑ)$/, 'Χωρητικότητα'],
  [/^(\d+(?:[.,]\d+)?)(KG|GR|G|ΓΡ|ΚΙΛ)$/, 'Βάρος'], [/^(\d+(?:[.,]\d+)?)(FPS|J|JOULE)$/, 'Ισχύς / ταχύτητα'], [/^(\d+(?:[.,]\d+)?)(MAH)$/, 'Μπαταρία'],
  [/^(\d+(?:[.,]\d+)?)(LM|LUMENS?)$/, 'Φωτεινότητα'], [/^(\d+(?:[.,]\d+)?(?:-\d+(?:[.,]\d+)?)?X\d{2})$/, 'Μεγέθυνση × φακός'], [/^(\d{1,2}\/\d{2}(?:\/\d{2})?)$/, 'Διαμέτρημα (κάλυκας)'],
  [/^(\.\d{2,3}(?:LR|WIN|MAG|ACP|SW)?|\d{1,2}X\d{2}|\d\.\d{1,2}X\d{2})$/, 'Διαμέτρημα'], [/^(\d+)(GR|G|ΓΡ)\/M2?$/, 'Βάρος υφάσματος'],
];
// (capitals without accents, NOT folded: a Greek word stays Greek — foldKey writes ΜΑΧΑΙΡΙ as MAXAIPI; a word typed
//  half in the wrong alphabet is put right, as the title checks do)
const LW = (s) => U.greekUpper(U.decodeEntities(String(s || '')).replace(/[™®©]/g, '')).split(/[^A-Z0-9Α-Ω.&/-]+/).map((w) => (/[Α-Ω]/.test(w) && /[A-Z]/.test(w) && U.fixMixedScript ? U.fixMixedScript(w).text : w)).map((w) => w.replace(/^[.&/-]+|[.&/-]+$/g, '')).filter(Boolean);
const STOPW = new Set(['FOR', 'WITH', 'AND', 'THE', 'OF', 'TO', 'IN', 'ON', 'BY', 'AT', 'FROM', 'NEW', 'MOD', 'MODEL', 'MODELL', 'MODELO']);
// (9/12) how a gun works — gas, air, recoil: what it HAS, never its model (GAMO C-15 is the model, not «CO2 C-15»)
const OPERATION = /^(CO2|PCP|BLOWBACK|BLOW-BACK|NBB|GBB|GBBR|AEG|HPA)$/;
const keyOf = (s) => U.stripTonos(String(s || '')).toLowerCase().trim();

/** A description (HTML) → its lines of plain text (table cells «Κλειδί: τιμή», list items, « · » parts). */
function plainLines(html) {
  let s = String(html || '');
  if (!s) return [];
  s = s.replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ': ').replace(/<(br|\/p|\/li|\/tr|\/h\d|\/div|\/dd|\/dt|\/ul)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return U.decodeEntities(s).split(/\n|\s[·•|]\s|\s•|•\s/).map((x) => U.collapse(x)).filter(Boolean);
}
/** What the product's attributes and description state, key by key → { specs: [{ key, label, value, source }], lines } */
function specsOf(p) {
  const out = [], seen = new Set();
  const add = (key, label, value, source) => {
    const v = U.collapse(String(value || '')).replace(/[.;,]+$/, '').slice(0, 120);
    if (!v || v.length < 1) return;
    const k = key + '|' + U.foldKey(label) + '|' + U.foldKey(v);
    if (seen.has(k)) return; seen.add(k); out.push({ key, label, value: v, source });
  };
  // (the key as the shop wrote it is kept for the eye — «Μήκος λεπίδας» — its meaning for the program)
  const meaning = (name) => { const n = keyOf(name); const hit = SPEC_KEYS.find(([, , re]) => re.test(n)); const as = U.collapse(name).replace(/^./, (c) => c.toUpperCase()); return hit ? [hit[0], as] : ['spec', as]; };
  for (const a of p.attrs || []) {
    if (a.variation) continue; // (the colours / sizes of the variants are their own field)
    const [k, l] = meaning(a.name);
    add(k, l, (a.terms || []).slice(0, 6).join(', '), 'ιδιότητα «' + a.name + '»');
  }
  let lines = [];
  try { lines = plainLines(String(p.short || '') + '\n' + String(p.desc || '').slice(0, 30000)); } catch (_) { lines = []; }
  // (9/12) «Συνολικό μήκος 177 mm», «Βάρος 720 γρ», «Ταχύτητα 131 m/s»: a measure written without «:» — only a short
  //  key of words followed by a number WITH its unit; and the items of a «Χαρακτηριστικά:» list (no number, short)
  const UNIT_AFTER = /^([A-Za-zΑ-Ωα-ωΆ-Ώά-ώϊϋΐΰ][A-Za-zΑ-Ωα-ωΆ-Ώά-ώϊϋΐΰ ./-]{1,28}?)\s+(\d+(?:[.,]\d+)?\s?(?:mm|cm|m\/s|fps|m|γρ\.?|γραμμ\S*|gr|g|kg|κιλ\S*|ml|lt|l|λίτρ\S*|mah|lm|lumens?|joule|j|ίντσ\S*|inch(?:es)?|bb|ΒΒ)(?:\b|\s|$).{0,60})$/i;
  const features = [];
  let inFeat = false;
  for (const ln of lines.slice(0, 300)) {
    if (/^(χαρακτηριστικα|βασικα χαρακτηριστικα|features|key features)\s*:?$/.test(keyOf(ln))) { inFeat = true; continue; }
    if (inFeat) {
      if (ln.length > 90) inFeat = false;
      else if (!/\d/.test(ln) && !ln.includes(':') && ln.split(/\s+/).length <= 7 && features.length < 8) features.push(ln.replace(/[.;,]+$/, ''));
    }
    const um = !ln.includes(':') && UNIT_AFTER.exec(ln);
    if (um && !NOTE.test(keyOf(um[1])) && um[1].trim().split(/\s+/).length <= 3) { const [k0, l0] = meaning(um[1]); add(k0, l0, um[2], 'περιγραφή'); if (out.length >= 40) break; continue; }
    let m = /^([^:]{2,40}):\s*(.{1,160})$/.exec(ln);
    // («Τεχνικά χαρακτηριστικά: Κάλυκας: 12/70/22» — the heading is not a key)
    while (m && HEADING.test(keyOf(m[1]))) m = /^([^:]{2,40}):\s*(.{1,160})$/.exec(m[2]);
    // (a row of three cells — «Οπτικά χαρακτηριστικά | Μεγέθυνση | x6 – x18»: the first cell is the group, not the key)
    while (m && /^[^:\d]{2,40}:\s*\S/.test(m[2])) m = /^([^:]{2,40}):\s*(.{1,160})$/.exec(m[2]);
    // (the head of a table — «Αντικείμενο | Παράμετρος»: no value in it)
    if (m && /^(ΠΑΡΑΜΕΤΡΟΣ|ΠΑΡΑΜΕΤΡΟΙ|ΤΙΜΗ|ΤΙΜΕΣ|VALUE|VALUES|PARAMETER|ΧΑΡΑΚΤΗΡΙΣΤΙΚΟ|ΠΕΡΙΓΡΑΦΗ|SPECIFICATION|ΠΡΟΔΙΑΓΡΑΦΗ|DESCRIPTION)$/.test(U.greekUpper(m[2]).replace(/[^A-ZΑ-Ω]/g, ''))) continue;
    if (!m || /https?|www\./i.test(m[1]) || m[1].trim().split(/\s+/).length > 4 || /^[\d\s.,]+$/.test(m[1]) || m[2].length > 120 || NOTE.test(keyOf(m[1]))) continue;
    const [k, l] = meaning(m[1]);
    if (k === 'spec' && m[1].trim().split(/\s+/).length > 3) continue;
    add(k, l, m[2], 'περιγραφή');
    if (out.length >= 40) break;
  }
  return { specs: out, lines, features };
}
/** The units in a title → [{ label, value }] */
function titleUnits(ws, used) {
  const out = [];
  for (let i = 0; i < ws.length; i++) {
    let w = ws[i], two = false;
    // «500 ML»: a number followed by its unit
    if (/^\d+(?:[.,]\d+)?$/.test(w) && ws[i + 1] && /^(MM|CM|ML|LT|L|KG|GR|G|FPS|J|MAH|LM|LUMENS?|ΕΚ|ΓΡ|ΛΙΤΡΑ)$/.test(ws[i + 1])) { w = w + ws[i + 1]; two = true; }
    let hit = false;
    for (const [re, label] of UNITS) if (re.test(w)) { out.push({ label, value: w }); if (used) { used.add(ws[i]); if (two) used.add(ws[i + 1]); } hit = true; break; }
    // («4-5 ΑΤΟΜΩΝ», «3 ΘΕΣΕΩΝ», «2 ΤΕΜΑΧΙΑ»: a number said with a Greek word of measure — a quantity, never a model)
    if (!hit && /^\d+(?:-\d+)?$/.test(w) && /^(ΑΤΟΜ\S*|ΘΕΣΕ\S*|ΤΕΜ\S*|ΤΜΧ|ΒΟΛ\S*|ΛΙΤΡ\S*|ΜΕΤΡ\S*|ΩΡ\S*|ΕΠΙΠΕΔ\S*|ΣΕΛΙΔ\S*)$/.test(ws[i + 1] || '')) { out.push({ label: 'Ποσότητα / χωρητικότητα', value: w + ' ' + ws[i + 1] }); if (used) { used.add(ws[i]); used.add(ws[i + 1]); } }
  }
  return out;
}

// ---- the catalog itself, read once per catalog version: what each Latin word of the titles IS ----
let lexMemo = null;
/**
 * Over both sites: for every Latin word of the titles, in how many products it is written, under how many brands and
 * kinds, how often it is the brand field itself, how often it follows «ΓΙΑ»; and per brand, the words followed by
 * different models (its lines). lists (tests): [{ site, products }].
 */
function lexicon(lists) {
  const b = B();
  let v = '';
  if (!lists) {
    const catalog = require('./catalog');
    try { v = catalog.bothVer() + '|' + require('./store').ver(b.KEY); } catch (_) { v = ''; }
    if (lexMemo && v && lexMemo.v === v) return lexMemo.L;
    lists = catalog.SITES.map((site) => ({ site, products: catalog.load(site).products }));
  }
  const m = M(), SZ = m._id.SIZES, colMemo = new Map();
  const isCol = (w) => { if (!colMemo.has(w)) colMemo.set(w, m.coloursOf(w).size > 0); return colMemo.get(w); };
  const tok = new Map(), lines = new Map(), lead2 = new Map();
  for (const { products } of lists) for (const p of products) {
    if (p.type === 'variation') continue;
    const ws = LW(p.name);
    if (/^[Α-Ω]{3,}$/.test(ws[0] || '') && /^[Α-Ω]{3,}$/.test(ws[1] || '')) lead2.set(ws[0] + ' ' + ws[1], (lead2.get(ws[0] + ' ' + ws[1]) || 0) + 1);
    const own = p.brand && p.brandSource !== 'title' ? String(p.brand) : '';
    const bk = own ? b.coreKey(own) : '';
    const bt = new Set(own ? LW(own) : []);
    const kind = ws.find((w) => /^[Α-Ω]{3,}$/.test(w)) || '';
    const lead = ws.findIndex((w) => !/^[Α-Ω]+$/.test(w));
    const seen = new Set();
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i];
      if (seen.has(w) || w.length < 2 || /[Α-Ω]/.test(w) || /^[\d.,/]+$/.test(w)) continue;
      seen.add(w);
      let e = tok.get(w);
      if (!e) { e = { n: 0, brands: new Set(), kinds: new Set(), kindN: new Map(), asBrand: 0, whole: 0, lead: 0, after: 0, preCol: 0 }; tok.set(w, e); }
      if (ws[i + 1] && isCol(ws[i + 1]) && !isCol(w)) e.preCol++;
      e.n++; if (bk && e.brands.size < 50) e.brands.add(bk); if (kind && e.kinds.size < 50) { e.kinds.add(kind); e.kindN.set(kind, (e.kindN.get(kind) || 0) + 1); } if (bt.has(w)) { e.asBrand++; if (bt.size === 1 || b.coreKey(w) === bk) e.whole++; } if (i === lead) e.lead++;
      if (i > 0 && /^(ΓΙΑ|FOR|GIA)$/.test(ws[i - 1])) e.after++;
      if (bk && !bt.has(w) && /^[A-Z]{3,}$/.test(w) && !isCol(w) && !SZ.has(w)) {
        // (the next MODEL word: a code of a variant, a material or a colour says nothing about a line)
        const nx = ws.slice(i + 1).find((x) => !isCol(x) && !SZ.has(x) && !/^[Α-Ω]+$/.test(x));
        if (nx && !/\d{4,}/.test(nx) && !(/\d/.test(nx) && /[A-Z]/.test(nx)) && !MATERIAL.test(nx) && !b.MATERIALS.has(nx)) { const mm = lines.get(bk) || lines.set(bk, new Map()).get(bk); const s = mm.get(w) || mm.set(w, { n: 0, next: new Set() }).get(w); s.n++; if (s.next.size < 30) s.next.add(nx); }
      }
    }
  }
  const L = { tok, lines, lead2, v, isCol };
  if (v) lexMemo = { v, L };
  return L;
}
/** What a Latin word of a title is, from the catalog: colour · size · material · brand · feature (generic) · '' (model) */
function roleOf(L, w) {
  const m = M(), b = B();
  // (BRAUN: a colour in German, and the brand field of the binoculars that write it — the field wins when it is mostly that)
  { const e0 = L.tok.get(w); if (e0 && e0.whole >= 3 && e0.whole >= e0.n * 0.5) return 'brand'; }
  if (L.isCol(w)) return 'colour';
  // (RANGER of RANGER GREEN, DARK of DARK EARTH: written before a colour by products of many brands — a model name is
  //  followed by its colours too, KYLER OLIVE / KYLER BLACK, but under ONE brand)
  { const e0 = L.tok.get(w); if (e0 && e0.n >= 3 && e0.brands.size >= 3 && e0.preCol >= e0.n * 0.6) return 'colour'; }
  if (m._id.SIZES.has(w)) return 'size';
  if (OPERATION.test(w)) return 'feature';
  if (MATERIAL.test(w) || b.MATERIALS.has(w) || MATERIAL.test(w.replace(/-/g, '')) || b.MATERIALS.has(w.replace(/-/g, ' '))) return 'material';
  const e = L.tok.get(w);
  // the brand field ITSELF of ≥2 products (GLOCK, PENTAGON) — not a word of a longer brand (TACTICAL of 5.11 TACTICAL)
  if (e && e.whole >= 2 && e.whole >= e.n * 0.3) return 'brand';
  if (w.length >= 3 && /[A-Z]/.test(w)) { const r = b.resolve(w); if (r && b.coreKey(w) === b.coreKey(r.canon)) return 'brand'; }
  if (STOPW.has(w)) return 'stop';
  if (/^(II|III|IV|VI)$/.test(w)) return 'version';
  // written by products of many brands, never as a brand: not who makes it. Mostly with ONE Greek kind → the English
  // name of that kind (POUCH ≈ ΘΗΚΗ, KNIFE ≈ ΜΑΧΑΙΡΙ); spread over ≥6 brands and ≥4 kinds → what things ARE / HAVE
  // (WATERPROOF, COMPACT, STEEL). Fewer brands (SCORPION, PYTHON: 4) stay possible model names.
  if (e && /^[A-Z]{4,}$/.test(w) && e.whole === 0 && e.asBrand <= e.n * 0.4 && e.brands.size >= 4) {
    const top = e.kindN.size ? Math.max(...e.kindN.values()) : 0;
    if (e.n >= 8 && e.kinds.size >= 2 && top / e.n >= 0.5) return 'kindword';
    // (strong: ≥10 brands, or ≥6 brands in ≥6 kinds — WATERPROOF, STEEL, COMPACT; fewer — OLD BEAR, SCORPION, ARCTIC —
    //  may be a model's own name: kept in the model, said as a common word)
    if (e.brands.size >= 10 || (e.brands.size >= 6 && e.kinds.size >= 6)) return 'feature';
    if (e.kinds.size >= 3) return 'common';
  }
  if (e && e.asBrand >= 2 && e.asBrand >= e.n * 0.3) return 'brandpart';
  return '';
}
function roleWhy(L, w, role) {
  const e = L.tok.get(w);
  if (role === 'kindword' && e) { const top = [...e.kindN].sort((a, b) => b[1] - a[1])[0]; return `«${w}»: ${top[1]} από τα ${e.n} προϊόντα που το γράφουν είναι «${top[0]}», σε ${e.brands.size} μάρκες — λέξη είδους, όχι μοντέλο.`; }
  if (role === 'feature' && OPERATION.test(w)) return `«${w}»: τρόπος λειτουργίας (αέριο / πεπιεσμένος αέρας / ανάκρουση) — χαρακτηριστικό, όχι μοντέλο.`;
  if (role === 'feature' && e) return `«${w}» γράφεται σε ${e.n} προϊόντα ${e.brands.size}${e.brands.size >= 50 ? '+' : ''} μαρκών και ${e.kinds.size}${e.kinds.size >= 50 ? '+' : ''} ειδών: χαρακτηριστικό / τεχνολογία, όχι μάρκα ή μοντέλο.`;
  if (role === 'material') return `«${w}» είναι υλικό / ύφασμα: ποτέ μάρκα ή μοντέλο.`;
  return '';
}

// ---- (9/12) the first 1–3 words of the titles → the brands that write them first (a kind is written first by many
//      brands — SUPER POSE —, a brand's name by one), once per catalog version ----
const leadMemo = new Map();
function leadBrands(site) {
  const catalog = require('./catalog');
  const v = catalog.bothVer();
  const c = leadMemo.get(site);
  if (c && c.v === v) return c.M;
  const M = new Map();
  for (const p of catalog.load(site).products) {
    if (p.type === 'variation' || !p.brand) continue;
    const ws = LW(p.name), bk = B().coreKey(p.brand);
    for (let n = 1; n <= 3 && n <= ws.length; n++) { const k = ws.slice(0, n).join(' '); (M.get(k) || M.set(k, new Set()).get(k)).add(bk); }
  }
  leadMemo.set(site, { v, M });
  return M;
}

// ---- the kinds of a site (the same recogniser as the title checks), once per catalog version ----
const kindMemo = new Map();
function kindReader(site) {
  const catalog = require('./catalog'), st = require('./store');
  const v = catalog.bothVer() + '|' + st.ver('types') + '|' + st.ver('shop-knowledge');
  const c = kindMemo.get(site);
  if (c && c.v === v) return c.R;
  const brandWords = new Set();
  for (const k of catalog.knownBrands().keys()) for (const w of U.greekUpper(k).split(/[^A-Z0-9Α-Ω]+/)) if (w.length > 1) brandWords.add(w);
  let K = { kinds: new Set() };
  try { K = require('./knowledge').terms(); } catch (_) { /* no rules of the shop */ }
  const R = require('./kinds').recogniser([...new Set((catalog.learnedTypes().nouns || []).concat([...K.kinds]))], catalog.categoryIndex(site), brandWords);
  kindMemo.set(site, { v, R });
  return R;
}

// ---- what products of the same kind usually state (≥5 products, ≥50% of them): the specs that are missing ----
const specMemo = new Map();
function specStats(site, o) {
  const catalog = require('./catalog');
  const v = catalog.bothVer();
  const c = specMemo.get(site);
  if (c && c.v === v) return c.S;
  if (!(o && o.build)) return null; // (built by the background measurement — never on opening a product)
  const R = kindReader(site);
  const byKind = new Map();
  for (const p of catalog.load(site).products) {
    if (p.type === 'variation') continue;
    const k = R.kindOf(p).kind || '';
    if (!k) continue;
    const e = byKind.get(k) || byKind.set(k, { n: 0, keys: new Map() }).get(k);
    e.n++;
    for (const s of specsOf(p).specs) { const kk = s.key === 'spec' ? 'spec:' + U.foldKey(s.label) : s.key; const x = e.keys.get(kk) || e.keys.set(kk, { label: s.label, n: 0 }).get(kk); x.n++; }
  }
  const S = new Map();
  for (const [k, e] of byKind) {
    if (e.n < 5) continue;
    const want = [...e.keys].filter(([kk, x]) => x.n / e.n >= 0.5 && !['colour', 'size', 'code', 'brandk', 'maker', 'model'].includes(kk)).map(([kk, x]) => ({ key: kk, label: x.label, pct: Math.round((100 * x.n) / e.n), n: e.n }));
    if (want.length) S.set(k, want);
  }
  specMemo.set(site, { v, S });
  return S;
}

/** How good the description is: none · short · vague (no fact a buyer can use) · ok */
function descQuality(p, specs, lines) {
  const len = p.descLen != null ? Number(p.descLen) + Number(p.shortLen || 0) : U.collapse(lines.join(' ')).length;
  if (!len) return { level: 'none', text: 'Χωρίς περιγραφή.' };
  if (len < 80) return { level: 'short', text: `Πολύ σύντομη περιγραφή (${len} χαρακτήρες).` };
  const txt = lines.join(' ');
  const facts = specs.filter((s) => s.source === 'περιγραφή').length;
  const numbers = (txt.match(/\d+(?:[.,]\d+)?\s?(mm|cm|ml|lt|kg|gr|g|fps|j|mah|lm|lumens|εκ|γρ|λίτρ|%|x\d)/gi) || []).length;
  const words = new Set(U.foldKey(txt).split(/[^A-ZΑ-Ω]+/).filter((w) => w.length >= 4)).size;
  if (!facts && !numbers && (words < 25 || len < 250)) return { level: 'vague', text: 'Η περιγραφή δεν λέει χαρακτηριστικά (υλικό, διαστάσεις, βάρος, χρήση): γενικές φράσεις μόνο.' };
  return { level: 'ok', text: '' };
}

const FIELD_FIX = { kind: 'name', brand: 'brand', model: 'name', codes: 'sku', cats: 'cats', desc: 'desc', ean: 'gtin' };
/**
 * (8/12) The buttons of each action of understand() → a.acts = [{ do, label, field?, value?, show?, primary?, note?,
 * items?, options? }]: set (a value approved as a person's own change), edit (the editor with a value to start from),
 * choose (one of a few values), many (the same change for many products — a preview first), research, aidesc.
 */
function addActs(o) {
  const { p, site, actions, categories, br, k, ws, norm, ts, val, sku, twin, bVal, sureCodes } = o;
  const tws = String(norm || '').split(' ').filter(Boolean);
  const key = (t) => U.foldKey(String(t).replace(/^[(«"']+|[)»"',.:;]+$/g, ''));
  const clean = (t) => U.collapse(String(t).replace(/\(\s*\)/g, ' ').replace(/(\s[-–|/])+\s*$/g, '').replace(/^\s*([-–|/,]\s*)+/g, '').replace(/\s([-–|/])(\s[-–|/])+\s/g, ' $1 '));
  const without = (drop) => { const d = new Set(drop.map(key)); return clean(tws.filter((t) => !d.has(key(t))).join(' ')); };
  const title = U.collapse(String(norm || ''));
  const setTitle = (to, label) => (to && to !== title && to.length >= 6 ? [{ do: 'set', field: 'name', value: to, show: to, label: label || 'Βάλε αυτόν τον τίτλο', primary: true }] : []);
  const editTitle = (to, label, note) => ({ do: 'edit', field: 'name', value: to || title, label: label || 'Γράψε τον τίτλο', note: note || '' });
  const research = { do: 'research', label: 'Έρευνα internet τώρα' };
  const cat = (x) => (x.to || '').split(' › ').slice(-1)[0];
  for (const a of actions) {
    const acts = [];
    if (a.titleCode) {
      // (only the codes the rule is sure of are taken out by the button; else the person writes the title)
      const to = (sureCodes || []).length ? without(sureCodes) : '';
      if (to) acts.push(...setTitle(to, 'Χωρίς κωδικό: ' + (to.length > 60 ? to.slice(0, 58) + '…' : to)), editTitle(to, 'Αλλαγή'));
      else acts.push(editTitle(title, 'Διόρθωσε τον τίτλο'));
    } else if (a.where === 'check' && a.field === 'brand') {
      // a contradiction of the brand: the title's brand(s), the other site's, or the field kept (then the title is fixed)
      for (const b of (br.others || []).slice(0, 3)) acts.push({ do: 'set', field: 'brand', value: b, show: b, label: `Μάρκα = ${b} (όπως ο τίτλος)` });
      if (twin && twin.brand && bVal && !(br.others || []).some((x) => U.foldKey(x) === U.foldKey(twin.brand))) acts.push({ do: 'set', field: 'brand', value: U.collapse(twin.brand).toUpperCase(), show: twin.brand, label: `Μάρκα = ${U.collapse(twin.brand).toUpperCase()} (όπως το άλλο site)` });
      if (br.field) acts.push(editTitle(title, `Κράτα ${U.collapse(br.field).toUpperCase()} — διόρθωσε τον τίτλο`));
      acts.push({ do: 'edit', field: 'brand', value: bVal || br.field || '', label: 'Άλλη μάρκα' });
    } else if (a.where === 'check' && (a.field === 'ean')) { acts.push({ do: 'edit', field: 'gtin', value: '', label: 'Γράψε σωστό EAN' }, research); }
    else if (a.where === 'check' && a.field === 'codes') { acts.push({ do: 'edit', field: 'sku', value: sku, label: 'Διόρθωσε τον κωδικό' }, research); }
    else if (a.where === 'check' && a.field !== 'cats') acts.push(editTitle(title, 'Διόρθωσε τον τίτλο'));
    else if (a.field === 'brand' && a.where === 'woo' && val('brand')) acts.push({ do: 'set', field: 'brand', value: val('brand'), show: val('brand'), label: `Βάλε μάρκα ${val('brand')}`, primary: true }, { do: 'edit', field: 'brand', value: val('brand'), label: 'Άλλη μάρκα' });
    else if (a.field === 'brand' && a.where === 'research') acts.push(research, { do: 'edit', field: 'brand', value: '', label: 'Τη γράφω εγώ' });
    else if (a.field === 'kind' && k.at > 0 && k.kind) {
      const at = tws.findIndex((t) => key(t) === U.foldKey(k.kind));
      // (the kind with the Greek genitive words that complete it moves together: ΣΤΟΛΗ ΜΑΧΗΣ, ΓΙΛΕΚΟ ΚΥΝΗΓΙΟΥ)
      let end = at + 1;
      const gk = (t) => U.greekUpper(String(t || ''));
      while (at > 0 && tws[end] && /^[Α-Ω]{3,}$/.test(gk(tws[end])) && require('./kinds').GENITIVE.test(gk(tws[end]))) end++;
      const to = at > 0 ? clean(tws.slice(at, end).concat(tws.slice(0, at), tws.slice(end)).join(' ')) : '';
      acts.push(...setTitle(to, 'Είδος πρώτο: ' + (to.length > 60 ? to.slice(0, 58) + '…' : to)), editTitle(to || title, to ? 'Αλλαγή' : 'Γράψε τον τίτλο'));
    } else if (a.field === 'kind') acts.push(editTitle(title, 'Γράψε τον τίτλο με το είδος πρώτο'));
    else if (a.field === 'codes') acts.push(research, { do: 'edit', field: 'sku', value: '', label: 'Τον έχω (από προμηθευτή)', note: 'Μόνο κωδικός από προμηθευτή / συσκευασία — ποτέ φτιαγμένος.' });
    else if (a.field === 'size' && (ts || []).length) acts.push(editTitle(without(ts), 'Βγάλε το μέγεθος από τον τίτλο', 'Πρόσθεσε το μέγεθος ως ιδιότητα / παραλλαγή στο WooCommerce — αλλιώς χάνεται η πληροφορία.'));
    else if (a.field === 'desc') acts.push({ do: 'aidesc', label: 'Γράψε περιγραφή με AI', primary: true }, { do: 'edit', field: 'desc', value: '', label: 'Τη γράφω εγώ' });
    else if (a.field === 'cats' && categories) {
      const x = (categories.items || []).find((it) => it.text === a.text);
      if (x) { x.acts = catActs(x, categories, p, site); acts.push(...x.acts); }
    }
    a.acts = acts;
  }
  // (the items of the categories carry their buttons too: the same objects)
  if (categories) for (const x of categories.items || []) if (!x.acts && x.state !== 'A') x.acts = catActs(x, categories, p, site);
  function catActs(x, C) {
    const real = (p.cats || []);
    if (x.kind === 'wrong-brand') {
      const keep = real.find((id) => !(x.remove || []).includes(id));
      return keep ? [{ do: 'set', field: 'cats', value: { id: keep, add: true, remove: x.remove }, show: 'έξω από «' + ((String(x.text).match(/«([^»]+)»/) || [])[1] || '') + '»', label: 'Βγάλ\' το από εκεί', primary: true }] : [{ do: 'edit', field: 'cats', value: {}, label: 'Διάλεξε κατηγορία' }];
    }
    if (x.kind === 'move') return [{ do: 'set', field: 'cats', value: { id: x.id, add: true, remove: x.remove || [] }, show: x.to, label: `Μετακίνηση στην «${cat(x)}»`, primary: true }];
    if (x.kind === 'primary') return [{ do: 'set', field: 'cats', value: { id: x.id }, show: x.to, label: `Βάλ' το στην «${cat(x)}»`, primary: true }];
    if (['refine', 'brand-sub', 'add'].includes(x.kind)) return [{ do: 'set', field: 'cats', value: { id: x.id, add: true }, show: x.to, label: x.kind === 'add' ? `Πρόσθεσε «${cat(x)}»` : `Βάλ' το στην «${cat(x)}»`, primary: true }];
    if (x.kind === 'choose') return [{ do: 'choose', field: 'cats', label: 'Βάλ\' το εκεί', options: (x.choices || []).map((c) => ({ label: c.path.split(' › ').slice(-1)[0], title: c.path, value: { id: c.id, add: true } })) }];
    if (/^new-/.test(x.kind)) {
      const n = (C.newCats || []).find((y) => y.path === x.to);
      if (!n || !n.parentId) return [];
      if (n.certainty && n.certainty.provisional) return [{ do: 'edit', field: 'cats', value: {}, label: 'Διάλεξε υπάρχουσα κατηγορία' }];
      const items = (n.products || []).map((q) => ({ site, id: q.id, name: q.name }));
      if (!items.some((q) => q.id === p.id)) items.unshift({ site, id: p.id, name: p.name });
      return [{ do: 'many', field: 'cats', value: { newCat: true, parentId: n.parentId, name: n.name }, nameEdit: true, parent: n.parent, items, label: `Νέα «${n.name}»: βάλε ${items.length === 1 ? 'το' : 'τα ' + items.length}`, note: 'Η κατηγορία φτιάχνεται ΜΟΝΟ όταν κάνεις εισαγωγή του αρχείου στο WooCommerce — το πρόγραμμα δεν φτιάχνει τίποτα μόνο του.' }];
    }
    return [];
  }
}
/**
 * The understanding of one product → { level, levelLabel, headline, fields: [{ field, label, value, status, statusLabel,
 * source, how, items? }], conflicts, missing, actions, categories, description, twin, research }.
 * o: { lexicon, kinds, input (tests: { idx, products }), cats: false (no category decision) }
 */

// ---------- (14/12 #2) «Τι κατάλαβα»: what the product IS, from everything already kept — never a new search ----------
// the nature of a gun-like product (the owner's example: CZ 75 SP-01 SHADOW BLACK — a pistol? airsoft? a replica?), the
// most specific first; and the kind nouns in English / Greek a competitor or our own text writes
const NATURE = [
  ['airsoft', 'AIRSOFT', /AIRSOFT|\bAEG\b|\bGBB\b|\bNBB\b|6\s?MM\s?BB|ΑΣΦΑΙΡ|\bBBS?\b.{0,20}\b6\s?MM/],
  ['air', 'ΑΕΡΟΒΟΛΟ', /ΑΕΡΟΒΟΛ|AIR\s?(PISTOL|RIFLE|GUN)|\bCO2\b|4[.,]5\s?MM|\.177\b|5[.,]5\s?MM|\.22\s?PELLET|ΣΦΑΙΡΙΔΙ/],
  ['blank', 'ΚΡΟΤΟΥ', /ΚΡΟΤΟΥ|ΚΡΟΤΟΣ|\bBLANK\b|STARTER\s?PISTOL|ΣΗΜΑΤΟΔΟΤ|9\s?MM\s?P\.?A\.?K/],
  ['replica', 'ΡΕΠΛΙΚΑ (διακοσμητική)', /ΡΕΠΛΙΚΑ|REPLICA|ΔΙΑΚΟΣΜΗΤ|\bDUMMY\b|ΟΜΟΙΩΜΑ/],
  ['fire', 'ΠΥΡΟΒΟΛΟ', /ΠΥΡΟΒΟΛ|9\s?X\s?19|\bPARABELLUM\b|\.22\s?LR\b|\.45\s?ACP|\bCALIBER\b|ΔΙΑΜΕΤΡΗΜΑ\s?9|ΑΔΕΙΑ\s?(ΟΠΛΟΦΟΡ|ΚΑΤΟΧ)/],
];
const KIND_WORDS = [
  ['ΠΙΣΤΟΛΙ', /ΠΙΣΤΟΛ|\bPISTOL\b|HANDGUN/], ['ΤΥΦΕΚΙΟ', /ΤΥΦΕΚ|\bRIFLE\b/], ['ΚΑΡΑΜΠΙΝΑ', /ΚΑΡΑΜΠΙΝ|SHOTGUN/], ['ΠΕΡΙΣΤΡΟΦΟ', /ΠΕΡΙΣΤΡΟΦ|REVOLVER/],
  ['ΥΠΟΠΟΛΥΒΟΛΟ', /ΥΠΟΠΟΛΥΒΟΛ|\bSMG\b|SUBMACHINE/], ['ΜΑΧΑΙΡΙ', /ΜΑΧΑΙΡ|\bKNIFE\b/], ['ΘΗΚΗ', /ΘΗΚΗ|\bHOLSTER\b/], ['ΓΕΜΙΣΤΗΡΑΣ', /ΓΕΜΙΣΤΗΡ|MAGAZINE/],
];
/**
 * Every text we already hold about the product → { kind, nature, natureId, sources, agree, conflict, cat } — the title,
 * OUR description, the titles / descriptions / categories of the competitors with the same code (internet research and
 * the competitors' catalogues). One source = «υπόθεση», two independent = confirmed, two that disagree = a conflict.
 */
function natureOf(p, site, o) {
  const opt = o || {};
  const srcs = [];
  const add = (label, text, key) => { const t = U.greekUpper(U.decodeEntities(String(text || ''))).replace(/<[^>]+>/g, ' '); if (t.trim()) srcs.push({ label, key: key || label, t }); };
  add('τίτλος', p.name, 'ours');
  add('περιγραφή μας', plainLines(String(p.short || '') + '\n' + String(p.desc || '')).join(' ').slice(0, 4000), 'ours');
  add('κατηγορία μας', (p.catNames || []).join(' '), 'ours');
  for (const c of opt.others || []) add(c.label, [c.name, c.desc, c.cat].filter(Boolean).join(' · '), c.key);
  const votes = new Map(), kinds = new Map();
  for (const s of srcs) {
    const n = NATURE.find(([, , re]) => re.test(s.t));
    if (n) { const v = votes.get(n[0]) || { id: n[0], label: n[1], from: new Set(), labels: [] }; if (!v.from.has(s.key)) { v.from.add(s.key); } v.labels.push(s.label); votes.set(n[0], v); }
    const k = KIND_WORDS.find(([, re]) => re.test(s.t));
    if (k) { const v = kinds.get(k[0]) || { kind: k[0], from: new Set(), labels: [] }; v.from.add(s.key); v.labels.push(s.label); kinds.set(k[0], v); }
  }
  const rank = (m) => [...m.values()].sort((a, b) => b.from.size - a.from.size || b.labels.length - a.labels.length);
  const nv = rank(votes), kv = rank(kinds);
  const top = nv[0] || null, k = kv[0] || null;
  // (an air / airsoft text that also says «replica» is that, not a decorative one; «fire» and «air» together: a conflict)
  const conflict = nv.length > 1 && !(top && ['air', 'airsoft'].includes(top.id) && nv.slice(1).every((x) => x.id === 'replica')) && nv[1].from.size >= Math.max(1, top.from.size) ? `Οι πηγές διαφωνούν: ${nv.slice(0, 2).map((x) => `${x.label} (${x.labels.join(', ')})`).join(' ή ')}.` : '';
  const from = [...new Set([].concat(top ? top.labels : [], k ? k.labels : []))];
  const indep = new Set([].concat(top ? [...top.from] : [], k ? [...k.from] : [])).size;
  return { kind: k ? k.kind : '', nature: top ? top.label : '', natureId: top ? top.id : '', from, indep, conflict, sources: srcs.length };
}
/** The competitors' texts for the same product, from what the program keeps (internet research, competitors' catalogues). */
function othersOf(site, p) {
  const out = [];
  try {
    const cf = require('./codefind');
    const w = ((require('./store').read(cf.KEY, null) || {}).products || {})[site + ':' + p.id];
    for (const h of (w && w.hits) || []) if (h && (h.how === 'code' || h.how === 'ean')) out.push({ label: h.host, key: U.shopOf ? U.shopOf(h.host) : h.host, name: h.name, desc: String(h.desc || '').slice(0, 1500), cat: h.cat || '' });
  } catch (_) { /* none kept */ }
  try {
    const m = (require('./market').results() || {})[site + ':' + p.id];
    for (const c of (m && m.competitors) || []) if (c.match === 'exact' && !c.web && (c.sku || c.ean)) out.push({ label: c.shop, key: U.shopOf ? U.shopOf(c.shop) : c.shop, name: c.name, desc: '', cat: c.cat || '' });
  } catch (_) { /* none kept */ }
  return out.slice(0, 12);
}
/** Our category that names that kind and nature best (ΑΕΡΟΒΟΛΑ › ΠΙΣΤΟΛΙΑ for an air pistol) → { id, path } or null */
function catFor(site, kind, nature) {
  if (!kind) return null;
  let idx; try { idx = require('./catalog').categoryIndex(site); } catch (_) { return null; }
  const stemOf = (w) => U.greekUpper(w).replace(/[^Α-ΩA-Z0-9]/g, '').slice(0, 5);
  const want = [stemOf(kind)].concat(nature ? LW(nature).filter((w) => w.length >= 4).map(stemOf) : []);
  let best = null;
  for (const c of idx.byId ? idx.byId.values() : []) {
    const path = idx.ancestors ? idx.ancestors(c.id).map((x) => x.name).concat([c.name]) : [c.name];
    const words = new Set(path.flatMap((x) => LW(x)).map(stemOf));
    const hit = want.filter((w) => words.has(w)).length;
    if (!hit || !words.has(want[0])) continue;
    const score = hit * 10 - path.length + Math.min(5, Number(c.count) || 0) / 5;
    if (!best || score > best.score) best = { id: c.id, path: [...new Set(path)].join(' › '), score };
  }
  return best ? { id: best.id, path: best.path } : null;
}

function understand(p, site, o) {
  const opt = o || {};
  const m = M(), X = m._id, b = B();
  const live = site && !opt.input;
  const id = identityOf(p, site, { variations: false });
  const F = new Map(id.facts.map((x) => [x.field, x]));
  const L = opt.lexicon || lexicon(opt.lists);
  const title = id.title, norm = id.normalized;
  const ws = LW(title);
  const f = m.features({ name: title, brand: p.brand || '', sku: p.sku || '', ean: p.ean || '', attrs: p.attrs });
  const { specs, lines, features: descFeats } = specsOf(p);
  const spec = (k) => specs.filter((s) => s.key === k);
  const descText = lines.join('\n');
  const out = new Map();
  const conflicts = id.conflicts.map((c) => ({ field: c.field, text: c.text }));
  const put = (field, value, status, source, how, extra) => out.set(field, Object.assign({ field, label: ULABEL[field], value: value == null ? '' : String(value), status, statusLabel: STATUS[status], source: source || '', how: how || '' }, extra || {}));
  const conflict = (field, text) => { if (!conflicts.some((c) => c.text === text)) conflicts.push({ field, text }); };
  const roles = new Map(ws.filter((w) => !/[Α-Ω]/.test(w)).map((w) => [w, roleOf(L, w)]));
  // the same product on the other site (linked): a second, independent statement of the shop
  let twin = null;
  if (live && !opt.noTwin) {
    try {
      const catalog = require('./catalog'); const Lk = catalog.links(); const other = site === 'sf' ? 'st' : 'sf';
      const oid = (site === 'sf' ? Lk.sfToSt : Lk.stToSf).get(p.id);
      const q = oid ? catalog.byId(other).get(oid) : null;
      if (q) twin = { site: other, id: q.id, name: q.name, brand: q.brandSource === 'title' ? '' : q.brand || '', p: q };
    } catch (_) { twin = null; }
  }
  const imgWords = new Set((p.images || []).slice(0, 8).flatMap((u) => LW(decodeURIComponent(String(u).split('/').pop().replace(/\.[a-z0-9]+(\?.*)?$/i, '')).replace(/[-_]+/g, ' ').replace(/\d{2,}x\d{2,}/g, ' '))));
  const imgSays = (name) => { const t = LW(name); return t.length > 0 && t.every((w) => imgWords.has(w)); };

  // ---- 1. kind: the shop's own kind words (title), the compounds (ΜΟΝΟΒΟΛΑ → ΦΥΣΙΓΓΙΑ), the category that names one kind
  let R = opt.kinds || null;
  if (!R && live) { try { R = kindReader(site); } catch (_) { R = null; } }
  const k = R ? R.kindOf(p) : { kind: '', how: '', at: -1 };
  let catKind = '';
  if (R && live) { try { const idx = require('./catalog').categoryIndex(site); for (const cid of p.cats || []) { const c = idx.byId.get(cid); const kk = c && R.ofCategory(c); if (kk) { catKind = kk; break; } } } catch (_) { catKind = ''; } }
  const stem = (a, c) => !!a && !!c && (a === c || require('./kinds').sameStem(a, c));
  let kind = k.kind || f.kind || '';
  // (ΓΥΝΑΙΚΕΙΑ ΖΑΚΕΤΑ, ΗΜΙΑΥΤΟΜΑΤΟ ΤΥΦΕΚΙΟ: the first word describes, the second is the kind)
  const KN0 = require('./kinds');
  let headK = (!k.kind || k.kind === ws[0]) ? KN0.headOf(ws, R ? R.isKind : null) : null;
  // (9/12) a describing word the shop writes first so often that it was learnt as a «kind» — ΜΕΤΑΧΕΙΡΙΣΜΕΝΟ ΠΙΣΤΟΛΙ,
  //  ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ: the noun after it is the kind, wherever the pair stands in the title
  if (!headK && k.kind && KN0.ADJ.test(k.kind)) {
    const at = ws.indexOf(k.kind);
    const h = at >= 0 ? KN0.headOf(ws.slice(at), null) : null;
    if (h) headK = h;
  }
  if (headK) kind = headK.kind;
  // (9/12) a title that starts with the name of its own category — «SUPER POSE CAESAR GUERINI …» in «ΟΠΛΑ › SUPER
  //  POSE»: that name is what the product is — when ≥3 brands write it first (a brand's folder — HAIX, KIMBER — never is)
  let catHead = '';
  if (!kind && live) {
    try {
      const idx = require('./catalog').categoryIndex(site);
      const lb = leadBrands(site);
      const kb = require('./catalog').knownBrands();
      for (const cid of p.cats || []) for (const c of idx.ancestors(cid)) {
        const cw = LW(c.name);
        if (!cw.length || cw.length > 3 || !cw.some((w) => w.length >= 3) || ws.slice(0, cw.length).join(' ') !== cw.join(' ')) continue;
        if (kb.has(U.foldKey(c.name)) || (p.brand && b.same(c.name, p.brand)) || cw.some((w) => ['brand', 'brandpart'].includes(roleOf(L, w))) || ((lb.get(cw.join(' ')) || new Set()).size < 3)) continue;
        if (!catHead || cw.join(' ').length > catHead.length) catHead = cw.join(' ');
      }
    } catch (_) { catHead = ''; }
    if (catHead) kind = catHead;
  }
  const twinKind = twin ? (R ? R.kindOf(twin.p).kind : '') || '' : '';
  // (a kind of two words the shop writes again and again at the start: ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ, ΔΙΠΛΗ ΓΕΜΙΣΤΗΡΟΘΗΚΗ, ΖΑΚΕΤΑ ΦΛΙΣ)
  const KN = require('./kinds');
  let kindShown = headK ? headK.phrase : kind;
  if (!headK && kind && ws[0] === kind && /^[Α-Ω]{3,}$/.test(ws[1] || '') && (L.lead2.get(kind + ' ' + ws[1]) || 0) >= 3 && !KN.GENITIVE.test(ws[1]) && !KN.PREP.has(ws[1]) && !KN.COLOUR.test(ws[1])) kindShown = kind + ' ' + ws[1];
  if (!kind) put('kind', '', 'unknown', '', 'Ο τίτλος δεν λέει τι είναι (καμία λέξη είδους) και η κατηγορία δεν το ξεκαθαρίζει.');
  else if (catHead) put('kind', catHead, 'confirmed', 'τίτλος + κατηγορία', `Ο τίτλος ξεκινά με «${catHead}», το όνομα της κατηγορίας του.`);
  else if (k.how === 'category') put('kind', kind, 'inferred', 'κατηγορία', `Ο τίτλος δεν γράφει είδος· ${k.proof}.`);
  else if (k.how === 'compound') put('kind', kind, catKind && stem(kind, catKind) ? 'confirmed' : 'inferred', 'τίτλος' + (catKind && stem(kind, catKind) ? ' + κατηγορία' : ''), k.proof + '.');
  else if (!k.kind) put('kind', kindShown, 'inferred', 'τίτλος', `Η πρώτη ελληνική λέξη του τίτλου («${kind}») — δεν είναι ακόμα γνωστή λέξη είδους του καταστήματος.`);
  else {
    const both = (catKind && stem(kind, catKind)) || (twinKind && stem(kind, twinKind));
    put('kind', kindShown, both ? 'confirmed' : k.at > 0 ? 'inferred' : 'stated', 'τίτλος' + (catKind && stem(kind, catKind) ? ' + κατηγορία' : '') + (twinKind && stem(kind, twinKind) ? ' + άλλο site' : ''),
      (k.at > 0 ? `Η λέξη είδους «${kind}» είναι στη θέση ${k.at + 1} του τίτλου (πρέπει να είναι πρώτη).` : 'Ο τίτλος ξεκινά με το είδος (ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ).') +
      (catKind && stem(kind, catKind) ? ` Η κατηγορία του είναι για ${catKind}.` : catKind ? ` Η κατηγορία του είναι για ${catKind}: μπορεί να είναι εξάρτημα / αξεσουάρ του — δεν είναι αντίφαση.` : ''));
  }

  // ---- 1b. (14/12 #2) the title + OUR description + the competitors with the same code, together, before kind and category
  const nat = natureOf(p, site, { others: opt.others || (live ? othersOf(site, p) : []) });
  if (nat.conflict) conflict('kind', nat.conflict);
  { const kf = out.get('kind');
    if (kf && !kf.value && nat.kind) put('kind', nat.kind + (nat.nature ? ' ' + nat.nature : ''), nat.indep >= 2 && !nat.conflict ? 'confirmed' : 'inferred', nat.from.join(' + '), `Ο τίτλος δεν λέει τι είναι· το λένε: ${nat.from.join(', ')}.`);
    else if (kf && kf.value && nat.nature && !LW(kf.value).some((w) => LW(nat.nature).includes(w))) kf.how += ` Είναι ${nat.nature} (${nat.from.join(', ')}).`; }

  // ---- 2. brand (field → title → registry → the other site); a material / feature is never a brand
  const br = id.brand;
  const bf = F.get('brand');
  let bStatus = br.status, bSrc = bf.source, bHow = br.how.join(' '), bVal = br.canon || br.field || '';
  if (twin && twin.brand && bVal) {
    if (b.same(twin.brand, bVal, { maker: true }) || b.coreKey(twin.brand) === b.coreKey(bVal)) { if (bStatus === 'stated' || bStatus === 'inferred') { bStatus = 'confirmed'; } bSrc += ' + άλλο site'; bHow += ` Το ίδιο προϊόν στο άλλο site έχει την ίδια μάρκα.`; }
    else conflict('brand', `Μάρκα: εδώ ${bVal}, στο άλλο site ${twin.brand}.`);
  } else if (twin && twin.brand && !bVal) { bVal = U.collapse(twin.brand).toUpperCase(); bStatus = 'inferred'; bSrc = 'άλλο site'; bHow += ` Το ίδιο προϊόν στο άλλο site έχει μάρκα ${twin.brand} — υπόθεση.`; }
  if (!bVal) {
    // the catalog's own brands: the first Latin word(s) after the kind words, written as the brand field of ≥2 products
    const lead = ws.findIndex((w) => !/^[Α-Ω]+$/.test(w));
    if (lead >= 0 && roles.get(ws[lead]) === 'brand' && !(lead > 0 && /^(ΓΙΑ|FOR|GIA)$/.test(ws[lead - 1]))) { bVal = ws[lead]; bStatus = 'inferred'; bSrc = 'τίτλος + κατάλογος'; bHow += ` Η λέξη «${ws[lead]}» μετά το είδος είναι μάρκα σε ${L.tok.get(ws[lead]) ? L.tok.get(ws[lead]).asBrand : 0} άλλα προϊόντα — υπόθεση.`; }
  }
  // (9/12) the field «COMETA AIRGUNS», the title «COMETA»: the brand's own first word is written — a second statement
  if (bStatus === 'stated' && br.field && !br.inTitle) {
    const fw = LW(br.field)[0] || '';
    if (fw.length >= 3 && ws.includes(fw) && !['feature', 'kindword', 'material', 'colour'].includes(roleOf(L, fw)) && !(ws.indexOf(fw) > 0 && /^(ΓΙΑ|FOR|GIA)$/.test(ws[ws.indexOf(fw) - 1]))) { bStatus = 'confirmed'; bSrc += ' + τίτλος («' + fw + '»)'; bHow += ` Ο τίτλος γράφει «${fw}», την πρώτη λέξη της μάρκας.`; }
  }
  if (bVal && imgSays(bVal)) bHow += ' Το όνομα της φωτογραφίας τη γράφει (ένδειξη, όχι απόδειξη).';
  if (bVal && descText && b.inTitle(descText.slice(0, 4000), bVal)) bHow += ' Η περιγραφή τη γράφει.';
  const bWords = LW(bVal);
  if (bVal && bWords.length && bWords.every((w) => ['material', 'feature'].includes(roleOf(L, w)))) { conflict('brand', `Η «μάρκα» ${bVal} είναι ${roleOf(L, bWords[0]) === 'material' ? 'υλικό' : 'χαρακτηριστικό / τεχνολογία'} (το γράφουν προϊόντα πολλών μαρκών) — όχι κατασκευαστής.`); bStatus = 'conflict'; }
  for (const s of spec('brandk')) if (bVal && !b.same(s.value, bVal, { maker: true }) && b.coreKey(s.value) !== b.coreKey(bVal) && !LW(s.value).every((w) => bWords.includes(w))) conflict('brand', `Η περιγραφή γράφει «Μάρκα: ${s.value}», το πεδίο ${bVal}.`);
  if (br.registry && br.registry.rel === 'distributor') conflict('brand', `Το «${br.field}» είναι διανομέας (μητρώο μαρκών), όχι μάρκα: η μάρκα είναι ${br.registry.canon}.`);
  put('brand', bVal, bStatus, bSrc, bHow);

  // ---- 3. maker (when other than the brand) · 4. line
  const reg = br.registry;
  const mk = spec('maker')[0];
  if (reg && reg.maker && !b.same(reg.maker, bVal)) put('maker', reg.maker, 'stated', 'μητρώο μαρκών', `Το μητρώο μαρκών γράφει ότι την ${reg.canon} την κατασκευάζει η ${reg.maker}.`);
  else if (reg && reg.rel === 'manufacturer') put('maker', U.collapse(br.field).toUpperCase(), 'stated', 'μητρώο μαρκών', `Το «${br.field}» είναι ο κατασκευαστής της ${reg.canon} (μητρώο μαρκών).`);
  else if (mk && !(bVal && (b.same(mk.value, bVal, { maker: true }) || b.coreKey(mk.value) === b.coreKey(bVal)))) put('maker', mk.value, 'stated', mk.source, 'Η περιγραφή γράφει κατασκευαστή άλλον από τη μάρκα (μπορεί να είναι η εταιρεία που την κατασκευάζει).');
  else if (mk) put('maker', '', 'unknown', '', `Η ${mk.source} γράφει «${mk.value}», την ίδια με τη μάρκα: κατασκευαστής = μάρκα.`);
  else put('maker', '', 'unknown', '', 'Κανένα στοιχείο για κατασκευαστή άλλον από τη μάρκα (συνήθως είναι ο ίδιος).');
  // (the title's own words, as written — 1/4, 2.0, NPL27 — not the matching's keys)
  const unitToks = new Set(); titleUnits(ws, unitToks);
  const compatToks = new Set();
  ws.forEach((w, i) => { if (/^(ΓΙΑ|FOR|GIA)$/.test(w)) for (let j = i + 1; j <= i + 4 && j < ws.length; j++) { if (/^(ΤΟ|ΤΗΝ|ΤΟΝ|ΤΑ|ΤΙΣ|ΤΟΥΣ)$/.test(ws[j])) continue; if (/^[Α-Ω]{4,}$/.test(ws[j]) && !roles.get(ws[j])) { if (j > i + 1) break; continue; } compatToks.add(ws[j]); } });
  // (the brand the TITLE says when the field says another — FALX OPTICS / FALCON: neither is the model)
  const otherBW = new Set((br.others || []).flatMap((x) => LW(x)));
  const mwAll = ws.filter((w) => !/[Α-Ω]/.test(w) && !compatToks.has(w) && !unitToks.has(w) && !otherBW.has(w) && !/^[.,/&-]+$/.test(w));
  const featureWords = ws.filter((w) => roles.get(w) === 'feature' && !bWords.includes(w));
  const enKind = ws.filter((w) => roles.get(w) === 'kindword' && !bWords.includes(w));
  if (enKind.length && out.get('kind')) { const kf = out.get('kind'); kf.how += ' ' + enKind.map((w) => roleWhy(L, w, 'kindword')).join(' '); if (!kf.value) { const e = L.tok.get(enKind[0]); const top = [...e.kindN].sort((a, b) => b[1] - a[1])[0]; Object.assign(kf, { value: top[0], status: 'inferred', statusLabel: STATUS.inferred, source: 'τίτλος («' + enKind[0] + '») + κατάλογος' }); } }
  const materialWords = ws.filter((w) => (roles.get(w) === 'material' || MATERIAL.test(w)) && !bWords.includes(w));
  const kindWords = new Set([kind].concat(kind ? ws.filter((w) => /^[Α-Ω]{3,}$/.test(w) && stem(w, kind)) : []));
  // (a code of letters and digits in the title — NPL27, HE530CRD — names the model; a bare number of ≥4 digits that is
  //  the SKU — 56476 — is a code of the shop / the maker, said under «Κωδικοί»)
  const codeToks = new Set([U.normSku(p.sku || '')].concat(f.code ? [U.normSku(f.code.base)] : []).filter((x) => /^\d{4,}$/.test(x)));
  const verWords = new Set(X.MODIFIERS ? [...X.MODIFIERS] : []);
  const modelWords = mwAll.filter((w) => !codeToks.has(U.normSku(w)) && !(/^\d{5,}$/.test(w)) && !featureWords.includes(w) && !enKind.includes(w) && !['stop', 'version'].includes(roles.get(w)) && !(verWords.has(w) && !['feature', 'kindword'].includes(roles.get(w))) && !/^(MK|GEN|V)\.?(\d{1,2}|II|III|IV)$/.test(w) && !/^(MK|GEN)$/.test(w) && !materialWords.includes(w) && !kindWords.has(w) && roles.get(w) !== 'colour' && roles.get(w) !== 'size' && !titleUnits([w]).length && !bWords.includes(w));
  const bk = bVal ? b.coreKey(bVal) : '';
  let line = null;
  if (reg && reg.rel === 'line') line = { name: U.collapse(br.field).toUpperCase(), status: 'stated', src: 'μητρώο μαρκών', how: `Σειρά της ${reg.canon} (μητρώο μαρκών).` };
  else if (bk && L.lines.get(bk)) {
    const w0 = modelWords.length >= 2 ? [modelWords[0]] : [];
    for (const w of w0) { const s = L.lines.get(bk).get(w); if (s && s.n >= 4 && s.next.size >= 3 && !FINISH.test(w) && !['feature', 'kindword', 'material'].includes(roleOf(L, w))) { line = { name: w, status: 'inferred', src: 'κατάλογος', how: `Η ${bVal} έχει ${s.n} προϊόντα «${w} …» με διαφορετικά μοντέλα (${[...s.next].slice(0, 5).join(', ')}): σειρά της — υπόθεση από τον κατάλογο.` }; break; } }
  }
  if (line) put('line', line.name, line.status, line.src, line.how); else put('line', '', 'unknown', '', '');

  // ---- 5. model · 6. version / generation
  const model = modelWords.join(' ');
  const sm = spec('model')[0];
  // (9/12) no model name, but a code of the maker in the title — KURO 630520, VICTORINOX 4.0545.3: the code names it
  const codeModel = !model && !sm ? mwAll.find((w) => /\d/.test(w) && w.replace(/[^A-Z0-9]/g, '').length >= 4 && !titleUnits([w]).length && !bWords.includes(w) && roles.get(w) !== 'size' && !/^(GEN|V)\.?\d{1,2}$/.test(w)) : '';
  // (a title with nothing that could be a model — only kind, brand, colour, size, capacity: ΚΑΛΤΣΕΣ ΣΤΡΑΤΙΩΤΙΚΕΣ
  //  ΜΑΛΛΙΝΕΣ, ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ MIL-TEC ΜΑΥΡΟ 75 ΛΙΤΡΑ: a plain item, no model to find — not a gap of understanding)
  //  (never with a code typed in Greek letters — ΗΚ ΜΚ23 — nor with what it is «ΓΙΑ»: the model may hide there)
  const plainItem = !model && !sm && !codeModel && !compatToks.size && !ws.some((w) => /[Α-Ω]/.test(w) && /\d/.test(w)) && mwAll.every((w) => bWords.includes(w) || ['colour', 'size', 'material', 'stop'].includes(roles.get(w)) || /^\d+$/.test(w));
  if (codeModel) put('model', codeModel, 'inferred', 'τίτλος (κωδικός)', `Ο τίτλος δεν έχει όνομα μοντέλου· ο κωδικός «${codeModel}» το ταυτίζει (ίδιος κωδικός = ίδιο προϊόν).`);
  else if (plainItem) put('model', '', 'unknown', '', 'Απλό είδος χωρίς όνομα μοντέλου (το ταυτίζουν είδος, μάρκα, χρώμα, μέγεθος / χωρητικότητα) — δεν λείπει κάτι.', { plain: true });
  else if (!model && !sm) put('model', '', 'unknown', '', 'Ο τίτλος δεν έχει λέξεις μοντέλου (μόνο είδος, μάρκα, χρώμα, μέγεθος, υλικό ή γενικές λέξεις).');
  else if (sm && model && LW(sm.value).some((w) => modelWords.includes(w))) put('model', model, 'confirmed', 'τίτλος + περιγραφή', `Ο τίτλος και η περιγραφή («Μοντέλο: ${sm.value}») το λένε.`);
  else if (sm && !model) put('model', sm.value, 'stated', 'περιγραφή', 'Η περιγραφή γράφει το μοντέλο· ο τίτλος όχι.');
  else put('model', model, 'inferred', 'τίτλος', 'Λέξεις του τίτλου που δεν είναι είδος, μάρκα, χρώμα, μέγεθος, υλικό, μονάδα ή γενικό χαρακτηριστικό.' + (featureWords.length ? ' Έξω: ' + featureWords.join(', ') + ' (χαρακτηριστικά).' : '') + (modelWords.filter((w) => roles.get(w) === 'common').length ? ` Οι λέξεις ${modelWords.filter((w) => roles.get(w) === 'common').join(', ')} γράφονται και σε άλλες μάρκες: μόνες τους δεν αποδεικνύουν το μοντέλο.` : '') + (sm ? ` Η περιγραφή γράφει «Μοντέλο: ${sm.value}» — άλλο από τον τίτλο, έλεγξέ το.` : ''));
  const gens = [];
  (f.seq || []).forEach((t, i) => { if (/^(MK|GEN|V)(\d{1,2}|II|III|IV)$/.test(t)) gens.push(t); else if (/^(MK|GEN)$/.test(t) && /^(\d{1,2}|II|III|IV)$/.test((f.seq || [])[i + 1] || '')) gens.push(t + ' ' + f.seq[i + 1]); });
  const vers = [...new Set(gens.concat(String((F.get('version') || {}).value || '').split(' ').filter(Boolean)).concat(ws.filter((w) => roles.get(w) === 'version')))].filter((x) => !gens.some((g) => g !== x && g.startsWith(x + ' ')) && !['feature', 'kindword'].includes(roles.get(x)));
  if (vers.length) put('version', vers.join(' '), 'inferred', 'τίτλος', 'Έκδοση / γενιά (PRO, MK2, GEN 5…): άλλη έκδοση = άλλο προϊόν.'); else put('version', '', 'unknown', '', '');

  // ---- 7. codes: shop SKU · maker MPN · EAN · base model code / variant part · a code written in the title
  const parts = [], how = [];
  const sku = String(p.sku || '').trim();
  if (sku) parts.push('SKU ' + sku);
  const cb = f.code;
  if (cb) { parts.push('βάση ' + cb.base + (cb.vtail ? ' · παραλλαγή -' + cb.vtail : '')); how.push('Ο κωδικός χωρισμένος: βάση = μοντέλο, αριθμός μετά = παραλλαγή.'); }
  const mpnF = F.get('mpn');
  if (mpnF && mpnF.value) parts.push('MPN ' + mpnF.value);
  const eanF = F.get('ean');
  if (eanF && eanF.value) parts.push('EAN ' + eanF.value + (eanF.status === 'conflict' ? ' (άκυρο)' : ''));
  const tcF = F.get('titleCode');
  if (tcF) { parts.push('στον τίτλο: ' + tcF.value); how.push('Κωδικός μέσα στον τίτλο: οι τίτλοι δεν έχουν κωδικό.'); }
  const sc = spec('code').filter((s) => U.normSku(s.value) !== U.normSku(sku));
  if (sc.length) { parts.push('στην περιγραφή: ' + sc.map((s) => s.value).join(', ')); how.push('Η περιγραφή γράφει κωδικό άλλον από το SKU: πιθανό MPN — αβέβαιο μέχρι να το δείξει δεύτερη πηγή.'); }
  if (sku && spec('code').some((s) => U.normSku(s.value) === U.normSku(sku))) how.push('Η περιγραφή γράφει τον ίδιο κωδικό.');
  if (twin && twin.p.sku && sku) { if (U.normSku(twin.p.sku) === U.normSku(sku)) how.push('Ίδιος κωδικός και στο άλλο site.'); else conflict('codes', `Κωδικός: εδώ ${sku}, στο άλλο site ${twin.p.sku}.`); }
  put('codes', parts.join(' · '), eanF && eanF.status === 'conflict' ? 'conflict' : sku || (mpnF && mpnF.value) || (eanF && eanF.value) ? (twin && twin.p.sku && U.normSku(twin.p.sku) === U.normSku(sku) ? 'confirmed' : 'stated') : 'unknown', sku ? 'πεδίο SKU' + (mpnF && mpnF.value ? ' + MPN' : '') + (eanF && eanF.value ? ' + EAN' : '') : '', how.join(' '));

  // ---- 8. colour · 9. size · 10. gender / age
  let cF = F.get('colour');
  // (NIGHT VISION …, BLACK HAWK …: a colour word that OPENS the title, not followed by another colour, names the thing)
  if (cF.value && cF.status !== 'conflict' && LW(cF.value)[0] === ws[0] && !(ws[1] && L.isCol(ws[1])) && LW(cF.value).length === 1) cF = { value: '', status: 'unknown', source: '', how: '' };
  const sCol = spec('colour')[0];
  let cHow = cF.how || '';
  let cStatus = cF.status, cSrc = cF.source;
  if (cF.value && imgWords.size && [...m.coloursOf(cF.value.split(' (')[0])].some((c) => [...imgWords].some((w) => m.coloursOf(w).has(c)))) cHow += ' Το όνομα της φωτογραφίας γράφει το ίδιο χρώμα.';
  if (sCol && cF.value && cStatus !== 'conflict') {
    const a = m.coloursOf(U.foldKey(cF.value)), c2 = m.coloursOf(U.foldKey(sCol.value));
    if (a.size && c2.size && [...a].some((x) => c2.has(x))) { if (cStatus === 'inferred') { cStatus = 'confirmed'; cSrc += ' + περιγραφή'; } }
    else if (a.size && c2.size && !(p.attrs || []).some((x) => x.variation && /χρωμ|χρώμ|colou?r/i.test(x.name || ''))) conflict('colour', `Χρώμα: ο τίτλος / η ιδιότητα λένε ${cF.value}, η περιγραφή «${sCol.value}».`);
  }
  put('colour', cF.value || (sCol ? sCol.value : ''), cF.value ? cStatus : sCol ? 'stated' : 'unknown', cF.value ? cSrc : sCol ? 'περιγραφή' : '', cHow);
  const zF = F.get('size');
  const sizeAttr = (p.attrs || []).find((a) => /μέγεθ|μεγεθ|size|νούμερ/i.test(a.name || ''));
  // (8/12: a size is a word of its own — the M of «S&W M&P», the S of «S&W» are not sizes)
  const ts = (f.seq || []).filter((t) => X.SIZES.has(t) && !['ONE', 'SIZE', 'ONESIZE'].includes(t) && new RegExp('(^|[\\s,(/])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[\\s,)/])').test(U.foldKey(U.decodeEntities(String(p.name || '')))));
  if (sizeAttr && ts.length === 1 && (sizeAttr.terms || []).length && !(sizeAttr.terms || []).some((t) => U.foldKey(t) === ts[0])) conflict('size', `Μέγεθος: ο τίτλος γράφει ${ts[0]}, η ιδιότητα «${sizeAttr.name}» ${(sizeAttr.terms || []).slice(0, 8).join(', ')}.`);
  put('size', zF.value, zF.status, zF.source, zF.how);
  const gAttr = spec('gender')[0];
  const gT = /(^| )(ΓΥΝΑΙΚΕΙ\S*|WOMEN'?S?|LADY|LADIES)( |$)/.test(norm) ? 'γυναικείο' : /(^| )(ΠΑΙΔΙΚ\S*|KIDS?|JUNIOR|YOUTH)( |$)/.test(norm) ? 'παιδικό' : /(^| )(ΑΝΔΡΙΚ\S*|MEN'?S?)( |$)/.test(norm) ? 'ανδρικό' : /(^| )UNISEX( |$)/.test(norm) ? 'unisex' : '';
  if (gAttr) put('gender', gAttr.value, gT ? 'confirmed' : 'stated', gAttr.source + (gT ? ' + τίτλος' : ''), '');
  else if (gT) put('gender', gT, 'inferred', 'τίτλος', '');
  else put('gender', '', 'unknown', '', '');

  // ---- 11. material · 12. features · 13. technical specs
  const mats = [...new Set(materialWords)];
  const sMat = spec('material');
  if (sMat.length) put('material', sMat.map((s) => s.value).join(' · '), mats.length && mats.some((w) => sMat.some((s) => U.foldKey(s.value).includes(w))) ? 'confirmed' : 'stated', sMat[0].source + (mats.length ? ' + τίτλος' : ''), mats.length ? 'Ο τίτλος γράφει ' + mats.join(', ') + '.' : '');
  else if (mats.length) put('material', mats.join(', '), 'inferred', 'τίτλος', mats.map((w) => roleWhy(L, w, 'material')).join(' '));
  else {
    const inDesc = [...new Set(U.foldKey(descText.slice(0, 6000)).split(/[^A-Z0-9Α-Ω]+/).filter((w) => w.length >= 3 && (MATERIAL.test(w) || b.MATERIALS.has(w))))];
    if (inDesc.length) put('material', inDesc.slice(0, 4).join(', '), 'inferred', 'περιγραφή', 'Λέξεις υλικού μέσα στο κείμενο της περιγραφής (όχι σε γραμμή «Υλικό:»).');
    else put('material', '', 'unknown', '', '');
  }
  const feats = [...new Set(featureWords)].filter((w) => !vers.includes(w));
  const dFeats = (descFeats || []).slice(0, 6);
  if (feats.length || dFeats.length) put('features', feats.concat(dFeats).join(', '), dFeats.length ? 'stated' : 'inferred', [feats.length ? 'τίτλος + κατάλογος' : '', dFeats.length ? 'περιγραφή («Χαρακτηριστικά»)' : ''].filter(Boolean).join(' + '), feats.map((w) => roleWhy(L, w, 'feature')).filter(Boolean).join(' ')); else put('features', '', 'unknown', '', '');
  const units = titleUnits(ws);
  const techs = specs.filter((s) => ['spec', 'weight', 'dimensions', 'capacity', 'origin'].includes(s.key));
  const items = techs.map((s) => ({ label: s.label, value: s.value, source: s.source })).concat(units.filter((u) => !techs.some((s) => U.foldKey(s.value).replace(/\s/g, '').includes(u.value))).map((u) => ({ label: u.label, value: u.value, source: 'τίτλος' })));
  put('specs', items.slice(0, 6).map((x) => `${x.label}: ${x.value.length > 50 ? x.value.slice(0, 48) + '…' : x.value}`).join(' · ') + (items.length > 6 ? ` · +${items.length - 6}` : ''), techs.length ? 'stated' : items.length ? 'inferred' : 'unknown', [...new Set(items.map((x) => x.source.startsWith('ιδιότητα') ? 'ιδιότητες' : x.source))].join(' + '), techs.length ? '' : items.length ? 'Μονάδες μέσα στον τίτλο (διαμέτρημα, χωρητικότητα, βάρος…).' : '', { items: items.slice(0, 30) });

  // ---- 14. quantity / package · 15. use · 16. compatibility · 17. condition
  const pk = F.get('pack');
  const pieces = norm.match(/(\d+)\s*(ΤΕΜ\S*|ΤΜΧ|PCS|PC|PIECES|ΦΥΣΙΓΓΙΑ|ΣΦΑΙΡΙΔΙΑ|ΒΛΗΜΑΤΑ|ROUNDS)\b/) || norm.match(/(?:^| )(?:ΣΕΤ|ΚΟΥΤΙ|ΣΥΣΚΕΥΑΣΙΑ|PACK|BOX)\s*(?:ΤΩΝ\s*)?(\d+)\b/);
  let sPack = spec('pack')[0];
  // (9/12) what a set / an offer package holds, as the description says it — «σε πακέτο προσφοράς με δώρο βαλιτσάκι,
  //  3 αμπούλες, πέλετς και 100 στόχους»: a package is another product than the bare item (its price too)
  if (!sPack) {
    const dm = descText.slice(0, 8000).match(/(?:πακέτο|σετ|συσκευασία)[^.\n]{0,40}?(?:\s(?:με|περιλαμβάνει|περιέχει)\s)(?:δώρο\s+)?([^.\n]{6,170})/i) || descText.slice(0, 8000).match(/(?:περιλαμβάνει|περιέχει|συνοδεύεται από|includes?|contents?)\s*:?\s+([^.\n]{6,170})/i);
    if (dm) sPack = { value: U.collapse(dm[1]).replace(/[,;]+$/, ''), source: 'περιγραφή' };
  }
  const setT = pk && pk.value && /σετ|πακ/i.test(pk.value);
  if (setT && sPack) put('pack', pk.value + ': ' + sPack.value, 'confirmed', 'τίτλος + περιγραφή', 'Πακέτο / σετ: ό,τι περιλαμβάνει, όπως το γράφει η περιγραφή — άλλο προϊόν (και άλλη τιμή) από το σκέτο είδος.');
  else if (pieces || (pk && pk.value)) put('pack', pieces ? `${pieces[1]} τεμάχια` : pk.value, sPack ? 'confirmed' : 'inferred', 'τίτλος' + (sPack ? ' + περιγραφή' : ''), (pk && pk.how) || 'Άλλη ποσότητα = άλλο προϊόν.' + (sPack ? ` Η περιγραφή: «${sPack.value}».` : ''));
  else if (sPack) put('pack', sPack.value, 'stated', sPack.source, 'Τι περιλαμβάνει, όπως το γράφει η περιγραφή.');
  else put('pack', '', 'unknown', '', '');
  // «ΓΙΑ …»: with a brand / a model code after it, it is what the product FITS (ΓΙΑ ΩΤΟΑΣΠΙΔΕΣ EARMOR M30); only Greek
  // words, it is what it is FOR (ΓΙΑ ΚΥΝΗΓΙ)
  const gia = [];
  ws.forEach((w, i) => { if (!/^(ΓΙΑ|FOR|GIA)$/.test(w)) return; const ph = []; for (let j = i + 1; j < ws.length && ph.length < 5; j++) { const r = roles.get(ws[j]); if (r === 'colour' || r === 'size' || /^(ΓΙΑ|ΜΕ|ΚΑΙ|FOR|WITH)$/.test(ws[j])) break; ph.push(ws[j]); } if (ph.length) gia.push(ph); });
  const giaFits = gia.filter((ph) => ph.some((x) => roles.get(x) === 'brand' || (/\d/.test(x) && /[A-Z]/.test(x))));
  const useT = (gia.find((ph) => !giaFits.includes(ph) && ph.some((x) => /^[Α-Ω]{4,}$/.test(x))) || []).filter((x) => /[Α-Ω]/.test(x)).join(' ');
  // (a thing or a person it serves — «για κυνήγι», «για τους κυνηγούς» — not a purpose clause «για να …»)
  const useD = ((descText.match(/(?:κατάλληλ\S*|ιδανικ\S*|σχεδιασμέν\S*|χρησιμοποιείται|ideal|designed)\s+(?:και\s+)?(?:για|σε|for)\s+([^.;:\n,]{3,70})/i) || [])[1] || '').replace(/^(να|το να|to)\s.*$/i, '').replace(/^(αυτ\S+|τον|την)\s+\S+\s+\S+\s.*$/i, '');
  const sUse = spec('use')[0];
  if (sUse || useD) put('use', U.collapse(sUse ? sUse.value : useD), useT ? 'confirmed' : 'stated', (sUse ? sUse.source : 'περιγραφή') + (useT ? ' + τίτλος' : ''), useT ? `Ο τίτλος: «ΓΙΑ ${useT}».` : '');
  else if (useT) put('use', useT, 'inferred', 'τίτλος', `Ο τίτλος γράφει «ΓΙΑ ${useT}».`);
  else put('use', '', 'unknown', '', '');
  const compat = new Set();
  for (const c of br.compat || []) compat.add(c);
  const cfF = id.facts.find((x) => x.field === 'compat' && !(br.compat || []).length);
  if (cfF && cfF.value) compat.add(cfF.value);
  // (a brand of the catalog right after «ΓΙΑ / FOR» — even one the registry does not know yet)
  ws.forEach((w, i) => {
    const pre = i > 0 && (/^(ΓΙΑ|FOR|GIA)$/.test(ws[i - 1]) || (i > 1 && /^(ΓΙΑ|GIA)$/.test(ws[i - 2]) && /^(ΤΟ|ΤΗΝ|ΤΟΝ|ΤΑ|ΤΙΣ|ΤΟΥΣ)$/.test(ws[i - 1])));
    if (!pre || roles.get(w) !== 'brand') return;
    const nx = ws[i + 1] && !/^[Α-Ω]+$/.test(ws[i + 1]) && !roles.get(ws[i + 1]) ? ' ' + ws[i + 1] : '';
    compat.add(w + nx);
  });
  const sComp = spec('compat');
  const dComp = (descText.match(/(?:^|[\s(])(?:συμβατ\S*\s+(?:με|για)|ταιριάζει\s+(?:σε|με)|compatible\s+with|fits)\s+([^.;\n,]{3,70})/i) || [])[1] || '';
  for (const ph of giaFits) compat.add(ph.filter((x) => !/^(ΤΟ|ΤΗΝ|ΤΟΝ|ΤΑ|ΤΙΣ|ΤΟΥΣ)$/.test(x)).join(' '));
  const compatList = [...compat];
  // (one brand said twice: «GLOCK» from the registry and «GLOCK 17» from the title → the longer one)
  const compatV = compatList.filter((c) => !compatList.some((x) => x !== c && x.startsWith(c + ' ')));
  if (compatV.length || sComp.length || dComp) put('compat', compatV.concat(sComp.map((s) => s.value)).concat(dComp && !compatV.length && !sComp.length ? [U.collapse(dComp)] : []).join(' · '), compatV.length && (sComp.length || dComp) ? 'confirmed' : sComp.length || dComp ? 'stated' : 'inferred', [compatV.length ? 'τίτλος («ΓΙΑ …»)' : '', sComp.length || dComp ? 'περιγραφή' : ''].filter(Boolean).join(' + '), 'Αυτό που εξυπηρετεί / όπου ταιριάζει — ΔΕΝ είναι η μάρκα του προϊόντος.' + (br.fromTitle && (br.compat || []).length ? ` (Το πρόγραμμα είχε διαβάσει «${br.fromTitle}» ως μάρκα από τον τίτλο: είναι συμβατότητα.)` : ''));
  else put('compat', '', 'unknown', '', '');
  const sCond = spec('condition')[0];
  if (f.used) put('condition', 'μεταχειρισμένο', sCond ? 'confirmed' : 'inferred', 'τίτλος' + (sCond ? ' + περιγραφή' : ''), '');
  else if (sCond) put('condition', sCond.value, 'stated', sCond.source, '');
  else put('condition', '', 'unknown', '', '');

  // ---- categories (A correct · B missing · Γ only a parent / general · Δ another brand's · Ε a new one is needed)
  let categories = null;
  if (live && opt.cats !== false) { try { categories = require('./catstructure').decide(site, p, { kind, kindWords: kindShown.split(' ') }); } catch (e) { categories = { state: '', error: e.message }; } }

  // ---- the description, and what products of the same kind usually state
  const dq = descQuality(p, specs, lines);
  let specGap = [];
  if (live && kind) { try { const S = specStats(site); const want = S && S.get(kind); if (want) specGap = want.filter((w) => !specs.some((s) => (s.key === 'spec' ? 'spec:' + U.foldKey(s.label) : s.key) === w.key)); } catch (_) { specGap = []; } }

  // ---- what is missing, what to fix (the way: Διορθώσεις / WooCommerce / research) — in order of importance
  const fields = UFIELDS.map(([fl]) => out.get(fl)).filter(Boolean);
  const val = (fl) => (out.get(fl) || {}).value || '';
  const st = (fl) => (out.get(fl) || {}).status || 'unknown';
  const missing = [], actions = [];
  if (!val('kind')) missing.push({ field: 'kind', text: 'Δεν φαίνεται τι είναι το προϊόν.', why: 'Ο τίτλος δεν ξεκινά με λέξη είδους και η κατηγορία δεν το λέει.' });
  if (!val('brand') || st('brand') === 'conflict') missing.push({ field: 'brand', text: st('brand') === 'conflict' ? 'Η μάρκα είναι αντιφατική.' : 'Άγνωστη μάρκα.', why: bHow });
  if (!val('model') && !(out.get('model') || {}).plain) missing.push({ field: 'model', text: 'Δεν φαίνεται το μοντέλο.', why: (out.get('model') || {}).how || '' });
  if (!sku) missing.push({ field: 'codes', text: 'Χωρίς κωδικό (SKU).', why: 'Το πεδίο SKU είναι κενό.' });
  if (dq.level !== 'ok') missing.push({ field: 'desc', text: dq.text, why: 'Χωρίς χαρακτηριστικά ο πελάτης και η έρευνα δεν ξέρουν τι ακριβώς είναι.' });
  if (specGap.length) missing.push({ field: 'specs', text: 'Λείπουν: ' + specGap.slice(0, 5).map((w) => w.label).join(', ') + '.', why: specGap.slice(0, 5).map((w) => `${w.label}: το γράφει το ${w.pct}% των ${w.n} προϊόντων «${kind}»`).join(' · ') + '.' });
  if (categories && ['Γ', 'Ε'].includes(categories.state) && !(p.cats || []).length) missing.push({ field: 'cats', text: 'Χωρίς κατηγορία.', why: '' });
  const act = (field, text, why, where) => actions.push({ field, text, why: why || '', where: where || 'fixes', fixField: FIELD_FIX[field] || field });
  for (const c of conflicts) act(c.field === 'colour' || c.field === 'size' ? 'name' : c.field, 'Έλεγξε: ' + c.text, 'Δύο στοιχεία λένε άλλο πράγμα — το πρόγραμμα δεν διαλέγει μόνο του.', 'check');
  if (br.fromTitle && !(br.compat || []).length && val('brand') && st('brand') !== 'conflict') act('brand', `Γράψε τη μάρκα ${val('brand')} στο πεδίο μάρκας.`, 'Τη βρήκε το πρόγραμμα στον τίτλο· το πεδίο του προϊόντος είναι κενό.', 'woo');
  if (br.fromTitle && (br.compat || []).length) act('brand', 'Άφησε κενή τη μάρκα μέχρι να βρεθεί ο κατασκευαστής.', `Το «${br.fromTitle}» είναι μετά το «ΓΙΑ»: συμβατότητα.`, 'research');
  // (a describing Greek word before the kind — ΓΥΝΑΙΚΕΙΑ ΜΠΛΟΥΖΑ — is Greek order, not a misplaced kind)
  const preAdj = k.at > 0 && ws.slice(0, k.at).every((w) => /^[Α-Ω]+$/.test(w) && KN.ADJ.test(w));
  // (…and a kind word after «ΓΙΑ» is what it serves — ΚΑΛΥΜΜΑ … ΓΙΑ ΣΑΚΙΔΙΟ is a cover; a title that opens with a kind
  //  word of the shop already says what it is)
  const giaBefore = ws.slice(0, Math.max(0, k.at)).some((w) => /^(ΓΙΑ|FOR|GIA)$/.test(w));
  const leadKind = /^[Α-Ω]{3,}$/.test(ws[0] || '') && R && typeof R.isKind === 'function' && R.isKind(ws[0]);
  if (k.at > 0 && k.kind && !preAdj && !giaBefore && !leadKind) act('kind', `Το είδος «${k.kind}» πρώτο στον τίτλο.`, 'Κανόνας τίτλων: ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ [ΧΡΩΜΑ].');
  if (!val('kind')) act('kind', 'Ο τίτλος να ξεκινά με το είδος (τι είναι).', 'Χωρίς είδος δεν μπαίνει σωστά σε κατηγορία και δεν βρίσκεται στην έρευνα.');
  // (8/12) a code-like word is not always a code (HK416, CP99, XQ35 name the model): the shop's rule of the title checks
  // (checks.codesInTitle: its own code, a maker's item number, another product's code) says which ones go
  let sureCodes = [];
  if (tcF && live && opt.acts !== false) { try { const CK = require('./checks'); sureCodes = CK.codesInTitle(title, p, CK.codeContext()); } catch (_) { sureCodes = []; } }
  // (with the catalog at hand the rule decides: a code-like word it does not take out is the model's name — no action)
  if (tcF && !(live && opt.acts !== false && !sureCodes.length)) actions.push({ field: 'codes', text: sureCodes.length ? `Βγάλε τον κωδικό ${sureCodes.join(', ')} από τον τίτλο.` : `Έλεγξε: «${tcF.value}» μοιάζει με κωδικό — αν δεν είναι το όνομα του μοντέλου, βγάλ' το από τον τίτλο.`, why: 'Κανόνας: κανένας κωδικός (SKU) σε τίτλο· το όνομα του μοντέλου (π.χ. HK416, CP99) μένει.', where: sureCodes.length ? 'fixes' : 'check', fixField: 'name', titleCode: true });
  if (zF && zF.source === 'τίτλος' && zF.value) act('size', 'Το μέγεθος να γίνει ιδιότητα / παραλλαγή, όχι λέξη του τίτλου.', 'Κανόνας: μέγεθος → ιδιότητα / παραλλαγή.');
  if (!val('brand') && !(br.fromTitle && (br.compat || []).length)) act('brand', 'Βρες τη μάρκα (έρευνα internet ή προμηθευτής).', 'Καμία μάρκα στο πεδίο, στον τίτλο ή στο άλλο site.', 'research');
  if (!sku && p.type !== 'variation') act('codes', 'Βρες τον κωδικό (SKU) — από τον προμηθευτή ή την έρευνα, ποτέ φτιαγμένο.', 'Το πεδίο SKU είναι κενό· κωδικός μόνο από εξωτερική απόδειξη (προμηθευτής ή ≥2 ανεξάρτητα καταστήματα).', 'research');
  for (const x of (categories && categories.items) || []) if (x.state !== 'A') act('cats', x.text, x.why, x.provisional ? 'check' : 'fixes');
  if (dq.level !== 'ok' || specGap.length) act('desc', specGap.length ? 'Πρόσθεσε στην περιγραφή: ' + specGap.slice(0, 5).map((w) => w.label).join(', ') + '.' : 'Γράψε περιγραφή με χαρακτηριστικά (υλικό, διαστάσεις, βάρος, χρήση).', dq.text || 'Τα ίδιου είδους προϊόντα τα γράφουν.');

  // ---- (8/12 «να πράττει, όχι μόνο να δείχνει») every action with the buttons that DO it, through what exists: a
  //      person's click is the approval (Διορθώσεις: history, «Αναίρεση»), research / AI start a job — nothing reaches
  //      the site without the file the person imports. A ready title is offered only when it is certain (a word moved
  //      or taken out); else the editor opens with the title for the person to write.
  if (opt.acts !== false) addActs({ p, site, actions, categories, br, k, ws, norm, tcF, ts, val, st, sku, twin, bVal, sureCodes });

  // ---- the level and the sentence a person reads first
  const known = (fl) => !!val(fl) && st(fl) !== 'conflict';
  const modelOk = known('model') || !!(out.get('model') || {}).plain;
  const level = known('kind') && known('brand') && modelOk && !conflicts.length ? 'good' : !known('kind') && (!known('brand') || !modelOk) ? 'poor' : 'partial';
  const hedge = (fl) => (['inferred'].includes(st(fl)) ? ' (υπόθεση)' : st(fl) === 'conflict' ? ' (αντίφαση)' : '');
  const head = [];
  head.push(known('kind') ? `Είναι ${val('kind')}${hedge('kind')}` : 'Δεν φαίνεται τι είδους προϊόν είναι');
  if (val('brand')) head.push(`μάρκας ${val('brand')}${hedge('brand')}`);
  if (val('model')) head.push(`μοντέλο ${val('model')}${val('line') ? ` (σειρά ${val('line')})` : ''}`);
  if (val('version')) head.push(`έκδοση ${val('version')}`);
  if (val('colour')) head.push(`χρώμα ${val('colour')}`);
  if (compatV.length) head.push(`για ${compatV.join(', ')}`);
  let research = null;
  if (live) { try { const cf = require('./codefind'); const w = ((require('./store').read(cf.KEY, null) || {}).products || {})[site + ':' + p.id]; research = w ? { status: cf.STATUS_LABEL[cf.stateWord(w)] || w.status || '', at: w.at || null } : null; } catch (_) { research = null; } }
  // (14/12 #2) ONE line: what the program understood, and from where
  const ukind = val('kind') || nat.kind;
  const ucat = ukind && live ? catFor(site, LW(ukind)[0] || ukind, nat.nature) : null;
  const understood = { kind: ukind, nature: nat.nature, brand: val('brand'), cat: ucat, from: nat.from.length ? nat.from : [out.get('kind') && out.get('kind').source].filter(Boolean), conflict: nat.conflict,
    text: ukind || nat.nature ? `Τι κατάλαβα: ${[ukind, nat.nature && !(ukind || '').includes(nat.nature) ? nat.nature : '', val('brand')].filter(Boolean).join(' · ')}${ucat ? ' · κατηγορία ' + ucat.path : ''} · από: ${(nat.from.length ? nat.from : [(out.get('kind') || {}).source || 'τίτλος']).join(' + ')}${nat.conflict ? ' · ⚠ ' + nat.conflict : ''}` : 'Τι κατάλαβα: δεν φαίνεται ακόμα τι είναι (ούτε τίτλος, ούτε περιγραφή, ούτε ανταγωνιστές).' };
  return {
    understood,
    site: site || '', id: p.id, type: p.type || 'simple', title, level, levelLabel: LEVEL[level], headline: head.join(', ') + '.',
    fields, conflicts, missing, actions, categories, description: Object.assign({ specs: specs.length }, dq), specGap,
    twin: twin ? { site: twin.site, id: twin.id, name: twin.name } : null, research, explain: id.explain,
    counts: { known: fields.filter((x) => x.value && x.status !== 'conflict').length, total: fields.length, confirmed: fields.filter((x) => x.status === 'confirmed').length, conflict: conflicts.length },
  };
}

/**
 * (8/12) The understanding of a product joined to the Διορθώσεις: a ready proposal for the same thing is the first
 * button (its source and certainty stay with it); what a person already approved (it waits for the file) is said so,
 * with «Αναίρεση» and «Άλλαξέ το» — never a second button that would write over it. The understanding reads the shop's
 * data: the old value stays there until the file is imported. Only reads; the buttons go through the approvals.
 */
function linkFixes(u, site, p) {
  try {
    const all = require('./fixes').compute().items.filter((c) => c.site === site && c.pid === p.id);
    const fx = all.filter((c) => c.status === 'pending');
    const toText = (c) => (typeof c.to === 'string' ? c.to : c.to && c.to.path ? c.to.path : c.to && c.to.html ? 'νέα περιγραφή' : '');
    u.fixes = fx.map((c) => ({ id: c.id, field: c.field, label: c.label, confidence: c.confidence || 0, to: toText(c).slice(0, 160) }));
    const fixAct = (c) => ({ do: 'fix', id: c.id, label: `Έγκριση πρότασης (${c.confidence || 0}%)`, show: toText(c).slice(0, 120), primary: true });
    // a category proposal / approval only on the action for the same category
    const sameCat = (c, a) => c.field !== 'cats' || (a.acts || []).some((x) => x.value && c.to && ((x.value.id && x.value.id === c.to.id) || (x.value.newCat && c.to.newCat)));
    const catItem = (a) => u.categories && (u.categories.items || []).find((x) => x.text === a.text);
    const used = new Set();
    for (const a of u.actions) {
      const c = fx.find((x) => x.field === a.fixField && sameCat(x, a) && !used.has(x.id));
      if (!c) continue;
      used.add(c.id); a.fixId = c.id;
      // (the same value as the proposal is not offered twice; another choice — the other brand of a contradiction — stays)
      const same = (x) => x.do === 'set' && x.field === c.field && (typeof c.to === 'string' ? U.foldKey(String(x.value || '')) === U.foldKey(c.to) : !!(c.to && x.value && c.to.id && c.to.id === x.value.id));
      a.acts = [fixAct(c)].concat((a.acts || []).filter((x) => !same(x)).map((x) => Object.assign({}, x, { primary: false })));
      const it = catItem(a);
      if (it) it.acts = a.acts;
    }
    const dec = all.filter((c) => c.status === 'approved' || c.status === 'exported');
    for (const a of u.actions) {
      if (a.fixId) continue;
      const c = dec.find((x) => x.field === a.fixField && sameCat(x, a));
      if (!c) continue;
      a.decided = { id: c.id, status: c.status, to: toText(c).slice(0, 160), by: c.by || '', at: c.at || '' };
      a.acts = (c.status === 'approved' ? [{ do: 'undo', ids: [c.id], label: 'Αναίρεση', ghost: true }] : [])
        .concat(typeof c.to === 'string' && c.field !== 'cats' ? [{ do: 'edit', field: c.field, value: c.to, label: 'Άλλαξέ το' }] : [])
        .concat([{ do: 'go', view: 'fixes', params: { tab: c.status, site, q: p.sku || p.name }, label: 'Στις Διορθώσεις' }]);
      const it = catItem(a);
      if (it) { it.acts = a.acts; it.decided = a.decided; }
    }
  } catch (_) { u.fixes = u.fixes || []; }
  return u;
}
/**
 * (8/12 §5) The AI's second look at ONE product, only when a person asks (no constant load on Ollama): it may fill a
 * field the rules left unknown — kind, brand, model, material, use, compatibility — and ONLY with words written in the
 * product's own text. Every value is checked here: not in the text → dropped; a material / feature as brand → dropped;
 * the brand after «ΓΙΑ» → dropped. What passes is «υπόθεση» (inferred) with source «AI», never confirmed, never approved.
 * → { model, ms, fields: [{ field, label, value, status: 'inferred', src, how }], dropped: [{ field, value, why }] }
 */
const AI_FIELDS = ['kind', 'brand', 'model', 'material', 'use', 'compat'];
const AI_SCHEMA = { type: 'object', properties: Object.fromEntries(AI_FIELDS.map((f) => [f, { type: 'string' }])), required: AI_FIELDS };
const aiMemo = new Map();
const AILOOK = 'ai-look';
async function aiLook(p, site, opt) {
  const o = opt || {};
  const u = o.understanding || understand(p, site, { cats: false });
  const open = AI_FIELDS.filter((f) => { const x = u.fields.find((y) => y.field === f); return !x || !x.value || x.status === 'conflict'; });
  if (!open.length) return { fields: [], dropped: [], note: 'Οι κανόνες βρήκαν ήδη όλα όσα μπορεί να συμπληρώσει το AI.' };
  const attrs = (p.attrs || []).filter((a) => !a.variation).map((a) => `${a.name}: ${(a.terms || []).join(', ')}`);
  const desc = plainLines(p.desc || '').join('\n').slice(0, 1500);
  const text = [p.name, p.brand || '', attrs.join('\n'), desc, plainLines(p.short || '').join('\n').slice(0, 400)].join('\n');
  const key = (site || '') + ':' + p.id + ':' + require('crypto').createHash('sha1').update(text + open.join(',')).digest('hex').slice(0, 12);
  if (aiMemo.has(key)) return Object.assign({ cached: true }, aiMemo.get(key));
  // (14/12 #13) kept on disk with the fingerprint of the text: an unchanged product is never asked again, even after a restart
  { const kept = ((require('./store').read(AILOOK, null) || {}).items || {})[key]; if (kept) { aiMemo.set(key, kept); return Object.assign({ cached: true }, kept); } }
  const prompt = `Διάβασε ΜΟΝΟ το κείμενο ενός προϊόντος καταστήματος στρατιωτικών / κυνηγετικών / outdoor ειδών και γράψε, για κάθε πεδίο, τις λέξεις ΑΚΡΙΒΩΣ όπως είναι γραμμένες στο κείμενο. Αν το κείμενο δεν το λέει, γράψε "".
Πεδία: kind = τι είναι (ελληνικά, π.χ. ΘΗΚΗ) · brand = η μάρκα που το φτιάχνει (ΟΧΙ υλικό όπως CORDURA/MOLLE/POLARTEC, ΟΧΙ αυτό που ταιριάζει μετά το «ΓΙΑ») · model = το όνομα του μοντέλου · material = υλικό · use = σε τι χρησιμεύει · compat = με τι είναι συμβατό (μετά το «ΓΙΑ»).
Μην επινοήσεις τίποτα. Απάντησε μόνο σε JSON.

ΚΕΙΜΕΝΟ:
${text.replace(/[«»]/g, '"').slice(0, 2600)}`;
  const t0 = Date.now();
  const a = await require('./localai').askJson(prompt, AI_SCHEMA, (x) => (x && typeof x === 'object' ? x : null), { maxTokens: 300, task: 'suggest' });
  const hay = ' ' + U.foldKey(text).replace(/[^A-Z0-9Α-Ω]+/g, ' ') + ' ';
  const inText = (v) => { const k = U.foldKey(v).replace(/[^A-Z0-9Α-Ω]+/g, ' ').trim(); return !!k && hay.includes(' ' + k + ' '); };
  const L = o.lexicon || (() => { try { return lexicon(); } catch (_) { return null; } })();
  const fields = [], dropped = [];
  for (const f of open) {
    const v = U.collapse(String((a.data || {})[f] || '')).slice(0, 80);
    if (!v) continue;
    if (!inText(v)) { dropped.push({ field: f, value: v, why: 'δεν είναι γραμμένο στο κείμενο του προϊόντος' }); continue; }
    if (f === 'brand') {
      const ws = LW(v);
      const role = L && ws.length === 1 ? roleOf(L, ws[0]) : '';
      if (MATERIAL.test(ws[0] || '') || B().MATERIALS.has(U.foldKey(v)) || ['material', 'feature', 'kindword', 'colour'].includes(role)) { dropped.push({ field: f, value: v, why: 'υλικό / χαρακτηριστικό, όχι μάρκα' }); continue; }
      if (new RegExp('(ΓΙΑ|FOR)\\s+' + U.foldKey(v).replace(/[^A-Z0-9Α-Ω ]/g, '.'), 'i').test(U.foldKey(text))) { dropped.push({ field: f, value: v, why: 'είναι μετά το «ΓΙΑ»: συμβατότητα' }); continue; }
    }
    fields.push({ field: f, label: ULABEL[f] || f, value: v.toUpperCase(), status: 'inferred', src: 'AI (λέξεις του κειμένου)', how: `Το AI (${a.model || 'τοπικό'}) το διάβασε στο κείμενο του προϊόντος· ελέγχθηκε ότι είναι γραμμένο εκεί. Υπόθεση, όχι απόδειξη.` });
  }
  const r = { model: a.model || '', ms: Date.now() - t0, fields, dropped };
  aiMemo.set(key, r); if (aiMemo.size > 500) aiMemo.delete(aiMemo.keys().next().value);
  try { require('./store').update(AILOOK, {}, (d) => { d.items = d.items || {}; for (const k of Object.keys(d.items)) if (k.startsWith((site || '') + ':' + p.id + ':') && k !== key) delete d.items[k]; d.items[key] = r; const ks = Object.keys(d.items); if (ks.length > 8000) for (const k of ks.slice(0, ks.length - 8000)) delete d.items[k]; return d; }); } catch (_) { /* memory only */ }
  return r;
}

module.exports = { natureOf, othersOf, catFor, aiLook, linkFixes, offerAsPage, explainOffer, identityOf, explainMatch, brandOf, STATUS, VERDICT, MATERIAL, understand, lexicon, roleOf, roleWhy, specsOf, specStats, kindReader, plainLines, descQuality, UFIELDS, LEVEL, FINISH, words: LW };
