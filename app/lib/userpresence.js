'use strict';
// SF Κέντρο — is someone working on this computer right now? (29/11, the owner: «το AI να δουλεύει όταν δεν κάνω κάτι
// στο PC, και το βράδυ ναι»)
//
// On Windows: the seconds since the last key / mouse movement (GetLastInputInfo of the session the program runs in),
// asked by ONE small PowerShell that stays open and says it every 20″ — no window, no new process every time.
// Elsewhere (or if it cannot be asked): unknown → nothing changes (as before).
//   · active  = someone used the keyboard / mouse in the last 2 minutes, and it is not night
//   · night   = 01:00–08:00 on this computer's clock
//   · AI of the research and the AI's automatic checks: only when not active (idle ≥ 5′ or night) — a question a
//     person asked (a description, a translation) is answered always
const { spawn } = require('child_process');

const NIGHT_FROM = 1, NIGHT_TO = 8;
const ACTIVE_S = 120, AI_IDLE_S = 300;
const PS = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public static class SfkIdle{[StructLayout(LayoutKind.Sequential)]struct L{public uint s;public uint t;}[DllImport(\"user32.dll\")]static extern bool GetLastInputInfo(ref L l);public static long Get(){L l=new L();l.s=(uint)Marshal.SizeOf(l);if(!GetLastInputInfo(ref l))return -1;return ((long)(uint)Environment.TickCount-(long)l.t)/1000;}}'",
  'while($true){ [Console]::Out.WriteLine([SfkIdle]::Get()); [Console]::Out.Flush(); Start-Sleep -Seconds 20 }',
].join('; ');

const st = { idle: null, at: 0, child: null, error: '' };
function start() {
  if (process.platform !== 'win32' || st.child || process.env.SFK_PRESENCE === '0') return;
  try {
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    st.child = c;
    let buf = '';
    c.stdout.on('data', (b) => {
      buf += b;
      const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) { const n = Number(String(l).trim()); if (Number.isFinite(n) && n >= 0) { st.idle = n; st.at = Date.now(); } }
    });
    c.stderr.on('data', (b) => { st.error = String(b).slice(0, 200); });
    c.on('exit', () => { st.child = null; });
    c.unref();
  } catch (e) { st.error = e.message; st.child = null; }
}
function stop() { try { if (st.child) st.child.kill(); } catch (_) { /* gone */ } st.child = null; }
/** Seconds since the last key / mouse movement, or null (not known: not Windows, or not answered in the last minute). */
function idleSec() { return st.at && Date.now() - st.at < 70000 ? st.idle + Math.round((Date.now() - st.at) / 1000) : null; }
function night(d) { const h = (d || new Date()).getHours(); return h >= NIGHT_FROM && h < NIGHT_TO; }
// (30/11, the owner: «κουμπί για τα νυχτερινά, κουμπί για όταν είναι αδρανές, κουμπί για όλα στο φουλ ακόμα κι αν
// χρησιμοποιώ την οθόνη») — three switches per computer, set in Ρυθμίσεις → Σύστημα → the computer's card:
//   night: at night the AI works and the computer goes full (default on)
//   idle:  when nobody uses it for 5′ the AI works (default on)
//   full:  always everything, even while someone works on it (default off)
let when = { night: true, idle: true, full: false };
function normWhen(w) { const x = w && typeof w === 'object' ? w : {}; return { night: x.night !== false, idle: x.idle !== false, full: !!x.full }; }
function setWhen(w) { when = normWhen(w); return when; }
function getWhen() { return Object.assign({}, when); }
function active(d) { if (when.full) return false; const i = idleSec(); return i != null && i < ACTIVE_S && !(when.night && night(d)); }
function aiAllowed(d) {
  if (when.full) return true;
  if (when.night && night(d)) return true;
  const i = idleSec();
  // (not known — not Windows, or not asked yet: as before, allowed — unless «when idle» was switched off)
  if (i == null) return when.idle;
  return when.idle && i >= AI_IDLE_S;
}
/** For the load report and Σύστημα. */
function view(d) { const i = idleSec(); return { idleSec: i, night: night(d), active: active(d), aiAllowed: aiAllowed(d), known: i != null, when: getWhen() }; }
// (tests)
function setIdleForTest(sec) { st.idle = sec; st.at = sec == null ? 0 : Date.now(); }

module.exports = { start, stop, idleSec, night, active, aiAllowed, view, setIdleForTest, setWhen, getWhen, normWhen, NIGHT_FROM, NIGHT_TO, ACTIVE_S, AI_IDLE_S };
