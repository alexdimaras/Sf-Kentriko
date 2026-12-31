'use strict';
// The program on a shop's PC (SF-Kentro-Topiko.cmd): the address of the shared database and the secret key are read
// from files on that PC (never typed on a command line, never in the repository or a chat)
for (const [env, file] of [['SFK_DATABASE_URL', 'SFK_DATABASE_URL_FILE'], ['SFK_SECRET_KEY', 'SFK_SECRET_KEY_FILE'], ['SFK_DB_CA', 'SFK_DB_CA_FILE']]) {
  if (!process.env[env] && process.env[file]) { try { const v = require('fs').readFileSync(process.env[file], 'utf8').replace(/^\uFEFF/, '').trim(); if (v) process.env[env] = v; } catch (_) { /* not there: without it */ } }
}
// SF Κέντρο — back-office app.
//  • Local mode (default): a small web server on this PC only (127.0.0.1); the screen opens in Edge app mode.
//    Close the black window to exit.
//  • Server mode (SFK_MODE=server): one copy of the program, in the cloud or on one shop PC, and every PC opens
//    it in a browser with its own user name and password. All PCs see the same data at once (live updates).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const VERSION = '1.6.0';
// The main program runs on the shop PC. Workers and phones connect to it through LAN or Cloudflare Tunnel.
const PORT0 = Number(process.env.SFK_PORT) || 17321;
const MODE = process.env.SFK_MODE === 'server' ? 'server' : 'local';
const SERVER = MODE === 'server';
const BIND = process.env.SFK_HOST || (SERVER ? '0.0.0.0' : '127.0.0.1');
// server mode: the addresses people type (e.g. kentro.example.gr); empty = any (shop network)
const ALLOWED_HOSTS = String(process.env.SFK_ALLOWED_HOSTS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
// GitHub Codespaces forwards the port under its own https name: that one address is also accepted (and shown for the phone)
const CODESPACE_HOST = process.env.CODESPACE_NAME ? `${process.env.CODESPACE_NAME}-${PORT0}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'}`.toLowerCase() : '';
const PLATFORM_HOST = CODESPACE_HOST;
const TRUST_PROXY = process.env.SFK_TRUST_PROXY === '1'; // only trust a proxy when explicitly configured
// a small machine (free cloud: 512 MB): heavy work one piece at a time
const SMALL = typeof process.constrainedMemory === 'function' && process.constrainedMemory() > 0 && process.constrainedMemory() < 1.5e9 || process.env.SFK_SMALL === '1';
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

const store = require('./lib/store');
const settings = require('./lib/settings');
const catalog = require('./lib/catalog');
const checks = require('./lib/checks');
const jobs = require('./lib/jobs');
const suppliers = require('./lib/suppliers');
const pricelist = require('./lib/pricelist');
const market = require('./lib/market');
const drafts = require('./lib/drafts');
const extract = require('./lib/extract');
const wooexport = require('./lib/wooexport');
const oldexports = require('./lib/oldexports');
const localai = require('./lib/localai');
const dashboard = require('./lib/dashboard');
const reports = require('./lib/reports');
const supplierinfo = require('./lib/supplierinfo');
const security = require('./lib/security');
const supplierfind = require('./lib/supplierfind');
const users = require('./lib/users');
const devices = require('./lib/devices');
const fixes = require('./lib/fixes');
// the live copy of the data: the shared database when it is set (SFK_DATABASE_URL), else the private GitHub repository
const cloudsave = process.env.SFK_DATABASE_URL ? require('./lib/pgsave') : require('./lib/cloudsave');
const coord = require('./lib/coord');
const jobtypes = require('./lib/jobtypes');
const audit = require('./lib/audit');
const events = require('./lib/events'); // one log of what went wrong, from every part (lib/events.js)
const engine = require('./lib/engine');
const bg = require('./lib/bg');
const pause = require('./lib/pause'); // (9/12) «Παύση»: one switch for all the work the program does by itself
// (9/12) «Τερματισμός» at once: from that moment the computers are told to stop and the queue gives nothing (closeNow)
let closing = 0;
let closingEnd = false;
const U = require('./lib/util');
const { AsyncLocalStorage } = require('async_hooks');
const reqCtx = new AsyncLocalStorage(); // which browser tab caused a change (so it is not told about its own changes)

const TOKEN = crypto.randomBytes(18).toString('hex');
try { process.title = 'SF Kentro'; } catch (_) { /* ignore */ }
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.csv': 'text/csv; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8' };
let port = PORT0;

// ---------- helpers ----------
// what is sent out is compressed when the other side takes it (texts: about 5–10 times smaller) and counted for diagnostics
const zlibS = require('zlib');
const COMPRESSIBLE = /json|javascript|css|html|text|svg|xml|csv|markdown/i;
function send(res, code, body, type, extra) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const ct = type || 'application/json; charset=utf-8';
  const req = res.req;
  const gz = buf.length > 1024 && COMPRESSIBLE.test(ct) && !/gzip/i.test(ct) && !(extra && extra['Content-Encoding']) && req && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  if (gz) { buf = zlibS.gzipSync(buf, { level: 6 }); extra = Object.assign({}, extra || {}, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }); }
  try { const u = String((req && req.url) || ''); require('./lib/bandwidth').add(u.startsWith('/api/worker/') ? 'http.workers' : u.startsWith('/api/') ? 'http.screens' : 'http.files', buf.length + 250); } catch (_) { /* a counter only */ }
  res.writeHead(code, Object.assign({ 'Content-Type': ct, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' }, extra || {}));
  res.end(buf);
}
const BIG_BODY = new Set(['POST /api/backup/upload', 'POST /api/csv/detect', 'POST /api/csv/import', 'POST /api/pricelist/preview', 'POST /api/pricelist/import']);
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Το αρχείο είναι πολύ μεγάλο.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('Λάθος δεδομένα.')); }
    });
    req.on('error', reject);
  });
}
function saveExport(name, content) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const m = String(name).match(/^(.*?)((?:\.json)?\.[a-z0-9]+)?$/i); // "x.json.gz" keeps both endings
  const base = m[1], ext = m[2] || '.csv';
  let fname = base + '-' + stamp + ext;
  for (let i = 2; fs.existsSync(store.exportPath(fname)); i++) fname = base + '-' + stamp + '-' + i + ext;
  const p = store.exportPath(fname);
  if (content && content.fromFile) fs.renameSync(content.fromFile, p); else fs.writeFileSync(p, content);
  return { file: SERVER ? '' : p, name: fname, url: `/api/export/${encodeURIComponent(fname)}` + (SERVER ? '' : `?t=${TOKEN}`) };
}
function openPath(target, select) {
  if (SERVER) return; // nothing opens on the server: files are downloaded in the browser
  const opt = { detached: true, stdio: 'ignore', windowsHide: true };
  if (process.platform === 'win32') {
    const quoted = '"' + String(target).replace(/"/g, '') + '"';
    if (/^https?:\/\//i.test(target)) spawn('rundll32.exe', ['url.dll,FileProtocolHandler', target], opt).unref();
    else if (select) spawn('explorer.exe', ['/select,' + quoted], Object.assign({ windowsVerbatimArguments: true }, opt)).unref();
    else spawn('explorer.exe', [quoted], Object.assign({ windowsVerbatimArguments: true }, opt)).unref();
  } else if (process.platform === 'darwin') spawn('open', select ? ['-R', target] : [target], opt).unref();
  else spawn('xdg-open', [select ? path.dirname(target) : target], opt).on('error', () => {}).unref();
}
/** A web page in a tab of the person's Chrome (Edge or the default browser if Chrome is not installed). */
function openBrowser(url) {
  if (process.env.SFK_NO_OPEN || SERVER) return;
  try { url = new URL(url).href; } catch (_) { return; }
  if (!/^https?:\/\//i.test(url)) return;
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
    const exe = candidates.find((p) => { try { return fs.existsSync(p); } catch (_) { return false; } });
    if (exe) {
      try { spawn(exe, [url], { detached: true, stdio: 'ignore' }).on('error', () => openDefault(url)).unref(); return; } catch (_) { /* fall back */ }
    }
    return openDefault(url);
  }
  openDefault(url);
}
const reportKeys = new Map(); // report file -> key for its link

function openDefault(url) {
  try {
    if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', (e) => console.error('open browser:', e.message)).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } catch (e) { console.error('open browser:', e.message); }
}
function openApp(url) {
  if (process.env.SFK_NO_OPEN || SERVER) return;
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
    const exe = candidates.find((p) => { try { return fs.existsSync(p); } catch (_) { return false; } });
    if (exe) {
      const profile = path.join(store.appConfigDir(), 'window');
      try {
        spawn(exe, ['--app=' + url, '--window-size=1440,920', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-features=Translate'], { detached: true, stdio: 'ignore' })
          .on('error', (e) => { console.error('Edge:', e.message); openDefault(url); }).unref();
      } catch (e) { console.error('Edge:', e.message); openDefault(url); }
    } else openDefault(url);
  } else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
const num = (v) => Number(v) || 0;
// how many products each supplier has: 17.000 products are matched once per change of the catalogs or the suppliers
let supCounts = null;
function supplierCounts() {
  const key = [catalog.bothVer(), store.ver('suppliers')];
  if (supCounts && supCounts.key.every((x, i) => x === key[i])) return supCounts.counts;
  const counts = {};
  for (const site of ['sf', 'st']) for (const p of catalog.load(site).products) {
    if (p.type === 'variation') continue;
    const s = suppliers.forProduct(p);
    if (s) { counts[s.id] = counts[s.id] || { sf: 0, st: 0 }; counts[s.id][site]++; }
  }
  supCounts = { key, counts };
  return counts;
}
async function stateView(ctx) { return { asks: SERVER && ctx.user && ctx.user.role === 'admin' ? devices.waiting().length : 0, version: VERSION, ui: uiRev(), mode: MODE, user: ctx.user || null, dataDir: SERVER ? '' : store.dir(), summary: catalog.summary(), settings: settings.all(), jobs: jobs.running().concat(coordReady ? (await coord.live().catch(() => [])).filter((j) => j.type !== 'codes.web' && j.type !== 'market.shop' && j.type !== 'ai.call').map((j) => Object.assign({}, j, { log: (j.log || []).slice(-3), result: undefined })) : []), workers: coordReady && SERVER ? await coord.stats().catch(() => null) : null, strategies: settings.STRATEGIES, platform: process.platform, instances: SERVER ? [] : otherInstances(), cloud: cloudsave.status(), engine: engine.status() }; }

// ---------- API ----------
// (11/12 «πατάω μια εργασία πχ έλεγξε τις άγνωστες μάρκες και δεν ελέγχει όλες») a person's button checks EVERY name that
// waits, one by one at the engines' own pace, with its progress in the bar (Σταμάτα stops it); never a hidden 5 or 10.
// (14/12 «διασταύρωση μαρκών … να έχει μνήμη αν κλείνω και ανοίγω το πρόγραμμα») the names still to check are written down
// after every brand (lib/resume.js): a close / update / crash goes on from the next name at the next start — not from the
// beginning, and not forgotten. o: { auto (the program's own hourly round), done (already checked, for the counter) }
function startBrandChecks(names, title, o) {
  o = o || {};
  if (jobs.busy('brandcheck-auto')) return { running: true, text: 'Ο έλεγχος μαρκών τρέχει ήδη — η πρόοδος φαίνεται στη μπάρα.' };
  if (!names.length) return { nothing: true, text: 'Καμία μάρκα δεν περιμένει διασταύρωση (ελέγχθηκαν όλες πρόσφατα).' };
  const before = Number(o.done) || 0, all = before + names.length;
  const job = jobs.start('brandcheck-auto', `${title} (${all})`, async (j) => {
    const BC = require('./lib/brandcheck');
    const outL = [];
    // (14/12 «1,9 ώρες για 268 μάρκες») two brands at a time: the engines keep their own pace, a brand that waits for
    // one engine no longer holds the other engines idle
    // (15/12 D-15a) after each brand, what is left is kept: closing the program in the middle → it goes on at the next start
    let next = 0, done = 0;
    const finished = new Set();
    const one = async () => {
      while (next < names.length && !j.cancelled()) {
        const n = names[next++];
        j.progress(before + done, all, n);
        try { const r = await BC.check(n, { signal: j.signal, cancelled: () => j.cancelled() }); outL.push(`${n}: ${r.label}`); j.log(`${n}: ${r.label}`); } catch (e) { j.log(`${n}: ${e.message}`); }
        if (j.cancelled()) break; // (stopped in the middle of this name: it is checked again at the next start)
        done++; finished.add(n);
        const left = names.filter((x) => !finished.has(x));
        j.remember({ names: left, title, done: before + done }, left.length, all);
      }
    };
    await Promise.all([one(), one()]);
    j.progress(before + done, all, '');
    require('./lib/brands').reset();
    try { require('./lib/brandview').reset(); } catch (_) { /* none */ }
    return { checked: outL };
  }, { auto: !!o.auto, resume: { kind: 'brands', args: { names, title, done: before }, left: names.length, total: all } });
  const head = names.slice(0, 6).join(', ') + (names.length > 6 ? ` και ${names.length - 6} ακόμα` : '');
  return { job, started: true, names, n: names.length, text: `Ο έλεγχος ξεκίνησε για ${names.length} ${names.length === 1 ? 'μάρκα' : 'μάρκες'}: ${head}. Δύο μαζί, στον ρυθμό των μηχανών· η πρόοδος στη μπάρα.` };
}

// (14/12) the brands' own sites read and written in Greek, one by one (lib/brandabout.js); the person's button and the
// hourly turn use the same job
function startBrandAbout(names, title, o) {
  if (jobs.busy('brand-about')) return { running: true, text: 'Η ανάγνωση των sites των μαρκών τρέχει ήδη — η πρόοδος φαίνεται στη μπάρα.' };
  if (!names.length) return { text: 'Καμία μάρκα δεν περιμένει.' };
  const job = jobs.start('brand-about', `${title} (${names.length})`, async (j) => {
    const BA = require('./lib/brandabout');
    const out = [];
    let i = 0, last = null;
    for (const n of names) {
      if (j.cancelled()) break;
      j.progress(i++, names.length, n);
      try {
        const r = await BA.refresh(n, { signal: j.signal });
        last = r;
        const line = r.skipped ? r.text : r.el ? `${n}: γράφτηκε από το ${r.host}` : `${n}: ${r.error || (r.notes || [])[0] || 'τίποτα έγκυρο'}`;
        out.push(line); j.log(line);
      } catch (e) { j.log(`${n}: ${e.message}`); }
    }
    j.progress(i, names.length, '');
    return names.length === 1 && last ? Object.assign({ label: last.el ? 'γράφτηκε' : 'δεν γράφτηκε', why: [last.el || last.text || last.error || (last.notes || [])[0] || ''] }, { checked: out }) : { checked: out };
  }, o && o.auto ? { auto: true } : undefined);
  return { job, started: true, names, n: names.length, text: `Διαβάζω το επίσημο site για ${names.length === 1 ? 'τη ' + names[0] : names.length + ' μάρκες'}…` };
}

// (14/12 owner's pack, the first minutes after a start: «GET /api/workers/live» 12,7″ avg / 16″ max, «GET /api/system/status»
//  7,9″ / 15″ — each answer waited for the database's queue and the whole-catalog work of the start) the screens of
//  «how things are» answer AT ONCE with the last answer while a fresh one is made behind (never two at once); only the
//  very first answer is waited for — and the system's whole look is kept on disk, so even that one is instant after a
//  restart (marked `cachedAt`: from when it is). maxAge: how old an answer may be and still be given without a refresh.
const fastMemo = new Map();
async function liveNow() {
  const snap = await coord.snapshot(80);
  return Object.assign(require('./lib/liveview').build({ now: snap.at, snap, workers: await coord.workersView(), loads: workerLoad, active: workerActive, workerRev: WORKER_REV, services: servicesView() }), { economy: require('./lib/bandwidth').economy() });
}
function fastAnswer(key, maxAgeMs, make, o) {
  o = o || {};
  let m = fastMemo.get(key);
  if (!m) { m = { at: 0, v: undefined, p: null }; fastMemo.set(key, m); if (o.keep) { const k = store.read(o.keep, null); if (k && k.v !== undefined) { m.v = Object.assign({}, k.v, { cachedAt: k.at, fromLastRun: true }); m.at = 0; } } }
  const refresh = () => {
    if (!m.p) m.p = Promise.resolve().then(make).then((v) => { m.v = v; m.at = Date.now(); if (o.keep) store.writeSoon(o.keep, { at: new Date().toISOString(), v }, 5000); return v; }).finally(() => { m.p = null; });
    return m.p;
  };
  if (m.v !== undefined && Date.now() - m.at < maxAgeMs) return m.v;
  const p = refresh();
  if (m.v !== undefined) { p.catch(() => {}); return m.at ? m.v : Object.assign({}, m.v); }
  return p;
}

let adCounts = { v: '', counts: null };
/** The two shops' automatic reading, when it is due (lib/catalog.js syncDue): never in a pause, never beside heavy work. */
function autoSync() {
  try {
    if (!engine.status().ready || pause.on() || closing || jobs.busy('sync')) return null;
    let due = catalog.syncDue();
    // (beside a long research it waits for its end — but not for ever: a reading late by half its time again starts anyway)
    if (due.length && jobs.running().some((j) => j.heavy)) { const sum = catalog.summary(), h = Number(settings.all().autoSyncHours) || 12; due = due.filter((x) => !sum[x].syncedAt || (Date.now() - new Date(sum[x].syncedAt)) / 36e5 > h * 1.5); }
    return due.length ? routes['POST /api/sync']({ sites: due }, null, null, { auto: true }) : null;
  } catch (e) { console.error('auto sync:', e.message); return null; }
}

const routes = {
  // where the data is kept and whether everything is in: for the sign on every screen
  'GET /api/build': () => buildInfo(),
  'GET /api/save-status': () => { const c = cloudsave.status(); return { enabled: !!c.enabled, where: c.where || (c.enabled ? 'GitHub' : 'δίσκος'), savedAt: c.savedAt || null, loadedAt: c.loadedAt || null, pending: !!c.pending, error: c.error || '', blocked: !!c.blocked, away: !!c.away, now: new Date().toISOString() }; },
  'POST /api/save-now': async () => { const r = await cloudsave.save('χειροκίνητα'); const c = cloudsave.status(); return { ok: !(r && r.error) && !c.error, error: (r && r.error) || c.error || '', savedAt: c.savedAt || null, pending: !!c.pending, blocked: !!c.blocked, away: !!c.away, where: c.where || 'GitHub', enabled: !!c.enabled, sent: r && r.sent != null ? r.sent : null }; },
  'GET /api/state': async (q, _, ctx) => { if (!store.read('catalog-meta', null)) await engine.loaded(); return await stateView(ctx); },
  'GET /api/dashboard': () => dashboard.build(),
  // (14/12 «να καταγράφει κάθε μέρα τι κάνει») the day's page: counts + lines; ?day=YYYY-MM-DD for an earlier day
  'GET /api/journal': (q) => Object.assign(require('./lib/journal').view(/^\d{4}-\d\d-\d\d$/.test(String(q.day || '')) ? String(q.day) : ''), { resume: require('./lib/resume').list().map((r) => ({ label: r.label || r.kind, left: r.left, total: r.total, at: r.at, restarts: r.restarts || 0, auto: r.auto })) }),

  // Sync
  'POST /api/sync': (b, _q, _ctx, o) => {
    // the site never read (or read longest ago) first: a restart in the middle never leaves the same one behind twice
    const sum0 = catalog.summary();
    const age = (x) => { const t = sum0[x] && sum0[x].syncedAt ? new Date(sum0[x].syncedAt).getTime() : 0; return t; };
    const sites = (b.sites && b.sites.length ? b.sites : ['sf', 'st']).filter((x) => catalog.SITES.includes(x)).sort((x, y) => age(x) - age(y));
    return jobs.start('sync', b.full ? 'Πλήρης ανάγνωση προϊόντων' : 'Ανάγνωση προϊόντων', async (job) => {
      const out = {};
      let derivedError = '';
      await engine.ready();
      const progress = catalog.makeProgress(job);
      // what reads BOTH catalogs (accents, types, the products by id, the links, the few numbers) is done once, by
      // this job, after the last shop is saved: the handle lives here, so no other job can share it
      const batch = catalog.beginBatch((t) => progress.phase(t));
      // both shops at the same time: the total time is that of the bigger shop (one after the other on a small cloud machine: half the memory)
      const one = async (site) => {
        // each shop has its own record: when it was read, how many products, whether it finished or failed
        catalog.readStarted(site, !!b.full);
        try {
          out[site] = await catalog.syncSite(site, job, { full: !!b.full, progress, batch });
          catalog.readEnded(site, out[site], null, !out[site]);
          if (out[site]) job.log(`${settings.all().sites[site].name}: έτοιμο.`);
          // free cloud: each shop is kept in GitHub as soon as it is read (whatever happens next, it is not read again)
          if (out[site] && cloudsave.status().enabled) { const sv = await cloudsave.save('ανάγνωση ' + site); if (sv && sv.error) job.log('Φύλαξη στο GitHub: ' + sv.error); }
        } catch (e) {
          const stopped = job.cancelled() || (e && e.cancelled);
          catalog.readEnded(site, null, e, stopped);
          out[site] = { error: stopped ? 'Σταμάτησε πριν τελειώσει.' : e.message }; job.log(`${settings.all().sites[site].name}: ${out[site].error}`);
        }
      };
      engine.hold(); // nothing is rebuilt while the shops are being read; once, at the end
      try {
        if (SMALL) { for (const site of sites) { if (job.cancelled()) { catalog.readEnded(site, null, null, true); out[site] = { error: 'Σταμάτησε πριν ξεκινήσει.' }; continue; } await one(site); } } else await Promise.all(sites.map(one));
        // once, after the last save — and before the engine is let go: whatever was written to disk is in the
        // derived files too. It runs also when the job was stopped in the middle: a saved shop must not be left
        // with the other shop's old accents, types, links or numbers.
        const derived = await batch.flush();
        if (derived.error) { derivedError = derived.error; job.log('Βοηθητικά (accents, τύποι, σύνδεσμοι): ' + derived.error); }
      } finally { engine.release(); }
      checks.invalidate(); suppliers.resetIndex(); fixes.invalidate();
      if (job.cancelled()) return out;
      if (sites.every((s) => out[s] && out[s].error)) throw new Error(sites.map((s) => `${settings.all().sites[s].name}: ${out[s].error}`).join(' / '));
      // free cloud: what was read is kept in GitHub at once, before anything else can go wrong
      if (cloudsave.status().enabled) { progress.phase('Φύλαξη στο GitHub…'); const sv = await cloudsave.save('ανάγνωση sites'); if (sv && sv.error) job.log('Φύλαξη στο GitHub: ' + sv.error); else job.log('Φυλάχτηκαν στο GitHub.'); }
      // checks, fixes and the work flow are built again in the background, in slices; the job ends when they are ready
      // from here on nothing has a measurable total: the progress stays «still working», with the real step
      progress.phase('Ξαναχτίσιμο ελέγχων…');
      await engine.settle((stepText) => progress.phase(stepText || 'Ξαναχτίσιμο ελέγχων…'));
      progress.phase('Επανυπολογισμός τιμών αγοράς…');
      await market.recomputeAsync();
      progress.phase('Ολοκλήρωση…');
      if (cloudsave.status().enabled) await cloudsave.save('έλεγχοι');
      // the shops are saved, but the work done for both of them failed: the job says so, it does not report success
      if (derivedError) throw new Error('Οι κατάλογοι αποθηκεύτηκαν, αλλά τα βοηθητικά δεν ενημερώθηκαν: ' + derivedError);
      return out;
    }, { heavy: true, auto: !!(o && o.auto) });
  },
  'POST /api/probe': async (b) => catalog.probe(b.site),
  'POST /api/csv/detect': (b) => { const d = catalog.csvDetect(U.decodeText(Buffer.from(b.base64 || '', 'base64'))); delete d.sample; return d; },
  'POST /api/csv/import': (b) => { const r = catalog.csvImport(b.site === 'st' ? 'st' : 'sf', U.decodeText(Buffer.from(b.base64 || '', 'base64')), b.mapping); checks.invalidate(); fixes.invalidate(); market.recompute(); return r; },
  'GET /api/history': () => store.read('history', []),

  // Products
  'GET /api/products': (q) => catalog.productsView(q),
  // a product's history (every decision, never written over) and «Επαναφορά» of an earlier value (a change of its own)
  'GET /api/sources/reliability': () => require('./lib/sources').view(),
  // (29/11 master §12) «Υγεία καταλόγου»: the last measurement and the one before; a new one; the products behind a figure
  'GET /api/catalog-health': () => require('./lib/cataloghealth').view(),
  'POST /api/catalog-health/measure': () => jobs.start('health', 'Υγεία καταλόγου: μέτρηση', async (job) => { job.progress(0, 1, 'Μετράω όλο τον κατάλογο…'); await new Promise((x) => setImmediate(x)); const r = await require('./lib/cataloghealth').runFull(); job.progress(1, 1, 'Έγινε'); return { at: r.at, total: r.total }; }),
  'GET /api/catalog-health/items': (q) => require('./lib/cataloghealth').items(String(q.id || ''), q.site === 'st' || q.site === 'sf' ? q.site : '', { acts: q.acts === '1' }),
  // (29/11 master §4) the variable products and the duplicates of a site, from what was read (nothing searched or written)
  'GET /api/variants/audit': (q) => { const r = require('./lib/variantaudit').audit(q.site === 'st' ? 'st' : 'sf'); const kind = q.kind ? String(q.kind) : ''; const list = r.issues.filter((x) => !kind || x.kind === kind); return { site: r.site, checked: r.checked, variable: r.variable, counts: r.counts, kinds: require('./lib/variantaudit').KINDS, total: list.length, issues: list.slice(0, Math.min(500, Number(q.n) || 200)) }; },
  'GET /api/product/history': (q) => ({ rows: require('./lib/decisionlog').forProductNow(q.site === 'st' ? 'st' : 'sf', Number(q.id)).slice(0, 200) }),
  'GET /api/decisions/recent': (q) => ({ rows: require('./lib/decisionlog').recent({ field: q.field ? String(q.field).slice(0, 20) : '', site: q.site === 'st' || q.site === 'sf' ? q.site : '', by: q.by ? String(q.by).slice(0, 60) : '', q: q.q ? String(q.q).slice(0, 80) : '', open: q.open === '1', n: Number(q.n) || 150 }), fields: fixes.FIELDS }),
  'POST /api/product/restore': (b, _, ctx) => {
    const site = b.site === 'st' ? 'st' : 'sf';
    const row = require('./lib/decisionlog').forProduct(site, Number(b.id)).find((r) => r.hash === String(b.hash || ''));
    if (!row) throw new Error('Δεν βρέθηκε αυτή η γραμμή του ιστορικού.');
    const v = b.which === 'to' ? row.toRaw : row.fromRaw;
    if (v == null || v === '') throw new Error('Αυτή η τιμή δεν επαναφέρεται από εδώ (κράτα την ως πληροφορία).');
    return fixes.setManual(site, Number(b.id), row.field, row.field === 'cats' ? { id: v.id } : v, ctx.user ? ctx.user.name : '');
  },
  'GET /api/product': (q) => {
    const site = q.site === 'st' ? 'st' : 'sf';
    const d = catalog.productDetail(site, q.id);
    if (!d) return Promise.reject(new Error('Δεν βρέθηκε το προϊόν.'));
    // what this product still needs, in one list: the steps of the work flow and the ready changes waiting for a yes
    try {
      const id = Number(q.id);
      const row = require('./lib/flow').compute().rows.get(site + ':' + id);
      const fx = fixes.compute().items.filter((c) => c.site === site && c.pid === id && c.status === 'pending');
      d.todo = {
        stage: row ? row.stage : 5,
        problems: row ? row.problems.filter((x) => x.state !== 'done').map((x) => ({ stage: x.stage, text: x.text, state: x.state, hint: x.hint || '', field: x.field || '' })) : [],
        fixes: fx.map((c) => ({ id: c.id, field: c.field, label: c.label, level: c.level, confidence: c.confidence || 0, why: String(c.why || '').slice(0, 300), to: typeof c.to === 'string' ? c.to.slice(0, 200) : c.field === 'images' ? `${(c.to || []).length} φωτογραφίες` : c.field === 'desc' ? 'νέα περιγραφή' : '' })),
      };
    } catch (e) { d.todo = null; }
    return d;
  },
  'POST /api/link': (b) => { catalog.setManualLink(num(b.sfId), b.stId === null ? null : num(b.stId)); checks.invalidate(); fixes.invalidate(); return { ok: true }; },
  'GET /api/categories': (q) => { const site = q.site === 'st' ? 'st' : 'sf'; const idx = catalog.categoryIndex(site); const lv = catalog.categoryAdLevels(site); return idx.cats.map((c) => ({ id: c.id, name: c.name, parent: c.parent, count: c.count, path: idx.pathOf(c.id).join(' › '), ads: lv.get(c.id) || 'ok', regulated: lv.get(c.id) === 'banned' })).sort((a, b) => a.path.localeCompare(b.path, 'el')); },
  'GET /api/brands': () => catalog.brandsList(),
  'GET /api/attributes': (q) => catalog.attributeNames(q.site === 'st' ? 'st' : 'sf'),
  'GET /api/search-other': (q) => {
    const site = q.site === 'st' ? 'st' : 'sf';
    const term = U.foldKey(q.q || '').split(' ').filter(Boolean);
    if (!term.length) return [];
    return catalog.load(site).products.filter((p) => p.type !== 'variation').filter((p) => { const h = U.foldKey(p.name + ' ' + p.sku); return term.every((t) => h.includes(t)); }).slice(0, 15).map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: p.price }));
  },

  // Checks
  'GET /api/checks': (q) => { const r = checks.cached(q.force === '1'); return { counts: r.counts, at: r.at, checks: r.checks.map((c) => Object.assign({}, c, { items: c.items.slice(0, Number(q.limit) || 400), total: c.items.length })) }; },
  'GET /api/check': (q) => { const r = checks.cached(); const c = r.checks.find((x) => x.id === q.id); if (!c) throw new Error('Δεν βρέθηκε ο έλεγχος.'); return c; },
  'POST /api/checks/fix': (b) => { const r = checks.fixFile(b.id, b.ids, b.overrides); const f = saveExport(r.name, r.csv); return Object.assign({ count: r.count, site: r.site, skipped: r.skipped || [], newCategories: r.newCategories || [], note: r.note || '' }, f); },
  'POST /api/checks/ignore': (b) => { checks.setIgnored(b.id, (b.keys || []).map(String), b.on !== false); return { ok: true }; },

  // Fixes waiting for approval: everything the program can correct by itself, filled in here (never on the sites)
  'GET /api/fixes': (q) => fixes.view(q),
  // (10/12 «όλες τις αλλαγές από παντού εδώ») every place that waits for a yes, with its count (lib/inbox.js, 60″)
  'GET /api/fixes/inbox': (q) => require('./lib/inbox').view({ fresh: q.fresh === '1' }),
  'POST /api/fixes/decide': (b, _, ctx) => fixes.decide(b.ids || [], b.status, ctx.user ? ctx.user.name : '', b.edited),
  // (29/11 master §3) an earlier decision against a newer finding: keep the earlier one · keep mine · take the new one
  'POST /api/fixes/keep-prior': (b, _, ctx) => fixes.keepPrior(String(b.id || ''), ctx.user ? ctx.user.name : ''),
  'POST /api/fixes/ack': (b) => fixes.ackReview(String(b.id || '')),
  'POST /api/fixes/reason': (b, _, ctx) => fixes.setReason(String(b.id || ''), String(b.reason || ''), ctx.user ? ctx.user.name : ''),
  'POST /api/fixes/take-new': (b, _, ctx) => fixes.takeNew(String(b.id || ''), ctx.user ? ctx.user.name : ''),
  // «ΕΠΑΝΕΡΕΥΝΑ / ΕΛΕΓΧΟΣ ΞΑΝΑ» of approved changes: one product, chosen ones, or all (with the filters of the screen)
  'POST /api/fixes/recheck': (b, _, ctx) => {
    const plan = fixes.recheckPlan({ ids: Array.isArray(b.ids) ? b.ids.slice(0, 2000) : [], keys: Array.isArray(b.keys) ? b.keys.slice(0, 2000) : [], site: b.site === 'st' || b.site === 'sf' ? b.site : '', group: b.group ? String(b.group) : '', field: b.field ? String(b.field) : '', full: !!b.full });
    fixes.invalidateSoon(3000); // (the rules are checked again too — titles, categories, descriptions — right after the answer)
    if (!plan.keys.length) return { queued: 0, skipped: plan.skipped, rules: plan.rules, text: plan.skipped ? `Όλα ερευνήθηκαν ήδη μετά την έγκριση, με τα σημερινά κριτήρια και επαρκή κάλυψη (${plan.skipped}). «Πλήρης έλεγχος» για να ξαναψαχτούν.` : 'Τίποτα για έρευνα: οι κανόνες (τίτλοι, κατηγορίες, περιγραφές) ελέγχθηκαν ξανά τώρα.' };
    const cf = require('./lib/codefind');
    const keys = require('./lib/recheck').oldestFirst(plan.keys, (store.read('web-codes', null) || {}).products || {});
    const items = cf.itemsFor(keys.slice(0, 1500), b.full ? 'full' : '').map((it) => Object.assign(it, { needs: plan.needs[it.k] && plan.needs[it.k].length ? plan.needs[it.k] : it.needs }));
    const by = ctx && ctx.user ? ctx.user.name : '';
    return (async () => {
      const ws = coordReady ? (await coord.workersView()).filter((w) => w.online && (w.caps.types || []).includes('codes.web')) : [];
      const run = { origin: 'manual', kind: 'recheck', by, reason: 'έλεγχος ξανά των εγκεκριμένων' };
      if (ws.length) {
        const r = await require('./lib/recheck').queue({ items, coord, payloadOf: (list) => webPayload(list, run) });
        return { queued: r.queued, already: r.already, more: Math.max(0, plan.keys.length - 1500), skipped: plan.skipped, rules: plan.rules, computers: ws.length };
      }
      jobs.start('codes', `Έλεγχος ξανά εγκεκριμένων (${items.length})`, (job) => webCodes(job, { items: items.slice(0, 60), run: Object.assign({ id: U.uid('r'), at: new Date().toISOString() }, run) }));
      return { queued: Math.min(60, items.length), skipped: plan.skipped, rules: plan.rules, computers: 0 };
    })();
  },
  // (29/11 master §10) the last check before the file, without making it
  'GET /api/fixes/export-check': (q) => { const g = fixes.exportGate(q.site === 'st' ? 'st' : 'sf'); return { ok: g.ok.length, notes: g.notes.slice(0, 200), held: g.held.slice(0, 200), blocked: g.blocked.slice(0, 200), counts: { ok: g.ok.length, notes: g.notes.length, held: g.held.length, blocked: g.blocked.length } }; },
  // (31/12) the sure ones by kind with a sample, for the one box of the screen; approved with the counts the person saw
  'GET /api/fixes/sure': (q) => ({ kinds: fixes.sureKinds(q.site === 'st' ? 'st' : q.site === 'sf' ? 'sf' : '', String(q.field || '').split(',').filter(Boolean)) }),
  'POST /api/fixes/approve-sure': (b, _, ctx) => {
    const site = b.site === 'st' ? 'st' : b.site === 'sf' ? 'sf' : '';
    if (b.kinds && typeof b.kinds === 'object') return fixes.approveKinds(site, b.kinds, ctx.user ? ctx.user.name : '');
    // one kind by name (EAN / brand / title): only when the person saw the same count (nothing new slipped in meanwhile)
    if (b.field) { const n = fixes.sureOf(String(b.field), site).length; if (b.expect != null && Number(b.expect) !== n) { const e = new Error(`Άλλαξαν στο μεταξύ: τώρα είναι ${n}. Ξαναδές τη λίστα.`); e.status = 409; throw e; } }
    return fixes.approveSure(site, b.group || '', ctx.user ? ctx.user.name : '', b.field ? String(b.field) : '');
  },
  'POST /api/fixes/export': (b, _, ctx) => { const site = b.site === 'st' ? 'st' : 'sf'; const r = fixes.exportFile(site, ctx.user ? ctx.user.name : '', { save: saveExport }); return Object.assign({ count: r.count, products: r.products, changes: r.changes, site, gtin: r.gtin, gate: r.gate, files: r.files.map((f) => Object.assign({ label: f.label, count: f.count }, f.saved)) }, r.saved); },
  // correction files of before 23/12 that would erase fields: which, and the products that look hurt now
  'GET /api/fixes/old-exports': () => oldexports.view() || { files: [], products: 0, hurt: [], acked: true },
  'POST /api/fixes/old-exports/seen': (b, _, ctx) => oldexports.acknowledge(ctx.user ? ctx.user.name : ''),
  'POST /api/fixes/find': (b) => jobs.start('fixes', 'Αναζήτηση στοιχείων στους αντιπροσώπους', (job) => heldWhile(() => fixes.findSources(job, { maxPages: Math.min(1000, Number(b.maxPages) || 150) })), { heavy: true, resume: { kind: 'route', args: { route: 'POST /api/fixes/find', body: { maxPages: Number(b.maxPages) || 150 } } } }),
  'POST /api/fixes/page': (b) => fixes.fromPage(b.site === 'st' ? 'st' : 'sf', b.id, b.url),
  'POST /api/fixes/translate': (b) => fixes.translate(b.site === 'st' ? 'st' : 'sf', b.id),
  // a description by the local AI for a product already on the site: a proposal in Διορθώσεις (approval as always)
  'POST /api/fixes/ai-desc': (b, _, ctx) => fixes.aiDescribe(b.site === 'st' ? 'st' : 'sf', b.id, ctx.user ? ctx.user.name : ''),
  'GET /api/checks/ignored': (q) => checks.ignoredItems(q.id),
  // Reports: interactive page (HTML) and formatted Excel
  'POST /api/report': async (b) => {
    const rep = reports.build(b.kind, b);
    const fmt = b.format === 'xlsx' ? 'xlsx' : 'html';
    const content = fmt === 'xlsx' ? await reports.xlsx(rep) : reports.html(rep);
    const f = saveExport((rep.file || 'anafora') + '.' + fmt, content);
    let view = '';
    if (fmt === 'html') {
      // shown in a browser tab, with a one-off key for this page only
      const k = crypto.randomBytes(18).toString('hex');
      reportKeys.set(f.name, k);
      view = `/r/${encodeURIComponent(f.name)}?k=${k}`;
      if (b.open) openBrowser(`http://127.0.0.1:${port}${view}`);
    } else if (b.open) openPath(f.file);
    return Object.assign({ rows: rep.rows.length, format: fmt, view }, f);
  },

  // Suppliers
  'GET /api/suppliers': () => {
    const list = suppliers.list();
    const counts = supplierCounts();
    const updates = store.read('supplier-updates', []);
    return { suppliers: list.map((s) => Object.assign(suppliers.view(s), { products: counts[s.id] || { sf: 0, st: 0 }, pricelist: pricelist.info(s.id), lastUpdate: updates.find((u) => u.supplierId === s.id) || null })), clashes: suppliers.brandClashes(list), brands: catalog.brandsList(), free: suppliers.unassigned(catalog.brandsList()) };
  },
  // "fill in from the website": contact details, brands, feeds, B2B, catalog
  'POST /api/suppliers/lookup': (b) => supplierinfo.lookup(b.website),
  'POST /api/suppliers/b2b-test': async (b) => {
    const s = suppliers.get(b.id);
    if (!s) throw new Error('Δεν βρέθηκε ο αντιπρόσωπος.');
    const base = U.normUrl(s.b2bUrl || s.website);
    if (!base) throw new Error('Δώσε τη διεύθυνση του B2B.');
    await require('./lib/b2b').wpLogin(new URL(base).origin, s.b2bUser, require('./lib/secrets').reveal(s.b2bPass));
    return { ok: true };
  },
  'POST /api/suppliers/refresh': (b) => {
    const s = suppliers.get(b.id);
    if (!s) throw new Error('Δεν βρέθηκε ο αντιπρόσωπος.');
    return jobs.start('supplier-' + s.id, 'Ενημέρωση από ' + s.name, async (job) => { const r = await pricelist.refresh(s.id, job); checks.invalidate(); fixes.invalidate(); return r; });
  },
  // automatic search for suppliers, for approval
  'GET /api/supplierfind': () => supplierfind.view(),
  'POST /api/supplierfind/run': (b) => {
    const brands = Array.isArray(b.brands) && b.brands.length ? b.brands.slice(0, 20) : null;
    if (brands) return jobs.start('supplierfind-one', 'Αναζήτηση αντιπροσώπου' + (brands.length === 1 ? '' : ` (${brands.length} μάρκες)`), (job) => supplierfind.run(job, { brands, limit: brands.length }), { resume: { kind: 'route', args: { route: 'POST /api/supplierfind/run', body: { brands } } } });
    return jobs.start('supplierfind', 'Αναζήτηση αντιπροσώπων', (job) => supplierfind.run(job, { limit: Math.min(400, Number(b.limit) || 40), yieldTo: 'supplierfind-one' }), { heavy: true, resume: { kind: 'route', args: { route: 'POST /api/supplierfind/run', body: { limit: Number(b.limit) || 40 } } } });
  },
  'POST /api/supplierfind/approve': (b) => { const r = supplierfind.approve(b.key, b.host); checks.invalidate(); fixes.invalidate(); return r; },
  'POST /api/supplierfind/reject': (b) => supplierfind.reject(b.key, b.host, !!b.never),
  'POST /api/supplierfind/dismiss': (b) => supplierfind.dismiss(b.key, !!b.undo),
  'POST /api/suppliers': (b) => { const r = suppliers.save(b); checks.invalidate(); fixes.invalidate(); return r; },
  'POST /api/suppliers/delete': (b) => { suppliers.remove(b.id); return { ok: true }; },
  'GET /api/orders': () => suppliers.orders(),
  'POST /api/orders': (b) => suppliers.saveOrder(b),
  'POST /api/orders/status': (b) => suppliers.setOrderStatus(b.id, b.status),
  'POST /api/orders/delete': (b) => { suppliers.removeOrder(b.id); return { ok: true }; },
  'GET /api/orders/email': (q) => { const o = suppliers.orders().find((x) => x.id === q.id); if (!o) throw new Error('Δεν βρέθηκε.'); return suppliers.orderEmail(o); },

  // Price lists
  'POST /api/pricelist/preview': (b) => pricelist.preview(b.supplierId, b),
  'GET /api/pricelist/versions': (q) => pricelist.versions(String(q.supplierId || '')),
  'POST /api/pricelist/import': (b) => { const r = pricelist.importList(b.supplierId, b); fixes.invalidate(); return r; },
  'GET /api/pricelist/compare': (q) => pricelist.compare(q.supplierId, q.site) || Promise.reject(new Error('Δεν έχει φορτωθεί τιμοκατάλογος για αυτόν τον αντιπρόσωπο.')),
  'POST /api/pricelist/export': (b) => {
    const cmp = pricelist.compare(b.supplierId, b.site);
    if (!cmp) throw new Error('Δεν υπάρχει τιμοκατάλογος.');
    const want = new Set(b.keys || []);
    const cat = catalog.load(cmp.site);
    const rows = [];
    for (const r of cmp.rows) {
      if (!want.has(r.key) || !r.match || !(r.retail > 0)) continue;
      const p = cat.products.find((x) => x.id === r.match.id);
      if (p && p.type === 'variable') {
        for (const v of cat.products.filter((x) => x.type === 'variation' && x.parent === p.id)) rows.push({ ID: v.id, 'Regular price': r.retail.toFixed(2) });
      } else rows.push({ ID: r.match.id, 'Regular price': r.retail.toFixed(2) });
    }
    if (!rows.length) throw new Error('Δεν επιλέχθηκαν προϊόντα με αντιστοίχιση.');
    const f = saveExport(`times-antiprosopou-${cmp.site}.csv`, wooexport.updateFile(rows, ['Regular price']));
    return Object.assign({ count: rows.length }, f);
  },
  'POST /api/pricelist/costs': (b) => ({ count: pricelist.storeCosts(b.supplierId, b.site === 'st' ? 'st' : 'sf') }),
  'POST /api/pricelist/drafts': (b) => {
    const items = pricelist.rawItems(b.supplierId).filter((i) => (b.keys || []).includes(i.key));
    if (!items.some((i) => /^https?:\/\//i.test(i.url || ''))) { const d = drafts.fromPricelist(b.supplierId, b.keys || []); return { created: d.length }; }
    return jobs.start('drafts-' + b.supplierId, 'Νέα προϊόντα από ' + ((suppliers.get(b.supplierId) || {}).name || 'αντιπρόσωπο'), (job) => drafts.fromPricelistRich(b.supplierId, b.keys || [], job));
  },
  'POST /api/pricelist/refresh': (b) => jobs.start('supplier-' + b.supplierId, 'Ενημέρωση τιμοκαταλόγου', (job) => pricelist.refresh(b.supplierId, job)),
  'POST /api/pricelist/report': (b) => {
    const cmp = pricelist.compare(b.supplierId, b.site);
    if (!cmp) throw new Error('Δεν υπάρχει τιμοκατάλογος.');
    const csv = U.toCSV(cmp.rows, [
      { key: 'code', label: 'Κωδικός' }, { key: 'name', label: 'Όνομα αντιπροσώπου' }, { key: 'supplierPrice', label: 'Τιμή αντιπροσώπου' }, { key: 'prevPrice', label: 'Προηγούμενη τιμή' },
      { key: 'retail', label: 'Προτεινόμενη λιανική' }, { key: 'm', label: 'Δικό μας προϊόν', get: (r) => (r.match ? r.match.name : '') }, { key: 'mp', label: 'Δική μας τιμή', get: (r) => (r.match ? r.match.price : '') },
      { key: 'margin', label: 'Περιθώριο %' }, { key: 'status', label: 'Κατάσταση', get: (r) => ({ new: 'Νέο', diff: 'Διαφορά τιμής', same: 'Ίδια τιμή', loss: 'Κάτω από κόστος' }[r.status]) },
    ], { sep: ';', excel: true });
    return saveExport('timokatalogos-' + (cmp.supplier ? U.slugify(cmp.supplier.name) : 'x') + '.csv', csv);
  },

  // Competitors & market
  'GET /api/competitors': () => market.competitorsView(),
  'POST /api/competitors': (b) => market.saveCompetitor(b),
  // the shops the internet research suggests, many at once: only hosts that ARE suggested (nothing else is added);
  // then their way of reading is found (WooCommerce / Shopify / site map) in the background
  'POST /api/competitors/bulk': (b) => {
    const want = new Set([].concat(b.hosts || []).map(String));
    const pick = require('./lib/codefind').suggestedShops(3).filter((x) => want.has(x.host));
    const r = market.addCompetitors(pick.map((x) => ({ url: x.url, name: x.host.replace(/\.(gr|com|eu)$/, '') })));
    const ids = new Set(r.added.map((c) => c.id));
    const job = ids.size ? jobs.start('detect', 'Έλεγχος νέων ανταγωνιστών', (j) => market.detectAll(j, (c) => ids.has(c.id))) : null;
    return { added: r.added.length, skipped: r.skipped.concat([...want].filter((h) => !pick.some((x) => x.host === h)).map((h) => ({ url: h, why: 'Δεν είναι στα προτεινόμενα' }))), job };
  },
  'POST /api/competitors/delete': (b) => { market.removeCompetitor(b.id); return { ok: true }; },
  'POST /api/competitors/detect': () => jobs.start('detect', 'Έλεγχος ανταγωνιστών', (job) => market.detectAll(job)),
  // research for every product (or only the given ones): refresh competitor catalogs, compare locally
  'POST /api/market/run': async (b, _q, ctx) => {
    const targets = (b.targets || []).filter((t) => t && catalog.SITES.includes(t.site));
    // (1/12) the day's research done already: the button goes on with the catalogs read in part (it used to do nothing)
    const dayDone = () => { const R = require('./lib/research'); const prog = R.progressNote(false); const rest = R.shopsResting(); return (store.read('market-meta', {}) || {}).lastRunDay === market.localDay(new Date()) && !market.readable().some((c) => prog.done[c.id] == null && !rest.has(String(c.id))); };
    if (!targets.length && !b.skipDownload && await useWorkers() && dayDone()) {
      const r = await continueCatalogs({ manual: true, by: ctx && ctx.user ? ctx.user.name : '' });
      return { continued: true, queued: r.queued, shops: r.shops, why: r.why, left: r.left };
    }
    if (!targets.length && !b.skipDownload && await useWorkers()) return jobs.start('market', 'Έρευνα τιμών για όλα τα προϊόντα (στους υπολογιστές)', (job) => heldWhile(() => distributedResearch(job, { by: ctx && ctx.user ? ctx.user.name : '' })), { heavy: true });
    return jobs.start('market', targets.length ? 'Έρευνα τιμών (' + targets.length + ')' : 'Έρευνα τιμών για όλα τα προϊόντα', (job) => heldWhile(() => market.run(targets.length ? targets : null, job, { skipDownload: !!b.skipDownload })), { heavy: !targets.length });
  },
  'GET /api/market': (q) => market.overview(q.site === 'st' ? 'st' : 'sf', q),
  // codes (SKU / EAN) from the internet: one product now, or the next ones without a code
  'POST /api/codes/find': (b, _, ctx) => {
    const cf = require('./lib/codefind');
    if (b.site && b.id) {
      const p = catalog.byId(b.site === 'st' ? 'st' : 'sf').get(Number(b.id));
      if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
      // «Πλήρης έρευνα Internet» (mode full): the whole plan, also for a product that has its code and EAN
      const mode = b.mode === 'full' ? 'full' : '';
      const items = cf.itemsFor([(b.site === 'st' ? 'st' : 'sf') + ':' + p.id], mode);
      const label = (mode ? 'Πλήρης έρευνα Internet: ' : 'Έρευνα στο internet: ') + p.name.slice(0, 60);
      return (async () => {
        // a computer that searches is on: it goes first in its queue (a person is waiting); else it is done here
        const ws = coordReady ? (await coord.workersView()).filter((w) => w.online && (w.caps.types || []).includes('codes.web') && workerActive(w)) : [];
        // (a computer with the quick lane: the research of this one product does not wait behind the long batches)
        const type = ws.some((w) => (w.caps.types || []).includes('codes.one') && coord.handler('codes.one').canTake(w)) ? 'codes.one' : 'codes.web';
        // (30/11) the same products waiting in a group of the continuous research: taken out — searched once, here
        if (ws.length) await coord.takeOutWaiting('codes.web', items.map((x) => x.k)).catch(() => 0);
        if (ws.length) { const j = await coord.enqueue(type, webPayload(items, { origin: 'manual', kind: mode ? 'full' : 'button', by: ctx && ctx.user ? ctx.user.name : '', reason: 'πάτησες «' + (mode ? 'Πλήρης έρευνα Internet' : 'Έρευνα') + '»' }), { priority: 40, label, by: 'person' }); return coord.job(j.id); }
        return jobs.start('codes', label, (job) => webCodes(job, { items, run: { id: U.uid('r'), at: new Date().toISOString(), origin: 'manual', kind: mode ? 'full' : 'button', by: ctx && ctx.user ? ctx.user.name : '', reason: 'πάτησες «' + (mode ? 'Πλήρης έρευνα Internet' : 'Έρευνα') + '»' } }));
      })();
    }
    if (Array.isArray(b.keys) && b.keys.length) {
      // chosen products (e.g. «Χωρίς στοιχεία»): to the computers first in the queue, or here when there is none
      const items = cf.itemsFor(b.keys.slice(0, 400));
      if (!items.length) throw new Error('Κανένα προϊόν.');
      return (async () => {
        // (11/12 «έρευνα για μάρκες / κατηγορίες») only a computer that works now takes them (a stopped one — mode «off»,
        //  as every new one starts — would keep them waiting for ever), as for one product
        const ws = coordReady ? (await coord.workersView()).filter((w) => w.online && (w.caps.types || []).includes('codes.web') && workerActive(w)) : [];
        if (ws.length) {
          for (let i = 0; i < items.length; i += 10) await coord.enqueue('codes.web', webPayload(items.slice(i, i + 10), { origin: 'manual', kind: 'button', by: ctx && ctx.user ? ctx.user.name : '', reason: 'επέλεξες προϊόντα για έρευνα' }), { dedupKey: 'codes.web:pick:' + items[i].k + ':' + Date.now(), priority: 20, auto: true });
          await feedWebResearch();
          return { queued: items.length, computers: ws.length, asked: b.keys.length };
        }
        // (every chosen product, here: it was cut at 60 in silence while the screen said «για 300 προϊόντα»)
        return jobs.start('codes', `Έρευνα στο internet (${items.length})`, (job) => webCodes(job, { items }));
      })();
    }
    return jobs.start('codes', 'Κωδικοί από το internet', (job) => webCodes(job, { max: Math.min(200, Number(b.max) || 25) }));
  },
  // the shop's words for what a product is (owner's rules + a person's own, with who wrote them; taken back by id)
  'GET /api/knowledge': () => require('./lib/knowledge').terms().rules,
  'POST /api/knowledge/rule': (b, _, ctx) => { const r = require('./lib/knowledge').addRule(b, ctx.user ? ctx.user.name : ''); checks.invalidate(); fixes.invalidate(); return r; },
  'POST /api/knowledge/remove': (b, _, ctx) => { const ok = require('./lib/knowledge').removeRule(String(b.id || ''), ctx.user ? ctx.user.name : ''); checks.invalidate(); fixes.invalidate(); return { ok }; },
  // what the program learned from the decisions on titles (approved examples, refused kind words) — taken back by id
  'GET /api/knowledge/learned': () => require('./lib/knowledge').learned(50),
  // (30/11) what you keep changing by hand in titles → a proposed rule · the owner's «one common name» the other way round
  'GET /api/knowledge/patterns': () => require('./lib/knowledge').patterns().slice(0, 40),
  'POST /api/knowledge/adopt': (b, _, ctx) => { const r = require('./lib/knowledge').adopt(String(b.from || ''), String(b.to || ''), ctx.user ? ctx.user.name : ''); checks.invalidate(); fixes.invalidate(); return r; },
  'POST /api/knowledge/flip': (b, _, ctx) => { const r = require('./lib/knowledge').flip(String(b.id || ''), ctx.user ? ctx.user.name : ''); checks.invalidate(); fixes.invalidate(); return r; },
  'POST /api/knowledge/forget': (b, _, ctx) => { const ok = require('./lib/knowledge').forget(String(b.id || ''), ctx.user ? ctx.user.name : ''); checks.invalidate(); return { ok }; },
  'GET /api/codes': () => { const cf = require('./lib/codefind'); return Object.assign(cf.status(), { shops: cf.suggestedShops(3) }); },
  // families: the same model sold as separate products, one per colour — proposals, a yes, then the files of the change
  'GET /api/families': (q) => require('./lib/families').list(q.site === 'st' ? 'st' : 'sf'),
  'GET /api/families/pending': (q) => require('./lib/families').pending(q.n),
  'GET /api/families/of': (q) => require('./lib/families').ofProduct(q.site === 'st' ? 'st' : 'sf', q.id) || { none: true },
  'POST /api/families/decide': (b, _, ctx) => require('./lib/families').decide(b.site === 'st' ? 'st' : 'sf', String(b.key || ''), String(b.answer || ''), ctx && ctx.user ? ctx.user.name : ''),
  'POST /api/families/export': (b) => {
    const r = require('./lib/families').exportFiles(b.site === 'st' ? 'st' : 'sf', String(b.key || ''), { parentSku: b.parentSku, variantSkus: b.variantSkus });
    return { title: r.family.title, mode: r.mode, parentSku: r.parentSku, notes: r.notes, files: r.files.map((f) => Object.assign({ what: f.what }, saveExport(f.name, f.csv))) };
  },
  // a person's question to the AI about one product: better title / features / category, from its real facts only
  'POST /api/ai/suggest': async (b) => {
    const site = b.site === 'st' ? 'st' : 'sf';
    const p = catalog.byId(site).get(Number(b.id));
    if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
    const cf = require('./lib/codefind');
    const key = site === 'st' && catalog.links().stToSf.has(p.id) ? 'sf:' + catalog.links().stToSf.get(p.id) : site + ':' + p.id;
    const hits = cf.hitsFor(key);
    const facts = [`Τίτλος: ${p.name}`, p.brand ? `Μάρκα: ${p.brand}` : '', p.sku ? `Κωδικός: ${p.sku}` : '', ...(p.attrs || []).map((a) => `${a.name}: ${a.terms.join(', ')}`), U.stripTags(p.desc || '').slice(0, 1500), ...hits.slice(0, 4).map((h) => `Σε κατάστημα (${h.host}): ${h.name}`)].filter(Boolean).join('\n');
    return require('./lib/airesearch').suggestFor(p, facts);
  },
  // the live page of a product as Google reads it: what the site already produces, what is missing, how to fix it
  'GET /api/seo/audit': async (q) => { const site = q.site === 'st' ? 'st' : 'sf'; const r = await require('./lib/seoaudit').audit(site, q.id); try { require('./lib/quality').saveSeo(site, Number(q.id), r); } catch (_) { /* kept next time */ } return r; },
  // the quality report of a product: what is here + the last saved research / SEO check (nothing is searched from here)
  'GET /api/quality': async (q) => {
    const site = q.site === 'st' ? 'st' : 'sf';
    const r = require('./lib/quality').report(site, q.id);
    // no real code and no recent research: the research on the internet starts by itself (once: the queue keeps one
    // per product; the normal plan, not the full one — that stays a person's button)
    if (r.autoResearch && coordReady) {
      try {
        const cf = require('./lib/codefind');
        const items = cf.itemsFor([site + ':' + r.id], '');
        // (on the quick lane when a computer has it: opening a product and seeing what it lacks is a person waiting)
        const ws = (await coord.workersView()).filter((w) => w.online && workerActive(w) && (w.caps.types || []).includes('codes.one') && coord.handler('codes.one').canTake(w));
        const type = ws.length ? 'codes.one' : 'codes.web';
        if (items.length && type === 'codes.one') await coord.takeOutWaiting('codes.web', items.map((x) => x.k)).catch(() => 0);
        if (items.length) { await coord.enqueue(type, webPayload(items, { origin: 'automatic', kind: 'gap-fill', reason: 'άνοιξες το προϊόν· λείπει: ' + (r.missing || []).join(', ') }), { dedupKey: type + ':open:' + site + ':' + r.id, priority: 30, auto: true, label: 'Έρευνα στο internet: ' + String(r.name).slice(0, 60) }); r.statuses.research.autoQueued = true; }
      } catch (e) { r.statuses.research.autoError = e.message; }
    }
    r.ai = !!(settings.all().localAI || {}).enabled;
    return r;
  },
  // a person's own change on the product's page (title, short text, description): counts as approved
  'POST /api/fixes/manual': (b, _, ctx) => fixes.setManual(b.site === 'st' ? 'st' : 'sf', Number(b.id), String(b.field || ''), b.value, ctx.user ? ctx.user.name : ''),
  // (30/11) the AI's roles (fast / strong / vision), what is installed, what this computer could add, the use per role
  'GET /api/ai/roles': async (q) => {
    const aimodels = require('./lib/aimodels');
    const out = { roles: aimodels.ROLES, usage: aimodels.usage(store.read('ai-log', null) || {}), enabled: !!(settings.all().localAI || {}).enabled, chosen: (settings.all().localAI || {}).models || {} };
    try { Object.assign(out, await localai.roles(q.fresh === '1')); } catch (e) { out.error = e.message; }
    // the queue of the computer's AI: which model is loaded, how many changes of model (each = seconds of loading)
    out.computers = [...workerLoad.entries()].filter(([, l]) => Date.now() - l.at < 120000 && l.ai).map(([id, l]) => ({ id, model: l.ai.model || '', swaps: l.ai.swaps || 0, given: l.ai.given || 0, busy: !!l.ai.busy, waiting: l.ai.waiting || 0, aiAllowed: !(l.presence && l.presence.aiAllowed === false) }));
    out.visionOn = (settings.all().localAI || {}).vision !== false;
    return out;
  },
  // (23/12) «Σύγκρινε τα μοντέλα»: the installed models on the same questions with a known answer (lib/modelbench.js)
  'GET /api/ai/compare': async () => { let names = []; try { names = ((await localai.roles()).models || []).map((m) => m.name); } catch (_) { /* said by the roles above */ } return require('./lib/modelbench').last(names); },
  'POST /api/ai/compare': () => jobs.start('ai-compare', 'Σύγκριση των μοντέλων AI', (job) => require('./lib/modelbench').run({ cancelled: () => job.cancelled(), progress: (d, t, m) => job.progress(d, t, m) })),
  'POST /api/ai/vision-round': () => jobs.start('ai-vision', 'Το AI κοιτάζει φωτογραφίες', async (job) => {
    job.progress(0, 1, 'Το AI (όραση) κοιτάζει τις φωτογραφίες που περιμένουν…');
    const r = await require('./lib/photocheck').visionRound(12, {});
    if (!r.looked && r.error) throw new Error(r.error);
    job.progress(1, 1, `Κοίταξε ${r.looked}`);
    return r;
  }),
  // the hard cases, for Claude by hand (no API): the list, the text to copy, the answer pasted back
  'GET /api/ai/hard': (q) => require('./lib/aiescalate').list({ state: q.state, n: q.n }),
  'GET /api/ai/hard/pack': (q) => require('./lib/aiescalate').pack(q.n),
  'POST /api/ai/hard/answer': (b, _, ctx) => require('./lib/aiescalate').importAnswer(String(b.text || '').slice(0, 200000), ctx.user ? ctx.user.name : ''),
  'POST /api/ai/hard/close': (b) => require('./lib/aiescalate').close(String(b.id || '')),
  'GET /api/ai/log': () => { const d = store.read('ai-log', null) || {}; return { totals: d.totals || {}, items: (d.items || []).slice(-30).reverse() }; },
  // a site of the internet: approved (its prices count) / rejected / nothing; the list of sites by kind
  'POST /api/codes/shop': (b) => require('./lib/codefind').decideShop(b.host, b.answer),
  'GET /api/codes/sites': (q) => require('./lib/codefind').sites(q),
  'GET /api/search-keys': () => require('./lib/searchkeys').view(),
  'POST /api/search-keys': (b) => require('./lib/searchkeys').save(b),
  // what the internet research did for one product: searches, engines, pages opened, why each was kept or left out
  'GET /api/codes/trace': (q) => {
    const site = q.site === 'st' ? 'st' : 'sf';
    const id = Number(q.id);
    let key = site + ':' + id;
    if (site === 'st') { const sfId = catalog.links().stToSf.get(id); if (sfId != null) key = 'sf:' + sfId; }
    return require('./lib/codefind').traceFor(key, q) || { status: 'never' };
  },
  'GET /api/flow': (q) => require('./lib/flow').view(q),
  'POST /api/market/manual': (b) => market.addManual(b.site, b.id, b),
  'POST /api/market/ignore': (b) => market.toggleIgnore(b.site, b.id, b.url),
  // Ακρίβεια & εκμάθηση: how right the matches are (from a person's checks), a random sample, one product's matches
  'GET /api/learn': () => require('./lib/accuracy').scoreboard(),
  'GET /api/learn/sample': (q) => require('./lib/accuracy').sample(q.n, { site: q.site === 'st' ? 'st' : q.site === 'sf' ? 'sf' : '' }),
  'GET /api/learn/product': (q) => require('./lib/accuracy').dossier(q.site === 'st' ? 'st' : 'sf', q.id),
  // (31/12, B232) the matches whose titles contradict each other, found without the AI (lib/titlecheck.js)
  'GET /api/learn/title-doubts': (q) => require('./lib/titlecheck').doubts(q.n || 10, Math.max(0, Number(q.skip) || 0)),
  'GET /api/learn/ai-doubts': (q) => ({ rows: require('./lib/accuracy').aiDoubts(q.n || 10) }),
  'POST /api/learn/ai': () => jobs.start('learn-ai', 'Έλεγχος αντιστοιχιών από το AI', async (job) => { job.progress(0, 1, 'Το AI ελέγχει 15 τυχαίες αντιστοιχίες…'); const r = await require('./lib/accuracy').aiRound(15); if (!r.judged && r.error) throw new Error('Το AI δεν απάντησε: ' + r.error); job.progress(1, 1, `Έλεγξε ${r.judged}`); return r; }),
  'GET /api/learn/recent': (q) => ({ rows: require('./lib/accuracy').recent(q.n || 100) }),
  'POST /api/learn/undo': (b, _, ctx) => require('./lib/accuracy').undo(b, ctx.user ? ctx.user.name : ''),
  // the photos: a random sample of the proposed ones, a person's category for each (undo), the AI's eyes if it has any
  'GET /api/learn/photos': (q) => require('./lib/photocheck').sample(q.n || 10),
  'POST /api/learn/photo': (b, _, ctx) => require('./lib/photocheck').check(b, ctx.user ? ctx.user.name : ''),
  'POST /api/learn/photo-undo': (b) => require('./lib/photocheck').undo(b),
  'GET /api/learn/vision': async () => {
    if (!(settings.all().localAI || {}).enabled) return { ok: false, models: [], text: 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).' };
    try { const m = await localai.visionModels(); return { ok: m.length > 0, models: m, text: m.length ? `Βλέπει εικόνες: ${m.map((x) => x.name).join(', ')}` : 'Κανένα εγκατεστημένο μοντέλο δεν βλέπει εικόνες (το qwen2.5:7b διαβάζει μόνο κείμενο).' }; } catch (e) { return { ok: false, models: [], text: 'Δεν ελέγχθηκε: ' + e.message }; }
  },
  'POST /api/learn/photo-ai': async (b) => {
    const pc = require('./lib/photocheck');
    const v = await pc.visionCompare(String(b.ours || ''), String(b.url || ''), { name: String(b.name || ''), title: String(b.title || '') });
    return v;
  },
  'POST /api/learn/check': (b, _, ctx) => require('./lib/accuracy').check(b, ctx.user ? ctx.user.name : ''),
  'POST /api/market/decide': (b, _, ctx) => market.decide(b.site === 'st' ? 'st' : 'sf', b.id, String(b.url || ''), b.answer, { by: ctx.user ? ctx.user.name : '' }),
  'POST /api/market/export': (b) => {
    const site = b.site === 'st' ? 'st' : 'sf';
    const ov = market.overview(site);
    const want = new Set((b.ids || []).map(Number));
    const cat = catalog.load(site);
    const rows = [];
    const picked = [];
    // a big drop (>20%) based on a single shop is not exported without a clear yes
    const careful = ov.rows.filter((r) => want.has(r.id) && r.suggested > 0 && r.careful);
    if (careful.length && b.includeCareful == null) return { needConfirm: true, careful: careful.slice(0, 12).map((r) => ({ id: r.id, name: r.name, ourPrice: r.ourPrice, suggested: r.suggested })), carefulCount: careful.length };
    const skip = new Set(b.includeCareful ? [] : careful.map((r) => r.id));
    for (const r of ov.rows) {
      if (!want.has(r.id) || !(r.suggested > 0) || skip.has(r.id)) continue;
      picked.push(r);
      if (r.type === 'variable') { for (const v of cat.products.filter((x) => x.type === 'variation' && x.parent === r.id)) rows.push({ ID: v.id, 'Regular price': r.suggested.toFixed(2), 'Sale price': '' }); } else rows.push({ ID: r.id, 'Regular price': r.suggested.toFixed(2), 'Sale price': '' });
    }
    if (!rows.length) throw new Error('Δεν επιλέχθηκαν προϊόντα με προτεινόμενη τιμή.');
    const main = Object.assign({ count: rows.length, skipped: skip.size }, saveExport('nees-times-' + site + '.csv', wooexport.updateFile(rows, ['Regular price', 'Sale price'])));
    // the same new prices for the products that are also on the ads site (SpecialForces is the reference price)
    if (site === 'sf') {
      const L = catalog.links();
      const st = catalog.load('st');
      const rows2 = [];
      for (const r of picked) {
        const stId = L.sfToSt.get(r.id);
        if (!stId) continue;
        const p = st.products.find((x) => x.id === stId);
        if (!p) continue;
        if (p.type === 'variable') { for (const v of st.products.filter((x) => x.type === 'variation' && x.parent === p.id)) rows2.push({ ID: v.id, 'Regular price': r.suggested.toFixed(2), 'Sale price': '' }); } else rows2.push({ ID: p.id, 'Regular price': r.suggested.toFixed(2), 'Sale price': '' });
      }
      if (rows2.length) main.extra = Object.assign({ count: rows2.length, site: 'st' }, saveExport('nees-times-st-idies-me-sf.csv', wooexport.updateFile(rows2, ['Regular price', 'Sale price'])));
    }
    return main;
  },
  'POST /api/cost': (b) => { market.setCost(b.site, b.id, b.cost, 'manual'); market.recompute(); return { ok: true }; },
  'GET /api/links/search': (q) => ({ skroutz: 'https://www.skroutz.gr/search?keyphrase=' + encodeURIComponent(q.q || ''), bestprice: 'https://www.bestprice.gr/search?q=' + encodeURIComponent(q.q || ''), google: 'https://www.google.com/search?tbm=shop&hl=el&gl=gr&q=' + encodeURIComponent(q.q || ''), competitors: market.competitors().filter((c) => c.enabled !== false).map((c) => ({ name: c.name, kind: c.kind, url: market.searchUrlFor(c, q.q || '') })) }),

  // New products
  'GET /api/drafts': () => drafts.list().map((d) => ({ id: d.id, title: d.title, displayTitle: d.displayTitle, price: d.price, img: (d.images || [])[0] || '', status: d.status, checks: d.checks, exported: d.exported, sites: d.sites, regulated: d.regulated, ads: d.ads, adsWhy: d.adsWhy, createdAt: d.createdAt, source: d.source, variations: (d.variations || []).length, supplierId: d.supplierId })),
  'GET /api/draft': (q) => drafts.get(q.id) || Promise.reject(new Error('Δεν βρέθηκε.')),
  'POST /api/drafts/new': async (b) => {
    if (b.url) { const x = await extract.fromUrl(b.url); return drafts.fromExtract(x, { supplierId: b.supplierId }); }
    return drafts.create(b.input || {});
  },
  'POST /api/draft/update': (b) => drafts.update(b.id, b.patch || {}),
  'POST /api/drafts/delete': (b) => { drafts.remove(b.ids || []); return { ok: true }; },
  'POST /api/drafts/export': (b) => { const site = b.site === 'st' ? 'st' : 'sf'; const r = drafts.exportDrafts(b.ids || [], site); return Object.assign({ count: r.count, skipped: r.skipped, site }, saveExport('nea-proionta-' + site + '.csv', r.csv)); },
  'GET /api/draft/categories': (q) => { const d = drafts.get(q.id); return d ? drafts.suggestCategories(d, q.site === 'st' ? 'st' : 'sf') : []; },
  'GET /api/typesuggest': () => drafts.typeSuggestions(),
  'POST /api/draft/market': (b) => {
    const d = drafts.get(b.id);
    if (!d) throw new Error('Δεν βρέθηκε.');
    return jobs.start('draft-market', 'Έρευνα τιμής νέου προϊόντος', async (job) => {
      const comps = market.readable();
      if (!comps.length) throw new Error('Δεν υπάρχουν ανταγωνιστές που διαβάζονται αυτόματα. Πάτα «Έλεγχος» στη σελίδα Ανταγωνισμός.');
      job.progress(0, 1, 'Αναζήτηση σε ' + comps.length + ' καταστήματα…');
      const r = await market.researchOne({ name: d.title, brand: d.fields.brand, sku: d.code, price: d.price }, comps, settings.all().competitorGap);
      const s = settings.all();
      const st = market.stats(r.competitors.map((c) => Object.assign(c, { country: /\.gr$/.test(U.hostOf(c.url)) ? 'GR' : 'other' })), { ours: d.price, costVat: d.cost > 0 ? U.r2(d.cost * (1 + s.vat / 100)) : 0 });
      const floor = d.cost > 0 ? U.roundPrice(d.cost * (1 + s.floorMargin / 100) * (1 + s.vat / 100), s.rounding) : 0;
      const sug = market.suggest(st, floor);
      const res = { at: U.nowIso(), competitors: r.competitors, stats: st, suggested: sug.price, floor, raised: sug.raised, errors: r.errors.slice(0, 5) };
      const all = store.read('drafts', []);
      const x = all.find((y) => y.id === d.id);
      if (x) { x.market = res; store.write('drafts', all); }
      job.progress(1, 1, 'Έτοιμο');
      return res;
    });
  },
  'POST /api/draft/ai': async (b) => {
    const d = drafts.get(b.id);
    if (!d) throw new Error('Δεν βρέθηκε.');
    // only from the facts of the product; what the AI adds of its own (numbers not in the facts) is taken out and said
    const r = b.kind === 'translate' ? await localai.translateFull(d.descOfficial) : await localai.describeFull(d);
    return Object.assign(drafts.update(d.id, { descAI: r.html, descMode: 'ai' }), { aiNotes: r.notes || [], aiModel: r.model || '' });
  },
  // (1/12: «AI closed / not reachable» is the STATE, said as such — not an error 400 on every opening of the AI page)
  'GET /api/ai/status': async () => { try { return await localai.status(); } catch (e) { return { ok: false, error: e.message, code: e.code || '' }; } },
  // the real test: Ollama found, the models, the chosen model, and a real answer (step by step)
  'POST /api/ai/test': () => localai.test(),
  'POST /api/extract': async (b) => extract.fromUrl(b.url),

  // Transfer between shops
  'POST /api/transfer': (b) => { const r = wooexport.transfer('sf', 'st', b.ids || []); const f = r.products ? saveExport('metafora-sto-st.csv', r.csv) : {}; return Object.assign({ count: r.products, skipped: r.skipped, newCategories: r.newCategories }, f); },
  'GET /api/catmap': (q) => {
    const from = q.from === 'st' ? 'st' : 'sf', to = from === 'sf' ? 'st' : 'sf';
    const map = wooexport.categoryMap(from, to);
    const A = catalog.categoryIndex(from), B = catalog.categoryIndex(to);
    const lv = catalog.categoryAdLevels(from);
    return { rows: A.cats.map((c) => ({ id: c.id, path: A.pathOf(c.id).join(' › '), count: c.count, to: map[c.id].to, toPath: map[c.id].to ? B.pathOf(map[c.id].to).join(' › ') : '', how: map[c.id].how, ads: lv.get(c.id) || 'ok', regulated: lv.get(c.id) === 'banned' })).sort((a, b) => a.path.localeCompare(b.path, 'el')), targets: B.cats.map((c) => ({ id: c.id, path: B.pathOf(c.id).join(' › ') })).sort((a, b) => a.path.localeCompare(b.path, 'el')) };
  },
  'POST /api/catmap': (b) => { wooexport.saveCategoryMap(b.from === 'st' ? 'st' : 'sf', b.from === 'st' ? 'sf' : 'st', b.pairs); return { ok: true }; },

  // Advertising rules (Google / Meta) and how many products each level catches
  'GET /api/adrules': async () => {
    const adrules = require('./lib/adrules');
    const bg = require('./lib/bg'), ver = [catalog.bothVer(), store.ver('settings'), store.ver('links')].join('|');
    // (both catalogs, product by product: counted once per state of the rules and the catalogs, in slices)
    const counts = adCounts.v === ver ? adCounts.counts : {};
    let t = Date.now();
    const L = adCounts.v === ver ? null : catalog.links();
    for (const site of L ? catalog.SITES : []) {
      const other = site === 'sf' ? 'st' : 'sf';
      const oc = new Map(catalog.load(other).products.map((p) => [p.id, p]));
      const map = site === 'sf' ? L.sfToSt : L.stToSf;
      const c = { banned: 0, google: 0, caution: 0, meta18: 0, ok: 0 };
      for (const p of catalog.load(site).products) {
        if (p.type === 'variation') continue;
        const oid = map.get(p.id);
        c[catalog.adStatus(site, p, oid ? oc.get(oid) : null, other).level]++;
        if (Date.now() - t > 25) { await bg.tick(); t = Date.now(); }
      }
      counts[site] = c;
    }
    if (L) adCounts = { v: ver, counts };
    const cur = settings.all().adRules;
    return { rules: Array.isArray(cur) && cur.length ? cur : adrules.DEFAULT_RULES, custom: Array.isArray(cur) && cur.length > 0, levels: adrules.LEVELS, counts };
  },
  // App lock (PIN)
  'GET /api/lock': () => security.status(),
  'POST /api/unlock': (b) => { security.unlock(b.pin); return security.status(); },
  'POST /api/lock': () => { security.lock(); return security.status(); },
  'POST /api/security/pin': (b) => { security.setPin(b.pin, b.current); return security.status(); },
  'POST /api/security/remove': (b) => { security.removePin(b.current); return security.status(); },
  'POST /api/security/minutes': (b) => { security.setLockMinutes(b.minutes); return security.status(); },
  'GET /api/security/audit': () => {
    const list = suppliers.list();
    const withPass = list.filter((x) => x.b2bPass);
    return Object.assign(security.status(), { b2b: { total: withPass.length, sealed: withPass.filter((x) => String(x.b2bPass).startsWith('vault:')).length } });
  },
  // Settings & data
  'GET /api/settings': () => settings.all(),
  'POST /api/settings': (b) => { const before = settings.all(); if ('adRules' in b) { b = Object.assign({}, b); if (Array.isArray(b.adRules)) b.adRules = b.adRules.filter((x) => x && x.match && ['cat', 'type', 'word'].includes(x.kind) && ['banned', 'google', 'caution', 'meta18', 'ok'].includes(x.level)).map((x) => ({ kind: x.kind, match: String(x.match).trim(), level: x.level, why: String(x.why || '').trim() })); else b.adRules = null; } const r = settings.save(b); checks.invalidate(); fixes.invalidate(); if (before.strategy !== r.strategy || before.percent !== r.percent || before.rounding !== r.rounding || before.floorMargin !== r.floorMargin || before.vat !== r.vat || before.marketGreekOnly !== r.marketGreekOnly || before.minShops !== r.minShops || before.suspectPct !== r.suspectPct) market.recompute(); if (JSON.stringify(before.newProduct) !== JSON.stringify(r.newProduct)) drafts.refreshAll(); return r; },
  'POST /api/datadir': (b) => { if (SERVER) throw new Error('Στη λειτουργία διακομιστή ο φάκελος δεδομένων ορίζεται στη ρύθμιση του διακομιστή (SFK_DATA).'); return store.setDataDir(b.path); },
  'GET /api/backups': () => store.listBackups(),
  'POST /api/backups/restore': (b) => { store.restoreBackup(b.day); checks.invalidate(); suppliers.resetIndex(); fixes.invalidate(); return { ok: true }; },
  'POST /api/open': (b) => {
    if (SERVER) { if (b.kind === 'url' && /^https?:\/\//i.test(b.url || '')) return { url: b.url }; throw new Error('Στη λειτουργία διακομιστή τα αρχεία κατεβαίνουν από τον browser.'); }
    if (b.kind === 'url' && /^https?:\/\//i.test(b.url || '')) openBrowser(b.url);
    else if (b.kind === 'data') openPath(store.dir());
    else if (b.kind === 'exports') openPath(path.join(store.dir(), 'exports'));
    else if (b.kind === 'file' && b.path && path.resolve(b.path).startsWith(path.resolve(store.dir()))) openPath(b.path, true);
    else if (b.kind === 'show' && b.path && path.resolve(b.path).startsWith(path.resolve(store.dir()))) openPath(b.path, false);
    else throw new Error('Δεν επιτρέπεται.');
    return { ok: true };
  },
  'GET /api/jobs': async () => jobs.recent().concat(coordReady ? await coord.recent(10) : []).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)).slice(0, 15),
  'POST /api/jobs/cancel': (b) => (String(b.id || '').startsWith('q') && coordReady ? coord.cancel(b.id) : jobs.cancel(b.id, { person: true })),
  // the computers of the shops (administrators)
  // «τι κάνει τώρα»: every computer, every job, the queue and the outside services — ONE moment for every number
  'GET /api/workers/live': async () => {
    if (!coordReady) return { at: Date.now(), starting: true, computers: [], byKind: [], queue: {}, services: {} };
    return fastAnswer('live', 2500, liveNow);
  },
  'GET /api/workers': async () => {
    const ws = (await coord.workersView()).map((w) => { const l = workerLoad.get(w.id); return Object.assign({}, w, { active: workerActive(w), load: l && Date.now() - l.at < 20000 ? l : null }); });
    const lq = await coord.liveOf('codes.web');
    return { workers: ws, stats: await coord.stats(), queue: { waiting: lq.filter((j) => j.status === 'queued').length, running: lq.filter((j) => j.status !== 'queued').length }, workerRev: WORKER_REV, download: workerZip(), research: researchView(ws.filter((w) => w.load).map((w) => w.load), lq), store: storeName() };
  },
  'POST /api/workers/pair': (b, _q, ctx) => coord.newPairing(ctx.user ? ctx.user.name : ''),
  // the file that connects another computer: the program's addresses, no code (31/12: a «Ναι» here lets it in)
  'POST /api/workers/installer': () => ({ name: 'SF-Kentro-Ypologistis.cmd', text: require('./lib/installer').cmdText({ servers: pcAddrs(), zip: workerZip() }) }),
  // the whole system in one look (and one check): the program, its data, the computers, the AI, the research
  'GET /api/system/status': (q) => (q && q.fresh === '1' ? systemStatus().then((v) => { fastMemo.set('status', { at: Date.now(), v, p: null }); return v; }) : fastAnswer('status', 15000, systemStatus, { keep: 'status-last' })),
  // (7/12) where the time goes: queries to the database, whole-file saves, event-loop delay, queue waits, and the waits
  // the computers measured (lib/perfstats.js, docs/BENCHMARK-RESEARCH.md) — ?reset=1 starts the counters from zero
  'GET /api/system/perf': (q) => {
    const ps = require('./lib/perfstats');
    if (q && q.reset === '1') { ps.reset(); require('./lib/reqtime').reset(); }
    const m = process.memoryUsage();
    return { server: ps.view(), mem: { rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576) }, routes: require('./lib/reqtime').view(40), workers: [...workerLoad.entries()].map(([id, l]) => ({ id, at: l.at, cpu: l.cpu, ram: l.ram, procMB: l.procMB, busy: l.busy, slots: l.perf ? l.perf.slots : l.slots, wait: l.wait || null, spare: l.spare || null, perHour: l.perHour, runnerList: l.runnerList || [] })) };
  },
  // the safe self-repairs: which exist, and one run at once by a person (the same limits, checked again after)
  'GET /api/system/repairs': () => require('./lib/repair').list(),
  // the internet research measured for real on a computer of the shop (its result comes back: Σύστημα, Συμβάντα)
  'POST /api/system/measure': async (b) => {
    if (!coordReady) throw new Error('Το πρόγραμμα ξεκινάει· δοκίμασε σε λίγο.');
    const all = await coord.workersView();
    const ws = all.filter((w) => w.online && workerActive(w) && (w.caps.types || []).includes('research.measure') && (w.caps.rev || '') >= '2026-11-23c');
    // who will do it, said plainly: a computer of the current version, else the cloud (and why not the computer)
    const why = ws.length ? `Τη μέτρηση κάνει ο υπολογιστής ${ws[0].name}.`
      : 'Τη μέτρηση κάνει το ίδιο το πρόγραμμα (πιο αργά): ' + (all.length ? all.map((w) => `${w.name}: ${!w.online ? 'κλειστός' : (w.caps.rev || '') < '2026-11-23c' ? 'παλιά έκδοση ' + (w.caps.rev || '—') + ' (τρέχουσα ' + WORKER_REV + ')' : !workerActive(w) ? (w.mode === 'off' ? 'σταματημένος' : 'δουλεύει μόνο με ανοιχτό πρόγραμμα') : 'δεν μπορεί'}`).join(' · ') : 'κανένας υπολογιστής συνδεδεμένος') + '.';
    const j = await coord.enqueue('research.measure', { n: Math.max(5, Math.min(100, Number(b.n) || 30)) }, { dedupKey: 'research.measure', priority: 25, by: 'person', label: 'Μέτρηση της έρευνας internet (' + (Number(b.n) || 30) + ' προϊόντα)' });
    return Object.assign(await coord.job(j.id), { who: why });
  },
  // the program on the shop's PC (SF-Kentro.cmd): end with code 4 → the launcher downloads the new version and starts
  // again by itself (everything written first; the phone link stays the same)
  'POST /api/system/update-now': async () => {
    const la = require('./lib/localapp');
    if (!la.canRestart()) throw new Error('Η ενημέρωση από εδώ γίνεται μόνο όταν το πρόγραμμα ανοίγει από το εικονίδιο «SF Kentro» της επιφάνειας εργασίας.');
    // (9/12) no full save first (it took 20″ and more): the data stays on this PC's disk and goes to the database after
    //  the restart — see closeNow
    events.record({ severity: 'info', service: 'server', code: 'LOCAL_UPDATE', message: `Ενημέρωση του προγράμματος στον υπολογιστή (${la.view().current || '—'} → ${la.view().latest || 'νεότερη'})` });
    closeSoon(4, 'ενημέρωση');
    return { ok: true, closing: true };
  },
  // the program on the PC, started without a window: stopped / its log read from inside the program
  'POST /api/system/stop': async () => {
    const la = require('./lib/localapp');
    if (!la.canRestart()) throw new Error('Τερματισμός από εδώ γίνεται μόνο όταν το πρόγραμμα ανοίγει από το εικονίδιο «SF Kentro».');
    // (9/12 «όταν πατάω τερματισμό να κλείνει κατευθείαν»): the answer at once, the program out in a few seconds (closeNow)
    events.record({ severity: 'info', service: 'server', code: 'LOCAL_STOP', message: 'Τερματισμός του προγράμματος στον υπολογιστή (από την οθόνη).' });
    closeSoon(0, 'τερματισμός');
    return { ok: true, closing: true };
  },
  // «Έλεγχος για ενημέρωση»: asked now, answered plainly (the newest, or which one is newer)
  'POST /api/system/check-update': async () => {
    const la = require('./lib/localapp');
    // (31/12) pressed by a person: a newer version comes in now, without another question
    if (la.canRestart() && la.view().current) {
      const r = await require('./lib/hotupdate').look(Object.assign({ home: la.HOME, repo: la.REPO, branch: la.BRANCH, current: la.current, now: true, postAt: () => 0 }, hotWays())).catch((e) => ({ did: 'error', error: e.message }));
      if (r.did !== 'error') return Object.assign(await la.checkUpdate(), { did: r.did, why: r.why || '', files: r.files || 0 });
    }
    return la.checkUpdate();
  },
  'POST /api/system/auto-update': () => { const on = settings.all().localAutoUpdate === false; settings.save({ localAutoUpdate: on }); return { on }; },
  'GET /api/system/log': (q) => ({ text: q && q.which === 'searxng' ? require('./lib/searxng').logTail(null, 300) : require('./lib/localapp').logTail(400) }),
  'POST /api/system/repair': (b, _q, ctx) => require('./lib/repair').run(String(b.id || ''), repairDeps(), { force: true, by: ctx.user ? 'διαχειριστή' : '' }),
  // the program's log of what went wrong (lib/events.js) and the «πακέτο διάγνωσης για AI» (lib/diagnostics.js)
  'GET /api/diagnostics': (q) => ({ events: events.query({ severity: q.severity, service: q.service, code: q.code, limit: q.limit }), summary: events.summary() }),
  'GET /api/diagnostics/bundle': async () => {
    events.flush();
    const status = await systemStatus();
    return require('./lib/diagnostics').bundle({
      build: buildInfo(), workerRev: WORKER_REV, status, health: require('./lib/health').view(),
      workers: coordReady ? await coord.workersView() : [], queue: coordReady ? await coord.healthOf() : null,
      failed: coordReady ? (await coord.recent(80)).filter((j) => j.status === 'failed') : [], settings: settings.all(),
      speed: require('./lib/reqtime').view(15),
    });
  },
  // «Δεδομένα για ανάλυση»: the numbers and samples of the research, the approvals and the learning, for an AI to look at
  'GET /api/analysis/pack': async () => require('./lib/analysis').pack({ version: VERSION, workerRev: WORKER_REV, workers: coordReady ? await coord.workersView() : [] }),
  'POST /api/system/check': () => systemCheck(),
  // (10/12) a computer switched on gets its work now (not at the next round of 30″)
  'POST /api/workers/mode': async (b) => { const r = { ok: await coord.setMode(String(b.id || ''), String(b.mode || '')) }; feedSoon(); return r; },
  'POST /api/workers/perf': async (b) => ({ ok: await coord.setPerf(String(b.id || ''), String(b.profile || '')) }),
  'POST /api/work/auto': async (b) => {
    const on = !!(b && b.on);
    settings.save({ aiAuto: on });
    let n = 0;
    if (coordReady) for (const w of (await coord.workersView()).filter((x) => !x.revoked)) { if (await coord.setWhen(w.id, Object.assign({}, w.when, { full: on }))) n++; }
    if (on) { try { require('./lib/aishift').nudge(); } catch (_) { /* the shift starts at its next step */ } }
    return { ok: true, on, computers: n, text: on ? `Αυτόματα, συνεχώς: ${n} υπολογιστ${n === 1 ? 'ής δουλεύει' : 'ές δουλεύουν'} στο φουλ όσο είναι ανοιχτ${n === 1 ? 'ός' : 'οί'} και το AI συνεχίζει μέχρι να τελειώσει. «Παύση» τα σταματά όλα.` : 'Αυτόματα μόνο τη νύχτα και όταν το PC είναι αδρανές (όπως πριν).' };
  },
  'POST /api/workers/when': async (b) => ({ ok: await coord.setWhen(String(b.id || ''), { night: b.night, idle: b.idle, full: b.full }) }),
  'POST /api/workers/revoke': async (b) => ({ ok: await coord.revoke(String(b.id || '')) }),
  'GET /api/audit': (q) => audit.list(Math.min(1000, Number(q.n) || 200)),
  'POST /api/shutdown': () => { if (SERVER) throw new Error('Ο διακομιστής δεν κλείνει από εδώ.'); closeSoon(0, 'κλείσιμο'); return { ok: true, closing: true }; },

  // Users and sessions (server mode)
  // (31/12) no password: a browser of THIS computer comes in by itself; any other device asks for one «Ναι» (lib/devices.js)
  'GET /api/session': (q, _, ctx) => {
    if (SERVER && !ctx.user && ctx.local) { const r = users.startSession(users.person('admin'), { ip: ctx.ip, ua: ctx.ua, local: true }); ctx.setCookie(r.sid); Object.assign(ctx, { user: r.user, csrf: r.csrf }); } else if (SERVER && ctx.user) ctx.setCookie(ctx.sid); // (the device's 400 days start again)
    return { mode: MODE, version: VERSION, ui: uiRev(), user: ctx.user || null, csrf: ctx.csrf || '', addrs: ctx.user ? knownAddrs() : undefined };
  },
  // (30/11) what a device kept about its failed connections (cause, time, address) → Συμβάντα, one report
  // (30/11 §2–§6) the understanding of the catalog: the brand registry, the evidence of a product per source, all its colours,
  // the trust of the whole catalog and the person's grouped tasks
  'GET /api/brands/registry': () => require('./lib/brands').view(),
  'GET /api/brands/audit': async () => { const a = await require('./lib/brands').auditSoon(); return { names: a.names, groups: a.groups.slice(0, 300), wrong: a.wrong.slice(0, 500), nWrong: a.wrong.length }; },
  'POST /api/brands/decide': (b, _, ctx) => { const r = require('./lib/brands').decide(b || {}, ctx.user ? ctx.user.name : ''); require('./lib/fixes').invalidate(); if (r && r.site && /^official/.test(r.verdict || '')) { try { require('./lib/codefind').remergeSite(r.site); } catch (_) { /* at the next research */ } } return r; },
  'GET /api/product/evidence': (q) => require('./lib/evidence').forProduct(q.site, q.id),
  'GET /api/product/colours': (q) => require('./lib/families').colourMatrix(q.site, q.id),
  'GET /api/catalog/trust': () => { const d = store.read('catalog-trust', null); return d || { measured: false }; },
  'POST /api/catalog/trust': () => { const v = require('./lib/evidence').catalogView(); store.write('catalog-trust', Object.assign({ measured: true }, v)); return Object.assign({ measured: true }, v); },
  // (30/11) the phone's link: its state, and «Έλεγχος / επανασύνδεση τώρα» (the tunnel again only if it is down)
  // (30/11) «τι κάνει / τι βρίσκει το AI»: now (each computer's AI, the pages being judged, the AI lane) + its findings
  // (1/12) the assistant: «μιλάω στο AI» — it understands, shows what would happen, and waits for «Επιβεβαίωση»
  'GET /api/ai/shift': () => require('./lib/aishift').view(),
  'GET /api/ai/coverage': () => require('./lib/aishift').coverage(),
  // (1/12 «στο σύστημα: πόσα προϊόντα μένουν για την έρευνα και για το AI — όλα πιο μαζεμένα») one small answer for the
  // card «Τι μένει»: the internet research, the AI per area, the competitors' catalogs
  // (1/12 «βάλε και στο AI εκκρεμότητες για έρευνες internet και κουμπί που τις κάνει») the two researches side by side:
  // what is left, the pace, why it does not run now — and the button that starts what is due at once
  // (1/12 «βγάλε τρόπο να τα φέρνω όλα συγκεντρωτικά — όχι ένα κουμπί εδώ ένα εκεί· δεν ξέρω σε τι εργάζεται το PC, τι
  // έρευνες με το AI πρέπει να γίνουν ακόμα· δεν κλείνει τις εκκρεμότητες, μόνο λέει «μένουν», ή δεν δίνει κουμπί») ONE
  // answer for the work centre: what runs now (in plain words), and every kind of pending work IN ORDER — what is left,
  // whether it runs by itself and when, why it waits, and the button that does it now.
  'GET /api/work': async (_q, _r, ctx) => {
    const out = { at: Date.now(), now: [], steps: [] };
    const nz = (v) => Number(v) || 0;
    // (11/12 «Κέντρο AI»: «δεν καταλαβαίνω αν το έχεις φτιάξει») does the program — and every computer — run the newest?
    try {
      const lv = require('./lib/localapp').view();
      const rev = require('./lib/workerrev');
      const ws = coordReady ? (await coord.workersView()).filter((w) => !w.revoked) : [];
      out.version = { local: !!lv.local, current: lv.current || '', latest: lv.latest || '', newer: !!lv.newer, canRestart: !!lv.canRestart, worker: rev,
        computers: ws.map((w) => { const r = String((w.caps && w.caps.rev) || w.rev || ''); return { name: w.name, online: !!w.online, rev: r, current: !r || r === rev }; }) };
    } catch (_) { out.version = null; }
    // (11/12 «να μπαίνουν έξυπνα αυτόματα οι έρευνες όταν είναι ανοιχτό το PC … να τελειώσουν κάποια στιγμή») the switch
    //  «Αυτόματα, συνεχώς»: on = every computer works fully whenever it is open (its «Πότε στο φουλ» → «πάντα») and the AI
    //  goes on batch after batch while there is work · what is left for the AI and when it ends, from measured speed
    try {
      const ws = coordReady ? (await coord.workersView()).filter((w) => !w.revoked) : [];
      const pcs = ws;
      out.auto = { on: pcs.length ? pcs.every((w) => w.when && w.when.full) : !!settings.all().aiAuto, computers: pcs.length, ai: require('./lib/aishift').eta(), aheadDays: Math.round(require('./lib/codefind').aheadMs() / 864e5) };
    } catch (_) { out.auto = null; }
    // now: the queue's jobs (computers) and this program's own jobs
    if (coordReady) for (const j of (await coord.live()).filter((x) => x.type !== 'ai.call').slice(0, 30)) out.now.push({ label: j.label, status: j.queued ? 'στη σειρά' : 'τρέχει', worker: j.worker || '', done: nz(j.done), total: nz(j.total), msg: String(j.msg || '').slice(0, 140) });
    for (const j of jobs.running()) out.now.push({ label: j.label, status: 'τρέχει', worker: 'πρόγραμμα', done: nz(j.done), total: nz(j.total), msg: String(j.msg || '').slice(0, 140) });
    // (11/12 «όλα τα AI σε μία μεγάλη ουρά, εκεί κάτω στη σειρά») every AI work in the same line, in the order it is done
    try {
      const sh = require('./lib/aishift'), c = sh.current();
      for (const r of sh.queueView()) {
        const run = r.state === 'now' && c && c.kind === r.id;
        const w = run && c.all ? c.all : null;
        out.now.push({ label: 'AI · ' + r.label, status: r.state === 'now' ? 'τρέχει' : 'στη σειρά', worker: r.by === 'person' ? 'το ζήτησες' : 'αυτόματα', done: w ? nz(w.done + (c.did || 0)) : 0, total: w ? nz(w.total) : 0,
          msg: `μένουν ${r.left.toLocaleString('el-GR')}${r.perMin ? ` · ~${String(r.perMin).replace('.', ',')}/λεπτό` : ''}${run && c.item ? ' · ' + String(c.item).slice(0, 80) : ''}` });
      }
      out.aiStop = sh.stopLine();
    } catch (_) { /* the AI's line is not shown */ }
    const sum = catalog.summary();
    const ago = (t) => { if (!t) return 'ποτέ'; const h = (Date.now() - new Date(t).getTime()) / 36e5; return h < 1 ? `πριν ${Math.max(1, Math.round(h * 60))}′` : h < 48 ? `πριν ${Math.round(h)} ώρες` : `πριν ${Math.round(h / 24)} μέρες`; };
    const syncH = Number(settings.all().autoSyncHours) || 12;
    const old = ['sf', 'st'].filter((x) => sum[x] && (!sum[x].syncedAt || (Date.now() - new Date(sum[x].syncedAt)) / 36e5 > syncH));
    out.steps.push({ id: 'sync', title: 'Ανάγνωση των δύο sites', left: old.length ? `${old.length === 2 ? 'Και τα δύο' : old[0] === 'sf' ? 'SpecialForces' : 'Στρατιωτικά Είδη'}: παλιά ανάγνωση` : '',
      note: `SpecialForces ${ago(sum.sf && sum.sf.syncedAt)} · Στρατιωτικά Είδη ${ago(sum.st && sum.st.syncedAt)}`, auto: `μόνο του κάθε ${syncH} ώρες`, state: jobs.busy('sync') ? 'running' : old.length ? 'todo' : 'done', button: 'Διάβασε τώρα' });
    let L = {};
    try { L = await routes['GET /api/research/left'](); } catch (_) { L = {}; }
    const m = L.market || {};
    if (!m.error && m.of != null) out.steps.push({ id: 'market', title: 'Έρευνα τιμών (κατάλογοι ανταγωνιστών)',
      left: [m.of - m.done > 0 ? `${m.of - m.done} καταστήματα σήμερα` : '', m.catalogs && m.catalogs.pagesLeft ? `${m.catalogs.pagesLeft.toLocaleString('el-GR')} σελίδες καταλόγων` : ''].filter(Boolean).join(' · '),
      note: `Κατάλογοι ${m.catalogs ? m.catalogs.whole : 0}/${m.catalogs ? m.catalogs.of : 0} ολόκληροι${m.resting && m.resting.length ? ` · ${m.resting.length} σε αναμονή (μπλοκάρουν): ${m.resting.map((x) => x.name).join(', ')}` : ''}`,
      auto: 'μόνο του κάθε μέρα + συνέχεια καταλόγων κάθε 10′', state: m.running || (out.now.some((x) => /^Τιμές:|^Κατάλογος/.test(x.label))) ? 'running' : (m.of - m.done > 0 || (m.catalogs && m.catalogs.pagesLeft)) ? 'todo' : 'done', button: 'Έρευνα τιμών τώρα' });
    const w = L.web || null;
    if (w) out.steps.push({ id: 'web', title: 'Έρευνα internet (κωδικοί, EAN, φωτογραφίες, μάρκα)', left: w.waiting ? `${w.waiting.toLocaleString('el-GR')} προϊόντα` : '',
      note: w.waiting ? `${w.perHour} / ώρα${w.hoursLeft != null ? ` · τέλος σε ~${w.hoursLeft < 1 ? Math.max(1, Math.round(w.hoursLeft * 60)) + '′' : Math.round(w.hoursLeft * 10) / 10 + ' ώρες'}` : ''} · ${w.inFlight} στη σειρά / τρέχουν` : `Τις επόμενες 24 ώρες έρχονται ${w.soon24h} επανέλεγχοι`,
      why: w.why || '', auto: 'μόνο της, συνεχώς όσο ο υπολογιστής είναι ανοιχτός', state: w.why && w.waiting ? 'waiting' : w.inFlight ? 'running' : w.waiting ? 'todo' : 'done', button: 'Ξεκίνα τώρα' });
    try {
      const sh = require('./lib/aishift'); const cov = sh.coverage(); const v = sh.view();
      const on = !!(settings.all().localAI || {}).enabled;
      const T = { photos: 'AI: φωτογραφίες που περιμένουν', review: 'AI: έλεγχος εγκεκριμένων τίτλων', matches: 'AI: δεύτερη γνώμη στις αντιστοιχίες τιμών' };
      for (const a of cov.areas) {
        const k = (v.kinds || []).find((x) => x.id === a.id) || {};
        out.steps.push({ id: 'ai-' + a.id, title: T[a.id] || a.label, left: a.left ? `${a.left.toLocaleString('el-GR')} από ${a.total.toLocaleString('el-GR')}` : '', note: a.total ? `${a.pct}% ελεγμένα${k.at ? ` · τελευταία παρτίδα ${ago(k.at)}: ${k.did || 0}` : ''}` : 'Τίποτα να ελεγχθεί',
          why: !on ? 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).' : k.error ? `${k.error} (τελευταία προσπάθεια ${ago(k.at)} — ξαναδοκιμάζει μόνο του, ή πάτα το κουμπί)` : '', auto: `βάρδια AI (μικρές παρτίδες όταν το PC είναι ελεύθερο ή νύχτα) — ή «Κάνε τα όλα» για όλα μαζί ως το τέλος`, state: !a.left ? 'done' : (!on || k.error) ? 'waiting' : 'todo', button: 'Κάνε τα όλα' });
      }
    } catch (_) { /* no AI */ }
    try {
      const t = require('./lib/titlecheck').doubts(0);
      if (t.at) out.steps.push({ id: 'titles', title: 'Ύποπτες αντιστοιχίες τιμών: απαντάς εσύ', left: t.left ? `${t.left.toLocaleString('el-GR')} αντιστοιχίες` : '', note: `Άλλο χρώμα στους τίτλους: ${t.colour} · άλλη έκδοση: ${t.version}`, auto: 'τις βρίσκει το πρόγραμμα χωρίς AI, μετά από κάθε έρευνα τιμών', state: t.left ? 'todo' : 'done', button: 'Δες τες', link: 'learn?tab=sample&titles=1' });
    } catch (e) { console.error('work (titles):', e.message); }
    // (9/12 «θέλω να είναι συγκεντρωμένα όλα στο εργασίες») the catalog's own work: brands to check, the same category twice,
    // descriptions of categories, subcategories the products wait for — each opens HERE (panel), with its buttons
    try {
      const H = require('./lib/cataloghealth');
      const hv = H.view();
      out.levels = hv.measured ? hv.levels : null;
      out.levelsBefore = hv.measured ? hv.levelsBefore : null;
      out.steps.push({ id: 'health', title: 'Υγεία καταλόγου: μέτρηση (κατανόηση, μάρκες, κατηγορίες)', left: !hv.measured ? 'δεν έχει μετρηθεί' : H.due(24) ? 'παλιά μέτρηση' : '', note: hv.measured ? `Τελευταία μέτρηση ${ago(hv.at)}` : 'Κοιτά όλα τα προϊόντα (χωρίς internet, χωρίς αλλαγές).', auto: 'μόνη της μία φορά τη μέρα', state: jobs.busy('health') ? 'running' : !hv.measured || H.due(24) ? 'todo' : 'done', button: 'Μέτρησε τώρα' });
      let disc = null;
      try { disc = require('./lib/brands').discoverView(); } catch (_) { disc = null; }
      const unk = disc ? ((disc.sections.find((x) => x.id === 'unknown') || {}).items || []).filter((x) => x.status === 'candidate' && (x.acts || []).length) : [];
      const checked = unk.filter((x) => x.check).length, verified = unk.filter((x) => x.check && x.check.verdict === 'verified').length;
      const findings = disc ? disc.sections.reduce((a, x) => a + (['compat', 'titleOnly'].includes(x.id) ? 0 : x.items.filter((i) => i.status === 'candidate' && (i.acts || []).length).length), 0) : 0;
      out.steps.push({ id: 'brands', title: 'Μάρκες: νέες, άγνωστες, άλλες γραφές (για απόφαση)', left: findings ? `${findings.toLocaleString('el-GR')} ευρήματα` : '', note: unk.length ? `Άγνωστες μάρκες: ${unk.length} · ελέγχθηκαν στο internet ${checked} (επαληθευμένες ${verified})` : 'Καμία άγνωστη μάρκα με ≥2 προϊόντα.', auto: 'ο έλεγχος στο internet γίνεται μόνος του (5 μάρκες / ώρα)· το κουμπί τις ελέγχει ΟΛΕΣ τώρα· η απόφαση είναι δική σου', state: [...jobs.running()].some((j) => /^brandcheck/.test(j.type)) ? 'running' : findings ? 'todo' : 'done', button: 'Έλεγξε όλες τις μάρκες τώρα', panel: 'brands' });
      const M = require('./lib/catmerge');
      const ms = M.summary('sf');
      out.steps.push({ id: 'cat-merge', title: 'Κατηγορίες: ίδιες ή παρόμοιες (SpecialForces)', left: ms.todo ? `${ms.todo} ομάδες · ${ms.products} προϊόντα προς μετακίνηση` : '', note: `${ms.sure} σίγουρες${ms.waiting ? ` · ${ms.waiting} εγκρίθηκαν και περιμένουν το αρχείο` : ''} · μόνο από τα δικά σας δεδομένα`, auto: 'βρίσκονται μόνες τους· η μετακίνηση θέλει την έγκρισή σου', state: ms.todo ? 'todo' : 'done', panel: 'merge' });
      const D = require('./lib/catdesc').summary('sf');
      out.steps.push({ id: 'cat-desc', title: 'Περιγραφές κατηγοριών (SpecialForces)', left: [D.todo ? `${D.todo} κατηγορίες χωρίς περιγραφή` : '', D.approved ? `${D.approved} εγκεκριμένες για επικόλληση` : ''].filter(Boolean).join(' · '), note: 'Το κείμενο γράφεται μόνο του με το ύφος σας, από τα δικά σας κείμενα και τα προϊόντα· εγκρίνεις και το επικολλάς στο WooCommerce (το αρχείο προϊόντων δεν περνά περιγραφές κατηγοριών).', auto: 'γράφεται μόνο του όταν το ανοίγεις', state: D.todo || D.approved ? 'todo' : 'done', panel: 'desc' });
      const nc = hv.measured ? (hv.metrics.find((x) => x.id === 'cat-new') || {}).n || 0 : 0;
      out.steps.push({ id: 'cat-new', title: 'Νέες υποκατηγορίες που περιμένουν τα προϊόντα', left: nc ? `${nc} προτάσεις` : '', note: 'Φτιάχνονται μόνο με την εισαγωγή του αρχείου στο WooCommerce.', auto: 'βρίσκονται με τη μέτρηση', state: nc ? 'todo' : 'done', panel: 'newcats' });
    } catch (e) { console.error('work (catalog):', e.message); }
    try {
      const plan = fixes.planOf(fixes.compute().items);
      const byId = Object.fromEntries(plan.map((x) => [x.id, x]));
      const people = (byId.sure ? byId.sure.n : 0) + (byId.look ? byId.look.n : 0) + (byId.one ? byId.one.n : 0) + (byId.rest ? byId.rest.n : 0);
      out.steps.push({ id: 'fixes', title: 'Διορθώσεις: εγκρίνεις εσύ', left: people ? `${people.toLocaleString('el-GR')} προτάσεις` : '', note: plan.filter((x) => x.id !== 'file').map((x) => `${x.label.split(':')[0]} ${x.n.toLocaleString('el-GR')}`).join(' · '), auto: 'χρειάζεται εσένα', state: people ? 'todo' : 'done', button: 'Άνοιξε τις Διορθώσεις', link: 'fixes' });
      if (byId.file) out.steps.push({ id: 'file', title: 'Αρχείο για τα sites (WooCommerce → Εισαγωγή)', left: byId.file.n ? `${byId.file.n.toLocaleString('el-GR')} εγκεκριμένες αλλαγές` : '', note: 'Τα εγκεκριμένα μπαίνουν στα sites μόνο με το αρχείο.', auto: 'χρειάζεται εσένα', state: byId.file.n ? 'todo' : 'done', button: 'Πήγαινε στο αρχείο', link: 'fixes?tab=approved' });
    } catch (_) { /* fixes not ready */ }
    return out;
  },
  // (1/12 «να βλέπω την πρόοδο του AI και των ερευνών συγκεντρωτικά πάντα … πότε δουλεύει το PC και πότε όχι») the bar
  // on every screen: small (~1–2 KB), the heavy counts kept 60″ (lib/pulse.js)
  'GET /api/pulse': async () => {
    // (1/12 review: every open tab asked the database every 8″) one answer for 6″, shared by every screen
    if (pulseCache.v && Date.now() - pulseCache.at < 6000) return pulseCache.v;
    const live = coordReady ? await coord.live() : [];
    // (14/12 diagnostic pack: /api/pulse 20.7″ right after the start — the heavy counts of the whole catalog were made
    //  INSIDE the answer, by every screen that asked at once) the bar answers at once with what it knows; the counts
    //  are made once, after the answer, by one request only (the next answer carries them)
    if (!pulseLeft.v || Date.now() - pulseLeft.at > RESEARCH_MEMO_MS) refreshPulseLeft();
    const ws = coordReady ? (await coord.workersView()).map((w) => { const l = workerLoad.get(w.id); const fresh = l && Date.now() - l.at < 20000; return { name: w.name, online: !!w.online, active: workerActive(w), jobs: live.filter((j) => j.worker === w.name && j.status !== 'queued' && j.type !== 'ai.call').length, aiBusy: !!(fresh && l.ai && l.ai.busy) }; }) : [];
    const sh = require('./lib/aishift');
    pulseCache.v = require('./lib/pulse').build({ paused: pauseView(), live, program: jobs.running(), workers: ws, aiOn: !!(settings.all().localAI || {}).enabled, aiCurrent: sh.current(), aiLine: sh.queued ? sh.queued() : [], aiWaiting: ((sh.view().waiting) || {}).why || '', left: pulseLeft.v });
    pulseCache.at = Date.now();
    return pulseCache.v;
  },
  // (9/12 «να βλέπω με ένα πολύ ωραίο UI τι κάνει όντως τώρα σε όλα και τι ρεαλιστικά απομένει») «Τώρα, ζωντανά»: one
  //  answer for the board of the Κέντρο εργασιών and the pop-up of the bar (lib/nowview.js) — 3″ for every screen
  'GET /api/now': async () => {
    if (nowCache.v && Date.now() - nowCache.at < 3000) return nowCache.v;
    const pulse = await routes['GET /api/pulse']();
    const L = pulseLeft.v || {};
    const snap = coordReady ? await coord.snapshot(1) : { live: [] };
    const wv = coordReady ? await coord.workersView() : [];
    const loads = new Map();
    for (const w of wv) { const l = workerLoad.get(w.id); if (l) loads.set(w.name, l); }
    const sh = require('./lib/aishift');
    nowCache.v = require('./lib/nowview').build({ pulse, web: L.web, market: L.market, jobs: snap.live, loads, aiOn: !!(settings.all().localAI || {}).enabled, aiCurrent: sh.current(), aiAreas: L.ai || [],
      workers: wv.map((w) => ({ name: w.name, online: !!w.online, active: workerActive(w), mode: w.mode })) });
    nowCache.at = Date.now();
    return nowCache.v;
  },
  'POST /api/work/run': async (b, _q, ctx) => {
    const id = String(b.id || '');
    pulseLeft.at = 0; pulseCache.at = 0; // the bar counts again at once
    // (9/12) paused: the research on the computers waits — said, not pretended (what runs here goes on as asked)
    if (pause.on() && (id === 'web' || id === 'market')) return { paused: true, text: 'Σε παύση: οι υπολογιστές δεν ψάχνουν τώρα. Πάτα «Συνέχεια» και ξαναδοκίμασε.' };
    if (id === 'sync') return Object.assign({ started: true }, await routes['POST /api/sync']({ sites: ['sf', 'st'] }, null, ctx));
    if (id === 'market') { const r = await routes['POST /api/market/run']({}, null, ctx); return r && r.continued ? { text: r.queued ? `Συνεχίζουν οι κατάλογοι: ${r.shops.join(', ')}` : r.why || 'Τίποτα να συνεχίσει.' } : { job: r, text: 'Η έρευνα τιμών ξεκίνησε.' }; }
    if (id === 'web') { const r = await routes['POST /api/research/web-now'](); return { text: r.why ? r.why : r.added ? `Μπήκαν ${r.added} ομάδες στη σειρά του υπολογιστή.` : 'Ήδη στη σειρά: ο υπολογιστής δουλεύει όσα μένουν.', error: !!r.why }; }
    // (2/12) the button does the WHOLE work, to the end (Σταμάτα: POST /api/ai/stop)
    if (id === 'health') return { job: await routes['POST /api/catalog-health/measure'](), text: 'Η μέτρηση ξεκίνησε.' };
    if (id === 'brands') return startBrandChecks(require('./lib/brandview').autoNextAll(5000), 'Έλεγχος μαρκών');
    if (/^ai-(photos|review|matches)$/.test(id)) { const r = require('./lib/aishift').startAll(id.slice(3)); pulseCache.at = 0; return { text: r.text, error: !!r.error, running: !!(r.started || r.running || r.queued), queued: !!r.queued }; }
    throw new Error('Άγνωστη εργασία.');
  },
  'GET /api/research/left': async () => {
    const out = { at: Date.now() };
    if (coordReady) {
      const ws = (await coord.workersView()).map((w) => { const l = workerLoad.get(w.id); return Object.assign({}, w, { load: l && Date.now() - l.at < 20000 ? l : null }); });
      const lq = await coord.liveOf('codes.web');
      out.web = researchView(ws.filter((w) => w.load).map((w) => w.load), lq);
      const able = ws.filter((w) => w.online && w.caps && (w.caps.types || []).includes('codes.web') && workerActive(w));
      out.web.why = pause.on() ? pause.TEXT : settings.all().webResearchAuto === false ? 'Η αυτόματη έρευνα internet είναι κλειστή (Ρυθμίσεις).' : !able.length ? (ws.some((w) => w.online) ? 'Ο υπολογιστής είναι ανοιχτός αλλά σταματημένος ή σε μπαταρία (κάρτα υπολογιστή → «Πάντα»).' : 'Κανένας υπολογιστής ανοιχτός: η έρευνα internet γίνεται στον υπολογιστή.') : '';
      // (9/12) what is left, realistically, and when it ends (lib/eta.js) — said plainly when the computers do not search now
      out.web.fc = webForecast(out.web, { running: !out.web.why, paused: pause.on(), why: out.web.why.replace(/[.:].*$/, '') });
    }
    try {
      const meta = store.read('market-meta', {}) || {};
      const prog = require('./lib/research').progressNote(false);
      const comps = market.readable();
      const resting = require('./lib/research').shopsResting();
      const done = comps.filter((c) => prog.done[c.id] != null).length;
      const cov = market.catalogCoverage(comps);
      out.market = { today: meta.lastRunDay === market.localDay(new Date()), lastRun: meta.lastRun || null, done, of: comps.length, resting: comps.filter((c) => resting.has(String(c.id))).map((c) => ({ name: c.name, until: resting.get(String(c.id)).until, error: resting.get(String(c.id)).error })),
        running: jobs.busy('market'), catalogs: { whole: cov.whole, of: cov.of, pagesLeft: cov.partial.reduce((x, y) => x + (y.left || 0), 0) }, errors: (meta.errors || []).slice(0, 10) };
    } catch (e) { out.market = { error: e.message }; }
    return out;
  },
  'POST /api/research/web-now': async () => {
    if (!coordReady) throw new Error('Η ουρά δεν είναι έτοιμη ακόμα.');
    const before = (await coord.liveOf('codes.web')).length;
    await feedWebResearch();
    const after = (await coord.liveOf('codes.web')).length;
    const left = await routes['GET /api/research/left']();
    return { added: Math.max(0, after - before), groups: after, why: left.web ? left.web.why : '', waiting: left.web ? left.web.waiting : 0 };
  },
  'GET /api/system/left': async () => {
    const out = { at: Date.now() };
    try { const c = require('./lib/aishift').coverage(); out.ai = { left: c.areas.reduce((a, x) => a + x.left, 0), hours: Math.round(c.areas.reduce((a, x) => a + x.hours, 0) * 10) / 10, areas: c.areas.map((x) => ({ id: x.id, label: x.label, left: x.left, total: x.total, pct: x.pct })), waiting: (require('./lib/aishift').view().waiting || {}).why || '', on: !!(settings.all().localAI || {}).enabled }; } catch (e) { out.ai = { error: e.message }; }
    try { const cov = market.catalogCoverage(market.readable()); out.catalogs = { whole: cov.whole, of: cov.of, pagesLeft: cov.partial.reduce((a, x) => a + (x.left || 0), 0), partial: cov.partial.slice(0, 40) }; } catch (e) { out.catalogs = { error: e.message }; }
    return out;
  },
  'GET /api/research/learned-sites': () => require('./lib/codefind').hostAdvice().view.slice(0, 300),
  // (1/12) in the background: the screen follows it in the bar (never a page that waits minutes)
  // ---- (2/12) Κατανόηση Καταστημάτων + Product Intelligence: read only, nothing is written to the shops ----
  'GET /api/sites/profile': (q) => { const site = q.site === 'st' ? 'st' : 'sf'; return require('./lib/siteprofile').view(site); },
  'POST /api/sites/analyze': (b) => { const site = b.site === 'st' ? 'st' : 'sf'; return jobs.start('siteprofile-' + site, 'Ανάλυση ιστοσελίδας ' + (settings.all().sites[site] || {}).name, (job) => require('./lib/siteprofile').analyze(site, job)); },
  'GET /api/sites/tree': (q) => require('./lib/siteprofile').tree(q.site === 'st' ? 'st' : 'sf'),
  'GET /api/sites/category': (q) => require('./lib/siteprofile').category(q.site === 'st' ? 'st' : 'sf', q.id) || { none: true },
  'GET /api/sites/brands': (q) => require('./lib/siteprofile').brands(q.site === 'st' ? 'st' : 'sf', q.q),
  // (8/12 Product Intelligence) the product understood: what it is, brand, model, features, categories (A–Ε), what is
  // missing, contradictions, what to do — each with «Γιατί;»; the ready proposals of the Διορθώσεις joined by field
  'GET /api/product/understanding': (q) => {
    const site = q.site === 'st' ? 'st' : 'sf';
    const p = catalog.byId(site).get(Number(q.id));
    if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
    const I = require('./lib/identity');
    return I.linkFixes(I.understand(p, site), site, p);
  },
  'POST /api/product/understanding/ai': async (b) => {
    const site = b.site === 'st' ? 'st' : 'sf';
    const p = catalog.byId(site).get(Number(b.id));
    if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
    return require('./lib/identity').aiLook(p, site);
  },
  // (8/12) what was found, with the change already made by a person left out (it waits in Διορθώσεις for the file)
  'GET /api/brands/discover': () => require('./lib/brands').discoverView(),
  // (9/12) «Έλεγξε τη μάρκα»: the internet for one name (its own site + ≥2 independent shops); nothing is registered by itself
  'POST /api/brands/check': (b) => {
    const BC = require('./lib/brandcheck');
    const name = String((b && b.name) || '').slice(0, 60);
    if (!name.trim()) throw new Error('Ποιο όνομα;');
    return jobs.start('brandcheck-' + require('./lib/brands').sq(name), 'Έλεγχος μάρκας: ' + name, async (job) => { const r = await BC.check(name, { kind: b && b.kind, signal: job.signal, cancelled: () => job.cancelled() }); require('./lib/brands').reset(); return r; });
  },
  // (10/12 «Μάρκες» / «Κατηγορίες» σε δικές τους οθόνες) every brand with its cross-check · every category with what was found
  'GET /api/brands/overview': () => require('./lib/brandview').overview(),
  'GET /api/categories/overview': (q) => require('./lib/catview').overview(q.site === 'st' ? 'st' : 'sf'),
  // «Διασταύρωσε τώρα»: the next names without outside proof, checked on the internet one after the other (calm pace)
  'POST /api/brands/check-next': (b) => startBrandChecks(require('./lib/brandview').autoNextAll(b && b.all ? 5000 : Math.min(20, Math.max(1, Number(b && b.n) || 10))), 'Διασταύρωση μαρκών'),
  'GET /api/brands/checks': () => Object.values(require('./lib/brandcheck').read()).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200),
  // (8/12 «να πράττει») the same brand / category for many products: a preview first (dry), then only what the person kept
  'POST /api/fixes/manual-many': (b, _, ctx) => fixes.setManualMany(b.items || [], String(b.field || ''), b.value, ctx.user ? ctx.user.name : '', { dry: !!b.dry, via: b.via }),
  'GET /api/categories/new': (q) => { const site = q.site === 'st' ? 'st' : 'sf'; const r = require('./lib/catstructure').newCategoriesView(site); return { site, n: r.length, items: r.slice(0, 300) }; },
  // (9/12) «ενοποίηση κατηγοριών»: the same category twice / names that look alike — own data only (lib/catmerge.js)
  'GET /api/categories/merge': (q) => { const site = q.site === 'st' ? 'st' : 'sf'; const r = require('./lib/catmerge').groups(site); return { site, n: r.filter((g) => g.status !== 'no').length, items: r.slice(0, 200) }; },
  'POST /api/categories/merge/decide': (b, _, ctx) => require('./lib/catmerge').decide(b && b.key, b && b.verdict, ctx.user ? ctx.user.name : ''),
  // (9/12) the descriptions of the categories: the shop's style, a text from its own words for the ones without (lib/catdesc.js)
  'GET /api/catdesc': async (q) => { const site = q.site === 'st' ? 'st' : 'sf'; const r = await require('./lib/catdesc').listSoon(site); return { site, style: r.style, n: r.items.length, items: r.items.slice(0, 250) }; },
  'POST /api/catdesc/decide': (b, _, ctx) => require('./lib/catdesc').decide(b || {}, ctx.user ? ctx.user.name : ''),
  // (14/12) what a brand says of itself on its own site, in Greek, for the descriptions of the categories (lib/brandabout.js)
  'POST /api/brands/about': (b) => startBrandAbout([String((b && b.name) || '')].filter(Boolean), 'Η μάρκα από το επίσημο site της', { force: true }),
  'GET /api/brands/about': (q) => { const BA = require('./lib/brandabout'); return { name: q.name || '', about: q.name ? BA.of(q.name) : null, site: q.name ? BA.ownSite(q.name) : null }; },
  'GET /api/identity/product': (q) => {
    const site = q.site === 'st' ? 'st' : 'sf';
    const p = catalog.byId(site).get(Number(q.id));
    if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
    return require('./lib/identity').identityOf(p, site);
  },
  // «Γιατί το αναγνώρισα»: our product ⇄ one offer of the price research (by its address)
  'GET /api/identity/match': (q) => {
    const k = String(q.k || ''), [site, id] = k.split(':');
    const p = catalog.byId(site === 'st' ? 'st' : 'sf').get(Number(id));
    if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
    const e = market.results()[k];
    const c = e && (e.competitors || []).find((x) => x.url === q.url);
    if (!c) throw new Error('Δεν βρέθηκε η προσφορά.');
    return Object.assign(require('./lib/identity').explainOffer(p, c), { offer: { shop: c.shop, url: c.url, name: c.name || c.title || '', price: c.price } });
  },
  // (2/12) ΕΞΩΤΕΡΙΚΟ AI: τα ενεργά προβλήματα → πακέτο για Claude / ChatGPT → απάντηση ελεγμένη από τους κανόνες → Διορθώσεις
  'GET /api/extai': () => require('./lib/extai').view(),
  // (2/12) πόσα προϊόντα κατάλαβε πλήρως / μισά / τίποτα στο internet / απέτυχαν / όχι ακόμα (μικρή απάντηση, 60″ μνήμη)
  'GET /api/research/understanding': () => require('./lib/codefind').understanding(),
  'POST /api/extai/pack': async (b, _q, ctx) => {
    const kind = String(b.kind || '');
    let diagnostics = '';
    if (kind === 'system') { try { const d = await routes['GET /api/diagnostics/bundle']({}, {}, ctx); diagnostics = (d && d.markdown) || ''; } catch (_) { diagnostics = ''; } }
    return require('./lib/extai').issue(kind, { n: b.n, all: !!b.all, site: b.site === 'st' || b.site === 'sf' ? b.site : '', by: ctx.user ? ctx.user.name : '', diagnostics });
  },
  'POST /api/extai/answer': (b, _q, ctx) => require('./lib/extai').importAnswer(String(b.text || ''), { by: ctx.user ? ctx.user.name : '', model: String(b.model || '') }),
  'POST /api/extai/leads': () => jobs.start('extai-leads', 'Σελίδες από εξωτερικό AI: έλεγχος από το πρόγραμμα', (job) => require('./lib/extai').runLeads(job)),
  // (2/12) «Τι κρατά το AI»: οι φυλαγμένες απαντήσεις ανά ρόλο / μοντέλο, τι γλιτώθηκε, αν είναι στη βάση
  'GET /api/ai/memory': () => require('./lib/aipool').memory(),
  'POST /api/ai/stop': () => { pulseCache.at = 0; return require('./lib/aishift').stopAll(); },
  // (9/12) «Παύση» / «Συνέχεια»: everything the program does by itself, on every computer (lib/pause.js)
  'GET /api/pause': () => pauseView(),
  'POST /api/pause': (b, _q, ctx) => {
    const v = pause.set(b.on !== false, ctx && ctx.user ? ctx.user.name : '');
    pulseCache.at = 0; pulseLeft.at = 0;
    return Object.assign(pauseView(), { text: v.on ? 'Παύση: οι υπολογιστές σταματούν τη δουλειά τους σε λίγα δευτερόλεπτα· ό,τι έτρεχε συνεχίζει από εκεί με «Συνέχεια».' : 'Συνέχεια: η δουλειά ξαναρχίζει από εκεί που έμεινε.' });
  },
  'POST /api/ai/shift/now': async () => { const sh = require('./lib/aishift'); const c = sh.current(); if (c) return { running: true, text: `Το AI δουλεύει ήδη: ${c.label}` }; sh.tick().catch(() => {}); return { started: true, text: 'Ξεκίνησε μία παρτίδα της βάρδιας.' }; },
  // (10/12) the chat opened: its model loaded meanwhile (the first answer without the seconds of loading)
  'GET /api/assistant': (q) => { localai.warm('chat').catch(() => null); return require('./lib/assistant').history(q.n); },
  'POST /api/assistant/say': (b, _, ctx) => require('./lib/assistant').say(String(b.text || ''), ctx.user ? ctx.user.name : ''),
  'POST /api/assistant/confirm': (b, _, ctx) => require('./lib/assistant').confirm(String(b.id || ''), ctx.user ? ctx.user.name : ''),
  'POST /api/assistant/cancel': (b) => require('./lib/assistant').cancel(String(b.id || '')),
  'GET /api/ai/activity': async () => {
    const jobs = coordReady ? (await coord.snapshot(80)).live || [] : [];
    const workers = coordReady ? await coord.workersView() : [];
    return require('./lib/aiactivity').view({ jobs, loads: workerLoad, workers });
  },
  'GET /api/tunnel': () => require('./lib/tunnel').view(),
  'POST /api/tunnel/check': () => require('./lib/tunnel').check({ fix: true }),
  'POST /api/conn-report': (b, _, ctx) => {
    const list = (Array.isArray(b.list) ? b.list : []).slice(-40).map((x) => ({ at: String(x.at || '').slice(0, 24), kind: String(x.kind || '').slice(0, 20), status: Number(x.status) || 0, ms: Number(x.ms) || 0, why: String(x.why || '').slice(0, 80), origin: String(x.origin || '').slice(0, 80), to: String(x.to || '').slice(0, 80) }));
    const bad = list.filter((x) => !['connected', 'manual', 'moved'].includes(x.kind));
    if (!bad.length) return { ok: true, n: 0 };
    const kinds = {}; for (const x of bad) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
    const conn = list.filter((x) => x.kind === 'connected').pop();
    events.record({ severity: 'warn', service: 'connection', code: 'CONN_RETRY', message: `${ctx.user ? ctx.user.name : 'συσκευή'}: ${bad.length} αποτυχημένες προσπάθειες σύνδεσης (${Object.entries(kinds).map(([k, n]) => k + ' ×' + n).join(', ')})` + (conn ? ` · συνδέθηκε σε ${Math.round(conn.ms / 1000)}″` : ''), detail: JSON.stringify(list.slice(-12)).slice(0, 1500) });
    return { ok: true, n: bad.length };
  },
  'POST /api/device/ask': (b, _, ctx) => devices.ask({ ip: ctx.ip, ua: ctx.ua }),
  'POST /api/device/look': (b, _, ctx) => {
    const r = devices.look(b.id, b.secret);
    if (r.state !== 'yes') return { state: r.state };
    const n = users.startSession(users.person(r.role), { ip: ctx.ip, ua: ctx.ua });
    ctx.setCookie(n.sid);
    return { state: 'yes', user: n.user, csrf: n.csrf };
  },
  'GET /api/devices': (q, _, ctx) => ({ waiting: devices.waiting(), devices: users.active(ctx.sessionKey), people: users.list() }),
  'POST /api/devices/decide': (b) => devices.decide(b.id, b.yes === true, b.role),
  'POST /api/devices/remove': async (b) => { users.endById(b.id); return { ok: true, saved: await sessionsSaved() }; },
  'POST /api/devices/remove-others': async (b, _, ctx) => { users.endOthers(ctx.sessionKey); return { ok: true, saved: await sessionsSaved() }; },
  'POST /api/devices/name': (b) => users.rename(String(b.id || ''), b.name),

  // Phones and other PCs: the addresses to type (or scan) and a QR code for each
  'GET /api/connect': () => ({ mode: MODE, port, urls: connectUrls() }),
  'GET /api/qr': (q) => qrMatrix(q.text),
  // the whole data folder in one file (download / upload): a copy to keep somewhere else
  'POST /api/backup/make': async () => { const tmp = store.exportPath('.pack-' + crypto.randomBytes(6).toString('hex')); const r = await store.pack({ file: tmp }); const name = `sf-kentro-antigrafo-${crypto.randomBytes(6).toString('hex')}.json.gz`; const f = saveExport(name, { fromFile: tmp }); if (SERVER) setTimeout(() => { try { fs.unlinkSync(store.exportPath(f.name)); } catch (_) { /* gone */ } }, 15 * 60 * 1000).unref(); return Object.assign({ files: r.files, size: r.size }, f); },
  'POST /api/cloud/save': () => cloudsave.save('χειροκίνητα'),
  'POST /api/backup/upload': async (b) => { const r = await store.restoreFile(Buffer.from(String(b.base64 || ''), 'base64')); checks.invalidate(); suppliers.resetIndex(); fixes.invalidate(); return r; },
};
// server mode: open without a session / only for administrators
const PUBLIC_ROUTES = new Set(['GET /api/session', 'POST /api/device/ask', 'POST /api/device/look']);
const ADMIN_ROUTES = new Set(['GET /api/system/perf', 'POST /api/tunnel/check', 'POST /api/system/check-update', 'POST /api/system/auto-update', 'POST /api/system/stop', 'GET /api/system/log', 'POST /api/system/update-now', 'GET /api/workers/live', 'GET /api/search-keys', 'POST /api/search-keys', 'POST /api/workers/mode', 'POST /api/workers/perf', 'POST /api/workers/when', 'POST /api/work/auto', 'POST /api/workers/installer', 'POST /api/system/check', 'GET /api/diagnostics', 'GET /api/diagnostics/bundle', 'GET /api/analysis/pack', 'GET /api/system/repairs', 'POST /api/system/repair', 'POST /api/system/measure', 'GET /api/workers', 'POST /api/workers/pair', 'POST /api/workers/revoke', 'GET /api/audit', 'POST /api/cloud/save', 'POST /api/backup/make', 'POST /api/backup/upload', 'POST /api/unlock', 'POST /api/settings', 'POST /api/backups/restore', 'POST /api/security/pin', 'POST /api/security/remove', 'POST /api/security/minutes', 'GET /api/devices', 'POST /api/devices/decide', 'POST /api/devices/remove', 'POST /api/devices/remove-others', 'POST /api/devices/name', 'POST /api/competitors/delete']);

const OPEN_WHEN_LOCKED = new Set(['GET /api/lock', 'POST /api/unlock', 'POST /api/shutdown', 'GET /api/session', 'GET /api/tab', 'POST /api/tab/bye']);
function safeEq(a, b) { a = Buffer.from(String(a || '')); b = Buffer.from(String(b || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); }

// ---------- server mode helpers ----------
function cookieOf(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return U.safeDecode(part.slice(i + 1).trim());
  }
  return '';
}
function isHttps(req) { return !!(req.socket && req.socket.encrypted) || (TRUST_PROXY && /^https$/i.test(String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim())); }
// (10/12, B117) Behind the Cloudflare Tunnel every request reaches us from the local cloudflared (127.0.0.1): one
// stranger's wrong passwords locked the owner's phone out too. cloudflared sends the real visitor in CF-Connecting-IP
// (Cloudflare overwrites any value the visitor sends), so it is believed ONLY from this computer itself. With
// SFK_TRUST_PROXY the LAST X-Forwarded-For entry is used (the one our proxy added; the first can be made up).
const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;
function clientIp(req) {
  const sock = (req.socket && req.socket.remoteAddress) || '';
  if (TRUST_PROXY) { const f = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean).pop(); if (f) return f; }
  const cf = String(req.headers['cf-connecting-ip'] || '').trim();
  if (cf && LOOPBACK.test(sock) && /^[0-9a-fA-F:.]{2,45}$/.test(cf)) return cf;
  return sock;
}
function sessionCookie(req, sid) {
  const secure = isHttps(req) || process.env.SFK_SECURE_COOKIE === '1';
  return `sfk_sid=${sid ? encodeURIComponent(sid) : ''}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}; Max-Age=${sid ? 400 * 86400 : 0}`;
}
function sessionOf(req, touch) { return SERVER ? users.session(cookieOf(req, 'sfk_sid'), touch) : null; }

// ---------- live updates: every open screen hears about changes (Server-Sent Events) ----------
const streams = new Set(); // { res, client }
let pendingKeys = new Map(); // store key -> Set of tabs that caused it ('' = the program itself)
let flushTimer = null;
// (10/12 «περιττές επαναφορτώσεις») also the research's own bookkeeping, written every few seconds while it runs and shown
//  by no screen (each screen that shows it asks by itself): every open screen used to ask again every ~3″ because of it
const QUIET_KEYS = /^(sessions|security|accents|types|market-meta|competitors-meta|catalog-meta|derived-checks|derived-fixes|derived-words|derived-meta|engine-stats|research-hosts|price-history|ai-shift)$|^comp-|^web-trace-/;
store.onWrite((name) => {
  if (QUIET_KEYS.test(name) || !streams.size) return;
  const by = (reqCtx.getStore() || {}).client || '';
  if (!pendingKeys.has(name)) pendingKeys.set(name, new Set());
  pendingKeys.get(name).add(by);
  if (!flushTimer) flushTimer = setTimeout(flushEvents, 400);
});
jobs.onChange(() => { for (const st of [...streams]) if (alive(st)) sse(st.res, { jobs: true }); });
let coordTell = null;
// (at most every 10″: each «still working» of a computer used to make every open screen fetch the whole state again)
coord.onChange(() => { if (coordTell) return; coordTell = setTimeout(() => { coordTell = null; for (const st of [...streams]) if (alive(st)) sse(st.res, { jobs: true }); }, require('./lib/bandwidth').economy() ? 30000 : 10000); });
jobs.setRunner((fn) => reqCtx.exit(fn));
function flushEvents() {
  flushTimer = null;
  const pend = pendingKeys; pendingKeys = new Map();
  for (const st of [...streams]) {
    if (!alive(st)) continue;
    // a tab is not told about changes only it made (it already shows them)
    const keys = [...pend.entries()].filter(([, by]) => [...by].some((b) => b !== st.client)).map(([k]) => k);
    if (keys.length) sse(st.res, { keys });
  }
}
function sse(res, data) { try { const t = `data: ${JSON.stringify(data)}\n\n`; res.write(t); require('./lib/bandwidth').add('http.live', Buffer.byteLength(t)); } catch (_) { /* closed */ } }
// a stream whose session ended (logout, idle) is closed: nothing more is told to it
function alive(st) { if (!SERVER || users.session(st.sid, false)) return true; streams.delete(st); try { st.res.end(); } catch (_) { /* closed */ } return false; }
function serveEvents(req, res, url) {
  if (SERVER) { if (!sessionOf(req, false)) return send(res, 401, { error: 'Αυτή η συσκευή χρειάζεται άδεια.', login: true }); }
  else if (!safeEq(url.searchParams.get('t'), TOKEN)) return send(res, 403, { error: 'Απαγορεύεται.' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
  res.write('retry: 4000\n\n');
  const st = { res, client: String(url.searchParams.get('c') || '').slice(0, 40), sid: SERVER ? cookieOf(req, 'sfk_sid') : '', local: LOOPBACK.test(clientIp(req)) };
  streams.add(st);
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) { /* closed */ } }, 25000);
  req.on('close', () => { clearInterval(ping); streams.delete(st); });
}

// ---------- phones: where to connect ----------
/** Addresses other devices can use: the public name(s) when set, else this PC on the shop network / Tailscale. */
function connectUrls() {
  const out = [];
  for (const host of ALLOWED_HOSTS) out.push({ kind: 'internet', url: `https://${host}/` });
  if (PLATFORM_HOST && !ALLOWED_HOSTS.includes(PLATFORM_HOST)) out.push({ kind: 'internet', url: `https://${PLATFORM_HOST}/` });
  if (out.length) return out;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const ts = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address); // 100.64.0.0/10: Tailscale
      const lan = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      if (ts || lan) out.push({ kind: ts ? 'tailscale' : 'lan', url: `http://${a.address}:${port}/`, name });
    }
  }
  return out.sort((x, y) => (x.kind === 'lan' ? 0 : 1) - (y.kind === 'lan' ? 0 : 1));
}
/** A QR code as rows of 0/1 (the screen draws it), only for http(s) addresses. */
function qrMatrix(text) {
  const t = String(text || '');
  if (!/^https?:\/\/[^\s]{3,200}$/.test(t)) throw new Error('Λάθος διεύθυνση.');
  const qrcode = require('./lib/need')('qrcode-generator');
  const qr = (qrcode.default || qrcode)(0, 'M');
  qr.addData(t); qr.make();
  const n = qr.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r++) { let line = ''; for (let c = 0; c < n; c++) line += qr.isDark(r, c) ? '1' : '0'; rows.push(line); }
  return { size: n, rows };
}

// ---------- the same data folder used by another PC at the same time (e.g. OneDrive) ----------
// Two copies writing the same files lose each other's changes. Each copy leaves a small "I am here" note
// in the folder every minute; the screen warns when another PC's note is fresh.
const os = require('os');
const INSTANCE = { host: os.hostname(), pid: process.pid, startedAt: new Date().toISOString() };
function instanceFile() { return path.join(store.dir(), '.instance-' + INSTANCE.host.replace(/[^a-z0-9_-]+/gi, '_') + '.json'); }
function heartbeat() { try { fs.writeFileSync(instanceFile(), JSON.stringify(Object.assign({ at: new Date().toISOString() }, INSTANCE))); } catch (_) { /* optional */ } }
function otherInstances() {
  try {
    return fs.readdirSync(store.dir()).filter((f) => /^\.instance-.+\.json$/.test(f)).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(store.dir(), f), 'utf8')); } catch (_) { return null; } })
      .filter((x) => x && x.host !== INSTANCE.host && Date.now() - new Date(x.at).getTime() < 5 * 60000).map((x) => ({ host: x.host, at: x.at }));
  } catch (_) { return []; }
}

/** A report page in a browser tab: only with its own key, never while the program is locked. */
function serveReport(req, res, url) {
  const name = path.basename(U.safeDecode(url.pathname.slice(3)));
  if (SERVER && !sessionOf(req, false)) return send(res, 401, '<!doctype html><meta charset="utf-8"><p style="font:16px system-ui;padding:40px">Άνοιξε πρώτα το πρόγραμμα και μετά ξανά την αναφορά.</p>', 'text/html; charset=utf-8');
  const k = reportKeys.get(name);
  if (!k || !safeEq(url.searchParams.get('k'), k)) return send(res, 403, '<!doctype html><meta charset="utf-8"><p style="font:16px system-ui;padding:40px">Ο σύνδεσμος της αναφοράς έληξε. Άνοιξέ την ξανά από το πρόγραμμα.</p>', 'text/html; charset=utf-8');
  if (!SERVER && security.isLocked()) return send(res, 423, '<!doctype html><meta charset="utf-8"><p style="font:16px system-ui;padding:40px">Το πρόγραμμα είναι κλειδωμένο. Βάλε το PIN στο πρόγραμμα και άνοιξε ξανά την αναφορά.</p>', 'text/html; charset=utf-8');
  const p = store.exportPath(name);
  if (!fs.existsSync(p)) return send(res, 404, 'Δεν βρέθηκε.', 'text/plain; charset=utf-8');
  const nonce = crypto.randomBytes(16).toString('base64');
  const html = fs.readFileSync(p, 'utf8').split('nonce="__NONCE__"').join(`nonce="${nonce}"`);
  return send(res, 200, html, 'text/html; charset=utf-8', {
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src * data: blob:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    'Referrer-Policy': 'no-referrer',
  });
}

// ---------- the computers of the shops: their own door ----------
// No session and no cookie: each computer has its own token (made with a pairing code, kept only as a fingerprint
// here, removable at any time). A computer can only ask for work, report progress and hand in results of ITS jobs.
let coordReady = false;
const pairTries = new Map(); // ip -> { n, at }
const AUDITED = {
  'POST /api/fixes/decide': 'απόφαση για διορθώσεις', 'POST /api/work/run': 'Κέντρο εργασιών: εκτέλεση τώρα', 'POST /api/research/web-now': 'έρευνα internet τώρα (όσα μένουν)', 'POST /api/assistant/confirm': 'επιβεβαίωση οδηγίας στον βοηθό AI', 'POST /api/knowledge/adopt': 'κανόνας από τις αλλαγές του', 'POST /api/knowledge/flip': 'κοινό όνομα είδους (φορά)', 'POST /api/fixes/keep-prior': 'κράτησε την παλιά απόφαση (αντίφαση)', 'POST /api/fixes/ack': 'κράτησε τη δική του τιμή (νέο εύρημα)', 'POST /api/fixes/reason': 'λόγος απόρριψης', 'POST /api/catalog-health/measure': 'μέτρηση υγείας καταλόγου', 'POST /api/fixes/take-new': 'δέχτηκε το νέο εύρημα', 'POST /api/fixes/recheck': 'έλεγχος ξανά εγκεκριμένων', 'POST /api/product/restore': 'επαναφορά τιμής από το ιστορικό', 'POST /api/fixes/manual': 'αλλαγή με το χέρι στο προϊόν', 'POST /api/fixes/manual-many': 'ίδια αλλαγή σε πολλά προϊόντα (μάρκα / κατηγορία)', 'POST /api/brands/decide': 'απόφαση μητρώου μαρκών', 'POST /api/categories/merge/decide': 'κατηγορίες: «διαφορετικές» / αναίρεση', 'POST /api/catdesc/decide': 'περιγραφή κατηγορίας (έγκριση / έγινε / αναίρεση)', 'POST /api/brands/check': 'έλεγχος μάρκας στο internet', 'POST /api/brands/check-next': 'διασταύρωση μαρκών στο internet', 'POST /api/brands/about': 'η μάρκα από το επίσημο site της (κείμενο για τις κατηγορίες)', 'POST /api/fixes/ai-desc': 'περιγραφή με AI για προϊόν', 'POST /api/learn/check': 'έλεγχος αντιστοιχίας (ίδιο / όχι)', 'POST /api/learn/ai': 'έλεγχος αντιστοιχιών από το AI', 'POST /api/learn/undo': 'αναίρεση ελέγχου αντιστοιχίας', 'POST /api/learn/photo': 'έλεγχος φωτογραφίας', 'POST /api/learn/photo-undo': 'αναίρεση ελέγχου φωτογραφίας', 'POST /api/fixes/approve-sure': 'έγκριση όλων των σίγουρων', 'POST /api/fixes/export': 'αρχείο διορθώσεων',
  'POST /api/codes/find': 'αναζήτηση κωδικών στο internet', 'POST /api/codes/shop': 'έγκριση / απόρριψη καταστήματος του internet', 'POST /api/families/decide': 'οικογένεια προϊόντων (έγκριση)', 'POST /api/families/export': 'αρχεία οικογένειας προϊόντων', 'POST /api/search-keys': 'κλειδιά αναζήτησης', 'POST /api/market/export': 'αρχείο νέων τιμών', 'POST /api/market/decide': 'ίδιο / όχι ίδιο προϊόν', 'POST /api/drafts/export': 'αρχείο νέων προϊόντων',
  'POST /api/knowledge/rule': 'κανόνας λέξεων του καταστήματος', 'POST /api/knowledge/remove': 'αναίρεση κανόνα λέξεων', 'POST /api/knowledge/forget': 'αναίρεση όσων έμαθε το πρόγραμμα',
  'POST /api/settings': 'ρυθμίσεις', 'POST /api/devices/decide': 'άδεια σε νέα συσκευή', 'POST /api/devices/remove': 'αφαίρεση συσκευής', 'POST /api/devices/remove-others': 'αφαίρεση όλων των άλλων συσκευών', 'POST /api/devices/name': 'όνομα',
  'POST /api/workers/pair': 'κωδικός σύζευξης υπολογιστή', 'POST /api/workers/revoke': 'αφαίρεση υπολογιστή', 'POST /api/suppliers': 'αντιπρόσωπος', 'POST /api/suppliers/delete': 'διαγραφή αντιπροσώπου',
  'POST /api/backups/restore': 'επαναφορά αντιγράφου', 'POST /api/backup/upload': 'επαναφορά από αρχείο',
};
// ---------- a session taken away stays away after a restart ----------
// Every sign-out / removed device / new password is saved outside this machine at once (not with the hourly save of
// the sessions), and again every 15 seconds until it is confirmed.
let sessionsSave = null, sessionsRetry = null;
function saveSessionsNow() {
  if (!SERVER || !cloudsave.status().enabled) return Promise.resolve(true);
  sessionsSave = (async () => {
    try { const r = await cloudsave.save('ανάκληση σύνδεσης'); const ok = !(r && r.error) && !cloudsave.status().error; if (!ok) throw new Error((r && r.error) || cloudsave.status().error); clearTimeout(sessionsRetry); sessionsRetry = null; return true; } catch (e) {
      console.error('sessions save:', e.message);
      clearTimeout(sessionsRetry); sessionsRetry = setTimeout(() => { saveSessionsNow(); }, 15000); if (sessionsRetry.unref) sessionsRetry.unref();
      return false;
    }
  })();
  return sessionsSave;
}
users.whenEnded(() => { saveSessionsNow(); });
devices.whenChanged(() => { for (const st of [...streams]) if (alive(st)) sse(st.res, { devices: true }); });
async function sessionsSaved() { return sessionsSave ? sessionsSave : true; }

// how hard each computer works right now (kept in memory only: it changes every 3 seconds)
const workerLoad = new Map();
const lnum = (v, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n))) : 0; };
function cleanLoad(l) {
  l = l && typeof l === 'object' ? l : {};
  const ph = l.perHour && typeof l.perHour === 'object' ? l.perHour : {};
  const eng = l.engines && typeof l.engines === 'object' ? l.engines : {};
  return {
    at: Date.now(), cpu: lnum(l.cpu, 100), ram: lnum(l.ram, 100), ramTotalMB: lnum(l.ramTotalMB, 1e7), procMB: lnum(l.procMB, 1e6),
    runners: lnum(l.runners, 64), slots: lnum(l.slots, 64), busy: lnum(l.busy, 64), battery: !!l.battery,
    // (14/12 «η μνήμη πάει 95%») the free memory and what Ollama keeps loaded (where: graphics card / computer's memory)
    freeMB: lnum(l.freeMB, 1e7), ollamaMem: (Array.isArray(l.ollamaMem) ? l.ollamaMem : []).slice(0, 8).filter((x) => x && typeof x === 'object').map((x) => ({ name: String(x.name || '').slice(0, 60), mb: lnum(x.mb, 1e6), vramMB: lnum(x.vramMB, 1e6), ramMB: lnum(x.ramMB, 1e6) })),
    jobs: (Array.isArray(l.jobs) ? l.jobs : []).slice(0, 16).map((x) => String(x || '').slice(0, 80)),
    // the jobs its runners hold now, with the try (a worker from 2026-11-24 on): the queue tells a slow «still working» from a lost job
    ...(Array.isArray(l.held) ? { held: l.held.slice(0, 33).filter((x) => x && typeof x === 'object').map((x) => ({ id: String(x.id || '').slice(0, 40), attempt: Number(x.attempt) || 0, runner: x.runner == null ? null : lnum(x.runner, 64), lane: String(x.lane || '').slice(0, 20), since: lnum(x.since, 1e14) })) } : {}),
    // (a worker from 2026-11-25: every runner, and the AI of the computer busy or not)
    ...(Array.isArray(l.runnerList) ? { runnerList: l.runnerList.slice(0, 40).filter((x) => x && typeof x === 'object').map((x) => ({ i: lnum(x.i, 64), lane: String(x.lane || '').slice(0, 20), job: String(x.job || '').slice(0, 40), paused: !!x.paused, rssMB: lnum(x.rssMB, 1e5) })) } : {}),
    ...(l.ai && typeof l.ai === 'object' ? { ai: { busy: !!l.ai.busy, waiting: lnum(l.ai.waiting, 1000), away: lnum(l.ai.away, 1e7), model: String(l.ai.model || '').slice(0, 80), swaps: lnum(l.ai.swaps, 1e9), given: lnum(l.ai.given, 1e9) } } : {}),
    // is someone working on that computer (lib/userpresence.js): the AI of the research waits for a free PC or the night
    ...(l.presence && typeof l.presence === 'object' ? { presence: { known: !!l.presence.known, idleSec: l.presence.idleSec == null ? null : lnum(l.presence.idleSec, 1e8), night: !!l.presence.night, active: !!l.presence.active, aiAllowed: l.presence.aiAllowed !== false, when: l.presence.when && typeof l.presence.when === 'object' ? require('./lib/userpresence').normWhen(l.presence.when) : null } } : {}),
    perHour: { products: lnum(ph.products, 1e6), pages: lnum(ph.pages, 1e6), searches: lnum(ph.searches, 1e6), jobs: lnum(ph.jobs, 1e6), spanMin: lnum(ph.spanMin, 60), byEngine: Object.fromEntries(Object.entries(ph.byEngine && typeof ph.byEngine === 'object' ? ph.byEngine : {}).slice(0, 12).map(([k, v]) => [String(k).slice(0, 20), lnum(v, 1e6)])) },
    // (30/11) the hardware measured on the computer (GPU / VRAM / °C, disks, Ollama) and its research profile — they were
    // sent but left out here, so they never reached the screen
    ...(l.hw && typeof l.hw === 'object' ? { hw: { gpu: l.hw.gpu && typeof l.hw.gpu === 'object' ? { name: String(l.hw.gpu.name || '').slice(0, 60), util: lnum(l.hw.gpu.util, 100), vramUsedMB: lnum(l.hw.gpu.vramUsedMB, 1e6), vramTotalMB: lnum(l.hw.gpu.vramTotalMB, 1e6), tempC: lnum(l.hw.gpu.tempC, 150) } : null,
      disks: (Array.isArray(l.hw.disks) ? l.hw.disks : []).slice(0, 6).map((d) => ({ disk: String((d && d.disk) || '').slice(0, 8), freeGB: lnum(d && d.freeGB, 1e6), totalGB: lnum(d && d.totalGB, 1e6) })), ollamaMs: l.hw.ollamaMs == null ? null : lnum(l.hw.ollamaMs, 1e6) } } : {}),
    research: ['local-full', 'cloud-light', 'manual'].includes(l.research) ? l.research : '', cpus: lnum(l.cpus, 256),
    // (7/12) how long its runners waited for their turn (engines / shops / AI) — numbers only (lib/perfstats.js)
    ...(l.wait && typeof l.wait === 'object' ? { wait: Object.fromEntries(Object.entries(l.wait).slice(0, 20).filter(([k, v]) => /^[a-z0-9_:.-]{1,20}$/.test(k) && v && typeof v === 'object').map(([k, v]) => [k, { n: lnum(v.n, 1e9), avgMs: lnum(v.avgMs, 1e8), p95: lnum(v.p95, 1e8), maxMs: lnum(v.maxMs, 1e8), totalS: lnum(v.totalS, 1e9) }])) } : {}),
    // (10/12) extra engines of a search: given from free turns / not given because another search was waiting
    ...(l.spare && typeof l.spare === 'object' ? { spare: { given: lnum(l.spare.given, 1e9), skipped: lnum(l.spare.skipped, 1e9) } } : {}),
    // every engine the computer asked (SearXNG, Brave, Google… — 29/11 «να φαίνονται όλες οι μηχανές»), as it is now
    engines: Object.fromEntries(['ddg', 'bing', 'yahoo'].concat(Object.keys(eng).filter((k) => /^[a-z0-9_-]{2,20}$/.test(k) && !['ddg', 'bing', 'yahoo'].includes(k)).slice(0, 10)).map((k) => [k, eng[k] === 'paused' ? 'paused' : 'ok'])), dormant: !!l.dormant,
    ...(l.perf && typeof l.perf === 'object' ? { perf: { profile: ['gentle', 'normal', 'boost'].includes(l.perf.profile) ? l.perf.profile : 'normal', used: ['gentle', 'normal', 'boost'].includes(l.perf.used) ? l.perf.used : 'normal', label: String(l.perf.label || '').slice(0, 20), slots: lnum(l.perf.slots, 64), ...(l.perf.useful != null ? { useful: lnum(l.perf.useful, 64) } : {}), ...(l.perf.waitShare != null ? { waitShare: lnum(l.perf.waitShare, 100) } : {}), max: lnum(l.perf.max, 64), pages: lnum(l.perf.pages, 10), domainGap: lnum(l.perf.domainGap, 60000), down: !!l.perf.down, reason: String(l.perf.reason || '').slice(0, 160) } } : {}),
  };
}
function storeName() { return (() => { const c = cloudsave.status(); return !c.enabled ? 'στον φάκελο του διακομιστή' : c.where === 'βάση δεδομένων' ? 'στη βάση δεδομένων (και αντίγραφο στο GitHub κάθε μέρα)' : 'στο ιδιωτικό αποθετήριο GitHub'; })(); }
let researchMemo = { at: 0, v: null };
/** The research on the internet as a whole: how many products are left, how fast the computers go, how long it takes. */
/**
 * (10/12) The forecast of the internet research from a view of researchView (+ o: running / paused / why): the work now,
 * WHEN each other product enters it (14 days, kept in the memo — never sent to a screen: thousands of times), its parts.
 */
const RESEARCH_MEMO_MS = Number(process.env.SFK_RESEARCH_MEMO_MS) || 120000;
function webForecast(w, o) {
  const bl = ((researchMemo.v || {}).backlog) || {};
  const entries = bl.entries || null;
  return require('./lib/eta').forecast(Object.assign({ left: w.waiting, arrivals: entries || bl.arrivals || [], horizonH: entries ? 14 * 24 : 24, perHour: w.perHour,
    parts: { due: w.dueNow || 0, early: (w.ahead || 0) + (w.early || 0) } }, o || {}));
}
function researchView(loads, live) {
  // (11/12, owner's PC: /api/pulse ~1″, up to 17″ — every one of these is a pass over the whole catalog, ~17.000 products,
  //  in the server's one thread, and while it runs the computers' hand-ins and claims wait) 2′ instead of 30″
  if (Date.now() - researchMemo.at > RESEARCH_MEMO_MS || !researchMemo.v) { try { const cf0 = require('./lib/codefind'); researchMemo = { at: Date.now(), v: Object.assign(cf0.status(), { backlog: cf0.backlog(), eff: cf0.efficiency(24) }) }; } catch (_) { researchMemo = { at: Date.now(), v: { looked: 0, withCode: 0, waiting: 0 } }; } }
  const st = researchMemo.v;
  const perHour = loads.reduce((a, l) => a + (l.perHour.products || 0), 0);
  // (30/11) the honest picture: due now (every one, not «up to 2.000»), already in the queue / running, coming in the
  // next 24 hours and when — the time left is (due + in the queue) at the measured pace; what comes later is said apart
  const bl = st.backlog || { dueNow: st.waiting || 0, soon24h: 0, nextAt: null, never: 0 };
  let inFlight = 0, inJobs = 0;
  for (const j of live || []) { const n = ((j.payload && j.payload.items) || []).length; inJobs++; inFlight += Math.max(0, n - (j.status === 'queued' ? 0 : Number((j.progress || {}).done) || 0)); }
  const dueNow = Math.max(0, bl.dueNow - (live ? inFlight : 0));
  // (10/12 «δεν δείχνει όλα τα υπόλοιπα — όσο περνάει η ώρα δείχνει κι άλλα») ALL the work the computers go through while
  //  they work (codefind.workPool: due + re-checks of the next 48 h + what a free computer takes early — the products in
  //  the queue are among them until their result comes); the old count was the first part only
  const left = bl.pool != null ? Math.max(bl.pool, inFlight) : dueNow + inFlight;
  const byEngine = {}; for (const l of loads) for (const [k, v] of Object.entries(l.perHour.byEngine || {})) byEngine[k] = (byEngine[k] || 0) + v;
  const spanMin = loads.reduce((a, l) => Math.max(a, l.perHour.spanMin || 0), 0);
  const gpu = loads.map((l) => l.hw && l.hw.gpu).filter(Boolean)[0] || null;
  // (9/12 «λέει 2985/2999 — θέλω ρεαλιστικό νούμερο, πόσο μένει περίπου») the pace = the computers' own measure AND what
  //  really finished in the last hour; the end = when everything due is caught up, with what comes in the meantime
  //  (lib/eta.js) — the caller says whether the computers work now (`fc` is made there, it knows why not)
  const eta = require('./lib/eta');
  const pace = eta.pace({ live: perHour, done1h: bl.done1h, done3h: bl.done3h });
  const view = { waiting: left, dueNow: bl.dueNow || 0, ahead: bl.ahead || 0, early: bl.early || 0, perHour: pace };
  const fc = webForecast(view);
  return { looked: st.looked || 0, found: st.withCode || 0, waiting: left, dueNow, inFlight, inJobs, soon24h: bl.soon24h || 0, nextAt: bl.nextAt || null, never: bl.never || 0, perHour: pace, livePerHour: perHour,
    ahead: bl.ahead || 0, early: bl.early || 0, later: bl.later || 0, needing: bl.needing || 0, complete: bl.complete || 0, total: bl.total || 0, byDay: bl.byDay || [], pullOn: bl.pullOn !== false,
    done1h: bl.done1h || 0, hist: bl.hist || [], fc,
    rateSettling: spanMin > 0 && spanMin < 10, spanMin, hoursLeft: fc.hours, endsAt: fc.endsAt,
    searchesPerHour: loads.reduce((a, l) => a + (l.perHour.searches || 0), 0), byEngine, gpu, eff: st.eff || null };
}
let updatePack = null;
const staleSince = new Map(); // worker id → since when it reports an older revision
const staleTold = new Map();
const updateSent = new Map(); // worker id → { at, from } when it fetched the new version
async function handleWorker(req, res, url, q, key0) {
  if (!SERVER) return send(res, 404, { error: 'Δεν υπάρχει εδώ.' });
  // (the program is starting: «wait», not «not here» — a computer then keeps its result and tries again)
  if (!coordReady) return send(res, 503, { error: 'Το πρόγραμμα στο cloud ξεκινάει.', starting: true }, 'application/json', { 'Retry-After': '20' });
  try {
    if (key0 === 'POST /api/worker/pair') {
      const ip = clientIp(req), t = pairTries.get(ip) || { n: 0, at: Date.now() };
      if (Date.now() - t.at > 3600e3) { t.n = 0; t.at = Date.now(); }
      if (t.n >= 10) return send(res, 429, { error: 'Πολλές προσπάθειες. Δοκίμασε σε μία ώρα.' });
      t.n++; pairTries.set(ip, t);
      const b = await readBody(req, 64 * 1024);
      const r = await coord.pair(b.code, b.name, b.caps);
      audit.record('υπολογιστής ' + r.name, 'σύζευξη υπολογιστή', r.id, null).catch(() => {});
      return send(res, 200, r);
    }
    // (31/12) a computer that asks to work for the program: no code — a person here presses «Ναι» next to its number
    if (key0 === 'POST /api/worker/ask') { const b = await readBody(req, 8 * 1024); return send(res, 200, devices.ask({ ip: clientIp(req), kind: 'pc', name: b.name })); }
    if (key0 === 'POST /api/worker/look') {
      const b = await readBody(req, 64 * 1024);
      const a = devices.look(b.id, b.secret, 'pc');
      if (a.state !== 'yes') return send(res, 200, { state: a.state });
      const pr = await coord.newPairing('ένα «Ναι»');
      const r = await coord.pair(pr.code, b.name, b.caps);
      await coord.setMode(r.id, 'always');
      audit.record('υπολογιστής ' + r.name, 'σύνδεση υπολογιστή', r.id, null).catch(() => {});
      feedSoon();
      return send(res, 200, Object.assign({ state: 'yes', addrs: pcAddrs() }, r));
    }
    if (key0 === 'POST /api/worker/who') { const b = await readBody(req, 4 * 1024); return send(res, 200, { app: 'sf-kentro', proof: await coord.prove(b.id, b.nonce) }); }
    const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const w = await coord.workerByToken(tok);
    if (!w) return send(res, 401, { error: 'Άγνωστος υπολογιστής.' });
    if (key0 === 'GET /api/worker/pack') {
      const pk = await jobtypes.packFor();
      if (q.have && q.have === pk.v) return send(res, 200, Buffer.alloc(0), 'application/gzip', { ETag: pk.v });
      return send(res, 200, pk.gz, 'application/gzip', { ETag: pk.v });
    }
    // the worker's own files, for its update by itself (only for a paired computer; built once per start of the program)
    // (a worker of an older revision gets a pack it can take: without the files it does not know yet)
    if (key0 === 'GET /api/worker/update') {
      const su = require('./lib/selfupdate');
      const old = String((w.caps && w.caps.rev) || '') < su.ROOT_FROM;
      updatePack = updatePack || {};
      const k = old ? 'old' : 'new';
      if (!updatePack[k]) updatePack[k] = su.build(__dirname, { forRev: (w.caps && w.caps.rev) || '' });
      // (said in the log: a computer that fetched the new version and still says the old one later did not apply it)
      updateSent.set(w.id, { at: Date.now(), from: String((w.caps && w.caps.rev) || '') });
      events.record({ severity: 'info', service: 'worker', code: 'WORKER_UPDATE_SENT', message: `${w.name}: κατεβάζει την έκδοση ${updatePack[k].rev} (έχει ${(w.caps && w.caps.rev) || '—'})` });
      return send(res, 200, updatePack[k].buf, 'application/gzip', { 'X-Worker-Rev': updatePack[k].rev });
    }
    // the optional search APIs of the research (keys opened only here, for a paired computer; never in a job)
    if (key0 === 'GET /api/worker/search-keys') return send(res, 200, { apis: require('./lib/searchkeys').config() });
    if (key0 === 'GET /api/worker/comp') {
      const j = await coord.rawJob(String(q.job || ''));
      if (!j || j.workerId !== w.id) return send(res, 403, { error: 'Δεν είναι δική σου εργασία.' });
      const c = jobtypes.compFor(j, String(q.id || ''), String(q.have || ''));
      if (!c) return send(res, 200, Buffer.alloc(0), 'application/gzip');
      return send(res, 200, c.same ? Buffer.alloc(0) : c.gz, 'application/gzip', { ETag: c.v, 'X-Same': c.same ? '1' : '0' });
    }
    const b = req.method === 'POST' ? await readBody(req, key0 === 'POST /api/worker/complete' ? 30 * 1024 * 1024 : key0 === 'POST /api/worker/heartbeat' ? 2 * 1024 * 1024 : 256 * 1024) : {};
    // (rev: the worker's revision here — an older worker fetches /api/worker/update and starts again by itself)
    if (key0 === 'POST /api/worker/hello') {
      // a computer that stays on an older worker (its update failed by itself): said in the log after 20 minutes
      const rv = String((b.caps && b.caps.rev) || '');
      const sent = updateSent.get(w.id);
      if (sent && rv && rv <= sent.from && Date.now() - sent.at > 3 * 60000 && !sent.told) { sent.told = true; events.record({ severity: 'warn', service: 'worker', code: 'WORKER_UPDATE_NOT_APPLIED', message: `${w.name}: κατέβασε την ενημέρωση αλλά τρέχει ακόμα την ${rv} — δεν μπόρεσε να γράψει τα αρχεία ή δεν ξεκίνησε ξανά. Λύση: «Εγκατάσταση PC» (Ρυθμίσεις → Σύστημα) → διπλό κλικ στο PC.` }); }
      if (sent && rv && rv > sent.from) { events.record({ severity: 'info', service: 'worker', code: 'WORKER_UPDATED', message: `${w.name}: ενημερώθηκε ${sent.from} → ${rv}` }); updateSent.delete(w.id); }
      if (rv && rv < WORKER_REV) { const t = staleSince.get(w.id) || Date.now(); staleSince.set(w.id, t); if (Date.now() - t > 20 * 60000 && !(staleTold.get(w.id) > Date.now() - 3600e3)) staleTold.set(w.id, Date.now()) && events.record({ severity: 'warn', service: 'worker', code: 'WORKER_NOT_UPDATING', message: `${w.name}: μένει στην έκδοση ${rv} (τρέχουσα ${WORKER_REV}) — ${sent ? 'κατέβασε την ενημέρωση ' + new Date(sent.at).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens' }) + ' αλλά δεν την εφάρμοσε' : 'δεν ζήτησε καν την ενημέρωση από τότε που ξεκίνησε το cloud (' + new Date(STARTED_AT).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens' }) + '): ο worker του δοκιμάζει ξανά μόνο κάθε 6 ώρες μετά από αποτυχία'}· λύση: «Εγκατάσταση PC» (Ρυθμίσεις → Σύστημα) → διπλό κλικ στο PC (κατεβάζει πάντα τη νέα έκδοση)` }); } else staleSince.delete(w.id);
      await coord.hello(w.id, b.caps);
      // «active» to the computer: it takes new work only when it should (claim), but a job it already holds is never cut
      // in the middle — its worker (also an older one, which stops all its runners at once when told «not active») goes on
      // until the job ends, then rests (seen 24/11: jobs cut when a screen stayed idle, retried, then failed)
      // (only «with the program open»: a computer a person switched off gives its jobs back at once — coord.setMode)
      // (9/12) «Παύση» / «Τερματισμός»: stop now — the jobs it holds go back to the queue (they go on from there later)
      const stopNow = pause.on() || !!closing;
      const holds = !stopNow && w.mode === 'app' && !workerActive(w) ? await coord.heldBy(w.id) : 0;
      return send(res, 200, { ok: true, version: VERSION, name: w.name, mode: w.mode || 'off', perf: w.perf || 'normal', when: require('./lib/userpresence').normWhen(w.when), active: workerActive(w) || holds > 0, finishing: holds, paused: stopNow, closing: !!closing, rev: WORKER_REV, addrs: pcAddrs() }); }
    // what went wrong on a computer, into the program's log (said with the computer's name; never trusted as more than text)
    if (key0 === 'POST /api/worker/event') {
      const sv = ['worker', 'search', 'ai'].includes(b.service) ? b.service : 'worker';
      events.record({ severity: ['info', 'warn', 'error'].includes(b.severity) ? b.severity : 'warn', service: sv, code: String(b.code || 'WORKER').slice(0, 40), message: `${w.name}: ${String(b.message || '').slice(0, 300)}` });
      return send(res, 200, { ok: true });
    }
    // (9/12) the answer says «stop» at once (the computer reports every 3″): «Παύση» / «Τερματισμός» reach it in seconds
    if (key0 === 'POST /api/worker/load') { workerLoad.set(w.id, cleanLoad(b.load)); return send(res, 200, { ok: true, paused: pause.on() || !!closing, closing: !!closing, ending: closingEnd || undefined, aiHold: require('./lib/modelbench').running(), active: workerActive(w) }); }
    // a question to its AI is answered whatever the mode; other work only when it is on
    // (9/12) paused: only a question to the AI that a person asked and waits for; closing: nothing
    if (key0 === 'POST /api/worker/claim') {
      const quick = Array.isArray(b.types) && b.types.length === 1 && b.types[0] === 'ai.call';
      const held = () => closing || (pause.on() && !quick) || (!quick && !workerActive(w));
      if (held()) return send(res, 200, { jobs: [], paused: true, mode: w.mode || 'off' });
      // (10/12 «να φυσάει — κάθε έρευνα ή εργασία AI αμέσως») wait: the computer waits ON the line (up to 20″) and is
      //  answered the moment there is work for it — before, an idle runner asked again only after 4–15″. lp: this program
      //  waits on the line (a newer worker asks again at once; an older one sends no wait and is answered as before)
      const waitMs = Math.max(0, Math.min(Number(b.wait) || 0, 20000));
      let hung = false;
      const onGone = () => { hung = true; };
      // (the answer's «close» before it is sent = the line was cut; a request's own «close» only says its body was read)
      res.on('close', onGone);
      const jobs = await coord.waitClaim(w.id, b.max, b.types, () => ({ personOnly: pause.on() }), waitMs, () => hung || res.destroyed || held());
      res.off('close', onGone);
      if (jobs.revoked) return send(res, 401, { error: 'Ο υπολογιστής αφαιρέθηκε. Ρυθμίσεις → Σύστημα → «Άλλος υπολογιστής».' });
      // the computer hung up while its job was being handed out (its runner stopped, the program closes): the job goes
      // back to the line at once, without using up a try — never 90″ of a lease nobody holds
      if (jobs.length && (hung || res.destroyed)) { for (const j of jobs) await coord.release(w.id, j.id, j.attempt, 'ο υπολογιστής έκλεισε τη σύνδεση πριν την πάρει').catch(() => null); return; }
      return send(res, 200, held() && !jobs.length ? { jobs, paused: true, mode: w.mode || 'off' } : { jobs, lp: 1 });
    }
    // (attempt: which try of the job this computer is doing — an older try that wakes up late changes nothing; older
    // workers send none and are taken as before)
    if (key0 === 'POST /api/worker/heartbeat') return send(res, 200, await coord.heartbeat(w.id, String(b.id || ''), b.progress, b.log, b.partial, b.attempt));
    if (key0 === 'POST /api/worker/complete') { const done = bg.request(); try { const r = await coord.complete(w.id, String(b.id || ''), String(b.idem || ''), b.result, b.attempt); feedSoon(); return send(res, 200, r); } finally { done(); } }
    if (key0 === 'POST /api/worker/fail') return send(res, 200, await coord.fail(w.id, String(b.id || ''), b.error, b.retryable !== false, b.attempt));
    // the computer has to stop a job it holds (it updates itself, it was switched off, it closes): back to the queue at
    // once, without using up a try — not 90 seconds later as «stopped answering»
    if (key0 === 'POST /api/worker/release') return send(res, 200, await coord.release(w.id, String(b.id || ''), b.attempt, String(b.why || ''), Number(b.after) || 0));
    return send(res, 404, { error: 'Άγνωστη λειτουργία.' });
  } catch (e) {
    return send(res, e.status || 400, { error: e.message || String(e) });
  }
}
/** Are there computers of the shops (paired, not removed)? Then the research is handed to them. */
/**
 * Codes (SKU / EAN) of products without one, from the internet: on the shops' computers when there are any (groups
 * of 20 products, they search from their own connection), else here, a few a day.
 */
async function webCodes(job, opts) {
  const o = opts || {};
  const cf = require('./lib/codefind');
  if (!o.items && await useWorkers()) {
    // (never a product that is already waiting in the queue: the same product twice was searched twice)
    const busy = new Set((await coord.liveOf('codes.web')).flatMap((j) => ((j.payload && j.payload.items) || []).map((x) => x.k)));
    const items = cf.candidates((o.max || 200) + busy.size).filter((x) => !busy.has(x.k)).slice(0, o.max || 200);
    const day = market.localDay(new Date());
    let n = 0;
    for (let i = 0; i < items.length; i += 20) { await coord.enqueue('codes.web', webPayload(items.slice(i, i + 20), { origin: o.auto ? 'automatic' : 'manual', kind: o.auto ? 'scheduled' : 'button', reason: o.auto ? 'ημερήσια ανανέωση' : 'ξεκίνησε από την οθόνη' }), { dedupKey: `codes.web:${day}:${i / 20}`, auto: !!o.auto, priority: o.auto ? 0 : 5 }); n++; }
    job && job.log(`Κωδικοί από το internet: ${items.length} προϊόντα σε ${n} ομάδες, στους υπολογιστές των μαγαζιών.`);
    return { queued: items.length };
  }
  return cf.run(job, { max: o.max || 25, items: o.items, run: o.run || { id: U.uid('r'), at: new Date().toISOString(), origin: o.auto ? 'automatic' : 'manual', kind: o.auto ? 'scheduled' : 'button', reason: o.auto ? 'ημερήσια ανανέωση (στο cloud)' : 'ξεκίνησε από την οθόνη (στο cloud)' } });
}
/**
 * A group of products for the research on the internet, with what the computer needs to class the sites and to stay
 * within the limits of the settings (no key of a search API: those it asks for on its own line).
 */
function webPayload(items, run) {
  const cf = require('./lib/codefind');
  const s = settings.all();
  const ch = cf.contextHosts();
  // (run: who / why this research was started — kept with each product's research: «mine» apart from the program's)
  const meta = Object.assign({ id: U.uid('r'), at: new Date().toISOString(), origin: 'automatic', kind: 'auto', by: '', reason: '' }, run || {});
  return { items, skipHosts: cf.hostAdvice().skip, own: [...cf.ownHosts()], compHosts: ch.compHosts, supplierHosts: ch.supplierHosts, limits: s.webResearch, ai: !!(s.localAI && s.localAI.enabled && s.localAI.research !== false), aiModel: (s.localAI && s.localAI.model) || '', aiModels: (s.localAI && s.localAI.models) || null, run: meta };
}
/**
 * The free AI (Ollama) in server mode: the cloud has none, so a question goes to a shop's computer that has it
 * (first in its queue) and the answer comes back here. Only a computer that has the model asked for takes it
 * (jobtypes «ai.call» canTake). No computer with Ollama on: said plainly, with what is missing.
 */
async function aiWorkers() {
  if (!coordReady) return [];
  return (await coord.workersView()).filter((w) => w.online && w.caps && (w.caps.types || []).includes('ai.call')).map((w) => ({ id: w.id, name: w.name, rev: String(w.caps.rev || ''), models: w.caps.ollama || [], details: w.caps.ollamaModels || null, version: (w.caps.ollamaInfo || {}).version || '', gpu: w.caps.gpu || null, ramMB: w.caps.ramMB || 0, busy: w.jobs.some((j) => j.type === 'ai.call') }));
}
/** Why the AI of the computers can / cannot answer now → { ok, text } */
async function aiWhy() {
  if (!coordReady) return { ok: false, state: 'starting', text: 'Το πρόγραμμα ξεκινάει· δοκίμασε σε λίγο.' };
  const all = (await coord.workersView());
  const online = all.filter((w) => w.online);
  const ai = await aiWorkers();
  if (ai.length) return { ok: true, state: 'ok', text: `Υπολογιστής με Ollama: ${ai.map((w) => w.name + (w.models.length ? ' (' + w.models.slice(0, 3).join(', ') + ')' : '')).join(' · ')}.` };
  // a computer is on but its worker is older than this program: it is the folder, not Ollama
  const stale = online.filter((w) => !w.caps.ollamaInfo || (w.caps.rev && w.caps.rev < WORKER_REV));
  if (online.length && stale.length === online.length) return { ok: false, state: 'stale_worker', text: `Ο υπολογιστής ${stale.map((w) => w.name).join(', ')} τρέχει παλιά έκδοση του worker (${stale.map((w) => w.caps.rev || 'πολύ παλιά').join(', ')}· τρέχουσα ${WORKER_REV}). Ollama: ${stale.map((w) => { const i = w.caps.ollamaInfo; return i ? (i.ok ? (i.error ? i.error : 'απαντά') : 'ΔΕΝ απαντά — ' + (i.error || 'δεν βρέθηκε')) : 'άγνωστο (πολύ παλιός worker)'; }).join(' · ')}.` };
  if (!all.length) return { ok: false, state: 'no_worker', text: 'Δεν υπάρχει υπολογιστής που βοηθά. Κλείσε και άνοιξε ξανά το πρόγραμμα: αυτό το PC συνδέεται μόνο του. Για άλλο PC: Ρυθμίσεις → Σύστημα → «Άλλος υπολογιστής».' };
  if (!online.length) return { ok: false, state: 'offline', text: `Κανένας υπολογιστής δεν είναι ανοιχτός τώρα (${all.map((w) => w.name).join(', ')}). Άνοιξε το PC με το Ollama και τον SF-Kentro-Worker.` };
  const info = online.map((w) => { const i = w.caps.ollamaInfo; return `${w.name}: ${i ? (!i.at ? 'μόλις ξεκίνησε, ψάχνει ακόμα το Ollama (λίγα δευτερόλεπτα)' : i.ok ? i.error || 'χωρίς μοντέλο' : i.error || 'δεν βρέθηκε το Ollama') : 'παλιά έκδοση του worker (δεν ελέγχει το Ollama)'}`; });
  const noModel = online.some((w) => w.caps.ollamaInfo && w.caps.ollamaInfo.ok);
  return { ok: false, state: noModel ? 'no_model' : 'unreachable', text: 'Ο υπολογιστής που βοηθά δεν μπορεί να απαντήσει: ' + info.join(' · ') + '. Στο PC: άνοιξε το Ollama, περίμενε 1 λεπτό και ξαναδοκίμασε (στο PC: «node worker.js ai-test» δείχνει όλα τα βήματα).' };
}
/** One look at everything (fast, nothing is run): → { items: [{ id, label, ok, state, text }] } */
/**
 * The services outside the program, each apart: the search engines (they answer / give real results / paused / blocked /
 * errors / their pages read — an HTTP 200 alone is not «works»), Ollama (per computer, in the cards), the database,
 * the daily copy, the cloud machine itself, our two WooCommerce sites.
 */
const LASTWHY = { down: 'σφάλματα διακομιστή στη σειρά (παύση 1 ώρας)', consent: 'σελίδα συγκατάθεσης cookies', ratelimit: 'όριο ρυθμού', refused: 'άρνηση', network: 'δίκτυο', parser: 'η σελίδα δεν διαβάστηκε', http: 'σφάλμα HTTP', other: 'σφάλμα', unrecognized: 'όχι σελίδα αποτελεσμάτων' };
const fmtN = (n) => Number(n || 0).toLocaleString('el-GR');
function servicesView() {
  const out = {};
  const H = require('./lib/health').view();
  out.db = H.db ? { state: H.db.level, text: H.db.text, at: H.db.at } : { state: 'unknown', text: 'Δεν έχει ελεγχθεί ακόμα' };
  out.backup = H.backup ? { state: H.backup.level, text: H.backup.text, at: H.backup.at } : { state: 'unknown', text: 'Δεν έχει ελεγχθεί ακόμα' };
  const m = process.memoryUsage();
  out.cloud = { state: 'ok', text: `Τοπικό πρόγραμμα · έκδοση ${VERSION}${build.sha ? ' · ' + build.sha.slice(0, 7) : ''} · μνήμη ${Math.round(m.rss / 1048576)} MB · καθυστέρηση έως ${lagMax()} ms στο τελευταίο λεπτό`, lag: lagMax() };
  // engines: what the research saw today and yesterday (all machines), and whether a computer has one paused now
  let ev = {};
  try { ev = require('./lib/codefind').engineView(); } catch (_) { ev = {}; }
  const pausedNow = new Set([...workerLoad.values()].filter((l) => Date.now() - l.at < 60000).flatMap((l) => Object.entries(l.engines || {}).filter(([, v]) => v === 'paused').map(([k]) => k)));
  const NAMES = { skroutz: 'Skroutz', bestprice: 'BestPrice', ddg: 'DuckDuckGo', bing: 'Bing', yahoo: 'Yahoo', searxng: 'SearXNG', brave: 'Brave Search API', google: 'Google Programmable Search', cache: 'Μνήμη αναζητήσεων', shop: 'Αναζήτηση μέσα στα καταστήματα' };
  // the three of always, and the new ones as soon as they are set up or used (28/11 «να βλέπουμε αν δουλεύουν»)
  let apisOn = {};
  try { apisOn = require('./lib/searchkeys').config() || {}; } catch (_) { apisOn = {}; }
  const ids = ['ddg', 'bing', 'yahoo', 'skroutz', 'bestprice'].concat(['searxng', 'brave', 'google'].filter((k) => apisOn[k] || ev[k]), ev.shop ? ['shop'] : [], ev.cache ? ['cache'] : []);
  const INNER = { 'google cse': 'Google', google: 'Google', brave: 'Brave', qwant: 'Qwant', duckduckgo: 'DuckDuckGo', 'duckduckgo web': 'DuckDuckGo', bing: 'Bing', startpage: 'Startpage', mojeek: 'Mojeek', wikipedia: 'Wikipedia' };
  const innerText = (x) => {
    const parts = Object.entries(x.inner || {}).sort((a1, b1) => b1[1] - a1[1]).map(([k, v]) => `${INNER[k] || k} ${v}`);
    const down = Object.entries(x.innerDown || {}).sort((a1, b1) => b1[1] - a1[1]).map(([k, v]) => `${INNER[k] || k} ×${v}`);
    return (parts.length ? ' · μέσα του: ' + parts.join(' · ') : '') + (down.length ? ' · δεν απάντησαν: ' + down.join(', ') : '');
  };
  out.engines = ids.map((id) => {
    const x = ev[id] || {};
    const asked = (x.ok || 0) + (x.failed || 0) + (x.blocked || 0) + (x.odd || 0);
    let state, text;
    if ((x.consent || 0) > 0 && !(x.results > 0)) { state = 'warn'; text = `Ζητά συγκατάθεση για cookies (σελίδα ${id === 'yahoo' ? 'consent.yahoo.com' : 'συγκατάθεσης'} για την Ευρώπη) αντί για αποτελέσματα: από εδώ δεν δίνει τίποτα (${x.consent} φορές). Μπαίνει σε παύση μόνη της· οι άλλες μηχανές συνεχίζουν — δεν χρειάζεται κάτι από σένα.`; }
    else if (pausedNow.has(id)) { state = 'paused'; text = 'Σε παύση τώρα (ζήτησε να κάνουμε πιο αργά)'; }
    else if (!asked) { state = 'unknown'; text = id === 'searxng' ? 'Ρυθμισμένο, αλλά καμία αναζήτηση ακόμα (περιμένει να ξεκινήσει / την πρώτη έρευνα)' : 'Καμία αναζήτηση σήμερα / χθες'; }
    else if (id === 'shop' && (x.ok || 0) > 0) { state = 'ok'; text = `Καταστήματα που είχαν ήδη δείξει τη μάρκα ρωτήθηκαν μέσα από τη δική τους αναζήτηση (χωρίς μηχανή): ${x.ok} φορές, ${x.results} σελίδες προϊόντων`; }
    else if (id === 'cache' && (x.ok || 0) > 0) { state = 'ok'; text = `Αναζητήσεις που δεν ξαναγίναν (από τις τελευταίες 3 μέρες): ${x.ok} με ${x.results} αποτελέσματα`; }
    else if ((x.results || 0) > 0) { state = 'ok'; text = `Δίνει αποτελέσματα: ${x.results} σε ${x.ok} αναζητήσεις` + innerText(x); }
    else if ((x.junk || 0) > 0) { state = 'warn'; text = `Δίνει άσχετα αποτελέσματα (${x.junk} φορές): δεν μετράνε ως έρευνα — μπαίνει μόνη της σε παύση και ξαναδοκιμάζει`; }
    else if ((x.silent || 0) > 0) { state = 'warn'; text = `Τρέχει, αλλά καμία μηχανή μέσα του δεν απάντησε (${x.silent} φορές): μπαίνει μόνο του σε παύση και ξαναδοκιμάζει`; }
    else if ((x.odd || 0) > 0) { state = 'warn'; text = `Απαντά (HTTP 200) αλλά όχι με σελίδα αποτελεσμάτων (${x.odd} φορές): δεν μετράει ως λειτουργική`; }
    else if ((x.ok || 0) > 0) { state = 'warn'; text = `Απαντά χωρίς κανένα αποτέλεσμα (${x.ok} αναζητήσεις)`; }
    else if ((x.blocked || 0) > 0) { state = 'crit'; text = `Μπλοκάρει (${x.blocked} φορές)`; }
    else if (x.last && /διακομιστή \(5\d\d\)|HTTP 5\d\d|^down$/.test(x.last.error + ' ' + x.last.why) || (x.down || 0) > 0) { state = 'warn'; text = `Απαντά «σφάλμα διακομιστή» (${x.failed + (x.down || 0)} φορές): δεν δουλεύει για εμάς τώρα — μπαίνει μόνη της σε παύση 1 ώρας και ξαναδοκιμάζει. Οι άλλες μηχανές συνεχίζουν· δεν χρειάζεται κάτι από σένα.`; }
    else { state = 'crit'; text = `Σφάλματα (${x.failed}: δίκτυο ${x.net || 0}, ανάγνωση ${x.parse || 0}, όριο ρυθμού ${x.rate || 0})`; }
    // the last thing that went wrong, as it was (which error, when) — not only «error»
    if (x.last && state !== 'ok') text += ` · τελευταίο: ${LASTWHY[x.last.why] || x.last.why || x.last.state}${x.last.error ? ' — ' + x.last.error : ''} (${new Date(x.last.at).toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})`;
    if (id === 'searxng' && state !== 'ok') text += innerText(x);
    return { id, name: NAMES[id], state, text, last: x.last || null, inner: x.inner || null, innerDown: x.innerDown || null, counts: { asked, ok: x.ok || 0, results: x.results || 0, blocked: x.blocked || 0, failed: x.failed || 0, odd: x.odd || 0, net: x.net || 0, parse: x.parse || 0, rate: x.rate || 0 } };
  });
  // our two sites: the last reading, and a Cloudflare refusal in the last day (said apart: a person's action may be needed)
  const s = settings.all();
  out.sites = ['sf', 'st'].map((site) => {
    const c = catalog.load(site);
    const host = U.hostOf((s.sites[site] || {}).url || '');
    const cf = events.query({ code: 'CLOUDFLARE_BLOCK', since: new Date(Date.now() - 864e5).toISOString(), limit: 50 }).filter((e) => host && String(e.message || '').startsWith(host));
    const hrs = c.syncedAt ? (Date.now() - new Date(c.syncedAt).getTime()) / 3600e3 : null;
    const state = cf.length ? 'warn' : !c.syncedAt ? 'unknown' : hrs > 48 ? 'warn' : 'ok';
    return { id: site, name: (s.sites[site] || {}).name || site, host, state, text: (c.syncedAt ? `Τελευταία ανάγνωση πριν από ${hrs < 1 ? Math.max(1, Math.round(hrs * 60)) + ' λεπτά' : Math.round(hrs) + ' ώρες'} · ${c.products.filter((p) => p.type !== 'variation').length} προϊόντα` : 'Δεν έχει διαβαστεί') + (cf.length ? ` · το Cloudflare μπλόκαρε την ανάγνωση ${cf.length} φορές σήμερα (${String(cf[0].message || '').replace(host + ': ', '').slice(0, 80)})` : '') };
  });
  return out;
}
let packCheck = null;
function updatePackCheck() {
  if (packCheck) return packCheck;
  try {
    const su = require('./lib/selfupdate');
    updatePack = updatePack || {};
    updatePack.new = updatePack.new || su.build(__dirname, { forRev: WORKER_REV });
    const files = Object.keys(JSON.parse(require('zlib').gunzipSync(updatePack.new.buf).toString('utf8')).files).length;
    packCheck = { ok: true, rev: updatePack.new.rev, files };
  } catch (e) { packCheck = { ok: false, error: e.message }; }
  return packCheck;
}
async function systemStatus() {
  const items = [];
  const add = (id, label, ok, state, text) => items.push({ id, label, ok, state, text });
  const m = process.memoryUsage();
  add('cloud', 'Κεντρικό PC', true, 'ok', `Τοπικό πρόγραμμα · έκδοση ${VERSION}${build.sha ? ' · ' + build.sha.slice(0, 7) : ''} · μνήμη ${Math.round(m.rss / 1048576)} MB · σε λειτουργία ${Math.round(process.uptime() / 60)}′`);
  // the data: proved by the last real checks (the database answers and writes, the saving, the daily copy, the queue)
  const H = require('./lib/health').view();
  const HL = { db: 'Βάση δεδομένων', save: 'Αποθήκευση δεδομένων', backup: 'Ημερήσιο αντίγραφο (GitHub)', queue: 'Ουρά εργασιών' };
  for (const id of ['db', 'save', 'backup', 'queue']) {
    const r = H[id];
    if (!r) { add(id, HL[id], false, 'unknown', 'Δεν έχει ελεγχθεί ακόμα (γίνεται μόνο του σε λίγο, ή πάτα «Έλεγχος όλων»).'); continue; }
    if (id === 'db' && r.level === 'unknown' && !process.env.SFK_DATABASE_URL) continue; // no database here: nothing to say
    add(id, HL[id], r.level === 'ok', r.level, r.text + (r.at ? ` (έλεγχος ${new Date(r.at).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens' })})` : ''));
  }
  const ws = coordReady ? await coord.workersView() : [];
  const on = ws.filter((w) => w.online);
  if (!ws.length) add('computer', 'Υπολογιστής', false, 'none', 'Κανένας υπολογιστής δεν έχει συνδεθεί. Η δουλειά γίνεται αργά στο cloud. «Εγκατάσταση PC» (πάνω) → διπλό κλικ στο αρχείο στο PC.');
  else if (!on.length) add('computer', 'Υπολογιστής', false, 'offline', `${ws.map((w) => w.name).join(', ')}: κλειστός τώρα (ανοίγει μόνος του με τα Windows).`);
  else {
    const old = on.filter((w) => (w.caps.rev || '') < WORKER_REV);
    const act = on.filter((w) => workerActive(w));
    add('computer', 'Υπολογιστής', !old.length, old.length ? 'updating' : act.length ? 'working' : 'stopped',
      on.map((w) => { const u = updateSent.get(w.id); return `${w.name}: ${workerActive(w) ? 'δουλεύει' : w.mode === 'app' ? 'περιμένει (δουλεύει μόνο με ανοιχτό πρόγραμμα)' : 'σταματημένος — δεν χρησιμοποιεί πόρους'} · έκδοση ${w.caps.rev || '—'}${(w.caps.rev || '') < WORKER_REV ? updateWord(w, u) : ''}`; }).join(' · '));
  }
  // (14/12 owner «η μνήμη πάει 95% … όλα πάρα πολύ αργά») who takes the memory of each computer: the program, its
  //  workers, the AI's models (in the computer's memory, not the graphics card's) — and what the rest is (Windows, browser…)
  { const m = process.memoryUsage();
    const rows = [...workerLoad.entries()].filter(([, l]) => Date.now() - l.at < 60000 && l.ramTotalMB).map(([id, l]) => {
      const w = ws.find((x) => x.id === id) || {};
      const run = (l.runnerList || []).reduce((a, r) => a + (r.rssMB || 0), 0);
      const ai = (l.ollamaMem || []).reduce((a, x) => a + (x.ramMB || 0), 0);
      const used = Math.round(l.ramTotalMB * (l.ram || 0) / 100);
      const ours = run + ai;
      const gb = (mb) => (mb / 1024).toLocaleString('el-GR', { maximumFractionDigits: 1 }) + ' GB';
      return { level: l.ram >= 92 ? 'warn' : 'ok', text: `${w.name || 'υπολογιστής'}: μνήμη ${l.ram}% από ${gb(l.ramTotalMB)} · εργάτες ${(l.runnerList || []).filter((r) => !r.lane).length} (${gb(run)})${(l.ollamaMem || []).length ? ' · AI στη μνήμη: ' + l.ollamaMem.map((x) => `${x.name} ${gb(x.ramMB)}${x.vramMB ? ' (+' + gb(x.vramMB) + ' στην κάρτα γραφικών)' : ''}`).join(', ') : ' · AI: κανένα μοντέλο φορτωμένο'} · πρόγραμμα ${gb(Math.round(m.rss / 1048576))} · τα υπόλοιπα (Windows, browser, άλλα) ~${gb(Math.max(0, used - ours - Math.round(m.rss / 1048576)))}` };
    });
    if (rows.length) add('memory', 'Μνήμη (RAM)', !rows.some((r) => r.level === 'warn'), rows.some((r) => r.level === 'warn') ? 'warn' : 'ok', rows.map((r) => r.text).join(' · ')); }
  // The worker update package is built from this PC's running source.
  // SearXNG on the PC: running, being set up (and which step), or why not
  { const sx = require('./lib/searxng').view();
    // (what it really did, the last 24 hours: its searches and what each engine inside it brought — 29/11 «να είναι
    //  εμφανές ότι λειτουργεί και τι μηχανές χρησιμοποιεί»)
    let sxe = null;
    try { sxe = require('./lib/codefind').engineView().searxng || null; } catch (_) { sxe = null; }
    const IN = { 'google cse': 'Google', google: 'Google', brave: 'Brave', qwant: 'Qwant', duckduckgo: 'DuckDuckGo', 'duckduckgo web': 'DuckDuckGo', bing: 'Bing', startpage: 'Startpage', mojeek: 'Mojeek' };
    const inner = sxe && sxe.inner ? Object.entries(sxe.inner).reduce((m, [k, v]) => { const n = IN[k] || k; m[n] = (m[n] || 0) + v; return m; }, {}) : {};
    const inTxt = Object.entries(inner).sort((a1, b1) => b1[1] - a1[1]).map(([k, v]) => `${k} ${fmtN(v)}`).join(' · ');
    const downTxt = sxe && sxe.innerDown ? Object.entries(sxe.innerDown).sort((a1, b1) => b1[1] - a1[1]).map(([k, v]) => `${IN[k] || k} ×${fmtN(v)}`).join(', ') : '';
    if (sx.on && sx.ready) add('searxng', 'SearXNG (μηχανή αναζήτησης στον υπολογιστή)', true, 'ok', `✓ Τρέχει (${sx.url})` + (sxe && sxe.ok ? ` · 24 ώρες: ${fmtN(sxe.ok)} αναζητήσεις → ${fmtN(sxe.results)} αποτελέσματα` : ' · περιμένει την πρώτη έρευνα') + (inTxt ? ` · αποτελέσματα ανά μηχανή μέσα του: ${inTxt}` : ' · μηχανές μέσα του: DuckDuckGo, Google, Brave, Qwant') + (downTxt ? ` · δεν απάντησαν κάποιες φορές: ${downTxt}` : '') + '.');
    else if (sx.on && sx.error) add('searxng', 'SearXNG (μηχανή αναζήτησης στον υπολογιστή)', false, 'warn', `Δεν στήθηκε (${sx.step || '—'}): ${sx.error}. Ξαναδοκιμάζει στην επόμενη εκκίνηση· οι άλλες μηχανές δουλεύουν κανονικά.`);
    else if (sx.on) add('searxng', 'SearXNG (μηχανή αναζήτησης στον υπολογιστή)', false, 'unknown', `Στήνεται μόνο του (μία φορά, 5–10 λεπτά): ${sx.step || 'ξεκινά σε λίγο'}.`);
    { const sl = items.find((x) => x.id === 'searxng'); if (sl && sx.on) sl.actions = [{ label: 'Αρχείο καταγραφής SearXNG', get: '/api/system/log?which=searxng' }]; } }
  // the program itself on the shop's PC: the newest version? (asked every 30′; «Ενημέρωση τώρα» starts it again by itself)
  { const la = require('./lib/localapp'); const lv = la.view();
    if (lv.local && !lv.canRestart) add('program', 'Έκδοση προγράμματος', false, 'warn', 'Άνοιγε το πρόγραμμα από το εικονίδιο «SF Kentro» στην επιφάνεια εργασίας: ενημερώνεται μόνο του (το SF-Kentro-Topiko.cmd δεν χρειάζεται πια).');
    else if (lv.local && lv.newer) items.push({ id: 'program', label: 'Έκδοση προγράμματος', ok: false, state: 'warn', text: `Υπάρχει νέα έκδοση (${lv.current} → ${lv.latest}). «Ενημέρωση τώρα»: κλείνει, ενημερώνεται και ξανανοίγει μόνο του σε 1–2 λεπτά.`, action: { label: 'Ενημέρωση τώρα', kind: 'restart', post: '/api/system/update-now', done: 'Το πρόγραμμα ενημερώνεται: η σελίδα ξανανοίγει μόνη της σε 1–2 λεπτά.' } });
    else if (lv.local) add('program', 'Έκδοση προγράμματος', !lv.error, lv.error ? 'warn' : 'ok', `${lv.current ? 'Έκδοση ' + lv.current : 'Έκδοση άγνωστη'}${lv.latest ? (lv.latest === lv.current ? ' — η τελευταία' : ' · στο GitHub: ' + lv.latest) : ''}${lv.checkedAt ? ' · έλεγχος ' + new Date(lv.checkedAt).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit' }) : ' · δεν έχει ελεγχθεί ακόμα'}${lv.error ? ' · ο τελευταίος έλεγχος δεν έγινε: ' + lv.error : ''}.`);
    // (no window: restart, stop and the log are here — and the phone link of this start)
    const pl = items.find((x) => x.id === 'program');
    if (pl && lv.canRestart) pl.actions = [
      { label: 'Έλεγχος για ενημέρωση', post: '/api/system/check-update', kind: 'check' },
      { label: 'Επανεκκίνηση', kind: 'restart', post: '/api/system/update-now', confirm: 'Επανεκκίνηση του προγράμματος; Ξανανοίγει μόνο του σε 1–2 λεπτά (ό,τι τρέχει συνεχίζει μετά).', done: 'Επανεκκίνηση: η σελίδα ξανανοίγει μόνη της σε 1–2 λεπτά.' },
      { label: 'Τερματισμός', kind: 'stop', post: '/api/system/stop', confirm: 'Τερματισμός του προγράμματος; Κλείνει σε λίγα δευτερόλεπτα — όλα μένουν σωσμένα και οι έρευνες συνεχίζουν από εκεί που έμειναν. Για να ξανανοίξει: το εικονίδιο «SF Kentro».', done: 'Το πρόγραμμα κλείνει (όλα σωσμένα).' },
      { label: 'Αρχείο καταγραφής', get: '/api/system/log' },
      settings.all().localAutoUpdate !== false
        ? { label: 'Κλείσε την αυτόματη ενημέρωση', post: '/api/system/auto-update', confirm: 'Να μην ενημερώνεται μόνο του; Θα χρειάζεται «Ενημέρωση τώρα» με το χέρι.', done: 'Η αυτόματη ενημέρωση έκλεισε.' }
        : { label: 'Άνοιξε την αυτόματη ενημέρωση', post: '/api/system/auto-update', done: 'Κάθε νέα έκδοση μπαίνει μόνη της, μέσα σε ένα λεπτό περίπου.' }];
    if (pl && lv.canRestart) pl.text += settings.all().localAutoUpdate !== false ? ` · κάθε νέα έκδοση μπαίνει μόνη της${hotText()}` : ' · αυτόματη ενημέρωση: κλειστή';
    if (lv.local && lv.phone) {
      const tv = require('./lib/tunnel').view();
      const fixedTxt = tv.fixed ? 'σταθερή διεύθυνση' : 'αλλάζει σε κάθε άνοιγμα του προγράμματος — για σταθερή: docs/RUNBOOKS.md «Σταθερή διεύθυνση κινητού»';
      if (tv.ok === null) add('phone', 'Από το κινητό', true, 'ok', `${lv.phone} (${fixedTxt}) · ο πρώτος έλεγχος της διαδρομής σε λίγο.`);
      else add('phone', 'Από το κινητό', tv.ok, tv.ok ? 'ok' : 'warn', tv.ok ? `${lv.phone} απαντά από έξω σε ${tv.ms} ms (${fixedTxt})` + (tv.restarts ? ` · ξεκίνησε ξανά ${tv.restarts} φορές (τελευταία: ${tv.lastReason})` : '') : `${lv.phone} ΔΕΝ απαντά από έξω (${tv.kind}: ${tv.error})· ${tv.fails} αποτυχίες — ξαναξεκινά μόνο του μετά από 3 (αν υπάρχει internet).`);
      const ph = items.find((x) => x.id === 'phone'); if (ph) ph.actions = [{ label: 'Έλεγχος / επανασύνδεση τώρα', post: '/api/tunnel/check', kind: 'check' }];
    } }
  { const pk = updatePackCheck(); add('update', 'Ενημέρωση υπολογιστών', pk.ok, pk.ok ? 'ok' : 'error', pk.ok ? `Έτοιμη η έκδοση ${pk.rev} για κάθε υπολογιστή (${pk.files} αρχεία).` : 'Το cloud ΔΕΝ μπορεί να φτιάξει την ενημέρωση των υπολογιστών: ' + pk.error); }
  const s = settings.all();
  if (!(s.localAI && s.localAI.enabled)) add('ai', 'AI (Ollama)', false, 'disabled', 'Κλειστό (Ρυθμίσεις → AI → «Ενεργό»).');
  else { const w = await aiWhy(); add('ai', 'AI (Ollama)', w.ok, w.state || (w.ok ? 'ok' : 'error'), w.text); }
  const loads = [...workerLoad.values()].filter((l) => Date.now() - l.at < 60000);
  const paused = loads.flatMap((l) => Object.entries(l.engines || {}).filter(([, v]) => v === 'paused').map(([k]) => k));
  const rv = researchView(loads);
  const meas = store.read('research-measure', null);
  // (a measurement that found nothing is not «ok»: seen 24/11, 0% everywhere with every product «coverage_limited» shown
  // green — said why: the engines did not give results to that machine, so it measured the engines, not the research)
  if (meas && meas.at) {
    const st = meas.stats || {};
    const empty = st.products > 0 && !st.found;
    const limited = st.products > 0 && Object.entries(st.statuses || {}).filter(([k]) => ['coverage_limited', 'blocked', 'search_failed'].includes(k)).reduce((a, [, v]) => a + v, 0) >= st.products / 2;
    const good = st.wrongColour === 0 && !empty && !limited;
    const why = empty || limited ? ` — ΔΕΝ είναι αντιπροσωπευτική: οι μηχανές αναζήτησης δεν έδωσαν χρήσιμα αποτελέσματα${meas.worker === 'cloud' ? ' στο cloud (συχνά δεν απαντούν σε διευθύνσεις datacenter)' : ''}. Ξανά από τον υπολογιστή του καταστήματος.` : '';
    add('measure', 'Μέτρηση έρευνας', good, good ? 'ok' : 'warn', `${new Date(meas.at).toLocaleString('el-GR', { timeZone: 'Europe/Athens' })}${meas.worker ? ' · ' + meas.worker : ''}: ${meas.summary}${why}`);
  }
  // one engine resting is the normal pace (it comes back by itself); only all of them resting is a problem
  const allPaused = loads.length && ['ddg', 'bing', 'yahoo'].every((e) => paused.includes(e));
  add('research', 'Έρευνα internet', !allPaused, allPaused ? 'paused' : 'ok', `${rv.waiting} προϊόντα μένουν · ${rv.perHour} / ώρα${paused.length ? ' · σε παύση: ' + [...new Set(paused)].join(', ') + ' (ξαναδοκιμάζει μόνη της)' : ''}${act0(ws) ? '' : ' · τη δουλειά την κάνει το cloud (αργά)'}`);
  // the history of the decisions: whole (no line changed or taken out afterwards)?
  try { const now = Date.now(); if (!systemStatus.dl || now - systemStatus.dl.t > 10 * 60000) systemStatus.dl = { t: now, v: require('./lib/decisionlog').verify() }; const v = systemStatus.dl.v; if (v.n) add('decisions', 'Ιστορικό εγκρίσεων', v.ok, v.ok ? 'ok' : 'crit', v.ok ? `${v.n} αποφάσεις καταγραμμένες· καμία δεν άλλαξε ή χάθηκε μετά (αλυσίδα ελέγχου ακέραιη).` : `ΠΡΟΣΟΧΗ: το ιστορικό άλλαξε μετά την καταγραφή (${v.broken.why}${v.broken.at ? ', ' + v.broken.at.slice(0, 16).replace('T', ' ') : ''}). Δες ποιος είχε πρόσβαση στη βάση.`); } catch (_) { /* not ready */ }
  // which products need research again, and why (counted — the queue takes them a few at a time)
  try { const rs = require('./lib/codefind').restudy().counts; add('restudy', 'Προς έρευνα (με λόγο)', true, 'ok', `${rs.never} δεν ερευνήθηκαν ποτέ · ${rs.oldRules} με παλιά κριτήρια και κάτι λείπει · ${rs.failed} απέτυχε η τελευταία · ${rs.stale} πάνω από 60 μέρες · ${rs.open} με τα σημερινά κριτήρια, στη σειρά τους · ${rs.notNeeded} δεν χρειάζονται. Τα παλιά αποτελέσματα κρατιούνται ώσπου να έρθουν τα νέα.`); } catch (_) { /* not ready */ }
  // the search engines, the last 24 hours: an answer with results apart from an error, a pause, a page that was not results
  try {
    const ev = require('./lib/codefind').engineView();
    const ids = Object.keys(ev);
    if (ids.length) {
      const tot = ids.reduce((a, k) => a + ev[k].ok + ev[k].failed + ev[k].blocked, 0);
      const useful = ids.reduce((a, k) => a + (ev[k].results > 0 ? ev[k].ok : 0), 0);
      // (25/12) the real search engines only: what the shops' own search and the memory bring does not hide engines that give nothing
      const eng = ids.filter((k) => !['shop', 'cache', 'skroutz', 'bestprice'].includes(k)), good = eng.reduce((a, k) => a + (ev[k].results > 0 ? ev[k].ok : 0), 0), tried = eng.reduce((a, k) => a + ev[k].ok + ev[k].failed, 0);
      const poor = tot >= 30 && (ids.every((k) => ev[k].results < Math.max(1, ev[k].ok) * 0.5) || (tried >= 30 && good < tried * 0.2));
      const NAME = { ddg: 'DuckDuckGo', bing: 'Bing', yahoo: 'Yahoo', searxng: 'SearXNG', brave: 'Brave', google: 'Google', cache: 'Μνήμη αναζητήσεων (χωρίς νέα ερώτηση)' };
      add('engines', 'Μηχανές αναζήτησης (24 ώρες)', !poor, poor ? 'warn' : 'ok', ids.map((k) => { const e = ev[k]; return `${NAME[k] || k}: ${e.ok} απάντησαν (${e.results} αποτελέσματα)` + (e.failed ? ` · ${e.failed} σφάλμα (` + [e.net ? e.net + ' δίκτυο' : '', e.odd ? e.odd + ' χωρίς σελίδα αποτελεσμάτων' : '', e.parse ? e.parse + ' ανάγνωση' : '', e.junk ? e.junk + ' άσχετα αποτελέσματα' : '', e.silent ? e.silent + ' καμία μηχανή μέσα του δεν απάντησε' : ''].filter(Boolean).join(', ') + ')' : '').replace(' ()', '') + (e.blocked ? ` · ${e.blocked} σε παύση` + (e.rate ? ` (${e.rate} όριο ρυθμού)` : '') : ''); }).join(' · ') + (poor ? ' — οι μηχανές δίνουν λίγα αποτελέσματα. Δωρεάν λύση: δικός σας SearXNG (Ρυθμίσεις → Τιμές → Προαιρετικοί πάροχοι αναζήτησης· docs/RUNBOOKS.md).' : '') + ` (${useful} από ${tot} με αποτελέσματα)`);
    }
  } catch (_) { /* not counted yet */ }
  // one level per line (ok / warn / crit / unknown) and the whole: never green only because nothing was written down
  const LEVEL = { ok: 'ok', working: 'ok', stopped: 'ok', disabled: 'ok', none: 'warn', offline: 'warn', updating: 'warn', paused: 'warn', warn: 'warn', error: 'crit', crit: 'crit', unknown: 'unknown', unreachable: 'crit', no_model: 'warn', model_missing: 'warn', stale_worker: 'warn', no_worker: 'warn', generation_failed: 'crit', starting: 'unknown' };
  for (const x of items) x.level = LEVEL[x.state] || (x.ok ? 'ok' : 'warn');
  // a line a safe self-repair can help: its button (the same action runs by itself every 15 minutes)
  try { const R = require('./lib/repair').ACTIONS; const d = repairDeps(); for (const x of items) for (const [id, a] of Object.entries(R)) if (a.check === x.id && a.when(H, d)) x.repair = { id, label: a.label }; } catch (_) { /* fine */ }
  const level = require('./lib/health').worst(items.map((x) => x.level));
  return { at: new Date().toISOString(), level, ok: level === 'ok', items };
}
/**
 * What happens with the update of a computer on an older worker — only what is known (seen 24/11: «ενημερώνεται μόνος
 * του» was shown for hours while the computer did not even ask for the new version).
 */
function updateWord(w, u) {
  const since = staleSince.get(w.id);
  const t = (ms) => new Date(ms).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit' });
  const fix = '«Εγκατάσταση PC» (Ρυθμίσεις → Σύστημα) → διπλό κλικ στο PC: κατεβάζει τη νέα έκδοση και την ξεκινά';
  if (u && u.told) return ` — κατέβασε την ${WORKER_REV} (${t(u.at)}) αλλά ΔΕΝ την εφάρμοσε: ${fix}`;
  if (u) return ` · κατεβάζει την ${WORKER_REV} τώρα (${t(u.at)})`;
  if (!since || Date.now() - since < 5 * 60000) return ` · θα ενημερωθεί μόνος του σε ${WORKER_REV} (σε λίγα λεπτά)`;
  return ` — ΔΕΝ ζήτησε την ενημέρωση ${WORKER_REV} από τις ${t(since)} (ο παλιός worker ξαναδοκιμάζει μόνο κάθε 6 ώρες μετά από αποτυχία): ${fix}`;
}
function act0(ws) { return ws.some((w) => w.online && workerActive(w)); }
/** The check of everything, for real: the data store answers, the AI writes an answer through the computer. */
/** The real checks of the data (lib/health.js): the database, the saving, the daily copy, the queue. */
async function healthProbe() {
  const health = require('./lib/health');
  const pgOn = !!process.env.SFK_DATABASE_URL;
  const pool = pgOn && cloudsave.poolNow ? await cloudsave.poolNow().catch(() => null) : null;
  const away = queueSafe && queueSafe.status().mode === 'local' ? ' Η δουλειά συνεχίζει από αυτόν τον υπολογιστή και τα δεδομένα μένουν εδώ· η σύνδεση ξαναδοκιμάζεται μόνη της.' : '';
  if (pgOn && !pool) health.set('db', 'crit', 'Δεν γίνεται σύνδεση με τη βάση δεδομένων.' + away);
  const gh = require('./lib/cloudsave').status();
  const H = await health.probe({ pool: pgOn ? pool : null, saveStatus: cloudsave.status(), ghEnabled: pgOn && gh.enabled, coord: coordReady ? coord : null });
  // GitHub alone (no database): every save is the copy
  if (!pgOn && gh.enabled) health.set('backup', gh.savedAt ? 'ok' : 'unknown', gh.savedAt ? 'Τα δεδομένα σώζονται στο GitHub (τελευταία ' + new Date(gh.savedAt).toLocaleTimeString('el-GR', { timeZone: 'Europe/Athens' }) + ').' : 'Δεν έχει γίνει ακόμα αποθήκευση στο GitHub.');
  return health.view();
}
/** What the safe self-repairs may use (lib/repair.js): only the program's own running parts. */
// (29/11 master §15 · 30/11) the PC's own daily copy (without GitHub): made, opened once to see it is readable, and a
// failure said in Συμβάντα / Υγεία — used at the start, every hour, and by the repair «Ημερήσιο αντίγραφο τώρα»
function verifyCopy() { const days = store.listBackups(); const v = store.read('backup-verify', null); if (!days[0] || (v && v.day === days[0])) return null; return store.verifyBackup(days[0]).then((r) => { store.write('backup-verify', r); if (!r.ok) events.record({ severity: 'error', service: 'backup', code: 'BACKUP_UNREADABLE', message: `Το αντίγραφο ${r.day} δεν διαβάζεται ολόκληρο: ${r.bad.join(', ')}` }); }); }
const localCopyOn = () => require('./lib/health').localCopyWanted({ github: require('./lib/cloudsave').status().enabled, cloudHost: false });
function dailyCopy() { if (localCopyOn()) return store.backupAsync(14).then((r) => { const L = store.read('backup-last', null); if (r && L && L.skipped && L.skipped.length) events.record({ severity: 'warn', service: 'backup', code: 'BACKUP_SKIPPED_FILES', message: `Ημερήσιο αντίγραφο: ${L.skipped.length} αρχεία ήταν κλειδωμένα και έμειναν έξω (${L.skipped.slice(0, 6).join(', ')}) — μπαίνουν στο επόμενο` }); return verifyCopy(); }).catch((e) => { console.error('backup:', e.message); try { store.write('backup-last', { at: new Date().toISOString(), ok: false, error: String((e.code ? e.code + ': ' : '') + e.message).slice(0, 240) }); } catch (_) { /* fine */ } events.record({ severity: 'error', service: 'backup', code: 'BACKUP_FAILED', message: 'Το ημερήσιο αντίγραφο στον υπολογιστή δεν έγινε: ' + String((e.code ? e.code + ': ' : '') + e.message).slice(0, 200) }); }); return Promise.resolve(); }
function repairDeps() {
  const health = require('./lib/health');
  return {
    probe: () => healthProbe(), view: () => health.view(),
    // the database again, three times, waiting longer each time (a paused / restarting database comes back by itself)
    dbReconnect: async () => { for (const wait of [5000, 15000, 30000]) { const p = cloudsave.poolNow ? await cloudsave.poolNow().catch(() => null) : null; if (p) { try { await p.query('SELECT 1'); return; } catch (_) { /* again */ } } await new Promise((r) => setTimeout(r, wait)); } throw new Error('η βάση δεν απάντησε σε 3 προσπάθειες'); },
    saveNow: async () => { const r = await cloudsave.save('αυτοεπισκευή'); if (r && r.error) throw new Error(r.error); },
    sweepQueue: async () => { if (coordReady) await coord.sweep(); },
    // (30/11) the PC without GitHub: its own daily copy (it said «Δεν έχει ρυθμιστεί αντίγραφο στο GitHub» and did nothing)
    backupNow: async () => {
      if (localCopyOn()) { await dailyCopy(); const L = store.read('backup-last', null); if (L && L.ok === false) throw new Error(L.error || 'δεν έγινε'); return; }
      const r = cloudsave.backupNow ? await cloudsave.backupNow() : await cloudsave.save('αντίγραφο (αυτοεπισκευή)'); if (r && (r.error || r.ok === false)) throw new Error(r.error || 'δεν έγινε');
    },
    rebuild: async () => { engine.mark('checks'); },
    engineError: () => engine.status().error || '',
  };
}
async function systemCheck() {
  const st = {};
  const steps = [];
  const t0 = Date.now();
  // the real checks first (the database answers and writes, the saving, the daily copy, the queue), then the screen
  const H = await healthProbe();
  for (const [id, label] of [['db', 'Βάση'], ['save', 'Αποθήκευση'], ['backup', 'Αντίγραφο GitHub'], ['queue', 'Ουρά']]) {
    const r = H[id];
    if (!r || (id === 'db' && !process.env.SFK_DATABASE_URL)) continue;
    steps.push({ id, ok: r.level === 'ok', state: r.level, text: `${label}: ${r.text}` });
  }
  const s = settings.all();
  if (s.localAI && s.localAI.enabled) {
    const t = await localai.test();
    steps.push({ id: 'ai', ok: t.ok, state: t.state, text: t.ok ? `AI: πραγματική απάντηση από ${t.model} σε ${(t.ms / 1000).toFixed(1)}″ μέσω του υπολογιστή` + (t.metrics && t.metrics.tokPerSec ? ` (${t.metrics.tokPerSec} tokens/″)` : '') : 'AI: ' + ((t.steps.find((x) => !x.ok) || {}).text || t.state), steps: t.steps });
  } else steps.push({ id: 'ai', ok: false, state: 'disabled', text: 'AI: κλειστό (δεν ελέγχθηκε)' });
  Object.assign(st, await systemStatus());
  return Object.assign(st, { checked: true, ms: Date.now() - t0, steps });
}
const pulseLeft = { at: 0, v: null }, pulseCache = { at: 0, v: null }, nowCache = { at: 0, v: null };

// (14/12) the heavy counts of the bar, made in the background and never twice at the same time
let pulseLeftBusy = null;
function refreshPulseLeft() {
  if (pulseLeftBusy) return pulseLeftBusy;
  pulseLeftBusy = new Promise((r) => setTimeout(r, pulseLeft.v ? 0 : 1500)).then(async () => {
    const L = await routes['GET /api/research/left']().catch(() => ({}));
    let ai = [];
    try { ai = require('./lib/aishift').coverage().areas; } catch (_) { ai = []; }
    let und = null; try { und = require('./lib/codefind').understanding(); } catch (_) { und = null; }
    pulseLeft.v = { web: Object.assign({}, L.web || {}, und ? { today: und.researchedToday, complete: und.complete, total: und.total, pct: und.pct, phase: und.phase, newToday: ((und.today || {}).closed || 0) + ((und.today || {}).shops || 0) } : {}), market: L.market || {}, ai }; pulseLeft.at = Date.now();
  }).catch(() => null).finally(() => { pulseLeftBusy = null; pulseCache.at = 0; });
  return pulseLeftBusy;
}
async function askComputerAI(pathName, body, timeout, meta) {
  if (!coordReady) throw new Error('Το πρόγραμμα ξεκινάει· δοκίμασε σε λίγο.');
  const ws = await aiWorkers();
  if (!ws.length) throw Object.assign(new Error((await aiWhy()).text), { code: 'no_worker' });
  const model = (meta && meta.model) || '';
  // a computer that has the model; the least busy first
  let can = model ? ws.filter((w) => !w.models.length || w.models.includes(model)) : ws;
  // a question with pictures / about a model's abilities: only a worker that knows them (an older one would drop the
  // pictures and the model would answer without seeing anything)
  if ((body && body.imageUrls) || pathName === '/api/show') can = can.filter((w) => w.rev >= '2026-11-25c');
  if (!can.length && ((body && body.imageUrls) || pathName === '/api/show')) throw Object.assign(new Error('Για εικόνες χρειάζεται υπολογιστής με την έκδοση 2026-11-25c ή νεότερη (ενημερώνεται μόνος του).'), { code: 'old_worker' });
  if (!can.length) throw Object.assign(new Error(`Κανένας υπολογιστής δεν έχει το μοντέλο ${model} (έχουν: ${[...new Set(ws.flatMap((w) => w.models))].join(', ') || 'κανένα'}). Στο PC: ollama pull ${model}`), { code: 'model_missing' });
  const target = can.slice().sort((a, b) => Number(a.busy) - Number(b.busy))[0];
  const wait = timeout || 300000;
  const j = await coord.enqueue('ai.call', { path: pathName, body: body || null, model, worker: can.length === 1 ? target.id : '', timeout: wait }, { priority: 50, label: 'Τοπικό AI (Ollama)', by: pause.person() ? 'person' : '' });
  // the computer must take it soon (its AI lane asks every 1,5″): a question nobody takes is said, not waited for
  const takeBy = Date.now() + 45000;
  const until = Date.now() + wait + 60000;
  for (;;) {
    const v = await coord.job(j.id);
    if (v && v.status === 'completed') { const r = v.result || {}; if (r.imgMeta) { try { require('./lib/imageprep').addRemote(r.imgMeta); } catch (_) { /* a counter only */ } } if (r.imageError) { try { require('./lib/imageprep').addRemote({ failed: 1 }); } catch (_) { /* a counter */ } throw Object.assign(new Error(r.imageError.message || 'Η εικόνα δεν διαβάστηκε.'), { code: r.imageError.code, imageIndex: r.imageError.index, imageUrl: r.imageError.url || '' }); } if (r.modelError) throw Object.assign(new Error(r.modelError.message || 'Το AI δεν απάντησε καθαρά.'), { code: r.modelError.code, ai: true }); return r; }
    if (v && (v.status === 'failed' || v.status === 'cancelled')) throw new Error(v.error || 'Το AI του υπολογιστή δεν απάντησε.');
    if (v && v.queued && Date.now() > takeBy) { await coord.cancel(j.id).catch(() => {}); throw new Error(`Ο υπολογιστής ${target.name} δεν πήρε την ερώτηση σε 45″ (παλιά έκδοση του φακέλου SF-Kentro-Worker, ή κλειστή η λωρίδα του AI). Ξεκίνα ξανά τον worker.`); }
    if (Date.now() > until) { await coord.cancel(j.id).catch(() => {}); throw Object.assign(new Error('Το AI του υπολογιστή άργησε πολύ. Δοκίμασε ξανά ή διάλεξε μικρότερο μοντέλο.'), { code: 'timeout' }); }
    await new Promise((x) => setTimeout(x, 1000));
  }
}
const remoteAI = { call: askComputerAI, models: aiWorkers, why: aiWhy };
if (SERVER) localai.setRemote(remoteAI);
// (2/12 «γεμίζει η στήλη με "Τοπικό AI (Ollama) — Στη σειρά"» · 183 «κανένας εργάτης δεν δουλεύει πια αυτή την εργασία»)
// the program on the SAME computer as Ollama (the shop's PC, SFK_LOCAL=1) sent every question of its AI (photos, titles,
// matches) through the queue to that computer's worker — a job each, some lost between the two. Now it asks its Ollama
// DIRECTLY when it answers here (checked every 2′); otherwise, as before, through the computer that has it.
if (SERVER && process.env.SFK_LOCAL === '1' && process.env.SFK_AI_DIRECT !== '0') {
  const pickAI = async () => {
    try { await localai.ollamaFetch(localai.resolveUrl(((settings.all().localAI) || {}).url || ''), '/api/version', null, { timeout: 3000 }); if (localai.where() !== 'local') { localai.setRemote(null); console.log('AI: ερωτήσεις κατευθείαν στο Ollama αυτού του υπολογιστή'); } } catch (_) { if (localai.where() === 'local') localai.setRemote(remoteAI); }
  };
  pickAI();
  setInterval(() => { pickAI().catch(() => {}); }, 120000).unref();
}

// (30/11) a group ended: the next ones go in at once (2″ to gather a few endings), not at the next 30″ round
let feedT = null;
function feedSoon() { if (feedT || !SERVER) return; feedT = setTimeout(() => { feedT = null; feedWebResearch().catch((e) => console.error('internet research:', e.message)); }, 2000); feedT.unref && feedT.unref(); }
async function feedWebResearch() {
  if (!coordReady) return;
  const live = await coord.liveOf('codes.web');
  // the screens show which products wait for the search
  market.setQueuedWeb(live.flatMap((j) => ((j.payload && j.payload.items) || []).map((x) => x.k)));
  if (settings.all().webResearchAuto === false || pause.on() || closing) return; // (9/12: «Παύση» — nothing new in line)
  const ws = (await coord.workersView()).filter((w) => w.online && w.caps && (w.caps.types || []).includes('codes.web') && !w.caps.battery && workerActive(w));
  if (!ws.length) return;
  // every runner of every computer busy, and two groups more waiting for each computer — the runners that work NOW (its
  // profile's slots, from its load report), not the most it could have
  const slotsOf = (w) => { const l = workerLoad.get(w.id); return l && Date.now() - l.at < 30000 && l.perf && l.perf.slots ? l.perf.slots : Number(w.caps.slots) || 1; };
  const slots = ws.reduce((n, w) => n + slotsOf(w), 0);
  const queuedJobs = live.filter((j) => j.status === 'queued').length;
  const runningJobs = live.length - queuedJobs;
  const want = slots + ws.length * 2 - live.length;
  if (want <= 0) return;
  const busy = new Set();
  for (const j of live) for (const it of (j.payload && j.payload.items) || []) busy.add(it.k);
  const cf = require('./lib/codefind');
  // (30/11) first: the approved changes that stand on ONE independent shop — a second shop is looked for (once a day each)
  let weak = [];
  try {
    const seen = store.read('weak-research', {}) || {};
    const day = Date.now() - 864e5;
    // (10/12, B135) not a «full» research any more (12–20 searches, up to 4½′ each — on the owner's PC 33 of the last 40
    // researches were these and the rest of the catalog waited): the normal one, asked only for the fields that stand on
    // one shop; it still goes on until two INDEPENDENT shops agree (openNeeds), and stops when nothing new comes
    const fx = require('./lib/fixes');
    const weakNeeds = new Map();
    for (const x of fx.weakList()) { const k = x.site + ':' + x.pid, n = fx.RECHECK_NEED[x.field]; if (!weakNeeds.has(k)) weakNeeds.set(k, new Set()); if (n) weakNeeds.get(k).add(n); }
    const keys = [...weakNeeds.keys()].filter((k) => !busy.has(k) && !(seen[k] > day)).slice(0, 40);
    if (keys.length) { weak = cf.itemsFor(keys, '').map((it) => Object.assign(it, { needs: weakNeeds.get(it.k).size ? [...weakNeeds.get(it.k)] : it.needs, reason: 'δεύτερη πηγή για εγκεκριμένη αλλαγή' })); for (const k of keys) seen[k] = Date.now(); store.write('weak-research', seen); }
  } catch (e) { console.error('weak research:', e.message); }
  for (const it of weak) busy.add(it.k);
  let items = weak.concat(cf.candidates(400).filter((x) => !busy.has(x.k))).slice(0, want * 20);

  // (30/11 «όταν τελειώνει μια σειρά περιμένουν· κάποιες φορές μένει σε έναν») a group of 20 is worked by ONE runner, one
  // product after the other: few products left → one group → one runner busy, eleven idle. The size of a group now
  // follows the free runners: enough groups for every free runner (1–20 products each); the next group goes in as soon as
  // one ends (not 30″ later)
  const free = Math.max(1, slots - runningJobs + Math.max(0, ws.length * 2 - queuedJobs));
  // (1/12 «1 / 12 εργάτες — δεν θα ήταν πιο χρήσιμο να δουλεύουν όλοι;») nothing due now and runners free: the re-checks
  // due in the next 48 hours are done now (they would come anyway — the free time of the computer is not lost)
  if (items.length < free && runningJobs + queuedJobs < slots) { const seen = new Set(items.map((y) => y.k)); items = items.concat(cf.candidates(400, { ahead: cf.aheadMs() }).filter((x) => !busy.has(x.k) && !seen.has(x.k))).slice(0, Math.max(free, 1) * 5); }
  // (2/12 «δεν είμαστε σε cloud, στον υπολογιστή μου είμαστε») still free runners: the products the computer may take
  // early (something still missing, researched ≥3 days ago — the searches are asked afresh) — the computer is never idle
  // while something is missing; the engines keep their own pace (the permits of the worker)
  if (items.length < free && runningJobs + queuedJobs < slots && settings.all().webResearchPull !== false) { const seen = new Set(items.map((y) => y.k)); items = items.concat(cf.candidates(400, { ahead: cf.aheadMs(), pull: true }).filter((x) => !busy.has(x.k) && !seen.has(x.k)).map((x) => Object.assign(x, { reason: 'ελεύθερος υπολογιστής: πριν τη σειρά του' }))).slice(0, Math.max(free, 1) * 5); }
  // (11/12 «θέλω πάντα να μη σταματάει») «Αυτόματα, συνεχώς» and still free runners: whatever still misses something,
  //  researched ≥24 h ago, the oldest first (lib/codefind.js candidates fill)
  if (items.length < free && runningJobs + queuedJobs < slots && settings.all().aiAuto) { const seen = new Set(items.map((y) => y.k)); items = items.concat(cf.candidates(Math.max(free, 1) * 5, { fill: true }).filter((x) => !busy.has(x.k) && !seen.has(x.k))).slice(0, Math.max(free, 1) * 5); }
  if (!items.length) return;
  const per = Math.max(1, Math.min(20, Math.ceil(items.length / free)));
  // (7/12) the key of a group is its products (not the time — «codes.web:<first>:<ms>» was never the same twice, so the
  //  queue's own check of «the same work already waiting» could never apply); the busy set above still keeps a product
  //  out of a second live group
  const groupKey = (list) => 'codes.web:' + require('crypto').createHash('sha1').update(list.map((x) => x.k).sort().join(',')).digest('hex').slice(0, 20);
  for (let i = 0; i < items.length; i += per) await coord.enqueue('codes.web', webPayload(items.slice(i, i + per), { origin: 'automatic', kind: 'auto', reason: 'συνεχής έρευνα όσων μένουν' }), { dedupKey: groupKey(items.slice(i, i + per)), auto: true, priority: 0 });
}
/**
 * (1/12 «δεν προχωράει τίποτα — 21/35 κατάλογοι, μένουν 84.102 σελίδες, η έρευνα τιμών έγινε σήμερα») the catalogs of the
 * competitors read in part go on DURING the day, not once a day: each shop with pages left (not resting, not already in
 * the queue) gets its next part on a computer (≤2.500 pages / 45′, the shop's polite pace). Its offers are merged as
 * usual. o.manual: a person pressed the button (first in the queue).
 */
async function continueCatalogs(o) {
  const opt = o || {};
  if (!opt.manual && (pause.on() || closing)) return { queued: 0, why: pause.TEXT };
  if (!coordReady || !(await useWorkers())) return { queued: 0, why: 'Κανένας υπολογιστής: οι κατάλογοι διαβάζονται στον υπολογιστή.' };
  const research = require('./lib/research');
  const resting = research.shopsResting();
  const comps = market.readable();
  const cov = market.catalogCoverage(comps);
  const live = await coord.liveOf('market.shop');
  const busy = new Set(live.map((j) => String(((j.payload || {}).comp || {}).id)));
  const budget = Math.max(20, Number(settings.all().sitemapPages) || 300);
  const names = [];
  for (const p of cov.partial) {
    if (!(p.left > 0) || resting.has(String(p.id)) || busy.has(String(p.id))) continue;
    const c = comps.find((x) => String(x.id) === String(p.id));
    if (!c) continue;
    await coord.enqueue('market.shop', { comp: { id: c.id, name: c.name, url: c.url, kind: c.kind, sitemaps: c.sitemaps || [], foreign: !!c.foreign }, budget, cont: true },
      { dedupKey: `market.shop:${c.id}:cont:${Math.floor(Date.now() / 600000)}`, priority: opt.manual ? 5 : 0, auto: !opt.manual, by: opt.by || '', label: 'Κατάλογος (συνέχεια): ' + c.name });
    names.push(c.name);
  }
  return { queued: names.length, shops: names, left: cov.partial.reduce((a, x) => a + (x.left || 0), 0), why: names.length ? '' : busy.size ? 'Οι κατάλογοι διαβάζονται ήδη (στη σειρά του υπολογιστή).' : resting.size ? 'Όσοι κατάλογοι μένουν είναι σε αναμονή (μπλοκάρουν).' : 'Όλοι οι κατάλογοι είναι ολόκληροι.' };
}
async function useWorkers() { return SERVER && coordReady && (await coord.workersView()).length > 0; }
/**
 * The price research through the shared queue: one job per competitor (a shop's computer takes it; the cloud only
 * when none can). This job waits for them, shows how far they are, and marks the day done when all are in.
 */
async function distributedResearch(job, opts) {
  const o = opts || {};
  if (job.waitingOnQueue) job.waitingOnQueue(true); // the cloud may take a shop meanwhile, when no computer can
  const research = require('./lib/research');
  const undetected = market.competitors().filter((c) => c.enabled !== false && (c.kind === 'auto' || !c.kind));
  if (undetected.length) { job.progress(0, 0, 'Έλεγχος ανταγωνιστών…'); await market.detectAll(null, (c) => undetected.some((u) => u.id === c.id)); }
  const comps = market.readable();
  if (!comps.length) throw new Error('Κανένας ανταγωνιστής δεν διαβάζεται αυτόματα.');
  const prog = research.progressNote(false);
  const day = market.localDay(new Date());
  const budget = Math.max(20, Number(settings.all().sitemapPages) || 300);
  const ids = [], compOf = new Map();
  const resting = research.shopsResting();
  const rested = comps.filter((c) => resting.has(String(c.id)));
  if (rested.length) job.log('Σε αναμονή (απέτυχαν πρόσφατα, ξαναδοκιμάζονται αργότερα): ' + rested.map((c) => `${c.name} ως ${new Date(resting.get(String(c.id)).until).toLocaleDateString('el-GR')}`).join(', '));
  // (2/12 «κόλλησε στο optics-trade: διαβάζει συνεχώς και δεν αποθηκεύει») a shop whose catalog is being read right now
  // (the «συνέχεια καταλόγου») is not queued a second time: two jobs on one shop read the same pages and each wrote its
  // progress over the other's — the running one compares and merges its prices as well
  const liveShop = new Set((await coord.liveOf('market.shop')).map((j) => String(((j.payload || {}).comp || {}).id)));
  for (const c of comps) {
    if (prog.done[c.id] != null) continue; // already in today (a stop or a restart loses nothing)
    if (resting.has(String(c.id))) continue;
    if (liveShop.has(String(c.id))) { job.log(`${c.name}: διαβάζεται ήδη (συνέχεια καταλόγου) — οι τιμές του μπαίνουν από εκείνη`); continue; }
    const j = await coord.enqueue('market.shop', { comp: { id: c.id, name: c.name, url: c.url, kind: c.kind, sitemaps: c.sitemaps || [], foreign: !!c.foreign }, budget },
      { dedupKey: `market.shop:${c.id}:${day}`, priority: o.auto ? 0 : 5, auto: !!o.auto, by: o.by || '', label: 'Τιμές: ' + c.name });
    ids.push(j.id); compOf.set(j.id, String(c.id));
  }
  job.log(`${comps.length} καταστήματα· ${ids.length} μπήκαν στη σειρά για τους υπολογιστές${comps.length - ids.length ? ', ' + (comps.length - ids.length) + ' είχαν ήδη γίνει σήμερα' : ''}.`);
  const END = new Set(['completed', 'failed', 'cancelled']);
  for (;;) {
    const st = await Promise.all(ids.map((id) => coord.job(id)));
    const ended = st.filter((x) => x && END.has(x.status));
    const run = st.filter((x) => x && !END.has(x.status) && !x.queued).map((x) => `${x.label.replace(/^Τιμές: /, '')} (${x.worker || '…'})`);
    // (30/11 «δεν εμφανίζει πόσα προϊόντα μένουν») every shop compares all our products with its catalog: the products
    // compared, summed over the shops; a shop not started yet counts as the average of the known ones; the time left
    // from the pace measured since the first shop started (a few minutes of history before it is trusted)
    const known = st.filter((x) => x && Number(x.total) > 0);
    const avg = known.length ? known.reduce((a, x) => a + Number(x.total), 0) / known.length : 0;
    const doneP = st.reduce((a, x) => a + (x ? (END.has(x.status) ? Number(x.total) || avg : Number(x.done) || 0) : 0), 0);
    const totalP = Math.round(st.reduce((a, x) => a + (x && Number(x.total) > 0 ? Number(x.total) : avg), 0));
    const t0 = Math.min(...st.filter((x) => x && x.startedAt).map((x) => x.startedAt), Date.now());
    const mins = (Date.now() - t0) / 60000;
    const eta = doneP > 0 && mins >= 2 && totalP > doneP ? Math.round(((totalP - doneP) / doneP) * mins) : null;
    const head = `Καταστήματα ${ended.length}/${ids.length}` + (totalP ? ` · συγκρίσεις προϊόντων ${Math.round(doneP).toLocaleString('el-GR')}/${totalP.toLocaleString('el-GR')} (μένουν ${Math.max(0, totalP - Math.round(doneP)).toLocaleString('el-GR')})` : '') + (eta != null ? ` · ~${eta < 60 ? eta + ' λεπτά' : (Math.round(eta / 6) / 10).toString().replace('.', ',') + ' ώρες'} ακόμα` : mins < 2 && doneP ? ' · ο χρόνος φαίνεται σε 2′' : '');
    job.progress(totalP ? Math.round(doneP) : ended.length, totalP || ids.length, head + ' · ' + (run.length ? 'Τώρα: ' + run.slice(0, 3).join(' · ') : ended.length < ids.length ? 'Περιμένουν υπολογιστή…' : 'Ολοκλήρωση…'));
    if (job.cancelled()) { for (const id of ids) await coord.cancel(id); const m = store.read('market-meta', {}); m.pausedUntil = new Date(Date.now() + 2 * 36e5).toISOString(); store.write('market-meta', m); return { stopped: true }; }
    if (ended.length === ids.length) {
      const bad = st.filter((x) => x && x.status === 'failed');
      for (const x of bad) job.log(`${x.label}: ${x.error || 'απέτυχε'}`);
      // a failed shop rests (tomorrow, then rarer); a shop that worked is cleared
      for (const x of st) { const cid = x ? compOf.get(x.id) || '' : ''; if (!cid) continue; if (x.status === 'failed') { const r = research.shopFailed(cid, x.error); job.log(`${x.label}: ξανά από ${new Date(r.until).toLocaleDateString('el-GR')} (${r.n}η μέρα με αποτυχία)`); } else if (x.status === 'completed') research.shopOk(cid); }
      const meta = store.read('market-meta', {}); meta.errors = bad.map((x) => ({ name: x.label.replace(/^Τιμές: /, ''), error: x.error || '' })); store.write('market-meta', meta);
      break;
    }
    await new Promise((x) => setTimeout(x, 3000));
  }
  const fin = await research.finishDay();
  job.progress(1, 1, fin.complete ? `Έτοιμο: ${fin.withData.toLocaleString('el-GR')} από ${fin.compared.toLocaleString('el-GR')} προϊόντα έχουν τιμές αγοράς.` : `Ολοκληρώθηκαν ${fin.done} από ${fin.of} καταστήματα· τα υπόλοιπα στην επόμενη έρευνα.`);
  return Object.assign({ distributed: true }, fin);
}

async function handleApi(req, res, url) {
  if (starting) return send(res, 503, { error: 'Το πρόγραμμα ξεκινάει (φέρνει τα δεδομένα)… δοκίμασε σε λίγο.', starting: true, stage: bootStage(), since: Math.round((Date.now() - BOOT_AT) / 1000) }, null, { 'Retry-After': '3' });
  const q = Object.fromEntries(url.searchParams);
  const key0 = req.method + ' ' + url.pathname;
  if (url.pathname.startsWith('/api/worker/')) return handleWorker(req, res, url, q, key0);
  // the program is open somewhere (a screen asks something): the computers set to «only while the program is open» work
  if (SERVER && key0 !== 'GET /api/events' && key0 !== 'POST /api/tab/bye') lastUiAt = Date.now();
  if (key0 === 'GET /api/events') return serveEvents(req, res, url);
  if (req.method === 'GET' && url.pathname.startsWith('/api/export/')) {
    const sess = sessionOf(req, false);
    if (SERVER ? !sess : !safeEq(q.t, TOKEN)) return send(res, 403, { error: 'Απαγορεύεται.' });
    if (!SERVER && security.isLocked()) return send(res, 423, { error: 'Το πρόγραμμα είναι κλειδωμένο.', locked: true });
    const name = U.safeDecode(url.pathname.slice('/api/export/'.length));
    // a copy of all the data only for administrators (it is made only by them, too)
    if (SERVER && /^sf-kentro-antigrafo/.test(path.basename(name)) && sess.user.role !== 'admin') return send(res, 403, { error: 'Μόνο για διαχειριστές.' });
    const p = store.exportPath(path.basename(name));
    if (!fs.existsSync(p)) return send(res, 404, { error: 'Δεν βρέθηκε το αρχείο.' });
    // (23/12, B212) a correction file of before that would erase fields is not handed out again
    const bad = oldexports.erases(path.basename(p));
    if (bad.length) return send(res, 409, { error: `Παλιό αρχείο: έχει κενά κελιά που το WooCommerce θα έσβηνε (${bad.join(', ')}). Φτιάξε νέο από τις Διορθώσεις.` });
    return send(res, 200, fs.readFileSync(p), MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(p))}` });
  }
  const ctx = { ip: clientIp(req), ua: String(req.headers['user-agent'] || ''), client: String(req.headers['x-client'] || '').slice(0, 40), cookies: [],
    // the address people use for this program (for the installer of a computer)
    origin: `${String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http'}://${String(req.headers.host || '').replace(/[^\w.:-]/g, '')}` };
  ctx.setCookie = (sid) => ctx.cookies.push(sessionCookie(req, sid));
  if (SERVER) {
    ctx.local = !TRUST_PROXY && devices.isLocal(req);
    // every call needs a device that is in, and the session's own token; settings and users only for administrators
    const sid = cookieOf(req, 'sfk_sid');
    const sess = users.session(sid, req.headers['x-active'] === '1');
    if (sess) Object.assign(ctx, { sid, sessionKey: sess.key, user: sess.user, csrf: sess.csrf });
    if (!PUBLIC_ROUTES.has(key0)) {
      if (!sess) return send(res, 401, { error: 'Αυτή η συσκευή χρειάζεται άδεια από τον κύριο υπολογιστή.', login: true });
      // (login: the page asks /api/session once more and goes on — another tab of this browser may have renewed the session)
      if (!safeEq(req.headers['x-sfk'], sess.csrf)) return send(res, 403, { error: 'Απαγορεύεται.', login: true });
      if (ADMIN_ROUTES.has(key0) && sess.user.role !== 'admin') return send(res, 403, { error: 'Μόνο για διαχειριστές.' });
    }
  } else {
    if (!safeEq(req.headers['x-sfk'], TOKEN)) return send(res, 403, { error: 'Απαγορεύεται.' });
    // the lock is enforced here, for every call: without the PIN nothing can be read or changed
    if (security.isLocked() && !OPEN_WHEN_LOCKED.has(key0)) return send(res, 423, { error: 'Το πρόγραμμα είναι κλειδωμένο. Βάλε το PIN.', locked: true });
    if (req.headers['x-active'] === '1') security.touch();
  }
  // (14/12) a tab says «here» every 20″ / «gone» when it closes (lib/appclose.js screens): nothing else is done here
  if (key0 === 'GET /api/tab' || key0 === 'POST /api/tab/bye') {
    const ok = require('./lib/appclose').tabSay(tabs, q.id, LOOPBACK.test(ctx.ip), key0 !== 'GET /api/tab');
    return send(res, 200, { ok });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/jobs/') && url.pathname.length > 10) {
    const id = url.pathname.slice(10);
    const j = jobs.get(id) || (coordReady && id.startsWith('q') ? await coord.job(id) : null);
    return j ? send(res, 200, j) : send(res, 404, { error: 'Η εργασία δεν υπάρχει πια.' });
  }
  const fn = routes[key0];
  if (!fn) return send(res, 404, { error: 'Άγνωστη λειτουργία.' });
  try { require('./lib/localapp').touch(req.method, key0); } catch (_) { /* a clock only */ }
  let done = () => {};
  const rid = crypto.randomBytes(4).toString('hex'); // the request's id: an error on the screen and in the log share it
  const cpu0 = process.cpuUsage();
  const t0 = Date.now();
  let waitMs = 0;
  const timing = () => { const c = process.cpuUsage(cpu0); return { 'Server-Timing': `cpu;dur=${((c.user + c.system) / 1000).toFixed(1)}, ready;dur=${waitMs}, total;dur=${Date.now() - t0}` }; };
  try {
    // the data of the screens is loaded once at start, in the background: the first requests wait for it (seconds)
    if (!NO_DATA.test(url.pathname)) { await engine.ready(); waitMs = Date.now() - t0; }
    // (counted only now: a request waiting for that work must not slow the very work it waits for)
    done = bg.request(); // the background work steps aside while somebody waits for an answer
    // before login only small bodies are read
    // bodies: small before login; a few MB for everything else; files (copies, CSV, supplier lists) up to 60 MB
    const limit = SERVER && !ctx.user ? 64 * 1024 : BIG_BODY.has(key0) ? 60 * 1024 * 1024 : 4 * 1024 * 1024;
    const body = req.method === 'POST' ? await readBody(req, limit) : {};
    // (9/12) what a screen asks for is a person's: it runs also while paused (lib/pause.js)
    const out = await reqCtx.run({ client: ctx.client }, () => pause.as(true, () => fn(req.method === 'GET' ? q : body, q, ctx, null)));
    // (8/12) a preview (dry) changes nothing: not in the log of actions
    if (AUDITED[key0] && !(body && body.dry === true)) audit.record(ctx.user ? ctx.user.name : (SERVER ? '' : 'αυτός ο υπολογιστής'), AUDITED[key0], '', audit.summary(body)).catch(() => {});
    send(res, 200, out === undefined ? { ok: true } : out, null, Object.assign(timing(), ctx.cookies.length ? { 'Set-Cookie': ctx.cookies } : null));
  } catch (e) {
    // an error of the program (not a message for the person): into the log with the request's id, said on the screen
    if (!(e && (e.status || e.network)) && !/^[Α-Ωα-ωΆ-ώ]/.test(String(e && e.message))) {
      console.error('[api]', rid, key0, e);
      events.record({ severity: 'error', service: 'server', code: 'API_ERROR', message: `${key0}: ${e && e.message ? e.message : e}`, rid, detail: e && e.stack ? String(e.stack).split('\n').slice(1, 4).join(' | ') : '' });
      return send(res, 400, { error: (e && e.message ? e.message : String(e)) + ` (κωδικός σφάλματος ${rid})`, rid }, null, Object.assign({ 'X-Request-Id': rid }, ctx.cookies.length ? { 'Set-Cookie': ctx.cookies } : null));
    }
    send(res, e && (e.status === 409 || e.status === 429) ? e.status : 400, { error: e && e.message ? e.message : String(e) }, null, ctx.cookies.length ? { 'Set-Cookie': ctx.cookies } : null);
  } finally { done(); try { require('./lib/reqtime').record(key0, Date.now() - t0, waitMs); } catch (_) { /* a clock only */ } }
}
/** The addresses a device should remember to find the program again: the fixed one (named tunnel), the cloud's door,
 *  the PC's link of this start. */
function knownAddrs() {
  const out = {};
  try { const la = require('./lib/localapp'); const v = la.view(); if (v.phone) out.pc = v.phone; if (la.fixedLink()) out.fixed = la.fixedLink(); } catch (_) { /* not on the PC */ }
  return out;
}
/** (31/12) Where another computer finds this program: the fixed address, this start's link, the shop's own network. */
function pcAddrs() { const k = knownAddrs(); return [...new Set([k.fixed, k.pc, ...connectUrls().map((x) => x.url.replace(/\/$/, ''))].filter(Boolean))].slice(0, 8); }
// what never needs the products in memory (sign-in, settings, jobs, phones)
const NO_DATA = /^\/api\/(conn-report|session|device|devices|state|jobs|connect|qr|lock|unlock|security|settings$|events|cloud)/;

/** (31/12) Which screens are served now: the version and a fingerprint of the files of public/. A page that is open with
 *  other screens refreshes itself (core.js newVersion). Read again after new screens were put in place. */
let uiRevNow = '';
function uiRev() {
  if (uiRevNow) return uiRevNow;
  const h = crypto.createHash('sha1');
  try { for (const d of ['', 'js']) for (const f of fs.readdirSync(path.join(PUBLIC, d)).sort()) if (/\.(js|css|html)$/.test(f)) h.update(f).update(fs.readFileSync(path.join(PUBLIC, d, f))); } catch (_) { /* the version alone */ }
  return (uiRevNow = VERSION + '-' + h.digest('hex').slice(0, 10));
}
function serveStatic(req, res, url) {
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  p = path.normalize(p).replace(/^([/\\])+/, '');
  const file = path.join(PUBLIC, p);
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'no', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    const ext = path.extname(file);
    if (ext === '.html') {
      // server mode: the page carries the token of the logged-in session (none before login)
      const sess = SERVER ? sessionOf(req, false) : null;
      data = Buffer.from(String(data).replace('__SFK_TOKEN__', SERVER ? (sess ? sess.csrf : '') : TOKEN).replace('__SFK_VERSION__', uiRev()).replace('__SFK_MODE__', MODE));
    }
    send(res, 200, data, MIME[ext] || 'application/octet-stream', ext === '.woff2' ? { 'Cache-Control': 'max-age=31536000' } : { 'Content-Security-Policy': "default-src 'self'; img-src * data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https://*.trycloudflare.com https://*.specialforces.gr https://*.stratiotikaeidi.gr; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
  });
}

const BOOT_AT = Date.now();
function bootStage() {
  if (starting) { let r = null; try { r = require('./lib/pgsave').status().restoring; } catch (_) { r = null; } return 'φέρνει τα δεδομένα από τη βάση' + (r && r.of ? ` (${r.done} / ${r.of} αρχεία· μόνο όσα άλλαξαν)` : ''); }
  try { const e = engine.status(); if (!e.ready) return 'ετοιμάζει τις οθόνες' + (e.step ? ' (' + e.step + ')' : ''); } catch (_) { /* not yet */ }
  return '';
}
function sendHealth(req, res, pth) {
  const h = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  const stage = bootStage();
  const ready = !stage;
  const out = { app: 'sf-kentro', ok: true, ready, starting: !ready, stage, up: Math.round(process.uptime()), version: VERSION };
  if (pth === '/readyz' && !ready) return send(res, 503, out, null, Object.assign({ 'Retry-After': '3' }, h));
  return send(res, 200, out, null, h);
}
/**
 * (23/12) Every request gets an answer. A request that makes no sense («//», a broken cookie — sent all day by the robots
 * that try every public address) threw outside any handler: the browser waited in silence until its own time ran out.
 */
const server = http.createServer((req, res) => {
  const failed = (e) => {
    const bad = e instanceof URIError || (e && e.code === 'ERR_INVALID_URL');
    if (!bad) { console.error('request ' + req.method + ' ' + String(req.url || '').split('?')[0].slice(0, 120) + ':', e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e); try { events.record({ severity: 'error', service: 'server', code: 'REQUEST_FAILED', message: `${req.method} ${String(req.url || '').split('?')[0].slice(0, 80)}: ${e && e.message}` }); } catch (_) { /* the answer matters more */ } }
    try { if (!res.headersSent) send(res, bad ? 400 : 500, { error: bad ? 'Η διεύθυνση δεν στέκει.' : 'Κάτι δεν πήγε καλά: ' + (e && e.message) }); else res.end(); } catch (_) { try { res.destroy(); } catch (_e) { /* closed */ } }
  };
  try { const r = onRequest(req, res); if (r && typeof r.catch === 'function') r.catch(failed); } catch (e) { failed(e); }
});
function onRequest(req, res) {
  const host = String(req.headers.host || '').toLowerCase();
  // (30/11) the two small, public checks a screen on ANOTHER address may ask (CORS: no cookie, no data of the shop):
  //   /healthz — «the program answers here» (alive; on the cloud's door: the PC's link and how fresh it is)
  //   /readyz  — «it can take commands now» (data loaded, screens prepared) · 503 + the stage while it starts
  if (req.method === 'GET' || req.method === 'HEAD') {
    const pth = String(req.url || '').split('?')[0];
    if (pth === '/healthz' || pth === '/readyz') return sendHealth(req, res, pth);
  }
  if (SERVER) {
    if (ALLOWED_HOSTS.length && !ALLOWED_HOSTS.includes(host.replace(/:\d+$/, '')) && !LOCAL_HOST.test(host)) return send(res, 403, 'Forbidden', 'text/plain');
    // requests from web pages of other sites are refused (protection against cross-site requests)
    const origin = req.headers.origin;
    if (origin) { let oh = ''; try { oh = new URL(origin).host.toLowerCase(); } catch (_) { /* bad origin */ } if (oh !== host && !(PLATFORM_HOST && oh === PLATFORM_HOST)) return send(res, 403, 'Forbidden', 'text/plain'); }
    if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  } else {
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return send(res, 403, 'Forbidden', 'text/plain');
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return send(res, 403, 'Forbidden', 'text/plain');
  }
  const url = new URL(String(req.url || '/').replace(/^\/{2,}/, '/'), 'http://127.0.0.1');
  // (31/12) on the other computer: this address + /pc gives the file that connects it (only addresses that are really ours)
  if (SERVER && url.pathname === '/pc') {
    const mine = pcAddrs().find((x) => x.replace(/^https?:\/\//, '') === host);
    if (!mine) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, require('./lib/installer').cmdText({ servers: [mine, ...pcAddrs().filter((x) => x !== mine && x.startsWith('https:'))], zip: workerZip() }), 'application/octet-stream', { 'Content-Disposition': 'attachment; filename="SF-Kentro-Ypologistis.cmd"' });
  }
  if (url.pathname === '/ping') { const e = engine.status(); return send(res, 200, { app: 'sf-kentro', version: VERSION, sha: build.sha.slice(0, 12), local: require('./lib/localapp').view().current, branch: build.branch, workerRev: WORKER_REV, up: Math.round(process.uptime()), starting, ready: e.ready, busy: e.busy, step: e.step || '', buildMs: e.buildMs || 0, bootMs: e.bootMs, mem: Math.round(process.memoryUsage().rss / 1048576), heap: Math.round(process.memoryUsage().heapUsed / 1048576), ext: Math.round(process.memoryUsage().external / 1048576), lag: lagMax(), store: (() => { const c = cloudsave.status(); return !c.enabled ? 'disk' : c.where === 'βάση δεδομένων' ? (c.error ? 'db-error' : c.loadedAt ? 'db' : 'db-starting') : 'github'; })() }); }
  if (url.pathname.startsWith('/r/')) return serveReport(req, res, url);
  if (url.pathname.startsWith('/api/')) { uiSeen = true; return handleApi(req, res, url); }
  if (url.pathname === '/') uiSeen = true;
  return serveStatic(req, res, url);
}

function listen(p, tries) {
  server.once('error', async (e) => {
    if (e.code === 'EADDRINUSE') {
      // Already running? Then just open the window and leave.
      try {
        const r = await fetch(`http://127.0.0.1:${p}/ping`);
        const j = await r.json();
        if (j.app === 'sf-kentro') { console.log('SF Kentro is already running. Opening the window...'); openApp(`http://127.0.0.1:${p}/`); setTimeout(() => process.exit(0), 4000); return; }
      } catch (_) { /* some other program */ }
      if (tries > 0) return listen(p + 1, tries - 1);
    }
    fatal(new Error('Cannot listen on port ' + p + ': ' + e.message));
  });
  server.listen(p, BIND, () => {
    port = p;
    const url = `http://127.0.0.1:${p}/`;
    console.log('');
    console.log('  SF Kentro ' + VERSION + (SERVER ? ' — server mode (shared by every PC)' : ''));
    console.log('  Running at ' + url + (SERVER ? '  (listening on ' + BIND + ':' + p + ')' : ''));
    console.log('  Data folder: ' + store.dir());
    if (SERVER) return cloudData().then(() => {
      users.person('admin'); // (the owner exists from the first start: nothing to type)
      const others = connectUrls();
      if (others.length) { console.log(''); console.log('  Phones and other PCs / Κινητά και άλλοι υπολογιστές:'); for (const u of others) console.log('    ' + u.url + (u.kind === 'lan' ? '   (shop Wi-Fi / Wi-Fi του μαγαζιού)' : '')); console.log('  (QR codes: Settings → Phone / Ρυθμίσεις → Κινητό)'); }
      console.log('');
      // a shop PC started with SF-Kentro-Server.cmd is also a working PC: open the program on it
      if (process.platform === 'win32' && !process.env.SFK_NO_OPEN) openDefault(url);
      return afterStart();
    }).catch(fatal);
    console.log('  Keep this window open while you work. Close it to exit.');
    console.log('  If no window appears, open this address in your browser: ' + url);
    console.log('');
    openApp(url);
    // If no window connects (Edge blocked, missing, etc.), open the default browser instead.
    if (!process.env.SFK_NO_OPEN) setTimeout(() => {
      if (uiSeen) return;
      console.log('  The app window did not open. Opening your default browser at ' + url);
      openDefault(url);
    }, 15000).unref();
    afterStart();
  });
}

const STARTED_AT = Date.now();
let lastUiAt = 0;
// (14/12) the open tabs, from what each one says (lib/appclose.js tabSay/screens)
const tabs = new Map();
let screensWas = null;
/** Which screens are open now; when the PC's own tab went away but another screen keeps the program open, it is said once. */
function screensNow() {
  const AC = require('./lib/appclose');
  const s = AC.screens(tabs, [...streams].map((st) => ({ client: st.client, alive: alive(st), local: st.local })), Date.now());
  if (screensWas && screensWas.local > 0 && s.local === 0 && (s.remote || s.old)) {
    const why = [s.remote ? `${s.remote} οθόνη από άλλη συσκευή (κινητό ή άλλος υπολογιστής)` : '', s.old ? `${s.old} οθόνη με παλιά έκδοση της σελίδας` : ''].filter(Boolean).join(' και ');
    events.record({ severity: 'info', service: 'server', code: 'LOCAL_TAB_KEPT', message: `Η καρτέλα στον υπολογιστή έκλεισε, αλλά το πρόγραμμα μένει ανοιχτό: υπάρχει ακόμη ${why}. Κλείνει 1′ αφού κλείσει κι αυτή.` });
  }
  screensWas = s;
  return s;
}
// the newest worker (app/worker.js REV): an older one on a computer is said so in Ρυθμίσεις → Υπολογιστές
const WORKER_REV = require('./lib/workerrev');
// The worker's folder: the zip of exactly the source branch this PC runs.
function workerZip() {
  const slug = /^[\w.-]+\/[\w.-]+$/.test(process.env.SFK_SOURCE_REPO || '') ? process.env.SFK_SOURCE_REPO : 'alexdimaras/Sf-Kentriko';
  const branch = /^[\w./-]+$/.test(process.env.SFK_SOURCE_BRANCH || '') ? process.env.SFK_SOURCE_BRANCH : 'local-first-no-render';
  return `https://github.com/${slug}/archive/refs/heads/${branch}.zip`;
}
/**
 * Is the program open somewhere? A screen asked something in the last 5 minutes, or a signed-in screen keeps its live
 * connection open (a tab in the background, a screen left on overnight: browsers slow down its timers, the live
 * connection stays). Seen 24/11: with 2 minutes and no count of the live connection, an idle open screen switched the
 * computer off every few minutes, its 12 jobs were cut in the middle and failed (LEASE_EXPIRED ×12).
 */
const UI_GRACE_MS = Number(process.env.SFK_UI_GRACE_MS) || 5 * 60000;
function uiOpen() { return Date.now() - lastUiAt < UI_GRACE_MS || [...streams].some((st) => st.sid && alive(st)); }
/** Should this computer TAKE work now? 'off' (the default: a new computer uses nothing until it is switched on) · 'app': while the program is open · 'always'. */
function workerActive(w) { if (pause.on() || closing) return false; const m = (w && w.mode) || 'off'; return m === 'off' ? false : m === 'app' ? uiOpen() : true; }
// which change of the code runs here: the commit, title and date from GitHub (public)
const build = { version: VERSION, sha: String(process.env.SFK_GIT_COMMIT || '').slice(0, 40), branch: process.env.SFK_SOURCE_BRANCH || 'local-first-no-render', startedAt: new Date(STARTED_AT).toISOString(), message: '', committedAt: '' };
function buildInfo() { return Object.assign({}, build, { url: build.sha ? 'https://github.com/alexdimaras/Sf-Kentriko/commit/' + build.sha : '' }); }
if (build.sha) {
  setTimeout(() => {
    fetch('https://api.github.com/repos/alexdimaras/Sf-Kentriko/commits/' + build.sha, { headers: { 'User-Agent': 'sf-kentro', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.commit) { build.message = String(j.commit.message || '').split('\n')[0].slice(0, 300); build.committedAt = j.commit.committer && j.commit.committer.date || ''; } }).catch(() => {});
  }, 5000).unref();
}
// how long the program could not answer, at worst, in the last minute (a small cloud machine shows its limits here)
const lags = [];
let lagAt = Date.now();
require('./lib/perfstats').startLoop();
// (31/12, B229) on the shop's PC the model's own program (llama-server) runs «above normal» and, with the runners, took the
// processor from the program that answers the screens: the same priority as the model (one thread; the runners stay below)
if (process.platform === 'win32' && process.env.SFK_LOCAL === '1') { try { require('os').setPriority(0, require('os').constants.priority.PRIORITY_ABOVE_NORMAL); } catch (_) { /* not allowed: as before */ } }
setInterval(() => { const now = Date.now(); lags.push([now, Math.max(0, now - lagAt - 500)]); lagAt = now; while (lags.length && now - lags[0][0] > 60000) lags.shift(); }, 500).unref();
function lagMax() { let m = 0; for (const [, v] of lags) if (v > m) m = v; return m; }

/**
 * A long job that changes what the screens show (research, sources): nothing is built again while it runs, and the
 * fixes are built ONCE at its end — two builds at the same time took the small cloud machine over its 512 MB.
 */
async function heldWhile(fn) {
  engine.hold();
  try { return await fn(); } finally { engine.release(); }
}

// (14/12 «να θυμάται για όλα … και συνεχίζει») the long works that were left when the program closed: how each one is
//  started again (lib/resume.js). Only these routes may be started again by themselves.
const RESUME_ROUTES = new Set(['POST /api/fixes/find', 'POST /api/supplierfind/run']);
function resumeSetup() {
  const RS = require('./lib/resume');
  RS.setHolding(() => !!closing || pause.on());
  RS.register('brands', (a, rec) => startBrandChecks(((a && a.names) || []).filter(Boolean), (a && a.title) || 'Διασταύρωση μαρκών', { auto: !!(rec && rec.auto), done: a && a.done }));
  RS.register('route', (a) => {
    if (!a || !RESUME_ROUTES.has(a.route) || !routes[a.route]) return { error: true, text: 'άγνωστη εργασία' };
    const r = routes[a.route](Object.assign({}, a.body), {}, { user: null, resumed: true });
    return { text: 'ξεκίνησε ξανά' + (r && r.label ? ': ' + r.label : '') };
  });
  RS.register('ai', (a) => require('./lib/aishift').resumeAll(a));
}
function resumeNow(why) {
  if (closing || pause.on()) return [];
  let out = [];
  try { out = require('./lib/resume').restoreAll(); } catch (e) { console.error('resume:', e.message); return []; }
  const J = require('./lib/journal');
  for (const r of out) J.line('program', `Συνέχεια (${why}): ${r.label || r.kind} — ${r.text || (r.ok ? 'ξεκίνησε ξανά' : 'δεν ξεκίνησε')}`);
  if (out.length) events.record({ severity: 'info', service: 'server', code: 'RESUME_WORK', message: `Συνέχεια μετά ${why}: ${out.map((r) => (r.label || r.kind) + ' — ' + (r.text || '')).join(' · ').slice(0, 400)}` });
  return out;
}

let queueSafe = null; // (the queue that goes on without the database, lib/coord-safe.js)
function afterStart() {
  cloudsave.start();
  resumeSetup();
  try { require('./lib/journal').line('program', `Το πρόγραμμα άνοιξε (έκδοση ${VERSION}${build.sha ? ' · ' + build.sha.slice(0, 7) : ''})`, { count: 'program.start' }); } catch (_) { /* fine */ }
  // (14/12 owner «όταν κλείνει το ταμπ να κλείνουν τα πάντα», D-14e) the program from the «SF Kentro» icon closes by itself
  //  1 minute after its last screen went away — server, this PC's workers, Ollama; at its next start Ollama comes back
  if (process.env.SFK_LOCAL === '1' && process.env.SFK_CLOSE_WITH_TAB !== '0') {
    const AC = require('./lib/appclose');
    try { if (AC.startOllama()) console.log('Ollama: ξεκίνησε ξανά (το είχε σταματήσει το πρόγραμμα στο κλείσιμο)'); } catch (_) { /* by hand */ }
    AC.tabWatch({
      // (14/12 «όταν κλείνω το ταμπ δεν κλείνουν όλα») what each tab says, not a live connection the phone's link may keep
      open: () => !!closing || screensNow().open || Date.now() - lastUiAt < 20000,
      close: (why) => { events.record({ severity: 'info', service: 'server', code: 'LOCAL_STOP_TAB', message: `Τερματισμός: ${why} (1′ χωρίς καμία οθόνη) — κλείνουν server, workers και Ollama.` }); closeSoon(0, why); },
    });
  }
  // (14/12 «να μη μπλοκάρει τίποτα», measured on the real catalogs: the brands found 1,8″, the new subcategories 1–3,5″ —
  //  made inside a person's first click, and every other answer, every computer's report, waited for them) made once in
  //  the quiet after the start, one at a time with a pause between; the screens then answer from the kept result
  setTimeout(async () => {
    const steps = [async () => { await require('./lib/brands').discoverAsync(); require('./lib/brands').discoverView(); }, () => require('./lib/catstructure').newCategories('sf'), () => require('./lib/catstructure').newCategories('st')];
    for (const f of steps) { if (closing) return; try { await engine.ready(); await f(); } catch (_) { /* the screen makes it */ } await sleep(3000); }
  }, Number(process.env.SFK_WARM_MS) || 90000).unref();
  // the shared queue: in the database when there is one, else in the data folder
  (async () => {
    const file = require('./lib/coord-store').fileBackend();
    if (process.env.SFK_DATABASE_URL && cloudsave.poolNow) {
      // (25/12, B218) the database when it answers; when it does not, this PC goes on by itself and returns to it alone
      queueSafe = require('./lib/coord-safe').create({ file, poolNow: () => cloudsave.poolNow(), make: (p) => require('./lib/db').coordBackend(p), tell: (severity, code, message) => { console.error('queue:', message); events.record({ severity, service: 'db', code, message }); } });
      await queueSafe.start();
      coord.use(queueSafe);
      audit.usePool(() => (queueSafe.status().mode === 'database' ? cloudsave.poolNow() : null));
      setInterval(() => { queueSafe.tryBack().catch(() => {}); }, Number(process.env.SFK_DB_BACK_MS) || 30000).unref();
    } else coord.use(file);
    jobtypes.register();
    // what the cloud itself was doing when it stopped goes back to the queue now (not after an hour)
    try { const n = await coord.recoverCloud(); if (n) console.log(`queue: ${n} εργασίες του cloud ξανά στη σειρά μετά την επανεκκίνηση`); } catch (e) { console.error('queue recover:', e.message); }
    coord.setActiveCheck(workerActive); // a stopped computer never keeps work from the cloud
    // a job whose «still working» is late, while its computer reports (every 3 s) that a runner of it still has it
    // («no runner has it» is said only from a report made well AFTER the job was handed out: a report from before the
    // runner got it says nothing about it)
    coord.setAliveCheck((j) => { const l = workerLoad.get(j.workerId); if (!l || !l.held || Date.now() - l.at > 20000) return null; if (l.held.some((x) => x.id === j.id && (!x.attempt || x.attempt === j.attempts))) return true; return l.at > new Date(j.startedAt || 0).getTime() + 6000 ? false : null; });
    // (31/12, B226) blocked for ≥8 of the last 60 seconds: the silence of a computer is then ours, not its own
    coord.setChokedCheck(() => lags.reduce((n, [, v]) => n + v, 0) >= 8000);
    coordReady = true;
    // (31/12) the worker of this very computer: there by itself, connected again if the program lost it (lib/localworker.js)
    setTimeout(() => {
      const la = require('./lib/localapp');
      require('./lib/localworker').ensure({ home: la.HOME, port, coord, text: la.workerStartupText })
        .then((r) => { if (r === 'made') { events.record({ severity: 'info', service: 'worker', code: 'LOCAL_WORKER', message: 'Αυτός ο υπολογιστής συνδέθηκε μόνος του για τις έρευνες.' }); feedSoon(); } })
        .catch((e) => events.record({ severity: 'warn', service: 'worker', code: 'LOCAL_WORKER_FAILED', message: 'Αυτός ο υπολογιστής δεν συνδέθηκε μόνος του για τις έρευνες: ' + e.message }));
    }, 4000).unref();
    // (14/12) what was left when the program closed goes on — once the screens' data is ready and the first rush is over
    engine.ready().then(() => setTimeout(() => resumeNow('το άνοιγμα'), Number(process.env.SFK_RESUME_MS) || 45000).unref()).catch(() => {});
    // (14/12) «Αυτόματα, συνεχώς» on by default: never chosen by the owner yet (no aiAuto in the stored settings) → every
    //  computer «στο φουλ» once, as the switch does; a choice made with the switch is never changed
    if ((store.read('settings', {}) || {}).aiAuto === undefined) {
      setTimeout(async () => { try { for (const w of (await coord.workersView()).filter((x) => !x.revoked)) await coord.setWhen(w.id, Object.assign({}, w.when, { full: true })); settings.save({ aiAuto: true }); } catch (e) { console.error('auto default:', e.message); } }, 60000).unref();
    }
    setInterval(() => { coord.sweep().catch((e) => console.error('queue:', e.message)); }, 15000).unref();
    // the cloud takes a waiting job only when no computer of the shops can (one at a time, in this program)
    if (SERVER) setInterval(() => { coord.cloudTick({ canRun: () => !jobs.heavyWorking() }).catch((e) => console.error('queue (cloud):', e.message)); }, 10000).unref();
    // While a shop's computer that can search is switched on, the research on the internet never stops: a group of 20
    // products for each of its runners and two more waiting, fed again as they are taken (like a clock, not once a day).
    if (SERVER) setInterval(() => { feedWebResearch().catch((e) => console.error('internet research:', e.message)); }, Number(process.env.SFK_FEED_MS) || 30000).unref();
  })().catch((e) => console.error('queue start:', e.message));
  jobs.setHeavyLimit(SMALL ? 1 : 2);
  catalog.closeOpenReads(); // a reading that was running when the program stopped did not finish: say so
  // everything the screens need is loaded (or calculated) now, in the background, in slices
  const t0 = Date.now();
  engine.start().then(() => console.log(`Ready: the screens' data prepared in ${Math.round((Date.now() - t0) / 1000)} s.`));
  engine.ready().then(() => oldexports.scan()).then((l) => { if (l.length) console.log(`Old correction files that would erase fields: ${l.length}`); }).catch((e) => console.error('old files:', e.message));
  // the photos of the photo proposals, fingerprinted in the background (the same picture under another name: lib/photohash.js)
  if (process.env.SFK_PHOTO_HASH !== '0') engine.ready().then(() => require('./lib/photohash').start()).catch(() => {});
  try {
    require('./lib/localapp').start({ enabled: () => settings.all().localAutoUpdate !== false,
      update: (why) => { events.record({ severity: 'info', service: 'server', code: 'LOCAL_AUTO_UPDATE', message: 'Αυτόματη ενημέρωση του προγράμματος: ' + why }); closeSoon(4, 'ενημέρωση'); }, hot: hotWays() });
  } catch (_) { /* never stops the program */ }
  // (the PC is the program: its phone link to the database, for the cloud's fixed door)
  // (30/11) the phone's link watched end to end (PC → Cloudflare → PC) and brought back by itself (lib/tunnel.js)
  try { if (require('./lib/localapp').canRestart()) require('./lib/tunnel').start(port); } catch (_) { /* never stops the program */ }
  // SearXNG on the shop's PC (Windows, the program on the PC only): set up by itself once, started with the program
  engine.ready().then(() => { try { require('./lib/searxng').start(); } catch (_) { /* said in Σύστημα */ } }).catch(() => {});
  process.on('exit', () => { try { require('./lib/searxng').stop(); } catch (_) { /* nothing running */ } });
  engine.onChange(() => { for (const st of [...streams]) if (alive(st)) sse(st.res, { keys: ['derived-meta'] }); });
  // the daily copy of the data — not on a free cloud host: its disk is erased at every restart, the copy that counts
  // is the one in the private GitHub repository (and compressing 60 MB there would take all the processor for a minute)
  // (29/11 master §15) after the daily copy: is it really readable? Opened and read whole once (a light restore drill)
  // (30/11) a copy that fails is SAID (Συμβάντα + Υγεία), not only written in the log nobody reads
  engine.ready().then(dailyCopy);
  if (!SERVER) { heartbeat(); setInterval(heartbeat, 60 * 1000).unref(); process.on('exit', () => { try { fs.unlinkSync(instanceFile()); } catch (_) { /* gone */ } }); }
  setInterval(dailyCopy, 3600 * 1000).unref();
  events.setRev(build.sha ? build.sha.slice(0, 7) : VERSION);
  setInterval(() => { try { events.flush(); } catch (e) { console.error('events:', e.message); } }, 60 * 1000).unref();
  // the real checks of the data every 15 minutes (so «Σύστημα» is never green only because nothing was checked)
  if (SERVER) { setTimeout(() => healthProbe().catch(() => {}), 20 * 1000).unref(); setInterval(() => { healthProbe().then(() => require('./lib/repair').auto(repairDeps())).catch((e) => console.error('health:', e.message)); }, 15 * 60000).unref(); }
  // the AI's silent second opinion on the matches (Ακρίβεια & εκμάθηση): every few hours, a few random ones, only when
  // the local AI is on (in the cloud it runs on the computer with the model); nothing changes on the sites
  const aiRound = () => {
    if (!(settings.all().localAI || {}).enabled || jobs.heavyWorking()) return;
    // (the computer with the AI says someone works on it, and it is not night: later — 29/11)
    if ([...workerLoad.values()].some((l) => Date.now() - l.at < 60000 && l.presence && l.presence.aiAllowed === false)) { events.record({ severity: 'info', service: 'ai', code: 'AI_MATCH_ROUND_SKIPPED', message: 'Έλεγχος αντιστοιχιών από το AI: αργότερα — δουλεύεις στο PC (γίνεται όταν μείνει ελεύθερο ή τη νύχτα)' }); return; }
    require('./lib/accuracy').aiRound(Number(process.env.SFK_AI_ROUND_N) || 15).then((r) => {
      if (r.judged) events.record({ severity: 'info', service: 'ai', code: 'AI_MATCH_ROUND', message: `Το AI έλεγξε ${r.judged} αντιστοιχίες (σιωπηλά)` });
      else if (r.error) events.record({ severity: 'info', service: 'ai', code: 'AI_MATCH_ROUND_SKIPPED', message: 'Έλεγχος αντιστοιχιών από το AI: όχι τώρα — ' + r.error.slice(0, 160) });
    }).catch(() => {}).then(() => photoVisionRound());
  };
  // (30/11) the AI's eyes on the photos waiting in Διορθώσεις — after the matches, under the same «when» of the computer
  // (night / idle / always); only with a model that sees (role «Όραση»: gemma3:4b); nothing changes on the sites
  const aiMayNow = () => !pause.on() && ![...workerLoad.values()].some((l) => Date.now() - l.at < 60000 && l.presence && l.presence.aiAllowed === false);
  const photoVisionRound = async () => {
    if (!(settings.all().localAI || {}).enabled || (settings.all().localAI || {}).vision === false || jobs.heavyWorking() || !aiMayNow()) return null;
    const r = await require('./lib/photocheck').visionRound(Number(process.env.SFK_VISION_ROUND_N) || 12, { allowed: aiMayNow }).catch((e) => ({ error: e.message }));
    if (r && r.looked) events.record({ severity: 'info', service: 'ai', code: 'AI_PHOTO_ROUND', message: `Το AI (όραση, ${r.model}) κοίταξε ${r.looked} φωτογραφίες· ${r.doubt} θέλουν ματιά${r.left ? ` · μένουν ${r.left}` : ''}` });
    return r;
  };
  // (1/12) the AI's shift: every 5′, whenever it may, a small batch of the first work that has something (photos →
  // approved titles → price matches) — no more «once every 3 hours» (lib/aishift.js; the old round stays for the button)
  // (2/12) the research of the internet asks the computer's Ollama too: while it waits for an answer, the AI's own
  // batches step aside before their next question (only when the program talks to the Ollama of THIS computer — in the
  // cloud the AI's questions go through that same line of the worker, there is nothing to step aside from)
  require('./lib/aipool').setYield(() => require('./lib/localai').where() === 'local' && [...workerLoad.values()].some((l) => Date.now() - l.at < 10000 && l.ai && l.ai.waiting > 0)); // (11/12: only when research questions WAIT in the line — «busy» alone stopped the matches before EVERY question, up to 2′, all day)
  require('./lib/aishift').start({ allowed: aiMayNow, paused: () => pause.on() || !!closing, heavy: () => jobs.heavyWorking(),
    events: (x) => { events.record({ severity: 'info', service: 'ai', code: 'AI_SHIFT_' + x.kind.toUpperCase(), message: `Βάρδια AI · ${x.label}: ${x.r.did}${x.r.doubt ? ` · αμφιβολία σε ${x.r.doubt}` : ''}${x.r.left != null ? ` · μένουν ${x.r.left}` : ''}` }); try { require('./lib/journal').count('ai.' + x.kind, x.r.did || 0); } catch (_) { /* fine */ } } });
  // (said at once in Συμβάντα when the update of the computers cannot be built here)
  setTimeout(() => { const pk = updatePackCheck(); if (!pk.ok) events.record({ severity: 'error', service: 'worker', code: 'WORKER_UPDATE_PACK_BROKEN', message: 'Η ενημέρωση των υπολογιστών δεν φτιάχνεται στο cloud: ' + pk.error }); }, 30 * 1000).unref();
  // (answers «Άλλο χρώμα / μέγεθος» kept as «Όχι ίδιο» by the older version → another colour, its price evaluated)
  setTimeout(() => { try { const n = require('./lib/accuracy').migrateVariants(); if (n) events.record({ severity: 'info', service: 'server', code: 'VARIANT_ANSWERS_MOVED', message: `${n} απαντήσεις «Άλλο χρώμα / μέγεθος» μετράνε πλέον ως ένδειξη τιμής` }); } catch (e) { console.error('variant answers:', e.message); } }, 90 * 1000).unref();
  // (31/12, B232) the titles of the matches, checked without the AI: after the start, then whenever the prices changed
  {
    const titles = () => require('./lib/titlecheck').refresh().catch((e) => console.error('title check:', e.message));
    setTimeout(titles, Number(process.env.SFK_TITLES_MS) || 60 * 1000).unref(); setInterval(titles, Number(process.env.SFK_TITLES_MS) || 10 * 60000).unref();
  }
  void aiRound; // (the shift does the matches and the photos now)
  // a competitor's price written by hand stops counting at its end date, also when no research runs meanwhile
  setInterval(() => { try { if (market.manualExpired()) market.recomputeAsync().catch((e) => console.error('market recompute:', e.message)); } catch (_) { /* next hour */ } }, 3600 * 1000).unref();
  engine.ready().then(async () => {
    // after an update with new market rules (e.g. out-of-stock offers no longer count): recalculate the saved results once
    try {
      const meta = store.read('market-meta', {});
      if ((meta.logic || 0) < market.LOGIC_VERSION) { await market.recomputeAsync(); store.write('market-meta', Object.assign({}, store.read('market-meta', {}), { logic: market.LOGIC_VERSION })); }
    } catch (e) { console.error('market recompute:', e.message); }
    if (!process.env.SFK_NO_AUTOSYNC) autoSync();
  });
  // (23/12) …and every 12 hours (settings) while the program stays open, not only when it opens
  if (!process.env.SFK_NO_AUTOSYNC) setInterval(autoSync, Number(process.env.SFK_AUTOSYNC_LOOK_MS) || 5 * 60 * 1000).unref();
  // daily competitor research: the first time the program is open each day, after the products are read
  if (!process.env.SFK_NO_AUTOSYNC) {
    const tick = () => {
      try {
        if (!engine.status().ready) return;
        if (pause.on() || closing) return; // (9/12) «Παύση»: the program starts nothing by itself
        const busy = jobs.running().some((j) => j.heavy);
        if (busy) return;
        // once a week, after the daily research: look for suppliers of brands without one (for approval)
        if (!market.dailyDue()) {
          if (settings.all().marketAuto !== false && Date.now() - (tickErr.contAt || 0) > 10 * 60000) { tickErr.contAt = Date.now(); continueCatalogs({}).catch((e) => console.error('catalogs:', e.message)); }
          if (settings.all().supplierFindAuto !== false && supplierfind.weeklyDue() && catalog.load('sf').products.length) jobs.start('supplierfind', 'Μηνιαία αναζήτηση αντιπροσώπων', (job) => supplierfind.run(job, { limit: 40, auto: true, yieldTo: 'supplierfind-one' }), { heavy: true, auto: true });
          // (9/12) the health of the catalog measured by itself once a day (the understanding bar, the catalog's work)
          if (settings.all().healthAuto !== false && require('./lib/cataloghealth').due(24) && catalog.load('sf').products.length && !jobs.busy('health')) jobs.start('health', 'Υγεία καταλόγου: ημερήσια μέτρηση', async () => { const r = await require('./lib/cataloghealth').runFull(); return { at: r.at, total: r.total }; }, { auto: true });
          // (9/12) the unknown brands of the discovery, checked on the internet by themselves: 3 names every 2 hours
          // (11/12 «δεν βρίσκει πολλές») 5 names every hour (was 3 every 2 hours: ~2 weeks for a few hundred brands) — the
          //  engines keep their own pace and pauses; the searches only take their turns
          if (settings.all().brandCheckAuto !== false && Date.now() - (tickErr.brandAt || 0) > 36e5 && catalog.load('sf').products.length && !jobs.busy('brandcheck-auto')) {
            tickErr.brandAt = Date.now();
            const names = require('./lib/brandview').autoNextAll(5);
            if (names.length) startBrandChecks(names, 'Έλεγχος νέων μαρκών', { auto: true });
          }
          // (14/12) the words of the brands from their own sites (5 an hour; the AI writes them when it is on)
          if (settings.all().brandAboutAuto !== false && Date.now() - (tickErr.aboutAt || 0) > 36e5 && catalog.load('sf').products.length && !jobs.busy('brand-about') && !jobs.busy('brandcheck-auto')) {
            tickErr.aboutAt = Date.now();
            const names = require('./lib/brandabout').next(5);
            if (names.length) startBrandAbout(names, 'Οι μάρκες από τα επίσημα sites τους', { auto: true });
          }
          return;
        }
        if (!catalog.load('sf').products.length) return;
        // B2B passwords sealed with the PIN: wait for the first unlock (up to 3 hours), so the B2B prices are read too
        const sealed = pricelist.autoSources().some((x) => x.catalogMode === 'b2b' && String(x.b2bPass || '').startsWith('vault:'));
        if (sealed && !security.status().vaultOpen && Date.now() - STARTED_AT < 3 * 36e5) return;
        console.log('daily market research');
        jobs.start('market', 'Ημερήσια ενημέρωση (αντιπρόσωποι και τιμές αγοράς)', (job) => heldWhile(async () => {
          // 1. suppliers with a feed / catalog / B2B: fresh prices and costs
          for (const s of pricelist.autoSources()) {
            if (job.cancelled()) return null;
            try { const r = await pricelist.refresh(s.id, job); job.log(`${s.name}: ${r ? r.items + ' κωδικοί, ' + r.changed + ' αλλαγές τιμής' : 'διακόπηκε'}`); } catch (e) { job.log(`${s.name}: ${e.message}`); }
          }
          // 2. competitor prices for every product (on the computers of the shops when there are any)
          const res = (await useWorkers()) ? await distributedResearch(job, { auto: true }) : await market.run(null, job, { auto: true });
          // 3. missing descriptions / photos / brands: sources from the suppliers, for approval (a few pages a day)
          if (!job.cancelled()) { try { const f = await fixes.findSources(job, { maxPages: 60, viaQueue: await useWorkers() }); if (f) job.log(`Διορθώσεις: πηγές για ${f.found} προϊόντα (${f.pages} σελίδες αντιπροσώπων).`); } catch (e) { job.log('Διορθώσεις: ' + e.message); } }
          // 4. codes (SKU / EAN) of products without one, from the shops of the internet with the same product
          if (!job.cancelled()) { try { const c = await webCodes(job, { auto: true, max: 25 }); if (c && c.looked != null) job.log(`Κωδικοί από το internet: ${c.looked} προϊόντα, κάτι βρέθηκε για ${c.withCode}.`); } catch (e) { job.log('Κωδικοί από το internet: ' + e.message); } }
          return res;
        }), { heavy: true, auto: true });
      } catch (e) {
        // the same problem is written once an hour, not every minute
        const msg = e && e.message ? e.message : String(e);
        if (msg !== tickErr.msg || Date.now() - tickErr.at > 36e5) { console.error('daily research:', e && e.stack ? e.stack : msg); tickErr.msg = msg; tickErr.at = Date.now(); }
      }
    };
    const tickErr = { msg: '', at: 0 };
    setTimeout(tick, 20000).unref();
    setInterval(tick, 60 * 1000).unref();
  }
}

process.on('uncaughtException', (e) => { console.error('Error:', e && e.stack ? e.stack : e); try { events.record({ severity: 'error', service: 'server', code: 'UNCAUGHT', message: e && e.message ? e.message : String(e), detail: e && e.stack ? String(e.stack).split('\n').slice(1, 4).join(' | ') : '' }); } catch (_) { /* fine */ } });
// ---------- (9/12) one way out, at once («όταν πατάω τερματισμό να κλείνει κατευθείαν η εφαρμογή») ----------
// Before: a FULL save to the database first (every big file: 20″ and more), and the computers went on with their jobs
// until they noticed the program was gone. Now, ≤ ~4″:
//  1. the data on this PC's disk, at once (nothing of it waits for the network);
//  2. the computers hear «stop» at their next report (every 3″): they stop their workers and give their jobs back to the
//     queue — the work goes on from there at the next start; the AI and the program's own jobs stop too; SearXNG ends;
//  3. a save to the database already on its way gets ≤3″; what changed since stays on the disk and goes to the database
//     at the next start (lib/pgsave.js: «.pg-known» remembers it, restoreOnce keeps the change of this PC).
function flushLocal() {
  try { users.flush(); } catch (_) { /* ignore */ }
  try { events.flush(); } catch (_) { /* ignore */ }
  try { require('./lib/bandwidth').flush(); } catch (_) { /* a counter only */ }
  try { require('./lib/photohash').flush(); } catch (_) { /* a cache only */ }
  try { store.flushSoon(); } catch (_) { /* written at the exit too */ }
  try { coord.flush(); } catch (_) { /* (10/12) the file queue's last ≤300 ms of changes: a job finished just now is not done again */ }
}
const sleep = (ms) => new Promise((x) => setTimeout(x, ms));
/**
 * The computers that WORK now (a report in the last 6″ — they report every 3″ — with a job in hand) heard «stop» (a
 * report after `since`) → how many; waits ≤ ms. A computer already gone or doing nothing is not waited for.
 */
async function workersHeard(since, ms) {
  const want = [...workerLoad.entries()].filter(([, l]) => l && since - l.at < 6000 && ((l.busy || 0) > 0 || (l.held || []).length)).map(([id]) => id);
  if (!want.length) return 0;
  while (Date.now() - since < ms) {
    if (want.every((id) => { const l = workerLoad.get(id); return l && l.at > since; })) { await sleep(700); return want.length; } // (+ their jobs back in line)
    await sleep(150);
  }
  return want.length;
}
/** Said in Σύστημα: what the quick update does now, or how the last one went. */
function hotText() {
  const H = require('./lib/hotupdate').state;
  if (H.step && H.step !== 'κοιτάζει') return ` (${H.step})`;
  if (H.bad[H.sha]) return ` — η ${H.sha.slice(0, 7)} δεν μπήκε: ${H.bad[H.sha]}`;
  return H.error ? ` (ο τελευταίος έλεγχος δεν έγινε: ${H.error})` : '';
}
/** (31/12) What the quick update (lib/hotupdate.js) asks of the program. */
let swapTo = '';
function hotWays() {
  return {
    say: (kind, text) => events.record({ severity: kind === 'bad' ? 'error' : 'info', service: 'server', code: kind === 'bad' ? 'UPDATE_REFUSED' : 'UPDATE_IN', message: text }),
    done: (sha) => { process.env.SFK_LOCAL_SHA = sha; build.sha = sha; },
    reload: () => { uiRevNow = ''; const v = uiRev(); for (const st of streams) { try { st.res.write(`data: ${JSON.stringify({ ui: v })}\n\n`); } catch (_) { /* closed */ } } },
    restart: (sha) => { swapTo = sha; closeSoon(4, 'νέα έκδοση ' + sha.slice(0, 7)); },
    launcher: () => closeSoon(4, 'ενημέρωση'),
  };
}
/** The very end: the new version takes its place (only when it was tried), then out. */
function leave(code) {
  if (swapTo && code === 4) {
    const sha = swapTo; swapTo = '';
    const why = require('./lib/hotupdate').swap(require('./lib/localapp').HOME, sha);
    console.log(why ? `νέα έκδοση: η αλλαγή φακέλων δεν έγινε (${why}) — την παίρνει ο εκκινητής` : `νέα έκδοση ${sha.slice(0, 7)}: στη θέση της`);
  }
  process.exit(code);
}
async function closeNow(code, why) {
  if (closing) return;
  closing = Date.now();
  closingEnd = code === 0 && process.env.SFK_LOCAL === '1'; // (D-14e) the end of the program: this PC's worker ends too
  console.log(`κλείσιμο (${why}): τα δεδομένα στον δίσκο, οι υπολογιστές σταματούν, έξοδος σε λίγα δευτερόλεπτα`);
  try { const left = require('./lib/resume').list(); require('./lib/journal').line('program', `Το πρόγραμμα κλείνει (${why})${left.length ? ` · συνεχίζουν στο επόμενο άνοιγμα: ${left.map((r) => r.label || r.kind).join(', ').slice(0, 200)}` : ''}`, { count: 'program.close' }); } catch (_) { /* fine */ }
  // (10/12) the computers waiting on the line for work are answered at once («κλείνει»)
  try { coord.kick(); } catch (_) { /* no queue */ }
  flushLocal();
  // (never longer than this, whatever hangs)
  setTimeout(() => { flushLocal(); leave(code); }, Number(process.env.SFK_CLOSE_MAX_MS) || 6000).unref();
  try { require('./lib/aishift').halt(); } catch (_) { /* not started */ }
  try { jobs.stopAuto(); } catch (_) { /* fine */ }
  try { require('./lib/searxng').stop(); } catch (_) { /* not started */ }
  const waits = [workersHeard(closing, Number(process.env.SFK_CLOSE_WORKERS_MS) || 3500)];
  // the last changes go out too, side by side with the wait for the computers and never longer than ~4″: only what changed
  // (a light save, not the old full one of 20″+); what does not make it stays on this disk, marked «to be written», and
  // goes to the database at the next start (.pg-known) — nothing is lost either way
  waits.push(Promise.race([(async () => {
    const cur = cloudsave.inFlight ? cloudsave.inFlight() : null;
    if (cur) await cur.catch(() => null);
    return cloudsave.save('κλείσιμο');
  })(), sleep(Number(process.env.SFK_CLOSE_SAVE_MS) || 4000)]));
  // (the phone's link this program started itself ends with it — kept on «Ενημέρωση», the link stays the same)
  if (code === 0) { try { const T = require('./lib/tunnel'); if (T.view().own) waits.push(T.stop()); } catch (_) { /* none */ } }
  // (14/12, D-14e) «Τερματισμός» / last tab closed on the PC of the icon: the AI leaves the memory and Ollama stops too
  if (code === 0 && process.env.SFK_LOCAL === '1') { try { const L = require('./lib/localai'); waits.push(require('./lib/appclose').stopOllama(L.resolveUrl(((settings.all() || {}).localAI || {}).url))); } catch (_) { /* no Ollama */ } }
  try { await Promise.all(waits.map((p) => Promise.resolve(p).catch(() => null))); } catch (_) { /* out anyway */ }
  try { if (cloudsave.flushKnown) cloudsave.flushKnown(); } catch (_) { /* the next start reads what it can */ }
  flushLocal();
  leave(code);
}
/** After the answer of the request has gone out (the screen hears «κλείνει» at once). */
/** (9/12) «Παύση» for the screens: { on, at, by, closing, text } */
function pauseView() { const v = pause.view(); return Object.assign(v, { closing: !!closing, text: v.on ? pause.TEXT : '' }); }
// (9/12) «Παύση» pressed: what runs now stops (the program's own jobs here, the AI at its next question; the computers at
//  their next report, every 3″); «Συνέχεια»: what waited goes on — the research is fed again at once
pause.onChange((on, st) => {
  // (10/12) the computers waiting on the line hear it at once: «Παύση» answers them «paused», «Συνέχεια» gives work now
  try { coord.kick(); } catch (_) { /* no queue yet */ }
  if (on) {
    try { require('./lib/aishift').halt(); } catch (_) { /* not started */ }
    let n = 0; try { n = jobs.stopAuto(); } catch (_) { /* fine */ }
    events.record({ severity: 'info', service: 'server', code: 'PAUSE_ON', message: `Παύση${st.by ? ' (' + st.by + ')' : ''}: σταματά ό,τι κάνει το πρόγραμμα μόνο του — έρευνες στους υπολογιστές, AI, αυτόματοι έλεγχοι${n ? ` · σταμάτησαν ${n} εργασίες εδώ` : ''}. Ό,τι έτρεχε συνεχίζει με «Συνέχεια».` });
  } else {
    try { jobs.resume(); } catch (_) { /* fine */ }
    setTimeout(() => resumeNow('τη «Συνέχεια»'), 1500).unref();
    events.record({ severity: 'info', service: 'server', code: 'PAUSE_OFF', message: `Συνέχεια${st.by ? ' (' + st.by + ')' : ''}: η δουλειά ξαναρχίζει από εκεί που έμεινε.` });
    feedSoon();
  }
  // only the short answer is asked again (the heavy counts do not change with a pause): the bar says it at once
  try { pulseCache.at = 0; nowCache.at = 0; } catch (_) { /* not yet */ }
});
function closeSoon(code, why) { setTimeout(() => { closeNow(code, why).catch(() => process.exit(code)); }, 60); }
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { closeNow(0, 'σήμα ' + sig).catch(() => process.exit(0)); });
process.on('unhandledRejection', (e) => { console.error('Error:', e && e.stack ? e.stack : e); try { events.record({ severity: 'error', service: 'server', code: 'UNHANDLED_REJECTION', message: e && e.message ? e.message : String(e), detail: e && e.stack ? String(e.stack).split('\n').slice(1, 4).join(' | ') : '' }); } catch (_) { /* fine */ } });

void execFile;

// ---------- start-up with a log file and a window that stays open on errors ----------
let logFile = null;
function setupLog() {
  try {
    fs.mkdirSync(store.appConfigDir(), { recursive: true });
    logFile = path.join(store.appConfigDir(), 'log.txt');
    try { if (fs.statSync(logFile).size > 2 * 1024 * 1024) fs.renameSync(logFile, logFile + '.old'); } catch (_) { /* new file */ }
    // (7/12) at most ~2 × 10 MB while running too: a full file becomes log.txt.old (a message repeated without end —
    //  seen: 2,5 GB in a minute — never fills the disk)
    let written = 0;
    const write = (lvl, args) => {
      try {
        const line = `[${new Date().toISOString()}] ${lvl} ${args.map((a) => (a && a.stack) || (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`;
        written += line.length;
        if (written > 10 * 1024 * 1024) { written = 0; try { fs.renameSync(logFile, logFile + '.old'); } catch (_) { /* (new file) */ } }
        fs.appendFileSync(logFile, line);
      } catch (_) { /* ignore */ }
    };
    // (7/12) a window / pipe that is closed (EPIPE) is no error of the program: before, each failed write was an
    //  «uncaught» error, written to the console again → a loop that wrote gigabytes to log.txt
    for (const st of [process.stdout, process.stderr]) { try { st.on('error', () => {}); } catch (_) { /* (no stream) */ } }
    const ol = console.log.bind(console), oe = console.error.bind(console);
    console.log = (...a) => { write('INFO', a); try { ol(...a); } catch (_) { /* (closed console) */ } };
    console.error = (...a) => { write('ERROR', a); try { oe(...a); } catch (_) { /* (closed console) */ } };
  } catch (_) { /* logging is optional */ }
}
function fatal(e) {
  console.error('');
  console.error('  SF Kentro could not start / Το πρόγραμμα δεν μπόρεσε να ξεκινήσει:');
  console.error('  ' + (e && e.message ? e.message : String(e)));
  if (logFile) console.error('  Log: ' + logFile);
  console.error('  Close this window to exit.');
  setTimeout(() => process.exit(1), 10 * 60 * 1000);
}
let uiSeen = false;
function main() {
  setupLog();
  console.log('Starting SF Kentro ' + VERSION + ' on ' + process.platform + ' ' + process.arch + ', node ' + process.version);
  try { store.init(); } catch (e) { return fatal(e); }
  listen(PORT0, 5);
}
/**
 * Free cloud host: the data saved in the private GitHub repository is read right after the program opens its door.
 * Until it is back nothing is answered from the (empty) disk: the screens say "starting" and try again by themselves.
 */
let starting = cloudsave.status().enabled;
function cloudData() {
  if (!cloudsave.status().enabled) return Promise.resolve();
  return cloudsave.restore().then((r) => console.log(r && r.first ? 'Cloud data: first start (nothing saved yet).' : `Cloud data: ${r ? r.files : 0} files restored${r && r.ms ? ' in ' + Math.round(r.ms / 1000) + ' s' : ''}.`))
    .catch((e) => console.error('Cloud data could not be read:', e.message)).finally(() => { starting = false; });
}
main();
