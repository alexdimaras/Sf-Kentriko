'use strict';
// SF Κέντρο — (31/12 «κάνεις εσύ μια αλλαγή στον κώδικα, μπαμ, μου εμφανίζεται») a new version reaches the program on
// the shop's PC in seconds, by itself, and only after it is proved to start:
//   1. every 30″ one tiny question to GitHub (the ids of the branches, ~½ KB): did the branch move?
//   2. the list of the files of the new version, each with its fingerprint: only the files that differ are downloaded,
//      and each one is checked against its fingerprint;
//   3. the new version is built BESIDE the running one (…\nea\app) and is started there once, with an empty data folder
//      of its own and no database: it must answer, give the first page and the screens. If not, nothing is touched, it
//      is written in Συμβάντα and this version is not tried again (the next one is);
//   4. only screens changed → they are put in place and every open page refreshes itself, the program never stops;
//      the program itself changed → at the first quiet moment (nobody pressed anything for 12″) it closes, the folders
//      change places by a rename, and the launcher starts it again (exit code 4).
// What cannot go this way (node.exe changed, the launcher's own folder is missing) goes the old way: the launcher
// downloads everything. Nothing here knows or sends anything about the shop.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const EVERY_MS = Number(process.env.SFK_HOT_EVERY_MS) || 30000;
const QUIET_MS = Number(process.env.SFK_HOT_QUIET_MS) || 12000;
const LONG_MS = 10 * 60000; // (somebody works without a pause: after 10′ a pause of 4″ is enough)
const GIT = () => process.env.SFK_GITHUB_GIT || 'https://github.com';
const API = () => process.env.SFK_GITHUB_API || 'https://api.github.com';
const RAW = () => process.env.SFK_GITHUB_RAW || 'https://raw.githubusercontent.com';
const HEX = /^[0-9a-f]{40}$/;
// (the tests and the tools of the development are no part of the program that runs)
const SKIP = /^app\/(test|node_modules)\//;
const NAME_OK = /^app\/[\w.][\w .()@+-]*(\/[\w.][\w .()@+-]*)*$/;
const CRLF = /\.(cmd|vbs|bat)$/i; // (.gitattributes: Windows line ends on the disk, plain ones in git)

const state = { step: '', sha: '', at: 0, error: '', bad: {}, foundAt: 0, last: null, fails: 0 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lf = (buf) => Buffer.from(buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
/** git's own fingerprint of a file. */
function blobSha(buf) { return crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex'); }
const shaOf = (name, buf) => blobSha(CRLF.test(name) ? lf(buf) : buf);
const onDisk = (name, buf) => (CRLF.test(name) ? Buffer.from(lf(buf).toString('latin1').replace(/\n/g, '\r\n'), 'latin1') : buf);

async function get(url, ms, headers) {
  const r = await fetch(url, { headers: Object.assign({ 'User-Agent': 'sf-kentro' }, headers || {}), signal: AbortSignal.timeout(ms || 20000) });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
/** The newest version of the branch (the same question `git` asks: not counted in GitHub's 60 questions an hour). */
async function newest(repo, branch) {
  const t = (await get(`${GIT()}/${repo}.git/info/refs?service=git-upload-pack`, 15000)).toString('latin1');
  const esc = branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('([0-9a-f]{40}) refs/heads/' + esc + '(?:[\\n\\0]|$)').exec(t);
  if (!m) throw new Error('το GitHub δεν έδειξε την έκδοση');
  return m[1];
}
/** Every file of a version → [{ name, sha, size }] */
async function filesOf(repo, sha) {
  const j = JSON.parse((await get(`${API()}/repos/${repo}/git/trees/${sha}?recursive=1`, 30000, { Accept: 'application/vnd.github+json' })).toString('utf8'));
  if (!j || !Array.isArray(j.tree) || j.truncated) throw new Error('ελλιπής λίστα αρχείων');
  return j.tree.filter((x) => x.type === 'blob' && HEX.test(x.sha)).map((x) => ({ name: x.path, sha: x.sha, size: x.size }));
}
function walk(dir, base, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const n = base + e.name;
    if (SKIP.test(n + '/')) continue;
    if (e.isDirectory()) walk(path.join(dir, e.name), n + '/', out); else if (e.isFile()) out.push(n);
  }
  return out;
}
/** What differs between this folder and the new version → { changed, gone, runtime } */
function diff(home, files) {
  const app = files.filter((f) => f.name.startsWith('app/') && !SKIP.test(f.name));
  if (!app.some((f) => f.name === 'app/server.js') || !app.some((f) => f.name === 'app/public/index.html')) throw new Error('η νέα έκδοση δεν έχει το πρόγραμμα');
  const odd = app.find((f) => !NAME_OK.test(f.name) || f.name.split('/').includes('..'));
  if (odd) throw new Error('παράξενο όνομα αρχείου: ' + odd.name.slice(0, 80));
  const differs = (f) => { try { return shaOf(f.name, fs.readFileSync(path.join(home, f.name))) !== f.sha; } catch (_) { return true; } };
  const names = new Set(app.map((f) => f.name));
  return {
    changed: app.filter(differs),
    gone: walk(path.join(home, 'app'), 'app/', []).filter((n) => !names.has(n)),
    runtime: files.some((f) => f.name.startsWith('runtime/') && differs(f)),
  };
}
async function download(repo, sha, list) {
  const out = new Map(), todo = list.slice();
  const one = async () => {
    for (let f = todo.shift(); f; f = todo.shift()) {
      let last = null;
      for (let i = 0; i < 3 && !out.has(f.name); i++) {
        try {
          const b = await get(`${RAW()}/${repo}/${sha}/${f.name.split('/').map(encodeURIComponent).join('/')}`, 30000);
          if (blobSha(b) !== f.sha) throw new Error('άλλο περιεχόμενο από το αναμενόμενο');
          out.set(f.name, b);
        } catch (e) { last = e; await sleep(400 * (i + 1)); }
      }
      if (!out.has(f.name)) throw new Error(`${f.name}: ${last && last.message}`);
    }
  };
  await Promise.all([one(), one(), one(), one(), one(), one()]);
  return out;
}
/** The new version beside the running one: the files that stay the same are copied from here. → …\nea */
async function stage(home, d, got) {
  const nea = path.join(home, 'nea');
  fs.rmSync(nea, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const fresh = new Set([...got.keys(), ...d.gone]);
  for (const n of walk(path.join(home, 'app'), 'app/', [])) {
    if (fresh.has(n)) continue;
    const to = path.join(nea, n);
    await fs.promises.mkdir(path.dirname(to), { recursive: true });
    await fs.promises.copyFile(path.join(home, n), to);
  }
  for (const [n, b] of got) {
    const to = path.join(nea, n);
    await fs.promises.mkdir(path.dirname(to), { recursive: true });
    await fs.promises.writeFile(to, onDisk(n, b));
  }
  return nea;
}
/** Does the new version start? It is really started, on an empty data folder, with nothing of the shop. → '' or why not */
async function tryOut(nea, ms) {
  const data = path.join(nea, 'dokimi');
  fs.mkdirSync(data, { recursive: true });
  const port = 20000 + crypto.randomInt(20000);
  const env = {};
  // (only what Windows needs: no address of a database, no key, nothing of this program's settings goes along)
  for (const k of Object.keys(process.env)) if (/^(path|pathext|systemroot|systemdrive|windir|comspec|temp|tmp|home|userprofile|lang|tz|number_of_processors|processor_\w+|os)$/i.test(k)) env[k] = process.env[k];
  Object.assign(env, { SFK_MODE: 'server', SFK_PORT: String(port), SFK_DATA: path.join(data, 'data'), APPDATA: path.join(data, 'cfg'), SFK_TRYOUT: '1', SFK_NO_AUTOSYNC: '1', SFK_NO_OPEN: '1', SFK_KEEP_AWAKE: '0', SFK_PHOTO_HASH: '0' });
  let log = '', ended = null;
  const c = spawn(process.execPath, [path.join(nea, 'app', 'server.js')], { cwd: nea, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const keep = (b) => { log = (log + b).slice(-6000); };
  c.stdout.on('data', keep); c.stderr.on('data', keep);
  const gone = new Promise((r) => { c.on('exit', (code) => { ended = `έκλεισε μόνη της (${code})`; r(); }); c.on('error', (e) => { ended = e.message; r(); }); });
  const base = `http://127.0.0.1:${port}`;
  const until = Date.now() + (ms || 45000);
  let why = 'δεν απάντησε';
  try {
    while (Date.now() < until && !ended) {
      try {
        const p = await (await fetch(base + '/ping', { signal: AbortSignal.timeout(3000) })).json();
        if (p.app !== 'sf-kentro' || p.starting) { await sleep(250); continue; }
        const html = await (await fetch(base + '/', { signal: AbortSignal.timeout(5000) })).text();
        const s = await fetch(base + '/api/session', { signal: AbortSignal.timeout(5000) });
        const sj = await s.json();
        const st = await fetch(base + '/api/state', { headers: { Cookie: (s.headers.get('set-cookie') || '').split(';')[0], 'X-SFK': sj.csrf || '' }, signal: AbortSignal.timeout(8000) });
        why = '';
        for (const src of [...html.matchAll(/(?:src|href)="(\/[\w./-]+\.(?:js|css))/g)].map((m) => m[1])) if (!(await fetch(base + src, { signal: AbortSignal.timeout(5000) })).ok) why = 'λείπει το ' + src;
        if (!why && !st.ok) why = `η πρώτη οθόνη απάντησε ${st.status}`;
        break;
      } catch (e) { why = e.message; await sleep(250); }
    }
    if (ended) why = ended;
  } finally { try { c.kill(); } catch (_) { /* ended */ } await Promise.race([gone, sleep(4000)]); }
  if (why) { const line = log.split(/\r?\n/).filter((l) => /error|cannot|unexpected|not defined/i.test(l)).pop(); if (line) why += ' · ' + line.trim().slice(0, 200); }
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return why;
}
/** Every script of the new version can be read by Node / the browser (a screen with a typing error must not go out). */
async function syntax(nea, names) {
  for (const n of names.filter((x) => /\.js$/.test(x))) {
    const why = await new Promise((r) => {
      let err = '';
      const c = spawn(process.execPath, ['--check', path.join(nea, n)], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      c.stderr.on('data', (b) => { err += b; }); c.on('error', (e) => r(e.message)); c.on('exit', (code) => r(code ? (err.split('\n').find((l) => /Error/.test(l)) || 'λάθος στον κώδικα') : ''));
    });
    if (why) return `${n}: ${why.trim().slice(0, 200)}`;
  }
  return '';
}
function mark(home, sha) { fs.writeFileSync(path.join(home, 'ekdosi.txt'), sha); }
/** Only screens: put in place while the program runs (each file whole, by a rename). */
function putScreens(home, nea, d) {
  for (const f of d.changed) {
    const to = path.join(home, f.name), tmp = to + '.neo';
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(nea, f.name), tmp); fs.renameSync(tmp, to);
  }
  for (const n of d.gone) fs.rmSync(path.join(home, n), { force: true });
}
/** The last act of a closing program: the folders change places. A refusal of Windows leaves the old one as it was. → '' or why */
function swap(home, sha) {
  const a = path.join(home, 'app'), n = path.join(home, 'nea', 'app'), old = path.join(home, 'app.palia');
  const mv = (x, y) => { for (let i = 0; ; i++) { try { return fs.renameSync(x, y); } catch (e) { if (i >= 30) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150); } } };
  try {
    if (!fs.existsSync(path.join(n, 'server.js'))) throw new Error('λείπει η νέα έκδοση');
    fs.rmSync(old, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    mv(a, old);
    try { mv(n, a); } catch (e) { mv(old, a); throw e; }
    mark(home, sha);
    return '';
  } catch (e) { return e.message; }
}

/**
 * One look, and all that follows from it.
 * o: { home, repo, branch, current(), sha?, now (asked by a person: no waiting), say(kind, text), reload(), restart(sha), launcher() }
 * → { did: 'nothing'|'screens'|'restart'|'launcher'|'bad'|'same', sha, files }
 */
let running = null;
function look(o) { if (!running) running = run(o).finally(() => { running = null; }); return running; }
async function run(o) {
  const cur = o.current();
  state.step = 'κοιτάζει';
  try {
    const sha = o.sha || await newest(o.repo, o.branch);
    state.sha = sha; state.at = Date.now(); state.fails = 0; state.error = '';
    if (!cur || sha === cur) return { did: 'nothing', sha };
    if (state.bad[sha] && !o.now) return { did: 'bad', sha, why: state.bad[sha] };
    if (!state.foundAt) state.foundAt = Date.now();
    state.step = 'κατεβάζει';
    const d = diff(o.home, await filesOf(o.repo, sha));
    if (d.runtime) { state.step = 'περιμένει ήσυχη στιγμή'; if (!o.now) await quiet(o); o.launcher(); return { did: 'launcher', sha }; }
    const n = d.changed.length + d.gone.length;
    if (!n) { mark(o.home, sha); o.done(sha); return { did: 'same', sha }; } // (only documents or tests changed)
    const got = await download(o.repo, sha, d.changed);
    const nea = await stage(o.home, d, got);
    state.step = 'δοκιμάζει τη νέα έκδοση';
    const why = await syntax(nea, d.changed.map((f) => f.name)) || await tryOut(nea);
    if (why) {
      state.bad[sha] = why;
      fs.rmSync(nea, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      o.say('bad', `Η νέα έκδοση ${sha.slice(0, 7)} δεν ξεκινά και δεν μπήκε (${why}). Το πρόγραμμα συνεχίζει με αυτή που έχει.`);
      return { did: 'bad', sha, why };
    }
    if (d.changed.every((f) => f.name.startsWith('app/public/')) && d.gone.every((x) => x.startsWith('app/public/'))) {
      putScreens(o.home, nea, d); mark(o.home, sha);
      fs.rmSync(nea, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      state.last = { sha, at: new Date().toISOString(), files: n, how: 'screens', ms: Date.now() - state.foundAt }; state.foundAt = 0;
      o.done(sha); o.say('in', `Μπήκε η νέα έκδοση ${sha.slice(0, 7)} (${n} αρχεία οθονών), χωρίς να κλείσει το πρόγραμμα.`); o.reload();
      return { did: 'screens', sha, files: n };
    }
    state.step = 'περιμένει ήσυχη στιγμή';
    if (!o.now) await quiet(o);
    // a newer one came while this one waited: straight to the last, one closing instead of two
    if (!o.sha && (await newest(o.repo, o.branch).catch(() => sha)) !== sha) return run(o);
    state.step = 'μπαίνει';
    o.say('in', `Μπαίνει η νέα έκδοση ${sha.slice(0, 7)} (${n} αρχεία): το πρόγραμμα ξανανοίγει μόνο του σε λίγα δευτερόλεπτα.`);
    o.restart(sha);
    return { did: 'restart', sha, files: n };
  } catch (e) { state.fails++; state.error = e.message; throw e; } finally { if (state.step !== 'μπαίνει') state.step = ''; }
}
async function quiet(o) {
  const t0 = Date.now();
  while (Date.now() - o.postAt() < (Date.now() - t0 > LONG_MS ? 4000 : QUIET_MS)) await sleep(500);
}
let timer = null;
function start(o) {
  if (timer) return;
  const again = (ms) => { timer = setTimeout(tick, ms); timer.unref(); };
  const tick = async () => {
    try { if (o.enabled()) await look(o); } catch (_) { /* said in state.error; asked again */ }
    again(Math.min(EVERY_MS * Math.pow(2, Math.min(state.fails, 4)), 10 * 60000)); // (no internet: more and more rarely)
  };
  again(Number(process.env.SFK_HOT_FIRST_MS) || 8000);
}
module.exports = { start, look, state, newest, filesOf, diff, download, stage, tryOut, syntax, swap, putScreens, blobSha, shaOf };
