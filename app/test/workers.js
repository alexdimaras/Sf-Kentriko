'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// the little shops of the tests run on this machine: the program may open private addresses here (never in use)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — the computers of the shops, for real: a little competitor shop, the cloud program, and real worker
// processes (app/worker.js) that pair with a code, take the research of a competitor, and hand in the result.
// With COORD_PG=postgres://… the cloud program keeps everything in that database (as with Supabase).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-workers-'));
const DATA = path.join(tmp, 'data');
fs.mkdirSync(DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- our shop and a competitor ----------
const now = new Date().toISOString();
const W = (n, v) => fs.writeFileSync(path.join(DATA, n + '.json'), JSON.stringify(v));
const NAMES = ['ΦΑΚΟΣ NITECORE MH40 PRO', 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L', 'ΓΑΝΤΙΑ MECHANIX M-PACT COYOTE', 'ΜΑΧΑΙΡΙ MORAKNIV ELDRIS ΜΑΥΡΟ', 'ΑΡΒΥΛΑ HAIX BLACK EAGLE ATHLETIC 2.1'];
const BRANDS = ['NITECORE', 'PENTAGON', 'MECHANIX', 'MORAKNIV', 'HAIX'];
const SKUS = ['MH40PRO', 'K16110', 'MPT-72', 'MORA-12647', 'HX-330003'];
function product(i) {
  return { id: 100 + i, type: 'simple', parent: 0, name: NAMES[i], varLabel: '', slug: 'p' + i, sku: SKUS[i], url: 'https://shop.example/p/' + i, price: 50 + i * 10, regular: 50 + i * 10, sale: 0, priceMax: 0, inStock: true, purchasable: true,
    cats: [11], catNames: ['Είδη'], tags: [], brand: BRANDS[i], brandSource: 'brands', attrs: [], images: ['https://shop.example/i/' + i + '.jpg'], thumb: '', imageAlts: [], desc: '<p>Περιγραφή του προϊόντος με αρκετό κείμενο για τον έλεγχο.</p>'.repeat(5), short: '<p>σύντομη</p>', variations: [], status: 'publish' };
}
function comp(slow) {
  const state = { slow: !!slow, hits: 0 };
  const srv = http.createServer(async (req, res) => {
    state.hits++;
    if (state.slow) await sleep(1500);
    const u = new URL(req.url, 'http://x');
    const list = u.pathname.endsWith('/products') && u.searchParams.get('_fields') !== 'id'
      ? NAMES.map((n, i) => ({ id: 900 + i, name: n.replace(/^[Α-Ω]+ /, ''), sku: SKUS[i], permalink: `http://c.example/p/${i}`, prices: { price: String((45 + i * 10) * 100), regular_price: String((45 + i * 10) * 100), currency_minor_unit: 2, currency_code: 'EUR' }, is_in_stock: true, brands: [{ name: BRANDS[i] }], attributes: [], images: [], type: 'simple' }))
      : u.searchParams.get('_fields') === 'id' ? NAMES.map((_, i) => ({ id: 900 + i })) : [];
    res.writeHead(200, { 'Content-Type': 'application/json', 'X-WP-Total': String(list.length), 'X-WP-TotalPages': '1' });
    res.end(JSON.stringify(list));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, state, url: 'http://127.0.0.1:' + srv.address().port })));
}

// ---------- a little «internet»: a search engine and two shops with the same glove pouch ----------
function web() {
  const page = (shop) => `<!doctype html><html><head><title>Glove pouch</title><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: shop === 1 ? '5.11 Tactical Flex Disposable Glove Pouch' : 'Θήκη γαντιών 5.11 Flex Disposable Glove Pouch Black', sku: '56423', gtin13: '4046872358951', brand: { '@type': 'Brand', name: '5.11 Tactical' }, image: ['http://' + (shop === 1 ? '127.0.0.2' : 'localhost') + ':PORT/wp-content/uploads/flex-glove-pouch-56423-600x600.jpg'], offers: { '@type': 'Offer', priceCurrency: 'EUR', price: '27.90', availability: 'https://schema.org/InStock' } })}</script></head><body>${'x'.repeat(1500)}</body></html>`;
  const state = { searches: 0 };
  const srv = http.createServer((req, res) => {
    const port = srv.address().port;
    if (req.url.startsWith('/ddg')) { state.searches++; res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(`<html><body><div class="result"><a class="result__a" href="http://127.0.0.2:${port}/shop1/glove">a</a></div><div class="result"><a class="result__a" href="http://localhost:${port}/shop2/glove">b</a></div></body></html>`); }
    if (req.url === '/ollama/api/tags') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ models: [{ name: 'qwen2.5:7b' }] })); }
    if (req.url === '/ollama/api/generate') { let b = ''; req.on('data', (c) => { b += c; }); return req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ response: 'Απάντηση: ' + JSON.parse(b).model })); }); }
    // (an engine that answers «no results» with its own page of results: Bing's list, Yahoo's «web» part — an empty page would be «unrecognized»)
    if (req.url.startsWith('/bing')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><body><ol id="b_results"></ol><div id="web"></div></body></html>'); }
    if (req.url.startsWith('/shop1/') || req.url.startsWith('/shop2/')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page(req.url.startsWith('/shop1/') ? 1 : 2).replace(/PORT/g, port)); }
    res.writeHead(404); res.end();
  });
  return new Promise((r) => srv.listen(0, '0.0.0.0', () => { const b = 'http://127.0.0.1:' + srv.address().port; process.env.SFK_SEARCH_DDG = b + '/ddg'; process.env.SFK_OLLAMA_URL = b + '/ollama'; process.env.SFK_SEARCH_BING = b + '/bing'; process.env.SFK_SEARCH_YAHOO = b + '/bing'; process.env.SFK_SEARCH_FAST = '1'; r({ srv, state }); }));
}

(async () => {
  const webSrv = await web();
  const shopA = await comp(false);
  W('catalog-sf', { syncedAt: now, source: 'api', products: NAMES.map((_, i) => product(i)).concat([Object.assign(product(5), { name: 'ΘΗΚΗ 5.11 FLEX DISPOSABLE GLOVE POUCH', brand: '5.11 TACTICAL', sku: '', images: [], price: 29, regular: 29 })]), categories: [{ id: 11, name: 'Είδη', slug: 'eidi', parent: 0, count: 5, url: '' }], info: {}, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full' });
  W('settings', { firstRunDone: true, aiAuto: false }); // (14/12: «Αυτόματα, συνεχώς» on by default — these checks time single jobs)
  W('competitors', [{ id: 'cA', name: 'shop-a', url: shopA.url, kind: 'woo', enabled: true }]);
  W('competitors-meta', { seed: 99 });
  W('costs', {});

  const port = 19600 + Math.floor(Math.random() * 300);
  const base = `http://127.0.0.1:${port}`;
  const env = Object.assign({}, process.env, { SFK_MODE: 'server', SFK_NO_OPEN: '1', SFK_PORT: String(port), SFK_DATA: DATA, APPDATA: path.join(tmp, 'cfg'), SFK_NO_AUTOSYNC: '1', SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: 'Test-pass-123456', SFK_SECRET_KEY: 'k'.repeat(40),
    SFK_LEASE_MS: '4000', SFK_FEED_MS: '1500', SFK_WEB_FIXES_MS: '3000', SFK_UI_GRACE_MS: '1500', SFK_OFFLINE_MS: '6000', SFK_CLOUD_AFTER_MS: '600000', NO_PROXY: '127.0.0.1,127.0.0.2,localhost', no_proxy: '127.0.0.1,127.0.0.2,localhost', SFK_GITHUB_DATA: '', SFK_GITHUB_TOKEN: '' });
  if (process.env.COORD_PG) {
    // an empty database, as on the first start with Supabase (the data of this test then comes from its folder)
    env.SFK_DATABASE_URL = process.env.COORD_PG;
    const db = require(path.join(APP, 'lib/db'));
    const pool = await db.connect(process.env.COORD_PG);
    await db.reset(pool);
    await pool.query('TRUNCATE documents');
    await pool.end();
  }
  let server, slog = '';
  const startServer = async () => {
    slog = '';
    server = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout.on('data', (b) => { slog += b; }); server.stderr.on('data', (b) => { slog += b; });
    for (let i = 0; i < 150 && !/Ready:/.test(slog); i++) await sleep(100);
    await sleep(800);
  };
  await startServer();
  let H = null;
  const login = async () => { H = (await require('./help/signin').signIn(base)).H; };
  const get = async (p) => (await fetch(base + p, { headers: H })).json();
  const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(b || {}) })).json();
  const until = async (fn, ms) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(250); } };
  const workers = [];
  const startWorker = (name) => {
    const home = path.join(tmp, 'w-' + name);
    const wenv = Object.assign({}, process.env, { SFK_WORKER_HOME: home, APPDATA: path.join(home, 'cfg'), SFK_POLL_MS: '500', SFK_BEAT_MS: '1000', NO_PROXY: '127.0.0.1,127.0.0.2,localhost', no_proxy: '127.0.0.1,127.0.0.2,localhost', SFK_DATA: '' });
    delete wenv.SFK_DATA;
    return { home, env: wenv, run: () => { const p = spawn(process.execPath, [path.join(APP, 'worker.js')], { env: wenv, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', (b) => { out += b; }); p.stderr.on('data', (b) => { out += b; }); workers.push(p); return { p, out: () => out }; } };
  };
  const pairWorker = async (w) => new Promise((r) => {
    post('/api/workers/pair').then((c) => { const p = spawn(process.execPath, [path.join(APP, 'worker.js'), 'pair', base, c.code], { env: w.env }); let o = ''; p.stdout.on('data', (b) => { o += b; }); p.stderr.on('data', (b) => { o += b; }); p.on('exit', (code) => r({ code, out: o })); });
  });
  try {
    await login();
    section('Σύζευξη υπολογιστή');
    const w1 = startWorker('one');
    const pr = await pairWorker(w1);
    ok(pr.code === 0 && /Έτοιμο/.test(pr.out), 'a computer pairs with the code from Settings → Υπολογιστές', pr.out.trim());
    const conf = JSON.parse(fs.readFileSync(path.join(w1.home, 'worker.json'), 'utf8'));
    ok(conf.token && !String(conf.token).startsWith('sfkw_'), 'its token is kept protected on the computer (not as plain text)');
    let ws = await get('/api/workers');
    ok(ws.workers.length === 1 && ws.workers[0].caps.ramMB > 0, 'the cloud lists it with what it can do', JSON.stringify(ws.workers.map((w) => w.name)));
    ok(ws.workers[0].mode === 'off', 'a newly paired computer starts stopped (uses nothing until switched on)', ws.workers[0].mode);
    const sys = await get('/api/system/status');
    const compItem = sys.items && sys.items.find((x) => x.id === 'computer');
    ok(compItem && (compItem.state === 'offline' || /σταματημένος|κλειστός/.test(compItem.text)), 'Σύστημα: the computer is shown (stopped / closed), in one place with the program, data, AI, research', JSON.stringify(sys.items && sys.items.map((x) => x.id + ':' + x.state)));
    const inst = await post('/api/workers/installer');
    ok((inst.name === 'SF-Kentro-Ypologistis.cmd' && /join %SERVERS%/.test(inst.text) && !/127\.0\.0\.1/.test(inst.text)) || /διεύθυνση που να τη φτάνει/.test(inst.error || ''), 'the file for another computer: addresses it can reach, no code (or said plainly that there is none yet)', JSON.stringify(inst).slice(0, 200));
    const chk = await post('/api/system/check');
    ok(chk.checked && chk.steps.some((x) => x.id === 'queue' && x.ok) && (process.env.COORD_PG
      ? chk.steps.some((x) => x.id === 'db' && x.ok && /γράφει και διαβάζει/.test(x.text)) && chk.steps.some((x) => x.id === 'save' && ['ok', 'unknown'].includes(x.state))
      : chk.steps.some((x) => x.id === 'save' && x.state === 'warn' && /Supabase|GitHub/.test(x.text))), '«Έλεγχος όλων»: real checks — the queue answers; missing Supabase/GitHub settings are plainly warned about (never a green «ok»)', JSON.stringify(chk.steps));
    ok(['ok', 'warn', 'crit', 'unknown'].includes(chk.level) && chk.items.every((x) => ['ok', 'warn', 'crit', 'unknown'].includes(x.level)), 'every line of «Σύστημα» has one of four levels: ΟΚ · ΠΡΟΣΟΧΗ · ΚΡΙΣΙΜΟ · ΑΓΝΩΣΤΟ', JSON.stringify(chk.items.map((x) => x.id + ':' + x.level)));
    // phase 2: the shared log and the bundle for an AI
    const bun = await get('/api/diagnostics/bundle');
    ok(/# SF Κέντρο — πακέτο διάγνωσης/.test(bun.markdown) && /Υπολογιστές/.test(bun.markdown) && !/Test-pass-123456|sfkw_[A-Za-z0-9]{6}/.test(bun.markdown), 'the «πακέτο διάγνωσης για AI»: the state of the moment, no password or token in it', bun.name);
    const evNo = await fetch(base + '/api/worker/event', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sfkw_fake' }, body: JSON.stringify({ code: 'X', message: 'y' }) });
    ok(evNo.status === 401, 'only a paired computer writes into the log');
    const bad = await fetch(base + '/api/diagnostics/nothing-here', { headers: H });
    void bad;
    const rl = await get('/api/system/repairs');
    ok(Array.isArray(rl) && rl.some((x) => x.id === 'queue-sweep'), 'the safe self-repairs are listed (Σύστημα)');
    const rr = await post('/api/system/repair', { id: 'queue-sweep' });
    ok(rr.ran && ['ok', 'warn', 'crit', 'unknown'].includes(rr.after), 'a person runs one at once: done and checked again', JSON.stringify(rr));
    const rbad = await post('/api/system/repair', { id: 'rm -rf' });
    ok(/Άγνωστη ενέργεια/.test(rbad.error || ''), 'an action that is not on the list is refused');
    // (seen 23/11: a computer that did not update) — what it fetched is in the log; the measurement still runs
    {
      const pc = await post('/api/workers/pair');
      const pr2 = await (await fetch(base + '/api/worker/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pc.code, name: 'PC-OLD', caps: { rev: '2026-11-23b', types: ['codes.web'], ramMB: 8000 } }) })).json();
      const WH = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + pr2.token };
      const hi = await (await fetch(base + '/api/worker/hello', { method: 'POST', headers: WH, body: JSON.stringify({ caps: { rev: '2026-11-23b', types: ['codes.web'], ramMB: 8000 } }) })).json();
      const up = await fetch(base + '/api/worker/update', { headers: WH });
      const pack = JSON.parse(require('zlib').gunzipSync(Buffer.from(await up.arrayBuffer())));
      ok(hi.rev === require(APP + '/lib/workerrev') && up.status === 200 && Object.keys(pack.files).every((n) => !n.startsWith('root/')), 'an old computer is told the new version and gets a pack it can take');
      const evs = await get('/api/diagnostics?severity=info&code=WORKER_UPDATE_SENT');
      ok(evs.events.some((e) => /PC-OLD/.test(e.message) && /2026-11-23b/.test(e.message)), 'the log says which computer fetched which version (so a failed update is seen)');
      // (PC-OLD stays «off»: the measurement is queued and said who does it; cancelled at once — no live search here)
      const me = await post('/api/system/measure', { n: 5 });
      ok(me.id && /(ο υπολογιστής|το ίδιο το πρόγραμμα)/i.test(me.who || ''), 'the measurement starts anyway and says who does it and why (with no current computer on: the cloud, with the reason)', me.who);
      await post('/api/jobs/cancel', { id: me.id });
      await post('/api/workers/revoke', { id: pr2.id });
    }
    // (seen 24/11: «only while the program is open» + a screen left idle → the computer cut its 12 jobs in the middle)
    {
      const REV = require(APP + '/lib/workerrev');
      const pc = await post('/api/workers/pair');
      const CAPS = { rev: REV, types: ['research.measure'], ramMB: 8000, slots: 2 };
      const pa = await (await fetch(base + '/api/worker/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pc.code, name: 'PC-APP', caps: CAPS }) })).json();
      const WH = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + pa.token };
      const wpost = async (p, b) => (await fetch(base + p, { method: 'POST', headers: WH, body: JSON.stringify(b || {}) })).json();
      await wpost('/api/worker/hello', { caps: CAPS });
      await post('/api/workers/mode', { id: pa.id, mode: 'app' });
      const me = await post('/api/system/measure', { n: 5 });
      const cl = await wpost('/api/worker/claim', { max: 1, types: ['research.measure'] });
      const mj = (cl.jobs || []).find((x) => x.id === me.id);
      ok(mj && mj.attempt === 1, 'with the program open, the computer «only while the program is open» takes the job', JSON.stringify(cl));
      await sleep(Number(env.SFK_UI_GRACE_MS) + 600); // no screen asks anything now (the program looks closed)
      const h1 = await wpost('/api/worker/hello', { caps: CAPS });
      const c2 = await wpost('/api/worker/claim', { max: 1, types: ['research.measure'] });
      ok(h1.active === true && h1.finishing === 1 && c2.paused, 'the program closed: no new work, but the job it holds is NOT cut — «active» until it ends (also an older worker goes on)', JSON.stringify([h1.active, h1.finishing, c2]));
      const stale = await wpost('/api/worker/heartbeat', { id: mj.id, attempt: mj.attempt + 1 });
      ok(stale.gone, 'a «still working» of another try is not taken');
      const rel = await wpost('/api/worker/release', { id: mj.id, attempt: mj.attempt, why: 'ο υπολογιστής ενημερώνεται' });
      const jr = (await get('/api/jobs')).find((x) => x.id === me.id);
      ok(rel.ok && jr && jr.status === 'queued', 'a computer that has to stop gives the job back at once (to the queue, the try not counted)', JSON.stringify([rel, jr && jr.status]));
      await sleep(Number(env.SFK_UI_GRACE_MS) + 600); // (the look at the jobs above was a screen asking: wait again)
      const h2 = await wpost('/api/worker/hello', { caps: CAPS });
      ok(h2.active === false, 'holding nothing and the program closed: the computer rests', JSON.stringify(h2));
      await post('/api/jobs/cancel', { id: me.id });
      await post('/api/workers/revoke', { id: pa.id });
    }
    const dg = await get('/api/diagnostics?severity=info');
    ok(Array.isArray(dg.events) && dg.summary && typeof dg.summary.by === 'object', 'the log of events is read in one place (Ρυθμίσεις → Σύστημα → Συμβάντα)');
    const upNo = await fetch(base + '/api/worker/update', { headers: { Authorization: 'Bearer sfkw_fake' } });
    ok(upNo.status === 401, 'the worker\'s files for its own update: only for a paired computer (its token)');
    await post('/api/workers/mode', { id: ws.workers[0].id, mode: 'always' });
    const noTok = await fetch(base + '/api/worker/claim', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sfkw_fake' }, body: '{}' });
    ok(noTok.status === 401, 'a computer without a valid token gets nothing');
    const staffNo = await fetch(base + '/api/worker/claim', { method: 'POST', headers: H, body: '{}' });
    ok(staffNo.status === 401, 'a person\'s session cannot use the computers\' door either');

    section('Η έρευνα τιμών γίνεται στον υπολογιστή');
    const r1 = w1.run();
    await sleep(1500);
    let job = await post('/api/market/run', {});
    ok(/στους υπολογιστές/.test(job.label || ''), 'with a computer paired, «Έρευνα τώρα» goes through the shared queue', job.label);
    let end = await until(async () => { const j = await get('/api/jobs/' + job.id); return j.status !== 'running' && j.status !== 'queued' ? j : null; }, 60000);
    ok(end && end.status === 'done' && end.result && end.result.distributed && end.result.complete, 'the research ends, the day is marked done', JSON.stringify(end && [end.status, end.result, end.error]));
    // (1/12 «το κουμπί Έρευνα τιμών δεν κάνει τίποτα») the day's research done: the button answers what it did with the catalogs
    const again = await post('/api/market/run', {});
    ok(again && again.continued === true && typeof again.queued === 'number' && (again.queued > 0 || !!again.why), 'η έρευνα της μέρας έγινε: το κουμπί συνεχίζει τους καταλόγους ή λέει γιατί όχι (όχι σιωπή)', JSON.stringify(again));
    // (1/12 «όλα συγκεντρωτικά, όχι ένα κουμπί εδώ ένα εκεί») the work centre: every pending work in order, each with its button
    const wk = await get('/api/work');
    const ids = wk.steps.map((x) => x.id);
    ok(Array.isArray(wk.now) && ['sync', 'market', 'web', 'fixes'].every((x) => ids.includes(x)) && ids.indexOf('sync') < ids.indexOf('market') && ids.indexOf('market') < ids.indexOf('web') && wk.steps.every((x) => x.title && x.state && (x.button || x.panel || x.state === 'done')) && ['health', 'brands', 'cat-merge', 'cat-desc', 'cat-new'].every((x) => ids.includes(x)), 'Κέντρο εργασιών: όλες οι εκκρεμότητες με σειρά, κατάσταση και κουμπί (ή «Άνοιξε εδώ» — 9/12: Υγεία, Μάρκες, Ενοποίηση, Περιγραφές, Νέες υποκατηγορίες)', JSON.stringify(ids));
    ok(wk.auto && wk.auto.on === false && wk.auto.computers >= 1 && wk.auto.ai && typeof wk.auto.ai.left === 'number', 'Κέντρο AI: ο διακόπτης «Αυτόματα, συνεχώς» και τι μένει στο AI (11/12)', JSON.stringify(wk.auto));
    const au = await post('/api/work/auto', { on: true });
    const wk2 = await get('/api/work');
    const ww = (await get('/api/workers')).workers || [];
    ok(au.ok && au.computers >= 1 && wk2.auto.on === true && ww.filter((w) => !w.revoked).every((w) => w.when && w.when.full), '«Αυτόματα, συνεχώς»: κάθε υπολογιστής στο φουλ όσο είναι ανοιχτός', JSON.stringify([au, wk2.auto && wk2.auto.on]));
    const au2 = await post('/api/work/auto', { on: false });
    ok(au2.ok && (await get('/api/work')).auto.on === false, 'και σβήνει (όπως πριν: νύχτα / αδρανές)');
    const run = await post('/api/work/run', { id: 'web' });
    ok(run && typeof run.text === 'string' && run.text.length > 3, 'το κουμπί «Ξεκίνα τώρα» απαντά τι έκανε (ή γιατί όχι)', JSON.stringify(run));
    const mk = await get('/api/market?site=sf');
    // (the glove pouch is sold by no competitor: it is listed «Χωρίς στοιχεία», for the search on the internet)
    // (30/11: the internet research is fed at once after a finished job — the glove pouch may already have web offers)
    const offers = mk.rows.flatMap((r) => r.competitors).filter((o) => o.shop === 'shop-a');
    const others = mk.rows.flatMap((r) => r.competitors.filter((o) => o.shop !== 'shop-a').map(() => r.name));
    ok(mk.rows.filter((r) => r.competitors.some((o) => o.shop === 'shop-a')).length === 5 && mk.rows.length === 6 && offers.length === 5 && offers.every((o) => o.match === 'exact') && others.every((n) => /GLOVE POUCH/.test(n)), 'every product has the competitor\'s offer, written by the cloud from the computer\'s result', JSON.stringify([mk.rows.length, offers.length, others]));
    const qj = (await get('/api/jobs')).find((x) => x.distributed && !/internet|codes/i.test(String(x.type || '') + ' ' + String(x.label || '')));
    ok(qj && qj.worker === os.hostname() && qj.status === 'completed', 'the job of the competitor was done by the computer (not by the cloud)', JSON.stringify(qj && [qj.worker, qj.status, qj.type, qj.label]));
    await until(() => /εργασία .* παραδόθηκε/.test(r1.out()), 5000);
    ok(/εργασία .* παραδόθηκε/.test(r1.out()), 'the computer reports that it handed in the result');

    section('Έρευνα στο internet από τον υπολογιστή (κωδικός, EAN, φωτογραφίες)');
    const fx = await until(async () => { const v = await get('/api/fixes?group=codes&q=GLOVE'); const c = (v.cards || [])[0]; return c && c.changes.some((x) => x.field === 'sku') ? c : null; }, 120000);
    // (25/12: on GitHub's machine this took 5″ or 52″ by the product's place in the queue, once over the 60″ it had;
    //  when it still does not come, the queue says why)
    if (!fx) console.log('  the queue now: ' + JSON.stringify((await get('/api/jobs')).filter((x) => x.distributed).map((x) => [x.type, x.status, x.attempts, String(x.message || x.msg || x.error || '').slice(0, 80)])));
    const skuFx = fx && fx.changes.find((x) => x.field === 'sku');
    ok(skuFx && skuFx.to === '56423' && skuFx.level === 'high', 'a product without a code gets the maker\'s code from two shops of the internet → sure, for approval', JSON.stringify(skuFx && [skuFx.to, skuFx.level, skuFx.source && skuFx.source.label]));
    const all6 = await get('/api/fixes?q=GLOVE');
    const fields = (all6.cards[0] || { changes: [] }).changes.map((x) => x.field + ':' + x.level);
    // (1/12, independent review — rule 6 «EAN only for the same variant»: our title names no colour and a shop says «Black»,
    // so the EAN may be another colour's — for a look, like the photo, never «sure» by itself)
    ok(fields.some((f) => f.startsWith('images:')) && fields.includes('gtin:medium'), 'the same search brings the EAN and the photo — both for a look: our title names no colour, a shop says «Black» (another variant\'s EAN is possible)', JSON.stringify(fields));
    const wj = (await get('/api/jobs')).find((x) => x.distributed && /internet/.test(x.label || ''));
    ok(wj && wj.worker === os.hostname(), 'the searching was done by the shop\'s computer', JSON.stringify(wj && [wj.worker, wj.status]));
    {
      // (24/11: a click on «Έρευνα» for ONE product waited behind the long batches) — it goes on the quick lane of the
      // computer, and it is written down as the person's research (who, why), apart from the program's
      const q1 = await post('/api/codes/find', { site: 'sf', id: 105, mode: 'full' });
      ok(q1 && q1.type === 'codes.one', 'a click on «Πλήρης έρευνα Internet» for one product → the quick lane of the computer', JSON.stringify(q1 && [q1.type, q1.error]));
      const q1d = await until(async () => { const j = (await get('/api/jobs')).find((x) => x.id === q1.id); return j && ['completed', 'failed'].includes(j.status) ? j : null; }, 90000);
      ok(q1d && q1d.status === 'completed' && q1d.worker === os.hostname(), 'done by the computer\'s quick lane', JSON.stringify(q1d && [q1d.status, q1d.worker, q1d.error]));
      const tr = await get('/api/codes/trace?site=sf&id=105');
      const mine = (tr.runs || []).filter((r) => r.origin === 'manual');
      ok(mine.length >= 1 && mine[mine.length - 1].kind === 'full' && /Πλήρης/.test(mine[mine.length - 1].reason) && mine[mine.length - 1].by === 'admin', 'the research is listed as the person\'s own (who, why), apart from the automatic ones', JSON.stringify(tr.runs));
    }
    ok(webSrv.state.searches >= 1, 'it searched the «internet»');
    // a new shop of the internet counts after a yes for that shop (Τιμές → «Έγκριση τιμών»)
    const gl0 = (await get('/api/market?site=sf&q=GLOVE')).rows[0];
    ok(gl0 && gl0.stats.count === 0 && gl0.competitors.filter((c) => c.web).every((c) => c.flag === 'newshop'), 'before the shops are approved their prices are shown, not counted', JSON.stringify(gl0 && gl0.competitors.map((c) => c.flag)));
    for (const c of (gl0 ? gl0.competitors : []).filter((x) => x.web)) await post('/api/codes/shop', { host: c.shop, answer: 'approve' });
    const gl = (await get('/api/market?site=sf&q=GLOVE')).rows[0];
    const wo = gl && gl.competitors.filter((c) => c.web);
    ok(gl && wo.length === 2 && wo.every((c) => c.match === 'exact' && c.price === 27.9) && gl.stats.count >= 1, 'a product no competitor sells gets its prices from the shops of the internet (2 shops, the same product) → it has a market price (a shop with an English-only page counts as foreign)', JSON.stringify(gl && [gl.stats.count, wo.map((c) => [c.shop, c.flag, c.match, c.inStock, c.note])]));

    section('Το AI (Ollama) του υπολογιστή, για το πρόγραμμα στο cloud');
    const ai = await until(async () => { const r = await fetch(base + '/api/ai/status', { headers: H }); const j = await r.json(); return j && j.models && j.models.length ? j : null; }, 30000);
    ok(ai && ai.models.includes('qwen2.5:7b'), '«Δοκιμή» στις Ρυθμίσεις → AI βρίσκει το Ollama του υπολογιστή (όχι του cloud)', JSON.stringify(ai));
    const aij = (await get('/api/jobs')).find((x) => x.distributed && /AI/.test(x.label || ''));
    ok(!aij || aij.worker === os.hostname(), 'the question went to the computer');
    // the button «Δοκιμή»: the whole way with a REAL generate, through the computer's own AI lane
    await post('/api/settings', { localAI: { enabled: true, url: '', model: 'qwen2.5' } });
    const at = await post('/api/ai/test', {});
    ok(at && at.ok && at.where === 'computer' && at.model === 'qwen2.5:7b' && /Απάντηση: qwen2\.5:7b/.test(at.answer) && at.steps.map((x) => x.id).join(',') === 'computer,reach,models,model,generate,greek', '«Δοκιμή» = cloud → the computer → Ollama: models, the chosen model («qwen2.5» = qwen2.5:7b) and a real answer', JSON.stringify(at && at.steps));
    const gj = (await get('/api/jobs')).filter((x) => x.distributed && /AI/.test(x.label || '') && x.status === 'completed');
    ok(gj.length >= 2 && gj.every((x) => x.worker === os.hostname()), 'the questions were answered by the computer, not the cloud');

    section('Υπολογιστής που σβήνει στη μέση');
    // the next day's research (a new day: the note of the day is reset)
    await post('/api/market/run', {}); // joins nothing (done today): returns at once
    const shopB = await comp(true);
    let comps = JSON.parse(fs.readFileSync(path.join(DATA, 'competitors.json'), 'utf8'));
    await post('/api/competitors', { url: shopB.url.replace('127.0.0.1', 'localhost'), name: 'shop-b', kind: 'woo' }); // another host name: «already in the list» compares host names
    comps = await get('/api/competitors');
    const bId = comps.find((c) => c.name === 'shop-b').id;
    job = await post('/api/market/run', {});
    const taken = await until(async () => { const l = await get('/api/jobs'); const x = l.find((y) => y.distributed && /shop-b/.test(y.label) && y.status === 'running' && y.worker); return x || null; }, 20000);
    ok(!!taken, 'the slow competitor is taken by the computer');
    r1.p.kill('SIGKILL');
    const w2 = startWorker('two');
    await pairWorker(w2);
    for (const x of (await get('/api/workers')).workers) if (x.mode === 'off') await post('/api/workers/mode', { id: x.id, mode: 'always' });
    const r2 = w2.run();
    end = await until(async () => { const j = await get('/api/jobs/' + job.id); return j.status !== 'running' && j.status !== 'queued' ? j : null; }, 60000);
    const bjob = (await get('/api/jobs')).find((y) => y.distributed && /shop-b/.test(y.label));
    ok(end && end.status === 'done' && bjob && bjob.status === 'completed' && bjob.attempts === 2, 'the computer was switched off: its lease ended and another computer finished the job (2nd attempt)', JSON.stringify(bjob && [bjob.status, bjob.attempts, bjob.worker]));
    const mk2 = await get('/api/market?site=sf');
    ok(mk2.rows.filter((r) => !/GLOVE/.test(r.name)).every((r) => r.competitors.filter((c) => c.competitorId === bId).length === 1), 'each product has exactly one offer of that competitor (no double result)');
    void r2;

    // (9/12 «το PC σέρνεται… να πατάω pause») ONE press stops the work of every computer in seconds, and «Συνέχεια»
    //  starts it again — said on the bar of every screen and in the log
    section('(9/12) «Παύση» / «Συνέχεια»: ένα πάτημα, όλοι οι υπολογιστές');
    {
      const t0 = Date.now();
      const pz = await post('/api/pause', { on: true });
      ok(pz.on === true && /Παύση/.test(pz.text || ''), '«Παύση»: answered at once', JSON.stringify(pz));
      const heard = await until(() => /Παύση από το πρόγραμμα: οι εργάτες σταμάτησαν/.test(r2.out()), 12000);
      ok(heard, `the computer stops its workers in seconds, at its next report (${Math.round((Date.now() - t0) / 100) / 10}″)`, r2.out().slice(-400));
      const pu = await get('/api/pulse');
      ok(pu.paused && pu.paused.on && pu.pc.state === 'paused' && pu.lanes.find((l) => l.id === 'web').state === 'paused', 'every screen\'s bar says «Σε παύση»', JSON.stringify([pu.pc, pu.paused]));
      const wr = await post('/api/work/run', { id: 'web' });
      ok(wr.paused && /Συνέχεια/.test(wr.text || ''), 'a research on the computers asked during the pause is answered plainly (it waits for «Συνέχεια»)', JSON.stringify(wr));
      ok((await get('/api/pause')).on === true, 'the pause is kept (GET /api/pause)');
      const t1 = Date.now();
      const rs = await post('/api/pause', { on: false });
      const back = await until(() => /συνέχεια της δουλειάς \(τέλος της παύσης\)/.test(r2.out()), 12000);
      ok(rs.on === false && back, `«Συνέχεια»: the computer starts its workers again (${Math.round((Date.now() - t1) / 100) / 10}″)`, r2.out().slice(-400));
      const ev = await get('/api/diagnostics?severity=info');
      ok(ev.events.some((e) => e.code === 'PAUSE_ON') && ev.events.some((e) => e.code === 'PAUSE_OFF'), 'both are written in the log (Συμβάντα)');
    }

    section('Αφαίρεση υπολογιστή');
    ws = await get('/api/workers');
    // the newest computer («two»), busy or not: a removed computer must stop even in the middle of a job
    const w2id = ws.workers.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0].id;
    await post('/api/workers/revoke', { id: w2id });
    await sleep(2500);
    ok(/αναγνωρίζεται πια/.test(r2.out()) || r2.p.exitCode != null, 'a removed computer is refused at once and stops', r2.out().slice(-200));
    const aud = await get('/api/audit');
    ok(Array.isArray(aud) && aud.some((a) => a.action === 'αφαίρεση υπολογιστή') && aud.some((a) => a.action === 'κωδικός σύζευξης υπολογιστή'), 'the audit log keeps who paired and removed computers', JSON.stringify((aud || []).slice(0, 3).map((a) => a.action)));

    // (audit 23/11: «restore from a copy in database mode has no test of its own») — a copy taken, a setting changed,
    // the copy put back: after a restart (the data come from the database) the restored value is what is there
    const before = (await get('/api/settings')).minShops;
    const bk = await post('/api/backup/make');
    const gz = Buffer.from(await (await fetch(base + bk.url, { headers: H })).arrayBuffer());
    await post('/api/settings', { minShops: before + 3 });
    ok((await get('/api/settings')).minShops === before + 3, 'a setting changed after the copy');
    const rs = await post('/api/backup/upload', { base64: gz.toString('base64') });
    ok(rs && rs.files > 3 && (await get('/api/settings')).minShops === before, 'the copy put back: the setting as it was', JSON.stringify([rs && rs.files, (await get('/api/settings')).minShops]));

    section('Επανεκκίνηση του cloud');
    // (9/12) a computer working when the program goes away some other way (a closed window, a crash): it does not go on
    //  with work nobody can receive — its workers rest after a while (here 3″, really 30″) and start again when it answers
    const w3 = startWorker('three');
    await pairWorker(w3);
    for (const x of (await get('/api/workers')).workers) if (x.mode === 'off') await post('/api/workers/mode', { id: x.id, mode: 'always' });
    w3.env.SFK_LOST_REST_MS = '3000'; w3.env.SFK_LOAD_MS = '1000';
    const r3 = w3.run();
    await until(async () => (await get('/api/workers')).workers.some((x) => x.name && x.online && x.mode === 'always' && (x.caps || {}).rev), 8000);
    await sleep(1500);
    // (9/12 «όταν πατάω τερματισμό να κλείνει κατευθείαν») out in seconds: no full save first — the data stay on the disk
    //  and go to the database after the start (the value restored above is checked right after it)
    const tClose = Date.now(), o3 = r3.out().length;
    const exited = new Promise((r) => server.once('exit', (c) => r(c)));
    server.kill('SIGTERM');
    const code0 = await Promise.race([exited, sleep(15000).then(() => 'still running')]);
    const closeMs = Date.now() - tClose;
    // (Windows ends the program at once, without telling it: no exit code)
    ok((code0 === 0 || (process.platform === 'win32' && code0 === null)) && closeMs < 7000, `the program closes at once (${Math.round(closeMs / 100) / 10}″, code ${code0}) — before: a full save first, 20″ and more`, String(code0));
    // (it hears «κλείνει» in its next report if it was working then, else the silence: both are a rest — never work on)
    const rested = await until(() => /(το πρόγραμμα δεν απαντά \(έκλεισε;\)|το πρόγραμμα κλείνει): οι εργάτες σταμάτησαν/.test(r3.out().slice(o3)), 15000);
    ok(rested, 'the program gone: the computer\'s workers rest (nothing of the computer is used for work nobody receives)', r3.out().slice(-400));
    await startServer(); await login();
    const resumed = await until(() => /συνέχεια της δουλειάς \(το πρόγραμμα απαντά ξανά\)/.test(r3.out().slice(o3)), 20000);
    ok(resumed, 'the program back: the computer works again by itself', r3.out().slice(-400));
    // (9/12) a permit whose timer fired after the rest stopped its runner crashed the whole computer program once
    //  (ERR_IPC_CHANNEL_CLOSED, seen in a full run): through rest and wake it stays up, nothing thrown
    ok(r3.p.exitCode == null && r3.p.signalCode == null && !/ERR_IPC_CHANNEL_CLOSED|Unhandled 'error'/.test(r3.out()), 'rest and wake: the computer\'s program never falls over (a message to a runner already stopped is ignored)', r3.out().slice(-400));
    { const w3id = (await get('/api/workers')).workers.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0].id; await post('/api/workers/revoke', { id: w3id }); await sleep(1500); }
    ok((await get('/api/settings')).minShops === before, 'after a restart the restored data are still there' + (process.env.COORD_PG ? ' (read back from the database)' : ''), String((await get('/api/settings')).minShops));
    ws = await get('/api/workers');
    const mk3 = await get('/api/market?site=sf');
    ok(ws.workers.length === 1 && mk3.rows.filter((r) => r.competitors.length).length >= 5, 'after a restart the computers and the results are still there' + (process.env.COORD_PG ? ' (from the database)' : ''), JSON.stringify([ws.workers.length, mk3.rows.length]));
    // (10/12 «να φυσάει — κάθε έρευνα ή εργασία AI αμέσως») a computer with the REAL pace of asking (15″ between asks,
    //  as on the shop's PC): what a person asks starts at once — it waits ON the line, not 4–15″ for the next ask
    section('(10/12) Άμεσα: ο υπολογιστής περιμένει στη γραμμή — ερώτηση στο AI / έρευνα ενός προϊόντος ξεκινούν αμέσως');
    {
      for (const x of (await get('/api/workers')).workers) await post('/api/workers/revoke', { id: x.id });
      const w4 = startWorker('four');
      w4.env.SFK_POLL_MS = '15000';
      await pairWorker(w4);
      for (const x of (await get('/api/workers')).workers) if (x.mode === 'off') await post('/api/workers/mode', { id: x.id, mode: 'always' });
      const r4 = w4.run();
      await until(async () => (await get('/api/workers')).workers.some((x) => x.online && x.mode === 'always' && ((x.caps || {}).ollamaInfo || {}).ok), 20000); // (its own first word, not the one of the pairing: 2–4″ on a PC with many cores)
      // (its runners asked once at their start and found nothing: before, the AI lane slept 15″ now)
      await sleep(3000);
      const ta = Date.now();
      const at = await post('/api/ai/test', {});
      const aiMs = Date.now() - ta;
      ok(at && at.ok && at.where === 'computer' && aiMs < 5000, `a question to the computer's AI is answered at once (${Math.round(aiMs / 100) / 10}″ — before: up to 15″ more, waiting for the next ask)`, JSON.stringify(at && [at.ok, at.where, at.state, (at.steps || []).filter((x) => !x.ok).map((x) => x.text)]));
      const tq = Date.now();
      const q4 = await post('/api/codes/find', { site: 'sf', id: 105, mode: 'full' });
      const began = await until(async () => { const j = (await get('/api/jobs')).find((x) => x.id === q4.id); return j && j.status !== 'queued' ? j : null; }, 15000);
      const qMs = Date.now() - tq;
      ok(q4 && q4.type === 'codes.one' && began && qMs < 2500, `the research of ONE product a person asked for starts at once (${Math.round(qMs / 100) / 10}″ — before: up to 4″)`, JSON.stringify(began && [began.status, began.worker]));
      const q4d = await until(async () => { const j = (await get('/api/jobs')).find((x) => x.id === q4.id); return j && ['completed', 'failed'].includes(j.status) ? j : null; }, 90000);
      ok(q4d && q4d.status === 'completed' && r4.p.exitCode == null && !/σύνδεση:/.test(r4.out()), 'done, and the waits on the line never showed as a connection error', JSON.stringify([q4d && q4d.status, r4.out().slice(-300)]));
      // switched off and on again from Ρυθμίσεις → Υπολογιστές: it works again at its next load report (3″), not at
      // the next hello (up to 15″)
      const id4 = (await get('/api/workers')).workers.find((x) => x.online).id;
      await post('/api/workers/mode', { id: id4, mode: 'off' });
      const off4 = await until(async () => /σταμάτησε από τις Ρυθμίσεις/.test(r4.out()), 25000);
      const tw = Date.now();
      await post('/api/workers/mode', { id: id4, mode: 'always' });
      const on4 = await until(async () => /άνοιξε από τις Ρυθμίσεις/.test(r4.out()), 20000);
      const wMs = Date.now() - tw;
      ok(off4 && on4 && wMs < 6000, `a computer switched on from the settings works again at once (${Math.round(wMs / 100) / 10}″ — before: up to 15″)`, r4.out().slice(-400));
    }
    shopB.srv.close();
  } finally {
    for (const p of workers) { try { p.kill('SIGKILL'); } catch (_) { /* gone */ } }
    try { server.kill('SIGKILL'); } catch (_) { /* gone */ }
    shopA.srv.close();
    webSrv.srv.close();
    if (fails) console.log(slog.slice(-2000));
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
