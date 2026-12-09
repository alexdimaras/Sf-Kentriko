'use strict';
// SF Κέντρο — «Υγεία καταλόγου» (29/11 master §12–13): the real state of the whole catalog, in numbers and lists.
//
// One measurement = every product of both sites looked at, from what the program already knows (nothing searched,
// nothing changed): brands, categories (lib/catstructure.js), variations and duplicates (lib/variantaudit.js), the
// two sites side by side, the photos, the descriptions, the decisions to be looked at again, what the last check
// would keep out of the file (fixes.exportGate). Each figure is a COUNT with its total — and the products behind it.
// Kept: the last 60 measurements; each new one is compared with the one before: better · worse · the same · not
// comparable (the figure did not exist then, or the catalog was not read).
const store = require('./store');
const U = require('./util');

const KEY = 'catalog-health';
const KEEP = 60;
// what each figure means, and whether more is worse (all of them: these are problems)
const METRICS = [
  ['no-brand', 'Χωρίς μάρκα', 'brands'],
  // (30/11, «ΚΙΑΛΙΑ FALCON FALX OPTICS»: the site's brand field is often wrong)
  ['brand-conflict', 'Μάρκα στο site διαφορετική από τον τίτλο (π.χ. FALCON σε FALX)', 'brands'],
  // (30/11 §2, lib/brands.js) the brand registry over the whole catalog
  ['brand-dup', 'Μάρκα γραμμένη με άλλη γραφή (ίδια μάρκα, π.χ. λάθος γράμμα / συντομογραφία)', 'brands'],
  ['brand-wrong', 'Λάθος μάρκα: τίτλος + κατηγορία / ίδιο μοντέλο / μητρώο λένε άλλη', 'brands'],
  ['brand-added-wrong', 'Μάρκα που μπήκε στον τίτλο από το πρόγραμμα και είναι λάθος (επαναφορά)', 'brands'],
  ['cat-none', 'Χωρίς κατηγορία', 'cats'], ['cat-general', 'Μόνο στη γενική κατηγορία', 'cats'], ['cat-parent', 'Χωρίς υποκατηγορία (μόνο σε γονική)', 'cats'],
  ['cat-wrong-brand', 'Σε κατηγορία άλλης μάρκας', 'cats'], ['cat-brand-sub', 'Υπάρχει υποκατηγορία της μάρκας τους', 'cats'], ['cat-unlike', 'Κατηγορία διαφορετική από τα παρόμοια', 'cats'], ['cat-dup', 'Διπλές / παρόμοιες κατηγορίες (προϊόντα προς μετακίνηση)', 'cats'],
  // (30/11 §1, lib/catpredict.js) what the shop's own comparable products show
  ['cat-add', 'Λείπει κατηγορία που έχουν τα συγκρίσιμα προϊόντα (δεύτερη / πρώτη / λάθος μάρκας)', 'cats'],
  ['cat-gap', 'Τιμή διάστασης χωρίς υποκατηγορία (π.χ. σώμα που λείπει) — για απόφαση', 'cats'],
  ['dup', 'Πιθανά διπλότυπα (ίδιος τίτλος / κωδικός / EAN)', 'identity'], ['bad-ean', 'EAN με λάθος ψηφίο ελέγχου', 'identity'], ['title-fix', 'Τίτλοι προς διόρθωση', 'identity'],
  ['var-crit', 'Λάθη σε παραλλαγές (διπλές, χωρίς τιμή, ίδια φωτο σε άλλα χρώματα)', 'variants'], ['var-info', 'Ελλείψεις σε παραλλαγές (φωτογραφίες, κωδικοί, EAN)', 'variants'],
  ['no-photo', 'Χωρίς φωτογραφία', 'photos'], ['one-photo', 'Μόνο μία φωτογραφία', 'photos'], ['photo-pending', 'Φωτογραφίες που περιμένουν έλεγχο', 'photos'],
  ['desc-weak', 'Χωρίς ή με πολύ σύντομη περιγραφή', 'content'],
  ['twin-diff', 'Ίδιο προϊόν στα δύο sites με διαφορές (μάρκα / κωδικός / EAN / τίτλος)', 'sites'],
  ['recheck', 'Εγκρίσεις που θέλουν νέα ματιά (αντίφαση / νεότερο εύρημα / παλιός κανόνας)', 'decisions'],
  ['not-ready', 'Εγκεκριμένα που δεν περνούν τον τελικό έλεγχο', 'export'],
  // (8/12 Product Intelligence) what the program understood of each product (lib/identity.understand), the brands it
  // discovered (brands.discover) and the subcategories the products wait for (catstructure.newCategories)
  ['pi-poor', 'Δεν κατανοήθηκαν: δεν φαίνεται τι είναι, ποιας μάρκας ή ποιο μοντέλο', 'understand'],
  ['pi-brand-unknown', 'Άγνωστη μάρκα (κενό πεδίο, καμία ένδειξη)', 'understand'],
  ['pi-brand-suspect', 'Πιθανώς λάθος μάρκα (τίτλος / πεδίο / άλλο site διαφωνούν)', 'understand'],
  ['pi-conflict', 'Αντιφάσεις στα στοιχεία (χρώμα, μέγεθος, κωδικός, μάρκα)', 'understand'],
  ['pi-desc-vague', 'Κακή ή αόριστη περιγραφή (χωρίς χαρακτηριστικά)', 'understand'],
  ['pi-spec-missing', 'Λείπουν τεχνικά χαρακτηριστικά που γράφουν τα ίδια προϊόντα', 'understand'],
  ['pi-brand-find', 'Ευρήματα μαρκών για απόφαση (άγνωστες, γραφές, σειρές, κατασκευαστές)', 'understand'],
  ['cat-new', 'Υποψήφιες νέες υποκατηγορίες (≥2 προϊόντα)', 'cats'],
];
const LABEL = Object.fromEntries(METRICS.map(([id, l]) => [id, l]));
const AREA = { understand: 'Κατανόηση προϊόντων', brands: 'Μάρκες', cats: 'Κατηγορίες', identity: 'Ταυτότητα', variants: 'Παραλλαγές', photos: 'Φωτογραφίες', content: 'Περιεχόμενο', sites: 'Δύο sites', decisions: 'Εγκρίσεις', export: 'Εξαγωγή' };

/** One measurement → { at, total, read: { sf, st }, metrics: { id: { n, items: [{ site, id, name, text }] } } } */
function measure() {
  const catalog = require('./catalog');
  const fixes = require('./fixes');
  const CS = require('./catstructure');
  const VA = require('./variantaudit');
  const m = Object.fromEntries(METRICS.map(([id]) => [id, { n: 0, items: [] }]));
  const put = (id, site, p, text) => { const x = m[id]; x.n++; if (x.items.length < 400) x.items.push({ site, id: p.id, name: p.name || ('#' + p.id), text: text || '' }); };
  let total = 0;
  const read = {};
  for (const site of catalog.SITES) {
    const cat = catalog.load(site);
    read[site] = cat.syncedAt || null;
    if (!cat.syncedAt) continue;
    const prods = cat.products.filter((p) => p.type !== 'variation');
    total += prods.length;
    for (const p of prods) {
      if (!p.brand) put('no-brand', site, p);
      const imgs = (p.images || []).length;
      if (!imgs) put('no-photo', site, p); else if (imgs === 1) put('one-photo', site, p);
      const dt = U.collapse(String(p.desc || '').replace(/<[^>]+>/g, ' '));
      if (dt.length < 80) put('desc-weak', site, p, dt ? `${dt.length} χαρακτήρες` : 'χωρίς περιγραφή');
    }
    // categories
    try {
      const A = CS.audit(site);
      const map = { none: 'cat-none', general: 'cat-general', 'parent-only': 'cat-parent', 'wrong-brand': 'cat-wrong-brand', 'brand-sub': 'cat-brand-sub', 'brand-new': 'cat-brand-sub', unlike: 'cat-unlike', 'dup-cat': 'cat-dup' };
      for (const [k, list] of Object.entries(A.items)) if (k !== 'dup-cat') for (const x of list) put(map[k], site, x, x.text);
    } catch (e) { m['cat-none'].error = e.message; }
    // (9/12) the same category twice / names that look alike (lib/catmerge.js): the products that wait to be moved
    try {
      for (const g of require('./catmerge').groups(site)) {
        if (g.status !== 'todo') continue;
        for (const o of g.others) { const many = o.acts.find((a) => a.do === 'many'); for (const q of (many && many.items) || []) put('cat-dup', site, q, `${g.sure ? 'Ίδια κατηγορία' : 'Πιθανώς ίδια'}: «${o.name}» → «${g.keep.name}» (${g.parent})`); }
      }
    } catch (e) { m['cat-dup'].error = e.message; }
    // the categories the comparable products have (lib/catpredict.js), and the gaps of the dimensions
    try {
      const CP = require('./catpredict');
      const sc = CP.scan(site);
      for (const x of sc.items) put('cat-add', site, { id: x.pid, name: x.name }, `${x.kind === 'primary' ? 'Πρώτη' : x.kind === 'move' ? 'Μετακίνηση' : 'Και'}: «${x.path}» (${x.pct}%, ${x.n}/${x.N})`);
      for (const g of CP.gaps(site)) for (const q of g.products) put('cat-gap', site, q, `«${g.parent}» χωρίς «${g.value}» (${g.n} προϊόντα)`);
    } catch (e) { m['cat-add'].error = e.message; }
    // variations and duplicates
    try {
      const V = VA.audit(site);
      for (const x of V.issues) {
        const id = ['dup-sku', 'dup-ean', 'dup-title'].includes(x.kind) ? 'dup' : x.kind === 'bad-ean' ? 'bad-ean' : x.level === 'crit' ? 'var-crit' : 'var-info';
        put(id, site, x, x.text);
      }
    } catch (e) { m.dup.error = e.message; }
  }
  // the brand registry: spellings of one brand, and brand fields proven wrong
  try {
    const A = require('./brands').audit();
    for (const g of A.groups) {
      if (g.status === 'distinct') continue;
      for (const f of g.fix) for (const x of f.pids) {
        const [site, id] = x.k.split(':');
        if (!(g.status !== 'candidate' || (x.title && g.likeness === 'spelling'))) continue;
        const p = require('./catalog').byId(site).get(Number(id));
        if (p) put('brand-dup', site, p, `«${f.from}» → «${f.to}» (${g.status === 'candidate' ? 'ο τίτλος του γράφει ' + f.to : 'μητρώο μαρκών'})`);
      }
    }
    for (const w of A.wrong) put('brand-wrong', w.site, { id: w.id, name: w.name }, `${w.filed} → ${w.said}: ${w.proofs.join(' · ')}`);
    m['brand-dup'].groups = A.groups.length;
  } catch (e) { m['brand-dup'].error = e.message; }
  // the brand field against the title, and the brands the program wrote into titles that now prove wrong
  try {
    const checks = require('./checks');
    const ix = checks.brandIndex();
    for (const site of catalog.SITES) {
      if (!read[site]) continue;
      for (const c of checks.brandConflicts(site)) put('brand-conflict', site, c.p, `Στο site: ${c.filed} · ο τίτλος γράφει: ${c.said} — διόρθωσε τη μάρκα στο WooCommerce`);
    }
    const seen = new Set();
    for (const r of require('./decisionlog').recent({ field: 'name', n: 1000 }) || []) {
      const k = r.site + ':' + r.pid;
      if (seen.has(k) || !['approved', 'exported'].includes(r.status) || !r.from || !r.to) continue;
      seen.add(k);
      const p = catalog.byId(r.site).get(Number(r.pid));
      if (!p || !p.brand) continue;
      const b = String(p.brand).toUpperCase();
      // the program put the filed brand in, and the title before already said another brand → the brand added is wrong
      if (String(r.to).toUpperCase().includes(b) && !String(r.from).toUpperCase().includes(b)) {
        const v = checks.brandToAdd(String(r.from).toUpperCase(), Object.assign({}, p, { brandSource: p.brandSource || 'brands' }), ix);
        if (v && v.conflict) put('brand-added-wrong', r.site, p, `Πριν: «${r.from}» · μπήκε: ${p.brand}, ενώ ο τίτλος έγραφε ${v.conflict} — Ιστορικό προϊόντος → «Επαναφορά»`);
      }
    }
  } catch (e) { m['brand-conflict'].error = e.message; }
  // the two sites side by side (the same product linked on both)
  try {
    const L = catalog.links();
    const sf = catalog.byId('sf'), st = catalog.byId('st');
    for (const [a, b] of L.sfToSt) {
      const p = sf.get(a), q = st.get(b);
      if (!p || !q) continue;
      const d = [];
      if (U.foldKey(p.brand || '') !== U.foldKey(q.brand || '') && p.brand && q.brand) d.push(`μάρκα ${p.brand} / ${q.brand}`);
      if (p.sku && q.sku && U.normSku(p.sku) !== U.normSku(q.sku)) d.push(`κωδικός ${p.sku} / ${q.sku}`);
      if (p.ean && q.ean && String(p.ean) !== String(q.ean)) d.push(`EAN ${p.ean} / ${q.ean}`);
      if (U.foldKey(p.name) !== U.foldKey(q.name)) d.push('τίτλος');
      if (d.length) put('twin-diff', 'sf', p, d.join(' · '));
    }
  } catch (e) { m['twin-diff'].error = e.message; }
  // the proposals and decisions
  try {
    for (const c of fixes.compute().items) {
      const p = { id: c.pid, name: c.name };
      if (c.status === 'pending' && c.field === 'name') put('title-fix', c.site, p, String(c.to));
      if (c.status === 'pending' && c.field === 'images') put('photo-pending', c.site, p);
      if ((c.status === 'pending' && (c.prior && c.prior.status !== 'rejected' || c.oldRule)) || ((c.status === 'approved' || c.status === 'exported') && c.review)) put('recheck', c.site, p, c.label + (c.review ? ': νεότερο εύρημα' : c.oldRule ? ': παλιός κανόνας' : ': αντίφαση'));
    }
    for (const site of catalog.SITES) { const g = fixes.exportGate(site); for (const x of g.blocked.concat(g.held)) put('not-ready', site, { id: x.pid, name: x.name }, `${x.label}: ${x.why}`); }
  } catch (e) { m.recheck.error = e.message; }
  return { at: U.nowIso(), total, read, metrics: m };
}

/**
 * (8/12) The understanding of every product — a generator (it pauses: the screens keep answering) that fills the
 * «Κατανόηση» figures of a measurement. Nothing is searched, nothing is changed; the AI is not asked.
 */
function* understandGen(r) {
  const catalog = require('./catalog');
  const I = require('./identity');
  const m = r.metrics;
  const put = (id, site, p, text) => { const x = m[id]; if (!x) return; x.n++; if (x.items.length < 400) x.items.push({ site, id: p.id, name: p.name || ('#' + p.id), text: text || '' }); };
  let L = null;
  try { L = I.lexicon(); } catch (e) { m['pi-poor'].error = e.message; return; }
  // (9/12) how many products of each site the program understands — the bar of the Κέντρο εργασιών
  r.levels = {};
  yield;
  for (const site of catalog.SITES) {
    if (!r.read[site]) continue;
    let K = null;
    try { K = I.kindReader(site); I.specStats(site, { build: true }); } catch (e) { m['pi-poor'].error = e.message; continue; }
    yield;
    let i = 0;
    for (const p of catalog.load(site).products) {
      if (p.type === 'variation') continue;
      let u;
      try { u = I.understand(p, site, { lexicon: L, kinds: K, cats: false, acts: false }); } catch (e) { m['pi-poor'].error = e.message; continue; }
      const F = (f) => u.fields.find((x) => x.field === f) || {};
      const lv = r.levels[site] || (r.levels[site] = { good: 0, partial: 0, poor: 0 });
      lv[u.level] = (lv[u.level] || 0) + 1;
      if (u.level === 'poor') put('pi-poor', site, p, u.missing.map((x) => x.text).join(' '));
      if (!F('brand').value) put('pi-brand-unknown', site, p, (u.missing.find((x) => x.field === 'brand') || {}).why || '');
      else if (F('brand').status === 'conflict') put('pi-brand-suspect', site, p, (u.conflicts.find((c) => c.field === 'brand') || {}).text || F('brand').how);
      if (u.conflicts.length) put('pi-conflict', site, p, u.conflicts.map((c) => c.text).join(' · '));
      if (u.description && ['vague', 'short', 'none'].includes(u.description.level)) put('pi-desc-vague', site, p, u.description.text);
      if ((u.specGap || []).length) put('pi-spec-missing', site, p, 'Λείπουν: ' + u.specGap.slice(0, 5).map((w) => `${w.label} (${w.pct}%)`).join(', '));
      if (++i % 100 === 0) yield;
    }
  }
  // the brands found, as findings (one line each: its first product opens)
  try {
    const D = require('./brands').discover();
    yield;
    for (const sec of D.sections) for (const x of sec.items) {
      if (['titleOnly', 'compat'].includes(sec.id)) continue; // (counted per product above / a note, not a decision)
      if (x.status !== 'candidate') continue;
      const e = x.examples[0] || {};
      put('pi-brand-find', e.site || 'sf', { id: e.id || 0, name: `${sec.label}: ${x.name}` }, `${x.n} προϊόντα · ${x.proof.slice(0, 2).join(' · ')}`);
    }
  } catch (e) { m['pi-brand-find'].error = e.message; }
  // the subcategories the products wait for (≥2 products; one product = a provisional idea, not counted)
  try {
    const CS = require('./catstructure');
    for (const site of catalog.SITES) {
      if (!r.read[site]) continue;
      for (const x of CS.newCategories(site)) {
        if (x.certainty && x.certainty.provisional) continue;
        const q = (x.products || [])[0] || {};
        put('cat-new', site, { id: q.id || 0, name: `«${x.path}» (${x.n} προϊόντα)` }, `${x.certainty ? x.certainty.label + ' · ' : ''}${x.why}`);
      }
      yield;
    }
  } catch (e) { m['cat-new'].error = e.message; }
}
/** A measurement with the understanding, in slices (the job of «Νέα μέτρηση»). */
async function runFull() {
  const r = measure();
  await require('./bg').drain(understandGen(r));
  return save(r);
}

/** A measurement, kept (numbers only in the history; the lists of the last one only). */
function run() {
  const r = measure();
  require('./bg').drainSync(understandGen(r));
  return save(r);
}
function save(r) {
  // (30/11 §6) the trust of the whole catalog and the person's grouped tasks, measured in the same pass
  try { store.write('catalog-trust', Object.assign({ measured: true }, require('./evidence').catalogView())); } catch (e) { console.error('catalog trust:', e.message); }
  const nums = Object.fromEntries(Object.entries(r.metrics).map(([id, x]) => [id, x.error ? null : x.n]));
  store.update(KEY, { history: [] }, (d) => { d.history = (d.history || []).concat([{ at: r.at, total: r.total, read: r.read, nums, levels: r.levels || null }]).slice(-KEEP); d.last = r; return d; });
  return view();
}
/** The last measurement compared with the one before → what the page shows. */
function view() {
  const d = store.read(KEY, null) || { history: [] };
  const h = d.history || [];
  const cur = h[h.length - 1], prev = h[h.length - 2];
  if (!cur) return { measured: false, metrics: [], areas: AREA, history: [] };
  const metrics = METRICS.map(([id, label, area]) => {
    const n = cur.nums[id];
    const before = prev ? prev.nums[id] : undefined;
    const pct = cur.total ? Math.round((1000 * (n || 0)) / cur.total) / 10 : 0;
    // (comparable only when both were measured and the catalogs were read both times)
    const trend = n == null ? 'unknown' : before == null || !prev ? 'none' : n < before ? 'better' : n > before ? 'worse' : 'same';
    return { id, label, area, n, pct, before: before == null ? null : before, trend, error: d.last && d.last.metrics[id] && d.last.metrics[id].error ? d.last.metrics[id].error : '' };
  });
  return { measured: true, at: cur.at, prevAt: prev ? prev.at : null, total: cur.total, read: cur.read, metrics, areas: AREA, priority: priority(metrics), levels: levelsOf(cur), levelsBefore: prev ? levelsOf(prev) : null, history: h.slice(-20).map((x) => ({ at: x.at, total: x.total, nums: x.nums })) };
}
/** (9/12) the understanding of the catalog, per site and in all: Κατανοητά / Μερικώς / Δεν κατανοήθηκαν (+ %). */
function levelsOf(x) {
  if (!x || !x.levels) return null;
  const sum = { good: 0, partial: 0, poor: 0 };
  const sites = {};
  for (const [site, l] of Object.entries(x.levels)) {
    const n = (l.good || 0) + (l.partial || 0) + (l.poor || 0);
    sites[site] = Object.assign({}, l, { total: n, pct: n ? Math.round((1000 * (l.good || 0)) / n) / 10 : 0 });
    for (const k of Object.keys(sum)) sum[k] += l[k] || 0;
  }
  const n = sum.good + sum.partial + sum.poor;
  return Object.assign(sum, { total: n, pct: n ? Math.round((1000 * sum.good) / n) / 10 : 0, sites, at: x.at });
}
/** (9/12 «θέλω να δουλεύουν αυτόματα») the measurement is due by itself once a day. */
function due(hours) {
  const d = store.read(KEY, null) || {};
  const h = d.history || [];
  const cur = h[h.length - 1];
  return !cur || Date.now() - Date.parse(cur.at || 0) > (hours || 24) * 36e5;
}
/**
 * (8/12 §6) «Τι να κάνω πρώτα»: the figures in the order a person should take them — what is WRONG first (a wrong
 * brand, contradictions, another brand's category), then what is unknown, then what is missing — each with why and
 * where it is done. Only figures above zero.
 */
const PRIORITY = [
  ['brand-wrong', 'Η μάρκα στο site είναι λάθος: το Google και τα φίλτρα δείχνουν άλλη εταιρεία.', 'Διορθώσεις → Μάρκα'],
  ['pi-brand-suspect', 'Τίτλος, πεδίο ή το άλλο site λένε άλλη μάρκα: κάποιο από τα δύο είναι λάθος.', 'Άνοιξε το προϊόν → Κατανόηση'],
  ['cat-wrong-brand', 'Σε κατηγορία άλλης μάρκας: ο πελάτης το βρίσκει στο λάθος σημείο.', 'Διορθώσεις → Κατηγορίες'],
  ['pi-conflict', 'Δύο στοιχεία λένε άλλο πράγμα: το πρόγραμμα δεν διαλέγει μόνο του.', 'Άνοιξε το προϊόν → Κατανόηση'],
  ['pi-poor', 'Δεν φαίνεται τι είναι: ούτε η έρευνα ούτε οι κατηγορίες δουλεύουν σωστά.', 'Τίτλος: ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ'],
  ['pi-brand-find', 'Μάρκες που ανακαλύφθηκαν ή γράφονται αλλιώς: μία απόφαση διορθώνει πολλά προϊόντα.', 'Ανακάλυψη μαρκών (παρακάτω)'],
  ['pi-brand-unknown', 'Χωρίς μάρκα δεν γίνεται σωστή έρευνα τιμών ούτε κατηγορία μάρκας.', 'Έρευνα internet / πεδίο μάρκας'],
  ['cat-parent', 'Μόνο σε γονική κατηγορία: χάνεται μέσα σε πολλά άλλα.', 'Διορθώσεις → Κατηγορίες'],
  ['cat-dup', 'Η ίδια κατηγορία δύο φορές: ο πελάτης βλέπει τα μισά προϊόντα σε κάθε μία.', 'Ενοποίηση κατηγοριών (παρακάτω)'],
  ['cat-new', 'Προϊόντα του ίδιου είδους χωρίς δική τους υποκατηγορία.', 'Νέες υποκατηγορίες (παρακάτω) → WooCommerce'],
  ['cat-add', 'Λείπει κατηγορία που έχουν τα ίδια προϊόντα.', 'Διορθώσεις → Κατηγορίες'],
  ['pi-desc-vague', 'Περιγραφή χωρίς χαρακτηριστικά: ο πελάτης δεν ξέρει τι αγοράζει.', 'Διορθώσεις → Περιγραφή'],
  ['pi-spec-missing', 'Λείπουν τεχνικά που γράφουν τα ίδια προϊόντα.', 'Περιγραφή'],
];
// (8/12 «να πράττει») the button of each figure: where the work is done, opened already filtered — or the work started
// (9/12 «δεν θέλω να με πετάει μπαμ στις διορθώσεις») first: the products with their proposals, decided RIGHT HERE (Ναι /
// Όχι in a window over the page); the Διορθώσεις stay one click away, as a second way
const fixesOf = (field, label) => ({ do: 'go', view: 'fixes', params: { field }, label: label || 'Στις Διορθώσεις', ghost: true });
const listOf = { do: 'list', label: 'Δες και αποφάσισε εδώ', primary: true };
const PRIO_ACTS = {
  'brand-wrong': [listOf, fixesOf('brand')],
  'pi-brand-suspect': [listOf],
  'cat-wrong-brand': [listOf, fixesOf('cats')],
  'pi-conflict': [listOf],
  'pi-poor': [listOf],
  'pi-brand-find': [{ do: 'panel', panel: 'brands', label: 'Άνοιξε τις Μάρκες', primary: true }],
  'pi-brand-unknown': [listOf, { do: 'research-metric', id: 'pi-brand-unknown', label: 'Έρευνα internet για αυτά' }],
  'cat-parent': [listOf, fixesOf('cats')],
  'cat-new': [{ do: 'panel', panel: 'newcats', label: 'Άνοιξε τις Νέες υποκατηγορίες', primary: true }],
  'cat-dup': [{ do: 'panel', panel: 'merge', label: 'Άνοιξε την Ενοποίηση κατηγοριών', primary: true }],
  'cat-add': [listOf, fixesOf('cats')],
  'pi-desc-vague': [listOf, fixesOf('desc')],
  'pi-spec-missing': [listOf],
};
function priority(metrics) {
  const by = new Map((metrics || []).map((x) => [x.id, x]));
  return PRIORITY.map(([id, why, where], i) => ({ id, rank: i + 1, label: LABEL[id] || id, n: (by.get(id) || {}).n || 0, why, where, acts: PRIO_ACTS[id] || [listOf] })).filter((x) => x.n > 0);
}
// (9/12 «δεν θέλω να με πετάει μπαμ στις διορθώσεις — να κάνω ενέργεια από εδώ») the field each figure is about: the
// list of a figure carries, per product, the ready proposals of that field (Ναι / Όχι right there) and the approvals
// waiting for the file (Αναίρεση) — the same approvals as the Διορθώσεις, nothing else
const FIELD_OF = {
  'no-brand': 'brand', 'brand-conflict': 'brand', 'brand-dup': 'brand', 'brand-wrong': 'brand', 'brand-added-wrong': 'name', 'pi-brand-unknown': 'brand', 'pi-brand-suspect': 'brand',
  'cat-none': 'cats', 'cat-general': 'cats', 'cat-parent': 'cats', 'cat-wrong-brand': 'cats', 'cat-brand-sub': 'cats', 'cat-unlike': 'cats', 'cat-dup': 'cats', 'cat-add': 'cats', 'cat-gap': 'cats', 'cat-new': 'cats',
  'bad-ean': 'gtin', 'title-fix': 'name', 'no-photo': 'images', 'one-photo': 'images', 'photo-pending': 'images', 'desc-weak': 'desc', 'pi-desc-vague': 'desc', 'pi-spec-missing': 'desc',
};
const EDIT_LABEL = { brand: 'Γράψε τη μάρκα', cats: 'Διάλεξε κατηγορία', name: 'Διόρθωσε τον τίτλο', desc: 'Γράψε περιγραφή', gtin: 'Γράψε το EAN' };
function withActs(list, id) {
  const field = FIELD_OF[id] || '';
  let all = [];
  try { all = require('./fixes').compute().items; } catch (_) { all = []; }
  const by = new Map();
  for (const c of all) { if (field && c.field !== field) continue; const k = c.site + ':' + c.pid; (by.get(k) || by.set(k, []).get(k)).push(c); }
  const toText = (c) => (typeof c.to === 'string' ? c.to : c.to && c.to.path ? c.to.path : c.to && c.to.html ? 'νέα περιγραφή (άνοιξε το προϊόν για να τη διαβάσεις)' : Array.isArray(c.to) ? `${c.to.length} φωτογραφίες` : '');
  const fromText = (c) => (typeof c.from === 'string' ? c.from : c.from && c.from.path ? c.from.path : '');
  return list.map((it) => {
    const cs = it.id ? by.get(it.site + ':' + it.id) || [] : [];
    const pend = cs.filter((c) => c.status === 'pending').sort((a, b) => (b.confidence || 0) - (a.confidence || 0)).slice(0, 3);
    const appr = cs.filter((c) => c.status === 'approved').slice(0, 2);
    const fixes = pend.map((c) => ({ id: c.id, field: c.field, label: c.label || c.field, confidence: c.confidence || 0, from: fromText(c).slice(0, 160), to: toText(c).slice(0, 200), why: String(c.why || c.reason || '').slice(0, 200), certainty: c.certainty ? c.certainty.label || '' : '' }));
    const acts = [];
    for (const c of pend.slice(0, 1)) acts.push({ do: 'fix', id: c.id, label: `Ναι, έγκριση (${c.confidence || 0}%)`, show: toText(c).slice(0, 120), primary: true });
    for (const c of appr) acts.push({ do: 'undo', ids: [c.id], label: 'Εγκρίθηκε — Αναίρεση', ghost: true });
    if (!pend.length && !appr.length && it.id) {
      if (EDIT_LABEL[field]) acts.push({ do: 'edit', field, value: field === 'brand' ? '' : undefined, label: EDIT_LABEL[field] });
      if (['brand', 'gtin', 'images'].includes(field) || /^pi-/.test(id)) acts.push({ do: 'research', label: 'Έρευνα internet' });
      if (field === 'desc') acts.push({ do: 'aidesc', label: 'Περιγραφή με AI' });
    }
    return Object.assign({}, it, { fixes, approved: appr.length, acts });
  });
}
/** The products behind a figure (of the last measurement), each with what can be done for it right here. */
function items(id, site, o) {
  const d = store.read(KEY, null) || {};
  const x = d.last && d.last.metrics[id];
  if (!x) return { id, label: LABEL[id] || id, n: 0, items: [] };
  let list = x.items.filter((i) => !site || i.site === site);
  if (o && o.acts) list = withActs(list.slice(0, 200), id);
  const field = FIELD_OF[id] || '';
  return { id, label: LABEL[id] || id, n: x.n, items: list, shown: x.items.length, field, ready: list.filter((i) => (i.fixes || []).length).length };
}

module.exports = { measure, run, runFull, view, items, priority, levelsOf, due, METRICS, KEY };
