'use strict';
// SF Κέντρο — ΕΙΚΟΝΕΣ ΓΙΑ ΤΟ AI ΟΡΑΣΗΣ, σε ένα σημείο (30/11, «η εικόνα … δεν είναι JPEG/PNG (image/webp)»).
//
// Πριν: η εικόνα κατέβαινε και, αν τα πρώτα bytes δεν ήταν JPEG/PNG, απορριπτόταν ΠΡΙΝ φτάσει στο Ollama — όλο το WebP
// (οι νέες φωτογραφίες του specialforces.gr), το AVIF, το GIF. Ούτε προσανατολισμός (EXIF), ούτε μέγεθος.
// Τώρα κάθε εικόνα, από όποια πηγή:
//   1. λήψη μόνο από δημόσια διεύθυνση (lib/http: έλεγχος σε κάθε ανακατεύθυνση), έως 15 MB, 20″, μία επανάληψη,
//      ζητώντας JPEG/PNG πρώτα (Accept) — πολλά CDN δίνουν JPEG όταν δεν ζητείς WebP/AVIF (χωρίς καμία μετατροπή)·
//   2. ο πραγματικός τύπος από τα bytes (magic bytes), όχι από την κατάληξη ή το Content-Type·
//   3. JPEG/PNG μικρό, όρθιο, ≤ MAX_SIDE: πάει ΟΠΩΣ ΕΙΝΑΙ (καμία απώλεια ποιότητας)·
//   4. αλλιώς: αποκωδικοποίηση (WebP / PNG / JPEG / GIF 1ο καρέ σε JavaScript+WebAssembly — vendor/image-codecs.js·
//      AVIF / HEIC / BMP / TIFF με τους codecs των Windows όπου υπάρχουν), διόρθωση προσανατολισμού (EXIF), διαφάνεια
//      πάνω σε λευκό (όπως ένα κατάστημα δείχνει το προϊόν), σμίκρυνση με μέσο όρο περιοχής (όχι «σκαλοπάτια») ώστε η
//      μεγάλη πλευρά ≤ MAX_SIDE, JPEG ποιότητας 90;
//   5. μνήμη (ίδια διεύθυνση → ίδιο αποτέλεσμα, χωρίς νέα λήψη/μετατροπή) και έως 2 μετατροπές μαζί.
// Κάθε αποτυχία λέει ΓΙΑΤΙ (λήψη / πολύ μεγάλη / χαλασμένη / μορφή που δεν διαβάζεται εδώ) — ποτέ ψεύτικη «επιτυχία».
const crypto = require('crypto');

const MAX_SIDE = Number(process.env.SFK_IMG_MAX_SIDE) || 1344;   // the vision models of Ollama see 896–1344 px anyway
const MAX_BYTES = 15 * 1048576;
const PASS_BYTES = 4 * 1048576;
const CACHE_N = 60, CACHE_MB = 80;
let codecs = null;
const C = () => codecs || (codecs = require('../vendor/image-codecs'));

function err(code, msg) { return Object.assign(new Error(msg), { code, image: true }); }

/** The real type of the bytes. */
function sniff(b) {
  if (!b || b.length < 12) return '';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('ascii', 0, 3) === 'GIF') return 'gif';
  if (b.toString('ascii', 4, 8) === 'ftyp') { const br = b.toString('ascii', 8, 12); if (/avi[fs]/.test(br)) return 'avif'; if (/hei[cxs]|mif1|msf1|hev/.test(br)) return 'heic'; }
  if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 0x2a)) return 'tiff';
  const head = b.toString('utf8', 0, Math.min(b.length, 256)).trim().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'svg';
  if (head.startsWith('<!doctype') || head.startsWith('<html')) return 'html';
  return '';
}
/** Size (and JPEG orientation) from the header, without decoding. → { w, h, orient } */
function headerOf(b, type) {
  try {
    if (type === 'png') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), orient: 1 };
    if (type === 'jpeg') {
      let i = 2, orient = 1, w = 0, h = 0;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1], len = b.readUInt16BE(i + 2);
        if (m === 0xe1 && b.toString('ascii', i + 4, i + 8) === 'Exif') orient = exifOrientation(b.subarray(i + 10, i + 2 + len)) || orient;
        if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) { h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7); break; }
        i += 2 + len;
      }
      return { w, h, orient };
    }
  } catch (_) { /* an odd header: decoded below */ }
  return { w: 0, h: 0, orient: 1 };
}
function exifOrientation(t) {
  if (t.length < 8) return 1;
  const le = t.toString('ascii', 0, 2) === 'II';
  const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return 1;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (e + 10 > t.length) break; if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; } }
  return 1;
}

// ---------- GIF: the first frame (a product photo saved as GIF; an animation: its first picture) ----------
function gifDecode(b) {
  const W = b.readUInt16LE(6), H = b.readUInt16LE(8);
  const flags = b[10];
  let p = 13, gct = null;
  if (flags & 0x80) { const n = 3 * (1 << ((flags & 7) + 1)); gct = b.subarray(p, p + n); p += n; }
  let trans = -1;
  while (p < b.length) {
    const blk = b[p++];
    if (blk === 0x21) { const lab = b[p++]; if (lab === 0xf9 && b[p] === 4) { if (b[p + 1] & 1) trans = b[p + 4]; } while (b[p]) p += b[p] + 1; p++; continue; }
    if (blk !== 0x2c) throw new Error('GIF χωρίς εικόνα');
    const x0 = b.readUInt16LE(p), y0 = b.readUInt16LE(p + 2), w = b.readUInt16LE(p + 4), h = b.readUInt16LE(p + 6), f = b[p + 8]; p += 9;
    let ct = gct; if (f & 0x80) { const n = 3 * (1 << ((f & 7) + 1)); ct = b.subarray(p, p + n); p += n; }
    const inter = !!(f & 0x40);
    const minCode = b[p++];
    const chunks = []; while (b[p]) { chunks.push(b.subarray(p + 1, p + 1 + b[p])); p += b[p] + 1; }
    const idx = lzw(Buffer.concat(chunks), minCode, w * h);
    const out = new Uint8ClampedArray(W * H * 4).fill(255);
    const rows = []; if (inter) { for (const [s, st] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s; y < h; y += st) rows.push(y); } else for (let y = 0; y < h; y++) rows.push(y);
    for (let r = 0; r < rows.length; r++) for (let x = 0; x < w; x++) {
      const ci = idx[r * w + x]; if (ci == null || ci === trans || !ct) continue;
      const o = ((y0 + rows[r]) * W + (x0 + x)) * 4; if (o < 0 || o + 3 >= out.length) continue;
      out[o] = ct[ci * 3]; out[o + 1] = ct[ci * 3 + 1]; out[o + 2] = ct[ci * 3 + 2]; out[o + 3] = 255;
    }
    return { width: W, height: H, data: out };
  }
  throw new Error('GIF χωρίς εικόνα');
}
function lzw(data, minCode, n) {
  const out = new Uint8Array(n); let op = 0;
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, mask = (1 << size) - 1, next = eoi + 1;
  const pre = new Int32Array(4096), suf = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) { pre[i] = -1; suf[i] = i; }
  let bits = 0, acc = 0, prev = -1, first = 0, pos = 0;
  while (op < n) {
    while (bits < size) { if (pos >= data.length) return out; acc |= data[pos++] << bits; bits += 8; }
    let code = acc & mask; acc >>= size; bits -= size;
    if (code === clear) { size = minCode + 1; mask = (1 << size) - 1; next = eoi + 1; prev = -1; continue; }
    if (code === eoi) break;
    let c = code, sp = 0;
    if (prev === -1) { out[op++] = suf[code]; prev = code; first = code; continue; }
    if (code >= next) { stack[sp++] = first; c = prev; }
    while (c >= clear) { stack[sp++] = suf[c]; c = pre[c]; }
    stack[sp++] = suf[c]; first = suf[c];
    while (sp && op < n) out[op++] = stack[--sp];
    if (next < 4096) { pre[next] = prev; suf[next] = first; next++; if (next > mask && size < 12) { size++; mask = (1 << size) - 1; } }
    prev = code;
  }
  return out;
}

// ---------- the codecs of Windows (AVIF / HEIC / BMP / TIFF): where this computer has them ----------
// (2/12 «ανοίγουν πολλά CMD όταν πατάω έρευνα για φωτογραφίες») ONE PowerShell that stays open (hidden) and turns every
// AVIF / HEIC / BMP / TIFF picture into PNG on request — before: a new PowerShell for EVERY picture. One question at a
// time (in line); if it stops, the next picture starts it again; it closes by itself after 5′ without work.
const WIN_PS = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName PresentationCore; while ($true) { $l = [Console]::In.ReadLine(); if ($l -eq $null) { break }; $p = $l.Split([char]9); try { $s=[IO.File]::OpenRead($p[0]); $d=[Windows.Media.Imaging.BitmapDecoder]::Create($s,[Windows.Media.Imaging.BitmapCreateOptions]::None,[Windows.Media.Imaging.BitmapCacheOption]::OnLoad); $s.Close(); $e=New-Object Windows.Media.Imaging.PngBitmapEncoder; $e.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($d.Frames[0])); $o=[IO.File]::Create($p[1]); $e.Save($o); $o.Close(); [Console]::Out.WriteLine('OK') } catch { [Console]::Out.WriteLine('ERR ' + $_.Exception.Message) }; [Console]::Out.Flush() }";
const winPs = { child: null, buf: '', waiting: [], line: Promise.resolve(), idle: null };
function winPsStart() {
  if (winPs.child) return winPs.child;
  const c = require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_PS], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  winPs.child = c; winPs.buf = '';
  c.stdout.on('data', (b) => { winPs.buf += b; let i; while ((i = winPs.buf.indexOf('\n')) >= 0) { const l = winPs.buf.slice(0, i).trim(); winPs.buf = winPs.buf.slice(i + 1); const w = winPs.waiting.shift(); if (w) w(l); } });
  c.stderr.on('data', () => {});
  c.on('exit', () => { winPs.child = null; for (const w of winPs.waiting.splice(0)) w('ERR stopped'); });
  c.on('error', () => { winPs.child = null; for (const w of winPs.waiting.splice(0)) w('ERR start'); });
  return c;
}
function winDecoder(inF, outF) {
  const run = () => new Promise((res, rej) => {
    clearTimeout(winPs.idle);
    const c = winPsStart();
    const t = setTimeout(() => { try { c.kill(); } catch (_) { /* gone */ } rej(new Error('άργησε')); }, 30000);
    winPs.waiting.push((l) => { clearTimeout(t); if (l === 'OK') res(); else rej(new Error(l.replace(/^ERR\s*/, '') || 'σφάλμα')); });
    try { c.stdin.write(inF + '\t' + outF + '\n'); } catch (e) { clearTimeout(t); rej(e); }
  }).finally(() => { winPs.idle = setTimeout(() => { if (winPs.child) try { winPs.child.stdin.end(); } catch (_) { /* gone */ } }, 5 * 60000); if (winPs.idle.unref) winPs.idle.unref(); });
  const p = winPs.line.then(run, run);
  winPs.line = p.catch(() => {});
  return p;
}
async function windowsDecode(buf, type) {
  if (process.platform !== 'win32') throw err('image_unsupported', `Μορφή ${type.toUpperCase()}: δεν διαβάζεται σε αυτό το μηχάνημα (μόνο στον υπολογιστή με Windows, αν έχει τον codec).`);
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-img-'));
  const inF = path.join(dir, 'in.' + type), outF = path.join(dir, 'out.png');
  try {
    fs.writeFileSync(inF, buf);
    await winDecoder(inF, outF);
    if (!fs.existsSync(outF)) throw new Error('χωρίς αποτέλεσμα');
    return C().pngDecode(fs.readFileSync(outF));
  } catch (e) {
    if (e && e.image) throw e;
    throw err('image_unsupported', `Μορφή ${type.toUpperCase()}: τα Windows δεν τη διαβάζουν (λείπει ο codec — π.χ. «AV1 Video Extension» για AVIF από το Microsoft Store).`);
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* temp */ } }
}

// ---------- pixels ----------
function rotate(img, orient) {
  if (!orient || orient === 1) return img;
  const { width: W, height: H, data } = img;
  const swap = orient >= 5;
  const w = swap ? H : W, h = swap ? W : H;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let nx, ny;
    switch (orient) {
      case 2: nx = W - 1 - x; ny = y; break; case 3: nx = W - 1 - x; ny = H - 1 - y; break; case 4: nx = x; ny = H - 1 - y; break;
      case 5: nx = y; ny = x; break; case 6: nx = H - 1 - y; ny = x; break; case 7: nx = H - 1 - y; ny = W - 1 - x; break; case 8: nx = y; ny = W - 1 - x; break;
      default: nx = x; ny = y;
    }
    const s = (y * W + x) * 4, d = (ny * w + nx) * 4;
    out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
  }
  return { width: w, height: h, data: out };
}
/** Area-average down-scaling (each new pixel = the mean of the pixels it covers), transparency over white. */
function fit(img, maxSide) {
  const { width: W, height: H, data } = img;
  const k = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const out = new Uint8ClampedArray(w * h * 4);
  const sx = W / w, sy = H / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1 && yy < H; yy++) for (let xx = x0; xx < x1 && xx < W; xx++) {
        const s = (yy * W + xx) * 4, a = data[s + 3] / 255;
        r += data[s] * a + 255 * (1 - a); g += data[s + 1] * a + 255 * (1 - a); b += data[s + 2] * a + 255 * (1 - a); n++;
      }
      const d = (y * w + x) * 4;
      out[d] = r / n; out[d + 1] = g / n; out[d + 2] = b / n; out[d + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}
async function decode(buf, type) {
  try {
    if (type === 'webp') return C().webpDecode(buf);
    if (type === 'png') return C().pngDecode(buf);
    if (type === 'jpeg') return C().jpegDecode(buf);
    if (type === 'gif') return gifDecode(buf);
  } catch (e) { throw err('image_corrupt', `Η εικόνα (${type.toUpperCase()}) είναι χαλασμένη ή κομμένη: ${String(e.message || e).slice(0, 80)}`); }
  if (['avif', 'heic', 'bmp', 'tiff'].includes(type)) return windowsDecode(buf, type);
  if (type === 'svg') throw err('image_unsupported', 'Σχέδιο SVG (όχι φωτογραφία): δεν στέλνεται στο AI.');
  if (type === 'html') throw err('image_not_image', 'Η διεύθυνση έδωσε σελίδα, όχι εικόνα (λάθος σύνδεσμος ή μπλοκ).');
  throw err('image_unsupported', 'Άγνωστη μορφή εικόνας.');
}

// ---------- memory + two at a time ----------
const cache = new Map(); let cacheBytes = 0;
function remember(k, v) { if (cache.has(k)) return; cache.set(k, v); cacheBytes += v.bytes; while (cache.size > CACHE_N || cacheBytes > CACHE_MB * 1048576) { const [k0, v0] = cache.entries().next().value; cache.delete(k0); cacheBytes -= v0.bytes; } }
let running = 0; const waiting = [];
async function slot(fn) { if (running >= 2) await new Promise((r) => waiting.push(r)); running++; try { return await fn(); } finally { running--; const n = waiting.shift(); if (n) n(); } }
const stats = { prepared: 0, passed: 0, converted: 0, cached: 0, failed: 0, byType: {}, ms: 0 };

/**
 * Bytes of a picture → what a vision model reads: { b64, mime, width, height, type, how: [...], bytes, ms }
 * opts: { maxSide }
 */
async function fromBuffer(buf, opts) {
  const o = opts || {};
  const max = o.maxSide || MAX_SIDE;
  const t0 = Date.now();
  const type = sniff(buf);
  stats.byType[type || 'unknown'] = (stats.byType[type || 'unknown'] || 0) + 1;
  const hd = headerOf(buf, type);
  if ((type === 'jpeg' || type === 'png') && buf.length <= PASS_BYTES && hd.w && hd.h && Math.max(hd.w, hd.h) <= max && (hd.orient || 1) === 1) {
    stats.passed++;
    return { b64: buf.toString('base64'), mime: 'image/' + type, width: hd.w, height: hd.h, type, how: ['όπως είναι'], bytes: buf.length, ms: Date.now() - t0 };
  }
  return slot(async () => {
    let img = await decode(buf, type);
    if (!img || !img.width || !img.height) throw err('image_corrupt', 'Η εικόνα δεν έχει διαστάσεις.');
    const how = [type === 'jpeg' || type === 'png' ? 'ξανά σε JPEG' : `${type.toUpperCase()} → JPEG`];
    if (hd.orient && hd.orient !== 1) { img = rotate(img, hd.orient); how.push('όρθια (EXIF ' + hd.orient + ')'); }
    const W = img.width, H = img.height;
    img = fit(img, max);
    if (img.width !== W) how.push(`${W}×${H} → ${img.width}×${img.height}`);
    const jpg = C().jpegEncode(img, 90);
    stats.converted++;
    return { b64: jpg.toString('base64'), mime: 'image/jpeg', width: img.width, height: img.height, type, how, bytes: jpg.length, ms: Date.now() - t0 };
  });
}
/** A picture from the internet (a public address only) → as fromBuffer, remembered by address. */
async function prepare(url, opts) {
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u)) throw err('image_download', 'Λάθος διεύθυνση εικόνας.');
  const key = crypto.createHash('sha1').update(u + '|' + ((opts && opts.maxSide) || MAX_SIDE)).digest('hex');
  const hit = cache.get(key);
  if (hit) { stats.cached++; return Object.assign({}, hit, { cached: true }); }
  const http = require('./http');
  let r;
  const t0 = Date.now();
  try {
    r = await http.get(u, { raw: true, retries: 1, timeout: 30000 /* (14/12) 30″, was 20″: a slow shop's photo for the AI */, maxBytes: MAX_BYTES, headers: { Accept: 'image/jpeg,image/png;q=0.9,image/gif;q=0.5,image/webp;q=0.4,image/*;q=0.3' } });
  } catch (e) {
    stats.failed++;
    if (e && e.tooBig) throw err('image_too_big', 'Πολύ μεγάλη εικόνα (πάνω από 15 MB).');
    if (e && e.private) throw err('image_download', 'Η διεύθυνση της εικόνας δεν είναι δημόσια: δεν κατεβαίνει.');
    if (e && (e.status === 404 || e.status === 410 || /\(404\)|\(410\)/.test(String(e.message || '')))) throw err('image_gone', 'Η φωτογραφία δεν υπάρχει πια στο site (404).');
    throw err('image_download', `Η εικόνα δεν κατέβηκε: ${String((e && e.message) || e).slice(0, 100)}`);
  }
  if (!r || (r.status && r.status >= 400)) { stats.failed++; throw err(r && (r.status === 404 || r.status === 410) ? 'image_gone' : 'image_download', r && (r.status === 404 || r.status === 410) ? 'Η φωτογραφία δεν υπάρχει πια στο site (404).' : `Η εικόνα δεν κατέβηκε (HTTP ${r ? r.status : '?'}).`); }
  try {
    const v = await fromBuffer(r.buf || Buffer.alloc(0), opts);
    v.ms = Date.now() - t0; v.declared = String((r.headers && r.headers.get && r.headers.get('content-type')) || '');
    stats.prepared++; stats.ms += v.ms;
    remember(key, v);
    return v;
  } catch (e) { stats.failed++; throw e; }
}
/**
 * (2/12: «να φαίνεται πόσες εικόνες κάνει» — the pictures are prepared on the PC, so the program's own counter stayed at
 * 0) what a computer did with the pictures of one question, added here: { prepared, passed, converted, cached, failed, byType }
 */
const remote = { prepared: 0, passed: 0, converted: 0, cached: 0, failed: 0, byType: {}, at: null };
function addRemote(m) {
  if (!m || typeof m !== 'object') return;
  for (const k of ['prepared', 'passed', 'converted', 'cached', 'failed']) remote[k] += Math.max(0, Math.min(10, Number(m[k]) || 0));
  for (const [t, n] of Object.entries(m.byType || {})) if (/^[a-z]{2,8}$/.test(t)) remote.byType[t] = (remote.byType[t] || 0) + Math.max(0, Math.min(10, Number(n) || 0));
  remote.at = new Date().toISOString();
}
function view() {
  const out = Object.assign({ cache: cache.size, cacheMB: Math.round(cacheBytes / 104857.6) / 10, maxSide: MAX_SIDE }, stats);
  // this program's own + what the computers reported (the same words on the screen)
  for (const k of ['prepared', 'passed', 'converted', 'cached', 'failed']) out[k] = (stats[k] || 0) + remote[k];
  out.byType = Object.assign({}, stats.byType); for (const [t, n] of Object.entries(remote.byType)) out.byType[t] = (out.byType[t] || 0) + n;
  out.remoteAt = remote.at;
  return out;
}
function reset() { cache.clear(); cacheBytes = 0; }

module.exports = { addRemote, prepare, fromBuffer, sniff, headerOf, gifDecode, rotate, fit, view, reset, MAX_SIDE };
