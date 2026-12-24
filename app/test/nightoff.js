'use strict';
// SF Κέντρο (24/12): «Απόψε όχι shutdown» — το Apopse-Oxi-Shutdown.bat τρέχει ΠΡΑΓΜΑΤΙΚΑ σε Windows, με δικές του
// δοκιμαστικές εργασίες στον φάκελο \SFKTest\ του Χρονοδιαγράμματος. Κάθε «shutdown» εδώ έχει μέτρηση 1 ώρας και ακυρώνεται.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const SRC = path.join(__dirname, '..', 'launcher', 'Apopse-Oxi-Shutdown.bat');
const text = fs.readFileSync(SRC, 'utf8');
ok(!/(?<!\r)\n/.test(text), 'the .bat has Windows line ends (a bare LF makes cmd jump to wrong places)');
ok(text.lastIndexOf('#PS-BEGIN') === text.indexOf('#PS-BEGIN') && !/[^\x00-\x7F]/.test(text.slice(0, text.indexOf('#PS-BEGIN'))), 'the part that cmd reads is plain ASCII; Greek only in the part read as UTF-8');
if (process.platform !== 'win32') { console.log('  (τα υπόλοιπα μόνο σε Windows)'); console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0); }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk night off ')); // (a folder with spaces, like «Λήψεις μου»)
const BAT = path.join(TMP, 'Apopse-Oxi-Shutdown.bat'); fs.copyFileSync(SRC, BAT);
const own = path.join(TMP, 'kleise.bat'); fs.writeFileSync(own, '@echo off\r\nshutdown /s /t 3600\r\n');
const ps = (code) => { const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from("$ProgressPreference='SilentlyContinue'\n" + code, 'utf16le').toString('base64')], { encoding: 'utf8' }); return (r.stdout || '').trim() + (r.status ? '\n!' + r.stderr : ''); };
const bat = (arg) => { const r = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${BAT}" ${arg}"`], { encoding: 'utf8', windowsVerbatimArguments: true, timeout: 120000 }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

let now = new Date(); let noon = new Date(now); noon.setHours(12, 0, 0, 0); if (now >= noon) noon.setDate(noon.getDate() + 1);
if (noon - now < 5 * 60000) { sleep(noon - now + 2000); now = new Date(); noon.setDate(noon.getDate() + 1); }
const at = new Date(+now + (noon - now) / 2); const hm = pad(at.getHours()) + ':' + pad(at.getMinutes()); // «the 5 o'clock»: some hour before the next noon
const far = new Date(+noon + 26 * 36e5); const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const T = '\\SFKTest\\';
const clean = () => ps(`Get-ScheduledTask -TaskPath '${T}' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false`);
const info = () => { const o = {}; for (const l of ps(`Get-ScheduledTask -TaskPath '${T}' | ForEach-Object { $n=(Get-ScheduledTaskInfo -TaskName $_.TaskName -TaskPath $_.TaskPath).NextRunTime; $_.TaskName + '|' + $_.State + '|' + $(if($n){$n.ToString('yyyy-MM-ddTHH:mm:ss')}) }`).split(/\r?\n/)) { const [n, s, d] = l.split('|'); if (d !== undefined) o[n] = { state: s, next: d ? new Date(d) : null }; } return o; };
try {
  clean();
  const mk = (name, act, trig, extra) => `Register-ScheduledTask -TaskPath '${T}' -TaskName '${name}' -Action (${act}) -Trigger (${trig}) -User 'SYSTEM' ${extra || ''} | Out-Null\n`;
  const sd = "New-ScheduledTaskAction -Execute 'shutdown.exe' -Argument '/s /t 3600'";
  const daily = `New-ScheduledTaskTrigger -Daily -At '${hm}'`;
  const made = ps(
    mk('kathe mera', sd, daily) +
    mk('diko tou bat', `New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c "${own}"'`, daily, '-Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable)') +
    mk('evdomadiaio', sd, `New-ScheduledTaskTrigger -Weekly -DaysOfWeek ${DAYS.join(',')} -At '${hm}'`) +
    mk('mia fora', sd, `New-ScheduledTaskTrigger -Once -At ([datetime]'${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${hm}:00')`) +
    mk('kathe ora', sd, `New-ScheduledTaskTrigger -Once -At ([datetime]'${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${hm}:00') -RepetitionInterval (New-TimeSpan -Hours 1)`) +
    mk('antigrafo', "New-ScheduledTaskAction -Execute 'notepad.exe'", daily) +
    mk('methavrio', sd, `New-ScheduledTaskTrigger -Weekly -DaysOfWeek ${DAYS[far.getDay()]} -At '${pad(far.getHours())}:00'`));
  const a = info();
  ok(Object.keys(a).length === 7 && ['kathe mera', 'diko tou bat', 'evdomadiaio', 'mia fora', 'kathe ora', 'antigrafo'].every((k) => a[k].next && a[k].next < noon), 'seven test tasks, six of them before the next noon', made + JSON.stringify(a));
  spawnSync('shutdown', ['/s', '/t', '3600']);
  const r = bat('test');
  const pending = spawnSync('shutdown', ['/a']).status === 0;
  ok(r.code === 0 && !pending && /αντίστροφα/.test(r.out), 'a countdown that already ran is cancelled, and the Greek is readable', r.code + ' ' + r.out);
  const b = info();
  const later = (k) => b[k] && b[k].state === 'Ready' && b[k].next > noon && b[k].next - a[k].next === 864e5;
  ok(later('kathe mera'), 'every day at 5: tonight is skipped, tomorrow night runs by itself', JSON.stringify(b['kathe mera']) + r.out);
  ok(later('diko tou bat'), 'a task that runs his own .bat with «shutdown» inside, and «run when missed»: the same', JSON.stringify(b['diko tou bat']));
  ok(later('evdomadiaio'), 'weekly on every day: the same', JSON.stringify(b.evdomadiaio));
  ok(b['mia fora'] && b['mia fora'].state === 'Disabled' && /μία φορά/.test(r.out), 'once, tonight: it does not run', JSON.stringify(b['mia fora']));
  ok(b['kathe ora'] && b['kathe ora'].state === 'Disabled' && /πάτα 2/.test(r.out), 'a kind that cannot start later: switched off whole, and it says how to bring it back', JSON.stringify(b['kathe ora']));
  ok(+b.antigrafo.next === +a.antigrafo.next && b.antigrafo.state === 'Ready' && +b.methavrio.next === +a.methavrio.next, 'a task that shuts nothing down, and a shutdown after tomorrow noon: not touched', JSON.stringify([b.antigrafo, b.methavrio]));
  const r2 = bat('test'); const c = info();
  ok(r2.code === 0 && +c['kathe mera'].next === +b['kathe mera'].next, 'a second double click changes nothing more', r2.out);
  const r3 = bat('test-restore'); const d = info();
  ok(r3.code === 0 && d['kathe ora'].state === 'Ready' && d['mia fora'].state === 'Disabled' && !fs.existsSync(path.join(process.env.ProgramData, 'SF-Kentro-shutdown-off.txt')), '«2» brings back what was switched off', r3.out + JSON.stringify(d['kathe ora']));
} finally { clean(); spawnSync('shutdown', ['/a']); try { fs.unlinkSync(own); fs.unlinkSync(BAT); fs.rmdirSync(TMP); } catch (_) { /* a temp folder */ } }
console.log(`\n${passes} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
