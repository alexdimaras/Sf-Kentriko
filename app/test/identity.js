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
// νάιλον θήκη μέσα, Kydex χωριστά · καταστήματα: BLACK 0479/BLK/CIV, DESERT 0479/SW/D · δικό μας [πραγμ.] 0479/SW/Civ.
const pend = { 'ΣΤΟΧΟΣ': [0, 0], 'ΣΥΜΒΟΛΑΙΟ': [0, 0] };
function want(kind, cond, name, detail) {
  pend[kind][cond ? 0 : 1]++;
  console.log((cond ? '  ΕΤΟΙΜΟ   ' : '  ΑΝΑΜΟΝΗ ') + `[${kind}] ` + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const sc = (ours, theirs) => M.score(ours, theirs) || {};
const showS = (r) => `match=${r.match}${r.how ? '/' + r.how : ''}${r.model ? ' model=' + r.model : ''}${r.variant ? ' variant=' + r.variant : ''}${r.package ? ' package=' + r.package : ''}${r.conflict ? ' conflict=' + r.conflict : ''}${r.why ? ' · ' + r.why : ''}`;
const checks = require('../lib/checks');
const ER = 'EXTREMA RATIO';
// (7/12, πραγματικός κατάλογος: το SKU του sf/st 255180 είναι C218047901 και το 0479/SW/Civ υπάρχει ΜΟΝΟ στον τίτλο.
//  Οι ενότητες Α–Ζ εξετάζουν τη ΛΟΓΙΚΗ με το 0479/SW/Civ στο πεδίο κωδικού [υποθ.]· η ενότητα Κ τα πραγματικά πεδία.)
const OURS_NOW = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK 0479/SW/Civ ΜΕ ΘΗΚΗ', brand: ER, sku: '0479/SW/Civ' }; // [πραγμ. τίτλος, υποθ. SKU]
const OURS_CLEAN = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK', brand: ER, sku: '0479/SW/Civ' };
const OURS_CLEAN_SHEATH = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK ΜΕ ΘΗΚΗ', brand: ER, sku: '0479/SW/Civ' };
const OURS_FIXED = { name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK', brand: ER, sku: '0479/BLK/CIV', mpn: '04.1000.0479' };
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
  want('ΣΤΟΧΟΣ', r.match !== 'none', 'Α1. «…BLACK 0479/SW/Civ ΜΕ ΘΗΚΗ» ⇄ «Misericordia Black» χωρίς κωδικό: όχι «κανένα ταίριασμα» μόνο επειδή λείπει ο κωδικός μας', showS(r));
  want('ΣΥΜΒΟΛΑΙΟ', r.model === 'same' && ['same', 'unknown'].includes(r.variant), 'Α2. … μοντέλο ίδιο, παραλλαγή ίδια ή άγνωστη — ποτέ «άλλη» χωρίς λόγο', showS(r));
  want('ΣΤΟΧΟΣ', !M.features(OURS_NOW).keys.includes('0479SWCIV'), 'Α3. το 0479/SW/Civ δεν είναι λέξη μοντέλου', JSON.stringify(M.features(OURS_NOW).keys));
  const plan = require('../lib/codefind').planOf({ k: 'sf:1', ...OURS_NOW });
  const glued = plan.filter((x) => /MISERICORDIA[^"]*0479SWCIV/i.test(x.q)).map((x) => x.q);
  want('ΣΤΟΧΟΣ', glued.length === 0, 'Α4. τα ερωτήματα αναζήτησης δεν κολλούν τον κωδικό στις λέξεις μοντέλου', JSON.stringify(glued));
  want('ΣΤΟΧΟΣ', plan.some((x) => /^"?EXTREMA RATIO MISERICORDIA"?( black)?$/i.test(x.q.trim())), 'Α5. υπάρχει ερώτημα μόνο με μάρκα + μοντέλο', JSON.stringify(plan.map((x) => x.q)));
  // το ίδιο πρόβλημα σε άλλες μάρκες / μορφές κωδικού
  const mag = { name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 M800297 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'M800297' };
  const rm = sc(mag, { name: 'Magnum Cobra 8.0 Black', brand: 'Magnum' });
  want('ΣΤΟΧΟΣ', rm.match === 'exact', 'Α6. MAGNUM «… COBRA 8.0 M800297 ΜΑΥΡΑ» ⇄ «Magnum Cobra 8.0 Black»: ίδιο (ο κωδικός μας δεν ζητείται στον τίτλο τους) [συνθ.]', showS(rm));
  ok(sc({ name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'M800297' }, { name: 'Magnum Cobra 8.0 Black', brand: 'Magnum' }).match === 'exact', 'Α7. … με καθαρό τίτλο ήδη ίδιο (ο κανόνας δεν «κόβει» τα σωστά)');
  const hk = sc({ name: 'ΜΠΛΟΥΖΑ HELIKON-TEX RANGE BL-BRG-PO-01 ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'BL-BRG-PO-01' }, { name: 'Helikon-Tex Range Hoodie Black', brand: 'Helikon-Tex' });
  want('ΣΤΟΧΟΣ', hk.match !== 'none', 'Α8. HELIKON «… RANGE BL-BRG-PO-01 ΜΑΥΡΗ» ⇄ «Range Hoodie Black»: όχι none λόγω του κωδικού στον τίτλο [συνθ.]', showS(hk));
  ok(M.features(OURS_NOW) && OURS_NOW.sku === '0479/SW/Civ', 'Α9. το SKU του προϊόντος μένει ακριβώς όπως είναι (κανένας καθαρισμός δεδομένων)');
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
  ok((checks.codesInTitle(OURS_NOW.name, OURS_NOW) || []).includes('0479/SW/Civ'), 'Β7. … ενώ το 0479/SW/Civ το βλέπει');
}

section('Κωδικοί Γ. Κωδικοί πηγών ≠ κωδικός κατασκευαστή · μοντέλο ≠ παραλλαγή · σύγκρουση = ποτέ exact');
{
  const a = sc(OURS_NOW, P_BLACK_SRC);
  want('ΣΤΟΧΟΣ', a.match !== 'exact' && a.match !== 'none', 'Γ1. δικό μας 0479/SW/Civ ⇄ BLACK 0479/BLK/CIV: ούτε ίδιο ούτε «κανένα» (το μοντέλο είναι ίδιο)', showS(a));
  const a2 = sc(OURS_CLEAN, P_BLACK_SRC);
  want('ΣΤΟΧΟΣ', a2.match !== 'exact', 'Γ2. ΚΑΙ με καθαρό τίτλο (SKU 0479/SW/Civ κρατημένο) ⇄ BLACK 0479/BLK/CIV: όχι ίδιο (σήμερα: ίδιο — σιωπηλή ταύτιση)', showS(a2));
  want('ΣΥΜΒΟΛΑΙΟ', a2.model === 'same' && a2.variant === 'unknown' && a2.conflict === 'code', 'Γ3. … μοντέλο ίδιο, παραλλαγή άγνωστη, σύγκρουση κωδικού δηλωμένη', showS(a2));
  const b = sc(OURS_NOW, P_DESERT_SRC);
  want('ΣΤΟΧΟΣ', b.match !== 'exact' && b.match !== 'none', 'Γ4. δικό μας 0479/SW/Civ ⇄ DESERT 0479/SW/D: ούτε ίδιο ούτε «κανένα»', showS(b));
  const b2 = sc(OURS_CLEAN, P_DESERT_SRC);
  ok(b2.match !== 'exact', 'Γ5. καθαρός τίτλος BLACK ⇄ DESERT 0479/SW/D: όχι ίδιο (άλλο χρώμα)', showS(b2));
  want('ΣΥΜΒΟΛΑΙΟ', b2.model === 'same' && b2.variant === 'different', 'Γ6. … ίδιο μοντέλο, άλλη παραλλαγή — από το χρώμα, όχι από ουρά κωδικού άγνωστης σύνταξης', showS(b2));
  const d = sc(OURS_NOW, P_SAME_SKU);
  ok(d.match === 'exact', 'Γ7. σελίδα με τον ίδιο ακριβώς κωδικό 0479/SW/CIV: ίδιο (όπως σήμερα)', showS(d));
  want('ΣΥΜΒΟΛΑΙΟ', d.codeProof && d.codeProof.kind === 'source' && /knives-c/.test(d.codeProof.from || ''), 'Γ8. … η απόδειξη γράφει «κωδικός πηγής knives-c», όχι «κωδικός κατασκευαστή»', JSON.stringify(d.codeProof));
  const e = sc(OURS_FIXED, P_MAKER_BLACK);
  ok(['exact', 'similar'].includes(e.match), 'Γ9. με MPN 04.1000.0479 ⇄ σελίδα κατασκευαστή BLACK: ταιριάζει', showS(e));
  want('ΣΥΜΒΟΛΑΙΟ', e.codeProof && e.codeProof.kind === 'maker-model' && e.model === 'same', 'Γ10. … το 04.1000.0479 μετρά ως κωδικός ΜΟΝΤΕΛΟΥ κατασκευαστή, όχι παραλλαγής', JSON.stringify(e.codeProof) + ' ' + showS(e));
  const e2 = sc(OURS_FIXED, { name: 'Extrema Ratio Misericordia Desert', brand: 'Extrema Ratio', mpn: '04.1000.0479', codeFrom: 'maker' });
  ok(e2.match !== 'exact', 'Γ11. ίδιος κωδικός ΜΟΝΤΕΛΟΥ 04.1000.0479 αλλά DESERT ⇄ BLACK: όχι ίδιο (ο κωδικός μοντέλου δεν αποδεικνύει παραλλαγή)', showS(e2));
  ok(sc(OURS_FIXED, P_BLACK_SRC).match === 'exact', 'Γ12. αν διορθωθεί σε 0479/BLK/CIV ⇄ BLACK 0479/BLK/CIV: ίδιο');
  ok(sc(OURS_FIXED, P_DESERT_SRC).match !== 'exact', 'Γ13. διορθωμένο BLACK ⇄ DESERT 0479/SW/D: όχι ίδιο');
  const g = sc(OURS_CLEAN, P_MAKER);
  want('ΣΥΜΒΟΛΑΙΟ', g.model === 'same' && ['same', 'unknown'].includes(g.variant), 'Γ14. σελίδα κατασκευαστή με BLACK και DESERT: μοντέλο ίδιο, παραλλαγή η δική μας ή άγνωστη — ποτέ η DESERT', showS(g));
}

section('Κωδικοί Δ. Σύνταξη κωδικού: γνωστή → απόφαση · άγνωστη → αμφιβολία (κάθε μάρκα)');
{
  const mt = { name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT PACK SMALL ΜΑΥΡΟ', brand: 'MIL-TEC', sku: '14002001' };
  ok(sc(mt, { name: 'Mil-Tec Assault Pack Small Black', brand: 'Mil-Tec', sku: '14002001' }).match === 'exact', 'Δ1. MIL-TEC ίδιος κωδικός 14002001: ίδιο');
  const k = sc({ name: 'ΜΠΛΟΥΖΑ HELIKON K13079 ΜΑΥΡΗ', brand: 'HELIKON-TEX', sku: 'K13079-01' }, { name: 'Helikon K13079 Olive', brand: 'Helikon-Tex', sku: 'K13079-06' });
  ok(k.match !== 'exact', 'Δ2. K13079-01 ⇄ K13079-06 (αριθμός παραλλαγής): ποτέ ίδιο', showS(k));
  const f5 = sc({ name: 'ΠΑΝΤΕΛΟΝΙ 5.11 STRYKE ΜΑΥΡΟ', brand: '5.11', sku: '74369-019' }, { name: '5.11 Stryke Pant', brand: '5.11', sku: '74369-186' });
  ok(f5.match !== 'exact', 'Δ3. 5.11 74369-019 ⇄ 74369-186 (αριθμός χρώματος): όχι ίδιο [συνθ. τιμές, πραγμ. μορφή]', showS(f5));
  want('ΣΥΜΒΟΛΑΙΟ', f5.model === 'same' && f5.variant === 'different', 'Δ4. … μοντέλο ίδιο, παραλλαγή άλλη', showS(f5));
  const u = sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/B' });
  want('ΣΤΟΧΟΣ', u.match !== 'exact', 'Δ5. άγνωστη σύνταξη TL/77/A ⇄ TL/77/B, ίδιοι τίτλοι: όχι ίδιο (σήμερα το μονό γράμμα αγνοείται) [συνθ.]', showS(u));
  want('ΣΥΜΒΟΛΑΙΟ', ['unknown', 'different'].includes(u.variant), 'Δ6. … παραλλαγή άγνωστη/άλλη, όχι «ίδια»', showS(u));
  ok(sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/A' }).match === 'exact', 'Δ7. ίδιος ακριβώς κωδικός TL/77/A: ίδιο [συνθ.]');
  const c = sc({ name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA', brand: ER, sku: '0479/SW/Civ' }, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', sku: '0479/SW/D' });
  want('ΣΤΟΧΟΣ', c.match !== 'exact' && c.match !== 'family', 'Δ8. χωρίς χρώματα, 0479/SW/Civ ⇄ 0479/SW/D: ούτε ίδιο ούτε αυτόματα «οικογένεια» (άγνωστη σύνταξη)', showS(c));
  want('ΣΥΜΒΟΛΑΙΟ', c.variant === 'unknown', 'Δ9. … παραλλαγή άγνωστη', showS(c));
  const v = sc({ name: 'ΣΟΥΓΙΑΣ VICTORINOX HUNTSMAN ΚΟΚΚΙΝΟΣ', brand: 'VICTORINOX', sku: '1.3713.3' }, { name: 'Victorinox Huntsman Red', brand: 'Victorinox', sku: '1.3713.3B1' });
  want('ΣΤΟΧΟΣ', v.match !== 'exact', 'Δ10. VICTORINOX 1.3713.3 ⇄ 1.3713.3B1 (άγνωστη σημασία του B1): όχι ίδιο αυτόματα [συνθ. τιμές]', showS(v));
  ok(sc({ name: 'ΣΟΥΓΙΑΣ VICTORINOX HUNTSMAN ΚΟΚΚΙΝΟΣ', brand: 'VICTORINOX', sku: '1.3713.3' }, { name: 'Victorinox Huntsman Red', brand: 'Victorinox', sku: '1.3713.3' }).match === 'exact', 'Δ11. ίδιος ακριβώς κωδικός 1.3713.3: ίδιο');
  // ίδιο μοντέλο σε άλλα χρώματα, χωρίς κωδικούς
  const bg = sc(OURS_CLEAN, { name: 'Extrema Ratio Misericordia Grey', brand: 'Extrema Ratio' });
  ok(bg.match === 'family', 'Δ12. BLACK ⇄ GREY χωρίς κωδικούς: οικογένεια', showS(bg));
  want('ΣΥΜΒΟΛΑΙΟ', bg.model === 'same' && bg.variant === 'different', 'Δ13. … model=same, variant=different', showS(bg));
  const bb = sc(OURS_CLEAN, P_BLACK_NOCODE);
  ok(bb.match === 'exact', 'Δ14. BLACK ⇄ BLACK χωρίς κωδικό στη σελίδα: ίδιο από λέξεις', showS(bb));
  want('ΣΥΜΒΟΛΑΙΟ', bb.model === 'same' && bb.variant === 'same', 'Δ15. … model=same, variant=same', showS(bb));
}

section('Κωδικοί Ε. Θήκη: κανονική νάιλον (περιλαμβάνεται) ≠ πρόσθετη Kydex (πωλείται χωριστά)');
{
  const s1 = sc(OURS_CLEAN_SHEATH, P_MAKER_BLACK);
  want('ΣΤΟΧΟΣ', s1.match === 'exact', 'Ε1. «…BLACK ΜΕ ΘΗΚΗ» ⇄ κατασκευαστής «nylon sheath (included)»: δεν απορρίπτεται (σήμερα: παρόμοιο λόγω «με …»)', showS(s1));
  want('ΣΥΜΒΟΛΑΙΟ', s1.package === 'standard', 'Ε2. … package=standard', showS(s1));
  const s2 = sc(OURS_CLEAN_SHEATH, P_BLACK_NOCODE);
  ok(s2.match !== 'exact', 'Ε3. «ΜΕ ΘΗΚΗ» ⇄ σελίδα χωρίς καμία αναφορά σε θήκη: όχι ίδιο (δεν υποθέτουμε)', showS(s2));
  want('ΣΥΜΒΟΛΑΙΟ', s2.package === 'unknown', 'Ε4. … package=unknown', showS(s2));
  const s3 = sc(OURS_CLEAN, { name: 'Extrema Ratio Misericordia Black + Kydex sheath', brand: 'Extrema Ratio' });
  ok(s3.match !== 'exact', 'Ε5. σκέτο ⇄ «Misericordia Black + Kydex sheath»: όχι ίδιο', showS(s3));
  want('ΣΥΜΒΟΛΑΙΟ', s3.package === 'extra', 'Ε6. … package=extra (πρόσθετη θήκη = άλλο πακέτο)', showS(s3));
  const s4 = sc(OURS_CLEAN_SHEATH, { name: 'Extrema Ratio Misericordia Black with Kydex sheath', brand: 'Extrema Ratio', desc: 'Kydex sheath, sold separately as an accessory.' });
  ok(s4.match !== 'exact', 'Ε7. «ΜΕ ΘΗΚΗ» (κανονική) ⇄ «with Kydex sheath»: όχι ίδιο', showS(s4));
  want('ΣΥΜΒΟΛΑΙΟ', ['extra', 'different'].includes(s4.package), 'Ε8. … package=extra/different', showS(s4));
  const s5 = sc(OURS_CLEAN, { name: 'Extrema Ratio Kydex Sheath for Misericordia', brand: 'Extrema Ratio' });
  want('ΣΤΟΧΟΣ', s5.match === 'none', 'Ε9. το μαχαίρι ⇄ «Kydex Sheath for Misericordia» (αξεσουάρ): κανένα — άλλο είδος', showS(s5));
  ok(sc({ name: 'ΘΗΚΗ KYDEX EXTREMA RATIO MISERICORDIA', brand: ER }, P_BLACK_NOCODE).match === 'none', 'Ε10. η δική μας «ΘΗΚΗ KYDEX … MISERICORDIA» ⇄ το μαχαίρι: κανένα');
  const s7 = sc(OURS_CLEAN_SHEATH, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', desc: 'Sheath not included.' });
  ok(s7.match !== 'exact', 'Ε11. «sheath not included» ⇄ δικό μας «ΜΕ ΘΗΚΗ»: όχι ίδιο', showS(s7));
  want('ΣΥΜΒΟΛΑΙΟ', s7.package === 'different', 'Ε12. … package=different: η άρνηση διαβάζεται (σήμερα «όχι ίδιο» μόνο λόγω «με …»)', showS(s7));
  ok(sc({ name: 'ΓΑΝΤΙΑ MECHANIX M-PACT ΜΑΥΡΑ', brand: 'MECHANIX' }, { name: 'Mechanix M-Pact Black 2 pack', brand: 'Mechanix' }).match !== 'exact', 'Ε13. 1 τεμ. ⇄ «2 pack»: ποτέ ίδιο');
}

section('Κωδικοί ΣΤ. Περιγραφή: μόνο κωδικός / EAN / θήκη / χρώμα — ποτέ λέξεις μοντέλου');
{
  ok(sc(OURS_CLEAN, { name: 'Extrema Ratio Knife', brand: 'Extrema Ratio', desc: 'Compare with Misericordia Black and Fulcrum. Compatible sheath for Misericordia.' }).match !== 'exact', 'ΣΤ1. άλλο μαχαίρι που ΑΝΑΦΕΡΕΙ «Misericordia Black» στην περιγραφή: όχι ίδιο');
  const d2 = sc(OURS_FIXED, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', desc: 'Black version — code 0479/BLK/CIV. Nylon sheath included.' });
  want('ΣΤΟΧΟΣ', d2.match === 'exact' && d2.how === 'sku', 'ΣΤ2. κωδικός 0479/BLK/CIV και «Black» μόνο στην περιγραφή: ίδιο ΑΠΟ ΤΟΝ ΚΩΔΙΚΟ (σήμερα ίδιο μόνο από λέξεις)', showS(d2));
  want('ΣΥΜΒΟΛΑΙΟ', d2.codeProof && /περιγραφ|desc/i.test(String(d2.codeProof.where || '')), 'ΣΤ3. … η απόδειξη λέει ότι ο κωδικός βρέθηκε στην περιγραφή', JSON.stringify(d2.codeProof));
}

section('Κωδικοί Ζ. Η πρόταση τίτλου: ο κωδικός φεύγει από τον τίτλο, όχι από τα δεδομένα — και δεν κρύβει ύποπτο SKU');
{
  const tf = checks.titleFix(Object.assign({ id: 1, type: 'simple', attrs: [] }, OURS_NOW), checks.titleContext('sf'));
  const step = (tf.steps || []).find((x) => x.kind === 'code');
  ok(!!(tf.fix && !/0479/.test(tf.fix) && step), 'Ζ1. [υποθ. SKU 0479/SW/Civ] η πρόταση καθαρού τίτλου αφαιρεί το 0479/SW/Civ από τον τίτλο', JSON.stringify(tf.fix));
  ok(!!(step && /μένει στο πεδίο κωδικού/.test(step.why)), 'Ζ2. … και λέει ότι ο κωδικός μένει στο πεδίο κωδικού (σωστό μόνο επειδή εδώ είναι ο ίδιος κωδικός)', step && step.why);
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
  const clean = { k: 'sf:91', name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK', brand: ER, sku: '0479/SW/Civ' };
  const pc = CF.planOf(clean);
  ok(byWhy(pc, 'code') === 'EXTREMA RATIO 0479/SW/Civ', 'Η1. καθαρός τίτλος: ερώτημα κωδικού με μάρκα + τον κωδικό όπως είναι γραμμένος', byWhy(pc, 'code'));
  ok(byWhy(pc, 'model') === 'EXTREMA RATIO MISERICORDIA' && byWhy(pc, 'exact-model') === '"EXTREMA RATIO MISERICORDIA"', 'Η2. … ερώτημα μάρκα + μοντέλο, και το ίδιο σε εισαγωγικά', JSON.stringify(pc.map((x) => x.q)));
  ok(byWhy(pc, 'exact') === '"EXTREMA RATIO MISERICORDIA" black' && byWhy(pc, 'family') === '"EXTREMA RATIO MISERICORDIA" knife', 'Η3. … με το χρώμα έξω από τα εισαγωγικά, και η «οικογένεια» χωρίς χρώμα');
  ok(pc.every((x) => !/0479SWCIV/.test(x.q) || /^code/.test(x.why)), 'Η4. … ο κωδικός μόνο στα ερωτήματα κωδικού (code / code-alone / code-flat)', JSON.stringify(pc));
  ok(JSON.stringify(CF.queriesOf(clean)) === JSON.stringify(pc.map((x) => x.q)) && CF.queriesOf(clean, 3).length === 3, 'Η5. queriesOf() = τα ερωτήματα του planOf() με την ίδια σειρά (και το όριο)');
  const mh = CF.planOf({ k: 'sf:92', name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40' });
  ok(byWhy(mh, 'exact-model') === '"NITECORE MH40"' && byWhy(mh, 'code') === 'NITECORE MH40' && mh.some((x) => /MH40 flashlight/.test(x.q)), 'Η6. NITECORE MH40: το MH40 μένει στο ερώτημα του μοντέλου (είναι το μοντέλο)', JSON.stringify(mh.map((x) => x.q)));
  const p20 = CF.planOf({ k: 'sf:93', name: 'ΦΑΚΟΣ NITECORE P20 V2', brand: 'NITECORE', sku: 'P20V2' });
  ok(p20.some((x) => /"NITECORE P20 V2"/.test(x.q)), 'Η7. NITECORE P20 V2: το μοντέλο ολόκληρο σε εισαγωγικά', JSON.stringify(p20.map((x) => x.q)));
  // ο σημερινός τίτλος με τον κωδικό: τα ερωτήματα του μοντέλου πρέπει να είναι ΙΔΙΑ με του καθαρού τίτλου
  const pd = CF.planOf({ k: 'sf:94', ...OURS_NOW });
  for (const w of ['model', 'exact-model', 'exact', 'family', 'english']) {
    want('ΣΤΟΧΟΣ', byWhy(pd, w) === byWhy(pc, w), `Η8-${w}. τίτλος με κωδικό: το ερώτημα «${w}» ίδιο με του καθαρού τίτλου («${byWhy(pc, w)}»)`, byWhy(pd, w));
  }
  ok(!pd.some((x) => /ΘΗΚΗ/.test(x.q) && x.why !== 'title'), 'Η9. το «ΜΕ ΘΗΚΗ» δεν μπαίνει στα ερωτήματα του μοντέλου', JSON.stringify(pd.map((x) => x.q)));
  // (εύρημα 7/12, όχι μόνο για κωδικούς) το 8.0 του MAGNUM COBRA 8.0 γίνεται «80» μέσα σε εισαγωγικά: δεν βρίσκει «Cobra 8.0»
  const mg = CF.planOf({ k: 'sf:95', name: 'ΜΠΟΤΑΚΙΑ MAGNUM COBRA 8.0 ΜΑΥΡΑ', brand: 'MAGNUM', sku: 'M800297' });
  want('ΣΤΟΧΟΣ', mg.filter((x) => /"/.test(x.q)).every((x) => !/COBRA 80\b/.test(x.q)), 'Η10. MAGNUM COBRA 8.0: τα ερωτήματα σε εισαγωγικά γράφουν «8.0», όχι «80» [συνθ.]', JSON.stringify(mg.filter((x) => /"/.test(x.q)).map((x) => x.q)));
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
  want('ΣΥΜΒΟΛΑΙΟ', cb('K13079-01-L').size === 'L' && cb('K13079-01-XL').size === 'XL' && !cb('K13079-01').size, 'Θ4. K13079-01-L / -XL: η κατάληξη διαβάζεται ως ΜΕΓΕΘΟΣ', JSON.stringify([cb('K13079-01-L'), cb('K13079-01-XL')]));
  want('ΣΥΜΒΟΛΑΙΟ', (cb('0479/SW/D').unknown || []).includes('D') && (cb('0479/SW/Civ').unknown || []).includes('CIV'), 'Θ5. 0479/SW/D και 0479/SW/Civ: οι καταλήξεις D / CIV ως ΑΓΝΩΣΤΗΣ σημασίας (όχι μέγεθος, όχι χρώμα)', JSON.stringify([cb('0479/SW/D'), cb('0479/SW/Civ')]));
  want('ΣΥΜΒΟΛΑΙΟ', JSON.stringify(cb('TL/77/A-B').unknown || []) === '["A","B"]', 'Θ6. TL/77/A-B: A και B άγνωστης σημασίας', JSON.stringify(cb('TL/77/A-B')));
  const H = (sku, col) => ({ name: 'ΜΠΛΟΥΖΑ HELIKON-TEX K13079 ' + (col || 'ΜΑΥΡΗ'), brand: 'HELIKON-TEX', sku });
  const T = (sku, col) => ({ name: 'Helikon-Tex K13079 ' + (col || 'Black'), brand: 'Helikon-Tex', sku });
  // μέγεθος: ίδιο προϊόν (το μέγεθος είναι παραλλαγή μεγέθους του ίδιου προϊόντος, όχι άλλο προϊόν)
  const sz1 = sc(H('K13079-01-L'), T('K13079-01'));
  ok(sz1.match === 'exact', 'Θ7. K13079-01-L ⇄ K13079-01: ίδιο (το L είναι μέγεθος) — ο γενικός κανόνας «κάθε γράμμα μετρά» θα το χαλούσε', showS(sz1));
  const sz2 = sc(H('K13079-01-L'), T('K13079-01-XL'));
  ok(sz2.match === 'exact', 'Θ8. K13079-01-L ⇄ K13079-01-XL: ίδιο προϊόν, άλλο μέγεθος', showS(sz2));
  want('ΣΥΜΒΟΛΑΙΟ', sz2.model === 'same' && sz2.variant === 'same' && sz2.size === 'different', 'Θ9. … model=same, variant=same (χρώμα 01), size=different', showS(sz2));
  ok(sc(H('K13079-01-L'), T('K13079-06-L', 'Olive')).match === 'family', 'Θ10. K13079-01-L ⇄ K13079-06-L (Olive): οικογένεια — ίδιο μέγεθος, άλλο χρώμα');
  // άγνωστη κατάληξη: αμφιβολία, ποτέ ταύτιση
  const u1 = sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/A-B' });
  want('ΣΤΟΧΟΣ', u1.match !== 'exact', 'Θ11. TL/77/A ⇄ TL/77/A-B: όχι ίδιο (το -B άγνωστης σημασίας) [συνθ.]', showS(u1));
  ok(sc({ name: 'ΦΑΚΟΣ ACME TL', brand: 'ACME', sku: 'TL/77/A-B' }, { name: 'Acme TL', brand: 'Acme', sku: 'TL/77/A-B' }).match === 'exact', 'Θ12. TL/77/A-B ⇄ TL/77/A-B: ίδιο (ίδιος ολόκληρος κωδικός)');
  const d1 = sc({ name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA', brand: ER, sku: '0479/SW/Civ' }, { name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', sku: '0479/SW/D' });
  want('ΣΥΜΒΟΛΑΙΟ', d1.variant === 'unknown' && d1.conflict === 'code', 'Θ13. 0479/SW/Civ ⇄ 0479/SW/D χωρίς χρώμα: παραλλαγή άγνωστη, σύγκρουση κωδικού (όχι «οικογένεια» από κοινό SW)', showS(d1));
}

section('Κωδικοί Κ. Πραγματικά προϊόντα (δημόσιος κατάλογος 7/12): ο κωδικός του τίτλου ΔΕΝ είναι το SKU');
{
  const BLK = { id: 255180, type: 'simple', attrs: [], name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK 0479/SW/Civ ΜΕ ΘΗΚΗ', brand: ER, sku: 'C218047901' }; // [πραγμ. sf/st 255180]
  const DST = { id: 255143, type: 'simple', attrs: [], name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA DESERT 0479/SW/D ΜΕ ΘΗΚΗ', brand: ER, sku: 'C218047902' }; // [πραγμ. sf/st 255143]
  const clean = (p, n) => Object.assign({}, p, { name: n });
  ok(sc(BLK, BLK).match === 'exact' && sc(DST, DST).match === 'exact', 'Κ1. το ίδιο προϊόν στα δύο sites (ίδιο SKU): ίδιο');
  ok(sc(clean(BLK, 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK'), clean(DST, 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA DESERT')).match === 'family', 'Κ2. με καθαρούς τίτλους BLACK ⇄ DESERT: οικογένεια (ίδιο μοντέλο, άλλο χρώμα)');
  const bd = sc(BLK, DST);
  want('ΣΤΟΧΟΣ', bd.match === 'family', 'Κ3. με τους σημερινούς τίτλους BLACK 0479/SW/Civ ⇄ DESERT 0479/SW/D: οικογένεια (σήμερα «κανένα»: οι κωδικοί του τίτλου μετρούν ως λέξεις μοντέλου)', showS(bd));
  want('ΣΥΜΒΟΛΑΙΟ', bd.model === 'same' && bd.variant === 'different', 'Κ4. … model=same, variant=different', showS(bd));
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
  want('ΣΥΜΒΟΛΑΙΟ', ['variant', 'package'].every((id) => e.dims.some((d) => d.id === id)), 'Κ10. explainMatch: διαστάσεις «Παραλλαγή» και «Περιεχόμενο / θήκη» δίπλα στις υπάρχουσες', e.dims.map((d) => d.id).join(','));
  const e2 = I.explainMatch({ name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK', brand: ER, sku: '0479/SW/Civ' }, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', sku: '0479/BLK/CIV' });
  want('ΣΥΜΒΟΛΑΙΟ', e2.verdict === 'model' && /μοντέλο/i.test(e2.verdictLabel) && e2.match !== 'exact', 'Κ11. explainMatch με σύγκρουση κωδικού: απόφαση «Ίδιο μοντέλο — η παραλλαγή δεν επιβεβαιώθηκε», όχι «Ίδιο προϊόν»', `${e2.verdict} · ${e2.verdictLabel}`);
  ok(e2.match === sc({ name: 'ΜΑΧΑΙΡΙ EXTREMA RATIO MISERICORDIA BLACK', brand: ER, sku: '0479/SW/Civ' }, { name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', sku: '0479/BLK/CIV' }).match, 'Κ12. explainMatch και market.score δίνουν πάντα την ίδια απόφαση (μία μηχανή)');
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
      return out;
    };
    const showP = (o) => o ? `${o.o} · ${String(o.why).slice(0, 110)}` : 'δεν άνοιξε';
    const now = await run(1, OURS_NOW), clean = await run(2, OURS_CLEAN), sheath = await run(3, OURS_CLEAN_SHEATH);
    ok(clean.shopDesert && clean.shopDesert.o === 'family', 'Ι4. καθαρός τίτλος BLACK ⇄ κατάστημα DESERT 0479/SW/D: ίδιο μοντέλο, άλλη παραλλαγή (από το χρώμα)', showP(clean.shopDesert));
    ok(clean.shopBundle && clean.shopBundle.o !== 'same', 'Ι5. σκέτο μαχαίρι ⇄ «+ Kydex sheath»: ποτέ «ίδιο»', showP(clean.shopBundle));
    ok(clean.accessory && clean.accessory.o !== 'same', 'Ι6. μαχαίρι ⇄ η θήκη Kydex ως αξεσουάρ: ποτέ «ίδιο»', showP(clean.accessory));
    // στόχοι: ό,τι η διαδρομή κάνει λάθος σήμερα
    want('ΣΤΟΧΟΣ', ['maker', 'shopBlack', 'shopDesert'].every((k) => now[k] && now[k].o !== 'other'), 'Ι7. τίτλος με τον κωδικό: οι σελίδες του ίδιου μοντέλου ΔΕΝ είναι «άλλο προϊόν» (σήμερα: όλες «άλλο»)', JSON.stringify(now));
    want('ΣΤΟΧΟΣ', clean.shopBlack && clean.shopBlack.o !== 'same', 'Ι8. καθαρός τίτλος (SKU 0479/SW/Civ) ⇄ BLACK 0479/BLK/CIV: όχι «ίδιο» χωρίς λόγο — σύγκρουση κωδικού (σήμερα: «ίδιο», σιωπηλά)', showP(clean.shopBlack));
    want('ΣΤΟΧΟΣ', clean.maker && !/άλλος κωδικός/.test(clean.maker.why) && ['same', 'family'].includes(clean.maker.o), 'Ι9. σελίδα κατασκευαστή: ο κωδικός μοντέλου 04.1000.0479 δεν είναι «άλλος κωδικός» και η παραλλαγή BLACK της σελίδας αναγνωρίζεται (σήμερα: «παρόμοιο, άλλος κωδικός»)', showP(clean.maker));
    want('ΣΤΟΧΟΣ', sheath.maker && sheath.maker.o !== 'similar' && sheath.shopBlack && !/«με …»/.test(sheath.shopBlack.why), 'Ι10. «… ΜΕ ΘΗΚΗ» ⇄ σελίδες που γράφουν «nylon sheath included»: η θήκη δεν απορρίπτει (σήμερα: όλες «παρόμοιο» λόγω «με …»)', JSON.stringify(sheath));
    ok(sheath.shopBundle && sheath.shopBundle.o !== 'same' && /kydex|πρόσθετ|πακέτο/i.test(sheath.shopBundle.why), 'Ι11. «ΜΕ ΘΗΚΗ» (κανονική) ⇄ «+ Kydex»: όχι ίδιο, ο λόγος αναφέρει το KYDEX (σήμερα ως «κι άλλες λέξεις» — το package=extra είναι το συμβόλαιο Ε6)', showP(sheath.shopBundle));
    want('ΣΤΟΧΟΣ', clean.accessory && clean.accessory.o === 'other', 'Ι12. μαχαίρι ⇄ θήκη Kydex (αξεσουάρ): «άλλο προϊόν», όχι «παρόμοιο»', showP(clean.accessory));
    want('ΣΤΟΧΟΣ', clean.descOnly && clean.descOnly.o === 'same' && /περιγραφ/.test(clean.descOnly.why), 'Ι13. σελίδα χωρίς χρώμα στον τίτλο, «Black» και κωδικός στην περιγραφή: η απόφαση λέει ότι στηρίχτηκε στην περιγραφή (σήμερα: «ίδιο» χωρίς να τη διαβάσει)', showP(clean.descOnly));
    srv.close();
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
