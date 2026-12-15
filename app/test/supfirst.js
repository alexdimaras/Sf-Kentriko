'use strict';
// SF Κέντρο — (14/12 ιδιοκτήτης) «θα κοιτάει τις πληροφορίες από τους αντιπροσώπους … μετά, άμα δεν τα έχει βρει, θα
// κοιτάει σε άλλα site, θα τα συγκρίνει» και «για τις τιμές ειδικά πρέπει να είναι ελληνικές». Η σειρά της έρευνας
// (αντιπρόσωπος → κατάλογοι ανταγωνιστών → καταστήματα της μάρκας → μηχανές), η τιμή μόνο από ελληνικά καταστήματα και
// ο ξανά-έλεγχος όσων είναι ήδη στην Έγκριση. Τίποτα δεν βγαίνει στο internet.
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-supfirst-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
const now = new Date().toISOString();
const gtin = (base) => { const d = String(base).padStart(12, '0').slice(0, 12); let t = 0; for (let i = 0; i < 12; i++) t += Number(d[11 - i]) * (i % 2 === 0 ? 3 : 1); return d + ((10 - (t % 10)) % 10); };
const E1 = gtin('521000111222');
const store = require(APP + '/lib/store');
const W = (n, v) => { store.flushSoon(); fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v)); store.forget(n); };

(async () => {
  W('settings', { firstRunDone: true });
  W('competitors', []);
  const prod = { id: 1, type: 'simple', name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L OLIVE', brand: 'MIL-TEC', sku: '', ean: E1, price: 79.9, inStock: true, images: [], status: 'publish', attrs: [], cats: [], catNames: [], variations: [] };
  W('catalog-sf', { syncedAt: now, source: 'api', products: [prod, { id: 2, type: 'simple', name: 'ΚΑΠΕΛΟ MIL-TEC BOONIE ΜΑΥΡΟ', brand: 'MIL-TEC', sku: 'MT-BOON-1', price: 15, inStock: true, images: [], status: 'publish', attrs: [], cats: [], catNames: [], variations: [] }], categories: [] });
  W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [] });
  W('suppliers', [{ id: 's1', name: 'Tactical Imports ΑΕ', brands: ['MIL-TEC'], keywords: [], website: 'https://www.tactical-imports.gr', priceMode: 'retail', markup: 80, discount: 35, active: true, catalogMode: 'none', createdAt: now }]);
  W('pricelist-s1', { importedAt: now, fileName: 'list.csv', priceKind: 'cost', vatIncluded: false, items: [
    { key: 'c:14002201', code: '14002201', ean: E1, name: 'MIL-TEC ASSAULT PACK LARGE 36L OLIVE', brand: 'MIL-TEC', price: 41, images: ['https://www.tactical-imports.gr/img/14002201-1.jpg', 'https://www.tactical-imports.gr/img/14002201-2.jpg'], url: '', color: 'OLIVE', size: '', group: '', stock: '5', category: '', desc: '' },
  ] });
  const U = require(APP + '/lib/util');
  const market = require(APP + '/lib/market');
  const cf = require(APP + '/lib/codefind');
  const JT = require(APP + '/lib/jobtypes');

  section('Ελληνικό κατάστημα: μόνο αυτό δίνει τιμή');
  {
    const yes = [['army-market.gr', ''], ['www.tacticalshop.gr', 'X'], ['tactical.com', 'ΣΑΚΙΔΙΟ MIL-TEC 36L'], ['b2b.importer.com', 'X', 'supplier']];
    const no = [['shop.de', 'Rucksack'], ['tactical.cy', 'ΣΑΚΙΔΙΟ'], ['tactical.com', 'MIL-TEC ASSAULT PACK'], ['importer.de', 'X', 'supplier'], ['amazon.co.uk', 'ΣΑΚΙΔΙΟ']];
    ok(yes.every(([h, n, c]) => U.greekShop(h, n, c)), '.gr, ελληνικός τίτλος σε .com, αντιπρόσωπός μας: ελληνικά', JSON.stringify(yes.filter(([h, n, c]) => !U.greekShop(h, n, c))));
    ok(!no.some(([h, n, c]) => U.greekShop(h, n, c)), 'Γερμανία, Κύπρος, αγγλικός τίτλος σε .com, αντιπρόσωπος σε .de: όχι ελληνικά', JSON.stringify(no.filter(([h, n, c]) => U.greekShop(h, n, c))));
  }

  section('Τιμές αγοράς: κατάστημα εξωτερικού δεν μετράει ποτέ (ούτε ζητά έγκριση)');
  {
    const offer = (host, price, extra) => Object.assign(market.webOffer({ host, url: 'https://' + host + '/p', name: 'MIL-TEC ASSAULT PACK 36L OLIVE', price, avail: 'in', how: 'ean', match: 'exact', at: now }, now), extra || {});
    const list = [offer('shop-a.gr', 75), offer('shop-b.gr', 77), offer('rucksack.de', 50), offer('army.cy', 52, { country: 'GR' }), offer('new-abroad.com', 49, { pendingShop: true })];
    market.stats(list, { ours: 79.9 });
    const f = (h) => list.find((c) => c.shop === h);
    ok(f('shop-a.gr').used && f('shop-b.gr').used, 'τα ελληνικά καταστήματα μετράνε', JSON.stringify(list.map((c) => [c.shop, c.flag])));
    ok(f('rucksack.de').flag === 'foreign' && !f('rucksack.de').used, 'γερμανικό κατάστημα σε ευρώ: «εξωτερικού», δεν μετράει', f('rucksack.de').flag);
    ok(f('army.cy').flag === 'foreign', 'παλιό αποτέλεσμα που έλεγε το .cy «ελληνικό»: κρίνεται ξανά με τον νέο κανόνα → δεν μετράει', f('army.cy').flag);
    ok(f('new-abroad.com').flag === 'foreign', 'νέο κατάστημα εξωτερικού: δεν ζητά «έγκριση καταστήματος» — η τιμή του δεν θα μετρούσε ποτέ', f('new-abroad.com').flag);
    ok(market.priceRole(f('rucksack.de')).counts === false && /εξωτερικού/.test(market.priceRole(f('rucksack.de')).why), 'η οθόνη λέει γιατί: «κατάστημα εξωτερικού»');
    ok(market.LOGIC_VERSION >= 9, 'νέα λογική τιμών → όλα τα αποτελέσματα ξαναϋπολογίζονται στην εκκίνηση (ό,τι είναι στην Έγκριση ελέγχεται ξανά)', market.LOGIC_VERSION);
  }

  section('Έρευνα: η τιμή «βρέθηκε» μόνο από ελληνικά καταστήματα');
  {
    const h = (host, price, name) => ({ host, price, name: name || 'MIL-TEC ASSAULT PACK', avail: 'in', at: now, cls: 'shop', match: 'exact', how: 'words' });
    ok(cf.openNeeds(['price'], [h('rucksack.de', 50), h('bags.it', 51)]).includes('price'), 'δύο καταστήματα εξωτερικού με τιμή: η τιμή μένει «λείπει» — η έρευνα συνεχίζει σε ελληνικά');
    ok(!cf.openNeeds(['price'], [h('shop-a.gr', 75), h('shop-b.gr', 77)]).length, 'δύο ελληνικά: η τιμή βρέθηκε');
  }

  section('Ο αντιπρόσωπος πρώτα: ο τιμοκατάλογός του, χωρίς καμία αναζήτηση');
  {
    await cf.buildSupplierIndex();
    const catalog = require(APP + '/lib/catalog');
    const p = catalog.byId('sf').get(1);
    const s0 = cf.supplierOf('sf:1', p);
    ok(s0.sup && s0.sup.length === 1 && s0.sup[0].ean === E1 && /EAN/.test(s0.sup[0].how) && s0.sup[0].host === 'tactical-imports.gr', 'ο τιμοκατάλογος του αντιπροσώπου ταιριάζει με το προϊόν μας (ίδια αντιστοίχιση με Αντιπρόσωποι → σύγκριση)', JSON.stringify(s0));
    ok(s0.supSites && s0.supSites[0] === 'tactical-imports.gr', 'το site του αντιπροσώπου της μάρκας ψάχνεται πρώτο', JSON.stringify(s0.supSites));
    const items = cf.itemsFor(['sf:1']);
    ok(items[0] && items[0].sup && items[0].supSites, 'ο υπολογιστής παίρνει μαζί με το προϊόν ό,τι ξέρει ο αντιπρόσωπος');

    const order = [];
    const io = {
      own: new Set(['specialforces.gr']),
      supplierHosts: new Set(),
      shopSearch: async (host, q) => { order.push('shop:' + host); return { kind: 'woo', list: [] }; },
      search: async (q) => { order.push('engine:' + q); const r = []; r.engines = [{ id: 'ddg', state: 'ok', n: 0 }]; return r; },
      page: async (url) => { order.push('page:' + url); throw new Error('404'); },
    };
    // our code / EAN / photos are missing, the price is known from the catalogs: the supplier's list is enough
    const it = Object.assign({}, items[0], { needs: ['sku', 'images'], shops: ['other-shop.gr'] });
    const r = await cf.lookUp(it, io);
    const sh = r.hits.find((x) => x.cls === 'supplier');
    ok(sh && sh.how === 'ean' && sh.code === '14002201' && sh.ean === E1 && sh.images.length === 2 && sh.price === 0, 'ίδιο προϊόν από τον τιμοκατάλογο (EAN): κωδικός, EAN, φωτογραφίες — καμία τιμή (η τιμή του αντιπροσώπου δεν είναι τιμή αγοράς)', JSON.stringify(sh));
    ok(r.stop === 'supplier' && !order.some((x) => /^engine:/.test(x)) && !order.includes('shop:other-shop.gr'), 'ο αντιπρόσωπος έδωσε όσα έλειπαν: καμία μηχανή, κανένα άλλο κατάστημα', JSON.stringify([r.stop, order]));
    ok(r.status === 'complete' && !r.needsLeft.length, '«ολοκληρώθηκε» με τον λόγο του αντιπροσώπου', JSON.stringify([r.status, r.needsLeft]));
    ok(/αντιπρόσωπος/.test(cf.STOP_LABEL.supplier), 'ο λόγος που σταμάτησε λέγεται στην οθόνη');
    const clean = JT.cleanResearch(r);
    ok(clean.hits.some((x) => x.cls === 'supplier' && x.how === 'ean' && x.finalDecision && x.finalDecision.source === 'supplier-list'), 'φτάνει στο κεντρικό όπως είναι (πηγή: τιμοκατάλογος αντιπροσώπου)', JSON.stringify(clean.hits[0]));

    // the price is missing too: the supplier first, then the others — and they compare
    order.length = 0;
    const r2 = await cf.lookUp(Object.assign({}, it, { k: 'sf:1b', needs: ['sku', 'images', 'price'] }), io);
    const iSup = order.indexOf('shop:tactical-imports.gr'), iShop = order.indexOf('shop:other-shop.gr'), iEng = order.findIndex((x) => /^engine:/.test(x));
    ok(r2.hits[0] && r2.hits[0].cls === 'supplier' && iSup >= 0 && iShop > iSup && iEng > iShop, 'λείπει και η τιμή: πρώτα ο αντιπρόσωπος (λίστα, site του), μετά τα καταστήματα της μάρκας, μετά οι μηχανές', JSON.stringify(order.slice(0, 6)));
    ok(r2.needsLeft.includes('price') && !r2.needsLeft.includes('sku'), 'ό,τι έδωσε ο αντιπρόσωπος δεν ξαναψάχνεται· η τιμή ψάχνεται σε ελληνικά καταστήματα', JSON.stringify(r2.needsLeft));

    // their title says another colour: nothing is taken from the list
    const r3 = await cf.lookUp(Object.assign({}, it, { k: 'sf:1c', name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L ΜΑΥΡΟ' }), io);
    ok(!r3.hits.some((x) => x.fromList), 'άλλο χρώμα στον τιμοκατάλογο: δεν παίρνει τίποτα από εκεί', JSON.stringify(r3.hits));

    // the supplier's PAGE of it wins over its list line (photos, availability)
    const PG = 'https://www.tactical-imports.gr/p/14002201';
    const io4 = Object.assign({}, io, { page: async (url) => ({ url, name: 'MIL-TEC ASSAULT PACK LARGE 36L OLIVE', brand: 'MIL-TEC', sku: '14002201', ean: E1, price: 0, availability: 'in', images: ['https://www.tactical-imports.gr/img/a.jpg', 'https://www.tactical-imports.gr/img/b.jpg', 'https://www.tactical-imports.gr/img/c.jpg'], isProduct: true }) });
    const it4 = Object.assign({}, it, { k: 'sf:1d', needs: ['sku', 'images', 'price'], sup: it.sup.map((x) => Object.assign({}, x, { url: PG })) });
    const r4 = await cf.lookUp(it4, io4);
    const sp = r4.hits.filter((x) => x.cls === 'supplier');
    ok(sp.length === 1 && !sp[0].fromList && sp[0].images.length === 3 && sp[0].url === PG, 'η σελίδα του αντιπροσώπου αντικαθιστά τη γραμμή του τιμοκαταλόγου (ένας αντιπρόσωπος = μία πηγή)', JSON.stringify(sp.map((x) => [x.url, x.images.length, !!x.fromList])));
  }

  section('Έγκριση: ο κωδικός του αντιπροσώπου μετράει ως «αντιπρόσωπος» (κανόνας 6)');
  {
    const fixes = require(APP + '/lib/fixes');
    const r = await cf.lookUp(Object.assign({}, cf.itemsFor(['sf:1'])[0], { needs: ['sku', 'images'] }), { own: new Set(), shopSearch: async () => ({ kind: 'none', list: [] }), search: async () => { const x = []; x.engines = [{ id: 'ddg', state: 'ok', n: 0 }]; return x; }, page: async () => { throw new Error('404'); } });
    cf.save({ 'sf:1': JT.cleanResearch(r) });
    store.flushSoon();
    fixes.invalidate();
    const items = fixes.compute().items;
    const sku = items.find((x) => x.site === 'sf' && x.pid === 1 && x.field === 'sku');
    ok(sku && /14002201/.test(JSON.stringify(sku.to)) && /αντιπρόσωπος/.test(JSON.stringify(sku)), 'πρόταση κωδικού 14002201 με πηγή «αντιπρόσωπος»', JSON.stringify(sku || items.map((x) => [x.pid, x.field])).slice(0, 600));
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
