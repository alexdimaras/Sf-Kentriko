'use strict';
// SF Κέντρο — the structure of the shop's categories, understood (29/11 master §6).
//
// Not «a general category for everything»: how the shop itself is organised. A category whose subcategories are named
// after brands (ΟΠΛΑ › ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ › CZ / GLOCK / BERETTA…, or «ΗΜΙΑΥΤΟΜΑΤΕΣ ΚΑΡΑΜΠΙΝΕΣ BREDA») is
// organised BY BRAND: a product of a brand left in the parent belongs in its brand's subcategory — the existing one, or
// a NEW one, proposed only when the parent is clearly organised by brand (≥2 brand subcategories) and ≥2 products of
// that brand wait in the parent (never a category made up for one product). A brand subcategory is recognised by its
// name AND its products: its name says the brand, and most of its products are of that brand.
// Also, for the whole catalog: products without a category / only in the general one / only in a parent that has
// subcategories / in another brand's subcategory / unlike the similar products (same kind and brand) / categories
// that are the same twice. Nothing is changed here: proposals go through Διορθώσεις (a person approves), the rest is
// a report («Υγεία καταλόγου»).
const U = require('./util');

const sq = (s) => U.foldKey(s || '').replace(/[^A-Z0-9Α-Ω]/g, '');
const words = (s) => U.foldKey(s || '').split(/[^A-Z0-9Α-Ω]+/).filter((w) => w.length >= 2);
const GENERIC = /^(uncategorized|default|xoris-katigoria|χωρις-κατηγορια|genika)$/i;

/** The brand a category stands for (its name says it, most of its products are of it), or ''. */
function brandOfCategory(cat, prods, brands) {
  const n = sq(cat.name);
  const ws = new Set(words(cat.name));
  const count = new Map();
  for (const p of prods) { const b = sq(p.brand); if (b) count.set(b, (count.get(b) || 0) + 1); }
  // its name is a brand (CZ), or carries one (ΗΜΙΑΥΤΟΜΑΤΕΣ ΚΑΡΑΜΠΙΝΕΣ BREDA)
  let named = '';
  for (const [key] of brands) {
    const b = sq(key);
    if (b.length < 2) continue;
    if (n === b || (b.length >= 3 && ws.has(b)) || (b.length >= 4 && words(key).length > 1 && n.includes(b))) { if (b.length > named.length) named = b; }
  }
  if (!named) return '';
  // (with products: most of them of that brand; an empty category: its name is enough)
  const total = [...count.values()].reduce((a, x) => a + x, 0);
  if (total >= 3 && (count.get(named) || 0) / total < 0.6) return '';
  return named;
}

/**
 * The structure of a site → { idx, byCat: Map(catId → products directly in it), brandOf: Map(catId → brandKey),
 * brandKids: Map(parentId → Map(brandKey → childId)), children: Map(parentId → [childId]), isDefault(id) }
 */
function structure(site, input) {
  const catalog = input ? null : require('./catalog');
  const idx = input ? input.idx : catalog.categoryIndex(site);
  const products = (input ? input.products : catalog.load(site).products).filter((p) => p.type !== 'variation');
  const brands = input ? input.brands : catalog.knownBrands();
  const isDefault = (id) => { const c = idx.byId.get(id); return !c || GENERIC.test(String(c.slug || '')) || /^(uncategorized|χωρις κατηγορια)$/i.test(U.stripTonos(c.name || '').toLowerCase()); };
  const byCat = new Map(), children = new Map();
  for (const c of idx.cats) { if (c.parent) { const l = children.get(c.parent) || children.set(c.parent, []).get(c.parent); l.push(c.id); } }
  for (const p of products) for (const id of p.cats || []) { const l = byCat.get(id) || byCat.set(id, []).get(id); l.push(p); }
  const brandOf = new Map(), brandKids = new Map();
  for (const c of idx.cats) {
    if (isDefault(c.id)) continue;
    const b = brandOfCategory(c, byCat.get(c.id) || [], brands);
    if (!b) continue;
    brandOf.set(c.id, b);
    if (c.parent) { const m = brandKids.get(c.parent) || brandKids.set(c.parent, new Map()).get(c.parent); if (!m.has(b)) m.set(b, c.id); }
  }
  return { site, idx, byCat, brandOf, brandKids, children, isDefault, products };
}

/**
 * Where a product of a brand belongs in a category organised by brand → { kind: 'existing', id, path } · { kind: 'new',
 * path, parentId } · null. Only for a product in ONE real category (its other categories would be lost otherwise).
 */
function brandPlace(S, p) {
  const real = (p.cats || []).filter((id) => !S.isDefault(id));
  if (real.length !== 1) return null;
  const b = sq(p.brand);
  if (!b || b.length < 2) return null;
  const cur = real[0];
  if (S.brandOf.has(cur)) return null; // (already in a brand's subcategory: checked by audit for the wrong brand)
  const kids = S.brandKids.get(cur);
  if (kids && kids.has(b)) { const id = kids.get(b); return { kind: 'existing', id, path: S.idx.pathOf(id).join(' › '), parent: S.idx.pathOf(cur).join(' › ') }; }
  // a NEW brand subcategory: the parent clearly organised by brand, and ≥2 products of this brand waiting in it
  if (kids && kids.size >= 2) {
    const same = (S.byCat.get(cur) || []).filter((x) => sq(x.brand) === b && (x.cats || []).filter((id) => !S.isDefault(id)).length === 1);
    if (same.length >= 2) return { kind: 'new', path: S.idx.pathOf(cur).concat([U.collapse(p.brand).toUpperCase()]).join(' › '), parentId: cur, parent: S.idx.pathOf(cur).join(' › '), others: same.length, brandCats: kids.size };
  }
  return null;
}

/** The whole catalog's categories, in numbers and lists (for «Υγεία καταλόγου»). */
function audit(site, input) {
  const S = structure(site, input);
  const out = { site, total: S.products.length, counts: {}, items: {} };
  const put = (kind, p, text, extra) => { (out.items[kind] = out.items[kind] || []).push(Object.assign({ id: p.id, name: p.name, text }, extra || {})); out.counts[kind] = (out.counts[kind] || 0) + 1; };
  // the kind word + brand of similar products → their usual category
  const groupKey = (p) => (words(p.name)[0] || '') + '|' + sq(p.brand);
  const usual = new Map();
  for (const p of S.products) { const k = groupKey(p); if (!sq(p.brand)) continue; const m = usual.get(k) || usual.set(k, new Map()).get(k); for (const id of (p.cats || []).filter((x) => !S.isDefault(x))) m.set(id, (m.get(id) || 0) + 1); }
  const groupSize = new Map();
  for (const p of S.products) { const k = groupKey(p); groupSize.set(k, (groupSize.get(k) || 0) + 1); }
  for (const p of S.products) {
    const real = (p.cats || []).filter((id) => !S.isDefault(id));
    if (!(p.cats || []).length) { put('none', p, 'Χωρίς κατηγορία.'); continue; }
    if (!real.length) { put('general', p, 'Μόνο στη γενική κατηγορία.'); continue; }
    // in a parent that has subcategories, and in none of them
    const leafless = real.filter((id) => (S.children.get(id) || []).length && !real.some((x) => S.idx.ancestors(x).some((a) => a.id === id && a.id !== x)));
    if (leafless.length && real.every((id) => (S.children.get(id) || []).length)) put('parent-only', p, `Μόνο στη γονική «${S.idx.pathOf(leafless[0]).join(' › ')}» (έχει ${S.children.get(leafless[0]).length} υποκατηγορίες).`);
    // in another brand's subcategory
    const pb = sq(p.brand);
    for (const id of real) { const cb = S.brandOf.get(id); if (cb && pb && cb !== pb) put('wrong-brand', p, `Στην κατηγορία της μάρκας «${S.idx.byId.get(id).name}», ενώ η μάρκα του είναι ${p.brand}.`, { cat: id }); }
    const place = brandPlace(S, p);
    if (place) put(place.kind === 'existing' ? 'brand-sub' : 'brand-new', p, place.kind === 'existing' ? `Υπάρχει υποκατηγορία της μάρκας: «${place.path}».` : `Η «${place.parent}» είναι οργανωμένη ανά μάρκα (${place.brandCats} μάρκες)· ${place.others} προϊόντα ${p.brand} περιμένουν στη γονική → νέα «${place.path}».`, { to: place.path });
    // unlike the similar products (same kind word and brand, ≥4 of them, ≥70% in one category it is not in)
    const k = groupKey(p), m = usual.get(k);
    if (m && pb && groupSize.get(k) >= 4) {
      const [topId, n] = [...m].sort((a, b) => b[1] - a[1])[0] || [];
      if (topId && n / groupSize.get(k) >= 0.7 && !real.includes(topId) && !real.some((id) => S.idx.ancestors(topId).some((a) => a.id === id))) put('unlike', p, `${n} από ${groupSize.get(k)} παρόμοια («${words(p.name)[0]}» ${p.brand}) είναι στην «${S.idx.pathOf(topId).join(' › ')}».`, { to: S.idx.pathOf(topId).join(' › ') });
    }
  }
  // the same category twice (same name under the same parent)
  const seen = new Map();
  for (const c of S.idx.cats) { const k = (c.parent || 0) + '|' + sq(c.name); if (!sq(c.name)) continue; if (seen.has(k)) { const a = seen.get(k); (out.items['dup-cat'] = out.items['dup-cat'] || []).push({ id: c.id, name: c.name, text: `Δύο κατηγορίες «${c.name}» στο ίδιο σημείο (#${a.id}, #${c.id}): συγχώνευσέ τες στο WooCommerce.`, ids: [a.id, c.id] }); out.counts['dup-cat'] = (out.counts['dup-cat'] || 0) + 1; } else seen.set(k, c); }
  out.brandOrganised = [...S.brandKids].filter(([, m]) => m.size >= 2).map(([id, m]) => ({ id, path: S.idx.pathOf(id).join(' › '), brands: m.size }));
  return out;
}

const KINDS = { none: 'Χωρίς κατηγορία', general: 'Μόνο γενική κατηγορία', 'parent-only': 'Χωρίς υποκατηγορία', 'wrong-brand': 'Σε κατηγορία άλλης μάρκας', 'brand-sub': 'Υπάρχει υποκατηγορία της μάρκας', 'brand-new': 'Προτείνεται νέα υποκατηγορία μάρκας', unlike: 'Διαφορετικά από τα παρόμοια', 'dup-cat': 'Διπλή κατηγορία' };

module.exports = { structure, brandPlace, audit, brandOfCategory, KINDS };
