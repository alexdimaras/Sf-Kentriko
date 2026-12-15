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
// (14/12, measured: ~0,3″ on every ask of «Κέντρο εργασιών» through the categories' descriptions) kept per catalog version
const structMemo = new Map();
function structure(site, input) {
  if (!input) {
    const catalog = require('./catalog');
    const k = catalog.bothVer() + '|' + require('./store').ver('brand-registry') + '|' + require('./brands').indexSig();
    const m = structMemo.get(site);
    if (m && m.k === k) return m.v;
    const v = structure0(site);
    structMemo.set(site, { k, v });
    return v;
  }
  return structure0(site, input);
}
function structure0(site, input) {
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
  const brandKeys = new Set([...brands.keys()].map(sq).filter((k) => k.length >= 2));
  return { site, idx, byCat, brandOf, brandKids, children, isDefault, products, brandKeys };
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


// =====================================================================================================================
// (8/12) ΑΠΟΦΑΣΗ ΚΑΤΗΓΟΡΙΑΣ ΑΝΑ ΠΡΟΪΟΝ: A σωστό (καμία άσκοπη αλλαγή) · B λείπει κατηγορία (προστίθεται, οι σωστές μένουν)
// · Γ μόνο γενική / γονική (βρίσκεται η υποκατηγορία) · Δ κατηγορία άλλης μάρκας · Ε χρειάζεται νέα υποκατηγορία.
// Πάνω στα ίδια: catpredict.suggest (τι κάνει το ίδιο το κατάστημα με τα συγκρίσιμα), brandPlace (δέντρο ανά μάρκα),
// catpredict.gaps (διαστάσεις του δέντρου). Νέα κατηγορία: όνομα, γονική, πλήρης διαδρομή, προϊόντα, γιατί δεν αρκεί η
// υπάρχουσα δομή, άλλα υποψήφια, βεβαιότητα — με ΕΝΑ προϊόν μόνο «προσωρινή», ποτέ ως επιβεβαιωμένη ανάγκη. Τα δύο
// sites χωριστά. Τίποτα δεν δημιουργείται στα καταστήματα: οι προτάσεις πάνε στις Διορθώσεις / σε απόφαση ανθρώπου.
// =====================================================================================================================
const STATES = { A: 'Σωστές κατηγορίες', B: 'Λείπει κατηγορία', 'Γ': 'Μόνο γενική / γονική κατηγορία', 'Δ': 'Κατηγορία άλλης μάρκας', 'Ε': 'Χρειάζεται νέα υποκατηγορία' };
const smemo = new Map(), nmemo = new Map(), gmemo = new Map();
const verOf = (site) => { const st = require('./store'); return st.ver('catalog-sf') + '|' + st.ver('catalog-st') + '|' + st.ver('suppliers') + '|' + site; };
/** The structure of a site, once per catalog version. */
function cached(site) {
  const v = verOf(site);
  const c = smemo.get(site);
  if (c && c.v === v) return c.S;
  const S = structure(site);
  smemo.set(site, { v, S });
  return S;
}
// (the kind as the title checks read it: capitals, Greek kept Greek — foldKey would write ΜΑΧΑΙΡΙ as MAXAIPI)
let KM = null; const K = () => KM || (KM = require('./kinds')); // (looked up once: require() on every word was ~0,2″ of the walk)
const gwords = (s) => K().words(s).map((w) => w.replace(/[^A-Z0-9Α-Ω]/g, '')).filter(Boolean);
// (14/12 «να μη μπλοκάρει τίποτα», measured: the new subcategories asked the kind of every product of a parent again for
//  EVERY product in it — 3,5″ on the real catalog in which nothing else was answered) once per product and title
const kwMemo = new WeakMap();
const kindWord = (p) => {
  const m = kwMemo.get(p);
  if (m && m.n === p.name) return m.k;
  const ws = gwords(p.name); const h = K().headOf(ws);
  const k = h ? h.kind : (ws.find((x) => /^[Α-Ω]{3,}$/.test(x)) || '');
  if (p && typeof p === 'object') kwMemo.set(p, { n: p.name, k });
  return k;
};
const stemSame = (a, b) => { if (!a || !b) return false; try { return K().sameStem(a, b); } catch (_) { return a === b; } };
function certaintyOfNew(n, why) {
  const C = require('./certainty');
  const level = n >= 5 ? 'medium' : n >= 2 ? 'low' : 'insufficient';
  return { level, label: C.LABEL[level], provisional: n < 2, why: why || (n < 2 ? 'Ένα μόνο προϊόν: προσωρινή ιδέα, όχι ανάγκη — δεν προτείνεται νέα κατηγορία για ένα προϊόν.' : `${n} προϊόντα την περιμένουν.`) };
}
function certaintyOfRule(s) {
  const C = require('./certainty');
  const level = s.conf >= 0.85 && s.n >= 8 ? 'high' : s.conf >= 0.7 ? 'medium' : 'low';
  return { level, label: C.LABEL[level] };
}
/**
 * A child of `parent` named after `kind` (the kind recogniser of the shop, or the stem of its name), else null.
 */
function childOfKind(S, parent, kind) {
  for (const id of S.children.get(parent) || []) { const c = S.idx.byId.get(id); if (c && gwords(c.name).some((w) => stemSame(w, kind))) return id; }
  return null;
}
/** Products of the same kind elsewhere under the same top category (not under this parent): they may belong there too. */
function candidatesFor(S, pid, kind, same, root) {
  const inSame = new Set(same.map((x) => x.id));
  return S.products.filter((x) => !inSame.has(x.id) && stemSame(kindWord(x), kind) && (x.cats || []).some((id) => !S.isDefault(id) && S.idx.ancestors(id).slice(-1)[0] === root && !S.idx.ancestors(id).some((a) => a.id === pid))).slice(0, 10);
}
/** The name of a new kind subcategory: the plural the shop already writes in another category (ΖΑΚΕΤΕΣ), else the kind. */
function nameFor(S, kind) {
  for (const c of S.idx.cats) for (const w of gwords(c.name)) if (w !== kind && w.length >= 4 && stemSame(w, kind)) return { name: w, fromTree: true };
  return { name: kind, fromTree: false };
}
/** Is the category itself named after the kind (one of its words)? */
function namedFor(S, id, kindWords) { const c = S.idx.byId.get(id); return !!c && gwords(c.name).some((w) => (kindWords || []).some((k) => k && stemSame(w, k))); }
/**
 * The new subcategories one product points to → [{ type: brand|kind|facet, name, parentId, parent, path, n, products,
 * candidates, why, certainty }] (provisional with one product).
 */
function newFor(S, p, o) {
  const opt = o || {};
  const out = [];
  const real = (p.cats || []).filter((id) => !S.isDefault(id));
  const path = (id) => S.idx.pathOf(id).join(' › ');
  // a brand subcategory, in a parent organised by brand
  const place = opt.place !== undefined ? opt.place : brandPlace(S, p);
  if (place && place.kind === 'new') {
    const same = (S.byCat.get(place.parentId) || []).filter((x) => sq(x.brand) === sq(p.brand) && (x.cats || []).filter((id) => !S.isDefault(id)).length === 1);
    out.push({ type: 'brand', name: U.collapse(p.brand).toUpperCase(), parentId: place.parentId, parent: place.parent, path: place.path, n: same.length, products: same.slice(0, 300).map((x) => ({ id: x.id, name: x.name })),
      candidates: [], why: `Η «${place.parent}» είναι οργανωμένη ανά μάρκα (${place.brandCats} υποκατηγορίες μαρκών) και δεν έχει της ${p.brand}· ${same.length} προϊόντα ${p.brand} μένουν στη γονική.`, certainty: certaintyOfNew(same.length) });
  } else if (real.length === 1 && sq(p.brand) && (S.brandKids.get(real[0]) || new Map()).size >= 2 && !S.brandOf.has(real[0]) && !(S.brandKids.get(real[0]) || new Map()).has(sq(p.brand))) {
    // (one product of a brand in a parent organised by brand: an idea, never a category made for one product)
    out.push({ type: 'brand', name: U.collapse(p.brand).toUpperCase(), parentId: real[0], parent: path(real[0]), path: path(real[0]) + ' › ' + U.collapse(p.brand).toUpperCase(), n: 1, products: [{ id: p.id, name: p.name }], candidates: [], why: `Η «${path(real[0])}» είναι οργανωμένη ανά μάρκα· μόνο αυτό το προϊόν ${p.brand} είναι εκεί.`, certainty: certaintyOfNew(1) });
  }
  // a kind subcategory: the product sits in a parent that HAS subcategories (by kind, not by brand), none of them is for its kind
  const kind = opt.kind || kindWord(p);
  for (const pid of real) {
    const kids = S.children.get(pid) || [];
    if (!kind || kids.length < 2 || real.some((x) => x !== pid && S.idx.ancestors(x).some((a) => a.id === pid))) continue;
    if ((S.brandKids.get(pid) || new Map()).size >= 2) continue; // (by brand: the brand case above)
    if (childOfKind(S, pid, kind)) continue; // (a subcategory for its kind exists: the rules of catpredict propose it)
    // (the parent — or one above it — is itself the category of its kind: ΦΟΥΤΕΡ in «ΦΟΥΤΕΡ – ΠΟΥΛΟΒΕΡ – ΦΛΙΣ», ΓΑΝΤΙΑ in
    //  «ΓΑΝΤΙΑ › MECHANIX»; and a brand's category is split by lines, not by kinds)
    if (S.idx.ancestors(pid).some((a) => namedFor(S, a.id, opt.kindWords || [kind])) || S.brandOf.has(pid)) continue;
    const same = (S.byCat.get(pid) || []).filter((x) => stemSame(kindWord(x), kind) && (x.cats || []).filter((id) => !S.isDefault(id)).every((id) => id === pid || !S.idx.ancestors(id).some((a) => a.id === pid)));
    const root = S.idx.ancestors(pid).slice(-1)[0];
    const elsewhere = opt.noCandidates ? [] : candidatesFor(S, pid, kind, same, root);
    const n = Math.max(1, same.length);
    const nm = nameFor(S, kind);
    out.push({ type: 'kind', name: nm.name, kindKey: kind, parentId: pid, parent: path(pid), path: path(pid) + ' › ' + nm.name + (nm.fromTree ? '' : ' (όνομα για απόφαση)'), n, products: (same.length ? same : [p]).slice(0, 300).map((x) => ({ id: x.id, name: x.name })),
      candidates: elsewhere.map((x) => ({ id: x.id, name: x.name })), why: `Η «${path(pid)}» έχει ${kids.length} υποκατηγορίες, καμία για «${kind}»· ${n} ${n === 1 ? 'προϊόν' : 'προϊόντα'} «${kind}» ${n === 1 ? 'μένει' : 'μένουν'} μόνο στη γονική.`, certainty: certaintyOfNew(n) });
  }
  // a value of a dimension of the tree (a body, a brand line…) without its subcategory: catpredict.gaps (measured in the background)
  const g = gmemo.get(S.site);
  if (g && g.v === verOf(S.site)) for (const x of g.list) if (x.products.some((q) => q.id === p.id)) out.push({ type: 'facet', name: x.value, parentId: x.parentId, parent: x.parent, path: x.parent + ' › ' + x.value, n: x.n, products: x.products.slice(0, 30), candidates: [], why: `Η «${x.parent}» έχει υποκατηγορίες ${x.siblings.slice(0, 4).join(', ')}…· «${x.value}» υπάρχει αλλού (${x.elsewhere.slice(0, 2).join(' · ')}) αλλά όχι εδώ.`, certainty: certaintyOfNew(x.n) });
  return out;
}

/** One product's categories, decided → { state: A|B|Γ|Δ|Ε, label, current, items: [{ state, kind, text, why, id?, to?, remove?, certainty }], newCats } */
function decide(site, p, o) {
  const opt = o || {};
  const S = opt.S || (opt.input ? structure(site, opt.input) : cached(site));
  const path = (id) => S.idx.pathOf(id).join(' › ');
  const real = (p.cats || []).filter((id) => !S.isDefault(id));
  let sug = [];
  try { sug = require('./catpredict').suggest(site, p, opt.input ? { input: opt.input } : undefined); } catch (_) { sug = []; }
  const items = [];
  const pb = p.brandSource === 'title' ? '' : sq(p.brand);
  const B = require('./brands');
  // Δ — in a category of ANOTHER brand
  // (the field is trusted only when the title does not name another brand — GLOCK filed on a used HK / CZ pistol —
  //  and a line of the same brand — ALPIN PRO in «ALPIN» — is not another brand)
  let fieldOk = true;
  try { const br = require('./identity').brandOf(p); fieldOk = br.status !== 'conflict' && !(br.others || []).length; } catch (_) { fieldOk = true; }
  const tw = gwords(p.name);
  const tws = ' ' + tw.join(' ') + ' ';
  // (a brand of the catalog written in the title — not after «ΓΙΑ»: HK, CZ — that is not the field's)
  const giaAt = tw.findIndex((w) => /^(ΓΙΑ|FOR|GIA)$/.test(w));
  if (fieldOk && S.brandKeys) tw.forEach((w, i) => { if (giaAt >= 0 && i > giaAt) return; for (const k of [sq(w), i + 1 < tw.length ? sq(w + tw[i + 1]) : '']) if (k && k.length >= 2 && k !== pb && S.brandKeys.has(k) && !B.same(k, pb) && !pb.startsWith(k) && !k.startsWith(pb) && !/^\d+$/.test(k)) fieldOk = false; });
  for (const id of real) {
    const cb = S.brandOf.get(id);
    const cname = S.idx.byId.get(id) ? gwords(S.idx.byId.get(id).name).join(' ') : '';
    if (cb && pb && fieldOk && cb !== pb && !B.same(cb, pb) && !pb.startsWith(cb) && !cb.startsWith(pb) && !(cname && tws.includes(' ' + cname + ' '))) items.push({ state: 'Δ', kind: 'wrong-brand', text: `Βγάλ' το από την «${path(id)}» (κατηγορία της μάρκας ${S.idx.byId.get(id).name}).`, why: `Η κατηγορία είναι της ${S.idx.byId.get(id).name} (το όνομά της και τα περισσότερα προϊόντα της), η μάρκα του είναι ${p.brand}.`, remove: [id], certainty: { level: 'medium', label: require('./certainty').LABEL.medium } });
  }
  for (const s of sug.filter((x) => x.kind === 'move')) {
    // (the move says where it goes: the plain «out of there» of the same category is not said twice)
    for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'wrong-brand' && (s.remove || []).includes(items[i].remove[0])) items.splice(i, 1);
    items.push({ state: 'Δ', kind: 'move', id: s.id, to: s.path, remove: s.remove, text: `Στην «${s.path}» αντί για την κατηγορία της άλλης μάρκας.`, why: s.why, certainty: certaintyOfRule(s) });
  }
  // Γ — none / only the general one / only a parent that has subcategories
  const none = !(p.cats || []).length, general = !none && !real.length;
  const parentOnly = real.length > 0 && real.every((id) => (S.children.get(id) || []).length > 0);
  for (const s of sug.filter((x) => x.kind === 'primary' || x.kind === 'refine')) items.push({ state: 'Γ', kind: s.kind, id: s.id, to: s.path, text: s.kind === 'primary' ? `Βάλ' το στην «${s.path}».` : `Πιο συγκεκριμένα: «${s.path}».`, why: s.why, certainty: certaintyOfRule(s) });
  const place = brandPlace(S, p);
  if (place && place.kind === 'existing' && !items.some((x) => x.id === place.id)) items.push({ state: 'Γ', kind: 'brand-sub', id: place.id, to: place.path, text: `Στην υποκατηγορία της μάρκας: «${place.path}».`, why: `Η «${place.parent}» έχει υποκατηγορίες ανά μάρκα· υπάρχει της ${p.brand}.`, certainty: { level: 'medium', label: require('./certainty').LABEL.medium } });
  // B — a category the comparable products have (added; the ones it has stay)
  for (const s of sug.filter((x) => x.kind === 'add')) items.push({ state: 'B', kind: 'add', id: s.id, to: s.path, text: `Πρόσθεσε και την «${s.path}» (οι άλλες μένουν).`, why: s.why, certainty: certaintyOfRule(s) });
  // Ε — a subcategory that does not exist yet
  // (only in a parent, nothing proposed by the rules: its subcategories are listed — a person picks; nothing is guessed)
  if (parentOnly && !items.some((x) => x.state === 'Γ')) {
    // (the deepest of its categories: its children are the nearest choice)
    const deep = real.slice().sort((a, b) => S.idx.ancestors(b).length - S.idx.ancestors(a).length)[0];
    const kids = (S.children.get(deep) || []).map((id) => S.idx.byId.get(id)).filter(Boolean);
    if (kids.length) items.push({ state: 'Γ', kind: 'choose', text: `Διάλεξε υποκατηγορία: ${kids.slice(0, 8).map((c) => c.name).join(' · ')}${kids.length > 8 ? ' …' : ''}.`, why: 'Κανένας κανόνας του καταστήματος δεν δείχνει ποια με σιγουριά: το αποφασίζει άνθρωπος.', certainty: { level: 'insufficient', label: require('./certainty').LABEL.insufficient }, choices: kids.slice(0, 20).map((c) => ({ id: c.id, path: path(c.id) })) });
  }
  const newCats = newFor(S, p, { place, kind: opt.kind, kindWords: opt.kindWords });
  // (only in a parent that is itself the category of its kind, nothing proposed: that IS its place)
  const kindHome = parentOnly && !items.some((x) => x.kind !== 'choose') && real.some((id) => namedFor(S, id, opt.kindWords || [opt.kind || kindWord(p)]));
  for (const x of newCats) items.push({ state: 'Ε', kind: 'new-' + x.type, to: x.path, text: `${x.certainty.provisional ? 'Ιδέα (προσωρινή)' : 'Νέα υποκατηγορία'}: «${x.path}».`, why: x.why, provisional: x.certainty.provisional, n: x.n, certainty: x.certainty });
  if (kindHome) for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'choose') items.splice(i, 1);
  let state;
  if (items.some((x) => x.state === 'Δ')) state = 'Δ';
  else if (none || general || (parentOnly && !kindHome)) state = items.some((x) => x.state === 'Γ' && x.kind !== 'choose') ? 'Γ' : newCats.some((x) => !x.certainty.provisional) ? 'Ε' : 'Γ';
  else if (items.some((x) => x.state === 'B')) state = 'B';
  else if (newCats.some((x) => !x.certainty.provisional)) state = 'Ε';
  else state = 'A';
  const why = state === 'A' ? (kindHome ? 'Είναι στην κατηγορία του είδους του (το όνομά της το λέει)· καμία αλλαγή.' : real.length ? 'Είναι σε υποκατηγορία και κανένας κανόνας του καταστήματος δεν λείπει: καμία αλλαγή.' : '') : none ? 'Δεν έχει καμία κατηγορία.' : general ? 'Είναι μόνο στη γενική κατηγορία.' : parentOnly ? `Είναι μόνο στη γονική «${path(real[0])}», που έχει υποκατηγορίες.` : '';
  return { site, state, label: STATES[state], why, current: real.map(path), items, newCats };
}

/**
 * Every candidate new subcategory of a site (grouped: one proposal per parent + name), the surest first. Built in the
 * background (Υγεία καταλόγου), kept per catalog version. → [{ type, name, parent, path, n, products, candidates, why, certainty }]
 */
function newCategories(site, o) {
  const v = verOf(site);
  const c = nmemo.get(site);
  if (c && c.v === v && !(o && o.input)) return c.list;
  const S = o && o.input ? structure(site, o.input) : cached(site);
  // the gaps of the dimensions (catpredict), kept for the per-product decision too
  let gaps = [];
  try { gaps = require('./catpredict').gaps(site, o && o.input); } catch (_) { gaps = []; }
  if (!(o && o.input)) gmemo.set(site, { v, list: gaps });
  const out = new Map();
  let done = 0;
  for (const p of S.products) {
    const real = (p.cats || []).filter((id) => !S.isDefault(id));
    if (!real.length) continue;
    for (const x of newFor(S, p, { noCandidates: true })) {
      if (x.type === 'facet') continue;
      let k = x.type + '|' + x.parentId + '|' + U.foldKey(x.name);
      if (x.type === 'kind') for (const [k2, y] of out) if (y.type === 'kind' && y.parentId === x.parentId && stemSame(y.kindKey, x.kindKey)) { k = k2; break; }
      if (!out.has(k)) out.set(k, x);
      else if (x.type === 'kind') { const y = out.get(k); for (const q of x.products) if (!y.products.some((z) => z.id === q.id) && y.products.length < 300) y.products.push(q); y.n = Math.max(y.n, x.n); }
    }
    if (!(++done % 500)) { /* (a long walk: nothing to wait for — it runs in the background measurement) */ }
  }
  for (const g of gaps) { const k = 'facet|' + g.parentId + '|' + U.foldKey(g.value); if (!out.has(k)) out.set(k, { type: 'facet', name: g.value, parentId: g.parentId, parent: g.parent, path: g.parent + ' › ' + g.value, n: g.n, products: g.products.slice(0, 300), candidates: [], why: `Η «${g.parent}» έχει υποκατηγορίες ${g.siblings.slice(0, 4).join(', ')}…· «${g.value}» υπάρχει αλλού (${g.elsewhere.slice(0, 2).join(' · ')}) αλλά όχι εδώ.`, certainty: certaintyOfNew(g.n) }); }
  for (const x of out.values()) { if (x.type === 'kind') { const same = (S.byCat.get(x.parentId) || []).filter((q) => x.products.some((z) => z.id === q.id)); x.n = Math.max(x.n, x.products.length); x.certainty = certaintyOfNew(x.n); x.why = x.why.replace(/· \d+ (προϊόντα|προϊόν) (.*?) (μένουν|μένει)/, `· ${x.n} ${x.n === 1 ? 'προϊόν' : 'προϊόντα'} $2 ${x.n === 1 ? 'μένει' : 'μένουν'}`); x.candidates = candidatesFor(S, x.parentId, x.kindKey, same, S.idx.ancestors(x.parentId).slice(-1)[0]).map((q) => ({ id: q.id, name: q.name })); } }
  const list = [...out.values()].sort((a, b) => b.n - a.n || a.path.localeCompare(b.path));
  if (!(o && o.input)) nmemo.set(site, { v, list });
  return list;
}

/**
 * (8/12 «να πράττει») The new subcategories with the button that acts: «put the N products in the new one» — a preview
 * first (POST /api/fixes/manual-many dry), the name editable, the products of the same kind elsewhere offered unticked.
 * Products a person already put in a new subcategory of the same parent wait in Διορθώσεις: left out (`done`).
 * The category itself is made only by WooCommerce, when the person imports the file — never by the program.
 */
function newCategoriesView(site, o) {
  const list = newCategories(site, o);
  let man = {};
  try { man = require('./store').read('fixes-manual', null) || {}; } catch (_) { man = {}; }
  const doneOf = (x, id) => { const m = (man[site + ':' + id] || {}).cats; return !!(m && m.to && ((m.to.newCat && Number(m.to.parentId) === Number(x.parentId)) || U.foldKey(m.to.path || '') === U.foldKey(x.path))); };
  const out = [];
  for (const x of list) {
    const products = (x.products || []).filter((q) => !doneOf(x, q.id));
    const done = (x.products || []).length - products.length;
    if (done && !products.length) continue;
    const name = String(x.name || '').replace(/\s*\(όνομα για απόφαση\)\s*$/, '');
    const acts = x.certainty && x.certainty.provisional ? [] : [{ do: 'many', field: 'cats', value: { newCat: true, parentId: x.parentId, name }, nameEdit: true, parent: x.parent,
      items: products.map((q) => ({ site, id: q.id, name: q.name })), extra: (x.candidates || []).filter((q) => !doneOf(x, q.id)).map((q) => ({ site, id: q.id, name: q.name })),
      label: `Βάλε ${products.length === 1 ? 'το' : 'τα ' + products.length} στη νέα «${name}»`, primary: true, via: 'Νέα υποκατηγορία',
      note: 'Η κατηγορία φτιάχνεται ΜΟΝΟ όταν κάνεις εισαγωγή του αρχείου των Διορθώσεων στο WooCommerce — το πρόγραμμα δεν φτιάχνει τίποτα μόνο του. Τα προϊόντα πάνε από τη γονική στη νέα.' }];
    out.push(Object.assign({}, x, { products, done, acts }));
  }
  return out;
}

module.exports = { structure, brandPlace, audit, brandOfCategory, KINDS, decide, newCategories, newCategoriesView, cached, STATES };
