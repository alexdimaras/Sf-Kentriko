'use strict';
// SF Κέντρο — (31/12) ποιος μπαίνει χωρίς κωδικό, με πραγματικό server: αυτός ο υπολογιστής μόνος του, κάθε άλλη συσκευή με ένα «Ναι»
// (lib/devices.js). Κάθε γνωστός τρόπος να παραστήσει κάποιος «αυτόν τον υπολογιστή» δοκιμάζεται και αποτυγχάνει.
// Σε δικό του προσωρινό φάκελο, χωρίς βάση, χωρίς internet, χωρίς πραγματικούς κωδικούς.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
const { signIn, admit } = require('./help/signin');
let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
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
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-auth-'));
  let s = null;
  const raw = (base, o) => new Promise((resolve) => { // (fetch does not let the Host header change: a plain request)
    const u = new URL(base); const req = http.request({ host: o.via || u.hostname, port: u.port, path: o.path || '/api/session', method: o.method || 'GET', headers: Object.assign({ Host: u.host }, o.headers || {}) }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => { let b = {}; try { b = JSON.parse(t); } catch (_) { /* text */ } resolve({ status: r.statusCode, body: b, cookie: String(r.headers['set-cookie'] || '') }); }); });
    req.on('error', (e) => resolve({ status: 0, body: {}, cookie: '', err: e.message })); if (o.body) req.write(JSON.stringify(o.body)); req.end();
  });
  const out = (r) => !r.body.user && !/sfk_sid=[^;]/.test(r.cookie);
  try {
    s = await startServer(tmp, {});
    const { base } = s;
    const hostOnly = base.replace('http://', '');

    section('Ο κύριος υπολογιστής: μπαίνει μόνος του, χωρίς όνομα και κωδικό');
    const me = await signIn(base);
    ok(me.status === 200 && me.user && me.user.role === 'admin' && me.csrf, 'πρώτη εκκίνηση, άδεια δεδομένα: μέσα αμέσως, ως ιδιοκτήτης', JSON.stringify(me.user));
    ok(/HttpOnly/.test(me.raw) && /SameSite=Strict/.test(me.raw) && /Max-Age=34560000/.test(me.raw), 'cookie HttpOnly + SameSite=Strict, 400 μέρες');
    ok((await fetch(base + '/api/state', { headers: me.H })).status === 200, 'και δουλεύει');
    for (const p of ['/api/login', '/api/setup', '/api/me/password', '/api/users']) ok((await fetch(base + p, { method: 'POST', headers: me.H, body: '{}' })).status === 404, `${p}: δεν υπάρχει πια`);
    ok((await fetch(base + '/api/state')).status === 401 && (await fetch(base + '/api/state', { headers: { Cookie: me.cookie } })).status === 403, 'χωρίς cookie 401 · cookie χωρίς το κλειδί της σύνδεσης 403');

    section('Ό,τι δεν είναι αυτός ο υπολογιστής: δεν μπαίνει μόνο του');
    ok(out(await raw(base, { headers: { 'CF-Connecting-IP': '203.0.113.5' } })), 'μέσω Cloudflare Tunnel (CF-Connecting-IP)');
    ok(out(await raw(base, { headers: { Host: 'abc.trycloudflare.com' } })), 'με τη διεύθυνση του συνδέσμου (Host)');
    ok(out(await raw(base, { headers: { Host: 'evil.example' } })), 'ξένο όνομα που δείχνει στο 127.0.0.1 (DNS rebinding)');
    ok(out(await raw(base, { headers: { Host: 'localhost.evil.example:' + hostOnly.split(':')[1] } })), 'όνομα που αρχίζει από localhost αλλά είναι άλλο');
    for (const k of ['X-Forwarded-For', 'X-Forwarded-Proto', 'Forwarded', 'X-Real-IP', 'CF-Ray', 'Via']) ok(out(await raw(base, { headers: { [k]: '127.0.0.1' } })), `μέσω άλλου ενδιάμεσου (${k})`);
    ok(out(await raw(base, { headers: { 'Sec-Fetch-Site': 'cross-site' } })) && out(await raw(base, { headers: { 'Sec-Fetch-Site': 'same-site' } })), 'σελίδα άλλου site στον ίδιο browser');
    ok(out(await raw(base, { headers: { Origin: 'http://evil.example' } })), 'άλλο Origin');
    const lan = Object.values(os.networkInterfaces()).flat().find((a) => a && !a.internal && a.family === 'IPv4');
    if (!lan) ok(true, '(χωρίς διεύθυνση δικτύου εδώ: ο έλεγχος από το δίκτυο παραλείπεται)');
    else {
      ok(out(await raw(base, { via: lan.address, headers: { Host: lan.address + ':' + hostOnly.split(':')[1] } })), 'από το δίκτυο του μαγαζιού');
      ok(out(await raw(base, { via: lan.address, headers: { Host: hostOnly } })), 'από το δίκτυο, με ψεύτικο Host 127.0.0.1');
    }

    section('Νέα συσκευή: ένα «Ναι»');
    const FROM = { 'CF-Connecting-IP': '198.51.100.20', 'Content-Type': 'application/json' };
    const post = (p, b, h) => fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(b || {}) }).then(async (r) => ({ status: r.status, cookie: r.headers.get('set-cookie') || '', body: await r.json().catch(() => ({})) }));
    const q = await post('/api/device/ask', {}, FROM);
    ok(q.status === 200 && /^\d\d$/.test(q.body.number) && q.body.secret.length >= 32, 'ζητά και παίρνει έναν αριθμό', JSON.stringify(q.body.number));
    ok((await post('/api/device/look', { id: q.body.id, secret: q.body.secret }, FROM)).body.state === 'wait', 'περιμένει');
    ok((await post('/api/devices/decide', { id: q.body.id, yes: true }, FROM)).status === 401, 'δεν λέει «Ναι» μόνη της');
    const w = await (await fetch(base + '/api/devices', { headers: me.H })).json();
    ok(w.waiting.length === 1 && w.waiting[0].number === q.body.number && !JSON.stringify(w).includes(q.body.secret), 'ο κύριος υπολογιστής βλέπει τον ίδιο αριθμό, όχι το μυστικό της συσκευής');
    await post('/api/devices/decide', { id: q.body.id, yes: true, role: 'admin' }, me.H);
    ok((await post('/api/device/look', { id: q.body.id, secret: 'x'.repeat(32) }, FROM)).body.state === 'gone', 'άλλος που ξέρει μόνο τον αριθμό της αίτησης: τίποτα');
    const inn = await post('/api/device/look', { id: q.body.id, secret: q.body.secret }, FROM);
    ok(inn.body.state === 'yes' && inn.body.csrf && /HttpOnly/.test(inn.cookie), 'μετά το «Ναι» μπαίνει μόνη της');
    ok((await post('/api/device/look', { id: q.body.id, secret: q.body.secret }, FROM)).body.state === 'gone', 'το «Ναι» πιάνει μία φορά');
    const PH = { Cookie: inn.cookie.split(';')[0], 'X-SFK': inn.body.csrf, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.20' };
    ok((await fetch(base + '/api/state', { headers: PH })).status === 200, 'και δουλεύει');

    section('«Όχι», υπάλληλος, αφαίρεση, όρια');
    const S = { 'CF-Connecting-IP': '203.0.113.50', 'Content-Type': 'application/json' };
    const bad = await post('/api/device/ask', {}, S);
    await post('/api/devices/decide', { id: bad.body.id, yes: false }, me.H);
    ok((await post('/api/device/look', { id: bad.body.id, secret: bad.body.secret }, S)).body.state === 'no', '«Όχι»: δεν μπαίνει');
    ok((await post('/api/device/ask', {}, S)).status === 429, 'και δεν ξαναρωτάει για μισή ώρα');
    const staff = await admit(base, me.H, 'staff', '198.51.100.30');
    ok(staff.user.role === 'staff' && (await post('/api/settings', { vat: 10 }, staff.H)).status === 403 && (await post('/api/devices/decide', { id: 'x', yes: true }, staff.H)).status === 403, 'υπάλληλος: ούτε ρυθμίσεις ούτε «Ναι» σε άλλους');
    for (let i = 0; i < 30; i++) await post('/api/device/ask', {}, { 'CF-Connecting-IP': '203.0.113.' + (100 + i), 'Content-Type': 'application/json' });
    const many = await (await fetch(base + '/api/devices', { headers: me.H })).json();
    ok(many.waiting.length <= 12, 'πλημμύρα αιτήσεων: το πολύ 12 μαζί', String(many.waiting.length));
    const phone = many.devices.find((x) => !x.local && x.role === 'admin');
    ok(phone && many.devices.some((x) => x.current && x.local), 'η λίστα δείχνει το κινητό και τον κύριο υπολογιστή');
    await post('/api/devices/remove', { id: phone.id }, me.H);
    ok((await fetch(base + '/api/state', { headers: PH })).status === 401 && (await fetch(base + '/api/state', { headers: staff.H })).status === 200, 'αφαίρεση χαμένου κινητού: έξω αμέσως, οι άλλες μένουν');
    await post('/api/devices/remove-others', {}, me.H);
    ok((await fetch(base + '/api/state', { headers: staff.H })).status === 401 && (await fetch(base + '/api/state', { headers: me.H })).status === 200, '«Αφαίρεση όλων των άλλων»: μένει μόνο αυτή');

    section('Αναβάθμιση από την έκδοση με κωδικούς');
    await stop(s); s = null;
    const data = fs.mkdtempSync(path.join(tmp, 'old-'));
    const sha = (x) => require('crypto').createHash('sha256').update(x).digest('hex');
    const H1 = 36e5, D1 = 864e5, now = Date.now();
    fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify([{ id: 'u1', user: 'admin', name: 'Παλιός', role: 'admin', pass: { salt: 'c2FsdA==', hash: 'aGFzaA==' }, createdAt: '2026-11-01T00:00:00.000Z' }]));
    fs.writeFileSync(path.join(data, 'sessions.json'), JSON.stringify({ [sha('phone')]: { uid: 'u1', csrf: 'c1', createdAt: now - 20 * D1, lastSeen: now - 5 * D1, long: true }, [sha('ended')]: { uid: 'u1', csrf: 'c2', createdAt: now - 3 * D1, lastSeen: now - 5 * H1, long: false }, [sha('oldphone')]: { uid: 'u1', csrf: 'c3', createdAt: now - 60 * D1, lastSeen: now - 40 * D1, long: true } }));
    s = await startServer(tmp, { SFK_DATA: data, APPDATA: data + '-cfg' });
    const st = async (sid, csrf) => (await fetch(s.base + '/api/state', { headers: { Cookie: 'sfk_sid=' + sid, 'X-SFK': csrf, 'CF-Connecting-IP': '198.51.100.20' } })).status;
    ok(await st('phone', 'c1') === 200, 'το κινητό που ήταν ήδη μέσα μένει μέσα');
    ok(await st('ended', 'c2') === 401 && await st('oldphone', 'c3') === 401, 'συνδέσεις που είχαν λήξει δεν ξαναζωντανεύουν');
    const m2 = await signIn(s.base);
    ok(m2.user && m2.user.id === 'u1' && m2.user.name === 'Παλιός', 'ο υπολογιστής μπαίνει ως ο ίδιος ιδιοκτήτης (ίδιο όνομα στις αποφάσεις)', JSON.stringify(m2.user));
    ok(!!JSON.parse(fs.readFileSync(path.join(data, 'users.json'), 'utf8'))[0].pass, 'το παλιό αποτύπωμα μένει για επιστροφή σε παλιά έκδοση');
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
