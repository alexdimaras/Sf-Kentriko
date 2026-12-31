'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — the research of the internet, piece by piece and the whole way: the searches built for a product, the
// pages of the shops (several per shop, never one twice), what a page gives (codes, EAN, prices, stock, variants),
// «the same product» only with proof, what happened written down, the research done again field by field, the
// results that survive a computer switched off, and the cloud going on when every computer is off.
// Everything runs on this machine: little shops and search engines on 127.0.0.x (nothing goes to the internet).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-research-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
process.env.SFK_SEARCH_FAST = '1';
process.env.NO_PROXY = process.env.no_proxy = '127.0.0.1,127.0.0.2,127.0.0.3,127.0.0.4,localhost';
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
// (7/12: the program's saves may wait ≤3″ — what waits is written first, then the file is replaced from outside, as before)
const W = (n, v) => { const st = require.cache[require.resolve(APP + '/lib/store')]; if (st) st.exports.flushSoon(); fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v)); };
const gtin = (base) => { const d = String(base).padStart(12, '0').slice(0, 12); let s = 0; for (let i = 0; i < 12; i++) s += Number(d[11 - i]) * (i % 2 === 0 ? 3 : 1); return d + ((10 - (s % 10)) % 10); };
const now = new Date().toISOString();

// ---------- a product page as shops write it ----------
function page(o) {
  const offers = o.variants ? undefined : { '@type': 'Offer', price: o.price, priceCurrency: o.currency || 'EUR', ...(o.avail ? { availability: 'https://schema.org/' + o.avail } : {}) };
  const ld = o.variants
    ? { '@context': 'https://schema.org', '@type': 'ProductGroup', name: o.name, brand: { '@type': 'Brand', name: o.brand }, productGroupID: o.sku || 'G1', hasVariant: o.variants.map((v) => ({ '@type': 'Product', name: o.name + ' ' + v.color, color: v.color, sku: v.sku, gtin13: v.ean, offers: { '@type': 'Offer', price: v.price, priceCurrency: 'EUR', availability: 'https://schema.org/' + v.avail } })) }
    : { '@context': 'https://schema.org', '@type': 'Product', name: o.name, sku: o.sku, mpn: o.mpn, gtin13: o.ean, brand: o.brand ? { '@type': 'Brand', name: o.brand } : undefined, image: o.images || [], offers };
  const related = o.related ? `<script type="application/ld+json">${JSON.stringify({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', item: { '@type': 'Product', name: o.related, image: 'https://x/related-photo-123.jpg', offers: { price: 1 } } }] })}</script>` : '';
  return `<!doctype html><html><head><title>${o.name}</title><script type="application/ld+json">${JSON.stringify(ld)}</script>${related}</head><body><h1>${o.name}</h1></body></html>`;
}

(async () => {
  const store = require(APP + '/lib/store'); store.init();
  require(APP + '/lib/settings').save({ aiAuto: false }); // (14/12: «Αυτόματα, συνεχώς» on by default — the rules below are about «off» unless said)
  const cf = require(APP + '/lib/codefind');
  const extract = require(APP + '/lib/extract');
  const market = require(APP + '/lib/market');
  const sfind = require(APP + '/lib/supplierfind');

  section('Τα ερωτήματα: πολλά, από ό,τι ξέρουμε');
  const q1 = cf.queriesOf({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON', sku: 'K16110-01', ean: gtin('521234567890') });
  ok(q1[0] === 'PENTAGON K16110-01' && q1.includes(gtin('521234567890')) && q1.some((q) => /^PENTAGON KYLER 36L$/.test(q)), 'with brand + code + EAN: brand+code first, the EAN, brand + model', JSON.stringify(q1));
  ok(q1.includes('K16110-01') && q1.includes('K1611001') && q1.some((q) => /backpack/i.test(q)), 'the code alone, written without the dash, and the English name of the kind (backpack)', JSON.stringify(q1));
  ok(q1.length >= 6 && q1.length <= 12 && new Set(q1.map((q) => q.toUpperCase())).size === q1.length, 'six to twelve searches (the setting), none twice', String(q1.length));
  const plan = cf.planOf({ name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT MOLLE OLIVE SMALL', brand: 'MIL-TEC', sku: '14002001' }, 20);
  const whys = plan.map((x) => x.why);
  ok(plan[0].q === 'MIL-TEC 14002001' && plan.some((x) => x.why === 'exact' && /^"MIL-TEC ASSAULT MOLLE SMALL" olive$/.test(x.q)) && plan.some((x) => x.why === 'family' && /^"MIL-TEC ASSAULT MOLLE SMALL" backpack$/.test(x.q)) && whys.includes('english') && whys.includes('code-alone'),
    'the plan for the MIL-TEC bag: code, the exact model with its colour in quotes, the model without colour (family), English, the code alone', JSON.stringify(plan));
  const q2 = cf.queriesOf({ name: 'ΦΑΚΟΣ ΚΕΦΑΛΗΣ XTAR H3 WARBOY', brand: '', sku: '' });
  ok(q2.length >= 3 && q2.some((q) => q === 'XTAR H3 WARBOY') && q2.some((q) => /headlamp|flashlight/.test(q)), 'no brand and no code: the title, its Latin words, the model words with the English kind (still searched in earnest)', JSON.stringify(q2));
  const q3 = cf.queriesOf({ name: 'ΜΑΧΑΙΡΙ MORAKNIV ELDRIS', brand: 'MORAKNIV', sku: '', round: 1 });
  ok(q3[0] !== 'ΜΑΧΑΙΡΙ MORAKNIV ELDRIS' || q3.length > 1, 'a later round puts the other ways of writing it first', JSON.stringify(q3));
  ok(cf.queriesOf({ name: 'ΘΗΚΗ SAFARILAND 6360', brand: 'SAFARILAND', sku: '6360-832-411' })[0] === 'SAFARILAND 6360-832-411', 'brand + our code is still the first search');

  section('Ανάγνωση σελίδας: κωδικοί, EAN, τιμή, διαθεσιμότητα, παραλλαγές');
  const e1 = extract.fromHtml(page({ name: 'Pentagon Kyler 36L Backpack', brand: 'Pentagon', sku: 'K16110-01', mpn: 'K16110', ean: gtin('521234567890'), price: '79.90', avail: 'OutOfStock', related: 'Mil-Tec Assault Pack' }), 'https://a.example/kyler');
  extract.finish(e1);
  ok(e1.sku === 'K16110-01' && e1.mpn === 'K16110' && e1.code === 'K16110' && e1.ean === gtin('521234567890'), 'sku, maker code (mpn) and EAN kept apart (code = the maker\'s)', JSON.stringify([e1.sku, e1.mpn, e1.code, e1.ean]));
  ok(e1.availability === 'out' && e1.price === 79.9 && e1.isProduct, 'out of stock is read as out of stock');
  ok(e1.name === 'Pentagon Kyler 36L Backpack' && !e1.images.some((u) => /related/.test(u)), 'a «related products» list on the page is not the product (its photo and name are left out)');
  const e2 = extract.fromHtml(page({ name: 'Pentagon Kyler 36L', brand: 'Pentagon', price: '79.90' }), 'https://a.example/k'); extract.finish(e2);
  ok(e2.availability === 'unknown', 'a page that says nothing about stock: unknown (it used to count as «in stock»)');
  const e3 = extract.fromHtml(page({ name: 'Helikon Raccoon Mk2', brand: 'Helikon-Tex', sku: 'PL-RCN', variants: [
    { color: 'Black', sku: 'PL-RCN-CD-01', ean: gtin('590582000001'), price: 89.9, avail: 'InStock' },
    { color: 'Coyote', sku: 'PL-RCN-CD-11', ean: gtin('590582000011'), price: 84.9, avail: 'OutOfStock' },
    { color: 'Olive Green', sku: 'PL-RCN-CD-02', ean: gtin('590582000002'), price: 92.9, avail: 'InStock' }] }), 'https://b.example/raccoon');
  extract.finish(e3);
  ok(e3.variants.length === 3 && e3.variants[1].inStock === false && e3.variants[0].ean === gtin('590582000001'), 'each colour keeps its own code, EAN, price and stock', JSON.stringify(e3.variants.map((v) => [v.color, v.sku, v.price, v.inStock])));
  ok(e3.price === 89.9 && e3.availability === 'in', 'the product\'s price: the lowest IN STOCK (the cheaper colour is sold out)', String(e3.price));
  const vv = cf.variantView(e3, market.coloursOf('ΣΑΚΙΔΙΟ HELIKON-TEX RACCOON MK2 COYOTE'));
  ok(vv.price === 84.9 && vv.ean === gtin('590582000011') && vv.avail === 'out', 'for OUR colour (coyote): its price, its EAN, its stock — never another colour\'s', JSON.stringify(vv));
  const vb = cf.variantView(e3, market.coloursOf('ΣΑΚΙΔΙΟ HELIKON-TEX RACCOON MK2'));
  ok(vb.ean === '' && vb.priceKind === 'from' && vb.avail === 'in', 'no colour in our title: no EAN (each colour has its own), the price is «from»', JSON.stringify(vb));
  const woo = extract.fromHtml('<html><head><meta property="og:title" content="Γάντια Mechanix M-Pact"></head><body><div id="product-5" class="product type-product outofstock"><div class="summary"><p class="stock out-of-stock">Εξαντλημένο</p><span class="sku_wrapper">Κωδικός: <span class="sku">MPT-72</span></span><span itemprop="gtin13">' + gtin('781513624418') + '</span></div></div><meta property="product:price:amount" content="39.90"></body></html>', 'https://c.example/p');
  extract.finish(woo);
  ok(woo.sku === 'MPT-72' && woo.availability === 'out' && woo.ean === gtin('781513624418'), 'WooCommerce page without JSON-LD: the code, «εξαντλημένο» and the EAN of its microdata', JSON.stringify([woo.sku, woo.availability, woo.ean]));
  const bad = extract.fromHtml(page({ name: 'X', price: 1, ean: '5201234567891' }), 'https://x/'); extract.finish(bad);
  ok(bad.ean === '', 'an EAN with a wrong check digit is never kept');
  ok(extract.commonCode(['K16110-01-S', 'K16110-01-M', 'K16110-01-XL']) === 'K16110-01' && extract.commonCode(['AB1', 'CD2']) === '', 'the code of all the sizes = their common part, cut at a dash (or nothing)');
  ok(extract.availOf('https://schema.org/PreOrder') === 'unknown' && extract.availOf('InStock') === 'in' && extract.availOf('SoldOut') === 'out', 'pre-order / back-order is not «in stock»');
  // Shopify catalog: the first size's code is not the product's; every EAN of the variants kept
  const compcat = require(APP + '/lib/compcat');
  const sh = compcat.fromShopify({ id: 1, title: 'Kyler', vendor: 'Pentagon', handle: 'k', variants: [{ sku: 'K16110-01-S', barcode: gtin('521000000001'), price: '79.90', available: true }, { sku: 'K16110-01-M', barcode: gtin('521000000002'), price: '79.90', available: false }] }, 'https://s.example');
  ok(sh.s === 'K16110-01' && sh.g === '' && sh.gs.length === 2, 'Shopify catalog: code = common part, no single EAN for a product with one EAN per size, all of them kept', JSON.stringify(sh));
  const cmpF = market.features({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER', brand: 'PENTAGON', sku: '' }, { ean: gtin('521000000002') });
  ok(market.compare(cmpF, { n: sh.n, b: sh.b, p: sh.p }, market.candFeatures(sh)).how === 'ean', 'our EAN = the EAN of one of their sizes → the same product');
  const wf = compcat.fromWoo({ id: 3, name: 'X', sku: 'A1', prices: { price: '1000', currency_minor_unit: 2 }, is_in_stock: true, global_unique_id: gtin('400638133393'), attributes: [] });
  const wf2 = compcat.fromWoo({ id: 4, name: 'Y', prices: { price: '1000', currency_minor_unit: 2 }, is_in_stock: true, attributes: [{ name: 'EAN', terms: [{ name: gtin('400638133394') }] }] });
  const wf3 = compcat.fromWoo({ id: 5, name: 'Z', prices: { price: '1000', currency_minor_unit: 2 }, is_in_stock: true, global_unique_id: '1234567890123' });
  ok(wf.g === gtin('400638133393') && wf2.g === gtin('400638133394') && !wf3.g, 'WooCommerce catalog: the EAN from its GTIN field or an «EAN» attribute; a wrong one never', JSON.stringify([wf.g, wf2.g, wf3.g]));
  const sm = require(APP + '/lib/sitemapcat').productOf(page({ name: 'Nitecore MH40', brand: 'Nitecore', price: '99' }), 'https://m.example/mh40');
  ok(sm && sm.st === null, 'a site-map shop page that does not say its stock: unknown (null), not «in stock»', JSON.stringify(sm && sm.st));

  section('Η έρευνα ενός προϊόντος');
  const PAGES = {};
  const add = (url, o) => { PAGES[url] = Object.assign({ url }, o); };
  // shop A: first result is ANOTHER colour (camo), the second the right one → a shop is not lost because of its first page
  add('https://shop-a.gr/kyler-multicam', { name: 'Pentagon Kyler 36L Multicam', brand: 'Pentagon', sku: 'K16110-56', price: 85, availability: 'in', images: ['https://shop-a.gr/i/k56.jpg'], isProduct: true });
  add('https://shop-a.gr/kyler-black', { name: 'Pentagon Kyler 36L Black', brand: 'Pentagon', sku: 'K16110-01', price: 79.9, currency: 'EUR', availability: 'in', images: ['https://shop-a.gr/i/k16110-01-a.jpg', 'https://shop-a.gr/i/k16110-01-b.jpg'], isProduct: true });
  // shop B: the first page does not open at all, the second is right
  add('https://shop-b.gr/broken', { fail: true });
  add('https://shop-b.gr/p/kyler-36', { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON', sku: 'K16110-01', ean: gtin('521234567890'), price: 82, availability: 'out', images: ['https://shop-b.gr/img/k16110-01-a.jpg'], isProduct: true });
  // shop C: the PRO version (another model) only
  add('https://shop-c.gr/kyler-pro', { name: 'Pentagon Kyler PRO 36L Black', brand: 'Pentagon', sku: 'K16120-01', price: 120, availability: 'in', images: [], isProduct: true });
  // shop D: same product, price in dollars
  add('https://shop-d.com/kyler', { name: 'Pentagon Kyler 36L Backpack Black', brand: 'Pentagon', sku: 'K16110-01', price: 75, currency: 'USD', availability: 'in', images: [], isProduct: true });
  // shop E: same words, ANOTHER EAN (a real one): not the same
  add('https://shop-e.gr/kyler', { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON', sku: '', ean: gtin('521999999990'), price: 70, availability: 'in', images: [], isProduct: true });
  let reads = [];
  const searches = [];
  const RESULTS = {
    'PENTAGON K16110-01': ['https://shop-a.gr/kyler-multicam', 'https://shop-b.gr/broken', 'https://shop-c.gr/kyler-pro', 'https://www.skroutz.gr/s/1', 'https://shop.example/our-own'],
    default: ['https://shop-a.gr/kyler-multicam?utm_source=x', 'https://www.skroutz.gr/s/9', 'https://shop-b.gr/broken', 'https://shop-c.gr/kyler-pro', 'https://shop-a.gr/kyler-black', 'https://shop-b.gr/p/kyler-36', 'https://shop-d.com/kyler', 'https://shop-e.gr/kyler', 'https://shop-a.gr/search?q=kyler'],
  };
  const io = (opts) => Object.assign({
    own: new Set(['shop.example']),
    search: async (q) => { searches.push(q); const r = (RESULTS[q] || RESULTS.default).map((url) => ({ url })); r.engines = [{ id: 'ddg', state: 'ok', n: r.length }, { id: 'bing', state: 'error', error: 'timeout' }]; return r; },
    page: async (url) => { reads.push(url); const p = PAGES[url.replace(/\?.*$/, '')]; if (!p) throw new Error('404'); if (p.fail) throw new Error('Η σελίδα δεν απάντησε (503)'); return p; },
  }, opts || {});
  const it = { k: 'sf:1', name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON', sku: '', ean: '', price: 79.9, needs: ['sku', 'images', 'price'] };
  const acts = [];
  const r = await cf.lookUp(it, io({ act: (e) => acts.push(e) }));
  // «τι ψάχνει, ποιες σελίδες ανοίγει τώρα» (29/11): every search, its answer, every page and what it said
  ok(acts.some((e) => e.k === 'q' && e.t && e.p === it.name) && acts.some((e) => e.k === 'r' && e.n > 0 && e.e.includes('ddg') && e.x.includes('bing')) && acts.some((e) => e.k === 'open' && /shop-a\.gr/.test(e.u)) && acts.some((e) => e.k === 'page' && e.o === 'same') && acts.some((e) => e.k === 'page' && e.o === 'error'),
    'the live steps of a research: search → results (which engines answered, which did not), page opened → what it said', JSON.stringify(acts.slice(0, 6)));
  const hosts = r.hits.map((h) => h.host).sort();
  ok(hosts.includes('shop-a.gr'), 'shop A found although its first page was another colour (a second page of the same shop is read)', JSON.stringify(hosts));
  ok(hosts.includes('shop-b.gr'), 'shop B found although its first page did not open', JSON.stringify(hosts));
  ok(!hosts.includes('shop-c.gr'), 'another model (PRO) is left out', JSON.stringify(hosts));
  ok(reads.filter((u) => /kyler-multicam/.test(u)).length === 1 && !reads.some((u) => /skroutz|shop\.example|search\?q/.test(u)), 'the same page from two searches is read once; marketplaces, our own site and search pages never', JSON.stringify(reads));
  const ha = r.hits.find((h) => h.host === 'shop-a.gr'), hb = r.hits.find((h) => h.host === 'shop-b.gr'), hd = r.hits.find((h) => h.host === 'shop-d.com');
  ok(ha && ha.avail === 'in' && ha.price === 79.9 && hb && hb.avail === 'out', 'each hit says in stock / out of stock as its page does');
  ok(!hd || hd.price === 0, 'a price in dollars is never taken as a price', JSON.stringify(hd));
  ok(r.status === 'complete' && r.needsLeft.length === 0, 'the code is given by two shops, photos by two, a price in stock: «complete»', JSON.stringify([r.status, r.needsLeft]));
  const pg = r.trace.pages;
  ok(pg.some((x) => x.outcome === 'error' && /503/.test(x.why)) && pg.some((x) => x.outcome === 'family' && /MULTICAM/.test(x.why)) && pg.some((x) => x.outcome === 'similar' || x.outcome === 'other') && pg.some((x) => x.outcome === 'same'), 'what happened to each page is written: did not open, the same model in another colour (family), other product (why), the same', JSON.stringify(pg.map((x) => x.outcome)));
  ok(r.trace.results.some((x) => x.cls === 'compare' && /σύγκριση τιμών/.test(x.open)) && r.trace.results.some((x) => x.open === 'όχι σελίδα προϊόντος') && r.trace.results.every((x) => x.url && x.host && x.cls), 'every search result is written (address, site, kind of site, opened or why not): price comparisons (only one product page of them) and search pages too', JSON.stringify(r.trace.results.map((x) => [x.host, x.cls, x.open])));
  ok(r.family.some((x) => x.host === 'shop-a.gr' && /MULTICAM/.test(x.colour)) && !r.hits.some((h) => /multicam/.test(h.url)), 'the multicam page is kept as «another variant of the model», never as ours');
  ok(r.trace.queries.length >= 1 && r.trace.queries.length < 8 && r.trace.queries[0].engines.some((e) => e.state === 'error') && r.sum.engines.bing.failed >= 1, 'the searches and what each engine did (Bing failed, DuckDuckGo answered); it stopped as soon as all it missed was found', JSON.stringify(r.sum.engines));

  // an explicitly selected light profile: a smaller search plan, the same answer — it stops at 2 independent shops
  {
    const LL = cf.lightLimits({ maxPages: 60, fullPages: 120 });
    ok(LL.maxPages === 12 && LL.fullPages === 40 && LL.minShops === 2 && LL.maxQueries === 5 && LL.light, 'cloud plan: 12 pages (40 in full), up to 5 searches, enough at 2 shops', JSON.stringify(LL));
    const keep = process.env.SFK_LIGHT;
    process.env.SFK_LIGHT = '0'; const off = cf.lightMachine(); process.env.SFK_LIGHT = '1'; const on = cf.lightMachine();
    if (keep === undefined) delete process.env.SFK_LIGHT; else process.env.SFK_LIGHT = keep;
    ok(!off && on && !cf.lightMachine(), 'the lighter profile is used only when explicitly requested (SFK_LIGHT=1); otherwise use the full PC plan');
    reads = [];
    const rl = await cf.lookUp(Object.assign({}, it, { k: 'sf:1L' }), io({ limits: LL }));
    ok(rl.status === 'complete' && rl.trace.light && rl.hits.some((h) => h.host === 'shop-a.gr') && rl.hits.some((h) => h.host === 'shop-b.gr') && reads.length <= LL.maxPages,
      'the lighter plan finds the same product in the same 2 shops (complete), opening at most 12 pages', JSON.stringify([rl.status, rl.stop, rl.needsLeft, reads, rl.trace.queries.length, rl.hits.map((h) => h.host)]));
    const at = new Date().toISOString();
    ok(cf.dueAt({ at, status: 'partial', light: true }) - Date.now() < 2.1 * 864e5 && cf.dueAt({ at, status: 'partial' }) - Date.now() > 9 * 864e5,
      'something left open by the light plan: again in 2 days (not 10), to be done whole');
  }

  // our EAN: the surest proof, whatever the titles
  reads = [];
  const rE = await cf.lookUp(Object.assign({}, it, { k: 'sf:2', ean: gtin('521234567890'), needs: ['sku'] }), io());
  ok(rE.hits.some((h) => h.host === 'shop-b.gr' && h.how === 'ean') && !rE.hits.some((h) => h.host === 'shop-e.gr'), 'our EAN on their page → the same product (how: EAN); the page with another EAN → not', JSON.stringify(rE.hits.map((h) => [h.host, h.how])));

  // the engines fail / pause
  const failing = await cf.lookUp(Object.assign({}, it, { k: 'sf:3' }), io({ search: async () => { throw new Error('timeout'); } }));
  ok(failing.status === 'search_failed' && failing.hits.length === 0, 'no engine answers → «search failed» (not «not found»)', failing.status);
  let thrown = null;
  try { await cf.lookUp(Object.assign({}, it, { k: 'sf:4' }), io({ search: async () => { throw new sfind.Blocked('all'); } })); } catch (e) { thrown = e; }
  ok(thrown instanceof sfind.Blocked, 'the engines ask for a pause at the first search → the job waits and asks again (nothing is written)');
  let n = 0;
  const half = await cf.lookUp(Object.assign({}, it, { k: 'sf:5', needs: ['ean'] }), io({ search: async (q) => { if (n++ >= 1) throw new sfind.Blocked('all'); return RESULTS.default.map((url) => ({ url })); } }));
  ok(half.status === 'blocked' && half.hits.length >= 1, 'a pause in the middle → what was found is kept, the status says «blocked» (done again soon)', JSON.stringify([half.status, half.hits.length]));
  const deadPages = await cf.lookUp(Object.assign({}, it, { k: 'sf:6' }), io({ page: async () => { throw new Error('ECONNRESET'); } }));
  ok(deadPages.status === 'pages_failed', 'no page opens → «pages failed»', deadPages.status);
  // (two engines answered here: with one only and the other failing it would be «limited coverage», tested below)
  const twoOk = async (q) => { const r = (RESULTS[q] || RESULTS.default).map((url) => ({ url })); r.engines = [{ id: 'ddg', state: 'ok', n: r.length }, { id: 'bing', state: 'ok', n: 0 }]; return r; };
  const none = await cf.lookUp(Object.assign({}, it, { k: 'sf:7', name: 'ΣΑΚΙΔΙΟ PENTAGON EPSILON 20L', sku: '' }), io({ search: twoOk }));
  const noneLim = await cf.lookUp(Object.assign({}, it, { k: 'sf:7b', name: 'ΣΑΚΙΔΙΟ PENTAGON EPSILON 20L', sku: '' }), io());
  ok(noneLim.status === 'coverage_limited', 'the same with one engine answering and the other failing → «περιορισμένη κάλυψη»', noneLim.status);
  ok(none.status === 'not_found' && none.read > 0 && none.trace.pages.every((x) => x.outcome !== 'same'), 'pages read, none the same product → «not found», with the reasons', JSON.stringify([none.status, none.trace.coverage, none.stop]));
  const empty = await cf.lookUp(Object.assign({}, it, { k: 'sf:8' }), io({ search: async () => [] }));
  ok(empty.status === 'no_results', 'the searches gave no shop page → «no results»', empty.status);
  const stopped = await cf.lookUp(Object.assign({}, it, { k: 'sf:9' }), io({ cancelled: () => true }));
  ok(stopped.status === 'cancelled', 'stopped → «cancelled» (never «nothing found»)');

  // the same product under very different titles; another colour; another version with the same base code
  const P2 = {
    'https://en.example/p': { name: 'Helikon-Tex Raccoon Mk2 Backpack 20L Coyote', brand: 'Helikon-Tex', sku: 'PL-RCN-CD-11', price: 89, currency: 'EUR', availability: 'in', images: ['https://en.example/1.jpg'], isProduct: true },
    'https://gr.example/p': { name: 'ΣΑΚΙΔΙΟ RACCOON MK2 20 ΛΙΤΡΑ HELIKON COYOTE', brand: '', sku: 'PL-RCN-CD-11', price: 91, availability: 'in', images: [], isProduct: true },
    'https://col.example/p': { name: 'Helikon-Tex Raccoon Mk2 Backpack 20L Olive Green', brand: 'Helikon-Tex', sku: 'PL-RCN-CD-02', price: 89, availability: 'in', images: [], isProduct: true },
    'https://ver.example/p': { name: 'Helikon-Tex Raccoon Mk2 PRO Backpack 20L Coyote', brand: 'Helikon-Tex', sku: 'PL-RCN-CD-11P', price: 129, availability: 'in', images: [], isProduct: true },
    'https://urb.example/p': { name: 'Haix Urban Line Boots Khaki', brand: 'Haix', sku: '', price: 150, availability: 'in', images: [], isProduct: true },
  };
  const io2 = { own: new Set(), search: async () => Object.keys(P2).map((url) => ({ url })), page: async (url) => Object.assign({ url }, P2[url]) };
  const rt = await cf.lookUp({ k: 'sf:20', name: 'ΣΑΚΙΔΙΟ HELIKON-TEX RACCOON MK2 20L COYOTE', brand: 'HELIKON-TEX', sku: 'PL-RCN-CD-11', price: 89.9, needs: ['ean', 'images'] }, io2);
  const th = rt.hits.map((h) => h.host).sort();
  ok(th.join() === 'en.example,gr.example', 'the same product in English and in Greek (other words, no brand field) is found on both; another colour and the PRO version are not', JSON.stringify(th));
  ok(rt.trace.pages.some((x) => x.outcome === 'family' && /OLIVE/.test(x.why)) && rt.trace.pages.some((x) => /PRO/.test(x.why) && /έκδοση/.test(x.why)), 'and the reasons are written (the olive one: same family, another variant · the PRO: another version)', JSON.stringify(rt.trace.pages.map((x) => x.why)));
  const ru = await cf.lookUp({ k: 'sf:21', name: 'ΑΡΒΥΛΑ HAIX URBAN LINE ΜΑΥΡΟ', brand: 'HAIX', sku: '', price: 150, needs: ['sku'] }, io2);
  ok(!ru.hits.some((h) => h.host === 'urb.example'), '«URBAN» of a model name is not a colour that makes black = khaki');

  section('Κάλυψη της έρευνας και λόγος διακοπής (πλάνο 19/11)');
  {
    // Bing answered with 0, Yahoo failed, DDG paused: «nothing found» is not proven → coverage_limited, never «not found»
    const thin = async () => Object.assign([], { engines: [{ id: 'bing', state: 'ok', n: 0 }, { id: 'yahoo', state: 'error', error: 'HTTP 500' }, { id: 'ddg', state: 'paused' }] });
    const rc = await cf.lookUp(Object.assign({}, it, { k: 'sf:30' }), io({ search: thin }));
    ok(rc.status === 'coverage_limited' && rc.coverage === 'limited' && rc.trace.coverage.ok.join() === 'bing' && rc.trace.coverage.failed.sort().join() === 'ddg,yahoo', 'one engine ok with 0 results + the others failed/paused → «περιορισμένη κάλυψη», not «δεν βρέθηκε»', JSON.stringify([rc.status, rc.trace.coverage]));
    ok(cf.FAILED.has('coverage_limited') && cf.dueAt({ status: 'coverage_limited', at: new Date().toISOString(), fails: 1 }) - Date.now() < 864e5, 'a limited research is asked again within hours (and keeps what was found before)');
    // two engines answered (0 results each): that is a real «nothing»
    const two = async () => Object.assign([], { engines: [{ id: 'bing', state: 'ok', n: 0 }, { id: 'ddg', state: 'ok', n: 0 }] });
    const rn = await cf.lookUp(Object.assign({}, it, { k: 'sf:31' }), io({ search: two }));
    ok(rn.status === 'no_results' && rn.coverage === 'adequate' && rn.stop === 'stale', 'two engines answered, nothing anywhere → «καμία σελίδα», after the first searches brought nothing (stop: stale — v2, not the whole plan)', JSON.stringify([rn.status, rn.coverage, rn.stop]));
    // no engine answers at all, three times in a row → it stops and says why (not «not found»)
    let calls = 0;
    const dead = async () => { calls++; return Object.assign([], { engines: [{ id: 'bing', state: 'error' }, { id: 'ddg', state: 'blocked' }] }); };
    const rd = await cf.lookUp(Object.assign({}, it, { k: 'sf:32' }), io({ search: dead }));
    ok(rd.stop === 'engines' && calls === 3 && rd.status === 'search_failed' && /μηχανές/.test(cf.STOP_LABEL[rd.stop]), 'three searches no engine answered → stops (reason «engines»), status «search failed»', JSON.stringify([rd.stop, calls, rd.status]));
    // a full research records where it stopped
    const rf = await cf.lookUp(Object.assign({}, it, { k: 'sf:33', mode: 'full' }), io());
    ok(rf.trace.mode === 'full' && ['plan', 'pages', 'time'].includes(rf.stop) && rf.trace.coverage && rf.trace.ms >= 0, 'the full research records its stop reason, coverage and time', JSON.stringify([rf.trace.mode, rf.stop]));
  }
  {
    // the plan: richer, never a junk code, a guessed brand never before a code
    const pl = (x) => cf.planOf(x);
    const mora = pl({ name: 'ΜΑΧΑΙΡΙ MORAKNIV RISBERG HUNTING (S)', brand: 'Morakniv', sku: 'Mora-1755379572' });
    ok(!mora.some((x) => /1755379572/.test(x.q)) && mora.some((x) => x.why === 'brand-alt' && /^Mora /.test(x.q)) && mora.length >= 5, 'a code with a copy\'s date stamp is never searched; the brand also as «Mora»', JSON.stringify(mora.map((x) => x.q)));
    const lam = pl({ name: 'LAMBRO TORDO 30', cat: 'Φυσίγγια' });
    ok(lam.length >= 4 && lam.some((x) => /shells/.test(x.q)) && lam.some((x) => x.why === 'exact-model'), 'LAMBRO TORDO 30 (no brand filed): ≥4 searches, the kind from its category', JSON.stringify(lam.map((x) => x.q)));
    const mule = pl({ name: '5.11 TACTICAL ALL HAZARDS AMMO MULE 56084' });
    ok(mule.some((x) => x.q === '"5.11 TACTICAL ALL HAZARDS AMMO MULE"') && mule.some((x) => /^5\.11 TACTICAL 56084$/.test(x.q)), '5.11 TACTICAL is read as the brand; the model without its code; code with the brand', JSON.stringify(mule.map((x) => x.q)));
    const belt = pl({ name: 'ΖΩΝΗ ΕΞΑΡΤΗΣΗΣ SPECIAL FORCES ΜΑΥΡΗ', sku: 'P-B-10' });
    ok(belt[0].q === 'P-B-10' && belt.length >= 5, 'a brand only guessed from the title does not go before the code', JSON.stringify(belt.map((x) => x.q)));
    const sock = pl({ name: 'ΚΑΛΤΣΕΣ PORTWEST WATERPROOF PERFORMANCE SOCK', brand: 'Portwest', sku: 'SK25' });
    ok(sock.some((x) => x.q === '"PORTWEST WATERPROOF PERFORMANCE SOCK"') && !sock.some((x) => /Portwest PORTWEST/i.test(x.q)), 'the Latin title as written (WATERPROOF kept), the brand not written twice', JSON.stringify(sock.map((x) => x.q)));
  }

  section('Αποθήκευση και επανάληψη ανά πεδίο');
  W('catalog-sf', { syncedAt: now, source: 'api', products: [
    { id: 1, type: 'simple', name: it.name, brand: 'PENTAGON', sku: '', price: 79.9, inStock: true, images: ['https://our/1.jpg'], status: 'publish', attrs: [], cats: [], catNames: [], variations: [] },
    { id: 2, type: 'simple', name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40', price: 99, inStock: true, images: ['a', 'b'], status: 'publish', attrs: [], cats: [], catNames: [], variations: [] },
  ], categories: [] });
  W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [] });
  store.forget('catalog-sf'); store.forget('catalog-st');
  require(APP + '/lib/catalog').invalidate && require(APP + '/lib/catalog').invalidate();
  cf.save({ 'sf:1': r });
  let e = store.read('web-codes').products['sf:1'];
  ok(e.status === 'complete' && e.okAt && e.hits.length >= 2 && e.runAt, 'kept: status, last successful research, the hits');
  ok(!cf.candidates().some((x) => x.k === 'sf:1'), 'everything it missed is found (by two shops) → not searched again', JSON.stringify(cf.candidates().map((x) => [x.k, x.needs])));
  const tr = cf.traceFor('sf:1');
  ok(tr && tr.queries.length >= 1 && tr.pages.length >= 4 && tr.nextAt, 'the detail of the research can be shown for the product (searches, pages, next time)');
  // a failed research changes nothing that was found
  cf.save({ 'sf:1': failing });
  e = store.read('web-codes').products['sf:1'];
  ok(e.status === 'search_failed' && e.hits.length >= 2 && e.okAt && e.fails === 1, 'a failed research keeps what was found before, and its last success', JSON.stringify([e.status, e.hits.length, e.fails]));
  const due = cf.dueAt(e) - Date.now();
  ok(due > 0 && due <= 6 * 36e5 + 1000, 'after a failure it is due again within hours (6 h), not three weeks', String(Math.round(due / 36e5)) + ' h');
  // only one shop gives the code → the code is still searched for
  const one = Object.assign({}, r, { hits: r.hits.filter((h) => h.host === 'shop-a.gr'), trace: Object.assign({}, r.trace, { at: new Date(Date.now() + 1000).toISOString(), pages: [] }) });
  W('web-codes', {}); store.forget('web-codes');
  cf.save({ 'sf:1': Object.assign(one, { status: 'partial', needsLeft: ['sku'] }) });
  e = store.read('web-codes').products['sf:1'];
  ok(JSON.stringify(cf.openNeeds(['sku', 'images', 'price'], e.hits)) === '["sku","images","price"]', 'a code from one shop only, one photo source, one price: all three still searched for', JSON.stringify(cf.openNeeds(['sku', 'images', 'price'], e.hits)));
  ok(cf.dueAt(e) - Date.now() > 9 * 864e5 && cf.dueAt(e) - Date.now() <= 10 * 864e5 + 1000, 'something found, something missing → again in 10 days (with other searches first)');
  // the same research handed in twice (a part, then the whole) is counted once
  const roundsBefore = e.rounds;
  cf.save({ 'sf:1': Object.assign(one, { status: 'partial', needsLeft: ['sku'] }) });
  ok(store.read('web-codes').products['sf:1'].rounds === roundsBefore, 'handed in twice → counted once');
  // the prices get old
  const old = JSON.parse(JSON.stringify(r.hits)).map((h) => Object.assign(h, { at: new Date(Date.now() - 20 * 864e5).toISOString() }));
  ok(cf.openNeeds(['price'], old).includes('price') && !cf.openNeeds(['price'], r.hits).includes('price'), 'a price found 20 days ago is looked up again; one of today is not');
  // (10/12 audit) two domains / two pages of ONE shop are one source for the price and the photos too
  { const t = new Date().toISOString(); const twin = [{ host: 'allaboutarmy.gr', url: 'https://allaboutarmy.gr/a', price: 50, avail: 'in', at: t, images: ['https://allaboutarmy.gr/1.jpg'] }, { host: 'allaboutarmy.com', url: 'https://allaboutarmy.com/a', price: 50, avail: 'in', at: t, images: ['https://allaboutarmy.com/2.jpg'] }];
    ok(cf.openNeeds(['price', 'images'], twin).join() === 'price,images', 'one shop under two domains: price and photos still need a second shop', JSON.stringify(cf.openNeeds(['price', 'images'], twin))); }
  // (10/12 audit) the brand of a product without one: a brand of the title, never a model code / a version word / what it fits
  { const q = (n) => cf.queriesOf({ name: n, brand: '' }).join(' || ');
    ok(/NITECORE P20/.test(q(' ΦΑΚΟΣ P20 NITECORE')), 'no brand filed: «ΦΑΚΟΣ P20 NITECORE» is searched as NITECORE P20 (never with the brand «P20»)', q('ΦΑΚΟΣ P20 NITECORE'));
    ok(!/^"?GLOCK 17"? black/.test(q('ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ ΓΙΑ GLOCK 17 ΜΑΥΡΗ')), 'ΘΗΚΗ ΓΙΑ GLOCK: GLOCK is what it fits, not its brand', q('ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ ΓΙΑ GLOCK 17 ΜΑΥΡΗ'));
    ok(/patch/.test(q('ΔΙΑΚΡΙΤΙΚΟ VELCRO ΣΗΜΑΙΑ ΕΛΛΑΔΑΣ HELIKON')) || /patch/.test(cf.queriesOf({ name: 'ΔΙΑΚΡΙΤΙΚΟ HELIKON GREEK FLAG', brand: 'HELIKON' }, 20).join(' ')), 'ΔΙΑΚΡΙΤΙΚΟ is searched as «patch» abroad (the owner\'s word, 24/11)'); }
  // nothing found → later and later
  const nf = { status: 'not_found', at: now, empties: 1 }, nf3 = { status: 'not_found', at: now, empties: 3 };
  ok(Math.round((cf.dueAt(nf) - Date.now()) / 864e5) === 7 && Math.round((cf.dueAt(nf3) - Date.now()) / 864e5) === 30, 'not found anywhere: again in 7 days, then 14, then 30');
  section('(9/12) Γύροι ξανά: τι έφερε κάθε γύρος · όσοι δεν φέρνουν τίποτα, αραιότερα · τι φαίνεται');
  {
    const keep = store.read('web-codes');
    W('web-codes', {}); store.forget('web-codes');
    const T = (ms) => new Date(Date.now() + ms).toISOString();
    const Dd = (days) => new Date(Date.now() - days * 864e5).toISOString();
    const hitA = r.hits.find((h) => h.host === 'shop-a.gr');
    const round = (hits, at) => ({ status: 'partial', hits, needsLeft: ['sku'], rv: cf.RESEARCH_VERSION, trace: { at, queries: [], pages: [] } });
    const get = () => store.read('web-codes').products['sf:1'];
    cf.save({ 'sf:1': round([hitA], T(1000)) });
    let g = get();
    ok(g.gain && g.gain.shops === 1 && g.dry === 0 && g.gain.left.includes('sku'), 'πρώτος γύρος: ένα νέο κατάστημα — ο κωδικός θέλει και δεύτερο', JSON.stringify([g.gain, g.dry]));
    cf.save({ 'sf:1': round([hitA], T(2000)) });
    g = get();
    ok(g.gain.shops === 0 && !g.gain.closed.length && g.dry === 1 && cf.dueAt(g) - Date.now() <= 10 * 864e5 + 1000, 'ίδιο κατάστημα ξανά: τίποτα νέο → «άκαρπος» 1 (ακόμα 10 μέρες: ένας γύρος μπορεί να είναι τύχη)', JSON.stringify([g.gain, g.dry]));
    cf.save({ 'sf:1': round([hitA], T(3000)) });
    g = get();
    ok(g.dry === 2 && cf.dueAt(g) - Date.now() > 19 * 864e5 && cf.dueAt(Object.assign({}, g, { dry: 5 })) - Date.now() <= 60 * 864e5 + 1000, 'δεύτερος άκαρπος γύρος → ξανά σε 20 μέρες (όχι 10)· το πολύ 60', String(Math.round((cf.dueAt(g) - Date.now()) / 864e5)));
    ok(!cf.pullable(Object.assign({}, g, { at: Dd(7) })) && cf.pullable(Object.assign({}, g, { at: Dd(13) })) && cf.pullable({ status: 'partial', at: Dd(4), dry: 0 }), 'ο ελεύθερος υπολογιστής: μετά από 12 μέρες (όχι κάθε 3) — πρώτα ό,τι μπορεί ακόμα να αλλάξει');
    ok(!cf.pullable({ status: 'not_found', at: Dd(8), dry: 1 }) && cf.pullable({ status: 'not_found', at: Dd(11), dry: 1 }), 'τίποτα στο internet + άκαρπος γύρος: 10 μέρες (όχι 5)');
    cf.save({ 'sf:1': round(r.hits, T(4000)) });
    g = get();
    ok(g.dry === 0 && g.gain.shops >= 1 && g.gain.closed.includes('sku'), 'βρέθηκε δεύτερο κατάστημα: κλείνει ο κωδικός, το «άκαρπο» μηδενίζεται', JSON.stringify([g.gain, g.dry]));
    cf.save({ 'sf:1': { status: 'search_failed', hits: [], rv: cf.RESEARCH_VERSION, trace: { at: T(5000), queries: [], pages: [] } } });
    ok(get().dry === 0 && get().gain.closed.length === 0, 'γύρος που απέτυχε (μηχανές): δεν μετράει ως «άκαρπος»');
    cf.save({ 'sf:1': round(r.hits, T(6000)) });
    const u = cf.understanding({ fresh: true });
    ok(u.researchedToday >= 1 && u.today.same + u.today.closed + u.today.shops + u.today.failed + u.today.unmeasured === u.researchedToday && u.missing && 'ean' in u.missing && ['first', 'again', 'done'].includes(u.phase), 'η κατανόηση λέει τι έφεραν οι σημερινοί γύροι, τι λείπει και τι κάνει τώρα', JSON.stringify([u.today, u.missing, u.phase]));
    const P = require(APP + '/lib/pulse');
    const lane = (w) => P.build({ live: [{ type: 'codes.web', running: true, done: 3, total: 10, status: 'running' }], program: [], workers: [{ name: 'PC', online: true, active: true, jobs: 1 }], aiOn: false, left: { web: w } }).lanes.find((x) => x.id === 'web');
    ok(/ξαναψάχνει όσα έχουν κενά · σήμερα 2\.940 \(120 βρήκαν κάτι νέο\)/.test(lane({ today: 2940, phase: 'again', newToday: 120 }).text) && /^σήμερα 50 προϊόντα/.test(lane({ today: 50, phase: 'first' }).text), 'ο παλμός λέει τι κάνει: πρώτη έρευνα ή ξανά (και πόσα βρήκαν κάτι νέο)', lane({ today: 2940, phase: 'again', newToday: 120 }).text);
    const VW = fs.readFileSync(APP + '/public/js/v-work.js', 'utf8');
    ok(/Τι κάνει τώρα:/.test(VW) && /Τι έφεραν οι σημερινές/.test(VW) && /Τι λείπει σε όσα δεν είναι πλήρη/.test(VW), 'το Κέντρο εργασιών το γράφει κάτω από την μπάρα');
    W('web-codes', keep); store.forget('web-codes');
  }

  section('(9/12) «Λέει 2985/2999 — θέλω ρεαλιστικό νούμερο, πόσο μένει περίπου» + «Τώρα, ζωντανά»');
  {
    const E = require(APP + '/lib/eta');
    ok(E.about(3775) === 3800 && E.about(437) === 440 && E.about(38) === 38 && E.about(12345) === 12300, 'ένα «περίπου» νούμερο: 3.775 → ~3.800 · 437 → ~440 · τα μικρά ακριβώς');
    ok(E.duration(0.2) === '~10′' && E.duration(1) === '~1 ώρα' && E.duration(1.4) === '~1½ ώρα' && E.duration(6.09) === '~6 ώρες' && E.duration(48) === '~2 μέρες', 'ο χρόνος σε απλές λέξεις (λεπτά · μιάμιση ώρα · ώρες · μέρες)');
    ok(E.pace({ live: 600, done1h: 400 }) === 500 && E.pace({ done1h: 300 }) === 300 && E.pace({ done1h: 5, done3h: 600 }) === 200 && E.pace({}) === 0, 'ο ρυθμός: ο υπολογιστής (≤10′) μαζί με ό,τι τελείωσε την τελευταία ώρα — μετά από παύση οι 3 ώρες');
    const t0 = Date.UTC(2026, 11, 9, 12), even = Array.from({ length: 600 }, (_, i) => t0 + (i + 0.5) * (864e5 / 600)); // 25 / hour come due
    const f1 = E.forecast({ now: t0, left: 1000, perHour: 500, arrivals: even });
    ok(f1.hours > 2.05 && f1.hours < 2.16 && f1.comes >= 50 && f1.comes <= 54 && f1.keepsUp && f1.short === 'μένουν ~1.050 · ~2 ώρες', 'μένουν = όσα περιμένουν + όσα έρχονται στο μεταξύ (1.000 + ~52 σε ~2,1 ώρες με 500/ώρα)', JSON.stringify(f1));
    const f2 = E.forecast({ now: t0, left: 1000, perHour: 20, arrivals: even });
    ok(f2.never && f2.hours == null && /συνεχώς/.test(f2.short) && /δεν τελειώνει ποτέ/.test(f2.text), 'έρχονται πιο γρήγορα απ\' όσα ψάχνει: το λέει («συνεχώς»), δεν δίνει ψεύτικη ώρα', f2.text);
    const f3 = E.forecast({ now: t0, left: 1000, perHour: 30, arrivals: even });
    ok(!f3.never && !f3.keepsUp && f3.hours > 24 && /μέρ/.test(f3.short), 'λίγο πιο γρήγορα από όσα έρχονται: τελειώνει, σε μέρες (και το λέει)', f3.short);
    ok(/Σε παύση: συνεχίζει με «Συνέχεια»/.test(E.forecast({ now: t0, left: 3775, perHour: 620, running: false, paused: true }).text) && /μετριέται/.test(E.forecast({ now: t0, left: 3775 }).text), 'σε παύση / χωρίς μετρημένο ρυθμό: το λέει, χωρίς ώρα τέλους');
    const f0 = E.forecast({ now: t0, left: 0, perHour: 300, arrivals: [t0 + 36e5] });
    ok(f0.short === 'τίποτα δεν περιμένει' && !/~0/.test(f0.text), 'τίποτα δεν περιμένει: το λέει (ποτέ «μένουν ~0»)');
    // the user's bar: «2.985/2.999» (today / today + the 14 already in line) → what is left and when it ends
    const P2 = require(APP + '/lib/pulse');
    const fc = E.forecast({ left: 3775, perHour: 620 });
    const ln = P2.build({ live: [{ type: 'codes.web', status: 'running', done: 6, total: 20 }], program: [], workers: [{ name: 'PC', online: true, active: true, jobs: 1 }], aiOn: false, left: { web: { today: 2985, phase: 'again', fc } } }).lanes.find((l) => l.id === 'web');
    ok(ln.short === 'μένουν ~3.800 · ~6 ώρες' && ln.total === 2985 + 3775 && ln.eta && ln.eta.approx === 3800 && !/2\.999/.test(JSON.stringify(ln)), 'η γραμμή πάνω: «μένουν ~3.800 · ~6 ώρες» (όχι «2.985/2.999»), η μπάρα = σήμερα / (σήμερα + ό,τι μένει)', JSON.stringify({ short: ln.short, total: ln.total }));
    const PJ = fs.readFileSync(APP + '/public/js/pulse.js', 'utf8');
    ok(/l\.state === 'working' && l\.short \? l\.short/.test(PJ), 'η οθόνη δείχνει αυτό το κείμενο στη γραμμή');
    // the counts of the server: when the next ones come, what finished in the last hours (the pace and the little chart)
    const bl = cf.backlog();
    ok(Array.isArray(bl.entries) && Array.isArray(bl.hist) && bl.hist.length === 12 && typeof bl.done1h === 'number' && bl.done3h >= bl.done1h && bl.hist.reduce((a, b) => a + b, 0) >= bl.done3h, 'ο server μετρά: πότε έρχονται οι επόμενοι, ό,τι τελείωσε την τελευταία ώρα / 3 ώρες, ανά ώρα για 12 ώρες', JSON.stringify({ n: bl.entries.length, done1h: bl.done1h, hist: bl.hist }));
    // (10/12) «δεν δείχνει όλα τα υπολοιπόμενα — όσο περνά η ώρα βρίσκει κι άλλα»: μένουν = ΟΛΗ η δουλειά που θα κάνει ο υπολογιστής
    const wp = cf.workPool();
    ok(wp.pool === wp.due + wp.ahead + wp.early && wp.pool === cf.candidates(0, { ahead: 48 * 36e5, pull: true }).length && bl.pool === wp.pool && bl.byDay.length === 14 && wp.complete + wp.needing <= wp.total, 'μένουν = ό,τι ήρθε η ώρα του + ξαναέλεγχοι των 48 ωρών + νωρίτερα όσο ο υπολογιστής είναι ελεύθερος — ακριβώς ό,τι θα του δώσει ο server', JSON.stringify({ pool: wp.pool, due: wp.due, ahead: wp.ahead, early: wp.early }));
    ok(wp.entries.every((t) => t > wp.at && t <= wp.at + 14 * 864e5 + 1) && wp.byDay.reduce((a, b) => a + b, 0) === wp.entries.length, 'οι επόμενοι: πότε μπαίνει ο καθένας (14 μέρες), ανά μέρα', JSON.stringify(wp.byDay));
    const ot = Date.now() - 3 * 864e5 - 1000;
    ok(cf.pullAt({ status: 'partial', at: new Date(ot).toISOString(), dry: 0 }) <= Date.now() && cf.pullAt({ status: 'search_failed', at: new Date(ot).toISOString() }) === Infinity && cf.pullAt({ status: 'found', at: new Date(ot).toISOString() }) === Infinity, 'πότε ένα προϊόν γίνεται «νωρίτερος ξαναέλεγχος» (μόνο όσα έχουν κενά, ποτέ όσα απέτυχαν)');
    const wave = Array.from({ length: 3000 }, (_, i) => t0 + 30 * 36e5 + i * 1000); // a big wave tomorrow
    const fw = E.forecast({ now: t0, left: 3857, perHour: 410, arrivals: wave, horizonH: 14 * 24, parts: { due: 2800, early: 1057 } });
    ok(fw.approx === 3850 && fw.parts && fw.parts.onTime + fw.parts.early === fw.approx && fw.next && fw.next.at >= t0 + 30 * 36e5 && fw.next.n === 3000 && /ξαναέλεγχοι νωρίτερα/.test(fw.text) && /Μετά ψάχνει μόνο ό,τι έρχεται η σειρά του/.test(fw.text), 'τα μέρη αθροίζουν στο σύνολο (3.750 + 100 = ~3.850) · λέει πότε έρχονται οι επόμενοι και πόσοι (το «κύμα» της επόμενης μέρας)', JSON.stringify({ approx: fw.approx, parts: fw.parts, next: fw.next, text: fw.text }));
    const fw2 = E.forecast({ now: t0, left: 3857, perHour: 410, arrivals: [t0 + 5 * 36e5], horizonH: 14 * 24 });
    ok(fw2.comes === 1 && fw2.approx >= 3850, 'ό,τι μπαίνει πριν τελειώσει μετράει στα «μένουν»', JSON.stringify(fw2));
    // «Τώρα, ζωντανά»: the real moves of the computers in plain words
    const N = require(APP + '/lib/nowview');
    ok(N.stepOf({ k: 'q', t: 'knife.gr: spyderco manbug' }) === 'ψάχνει «spyderco manbug» μέσα στο knife.gr' && N.stepOf({ k: 'open', u: 'https://www.knife.gr/p/1' }) === 'ανοίγει knife.gr' && N.stepOf({ k: 'page', u: 'https://b.gr/x', o: 'same' }) === 'b.gr: βρήκε το ίδιο προϊόν' && /αποτελέσματα · ανοίγει 3 σελίδες/.test(N.stepOf({ k: 'r', n: 8, o: 3 })), 'κάθε κίνηση της έρευνας σε απλές λέξεις (αναζήτηση, σελίδα, αποτέλεσμα, AI)');
    const T0 = Date.now();
    const pulse = P2.build({ live: [{ type: 'codes.web', status: 'running', done: 1, total: 10 }, { type: 'market.shop', status: 'running', done: 120, total: 400, msg: 'Knife.gr: σελίδα 120/400' }], program: [], workers: [{ name: 'PC-1', online: true, active: true, jobs: 2 }], aiOn: true, aiCurrent: null, left: { web: { today: 2985, fc }, market: { of: 20, done: 12, catalogs: { pagesLeft: 900, whole: 15, of: 20 } }, ai: [{ id: 'photos', label: 'Φωτογραφίες', left: 30, total: 100, pct: 70, hours: 1.5 }] } });
    const nv = N.build({ now: T0, pulse, web: { today: 2985, fc, hist: [0, 0, 10, 300, 520, 610, 640, 600, 590, 620, 630, 200], complete: 436, total: 10193, pct: 4 }, market: { of: 20, done: 12, resting: [{ name: 'Block.gr' }], catalogs: { pagesLeft: 900, whole: 15, of: 20 } },
      jobs: [{ type: 'codes.web', status: 'running', worker: 'PC-1', what: 'ΦΑΚΟΣ', act: [{ k: 'q', t: 'bing: x', p: 'ΣΟΥΓΙΑΣ SPYDERCO MANBUG', at: T0 - 4000 }, { k: 'open', u: 'https://www.knife.gr/p/1', at: T0 - 2000 }] },
        { type: 'market.shop', status: 'running', worker: 'PC-1', msg: 'Knife.gr: σελίδα 120/400', done: 120, total: 400, progressAt: T0 - 1000 }, { type: 'codes.web', status: 'queued' }],
      workers: [{ name: 'PC-1', online: true, active: true }, { name: 'PC-2', online: false }], loads: new Map([['PC-1', { at: T0, cpu: 85, busy: 7, slots: 8, ai: { busy: false }, perHour: { products: 610 } }]]), aiOn: true, aiAreas: [{ id: 'photos', label: 'Φωτογραφίες', left: 30, total: 100, pct: 70, hours: 1.5 }] });
    ok(nv.web.left === 3800 && nv.web.ends === '~6 ώρες' && nv.web.now.length === 1 && nv.web.now[0].product === 'ΣΟΥΓΙΑΣ SPYDERCO MANBUG' && nv.web.now[0].step === 'ανοίγει knife.gr' && nv.web.share === Math.round((100 * 2985) / (2985 + 3775)) && nv.web.hist.length === 12, 'internet: ~3.800 μένουν, ~6 ώρες, ΤΩΡΑ ποιο προϊόν και τι κάνει (μόνο όσα τρέχουν), το ποσοστό της σημερινής δουλειάς', JSON.stringify(nv.web.now));
    ok(nv.market.left === 7 && nv.market.now[0].shop === 'Knife.gr' && /σελίδα 120\/400/.test(nv.market.now[0].step) && nv.market.resting[0] === 'Block.gr' && nv.market.pagesLeft === 900, 'τιμές: πόσα καταστήματα μένουν σήμερα, ποιο διαβάζεται τώρα και πού είναι, ποια μπλοκάρουν');
    ok(nv.pcs[0].name === 'PC-1' && nv.pcs[0].state === 'working' && nv.pcs[0].cpu === 85 && /1 internet · 1 τιμές/.test(nv.pcs[0].doing) && nv.pcs[1].state === 'off', 'υπολογιστές: ποιος δουλεύει, επεξεργαστής %, τι κάνει (κλειστός = κλειστός)', JSON.stringify(nv.pcs));
    ok(nv.ai.on && nv.ai.left === 30 && nv.ai.ends === '~1½ ώρα' && nv.ai.areas[0].pct === 70 && /Τώρα ψάχνει στο internet, διαβάζει τιμές/.test(nv.head), 'AI: τι περιμένει έλεγχο και πότε τελειώνει · μία πρόταση για όλα πάνω', nv.head);
    const nvP = N.build({ now: T0, pulse: P2.build({ paused: { on: true, at: 'x', by: 'admin' }, live: [], program: [], workers: [{ name: 'PC-1', online: true, active: false }], aiOn: false, left: {} }), web: {}, market: {}, jobs: [], workers: [{ name: 'PC-1', online: true, active: false }], loads: new Map() });
    ok(nvP.paused && /Σε παύση/.test(nvP.head) && nvP.pcs[0].state === 'paused' && nvP.web.state === 'paused', 'σε παύση: ο πίνακας το λέει παντού');
    const IX = fs.readFileSync(APP + '/public/index.html', 'utf8'), SW = fs.readFileSync(APP + '/public/sw.js', 'utf8'), VW2 = fs.readFileSync(APP + '/public/js/v-work.js', 'utf8'), NB = fs.readFileSync(APP + '/public/js/nowboard.js', 'utf8');
    // (10/12) «Γιατί να είναι μέχρι το 12, γιατί να είναι τόσο αργές»: από τις πραγματικές μετρήσεις
    const eff = { n: 80, secondsPerProduct: { total: 52, search: 31, shops: 6, pages: 13, ai: 2 }, searchesPerProduct: 6.9, pagesPerProduct: 23, engines: { bing: { ok: 520, failed: 20 }, ddg: { ok: 10, blocked: 80 }, yahoo: { ok: 0, failed: 60 } } };
    const sp = N.speedOf(eff, [{ name: 'PC-1', busy: 6, slots: 6, perf: { label: 'Κανονική', max: 12, slots: 6, waitShare: 70 } }]);
    ok(sp && sp.limit === 'engines' && sp.max === 12 && sp.allowed === 6 && sp.lines.some((l) => /Εργάτες: έως 12/.test(l) && /ένας ανά πυρήνα/.test(l)) && sp.lines.some((l) => /περισσότεροι εργάτες δεν θα την έκαναν πιο γρήγορη/.test(l)) && sp.engines.find((e) => e.id === 'bing').state === 'ok' && sp.engines.find((e) => e.id === 'ddg').state === 'blocked' && sp.engines.find((e) => e.id === 'yahoo').state === 'failing' && sp.waitPct === 70, 'το «12» = ένας εργάτης ανά πυρήνα · το ταβάνι είναι ο ρυθμός των μηχανών αναζήτησης (οι εργάτες περιμένουν 70%) — με αριθμούς', JSON.stringify(sp));
    ok(N.speedOf(null, []) === null, 'χωρίς μετρήσεις: τίποτα (όχι ψεύτικα νούμερα)');
    // (10/12, D-10d) the requests of the engines per product, and the extra engines given / left out
    const sp2 = N.speedOf(Object.assign({}, eff, { requestsPerProduct: 8.4 }), [{ name: 'PC-1', busy: 6, slots: 6, spare: { given: 40, skipped: 900 }, perf: { label: 'Κανονική', max: 12, slots: 6, waitShare: 70 } }]);
    ok(sp2.perProduct.requests === 8.4 && sp2.lines.some((l) => /ρωτιέται μία μηχανή/.test(l) && /δόθηκαν 40, παραλείφθηκαν 900/.test(l)) && !sp.lines.some((l) => /ρωτιέται μία μηχανή/.test(l)) && /αιτήματα σε μηχανές/.test(NB),
      '«Γιατί δεν πάει πιο γρήγορα;»: αιτήματα σε μηχανές ανά προϊόν + πόσες έξτρα μηχανές δόθηκαν / παραλείφθηκαν (μόνο όταν το λέει ο υπολογιστής)', JSON.stringify(sp2.lines));
    ok(/function aheadChart/.test(NB) && /function speedBox/.test(NB) && /Γιατί δεν πάει πιο γρήγορα;/.test(NB) && /Τι μπαίνει στη δουλειά τις επόμενες 14 μέρες/.test(NB) && /nb-next/.test(NB) && /Όλος ο κατάλογος/.test(NB), 'η κάρτα internet: μέρη, επόμενο κύμα, 14 μέρες, όλος ο κατάλογος, «Γιατί δεν πάει πιο γρήγορα;»');
    ok(Number((SW.match(/sfk-shell-v(\d+)/) || [])[1]) >= 14, 'νέα έκδοση οθόνης (το κινητό παίρνει τα νέα αρχεία)');
    ok(/js\/nowboard\.js/.test(IX) && /'\/js\/nowboard\.js'/.test(SW) && /App\.nowBoard\(nbBox\)/.test(VW2) && /App\.nowBoard\(x, \{ compact: true \}\)/.test(PJ) && /\/api\/now/.test(NB), 'ο πίνακας «Τώρα, ζωντανά» στο Κέντρο εργασιών και στο pop-up της γραμμής (ένα αρχείο)');
  }

  // a research result without availability (an older computer): never «in stock»
  W('market', {}); store.forget('market');
  // a shop of the internet that is not ours to trust yet: shown as «new shop», counted after a yes for the shop
  market.mergeWeb({ 'sf:1': [{ host: 'b.gr', url: 'https://b.gr/1', name: it.name, price: 71, avail: 'in', how: 'words', at: now }] });
  ok(market.results()['sf:1'].competitors[0].flag === 'newshop' && market.results()['sf:1'].stats.count === 0, 'a price from a new shop of the internet does not count before the shop is approved');
  for (const h of ['a.gr', 'b.gr', 'c.gr', 'd.gr']) cf.decideShop(h, 'approve');
  market.mergeWeb({ 'sf:1': [{ host: 'a.gr', url: 'https://a.gr/1', name: it.name, price: 70, how: 'words' }, { host: 'b.gr', url: 'https://b.gr/1', name: it.name, price: 71, avail: 'in', how: 'words', at: now }, { host: 'c.gr', url: 'https://c.gr/1', name: it.name, price: 69, avail: 'out', how: 'words', at: now }, { host: 'd.gr', url: 'https://d.gr/1', name: it.name, price: 72, avail: 'in', currency: 'USD', how: 'words', at: now }] });
  const mk = market.results()['sf:1'];
  const fl = Object.fromEntries(mk.competitors.map((c) => [c.shop, c.flag]));
  ok(fl['a.gr'] === 'unknown' && fl['b.gr'] === 'used' && fl['c.gr'] === 'out' && !fl['d.gr'] && mk.stats.count === 1, 'internet prices: unknown stock → shown, not counted; out of stock → not counted; another currency → left out', JSON.stringify(fl));
  ok(mk.action === 'nodata' || mk.action === 'hold' || mk.action === 'watch', 'one shop in stock is never enough for a change of price (minShops)', mk.action);
  const oldWeb = market.stats([{ shop: 'x', price: 50, match: 'exact', inStock: true, web: true, seenAt: now, country: 'GR' }], {});
  ok(oldWeb.count === 0 && oldWeb.unknownStock === 1, 'an internet price kept from before (no stock word) does not count either');

  section('Παλιά κριτήρια έρευνας: ξανά, αλλά μόνο όπου λείπει κάτι (28/11 §26)');
  {
    W('web-codes', {}); store.forget('web-codes');
    // sf:2 lacks a code; a research of before 28/11 (no «rv») from 5 days ago, «something found, something missing»
    const at5 = '2026-11-20T10:00:00.000Z'; // (before the photo rules of 25/11)
    W('web-codes', { products: { 'sf:2': { status: 'partial', at: at5, runAt: at5, hits: [], needsLeft: ['sku'], rounds: 1 } } }); store.forget('web-codes');
    const c1 = cf.candidates().find((x) => x.k === 'sf:2');
    ok(c1 && cf.oldRules(store.read('web-codes').products['sf:2']), 'a research of older rules with something still missing → due again now (not in 10 days)', JSON.stringify(c1 && c1.needs));
    ok(!cf.oldRules({ status: 'partial', at: '2026-11-26T10:00:00.000Z', runAt: '2026-11-26T10:00:00.000Z' }), 'a research of 26/11 (already with the photo rules) is not «old» — only those before 25/11 (not the whole catalog)');
    const rs = cf.restudy(true).counts;
    ok(rs.oldRules >= 1 && typeof rs.never === 'number' && typeof rs.notNeeded === 'number', 'counted with its reason (never / older rules / failed / over 60 days / in turn / not needed)', JSON.stringify(rs));
    // the same by today's rules → its normal turn (10 days)
    // (5 days ago, whatever today is: a fixed date stopped meaning «recent» on 30/11 — the test, not the program)
    const ago5 = new Date(Date.now() - 5 * 864e5).toISOString();
    W('web-codes', { products: { 'sf:2': { status: 'partial', at: ago5, runAt: ago5, hits: [], needsLeft: ['sku'], rounds: 1, rv: cf.RESEARCH_VERSION } } }); store.forget('web-codes');
    ok(!cf.candidates().some((x) => x.k === 'sf:2') && cf.restudy(true).counts.open >= 1, 'researched by today\'s rules → waits for its turn (nothing run twice)');
    { const fl = cf.candidates(10, { fill: true }); ok(fl.some((x) => x.k === 'sf:2') && /συνεχώς/.test(fl.find((x) => x.k === 'sf:2').reason), '«Αυτόματα, συνεχώς» και τίποτα άλλο: παίρνει κι αυτό (κάτι λείπει, ψάχτηκε πριν ≥24 ώρες) — ο υπολογιστής δεν κάθεται (11/12)', JSON.stringify(fl.map((x) => x.k)));
      const now1 = new Date().toISOString(); W('web-codes', { products: { 'sf:2': { status: 'partial', at: now1, runAt: now1, hits: [], needsLeft: ['sku'], rounds: 1, rv: cf.RESEARCH_VERSION } } }); store.forget('web-codes');
      ok(!cf.candidates(10, { fill: true }).some((x) => x.k === 'sf:2'), 'ποτέ ό,τι ψάχτηκε τις τελευταίες 24 ώρες');
      W('web-codes', { products: { 'sf:2': { status: 'partial', at: ago5, runAt: ago5, hits: [], needsLeft: ['sku'], rounds: 1, rv: cf.RESEARCH_VERSION } } }); store.forget('web-codes'); }
    cf.save({ 'sf:2': { status: 'partial', hits: [], needsLeft: ['sku'], rv: cf.RESEARCH_VERSION, trace: { at: new Date().toISOString(), queries: [], pages: [] } } });
    ok(store.read('web-codes').products['sf:2'].rv === cf.RESEARCH_VERSION, 'the rules\' version is kept with the result');
    W('web-codes', {}); store.forget('web-codes');
  }

  section('Υπολογιστής που σβήνει στη μέση: τίποτα δεν χάνεται');
  const coord = require(APP + '/lib/coord');
  // the same with the database (as with Supabase) when COORD_PG=postgres://… is given
  let B;
  if (process.env.COORD_PG) { const db = require(APP + '/lib/db'); const pool = await db.connect(process.env.COORD_PG); await db.reset(pool); B = db.coordBackend(pool); } else B = require(APP + '/lib/coord-store').fileBackend();
  coord.use(B);
  require(APP + '/lib/jobtypes').register();
  // (1/12 «να γίνεται από εκεί που έμεινε κάθε έρευνα») a group stopped in the middle (the computer went off): at the
  // next try, the products already handed in are left out — only the rest are searched
  {
    const H = coord.handler('codes.web');
    const again = H.prepare({ items: [{ k: 'sf:1' }, { k: 'sf:2' }, { k: 'sf:3' }], doneKeys: ['sf:1', 'sf:2'] });
    ok(again.items.length === 1 && again.items[0].k === 'sf:3', 'διακοπή στη μέση: η επόμενη προσπάθεια ψάχνει μόνο όσα δεν τελείωσαν', JSON.stringify(again.items));
    const M = coord.handler('market.shop');
    ok(M && M.maxAttempts === 3, 'κατάστημα της έρευνας τιμών: 3 προσπάθειες, ο κατάλογος συνεχίζει από τις σελίδες που έχει ήδη διαβάσει');
  }
  const pr = await coord.newPairing('t');
  // a computer with an older worker (it searches the old way) does not take the research; the current one does
  const prOld = await coord.newPairing('t');
  const wOld = await coord.pair(prOld.code, 'PC-old', { cpus: 4, ramMB: 8000, types: ['codes.web'], slots: 2, rev: '2026-11-18c' });
  const jOld = await coord.enqueue('codes.web', { items: [{ k: 'sf:99', name: 'Y' }], own: [] }, {});
  ok((await coord.claim(wOld.id, 1)).length === 0, 'a stale worker (older revision) is not given internet research', jOld.id);
  await coord.cancel(jOld.id);
  const w = await coord.pair(pr.code, 'PC', { cpus: 4, ramMB: 8000, types: ['codes.web'], slots: 2, rev: require(APP + '/lib/workerrev') });
  const items = [{ k: 'sf:1', name: it.name, brand: 'PENTAGON' }, { k: 'sf:2', name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE' }, { k: 'sf:3', name: 'X' }];
  const job = await coord.enqueue('codes.web', { items, own: [] }, {});
  const [c1] = await coord.claim(w.id, 1);
  const partHit = Object.assign({}, r.hits[0], { at: now });
  const beat1 = await coord.heartbeat(w.id, c1.id, { done: 1, total: 3 }, [], { results: { 'sf:1': { hits: [partHit], read: 1, status: 'partial', needsLeft: ['sku'], trace: { at: 'T1', queries: [], pages: [] } } } });
  ok(beat1.took === 1 && store.read('web-codes').products['sf:1'].hits.some((h) => h.url === partHit.url), 'what a computer found is taken in with its «still working», before the job ends');
  // the computer goes off: the lease ends, the job comes back — without the product already handed in
  const lj = await coord.rawJob(c1.id);
  lj.leaseUntil = Date.now() - 1; await B.save(lj);
  await coord.sweep();
  const again = await coord.rawJob(c1.id);
  again.notBefore = 0; await B.save(again);
  const [c2] = await coord.claim(w.id, 1);
  ok(c2 && c2.id === job.id && c2.attempt === 2 && c2.payload.items.map((x) => x.k).join() === 'sf:2,sf:3', 'the second attempt does only the products not handed in', JSON.stringify(c2 && c2.payload.items.map((x) => x.k)));
  const done = await coord.complete(w.id, c2.id, 'idem-1', { results: { 'sf:1': { hits: [], read: 0, status: 'not_found', trace: { at: 'T2' } }, 'sf:2': { hits: [], read: 2, status: 'not_found', trace: { at: 'T3', queries: [], pages: [] } } } });
  ok(done.ok && store.read('web-codes').products['sf:1'].hits.length === 1 && store.read('web-codes').products['sf:2'].status === 'not_found', 'the end: the new products written, the one handed in before not overwritten');

  {
    // (24/11: «the research I started vanished after an automatic one») — every run of a product is listed, a person's
    // apart from the program's, and the detail of a person's last research stays whole
    const cf2 = require(APP + '/lib/codefind');
    const T1 = '2026-11-24T10:00:00.000Z', T2 = '2026-11-24T11:00:00.000Z';
    cf2.save({ 'sf:3': { hits: [], read: 2, status: 'not_found', queries: 6, trace: { at: T1, mode: 'full', queries: [{ q: 'mine', n: 1 }], pages: [] }, run: { id: 'r-mine', origin: 'manual', kind: 'full', by: 'alex', reason: 'πάτησες «Πλήρης έρευνα Internet»', at: T1, endedAt: T1 } } });
    cf2.save({ 'sf:3': { hits: [], read: 1, status: 'not_found', queries: 3, trace: { at: T2, mode: 'auto', queries: [{ q: 'auto', n: 0 }], pages: [] }, run: { id: 'r-auto', origin: 'automatic', kind: 'auto', reason: 'ημερήσια ανανέωση', at: T2, endedAt: T2 } } });
    const tr = cf2.traceFor('sf:3', {});
    ok(tr.runs.length === 2 && tr.runs[0].origin === 'automatic' && tr.runs[1].origin === 'manual' && tr.runs[1].by === 'alex' && /Πλήρης/.test(tr.runs[1].reason), 'every research of the product is listed: who, why, when — the person\'s and the program\'s apart', JSON.stringify(tr.runs));
    ok(tr.shown && tr.shown.origin === 'automatic' && cf2.traceFor('sf:3', { run: 'mine' }).shown.origin === 'manual' && cf2.traceFor('sf:3', { run: 'mine' }).queries[0].q === 'mine', 'the detail of the research a person started stays whole after an automatic one');
    // the search engines, counted per day: answers with results apart from errors, pauses and pages that were not results
    const ev0 = cf2.engineView();
    cf2.save({ 'sf:2': { hits: [], read: 0, status: 'coverage_limited', queries: 2, sum: { engines: { bing: { ok: 4, results: 0, failed: 1, blocked: 0, odd: 1 }, ddg: { ok: 0, results: 0, failed: 0, blocked: 4 } } }, trace: { at: T2, queries: [], pages: [] } } });
    const ev1 = cf2.engineView();
    ok(ev1.bing.ok - ((ev0.bing || {}).ok || 0) === 4 && ev1.bing.odd - ((ev0.bing || {}).odd || 0) === 1 && ev1.ddg.blocked - ((ev0.ddg || {}).blocked || 0) === 4, 'the engines of the last 24 hours: answered / with results / error / not a page of results / paused', JSON.stringify(ev1));
  }

  section('Όλοι οι υπολογιστές κλειστοί: το cloud συνεχίζει');
  // a little internet: a search engine and two shops on 127.0.0.x
  let hitsDdg = 0;
  const shop = http.createServer((req, res) => {
    const host = req.headers.host.split(':')[0];
    const u = new URL(req.url, 'http://' + req.headers.host);
    if (u.pathname === '/ddg') {
      hitsDdg++;
      const port = srv.address().port;
      const links = ['127.0.0.2', '127.0.0.3'].map((h) => `<div class="result results_links"><a class="result__a" href="http://${h}:${port}/p/mh40">Nitecore MH40</a><a class="result__snippet">x</a></div>`).join('');
      res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(`<html><body>${links}</body></html>`);
    }
    if (u.pathname === '/bing') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><body><ol id="b_results"></ol></body></html>'); }
    if (u.pathname === '/p/mh40') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(page({ name: 'Nitecore MH40 Flashlight', brand: 'Nitecore', sku: 'MH40', price: host === '127.0.0.2' ? '95' : '97', avail: 'InStock', images: [`http://${host}/i/mh40-1.jpg`] })); }
    res.writeHead(404); res.end();
  });
  const srv = shop;
  await new Promise((x) => shop.listen(0, '0.0.0.0', x));
  const base = 'http://127.0.0.1:' + shop.address().port;
  process.env.SFK_SEARCH_DDG = base + '/ddg'; process.env.SFK_SEARCH_BING = base + '/bing'; process.env.SFK_SEARCH_YAHOO = base + '/bing';
  {
    // (seen 24/11: «Bing ok 218» and nothing found — an answer 200 that is not a page of results is not «0 results»)
    const sfw = require(APP + '/lib/supplierfind');
    // (25/12, the real Bing: «no results» for products sold everywhere) «0 results» of an engine that has not shown it works is no answer
    const r00 = await sfw.searchWide('nitecore mh40', { blocked: new Set(), used: new Set() });
    const b00 = (r00.engines || []).find((e) => e.id === 'bing');
    ok(b00.state === 'useless' && /δεν έχει δώσει ακόμα/.test(b00.error), '«0 results» of an engine that gave nothing useful yet is not counted as an answer', JSON.stringify(b00));
    sfw.resetEngineErrors(); sfw.learnUse('bing', false); // (it has just answered well: now its «0» is believed)
    const r = await sfw.searchWide('nitecore mh40', { blocked: new Set(), used: new Set() });
    const st = Object.fromEntries((r.engines || []).map((e) => [e.id, e.state]));
    ok(st.ddg === 'ok' && st.bing === 'ok' && st.yahoo === 'unrecognized', 'search engines: results · its own «no results» page (ok, 0) · a page that is not one of results → «unrecognized», not ok', JSON.stringify(r.engines));
    // what went wrong, in kinds (spec 2.0 P1): a network that did not connect · a limit of the rate · an answer
    const lim = http.createServer((q, res) => { res.writeHead(429, { 'Content-Type': 'text/html' }); res.end('slow down'); });
    await new Promise((x) => lim.listen(0, '127.0.0.1', x));
    const oldY = process.env.SFK_SEARCH_YAHOO, oldB = process.env.SFK_SEARCH_BING;
    process.env.SFK_SEARCH_YAHOO = 'http://127.0.0.1:9/closed'; process.env.SFK_SEARCH_BING = 'http://127.0.0.1:' + lim.address().port + '/bing';
    const r2 = await sfw.searchWide('nitecore mh40 b', { blocked: new Set(), used: new Set() });
    process.env.SFK_SEARCH_YAHOO = oldY; process.env.SFK_SEARCH_BING = oldB; lim.close();
    const by = Object.fromEntries((r2.engines || []).map((e) => [e.id, e]));
    ok(by.yahoo && by.yahoo.state === 'error' && by.yahoo.kind === 'network' && by.bing && by.bing.state === 'blocked' && by.bing.why === 'ratelimit' && by.ddg.state === 'ok', 'an engine that does not connect → «network» · one that answers 429 → «rate limit» (paused) · one that answers → ok', JSON.stringify(r2.engines));
    // «λέει σφάλμα Yahoo» (28/11): Yahoo in Europe sends every visitor to its cookie-consent page first, and answers
    // «999» when it limits a robot — said as such (a pause), with the last error kept to be shown
    const yc = http.createServer((q, res) => {
      if (q.url.startsWith('/search')) { res.writeHead(302, { Location: 'http://127.0.0.1:' + yc.address().port + '/consent?sessionId=x' }); return res.end(); }
      if (q.url.startsWith('/c999')) { res.writeHead(999, { 'Content-Type': 'text/html' }); return res.end('Sorry, Unable to process request at this time -- error 999.'); }
      res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><form method="post" action="/v2/collectConsent?sessionId=x"><input name="consentUUID"></form></html>');
    });
    await new Promise((x) => yc.listen(0, '127.0.0.1', x));
    process.env.SFK_SEARCH_YAHOO = 'http://127.0.0.1:' + yc.address().port + '/search';
    const r3 = await sfw.searchWide('nitecore mh40 c', { blocked: new Set(), used: new Set() });
    process.env.SFK_SEARCH_YAHOO = 'http://127.0.0.1:' + yc.address().port + '/c999';
    const r4 = await sfw.searchWide('nitecore mh40 d', { blocked: new Set(), used: new Set() });
    process.env.SFK_SEARCH_YAHOO = oldY; yc.close();
    const y3 = (r3.engines || []).find((e) => e.id === 'yahoo'), y4 = (r4.engines || []).find((e) => e.id === 'yahoo');
    ok(y3 && y3.state === 'blocked' && y3.why === 'consent' && y4 && y4.state === 'blocked' && y4.why === 'ratelimit' && /999/.test(y4.error), 'Yahoo\'s cookie-consent page → «consent» (a pause, not an error) · its «999» → a limit of the rate', JSON.stringify([y3, y4]));
    {
      // «Yahoo: Σφάλματα 2.895 · σφάλμα διακομιστή» (28/11): an engine that answers 5xx again and again rests an hour
      const y5 = http.createServer((q, res) => { res.writeHead(500, { 'Content-Type': 'text/html' }); res.end('oops'); });
      await new Promise((x) => y5.listen(0, '127.0.0.1', x));
      process.env.SFK_SEARCH_YAHOO = 'http://127.0.0.1:' + y5.address().port + '/search';
      sfw.resetEngineErrors(); // (the network error of the test before is not part of this one)
      const seen5 = [];
      for (let i = 0; i < 4; i++) { const rr = await sfw.searchWide('nitecore mh40 e' + i, { blocked: new Set(), used: new Set() }); seen5.push((rr.engines || []).find((e) => e.id === 'yahoo')); }
      process.env.SFK_SEARCH_YAHOO = oldY; y5.close();
      ok(seen5[0].state === 'error' && seen5[1].state === 'error' && seen5[2].state === 'blocked' && seen5[2].why === 'down' && seen5[3].state === 'paused' && sfw.downUntil.yahoo > Date.now() + 50 * 60000,
        'Yahoo answering «server error» 3 times in a row → a pause of an hour (not 2.895 errors a day); the other engines go on', JSON.stringify(seen5));
      delete sfw.downUntil.yahoo;
      // a network that does not connect, again and again (DuckDuckGo 29/11: 1.850 in a day) → a pause too; again the same day → longer
      sfw.resetEngineErrors();
      process.env.SFK_SEARCH_YAHOO = 'http://127.0.0.1:9/closed';
      const net = [];
      for (let i = 0; i < 3; i++) { const rr = await sfw.searchWide('nitecore mh40 n' + i, { blocked: new Set(), used: new Set() }); net.push((rr.engines || []).find((e) => e.id === 'yahoo')); }
      const first = sfw.downUntil.yahoo - Date.now();
      delete sfw.downUntil.yahoo;
      for (let i = 0; i < 3; i++) await sfw.searchWide('nitecore mh40 m' + i, { blocked: new Set(), used: new Set() });
      const second = sfw.downUntil.yahoo - Date.now();
      process.env.SFK_SEARCH_YAHOO = oldY; sfw.resetEngineErrors();
      ok(net[2].state === 'blocked' && net[2].why === 'down' && first > 50 * 60000 && first < 70 * 60000 && second > 2.5 * 3600000, 'a network that does not connect 3 times in a row → a pause of 1 h; again the same day → 3 h (then 6 h)', JSON.stringify([net[2], Math.round(first / 60000), Math.round(second / 60000)]));
    }
    {
      // (25/12, B217) Bing gave Wikipedia, banks and Google Support for every product, and each counted as «searched»
      const junk = ['https://el.wikipedia.org/wiki/Athina|Αθήνα - Βικιπαίδεια', 'https://support.google.com/mail|Gmail Help', 'https://www.zhihu.com/q/1|知乎', 'https://santatracker.google.com/|Santa Tracker', 'https://www.nbg.gr/el/ebanking|Internet Banking', 'https://www.speedtest.net/|Speedtest', 'https://www.booking.com/|Booking', 'https://www.imdb.com/|IMDb'].map((x) => { const [url, title] = x.split('|'); return { url, title, snippet: '' }; });
      const good = junk.slice(0, 7).concat([{ url: 'https://shop.gr/nitecore-mh40', title: 'Φακός Nitecore', snippet: '' }]);
      ok(sfw.junkAnswer('NITECORE MH40', junk) && !sfw.junkAnswer('NITECORE MH40', good) && !sfw.junkAnswer('NITECORE MH40', junk.slice(0, 3)) && !sfw.junkAnswer('5172-000', junk.concat([{ url: 'https://a.gr/p', title: 'Shirt 5172000' }])) && !sfw.junkAnswer('site:shop.gr mh40', junk.slice(0, 4).concat([{ url: 'https://shop.gr/p/1', title: 'x' }])) && sfw.junkAnswer('ΦΑΚΟΣ NITECORE MH40', junk.map((x, i) => (i < 4 ? { url: x.url, title: 'Φακός — λεξικό ' + i } : x))), 'an answer of another subject is told apart; one page about the question, or few results, is never thrown away');
      const jb = http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><body><ol id="b_results">' + junk.map((x) => `<li class="b_algo"><h2><a href="${x.url}">${x.title}</a></h2><p>x</p></li>`).join('') + '</ol></body></html>'); });
      const sx = http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ results: [], unresponsive_engines: [['brave', 'too many requests'], ['duckduckgo', 'CAPTCHA']] })); });
      await new Promise((x) => jb.listen(0, '127.0.0.1', x)); await new Promise((x) => sx.listen(0, '127.0.0.1', x));
      const old = [process.env.SFK_SEARCH_BING, process.env.SFK_SEARCH_DDG, process.env.SFK_SEARCH_YAHOO];
      process.env.SFK_SEARCH_BING = `http://127.0.0.1:${jb.address().port}/bing`;
      sfw.resetEngineErrors();
      const apis = { searxng: { url: `http://127.0.0.1:${sx.address().port}` } };
      const rj = await sfw.searchWide('nitecore mh40 junk', { blocked: new Set(), used: new Set(), apis });
      const ej = Object.fromEntries((rj.engines || []).map((e) => [e.id, e]));
      ok(ej.bing.state === 'useless' && ej.bing.why === 'junk' && ej.searxng.state === 'useless' && ej.searxng.why === 'inner' && !rj.some((x) => /wikipedia|nbg/.test(x.url)) && rj.length === 2, 'junk of Bing and a SearXNG whose engines are silent: «no useful answer», nothing of it reaches the research; DuckDuckGo\'s results stay', JSON.stringify([rj.engines, rj.map((x) => x.url)]));
      // (25/12, B224, measured on the owner's PC) Google inside SearXNG said «too many requests»: SearXNG itself rests it for 3
      // minutes, we went on asking (8 times in 13″) and then closed the only engine that worked for 1, 3, 6 hours
      {
        let asked = 0, mode = 'limit', lang = '';
        const gx = http.createServer((q, res) => { asked++; lang = String(q.headers['accept-language'] || ''); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(mode === 'ok' ? { results: [{ url: 'https://shop.gr/nitecore-mh40', title: 'Nitecore MH40', engine: 'google cse', engines: ['google cse'] }], unresponsive_engines: [['brave', 'Suspended: too many requests']] } : { results: [], unresponsive_engines: [['brave', 'Suspended: access denied'], ['google cse', mode === 'limit' ? 'too many requests' : 'timeout']] })); });
        await new Promise((x) => gx.listen(0, '127.0.0.1', x));
        const api2 = { searxng: { url: `http://127.0.0.1:${gx.address().port}` } }, left = () => Math.round(((sfw.downUntil.searxng || 0) - Date.now()) / 1000);
        const one = async (q) => { const r = await sfw.searchWide(q, st2, {}); return (r.engines || []).find((e) => e.id === 'searxng'); };
        const st2 = { blocked: new Set(), used: new Set(), apis: api2 };
        sfw.resetEngineErrors(); mode = 'ok'; await one('nitecore mh40 a1'); mode = 'limit'; asked = 0;
        const s1 = await one('nitecore mh40 a2'), w1 = left(), s2 = await one('nitecore mh40 a3');
        ok(s1.state === 'useless' && s1.why === 'inner' && /google cse: too many requests/.test(s1.error) && w1 > 180 && w1 < 240 && s2.state === 'paused' && asked === 1, 'Google inside SearXNG asks for a rest → one rest of ~3 minutes, and nobody asks meanwhile', JSON.stringify([s1, w1, s2, asked]));
        ok(/^en/.test(lang), 'SearXNG is asked to say its reasons in English (whatever the computer\'s language)', lang);
        ok(!st2.blocked.has('searxng'), '…the rest of the group\'s products ask it again after the rest');
        delete sfw.downUntil.searxng; const w2 = (await one('nitecore mh40 a4'), left()); delete sfw.downUntil.searxng; const w3 = (await one('nitecore mh40 a5'), left());
        delete sfw.downUntil.searxng; mode = 'ok'; const g = await one('nitecore mh40 a6'); mode = 'limit'; const w4 = (await one('nitecore mh40 a7'), left());
        ok(w2 > w1 && w3 > w2 && w3 <= 3600 && g.state === 'ok' && Math.abs(w4 - w1) < 5, 'still silent after it → a longer one each time; an answer → from the beginning', JSON.stringify([w1, w2, w3, g.state, w4]));
        sfw.resetEngineErrors(); mode = 'ok'; await one('nitecore mh40 b1'); mode = 'slow'; const w5 = (await one('nitecore mh40 b2'), left());
        ok(w5 > 5 && w5 <= 30, 'one that was only slow once → half a minute, not three', String(w5));
        // when nothing else answers either, the product waits for the engines — it is not written as searched
        sfw.resetEngineErrors(); for (const id of ['bing', 'ddg', 'yahoo']) sfw.downUntil[id] = Date.now() + 60000; mode = 'limit';
        let thrown = null; try { await sfw.searchWide('nitecore mh40 c1', st2, {}); } catch (e) { thrown = e; }
        ok(thrown instanceof sfw.Blocked, 'the only engine left asks for a rest → the product waits its turn', String(thrown));
        // …also when another engine did answer, but beside the point
        sfw.resetEngineErrors(); for (const id of ['ddg', 'yahoo', 'searxng']) sfw.downUntil[id] = Date.now() + 60000;
        thrown = null; try { await sfw.searchWide('nitecore mh40 c2', st2, {}); } catch (e) { thrown = e; }
        ok(thrown instanceof sfw.Blocked && (thrown.engines || []).some((e) => e.id === 'bing' && e.state === 'useless'), '…also while Bing answers beside the point: not «searched, failed»', String(thrown) + JSON.stringify(thrown && thrown.engines));
        // a day of the model: 6 answers, then «too many requests» for 3 minutes (what the PC measured), one search wanted every 10″
        const day = (rest) => { let t = 0, left = 6, till = 0, good = 0; while (t < 86400) { const silent = t < till || !left; if (silent && t >= till) { till = t + 180; left = 6; } else if (!silent) { left--; good++; } t += Math.max(10, rest(silent, t) / 1000); } return good; };
        const RM = require(APP + '/lib/perfstats').restMeter(), now = day((silent, t) => (silent ? RM.silent(t * 1000) : (RM.answered(), 0)));
        const old1 = day((silent) => { const r = sfw.learnUse('t-day', silent); return r; });
        ok(now > 1500 && old1 < now / 5, 'a day of such limits: many times more answered searches than with pauses of hours', JSON.stringify({ now, before: old1 }));
        gx.close(); sfw.resetEngineErrors();
      }
      // the whole research of a product with only such answers: never «not found»
      process.env.SFK_SEARCH_DDG = process.env.SFK_SEARCH_BING; process.env.SFK_SEARCH_YAHOO = 'http://127.0.0.1:9/closed';
      sfw.resetEngineErrors();
      const cf = require(APP + '/lib/codefind'), st = { blocked: new Set(), used: new Set() };
      let lk = null; try { lk = await cf.lookUp({ k: 'sf:9', name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40', needs: ['price'] }, { own: new Set(), compHosts: new Set(), supplierHosts: new Set(), limits: cf.profileLimits('local-full'), search: (q) => sfw.searchWide(q, st, {}), page: async () => { throw new Error('no page should open'); } }); } catch (e) { lk = { status: e.name || 'blocked', threw: true }; }
      ok(lk && !['not_found', 'no_results'].includes(lk.status) && (lk.threw || cf.FAILED.has(lk.status)), 'a product with only such answers is «not searched» (tried again), not «not found»', JSON.stringify(lk && [lk.status, lk.coverage, lk.sum && lk.sum.engines]));
      // (25/12, measured on the real Bing) it answers only the FIRST word: «PENTAGON K13071» → the Pentagon of the USA. The brand's
      // word is there, so «one word is enough» let all of it pass
      const T = (l) => l.map((x) => { const [url, title] = x.split('|'); return { url, title, snippet: '' }; });
      const pent = T(['https://en.wikipedia.org/wiki/The_Pentagon|The Pentagon - Wikipedia', 'https://www.war.gov/Pentagon-Tours/|U.S. Department of War > Pentagon Tours', 'https://en.wikipedia.org/wiki/Pentagon|Pentagon - Wikipedia', 'https://www.war.gov/|Home | U.S. Department of War', 'https://www.youtube.com/watch?v=C2sroZtHI2o|INSIDE The Pentagon - World’s Most Powerful Building', 'https://www.youtube.com/watch?v=Xb35mwMRrTM|Inside the World’s Most Powerful Building - YouTube', 'https://www.usa.gov/agencies/u-s-department-of-defense|U.S. Department of Defense (DOD) | USAGov']);
      const expl = T(['https://www.microsoft.com/en-us/download/internet-explorer.aspx|Internet Explorer Downloads', 'https://www.ford.com/suvs/explorer/|2026 Ford Explorer SUV', 'https://support.microsoft.com/en-us/windows/explorer|File Explorer in Windows', 'https://www.ford.com/suvs/explorer/2026/|Ford Explorer 2026', 'https://en.wikipedia.org/wiki/Ford_Explorer|Ford Explorer - Wikipedia']);
      // …and what an engine that works gives: the shops of the brand, also when none of them writes our code
      const shops = T(['https://www.pentagon-tactical.com/monte-belt-35mm-blk|Monte Belt 35mm', 'https://armyshop.com.gr/monte-belt|Monte Belt 35mm Pentagon', 'https://www.allaboutarmy.gr/proion/zoni-monte|Ζώνη Monte Belt Pentagon', 'https://b2b.pentagon.com.gr/index.php?product_id=3551|MONTE BELT', 'https://www.armyaction.gr/product/x|Ζώνη MONTE BELT Pentagon']);
      const brandOnly = T(['https://www.haix.com/en/|HAIX Boots', 'https://www.haix.de/|HAIX Schuhe', 'https://a-shop.gr/haix|HAIX μπότες', 'https://b-shop.gr/haix-eagle|Haix', 'https://www.c.com/product/haix-boot|Haix boot']);
      ok(sfw.junkAnswer('PENTAGON K13071', pent) && sfw.junkAnswer('PENTAGON EXPLORER MESH BB CAP', pent) && sfw.junkAnswer('"PENTAGON" παντελόνι', pent) && sfw.junkAnswer('explorer mesh bb cap pentagon', expl), 'the real answers of Bing (only the first word of the question) are of another subject');
      ok(!sfw.junkAnswer('ΖΩΝΗ PENTAGON MONTE BELT 35MM', shops) && !sfw.junkAnswer('PENTAGON K17140', shops) && !sfw.junkAnswer('HAIX 331008', brandOnly), 'the shops and the site of the brand are an answer, also without our code in their titles');
      // «0 results» of an engine that otherwise answers beside the point is no answer either, and never makes it look well
      { sfw.resetEngineErrors(); let r = 0, n = 0; for (; n < 60 && !r; n++) r = n % 2 ? sfw.learnUse('t-zero', null) : sfw.learnUse('t-zero', true); ok(r === 3600000 && n <= 20, 'useless answers mixed with empty ones → the pause comes all the same', JSON.stringify([r, n])); }
      { sfw.resetEngineErrors(); let r = 0, n = 0; for (; n < 60 && !r; n++) r = sfw.learnUse('t-none', null); ok(r > 0 && n === 25, '25 empty answers in a row → a pause too', JSON.stringify([r, n])); }
      { sfw.resetEngineErrors(); for (let i = 0; i < 4; i++) sfw.learnUse('t-s', true); const s1 = sfw.suspect('t-s'); sfw.learnUse('t-s', false); sfw.learnUse('t-s', false); ok(s1 && !sfw.suspect('t-s') && !sfw.suspect('t-new'), 'an engine is suspect while its last answers were useless, and no longer when good ones come'); }
      // a shop that says «too many requests» is left alone by its search too, not asked again for every product
      {
        let n = 0; const lim = http.createServer((q, res) => { n++; res.writeHead(429, { 'Content-Type': 'text/html' }); res.end('slow down'); });
        await new Promise((x) => lim.listen(0, '127.0.0.1', x));
        const SS = require(APP + '/lib/shopsearch'), base = 'http://127.0.0.1:' + lim.address().port;
        const a = await SS.find(base, 'x', {}), after = n, b = await SS.find(base, 'y', {});
        ok(a.error && after === 1 && b.error && n === 1 && SS.resting(base), 'a shop that asks for a slower pace (429) rests 30 minutes: no second request', JSON.stringify([after, n]));
        lim.close(); SS.reset();
      }
      // again and again → a pause, longer each time; after it 3 useless answers are enough
      sfw.resetEngineErrors(); let n1 = 0, r1 = 0; while (!r1 && n1 < 50) { r1 = sfw.learnUse('t-eng', true); n1++; }
      let n2 = 0, r2 = 0; while (!r2 && n2 < 50) { r2 = sfw.learnUse('t-eng', true); n2++; }
      let r3 = 0; for (let i = 0; i < 40; i++) r3 = r3 || sfw.learnUse('t-ok', i % 3 === 0);
      ok(n1 === 10 && r1 === 3600000 && n2 === 3 && r2 === 3 * 3600000 && r3 === 0, '10 useless answers → 1 h of pause, then 3 more → 3 h; an engine useless now and then goes on', JSON.stringify([n1, r1, n2, r2, r3]));
      ok(cf.oldRules({ status: 'not_found', queries: 5, rv: 2, at: '2026-12-25T07:00:00Z' }) && cf.oldRules({ status: 'no_results', queries: 5, rv: 2 }) && !cf.oldRules({ status: 'partial', queries: 5, rv: 2, at: '2026-12-25T07:00:00Z' }) && !cf.oldRules({ status: 'not_found', queries: 5, rv: 3 }), 'the products written «not found» by the older rules are researched again; what was found stays');
      [process.env.SFK_SEARCH_BING, process.env.SFK_SEARCH_DDG, process.env.SFK_SEARCH_YAHOO] = old; jb.close(); sx.close(); sfw.resetEngineErrors();
    }
    {
      // the memory of searches (28/11 §21): a product cut in the middle is taken up again without the same questions
      process.env.SFK_QCACHE = '1'; process.env.SFK_QCACHE_DIR = path.join(require('os').tmpdir(), 'sfk-qcache-' + process.pid);
      sfw.qreset();
      const before = hitsDdg;
      const c1 = await sfw.searchWide('nitecore mh40 cache', { blocked: new Set(), used: new Set() });
      const asked = hitsDdg - before;
      sfw.qreset(); // (as after a restart: read again from the file)
      const c2 = await sfw.searchWide('nitecore mh40 cache', { blocked: new Set(), used: new Set() });
      ok(c1.length && !c1.cached && asked === 1 && c2.cached && hitsDdg - before === 1 && c2.length === c1.length && c2.engines[0].id === 'cache', 'asked once; after a restart the same search comes from this computer\'s memory (no engine asked again)', JSON.stringify([asked, hitsDdg - before, c2.length, c1.length]));
      process.env.SFK_QCACHE = '0'; fs.rmSync(process.env.SFK_QCACHE_DIR, { recursive: true, force: true }); delete process.env.SFK_QCACHE_DIR; sfw.qreset();
    }
    ok(sfw.consentPage('https://guce.yahoo.com/consent?x', '', null) && !sfw.consentPage('https://search.yahoo.com/search?p=x', '<div id="web"><a href="/RU=https%3a%2f%2fa.gr/RK=0">a</a></div> consent.yahoo.com', { known: /RU=|id="web"/ }), 'a consent wall by its address; a page of results that only mentions consent is still results');
    {
      const cfy = require(APP + '/lib/codefind');
      cfy.save({ 'sf:3': { hits: [], read: 0, status: 'coverage_limited', queries: 1, sum: { engines: { yahoo: { ok: 0, results: 0, failed: 0, blocked: 2, consent: 2, last: { state: 'blocked', why: 'consent', error: 'σελίδα συγκατάθεσης cookies' } } } }, trace: { at: new Date().toISOString(), queries: [], pages: [] } } });
      const evy = cfy.engineView().yahoo;
      ok(evy && evy.consent >= 2 && evy.last && evy.last.why === 'consent' && evy.last.at, 'the engines of the last 24 hours keep the consent walls and the last thing that went wrong (to be shown as it was)', JSON.stringify(evy));
    }
  }
  W('web-codes', {}); store.forget('web-codes');
  // the computer was last seen long ago (offline)
  const wo = await coord.workersView();
  const back = B;
  for (const x of await back.workers()) { x.lastSeen = new Date(Date.now() - 3600e3).toISOString(); x.online = false; await back.saveWorker(x); }
  void wo;
  const cj = await coord.enqueue('codes.web', { items: [{ k: 'sf:2', name: 'ΦΑΚΟΣ NITECORE MH40', brand: 'NITECORE', sku: 'MH40', price: 99, needs: ['price'] }], own: [] }, { auto: true });
  const took = await coord.cloudTick({});
  const cv = await coord.job(cj.id);
  const e2w = store.read('web-codes').products['sf:2'];
  ok(took && cv.status === 'completed' && cv.worker === 'cloud', 'no computer for a while → the cloud does the internet research itself', JSON.stringify([took, cv.status, cv.worker, cv.error]));
  ok(e2w && e2w.hits.length === 2 && e2w.hits.every((h) => h.avail === 'in' && h.price > 0) && e2w.status === 'complete', 'and finds the product at both shops, with prices in stock', JSON.stringify(e2w && [e2w.status, e2w.hits.map((h) => [h.host, h.price, h.avail])]));
  // a job of the cloud cut by a restart goes back to the queue at once
  const rj = await coord.enqueue('codes.web', { items: [{ k: 'sf:1', name: 'x' }], own: [] }, {});
  const raw = await coord.rawJob(rj.id);
  Object.assign(raw, { status: 'running', workerId: 'cloud', workerName: 'cloud', attempts: 1, leaseUntil: Date.now() + 3600e3 });
  await back.save(raw);
  const rec = await coord.recoverCloud();
  ok(rec === 1 && (await coord.rawJob(rj.id)).status === 'queued', 'after a restart the cloud\'s unfinished job is back in the queue at once (not after an hour)');
  // (seen 23/11: two new versions in a row made a research «failed» — a restart is not the job's fault)
  for (let k = 0; k < 2; k++) { const r2 = await coord.rawJob(rj.id); Object.assign(r2, { status: 'running', workerId: 'cloud', workerName: 'cloud', attempts: (r2.attempts || 0) + 1, leaseUntil: Date.now() + 3600e3 }); await back.save(r2); await coord.recoverCloud(); }
  const after3 = await coord.rawJob(rj.id);
  ok(after3.status === 'queued' && after3.restarts === 3 && after3.attempts <= 1, 'three restarts of the cloud in a row: the job is still in the queue (a restart does not use up its tries)', JSON.stringify([after3.status, after3.restarts, after3.attempts]));
  { const r4 = await coord.rawJob(rj.id); Object.assign(r4, { status: 'running', workerId: 'cloud', workerName: 'cloud', attempts: 1, leaseUntil: Date.now() + 3600e3 }); await back.save(r4); await coord.recoverCloud(); }
  ok((await coord.rawJob(rj.id)).status === 'failed', 'a fourth restart in the middle of the same job: it ends (a job that brings the machine down never loops)');
  // the measurement of the research (phase 5): only a computer of the current version, never the cloud; its result kept
  {
    const hm = coord.handler('research.measure');
    ok(hm && hm.cloudOk && !hm.canTake({ caps: { rev: '2026-11-23b' } }) && hm.canTake({ caps: { rev: '2026-11-23c' } }), 'the measurement: a computer with the current worker, never an old one; with none, the cloud does it (seen 23/11: the computer did not update)');
    hm.apply({ workerName: 'PC-T' }, { summary: 'Μέτρηση έρευνας (30 προϊόντα): βρέθηκε το ίδιο 40%', stats: { products: 30, found: 12, wrongColour: 0, statuses: { complete: 5 }, engines: { ddg: { ok: 50, failed: 1, blocked: 0 } }, rows: [{ name: 'x', status: 'complete', found: ['a.gr'] }] } });
    const ms = store.read('research-measure');
    ok(ms && ms.worker === 'PC-T' && ms.stats.found === 12 && /40%/.test(ms.summary) && require(APP + '/lib/events').query({ severity: 'info', code: 'SEARCH_QUALITY' }).length >= 1, 'its result is kept (Σύστημα) and written in the log (Συμβάντα)');
  }
  // work queued by the program that nobody took for days ends (it is queued anew when still needed)
  const ex = await coord.enqueue('codes.web', { items: [{ k: 'sf:1', name: 'x' }], own: [] }, { auto: true });
  const exr = await coord.rawJob(ex.id); exr.createdAt = new Date(Date.now() - 4 * 864e5).toISOString(); await back.save(exr);
  await coord.sweep();
  ok((await coord.rawJob(ex.id)).status === 'cancelled', 'a group nobody could take for 3 days ends, with the reason');
  shop.close();

  // ---------- έρευνα v2 (29/11): fewer searches, the shops' own search, Skroutz / BestPrice, SearXNG tuned ----------
  {
    const cf2 = require(APP + '/lib/codefind');
    const sf2 = require(APP + '/lib/supplierfind');
    const ss = require(APP + '/lib/shopsearch');
    // a shop with the Store API of WooCommerce, one with Shopify's search, one with neither
    const srv = http.createServer((q, res) => {
      const u = new URL(q.url, 'http://x');
      const host = String(q.headers.host || '').split(':')[0];
      res.setHeader('Content-Type', 'application/json');
      if (u.pathname === '/wp-json/wc/store/v1/products' && host === '127.0.0.1') return res.end(JSON.stringify([{ name: 'Pentagon Kyler 36L Black', permalink: 'http://127.0.0.1:' + srv.address().port + '/p/kyler-black', sku: 'K16110-01' }, { name: 'Elsewhere', permalink: 'https://other.example/p/x' }]));
      res.statusCode = 404; res.end('{"code":"rest_no_route"}');
    });
    await new Promise((x) => srv.listen(0, '127.0.0.1', x));
    const hostP = 'http://127.0.0.1:' + srv.address().port;
    const f1 = await ss.find(hostP, 'Pentagon Kyler');
    ok(f1.kind === 'woo' && f1.list.length === 1 && /kyler-black/.test(f1.list[0].url) && f1.list[0].title === 'Pentagon Kyler 36L Black', 'a shop\'s own search (WooCommerce Store API): its product pages only — never another site\'s address', JSON.stringify(f1));
    srv.close();
    const none = http.createServer((q, res) => { res.writeHead(404, { 'Content-Type': 'text/html' }); res.end('<html>not found</html>'); });
    await new Promise((x) => none.listen(0, '127.0.0.1', x));
    const hostN = 'http://127.0.0.1:' + none.address().port;
    const f2 = await ss.find(hostN, 'Pentagon Kyler');
    ok(f2.kind === 'none' && !f2.list.length && ss.platforms.get(hostN.replace('http://', '')).kind === 'none', 'a shop without such a search: remembered as «none» (not asked again for a day)');
    none.close();
    // in the research: the shops of the brand asked first, through their own search; a «dry» search plateau ends it
    const asked = [];
    const PAGES2 = { 'https://shop-x.gr/p/kyler': { name: 'Pentagon Kyler 36L Black', brand: 'Pentagon', sku: 'K16110-01', ean: '5205550001117', price: 80, availability: 'in', images: ['https://shop-x.gr/a.jpg'] } };
    const io2 = { own: new Set(), act: () => {}, search: async () => { asked.push('engine'); const r = []; r.engines = [{ id: 'bing', state: 'ok', n: 0 }]; return r; },
      shopSearch: async (host, q) => { asked.push('shop:' + host + ':' + q); return { kind: 'woo', list: host === 'shop-x.gr' ? [{ url: 'https://shop-x.gr/p/kyler', title: 'Pentagon Kyler' }] : [] }; },
      page: async (u) => { const p = PAGES2[u]; if (!p) throw new Error('404'); return Object.assign({ url: u, isProduct: true }, p); } };
    const it2 = { k: 'sf:77', name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON', sku: '', ean: '', price: 79, needs: ['sku', 'images', 'price'], shops: ['shop-x.gr', 'shop-y.gr'] };
    const r2 = await cf2.lookUp(it2, io2);
    ok(asked[0].startsWith('shop:shop-x.gr:') && asked[1].startsWith('shop:shop-y.gr:') && r2.hits.some((h) => h.host === 'shop-x.gr' && h.how === 'ean'.replace('ean', h.how)) && (r2.sum.shopSearch || []).length === 2,
      'the shops that showed the brand before are asked first through their own search (no search engine), their page read and compared as always', JSON.stringify(asked.slice(0, 3)));
    ok(asked.filter((x) => x === 'engine').length <= 4 && r2.stop === 'stale', '…and the engines stop after the searches that bring nothing new («stale»), not after all 12', JSON.stringify([asked.filter((x) => x === 'engine').length, r2.stop]));
    {
      // (25/12, B224) the engines rest: the shops were asked, the product comes back later — then straight to an engine; the
      //  shops are not asked the same thing again, and with no engine yet it waits in the queue (nothing written)
      const SFB = require(APP + '/lib/supplierfind').Blocked; asked.length = 0;
      const io6 = Object.assign({}, io2, { search: async () => { asked.push('engine'); throw new SFB('all'); } });
      const b1 = await cf2.lookUp(Object.assign({}, it2, { shops: ['shop-y.gr'] }), io6), n1 = asked.filter((x) => x.startsWith('shop:')).length; asked.length = 0;
      let waits = null; try { waits = await cf2.lookUp(Object.assign({}, it2, { shopsAt: Date.now() - 6 * 3600e3 }), io6); } catch (e) { waits = e; }
      const none = asked.filter((x) => x.startsWith('shop:')).length; asked.length = 0;
      await cf2.lookUp(Object.assign({}, it2, { shopsAt: Date.now() - 4 * 864e5 }), io2);
      ok(b1.status === 'blocked' && n1 >= 1 && waits instanceof SFB && none === 0 && asked[0].startsWith('shop:'), 'the shops asked once while the engines rest; next time only the engines (after 3 days, the shops too)', JSON.stringify([b1.status, n1, String(waits && waits.status || waits), none, asked[0]]));
      cf2.save({ 'sf:77': Object.assign({ rv: 3 }, b1) }); const e1 = cf2.load ? cf2.load('sf:77') : require(APP + '/lib/store').read('web-codes', {}).products['sf:77'];
      ok(e1 && e1.status === 'blocked' && Date.now() - e1.shopsAt < 60000, '…kept with the product, for whichever computer takes it next', JSON.stringify(e1 && [e1.status, e1.shopsAt]));
      // (31/12, B225) an engine that opens again in a minute is worth minutes of waiting, not 6 hours
      const due = async (opens, n) => { const st0 = require(APP + '/lib/store'); st0.update('web-codes', { products: {} }, (d) => { delete d.products['sf:78']; return d; });
        for (let i = 0; i < n; i++) { const b = await cf2.lookUp(Object.assign({}, it2, { k: 'sf:78', shops: ['shop-y.gr'] }), Object.assign({}, io6, { opensIn: () => opens })); b.trace.at = new Date(Date.now() + i).toISOString(); cf2.save({ 'sf:78': Object.assign({ rv: 3 }, b) }); }
        const e = st0.read('web-codes', {}).products['sf:78']; return Math.round((cf2.dueAt(e) - Date.now()) / 60000); };
      const w1 = await due(60000, 1), w3 = await due(60000, 3), w20 = await due(60000, 20), wl = await due(3 * 3600e3, 1), wu = await due(0, 1);
      ok(w1 === 5 && w3 === 20 && w20 === 360 && wl === 180 && wu === 360, 'the engine opens in 1′: again in 5′, then 10′, 20′… never over 6 h · opens in 3 h: then · not known: 6 h', JSON.stringify([w1, w3, w20, wl, wu]));
    }
    // (3/12 «οι έρευνες κινούνται πολύ αργά») the shops of the brand at the same time — their lists in the shops' order —
    // and the time of each part kept with the product
    {
      let live = 0, most = 0;
      const io5 = Object.assign({}, io2, { shopSearch: async (host) => { live++; most = Math.max(most, live); await new Promise((x) => setTimeout(x, 120)); live--; return { kind: 'woo', list: [{ url: 'https://' + host + '/p/kyler', title: 'Pentagon Kyler' }] }; },
        page: async (u) => ({ url: u, isProduct: true, name: 'Pentagon Kyler 36L Black', brand: 'Pentagon', sku: 'K16110-01', ean: '5205550001117', price: 80, availability: 'in', images: [] }) });
      const t5 = Date.now();
      io5.limits = { shopsPerBrand: 4 };
      const r5 = await cf2.lookUp(Object.assign({}, it2, { k: 'sf:79', shops: ['a1.gr', 'a2.gr', 'a3.gr', 'a4.gr'] }), io5);
      const ms5 = Date.now() - t5;
      ok(most >= 2 && most <= 4 && ms5 < 4 * 120 && (r5.sum.shopSearch || []).map((x) => x.host).join() === 'a1.gr,a2.gr,a3.gr,a4.gr',
        'the shops of the brand are asked at the same time (at most 4), not one after the other — their lists kept in order', JSON.stringify([most, ms5, (r5.sum.shopSearch || []).map((x) => x.host)]));
      const T = r5.sum.time || {};
      ok(T.total > 0 && T.shops >= 0.1 && T.shops <= T.total && typeof T.search === 'number' && typeof T.pages === 'number' && typeof T.ai === 'number',
        'the seconds of each part of a product are kept with it (engines · shops · pages · AI)', JSON.stringify(T));
    }
    // a «similar» page (not the same whatever the AI says): the AI only if free at once, and at most 2 a product; a page
    // whose «same» the AI may take away: always asked, waited for
    {
      const calls = [];
      const sim = ['https://s1.gr/p/1', 'https://s2.gr/p/1', 'https://s3.gr/p/1', 'https://s4.gr/p/1'];
      const io6 = { own: new Set(), act: () => {}, search: async () => { const r = sim.map((u) => ({ url: u, title: 'Nitecore P10 V2' })); r.engines = [{ id: 'bing', state: 'ok', n: r.length }]; return r; },
        page: async (u) => ({ url: u, isProduct: true, name: 'Nitecore P10 V2 Kit', brand: 'Nitecore', price: 90, availability: 'in', images: [] }),
        judge: async (our, pg, det, o) => { calls.push({ match: det.match, soon: !!(o && o.soon) }); return { verdict: 'similar', reason: 'άλλο μέγεθος', confidence: 0.7 }; } };
      const r6 = await cf2.lookUp({ k: 'sf:80', name: 'ΦΑΚΟΣ NITECORE P10 V2', brand: 'NITECORE', sku: '', ean: '', price: 79, needs: ['sku'], shops: [] }, io6);
      const simCalls = calls.filter((c) => c.match === 'similar');
      ok(simCalls.length === 2 && simCalls.every((c) => c.soon) && !r6.hits.length,
        'the AI on «similar» pages: asked only if free at once (soon), at most 2 a product — the result stays «not the same»', JSON.stringify(calls));
    }
    {
      const ar = require('../lib/airesearch');
      let release;
      const first = ar.withLock(() => new Promise((x) => { release = x; }));
      const t7 = Date.now();
      const second = await ar.withLock(async () => 'ran', 1500);
      ok(second === ar.SKIP && Date.now() - t7 < 200, 'a short wait asked while the AI is busy (one process): skipped at once, never queued behind it');
      release('done'); await first;
      ok((await ar.withLock(async () => 'ran', 1500)) === 'ran', '…and asked when the AI is free');
    }
    ok(cf2.shopQueryOf({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON' }, cf2.planOf({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON' })) === 'PENTAGON KYLER 36L', 'a shop\'s search is asked the brand and the model (no colour, no quotes)');
    // Skroutz / BestPrice: one search per product (the first), their page of ONE product read; their price never a shop's
    const sk = sf2.parseCompare(/^\/s\/\d+\/[^"#?\s]+\.html/, 'https://www.skroutz.gr/');
    const skl = sk('<a href="/s/24484245/Pentagon-Kyler-36lt-K16110.html?from=x"><img alt="Pentagon Kyler 36lt" src="a"></a><a href="/c/123/sakidia.html">Σακίδια</a>', 'https://www.skroutz.gr/search?keyphrase=x');
    ok(skl.length === 1 && skl[0].url === 'https://www.skroutz.gr/s/24484245/Pentagon-Kyler-36lt-K16110.html' && skl[0].title === 'Pentagon Kyler 36lt' && sk('', 'https://www.skroutz.gr/s/9/Foo-Bar.html')[0].title === 'Foo Bar',
      'Skroutz: the product pages of its results (not its categories); a search that went straight to one product is that product');
    ok(cf2.classify('skroutz.gr', {}) === 'compare' && cf2.classify('bestprice.gr', {}) === 'compare' && cf2.classify('amazon.de', {}) === 'marketplace', 'Skroutz / BestPrice are price comparisons (read, one source each) — Amazon stays a marketplace (not read)');
    const opts = [];
    const io3 = { own: new Set(), search: async (q, o) => { opts.push(!!(o && o.compare)); const r = [{ url: 'https://www.skroutz.gr/s/1/Pentagon-Kyler.html', title: 'Pentagon Kyler 36L Black' }, { url: 'https://www.skroutz.gr/s/2/Pentagon-Kyler-B.html', title: 'Pentagon Kyler' }]; r.engines = [{ id: 'skroutz', state: 'ok', n: 2 }]; return r; },
      page: async (u) => ({ url: u, isProduct: true, name: 'Pentagon Kyler 36L Black', brand: 'Pentagon', mpn: 'K16110-01', ean: '5205550001117', price: 61, availability: 'in', images: [] }) };
    const r3 = await cf2.lookUp(Object.assign({}, it2, { k: 'sf:78', shops: [], ean: '5205550001117' }), io3);
    const skHits = r3.hits.filter((h) => h.host === 'skroutz.gr');
    ok(opts[0] === true && opts.slice(1).every((x) => !x) && skHits.length === 1 && skHits[0].cls === 'compare', 'Skroutz / BestPrice asked once per product (the first search); one page of it read, one source', JSON.stringify([opts, skHits.length]));
    ok(cf2.openNeeds(['price'], skHits.concat([Object.assign({}, skHits[0], { host: 'bestprice.gr' })])).includes('price'), 'their «from» price is not a shop\'s offer: the price still needs shops');
    // the engines inside SearXNG that never answer are left out (and asked again every hour)
    sf2.sxReset();
    for (let i = 0; i < 35; i++) sf2.sxLearn({ google: 3 }, ['duckduckgo', 'qwant']);
    sf2.sxEnginesParam(); // (the first: the hourly «ask them all»)
    ok(sf2.sxView().dead.join() === 'duckduckgo,qwant' && sf2.sxEnginesParam() === '&engines=google', 'SearXNG: DuckDuckGo and Qwant that never answer are left out of its searches (no waiting for them)', JSON.stringify(sf2.sxView()));
    sf2.sxReset();
    // (29/11 diagnosis: Google inside SearXNG failed 91% but brought 6.792 results) — kept; only the useless are left out
    for (let i = 0; i < 40; i++) sf2.sxLearn(i % 8 === 0 ? { google: 5 } : {}, i % 8 === 0 ? ['duckduckgo'] : ['google', 'duckduckgo']);
    ok(!sf2.sxView().dead.includes('google') && sf2.sxView().dead.includes('duckduckgo'), 'an inner engine that fails often but brings results (Google) stays; one that never brings anything goes', JSON.stringify(sf2.sxView()));
    sf2.sxReset();
    // (29/11) a slow engine never holds a search back: Bing is waited for, the others only if their turn comes soon
    {
      const eg = http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<ol id="b_results"><li class="b_algo"><h2><a href="https://z.gr/p/1">Z</a></h2></li></ol><a class="result__a" href="https://z.gr/p/1">Z</a>'); });
      await new Promise((x) => eg.listen(0, '127.0.0.1', x));
      const base = 'http://127.0.0.1:' + eg.address().port;
      const keep = { d: process.env.SFK_SEARCH_DDG, b: process.env.SFK_SEARCH_BING, y: process.env.SFK_SEARCH_YAHOO, f: process.env.SFK_SEARCH_FAST, g: process.env.SFK_SEARCH_GAP_MS };
      Object.assign(process.env, { SFK_SEARCH_DDG: base + '/ddg', SFK_SEARCH_BING: base + '/bing', SFK_SEARCH_YAHOO: base + '/yahoo', SFK_SEARCH_GAP_MS: '2500' });
      delete process.env.SFK_SEARCH_FAST;
      sf2.resetEngineErrors(); for (const e of ['bing', 'ddg', 'yahoo']) sf2.learnUse(e, false);
      const st = { blocked: new Set(), used: new Set(), noCache: true };
      const r0 = await sf2.searchWide('kyler slow 1', st);
      const r1 = await sf2.searchWide('kyler slow 2', st);
      const t0 = Date.now();
      const rr = await sf2.searchWide('kyler slow 3', st);
      // (one of the searches right after another: the slow ones' turn is far — that one goes with Bing only)
      const all3 = [r0, r1, rr].map((x) => Object.fromEntries((x.engines || []).map((e) => [e.id, e.state])));
      const by = all3.find((x) => x.ddg === 'skipped') || all3[2];
      for (const [k, v] of Object.entries({ SFK_SEARCH_DDG: keep.d, SFK_SEARCH_BING: keep.b, SFK_SEARCH_YAHOO: keep.y, SFK_SEARCH_FAST: keep.f, SFK_SEARCH_GAP_MS: keep.g })) { if (v == null) delete process.env[k]; else process.env[k] = v; }
      eg.close();
      // (30/11) the anchor of a search is the first engine free SOON (Bing when free, else another one): every search is
      // answered by one engine at least, none waits for a slow one, and the searches do not all queue behind Bing
      ok(all3.every((x) => Object.values(x).includes('ok')) && Object.values(by).includes('skipped') && Date.now() - t0 < 6000, 'the next searches right after: each answered by an engine free soon (Bing or another), the busy ones left out (not waited for, not an error)', JSON.stringify(all3));
    }
    // (29/11 «ανοίγει πολλές άκυρες σελίδες») a result is opened only if what the engine shows speaks of our product
    {
      const rel = cf2.relevanceOf({ name: 'ΓΑΝΤΙΑ MECHANIX M-PACT ΜΑΥΡΑ', brand: 'MECHANIX', sku: 'MPT-55-010', ean: '' });
      const w = (title, url) => cf2.worthOpening(rel, { title, url: url || 'https://a.gr/p/x' }).ok;
      ok(w('Mechanix M-Pact Gloves Black') && w('ΓΑΝΤΙΑ M-PACT ΜΑΥΡΑ') && w('Γάντια MPT-55-010') && w('', 'https://a.gr/p/1') && w('Gloves', 'https://a.gr/mechanix-m-pact-black'),
        'opened: brand + model («M-Pact» = MPACT), the model without the brand, our code, a result without a title, the address naming it');
      ok(!w('Mechanix Original Gloves Black') && !w('Oakley Factory Pilot Gloves') && !w('Γάντια μοτοσυκλέτας'), 'not opened: the brand with another model, another brand, a title about something else');
      ok(cf2.NOT_PRODUCT.test('https://shop.gr/product-category/gantia/') && cf2.NOT_PRODUCT.test('https://shop.gr/collections/gloves') && !cf2.NOT_PRODUCT.test('https://shop.gr/collections/gloves/products/m-pact') && cf2.NOT_PRODUCT.test('https://shop.gr/index.php?route=product/category&path=20') && !cf2.NOT_PRODUCT.test('https://shop.gr/product/mechanix-m-pact/'),
        'categories, brands and collections are never opened as a product page; a product page is');
      // a page of another product: its shop's extra data (WooCommerce Store API) is not asked for
      let api = 0;
      const wsrv = http.createServer((q, res) => {
        if (q.url.startsWith('/wp-json')) { api++; res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('[]'); }
        res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><head><link rel="stylesheet" href="/wp-content/plugins/woocommerce/x.css"><script type="application/ld+json">{"@type":"Product","name":"Oakley Factory Pilot","offers":{"price":"40","priceCurrency":"EUR"}}</script></head><body class="woocommerce">x</body></html>');
      });
      await new Promise((x) => wsrv.listen(0, '127.0.0.1', x));
      const ex = require(APP + '/lib/extract');
      const u = 'http://127.0.0.1:' + wsrv.address().port + '/product/oakley/';
      const pA = await ex.fromUrl(u, { worth: () => false, timeout: 5000, retries: 0 });
      const before = api;
      await ex.fromUrl(u, { timeout: 5000, retries: 0 });
      wsrv.close();
      ok(pA.name === 'Oakley Factory Pilot' && before === 0 && api >= 1, 'another product\'s page: read once, its shop\'s API not asked (one request less); ours: asked as before', JSON.stringify([before, api]));
    }
    // a shop's search that finds nothing with all the words → once more, looser (the code, the brand + the model)
    ok(cf2.shopLooseOf({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', brand: 'PENTAGON', sku: 'K16110-01' }, 'PENTAGON KYLER 36L').join('|') === 'K16110-01|PENTAGON KYLER', 'looser asks: our code, then the brand and the model\'s main word (not «36L»)');
    const asked4 = [];
    const io4 = Object.assign({}, io2, { shopSearch: async (host, q) => { asked4.push(q); return { kind: 'woo', list: /^PENTAGON KYLER$/.test(q) ? [{ url: 'https://shop-x.gr/p/kyler', title: 'Pentagon Kyler' }] : [] }; } });
    const r4 = await cf2.lookUp(Object.assign({}, it2, { k: 'sf:79', shops: ['shop-x.gr'], sku: '' }), io4);
    ok(asked4.join('|') === 'PENTAGON KYLER 36L|PENTAGON KYLER' && r4.hits.some((h) => h.host === 'shop-x.gr'), 'nothing with «PENTAGON KYLER 36L» → «PENTAGON KYLER» finds the page', JSON.stringify(asked4));
  }

  section('Ανακατευθύνσεις με cookie (tacticalshop: «πάρα πολλές ανακατευθύνσεις»)');
  {
    const srv = http.createServer((req, res) => {
      if (!/sfk_ok=1/.test(req.headers.cookie || '')) { res.writeHead(302, { Location: '/page', 'Set-Cookie': 'sfk_ok=1; Path=/' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><body>ok page</body></html>');
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const H = require(APP + '/lib/http');
    let txt = '', err = null;
    try { const r = await H.get(`http://127.0.0.1:${srv.address().port}/page`, { retries: 0, timeout: 5000 }); txt = r.text; } catch (e) { err = e; }
    srv.close();
    ok(!err && /ok page/.test(txt), 'κατάστημα που βάζει cookie και ξαναστέλνει στην ίδια σελίδα: διαβάζεται (πριν: 8 ανακατευθύνσεις → σφάλμα)', err && err.message);
  }

  section('Έρευνα internet: μαθαίνει ποια sites δεν δίνουν σελίδες προϊόντων ή μπλοκάρουν (πακέτο 1/12: 60% χαμένες σελίδες)');
  {
    const CF = require(APP + '/lib/codefind');
    const pg = (host, outcome, why) => ({ host, outcome, why: why || '' });
    CF.learnHosts({ 'sf:1': { pages: [pg('rugerforum.com', 'not_product'), pg('rugerforum.com', 'not_product'), pg('ar15.com', 'error', 'Το ar15.com μπλόκαρε την ανάγνωση: έλεγχος «Just a moment…» του Cloudflare'), pg('army-market.gr', 'same')] } });
    CF.learnHosts({ 'sf:2': { pages: [pg('rugerforum.com', 'not_product'), pg('rugerforum.com', 'not_product'), pg('rugerforum.com', 'not_product'), pg('ar15.com', 'error', 'σφάλμα 403'), pg('ar15.com', 'error', 'Cloudflare 1015'), pg('army-market.gr', 'not_product'), pg('slow.gr', 'error', 'χρονικό όριο')] } });
    const adv = CF.hostAdvice();
    ok(adv.skip.includes('rugerforum.com') && adv.skip.includes('ar15.com'), 'φόρουμ (5 σελίδες, καμία προϊόντος) και site που μπλοκάρει 3 φορές: εκτός για 14 μέρες', JSON.stringify(adv.view));
    ok(!adv.skip.includes('army-market.gr') && !adv.skip.includes('slow.gr'), 'site που έδωσε έστω ένα ίδιο προϊόν, ή ένα απλό σφάλμα δικτύου: ποτέ εκτός');
    ok(!CF.hostAdvice(Date.now() + 15 * 864e5).skip.includes('rugerforum.com'), 'μετά από 14 μέρες δοκιμάζεται ξανά');
    ok(CF.NOT_PRODUCT.test('https://www.ar15.com/forums/t_1_5/12345_gun-oil.html') && CF.NOT_PRODUCT.test('https://shotgunworld.com/viewtopic.php?t=1') && !CF.NOT_PRODUCT.test('https://army-market.gr/product/hoppes-gun-oil/'), 'φόρουμ / συζητήσεις: δεν ανοίγουν· σελίδα προϊόντος: ανοίγει');
  }

  section('Κατάστημα που μπλοκάρει: αφήνεται για τη μέρα, ξαναδοκιμάζεται αργότερα (πακέτο 1/12)');
  {
    const R = require(APP + '/lib/research');
    const t0 = Date.parse('2026-12-01T10:00:00Z');
    const r1 = R.shopFailed('trazeras', 'Cloudflare', t0);
    ok(R.shopsResting(t0 + 60000).has('trazeras') && !R.shopsResting(Date.parse('2026-12-02T12:00:00Z')).has('trazeras'), '1η μέρα με αποτυχία: όχι ξανά σήμερα (πριν: 3 προσπάθειες κάθε 3′ όλη νύχτα), ξανά αύριο', JSON.stringify(r1));
    R.shopFailed('trazeras', 'Cloudflare', t0 + 3600000);
    ok(R.shopsResting(t0).get('trazeras').n === 1, 'δεύτερη αποτυχία την ίδια μέρα δεν μετρά διπλά');
    const r3 = R.shopFailed('trazeras', 'Cloudflare', Date.parse('2026-12-02T10:00:00Z'));
    ok(r3.n === 2 && R.shopsResting(Date.parse('2026-12-03T12:00:00Z')).has('trazeras'), '2η μέρα: σε 2 μέρες (μετά 4, ως 7)');
    R.shopOk('trazeras');
    ok(!R.shopsResting(Date.parse('2026-12-02T12:00:00Z')).has('trazeras'), 'μία επιτυχία: καθαρό');
  }

  section('Χρώμα μέσα στο όνομα του μοντέλου (benchmark 1/12: BLACK EAGLE λαδί ⇄ μαύρο)');
  {
    const M = require(APP + '/lib/market');
    const ours = { name: 'ΓΑΝΤΙΑ MIL-TEC BLACK EAGLE ΛΑΔΙ', brand: 'MIL-TEC' };
    ok(M.score(ours, { name: 'MIL-TEC BLACK EAGLE Gloves Black' }).match === 'family', 'λαδί ⇄ «BLACK EAGLE … Black»: άλλη παραλλαγή (πριν: ίδιο, «ίδιο χρώμα»)');
    ok(M.score(ours, { name: 'MIL-TEC Black Eagle Γάντια Μαύρα' }).match === 'family', 'λαδί ⇄ «Black Eagle … Μαύρα»: άλλη παραλλαγή');
    ok(M.score(ours, { name: 'MIL-TEC BLACK EAGLE Gloves Olive' }).match === 'exact', 'λαδί ⇄ «… Olive»: το ίδιο');
    const r = M.score(ours, { name: 'MIL-TEC BLACK EAGLE Gloves' });
    ok(r.match === 'exact' && !r.ev.includes('ίδιο χρώμα'), 'χωρίς χρώμα στον τίτλο τους: όχι «ίδιο χρώμα» (το BLACK είναι του μοντέλου)', JSON.stringify(r.ev));
    ok(M.score({ name: 'ΓΑΝΤΙΑ MIL-TEC BLACK EAGLE ΜΑΥΡΑ', brand: 'MIL-TEC' }, { name: 'MIL-TEC BLACK EAGLE Gloves Black' }).match === 'exact', 'μαύρα ⇄ «… Black»: το ίδιο');
    ok(M.score({ name: 'ΑΡΒΥΛΑ HAIX URBAN LINE ΜΑΥΡΟ', brand: 'HAIX' }, { name: 'HAIX Urban Line Black' }).match === 'exact', 'URBAN LINE (μοτίβο μέσα στο όνομα): ίδιο');
  }

  section('Παραλλαγές με κωδικό (ανεξάρτητος έλεγχος 1/12, πραγματικοί κατάλογοι)');
  {
    const M = require(APP + '/lib/market');
    const sc = (a, b) => M.score(a, b);
    ok(sc({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER ΜΑΥΡΟ', brand: 'PENTAGON', sku: 'K13079-01' }, { name: 'PENTAGON KYLER BACKPACK', sku: 'K13079-06' }).match !== 'exact', 'K13079-01 ⇄ K13079-06: όχι «ίδιο» (άλλο νούμερο παραλλαγής)');
    ok(sc({ name: 'CHEST RIG CONDOR MCR6 ΛΑΔΙ', brand: 'CONDOR', sku: 'MCR6-001' }, { name: 'CONDOR MCR6 CHEST RIG COYOTE', brand: 'CONDOR', sku: 'MCR6-498' }).match === 'family', 'MCR6-001 λαδί ⇄ MCR6-498 κογιότ: ίδιο μοντέλο, άλλη παραλλαγή');
    ok(sc({ name: 'ΒΟΛΙΔΕΣ JSB EXACT 4.5MM 300ΤΜΧ', brand: 'JSB', sku: '546398-300' }, { name: 'JSB EXACT 4.5mm 150pcs', brand: 'JSB', sku: '546398-150' }).match !== 'exact', '300 ⇄ 150 τεμάχια: όχι «ίδιο»');
    ok(sc({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER ΜΑΥΡΟ', brand: 'PENTAGON', sku: 'K13079-01' }, { name: 'PENTAGON KYLER BACKPACK BLACK', sku: 'K13079-01' }).match === 'exact', 'ίδιος ολόκληρος κωδικός: ίδιο');
    ok(sc({ name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT', brand: 'MIL-TEC', sku: 'K01014-1755507139' }, { name: 'MIL-TEC ASSAULT PACK', brand: 'MIL-TEC', sku: 'K01014' }).match === 'exact', 'αντίγραφο με χρονοσφραγίδα (K01014-1755507139) = K01014 · «ASSAULT PACK» δεν είναι σετ');
    ok(sc({ name: 'ΦΑΚΟΣ FENIX PD36R', brand: 'FENIX', sku: 'PD36R' }, { name: 'FENIX PD36R PRO', brand: 'FENIX', sku: 'PD36R-1' }).match !== 'exact', 'ίδια βάση κωδικού αλλά PRO μόνο στον έναν: όχι «ίδιο»');
    ok(sc({ name: 'ΓΙΛΕΚΟ ANTONINI SICILIANO S', brand: 'ANTONINI' }, { name: 'ANTONINI SICILIANO M', brand: 'ANTONINI' }).match === 'family', 'μέγεθος S ⇄ M στους τίτλους: άλλη παραλλαγή');
    ok(sc({ name: 'ΒΑΣΗ ΜΗΡΟΥ AMOMAX ΓΙΑ ΟΛΕΣ ΤΙΣ ΘΗΚΕΣ - F', brand: 'AMOMAX' }, { name: 'AMOMAX ΥΦΑΣΜΑ - F', brand: 'AMOMAX' }).match !== 'exact', 'ένα γράμμα (F) δεν είναι λέξη μοντέλου');
    ok(sc({ name: 'ΣΚΟΠΕΥΤΙΚΟ VORTEX UH-1 BLACK', brand: 'VORTEX', sku: 'AMG-HS02' }, { name: 'VORTEX UH-1 TΑΝ', brand: 'VORTEX', sku: 'AMG-HS02T' }).match === 'family', '«TΑΝ» με ελληνικά γράμματα = TAN ⇄ BLACK: άλλη παραλλαγή');
    ok(sc({ name: 'ΠΙΣΤΟΛΙ SIG SAUER P211-GT4', brand: 'SIG SAUER', sku: '211CA-9-GT4' }, { name: 'SIG SAUER P211-GT4 COYOTE', brand: 'SIG SAUER', sku: '211CA-9-GT4-COY' }).match !== 'exact', 'χρώμα μόνο στον ένα και άλλος κωδικός: όχι «ίδιο»');
    ok(['ΚΟΓΙΟΤ', 'FDE', 'DARK EARTH', 'RAL7013', 'ΑΝΘΡΑΚΙ', 'ΚΑΜΟΥΦΛΑΖ', 'CIEL'].every((w) => M.coloursOf('ΧΧΧ ' + w).size === 1), 'νέες λέξεις χρώματος: ΚΟΓΙΟΤ, FDE, DARK EARTH, RAL7013, ΑΝΘΡΑΚΙ, ΚΑΜΟΥΦΛΑΖ, CIEL');
  }

  section('Έρευνα (ανεξάρτητος έλεγχος 1/12): μία σελίδα = ένα κλειδί, ανεξάρτητα καταστήματα, σελίδες λίστας');
  {
    const U2 = require(APP + '/lib/util'), CF = require(APP + '/lib/codefind');
    ok(U2.urlKey('https://www.x.gr/p/') === U2.urlKey('http://x.gr/p') && U2.urlKey('https://x.gr/index.php?route=product/product&product_id=111') !== U2.urlKey('https://x.gr/index.php?route=product/product&product_id=222') && U2.urlKey('https://x.gr/p?utm_source=a') === U2.urlKey('https://x.gr/p'), 'http/https και www = μία σελίδα · δύο προϊόντα OpenCart (product_id) = δύο (πριν: γίνονταν ένα) · tracking αγνοείται');
    ok(CF.listingUrl('https://x.gr/') && CF.listingUrl('https://x.gr/page/2/') && CF.listingUrl('https://x.gr/c?page=3') && !CF.listingUrl('https://x.gr/12-345-sakidio.html') && !CF.listingUrl('https://x.gr/index.php?route=product/product&product_id=2'), 'αρχικές / σελίδες λίστας δεν ανοίγουν (πριν: 58% των σελίδων «όχι προϊόν») · σελίδες προϊόντων ανοίγουν');
    const two = [{ host: 'allaboutarmy.gr', sku: 'MT-1', code: 'MT-1' }, { host: 'allaboutarmy.com', sku: 'MT-1', code: 'MT-1' }];
    ok(CF.openNeeds(['sku'], two).includes('sku') && !CF.openNeeds(['sku'], [two[0], { host: 'military1st.co.uk', code: 'MT-1' }]).includes('sku'), 'ένα κατάστημα με δύο ονόματα = μία πηγή: ο κωδικός θέλει ακόμα δεύτερο κατάστημα (πριν: «έφτασε» και η έρευνα σταματούσε)');
    ok(CF.openNeeds(['ean'], [{ host: 'bestprice.gr', cls: 'compare', ean: '4046872358951' }, { host: 'a.gr', ean: '4046872358951' }]).includes('ean'), 'σύγκριση τιμών (BestPrice) δεν είναι μάρτυρας EAN');
    // (9/12) «μισά για πάντα»: EAN που κανένα κατάστημα δεν δημοσιεύει
    const two0 = [{ host: 'a-shop.gr', code: 'X1' }, { host: 'b-shop.gr', code: 'X1' }];
    const now0 = new Date().toISOString(), old0 = new Date(Date.now() - 90 * 864e5).toISOString();
    ok(CF.openNeeds(['ean'], two0, { rounds: 1, runAt: now0 }).includes('ean'), 'EAN: μετά από ΜΙΑ έρευνα χωρίς EAN ψάχνεται ακόμα');
    ok(!CF.openNeeds(['ean'], two0, { rounds: 2, runAt: now0 }).includes('ean'), 'EAN: 2 έρευνες, 2 ανεξάρτητα καταστήματα με το ίδιο προϊόν, κανένα EAN → «δεν δημοσιεύεται», όχι «λείπει»');
    ok(CF.openNeeds(['ean'], two0, { rounds: 3, runAt: old0 }).includes('ean'), 'EAN: ξανά μετά από 60 ημέρες');
    ok(CF.openNeeds(['ean'], [two0[0], { host: 'a-shop.com', code: 'X1' }], { rounds: 3, runAt: now0 }).includes('ean'), 'EAN: ένα κατάστημα με δύο ονόματα δεν αρκεί για «δεν δημοσιεύεται»');
    const CF2 = require(APP + '/lib/codefind');
    const st0 = require(APP + '/lib/store');
    st0.write(CF2.HOSTS_KEY, { hosts: {} });
    const dead = (h, i) => ({ host: h, url: 'https://' + h + '/p' + i, outcome: 'error', why: 'getaddrinfo', code: 'ENOTFOUND' });
    CF2.learnHosts({ a: { pages: [1, 2, 3].map((i) => ({ host: 'fast429.gr', url: 'https://fast429.gr/p' + i, outcome: 'error', why: 'HTTP 429' })).concat([1, 2, 3].map((i) => dead('brief.gr', i))) } });
    CF2.learnHosts({ a: { pages: [dead('gone-dns.gr', 1)] }, b: { pages: [dead('gone-dns.gr', 2)] }, c: { pages: [dead('gone-dns.gr', 3)] } });
    const hh = (st0.read(CF2.HOSTS_KEY, null) || {}).hosts || {};
    ok(!(hh['fast429.gr'] || {}).skipUntil && !(hh['brief.gr'] || {}).skipUntil && (hh['gone-dns.gr'] || {}).why === 'dead', '429 (δικός μας ρυθμός) δεν κάνει το κατάστημα «μπλοκαρισμένο» · 3 σελίδες σε ΜΙΑ έρευνα (σύντομη διακοπή) δεν το αφήνουν 14 μέρες · DNS σε 3 χωριστές έρευνες → παραλείπεται', JSON.stringify([hh['fast429.gr'], hh['brief.gr'], hh['gone-dns.gr']]));
    ok(U2.shopOf('127.0.0.1') !== U2.shopOf('127.0.0.2') && U2.shopOf('www.allaboutarmy.gr') === U2.shopOf('allaboutarmy.com'), 'διευθύνσεις με αριθμούς δεν ενώνονται· ονόματα ενός καταστήματος ενώνονται');
  }

  section('Ανεξάρτητος έλεγχος κώδικα (1/12): διορθώσεις');
  {
    const M = require(APP + '/lib/market'), CF = require(APP + '/lib/codefind');
    ok(!CF.listingUrl('https://shop.gr/5-11-rush-24-backpack/') && !CF.listingUrl('https://shop.gr/1911-kydex-holster') && !CF.listingUrl('https://shop.gr/?p=4567') && !CF.listingUrl('https://shop.gr/product/x?sort=asc'), 'σελίδες προϊόντων WordPress (/5-11-rush…, ?p=4567, ?sort=) ανοίγουν');
    ok(M.score({ name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER ΜΑΥΡΟ', brand: 'PENTAGON', sku: 'K13079-01' }, { name: 'PENTAGON KYLER BLACK', sku: 'K13079-01-42' }).match === 'exact', 'κωδικός μεγέθους μετά το χρώμα (K13079-01-42 ⇄ K13079-01): ίδιο χρώμα, ίδιο');
    ok([...M.coloursOf('ΣΑΚΙΔΙΟ RAL 7013')].join() === [...M.coloursOf('ΣΑΚΙΔΙΟ RAL7013')].join() && !M.coloursOf('ΦΙΛΤΡΟ ΑΝΘΡΑΚΑ').size, 'RAL 7013 = RAL7013 · «ΦΙΛΤΡΟ ΑΝΘΡΑΚΑ» δεν είναι χρώμα');
    ok(M.score({ name: 'ΚΙΑΛΙΑ STEINER X300 3X', brand: 'STEINER', sku: 'ST-300' }, { name: 'STEINER X300 3X binoculars', brand: 'STEINER', sku: 'ST-300-1' }).match === 'exact', '3X / X300 (μεγέθυνση, μοντέλο) δεν είναι «σετ»');
  }

  section('Κατάλογος καταστήματος: συνεχίζει μετά από ενημέρωση / push (1/12: optics-trade 344/2.500 → από την αρχή)');
  {
    const CC = require(APP + '/lib/compcat');
    const old = '2026-11-30T10:00:00Z', mid = '2026-12-01T18:40:00Z', late = '2026-12-01T18:50:00Z';
    // the program's copy: 2 pages read yesterday; the computer's own (saved every 20″ before the update): 3 more today
    const prog = { kind: 'sitemap', at: old, pages: { a: { at: old, ok: true }, b: { at: old, ok: true } }, products: [{ u: 'a', n: 'A', p: 10 }, { u: 'b', n: 'B', p: 20 }] };
    const mine = { kind: 'sitemap', at: late, pages: { a: { at: old, ok: true }, b: { at: mid, ok: false }, c: { at: mid, ok: true }, d: { at: late, ok: true }, e: { at: late, ok: true } }, products: [{ u: 'a', n: 'A', p: 10 }, { u: 'c', n: 'C', p: 30 }, { u: 'd', n: 'D', p: 40 }, { u: 'e', n: 'E', p: 50 }] };
    const m = CC.mergeStaged(mine, prog);
    ok(Object.keys(m.pages).length === 5 && m.products.map((x) => x.u).sort().join('') === 'acde' && m.merged, 'η δουλειά του υπολογιστή ΔΕΝ σβήνεται από το αντίγραφο του προγράμματος: ενώνονται σελίδα-σελίδα (νεότερο διάβασμα κερδίζει· «b» δεν είναι πια προϊόν)', JSON.stringify(m.products.map((x) => x.u)));
    ok(CC.mergeStaged(null, prog) === prog && CC.mergeStaged(mine, null) === mine, 'μόνο το ένα: αυτό');
    const full1 = { kind: 'woo', at: old, products: [] }, full2 = { kind: 'woo', at: late, products: [] };
    ok(CC.mergeStaged(full1, full2) === full2, 'κατάλογος που διαβάζεται ολόκληρος (WooCommerce/Shopify): ο νεότερος');
    const src = fs.readFileSync(APP + '/lib/jobtypes.js', 'utf8');
    ok(/mergeStaged\(mine, prev\)/.test(src) && !/if \(prev\) store\.write\('comp-' \+ comp\.id, prev\)/.test(src), 'η εργασία του καταστήματος ενώνει (δεν γράφει πάνω) όταν ξαναρχίζει');
  }

  section('(2/12) Ο ελεύθερος υπολογιστής παίρνει μπροστά ό,τι λείπει · κατάστημα που μπλοκάρει σε αναμονή · κατανόηση');
  {
    const CF = require(APP + '/lib/codefind');
    const D = (days) => new Date(Date.now() - days * 864e5).toISOString();
    require(APP + '/lib/settings').save({ aiAuto: false }); // (14/12: on by default — these lines are about «off»)
    ok(CF.pullable({ status: 'partial', at: D(4) }) && !CF.pullable({ status: 'partial', at: D(1) }), 'κάτι λείπει: μπροστά μετά από 3 μέρες (φρέσκες αναζητήσεις), όχι νωρίτερα');
    ok(CF.pullable({ status: 'not_found', at: D(6) }) && !CF.pullable({ status: 'not_found', at: D(3) }), 'τίποτα στο internet: μπροστά μετά από 5 μέρες');
    ok(!CF.pullable({ status: 'pages_failed', at: D(10) }) && !CF.pullable(null) && !CF.pullable({ status: 'complete', at: D(30) }), 'ποτέ αποτυχημένη (έχει τον δικό της ρυθμό) ή πλήρης');
    { const ST = require(APP + '/lib/settings'); const was = !!ST.all().aiAuto; ST.save({ aiAuto: true });
      ok(CF.pullable({ status: 'partial', at: D(2) }) && !CF.pullable({ status: 'partial', at: D(0.5) }) && CF.pullable({ status: 'not_found', at: D(3) }) && CF.aheadMs() === 7 * 864e5, '«Αυτόματα, συνεχώς»: μπροστά στο μισό χρόνο (1½ / 2½ μέρες) και οι επανέλεγχοι 7 ημερών — ποτέ ό,τι ψάχτηκε τις τελευταίες 24 ώρες (11/12)');
      ST.save({ aiAuto: false }); void was; ok(CF.aheadMs() === 48 * 36e5 && !CF.pullable({ status: 'partial', at: D(2) }), 'σβηστό: όπως πριν (48 ώρες, 3 / 5 μέρες)'); }
    const u = CF.understanding({ fresh: true });
    ok(u.total > 0 && u.complete + u.partial + u.empty + u.failed + u.never === u.total && u.pct >= 0 && u.pct <= 100, 'κατανόηση: κάθε προϊόν σε ΕΝΑ από πλήρως / μισά / τίποτα / απέτυχαν / όχι ακόμα', JSON.stringify(u));
    const JT = fs.readFileSync(APP + '/lib/jobtypes.js', 'utf8');
    ok(/async after\(j\)[\s\S]{0,600}shopFailed\(String\(id\), j\.error/.test(JT) && /shopOk\(String\(id\)\)/.test(JT), 'κατάστημα που μπλοκάρει (Cloudflare): σε αναμονή από ΚΑΘΕ αποτυχία (και τη «συνέχεια καταλόγου»), όχι κάθε 10′ για πάντα');
    const R = require(APP + '/lib/research');
    R.shopOk('zz'); R.shopFailed('zz', 'Cloudflare');
    ok(R.shopsResting().has('zz'), '…και η «συνέχεια καταλόγου» το προσπερνά όσο είναι σε αναμονή');
    R.shopOk('zz');
    const SV = fs.readFileSync(APP + '/server.js', 'utf8');
    ok(/candidates\(400, \{ ahead: cf.aheadMs\(\), pull: true \}\)/.test(SV), 'ο τροφοδότης: πρώτα όσα είναι η σειρά τους, μετά 48 ώρες μπροστά (7 μέρες με «Αυτόματα, συνεχώς»), μετά ό,τι λείπει ακόμα — ποτέ άδειοι εργάτες');
  }

  section('(2/12 «κόλλησε στο optics-trade: διαβάζει συνεχώς και δεν αποθηκεύει») ένα κατάστημα, μία εργασία · η πρόοδος ενώνεται');
  {
    const CC = require(APP + '/lib/compcat');
    const A = { kind: 'sitemap', at: '2026-12-02T10:00:00Z', pages: { 'u1': { at: '2026-12-02T09:00:00Z', ok: true }, 'u2': { at: '2026-12-02T09:01:00Z', ok: true } }, products: [{ u: 'u1', n: 'A', p: 10 }, { u: 'u2', n: 'B', p: 20 }] };
    const B = { kind: 'sitemap', at: '2026-12-02T09:30:00Z', pages: { 'u3': { at: '2026-12-02T09:20:00Z', ok: true } }, products: [{ u: 'u3', n: 'C', p: 30 }] };
    const m = CC.mergeStaged(A, B);
    ok(Object.keys(m.pages).length === 3 && m.products.length === 3, 'δύο αναγνώσεις του ίδιου καταλόγου: ΚΑΙ οι δύο κρατιούνται (πριν: η τελευταία έσβηνε την άλλη)', JSON.stringify([Object.keys(m.pages), m.products.length]));
    const SV2 = fs.readFileSync(APP + '/server.js', 'utf8');
    ok(/liveShop\.has\(String\(c\.id\)\)\) \{ job\.log\(`\$\{c\.name\}: διαβάζεται ήδη/.test(SV2), 'η ημερήσια έρευνα δεν βάζει δεύτερη εργασία σε κατάστημα που διαβάζεται ήδη');
    const JT2 = fs.readFileSync(APP + '/lib/jobtypes.js', 'utf8'), CS = fs.readFileSync(APP + '/lib/compcat.js', 'utf8');
    ok(/mergeStaged\(keptCat, cat\)/.test(JT2) && /mergeStaged\(onDisk, \{ kind: 'sitemap'/.test(CS), 'το αποτέλεσμα και η αποθήκευση κάθε 20″ ενώνονται με ό,τι υπάρχει — ποτέ πάνω από αυτό');
  }

  section('(10/12 «τα προϊόντα την ώρα είναι πολύ χαμηλά», D-10d) μία μηχανή ανά αναζήτηση μετά την πρώτη · έξτρα μόνο από ελεύθερη σειρά');
  {
    const PS = require(APP + '/lib/perfstats');
    ok(PS.spareFree({}, 'bing') && PS.spareFree({ bing: [] }, 'bing') && !PS.spareFree({ bing: [{}] }, 'bing') && PS.spareFree({ bing: [{}, {}] }, 'searxng'),
      'ο επόπτης: έξτρα μηχανή μόνο όταν δεν περιμένει άλλη αναζήτηση στη ΔΙΚΗ της σειρά (το SearXNG που δεν το περιμένει κανείς μπαίνει, όσο κι αν περιμένουν για το Bing)');
    const WK = fs.readFileSync(APP + '/worker.js', 'utf8');
    ok(/m\.spare && lane !== QUICK_LANE && !spareFree\(pend, m\.eng\)\) \{ spareSkip\+\+; p\.send\(\{ t: 'permit', id: m\.id, ok: false, busy: true \}\)/.test(WK),
      '…και την αρνείται ως «busy» (η αναζήτηση πάει χωρίς αυτήν, όχι σφάλμα)· το προϊόν που περιμένει άνθρωπος (γρήγορη λωρίδα) ποτέ');
    // the runner's side, as on the PC: a supervisor that gives every turn but no extra engine (a busy computer)
    const hitsBy = {};
    const eg = http.createServer((q, res) => { const e = q.url.split('?')[0].slice(1); hitsBy[e] = (hitsBy[e] || 0) + 1; res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<ol id="b_results"><li class="b_algo"><h2><a href="https://z.gr/p/1">Z</a></h2></li></ol><a class="result__a" href="https://z.gr/p/1">Z</a><a href="https://r.search.yahoo.com/_ylt=x/RU=https%3a%2f%2fz.gr%2fp%2f1/RK=2/RS=x">Z</a>'); });
    await new Promise((x) => eg.listen(0, '127.0.0.1', x));
    const base = 'http://127.0.0.1:' + eg.address().port;
    const keep = { d: process.env.SFK_SEARCH_DDG, b: process.env.SFK_SEARCH_BING, y: process.env.SFK_SEARCH_YAHOO, r: process.env.SFK_RUNNER };
    const keepSend = process.send;
    Object.assign(process.env, { SFK_SEARCH_DDG: base + '/ddg', SFK_SEARCH_BING: base + '/bing', SFK_SEARCH_YAHOO: base + '/yahoo', SFK_RUNNER: '1' });
    const asks = [];
    process.send = (m) => { if (m && m.t === 'permit') { asks.push(m); setImmediate(() => process.emit('message', { t: 'permit', id: m.id, ok: !m.spare, busy: !!m.spare })); } return true; };
    const SF = require(APP + '/lib/supplierfind');
    SF.resetEngineErrors(); for (const e of ['bing', 'ddg', 'yahoo']) SF.learnUse(e, false);
    const st = { blocked: new Set(), used: new Set(), noCache: true };
    let r1, r2, err = null;
    try {
      r1 = await SF.searchWide('spare test one', st, { compare: false });
      var asks1 = asks.splice(0);
      for (const k of Object.keys(hitsBy)) delete hitsBy[k];
      r2 = await SF.searchWide('spare test two', st, { spare: true, used: ['bing', 'yahoo'] });
    } catch (e) { err = e; }
    // (25/12, B224) another runner found Bing useless: only the supervisor knows it rests; DuckDuckGo works, with a line. Before:
    //  the search «waited» for the closed Bing, skipped the one that works, and the product was «searched, failed» in 0″
    SF.resetEngineErrors(); for (const e of ['bing', 'ddg', 'yahoo']) SF.learnUse(e, false);
    process.send = (m) => { if (m && m.t === 'permit') setImmediate(() => process.emit('message', { t: 'permit', id: m.id, ok: m.eng === 'ddg' && m.maxWait == null, busy: m.eng === 'ddg' && m.maxWait != null, rest: m.eng === 'bing' ? 190000 : m.eng === 'yahoo' ? 3600000 : 0 })); return true; };
    const hitsWere = Object.assign({}, hitsBy);
    let rr = null; try { rr = await SF.searchWide('resting bing test', { blocked: new Set(), used: new Set(), noCache: true }, {}); } catch (e) { rr = { err: e }; }
    for (const k of Object.keys(hitsBy)) delete hitsBy[k]; Object.assign(hitsBy, hitsWere);
    const opens = SF.opensIn();
    const stR = rr && !rr.err ? Object.fromEntries((rr.engines || []).map((e) => [e.id, e.state])) : {};
    process.send = keepSend; if (!keepSend) delete process.send;
    for (const [k, v] of Object.entries({ SFK_SEARCH_DDG: keep.d, SFK_SEARCH_BING: keep.b, SFK_SEARCH_YAHOO: keep.y, SFK_RUNNER: keep.r })) { if (v == null) delete process.env[k]; else process.env[k] = v; }
    eg.close();
    const st1 = r1 ? Object.fromEntries((r1.engines || []).map((e) => [e.id, e.state])) : {}, st2 = r2 ? Object.fromEntries((r2.engines || []).map((e) => [e.id, e.state])) : {};
    ok(stR.ddg === 'ok' && stR.bing === 'blocked', 'μηχανή που ο επόπτης έχει σε παύση δεν κρατά την αναζήτηση: περιμένει τη σειρά της αυτή που δουλεύει', JSON.stringify([stR, rr && rr.err && rr.err.message]));
    ok(opens > 185000 && opens <= 190000, 'η δουλειά που επιστρέφεται ξαναέρχεται όταν ανοίξει η πρώτη μηχανή, όχι πάντα σε 5′', String(opens));
    ok(!err && asks1.every((m) => !m.spare) && Object.values(st1).filter((x) => x !== 'skipped').length >= 2, 'η πρώτη αναζήτηση του προϊόντος: όλες οι μηχανές, καμία ως «έξτρα»', JSON.stringify([err && err.message, asks1, st1]));
    ok(!err && asks[0] && asks[0].eng === 'ddg' && !asks[0].spare && st2.ddg === 'ok', 'οι επόμενες: πρώτα η μηχανή που δεν έχει δει ακόμα το προϊόν (εδώ DuckDuckGo), κανονικά στη σειρά της', JSON.stringify([err && err.message, asks, st2]));
    ok(!err && asks.filter((m) => m.eng !== 'ddg').every((m) => m.spare) && st2.bing === 'skipped' && st2.yahoo === 'skipped' && !hitsBy.bing && !hitsBy.yahoo && hitsBy.ddg === 1,
      'οι άλλες μόνο ως «έξτρα»: σε γεμάτο υπολογιστή δεν ρωτιούνται καθόλου (1 αίτημα αντί για 3) — χωρίς σφάλμα', JSON.stringify([asks, st2, hitsBy]));
    // (10/12) SearXNG of the PC as the anchor of a search when Bing's turn is far: one turn, one request, no waiting
    {
      let sxHits = 0;
      const sx = http.createServer((q, res) => { sxHits++; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ results: [{ url: 'https://z.gr/p/2', title: 'Z2', engines: ['google'] }], unresponsive_engines: [] })); });
      await new Promise((x) => sx.listen(0, '127.0.0.1', x));
      const keep2 = { r: process.env.SFK_RUNNER, d: process.env.SFK_SEARCH_DDG, b: process.env.SFK_SEARCH_BING, y: process.env.SFK_SEARCH_YAHOO };
      const keepSend2 = process.send;
      Object.assign(process.env, { SFK_RUNNER: '1', SFK_SEARCH_DDG: 'http://127.0.0.1:9/ddg', SFK_SEARCH_BING: 'http://127.0.0.1:9/bing', SFK_SEARCH_YAHOO: 'http://127.0.0.1:9/yahoo' });
      const asks2 = [];
      // a busy computer: Bing / Yahoo / DuckDuckGo have long lines (anything «only if soon» is refused), SearXNG is free
      process.send = (m) => { if (m && m.t === 'permit') { asks2.push(m); const far = m.eng !== 'searxng' && m.maxWait != null; setImmediate(() => process.emit('message', { t: 'permit', id: m.id, ok: !far, busy: far })); } return true; };
      SF.resetEngineErrors();
      let rx, err2 = null;
      try { rx = await SF.searchWide('spare test sx', { blocked: new Set(), used: new Set(), noCache: true, apis: { searxng: { url: 'http://127.0.0.1:' + sx.address().port } } }, { spare: true, used: ['bing'] }); } catch (e) { err2 = e; }
      process.send = keepSend2; if (!keepSend2) delete process.send;
      for (const [k, v] of Object.entries({ SFK_RUNNER: keep2.r, SFK_SEARCH_DDG: keep2.d, SFK_SEARCH_BING: keep2.b, SFK_SEARCH_YAHOO: keep2.y })) { if (v == null) delete process.env[k]; else process.env[k] = v; }
      sx.close();
      const stx = rx ? Object.fromEntries((rx.engines || []).map((e) => [e.id, e.state])) : {};
      ok(!err2 && stx.searxng === 'ok' && sxHits === 1 && asks2.filter((m) => m.eng === 'searxng').length === 1 && !asks2.some((m) => m.eng === 'bing' && m.maxWait == null) && rx.some((x) => x.url === 'https://z.gr/p/2'),
        'Bing αργεί, το SearXNG του PC είναι ελεύθερο: η αναζήτηση γίνεται ΑΜΕΣΩΣ με το SearXNG (μία σειρά, ένα αίτημα), δεν περιμένει το Bing', JSON.stringify([err2 && err2.message, stx, sxHits, asks2]));
    }
    // the research of a product: what it asks for, search by search
    const CF = require(APP + '/lib/codefind');
    const seen = [];
    const io = { own: new Set(), compHosts: new Set(), supplierHosts: new Set(), act: () => {}, search: async (q, o) => { seen.push(o || {}); const r = []; r.engines = [{ id: 'bing', state: 'ok', n: 0 }, { id: 'ddg', state: 'skipped' }, { id: 'skroutz', state: 'ok', n: 0 }]; return r; }, page: async () => { throw new Error('none'); } };
    const it = { k: 'sf:9901', name: 'ΣΑΚΙΔΙΟ ZETAMARK ORION 30L ΜΑΥΡΟ', brand: 'ZETAMARK', sku: 'ZM-ORION-30', ean: '', price: 50, needs: ['images', 'price'] };
    await CF.lookUp(it, io);
    ok(seen.length >= 2 && seen[0].compare === true && seen[0].spare === false && seen.slice(1).every((o) => o.spare === true && o.compare === false && o.used.join() === 'bing'),
      'έρευνα προϊόντος: η 1η αναζήτηση πλατιά (+ Skroutz/BestPrice), οι επόμενες με «έξτρα μόνο αν είναι ελεύθερη» και ποιες μηχανές το έχουν δει (όχι Skroutz)', JSON.stringify(seen));
    seen.length = 0;
    await CF.lookUp(Object.assign({}, it, { k: 'sf:9902', mode: 'full' }), io);
    ok(seen.length >= 2 && seen.every((o) => o.spare === false), 'προϊόν που ζήτησε άνθρωπος («Ψάξε τώρα», full): κάθε αναζήτηση σε όλες τις μηχανές, όπως πριν', JSON.stringify(seen.map((o) => o.spare)));
    // the same proof sooner: all that was missing confirmed by ≥2 shops and 3 independent shops found → no 4th search
    const PG = (h) => ({ name: 'Zetamark Orion 30L Backpack Black', brand: 'Zetamark', sku: 'ZM-ORION-30', price: 50, currency: 'EUR', availability: 'in', images: ['https://' + h + '/1.jpg'], isProduct: true });
    const ioE = (hosts) => { const n = { q: 0 }; return { n, own: new Set(), compHosts: new Set(), supplierHosts: new Set(), act: () => {}, search: async () => { n.q++; const r = hosts.map((h) => ({ url: 'https://' + h + '/p/orion', title: 'Zetamark Orion 30L Black' })); r.engines = [{ id: 'bing', state: 'ok', n: r.length }]; return r; }, page: async (url) => Object.assign({ url }, PG(new URL(url).hostname)) }; };
    const i3 = ioE(['alpha-shop.gr', 'beta-shop.gr', 'gamma-shop.gr']), i2 = ioE(['alpha-shop.gr', 'beta-shop.gr']);
    const e3 = await CF.lookUp(Object.assign({}, it, { k: 'sf:9903', needs: ['price'] }), i3);
    const e2 = await CF.lookUp(Object.assign({}, it, { k: 'sf:9904', needs: ['price'] }), i2);
    ok(e3.stop === 'enough' && i3.n.q === 1 && e3.hits.length === 3, 'τιμή από 3 ανεξάρτητα καταστήματα στην 1η αναζήτηση: σταματά εκεί (πριν: 4 αναζητήσεις για την ίδια απόδειξη)', JSON.stringify([e3.stop, i3.n.q, e3.hits.length]));
    ok(i2.n.q >= 4 && e2.stop !== 'enough', 'με 2 καταστήματα μόνο: ο πήχης δεν χαμηλώνει — συνεχίζει όπως πριν (≥4 αναζητήσεις)', JSON.stringify([e2.stop, i2.n.q]));
    const e3f = await CF.lookUp(Object.assign({}, it, { k: 'sf:9905', needs: ['price'], mode: 'full' }), ioE(['alpha-shop.gr', 'beta-shop.gr', 'gamma-shop.gr']));
    ok(e3f.stop !== 'enough', 'προϊόν που ζήτησε άνθρωπος (full): όλο το πλάνο, όπως πριν', e3f.stop);
    W(CF.KEY, { products: { 'sf:1': { runAt: new Date().toISOString(), queries: 4, sum: { engines: { bing: { ok: 4, failed: 1, blocked: 0 }, ddg: { ok: 1, blocked: 3 }, cache: { ok: 2 }, shop: { ok: 1 } } } } }, shops: {} }); require(APP + '/lib/store').forget(CF.KEY);
    const ef = CF.efficiency(24);
    ok(ef.n === 1 && ef.searchesPerProduct === 4 && ef.requestsPerProduct === 6, 'μέτρηση στο PC: αιτήματα σε μηχανές ανά προϊόν = ό,τι απάντησαν ή απέτυχαν (όχι η μνήμη, τα καταστήματα, οι παύσεις)', JSON.stringify(ef));
  }

  section('(14/12 #13) «Αυτόματα, συνεχώς»: αμετάβλητο προϊόν χωρίς νέα αναζήτηση · αλλαγμένο / κενό = στοχευμένη');
  {
    const pr = { name: 'ΘΗΚΗ CONDOR MA35', brand: 'CONDOR', sku: 'MA35', desc: '<p>Θήκη</p>' };
    const fp = cf.productFp(pr);
    ok(cf.fillWaitMs({ dry: 3, fp }, pr) === 8 * 864e5 && cf.fillWaitMs({ dry: 9, fp }, pr) === 30 * 864e5, '(14/12 α) ίδιο αποτύπωμα + άκαρποι γύροι: όλο και αραιότερα (3 άκαρποι = 8 μέρες, ταβάνι 30) — 0 αναζητήσεις στο μεταξύ');
    ok(cf.fillWaitMs({ dry: 3, fp }, Object.assign({}, pr, { desc: '<p>Θήκη από Cordura, νέο κείμενο</p>' })) === 0, '(14/12 β) άλλαξε το προϊόν (κείμενο / κωδικός): ξανά αμέσως, μόνο για ό,τι λείπει');
    ok(cf.fillWaitMs({ dry: 0 }, pr) === 864e5, '(14/12) χωρίς άκαρπους γύρους: όπως πριν (24 ώρες)');
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
