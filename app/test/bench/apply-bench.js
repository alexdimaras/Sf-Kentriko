'use strict';
// SF Κέντρο — what taking ONE researched product in costs the server, with files of the real size (7/12,
// docs/BENCHMARK-RESEARCH.md). The pipeline benchmark starts from empty files; on the shop's PC `web-codes`, `market`,
// the trace shards and the price history hold ~10.000 products, and every product handed in with a «still working»
// rewrote them whole on the server's only thread. This runs the real codes.web applyPartial (lib/jobtypes.js →
// codefind.save → market.mergeWeb → pricehistory) N times, as the heartbeats would, and measures:
//   ms per product on the main thread, the longest block, the event-loop delay p99 meanwhile, bytes written, saves.
//
//   node test/bench/apply-bench.js [--n 200] [--products 9900] [--gap 250]
// (synthetic files with the shape and the size of the real ones — no real data needed)
process.env.SFK_ALLOW_PRIVATE = '1';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { monitorEventLoopDelay, performance } = require('perf_hooks');

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes('--' + k) ? Number(argv[argv.indexOf('--' + k) + 1]) : d);
const N = arg('n', 200), P = arg('products', 9900), GAP = arg('gap', 250);
const APP = path.join(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-apply-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const now = new Date().toISOString();
const hit = (i, j) => ({ host: `shop${j}.gr`, url: `https://shop${j}.gr/product/item-${i}-${j}`, name: `PENTAGON KYLER ${i} BACKPACK BLACK`, brand: 'PENTAGON', code: 'K' + (10000 + i), sku: 'K' + (10000 + i), mpn: '', ean: '', price: 40 + (i % 90), regular: 0, currency: 'EUR', avail: 'in', priceKind: 'single', img: `https://shop${j}.gr/img/${i}.jpg`, images: [`https://shop${j}.gr/img/${i}-1.jpg`, `https://shop${j}.gr/img/${i}-2.jpg`], imgHow: 'page', how: 'code', match: 'exact', cls: 'competitor', at: now, proof: 'ίδιος κωδικός K' + (10000 + i), variants: [], colours: ['ΜΑΥΡΟ'] });
// our catalog
W('catalog-sf', { syncedAt: now, source: 'api', products: Array.from({ length: P }, (_, i) => ({ id: 1000 + i, type: 'simple', parent: 0, name: `ΣΑΚΙΔΙΟ PENTAGON KYLER ${i} ΜΑΥΡΟ`, sku: i % 2 ? 'K' + (10000 + i) : '', ean: '', price: 50, regular: 50, inStock: true, brand: 'PENTAGON', images: ['https://x/i.jpg'], catNames: ['Σακίδια'], cats: [1], status: 'publish', attrs: [], variations: [] })), categories: [], info: {}, lastFullAt: now, engine: 2, mode: 'full' });
W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [], info: {}, engine: 2, mode: 'full' });
W('settings', { firstRunDone: true });
// the research's results so far: ~95% of the catalog, 1–4 shops each, with the short summary of each run
const products = {};
for (let i = 0; i < Math.round(P * 0.95); i++) { const k = 'sf:' + (1000 + i); products[k] = { rv: 2, read: 6, hits: Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, j) => hit(i, j)), status: 'complete', queries: 8, stop: 'enough', needsLeft: [], at: now, runAt: now, rounds: 1, sum: { time: { total: 14.2, search: 9.1, shops: 0, pages: 4.4, ai: 0 }, engines: { bing: { ok: 8, results: 70 }, ddg: { ok: 3, results: 27 } } }, family: [] }; }
const shops = {};
for (let j = 0; j < 400; j++) shops[`shop${j}.gr`] = { products: Array.from({ length: 30 }, (_, i) => 'sf:' + (1000 + i * 3 + j)), seen: 5, cls: 'competitor' };
W('web-codes', { products, shops });
// the price research: each product with the offers of the competitors
const market = {};
for (let i = 0; i < P; i++) market['sf:' + (1000 + i)] = { at: now, competitors: Array.from({ length: 1 + Math.floor(rnd() * 5) }, (_, j) => ({ shop: 'comp' + j, url: `https://comp${j}.gr/p/${i}`, name: `PENTAGON KYLER ${i} BLACK`, price: 40 + j, regular: 0, inStock: true, match: 'exact', seenAt: now, score: 0.92 })), stats: { count: 2, min: 40, max: 44 } };
W('market', market);
const hist = {};
for (let i = 0; i < P; i++) hist['sf:' + (1000 + i)] = { ['https://comp0.gr/p/' + i]: Array.from({ length: 8 }, (_, d) => [`2026-11-${String(d + 1).padStart(2, '0')}`, 40 + d, 1, 0]) };
W('price-history', hist);
const sizes = Object.fromEntries(['web-codes', 'market', 'price-history'].map((n) => [n, Math.round(fs.statSync(path.join(process.env.SFK_DATA, n + '.json')).size / 1048576 * 10) / 10]));

const store = require(path.join(APP, 'lib/store'));
store.init();
const coord = require(path.join(APP, 'lib/coord'));
require(path.join(APP, 'lib/jobtypes')).register();
const WEB = coord.handler('codes.web');
// warm: the big files in memory, as on a running server
require(path.join(APP, 'lib/codefind')).data && require(path.join(APP, 'lib/codefind')).data();
require(path.join(APP, 'lib/market')).results();
store.read('price-history', {});

// a result as a computer sends it (a new product researched)
function result(i) {
  const k = 'sf:' + (1000 + Math.round(P * 0.95) + (i % Math.max(1, Math.round(P * 0.05))));
  const hs = [hit(i, 1), hit(i, 2)];
  return [k, { status: 'complete', read: 5, queries: 7, stop: 'enough', needsLeft: [], hits: hs, family: [], sum: { time: { total: 12, search: 8, shops: 0, pages: 4, ai: 0 }, engines: { bing: { ok: 7, results: 60 } } },
    trace: { at: now, mode: 'auto', stop: 'enough', queries: Array.from({ length: 7 }, (_, q) => ({ q: `PENTAGON KYLER ${i} q${q}`, why: 'code', n: 9, engines: [{ id: 'bing', state: 'ok', n: 9 }] })), results: Array.from({ length: 50 }, (_, r) => ({ q: r % 7, url: `https://shop${r}.gr/p/${i}`, host: `shop${r}.gr`, title: 'x'.repeat(60), snippet: 'y'.repeat(120), engine: 'bing', rank: r, cls: 'shop', open: 'opened', at: now })), pages: Array.from({ length: 8 }, (_, r) => ({ url: `https://shop${r}.gr/p/${i}`, host: `shop${r}.gr`, q: 0, cls: 'shop', outcome: r < 2 ? 'same' : 'other', why: 'κωδικός', at: now, title: 'z'.repeat(60) })) } }];
}

(async () => {
  const h = monitorEventLoopDelay({ resolution: 5 }); h.enable();
  const ms = [];
  let blockMax = 0;
  const job = { id: 'bench', type: 'codes.web', payload: { items: Array.from({ length: N }, (_, i) => ({ k: result(i)[0] })), doneKeys: [], run: { origin: 'automatic' } }, workerName: 'PC', createdAt: now, auto: true };
  const t0 = performance.now();
  let busy = 0;
  for (let i = 0; i < N; i++) {
    const [k, r] = result(i);
    const a = performance.now();
    await WEB.applyPartial(job, { results: { [k]: r } });
    const d = performance.now() - a;
    ms.push(d); busy += d; if (d > blockMax) blockMax = d;
    job.payload.doneKeys.push(k);
    await new Promise((x) => setTimeout(x, GAP)); // (a heartbeat of another runner comes in a moment later)
  }
  // the saves that wait a moment (the new code): written now — counted as main-thread work too
  const f0 = performance.now();
  if (store.flushSoon) store.flushSoon();
  const flushMs = performance.now() - f0;
  busy += flushMs;
  h.disable();
  const s = ms.slice().sort((a, b) => a - b);
  const p = (q) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
  let ps = null; try { ps = require(path.join(APP, 'lib/perfstats')).view().store; } catch (_) { /* the old code had no counter */ }
  const out = { n: N, catalog: P, fileMB: sizes, perProductMs: { p50: p(0.5), p95: p(0.95), max: Math.round(blockMax) }, mainThreadS: Math.round(busy / 100) / 10, flushMs: Math.round(flushMs), wallS: Math.round((performance.now() - t0) / 100) / 10, loopP99Ms: Math.round(h.percentile(99) / 1e5) / 10, loopMaxMs: Math.round(h.max / 1e5) / 10, saves: ps ? { writes: ps.writes, mb: ps.mb, ms: ps.ms } : null };
  console.log(JSON.stringify(out));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* left */ }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
