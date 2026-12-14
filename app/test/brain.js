'use strict';
// SF Κέντρο — κατανόηση καταλόγου (30/11): μητρώο μαρκών (lib/brands.js) και κατηγορίες από πολλά σήματα
// (lib/catpredict.js). Συνθετικά δεδομένα με ονόματα που ΔΕΝ υπάρχουν στο μητρώο: ό,τι περνά εδώ το βρίσκει η γενική
// λογική, όχι μια λίστα γνωστών περιπτώσεων. Η μέτρηση στους πραγματικούς καταλόγους: test/bench/knowledge-bench.js.
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-brain-'));
process.env.SFK_DATA = path.join(tmp, 'data'); process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);

const store = require(APP + '/lib/store'); store.init();
const B = require(APP + '/lib/brands');
const C = require(APP + '/lib/catpredict');

// a small shop: categories, and products of invented brands
const cats = [
  { id: 1, name: 'ΜΑΧΑΙΡΙΑ', parent: 0 }, { id: 2, name: 'ZORVEX', parent: 1 }, { id: 3, name: 'KALDURA', parent: 1 },
  { id: 4, name: 'ΘΗΚΕΣ', parent: 0 }, { id: 5, name: 'BRAVOLT', parent: 4 }, { id: 6, name: 'QUIETEAR', parent: 4 },
  { id: 10, name: 'ΕΝΔΥΣΗ', parent: 0 }, { id: 11, name: 'ΠΑΝΤΕΛΟΝΙΑ', parent: 10 }, { id: 12, name: 'NORDHAWK', parent: 11 },
  { id: 20, name: 'NORDHAWK', parent: 0 }, { id: 21, name: 'ΠΑΝΤΕΛΟΝΙΑ NORDHAWK', parent: 20 },
  { id: 30, name: 'ΦΛΙΣ', parent: 10 }, { id: 31, name: 'ΛΙΜΕΝΙΚΟ ΣΩΜΑ', parent: 30 }, { id: 32, name: 'ΠΥΡΟΣΒΕΣΤΙΚΗ', parent: 30 },
  { id: 33, name: 'ΚΑΠΕΛΑ', parent: 10 }, { id: 34, name: 'ΛΙΜΕΝΙΚΟ ΣΩΜΑ', parent: 33 }, { id: 35, name: 'ΠΥΡΟΣΒΕΣΤΙΚΗ', parent: 33 },
  { id: 40, name: 'ΒΛΗΜΑΤΑ', parent: 0 }, { id: 41, name: '4.5MM', parent: 40 }, { id: 42, name: '5.5MM', parent: 40 },
  { id: 50, name: 'ΜΟΝΑΧΙΚΗ', parent: 0 },
];
const idx = { cats, byId: new Map(cats.map((c) => [c.id, c])), pathOf: (id) => { const o = []; let c = cats.find((x) => x.id === id); while (c) { o.unshift(c.name); c = cats.find((x) => x.id === c.parent); } return o; }, ancestors: (id) => { const o = []; let c = cats.find((x) => x.id === id); while (c) { o.push(c); c = cats.find((x) => x.id === c.parent); } return o; } };
let nid = 1000;
const P = (name, brand, catsOf) => ({ id: nid++, type: 'simple', name, brand, cats: catsOf, attrs: [] });
const products = [];
for (let i = 0; i < 12; i++) products.push(P(`ΜΑΧΑΙΡΙ ZORVEX MODEL${i} BLACK`, 'ZORVEX', [1, 2]));
for (let i = 0; i < 3; i++) products.push(P(`ΜΑΧΑΙΡΙ ZORVEX TANTO${i}`, 'ZORVEKS', [1, 2])); // misspelt field, title right
for (let i = 0; i < 10; i++) products.push(P(`ΜΑΧΑΙΡΙ KALDURA K${i}`, 'KALDURA', [1, 3]));
for (let i = 0; i < 10; i++) products.push(P(`ΘΗΚΗ ΓΕΜΙΣΤΗΡΩΝ BRAVOLT UNI${i}`, 'BRAVOLT', [4, 5]));
products.push(P('ΘΗΚΗ ΓΕΜΙΣΤΗΡΩΝ BRAVOLT UNI0 TAN', 'QUIETEAR', [4, 5])); // wrong brand field: title + category + same model say BRAVOLT
for (let i = 0; i < 8; i++) products.push(P(`ΩΤΟΑΣΠΙΔΕΣ QUIETEAR Q${i}`, 'QUIETEAR', [4, 6]));
const braInQuiet = P('ΘΗΚΗ BRAVOLT ΓΙΑ ΑΣΥΡΜΑΤΟ R2', 'BRAVOLT', [4, 6]); products.push(braInQuiet); // in another brand's category
// two views of one pair of trousers (kind tree + brand tree): the shop does it for most
for (let i = 0; i < 10; i++) products.push(P(`ΠΑΝΤΕΛΟΝΙ NORDHAWK RIDGE${i} ΧΑΚΙ`, 'NORDHAWK', [10, 11, 12, 20, 21]));
const onlyOne = P('ΠΑΝΤΕΛΟΝΙ NORDHAWK RIDGE99 ΜΑΥΡΟ', 'NORDHAWK', [10, 11, 12]); products.push(onlyOne);
// colours of ONE model: one decision of the shop, not ten
for (const col of ['BLACK', 'OLIVE', 'COYOTE', 'TAN', 'GREY', 'NAVY']) products.push(P(`ΜΠΛΟΥΖΑ ODDLY ONE ${col}`, 'ODDLY', [50]));
const oddOther = P('ΜΠΛΟΥΖΑ ODDLY TWO', 'ODDLY', []); products.push(oddOther);
// bodies: a dimension the tree repeats
for (let i = 0; i < 5; i++) products.push(P(`ΖΑΚΕΤΑ ΦΛΙΣ ΛΙΜΕΝΙΚΟ ΣΩΜΑ F${i}`, 'FAGX', [10, 30, 31]));
for (let i = 0; i < 5; i++) products.push(P(`ΖΑΚΕΤΑ ΦΛΙΣ ΠΥΡΟΣΒΕΣΤΙΚΗ P${i}`, 'FAGX', [10, 30, 32]));
const navy1 = P('ΖΑΚΕΤΑ ΦΛΙΣ ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ', 'FAGX', [10, 30]); products.push(navy1);
const navy2 = P('ΖΑΚΕΤΑ ΦΛΙΣ ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ ΝΕΑ', 'FAGX', [10, 30]); products.push(navy2);
const noCat = P('ΖΑΚΕΤΑ ΦΛΙΣ ZX', 'FAGX', []); products.push(noCat);
// exclusive calibres
for (let i = 0; i < 9; i++) products.push(P(`ΒΛΗΜΑΤΑ PELLA 4.5MM N${i}`, 'PELLA', [40, 41]));
for (let i = 0; i < 9; i++) products.push(P(`ΒΛΗΜΑΤΑ PELLA 5.5MM N${i}`, 'PELLA', [40, 42]));
const p55 = P('ΒΛΗΜΑΤΑ PELLA 5.5MM HEAVY', 'PELLA', [40, 42]); products.push(p55);
const input = { idx, products };
const L = [{ site: 'sf', products, categories: cats }];

section('Μάρκες ΧΩΡΙΣ μητρώο: η γενική λογική βρίσκει γραφές, λάθη και αντιφάσεις');
B.setSeed(false);
{
  const A = B.audit(L);
  const g = A.groups.find((x) => x.names.some((n) => n.name === 'ZORVEKS'));
  ok(g && g.canon === 'ZORVEX' && g.status === 'candidate', 'ZORVEKS ~ ZORVEX: υποψήφιο (όχι «επιβεβαιωμένο») με κανονική γραφή αυτή των τίτλων', JSON.stringify(g && { canon: g.canon, status: g.status }));
  ok(g && g.fix[0].pids.every((x) => x.title), 'κάθε προϊόν με «ZORVEKS» έχει απόδειξη στον δικό του τίτλο (γράφει ZORVEX)');
  const w = A.wrong.find((x) => x.filed === 'QUIETEAR' && /BRAVOLT UNI0 TAN/.test(x.name));
  ok(w && w.said === 'BRAVOLT' && w.proofs.length >= 3, 'λάθος πεδίο μάρκας: τίτλος + κατηγορία + ίδιο μοντέλο λένε BRAVOLT', JSON.stringify(w));
  ok(!A.wrong.some((x) => /ΩΤΟΑΣΠΙΔΕΣ/.test(x.name)), 'κανένα «λάθος» στα σωστά QUIETEAR');
  ok(!A.groups.some((x) => x.names.some((n) => n.name === 'KALDURA') && x.names.some((n) => n.name === 'ZORVEX')), 'διαφορετικές μάρκες που δεν μοιάζουν δεν ενώνονται');
}
section('Μάρκες: μια απόφαση ανθρώπου γίνεται γνώση (και αναιρείται)');
{
  const r = B.decide({ verdict: 'same', names: ['ZORVEX', 'ZORVEKS'], canon: 'ZORVEX', rel: 'misspelling' }, 'owner');
  ok(B.same('ZORVEKS', 'ZORVEX') && B.resolve('ZORVEKS').rel === 'misspelling', 'μετά την απόφαση: ZORVEKS = ZORVEX (λάθος γραφή)');
  ok(B.audit(L).groups.find((x) => x.names.some((n) => n.name === 'ZORVEKS')).status === 'verified' || B.audit(L).groups.find((x) => x.names.some((n) => n.name === 'ZORVEKS')).status === 'merged', 'η ομάδα είναι πια επιβεβαιωμένη');
  B.decide({ verdict: 'undo', id: r.id, names: ['ZORVEX', 'ZORVEKS'] }, 'owner');
  ok(!B.same('ZORVEKS', 'ZORVEX'), 'αναίρεση: ξανά άγνωστο');
  B.decide({ verdict: 'distinct', names: ['KALDURA', 'KALDURRA'] }, 'owner');
  ok(B.distinct('KALDURA', 'KALDURRA') && !require(APP + '/lib/market').sameBrand('KALDURA', 'KALDURRA'), '«διαφορετικές» ⇒ ποτέ ίδιες, ούτε στην αντιστοίχιση τιμών (που αλλιώς θα τις ένωνε)');
}
section('Μάρκες ΜΕ μητρώο: μάρκα ≠ κατασκευαστής ≠ διανομέας');
B.setSeed(true);
{
  ok(B.same('TOKISHU', 'TOKISU') && B.resolve('TOKISHU').rel === 'misspelling', 'TOKISHU = TOKISU (λάθος γραφή, με πηγές)');
  ok(B.same('COLUMBIA RIVER KNIFE & TOOL', 'CRKT') && B.alts('CRKT').some((x) => /COLUMBIA/i.test(x)), 'CRKT = Columbia River Knife & Tool· οι αναζητήσεις παίρνουν και τις δύο');
  ok(!B.alts('TOKISU').includes('TOKISHU'), 'οι λάθος γραφές ΔΕΝ μπαίνουν στις αναζητήσεις');
  ok(B.distinct('AMOMAX', 'EARMOR'), 'AMOMAX / EARMOR: επιβεβαιωμένα διαφορετικές εταιρείες');
  ok(!B.same('MSA', 'SORDIN') && B.coreKey('MSA') === 'MSA', 'MSA (διανομέας) δεν είναι η μάρκα SORDIN');
  ok(B.same('STURM', 'MIL-TEC', { maker: true }) && !B.same('STURM', 'MIL-TEC'), 'STURM: κατασκευαστής της MIL-TEC (ίδιος κατασκευαστής για αντιστοίχιση, όχι ίδια μάρκα)');
  ok(!B.same('H&N', 'H&K') && B.distinct('H&N', 'HECKLER & KOCH'), 'H&N ≠ H&K (ένα γράμμα διαφορά δεν αρκεί)');
  ok(require(APP + '/lib/market').sameBrand('TOKISHU', 'TOKISU') && require(APP + '/lib/checks').sameBrand('CRKT', 'COLUMBIA RIVER KNIFE'), 'η αντιστοίχιση τιμών και οι τίτλοι χρησιμοποιούν το ίδιο μητρώο');
}

section('Κατηγορίες από πολλά σήματα (συνθετικός κατάλογος, χωρίς γνωστά ονόματα)');
B.setSeed(false);
{
  const m = C.model('sf', input, { feedback: new Map() });
  const s1 = C.suggest('sf', onlyOne, { model: m });
  ok(s1[0] && s1[0].id === 21 && s1[0].kind === 'add', 'δεύτερη κατηγορία από το μοτίβο του καταστήματος (προβολή είδους + μάρκας)', JSON.stringify(s1));
  ok(s1[0] && /ανεξάρτητα προϊόντα/.test(s1[0].why) && s1[0].n === 10 && /\d+%/.test(s1[0].why), 'με αριθμό ανεξάρτητων προϊόντων και ποσοστό στην αιτιολόγηση', s1[0] && s1[0].why);
  ok(!s1.some((x) => x.id === 20), 'ποτέ γονική κατηγορία μαζί με τη θυγατρική της');
  const s2 = C.suggest('sf', oddOther, { model: m });
  ok(!s2.some((x) => x.id === 50), 'τα 6 χρώματα ΕΝΟΣ μοντέλου μετρούν για ένα προϊόν: καμία κατηγορία από «μοτίβο» 1 προϊόντος', JSON.stringify(s2));
  const s3 = C.suggest('sf', p55, { model: m });
  ok(!s3.some((x) => x.id === 41), 'κατηγορίες που το κατάστημα κρατά χωριστά (4.5MM / 5.5MM) δεν προτείνονται μαζί');
  const s4 = C.suggest('sf', noCat, { model: m });
  ok(s4[0] && s4[0].kind === 'primary' && s4[0].id === 30, 'χωρίς κατηγορία → η πρώτη, από το είδος', JSON.stringify(s4));
  const s5 = C.suggest('sf', braInQuiet, { model: m });
  ok(s5[0] && s5[0].kind === 'move' && s5[0].id === 5 && s5[0].remove.includes(6), 'σε κατηγορία ΑΛΛΗΣ μάρκας → μετακίνηση στην κατηγορία της μάρκας του', JSON.stringify(s5));
  const g = C.gaps('sf', input);
  const gn = g.find((x) => x.value === 'ΛΙΜΕΝΙΚΟ ΣΩΜΑ');
  const gNavy = g.find((x) => /ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ/.test(x.products.map((p) => p.name).join(' ')));
  ok(!gn, 'καμία «έλλειψη» για τιμή που ήδη υπάρχει');
  ok(!gNavy, 'ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ δεν είναι κατηγορία πουθενά στο δέντρο: δεν επινοείται «κενό»');
  // a shop that has the dimension (bodies) and the value elsewhere → a gap for a person, ≥2 products to propose
  cats.push({ id: 60, name: 'ΣΗΜΑΤΑ', parent: 0 }, { id: 61, name: 'ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ', parent: 60 }, { id: 62, name: 'ΛΙΜΕΝΙΚΟ ΣΩΜΑ', parent: 60 }, { id: 63, name: 'ΠΥΡΟΣΒΕΣΤΙΚΗ', parent: 60 });
  idx.byId = new Map(cats.map((c) => [c.id, c]));
  const g2 = C.gaps('sf', input).find((x) => x.value === 'ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ' && x.parent === 'ΕΝΔΥΣΗ › ΦΛΙΣ');
  ok(g2 && g2.n === 2 && g2.propose, 'ΦΛΙΣ έχει υποκατηγορίες ανά σώμα αλλά όχι ΠΟΛΕΜΙΚΟ ΝΑΥΤΙΚΟ: 2 προϊόντα → πρόταση για άνθρωπο', JSON.stringify(g2));
  // a person's no on a rule, twice → the rule is not used again
  const s0 = C.suggest('sf', onlyOne, { model: m })[0];
  const fb = new Map([[s0.kindKey + '>' + s0.id, { yes: 0, no: 2 }]]);
  const m2 = C.model('sf', input, { feedback: fb });
  ok(!C.suggest('sf', onlyOne, { model: m2 }).some((x) => x.id === 21), 'δύο «όχι» για αυτό το είδος σε αυτή την κατηγορία → δεν ξαναπροτείνεται (σε κανένα όμοιο)');
  const m3 = C.model('sf', input, { feedback: new Map([[s0.kindKey + '>' + s0.id, { yes: 0, no: 1 }]]) });
  const s6 = C.suggest('sf', onlyOne, { model: m3 })[0];
  ok(!s6 || s6.conf < s0.conf, `ένα «όχι» χαμηλώνει τη σιγουριά (${s0.conf} → ${s6 ? s6.conf : 'κάτω από το όριο: δεν προτείνεται'})`);
  const ev = C.evaluate('sf', input, 3);
  ok(ev.tested > 0 && ev.recall > 0, `μέτρηση με απόκρυψη: ${ev.tested} προϊόντα, ανάκληση ${ev.recall}%, ακρίβεια ≥ ${ev.precisionLB}%`);
}
B.setSeed(true);

section('Προφίλ έρευνας: το PC δεν παίρνει ποτέ το ελαφρύ του cloud');
{
  const cf = require(APP + '/lib/codefind');
  const L = cf.profileLimits('local-full'), Cl = cf.profileLimits('cloud-light'), M = cf.profileLimits('manual');
  ok(L.shopsPerBrand === 8 && L.maxQueries >= 20 && L.maxPages >= 100 && !L.light && L.minQueries === 4 && L.stale === 3, 'LOCAL FULL: 8 καταστήματα μάρκας (όχι 3), ταβάνι ≥20 αναζητήσεις / ≥100 σελίδες, ΧΩΡΙΣ αναγκαστικές αναζητήσεις (σταματά όταν δεν φέρνουν νέο)', JSON.stringify(L));
  ok(Cl.light && Cl.maxQueries <= 5 && Cl.profile === 'cloud-light', 'CLOUD LIGHT μόνο για το cloud');
  ok(M.maxQueries === M.fullQueries && M.maxPages === M.fullPages, 'MANUAL PRIORITY: όλο το πλάνο');
  ok(cf.profileLimits('local-full', { maxQueries: 40 }).maxQueries === 40, 'μεγαλύτερο όριο του ανθρώπου μένει (ποτέ μικρότερο από το προφίλ)');
}

section('Διασταύρωση: ανεξάρτητες πηγές, όχι σελίδες ούτε συγκρίσεις τιμών');
{
  const E = require(APP + '/lib/evidence');
  const S = (host, ean, extra) => Object.assign({ host, site: require(APP + '/lib/util').siteOf(host), ean, match: 'exact', agg: '' }, extra || {});
  const c1 = E.crossCheck('ean', '', [S('shop-a.gr', '4046872130007'), S('www.shop-a.gr', '4046872130007')]);
  ok(c1.level === 'single', 'δύο σελίδες του ίδιου καταστήματος = μία πηγή («αβέβαιο»)', JSON.stringify(c1));
  const c2 = E.crossCheck('ean', '', [S('shop-a.gr', '4046872130007'), S('skroutz.gr', '4046872130007', { agg: 'compare' }), S('shop-b.de', '4046872130007')]);
  ok(c2.level === 'strong' && c2.agree.length === 2 && !c2.agree.includes('skroutz.gr'), 'σύγκριση τιμών δεν μετρά ως μάρτυρας· δύο καταστήματα = ισχυρό', JSON.stringify(c2));
  const c3 = E.crossCheck('sku', 'ABC-1', [S('a.gr', '', { sku: 'ABC-1' }), S('b.gr', '', { sku: 'XYZ-9' })]);
  ok(c3.level === 'conflict' && c3.disagree.length === 1, 'πηγές που διαφωνούν = «αντίφαση», με ποιες λένε τι');
  const c4 = E.crossCheck('brand', 'TOKISHU', [S('a.gr', '', { brand: 'Tokisu' }), S('b.es', '', { brand: 'TOKISU' })]);
  ok(c4.oursAgrees === true && c4.level === 'strong', 'η μάρκα διασταυρώνεται με το μητρώο (TOKISHU = TOKISU)');
  const c5 = E.crossCheck('ean', '', [S('a.gr', '4046872130007', { match: 'family' }), S('b.gr', '4046872130007', { match: 'similar' })]);
  ok(c5.level === 'none', 'άλλη παραλλαγή / παρόμοιο προϊόν δεν δίνουν ποτέ EAN');
}
section('Σιγουριά: ανεξάρτητα καταστήματα, όχι σελίδες (allaboutarmy + allaboutarmy.gr = μία πηγή)');
{
  const F = require(APP + '/lib/fixes');
  const c = { source: { kind: 'competitor', label: 'allaboutarmy (ίδια μάρκα και μοντέλο)', url: 'https://allaboutarmy.gr/product/x' }, sources: [{ kind: 'web', label: 'allaboutarmy.gr (ίδιο προϊόν στο internet)', url: 'https://www.allaboutarmy.gr/x?y=1' }] };
  const ind = F.independence(c);
  ok(ind.n === 1 && !ind.strong && ind.same.length === 1, 'κατάλογος + σελίδα internet του ίδιου καταστήματος = 1 ανεξάρτητη πηγή', JSON.stringify(ind));
  const c2 = { source: { kind: 'competitor', label: 'allaboutarmy (ίδιο EAN)', url: '' }, sources: [{ kind: 'web', label: 'allaboutarmy.gr (ίδιο προϊόν στο internet)', url: 'https://allaboutarmy.gr/a' }, { kind: 'web', label: 'military1st.co.uk (ίδιο προϊόν στο internet)', url: 'https://www.military1st.co.uk/b' }] };
  ok(F.independence(c2).n === 2, 'χωρίς διεύθυνση: το όνομα του καταστήματος ταιριάζει με το domain του (allaboutarmy = allaboutarmy.gr) · άλλο κατάστημα = 2η πηγή');
  ok(F.independence({ source: { kind: 'supplier', label: 'Τιμοκατάλογος X' } }).strong, 'αντιπρόσωπος / δικό μας site / κανόνας μετρούν μόνα τους');
}
section('Πρόγραμμα του PC: ενημερώνεται μόνο του σε ήσυχη ώρα (όχι πάνω στη δουλειά κάποιου)');
{
  const LA = require(APP + '/lib/localapp');
  const e0 = { l: process.env.SFK_LOCAL, s: process.env.SFK_LOCAL_SHA };
  process.env.SFK_LOCAL = '1'; process.env.SFK_LOCAL_SHA = 'a'.repeat(40);
  const T = Date.parse('2026-11-30T10:00:00Z'); // 12:00 Athens
  LA.state.latest = 'b'.repeat(40); LA.state.newerSince = 0; LA.state.usedAt = T; LA.state.postAt = T;
  ok(!LA.autoPlan(T).due, 'νέα έκδοση μόλις βρέθηκε: περιμένει 10′');
  ok(!LA.autoPlan(T + 15 * 60000).due, 'κάποιος δούλευε πριν από 15′: δεν κλείνει πάνω του');
  ok(LA.autoPlan(T + 25 * 60000).due, 'κανείς στην οθόνη 20′: ενημερώνεται');
  LA.state.newerSince = 0; const N = Date.parse('2026-12-01T01:30:00Z'); LA.state.usedAt = N - 60000; LA.state.postAt = N - 40 * 60000;
  LA.autoPlan(N - 11 * 60000);
  ok(LA.autoPlan(N).due, 'νύχτα (03:30) με την οθόνη ανοιχτή αλλά καμία ενέργεια 30′: ενημερώνεται');
  LA.state.latest = 'a'.repeat(40);
  ok(!LA.autoPlan(N).due, 'ίδια έκδοση: τίποτα');
  process.env.SFK_LOCAL = e0.l || ''; process.env.SFK_LOCAL_SHA = e0.s || ''; if (!e0.l) delete process.env.SFK_LOCAL; if (!e0.s) delete process.env.SFK_LOCAL_SHA;
}
section('Ημερήσιο αντίγραφο στον υπολογιστή και με τη βάση (πακέτο 1/12 10:20)');
{
  const H = require(APP + '/lib/health');
  ok(H.localCopyWanted({ github: false, cloudHost: false }), 'PC με Supabase, χωρίς GitHub: φτιάχνει το δικό του ημερήσιο αντίγραφο (πριν: ποτέ → ΚΡΙΣΙΜΟ)');
  ok(!H.localCopyWanted({ github: true, cloudHost: false }) && !H.localCopyWanted({ github: false, cloudHost: true }), 'με αντίγραφο στο GitHub, ή στο δωρεάν cloud (ο δίσκος σβήνεται): όχι');
}
section('Λύσεις από την έρευνα, όχι μόνο πηγές (καρτέλα προϊόντος)');
{
  const U = require(APP + '/lib/util'), E = require(APP + '/lib/evidence');
  ok(U.shopOf('allaboutarmy') === U.shopOf('www.allaboutarmy.gr') && U.shopOf('ALL ABOUT ARMY') === 'allaboutarmy' && U.shopOf('shop.example.co.uk') === 'example', 'ένα κατάστημα με όλα του τα ονόματα (κατάλογος, domain, .com/.gr)');
  const S = (host, sku) => ({ host, site: U.shopOf(host), sku, match: 'exact', agg: '' });
  const one = E.crossCheck('sku', '', [S('allaboutarmy', 'MT-1'), S('allaboutarmy.gr', 'MT-1')]);
  ok(one.level === 'single', 'allaboutarmy (κατάλογος) + allaboutarmy.gr (internet) = μία πηγή, όχι «σίγουρο»', JSON.stringify(one));
  const two = E.crossCheck('sku', '', [S('allaboutarmy.gr', 'MT-1'), S('military1st.co.uk', 'MT-1')]);
  const sol = E.solutionsOf('sf', { id: 999999 }, { brand: E.crossCheck('brand', 'X', []), sku: two, ean: one.level ? E.crossCheck('ean', '', []) : null }, []);
  ok(sol.length === 1 && sol[0].kind === 'sure' && sol[0].to === 'MT-1' && sol[0].edit === 'sku', 'δύο ανεξάρτητα καταστήματα, κενός κωδικός → λύση «Χρήση MT-1» (με έγκριση του ανθρώπου)', JSON.stringify(sol));
  const sol1 = E.solutionsOf('sf', { id: 999999 }, { brand: E.crossCheck('brand', 'X', []), sku: one, ean: E.crossCheck('ean', '', []) }, []);
  ok(sol1[0].kind === 'single' && /αβέβαιο/.test(sol1[0].why), 'μία πηγή → «αβέβαιο», μόνο αν το επιβεβαιώσει ο άνθρωπος');
}
section('«Λάθος μάρκα»: όχι υλικό, οργανισμός ή σειρά της ίδιας μάρκας (πραγματικός κατάλογος 1/12: 27 → 14)');
{
  const L = [{ site: 'sf', categories: [{ id: 9, name: 'SOG' }], products: [
    { id: 1, name: 'ΜΟΝΗ ΘΗΚΗ ΓΕΜΙΣΤΗΡΑ KYDEX SPEC OPS HOLSTERS 9mm', brand: 'SPEC OPS HOLSTERS' },
    { id: 2, name: 'ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ KYDEX', brand: 'SPEC OPS HOLSTERS' }, { id: 3, name: 'ΠΟΡΤΟΦΟΛΙ KYDEX', brand: 'KYDEX' }, { id: 4, name: 'ΘΗΚΗ KYDEX ΜΑΥΡΗ', brand: 'KYDEX' },
    { id: 5, name: 'ΜΑΚΟ ΜΠΛΟΥΖΑΚΙ Ε.Κ.Α.Β ΜΕ ΚΕΝΤΗΜΑ', brand: 'JHK' }, { id: 6, name: 'ΜΠΛΟΥΖΑ Ε.Κ.Α.Β', brand: 'Ε.Κ.Α.Β' },
    { id: 7, name: 'ΚΑΡΑΜΠΙΝΑ MKA ARMS HUSAN 1919 MATCH', brand: 'MKA ARMS' }, { id: 8, name: 'ΚΑΡΑΜΠΙΝΑ HUSAN ARMS', brand: 'HUSAN' },
    { id: 10, name: 'ΣΟΥΓΙΑΣ SOG ESCAPE', brand: 'CRKT', cats: [9] }, { id: 11, name: 'ΣΟΥΓΙΑΣ SOG FLASH', brand: 'SOG', cats: [9] }, { id: 12, name: 'ΣΟΥΓΙΑΣ CRKT M16', brand: 'CRKT' }] }];
  const w = B.audit(L).wrong.map((x) => x.id);
  ok(!w.includes(1) && !w.includes(2), 'KYDEX (υλικό) δεν προτείνεται ποτέ ως μάρκα', JSON.stringify(w));
  ok(!w.includes(5), 'Ε.Κ.Α.Β (οργανισμός με τελείες) δεν είναι μάρκα');
  ok(!w.includes(7), 'ο τίτλος γράφει ΚΑΙ τη μάρκα του πεδίου (MKA ARMS HUSAN): καμία αντίφαση');
  ok(w.includes(10), 'το πραγματικό λάθος μένει: ΣΟΥΓΙΑΣ SOG ESCAPE με μάρκα CRKT → SOG');
}
section('Μάθηση από αποφάσεις (ανεξάρτητος έλεγχος 1/12)');
{
  const DL = require(APP + '/lib/decisionlog'), CP = require(APP + '/lib/catpredict');
  DL.append([{ id: 'sf:9001:cats', site: 'sf', pid: 9001, field: 'cats', name: 'X', status: 'rejected', from: [], to: { kind: 'ΣΑΚΙΔΙΟ', id: 77, path: 'ΑΞΕΣΟΥΑΡ' }, source: { kind: 'rule', label: 'κατηγορίες' } },
    { id: 'sf:9002:cats', site: 'sf', pid: 9002, field: 'cats', name: 'Y', status: 'approved', from: [], to: { kind: 'ΣΑΚΙΔΙΟ', id: 77, path: 'ΑΞΕΣΟΥΑΡ' }, source: { kind: 'rule', label: 'κατηγορίες' } }]);
  const fb = CP.feedback('sf').get('ΣΑΚΙΔΙΟ>77');
  ok(fb && fb.no === 1 && fb.yes === 1, 'το ναι / όχι στις κατηγορίες φτάνει στη μάθηση (πριν: διαβαζόταν το σύντομο κείμενο — η μάθηση κατηγοριών ήταν «νεκρή»)', JSON.stringify(fb));
  const store = require(APP + '/lib/store');
  store.write('photo-checks', { items: { 'sf:1|https://shop-x.gr/a.jpg': { k: 'sf:1', url: 'https://shop-x.gr/a.jpg', host: 'shop-x.gr', verdict: 'no', category: 'rejected', fromFixes: true }, 'sf:1|https://shop-x.gr/b.jpg': { k: 'sf:1', url: 'https://shop-x.gr/b.jpg', host: 'shop-x.gr', verdict: 'no', category: 'rejected', fromFixes: true } } });
  const sx = require(APP + '/lib/sources').view().sources.find((x) => x.host === 'shop-x.gr');
  ok(!sx || !sx.fields.photo || !sx.fields.photo.n, 'μια απορριφθείσα ΟΜΑΔΑ φωτογραφιών δεν μετριέται ξανά ανά φωτογραφία κατά του καταστήματος');
  store.write('photo-checks', { items: {} });
  // the record of the shops for a field caps the certainty of what only they say
  const FX = require(APP + '/lib/fixes');
  const fx = {}; for (let i = 0; i < 12; i++) fx['sf:' + (8000 + i) + ':sku'] = { status: i < 3 ? 'approved' : 'rejected', src: 'badshop.gr', fd: 'sku', at: '2026-11-30T10:00:00Z' };
  const keepF = store.read('fixes', null); store.write('fixes', Object.assign({}, keepF || {}, fx)); FX._trustReset();
  const c = { field: 'sku', level: 'high', confidence: 94, why: '', source: { kind: 'competitor', label: 'badshop.gr', url: 'https://badshop.gr/p/1' } };
  FX._shopTrust(c);
  ok(c.confidence < 60 && c.level === 'medium' && c.trustCap, 'κωδικός μόνο από κατάστημα που απέρριψες 9 στα 12: Σιγουριά ≤ ό,τι δείχνει το ιστορικό του, όχι «σίγουρο» (πριν: 94%)', JSON.stringify([c.confidence, c.level]));
  store.write('fixes', keepF || {}); FX._trustReset();
  DL.append([{ id: 'sf:9101:gtin', site: 'sf', pid: 9101, field: 'gtin', name: 'A', status: 'rejected', from: '', to: '4046872358951', source: { kind: 'web', label: 'x.gr' } }]);
  FX._trustReset();
  const c2 = { site: 'sf', pid: 9102, field: 'gtin', to: '4046872358951', level: 'high', why: '' };
  FX._rejectedBefore(c2);
  const c3 = { site: 'sf', pid: 9101, field: 'gtin', to: '4046872358951', level: 'high', why: '' };
  FX._rejectedBefore(c3);
  DL.append([{ id: 'sf:9101:gtin', site: 'sf', pid: 9101, field: 'gtin', name: 'A', status: 'approved', from: '', to: '4046872358951', source: { kind: 'web', label: 'x.gr' } }]);
  FX._trustReset();
  const c4 = { site: 'sf', pid: 9103, field: 'gtin', to: '4046872358951', level: 'high', why: '' };
  FX._rejectedBefore(c4);
  ok(c4.level === 'high' && !c4.rejectedElsewhere, 'η απόρριψη που άλλαξε σε έγκριση δεν μετρά πια (μόνο η τελευταία απόφαση κάθε προϊόντος)');
  ok(c2.level === 'medium' && c2.rejectedElsewhere === 1 && /απέρριψες ήδη/.test(c2.why) && c3.level === 'high', 'ίδιο EAN που απέρριψες σε άλλο προϊόν: η νέα πρόταση το λέει και δεν είναι «σίγουρη» (για το ίδιο προϊόν μετρά η δική του απόφαση)', JSON.stringify([c2.level, c3.level]));
}
section('Μία κλίμακα βεβαιότητας (master prompt 1/12 §4)');
{
  const CT = require(APP + '/lib/certainty');
  const S = (o) => CT.ofFix(Object.assign({ confidence: 92, level: 'high', indep: 2, source: { kind: 'competitor', label: 'a.gr' }, sources: [{ kind: 'web', label: 'b.gr' }] }, o));
  ok(S({}) === 'high' && S({ source: { kind: 'rule', label: 'κανόνας' }, sources: [] }) === 'confirmed' && S({ level: 'medium', confidence: 78, indep: 1 }) === 'medium', 'δύο ανεξάρτητα καταστήματα = Υψηλή · κανόνας = Επιβεβαιωμένο · μία πηγή = Μέτρια');
  ok(S({ aiDoubt: { why: 'x' } }) === 'conflicting' && S({ prior: { status: 'approved', to: 'Y' } }) === 'conflicting' && S({ confidence: 55, level: 'medium' }) === 'low' && S({ indep: 0 }) === 'insufficient', 'το AI διαφωνεί / αντίθετα με παλιότερη απόφαση = Αντιφατικά στοιχεία · <70% = Χαμηλή · καμία ανεξάρτητη πηγή = Ανεπαρκή');
  ok(S({ source: { kind: 'rule', label: 'κατηγορίες' }, sources: [], level: 'medium', confidence: 55 }) === 'low' && S({ source: { kind: 'rule', label: 'μάρκα' }, sources: [], level: 'medium', confidence: 70, refused: 1 }) === 'medium', 'κανόνας που μόνο ΠΡΟΤΕΙΝΕΙ (55%, μέτριο) δεν είναι «Επιβεβαιωμένο» (ανεξάρτητος έλεγχος)');
  ok(CT.ofCheck('strong', false, '') === 'high' && CT.ofCheck('strong', false, 'X-1') === 'conflicting', 'κενή δική μας τιμή: όχι «Αντιφατικά» · άλλη δική μας τιμή: Αντιφατικά');
  ok(CT.ofCheck('conflict') === 'conflicting' && CT.ofCheck('strong') === 'high' && CT.ofCheck('single') === 'low' && CT.ofCheck('site') === 'insufficient' && CT.ofCheck('extensive') !== 'confirmed', 'έρευνα: ποτέ «Επιβεβαιωμένο» μόνο από καταστήματα (χρειάζεται άνθρωπος / προμηθευτής)');
  const E = require(APP + '/lib/evidence');
  ok(E.crossCheck('sku', '', []).certainty === 'insufficient', 'κάθε διασταύρωση της έρευνας λέει και τη βεβαιότητα στην ίδια κλίμακα');
}
section('Μοντέλο μάρκας ≠ νέα κατηγορία (πραγματική περίπτωση 9/12: «ΑΕΡΟΒΟΛΑ ΤΥΦΕΚΙΑ › FENIX» για COMETA FENIX)');
{
  // the shape of the real tree: rifles split by brand (two brands with an EMPTY brand field, so no list knows them),
  // torches split by brand too, and one torch brand has the same name as a line of an air-rifle brand
  const cz = [
    { id: 70, name: 'ΑΕΡΟΒΟΛΑ', parent: 0 }, { id: 71, name: 'ΑΕΡΟΒΟΛΑ ΤΥΦΕΚΙΑ', parent: 70 }, { id: 72, name: 'NORVALA', parent: 71 },
    { id: 73, name: 'DIRANA', parent: 71 }, { id: 74, name: 'KOMETRA AIRGUNS', parent: 71 }, { id: 75, name: 'ΑΕΡΟΒΟΛΑ ΠΙΣΤΟΛΙΑ', parent: 70 },
    { id: 76, name: 'NORVALA', parent: 75 }, { id: 77, name: 'DIRANA', parent: 75 },
    { id: 80, name: 'ΦΑΚΟΙ', parent: 0 }, { id: 81, name: 'FENRAX', parent: 80 }, { id: 82, name: 'ΦΑΚΟΙ ΚΕΦΑΛΗΣ', parent: 80 }, { id: 83, name: 'FENRAX', parent: 82 },
  ];
  const ix = { cats: cz, byId: new Map(cz.map((c) => [c.id, c])), pathOf: (id) => { const o = []; let c = cz.find((x) => x.id === id); while (c) { o.unshift(c.name); c = cz.find((x) => x.id === c.parent); } return o; }, ancestors: (id) => { const o = []; let c = cz.find((x) => x.id === id); while (c) { o.push(c); c = cz.find((x) => x.id === c.parent); } return o; } };
  const pr = [];
  for (let i = 0; i < 4; i++) pr.push(P(`ΑΕΡΟΒΟΛΟ NORVALA X${i} 4.5MM`, '', [70, 71, 72]), P(`ΑΕΡΟΒΟΛΟ ΠΙΣΤΟΛΙ NORVALA P${i}`, '', [70, 75, 76]));
  for (let i = 0; i < 4; i++) pr.push(P(`ΑΕΡΟΒΟΛΟ DIRANA D${i} 5.5MM`, '', [70, 71, 73]), P(`ΑΕΡΟΒΟΛΟ ΠΙΣΤΟΛΙ DIRANA Q${i}`, '', [70, 75, 77]));
  for (let i = 0; i < 3; i++) pr.push(P(`ΦΑΚΟΣ FENRAX PD${i}`, '', [80, 81]), P(`ΦΑΚΟΣ ΚΕΦΑΛΗΣ FENRAX HL${i}`, '', [80, 82, 83]));
  const kom = [];
  for (let i = 0; i < 4; i++) kom.push(P(`ΑΕΡΟΒΟΛΟ ΕΛΑΤΗΡΙΟΥ KOMETRA MOD. FENRAX ${400 + i} S-COMPACT 5.5MM`, 'KOMETRA AIRGUNS', [70, 71, 74]));
  pr.push(...kom);
  const g = C.gaps('sf', { idx: ix, products: pr });
  ok(!g.some((x) => x.value === 'FENRAX'), 'FENRAX μετά τη μάρκα KOMETRA (MOD.) = μοντέλο της, ποτέ «νέα υποκατηγορία FENRAX» στα αεροβόλα', JSON.stringify(g.map((x) => [x.parent, x.value, x.n])));
  // each safeguard alone: a model right after the brand, even if the torches' FENRAX looked like a dimension
  const kom2 = P('ΑΕΡΟΒΟΛΟ KOMETRA FENRAX 500', 'KOMETRA AIRGUNS', [70, 71]);
  const g2 = C.gaps('sf', { idx: ix, products: pr.concat([kom2]) });
  ok(!g2.some((x) => x.value === 'FENRAX'), 'και με το προϊόν μόνο στη γονική: η λέξη μετά τη μάρκα είναι μοντέλο', JSON.stringify(g2.map((x) => [x.parent, x.value, x.n])));
}

section('Αντίφαση μόνο για πραγματικά άλλη τιμή (ΖΑΚΕΤΑ FLEECE APU 14/12, D-14a)');
{
  const FX = require(APP + '/lib/fixes');
  const appr = { status: 'approved', hash: 'old', tv: 'APU', raw: 'APU' };
  ok(FX._sameDecisionValue({ field: 'brand', to: 'Apu' }, appr) && FX._sameDecisionValue({ field: 'brand', to: ' apu ' }, appr), '«Apu» / « apu » για εγκεκριμένο «APU» = ίδια τιμή (ούτε αντίφαση ούτε κάρτα)');
  ok(!FX._sameDecisionValue({ field: 'brand', to: 'APEX' }, appr), 'άλλη μάρκα = αντίφαση όπως πριν');
  ok(FX._sameDecisionValue({ field: 'name', to: 'ΖΑΚΕΤΑ FLEECE ΑPU' }, { tv: 'Ζακέτα fleece APU' }), 'τίτλος: τόνοι / μικρά / ελληνικό Α αντί για λατινικό = ίδιος');
  const known = new Map([['PENTAGON', 'PENTAGON'], ['MILTEC', 'MIL-TEC'], ['HELIKON', 'HELIKON-TEX']]);
  ok(FX._brandName('Apu', known).name === 'APU', 'μάρκα που βρέθηκε σε μικρά («Apu») γράφεται όπως το κατάστημα: «APU»', JSON.stringify(FX._brandName('Apu', known)));
}

console.log(`\n${passes} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
