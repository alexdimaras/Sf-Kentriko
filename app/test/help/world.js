'use strict';
// The small world of the screen tests (test/ui.js, test/buttons.js).
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..', '..');
// a small world: the real products of the fixture on SpecialForces, 15 of them on the second site with other prices,
// two competitors and one supplier (nothing leaves this computer: every address is .example)
function seed(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const catalog = require(path.join(APP, 'lib/catalog.js'));
  const now = new Date().toISOString();
  const W = (n, v) => fs.writeFileSync(path.join(dir, n + '.json'), JSON.stringify(v));
  const real = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'sf-miltec-products.json'), 'utf8')).map((p) => catalog.fromStoreApi(p));
  const cats = new Map();
  for (const p of real) (p.cats || []).forEach((id, i) => cats.set(id, { id, name: (p.catNames || [])[i] || 'Κατηγορία ' + id, slug: 'c' + id, parent: 0, count: 1, url: '' }));
  const st = real.slice(0, 15).map((p) => { const v = Math.round((p.regular || 30) * 1.07 * 100) / 100; return Object.assign({}, p, { id: p.id + 900000, regular: v, price: v }); });
  const cat = (products) => ({ syncedAt: now, source: 'api', products, categories: [...cats.values()], info: { seo: 'yoast' }, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full', withVariations: true });
  W('catalog-sf', cat(real)); W('catalog-st', cat(st));
  W('competitors', [{ id: 'cA', name: 'shop-a', url: 'https://shop-a.example', kind: 'woo', enabled: true }, { id: 'cB', name: 'shop-b', url: 'https://shop-b.example', kind: 'woo', enabled: true }]);
  const comp = (id, f) => W('comp-' + id, { kind: 'woo', at: now, products: real.slice(0, 20).map((p, i) => ({ id: i, s: p.sku || '', u: `https://${id}.example/p/${i}`, pm: 0, r: 0, st: true, i: '', c: 'EUR', n: p.name, b: p.brand || 'MIL-TEC', p: Math.round((p.regular || 30) * f * 100) / 100 })) });
  comp('cA', 0.95); comp('cB', 1.04);
  W('competitors-meta', { seed: 99 });
  W('suppliers', [{ id: 's1', name: 'Tactical Imports ΑΕ', brands: ['MIL-TEC'], keywords: [], priceMode: 'retail', markup: 80, discount: 35, active: true, catalogMode: 'none', autoRefresh: false, createdAt: now }]);
  W('settings', { firstRunDone: true });
  return real.length;
}
module.exports = { seed };
