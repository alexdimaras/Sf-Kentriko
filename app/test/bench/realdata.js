'use strict';
// SF Κέντρο — the REAL public catalogs of both shops, loaded into a temporary data folder for a measurement.
// The folder is what `curl …/wp-json/wc/store/v1/products?per_page=100&page=N` (and …/products/categories, …/brands)
// saved: <dir>/specialforces-p-N.json, specialforces-categories-N.json, stratiotikaeidi-p-N.json, …
// Nothing is written anywhere but a temporary folder; nothing is asked from the shops.
//   const R = require('./realdata'); const { sf, st } = R.load(dir);   (call BEFORE requiring any lib that reads the store)
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..', '..');
const SITES = { sf: 'specialforces', st: 'stratiotikaeidi' };

function pages(dir, prefix) {
  return fs.readdirSync(dir).filter((n) => n.startsWith(prefix) && n.endsWith('.json')).sort((a, b) => Number(a.match(/(\d+)\.json$/)[1]) - Number(b.match(/(\d+)\.json$/)[1]))
    .flatMap((n) => { try { const v = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); return Array.isArray(v) ? v : []; } catch (_) { return []; } });
}

function load(dir) {
  if (!dir || !fs.existsSync(dir)) throw new Error('Δεν βρέθηκε ο φάκελος με τους πραγματικούς καταλόγους: ' + dir);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-real-'));
  process.env.SFK_DATA = path.join(tmp, 'data'); process.env.APPDATA = path.join(tmp, 'cfg');
  fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
  const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
  const store = require(APP + '/lib/store'); store.init();
  const catalog = require(APP + '/lib/catalog');
  const U = require(APP + '/lib/util');
  const out = {};
  for (const [site, prefix] of Object.entries(SITES)) {
    const raw = pages(dir, prefix + '-p-');
    const cats = pages(dir, prefix + '-categories-');
    const products = raw.map((p) => catalog.fromStoreApi(p));
    W('catalog-' + site, { syncedAt: raw.length ? new Date().toISOString() : null, source: 'api', products, categories: cats.map((c) => ({ id: c.id, name: U.decodeEntities(c.name || ''), slug: c.slug || '', parent: c.parent || 0, count: c.count || 0 })) });
    out[site] = { n: products.length, cats: cats.length };
  }
  W('settings', { firstRunDone: true });
  // (as the sync does: a product with an empty brand field gets the brand its title writes — brandSource 'title')
  for (const site of Object.keys(SITES)) {
    const cat = JSON.parse(JSON.stringify(store.read('catalog-' + site)));
    catalog.inferBrands(cat);
    out[site].fromTitle = cat.products.filter((p) => p.brandSource === 'title').length;
    store.write('catalog-' + site, cat);
  }
  return out;
}

module.exports = { load, APP, SITES };
