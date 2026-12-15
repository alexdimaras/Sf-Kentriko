'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// SF Κέντρο — what a product IS, in the shop's own words (study 24/11 «Μελέτη Γνώσης Προϊόντων»): the real cases of
// specialforces.gr, as regression tests that must never come back —
//   «5.11 TACTICAL ΔΙΑΚΡΙΤΙΚΟ ALL HOGS PATCH» → «ΔΙΑΚΡΙΤΙΚΟ 5.11 TACTICAL ALL HOGS PATCH» (never «ΣΗΜΑ …», never two kinds)
//   one product of a category never names the others; a Greek kind word already in a title is never put aside
//   XQ35 / 223REM (a model, a calibre) stay in a title although another product has them as its code
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-knowledge-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
const now = new Date().toISOString();

let id = 1000;
const P = (name, cats, extra) => Object.assign({ id: ++id, type: 'simple', name, sku: '', brand: '', cats, price: 10, regular: 10, images: [], attrs: [] }, extra || {});
const products = [
  // «5.11 TACTICAL» (a folder of a brand): 1 product starts with a Greek word — «ΣΗΜΑ» — the rest with the brand
  P('ΣΗΜΑ 5.11 HONOUR THOSE WHO SERVE 82057 ΣΥΛΛΕΚΤΙΚΟ', [3461, 3398]),
  P('5.11 TACTICAL ΔΙΑΚΡΙΤΙΚΟ ALL HOGS PATCH', [3461, 3398], { sku: '92239' }),
  P('5.11 TACTICAL ΔΙΑΚΡΙΤΙΚΟ NEPTUNES NAVY PATCH', [3461, 3398], { sku: '92104' }),
  P('5.11 TACTICAL STRYKE PANTS BLACK', [3461]), P('5.11 TACTICAL RUSH 12 BACKPACK', [3461]), P('5.11 TACTICAL ALL HOGS PATCH TWO', [3461]),
  // a category of vests, where shin guards also sit
  ...Array.from({ length: 8 }, (_, i) => P('ΓΙΛΕΚΟ MIL-TEC MODEL ' + i, [500])),
  P('MIL-TEC ANTI RIOT ΠΕΡΙΚΝΗΜΙΔΕΣ', [500]),
  P('MORAKNIV ΑΚΟΝΙΣΤΗΣ ΜΑΧΑΙΡΙΟΥ DIAMOND SHARPENER L-FINE', [600]), ...Array.from({ length: 8 }, (_, i) => P('ΜΑΧΑΙΡΙ MORAKNIV ' + i, [600])),
  // many «ΣΗΜΑ …» titles (it is a learned kind word of the shop)
  ...Array.from({ length: 10 }, (_, i) => P('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ ' + i, [700])),
  // a model of Pulsar that another product has as its code; a calibre in three titles
  P('ΘΕΡΜΙΚΗ ΑΠΕΙΚΟΝΙΣΗ PULSAR SCOPE/FRONT ATTACHMENT KRYPTON 2 XQ35', [800], { sku: '77374' }),
  P('ΘΕΡΜΙΚΗ ΑΠΕΙΚΟΝΙΣΗ PULSAR TELOS LRF XQ35', [800], { sku: 'XQ-35' }),
  P('ΣΚΟΠΕΥΤΙΚΟ ΤΥΦΕΚΙΟ TANFOGLIO TSR 223REM 16"', [900], { sku: 'TSR-16' }), P('ΣΚΟΠΕΥΤΙΚΟ ΤΥΦΕΚΙΟ TANFOGLIO TSR 223REM 14"', [900], { sku: '223REM' }),
  P('ΠΑΝΤΕΛΟΝΙ PENTAGON BDU ARCTIC PANTS K05068', [900], { sku: 'K05001-2.0-MC-1' }),
  // a word seen with a kind only a few times (TRACER: a model of jackets) is no proof for a power bank
  ...Array.from({ length: 6 }, (_, i) => P('ΜΠΟΥΦΑΝ PENTAGON TRACER ' + i, [1000])), P('POWERBANK TRACER 30000MAH 2A ΜΑΥΡΟ', [1100]),
  // two products of the jackets' category whose titles start with the brand (the «similar products» proposal)
  // the colour of the title against the colour of the product
  P('ΣΑΚΙΔΙΟ MIL-TEC ASSAULT OLIVE', [1200], { attrs: [{ name: 'Χρώμα', variation: false, terms: ['Μαύρο'] }] }),
  P('ΘΗΚΗ TASMANIAN TIGER TAC POUCH 3', [1200], { brand: 'TASMANIAN TIGER', type: 'variable', attrs: [{ name: 'Χρώμα', variation: true, terms: ['Λαδί', 'Μαύρο'] }] }),
  P('ΣΑΚΙΔΙΟ MIL-TEC ASSAULT BLACK', [1200], { attrs: [{ name: 'Χρώμα', variation: false, terms: ['Μαύρο'] }] }),
  P('PENTAGON HYDRA RAIN SHELL', [1000]), P('PENTAGON ATLAS RAIN SHELL', [1000]), P('PENTAGON ORION RAIN SHELL', [1000]),
  // (30/11, real titles) the same kind under two names: ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ = ΔΙΟΠΤΡΑ (owner) — one with Latin letters inside
  P('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2', [1300], { brand: 'HOLOSUN' }), P('ΟΠΤΙΚO ΒΟHΘΗΜΑ HOLOSUN HE507COMP-GR', [1300], { brand: 'HOLOSUN' }),
  P('ΔΙΟΠΤΡΑ VORTEX VENOM 1-6X24 SFP', [1300], { brand: 'VORTEX' }), P('ΣΚΟΠΕΥΤΙΚΗ ΔΙΟΠΤΡΑ STEINER M5XI 5-25X56', [1300]),
  P('ΣΤΟΧΑΣΤΡΟ ΟΠΤΙΚΗΣ ΙΝΑΣ HI-VIZ MPB SNAP-ON', [1300]),
];
const cat = (cid, name) => ({ id: cid, name, slug: 'c' + cid, parent: 0, count: 1, url: '' });
W('catalog-sf', { syncedAt: now, source: 'api', products, categories: [cat(3461, '5.11 TACTICAL'), cat(3398, 'ΕΞΟΠΛΙΣΜΟΣ - ΘΗΚΕΣ - ΑΞΕΣΟΥΑΡ'), cat(500, 'ΓΙΛΕΚΑ'), cat(600, 'ΜΑΧΑΙΡΙΑ'), cat(700, 'ΡΑΦΤΑ ΣΗΜΑΤΑ'), cat(800, 'ΘΕΡΜΙΚΗ ΑΠΕΙΚΟΝΙΣΗ'), cat(900, 'ΟΠΛΑ'), cat(1000, 'ΜΠΟΥΦΑΝ'), cat(1100, 'POWER BANKS'), cat(1300, 'ΔΙΟΠΤΡΕΣ')], info: {}, lastFullAt: now, engine: 2, mode: 'full' });
W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [] });
W('settings', { firstRunDone: true });

(async () => {
  const store = require(APP + '/lib/store'); store.init();
  const catalog = require(APP + '/lib/catalog');
  catalog.learnTypes();
  const ck = require(APP + '/lib/checks');
  const K = require(APP + '/lib/knowledge');
  const ctx = ck.titleContext('sf');
  const byName = (n) => products.find((p) => p.name === n);
  const fix = (n) => ck.titleFix(byName(n), ctx);

  section('Το είδος, με τις λέξεις του καταστήματος');
  const hogs = fix('5.11 TACTICAL ΔΙΑΚΡΙΤΙΚΟ ALL HOGS PATCH');
  ok(hogs.fix === 'ΔΙΑΚΡΙΤΙΚΟ 5.11 TACTICAL ALL HOGS PATCH', 'REGRESSION: «5.11 TACTICAL ΔΙΑΚΡΙΤΙΚΟ ALL HOGS PATCH» → «ΔΙΑΚΡΙΤΙΚΟ 5.11 TACTICAL ALL HOGS PATCH»', JSON.stringify(hogs));
  ok(!/ΣΗΜΑ/.test(hogs.fix) && hogs.fix.split(' ').filter((w) => /^(ΔΙΑΚΡΙΤΙΚΟ|ΣΗΜΑ)$/.test(w)).length === 1, 'never «ΣΗΜΑ …», never two kind words', hogs.fix);
  ok(hogs.steps.find((x) => x.kind === 'typefirst').level === 'high', 'the kind word was in the title: moving it first is sure');
  const noGreek = ck.titleFix(byName('5.11 TACTICAL ALL HOGS PATCH TWO'), ctx);
  ok(/^ΔΙΑΚΡΙΤΙΚΟ 5\.11 TACTICAL ALL HOGS PATCH TWO$/.test(noGreek.fix) && noGreek.steps.some((x) => /PATCH/.test(x.why)), 'no Greek word but «PATCH»: the shop\'s word for it, ΔΙΑΚΡΙΤΙΚΟ (owner\'s rule, named)', JSON.stringify(noGreek));
  const st = ck.titleFix(byName('5.11 TACTICAL STRYKE PANTS BLACK'), ctx);
  ok(!/^ΣΗΜΑ/.test(st.fix), 'one product of the brand\'s folder never names the others («ΣΗΜΑ» from 1 of 1)', st.fix);
  const ren = fix('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 0');
  ok(ren.fix === 'ΔΙΑΚΡΙΤΙΚΟ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 0' && ren.steps.find((x) => x.kind === 'term').level === 'medium', 'an existing «ΣΗΜΑ …» title → «ΔΙΑΚΡΙΤΙΚΟ …», for a look (not a mass change by itself)', JSON.stringify(ren));

  section('Καμία λέξη από «παρόμοια προϊόντα» όταν ο τίτλος έχει ήδη το είδος του');
  ok(!/^ΓΙΛΕΚΟ/.test(fix('MIL-TEC ANTI RIOT ΠΕΡΙΚΝΗΜΙΔΕΣ').fix), 'ΠΕΡΙΚΝΗΜΙΔΕΣ in a category of vests: never «ΓΙΛΕΚΟ …»', fix('MIL-TEC ANTI RIOT ΠΕΡΙΚΝΗΜΙΔΕΣ').fix);
  ok(!/^ΜΑΧΑΙΡΙ/.test(fix('MORAKNIV ΑΚΟΝΙΣΤΗΣ ΜΑΧΑΙΡΙΟΥ DIAMOND SHARPENER L-FINE').fix), 'ΑΚΟΝΙΣΤΗΣ (a sharpener) among knives: never «ΜΑΧΑΙΡΙ …»');
  ok(!/^ΜΠΟΥΦΑΝ/.test(fix('POWERBANK TRACER 30000MAH 2A ΜΑΥΡΟ').fix), 'a word seen with a kind a few times (TRACER) is no proof: a power bank never becomes «ΜΠΟΥΦΑΝ»');

  section('Κωδικός στον τίτλο: όνομα μοντέλου ≠ κωδικός');
  ok(fix('ΘΕΡΜΙΚΗ ΑΠΕΙΚΟΝΙΣΗ PULSAR SCOPE/FRONT ATTACHMENT KRYPTON 2 XQ35').fix.endsWith('KRYPTON 2 XQ35'), 'XQ35 stays: a model of Pulsar (another product has it as its code, and it stands in 2 of our titles)');
  ok(fix('ΣΚΟΠΕΥΤΙΚΟ ΤΥΦΕΚΙΟ TANFOGLIO TSR 223REM 16"').fix.includes('223REM'), '223REM (a calibre) stays');
  const k05 = fix('ΠΑΝΤΕΛΟΝΙ PENTAGON BDU ARCTIC PANTS K05068');
  ok(!k05.fix.includes('K05068') && k05.steps.find((x) => x.kind === 'code').level === 'medium', 'K05068 (a maker\'s item number, not this product\'s code): proposed, for a look — not 98%', JSON.stringify(k05.steps));

  section('Κανόνες του χρήστη: με προέλευση, αναιρούνται');
  ok(K.terms().preferred.get('ΣΗΜΑ').to === 'ΔΙΑΚΡΙΤΙΚΟ' && /ιδιοκτήτη/.test(K.terms().preferred.get('ΣΗΜΑ').source), 'the owner\'s rule is there, with where it comes from');
  const r = K.addRule({ kind: 'foreign', from: ['GAITERS'], to: 'ΓΚΕΤΕΣ' }, 'alex');
  ok(K.terms().foreign.get('GAITERS').to === 'ΓΚΕΤΕΣ' && /alex/.test(K.terms().foreign.get('GAITERS').source), 'a person\'s rule: written with who wrote it');
  ok(K.removeRule(r.id, 'alex') && !K.terms().foreign.has('GAITERS'), '…and taken back');
  let bad = null; try { K.addRule({ kind: 'preferred', from: ['X'], to: 'PATCH' }); } catch (e) { bad = e; }
  ok(bad && /ελληνικά/.test(bad.message), 'the shop\'s word is a Greek word (a foreign one is refused)');

  section('Έλεγχος: το χρώμα του τίτλου και το χρώμα του προϊόντος');
  const colourCk = (ck.raw().checks.find((c) => c.id === 'sf-colour') || { items: [] }).items;
  ok(colourCk.some((x) => /ASSAULT OLIVE/.test(x.name)) && !colourCk.some((x) => /ASSAULT BLACK/.test(x.name)), 'title OLIVE, colour «Μαύρο» → said; title BLACK, colour «Μαύρο» → fine', JSON.stringify(colourCk.map((x) => x.name)));
  ok(!colourCk.some((x) => /TASMANIAN/.test(x.name)), 'TIGER of the brand TASMANIAN TIGER is not a colour of the title');

  section('Μαθαίνει από τις αποφάσεις σου (με αναίρεση)');
  const hy = byName('PENTAGON HYDRA RAIN SHELL'), at = byName('PENTAGON ATLAS RAIN SHELL'), or = byName('PENTAGON ORION RAIN SHELL');
  ok(/^ΜΠΟΥΦΑΝ PENTAGON ORION/.test(ck.titleFix(or, ck.titleContext('sf')).fix), 'before: «similar products» propose ΜΠΟΥΦΑΝ for the rain shells');
  const r1 = K.learn({ site: 'sf', pid: hy.id, cats: hy.cats, from: hy.name, to: 'ΜΠΟΥΦΑΝ ' + hy.name, status: 'rejected', by: 'alex' });
  K.learn({ site: 'sf', pid: at.id, cats: at.cats, from: at.name, to: 'ΜΠΟΥΦΑΝ ' + at.name, status: 'rejected', by: 'alex' });
  const after = ck.titleFix(or, ck.titleContext('sf'));
  ok(r1 && r1.word === 'ΜΠΟΥΦΑΝ' && !/^ΜΠΟΥΦΑΝ/.test(after.fix), 'two «no» to «ΜΠΟΥΦΑΝ» in this category: it is not proposed there again', JSON.stringify(after));
  K.forget(r1.id, 'alex');
  ok(/^ΜΠΟΥΦΑΝ PENTAGON ORION/.test(ck.titleFix(or, ck.titleContext('sf')).fix), '…and taken back: proposed again');
  K.learn({ site: 'sf', pid: or.id, cats: or.cats, from: or.name, to: 'ΜΠΟΥΦΑΝ ' + or.name, status: 'approved', edited: 'ΑΔΙΑΒΡΟΧΟ ΜΠΟΥΦΑΝ PENTAGON ORION RAIN SHELL', by: 'alex' });
  ok(K.examplesFor([1000], 3)[0] === 'ΑΔΙΑΒΡΟΧΟ ΜΠΟΥΦΑΝ PENTAGON ORION RAIN SHELL' && K.learned().counts.examples === 1, 'a title you changed and approved is an example for the same category (the AI gets it)');
  const ai = require(APP + '/lib/airesearch');
  ok(/ΑΔΙΑΒΡΟΧΟ ΜΠΟΥΦΑΝ PENTAGON ORION/.test(ai.suggestPrompt ? ai.suggestPrompt(Object.assign({}, hy, { catNames: [] }), '-') : ''), 'the AI\'s question carries the approved examples of the category and the shop\'s words');

  section('Ίδιο είδος, δύο ονόματα: ΔΙΟΠΤΡΑ → ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ (ένα κοινό όνομα, απόφαση 1/12)');
  const tf = (n) => ck.titleFix(byName(n), ck.titleContext('sf'));
  const o1 = tf('ΔΙΟΠΤΡΑ VORTEX VENOM 1-6X24 SFP');
  ok(o1.fix === 'ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ VORTEX VENOM 1-6X24 SFP' && o1.steps.some((x) => x.kind === 'term' && x.level === 'medium'), '«ΔΙΟΠΤΡΑ VORTEX VENOM …» → «ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ VORTEX VENOM …» (πρόταση για έγκριση, με τον κανόνα του ιδιοκτήτη)', JSON.stringify(o1));
  ok(tf('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2').fix === 'ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2', 'όσα γράφουν ήδη ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ μένουν όπως είναι');
  ok(tf('ΟΠΤΙΚO ΒΟHΘΗΜΑ HOLOSUN HE507COMP-GR').fix === 'ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HE507COMP-GR', 'με λατινικά O / H μέσα στις ελληνικές λέξεις: διορθώνονται τα γράμματα');
  ok(!/^ΟΠΤΙΚΟ/.test(tf('ΣΤΟΧΑΣΤΡΟ ΟΠΤΙΚΗΣ ΙΝΑΣ HI-VIZ MPB SNAP-ON').fix) && tf('ΣΚΟΠΕΥΤΙΚΗ ΔΙΟΠΤΡΑ STEINER M5XI 5-25X56').fix.startsWith('ΣΚΟΠΕΥΤΙΚΗ ΔΙΟΠΤΡΑ'), '«ΟΠΤΙΚΗΣ ΙΝΑΣ» και «ΣΚΟΠΕΥΤΙΚΗ ΔΙΟΠΤΡΑ» δεν αγγίζονται');
  const fl = K.flip('o-optiko', 'alex');
  ok(fl.flipped && tf('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2').fix === 'ΔΙΟΠΤΡΑ HOLOSUN HS407K X2', 'ανάποδα με ένα κουμπί: κοινό όνομα η ΔΙΟΠΤΡΑ');
  K.flip('o-optiko', 'alex');
  ok(tf('ΔΙΟΠΤΡΑ VORTEX VENOM 1-6X24 SFP').fix.startsWith('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ'), '…και πίσω');

  {
    // (pack 1/12: «Διόπτρα Holosun…» approved as the heading of «ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN…») the heading = the REAL title
    const FX = require(APP + '/lib/fixes');
    const hp = byName('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2');
    const dc = { id: 'sf:' + hp.id + ':desc', site: 'sf', pid: hp.id, name: hp.name, field: 'desc', label: 'Περιγραφή', headingOnly: true, to: { html: '<h2>Διόπτρα Holosun HS407K X2</h2><p>Ανοιχτού τύπου σκοπευτικό για πιστόλια, με μεγάλο παράθυρο.</p>' } };
    const g1 = FX.exportGate('sf', [dc]);
    ok(g1.blocked.length === 1 && /τίτλος του προϊόντος μένει/.test(g1.blocked[0].why), 'επικεφαλίδα που λέει άλλο από τον τίτλο που θα έχει το προϊόν: δεν μπαίνει στο αρχείο', JSON.stringify(g1.blocked));
    const g2 = FX.exportGate('sf', [dc, { id: 'sf:' + hp.id + ':name', site: 'sf', pid: hp.id, name: hp.name, field: 'name', label: 'Τίτλος', to: 'ΔΙΟΠΤΡΑ HOLOSUN HS407K X2' }]);
    ok(!g2.blocked.some((x) => x.field === 'desc'), '…με εγκεκριμένο και τον τίτλο που λέει: μπαίνει', JSON.stringify(g2.blocked));
  }

  section('Βοηθός: «μιλάω στο AI» — καταλαβαίνει, δείχνει τι θα γίνει, περιμένει «Επιβεβαίωση»');
  const AS = require(APP + '/lib/assistant');
  const it1 = AS.parse('Δεν θα χρησιμοποιούμε από εδώ και πέρα τη λέξη διόπτρα, θα χρησιμοποιούμε οπτικό βοήθημα');
  ok(it1 && it1.action === 'term' && it1.from === 'ΔΙΟΠΤΡΑ' && it1.to === 'ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ', 'η φράση του ιδιοκτήτη, χωρίς AI: ΔΙΟΠΤΡΑ → ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ', JSON.stringify(it1));
  ok(JSON.stringify(AS.parse('αντί για σήμα γράφε διακριτικό')) === JSON.stringify({ action: 'term', from: 'ΣΗΜΑ', to: 'ΔΙΑΚΡΙΤΙΚΟ' }) && AS.parse('Γκέτες αντί για gaiters').to === 'ΓΚΕΤΕΣ', '«αντί για Χ γράφε Υ» και «Υ αντί για Χ»');
  ok(AS.parse('PATCH σημαίνει διακριτικό').action === 'foreign' && AS.parse('Η MIL-TEC και η MILTEC είναι ίδια μάρκα').action === 'brand_same' && AS.parse('Ψάξε το HS407K').q === 'HS407K' && AS.parse('Πόσα προϊόντα δεν έχουν EAN;').action === 'count', 'ξένη λέξη, μάρκες, έρευνα, ερώτηση');
  ok(AS.parse('καλημέρα τι καιρό έχει') === null, 'ό,τι δεν είναι οδηγία: στο AI (ή «δεν κατάλαβα»), ποτέ μια τυχαία ενέργεια');
  const say1 = await AS.say('Δεν θα χρησιμοποιούμε τη λέξη διόπτρα, θα χρησιμοποιούμε οπτικό βοήθημα', 'alex');
  ok(say1.reply && /ισχύει ήδη/.test(say1.reply) && !say1.proposal, 'ήδη κοινό όνομα το ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ: «ισχύει ήδη», τίποτα δεν αλλάζει', JSON.stringify(say1));
  const say2 = await AS.say('Από εδώ και πέρα δεν θα γράφουμε οπτικό βοήθημα, θα γράφουμε διόπτρα', 'alex');
  ok(say2.proposal && say2.proposal.kind === 'term' && say2.proposal.flip === 'o-optiko' && say2.state === 'waiting' && /τίτλους/.test(say2.reply), 'ανάποδα: πρόταση που γυρίζει τον κανόνα (όχι δύο κανόνες που μάχονται) — περιμένει επιβεβαίωση', JSON.stringify(say2));
  ok(tf('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2').fix.startsWith('ΟΠΤΙΚΟ'), 'πριν την «Επιβεβαίωση»: τίποτα δεν άλλαξε');
  const cf1 = AS.confirm(say2.id, 'alex');
  ok(cf1.ok && tf('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2').fix === 'ΔΙΟΠΤΡΑ HOLOSUN HS407K X2', 'μετά: οι τίτλοι προτείνονται με το νέο κοινό όνομα (για έγκριση)', JSON.stringify(cf1));
  K.flip('o-optiko', 'alex');
  let twice = null; try { AS.confirm(say2.id, 'alex'); } catch (e) { twice = e; }
  ok(twice && /ήδη/.test(twice.message), 'η ίδια επιβεβαίωση δεν εκτελείται δύο φορές');
  const say3 = await AS.say('Αντί για ΓΚΕΤΑ γράφε ΓΑΙΤΕΣ', 'alex');
  AS.confirm(say3.id, 'alex');
  const say4 = await AS.say('Αντί για ΓΑΙΤΕΣ γράφε ΓΚΕΤΑ', 'alex');
  AS.confirm(say4.id, 'alex');
  const g = K.terms();
  ok(g.preferred.get('ΓΑΙΤΕΣ') && g.preferred.get('ΓΑΙΤΕΣ').to === 'ΓΚΕΤΑ' && !g.preferred.get('ΓΚΕΤΑ'), 'κανόνας του ανθρώπου ανάποδα: ο παλιός φεύγει (ποτέ Χ→Υ και Υ→Χ μαζί)');

  const mk = require(APP + '/lib/market');
  const cmp = (ours, theirs) => { const c = { n: theirs, b: 'HOLOSUN', p: 300 }; return mk.compare(mk.features({ name: ours, brand: 'HOLOSUN', sku: '', price: 300 }), c, mk.candFeatures(c)); };
  const c1 = cmp('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2', 'ΔΙΟΠΤΡΑ HOLOSUN HS407K X2');
  ok(c1.match === 'exact' && cmp('ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN HS407K X2', 'ΘΗΚΗ HOLOSUN HS407K X2').match !== 'exact', 'price research: «ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ X» = «ΔΙΟΠΤΡΑ X» (one kind); a pouch for it is not', JSON.stringify(c1));

  section('Βάρδια AI: ελέγχει τους εγκεκριμένους τίτλους για αντιφάσεις (μόνο αμφιβολία, ποτέ αλλαγή)');
  {
    const SH = require(APP + '/lib/aishift');
    const FX = require(APP + '/lib/fixes');
    const LA = require(APP + '/lib/localai');
    const w0 = await SH.tick();
    ok(w0.waiting === 'off' && /κλειστό/.test(SH.view().waiting.why), 'AI κλειστό: η βάρδια περιμένει και λέει γιατί', JSON.stringify(w0));
    {
      // (1/12: «σφάλμα» ×3 and then «όλα ελεγμένα») the real reason, said once
      const ST = require(APP + '/lib/settings');
      const k0 = { st: LA.status, mf: LA.modelFor, aj: LA.askJson };
      ST.save({ localAI: Object.assign({}, ST.all().localAI, { enabled: true }) });
      LA.status = async () => { throw new Error('STUDIODESKTOP: Δεν απαντά το Ollama στη διεύθυνση http://127.0.0.1:11434'); };
      const u1 = await SH.tick();
      ok(u1.waiting === 'unreachable' && /Δεν απαντά το Ollama/.test(SH.view().waiting.why) && !/όλα ελεγμένα/.test(SH.view().waiting.why), 'Ollama κλειστό: «Το AI δεν απαντά …» — όχι «όλα ελεγμένα», όχι τρία σφάλματα', JSON.stringify(SH.view().waiting));
      LA.status = async () => ({ ok: true, models: ['x'] });
      LA.modelFor = async () => { throw new Error('μοντέλο λείπει'); };
      LA.askJson = async () => { throw new Error('το μοντέλο δεν απάντησε'); };
      const u2 = await SH.tick();
      ok(u2.waiting === 'error' && /Δεν προχώρησε/.test(SH.view().waiting.why), 'όλες οι δουλειές με σφάλμα: «Δεν προχώρησε: …» με τους λόγους', JSON.stringify(SH.view().waiting));
      // (14/12 «η ουρά δεν προχωρά μόνη της») a batch answered only «unclear» moved the work: the shift goes on (before:
      //  «όλα ελεγμένα» and a wait of 5′ with work left)
      store.write(SH.KEY, { kinds: {} });
      const R0 = Object.assign({}, SH._RUN);
      SH._RUN.photos = async () => ({ did: 0, left: 0 }); SH._RUN.matches = async () => ({ did: 0, left: 0 });
      SH._RUN.review = async () => ({ did: 0, unclear: 6, left: 30 });
      const u3 = await SH.tick();
      ok(u3.kind === 'review' && u3.moved === true && !/όλα ελεγμένα/.test((SH.view().waiting || {}).why || ''), 'παρτίδα μόνο με «ασαφείς» = πρόοδος: η επόμενη ξεκινά μόνη της', JSON.stringify(u3));
      Object.assign(SH._RUN, R0);
      LA.status = k0.st; LA.modelFor = k0.mf; LA.askJson = k0.aj;
      ST.save({ localAI: Object.assign({}, ST.all().localAI, { enabled: false }) });
      store.write(SH.KEY, { kinds: {} });
    }
    ok(SH.clean({ answer: 'Δεν είναι συνεπής, αντίφαση μάρκας' }).consistent === false && SH.clean({ answer: 'not consistent: contradicts the brand' }).consistent === false && SH.clean({ answer: 'δεν υπάρχει αντίφαση' }).consistent === true, '«δεν είναι συνεπής» / «not consistent» = αντίφαση (ανεξάρτητος έλεγχος)');
    ok(SH.clean({ consistent: 'false', why: 'x' }).consistent === false && SH.clean({ 'συνεπής': 'ναι' }).consistent === true && SH.clean({ foo: { a: 1 } }) === null, 'απάντηση μικρού μοντέλου «"false"» / «ναι» / ελληνικό κλειδί: διαβάζεται (πριν: «δεν έδωσε έγκυρη δομημένη απάντηση»)');
    const pv = byName('POWERBANK TRACER 30000MAH 2A ΜΑΥΡΟ');
    FX.setManual('sf', pv.id, 'name', 'ΜΠΟΥΦΑΝ TRACER 30000MAH 2A ΜΑΥΡΟ', 'alex'); // a slip: a power bank titled as a jacket
    const keep = { a: LA.askJson, m: LA.modelFor }; const asked = [];
    LA.modelFor = async () => 'qwen2.5:3b';
    LA.askJson = async (prompt) => { asked.push(prompt); return { data: /ΜΠΟΥΦΑΝ/.test(prompt) && /POWER BANKS/.test(prompt) ? { consistent: false, why: 'Ο τίτλος λέει μπουφάν, η κατηγορία power banks.' } : { consistent: true, why: '' }, model: 'qwen2.5:3b' }; };
    FX.invalidate();
    const r = await SH.reviewRound(20);
    LA.askJson = keep.a; LA.modelFor = keep.m;
    ok(r.looked >= 1 && r.doubt === 1 && asked.some((x) => /Κατηγορίες: POWER BANKS/.test(x)), 'ο εγκεκριμένος τίτλος ελέγχεται με την κατηγορία και τη μάρκα του προϊόντος', JSON.stringify(r));
    FX.invalidate();
    const c = FX.compute().items.find((x) => x.pid === pv.id && x.field === 'name');
    ok(c && c.aiDoubt && /μπουφάν/.test(c.aiDoubt.why) && c.status === 'approved', '«Το AI διαφωνεί» στις Διορθώσεις — η έγκριση μένει όπως είναι', JSON.stringify(c && c.aiDoubt));
    ok(SH.reviewPool().every((x) => x.id !== c.id), 'ο ίδιος τίτλος δεν ξαναρωτιέται (μόνο αν αλλάξει)');
    const cov = SH.coverage();
    const rv = cov.areas.find((x) => x.id === 'review');
    ok(rv && rv.total >= 1 && rv.done >= 1 && rv.pct === Math.round((100 * rv.done) / rv.total) && cov.areas.some((x) => x.id === 'photos') && cov.areas.some((x) => x.id === 'matches'), 'κάλυψη ανά τομέα: φωτογραφίες, τίτλοι, αντιστοιχίες — πόσα, πόσα ελέγχθηκαν, %, πόσες παρτίδες μένουν', JSON.stringify(cov.areas));
    FX.ackReview(c.id); FX.invalidate();
    ok(!FX.compute().items.find((x) => x.id === c.id).aiDoubt, '«Είναι σωστό, κράτα το»: δεν ξαναεμφανίζεται');
    // (1/12: «Μένουν 3.248 από 3.253 · 0% · δεν έδωσε έγκυρη δομημένη απάντηση») ONE unclear title stopped every batch
    {
      const t1 = byName('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 5'), t2 = byName('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 6');
      FX.setManual('sf', t1.id, 'name', 'ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ ΠΕΝΤΕ', 'alex');
      FX.setManual('sf', t2.id, 'name', 'ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ ΕΞΙ', 'alex');
      FX.invalidate();
      const k1 = { a: LA.askJson, m: LA.modelFor };
      LA.modelFor = async () => 'qwen2.5:3b';
      LA.askJson = async (prompt) => { if (/ΠΕΝΤΕ/.test(prompt)) throw Object.assign(new Error('Το AI δεν έδωσε έγκυρη δομημένη απάντηση.'), { code: 'bad_json' }); return { data: { consistent: true, why: '' }, model: 'qwen2.5:3b' }; };
      const r2 = await SH.reviewRound(20);
      const pool2 = SH.reviewPool();
      ok(r2.unclear === 1 && r2.looked >= 1 && !r2.error && !pool2.some((x) => x.pid === t1.id || x.pid === t2.id), 'ένας τίτλος χωρίς καθαρή απάντηση: μπαίνει στην άκρη ως «ασαφές» και η παρτίδα συνεχίζει (πριν: σταματούσε κάθε φορά στον ίδιο)', JSON.stringify(r2));
      LA.askJson = async () => { throw Object.assign(new Error('Το AI δεν έδωσε έγκυρη δομημένη απάντηση.'), { code: 'bad_json' }); };
      FX.setManual('sf', t1.id, 'name', 'ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ Α', 'alex'); FX.setManual('sf', t2.id, 'name', 'ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ Β', 'alex');
      FX.setManual('sf', byName('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 8').id, 'name', 'ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ Γ', 'alex'); FX.invalidate();
      const r3 = await SH.reviewRound(20);
      ok(r3.error && r3.unclear === 2, 'τρεις ασαφείς στη σειρά: σταματά και λέει γιατί (το μοντέλο μάλλον δεν κάνει)', JSON.stringify(r3));
      // (2/12 «θέλω να πατάω και να περιμένω να τελειώσει») one button: ALL the titles, batch after batch, to the end
      const ST2 = require(APP + '/lib/settings');
      ST2.save({ localAI: Object.assign({}, ST2.all().localAI, { enabled: true }) });
      const k2 = { st: LA.status };
      LA.status = async () => ({ ok: true, models: ['x'] });
      LA.askJson = async () => ({ data: { consistent: true, why: '' }, model: 'qwen2.5:3b' });
      for (let i = 0; i < 14; i++) { const pp = byName('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ ' + (i % 2 ? 'Α' : 'Β')); void pp; }
      const left0 = SH.reviewPool().length;
      const st = SH.startAll('review');
      for (let w = 0; w < 100 && SH.runAll(); w++) await new Promise((r) => setTimeout(r, 50));
      const fin = ((store.read(SH.KEY, null) || {}).kinds || {}).review || {};
      ok(st.started && !SH.runAll() && fin.finished && fin.finished.done === left0 && SH.reviewPool().length === 0, '«Κάνε τα όλα»: όλοι οι τίτλοι, παρτίδα-παρτίδα, ως το τέλος — και γράφει «τελείωσε» (πριν: μία παρτίδα ανά πάτημα)', JSON.stringify([st, fin.finished, left0]));
      ok(/τίποτα δεν μένει/.test(SH.startAll('review').text), 'όταν δεν μένει τίποτα: το λέει, δεν ξεκινά');
      // (2/12 «οι εργασίες προχωράνε μία-μία … να πατάω κουμπιά και να περιμένω») a second AI button while one runs: in line
      FX.setManual('sf', t1.id, 'name', 'ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ Δ', 'alex'); FX.setManual('sf', t2.id, 'name', 'ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ Ε', 'alex'); FX.invalidate();
      LA.askJson = async () => { await new Promise((r) => setTimeout(r, 40)); return { data: { consistent: true, why: '' }, model: 'qwen2.5:3b' }; };
      const s1 = SH.startAll('review');
      const s2 = SH.startAll('photos');
      const pz = require(APP + '/lib/pulse').build({ aiOn: true, aiCurrent: SH.current(), aiLine: SH.queued(), left: {} });
      ok(s1.started && s2.queued && s2.position === 1 && /στη σειρά/.test(s2.text) && SH.queued().join() === 'photos', 'δεύτερο κουμπί του AI ενώ τρέχει άλλο: «μπήκε στη σειρά», όχι «τρέχει ήδη, πάτα ξανά»', JSON.stringify([s1, s2]));
      ok(pz.busy['ai-photos'] && /Στη σειρά \(1η\)/.test(pz.busy['ai-photos'].text), 'το κουμπί του δείχνει «Στη σειρά (1η)»', JSON.stringify(pz.busy));
      for (let w = 0; w < 100 && (SH.runAll()); w++) await new Promise((r) => setTimeout(r, 50));
      ok(!SH.queued().length && SH.reviewPool().length === 0, 'τελειώνει το πρώτο → ξεκινά μόνο του το επόμενο (εδώ: τίποτα να κάνει)', JSON.stringify(SH.queued()));
      ok(/ακυρώθηκαν|Τίποτα/.test(SH.stopAll().text), '«Σταμάτα το AI» αδειάζει και τη σειρά');
      LA.status = k2.st;
      ST2.save({ localAI: Object.assign({}, ST2.all().localAI, { enabled: false }) });
      LA.askJson = k1.a; LA.modelFor = k1.m;
    }
  }

  section('Μαθαίνει από τις αλλαγές τίτλων με το χέρι → κανόνας');
  ok(JSON.stringify(K.substitution('ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ ΑΡΙΣΤΕΡΗ X', 'ΘΗΚΗ ΟΠΛΟΥ ΑΡΙΣΤΕΡΗ X')) === JSON.stringify({ from: 'ΠΙΣΤΟΛΙΟΥ', to: 'ΟΠΛΟΥ', lead: false }) && K.substitution('A B', 'Γ Δ Ε Ζ') === null && K.substitution('ΣΑΚΙΔΙΟ X 20L', 'ΣΑΚΙΔΙΟ X 25L') === null, 'the words a title replaced (never a whole new title, never a number)');
  const fx = require(APP + '/lib/fixes');
  const ph = byName('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 3');
  fx.setManual('sf', ph.id, 'name', 'ΕΜΒΛΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 3', 'alex');
  let pt = K.patterns().find((x) => x.from === 'ΣΗΜΑ' && x.to === 'ΕΜΒΛΗΜΑ');
  ok(pt && pt.times === 1 && pt.lead && pt.affected >= 9 && !pt.covered, 'a title written by hand: «ΣΗΜΑ → ΕΜΒΛΗΜΑ» seen, with how many other titles start «ΣΗΜΑ»', JSON.stringify(pt));
  fx.setManual('sf', byName('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 4').id, 'name', 'ΕΜΒΛΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 4', 'alex');
  pt = K.patterns().find((x) => x.from === 'ΣΗΜΑ' && x.to === 'ΕΜΒΛΗΜΑ');
  ok(pt.times === 2 && pt.proposed, 'the same change twice: proposed as a rule');
  const ad = K.adopt('ΣΗΜΑ', 'ΕΜΒΛΗΜΑ', 'alex');
  ok(ad && /2 φορές/.test(ad.source) && K.patterns().find((x) => x.from === 'ΣΗΜΑ' && x.to === 'ΕΜΒΛΗΜΑ').covered, 'one button: a rule (a person\'s, taken back like any other)', JSON.stringify(ad));
  ck.invalidate && ck.invalidate();
  ok(ck.titleFix(byName('ΣΗΜΑ ΡΑΦΤΟ ΠΥΡΟΣΒΕΣΤΙΚΗΣ 7'), ck.titleContext('sf')).fix.startsWith('ΕΜΒΛΗΜΑ'), '…and then proposed by itself for the other titles (for approval)');
  K.removeRule(ad.id, 'alex');

  section('Έλεγχος 10/12: ό,τι αποφασίστηκε ισχύει παντού (νέα προϊόντα, αντιπρόσωποι, αντιστοίχιση)');
  {
    const D = require(path.join(APP, 'lib', 'drafts'));
    ok(D.guessType('Vortex Crossfire II 3-9x40 Riflescope', '') === 'ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ', 'νέο προϊόν από σελίδα: scope → ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ, ποτέ ΔΙΟΠΤΡΑ (απόφαση 1/12)', D.guessType('Vortex Crossfire II 3-9x40 Riflescope', ''));
    ok(D.guessType('Velcro Patch Greek Flag', '') === 'ΔΙΑΚΡΙΤΙΚΟ', 'νέο προϊόν από σελίδα: patch → ΔΙΑΚΡΙΤΙΚΟ, ποτέ ΣΗΜΑ (απόφαση 24/11)', D.guessType('Velcro Patch Greek Flag', ''));
    ok(D.guessType('Nitecore P20 Flashlight', '') === 'ΦΑΚΟΣ', 'άλλα είδη όπως πριν');
    const store = require(path.join(APP, 'lib', 'store'));
    const prevSup = store.read('suppliers', []);
    store.write('suppliers', [{ id: 'sa', name: 'Α', brands: ['MIL-TEC'] }, { id: 'sb', name: 'Β', brands: ['PENTAGON'] }]);
    const S = require(path.join(APP, 'lib', 'suppliers')); S.resetIndex();
    ok(['MILTEC', 'Mil Tec', 'MIL-TEC'].every((b) => (S.forProduct({ brand: b, name: 'x' }) || {}).id === 'sa'), 'αντιπρόσωπος από τη μάρκα όπως κι αν γράφεται: MILTEC = Mil Tec = MIL-TEC');
    ok(!S.forProduct({ brand: 'HELIKON', name: 'x' }), 'άλλη μάρκα: κανένας αντιπρόσωπος');
    store.write('suppliers', prevSup); S.resetIndex();
    const mk = require(path.join(APP, 'lib', 'market'));
    ok(mk.score({ name: 'ΣΚΟΠΕΥΤΙΚΟ HOLOSUN HS510C', brand: 'HOLOSUN', price: 300 }, { name: 'Holosun HS510C Red Dot', brand: 'Holosun', price: 310 }).match === 'exact', '«Holosun HS510C Red Dot» = «ΣΚΟΠΕΥΤΙΚΟ HOLOSUN HS510C» (RED DOT = το είδος)');
    ok(mk.score({ name: 'ΣΚΟΠΕΥΤΙΚΟ HOLOSUN HS510C', brand: 'HOLOSUN', price: 300 }, { name: 'Holosun HE510C-GR Green Dot', brand: 'Holosun', price: 340 }).match !== 'exact', '…αλλά HE510C-GR δεν είναι το ίδιο');
    // (10/12, PC του ιδιοκτήτη: NITECORE TIP SE «παρόμοιο» σε 9 από 10 καταστήματα)
    const tip = { name: 'ΦΑΚΟΣ LED NITECORE TIP SE ΓΚΡΙ', brand: 'NITECORE', price: 30 };
    ok(mk.score(tip, { name: 'ΦΑΚΟΣ LED NITECORE TIP SE, Μπρελόκ, Rechargeable, GREY', brand: '', price: 31 }).match === 'exact', '«Rechargeable» στον τίτλο τους περιγράφει, δεν είναι άλλο μοντέλο');
    ok(mk.score(tip, { name: 'ΦΑΚΟΣ ΜΠΡΕΛΟΚ LED NITECORE TIP SE 700lm ΓΚΡΙ', brand: '', price: 31 }).match === 'exact' && mk.score(tip, { name: 'Φακός Nitecore TIP SE LED - 700 Lumens Grey', brand: '', price: 31 }).match === 'exact', 'τα lumens όταν ο δικός μας τίτλος δεν γράφει (700lm / «700 Lumens»)');
    ok(mk.score({ name: 'ΦΑΚΟΣ NITECORE P20 500LM', brand: 'NITECORE', price: 60 }, { name: 'ΦΑΚΟΣ NITECORE P20 700LM', brand: '', price: 60 }).match !== 'exact', '…αλλά άλλα lumens από τα δικά μας = άλλη έκδοση');
    ok(mk.score({ name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT ΜΑΥΡΟ', brand: 'MIL-TEC', price: 60 }, { name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L ΜΑΥΡΟ', brand: '', price: 60 }).match !== 'exact', '…και χωρητικότητα (36L) μένει λέξη μοντέλου');
    ok(mk.score(tip, { name: 'ΦΑΚΟΣ LED NITECORE TIP SE PRO GREY', brand: '', price: 31 }).match !== 'exact' && mk.score(tip, { name: 'ΦΑΚΟΣ LED NITECORE TIP3 Rechargeable GREY', brand: '', price: 31 }).match !== 'exact', '…PRO / TIP3 μένουν άλλο μοντέλο');
    ok(!/false/.test(mk.score({ name: 'ΓΑΝΤΙΑ MECHANIX M-PACT ΜΑΥΡΑ', brand: 'MECHANIX', price: 30 }, { name: 'Γάντια Mechanix M-Pact Black', brand: 'false', price: 30 }).why || ''), 'μάρκα «false» μιας σελίδας = καμία μάρκα, όχι αντίφαση');
  }

  section('Κανόνες 15/12 (έλεγχος στους πραγματικούς καταλόγους)');
  {
    const CK = require(path.join(APP, 'lib/checks'));
    ok(CK.dedupeWords('ΣΟΥΓΙΑΣ K25 G10 HANDLE HANDLE RED') === 'ΣΟΥΓΙΑΣ K25 G10 HANDLE RED' && CK.dedupeWords('ΜΠΑΤΑΡΙΕΣ 2 2 AA') === 'ΜΠΑΤΑΡΙΕΣ 2 2 AA', 'η ίδια λέξη δύο φορές στη σειρά → μία (όχι οι αριθμοί)');
    ok(CK.foreignKind('NIGHT VISION PULSAR') && CK.foreignKind('POWER BANK NITECORE NB10000') && !CK.foreignKind('PULSAR TELOS XQ35'), 'τίτλος που λέει το είδος στα αγγλικά: καμία «λέξη είδους από παρόμοια»');
    ok(!CK.codesInTitle('ΠΙΣΤΟΛΙ AIRSOFT HO FENG HA-112S 6MM', { sku: 'HA-112S' }, null).length && !CK.codesInTitle('ΓΑΝΤΙΑ EDI TACTICAL GLOVES GD-20', { sku: 'GD-20' }, null).length, 'κωδικός γραμμένος σαν όνομα μοντέλου (HA-112S, GD-20) μένει στον τίτλο');
    ok(CK.COPY_RE.test('ΔΙΟΠΤΡΑ VORTEX CROSSFIRE II (Αντιγραφή)') && !CK.COPY_RE.test('ΔΙΟΠΤΡΑ VORTEX CROSSFIRE II'), '«(Αντιγραφή)» στον τίτλο');
    const ct = catalog.slugAgrees;
    ok(!ct({ sku: '410507BK-R', name: 'ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ BLACKHAWK SPRINGFIELD XD COMPACT' }, { sku: '415667BK-R', name: 'ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ BLACKHAWK CQC GLOCK 42' }), 'ίδια διεύθυνση, άλλος κωδικός και μοντέλο = όχι το ίδιο προϊόν');
    ok(!ct({ sku: '', name: 'ΤΣΑΝΤΑΚΙ 5.11 TACTICAL LVC6 WAIST PACK' }, { sku: '', name: 'ΤΣΑΝΤΑΚΙ 5.11 TACTICAL LV6 2.0 WAIST PACK' }), '…ούτε LVC6 ↔ LV6 2.0');
    ok(ct({ sku: '32382', name: 'ΜΑΧΑΙΡΙ TOKISU AKECHI 19,4CM' }, { sku: '32470-1', name: 'ΜΑΧΑΙΡΙ TOKISU AKECHI 19,4CM 32382' }) && ct({ sku: '', name: 'ΜΠΑΤΑΡΙΑ NITECORE HLB1300 ΓΙΑ UT27, HA13' }, { sku: '', name: 'ΜΠΑΤΑΡΙΑ NITECORE HLB1300 ΓΙΑ ΤΟΝ UT27' }), '…αλλά ναι όταν ο ένας γράφει τον κωδικό / όλα τα μοντέλα του άλλου');
    const AR = require(path.join(APP, 'lib/adrules'));
    ok(AR.evaluate({ name: 'ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ AMOMAX ΓΙΑ GLOCK AIRSOFT' }, []).level === 'meta18' && AR.evaluate({ name: 'ΘΗΚΗ WARRIOR TORCH SUPPRESSOR POUCH' }, []).level === 'meta18' && AR.evaluate({ name: 'ΠΙΣΤΟΛΙ AIRSOFT GLOCK 17' }, []).level === 'banned', 'διαφημίσεις: θήκη ΓΙΑ airsoft / σιγαστήρα = αξεσουάρ (Meta 18+), το ίδιο το airsoft όχι');
    const CD = require(path.join(APP, 'lib/cleandesc'));
    const raw = '<h2>Τίτλος</h2><div class="n6owBd awi2gc" data-hveid="CAIIDxAA">Το <span class="pFdXHe" data-sfc-root="c">Alpin</span><!--TgQPHd|||kB0Yic|[[1,2,3]]--> είναι καλό<a href="https://www.tactical-corner.gr/x.html">2</a>.</div>'
      + '<p><a href="https://specialforces.gr/p">1</a> <a href="https://vasilikos-import.gr/x/" rel="tag">30</a> <a href="https://www.bestprice.gr/item/1">BestPrice</a></p>' + 'x'.repeat(0);
    const r = CD.clean(raw + '<p data-start="1" data-end="400">' + 'Κείμενο '.repeat(40) + '</p>', { keepSites: new Set(['specialforces.gr']) });
    ok(r.changed && !/data-|<!--|n6owBd|tactical-corner/.test(r.html) && /Το Alpin είναι καλό\./.test(r.html), 'καθαρή περιγραφή: φεύγει ο κρυφός κώδικας AI και ο αριθμός-σύνδεσμος, το κείμενο μένει', r.html.slice(0, 300));
    ok(/specialforces\.gr\/p">1</.test(r.html) && /rel="tag">30</.test(r.html) && !/bestprice/.test(r.html) && /BestPrice/.test(r.html), '…μένουν οι δικοί μας σύνδεσμοι και οι τιμές πινάκων· η σύγκριση τιμών χάνει τον σύνδεσμο, όχι τη λέξη');
    ok(!CD.clean('<h2>Τίτλος</h2><p class="lead">Καθαρό κείμενο</p>').changed, '…μια καθαρή περιγραφή μένει όπως είναι');
    const F = require(path.join(APP, 'lib/fixes'));
    const guess = F.finishForTest({ site: 'sf', pid: 1, field: 'name', from: 'POWER BANK X', to: 'ΦΑΚΟΣ POWER BANK X', why: 'x', source: { kind: 'rule', label: 'Από παρόμοια προϊόντα του καταστήματος (λέξη είδους — έλεγξέ το)' }, level: 'high' });
    const fixed = F.finishForTest({ site: 'sf', pid: 1, field: 'name', from: 'Σακίδιο', to: 'ΣΑΚΙΔΙΟ', why: 'x', source: { kind: 'rule', label: 'Κανόνες τίτλων του καταστήματος' }, level: 'high' });
    const jump = F.finishForTest({ site: 'st', pid: 1, field: 'price', from: { price: 105.9 }, to: { regular: 329, sale: 0 }, why: 'x', source: { kind: 'rule', label: 'Η τιμή του κεντρικού site' }, level: 'high' });
    ok(guess.confidence === 65 && guess.level === 'medium' && guess.rule === 'similar' && fixed.confidence === 98 && fixed.level === 'high', 'σιγουριά ανά κανόνα: συμπέρασμα από παρόμοια 65% (ποτέ «σίγουρο»), σταθερός κανόνας 98%', JSON.stringify([guess.confidence, guess.level, fixed.confidence]));
    ok(jump.rule === 'price-jump' && jump.level === 'medium' && jump.confidence === 75, 'τιμή του κεντρικού site που αλλάζει >30%: «δες το», όχι σίγουρη', JSON.stringify([jump.rule, jump.level, jump.confidence]));
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
