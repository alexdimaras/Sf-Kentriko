'use strict';
// SF Κέντρο — έλεγχος αντιστοιχιών από τους τίτλους, χωρίς AI (31/12, B232): the program itself finds the matches whose
// titles contradict each other (another colour, another version) and shows them first; the same words = nothing to ask.
const fs = require('fs');
const os = require('os');
const path = require('path');
const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-titles-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
const now = new Date().toISOString();
const NAMES = ['ΣΑΚΙΔΙΟ 5.11 RUSH12 2.0 KANGAROO', 'ΖΑΚΕΤΑ PENTAGON HERCULES', 'ΦΑΚΟΣ NITECORE MH12PRO', 'ΤΣΑΝΤΑΚΙ PENTAGON KLEOS STEALTH', 'ΓΑΝΤΙΑ PENTAGON KARIA COYOTE'];
const THEIRS = ['Σακίδιο 5.11 Rush12 2.0 Μαύρο', 'Pentagon Hercules 2.0 Ζακέτα', 'Φακός Nitecore MH12 PRO', 'Pentagon Kleos Stealth Bag 2.0 Λίτρων', 'Γάντια Pentagon Karia'];
const products = NAMES.map((name, i) => ({ id: i + 1, type: 'simple', parent: 0, slug: 's' + i, url: 'https://shop.example/' + i, regular: 50, price: 50, sale: 0, inStock: true, cats: [11], catNames: ['Χ'], tags: [], attrs: [], images: [], variations: [], status: 'publish', sku: 'S' + i, brand: '', name }));
W('catalog-sf', { syncedAt: now, categories: [{ id: 11, name: 'Χ', slug: 'x', parent: 0, count: 5 }], products });
W('catalog-st', { syncedAt: now, categories: [], products: [] });
W('market', Object.fromEntries(products.map((p, i) => ['sf:' + p.id, { competitors: [{ url: 'https://a.gr/' + i, shop: 'a.gr', name: THEIRS[i], price: 45, match: 'exact', how: 'sku' }] }])));

(async () => {
  const A = require(APP + '/lib/accuracy'), T = require(APP + '/lib/titlecheck'), store = require(APP + '/lib/store');
  const v = (a, b) => T.check({ ours: { name: a }, theirs: { name: b, variant: '' } }).v;
  ok(v(NAMES[0], THEIRS[0]) === 'colour' && v(NAMES[1], THEIRS[1]) === 'version' && v(NAMES[2], THEIRS[2]) === 'same' && v(NAMES[4], THEIRS[4]) === '', 'another colour · another version · the same words · a colour only one writes: nothing to say', JSON.stringify(NAMES.map((n, i) => v(n, THEIRS[i]))));
  ok(v(NAMES[3], THEIRS[3]) !== 'version' && v('ΖΩΝΗ PENTAGON TACTICAL 1.5"', 'Ζώνη Pentagon Tactical 1.75"') !== 'version' && v('ΩΤΟΑΣΠΙΔΕΣ EARMOR M20 BLUETOOTH 5.1', 'Earmor M20 ωτοασπίδες Bluetooth') !== 'version', 'litres, inches and bluetooth are not a version');
  ok(A.aiWork().pool.length === 5, 'before the check: everything waits for the AI');
  await T.refresh();
  const w = A.aiWork();
  ok(w.pool.length === 2 && !w.pool.some((x) => ['sf:1', 'sf:2', 'sf:3'].includes(x.k)), 'after it: the AI is asked neither about the same words nor about what waits for the owner', JSON.stringify(w.pool.map((x) => x.k)));
  const d = T.doubts(10);
  ok(d.left === 2 && d.same === 1 && d.rows.map((r) => r.k).join() === 'sf:1,sf:2' && /χρώμα/.test(d.rows[0].title.why) && /2\.0/.test(d.rows[1].title.why), 'the suspicious ones, another colour first, each with its reason', JSON.stringify([d.left, d.same, d.rows.map((r) => [r.k, r.title])]));
  ok(T.doubts(1, 1).rows.map((r) => r.k).join() === 'sf:2' && T.doubts(1, 1).left === 2, '«the next ones»: those left unanswered are passed over');
  const m0 = JSON.stringify(store.read('market'));
  await T.refresh();
  ok(JSON.stringify(store.read('market')) === m0, 'the check alone changes no match');
  A.check({ k: 'sf:1', url: 'https://a.gr/0', verdict: 'no', reason: 'variant' }, 'x');
  A.check({ k: 'sf:2', url: 'https://a.gr/1', verdict: 'yes' }, 'x');
  ok(T.doubts(10).left === 0, 'answered: they leave the list at once', JSON.stringify(T.doubts(10)));
  store.update('market', {}, (x) => { x['sf:3'].competitors[0].name = 'Φακός Nitecore MH12 PRO Μαύρο 2.0'; return x; });
  ok(A.aiWork().pool.some((x) => x.k === 'sf:3'), 'the shop changed its title: the old result does not count');
  await T.refresh();
  ok(T.doubts(10).rows.map((r) => r.k).join() === 'sf:3', '…and it is checked again');
  store.flushSoon();
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
