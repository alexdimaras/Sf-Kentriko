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
  ],
};
const before = JSON.stringify(SF);
store.write('catalog-sf', SF);
store.write('catalog-st', { site: 'st', syncedAt: null, categories: [], products: [] });
// (the kind words the sync learns from the titles — lib/catalog learnedTypes)
store.write('types', { map: {}, list: [], nouns: ['ΘΗΚΗ', 'ΖΑΚΕΤΑ', 'ΜΠΛΟΥΖΑ', 'ΠΑΝΤΕΛΟΝΙ', 'ΚΙΑΛΙΑ', 'ΓΙΛΕΚΟ', 'ΣΑΚΙΔΙΟ'] });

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

  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('  FAIL εξαίρεση: ' + (e.stack || e)); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
