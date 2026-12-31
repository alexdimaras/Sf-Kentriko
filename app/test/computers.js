'use strict';
// SF Κέντρο — (31/12) υπολογιστές που συνδέονται με ένα «Ναι», με πραγματικό πρόγραμμα και πραγματικό worker:
// αίτηση → ίδιος αριθμός → «Ναι» → δουλεύει· «Όχι»· ο υπολογιστής του προγράμματος συνδέεται μόνος του· άλλη διεύθυνση
// μόνο αφού αποδείξει ότι είναι το δικό μας πρόγραμμα. Όλα σε προσωρινούς φακέλους.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-pcs-'));
const { signIn } = require('./help/signin');
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await sleep(120); } return null; };
const kids = [];

(async () => {
  const port = 22000 + Math.floor(Math.random() * 7000), base = `http://127.0.0.1:${port}`;
  const env = Object.assign({}, process.env, { SFK_MODE: 'server', SFK_PORT: String(port), SFK_DATA: path.join(tmp, 'data'), APPDATA: path.join(tmp, 'cfg'), SFK_NO_AUTOSYNC: '1', SFK_NO_OPEN: '1', SFK_KEEP_AWAKE: '0', SFK_PHOTO_HASH: '0', SFK_BIND: '127.0.0.1' });
  const srv = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(srv); let log = ''; srv.stdout.on('data', (b) => { log += b; }); srv.stderr.on('data', (b) => { log += b; });
  const worker = (home, args) => {
    const e = Object.assign({}, process.env, { SFK_WORKER_HOME: path.join(tmp, home), APPDATA: path.join(tmp, home, 'cfg'), SFK_JOIN_MS: '200', SFK_LOAD_MS: '500', SFK_POLL_MS: '500', SFK_LOST_REST_MS: '1200', SFK_OLLAMA_URL: 'http://127.0.0.1:9' }); delete e.SFK_DATA;
    const p = spawn(process.execPath, [path.join(APP, 'worker.js'), ...args], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
    const o = { p, out: '', code: undefined }; kids.push(p); p.stdout.on('data', (b) => { o.out += b; }); p.stderr.on('data', (b) => { o.out += b; }); p.on('exit', (c) => { o.code = c; }); return o;
  };
  const conf = (home) => JSON.parse(fs.readFileSync(path.join(tmp, home, 'worker.json'), 'utf8'));
  let liar = null;
  try {
    ok(await until(async () => (await fetch(base + '/readyz')).ok, 40000), 'το πρόγραμμα άνοιξε', log.slice(-500));
    const { H } = await signIn(base);
    const get = async (p) => (await fetch(base + p, { headers: H })).json();
    const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(b || {}) }); return Object.assign({ status: r.status }, await r.json()); };
    const asking = () => until(async () => (await get('/api/devices')).waiting.find((x) => x.kind === 'pc'), 15000);

    section('Άλλος υπολογιστής: ένα «Ναι»');
    const w1 = worker('one', ['join', 'http://127.0.0.1:9', base]);
    const q = await asking();
    ok(q && q.name && new RegExp('\\b' + q.number + '\\b').test(w1.out), 'εκεί και εδώ ο ίδιος αριθμός, με το όνομα του υπολογιστή', JSON.stringify(q) + w1.out);
    ok((await get('/api/workers')).workers.length === 0, 'πριν το «Ναι» δεν έχει μπει τίποτα');
    const t = Date.now(); await post('/api/devices/decide', { id: q.id, yes: true });
    await until(() => w1.code !== undefined, 10000);
    ok(w1.code === 0 && /Έτοιμο/.test(w1.out), `συνδέθηκε ${((Date.now() - t) / 1000).toFixed(1)}″ μετά το «Ναι»`, w1.out);
    const c1 = conf('one');
    ok(c1.token && !c1.token.startsWith('sfkw_') && c1.server === base, 'το κλειδί του φυλάσσεται προστατευμένο');
    ok((await get('/api/workers')).workers[0].mode === 'always', 'και δουλεύει αμέσως, χωρίς άλλη ρύθμιση');
    ok((await get('/api/devices')).devices.length === 1, 'δεν γίνεται «συσκευή» που μπαίνει στις οθόνες');
    const w1b = worker('one', ['join', base]); await until(() => w1b.code !== undefined, 15000);
    ok(w1b.code === 0 && /Ήδη/.test(w1b.out) && !(await get('/api/devices')).waiting.length, 'ξανά το ίδιο αρχείο: ήδη συνδεδεμένος, καμία ερώτηση', w1b.out);

    section('«Όχι» και ξένες απαντήσεις');
    const w2 = worker('two', ['join', base]);
    const q2 = await asking();
    const steal = await (await fetch(base + '/api/device/look', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: q2.id, secret: 'x' }) })).json();
    ok(steal.state === 'gone', 'η ερώτηση ενός υπολογιστή δεν ανοίγει οθόνη');
    await post('/api/devices/decide', { id: q2.id, yes: false }); await until(() => w2.code !== undefined, 10000);
    ok(w2.code === 1 && /Όχι/.test(w2.out) && !fs.existsSync(path.join(tmp, 'two', 'worker.json')), '«Όχι»: δεν μπαίνει και το λέει', w2.out);
    const w3 = worker('three', ['join', 'http://8.8.8.8', 'file:///x']); await until(() => w3.code !== undefined, 8000);
    ok(w3.code === 1, 'χωρίς https έξω από το δίκτυο του μαγαζιού: δεν δοκιμάζεται καν', w3.out);

    section('Το πρόγραμμα άλλαξε διεύθυνση');
    let asked = []; // another program that pretends to be ours
    liar = http.createServer((r, s) => { asked.push([r.url, r.headers.authorization || '']); s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify({ app: 'sf-kentro', proof: 'f'.repeat(64) })); });
    await new Promise((r) => liar.listen(0, '127.0.0.1', r));
    const lie = 'http://127.0.0.1:' + liar.address().port, moved = 'http://localhost:' + port;
    fs.writeFileSync(path.join(tmp, 'one', 'worker.json'), JSON.stringify(Object.assign(c1, { server: 'http://127.0.0.1:9', addrs: [lie, moved] })));
    const s1 = worker('one', []);
    await until(() => s1.code !== undefined, 45000);
    ok(s1.code === 4 && conf('one').server === moved, 'το βρίσκει μόνος του στη νέα διεύθυνση και ξεκινά ξανά εκεί', s1.code + s1.out.slice(-400));
    ok(asked.length && asked.every(([u, a]) => u === '/api/worker/who' && !a), 'όποιος κάνει πως είναι το πρόγραμμα δεν παίρνει ποτέ το κλειδί', JSON.stringify(asked));

    // while it answers, the computer keeps the addresses the program has now (its link is a new one at every start)
    const lan = Object.values(require('os').networkInterfaces()).flat().find((x) => x && x.family === 'IPv4' && !x.internal && /^(192\.168|10)\./.test(x.address));
    if (lan) {
      const at = `http://${lan.address}:${port}`;
      fs.writeFileSync(path.join(tmp, 'one', 'worker.json'), JSON.stringify(Object.assign(conf('one'), { server: at, addrs: ['https://old.example'] })));
      const s2 = worker('one', []);
      await until(() => (conf('one').addrs || []).length > 1, 15000); s2.p.kill();
      const got = conf('one').addrs || [];
      ok(got.includes(at) && got[got.length - 1] === 'https://old.example', 'όσο απαντά, κρατά τις σημερινές διευθύνσεις του προγράμματος πρώτες', JSON.stringify(got));
    }

    section('Αρχείο σύνδεσης από τη διεύθυνση /pc');
    ok((await fetch(base + '/pc')).status === 404, 'μόνο από διεύθυνση που τη φτάνει άλλος υπολογιστής');

    section('Ο ίδιος ο υπολογιστής του προγράμματος');
    const prof = path.join(tmp, 'Alex'), home = path.join(prof, 'AppData', 'Local', 'SF-Kentro-Topiko');
    for (const d of ['app/lib', 'runtime']) fs.mkdirSync(path.join(home, d), { recursive: true });
    fs.writeFileSync(path.join(home, 'app', 'worker.js'), '// w'); fs.writeFileSync(path.join(home, 'app', 'lib', 'a.js'), '// a'); fs.writeFileSync(path.join(home, 'runtime', 'node.exe'), 'exe');
    process.env.SFK_TEST_PROFILE = prof; process.env.APPDATA = path.join(tmp, 'lw-cfg'); process.env.SFK_DATA = path.join(tmp, 'lw-data'); fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
    const LW = require('../lib/localworker'), LA = require('../lib/localapp');
    const known = {}; let n = 0, started = [];
    const coord = { knows: async (id) => known[id] || '', newPairing: async () => ({ code: 'X' }), pair: async () => { const id = 'w' + (++n); known[id] = 'yes'; return { id, name: 'PC', token: 'sfkw_' + id }; }, setMode: async (id, m) => { known[id + 'm'] = m; } };
    const go = () => LW.ensure({ home, port, coord, text: LA.workerStartupText, run: (f) => started.push(f) });
    ok(await go() === 'made' && started.length === 1, 'δεν ήταν συνδεδεμένος: συνδέθηκε και ξεκίνησε μόνος του');
    const cf = () => JSON.parse(fs.readFileSync(path.join(prof, 'AppData', 'Roaming', 'SF-Kentro-Worker', 'worker.json'), 'utf8'));
    ok(cf().server === base && !/sfkw_/.test(cf().token) && known.w1m === 'app' && fs.existsSync(path.join(prof, 'AppData', 'Local', 'SF-Kentro', 'app', 'lib', 'a.js')), 'δικός του φάκελος, κλειδί προστατευμένο, δουλεύει όσο το πρόγραμμα είναι ανοιχτό');
    ok(fs.readFileSync(started[0], 'utf8').includes(path.join(prof, 'AppData', 'Local', 'SF-Kentro', 'app', 'worker.js')), 'ξεκινά με τα Windows από τον δικό του φάκελο');
    ok(await go() === 'there' && started.length === 1, 'δεύτερη φορά: τίποτα');
    known.w1 = 'removed'; ok(await go() === 'removed' && started.length === 1, 'τον αφαίρεσε άνθρωπος: μένει έξω');
    delete known.w1; ok(await go() === 'made' && cf().id === 'w2', 'το πρόγραμμα τον έχασε: ξανασυνδέεται μόνος του');
    delete process.env.SFK_TEST_PROFILE;
    ok(process.env.SFK_LOCAL === '1' || await go() === '', 'εκτός της πραγματικής θέσης του προγράμματος: δεν αγγίζει τίποτα');
  } catch (e) { ok(false, 'το τεστ τελείωσε χωρίς εξαίρεση', e && e.stack); console.log(log.slice(-1200)); } finally {
    for (const k of kids) { try { k.kill(); } catch (_) { /* ended */ } }
    if (liar) { liar.close(); if (liar.closeAllConnections) liar.closeAllConnections(); }
    await sleep(700);
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) { /* Windows may hold a file */ }
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
