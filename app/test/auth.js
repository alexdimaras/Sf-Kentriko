'use strict';
// SF Κέντρο — (10/12/2026, R3 του risk-based πλάνου) Σύνδεση και κλείδωμα μετά από λάθος κωδικούς, με πραγματικό server.
// Γιατί: από το κινητό όλα περνούν από το Cloudflare Tunnel. Το cloudflared τρέχει στο ίδιο PC, άρα ο server βλέπει
// κάθε αίτημα από 127.0.0.1 — όπως ακριβώς και σε αυτό το τεστ. Εδώ φαίνεται τι σημαίνει αυτό για το κλείδωμα.
// Σε δικό του προσωρινό φάκελο, χωρίς βάση, χωρίς internet, χωρίς πραγματικούς κωδικούς.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
const PW = 'Test-pass-123456';
let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
function note(s) { console.log('  note ' + s); }
const section = (s) => console.log('\n' + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });

async function startServer(tmp, extra) {
  const port = await freePort();
  const data = fs.mkdtempSync(path.join(tmp, 'data-'));
  const env = Object.assign({}, process.env, { SFK_MODE: 'server', SFK_PORT: String(port), SFK_DATA: data, APPDATA: data + '-cfg', SFK_NO_AUTOSYNC: '1', SFK_NO_OPEN: '1', SFK_TUNNEL: '0', SFK_PHOTO_HASH: '0', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }, extra || {});
  for (const k of ['SFK_DATABASE_URL', 'SFK_DATABASE_URL_FILE', 'COORD_PG', 'SFK_GITHUB_DATA']) if (!(extra && k in extra)) delete env[k];
  fs.mkdirSync(env.APPDATA, { recursive: true });
  const child = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.log = ''; child.stdout.on('data', (b) => { child.log += b; }); child.stderr.on('data', (b) => { child.log += b; });
  child.done = new Promise((r) => child.on('exit', r));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    await sleep(250);
    try { const r = await fetch(base + '/api/session', { signal: AbortSignal.timeout(1000) }); if (r.status === 200) break; } catch (_) { /* not yet */ }
  }
  return { child, base };
}
async function stop(s) { if (!s) return; s.child.kill(); await Promise.race([s.child.done, sleep(5000)]); }
async function login(base, user, password, headers) {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify({ user, password }) });
  let body = {}; try { body = await r.json(); } catch (_) { /* empty */ }
  return { status: r.status, body, cookie: r.headers.get('set-cookie') || '' };
}
const locked = (r) => /Πολλές λάθος προσπάθειες/.test(r.body && r.body.error || '');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-auth-'));
  let s = null;
  try {
    // ---------- 1. the usual server (as on the main PC: no SFK_TRUST_PROXY) ----------
    s = await startServer(tmp, { SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: PW });
    const { base } = s;

    section('Σύνδεση: τα βασικά');
    const good = await login(base, 'admin', PW);
    ok(good.status === 200 && good.body.csrf && good.body.user && good.body.user.role === 'admin', 'σωστός κωδικός → σύνδεση διαχειριστή', good.status + ' ' + JSON.stringify(good.body));
    ok(/HttpOnly/.test(good.cookie) && /SameSite=Strict/.test(good.cookie), 'το cookie είναι HttpOnly + SameSite=Strict');
    ok(!JSON.stringify(good.body).includes(PW), 'η απάντηση δεν περιέχει ποτέ τον κωδικό');
    const wrongPw = await login(base, 'admin', 'wrong-password-1');
    const wrongUser = await login(base, 'nobody-here', 'wrong-password-1');
    ok(wrongPw.status === 400 && wrongUser.status === 400 && wrongPw.body.error === wrongUser.body.error, 'λάθος κωδικός και ανύπαρκτος χρήστης: ίδιο μήνυμα (δεν φαίνεται ποιο ήταν λάθος)', wrongPw.body.error + ' | ' + wrongUser.body.error);
    const setupAgain = await fetch(base + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'AAAA-BBBB-CCCC', user: 'evil', password: 'Evil-pass-123456' }) });
    ok(setupAgain.status >= 400, '«Πρώτη ρύθμιση» όταν υπάρχουν ήδη χρήστες: απορρίπτεται', String(setupAgain.status));
    ok((await login(base, 'evil', 'Evil-pass-123456')).status === 400, 'και δεν φτιάχτηκε δεύτερος λογαριασμός');

    // (a new server so the counters start from zero)
    await stop(s); s = await startServer(tmp, { SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: PW });

    section('Κλείδωμα του ίδιου χρήστη μετά από 5 λάθος κωδικούς');
    for (let i = 0; i < 4; i++) await login(s.base, 'admin', 'wrong-password-' + i);
    ok((await login(s.base, 'admin', PW)).status === 200, '4 λάθος και μετά σωστός: μπαίνει (το όριο είναι 5)');
    for (let i = 0; i < 5; i++) await login(s.base, 'admin', 'wrong-password-' + i);
    const afterFive = await login(s.base, 'admin', PW);
    ok(afterFive.status !== 200 && locked(afterFive), '5 λάθος στη σειρά: ακόμη και ο σωστός κωδικός περιμένει', afterFive.status + ' ' + afterFive.body.error);
    const secs = Number(((afterFive.body.error || '').match(/(\d+) δευτερόλεπτα/) || [])[1]);
    ok(secs > 0 && secs <= 60, 'η πρώτη αναμονή είναι έως 1 λεπτό', String(secs));

    await stop(s); s = await startServer(tmp, { SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: PW });

    section('Πλαστό X-Forwarded-For χωρίς SFK_TRUST_PROXY: αγνοείται');
    for (let i = 0; i < 5; i++) await login(s.base, 'stranger-' + i, 'wrong-password-x', { 'X-Forwarded-For': '203.0.113.' + (i + 1) });
    const spoofed = await login(s.base, 'stranger-9', 'wrong-password-x', { 'X-Forwarded-For': '198.51.100.7' });
    ok(locked(spoofed), 'αλλάζοντας το X-Forwarded-For ο επιτιθέμενος δεν ξεφεύγει από το κλείδωμα διεύθυνσης', spoofed.body.error);

    // R3: what a stranger on the internet does to the owner when everything comes through the Tunnel (127.0.0.1).
    // This records today's behaviour; it does not fail the run. Decision on the fix: owner (risk plan R3).
    const owner = await login(s.base, 'admin', PW);
    if (owner.status === 200) note('R3: το κλείδωμα ενός ξένου ΔΕΝ κλειδώνει τον ιδιοκτήτη');
    else note('R3 ΕΠΙΒΕΒΑΙΩΘΗΚΕ: 5 λάθος κωδικοί ενός ξένου (άλλα ονόματα χρήστη) κλειδώνουν και τον ιδιοκτήτη, γιατί μέσω Tunnel όλοι είναι 127.0.0.1 — ' + owner.body.error);

    await stop(s); s = null;

    // ---------- 2. with SFK_TRUST_PROXY=1 (only behind a proxy you trust) ----------
    s = await startServer(tmp, { SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: PW, SFK_TRUST_PROXY: '1' });
    section('Με SFK_TRUST_PROXY=1: το κλείδωμα του χρήστη μένει, όποια διεύθυνση κι αν δηλωθεί');
    for (let i = 0; i < 5; i++) await login(s.base, 'admin', 'wrong-password-' + i, { 'X-Forwarded-For': '203.0.113.' + (i + 1) });
    const viaNewIp = await login(s.base, 'admin', PW, { 'X-Forwarded-For': '198.51.100.7' });
    ok(locked(viaNewIp), 'ο ίδιος χρήστης μένει κλειδωμένος ακόμη και από «νέα» διεύθυνση', viaNewIp.status + ' ' + viaNewIp.body.error);
    const other = await login(s.base, 'nobody-else', 'wrong-password-x', { 'X-Forwarded-For': '198.51.100.8' });
    if (!locked(other)) note('R3: με SFK_TRUST_PROXY=1 μια πλαστή διεύθυνση παρακάμπτει το κλείδωμα ανά διεύθυνση (το κλείδωμα ανά χρήστη μένει)');
  } catch (e) {
    ok(false, 'το τεστ τελείωσε χωρίς εξαίρεση', e && e.stack);
    if (s) console.log(s.child.log.slice(-2000));
  } finally {
    await stop(s);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* Windows may hold a file */ }
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
