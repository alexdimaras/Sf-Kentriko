'use strict';
// SF Κέντρο — the worker of a shop's computer.
// It does the heavy work the cloud program hands it (today: the price research, one competitor at a time) and sends
// back the result. It never decides which data is right and never holds the database password: it only talks to the
// cloud program, with its own token (given once, with a pairing code from Settings → Υπολογιστές).
//
//   node worker.js join <address> [<address>…] once: asks to come in, a person presses «Ναι» on the main computer (31/12)
//   node worker.js pair <address> <code>    once, with a code: e.g. node worker.js pair https://kentro.specialforces.gr ABCD-2345
//   node worker.js                           works (in the background: low priority, steps aside on battery)
//   node worker.js status [--all]            what it is (and, with --all, what it tells the cloud)
//   node worker.js ai-test [model]           the AI (Ollama) of this computer, step by step, with a real answer
//   node worker.js measure [N]               the internet research measured here, on N real products (report + summary to the program)
//   node worker.js ollama <address|default>  where this computer's Ollama is (another PC of the shop, if needed)
//
// On Windows: SF-Kentro-Worker.cmd does the pairing and starts it with Windows, hidden, at low priority.
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const BOOT = Date.now(); // when this worker started (the cloud gives back at once what an older process of it held)
const ACTS = 14; // the last steps of a job shown live (Σύστημα → τι κάνει τώρα)

const VERSION = require('./package.json').version;
// its own small folder: settings, the token (protected by Windows), the competitor catalogs it read last
const HOME = process.env.SFK_WORKER_HOME || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'SF-Kentro-Worker');
process.env.SFK_DATA = process.env.SFK_DATA || path.join(HOME, 'data');
process.env.APPDATA = process.env.APPDATA || path.join(os.homedir(), '.config');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
const CONF = path.join(HOME, 'worker.json');
const POLL = Number(process.env.SFK_POLL_MS) || 15000;
// (10/12) how long a runner waits ON the line for work (the program answers the moment there is some; 0 = ask as before)
const LP_WAIT = process.env.SFK_LP_WAIT_MS != null ? Math.max(0, Number(process.env.SFK_LP_WAIT_MS) || 0) : 20000;
// a shop's own connection: the searches can come a little faster than from the cloud (each engine 2.5–4 s apart)
process.env.SFK_SEARCH_GAP_MS = process.env.SFK_SEARCH_GAP_MS || '1200';

const store = require('./lib/store');
const coord = require('./lib/coord');
const jobtypes = require('./lib/jobtypes');
const secrets = require('./lib/secrets');

// (7/12) a closed window / pipe (EPIPE) is not an error of the worker: nothing to say, nothing to stop
for (const st of [process.stdout, process.stderr]) { try { st.on('error', () => {}); } catch (_) { /* (no stream) */ } }
// the log of this computer: at most 2 × 5 MB (the full one becomes worker.log.1, the older one goes)
let logN = 0;
const log = (...a) => {
  const line = `[${new Date().toISOString()}] ${a.join(' ')}`;
  console.log(line);
  const f = path.join(HOME, 'worker.log');
  try {
    if (++logN % 100 === 1 && fs.existsSync(f) && fs.statSync(f).size > 5 * 1048576) fs.renameSync(f, f + '.1');
    fs.appendFileSync(f, line + '\n');
  } catch (_) { /* optional */ }
};

function readConf() { try { const c = JSON.parse(fs.readFileSync(CONF, 'utf8')); if (c && c.ollamaUrl && !process.env.SFK_WORKER_OLLAMA_URL) process.env.SFK_WORKER_OLLAMA_URL = c.ollamaUrl; return c; } catch (_) { return null; } }
// the revisions whose update failed (not tried again for 6 hours)
function readTried() { try { return JSON.parse(fs.readFileSync(path.join(HOME, 'update-tried.json'), 'utf8')) || {}; } catch (_) { return {}; } }
function writeTried(t) { try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(path.join(HOME, 'update-tried.json'), JSON.stringify(t)); } catch (_) { /* ignore */ } }
function writeConf(c) { fs.mkdirSync(HOME, { recursive: true }); const tmp = CONF + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(c, null, 2)); fs.renameSync(tmp, CONF); }

/** What this computer can do (the cloud gives it work that fits). */
function caps() {
  const ram = Math.round(os.totalmem() / 1048576);
  const cpus = os.cpus() || [];
  return {
    cpus: cpus.length, cpuModel: (cpus[0] && cpus[0].model) || '', ramMB: ram, freeMB: Math.round(os.freemem() / 1048576), version: VERSION, platform: process.platform + '-' + process.arch,
    // the internet search reads web pages: it needs the page reader (in the full program folder)
    // the AI only with a model that writes text (an Ollama without one cannot answer anything)
    types: ['market.shop'].concat(canRead() ? ['codes.web', 'codes.one', 'research.measure'] : [], ollama.ok && ollama.models.length ? ['ai.call'] : []),
    ollama: ollama.ok ? ollama.models.slice(0, 20) : null,
    ollamaModels: ollama.ok ? ollama.details.slice(0, 20) : null,
    gpu: gpu.name ? { name: gpu.name, vramMB: gpu.vramMB } : null,
    ollamaInfo: { ok: ollama.ok, version: ollama.version, error: ollama.ok ? (ollama.models.length ? '' : 'χωρίς μοντέλο που γράφει κείμενο') : ollama.error, at: ollama.at },
    rev: require('./lib/workerrev'),
    boot: BOOT,
    // as many jobs side by side as the computer can carry: one per core, ~1 GB each
    slots: slotsOf(),
    battery: onBattery(),
  };
}
// the free AI of this computer (Ollama), if it runs here: the cloud may ask it questions. The address: the one set
// with «node worker.js ollama <address>» (worker.json), else SFK_OLLAMA_URL, else 127.0.0.1:11434 — the same one the
// runners use for the questions (lib/localai.js resolveUrl)
const ollama = { ok: false, models: [], details: [], at: 0, url: '', version: '', error: '' };
// (30/11) which model SEES, by Ollama's own word (/api/show «capabilities»), asked once per model
const seesMemo = new Map();
// the graphics card (NVIDIA): its memory decides which models fit side by side — asked once, never in the way
const gpu = { name: '', vramMB: 0, asked: false };
function probeGpu() {
  if (gpu.asked) return;
  gpu.asked = true;
  try {
    const r = require('child_process').spawnSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    const line = String(r.stdout || '').split('\n')[0] || '';
    const [name, mb] = line.split(',').map((x) => x.trim());
    if (name && Number(mb) > 0) { gpu.name = name.slice(0, 60); gpu.vramMB = Number(mb); }
  } catch (_) { /* no NVIDIA card / no nvidia-smi: the roles go by the computer's memory */ }
}
function ollamaBase() { return require('./lib/localai').resolveUrl(process.env.SFK_WORKER_OLLAMA_URL || ''); }
async function probeOllama() {
  const localai = require('./lib/localai');
  try {
    ollama.url = ollamaBase();
    const j = await localai.ollamaFetch(ollama.url, '/api/tags', null, { timeout: 4000 });
    // only models that write text can answer (an embedding model cannot)
    const ms = localai.modelsOf(j).filter((m) => !m.embedding);
    ollama.models = ms.map((m) => m.name);
    ollama.ok = true; ollama.error = '';
    for (const m of ms) {
      if (seesMemo.has(m.name + '|' + m.size)) continue;
      const sh = await localai.ollamaFetch(ollama.url, '/api/show', { model: m.name }, { timeout: 8000 }).catch(() => null);
      // (an older Ollama without «capabilities»: its families say it — clip / mllama are the eyes)
      if (sh) seesMemo.set(m.name + '|' + m.size, Array.isArray(sh.capabilities) ? sh.capabilities.includes('vision') : ((sh.details && sh.details.families) || []).some((f) => /clip|mllama/i.test(f)));
    }
    ollama.details = ms.map((m) => ({ name: m.name, size: m.size, vision: !!seesMemo.get(m.name + '|' + m.size) }));
    probeGpu();
    const v = await localai.ollamaFetch(ollama.url, '/api/version', null, { timeout: 3000 }).catch(() => null);
    ollama.version = v && v.version ? String(v.version).slice(0, 20) : '';
  } catch (e) { ollama.ok = false; ollama.models = []; ollama.details = []; ollama.error = String(e.message || e).slice(0, 200); startOllama(); }
  ollama.at = Date.now();
}
/**
 * (1/12 «η βάρδια του AI: δεν απαντά το Ollama στο 127.0.0.1:11434» — the AI stood still until a person opened it) the
 * Ollama of THIS computer, installed but closed: started here («ollama serve», no window), at most once in 10′. Only
 * the local one (an Ollama on another PC is that PC's), only when its program is found; never installed or changed.
 */
let ollamaStartAt = 0;
const workerStartedAt = Date.now();
/**
 * (2/12 «ανοίγουν πολλά CMD από την ώρα που ανοίγω τον υπολογιστή … και όταν πατάω έρευνα για φωτογραφίες») the
 * Ollama started here as «ollama serve» DETACHED had no console at all: every model it then loaded (vision ⇄ text,
 * again and again with the photos) started its runner in a NEW black window for a moment. Now:
 *   1. the first 3′ after the worker starts (= the computer just opened) it waits for Ollama's own app to open it;
 *   2. it opens Ollama's own app («ollama app.exe»: no window, its icon by the clock) when it is there;
 *   3. else «ollama serve» WITHOUT a window of its own (CREATE_NO_WINDOW): its runners use that hidden console.
 */
function ollamaPlan(o) {
  const x = o || {};
  const plat = x.platform || process.platform;
  const has = x.exists || ((f) => { try { return fs.existsSync(f); } catch (_) { return false; } });
  const now = x.now || Date.now();
  if (now - (x.startedAt || workerStartedAt) < 3 * 60000) return { wait: 'boot' };
  const path0 = require('path');
  if (plat === 'win32') {
    const dirs = [path0.join((x.env || process.env).LOCALAPPDATA || '', 'Programs', 'Ollama'), path0.join((x.env || process.env).ProgramFiles || 'C:\\Program Files', 'Ollama')];
    for (const d of dirs) { const app = path0.join(d, 'ollama app.exe'); if (has(app)) return { exe: app, args: [], how: 'app' }; }
    for (const d of dirs) { const exe = path0.join(d, 'ollama.exe'); if (has(exe)) return { exe, args: ['serve'], how: 'serve' }; }
    return null;
  }
  const exe = ['/usr/local/bin/ollama', '/usr/bin/ollama', '/opt/homebrew/bin/ollama'].find(has);
  return exe ? { exe, args: ['serve'], how: 'serve' } : null;
}
function startOllama() {
  try {
    if (process.env.SFK_WORKER_OLLAMA_URL && !/127\.0\.0\.1|localhost/.test(process.env.SFK_WORKER_OLLAMA_URL)) return;
    if (process.env.SFK_OLLAMA_AUTOSTART === '0' || Date.now() - ollamaStartAt < 10 * 60000) return;
    const plan = ollamaPlan();
    if (!plan || plan.wait) return;
    ollamaStartAt = Date.now();
    // the app is a program with windows of its own (it hides itself): started apart, it outlives the worker.
    // «serve» is a console program: NOT detached (detached = no console → a new window for every model it loads)
    const ch = plan.how === 'app'
      ? require('child_process').spawn(plan.exe, plan.args, { detached: true, stdio: 'ignore', windowsHide: true })
      : require('child_process').spawn(plan.exe, plan.args, { stdio: 'ignore', windowsHide: true, env: Object.assign({}, process.env, process.env.OLLAMA_MAX_LOADED_MODELS ? {} : { OLLAMA_MAX_LOADED_MODELS: os.totalmem() / 1048576 < 24000 ? '1' : '2' }, process.env.OLLAMA_NUM_PARALLEL ? {} : { OLLAMA_NUM_PARALLEL: String(require('./lib/aimodels').parallelFor({ ramMB: Math.round(os.totalmem() / 1048576), vramMB: gpu.vramMB })) }) }); // (11/12: Ollama started here answers as many at once as we send)
    ch.on('error', () => {});
    ch.unref();
    console.log('Ollama: ήταν κλειστό — ξεκίνησε από τον worker (' + plan.exe + ')');
  } catch (_) { /* the AI waits; the research goes on */ }
}
function slotsOf() {
  if (Number(process.env.SFK_SLOTS) > 0) return Math.min(64, Math.floor(Number(process.env.SFK_SLOTS)));
  const cpus = (os.cpus() || []).length || 1;
  const ramGB = os.totalmem() / 1073741824;
  // (11/12 «δεν γουστάρω που σε όλα είναι μέχρι 12») not the cores: the work is waiting for the internet (2% CPU,
  //  measured) — as many as the memory holds (~0,5 GB each after Windows and the AI's model), at most 48. How many of
  //  them work at a time is decided all the time by what is useful (lib/perf.js govern), not by a fixed number.
  return Math.max(1, Math.min(48, Math.max(cpus, Math.floor((ramGB * 1024 - 2500 - 5500) / 450)) || 1));
}
function canRead() { try { require('./lib/extract'); return true; } catch (_) { return false; } }
let batteryAt = 0, batteryVal = false;
/** On battery (a laptop unplugged): no new work. */
let batteryNone = false;
function onBattery() {
  // (2/12 «ακόμα CMD») a computer without a battery (a desktop) is asked ONCE; a laptop every 5′
  if (batteryNone || Date.now() - batteryAt < 5 * 60000) return batteryVal;
  batteryAt = Date.now();
  try {
    if (process.platform === 'win32') {
      const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_Battery | Select-Object -First 1 -ExpandProperty BatteryStatus)'], { encoding: 'utf8', timeout: 8000, windowsHide: true }).trim();
      batteryVal = out === '1'; // 1 = discharging
      if (!out) batteryNone = true; // (no battery at all: never asked again)
    } else if (process.platform === 'linux') {
      const dir = '/sys/class/power_supply';
      batteryVal = fs.existsSync(dir) && fs.readdirSync(dir).some((d) => { try { return fs.readFileSync(path.join(dir, d, 'status'), 'utf8').trim() === 'Discharging'; } catch (_) { return false; } });
    }
  } catch (_) { batteryVal = false; }
  return batteryVal;
}

// ---------- (30/11 §10.2) what the computer really has, measured: GPU / VRAM / temperature, disks, Ollama's answer time
// (every 60″, a few milliseconds; nothing installed: nvidia-smi comes with the NVIDIA driver, statfs with Node)
let hwMemo = { at: 0, v: null };
async function hwProbe() {
  if (Date.now() - hwMemo.at < 60000 && hwMemo.v) return hwMemo.v;
  const cp = require('child_process');
  const v = { gpu: null, disks: [], ollamaMs: null, at: new Date().toISOString() };
  await new Promise((r) => cp.execFile('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits'], { timeout: 5000, windowsHide: true }, (err, out) => {
    if (!err && out) { const [name, util, used, total, temp] = String(out).split('\n')[0].split(',').map((x) => x.trim()); v.gpu = { name, util: Number(util), vramUsedMB: Number(used), vramTotalMB: Number(total), tempC: Number(temp) }; }
    r();
  }));
  const roots = process.platform === 'win32' ? ['C:\\', 'D:\\', 'E:\\', 'F:\\'] : ['/'];
  for (const d of roots) { try { const s = fs.statfsSync(d); v.disks.push({ disk: d.replace(/\\$/, ''), freeGB: Math.round((s.bavail * s.bsize) / 1073741824), totalGB: Math.round((s.blocks * s.bsize) / 1073741824) }); } catch (_) { /* no such disk */ } }
  try { const u = require('./lib/localai').resolveUrl ? require('./lib/localai').resolveUrl() : 'http://127.0.0.1:11434'; const t0 = Date.now(); const r = await fetch(String(u).replace(/\/+$/, '') + '/api/version', { signal: AbortSignal.timeout(3000) }); if (r.ok) v.ollamaMs = Date.now() - t0; } catch (_) { v.ollamaMs = null; }
  hwMemo = { at: Date.now(), v };
  return v;
}

// ---------- talking to the PC-first program ----------
function client(conf) {
  const token = secrets.reveal(conf.token);
  const base = conf.server;
  const call = async (method, p, body, raw, o) => {
    let r;
    // (10/12) o.signal: the runner may stop waiting on the line (its pause, its end)
    const limit = AbortSignal.timeout(raw ? 300000 : 120000);
    const signal = o && o.signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([limit, o.signal]) : limit;
    try { r = await fetch(base + p, { method, headers: Object.assign({ Authorization: 'Bearer ' + token, 'User-Agent': 'sf-kentro-worker/' + VERSION }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined, signal }); } catch (e) { throw e; }
    if (r.status === 401 || r.status === 403) { const e = new Error('Ο υπολογιστής δεν αναγνωρίζεται πια (αφαιρέθηκε;). Κάνε ξανά σύζευξη.'); e.fatal = true; throw e; }
    if (r.status === 503) {
      const t = await r.text().catch(() => '');
      if (/unavailable|connection refused|temporarily unavailable/i.test(t)) { const e = new Error('Η αποθηκευμένη διεύθυνση δεν είναι διαθέσιμη. Έλεγξε ότι ο κεντρικός υπολογιστής και το Cloudflare Tunnel λειτουργούν.'); e.retry = true; throw e; }
      const e = new Error('Το πρόγραμμα ξεκινάει.'); e.retry = true; throw e;
    }
    // (the cloud's own words for an error, also for a file it could not give: «HTTP 400» alone said nothing — 24/11)
    if (raw) { if (!r.ok) { const t = await r.text().catch(() => ''); let m = ''; try { m = JSON.parse(t).error || ''; } catch (_) { m = ''; } throw Object.assign(new Error((m ? m + ' ' : '') + '(HTTP ' + r.status + ')'), { status: r.status }); } return { buf: Buffer.from(await r.arrayBuffer()), etag: r.headers.get('etag') || '' }; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { status: r.status, retry: r.status >= 500 || !!j.starting });
    return j;
  };
  return { call, base: () => base };
}

/** The cloud's pack of our products, kept here by version (fetched again only when it changed). */
function remoteIO(api, jobId) {
  return {
    local: false,
    async pack() {
      const research = require('./lib/research');
      const f = path.join(HOME, 'pack.json.gz');
      let have = '';
      try { have = fs.readFileSync(f + '.v', 'utf8'); } catch (_) { /* none */ }
      const r = await api.call('GET', '/api/worker/pack?have=' + encodeURIComponent(have), null, true).catch((e) => { if (have && !e.fatal) return null; throw e; });
      if (r && r.buf.length) { fs.writeFileSync(f, r.buf); fs.writeFileSync(f + '.v', r.etag); }
      return research.readPack(fs.readFileSync(f));
    },
    // the keys of the optional search APIs: asked on this computer's own line, kept in memory for 10 minutes
    async searchKeys() {
      if (remoteIO.keys && Date.now() - remoteIO.keys.at < 600000) return remoteIO.keys.v;
      const r = await api.call('GET', '/api/worker/search-keys').catch(() => null);
      remoteIO.keys = { at: Date.now(), v: (r && r.apis) || null };
      return remoteIO.keys.v;
    },
    // the competitor's catalog as the cloud keeps it: kept here by version, fetched again only when it changed
    async prev(compId) {
      const safe = String(compId).replace(/[^a-z0-9-]/gi, '');
      const f = path.join(HOME, 'comp-' + safe + '.json.gz');
      let have = '';
      try { have = fs.readFileSync(f + '.v', 'utf8'); } catch (_) { /* none */ }
      const r = await api.call('GET', `/api/worker/comp?job=${encodeURIComponent(jobId)}&id=${encodeURIComponent(compId)}&have=${encodeURIComponent(have)}`, null, true).catch(() => null);
      if (!r) return null;
      if (r.buf.length) { try { fs.writeFileSync(f, r.buf); fs.writeFileSync(f + '.v', r.etag || ''); } catch (_) { /* kept in memory only */ } return JSON.parse(require('zlib').gunzipSync(r.buf).toString('utf8')); }
      if (have && r.etag === have) { try { return JSON.parse(require('zlib').gunzipSync(fs.readFileSync(f)).toString('utf8')); } catch (_) { return null; } }
      return null;
    },
  };
}

// ---------- doing the work ----------
async function runJob(api, conf, j) {
  const h = coord.handler(j.type);
  if (!h) { await api.call('POST', '/api/worker/fail', { id: j.id, error: 'Αυτός ο υπολογιστής δεν ξέρει αυτή την εργασία (παλιά έκδοση;).', retryable: true }); return; }
  log(`εργασία ${j.id} (${j.type}) — ${j.payload.comp ? j.payload.comp.name : (j.payload.items || []).length + ' προϊόντα'}, προσπάθεια ${j.attempt}`);
  const ctl = new AbortController();
  let cancel = false, prog = { done: 0, total: 0, msg: 'Ξεκινάει…' }, lines = [];
  // «what it does now»: the last searches / pages / AI questions (lib/codefind.js io.act), sent with «still working»
  const acts = [];
  // «still working», every 15 s (the cloud gives the job to another computer if this one goes silent for 90 s)
  // parts of the result handed in with the next «still working» (a computer switched off loses nothing found)
  let parts = null, beating = null;
  let lastBeat = Date.now();
  const beat = async () => {
    if (beating) return beating;
    lastBeat = Date.now();
    const part = parts; parts = null;
    beating = (async () => {
      try {
        const r = await api.call('POST', '/api/worker/heartbeat', Object.assign({ id: j.id, attempt: j.attempt, progress: Object.assign({}, prog, acts.length ? { act: acts.slice(-ACTS) } : {}), log: lines.splice(0) }, part ? { partial: part } : {}));
        if (r.cancel) { cancel = true; ctl.abort(); }
      } catch (e) {
        if (e.fatal) { cancel = true; ctl.abort(); }
        if (part) parts = mergeParts(part, parts); // not delivered: with the next one (or with the whole result)
      }
    })().finally(() => { beating = null; });
    return beating;
  };
  const iv = setInterval(beat, Number(process.env.SFK_BEAT_MS) || 15000);
  const japi = {
    signal: ctl.signal, id: j.id, type: j.type,
    cancelled: () => cancel,
    progress: (done, total, msg) => { prog = { done: done == null ? prog.done : done, total: total == null ? prog.total : total, msg: msg || prog.msg }; },
    log: (l) => lines.push(String(l)),
    // (a new step is said within ~5″, not only with the «still working» of every 15″)
    act: (e) => { acts.push(Object.assign({ at: Date.now() }, e)); if (acts.length > ACTS * 2) acts.splice(0, acts.length - ACTS); if (Date.now() - lastBeat > 5000) beat(); },
    partial: (part) => { parts = mergeParts(parts, part); },
    // (7/12) the job goes back to the queue for `ms` (the engines asked for a pause): what was found is handed in first,
    //  and this runner takes no research for that time (it may take work that needs no engine)
    giveBack: async (ms, why) => { givenBack = { ms: Math.max(30000, Math.min(30 * 60000, Number(ms) || 300000)), why: String(why || '').slice(0, 200) }; },
  };
  let givenBack = null;
  // the same idempotency key for every attempt to deliver this result (a lost answer is sent again, written once)
  const idem = crypto.createHash('sha256').update(conf.id + ':' + j.id + ':' + j.attempt).digest('hex').slice(0, 32);
  try {
    const result = await h.run(j.payload, japi, remoteIO(api, j.id));
    if (beating) await beating; // a part on its way arrives before the whole result (each product written once)
    if (givenBack) {
      if (parts) await beat(); // what was found goes in first (each product written once; the rest is taken again later)
      if (beating) await beating;
      clearInterval(iv);
      restResearchUntil = Date.now() + givenBack.ms;
      const r = await deliver(api, '/api/worker/release', { id: j.id, attempt: j.attempt, why: givenBack.why, after: givenBack.ms }, `εργασία ${j.id}`);
      log(`εργασία ${j.id}: δόθηκε πίσω για ${Math.round(givenBack.ms / 60000)}′ (${givenBack.why})${r && r.ok ? '' : ' — δεν έγινε δεκτό'}`);
      return;
    }
    // The result is handed in until the cloud takes it — through a restart of the program in the cloud (a deploy:
    // it answers «starting» / not at all for a minute or more). Meanwhile the «still working» goes on, so the cloud
    // knows a runner still has it. (Before 24/11: 5 tries in ~75″, then the result was thrown away and the cloud
    // waited for it in vain — «απαντά, αλλά κανένας εργάτης του δεν δουλεύει πια αυτή την εργασία».)
    const r = await deliver(api, '/api/worker/complete', { id: j.id, attempt: j.attempt, idem, result }, `εργασία ${j.id}`);
    clearInterval(iv);
    log(`εργασία ${j.id}: ${r && r.ok ? 'παραδόθηκε' : 'δεν έγινε δεκτή' + (r && r.error ? ' (' + r.error + ')' : '')}`);
  } catch (e) {
    clearInterval(iv);
    log(`εργασία ${j.id}: ${cancel ? 'σταμάτησε' : 'σφάλμα — ' + e.message}`);
    await deliver(api, '/api/worker/fail', { id: j.id, attempt: j.attempt, error: cancel ? 'Σταμάτησε.' : e.message, retryable: !cancel && !(e && e.fatal) }, `εργασία ${j.id}`).catch(() => {});
  }
}
/**
 * Hand something to the cloud until it is taken: errors that may pass (the network, the cloud starting / restarting,
 * 5xx) are tried again with longer pauses for up to 20 minutes; an answer of the cloud («not yours any more», a
 * fatal error) ends it at once. → the cloud's answer, or null when it never could be delivered.
 */
async function deliver(api, p, body, what) {
  const until = Date.now() + (Number(process.env.SFK_DELIVER_MS) || 20 * 60000);
  for (let i = 0; ; i++) {
    try { return await api.call('POST', p, body); } catch (e) {
      const passing = !e.fatal && (e.retry || !e.status || e.status >= 500 || e.status === 404 || e.status === 429);
      if (!passing || Date.now() > until) { log(`${what}: δεν παραδόθηκε (${e.message})`); return null; }
      if (i === 2) log(`${what}: το cloud δεν το παίρνει ακόμα (${e.message}) — ξανά σε λίγο`);
      await new Promise((x) => setTimeout(x, Math.min(60000, (Number(process.env.SFK_DELIVER_GAP_MS) || 5000) * Math.pow(1.6, i))));
    }
  }
}

function mergeParts(a, b) { if (!a) return b || null; if (!b) return a; return { results: Object.assign({}, a.results || {}, b.results || {}) }; }

// ---------- a runner: one job at a time, in its own process (one per core) ----------
const toParent = (m) => { try { if (process.send) process.send(m); } catch (_) { /* parent gone */ } };
const LANE = process.env.SFK_RUNNER_LANE || ''; // '' = any work; 'ai.call' = only quick questions to the AI; 'codes.one' = the research of one product
const QUICK_LANE = 'codes.one';
// (7/12) after giving a research back (the engines rest): until then this runner asks only for work that needs no engine
let restResearchUntil = 0;
const ENGINE_TYPES = new Set(['codes.web', 'codes.one']);
async function runnerLoop() {
  const conf = readConf();
  if (!conf || !conf.token) process.exit(2);
  try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) { /* not allowed: fine */ }
  store.init();
  jobtypes.register();
  const api = client(conf);
  let paused = false, running = 0, wait = 1000;
  // (10/12 «να φυσάει») the runner waits ON the line for work (the program answers the moment there is some); a pause
  //  of this computer (battery) stops that wait at once
  let asking = null;
  process.on('message', (m) => {
    if (m && m.t === 'pause') { paused = !!m.on; if (paused && asking) asking.abort(); }
    // the profile of the computer (Ήπια / Κανονική / Ενίσχυση): how many pages of a product are read at once
    if (m && m.t === 'perf' && Number(m.pages) > 0) process.env.SFK_PAGES_PARALLEL = String(Math.min(6, Math.floor(m.pages)));
  });
  process.on('disconnect', () => process.exit(0)); // the supervisor stopped: so does its runner
  setInterval(() => toParent({ t: 'mem', rss: process.memoryUsage().rss }), 3000).unref();
  for (;;) {
    try {
      if (!paused && running === 0) {
        const rest = !LANE && Date.now() < restResearchUntil;
        // (resting engines: wait on the line only a little — the engines are allowed again soon)
        const body = Object.assign(LANE ? { max: 1, types: [LANE] } : rest ? { max: 1, types: [...coord.types()].filter((t) => !ENGINE_TYPES.has(t) && t !== 'ai.call') } : { max: 1 }, { wait: rest ? Math.max(0, Math.min(LP_WAIT, restResearchUntil - Date.now())) : LP_WAIT });
        asking = new AbortController();
        const askedAt = Date.now();
        const r = await api.call('POST', '/api/worker/claim', body, false, { signal: asking.signal });
        asking = null;
        const j = (r.jobs || [])[0];
        if (j) {
          running++;
          toParent({ t: 'job', job: { id: j.id, type: j.type, attempt: j.attempt, label: (coord.handler(j.type) || {}).label || j.type } });
          await runJob(api, conf, j).finally(() => { running--; toParent({ t: 'job', job: null }); toParent({ t: 'count', k: 'job' }); });
          wait = 300;
        // (10/12) the program waited on the line and had nothing: ask again at once (never faster than once a second);
        //  an older program (no lp) or «paused": as before
        } else if (r.lp && !r.paused) wait = Math.max(50, 1000 - (Date.now() - askedAt));
        else wait = LANE === QUICK_LANE ? 4000 : POLL; // (the quick lane asks more often: a person is waiting)
      } else wait = LANE ? 1500 : POLL;
    } catch (e) {
      const stopped = !!(asking && asking.signal.aborted);
      asking = null;
      if (e.fatal) { log(e.message); process.exit(3); }
      // (its own pause stopped the wait on the line: nothing went wrong)
      if (stopped) wait = LANE ? 1500 : POLL;
      else {
        log('σύνδεση: ' + e.message);
        wait = Math.min(120000, Math.max(wait, 2000) * 2);
      }
    }
    await new Promise((x) => setTimeout(x, wait));
  }
}

// ---------- the supervisor: starts the runners, paces the searches for all of them, reports the load ----------
async function supervise() {
  const conf = readConf();
  if (!conf || !conf.token) { console.error('Δεν έχει γίνει σύζευξη. Τρέξε: node worker.js pair <διεύθυνση> <κωδικός>'); process.exit(2); }
  // (7/12) one supervisor per pairing on this computer: a second one leaves at once (5: the login line waits a minute
  //  and tries again, so the work goes on if the first one stops)
  const only = await require('./lib/onlyone').take(HOME);
  if (!only.ok) { log('ένας επόπτης worker τρέχει ήδη σε αυτόν τον υπολογιστή: αυτό το αντίγραφο σταματά (κανένα δεύτερο σύνολο εργατών)'); process.exit(5); }
  try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) { /* not allowed: fine */ }
  const api = client(conf);
  // what goes wrong on this computer goes to the program's log too (one per kind every 10 minutes; never a secret)
  const told = {};
  const tell = (code, severity, message, service) => {
    if (Date.now() - (told[code] || 0) < 10 * 60000) return;
    told[code] = Date.now();
    api.call('POST', '/api/worker/event', { code, severity, service: service || 'worker', message: String(message || '').slice(0, 300) }).catch(() => {});
  };
  let ollamaWas = null;
  // K: the most this computer can do (its cores and memory); the profile (lib/perf.js) says how many of them work now
  const K = slotsOf();
  const perf = require('./lib/perf');
  const presence = require('./lib/userpresence');
  let perfName = 'normal', P = perf.policy({ profile: perfName, cpus: (os.cpus() || []).length, ramTotalMB: Math.round(os.totalmem() / 1048576), ollama: false });
  let lastCpu = 0;
  log(`SF Κέντρο worker ${VERSION} — ${conf.name} → ${conf.server} · έως ${K} εργασίες μαζί (${(os.cpus() || []).length} πυρήνες, ${Math.round(os.totalmem() / 1073741824)} GB) · προφίλ ${P.label}: ${Math.min(K, P.slots)}`);
  const { fork } = require('child_process');
  const runners = new Map(); // index → { p, rss, job }
  const counts = []; // [time, kind]
  const rateFrom = Date.now(); // (the rate is measured over the time it really ran, up to 10 minutes)
  // the pace of the searches adapts: a little faster while the engines answer, twice slower after a refusal
  // the pace that worked without refusals (1,5″ per engine ≈ 1.300 products an hour): from the start, not after an
  // hour; a refusal halves the pace of that engine, and every 3 minutes without one it comes back 15% (never below 1,2″)
  const MIN_GAP = Math.max(800, Number(process.env.SFK_SEARCH_GAP_MS) || 1200), MAX_GAP = 6000, START_GAP = 1500;
  // (per engine: DuckDuckGo turns a computer away at the common pace — seen 28/11: 47 answers, 5.618 pauses in a day.
  //  Asked at most every 8″, slower up to 30″ after a refusal; it then gives results instead of rests)
  // (Skroutz / BestPrice, 29/11: once per product, at most every 3″ each — polite to the two Greek comparisons)
  const FLOOR = { ddg: Math.max(MIN_GAP, Number(process.env.SFK_DDG_GAP_MS) || (process.env.SFK_SEARCH_GAP_MS ? 0 : 8000)), skroutz: process.env.SFK_SEARCH_GAP_MS ? MIN_GAP : 3000, bestprice: process.env.SFK_SEARCH_GAP_MS ? MIN_GAP : 3000, searxng: process.env.SFK_SEARCH_GAP_MS ? MIN_GAP : 2500 }, CEIL = { searxng: 20000, ddg: 30000, skroutz: 30000, bestprice: 30000 };
  const floorOf = (e) => FLOOR[e] || MIN_GAP, ceilOf = (e) => CEIL[e] || MAX_GAP;
  const gapBy = {};
  let okSince = Date.now();
  const innerRest = require('./lib/perfstats').restMeter(), steadyFrom = {};
  const lastBy = {}, pausedUntil = {}, engSeen = new Set(), downDay = {};
  let spareGiven = 0, spareSkip = 0; // (10/12) extra engines given / not given (someone else was waiting)
  let soughtAt = 0;
  let stopping = false, paused = false, dormant = false;
  // one question to this computer's Ollama at a time, whichever runner asks (it is one program, one memory)
  const aiQueue = [];
  // (11/12 «τα πάντα στο AI να τρέχουν, να μη μένει τίποτα στάσιμο») up to AI_PAR questions at once to this computer's
  //  Ollama — only of the model loaded now (two models at once would not fit a 6 GB card); Ollama answers them together
  //  when its OLLAMA_NUM_PARALLEL allows, else it keeps them in its own line (nothing breaks, nothing is lost)
  //  (11/12 «πολλές εργασίες AI μαζί») how many: by the card's / the computer's memory (aimodels.parallelFor, 2…6)
  probeGpu();
  const AI_PAR = require('./lib/aimodels').parallelFor({ ramMB: Math.round(os.totalmem() / 1048576), vramMB: gpu.vramMB });
  const aiHeld = new Map(); // runner → model
  let aiBusy = false, aiOwner = null, aiAway = 0;
  // (31/12, B228) «Σύγκρινε τα μοντέλα» runs in the program: the research asks no AI meanwhile (its pages stay «doubtful»)
  let aiHold = false;
  presence.start();
  // (30/11) the model loaded now goes first: on a 6 GB card a change of model = unload + load (seconds); nobody waits
  // more than 15″ for that (lib/aimodels.js nextIndex)
  let aiLoaded = '', aiSwaps = 0, aiGiven = 0;
  let ollamaMem = []; // (14/12) what Ollama keeps loaded and where (lib/appclose.ollamaMemory), every 30″
  const nextAi = () => {
    while (!aiHold && aiHeld.size < AI_PAR && aiQueue.length) {
      const k = require('./lib/aimodels').nextIndex(aiQueue.map((x) => ({ model: x[2], at: x[3], first: !!x[4] })), aiLoaded);
      // another model while one is answering: it waits until the AI is free (no second model in memory)
      if (aiHeld.size && aiQueue[Math.max(0, k)][2] && aiLoaded && aiQueue[Math.max(0, k)][2] !== aiLoaded) break;
      const [p, id, model, asked] = aiQueue.splice(Math.max(0, k), 1)[0];
      if (p.connected === false || aiHeld.has(p)) { if (p.connected !== false) aiQueue.push([p, id, model, asked]); if (aiHeld.has(p)) break; continue; }
      waits.add('ai', Date.now() - (asked || Date.now()));
      if (model && aiLoaded && model !== aiLoaded) aiSwaps++;
      if (model) aiLoaded = model;
      aiGiven++;
      aiHeld.set(p, model); aiBusy = true; aiOwner = p; try { p.send({ t: 'ailock', id }); } catch (_) { aiHeld.delete(p); aiBusy = aiHeld.size > 0; }
    }
  };
  // The permits of one engine / one shop, in line: each at its own time, the same pace for the whole computer. The
  // quick lane (one product a person waits for) goes first: it takes the next free moment and every waiting permit of
  // the other runners moves one step back — the pace stays the same, nobody asks the engine faster.
  const pend = {}, fired = {};
  // (7/12) how long each runner waited for its turn — per engine, for the shops, for the AI (docs/BENCHMARK-RESEARCH.md §5)
  const waits = require('./lib/perfstats').waitMeter();
  const spareFree = require('./lib/perfstats').spareFree;
  const fire = (key, item) => { item.t = setTimeout(() => { fired[key] = Date.now(); waits.add(key, Date.now() - (item.req || Date.now())); pend[key] = (pend[key] || []).filter((x) => x !== item); try { if (item.p.connected) item.p.send({ t: 'permit', id: item.id, ok: true }); } catch (_) { /* gone */ } }, Math.max(0, item.at - Date.now())); };
  const grant = (p, id, key, gap, first) => {
    const list = pend[key] || (pend[key] = []);
    if (!first) {
      const at = Math.max(Date.now(), (lastBy[key] || 0) + gap);
      lastBy[key] = at;
      const item = { p, id, at, req: Date.now() };
      list.push(item); fire(key, item);
      return;
    }
    const ahead = list.filter((x) => x.first);
    const at = Math.max(Date.now(), (fired[key] || 0) + gap, ...ahead.map((x) => x.at + gap));
    const item = { p, id, at, first: true, req: Date.now() };
    let next = at + gap;
    for (const x of list.filter((y) => !y.first).sort((a, b) => a.at - b.at)) { if (x.at < next) { clearTimeout(x.t); x.at = next; fire(key, x); } next = x.at + gap; }
    list.push(item); fire(key, item);
    lastBy[key] = Math.max(lastBy[key] || 0, ...list.map((x) => x.at));
  };
  const start = (i, lane) => {
    // (2/12: «πετάει πολλά cmd flash») a runner is a console program: without windowsHide every start / restart of one
    // opened a black window for a moment on Windows
    // (2/12 «ανοίγω τα Windows και πετάγονται τουλάχιστον 10 CMD») still a window each: with its output shared
    // («inherit») Windows may give a runner a console window of its own. Now its output comes through a pipe — a
    // process without a shared console gets NO window at all (CREATE_NO_WINDOW) — and is written here as before.
    // (14/12 «η μνήμη πάει 95%») each runner with a ceiling on its heap (512 MB; measured 150–350 MB while reading pages):
    //  without it Node lets a long-running process grow to ~¼ of the computer's memory before cleaning up — ×30 runners
    const heapMB = Number(process.env.SFK_RUNNER_HEAP_MB) || 512;
    const p = fork(__filename, [], { execArgv: process.execArgv.filter((a) => !/^--max-old-space-size/.test(a)).concat(heapMB > 0 ? ['--max-old-space-size=' + heapMB] : []), env: Object.assign({}, process.env, { SFK_RUNNER: '1', SFK_RUNNER_ID: String(i), SFK_RUNNER_LANE: lane || '' }), stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
    for (const [from, to] of [[p.stdout, process.stdout], [p.stderr, process.stderr]]) { if (!from) continue; from.on('data', (b) => { try { to.write(b); } catch (_) { /* no console: the log file has it */ } }); from.on('error', () => {}); }
    // (9/12) a message to a runner that has just exited (a permit whose timer fires after «Παύση» / the program closed
    //  stopped it) is emitted as an 'error' on the child, not thrown: without a listener it took the whole supervisor
    //  down (ERR_IPC_CHANNEL_CLOSED). The runner's exit is handled below; the lost message does not matter.
    p.on('error', () => {});
    const r = { p, rss: 0, job: null, lane: lane || '', jobAt: 0, paused: false, pausedAt: 0 };
    runners.set(i, r);
    p.on('message', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'mem') r.rss = Number(m.rss) || 0;
      else if (m.t === 'job') { r.job = m.job || null; r.jobAt = r.job ? Date.now() : 0; }
      else if (m.t === 'count') counts.push([Date.now(), String(m.k)]);
      // (25/12, B224) SearXNG answered: its next rest is a short one again (an answer still on its way during a rest: not)
      else if (m.t === 'answered') { if (m.eng === 'searxng' && (pausedUntil[m.eng] || 0) <= Date.now()) innerRest.answered(); }
      else if (m.t === 'blocked' && m.why === 'consent') {
        // a cookie-consent wall (Yahoo in Europe): asking again in 10 minutes gives the same wall — 6 hours, no slower pace
        tell('SEARCH_CONSENT_' + String(m.eng).toUpperCase().replace(/[^A-Z0-9]/g, ''), 'info', `η μηχανή αναζήτησης ${m.eng} δείχνει σελίδα συγκατάθεσης cookies αντί για αποτελέσματα: παύση 6 ωρών (οι άλλες συνεχίζουν)`, 'search');
        pausedUntil[m.eng] = Date.now() + 6 * 3600000; log(`η μηχανή αναζήτησης ${m.eng} ζητά συγκατάθεση cookies: παύση 6 ωρών`);
      } else if (m.t === 'blocked' && m.why === 'useless') {
        // (25/12, B217) its answers have nothing to do with the questions (Bing: Wikipedia, banks…), or nobody inside SearXNG
        // answers: 1 h, 3 h, 6 h the same day. Several runners say it at about the same time: one pause, not three
        if ((pausedUntil[m.eng] || 0) > Date.now()) return;
        const dd = (downDay[m.eng] = downDay[m.eng] && Date.now() - downDay[m.eng].at < 864e5 ? downDay[m.eng] : { at: Date.now(), n: 0 }); dd.n++;
        const hrs = [1, 3, 6][Math.min(2, dd.n - 1)];
        tell('SEARCH_USELESS_' + String(m.eng).toUpperCase().replace(/[^A-Z0-9]/g, ''), 'warn', `η μηχανή αναζήτησης ${m.eng} δίνει άσχετα αποτελέσματα: παύση ${hrs} ώρ. (δεν μετράνε ως έρευνα)`, 'search');
        pausedUntil[m.eng] = Date.now() + hrs * 3600000; log(`η μηχανή αναζήτησης ${m.eng} δεν δίνει χρήσιμες απαντήσεις: παύση ${hrs} ώρ.`);
      } else if (m.t === 'blocked' && /^inner/.test(String(m.why))) {
        // (25/12, B224) no engine inside SearXNG answered: Google in it asks for a slower pace and SearXNG rests it 3′ — a
        // rest of minutes for all the runners, then slower; the pace comes back little by little while it answers
        if ((pausedUntil[m.eng] || 0) > Date.now()) return;
        const soft = m.why === 'inner-soft', ms = innerRest.silent(Date.now(), soft);
        pausedUntil[m.eng] = Date.now() + ms;
        if (!soft) { gapBy[m.eng] = Math.min(ceilOf(m.eng), (gapBy[m.eng] || Math.max(START_GAP, floorOf(m.eng))) * 2); steadyFrom[m.eng] = pausedUntil[m.eng] + 3 * 60000; }
        const said = ms < 60000 ? Math.round(ms / 1000) + '″' : Math.round(ms / 60000) + '′';
        if (ms > 10 * 60000) tell('SEARCH_INNER_' + String(m.eng).toUpperCase().replace(/[^A-Z0-9]/g, ''), 'warn', `οι μηχανές μέσα στο SearXNG δεν απαντούν ακόμα: ξανά σε ${said}`, 'search');
        log(`οι μηχανές μέσα στο ${m.eng} ζήτησαν πιο αργό ρυθμό: ξανά σε ${said}, μία αναζήτηση κάθε ${Math.round((gapBy[m.eng] || 0) / 100) / 10}″`);
      } else if (m.t === 'blocked' && m.why === 'down') {
        // «server error» again and again (Yahoo 28/11): an hour for all the runners, then tried again
        tell('SEARCH_DOWN_' + String(m.eng).toUpperCase().replace(/[^A-Z0-9]/g, ''), 'warn', `η μηχανή αναζήτησης ${m.eng} αποτυγχάνει συνέχεια (σφάλμα διακομιστή ή δικτύου): παύση 1–6 ωρών (οι άλλες συνεχίζουν)`, 'search');
        // (again the same day: longer each time — 1 h, 3 h, 6 h; a new day starts at 1 h)
        const dd = (downDay[m.eng] = downDay[m.eng] && Date.now() - downDay[m.eng].at < 864e5 ? downDay[m.eng] : { at: Date.now(), n: 0 }); dd.n++;
        const hrs = [1, 3, 6][Math.min(2, dd.n - 1)];
        pausedUntil[m.eng] = Date.now() + hrs * 3600000; log(`η μηχανή αναζήτησης ${m.eng} αποτυγχάνει συνέχεια (διακομιστής / δίκτυο): παύση ${hrs} ώρ.`);
      } else if (m.t === 'blocked' && (m.eng === 'skroutz' || m.eng === 'bestprice')) {
        // (29/11: Skroutz turns the computer away — asking again every 10′ changes nothing) 1 h, then 3 h, then 6 h the same day
        const dd = (downDay[m.eng] = downDay[m.eng] && Date.now() - downDay[m.eng].at < 864e5 ? downDay[m.eng] : { at: Date.now(), n: 0 }); dd.n++;
        const hrs = [1, 3, 6][Math.min(2, dd.n - 1)];
        tell('SEARCH_BLOCKED_' + String(m.eng).toUpperCase(), 'warn', `το ${m.eng === 'skroutz' ? 'Skroutz' : 'BestPrice'} δεν δέχεται αναζητήσεις από το πρόγραμμα (μπλόκο για robots): παύση ${hrs} ώρ. — οι άλλες μηχανές συνεχίζουν`, 'search');
        pausedUntil[m.eng] = Date.now() + hrs * 3600000; log(`${m.eng}: μπλόκο, παύση ${hrs} ώρ.`);
      } else if (m.t === 'blocked') { tell('SEARCH_BLOCKED_' + String(m.eng).toUpperCase().replace(/[^A-Z0-9]/g, ''), 'warn', `η μηχανή αναζήτησης ${m.eng} ζήτησε παύση (10 λεπτά, μετά πιο αργά)`, 'search'); pausedUntil[m.eng] = Date.now() + 10 * 60000; gapBy[m.eng] = Math.min(ceilOf(m.eng), (gapBy[m.eng] || Math.max(START_GAP, floorOf(m.eng))) * 2); okSince = Date.now(); log(`η μηχανή αναζήτησης ${m.eng} ζήτησε παύση: 10 λεπτά, μετά πιο αργά (${gapBy[m.eng]} ms)`); }
      // (29/11 the owner: the AI of the research only when nobody works on the PC, or at night — asked by a person: always)
      else if (m.t === 'ailock') { if (!lane && !presence.aiAllowed()) { aiAway++; try { p.send({ t: 'ailock', id: m.id, skip: true }); } catch (_) { /* gone */ } return; } aiQueue.push([p, m.id, String(m.model || ''), Date.now(), !!lane]); nextAi(); }
      else if (m.t === 'aicancel') { const k = aiQueue.findIndex(([q, id]) => q === p && id === m.id); if (k >= 0) aiQueue.splice(k, 1); }
      else if (m.t === 'aiunlock') { if (aiHeld.delete(p)) { aiBusy = aiHeld.size > 0; if (aiOwner === p) aiOwner = null; } nextAi(); }
      else if (m.t === 'permit' && String(m.eng).startsWith('site:')) {
        // one page of the same shop at a time for the whole computer, at the profile's pace (polite to the shops)
        grant(p, m.id, m.eng, P.domainGap, lane === QUICK_LANE);
      }
      else if (m.t === 'permit') {
        engSeen.add(String(m.eng).slice(0, 20));
        // one search at a time per engine for the whole computer, at a steady pace
        if ((pausedUntil[m.eng] || 0) > Date.now()) { p.send({ t: 'permit', id: m.id, ok: false, rest: pausedUntil[m.eng] - Date.now() }); return; }
        // ten minutes without a refusal: 10% faster (never below the floor)
        if (Date.now() - okSince > 3 * 60000) { for (const e of Object.keys(gapBy)) if ((steadyFrom[e] || 0) < Date.now()) gapBy[e] = Math.max(floorOf(e), Math.round(gapBy[e] * 0.85)); okSince = Date.now(); }
        const gap = gapBy[m.eng] || (gapBy[m.eng] = Math.max(START_GAP, floorOf(m.eng)));
        // «only if my turn comes soon» (29/11): a search does not wait 90″ in the line of a slow engine — it goes without it
        if (m.maxWait != null && lane !== QUICK_LANE && Math.max(Date.now(), (lastBy[m.eng] || 0) + gap) - Date.now() > Number(m.maxWait)) { p.send({ t: 'permit', id: m.id, ok: false, busy: true }); return; }
        // (10/12 «τα προϊόντα την ώρα είναι πολύ χαμηλά») an EXTRA engine for a search that has its own already: only a
        //  turn nobody else waits for — while another search waits in the line of this engine, its turn serves that
        //  search (each request of an engine = one more product, not the same product a second time). The pace stays.
        if (m.spare && lane !== QUICK_LANE && !spareFree(pend, m.eng)) { spareSkip++; p.send({ t: 'permit', id: m.id, ok: false, busy: true }); return; }
        if (m.spare) spareGiven++;
        grant(p, m.id, m.eng, gap + Math.random() * gap * 0.3, lane === QUICK_LANE);
      }
    });
    p.on('exit', (code) => {
      runners.delete(i);
      if (aiHeld.delete(p)) { aiBusy = aiHeld.size > 0; if (aiOwner === p) aiOwner = null; nextAi(); } // (a runner that ends while holding the AI gives it back)
      if (stopping || (dormant && !lane)) return; // stopped on purpose (the mode of this computer)
      if (r.retired || (!lane && i >= wanted() && !r.job)) return; // (7/12) not needed by the profile now: started again when it is
      if (code === 3 || code === 2) { stopping = true; for (const x of runners.values()) x.p.kill(); log('ο υπολογιστής δεν αναγνωρίζεται πια: τέλος'); process.exit(code); }
      if (code) tell('RUNNER_EXIT', 'warn', `ένας εργάτης σταμάτησε απρόσμενα (κωδικός ${code}${r.job ? ', εργασία: ' + r.job.label : ''}): ξεκινά ξανά σε 5″`);
      // its job: back to the queue now, as one try (a job that breaks its runner every time still ends, said why)
      if (r.job && r.job.id && !r.stopped) api.call('POST', '/api/worker/fail', { id: r.job.id, attempt: r.job.attempt, error: `Ο εργάτης του υπολογιστή σταμάτησε απρόσμενα (κωδικός ${code}).`, retryable: true }).catch(() => {});
      setTimeout(() => start(i, lane), 5000);
    });
    if (!lane) { if (paused || i >= Math.min(K, P.slots)) { r.paused = true; r.pausedAt = Date.now(); p.send({ t: 'pause', on: true }); } p.send({ t: 'perf', pages: P.pages }); }
  };
  // Stop runners (all, or those of `which`) — the jobs they hold go back to the queue AT ONCE, without using up a try
  // (before 2026-11-24a they were simply cut: the cloud waited 90 s, «stopped answering», and counted a try — seen
  // 24/11 as LEASE_EXPIRED ×12 and failed research when the program screen went idle)
  const stopRunners = async (why, which) => {
    const list = [...runners.entries()].filter(([i]) => !which || which(i));
    const held = list.map(([, r]) => r.job).filter((x) => x && x.id);
    for (const [, r] of list) { r.stopped = true; try { r.p.kill(); } catch (_) { /* gone */ } }
    await Promise.all(held.map((x) => api.call('POST', '/api/worker/release', { id: x.id, attempt: x.attempt, why }).catch(() => {})));
    if (held.length) log(`${held.length} εργασίες δόθηκαν πίσω στη σειρά (${why})`);
  };
  // a runner beyond the profile's number takes no new work (it ends what it does: nothing is lost)
  // (7/12, docs/BENCHMARK-RESEARCH.md) only the runners the profile uses are started: a paused runner was a whole Node
  //  process (~60–110 MB) doing nothing — 8 of 14 on «Κανονική». More start when the profile allows more; one that stays
  //  paused and idle for 10 minutes ends (it starts again when needed). The most this computer can have is still K.
  // (7/12) …and of those, the ones that are useful now: not more than stand usefully in the engines' line (lib/perf.js govern)
  const gov = { cap: Infinity, samples: [] };
  const wanted = () => Math.min(K, P.slots, process.env.SFK_ADAPTIVE === '0' ? Infinity : gov.cap);
  const IDLE_RETIRE_MS = Number(process.env.SFK_RUNNER_RETIRE_MS) || 10 * 60000;
  const applyPerf = () => {
    for (const [i, r] of runners) if (i < K) { const was = r.paused; r.paused = paused || i >= wanted(); if (r.paused && !was) r.pausedAt = Date.now(); try { r.p.send({ t: 'pause', on: r.paused }); r.p.send({ t: 'perf', pages: P.pages }); } catch (_) { /* gone */ } }
    if (!dormant && !stopping) for (let i = 0; i < wanted(); i++) if (!runners.has(i)) start(i);
  };
  const retireIdle = () => {
    for (const [i, r] of runners) if (i < K && !r.lane && r.paused && !r.job && i >= wanted() && Date.now() - (r.pausedAt || Date.now()) > IDLE_RETIRE_MS) { r.retired = true; r.stopped = true; try { r.p.kill(); } catch (_) { /* gone */ } }
  };
  // (9/12 «το PC σέρνεται… να πατάω pause» · «Τερματισμός να κλείνει κατευθείαν») the workers of this computer stop AT
  //  ONCE — their jobs go back to the queue and go on from there later — when the program says «Παύση» or «κλείνω» (in the
  //  answer to the load report, every 3″), or when it has not answered for 30″ (closed some other way): nothing of this
  //  computer is used for work nobody can receive. They start again when the program says so / answers again.
  // (9/12) restAt: when the rest began — an answer to a question sent BEFORE it (a hello / load report still on its way
  //  when «Παύση» came) says nothing about now and never wakes the workers (seen: paused, then awake 50 ms later)
  let restFor = '', lostSince = 0, restAt = 0;
  const rest = async (why) => {
    if (dormant || stopping) return;
    dormant = true; restFor = why; restAt = Date.now();
    await stopRunners(why, (i) => i < K);
    log(why + ': οι εργάτες σταμάτησαν (καμία χρήση πόρων· ό,τι έτρεχε γύρισε στη σειρά)');
  };
  const wake = (why) => {
    if (!dormant || stopping) return;
    dormant = false; restFor = '';
    for (let i = 0; i < wanted(); i++) if (!runners.has(i)) start(i);
    log('συνέχεια της δουλειάς' + (why ? ' (' + why + ')' : ''));
  };
  for (let i = 0; i < wanted(); i++) start(i);
  // one more runner, only for questions to the AI of this computer (answered in seconds, never behind the long jobs)
  start(K, 'ai.call');
  // …and one for the research of ONE product a person is waiting for (it never waits behind the long batches)
  if (canRead()) start(K + 1, QUICK_LANE);
  // (closing the window / Windows shutting down: the jobs go back first, within 5 seconds at most)
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) { try { process.on(sig, () => { if (stopping) return; stopping = true; Promise.race([stopRunners('ο υπολογιστής κλείνει'), new Promise((x) => setTimeout(x, 5000))]).finally(() => process.exit(0)); }); } catch (_) { /* not on this system */ } }

  // the load, every 3 seconds: processor and memory of the whole computer, what each runner does, how fast
  let prev = cpuTimes();
  const report = async () => {
    const now = cpuTimes();
    const cpu = now.total > prev.total ? Math.round(100 * (1 - (now.idle - prev.idle) / (now.total - prev.total))) : 0;
    prev = now;
    lastCpu = Math.round(lastCpu * 0.7 + cpu * 0.3); // smoothed: a moment's peak is no reason to step down
    const cut = Date.now() - 10 * 60000;
    while (counts.length && counts[0][0] < cut) counts.shift();
    // (30/11: «κάνει ώρα να πιάσει ταχύτητα» — the count of the last 10 minutes was always multiplied by 6, so for the
    //  first 10 minutes after a start the rate LOOKED low and climbing even at full speed: now over the real time it ran)
    const span = Math.max(60000, Math.min(10 * 60000, Date.now() - rateFrom));
    const per = (k) => Math.round((counts.filter((c) => c[1] === k).length * 3600000) / span);
    const byEngine = {}; for (const c of counts) if (String(c[1]).startsWith('search:')) { const e = String(c[1]).slice(7); byEngine[e] = (byEngine[e] || 0) + 1; }
    for (const e of Object.keys(byEngine)) byEngine[e] = Math.round((byEngine[e] * 3600000) / span);
    const load = {
      cpu, ram: Math.round(100 * (1 - os.freemem() / os.totalmem())), ramTotalMB: Math.round(os.totalmem() / 1048576),
      procMB: Math.round(([...runners.values()].reduce((a, r) => a + r.rss, 0) + process.memoryUsage().rss) / 1048576),
      freeMB: Math.round(os.freemem() / 1048576), ollamaMem,
      runners: runners.size, slots: K, busy: [...runners.values()].filter((r) => r.job).length,
      jobs: [...runners.values()].filter((r) => r.job).map((r) => r.job.label).slice(0, 16),
      held: [...runners.entries()].filter(([, r]) => r.job && r.job.id).map(([i, r]) => ({ id: r.job.id, attempt: r.job.attempt || 0, runner: i, lane: r.lane || '', since: r.jobAt || 0 })),
      // the runners one by one (alive = its process answers; free = no job), and the AI of this computer: busy or not
      runnerList: [...runners.entries()].map(([i, r]) => ({ i, lane: r.lane || '', job: r.job ? r.job.id : '', paused: !!r.paused, rssMB: Math.round((r.rss || 0) / 1048576) })),
      ai: { busy: aiBusy, held: aiHeld.size, par: AI_PAR, waiting: aiQueue.length, away: aiAway, model: aiLoaded, swaps: aiSwaps, given: aiGiven },
      presence: presence.view(),
      perHour: { products: per('product'), pages: per('page'), searches: per('search'), jobs: per('job'), byEngine, spanMin: Math.round(span / 60000) },
      spare: { given: spareGiven, skipped: spareSkip },
      // (the three of always, and every other engine this computer asked: SearXNG, Brave, Google — 28/11)
      engines: Object.fromEntries(['ddg', 'bing', 'yahoo', 'skroutz', 'bestprice'].concat([...engSeen].filter((e) => !['ddg', 'bing', 'yahoo'].includes(e))).map((e) => [e, (pausedUntil[e] || 0) > Date.now() ? 'paused' : 'ok'])),
      gaps: Object.assign({}, gapBy),
      wait: waits.view(),
      battery: paused, dormant,
      perf: { profile: P.profile, used: P.used, label: P.label, slots: Math.min(K, P.slots), useful: wanted(), waitShare: gov.share == null ? null : gov.share, max: K, pages: P.pages, domainGap: P.domainGap, down: P.down, reason: P.reason },
      // (30/11) the research profile of this computer (never the cloud's light one) and what its hardware does now
      research: 'local-full', cpus: (os.cpus() || []).length, hw: await hwProbe().catch(() => null),
    };
    let r = null;
    const askedAt = Date.now();
    try { r = await api.call('POST', '/api/worker/load', { load }); lostSince = 0; } catch (e) {
      if (e.fatal) { stopping = true; for (const x of runners.values()) x.p.kill(); process.exit(3); }
      // (9/12) the program does not answer: after 30″ the workers rest (their work could not be delivered anyway)
      if (!lostSince) lostSince = Date.now();
      else if (Date.now() - lostSince > (Number(process.env.SFK_LOST_REST_MS) || 30000)) {
        await rest('το πρόγραμμα δεν απαντά (έκλεισε;)');
        // (31/12) it may have opened again at another of its addresses: looked for every minute, taken only if it proves itself
        if (conf.addrs && Date.now() - soughtAt > 60000) {
          soughtAt = Date.now();
          const u = await findAgain(conf);
          if (u) { log('το πρόγραμμα βρέθηκε στη διεύθυνση ' + u); writeConf(Object.assign({}, readConf(), { server: u })); stopping = true; for (const x of runners.values()) x.p.kill(); process.exit(4); }
        }
      }
    }
    { const hold = !!(r && r.aiHold); if (hold !== aiHold) { aiHold = hold; if (!hold) nextAi(); } }
    // (9/12) «Παύση» / «Τερματισμός» heard in seconds · the end of the pause (only a rest of this kind ends here; a
    //  computer stopped from Ρυθμίσεις → Υπολογιστές stays stopped)
    // (14/12, D-14e) the program of THIS computer ENDS («Τερματισμός» / its last tab — not «Ενημέρωση», a restart): the
    //  worker ends too, nothing of it stays in memory; the «SF Kentro» icon starts it again (another PC's worker only rests)
    if (r && r.ending && /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(String(conf.server || '')) && !stopping) {
      stopping = true; log('το πρόγραμμα αυτού του υπολογιστή κλείνει: ο worker κλείνει κι αυτός');
      await Promise.race([stopRunners('το πρόγραμμα κλείνει'), new Promise((x) => setTimeout(x, 4000))]);
      process.exit(3);
    }
    if (r && r.paused && !dormant) await rest(r.closing ? 'το πρόγραμμα κλείνει' : 'Παύση από το πρόγραμμα');
    else if (r && r.paused === false && r.active !== false && dormant && restFor && askedAt > restAt) wake(restFor === 'Παύση από το πρόγραμμα' ? 'τέλος της παύσης' : 'το πρόγραμμα απαντά ξανά');
    // (10/12) switched on from Ρυθμίσεις → Υπολογιστές: at the next report (3″), not at the next hello (up to 15″)
    else if (r && r.paused === false && r.active === true && dormant && !restFor && askedAt > restAt) wake('άνοιξε από τις Ρυθμίσεις');
  };
  setInterval(() => { report().catch(() => {}); }, Number(process.env.SFK_LOAD_MS) || 3000);
  setInterval(retireIdle, 60000).unref();
  // (14/12 owner «η μνήμη πάει 95% και όλα γίνονται πάρα πολύ αργά») when the memory gets full, FIRST what costs nothing
  //  is given back: the runners that wait without work end now (not after 10′), and the AI models Ollama keeps in the
  //  computer's memory (not the graphics card's) but nobody is asking end too (Ollama loads one again in seconds when
  //  asked; the one answering now stays). (15/12 owner) No runner with work is ever stopped for the RAM (SFK_RAM_BRAKE=1 = old brake).
  let guardAt = 0;
  let polArgs = null; // (the profile and AI of the last report: memGuard counts the runners again with them)
  const memGuard = async () => {
    if (stopping || Date.now() - guardAt < 30000) return;
    const ram = Math.round(100 * (1 - os.freemem() / os.totalmem()));
    const line = (perf.PROFILES[P.used] || {}).ramHigh || 88;
    if (ram < Math.min(85, line)) return;
    guardAt = Date.now();
    let ended = 0;
    for (const [i, r] of runners) if (i < K && !r.lane && r.paused && !r.job && i >= wanted()) { r.retired = true; r.stopped = true; ended++; try { r.p.kill(); } catch (_) { /* gone */ } }
    // (15/12) ≥90%: the runners are counted again NOW from what is free (not at the next report): no freeze in between
    if (ram >= 90 && polArgs) {
      const work = [...runners.entries()].filter(([i, r]) => i < K && !r.lane && !r.paused && !r.stopped);
      const runnerMB = work.length ? Math.round(work.reduce((a, [, r]) => a + (r.rss || 0), 0) / work.length / 1048576) : 0;
      const next = perf.policy(Object.assign({}, polArgs, { freeMB: Math.round(os.freemem() / 1048576), running: work.length, runnerMB, cpus: (os.cpus() || []).length, ramTotalMB: Math.round(os.totalmem() / 1048576), ramUsedPct: ram, cpuPct: lastCpu, active: presence.active() }));
      if (next.slots < P.slots) { log(`μνήμη ${ram}%: ${Math.min(K, P.slots)} → ${Math.min(K, next.slots)} εργασίες μαζί (${next.reason})`); P = next; applyPerf(); }
    }
    let unloaded = [];
    if (ram >= 85) { try { unloaded = await require('./lib/appclose').trimOllama(ollamaBase(), { keep: aiBusy || aiQueue.length ? aiLoaded : '', minRamMB: 500 }); } catch (_) { unloaded = []; } }
    if (ended || unloaded.length) log(`μνήμη ${ram}%: ${ended ? ended + ' εργάτες χωρίς δουλειά έκλεισαν' : ''}${ended && unloaded.length ? ' · ' : ''}${unloaded.length ? 'το Ollama άφησε από τη μνήμη ' + unloaded.join(', ') + ' (ξαναφορτώνει μόνο του όταν χρειαστεί)' : ''}`);
  };
  setInterval(() => { memGuard().catch(() => {}); }, 10000).unref();
  // (14/12) what the AI keeps in memory, said in the load report (Σύστημα → «Μνήμη»): the next diagnosis shows who takes it
  const ollamaMemNow = async () => { try { ollamaMem = await require('./lib/appclose').ollamaMemory(ollamaBase()); } catch (_) { ollamaMem = []; } };
  setInterval(() => { ollamaMemNow().catch(() => {}); }, 30000).unref();
  setTimeout(() => { ollamaMemNow().catch(() => {}); }, 5000).unref();
  setInterval(() => {
    if (process.env.SFK_ADAPTIVE === '0' || dormant || paused) return;
    const working = [...runners.values()].filter((r) => !r.lane && r.job && !r.paused);
    const waitingP = new Set(), depth = {};
    for (const [key, list] of Object.entries(pend)) if (!key.startsWith('site:')) { const l = list.filter((x) => x.p && x.p.connected !== false); depth[key] = l.length; for (const x of l) waitingP.add(x.p); }
    gov.samples.push([Date.now(), working.filter((r) => waitingP.has(r.p)).length, working.length, depth]);
    const before = wanted();
    gov.ramPct = Math.round(100 * (1 - os.freemem() / os.totalmem())); gov.ramHigh = (perf.PROFILES[P.used] || {}).ramHigh || 88;
    const g = perf.govern(gov, Math.min(K, P.slots));
    if (g.why) { log(`εργάτες ${before} → ${wanted()}: ${g.why}`); applyPerf(); }
  }, 5000).unref();
  // «I am here, this is what I can do», every 15 seconds; on battery the runners take no new work. The mode set in
  // Ρυθμίσεις → Υπολογιστές: when this computer should not work (stopped, or «only while the program is open» and it
  // is closed), the runners are stopped altogether — nothing of the computer is used — and started again when it should
  let n = 0;
  for (;;) {
    try {
      if (n++ % 4 === 0) {
        await probeOllama();
        // Ollama went away / came back on this computer: said once, not every minute
        const okNow = !!(ollama.ok && ollama.models.length);
        if (ollamaWas !== null && okNow !== ollamaWas) tell(okNow ? 'OLLAMA_BACK' : 'OLLAMA_DOWN', okNow ? 'info' : 'warn', okNow ? 'το Ollama απαντά ξανά (' + ollama.models.slice(0, 3).join(', ') + ')' : 'το Ollama δεν απαντά: ' + (ollama.error || 'κανένα μοντέλο κειμένου'), 'ai');
        ollamaWas = okNow;
      }
      const c = caps();
      // (the lane of the AI questions goes on: a person is waiting for that answer, and it takes seconds)
      if (c.battery !== paused) { paused = c.battery; applyPerf(); log(paused ? 'μπαταρία: καμία νέα εργασία' : 'ρεύμα: συνέχεια'); }
      const helloAt = Date.now();
      const h = await api.call('POST', '/api/worker/hello', { caps: c });
      keepAddrs(conf, h && h.addrs);
      // a newer worker in the cloud: it updates itself (its own files only, checked) and starts again
      if (h && h.rev) {
        const su = require('./lib/selfupdate');
        const tried = readTried();
        const d = su.shouldUpdate(require('./lib/workerrev'), h.rev, tried);
        if (d.ok) {
          log('ενημέρωση: ' + d.why);
          try {
            const r = await api.call('GET', '/api/worker/update', null, true);
            const done = su.apply(r.buf, __dirname, { want: h.rev });
            log(`ενημερώθηκε στην έκδοση ${done.rev} (${done.files} αρχεία): ξεκινά ξανά`);
            stopping = true; await stopRunners('ο υπολογιστής ενημερώνεται');
            process.exit(4); // the starter (SF-Kentro-Worker.vbs) starts it again, now with the new files
          } catch (e) { tried[h.rev] = Date.now(); writeTried(tried); log('η ενημέρωση δεν έγινε: ' + e.message + ' (συνεχίζει με την τωρινή)'); tell('WORKER_UPDATE_FAILED', 'error', `η αυτόματη ενημέρωση στην ${h.rev} δεν έγινε: ${e.message}`); }
        }
      }
      // the profile chosen for this computer + what it measures now → how many jobs, pages, how polite
      if (h && h.perf) perfName = h.perf;
      // (30/11) when it works fully: night / idle / always — «always» = everything at full, even while someone works on it
      if (h && h.when) { const was = JSON.stringify(presence.getWhen()); presence.setWhen(h.when); if (JSON.stringify(presence.getWhen()) !== was) log('πότε δουλεύει: ' + [h.when.full ? 'πάντα στο φουλ' : '', !h.when.full && h.when.night !== false ? 'τη νύχτα' : '', !h.when.full && h.when.idle !== false ? 'όταν είναι αδρανής' : ''].filter(Boolean).join(' + ') || 'μόνο όταν το ζητήσει άνθρωπος (AI)'); }
      const ramUsed = Math.round(100 * (1 - os.freemem() / os.totalmem()));
      const work = [...runners.entries()].filter(([i, r]) => i < K && !r.lane && !r.paused && !r.stopped);
      const runnerMB = work.length ? Math.round(work.reduce((a, [, r]) => a + (r.rss || 0), 0) / work.length / 1048576) : 0;
      polArgs = { profile: presence.getWhen().full ? 'boost' : perfName, ollama: !!(c.ollama && c.ollama.length) };
      const next = perf.policy({ freeMB: Math.round(os.freemem() / 1048576), running: work.length, runnerMB, profile: presence.getWhen().full ? 'boost' : perfName, cpus: (os.cpus() || []).length, ramTotalMB: Math.round(os.totalmem() / 1048576), ramUsedPct: ramUsed, cpuPct: lastCpu, ollama: !!(c.ollama && c.ollama.length), active: presence.active() });
      if (next.slots !== P.slots || next.pages !== P.pages || next.used !== P.used) {
        log(`προφίλ ${next.label}${next.down ? ' (κατέβηκε από ' + perf.PROFILES[next.profile].label + ': ' + next.reason + ')' : ''}: ${Math.min(K, next.slots)} εργασίες μαζί, ${next.pages} σελίδες ανά προϊόν`);
        P = next; applyPerf();
      } else P = next;
      const should = !h || h.active !== false;
      if (!should && !dormant) {
        if (h && h.paused) await rest(h.closing ? 'το πρόγραμμα κλείνει' : 'Παύση από το πρόγραμμα');
        else {
          dormant = true; restFor = ''; restAt = Date.now();
          await stopRunners(h && h.mode === 'off' ? 'ο υπολογιστής σταμάτησε από τις Ρυθμίσεις' : 'το πρόγραμμα έκλεισε', (i) => i < K);
          log(h && h.mode === 'off' ? 'σταμάτησε από τις Ρυθμίσεις (κανένας πόρος δεν χρησιμοποιείται)' : 'το πρόγραμμα είναι κλειστό: αναμονή χωρίς χρήση πόρων');
        }
      } else if (should && dormant && !restFor && helloAt > restAt) wake();
    } catch (e) {
      if (e.fatal) { log(e.message); stopping = true; for (const x of runners.values()) x.p.kill(); process.exit(3); }
      log('σύνδεση: ' + e.message);
    }
    await new Promise((x) => setTimeout(x, 15000));
  }
}
function cpuTimes() {
  let idle = 0, total = 0;
  for (const c of os.cpus() || []) { for (const v of Object.values(c.times)) total += v; idle += c.times.idle; }
  return { idle, total };
}

async function pair(server, code) {
  const url = String(server || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(url)) throw new Error('Γράψε τη διεύθυνση του κεντρικού PC (Ρυθμίσεις → Σύστημα → Από το κινητό).');
  if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.)/.test(url)) throw new Error('Μόνο με https (εκτός από το τοπικό δίκτυο).');
  const name = os.hostname();
  const r = await fetch(url + '/api/worker/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name, caps: caps() }), signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  writeConf({ server: url, id: j.id, name: j.name, token: secrets.protect(j.token), pairedAt: new Date().toISOString() });
  console.log(`Έτοιμο: ο υπολογιστής «${j.name}» δουλεύει πλέον για το SF Κέντρο (${url}).`);
}

const plainOk = (u) => /^https:\/\//.test(u) || /^http:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(u);
const cleanAddrs = (l) => [...new Set((l || []).map((x) => String(x || '').trim().replace(/\/+$/, '')).filter((x) => /^https?:\/\/[\w.:-]+$/.test(x) && plainOk(x)))].slice(0, 8);
async function postTo(url, p, body, ms) {
  const r = await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms || 15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { status: r.status });
  return j;
}
/** The first of these addresses where the program answers → '' if none. */
async function whichAnswers(list) {
  const hits = await Promise.all(list.map(async (u) => { try { const j = await (await fetch(u + '/ping', { signal: AbortSignal.timeout(12000) })).json(); return j && j.app === 'sf-kentro' ? u : ''; } catch (_) { return ''; } }));
  return hits.find(Boolean) || '';
}
/**
 * (31/12) «node worker.js join <addresses>»: no code. It shows a number, the main computer shows the same one, a person
 * presses «Ναι» there. Already in, and still known → nothing to do.
 */
async function join(addrs) {
  const list = cleanAddrs(addrs);
  if (!list.length) throw new Error('Δεν δόθηκε σωστή διεύθυνση του κύριου υπολογιστή.');
  const url = await whichAnswers(list);
  if (!url) throw new Error('Ο κύριος υπολογιστής δεν απαντά. Άνοιξε εκεί το «SF Kentro» και ξαναδοκίμασε. Αν ξεκίνησε ξανά από τότε που κατέβηκε αυτό το αρχείο, κατέβασε νέο.');
  const c = readConf();
  if (c && c.token && (c.server === url || (await isMine(c, url)))) {
    try { await client(Object.assign({}, c, { server: url })).call('POST', '/api/worker/hello', { caps: caps() }); writeConf(Object.assign({}, c, { server: url, addrs: list })); console.log('Ήδη συνδεδεμένος ως «' + c.name + '».'); return; } catch (e) { if (!e.fatal) throw e; }
  }
  const q = await postTo(url, '/api/worker/ask', { name: os.hostname() });
  console.log('\n   Στον κύριο υπολογιστή εμφανίστηκε μια ερώτηση με τον αριθμό:\n\n            ' + q.number + '\n\n   Πάτα εκεί «Ναι». Εδώ συνεχίζει μόνο του (περιμένει ' + q.minutes + ' λεπτά).\n');
  const end = Date.now() + q.minutes * 60000;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, Number(process.env.SFK_JOIN_MS) || 1500));
    let a; try { a = await postTo(url, '/api/worker/look', { id: q.id, secret: q.secret, name: os.hostname(), caps: caps() }); } catch (e) { if (e.status && e.status < 500) throw e; continue; } // (a moment without a line)
    if (a.state === 'no') throw new Error('Ο κύριος υπολογιστής απάντησε «Όχι».');
    if (a.state === 'gone') break;
    if (a.state === 'yes') {
      writeConf({ server: url, addrs: cleanAddrs(list.concat(a.addrs || [])), id: a.id, name: a.name, token: secrets.protect(a.token), pairedAt: new Date().toISOString() });
      console.log('Έτοιμο: ο υπολογιστής «' + a.name + '» δουλεύει για το SF Κέντρο.');
      return;
    }
  }
  throw new Error('Δεν πατήθηκε «Ναι» στην ώρα του. Ξανατρέξε το αρχείο.');
}
/** The addresses the program has now, kept while it answers (its link is a new one at every start): the newest first, the
 *  older ones behind them. (The computer of the program itself needs none.) */
function keepAddrs(conf, now) {
  if (!Array.isArray(now) || !now.length || /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(String(conf.server || ''))) return;
  const next = cleanAddrs(now.concat(conf.addrs || []));
  if (next.join() === (conf.addrs || []).join()) return;
  conf.addrs = next;
  try { writeConf(Object.assign({}, readConf(), { addrs: next })); } catch (_) { /* tried again at the next hello */ }
}
/** Is the program at this address the one this computer belongs to? It must prove it knows the key — the key is not sent. */
async function isMine(conf, url) {
  try {
    const nonce = crypto.randomBytes(24).toString('hex');
    const j = await postTo(url, '/api/worker/who', { id: conf.id, nonce });
    const h = crypto.createHash('sha256').update(secrets.reveal(conf.token)).digest('hex');
    const want = Buffer.from(crypto.createHmac('sha256', h).update('sfk-who:' + nonce).digest('hex')), got = Buffer.from(String(j.proof || ''));
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  } catch (_) { return false; }
}
/** The program moved (its link changes when it starts again): the other addresses it gave are tried → the new one, or ''. */
async function findAgain(conf) {
  for (const u of cleanAddrs(conf.addrs).filter((x) => x !== conf.server)) if (await isMine(conf, u)) return u;
  return '';
}

/**
 * «node worker.js ensure <address> <code>» (the installer): already paired with this program and still known there →
 * nothing to do (the code stays unused); else a new pairing with the code.
 */
async function ensure(server, code) {
  const url = String(server || '').replace(/\/+$/, '');
  const c = readConf();
  if (c && c.token && c.server === url) {
    try { await client(c).call('POST', '/api/worker/hello', { caps: caps() }); console.log(`Ήδη συνδεδεμένος ως «${c.name}» με ${url}.`); return; } catch (e) { if (!e.fatal) { console.log('Το cloud δεν απαντά τώρα· η σύνδεση μένει ως έχει.'); return; } }
  }
  await pair(url, code);
}

/**
 * «node worker.js measure [N]» (phase 5 of the audit): the real internet research measured ON THIS COMPUTER, with the
 * real search engines (DuckDuckGo / Bing / Yahoo, and the optional APIs): N products of specialforces.gr (public list,
 * no password), the program's own research for each, and a report — how many searches answered, how many products
 * found in other shops, codes / EAN / photos / prices found, wrong colours (must be 0). Polite: one product at a time.
 * The report is written next to the worker's log and its summary goes to the program (Σύστημα → Συμβάντα).
 */
async function measure(n) {
  const r = await require('./lib/measure').run(n, { log: (t) => console.log(t) });
  console.log('\n' + r.summary);
  const file = path.join(HOME, 'metrisi-erevnas-' + new Date().toISOString().slice(0, 10) + '.json');
  try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(file, JSON.stringify(r.stats, null, 2)); console.log('Αναφορά: ' + file); } catch (_) { /* optional */ }
  const c = readConf();
  if (c && c.token) { try { await client(c).call('POST', '/api/worker/event', { code: 'SEARCH_QUALITY', severity: 'info', service: 'search', message: r.summary.slice(0, 300) }); console.log('Η σύνοψη στάλθηκε στο πρόγραμμα (Σύστημα → Συμβάντα).'); } catch (e) { console.log('Η σύνοψη δεν στάλθηκε: ' + e.message); } }
  return 0;
}

/** «node worker.js ai-test»: the whole path of the AI on THIS computer, step by step, with a real answer. */
async function aiTest() {
  const localai = require('./lib/localai');
  const say = (ok, t) => console.log((ok ? '  ✓ ' : '  ✗ ') + t);
  let base;
  try { base = ollamaBase(); } catch (e) { say(false, e.message); return 1; }
  console.log('Ollama στη διεύθυνση: ' + base);
  let tags;
  try { tags = await localai.ollamaFetch(base, '/api/tags', null, { timeout: 8000 }); say(true, 'Το Ollama απαντά.'); } catch (e) { say(false, e.message); return 1; }
  const v = await localai.ollamaFetch(base, '/api/version', null, { timeout: 4000 }).catch(() => null);
  if (v && v.version) say(true, 'Έκδοση Ollama: ' + v.version);
  const models = localai.modelsOf(tags);
  if (!models.length) { say(false, 'Κανένα μοντέλο. Τρέξε: ollama pull qwen2.5:7b'); return 1; }
  say(true, 'Μοντέλα: ' + models.map((m) => m.name + (m.embedding ? ' [embedding]' : '')).join(', '));
  const p = localai.pickModel(models, process.argv[3] || '');
  if (p.error) { say(false, p.error.message); return 1; }
  console.log('Δοκιμή παραγωγής κειμένου με ' + p.model + ' (την πρώτη φορά το μοντέλο φορτώνει: έως 1–2 λεπτά)…');
  const t0 = Date.now();
  try {
    const r = await localai.ollamaFetch(base, '/api/generate', { model: p.model, prompt: 'Απάντησε στα ελληνικά με μία πρόταση: τι είναι ένα σακίδιο;', stream: false, options: { num_predict: 60, temperature: 0, num_ctx: localai.NUM_CTX } }, { timeout: 240000 });
    const text = localai.cleanAnswer(r.response);
    say(!!text, `Απάντηση σε ${((Date.now() - t0) / 1000).toFixed(1)}″: «${text.slice(0, 200)}»`);
    const ms = (v) => ((Number(v) || 0) / 1e9).toFixed(1) + '″';
    console.log(`  · φόρτωση μοντέλου ${ms(r.load_duration)} · ανάγνωση ερώτησης ${ms(r.prompt_eval_duration)} (${Number(r.prompt_eval_count) || 0} tokens) · γράψιμο ${ms(r.eval_duration)} (${Number(r.eval_count) || 0} tokens${r.eval_duration ? ', ' + ((Number(r.eval_count) || 0) / (r.eval_duration / 1e9)).toFixed(1) + ' tokens/″' : ''}) · σύνολο ${ms(r.total_duration)}`);
    if (!text) return 1;
    // the structured answer (JSON Schema in «format») the research uses: really kept by this Ollama?
    try {
      const j = await localai.ollamaFetch(base, '/api/generate', { model: p.model, prompt: 'Είναι ίδιο προϊόν το «ΣΑΚΙΔΙΟ MIL-TEC ASSAULT OLIVE» με το «Mil-Tec Assault Pack Black»;', system: 'Απαντάς μόνο JSON.', format: { type: 'object', properties: { verdict: { type: 'string', enum: ['exact', 'family', 'similar', 'different'] } }, required: ['verdict'] }, stream: false, options: { num_predict: 40, temperature: 0, num_ctx: localai.NUM_CTX } }, { timeout: 120000 });
      let v = null; try { v = JSON.parse(j.response).verdict; } catch (_) { v = null; }
      say(!!v, v ? `Δομημένη απάντηση (JSON Schema): «${v}»` : 'Το Ollama δεν τήρησε το JSON Schema (παλιά έκδοση Ollama; αναβάθμισε από ollama.com)');
    } catch (e) { say(false, 'Δομημένη απάντηση: ' + e.message); }
  } catch (e) { say(false, e.message); return 1; }
  const c = readConf();
  say(!!c, c ? `Σύζευξη με ${c.server}: το cloud μπορεί να στέλνει ερωτήσεις σε αυτόν τον υπολογιστή.` : 'Δεν έχει γίνει σύζευξη με το cloud (Ρυθμίσεις → Υπολογιστές).');
  return 0;
}

const [cmd, a1, a2] = process.argv.slice(2);
if (cmd === 'ai-test') aiTest().then((code) => process.exit(code), (e) => { console.error(e.message); process.exit(1); });
else if (cmd === 'ollama') {
  // the address of Ollama for this worker (e.g. another, stronger PC of the shop): node worker.js ollama http://192.168.1.20:11434
  const c = readConf();
  if (!c) { console.error('Δεν έχει γίνει σύζευξη ακόμα.'); process.exit(2); }
  let u = '';
  try { u = a1 && a1 !== 'default' ? require('./lib/localai').resolveUrl(a1) : ''; } catch (e) { console.error(e.message); process.exit(1); }
  if (u) c.ollamaUrl = u; else delete c.ollamaUrl;
  writeConf(c);
  console.log('Ollama: ' + (u || 'η συνηθισμένη διεύθυνση (127.0.0.1:11434)') + '. Ξεκίνα ξανά τον worker.');
}
else if (cmd === 'join') join(process.argv.slice(3)).catch((e) => { console.error('\n   ' + e.message); process.exit(1); });
else if (cmd === 'pair') pair(a1, a2).catch((e) => { console.error(e.message); process.exit(1); });
else if (cmd === 'ensure') ensure(a1, a2).catch((e) => { console.error(e.message); process.exit(1); });
else if (cmd === 'rev') console.log(require('./lib/workerrev'));
else if (cmd === 'measure') measure(a1).then((code) => process.exit(code), (e) => { console.error(e.message); process.exit(1); });
else if (cmd === 'status') { const c = readConf(); console.log(c ? `Σύζευξη: ${c.name} → ${c.server} (από ${c.pairedAt})` : 'Δεν έχει γίνει σύζευξη.'); if (a1 === '--all') console.log(JSON.stringify(caps(), null, 2)); else { const c2 = caps(); console.log(`${c2.cpus} πυρήνες · ${Math.round(c2.ramMB / 1024)} GB · έκδοση ${c2.version}`); } }
else if (process.env.SFK_RUNNER) runnerLoop().catch((e) => { log('τέλος: ' + e.message); process.exit(1); });
else supervise().catch((e) => { log('τέλος: ' + e.message); process.exit(1); });
