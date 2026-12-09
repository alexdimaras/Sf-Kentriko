'use strict';
// SF Κέντρο — the same PICTURE, whatever its address or its file name (asked 28/11: «στις φωτογραφίες να μην είναι
// ίδιες»). The file-name rules of lib/photocheck.js catch kyler-300x300.jpg = kyler.jpg; they cannot see that
// shop-a.gr/IMG_1234.jpg and shop-b.gr/mil-tec-36l-black.jpg are the maker's same photo. Here every photo of a
// proposal is fetched ONCE and kept as a fingerprint:
//   s — the bytes themselves (sha1): the very same file;
//   d — what the picture looks like (a «difference hash» of 9×8 grey, after the white frame around the product is
//       trimmed): the same photo resized, re-saved, or put on a bigger white square. Two photos within 6 bits of 64
//       are the same picture; a photo of the same product from another angle is far more than that.
// JPEG and PNG are looked at (pure JavaScript, in a separate thread so that the program never waits on a big
// picture); WebP / GIF / AVIF only by their bytes. Never proof of anything on its own: only «these two are one».
const crypto = require('crypto');
const zlib = require('zlib');
const store = { read: (...a) => require('./store').read(...a), write: (...a) => require('./store').write(...a) }; // (not loaded in the picture thread)

const KEY = 'photo-hashes'; // { items: { url: { s, d, w, h, at, e } } }
const MAX_ITEMS = 25000;
const SAME_BITS = 6;          // dHash distance at which two pictures are one
const MAX_BYTES = 8 * 1048576;
const RETRY_FAILED_MS = 7 * 864e5;

// ---------- the picture's size from its first bytes (every format) ----------
function dimsOf(b) {
  if (!b || b.length < 24) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { type: 'gif', w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const k = b.toString('ascii', 12, 16);
    if (k === 'VP8X' && b.length >= 30) return { type: 'webp', w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (k === 'VP8 ' && b.length >= 30) return { type: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (k === 'VP8L' && b.length >= 25) { const n = b.readUInt32LE(21); return { type: 'webp', w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
    return { type: 'webp', w: 0, h: 0 };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'jpeg', h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
    return { type: 'jpeg', w: 0, h: 0 };
  }
  return null;
}

// ---------- the pixels (JPEG by jpeg-js, PNG here) → RGBA ----------
function pngPixels(b) {
  let i = 8, w = 0, h = 0, depth = 0, ct = 0, inter = 0, pal = null, trns = null;
  const idat = [];
  while (i + 8 <= b.length) {
    const len = b.readUInt32BE(i), type = b.toString('ascii', i + 4, i + 8), data = b.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ct = data[9]; inter = data[12]; }
    else if (type === 'PLTE') pal = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    i += 12 + len;
  }
  if (depth !== 8 || inter !== 0 || !w || !h || w * h > 40e6) return null; // (16-bit, interlaced: by the bytes only)
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  if (!ch) return null;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch, out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride), p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++], line = Buffer.from(raw.subarray(p, p + stride)); p += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? line[x - ch] : 0, up = prev[x], c = x >= ch ? prev[x - ch] : 0;
      if (f === 1) line[x] = (line[x] + a) & 255;
      else if (f === 2) line[x] = (line[x] + up) & 255;
      else if (f === 3) line[x] = (line[x] + ((a + up) >> 1)) & 255;
      else if (f === 4) { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); line[x] = (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)) & 255; }
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, s = x * ch;
      if (ct === 0) { out[o] = out[o + 1] = out[o + 2] = line[s]; out[o + 3] = 255; }
      else if (ct === 4) { out[o] = out[o + 1] = out[o + 2] = line[s]; out[o + 3] = line[s + 1]; }
      else if (ct === 2) { out[o] = line[s]; out[o + 1] = line[s + 1]; out[o + 2] = line[s + 2]; out[o + 3] = 255; }
      else if (ct === 6) { out[o] = line[s]; out[o + 1] = line[s + 1]; out[o + 2] = line[s + 2]; out[o + 3] = line[s + 3]; }
      else { const k = line[s] * 3; out[o] = pal ? pal[k] : 0; out[o + 1] = pal ? pal[k + 1] : 0; out[o + 2] = pal ? pal[k + 2] : 0; out[o + 3] = trns && line[s] < trns.length ? trns[line[s]] : 255; }
    }
    prev = line;
  }
  return { width: w, height: h, data: out };
}
function pixelsOf(b, type) {
  if (type === 'png') return pngPixels(b);
  if (type === 'jpeg') return require('../vendor-server/jpeg-decode.js')(b, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 200 });
  return null;
}

/**
 * What the picture looks like, in 64 bits: grey (on white, for transparent pictures), the white frame trimmed, then
 * 9×8 boxes, each bit «is this box brighter than the next». → 16 hex characters, or '' (a blank picture).
 */
function dhashOf(img) {
  const { width: W, height: H, data } = img;
  // 1. a small grey copy (at most 160 on the long side) — box averages, enough for 9×8 and for the frame
  const sc = Math.max(1, Math.max(W, H) / 160), w = Math.max(1, Math.round(W / sc)), h = Math.max(1, Math.round(H / sc));
  const g = new Float32Array(w * h), cnt = new Float32Array(w * h);
  const step = Math.max(1, Math.floor(sc / 3)); // (a few samples per box: a 4000-pixel photo is not read pixel by pixel)
  for (let y = 0; y < H; y += step) {
    const gy = Math.min(h - 1, Math.floor(y / sc));
    for (let x = 0; x < W; x += step) {
      const o = (y * W + x) * 4, a = data[o + 3] / 255;
      const v = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) * a + 255 * (1 - a);
      const k = gy * w + Math.min(w - 1, Math.floor(x / sc));
      g[k] += v; cnt[k]++;
    }
  }
  for (let k = 0; k < g.length; k++) g[k] = cnt[k] ? g[k] / cnt[k] : 255;
  // 2. the frame: the rows / columns that are (nearly) white all along are not the product
  const blank = (v) => v > 244;
  let x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1;
  const rowBlank = (y) => { for (let x = x0; x <= x1; x++) if (!blank(g[y * w + x])) return false; return true; };
  const colBlank = (x) => { for (let y = y0; y <= y1; y++) if (!blank(g[y * w + x])) return false; return true; };
  while (y0 < y1 && rowBlank(y0)) y0++;
  while (y1 > y0 && rowBlank(y1)) y1--;
  while (x0 < x1 && colBlank(x0)) x0++;
  while (x1 > x0 && colBlank(x1)) x1--;
  if (x1 - x0 < 2 || y1 - y0 < 2) return '';
  // 3. 9×8 boxes of what is left, and the 64 «brighter than the next» bits
  const bw = (x1 - x0 + 1) / 9, bh = (y1 - y0 + 1) / 8, cell = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 9; c++) {
    let s = 0, n = 0;
    for (let y = Math.floor(y0 + r * bh); y < Math.max(Math.floor(y0 + r * bh) + 1, Math.floor(y0 + (r + 1) * bh)); y++) for (let x = Math.floor(x0 + c * bw); x < Math.max(Math.floor(x0 + c * bw) + 1, Math.floor(x0 + (c + 1) * bw)); x++) { s += g[Math.min(y, h - 1) * w + Math.min(x, w - 1)]; n++; }
    cell.push(s / n);
  }
  let hex = '';
  for (let r = 0; r < 8; r++) { let byte = 0; for (let c = 0; c < 8; c++) byte = (byte << 1) | (cell[r * 9 + c] > cell[r * 9 + c + 1] ? 1 : 0); hex += byte.toString(16).padStart(2, '0'); }
  return hex;
}

/**
 * (1/12 audit: the grey dHash said a black and an olive bag in the same pose were ONE picture — 0 of 64 bits apart) the
 * mean colour of what is not white background → 'rrggbb' ('' for a blank picture). Two pictures are one only when
 * their colours are close too.
 */
function colourOf(img) {
  const { width: W, height: H, data } = img;
  const step = Math.max(1, Math.floor(Math.max(W, H) / 120));
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const o = (y * W + x) * 4, a = data[o + 3] / 255;
    if (a < 0.5) continue;
    const R = data[o], G = data[o + 1], B = data[o + 2];
    if (R > 236 && G > 236 && B > 236) continue; // the white frame / background
    r += R; g += G; b += B; n++;
  }
  if (!n) return '';
  const hx = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return hx(r) + hx(g) + hx(b);
}
function colourDist(a, b) {
  if (!a || !b) return 0;
  const p = (s, i) => parseInt(s.slice(i, i + 2), 16);
  return Math.sqrt((p(a, 0) - p(b, 0)) ** 2 + (p(a, 2) - p(b, 2)) ** 2 + (p(a, 4) - p(b, 4)) ** 2);
}
const SAME_COLOUR = 32; // mean-colour distance (0–441) under which two pictures can be one
/** The fingerprint of a picture's bytes → { s, d, w, h, t } (d '' when its pixels are not read here). */
function hashBuffer(buf) {
  const dm = dimsOf(buf);
  if (!dm) throw new Error('Δεν είναι εικόνα');
  const s = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20);
  let d = '', c = '';
  try { const px = pixelsOf(buf, dm.type); if (px) { d = dhashOf(px); c = colourOf(px); } } catch (_) { /* a picture we cannot read: by its bytes */ }
  return Object.assign({ s, d, w: dm.w, h: dm.h, t: dm.type }, c ? { c } : {});
}
function bits(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let n = 0;
  for (let i = 0; i < a.length; i += 2) { let x = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16); while (x) { n += x & 1; x >>= 1; } }
  return n;
}
/** Two fingerprints → 'file' (the very same file) | 'picture' (the same photo, another size / save) | '' */
function sameAs(a, b) {
  if (!a || !b || a.e || b.e) return '';
  if (a.s && a.s === b.s) return 'file';
  if (a.d && b.d && bits(a.d, b.d) <= SAME_BITS) {
    // (a very different shape is another picture, even if the grey boxes look alike)
    const ra = a.w && a.h ? a.w / a.h : 0, rb = b.w && b.h ? b.w / b.h : 0;
    if (ra && rb && Math.max(ra, rb) / Math.min(ra, rb) > 2.2) return '';
    // (the same shot of the same model in another colour: not one picture)
    if (a.c && b.c && colourDist(a.c, b.c) > SAME_COLOUR) return '';
    return 'picture';
  }
  return '';
}

// ---------- the store: one fingerprint per address ----------
let mem = null;
function all() {
  if (!mem) { const d = store.read(KEY, null) || {}; mem = new Map(Object.entries(d.items || {})); }
  return mem;
}
function get(url) { return all().get(String(url || '')) || null; }
let dirty = false, saveT = null;
function put(url, v) {
  const m = all();
  m.delete(url); m.set(url, v); // (the newest last: the oldest are dropped first)
  while (m.size > MAX_ITEMS) m.delete(m.keys().next().value);
  dirty = true;
  if (!saveT) saveT = setTimeout(flush, 5000);
}
function flush() {
  saveT = null;
  if (!dirty) return;
  dirty = false;
  try { store.write(KEY, { items: Object.fromEntries(all()) }); } catch (_) { /* next time */ }
}
function reset() { mem = null; dirty = false; if (saveT) { clearTimeout(saveT); saveT = null; } }

/**
 * Among a list of addresses, which are the same picture as an earlier one → Map(url → { of: the earlier url, how }).
 * Only what is already fingerprinted (the rest is looked at in the background and the proposal is made again).
 */
function duplicatesIn(urls) {
  const out = new Map(), seen = [];
  for (const u of urls || []) {
    const f = get(u);
    if (f && !f.e) { const hit = seen.find((x) => sameAs(x.f, f)); if (hit) { out.set(u, { of: hit.u, how: sameAs(hit.f, f) }); continue; } seen.push({ u, f }); }
  }
  return out;
}
/** Is this address the same picture as one of those? → { of, how } or null */
function sameAsAny(url, others) {
  const f = get(url);
  if (!f || f.e) return null;
  for (const o of others || []) { if (o === url) continue; const g = get(o); const how = sameAs(f, g); if (how) return { of: o, how }; }
  return null;
}

// ---------- the pictures are read in a thread of their own (the program never waits on a big JPEG) ----------
let thread = null, seq = 0, idleT = null;
const waiting = new Map();
function inThread(buf) {
  const { Worker } = require('worker_threads');
  if (!thread) {
    thread = new Worker(`const { parentPort } = require('worker_threads'); const ph = require(${JSON.stringify(__filename)});
      parentPort.on('message', (m) => { try { parentPort.postMessage({ id: m.id, ok: ph.hashBuffer(Buffer.from(m.buf)) }); } catch (e) { parentPort.postMessage({ id: m.id, err: String(e.message || e) }); } });`, { eval: true, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    thread.unref();
    thread.on('message', (m) => { const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); if (m.err) w.reject(new Error(m.err)); else w.resolve(m.ok); });
    const die = (e) => { for (const w of waiting.values()) w.reject(e instanceof Error ? e : new Error('Η ανάγνωση της εικόνας σταμάτησε')); waiting.clear(); thread = null; };
    thread.on('error', die); thread.on('exit', () => die(new Error('Η ανάγνωση της εικόνας σταμάτησε')));
  }
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (thread && !waiting.size) { thread.terminate(); thread = null; } }, 60000);
  idleT.unref();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const t = setTimeout(() => { if (waiting.delete(id)) reject(new Error('Η εικόνα άργησε πολύ')); }, 60000);
    t.unref();
    waiting.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    thread.postMessage({ id, buf }, [buf.buffer.byteLength === buf.length ? buf.buffer : undefined].filter(Boolean));
  });
}

/** Fetch one picture and keep its fingerprint (a failure is kept too, and tried again in a week). */
async function fingerprint(url, opts) {
  const o = opts || {};
  const had = get(url);
  if (had && !had.e && !o.force) return had;
  if (had && had.e && Date.now() - new Date(had.at).getTime() < RETRY_FAILED_MS && !o.force) return had;
  const http = require('./http');
  let v;
  try {
    const r = await http.get(url, { raw: true, maxBytes: MAX_BYTES, timeout: 30000, retries: 1, gap: o.gap == null ? 1500 : o.gap, accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5', signal: o.signal });
    const buf = Buffer.from(r.buf);
    v = Object.assign(o.sameThread ? hashBuffer(buf) : await inThread(buf), { at: new Date().toISOString() });
  } catch (e) {
    if (e && e.cancelled) throw e;
    v = { e: String((e && e.message) || e).slice(0, 120), at: new Date().toISOString() };
  }
  put(url, v);
  return v;
}

/**
 * The photos of the photo proposals waiting in Διορθώσεις, each fingerprinted once (a few per round, slowly: a picture
 * is downloaded, not uploaded — it costs nothing of the cloud's outgoing allowance). → { done, left }
 */
async function round(opts) {
  const o = Object.assign({ max: 40 }, opts || {});
  const fixes = require('./fixes');
  const want = [];
  const add = (u) => { if (/^https?:\/\//.test(String(u || '')) && !want.includes(u)) { const f = get(u); if (!f || (f.e && Date.now() - new Date(f.at).getTime() > RETRY_FAILED_MS)) want.push(u); } };
  for (const c of fixes.compute().items) {
    if (c.field !== 'images' || c.status !== 'pending') continue;
    for (const u of c.from || []) add(u);
    for (const u of c.to || []) add(u);
    for (const x of c.photosLeft || []) add(x.u);
  }
  let done = 0;
  for (const u of want.slice(0, o.max)) {
    if (o.signal && o.signal.aborted) break;
    await fingerprint(u, { signal: o.signal });
    done++;
  }
  flush();
  if (done) { try { fixes.invalidate(); } catch (_) { /* not loaded */ } }
  return { done, left: Math.max(0, want.length - done) };
}
let timer = null, busy = false;
/** In the background: a round every few minutes while something waits, rarely when nothing does. */
function start() {
  if (timer) return;
  const tick = async () => {
    let next = 15 * 60000;
    // (9/12) «Παύση»: no downloading / decoding of photos in the background (a round again after «Συνέχεια»)
    if (!busy && !require('./pause').on()) { busy = true; try { const r = await round(); if (r.left) next = 3 * 60000; } catch (_) { /* next time */ } busy = false; } else if (!busy) next = 60000;
    timer = setTimeout(tick, next); timer.unref();
  };
  timer = setTimeout(tick, 90000); timer.unref();
}
function stop() { clearTimeout(timer); timer = null; flush(); }

module.exports = { colourOf, colourDist, SAME_COLOUR, KEY, SAME_BITS, dimsOf, pngPixels, dhashOf, hashBuffer, bits, sameAs, get, put, flush, reset, duplicatesIn, sameAsAny, fingerprint, round, start, stop };
