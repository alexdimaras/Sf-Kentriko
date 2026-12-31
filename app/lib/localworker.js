'use strict';
// SF Κέντρο — (31/12 «καλύτερο σύστημα να συνδέεται με τον υπολογιστή … πιο μπαμ») the worker of the shop's own PC is there
// by itself: nobody downloads, pairs or starts anything on the computer the program runs on.
//   • never connected here → its own small folder (%LOCALAPPDATA%\SF-Kentro) from this program's files, connected, started;
//   • connected, but the program does not know it any more (another database, a lost file) → connected again;
//   • REMOVED by a person (Ρυθμίσεις → Σύστημα → Αφαίρεση) → left alone: that was a decision.
// Only for the program of the icon «SF Kentro», in its real place. The folder is its own because the worker updates its own
// files by itself (lib/selfupdate.js).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

/** Where Windows really keeps this person's settings (the launcher gives the program an APPDATA of its own). '' = not here. */
function places(home) {
  if (process.env.SFK_TRYOUT === '1') return null;
  const t = process.env.SFK_TEST_PROFILE; // (the tests: a made-up profile)
  const prof = t || process.env.USERPROFILE || '';
  if (!t && (process.platform !== 'win32' || process.env.SFK_LOCAL !== '1')) return null;
  const local = path.join(prof, 'AppData', 'Local'), roaming = path.join(prof, 'AppData', 'Roaming');
  if (!prof || path.resolve(path.dirname(home)).toLowerCase() !== path.resolve(local).toLowerCase()) return null;
  return { dir: path.join(local, 'SF-Kentro'), conf: path.join(roaming, 'SF-Kentro-Worker', 'worker.json'), login: path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'SF-Kentro-Worker.vbs') };
}
function copyProgram(home, dir) {
  if (fs.existsSync(path.join(dir, 'app', 'worker.js')) && fs.existsSync(path.join(dir, 'runtime', 'node.exe'))) return;
  const app = path.join(home, 'app');
  fs.cpSync(app, path.join(dir, 'app'), { recursive: true, filter: (f) => !['node_modules', 'test', 'public'].includes(path.relative(app, f).split(path.sep)[0]) });
  fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true });
  const exe = path.join(home, 'runtime', 'node.exe');
  fs.copyFileSync(fs.existsSync(exe) ? exe : process.execPath, path.join(dir, 'runtime', 'node.exe'));
}
/** o: { home, port, coord, text(home) → the login line, run? } → 'there' | 'removed' | 'elsewhere' | 'made' | '' (not this computer) */
async function ensure(o) {
  const P = places(o.home);
  if (!P) return '';
  const secrets = require('./secrets');
  let c = null; try { c = JSON.parse(fs.readFileSync(P.conf, 'utf8')); } catch (_) { c = null; }
  const here = `http://127.0.0.1:${o.port}`;
  if (c && c.token) {
    if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(String(c.server || ''))) return 'elsewhere'; // (it works for another program: a person set that)
    let known = ''; try { known = await o.coord.knows(c.id); } catch (_) { return 'there'; } // (cannot be read now: never a second one)
    if (known) return known === 'removed' ? 'removed' : 'there';
  }
  copyProgram(o.home, P.dir);
  const pr = await o.coord.newPairing('το πρόγραμμα');
  const w = await o.coord.pair(pr.code, require('os').hostname(), {});
  await o.coord.setMode(w.id, 'app');
  fs.mkdirSync(path.dirname(P.conf), { recursive: true });
  fs.writeFileSync(P.conf + '.tmp', JSON.stringify(Object.assign({}, c || {}, { server: here, id: w.id, name: w.name, token: secrets.protectWin(w.token), pairedAt: new Date().toISOString() }), null, 2));
  fs.renameSync(P.conf + '.tmp', P.conf);
  fs.mkdirSync(path.dirname(P.login), { recursive: true });
  fs.writeFileSync(P.login, o.text(P.dir));
  (o.run || ((f) => { const env = Object.assign({}, process.env, { APPDATA: path.dirname(path.dirname(P.conf)) }); for (const k of Object.keys(env)) if (/^SFK_/.test(k)) delete env[k]; spawn('wscript.exe', [f], { detached: true, stdio: 'ignore', env, windowsHide: true }).unref(); }))(P.login);
  return 'made';
}
module.exports = { ensure, places };
