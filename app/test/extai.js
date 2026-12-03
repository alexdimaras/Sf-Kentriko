'use strict';
// SF Κέντρο — Εξωτερικό AI (2/12): πακέτα από τα ενεργά προβλήματα, απαντήσεις ελεγμένες από τους κανόνες, προτάσεις
// στις Διορθώσεις (ποτέ έγκριση), σελίδες που ελέγχει το ίδιο το πρόγραμμα, prompt επισκευής χωρίς μυστικά.
// Συνθετικός μικρός κατάλογος (τίτλοι όπως οι πραγματικοί του sf: SEA TO SUMMIT, BENELLI, 5.11).
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-extai-'));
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
store.write('catalog-sf', { site: 'sf', syncedAt: '2026-12-01T10:00:00Z', categories: [{ id: 1, name: 'Uncategorized', slug: 'uncategorized', parent: 0 }, { id: 10, name: 'ΣΑΚΙΔΙΑ', parent: 0 }, { id: 11, name: 'ΣΑΚΟΙ ΣΤΕΓΑΝΟΙ', parent: 10 }, { id: 20, name: 'ΕΝΔΥΣΗ', parent: 0 }, { id: 21, name: '5.11 TACTICAL', parent: 20 }, { id: 30, name: 'ΟΠΛΑ', parent: 0 }],
  products: [
    { id: 1, name: 'SEA TO SUMMIT ULTRA SIL DRY SACK 20L', brand: '', sku: 'STS-AUDS20', type: 'simple', cats: [1], images: ['a.jpg'], price: 30 },
    { id: 2, name: 'ΜΕΤΑΧΕΙΡΙΣΜΕΝΗ ΚΑΡΑΜΠΙΝΑ BENELLI M4 ΣΕ ΑΡΙΣΤΗ ΚΑΤΑΣΤΑΣΗ', brand: '', sku: '', type: 'simple', cats: [30], images: ['b.jpg'], price: 900 },
    { id: 3, name: 'ΘΗΚΗ ΓΙΑ GLOCK 17 ΑΠΟ KYDEX', brand: '', sku: '', type: 'simple', cats: [1], images: [], price: 40 },
    { id: 4, name: 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT LIGHTWEIGHT 8L', brand: '', sku: '', type: 'simple', cats: [11], images: [], price: 20 },
    { id: 5, name: 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT BIG RIVER 35L', brand: '', sku: '', type: 'simple', cats: [11], images: [], price: 40 },
    { id: 6, name: 'ΖΩΝΗ 5.11 TACTICAL MAVERICK', brand: '5.11 TACTICAL', sku: '59569', type: 'simple', cats: [21], images: [], price: 50 },
    // (2/12, ο χρήστης: SpecialForces 331018 — ο τίτλος λέει «ATHELTIC … MID», η περιγραφή «Athletic … Low»)
    { id: 331018, name: 'HAIX BLACK EAGLE EVO ATHELTIC V GTX MID BLACK', brand: 'HAIX', sku: '', type: 'simple', cats: [20], images: ['h.jpg'], price: 180, desc: '<h2>Haix Black Eagle Evo Athletic V Gtx Low Black</h2><p>Το Haix Black Eagle Evo Athletic V Gtx Low Black είναι ένα εξαιρετικά ελαφρύ, χαμηλό παπούτσι.</p>' },
  ] });
store.write('catalog-st', { site: 'st', syncedAt: '2026-12-01T10:00:00Z', categories: [], products: [] });
const X = require('../lib/extai');
const SPACK = (kind, map) => { const id = 'PTEST' + kind.toUpperCase(); store.update(X.PACKS, {}, (d) => { d.items = d.items || {}; d.items[id] = { id, kind, at: new Date().toISOString(), n: Object.keys(map).length, map }; return d; }); return id; };
const P = (id) => require('../lib/catalog').byId('sf').get(id);
const H = (id) => X.inputHash(P(id));

(async () => {
  section('Πακέτα από τα ενεργά προβλήματα (πραγματικοί έλεγχοι του καταλόγου)');
  const v = X.view();
  const row = (id) => v.rows.find((r) => r.id === id) || {};
  ok(row('titles').n >= 1 && row('brands').n >= 2 && row('cats').n >= 1 && row('system'), 'μετρά τίτλους / χωρίς μάρκα / γενική κατηγορία / προβλήματα λογικής', JSON.stringify(v.rows.map((r) => [r.id, r.n])));
  const pk = X.issue('brands', { n: 10 });
  ok(pk.id && pk.n >= 2 && new RegExp('PACK ' + pk.id).test(pk.text) && /Μην επινοείς/.test(pk.text) && /SKIP/.test(pk.text) && /ΓΙΑ/.test(pk.text) && /ΜΙΑ γραμμή για ΚΑΘΕ id/.test(pk.text), 'το πακέτο: κωδικός, κανόνες ακρίβειας, SKIP αντί για εικασία, σύντομη απάντηση (μία γραμμή ανά προϊόν)', pk.text.slice(0, 200));
  ok(/Μάρκες που ήδη έχει το κατάστημα[^\n]*5\.11 TACTICAL/.test(pk.text), 'το πακέτο λέει ΠΩΣ δουλεύει το κατάστημα: τις μάρκες με τη γραφή του');
  {
    const ser = X.issue('brands', { n: 1, all: true });
    ok(ser.series && ser.parts.length >= 2 && ser.parts.every((x) => x.n === 1 && /μέρος \d+ από \d+/.test(x.text)) && ser.n === ser.total, '«Όλα»: όλα τα ανοιχτά σε αριθμημένα μέρη μιας σειράς', JSON.stringify([ser.parts.length, ser.n, ser.total]));
    const a = ser.parts[0], b = ser.parts[1];
    const paste = `Ορίστε τα αποτελέσματα:\n\nPACK ${a.id}\n- B1 | Benelli\n\nκαι το δεύτερο:\nPACK ${b.id}\nB1 | SKIP | δεν φαίνεται\n`;
    const r = X.importAnswer(paste, { model: 'Claude' });
    ok(r.packs && r.packs.length === 2 && r.skipped === 1 && (r.accepted.length + r.rejected.length) === 1, 'ΔΥΟ πακέτα σε μία επικόλληση, με κουκκίδες και κείμενο γύρω: διαβάζονται και τα δύο', JSON.stringify(r));
    const lp = X.issue('brands', { n: 2 });
    const r2 = X.importAnswer(`PACK ${lp.id}\nB1 | SKIP | -\n(συνέχεια στο επόμενο)\n\nPACK ${lp.id}\nB2 | SKIP | -`, {});
    ok(r2.skipped === 2 && r2.unknown === 0, 'απάντηση που κόπηκε σε δύο μηνύματα (ίδιο PACK): ενώνεται', JSON.stringify(r2));
  }
  ok(!/STS-AUDS20/.test(X.issue('brands', { n: 10 }).text), 'στο πακέτο μάρκας δεν πηγαίνει κωδικός');
  const cp = X.issue('cats', { n: 5 });
  ok(/11: ΣΑΚΙΔΙΑ > ΣΑΚΟΙ ΣΤΕΓΑΝΟΙ/.test(cp.text) && !/^1: Uncategorized/m.test(cp.text), 'οι κατηγορίες με id και διαδρομή, χωρίς τη γενική');
  ok(X.issue('leads').empty && /Τίποτα ανοιχτό/.test(X.issue('leads').message), 'χωρίς ανοιχτά: δεν φτιάχνει άδειο πακέτο');

  section('(2/12 «υπάρχει μια \\ σε ό,τι δίνει το GPT») ανάποδες κάθετοι: ούτε στο πακέτο ούτε στις απαντήσεις');
  {
    const bp2 = X.issue('brands', { n: 5 });
    ok(!/\\["tn]/.test(bp2.text) && /^B1 · τίτλος: /m.test(bp2.text) && /πλαίσιο κώδικα/.test(bp2.text), 'τα δεδομένα ως απλές γραμμές (όχι JSON με \\" \\t) · η απάντηση ζητείται σε πλαίσιο κώδικα, χωρίς μορφοποίηση');
    const L = X.parseLines('```text\nPACK PABCDEF12\nT1 \\| ΖΩΝΗ 5\\.11 TACTICAL MAVERICK \\| είδος\nB2 | MIL\\-TEC\n```');
    ok(L[0].lines[0].parts[0] === 'ΖΩΝΗ 5.11 TACTICAL MAVERICK' && L[0].lines[0].parts[1] === 'είδος' && L[0].lines[1].parts[0] === 'MIL-TEC', 'απάντηση του ChatGPT με «\\|», «5\\.11», «MIL\\-TEC»: διαβάζεται καθαρά', JSON.stringify(L));
    const U = require('../lib/util');
    ok(U.deslash('ΜΑΧΑΙΡΙ \\"STING\\"') === 'ΜΑΧΑΙΡΙ "STING"' && U.deslash('A\\tB') === 'A B' && U.deslash('κανονικό') === 'κανονικό', 'καθάρισμα: \\" \\t και markdown escapes — το υπόλοιπο κείμενο ίδιο');
    const LA = require('../lib/localai');
    ok(LA.parseLoose('{"consistent": false, "why": "Η μάρκα \\\\\\"5\\\\.11\\\\\\" δεν ταιριάζει"}').why === 'Η μάρκα "5.11" δεν ταιριάζει', 'και το τοπικό AI: οι εξηγήσεις του χωρίς ανάποδες καθέτους');
  }

  section('Απάντηση: ανεκτική στη μορφή, αυστηρή στο περιεχόμενο');
  ok(X.parseAnswer('Ορίστε:\n```json\n{"pack":"P1","answers":[{"id":"T1"}]}\n```\nΕλπίζω να βοήθησα').answers.length === 1, 'κείμενο γύρω από το JSON και ```json — διαβάζεται');
  ok(X.parseAnswer('[{"id":"T1","title":"X"}]').answers.length === 1, 'σκέτος πίνακας — διαβάζεται');
  let err = ''; try { X.importAnswer('δεν ξέρω', {}); } catch (e) { err = e.message; } ok(/JSON/.test(err), 'χωρίς JSON: λέει τι να επικολλήσει');
  err = ''; try { X.importAnswer('{"pack":"PXXX","answers":[{"id":"Q7","title":"A"}]}', {}); } catch (e) { err = e.message; } ok(/πακέτο/.test(err), 'άγνωστο πακέτο: απορρίπτεται ολόκληρο');

  section('Τίτλοι: οι κανόνες του καταστήματος πάνω στην απάντηση');
  const tp = SPACK('titles', { T1: { k: 'sf:1', hash: H(1) }, T2: { k: 'sf:1', hash: H(1) }, T3: { k: 'sf:1', hash: H(1) }, T4: { k: 'sf:6', hash: H(6) }, T5: { k: 'sf:1', hash: 'old' }, T6: { k: 'sf:6', hash: H(6) } });
  const rt = X.importAnswer(JSON.stringify({ pack: tp, answers: [
    { id: 'T1', title: 'σακος στεγανος sea to summit ultra sil dry sack 20l', why: 'είδος μπροστά' },
    { id: 'T2', title: 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT ULTRA SIL DRY SACK 20L PRO MAX' },
    { id: 'T3', title: 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT ULTRA SIL DRY SACK 20L STS-AUDS20' },
    { id: 'T4', title: 'ΖΩΝΗ MAVERICK ΜΑΥΡΗ' },
    { id: 'T5', title: 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT ULTRA SIL DRY SACK 20L' },
    { id: 'T6', skip: true, why: 'δεν είμαι βέβαιος' },
    { id: 'T99', title: 'X' },
  ] }), { model: 'Claude' });
  const acc = (id) => rt.accepted.find((a) => a.id === id), rej = (id) => (rt.rejected.find((a) => a.id === id) || {}).why || '';
  ok(acc('T1') && acc('T1').to === 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT ULTRA SIL DRY SACK 20L', 'σωστός τίτλος, σε κεφαλαία από τους κανόνες', JSON.stringify(rt.accepted));
  ok(/PRO, MAX/.test(rej('T2')), 'επινοημένες λέξεις μοντέλου (PRO MAX): απορρίπτεται', rej('T2'));
  ok(/κωδικό/.test(rej('T3')), 'κωδικός μέσα στον τίτλο: απορρίπτεται', rej('T3'));
  ok(/ΜΑΥΡΗ|μάρκα/.test(rej('T4')), 'έβγαλε τη μάρκα / πρόσθεσε χρώμα που δεν υπάρχει: απορρίπτεται', rej('T4'));
  ok(/άλλαξε/.test(rej('T5')), 'το προϊόν άλλαξε από τότε: απορρίπτεται', rej('T5'));
  {
    const tq = SPACK('titles2', { T1: { k: 'sf:1', hash: H(1) }, T2: { k: 'sf:1', hash: H(1) } });
    store.update(X.PACKS, {}, (d) => { d.items[tq].kind = 'titles'; return d; });
    const rq = X.importAnswer(JSON.stringify({ pack: tq, answers: [{ id: 'T1', title: 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT ULTRASIL DRY SACK 20L' }, { id: 'T2', title: 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT DRY SACK ULTRA SIL 20L' }] }), {});
    ok(rq.rejected.length === 2 && /μοντέλου/.test(rq.rejected.find((x) => x.id === 'T2').why), 'πιστότητα: «ULTRASIL» αντί «ULTRA SIL» ή άλλη σειρά λέξεων μοντέλου → απορρίπτεται (μόνο ο άνθρωπος αλλάζει το μοντέλο)', JSON.stringify(rq.rejected));
    ok(/ΠΙΣΤΟΤΗΤΑ ΠΡΩΤΑ/.test(X.packText('titles', 'P1', [], null)) && /100% βέβαιος/.test(X.packText('titles', 'P1', [], null)), 'το πακέτο ζητά πιστότητα και «skip» αν δεν είναι 100% βέβαιο');
  }
  ok(rt.skipped === 1 && rt.unknown === 1, '«skip» μετριέται ως «δεν ξέρω»· άγνωστο id αγνοείται', JSON.stringify([rt.skipped, rt.unknown]));

  section('Μάρκες: μόνο ό,τι γράφεται στον τίτλο · όχι το κατάστημα · όχι η συμβατότητα');
  const bp = SPACK('brands', { B1: { k: 'sf:2', hash: H(2) }, B2: { k: 'sf:2', hash: H(2) }, B3: { k: 'sf:3', hash: H(3) }, B4: { k: 'sf:2', hash: H(2) }, B5: { k: 'sf:1', hash: H(1) } });
  const rb = X.importAnswer(JSON.stringify({ pack: bp, answers: [{ id: 'B1', brand: 'Benelli' }, { id: 'B2', brand: 'BERETTA' }, { id: 'B3', brand: 'GLOCK' }, { id: 'B4', brand: 'SPECIALFORCES' }, { id: 'B5', skip: true, url: 'https://seatosummit.com/products/ultra-sil-dry-bag' }] }), { model: 'GPT' });
  const ra = (id) => rb.accepted.find((a) => a.id === id), rr = (id) => (rb.rejected.find((a) => a.id === id) || {}).why || '';
  ok(ra('B1') && ra('B1').to === 'BENELLI', 'BENELLI γράφεται στον τίτλο: δεκτή', JSON.stringify(rb));
  ok(/δεν γράφεται/.test(rr('B2')), 'BERETTA δεν γράφεται στον τίτλο: απορρίπτεται', rr('B2'));
  ok(/συμβατότητα/.test(rr('B3')), '«ΘΗΚΗ ΓΙΑ GLOCK»: το GLOCK είναι συμβατότητα, όχι κατασκευαστής', rr('B3'));
  ok(/καταστήματος/.test(rr('B4')), 'το όνομα του καταστήματος δεν είναι μάρκα', rr('B4'));
  ok(ra('B5') && ra('B5').field === 'lead', '«skip» με σελίδα: η σελίδα πάει για έλεγχο από το πρόγραμμα');

  section('Κατηγορίες: μόνο υπαρκτή, όχι η γενική, όχι άλλης μάρκας');
  const cq = SPACK('cats', { C1: { k: 'sf:1', hash: H(1) }, C2: { k: 'sf:1', hash: H(1) }, C3: { k: 'sf:1', hash: H(1) }, C4: { k: 'sf:1', hash: H(1) } });
  const rc = X.importAnswer(JSON.stringify({ pack: cq, answers: [{ id: 'C1', cat: 11 }, { id: 'C2', cat: 999 }, { id: 'C3', cat: 1 }, { id: 'C4', cat: 21 }] }), {});
  const cr = (id) => (rc.rejected.find((a) => a.id === id) || {}).why || '';
  ok(rc.accepted.length === 1 && rc.accepted[0].to.path === 'ΣΑΚΙΔΙΑ > ΣΑΚΟΙ ΣΤΕΓΑΝΟΙ', 'υπαρκτή κατηγορία με διαδρομή: δεκτή', JSON.stringify(rc.accepted));
  ok(/δεν υπάρχει/.test(cr('C2')) && /γενική/.test(cr('C3')) && /5.11 TACTICAL/.test(cr('C4')), 'ανύπαρκτη / γενική / άλλης μάρκας: απορρίπτονται', [cr('C2'), cr('C3'), cr('C4')].join(' | '));

  section('Στις Διορθώσεις: πρόταση, ποτέ έγκριση, το πολύ «Μέτρια»');
  const fx = require('../lib/fixes');
  fx.invalidate();
  const ext = fx.compute().items.filter((c) => c.source && c.source.kind === 'extai');
  const byF = (pid, f) => ext.find((c) => c.pid === pid && c.field === f);
  ok(byF(2, 'brand') && byF(2, 'brand').to === 'BENELLI' && byF(1, 'cats'), 'οι δεκτές απαντήσεις είναι προτάσεις', JSON.stringify(ext.map((c) => [c.id, c.to])));
  ok(ext.length && ext.every((c) => c.status === 'pending' && ['medium', 'low', 'insufficient'].includes(c.certainty) && c.confidence <= 85), 'όλες «σε αναμονή», καμία Επιβεβαιωμένη / Υψηλή', JSON.stringify(ext.map((c) => [c.status, c.certainty, c.confidence])));
  ok(ext.every((c) => /Εξωτερικό AI/.test(c.source.label) && /ελέγχθηκε|ελεγμένη/.test(c.source.label + c.why)), 'η πηγή λέει «Εξωτερικό AI — ελέγχθηκε από τους κανόνες»');
  const nm = byF(1, 'name');
  ok(!nm || nm.source.kind !== 'extai' || nm.to === 'ΣΑΚΟΣ ΣΤΕΓΑΝΟΣ SEA TO SUMMIT ULTRA SIL DRY SACK 20L', 'ο τίτλος: ή πρόταση του προγράμματος (προηγείται) ή η ελεγμένη του AI');

  section('(2/12) Τίτλος ⇄ περιγραφή που διαφωνούν (HAIX 331018): κανένα αντίγραφο λάθους, ο τίτλος πρώτος, «Αντιφατικά»');
  {
    store.update(X.RESULTS, {}, (d) => { d.items = d.items || {}; d.items['sf:331018'] = { name: { to: 'ΜΠΟΤΑΚΙΑ HAIX BLACK EAGLE EVO ATHELTIC V GTX MID BLACK', why: 'Προστέθηκε το είδος', at: new Date().toISOString(), pack: 'PX', model: 'GPT-6', hash: X.inputHash(P(331018)) } }; return d; });
    fx.invalidate();
    const mine = fx.compute().items.filter((c) => c.pid === 331018);
    const t = mine.find((c) => c.field === 'name'), dsc = mine.find((c) => c.field === 'desc');
    ok(!dsc, 'η σωστή επικεφαλίδα («Athletic … Low») ΔΕΝ αντικαθίσταται με τον λάθος τίτλο («ATHELTIC … MID»)', JSON.stringify(dsc && dsc.why));
    ok(t && t.certainty === 'conflicting' && /MID/.test(t.why) && /LOW/.test(t.why) && /ATHELTIC → ATHLETIC/.test(t.why), 'η πρόταση τίτλου λέει την αντίφαση (MID ⇄ LOW) και το πιθανό ορθογραφικό (ATHELTIC → ATHLETIC) — «Αντιφατικά»', t && t.why);
    const card = fx.view({ site: 'sf', q: 'HAIX' });
    const cd = (card.cards || []).find((x) => x.pid === 331018);
    ok(cd && cd.changes[0].field === 'name', 'στην κάρτα ο τίτλος είναι ΠΡΩΤΟΣ (αυτό που είναι το προϊόν, μετά ό,τι εξαρτάται από αυτό)', cd && cd.changes.map((c) => c.field).join(','));
    const FX = require('../lib/fixes');
    ok(FX.headingClash('Helikon-Tex Gunfighter', 'ΜΠΟΥΦΑΝ HELIKON-TEX GUNFIGHTER ΜΑΥΡΟ') === null && FX.headingClash('Χαρακτηριστικά', 'ΜΠΟΥΦΑΝ HELIKON-TEX').generic, 'επικεφαλίδα που λέει λιγότερα: ακολουθεί τον τίτλο · γενική επικεφαλίδα: δεν αγγίζεται');
  }

  section('Σελίδες από το εξωτερικό AI: τις ανοίγει και τις κρίνει το ΠΡΟΓΡΑΜΜΑ');
  const u = X.checkUrls(['https://www.google.com/search?q=x', 'https://www.skroutz.gr/s/1', 'http://192.168.1.5/p', 'https://seatosummit.com/p/ultra', 'https://shop.example/catalogsearch/result?q=a', 'ftp://x.y/z', 'https://seatosummit.com/p/ultra']);
  ok(u.ok.length === 1 && u.bad.length === 5, 'μόνο δημόσιες σελίδες προϊόντων (όχι αναζήτηση / σύγκριση / ιδιωτικές / διπλές)', JSON.stringify(u));
  const fakeExtract = { fromUrl: async (url) => (/ultra/.test(url) ? { url, name: 'Sea to Summit Ultra Sil Dry Sack 20L', brand: 'Sea to Summit', code: 'AUDS20', ean: '9327868041298', images: [] } : { url, name: 'Something else entirely', brand: 'Other' }) };
  store.update(X.RESULTS, {}, (d) => { d.leads = d.leads || {}; d.leads['sf:5'] = { urls: ['https://other.example/x'], state: 'waiting', model: 'GPT', at: new Date().toISOString() }; return d; });
  const lr = await X.runLeads(null, { extract: fakeExtract });
  const L = store.read(X.RESULTS).leads;
  ok(lr.looked === 2 && L['sf:1'].state === 'found' && L['sf:5'].state === 'none', 'ίδιο προϊόν → πηγή · άλλο προϊόν → όχι (με τον λόγο)', JSON.stringify([lr, L['sf:1'].state, L['sf:5'].state]));
  const ec = store.read(fx.CACHE);
  ok(ec.products['sf:1'] && ec.products['sf:1'].src.level === 'medium' && /εξωτερικό AI/.test(ec.products['sf:1'].src.label) && !ec.products['sf:5'], 'η σελίδα γίνεται πηγή «μία πηγή» (μέτρια), μόνο όταν το πρόγραμμα βρει ίδιο προϊόν');

  section('Αντιστοιχίες: γνώμη, ποτέ «ίδιο» από μόνη της');
  const AE = require('../lib/aiescalate');
  AE.fromTrace('sf:6', { name: 'ΖΩΝΗ 5.11 TACTICAL MAVERICK', brand: '5.11 TACTICAL' }, { pages: [{ url: 'https://shop.example/maverick', host: 'shop.example', outcome: 'similar', title: '5.11 Maverick Belt', ai: { hard: true, verdict: 'exact', by: 'qwen2.5:7b', first: { verdict: 'similar', by: 'qwen2.5:3b' } } }] });
  const mp = X.issue('matches');
  ok(mp.n === 1 && /CONDOR ≠ PENTAGON/.test(mp.text), 'πακέτο με τις δύσκολες περιπτώσεις και τον κανόνα των μαρκών');
  const rm = X.importAnswer(JSON.stringify({ pack: mp.id, answers: [{ id: 'M1', verdict: 'family', why: 'άλλο μέγεθος' }] }), { model: 'Claude' });
  const it = Object.values(store.read(AE.KEY).items)[0];
  ok(rm.accepted.length === 1 && it.claude && it.claude.verdict === 'family', 'η απάντηση πάει δίπλα στην περίπτωση ως γνώμη', JSON.stringify(it.claude));
  const bad = X.importAnswer(JSON.stringify({ pack: mp.id, answers: [{ id: 'M1', verdict: 'maybe' }] }), {});
  ok(bad.rejected.length === 1, 'άκυρη απάντηση αντιστοίχισης: απορρίπτεται');

  section('Prompt επισκευής: προβλήματα λογικής, κανόνες, τι να παραδώσει — χωρίς μυστικά');
  require('../lib/events').record({ severity: 'error', service: 'search', code: 'SEARCH_DOWN_BING', message: 'Bing αποτυγχάνει password=hunter2 token=abc' });
  const sp = X.issue('system', { diagnostics: 'ΔΙΑΓΝΩΣΗ' });
  ok(/CLAUDE\.md/.test(sp.text) && /ΕΠΙΒΕΒΑΙΩΜΕΝΟ/.test(sp.text) && /τεστ/.test(sp.text) && /workerrev/.test(sp.text) && /δεν γράφει ποτέ στα sites/.test(sp.text), 'ζητά αιτία με απόδειξη, γενική λογική, τεστ, και τους κανόνες που δεν αλλάζουν');
  ok(/Κανόνες που λείπουν/.test(sp.text) && /BENELLI/.test(sp.text), 'βάζει τα «κανόνες που λείπουν» με πραγματικά παραδείγματα', sp.text.slice(-600));
  ok(!/hunter2/.test(sp.text), 'κανένας κωδικός / token στο κείμενο (περνά από events.redact)');

  section('(2/12 «δεν λιγοστεύουν από το εξωτερικό AI — θέλω να είναι αληθινά»)');
  {
    const before = (X.view().rows.find((r) => r.id === 'brands') || {}).n;
    const pk2 = X.issue('brands', { n: 50 });
    const ids = pk2.text.match(/^B\d+/gm) || [];
    const lines = ids.map((id) => `${id} | SKIP | δεν φαίνεται`).join('\n');
    X.importAnswer(`PACK ${pk2.id}\n${lines}`, { model: 'GPT' });
    const v2 = X.view().rows.find((r) => r.id === 'brands');
    ok(before > 0 && v2.n === 0 && v2.tried.skipped >= before, 'ό,τι απαντήθηκε («δεν ήξερε» / δεκτό / απορρίφθηκε) δεν ξαναστέλνεται 14 μέρες: το «για αποστολή» μειώνεται', JSON.stringify([before, v2.n, v2.tried]));
    ok(!X.issue('brands', { n: 50 }).n, 'και δεν μπαίνει ξανά σε νέο πακέτο');
  }

  section('Ιστορικό');
  const vv = X.view();
  ok(vv.last.length >= 4 && vv.leads.found === 1 && vv.proposals >= 2, 'τελευταίες απαντήσεις, σελίδες, προτάσεις', JSON.stringify([vv.last.length, vv.leads, vv.proposals]));

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('  FAIL εξαίρεση: ' + (e.stack || e)); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
