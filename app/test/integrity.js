'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// SF Κέντρο — data that is never lost or mixed up, and addresses that never lead inside.
//   1. writes of the same file that overlap: the newest value is the one on disk, no temporary files left
//   2. the results of 8 shops arriving together: every offer of every shop is in the results
//   3. the program never opens an address of a private network (this machine, the local network, the cloud's
//      internal addresses), also when a public page redirects there
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-integrity-'));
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

(async () => {
  const store = require(APP + '/lib/store');
  store.init();

  section('Εγγραφές του ίδιου αρχείου που συμπίπτουν');
  const big = (n) => ({ n, list: Array.from({ length: 3000 }, (_, i) => ({ i, n, text: 'x'.repeat(40) })) });
  const rest = () => sleep(1);
  const ws = [];
  for (let n = 1; n <= 10; n++) ws.push(store.writeAsync('stress', big(n), rest));
  await Promise.all(ws);
  const onDisk = JSON.parse(fs.readFileSync(path.join(process.env.SFK_DATA, 'stress.json'), 'utf8'));
  ok(onDisk.n === 10 && onDisk.list.length === 3000 && onDisk.list.every((x) => x.n === 10), '10 writes in slices at the same time: the file holds the newest one, whole', String(onDisk.n));
  const p = store.writeAsync('stress', big(11), rest);
  store.write('stress', big(12)); // a quick write while the slow one is on its way
  await p;
  ok(JSON.parse(fs.readFileSync(path.join(process.env.SFK_DATA, 'stress.json'), 'utf8')).n === 12, 'a newer quick write is never replaced by an older slow one that ends after it');
  ok(!fs.readdirSync(process.env.SFK_DATA).some((f) => /\.tmp-/.test(f)), 'no temporary files left behind');

  section('Αποτελέσματα 8 καταστημάτων που φτάνουν μαζί');
  const now = new Date().toISOString();
  const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
  const products = Array.from({ length: 40 }, (_, i) => ({ id: 100 + i, type: 'simple', parent: 0, name: 'ΣΑΚΙΔΙΟ PENTAGON MODEL ' + (i + 1), varLabel: '', slug: 'p' + i, sku: 'K' + (16000 + i), url: 'https://shop.example/p/' + i, price: 50, regular: 50, sale: 0, priceMax: 0, inStock: true, purchasable: true, status: 'publish', cats: [], catNames: [], tags: [], brand: 'PENTAGON', brandSource: 'brands', attrs: [], images: [], thumb: '', imageAlts: [], desc: '', short: '' }));
  W('catalog-sf', { syncedAt: now, source: 'api', products, categories: [], info: {}, lastFullAt: now, engine: 2, mode: 'full' });
  W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [], info: {}, lastFullAt: now, engine: 2, mode: 'full' });
  const comps = Array.from({ length: 8 }, (_, i) => ({ id: 'c' + i, name: 'shop-' + i, url: `https://shop${i}.example`, kind: 'woo', enabled: true }));
  W('competitors', comps);
  W('settings', { firstRunDone: true });
  store.forgetAll();
  const research = require(APP + '/lib/research');
  const offer = (ci, p) => ({ shop: 'shop-' + ci, competitorId: 'c' + ci, name: p.name, sku: p.sku, url: `https://shop${ci}.example/p/${p.id}`, price: 40 + ci, inStock: true, match: 'exact', how: 'sku', ev: ['ίδιος κωδικός'], country: 'GR', seenAt: now });
  await Promise.all(comps.map((c, ci) => research.mergeShop(c.id, now, Object.fromEntries(products.map((p) => ['sf:' + p.id, offer(ci, p)])))));
  await sleep(50);
  store.forgetAll();
  const market = JSON.parse(fs.readFileSync(path.join(process.env.SFK_DATA, 'market.json'), 'utf8'));
  const counts = products.map((p) => (market['sf:' + p.id] ? market['sf:' + p.id].competitors.length : 0));
  ok(counts.every((n) => n === 8), 'every product has the offer of all 8 shops (none lost, none doubled)', JSON.stringify([...new Set(counts)]));
  const prog = JSON.parse(fs.readFileSync(path.join(process.env.SFK_DATA, 'market-progress.json'), 'utf8'));
  ok(Object.keys(prog.done).length === 8, 'and the day\'s note knows all 8 shops are in', String(Object.keys(prog.done).length));

  section('Ποτέ διευθύνσεις εσωτερικού δικτύου');
  delete process.env.SFK_ALLOW_PRIVATE;
  const net = require(APP + '/lib/http');
  const inner = http.createServer((req, res) => { res.end('secret'); });
  await new Promise((r) => inner.listen(0, '127.0.0.1', r));
  const port = inner.address().port;
  const refused = async (u) => { try { await net.get(u, { retries: 0, timeout: 5000 }); return false; } catch (e) { return !!e.private || /εσωτερικ|δεν επιτρέπεται/.test(e.message); } };
  ok(await refused(`http://127.0.0.1:${port}/`), 'this machine (127.0.0.1) is refused');
  ok(await refused('http://localhost:1/'), 'localhost is refused');
  ok(await refused('http://169.254.169.254/latest/meta-data/'), 'the cloud\'s internal address (169.254.169.254) is refused');
  ok(await refused('http://10.0.0.5/') && await refused('http://192.168.1.1/') && await refused('http://172.16.0.1/'), 'the local network (10.x, 192.168.x, 172.16.x) is refused');
  ok(await refused('http://[::1]/') && await refused('http://0.0.0.0/'), 'IPv6 loopback and 0.0.0.0 are refused');
  ok(await net.get('file:///etc/passwd', { retries: 0 }).then(() => false, (e) => /http/.test(e.message)), 'only http / https');
  ok(net.privateIp('8.8.8.8') === false && net.privateIp('100.64.1.1') === true && net.privateIp('::ffff:127.0.0.1') === true, 'public addresses pass; shared and mapped private ones do not');
  // a public page that redirects inside: the redirect is checked like the first address
  const redir = http.createServer((req, res) => { res.writeHead(302, { Location: `http://127.0.0.1:${port}/` }); res.end(); });
  await new Promise((r) => redir.listen(0, '127.0.0.1', r));
  process.env.SFK_TREAT_PUBLIC = '127.0.0.1:' + redir.address().port; // stands for a public site
  ok(await refused(`http://127.0.0.1:${redir.address().port}/`), 'a public page that redirects to an internal address is refused (every redirect is checked)');
  delete process.env.SFK_TREAT_PUBLIC;
  inner.close(); redir.close();

  section('Αντίγραφα με ημερομηνία');
  const days = Array.from({ length: 120 }, (_, i) => new Date(Date.UTC(2026, 10, 17) - i * 864e5).toISOString().slice(0, 10));
  const keep = require(APP + '/lib/cloudsave').keepOf(days);
  const sundays = [...keep].filter((d) => new Date(d + 'T12:00:00Z').getUTCDay() === 0);
  ok(keep.has('2026-11-17') && keep.has('2026-11-04') && !keep.has('2026-11-02') && keep.size <= 22 && sundays.length >= 8, '14 daily copies and 8 weekly (Sunday) ones are kept, the rest go', JSON.stringify([keep.size, sundays.length]));

  section('Τιμές μόνο από ό,τι διατίθεται');
  const compcat = require(APP + '/lib/compcat');
  const sh = compcat.fromShopify({ id: 1, title: 'Bag', handle: 'bag', vendor: 'X', images: [], variants: [{ price: '29.90', available: false }, { price: '39.90', available: true }, { price: '44.90', available: true }] }, 'https://s.example');
  ok(sh.p === 39.9 && sh.st === true, 'Shopify: the price is the cheapest size IN STOCK (29,90 sold out → 39,90)', JSON.stringify([sh.p, sh.st]));
  const sh2 = compcat.fromShopify({ id: 2, title: 'Bag', handle: 'bag', vendor: 'X', images: [], variants: [{ price: '29.90', available: false }, { price: '39.90', available: false }] }, 'https://s.example');
  ok(sh2.st === false, 'Shopify: nothing in stock → sold out (does not count in the price)');
  const sm = require(APP + '/lib/sitemapcat');
  const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  const page = '<html><head>' + ld({ '@type': 'Product', name: 'Other bag', url: 'https://x.example/other', offers: { price: '9.00', availability: 'InStock' } }) +
    ld({ '@type': 'Product', name: 'Our bag', url: 'https://x.example/bag', offers: [{ price: '29.90', availability: 'https://schema.org/OutOfStock' }, { price: '39.90', availability: 'https://schema.org/InStock' }] }) + '</head><body></body></html>';
  const pp = sm.productOf(page, 'https://x.example/bag');
  ok(pp && pp.n === 'Our bag' && pp.p === 39.9 && pp.st === true, 'a shop page: its own product (not a related one shown on it) and the price in stock', JSON.stringify(pp && [pp.n, pp.p, pp.st]));

  // a product in several colours, written the way Google asks (ProductGroup + hasVariant): every colour keeps its own
  // price / stock / code, and OUR colour's offer is the one that counts (spec 2.0, P1)
  const grp = (vars) => '<html><head>' + ld({ '@context': 'https://schema.org', '@type': 'ProductGroup', name: 'Μπλούζα Pentagon Ageron', productGroupID: 'K09012', brand: { '@type': 'Brand', name: 'Pentagon' }, variesBy: ['https://schema.org/color'],
    hasVariant: vars.map((v) => ({ '@type': 'Product', name: 'Μπλούζα Pentagon Ageron ' + v.c, color: v.c, sku: v.s, gtin13: v.g || undefined, offers: { '@type': 'Offer', price: v.p, priceCurrency: 'EUR', availability: 'https://schema.org/' + (v.in ? 'InStock' : 'OutOfStock') } })) }) + '</head></html>';
  const gp = sm.productOf(grp([{ c: 'Black', s: 'K09012-01', p: '24.90', in: true }, { c: 'Olive', s: 'K09012-06', p: '19.90', in: false }, { c: 'Coyote', s: 'K09012-03', p: '22.90', in: true }]), 'https://x.example/ageron');
  ok(gp && gp.n === 'Μπλούζα Pentagon Ageron' && gp.b === 'Pentagon' && gp.p === 22.9 && gp.st === true && gp.s === 'K09012' && Array.isArray(gp.v) && gp.v.length === 3,
    'a ProductGroup page: the group is the product, the price the cheapest IN STOCK, its code the common part of the colours\' codes, every colour kept', JSON.stringify(gp && [gp.n, gp.p, gp.st, gp.s, gp.v && gp.v.length]));
  const mk8 = require(APP + '/lib/market');
  const olive = mk8.variantOf({ colors: mk8.coloursOf('ΜΠΛΟΥΖΑ PENTAGON AGERON ΛΑΔΙ'), gtin: '' }, gp);
  ok(olive && olive.price && olive.price.p === 19.9 && olive.price.st === false && olive.price.s === 'K09012-06', 'our colour (ΛΑΔΙ = olive) → that colour\'s price and stock, not the cheapest of another colour', JSON.stringify(olive));
  const sizes = sm.productOf(grp([{ c: 'Black S', s: 'A-S', p: '10', in: true }, { c: 'Black M', s: 'A-M', p: '11', in: true }]).replace(/"color":"Black (S|M)"/g, '"size":"$1"'), 'https://x.example/a');
  ok(sizes && !sizes.v && sizes.p === 10, 'sizes alone are one product: not kept one by one (memory of the small machine)', JSON.stringify(sizes));

  section('Κατάλογος με «τρύπα» δεν κρατιέται, χάρτης μισός δεν σβήνει προϊόντα');
  process.env.SFK_ALLOW_PRIVATE = '1';
  const woo = http.createServer((req, res) => {
    const pg = Number(new URL(req.url, 'http://x').searchParams.get('page') || 1);
    if (pg === 2) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html>maintenance</html>'); }
    res.writeHead(200, { 'Content-Type': 'application/json', 'X-WP-Total': '250', 'X-WP-TotalPages': '3' });
    res.end(JSON.stringify(Array.from({ length: pg === 3 ? 50 : 100 }, (_, i) => ({ id: pg * 1000 + i, name: 'P' + i, prices: { price: '1000', regular_price: '1000', currency_minor_unit: 2 }, is_in_stock: true, permalink: 'https://w.example/p' + i }))));
  });
  await new Promise((r) => woo.listen(0, '127.0.0.1', r));
  const wurl = 'http://127.0.0.1:' + woo.address().port;
  const before = { kind: 'woo', url: wurl, at: '2026-01-01', products: [{ id: 1, n: 'Old', p: 5 }] };
  fs.writeFileSync(path.join(process.env.SFK_DATA, 'comp-cw.json'), JSON.stringify(before));
  store.forget('comp-cw');
  let wErr = '';
  try { await compcat.syncOne({ id: 'cw', name: 'w', url: wurl, kind: 'woo' }, { prog: { addTotal() {}, add() {}, note() {} }, full: true }); } catch (e) { wErr = e.message; }
  store.forget('comp-cw');
  ok(/σελίδα 2|JSON/.test(wErr) && compcat.load('cw').products.length === 1 && compcat.load('cw').products[0].n === 'Old', 'WooCommerce: one page missing → the reading fails and the previous whole catalog stays', wErr);
  woo.close();
  const maps = http.createServer((req, res) => {
    const base = 'http://127.0.0.1:' + maps.address().port;
    if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end(`<?xml version="1.0"?><sitemapindex><sitemap><loc>${base}/product-sitemap1.xml</loc></sitemap><sitemap><loc>${base}/product-sitemap2.xml</loc></sitemap></sitemapindex>`); }
    if (req.url === '/product-sitemap1.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end(`<?xml version="1.0"?><urlset><url><loc>${base}/p/one</loc></url></urlset>`); }
    if (req.url === '/product-sitemap2.xml') { res.writeHead(500); return res.end('error'); }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>' + ld({ '@type': 'Product', name: 'One', offers: { price: '10', availability: 'InStock' } }) + '</html>');
  });
  await new Promise((r) => maps.listen(0, '127.0.0.1', r));
  const mb = 'http://127.0.0.1:' + maps.address().port;
  const prevMap = { pages: { [mb + '/p/two']: { lm: '', at: new Date().toISOString(), ok: true } }, products: [{ u: mb + '/p/two', n: 'Two', p: 20 }] };
  const stM = await sm.sync({ url: mb, sitemaps: [mb + '/sitemap.xml'] }, prevMap, { budget: 5, gap: 0 });
  ok(stM.mapWhole === false && stM.products.some((x) => x.u === mb + '/p/two'), 'a site map read only in part: the products of the part not read are kept (not taken for deleted)', JSON.stringify([stM.mapWhole, stM.products.map((x) => x.n)]));
  maps.close();
  delete process.env.SFK_ALLOW_PRIVATE;

  // the health of «Σύστημα»: four levels, from real checks (audit 23/11)
  {
    const health = require(APP + '/lib/health');
    ok(health.probeSave({ enabled: true, where: 'βάση δεδομένων', savedAt: new Date().toISOString() }).level === 'ok' && health.probeSave({ enabled: true, conflicts: ['market.json'] }).level === 'crit' && health.probeSave({ enabled: true, blocked: true, error: 'x' }).level === 'crit' && health.probeSave({ enabled: false }).level === 'warn', 'saving: ok · a conflict / a blocked start → ΚΡΙΣΙΜΟ · only the server\'s disk → ΠΡΟΣΟΧΗ');
    store.write('backup-meta', null);
    ok(health.probeBackup(true).level === 'unknown', 'no good daily copy recorded yet → ΑΓΝΩΣΤΟ (not «ok»)');
    health.backupDone(new Date(Date.now() - 2 * 36e5).toISOString());
    ok(health.probeBackup(true).level === 'ok', 'a copy 2 hours old → ΟΚ');
    health.backupDone(new Date(Date.now() - 30 * 36e5).toISOString());
    ok(health.probeBackup(true).level === 'warn', 'a copy 30 hours old → ΠΡΟΣΟΧΗ');
    health.backupDone(new Date(Date.now() - 80 * 36e5).toISOString());
    ok(health.probeBackup(true).level === 'crit', 'a copy over 3 days old → ΚΡΙΣΙΜΟ');
    const qOk = await health.probeQueue({ healthOf: async () => ({ queued: 2, running: 1, stuck: 0, old: 0, failed: 0 }) });
    const qBad = await health.probeQueue({ healthOf: async () => ({ queued: 0, running: 1, stuck: 1, old: 0, failed: 0 }) });
    ok(qOk.level === 'ok' && qBad.level === 'crit' && /κολλημένες/.test(qBad.text), 'the queue: a job stuck after its lease → ΚΡΙΣΙΜΟ');
    health.set('db', 'ok', 'παλιός έλεγχος');
    const real = Date.now; Date.now = () => real() + 31 * 60000;
    const v = health.view(); Date.now = real;
    ok(v.db.level === 'unknown', 'a check older than 30 minutes is ΑΓΝΩΣΤΟ again (never green from an old result)');
    ok(health.worst(['ok', 'unknown', 'warn']) === 'warn' && health.worst(['ok', 'crit']) === 'crit' && health.worst(['ok', 'unknown']) === 'unknown', 'the whole is the worst of its lines');
  }

  // one log of what went wrong (phase 2): one shape, never a secret, a loop never floods it
  {
    const events = require(APP + '/lib/events');
    events.reset();
    const secret = 'postgres://sfk:SuperSecret1@db.example.com:5432/x sfkw_AbCdEf123456789 ghp_abcdefghij1234567890 Bearer eyJhbGciOiJIUzI1NiJ9.abcdef password=hunter22 alex@example.com https://x.gr/a?key=K123SECRET&t=TOK999';
    const e1 = events.record({ severity: 'error', service: 'db', code: 'db_save_failed', message: secret, jobId: 'q1' });
    ok(!/SuperSecret1|AbCdEf123456789|abcdefghij1234567890|eyJhbGci|hunter22|alex@example\.com|K123SECRET|TOK999/.test(e1.message) && e1.code === 'DB_SAVE_FAILED' && e1.service === 'db', 'a secret never stays in the log (database address, worker token, GitHub token, Bearer, password, e-mail, key in a link)', e1.message);
    for (let i = 0; i < 50; i++) events.record({ severity: 'warn', service: 'search', code: 'SEARCH_BLOCKED', message: 'paused' });
    const q = events.query({ service: 'search' });
    ok(q.length === 1 && q[0].count === 50, 'the same event again within a minute raises its count (a loop never floods the log)', JSON.stringify(q.map((x) => x.count)));
    ok(events.query({ severity: 'error' }).every((x) => x.severity === 'error') && events.summary().by['db:error'] === 1, 'filters by severity / service; a summary of the last day');
    ok(events.flush() && store.read('events').items.length === 2, 'kept in the data (every minute, not on every event)');
    const diag = require(APP + '/lib/diagnostics');
    const b = diag.bundle({ build: { version: '1.6.0', sha: 'abc1234', branch: 'b', startedAt: 'now' }, workerRev: '2026-11-23b',
      status: { level: 'warn', items: [{ id: 'db', level: 'crit', text: 'βάση: ' + secret }] }, health: {}, workers: [{ name: 'PC-1', online: true, mode: 'off', caps: { rev: '2026-11-18c', ollama: ['qwen2.5:7b'], ollamaInfo: { ok: true } }, jobs: [] }],
      queue: { queued: 1, running: 0, stuck: 0, old: 0, failed: 1 }, failed: [{ type: 'codes.web', label: 'x', error: 'token=SECRETTOKEN1', attempts: 2 }],
      settings: { minShops: 2, searchKeys: { brave: { key: 'BRAVEKEY123' } }, localAI: { enabled: true, model: 'qwen2.5:7b' } } });
    ok(/1\.6\.0/.test(b.markdown) && /abc1234/.test(b.markdown) && /PC-1/.test(b.markdown) && /ΠΑΛΙΑ/.test(b.markdown) && /DB_SAVE_FAILED/.test(b.markdown), 'the bundle says the version, the computers (an old worker marked), the events');
    ok(!/SuperSecret1|AbCdEf123456789|hunter22|alex@example|SECRETTOKEN1|BRAVEKEY123|K123SECRET/.test(b.markdown + JSON.stringify(b.json)), 'the bundle carries no secret (also not the search API keys of the settings)');
    ok(/Η βάση δεδομένων/.test(b.markdown), 'the bundle adds the runbook that answers its events (docs/RUNBOOKS.md)');
    events.reset();
  }

  // safe self-repair (phase 3): only allowed actions, proof first, checked again after, limits, logged
  {
    const repair = require(APP + '/lib/repair');
    const events = require(APP + '/lib/events');
    events.reset(); repair.resetLimits();
    let H = { queue: { level: 'crit', text: '0 σε αναμονή · 1 τρέχουν · 1 κολλημένες (έληξε ο χρόνος τους).' }, db: { level: 'ok', text: '' }, save: { level: 'ok', text: '' }, backup: { level: 'warn', text: 'δεν έχει ρυθμιστεί' } };
    let swept = 0, saved = 0, backups = 0, engErr = '';
    const d = { view: () => H, probe: async () => { if (swept) H = Object.assign({}, H, { queue: { level: 'ok', text: '0 σε αναμονή' } }); return H; },
      sweepQueue: async () => { swept++; }, saveNow: async () => { saved++; }, backupNow: async () => { backups++; }, dbReconnect: async () => {}, rebuild: async () => { engErr = ''; }, engineError: () => engErr };
    const out = await repair.auto(d);
    ok(out.length === 1 && out[0].id === 'queue-sweep' && out[0].fixed && out[0].before === 'crit' && out[0].after === 'ok' && swept === 1 && !saved && !backups, 'a stuck job → only «back to the queue» runs; checked again after: fixed (ΚΡΙΣΙΜΟ → ΟΚ)', JSON.stringify(out));
    ok(events.query({ severity: 'info', code: 'REPAIR_QUEUE_SWEEP' }).some((e) => /διορθώθηκε/.test(e.message) && /αυτόματα/.test(e.message)), 'every repair is written in the log with before / after');
    H.queue = { level: 'crit', text: '1 κολλημένες' }; swept = 0;
    const again = await repair.auto(d);
    ok(again[0] && again[0].ran === false && /30 λεπτά/.test(again[0].why) && swept === 0, 'the same action rests 30 minutes (never a loop)');
    ok(!(await repair.auto(Object.assign({}, d, { view: () => ({ backup: { level: 'warn', text: 'Δεν υπάρχει ημερήσιο αντίγραφο στο GitHub (δεν έχει ρυθμιστεί).' } }) }))).length, 'nothing that a repair cannot fix is «repaired» (no backup set up → only said)');
    let bad = null; try { await repair.run('delete-everything', d); } catch (e) { bad = e; }
    ok(bad && /Άγνωστη ενέργεια/.test(bad.message), 'only the allowed actions can run (an unknown one is refused)');
    engErr = 'boom'; repair.resetLimits();
    const eng = await repair.run('engine-rebuild', d, { force: true, by: 'test' });
    ok(eng.fixed && eng.before === 'crit' && eng.after === 'ok', 'the screens\' data built again after an error, and checked');
    ok(Object.keys(repair.ACTIONS).every((k) => ['db-reconnect', 'save-retry', 'queue-sweep', 'backup-now', 'engine-rebuild'].includes(k)), 'the list of actions holds nothing that changes the shops\' data, settings or code');
    events.reset(); repair.resetLimits();
  }

  // the background work and a request that only waits (for that very work, the internet, the AI): it must not stop
  // the work (a screen open during the preparation made it 100 times slower: «Ετοιμάζονται τα στοιχεία» for minutes)
  {
    const bg = require(APP + '/lib/bg');
    const waiting = bg.request();
    await new Promise((r) => setTimeout(r, 1700));
    function* work() { for (let i = 0; i < 40; i++) { const t = Date.now(); while (Date.now() - t < 13) { /* work */ } yield; } return 'ok'; }
    const t0 = Date.now();
    const r = await bg.drain(work());
    const ms = Date.now() - t0;
    waiting();
    ok(r === 'ok' && ms < 5000, `a request that only waits does not hold the background work back (${ms} ms for 40 slices; it used to take ~60 s)`);
    const fresh = bg.request();
    const t1 = Date.now(); await bg.breathe(300); const w = Date.now() - t1; fresh();
    ok(w >= 250, 'a request just arrived: the work still steps aside for it (a person waits for that answer)', w);
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
