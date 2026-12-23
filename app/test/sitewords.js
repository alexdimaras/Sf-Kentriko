'use strict';
// SF Κέντρο — ΛΕΞΕΙΣ ΑΝΑΖΗΤΗΣΗΣ και ΠΡΟΒΕΒΛΗΜΕΝΑ (14/12, κάρτα ιδιοκτήτη «1+2»): ό,τι μαζεύει το πρόγραμμα (γνώση
// καταστήματος, αγγλικά ονόματα ειδών, μητρώο μαρκών, τίτλοι άλλων καταστημάτων, θέση στην αγορά) γίνεται πρόταση για το
// site — ετικέτες και «Is featured?» — με έγκριση και αρχείο CSV, όπως κάθε άλλη αλλαγή. Τίποτα δεν πάει στο internet.
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-sitewords-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);

const store = require(APP + '/lib/store');
store.init();
const SW = require(APP + '/lib/sitewords');
const FE = require(APP + '/lib/featured');

const img = ['https://specialforces.gr/wp-content/uploads/x.jpg'];
const P = (id, name, brand, o) => Object.assign({ id, name, brand: brand || '', sku: '', type: 'simple', cats: [1], images: img, attrs: [], desc: '', short: '', tags: [], price: 20, regular: 20, inStock: true, url: 'https://specialforces.gr/p/' + id }, o || {});
const comp = (shop, name, price, o) => Object.assign({ shop, url: `https://${shop}/p/${encodeURIComponent(name)}`, name, price, inStock: true, match: 'exact', used: true }, o || {});

section('Λέξεις αναζήτησης: από πού έρχονται');
{
  const X = { owner: SW.ownerWords(), en: SW.english(), learned: new Map() };
  const a = SW.proposalFor(X, P(1, 'ΔΙΑΚΡΙΤΙΚΟ PVC ΣΗΜΑΙΑ ΕΛΛΑΔΑΣ', ''));
  ok(a && a.added.includes('PATCH') && a.added.includes('ΣΗΜΑ') && a.added.filter((w) => /^patch$/i.test(w)).length === 1, '1. η γνώση του καταστήματος ανάποδα: ΔΙΑΚΡΙΤΙΚΟ → PATCH, ΣΗΜΑ (το PATCH μία φορά)', JSON.stringify(a && a.added));
  const b = SW.proposalFor(X, P(2, 'ΦΑΚΟΣ ΚΕΦΑΛΗΣ PETZL TIKKA', 'PETZL'));
  ok(b && b.added.includes('headlamp') && !b.added.includes('flashlight'), '2. το αγγλικό όνομα του πιο ακριβούς είδους (ΦΑΚΟΣ ΚΕΦΑΛΗΣ → headlamp, όχι flashlight)', JSON.stringify(b && b.added));
  const c = SW.proposalFor(X, P(3, 'ΦΑΚΟΣ ΚΕΦΑΛΗΣ PETZL TIKKA', 'PETZL', { tags: ['headlamp', 'Petzl'] }));
  ok(c && c.to[0] === 'headlamp' && c.to[1] === 'Petzl' && !c.added.includes('headlamp') && c.added.includes('head torch'), '3. οι ετικέτες που έχει μένουν πρώτες· ό,τι έχει ήδη δεν ξαναμπαίνει', JSON.stringify(c && c.to));
  const d = SW.proposalFor(X, P(4, 'ΑΡΒΥΛΑ BOOTS MAGNUM ELITE', ''));
  ok(!d || !d.added.some((w) => /^boots$/i.test(w)), '4. λέξη που γράφει ήδη ο τίτλος δεν γίνεται ετικέτα', JSON.stringify(d && d.added));
  ok(!SW.proposalFor(X, P(5, 'XYZ 123', '')), '5. τίτλος χωρίς γνωστό είδος και χωρίς μάρκα: καμία πρόταση');
  ok(SW.csvValue(['a, b', 'c']) === 'a\\, b, c', '6. κόμμα μέσα σε ετικέτα γράφεται \\, στο CSV του WooCommerce');
  ok(a.level === 'high' && a.source.kind === 'rule', '7. από κανόνες / γνώση καταστήματος: σίγουρη (εγκρίνεται και «ανά είδος»)');
}

section('Λέξεις αναζήτησης: ό,τι γράφουν άλλα καταστήματα για τα ίδια προϊόντα');
{
  const prods = [], market = {};
  // 4 φακοί κεφαλής: δύο καταστήματα τους λένε «ΜΕΤΩΠΗΣ» (και «TACTICAL», «ΜΑΥΡΟΣ» που δεν είναι λέξεις είδους)
  for (let i = 0; i < 4; i++) {
    prods.push(P(10 + i, `ΦΑΚΟΣ ΚΕΦΑΛΗΣ NITECORE NU${20 + i}`, 'NITECORE'));
    market['sf:' + (10 + i)] = { competitors: [comp('shop-a.gr', `Φακός Μετώπης Nitecore NU${20 + i} Tactical Μαύρος`, 30), comp('shop-b.gr', `ΦΑΚΟΣ ΜΕΤΩΠΗΣ NITECORE NU${20 + i}`, 31), comp('shop-c.gr', `Φακός Κεφαλής Nitecore NU${20 + i} Tactical`, 29, { match: 'similar' })] };
  }
  // 6 σακίδια: «TACTICAL» παντού — λέξη κάθε τίτλου, όχι του είδους
  for (let i = 0; i < 6; i++) {
    prods.push(P(30 + i, `ΣΑΚΙΔΙΟ MIL-TEC ASSAULT ${i}`, 'MIL-TEC'));
    market['sf:' + (30 + i)] = { competitors: [comp('shop-a.gr', `Tactical Σακίδιο Mil-Tec Assault ${i}`, 50), comp('shop-b.gr', `Σακίδια Πλάτης Mil-Tec Assault ${i} Tactical`, 51)] };
  }
  // μία λέξη ενός μόνο καταστήματος: δεν φτάνει
  prods.push(P(40, 'ΓΑΝΤΙΑ MECHANIX MPACT', 'MECHANIX'), P(41, 'ΓΑΝΤΙΑ MECHANIX ORIGINAL', 'MECHANIX'), P(42, 'ΓΑΝΤΙΑ MECHANIX FASTFIT', 'MECHANIX'));
  for (const id of [40, 41, 42]) market['sf:' + id] = { competitors: [comp('shop-a.gr', `Γάντια Χειρός Mechanix ${prods.find((p) => p.id === id).name.split(' ').pop()}`, 25)] };
  const L = SW.learnFromShops('sf', prods, market);
  const fk = (L.get('ΦΑΚΟΣ ΚΕΦΑΛΗΣ') || []).map((x) => x.w);
  ok(fk.includes('ΜΕΤΩΠΗΣ'), '8. ΦΑΚΟΣ ΚΕΦΑΛΗΣ: «ΜΕΤΩΠΗΣ» από 2 καταστήματα σε 4 προϊόντα', JSON.stringify([...L]));
  ok(!fk.includes('TACTICAL') && !fk.includes('ΜΑΥΡΟΣ') && !fk.includes('NITECORE'), '9. ποτέ «TACTICAL», χρώμα ή μάρκα', JSON.stringify(fk));
  ok(!(L.get('ΣΑΚΙΔΙΟ') || []).some((x) => x.w === 'TACTICAL'), '10. λέξη που λένε για όλα (TACTICAL) δεν είναι λέξη του είδους');
  ok(!(L.get('ΓΑΝΤΙΑ') || []).some((x) => x.w === 'ΧΕΙΡΟΣ'), '11. λέξη ενός μόνο καταστήματος: δεν φτάνει');
  {
    const pr2 = [], mk = {};
    for (let i = 0; i < 4; i++) { pr2.push(P(500 + i, `ΚΟΝΤΟΜΑΝΙΚΟ PENTAGON Z${i}`, 'PENTAGON')); mk['sf:' + (500 + i)] = { competitors: [comp('shop-a.gr', `T-Shirt Pentagon Ageron Z${i}`, 20), comp('shop-b.gr', `Pentagon Ageron T-Shirt Z${i}`, 21)] }; }
    const L2 = SW.learnFromShops('sf', pr2, mk);
    const w2 = (L2.get('ΚΟΝΤΟΜΑΝΙΚΟ') || []).map((x) => x.w);
    ok(w2.includes('t-shirt') && !w2.some((w) => /AGERON/i.test(w)), '11β. μόνο λέξεις ΕΙΔΟΥΣ: t-shirt ναι, το όνομα σειράς AGERON όχι', JSON.stringify(w2));
  }
  ok(!(L.get('ΦΑΚΟΣ ΚΕΦΑΛΗΣ') || []).some((x) => x.w === 'ΚΕΦΑΛΗΣ'), '12. ποτέ λέξη του δικού μας τίτλου, ούτε από «παρόμοιο» (όχι ίδιο) προϊόν');
  const X = { owner: new Map(), en: new Map(), learned: L };
  const pr = SW.proposalFor(X, P(99, 'ΦΑΚΟΣ ΚΕΦΑΛΗΣ NITECORE NU50', 'NITECORE'));
  ok(pr && pr.added.includes('ΜΕΤΩΠΗΣ') && pr.level === 'medium' && pr.source.kind === 'competitor' && /2 καταστήματα/.test(pr.why), '13. μόνο από άλλα καταστήματα: «για ματιά», με το πόσα και ποια', JSON.stringify(pr));
}

section('Προβεβλημένα: από τη θέση μας στην αγορά');
{
  const now = Date.parse('2026-12-14T12:00:00Z');
  const cheap = { rank: 1, vsMedian: -0.1, stats: { shops: 3, median: 33 }, competitors: [comp('a.gr', 'x', 33), comp('b.gr', 'x', 34), comp('c.gr', 'x', 32)] };
  const r1 = FE.reasonOf(P(1, 'ΣΑΚΙΔΙΟ X', '', { price: 29.7 }), cheap, { now });
  ok(r1 && r1.kind === 'cheapest' && /3 καταστήματα/.test(r1.why) && /10%/.test(r1.why), '14. φθηνότεροι από 3 καταστήματα (10% κάτω από τη μέση)', JSON.stringify(r1));
  ok(!FE.reasonOf(P(1, 'ΣΑΚΙΔΙΟ X', '', { inStock: false }), cheap, { now }), '15. όχι όταν εμείς δεν το έχουμε διαθέσιμο');
  ok(!FE.reasonOf(P(1, 'ΣΑΚΙΔΙΟ X', '', { images: [] }), cheap, { now }), '16. όχι χωρίς φωτογραφία');
  ok(!FE.reasonOf(P(1, 'ΣΑΚΙΔΙΟ X'), Object.assign({}, cheap, { loss: true }), { now }), '17. όχι όταν πουλάμε με ζημιά');
  ok(!FE.reasonOf(P(1, 'ΣΑΚΙΔΙΟ X'), Object.assign({}, cheap, { stats: { shops: 1, median: 33 } }), { now }), '18. ένα κατάστημα μόνο: ένδειξη, όχι λόγος');
  ok(!FE.reasonOf(P(1, 'ΣΑΚΙΔΙΟ X'), Object.assign({}, cheap, { vsMedian: -0.01 }), { now }), '19. 1% κάτω από τη μέση δεν είναι «φθηνότεροι»');
  const only = { rank: 0, stats: { shops: 0 }, competitors: [comp('a.gr', 'x', 30, { inStock: false, flag: 'out' }), comp('www.b.gr', 'x', 30, { inStock: false, flag: 'out' }), comp('c.gr', 'x', 20, { match: 'similar' })] };
  const r2 = FE.reasonOf(P(2, 'ΑΡΒΥΛΑ Y'), only, { now });
  ok(r2 && r2.kind === 'only' && /2 καταστήματα/.test(r2.why), '20. μόνο εμείς το έχουμε: εξαντλημένο σε 2 καταστήματα, «παρόμοιο» δεν μετράει', JSON.stringify(r2));
  const sameShop = { competitors: [comp('a.gr', 'x', 30, { inStock: false, flag: 'out' }), comp('www.a.gr', 'x', 30, { inStock: false, flag: 'out' })] };
  ok(!FE.reasonOf(P(2, 'ΑΡΒΥΛΑ Y'), sameShop, { now }), '21. δύο σελίδες του ΙΔΙΟΥ καταστήματος = ένα');
  const old = { competitors: [comp('a.gr', 'x', 30, { inStock: false, at: '2026-10-01T00:00:00Z' }), comp('b.gr', 'x', 30, { inStock: false, at: '2026-10-01T00:00:00Z' })] };
  ok(!FE.reasonOf(P(2, 'ΑΡΒΥΛΑ Y'), old, { now }), '22. παλιά εικόνα (πάνω από 14 μέρες) δεν μετράει');
  const inOne = { competitors: only.competitors.concat([comp('d.gr', 'x', 31)]) };
  ok(!FE.reasonOf(P(2, 'ΑΡΒΥΛΑ Y'), inOne, { now }), '23. αν ένα κατάστημα το έχει διαθέσιμο, δεν είμαστε «μόνο εμείς»');
  // pick: έως 3 ανά είδος, έως max, μαζί με όσα είναι ήδη
  const prods = [], market = {};
  for (let i = 0; i < 6; i++) { prods.push(P(100 + i, 'ΔΙΑΚΡΙΤΙΚΟ Z' + i, '', { price: 5 })); market['sf:' + (100 + i)] = Object.assign({}, cheap, { vsMedian: -0.2 - i / 100 }); }
  for (let i = 0; i < 3; i++) { prods.push(P(200 + i, 'ΣΑΚΙΔΙΟ W' + i, '', { price: 5 })); market['sf:' + (200 + i)] = cheap; }
  const pk = FE.pick('sf', prods, { market, max: 5, now });
  const kinds = [...pk.keys()].map((id) => (id < 200 ? 'Δ' : 'Σ'));
  ok(pk.size === 5 && kinds.filter((k) => k === 'Δ').length === 3, '24. έως 3 από το ίδιο είδος, έως το όριο', JSON.stringify([...pk.keys()]));
  const pk2 = FE.pick('sf', prods, { market, max: 5, now, featured: new Set([100, 101, 102, 103]) });
  ok(pk2.size === 1 && !pk2.has(100), '25. όσα είναι ήδη προβεβλημένα πιάνουν θέση και δεν ξαναπροτείνονται', JSON.stringify([...pk2.keys()]));
  const pk3 = FE.pick('sf', prods, { market, max: 5, now, allowed: (p) => p.id !== 105 });
  ok(!pk3.has(105), '26. ό,τι δεν επιτρέπεται (site διαφημίσεων) δεν προτείνεται');
  const fam = [P(300, 'ΠΑΝΤΕΛΟΝΙ PENTAGON RENEGADE ΜΑΥΡΟ', 'PENTAGON'), P(301, 'ΠΑΝΤΕΛΟΝΙ PENTAGON RENEGADE KHAKI', 'PENTAGON'), P(302, 'ΠΑΝΤΕΛΟΝΙ PENTAGON RENEGADE OLIVE', 'PENTAGON')];
  const mk2 = {}; for (const p of fam) mk2['sf:' + p.id] = cheap;
  ok(FE.pick('sf', fam, { market: mk2, max: 12, now }).size === 1, '26β. ένα χρώμα ανά μοντέλο (τρία χρώματα του ίδιου παντελονιού = μία πρόταση)');
  const many = [], mk3 = {};
  for (const [i, k] of ['ΓΑΝΤΙΑ', 'ΚΑΠΕΛΟ', 'ΖΩΝΗ', 'ΣΑΚΙΔΙΟ', 'ΘΗΚΗ', 'ΜΠΟΥΦΑΝ'].entries()) { many.push(P(400 + i, k + ' PENTAGON M' + i, 'PENTAGON')); mk3['sf:' + (400 + i)] = cheap; }
  ok(FE.pick('sf', many, { market: mk3, max: 12, now }).size === 4, '26γ. έως 4 της ίδιας μάρκας');
}

section('Διορθώσεις και αρχείο CSV');
{
  const SF = {
    site: 'sf', syncedAt: '2026-12-14T10:00:00Z', featured: [],
    categories: [{ id: 1, name: 'ΕΞΟΠΛΙΣΜΟΣ', parent: 0 }],
    products: [P(1, 'ΔΙΑΚΡΙΤΙΚΟ PVC ΣΗΜΑΙΑ ΕΛΛΑΔΑΣ', '', { tags: ['σημαία'] }), P(2, 'ΦΑΚΟΣ ΚΕΦΑΛΗΣ PETZL TIKKA', 'PETZL', { price: 29.7 })],
  };
  store.write('catalog-sf', SF);
  store.write('catalog-st', { site: 'st', syncedAt: null, categories: [], products: [] });
  store.write('market', { 'sf:2': { rank: 1, vsMedian: -0.1, ourPrice: 29.7, stats: { shops: 3, median: 33 }, competitors: [comp('a.gr', 'x', 33), comp('b.gr', 'x', 34), comp('c.gr', 'x', 32)] } });
  const fixes = require(APP + '/lib/fixes');
  const items = fixes.compute().items;
  const t1 = items.find((c) => c.pid === 1 && c.field === 'tags');
  const f2 = items.find((c) => c.pid === 2 && c.field === 'featured');
  ok(t1 && t1.group === 'promo' && t1.to[0] === 'σημαία' && t1.to.includes('PATCH') && t1.label === 'Λέξεις αναζήτησης', '27. πρόταση «Λέξεις αναζήτησης» στις Διορθώσεις (κρατά την ετικέτα που έχει)', JSON.stringify(t1 && { g: t1.group, to: t1.to }));
  ok(f2 && f2.to === 1 && f2.level === 'medium' && f2.confidence === 80 && /φθηνότεροι/.test(f2.why), '28. πρόταση «Προβεβλημένο», για ματιά (80%), με το γιατί', JSON.stringify(f2 && { c: f2.confidence, w: f2.why }));
  ok(!items.some((c) => c.pid === 1 && c.field === 'featured'), '29. χωρίς στοιχεία αγοράς: καμία πρόταση προβολής');
  ok(fixes.sureOf('tags', 'sf').some((c) => c.pid === 1), '30. οι σίγουρες λέξεις εγκρίνονται και «ανά είδος»');
  const sm = fixes.summary();
  ok(sm.words >= 1 && !fixes.approveSure('sf', '', 'owner').count && fixes.compute().items.find((c) => c.id === t1.id).status === 'pending', '30β. οι λέξεις δεν μπαίνουν στο «Έγκριση όλων των σίγουρων» ούτε στις «έτοιμες διορθώσεις» της ημέρας — μόνο «ανά είδος»', JSON.stringify(sm));
  fixes.decide([t1.id, f2.id], 'approved', 'owner');
  const xf = fixes.exportFile('sf', 'owner');
  // (23/12) another set of products for each → two files: a blank «Tags» or «Is featured?» would erase what the site has
  const all = xf.files.map((f) => f.csv).join('');
  const lines = all.replace(/﻿/g, '').split(/\r?\n/);
  const head = lines.filter((l) => /^ID,/.test(l)).join(' ');
  ok(/Tags/.test(head) && /Is featured\?/.test(head) && !/Regular price|Name/.test(head), '31. το αρχείο γράφει ΜΟΝΟ τις στήλες που αλλάζουν (Tags, Is featured?)', head);
  ok(/σημαία, PATCH/.test(all) && lines.some((l) => /^"?2"?,/.test(l) && /,"?1"?$/.test(l)), '32. ετικέτες με κόμμα, προβεβλημένο = 1', lines.slice(1).join(' | '));
  { const bad = require('./csvgolden').invariants(xf.files[0].csv).concat(require('./csvgolden').invariants(xf.files[xf.files.length - 1].csv)); ok(bad.length === 0, '33. το CSV κρατά τους κανόνες εισαγωγής του WooCommerce', bad.slice(0, 5).join(' · ')); }
}

console.log(`\n${passes} ok, ${fails} failed`);
store.flushSoon && store.flushSoon();
setTimeout(() => process.exit(fails ? 1 : 0), 50);
