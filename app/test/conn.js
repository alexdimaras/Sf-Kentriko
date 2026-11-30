'use strict';
// SF Κέντρο — η σύνδεση με το πρόγραμμα, σε πραγματικό browser (30/11, «ξυπνάει… → δεν απαντά»).
// Ο πραγματικός server (server.js, λειτουργία server με σύνδεση χρήστη) πίσω από διευθύνσεις που προσομοιώνονται με
// το δίκτυο του Chromium: η πόρτα του Render (ζωντανή / σε αναστολή — η ΑΚΡΙΒΗΣ απάντηση της 30/11 — / πόρτα προς το
// PC), παλιός σύνδεσμος Cloudflare (530 / 1033), νέος σύνδεσμος. Μετριούνται οι χρόνοι.
// Επίσης: ο επόπτης του συνδέσμου (lib/tunnel.js) με ψεύτικο cloudflared.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SUSPENDED = '<!DOCTYPE html>\n<html lang="en">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>Service Suspended</title>\n</head>\n<body>\nThis service has been suspended by its owner.\n</body>\n</html>\n';
const CF1033 = '<!DOCTYPE html><html><head><title>Cloudflare Tunnel error | old.trycloudflare.com | Cloudflare</title></head><body>error code: 1033</body></html>';

function startServer(dataDir, port, extra) {
  fs.mkdirSync(dataDir, { recursive: true });
  const env = Object.assign({}, process.env, { SFK_DATA: dataDir, APPDATA: dataDir + '-cfg', SFK_MODE: 'server', SFK_PORT: String(port), SFK_NO_AUTOSYNC: '1', SFK_NO_OPEN: '1', SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: 'Test-pass-123456', SFK_PHOTO_HASH: '0', SFK_TUNNEL: '0' }, extra || {});
  delete env.SFK_LOCAL; delete env.RENDER;
  const c = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  c.out = ''; c.stdout.on('data', (d) => { c.out += d; }); c.stderr.on('data', (d) => { c.out += d; });
  return c;
}
async function waitUp(port, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const r = await fetch(`http://127.0.0.1:${port}/healthz`); if (r.status) return Date.now() - t0; } catch (_) { /* not yet */ } await sleep(150); } return -1; }
const freePort = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-conn-'));
  const port = await freePort();
  let srv = startServer(path.join(tmp, 'pc'), port);
  const up = await waitUp(port, 30000);
  ok(up >= 0, `ο server του PC απαντά στο /healthz (${up} ms από την εκκίνηση)`);

  section('Ελαφρύς έλεγχος υγείας: /healthz (ζει) και /readyz (έτοιμο για εντολές), δημόσιοι, χωρίς δεδομένα');
  {
    const h = await fetch(`http://127.0.0.1:${port}/healthz`, { headers: { Origin: 'https://other.trycloudflare.com' } });
    const j = await h.json();
    ok(h.status === 200 && j.app === 'sf-kentro' && h.headers.get('access-control-allow-origin') === '*', '/healthz: 200, ποιος είναι, CORS για άλλη διεύθυνση (χωρίς cookie)', JSON.stringify(j));
    ok(!('user' in j) && !('csrf' in j), '/healthz δεν λέει τίποτα για χρήστη ή κλειδί');
    let r = null; for (let i = 0; i < 60; i++) { r = await fetch(`http://127.0.0.1:${port}/readyz`); if (r.status === 200) break; await sleep(500); }
    ok(r && r.status === 200, '/readyz → 200 όταν φορτώσουν τα δεδομένα (πριν: 503 με το στάδιο)');
    const t0 = Date.now(); for (let i = 0; i < 20; i++) await fetch(`http://127.0.0.1:${port}/healthz`); const per = (Date.now() - t0) / 20;
    ok(per < 50, `/healthz γρήγορο: ${per.toFixed(1)} ms ανά αίτημα`);
  }

  // the door (Render) and the PC links, simulated in the browser's network
  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (_) { /* below */ }
  if (!chromium) {
    // (never silent: the browser scenarios need Playwright — CI installs it in its own step)
    console.log('\n  ΠΑΡΑΛΕΙΦΘΗΚΑΝ τα σενάρια 1–8 σε browser: δεν υπάρχει Playwright εδώ (npm i --no-save playwright && npx playwright install chromium).');
    if (process.env.SFK_REQUIRE_BROWSER === '1') { fails++; console.log('  FAIL ζητήθηκε browser (SFK_REQUIRE_BROWSER=1)'); }
  }
  if (chromium) {
  const browser = await chromium.launch();
  const state = { door: 'app', old: 'gone', sessionHits: 0, starting: 0, gwPhone: 'https://new-pc.trycloudflare.com', gwFresh: true };
  const proxy = async (route, base) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.pathname === '/api/session') state.sessionHits++;
    const headers = Object.assign({}, req.headers()); delete headers.origin; delete headers.host;
    try {
      const resp = await route.fetch({ url: `http://127.0.0.1:${port}${u.pathname}${u.search}`, headers });
      await route.fulfill({ response: resp });
    } catch (e) { await route.abort('connectionrefused').catch(() => {}); }
  };
  async function newPage() {
    const ctx = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 780 } });
    await ctx.route('https://sf-kentro.onrender.com/**', async (route) => {
      const u = new URL(route.request().url());
      if (state.door === 'app') return proxy(route);
      if (state.door === 'suspended') return route.fulfill({ status: 503, contentType: 'text/html; charset=utf-8', body: SUSPENDED });
      if (state.door === 'gateway') {
        const st = { app: 'sf-kentro', gateway: true, phone: state.gwPhone, fresh: state.gwFresh, at: new Date().toISOString(), host: 'STUDIODESKTOP' };
        if (u.pathname.startsWith('/api/')) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify(Object.assign({ error: 'Το πρόγραμμα τρέχει στον υπολογιστή.' }, st)) });
        if (u.pathname === '/healthz' || u.pathname === '/ping') return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(st) });
        if (u.pathname === '/sw.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: require(APP + '/lib/gateway').retireWorker() });
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: require(APP + '/lib/gateway').page({ mode: 'pc', phone: state.gwPhone, at: new Date().toISOString() }) });
      }
      return route.abort('connectionrefused');
    });
    await ctx.route('https://old-pc.trycloudflare.com/**', (route) => (state.old === 'gone' ? route.fulfill({ status: 530, contentType: 'text/html', body: CF1033 }) : proxy(route)));
    await ctx.route('https://new-pc.trycloudflare.com/**', (route) => {
      const u = new URL(route.request().url());
      if (state.starting > Date.now() && u.pathname === '/api/session') { state.sessionHits++; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'ξεκινάει', starting: true, stage: 'φέρνει τα δεδομένα από τη βάση', since: 3 }) }); }
      return proxy(route);
    });
    const page = await ctx.newPage();
    return { ctx, page };
  }
  const loginShown = (page, ms) => page.waitForSelector('input[type=password]', { timeout: ms }).then(() => true).catch(() => false);

  section('1. Πρόγραμμα ήδη ενεργό: σύνδεση αμέσως, καμία μπάρα «ξυπνάει»');
  {
    const { ctx, page } = await newPage();
    const t0 = Date.now();
    await page.goto('https://new-pc.trycloudflare.com/');
    const shown = await loginShown(page, 15000);
    const ms = Date.now() - t0;
    ok(shown, `η οθόνη σύνδεσης εμφανίζεται σε ${ms} ms`);
    ok(!(await page.$('.connbar')), 'καμία μπάρα αναμονής');
    ok(await page.$eval('#conndot', (d) => d.dataset.state).catch(() => '') === 'ok', 'η κουκκίδα σύνδεσης λέει «συνδεδεμένο»');
    await ctx.close();
  }

  section('2. Το cloud σε αναστολή (η ακριβής απάντηση της 30/11), η σελίδα από τη μνήμη του κινητού → ο υπολογιστής κατευθείαν');
  {
    const { ctx, page } = await newPage();
    state.door = 'app';
    await page.goto('https://sf-kentro.onrender.com/');
    await loginShown(page, 15000);
    // the PC's link is known to this device (learnt at an earlier connection)
    await page.evaluate(() => localStorage.setItem('sfk:addrs', JSON.stringify({ door: 'https://sf-kentro.onrender.com', pcs: [{ url: 'https://new-pc.trycloudflare.com', at: new Date().toISOString() }] })));
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => null);
    const cached = await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
    state.door = 'suspended';
    const t0 = Date.now();
    await page.reload();
    const moved = await page.waitForURL(/new-pc\.trycloudflare\.com/, { timeout: 30000 }).then(() => true).catch(() => false);
    const ms = Date.now() - t0;
    ok(moved, `πηγαίνει στον υπολογιστή σε ${ms} ms (η σελίδα ${cached ? 'ήρθε από τη μνήμη της συσκευής' : 'ήρθε από το δίκτυο'})`, page.url());
    ok(moved && await loginShown(page, 15000), 'και συνδέεται εκεί');
    await ctx.close();
  }

  section('2β. Το cloud σε αναστολή και ΚΑΜΙΑ γνωστή διεύθυνση: λέει την αιτία, δεν λέει «ξυπνάει», έχει «Σύνδεση τώρα» / «Νέος σύνδεσμος»');
  {
    const { ctx, page } = await newPage();
    state.door = 'app';
    await page.goto('https://sf-kentro.onrender.com/');
    await loginShown(page, 15000);
    await page.evaluate(() => localStorage.removeItem('sfk:addrs'));
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => null);
    state.door = 'suspended';
    await page.reload();
    const txt = await page.waitForSelector('.connbar', { timeout: 15000 }).then((e) => e.textContent()).catch(() => '');
    ok(/αναστολή/.test(txt) && !/ξυπνάει/.test(txt), 'η μπάρα λέει «σε αναστολή», όχι «ξυπνάει»', txt);
    ok(/Σύνδεση τώρα/.test(txt) && /Νέος σύνδεσμος/.test(txt), 'κουμπιά επανασύνδεσης και νέου συνδέσμου');
    // the owner pastes the PC's link (from the PC's Σύστημα)
    page.once('dialog', (d) => d.accept('https://new-pc.trycloudflare.com'));
    await page.click('.connbar button:nth-of-type(2)');
    ok(await page.waitForURL(/new-pc/, { timeout: 15000 }).then(() => true).catch(() => false), '«Νέος σύνδεσμος…» → ανοίγει τον υπολογιστή');
    await ctx.close();
  }

  section('3. Η πόρτα του cloud (το PC είναι το πρόγραμμα): από σελίδα κρατημένη στο κινητό → στον σύνδεσμο του PC');
  {
    const { ctx, page } = await newPage();
    state.door = 'app';
    await page.goto('https://sf-kentro.onrender.com/');
    await loginShown(page, 15000);
    await page.evaluate(() => localStorage.removeItem('sfk:addrs'));
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => null);
    state.door = 'gateway'; state.gwFresh = true;
    const t0 = Date.now();
    await page.reload();
    const moved = await page.waitForURL(/new-pc\.trycloudflare\.com/, { timeout: 20000 }).then(() => true).catch(() => false);
    ok(moved, `από την πόρτα στον υπολογιστή σε ${Date.now() - t0} ms (πριν: 3 λεπτά «ξυπνάει» και «δεν απαντά»)`);
    await ctx.close();
  }

  section('4. Παλιός σύνδεσμος του PC (Cloudflare 530/1033 μετά από επανεκκίνηση) → η πόρτα δίνει τον νέο');
  {
    const { ctx, page } = await newPage();
    state.old = 'alive';
    await page.goto('https://old-pc.trycloudflare.com/');
    await loginShown(page, 15000);
    await page.evaluate(() => localStorage.setItem('sfk:addrs', JSON.stringify({ door: 'https://sf-kentro.onrender.com', pcs: [{ url: 'https://old-pc.trycloudflare.com', at: new Date().toISOString() }] })));
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => null);
    state.old = 'gone'; state.door = 'gateway';
    const t0 = Date.now();
    await page.reload();
    const moved = await page.waitForURL(/new-pc\.trycloudflare\.com/, { timeout: 30000 }).then(() => true).catch(() => false);
    ok(moved, `παλιός σύνδεσμος → νέος σε ${Date.now() - t0} ms`, page.url());
    await ctx.close();
  }

  section('5. Το πρόγραμμα ξεκινάει (φέρνει δεδομένα): λέει το στάδιο, συνδέεται μόνο του χωρίς «Ξαναδοκίμασε»');
  {
    const { ctx, page } = await newPage();
    state.starting = Date.now() + 7000;
    const t0 = Date.now();
    await page.goto('https://new-pc.trycloudflare.com/');
    const txt = await page.waitForSelector('.connbar', { timeout: 8000 }).then((e) => e.textContent()).catch(() => '');
    ok(/ξεκινάει: φέρνει τα δεδομένα από τη βάση/.test(txt), 'η μπάρα λέει το πραγματικό στάδιο', txt);
    ok(await loginShown(page, 20000), `συνδέθηκε μόνο του σε ${Date.now() - t0} ms (εκκίνηση 7″)`);
    ok(!(await page.$('.connbar')), 'η μπάρα έφυγε');
    await ctx.close();
  }

  section('6. Χωρίς internet στη συσκευή και επαναφορά');
  {
    const { ctx, page } = await newPage();
    await page.goto('https://new-pc.trycloudflare.com/');
    await loginShown(page, 15000);
    await ctx.setOffline(true);
    page.reload().catch(() => {});
    await sleep(2500);
    await ctx.setOffline(false);
    const back = await loginShown(page, 20000);
    ok(back, 'μετά την επαναφορά του internet η σελίδα συνδέεται χωρίς κλικ');
    await ctx.close();
  }

  section('7. Πολλές ταυτόχρονες αιτήσεις όταν χαθεί το πρόγραμμα: ΜΙΑ προσπάθεια επανασύνδεσης');
  {
    const { ctx, page } = await newPage();
    await page.goto('https://new-pc.trycloudflare.com/');
    await loginShown(page, 15000);
    state.door = 'suspended';
    const before = state.sessionHits;
    await page.evaluate(() => { for (let i = 0; i < 8; i++) Conn.lost('test'); });
    await sleep(1500);
    const n = state.sessionHits - before;
    ok(n <= 2, `8 «χάθηκε» μαζί → ${n} αιτήσεις σύνδεσης (καμία διπλή προσπάθεια)`);
    await ctx.close();
  }

  section('8. Επανεκκίνηση του προγράμματος στο PC: η ανοιχτή σελίδα επανέρχεται μόνη της');
  {
    // (straight to the program: the live line (SSE) cannot pass through the simulated network of the test)
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForSelector('input[name=user], input[type=text]', { timeout: 15000 }).catch(() => null);
    await page.fill('input[type=text]', 'admin').catch(() => {});
    await page.fill('input[type=password]', 'Test-pass-123456').catch(() => {});
    await page.keyboard.press('Enter');
    const inside = await page.waitForSelector('#nav a, #nav button', { timeout: 20000 }).then(() => true).catch(() => false);
    ok(inside, 'σύνδεση χρήστη');
    await page.waitForFunction(() => document.getElementById('conndot').dataset.state === 'ok', null, { timeout: 15000 }).catch(() => null);
    srv.kill(); await new Promise((r) => srv.once('exit', r));
    const lostSeen = await page.waitForFunction(() => document.getElementById('conndot').dataset.state !== 'ok', null, { timeout: 15000 }).then(() => true).catch(() => false);
    ok(lostSeen, 'η κουκκίδα δείχνει «επανασύνδεση» όταν πέσει το πρόγραμμα');
    const t0 = Date.now();
    srv = startServer(path.join(tmp, 'pc'), port);
    await waitUp(port, 30000);
    const restartMs = Date.now() - t0;
    const okDot = await page.waitForFunction(() => document.getElementById('conndot').dataset.state === 'ok', null, { timeout: 30000 }).then(() => true).catch(() => false);
    ok(okDot, `μετά την επανεκκίνηση (server πάνω σε ${restartMs} ms) η σελίδα ξανασυνδέθηκε χωρίς κλικ`);
    const r = await page.evaluate(() => App.GET('/api/state').then(() => 'ok').catch((e) => e.message));
    ok(r === 'ok', 'και τα αιτήματα δουλεύουν (ο χρήστης παραμένει συνδεδεμένος)', r);
    // the failures of the connection reached Συμβάντα
    await ctx.close();
  }
  await browser.close();
  }

  section('9. Επόπτης του συνδέσμου στο PC (lib/tunnel.js): πεσμένος σύνδεσμος → νέος, η πόρτα ενημερώνεται αμέσως');
  {
    const home = path.join(tmp, 'home'); fs.mkdirSync(path.join(home, 'app'), { recursive: true });
    process.env.SFK_DATA = path.join(tmp, 'tdata'); process.env.APPDATA = path.join(tmp, 'tcfg'); fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
    const fake = path.join(tmp, 'fake-cloudflared.js');
    fs.writeFileSync(fake, "#!/usr/bin/env node\nsetTimeout(()=>process.stderr.write('INF |  https://fresh-link-'+process.pid+'.trycloudflare.com  |\\n'),200);setInterval(()=>{},1000);");
    fs.chmodSync(fake, 0o755);
    process.env.SFK_CLOUDFLARED = fake; process.env.SFK_TUNNEL_MIN_RESTART_MS = '1';
    const store = require(APP + '/lib/store'); store.init();
    const la = require(APP + '/lib/localapp');
    fs.writeFileSync(path.join(la.HOME, 'kinito.txt.bak-test'), '');
    const kin = path.join(la.HOME, 'kinito.txt');
    const had = fs.existsSync(kin) ? fs.readFileSync(kin, 'utf8') : null;
    fs.writeFileSync(kin, 'https://dead-link.trycloudflare.com');
    const T = require(APP + '/lib/tunnel');
    T._setPort(port);
    const realFetch = global.fetch;
    let probes = 0;
    global.fetch = async (u) => { const s = String(u); if (s.includes('cdn-cgi/trace')) return new Response('ok', { status: 200 }); if (s.includes('dead-link')) { probes++; return new Response(CF1033, { status: 530 }); } if (s.includes('fresh-link')) return new Response(JSON.stringify({ app: 'sf-kentro', ok: true }), { status: 200 }); return realFetch(u); };
    let beats = 0; const gw = require(APP + '/lib/gateway'); const ob = gw.beat; gw.beat = () => { beats++; };
    for (let i = 0; i < 3; i++) await T.check();
    const v = T.view();
    ok(probes === 3 && v.restarts === 1, `3 αποτυχίες (530) με internet → μία επανεκκίνηση του συνδέσμου (${v.restarts})`, JSON.stringify(v));
    ok(/fresh-link-\d+\.trycloudflare\.com/.test(fs.readFileSync(kin, 'utf8')), 'ο νέος σύνδεσμος γράφτηκε');
    ok(beats >= 1, 'η πόρτα του cloud ενημερώθηκε αμέσως (σήμα)');
    const v2 = await T.check();
    ok(v2.ok === true && v2.fails === 0, 'ο έλεγχος μετά: απαντά από έξω');
    // no internet: no restart
    fs.writeFileSync(kin, 'https://dead-link.trycloudflare.com');
    global.fetch = async (u) => { const s = String(u); if (s.includes('cdn-cgi/trace')) throw new TypeError('fetch failed'); if (s.includes('dead-link')) throw new TypeError('fetch failed'); return realFetch(u); };
    const r0 = T.view().restarts;
    for (let i = 0; i < 4; i++) await T.check();
    ok(T.view().restarts === r0 && /χωρίς internet/.test(T.view().error), 'χωρίς internet στο PC: κανένα άσκοπο restart, το λέει', T.view().error);
    global.fetch = realFetch; gw.beat = ob; T.stop();
    if (had === null) fs.unlinkSync(kin); else fs.writeFileSync(kin, had);
    try { fs.unlinkSync(path.join(la.HOME, 'kinito.txt.bak-test')); } catch (_) { /* gone */ }
    try { fs.unlinkSync(path.join(la.HOME, 'tunnel.log')); } catch (_) { /* gone */ }
  }

  srv.kill();
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
