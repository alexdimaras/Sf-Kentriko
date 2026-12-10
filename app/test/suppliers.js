'use strict';
// SF Κέντρο — Αντιπρόσωποι από άκρη σε άκρη (11/12, «αντιπρόσωποι δεν δουλεύουν, δες το καλά»): ποια μάρκα έχει
// αντιπρόσωπο όπως κι αν γράφεται, η αυτόματη αναζήτηση αντιπροσώπων με τις ίδιες μηχανές με την έρευνα προϊόντων
// (μία μηχανή που δεν συνδέεται δεν χάνει την ερώτηση· καμία απάντηση ≠ «δεν βρέθηκε τίποτα» για έναν μήνα), και οι
// τίτλοι νέων προϊόντων από τιμοκατάλογο. Τίποτα δεν βγαίνει στο internet: μηχανές και site αντιπροσώπου είναι τοπικοί.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-suppliers-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
process.env.SFK_ALLOW_PRIVATE = '1';
process.env.SFK_SEARCH_GAP_MS = '5';
process.env.SFK_COMPARE = '0';
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
const now = new Date().toISOString();
const store = require(APP + '/lib/store');
const W = (n, v) => { store.flushSoon(); fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v)); store.forget(n); };
const prod = (id, name, brand, extra) => Object.assign({ id, name, brand, sku: 'SK' + id, price: 20, regular: 20, type: 'simple', status: 'publish', inStock: true, cats: [], images: [] }, extra || {});
const cat = (products) => ({ syncedAt: now, source: 'api', products, categories: [], info: {}, lastFullAt: now, engine: 2, mode: 'full' });

(async () => {
  W('catalog-sf', cat([
    prod(1, 'ΣΑΚΙΔΙΟ MILTEC ASSAULT 36L', 'MILTEC'), prod(2, 'ΚΑΠΕΛΟ MIL-TEC BOONIE', 'MIL-TEC'), prod(3, 'ΠΑΝΤΕΛΟΝΙ MIL TEC BDU', 'Mil Tec'),
    prod(4, 'ΜΑΧΑΙΡΙ ZETAKNIFE ONE', 'ZETAKNIFE'), prod(5, 'ΜΑΧΑΙΡΙ ZETAKNIFE TWO', 'ZETAKNIFE'),
  ]));
  W('catalog-st', cat([]));
  W('competitors', []);
  W('suppliers', [{ id: 's1', name: 'Tactical Imports ΑΕ', brands: ['MIL-TEC'], keywords: [], priceMode: 'retail', markup: 80, discount: 35, active: true, catalogMode: 'none', createdAt: now }]);
  W('settings', { firstRunDone: true });
  const catalog = require(APP + '/lib/catalog');
  const S = require(APP + '/lib/suppliers');
  const SF = require(APP + '/lib/supplierfind');

  section('Μάρκα με αντιπρόσωπο, όπως κι αν γράφεται');
  {
    const free = S.unassigned(catalog.brandsList());
    ok(!free.some((b) => /MIL/i.test(b.name)), '«MILTEC», «Mil Tec» δεν φαίνονται «χωρίς αντιπρόσωπο» όταν ο αντιπρόσωπος έχει «MIL-TEC»', JSON.stringify(free));
    ok(free.length === 1 && free[0].name === 'ZETAKNIFE' && free[0].sf === 2, 'μόνο η μάρκα που πράγματι δεν έχει αντιπρόσωπο, με τα προϊόντα της', JSON.stringify(free));
    ok(S.ofBrand('Miltec') && S.ofBrand('Miltec').id === 's1' && !S.ofBrand('ZETAKNIFE'), 'ο αντιπρόσωπος μιας μάρκας με άλλη γραφή');
    const targets = SF.targets();
    ok(targets.length === 1 && targets[0].brand === 'ZETAKNIFE', 'η αυτόματη αναζήτηση ψάχνει μόνο τη μάρκα χωρίς αντιπρόσωπο', JSON.stringify(targets.map((t) => t.brand)));
  }

  section('Αυτόματη αναζήτηση αντιπροσώπων: καμία απάντηση ≠ «δεν βρέθηκε»');
  {
    const dead = async () => { const r = []; r.engines = [{ id: 'bing', state: 'error', kind: 'network' }, { id: 'ddg', state: 'blocked' }]; return r; };
    const r = await SF.run(null, { limit: 5, search: dead });
    const d = SF.view();
    ok(r.searched === 0 && r.blocked && /Καμία μηχανή/.test(r.blocked.msg), 'καμία μηχανή δεν απάντησε: σταματά και το λέει', JSON.stringify(r));
    ok(!d.rows.length && d.waiting.length === 1, 'η μάρκα μένει «περιμένει αναζήτηση» — δεν γράφεται «χωρίς αποτέλεσμα» για έναν μήνα', JSON.stringify(d));
  }

  section('Αυτόματη αναζήτηση: μία μηχανή κάτω, η άλλη απαντά (πραγματικές μηχανές, τοπικά)');
  {
    // the distributor's site: Woo brands endpoint absent, a plain home page that names the brand and the trade
    const site = http.createServer((q, res) => {
      if (q.url === '/' || q.url.startsWith('/?')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<html><head><title>Zeta Διανομή ΑΕ — Αποκλειστικός αντιπρόσωπος</title></head><body><h1>Zeta Διανομή</h1><p>Εισαγωγέας και διανομέας ZETAKNIFE στην Ελλάδα. Χονδρική.</p><a href="/brand/zetaknife">ZETAKNIFE</a> τηλ. 210 1234567 info@zeta-dist.example</body></html>'); return; }
      res.writeHead(404); res.end('');
    });
    await new Promise((x) => site.listen(0, '127.0.0.1', x));
    const siteUrl = 'http://127.0.0.1:' + site.address().port + '/';
    let bingAsked = 0;
    const eng = http.createServer((q, res) => {
      if (q.url.startsWith('/bing')) {
        bingAsked++;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<html><body><ol id="b_results"><li class="b_algo"><h2><a href="${siteUrl}">Zeta Διανομή — αντιπρόσωπος ZETAKNIFE</a></h2><p>Αποκλειστικός εισαγωγέας και διανομέας ZETAKNIFE στην Ελλάδα, χονδρική.</p></li></ol></body></html>`);
        return;
      }
      res.writeHead(404); res.end('');
    });
    await new Promise((x) => eng.listen(0, '127.0.0.1', x));
    const base = 'http://127.0.0.1:' + eng.address().port;
    Object.assign(process.env, { SFK_SEARCH_DDG: 'http://127.0.0.1:9/ddg', SFK_SEARCH_BING: base + '/bing', SFK_SEARCH_YAHOO: 'http://127.0.0.1:9/yahoo' });
    SF.resetEngineErrors(); SF.qreset();
    let r, err = null;
    try { r = await SF.run(null, { limit: 5 }); } catch (e) { err = e; }
    const v = SF.view();
    const row = v.rows.find((x) => x.brand === 'ZETAKNIFE');
    ok(!err && bingAsked >= 1, 'το DuckDuckGo δεν συνδέεται: ρωτήθηκε το Bing (πριν: η ερώτηση χανόταν)', JSON.stringify([err && err.message, bingAsked]));
    ok(row && row.status === 'found' && row.candidates[0].host === '127.0.0.1', 'βρέθηκε ο αντιπρόσωπος για έγκριση', JSON.stringify([r, row && row.status, row && row.candidates.map((c) => [c.host, c.score, c.kind, c.why])]));
    // approve → supplier with the brand; the brand is then no question any more
    const a = SF.approve(row.key, row.candidates[0].host);
    ok(a.supplier && a.supplier.brands.includes('ZETAKNIFE') && S.ofBrand('zetaknife'), 'Έγκριση: νέος αντιπρόσωπος με τη μάρκα', JSON.stringify(a));
    ok(!S.unassigned(catalog.brandsList()).length && !SF.targets().length, 'μετά την έγκριση δεν μένει μάρκα χωρίς αντιπρόσωπο');
    site.close(); eng.close();
    for (const k of ['SFK_SEARCH_DDG', 'SFK_SEARCH_BING', 'SFK_SEARCH_YAHOO']) delete process.env[k];
  }

  section('Μάρκα που πήρε αντιπρόσωπο με το χέρι μετά την αναζήτηση');
  {
    W('catalog-sf', cat(catalog.load('sf').products.concat([prod(6, 'ΦΑΚΟΣ LUMAX P1', 'LUMAX')])));
    S.resetIndex();
    await SF.run(null, { limit: 5, search: async () => { const r = [{ url: 'https://lumax-shop.example/p', title: 'LUMAX', snippet: '' }]; r.engines = [{ id: 'bing', state: 'ok', n: 1 }]; return r; } });
    ok(SF.view().rows.some((x) => x.brand === 'LUMAX'), 'η μάρκα αναζητήθηκε');
    S.save({ name: 'Lumax Hellas', brands: ['Lumax'] });
    ok(!SF.view().rows.some((x) => x.brand === 'LUMAX' && x.status !== 'approved'), 'όταν της δοθεί αντιπρόσωπος με το χέρι, φεύγει από τις προτάσεις', JSON.stringify(SF.view().rows.map((x) => [x.brand, x.status])));
  }

  section('Νέα προϊόντα από τιμοκατάλογο: ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ, ποτέ οι ίδιες λέξεις δύο φορές');
  {
    const D = require(APP + '/lib/drafts');
    ok(D.guessType('ΜΠΛΟΥΖΑ MIL-TEC BLACK ASSAULT FIELD SHIRT', '') === 'ΜΠΛΟΥΖΑ', 'ελληνικός τίτλος: το είδος από τη δική του πρώτη λέξη (ΜΠΛΟΥΖΑ), όχι από το «shirt»', D.guessType('ΜΠΛΟΥΖΑ MIL-TEC BLACK ASSAULT FIELD SHIRT', ''));
    ok(D.guessType('ΣΑΚΟΣ COMBAT DUFFLE BAG 98LT', '') === 'ΣΑΚΟΣ', '«ΣΑΚΟΣ … BAG» = ΣΑΚΟΣ', D.guessType('ΣΑΚΟΣ COMBAT DUFFLE BAG 98LT', ''));
    ok(D.guessType('12ΒΟΛΑ FEDERAL F130', '') === 'ΦΥΣΙΓΓΙΑ' && D.guessType('Nitecore P20 Flashlight', '') === 'ΦΑΚΟΣ', 'τα υπόλοιπα όπως πριν (12ΒΟΛΑ, αγγλικοί τίτλοι)');
    const PL = require(APP + '/lib/pricelist');
    W('pricelist-s1', { supplierId: 's1', importedAt: now, fileName: 'x.csv', priceKind: 'cost', vatIncluded: false, items: [
      { key: 'n:1', code: 'NEW-1', name: 'ΣΑΚΙΔΙΟ ΝΕΟ ΜΟΝΤΕΛΟ', price: 20, size: '', color: '', images: [] },
      { key: 'n:2', code: '13846001', name: 'ΣΑΚΟΣ COMBAT DUFFLE BAG 98LT OD - MIL-TEC', price: 10, size: '', color: '', images: [] },
      { key: 'n:3', code: 'P-9', name: 'ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ', price: 10, size: '', color: '', images: [] },
    ] });
    if (PL.rawItems('s1').length !== 3) console.log('  (rawItems:', JSON.stringify(PL.rawItems('s1')).slice(0, 300), ')');
    const ds = D.fromPricelist('s1', ['n:1', 'n:2', 'n:3']);
    const titles = ds.map((d) => d.title);
    ok(titles.includes('ΣΑΚΙΔΙΟ MIL-TEC ΝΕΟ ΜΟΝΤΕΛΟ'), '«ΣΑΚΙΔΙΟ ΝΕΟ ΜΟΝΤΕΛΟ» → «ΣΑΚΙΔΙΟ MIL-TEC ΝΕΟ ΜΟΝΤΕΛΟ» (πριν: «ΣΑΚΙΔΙΟ ΝΕΟ ΜΟΝΤΕΛΟ MIL-TEC ΣΑΚΙΔΙΟ ΝΕΟ ΜΟΝΤΕΛΟ»)', JSON.stringify(titles));
    ok(titles.includes('ΣΑΚΟΣ MIL-TEC COMBAT DUFFLE BAG 98LT OD'), 'χωρίς «-» που περίσσεψε από τη μάρκα στο τέλος, είδος ΣΑΚΟΣ (όχι ΤΣΑΝΤΑ)', JSON.stringify(titles));
    ok(titles.includes('ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ MIL-TEC'), '«ΣΑΚΙΔΙΟ ΠΛΑΤΗΣ» μένει ένα είδος (γενική)', JSON.stringify(titles));
  }

  section('Τιμοκατάλογος από το site του αντιπροσώπου που δεν είναι WooCommerce / Shopify (PrestaShop, χάρτης του site)');
  {
    const page = (n, ref, price, q) => `<html><head><title>${n}</title><meta property="og:title" content="${n}"></head><body><section id="product-details" data-product="${JSON.stringify({ id_product: 1, name: n, reference: ref, price_amount: price, quantity: q, manufacturer_name: 'Zetaknife', availability: q > 0 ? 'available' : 'unavailable' }).replace(/"/g, '&quot;')}"></section><p>prestashop</p></body></html>`;
    const P = { '/el/maxairia/101-zetaknife-one-black.html': page('ZETAKNIFE ONE BLACK', 'ZK-101', 49.9, 4), '/el/maxairia/102-zetaknife-two-green.html': page('ZETAKNIFE TWO GREEN', 'ZK-102', 59.9, 0), '/el/maxairia/103-zetaknife-three-sand.html': page('ZETAKNIFE THREE SAND', 'ZK-103', 69.9, 2) };
    const srv = http.createServer((q, res) => {
      const u = q.url.split('?')[0];
      if (u === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + Object.keys(P).map((k) => `<url><loc>http://127.0.0.1:${srv.address().port}${k}</loc></url>`).join('') + `<url><loc>http://127.0.0.1:${srv.address().port}/el/content/4-about-us</loc></url></urlset>`); return; }
      if (P[u]) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(P[u]); return; }
      if (u === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<html><head><meta name="generator" content="PrestaShop"></head><body>shop</body></html>'); return; }
      res.writeHead(404); res.end('');
    });
    await new Promise((x) => srv.listen(0, '127.0.0.1', x));
    const site = 'http://127.0.0.1:' + srv.address().port;
    const sup = S.save({ name: 'Zeta PS', website: site, brands: ['ZETAKNIFE'], catalogMode: 'public', autoRefresh: true }).supplier;
    const PL = require(APP + '/lib/pricelist');
    let r, err = null;
    try { r = await PL.refresh(sup.id, null); } catch (e) { err = e; }
    const items = PL.rawItems(sup.id);
    ok(!err && r && r.items === 3, 'ο κατάλογος διαβάστηκε από τον χάρτη του site (πριν: «δεν διαβάζεται αυτόματα»)', JSON.stringify([err && err.message, r]));
    const one = items.find((i) => i.code === 'ZK-101'), two = items.find((i) => i.code === 'ZK-102');
    ok(one && one.price === 49.9 && one.brand === 'Zetaknife' && one.stock === 'ναι' && two && two.stock === 'όχι', 'κωδικός, τιμή, μάρκα και διαθεσιμότητα από τα δεδομένα της σελίδας (PrestaShop)', JSON.stringify(items.map((i) => [i.code, i.price, i.brand, i.stock])));
    ok(S.get(sup.id).catalogKind === 'sitemap', 'θυμάται τον τρόπο ανάγνωσης για την επόμενη φορά');
    srv.close();
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  store.flushSoon && store.flushSoon();
  setTimeout(() => process.exit(fails ? 1 : 0), 300);
})().catch((e) => { console.log('  FAIL σφάλμα: ' + (e && e.stack)); process.exit(1); });
