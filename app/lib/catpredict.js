'use strict';
// SF Κέντρο — ΚΑΤΗΓΟΡΙΟΠΟΙΗΣΗ ΑΠΟ ΠΟΛΛΑ ΣΗΜΑΤΑ (master prompt 30/11 §1): what the shop ITSELF does, learnt from the whole
// catalog — never a list of cases.
//
// Every product is described by signals: its categories (and their parents), its brand (the registry's key — one brand
// whatever the spelling), the kind (first word), the words and word pairs of its title, its attributes. A RULE is
// «products with signal X (or X and Y) are also in category C»: kept only with
//   • support: ≥ MIN_SUP INDEPENDENT products (the colours / sizes of one model count once — they are one decision),
//   • agreement: ≥ MIN_CONF of those products, and the Wilson lower bound (95%) ≥ MIN_LB (few products → less sure),
//   • lift ≥ 1.5 (a rule that only says «most products are in ΕΝΔΥΣΗ» says nothing),
//   • a category of ≥ MIN_CAT products (the 1–2-product categories make no pattern).
// A proposal for a product ADDS a category; it never removes one, never adds a parent of a category it has, never a
// category that the shop keeps apart from one it has (two categories that share no product among ≥8: 4.5MM / 5.5MM),
// and a child of a category it has only when it sits in the parent alone. Every proposal says the rule, how many
// products, the % and examples.
// The dimensions the shop repeats as subcategories under several parents (bodies: ΕΛΛΗΝΙΚΗ ΑΣΤΥΝΟΜΙΑ, ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ;
// brands: 5.11 TACTICAL) are found from the tree itself («facets»): a product that names a facet value, in a branch
// that has that dimension but not this value, is a GAP for a person (D-30c: a new category only with ≥2 products).
// A person's no on a proposal of a rule lowers the rule; two no's and no yes → the rule is not used again (undo = the
// decision undone in Διορθώσεις). Nothing here changes a product.
const U = require('./util');

const MIN_SUP = Number(process.env.SFK_CAT_MIN_SUP) || 4;
const MIN_CONF = Number(process.env.SFK_CAT_MIN_CONF) || 0.8;
const MIN_LB = 0.6;
const MIN_CAT = 5;
const EXCL_MIN = 8;
const GENERIC = /^(uncategorized|default|xoris-katigoria|χωρις-κατηγορια|genika)$/i;
const STOP = new Set(['ΚΑΙ', 'ΜΕ', 'ΓΙΑ', 'ΤΟΥ', 'ΤΗΣ', 'ΤΩΝ', 'ΣΕ', 'ΑΠΟ', 'AND', 'WITH', 'FOR', 'THE', 'NEW', 'ΝΕΟ', 'ΝΕΑ']);
const COLOUR = /^(BLACK|WHITE|OLIVE|OD|GREEN|KHAKI|COYOTE|TAN|SAND|BROWN|GREY|GRAY|NAVY|BLUE|RED|MULTICAM|WOODLAND|CAMO|BEIGE|ORANGE|YELLOW|RANGER|FOLIAGE|ΜΑΥΡΟ|ΜΑΥΡΗ|ΜΑΥΡΟΣ|ΛΑΔΙ|ΛΑΔΙΑ|ΧΑΚΙ|ΜΠΛΕ|ΓΚΡΙ|ΚΑΦΕ|ΑΣΠΡΟ|ΛΕΥΚΟ|ΛΕΥΚΗ|ΚΟΚΚΙΝΟ|ΠΡΑΣΙΝΟ|ΜΠΕΖ|ΠΑΡΑΛΛΑΓΗΣ)$/;
const SIZE = /^(XXS|XS|S|M|L|XL|XXL|XXXL|\dXL|\d{1,2})$/;

function words(t) { return U.foldKey(U.decodeEntities(String(t || ''))).split(/[^A-Z0-9Α-Ω.]+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean); }
function stemOf(p) { return words(p.name).filter((w) => !COLOUR.test(w) && !SIZE.test(w)).slice(0, 6).join(' '); }

/** The site's tree, the products and what describes each one. input = { idx, products } (tests) or the catalog. */
function prepare(site, input) { return require('./bg').drainSync(prepareGen(site, input)); }
function* prepareGen(site, input) {
  const catalog = input ? null : require('./catalog');
  const idx = input ? input.idx : catalog.categoryIndex(site);
  const B = require('./brands');
  const isDefault = (id) => { const c = idx.byId.get(id); return !c || GENERIC.test(String(c.slug || '')) || /^(uncategorized|χωρις κατηγορια)$/i.test(U.stripTonos(c.name || '').toLowerCase()); };
  const products = (input ? input.products : catalog.load(site).products).filter((p) => p.type !== 'variation');
  const anc = (id) => idx.ancestors(id).map((c) => c.id);
  const rows = [];
  for (const p of products) {
    yield;
    const cats = (p.cats || []).filter((id) => idx.byId.has(id) && !isDefault(id));
    const all = new Set(); for (const id of cats) for (const a of anc(id)) all.add(a);
    const ws = words(p.name).filter((w) => w.length >= 3 && !STOP.has(w) && !COLOUR.test(w) && !SIZE.test(w));
    const f = new Set();
    for (const id of all) f.add('c:' + id);
    if (p.brand) f.add('b:' + B.coreKey(p.brand));
    if (ws[0]) f.add('k:' + ws[0]);
    for (const w of ws) f.add('w:' + w);
    for (let i = 0; i + 1 < ws.length; i++) f.add('g:' + ws[i] + ' ' + ws[i + 1]);
    for (const a of p.attrs || []) if (!a.variation) for (const t of (a.terms || []).slice(0, 3)) { const v = words(t).join(' '); if (v && v.length <= 30) f.add('a:' + words(a.name).join(' ') + '=' + v); }
    rows.push({ p, cats, all, f: [...f], stem: stemOf(p) + '|' + (p.brand ? B.coreKey(p.brand) : '') });
  }
  return { site, idx, isDefault, rows, anc };
}

/** Wilson lower bound (95%). */
function wilson(k, n) { if (!n) return 0; const z = 1.96, ph = k / n; return (ph + z * z / (2 * n) - z * Math.sqrt((ph * (1 - ph) + z * z / (4 * n)) / n)) / (1 + z * z / n); }

const memo = new Map(); // site → { sig, m }
/**
 * The rules of a site → { rules: Map(antecedent → [{ c, n, N, conf, lb, lift }]), size, pairOf, exclusive(a,b), rows, idx, … }
 * opts.exclude: Set('site:pid') left out of the learning (the measurement hides them); opts.feedback: the decisions.
 */
function model(site, input, opts) { return require('./bg').drainSync(modelGen(site, input, opts)); }
/** (31/12, B229) the same in slices, before a calculation that needs it (~1″ for each site in one piece). */
function* warmGen(site) { yield* modelGen(site); }
function* modelGen(site, input, opts) {
  const o = opts || {};
  const sig = !input && !o.exclude && !o.feedback ? site + ':' + catalogVersion(site) + ':' + feedbackSig(site) : null;
  if (sig && memo.has(site) && memo.get(site).sig === sig) return memo.get(site).m;
  const P = yield* prepareGen(site, input);
  const learnRows = o.exclude ? P.rows.filter((r) => !o.exclude.has(r.p.id)) : P.rows;
  // independent products: one per model (the colours / sizes of one product are one decision of the shop)
  const groups = new Map();
  for (const r of learnRows) { const g = groups.get(r.stem) || groups.set(r.stem, { f: new Set(), all: new Set(), names: [] }).get(r.stem); for (const x of r.f) g.f.add(x); for (const c of r.all) g.all.add(c); if (g.names.length < 3) g.names.push(r.p.name); }
  const G = [...groups.values()];
  const size = new Map(), fcount = new Map(), joint = new Map(), pairJoint = new Map(), pairCount = new Map(), co = new Map();
  for (const g of G) {
    yield;
    for (const c of g.all) size.set(c, (size.get(c) || 0) + 1);
    for (const x of g.f) fcount.set(x, (fcount.get(x) || 0) + 1);
    const cl = [...g.all];
    for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) { const k = cl[i] < cl[j] ? cl[i] + '|' + cl[j] : cl[j] + '|' + cl[i]; co.set(k, (co.get(k) || 0) + 1); }
  }
  const cand = new Set([...size].filter(([c, n]) => n >= MIN_CAT && !P.isDefault(c)).map(([c]) => c));
  const freq = (x) => (fcount.get(x) || 0) >= MIN_SUP;
  for (const g of G) {
    yield;
    const fs = [...g.f].filter(freq);
    const cs = [...g.all].filter((c) => cand.has(c));
    for (const x of fs) for (const c of cs) { const k = x + '>' + c; joint.set(k, (joint.get(k) || 0) + 1); }
    // pairs: a category of the product AND a word / brand / pair of words (ΒΛΗΜΑΤΑ›JSB + «4.5»)
    const cf = fs.filter((x) => x.startsWith('c:')), of = fs.filter((x) => !x.startsWith('c:') && !x.startsWith('k:'));
    for (const a of cf) for (const b of of) { const ab = a + '&' + b; pairCount.set(ab, (pairCount.get(ab) || 0) + 1); for (const c of cs) { const k = ab + '>' + c; pairJoint.set(k, (pairJoint.get(k) || 0) + 1); } }
  }
  const total = G.length || 1;
  const fb = o.feedback || feedback(site);
  const rules = new Map();
  const consider = (ante, c, n, N) => {
    if (n < MIN_SUP || !N) return;
    const ac = 'c:' + c;
    if (ante.split('&').includes(ac)) return;
    const conf = n / N, lb = wilson(n, N), lift = conf / ((size.get(c) || 1) / total);
    if (conf < MIN_CONF || lb < MIN_LB || lift < 1.5) return;
    (rules.get(ante) || rules.set(ante, []).get(ante)).push({ c, n, N, conf, lb, lift });
  };
  for (const [k, n] of joint) { const [x, c] = k.split('>'); consider(x, Number(c), n, fcount.get(x)); }
  let nPair = 0;
  for (const [k, n] of pairJoint) { if (!(++nPair % 200)) yield; const i = k.lastIndexOf('>'); const ab = k.slice(0, i); consider(ab, Number(k.slice(i + 1)), n, pairCount.get(ab)); }
  const exclusive = (a, b) => { if (a === b) return false; const k = a < b ? a + '|' + b : b + '|' + a; return !co.get(k) && (size.get(a) || 0) >= EXCL_MIN && (size.get(b) || 0) >= EXCL_MIN; };
  const examples = new Map();
  for (const g of G) for (const c of g.all) { const l = examples.get(c) || examples.set(c, []).get(c); if (l.length < 3) l.push(g.names[0]); }
  // categories that stand for ONE value of a dimension — a brand (5.11 TACTICAL, HAIX) or a name the tree repeats under
  // several parents (ΕΛΛΗΝΙΚΗ ΑΣΤΥΝΟΜΙΑ, ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ): a product goes there only when IT is of that value (its
  // brand by the registry, or its title says the name) — never because similar products of another brand are there
  const B = require('./brands');
  const brandN = new Map();
  for (const r of P.rows) if (r.p.brand) { const k = B.coreKey(r.p.brand); brandN.set(k, (brandN.get(k) || 0) + 1); }
  const nameCount = new Map();
  for (const c of P.idx.cats) { if (!c.parent) continue; const k = words(c.name).join(' '); const ps = nameCount.get(k) || nameCount.set(k, new Set()).get(k); ps.add(c.parent); }
  const valueOf = new Map(); // catId → { brand, words }
  for (const c of P.idx.cats) {
    const ws = words(c.name), k = ws.join(' '), sqn = ws.join('');
    let brand = '';
    for (const w of [sqn].concat(ws)) { const ck = B.coreKey(w); if (w.length >= 2 && (brandN.get(ck) || 0) >= 3) { brand = ck; break; } }
    if (!brand) for (let i = 0; i + 1 < ws.length; i++) { const ck = B.coreKey(ws[i] + ws[i + 1]); if ((brandN.get(ck) || 0) >= 3) { brand = ck; break; } }
    const facet = (nameCount.get(k) || new Set()).size >= 2;
    if (brand || facet) valueOf.set(c.id, { brand, words: ws.filter((w) => w.length >= 3 && !/^(KAI|ΚΑΙ)$/.test(w)) });
  }
  const m = { fb, site, P, rules, size, fcount, joint, exclusive, examples, valueOf, brandN, groups: G.length, nRules: [...rules.values()].reduce((a, l) => a + l.length, 0) };
  if (sig) memo.set(site, { sig, m });
  return m;
}
function catalogVersion(site) { try { const c = require('./catalog').load(site); return (c.syncedAt || '') + ':' + c.products.length; } catch (_) { return ''; } }

/** A person's yes / no on the category proposals of a rule → Map('ante>catId' → { yes, no }) (one per product). */
function feedback(site) {
  const out = new Map();
  try {
    const seen = new Set();
    for (const r of require('./decisionlog').recent({ field: 'cats', n: 3000, learn: true }) || []) {
      if (site && r.site !== site) continue;
      // (1/12 audit: r.to is the SHORT text of the line — this read nothing, the learning of categories was dead) the
      // proposal as it was kept (toRaw)
      const to = r.toRaw && typeof r.toRaw === 'object' ? r.toRaw : r.to && typeof r.to === 'object' ? r.to : null;
      if (!to || !(to.kind || to.rule) || !to.id) continue;
      // (the person's answer is about «a product of this kind in this category» — it counts for the comparable products)
      const k = (to.kind || to.rule) + '>' + to.id, pk = k + '@' + r.pid;
      if (seen.has(pk)) continue; seen.add(pk);
      const e = out.get(k) || out.set(k, { yes: 0, no: 0 }).get(k);
      if (['approved', 'exported'].includes(r.status)) e.yes++; else if (r.status === 'rejected') e.no++;
    }
  } catch (_) { /* no history */ }
  return out;
}
const fbMemo = new Map();
function feedbackSig(site) {
  const c = fbMemo.get(site);
  if (c && Date.now() - c.at < 20000) return c.v;
  const v = feedbackSig0(site); fbMemo.set(site, { at: Date.now(), v }); return v;
}
function feedbackSig0(site) { const f = feedback(site); let s = 0; for (const v of f.values()) s += v.yes * 7 + v.no * 13; return f.size + ':' + s; }

function describe(m, ante) {
  const { idx } = m.P;
  return ante.split('&').map((x) => {
    const [t, ...rest] = x.split(':'); const v = rest.join(':');
    if (t === 'c') return `είναι στην «${idx.pathOf(Number(v)).join(' › ')}»`;
    if (t === 'b') return `είναι μάρκας ${v}`;
    if (t === 'k') return `ξεκινούν με «${v}»`;
    if (t === 'w') return `γράφουν «${v}»`;
    if (t === 'g') return `γράφουν «${v}»`;
    if (t === 'a') return `έχουν ${v.replace('=', ': ')}`;
    return x;
  }).join(' και ');
}

/**
 * The categories a product should ALSO be in (or, without one, its first) → [{ id, path, kind: add|primary|refine,
 * conf (the lower bound), pct, n, N, rule, why, examples }] — at most 2, the surest first.
 */
function suggest(site, p, opts) {
  const m = (opts && opts.model) || model(site, opts && opts.input);
  const { idx, isDefault } = m.P;
  const GR = require('./gunrules'), shop = m.gunShop || (m.gunShop = GR.shopOf(idx));
  if (!m.rowById) m.rowById = new Map(m.P.rows.map((r) => [r.p.id, r]));
  const r0 = m.rowById.get(p.id);
  const row = r0 && r0.p === p ? r0 : r0 && JSON.stringify(r0.p.cats) === JSON.stringify(p.cats) && r0.p.name === p.name ? r0 : prepare(site, { idx, products: [p] }).rows[0];
  if (!row) return [];
  const have = new Set(row.cats), haveAll = row.all;
  const leaves = row.cats.filter((id) => !row.cats.some((x) => x !== id && m.P.anc(x).includes(id)));
  const feats = row.f.filter((x) => m.rules.has(x) || x.startsWith('c:'));
  const antes = feats.filter((x) => m.rules.has(x));
  const cf = row.f.filter((x) => x.startsWith('c:')), of = row.f.filter((x) => !x.startsWith('c:') && !x.startsWith('k:'));
  for (const a of cf) for (const b of of) if (m.rules.has(a + '&' + b)) antes.push(a + '&' + b);
  const best = new Map();
  const B = require('./brands');
  const pBrand = p.brand ? B.coreKey(p.brand) : '';
  const title = ' ' + words(p.name).join(' ') + ' ';
  const kind = (row.f.find((x) => x.startsWith('k:')) || '');
  const kindN = kind ? (m.fcount.get(kind) || 0) : 0;
  const w2 = words(p.name).filter((w) => w.length >= 3 && !STOP.has(w) && !COLOUR.test(w) && !SIZE.test(w))[1] || '';
  const kind2 = w2 && /[Α-Ω]/.test(w2) ? 'k:' + w2 : '';
  const kind2N = kind2 ? (m.fcount.get(kind2) || 0) : 0;
  const roots = new Set(row.cats.map((id) => m.P.anc(id).slice(-1)[0]));
  // is the product of the value a category stands for (itself or one of its parents)?
  // (the brand FIELD is not trusted when the title names another known brand: GLOCK filed on a CZ / HK pistol)
  const tws = words(p.name);
  const otherBrand = tws.some((w, i) => { for (const k of [B.coreKey(w), i + 1 < tws.length ? B.coreKey(w + tws[i + 1]) : '']) if (k && k !== pBrand && (m.brandN.get(k) || 0) >= 3 && k.length >= 2 && !B.same(k, pBrand)) return true; return false; });
  const ofValue = (c) => m.P.anc(c).every((id) => { const v = m.valueOf.get(id); if (!v) return true; if (v.brand && pBrand === v.brand && (!otherBrand || title.includes(' ' + v.brand + ' ') || v.words.every((w) => title.includes(' ' + w + ' ')))) return true; return v.words.length > 0 && v.words.every((w) => title.includes(' ' + w + ' ')) || (v.brand && title.includes(' ' + v.brand + ' ')); });
  for (const a of antes) for (let r of m.rules.get(a)) {
    const c = r.c;
    if (have.has(c) || haveAll.has(c)) continue; // has it, or a child of it (a parent is never added)
    // a top category with subcategories says nothing new (the deeper one is the proposal)
    if (!m.P.idx.byId.get(c).parent && m.P.idx.cats.some((x) => x.parent === c) && row.cats.length) continue;
    if (!ofValue(c)) continue;
    // (31/12) the facts of guns come before any count: an air pistol never among the real ones (lib/gunrules.js)
    if (GR.conflict(p.name, m.P.idx.pathOf(c).join(' › '), shop)) continue;
    // the kind of the product contradicts it (≥4 products of this kind, <20% of them there) — the kind is the strongest sign
    if (kindN >= MIN_SUP && ((m.joint.get(kind + '>' + c) || 0) / kindN) < 0.2) continue;
    // (the first word may be a describing one — ΜΕΤΑΧΕΙΡΙΣΜΕΝΟ ΔΙΚΑΝΟ: the second word, when it is a kind of its own, vetoes too)
    if (kind2N >= MIN_SUP && ((m.joint.get(kind2 + '>' + c) || 0) / kind2N) < 0.2) continue;
    // a rare kind: one word / the brand alone never moves it to ANOTHER branch of the tree
    const strong = /(^|&)(c|k):/.test(a);
    if (!strong && row.cats.length && !roots.has(m.P.anc(c).slice(-1)[0])) continue;
    if (!strong && r.lb < 0.7) continue;
    if (leaves.some((l) => m.exclusive(l, c))) continue; // the shop keeps them apart
    const anc = m.P.anc(c);
    const refine = anc.some((x) => have.has(x));
    // a child of a category it has: only when it is in that parent alone (no other child of it)
    if (refine && row.cats.some((x) => x !== c && m.P.anc(x).slice(1).some((y) => have.has(y) && anc.includes(y)))) continue;
    // a person's yes / no on «this kind of product in this category»: two no's and no yes → never; else the bound moves
    const f0 = (m.fb && kind && m.fb.get(kind + '>' + c)) || null;
    if (f0 && f0.no >= 2 && !f0.yes) continue;
    if (f0) { const n1 = r.n + f0.yes, N1 = r.N + f0.yes + f0.no; r = Object.assign({}, r, { n: n1, N: N1, conf: n1 / N1, lb: wilson(n1, N1), fb: f0 }); if (r.conf < MIN_CONF || r.lb < MIN_LB) continue; }
    const cur = best.get(c);
    if (!cur || r.lb > cur.r.lb || (r.lb === cur.r.lb && a.length > cur.a.length)) best.set(c, { r, a, refine });
  }
  // a category of ANOTHER brand (AMOMAX product in «EARMOR»): wrong by the registry and the title — the right brand's
  // category is proposed in its place (a person approves; the other categories stay)
  const wrongCats = row.cats.filter((id) => { const v = m.valueOf.get(id); return v && v.brand && pBrand && v.brand !== pBrand && !B.same(v.brand, pBrand) && !title.includes(' ' + v.brand + ' ') && !v.words.every((w) => title.includes(' ' + w + ' ')); });
  if (wrongCats.length && !otherBrand) {
    for (const a of antes) for (const r of m.rules.get(a)) {
      const c = r.c; const v = m.valueOf.get(c);
      if (!v || v.brand !== pBrand || have.has(c) || best.has(c)) continue;
      best.set(c, { r, a, refine: false, move: wrongCats });
    }
  }
  // two proposals in the same branch: the deeper one (the parent comes with it)
  let list = [...best.entries()].map(([c, x]) => ({ c, ...x }));
  list = list.filter((x) => !list.some((y) => y.c !== x.c && m.P.anc(y.c).includes(x.c)));
  list.sort((a, b) => b.r.lb - a.r.lb);
  return list.slice(0, 2).map((x) => {
    const path = idx.pathOf(x.c).join(' › ');
    const pk = !row.cats.length ? 'primary' : x.move ? 'move' : x.refine ? 'refine' : 'add';
    const why0 = `Από τα ${x.r.N} ανεξάρτητα προϊόντα που ${describe(m, x.a)}, τα ${x.r.n} (${Math.round(x.r.conf * 100)}%) είναι ${pk === 'add' ? 'ΚΑΙ ' : ''}στην «${path}».` + (x.r.fb ? ` (Οι αποφάσεις σου: ${x.r.fb.yes} ναι / ${x.r.fb.no} όχι.)` : '') + (pk === 'add' ? ' Οι κατηγορίες που έχει μένουν.' : '');
    const why = why0 + (x.move ? ` Είναι τώρα στην «${x.move.map((id) => idx.pathOf(id).join(' › ')).join('», «')}», κατηγορία άλλης μάρκας (η μάρκα του είναι ${p.brand}): βγαίνει από εκεί.` : '');
    return { kindKey: kind, id: x.c, path, kind: pk, remove: x.move || [], conf: Math.round(x.r.lb * 100) / 100, pct: Math.round(x.r.conf * 100), n: x.r.n, N: x.r.N, rule: x.a, why, examples: (m.examples.get(x.c) || []).slice(0, 3) };
  });
}

/**
 * The dimensions of the tree (a name that is a subcategory under ≥2 parents: ΕΛΛΗΝΙΚΗ ΑΣΤΥΝΟΜΙΑ, 5.11 TACTICAL) and the
 * gaps: products that name a value of a dimension, in a branch that has that dimension for OTHER values only (the
 * branch has ≥2 such children) and not this one → [{ parent, value, products: [{ id, name }], n, siblings }]
 */
function gaps(site, input) {
  const P = prepare(site, input);
  const { idx } = P;
  const byName = new Map();
  for (const c of idx.cats) { if (P.isDefault(c.id) || !c.parent) continue; const k = words(c.name).join(' '); if (k.length < 3) continue; (byName.get(k) || byName.set(k, []).get(k)).push(c); }
  const facets = new Map([...byName].filter(([, l]) => new Set(l.map((c) => c.parent)).size >= 2));
  const children = new Map();
  for (const c of idx.cats) if (c.parent) (children.get(c.parent) || children.set(c.parent, []).get(c.parent)).push(c);
  let m0 = null;
  // (only dimensions that are not brands — the brand subcategories are lib/catstructure.js's — nor colours, nor kinds
  //  of product: a body, a service, a series; real catalog 30/11: 2.494 «gaps» of brands / MULTICAM → noise)
  const B = require('./brands');
  const brandKeys = new Set(P.rows.filter((r) => r.p.brand).map((r) => B.coreKey(r.p.brand)));
  try { if (!input) for (const k of require('./catalog').knownBrands().keys()) brandKeys.add(B.coreKey(k)); } catch (_) { /* tests */ }
  const firstWords = new Map(); for (const r of P.rows) { const w = words(r.p.name)[0]; if (w) { firstWords.set(w, (firstWords.get(w) || 0) + 1); const pf = '^' + w.slice(0, 5); firstWords.set(pf, (firstWords.get(pf) || 0) + 1); } }
  // (9/12) a category named like a brand BY ITS OWN PRODUCTS: a Latin name that most of them write right after the kind
  // — «ΑΕΡΟΒΟΛΟ NORICA …», «ΦΑΚΟΣ FENIX PD36R» — is a brand even when their brand field is empty (real catalog: FENIX of
  // the torches looked like a «dimension» of the tree and «ΑΕΡΟΒΟΛΑ ΤΥΦΕΚΙΑ › FENIX» was proposed for COMETA FENIX)
  const greek = /[\u0370-\u03ff\u1f00-\u1fff]/;
  const titleBrandCats = new Set();
  {
    const tally = new Map();
    for (const r of P.rows) {
      const raw = U.decodeEntities(String(r.p.name || '')).toUpperCase().split(/[^A-Z0-9\u0370-\u03ff\u1f00-\u1fff.]+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
      const lead = raw.findIndex((w) => !greek.test(w) && !/^\d/.test(w));
      const after = lead >= 0 ? words(raw.slice(lead).join(' ')) : [];
      for (const id of r.cats) {
        const c = idx.byId.get(id);
        if (!c || greek.test(c.name || '')) continue;
        const cw = words(c.name);
        if (!cw.length) continue;
        const t = tally.get(id) || tally.set(id, { hit: 0, n: 0 }).get(id);
        t.n++;
        if (after.slice(0, cw.length).join(' ') === cw.join(' ')) t.hit++;
      }
    }
    for (const [id, t] of tally) if (t.hit >= 2 && t.hit / t.n >= 0.6) titleBrandCats.add(words(idx.byId.get(id).name).join(' '));
  }
  const isBrand = (name) => { const ws = words(name); return brandKeys.has(B.coreKey(ws.join(''))) || ws.some((w) => w.length >= 3 && brandKeys.has(B.coreKey(w))) || !!B.resolve(name) || titleBrandCats.has(ws.join(' ')); };
  const isColour = (name) => { try { return require('./market').coloursOf(name).size > 0 && words(name).length <= 2; } catch (_) { return false; } };
  const isKind = (name) => { const w = words(name)[0] || ''; return (firstWords.get(w) || 0) >= MIN_SUP || (w.length >= 4 && (firstWords.get('^' + w.slice(0, 5)) || 0) >= MIN_SUP) || (firstWords.get(w.replace(/(Α|Ε|ΕΣ|ΟΙ|ΙΑ|ΑΔΕΣ|S)$/, '')) || 0) >= MIN_SUP || /^(T-?SHIRT|ΓΑΝΤΙ|ΚΑΠΕΛ|ΠΑΝΤΕΛΟΝ|ΜΠΟΥΦΑΝ|ΦΟΥΤΕΡ|ΖΩΝ|ΘΗΚ|ΣΑΚΙΔ)/.test(w); };
  const plain = (name) => !isBrand(name) && !isColour(name) && !isKind(name);
  for (const k of [...facets.keys()]) { const nm = (facets.get(k)[0] || {}).name || k; if (!plain(nm)) facets.delete(k); }
  // a value of the same dimension: a name whose siblings are ≥2 values (ΠΟΛΕΜΙΚΗ ΑΕΡΟΠΟΡΙΑ beside ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ,
  // ΕΛΛΗΝΙΚΗ ΑΣΤΥΝΟΜΙΑ under the patches) — the tree itself says it is a body like them
  for (const [, kids] of children) {
    const vals = kids.filter((c) => facets.has(words(c.name).join(' ')));
    if (vals.length < 2) continue;
    for (const c of kids) { const k = words(c.name).join(' '); if (k.length >= 3 && !facets.has(k)) facets.set(k, byName.get(k) || [c]); }
  }
  for (const k of [...facets.keys()]) { const nm = (facets.get(k)[0] || {}).name || k; if (!plain(nm)) facets.delete(k); }
  // a branch with ≥2 facet children (its dimension)
  const out = new Map();
  for (const r of P.rows) {
    const t = ' ' + words(r.p.name).join(' ') + ' ';
    // (without a category: where the engine would put it first)
    let all = r.all;
    if (!r.cats.length) { m0 = m0 || model(site, input); const s0 = suggest(site, r.p, { model: m0 })[0]; if (s0) { all = new Set(P.anc(s0.id)); } }
    // (the words right after its brand — «COMETA MOD. FENIX 400» — are its line / model, never a value of the tree)
    const tw = words(r.p.name), bw = words(r.p.brand);
    let mpos = -1;
    { const i = bw.length ? tw.indexOf(bw[0]) : -1; if (i >= 0) { mpos = i + 1; while (mpos < tw.length && bw.includes(tw[mpos])) mpos++; if (/^(MOD|MODEL|ΜΟΝΤΕΛΟ|MOΔEΛO)$/.test(tw[mpos] || '')) mpos++; } }
    for (const [k, list] of facets) {
      if (!t.includes(' ' + k + ' ')) continue;
      if (list.some((c) => all.has(c.id))) continue; // already in a category of that value
      if (mpos >= 0 && tw.slice(mpos, mpos + k.split(' ').length).join(' ') === k) continue;
      // the branches of this product (its categories' parents) that hold other values of dimensions
      for (const id of all) {
        const kids = children.get(id) || [];
        const fk = kids.filter((c) => facets.has(words(c.name).join(' ')) && plain(c.name));
        if (fk.length < 2 || kids.some((c) => words(c.name).join(' ') === k)) continue;
        // (already in a brand's subcategory of this branch: the branch is split by brand for it — a brand's own
        //  category is split by its lines, not by a value beside the brands)
        if (kids.some((c) => r.cats.includes(c.id) && isBrand(c.name))) continue;
        const key = id + '|' + k;
        const e = out.get(key) || out.set(key, { parentId: id, parent: idx.pathOf(id).join(' › '), value: list[0].name, siblings: fk.slice(0, 6).map((c) => c.name), elsewhere: list.map((c) => idx.pathOf(c.id).join(' › ')).slice(0, 3), products: [] }).get(key);
        if (e.products.length < 50) e.products.push({ id: r.p.id, name: r.p.name });
      }
    }
  }
  return [...out.values()].map((e) => Object.assign(e, { n: e.products.length, propose: e.products.length >= 2 })).sort((a, b) => b.n - a.n);
}

/**
 * A measurement on the REAL catalog, with what the shop already did as the answer: products with ≥2 independent
 * categories, one category hidden at a time (k folds: learnt WITHOUT the hidden products) — does the engine propose it?
 * → { tested, found (recall), proposals, right (hidden category proposed), precisionLB, examples }
 * precisionLB is a LOWER bound: a proposal of another category may still be right (nobody checked it).
 */
function evaluate(site, input, k) {
  const P = prepare(site, input);
  const folds = Math.max(2, k || 5);
  const multi = P.rows.filter((r) => r.cats.filter((id) => !r.cats.some((x) => x !== id && P.anc(x).includes(id))).length >= 2);
  const R = { site, tested: 0, found: 0, proposals: 0, right: 0, wrongish: 0, examples: [], missed: [] };
  for (let f = 0; f < folds; f++) {
    const test = multi.filter((r, i) => i % folds === f);
    const exclude = new Set(test.map((r) => r.p.id));
    const m = model(site, input || { idx: P.idx, products: P.rows.map((r) => r.p) }, { exclude, feedback: new Map() });
    for (const r of test) {
      const leaves = r.cats.filter((id) => !r.cats.some((x) => x !== id && P.anc(x).includes(id)));
      const hidden = leaves[leaves.length - 1];
      const keep = r.cats.filter((id) => id !== hidden && !(P.anc(hidden).includes(id) && !leaves.filter((l) => l !== hidden).some((l) => P.anc(l).includes(id))));
      const q = Object.assign({}, r.p, { cats: keep });
      const s = suggest(site, q, { model: Object.assign({}, m, { P: Object.assign({}, m.P, { rows: [] }) }) });
      R.tested++;
      R.proposals += s.length;
      const hit = s.find((x) => x.id === hidden || P.anc(hidden).includes(x.id) && x.id === hidden);
      if (hit) { R.found++; R.right++; if (R.examples.length < 8) R.examples.push(`${r.p.name.slice(0, 60)} → «${hit.path}» (${hit.pct}%, ${hit.n}/${hit.N})`); }
      else if (R.missed.length < 8) R.missed.push(`${r.p.name.slice(0, 60)} — κρυφή: «${P.idx.pathOf(hidden).join(' › ')}»`);
      R.wrongish += s.filter((x) => x.id !== hidden).length;
    }
  }
  R.recall = R.tested ? Math.round((1000 * R.found) / R.tested) / 10 : 0;
  R.precisionLB = R.proposals ? Math.round((1000 * R.right) / R.proposals) / 10 : 0;
  return R;
}

/** The whole site: every product's proposals (for «Υγεία καταλόγου» and the measurement). */
function scan(site, input) {
  const m = model(site, input);
  const out = { site, products: m.P.rows.length, groups: m.groups, rules: m.nRules, add: 0, primary: 0, refine: 0, move: 0, items: [] };
  for (const r of m.P.rows) {
    const s = suggest(site, r.p, { model: m });
    for (const x of s) { out[x.kind]++; if (out.items.length < 2000) out.items.push(Object.assign({ pid: r.p.id, name: r.p.name }, x)); }
  }
  return out;
}

function reset() { memo.clear(); fbMemo.clear(); }

module.exports = { model, warmGen, suggest, gaps, evaluate, scan, feedback, wilson, reset, MIN_SUP, MIN_CONF, MIN_CAT };
