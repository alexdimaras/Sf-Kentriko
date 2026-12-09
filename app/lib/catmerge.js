'use strict';
// SF Κέντρο — categories that are the same category twice (asked 9/12: «ενοποίηση κατηγοριών… δεν θέλω να ψάχνεις
// από άλλα site, μας ενδιαφέρουν οι δικές μας»). ONLY the shop's own tree and products are read: two categories under
// the same parent whose names are the same one (ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ twice, ΖΩΝΗ / ΖΩΝΕΣ, HOPPE'S / HOPPES, the same
// brand by the registry, one letter apart) and a subcategory named like its parent (ΣΑΚΙΔΙΑ › ΣΑΚΙΔΙΑ).
// What is NOT the same: MPACT 2 / MPACT 3, GRADE I / GRADE II, 4.5MM / 5.5MM (a number or a numeral tells them
// apart), ΣΑΚΙΔΙΑ / ΣΤΡΑΤΙΩΤΙΚΑ ΣΑΚΙΔΙΑ (the general one and a kind of it), two categories that only share products
// (a brand and a calibre of the same pellets are two dimensions, not one category).
// The action is the one the approvals already have: the products of the one leave it and go to the other
// (fixes.setManualMany, cats {id, add, remove}: a preview, every product can be left out, undone in «Πρόσφατα»).
// Nothing is written to a site: the file of the Διορθώσεις moves them, and the empty category is deleted by the person
// in WooCommerce (a link to its page) — a category is never made or deleted by the program.
const U = require('./util');

const sq = (s) => U.foldKey(U.decodeEntities(String(s || '')).replace(/[’'`´]/g, '')).replace(/[^A-Z0-9Α-Ω]/g, '');
const wordsOf = (s) => U.foldKey(U.decodeEntities(String(s || '')).replace(/[’'`´]/g, '')).split(/[^A-Z0-9Α-Ω.]+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
const NUMERAL = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|Α|Β|Γ|Δ|Ε)$/;
const hasDigit = (w) => /\d/.test(w);

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const stemSame = (a, b) => { try { return require('./kinds').sameStem(a, b); } catch (_) { return a === b; } };

/**
 * Why two categories of the same parent are one category → { how, sure, text } · null (they are two).
 * sure: the same name (letters, order, singular / plural, the same brand by the registry) · not sure: one letter.
 */
function sameCategory(a, b) {
  const A = sq(a), B = sq(b);
  if (!A || !B) return null;
  if (A === B) return { how: 'same', sure: true, text: 'Το ίδιο όνομα (μόνο κενά / σημεία / τόνοι αλλάζουν)' };
  const wa = wordsOf(a), wb = wordsOf(b);
  if (wa.length > 1 && wa.length === wb.length && wa.slice().sort().join(' ') === wb.slice().sort().join(' ')) return { how: 'order', sure: true, text: 'Οι ίδιες λέξεις με άλλη σειρά' };
  // the words that differ: a number or a numeral always tells two categories apart (MPACT 2 / 3, GRADE I / II, 4.5MM / 5.5MM)
  if (wa.length === wb.length) {
    const diff = wa.map((w, i) => [w, wb[i]]).filter(([x, y]) => x !== y);
    const plain = diff.every(([x, y]) => !hasDigit(x) && !hasDigit(y) && !NUMERAL.test(x) && !NUMERAL.test(y) && x.length >= 4 && y.length >= 4);
    if (diff.length && plain && diff.every(([x, y]) => stemSame(x, y))) return { how: 'stem', sure: true, text: 'Ενικός / πληθυντικός της ίδιας λέξης' };
    if (diff.length === 1 && plain) {
      const [x, y] = diff[0];
      if (Math.min(x.length, y.length) >= 5 && /^[A-ZΑ-Ω]+$/.test(x + y) && lev(x, y) === 1) return { how: 'typo', sure: false, text: `Μία διαφορά γράμματος («${a}» / «${b}»): μάλλον ορθογραφικό` };
    }
  }
  // the same brand by the registry (an alias, an abbreviation, a misspelling it knows) — never two the registry keeps apart
  try {
    const R = require('./brands');
    const ra = R.resolve(a), rb = R.resolve(b);
    if (ra && rb && !R.distinct(a, b) && R.same(a, b)) return { how: 'brand', sure: true, text: `Η ίδια μάρκα (${ra.canon}) με δύο γραφές — μητρώο μαρκών` };
  } catch (_) { /* no registry: by the name only */ }
  return null;
}

/**
 * Two names that only LOOK alike (ΚΑΡΑΜΠΙΝΕΣ BENELLI / ΚΑΡΑΜΠΙΝΕΣ BERETTA BENELLI IBERICA, ΤΥΦΕΚΙΑ CZ / ΤΥΦΕΚΙΑ LUVO/CZ,
 * MULTITASK / MULTI TASK HYBRID) → { how: 'similar', sure: false, text } · null. Only Latin words added (a brand, a
 * line), never a Greek one (ΖΩΝΕΣ / ΖΩΝΕΣ ΕΞΑΡΤΗΣΗΣ ΑΣΤΥΝΟΜΙΑΣ is the general one and a kind of it) or a number
 * (MPACT / MPACT 2). Only for the person to look at: never a ready answer.
 */
function similarCategory(a, b) {
  // (the words as written: a Greek word of Latin-looking letters — ΜΑΚΡΙΑ — is still Greek)
  const raw = (x) => U.stripTonos(U.decodeEntities(String(x || '')).replace(/[’'`´]/g, '')).toUpperCase().split(/[^A-Z0-9\u0370-\u03ff.]+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
  const wa = raw(a), wb = raw(b);
  if (!wa.length || !wb.length || wa.length === wb.length) return null;
  const [s, l] = wa.length < wb.length ? [wa, wb] : [wb, wa];
  const ks = new Set(s.map(sq)), kl = new Set(l.map(sq));
  const extra = l.filter((w) => !ks.has(sq(w)));
  if (![...ks].every((k) => kl.has(k)) || !extra.length) return null;
  if (!extra.every((w) => /^[A-Z][A-Z]+$/.test(w) && !NUMERAL.test(w))) return null;
  const [S, L] = wa.length < wb.length ? [a, b] : [b, a];
  return { how: 'similar', sure: false, text: `Παρόμοιο όνομα: η «${L}» έχει ό,τι και η «${S}» και ακόμη «${extra.join(' ')}» — δες αν είναι το ίδιο` };
}
function compactSimilar(a, b) {
  const A = sq(a), B = sq(b);
  if (A === B || Math.min(A.length, B.length) < 6 || !/^[A-Z]+$/.test(A + B)) return null;
  const [s, l] = A.length < B.length ? [A, B] : [B, A];
  if (!l.startsWith(s) || wordsOf(a).length === wordsOf(b).length) return null;
  return { how: 'similar', sure: false, text: `Παρόμοιο όνομα («${a}» / «${b}»): δες αν είναι το ίδιο` };
}

/** The term page of a category in WooCommerce (to delete the empty one / to write its description) — by the person. */
function editUrl(site, id) {
  let base = '';
  try { base = require('./catalog').siteUrl(site) || ''; } catch (_) { base = ''; }
  return base ? `${base.replace(/\/+$/, '')}/wp-admin/term.php?taxonomy=product_cat&tag_ID=${Number(id)}&post_type=product` : '';
}

/** Products a person already approved to leave a category (they wait in Διορθώσεις for the file). */
function leaving(site) {
  let man = {};
  try { man = require('./store').read('fixes-manual', null) || {}; } catch (_) { man = {}; }
  const out = new Map(); // catId → Set(pid)
  for (const [k, rec] of Object.entries(man)) {
    if (!k.startsWith(site + ':')) continue;
    const to = rec && rec.cats && rec.cats.to;
    if (!to || !Array.isArray(to.remove)) continue;
    const pid = Number(k.slice(site.length + 1));
    for (const id of to.remove) (out.get(Number(id)) || out.set(Number(id), new Set()).get(Number(id))).add(pid);
  }
  return out;
}

/**
 * The groups of one site → [{ key, site, parentId, parent, sure, why: [text], keep: {…}, others: [{…, acts}], acts }].
 * input (tests): { idx, products }. The category KEPT: the one with the most products, then the one with a
 * description, then the older one (smaller id) — the person can choose the other one («Ή κράτα την …»).
 */
function groups(site, input) {
  const catalog = input ? null : require('./catalog');
  const idx = input ? input.idx : catalog.categoryIndex(site);
  const products = (input ? input.products : catalog.load(site).products).filter((p) => p.type !== 'variation');
  const cats = [...new Map(idx.cats.map((c) => [c.id, c])).values()];
  const byCat = new Map();
  for (const p of products) for (const id of p.cats || []) (byCat.get(id) || byCat.set(id, []).get(id)).push(p);
  const kids = new Map();
  for (const c of cats) if (c.parent) (kids.get(c.parent) || kids.set(c.parent, []).get(c.parent)).push(c);
  const pathOf = (id) => idx.pathOf(id).join(' › ');
  const left = input && input.leaving ? input.leaving : leaving(site);
  // union of the pairs, sibling by sibling
  const parent = new Map(), why = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const join = (a, b, w) => { parent.has(a) || parent.set(a, a); parent.has(b) || parent.set(b, b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); (why.get(a) || why.set(a, []).get(a)).push(w); };
  const sib = new Map();
  for (const c of cats) (sib.get(c.parent || 0) || sib.set(c.parent || 0, []).get(c.parent || 0)).push(c);
  for (const list of sib.values()) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const w = sameCategory(list[i].name, list[j].name);
      if (w) join(list[i].id, list[j].id, Object.assign({ a: list[i].id, b: list[j].id }, w));
    }
  }
  const out = [];
  const n = (id) => (byCat.get(id) || []).length;
  const no = input && input.dismissed ? input.dismissed : dismissed();
  const member = (c) => ({ id: c.id, name: c.name, n: n(c.id), wc: Number(c.count) || 0, kids: (kids.get(c.id) || []).length, desc: !!(c.desc && U.collapse(String(c.desc).replace(/<[^>]+>/g, ' ')).length >= 40), url: c.url || '', edit: editUrl(site, c.id) });
  const rank = (x, y) => (y.n - x.n) || ((y.desc ? 1 : 0) - (x.desc ? 1 : 0)) || (x.id - y.id);
  const byRoot = new Map();
  for (const id of parent.keys()) (byRoot.get(find(id)) || byRoot.set(find(id), []).get(find(id))).push(id);
  for (const ids of byRoot.values()) {
    const ms = ids.map((id) => member(idx.byId.get(id))).sort(rank);
    const ws = ids.flatMap((id) => why.get(id) || []);
    out.push(build(site, { parentId: idx.byId.get(ids[0]).parent || 0, members: ms, why: ws, sure: ws.every((w) => w.sure), byCat, left, pathOf, kind: 'same' }));
  }
  // names that only look alike, two at a time (never chained): the person says if they are one
  const shownEmpty = new Set();
  for (const list of sib.values()) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (parent.has(a.id) || parent.has(b.id) || (kids.get(a.id) || []).length || (kids.get(b.id) || []).length) continue;
      const w = similarCategory(a.name, b.name) || compactSimilar(a.name, b.name);
      if (!w) continue;
      // (a category with nothing in it is shown once, next to the first one it looks like)
      const empty = [a, b].find((c) => !n(c.id));
      if (empty && shownEmpty.has(empty.id)) continue;
      if (empty) shownEmpty.add(empty.id);
      const ms = [member(a), member(b)].sort(rank);
      out.push(build(site, { parentId: a.parent || 0, members: ms, why: [w], sure: false, byCat, left, pathOf, kind: 'similar' }));
    }
  }
  // a subcategory with the name of its parent (ΣΑΚΙΔΙΑ › ΣΑΚΙΔΙΑ): it adds nothing — its products to the parent
  for (const c of cats) {
    const p = idx.byId.get(c.parent);
    if (!p || sq(p.name) !== sq(c.name) || (kids.get(c.id) || []).length) continue;
    const keep = Object.assign(member(p), { parentOf: true });
    out.push(build(site, { parentId: p.id, members: [keep, member(c)], why: [{ how: 'parent', sure: false, text: `Υποκατηγορία με το ίδιο όνομα με τη γονική «${p.name}»: δεν ξεχωρίζει τίποτα` }], sure: false, byCat, left, pathOf, kind: 'parent' }));
  }
  // what the person said is NOT one category stays out (Όχι, είναι διαφορετικές: undone from the same screen)
  for (const g of out) if (no[g.key]) Object.assign(g, { dismissed: no[g.key], status: 'no' });
  const order = { todo: 0, waiting: 1, empty: 2, hidden: 3, tree: 4, no: 9 };
  return out.sort((a, b) => (order[a.status] - order[b.status]) || (b.sure - a.sure) || (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || (b.moving - a.moving) || a.parent.localeCompare(b.parent, 'el'));
}
const KIND_ORDER = { same: 0, parent: 1, similar: 2 };

// ---------- «Όχι, είναι διαφορετικές» (remembered, undoable) ----------
const NO_FILE = 'catmerge-no';
function dismissed() { try { return require('./store').read(NO_FILE, null) || {}; } catch (_) { return {}; } }
/** The person's answer on a group: 'different' (it stays out) · 'undo' (it comes back). */
function decide(key, verdict, by) {
  const k = String(key || '').slice(0, 200);
  if (!/^(sf|st):[\d-]+$/.test(k)) throw new Error('Άγνωστη ομάδα κατηγοριών.');
  const store = require('./store');
  const cur = Object.assign({}, dismissed());
  if (verdict === 'undo') delete cur[k];
  else if (verdict === 'different') cur[k] = { by: String(by || '').slice(0, 60), at: U.nowIso() };
  else throw new Error('Άγνωστη απάντηση.');
  store.write(NO_FILE, cur);
  return { key: k, verdict };
}

function build(site, g) {
  // (two categories with ONE name — ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ twice — are told apart by their number; a parent and its child by
  // their place)
  const twice = new Set(g.members.map((m) => sq(m.name))).size < g.members.length;
  const members = g.members.map((m, i) => Object.assign({}, m, { label: g.kind === 'parent' ? `${m.name} (${i === 0 ? 'γονική' : 'υποκατηγορία'})` : twice ? `${m.name} #${m.id}` : m.name }));
  const [keep, ...rest] = members;
  const others = [];
  let moving = 0, waiting = 0;
  for (const o of rest) {
    const gone = g.left.get(o.id) || new Set();
    const all = g.byCat.get(o.id) || [];
    const prods = all.filter((p) => !gone.has(p.id));
    const done = all.length - prods.length;
    moving += prods.length; waiting += done;
    const acts = [];
    const note = `Τα προϊόντα φεύγουν από την «${o.label}» και μπαίνουν στην «${keep.label}» (όσα είναι ήδη και στις δύο, απλώς φεύγουν από την «${o.label}»). Γίνεται όταν κάνεις εισαγωγή του αρχείου των Διορθώσεων στο WooCommerce· μετά σβήνεις την άδεια «${o.label}» με το χέρι.`;
    if (o.kids) {
      acts.push(o.edit ? { do: 'link', url: o.edit, label: `Άνοιξε την «${o.label}» στο WooCommerce`, note: 'Έχει υποκατηγορίες: άλλαξε εκεί τη γονική τους (ή μετακίνησέ τες) — το πρόγραμμα δεν αλλάζει το δέντρο.' } : null);
    } else if (prods.length) {
      acts.push({ do: 'many', field: 'cats', value: { id: keep.id, add: true, remove: [o.id] }, items: prods.slice(0, 500).map((p) => ({ site, id: p.id, name: p.name })), label: `Μετακίνησε ${prods.length === 1 ? 'το 1' : 'τα ' + prods.length} στην «${keep.label}»`, primary: g.sure, via: 'Ενοποίηση κατηγοριών', parent: g.pathOf(g.parentId), note });
      // the other way round: the person keeps this name (only between two siblings, never into the parent's place)
      const kp = (g.byCat.get(keep.id) || []).filter((p) => !(g.left.get(keep.id) || new Set()).has(p.id));
      if (g.kind === 'same' && !twice && !keep.kids && kp.length && kp.length <= 500) {
        acts.push({ do: 'many', field: 'cats', value: { id: o.id, add: true, remove: [keep.id] }, items: kp.map((p) => ({ site, id: p.id, name: p.name })), label: `Ή κράτα την «${o.label}» (${kp.length} από την άλλη)`, ghost: true, via: 'Ενοποίηση κατηγοριών', parent: g.pathOf(g.parentId), note: `Τα προϊόντα της «${keep.label}» πάνε στην «${o.label}»· μετά σβήνεις την άδεια «${keep.label}» με το χέρι.` });
      }
    } else if (o.edit && !done && o.wc > 0) {
      // (WooCommerce counts products the shop does not show — hidden, drafts: they are moved there, by the person)
      acts.push({ do: 'link', url: o.edit, label: `Άνοιξε την «${o.label}» στο WooCommerce`, note: `Το WooCommerce μετρά ${o.wc} προϊόντα εδώ που δεν φαίνονται στο κατάστημα (κρυφά ή πρόχειρα): μετακίνησέ τα εκεί πριν τη σβήσεις.` });
    } else if (o.edit) {
      acts.push({ do: 'link', url: o.edit, label: done ? `Μετά την εισαγωγή: σβήσε την «${o.label}»` : `Σβήσε την άδεια «${o.label}» στο WooCommerce`, ghost: !!done, note: done ? `${done} προϊόντα εγκρίθηκαν να φύγουν (περιμένουν το αρχείο των Διορθώσεων)· μόλις κάνεις εισαγωγή, η «${o.label}» μένει άδεια.` : 'Άδεια κατηγορία: σβήνεται με το χέρι στο WooCommerce (Προϊόντα → Κατηγορίες).' });
    }
    if (o.desc && !keep.desc) acts.push({ do: 'link', url: o.edit, label: `Η «${o.label}» έχει περιγραφή: αντέγραψέ τη πρώτα`, ghost: true, note: `Η «${keep.label}» δεν έχει περιγραφή· πριν σβήσεις την «${o.label}», πέρασε την περιγραφή της στην «${keep.label}».` });
    others.push(Object.assign({}, o, { moving: prods.length, waiting: done, acts: acts.filter(Boolean) }));
  }
  const parent = g.pathOf(g.parentId) || '(πρώτο επίπεδο)';
  const status = moving ? 'todo' : waiting ? 'waiting' : others.some((o) => o.kids) ? 'tree' : others.some((o) => o.wc > 0) ? 'hidden' : 'empty';
  // (a pair that only looks alike: nothing is ready — the person looks, then moves or says «διαφορετικές»)
  if (g.kind === 'similar') for (const o of others) for (const a of o.acts) if (a.do === 'many') { a.primary = false; }
  return {
    key: site + ':' + g.members.map((m) => m.id).sort((a, b) => a - b).join('-'), site, kind: g.kind, parentId: g.parentId, parent, sure: g.sure,
    why: [...new Set(g.why.map((w) => w.text))], keep, others, moving, waiting, status,
    text: `${members.map((m) => `«${m.label}» (${m.n})`).join(' + ')} στην «${parent}»`,
  };
}

/** For the health of the catalog and the Κέντρο εργασιών: the groups with work in them, counted. */
function summary(site, input) {
  const list = groups(site, input);
  return { site, groups: list.filter((g) => g.status !== 'no').length, todo: list.filter((g) => g.status === 'todo').length, sure: list.filter((g) => g.sure && g.status === 'todo').length, products: list.reduce((s, g) => s + g.moving, 0), waiting: list.reduce((s, g) => s + g.waiting, 0) };
}

module.exports = { groups, summary, sameCategory, similarCategory, decide, dismissed, editUrl, sq };
