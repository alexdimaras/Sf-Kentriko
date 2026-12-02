'use strict';
// SF Κέντρο — Product Intelligence (2/12): η ταυτότητα προϊόντος, η εξήγηση κάθε αντιστοίχισης και το προφίλ site.
// Οι 17 υποχρεωτικές περιπτώσεις του χρήστη + πραγματικές περιπτώσεις από τους καταλόγους μας (με το id τους).
// ΣΥΝΘΕΤΙΚΑ = φτιαγμένα για το τεστ (σημειώνονται «[συνθ.]»)· ΠΡΑΓΜΑΤΙΚΑ = τίτλοι/πεδία όπως είναι στο site («[πραγμ.]»).
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-identity-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
const I = require('../lib/identity');
const M = require('../lib/market');
const ex = (ours, theirs) => I.explainMatch(ours, theirs);
const dimOf = (r, id) => r.dims.find((d) => d.id === id) || {};
const show = (r) => `${r.verdict}/${r.match} · ${r.reasons.join(' | ')}`;

section('Οι 17 υποχρεωτικές περιπτώσεις');
{ // 1. CONDOR ⇄ PENTAGON: ποτέ exact
  const r = ex({ name: 'ΠΑΝΤΕΛΟΝΙ CONDOR TACTICAL PANTS BLACK', brand: 'CONDOR', sku: '' }, { name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON TACTICAL PANTS BLACK', brand: 'PENTAGON' });
  ok(r.match !== 'exact' && r.verdict === 'none', '1. CONDOR ⇄ PENTAGON με ίδιες λέξεις: ποτέ ίδιο [συνθ.]', show(r));
  ok(dimOf(r, 'brand').state === 'differ', '1β. η μάρκα φαίνεται ως διαφορά', dimOf(r, 'brand').text);
}
{ // 2. ίδια κατηγορία, άλλη μάρκα
  const r = ex({ name: 'ΓΑΝΤΙΑ TACTICAL MECHANIX M-PACT BLACK', brand: 'MECHANIX' }, { name: 'ΓΑΝΤΙΑ TACTICAL M-PACT BLACK', brand: 'MIL-TEC' });
  ok(r.match !== 'exact', '2. ίδια κατηγορία, άλλη μάρκα → όχι ίδιο [συνθ.]', show(r));
}
{ // 3. ίδιο EAN, άλλες μάρκες → αντίφαση, όχι exact
  const r = ex({ name: 'ΜΑΧΑΙΡΙ ALBAINOX 32186 ΜΑΥΡΟ', brand: 'ALBAINOX', sku: '32186', ean: '8412453321861' }, { name: 'ΜΑΧΑΙΡΙ 32186 ΜΑΥΡΟ', brand: 'SWISS EYE', sku: '32186', ean: '8412453321861' });
  ok(r.match !== 'exact' && r.verdict === 'conflicting', '3. ίδιο EAN, άλλες μάρκες → «Αντιφατικά», όχι ίδιο [συνθ., από το πραγματικό ALBAINOX/SWISS EYE]', show(r));
  ok(r.conflicts.length > 0, '3β. η αντίφαση γράφεται', r.conflicts.join('|'));
}
{ // 4. μάρκα στον τίτλο ≠ μάρκα στο πεδίο → αντίφαση (ταυτότητα)
  const id = I.identityOf({ id: 1, name: 'ΚΙΑΛΙΑ FALX OPTICS 10X42 ΜΑΥΡΑ', brand: 'FALCON', sku: 'FX1042' }, 'sf');
  ok(id.brand.status === 'conflict', '4. τίτλος FALX ⇄ πεδίο FALCON → αντίφαση μάρκας [πραγμ. μοτίβο του sf]', id.brand.status + ' · ' + id.brand.how.join(' '));
  const r = ex({ name: 'ΚΙΑΛΙΑ FALX OPTICS 10X42 ΜΑΥΡΑ', brand: 'FALCON' }, { name: 'ΚΙΑΛΙΑ FALX OPTICS 10X42 ΜΑΥΡΑ', brand: 'FALX OPTICS' });
  ok(r.match !== 'exact', '4β. η αντιστοίχιση με το «σωστό» πεδίο τους δεν γίνεται «ίδιο» μόνο από τον τίτλο', show(r));
}
{ // 5. άγνωστη μάρκα → όχι υψηλή βεβαιότητα
  const id = I.identityOf({ id: 2, name: 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ 30L ΧΑΚΙ', brand: '', sku: '' }, 'sf');
  ok(id.brand.status === 'unknown' && id.unknown.includes('μάρκα'), '5. χωρίς μάρκα → «Άγνωστο», τίποτα από φαντασία [συνθ.]', id.brand.status + ' · ' + id.unknown.join(','));
  const r = ex({ name: 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ 30L ΧΑΚΙ', brand: '' }, { name: 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ 30L ΧΑΚΙ', brand: '' });
  ok(r.match !== 'exact', '5β. δύο γενικά προϊόντα χωρίς μάρκα δεν είναι «ίδιο»', show(r));
}
{ // 6. CONDOR OUTDOOR = CONDOR
  const r = ex({ name: 'ΓΙΛΕΚΟ CONDOR MOPC PLATE CARRIER BLACK', brand: 'CONDOR' }, { name: 'ΓΙΛΕΚΟ CONDOR MOPC PLATE CARRIER BLACK', brand: 'CONDOR OUTDOOR' });
  ok(r.match === 'exact', '6. CONDOR = CONDOR OUTDOOR (μητρώο) → ίδιο [συνθ.]', show(r));
  ok(dimOf(r, 'brand').state === 'agree', '6β. η μάρκα «συμφωνεί»', dimOf(r, 'brand').text);
}
{ // 7. MIL-TEC = MILTEC
  const r = ex({ name: 'ΜΠΟΥΦΑΝ MIL-TEC SOFTSHELL SCU 14 ΜΑΥΡΟ', brand: 'MIL-TEC' }, { name: 'ΜΠΟΥΦΑΝ MILTEC SOFTSHELL SCU 14 ΜΑΥΡΟ', brand: 'MILTEC' });
  ok(r.match === 'exact' && dimOf(r, 'brand').state === 'agree', '7. MIL-TEC = MILTEC [συνθ.]', show(r));
}
{ // 8. παρόμοιο όνομα μάρκας ≠ ίδια μάρκα
  const r = ex({ name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 ΜΑΥΡΑ', brand: 'MAGNUM' }, { name: 'ΜΠΟΤΑΚΙΑ COBRA 8.0 ΜΑΥΡΑ', brand: 'MAGNUS' });
  ok(r.match !== 'exact' && dimOf(r, 'brand').state === 'differ', '8. MAGNUM ⇄ MAGNUS: ποτέ ένωση από ομοιότητα [συνθ.]', show(r));
}
{ // 9. άλλο χρώμα → οικογένεια, όχι ίδιο
  const r = ex({ name: 'ΠΑΝΤΕΛΟΝΙ HELIKON-TEX UTP ΜΑΥΡΟ', brand: 'HELIKON-TEX' }, { name: 'ΠΑΝΤΕΛΟΝΙ HELIKON-TEX UTP ΧΑΚΙ', brand: 'HELIKON-TEX' });
  ok(r.match !== 'exact' && dimOf(r, 'colour').state === 'differ', '9. άλλο χρώμα → όχι ίδιο (οικογένεια) [συνθ.]', show(r));
}
{ // 10. άλλο μέγεθος στον τίτλο → όχι ίδιο
  const r = ex({ name: 'ΜΠΛΟΥΖΑ UNDER ARMOUR HEATGEAR ΜΑΥΡΗ XL', brand: 'UNDER ARMOUR' }, { name: 'ΜΠΛΟΥΖΑ UNDER ARMOUR HEATGEAR ΜΑΥΡΗ S', brand: 'UNDER ARMOUR' });
  ok(r.match !== 'exact' && dimOf(r, 'size').state === 'differ', '10. άλλο μέγεθος → όχι ίδιο [συνθ.]', show(r));
}
{ // 11. ίδιο είδος, άλλο μοντέλο
  const r = ex({ name: 'ΦΑΚΟΣ NITECORE P20 V2', brand: 'NITECORE' }, { name: 'ΦΑΚΟΣ NITECORE P10 V2', brand: 'NITECORE' });
  ok(r.match !== 'exact', '11. ίδιο είδος, άλλο μοντέλο (P20 ⇄ P10) → όχι ίδιο [συνθ.]', show(r));
}
{ // 12. άλλο είδος
  const r = ex({ name: 'ΠΑΝΤΕΛΟΝΙ 5.11 TACLITE PRO ΜΑΥΡΟ', brand: '5.11' }, { name: 'ΠΟΥΚΑΜΙΣΟ 5.11 TACLITE PRO ΜΑΥΡΟ', brand: '5.11' });
  ok(r.match !== 'exact', '12. άλλο είδος (παντελόνι ⇄ πουκάμισο) → όχι ίδιο [συνθ.]', show(r));
}
{ // 13. το ίδιο προϊόν → ίδιο
  const r = ex({ name: 'ΦΑΚΟΣ NITECORE P20 V2 1100 LUMENS', brand: 'NITECORE', sku: 'P20V2' }, { name: 'ΦΑΚΟΣ NITECORE P20 V2 1100 LUMENS', brand: 'NITECORE', sku: 'P20V2' });
  ok(r.match === 'exact' && r.verdict === 'exact', '13. το ίδιο προϊόν → ίδιο [συνθ.]', show(r));
}
{ // 14. λάθος EAN δεν «νικά»
  const id = I.identityOf({ id: 3, name: 'ΦΑΚΟΣ NITECORE P20 V2', brand: 'NITECORE', sku: 'P20V2', ean: '1234567890123' }, 'sf');
  const e = id.facts.find((f) => f.field === 'ean');
  ok(e && e.status !== 'confirmed' && id.conflicts.some((c) => c.field === 'ean'), '14. άκυρο EAN → δεν μετράει, γράφεται ως πρόβλημα [συνθ.]', e && e.status);
  const r = ex({ name: 'ΦΑΚΟΣ NITECORE P20 V2', brand: 'NITECORE', ean: '1234567890123' }, { name: 'ΦΑΚΟΣ NITECORE P10 V2', brand: 'NITECORE', ean: '1234567890123' });
  ok(r.match !== 'exact', '14β. άκυρο κοινό EAN δεν κάνει δύο μοντέλα ίδια', show(r));
}
{ // 15. γενικές λέξεις μόνο → όχι ίδιο
  const r = ex({ name: 'ΜΠΛΟΥΖΑ TACTICAL ΜΑΥΡΗ', brand: '' }, { name: 'ΜΠΛΟΥΖΑ TACTICAL ΜΑΥΡΗ', brand: 'FOSTEX' });
  ok(r.match !== 'exact', '15. μόνο γενικές λέξεις (TACTICAL, ΜΑΥΡΗ) → όχι ίδιο [συνθ.]', show(r));
}
{ // 16. SKU καταστήματος ⇄ MPN κατασκευαστή
  const id = I.identityOf({ id: 4, name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'SF-22891', attrs: [{ name: 'MPN', terms: ['M800297'] }] }, 'sf');
  const sku = id.facts.find((f) => f.field === 'sku'), mpn = id.facts.find((f) => f.field === 'mpn');
  ok(sku && mpn && sku.value !== mpn.value && /MPN|κατασκευαστ/i.test(mpn.label + mpn.how), '16. SKU καταστήματος και MPN κατασκευαστή χωριστά [συνθ.]', JSON.stringify([sku, mpn]));
}
{ // 17. κωδικοί με επίθεμα παραλλαγής
  const r = ex({ name: 'ΜΠΛΟΥΖΑ HELIKON-TEX RANGE ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'BL-BRG-PO-01' }, { name: 'ΜΠΛΟΥΖΑ HELIKON-TEX RANGE ΧΑΚΙ', brand: 'HELIKON-TEX', sku: 'BL-BRG-PO-02' });
  ok(r.match !== 'exact', '17. ίδιος βασικός κωδικός, άλλο επίθεμα παραλλαγής → όχι ίδιο [συνθ.]', show(r));
}

section('Πραγματικές περιπτώσεις (από τους καταλόγους μας)');
{ // PORTWEST F205 με άλλο κέντημα: sf 183510 ⇄ st 186710 (st: μάρκα SPECIALFORCES = όνομα καταστήματος)
  const r = ex({ name: 'ΖΑΚΕΤΑ FLEECE PORTWEST F205 ΛΙΜΕΝΙΚΟ ΣΩΜΑ ΜΕ ΚΕΝΤΗΜΑ', brand: 'PORTWEST' }, { name: 'ΖΑΚΕΤΑ FLEECE PORTWEST F205 ΣΩΦΡΟΝΙΣΤΙΚΗΣ ΥΠΗΡΕΣΙΑΣ ΜΕ ΚΕΝΤΗΜΑ', brand: 'SPECIALFORCES' });
  ok(r.match !== 'exact', 'PORTWEST F205 ΛΙΜΕΝΙΚΟ ⇄ ΣΩΦΡΟΝΙΣΤΙΚΗΣ (sf 183510 ⇄ st 186710): άλλο κέντημα → όχι ίδιο [πραγμ.]', show(r));
  const r2 = ex({ name: 'ΖΑΚΕΤΑ FLEECE PORTWEST F205 ΕΛΛΗΝΙΚΗ ΑΣΤΥΝΟΜΙΑ ΜΕ ΚΕΝΤΗΜΑ', brand: 'PORTWEST', sku: 'fl-as' }, { name: 'ΖΑΚΕΤΑ FLEECE PORTWEST F205 ΕΛΛΗΝΙΚΗ ΑΣΤΥΝΟΜΙΑ ΜΕ ΚΕΝΤΗΜΑ', brand: 'PORTWEST' });
  ok(r2.match === 'exact', 'PORTWEST F205 με το ίδιο κέντημα → ίδιο (ο κανόνας δεν «κόβει» τα σωστά) [πραγμ. sf 183213]', show(r2));
}
{ // SORDIN ⇄ MSA (κατασκευαστής / μάρκα): μόνο με τον κανόνα του μητρώου, ποτέ από ομοιότητα
  const r = ex({ name: 'ΩΤΟΑΣΠΙΔΕΣ MSA SORDIN SUPREME PRO', brand: 'MSA' }, { name: 'ΩΤΟΑΣΠΙΔΕΣ MSA SORDIN SUPREME PRO', brand: 'SORDIN' });
  ok(r.verdict !== 'none' || dimOf(r, 'brand').state === 'differ', 'MSA ⇄ SORDIN: είτε γνωστή σχέση στο μητρώο, είτε φαίνεται ως διαφορά (ποτέ σιωπηλό) [πραγμ.]', show(r));
}

section('Εξήγηση: κάθε διάσταση, κάθε λόγος');
{
  const r = ex({ name: 'ΦΑΚΟΣ NITECORE P20 V2', brand: 'NITECORE', sku: 'P20V2' }, { name: 'ΦΑΚΟΣ NITECORE P20 V2', brand: 'NITECORE', sku: 'P20V2' });
  const ids = r.dims.map((d) => d.id);
  ok(['brand', 'model', 'code', 'ean', 'type', 'colour', 'size', 'qty', 'photo'].every((x) => ids.includes(x)), 'όλες οι διαστάσεις υπάρχουν', ids.join(','));
  ok(r.dims.every((d) => d.text && ['agree', 'differ', 'partial', 'unknown'].includes(d.state)), 'κάθε διάσταση έχει κατάσταση και κείμενο');
  ok(r.verdictLabel && typeof r.matchVersion === 'number', 'ετικέτα απόφασης και έκδοση κανόνων');
  const n = ex({ name: 'ΠΑΝΤΕΛΟΝΙ CONDOR TACTICAL PANTS BLACK', brand: 'CONDOR' }, { name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON TACTICAL PANTS BLACK', brand: 'PENTAGON' });
  ok(n.reasons.length && /μάρκα/i.test(n.reasons.join(' ')), 'η απόρριψη λέει τον λόγο (άλλη μάρκα)', n.reasons.join('|'));
}

section('Ταυτότητα προϊόντος: πραγματικό / υπόθεση / άγνωστο');
{
  const id = I.identityOf({ id: 5, name: 'ΜΠΟΥΦΑΝ HELIKON-TEX GUNFIGHTER SHARK SKIN ΜΑΥΡΟ', brand: 'HELIKON-TEX', sku: 'BL-GUN-FM-01', type: 'variable', attrs: [{ name: 'Μέγεθος', variation: true, terms: ['S', 'M', 'L'] }] }, 'sf');
  const f = (k) => id.facts.find((x) => x.field === k) || {};
  ok(f('brand').value === 'HELIKON-TEX' && ['confirmed', 'stated'].includes(f('brand').status), 'μάρκα από το πεδίο (και τον τίτλο)', JSON.stringify(f('brand')));
  ok(/GUNFIGHTER/.test(f('model').value) && f('model').status === 'inferred', 'μοντέλο από τον τίτλο = «Υπόθεση», όχι γεγονός', JSON.stringify(f('model')));
  ok(/ΜΑΥΡΟ|BLACK/.test(f('colour').value), 'χρώμα από τον τίτλο', JSON.stringify(f('colour')));
  ok(f('size').value && /S|M|L/.test(f('size').value), 'μέγεθος από τις παραλλαγές', JSON.stringify(f('size')));
  ok(id.explain.length >= 2, 'εξήγηση σε απλές προτάσεις', id.explain.join(' | '));
  ok(id.facts.every((x) => I.STATUS[x.status]), 'κάθε πληροφορία έχει κατάσταση');
}
{
  const id = I.identityOf({ id: 6, name: 'ΘΗΚΗ ΓΙΑ GLOCK 17 ΑΠΟ KYDEX ΜΑΥΡΗ', brand: '', sku: '' }, 'sf');
  const comp = id.facts.find((x) => x.field === 'compat');
  ok(comp && /GLOCK/.test(comp.value), 'συμβατότητα («ΓΙΑ GLOCK 17») χωριστά', JSON.stringify(comp));
  ok(id.brand.status !== 'confirmed' && id.brand.value !== 'GLOCK', 'το GLOCK μετά το «ΓΙΑ» δεν γίνεται μάρκα του προϊόντος', JSON.stringify(id.brand));
}

section('Προφίλ site (Κατανόηση Καταστημάτων)');
(async () => {
  const store = require('../lib/store');
  const SP = require('../lib/siteprofile');
  store.write('catalog-sf', { site: 'sf', syncedAt: '2026-12-01T10:00:00Z', categories: [{ id: 10, name: 'Ρουχισμός', parent: 0 }, { id: 11, name: 'Παντελόνια', parent: 10 }, { id: 12, name: 'Άδεια', parent: 0 }],
    products: [
      { id: 101, name: 'ΠΑΝΤΕΛΟΝΙ HELIKON-TEX UTP ΜΑΥΡΟ', brand: 'HELIKON-TEX', sku: 'SP-UTL-PR-01', type: 'simple', cats: [11], images: ['a.jpg'] },
      { id: 102, name: 'ΠΑΝΤΕΛΟΝΙ HELIKON-TEX UTP ΧΑΚΙ', brand: 'HELIKON-TEX', sku: 'SP-UTL-PR-02', type: 'simple', cats: [11], images: ['b.webp'] },
      { id: 103, name: 'ΚΙΑΛΙΑ FALX OPTICS 10X42', brand: 'FALCON', sku: 'FX1042', type: 'simple', cats: [10], images: [] },
      { id: 104, name: 'ΣΑΚΙΔΙΟ 30L ΧΑΚΙ', brand: '', sku: '', type: 'simple', cats: [], images: [] },
    ] });
  const job = { progress() {}, cancel: false };
  const a = await SP.analyze('sf', job);
  ok(a && a.totals && a.totals.products === 4, 'ανάλυση: 4 προϊόντα', JSON.stringify(a && a.totals));
  const v = SP.view('sf');
  ok(v.totals.brandConflict >= 1 && v.issues.some((x) => x.id === 103), 'βρίσκει την αντίφαση FALCON ⇄ FALX', JSON.stringify(v.issues));
  ok(v.totals.noCategory === 1 && v.totals.brandUnknown >= 1, 'μετρά χωρίς κατηγορία / άγνωστη μάρκα', JSON.stringify(v.totals));
  ok(v.learned.length > 0 && v.learned.every((x) => x.text), 'κανόνες του site σε απλά λόγια');
  const tree = SP.tree('sf');
  const r = tree.find((c) => c.id === 10);
  ok(r && r.total === 3 && tree.find((c) => c.id === 12).total === 0, 'δέντρο: σύνολο με υποκατηγορίες, κενή κατηγορία = 0', JSON.stringify(tree));
  const c = SP.category('sf', 11);
  ok(c && c.path === 'Ρουχισμός › Παντελόνια' && c.products.length === 2, 'λεπτομέρειες κατηγορίας με διαδρομή και προϊόντα', c && c.path);
  const b = SP.brands('sf', 'HELIK');
  ok(b.length === 1 && b[0].n === 2, 'αναζήτηση μάρκας', JSON.stringify(b.map((x) => [x.canon, x.n])));
  // a second analysis → the history keeps what changed (no product changed: an empty diff)
  await SP.analyze('sf', job);
  const v2 = SP.view('sf');
  ok(v2.history.length === 2 && v2.history[0].diff && v2.history[0].diff.products === 0, 'ιστορικό: δεύτερη ανάλυση με τη διαφορά', JSON.stringify(v2.history[0]));
  ok(!v2.stale, 'όχι «παλιά» όταν ο κατάλογος δεν άλλαξε');
  // read-only: the catalog itself never changed
  ok(store.read('catalog-sf').products.length === 4 && store.read('catalog-sf').products[2].brand === 'FALCON', 'μόνο ανάγνωση: ο κατάλογος δεν άλλαξε');
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('  FAIL εξαίρεση: ' + (e.stack || e)); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
