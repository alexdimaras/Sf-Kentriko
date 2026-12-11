'use strict';
// SF Κέντρο — «Κατηγορίες» as a screen of its own (asked 10/12: «ΜΑΡΚΕΣ και κατηγορίες… σε ξεχωριστές κατηγορίες που
// θα φαίνεται τι βρίσκει το πρόγραμμα»). One reading of a site's whole tree, every category with what the program found:
//   its kind (a brand's category — which brand and how sure the program is it IS a brand — or a category of a kind),
//   its products (its own, and with its subcategories), its description (has one / approved text waits to be pasted /
//   a ready text / none), the same category twice (catmerge), the subcategories its products wait for (catstructure).
// Pure reading: every decision stays where it was (the panels of Περιγραφές / Ίδιες / Νέες υποκατηγορίες).
const U = require('./util');

const stripLen = (s) => U.collapse(U.decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))).length;

/** → { site, at, counts, items: [{ id, name, parent, depth, path, n, nAll, wc, type, brand, brandLevel, brandLabel,
 *  brandCls, desc, flags: [{ id, label, cls }], kids }] } in the order of the tree. */
function overview(site) {
  const s = site === 'st' ? 'st' : 'sf';
  const CS = require('./catstructure');
  const S = CS.structure(s);
  const idx = S.idx;
  let saved = {};
  try { saved = require('./store').read('catdesc', null) || {}; } catch (_) { saved = {}; }
  const CD = require('./catdesc');
  // the same category twice (only what still waits for a decision)
  const dup = new Map();
  try {
    for (const g of require('./catmerge').groups(s)) {
      if (g.status === 'no') continue;
      for (const m of [g.keep].concat(g.others)) if (!dup.has(m.id)) dup.set(m.id, g.sure ? 'sure' : 'maybe');
    }
  } catch (_) { /* none */ }
  // the subcategories the products wait for, by their parent
  const newBy = new Map();
  try { for (const x of CS.newCategories(s)) if (!(x.certainty && x.certainty.provisional) && x.parentId) newBy.set(Number(x.parentId), (newBy.get(Number(x.parentId)) || 0) + 1); } catch (_) { /* none */ }
  // the brand of a brand's category, with its cross-check level (lib/brandview)
  const BV = require('./brandview');
  const levelMemo = new Map();
  const brandLevel = (key) => { if (!levelMemo.has(key)) { let st = null; try { st = BV.statusOf(key); } catch (_) { st = null; } levelMemo.set(key, st); } return levelMemo.get(key); };
  // the products of a category with all its subcategories (each product once)
  const allMemo = new Map();
  const allOf = (id, g) => {
    if (allMemo.has(id)) return allMemo.get(id);
    const seen = new Set((S.byCat.get(id) || []).map((p) => p.id));
    if (g < 8) for (const k of S.children.get(id) || []) for (const p of allOf(k, g + 1)) seen.add(p);
    allMemo.set(id, seen);
    return seen;
  };
  const count = (id) => allOf(id, 0).size;
  const items = [];
  const kidsOf = (id) => (S.children.get(id) || []).map((k) => idx.byId.get(k)).filter(Boolean).sort((a, b) => String(a.name).localeCompare(String(b.name), 'el'));
  const walk = (c, depth) => {
    if (depth > 8) return;
    const n = (S.byCat.get(c.id) || []).length;
    const all = count(c.id);
    const path = idx.pathOf(c.id).join(' › ');
    const bk = S.brandOf.get(c.id) || '';
    const st = bk ? brandLevel(bk) : null;
    const rec = saved[CD.keyOf(s, path)];
    const has = stripLen(c.desc) >= 20;
    const desc = has ? 'has' : rec && rec.status === 'approved' ? 'approved' : rec && rec.status === 'done' ? 'done' : n ? 'none' : 'empty';
    const flags = [];
    if (S.isDefault(c.id)) flags.push({ id: 'default', label: 'Προεπιλεγμένη (χωρίς κατηγορία)', cls: '' });
    if (dup.has(c.id)) flags.push({ id: 'dup', label: dup.get(c.id) === 'sure' ? 'Υπάρχει ίδια κατηγορία' : 'Μοιάζει με άλλη', cls: dup.get(c.id) === 'sure' ? 'warn' : '' });
    if (newBy.get(c.id)) flags.push({ id: 'new', label: `${newBy.get(c.id)} νέες υποκατηγορίες περιμένουν`, cls: 'warn' });
    if (!all && !(Number(c.count) > 0)) flags.push({ id: 'empty', label: 'Άδεια', cls: '' });
    else if (!all && Number(c.count) > 0) flags.push({ id: 'hidden', label: `${c.count} κρυφά προϊόντα στο WooCommerce`, cls: '' });
    if (st && ['notfound', 'notbrand', 'conflict'].includes(st.level)) flags.push({ id: 'brand', label: 'Μάρκα: ' + st.label, cls: 'crit' });
    items.push({ id: c.id, name: c.name, parent: c.parent || 0, depth, path, n, nAll: all, wc: Number(c.count) || 0,
      type: S.isDefault(c.id) ? 'default' : bk ? 'brand' : 'kind', brand: bk ? (st && st.canon) || bk : '', brandLevel: st ? st.level : '', brandLabel: st ? st.label : '', brandCls: st ? st.cls : '',
      desc, flags, kids: (S.children.get(c.id) || []).length, edit: require('./catmerge').editUrl(s, c.id) });
    for (const k of kidsOf(c.id)) walk(k, depth + 1);
  };
  const roots = idx.cats.filter((c) => !c.parent || !idx.byId.has(c.parent)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'el'));
  for (const c of roots) walk(c, 0);
  const real = items.filter((x) => x.type !== 'default');
  const counts = {
    total: real.length, withProducts: real.filter((x) => x.nAll).length,
    brand: real.filter((x) => x.type === 'brand').length, kind: real.filter((x) => x.type === 'kind').length,
    brandSure: real.filter((x) => x.type === 'brand' && ['verified', 'person'].includes(x.brandLevel)).length,
    hasDesc: real.filter((x) => x.desc === 'has' || x.desc === 'done').length, noDesc: real.filter((x) => x.desc === 'none').length, approved: real.filter((x) => x.desc === 'approved').length,
    dup: real.filter((x) => x.flags.some((f) => f.id === 'dup')).length, newSubs: [...newBy.values()].reduce((a, b) => a + b, 0), empty: real.filter((x) => x.flags.some((f) => f.id === 'empty')).length,
  };
  return { site: s, at: U.nowIso(), counts, items };
}

module.exports = { overview };
