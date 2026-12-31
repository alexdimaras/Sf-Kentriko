'use strict';
// SF Κέντρο — δουλειά καταλόγου από την Υγεία / το Κέντρο εργασιών (9/12): ενοποίηση κατηγοριών (lib/catmerge,
// ΜΟΝΟ από τα δικά μας δεδομένα), περιγραφές κατηγοριών στο ύφος μας (lib/catdesc, μόνο από δικά μας κείμενα και
// προϊόντα), «Έλεγξε τη μάρκα» στο internet (lib/brandcheck, με ψεύτικες απαντήσεις μηχανών), κουμπιά ανά προϊόν
// στις λίστες της Υγείας (cataloghealth.items με acts). Μικρός ΣΥΝΘΕΤΙΚΟΣ κατάλογος με τα μοτίβα των πραγματικών
// (ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ δύο φορές, ΣΑΚΙΔΙΑ › ΣΑΚΙΔΙΑ, κρυφά προϊόντα, MPACT 2 / MPACT 3). Κανένα δίκτυο, κανένα site.
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-catwork-'));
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
const P = (id, name, brand, cats) => ({ id, name, brand: brand || '', sku: '', type: 'simple', cats, images: [], attrs: [], desc: '', short: '' });
const OWN_LOGO = 'https://specialforces.gr/wp-content/uploads/pentagon-logo.png';
const SF = {
  site: 'sf', syncedAt: '2026-12-09T10:00:00Z',
  categories: [
    { id: 1, name: 'ΕΝΔΥΣΗ', parent: 0 },
    { id: 2, name: 'ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ', parent: 1, count: 2 }, { id: 3, name: 'ΠΥΡΟΣΒΕΣΤΙΚΟ  ΣΩΜΑ', parent: 1, count: 1 },
    { id: 4, name: 'MPACT 2', parent: 1 }, { id: 5, name: 'MPACT 3', parent: 1 },
    { id: 10, name: 'ΣΑΚΙΔΙΑ', parent: 0 }, { id: 11, name: 'ΣΑΚΙΔΙΑ', parent: 10, desc: '<p>Σακίδια πλάτης για κάθε απόσταση και κάθε αποστολή στο πεδίο, από μικρά έως πολύ μεγάλα.</p>' },
    { id: 20, name: 'ΚΑΡΑΜΠΙΝΕΣ', parent: 0 },
    { id: 21, name: 'ΚΑΡΑΜΠΙΝΕΣ BENELLI', parent: 20, count: 2 }, { id: 22, name: 'ΚΑΡΑΜΠΙΝΕΣ BERETTA BENELLI IBERICA', parent: 20, count: 3 },
    { id: 30, name: 'ΚΑΘΑΡΙΣΤΙΚΑ', parent: 0 }, { id: 31, name: 'HOPPES', parent: 30, count: 2 }, { id: 32, name: "HOPPE'S", parent: 30, count: 0 },
    // (catdesc: the kind's own words, the brand's own words in another kind, a logo of ANOTHER site that is never taken)
    { id: 50, name: 'ΜΠΟΥΦΑΝ', parent: 0, desc: '<p>Θα βρείτε μπουφάν και αδιάβροχα για κάθε εποχή και για κάθε χρήση στην ύπαιθρο.</p>' },
    { id: 51, name: 'PENTAGON', parent: 50 },
    { id: 60, name: 'ΓΑΝΤΙΑ', parent: 0 },
    { id: 61, name: 'PENTAGON', parent: 60, desc: '<h2 style="text-align: center"><img src="https://findlogos.example.com/pentagon.png" /></h2><h2 style="text-align: center">Γάντια PENTAGON</h2><p style="text-align: center">Τα γάντια της PENTAGON αντέχουν σε κάθε δουλειά και κάθε καιρό.</p>' },
    { id: 90, name: 'ΜΑΧΑΙΡΙΑ', parent: 0, desc: '<h2 style="text-align: center">Μαχαίρια</h2><p style="text-align: center">Μαχαίρια και σουγιάδες για κάθε δουλειά στο πεδίο και στην πόλη.</p>' },
    { id: 70, name: 'ΑΡΒΥΛΑ', parent: 0 },
    { id: 71, name: 'PENTAGON', parent: 70, desc: `<h2 style="text-align: center"><img src="${OWN_LOGO}" /></h2><h2 style="text-align: center">Άρβυλα PENTAGON</h2><p style="text-align: center">Η PENTAGON σχεδιάζει εξοπλισμό για επαγγελματίες και λάτρεις της φύσης από το 2006. Τα άρβυλα της PENTAGON είναι άνετα για πολλές ώρες πορείας.</p>` },
  ],
  products: [
    P(1, 'ΜΠΟΥΦΑΝ ΠΥΡΟΣΒΕΣΤΙΚΟΥ ALPHA', '', [1, 2]), P(2, 'ΜΠΟΥΦΑΝ ΠΥΡΟΣΒΕΣΤΙΚΟΥ BETA', '', [1, 2]), P(3, 'ΠΑΝΤΕΛΟΝΙ ΠΥΡΟΣΒΕΣΤΙΚΟΥ GAMMA', '', [1, 3]),
    P(4, 'ΜΠΛΟΥΖΑ MPACT 2 ΜΑΥΡΗ', 'MECHANIX', [1, 4]), P(5, 'ΜΠΛΟΥΖΑ MPACT 3 ΜΑΥΡΗ', 'MECHANIX', [1, 5]),
    P(10, 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ ALFA 30L', '', [10]), P(11, 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ BRAVO 45L', '', [10, 11]),
    P(20, 'ΚΑΡΑΜΠΙΝΑ BENELLI M2', 'BENELLI', [20, 21]), P(21, 'ΚΑΡΑΜΠΙΝΑ BENELLI M4', 'BENELLI', [20, 21]),
    P(30, 'ΚΑΘΑΡΙΣΤΙΚΟ HOPPES NO 9', 'HOPPES', [30, 31]), P(31, 'ΛΑΔΙ HOPPES ELITE', 'HOPPES', [30, 31]),
    P(50, 'ΜΠΟΥΦΑΝ PENTAGON ARTAXES SOFTSHELL ΜΑΥΡΟ', 'PENTAGON', [50, 51]), P(51, 'ΜΠΟΥΦΑΝ PENTAGON HYDRA SOFTSHELL ΧΑΚΙ', 'PENTAGON', [50, 51]),
    // (9/12: a code written like a model name, after the model's name — its sibling C216GP says it is an item number)
    Object.assign(P(80, 'ΣΟΥΓΙΑΣ SPYDERCO EFFICIENT G-10 BLACK BLADE PLAIN C216GPBBK', 'SPYDERCO', [90]), { sku: 'C216GPBBK', desc: '<h2>Σουγιάς Spyderco Efficient G-10 Black Blade Plain C216gpbbk</h2><p>Ο σουγιάς Efficient έχει λάμα από ατσάλι και λαβή G-10 που κρατά σταθερά.</p>' }),
    Object.assign(P(81, 'ΣΟΥΓΙΑΣ SPYDERCO EFFICIENT G-10 BLACK PLAIN C216GP', 'SPYDERCO', [90]), { sku: 'C216GP' }),
    Object.assign(P(82, 'ΦΑΚΟΣ NITECORE MULTI TASK HYBRID MH40PRO', 'NITECORE', [90]), { sku: 'MH40PRO' }),
    P(60, 'ΓΑΝΤΙΑ PENTAGON DUTY ΜΑΥΡΑ', 'PENTAGON', [60, 61]), P(70, 'ΑΡΒΥΛΑ PENTAGON ACHILLES ΜΑΥΡΑ', 'PENTAGON', [70, 71]),
  ],
};
const before = JSON.stringify(SF);
store.write('catalog-sf', SF);
store.write('catalog-st', { site: 'st', syncedAt: null, categories: [], products: [] });

const CM = require('../lib/catmerge');
const CD = require('../lib/catdesc');
const BC = require('../lib/brandcheck');

(async () => {
  section('Ενοποίηση κατηγοριών — πότε δύο κατηγορίες είναι μία');
  {
    const same = (a, b) => CM.sameCategory(a, b);
    ok(same('ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ', 'ΠΥΡΟΣΒΕΣΤΙΚΟ  ΣΩΜΑ').sure && same("HOPPE'S", 'HOPPES').how === 'same', '1. το ίδιο όνομα (κενά / σημεία): σίγουρα ίδιες');
    ok(same('ΖΩΝΗ', 'ΖΩΝΕΣ').how === 'stem' && same('ΜΑΧΑΙΡΙΑ ΠΤΥΣΣΟΜΕΝΑ', 'ΠΤΥΣΣΟΜΕΝΑ ΜΑΧΑΙΡΙΑ').how === 'order', '2. ενικός / πληθυντικός και ίδιες λέξεις με άλλη σειρά: ίδιες');
    const typo = same('MAGAZINES', 'MAGAZNES');
    ok(typo && typo.how === 'typo' && !typo.sure, '3. ένα γράμμα διαφορά: «μάλλον ορθογραφικό», ΟΧΙ σίγουρο', JSON.stringify(typo));
    ok(!same('MPACT 2', 'MPACT 3') && !same('GRADE I', 'GRADE II') && !same('ΑΕΡΟΒΟΛΑ 4.5MM', 'ΑΕΡΟΒΟΛΑ 5.5MM'), '4. αριθμός ή λατινικός αριθμός = δύο διαφορετικές κατηγορίες');
    ok(!same('ΣΑΚΙΔΙΑ', 'ΣΤΡΑΤΙΩΤΙΚΑ ΣΑΚΙΔΙΑ') && !CM.similarCategory('ΖΩΝΕΣ', 'ΖΩΝΕΣ ΕΞΑΡΤΗΣΗΣ ΑΣΤΥΝΟΜΙΑΣ') && !CM.similarCategory('MPACT', 'MPACT 2'), '5. η γενική και ένα είδος της (ελληνική λέξη / αριθμός) δεν είναι «ίδιες» ούτε «παρόμοιες»');
    const sim = CM.similarCategory('ΤΥΦΕΚΙΑ CZ', 'ΤΥΦΕΚΙΑ LUVO/CZ');
    ok(sim && sim.how === 'similar' && !sim.sure, '6. ΤΥΦΕΚΙΑ CZ / ΤΥΦΕΚΙΑ LUVO/CZ: «παρόμοιο», μόνο για ματιά', JSON.stringify(sim));
  }

  section('Ενοποίηση κατηγοριών — ομάδες από τον κατάλογο (μόνο δικά μας δεδομένα)');
  let fire;
  {
    const G = CM.groups('sf');
    fire = G.find((g) => g.kind === 'same' && g.keep.id === 2);
    ok(fire && fire.sure && fire.status === 'todo' && fire.others.length === 1 && fire.others[0].id === 3, '7. ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ ×2: μία ομάδα, κρατά αυτή με τα περισσότερα προϊόντα', JSON.stringify(fire && [fire.keep.id, fire.status]));
    ok(fire && fire.keep.label === 'ΠΥΡΟΣΒΕΣΤΙΚΟ ΣΩΜΑ #2' && fire.others[0].label === 'ΠΥΡΟΣΒΕΣΤΙΚΟ  ΣΩΜΑ #3', '8. ίδιο όνομα: ξεχωρίζουν με τον αριθμό τους', JSON.stringify(fire && [fire.keep.label, fire.others[0].label]));
    const mv = fire.others[0].acts.filter((a) => a.do === 'many');
    ok(mv.length === 1 && mv[0].field === 'cats' && mv[0].value.id === 2 && mv[0].value.add && mv[0].value.remove[0] === 3 && mv[0].items.length === 1 && mv[0].items[0].id === 3 && mv[0].primary, '9. «Μετακίνησε»: τα προϊόντα της μίας στην άλλη, με την υπάρχουσα έγκριση (cats add/remove)· χωρίς «ή κράτα την άλλη» όταν τα ονόματα είναι ίδια', JSON.stringify(fire.others[0].acts.map((a) => a.label)));
    ok(!G.some((g) => [g.keep.id, ...g.others.map((o) => o.id)].includes(4)), '10. MPACT 2 / MPACT 3: καμία ομάδα');
    const bag = G.find((g) => g.kind === 'parent');
    ok(bag && bag.keep.id === 10 && bag.keep.label === 'ΣΑΚΙΔΙΑ (γονική)' && bag.others[0].label === 'ΣΑΚΙΔΙΑ (υποκατηγορία)' && !bag.sure, '11. ΣΑΚΙΔΙΑ › ΣΑΚΙΔΙΑ: τα προϊόντα στη γονική, για απόφαση (όχι «σίγουρο»)', JSON.stringify(bag && [bag.keep.label, bag.others[0].label]));
    ok(bag && bag.others[0].acts.some((a) => a.do === 'link' && /έχει περιγραφή/.test(a.label)), '12. η υποκατηγορία έχει περιγραφή και η γονική όχι: «αντέγραψέ τη πρώτα»');
    const ben = G.find((g) => g.others.some((o) => o.id === 22) || g.keep.id === 22);
    ok(ben && ben.kind === 'similar' && ben.status === 'hidden' && ben.others[0].acts[0].do === 'link' && /κρυφά/.test(ben.others[0].acts[0].note), '13. κατηγορία με 0 ορατά αλλά 3 στο WooCommerce: ΟΧΙ «σβήσε την» — «μετακίνησέ τα εκεί πρώτα»', JSON.stringify(ben && [ben.status, ben.others[0].acts.map((a) => a.label)]));
    const hop = G.find((g) => g.keep.id === 31);
    ok(hop && hop.status === 'empty' && hop.others[0].acts.some((a) => a.do === 'link' && /Σβήσε την άδεια/.test(a.label) && /wp-admin\/term\.php\?taxonomy=product_cat&tag_ID=32/.test(a.url)), '14. άδεια κατηγορία: σύνδεσμος για να τη σβήσεις ΕΣΥ στο WooCommerce (το πρόγραμμα δεν σβήνει)', JSON.stringify(hop && hop.others[0].acts));
    ok(G[0].status === 'todo', '15. πρώτα οι ομάδες με προϊόντα προς μετακίνηση');
  }

  section('Ενοποίηση κατηγοριών — έγκριση, «Όχι, είναι διαφορετικές», αναίρεση');
  {
    const fixes = require('../lib/fixes');
    const a = fire.others[0].acts.find((x) => x.do === 'many');
    const dry = fixes.setManualMany(a.items, 'cats', a.value, 'owner', { dry: true, via: a.via });
    ok(dry && !(store.read('fixes-manual', {})['sf:3'] || {}).cats, '16. προεπισκόπηση: τίποτα δεν εγκρίθηκε ακόμα', JSON.stringify(dry).slice(0, 200));
    fixes.setManualMany(a.items, 'cats', a.value, 'owner', { via: a.via });
    const man = (store.read('fixes-manual', {})['sf:3'] || {}).cats;
    ok(man && man.to && man.to.remove && man.to.remove.map(Number).includes(3), '17. έγκριση: το προϊόν φεύγει από την #3 (περιμένει το αρχείο των Διορθώσεων)', JSON.stringify(man));
    const g2 = CM.groups('sf').find((g) => g.keep.id === 2);
    ok(g2 && g2.status === 'waiting' && g2.moving === 0 && g2.waiting === 1 && g2.others[0].acts.some((x) => /Μετά την εισαγωγή/.test(x.label)), '18. μετά την έγκριση: «περιμένει το αρχείο» και μετά «σβήσε την άδεια»', JSON.stringify(g2 && [g2.status, g2.others[0].acts.map((x) => x.label)]));
    const key = CM.groups('sf').find((g) => g.kind === 'similar').key;
    CM.decide(key, 'different', 'owner');
    ok(CM.groups('sf').find((g) => g.key === key).status === 'no', '19. «Όχι, είναι διαφορετικές»: η ομάδα φεύγει στο τέλος (θυμάται την απάντηση)');
    CM.decide(key, 'undo', 'owner');
    ok(CM.groups('sf').find((g) => g.key === key).status !== 'no', '20. αναίρεση: η ομάδα ξαναεμφανίζεται');
    let threw = false;
    try { CM.decide('xx:1-2', 'different', 'owner'); } catch (_) { threw = true; }
    ok(threw, '21. άγνωστο κλειδί ομάδας: απορρίπτεται');
    const s = CM.summary('sf');
    ok(s.groups >= 4 && s.waiting >= 1, '22. σύνοψη για το Κέντρο εργασιών', JSON.stringify(s));
  }

  section('Περιγραφές κατηγοριών — το ύφος μας και κείμενο ΜΟΝΟ από δικά μας στοιχεία');
  {
    const p = CD.parse(SF.categories.find((c) => c.id === 71).desc);
    ok(p.logo === OWN_LOGO && p.heading === 'Άρβυλα PENTAGON' && p.center && p.paras.length === 1, '23. ανάγνωση περιγραφής: λογότυπο, τίτλος, κέντρο, παράγραφος', JSON.stringify(p));
    const st = CD.style('sf', { cats: SF.categories });
    ok(st.n === 5 && st.logo === 40 && st.center === 60 && st.heading === 60, '24. το ύφος μετριέται από τις δικές μας περιγραφές', JSON.stringify(st));
    const F = CD.facts('sf', { id: 51 });
    ok(F.brandKey === 'PENTAGON' && F.kind === 'ΜΠΟΥΦΑΝ', '25. μάρκα από την κατηγορία, είδος από τη γονική', JSON.stringify([F.brandKey, F.kind]));
    ok(F.brandSays.length === 1 && /σχεδιάζει εξοπλισμό/.test(F.brandSays[0].text) && F.brandSays[0].from === 'ΑΡΒΥΛΑ › PENTAGON', '26. πρόταση για τη μάρκα από δική μας περιγραφή, με την πηγή της', JSON.stringify(F.brandSays));
    ok(!F.brandSays.some((x) => /άρβυλα|γάντια/i.test(x.text)), '27. ΠΟΤΕ πρόταση για άλλο είδος (τα άρβυλα / τα γάντια της μάρκας δεν πάνε στα μπουφάν)', JSON.stringify(F.brandSays.map((x) => x.text)));
    ok(F.logo === OWN_LOGO, '28. λογότυπο μόνο από το δικό μας site (όχι από ξένο)', F.logo);
    ok(F.kindSays.length === 1 && /μπουφάν και αδιάβροχα/.test(F.kindSays[0].text), '29. πρόταση για το είδος από τη γονική');
    ok(F.materials.includes('SOFTSHELL'), '30. υλικά μόνο όταν τα γράφουν ≥2 προϊόντα', JSON.stringify(F.materials));
    const d = CD.compose(F, st);
    ok(d.heading === 'Μπουφάν PENTAGON' && /<h2 style="text-align: center"><img src="https:\/\/specialforces\.gr\//.test(d.html) && /Διαθέσιμα σε SOFTSHELL, ανάλογα με το μοντέλο\./.test(d.html) && !d.thin, '31. κείμενο στο ύφος μας: λογότυπο, «Είδος ΜΑΡΚΑ», παράγραφος στο κέντρο', d.html);
    ok(d.sources.length >= 3 && d.sources.every((x) => /δική σας|τίτλοι|το ίδιο με/.test(x.from)), '32. κάθε πρόταση με την πηγή της', JSON.stringify(d.sources));
    const thin = CD.compose({ name: 'ΧΧΧ', kind: 'ΠΑΓΟΥΡΙΑ', brand: '', brandSays: [], kindSays: [], materials: [] }, st);
    ok(thin.thin && /Δείτε όλα τα διαθέσιμα μοντέλα/.test(thin.text), '33. χωρίς στοιχεία: μία απλή πρόταση, τίποτα επινοημένο');
  }

  section('Περιγραφές κατηγοριών — έγκριση / έγινε / αναίρεση');
  {
    const L = CD.list('sf', { withNew: false });
    const it = L.items.find((x) => x.id === 51);
    ok(it && it.state === 'draft' && it.acts.some((a) => a.do === 'catdesc' && a.verdict === 'approve') && it.acts.some((a) => a.do === 'catdesc-edit'), '34. κατηγορία χωρίς περιγραφή: έτοιμο κείμενο με «Έγκριση» / «Αλλαγή»', JSON.stringify(it && it.acts.map((a) => a.label)));
    ok(!L.items.some((x) => x.id === 71 || x.id === 61), '35. όσες έχουν ήδη περιγραφή δεν ξαναγράφονται');
    let threw = false;
    try { CD.decide({ key: it.key, verdict: 'done' }, 'owner'); } catch (_) { threw = true; }
    ok(threw, '36. «Έγινε» χωρίς έγκριση: απορρίπτεται');
    CD.decide({ key: it.key, verdict: 'approve', html: it.html + '<script>alert(1)</script>', id: 51, path: it.path }, 'owner');
    const ap = CD.list('sf', { withNew: false }).items.find((x) => x.id === 51);
    ok(ap.state === 'approved' && ap.acts[0].do === 'copy' && !/<script/i.test(ap.html) && ap.acts.some((a) => a.do === 'link' && /tag_ID=51/.test(a.url)), '37. έγκριση: «Αντιγραφή HTML» (καθαρό) + σύνδεσμος στην κατηγορία του WooCommerce', JSON.stringify(ap.acts.map((a) => a.label)));
    ok(CD.summary('sf').approved === 1, '38. σύνοψη: 1 εγκεκριμένη για επικόλληση');
    CD.decide({ key: it.key, verdict: 'done' }, 'owner');
    ok(!CD.list('sf', { withNew: false }).items.some((x) => x.id === 51), '39. «Έγινε, την πέρασα»: φεύγει από τη λίστα');
    CD.decide({ key: it.key, verdict: 'undo' }, 'owner');
    ok(CD.list('sf', { withNew: false }).items.find((x) => x.id === 51).state === 'draft', '40. αναίρεση: ξανά πρόχειρο');
  }

  section('«Έλεγξε τη μάρκα» — μόνο ό,τι δείχνουν τα αποτελέσματα');
  {
    const off = { url: 'https://www.nordkap-outdoor.com/', title: 'NORDKAP Outdoor — official site', snippet: 'NORDKAP jackets and fleece' };
    const a = { url: 'https://shop-alpha.gr/nordkap-alpha', title: 'Ζακέτα NORDKAP ALPHA', snippet: '' };
    const b = { url: 'https://outdoor-beta.de/p/nordkap-omega', title: 'NORDKAP Omega Jacke', snippet: '' };
    const v = BC.judge('NORDKAP', [off, a, b]);
    ok(v.verdict === 'verified' && v.official.host === 'nordkap-outdoor.com' && v.independent === 2, '41. δικό της site + 2 ανεξάρτητα καταστήματα = επαληθευμένη', JSON.stringify(v));
    const one = BC.judge('NORDKAP', [off, a, Object.assign({}, a, { url: 'https://shop-alpha.gr/other' })]);
    ok(one.verdict === 'small' && one.independent === 1, '42. δύο σελίδες του ίδιου καταστήματος = μία πηγή', JSON.stringify(one));
    const mk = BC.judge('NORDKAP', [off, a, { url: 'https://www.amazon.de/dp/X1', title: 'NORDKAP jacket' }, { url: 'https://www.skroutz.gr/s/1/nordkap.html', title: 'NORDKAP' }, { url: 'https://www.specialforces.gr/p/nordkap', title: 'NORDKAP' }]);
    ok(mk.verdict === 'small' && mk.independent === 1, '43. marketplace, σύγκριση τιμών και τα δικά μας sites δεν μετράνε', JSON.stringify(mk.shops));
    const nf = BC.judge('ZEPHYRA', [{ url: 'https://example.org/a', title: 'Something else', snippet: '' }]);
    ok(nf.verdict === 'notfound', '44. καμία σελίδα δεν γράφει το όνομα: «Δεν βρέθηκε»');
    const twin = BC.judge('NORDKAP', [off, a, { url: 'https://nordkap-shop.de/x', title: 'NORDKAP shop' }]);
    ok(twin.verdict === 'small', '45. άλλο domain της ίδιας της μάρκας δεν είναι δεύτερο κατάστημα', JSON.stringify(twin.shops));
    let calls = 0;
    const rec = await BC.check('NORDKAP', { io: { search: async () => { calls++; return [off, a, b]; } }, noSave: true });
    // (14/12) the searches go out together (three at a time): the name and «official site» in one round, then stop
    ok(rec.verdict === 'verified' && calls === 2 && !BC.resultOf('NORDKAP'), '46. σταματά μόλις επαληθευτεί (ένας γύρος)· noSave = δεν γράφει', JSON.stringify([rec.verdict, calls]));
    const err = await BC.check('NORDKAP', { io: { search: async () => { throw new Error('429'); } }, noSave: true });
    ok(err.verdict === 'error', '47. οι μηχανές δεν απάντησαν: «Δεν έγινε ο έλεγχος» (όχι «δεν υπάρχει»)', err.verdict);
    // (11/12) every engine failed without an exception (network / pause): still no verdict — before: «Δεν βρέθηκε» for 60 days
    const silent = await BC.check('NORDKAP', { io: { search: async () => { const l = []; l.engines = [{ id: 'bing', state: 'error', kind: 'network' }, { id: 'ddg', state: 'blocked' }]; return l; } }, noSave: true });
    ok(silent.verdict === 'error', '47β. καμία μηχανή δεν απάντησε (χωρίς σφάλμα): «Δεν έγινε ο έλεγχος», όχι «Δεν βρέθηκε»', silent.verdict);
    const empty = await BC.check('ZEPHYRA', { io: { search: async () => { const l = []; l.engines = [{ id: 'bing', state: 'ok', n: 0 }]; return l; } }, noSave: true });
    ok(empty.verdict === 'notfound', '47γ. μηχανή απάντησε «0 αποτελέσματα»: «Δεν βρέθηκε»', empty.verdict);
    const acts = BC.actsOf(rec, 'NORDKAP');
    const reg = acts.find((x) => x.do === 'brand');
    ok(reg && reg.body.known && reg.body.verdict === 'same' && reg.body.names[0] === 'NORDKAP' && /nordkap-outdoor/.test(reg.body.source), '48. «Καταχώρησε ως μάρκα» = κλικ του ανθρώπου, με το site της ως πηγή', JSON.stringify(reg));
    const Br = require('../lib/brands');
    const r = Br.decide(reg.body, 'owner');
    ok(r && r.known && Br.resolve('NORDKAP') && Br.resolve('NORDKAP').canon === 'NORDKAP', '49. καταχωρήθηκε στο μητρώο μαρκών', JSON.stringify(Br.resolve('NORDKAP')));
    Br.decide({ verdict: 'undo', id: r.id, names: ['NORDKAP'] }, 'owner');
    ok(!Br.resolve('NORDKAP') || Br.resolve('NORDKAP').origin === 'seed', '50. αναιρείται');
  }

  section('Υγεία καταλόγου — κουμπιά ανά προϊόν στη λίστα');
  {
    const H = require('../lib/cataloghealth');
    store.write(H.KEY, { last: { at: '2026-12-09T10:00:00Z', metrics: { 'no-brand': { n: 1, items: [{ site: 'sf', id: 10, name: 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ ALFA 30L' }] } } } });
    const L = H.items('no-brand', 'sf', { acts: true });
    const x = L.items[0];
    ok(L.field === 'brand' && x && x.acts.some((a) => a.do === 'edit' && a.field === 'brand') && x.acts.some((a) => a.do === 'research'), '51. προϊόν χωρίς πρόταση: «Γράψε τη μάρκα» και «Έρευνα internet» εκεί που το βλέπεις', JSON.stringify(x && x.acts));
  }

  section('Κωδικός στον τίτλο που μοιάζει με μοντέλο (C216GPBBK) · ο τίτλος παίρνει μαζί του την επικεφαλίδα της περιγραφής');
  {
    const CK = require('../lib/checks');
    const catalog = require('../lib/catalog');
    const ctx = CK.titleContext('sf');
    const p80 = catalog.byId('sf').get(80);
    const tf = CK.titleFix(p80, ctx);
    ok(tf.fix === 'ΣΟΥΓΙΑΣ SPYDERCO EFFICIENT G-10 BLACK BLADE PLAIN' && tf.steps.some((x) => x.kind === 'code' && x.level === 'medium'), '53. C216GPBBK στο τέλος, με αδελφό κωδικό C216GP του ίδιου μοντέλου (EFFICIENT): πρόταση να φύγει, για έλεγχο (όχι σίγουρη)', JSON.stringify(tf));
    ok(!CK.codesInTitle('ΦΑΚΟΣ NITECORE MULTI TASK HYBRID MH40PRO', catalog.byId('sf').get(82), ctx).length, '54. MH40PRO (το όνομα του μοντέλου, χωρίς αδελφό κωδικό) μένει στον τίτλο');
    const fixes = require('../lib/fixes');
    fixes.invalidate();
    const r = fixes.setManual('sf', 80, 'name', tf.fix, 'owner');
    const man = (store.read('fixes-manual', {})['sf:80'] || {}).desc;
    ok(r.headings === 1 && man && /^<h2>Σουγιάς Spyderco Efficient G-10 Black Blade Plain<\/h2>/.test(man.to.html) && /λαβή G-10/.test(man.to.html), '55. αλλάζεις τον τίτλο: η επικεφαλίδα της περιγραφής ακολουθεί αμέσως (το υπόλοιπο κείμενο ίδιο)', JSON.stringify(man));
    ok((store.read('fixes', {})['sf:80:desc'] || {}).status === 'approved', '56. και εγκρίνεται μαζί του');
    fixes.decide(['sf:80:name'], 'pending', 'owner');
    ok(!(store.read('fixes-manual', {})['sf:80'] || {}).desc && !(store.read('fixes', {})['sf:80:desc']), '57. «Αναίρεση» του τίτλου: φεύγει και η επικεφαλίδα που τον ακολούθησε');
    fixes.setManual('sf', 80, 'desc', '<h2>Δική μου επικεφαλίδα για τον σουγιά</h2><p>Δικό μου κείμενο για τον σουγιά, γραμμένο με το χέρι.</p>', 'owner');
    const r2 = fixes.setManual('sf', 80, 'name', tf.fix, 'owner');
    ok(!r2.headings && /Δική μου επικεφαλίδα/.test(store.read('fixes-manual', {})['sf:80'].desc.to.html), '58. περιγραφή που έγραψες εσύ: ο τίτλος δεν τη γράφει από πάνω', JSON.stringify(r2));
    fixes.decide(['sf:80:name', 'sf:80:desc'], 'pending', 'owner');
  }

  section('Κωδικός είδους στο τέλος του τίτλου (MBKWPBK, 917SBK, 7949): πρόταση για έλεγχο · το όνομα του μοντέλου μένει');
  {
    const CK = require('../lib/checks');
    const catalog = require('../lib/catalog');
    const fixes = require('../lib/fixes');
    const brands = new Set(['SPYDERCO', 'NITECORE', 'BENCHMADE', 'TASMANIANTIGER', 'TCH', 'LEGEND', 'FALCON']);
    const hab = (o) => ({ brands, habits: new Map(Object.entries(o)) });
    const MB = 'ΣΟΥΓΙΑΣ SPYDERCO MANBUG FRN BLACK WHARNCLIFFE BLACK BLADE PLAIN MBKWPBK';
    const mb = CK.codesInTitle(MB, { sku: 'MBKWPBK', brand: 'SPYDERCO' }, hab({ SPYDERCO: { n: 154, slot: 0 } }));
    ok(mb.join() === 'MBKWPBK' && mb.reasons.join() === 'habit', '60. MBKWPBK (μόνο γράμματα) μετά το όνομα MANBUG, μάρκα που γράφει τον κωδικό μετά το όνομα (0 από 154): βρίσκεται', JSON.stringify(mb));
    const tf = CK.titleFix({ name: MB, sku: 'MBKWPBK', brand: 'SPYDERCO' }, Object.assign(CK.titleContext('sf'), hab({ SPYDERCO: { n: 154, slot: 0 } })));
    const st = tf.steps.find((x) => x.kind === 'code');
    ok(tf.fix === 'ΣΟΥΓΙΑΣ SPYDERCO MANBUG FRN BLACK WHARNCLIFFE BLACK BLADE PLAIN' && st && st.level === 'medium' && /0 από 154/.test(st.why), '61. πρόταση τίτλου χωρίς τον κωδικό, για έλεγχο (όχι σίγουρη), με τον λόγο σε αριθμούς', JSON.stringify(tf));
    ok(!CK.codesInTitle(MB, { sku: 'MBKWPBK', brand: 'SPYDERCO' }, CK.codeContext()).length && CK.codeHabits().get('SPYDERCO').n === 2, '62. συνήθεια μάρκας μόνο με 10+ τίτλους (εδώ 2): χωρίς αυτήν, ο κωδικός μόνο-γράμματα μένει', JSON.stringify(CK.codeHabits().get('SPYDERCO')));
    ok(!CK.codesInTitle('ΦΑΚΟΣ NITECORE MULTI TASK HYBRID MH40PRO', { sku: 'MH40PRO', brand: 'NITECORE' }, hab({ NITECORE: { n: 173, slot: 89 } })).length, '63. MH40PRO: η NITECORE γράφει τον κωδικό εκεί που μπαίνει το όνομα (89 από 173) — μένει');
    const tr = CK.codesInTitle('ΣΟΥΓΙΑΣ BENCHMADE TRIAGE 917SBK', { sku: '917SBK', brand: 'BENCHMADE' }, hab({}));
    ok(tr.join() === '917SBK' && tr.reasons.join() === 'shape', '64. 917SBK μετά το TRIAGE: σχήμα κωδικού είδους (αριθμός + γράμματα) — βρίσκεται', JSON.stringify(tr));
    const tt = CK.codesInTitle('ΖΩΝΗ TASMANIAN TIGER HYP BELT 30MM 7949', { sku: '7949', brand: 'TASMANIAN TIGER' }, hab({}));
    ok(tt.join() === '7949', '65. σκέτος αριθμός-κωδικός (7949) μετά το HYP BELT: βρίσκεται (το 30MM μένει)', JSON.stringify(tt));
    ok(CK.codesInTitle('ΣΟΥΓΙΑΣ BENCHMADE REDOUBT 430BK BLACK PLAIN', { sku: '430BK', brand: 'BENCHMADE' }, hab({})).join() === '430BK' && !CK.codesInTitle('ΣΟΥΓΙΑΣ BENCHMADE FULL IMMUNITY 290BK CRATER BLUE', { sku: '290BK', brand: 'BENCHMADE' }, hab({})).length, '66. μετά τον κωδικό μόνο χρώματα (BLACK PLAIN): βρίσκεται· άλλες λέξεις (CRATER): μένει');
    ok(!CK.codesInTitle('ΧΕΙΡΟΠΕΔΕΣ ΑΛΟΥΜΙΝΟΥ TCH930', { sku: 'TCH930', brand: 'TCH' }, hab({ TCH: { n: 20, slot: 0 } })).length && !CK.codesInTitle('ΣΑΚΙΔΙΟ LEGEND PATROKLOS', { sku: 'PATROKLOS', brand: 'LEGEND' }, hab({ LEGEND: { n: 20, slot: 0 } })).length, '67. κωδικός που είναι το μόνο όνομα (TCH930, PATROKLOS): μένει');
    ok(!CK.codesInTitle('NIGHT VISION FALCON OPTICS NV007', { sku: 'NV007', brand: 'FALCON' }, hab({ FALCON: { n: 6, slot: 0 } })).length, '68. λίγοι τίτλοι της μάρκας (6): καμία συνήθεια — NV007 μένει');
    const q = require('../lib/quality');
    const qa = (id) => q.report('sf', id).areas.filter((x) => /κωδικ/.test(x.text));
    ok(qa(82).some((x) => x.level === 'info' && /όνομα του μοντέλου/.test(x.text)) && qa(80).some((x) => x.level === 'warn' && /γράφει τον κωδικό/.test(x.text)), '69. η αναφορά λέει το ίδιο με τις προτάσεις: MH40PRO = όνομα μοντέλου (πληροφορία), C216GPBBK = κωδικός (με πρόταση)', JSON.stringify([qa(82), qa(80)]));
    const fake = (pid, to) => ({ id: 'sf:' + pid + ':name', site: 'sf', pid, name: 'X', field: 'name', label: 'Τίτλος', to, status: 'approved' });
    const g = fixes.exportGate('sf', [fake(82, 'ΦΑΚΟΣ NITECORE MULTI TASK HYBRID MH40PRO'), fake(80, 'ΣΟΥΓΙΑΣ SPYDERCO EFFICIENT G-10 BLACK BLADE PLAIN C216GPBBK')]);
    ok(g.blocked.length === 1 && g.blocked[0].pid === 80 && g.ok.some((x) => x.pid === 82), '70. τελικός έλεγχος: τίτλος με το όνομα του μοντέλου (MH40PRO) περνά· με κωδικό είδους κρατιέται', JSON.stringify(g));
  }

  const after = store.read('catalog-sf');
  // (the catalog keeps the descriptions packed — descZ — on its own: what a site shows is the products' names, brands,
  // categories and the category tree)
  const shown = (c) => JSON.stringify([c.products.map((p) => [p.id, p.name, p.brand, p.cats]), c.categories]);
  ok(shown(after) === shown(JSON.parse(before)), '71. ο κατάλογος (= τα sites) δεν άλλαξε: όλα περιμένουν το αρχείο / το κλικ σου');

  {
    section('Διορθώσεις — φίλτρα με μετρητές (ο μετρητής κάθε φίλτρου = ό,τι αφήνουν τα ΑΛΛΑ φίλτρα)');
    const fixes = require('../lib/fixes'), U = require('../lib/util');
    fixes.invalidate();
    const V = (q) => fixes.view(Object.assign({ site: 'sf', status: 'pending', per: 100 }, q));
    const v0 = V({});
    const F = v0.facets;
    const sum = (o) => Object.values(o).reduce((a, n) => a + n, 0);
    ok(v0.changes > 0 && v0.changes === v0.cards.reduce((a, c) => a + c.changes.length, 0) && v0.total === v0.cards.length, '72. «N προϊόντα · M αλλαγές»: οι αλλαγές = όσες έχουν οι κάρτες', JSON.stringify([v0.changes, v0.total]));
    ok(sum(F.cert) === v0.changes && sum(F.fields) - (F.fields.tags || 0) === v0.changes && sum(F.origins) === v0.changes && F.brands.reduce((a, b) => a + b.n, 0) === v0.changes, '73. χωρίς φίλτρο: κάθε αλλαγή μετριέται μία φορά σε Σιγουριά, Τι αλλάζει, Προέλευση, Μάρκα', JSON.stringify(F));
    ok(Object.keys(F.cert).every((k) => v0.certOrder.includes(k)) && v0.certs.confirmed === 'Επιβεβαιωμένο' && v0.sorts.sure && v0.flags.stock && v0.fieldGroup.name, '74. ονόματα για την οθόνη: σιγουριά, σήματα, σειρά, ομάδα ανά πεδίο', JSON.stringify(Object.keys(v0)));
    const each = (list, q) => list.every(([k, n]) => V(q(k)).changes === n);
    ok(each(Object.entries(F.cert), (k) => ({ cert: k })), '75. Σιγουριά: ο μετρητής = όσες αλλαγές δείχνει το φίλτρο', JSON.stringify(F.cert));
    ok(each(F.brands.map((b) => [b.k === '-' ? '-' : b.label, b.n]), (k) => ({ brand: k })) && V({ brand: '-' }).changes === (F.brands.find((b) => b.k === '-') || { n: 0 }).n, '76. Μάρκα (και «Χωρίς μάρκα»): ο μετρητής = όσες δείχνει το φίλτρο', JSON.stringify(F.brands));
    ok(F.cats.length && each(F.cats.map((c) => [c.k, c.n]), (k) => ({ cat: k })), '77. Κατηγορία (η πρώτη του δέντρου): ο μετρητής = όσες δείχνει το φίλτρο', JSON.stringify(F.cats));
    ok(each(Object.entries(F.fields), (k) => ({ field: k })), '78. Τι αλλάζει (πεδίο): ο μετρητής = όσες δείχνει το φίλτρο', JSON.stringify(F.fields));
    const k1 = Object.keys(F.cert)[0];
    const vc = V({ cert: k1 });
    ok(JSON.stringify(vc.facets.cert) === JSON.stringify(F.cert) && sum(vc.facets.fields) === vc.changes, '79. διαλέγοντας σιγουριά, οι άλλες σιγουριές μένουν με τους αριθμούς τους· τα άλλα φίλτρα μετράνε μόνο αυτή', JSON.stringify(vc.facets));
    const f1 = Object.keys(F.fields)[0], g1 = v0.fieldGroup[f1];
    ok(JSON.stringify(V({ field: f1 }).facets.fields) === JSON.stringify(F.fields) && JSON.stringify(V({ group: g1 }).facets.fields) === JSON.stringify(F.fields), '80. «Τι αλλάζει»: ομάδα και πεδίο είναι ένα φίλτρο (τα νούμερα δεν αλλάζουν όταν διαλέγεις ένα από τα δύο)');
    const b1 = F.brands.find((b) => b.k !== '-');
    const vb = b1 && V({ brand: b1.label.toLowerCase(), cert: k1 });
    ok(b1 && vb.changes <= Math.min(b1.n, F.cert[k1]) && vb.cards.every((c) => U.foldKey(c.brand) === b1.k), '81. δύο φίλτρα μαζί: μόνο όσα περνούν και τα δύο (μάρκα με μικρά γράμματα = ίδια μάρκα)', JSON.stringify(vb && [vb.changes, b1]));
    const vq = b1 && V({ q: b1.label.toLowerCase() });
    ok(vq && vq.cards.length && vq.cards.every((c) => U.foldKey(c.name + ' ' + c.brand).includes(b1.k)), '82. αναζήτηση: βρίσκει και από τη μάρκα', JSON.stringify(vq && vq.cards.map((c) => c.name)));
    const vn = V({ sort: 'name' });
    ok(vn.sort === 'name' && vn.cards.every((c, i, a) => !i || String(a[i - 1].name).localeCompare(String(c.name), 'el') <= 0) && V({ sort: 'κάτι' }).sort === 'sure' && V({ status: 'approved' }).sort === 'recent', '83. σειρά: αλφαβητικά όταν ζητηθεί· άγνωστη σειρά = «πιο σίγουρα πρώτα»· στις αποφασισμένες = πιο πρόσφατα');
    ok(v0.cards.every((c) => 'brand' in c && 'inStock' in c && 'price' in c) && V({ brand: 'ΚΑΜΙΑ ΤΕΤΟΙΑ' }).changes === 0 && V({ brand: 'ΚΑΜΙΑ ΤΕΤΟΙΑ' }).facets.brands[0].n === 0, '84. κάθε κάρτα έχει μάρκα/διαθεσιμότητα/τιμή · μάρκα που δεν υπάρχει: 0, και φαίνεται ως επιλογή για να βγει');

    section('Διορθώσεις — «Από παντού»: ό,τι περιμένει απόφαση σε όλο το πρόγραμμα (μόνο ανάγνωση)');
    const inbox = require('../lib/inbox');
    const ib = inbox.view({ fresh: true });
    const ids = ib.parts.map((x) => x.id);
    ok(['products', 'brands', 'cat-merge', 'cat-new', 'cat-desc', 'families', 'shops', 'suppliers', 'health', 'ai-hard'].every((x) => ids.includes(x)), '85. όλα τα σημεία: αλλαγές προϊόντων, μάρκες, κατηγορίες (ίδιες, νέες, περιγραφές), οικογένειες, καταστήματα, αντιπρόσωποι, Υγεία, δύσκολες περιπτώσεις', JSON.stringify(ids));
    const pr = ib.parts.find((x) => x.id === 'products');
    ok(pr.n === fixes.compute().items.filter((c) => c.status === 'pending').length && ib.parts.every((x) => inbox.AREAS[x.area] && typeof x.n === 'number' && x.label), '86. «Αλλαγές προϊόντων» = όλες όσες περιμένουν (και τα δύο sites)· κάθε σημείο με περιοχή, αριθμό, όνομα', JSON.stringify(pr));
    const hp = ib.parts.find((x) => x.id === 'health');
    ok(hp.overlap === true && ib.total === ib.parts.filter((x) => !x.overlap).reduce((a, x) => a + x.n, 0), '87. το σύνολο δεν μετράει δύο φορές τα ευρήματα της Υγείας (πολλά είναι ήδη αλλαγές προϊόντων)', JSON.stringify([ib.total, hp]));
    const cm = ib.parts.find((x) => x.id === 'cat-merge'), cd = ib.parts.find((x) => x.id === 'cat-desc');
    ok(cm.n === require('../lib/catmerge').summary('sf').todo && cm.panel === 'merge' && cd.panel === 'desc' && ib.parts.find((x) => x.id === 'ai-hard').go === 'extai', '88. κάθε αριθμός είναι του ίδιου του σημείου (ίδιες κατηγορίες = ό,τι λέει η ενοποίηση) και ανοίγει το δικό του πάνελ', JSON.stringify([cm, cd]));
    ok(inbox.view({}).at === ib.at, '89. κρατιέται 60″ (δεύτερη ανάγνωση χωρίς νέο υπολογισμό)');
    const fp = require('../lib/families').pending();
    ok(typeof fp.n === 'number' && typeof fp.possible === 'number' && Array.isArray(fp.items) && fp.items.length <= fp.n && fp.items.every((f) => f.members.length >= 2 && f.key && f.site), '90. οικογένειες για απόφαση: μόνο επιβεβαιωμένες, με τα μέλη τους', JSON.stringify(fp));

    section('Διορθώσεις — η οθόνη (στατικός έλεγχος)');
    const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const vf = rd('public/js/v-fixes.js'), pn = rd('public/js/panels.js'), srv = rd('server.js');
    ok(/\/api\/fixes\/inbox/.test(vf) && /menuNode/.test(vf) && /aside\.replaceChildren\(node\)/.test(vf) && !/clear\(aside\)/.test(vf) && /fx-tokens/.test(vf) && /cert, brand, cat, flag, sort/.test(vf), '91. Διορθώσεις: ένα μενού αριστερά που δεν αδειάζει ποτέ πριν χτιστεί το νέο, ενεργά φίλτρα, όλα στη διεύθυνση');
    ok(/App\.panels = \{[^}]*families[^}]*shops[^}]*suppliers[^}]*health/.test(pn) && /'GET \/api\/fixes\/inbox'/.test(srv) && /'GET \/api\/families\/pending'/.test(srv) && Number((rd('public/sw.js').match(/sfk-shell-v(\d+)/) || [])[1]) >= 15, '92. πάνελ οικογενειών, καταστημάτων, αντιπροσώπων, Υγείας · οι δύο νέες διαδρομές (μόνο ανάγνωση) · νέα έκδοση οθονών');
    ok(!/'POST \/api\/fixes\/inbox'/.test(srv) && !/\.append\([^)]*: null\)/.test(pn), '93. «Από παντού» δεν έχει δική του έγκριση: οι αποφάσεις μένουν στις ίδιες διαδρομές');
    ok(shown(store.read('catalog-sf')) === shown(JSON.parse(before)), '94. μετά τα φίλτρα και το «Από παντού»: ο κατάλογος δεν άλλαξε');
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('  FAIL εξαίρεση: ' + (e.stack || e)); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
