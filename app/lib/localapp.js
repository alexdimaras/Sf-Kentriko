'use strict';
// SF Κέντρο — the program on the shop's own PC (SF-Kentro.cmd, asked 28/11: «ένα αρχείο που θα ενημερώνεται μόνιμα,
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
const BRANCH = process.env.SFK_BRANCH || 'claude/friendly-sagan-bfjrkj';
const state = { checkedAt: null, latest: '', error: '', launcher: '', shortcut: '' };

/** Started by the launcher that can update and start again (exit code 4). */
const canRestart = () => process.env.SFK_LOCAL === '1';
/** The program runs on the shop's PC from the launcher's folder (new launcher or the older SF-Kentro-Topiko.cmd). */
const isLocal = () => canRestart() || (process.platform === 'win32' && path.basename(HOME) === 'SF-Kentro-Topiko');
const current = () => String(process.env.SFK_LOCAL_SHA || '').trim();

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
  let shortcut = '';
  const mk = o.shortcut || makeShortcut;
  try { shortcut = mk(target, home); } catch (_) { shortcut = ''; }
  state.launcher = launcher; state.shortcut = shortcut;
  return { launcher, shortcut };
}
function makeShortcut(target, home) {
  if (process.platform !== 'win32') return '';
  const flag = path.join(home, 'config', 'eikonidio.txt');
  if (fs.existsSync(flag)) return 'there';
  const ps = "$d=[Environment]::GetFolderPath('Desktop'); $l=Join-Path $d 'SF Kentro.lnk'; if (-not (Test-Path $l)) { $s=(New-Object -ComObject WScript.Shell).CreateShortcut($l); $s.TargetPath=$env:SFK_LNK_TARGET; $s.WorkingDirectory=$env:SFK_LNK_HOME; $s.IconLocation=(Join-Path $env:SystemRoot 'System32\\shell32.dll') + ',13'; $s.Description='SF Kentro'; $s.Save() }";
  require('child_process').execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { env: Object.assign({}, process.env, { SFK_LNK_TARGET: target, SFK_LNK_HOME: home }), windowsHide: true, timeout: 30000 }, (err) => {
    if (!err) { try { fs.mkdirSync(path.dirname(flag), { recursive: true }); fs.writeFileSync(flag, new Date().toISOString()); } catch (_) { /* next start */ } }
  });
  return 'made';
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
/** → { local, canRestart, current, latest, newer, checkedAt, error, launcher, shortcut } */
function view() {
  const cur = current();
  return { local: isLocal(), canRestart: canRestart(), current: cur ? cur.slice(0, 7) : '', latest: state.latest ? state.latest.slice(0, 7) : '', newer: !!(state.latest && cur && state.latest !== cur), checkedAt: state.checkedAt, error: state.error, launcher: state.launcher, shortcut: state.shortcut };
}
let timer = null;
function start() {
  if (!isLocal() || timer) return;
  try { ensureLauncher(); } catch (_) { /* never stops the program */ }
  if (!canRestart()) return;
  const tick = () => { checkUpdate().catch(() => {}); };
  setTimeout(tick, 60000).unref();
  timer = setInterval(tick, 30 * 60000); timer.unref();
}

module.exports = { isLocal, canRestart, ensureLauncher, launcherText, checkUpdate, view, start, state, REPO, BRANCH };
