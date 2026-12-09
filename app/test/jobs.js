'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// the little shops of the tests run on this machine: the program may open private addresses here (never in use)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — tests of the jobs and of the reading of the two shops (npm test runs them after the others).
// Two little "shops" on 127.0.0.1 that can be told to answer slowly or to break, and the program in server mode.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-jobs-'));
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

/** A WooCommerce Store API with n products. shop.mode: 'ok' | 'break' (a broken answer on page 2) | 'slow' (3 s a page). */
function shop(n, tag) {
  const state = { mode: 'ok', hits: 0 };
  const prod = (i) => ({ id: i, name: `ΦΑΚΟΣ ${tag} MODEL ${i}`, slug: 'p' + i, parent: 0, type: 'simple', variation: '', permalink: `https://${tag}.example/p/${i}`, sku: tag + i, short_description: '', description: '<p>Περιγραφή.</p>', on_sale: false, prices: { price: '1990', regular_price: '1990', currency_minor_unit: 2 }, images: [{ src: `https://${tag}.example/${i}.jpg` }], categories: [{ id: 5, name: 'ΦΑΚΟΙ' }], tags: [], brands: [{ name: 'NITECORE' }], attributes: [], variations: [], is_in_stock: true, is_purchasable: true });
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    state.hits++;
    if (!u.pathname.startsWith('/wp-json/')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html></html>'); }
    const per = Number(u.searchParams.get('per_page') || 100), page = Number(u.searchParams.get('page') || 1);
    let list = [];
    if (u.pathname.endsWith('/products/categories')) list = [{ id: 5, name: 'ΦΑΚΟΙ', slug: 'fakoi', parent: 0, count: n, permalink: '' }];
    else if (u.searchParams.get('type') === 'variation') list = [];
    else for (let i = 1; i <= n; i++) list.push(prod(i));
    const isProducts = u.pathname.endsWith('/products') && u.searchParams.get('type') !== 'variation';
    if (isProducts && state.mode === 'slow') await sleep(3000);
    if (isProducts && state.mode === 'break' && page === 2) { res.writeHead(200, { 'Content-Type': 'application/json', 'X-WP-Total': String(list.length), 'X-WP-TotalPages': String(Math.ceil(list.length / per)) }); return res.end('{"code":"internal_error","message":"database gone"}'); }
    res.writeHead(200, { 'Content-Type': 'application/json', 'X-WP-Total': String(list.length), 'X-WP-TotalPages': String(Math.max(1, Math.ceil(list.length / per))) });
    res.end(JSON.stringify(list.slice((page - 1) * per, page * per)));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, state, url: 'http://127.0.0.1:' + srv.address().port })));
}

(async () => {
  section('Εργασίες: σειρά, προτεραιότητα, άμεση διακοπή');
  const jobs = require(APP + '/lib/jobs');
  jobs.setHeavyLimit(1);
  const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
  const g1 = gate(), order = [];
  const a = jobs.start('heavy-a', 'Πρώτη βαριά', async () => { order.push('a'); await g1.p; }, { heavy: true });
  const auto = jobs.start('heavy-auto', 'Αυτόματη', async () => { order.push('auto'); }, { heavy: true, auto: true });
  const mine = jobs.start('heavy-mine', 'Του χρήστη', async () => { order.push('mine'); }, { heavy: true });
  const light = jobs.start('light', 'Ελαφριά', async () => { order.push('light'); });
  await sleep(30);
  ok(a.status === 'running' && jobs.get(auto.id).status === 'queued' && jobs.get(mine.id).status === 'queued', 'a second heavy job waits in line while the first one runs');
  ok(/Στη σειρά/.test(jobs.get(mine.id).msg) && /Πρώτη βαριά/.test(jobs.get(mine.id).msg), 'the waiting job says what it waits for', jobs.get(mine.id).msg);
  ok(order.includes('light') && jobs.get(light.id).status === 'done', 'a light job (one supplier, one brand) starts at once, also while a heavy one runs');
  ok(jobs.start('heavy-a', 'Πάλι', async () => {}).id === a.id, 'a second request for the same kind gets the job that is already running');
  g1.open(); await sleep(60);
  ok(order.join(',') === 'a,light,mine,auto', 'what a person asked for goes before what the program started by itself', order.join(','));
  // stopping
  let sawAbort = false;
  const g2 = gate();
  const slow = jobs.start('heavy-slow', 'Αργή', async (job) => { job.signal.addEventListener('abort', () => { sawAbort = true; g2.open(); }); await g2.p; return 'x'; }, { heavy: true });
  const waiting = jobs.start('heavy-wait', 'Σε αναμονή', async () => { order.push('never'); }, { heavy: true });
  await sleep(20);
  const t0 = Date.now();
  const w = jobs.cancel(waiting.id);
  ok(w.status === 'cancelled' && !order.includes('never'), 'a job waiting in line is simply taken out');
  const c = jobs.cancel(slow.id);
  ok(c.cancelling === true && /Σταματάει/.test(c.msg) && Date.now() - t0 < 50, 'stopping answers at once: the job says «Σταματάει…» before its work has ended', JSON.stringify({ c: c.cancelling, msg: c.msg }));
  await sleep(40);
  ok(sawAbort && jobs.get(slow.id).status === 'cancelled', 'its open requests are cut and it ends as «cancelled», not as an error', jobs.get(slow.id).status);

  section('Πρόοδος: μετρημένη · φάση χωρίς αριθμό · συνέχεια με αριθμό');
  {
    // one job, its own progress api: the numbers, a phase (saving / rebuilding), and the numbers again
    const g = gate();
    let api = null;
    const pj = jobs.start('phase-test', 'Φάσεις προόδου', async (job) => { api = job; await g.p; return 'ok'; });
    await sleep(10);
    ok(!!api && jobs.get(pj.id).status === 'running', 'the work of a job gets the shared progress api (progress · phase)', api && jobs.get(pj.id).status);
    api.progress(3, 10, 'Διαβάζει…');
    let v = jobs.get(pj.id);
    ok(v.done === 3 && v.total === 10 && v.indet === false && /Διαβάζει/.test(v.msg), 'numeric progress: done / total and the message are kept', JSON.stringify([v.done, v.total, v.indet, v.msg]));
    api.phase('Φύλαξη καταλόγου…');
    v = jobs.get(pj.id);
    ok(v.done === 0 && v.total === 0, 'phase(text) clears the old numbers explicitly (no «10/10» while saving)', JSON.stringify([v.done, v.total]));
    ok(v.indet === true && v.status === 'running' && v.msg === 'Φύλαξη καταλόγου…', 'the screen shows progress WITHOUT a number, the job still runs and says the stage', JSON.stringify([v.indet, v.status, v.msg]));
    api.progress(4, 10, 'Ξανά μέτρηση…');
    v = jobs.get(pj.id);
    ok(v.done === 4 && v.total === 10 && v.indet === false && v.status === 'running', 'numeric progress resumes normally after a phase', JSON.stringify([v.done, v.total, v.indet]));
    api.progress(null, null, 'μόνο μήνυμα');
    v = jobs.get(pj.id);
    ok(v.done === 4 && v.total === 10 && v.msg === 'μόνο μήνυμα', 'existing callers keep working unchanged: null numbers are still ignored', JSON.stringify([v.done, v.total, v.msg]));
    // after a stop, nothing new is written on the card (it says «σταματάει…» until the work ends)
    jobs.cancel(pj.id);
    const before = jobs.get(pj.id);
    api.phase('Αργότερα…');
    api.progress(9, 10, 'Αργότερα…');
    v = jobs.get(pj.id);
    ok(v.done === before.done && v.total === before.total && v.msg === before.msg && v.cancelling === true, 'after a stop, phase() and progress() change nothing (the card keeps «σταματάει…»)', JSON.stringify([v.done, v.total, v.msg]));
    g.open(); await sleep(40);
    ok(jobs.get(pj.id).status === 'cancelled', 'and the job ends as «cancelled»', jobs.get(pj.id).status);
  }

  section('(9/12) «Παύση»: τίποτα μόνο του · ό,τι πατάς εσύ γίνεται κανονικά');
  {
    const pause = require(APP + '/lib/pause');
    const localai = require(APP + '/lib/localai');
    ok(!pause.on() && pause.view().on === false, 'no pause at first');
    // a job of the program working here, and one that only waits for the computers
    const gA = gate(); let sawCancel = false;
    const autoRun = jobs.start('pz-auto', 'Αυτόματη εδώ', async (job) => { job.signal.addEventListener('abort', () => { sawCancel = true; gA.open(); }); await gA.p; }, { auto: true });
    const gW = gate();
    const autoWait = jobs.start('pz-wait', 'Περιμένει τους υπολογιστές', async (job) => { job.waitingOnQueue(); await gW.p; }, { auto: true });
    await sleep(10);
    let heard = null; pause.onChange((on) => { heard = on; });
    pause.set(true, 'tester');
    ok(pause.on() && pause.view().by === 'tester' && heard === true, '«Παύση»: kept in the settings and told (the server stops what runs)');
    const settingsNow = JSON.parse(fs.readFileSync(path.join(process.env.SFK_DATA, 'settings.json'), 'utf8'));
    ok(settingsNow.pause && settingsNow.pause.on === true, 'it stays after a restart (kept with the settings) until «Συνέχεια»');
    const n = jobs.stopAuto();
    await sleep(20);
    ok(n === 1 && sawCancel && jobs.get(autoRun.id).status === 'cancelled' && jobs.get(autoWait.id).status === 'running', 'what the program does by itself HERE stops at once; a job that only waits for the computers stays (the queue gives them nothing)', JSON.stringify([n, jobs.get(autoRun.id).status, jobs.get(autoWait.id).status]));
    let ranAuto = false;
    const skipped = jobs.start('pz-auto2', 'Αυτόματη', async () => { ranAuto = true; }, { auto: true });
    await sleep(10);
    ok(skipped.status === 'paused' && !skipped.id && /Συνέχεια/.test(skipped.msg) && !ranAuto, 'paused: the program starts nothing by itself (said, never run)', JSON.stringify(skipped.status));
    let inside = null;
    const mineJ = jobs.start('pz-mine', 'Του χρήστη', async () => { inside = pause.person(); });
    await sleep(20);
    ok(jobs.get(mineJ.id).status === 'done' && inside === true, 'what a person starts runs as usual — its work counts as «asked by a person»');
    // a heavy job of the program already in line waits while paused; «Συνέχεια» lets it go
    const gH = gate(), ran = [];
    const hp = jobs.start('pz-heavy-mine', 'Βαριά του χρήστη', async () => { ran.push('mine'); await gH.p; }, { heavy: true });
    void hp;
    pause.set(false); const qa = jobs.start('pz-heavy-auto', 'Βαριά αυτόματη', async () => { ran.push('auto'); }, { heavy: true, auto: true }); pause.set(true);
    gH.open(); await sleep(30);
    ok(ran.join(',') === 'mine' && jobs.get(qa.id).status === 'queued', 'a job of the program waiting in line stays in line while paused', JSON.stringify([ran, jobs.get(qa.id).status]));
    // the AI: a question nobody asked is not sent; a person's is answered
    let sent = 0;
    localai.setRemote({ call: async () => { sent++; return { response: 'ok' }; } });
    let e1 = null; try { await localai.ask('x', { force: true, model: 'm' }); } catch (e) { e1 = e; }
    ok(e1 && e1.code === 'paused' && /Συνέχεια/.test(e1.message) && sent === 0, 'paused: a question to the AI that nobody asked is not sent (code «paused» — not written as a failure)', e1 && e1.message);
    const a2 = await pause.as(true, () => localai.ask('x', { force: true, model: 'm' }));
    ok(a2.text === 'ok' && sent === 1, 'a question a person asks is answered also while paused');
    let tagsOk = false; try { await localai.ollamaFetch('http://127.0.0.1:1', '/api/tags', null, { timeout: 200 }); } catch (e) { tagsOk = e.code !== 'paused'; }
    ok(tagsOk, 'a look at the models (not a question) is not held by the pause');
    // «Συνέχεια»
    pause.set(false, 'tester'); jobs.resume(); await sleep(30);
    ok(!pause.on() && heard === false && ran.join(',') === 'mine,auto', '«Συνέχεια»: told, and what waited in line goes on', JSON.stringify(ran));
    const a3 = await localai.ask('x', { force: true, model: 'm' });
    ok(a3.text === 'ok' && sent === 2, 'after «Συνέχεια» the AI answers the program again');
    localai.setRemote(null);
    gW.open(); await sleep(10);
    // the bar on every screen: «Σε παύση» on what only the computers / the program by itself would move
    const PU = require(APP + '/lib/pulse');
    const live = [{ type: 'codes.web', status: 'running', total: 10, done: 2, worker: 'PC' }, { type: 'market.shop', status: 'running', total: 5, done: 1, worker: 'PC' }];
    const pp = PU.build({ paused: { on: true, at: '2026-12-09T10:00:00Z', by: 'admin' }, live, workers: [{ name: 'PC', online: true, active: false, jobs: 2 }], aiOn: true, left: { web: { waiting: 5 } } });
    ok(pp.paused.on && pp.pc.state === 'paused' && pp.lanes.filter((l) => ['ai', 'web', 'market'].includes(l.id)).every((l) => l.state === 'paused' && l.word === 'Σε παύση') && !pp.working, 'the bar: PC and every lane «Σε παύση» (the same word everywhere), nothing «working»', JSON.stringify(pp.lanes.map((l) => l.state)));
    const pm = PU.build({ paused: { on: true }, live: [], program: [{ type: 'codes', label: 'Έρευνα στο internet: ΦΑΚΟΣ', done: 1, total: 3 }], workers: [], aiOn: true });
    ok(pm.lanes.find((l) => l.id === 'web').state === 'working', 'a research a person started during the pause shows as working (it is not hidden under «Σε παύση»)');
    const pc0 = PU.build({ paused: { on: false, closing: true }, live: [], workers: [{ name: 'PC', online: true, active: false }] });
    ok(pc0.closing && /κλείνει/.test(pc0.pc.text) && pc0.paused.on === false, 'closing: the bar says «Το πρόγραμμα κλείνει…»');
    const pn = PU.build({ live, workers: [{ name: 'PC', online: true, active: true, jobs: 2 }], aiOn: true });
    ok(pn.paused.on === false && pn.pc.state === 'working' && pn.lanes.find((l) => l.id === 'web').state === 'working', 'without the pause: as before');
  }

  // an http request is cut by the stop (no waiting for a slow shop)
  const hang = http.createServer(() => { /* never answers */ });
  await new Promise((r) => hang.listen(0, '127.0.0.1', r));
  const H = require(APP + '/lib/http');
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 150);
  let err = null;
  try { await H.get('http://127.0.0.1:' + hang.address().port + '/x', { timeout: 20000, retries: 2, signal: ctl.signal }); } catch (e) { err = e; }
  // Don't assert wall-clock milliseconds here: synchronous work elsewhere in the full test process can delay timers.
  // A hung server plus `cancelled` (rather than the 20 s deadline/retry error) proves that the abort path won.
  ok(err && err.cancelled, 'a request to a shop that does not answer is cut by cancellation, not its 20 s limit or retries', err && err.message);
  hang.close(); if (hang.closeAllConnections) hang.closeAllConnections();
  // a long job reads many pages with the same stop signal: nothing of them may stay attached to it
  {
    const big = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('x'.repeat(400000)); });
    await new Promise((r) => big.listen(0, '127.0.0.1', r));
    const ctl2 = new AbortController();
    const { getEventListeners } = require('events');
    for (let i = 0; i < 20; i++) await H.get('http://127.0.0.1:' + big.address().port + '/p' + i, { signal: ctl2.signal });
    ok(getEventListeners(ctl2.signal, 'abort').length === 0, 'after 20 pages no listener is left on the job\'s stop signal (each one used to keep its page in memory)', String(getEventListeners(ctl2.signal, 'abort').length));
    big.close(); if (big.closeAllConnections) big.closeAllConnections();
  }

  section('Ανταγωνιστές χωρίς WooCommerce: ανάγνωση από τον χάρτη του site, σταδιακά');
  {
    // a little shop like the real ones (OpenCart / PrestaShop): a site map with dates, product pages with the standard block
    const sm = require(APP + '/lib/sitemapcat');
    const shopState = { hits: [], lastmod: {}, price: {} };
    const names = ['fakos-nitecore-mh40-pro', 'sakidio-mil-tec-assault-20l-olive', 'pantelonia-pentagon-ranger-k05007', 'zoni-condor-rigger', 'machairi-morakniv-eldris', 'thiki-5-11-flex-56649', 'skini-campus-rio', 'gantia-mechanix-m-pact'];
    const page = (slug) => `<!doctype html><html><head><title>${slug}</title><script type="application/ld+json">{"@type":"Organization","name":"Shop"}</script>
      <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: slug.replace(/-/g, ' ').toUpperCase(), sku: 'S-' + slug.length, mpn: 'M' + slug.length, gtin13: '4046872358951', brand: { '@type': 'Brand', name: slug.split('-')[1] }, image: ['https://shop.example/' + slug + '.webp'], offers: { '@type': 'Offer', priceCurrency: 'EUR', price: String(shopState.price[slug] || 40), availability: slug === 'skini-campus-rio' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock' } })}</script></head><body>${'x'.repeat(2000)}</body></html>`;
    const srv = http.createServer((req, res) => {
      const u = req.url;
      shopState.hits.push(u);
      const host = 'http://127.0.0.1:' + srv.address().port;
      if (u === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('User-agent: *\nSitemap: ' + host + '/sitemap.xml\n'); }
      if (u === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end(`<?xml version="1.0"?><sitemapindex><sitemap><loc>${host}/sitemap/categories.xml</loc></sitemap><sitemap><loc>${host}/sitemap/products.xml</loc></sitemap></sitemapindex>`); }
      if (u === '/sitemap/products.xml') {
        res.writeHead(200, { 'Content-Type': 'application/xml' });
        return res.end('<?xml version="1.0"?><urlset>' + names.map((n) => `<url><loc>${host}/el/eidi/${n}</loc><lastmod>${shopState.lastmod[n] || '2026-11-01T10:00:00Z'}</lastmod></url><url><loc>${host}/en/gear/${n}</loc><lastmod>2026-11-01T10:00:00Z</lastmod></url>`).join('') + `<url><loc>${host}/el/eidi/arthro-gia-to-camping</loc><lastmod>2026-11-01T10:00:00Z</lastmod></url></urlset>`);
      }
      const slug = u.split('/').pop();
      if (slug === 'arthro-gia-to-camping') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><body>Άρθρο</body></html>'); }
      if (!names.includes(slug)) { res.writeHead(404); return res.end('no'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page(slug));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const c = { id: 'smx', name: 'shop', url: 'http://127.0.0.1:' + srv.address().port, kind: 'sitemap' };
    const pagesHit = () => shopState.hits.filter((h) => h.startsWith('/el/') || h.startsWith('/en/')).length;
    const pr = await sm.probe(c, {});
    ok(pr.ok && pr.sitemaps.length === 1 && pr.sample && pr.sample.p === 40, 'a shop without a product list is recognised by its site map and the standard product block of its pages', JSON.stringify(pr).slice(0, 160));
    shopState.hits = [];
    // only pages that look like our products: everything but the tent and the belt
    const want = (t) => !(t.has('SKINI') || t.has('ZONI') || t.has('ARTHRO'));
    let st = await sm.sync(c, null, { want, budget: 3, gap: 0 });
    ok(st.opened === 3 && st.products.length === 3 && st.left === 3 && st.wanted === 6, 'a run opens only as many pages as it is allowed (3 of the 6 that look like our products), and says how many are left', JSON.stringify([st.opened, st.products.length, st.left, st.wanted]));
    ok(!shopState.hits.some((h) => h.startsWith('/en/')) && !shopState.hits.some((h) => /skini|zoni|arthro/.test(h)), 'pages in another language and pages that do not look like our products are never opened');
    const p0 = st.products[0];
    ok(p0.n && p0.s && p0.m && p0.g === '4046872358951' && p0.b && p0.p === 40 && p0.st === true && /\.webp$/.test(p0.i) && p0.t, 'each product comes with name, code, maker code, EAN, brand, price, stock and photo', JSON.stringify(p0).slice(0, 200));
    // the next run goes on with the rest and opens nothing twice
    let before = pagesHit();
    st = await sm.sync(c, st, { want, budget: 10, gap: 0 });
    ok(st.products.length === 6 && st.left === 0 && pagesHit() - before === 3, 'the next run goes on with the pages that were left; nothing is opened twice', JSON.stringify([st.products.length, st.left, pagesHit() - before]));
    // (2/12 «optics-trade το κάνει συνέχεια») pages read once but now old (> 6 days) are not «work left» for the
    // catalog's continuation: only pages never read or changed by the shop count — the rest is the daily re-reading
    {
      const aged = JSON.parse(JSON.stringify(st));
      for (const u of Object.keys(aged.pages)) aged.pages[u].at = new Date(Date.now() - 10 * 864e5).toISOString();
      const st2 = await sm.sync(c, aged, { want, budget: 2, gap: 0 });
      ok(st2.leftNew === 0 && st2.left > 0, 'μόνο παλιές σελίδες (>6 μέρες): «νέες που μένουν» 0 — ο κατάλογος είναι ολόκληρος, χωρίς ατέλειωτη «συνέχεια»', JSON.stringify([st2.leftNew, st2.left]));
    }
    // nothing changed in the shop: nothing is opened
    before = pagesHit();
    st = await sm.sync(c, st, { want, budget: 10, gap: 0 });
    ok(pagesHit() === before && st.products.length === 6, 'when the shop has changed nothing (dates in its site map), no page is opened again');
    // the shop changes one price: only that page is opened
    shopState.lastmod['machairi-morakniv-eldris'] = '2026-11-16T09:00:00Z'; shopState.price['machairi-morakniv-eldris'] = 33;
    before = pagesHit();
    st = await sm.sync(c, st, { want, budget: 10, gap: 0 });
    ok(pagesHit() - before === 1 && st.products.find((x) => /ELDRIS/.test(x.n)).p === 33, 'a page the shop changed is opened again, and only that one: the new price is read', String(pagesHit() - before));
    // stopped in the middle: what was read stays
    let saved = null, stop = false;
    const first = await sm.sync(c, null, { want, budget: 10, gap: 0, cancelled: () => stop, onProgress: (d) => { if (d >= 2) stop = true; }, save: async (x) => { saved = x; } });
    ok(first.opened >= 2 && first.opened < 6 && first.products.length === first.opened, 'stopped in the middle: the pages read so far are kept (the run can go on later)', JSON.stringify([first.opened, first.products.length]));
    // (1/12 «optics-trade 606/2.500 σε 13′ με έναν εργάτη») a shop that answers fast and clean is read faster (up to 3
    // pages in flight, a shorter gap); one 429 brings it back to one page at the polite gap — the run goes on
    {
      const many = Array.from({ length: 70 }, (_, i) => 'sakidio-test-' + i);
      let tooMany = 0, inFlight = 0, peak = 0;
      const fast = http.createServer((req, res) => {
        const host = 'http://127.0.0.1:' + fast.address().port;
        if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end('<?xml version="1.0"?><urlset>' + many.map((n) => `<url><loc>${host}/el/${n}</loc></url>`).join('') + '</urlset>'); }
        const slug = req.url.split('/').pop();
        if (slug === 'sakidio-test-40' && !tooMany++) { res.writeHead(429); return res.end('slow down'); }
        inFlight++; peak = Math.max(peak, inFlight);
        setTimeout(() => { inFlight--; res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page(slug)); }, 120);
      });
      await new Promise((r) => fast.listen(0, '127.0.0.1', r));
      process.env.SFK_SITEMAP_MIN_GAP = '40';
      const t0 = Date.now();
      const sf = await sm.sync({ id: 'fast', name: 'fast', url: 'http://127.0.0.1:' + fast.address().port, kind: 'sitemap', sitemaps: ['http://127.0.0.1:' + fast.address().port + '/sitemap.xml'] }, null, { budget: 70, gap: 160 });
      const ms = Date.now() - t0;
      delete process.env.SFK_SITEMAP_MIN_GAP;
      fast.close();
      ok(sf.opened === 70 && peak >= 2 && sf.products.length >= 68, 'κατάστημα που απαντά γρήγορα: έως 3 σελίδες μαζί (όχι μία-μία) — και ένα 429 στη μέση δεν σταματά την ανάγνωση', JSON.stringify({ opened: sf.opened, peak, products: sf.products.length, ms }));
    }
    // a product taken off the shop's site map leaves the catalog
    names.splice(names.indexOf('gantia-mechanix-m-pact'), 1);
    st = await sm.sync(c, st, { want, budget: 10, gap: 0 });
    ok(!st.products.some((x) => /MECHANIX/.test(x.n)) && st.products.length === 5, 'a product the shop removed leaves the catalog');
    ok(sm.productOf('<html><meta property="og:title" content="Φακός X"><meta property="product:price:amount" content="19.90"><meta property="product:availability" content="out of stock"></html>', 'u').st === false && sm.productOf('<html><body>article</body></html>', 'u') === null, 'a page with the price only in its meta tags is read too; a page without a product gives nothing');
    // a site that stops sending its map in the middle never holds the research
    {
      const stall = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.write('<?xml version="1.0"?><urlset>' + '<url><loc>http://x/el/a/fakos-nitecore-mh40</loc></url>'.repeat(3)); /* …and nothing more, never ends */ });
      await new Promise((r) => stall.listen(0, '127.0.0.1', r));
      const got = [];
      const t3 = Date.now();
      await sm.eachUrl('http://127.0.0.1:' + stall.address().port + '/sitemap.xml', (loc) => got.push(loc), { idleMs: 400 });
      ok(Date.now() - t3 < 3000 && got.length === 3, 'a site map that stops in the middle: what came is kept, and the reading goes on after a short wait (not for ever)', `${Date.now() - t3} ms, ${got.length} addresses`);
      stall.close(); if (stall.closeAllConnections) stall.closeAllConnections();
    }
    // a slow shop gets a time limit per run; the rest of its pages wait for the next run
    {
      const slowState = await sm.sync(c, null, { want, budget: 10, gap: 0, maxMs: 1 });
      ok(slowState.opened <= 1 && slowState.left >= 4, 'a shop that takes long stops at its time limit and keeps the rest for the next run', JSON.stringify([slowState.opened, slowState.left]));
    }
    void saved;
    srv.close(); if (srv.closeAllConnections) srv.closeAllConnections();
  }

  section('Ανάγνωση των δύο sites: το καθένα ξεχωριστά');
  const sf = await shop(250, 'sf'), st = await shop(180, 'st');
  fs.writeFileSync(path.join(process.env.SFK_DATA, 'settings.json'), JSON.stringify({ firstRunDone: true, sites: { sf: { name: 'SpecialForces', url: sf.url }, st: { name: 'Στρατιωτικά Είδη', url: st.url } } }));
  const port = 19000 + Math.floor(Math.random() * 900);
  const env = Object.assign({}, process.env, { SFK_MODE: 'server', SFK_PORT: String(port), SFK_NO_AUTOSYNC: '1', SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: 'Test-pass-123456', SFK_SMALL: '1', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' });
  let child, log = '';
  const startServer = async () => {
    log = '';
    child = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (b) => { log += b; }); child.stderr.on('data', (b) => { log += b; });
    for (let i = 0; i < 80 && !/Ready:/.test(log); i++) await sleep(100);
  };
  await startServer();
  const base = `http://127.0.0.1:${port}`;
  let HD = null;
  const login = async () => { const li = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'Test-pass-123456' }) }); HD = { Cookie: (li.headers.get('set-cookie') || '').split(';')[0], 'X-SFK': (await li.json()).csrf, 'Content-Type': 'application/json' }; };
  const get = async (p) => (await fetch(base + p, { headers: HD })).json();
  const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: HD, body: JSON.stringify(b || {}) })).json();
  const until = async (fn, ms) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(150); } };
  const jobEnd = (id, ms) => until(async () => { const j = await get('/api/jobs/' + id); return j.status !== 'running' && j.status !== 'queued' ? j : null; }, ms || 60000);
  try {
    await login();
    let s = (await get('/api/state')).summary;
    ok(s.sf.read === null && s.st.read === null && !s.sf.syncedAt, 'before any reading: both sites say "not read yet"');
    // 1. both fine
    let job = await post('/api/sync', { full: true });
    let end = await jobEnd(job.id);
    s = (await get('/api/state')).summary;
    ok(end && end.status === 'done' && s.sf.read.state === 'ok' && s.st.read.state === 'ok', 'both sites read: each has its own record «ολοκληρώθηκε»', end && end.status + ' ' + JSON.stringify(end.error));
    ok(s.sf.read.products === 250 && s.sf.read.expected === 250 && s.st.read.products === 180 && s.sf.products === 250 && s.st.products === 180, 'each with its own number of products (and how many the site says it has)', JSON.stringify([s.sf.read.products, s.sf.read.expected, s.st.read.products]));
    ok(s.sf.read.mode === 'full' && !!s.sf.read.endedAt && !!s.sf.read.lastOkAt && s.sf.read.seconds >= 0, 'with when it ended, what kind of reading it was and how long it took');
    const okAt = s.st.syncedAt;
    // 2. the second shop breaks in the middle
    st.state.mode = 'break';
    job = await post('/api/sync', { full: true });
    end = await jobEnd(job.id);
    s = (await get('/api/state')).summary;
    ok(s.sf.read.state === 'ok' && s.st.read.state === 'failed', 'one site fails, the other does not: SpecialForces «ολοκληρώθηκε», Στρατιωτικά Είδη «απέτυχε»', JSON.stringify([s.sf.read.state, s.st.read.state]));
    ok(/σελίδα 2/.test(s.st.read.error) && /μισός κατάλογος/.test(s.st.read.error), 'the failure says what happened, in plain words', s.st.read.error);
    ok(s.st.products === 180 && s.st.syncedAt === okAt && s.st.read.lastOkProducts === 180, 'a broken reading is never kept as a whole one: the last good data (180 products) stays', JSON.stringify([s.st.products, s.st.read.lastOkProducts]));
    ok(end && end.status === 'done' && end.result.st.error && !end.result.sf.error, 'the job itself ends normally and reports the failed site', end && end.status);
    // 3. stopping a reading
    st.state.mode = 'ok'; sf.state.mode = 'slow';
    job = await post('/api/sync', { full: true });
    await until(async () => (await get('/api/state')).summary.sf.read.state === 'running', 5000);
    s = (await get('/api/state')).summary;
    ok(s.sf.read.state === 'running', 'while a site is being read its record says «διαβάζεται τώρα»');
    const t2 = Date.now();
    const c2 = await post('/api/jobs/cancel', { id: job.id });
    const answered = Date.now() - t2;
    end = await jobEnd(job.id, 5000);
    const total = Date.now() - t2;
    ok(c2.cancelling === true && answered < 500, 'stop: the answer comes at once (the screen shows «σταματάει…»)', answered + ' ms');
    ok(end && end.status === 'cancelled' && total < 2000, 'and the reading really ends in under 2 s, although the shop needs 3 s a page', `${total} ms, ${end && end.status}`);
    s = (await get('/api/state')).summary;
    ok(s.sf.read.state === 'cancelled' && s.sf.products === 250 && s.st.read.state !== 'running', 'the stopped site says «σταμάτησε» and keeps its last good data; nothing is left "running"', JSON.stringify([s.sf.read.state, s.st.read.state]));
    // 4. the program stops in the middle of a reading
    job = await post('/api/sync', { sites: ['sf'], full: true });
    await until(async () => (await get('/api/state')).summary.sf.read.state === 'running', 5000);
    child.kill('SIGKILL'); await sleep(300);
    sf.state.mode = 'ok';
    await startServer(); await login();
    s = (await get('/api/state')).summary;
    ok(s.sf.read.state === 'failed' && /Διακόπηκε/.test(s.sf.read.error) && s.sf.products === 250, 'the program was stopped during a reading: after the restart the site says so (not "running" for ever)', JSON.stringify(s.sf.read));
    // 5. and reads fine again, one site only
    job = await post('/api/sync', { sites: ['sf'] });
    end = await jobEnd(job.id);
    s = (await get('/api/state')).summary;
    ok(end && end.status === 'done' && s.sf.read.state === 'ok' && s.sf.read.products === 250, 'reading one site again puts it right');
  } finally {
    try { child.kill('SIGKILL'); } catch (_) { /* gone */ }
    sf.srv.close(); st.srv.close();
    if (sf.srv.closeAllConnections) { sf.srv.closeAllConnections(); st.srv.closeAllConnections(); }
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
