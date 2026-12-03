'use strict';
// SF Κέντρο — ΚΑΤΑΝΟΗΣΗ ΚΑΤΑΣΤΗΜΑΤΩΝ (2/12): τι έχει μάθει το πρόγραμμα για κάθε δικό μας site, χωριστά.
//
// analyze(site) → ένα «στιγμιότυπο» της γνώσης, από τον κατάλογο που διαβάστηκε από το site (WooCommerce Store API):
//   σύνολα · δομή (απλά / μεταβλητά / παραλλαγές, πού μπαίνει η μάρκα, ιδιότητες και όροι, κωδικοί, EAN, φωτογραφίες)
//   · δέντρο κατηγοριών · μητρώο μαρκών του site (κανονική ονομασία, γραφές, πλήθος, σχέση με το μητρώο, αντιφάσεις)
//   · πώς γράφονται οι τίτλοι · τι μένει άγνωστο. Κάθε site μόνο του: ένας κανόνας του ενός δεν «ισχύει» στο άλλο.
// Κάθε ανάλυση φυλάγεται (store `site-profile-<site>`) και η ΔΙΑΦΟΡΑ από την προηγούμενη γράφεται στο ιστορικό
// (`site-profile-hist-<site>`): νέες / χαμένες κατηγορίες, μάρκες, ιδιότητες. Μόνο ανάγνωση: τίποτα δεν αλλάζει στα sites.
const store = require('./store');
const U = require('./util');

const KEY = (site) => 'site-profile-' + site;
const HIST = (site) => 'site-profile-hist-' + site;
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const tick = () => new Promise((r) => setImmediate(r));

/** The analysis of one site (a background job gives job for progress). → the snapshot */
async function analyze(site, job) {
  const catalog = require('./catalog'), M = require('./market'), B = require('./brands'), I = require('./identity');
  const cat = catalog.load(site);
  if (!cat || !cat.syncedAt) throw new Error('Δεν έχει διαβαστεί ακόμα ο κατάλογος του site (Ανάγνωση από τα sites).');
  const all = cat.products || [];
  const prods = all.filter((p) => p.type !== 'variation');
  const vars = all.filter((p) => p.type === 'variation');
  const prog = (d, t, m) => { if (job) { job.done = d; job.total = t; job.msg = m; } };
  prog(0, prods.length, 'Δομή και κατηγορίες…');
  // ---- categories: the tree, with the products of each (own and with the children)
  const cats = (cat.categories || []).map((c) => ({ id: c.id, name: U.decodeEntities(c.name || ''), parent: c.parent || 0, slug: c.slug || '', count: 0, brands: {}, attrs: {}, kinds: {}, missing: { brand: 0, sku: 0, ean: 0, images: 0 }, variable: 0, conflicts: 0 }));
  const byId = new Map(cats.map((c) => [c.id, c]));
  // ---- the products, one by one (identity), in slices: the program never stops for it
  const brands = new Map(); // canon → { canon, names: Map(field spelling → n), n, registry, status, conflicts, sample: [] }
  const attrs = new Map(); // name → { name, taxonomy, products, variation, terms: Map }
  const T = { products: prods.length, variable: 0, simple: 0, variations: vars.length, withSku: 0, skuDup: 0, withEan: 0, eanValid: 0, withImages: 0, images: 0, webp: 0,
    brandField: 0, brandTax: 0, brandAttr: 0, brandUnknown: 0, brandConflict: 0, brandHouse: 0, brandTitleOnly: 0, attrsUsed: 0,
    titleKindFirst: 0, titleCaps: 0, titleCode: 0, titleSize: 0, titleColour: 0, noCategory: 0, insufficient: 0 };
  const skuSeen = new Map();
  const issues = [];
  for (let i = 0; i < prods.length; i++) {
    const p = prods[i];
    if (i % 300 === 0) { prog(i, prods.length, `Προϊόντα ${i}/${prods.length}…`); await tick(); }
    if (p.type === 'variable') T.variable++; else T.simple++;
    const id = I.identityOf(p, site, { variations: false });
    // brand
    const br = id.brand;
    if (p.brand) T.brandField++;
    if (p.brandSource === 'brands') T.brandTax++; else if (p.brandSource && p.brandSource !== 'brands') T.brandAttr++;
    if (br.status === 'unknown') T.brandUnknown++;
    if (br.status === 'conflict') { T.brandConflict++; if (issues.length < 400) issues.push({ kind: 'brand', id: p.id, name: p.name, text: br.how[br.how.length - 1] || '' }); }
    if (p.brand && B.HOUSE.test(B.sq(p.brand))) T.brandHouse++;
    if (!p.brand && br.canon) T.brandTitleOnly++;
    if (br.canon || p.brand) {
      const k = br.canon || B.canon(p.brand);
      const e = brands.get(k) || brands.set(k, { canon: k, names: new Map(), n: 0, registry: br.registry ? { rel: br.registry.rel, sources: br.registry.sources, site: br.registry.site, maker: br.registry.maker, note: br.registry.note, conf: br.registry.conf } : null, status: {}, conflicts: 0, fieldless: 0, sample: [], cats: new Map() }).get(k);
      e.n++;
      const sp = p.brand ? U.collapse(String(p.brand)).toUpperCase() : '(μόνο στον τίτλο)';
      e.names.set(sp, (e.names.get(sp) || 0) + 1);
      e.status[br.status] = (e.status[br.status] || 0) + 1;
      if (br.status === 'conflict') e.conflicts++;
      if (!p.brand) e.fieldless++;
      if (e.sample.length < 8) e.sample.push({ id: p.id, name: p.name });
      for (const cid of p.cats || []) e.cats.set(cid, (e.cats.get(cid) || 0) + 1);
    }
    // codes, EAN, images
    if (p.sku) { T.withSku++; const k = U.normSku(p.sku); skuSeen.set(k, (skuSeen.get(k) || 0) + 1); }
    if (p.ean) { T.withEan++; if (M.gtinOf(p.ean)) T.eanValid++; }
    const imgs = p.images || [];
    if (imgs.length) T.withImages++;
    T.images += imgs.length;
    T.webp += imgs.filter((u) => /\.webp(\?|$)/i.test(u)).length;
    // attributes
    if ((p.attrs || []).length) T.attrsUsed++;
    for (const a of p.attrs || []) {
      const k = String(a.name || '').toUpperCase();
      const e = attrs.get(k) || attrs.set(k, { name: a.name, taxonomy: a.taxonomy || '', products: 0, variation: 0, terms: new Map() }).get(k);
      e.products++; if (a.variation) e.variation++;
      for (const t of (a.terms || []).slice(0, 40)) e.terms.set(t, (e.terms.get(t) || 0) + 1);
    }
    // the titles
    const f = id.facts;
    const val = (x) => (f.find((y) => y.field === x) || {});
    if (val('kind').value) T.titleKindFirst++;
    if (p.name && p.name === p.name.toUpperCase()) T.titleCaps++;
    if (val('titleCode').value) T.titleCode++;
    if (val('size').source === 'τίτλος') T.titleSize++;
    if (val('colour').value) T.titleColour++;
    if (id.unknown.length >= 4) T.insufficient++;
    // categories
    if (!(p.cats || []).length) T.noCategory++;
    for (const cid of p.cats || []) {
      const c = byId.get(cid); if (!c) continue;
      c.count++;
      if (p.type === 'variable') c.variable++;
      if (br.canon) c.brands[br.canon] = (c.brands[br.canon] || 0) + 1;
      if (id.facts.find((y) => y.field === 'kind').value) { const kd = id.facts.find((y) => y.field === 'kind').value; c.kinds[kd] = (c.kinds[kd] || 0) + 1; }
      for (const a of p.attrs || []) c.attrs[a.name] = (c.attrs[a.name] || 0) + 1;
      if (br.status === 'unknown') c.missing.brand++;
      if (!p.sku) c.missing.sku++;
      if (!p.ean) c.missing.ean++;
      if (!imgs.length) c.missing.images++;
      if (br.status === 'conflict') c.conflicts++;
    }
  }
  T.skuDup = [...skuSeen.values()].filter((n) => n > 1).length;
  prog(prods.length, prods.length, 'Σύνοψη…');
  // ---- the tree: parents, depth, totals with the children
  const kids = new Map();
  for (const c of cats) { const a = kids.get(c.parent) || kids.set(c.parent, []).get(c.parent); a.push(c.id); }
  const depthOf = (c, d = 0) => (c.parent && byId.get(c.parent) && d < 12 ? depthOf(byId.get(c.parent), d + 1) : d);
  const totalOf = (id, seen = new Set()) => { if (seen.has(id)) return 0; seen.add(id); const c = byId.get(id); return (c ? c.count : 0) + (kids.get(id) || []).reduce((s, k) => s + totalOf(k, seen), 0); };
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, n: v }));
  const tree = cats.map((c) => ({ id: c.id, name: c.name, parent: c.parent, depth: depthOf(c), own: c.count, total: totalOf(c.id), children: (kids.get(c.id) || []).length,
    brands: top(c.brands, 6), kinds: top(c.kinds, 4), attrs: top(c.attrs, 6), variable: c.variable, conflicts: c.conflicts,
    missing: { brand: pct(c.missing.brand, c.count), sku: pct(c.missing.sku, c.count), ean: pct(c.missing.ean, c.count), images: pct(c.missing.images, c.count) } }));
  // ---- the brands of the site: canonical, spellings, products, the registry, conflicts; to look at / likely wrong
  const bl = [...brands.values()].map((e) => ({ canon: e.canon, n: e.n, names: [...e.names].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n), registry: e.registry, status: e.status, conflicts: e.conflicts, fieldless: e.fieldless, sample: e.sample,
    cats: [...e.cats].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, n]) => ({ name: (byId.get(id) || {}).name || String(id), n })) })).sort((a, b) => b.n - a.n);
  let wrong = [];
  try { wrong = B.audit().wrong.filter((w) => w.site === site).slice(0, 200).map((w) => ({ id: w.id, name: w.name, filed: w.filed, said: w.said, conf: w.conf, why: w.why })); } catch (_) { wrong = []; }
  const isHouse = (x) => B.HOUSE.test(B.sq(x.canon));
  for (const x of bl) if (isHouse(x)) x.house = true;
  const investigate = bl.filter((x) => !x.registry && !x.house && x.n >= 3).slice(0, 120).map((x) => ({ canon: x.canon, n: x.n, why: 'Δεν είναι στο μητρώο μαρκών: καμία επιβεβαιωμένη πηγή για το ποια εταιρεία είναι.' }))
    .concat(bl.filter((x) => !x.house && x.names.filter((y) => y.name !== '(μόνο στον τίτλο)').length > 1).slice(0, 60).map((x) => ({ canon: x.canon, n: x.n, why: `Γράφεται με ${x.names.length} τρόπους: ${x.names.slice(0, 4).map((y) => y.name).join(' / ')}` })));
  // ---- attributes, with what they are used for
  const al = [...attrs.values()].map((a) => ({ name: a.name, taxonomy: a.taxonomy, products: a.products, variation: a.variation, terms: a.terms.size, top: [...a.terms].sort((x, y) => y[1] - x[1]).slice(0, 10).map(([t, n]) => ({ t, n })),
    use: /χρωμ|χρώμ|colou?r/i.test(a.name) ? 'χρώμα' : /μέγεθ|μεγεθ|size|νούμερ/i.test(a.name) ? 'μέγεθος' : /μαρκ|brand/i.test(a.name) ? 'μάρκα' : '' })).sort((a, b) => b.products - a.products);
  // ---- what it learned about the way THIS site is organised (rules of the site, measured — never copied to the other)
  const n = T.products;
  const learned = [
    { k: 'titles', text: `Οι τίτλοι ξεκινούν με το ΕΙΔΟΣ στα ελληνικά: ${pct(T.titleKindFirst, n)}% · σε κεφαλαία: ${pct(T.titleCaps, n)}% · με κωδικό μέσα: ${pct(T.titleCode, n)}% · με μέγεθος μέσα: ${pct(T.titleSize, n)}% · με χρώμα: ${pct(T.titleColour, n)}%.` },
    { k: 'brand', text: T.brandTax ? `Η μάρκα μπαίνει στην ταξινομία «Brands» (${pct(T.brandTax, n)}% των προϊόντων)${T.brandAttr ? `, αλλού ως ιδιότητα (${pct(T.brandAttr, n)}%)` : ''}.` : T.brandAttr ? `Η μάρκα μπαίνει ως ιδιότητα (${pct(T.brandAttr, n)}%).` : 'Δεν βρέθηκε συστηματικό πεδίο μάρκας: η μάρκα διαβάζεται από τον τίτλο.' },
    { k: 'variants', text: `${fmtN(T.variable)} μεταβλητά προϊόντα· οι παραλλαγές δένονται με τις ιδιότητες: ${al.filter((a) => a.variation).slice(0, 5).map((a) => `${a.name}${a.use ? ' (' + a.use + ')' : ''}`).join(', ') || '—'}.` },
    { k: 'codes', text: `Κωδικός (SKU) σε ${pct(T.withSku, n)}% · ίδιος κωδικός σε >1 προϊόν: ${fmtN(T.skuDup)} κωδικοί · EAN σε ${pct(T.withEan, n)}% (έγκυρα ${pct(T.eanValid, T.withEan)}%).` },
    { k: 'images', text: `Φωτογραφίες: ${pct(T.withImages, n)}% των προϊόντων έχουν · κατά μέσο όρο ${n ? Math.round((10 * T.images) / n) / 10 : 0} ανά προϊόν · WebP: ${pct(T.webp, T.images)}%.` },
  ];
  const snap = {
    site, at: U.nowIso(), catalogAt: cat.syncedAt, source: cat.source || '', totals: Object.assign({}, T, { categories: cats.length, brands: bl.length, attributes: al.length, wrongBrand: wrong.length, maxDepth: tree.reduce((x, c) => Math.max(x, c.depth), 0), emptyCategories: tree.filter((c) => !c.total).length }),
    learned, tree, brands: bl.slice(0, 1500), wrong, investigate: investigate.slice(0, 150), attributes: al.slice(0, 200), issues: issues.slice(0, 300),
  };
  // ---- what changed since the last analysis → the history
  const prev = store.read(KEY(site), null);
  const diff = prev ? diffOf(prev, snap) : null;
  store.write(KEY(site), snap);
  store.update(HIST(site), { items: [] }, (d) => { d.items = (d.items || []).concat([{ at: snap.at, catalogAt: snap.catalogAt, totals: { products: T.products, categories: cats.length, brands: bl.length, attributes: al.length, brandConflict: T.brandConflict, brandUnknown: T.brandUnknown }, diff }]).slice(-60); return d; });
  return { at: snap.at, totals: snap.totals, diff };
}
function fmtN(n) { return (Number(n) || 0).toLocaleString('el-GR'); }
function diffOf(a, b) {
  const set = (x, f) => new Set((x || []).map(f));
  const d = (x, y) => [...y].filter((v) => !x.has(v));
  const ca = set(a.tree, (c) => c.name), cb = set(b.tree, (c) => c.name);
  const ba = set(a.brands, (x) => x.canon), bb = set(b.brands, (x) => x.canon);
  const aa = set(a.attributes, (x) => x.name), ab = set(b.attributes, (x) => x.name);
  return { newCategories: d(ca, cb).slice(0, 50), goneCategories: d(cb, ca).slice(0, 50), newBrands: d(ba, bb).slice(0, 50), goneBrands: d(bb, ba).slice(0, 50), newAttributes: d(aa, ab).slice(0, 50), goneAttributes: d(ab, aa).slice(0, 50),
    products: (b.totals.products || 0) - ((a.totals || {}).products || 0) };
}
/** What the screen shows first (small): totals, what it learned, the history. */
function view(site) {
  const s = store.read(KEY(site), null);
  let catAt = ''; try { catAt = require('./catalog').load(site).syncedAt || ''; } catch (_) { catAt = ''; }
  const h = (store.read(HIST(site), null) || {}).items || [];
  if (!s) return { site, none: true, history: h.slice(-10).reverse() };
  return { site, at: s.at, catalogAt: s.catalogAt, stale: !!(catAt && catAt !== s.catalogAt), totals: s.totals, learned: s.learned, investigate: s.investigate.slice(0, 40), wrong: s.wrong.slice(0, 40), issues: s.issues.slice(0, 40), attributes: s.attributes.slice(0, 40), history: h.slice(-10).reverse() };
}
/** The category tree (names, counts, depth) — the details of one category on demand. */
function tree(site) { const s = store.read(KEY(site), null); return s ? s.tree.map((c) => ({ id: c.id, name: c.name, parent: c.parent, depth: c.depth, own: c.own, total: c.total, children: c.children })) : []; }
function category(site, id) {
  const s = store.read(KEY(site), null);
  if (!s) return null;
  const c = s.tree.find((x) => String(x.id) === String(id));
  if (!c) return null;
  let products = [];
  try { products = require('./catalog').load(site).products.filter((p) => p.type !== 'variation' && (p.cats || []).includes(c.id)).slice(0, 40).map((p) => ({ id: p.id, name: p.name, brand: p.brand || '', sku: p.sku || '', type: p.type })); } catch (_) { products = []; }
  let rules = [];
  try { const cp = require('./catpredict'); const mdl = cp.model ? cp.model(site) : null; rules = mdl && mdl.rules ? [...(mdl.rules.values ? mdl.rules.values() : Object.values(mdl.rules))].filter((r) => r && (r.cat === c.id || r.to === c.id)).slice(0, 10).map((r) => ({ when: r.ante || r.kind || '', conf: r.conf })) : []; } catch (_) { rules = []; }
  return Object.assign({}, c, { products, rules, path: pathOf(s.tree, c) });
}
function pathOf(tree, c) { const by = new Map(tree.map((x) => [x.id, x])); const out = []; let x = c; let n = 0; while (x && n++ < 12) { out.unshift(x.name); x = by.get(x.parent); } return out.join(' › '); }
function brands(site, q) {
  const s = store.read(KEY(site), null);
  if (!s) return [];
  const w = String(q || '').toUpperCase();
  return s.brands.filter((b) => !w || b.canon.includes(w) || b.names.some((x) => x.name.includes(w))).slice(0, 200);
}

module.exports = { analyze, view, tree, category, brands, diffOf, KEY, HIST };
