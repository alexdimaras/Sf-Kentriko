'use strict';
// SF Κέντρο — ο σύνδεσμος του κινητού προς τον υπολογιστή, επιβλεπόμενος (30/11, «ξυπνάει… → δεν απαντά»).
//
// Πριν: ο εκκινητής άνοιγε μία φορά το Cloudflare (quick tunnel) και κανείς δεν κοίταζε αν ζει. Αν έπεφτε (ύπνος του
// PC, αλλαγή δικτύου, το Cloudflare τον έκλεινε), το κινητό έβλεπε «δεν απαντά» μέχρι την επόμενη εκκίνηση του
// προγράμματος· και ο νέος σύνδεσμος έφτανε στην πόρτα του cloud έως 2 + 1 λεπτά αργότερα.
// Τώρα, στον υπολογιστή:
//   • κάθε 60″ ελέγχεται ΟΛΗ η εξωτερική διαδρομή: το PC ζητά από τον ίδιο του τον δημόσιο σύνδεσμο το /healthz
//     (PC → Cloudflare → PC). Χρόνος, αποτέλεσμα, αιτία κρατιούνται (Σύστημα, Συμβάντα).
//   • 3 αποτυχίες στη σειρά ΕΝΩ το internet δουλεύει (μικρός έλεγχος στο Cloudflare) → το Cloudflare ξαναξεκινά, ο νέος
//     σύνδεσμος γράφεται και η πόρτα του cloud ενημερώνεται ΑΜΕΣΩΣ (όχι σε 2′). Χωρίς internet: περιμένει, δεν
//     ξαναξεκινά τίποτα άσκοπα. Ποτέ δύο εκκινήσεις μαζί· το πολύ μία ανά 2′.
//   • Σταθερή διεύθυνση (named tunnel του καταστήματος, config\tunnel-host.txt + tunnel-token.txt): ο σύνδεσμος δεν
//     αλλάζει ποτέ. Το κλειδί μένει στο PC (μεταβλητή TUNNEL_TOKEN του cloudflared, ποτέ
//     σε γραμμή εντολής, ποτέ σε log).
// Τίποτα του υπολογιστή δεν ανοίγει προς το internet πέρα από το πρόγραμμα που ήδη έβλεπε το κινητό (127.0.0.1:port).
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const CHECK_MS = Number(process.env.SFK_TUNNEL_CHECK_MS) || 60000;
const FAILS = 3;
const MIN_RESTART_MS = Number(process.env.SFK_TUNNEL_MIN_RESTART_MS) || 120000;
const state = { mode: '', link: '', ok: null, ms: 0, at: null, fails: 0, error: '', kind: '', restarts: 0, lastRestart: null, lastReason: '', history: [], own: false, starting: false };
let child = null, timer = null, port = 0, lastRestartAt = 0;

const la = () => require('./localapp');
function event(sev, code, msg, detail) { try { require('./events').record({ severity: sev, service: 'tunnel', code, message: msg, detail: detail || '' }); } catch (_) { /* never stops the program */ } }
function bin() {
  if (process.env.SFK_CLOUDFLARED) return process.env.SFK_CLOUDFLARED;
  const exe = path.join(la().HOME, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  return fs.existsSync(exe) ? exe : '';
}
async function get(url, ms) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'sf-kentro-tunnel-check' }, redirect: 'manual' });
    const text = await r.text();
    return { status: r.status, text, ms: Date.now() - t0 };
  } catch (e) { return { error: e && e.name === 'TimeoutError' ? 'timeout' : String((e && e.cause && e.cause.code) || (e && e.message) || e), ms: Date.now() - t0 }; }
}
/** Is the whole path alive? → { ok, kind, ms, error } kind: ok · tunnel (Cloudflare has no tunnel there) · other (another program answers) · timeout · network */
async function probe(link) {
  const r = await get(link + '/healthz', 12000);
  if (r.error) return { ok: false, kind: r.error === 'timeout' ? 'timeout' : 'network', ms: r.ms, error: r.error };
  let j = null; try { j = JSON.parse(r.text); } catch (_) { /* not ours */ }
  if (r.status === 200 && j && j.app === 'sf-kentro') return { ok: true, kind: 'ok', ms: r.ms };
  if (r.status === 530 || /error code: 10(16|33)|Cloudflare Tunnel error|Argo Tunnel/i.test(r.text)) return { ok: false, kind: 'tunnel', ms: r.ms, error: 'Cloudflare ' + r.status };
  return { ok: false, kind: 'other', ms: r.ms, error: 'HTTP ' + r.status };
}
/** Is there internet at all? (so a dead line is never «fixed» by restarting the tunnel) */
async function internet() { const r = await get(process.env.SFK_NET_CHECK_URL || 'https://www.cloudflare.com/cdn-cgi/trace', 8000); return !r.error && r.status < 500; }

function setLink(u) {
  try { fs.writeFileSync(path.join(la().HOME, 'kinito.txt'), u); } catch (e) { state.error = 'kinito.txt: ' + e.message; }
  state.link = u;
}
function killAll() {
  return new Promise((resolve) => {
    if (child) { try { child.kill(); } catch (_) { /* gone */ } child = null; }
    // the one the launcher started (not our child): only on Windows, only cloudflared
    if (process.platform === 'win32' && !process.env.SFK_CLOUDFLARED) execFile('taskkill', ['/im', 'cloudflared.exe', '/f'], { windowsHide: true, timeout: 15000 }, () => resolve());
    else resolve();
  });
}
/** Start our own cloudflared (named when the shop has set the fixed address up, else quick) → the link · '' */
function spawnTunnel() {
  return new Promise((resolve) => {
    const b = bin();
    if (!b) { state.error = 'δεν βρέθηκε το cloudflared'; return resolve(''); }
    const token = la().tunnelToken();
    const fixed = la().fixedLink();
    const named = !!(token && fixed);
    const args = named ? ['tunnel', '--no-autoupdate', 'run'] : ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`];
    const env = Object.assign({}, process.env, named ? { TUNNEL_TOKEN: token } : {});
    let done = false;
    const finish = (u) => { if (!done) { done = true; resolve(u); } };
    try {
      // Test/dev wrappers can be JavaScript files on Windows, where spawn cannot execute a .js path directly.
      const jsWrapper = process.platform === 'win32' && /\.c?js$/i.test(b);
      child = spawn(jsWrapper ? process.execPath : b, jsWrapper ? [b, ...args] : args, { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (e) { state.error = e.message; return finish(''); }
    state.own = true; state.mode = named ? 'fixed' : 'quick';
    const logF = path.join(la().HOME, 'tunnel.log');
    let buf = '';
    child.stderr.on('data', (d) => {
      const s = String(d);
      try { fs.appendFileSync(logF, s.replace(/eyJ[A-Za-z0-9_=+/.-]{20,}/g, '[token]')); } catch (_) { /* log is optional */ }
      buf = (buf + s).slice(-4000);
      if (named && /Registered tunnel connection|Connection [a-f0-9-]+ registered/i.test(buf)) finish(fixed);
      const m = buf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (!named && m) finish(m[0]);
    });
    child.on('exit', (code) => { if (child && child.exitCode !== null) child = null; finish(''); if (!stopping) state.error = 'το cloudflared σταμάτησε (κωδικός ' + code + ')'; });
    setTimeout(() => finish(named ? fixed : ''), 60000);
  });
}
let stopping = false, restarting = null;
/** One restart at a time, at most one every 2′. */
function restart(reason) {
  if (restarting) return restarting;
  if (Date.now() - lastRestartAt < MIN_RESTART_MS) return Promise.resolve({ skipped: 'πολύ πρόσφατη επανεκκίνηση' });
  lastRestartAt = Date.now();
  state.starting = true;
  restarting = (async () => {
    const before = state.link;
    await killAll();
    const u = await spawnTunnel();
    state.restarts++; state.lastRestart = new Date().toISOString(); state.lastReason = reason;
    if (u) { setLink(u); state.fails = 0; event('info', 'TUNNEL_RESTARTED', `Ο σύνδεσμος του κινητού ξεκίνησε ξανά (${reason})` + (u !== before ? ': νέα διεύθυνση' : ''), u); }
    else event('error', 'TUNNEL_FAILED', `Ο σύνδεσμος του κινητού δεν ξεκίνησε (${reason}): ${state.error || 'άγνωστο'}`);
    return { link: u };
  })().finally(() => { restarting = null; state.starting = false; });
  return restarting;
}
/** One check of the whole path (also «Έλεγχος τώρα» in Σύστημα). */
async function check(o) {
  const link = la().phoneLink();
  state.link = link;
  if (!link) {
    state.ok = false; state.kind = 'none'; state.error = 'δεν υπάρχει σύνδεσμος ακόμα';
    if (bin() && (o && o.fix)) await restart('δεν υπήρχε σύνδεσμος');
    return view();
  }
  const r = await probe(link);
  Object.assign(state, { ok: r.ok, kind: r.kind, ms: r.ms, at: new Date().toISOString(), error: r.error || '' });
  state.history = state.history.concat([{ at: state.at, ok: r.ok, kind: r.kind, ms: r.ms }]).slice(-60);
  if (r.ok) { if (state.fails >= FAILS) event('info', 'TUNNEL_BACK', `Ο σύνδεσμος του κινητού απαντά ξανά (${r.ms} ms)`); state.fails = 0; return view(); }
  state.fails++;
  if (state.fails === FAILS) event('warn', 'TUNNEL_DOWN', `Ο σύνδεσμος του κινητού δεν απαντά (${r.kind}: ${r.error})`, link);
  if (state.fails >= FAILS || (o && o.fix)) {
    if (!(await internet())) { state.error = 'χωρίς internet στον υπολογιστή — περιμένω (κανένα restart)'; return view(); }
    await restart(`${state.fails} αποτυχίες: ${r.kind}`);
  }
  return view();
}
function view() { return { mode: state.mode || (la().fixedLink() ? 'fixed' : 'quick'), link: state.link || la().phoneLink(), fixed: !!la().fixedLink(), ok: state.ok, kind: state.kind, ms: state.ms, at: state.at, fails: state.fails, error: state.error, restarts: state.restarts, lastRestart: state.lastRestart, lastReason: state.lastReason, history: state.history.slice(-20), own: state.own, starting: state.starting, binary: !!bin() }; }

/** On the PC (the launcher's program): watch the link; a fixed address set up but a quick one running → switch once. */
function start(p) {
  if (timer || !la().isLocal() || process.env.SFK_TUNNEL === '0') return;
  port = p;
  let lastSeen = la().phoneLink();
  const tick = async () => {
    const cur = la().phoneLink();
    if (cur && cur !== lastSeen) lastSeen = cur;
    await check().catch(() => {});
  };
  setTimeout(async () => {
    if (la().fixedLink() && bin() && !state.own) await restart('σταθερή διεύθυνση ρυθμισμένη').catch(() => {});
    tick();
  }, 20000).unref();
  timer = setInterval(tick, CHECK_MS); timer.unref();
}
function stop() {
  stopping = true;
  if (timer) clearInterval(timer);
  timer = null;
  const c = child;
  if (!c) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (done) return; done = true; if (child === c) child = null; resolve(); };
    c.once('close', finish);
    try { c.kill(); } catch (_) { /* gone */ finish(); }
    setTimeout(finish, 2000).unref();
  });
}

module.exports = { start, stop, check, probe, restart, view, state, _setPort: (p) => { port = p; } };
