'use strict';
// SF Κέντρο — SearXNG on the shop's PC, set up by itself (asked 28/11: «βάλε και αυτόματα το SearXNG χωρίς να κάνω
// ιδιαίτερα πολλά πράγματα»). SearXNG is a free search engine of engines (DuckDuckGo, Google through its CSE page,
// Brave, Qwant): more shops per search, with its own maintained readers of the result pages.
//
// Only on Windows, only for the program on the PC (lib/localapp.js), never in the cloud. No Docker, no installer, no
// administrator: everything in %LOCALAPPDATA%\SF-Kentro-Topiko\searxng —
//   python\  the official «embeddable» Python of python.org (a zip)   src\  SearXNG at a fixed, tested version
//   settings.yml  (only on this computer, 127.0.0.1:8888 — never reachable from outside)
// It starts and stops with the program; the research uses it as one more engine (Ρυθμίσεις → Τιμές → SearXNG). A
// failure is said in Σύστημα with its reason and tried again at the next start — the other engines work anyway.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn, execFile } = require('child_process');

const PY_VER = '3.12.10';
const SX_REV = 'd96f0ec9bbb8555bd379334a4adcbd1dc06575d5'; // SearXNG master of 28/11/2026, run and checked (JSON answers)
const PORT = Number(process.env.SFK_SEARXNG_PORT) || 8888;
const URL_ = `http://127.0.0.1:${PORT}`;
const ENGINES_ON = ['brave', 'qwant'];             // besides its own defaults (duckduckgo, google cse)
const ENGINES_OFF = ['lingva', 'dictzone', 'mymemory translated', 'currency', 'wikipedia', 'wikidata']; // not shops

const state = { step: '', error: '', ready: false, startedAt: null, restarts: 0, at: null };
let child = null;

// ---------- a small unzip (stored / deflate): no PowerShell, no npm, the same on every computer ----------
function unzip(buf, dest, opts) {
  const o = opts || {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Χαλασμένο αρχείο zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const root = path.resolve(dest);
  let files = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Χαλασμένο αρχείο zip');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    let name = buf.toString('utf8', p + 46, p + 46 + nlen).replace(/\\/g, '/');
    p += 46 + nlen + xlen + clen;
    if (o.strip) name = name.split('/').slice(o.strip).join('/');
    if (!name) continue;
    const out = path.resolve(root, name);
    if (out !== root && !out.startsWith(root + path.sep)) throw new Error('Ύποπτη διαδρομή μέσα στο zip: ' + name); // (zip slip)
    if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
    const lnl = buf.readUInt16LE(off + 26), lxl = buf.readUInt16LE(off + 28);
    const data = buf.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    if (method === 0) fs.writeFileSync(out, data);
    else if (method === 8) fs.writeFileSync(out, zlib.inflateRawSync(data));
    else throw new Error('Άγνωστη συμπίεση μέσα στο zip (' + method + ')');
    files++;
  }
  return files;
}

// ---------- what is written on the computer ----------
/** The «._pth» of the embeddable Python: its own packages, SearXNG's source, and «import site» (for pip). */
function pthText() { return ['python312.zip', '.', 'Lib\\site-packages', '..\\src', 'import site', ''].join('\r\n'); }
/**
 * SearXNG reads a module of Unix (pwd) when it starts, even when it does not use it: on Windows a small stand-in
 * (the only other change: none — SearXNG itself is not touched).
 */
function pwdStub() {
  return "# SF Kentro: Windows has no 'pwd' module; SearXNG only imports it (valkey, which is off here)\nimport getpass, os\nclass _Pw:\n    def __init__(self):\n        self.pw_name = getpass.getuser(); self.pw_uid = 0; self.pw_gid = 0; self.pw_dir = os.path.expanduser('~'); self.pw_shell = ''\ndef getpwuid(uid):\n    return _Pw()\ndef getpwnam(name):\n    return _Pw()\n";
}
/** searx/version_frozen.py: what SearXNG would ask git (the version it is, where it came from). */
function frozenText() {
  return [`VERSION_STRING = "2026.11.28+${SX_REV.slice(0, 8)}"`, 'VERSION_TAG = "2026.11.28"', `DOCKER_TAG = "2026.11.28-${SX_REV.slice(0, 8)}"`, 'GIT_URL = "https://github.com/searxng/searxng"', 'GIT_BRANCH = "master"', ''].join('\n');
}
function settingsText(secret) {
  return [
    'use_default_settings: true',
    'general:', '  instance_name: "SF Kentro"',
    'search:', '  safe_search: 0', '  formats: [html, json]',
    'server:', `  port: ${PORT}`, '  bind_address: "127.0.0.1"', `  secret_key: "${secret}"`, '  limiter: false', '  public_instance: false', '  image_proxy: false',
    'valkey:', '  url: false',
    'engines:',
    ...ENGINES_ON.flatMap((n) => [`  - name: ${n}`, '    disabled: false']),
    ...ENGINES_OFF.flatMap((n) => [`  - name: ${n}`, '    disabled: true']),
    '',
  ].join('\n');
}

function home() { return path.join(require('./localapp').HOME, 'searxng'); }
const can = () => process.platform === 'win32' && process.env.SFK_TRYOUT !== '1' && require('./localapp').isLocal() && process.env.SFK_SEARXNG !== '0';

async function download(url, dest) {
  const r = await fetch(url, { headers: { 'User-Agent': 'sf-kentro' }, signal: AbortSignal.timeout(10 * 60000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (dest) fs.writeFileSync(dest, buf);
  return buf;
}
function run(file, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(file, args, Object.assign({ windowsHide: true, maxBuffer: 16 * 1048576 }, opts), (err, stdout, stderr) => {
      if (err) { err.message = (String(stderr || stdout || '').trim().split(/\r?\n/).slice(-3).join(' ') || err.message).slice(0, 300); reject(err); } else resolve(stdout);
    });
  });
}
const step = (s) => { state.step = s; state.at = new Date().toISOString(); };

/**
 * Everything that is missing, once (a step done is not done again): Python → pip → SearXNG → its packages → settings.
 * opts (tests): { home, python, download, run }
 */
async function install(opts) {
  const o = opts || {};
  const H = o.home || home();
  const dl = o.download || download, ex = o.run || run;
  const py = path.join(H, 'python'), pyExe = o.python || path.join(py, 'python.exe');
  fs.mkdirSync(H, { recursive: true });
  if (!fs.existsSync(pyExe)) {
    step('Κατεβαίνει η Python (μία φορά, ~11 MB)');
    unzip(await dl(`https://www.python.org/ftp/python/${PY_VER}/python-${PY_VER}-embed-amd64.zip`), py);
  }
  fs.writeFileSync(path.join(py, 'python312._pth'), pthText());
  const site = path.join(py, 'Lib', 'site-packages');
  fs.mkdirSync(site, { recursive: true });
  if (!fs.existsSync(path.join(site, 'pip'))) {
    step('Εγκαθίσταται το pip (μία φορά)');
    await dl('https://bootstrap.pypa.io/get-pip.py', path.join(H, 'get-pip.py'));
    await ex(pyExe, [path.join(H, 'get-pip.py'), '--no-warn-script-location', '--disable-pip-version-check'], { cwd: H, timeout: 10 * 60000 });
  }
  fs.writeFileSync(path.join(site, 'pwd.py'), pwdStub());
  const revFile = path.join(H, 'src-rev.txt');
  const have = fs.existsSync(revFile) ? fs.readFileSync(revFile, 'utf8').trim() : '';
  if (have !== SX_REV || !fs.existsSync(path.join(H, 'src', 'searx', 'webapp.py'))) {
    step('Κατεβαίνει το SearXNG (μία φορά, ~10 MB)');
    const z = await dl(`https://github.com/searxng/searxng/archive/${SX_REV}.zip`);
    fs.rmSync(path.join(H, 'src'), { recursive: true, force: true });
    unzip(z, path.join(H, 'src'), { strip: 1 });
    try { fs.unlinkSync(path.join(H, 'deps.ok')); } catch (_) { /* first time */ }
    fs.writeFileSync(revFile, SX_REV);
  }
  // SearXNG learns its own version from git when it starts — there is no git on the shop's PC (seen 28/11:
  // «No module named 'searx.version_frozen'» → «git … WinError 2», at every start). Its own way without git: this file.
  fs.writeFileSync(path.join(H, 'src', 'searx', 'version_frozen.py'), frozenText());
  const depsOk = path.join(H, 'deps.ok');
  if (!fs.existsSync(depsOk) || fs.readFileSync(depsOk, 'utf8').trim() !== SX_REV) {
    step('Εγκαθίστανται τα πακέτα του SearXNG (μία φορά, 2–5 λεπτά)');
    await ex(pyExe, ['-m', 'pip', 'install', '--no-warn-script-location', '--disable-pip-version-check', '--only-binary=:all:', '-r', path.join(H, 'src', 'requirements.txt')], { cwd: H, timeout: 20 * 60000 });
    fs.writeFileSync(depsOk, SX_REV);
  }
  const st = path.join(H, 'settings.yml');
  // (a secret of this computer, made once; the engines' list is written again with every version of the program)
  const old = fs.existsSync(st) ? (fs.readFileSync(st, 'utf8').match(/secret_key: "([0-9a-f]{32,})"/) || [])[1] : '';
  fs.writeFileSync(st, settingsText(old || crypto.randomBytes(24).toString('hex')));
  return { home: H, python: pyExe };
}

/** Does it answer a search with JSON? */
async function probe(url) {
  try {
    const r = await fetch((url || URL_) + '/search?q=nitecore&format=json', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return false;
    const j = await r.json();
    return !!(j && Array.isArray(j.results));
  } catch (_) { return false; }
}

/** The research uses it: the address in Ρυθμίσεις → Τιμές → SearXNG and the switch on (never over another address). */
function useIt(url) {
  const keys = require('./searchkeys'), settings = require('./settings');
  const cur = keys.view().searxng.url;
  if (cur && cur !== url) return false; // the person's own instance: theirs
  if (!cur) keys.save({ searxng: { url } });
  const wr = settings.all().webResearch || {};
  if (!(wr.apis && wr.apis.searxng)) settings.save({ webResearch: Object.assign({}, wr, { apis: Object.assign({}, wr.apis || {}, { searxng: true }) }) });
  return true;
}

function startProcess(I) {
  // (2/12) its output through pipes into the log (a shared file handle could give python.exe a black window of its own)
  const logStream = fs.createWriteStream(path.join(I.home, 'searxng.log'), { flags: 'a' });
  logStream.on('error', () => {});
  child = spawn(I.python, ['-m', 'searx.webapp'], { cwd: path.join(I.home, 'src'), env: Object.assign({}, process.env, { SEARXNG_SETTINGS_PATH: path.join(I.home, 'settings.yml'), PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const st0 of [child.stdout, child.stderr]) if (st0) { st0.on('error', () => {}); st0.pipe(logStream, { end: false }); }
  state.startedAt = new Date().toISOString();
  child.on('exit', (code) => {
    child = null; state.ready = false;
    if (stopping) return;
    // (it stopped by itself: started again, at most 3 times an hour — then said, not hammered)
    if (++state.restarts <= 3) setTimeout(() => { try { startProcess(I); } catch (_) { /* said below */ } }, 15000).unref();
    else { state.error = `Σταμάτησε ${state.restarts} φορές (κωδικός ${code}): δες το ${path.join(I.home, 'searxng.log')}`; setTimeout(() => { state.restarts = 0; }, 3600000).unref(); }
  });
}
let stopping = false, starting = null;
/** Set up (if needed) and start — in the background, the program does not wait for it. */
function start(opts) {
  if (starting || !(opts && opts.force) && !can()) return starting;
  starting = (async () => {
    try {
      state.error = '';
      if (await probe()) { state.ready = true; step('Τρέχει'); useIt(URL_); return state; } // (already running: a second program window)
      const I = await install(opts);
      step('Ξεκινά');
      startProcess(I);
      // (the first start on Windows loads ~250 engine modules, each looked at by the antivirus: minutes, not seconds —
      //  seen 28/11: «ξεκίνησε, αλλά δεν απαντά» after 2′. Up to 8′, then on in the background while it is alive)
      const t0 = Date.now(), WAIT = Number(process.env.SFK_SEARXNG_WAIT_MS) || 8 * 60000;
      while (Date.now() - t0 < WAIT && !(await probe())) {
        step(`Ξεκινά (η πρώτη φορά στα Windows θέλει μερικά λεπτά) · ${Math.round((Date.now() - t0) / 1000)}″`);
        await new Promise((r) => setTimeout(r, 5000));
      }
      if (!(await probe())) {
        if (child) watchLate();
        throw new Error('ξεκίνησε, αλλά δεν απάντησε σε ' + Math.round(WAIT / 60000) + '′' + (child ? ' (συνεχίζει να ελέγχει στο παρασκήνιο)' : ' — σταμάτησε') + logReason(I.home));
      }
      ready();
    } catch (e) {
      state.ready = false; state.error = String(e.message || e).slice(0, 300);
      try { require('./events').record({ severity: 'warn', service: 'search', code: 'SEARXNG_FAILED', message: `Το SearXNG δεν στήθηκε (${state.step}): ${state.error}. Ξαναδοκιμάζει στην επόμενη εκκίνηση· οι άλλες μηχανές δουλεύουν.` }); } catch (_) { /* log only */ }
    } finally { starting = null; }
    return state;
  })();
  return starting;
}
function ready() {
  state.ready = true; state.error = ''; step('Τρέχει');
  useIt(URL_);
  try { require('./events').record({ severity: 'info', service: 'search', code: 'SEARXNG_READY', message: `Το SearXNG τρέχει στον υπολογιστή (${URL_}): DuckDuckGo, Google, Brave, Qwant ως μία ακόμα μηχανή της έρευνας.` }); } catch (_) { /* log only */ }
}
/** Still starting after the wait: asked again every minute for an hour (it becomes ready by itself — no new start). */
let lateT = null;
function watchLate() {
  clearInterval(lateT);
  const until = Date.now() + 3600000;
  lateT = setInterval(async () => {
    if (state.ready || Date.now() > until) { clearInterval(lateT); return; }
    if (await probe()) { clearInterval(lateT); ready(); }
  }, 60000);
  lateT.unref();
}
/** The last lines of searxng.log that say what went wrong (a Python error, a port in use…) — for Σύστημα. */
function logTail(h, n) {
  try {
    const f = path.join(h || home(), 'searxng.log');
    const st = fs.statSync(f), len = Math.min(st.size, 200000), fd = fs.openSync(f, 'r'), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
    return buf.toString('utf8').split(/\r?\n/).filter(Boolean).slice(-(n || 300)).join('\n');
  } catch (_) { return ''; }
}
function logReason(h) {
  const lines = logTail(h, 400).split('\n');
  const bad = lines.filter((l) => /Traceback|Error|Exception|error:|Address already in use|WinError|ModuleNotFound/i.test(l) && !/X-Forwarded-For|botdetection|engine init was not successful|can't register engines|ErrorContext|unresponsive|ConnectionError|timeout/i.test(l));
  const last = bad.slice(-2).join(' · ').slice(0, 300);
  return last ? '. Το searxng.log λέει: ' + last : '';
}
function stop() { stopping = true; if (child) { try { child.kill(); } catch (_) { /* gone */ } } }
/** → { on, ready, step, error, url } for Σύστημα */
function view() { return { on: can(), ready: state.ready, step: state.step, error: state.error, url: URL_, startedAt: state.startedAt }; }

module.exports = { frozenText, logTail, logReason, PY_VER, SX_REV, URL: URL_, unzip, pthText, pwdStub, settingsText, install, probe, useIt, start, stop, view, state };
