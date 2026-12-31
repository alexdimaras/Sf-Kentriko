'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// the little shops of the tests run on this machine: the program may open private addresses here (never in use)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — automatic tests (npm test). Everything runs on this PC with made-up data: a temporary data folder,
// a little "supplier site" on 127.0.0.1, and the program itself in server mode. Nothing is sent anywhere.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-test-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);

// ---------- made-up shops, supplier and competitors ----------
const now = new Date().toISOString();
const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
const gtin = (base) => { const d = String(base).padStart(12, '0').slice(0, 12); let s = 0; for (let i = 0; i < 12; i++) s += Number(d[11 - i]) * (i % 2 === 0 ? 3 : 1); return d + ((10 - (s % 10)) % 10); };
function product(o) {
  const p = Object.assign({ type: 'simple', parent: 0, varLabel: '', slug: 's' + o.id, url: 'https://shop.example/p/' + o.id, regular: o.price, sale: 0, priceMax: 0, inStock: true, purchasable: true, cats: [11], catNames: ['Ρουχισμός'], tags: [], brandSource: 'attr:Κατασκευαστής', attrs: [], images: ['https://shop.example/i/' + o.id + 'a.jpg', 'https://shop.example/i/' + o.id + 'b.jpg'], thumb: '', imageAlts: [], short: '<ul><li>x</li></ul>', variations: [], status: 'publish',
    desc: '<p>Ποιοτικό προϊόν για καθημερινή και επαγγελματική χρήση, με ανθεκτικά υλικά και προσεγμένες ραφές. Ιδανικό για στρατιωτικούς, σώματα ασφαλείας και λάτρεις του outdoor. Διατίθεται στα καταστήματά μας και online, με γρήγορη αποστολή.</p><ul><li>Ανθεκτικό ύφασμα</li><li>Πολλές τσέπες</li></ul>' }, o);
  p.descLen = p.desc.replace(/<[^>]+>/g, '').length; p.shortLen = p.short.replace(/<[^>]+>/g, '').length;
  return p;
}
function world(supplierPort) {
  const cats = [{ id: 1, name: 'Uncategorized', slug: 'uncategorized', parent: 0, count: 1, url: '' }, { id: 11, name: 'Ρουχισμός', slug: 'rouxismos', parent: 0, count: 5, url: '' }, { id: 12, name: 'Μπουφάν', slug: 'mpoufan', parent: 11, count: 3, url: '' }, { id: 21, name: 'ΟΠΛΑ', slug: 'opla', parent: 0, count: 1, url: '' }];
  const sf = [
    product({ id: 101, name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0 ΜΑΥΡΟ', sku: 'K05007-01', brand: 'PENTAGON', price: 69.9 }),
    product({ id: 102, name: 'Σακίδιο Helikon-Tex Raccoon Mk2 20L', sku: 'PL-RCN-CD-11', brand: 'HELIKON-TEX', price: 89.9, desc: '', short: '', images: ['https://shop.example/i/102.jpg'] }),
    product({ id: 103, name: 'ΓΑNΤΙΑ MECHANIX M-PACT COYOTE', sku: 'MPT-72', brand: 'MECHANIX', price: 39.9 }),
    product({ id: 104, name: '5.11 TACTICAL ΜΠΟΥΦΑΝ SABRE 2.0', sku: '48112', brand: '5.11 TACTICAL', price: 219, cats: [1], catNames: ['Uncategorized'] }),
  ];
  for (const [id, n] of [[105, 'ΜΠΟΥΦΑΝ HELIKON-TEX LEVEL 7'], [106, 'ΜΠΟΥΦΑΝ PENTAGON ATLANTIC'], [107, 'ΜΠΟΥΦΑΝ CONDOR SUMMIT']]) sf.push(product({ id, name: n, sku: 'J' + id, brand: n.split(' ')[1], price: 120, cats: [12], catNames: ['Μπουφάν'] }));
  const st = [
    product({ id: 201, name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0 ΜΑΥΡΟ', sku: 'K05007-01', brand: 'PENTAGON', price: 74.9 }),
    product({ id: 203, name: 'ΠΙΣΤΟΛΙ ΚΡΟΤΟΥ BRUNI 92', sku: 'BR92', brand: 'BRUNI', price: 89, cats: [21], catNames: ['ΟΠΛΑ'] }),
  ];
  const cat = (products) => ({ syncedAt: now, source: 'api', products, categories: cats, info: { seo: 'yoast' }, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full', withVariations: true });
  W('catalog-sf', cat(sf)); W('catalog-st', cat(st));
  const base = 'http://127.0.0.1:' + supplierPort;
  W('suppliers', [{ id: 's1', name: 'Tactical Imports ΑΕ', brands: ['HELIKON-TEX', 'MECHANIX'], keywords: [], priceMode: 'retail', markup: 80, discount: 35, active: true, catalogMode: 'none', autoRefresh: true, createdAt: now }]);
  W('pricelist-s1', { importedAt: now, fileName: 'feed.xml', source: {}, mapping: { code: 'code', name: 'name', price: 'price' }, priceKind: 'retail', vatIncluded: true, items: [
    { key: 'c:PLRCNCD11', code: 'PL-RCN-CD-11', ean: gtin('590582012345'), name: 'Helikon-Tex Raccoon Mk2 Backpack 20L', brand: 'Helikon-Tex', price: 92, desc: '', images: [], url: base + '/p/raccoon', category: '', color: '', size: '', group: '', stock: '', prevPrice: null },
    { key: 'c:MPT72', code: 'MPT-72', ean: '5200000000001', name: 'Mechanix M-Pact Gloves Coyote', brand: 'Mechanix', price: 42, desc: '', images: [], url: base + '/p/login', category: '', color: '', size: '', group: '', stock: '', prevPrice: null },
  ] });
  W('costs', { 'sf:101': { cost: 40, source: 'manual', at: now } });
  W('competitors', [{ id: 'cA', name: 'shop-a', url: 'https://shop-a.example', kind: 'woo', enabled: true }, { id: 'cB', name: 'shop-b', url: 'https://shop-b.example', kind: 'woo', enabled: true }]);
  W('competitors-meta', { seed: 99 });
  const comp = (id, list) => W('comp-' + id, { kind: 'woo', at: now, products: list.map((x, i) => Object.assign({ id: i, s: '', u: `https://${id}.example/p/${i}`, pm: 0, r: 0, st: true, i: '', c: 'EUR' }, x)) });
  comp('cA', [{ n: 'ΓΑΝΤΙΑ MECHANIX M-PACT COYOTE', b: 'MECHANIX', p: 38 }]);
  comp('cB', [{ n: 'MECHANIX M-PACT ΓΑΝΤΙΑ COYOTE', b: 'MECHANIX', p: 37.5 }]);
  W('settings', { firstRunDone: true });
}

// a supplier's site: one real product page, one page that is really a login screen
function supplierSite() {
  const page = (name, desc, imgs) => `<!doctype html><html><head><meta charset="utf-8"><title>${name}</title><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name, brand: { name: 'Helikon-Tex' }, image: imgs })}</script></head><body><h1>${name}</h1><div id="tab-description">${desc}</div><table class="woocommerce-product-attributes"><tr><th>Υλικό</th><td>Cordura 500D</td></tr><tr><th>Βάρος</th><td>0,85 kg</td></tr></table></body></html>`;
  const srv = http.createServer((req, res) => {
    const b = 'http://127.0.0.1:' + srv.address().port;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    // a search engine and two product pages for the photo research (one is another product, one is the right one)
    if (req.url.startsWith('/search')) return res.end(`<html><body><div class="result"><a class="result__a" href="https://www.skroutz.gr/s/1">Skroutz</a></div><div class="result"><a class="result__a" href="${b}/p/other">Other</a></div><div class="result"><a class="result__a" href="${b}/p/maui">Maui</a></div></body></html>`);
    if (req.url === '/p/other') return res.end(page('ΣΤΥΛΟ ΑΛΛΟ ΠΡΟΪΟΝ', '<p>Άλλο προϊόν.</p>', ['https://img.example/other-1.jpg']));
    if (req.url === '/p/maui') return res.end(page('ΚΑΠΕΛΟ HELIKON-TEX MAUI', '<p>Καπέλο.</p>', ['https://img.example/maui-1.jpg', 'https://img.example/maui-2.jpg']));
    if (req.url === '/p/raccoon') return res.end(page('Helikon-Tex Raccoon Mk2 Backpack 20L', '<p>Το σακίδιο Raccoon Mk2 είναι συμπαγές σακίδιο ημέρας 20 λίτρων από Cordura 500D, με κύρια θήκη που ανοίγει σαν βαλίτσα.</p><p>Για χονδρική επικοινωνήστε στο 2104123456.</p><ul><li>Ιμάντες ώμου με επένδυση</li><li>Πάνελ MOLLE</li></ul>', [b + '/i/1.jpg', b + '/i/2.jpg', b + '/i/3.jpg']));
    return res.end(page('Σύνδεση', '<p>Please log in to see this page.</p>', []));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

(async () => {
  const srv = await supplierSite();
  world(srv.address().port);
  process.env.SFK_SEARCH_DDG = 'http://127.0.0.1:' + srv.address().port + '/search'; process.env.SFK_SEARCH_FAST = '1'; // the "internet" is this little server
  const store = require(APP + '/lib/store');
  const market = require(APP + '/lib/market');
  const fixes = require(APP + '/lib/fixes');
  const spell = require(APP + '/lib/spell');

  section('Αποθήκευση');
  ok(store.read('nothing-yet', null) === null && Array.isArray(store.read('nothing-yet', () => [])), 'a missing file gives each caller its own default (no "reading brands" crash)');
  ok(typeof require(APP + '/lib/supplierfind').view().counts === 'object', 'supplier search screen opens with no data yet');

  section('Τιμές αγοράς: πότε αλλάζει η τιμή');
  const off = (shop, price, o) => Object.assign({ shop, price, match: 'exact', inStock: true, country: 'GR', seenAt: now, url: 'https://' + shop + '/x' }, o || {});
  const decide = (ours, offers, cost) => { store.write('costs', cost ? { 'sf:9': cost } : {}); const ci = market.costInfo('sf', { id: 9 }); const st = market.stats(offers, { ours, costVat: ci.costVat, rrp: ci.rrp }); return Object.assign(market.decision(ours, st, offers, ci.floor, ci.costVat), { st }); };
  let d = decide(100, [off('a', 50)]);
  ok(d.action === 'watch' && !d.suggested, 'one cheaper shop (even with stock) only informs, never lowers the price', d.action);
  d = decide(100, [off('a', 80), off('b', 82)]);
  ok(d.action === 'lower' && d.suggested === 78.9, 'two shops agree → lower (median − 3%, ,90 ending)', d.action + ' ' + d.suggested);
  d = decide(100, [off('allaboutarmy.gr', 80), off('allaboutarmy.com', 82)]);
  ok(d.action === 'watch' && d.st.shops === 1 && d.st.confidence === 'low', '(10/12) one shop under two domains is ONE shop: never a change of price', d.action + ' ' + d.st.shops);
  d = decide(100, [off('a', 70), off('b', 72)], { cost: 60 });
  ok(d.action === 'nodata' && d.st.suspect === 2, 'prices under our cost are suspect (old stock / mistake) and do not count', d.action);
  d = decide(100, [off('a', 90), off('b', 92), off('c', 45)]);
  ok(d.action === 'lower' && d.st.suspect === 1, 'a price 50% under the others does not count', d.action);
  d = decide(100, [off('a', 50, { inStock: false })]);
  ok(d.action === 'nodata' && /Κανείς/.test(d.reason), 'out of stock elsewhere → no reason to lower');
  d = decide(70, [off('a', 65), off('b', 66)], { cost: 60 });
  ok(d.action === 'raise' && d.loss && d.suggested === 93.9, 'selling under cost → raise to the floor, whatever the others do', d.action + ' ' + d.suggested);
  // (10/12, «φτιάξε καλά τη λογική για την αγορά») one shop = one witness everywhere, the official site never counts
  d = decide(100, [off('allaboutarmy.gr', 80), off('allaboutarmy.com', 60, { web: true }), off('b', 82), off('c', 120)]);
  ok(d.st.count === 3 && d.st.shops === 3 && d.st.min === 80 && d.st.median === 82, '(10/12) a shop found twice (its catalog + its other domain on the internet) is counted ONCE in the median and the cheapest: its catalog is kept', JSON.stringify([d.st.count, d.st.min, d.st.median]));
  d = decide(100, [off('shop-a.gr', 80), off('shop-a.com', 79, { web: true, pendingShop: true }), off('b', 82)]);
  const dupNew = d.st && [d.st.newShops, d.st.dups].join('/');
  ok(dupNew === '0/1' && d.action === 'lower', '(10/12) a web page of a shop that is already a competitor is not a «new shop» waiting for approval: the same shop, counted once', dupNew + ' ' + d.action);
  const milOff = [off('mil-tec.de', 40), off('a', 90), off('b', 92)];
  d = decide(100, milOff);
  ok(milOff[0].flag === 'official' && d.st.count === 2 && d.st.min === 90, '(10/12, D-10e) the brand\'s official site (registry: mil-tec.de) never counts — even when our product has no brand field', milOff[0].flag + ' ' + d.st.min);
  d = decide(100, [off('www.mil-tec.de', 40)]);
  ok(d.action === 'nodata' && /επίσημο site/.test(d.reason), '(10/12) only the official site found → «Χωρίς στοιχεία», said why', d.reason);
  d = decide(100, [off('a', 98)]);
  ok(d.action === 'hold' && /ένδειξη/.test(d.reason), '(10/12) «Σωστή τιμή» from ONE shop says it is a hint, not proof', d.reason);
  {
    const ent = market.compute('sf', { id: 9, price: 100 }, { at: now, competitors: [off('a', 80), off('a.com', 70, { web: true }), off('b', 82), off('c', 84)] });
    ok(ent.rank === 1 + 3 && ent.of === 4 && ent.stats.shops === 3, '(10/12) rank «Nος από M» is among shops, each once (before: 5 of 5 with the same shop twice)', ent.rank + '/' + ent.of);
    ok(ent.action === 'lower' && /^μέση 82,00 € − 3% = 79,54 € → 79,90 €/.test(ent.how), '(10/12) how the new price came out is said: reference, strategy, ending', ent.how);
  }
  store.write('costs', { 'sf:101': { cost: 40, source: 'manual', at: now } });

  section('Λεξικό ορθογραφίας');
  ok(spell.dict().has('ΠΑΝΤΕΛΟΝΙ') && !spell.dict().has('ΠΙΙΣΤΟΛΙ'), 'known and unknown words');
  ok((spell.check('ΠΙΙΣΤΟΛΙ', new Map([['ΠΙΣΤΟΛΙ', 50]])) || {}).fix === 'ΠΙΣΤΟΛΙ', 'typing slip corrected (ΠΙΙΣΤΟΛΙ → ΠΙΣΤΟΛΙ)');
  ok(spell.knownStem('ΑΝΤΙΟΞΕΙΔΩΤΙΚΟ') && !spell.knownStem('ΜΕΣΟΟΘΥΡΩΝ'), 'word forms exact (no false matches)');

  section('Διορθώσεις: συμπληρώνονται μόνες τους, περιμένουν έγκριση');
  const r = await fixes.findSources(null, { maxPages: 5 });
  ok(r && r.pages >= 1, 'supplier pages are read', JSON.stringify(r));
  const all = fixes.compute().items;
  const one = (site, pid, field) => all.find((c) => c.site === site && c.pid === pid && c.field === field);
  const desc = one('sf', 102, 'desc');
  ok(desc && desc.level === 'high' && /Cordura 500D/.test(desc.to.html), 'missing description filled from the supplier page (same code → sure)');
  ok(desc && !/2104123456|χονδρικ/i.test(desc.to.html), "the supplier's phone / wholesale text never reaches our site");
  ok(desc && /^<h2>Σακίδιο Helikon-Tex Raccoon (Mk2|MK2) 20L<\/h2>/.test(desc.to.html), 'description starts with the title in Title Case');
  ok(one('sf', 102, 'images') && one('sf', 102, 'images').to.length === 4, 'photos added from the supplier page');
  ok(one('sf', 102, 'gtin') && one('sf', 102, 'gtin').to === gtin('590582012345'), 'EAN with a valid check digit');
  ok(!one('sf', 103, 'gtin'), 'EAN with a wrong check digit is not proposed');
  ok(!one('sf', 103, 'desc'), 'a login page is not taken as a description (title check)');
  ok(one('sf', 103, 'name') && one('sf', 103, 'name').to === 'ΓΑΝΤΙΑ MECHANIX M-PACT COYOTE', 'mixed Greek/Latin letters fixed in the title');
  ok(one('sf', 102, 'name') && one('sf', 102, 'name').to === 'ΣΑΚΙΔΙΟ HELIKON-TEX RACCOON MK2 20L', 'title to capitals without accents, codes too (Mk2 → MK2)');
  ok(one('sf', 104, 'cats') && one('sf', 104, 'cats').to.id === 12, 'category from similar products (ΜΠΟΥΦΑΝ → Μπουφάν)');
  ok(one('st', 201, 'price') && one('st', 201, 'price').to.regular === 69.9, 'ads site follows the price of the main site');
  ok(one('st', 203, 'published') && one('st', 203, 'published').to === -1, 'weapons become drafts on the ads site');
  const sure = fixes.approveSure('', '', 'test');
  ok(sure.count >= 5, 'approve all sure fixes in one go', String(sure.count));
  ok(one('st', 203, 'published').status === 'pending', '(31/12) what takes a product OFF a site is never in «approve all»: it waits for its own yes');
  // (codes, EAN, prices: never in bulk — approved one by one, as a person does)
  const oneByOne = fixes.compute().items.filter((c) => c.status === 'pending' && c.level === 'high' && fixes.ONE_BY_ONE.has(c.field) && c.exportable !== false).map((c) => c.id);
  ok(oneByOne.length >= 1 && !fixes.compute().items.some((c) => oneByOne.includes(c.id) && c.status === 'approved'), '«approve all sure» leaves codes / EAN / prices for one-by-one approval', String(oneByOne.length));
  for (const id of oneByOne) fixes.decide([id], 'approved', 'test');
  ok(require(APP + '/lib/knowledge').learned().counts.examples >= 1, 'approved titles are kept as examples of the shop\'s naming (Ρυθμίσεις → Λέξεις καταστήματος)', JSON.stringify(require(APP + '/lib/knowledge').learned().counts));
  const ex = fixes.exportFile('sf', 'test');
  { const bad = ex.files.flatMap((f) => require('./csvgolden').invariants(f.csv).map((b) => f.name + ': ' + b)); ok(bad.length === 0, 'the real update files keep every rule of a WooCommerce import — no blank cell that would erase (test/csvgolden.js)', bad.slice(0, 5).join(' · ')); }
  const allCsv = ex.files.map((f) => f.csv).join('');
  ok(allCsv.includes('Cordura 500D') && allCsv.includes('GTIN, UPC, EAN, or ISBN') && /ID,(SKU,)?Name/.test(allCsv), 'WooCommerce update files with only the changed columns', ex.files.map((f) => f.name + ' ' + f.count).join(' · '));
  ok(fixes.compute().items.filter((c) => c.status === 'exported').length === sure.count + oneByOne.length - fixes.compute().items.filter((c) => c.site === 'st' && c.status === 'approved').length, 'exported fixes are marked');
  {
    // (24/11: «it keeps the old changes, while nothing changed on the site») — the site read again 20 minutes after the
    // file, and it still has the old values: those changes go back to «waiting», said so; the rest stays «in the file»
    const exp0 = fixes.compute().items.filter((c) => c.status === 'exported' && c.site === 'sf').length;
    const st0 = store.read('fixes', {});
    const keep0 = JSON.parse(JSON.stringify(st0));
    const old = new Date(Date.now() - 30 * 60000).toISOString();
    for (const v of Object.values(st0)) if (v.status === 'exported') v.exportedAt = old;
    store.write('fixes', st0);
    const c0 = store.read('catalog-sf'); const sync0 = c0.syncedAt; store.write('catalog-sf', Object.assign({}, c0, { syncedAt: new Date().toISOString() }));
    fixes.invalidate();
    const na = fixes.compute().items.filter((c) => c.notApplied && c.site === 'sf');
    const vv = fixes.view({ site: 'sf', status: 'pending', notApplied: '1' });
    ok(exp0 > 0 && na.length === exp0 && na.every((c) => c.status === 'pending') && vv.counts.notApplied === exp0 && vv.cards.length > 0, 'in the file, but the site read after it has not changed: back to «waiting», marked «δεν μπήκε στο site»', JSON.stringify([exp0, na.length, vv.counts.notApplied]));
    ok(Object.keys(vv.counts.origins).length >= 1 && vv.origins.rules === 'Κανόνες', 'Διορθώσεις: counts by where each proposal comes from', JSON.stringify(vv.counts.origins));
    store.write('fixes', keep0); store.write('catalog-sf', Object.assign({}, store.read('catalog-sf'), { syncedAt: sync0 })); fixes.invalidate();
  }

  section('Τιμοκατάλογος: κάθε νέο αρχείο είναι νέα έκδοση (τίποτα δεν διαγράφεται επειδή λείπει)');
  {
    const pl = require(APP + '/lib/pricelist');
    const it = (code, price, stock) => ({ key: 'c:' + code, code, name: 'Προϊόν ' + code, price, stock });
    pl.saveVersion('vx', { importedAt: now, fileName: 'a.xml', items: [it('A1', 10, 'ναι'), it('A2', 20, 'ναι'), it('A3', 30, 'ναι')] });
    const d2 = pl.saveVersion('vx', { importedAt: now, fileName: 'b.xml', items: [it('A1', 12, 'ναι'), it('A2', 20, '0'), it('A4', 40, 'ναι')] });
    ok(d2.counts.before === 3 && d2.counts.after === 3 && d2.counts.added === 1 && d2.counts.price === 1 && d2.counts.stock === 1 && d2.counts.gone === 1, 'version 2: +1 new, 1 cost changed, 1 out of stock, 1 no longer in the file', JSON.stringify(d2.counts));
    const saved = store.read('pricelist-vx');
    ok(saved.version === 2 && saved.items.length === 3 && saved.gone.length === 1 && saved.gone[0].code === 'A3' && saved.gone[0].gone, 'the product missing from the new file is kept apart («gone», since when) — never deleted');
    const d3 = pl.saveVersion('vx', { importedAt: now, fileName: 'c.xml', items: [it('A1', 12, 'ναι'), it('A2', 20, '0'), it('A3', 31, 'ναι'), it('A4', 40, 'ναι')] });
    ok(d3.counts.back === 1 && d3.counts.added === 0 && store.read('pricelist-vx').gone.length === 0, 'it comes back by itself when a later file has it again');
    ok(pl.versions('vx').length === 3 && pl.versions('vx')[0].v === 3 && pl.versions('vx')[1].examples.price[0].from === 10, 'the history of the versions, with examples of each change');
  }

  section('Ροή εργασίας: κωδικός → στοιχεία → περιγραφή → τιμή');
  const flow = require(APP + '/lib/flow');
  const fv = flow.view({ stage: 1 });
  ok(fv.stages.length === 5 && fv.stages[4].id === 'ready', 'five steps, the last one is "ready"');
  const rowOf = (site, id) => flow.compute().rows.get(site + ':' + id);
  {
    // the «after» of a ready change beside its problem, with where it comes from (Πριν / Μετά everywhere)
    let px = null;
    for (const st of [1, 2, 3, 4, 5]) for (const r of flow.view({ stage: st }).rows) for (const x of r.problems) if (!px && x.fixId && x.after) px = x;
    ok(px && px.after.length > 0 && ['rules', 'site', 'sources', 'infer', 'mine'].includes(px.origin), 'Ροή: a problem with a ready change shows its «Μετά» and where it comes from', JSON.stringify(px));
  }
  ok(rowOf('sf', 102) && rowOf('sf', 102).stage === 5 && rowOf('sf', 102).waitingFile, 'a product whose fixes are all approved is ready (it only waits for the file to be uploaded)');
  // three new products: no code / the same code twice → step 1; a missing brand → step 2; a missing photo → step 3
  const cur = require(APP + '/lib/catalog').load('sf');
  const mk = (o) => ({ type: 'simple', parent: 0, regular: 20, sale: 0, price: 20, inStock: true, cats: [11], catNames: ['Ρουχισμός'], images: ['https://shop.example/i/x.jpg'], desc: '<p>' + 'Περιγραφή '.repeat(30) + '</p>', short: '<ul><li>a</li></ul>', status: 'publish', brand: 'ACME', tags: [], attrs: [], variations: [], url: 'https://shop.example/p/' + o.id, ...o });
  store.write('catalog-sf', Object.assign({}, cur, { products: cur.products.concat([
    mk({ id: 110, name: 'ΦΑΚΟΣ NITECORE MS450 BLACK', sku: '', brand: 'NITECORE' }), mk({ id: 111, name: 'ΣΤΥΛΟ ACME ΜΠΛΕ', sku: 'DUP-1' }), mk({ id: 112, name: 'ΣΤΥΛΟ ACME ΚΟΚΚΙΝΟ', sku: 'dup-1' }),
    mk({ id: 113, name: 'ΚΑΠΕΛΟ ACME ΜΑΥΡΟ', sku: 'CAP-1', brand: '' }), mk({ id: 114, name: 'ΚΑΣΚΟΛ ACME ΜΑΥΡΟ', sku: 'HAT-1', images: [], desc: '' }), mk({ id: 115, name: 'ΓΑΝΤΙΑ ACME ΜΑΥΡΑ', sku: 'GLV-1' }),
  ]) }));
  require(APP + '/lib/checks').invalidate();
  ok(rowOf('sf', 110).stage === 1 && rowOf('sf', 110).problems.some((x) => x.kind === 'nosku'), 'no code → step 1');
  ok(rowOf('sf', 111).stage === 1 && rowOf('sf', 112).stage === 1 && /3?2 προϊόντα|2 προϊόντα/.test(rowOf('sf', 111).problems[0].text), 'the same code on two products → step 1');
  ok(rowOf('sf', 113).stage === 2 && rowOf('sf', 114).stage <= 3 && rowOf('sf', 114).stage >= 2, 'no brand → step 2; no photo or text → not yet at the price step');
  ok(rowOf('sf', 115).stage === 5 && rowOf('sf', 115).problems.length === 0, 'a complete product is ready');
  ok(flow.view({ stage: 1 }).rows.some((r) => r.id === 110) && flow.summary().next.n === 1, 'the next step is the first one that still has work (1)');
  ok(flow.stageOf('sf', 999999) === 0, 'an unknown product has no step');
  ok(market.overview('sf', { ready: '1' }).rows.every((r) => !r.stage || r.stage >= 4), 'the prices list can show only products that finished steps 1-3');
  ok(/^<h2>Φακός Nitecore MS450 Black<\/h2>/.test(fixes.buildDesc({ name: 'ΦΑΚΟΣ NITECORE MS450 BLACK', brand: 'Nitecore', sku: 'MS450', desc: '', short: '' }, {})), 'description starts with the title in Title Case (Φακός Nitecore MS450 Black)');

  section('Συνοχή: απαγορευμένα στο Στρατιωτικά Είδη, αλλαγές που ακολουθούν, φωτογραφίες με πηγή');
  const cat0 = require(APP + '/lib/catalog');
  ok(cat0.bannedOnAds().has(203), 'a pistol on the ads site is "not allowed there"');
  const items203 = fixes.compute().items.filter((c) => c.site === 'st' && c.pid === 203);
  ok(items203.length === 1 && items203[0].field === 'published', 'for it the only proposal is to take it off the site (no text, photo, title or price work)', items203.map((c) => c.field).join());
  ok(flow.compute().rows.get('st:203').problems.every((x) => x.kind === 'ads-banned'), 'the flow asks nothing else for it');
  ok(!require(APP + '/lib/checks').run().checks.some((c) => c.id !== 'st-ads-banned' && c.items.some((i) => i.site === 'st' && i.id === 203)), 'no other check lists it');
  ok(!market.overview('st').rows.some((r) => r.id === 203), 'no price advice for it');
  // a pen on both sites: the title fix approved on SpecialForces is made on the ads site by itself
  const cs = require(APP + '/lib/catalog');
  const sfNow = cs.load('sf'), stNow = cs.load('st');
  store.write('catalog-sf', Object.assign({}, sfNow, { products: sfNow.products.concat([mk({ id: 160, name: 'Στυλό Zeta Πράσινο', sku: 'PEN-ZETA' }), mk({ id: 150, name: 'ΚΑΠΕΛΟ HELIKON-TEX MAUI', sku: 'HAT-MAUI', brand: 'HELIKON-TEX', images: [] })]) }));
  store.write('catalog-st', Object.assign({}, stNow, { products: stNow.products.concat([mk({ id: 260, name: 'Στυλό Zeta Πράσινο', sku: 'PEN-ZETA' })]) }));
  require(APP + '/lib/checks').invalidate(); fixes.invalidate();
  const nameSt0 = () => fixes.compute().items.find((c) => c.site === 'st' && c.pid === 260 && c.field === 'name');
  ok(!nameSt0(), 'before the main site decides, the ads site has no proposal of its own for the same change');
  fixes.approveSure('sf', '', 'test'); fixes.invalidate();
  const nameSt = nameSt0(), nameSf = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 160 && c.field === 'name');
  ok(nameSt && nameSf && nameSt.mirrorOf === nameSf.id && nameSt.status === 'approved' && nameSt.to === nameSf.to, 'after the yes on the main site the same title is approved for the ads site, automatically', JSON.stringify(fixes.compute().items.filter((c) => c.pid === 160 || c.pid === 260).map((c) => c.id + ' ' + c.status + ' ' + (c.mirrorOf || ''))) + ' links ' + JSON.stringify([...cs.links().sfToSt]));
  // photos: no supplier has the hat → a careful search; the page of ANOTHER product is refused; the source is shown
  const rr = await fixes.findSources(null, { maxPages: 5, maxResearch: 5 });
  const hatImgs = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 150 && c.field === 'images');
  // (29/11 master §5.5) the hat's page is ONE shop, the same product by its words only (no code, no EAN on it): its
  // photos are no longer proposed — of such proposals only ~16% were approved; better no photo than a wrong one
  ok(rr.researched >= 1 && !hatImgs, 'one researched page, the same product by words only: no photo proposed (it waits for a second shop or a code)', JSON.stringify([rr, hatImgs && hatImgs.source]));
  ok(!fixes.compute().items.some((c) => c.field === 'images' && (c.to || []).some((u) => /other/.test(u))), 'photos of another product on a result page are never taken');

  section('Λειτουργία διακομιστή: χρήστες και ασφάλεια');
  const port = 18000 + Math.floor(Math.random() * 1000);
  const env = Object.assign({}, process.env, { SFK_MODE: 'server', SFK_PORT: String(port), SFK_NO_AUTOSYNC: '1', SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: 'Test-pass-123456' });
  const child = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (b) => { log += b; }); child.stderr.on('data', (b) => { log += b; });
  for (let i = 0; i < 50 && !/Running at/.test(log); i++) await new Promise((x) => setTimeout(x, 100));
  const base = `http://127.0.0.1:${port}`;
  try {
    ok((await fetch(base + '/api/state')).status === 401, 'no login → 401');
    const bad = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'wrong-password' }) });
    ok(bad.status === 400, 'wrong password refused');
    const li = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'Test-pass-123456' }) });
    const cookie = (li.headers.get('set-cookie') || '').split(';')[0];
    const { csrf } = await li.json();
    ok(/HttpOnly/.test(li.headers.get('set-cookie')) && /SameSite=Strict/.test(li.headers.get('set-cookie')), 'session cookie HttpOnly + SameSite=Strict');
    ok((await fetch(base + '/api/state', { headers: { Cookie: cookie } })).status === 403, 'cookie without the session token → 403');
    ok((await fetch(base + '/api/state', { headers: { Cookie: cookie, 'X-SFK': csrf } })).status === 200, 'cookie + token → 200');
    ok((await fetch(base + '/api/state', { headers: { Cookie: cookie, 'X-SFK': csrf, Origin: 'https://evil.example' } })).status === 403, 'another site (Origin) → 403');
    const H = { Cookie: cookie, 'X-SFK': csrf, 'Content-Type': 'application/json' };
    ok((await fetch(base + '/api/users', { method: 'POST', headers: H, body: JSON.stringify({ user: 'maria', name: 'Μαρία', password: 'Piraeus-shop-1' }) })).status === 200, 'admin adds a user');
    const l2 = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'maria', password: 'Piraeus-shop-1' }) });
    const c2 = (l2.headers.get('set-cookie') || '').split(';')[0], t2 = (await l2.json()).csrf;
    ok((await fetch(base + '/api/settings', { method: 'POST', headers: { Cookie: c2, 'X-SFK': t2, 'Content-Type': 'application/json' }, body: '{"vat":10}' })).status === 403, 'a staff user cannot change settings');
    ok((await fetch(base + '/api/fixes', { headers: { Cookie: c2, 'X-SFK': t2 } })).status === 200, 'a staff user works normally');
    const S2 = { Cookie: c2, 'X-SFK': t2, 'Content-Type': 'application/json' };

    section('Κινητό: QR, «μείνε συνδεδεμένος», χαμένο κινητό, αντίγραφο σε αρχείο');
    const qr = await (await fetch(base + '/api/qr?text=' + encodeURIComponent('http://192.168.1.20:17321/'), { headers: H })).json();
    ok(qr.size >= 21 && qr.rows.length === qr.size && /^[01]+$/.test(qr.rows[0]), 'QR code for the shop address', JSON.stringify(qr).slice(0, 80));
    ok((await fetch(base + '/api/qr?text=' + encodeURIComponent('javascript:alert(1)'), { headers: H })).status === 400, 'QR only for http(s) addresses');
    const l3 = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'maria', password: 'Piraeus-shop-1', remember: true }) });
    const c3 = (l3.headers.get('set-cookie') || '').split(';')[0], t3 = (await l3.json()).csrf;
    let list = (await (await fetch(base + '/api/users', { headers: H })).json()).sessions;
    const phone = list.find((x) => x.remembered && x.user === 'Μαρία');
    ok(phone && !phone.current && list.some((x) => x.current), 'the remembered phone and "this device" are shown');
    ok((await fetch(base + '/api/users/session-end', { method: 'POST', headers: S2, body: JSON.stringify({ id: phone.id }) })).status === 403, 'only an administrator signs out a device');
    ok((await fetch(base + '/api/users/session-end', { method: 'POST', headers: H, body: JSON.stringify({ id: phone.id }) })).status === 200, 'administrator signs out the lost phone');
    ok((await fetch(base + '/api/state', { headers: { Cookie: c3, 'X-SFK': t3 } })).status === 401, 'that phone is out at once');
    ok((await fetch(base + '/api/state', { headers: { Cookie: c2, 'X-SFK': t2 } })).status === 200, "the user's other devices stay signed in");
    ok((await fetch(base + '/api/backup/make', { method: 'POST', headers: S2 })).status === 403, 'a staff user cannot take a copy of all the data');
    const bk = await (await fetch(base + '/api/backup/make', { method: 'POST', headers: H })).json();
    ok(/^sf-kentro-antigrafo-[0-9a-f]{12}-\d{8}-\d{6}\.json\.gz$/.test(bk.name) && bk.files > 5, 'one-file copy of the data', bk.name + ' ' + bk.files);
    ok((await fetch(base + bk.url, { headers: { Cookie: c2 } })).status === 403, 'a staff user cannot download the copy even with its name');
    const gz = Buffer.from(await (await fetch(base + bk.url, { headers: { Cookie: cookie } })).arrayBuffer());
    const raw = require('zlib').gunzipSync(gz).toString('utf8');
    ok(raw.startsWith('SFKPACK2\n') && /settings\n\d+\n\{/.test(raw) && !/sessions\n\d+\n\{/.test(raw), 'the copy has the data but not the open sessions');
    const up = await fetch(base + '/api/backup/upload', { method: 'POST', headers: H, body: JSON.stringify({ base64: gz.toString('base64') }) });
    const restoredFile = await up.json();
    ok(up.status === 200 && restoredFile.files === bk.files, 'restore from the file', JSON.stringify({ status: up.status, backupFiles: bk.files, restored: restoredFile }));
    const junk = await fetch(base + '/api/backup/upload', { method: 'POST', headers: H, body: JSON.stringify({ base64: Buffer.from('not a copy').toString('base64') }) });
    ok(junk.status === 400 && /αντίγραφο/.test((await junk.json()).error), 'a wrong file is refused and nothing changes');

    await fetch(base + '/api/logout', { method: 'POST', headers: { Cookie: c2, 'X-SFK': t2 } });
    ok((await fetch(base + '/api/state', { headers: { Cookie: c2, 'X-SFK': t2 } })).status === 401, 'after logout the session is gone');
  } finally { child.kill(); }

  // "stay signed in": 2 hours without use end a normal session, not a remembered one (clock moved forward)
  const users = require(APP + '/lib/users');
  const adm = users.byId(users.list().find((x) => x.user === 'admin').id);
  const normal = users.startSession(adm, '127.0.0.1', 'test', false), kept = users.startSession(adm, '127.0.0.1', 'test', true);
  const realNow = Date.now;
  Date.now = () => realNow() + 2 * 3600e3;
  try { ok(!users.session(normal.sid) && !!users.session(kept.sid), '«Μείνε συνδεδεμένος»: 2 hours idle end only the normal session'); } finally { Date.now = realNow; }
  let msg = '';
  try { require(APP + '/lib/secrets').reveal('aes:' + Buffer.alloc(40, 7).toString('base64')); } catch (e) { msg = e.message; }
  ok(/άλλον υπολογιστή/.test(msg), 'a B2B password saved on another PC asks to be typed again (clear message)', msg);

  section('Αντίγραφο εκτός PC: τα δεδομένα μένουν σε ιδιωτικό GitHub μετά από κάθε επανεκκίνηση');
  // a little "GitHub": trees, blobs, commits, refs, contents — only what the program uses
  const zlibT = require('zlib');
  const ghState = { head: null, commits: 0, fail: false, puts: 0, blobPosts: 0, slow: 0, blobs: new Map(), trees: new Map(), commitsMap: new Map(), auth: '' };
  const ghTree = () => (ghState.head ? ghState.trees.get(ghState.commitsMap.get(ghState.head)) : []);
  const ghFile = (name) => { const e = ghTree().find((x) => x.path === name); return e ? ghState.blobs.get(e.sha) : null; };
  const ghPart = (name) => { const b = ghFile('data/' + name + '.json.gz'); return b ? JSON.parse(zlibT.gunzipSync(b).toString('utf8')) : null; };
  const ghSrv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', async () => {
      ghState.auth = req.headers.authorization || '';
      const j = body ? JSON.parse(body) : {};
      const out = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o || {})); };
      if (ghState.fail) return out(500, { message: 'down' });
      const id = () => require('crypto').randomBytes(20).toString('hex');
      const commit = (entries) => { const t = id(), c = id(); ghState.trees.set(t, entries); ghState.commitsMap.set(c, t); ghState.head = c; ghState.commits++; };
      let m;
      if (req.method === 'GET' && (m = req.url.match(/\/git\/trees\/(backup-[\d-]+)\?recursive=1$/))) {
        const c = ghState.refs && ghState.refs.get('refs/heads/' + m[1]);
        if (!c) return out(404);
        return out(200, { tree: ghState.trees.get(ghState.commitsMap.get(c)).map((e) => ({ path: e.path, mode: e.mode, type: 'blob', sha: e.sha, size: ghState.blobs.get(e.sha).length })) });
      }
      if (req.method === 'GET' && /\/git\/trees\/main\?recursive=1$/.test(req.url)) {
        if (ghState.slow) await new Promise((x) => setTimeout(x, ghState.slow));
        if (!ghState.head) return out(409, { message: 'Git Repository is empty.' });
        return out(200, { tree: ghTree().map((e) => ({ path: e.path, mode: e.mode, type: 'blob', sha: e.sha, size: ghState.blobs.get(e.sha).length })) });
      }
      if (req.method === 'GET' && (m = req.url.match(/\/git\/blobs\/([0-9a-f]+)$/))) { const bl = ghState.blobs.get(m[1]); if (!bl) return out(404); res.writeHead(200); return res.end(bl); }
      if (req.method === 'GET' && (m = req.url.match(/\/contents\/([^?]+)/))) { const bl = ghFile(decodeURIComponent(m[1])); if (!bl) return out(404); res.writeHead(200); return res.end(bl); }
      if (req.method === 'PUT' && (m = req.url.match(/\/contents\/([^?]+)/))) { const k = id(); ghState.blobs.set(k, Buffer.from(j.content, 'base64')); commit(ghTree().filter((e) => e.path !== m[1]).concat([{ path: decodeURIComponent(m[1]), mode: '100644', type: 'blob', sha: k }])); ghState.puts++; return out(201, { content: { sha: k } }); }
      if (req.method === 'POST' && /\/git\/blobs$/.test(req.url)) { if (!ghState.head) return out(409, { message: 'Git Repository is empty.' }); const k = id(); ghState.blobs.set(k, Buffer.from(j.content, 'base64')); ghState.blobPosts++; return out(201, { sha: k }); }
      if (req.method === 'POST' && /\/git\/trees$/.test(req.url)) { if (j.tree.some((e) => !ghState.blobs.has(e.sha))) return out(422, { message: 'tree.sha is not a valid blob' }); const k = id(); ghState.trees.set(k, j.tree); return out(201, { sha: k }); }
      if (req.method === 'POST' && /\/git\/commits$/.test(req.url)) { const k = id(); ghState.commitsMap.set(k, j.tree); return out(201, { sha: k, parents: j.parents }); }
      if (req.method === 'POST' && /\/git\/refs$/.test(req.url)) { ghState.refs = ghState.refs || new Map(); if (ghState.refs.has(j.ref)) return out(422); ghState.refs.set(j.ref, j.sha); return out(201, { ref: j.ref }); }
      if (req.method === 'PATCH' && (m = req.url.match(/\/git\/refs\/(heads\/backup-[\d-]+)$/))) { ghState.refs.set('refs/' + m[1], j.sha); return out(200, {}); }
      if (req.method === 'GET' && /\/git\/matching-refs\/heads\/backup-$/.test(req.url)) return out(200, [...(ghState.refs || new Map()).keys()].map((ref) => ({ ref })));
      if (req.method === 'DELETE' && (m = req.url.match(/\/git\/refs\/(heads\/backup-[\d-]+)$/))) { ghState.refs.delete('refs/' + m[1]); return out(204); }
      if (req.method === 'PATCH' && /\/git\/refs\/heads\/main$/.test(req.url)) { if (!ghState.commitsMap.has(j.sha)) return out(422); ghState.head = j.sha; ghState.commits++; return out(200, { object: { sha: j.sha } }); }
      return out(404, { message: 'not here: ' + req.method + ' ' + req.url });
    });
  });
  await new Promise((r) => ghSrv.listen(0, '127.0.0.1', r));
  const ghEnv = (dataDir, port2) => Object.assign({}, process.env, { SFK_DATA: dataDir, APPDATA: dataDir + '-cfg', SFK_MODE: 'server', SFK_PORT: String(port2), SFK_NO_AUTOSYNC: '1', SFK_GITHUB_DATA: 'shop/sf-kentro-data', SFK_GITHUB_TOKEN: 'test-token', SFK_GITHUB_API: 'http://127.0.0.1:' + ghSrv.address().port, SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: 'Test-pass-123456', SFK_NO_OPEN: '1' });
  const startApp = async (dataDir, port2, waitMs, until) => {
    const c = spawn(process.execPath, [path.join(APP, 'server.js')], { env: ghEnv(dataDir, port2), stdio: ['ignore', 'pipe', 'pipe'] });
    let lg = ''; c.stdout.on('data', (b) => { lg += b; }); c.stderr.on('data', (b) => { lg += b; });
    const re = until || /Cloud data/;
    for (let i = 0; i < (waitMs || 8000) / 100 && !(re.test(lg) && /Running at/.test(lg)); i++) await new Promise((x) => setTimeout(x, 100));
    return { c, log: () => lg };
  };
  const stopApp = (a) => new Promise((r) => { a.c.on('exit', r); a.c.kill(process.platform === 'win32' ? 'SIGINT' : 'SIGTERM'); });
  const loginTo = async (b2) => { const l = await fetch(b2 + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'Test-pass-123456', remember: true }) }); return { cookie: (l.headers.get('set-cookie') || '').split(';')[0], csrf: (await l.json()).csrf }; };
  const setting = (port2, s0, o) => fetch(`http://127.0.0.1:${port2}/api/settings`, { method: 'POST', headers: { Cookie: s0.cookie, 'X-SFK': s0.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  const cloudSave = async (port2, s0) => (await fetch(`http://127.0.0.1:${port2}/api/cloud/save`, { method: 'POST', headers: { Cookie: s0.cookie, 'X-SFK': s0.csrf } })).json();
  const p1 = 19100 + Math.floor(Math.random() * 400);
  const a1 = await startApp(path.join(tmp, 'cloud1'), p1);
  const s1 = await loginTo('http://127.0.0.1:' + p1);
  ok((await setting(p1, s1, { minShops: 3 })).status === 200, 'first start on an empty cloud: works, a setting is changed');
  const sv = await cloudSave(p1, s1);
  ok(sv.saved && ghPart('settings') && ghPart('settings').minShops === 3 && ghPart('users') && /test-token/.test(ghState.auth), 'saved to the private repository, one compressed file per data file (first time on an empty repository)', JSON.stringify(sv));
  ok(!ghFile('README.md') && ghTree().every((e) => /^data\/[a-z0-9._-]+\.json\.gz$/.test(e.path)), 'the repository holds only the data files', ghTree().map((e) => e.path).join(' '));
  const today = 'refs/heads/backup-' + new Date().toISOString().slice(0, 10);
  ok(ghState.refs && ghState.refs.has(today) && ghState.commitsMap.has(ghState.refs.get(today)), 'a dated copy of the day is kept beside it (backup-YYYY-MM-DD), that later saves never change');
  for (let i = 1; i <= 40; i++) ghState.refs.set('refs/heads/backup-' + new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), ghState.refs.get(today));
  const sentBefore = ghState.blobPosts, usersSha = ghTree().find((e) => e.path === 'data/users.json.gz').sha;
  ok((await cloudSave(p1, s1)).same === true && ghState.blobPosts === sentBefore, 'nothing changed: nothing is sent');
  await setting(p1, s1, { minShops: 4 });
  const sv2 = await cloudSave(p1, s1);
  ok(sv2.saved && sv2.sent >= 1 && sv2.sent <= 3 && ghState.blobPosts - sentBefore === sv2.sent && ghTree().find((e) => e.path === 'data/users.json.gz').sha === usersSha && ghPart('settings').minShops === 4, 'after a change only the changed files are sent (the rest stay as they are; the settings, the session and the audit log)', JSON.stringify(sv2));
  await setting(p1, s1, { minShops: 5 });
  const c0 = ghState.commits;
  // On Windows child.kill(SIGTERM/SIGINT) terminates the child without delivering a catchable console signal.
  // Exercise the same final backup explicitly there; Unix exercises the real shutdown handler below.
  const windowsFinalSave = process.platform === 'win32' ? await cloudSave(p1, s1) : null;
  await stopApp(a1);
  ok((process.platform === 'win32' ? windowsFinalSave && windowsFinalSave.saved : ghState.commits > c0) && ghPart('settings').minShops === 5, process.platform === 'win32' ? 'before a Windows hard-stop, the final backup saves the last change' : 'when the program stops, the last change is saved (one commit without history)', String(ghState.commits));
  // a new machine with an empty disk; GitHub answers slowly
  ghState.slow = 1500;
  const p2 = p1 + 1;
  const a2 = await startApp(path.join(tmp, 'cloud2'), p2, 8000, /Running at/);
  const early = await fetch(`http://127.0.0.1:${p2}/api/session`);
  const pingEarly = await (await fetch(`http://127.0.0.1:${p2}/ping`)).json();
  ok(early.status === 503 && (await early.json()).starting === true && pingEarly.starting === true, 'while the data is on its way the program is already open and says "starting" (the screens try again by themselves)', String(early.status));
  for (let i = 0; i < 80 && !/Cloud data/.test(a2.log()); i++) await new Promise((x) => setTimeout(x, 100));
  ghState.slow = 0;
  const st2 = await fetch(`http://127.0.0.1:${p2}/api/state`, { headers: { Cookie: s1.cookie, 'X-SFK': s1.csrf } });
  ok(st2.status === 200, 'after the restart the phone is still signed in (sessions restored)', String(st2.status));
  ok(st2.status === 200 && (await st2.json()).settings.minShops === 5, 'after the restart on an empty disk every change is back');
  const changedAfterRestart = await setting(p2, s1, { minShops: 6 }); // deterministic local edit: exercise the changed-file path after restore
  const sent2 = ghState.blobPosts;
  const afterRestartSave = await cloudSave(p2, s1);
  ok(changedAfterRestart.status === 200 && afterRestartSave.saved && afterRestartSave.sent >= 1 && afterRestartSave.sent < afterRestartSave.files && ghState.blobPosts - sent2 === afterRestartSave.sent, 'after restart only the locally changed file is resent, not the whole backup', JSON.stringify({ result: afterRestartSave, newBlobs: ghState.blobPosts - sent2 }));
  // a session taken away stays away, even when the machine is cut off right after (no save on the way out)
  const sB = await loginTo(`http://127.0.0.1:${p2}`);
  await cloudSave(p2, s1); // the cloud now knows this device
  const lo = await (await fetch(`http://127.0.0.1:${p2}/api/logout`, { method: 'POST', headers: { Cookie: sB.cookie, 'X-SFK': sB.csrf } })).json();
  ok(lo.saved === true, 'a sign-out is saved outside at once and the answer says so', JSON.stringify(lo));
  await new Promise((r) => { a2.c.on('exit', r); a2.c.kill('SIGKILL'); });
  const pX = p1 + 7;
  const aX = await startApp(path.join(tmp, 'cloudX'), pX, 8000, /Running at/);
  for (let i = 0; i < 80 && !/Cloud data/.test(aX.log()); i++) await new Promise((x) => setTimeout(x, 100));
  const gone = await fetch(`http://127.0.0.1:${pX}/api/state`, { headers: { Cookie: sB.cookie, 'X-SFK': sB.csrf } });
  const still = await fetch(`http://127.0.0.1:${pX}/api/state`, { headers: { Cookie: s1.cookie, 'X-SFK': s1.csrf } });
  ok(gone.status === 401 && still.status === 200, 'after a hard stop and a restart the signed-out device is still out (the other one still in)', String([gone.status, still.status]));
  await stopApp(aX);
  // a restore from the dated copy of the day: the settings go back to what the copy holds, the saves go on to main
  const dayRef = 'refs/heads/backup-' + new Date().toISOString().slice(0, 10);
  const minBefore = ghPart('settings').minShops;
  process.env.SFK_RESTORE_FROM = dayRef.replace('refs/heads/', '');
  const pR = p1 + 8;
  const aR = await startApp(path.join(tmp, 'cloudR'), pR, 8000, /Cloud data|Restored from/);
  delete process.env.SFK_RESTORE_FROM;
  const sR = await loginTo('http://127.0.0.1:' + pR);
  const stR = await (await fetch(`http://127.0.0.1:${pR}/api/state`, { headers: { Cookie: sR.cookie, 'X-SFK': sR.csrf } })).json();
  ok(/Restored from backup-/.test(aR.log()) && stR.settings.minShops === 3 && minBefore !== 3, 'a restore from the dated copy of the day brings back what it held (minShops 3, not ' + minBefore + ')', JSON.stringify([stR.settings && stR.settings.minShops, aR.log().slice(-600)]));
  await stopApp(aR);
  // (a2 was cut off above)
  // the previous way of saving (everything in one file): read as it is, and the next save turns it into parts
  const oldDir = path.join(tmp, 'cloud-old');
  fs.mkdirSync(oldDir, { recursive: true });
  fs.writeFileSync(path.join(oldDir, 'settings.json'), JSON.stringify({ minShops: 7 }));
  const packFile = path.join(tmp, 'old-pack.gz');
  await new Promise((r) => spawn(process.execPath, ['-e', `require(${JSON.stringify(path.join(APP, 'lib', 'store.js'))}).pack({ allow: ['sessions'], file: ${JSON.stringify(packFile)} }).then(() => process.exit(0))`], { env: Object.assign({}, process.env, { SFK_DATA: oldDir, APPDATA: oldDir + '-cfg' }), stdio: 'ignore' }).on('exit', r));
  const oldKey = 'f'.repeat(40), oldTree = 'e'.repeat(40), oldCommit = 'd'.repeat(40);
  ghState.blobs.set(oldKey, fs.readFileSync(packFile)); ghState.trees.set(oldTree, [{ path: 'sf-kentro-data.json.gz', mode: '100644', type: 'blob', sha: oldKey }]); ghState.commitsMap.set(oldCommit, oldTree); ghState.head = oldCommit;
  const p4 = p1 + 3;
  const a4 = await startApp(path.join(tmp, 'cloud4'), p4);
  const s4 = await loginTo('http://127.0.0.1:' + p4);
  const st4 = await (await fetch(`http://127.0.0.1:${p4}/api/state`, { headers: { Cookie: s4.cookie, 'X-SFK': s4.csrf } })).json();
  const sv4 = await cloudSave(p4, s4);
  ok(st4.settings.minShops === 7 && sv4.saved && ghPart('settings').minShops === 7 && !!ghFile('sf-kentro-data.json.gz'), 'data saved the previous way (one file) is read, and the next save turns it into parts (the old file stays for now)', JSON.stringify(sv4));
  await stopApp(a4);
  const p5 = p1 + 4;
  const a5 = await startApp(path.join(tmp, 'cloud5'), p5);
  const s5 = await loginTo('http://127.0.0.1:' + p5);
  await setting(p5, s5, { minShops: 2 });
  const sv5 = await cloudSave(p5, s5);
  ok(sv5.saved && ghPart('settings').minShops === 2 && !ghFile('sf-kentro-data.json.gz'), 'once a start has read the parts back, the old file is dropped', JSON.stringify(sv5));
  await stopApp(a5);
  // GitHub down at start: the program opens, but never saves an empty start over the good data
  ghState.fail = true;
  const before = ghState.commits;
  const p3 = p1 + 2;
  const a3 = await startApp(path.join(tmp, 'cloud3'), p3, 60000, /Cloud data could not be read/); // it tries 5 times (about 30 s) before giving up
  ok(/Cloud data could not be read/.test(a3.log()), 'GitHub unreachable at start: said clearly');
  ghState.fail = false;
  const s3 = await loginTo('http://127.0.0.1:' + p3);
  const sv3 = await fetch(`http://127.0.0.1:${p3}/api/cloud/save`, { method: 'POST', headers: { Cookie: s3.cookie, 'X-SFK': s3.csrf } });
  await stopApp(a3);
  ok(ghState.commits === before && (await sv3.json()) === null, 'then nothing is saved over the good data (until a restart reads it)');
  ghSrv.close();

  section('Κλειστή κονσόλα: ο server συνεχίζει, το log δεν γεμίζει τον δίσκο (7/12)');
  {
    // (7/12) a server whose console / parent is gone wrote every console line to a closed pipe: EPIPE → «uncaught» →
    // console again → a loop (seen: 3 GB of log.txt in seconds, the server not answering)
    const dir = path.join(tmp, 'epipe');
    const pe = 19000 + Math.floor(Math.random() * 500);
    const c = spawn(process.execPath, [path.join(APP, 'server.js')], { env: Object.assign({}, process.env, { SFK_MODE: 'server', SFK_PORT: String(pe), SFK_DATA: path.join(dir, 'data'), APPDATA: path.join(dir, 'cfg'), SFK_NO_AUTOSYNC: '1', SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: 'Test-pass-123456' }), stdio: ['ignore', 'pipe', 'pipe'] });
    c.stdout.destroy(); c.stderr.destroy(); // (the other end closed before the server says anything)
    const logF = path.join(dir, 'cfg', 'SF-Kentro', 'log.txt');
    const size = () => { try { return fs.statSync(logF).size; } catch (_) { return 0; } };
    let up = false, big = 0;
    for (let i = 0; i < 75 && !up; i++) {
      await new Promise((x) => setTimeout(x, 200));
      big = Math.max(big, size());
      if (big > 20 * 1048576) break; // (the loop is back: stop at once, before the disk fills)
      try { up = (await fetch(`http://127.0.0.1:${pe}/healthz`)).ok; } catch (_) { up = false; }
    }
    if (up) { await new Promise((x) => setTimeout(x, 1500)); big = Math.max(big, size()); }
    try { c.kill('SIGKILL'); } catch (_) { /* gone */ }
    ok(up && big < 1048576, 'its console closed: the server starts and answers, its log stays small (no EPIPE loop)', JSON.stringify({ up, logBytes: big }));
  }

  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
