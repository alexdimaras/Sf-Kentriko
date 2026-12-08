'use strict';
// SF Κέντρο — Product Intelligence (2/12): η ταυτότητα προϊόντος, η εξήγηση κάθε αντιστοίχισης και το προφίλ site.
// Οι 17 υποχρεωτικές περιπτώσεις του χρήστη · κωδικοί/μοντέλο/παραλλαγή/θήκη (7/12, ενότητες «Κωδικοί Α–Ζ») + πραγματικές περιπτώσεις από τους καταλόγους μας (με το id τους).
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

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Κωδικοί και ταυτότητα: «αναγνώρισα το μοντέλο, αλλά δεν έχω επιβεβαιώσει την παραλλαγή» (σχέδιο 7/12, ΠΡΙΝ την υλοποίηση)
// Γενικά για κάθε μάρκα και μορφή κωδικού· το MISERICORDIA είναι μία από τις περιπτώσεις, όχι ειδική εξαίρεση.
//   ok()   = ΦΥΛΑΚΑΣ: σωστό σήμερα, πρέπει να μείνει σωστό (μετρά στο αποτέλεσμα του τεστ)
//   want() = ΣΤΟΧΟΣ (ζητούμενη συμπεριφορά) / ΣΥΜΒΟΛΑΙΟ (νέα πεδία της απάντησης): ΑΝΑΜΟΝΗ μέχρι την υλοποίηση,
//            δεν «κοκκινίζουν» το npm test· όταν υλοποιηθούν γίνονται ok() ένας-ένας.
// Νέα πεδία που ζητά το ΣΥΜΒΟΛΑΙΟ στην απάντηση του market.score() (πρόταση):
//   model    same | different | unknown            ίδιο μοντέλο;
//   variant  same | different | unknown            ίδια παραλλαγή (χρώμα / φινίρισμα / έκδοση);
//   package  same | standard | extra | different | unknown   standard = κανονικό περιεχόμενο (π.χ. η νάιλον θήκη)
//   conflict '' | 'code'                           κωδικοί που δεν συμφωνούν και δεν εξηγούνται (τότε ΠΟΤΕ exact)
//   codeProof { code, kind: 'maker-model' | 'source', from, where }   ποιος κωδικός, τι είδους, από πού
// Νέα προαιρετικά πεδία υποψηφίου: desc, specs, variants [{name, sku}], codeFrom ('maker' | 'shop:<host>').
// Κανόνες του χρήστη (7/12): κωδικοί καταστημάτων = κωδικοί ΠΗΓΗΣ με προέλευση, όχι κατασκευαστή · ο κωδικός
// μοντέλου του κατασκευαστή (04.1000.0479) χωριστά · άγνωστη σύνταξη κωδικού → αμφιβολία, όχι ταύτιση · ποτέ
// συνολικό exact με ανεπίλυτη σύγκρουση κωδικού · η κανονική νάιλον θήκη περιλαμβάνεται, η Kydex πωλείται χωριστά.
// Πηγές MISERICORDIA (από τον χρήστη, 7/12 — δεν ελέγχθηκαν από εδώ): επίσημη Extrema Ratio 04.1000.0479, BLACK/DESERT,
// νάιλον θήκη μέσα, Kydex χωριστά · καταστήματα: BLACK 0479/BLK/CIV, DESERT 0479/SW/D.
// Τα δικά μας [πραγμ. sf/st]: BLACK SKU C218047901, τίτλος με 0479/SW/Civ · DESERT SKU C218047902, τίτλος με 0479/SW/D.
const pend = { 'ΣΤΟΧΟΣ': [0, 0], 'ΣΥΜΒΟΛΑΙΟ': [0, 0] };
function want(kind, cond, name, detail) {
  pend[kind][cond ? 0 : 1]++;
  console.log((cond ? '  ΕΤΟΙΜΟ   ' : '  ΑΝΑΜΟΝΗ ') + `[${kind}] ` + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const sc = (ours, theirs) => M.score(ours, theirs) || {};
const showS = (r) => `match=${r.match}${r.how ? '/' + r.how : ''}${r.model ? ' model=' + r.model : ''}${r.variant ? ' variant=' + r.variant : ''}${r.package ? ' package=' + r.package : ''}${r.conflict ? ' conflict=' + r.conflict : ''}${r.why ? ' · ' + r.why : ''}`;
const checks = require('../lib/checks');
const ER = 'EXTREMA RATIO';
// (8/12, διόρθωση του χρήστη: ΚΑΝΕΝΑ test με SKU 0479/SW/Civ — ο κωδικός πηγής υπάρχει ΜΟΝΟ στον τίτλο μας)
const BLK_SKU = 'C218047901', DST_SKU = 'C218047902';
const OURS_NOW = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK 0479/SW/Civ ΜΕ ΘΗΚΗ', brand: ER, sku: BLK_SKU }; // [πραγμ. sf/st 255180]
const OURS_DST = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA DESERT 0479/SW/D ΜΕ ΘΗΚΗ', brand: ER, sku: DST_SKU }; // [πραγμ. sf/st 255143]
const OURS_CODE = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK 0479/SW/Civ', brand: ER, sku: BLK_SKU }; // ο κωδικός πηγής στον τίτλο, χωρίς «ΜΕ ΘΗΚΗ»
const OURS_CLEAN = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK', brand: ER, sku: BLK_SKU }; // καθαρός τίτλος [πρόταση]
const OURS_CLEAN_SHEATH = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK ΜΕ ΘΗΚΗ', brand: ER, sku: BLK_SKU };
const OURS_FIXED = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK', brand: ER, sku: BLK_SKU, mpn: '04.1000.0479' }; // + MPN κατασκευαστή [υποθ. πεδίο]
const INCLUDED = 'The Misericordia is supplied with a nylon sheath (included). The Kydex sheath is sold separately.';
const P_BLACK_SRC = { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', sku: '0479/BLK/CIV', codeFrom: 'shop:knives-a.example' };
const P_DESERT_SRC = { name: 'Extrema Ratio Misericordia Desert', brand: 'Extrema Ratio', sku: '0479/SW/D', codeFrom: 'shop:knives-b.example' };
const P_MAKER = { name: 'MISERICORDIA', brand: 'Extrema Ratio', mpn: '04.1000.0479', codeFrom: 'maker', desc: INCLUDED, variants: [{ name: 'BLACK', sku: '' }, { name: 'DESERT', sku: '' }] };
const P_MAKER_BLACK = { name: 'MISERICORDIA BLACK', brand: 'Extrema Ratio', mpn: '04.1000.0479', codeFrom: 'maker', desc: INCLUDED };
const P_BLACK_NOCODE = { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio' };
const P_SAME_SKU = { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', sku: '0479/SW/CIV', codeFrom: 'shop:knives-c.example' };

section('Κωδικοί Α. Ο κωδικός μέσα στον τίτλο δεν είναι λέξη μοντέλου (κάθε μάρκα)');
{
  const r = sc(OURS_NOW, P_BLACK_NOCODE);
  ok(r.match !== 'none', 'Α1. «…BLACK 0479/SW/Civ ΜΕ ΘΗΚΗ» ⇄ «Misericordia Black» χωρίς κωδικό: όχι «κανένα ταίριασμα» μόνο επειδή λείπει ο κωδικός μας', showS(r));
  ok(r.model === 'same' && ['same', 'unknown'].includes(r.variant), 'Α2. … μοντέλο ίδιο, παραλλαγή ίδια ή άγνωστη — ποτέ «άλλη» χωρίς λόγο', showS(r));
  ok(!M.features(OURS_NOW).keys.includes('0479SWCIV'), 'Α3. το 0479/SW/Civ δεν είναι λέξη μοντέλου', JSON.stringify(M.features(OURS_NOW).keys));
  const plan = require('../lib/codefind').planOf({ k: 'sf:1', ...OURS_NOW });
  const glued = plan.filter((x) => /MISERICORDIA[^"]*0479SWCIV/i.test(x.q)).map((x) => x.q);
  ok(glued.length === 0, 'Α4. τα ερωτήματα αναζήτησης δεν κολλούν τον κωδικό στις λέξεις μοντέλου', JSON.stringify(glued));
  ok(plan.some((x) => /^"?EXTREMA RATIO MISERICORDIA"?( black)?$/i.test(x.q.trim())), 'Α5. υπάρχει ερώτημα μόνο με μάρκα + μοντέλο', JSON.stringify(plan.map((x) => x.q)));
  // το ίδιο πρόβλημα σε άλλες μάρκες / μορφές κωδικού
  const mag = { name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 M800297 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'M800297' };
  const rm = sc(mag, { name: 'Magnum Cobra 8.0 Black', brand: 'Magnum' });
  ok(rm.match === 'exact', 'Α6. MAGNUM «… COBRA 8.0 M800297 ΜΑΥΡΑ» ⇄ «Magnum Cobra 8.0 Black»: ίδιο (ο κωδικός μας δεν ζητείται στον τίτλο τους) [συνθ.]', showS(rm));
  ok(sc({ name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'M800297' }, { name: 'Magnum Cobra 8.0 Black', brand: 'Magnum' }).match === 'exact', 'Α7. … με καθαρό τίτλο ήδη ίδιο (ο κανόνας δεν «κόβει» τα σωστά)');
  // (7/12, υλοποίηση: το «none» του αρχικού Α8 ερχόταν από το είδος ΜΠΛΟΥΖΑ ⇄ HOODIE, όχι από τον κωδικό — ο έλεγχος
  //  γίνεται τώρα ως «ο κωδικός στον τίτλο δεν αλλάζει την απάντηση του καθαρού τίτλου» + μία σελίδα χωρίς είδος)
  const HK = { name: 'ΜΠΛΟΥΖΑ HELIKON-TEX RANGE BL-BRG-PO-01 ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'BL-BRG-PO-01' }, HKc = Object.assign({}, HK, { name: 'ΜΠΛΟΥΖΑ HELIKON-TEX RANGE ΜΑΥΡΗ' });
  const hk = sc(HK, { name: 'Helikon-Tex Range Black', brand: 'Helikon-Tex' });
  ok(hk.match === 'exact' && hk.match === sc(HKc, { name: 'Helikon-Tex Range Black', brand: 'Helikon-Tex' }).match, 'Α8. HELIKON «… RANGE BL-BRG-PO-01 ΜΑΥΡΗ» ⇄ «Helikon-Tex Range Black»: ίδιο, όπως με καθαρό τίτλο (ο κωδικός του τίτλου δεν ζητείται) [συνθ.]', showS(hk));
  ok(sc(HK, { name: 'Helikon-Tex Range Hoodie Black', brand: 'Helikon-Tex' }).match === sc(HKc, { name: 'Helikon-Tex Range Hoodie Black', brand: 'Helikon-Tex' }).match, 'Α8β. … και ⇄ «Range Hoodie»: η ίδια απάντηση με τον καθαρό τίτλο (το είδος ΜΠΛΟΥΖΑ ⇄ HOODIE κρίνει, όχι ο κωδικός)');
  ok(sc(HK, { name: 'Helikon-Tex Range BL-BRG-PO-02 Grey', brand: 'Helikon-Tex', sku: 'BL-BRG-PO-02' }).match !== 'exact', 'Α8γ. … ⇄ «Range BL-BRG-PO-02 Grey»: όχι ίδιο (άλλος αριθμός παραλλαγής / χρώμα)');
  ok(M.features(OURS_NOW) && OURS_NOW.sku === BLK_SKU, 'Α9. το SKU του προϊόντος μένει ακριβώς όπως είναι (κανένας καθαρισμός δεδομένων)');
}

section('Κωδικοί Β. Ο κωδικός που ΕΙΝΑΙ το μοντέλο μένει απαραίτητος (NITECORE MH40, P20 V2)');
{
  const mh = { name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40' };
  ok(sc(mh, { name: 'Nitecore MH40 Flashlight', brand: 'Nitecore' }).match === 'exact', 'Β1. MH40 ⇄ «Nitecore MH40»: ίδιο');
  ok(sc(mh, { name: 'Nitecore MH40S Flashlight', brand: 'Nitecore' }).match !== 'exact', 'Β2. MH40 ⇄ MH40S: όχι ίδιο');
  ok(sc(mh, { name: 'Nitecore MH20 Flashlight', brand: 'Nitecore' }).match === 'none', 'Β3. MH40 ⇄ MH20: κανένα');
  ok(sc(mh, { name: 'Nitecore Flashlight', brand: 'Nitecore' }).match !== 'exact', 'Β4. MH40 ⇄ «Nitecore Flashlight»: όχι ίδιο — το MH40 μένει απαραίτητο');
  ok(M.features(mh).keys.includes('MH40'), 'Β5. το MH40 είναι λέξη μοντέλου', JSON.stringify(M.features(mh).keys));
  ok(!(checks.codesInTitle(mh.name, mh) || []).length && !(checks.codesInTitle('ΦΑΚΟΣ NITECORE P20 V2', { sku: 'P20V2' }) || []).length, 'Β6. ο έλεγχος τίτλων δεν βλέπει το MH40 / P20 V2 ως «κωδικό στον τίτλο»');
  ok(M.features(OURS_NOW).tcodes.some((x) => x.n === '0479SWCIV') && !M.features(mh).tcodes.length, 'Β7. … ενώ η αντιστοίχιση βλέπει το 0479/SW/Civ του τίτλου ως κωδικό (το SKU μας είναι C218047901)', JSON.stringify(M.features(OURS_NOW).tcodes.map((x) => x.n)));
}

section('Κωδικοί Γ. Κωδικοί πηγών ≠ κωδικός κατασκευαστή · μοντέλο ≠ παραλλαγή · σύγκρουση = ποτέ exact');
{
  const a = sc(OURS_NOW, P_BLACK_SRC);
  ok(a.match !== 'exact' && a.match !== 'none', 'Γ1. δικό μας 0479/SW/Civ ⇄ BLACK 0479/BLK/CIV: ούτε ίδιο ούτε «κανένα» (το μοντέλο είναι ίδιο)', showS(a));
  const a2 = sc(OURS_CODE, P_BLACK_SRC);
  ok(a2.match !== 'exact', 'Γ2. ΚΑΙ χωρίς «ΜΕ ΘΗΚΗ» (τίτλος με 0479/SW/Civ, SKU C218047901) ⇄ BLACK 0479/BLK/CIV: όχι ίδιο (άλλη κατάληξη του ίδιου κωδικού)', showS(a2));
  // (7/12 στάδιο 2, οδηγία χρήστη: «άγνωστες ή αμφίβολες καταλήξεις → uncertainty, όχι αυθαίρετο exact ή conflicting»)
  ok(a2.model === 'same' && a2.variant === 'unknown' && a2.match === 'similar' && !a2.conflict && /κατάληξη/.test(a2.why), 'Γ3. … μοντέλο ίδιο, παραλλαγή άγνωστη, «παρόμοιο» με τον λόγο (άλλη κατάληξη κωδικού) — αβεβαιότητα, όχι «αντιφατικό»', showS(a2));
  const b = sc(OURS_NOW, P_DESERT_SRC);
  ok(b.match !== 'exact' && b.match !== 'none', 'Γ4. δικό μας 0479/SW/Civ ⇄ DESERT 0479/SW/D: ούτε ίδιο ούτε «κανένα»', showS(b));
  const b2 = sc(OURS_CLEAN, P_DESERT_SRC);
  ok(b2.match !== 'exact', 'Γ5. καθαρός τίτλος BLACK ⇄ DESERT 0479/SW/D: όχι ίδιο (άλλο χρώμα)', showS(b2));
  ok(b2.model === 'same' && b2.variant === 'different', 'Γ6. … ίδιο μοντέλο, άλλη παραλλαγή — από το χρώμα, όχι από ουρά κωδικού άγνωστης σύνταξης', showS(b2));
  const d = sc(OURS_NOW, P_SAME_SKU);
  ok(d.match === 'exact' && d.how === 'sku', 'Γ7. σελίδα με κωδικό 0479/SW/CIV = ο κωδικός του τίτλου μας: ίδιο από τον κωδικό', showS(d));
  ok(d.codeProof && d.codeProof.kind === 'source' && /knives-c/.test(d.codeProof.from || '') && d.codeProof.where === 'τίτλος μας', 'Γ8. … η απόδειξη γράφει «κωδικός πηγής knives-c», βρέθηκε στον ΤΙΤΛΟ μας — όχι «κωδικός κατασκευαστή», όχι SKU μας', JSON.stringify(d.codeProof));
  const e = sc(OURS_FIXED, P_MAKER_BLACK);
  ok(['exact', 'similar'].includes(e.match), 'Γ9. με MPN 04.1000.0479 ⇄ σελίδα κατασκευαστή BLACK: ταιριάζει', showS(e));
  ok(e.codeProof && e.codeProof.kind === 'maker-model' && e.model === 'same', 'Γ10. … το 04.1000.0479 μετρά ως κωδικός ΜΟΝΤΕΛΟΥ κατασκευαστή, όχι παραλλαγής', JSON.stringify(e.codeProof) + ' ' + showS(e));
  const e2 = sc(OURS_FIXED, { name: 'Extrema Ratio Misericordia Desert', brand: 'Extrema Ratio', mpn: '04.1000.0479', codeFrom: 'maker' });
  ok(e2.match !== 'exact', 'Γ11. ίδιος κωδικός ΜΟΝΤΕΛΟΥ 04.1000.0479 αλλά DESERT ⇄ BLACK: όχι ίδιο (ο κωδικός μοντέλου δεν αποδεικνύει παραλλαγή)', showS(e2));
  const g12 = sc(OURS_FIXED, P_BLACK_SRC);
  ok(g12.match === 'exact' && g12.how === 'words' && !g12.codeProof, 'Γ12. καθαρός τίτλος + MPN ⇄ BLACK 0479/BLK/CIV: ίδιο από μάρκα + μοντέλο + χρώμα — ο κωδικός πηγής τους ΔΕΝ γίνεται απόδειξη κωδικού', showS(g12));
  ok(sc(OURS_FIXED, P_DESERT_SRC).match !== 'exact', 'Γ13. καθαρός τίτλος BLACK ⇄ DESERT 0479/SW/D: όχι ίδιο');
  // τα πραγματικά DESERT (C218047902, τίτλος με 0479/SW/D)
  const ds = sc(OURS_DST, P_DESERT_SRC);
  ok(ds.match === 'exact' && ds.codeProof && ds.codeProof.where === 'τίτλος μας' && ds.codeProof.kind === 'source', 'Γ15. DESERT (τίτλος 0479/SW/D) ⇄ κατάστημα 0479/SW/D: ίδιο από τον κωδικό του τίτλου μας (κωδικός πηγής)', showS(ds) + ' ' + JSON.stringify(ds.codeProof));
  const db = sc(OURS_DST, P_BLACK_SRC);
  ok(db.match !== 'exact' && db.model === 'same' && db.variant === 'different', 'Γ16. DESERT ⇄ κατάστημα BLACK 0479/BLK/CIV: όχι ίδιο, ίδιο μοντέλο, άλλη παραλλαγή', showS(db));
  const dm = sc(OURS_DST, P_MAKER_BLACK);
  ok(dm.match === 'family' && dm.variant === 'different' && dm.codeProof === undefined, 'Γ17. DESERT ⇄ σελίδα κατασκευαστή BLACK (MPN 04.1000.0479, το δικό μας χωρίς MPN): οικογένεια', showS(dm));
  const dm2 = sc(Object.assign({}, OURS_DST, { mpn: '04.1000.0479' }), P_MAKER_BLACK);
  ok(dm2.match === 'family' && dm2.model === 'same' && dm2.variant === 'different' && dm2.codeProof && dm2.codeProof.kind === 'maker-model', 'Γ18. … με MPN 04.1000.0479 και στα δύο: το MPN αποδεικνύει το μοντέλο, το χρώμα κρίνει την παραλλαγή (άλλη)', showS(dm2));
  const g = sc(OURS_CLEAN, P_MAKER);
  ok(g.model === 'same' && ['same', 'unknown'].includes(g.variant), 'Γ14. σελίδα κατασκευαστή με BLACK και DESERT: μοντέλο ίδιο, παραλλαγή η δική μας ή άγνωστη — ποτέ η DESERT', showS(g));
}

section('Κωδικοί Δ. Σύνταξη κωδικού: γνωστή → απόφαση · άγνωστη → αμφιβολία (κάθε μάρκα)');
{
  const mt = { name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT PACK SMALL ΜΑΥΡΟ', brand: 'MIL-TEC', sku: '14002001' };
  ok(sc(mt, { name: 'Mil-Tec Assault Pack Small Black', brand: 'Mil-Tec', sku: '14002001' }).match === 'exact', 'Δ1. MIL-TEC ίδιος κωδικός 14002001: ίδιο');
  const k = sc({ name: 'ΜΠΛΟΥΖΑ HELIKON K13079 ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'K13079-01' }, { name: 'Helikon K13079 Olive', brand: 'Helikon-Tex', sku: 'K13079-06' });
  ok(k.match !== 'exact', 'Δ2. K13079-01 ⇄ K13079-06 (αριθμός παραλλαγής): ποτέ ίδιο', showS(k));
  const f5 = sc({ name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', brand: '5.11', sku: '74369-019' }, { name: '5.11 Stryke Pant', brand: '5.11', sku: '74369-186' });
  ok(f5.match !== 'exact', 'Δ3. 5.11 74369-019 ⇄ 74369-186 (αριθμός χρώματος): όχι ίδιο [συνθ. τιμές, πραγμ. μορφή]', showS(f5));
  ok(f5.model === 'same' && f5.variant === 'different', 'Δ4. … μοντέλο ίδιο, παραλλαγή άλλη', showS(f5));
  const u = sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/B' });
  ok(u.match !== 'exact', 'Δ5. άγνωστη σύνταξη TL/77/A ⇄ TL/77/B, ίδιοι τίτλοι: όχι ίδιο (σήμερα το μονό γράμμα αγνοείται) [συνθ.]', showS(u));
  ok(['unknown', 'different'].includes(u.variant), 'Δ6. … παραλλαγή άγνωστη/άλλη, όχι «ίδια»', showS(u));
  ok(sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/A' }).match === 'exact', 'Δ7. ίδιος ακριβώς κωδικός TL/77/A: ίδιο [συνθ.]');
  const c = sc({ name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA 0479/SW/Civ', brand: ER, sku: BLK_SKU }, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', sku: '0479/SW/D' });
  ok(c.match !== 'exact' && c.match !== 'family', 'Δ8. χωρίς χρώματα, 0479/SW/Civ (τίτλος μας) ⇄ 0479/SW/D: ούτε ίδιο ούτε αυτόματα «οικογένεια» (άγνωστη σύνταξη)', showS(c));
  ok(c.variant === 'unknown', 'Δ9. … παραλλαγή άγνωστη', showS(c));
  const v = sc({ name: 'ΣΟΥΓΙΑΣ VICTORINOX HUNTSMAN ΚΟΚΚΙΝΟΣ', brand: 'VICTORINOX', sku: '1.3713.3' }, { name: 'Victorinox Huntsman Red', brand: 'Victorinox', sku: '1.3713.3B1' });
  ok(v.match !== 'exact', 'Δ10. VICTORINOX 1.3713.3 ⇄ 1.3713.3B1 (άγνωστη σημασία του B1): όχι ίδιο αυτόματα [συνθ. τιμές]', showS(v));
  ok(sc({ name: 'ΣΟΥΓΙΑΣ VICTORINOX HUNTSMAN ΚΟΚΚΙΝΟΣ', brand: 'VICTORINOX', sku: '1.3713.3' }, { name: 'Victorinox Huntsman Red', brand: 'Victorinox', sku: '1.3713.3' }).match === 'exact', 'Δ11. ίδιος ακριβώς κωδικός 1.3713.3: ίδιο');
  // ίδιο μοντέλο σε άλλα χρώματα, χωρίς κωδικούς
  const bg = sc(OURS_CLEAN, { name: 'Extrema Ratio Misericordia Grey', brand: 'Extrema Ratio' });
  ok(bg.match === 'family', 'Δ12. BLACK ⇄ GREY χωρίς κωδικούς: οικογένεια', showS(bg));
  ok(bg.model === 'same' && bg.variant === 'different', 'Δ13. … model=same, variant=different', showS(bg));
  const bb = sc(OURS_CLEAN, P_BLACK_NOCODE);
  ok(bb.match === 'exact', 'Δ14. BLACK ⇄ BLACK χωρίς κωδικό στη σελίδα: ίδιο από λέξεις', showS(bb));
  ok(bb.model === 'same' && bb.variant === 'same', 'Δ15. … model=same, variant=same', showS(bb));
}

section('Κωδικοί Ε. Θήκη: κανονική νάιλον (περιλαμβάνεται) ≠ πρόσθετη Kydex (πωλείται χωριστά)');
{
  const s1 = sc(OURS_CLEAN_SHEATH, P_MAKER_BLACK);
  ok(s1.match === 'exact', 'Ε1. «…BLACK ΜΕ ΘΗΚΗ» ⇄ κατασκευαστής «nylon sheath (included)»: δεν απορρίπτεται (σήμερα: παρόμοιο λόγω «με …»)', showS(s1));
  ok(s1.package === 'standard', 'Ε2. … package=standard', showS(s1));
  const s2 = sc(OURS_CLEAN_SHEATH, P_BLACK_NOCODE);
  ok(s2.match !== 'exact', 'Ε3. «ΜΕ ΘΗΚΗ» ⇄ σελίδα χωρίς καμία αναφορά σε θήκη: όχι ίδιο (δεν υποθέτουμε)', showS(s2));
  ok(s2.package === 'unknown', 'Ε4. … package=unknown', showS(s2));
  const s3 = sc(OURS_CLEAN, { name: 'Extrema Ratio Misericordia Black + Kydex sheath', brand: 'Extrema Ratio' });
  ok(s3.match !== 'exact', 'Ε5. σκέτο ⇄ «Misericordia Black + Kydex sheath»: όχι ίδιο', showS(s3));
  ok(s3.package === 'extra', 'Ε6. … package=extra (πρόσθετη θήκη = άλλο πακέτο)', showS(s3));
  const s4 = sc(OURS_CLEAN_SHEATH, { name: 'Extrema Ratio Misericordia Black with Kydex sheath', brand: 'Extrema Ratio', desc: 'Kydex sheath, sold separately as an accessory.' });
  ok(s4.match !== 'exact', 'Ε7. «ΜΕ ΘΗΚΗ» (κανονική) ⇄ «with Kydex sheath»: όχι ίδιο', showS(s4));
  ok(['extra', 'different'].includes(s4.package), 'Ε8. … package=extra/different', showS(s4));
  const s5 = sc(OURS_CLEAN, { name: 'Extrema Ratio Kydex Sheath for Misericordia', brand: 'Extrema Ratio' });
  ok(s5.match === 'none', 'Ε9. το μαχαίρι ⇄ «Kydex Sheath for Misericordia» (αξεσουάρ): κανένα — άλλο είδος', showS(s5));
  ok(sc({ name: 'ΘΗΚΗ KYDEX EXTREMA RATIO MISERICORDIA', brand: ER }, P_BLACK_NOCODE).match === 'none', 'Ε10. η δική μας «ΘΗΚΗ KYDEX … MISERICORDIA» ⇄ το μαχαίρι: κανένα');
  const s7 = sc(OURS_CLEAN_SHEATH, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', desc: 'Sheath not included.' });
  ok(s7.match !== 'exact', 'Ε11. «sheath not included» ⇄ δικό μας «ΜΕ ΘΗΚΗ»: όχι ίδιο', showS(s7));
  ok(s7.package === 'different', 'Ε12. … package=different: η άρνηση διαβάζεται (σήμερα «όχι ίδιο» μόνο λόγω «με …»)', showS(s7));
  ok(sc({ name: 'ΓΑΝΤΙΑ MECHANIX M-PACT ΜΑΥΡΑ', brand: 'MECHANIX' }, { name: 'Mechanix M-Pact Black 2 pack', brand: 'Mechanix' }).match !== 'exact', 'Ε13. 1 τεμ. ⇄ «2 pack»: ποτέ ίδιο');
}

section('Κωδικοί ΣΤ. Περιγραφή: μόνο κωδικός / EAN / θήκη / χρώμα — ποτέ λέξεις μοντέλου');
{
  ok(sc(OURS_CLEAN, { name: 'Extrema Ratio Knife', brand: 'Extrema Ratio', desc: 'Compare with Misericordia Black and Fulcrum. Compatible sheath for Misericordia.' }).match !== 'exact', 'ΣΤ1. άλλο μαχαίρι που ΑΝΑΦΕΡΕΙ «Misericordia Black» στην περιγραφή: όχι ίδιο');
  const HKR = { name: 'ΜΠΛΟΥΖΑ HELIKON-TEX RANGE ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'BL-BRG-PO-01' }; // [πραγμ. μορφή κωδικού]
  const d2 = sc(HKR, { name: 'Helikon-Tex Range', brand: 'Helikon-Tex', desc: 'Black version — code BL-BRG-PO-01.' });
  ok(d2.match === 'exact' && d2.how === 'sku', 'ΣΤ2. HELIKON: κωδικός BL-BRG-PO-01 και «Black» μόνο στην περιγραφή: ίδιο ΑΠΟ ΤΟΝ ΚΩΔΙΚΟ', showS(d2));
  ok(d2.codeProof && /περιγραφ|desc/i.test(String(d2.codeProof.where || '')), 'ΣΤ3. … η απόδειξη λέει ότι ο κωδικός βρέθηκε στην περιγραφή', JSON.stringify(d2.codeProof));
  const d3 = sc(OURS_CODE, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', desc: 'Black version — code 0479/SW/CIV. Nylon sheath included.' });
  ok(d3.match === 'exact' && d3.codeProof && d3.codeProof.where === 'περιγραφή', 'ΣΤ4. MISERICORDIA: ο κωδικός του ΤΙΤΛΟΥ μας (0479/SW/Civ) ολόκληρος στην περιγραφή τους: ίδιο από τον κωδικό (SKU μας C218047901)', showS(d3) + ' ' + JSON.stringify(d3.codeProof));
  ok(sc(OURS_CODE, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', desc: 'Black version — code 0479/BLK/CIV.' }).match !== 'exact', 'ΣΤ5. … άλλος κωδικός ίδιας βάσης στην περιγραφή (0479/BLK/CIV): όχι ίδιο');
}

section('Κωδικοί Ζ. Η πρόταση τίτλου: ο κωδικός φεύγει από τον τίτλο, όχι από τα δεδομένα — και δεν κρύβει ύποπτο SKU');
{
  // (8/12) ο κωδικός του τίτλου που ΕΙΝΑΙ το SKU μας (HELIKON BL-BRG-PO-01) — όχι το MISERICORDIA, όπου δεν είναι
  const hk = checks.titleFix({ id: 4, type: 'simple', attrs: [], name: 'ΜΠΛΟΥΖΑ HELIKON-TEX RANGE BL-BRG-PO-01 ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'BL-BRG-PO-01' }, checks.titleContext('sf'));
  const hstep = (hk.steps || []).find((x) => x.kind === 'code');
  ok(!!(hk.fix && !/BL-BRG-PO-01/.test(hk.fix) && hstep), 'Ζ1. HELIKON: η πρόταση καθαρού τίτλου αφαιρεί το BL-BRG-PO-01 (= το SKU μας) από τον τίτλο', JSON.stringify(hk.fix));
  ok(!!(hstep && /μένει στο πεδίο κωδικού/.test(hstep.why)), 'Ζ2. … και λέει ότι ο κωδικός μένει στο πεδίο κωδικού (σωστό: είναι ο ίδιος κωδικός)', hstep && hstep.why);
  const tf = checks.titleFix(Object.assign({ id: 1, type: 'simple', attrs: [] }, OURS_NOW), checks.titleContext('sf'));
  const step = (tf.steps || []).find((x) => x.kind === 'code');
  want('ΣΤΟΧΟΣ', !!(step && step.level !== 'high'), 'Ζ3. όταν το SKU είναι ύποπτο (πηγές δίνουν άλλον κωδικό για την ίδια παραλλαγή), η αφαίρεση δεν είναι «σίγουρη»: πάει μαζί με έλεγχο SKU', step && step.level);
  want('ΣΤΟΧΟΣ', !/ΜΕ ΘΗΚΗ/.test(String(tf.fix)), 'Ζ4. ο καθαρός τίτλος δεν κρατά «ΜΕ ΘΗΚΗ» όταν η θήκη είναι το κανονικό περιεχόμενο — μόνο πρόταση, με έγκριση', JSON.stringify(tf.fix));
  const mh = checks.titleFix({ id: 2, type: 'simple', attrs: [], name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40' }, checks.titleContext('sf'));
  ok(!(mh.steps || []).some((x) => x.kind === 'code'), 'Ζ5. «ΦΑΚΟΣ NITECORE MH40»: καμία πρόταση αφαίρεσης κωδικού', JSON.stringify(mh.steps));
  const mg = checks.titleFix({ id: 3, type: 'simple', attrs: [], name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 M800297 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'M800297' }, checks.titleContext('sf'));
  ok(!!(mg.fix && !/M800297/.test(mg.fix) && /COBRA 8\.0/.test(mg.fix)), 'Ζ6. MAGNUM: φεύγει το M800297, μένει το «COBRA 8.0» [συνθ.]', JSON.stringify(mg.fix));
}


section('Κωδικοί Η. Αναζήτηση: planOf() / queriesOf() — ο καθαρός τίτλος δίνει σωστά ερωτήματα, το MH40 δεν χάνεται');
{
  const CF = require('../lib/codefind');
  const byWhy = (plan, w) => (plan.find((x) => x.why === w) || {}).q || '';
  const clean = { k: 'sf:91', ...OURS_CLEAN };
  const pc = CF.planOf(clean);
  ok(byWhy(pc, 'code') === 'EXTREMA RATIO C218047901', 'Η1. καθαρός τίτλος: ερώτημα κωδικού με μάρκα + το SKU όπως είναι γραμμένο', byWhy(pc, 'code'));
  ok(byWhy(pc, 'model') === 'EXTREMA RATIO MISERICORDIA' && byWhy(pc, 'exact-model') === '"EXTREMA RATIO MISERICORDIA"', 'Η2. … ερώτημα μάρκα + μοντέλο, και το ίδιο σε εισαγωγικά', JSON.stringify(pc.map((x) => x.q)));
  ok(byWhy(pc, 'exact') === '"EXTREMA RATIO MISERICORDIA" black' && byWhy(pc, 'family') === '"EXTREMA RATIO MISERICORDIA" knife', 'Η3. … με το χρώμα έξω από τα εισαγωγικά, και η «οικογένεια» χωρίς χρώμα');
  ok(pc.every((x) => !/C218047901/.test(x.q) || /^code/.test(x.why)), 'Η4. … ο κωδικός μόνο στα ερωτήματα κωδικού (code / code-alone / code-flat)', JSON.stringify(pc));
  ok(JSON.stringify(CF.queriesOf(clean)) === JSON.stringify(pc.map((x) => x.q)) && CF.queriesOf(clean, 3).length === 3, 'Η5. queriesOf() = τα ερωτήματα του planOf() με την ίδια σειρά (και το όριο)');
  const mh = CF.planOf({ k: 'sf:92', name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40' });
  ok(byWhy(mh, 'exact-model') === '"NITECORE MH40"' && byWhy(mh, 'code') === 'NITECORE MH40' && mh.some((x) => /MH40 flashlight/.test(x.q)), 'Η6. NITECORE MH40: το MH40 μένει στο ερώτημα του μοντέλου (είναι το μοντέλο)', JSON.stringify(mh.map((x) => x.q)));
  const p20 = CF.planOf({ k: 'sf:93', name: 'ΦΑΚΟΣ NITECORE P20 V2', brand: 'NITECORE', sku: 'P20V2' });
  ok(p20.some((x) => /"NITECORE P20 V2"/.test(x.q)), 'Η7. NITECORE P20 V2: το μοντέλο ολόκληρο σε εισαγωγικά', JSON.stringify(p20.map((x) => x.q)));
  // ο σημερινός τίτλος με τον κωδικό: τα ερωτήματα του μοντέλου πρέπει να είναι ΙΔΙΑ με του καθαρού τίτλου
  const pd = CF.planOf({ k: 'sf:94', ...OURS_NOW });
  for (const w of ['model', 'exact-model', 'exact', 'family', 'english']) {
    ok(byWhy(pd, w) === byWhy(pc, w), `Η8-${w}. τίτλος με κωδικό: το ερώτημα «${w}» ίδιο με του καθαρού τίτλου («${byWhy(pc, w)}»)`, byWhy(pd, w));
  }
  ok(!pd.some((x) => /ΘΗΚΗ/.test(x.q) && x.why !== 'title'), 'Η9. το «ΜΕ ΘΗΚΗ» δεν μπαίνει στα ερωτήματα του μοντέλου', JSON.stringify(pd.map((x) => x.q)));
  // (εύρημα 7/12, όχι μόνο για κωδικούς) το 8.0 του MAGNUM COBRA 8.0 γίνεται «80» μέσα σε εισαγωγικά: δεν βρίσκει «Cobra 8.0»
  const mg = CF.planOf({ k: 'sf:95', name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'M800297' });
  ok(mg.filter((x) => /"/.test(x.q)).every((x) => !/COBRA 80\b/.test(x.q)), 'Η10. MAGNUM COBRA 8.0: τα ερωτήματα σε εισαγωγικά γράφουν «8.0», όχι «80» [συνθ.]', JSON.stringify(mg.filter((x) => /"/.test(x.q)).map((x) => x.q)));
}

section('Κωδικοί Θ. Σύνταξη κωδικού: παραλλαγή ≠ μέγεθος ≠ άγνωστη κατάληξη (όχι γενικός κανόνας για κάθε γράμμα)');
{
  const cb = (s) => M.codeBase(s) || {};
  // σήμερα: το μονό γράμμα αγνοείται (L, D, A, B) ενώ το XL μετρά ως «ουρά» — ασυνεπές
  ok(cb('K13079-01-L').base === 'K13079' && cb('K13079-01-L').vtail === '1' && cb('K13079-01').vtail === '1', 'Θ1. K13079-01-L και K13079-01: ίδια βάση, ίδιος αριθμός παραλλαγής (01)');
  ok(cb('0479/SW/D').base === '0479' && cb('TL/77/A').base === 'TL77' && cb('TL/77/A-B').base === 'TL77', 'Θ2. 0479/SW/D → βάση 0479 · TL/77/A και TL/77/A-B → βάση TL77');
  ok(M.codeBase('1.3713.3') === null, 'Θ3. VICTORINOX 1.3713.3: σήμερα δεν διαβάζεται καθόλου ως κωδικός (άγνωστη σύνταξη = καμία απόφαση από τον κωδικό)');
  // το νέο: κάθε κομμάτι μετά τη βάση με τη ΣΗΜΑΣΙΑ του — size (S M L XL XXL 3XL 42…), variant (αριθμός χρώματος),
  // unknown (κάτι που δεν ξέρουμε τι σημαίνει: D, A, B, CIV, SW — εκτός αν μάθουμε τη σύνταξη της μάρκας)
  ok(cb('K13079-01-L').size === 'L' && cb('K13079-01-XL').size === 'XL' && !cb('K13079-01').size, 'Θ4. K13079-01-L / -XL: η κατάληξη διαβάζεται ως ΜΕΓΕΘΟΣ', JSON.stringify([cb('K13079-01-L'), cb('K13079-01-XL')]));
  ok((cb('0479/SW/D').unknown || []).includes('D') && (cb('0479/SW/Civ').unknown || []).includes('CIV'), 'Θ5. 0479/SW/D και 0479/SW/Civ: οι καταλήξεις D / CIV ως ΑΓΝΩΣΤΗΣ σημασίας (όχι μέγεθος, όχι χρώμα)', JSON.stringify([cb('0479/SW/D'), cb('0479/SW/Civ')]));
  ok(JSON.stringify(cb('TL/77/A-B').unknown || []) === '["A","B"]', 'Θ6. TL/77/A-B: A και B άγνωστης σημασίας', JSON.stringify(cb('TL/77/A-B')));
  const H = (sku, col) => ({ name: 'ΜΠΛΟΥΖΑ HELIKON-TEX K13079 ' + (col || 'ΜΑΥΡΗ'), brand: 'HELIKON-TEX', sku });
  const T = (sku, col) => ({ name: 'Helikon-Tex K13079 ' + (col || 'Black'), brand: 'Helikon-Tex', sku });
  // μέγεθος: ίδιο προϊόν (το μέγεθος είναι παραλλαγή μεγέθους του ίδιου προϊόντος, όχι άλλο προϊόν)
  // (8/12, διόρθωση του χρήστη) το μέγεθος του κωδικού ΚΡΙΝΕΙ: άλλο μέγεθος = άλλη παραλλαγή · μέγεθος στη μία πλευρά = άγνωστη
  const sz1 = sc(H('K13079-01-L'), T('K13079-01'));
  ok(sz1.match === 'similar' && sz1.model === 'same' && sz1.variant === 'unknown' && sz1.size === 'unknown', 'Θ7. K13079-01-L ⇄ K13079-01: ίδιο μοντέλο και χρώμα, μέγεθος μόνο στον δικό μας κωδικό → παραλλαγή άγνωστη, όχι ίδιο', showS(sz1) + ' size=' + sz1.size);
  const sz2 = sc(H('K13079-01-L'), T('K13079-01-XL'));
  ok(sz2.match === 'family' && sz2.match !== 'exact', 'Θ8. K13079-01-L ⇄ K13079-01-XL: ποτέ ίδιο — άλλη παραλλαγή μεγέθους του ίδιου μοντέλου', showS(sz2));
  ok(sz2.model === 'same' && sz2.variant === 'different' && sz2.size === 'different', 'Θ9. … model=same, variant=different, size=different', showS(sz2) + ' size=' + sz2.size);
  ok(sc(H('K13079-01-L'), T('K13079-06-L', 'Olive')).match === 'family', 'Θ10. K13079-01-L ⇄ K13079-06-L (Olive): οικογένεια — ίδιο μέγεθος, άλλο χρώμα');
  // άγνωστη κατάληξη: αμφιβολία, ποτέ ταύτιση
  const u1 = sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/A-B' });
  ok(u1.match !== 'exact', 'Θ11. TL/77/A ⇄ TL/77/A-B: όχι ίδιο (το -B άγνωστης σημασίας) [συνθ.]', showS(u1));
  ok(sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A-B' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/A-B' }).match === 'exact', 'Θ12. TL/77/A-B ⇄ TL/77/A-B: ίδιο (ίδιος ολόκληρος κωδικός)');
  const d1 = sc({ name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA 0479/SW/Civ', brand: ER, sku: BLK_SKU }, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', sku: '0479/SW/D' });
  ok(d1.match === 'similar' && d1.model === 'same' && d1.variant === 'unknown' && !d1.conflict, 'Θ13. 0479/SW/Civ (τίτλος μας) ⇄ 0479/SW/D χωρίς χρώμα: ίδιο μοντέλο, παραλλαγή άγνωστη — αβεβαιότητα (όχι «οικογένεια» από κοινό SW, όχι «αντιφατικό»)', showS(d1));
}

section('Κωδικοί Κ. Πραγματικά προϊόντα (δημόσιος κατάλογος 7/12): ο κωδικός του τίτλου ΔΕΝ είναι το SKU');
{
  const BLK = { id: 255180, type: 'simple', attrs: [], name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK 0479/SW/Civ ΜΕ ΘΗΚΗ', brand: ER, sku: 'C218047901' }; // [πραγμ. sf/st 255180]
  const DST = { id: 255143, type: 'simple', attrs: [], name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA DESERT 0479/SW/D ΜΕ ΘΗΚΗ', brand: ER, sku: 'C218047902' }; // [πραγμ. sf/st 255143]
  const clean = (p, n) => Object.assign({}, p, { name: n });
  ok(sc(BLK, BLK).match === 'exact' && sc(DST, DST).match === 'exact', 'Κ1. το ίδιο προϊόν στα δύο sites (ίδιο SKU): ίδιο');
  ok(sc(clean(BLK, 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK'), clean(DST, 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA DESERT')).match === 'family', 'Κ2. με καθαρούς τίτλους BLACK ⇄ DESERT: οικογένεια (ίδιο μοντέλο, άλλο χρώμα)');
  const bd = sc(BLK, DST);
  ok(bd.match === 'family', 'Κ3. με τους σημερινούς τίτλους BLACK 0479/SW/Civ ⇄ DESERT 0479/SW/D: οικογένεια (σήμερα «κανένα»: οι κωδικοί του τίτλου μετρούν ως λέξεις μοντέλου)', showS(bd));
  ok(bd.model === 'same' && bd.variant === 'different', 'Κ4. … model=same, variant=different', showS(bd));
  const ct = checks.codesInTitle(BLK.name, BLK) || [];
  want('ΣΤΟΧΟΣ', ct.includes('0479/SW/Civ'), 'Κ5. ο έλεγχος τίτλων βρίσκει το 0479/SW/Civ ως κωδικό στον τίτλο ΚΑΙ όταν δεν είναι το SKU μας (σήμερα: τίποτα)', JSON.stringify(ct));
  const tf = checks.titleFix(BLK, checks.titleContext('sf'));
  ok(!tf.fix || /MISERICORDIA BLACK/.test(tf.fix), 'Κ6. η πρόταση τίτλου κρατά μάρκα, μοντέλο και χρώμα', JSON.stringify(tf.fix));
  want('ΣΤΟΧΟΣ', !!(tf.fix && !/0479/.test(tf.fix)), 'Κ7. η πρόταση τίτλου βγάζει το 0479/SW/CIV από τον τίτλο (σήμερα: μόνο το κάνει κεφαλαία)', JSON.stringify(tf.fix));
  const st = (tf.steps || []).find((x) => x.kind === 'code');
  want('ΣΤΟΧΟΣ', !!(st && !/μένει στο πεδίο κωδικού/.test(st.why) && /0479\/SW\/Civ/.test(st.why)), 'Κ8. … και ΔΕΝ λέει «μένει στο πεδίο κωδικού» (το SKU είναι C218047901): λέει πού κρατιέται ο κωδικός 0479/SW/Civ και από πού ήρθε (τίτλος)', st && st.why);
  ok(BLK.sku === 'C218047901' && DST.sku === 'C218047902', 'Κ9. τα SKU μένουν όπως είναι (μόνο ανάγνωση)');
  // στο «Γιατί;» (identity.explainMatch): οι ίδιες απαντήσεις, όχι δεύτερη μηχανή
  const e = I.explainMatch(clean(BLK, 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK'), { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', sku: '0479/BLK/CIV' });
  ok(['variant', 'package'].every((id) => e.dims.some((d) => d.id === id)), 'Κ10. explainMatch: διαστάσεις «Παραλλαγή» και «Περιεχόμενο / θήκη» δίπλα στις υπάρχουσες', e.dims.map((d) => d.id).join(','));
  const e2 = I.explainMatch(OURS_CODE, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', sku: '0479/BLK/CIV' });
  ok(e2.verdict === 'model' && /μοντέλο/i.test(e2.verdictLabel) && e2.match !== 'exact', 'Κ11. explainMatch με σύγκρουση κωδικού: απόφαση «Ίδιο μοντέλο — η παραλλαγή δεν επιβεβαιώθηκε», όχι «Ίδιο προϊόν»', `${e2.verdict} · ${e2.verdictLabel}`);
  ok(e2.match === sc(OURS_CODE, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', sku: '0479/BLK/CIV' }).match, 'Κ12. explainMatch και market.score δίνουν πάντα την ίδια απόφαση (μία μηχανή)');
}

section('Κωδικοί Λ. Καταλήξεις ανά μάρκα (στάδιο 2, 7/12): τεκμηριωμένη σημασία → απόφαση · άγνωστη → αβεβαιότητα');
{
  // GRIFFON: GLT.700.E «ΜΕ ΗΛΕΚΤΡΟΝΙΚΗ ΚΛΕΙΔΑΡΙΑ» / GLT.700.K — ίδιοι τίτλοι, άλλη έκδοση [πραγμ. μορφή, sf]
  const gE = { name: 'ΟΠΛΟΚΙΒΩΤΙΟ GRIFFON GE.250 - 3 ΤΥΦΕΚΙΩΝ', brand: 'GRIFFON', sku: 'GE.250.E' }, gK = Object.assign({}, gE, { sku: 'GE.250.K' });
  const g = sc(gE, gK);
  ok(g.match === 'similar' && g.model === 'same' && g.variant === 'different' && /ΗΛΕΚΤΡΟΝΙΚΗ/.test(g.why), 'Λ1. GRIFFON GE.250.E ⇄ GE.250.K (ίδιοι τίτλοι): όχι ίδιο — άλλη έκδοση (E = ηλεκτρονική κλειδαριά), ίδιο μοντέλο', showS(g));
  ok(sc(gE, gE).match === 'exact', 'Λ2. GRIFFON GE.250.E ⇄ GE.250.E: ίδιο');
  ok(M.codeBase('GE.250.E').base === 'GE250' && JSON.stringify(M.codeBase('GE.250.E').letters) === '["E"]', 'Λ3. GE.250.E: βάση GE250, κατάληξη E (κρατιέται — παλιά πεταγόταν)');
  // ALBAINOX 02053-C / -N: σημασία άγνωστη → αβεβαιότητα, όχι «ίδιο», όχι «άλλη έκδοση» [πραγμ. sf/st]
  const al = sc({ name: 'ΣΟΥΓΙΑΣ ALBAINOX BT ABANICO ΛΕΠΙΔΑ 10 ΕΚ.', brand: 'ALBAINOX', sku: '02053-C' }, { name: 'ΣΟΥΓΙΑΣ ALBAINOX BT ABANICO ΛΕΠΙΔΑ 10 ΕΚ.', brand: 'ALBAINOX', sku: '02053-N' });
  ok(al.match === 'similar' && al.model === 'same' && al.variant === 'unknown' && !al.conflict, 'Λ4. ALBAINOX 02053-C ⇄ 02053-N (ίδιοι τίτλοι): «παρόμοιο», ίδιο μοντέλο, παραλλαγή άγνωστη [πραγμ.]', showS(al));
  // PENTAGON: K13025-R = RIPSTOP (από τον τίτλο) ⇄ K13025 χωρίς κατάληξη
  const pr = sc({ name: 'ΚΑΠΕΛΟ PENTAGON RAPTOR BB BLACK', brand: 'PENTAGON', sku: 'K13025-R' }, { name: 'ΚΑΠΕΛΟ PENTAGON RAPTOR BB BLACK', brand: 'PENTAGON', sku: 'K13025' }); // [συνθ. τίτλος, πραγμ. μορφή]
  ok(pr.match !== 'exact' && pr.variant === 'different', 'Λ5. PENTAGON K13025-R (RIPSTOP) ⇄ K13025: όχι ίδιο, άλλη έκδοση', showS(pr));
  // κατάληξη με γνωστή σημασία χρώματος (VORTEX -T = TAN) → οικογένεια
  const vx = sc({ name: 'ΣΚΟΠΕΥΤΙΚΟ VORTEX CROSSFIRE RED DOT', brand: 'VORTEX', sku: 'CF-RD2-T' }, { name: 'ΣΚΟΠΕΥΤΙΚΟ VORTEX CROSSFIRE RED DOT', brand: 'VORTEX', sku: 'CF-RD2' });
  ok(vx.match === 'family' && vx.variant === 'different', 'Λ6. VORTEX CF-RD2-T (TAN) ⇄ CF-RD2: οικογένεια (άλλο χρώμα από τον κωδικό)', showS(vx));
  // χωρίς ↔ με άγνωστη κατάληξη: αβεβαιότητα [πραγμ. μορφή ANIKETOS K09011 / K09011-STR]
  const st = sc({ name: 'ΜΠΛΟΥΖΑ PENTAGON ANIKETOS POLO BLACK', brand: 'PENTAGON', sku: 'K09011' }, { name: 'ΜΠΛΟΥΖΑ PENTAGON ANIKETOS POLO BLACK', brand: 'PENTAGON', sku: 'K09011-STR' });
  ok(st.match === 'similar' && st.variant === 'unknown' && st.model === 'same', 'Λ7. K09011 ⇄ K09011-STR (ίδιοι τίτλοι): «παρόμοιο», παραλλαγή άγνωστη', showS(st));
  // ΔΕΝ είναι γενικός κανόνας: μέγεθος μετά από αριθμό χρώματος = μέγεθος· FORCE-22-L = μοντέλο, όχι μέγεθος
  ok(M.codeBase('Force-22-L').size === '' && JSON.stringify(M.codeBase('Force-22-L').letters) === '["L"]', 'Λ8. TANFOGLIO Force-22-L: το L δεν διαβάζεται ως μέγεθος (το 22 δεν είναι αριθμός χρώματος)', JSON.stringify(M.codeBase('Force-22-L')));
  ok(M.codeBase('74369-019-XL').size === 'XL', 'Λ9. 5.11 74369-019-XL: μέγεθος XL μετά τον αριθμό χρώματος 019');
  // κωδικοί κανονικοί, χωρίς καταλήξεις: όπως πριν
  ok(sc({ name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT PACK SMALL ΜΑΥΡΟ', brand: 'MIL-TEC', sku: '14002001' }, { name: 'Mil-Tec Assault Pack Small Black', brand: 'Mil-Tec', sku: '14002002' }).match !== 'exact', 'Λ10. MIL-TEC 14002001 ⇄ 14002002: όχι ίδιο (όπως πριν)');
  ok(sc({ name: 'ΜΠΛΟΥΖΑ HELIKON K13079 ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'K13079-01-1755507139' }, { name: 'Helikon K13079 Black', brand: 'Helikon-Tex', sku: 'K13079-01' }).match === 'exact', 'Λ11. ουρά-σφραγίδα χρόνου (-1755507139): αγνοείται όπως πριν');
}

section('Κωδικοί Μ. Αξεσουάρ, «+», περιγραφή — άλλες κατηγορίες δεν αλλάζουν χωρίς λόγο');
{
  ok(sc({ name: 'ΠΙΣΤΟΛΙ GLOCK 17 GEN5', brand: 'GLOCK' }, { name: 'Kydex Holster for Glock 17 Gen5', brand: 'Glock' }).match === 'none', 'Μ1. πιστόλι ⇄ «Holster for Glock 17»: κανένα (αξεσουάρ ΓΙΑ το μοντέλο)');
  ok(sc({ name: 'ΘΗΚΗ KYDEX ΓΙΑ GLOCK 17', brand: 'GLOCK' }, { name: 'Kydex Holster for Glock 17', brand: 'Glock' }).match !== 'none', 'Μ2. θήκη για GLOCK 17 ⇄ «Holster for Glock 17»: δεν απορρίπτεται (και τα δύο αξεσουάρ)');
  ok(sc({ name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE' }, { name: 'Nitecore MH40 + battery', brand: 'Nitecore' }).match !== 'exact', 'Μ3. «MH40 + battery»: το «+» διαβάζεται (πρόσθετο περιεχόμενο, όχι ίδιο)');
  ok(sc({ name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE' }, { name: 'Nitecore MH40', brand: 'Nitecore', desc: 'Compare with MH40S and MH20. Holster included.' }).match === 'exact', 'Μ4. η περιγραφή δεν προσθέτει λέξεις μοντέλου (MH40S / MH20 μέσα στο κείμενο δεν αλλάζουν τίποτα)');
  ok(sc({ name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40' }, { name: 'Nitecore Flashlight', brand: 'Nitecore', desc: 'Model MH40, 1200 lumens.' }).match !== 'exact', 'Μ5. κωδικός μοντέλου μόνο στην περιγραφή (MH40, λιγότερο από 5 χαρακτήρες): ποτέ «ίδιο» από αυτό');
  const two = sc({ name: 'ΜΠΛΟΥΖΑ PENTAGON ANIKETOS ΜΑΥΡΗ', brand: 'PENTAGON', sku: 'K09011-01' }, { name: 'Pentagon Aniketos', brand: 'Pentagon', desc: 'Codes: K09011-01 black, K09011-06 olive.' });
  ok(two.how !== 'sku', 'Μ6. περιγραφή με ΔΥΟ κωδικούς του μοντέλου (K09011-01 BLACK και -06 OLIVE): ο δικός μας δεν αρκεί ως απόδειξη [πραγμ. μορφή]', showS(two));
  ok(sc({ name: 'ΜΠΛΟΥΖΑ PENTAGON ANIKETOS ΜΑΥΡΗ', brand: 'PENTAGON', sku: 'K09011-01' }, { name: 'Pentagon Aniketos', brand: 'Pentagon', desc: 'Black — code K09011-01.' }).how === 'sku', 'Μ6α. … με ΕΝΑΝ κωδικό (τον δικό μας) στην περιγραφή: ίδιο από τον κωδικό');
  const two2 = sc(OURS_CODE, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', desc: 'Codes: 0479/SW/CIV black, 0479/SW/D desert.' });
  ok(two2.how !== 'sku', 'Μ6β. … το ίδιο με τον κωδικό του τίτλου μας (0479/SW/Civ ⇄ περιγραφή με 0479/SW/CIV και 0479/SW/D)', showS(two2));
  ok(sc(OURS_FIXED, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', mpn: '04.1000.0479' }).codeProof.kind === 'maker-model', 'Μ7. MPN του κατασκευαστή: «κωδικός μοντέλου», όχι κωδικός παραλλαγής');
  const ex = I.explainMatch(OURS_CLEAN_SHEATH, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', desc: INCLUDED });
  ok(ex.verdict === 'exact' && ex.dims.find((d) => d.id === 'package').state === 'agree', 'Μ8. «Γιατί;»: «ΜΕ ΘΗΚΗ» ⇄ περιγραφή «nylon sheath (included)» → ίδιο, περιεχόμενο συμφωνεί', `${ex.verdict} · ${JSON.stringify(ex.dims.find((d) => d.id === 'package'))}`);
}

section('Κωδικοί Ν. Διορθωτικός γύρος 8/12: μέγεθος από τον κωδικό · MPN · προσωρινοί κανόνες καταλήξεων');
{
  // μέγεθος: οι τίτλοι ΔΕΝ γράφουν μέγεθος — η μόνη πληροφορία είναι ο κωδικός [πραγμ. μορφή 5.11 74369-019-L]
  const F = (sku, name) => ({ name: name || 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', brand: '5.11', sku, price: 100 });
  const G = (sku, name) => ({ name: name || '5.11 Stryke Pant Black', brand: '5.11', sku, price: 100 });
  const lx = sc(F('74369-019-L'), G('74369-019-XL'));
  ok(lx.match !== 'exact' && lx.match === 'family' && lx.model === 'same' && lx.variant === 'different' && lx.size === 'different', 'Ν1. 74369-019-L ⇄ 74369-019-XL (τίτλοι χωρίς μέγεθος): ποτέ ίδιο — ίδιο μοντέλο, άλλη παραλλαγή (μέγεθος)', showS(lx) + ' size=' + lx.size);
  const ll = sc(F('74369-019-L'), G('74369-019-L'));
  ok(ll.match === 'exact' && ll.variant === 'same' && ll.size === 'same', 'Ν2. 74369-019-L ⇄ 74369-019-L: ίδιο, ίδια παραλλαγή (ίδιο επιβεβαιωμένο μέγεθος)', showS(ll) + ' size=' + ll.size);
  const l0 = sc(F('74369-019-L'), G('74369-019'));
  ok(l0.match === 'similar' && l0.model === 'same' && l0.variant === 'unknown' && l0.size === 'unknown', 'Ν3. 74369-019-L ⇄ 74369-019 (μέγεθος μόνο στον δικό μας): παραλλαγή άγνωστη, όχι ίδιο', showS(l0) + ' size=' + l0.size);
  const x0 = sc(F('74369-019'), G('74369-019-XL'));
  ok(x0.match === 'similar' && x0.variant === 'unknown' && x0.size === 'unknown', 'Ν4. 74369-019 ⇄ 74369-019-XL (μέγεθος μόνο στον δικό τους): παραλλαγή άγνωστη', showS(x0));
  const tx = sc(F('74369-019', 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ XL'), G('74369-019-XL'));
  ok(tx.match === 'exact' && tx.size === 'same', 'Ν5. ο τίτλος μας γράφει XL, ο κωδικός τους -XL: ίδιο μέγεθος (ο τίτλος συμπληρώνει τον κωδικό)', showS(tx) + ' size=' + tx.size);
  const tl = sc(F('74369-019', 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ L'), G('74369-019-XL'));
  ok(tl.match !== 'exact' && tl.variant === 'different', 'Ν6. ο τίτλος μας L, ο κωδικός τους -XL: άλλο μέγεθος', showS(tl));
  ok(sc(F('74369-019-L'), G('74369-019-l')).match === 'exact', 'Ν7. 74369-019-L ⇄ 74369-019-l: ίδιος ολόκληρος κωδικός (πεζά/κεφαλαία)');
  const tf22 = { name: 'ΠΙΣΤΟΛΙ TANFOGLIO FORCE 22', brand: 'TANFOGLIO', price: 400 };
  const fl = sc(Object.assign({ sku: 'FORCE-22-L' }, tf22), Object.assign({ sku: 'FORCE-22-M' }, tf22));
  ok(fl.size === undefined && fl.match !== 'exact' && /κατάληξη/.test(fl.why) && !/μέγεθος/.test(fl.why), 'Ν8. FORCE-22-L ⇄ FORCE-22-M: ΟΧΙ μέγεθος — άγνωστη κατάληξη (παραλλαγή άγνωστη)', showS(fl));
  const fl0 = sc(Object.assign({ sku: 'FORCE-22-L' }, tf22), Object.assign({ sku: 'FORCE-22' }, tf22));
  ok(fl0.size === undefined && fl0.variant === 'unknown', 'Ν9. FORCE-22-L ⇄ FORCE-22: το L δεν μετρά ως μέγεθος', showS(fl0));
  const ex = I.explainMatch(F('74369-019-L'), G('74369-019-XL'));
  ok(ex.match === lx.match && ex.variant === 'different', 'Ν10. «Γιατί;» για -L ⇄ -XL: η ίδια απόφαση (άλλη παραλλαγή)', `${ex.verdict} · ${ex.variant}`);
  // MPN: χωριστό από SKU και κωδικό παραλλαγής · ίδιο MPN = ίδιο μοντέλο, όχι ίδια παραλλαγή
  ok(M.codeBase('04.1000.0479') === null, 'Ν11. 04.1000.0479 ΔΕΝ διαβάζεται από τον γενικό codeBase() (κανένας γενικός κανόνας SKU για MPN)');
  const ff = M.features(OURS_FIXED);
  ok(ff.mpn === '0410000479' && ff.sku === 'C218047901' && (!ff.code || ff.code.base !== '0410000479'), 'Ν12. το MPN κρατιέται χωριστά από το SKU (C218047901) και από τον κωδικό παραλλαγής', JSON.stringify({ mpn: ff.mpn, sku: ff.sku, code: ff.code }));
  const P_MPN_WORDS = { name: 'Extrema Ratio Fixed Blade Combat Knife', brand: 'Extrema Ratio', mpn: '04.1000.0479', codeFrom: 'shop:knives-d.example' };
  const mw = sc(OURS_FIXED, P_MPN_WORDS);
  ok(mw.match === 'similar' && mw.model === 'same' && mw.variant === 'unknown' && mw.codeProof && mw.codeProof.kind === 'maker-model', 'Ν13. ίδιο MPN, άλλες λέξεις τίτλου: ΟΧΙ «κανένα» από την πρώιμη επιστροφή — ίδιο μοντέλο (MPN), παραλλαγή άγνωστη', showS(mw) + ' ' + JSON.stringify(mw.codeProof));
  ok(sc(OURS_CLEAN, P_MPN_WORDS).match === 'none', 'Ν14. … χωρίς MPN στο δικό μας: «κανένα» (όπως πριν — οι λέξεις δεν ταιριάζουν)');
  ok(sc(OURS_FIXED, Object.assign({}, P_MPN_WORDS, { mpn: '04.1000.0480' })).match === 'none', 'Ν15. άλλο MPN, άλλες λέξεις: «κανένα»');
  ok(sc(OURS_FIXED, Object.assign({}, P_MPN_WORDS, { name: 'Fox Knives Fixed Blade Combat Knife', brand: 'Fox Knives' })).match === 'none', 'Ν16. ίδιο MPN αλλά άλλη μάρκα: «κανένα» (το MPN δεν περνά πάνω από τη μάρκα)');
  const mb = sc(OURS_FIXED, P_MAKER_BLACK), md = sc(OURS_FIXED, Object.assign({}, P_MAKER_BLACK, { name: 'MISERICORDIA DESERT' }));
  ok(mb.match === 'exact' && mb.variant === 'same' && mb.codeProof.kind === 'maker-model' && md.match === 'family' && md.variant === 'different', 'Ν17. ίδιο MPN: BLACK ⇄ BLACK ίδιο (από το χρώμα), BLACK ⇄ DESERT οικογένεια — το MPN δεν αποφασίζει την παραλλαγή', showS(mb) + ' | ' + showS(md));
  const mpx = I.explainMatch(OURS_FIXED, P_MPN_WORDS);
  ok(mpx.verdict === 'model' && mpx.match === mw.match, 'Ν18. «Γιατί;» για ίδιο MPN με άλλες λέξεις: «Ίδιο μοντέλο — η παραλλαγή δεν επιβεβαιώθηκε»', `${mpx.verdict} · ${mpx.verdictLabel}`);
  // κανόνες καταλήξεων: κανένας «του κατασκευαστή» χωρίς πηγή — όλοι προσωρινοί, από τίτλους του καταλόγου
  const rules = M.suffixRules();
  ok(rules.length >= 6 && rules.every((r) => r.status === 'provisional' && /τίτλοι καταλόγου/.test(r.source)), 'Ν19. κάθε κανόνας κατάληξης έχει πηγή και σημειώνεται «προσωρινός» (τίτλοι του καταλόγου, όχι επίσημος κανόνας κατασκευαστή)', JSON.stringify(rules.map((r) => [r.brand, r.ending, r.status])));
  const gE = { name: 'ΟΠΛΟΚΙΒΩΤΙΟ GRIFFON GE.250 - 3 ΤΥΦΕΚΙΩΝ', brand: 'GRIFFON', sku: 'GE.250.E' };
  const g = sc(gE, Object.assign({}, gE, { sku: 'GE.250.K' }));
  ok(/προσωρινός κανόνας/.test(g.why) && g.match !== 'exact', 'Ν20. ο λόγος λέει ότι ο κανόνας είναι προσωρινός (από τίτλους του καταλόγου) — και ποτέ «ίδιο»', g.why);
  const vx = sc({ name: 'ΣΚΟΠΕΥΤΙΚΟ VORTEX CROSSFIRE RED DOT', brand: 'VORTEX', sku: 'CF-RD2-T' }, { name: 'ΣΚΟΠΕΥΤΙΚΟ VORTEX CROSSFIRE RED DOT', brand: 'VORTEX', sku: 'CF-RD2' });
  ok(vx.match !== 'exact' && /προσωρινός κανόνας/.test(vx.why), 'Ν21. VORTEX -T (προσωρινά TAN): οικογένεια, ποτέ ίδιο, με τη σημείωση «προσωρινός»', vx.why);
  ok(sc({ name: 'ΣΚΟΠΕΥΤΙΚΟ ACME CROSSFIRE RED DOT', brand: 'ACME', sku: 'CF-RD2-T' }, { name: 'ΣΚΟΠΕΥΤΙΚΟ ACME CROSSFIRE RED DOT', brand: 'ACME', sku: 'CF-RD2' }).variant === 'unknown', 'Ν22. ο κανόνας είναι ΜΟΝΟ της μάρκας του: το ίδιο -T σε άλλη μάρκα = άγνωστο (ανθρώπινος έλεγχος)');
  ok(M.descEvidence('x'.repeat(50)) === '' && M.descEvidence('Fine knife. The nylon sheath is included. Code 0479/SW/CIV.') === 'The nylon sheath is included. Code 0479/SW/CIV.', 'Ν23. από την περιγραφή κρατιούνται μόνο οι προτάσεις που διαβάζει η αντιστοίχιση (κωδικός, θήκη)', M.descEvidence('Fine knife. The nylon sheath is included. Code 0479/SW/CIV.'));
}

(async () => {
  section('Κωδικοί Ι. Ολόκληρη η διαδρομή: σελίδα → extract.fromUrl() → codefind.lookUp() → απόφαση (MISERICORDIA)');
  {
    // τοπικός server, μία διεύθυνση 127.0.0.x ανά «κατάστημα» (ανεξάρτητα καταστήματα) · καμία πραγματική σελίδα
    process.env.SFK_ALLOW_PRIVATE = '1';
    const http = require('http'), X = require('../lib/extract'), CF = require('../lib/codefind');
    const PG = require('./fixtures/codes-pages');
    const srv = http.createServer((q, s) => { const k = q.url.split('/')[1]; if (!PG[k]) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); s.end(PG[k]); });
    await new Promise((r) => srv.listen(0, '0.0.0.0', r));
    const keys = Object.keys(PG), urlOf = (k) => `http://127.0.0.${2 + keys.indexOf(k)}:${srv.address().port}/${k}`;
    const read = {};
    for (const k of keys) read[k] = await X.fromUrl(urlOf(k));
    // α. ο extractor: τι φτάνει από τη σελίδα
    ok(read.maker.mpn === '04.1000.0479' && read.maker.variants.map((v) => v.color).join() === 'Black,Desert', 'Ι1. κατασκευαστής: ο κωδικός μοντέλου 04.1000.0479 και οι παραλλαγές BLACK / DESERT διαβάζονται', JSON.stringify([read.maker.mpn, read.maker.variants]));
    ok(/nylon sheath \(included\)/.test(read.maker.descText) && /Kydex sheath is sold separately/.test(read.maker.descText), 'Ι2. … και η περιγραφή (νάιλον θήκη μέσα, Kydex χωριστά)', read.maker.descText);
    ok(read.shopBlack.sku === '0479/BLK/CIV' && read.shopDesert.sku === '0479/SW/D' && /0479\/BLK\/CIV/.test(read.descOnly.descText) && !read.descOnly.sku, 'Ι3. κωδικοί καταστημάτων από το πεδίο τους · ο κωδικός μόνο μέσα στην περιγραφή μένει στο κείμενο');
    // β. η απόφαση για κάθε σελίδα
    const run = async (n, it0) => {
      const it = Object.assign({ k: 'sf:9' + n, ean: '', price: 240, needs: ['sku', 'images', 'price', 'ean'] }, it0);
      const io = { own: new Set(), act: () => {}, limits: { gate: false },
        search: async () => { const r = keys.map((k) => ({ url: urlOf(k), title: k })); r.engines = [{ id: 'ddg', state: 'ok', n: r.length }]; return r; },
        page: (u, o) => X.fromUrl(u, o) };
      const r = await CF.lookUp(it, io);
      const out = {};
      for (const p of r.trace.pages) out[String(p.url).split('/').pop()] = { o: p.outcome, why: p.why || '' };
      Object.defineProperty(out, '$r', { value: r, enumerable: false });
      return out;
    };
    const showP = (o) => o ? `${o.o} · ${String(o.why).slice(0, 110)}` : 'δεν άνοιξε';
    const now = await run(1, OURS_NOW), clean = await run(2, OURS_CLEAN), sheath = await run(3, OURS_CLEAN_SHEATH);
    ok(clean.shopDesert && clean.shopDesert.o === 'family', 'Ι4. καθαρός τίτλος BLACK ⇄ κατάστημα DESERT 0479/SW/D: ίδιο μοντέλο, άλλη παραλλαγή (από το χρώμα)', showP(clean.shopDesert));
    ok(clean.shopBundle && clean.shopBundle.o !== 'same', 'Ι5. σκέτο μαχαίρι ⇄ «+ Kydex sheath»: ποτέ «ίδιο»', showP(clean.shopBundle));
    ok(clean.accessory && clean.accessory.o !== 'same', 'Ι6. μαχαίρι ⇄ η θήκη Kydex ως αξεσουάρ: ποτέ «ίδιο»', showP(clean.accessory));
    // στόχοι: ό,τι η διαδρομή κάνει λάθος σήμερα
    ok(['maker', 'shopBlack', 'shopDesert'].every((k) => now[k] && now[k].o !== 'other'), 'Ι7. τίτλος με τον κωδικό: οι σελίδες του ίδιου μοντέλου ΔΕΝ είναι «άλλο προϊόν» (σήμερα: όλες «άλλο»)', JSON.stringify(now));
    const code = await run(5, OURS_CODE);
    ok(code.shopBlack && code.shopBlack.o !== 'same' && /κατάληξη/.test(code.shopBlack.why), 'Ι8. τίτλος με 0479/SW/Civ (SKU C218047901) ⇄ BLACK 0479/BLK/CIV: όχι «ίδιο» — ίδια βάση, άλλη κατάληξη (παραλλαγή άγνωστη)', showP(code.shopBlack));
    ok(clean.shopBlack && clean.shopBlack.o === 'same', 'Ι8β. καθαρός τίτλος BLACK ⇄ BLACK 0479/BLK/CIV: «ίδιο» από μάρκα + μοντέλο + χρώμα (ο κωδικός πηγής τους δεν συγκρούεται με το C218047901)', showP(clean.shopBlack));
    ok(clean.maker && !/άλλος κωδικός/.test(clean.maker.why) && ['same', 'family'].includes(clean.maker.o), 'Ι9. σελίδα κατασκευαστή: ο κωδικός μοντέλου 04.1000.0479 δεν είναι «άλλος κωδικός» και η παραλλαγή BLACK της σελίδας αναγνωρίζεται (σήμερα: «παρόμοιο, άλλος κωδικός»)', showP(clean.maker));
    ok(sheath.maker && sheath.maker.o !== 'similar' && sheath.shopBlack && !/«με …»/.test(sheath.shopBlack.why), 'Ι10. «… ΜΕ ΘΗΚΗ» ⇄ σελίδες που γράφουν «nylon sheath included»: η θήκη δεν απορρίπτει (σήμερα: όλες «παρόμοιο» λόγω «με …»)', JSON.stringify(sheath));
    ok(sheath.shopBundle && sheath.shopBundle.o !== 'same' && /kydex|πρόσθετ|πακέτο/i.test(sheath.shopBundle.why), 'Ι11. «ΜΕ ΘΗΚΗ» (κανονική) ⇄ «+ Kydex»: όχι ίδιο, ο λόγος αναφέρει το KYDEX (σήμερα ως «κι άλλες λέξεις» — το package=extra είναι το συμβόλαιο Ε6)', showP(sheath.shopBundle));
    ok(clean.accessory && clean.accessory.o === 'other', 'Ι12. μαχαίρι ⇄ θήκη Kydex (αξεσουάρ): «άλλο προϊόν», όχι «παρόμοιο»', showP(clean.accessory));
    // (7/12 στάδιο 2) η σελίδα γράφει στην περιγραφή 0479/BLK/CIV: με το δικό μας 0479/SW/Civ = ίδια βάση, άλλη κατάληξη →
    // ΟΧΙ «ίδιο» (όπως η Ι8 για τον ίδιο κωδικό στο πεδίο)· με 0479/BLK/CIV (Ι14) = ίδιο από τον κωδικό της περιγραφής
    ok(code.descOnly && code.descOnly.o !== 'same' && /περιγραφ/.test(code.descOnly.why), 'Ι13. σελίδα με «Black» και κωδικό 0479/BLK/CIV μόνο στην περιγραφή ⇄ τίτλος μας με 0479/SW/Civ: όχι «ίδιο», ο λόγος λέει ότι ο άλλος κωδικός βρέθηκε στην περιγραφή', showP(code.descOnly));
    ok(code.descSame && code.descSame.o === 'same' && /περιγραφ/.test(code.descSame.why), 'Ι14. σελίδα με 0479/SW/CIV στην περιγραφή ⇄ τίτλος μας με 0479/SW/Civ: «ίδιο», και η απόφαση λέει ότι ο κωδικός βρέθηκε στην περιγραφή τους', showP(code.descSame));
    ok(code.descLong && code.descLong.o === 'same' && /περιγραφ/.test(code.descLong.why), 'Ι14β. … και όταν ο κωδικός είναι μετά από 3.000 χαρακτήρες περιγραφής', showP(code.descLong));
    const fixed = await run(4, OURS_FIXED);
    ok(fixed.shopBlack && fixed.shopBlack.o === 'same' && fixed.shopDesert && fixed.shopDesert.o === 'family' && fixed.maker && fixed.maker.o === 'same' && fixed.accessory && fixed.accessory.o === 'other', 'Ι15. με 0479/BLK/CIV + MPN: BLACK ίδιο · DESERT οικογένεια · κατασκευαστής ίδιο (παραλλαγή BLACK) · θήκη Kydex άλλο προϊόν', JSON.stringify(fixed));
    // (8/12) «Γιατί;» = η απόφαση της έρευνας: εύρημα → (υπολογιστής → κεντρικό: cleanResearch) → προσφορά (webOffer) →
    //  ό,τι διαβάζει το /api/identity/match (explainOffer) — ίδια απόφαση, ίδιο μοντέλο/παραλλαγή/περιεχόμενο/απόδειξη κωδικού
    const JT = require('../lib/jobtypes');
    const why = [];
    for (const [it, res] of [[OURS_NOW, now], [OURS_CLEAN, clean], [OURS_CLEAN_SHEATH, sheath], [OURS_CODE, code], [OURS_FIXED, fixed]]) {
      const kept = JT.cleanResearch(res.$r);
      for (const h of kept.hits) {
        const offer = Object.assign({ web: true }, M.webOffer(h, h.at));
        const e = I.explainOffer(it, offer);
        why.push({ our: it.name.slice(-20), page: String(h.url).split('/').pop(), match: e.match, research: h.finalDecision && h.finalDecision.match, raw: h.rawMatch && h.rawMatch.match, src: h.finalDecision && h.finalDecision.source, same: e.sameAsResearch, differs: e.differs, desc: (h.desc || '').length, variant: e.variant, proof: e.codeProof });
      }
    }
    ok(why.length >= 8 && why.every((x) => x.research && x.raw && x.src), 'Ι16. κάθε εύρημα κρατά ΚΑΙ την απάντηση των κανόνων (rawMatch) ΚΑΙ την τελική απόφαση της έρευνας με την πηγή της (finalDecision) ως το κεντρικό', JSON.stringify(why.map((x) => [x.page, x.raw, x.research, x.src])));
    ok(why.every((x) => x.same === true), 'Ι17. «Γιατί;» (explainOffer πάνω στην αποθηκευμένη προσφορά) = η ίδια απόφαση και τεκμηρίωση με την έρευνα, για ΚΑΘΕ εύρημα', JSON.stringify(why.filter((x) => !x.same)));
    ok(why.every((x) => x.desc <= 1500) && why.some((x) => x.page === 'descLong' && x.desc > 0 && x.desc < 200), 'Ι18. από την περιγραφή κρατιούνται μόνο οι προτάσεις που διαβάζει η αντιστοίχιση (≤1.500 χαρακτήρες) — η μεγάλη σελίδα δίνει λίγες δεκάδες', JSON.stringify(why.map((x) => [x.page, x.desc])));
    const dl = why.find((x) => x.page === 'descSame' && /0479\/SW\/Civ/.test(OURS_CODE.name));
    ok(!!dl && dl.match === 'exact', 'Ι19. «Γιατί;» για τη σελίδα με τον κωδικό μόνο στην περιγραφή: «ίδιο» — όπως η έρευνα (παλιά: χωρίς την περιγραφή, άλλη απάντηση)', JSON.stringify(dl));
    // χωρίς τα στοιχεία της σελίδας (όπως το παλιό route): η απάντηση ΔΕΝ είναι πάντα η ίδια — γι' αυτό κρατιούνται
    const bare = why.find((x) => x.page === 'descSame');
    const h0 = JT.cleanResearch(code.$r).hits.find((h) => /descSame/.test(h.url));
    const old = I.explainMatch(OURS_CODE, { name: h0.name, brand: h0.brand, sku: h0.code, mpn: h0.mpn, price: h0.price });
    ok(bare && bare.proof && bare.proof.where === 'περιγραφή' && !old.codeProof, 'Ι20. … με τα πεδία που περνούσε το παλιό route (χωρίς περιγραφή/πηγή): χάνεται η απόδειξη κωδικού της έρευνας — η διόρθωση χρειάζεται', `παλιό ${old.match}/${JSON.stringify(old.codeProof)} · νέο ${bare && bare.match}/${JSON.stringify(bare && bare.proof)}`);
    srv.close();
  }

  section('Κωδικοί Ξ. Τελική απόφαση της έρευνας ⇄ «Γιατί;» (8/12): μέγεθος, παραλλαγή από SKU / EAN, AI');
  {
    // ΚΑΘΕ περίπτωση: σελίδα → extract.fromUrl() → codefind.lookUp() → (υπολογιστής → κεντρικό) cleanResearch → webOffer →
    // explainOffer (ό,τι δείχνει το /api/identity/match). Αποδεικνύεται ότι τα στοιχεία που φτάνουν στο «Γιατί;» εξηγούν
    // την ΤΕΛΙΚΗ απόφαση της έρευνας — όχι μόνο την απάντηση των κανόνων.
    process.env.SFK_ALLOW_PRIVATE = '1';
    const http = require('http'), X = require('../lib/extract'), CF = require('../lib/codefind'), JT = require('../lib/jobtypes');
    const { pages: PV, EAN } = require('./fixtures/variant-pages');
    const srv = http.createServer((q, s) => { const k = q.url.split('/')[1]; if (!PV[k]) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); s.end(PV[k]); });
    await new Promise((r) => srv.listen(0, '0.0.0.0', r));
    const keys = Object.keys(PV), urlOf = (k) => `http://127.0.0.${20 + keys.indexOf(k)}:${srv.address().port}/${k}`;
    const look = async (n, it0, only, judge) => {
      const it = Object.assign({ k: 'sf:8' + n, ean: '', price: 100, needs: ['sku', 'images', 'price', 'ean'] }, it0);
      const io = { own: new Set(), act: () => {}, limits: { gate: false }, ...(judge ? { judge } : {}),
        search: async () => { const r = only.map((k) => ({ url: urlOf(k), title: k })); r.engines = [{ id: 'ddg', state: 'ok', n: r.length }]; return r; },
        page: (u, o) => X.fromUrl(u, o) };
      const r = JT.cleanResearch(await CF.lookUp(it, io)); // ό,τι φτάνει στο κεντρικό
      const pageOf = (k) => (r.trace.pages || []).find((p) => String(p.url).endsWith('/' + k));
      const hitOf = (k) => r.hits.find((h) => String(h.url).endsWith('/' + k));
      const why = (k) => { const h = hitOf(k); return h ? I.explainOffer(it, Object.assign({ web: true }, M.webOffer(h, h.at))) : null; };
      return { it, r, pageOf, hitOf, why };
    };
    const ITEM = (sku, extra) => Object.assign({ name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', brand: '5.11', sku }, extra || {});
    const shortF = (d) => d ? `${d.match} · model=${d.model} variant=${d.variant} size=${d.size || '—'} · πηγή=${d.source}${d.codeProof ? ' · απόδειξη ' + d.codeProof.kind + ' ' + d.codeProof.code : ''}` : '—';

    // 1. ίδια βάση κωδικού, άλλο μέγεθος (L ⇄ XL) — και το ίδιο μέγεθος
    const a = await look(1, ITEM('74369-019-L'), ['sizeXL', 'sizeL']);
    const pxl = a.pageOf('sizeXL');
    ok(pxl && pxl.outcome === 'family' && pxl.finalDecision.match === 'family' && pxl.finalDecision.size === 'different' && pxl.finalDecision.variant === 'different' && !a.hitOf('sizeXL'), 'Ξ1. 74369-019-L ⇄ σελίδα 74369-019-XL: τελική απόφαση οικογένεια, μέγεθος άλλο — δεν κρατιέται ως «ίδιο» (δεν φτάνει ποτέ στο «Γιατί;» ως ίδιο)', shortF(pxl && pxl.finalDecision));
    const wl = a.why('sizeL');
    ok(wl && wl.match === 'exact' && wl.size === 'same' && wl.sameAsResearch && wl.research.final.size === 'same', 'Ξ2. … ⇄ σελίδα 74369-019-L: «ίδιο», μέγεθος ίδιο — το «Γιατί;» δίνει την ίδια απόφαση με την τελική της έρευνας', wl && `${wl.match} size=${wl.size} · τελική ${shortF(wl.research.final)}`);

    // 2. επιλεγμένη παραλλαγή από το SKU της — σελίδα με πολλά μεγέθη και χρώματα
    const b = await look(2, ITEM('74369-019-L'), ['multi']);
    const hb = b.hitOf('multi'), wb = b.why('multi');
    ok(hb && hb.finalDecision.match === 'exact' && hb.finalDecision.source === 'variant-sku' && hb.finalDecision.selected.sku === '74369-019-L', 'Ξ3. σελίδα 3 παραλλαγών (Black L/XL, Khaki L): τελική απόφαση «ίδιο» από τον κωδικό της παραλλαγής Black L', shortF(hb && hb.finalDecision));
    ok(hb && hb.pageVariants.length === 3 && hb.pageVariants.every((v) => v.colour && v.size && v.sku && v.ean) && hb.pageVariants.filter((v) => v.sel).length === 1 && hb.pageVariants.find((v) => v.sel).ean === EAN.blackL, 'Ξ4. … ΟΛΕΣ οι παραλλαγές φτάνουν στο κεντρικό με χρώμα, μέγεθος, κωδικό και EAN — μία σημειωμένη ως η επιλεγμένη', JSON.stringify(hb && hb.pageVariants));
    ok(hb && hb.pageSku === '74369' && hb.selSku === '74369-019-L' && hb.selEan === EAN.blackL, 'Ξ5. … ο κωδικός της σελίδας (74369) μένει χωριστά από τον κωδικό της επιλεγμένης παραλλαγής (74369-019-L)', hb && `pageSku=${hb.pageSku} selSku=${hb.selSku} selEan=${hb.selEan}`);
    ok(hb && hb.rawMatch.match !== 'exact' && wb && !wb.sameAsResearch && wb.engineVsFinal.includes('match') && wb.finalBy.source === 'variant-sku' && wb.finalBy.confirmed && /74369-019-L/.test(wb.finalBy.text), 'Ξ6. απόφαση που άλλαξε από τον κωδικό παραλλαγής: οι κανόνες έλεγαν «' + (hb && hb.rawMatch.match) + '», η έρευνα «ίδιο» — το «Γιατί;» ΔΕΝ λέει «ίδια απόφαση», λέει ποιο βήμα αποφάσισε και ξαναβρίσκει την απόδειξη', wb && JSON.stringify({ same: wb.sameAsResearch, differs: wb.differs, finalBy: wb.finalBy }));

    // 3. επιλεγμένη παραλλαγή από EAN (ο δικός μας κωδικός άσχετος με της σελίδας)
    const c = await look(3, ITEM('C5110002', { name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ XL', ean: EAN.blackXL }), ['multi']);
    const hc = c.hitOf('multi'), wc = c.why('multi');
    ok(hc && hc.finalDecision.source === 'ean' && hc.finalDecision.match === 'exact' && hc.finalDecision.selected.size === 'XL' && hc.finalDecision.codeProof.kind === 'ean', 'Ξ7. ίδιο EAN με την παραλλαγή Black XL: τελική απόφαση «ίδιο» από το EAN, επιλεγμένη η Black XL', shortF(hc && hc.finalDecision));
    ok(hc && hc.pageVariants.filter((v) => v.sel).map((v) => v.sku).join() === '74369-019-XL' && hc.selEan === EAN.blackXL, 'Ξ8. … η επιλεγμένη παραλλαγή (κωδικός 74369-019-XL, EAN) φτάνει στο «Γιατί;»', hc && JSON.stringify(hc.pageVariants.filter((v) => v.sel)));
    ok(wc && wc.finalBy.source === 'ean' && wc.finalBy.confirmed && hc.rawMatch.match !== 'exact' && wc.sameAsResearch === false && wc.engineVsFinal.includes('match') && /Black XL/.test(hc.finalDecision.why), 'Ξ9. … το «Γιατί;» ξαναβρίσκει το EAN στη σελίδα, και δεν λέει «ίδια απόφαση» όταν οι κανόνες έλεγαν άλλο', wc && JSON.stringify({ raw: hc.rawMatch.match, same: wc.sameAsResearch, finalBy: wc.finalBy }));

    // 4. απόφαση που αλλάζει από το AI: οι κανόνες «ίδιο», το AI «άλλη παραλλαγή» → οικογένεια, και δεν κρατιέται
    let asked = 0;
    const judgeNo = async () => { asked++; return { verdict: 'family', reason: 'άλλη γραμμή του μοντέλου', by: 'test' }; };
    const d = await look(4, ITEM('74369-019'), ['aiPage'], judgeNo);
    const pd = d.pageOf('aiPage');
    ok(asked === 1 && pd && pd.rawMatch.match === 'exact' && pd.finalDecision.match === 'family' && pd.finalDecision.source === 'ai' && pd.finalDecision.steps.join('>') === 'market>ai' && !d.hitOf('aiPage'), 'Ξ10. οι κανόνες «ίδιο», το AI «οικογένεια»: τελική απόφαση οικογένεια με πηγή το AI (βήματα market>ai) — ποτέ «ίδιο» στις προσφορές', pd && `κανόνες ${pd.rawMatch.match} → ${shortF(pd.finalDecision)}`);
    const judgeYes = async () => ({ verdict: 'exact', reason: 'ίδιο', by: 'test' });
    const e = await look(5, ITEM('74369-019'), ['aiPage'], judgeYes);
    const we = e.why('aiPage');
    const judgeUnsure = async () => ({ verdict: 'similar', reason: 'δεν είμαι σίγουρο', by: 'test' });
    const u = await look(6, ITEM('74369-019'), ['aiPage'], judgeUnsure);
    const pu = u.pageOf('aiPage');
    ok(pu && pu.rawMatch.match === 'exact' && pu.finalDecision.match === 'similar' && pu.finalDecision.source === 'ai' && !u.hitOf('aiPage'), 'Ξ11β. το AI «αβέβαιο» αλλάζει την τελική απόφαση — η απάντηση των κανόνων (rawMatch) μένει αυτή που έδωσε το market.score («ίδιο»)', pu && `raw ${pu.rawMatch.match} → ${shortF(pu.finalDecision)}`);
    ok(we && e.hitOf('aiPage').finalDecision.source === 'market' && we.sameAsResearch && we.rulesSameAsThen, 'Ξ11. το AI συμφωνεί: η απόφαση μένει των κανόνων (το AI μόνο του δεν κάνει «ίδιο») — «Γιατί;» = ίδια απόφαση', we && JSON.stringify({ same: we.sameAsResearch, finalBy: we.finalBy }));
    srv.close();

    // 5. sameAsResearch και μέγεθος (μονάδα: η αποθηκευμένη τελική απόφαση ⇄ η σημερινή εξήγηση)
    const ours = ITEM('74369-019-L');
    const off = { web: true, codeFrom: 'shop:x.example', name: '5.11 Stryke Pant Black', brand: '5.11', pageSku: '74369-019-L', price: 100, url: 'https://x.example/p' };
    const cur = I.explainMatch(ours, I.offerAsPage(off));
    const fin = (size) => ({ match: cur.match, model: cur.model, variant: cur.variant, package: cur.package, size, codeProof: cur.codeProof, why: '', source: 'market', steps: ['market'] });
    const withF = (size) => I.explainOffer(ours, Object.assign({}, off, { rawMatch: fin(size), finalDecision: fin(size) }));
    ok(cur.size === 'same', 'Ξ12. (σημερινή εξήγηση: μέγεθος ίδιο)', cur.size);
    const s1 = withF('different');
    ok(s1.sameAsResearch === false && s1.differs.includes('size'), 'Ξ13. έρευνα size=different, σήμερα size=same → sameAsResearch=false (το μέγεθος συγκρίνεται)', JSON.stringify(s1.differs));
    ok(withF('same').sameAsResearch === true, 'Ξ14. έρευνα size=same, σήμερα size=same → sameAsResearch=true');
    const s3 = withF('unknown');
    ok(s3.sameAsResearch === false && s3.differs.includes('size'), 'Ξ15. έρευνα size=unknown, σήμερα size=same → όχι «ίδια» (καμία ψεύτικη βεβαιότητα)', JSON.stringify(s3.differs));
    const off2 = Object.assign({}, off, { pageSku: '74369-019' });
    const cur2 = I.explainMatch(ours, I.offerAsPage(off2));
    const s4 = I.explainOffer(ours, Object.assign({}, off2, { finalDecision: { match: cur2.match, model: cur2.model, variant: cur2.variant, package: cur2.package, size: 'same', codeProof: cur2.codeProof, source: 'market' } }));
    ok(cur2.size === 'unknown' && s4.sameAsResearch === false && s4.differs.includes('size'), 'Ξ16. σήμερα size=unknown (μέγεθος μόνο στη μία πλευρά), έρευνα size=same → όχι «ίδια»', `σήμερα ${cur2.size} · ${JSON.stringify(s4.differs)}`);
    const s5 = I.explainOffer(ours, Object.assign({}, off2, { finalDecision: { match: cur2.match, model: cur2.model, variant: cur2.variant, package: cur2.package, size: '', codeProof: cur2.codeProof, source: 'market' } }));
    ok(s5.sameAsResearch === true, 'Ξ17. «άγνωστο» και «δεν κρίθηκε» είναι το ίδιο (και τα δύο: όχι επιβεβαιωμένο)', JSON.stringify(s5.differs));
    ok(I.explainOffer(ours, off).research === null, 'Ξ18. παλιά προσφορά χωρίς αποθηκευμένη απόφαση: «Γιατί;» όπως πριν, χωρίς σύγκριση');
  }

  section('Κωδικοί Ο. Ίδιος κωδικός / EAN δεν κρύβει γνωστή αντίφαση · καμία αυθαίρετη παραλλαγή (8/12)');
  {
    const CF = require('../lib/codefind'), JT = require('../lib/jobtypes');
    const E = { a: '5200000000016', b: '5200000000023', c: '5200000000030' };
    // πραγματικό ζεύγος καταλόγων: ΕΝΑΣ κωδικός K20007 σε δύο χρώματα
    const k = M.score({ name: 'ΦΟΡΕΑΣ PLATE CARRIER PENTAGON MILON VEST MK2 COYOTE', brand: 'PENTAGON', sku: 'K20007' }, { name: 'ΦΟΡΕΑΣ PLATE CARRIER PENTAGON MILON VEST MK2 ΜΑΥΡΟΣ', brand: 'PENTAGON', sku: 'K20007' });
    ok(k.match !== 'exact' && k.conflict === 'code-variant' && k.model === 'same' && k.variant === 'unknown', 'Ο1. ίδιος ολόκληρος κωδικός K20007, τίτλοι COYOTE ⇄ ΜΑΥΡΟΣ: αντίφαση (ποτέ «ίδιο»), μοντέλο ίδιο, παραλλαγή άγνωστη', `${k.match} ${k.conflict} ${k.why}`);
    const P = { name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ L', brand: '5.11', ean: E.a };
    const e1 = M.score(P, { name: '5.11 Stryke Pant Black XL', brand: '5.11', ean: E.a }), e2 = M.score(P, { name: '5.11 Stryke Pant Black (S - 3XL)', brand: '5.11', ean: E.a });
    ok(e1.match !== 'exact' && e1.conflict === 'ean-variant' && e2.match === 'exact', 'Ο2. ίδιο EAN, τίτλος άλλου μεγέθους (L ⇄ XL): αντίφαση · ίδιο EAN με εύρος μεγεθών (S - 3XL): ίδιο', `${e1.match}/${e1.conflict} · ${e2.match}`);
    const g = M.score({ name: 'ΦΟΡΕΑΣ PENTAGON MILON VEST MK2 ΜΑΥΡΟΣ', brand: 'PENTAGON', sku: 'K20007' }, { name: 'Pentagon Milon Vest MK3 Black', brand: 'Pentagon', sku: 'K20007' });
    ok(g.match !== 'exact' && g.conflict === 'code-variant', 'Ο3. ίδιος κωδικός, τίτλοι MK2 ⇄ MK3: αντίφαση έκδοσης', `${g.match} ${g.why}`);
    // ολόκληρη η έρευνα με σελίδες (χωρίς δίκτυο): ο δικός μας κωδικός / EAN σε μία ή πολλές παραλλαγές
    const V = (color, size, sku, ean) => ({ color, size, sku, ean, price: 100, inStock: true });
    const PAGES = {
      khaki: { name: '5.11 Stryke Pant', brand: '5.11', sku: '74369', price: 100, currency: 'EUR', variants: [V('Black', 'L', '74369-019-L', E.a), V('Khaki', 'L', '74369-055-L', E.c)] },
      two: { name: '5.11 Stryke Pant', brand: '5.11', sku: '74369', price: 100, currency: 'EUR', variants: [V('Black', 'L', '74369-019-L', E.a), V('Black', 'XL', '74369-019-XL', E.a)] },
      mixed: { name: '5.11 Stryke Pant', brand: '5.11', sku: '74369', price: 100, currency: 'EUR', variants: [V('Black', 'L', '74369-019-L', E.a), V('Khaki', 'L', '74369-055-L', E.a)] },
      helikon: { name: '5.11 Stryke Pant', brand: 'Helikon-Tex', sku: 'X1', price: 100, currency: 'EUR', variants: [V('Black', 'L', 'X1-L', E.a)] },
      many: { name: '5.11 Stryke Pant', brand: '5.11', sku: '74369', price: 100, currency: 'EUR', variants: Array.from({ length: 40 }, (_, i) => V(i === 35 ? 'Black' : 'Khaki', String(28 + i), `74369-${i}`, i === 35 ? E.b : '')) },
    };
    const look = async (n, it0, key) => {
      const it = Object.assign({ k: 'sf:9' + n, price: 100, needs: ['sku', 'images', 'price', 'ean'], brand: '5.11', sku: 'C51199' + n }, it0);
      const url = `https://shop${n}.example/${key}`;
      const io = { own: new Set(), act: () => {}, limits: { gate: false }, page: async () => JSON.parse(JSON.stringify(PAGES[key])),
        search: async () => { const r = [{ url, title: key }]; r.engines = [{ id: 'ddg', state: 'ok', n: 1 }]; return r; } };
      const r = JT.cleanResearch(await CF.lookUp(it, io));
      return { it, r, page: (r.trace.pages || []).find((p) => String(p.url) === url), hit: r.hits.find((h) => h.url === url) };
    };
    const a = await look(1, { name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', ean: E.c }, 'khaki');
    ok(!a.hit && a.page && a.page.finalDecision.conflict === 'ean-variant' && a.page.finalDecision.match !== 'exact' && a.page.finalDecision.source === 'conflict', 'Ο4. το EAN μας στην παραλλαγή KHAKI, ο τίτλος μας ΜΑΥΡΟ: αντίφαση — δεν κρατιέται ως «ίδιο»', a.page && JSON.stringify(a.page.finalDecision));
    const b = await look(2, { name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', ean: E.a }, 'two');
    ok(b.hit && b.hit.match === 'exact' && !b.hit.pageVariants.some((v) => v.sel) && b.hit.pageVariants.filter((v) => v.cand).length === 2 && !b.hit.selSku && !b.hit.selEan && b.hit.finalDecision.candidates === 2 && !b.hit.finalDecision.selected && b.hit.finalDecision.variant === 'unknown', 'Ο5. το EAN μας σε ΔΥΟ παραλλαγές (Black L, Black XL): καμία δεν επιλέγεται αυθαίρετα — και οι δύο υποψήφιες, χωρίς κωδικό/EAN «επιλεγμένης»', b.hit && JSON.stringify({ pv: b.hit.pageVariants, sel: b.hit.selSku, fin: b.hit.finalDecision }));
    const c = await look(3, { name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', ean: E.a }, 'mixed');
    ok(!c.hit && c.page && c.page.finalDecision.conflict === 'ean-variant', 'Ο6. το EAN μας σε δύο παραλλαγές, η μία άλλο χρώμα: αντίφαση — όχι «ίδιο»', c.page && JSON.stringify(c.page.finalDecision));
    const d = await look(4, { name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', ean: E.b }, 'many');
    ok(d.hit && d.hit.pageVariants.length === 30 && d.hit.pageVariants.filter((v) => v.sel).length === 1 && d.hit.pageVariants.find((v) => v.sel).sku === '74369-35' && d.hit.selSku === '74369-35' && d.hit.finalDecision.selected.sku === '74369-35', 'Ο7. σελίδα 40 παραλλαγών, η δική μας η 36η: κρατιέται μέσα στις 30, επιλεγμένη', d.hit && JSON.stringify({ n: d.hit.pageVariants.length, sel: d.hit.pageVariants.filter((v) => v.sel) }));
    // «Γιατί;»: ο κωδικός ξαναβρίσκεται μόνο ΟΛΟΚΛΗΡΟΣ (ποτέ μέρος μεγαλύτερου κωδικού)
    const ours = { name: 'ΦΟΡΕΑΣ PENTAGON MILON VEST MK2 ΜΑΥΡΟΣ', brand: 'PENTAGON', sku: 'K20007' };
    const fin = { match: 'exact', model: 'same', variant: 'same', package: 'unknown', source: 'code', sourceLabel: 'ίδιος κωδικός', steps: ['code'], why: '' };
    const offer = (name) => ({ web: true, codeFrom: 'shop:x.example', name, brand: 'Pentagon', pageSku: '', url: 'https://x.example/p', finalDecision: fin, rawMatch: fin });
    const w1 = I.explainOffer(ours, offer('Pentagon Milon Vest MK2 Black K200071')), w2 = I.explainOffer(ours, offer('Pentagon Milon Vest MK2 Black K20007'));
    ok(w1.finalBy.confirmed === false && w2.finalBy.confirmed === true, 'Ο8. «Γιατί;»: K20007 ΔΕΝ «βρίσκεται» μέσα στο K200071 · βρίσκεται ως ολόκληρη λέξη του τίτλου', `${w1.finalBy.text} · ${w2.finalBy.text}`);
    // η κεφαλίδα του «Γιατί;» = η τελική απόφαση της έρευνας (όχι η σημερινή εκτίμηση των κανόνων)
    const hb = Object.assign({ web: true }, M.webOffer(b.r.hits[0], b.r.hits[0].at));
    const wb = I.explainOffer(b.it, hb);
    ok(wb.match === b.hit.finalDecision.match && wb.variant === 'unknown' && wb.dims[0].id === 'research' && wb.rules && wb.rules.match, 'Ο9. «Γιατί;»: η απόφαση πάνω είναι της έρευνας (ίδιο, παραλλαγή άγνωστη: δύο υποψήφιες) — οι κανόνες σήμερα χωριστά', JSON.stringify({ verdict: wb.verdict, variant: wb.variant, rules: wb.rules.verdict, dim: wb.dims[0].text }));
    const wa = I.explainOffer(a.it, { web: true, codeFrom: 'shop:x.example', name: '5.11 Stryke Pant', brand: '5.11', url: 'u', finalDecision: a.page.finalDecision, rawMatch: a.page.rawMatch });
    const f = await look(5, { name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', ean: E.a }, 'helikon');
    ok(!f.hit && f.page && f.page.rawMatch.conflict === 'ean-brand' && f.page.finalDecision.conflict === 'ean-brand' && f.page.finalDecision.match !== 'exact', 'Ο11. ίδιο EAN αλλά άλλη μάρκα στο πεδίο τους (οι κανόνες: σύγκρουση): το EAN δεν την κρύβει — όχι «ίδιο»', f.page && JSON.stringify({ raw: f.page.rawMatch, fin: f.page.finalDecision }));
    ok(wa.verdict === 'conflicting' && wa.conflicts.length > 0, 'Ο10. «Γιατί;» για αντίφαση της έρευνας: «Αντιφατικά στοιχεία — θέλει έλεγχο»', wa.verdictLabel);
  }

  section('Προφίλ site (Κατανόηση Καταστημάτων)');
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
  // (στόχοι / συμβόλαια σε αναμονή: χωριστή γραμμή, ΔΕΝ μετρούν στο αποτέλεσμα μέχρι την υλοποίηση)
  console.log('\nΚωδικοί σε αναμονή υλοποίησης: ' + Object.entries(pend).map(([k, [p, f]]) => `${k} ${p} έτοιμα / ${f} σε αναμονή`).join(' · '));
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('  FAIL εξαίρεση: ' + (e.stack || e)); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
