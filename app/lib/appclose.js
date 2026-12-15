'use strict';
/**
 * (14/12, owner: «όταν κλείνει το ταμπ της εφαρμογής να κλείνουν τα πάντα που τρώνε πόρους — node, server, LLM, Ollama —
 * και αν κάνω τερματισμό αλλά και αν κλείσω το ταμπ» · card: «Ναι, όλα κλείνουν», D-14e)
 *
 * - tabWatch: 1 minute after the LAST open screen of the program went away (no live connection, no request), the
 *   program closes by itself — only when it was started from the «SF Kentro» icon (SFK_LOCAL=1), never on a server.
 * - stopOllama: the AI models leave the memory / graphics card (keep_alive 0), then Ollama itself stops (Windows); a mark
 *   is kept so that the next start of the program starts it again (startOllama) — only an Ollama this program stopped.
 */
const fs = require('fs');
const path = require('path');

const IDLE_MS = () => Number(process.env.SFK_TAB_CLOSE_MS) || 60000;

/**
 * o: { open: () => boolean (a screen is there now), close: (why) => void, every?: ms } → { stop, view }
 * Nothing happens before the first screen was seen (the program starting, the window not yet open).
 */
function tabWatch(o) {
  let seen = false, goneAt = 0, done = false;
  const tick = () => {
    if (done) return;
    let open = false;
    try { open = !!o.open(); } catch (_) { open = true; }
    if (open) { seen = true; goneAt = 0; return; }
    if (!seen) return;
    if (!goneAt) { goneAt = Date.now(); return; }
    if (Date.now() - goneAt >= IDLE_MS()) { done = true; o.close('έκλεισε η τελευταία καρτέλα του προγράμματος'); }
  };
  const t = setInterval(tick, o.every || 5000);
  if (t.unref) t.unref();
  return { tick, stop: () => { done = true; clearInterval(t); }, view: () => ({ seen, goneAt, done }) };
}

/**
 * (14/12 owner «όταν κλείνω το ταμπ δεν κλείνουν όλα») Which screens of the program are open now, from what each tab
 * itself says: «I am here» every 20″ and «I am gone» when it closes (tabs: Map id → { at, local }, at 0 = gone).
 * A live connection counts only for a tab that never said anything (a page of an older version): a connection kept
 * by the phone's link after its tab closed, or a tab that said «I am gone», no longer keeps the program open.
 * streams: [{ client, alive, local }] → { open, local, remote, old }
 */
const TAB_ALIVE_MS = () => Number(process.env.SFK_TAB_ALIVE_MS) || 150000;
function screens(tabs, streams, now) {
  const t = now || Date.now(), win = TAB_ALIVE_MS();
  let local = 0, remote = 0, old = 0;
  for (const x of tabs.values()) if (x.at && t - x.at < win) { if (x.local) local++; else remote++; }
  for (const st of streams || []) if (st.alive && !tabs.has(st.client)) old++;
  return { open: local + remote + old > 0, local, remote, old };
}
/** A tab said «here» (gone false) or «gone»: → false for a bad id or too many tabs (nothing is kept then). */
function tabSay(tabs, id, local, gone, now) {
  const t = now || Date.now(), k = String(id || '');
  if (!/^[\w-]{6,40}$/.test(k)) return false;
  for (const [i, x] of tabs) if (t - (x.at || x.goneAt || 0) > 86400000) tabs.delete(i);
  if (!tabs.has(k) && tabs.size >= 500) return false;
  tabs.set(k, gone ? { at: 0, goneAt: t, local: !!local } : { at: t, local: !!local });
  return true;
}

function markFile() {
  let dir = '';
  try { dir = require('./store').dir(); } catch (_) { dir = process.env.SFK_DATA || process.cwd(); }
  return path.join(dir, 'ollama-stopped.txt');
}

async function withTimeout(p, ms) { return Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]); }

/** The models loaded now leave the memory at once (Ollama's own way: keep_alive 0). → names unloaded */
async function unloadModels(url) {
  const base = String(url || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const out = [];
  try {
    const r = await withTimeout(fetch(base + '/api/ps'), 1500);
    if (!r || !r.ok) return out;
    const j = await r.json();
    await Promise.all(((j && j.models) || []).map(async (m) => {
      const name = m.name || m.model;
      if (!name) return;
      const a = await withTimeout(fetch(base + '/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name, keep_alive: 0 }) }), 2000).catch(() => null);
      if (a) out.push(name);
    }));
  } catch (_) { /* Ollama not there */ }
  return out;
}

/**
 * (14/12 «η μνήμη πάει 95%») what Ollama keeps loaded, and where: → [{ name, mb, vramMB, ramMB }] (ramMB = the part in the
 * computer's memory, not the graphics card's). Empty when Ollama is not there.
 */
async function ollamaMemory(url) {
  const base = String(url || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  try {
    const r = await withTimeout(fetch(base + '/api/ps'), 1500);
    if (!r || !r.ok) return [];
    const j = await r.json();
    return ((j && j.models) || []).map((m) => { const mb = Math.round((Number(m.size) || 0) / 1048576), v = Math.round((Number(m.size_vram) || 0) / 1048576); return { name: m.name || m.model || '', mb, vramMB: v, ramMB: Math.max(0, mb - v), until: m.expires_at || '' }; }).filter((x) => x.name);
  } catch (_) { return []; }
}
/**
 * The models Ollama keeps in the COMPUTER's memory (≥ minRamMB of them outside the graphics card) leave it — all but
 * `keep` (the one answering now). The next question loads its model again in seconds. → names unloaded
 */
async function trimOllama(url, o) {
  const opt = o || {};
  const base = String(url || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const out = [];
  for (const m of await ollamaMemory(base)) {
    if (m.ramMB < (opt.minRamMB == null ? 500 : opt.minRamMB)) continue;
    if (opt.keep && (m.name === opt.keep || m.name.split(':')[0] === String(opt.keep).split(':')[0] && m.name.replace(/:latest$/, '') === String(opt.keep).replace(/:latest$/, ''))) continue;
    const a = await withTimeout(fetch(base + '/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: m.name, keep_alive: 0 }) }), 2500).catch(() => null);
    if (a) out.push(`${m.name} (${(m.ramMB / 1024).toFixed(1)} GB)`);
  }
  return out;
}

const run = (cmd, args) => new Promise((res) => { try { require('child_process').execFile(cmd, args, { windowsHide: true, timeout: 4000 }, (err, so) => res({ ok: !err, out: String(so || '') })); } catch (_) { res({ ok: false, out: '' }); } });

/** Models out of memory, then Ollama stopped (Windows: its tray app and its server). → { unloaded, stopped } */
async function stopOllama(url) {
  const unloaded = await unloadModels(url);
  let stopped = false;
  if (process.platform === 'win32') {
    const list = await run('tasklist', ['/FO', 'CSV', '/NH']);
    const had = /"ollama( app)?\.exe"/i.test(list.out);
    if (had) {
      await run('taskkill', ['/IM', 'ollama app.exe', '/F']);
      await run('taskkill', ['/IM', 'ollama.exe', '/F']);
      stopped = true;
      try { const f = markFile(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, new Date().toISOString()); } catch (_) { /* started again by hand */ }
    }
  }
  return { unloaded, stopped };
}

/** At the start of the program: Ollama again, only when this program stopped it (the mark) → 'started' | '' */
function startOllama() {
  const f = markFile();
  if (process.platform !== 'win32' || !fs.existsSync(f)) return '';
  try { fs.unlinkSync(f); } catch (_) { /* once */ }
  const home = process.env.LOCALAPPDATA || '';
  const app = [path.join(home, 'Programs', 'Ollama', 'ollama app.exe'), path.join(home, 'Programs', 'Ollama', 'ollama.exe')].find((x) => { try { return fs.existsSync(x); } catch (_) { return false; } });
  if (!app) return '';
  try {
    const p = require('child_process').spawn(app, /ollama\.exe$/i.test(app) ? ['serve'] : [], { detached: true, stdio: 'ignore', windowsHide: true });
    p.unref();
    return 'started';
  } catch (_) { return ''; }
}

module.exports = { ollamaMemory, trimOllama, screens, tabSay, TAB_ALIVE_MS, tabWatch, unloadModels, stopOllama, startOllama, markFile, IDLE_MS };
