'use strict';
// SF Κέντρο — «Μάρκες» και «Κατηγορίες» σε δικές τους οθόνες (10/12): διασταύρωση κάθε μάρκας με πηγές (ποτέ «σίγουρη»
// χωρίς εξωτερική απόδειξη), αυτόματη σειρά ελέγχου και για τις μάρκες του πεδίου, το δέντρο κατηγοριών με ό,τι βρήκε
// το πρόγραμμα, καλύτερες περιγραφές κατηγοριών μόνο από δικά μας στοιχεία. ΣΥΝΘΕΤΙΚΟΣ κατάλογος, κανένα δίκτυο.
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-brandscats-'));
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
const P = (id, name, brand, cats, extra) => Object.assign({ id, name, brand: brand || '', sku: '', type: 'simple', cats, images: [], attrs: [], desc: '', short: '' }, extra || {});
const SF = {
  site: 'sf', syncedAt: '2026-12-10T10:00:00Z',
  categories: [
    { id: 1, name: 'ΣΑΚΙΔΙΑ', parent: 0, desc: '<p>Σακίδια πλάτης για κάθε απόσταση και κάθε αποστολή στο πεδίο, από μικρά έως πολύ μεγάλα.</p>' },
    { id: 2, name: 'ΣΤΡΑΤΙΩΤΙΚΑ ΣΑΚΙΔΙΑ', parent: 1 }, { id: 3, name: 'ΣΑΚΙΔΙΑ ΗΜΕΡΑΣ', parent: 1 },
    { id: 4, name: 'MIL-TEC', parent: 2 },
    { id: 10, name: 'ΜΑΧΑΙΡΙΑ', parent: 0 }, { id: 11, name: 'AMOMAX', parent: 10 },
    { id: 20, name: 'ΑΔΕΙΑ', parent: 0 },
  ],
  products: [
    P(1, 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L', 'MIL-TEC', [1, 2, 4]), P(2, 'ΣΑΚΙΔΙΟ MIL-TEC US ASSAULT LARGE', 'MILTEC', [1, 2, 4]),
    P(3, 'ΣΑΚΙΔΙΟ HELIKON-TEX EDC 21L', 'HELIKON-TEX', [1, 3]), P(4, 'ΣΑΚΙΔΙΟ HELIKON-TEX RATEL', 'HELIKON-TEX', [1, 3]),
    P(5, 'ΣΑΚΙΔΙΟ NORDKAP ALPHA', 'NORDKAP', [1, 3]), P(6, 'ΣΑΚΙΔΙΟ NORDKAP OMEGA', 'NORDKAP', [1, 2]),
    P(7, 'ΘΗΚΗ AMOMAX UNIVERSAL', 'AMOMAX', [10, 11]), P(8, 'ΘΗΚΗ AMOMAX MAG', 'AMOMAX', [10, 11]),
    P(9, 'ΤΣΑΝΤΑ CORDURA ΜΑΥΡΗ', 'CORDURA', [1]),
    P(10, 'ΣΑΚΙΔΙΟ ΓΕΝΙΚΟ', 'SPECIALFORCES', [1]),
  ],
};
store.write('catalog-sf', SF);
store.write('catalog-st', { site: 'st', syncedAt: null, categories: [], products: [] });
store.write('suppliers', [{ id: 's1', name: 'ΑΝΤΙΠΡΟΣΩΠΟΣ Α', brands: ['NORDKAP'] }]);

const BV = require('../lib/brandview');
const BC = require('../lib/brandcheck');
const B = require('../lib/brands');

(async () => {
  section('Διασταύρωση μάρκας — επίπεδο και πηγές, ποτέ μαντεψιά');
  {
    const mt = BV.statusOf('MILTEC');
    ok(mt.level === 'verified' && mt.canon === 'MIL-TEC' && mt.sources.some((s) => s.kind === 'registry' && s.strong) && mt.sources.some((s) => s.kind === 'official' && /mil-tec\.de/.test(s.text)), '1. MIL-TEC (μητρώο με επίσημο site και πηγές): διασταυρωμένη, με τις πηγές της', JSON.stringify(mt));
    const nk = BV.statusOf('NORDKAP');
    ok(nk.level === 'partial' && nk.sources.length === 1 && nk.sources[0].kind === 'supplier', '2. NORDKAP μόνο από τον αντιπρόσωπο: «μία πηγή — θέλει ματιά», όχι διασταυρωμένη', JSON.stringify(nk));
    const zz = BV.statusOf('ZEPHYRA');
    ok(zz.level === 'unchecked' && !zz.sources.length, '3. όνομα χωρίς καμία πηγή: «δεν διασταυρώθηκε ακόμα»', JSON.stringify(zz));
    const pg = B.resolve('PENTAGON');
    ok(pg && BV.statusOf('PENTAGON').level === 'partial', '4. μητρώο ΧΩΡΙΣ εξωτερική πηγή (PENTAGON): δεν αρκεί — θέλει διασταύρωση', BV.statusOf('PENTAGON').level);
    const st = BV.statusOf('STURM');
    ok(st.level === 'notbrand' && /κατασκευαστής/.test(st.why), '5. STURM = κατασκευαστής της MIL-TEC: «δεν είναι μάρκα»', JSON.stringify(st));
    // the internet: its own site + 2 independent shops → verified; a notfound → said
    const off = { url: 'https://www.nordkap-outdoor.com/', title: 'NORDKAP Outdoor — official site', snippet: 'NORDKAP backpacks' };
    const a = { url: 'https://shop-alpha.gr/nordkap-alpha', title: 'Σακίδιο NORDKAP ALPHA', snippet: '' };
    const b = { url: 'https://outdoor-beta.de/p/nordkap-omega', title: 'NORDKAP Omega Rucksack', snippet: '' };
    await BC.check('NORDKAP', { io: { search: async () => [off, a, b] } });
    const nk2 = BV.statusOf('NORDKAP');
    ok(nk2.level === 'verified' && nk2.sources.some((s) => s.kind === 'internet' && s.strong) && nk2.sources.some((s) => s.kind === 'supplier'), '6. μετά τον έλεγχο: site + 2 καταστήματα + αντιπρόσωπος = διασταυρωμένη, με όλες τις πηγές', JSON.stringify(nk2.sources));
    await BC.check('ZEPHYRA', { io: { search: async () => [{ url: 'https://example.org/a', title: 'Something else', snippet: '' }] } });
    ok(BV.statusOf('ZEPHYRA').level === 'notfound', '7. καμία σελίδα δεν τη γράφει: «δεν βρέθηκε στο internet»');
  }

  section('Διασταύρωση στο internet — το μητρώο μετρά (επίσημο site, «Όχι» ανθρώπου)');
  {
    // the registry's official site counts as its own site even when the address is not the name
    const hits = [{ url: 'https://www.mil-tec.de/en/', title: 'Sturm Handels GmbH', snippet: 'Outdoor & military' },
      { url: 'https://shop-one.gr/x', title: 'Σακίδιο MIL-TEC', snippet: '' }, { url: 'https://shop-two.de/y', title: 'MIL-TEC Rucksack', snippet: '' }];
    const j = BC.judge('MIL-TEC', hits);
    ok(j.verdict === 'verified' && j.official && j.official.host === 'mil-tec.de', '8. το επίσημο site του μητρώου = δικό της site (ακόμα κι αν η σελίδα δεν γράφει το όνομα)', JSON.stringify(j));
    B.decide({ verdict: 'official-no', names: ['NORDKAP'], site: 'nordkap-outdoor.com' }, 'owner');
    const j2 = BC.judge('NORDKAP', [{ url: 'https://www.nordkap-outdoor.com/', title: 'NORDKAP official', snippet: 'NORDKAP' }, { url: 'https://shop-alpha.gr/n', title: 'NORDKAP A', snippet: '' }, { url: 'https://outdoor-beta.de/n', title: 'NORDKAP B', snippet: '' }]);
    ok(j2.verdict !== 'verified' && !j2.official, '9. site που ο άνθρωπος είπε «Όχι, κατάστημα»: ποτέ δικό της site', JSON.stringify(j2.official));
  }

  section('Έρευνα μάρκας (11/12 «δεν βρίσκει πολλές») — καταστήματα που την ΠΟΥΛΑΝΕ, με δικό μας μοντέλο');
  {
    const w = BC.ourWords('MIL-TEC');
    ok(w.model === 'ASSAULT' && w.gr === 'σακιδιο', '9β. από τους δικούς μας τίτλους: μοντέλο ASSAULT, είδος «σακιδιο»', JSON.stringify(w));
    const qs = BC.queriesFor('MIL-TEC', 'backpack', w);
    ok(qs.includes('"MIL-TEC" "ASSAULT"') && qs.includes('"MIL-TEC" σακιδιο') && qs.includes('"MIL-TEC" σακιδιο κατασκευαστής') && qs.includes('"MIL-TEC" backpack') && new Set(qs).size === qs.length, '9γ. αναζητήσεις: όνομα, επίσημο, «είδος κατασκευαστής», είδος (αγγλικά/ελληνικά), δικό μας μοντέλο · καμία διπλή', JSON.stringify(qs));
    const q5 = BC.queriesFor('BRAUN', '', { gr: 'κιαλια', kinds: [{ gr: 'κιαλια', n: 6 }, { gr: 'φακος', n: 4 }, { gr: 'μαχαιρι', n: 3 }, { gr: 'πυξιδα', n: 2 }, { gr: 'σκοπευτικο', n: 2 }, { gr: 'θηκη', n: 1 }] });
    ok(q5.includes('"BRAUN" κιαλια κατασκευαστής') && ['κιαλια', 'φακος', 'μαχαιρι', 'πυξιδα', 'σκοπευτικο'].every((g) => q5.includes('"BRAUN" ' + g)) && !q5.includes('"BRAUN" θηκη'), '9γ2. μάρκα με 5 διαφορετικά είδη: ψάχνει κάθε είδος (έως 5), όχι μόνο το πρώτο («BRAUN κιάλια κατασκευαστής»)', JSON.stringify(q5));
    const news = [{ url: 'https://www.nytimes.com/2026/01/pentagon-budget.html', title: 'PENTAGON budget grows', snippet: 'The Pentagon said' },
      { url: 'https://www.defense.gov/News/', title: 'PENTAGON news', snippet: '' }, { url: 'https://someblog.example/article/pentagon', title: 'About PENTAGON', snippet: '' }];
    const shopsP = [{ url: 'https://army-store.example/pentagon-achilles', title: 'PENTAGON ACHILLES boots', snippet: '' }, { url: 'https://outdoor.example/p/123', title: 'Άρβυλα PENTAGON ACHILLES', snippet: '89,00 €' }];
    const jn = BC.judge('PENTAGON', news);
    ok(jn.independent === 0 && jn.mentions === 3 && jn.verdict === 'notfound', '9δ. ειδήσεις / .gov / άρθρα για το όνομα ΔΕΝ είναι καταστήματα (μετρώνται χωριστά ως αναφορές)', JSON.stringify([jn.independent, jn.mentions]));
    const js = BC.judge('PENTAGON', news.concat(shopsP), { model: 'ACHILLES' });
    ok(js.independent === 2 && js.withModel === 2 && js.shops.every((x) => x.model) && /με δικό μας μοντέλο ACHILLES/.test(js.why.join(' ')), '9ε. καταστήματα με δικό μας μοντέλο: μετράνε και φαίνονται πρώτα', JSON.stringify(js));
    let qn = 0;
    const r = await BC.check('PENTAGON', { io: { search: async (q) => { qn++; return /ACHILLES/.test(q) ? [{ url: 'https://pentagon-tactical.example/', title: 'Pentagon Tactical official site', snippet: 'Pentagon' }].concat(shopsP) : news; } }, more: { model: 'ACHILLES', gr: 'αρβυλα' }, noSave: true });
    ok(r.verdict === 'verified' && qn === BC.queriesFor('PENTAGON', '', { model: 'ACHILLES', gr: 'αρβυλα' }).length, '9στ. η αναζήτηση με δικό μας μοντέλο βρίσκει τα καταστήματα που έλειπαν', JSON.stringify([r.verdict, qn, r.official]));
    // stops early once verified AND every kind of ours has its shops
    let qe = 0;
    const re = await BC.check('PENTAGON', { io: { search: async (q) => { qe++; return [{ url: 'https://pentagon-tactical.example/', title: 'Pentagon Tactical official site', snippet: 'Pentagon' }].concat(shopsP); } }, more: { model: 'ACHILLES', gr: 'αρβυλα', kinds: [{ gr: 'αρβυλα', n: 3 }] }, noSave: true, noKnowledge: true });
    ok(re.verdict === 'verified' && qe === 3 && re.kinds.αρβυλα === 2, '9στ2. σταματά μόλις επαληθευτεί ΚΑΙ κάθε είδος μας έχει καταστήματα (3 αναζητήσεις, όχι όλες)', JSON.stringify([qe, re.kinds]));
    // a kind with no shop yet is still searched after «verified»
    const asked2 = [];
    const r2 = await BC.check('PENTAGON', { io: { search: async (q) => { asked2.push(q); return /φακος/.test(q) ? [{ url: 'https://lights.example/p/pentagon-torch', title: 'PENTAGON φακός', snippet: '19,00 €' }] : [{ url: 'https://pentagon-tactical.example/', title: 'Pentagon Tactical official site', snippet: 'Pentagon' }].concat(shopsP); } }, more: { gr: 'αρβυλα', kinds: [{ gr: 'αρβυλα', n: 3 }, { gr: 'φακος', n: 2 }] }, noSave: true, noKnowledge: true });
    ok(asked2.includes('"PENTAGON" φακος') && r2.kinds.φακος >= 1 && /Ανά είδος/.test(r2.why.join(' ')), '9στ3. είδος χωρίς κατάστημα ψάχνεται κι αυτό · «Ανά είδος: …» στην εξήγηση', JSON.stringify([asked2, r2.kinds, r2.why]));
    // knowledge: a check is remembered and counts next time, even when the engines then find less
    const KN = 'ΚΝΟΓΝΩΣΗ';
    await BC.check(KN, { io: { search: async () => [{ url: 'https://shop-one.example/p/1', title: KN + ' σακίδιο', snippet: '45,00 €' }, { url: 'https://shop-two.example/p/2', title: KN + ' σακίδιο', snippet: '' }] }, more: { gr: 'σακιδιο', kinds: [{ gr: 'σακιδιο', n: 4 }] } });
    const kn = BC.knowledgeOf(KN);
    ok(kn && kn.shops.length === 2 && kn.checks === 1 && kn.kinds.σακιδιο && kn.kinds.σακιδιο.shops === 2, '9η. η έρευνα κρατά γνώση ανά μάρκα: καταστήματα, είδη, πόσα καταστήματα ανά είδος', JSON.stringify(kn));
    const r3 = await BC.check(KN, { io: { search: async () => [{ url: 'https://shop-three.example/p/3', title: KN + ' σακίδιο', snippet: '' }] }, more: { gr: 'σακιδιο', kinds: [{ gr: 'σακιδιο', n: 4 }] } });
    ok(r3.independent === 3 && r3.shops.filter((x) => x.earlier).length === 2 && /από προηγούμενο έλεγχο/.test(r3.why.join(' ')) && BC.knowledgeOf(KN).checks === 2 && BC.knowledgeOf(KN).shops.length === 3, '9θ. ο επόμενος έλεγχος χτίζει πάνω στα προηγούμενα (2 παλιά + 1 νέο κατάστημα)', JSON.stringify([r3.independent, r3.why]));
    const r4 = await BC.check(KN, { io: { search: async () => [] }, more: {}, noSave: true, noKnowledge: true });
    ok(r4.independent === 0, '9ι. χωρίς γνώση (noKnowledge) μετράει μόνο ό,τι βρέθηκε τώρα', JSON.stringify(r4.independent));
    ok(BV.due({ level: 'partial', check: { v: BC.CHECK_V, verdict: 'small', at: new Date(Date.now() - 15 * 864e5).toISOString() } }) && !BV.due({ level: 'partial', check: { v: BC.CHECK_V, verdict: 'small', at: new Date(Date.now() - 5 * 864e5).toISOString() } }), '9ζ. «Λίγες πηγές» ξαναψάχνεται μετά από 14 μέρες (όχι 60)');
  }

  section('Όλες οι μάρκες — μία γραμμή ανά μάρκα, ό,τι βρέθηκε');
  {
    BV.reset();
    const ov = BV.overview();
    const mt = ov.items.find((x) => x.key === 'MILTEC');
    ok(mt && mt.sf === 2 && mt.spellings.length === 2 && mt.level === 'verified', '10. MIL-TEC και MILTEC = μία μάρκα (μητρώο), 2 γραφές', JSON.stringify(mt && [mt.sf, mt.spellings]));
    ok(!ov.items.some((x) => x.key === 'SPECIALFORCES'), '11. το όνομα του καταστήματος δεν είναι μάρκα');
    const co = ov.items.find((x) => x.key === 'CORDURA');
    ok(co && co.level === 'notbrand', '12. CORDURA στο πεδίο: «δεν είναι μάρκα»', JSON.stringify(co && co.level));
    ok(ov.items[0].level === 'notbrand' || ov.items[0].level === 'conflict' || ov.items[0].level === 'notfound', '13. πρώτα όσες θέλουν ματιά', ov.items[0].level);
    ok(Object.values(ov.counts).reduce((x, y) => x + y, 0) === ov.total, '14. τα νούμερα αθροίζουν στο σύνολο', JSON.stringify(ov.counts));
    const hx = ov.items.find((x) => x.key === 'HELIKONTEX');
    ok(hx && hx.due === false && hx.level === 'verified', '15. μάρκα του μητρώου με site: δεν ξαναψάχνεται', JSON.stringify(hx && [hx.level, hx.due]));
    // (11/12 «αυτά ήθελα: Τι βρήκε το πρόγραμμα / Τι βρήκε το internet») the two sides of each brand, and where they differ
    ok(ov.items.every((x) => x.cmp && Array.isArray(x.cmp.prog) && Array.isArray(x.cmp.lines) && ['agree', 'disagree', 'partial', 'none'].includes(x.cmp.state)), '15β. κάθε μάρκα έχει «πρόγραμμα», «internet», σύγκριση');
    ok(mt.cmp.prog.some((l) => /Γράφεται με 2 τρόπους/.test(l.text)) && mt.cmp.prog.some((l) => l.kind === 'field'), '15γ. «Τι βρήκε το πρόγραμμα»: πεδίο μάρκας, γραφές', JSON.stringify(mt.cmp.prog));
    const base = { name: 'ZETATEST', key: 'ZETATEST', sf: 6, st: 0, n: 6, spellings: [{ name: 'ZETATEST', n: 6 }], sources: [], issues: [], official: [], level: 'unchecked', kinds: [{ gr: 'κιαλια', n: 4 }, { gr: 'φακος', n: 2 }] };
    ok(BV.compare(base).state === 'none' && BV.compare(base).acts.some((a) => a.do === 'brandcheck' && a.primary), '15δ. χωρίς αναζήτηση: «Δεν ψάχτηκε ακόμα» + «Ψάξε στο internet»');
    await BC.check('ZETATEST', { io: { search: async (q) => /κιαλια/.test(q) ? [{ url: 'https://zetatest.example/', title: 'ZETATEST official site', snippet: '' }, { url: 'https://optics-one.example/p/1', title: 'ZETATEST κιάλια 10x42', snippet: '120,00 €' }, { url: 'https://optics-two.example/p/2', title: 'ZETATEST κιάλια', snippet: '' }] : [] }, more: { gr: 'κιαλια', kinds: [{ gr: 'κιαλια', n: 4 }, { gr: 'φακος', n: 2 }] } });
    const c2 = BV.compare(base);
    ok(c2.web && c2.web.nShops === 2 && c2.web.byKind.find((k) => k.gr === 'κιαλια').shops.length === 2 && c2.web.asked.length >= 3, '15ε. «Τι βρήκε το internet»: καταστήματα ανά είδος, τι ρωτήθηκε', JSON.stringify(c2.web && [c2.web.nShops, c2.web.byKind]));
    ok(c2.state === 'partial' && c2.lines.some((l) => l.ok === 'maybe' && /φακος.*κανένα κατάστημα/.test(l.text)) && c2.lines.some((l) => l.ok === 'yes' && /^κιαλια/.test(l.text)), '15στ. σύγκριση ανά είδος: κιάλια ✓, φακοί «κανένα κατάστημα ακόμα»', JSON.stringify(c2.lines));
    const c3 = BV.compare(Object.assign({}, base, { official: ['other-site.example'] }));
    ok(c3.state === 'disagree' && c3.lines.some((l) => l.ok === 'no' && /μητρώο λέει other-site\.example/.test(l.text)), '15ζ. μητρώο και internet λένε άλλο site → «Διαφωνούν»', JSON.stringify(c3.lines));
    { const orig = BC.autoNext; BC.autoNext = (n) => Array.from({ length: Math.min(n, 40) }, (_, i) => 'NAME' + i); const all = BV.autoNextAll(5000), some = BV.autoNextAll(25); BC.autoNext = orig; ok(all.length === 40 && some.length === 25, '34δ. autoNextAll(όλες) = κάθε μάρκα που περιμένει (όχι κρυφό όριο 20)', JSON.stringify([all.length, some.length])); }
  }

  section('Σειρά ελέγχου — και οι μάρκες του πεδίου, όχι μόνο οι άγνωστες');
  {
    BV.reset();
    const names = BV.autoNextAll(10);
    ok(names.includes('AMOMAX') === false, '16. AMOMAX (μητρώο με πηγές, χώρα) δεν χρειάζεται έλεγχο', JSON.stringify(names));
    ok(names.includes('HELIKON-TEX') === false && names.includes('MIL-TEC') === false && !names.includes('CORDURA'), '17. ποτέ οι διασταυρωμένες ή όσες δεν είναι μάρκες', JSON.stringify(names));
    // a field brand never checked enters the queue
    store.write('catalog-sf', Object.assign({}, SF, { products: SF.products.concat([P(30, 'ΣΑΚΙΔΙΟ VORTEXA ONE', 'VORTEXA', [1]), P(31, 'ΣΑΚΙΔΙΟ VORTEXA TWO', 'VORTEXA', [1])]) }));
    BV.reset();
    const n2 = BV.autoNextAll(10);
    ok(n2.includes('VORTEXA'), '18. μάρκα του πεδίου χωρίς καμία πηγή: μπαίνει στη σειρά διασταύρωσης', JSON.stringify(n2));
    store.write('catalog-sf', SF);
    BV.reset();
  }

  section('Τι βρήκε το πρόγραμμα — «Είναι μάρκα» χωρίς διασταύρωση το λέει');
  {
    store.write('catalog-sf', Object.assign({}, SF, { products: SF.products.concat([P(40, 'ΣΑΚΙΔΙΟ QORVIX ALPHA', '', [1]), P(41, 'ΣΑΚΙΔΙΟ QORVIX BETA', '', [1])]) }));
    B.reset();
    const sec = B.discoverView().sections.find((s) => s.id === 'unknown');
    const x = sec && sec.items.find((i) => i.name === 'QORVIX');
    const many = x && x.acts.find((a) => a.do === 'many');
    const chk = x && x.acts.find((a) => a.do === 'brandcheck');
    ok(many && !many.primary && /χωρίς διασταύρωση/.test(many.label) && chk && chk.primary, '19. άγνωστη μάρκα χωρίς έλεγχο: πρώτο κουμπί «Έλεγξε», το «Είναι μάρκα» γράφει «χωρίς διασταύρωση»', JSON.stringify(x && x.acts.map((a) => [a.label, a.primary])));
    store.write('catalog-sf', SF);
  }

  section('Κατηγορίες — όλο το δέντρο με ό,τι βρέθηκε');
  {
    const CV = require('../lib/catview');
    const ov = CV.overview('sf');
    const ids = ov.items.map((x) => x.id);
    ok(ids.indexOf(1) < ids.indexOf(2) && ids.indexOf(2) < ids.indexOf(4) && ov.items.find((x) => x.id === 4).depth === 2, '20. σειρά του δέντρου, με βάθος', JSON.stringify(ids));
    const mt = ov.items.find((x) => x.id === 4), am = ov.items.find((x) => x.id === 11);
    ok(mt.type === 'brand' && mt.brand === 'MIL-TEC' && mt.brandLevel === 'verified', '21. κατηγορία μάρκας: ποια μάρκα και πόσο σίγουρα είναι μάρκα', JSON.stringify(mt));
    const top = ov.items.find((x) => x.id === 1);
    ok(top.type === 'kind' && top.n === 8 && top.nAll === 8 && ov.items.find((x) => x.id === 2).nAll === 3 && top.desc === 'has', '22. κατηγορία είδους: προϊόντα μόνη της και μαζί με τις υποκατηγορίες, έχει περιγραφή', JSON.stringify(top));
    ok(am.desc === 'none' && ov.items.find((x) => x.id === 20).flags.some((f) => f.id === 'empty'), '23. χωρίς περιγραφή / άδεια: σημειώνονται');
    ok(ov.counts.total === ov.items.length && ov.counts.brand === 2, '24. σύνοψη', JSON.stringify(ov.counts));
  }

  section('Περιγραφές κατηγοριών — περισσότερα ΔΙΚΑ μας στοιχεία, με πηγή');
  {
    const CD = require('../lib/catdesc');
    const F = CD.facts('sf', { id: 1 });
    ok(F.children.length === 2 && F.brandsIn.includes('MIL-TEC') && F.brandsIn.includes('HELIKON-TEX') && !F.brandsIn.includes('CORDURA') && !F.brandsIn.includes('SPECIALFORCES'), '25. τι περιέχει: οι υποκατηγορίες και οι μάρκες του πεδίου με ≥2 προϊόντα (ποτέ υλικό / το κατάστημα)', JSON.stringify([F.children, F.brandsIn]));
    const d = CD.compose(F, CD.style('sf'));
    const flat = require('../lib/util').stripTonos(d.text);
    ok(/Εδω θα βρειτε στρατιωτικα σακιδια και σακιδια ημερας(, απο μαρκες οπως [^.]+)?\./.test(flat) && !/TEX\./.test(d.text) && /Σακίδια πλάτης για κάθε απόσταση και κάθε αποστολή/.test(d.text), '26. οι υποκατηγορίες μέσα στην πρόταση με πεζά · «αποστολή στο πεδίο» δεν είναι αποστολή καταστήματος · HELIKON-TEX δεν δίνει υλικό «TEX»', d.text);
    ok(/(μάρκες όπως|μοντέλα των|μοντέλα της) .*MIL-TEC/.test(d.text) && !/θα συναντήσετε:/.test(d.text) && d.sources.some((s) => /πεδίο μάρκας/.test(s.from)), '27. μάρκες με πηγή «το πεδίο μάρκας»', d.text);
    const A = CD.facts('sf', { id: 11 });
    const da = CD.compose(A, CD.style('sf'));
    ok(/Η AMOMAX είναι ταϊβανέζικη μάρκα\./.test(da.text) && da.sources.some((s) => /μητρώο μαρκών/.test(s.from)), '28. χώρα της μάρκας ΜΟΝΟ από το μητρώο με πηγές', da.text);
    ok(!/Δείτε όλα τα διαθέσιμα/.test(da.text) && da.quality !== 'thin', '29. με στοιχεία: όχι γενική φράση', da.quality);
    const F2 = CD.facts('sf', { id: 2 }), F4 = CD.facts('sf', { id: 4 }), F3 = CD.facts('sf', { id: 3 });
    ok(!F2.children.length && F2.kindSays.length && F2.kindSays[0].from === 'ΣΑΚΙΔΙΑ' && F4.kindSays.length && F3.kindSays.length, '29β. υποκατηγορία μάρκας δεν λέγεται ως «είδος» · χωρίς δικά της λόγια για το είδος: η πιο κοντινή γονική που έχει', JSON.stringify([F2.children, F2.kindSays, F4.kindSays.length, F3.kindSays.length]));
    const pg = CD.compose({ name: 'PENTAGON', kind: 'ΣΑΚΙΔΙΑ', brand: 'PENTAGON', brandKey: 'PENTAGON', brandSays: [], kindSays: [], brandFacts: [], children: [], brandsIn: [], materials: [] }, null);
    ok(pg.thin && pg.quality === 'thin' && !/ελληνική|γερμανική/.test(pg.text), '30. μάρκα χωρίς πηγή για χώρα: τίποτα επινοημένο', pg.text);
    const long = CD.compose({ name: 'X', kind: 'ΣΑΚΙΔΙΑ', brand: '', brandSays: [], kindSays: Array.from({ length: 6 }, (_, i) => ({ text: `Πρόταση νούμερο ${i} για τα σακίδια, αρκετά μεγάλη ώστε να μετρά στο μήκος του κειμένου μας εδώ`, from: 'ΣΑΚΙΔΙΑ' })), brandFacts: [], children: [], brandsIn: [], materials: [] }, { medianLen: 200, center: 100, logo: 0 });
    ok(long.sources.filter((s) => /είδος/.test(s.what)).length <= 2, '31. όχι τοίχος κειμένου: έως 2 προτάσεις για το είδος', String(long.sources.length));
  }

  section('Οθόνες — δικές τους θέσεις στο μενού');
  {
    const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const core = rd('public/js/core.js');
    ok(/id: 'brands', label: 'Μάρκες'/.test(core) && /id: 'categories', label: 'Κατηγορίες'/.test(core), '32. «Μάρκες» και «Κατηγορίες» στο μενού, χωριστά');
    ok(/v-brands\.js/.test(rd('public/index.html')) && /v-cats\.js/.test(rd('public/index.html')) && /v-brands\.js/.test(rd('public/sw.js')), '33. φορτώνονται (και offline)');
    const srv = rd('server.js');
    ok(/'GET \/api\/brands\/overview'/.test(srv) && /'GET \/api\/categories\/overview'/.test(srv) && /'POST \/api\/brands\/check-next'/.test(srv) && (srv.match(/brandview'\)\.autoNextAll\(/g) || []).length >= 3, '34. διαδρομές + αυτόματη διασταύρωση από τη νέα σειρά');
    // (11/12 «πατάω "Έλεγξε τις άγνωστες μάρκες" και δεν ελέγχει όλες») the person's button: ALL that wait, no hidden 5 / 10
    ok(/id === 'brands'\) return startBrandChecks\(require\('\.\/lib\/brandview'\)\.autoNextAll\(5000\)/.test(srv) && /b && b\.all \? 5000/.test(srv) && /jobs\.busy\('brandcheck-auto'\)\) return \{ running: true/.test(srv), '34β. το κουμπί ελέγχει ΟΛΕΣ όσες περιμένουν (όχι 5 / 10)· δεύτερο πάτημα = «τρέχει ήδη»');
    ok(/check-next', \{ all: true \}/.test(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'v-brands.js'), 'utf8')), '34γ. «Διασταύρωσε όλες τώρα» στη Μάρκες');
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
