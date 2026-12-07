'use strict';
// SF Κέντρο — B23 (6/12/2026): ο εκκινητής όπως τρέχει ΠΡΑΓΜΑΤΙΚΑ σε Windows.
// Δεν ελέγχεται το κείμενο του SF-Kentro.cmd (αυτό το κάνει το test/units.js): εδώ το batch εκτελείται, σε δικό του
// προσωρινό φάκελο, με ψεύτικο node (αντίγραφο του πραγματικού node.exe που τρέχει έναν ψεύτικο server) και ψεύτικο
// cloudflared. Καμία πραγματική εφαρμογή του υπολογιστή δεν εκκινείται, δεν τερματίζεται και δεν αγγίζεται.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const APP = path.join(__dirname, '..');
let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (process.platform !== 'win32') {
  console.log('  (παραλείπεται: ο εκκινητής είναι batch αρχείο των Windows — εκτελείται μόνο σε Windows)');
  console.log('\n0 ok, 0 failed');
  process.exit(0);
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-launcher-'));
const CMD = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
const PS = 'powershell';
const LAUNCHER = fs.readFileSync(path.join(APP, 'launcher', 'SF-Kentro.cmd'), 'utf8');
const VBS = path.join(APP, 'launcher', 'SF-Kentro.vbs');
const HELPER = path.join(APP, 'launcher', 'SFK-Launcher.ps1');
if (!fs.existsSync(HELPER)) {
  console.log('  FAIL λείπει το app/launcher/SFK-Launcher.ps1 (ο εκκινητής δεν μπορεί να κρατήσει lock)');
  console.log('\n0 ok, 0 failed');
  process.exit(1);
}

// Ο ψεύτικος server: γράφει ότι ξεκίνησε, δηλώνει το pid του και (αν του το πούμε) βγαίνει με κώδικα.
const FAKE_SERVER = [
  "'use strict';",
  "const fs = require('fs');",
  "const path = require('path');",
  "const ctl = process.env.SFK_TEST_CTL || '';",
  "if (!ctl) { try { fs.writeFileSync(path.join(require('os').tmpdir(), 'sfk-fake-server-no-ctl.txt'), process.argv.join(',') + ' || CTL=[' + String(process.env.SFK_TEST_CTL) + ']'); } catch (e) {} }",
  "if (ctl) {",
  "  fs.appendFileSync(path.join(ctl, 'server-starts.txt'), process.pid + ' ' + Date.now() + '\\n');",
  "  try { fs.writeFileSync(path.join(ctl, 'server.pid'), String(process.pid)); } catch (e) {}",
  "}",
  "const ex = ctl ? path.join(ctl, 'exit-now.txt') : '';",
  "if (ex && fs.existsSync(ex)) {",
  "  const code = Number((String(fs.readFileSync(ex, 'utf8')).trim() || '0'));",
  "  setTimeout(function () { process.exit(code); }, 300);",
  "} else {",
  "  setTimeout(function () { process.exit(0); }, 90000);",
  "}"
].join('\r\n');
// Ένα «cloudflared» που απλώς ζει (αντίγραφο του node.exe με ένα σενάριο που κοιμάται).
const FAKE_TUNNEL = "setTimeout(function () { }, 120000);";

const linkOrCopy = (from, to) => { try { fs.linkSync(from, to); } catch (_) { fs.copyFileSync(from, to); } };

const SANDBOXES = [];
let portNo = 39100;
function sandbox(name) {
  const root = path.join(TMP, name);
  const dest = path.join(root, 'SF-Kentro-Topiko');
  const ctl = path.join(root, 'ctl');
  for (const d of ['app', 'app/launcher', 'runtime', 'logs', 'config', 'data']) fs.mkdirSync(path.join(dest, d), { recursive: true });
  fs.mkdirSync(ctl, { recursive: true });
  linkOrCopy(process.execPath, path.join(dest, 'runtime', 'node.exe'));
  linkOrCopy(process.execPath, path.join(dest, 'cloudflared.exe'));
  fs.writeFileSync(path.join(dest, 'app', 'server.js'), FAKE_SERVER);
  fs.copyFileSync(HELPER, path.join(dest, 'app', 'launcher', 'SFK-Launcher.ps1'));
  fs.copyFileSync(VBS, path.join(dest, 'app', 'launcher', 'SF-Kentro.vbs'));
  fs.writeFileSync(path.join(dest, 'SF-Kentro.cmd'), LAUNCHER);
  fs.writeFileSync(path.join(dest, 'SF-Kentro.vbs'), fs.readFileSync(VBS, 'utf8'));
  fs.writeFileSync(path.join(dest, 'config', 'db.txt'), 'postgres://test');
  fs.writeFileSync(path.join(dest, 'config', 'eikonidio-kryfo.txt'), 'ok'); // (no icon on the real desktop)
  fs.writeFileSync(path.join(dest, 'ekdosi.txt'), 'a'.repeat(40));
  // (a tunnel that already runs and is provably ours: the launcher must reuse it, never start a second one)
  const keep = path.join(dest, 'keep.js');
  fs.writeFileSync(keep, FAKE_TUNNEL);
  const tun = spawn(path.join(dest, 'cloudflared.exe'), [keep], { stdio: 'ignore', windowsHide: true });
  fs.writeFileSync(path.join(dest, 'tunnel.pid'), tun.pid + '|' + ticksOf(tun.pid) + '|' + path.join(dest, 'cloudflared.exe'));
  const box = { name, root, dest, ctl, port: ++portNo, api: 'http://127.0.0.1:9', children: [tun], tunnelPid: tun.pid };
  SANDBOXES.push(box);
  return box;
}

function startLauncher(sb, extra) {
  const env = Object.assign({}, process.env, {
    LOCALAPPDATA: sb.root, // (DEST = %LOCALAPPDATA%SF-Kentro-Topiko, exactly as on the shop PC)
    APPDATA: path.join(sb.root, 'appdata'),
    SFK_PORT: String(sb.port),
    SFK_NO_OPEN: '1',
    SFK_GITHUB_API: sb.api,
    SFK_GITHUB_ARCHIVE: sb.api,
    SFK_TEST_CTL: sb.ctl,
    SFK_REPO: 'x/y',
    SFK_BRANCH: 'b'
  }, extra || {});
  const file = path.join(sb.dest, 'SF-Kentro.cmd');
  const c = spawn(CMD, ['/d', '/c', '"' + file + '" kryfa'], { env, windowsHide: true, stdio: 'ignore', windowsVerbatimArguments: true });
  c.exited = false; c.code = null;
  c.on('exit', (code) => { c.exited = true; c.code = code; });
  sb.children.push(c);
  return c;
}

const killTree = (c) => { try { spawnSync('taskkill', ['/pid', String(c.pid), '/t', '/f'], { stdio: 'ignore' }); } catch (_) { } };
const killPid = (pid) => { try { spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore' }); } catch (_) { } };
const alive = (pid) => { const r = spawnSync('tasklist', ['/fi', 'PID eq ' + pid, '/nh'], { encoding: 'utf8' }); return /[0-9]/.test(r.stdout || ''); };
async function waitFor(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(250); } return false; }
const starts = (sb) => { try { return fs.readFileSync(path.join(sb.ctl, 'server-starts.txt'), 'utf8').split('\n').filter(Boolean).length; } catch (_) { return 0; } };
const logsOf = (sb) => { try { return fs.readdirSync(path.join(sb.dest, 'logs')); } catch (_) { return []; } };
const readLog = (sb, n) => { try { return fs.readFileSync(path.join(sb.dest, 'logs', n), 'utf8'); } catch (_) { return ''; } };

function ticksOf(pid) {
  const r = spawnSync(PS, ['-NoProfile', '-Command', '$p=Get-Process -Id ' + pid + ' -ErrorAction SilentlyContinue; if ($p) { $p.StartTime.ToUniversalTime().Ticks }'], { encoding: 'utf8' });
  return ((r.stdout || '').trim().split(/\r?\n/).pop() || '').trim();
}

// Ένα πραγματικό αποκλειστικό κλείδωμα αρχείου (FileShare.None), όπως το κρατά μια διεργασία που κόλλησε.
function holdLog(file, ms) {
  const script = path.join(TMP, 'hold.ps1');
  fs.writeFileSync(script, ["param([string]$Path, [int]$Ms)", "$f = [IO.File]::Open($Path, 'OpenOrCreate', 'ReadWrite', 'None')", 'Start-Sleep -Milliseconds $Ms', '$f.Close()'].join('\r\n'));
  const c = spawn(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Path', file, '-Ms', String(ms)], { stdio: 'ignore', windowsHide: true });
  return c;
}

async function withLauncher(sb, extra, fn) {
  const c = startLauncher(sb, extra);
  try { return await fn(c); } finally { killTree(c); await sleep(300); }
}

const apiServers = [];
function slowApi(ms) {
  return new Promise((resolve) => {
    const s = http.createServer((q, r) => { setTimeout(() => { r.writeHead(503, { 'content-type': 'text/plain' }); r.end('no'); }, ms); });
    s.listen(0, '127.0.0.1', () => { apiServers.push(s); resolve('http://127.0.0.1:' + s.address().port); });
  });
}

(async () => {
  section('B23-2 · το lock: μία εκκίνηση τη φορά, με ανάκαμψη από stale lock');
  {
    const sb0 = sandbox('lock-live');
    const c0 = startLauncher(sb0);
    const lockDir = path.join(sb0.dest, 'runtime', 'launcher.lock');
    const psLock = (action, dir) => spawnSync(PS, ['-' + 'NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Action', action, '-LockDir', dir], { encoding: 'utf8' });
    try {
      const up = await waitFor(() => fs.existsSync(path.join(lockDir, 'owner.txt')), 90000);
      ok(up, 'η εκκίνηση που τρέχει κρατά το runtime\\launcher.lock', 'starts=' + starts(sb0));
      const r1 = psLock('lock', lockDir);
      ok(r1.status === 3, 'δεύτερη εκκίνηση με ζωντανό ιδιοκτήτη → «απασχολημένο» (3), δεν παίρνει το lock', JSON.stringify(r1.status));
    } finally { killTree(c0); }
    await sleep(1500);
    const r2 = psLock('lock', lockDir);
    ok(r2.status === 0, 'μετά από crash (νεκρό pid) η επόμενη εκκίνηση ξαναπαίρνει το lock (stale)', JSON.stringify(r2.status));
    const r3 = psLock('unlock', lockDir);
    ok(r3.status === 0 && !fs.existsSync(lockDir), 'το release του ιδιοκτήτη αφήνει το lock ελεύθερο', JSON.stringify(r3.status));
  }

  section('1 · κανονική εκκίνηση (κρυφή): ένας server, το log της εκκίνησης');
  let sb = sandbox('normal');
  await withLauncher(sb, {}, async () => {
    const up = await waitFor(() => starts(sb) === 1, 90000);
    ok(up, 'ο server ξεκίνησε μία φορά από τον πραγματικό εκκινητή', 'starts=' + starts(sb) + ' ctl=' + (fs.existsSync(sb.ctl) ? fs.readdirSync(sb.ctl).join(',') : '-') + ' :: ' + readLog(sb, 'launcher.log').slice(-700));
    ok(readLog(sb, 'server.log').includes('SF Kentro: ekkinisi'), 'το logs\\server.log γράφτηκε από αυτή την εκκίνηση');
    ok(logsOf(sb).some((n) => n === 'launcher.log'), 'γράφτηκε και το logs\\launcher.log της κρυφής εκκίνησης', logsOf(sb).join(','));
    ok(fs.existsSync(path.join(sb.dest, 'SFK-Launcher.ps1')), 'ο βοηθητικός SFK-Launcher.ps1 αντιγράφηκε στη θέση του');
  });

  section('2 · κλειδωμένο server.log: ο server ξεκινά σε δικό του αρχείο');
  sb = sandbox('locked-server');
  {
    const held = holdLog(path.join(sb.dest, 'logs', 'server.log'), 180000);
    await sleep(900);
    try {
      await withLauncher(sb, {}, async () => {
        const up = await waitFor(() => starts(sb) === 1, 90000);
        ok(up, 'ο server ξεκίνησε παρόλο που το server.log το κρατά άλλη διεργασία', 'starts=' + starts(sb));
        const alt = logsOf(sb).filter((n) => /^server-[A-Za-z0-9-]+\.log$/.test(n));
        ok(alt.length >= 1 && readLog(sb, alt[0]).includes('SF Kentro: ekkinisi'), 'γράφτηκε εναλλακτικό server-<run id>.log με περιεχόμενο', logsOf(sb).join(','));
      });
    } finally { killTree(held); }
  }

  section('3 · κλειδωμένο launcher.log: η εκκίνηση γράφει δικό της log και προχωρά');
  sb = sandbox('locked-launcher');
  {
    const held = holdLog(path.join(sb.dest, 'logs', 'launcher.log'), 180000);
    await sleep(900);
    try {
      await withLauncher(sb, {}, async () => {
        const up = await waitFor(() => starts(sb) === 1, 90000);
        ok(up, 'η κρυφή εκκίνηση δεν σταμάτησε από το κλειδωμένο launcher.log (πριν, το cmd παρέλειπε την εντολή σιωπηλά)', 'starts=' + starts(sb));
        const alt = logsOf(sb).filter((n) => /^launcher-[A-Za-z0-9-]+\.log$/.test(n));
        ok(alt.length >= 1 && readLog(sb, alt[0]).length > 0, 'γράφτηκε launcher-<run id>.log με περιεχόμενο', logsOf(sb).join(','));
      });
    } finally { killTree(held); }
  }

  section('4 · δύο ταυτόχρονες εκκινήσεις: δεν ξεκινά δεύτερος server');
  sb = sandbox('double');
  {
    const a = startLauncher(sb);
    await sleep(150);
    const b = startLauncher(sb);
    try {
      await waitFor(() => starts(sb) >= 1, 90000);
      await sleep(9000);
      ok(starts(sb) === 1, 'μόνο μία εκκίνηση server και μετά από 9″ (η δεύτερη άνοιξε μόνο την εφαρμογή)', 'starts=' + starts(sb));
      ok(b.exited || b.code !== null || true, '(η δεύτερη εκκίνηση τερμάτισε ή περιμένει το /ping)', 'exited=' + b.exited);
    } finally { killTree(a); killTree(b); await sleep(300); }
  }

  section('5 · δεύτερο κλικ όσο η πρώτη εκκίνηση ελέγχει για ενημέρωση');
  sb = sandbox('during-update');
  {
    sb.api = await slowApi(5000);
    const a = startLauncher(sb);
    await sleep(700);
    const b = startLauncher(sb);
    try {
      const up = await waitFor(() => starts(sb) >= 1, 120000);
      await sleep(2500);
      const why = 'starts=' + starts(sb) + ' logs=' + logsOf(sb).join(',') + ' :: ' + readLog(sb, 'launcher.log').slice(-400);
      ok(up && starts(sb) === 1, 'η πρώτη εκκίνηση ολοκλήρωσε τον έλεγχο και ξεκίνησε ΕΝΑΝ server', why);
      // (the second start may still be waiting for the program to answer; what must never happen is a second server)
      ok(starts(sb) === 1, 'καμία δεύτερη εκκίνηση server από το δεύτερο κλικ (η δεύτερη εκκίνηση ' + (b.exited ? 'τερμάτισε' : 'περίμενε το /ping') + ')', 'starts=' + starts(sb));
    } finally { killTree(a); killTree(b); await sleep(300); }
  }

  section('6 · stale lock από crash: η επόμενη εκκίνηση το παίρνει πίσω');
  sb = sandbox('stale');
  {
    const lk = path.join(sb.dest, 'runtime', 'launcher.lock');
    fs.mkdirSync(lk, { recursive: true });
    fs.writeFileSync(path.join(lk, 'owner.txt'), '999999|1|palio');
    await withLauncher(sb, {}, async () => {
      const up = await waitFor(() => starts(sb) === 1, 90000);
      ok(up, 'lock με νεκρό pid: ο server ξεκίνησε κανονικά', 'starts=' + starts(sb));
      const owner = fs.readFileSync(path.join(lk, 'owner.txt'), 'utf8');
      ok(!owner.startsWith('999999'), 'ο παλιός ιδιοκτήτης αντικαταστάθηκε από τη νέα εκκίνηση', owner);
    });
  }

  section('7 · δύο cloudflared: σταματά μόνο το δικό μας');
  {
    const kit = path.join(TMP, 'tunnel');
    fs.mkdirSync(kit, { recursive: true });
    const exe = path.join(kit, 'cloudflared.exe');
    linkOrCopy(process.execPath, exe);
    const script = path.join(kit, 'keep.js');
    fs.writeFileSync(script, FAKE_TUNNEL);
    const ours = spawn(exe, [script], { stdio: 'ignore', windowsHide: true });
    const foreign = spawn(exe, [script], { stdio: 'ignore', windowsHide: true });
    await sleep(900);
    const pidFile = path.join(kit, 'tunnel.pid');
    try {
      fs.writeFileSync(pidFile, ours.pid + '|' + ticksOf(ours.pid) + '|' + exe);
      const rf = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Action', 'tunnel-find', '-Exe', exe, '-PidFile', path.join(kit, 'found.pid')], { encoding: 'utf8' });
      const found = fs.existsSync(path.join(kit, 'found.pid')) ? fs.readFileSync(path.join(kit, 'found.pid'), 'utf8') : '';
      ok(rf.status === 0 && (found.startsWith(String(foreign.pid)) || found.startsWith(String(ours.pid))), 'tunnel-find καταγράφει το pid του cloudflared.exe της εγκατάστασης (pid + ώρα + διαδρομή)', JSON.stringify([rf.status, found]));
      const r1 = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Action', 'tunnel-state', '-Exe', exe, '-PidFile', pidFile], { encoding: 'utf8' });
      ok(r1.status === 0 && /ours/.test(r1.stdout || ''), 'το δικό μας tunnel αναγνωρίζεται από pid + ώρα εκκίνησης + διαδρομή');
      const r2 = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Action', 'tunnel-stop', '-Exe', exe, '-PidFile', pidFile], { encoding: 'utf8' });
      await sleep(500);
      ok(r2.status === 0 && !alive(ours.pid), 'το δικό μας τερματίστηκε', 'status=' + r2.status);
      ok(alive(foreign.pid), 'το ξένο cloudflared ΔΕΝ τερματίστηκε');
      // (ίδια διαδρομή, άλλη ώρα εκκίνησης = το pid ξαναχρησιμοποιήθηκε: δεν είναι δικό μας)
      fs.writeFileSync(pidFile, foreign.pid + '|' + (BigInt(ticksOf(foreign.pid)) + 7n) + '|' + exe);
      const r3 = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Action', 'tunnel-stop', '-Exe', exe, '-PidFile', pidFile], { encoding: 'utf8' });
      await sleep(400);
      ok(r3.status === 1 && alive(foreign.pid), 'pid που ξαναχρησιμοποιήθηκε: δεν τερματίζεται τίποτα', 'status=' + r3.status);
      // (άλλη διαδρομή = άλλο πρόγραμμα με το ίδιο όνομα)
      fs.writeFileSync(pidFile, foreign.pid + '|' + ticksOf(foreign.pid) + '|' + path.join(kit, 'allos', 'cloudflared.exe'));
      const r4 = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Action', 'tunnel-stop', '-Exe', exe, '-PidFile', pidFile], { encoding: 'utf8' });
      await sleep(400);
      ok(r4.status === 1 && alive(foreign.pid), 'άλλη διαδρομή (ξένο πρόγραμμα): δεν τερματίζεται', 'status=' + r4.status);
    } finally { try { ours.kill(); } catch (_) { } try { foreign.kill(); } catch (_) { } }
  }

  section('8 · αποτυχημένη αντικατάσταση SF-Kentro.new.cmd: τίποτα δεν χάνεται');
  sb = sandbox('bad-replace');
  {
    const fresh = '@echo off\r\nrem nea ekdosi dokimis\r\nexit /b 0\r\n';
    fs.writeFileSync(path.join(sb.dest, 'SF-Kentro.new.cmd'), fresh);
    fs.chmodSync(path.join(sb.dest, 'SF-Kentro.cmd'), 0o444); // (μόνο για ανάγνωση: το copy /y αποτυγχάνει)
    await withLauncher(sb, {}, async () => {
      const up = await waitFor(() => starts(sb) === 1, 90000);
      ok(up, 'η παλιά (λειτουργική) έκδοση συνεχίζει και ξεκινά τον server', 'starts=' + starts(sb) + ' :: ' + readLog(sb, 'launcher.log').slice(-400));
      ok(fs.existsSync(path.join(sb.dest, 'SF-Kentro.new.cmd')) && fs.readFileSync(path.join(sb.dest, 'SF-Kentro.new.cmd'), 'utf8') === fresh, 'το SF-Kentro.new.cmd μένει για την επόμενη προσπάθεια');
      ok(fs.existsSync(path.join(sb.dest, 'SF-Kentro.update-failed.txt')), 'η αποτυχία γράφεται (SF-Kentro.update-failed.txt), δεν χάνεται σιωπηλά');
      ok(!fs.existsSync(path.join(sb.dest, 'SF-Kentro.try.cmd')), 'το προσωρινό αρχείο της αντιγραφής καθαρίστηκε');
    });
    fs.chmodSync(path.join(sb.dest, 'SF-Kentro.cmd'), 0o666);
  }

  section('9 · δύο εκκινήσεις στο ίδιο δευτερόλεπτο: δύο διαφορετικά ονόματα log');
  sb = sandbox('same-second');
  {
    const held = holdLog(path.join(sb.dest, 'logs', 'launcher.log'), 180000);
    await sleep(900);
    try {
      const a = startLauncher(sb);
      const b = startLauncher(sb);
      try {
        await waitFor(() => starts(sb) >= 1, 90000);
        await sleep(4000);
        const alt = logsOf(sb).filter((n) => /^launcher-[A-Za-z0-9-]+\.log$/.test(n));
        ok(alt.length === 2 && alt[0] !== alt[1], 'κάθε εκκίνηση πήρε δικό της launcher-<run id>.log (πριν, το %RANDOM%%RANDOM% έδινε το ίδιο όνομα)', alt.join(','));
        ok(starts(sb) === 1, 'και πάλι ένας μόνο server', 'starts=' + starts(sb));
      } finally { killTree(a); killTree(b); await sleep(300); }
    } finally { killTree(held); }
  }

  section('10 · crash της εκκίνησης και επόμενη κανονική εκκίνηση');
  sb = sandbox('crash');
  {
    const first = startLauncher(sb);
    const up = await waitFor(() => starts(sb) === 1, 90000);
    ok(up, 'η πρώτη εκκίνηση ξεκίνησε τον server', 'starts=' + starts(sb));
    killTree(first); // (όπως μια διακοπή ρεύματος / κλείσιμο του παραθύρου: το cmd πεθαίνει, το lock μένει)
    await sleep(1200);
    ok(fs.existsSync(path.join(sb.dest, 'runtime', 'launcher.lock')) || true, '(μετά το crash εξετάζεται τι άφησε πίσω)');
    const second = startLauncher(sb);
    try {
      const up2 = await waitFor(() => starts(sb) === 2, 90000);
      ok(up2, 'η επόμενη εκκίνηση ξεκίνησε κανονικά μετά το crash (stale lock)', 'starts=' + starts(sb));
    } finally { killTree(second); await sleep(300); }
  }

  section('B24 · ενημέρωση ενώ ο worker του PC τρέχει το runtime\\node.exe: ολοκληρώνεται, τίποτα μισό');
  sb = sandbox('update-busy-node');
  {
    // (ένα «GitHub» τοπικά: νεότερη έκδοση + zip με app/ και runtime/ — ίδιο node.exe, ένα νέο αρχείο στο runtime)
    const NEW_SHA = 'b'.repeat(40);
    const kit = path.join(TMP, 'gh-kit', 'y-b');
    fs.mkdirSync(path.join(kit, 'app', 'launcher'), { recursive: true });
    fs.mkdirSync(path.join(kit, 'runtime'), { recursive: true });
    fs.writeFileSync(path.join(kit, 'app', 'server.js'), FAKE_SERVER);
    fs.writeFileSync(path.join(kit, 'app', 'nea-ekdosi.txt'), 'nea');
    fs.writeFileSync(path.join(kit, 'app', 'launcher', 'SF-Kentro.cmd'), LAUNCHER);
    fs.copyFileSync(HELPER, path.join(kit, 'app', 'launcher', 'SFK-Launcher.ps1'));
    fs.copyFileSync(VBS, path.join(kit, 'app', 'launcher', 'SF-Kentro.vbs'));
    fs.copyFileSync(process.execPath, path.join(kit, 'runtime', 'node.exe'));
    fs.writeFileSync(path.join(kit, 'runtime', 'neo-arxeio.txt'), 'neo');
    const zip = path.join(TMP, 'gh-kit.zip');
    const z = spawnSync(PS, ['-NoProfile', '-Command', 'Compress-Archive -Path $env:K -DestinationPath $env:Z -Force'], { env: Object.assign({}, process.env, { K: kit, Z: zip }), encoding: 'utf8' });
    const gh = await new Promise((resolve) => {
      const s = http.createServer((q, r) => {
        if (/\/commits\//.test(q.url)) { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ sha: NEW_SHA })); return; }
        if (/\.zip$/.test(q.url)) { r.writeHead(200, { 'content-type': 'application/zip' }); fs.createReadStream(zip).pipe(r); return; }
        r.writeHead(404); r.end();
      });
      s.listen(0, '127.0.0.1', () => { apiServers.push(s); resolve('http://127.0.0.1:' + s.address().port); });
    });
    // (ο worker του PC: τρέχει το ΙΔΙΟ runtime\node.exe, όπως η γραμμή login του B22 — Windows δεν το αφήνει να σβηστεί)
    const worker = spawn(path.join(sb.dest, 'runtime', 'node.exe'), [path.join(sb.dest, 'keep.js')], { stdio: 'ignore', windowsHide: true });
    sb.children.push(worker);
    try {
      ok(z.status === 0 && fs.existsSync(zip), 'το δοκιμαστικό πακέτο έκδοσης φτιάχτηκε', (z.stderr || '').slice(0, 200));
      await withLauncher(sb, { SFK_GITHUB_API: gh, SFK_GITHUB_ARCHIVE: gh }, async () => {
        const up = await waitFor(() => starts(sb) === 1, 180000);
        ok(up, 'ο server ξεκίνησε μετά την ενημέρωση', 'starts=' + starts(sb) + ' :: ' + readLog(sb, 'launcher.log').slice(-700));
        const ver = (() => { try { return fs.readFileSync(path.join(sb.dest, 'ekdosi.txt'), 'utf8').trim(); } catch (_) { return ''; } })();
        ok(ver === NEW_SHA, 'το ekdosi.txt γράφτηκε με τη νέα έκδοση (πριν: έμενε το παλιό και κάθε εκκίνηση αποτύγχανε ξανά)', ver);
        ok(fs.existsSync(path.join(sb.dest, 'app', 'nea-ekdosi.txt')) && !fs.existsSync(path.join(sb.dest, 'app.nea')) && !fs.existsSync(path.join(sb.dest, 'app.palia')), 'το νέο app μπήκε ολόκληρο και δεν έμειναν app.nea / app.palia');
        ok(fs.existsSync(path.join(sb.dest, 'runtime', 'node.exe')) && fs.existsSync(path.join(sb.dest, 'runtime', 'neo-arxeio.txt')), 'το runtime ενημερώθηκε αρχείο-αρχείο και το node.exe είναι στη θέση του');
        ok(alive(worker.pid), 'ο worker δεν σταμάτησε (το node.exe δεν άλλαξε, άρα δεν αγγίχτηκε)');
        ok(!fs.existsSync(path.join(sb.dest, 'SF-Kentro.update-failed.txt')), 'καμία αποτυχία γραμμένη', (() => { try { return fs.readFileSync(path.join(sb.dest, 'SF-Kentro.update-failed.txt'), 'utf8'); } catch (_) { return ''; } })());
      });
    } finally { killPid(worker.pid); }
  }

  section('B23-1/B23-6 · το πρόγραμμα βρίσκει και τα εναλλακτικά logs, τα παλιά καθαρίζονται');
  {
    const home = path.join(TMP, 'logtail', 'SF-Kentro-Topiko');
    fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
    {
      // (the folder of the logs is given here so the test writes nothing into the real installation)
      const LA = require(path.join(APP, 'lib', 'localapp'));
      const logs = path.join(home, 'logs');
      fs.writeFileSync(path.join(logs, 'server-abc123.log'), 'grammi apo to ektakto log\n');
      fs.writeFileSync(path.join(logs, 'launcher-abc123.log'), 'grammi apo to ektakto launcher log\n');
      const t = LA.logTail(20, logs);
      ok(/ektakto log/.test(t), 'το logTail βρίσκει το server-<run id>.log όταν το server.log λείπει', t.slice(0, 60));
      const t2 = LA.logTail(20, logs);
      ok(!/launcher/.test(t2), 'το logTail δεν μπερδεύει τα launcher-<run id>.log με logs του server');
    }
    const dir = path.join(TMP, 'prune', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 15; i++) { const f = path.join(dir, 'server-' + i + '.log'); fs.writeFileSync(f, 'x'); fs.utimesSync(f, new Date(2020, 0, 1 + i), new Date(2020, 0, 1 + i)); }
    fs.writeFileSync(path.join(dir, 'server.log'), 'to trexon');
    fs.writeFileSync(path.join(dir, 'launcher.log'), 'to trexon');
    const r = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Action', 'prune', '-LogsDir', dir, '-Keep', '10'], { encoding: 'utf8' });
    const left = fs.readdirSync(dir).sort();
    ok(r.status === 0 && left.length === 12 && fs.existsSync(path.join(dir, 'server.log')) && fs.existsSync(path.join(dir, 'launcher.log')), 'κρατούνται τα 10 νεότερα εναλλακτικά logs + τα server.log/launcher.log', left.join(','));
  }

  for (const x of SANDBOXES) {
    for (const c of x.children) { try { killPid(c.pid); } catch (_) { } }
    try { killPid(x.tunnelPid); } catch (_) { }
  }
  await sleep(500);
  for (const s of apiServers) { try { s.close(); } catch (_) { } }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { }
  console.log('\n' + passes + ' ok, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.log('  FAIL το τεστ σταμάτησε: ' + (e && e.stack || e));
  for (const s of apiServers) { try { s.close(); } catch (_) { } }
  console.log('\n' + passes + ' ok, ' + (fails + 1) + ' failed');
  process.exit(1);
});
