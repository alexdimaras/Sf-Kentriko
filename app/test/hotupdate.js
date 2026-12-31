'use strict';
// SF Κέντρο — (31/12) η νέα έκδοση μπαίνει μόνη της, με πραγματικό πρόγραμμα σε δικό του φάκελο και ένα ψεύτικο GitHub:
// μόνο οθόνες → χωρίς κλείσιμο· το ίδιο το πρόγραμμα → κλείσιμο, αλλαγή φακέλων, άνοιγμα· χαλασμένη έκδοση → δεν μπαίνει.
// Τίποτα από την πραγματική εγκατάσταση δεν αγγίζεται.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const APP = path.join(__dirname, '..');
const H = require('../lib/hotupdate');
const { signIn } = require('./help/signin');
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await sleep(150); } return null; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-hot-'));
const HOME = path.join(tmp, 'SF-Kentro-Topiko');
const read = (n) => fs.readFileSync(path.join(HOME, n), 'utf8');

// ---- the fake GitHub: versions = { sha: Map(name → Buffer) } (git keeps plain line ends)
const versions = {}; let head = ''; const asked = [];
const plain = (n, b) => (/\.(cmd|vbs|bat)$/i.test(n) ? Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1') : b);
function commit(from, change, drop) {
  const m = new Map(from ? versions[from] : []);
  for (const [n, t] of Object.entries(change || {})) m.set(n, Buffer.from(t));
  for (const n of drop || []) m.delete(n);
  const sha = crypto.randomBytes(20).toString('hex');
  versions[sha] = m; head = sha; return sha;
}
let spoil = '';
const gh = http.createServer((q, r) => {
  asked.push(q.url);
  if (/info\/refs/.test(q.url)) return r.end(`001e# service=git-upload-pack\n0000004e${'1'.repeat(40)} HEAD\0caps\n003f${'2'.repeat(40)} refs/heads/local-first-no-render-old\n003f${head} refs/heads/local-first-no-render\n0000`);
  let m = /\/git\/trees\/([0-9a-f]{40})/.exec(q.url);
  if (m) return r.end(JSON.stringify({ tree: [...versions[m[1]]].map(([p, b]) => ({ path: p, type: 'blob', sha: H.blobSha(b), size: b.length })), truncated: false }));
  m = /^\/[^/]+\/[^/]+\/([0-9a-f]{40})\/(.+)$/.exec(q.url);
  const b = m && versions[m[1]] && versions[m[1]].get(decodeURIComponent(m[2]));
  if (b) return r.end(m[2] === spoil ? Buffer.concat([b, Buffer.from('//x')]) : b);
  m = /\/commits\//.test(q.url); if (m) return r.end(head);
  r.statusCode = 404; r.end();
});

let child = null, log = '', port = 0;
function launch() { // (what the launcher does: the version written in ekdosi.txt, again after code 4)
  port = 21000 + crypto.randomInt(9000);
  const g = 'http://127.0.0.1:' + gh.address().port;
  const env = Object.assign({}, process.env, { SFK_MODE: 'server', SFK_LOCAL: '1', SFK_LOCAL_SHA: read('ekdosi.txt').trim(), SFK_PORT: String(port), SFK_DATA: path.join(HOME, 'data'), APPDATA: path.join(HOME, 'config'), SFK_NO_AUTOSYNC: '1', SFK_NO_OPEN: '1', SFK_KEEP_AWAKE: '0', SFK_SEARXNG: '0', SFK_PHOTO_HASH: '0', SFK_OLLAMA_URL: g + '/none',
    SFK_GITHUB_GIT: g, SFK_GITHUB_API: g, SFK_GITHUB_RAW: g, SFK_HOT_EVERY_MS: '700', SFK_HOT_FIRST_MS: '300', SFK_HOT_QUIET_MS: '1500', SFK_CLOSE_WORKERS_MS: '200' });
  log = '';
  const c = spawn(process.execPath, [path.join(HOME, 'app', 'server.js')], { cwd: HOME, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  c.stdout.on('data', (b) => { log += b; }); c.stderr.on('data', (b) => { log += b; });
  c.code = undefined; c.on('exit', (code) => { c.code = code; });
  child = c;
  return until(async () => (await fetch(`http://127.0.0.1:${port}/readyz`)).ok, 40000);
}
const B = () => `http://127.0.0.1:${port}`;
const text = async (p) => (await fetch(B() + p)).text();
const page = async () => (/name="sfk-version" content="([^"]+)"/.exec(await text('/')) || [])[1];

(async () => {
  await new Promise((r) => gh.listen(0, '127.0.0.1', r));
  try {
    // the installation: this program (without tests and tools), as the launcher leaves it
    fs.cpSync(APP, path.join(HOME, 'app'), { recursive: true, filter: (f) => { const n = path.relative(APP, f).split(path.sep)[0]; return n !== 'node_modules' && n !== 'test'; } });
    fs.mkdirSync(path.join(HOME, 'config'), { recursive: true });
    fs.writeFileSync(path.join(HOME, 'config', 'eikonidio-kryfo.txt'), 'test'); // (no icon on the desktop of who runs the test)
    const files = {};
    const all = (d, base) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) all(f, base + e.name + '/'); else files[base + e.name] = plain(e.name, fs.readFileSync(f)); } };
    all(path.join(HOME, 'app'), 'app/');
    const v1 = commit(null, files);
    fs.writeFileSync(path.join(HOME, 'ekdosi.txt'), v1);

    section('Ίδια έκδοση');
    const list = [...versions[v1]].map(([name, b]) => ({ name, sha: H.blobSha(b) }));
    const d0 = H.diff(HOME, list);
    ok(!d0.changed.length && !d0.gone.length && !d0.runtime, 'τα αρχεία του δίσκου = του GitHub (και τα .cmd με αλλαγές γραμμής Windows)', JSON.stringify([d0.changed.slice(0, 3), d0.gone.slice(0, 3)]));
    let bad = 0; for (const n of ['app/../x.js', 'app/a\\b.js', 'app/lib/..', 'app//x']) { try { H.diff(HOME, list.concat({ name: n, sha: '0'.repeat(40) })); } catch (_) { bad++; } }
    ok(bad === 4, 'όνομα αρχείου που βγαίνει από τον φάκελο: η έκδοση απορρίπτεται', String(bad));
    ok(await launch(), 'το πρόγραμμα άνοιξε', log.slice(-600));
    await until(() => asked.filter((u) => /info\/refs/.test(u)).length >= 2, 8000);
    ok(!asked.some((u) => /trees/.test(u)) && child.code === undefined, 'καμία νέα έκδοση: μόνο η μικρή ερώτηση, τίποτα δεν κατεβαίνει');

    section('Άλλαξαν μόνο οθόνες: μπαίνουν χωρίς να κλείσει το πρόγραμμα');
    const { H: hd } = await signIn(B());
    const ac = new AbortController(); let heard = '';
    fetch(B() + '/api/events?c=t1', { headers: hd, signal: ac.signal }).then(async (r) => { for await (const x of r.body) heard += Buffer.from(x).toString(); }).catch(() => {});
    await sleep(300);
    const ui1 = await page(), pid = child.pid;
    asked.length = 0; let t = Date.now();
    const v2 = commit(v1, { 'app/public/js/v-today.js': versions[v1].get('app/public/js/v-today.js') + '\n// neo-1\n' });
    const in2 = await until(async () => (await text('/js/v-today.js')).includes('neo-1') && read('ekdosi.txt') === v2, 40000);
    ok(in2, `η νέα οθόνη είναι στη θέση της σε ${((Date.now() - t) / 1000).toFixed(1)}″`, log.slice(-600));
    ok(child.pid === pid && child.code === undefined, 'το πρόγραμμα δεν έκλεισε');
    ok(asked.filter((u) => /v-today|\.js$/.test(u)).length === 1, 'κατέβηκε μόνο το αρχείο που άλλαξε', JSON.stringify(asked.filter((u) => /\.js$/.test(u))));
    await until(() => /"ui"/.test(heard), 3000);
    const ui2 = await page();
    ok(ui2 !== ui1 && heard.includes(ui2), 'κάθε ανοιχτή σελίδα το ακούει αμέσως και ανανεώνεται μόνη της', ui1 + ' → ' + ui2);
    ac.abort();

    section('Χαλασμένες εκδόσεις: δεν μπαίνουν ποτέ');
    const before = read('app/server.js');
    const v3 = commit(v2, { 'app/public/js/v-today.js': 'function (' });
    ok(await until(() => log.includes('') && fs.existsSync(path.join(HOME, 'data')) && fetch(B() + '/api/system/status', { headers: hd }).then((r) => r.text()).then((x) => x.includes(v3.slice(0, 7))), 25000), 'οθόνη με λάθος στον κώδικα: μένει έξω και το λέει το Σύστημα');
    ok((await text('/js/v-today.js')).includes('neo-1') && read('ekdosi.txt') === v2, 'μένει η προηγούμενη οθόνη');
    const v4 = commit(v2, { 'app/server.js': "'use strict';\nrequire('./lib/den-yparxei');\n" });
    ok(await until(() => fetch(B() + '/api/system/status?fresh=1', { headers: hd }).then((r) => r.text()).then((x) => x.includes(v4.slice(0, 7) + ' δεν μπήκε')), 40000), 'πρόγραμμα που δεν ξεκινά: δοκιμάστηκε δίπλα, δεν μπήκε', log.slice(-500));
    ok(read('app/server.js') === before && child.code === undefined && read('ekdosi.txt') === v2, 'το πρόγραμμα που τρέχει δεν το κατάλαβε');
    spoil = 'app/lib/kinds.js';
    const v5 = commit(v2, { 'app/lib/kinds.js': versions[v1].get('app/lib/kinds.js') + '\n// x\n' });
    await sleep(6000);
    ok(read('ekdosi.txt') === v2 && child.code === undefined, 'αρχείο που δεν έχει το σωστό αποτύπωμα: δεν μπαίνει'); spoil = '';

    section('Άλλαξε το ίδιο το πρόγραμμα: κλείνει σε ήσυχη στιγμή και ξανανοίγει νέο');
    let press = true; const presser = (async () => { while (press) { await fetch(B() + '/api/system/none', { method: 'POST', headers: hd, body: '{}' }).catch(() => {}); await fetch(B() + '/api/settings', { method: 'POST', headers: hd, body: '{}' }).catch(() => {}); await sleep(300); } })();
    commit(v2, { 'app/server.js': before + '\n// proti\n' }); // (a newer one comes while this one waits: straight to the last)
    await until(() => fetch(B() + '/api/system/status?fresh=1', { headers: hd }).then((r) => r.text()).then((x) => x.includes('περιμένει ήσυχη στιγμή')), 40000);
    const v6 = commit(v2, { 'app/server.js': before + '\n// neo-server\n', 'app/lib/neo.js': "'use strict';\nmodule.exports = 1;\n" }, ['app/lib/greekwords.js.none']);
    await until(() => fetch(B() + '/api/system/status?fresh=1', { headers: hd }).then((r) => r.text()).then((x) => x.includes('περιμένει ήσυχη στιγμή')), 40000);
    await sleep(2500);
    ok(child.code === undefined, 'όσο κάποιος πατάει κουμπιά, περιμένει');
    press = false; await presser; t = Date.now();
    await until(() => child.code !== undefined, 20000);
    ok(child.code === 4 && read('ekdosi.txt') === v6 && read('app/server.js').includes('neo-server') && fs.existsSync(path.join(HOME, 'app/lib/neo.js')), `μόλις σταμάτησε, η νέα έκδοση πήρε τη θέση της (${((Date.now() - t) / 1000).toFixed(1)}″)`, `${child.code} ${log.slice(-500)}`);
    ok(fs.existsSync(path.join(HOME, 'app.palia', 'server.js')) && fs.existsSync(path.join(HOME, 'data')), 'η προηγούμενη έκδοση μένει δίπλα, τα δεδομένα δεν αγγίχτηκαν');
    ok(await launch(), 'ξανανοίγει');
    const again = await fetch(B() + '/api/state', { headers: hd });
    ok(again.status === 200, 'και ο ίδιος browser συνεχίζει χωρίς να ξαναμπεί', String(again.status));

    section('Άλλαξαν μόνο έγγραφα');
    asked.length = 0;
    const v7 = commit(v6, { 'docs/X.md': 'x' });
    ok(await until(() => read('ekdosi.txt') === v7, 15000) && child.code === undefined, 'σημειώνεται η έκδοση, τίποτα δεν κλείνει');
  } catch (e) { ok(false, 'το τεστ τελείωσε χωρίς εξαίρεση', e && e.stack); console.log(log.slice(-1500)); } finally {
    if (child && child.code === undefined) { const x = new Promise((r) => child.on('exit', r)); child.kill(); await Promise.race([x, sleep(4000)]); }
    gh.close(); if (gh.closeAllConnections) gh.closeAllConnections();
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) { /* Windows may hold a file */ }
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
