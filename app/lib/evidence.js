'use strict';
// SF Κέντρο — ΑΠΟΔΕΙΞΕΙΣ ΑΝΑ ΠΗΓΗ, ΔΙΑΣΤΑΥΡΩΣΗ, ΚΑΤΑΣΤΑΣΗ ΕΡΕΥΝΑΣ (master prompt 30/11 §3, §6, §12.3).
//
// Ό,τι βρήκε κάθε μέρος του προγράμματος για ένα προϊόν (κατάλογοι ανταγωνιστών — έρευνα τιμών, έρευνα internet,
// αντιπρόσωποι, το άλλο μας site) σε ΜΙΑ μορφή ανά πηγή: κατάστημα, σύνδεσμος, τίτλος, μάρκα, SKU, MPN, EAN, χρώμα,
// τιμή, διαθεσιμότητα, φωτογραφίες, πότε διαβάστηκε, πώς ταιριάζει (ίδιο / οικογένεια / παρόμοιο) και ΓΙΑΤΙ.
// Διασταύρωση ανά πεδίο: ποιες ΑΝΕΞΑΡΤΗΤΕΣ πηγές λένε την ίδια τιμή (δύο σελίδες ενός domain = μία πηγή· σύγκριση
// τιμών / marketplace = όχι ανεξάρτητη μαρτυρία), ποιες διαφωνούν, τι λέει το δικό μας site.
// Κατάσταση έρευνας του προϊόντος (μία λέξη, με το τι λείπει, τι δοκιμάστηκε, γιατί σταμάτησε, τι να δει ο άνθρωπος):
//   documented · nothing_new · incomplete · limited · contradictory · needs_human · never
// Και για όλο τον κατάλογο: δείκτες αξιοπιστίας και ένα «εισερχόμενο» ανθρώπου με ΟΜΑΔΟΠΟΙΗΜΕΝΕΣ εργασίες (μία
// εργασία για μια μάρκα γραμμένη λάθος σε 150 προϊόντα, όχι 150 ειδοποιήσεις). Μόνο ανάγνωση: τίποτα δεν αλλάζει εδώ.
const store = require('./store');
const U = require('./util');

const STATE = {
  documented: 'Ολοκληρωμένο, επαρκώς τεκμηριωμένο', nothing_new: 'Ολοκληρώθηκε η αναζήτηση, χωρίς νέα ευρήματα', incomplete: 'Ελλιπή στοιχεία (η έρευνα συνεχίζει)',
  limited: 'Περιορισμένη κάλυψη μηχανών (τεχνικό, όχι «δεν υπάρχει»)', contradictory: 'Αντιφατικές πληροφορίες', needs_human: 'Χρειάζεται ανθρώπινη έρευνα', never: 'Δεν έχει ερευνηθεί ακόμα',
};
// how strongly a field is documented
const LEVEL = { none: 'Καμία απόδειξη', site: 'Μόνο το δικό μας site', single: 'Μία πηγή (αβέβαιο)', strong: '≥2 ανεξάρτητες πηγές', extensive: '≥4 ανεξάρτητες πηγές', conflict: 'Οι πηγές διαφωνούν' };
const MATCH = { exact: 'Ακριβώς το ίδιο προϊόν', family: 'Ίδια οικογένεια, άλλη παραλλαγή', similar: 'Παρόμοιο προϊόν', none: 'Διαφορετικό προϊόν' };

const gtin = (v) => { try { return require('./market').gtinOf(v); } catch (_) { return ''; } };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; } };
function aggregator(h) { try { const sf = require('./supplierfind'); return sf.COMPARE.test(h) ? 'compare' : sf.MARKETPLACE.test(h) ? 'marketplace' : ''; } catch (_) { return ''; } }
const colours = (t) => { try { return [...require('./market').coloursOf(t || '')]; } catch (_) { return []; } };

/** Every source of one product, in one form. ctx (optional, for many products): { market, web, sup, L, byId } */
function sourcesOf(site, p, ctx) {
  const c = ctx || {};
  const key = site + ':' + p.id;
  const out = [];
  const mk = (c.market || store.read('market', null) || {})[key] || null;
  for (const o of (mk && mk.competitors) || []) {
    if (o.ignored) continue;
    const h = host(o.url) || String(o.shop || '').toLowerCase();
    const why = (o.ev || []).slice(0, 4);
    out.push({ origin: o.web ? 'web' : o.manual ? 'manual' : 'catalog', shop: o.shop || h, host: h, site: U.shopOf(h), url: o.url || '', title: o.name || '', brand: o.brand || '', maker: o.maker || '',
      sku: o.sku || '', mpn: o.mpn || '', ean: gtin(o.ean), colour: colours(o.name).join(' '), price: Number(o.price) || 0, avail: o.avail || (o.inStock === false ? 'out' : o.inStock ? 'in' : 'unknown'),
      images: o.img ? 1 : 0, img: o.img || '', at: o.at || (mk && mk.at) || null, match: o.confirmed ? 'exact' : o.match || 'none', how: o.confirmed ? 'person' : o.how || (o.manual ? 'manual' : ''), why: o.confirmed ? ['το επιβεβαίωσες εσύ'] : why, agg: aggregator(h) });
  }
  // (10/12) the brand's OFFICIAL site (registry): marked on every source of it
  const OS = require('./officialsite');
  const brand0 = p.brand || (() => { try { return require('./codefind').guessBrand(p.name); } catch (_) { return ''; } })();
  const offSites = brand0 ? OS.sitesOf(brand0) : [];
  const isOff = (h) => !!h && offSites.includes(U.siteOf(h));
  for (const o of out) if (isOff(o.host)) o.official = true;
  const web = c.web ? c.web[key] || null : null;
  const wr = web || (() => { try { return require('./codefind').hitsFor ? { hits: require('./codefind').hitsFor(key), family: [] } : null; } catch (_) { return null; } })();
  for (const hh of (wr && wr.hits) || []) {
    if (out.some((x) => x.url && x.url === hh.url)) continue;
    out.push({ origin: 'web', shop: hh.host, host: hh.host, site: U.shopOf(hh.host), url: hh.url, title: hh.name || '', brand: hh.brand || '', maker: '', sku: hh.sku || '', mpn: hh.mpn || '', ean: gtin(hh.ean), colour: colours(hh.name).join(' '),
      price: Number(hh.price) || 0, avail: hh.avail || 'unknown', images: (hh.images || []).length || (hh.img ? 1 : 0), img: hh.img || '', at: hh.at || null, match: hh.match === 'code' ? 'similar' : 'exact' /* (1/12 audit: «same code, titles differ» is no exact witness) */, how: hh.how || hh.match || '',
      why: [hh.how === 'ean' ? 'ίδιο EAN' : hh.how === 'code' || hh.match === 'code' ? 'ίδιος κωδικός' : hh.how === 'words' ? 'ίδια μάρκα, μοντέλο, χρώμα' : String(hh.how || '')].filter(Boolean), cls: hh.cls || '', agg: aggregator(hh.host) || (hh.cls === 'compare' || hh.cls === 'marketplace' ? hh.cls : ''), ...(isOff(hh.host) ? { official: true } : {}) });
  }
  for (const f of (wr && wr.family) || []) {
    if (out.some((x) => x.url && x.url === f.url)) continue;
    const h = host(f.url);
    out.push({ origin: 'web', shop: h, host: h, site: U.shopOf(h), url: f.url, title: f.name || f.title || '', brand: f.brand || '', sku: f.sku || f.code || '', mpn: '', ean: gtin(f.ean), colour: f.colour || colours(f.name || f.title).join(' '),
      price: Number(f.price) || 0, avail: f.avail || 'unknown', images: f.img ? 1 : 0, img: f.img || '', at: f.at || null, match: 'family', how: 'family', why: ['ίδιο μοντέλο, άλλο χρώμα / μέγεθος'], agg: aggregator(h) });
  }
  return out;
}

/** The values the INDEPENDENT exact sources give for a field → { level, value, agree: [...hosts], disagree: [{ value, hosts }], ours, oursAgrees } */
function crossCheck(field, ours, sources) {
  const r = crossCheck0(field, ours, sources);
  // (1/12 §4) the one scale of the program, next to the research's own words
  if (r && typeof r === 'object') r.certainty = require('./certainty').ofCheck(r.level, r.oursAgrees, ours);
  return r;
}
function crossCheck0(field, ours, sources) {
  const norm = { brand: (v) => (v ? require('./brands').coreKey(v) : ''), sku: (v) => U.normSku(v || ''), mpn: (v) => U.normSku(v || ''), ean: (v) => gtin(v), price: (v) => (Number(v) > 0 ? Math.round(Number(v)) : '') }[field];
  const by = new Map(); // value → { shown, sites: Set, hosts: [] }
  for (const s of sources) {
    if (s.match !== 'exact' || s.agg) continue; // (a price comparison / marketplace repeats other shops: not a witness)
    const raw = field === 'sku' ? s.sku || s.mpn : s[field];
    const v = norm(raw);
    if (!v) continue;
    const e = by.get(v) || by.set(v, { shown: raw, sites: new Set(), hosts: [] }).get(v);
    if (!e.sites.has(s.site)) { e.sites.add(s.site); e.hosts.push(s.host); }
    if (s.official && field !== 'price') e.official = s.host;
  }
  const ranked = [...by.entries()].sort((a, b) => b[1].sites.size - a[1].sites.size);
  const top = ranked[0];
  const o = norm(ours);
  const res = { field, ours: ours || '', value: top ? top[1].shown : '', agree: top ? top[1].hosts : [], disagree: ranked.slice(1).map(([, e]) => ({ value: e.shown, hosts: e.hosts })), oursAgrees: top ? !!o && o === top[0] : null };
  // (prices differ by nature: only «documented» or not — the price decision is the market's own rules)
  // (10/12) the brand's official site saying another value than the shops: a conflict for a person, never a vote lost
  if (field !== 'price' && ranked.length > 1 && ranked[1][1].sites.size >= 1 && ((top[1].sites.size < 2 * ranked[1][1].sites.size) || ranked.slice(1).some(([, e]) => e.official))) res.level = 'conflict';
  else if (!top) res.level = o ? 'site' : 'none';
  else res.level = top[1].sites.size >= 4 ? 'extensive' : top[1].sites.size >= 2 ? 'strong' : 'single';
  // (10/12, owner's card) the brand's official site alone is as sure as two shops — unless Ρυθμίσεις say «shop»
  if (top && top[1].official) { res.official = top[1].official; if (res.level === 'single' && require('./officialsite').trust() === 'sure') res.level = 'strong'; }
  res.levelLabel = LEVEL[res.level];
  return res;
}

/** One product: its sources, the cross-check per field, the state of its research. */
function forProduct(site, pid, ctx) {
  const catalog = require('./catalog');
  const p = catalog.byId(site).get(Number(pid));
  if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
  if (!ctx) ctx = { market: store.read('market', null) || {}, web: (store.read(require('./codefind').KEY, null) || {}).products || {} };
  const full = catalog.withTexts ? catalog.withTexts(p) : p;
  const srcs = sourcesOf(site, p, ctx);
  const checks = {
    brand: crossCheck('brand', p.brand, srcs), sku: crossCheck('sku', p.sku, srcs), ean: crossCheck('ean', p.ean, srcs), price: crossCheck('price', p.price, srcs),
  };
  const state = stateOf(site, full, srcs, checks, ctx);
  const sum = { exact: srcs.filter((s) => s.match === 'exact').length, family: srcs.filter((s) => s.match === 'family').length, similar: srcs.filter((s) => s.match === 'similar').length,
    independent: new Set(srcs.filter((s) => s.match === 'exact' && !s.agg).map((s) => s.site)).size };
  const solutions = solutionsOf(site, p, checks, srcs);
  return { solutions, site, id: p.id, name: p.name, ours: { brand: p.brand || '', sku: p.sku || '', ean: p.ean || '', price: p.price || 0, images: (p.images || []).length, cats: p.catNames || [] },
    sources: srcs.map((s) => Object.assign({ matchLabel: MATCH[s.match] || s.match }, s)), checks, state, sum, labels: { state: STATE, level: LEVEL, match: MATCH } };
}

/**
 * (30/11 «θέλω κάτι πρακτικό: αφού κάνει τις έρευνες να προτείνει λύσεις») What the research PROPOSES for this product,
 * field by field, with what the person can do right here:
 *   - a ready proposal in Διορθώσεις → its id (approve / reject here, it is the same proposal)
 *   - ≥2 independent shops agree and our value is missing / different → «use it» (a manual change, approved by the person)
 *   - one shop only → an uncertain finding: shown, «use it» only as the person's own confirmation
 *   - the shops disagree → nothing to use; the values side by side
 * Nothing changes here: every action goes through the usual approval (fixes.setManual / fixes.decide).
 */
const FIELD_OF = { brand: 'brand', sku: 'sku', ean: 'gtin' };
const LABEL_OF = { brand: 'Μάρκα', sku: 'Κωδικός (SKU)', ean: 'EAN' };
function solutionsOf(site, p, checks, srcs) {
  let mine = [];
  try { mine = require('./fixes').compute().items.filter((c) => c.site === site && c.pid === p.id && (c.status === 'pending' || c.status === 'approved')); } catch (_) { mine = []; }
  const out = [];
  for (const f of ['brand', 'sku', 'ean']) {
    const c = checks[f];
    const fx = mine.find((x) => x.field === FIELD_OF[f] || (f === 'sku' && x.field === 'varsku'));
    if (fx) {
      out.push({ field: f, edit: FIELD_OF[f], label: LABEL_OF[f], from: c.ours, to: typeof fx.to === 'string' ? fx.to : c.value, kind: fx.status === 'approved' ? 'approved' : 'proposal', fixId: fx.id, confidence: fx.confidence || 0, indep: fx.indep || null,
        why: String(fx.why || '').slice(0, 240), hosts: c.agree });
      continue;
    }
    if (!c.value || c.oursAgrees) continue;
    if (f === 'brand' && c.ours) continue; // a different brand: the brands' own audit decides (one brand registry), not one product
    if (c.level === 'conflict') { out.push({ field: f, edit: FIELD_OF[f], label: LABEL_OF[f], from: c.ours, to: '', kind: 'conflict', hosts: [], why: 'Οι πηγές διαφωνούν: ' + [{ value: c.value, hosts: c.agree }].concat(c.disagree).map((d) => `${d.value} (${d.hosts.join(', ')})`).join(' · ') }); continue; }
    const sure = c.level === 'strong' || c.level === 'extensive';
    out.push({ field: f, edit: FIELD_OF[f], label: LABEL_OF[f], from: c.ours, to: c.value, kind: sure ? 'sure' : 'single', hosts: c.agree,
      why: sure && c.official && c.agree.length < 2 ? `Το ${LABEL_OF[f]} από το επίσημο site της μάρκας (${c.official}).` : sure ? `Το ίδιο ${LABEL_OF[f]} σε ${c.agree.length} ανεξάρτητα καταστήματα: ${c.agree.join(', ')}.` : `Μόνο ένα κατάστημα (${c.agree.join(', ')}): αβέβαιο — χρησιμοποίησέ το μόνο αν το επιβεβαιώσεις (κατασκευαστής / προμηθευτής / συσκευασία).` });
  }
  // photos / price / the rest: the ready proposals of Διορθώσεις for this product
  for (const fx of mine) {
    if (['brand', 'sku', 'varsku', 'gtin'].includes(fx.field)) continue;
    out.push({ field: fx.field, label: fx.label || fx.field, from: typeof fx.from === 'string' ? fx.from : '', to: typeof fx.to === 'string' ? fx.to : fx.field === 'images' ? `${(fx.to || []).length || ''} φωτογραφίες` : '', kind: fx.status === 'approved' ? 'approved' : 'proposal', fixId: fx.id, confidence: fx.confidence || 0, why: String(fx.why || '').slice(0, 240), hosts: [] });
  }
  return out;
}

/**
 * The state of a product's research → { state, label, missing: [...], tried, stop, sources, check: [...] }
 * missing: what the product still lacks (code, EAN, brand, photos, category, a price from ≥2 shops)
 */
function stateOf(site, p, srcs, checks, ctx) {
  const cf = require('./codefind');
  const key = site + ':' + p.id;
  const web = (ctx && ctx.web ? ctx.web[key] : ((store.read(cf.KEY, null) || {}).products || {})[key]) || null;
  const missing = [];
  if (!String(p.sku || '').trim() && checks.sku.level !== 'strong' && checks.sku.level !== 'extensive') missing.push('κωδικός');
  if (p.type === 'simple' && !p.ean && !['strong', 'extensive'].includes(checks.ean.level)) missing.push('EAN');
  if (!p.brand) missing.push('μάρκα');
  if ((p.images || []).length < 3) missing.push('φωτογραφίες (<3)');
  if (!(p.cats || []).length) missing.push('κατηγορία');
  if (!['strong', 'extensive'].includes(checks.price.level)) missing.push('τιμή από ≥2 καταστήματα');
  const conflicts = ['brand', 'sku', 'ean'].filter((f) => checks[f].level === 'conflict' || (checks[f].oursAgrees === false && ['strong', 'extensive'].includes(checks[f].level)));
  const tried = web ? { rounds: web.rounds || 0, queries: web.queries || 0, read: web.read || 0, stop: web.stop || '', stopLabel: cf.STOP_LABEL[web.stop] || '', status: web.status || '', statusLabel: cf.STATUS_LABEL[cf.stateWord(web)] || '', at: web.at || null, mode: web.mode || '' } : null;
  const hosts = [...new Set(srcs.map((s) => s.host))];
  let state;
  const check = [];
  if (conflicts.length) { state = 'contradictory'; for (const f of conflicts) check.push(`${f === 'brand' ? 'Μάρκα' : f === 'sku' ? 'Κωδικός' : 'EAN'}: ${checks[f].oursAgrees === false ? `το site γράφει «${checks[f].ours}», οι πηγές «${checks[f].value}» (${checks[f].agree.join(', ')})` : `οι πηγές διαφωνούν: «${checks[f].value}» (${checks[f].agree.join(', ')}) ή ${checks[f].disagree.map((d) => `«${d.value}» (${d.hosts.join(', ')})`).join(', ')}`}`); }
  else if (!web) state = 'never';
  else if (cf.FAILED.has(web.status)) { state = 'limited'; check.push('Τεχνικό: οι μηχανές αναζήτησης δεν απάντησαν αρκετά — ξαναγίνεται μόνο του.'); }
  else if (!missing.length) state = 'documented';
  else if ((web.empties || 0) >= 2 || ((web.rounds || 0) >= 3 && ['plan', 'stale'].includes(web.stop))) { state = 'needs_human'; check.push(`Η έρευνα εξάντλησε το πλάνο ${web.rounds || 0} φορές χωρίς: ${missing.join(', ')}. Δες τον κατασκευαστή / αντιπρόσωπο ή πέρασέ τα με το χέρι.`); }
  else if (['not_found', 'no_results'].includes(web.status) && ['plan', 'stale'].includes(web.stop)) state = 'nothing_new';
  else state = 'incomplete';
  // how deep the documentation goes (minimal · strong · extensive · exhausted)
  const indep = new Set(srcs.filter((s) => s.match === 'exact' && !s.agg).map((s) => s.site)).size;
  const depth = indep >= 4 ? 'extensive' : indep >= 2 ? 'strong' : indep === 1 ? 'minimal' : 'none';
  return { state, label: STATE[state], missing, tried, sources: hosts.length, hosts: hosts.slice(0, 12), check, depth, exhausted: !!(web && ['plan', 'stale'].includes(web.stop)) };
}

/**
 * The whole catalog: trust figures per site + the states + the grouped tasks for a person. ONE pass, from what is
 * kept (nothing searched). → { at, sites: { sf: { total, pct: {...}, states: {...} } }, inbox: [...] }
 */
function catalogView(opts) {
  const catalog = require('./catalog');
  const cf = require('./codefind');
  const ctx = { market: store.read('market', null) || {}, web: (store.read(cf.KEY, null) || {}).products || {} };
  const out = { at: U.nowIso(), sites: {}, inbox: [] };
  const only = opts && opts.site;
  const groups = new Map(); // grouped human tasks
  const task = (key, t, p, site) => { const g = groups.get(key) || groups.set(key, Object.assign({ key, n: 0, products: [] }, t)).get(key); g.n++; if (g.products.length < 30) g.products.push({ site, id: p.id, name: p.name }); };
  for (const site of catalog.SITES) {
    if (only && site !== only) continue;
    const cat = catalog.load(site);
    if (!cat.syncedAt) continue;
    const ps = cat.products.filter((p) => p.type !== 'variation');
    const n = { total: ps.length, brand: 0, cats: 0, sku: 0, ean: 0, photos: 0, price: 0, documented: 0, contradictory: 0, human: 0, researched: 0, colours: 0, multiColour: 0 };
    const states = {};
    for (const p of ps) {
      const srcs = sourcesOf(site, p, ctx);
      const checks = { brand: crossCheck('brand', p.brand, srcs), sku: crossCheck('sku', p.sku, srcs), ean: crossCheck('ean', p.ean, srcs), price: crossCheck('price', p.price, srcs) };
      const st = stateOf(site, p, srcs, checks, ctx);
      states[st.state] = (states[st.state] || 0) + 1;
      if (p.brand && checks.brand.oursAgrees !== false) n.brand++;
      if ((p.cats || []).length) n.cats++;
      if (p.sku && ['strong', 'extensive'].includes(checks.sku.level) && checks.sku.oursAgrees) n.sku++;
      if (p.ean && ['strong', 'extensive'].includes(checks.ean.level) && checks.ean.oursAgrees) n.ean++;
      if ((p.images || []).length >= 3) n.photos++;
      if (['strong', 'extensive'].includes(checks.price.level)) n.price++;
      if (st.state === 'documented') n.documented++;
      if (st.state === 'contradictory') { n.contradictory++; task('contra:' + site + ':' + (checks.brand.level === 'conflict' || checks.brand.oursAgrees === false ? 'brand' : checks.sku.level === 'conflict' || checks.sku.oursAgrees === false ? 'sku' : 'ean'), { kind: 'contradictory', title: 'Πηγές που διαφωνούν (' + (checks.brand.level === 'conflict' || checks.brand.oursAgrees === false ? 'μάρκα' : checks.sku.level === 'conflict' || checks.sku.oursAgrees === false ? 'κωδικός' : 'EAN') + ')', what: 'Δες ποια πηγή έχει δίκιο (καρτέλα προϊόντος → Αποδείξεις ανά πηγή).', site }, p, site); }
      if (st.state === 'needs_human') { n.human++; task('human:' + site + ':' + (require('./brands').coreKey(p.brand || '') || '-'), { kind: 'needs_human', title: `Η έρευνα εξαντλήθηκε${p.brand ? ' — ' + p.brand : ''}`, what: 'Λείπουν στοιχεία μετά από πλήρη έρευνα: κατασκευαστής / αντιπρόσωπος / με το χέρι.', site }, p, site); }
      if (st.state !== 'never') n.researched++;
    }
    const pct = (x) => (n.total ? Math.round((1000 * x) / n.total) / 10 : 0);
    out.sites[site] = { total: n.total, researched: n.researched, pct: { brand: pct(n.brand), cats: pct(n.cats), sku: pct(n.sku), ean: pct(n.ean), photos: pct(n.photos), price: pct(n.price), documented: pct(n.documented) }, counts: n, states };
  }
  // the shared problems: one task each (the registry of brands, the categories)
  try {
    const A = require('./brands').audit();
    for (const g of A.groups) {
      if (g.status === 'distinct' || !g.products) continue;
      groups.set('brand:' + g.key, { key: 'brand:' + g.key, kind: 'brand-group', title: `Μάρκα σε ${g.names.length} γραφές: ${g.names.map((x) => x.name).join(' / ')} → ${g.canon}`, n: g.products, status: g.status, what: g.status === 'candidate' ? 'Μόνο ομοιότητα γραφής: πες «ίδια μάρκα» ή «διαφορετικές» (μία απόφαση για όλα).' : 'Επιβεβαιωμένο: εγκρίνεις τις διορθώσεις στις Διορθώσεις (Έγκριση ανά είδος).', products: g.fix.flatMap((f) => f.pids.slice(0, 10).map((x) => ({ key: x.k }))) });
    }
    const wrongBy = new Map();
    for (const w of A.wrong) { const k = 'wrong:' + w.filed + '>' + w.said; const g = wrongBy.get(k) || wrongBy.set(k, { key: k, kind: 'brand-wrong', title: `Μάρκα ${w.filed} σε προϊόντα ${w.said}`, what: 'Ο τίτλος και άλλα στοιχεία λένε άλλη μάρκα: έγκρινε τη διόρθωση ή πες «όχι».', n: 0, products: [] }).get(k); g.n++; if (g.products.length < 30) g.products.push({ site: w.site, id: w.id, name: w.name }); }
    for (const [k, g] of wrongBy) groups.set(k, g);
  } catch (_) { /* the registry could not be read: the rest still shows */ }
  try {
    const CP = require('./catpredict');
    for (const site of catalog.SITES) {
      if (only && site !== only || !catalog.load(site).syncedAt) continue;
      for (const g of CP.gaps(site).slice(0, 40)) groups.set('gap:' + site + ':' + g.parentId + ':' + g.value, { key: 'gap:' + site + ':' + g.parentId + ':' + g.value, kind: 'cat-gap', site, title: `«${g.parent}» έχει υποκατηγορίες (${g.siblings.slice(0, 3).join(', ')}…) αλλά όχι «${g.value}»`, what: g.propose ? `${g.n} προϊόντα γράφουν «${g.value}»: νέα υποκατηγορία; (απόφαση στο WooCommerce)` : '1 προϊόν: αρκεί να το έχεις υπόψη.', n: g.n, products: g.products.slice(0, 30).map((x) => Object.assign({ site }, x)) });
    }
  } catch (_) { /* no categories read */ }
  out.inbox = [...groups.values()].sort((a, b) => b.n - a.n);
  return out;
}

module.exports = { solutionsOf, sourcesOf, crossCheck, forProduct, stateOf, catalogView, STATE, LEVEL, MATCH };
