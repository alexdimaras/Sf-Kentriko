'use strict';
// SF Κέντρο — εικόνες για το AI όρασης (lib/imageprep.js, 30/11): κάθε μορφή, κάθε σφάλμα, και τι φτάνει στο Ollama.
// Οι εικόνες σερβίρονται από τοπικό server (όπως από ένα κατάστημα), με σωστό ή ΛΑΘΟΣ Content-Type και χωρίς κατάληξη.
// Το «Ollama» είναι εδώ ψεύτικο: ελέγχει ότι κάθε εικόνα που φτάνει ΔΙΑΒΑΖΕΤΑΙ (JPEG/PNG) — η πραγματική δοκιμή με
// gemma3:4b γίνεται στο PC (`node app/worker.js ai-test` / Ρυθμίσεις → AI).
process.env.SFK_ALLOW_PRIVATE = '1';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-img-'));
process.env.SFK_DATA = path.join(tmp, 'data'); process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const FX = path.join(__dirname, 'fixtures', 'img');

(async () => {
  require(APP + '/lib/store').init();
  const P = require(APP + '/lib/imageprep');
  const C = require(APP + '/vendor/image-codecs');
  // pictures made here (JPEG / PNG of a known colour) and the files of test/fixtures/img
  const solid = (w, h, rgba) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set(rgba, i * 4); return { width: w, height: h, data: d }; };
  const files = {
    '/p/photo.jpg': [C.jpegEncode(solid(120, 80, [200, 30, 30, 255]), 92), 'image/jpeg'],
    '/p/photo.png': [C.pngEncode(solid(90, 60, [30, 160, 30, 255])), 'image/png'],
    '/wp-content/uploads/2026/11/14690-Risberg-HD-Black-Skies': [fs.readFileSync(path.join(FX, 'blue.webp')), 'image/webp'], // (no ending, as on specialforces.gr)
    '/p/green': [fs.readFileSync(path.join(FX, 'green.avif')), 'image/avif'],
    '/p/transparent.webp': [fs.readFileSync(path.join(FX, 'transparent.webp')), 'image/webp'],
    '/p/transparent.png': [fs.readFileSync(path.join(FX, 'transparent.png')), 'image/png'],
    '/p/anim.gif': [fs.readFileSync(path.join(FX, 'red-then-blue.gif')), 'image/gif'],
    '/p/rotated.jpg': [fs.readFileSync(path.join(FX, 'rotated-exif6.jpg')), 'image/jpeg'],
    '/p/lies.jpg': [fs.readFileSync(path.join(FX, 'blue.webp')), 'image/jpeg'], // WebP sent as «image/jpeg»
    '/p/broken.webp': [fs.readFileSync(path.join(FX, 'blue.webp')).subarray(0, 60), 'image/webp'],
    '/p/page': [Buffer.from('<!doctype html><html><body>Access denied</body></html>'), 'image/jpeg'],
  };
  let flaky = 0, hits = 0;
  const srv = http.createServer((q, r) => {
    hits++;
    const u = q.url.split('?')[0];
    if (u === '/p/flaky' && flaky++ < 1) { r.writeHead(503); return r.end('busy'); }
    if (u === '/p/flaky') { r.writeHead(200, { 'content-type': 'image/png' }); return r.end(files['/p/photo.png'][0]); }
    if (u === '/p/big.jpg') { r.writeHead(200, { 'content-type': 'image/jpeg' }); return r.end(big); }
    if (u === '/p/huge') { r.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': String(20 * 1048576) }); return r.end(Buffer.alloc(1024)); }
    const f = files[u];
    if (!f) { r.writeHead(404); return r.end('no'); }
    r.writeHead(200, { 'content-type': f[1] }); r.end(f[0]);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const B = 'http://127.0.0.1:' + srv.address().port;
  const isJpeg = (b64) => { const b = Buffer.from(b64, 'base64'); return b[0] === 0xff && b[1] === 0xd8; };
  const px = (b64) => { const b = Buffer.from(b64, 'base64'); const img = b[0] === 0xff ? C.jpegDecode(b) : C.pngDecode(b); return { w: img.width, h: img.height, at: (x, y) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3)] }; };
  const near = (a, b, t) => a.every((v, i) => Math.abs(v - b[i]) <= (t || 40));

  section('1–2. JPEG / PNG που ήδη ταιριάζουν: πάνε ΟΠΩΣ ΕΙΝΑΙ (καμία απώλεια)');
  {
    const j = await P.prepare(B + '/p/photo.jpg');
    ok(j.type === 'jpeg' && j.how[0] === 'όπως είναι' && Buffer.from(j.b64, 'base64').equals(files['/p/photo.jpg'][0]), 'JPEG: τα ίδια bytes', JSON.stringify(j.how));
    const p = await P.prepare(B + '/p/photo.png');
    ok(p.type === 'png' && p.how[0] === 'όπως είναι' && p.width === 90, 'PNG: τα ίδια bytes');
  }
  section('3. WebP με διεύθυνση ΧΩΡΙΣ κατάληξη (το πραγματικό σφάλμα της 30/11)');
  {
    const w = await P.prepare(B + '/wp-content/uploads/2026/11/14690-Risberg-HD-Black-Skies');
    const im = px(w.b64);
    ok(w.type === 'webp' && isJpeg(w.b64) && im.w === 64 && im.h === 48 && /WEBP → JPEG/.test(w.how[0]), `WebP → JPEG 64×48 (${w.ms} ms)`, JSON.stringify(w.how));
    ok(near(im.at(3, 20), [20, 60, 200]), 'τα χρώματα μένουν (μπλε)', JSON.stringify(im.at(3, 20)));
  }
  section('4. AVIF');
  {
    let e = null, a = null; try { a = await P.prepare(B + '/p/green'); } catch (x) { e = x; }
    if (process.platform === 'win32') ok(a ? isJpeg(a.b64) : e && e.code === 'image_unsupported', 'Windows: με τον codec AV1 → JPEG· χωρίς αυτόν, λέει τι λείπει');
    else ok(!a && e && e.code === 'image_unsupported' && /AVIF/.test(e.message), 'εδώ (Linux) δεν διαβάζεται: το λέει καθαρά — ποτέ «επιτυχία»', e && e.message);
  }
  section('5. Διαφανές PNG / WebP: το προϊόν πάνω σε λευκό (όπως το δείχνει ένα κατάστημα)');
  for (const u of ['/p/transparent.webp', '/p/transparent.png']) {
    const t = await P.prepare(B + u, { maxSide: 30 });
    const im = px(t.b64);
    ok(isJpeg(t.b64) && near(im.at(1, 1), [255, 255, 255], 20) && near(im.at(Math.round(im.w / 2), Math.round(im.h / 2)), [200, 0, 0]), `${u.split('/').pop()}: διάφανο → λευκό, το κόκκινο μένει κόκκινο`, JSON.stringify([im.at(1, 1), im.at(Math.round(im.w / 2), Math.round(im.h / 2))]));
  }
  section('6. Μεγάλη εικόνα: σμίκρυνση με σωστή αναλογία');
  {
    global.big = C.jpegEncode(solid(2600, 1300, [90, 90, 200, 255]), 80);
    const t0 = Date.now();
    const b = await P.prepare(B + '/p/big.jpg');
    ok(isJpeg(b.b64) && Math.max(b.width, b.height) === P.MAX_SIDE && Math.abs(b.width / b.height - 2) < 0.01, `2600×1300 → ${b.width}×${b.height} (${Date.now() - t0} ms)`, JSON.stringify(b.how));
    let e = null; try { await P.prepare(B + '/p/huge'); } catch (x) { e = x; }
    ok(e && e.code === 'image_too_big', 'πάνω από 15 MB: δεν κατεβαίνει όλη (σταματά νωρίς)', e && e.message);
  }
  section('7. Χαλασμένη / όχι εικόνα');
  {
    let e = null; try { await P.prepare(B + '/p/broken.webp'); } catch (x) { e = x; }
    ok(e && e.code === 'image_corrupt', 'κομμένο WebP → «χαλασμένη», με τον λόγο', e && e.message);
    e = null; try { await P.prepare(B + '/p/page'); } catch (x) { e = x; }
    ok(e && e.code === 'image_not_image', 'σελίδα HTML με «image/jpeg» → «όχι εικόνα»', e && e.message);
  }
  section('8. Λάθος Content-Type: ο τύπος από τα ίδια τα bytes');
  {
    const l = await P.prepare(B + '/p/lies.jpg');
    ok(l.type === 'webp' && isJpeg(l.b64) && l.declared === 'image/jpeg', 'δηλώνει JPEG, είναι WebP → διαβάζεται σωστά');
  }
  section('GIF (1ο καρέ) και προσανατολισμός (EXIF)');
  {
    const g = await P.prepare(B + '/p/anim.gif');
    ok(isJpeg(g.b64) && near(px(g.b64).at(5, 5), [255, 0, 0]), 'κινούμενο GIF → το πρώτο καρέ (κόκκινο), όχι το δεύτερο', JSON.stringify(px(g.b64).at(5, 5)));
    const r = await P.prepare(B + '/p/rotated.jpg');
    const im = px(r.b64);
    ok(im.w === 20 && im.h === 40 && /EXIF 6/.test(r.how.join()) && near(im.at(10, 3), [255, 0, 0], 60), 'αποθηκευμένη πλάγια (EXIF 6) → όρθια 20×40, το κόκκινο πάνω', JSON.stringify([im.w, im.h, im.at(10, 3), r.how]));
  }
  section('9. Αποτυχία δικτύου: μία επανάληψη, μετά καθαρό σφάλμα · μνήμη: ίδια εικόνα χωρίς νέα λήψη');
  {
    const f = await P.prepare(B + '/p/flaky');
    ok(f.type === 'png', 'ένα 503 και μετά απάντηση: κατεβαίνει (μία επανάληψη)');
    let e = null; try { await P.prepare('http://127.0.0.1:1/nothing.jpg'); } catch (x) { e = x; }
    ok(e && e.code === 'image_download', 'κανείς δεν απαντά → «δεν κατέβηκε», με τον λόγο', e && e.message);
    // (1/12: 184 «αποτυχίες» του AI = φωτογραφίες που δεν υπάρχουν πια στο no80511.gr) 404 → «δεν υπάρχει πια», όχι σφάλμα AI
    let g = null; try { await P.prepare(B + '/image/cache/catalog/gone-photo.png'); } catch (x) { g = x; }
    ok(g && g.code === 'image_gone' && /δεν υπάρχει πια/.test(g.message) && !/WooCommerce/.test(g.message), 'φωτογραφία που έφυγε από το site (404): «δεν υπάρχει πια» (όχι «ίσως δεν είναι WooCommerce»)', g && (g.code + ' ' + g.message));
    const h0 = hits; const again = await P.prepare(B + '/wp-content/uploads/2026/11/14690-Risberg-HD-Black-Skies');
    ok(again.cached && hits === h0, 'η ίδια εικόνα δεύτερη φορά: από τη μνήμη (καμία λήψη, καμία μετατροπή)');
    process.env.SFK_ALLOW_PRIVATE = '0'; delete process.env.SFK_ALLOW_PRIVATE;
    e = null; P.reset(); try { await P.prepare(B + '/p/photo.jpg'); } catch (x) { e = x; }
    ok(e && e.code === 'image_download' && /δημόσια/.test(e.message), 'διεύθυνση του ίδιου του μηχανήματος / τοπικού δικτύου: ποτέ', e && e.message);
    process.env.SFK_ALLOW_PRIVATE = '1';
  }
  section('10. Στο «Ollama»: μόνο σε μοντέλο που βλέπει, μόνο εικόνες που διαβάζονται');
  {
    const seen = [];
    const ol = http.createServer((q, r) => {
      let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
        const j = JSON.parse(b || '{}');
        if (q.url === '/api/show') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ capabilities: /gemma3|vl/.test(j.model) ? ['completion', 'vision'] : ['completion'] })); }
        const imgs = j.images || [];
        const readable = imgs.every((x) => { try { const bb = Buffer.from(x, 'base64'); return (bb[0] === 0xff ? C.jpegDecode(bb) : C.pngDecode(bb)).width > 0; } catch (_) { return false; } });
        seen.push({ model: j.model, n: imgs.length, readable });
        r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ response: '{"ok":true}', model: j.model }));
      });
    });
    await new Promise((r) => ol.listen(0, '127.0.0.1', r));
    require(APP + '/lib/settings').save({ localAI: { enabled: true, url: 'http://127.0.0.1:' + ol.address().port } });
    const L = require(APP + '/lib/localai');
    const body = await L.withImages({ model: 'gemma3:4b', prompt: 'x', imageUrls: [B + '/wp-content/uploads/2026/11/14690-Risberg-HD-Black-Skies', B + '/p/photo.jpg', B + '/p/anim.gif'] });
    ok(body.images.length === 3 && body.images.every((x) => { const bb = Buffer.from(x, 'base64'); return bb[0] === 0xff || bb[0] === 0x89; }), 'WebP + JPEG + GIF → 3 εικόνες που το μοντέλο διαβάζει (gemma3:4b βλέπει)');
    let e = null; try { await L.withImages({ model: 'qwen2.5:7b', prompt: 'x', imageUrls: [B + '/p/photo.jpg'] }); } catch (x) { e = x; }
    ok(e && e.code === 'not_vision' && /δεν βλέπει/.test(e.message), 'μοντέλο μόνο κειμένου (qwen2.5:7b): καμία εικόνα δεν «κοιτάζεται» — λέει γιατί', e && e.message);
    ol.close();
  }
  console.log('  (μετρήσεις: ' + JSON.stringify(P.view()) + ')');
  srv.close();
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
