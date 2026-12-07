'use strict';
/**
 * (7/12/2026) ONE worker supervisor per pairing on a computer. Two supervisors of the same pairing (the login line of
 * Windows plus a copy started by the installer or by hand) ran two pools of runners: twice the processes, and twice the
 * pace of the searches — each supervisor paces only its own runners, so the engines saw double and refused sooner.
 *
 * The lock is a listening pipe (Windows: a named pipe; elsewhere: a socket file in the worker's folder). The operating
 * system lets it go the moment the process ends, however it ends: never a lock left behind by a crash, never a
 * process id that another program took meanwhile. A socket file left by a crash on Linux/macOS is proved dead (nothing
 * answers) and taken again.
 *
 * take(home) → Promise<{ ok: true, close() } | { ok: false }>
 */
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

function addressOf(home) {
  const h = crypto.createHash('sha256').update(path.resolve(String(home || '')).toLowerCase()).digest('hex').slice(0, 16);
  return process.platform === 'win32' ? '\\\\.\\pipe\\sf-kentro-worker-' + h : path.join(String(home), '.supervisor.sock');
}

function listen(addr) {
  return new Promise((resolve) => {
    const s = net.createServer((c) => { c.end('sf-kentro-worker\n'); });
    s.once('error', (e) => resolve({ err: e }));
    s.listen(addr, () => { s.unref(); resolve({ server: s }); });
  });
}
function answers(addr) {
  return new Promise((resolve) => {
    const c = net.connect(addr);
    const done = (v) => { try { c.destroy(); } catch (_) { /* gone */ } resolve(v); };
    c.setTimeout(1500, () => done(false));
    c.once('data', () => done(true));
    c.once('error', () => done(false));
  });
}

async function take(home) {
  const addr = addressOf(home);
  try { if (process.platform !== 'win32') fs.mkdirSync(String(home), { recursive: true }); } catch (_) { /* listen says */ }
  let r = await listen(addr);
  if (r.err && r.err.code === 'EADDRINUSE') {
    if (await answers(addr)) return { ok: false, addr };
    // (Linux/macOS: the socket file of a supervisor that crashed — nothing answers: it is taken again)
    if (process.platform !== 'win32') { try { fs.unlinkSync(addr); } catch (_) { /* gone */ } r = await listen(addr); }
  }
  // (any other trouble with the lock never stops the work: the supervisor runs, as before there was a lock)
  if (!r.server) return { ok: true, addr, weak: true, close() {} };
  return { ok: true, addr, close() { try { r.server.close(); } catch (_) { /* closed */ } } };
}

module.exports = { take, addressOf };
