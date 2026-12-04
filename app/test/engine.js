'use strict';
// SF Κέντρο — the engine (lib/engine.js): what an invalidation really rebuilds, and what it leaves alone.
//   1. a mark without a kind (or of an unknown kind): the whole chain, exactly as before
//   2. a change of the proposals alone: only the proposals (the flow's rows do not read them)
//   3. anything upstream brings everything that reads it (links → checks → fixes and flow)
//   4. many invalidations together are merged, and nothing is lost while a job holds the engine
//   5. hold / release / settle and the saved results keep working
// The counters of status().runs are the deterministic instrument: no timings are measured here.
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-engine-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// two little shops in the data folder (the same shape lib/catalog.js writes)
const now = new Date().toISOString();
const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
const cats = [{ id: 11, name: 'Ρουχισμός', slug: 'rouxismos', parent: 0, count: 5, url: '' }, { id: 12, name: 'Μπουφάν', slug: 'mpoufan', parent: 11, count: 2, url: '' }];
function product(o) {
  const p = Object.assign({
    type: 'simple', parent: 0, varLabel: '', slug: 's' + o.id, url: 'https://shop.example/p/' + o.id, regular: o.price, sale: 0, priceMax: 0,
    inStock: true, purchasable: true, cats: [11], catNames: ['Ρουχισμός'], tags: [], brandSource: 'attr:Κατασκευαστής', attrs: [],
    images: ['https://shop.example/i/' + o.id + 'a.jpg', 'https://shop.example/i/' + o.id + 'b.jpg'], thumb: '', imageAlts: [],
    short: '<ul><li>x</li></ul>', variations: [], status: 'publish',
    desc: '<p>Ποιοτικό προϊόν για καθημερινή και επαγγελματική χρήση, με ανθεκτικά υλικά και προσεγμένες ραφές. Ιδανικό για στρατιωτικούς, σώματα ασφαλείας και λάτρεις του outdoor.</p>',
  }, o);
  p.descLen = p.desc.replace(/<[^>]+>/g, '').length;
  p.shortLen = String(p.short || '').replace(/<[^>]+>/g, '').length;
  return p;
}
const sf = [
  product({ id: 101, name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0 ΜΑΥΡΟ', sku: 'K05007-01', brand: 'PENTAGON', price: 69.9 }),
  product({ id: 102, name: 'Σακίδιο Helikon-Tex Raccoon Mk2 20L', sku: 'PL-RCN-CD-11', brand: 'HELIKON-TEX', price: 89.9, desc: '', short: '', images: ['https://shop.example/i/102.jpg'] }),
  product({ id: 103, name: 'ΓΑΝΤΙΑ MECHANIX M-PACT COYOTE', sku: 'MPT-72', brand: 'MECHANIX', price: 39.9 }),
  product({ id: 104, name: 'ΜΠΟΥΦΑΝ HELIKON-TEX LEVEL 7', sku: 'J104', brand: 'HELIKON-TEX', price: 120, cats: [12], catNames: ['Μπουφάν'] }),
];
const st = [product({ id: 201, name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0 ΜΑΥΡΟ', sku: 'K05007-01', brand: 'PENTAGON', price: 74.9 })];
const cat = (products) => ({ syncedAt: now, source: 'api', products, categories: cats, info: { seo: 'yoast' }, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full', withVariations: true });
W('catalog-sf', cat(sf)); W('catalog-st', cat(st));
W('settings', { firstRunDone: true });

const store = require(APP + '/lib/store');
store.init();
const catalog = require(APP + '/lib/catalog');
const checks = require(APP + '/lib/checks');
const fixes = require(APP + '/lib/fixes');
const flow = require(APP + '/lib/flow');
const engine = require(APP + '/lib/engine');

/** The stage counters of the engine (deterministic: no timings). */
const runs = () => engine.status().runs;
const delta = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, b[k] - a[k]]));
const same = (d, want) => Object.keys(want).every((k) => d[k] === want[k]);

(async () => {
  section('Μηχανή: ό,τι αλλάζει ξαναχτίζεται — και ό,τι το διαβάζει');
  await engine.start();
  await engine.settle();
  let r = runs();
  ok(r.builds >= 1 && r.links >= 1 && r.checks >= 1 && r.fixes >= 1 && r.flow >= 1, 'the first build prepares every layer', JSON.stringify(r));

  // 1. a mark with no kind: the whole chain, as always (existing callers keep working)
  let before = runs();
  engine.mark();
  await engine.settle();
  let d = delta(before, runs());
  ok(same(d, { builds: 1, links: 1, checks: 1, fixes: 1, flow: 1 }), 'a legacy mark (no kind) rebuilds the whole chain', JSON.stringify(d));

  // 2. the proposals alone: the checks, the links and the flow's rows are not rebuilt
  before = runs();
  engine.mark('fixes');
  await engine.settle();
  d = delta(before, runs());
  ok(same(d, { builds: 1, links: 0, checks: 0, fixes: 1, flow: 0 }), 'a proposals-only invalidation rebuilds only the proposals (no links, checks or flow)', JSON.stringify(d));
  ok(!flow.isDirty(), 'the flow rows are still current after a proposals-only change (the proposals are laid over them)');

  // 3. anything upstream brings everything that reads it
  before = runs();
  engine.mark('checks');
  await engine.settle();
  d = delta(before, runs());
  ok(same(d, { builds: 1, links: 1, checks: 1, fixes: 1, flow: 1 }), 'a checks invalidation rebuilds the checks, the proposals and the flow (and the links they read)', JSON.stringify(d));
  before = runs();
  engine.mark('links');
  await engine.settle();
  d = delta(before, runs());
  ok(same(d, { builds: 1, links: 1, checks: 1, fixes: 1, flow: 1 }), 'a link invalidation still rebuilds everything that reads the links', JSON.stringify(d));
  before = runs();
  engine.mark('flow');
  await engine.settle();
  d = delta(before, runs());
  ok(same(d, { builds: 1, links: 0, checks: 0, fixes: 0, flow: 1 }), 'a flow-only invalidation rebuilds only the flow', JSON.stringify(d));

  // the plan itself: narrow where proven, the whole chain for anything unknown (never less than before)
  const plan = (ks) => [...engine._planOf(ks)].sort().join(',');
  ok(plan(['fixes', 'flow']) === 'fixes,flow', 'fixes + flow need exactly those two', plan(['fixes', 'flow']));
  ok(plan(['fixes']) === 'fixes', 'the proposals alone need no other layer', plan(['fixes']));
  ok(plan(['flow']) === 'flow', 'the flow alone needs no other layer', plan(['flow']));
  ok(plan(['checks']) === 'checks,fixes,flow,links' && plan(['links']) === 'checks,fixes,flow,links', 'checks / links bring their readers with them', plan(['checks']) + ' · ' + plan(['links']));
  ok(plan([]) === 'checks,fixes,flow,links' && plan(['something-new']) === 'checks,fixes,flow,links', 'an empty or unknown kind is a full mark (old behaviour preserved)', plan([]) + ' · ' + plan(['something-new']));

  // 4. a job holds the engine: nothing is built, and nothing is lost meanwhile
  before = runs();
  engine.hold();
  engine.mark('flow');
  await sleep(600);
  ok(runs().flow === before.flow && runs().builds === before.builds, 'while a job holds the engine nothing is rebuilt (the request waits)', JSON.stringify(delta(before, runs())));
  engine.release();
  await engine.settle();
  ok(runs().flow === before.flow + 1, 'on release the work that waited is built once', String(runs().flow - before.flow));

  // two holds (a sync job holds the engine while its batch finishes): ONE release does not free the engine
  before = runs();
  engine.hold();
  engine.hold();
  engine.mark('flow');
  engine.release();
  await sleep(400);
  ok(runs().flow === before.flow && runs().builds === before.builds, 'two holds: the first release leaves the engine held (a batch is still running)', JSON.stringify(delta(before, runs())));
  engine.release();
  await engine.settle();
  ok(runs().flow === before.flow + 1, 'the second release frees it, with one build of what waited', String(runs().flow - before.flow));

  // many requests together: one build of each layer, none lost
  before = runs();
  engine.hold();
  engine.mark('fixes');
  engine.mark('flow');
  engine.mark('fixes');
  engine.release();
  await engine.settle();
  d = delta(before, runs());
  ok(same(d, { builds: 1, links: 0, checks: 0, fixes: 1, flow: 1 }), 'many invalidations together are merged into one build of each needed layer', JSON.stringify(d));

  // 5. the results are still the right ones, and the saved copy matches them
  const ck = checks.cached();
  ok(ck && Array.isArray(ck.checks) && ck.checks.length > 0, 'the checks are there (a list of checks with items)', ck ? String(ck.checks.length) : 'none');
  const fx = fixes.compute();
  ok(fx && Array.isArray(fx.items) && fx.items.length > 0, 'the proposals are there', fx ? String(fx.items.length) : 'none');
  const fv = flow.compute();
  ok(fv && fv.rows.size === sf.length + st.length && fv.stages.length === 5, 'the flow has a row for every product and its five steps', fv ? `${fv.rows.size} rows` : 'none');
  const meta = store.read('derived-meta', null);
  ok(meta && meta.sig === engine.signature(), 'the saved results carry the signature of the data they were built from (not stale)', meta ? String(meta.sig).slice(0, 8) + ' vs ' + engine.signature().slice(0, 8) : 'none');
  ok(flow.compute().rows.size === sf.length + st.length, 'a second read gives the same rows (nothing was left half-built)', String(flow.compute().rows.size));

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
