'use strict';
// JSON files in a data folder (default: Documents\SF-Kentro). Atomic writes, in-memory cache, daily backups.
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const cache = new Map();
let dataDir = null;

function appConfigDir() {
  const base = process.env.APPDATA || path.join(os.homedir(), '.config');
  return path.join(base, 'SF-Kentro');
}
function configPath() { return path.join(appConfigDir(), 'config.json'); }

function documentsDir() {
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', 'Personal'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
      const m = out.match(/Personal\s+REG_(?:EXPAND_)?SZ\s+(.+)/);
      if (m) {
        const p = m[1].trim().replace(/%([^%]+)%/g, (x, v) => process.env[v] || process.env[v.toUpperCase()] || x);
        if (fs.existsSync(p)) return p;
      }
    } catch (_) { /* fall back */ }
  }
  const d = path.join(os.homedir(), 'Documents');
  return fs.existsSync(d) ? d : os.homedir();
}

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch (_) { return {}; }
}
function writeConfig(c) {
  fs.mkdirSync(appConfigDir(), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(c, null, 2));
}

function canWrite(d) {
  try {
    fs.mkdirSync(d, { recursive: true });
    const probe = path.join(d, '.write-test');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch (_) { return false; }
}

/** Pick the data folder: saved choice → Documents\SF-Kentro → AppData → next to the program. */
function init() {
  const cfg = readConfig();
  const candidates = [process.env.SFK_DATA, cfg.dataDir];
  try { candidates.push(path.join(documentsDir(), 'SF-Kentro')); } catch (_) { /* ignore */ }
  candidates.push(path.join(process.env.LOCALAPPDATA || appConfigDir(), 'SF-Kentro-data'));
  candidates.push(path.join(path.dirname(process.execPath), 'SF-Kentro-data'));
  candidates.push(path.join(os.tmpdir(), 'SF-Kentro-data'));
  for (const c of candidates) {
    if (!c) continue;
    if (canWrite(c)) {
      dataDir = c;
      try { fs.mkdirSync(path.join(dataDir, 'exports'), { recursive: true }); } catch (_) { /* ignore */ }
      return dataDir;
    }
  }
  throw new Error('Δεν βρέθηκε φάκελος όπου μπορεί να γράψει το πρόγραμμα (Έγγραφα / AppData).');
}
function dir() { return dataDir || init(); }

/** Move the data folder (e.g. to OneDrive so both stores share it). Copies files when the target is empty. */
function setDataDir(target) {
  flushSoon(); // (7/12) the saves that wait a moment go first
  target = path.resolve(String(target || '').trim());
  if (!target) throw new Error('Δώσε φάκελο.');
  fs.mkdirSync(target, { recursive: true });
  const cur = dir();
  const targetHasData = fs.existsSync(path.join(target, 'settings.json'));
  if (!targetHasData && path.resolve(cur) !== target) {
    for (const f of fs.readdirSync(cur)) {
      if (f.endsWith('.json')) fs.copyFileSync(path.join(cur, f), path.join(target, f));
    }
  }
  const cfg = readConfig(); cfg.dataDir = target; writeConfig(cfg);
  forgetAll();
  dataDir = target;
  fs.mkdirSync(path.join(dataDir, 'exports'), { recursive: true });
  return { dataDir, usedExisting: targetHasData };
}

function file(name) { return path.join(dir(), name + '.json'); }

// A file that does not exist (yet) is remembered as MISSING, never as some caller's default: two callers can ask
// for the same file with different defaults (e.g. null and an empty list) and each must get its own.
const MISSING = Symbol('missing');
function fresh(def) { return typeof def === 'function' ? def() : (def === undefined || def === null ? null : JSON.parse(JSON.stringify(def))); }

function read(name, def) {
  if (cache.has(name)) { const c = cache.get(name); return c === MISSING ? fresh(def) : c; }
  let raw = null, v;
  // (23/12) three different things, never mixed up again: the file is not there / the disk does not give it NOW / it is
  //  damaged. Before, all three meant «no data»: one moment of the antivirus holding fixes.json, and the next approval
  //  wrote ONE decision over the 301 that were there.
  try { raw = readRetry(file(name)); } catch (e) { if (e.code !== 'ENOENT') throw notReadable(name, e); }
  if (raw !== null) { try { v = JSON.parse(raw); } catch (_) { v = fromCopy(name, 'damaged'); } } else v = fromCopy(name, 'missing');
  if (v === null || v === undefined) v = MISSING; // an empty ("null") file counts as missing
  cache.set(name, v);
  return v === MISSING ? fresh(def) : v;
}
/** The file's text; held for a moment by another program (antivirus, backup, indexer): asked again, up to ~1,7″. */
function readRetry(f) {
  for (let t = 0; ; t++) {
    try { return fs.readFileSync(f, 'utf8'); } catch (e) {
      if (!RENAME_LOCKED.has(e.code) || t >= RENAME_WAITS.length) throw e;
      napSync(RENAME_WAITS[t]);
    }
  }
}
/** Still not given: an error, NEVER «there is no data» (nothing is remembered: the next ask reads it again). */
function notReadable(name, e) {
  tell({ severity: 'error', service: 'server', code: 'DATA_LOCKED', message: `Το αρχείο δεδομένων «${name}» δεν διαβάζεται τώρα (${e.code || e.message}): κάποιο άλλο πρόγραμμα το κρατά. Τίποτα δεν γράφτηκε πάνω του.` });
  return Object.assign(new Error(`Το αρχείο δεδομένων «${name}» το κρατά αυτή τη στιγμή άλλο πρόγραμμα (antivirus / αντίγραφα). Τίποτα δεν χάθηκε και τίποτα δεν άλλαξε· δοκίμασε ξανά σε λίγο.`), { code: e.code, locked: true });
}
// what went wrong with a data file, told to the log of the program (later: the log itself is a data file)
function tell(ev) { setImmediate(() => { try { require('./events').record(ev); } catch (_) { /* the log never breaks a reading */ } }); }
/**
 * Is this the whole text of a data file? Cheap, for files of any size: no NUL byte (a file whose bytes never reached the
 * disk before a power cut is all or part zeros — JSON never has one) and it begins and ends as JSON does.
 */
function whole(buf) {
  if (!buf || !buf.length || buf.includes(0)) return false;
  let a = 0, b = buf.length - 1;
  while (a < b && buf[a] <= 32) a++;
  while (b > a && buf[b] <= 32) b--;
  const p = String.fromCharCode(buf[a]) + String.fromCharCode(buf[b]);
  if (p === '{}' || p === '[]' || p === '""') return true;
  if (/[{}[\]"]/.test(p)) return false; // cut in the middle
  if (b - a > 40) return false; // (a number, true, false, null: never this long)
  try { JSON.parse(buf.toString('utf8', a, b + 1)); return true; } catch (_) { return false; }
}
/**
 * (23/12) A data file that is damaged (a power cut in the middle of a save, a bad disk), or that disappeared while the
 * last daily copy has it (put aside by the antivirus): it is brought back from the newest daily copy that opens, put in
 * its place, and said in the Συμβάντα — before, the program went on with no data at all while a good copy lay next to it.
 * The damaged file is kept beside it (.broken-…). → the value, or null (nothing to bring back: the default, as before).
 */
function fromCopy(name, why) {
  const f = file(name);
  if (why === 'missing' && !lastCopyHas(name)) return null;
  if (why === 'damaged') { try { fs.copyFileSync(f, f + '.broken-' + Date.now()); pruneBroken(name); } catch (_) { /* fine */ } }
  for (const day of listBackups()) {
    let raw = null, v = null;
    try { raw = zlib.gunzipSync(fs.readFileSync(path.join(dir(), 'backups', day, name + '.json.gz'))); v = JSON.parse(raw.toString('utf8')); } catch (_) { continue; }
    if (v === null) continue;
    try { putFile(f, raw); } catch (_) { /* the value is good all the same: the next save writes it */ }
    bump(name);
    tell({ severity: 'error', service: 'server', code: why === 'damaged' ? 'DATA_REPAIRED' : 'DATA_BROUGHT_BACK', message: `Το αρχείο δεδομένων «${name}» ${why === 'damaged' ? 'ήταν χαλασμένο (διακοπή ρεύματος ή δίσκος)' : 'έλειπε (πιθανό: καραντίνα antivirus)'} και επανήλθε από το αντίγραφο της ${day}. Ό,τι άλλαξε μετά από εκείνο το αντίγραφο έλεγξέ το.` });
    for (const fn of listeners) { try { fn(name); } catch (_) { /* a listener never breaks a reading */ } }
    return v;
  }
  if (why === 'damaged') tell({ severity: NO_BACKUP.test(name + '.json') ? 'warn' : 'error', service: 'server', code: 'DATA_DAMAGED', message: `Το αρχείο δεδομένων «${name}» ήταν χαλασμένο και δεν υπάρχει αντίγραφο που να ανοίγει${NO_BACKUP.test(name + '.json') ? ' (ξαναφτιάχνεται μόνο του)' : ''}. Το χαλασμένο κρατήθηκε δίπλα του (.broken-…).` });
  return null;
}
// the names in the newest daily copy, read once a minute (many optional files are simply not there yet)
let copyNames = { at: 0, root: '', set: null };
function lastCopyHas(name) {
  const root = path.join(dir(), 'backups');
  if (!copyNames.set || copyNames.root !== root || Date.now() - copyNames.at > 60000) {
    let set = new Set();
    try { const d = listBackups()[0]; if (d) set = new Set(fs.readdirSync(path.join(root, d))); } catch (_) { /* no copies */ }
    copyNames = { at: Date.now(), root, set };
  }
  return copyNames.set.has(name + '.json.gz');
}
function pruneBroken(name) {
  const all = fs.readdirSync(dir()).filter((x) => x.startsWith(name + '.json.broken-')).sort();
  while (all.length > 3) { try { fs.rmSync(path.join(dir(), all.shift()), { force: true }); } catch (_) { /* fine */ } }
}
/** Bytes to a data file: whole or not at all, and really on the disk before they take the old file's place. */
function putFile(f, bytes) {
  const tmp = f + '.tmp-' + process.pid + '-p' + (++tmpSeq);
  try {
    const fd = fs.openSync(tmp, 'w');
    try { let at = 0; const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes); while (at < b.length) at += fs.writeSync(fd, b, at, b.length - at); syncFd(fd); } finally { fs.closeSync(fd); }
    renameSync(tmp, f);
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch (_) { /* gone */ } throw e; }
}
/**
 * (23/12) The bytes really on the disk BEFORE the new file takes the old one's place. Without it a power cut could leave
 * the new name on zeros (Windows and Linux write names first, contents seconds later) — the old good file already gone.
 * A file saved again and again (the research) pays for it once a second; in between it is flushed right after.
 */
const FSYNC = process.env.SFK_FSYNC !== '0';
const synced = new Map(); // name → when it was last flushed
function syncFd(fd) { if (!FSYNC) return; const t = performance.now(); try { fs.fsyncSync(fd); } catch (_) { /* a disk that cannot: as before */ } try { require('./perfstats').storeSync(performance.now() - t); } catch (_) { /* a counter only */ } }
function syncDue(name) { const t = Date.now(); if (t - (synced.get(name) || 0) < 1000) { syncLater(name); return false; } synced.set(name, t); return true; }
const syncTimers = new Map();
function syncLater(name) {
  if (!FSYNC || syncTimers.has(name)) return;
  const t = setTimeout(() => { syncTimers.delete(name); syncPath(file(name)).catch(() => {}); }, 1000);
  if (t.unref) t.unref();
  syncTimers.set(name, t);
}
/** The same without stopping the program (a big file: the disk may take a second). */
// (31/12) Windows does not replace a file that is open — also when WE hold it open. A save that came while this flush was
// on its way waited 1.7″ for itself (its short waits stop the very thread that would close the file) and then failed with
// EPERM: the screen stood still and the press was lost. So a save first lets go of the flush of the file it replaces: those
// bytes are being replaced anyway, and the new ones have their own flush.
const flushing = new Map(); // path → fd
function letGo(f) { const fd = flushing.get(f); if (fd === undefined) return; flushing.delete(f); try { fs.closeSync(fd); } catch (_) { /* closed */ } }
function syncPath(f) {
  if (!FSYNC) return Promise.resolve();
  return new Promise((done) => {
    letGo(f);
    let fd;
    try { fd = fs.openSync(f, 'r+'); } catch (_) { return done(); } // (gone / not possible: as before)
    flushing.set(f, fd);
    fs.fsync(fd, () => { if (flushing.get(f) === fd) letGo(f); done(); });
  });
}

/**
 * (31/12, B239) A data file whole in memory, WITHOUT holding it open between the pieces. Whoever read one as a stream (the
 * daily copy, the database, GitHub, the check at the start) had it open while the program did other things: a save of the
 * same file then waited for itself — its short waits stop the very thread that would close the file — and failed with EPERM.
 * Here each piece is opened, read and closed in one go; a file replaced in between is read again from its beginning.
 */
const PIECE = 8 << 20;
async function snapshot(f) {
  for (let t = 0; t < 5; t++) {
    let buf = null, at = 0, id = '';
    for (;;) {
      const fd = fs.openSync(f, 'r');
      try {
        const s = fs.fstatSync(fd, { bigint: true });
        const now = s.ino + '|' + s.size + '|' + s.mtimeNs;
        if (buf === null) { id = now; buf = Buffer.allocUnsafe(Number(s.size)); } else if (now !== id) { buf = null; break; }
        const end = Math.min(buf.length, at + PIECE);
        while (at < end) { const n = fs.readSync(fd, buf, at, end - at, at); if (!n) break; at += n; }
        if (at < end) { buf = null; break; }
      } finally { fs.closeSync(fd); }
      if (at >= buf.length) return buf;
      await new Promise((r) => setImmediate(r));
    }
    await new Promise((r) => setImmediate(r));
  }
  return fs.readFileSync(f); // (saved again and again: in one go)
}
/** The bytes given on piece by piece, so that a hash or a compression never stops the program for long. */
async function* inPieces(buf) { for (let at = 0; at < buf.length; at += 1 << 20) { yield buf.subarray(at, at + (1 << 20)); await new Promise((r) => setImmediate(r)); } }

// who wants to know about every change (live updates on the other PCs)
const listeners = new Set();
function onWrite(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// Every file has a version that grows with each save: what was calculated from a file is still good while the
// version is the same (the object in memory can be changed in place, so comparing objects is not enough).
const versions = new Map();
let epoch = 1;
function ver(name) { return epoch * 1e9 + (versions.get(name) || 0); }
let writes = 0;
function bump(name) { versions.set(name, (versions.get(name) || 0) + 1); if (name !== 'sessions') writes++; }
/** Grows with every save of any file (the open sessions aside): one number for "is this answer still good?". */
function stamp() { return epoch * 1e9 + writes; }
/** Everything was replaced from outside (restore): every version changes. */
// (23/12) …and a big file still being written in slices is dropped too: its older value must never land on what was restored
function forgetAll() { for (const e of soon.values()) clearTimeout(e.timer); soon.clear(); for (const n of lines.keys()) bump(n); cache.clear(); epoch++; }

// (7/12) every whole-file save counted (how many, bytes, ms on the main thread — lib/perfstats.js)
const { performance } = require('perf_hooks');
function perfWrite(name, bytes, ms) { try { require('./perfstats').storeWrite(name, bytes, ms); } catch (_) { /* a counter only */ } }
// (14/12 owner's PC: «EPERM: operation not permitted, rename '…fixes.json.tmp-15416-s24' -> '…fixes.json'», also 9/12 in
//  derived-fixes.json) on Windows the replace of a file fails for a moment while another program has it open — the
//  antivirus or the search indexer looking at the file just written, a backup / OneDrive — with EPERM / EBUSY / EACCES.
//  One such moment made the whole save fail (a decision lost, the error on the screen). The move is tried again with
//  short waits (as graceful-fs does): ~2″ on the main thread for a save, ~10″ in the background; only then the error.
const RENAME_LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);
const RENAME_WAITS = [5, 10, 20, 40, 80, 120, 200, 300, 400, 500];
function napSync(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (_) { /* no wait: try at once */ } }
function renameSync(tmp, f) {
  letGo(f);
  for (let t = 0; ; t++) {
    try { fs.renameSync(tmp, f); return; } catch (e) {
      if (!RENAME_LOCKED.has(e.code) || t >= RENAME_WAITS.length) throw e;
      napSync(RENAME_WAITS[t]);
    }
  }
}
/** `still()` false = a newer value (or a restore) came while waiting: this one is not put in place. → was it? */
async function renameAsync(tmp, f, still) {
  for (let t = 0; ; t++) {
    if (still && !still()) { fs.rmSync(tmp, { force: true }); return false; }
    letGo(f);
    try { fs.renameSync(tmp, f); return true; } catch (e) {
      if (!RENAME_LOCKED.has(e.code) || t >= RENAME_WAITS.length + 8) throw e;
      await new Promise((r) => setTimeout(r, RENAME_WAITS[Math.min(t, RENAME_WAITS.length - 1)] * (t >= RENAME_WAITS.length ? 2 : 1)));
    }
  }
}
function write(name, value) {
  { const e = soon.get(name); if (e) { clearTimeout(e.timer); soon.delete(name); } } // (this save replaces a waiting one)
  cache.set(name, value);
  bump(name);
  const f = file(name);
  const tmp = f + '.tmp-' + process.pid + '-s' + (++tmpSeq);
  const t0 = performance.now();
  try {
    let bytes = 0;
    const sync = syncDue(name);
    if (isBig(value)) { writeStreamed(tmp, value, sync); try { bytes = fs.statSync(tmp).size; } catch (_) { bytes = 0; } } else { const text = JSON.stringify(value); bytes = text.length; const fd = fs.openSync(tmp, 'w'); try { fs.writeFileSync(fd, text); if (sync) syncFd(fd); } finally { fs.closeSync(fd); } }
    renameSync(tmp, f);
    perfWrite(name, bytes, performance.now() - t0);
  } catch (e) {
    // (7/12) the disk refused (full, or the file held by another program — antivirus / backup on Windows): memory must
    // not keep a value the disk does not have. Before, the screen showed a decision «saved» that a restart lost, and an
    // export marked «in a file» whose file was never given. The file is read again from disk (the value that is really
    // saved; an update() changes the object in memory in place, so only a fresh read is the truth), and the version
    // moves so that nothing calculated from the refused value is kept. The caller gets the error.
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* nothing was written */ }
    cache.delete(name);
    bump(name);
    throw e;
  }
  for (const fn of listeners) { try { fn(name); } catch (_) { /* a listener never breaks a save */ } }
  return value;
}
/**
 * The same save for a big file, in pieces with pauses (`rest`: an async function called between pieces), so the
 * program keeps answering while 30 MB are written. The new value is used at once; the file follows.
 */
// Writes in slices can overlap (two results of the research arrive together). Each file has its own line of writes,
// each write its own temporary file, and a write that a newer one overtook is not put in place (the newer value
// is, or will be): an older value never replaces a newer one.
const lines = new Map();   // name → the promise of the last write in its line
let tmpSeq = 0;
function writeAsync(name, value, rest) {
  cache.set(name, value);
  bump(name);
  const mine = versions.get(name);
  const prev = lines.get(name) || Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    if (versions.get(name) !== mine) return; // a newer value was written meanwhile: nothing to do
    const f = file(name);
    const tmp = f + '.tmp-' + process.pid + '-' + (++tmpSeq);
    try {
      const g = streamGen(tmp, value);
      let t = Date.now(), busy = 0, t1 = performance.now();
      for (;;) { const r = g.next(); if (r.done) break; if (rest && Date.now() - t >= 12) { busy += performance.now() - t1; await rest(); t = Date.now(); t1 = performance.now(); } }
      busy += performance.now() - t1;
      try { perfWrite(name + ' (σε φέτες)', fs.statSync(tmp).size, busy); } catch (_) { /* a counter only */ }
      const still = () => versions.get(name) === mine;
      if (still()) await syncPath(tmp); // (on the disk before it takes the old file's place — without stopping the program)
      if (!await renameAsync(tmp, f, still)) return; // overtaken while writing
    } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch (_) { /* gone */ } throw e; }
    for (const fn of listeners) { try { fn(name); } catch (_) { /* a listener never breaks a save */ } }
  });
  lines.set(name, run);
  run.finally(() => { if (lines.get(name) === run) lines.delete(name); }).catch(() => {});
  return run.then(() => value);
}

// A catalog (thousands of products with their descriptions) as ONE string would need hundreds of MB on a small
// cloud machine (Greek text takes 2 bytes a letter in memory). Big lists are written item by item instead:
// the file is exactly the same JSON.
// (7/12) a keyed map of ≥500 entries (web-codes.products, market: one entry per product) is big too: written entry by
// entry, in slices — the same bytes as JSON.stringify, never one string of 15 MB on the server's only thread
const BIG_MAP = 500;
function plainMap(v) { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype || typeof v.toJSON === 'function') return false; let n = 0; for (const k in v) if (++n >= BIG_MAP) return true; return false; }
function isBig(v) {
  if (!v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.length >= 500;
  if (plainMap(v)) return true;
  for (const k in v) if ((Array.isArray(v[k]) && v[k].length >= 500) || plainMap(v[k])) return true;
  return false;
}
// Each item of a big list goes on its own line (",item" after the first): the file is still plain JSON, and it
// can also be read back line by line, in pieces (readAsync).
function* streamGen(target, value, sync) {
  const fd = fs.openSync(target, 'w');
  try {
    let buf = '';
    const flush = () => { if (buf) { fs.writeSync(fd, buf); buf = ''; } };
    const big = (v) => Array.isArray(v) && v.length >= 500;
    function* list(arr) {
      buf += '[\n';
      for (let i = 0; i < arr.length; i++) {
        const x = JSON.stringify(arr[i]);
        buf += (i ? ',' : '') + (x === undefined ? 'null' : x) + '\n';
        if (buf.length > 1 << 19) { flush(); yield; }
      }
      buf += ']';
    }
    // a keyed map: «"key":value» one after the other, no new lines (the file is exactly what JSON.stringify gives)
    function* map(obj, top) {
      buf += '{';
      let first = true;
      for (const k of Object.keys(obj)) {
        const v = obj[k];
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
        buf += (first ? '' : ',') + JSON.stringify(k) + ':';
        first = false;
        if (top && big(v)) yield* list(v);
        else if (top && plainMap(v)) yield* map(v, false);
        else buf += JSON.stringify(v);
        if (buf.length > 1 << 19) { flush(); yield; }
      }
      buf += '}';
    }
    if (big(value)) yield* list(value);
    else yield* map(value, true);
    flush();
    if (sync) syncFd(fd);
  } finally { fs.closeSync(fd); }
}
function writeStreamed(target, value, sync) { const g = streamGen(target, value, sync); while (!g.next().done); }

/**
 * Read a big file in pieces with pauses (`rest`), list items line by line: the program keeps answering while a
 * 30 MB catalog is loaded. Files of older versions (everything on one line) are read in one go, as before.
 */
async function readAsync(name, def, rest) {
  if (cache.has(name)) { const c = cache.get(name); return c === MISSING ? fresh(def) : c; }
  let all;
  try { all = await snapshot(file(name)); } catch (_) { return read(name, def); }
  if (cache.has(name)) { const c = cache.get(name); return c === MISSING ? fresh(def) : c; } // (saved meanwhile)
  let skeleton = '', cur = null, n = 0, size = 0;
  let parts = []; // the pieces of the line being read (a file saved by an older version is one line of 30 MB)
  const lists = [];
  const { StringDecoder } = require('string_decoder');
  const dec = new StringDecoder('utf8');
  const line = (l) => {
    if (cur) {
      if (l[0] === ']') { cur = null; skeleton += l; } else { cur.push(JSON.parse(l[0] === ',' ? l.slice(1) : l)); n++; }
    } else if (l.endsWith('[')) { cur = []; lists.push({ key: (l.match(/"((?:[^"\\]|\\.)*)":\[$/) || [])[1], items: cur }); skeleton += l; } else skeleton += l;
  };
  try {
    let t = Date.now();
    for (;;) {
      const piece = all.subarray(size, size + (1 << 18)), got = piece.length;
      if (!got) break;
      const text = dec.write(piece);
      let from = 0;
      for (;;) {
        const i = text.indexOf('\n', from);
        if (i < 0) break;
        const l = text.slice(from, i);
        if (parts.length) { parts.push(l); line(parts.join('')); parts = []; } else line(l);
        from = i + 1;
      }
      if (from < text.length) parts.push(from ? text.slice(from) : text);
      size += got;
      // no line breaks at all: a file of an older version, read the plain way (once; the next save writes it in lines)
      if (!n && !skeleton && size > (1 << 21)) { if (rest) await rest(); return read(name, def); }
      if (rest && Date.now() - t >= 12) { await rest(); t = Date.now(); if (cache.has(name)) return cache.get(name) === MISSING ? fresh(def) : cache.get(name); }
    }
    parts.push(dec.end());
    const last = parts.join('');
    if (last) line(last);
    let v = JSON.parse(skeleton);
    if (Array.isArray(v) && lists.length === 1 && lists[0].key === undefined) v = lists[0].items;
    else for (const l of lists) if (l.key !== undefined) v[JSON.parse('"' + l.key + '"')] = l.items;
    if (v === null) return read(name, def);
    if (!cache.has(name)) cache.set(name, v);
    return cache.get(name) === MISSING ? fresh(def) : cache.get(name);
  } catch (_) {
    return read(name, def); // anything odd: the plain way decides (and keeps a copy of a broken file)
  }
}

function update(name, def, fn) {
  const v = read(name, def);
  const r = fn(v);
  return write(name, r === undefined ? v : r);
}

// (7/12, docs/BENCHMARK-RESEARCH.md) A save that may wait a moment: memory has the new value at once (every read, every
// screen sees it), the disk gets it within `ms` — many changes of one busy file (the research's results, one product
// at a time, each rewriting the whole file) become ONE write. Waiting saves are written before a backup / a pack / a
// change of folder, and when the program ends (also on an error that ends it); a restore from outside drops them (the
// restored files win). At most `ms` of results can be lost if the computer loses power — the research does them again.
const soon = new Map(); // name → { timer, forget }
function writeSoon(name, value, ms, o) {
  cache.set(name, value);
  bump(name);
  let e = soon.get(name);
  if (!e) {
    e = { timer: setTimeout(() => flushOne(name, true), Math.max(50, Number(ms) || 3000)) };
    if (e.timer.unref) e.timer.unref();
    soon.set(name, e);
  }
  e.forget = !!(o && o.forget);
  return value;
}
function updateSoon(name, def, fn, ms, o) {
  const v = read(name, def);
  const r = fn(v);
  return writeSoon(name, r === undefined ? v : r, ms, o);
}
const restNow = () => new Promise((x) => setImmediate(x));
function flushOne(name, sliced) {
  const e = soon.get(name);
  if (!e) return;
  soon.delete(name);
  clearTimeout(e.timer);
  const v = cache.get(name);
  if (v === undefined || v === MISSING) return;
  const forgetAfter = () => { if (e.forget && !soon.has(name) && !lines.has(name)) cache.delete(name); };
  // (by its timer: a big file in slices, the program answering in between; the value written is the one of now —
  //  a newer save overtakes it, lib/store.js writeAsync)
  if (sliced && isBig(v)) { const at = epoch; writeAsync(name, v, restNow).then(() => { tries.delete(name); forgetAfter(); }, (err) => again(name, v, e, err, at)); return; }
  try { write(name, v); tries.delete(name); } catch (err) { again(name, v, e, err, epoch); return; }
  forgetAfter();
}
/**
 * (23/12) The disk refused a waiting save (full, held by the antivirus): before, one line in the log and the results of
 * the research were gone. Now memory keeps them and the save is tried again — 5″, 10″, 20″ … at most every 2′ — until it
 * is done (a newer value takes its place); said in the Συμβάντα from the 3rd time.
 */
const tries = new Map();
function again(name, v, e, err, at) {
  console.error('save ' + name + ':', err.message);
  if (at !== epoch) return; // (everything was replaced by a restore meanwhile)
  if (soon.has(name)) return; // a newer value waits already
  if (!cache.has(name)) cache.set(name, v);
  const n = (tries.get(name) || 0) + 1;
  tries.set(name, n);
  if (n === 3) tell({ severity: 'error', service: 'server', code: 'SAVE_RETRY', message: `Το αρχείο δεδομένων «${name}» δεν γράφεται στον δίσκο (${err.code || err.message}): τα νέα στοιχεία μένουν στη μνήμη και η αποθήκευση ξαναδοκιμάζει μόνη της. Έλεγξε τον χώρο στον δίσκο / το antivirus.` });
  const x = { timer: setTimeout(() => flushOne(name, true), Math.min(120000, (Number(process.env.SFK_SAVE_RETRY_MS) || 5000) * Math.pow(2, n - 1))), forget: e.forget };
  if (x.timer.unref) x.timer.unref();
  soon.set(name, x);
}
/** Every waiting save, now (before a backup, a pack, the end of the program). */
function flushSoon() { for (const n of [...soon.keys()]) flushOne(n); }
/** How many saves wait (for the screens of the system). */
function pendingSoon() { return soon.size; }
process.on('exit', () => { try { flushSoon(); } catch (_) { /* the end anyway */ } });

/** Does the file exist (saved at least once)? */
function exists(name) { read(name); return cache.get(name) !== MISSING; }

/** Is the file in memory already (reading it costs nothing)? */
function loaded(name) { return cache.has(name); }

/** Drop a big file from memory (it is read again from disk when needed). */
function forget(name) { if (soon.has(name)) flushOne(name); cache.delete(name); }

function exportPath(fname) {
  const safe = String(fname).replace(/[\\/:*?"<>|]+/g, '-');
  return path.join(dir(), 'exports', safe);
}

// Files that are only copies of something that can be read again (competitors' catalogs, supplier pages,
// learned words, sessions) are not backed up; the rest is compressed (JSON shrinks about 10×).
const NO_BACKUP = /^(comp-.+|enrich-cache|accents|types|sessions|derived-.+|catalog-meta)\.json$/;
function backup(keep) {
  flushSoon(); // (7/12) the saves that wait a moment go first
  const day = new Date().toISOString().slice(0, 10);
  const root = path.join(dir(), 'backups');
  const bdir = path.join(root, day);
  if (fs.existsSync(bdir)) return null;
  fs.mkdirSync(bdir, { recursive: true });
  for (const f of fs.readdirSync(dir())) {
    if (!f.endsWith('.json') || NO_BACKUP.test(f)) continue;
    fs.writeFileSync(path.join(bdir, f + '.gz'), zlib.gzipSync(fs.readFileSync(path.join(dir(), f)), { level: 6 }));
  }
  return prune(root, keep, bdir);
}
/**
 * The same daily copy without stopping the program: one file at a time, compressed as a stream (60 MB of products
 * compressed in one go froze everything for a second on a PC — ten on a small cloud machine).
 */
async function backupAsync(keep) {
  flushSoon(); // (7/12) the saves that wait a moment go first
  const day = new Date().toISOString().slice(0, 10);
  const root = path.join(dir(), 'backups');
  const bdir = path.join(root, day);
  if (fs.existsSync(bdir)) return null;
  const tmp = bdir + '.part';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const { pipeline } = require('stream/promises');
  // (30/11, the shop's PC: «κανένα ημερήσιο αντίγραφο» for days — on Windows a file being written at that moment, or the
  // antivirus scanning a fresh file, refuses to be opened / moved (EBUSY / EPERM / EACCES), and ONE such file made the
  // whole copy fail every hour, in silence) — a busy file is tried again, then left out and SAID; the folder is moved
  // with a few tries, else copied
  const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);
  const skipped = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const f of fs.readdirSync(dir())) {
    if (!f.endsWith('.json') || NO_BACKUP.test(f)) continue;
    for (let t = 0; ; t++) {
      try { await pipeline(inPieces(await snapshot(path.join(dir(), f))), zlib.createGzip({ level: 6 }), fs.createWriteStream(path.join(tmp, f + '.gz'))); break; } catch (e) {
        if (e.code === 'ENOENT') break;
        if (LOCKED.has(e.code) && t < 2) { await wait(400 * (t + 1)); continue; }
        if (LOCKED.has(e.code)) { skipped.push(f.replace(/\.json$/, '')); try { fs.rmSync(path.join(tmp, f + '.gz'), { force: true }); } catch (_) { /* fine */ } break; }
        throw e;
      }
    }
  }
  for (let t = 0; ; t++) {
    try { fs.renameSync(tmp, bdir); break; } catch (e) { // whole or not at all
      if (LOCKED.has(e.code) && t < 5) { await wait(500 * (t + 1)); continue; }
      if (!LOCKED.has(e.code)) throw e;
      fs.cpSync(tmp, bdir + '.copy', { recursive: true });
      fs.renameSync(bdir + '.copy', bdir);
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* left for the next time */ }
      break;
    }
  }
  try { write('backup-last', { day, at: new Date().toISOString(), ok: true, skipped }); } catch (_) { /* fine */ }
  return prune(root, keep, bdir);
}
function prune(root, keep, bdir) {
  const all = fs.readdirSync(root).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort();
  while (all.length > (keep || 14)) {
    const old = all.shift();
    fs.rmSync(path.join(root, old), { recursive: true, force: true });
  }
  // the safety copies made before a restore: the last 3 are enough
  const safety = fs.readdirSync(root).filter((d) => /^before-restore-\d+$/.test(d)).sort();
  while (safety.length > 3) fs.rmSync(path.join(root, safety.shift()), { recursive: true, force: true });
  return bdir;
}

/**
 * Every data file in one compressed file (the same files as the daily backup). opts.allow: names kept although they
 * are normally left out (the cloud copy keeps the open sessions, so a restart does not sign everybody out).
 * `hash` changes only when the data changes (not with the time of the copy).
 */
function bundle(opts) {
  flushSoon(); // (7/12) the saves that wait a moment go first
  const allow = new Set((opts && opts.allow) || []);
  const skip = (f) => NO_BACKUP.test(f) && !allow.has(f.slice(0, -5));
  const files = {};
  for (const f of fs.readdirSync(dir()).sort()) {
    if (!f.endsWith('.json') || skip(f)) continue;
    try { files[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8')); } catch (_) { /* a broken file is left out */ }
  }
  const body = JSON.stringify(files);
  const hash = require('crypto').createHash('sha256').update(body).digest('hex');
  const buffer = zlib.gzipSync(Buffer.from(`{"app":"sf-kentro","at":${JSON.stringify(new Date().toISOString())},"files":${body}}`), { level: 6 });
  return { buffer, files: Object.keys(files).length, hash };
}
/**
 * The same file as bundle(), made without stopping the program: the files are joined as they are (they are JSON
 * already, nothing is parsed) and compressed in the background.
 */
async function bundleAsync(opts) {
  flushSoon(); // (7/12) the saves that wait a moment go first
  const allow = new Set((opts && opts.allow) || []);
  const parts = [];
  for (const f of fs.readdirSync(dir()).sort()) {
    if (!f.endsWith('.json') || (NO_BACKUP.test(f) && !allow.has(f.slice(0, -5)))) continue;
    let raw;
    try { raw = fs.readFileSync(path.join(dir(), f), 'utf8'); } catch (_) { continue; }
    if (!raw || !/^[[{"\dtfn-]/.test(raw)) continue; // an empty or broken file is left out
    parts.push(JSON.stringify(f.slice(0, -5)) + ':' + raw);
  }
  const body = '{' + parts.join(',') + '}';
  const hash = require('crypto').createHash('sha256').update(body).digest('hex');
  const buffer = await require('util').promisify(zlib.gzip)(Buffer.from(`{"app":"sf-kentro","at":${JSON.stringify(new Date().toISOString())},"files":${body}}`), { level: 6 });
  return { buffer, files: parts.length, hash };
}
// ---------- the "pack": every data file as it is on disk, one after the other, compressed as a stream ----------
// Nothing is parsed or joined into one big string, so it works with catalogs of any size on a small machine:
// SFKPACK2\n, then for each file "name\nsize\n" and its bytes.
const PACK_MAGIC = 'SFKPACK2\n';
/** The data files that are kept (names with .json); `allow`: names kept although the daily copies leave them out. */
function dataFiles(allow) { return packNames(new Set(allow || [])); }
/** Is this file one of those that are kept? */
function kept(file, allow) { return file.endsWith('.json') && (!NO_BACKUP.test(file) || (allow || []).includes(file.slice(0, -5))); }
function packNames(allow) { return fs.readdirSync(dir()).filter((f) => f.endsWith('.json') && (!NO_BACKUP.test(f) || allow.has(f.slice(0, -5)))).sort(); }
async function pack(opts) {
  flushSoon(); // (7/12) the saves that wait a moment go first
  const allow = new Set((opts && opts.allow) || []);
  const crypto = require('crypto');
  const hash = crypto.createHash('sha256');
  const gz = zlib.createGzip({ level: 6 });
  const out = [];
  let done;
  // opts.file: written straight to a file (the copy never sits in memory; for the cloud upload)
  if (opts && opts.file) { const ws = fs.createWriteStream(opts.file); gz.pipe(ws); done = new Promise((resolve, reject) => { ws.on('finish', resolve); ws.on('error', reject); gz.on('error', reject); }); }
  else { gz.on('data', (c) => out.push(c)); done = new Promise((resolve, reject) => { gz.on('end', resolve); gz.on('error', reject); }); }
  const put = (b) => new Promise((resolve) => { if (gz.write(b)) resolve(); else gz.once('drain', resolve); });
  await put(Buffer.from(PACK_MAGIC));
  let files = 0;
  for (const f of packNames(allow)) {
    // read in pieces: the program keeps answering while a big catalog is packed
    let all;
    try { all = await snapshot(path.join(dir(), f)); } catch (_) { continue; }
    if (!all.length) continue;
    const head = Buffer.from(`${f.slice(0, -5)}\n${all.length}\n`);
    hash.update(head);
    await put(head);
    for await (const part of inPieces(all)) { hash.update(part); await put(part); }
    files++;
  }
  gz.end();
  await done;
  if (opts && opts.file) return { file: opts.file, size: fs.statSync(opts.file).size, files, hash: hash.digest('hex') };
  return { buffer: Buffer.concat(out), files, hash: hash.digest('hex') };
}
/** Puts back a pack: each file written as it is (no parsing), atomically. Returns the same hash as pack(). */
async function unpack(buf, opts) {
  const allow = new Set((opts && opts.allow) || []);
  const crypto = require('crypto');
  const hash = crypto.createHash('sha256');
  if (!(opts && opts.fresh)) safetyCopy();
  const gun = zlib.createGunzip();
  let pending = Buffer.alloc(0), magic = false, cur = null, fd = null, names = [];
  const completed = [];
  const finishFile = () => { fs.closeSync(fd); fd = null; completed.push({ name: cur.name, tmp: cur.tmp, target: cur.target }); cur = null; };
  const take = (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    for (;;) {
      if (!magic) {
        if (pending.length < PACK_MAGIC.length) return;
        if (pending.subarray(0, PACK_MAGIC.length).toString() !== PACK_MAGIC) throw new Error('Δεν είναι αντίγραφο του προγράμματος.');
        pending = pending.subarray(PACK_MAGIC.length); magic = true;
      }
      if (!cur) {
        const a = pending.indexOf(10); if (a < 0) return;
        const b = pending.indexOf(10, a + 1); if (b < 0) return;
        const name = pending.subarray(0, a).toString('utf8'), size = Number(pending.subarray(a + 1, b).toString());
        if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(name) || !(size >= 0)) throw new Error('Το αντίγραφο είναι χαλασμένο.');
        hash.update(pending.subarray(0, b + 1));
        pending = pending.subarray(b + 1);
        const keep = !NO_BACKUP.test(name + '.json') || allow.has(name);
        const target = file(name);
        cur = { name, left: size, keep, target, tmp: target + '.tmp-' + process.pid };
        fd = fs.openSync(keep ? cur.tmp : (process.platform === 'win32' ? 'NUL' : '/dev/null'), 'w');
        if (!size) { if (keep) finishFile(); else { fs.closeSync(fd); fd = null; cur = null; } continue; }
      }
      if (!pending.length) return;
      const part = pending.subarray(0, Math.min(cur.left, pending.length));
      hash.update(part); fs.writeSync(fd, part);
      cur.left -= part.length; pending = pending.subarray(part.length);
      if (!cur.left) { if (cur.keep) finishFile(); else { fs.closeSync(fd); fd = null; cur = null; } }
    }
  };
  await new Promise((resolve, reject) => {
    gun.on('data', (c) => { try { take(c); } catch (e) { gun.destroy(); reject(e); } });
    gun.on('end', resolve); gun.on('error', () => reject(new Error('Δεν είναι αντίγραφο του προγράμματος (λάθος αρχείο).')));
    // opts.file: read from a file in pieces (a big copy never sits in memory)
    if (opts && opts.file) fs.createReadStream(opts.file).on('error', reject).pipe(gun); else gun.end(buf);
  });
  if (cur) throw new Error('Το αντίγραφο είναι κομμένο (δεν κατέβηκε ολόκληρο).');
  // Antivirus/indexing can briefly hold a freshly written file on Windows. Retry its atomic replace so
  // one transient EPERM does not abort an otherwise complete restore. The safety copy above remains intact.
  const locked = new Set(['EBUSY', 'EPERM', 'EACCES']);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (const f of completed) {
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(f.tmp, f.target); names.push(f.name); break; } catch (e) {
        if (!locked.has(e.code) || attempt >= 5) throw e;
        await wait(200 * (attempt + 1));
      }
    }
  }
  forgetAll();
  if (!names.length) throw new Error('Το αντίγραφο είναι άδειο.');
  for (const n of names) for (const fn of listeners) { try { fn(n); } catch (_) { /* ignore */ } }
  return { files: names.length, hash: hash.digest('hex'), at: null };
}
function safetyCopy() {
  flushSoon(); // (7/12) the saves that wait a moment go first
  const safety = path.join(dir(), 'backups', 'before-restore-' + Date.now());
  fs.mkdirSync(safety, { recursive: true });
  for (const f of fs.readdirSync(dir())) if (f.endsWith('.json') && !NO_BACKUP.test(f)) fs.writeFileSync(path.join(safety, f + '.gz'), zlib.gzipSync(fs.readFileSync(path.join(dir(), f))));
}
/** Is this compressed file a pack (new) or a bundle (older versions)? */
function isPack(buf) { try { return zlib.gunzipSync(buf.subarray(0, Math.min(buf.length, 4096)), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).subarray(0, PACK_MAGIC.length).toString() === PACK_MAGIC; } catch (_) { return false; } }
/** Restore from a file of any version. */
async function restoreFile(buf, opts) {
  if (opts && opts.file) {
    const fd = fs.openSync(opts.file, 'r'); const head = Buffer.alloc(4096); const n = fs.readSync(fd, head, 0, 4096, 0); fs.closeSync(fd);
    return isPack(head.subarray(0, n)) ? unpack(null, opts) : unbundle(fs.readFileSync(opts.file), opts);
  }
  return isPack(buf) ? unpack(buf, opts) : unbundle(buf, opts);
}

/**
 * Put back a bundle made by bundle(): a safety copy of today's state first, then every file of the bundle.
 * opts.allow: the same as for bundle(); opts.fresh: an empty data folder at start (no safety copy needed).
 */
function unbundle(buf, opts) {
  const allow = new Set((opts && opts.allow) || []);
  let data;
  try { data = JSON.parse(zlib.gunzipSync(buf).toString('utf8')); } catch (_) { throw new Error('Δεν είναι αντίγραφο του προγράμματος (λάθος αρχείο).'); }
  if (!data || data.app !== 'sf-kentro' || !data.files || typeof data.files !== 'object') throw new Error('Δεν είναι αντίγραφο του προγράμματος.');
  const names = Object.keys(data.files).filter((n) => /^[a-z0-9][a-z0-9._-]{0,80}$/i.test(n) && (!NO_BACKUP.test(n + '.json') || allow.has(n)));
  if (!names.length) throw new Error('Το αντίγραφο είναι άδειο.');
  if (!(opts && opts.fresh)) {
    const safety = path.join(dir(), 'backups', 'before-restore-' + Date.now());
    fs.mkdirSync(safety, { recursive: true });
    for (const f of fs.readdirSync(dir())) if (f.endsWith('.json') && !NO_BACKUP.test(f)) fs.writeFileSync(path.join(safety, f + '.gz'), zlib.gzipSync(fs.readFileSync(path.join(dir(), f))));
  }
  for (const n of names) write(n, data.files[n]);
  forgetAll();
  return { files: names.length, at: data.at || null };
}

/**
 * (29/11 master §15) Can a daily copy really be brought back? Every file of it opened (gunzip) and read (JSON), one at
 * a time, without changing anything — a light «restore drill». → { day, ok, files, bytes, bad: [names], at }
 */
async function verifyBackup(day) {
  const d = day || listBackups()[0];
  if (!d) return { day: '', ok: false, files: 0, bytes: 0, bad: [], at: new Date().toISOString(), none: true };
  const bdir = path.join(dir(), 'backups', d);
  const out = { day: d, ok: true, files: 0, bytes: 0, bad: [], at: new Date().toISOString() };
  const { promisify } = require('util');
  const gunzip = promisify(zlib.gunzip);
  for (const f of fs.readdirSync(bdir)) {
    if (!f.endsWith('.json.gz')) continue;
    try {
      const raw = await gunzip(await fs.promises.readFile(path.join(bdir, f)));
      JSON.parse(raw.toString('utf8'));
      out.files++; out.bytes += raw.length;
    } catch (e) { out.ok = false; if (out.bad.length < 10) out.bad.push(f.replace(/\.json\.gz$/, '')); }
    await new Promise((x) => setImmediate(x)); // (one file at a time: the program keeps answering)
  }
  if (!out.files) out.ok = false;
  return out;
}
function listBackups() {
  const b = path.join(dir(), 'backups');
  if (!fs.existsSync(b)) return [];
  return fs.readdirSync(b).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort().reverse();
}

function restoreBackup(day) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new Error('Λάθος αντίγραφο.');
  const bdir = path.join(dir(), 'backups', day);
  if (!fs.existsSync(bdir)) throw new Error('Δεν βρέθηκε το αντίγραφο.');
  // (23/12) whole or not at all: every file of the copy is opened and checked BEFORE the first one is put in place (a
  //  damaged one in the middle left half the data of one day beside half of another), each written with putFile
  // older backups are plain .json, newer ones .json.gz
  const list = fs.readdirSync(bdir).filter((f) => /\.json(\.gz)?$/.test(f));
  const load = (f) => { const b = fs.readFileSync(path.join(bdir, f)); return f.endsWith('.gz') ? zlib.gunzipSync(b) : b; };
  for (const f of list) { let good = false; try { good = whole(load(f)); } catch (_) { good = false; } if (!good) throw new Error(`Το αντίγραφο της ${day} έχει χαλασμένο αρχείο («${f.replace(/\.json(\.gz)?$/, '')}»): τίποτα δεν άλλαξε. Διάλεξε άλλη μέρα.`); }
  // Safety copy of the current state first.
  safetyCopy();
  forgetAll(); // (nothing that still waits to be written may land on the restored files)
  const names = [];
  for (const f of list) { const n = f.replace(/\.json(\.gz)?$/, ''); putFile(file(n), load(f)); names.push(n); }
  forgetAll();
  // (the shared database hears of it now, not at the next change somebody makes)
  for (const n of names) for (const fn of listeners) { try { fn(n); } catch (_) { /* ignore */ } }
}
/**
 * (23/12) Every data file looked at once, at the start: which are damaged? (whole(): cheap, ~0,3″ for 100 MB, one file at
 * a time.) → the names. The one who starts the program decides where the good one comes from: the shared database when
 * there is one (lib/pgsave.js), else the newest daily copy (read → fromCopy).
 */
async function scan() {
  const bad = [];
  for (const f of fs.readdirSync(dir())) {
    if (!f.endsWith('.json') || f.startsWith('.')) continue;
    for (let t = 0; t < 4; t++) {
      try { if (!whole(await snapshot(path.join(dir(), f)))) bad.push(f.slice(0, -5)); break; } catch (e) { if (!RENAME_LOCKED.has(e.code)) break; await new Promise((r) => setTimeout(r, 200 * (t + 1))); }
    }
  }
  return bad;
}

module.exports = { snapshot, inPieces, whole, putFile, scan, _forgetCopyNames: () => { copyNames.set = null; }, renameSync, writeSoon, updateSoon, flushSoon, pendingSoon, verifyBackup, ver, stamp, loaded, dataFiles, kept, forgetAll, writeAsync, readAsync, pack, unpack, restoreFile, isPack, bundle, bundleAsync, unbundle, exists, onWrite, forget, init, dir, setDataDir, read, write, update, exportPath, backup, backupAsync, listBackups, restoreBackup, appConfigDir };
