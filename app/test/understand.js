'use strict';
// SF Κέντρο — Κατανόηση προϊόντος (8/12, Product Intelligence §2–§7): προφίλ προϊόντος (identity.understand),
// ανακάλυψη μαρκών (brands.discover), απόφαση κατηγορίας Α–Ε και νέες υποκατηγορίες (catstructure.decide /
// newCategories), δεύτερη ματιά AI (identity.aiLook: μόνο λέξεις του κειμένου), Υγεία καταλόγου (pi-*).
// Μικρός ΣΥΝΘΕΤΙΚΟΣ κατάλογος με τα μοτίβα των πραγματικών (FALX/FALCON, «ΘΗΚΗ ΓΙΑ GLOCK», CORDURA ως μάρκα).
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-understand-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);

const store = require('../lib/store');
store.init();
const P = (id, name, brand, cats, extra) => Object.assign({ id, name, brand: brand || '', sku: '', type: 'simple', cats: cats || [], images: [], attrs: [], desc: '', short: '' }, extra || {});
const TABLE = '<table><tr><th>Κατηγορία</th><th>Αντικείμενο</th><th>Παράμετρος</th></tr><tr><td>Οπτικά χαρακτηριστικά</td><td>Μεγέθυνση</td><td>x6 – x18</td></tr><tr><td>Ενέργεια</td><td>Τάση λειτουργίας</td><td>4,2 V DC</td></tr></table><p>Βάρος: 290g</p><p>Διαστάσεις: 189x84x57mm</p>';
const SF = {
  site: 'sf', syncedAt: '2026-12-08T10:00:00Z',
  categories: [
    { id: 10, name: 'ΘΗΚΕΣ', parent: 0 }, { id: 11, name: 'PENTAGON', parent: 10 }, { id: 12, name: 'CONDOR', parent: 10 },
    { id: 20, name: 'ΕΝΔΥΣΗ', parent: 0 }, { id: 21, name: 'ΠΑΝΤΕΛΟΝΙΑ', parent: 20 }, { id: 22, name: 'ΜΠΛΟΥΖΕΣ', parent: 20 },
    { id: 30, name: 'ΚΙΑΛΙΑ', parent: 0 },
    { id: 40, name: 'ΑΕΡΟΒΟΛΑ', parent: 0 }, { id: 50, name: 'SUPER POSE', parent: 0 }, { id: 60, name: 'ΠΙΣΤΟΛΙΑ', parent: 0 }, { id: 61, name: 'KIMBRA', parent: 60 },
  ],
  products: [
    P(1, 'ΘΗΚΗ PENTAGON ELPIS MOLLE CORDURA ΜΑΥΡΗ', 'PENTAGON', [10, 11], { sku: 'K16001-01', desc: '<p>Θήκη από ύφασμα CORDURA 500D με σύστημα MOLLE.</p><p>Υλικό: CORDURA 500D</p><p>Διαστάσεις: 20 x 12 x 6 cm</p><p>Βάρος: 180 g</p>' }),
    P(2, 'ΘΗΚΗ PENTAGON ARIS ΧΑΚΙ', 'PENTAGON', [10, 11], { sku: 'K16002-03' }),
    P(3, 'ΘΗΚΗ CONDOR MA35 ΜΑΥΡΗ', 'CONDOR', [10, 11], { sku: 'MA35-002' }),
    P(4, 'ΘΗΚΗ CONDOR MA36 ΧΑΚΙ', 'CONDOR', [10, 12], { sku: 'MA36-003' }),
    P(5, 'ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ ΓΙΑ GLOCK 17', 'GLOCK', [10], { brandSource: 'title' }),
    P(6, 'ΘΗΚΗ ΓΕΜΙΣΤΗΡΑ CORDURA ΜΑΥΡΗ', 'CORDURA', [10]),
    P(7, 'ΚΙΑΛΙΑ FALX OPTICS AEGEAN 7X50', 'FALCON', [30], { sku: 'AEGEAN-750', desc: TABLE }),
    P(8, 'ΚΙΑΛΙΑ FALCON PRO 10X42', 'FALCON', [30], { sku: 'FPRO-1042' }),
    P(9, 'ΖΑΚΕΤΑ NORDKAP ALPHA ΜΑΥΡΗ', '', [20]),
    P(10, 'ΖΑΚΕΤΑ NORDKAP OMEGA ΧΑΚΙ', '', [20]),
    P(11, 'ΓΙΛΕΚΟ PENTAGON ODOS ΜΑΥΡΟ', 'PENTAGON', [20]),
    P(12, 'ΓΥΝΑΙΚΕΙΑ ΜΠΛΟΥΖΑ PENTAGON AGERON ΜΑΥΡΗ', 'PENTAGON', [20, 22]),
    P(13, 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER ΧΑΚΙ', 'PENTAGON', [20, 21]),
    P(14, 'ΠΑΝΤΕΛΟΝΙ CONDOR STRYKER ΜΑΥΡΟ', 'CONDOR', [20, 21]),
    P(15, 'ΜΠΛΟΥΖΑ CONDOR TRIDENT ΧΑΚΙ', 'CONDOR', [20, 22]),
    P(16, 'ΣΑΚΙΔΙΟ ZEPHYRA 30L', '', [20]),
    // (9/12: real cases — GAMO C-15 offer package, COMETA MOD. FENIX, a plain item, a model said by a code, a code typed
    //  in Greek letters, the kind after a describing word, SUPER POSE written first by many brands, a brand's folder)
    P(17, 'ΑΕΡΟΒΟΛΟ ΠΙΣΤΟΛΙ CO2 GARVO C-15 BLOWBACK ΠΑΚΕΤΟ ΠΡΟΣΦΟΡΑΣ', 'GARVO', [40], { sku: '1000512', desc: '<p>Αεροβόλο πιστόλι με αμπούλα CO2.</p><p>Χαρακτηριστικά:</p><p>Μεταλλικό κλείστρο και πολυμερικός κορμός</p><p>Παλινδρόμηση κλείστρου (blow-back)</p><p>Συνολικό μήκος 177 mm</p><p>Βάρος 720 γρ</p><p>Ταχύτητα 131 m/s</p><p>Σε πακέτο προσφοράς με δώρο βαλιτσάκι μεταφοράς, 3 αμπούλες και 100 στόχους.</p>' }),
    P(18, 'ΑΕΡΟΒΟΛΟ ΕΛΑΤΗΡΙΟΥ KOMETRA MOD. FENRAX 400 5.5MM', 'KOMETRA AIRGUNS', [40], { sku: 'C400P550' }),
    P(19, 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ PENTAGON ΜΑΥΡΟ 75 ΛΙΤΡΑ', 'PENTAGON', [20], { sku: 'K16099-01' }),
    P(20, 'ΧΡΗΜΑΤΟΚΙΒΩΤΙΟ KUROVA 630520', 'KUROVA', [10], { sku: 'KV-630520' }),
    P(21, 'ΜΕΤΑΧΕΙΡΙΣΜΕΝΟ ΠΙΣΤΟΛΙ ΗΚ ΜΚ23', 'GLOCK', [60], { sku: 'HK-MK23' }),
    P(22, 'BENELLO RAFFA ETHOS ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ', 'BENELLO', [60], { sku: 'BN-RE1' }),
    P(23, 'SUPER POSE ALDOR X1 12/70', 'ALDOR', [50], { sku: 'AL-X1' }),
    P(24, 'SUPER POSE BERRIN Y2 12/70', 'BERRIN', [50], { sku: 'BE-Y2' }),
    P(25, 'SUPER POSE CAVEX Z3 12/70', 'CAVEX', [50], { sku: 'CA-Z3' }),
    P(26, 'KIMBRA RAPIDE SCORP 9MM', 'KIMBRA', [60, 61], { sku: 'KI-RS9' }),
    P(27, 'KIMBRA RAPIDE BLACK 9MM', 'KIMBRA', [60, 61], { sku: 'KI-RB9' }),
  ],
};
const before = JSON.stringify(SF);
store.write('catalog-sf', SF);
store.write('catalog-st', { site: 'st', syncedAt: null, categories: [], products: [] });
// (the kind words the sync learns from the titles — lib/catalog learnedTypes)
store.write('types', { map: {}, list: [], nouns: ['ΘΗΚΗ', 'ΖΑΚΕΤΑ', 'ΜΠΛΟΥΖΑ', 'ΠΑΝΤΕΛΟΝΙ', 'ΚΙΑΛΙΑ', 'ΓΙΛΕΚΟ', 'ΣΑΚΙΔΙΟ', 'ΑΕΡΟΒΟΛΟ', 'ΜΕΤΑΧΕΙΡΙΣΜΕΝΟ', 'ΗΜΙΑΥΤΟΜΑΤΗ'] });

const I = require('../lib/identity');
const B = require('../lib/brands');
const CS = require('../lib/catstructure');
const catalog = require('../lib/catalog');
const U = (id) => I.understand(catalog.byId('sf').get(id), 'sf');
const F = (u, f) => u.fields.find((x) => x.field === f) || {};

(async () => {
  section('Προφίλ προϊόντος (§2)');
  {
    const u = U(1);
    ok(F(u, 'kind').value === 'ΘΗΚΗ', '1. είδος από τον τίτλο: ΘΗΚΗ', F(u, 'kind').value);
    ok(F(u, 'brand').value === 'PENTAGON' && F(u, 'brand').status !== 'conflict', '1β. μάρκα PENTAGON (πεδίο + τίτλος)', JSON.stringify(F(u, 'brand')));
    ok(!/CORDURA|MOLLE/.test(F(u, 'model').value) && /ELPIS/.test(F(u, 'model').value), '1γ. CORDURA / MOLLE δεν είναι ποτέ μοντέλο', F(u, 'model').value);
    ok(/CORDURA/.test(F(u, 'material').value), '1δ. CORDURA = υλικό', F(u, 'material').value);
    ok(u.fields.every((x) => x.how !== undefined && x.status), '1ε. κάθε πεδίο έχει κατάσταση και «Γιατί;»');
    ok(F(u, 'specs').value && /Διαστάσεις/.test(F(u, 'specs').value), '1στ. τεχνικά από την περιγραφή', F(u, 'specs').value);
  }
  {
    const u = U(5);
    ok(F(u, 'brand').value !== 'GLOCK', '2. «ΘΗΚΗ ΓΙΑ GLOCK» δεν είναι προϊόν GLOCK', JSON.stringify(F(u, 'brand')));
    ok(/GLOCK/.test(F(u, 'compat').value), '2β. GLOCK = συμβατότητα', F(u, 'compat').value);
  }
  {
    const u = U(6);
    ok(F(u, 'brand').status === 'conflict' || !F(u, 'brand').value, '3. CORDURA στο πεδίο μάρκας: όχι μάρκα (αντίφαση)', JSON.stringify(F(u, 'brand')));
  }
  {
    const u = U(7);
    ok(F(u, 'brand').status === 'conflict' && u.conflicts.some((c) => c.field === 'brand'), '4. πεδίο FALCON ⇄ τίτλος FALX OPTICS: αντίφαση, δεν διαλέγει μόνο του', JSON.stringify(F(u, 'brand')));
    ok(!/FALX|OPTICS/.test(F(u, 'model').value), '4β. οι λέξεις της άλλης μάρκας δεν μπαίνουν στο μοντέλο', F(u, 'model').value);
    const S = I.specsOf(catalog.byId('sf').get(7)).specs;
    ok(S.some((s) => s.label === 'Μεγέθυνση' && /x6/.test(s.value)) && S.some((s) => s.label === 'Τάση λειτουργίας'), '4γ. πίνακας 3 στηλών: η πρώτη στήλη είναι ομάδα, όχι κλειδί', JSON.stringify(S.map((s) => s.label)));
    ok(!S.some((s) => /Παράμετρος|Αντικείμενο/.test(s.value + s.label)), '4δ. η κεφαλίδα του πίνακα δεν είναι χαρακτηριστικό', JSON.stringify(S));
  }
  {
    const u = U(12);
    ok(F(u, 'kind').value === 'ΜΠΛΟΥΖΑ', '5. «ΓΥΝΑΙΚΕΙΑ ΜΠΛΟΥΖΑ»: είδος η ΜΠΛΟΥΖΑ, όχι το επίθετο', F(u, 'kind').value);
    const k = require('../lib/kinds').headOf(['ΜΑΚΡΥΜΑΝΙΚΗ', 'ΜΠΛΟΥΖΑ', 'PENTAGON']);
    ok(k && k.kind === 'ΜΠΛΟΥΖΑ' && k.phrase === 'ΜΑΚΡΥΜΑΝΙΚΗ ΜΠΛΟΥΖΑ', '5β. kinds.headOf: επίθετο + ουσιαστικό', JSON.stringify(k));
    ok(!require('../lib/kinds').headOf(['ΘΗΚΗ', 'ΓΙΑ', 'GLOCK']), '5γ. πρόθεση μετά το είδος: όχι «επίθετο + είδος»');
  }
  {
    const u = U(16);
    ok(u.level !== 'good' && u.missing.some((m) => m.field === 'brand'), '6. χωρίς μάρκα: «λείπει μάρκα», όχι «κατανοητό»', u.level);
    ok(u.actions.every((a) => ['fixes', 'woo', 'research', 'check'].includes(a.where)), '6β. κάθε ενέργεια λέει πού γίνεται', JSON.stringify(u.actions.map((a) => a.where)));
    const dq = I.descQuality(catalog.byId('sf').get(16), [], []);
    ok(dq.level === 'none', '6γ. χωρίς περιγραφή: «none»', dq.level);
  }

  section('Κατανόηση από πραγματικές περιπτώσεις (9/12: GAMO C-15, COMETA FENIX, απλά είδη, είδος μετά από επίθετο)');
  {
    const F = (u, f) => u.fields.find((x) => x.field === f) || {};
    const g = U(17);
    ok(F(g, 'model').value === 'C-15', '32. CO2 / BLOWBACK = τρόπος λειτουργίας, όχι μοντέλο: μοντέλο «C-15»', F(g, 'model').value);
    ok(/CO2/.test(F(g, 'features').value) && /Παλινδρόμηση/.test(F(g, 'features').value), '32β. χαρακτηριστικά από τον τίτλο και τη λίστα «Χαρακτηριστικά:» της περιγραφής', F(g, 'features').value);
    const it = (F(g, 'specs').items || []).map((x) => x.label + '=' + x.value).join(' | ');
    ok(/Συνολικό μήκος=177 mm/.test(it) && /Βάρος=720 γρ/.test(it) && /131 m\/s/.test(it), '32γ. μετρήσεις γραμμένες χωρίς «:» («Βάρος 720 γρ»)', it);
    ok(/πακέτο/.test(F(g, 'pack').value) && /3 αμπούλες/.test(F(g, 'pack').value) && F(g, 'pack').status === 'confirmed', '32δ. πακέτο προσφοράς: τι περιλαμβάνει, από την περιγραφή (άλλο προϊόν από το σκέτο πιστόλι)', JSON.stringify([F(g, 'pack').value, F(g, 'pack').status]));
    const c = U(18);
    ok(F(c, 'model').value === 'FENRAX 400' && F(c, 'line').value !== 'MOD', '33. «MOD.» δεν είναι σειρά ούτε μοντέλο: μοντέλο «FENRAX 400»', JSON.stringify([F(c, 'model').value, F(c, 'line').value]));
    ok(F(c, 'brand').status === 'confirmed' && /KOMETRA/.test(F(c, 'brand').source), '33β. μάρκα «KOMETRA AIRGUNS», ο τίτλος γράφει «KOMETRA»: δεύτερη δήλωση', JSON.stringify([F(c, 'brand').status, F(c, 'brand').source]));
    const pl = U(19);
    ok(pl.level === 'good' && F(pl, 'model').plain && !pl.missing.some((m) => m.field === 'model'), '34. απλό είδος (ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ μάρκα χρώμα λίτρα): δεν «λείπει μοντέλο» — Κατανοητό', JSON.stringify([pl.level, F(pl, 'model').how]));
    const kv = U(20);
    ok(F(kv, 'model').value === '630520' && /κωδικός/.test(F(kv, 'model').source), '34β. χωρίς όνομα μοντέλου, με κωδικό στον τίτλο: ο κωδικός το ταυτίζει', JSON.stringify(F(kv, 'model')));
    const hk = U(21);
    ok(!F(hk, 'model').plain && hk.level !== 'good', '34γ. κωδικός με ελληνικά γράμματα (ΗΚ ΜΚ23): ΔΕΝ είναι «απλό είδος»', JSON.stringify([hk.level, F(hk, 'model')]));
    ok(/ΠΙΣΤΟΛΙ/.test(F(hk, 'kind').value), '35. ΜΕΤΑΧΕΙΡΙΣΜΕΝΟ ΠΙΣΤΟΛΙ: το είδος είναι ΠΙΣΤΟΛΙ (το επίθετο περιγράφει)', F(hk, 'kind').value);
    const bn = U(22);
    ok(/ΚΑΡΑΜΠΙΝΑ/.test(F(bn, 'kind').value) && F(bn, 'kind').status === 'inferred', '35β. είδος στη μέση του τίτλου μετά από επίθετο: ΚΑΡΑΜΠΙΝΑ (υπόθεση — πρέπει να πάει πρώτο)', JSON.stringify([F(bn, 'kind').value, F(bn, 'kind').status]));
    const sp = U(23);
    ok(F(sp, 'kind').value === 'SUPER POSE' && F(sp, 'kind').status === 'confirmed', '36. «SUPER POSE …» στην κατηγορία SUPER POSE, γραμμένο πρώτο από 3 μάρκες: είδος', JSON.stringify(F(sp, 'kind')));
    const km = U(26);
    ok(F(km, 'kind').value !== 'KIMBRA', '36β. «KIMBRA …» στον φάκελο KIMBRA: μάρκα, ποτέ είδος', JSON.stringify(F(km, 'kind')));
  }

  section('Κατηγορίες Α–Ε (§4)');
  {
    const a = CS.decide('sf', catalog.byId('sf').get(2), { kind: 'ΘΗΚΗ' });
    ok(a.state === 'A', '7. PENTAGON στην κατηγορία PENTAGON: Α', a.state + ' ' + a.why);
    const d = CS.decide('sf', catalog.byId('sf').get(3), { kind: 'ΘΗΚΗ' });
    ok(d.state === 'Δ' && d.items.some((x) => x.state === 'Δ'), '7β. CONDOR στην κατηγορία PENTAGON: Δ (άλλης μάρκας)', d.state + ' ' + JSON.stringify(d.items.map((x) => x.state + ':' + x.text)));
    ok(d.items.filter((x) => x.state === 'Δ').every((x) => x.why), '7γ. κάθε πρόταση με «γιατί»');
    const z = CS.decide('sf', catalog.byId('sf').get(9), { kind: 'ΖΑΚΕΤΑ' });
    ok(['Γ', 'Ε'].includes(z.state), '7δ. ΖΑΚΕΤΑ μόνο στη γονική ΕΝΔΥΣΗ: Γ ή Ε', z.state + ' ' + z.why);
    const N = CS.newCategories('sf');
    const zk = N.find((x) => x.type === 'kind' && /ΖΑΚΕΤ/.test(x.name));
    ok(zk && zk.n === 2 && !zk.certainty.provisional && zk.parent === 'ΕΝΔΥΣΗ', '8. νέα υποκατηγορία «ΕΝΔΥΣΗ › ΖΑΚΕΤ…» με 2 προϊόντα (όχι προσωρινή)', JSON.stringify(zk && { n: zk.n, path: zk.path, c: zk.certainty }));
    ok(zk && zk.why && zk.path && Array.isArray(zk.products) && zk.certainty.label, '8β. όνομα, γονική, διαδρομή, προϊόντα, γιατί, βεβαιότητα');
    const gk = N.find((x) => x.type === 'kind' && /ΓΙΛΕΚ/.test(x.name));
    ok(!gk || gk.certainty.provisional, '8γ. ένα μόνο προϊόν (ΓΙΛΕΚΟ) = προσωρινή ιδέα', JSON.stringify(gk && gk.certainty));
  }

  section('Ανακάλυψη μαρκών (§3)');
  {
    const D = B.discover();
    const sec = (id) => D.sections.find((s) => s.id === id) || { items: [] };
    const nk = sec('unknown').items.find((x) => /NORDKAP/.test(x.name));
    ok(nk && nk.status === 'candidate', '9. NORDKAP (2 μοντέλα χωρίς μάρκα): υποψήφια μάρκα', JSON.stringify(nk));
    ok(nk && nk.proof.some((t) => /υπόθεση/.test(t)), '9β. ποτέ «επιβεβαιωμένη» χωρίς εξωτερική πηγή', nk && nk.proof.join(' | '));
    const zp = sec('unknown').items.find((x) => /ZEPHYRA/.test(x.name));
    ok(zp && zp.status === 'provisional', '9γ. ZEPHYRA (1 προϊόν): προσωρινή', JSON.stringify(zp));
    ok(sec('notBrand').items.some((x) => x.name === 'CORDURA'), '10. CORDURA στο πεδίο μάρκας: «υλικό, όχι μάρκα»', JSON.stringify(sec('notBrand').items));
    ok(sec('compat').items.some((x) => x.name === 'GLOCK'), '10β. GLOCK μετά το «ΓΙΑ»: συμβατότητα, όχι μάρκα', JSON.stringify(sec('compat').items));
    ok(!sec('unknown').items.some((x) => /CORDURA|MOLLE/.test(x.name)), '10γ. υλικά ποτέ «άγνωστη μάρκα»');
    ok(D.sections.every((s) => s.items.every((x) => Array.isArray(x.proof))), '10δ. κάθε εύρημα με απόδειξη');
  }

  section('Δεύτερη ματιά AI (§5: δεν επινοεί, δεν εγκρίνει)');
  {
    const localai = require('../lib/localai');
    const real = localai.askJson;
    localai.askJson = async () => ({ model: 'test', data: { kind: 'ΣΑΚΙΔΙΟ', brand: 'CORDURA', model: 'ROCKET 9000', material: '', use: 'ΚΑΤΑΔΥΣΕΙΣ', compat: '' } });
    const p = Object.assign({}, catalog.byId('sf').get(16), { desc: '<p>Σακίδιο από CORDURA για πεζοπορία.</p>' });
    const r = await I.aiLook(p, 'sf');
    localai.askJson = real;
    ok(!r.fields.some((f) => f.field === 'brand'), '11. CORDURA από το AI ως μάρκα: απορρίπτεται', JSON.stringify(r));
    ok(!r.fields.some((f) => f.field === 'use') && r.dropped.some((x) => x.field === 'use'), '11β. «ΚΑΤΑΔΥΣΕΙΣ» δεν είναι στο κείμενο: απορρίπτεται (δεν επινοεί)', JSON.stringify(r.dropped));
    ok(!r.fields.some((f) => f.value === 'ROCKET 9000'), '11δ. ένα μοντέλο που δεν γράφει το κείμενο δεν περνά ποτέ', JSON.stringify(r.fields));
    ok(r.fields.every((f) => f.status === 'inferred'), '11γ. ό,τι περνά είναι «υπόθεση», ποτέ επιβεβαιωμένο');
  }

  section('Υγεία καταλόγου + μόνο ανάγνωση (§6–§8)');
  {
    const CH = require('../lib/cataloghealth');
    const v = CH.run();
    const m = (id) => v.metrics.find((x) => x.id === id) || {};
    ok(m('pi-brand-suspect').n >= 1, '12. «Πιθανώς λάθος μάρκα» μετρά το FALX/FALCON', JSON.stringify(m('pi-brand-suspect')));
    ok(m('pi-brand-find').n >= 1 && m('cat-new').n >= 1, '12β. ευρήματα μαρκών και νέες υποκατηγορίες στη μέτρηση', JSON.stringify([m('pi-brand-find'), m('cat-new')]));
    ok(Array.isArray(v.priority) && v.priority.length && v.priority.every((x, i) => x.rank > 0 && x.why && x.where && (i === 0 || x.rank > v.priority[i - 1].rank)), '12γ. «Τι να κάνω πρώτα» με σειρά, γιατί και πού', JSON.stringify(v.priority));
    const after = store.read('catalog-sf');
    ok(JSON.stringify(after.products.map((p) => [p.id, p.name, p.brand, p.cats])) === JSON.stringify(JSON.parse(before).products.map((p) => [p.id, p.name, p.brand, p.cats])), '13. τίποτα δεν άλλαξε στον κατάλογο (μόνο ανάγνωση)');
    const reg = store.read(B.KEY, null);
    ok(!reg || !(reg.learned || []).length, '13β. καμία απόφαση στο μητρώο μαρκών χωρίς άνθρωπο');
    const t0 = Date.now(); I.understand(catalog.byId('sf').get(1), 'sf'); B.discover(); CS.newCategories('sf');
    ok(Date.now() - t0 < 500, '14. δεύτερη φορά: από τη μνήμη (ίδια έκδοση καταλόγου)', (Date.now() - t0) + ' ms');
  }

  section('Ενέργειες: η εφαρμογή πράττει (8/12) — μέσω των εγκρίσεων, ποτέ στα sites');
  {
    const fixes = require('../lib/fixes');
    const CH = require('../lib/cataloghealth');
    const DL = require('../lib/decisionlog');
    const actsOf = (u) => u.actions.flatMap((a) => a.acts || []);
    // a contradiction of the brand: the choices are buttons, nothing chosen by the program
    const u7 = U(7);
    const a7 = u7.actions.find((a) => a.where === 'check' && a.field === 'brand');
    ok(a7 && a7.acts.some((x) => x.do === 'set' && x.field === 'brand' && /FALX/.test(x.value)) && a7.acts.some((x) => x.do === 'edit' && x.field === 'name'), '15. αντίφαση μάρκας: κουμπιά «Μάρκα = FALX…» και «Κράτα FALCON — διόρθωσε τον τίτλο»', JSON.stringify(a7 && a7.acts.map((x) => x.label)));
    ok(u7.actions.every((a) => (a.acts || []).every((x) => x.do && x.label)), '15β. κάθε κουμπί λέει τι κάνει');
    // another brand's category: «out of there», the others stay
    const u3 = U(3);
    const d3 = (u3.categories.items || []).find((x) => x.kind === 'wrong-brand' || x.kind === 'move');
    const s3 = d3 && (d3.acts || []).find((x) => x.do === 'set' && x.field === 'cats');
    ok(s3 && s3.value.add && (s3.value.remove || []).includes(11) && !(s3.value.remove || []).includes(10), '16. CONDOR στην κατηγορία PENTAGON: «Βγάλ\' το από εκεί» (κρατά τις άλλες)', JSON.stringify(d3 && d3.acts));
    // a new subcategory: «put the N in it» with the products of the same kind
    const u9 = U(9);
    const e9 = (u9.categories.items || []).find((x) => /^new-/.test(x.kind) && !x.provisional);
    const m9 = e9 && (e9.acts || []).find((x) => x.do === 'many');
    ok(m9 && m9.value.newCat && m9.value.parentId === 20 && m9.items.some((q) => q.id === 9) && m9.items.some((q) => q.id === 10) && /WooCommerce/.test(m9.note), '17. νέα υποκατηγορία: «Βάλε τα 2 στη νέα…» με προεπισκόπηση και ρητό «τη φτιάχνει μόνο η εισαγωγή»', JSON.stringify(m9));
    // the preview first: nothing written
    const dry = fixes.setManualMany(m9.items, 'cats', m9.value, 'owner', { dry: true });
    ok(dry.dry && dry.ready === 2 && dry.rows.every((r) => /^ΕΝΔΥΣΗ › ΖΑΚΕΤ/.test(r.to)) && !store.read('fixes-manual', null), '18. προεπισκόπηση: Πριν → Μετά για κάθε προϊόν, τίποτα δεν γράφεται', JSON.stringify(dry.rows));
    const nm = fixes.setManualMany(m9.items, 'cats', Object.assign({}, m9.value, { name: 'ΖΑΚΕΤΕΣ › ΧΕΙΜΩΝΙΑΤΙΚΕΣ' }), 'owner', { via: 'test' });
    const appr = fixes.compute().items.filter((c) => c.field === 'cats' && c.status === 'approved' && [9, 10].includes(c.pid));
    ok(nm.count === 2 && appr.length === 2 && appr.every((c) => c.to.newCat && c.to.path === 'ΕΝΔΥΣΗ › ΖΑΚΕΤΕΣ ΧΕΙΜΩΝΙΑΤΙΚΕΣ' && c.manual), '18β. έγκριση: 2 αλλαγές στις Διορθώσεις (δικές σου), το «›» του ονόματος δεν φτιάχνει δεύτερο επίπεδο', JSON.stringify(appr.map((c) => c.to)));
    const rows = DL.recent({ n: 10 }).filter((r) => r.field === 'cats');
    ok(rows.length === 2 && rows[0].at === rows[1].at && rows.every((r) => r.hand), '18γ. ιστορικό εγκρίσεων: μία ομάδα (ίδια στιγμή) → αναιρείται μαζί', JSON.stringify(rows.map((r) => [r.at, r.pid])));
    const again = fixes.setManualMany(m9.items, 'cats', Object.assign({}, m9.value, { name: 'ΖΑΚΕΤΕΣ › ΧΕΙΜΩΝΙΑΤΙΚΕΣ' }), 'owner');
    ok(again.count === 0 && again.rows.every((r) => /ήδη/.test(r.skip)), '18δ. δεύτερη φορά: «εγκρίθηκε ήδη», καμία διπλή γραμμή', JSON.stringify(again.rows.map((r) => r.skip)));
    // the file for the site: the new category under its parent, the parent not listed beside it
    const xf = fixes.exportFile('sf', 'owner');
    { const bad = require('./csvgolden').invariants(xf.csv); ok(bad.length === 0, 'the new-subcategory CSV keeps every rule of a WooCommerce import', bad.slice(0, 5).join(' · ')); }
    const line = xf.csv.split(/\r?\n/).find((l) => /^9,|^"9"/.test(l)) || '';
    ok(/ΕΝΔΥΣΗ > ΖΑΚΕΤΕΣ ΧΕΙΜΩΝΙΑΤΙΚΕΣ/.test(xf.csv) && !/ΕΝΔΥΣΗ, ΕΝΔΥΣΗ > |ΕΝΔΥΣΗ > ΖΑΚΕΤΕΣ ΧΕΙΜΩΝΙΑΤΙΚΕΣ, ΕΝΔΥΣΗ"/.test(xf.csv) && (xf.gate.notes || []).some((n) => /νέα κατηγορία/.test(n.why)), '19. αρχείο CSV: «ΕΝΔΥΣΗ > ΖΑΚΕΤΕΣ…» (τη φτιάχνει η εισαγωγή), σημείωση στον τελικό έλεγχο', line + ' | ' + JSON.stringify(xf.gate.notes));
    // codes, EAN, prices and titles: never for many at once
    let refused = 0;
    for (const f of ['sku', 'gtin', 'price', 'name']) { try { fixes.setManualMany([{ site: 'sf', id: 1 }], f, 'X12345', 'owner'); } catch (_) { refused++; } }
    ok(refused === 4, '20. κωδικοί / EAN / τιμές / τίτλοι: ποτέ μαζικά', refused);
    // a brand found by the discovery: «it is a brand» for its products, then it leaves the list
    const D0 = B.discoverView();
    const nk = D0.sections.find((s) => s.id === 'unknown').items.find((x) => /NORDKAP/.test(x.name));
    const mk = nk && nk.acts.find((x) => x.do === 'many');
    ok(mk && mk.field === 'brand' && mk.items.length === 2 && nk.acts.some((x) => x.do === 'brand' && x.body.verdict === 'ignore'), '21. άγνωστη μάρκα: «Είναι μάρκα» (προεπισκόπηση) και «Δεν είναι μάρκα»', JSON.stringify(nk && nk.acts.map((x) => x.label)));
    const rb = fixes.setManualMany(mk.items, 'brand', mk.value, 'owner', { via: 'Άγνωστες μάρκες' });
    const D1 = B.discoverView();
    ok(rb.count === 2 && !D1.sections.find((s) => s.id === 'unknown').items.some((x) => /NORDKAP/.test(x.name)), '21β. μετά την έγκριση: φεύγει από τη λίστα (περιμένει στις Διορθώσεις το αρχείο)', JSON.stringify(rb.rows));
    // the brand field holds a material: each product gets the brand its OWN title says — none here, so none
    const cd = D1.sections.find((s) => s.id === 'notBrand').items.find((x) => x.name === 'CORDURA');
    const mc = cd && cd.acts.find((x) => x.do === 'many');
    const rc = mc && fixes.setManualMany(mc.items, 'brand', mc.value, 'owner', { dry: true });
    ok(mc && mc.value.fromTitle && rc.ready === 0 && rc.rows.every((r) => /δεν γράφει άλλη μάρκα/.test(r.skip)), '22. CORDURA στο πεδίο: «η μάρκα του τίτλου» — ο τίτλος δεν γράφει, δεν μπαίνει τίποτα (ποτέ επινόηση)', JSON.stringify(rc && rc.rows));
    // «not a brand»: not shown again, and undoable
    const rec = B.decide({ verdict: 'ignore', names: ['ZEPHYRA'], sec: 'unknown' }, 'owner');
    const gone = !B.discoverView().sections.find((s) => s.id === 'unknown').items.some((x) => /ZEPHYRA/.test(x.name));
    B.decide({ verdict: 'undo', id: rec.id, names: ['ZEPHYRA'] }, 'owner');
    const back = B.discoverView().sections.find((s) => s.id === 'unknown').items.some((x) => /ZEPHYRA/.test(x.name));
    ok(gone && back, '23. «Δεν είναι μάρκα»: δεν ξαναεμφανίζεται· «Αναίρεση» το φέρνει πίσω', JSON.stringify({ gone, back }));
    ok(!B.resolve('ZEPHYRA') && !B.resolve('NORDKAP'), '23β. το «δεν ισχύει» και η έγκριση πεδίου ΔΕΝ γράφουν μάρκα στο μητρώο');
    // undo of one change written by a person: the value is forgotten and the finding comes back
    fixes.decide(['sf:9:brand'], 'pending', 'owner');
    const D2 = B.discoverView();
    const nk2 = D2.sections.find((s) => s.id === 'unknown').items.find((x) => /NORDKAP/.test(x.name));
    ok(nk2 && nk2.done === 1 && nk2.acts[0].items.length === 1 && nk2.acts[0].items[0].id === 9, '24. αναίρεση μίας έγκρισης: το προϊόν ξαναμπαίνει στη λίστα, το άλλο μένει εγκεκριμένο', JSON.stringify(nk2));
    // what to do first: each line with its button
    const pr = CH.priority([{ id: 'brand-wrong', n: 3 }, { id: 'pi-brand-unknown', n: 5 }, { id: 'cat-new', n: 2 }]);
    ok(pr.length === 3 && pr.every((x) => (x.acts || []).length) && pr[0].acts[0].do === 'list' && pr[0].acts.some((a) => a.do === 'go' && a.params.field === 'brand') && pr[1].acts.some((a) => a.do === 'research-metric') && pr[2].acts[0].do === 'panel', '25. «Τι να κάνω πρώτα»: κουμπί σε κάθε γραμμή — πρώτα «Δες και αποφάσισε εδώ» (9/12), μετά Διορθώσεις φιλτραρισμένες, έρευνα, πάνελ', JSON.stringify(pr.map((x) => x.acts)));
    // a new category: its parent must exist; an existing child of the same name is used, not made twice
    let bad = '';
    try { fixes.setManual('sf', 9, 'cats', { newCat: true, parentId: 999, name: 'Χ' }, 'owner'); } catch (e) { bad = e.message; }
    const ex = fixes.setManualMany([{ site: 'sf', id: 15 }], 'cats', { newCat: true, parentId: 20, name: 'μπλουζες' }, 'owner', { dry: true });
    ok(/γονική/.test(bad) && ex.rows[0].to === 'ΕΝΔΥΣΗ › ΜΠΛΟΥΖΕΣ' && /ήδη/.test(ex.rows[0].skip || ''), '26. νέα κατηγορία: χωρίς γονική = λάθος· ίδιο όνομα με υπάρχουσα = η υπάρχουσα (όχι δεύτερη)', bad + ' | ' + JSON.stringify(ex.rows));
    // (8/12) the internet research marks the proposals «build again» (every 10 minutes): a person's click shows AT ONCE
    const p7 = catalog.byId('sf').get(7);
    const set7 = U(7).actions.find((a) => a.where === 'check' && a.field === 'brand').acts.find((x) => x.do === 'set' && x.field === 'brand');
    fixes.setLazy(true, () => {});
    fixes.invalidateSoon(60000);
    const wasDirty = fixes.isDirty();
    fixes.setManual('sf', 7, 'brand', set7.value, 'owner');
    const now7 = fixes.compute().items.find((c) => c.id === 'sf:7:brand');
    ok(wasDirty && now7 && now7.status === 'approved' && now7.to === set7.value, '28. έγκριση με κουμπί ενώ η έρευνα έχει ζητήσει νέο υπολογισμό: φαίνεται αμέσως στις Διορθώσεις', JSON.stringify(now7 && [now7.status, now7.to]));
    // the understanding says it is approved: «Αναίρεση», «Άλλαξέ το» — no button that would write over it
    const l7 = I.linkFixes(U(7), 'sf', p7);
    const b7 = l7.actions.find((a) => a.where === 'check' && a.field === 'brand');
    ok(b7 && b7.decided && b7.decided.status === 'approved' && b7.decided.to === set7.value && b7.acts[0].do === 'undo' && b7.acts.some((x) => x.do === 'edit' && x.value === set7.value) && !b7.acts.some((x) => x.do === 'set'), '29. η καρτέλα λέει «Εγκρίθηκε — περιμένει το αρχείο» με «Αναίρεση» / «Άλλαξέ το»', JSON.stringify(b7 && b7.acts));
    fixes.decide(b7.acts[0].ids, 'pending', 'owner');
    const b7b = I.linkFixes(U(7), 'sf', p7).actions.find((a) => a.where === 'check' && a.field === 'brand');
    ok(!b7b.decided && b7b.acts.some((x) => x.do === 'set' && x.value === set7.value) && !(store.read('fixes-manual', {})['sf:7'] || {}).brand, '30. «Αναίρεση»: η δική σου τιμή σβήνεται, οι επιλογές ξαναεμφανίζονται', JSON.stringify(b7b.acts.map((x) => x.label)));
    // a click while the whole list is being built again (in slices): done again on the new list, not lost
    const rb0 = fixes.rebuild();
    fixes.setManual('sf', 8, 'brand', 'FALCON OPTICS', 'owner');
    await rb0;
    const c8 = fixes.compute().items.find((c) => c.id === 'sf:8:brand');
    ok(c8 && c8.status === 'approved' && c8.to === 'FALCON OPTICS', '30β. έγκριση την ώρα που ξαναϋπολογίζεται όλη η λίστα: δεν χάνεται', JSON.stringify(c8 && [c8.status, c8.to]));
    fixes.decide(['sf:8:brand'], 'pending', 'owner');
    fixes.setLazy(false); fixes.invalidate();
    const after = store.read('catalog-sf');
    ok(JSON.stringify(after.products.map((p) => [p.id, p.name, p.brand, p.cats])) === JSON.stringify(JSON.parse(before).products.map((p) => [p.id, p.name, p.brand, p.cats])), '31. ο κατάλογος (= τα sites) δεν άλλαξε: όλα περιμένουν το αρχείο που ανεβάζεις εσύ');
  }

  section('(14/12 #2) «Τι κατάλαβα»: τίτλος + περιγραφή μας + ανταγωνιστές με τον ίδιο κωδικό, μαζί');
  {
    const p = P(900, 'CZ 75 SP-01 SHADOW BLACK', 'CZ', [], { desc: '<p>Αεροβόλο πιστόλι CO2 διαμετρήματος 4,5 mm με μεταλλικό κλείστρο.</p>' });
    const others = [{ label: 'shop-a.gr', key: 'shop-a.gr', name: 'CZ 75 SP-01 Shadow Blowback Air Pistol 4.5mm', desc: '', cat: 'Αεροβόλα πιστόλια' }];
    const n = I.natureOf(p, 'sf', { others });
    ok(n.kind === 'ΠΙΣΤΟΛΙ' && n.natureId === 'air' && n.indep >= 2 && !n.conflict, '36. CZ 75 SP-01 SHADOW BLACK: ο τίτλος δεν λέει τι είναι — περιγραφή + ανταγωνιστής → ΠΙΣΤΟΛΙ ΑΕΡΟΒΟΛΟ, από 2 ανεξάρτητες πηγές', JSON.stringify(n));
    const u = I.understand(p, 'sf', { others, cats: false });
    ok(/^Τι κατάλαβα: .*ΠΙΣΤΟΛΙ.*ΑΕΡΟΒΟΛΟ.* · από: .*περιγραφή μας.*shop-a\.gr/.test(u.understood.text), '37. μία γραμμή «Τι κατάλαβα: … · από: …»', u.understood.text);
    const c = I.natureOf(p, 'sf', { others: others.concat([{ label: 'shop-b.gr', key: 'shop-b.gr', name: 'CZ 75 SP-01 Shadow 9x19 πυροβόλο', desc: '', cat: '' }, { label: 'shop-c.gr', key: 'shop-c.gr', name: 'CZ 75 SP-01 9x19 Parabellum', desc: '', cat: '' }]) });
    ok(!!c.conflict, '38. πηγές που διαφωνούν (αεροβόλο ή πυροβόλο) = αντίφαση, δεν διαλέγει μόνο του', JSON.stringify(c));
  }

  section('(14/12 #13α) δεύτερη ματιά AI σε αμετάβλητο προϊόν: καμία νέα ερώτηση');
  {
    const localai = require('../lib/localai');
    const real = localai.askJson;
    let asked = 0;
    localai.askJson = async () => { asked++; return { model: 'test', data: { kind: 'ΘΗΚΗ', brand: '', model: '', material: '', use: '', compat: '' } }; };
    const p = Object.assign({}, catalog.byId('sf').get(1));
    await I.aiLook(p, 'sf'); await I.aiLook(p, 'sf');
    const kept = Object.keys((store.read('ai-look', {}).items) || {}).filter((k) => k.startsWith('sf:1:'));
    localai.askJson = real;
    ok(asked === 1 && kept.length === 1, '39. ίδιο κείμενο = μία ερώτηση, κρατιέται στον δίσκο (και μετά από επανεκκίνηση)', JSON.stringify({ asked, kept }));
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('  FAIL εξαίρεση: ' + (e.stack || e)); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
