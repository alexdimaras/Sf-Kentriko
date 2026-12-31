'use strict';
// SF Κέντρο — (31/12) the logic of a shop with guns, and the ONE box of the sure changes: what never mixes, what never goes in bulk,
// what the person saw = what is approved. No network, no real data.
const fs = require('fs'), os = require('os'), path = require('path');
process.env.SFK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-shop-'));
let passes = 0, fails = 0;
const ok = (c, n, d) => { if (c) passes++; else fails++; console.log((c ? '  ok   ' : '  FAIL ') + n + (c || d === undefined ? '' : ' — ' + d)); };
const GR = require('../lib/gunrules'), fixes = require('../lib/fixes'), store = require('../lib/store'), log = require('../lib/decisionlog');

console.log('\nΌπλα: τι δεν μπαίνει ποτέ πού');
const shop = { airsoft: true };
const no = [
  ['ΠΙΣΤΟΛΙ GLOCK 17 4.5MM', 'ΟΠΛΑ > ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ > GLOCK'], ['ΑΕΡΟΒΟΛΟ ΠΙΣΤΟΛΙ UMAREX CO2', 'ΟΠΛΑ > ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ'],
  ['WALTHER PPK/S BLACK 6MM', 'ΟΠΛΑ > ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ'], ['ΜΠΙΛΙΕΣ AIRSOFT 0.20G', 'ΑΕΡΟΒΟΛΑ'],
  ['ΓΕΜΙΣΤΗΡΑ SAIGA 12 8 ROUNDS', 'ΓΕΜΙΣΤΗΡΕΣ ΠΙΣΤΟΛΙΩΝ'], ['ΓΕΜΙΣΤΗΡΑ PMAG 7.62', 'ΓΕΜΙΣΤΗΡΕΣ ΠΙΣΤΟΛΙΩΝ'],
  ['ΓΕΜΙΣΤΗΡΑ GLOCK 17 9MM', 'ΓΕΜΙΣΤΗΡΕΣ ΤΥΦΕΚΙΩΝ'], ['ΓΕΜΙΣΤΗΡΑ GLOCK 17', 'ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ'],
  ['SIDE SADDLE MOSSBERG 500 6 SHELLS', 'ΑΕΡΟΒΟΛΑ ΟΠΛΑ'], ['ΦΥΣΙΓΓΙΑ 9X19 FMJ', 'ΑΕΡΟΒΟΛΑ > ΒΛΗΜΑΤΑ']];
for (const [t, c] of no) ok(!!GR.conflict(t, c, shop), `όχι: ${t} → ${c}`);
const yes = [['ΠΙΣΤΟΛΙ GLOCK 17 GEN5 9X19', 'ΟΠΛΑ > ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ > GLOCK'], ['ΑΕΡΟΒΟΛΟ ΠΙΣΤΟΛΙ UMAREX CO2', 'ΑΕΡΟΒΟΛΑ'], ['ΓΕΜΙΣΤΗΡΑ GLOCK 17 9MM', 'ΓΕΜΙΣΤΗΡΕΣ ΠΙΣΤΟΛΙΩΝ'], ['ΓΕΜΙΣΤΗΡΑ PMAG 5.56', 'ΓΕΜΙΣΤΗΡΕΣ ΤΥΦΕΚΙΩΝ'], ['ΒΛΗΜΑΤΑ H&N 4.5MM', 'ΑΕΡΟΒΟΛΑ > ΒΛΗΜΑΤΑ'], ['ΣΑΚΙΔΙΟ MIL-TEC 36L', 'ΣΑΚΙΔΙΑ'], ['ΜΠΟΤΕΣ HAIX', 'ΥΠΟΔΗΜΑΤΑ']];
for (const [t, c] of yes) ok(!GR.conflict(t, c, shop), `ναι: ${t} → ${c}`, GR.conflict(t, c, shop));

console.log('\nΈνα κουμπί για τις σίγουρες');
{
  const now = new Date().toISOString();
  const P = (id, name) => ({ id, name, sku: 'S' + id, brand: 'MIL-TEC', cats: [1], catNames: ['ΣΑΚΙΔΙΑ'], price: 20, regular: 20, images: ['https://x.example/' + id + '.jpg'], url: 'https://x.example/p/' + id, status: 'publish', stock: true, attrs: [] });
  store.write('catalog-sf', { syncedAt: now, source: 'api', products: [P(1, 'Σακίδιο Mil-Tec μαύρο'), P(2, 'Σακίδιο Mil-Tec Πράσινο'), P(3, 'ΣΑΚΙΔΙΟ MIL-TEC')], categories: [{ id: 1, name: 'ΣΑΚΙΔΙΑ', slug: 's', parent: 0, count: 3, url: '' }], info: {}, engine: 2, mode: 'full' });
  fixes.invalidate();
  const kinds = fixes.sureKinds('sf', []);
  const nm = kinds.find((k) => k.field === 'name');
  ok(nm && nm.n === 2 && nm.on && nm.sample.length === 2 && nm.sample.every((x) => x.from && x.to), 'κάθε είδος: πόσες, αν είναι τικαρισμένο, παραδείγματα πριν → μετά', JSON.stringify(kinds));
  ok(kinds.every((k) => !['sku', 'varsku', 'price'].includes(k.field)), 'κωδικοί και τιμές δεν είναι ποτέ μέσα');
  let e1 = null; try { fixes.approveKinds('sf', { name: 1 }, 'τεστ'); } catch (e) { e1 = e; }
  ok(e1 && e1.status === 409 && fixes.sureKinds('sf', []).find((k) => k.field === 'name').n === 2, 'άλλος αριθμός από αυτόν που είδες: δεν εγκρίνεται τίποτα', e1 && e1.message);
  let e2 = null; try { fixes.approveKinds('sf', { price: 0 }, 'τεστ'); } catch (e) { e2 = e; }
  ok(!!e2, 'οι τιμές αρνούνται και από τη διαδρομή');
  ok(fixes.approveKinds('sf', { name: 2 }, 'τεστ').count === 2 && fixes.view({ site: 'sf', status: 'approved' }).counts.sites.sf >= 2, 'με τον ίδιο αριθμό: εγκρίνονται όσες είδες');
  ok(log.recent({ n: 1 }).length >= 2 && log.recent({ field: 'price,name', n: 100 }).length === 2 && !log.recent({ field: 'price', n: 100 }).length, '«Πρόσφατα»: η μαζική έγκριση δεν κόβεται στη μέση · πολλά είδη μαζί');
}

console.log('\nΈνα μοντέλο AI που λέει «όχι» σε όλα δεν μετράει');
{
  const S = require('../lib/aishift');
  const items = (n, no1) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['sf:' + i + ':name', { ok: i >= no1, model: 'm', v: 99, hash: 'x', at: new Date().toISOString() }]));
  store.write(S.REVIEW, { items: items(60, 55) });
  const a = S.modelNo('m');
  ok(a.n === 0 || a.useless, '55 «όχι» στα 60: άχρηστο για έλεγχο εγκεκριμένων', JSON.stringify(a));
  store.write(S.REVIEW, { items: items(60, 4) });
  ok(!S.modelNo('m').useless, '4 «όχι» στα 60: μετράει κανονικά', JSON.stringify(S.modelNo('m')));
}
console.log(`\n${passes} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
