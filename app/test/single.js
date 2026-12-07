'use strict';
// SF Κέντρο — (7/12/2026) ΕΝΑΣ server ανά υπολογιστή, και χωρίς τον εκκινητή των Windows: ένας δεύτερος server στην
// ίδια πόρτα βλέπει τον πρώτο (/ping → sf-kentro) και φεύγει (κωδικός 0) — δεν ανοίγει δεύτερη πόρτα, δεν ξεκινά
// δεύτερη ουρά. Σε δικό του προσωρινό φάκελο, χωρίς βάση και χωρίς internet.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
async function ping(port) { try { const r = await fetch(`http://127.0.0.1:${port}/ping`, { signal: AbortSignal.timeout(1500) }); return await r.json(); } catch (_) { return null; } }

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-single-'));
  const port = await freePort();
  const env = Object.assign({}, process.env, { SFK_DATA: path.join(tmp, 'data'), APPDATA: path.join(tmp, 'cfg'), SFK_PORT: String(port), SFK_NO_OPEN: '1' });
  for (const k of ['SFK_DATABASE_URL', 'SFK_DATABASE_URL_FILE', 'COORD_PG', 'SFK_GITHUB_DATA', 'SFK_MODE']) delete env[k];
  fs.mkdirSync(env.SFK_DATA, { recursive: true }); fs.mkdirSync(env.APPDATA, { recursive: true });
  const kids = [];
  const start = () => { const c = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] }); c.out = ''; c.stdout.on('data', (b) => { c.out += b; }); c.stderr.on('data', (b) => { c.out += b; }); c.done = new Promise((r) => c.on('exit', (code) => r(code))); kids.push(c); return c; };
  try {
    console.log('\nΈνας server ανά υπολογιστή');
    const a = start();
    let up = null;
    for (let i = 0; i < 80 && !up; i++) { await sleep(250); up = await ping(port); }
    ok(up && up.app === 'sf-kentro', 'ο πρώτος server απαντά στο /ping', a.out.slice(-300));
    const b = start();
    const code = await Promise.race([b.done, sleep(30000).then(() => 'timeout')]);
    ok(code === 0 && /already running/i.test(b.out), 'ο δεύτερος server στην ίδια πόρτα βλέπει τον πρώτο και φεύγει (κωδικός 0)', 'code=' + code + ' :: ' + b.out.slice(-300));
    const others = [];
    for (let p = port + 1; p <= port + 5; p++) { const j = await ping(p); if (j && j.app === 'sf-kentro') others.push(p); }
    ok(!others.length, 'δεν άνοιξε δεύτερη πόρτα (πριν από το /ping θα δοκίμαζε την επόμενη)', others.join(','));
    const still = await ping(port);
    ok(still && still.app === 'sf-kentro' && a.exitCode === null, 'ο πρώτος server συνεχίζει κανονικά');

    console.log('\nΈνας επόπτης worker ανά σύζευξη (7/12)');
    // (a paired worker whose program does not answer: it stays alive, retrying — enough to hold its place)
    const home = path.join(tmp, 'worker-a');
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'worker.json'), JSON.stringify({ server: 'http://127.0.0.1:9', token: 'test-token-not-real', name: 'TEST-PC' }));
    const wenv = Object.assign({}, env, { SFK_WORKER_HOME: home, SFK_POLL_MS: '500', SFK_BEAT_MS: '1000' });
    const startW = (e) => { const c = spawn(process.execPath, [path.join(APP, 'worker.js')], { env: e || wenv, stdio: ['ignore', 'pipe', 'pipe'] }); c.out = ''; c.stdout.on('data', (b) => { c.out += b; }); c.stderr.on('data', (b) => { c.out += b; }); c.done = new Promise((r) => c.on('exit', (code) => r(code))); kids.push(c); return c; };
    const w1 = startW();
    await sleep(2500);
    ok(w1.exitCode === null, 'ο πρώτος επόπτης τρέχει', w1.out.slice(-300));
    const w2 = startW();
    const c2 = await Promise.race([w2.done, sleep(20000).then(() => 'timeout')]);
    ok(c2 === 5 && /τρέχει ήδη/.test(w2.out) && w1.exitCode === null, 'δεύτερος επόπτης της ίδιας σύζευξης: φεύγει αμέσως (5 → η γραμμή login ξαναδοκιμάζει σε 1′), ο πρώτος μένει', 'code=' + c2 + ' :: ' + w2.out.slice(-300));
    // another pairing in its own folder (another worker on the same computer, as in the tests): not blocked
    const home2 = path.join(tmp, 'worker-b');
    fs.mkdirSync(home2, { recursive: true });
    fs.writeFileSync(path.join(home2, 'worker.json'), JSON.stringify({ server: 'http://127.0.0.1:9', token: 'test-token-not-real-2', name: 'TEST-PC-2' }));
    const w3 = startW(Object.assign({}, wenv, { SFK_WORKER_HOME: home2 }));
    await sleep(2500);
    ok(w3.exitCode === null, 'άλλη σύζευξη (άλλος φάκελος) δεν μπλοκάρεται', w3.out.slice(-300));
    // the first one dies however it dies (here: killed): its place is free at once, no lock left behind
    w1.kill('SIGKILL'); await w1.done;
    const w4 = startW();
    await sleep(2500);
    ok(w4.exitCode === null, 'μετά τον τερματισμό του πρώτου (ακόμη και βίαιο), νέος επόπτης ξεκινά — κανένα κλείδωμα δεν μένει πίσω', 'code=' + w4.exitCode + ' :: ' + w4.out.slice(-300));
    const OO = require(path.join(APP, 'lib', 'onlyone'));
    ok(OO.addressOf(home) !== OO.addressOf(home2) && OO.addressOf(home) === OO.addressOf(home + path.sep + '.'), 'το κλείδωμα ανήκει στον φάκελο της σύζευξης (ίδιος φάκελος = ίδιο κλείδωμα)');
  } catch (e) {
    ok(false, 'το τεστ ολοκληρώνεται', e && e.stack);
  } finally {
    for (const c of kids) { try { c.kill(); } catch (_) { /* gone */ } }
    await sleep(500);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* a file still held */ }
    console.log('\n' + passes + ' ok, ' + fails + ' failed');
    process.exit(fails ? 1 : 0);
  }
})();
