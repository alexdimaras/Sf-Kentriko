'use strict';
// SF Κέντρο — the program on the shop's own PC (asked 28/11: «ένα αρχείο που θα ενημερώνεται μόνιμα,
// να μην κατεβάζω 15 αρχεία»). One file, one icon on the desktop:
//   - the launcher (app/launcher/SF-Kentro.cmd) is kept in %LOCALAPPDATA%\SF-Kentro-Topiko with the icon «SF Kentro»
//     on the desktop — put there by the program itself, also when it was started by the older SF-Kentro-Topiko.cmd;
//     a newer launcher is left beside it (SF-Kentro.new.cmd) and takes its place at the next start;
//   - every 30 minutes it asks GitHub whether a newer version exists; «Ενημέρωση τώρα» (Σύστημα) ends the program
//     with code 4 and the launcher downloads it and starts again by itself.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');           // …\SF-Kentro-Topiko\app
const HOME = path.dirname(ROOT);                   // …\SF-Kentro-Topiko
const REPO = process.env.SFK_REPO || 'alexdimaras/Sf-Kentriko';
const BRANCH = process.env.SFK_BRANCH || 'local-first-no-render';
const state = { checkedAt: null, latest: '', error: '', launcher: '', shortcut: '', newerSince: 0, usedAt: 0, postAt: 0, auto: '' };

/** Started by the launcher that can update and start again (exit code 4). */
const canRestart = () => process.env.SFK_LOCAL === '1';
/** The program runs on the shop's PC from the launcher's folder (new launcher or the older SF-Kentro-Topiko.cmd). */
const isLocal = () => canRestart() || (process.platform === 'win32' && path.basename(HOME) === 'SF-Kentro-Topiko');
const current = () => { const c = String(process.env.SFK_LOCAL_SHA || '').trim(); return /^[0-9a-f]{40}$/.test(c) ? c : ''; }; // (unknown: never «newer» for ever)

/** The launcher text with Windows line ends (a batch file read with bare LF can jump to the wrong label). */
function launcherText() {
  try { return fs.readFileSync(path.join(ROOT, 'launcher', 'SF-Kentro.cmd'), 'utf8').replace(/\r?\n/g, '\r\n'); } catch (_) { return ''; }
}
/**
 * The launcher in its place and the icon on the desktop (Windows only, once; never anything else on the computer).
 * opts: { home, shortcut(fn) } for the tests → { launcher: 'placed'|'newer'|'same'|'', shortcut: 'made'|'there'|'' }
 */
function ensureLauncher(opts) {
  const o = opts || {};
  const home = o.home || HOME;
  const text = launcherText();
  if (!text) return { launcher: '', shortcut: '' };
  const target = path.join(home, 'SF-Kentro.cmd');
  let launcher = 'same';
  try {
    const have = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    if (have === null) { fs.writeFileSync(target, text); launcher = 'placed'; }
    else if (have !== text) { fs.writeFileSync(path.join(home, 'SF-Kentro.new.cmd'), text); launcher = 'newer'; }
  } catch (e) { launcher = ''; state.error = 'εκκινητής: ' + e.message; }
  // the window-less start of the icon (SF-Kentro.vbs): not running while we write it, written whenever it changed
  try { const v = fs.readFileSync(path.join(ROOT, 'launcher', 'SF-Kentro.vbs'), 'utf8').replace(/\r?\n/g, '\r\n'); const vt = path.join(home, 'SF-Kentro.vbs'); if (!fs.existsSync(vt) || fs.readFileSync(vt, 'utf8') !== v) fs.writeFileSync(vt, v); } catch (_) { /* the icon keeps the window */ }
  let shortcut = '';
  const mk = o.shortcut || makeShortcut;
  try { shortcut = mk(target, home); } catch (_) { shortcut = ''; }
  state.launcher = launcher; state.shortcut = shortcut;
  return { launcher, shortcut };
}
/**
 * The line of Windows that starts THIS computer's worker at login ("Startup\SF-Kentro-Worker.vbs"): it exists only when
 * the worker was paired here, so a missing one is never added by us. A line left by an OLDER copy of the program
 * (…\SF-Kentro\… instead of …\SF-Kentro-Topiko\…) is pointed at this install: two supervisors would run two pools of
 * runners for the same pairing — twice the processes, half the order in which the work is taken.
 * → 'same' | 'fixed' | 'none' (not paired here) | '' (not written)
 */
function workerStartupPath() {
  const appdata = process.env.APPDATA || '';
  return appdata ? path.join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'SF-Kentro-Worker.vbs') : '';
}
function workerStartupText(home) {
  const node = path.join(home, 'runtime', 'node.exe');
  const app = path.join(home, 'app', 'worker.js');
  return 'Set sh = CreateObject("WScript.Shell")\r\nDo\r\n  rc = sh.Run("""' + node + '"" ""' + app + '""", 0, True)\r\n  If rc = 2 Or rc = 3 Then Exit Do\r\n  If rc = 4 Then WScript.Sleep 3000 Else WScript.Sleep 60000\r\nLoop\r\n';
}
function ensureWorkerStartup(home) {
  const o = home || HOME;
  const f = workerStartupPath();
  if (!f) return '';
  let have = '';
  try { have = fs.readFileSync(f, 'utf8'); } catch (_) { return 'none'; }
  if (have.includes(path.join(o, 'runtime', 'node.exe')) && have.includes(path.join(o, 'app', 'worker.js'))) return 'same';
  try { fs.writeFileSync(f, workerStartupText(o)); return 'fixed'; } catch (_) { return ''; }
}
function makeShortcut(target, home) {
  if (process.platform !== 'win32') return '';
  // (the same flag as the launcher's: the icon points at the window-less start once, never made again over the person's)
  const flag = path.join(home, 'config', 'eikonidio-kryfo.txt');
  if (fs.existsSync(flag)) return 'there';
  const vbs = path.join(home, 'SF-Kentro.vbs');
  const ps = "$d=[Environment]::GetFolderPath('Desktop'); $l=Join-Path $d 'SF Kentro.lnk'; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($l); if (Test-Path $env:SFK_LNK_VBS) { $s.TargetPath=(Join-Path $env:SystemRoot 'System32\\wscript.exe'); $s.Arguments=[char]34 + $env:SFK_LNK_VBS + [char]34 } else { $s.TargetPath=$env:SFK_LNK_TARGET }; $s.WorkingDirectory=$env:SFK_LNK_HOME; $s.IconLocation=(Join-Path $env:SystemRoot 'System32\\shell32.dll') + ',13'; $s.Description='SF Kentro'; $s.Save()";
  require('child_process').execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { env: Object.assign({}, process.env, { SFK_LNK_TARGET: target, SFK_LNK_HOME: home, SFK_LNK_VBS: vbs }), windowsHide: true, timeout: 30000 }, (err) => {
    if (!err && fs.existsSync(vbs)) { try { fs.mkdirSync(path.dirname(flag), { recursive: true }); fs.writeFileSync(flag, new Date().toISOString()); } catch (_) { /* next start */ } }
  });
  return 'made';
}
/** The phone link: the FIXED one (a named Cloudflare tunnel of the shop's own domain, config\tunnel-host.txt) when it
 *  is set up, else the link of this start (quick tunnel, written by the launcher / lib/tunnel.js). */
function phoneLink() { return fixedLink() || quickLink(); }
function quickLink() { try { const u = fs.readFileSync(path.join(HOME, 'kinito.txt'), 'utf8').trim(); return /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(u) ? u : ''; } catch (_) { return ''; } }
/** (30/11) the fixed address: config\tunnel-host.txt (e.g. kentro.specialforces.gr) + config\tunnel-token.txt (kept
 *  only on this PC, never sent anywhere, never in a log) → 'https://kentro.specialforces.gr' · '' */
function fixedLink() {
  try {
    const h = fs.readFileSync(path.join(HOME, 'config', 'tunnel-host.txt'), 'utf8').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.(specialforces\.gr|stratiotikaeidi\.gr)$/.test(h)) return '';
    return fs.existsSync(path.join(HOME, 'config', 'tunnel-token.txt')) ? 'https://' + h : '';
  } catch (_) { return ''; }
}
function tunnelToken() { try { const t = fs.readFileSync(path.join(HOME, 'config', 'tunnel-token.txt'), 'utf8').trim(); return /^[A-Za-z0-9_=+/.-]{40,}$/.test(t) ? t : ''; } catch (_) { return ''; } }
/** The last lines of the program's log (logs\server.log of the window-less start). */
/**
 * The last lines of the program's log. The window-less start writes logs/server.log; when a crashed run still holds
 * that file (B20/B23-1) the start writes its own server-<run id>.log, so the newest one that can be read is used.
 */
function logTail(n, dir) {
  dir = dir || path.join(HOME, 'logs');
  const take = (f) => {
    const st = fs.statSync(f), len = Math.min(st.size, 200000), fd = fs.openSync(f, 'r'), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
    return buf.toString('utf8').split(/\r?\n/).slice(-(n || 300)).join('\n');
  };
  try {
    const files = fs.readdirSync(dir)
      .filter((f) => /^server(\.old|-[A-Za-z0-9-]+)?\.log$/.test(f))
      .map((f) => { const p = path.join(dir, f); return { p, t: fs.statSync(p).mtimeMs }; })
      .sort((a, b) => b.t - a.t);
    for (const f of files) { try { const t = take(f.p); if (t) return t; } catch (_) { /* held by an old run: the next */ } }
  } catch (_) { }
  return '';
}

/** Is there a newer version on GitHub? (one small question: the newest commit's id, nothing downloaded) */
async function checkUpdate(opts) {
  const o = opts || {};
  try {
    const url = (o.api || process.env.SFK_GITHUB_API || 'https://api.github.com') + `/repos/${REPO}/commits/${encodeURIComponent(BRANCH).replace(/%2F/g, '/')}`;
    const r = await fetch(url, { headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'sf-kentro' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('GitHub ' + r.status);
    const sha = (await r.text()).trim();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('άγνωστη απάντηση του GitHub');
    state.latest = sha; state.error = '';
  } catch (e) { state.error = e.message; }
  state.checkedAt = new Date().toISOString();
  return view();
}
/**
 * (30/11, the diagnostic pack: the PC ran a version of the morning all day — the fix for its daily copy was on GitHub
 * since 14:21 and «Ενημέρωση τώρα» was never pressed, so «ΚΡΙΣΙΜΟ: κανένα αντίγραφο» stayed) the program updates
 * ITSELF at a quiet moment: a newer version known for 10′ and nobody using the screens for 20′ — or at night
 * (02:00–05:30 Athens) with no action for 30′. Never in the middle of someone's work; it can be turned off (Ρυθμίσεις →
 * Σύστημα); the launcher does what «Ενημέρωση τώρα» does (download, check, start again — the queue goes on after it).
 */
// (what a page sends by itself — «I am here», its connection's report — is no action of a person)
function touch(method, key) { const t = Date.now(); state.usedAt = t; if (method === 'POST' && !/ \/api\/(tab|conn-report|device|lock)\b/.test(key || '')) state.postAt = t; }
function autoPlan(now) {
  const t = now || Date.now();
  const cur = current();
  if (!canRestart() || !cur || !state.latest || state.latest === cur) return { due: false, why: 'καμία νέα έκδοση' };
  if (!state.newerSince) state.newerSince = t;
  if (t - state.newerSince < 10 * 60000) return { due: false, why: 'νέα έκδοση μόλις βρέθηκε' };
  const h = Number(new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', hour12: false }).slice(0, 2)) + new Date(t).getUTCMinutes() / 60;
  const night = h >= 2 && h < 5.5;
  if (t - state.usedAt >= 20 * 60000) return { due: true, why: 'κανείς δεν χρησιμοποιεί το πρόγραμμα 20′' };
  if (night && t - state.postAt >= 30 * 60000) return { due: true, why: 'νύχτα, καμία ενέργεια 30′' };
  return { due: false, why: 'κάποιος χρησιμοποιεί το πρόγραμμα: περιμένει ήσυχη στιγμή' };
}
/** → { local, canRestart, current, latest, newer, checkedAt, error, launcher, shortcut } */
function view() {
  const cur = current();
  return { phone: isLocal() ? phoneLink() : '', local: isLocal(), canRestart: canRestart(), current: cur ? cur.slice(0, 7) : '', latest: state.latest ? state.latest.slice(0, 7) : '', newer: !!(state.latest && cur && state.latest !== cur), checkedAt: state.checkedAt, error: state.error, launcher: state.launcher, shortcut: state.shortcut, auto: state.auto };
}
let timer = null;
function start(opts) {
  const o = opts || {};
  if (!isLocal() || timer) return;
  try { ensureLauncher(); } catch (_) { /* never stops the program */ }
  try { ensureWorkerStartup(); } catch (_) { /* the worker keeps the line it has */ }
  if (!canRestart()) return;
  state.usedAt = state.postAt = Date.now(); // (a fresh start: somebody may be about to use it)
  // (31/12) the new version comes in within seconds by itself (lib/hotupdate.js); what follows is the old way, kept for
  //  the day the quick one cannot (its folder, GitHub's list of files): a quiet hour and the launcher
  if (o.hot && current()) require('./hotupdate').start(Object.assign({ home: HOME, repo: REPO, branch: BRANCH, current, postAt: () => state.postAt, enabled: () => !o.enabled || o.enabled() }, o.hot));
  const tick = () => { checkUpdate().then(() => {
    if (!o.update || (o.enabled && !o.enabled())) { state.auto = o.update ? 'κλειστή (Ρυθμίσεις)' : ''; return; }
    const pl = autoPlan();
    state.auto = pl.why;
    const H = require('./hotupdate').state;
    if (pl.due && !H.bad[state.latest] && !H.step) o.update(pl.why);
  }).catch(() => {}); };
  // (soon after the start and every 10′: «is there a newer one?» is answered, not left for half an hour — 28/11)
  setTimeout(tick, 5000).unref();
  timer = setInterval(tick, 5 * 60000); timer.unref();
}

module.exports = { touch, autoPlan, HOME, phoneLink, quickLink, fixedLink, tunnelToken, logTail, isLocal, canRestart, ensureLauncher, ensureWorkerStartup, workerStartupPath, workerStartupText, launcherText, checkUpdate, view, start, state, REPO, BRANCH };
