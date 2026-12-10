'use strict';
// SF Κέντρο — (10/12/2026, R5 του risk-based πλάνου) Άσκηση επαναφοράς από το αντίγραφο GitHub, από άκρη σε άκρη.
// Ένας ψεύτικος GitHub (git API στη μνήμη, 127.0.0.1) — κανένας πραγματικός λογαριασμός, κανένα token.
//   Α · ένα «PC» με δεδομένα σώζει αντίγραφο (όπως ως ημερήσιο αντίγραφο δίπλα στη Supabase: backupOnly).
//   Β · ένα ΑΔΕΙΟ «PC» επαναφέρει: κάθε αρχείο ίδιο byte-byte (sha256) με το Α· ό,τι δεν κρατιέται (sessions, derived-*)
//       λείπει όπως πρέπει.
//   Γ · μια επόμενη αλλαγή στο Α σώζεται στο κύριο αντίγραφο — η αντιγραφή της ημέρας (backup-ΗΗΗΗ-ΜΜ-ΗΗ) μένει ίδια,
//       και επαναφέρεται από εκεί η κατάσταση της αρχής της μέρας.
//   Δ · χαλασμένο αρχείο στο αντίγραφο: η επαναφορά αποτυγχάνει ΦΑΝΕΡΑ και τίποτα δεν σώζεται πάνω από το αντίγραφο.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

// ---------- a little GitHub (only what lib/cloudsave.js asks) ----------
function fakeGitHub() {
  const blobs = new Map(), trees = new Map(), commits = new Map(), refs = new Map();
  const id = (b) => crypto.createHash('sha1').update(b).digest('hex');
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      const p = u.pathname.replace(/^\/repos\/[^/]+\/[^/]+/, '');
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
      const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (!/^Bearer test-token$/.test(req.headers.authorization || '')) return json(401, { message: 'Bad credentials' });
      if (req.method === 'POST' && p === '/git/blobs') { const b = Buffer.from(body.content, 'base64'); const s = id(b); blobs.set(s, b); return json(201, { sha: s }); }
      let m;
      if (req.method === 'GET' && (m = p.match(/^\/git\/blobs\/([0-9a-f]+)$/))) { const b = blobs.get(m[1]); if (!b) return json(404, {}); res.writeHead(200); return res.end(b); }
      if (req.method === 'POST' && p === '/git/trees') { const s = id(JSON.stringify(body.tree)); trees.set(s, body.tree); return json(201, { sha: s }); }
      if (req.method === 'POST' && p === '/git/commits') { const s = id(JSON.stringify(body) + Math.random()); commits.set(s, body.tree); return json(201, { sha: s }); }
      if (req.method === 'PATCH' && (m = p.match(/^\/git\/refs\/heads\/(.+)$/))) { if (!refs.has(m[1])) return json(404, {}); refs.set(m[1], body.sha); return json(200, {}); }
      if (req.method === 'POST' && p === '/git/refs') { const n = body.ref.replace('refs/heads/', ''); if (refs.has(n)) return json(422, { message: 'Reference already exists' }); refs.set(n, body.sha); return json(201, {}); }
      if (req.method === 'GET' && p.startsWith('/git/matching-refs/heads/')) { const pre = p.slice('/git/matching-refs/heads/'.length); return json(200, [...refs.keys()].filter((k) => k.startsWith(pre)).map((k) => ({ ref: 'refs/heads/' + k }))); }
      if (req.method === 'DELETE' && (m = p.match(/^\/git\/refs\/heads\/(.+)$/))) { refs.delete(m[1]); res.writeHead(204); return res.end(); }
      if (req.method === 'GET' && (m = p.match(/^\/git\/trees\/(.+)$/))) {
        const c = refs.get(decodeURIComponent(m[1]));
        if (!c) return json(404, {});
        const t = trees.get(commits.get(c)) || [];
        return json(200, { tree: t.map((e) => ({ path: e.path, type: 'blob', sha: e.sha, size: (blobs.get(e.sha) || []).length })) });
      }
      if (req.method === 'PUT' && p.startsWith('/contents/')) return json(201, {});
      json(404, { message: 'not in the fake GitHub: ' + req.method + ' ' + p });
    });
  });
  return { srv, blobs, refs, trees, commits };
}

// a child «PC»: its own data folder, the program's own lib/cloudsave.js, one action
function pc(dataDir, port, script, extraEnv) {
  return new Promise((resolve) => {
    const env = Object.assign({}, process.env, { SFK_DATA: dataDir, APPDATA: dataDir + '-cfg', SFK_GITHUB_DATA: 'shop/sf-kentro-data', SFK_GITHUB_TOKEN: 'test-token', SFK_GITHUB_API: `http://127.0.0.1:${port}`, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' }, extraEnv || {});
    for (const k of ['SFK_DATABASE_URL', 'COORD_PG', 'SFK_GITHUB_TOKEN_FILE']) delete env[k];
    fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(env.APPDATA, { recursive: true });
    const code = `const store = require(${JSON.stringify(APP + '/lib/store')}); store.init(); const cs = require(${JSON.stringify(APP + '/lib/cloudsave')});
      (async () => { ${script} })().then((r) => { process.stdout.write('\\nRESULT ' + JSON.stringify(r === undefined ? null : r)); process.exit(0); }, (e) => { process.stdout.write('\\nRESULT ' + JSON.stringify({ thrown: e.message })); process.exit(0); });`;
    const c = spawn(process.execPath, ['-e', code], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { out += b; });
    c.on('exit', () => { const m = out.match(/\nRESULT (.*)$/s); let r = null; try { r = m ? JSON.parse(m[1]) : null; } catch (_) { r = null; } resolve({ r, out }); });
  });
}
const files = (d) => Object.fromEntries(fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort().map((f) => [f, sha256(fs.readFileSync(path.join(d, f)))]));

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-restore-'));
  const gh = fakeGitHub();
  await new Promise((r) => gh.srv.listen(0, '127.0.0.1', r));
  const port = gh.srv.address().port;
  try {
    // ---------- Α · the PC with data ----------
    const A = path.join(tmp, 'pc-a');
    fs.mkdirSync(A, { recursive: true });
    const W = (n, v) => fs.writeFileSync(path.join(A, n + '.json'), JSON.stringify(v));
    const products = Array.from({ length: 1500 }, (_, i) => ({ id: 1000 + i, name: 'ΣΑΚΙΔΙΟ ΔΟΚΙΜΗΣ ' + i + ' «ΜΑΥΡΟ»', sku: 'T-' + i, regular: 10 + i / 7, desc: '<p>Ελληνικά, “εισαγωγικά”, € και emoji ✓</p>'.repeat(3) }));
    W('catalog-sf', { syncedAt: '2026-12-10T10:00:00Z', products });
    W('users', [{ id: 'u1', user: 'admin', role: 'admin', pass: { salt: 'x', hash: 'y' } }]);
    W('fixes', { 'sf:1000:name': { status: 'approved', at: '2026-12-10T10:00:00Z', by: 'owner' } });
    W('decision-log', [{ at: '2026-12-10T10:00:00Z', pid: 1000, field: 'name', to: 'ΣΑΚΙΔΙΟ', hash: 'abc' }]);
    W('settings', { vat: 24, sites: { sf: { name: 'SF' } } });
    W('sessions', { s1: { uid: 'u1' } }); // (never in the daily copy: the database has it)
    W('derived-checks', { big: true }); // (worked out again: not in the daily copy)
    section('Α · ένα PC με δεδομένα σώζει το αντίγραφο');
    const a1 = await pc(A, port, 'cs.backupOnly(); return await cs.save("δοκιμή");');
    ok(a1.r && a1.r.saved && a1.r.files >= 5, 'το αντίγραφο σώθηκε', JSON.stringify(a1.r) + a1.out.slice(-300));
    const today = 'backup-' + new Date().toISOString().slice(0, 10);
    ok(gh.refs.has('main') && gh.refs.has(today), 'κύριο αντίγραφο + αντίγραφο της ημέρας (' + today + ')', JSON.stringify([...gh.refs.keys()]));
    const sentNames = (gh.trees.get(gh.commits.get(gh.refs.get('main'))) || []).map((e) => e.path);
    ok(!sentNames.some((n) => /sessions|derived-/.test(n)), 'sessions / derived-* δεν μπαίνουν στο ημερήσιο αντίγραφο', sentNames.join(','));
    ok(sentNames.every((n) => /^data\/.+\.json\.gz$/.test(n)), 'ένα συμπιεσμένο αρχείο ανά αρχείο δεδομένων');

    // ---------- Β · an empty PC restores ----------
    section('Β · ένα ΑΔΕΙΟ PC επαναφέρει');
    const B = path.join(tmp, 'pc-b');
    const b1 = await pc(B, port, 'return await cs.restore();');
    ok(b1.r && b1.r.files === sentNames.length, 'επαναφέρθηκαν όλα τα αρχεία του αντιγράφου', JSON.stringify(b1.r) + b1.out.slice(-300));
    const fa = files(A), fb = files(B);
    const expected = Object.keys(fa).filter((f) => !/^(sessions|derived-|backup-blobs|bandwidth)/.test(f)); // (the copy's own notes are not data)
    ok(expected.every((f) => fb[f] === fa[f]), 'κάθε αρχείο ίδιο byte-byte (sha256) με το αρχικό PC (' + expected.length + ' αρχεία, μαζί ο κατάλογος 1.500 προϊόντων)', JSON.stringify(expected.filter((f) => fb[f] !== fa[f])));
    ok(!fb['sessions.json'] && !fb['derived-checks.json'], 'ό,τι δεν κρατιέται λείπει όπως πρέπει (sessions, derived-*)');
    const cat = JSON.parse(fs.readFileSync(path.join(B, 'catalog-sf.json'), 'utf8'));
    ok(cat.products.length === 1500 && cat.products[1499].desc.includes('€ και emoji ✓'), 'τα ελληνικά, τα σύμβολα και ο αριθμός προϊόντων ίδια');

    // ---------- Γ · later the same day: the day's copy does not move ----------
    section('Γ · αλλαγή αργότερα: το αντίγραφο της ημέρας μένει όπως ήταν');
    const dayRef = gh.refs.get(today);
    W('fixes', { 'sf:1000:name': { status: 'approved' }, 'sf:1001:name': { status: 'approved', by: 'λάθος' } });
    const a2 = await pc(A, port, 'cs.backupOnly(); return await cs.save("αλλαγή");');
    ok(a2.r && a2.r.saved && a2.r.sent >= 1, 'η αλλαγή σώθηκε στο κύριο αντίγραφο', JSON.stringify(a2.r));
    ok(gh.refs.get(today) === dayRef && gh.refs.get('main') !== dayRef, 'το αντίγραφο της ημέρας δεν άλλαξε (μια λάθος αλλαγή δεν το αγγίζει)');
    const C = path.join(tmp, 'pc-c');
    const c1 = await pc(C, port, `return await cs.restoreFrom(${JSON.stringify(today)});`);
    const fixC = JSON.parse(fs.readFileSync(path.join(C, 'fixes.json'), 'utf8'));
    ok(c1.r && c1.r.files >= 5 && !fixC['sf:1001:name'] && fixC['sf:1000:name'], 'επαναφορά από το αντίγραφο της ημέρας: η κατάσταση της αρχής της μέρας, χωρίς τη λάθος αλλαγή', JSON.stringify(fixC));

    // ---------- Δ · a broken file in the copy ----------
    section('Δ · χαλασμένο αρχείο στο αντίγραφο: αποτυχία φανερά, τίποτα δεν σώζεται από πάνω');
    const mainTree = gh.trees.get(gh.commits.get(gh.refs.get('main')));
    const victim = mainTree.find((e) => e.path === 'data/catalog-sf.json.gz');
    gh.blobs.set(victim.sha, Buffer.from('not a gzip file'));
    const D = path.join(tmp, 'pc-d');
    const blobsBefore = gh.blobs.size, mainBefore = gh.refs.get('main');
    const d1 = await pc(D, port, 'let r = null; try { r = await cs.restore(); } catch (e) { r = { thrown: e.message }; } const s = await cs.save("μετά από χαλασμένη επαναφορά"); return { r, s, st: cs.status(), disk: require("fs").readdirSync(store.dir()) };');
    const st = d1.r && d1.r.st;
    ok(st && st.blocked && /catalog-sf|δεν/.test(st.error || ''), 'η επαναφορά λέει καθαρά ότι απέτυχε (ποιο αρχείο)', JSON.stringify(st && [st.blocked, st.error]) + d1.out.slice(-200));
    ok(gh.refs.get('main') === mainBefore && gh.blobs.size === blobsBefore, 'και ΔΕΝ σώζει ένα μισό/άδειο PC πάνω από το αντίγραφο');
    ok(!fs.existsSync(path.join(D, 'catalog-sf.json')) && !fs.readdirSync(D).some((f) => /\.cloud-\d+$/.test(f)), 'το χαλασμένο αρχείο δεν γράφτηκε, ούτε μισό', JSON.stringify(d1.r && d1.r.disk));
  } catch (e) {
    ok(false, 'το τεστ τελείωσε χωρίς εξαίρεση', e && e.stack);
  } finally {
    gh.srv.close();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* fine */ }
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
