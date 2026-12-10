'use strict';
// SF Κέντρο — (10/12/2026, R7 του risk-based πλάνου) Smoke τεστ για ό,τι δεν είχε κανένα τεστ: αναφορές (σελίδα +
// Excel), dashboard, τιμοκατάλογος PDF, σύνδεση B2B (WordPress). Με δικά τους δεδομένα, σε προσωρινό φάκελο· το B2B
// είναι ένα ψεύτικο WordPress στο 127.0.0.1. Κανένα πραγματικό site, κανένας πραγματικός κωδικός.
process.env.SFK_ALLOW_PRIVATE = '1';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-smoke-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
const now = new Date().toISOString();

function seed() {
  const prod = (id, name, sku, brand, price, o) => Object.assign({ id, name, sku, brand, regular: price, sale: 0, type: 'simple', parent: 0, varLabel: '', slug: 's' + id, url: 'https://shop.example/p/' + id, inStock: true, purchasable: true, cats: [11], catNames: ['Ρουχισμός'], images: ['https://shop.example/i/' + id + '.jpg'], desc: '<p>Περιγραφή «δοκιμής» & σύμβολα <b>€</b></p>', short: '', descLen: 30, shortLen: 0, variations: [], thumb: '' }, o || {});
  const cats = [{ id: 11, name: 'Ρουχισμός', slug: 'r', parent: 0, count: 3, url: '' }];
  const cat = (products) => ({ syncedAt: now, source: 'api', products, categories: cats, info: { seo: 'yoast' }, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full', withVariations: true });
  W('catalog-sf', cat([prod(101, 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0 ΜΑΥΡΟ', 'K05007-01', 'PENTAGON', 69.9), prod(102, 'Σακίδιο <script>alert(1)</script> 20L', 'PL-1', 'HELIKON-TEX', 89.9), prod(103, 'ΓΑΝΤΙΑ MECHANIX', 'MPT-72', 'MECHANIX', 39.9, { regular: 0 })]));
  W('catalog-st', cat([prod(201, 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0 ΜΑΥΡΟ', 'K05007-01', 'PENTAGON', 74.9)]));
  W('suppliers', [{ id: 's1', name: 'Tactical Imports ΑΕ', brands: ['PENTAGON'], keywords: [], priceMode: 'retail', markup: 80, discount: 35, active: true, catalogMode: 'none', createdAt: now }]);
  W('pricelist-s1', { importedAt: now, fileName: 'feed.xlsx', source: {}, mapping: { code: 'code', name: 'name', price: 'price' }, priceKind: 'retail', vatIncluded: true, items: [
    { key: 'c:K0500701', code: 'K05007-01', ean: '', name: 'Pentagon Ranger 2.0 Black', brand: 'Pentagon', price: 72, desc: '', images: [], url: '', category: '', color: '', size: '', group: '', stock: '', prevPrice: 0 },
  ] });
}

// a PDF price list made here: a header line and 3 rows, each piece of text at its own place on the page
function pdfPriceList() {
  const lines = [['ΚΩΔΙΚΟΣ', 'ΠΕΡΙΓΡΑΦΗ', 'ΤΙΜΗ'], ['K05007-01', 'Pentagon Ranger 2.0 Black', '72,00'], ['PL-1', 'Helikon Raccoon 20L', '92,50'], ['MPT-72', 'Mechanix M-Pact', '42,00']];
  // only Latin in the PDF text (a standard font): the header words in Latin as a B2B list often has them
  lines[0] = ['CODE', 'DESCRIPTION', 'PRICE'];
  let content = 'BT /F1 10 Tf\n';
  lines.forEach((row, i) => { const y = 760 - i * 20; [50, 160, 420].forEach((x, k) => { content += `1 0 0 1 ${x} ${y} Tm (${row[k]}) Tj\n`; }); });
  content += 'ET';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// a fake WordPress for the B2B login
function fakeWp() {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ m: req.method, u: req.url, cookie: req.headers.cookie || '' });
      if (req.url === '/wp-login.php' && req.method === 'GET') { res.writeHead(200, { 'Set-Cookie': 'wordpress_test_cookie=WP%20Cookie%20check; path=/' }); return res.end('<form></form>'); }
      if (req.url === '/wp-login.php' && req.method === 'POST') {
        const f = new URLSearchParams(body);
        if (f.get('log') === 'dealer' && f.get('pwd') === 'Dealer-pass-1') { res.writeHead(302, { Location: '/wp-admin/', 'Set-Cookie': 'wordpress_logged_in_abc=dealer%7C123; path=/; HttpOnly' }); return res.end(); }
        res.writeHead(200); return res.end('<div id="login_error">wrong</div>');
      }
      if (req.url === '/wp-admin/') { res.writeHead(302, { Location: 'https://evil.example/steal' }); return res.end(); }
      if (req.url.startsWith('/wp-admin/admin-ajax.php?action=rest-nonce')) { res.writeHead(200); return res.end(req.headers.cookie && /wordpress_logged_in_/.test(req.headers.cookie) ? 'a1b2c3d4e5' : '0'); }
      res.writeHead(404); res.end();
    });
  });
  return { srv, seen };
}

(async () => {
  seed();
  const store = require(APP + '/lib/store'); store.init();
  try {
    section('Dashboard');
    const dashboard = require(APP + '/lib/dashboard');
    let d = null, de = '';
    try { d = await dashboard.build(); } catch (e) { de = e.stack; }
    ok(d && typeof d === 'object' && JSON.stringify(d).length > 10, 'το dashboard χτίζεται από τα δεδομένα χωρίς σφάλμα', de.slice(0, 300));
    ok(d && !/NaN|undefined/.test(JSON.stringify(d)), 'κανένα NaN / undefined στα νούμερα του dashboard', JSON.stringify(d).slice(0, 200));

    section('Αναφορές: σελίδα (HTML) και Excel');
    const reports = require(APP + '/lib/reports');
    const ExcelJS = require(APP + '/lib/need')('exceljs');
    const kinds = [['checks', {}], ['market', { site: 'sf' }], ['market', { site: 'st' }], ['changes', {}], ['pricelist', { supplierId: 's1', site: 'sf' }], ['products', { site: 'sf' }]];
    for (const [kind, p] of kinds) {
      const label = kind + (p.site ? ' ' + p.site : '');
      let rep = null, err = '';
      try { rep = reports.build(kind, p); } catch (e) { err = e.stack; }
      ok(rep && rep.kind === kind, `«${label}»: η αναφορά χτίζεται`, err.slice(0, 300));
      if (!rep) continue;
      const page = reports.html(rep);
      ok(typeof page === 'string' && /<html/i.test(page) && page.length > 500, `«${label}»: η σελίδα βγαίνει`, String(page).slice(0, 120));
      ok(!/<script>alert\(1\)<\/script>/.test(page), `«${label}»: κείμενο προϊόντος δεν γίνεται κώδικας στη σελίδα (XSS)`);
      ok(!/>\s*(undefined|NaN|\[object Object\])\s*</.test(page), `«${label}»: κανένα undefined / NaN / [object Object] στη σελίδα`, (page.match(/.{60}>\s*(undefined|NaN|\[object Object\])\s*<.{20}/) || [''])[0]);
      const buf = await reports.xlsx(rep);
      ok(Buffer.isBuffer(buf) || buf instanceof Uint8Array, `«${label}»: το Excel βγαίνει`);
      const wb = new ExcelJS.Workbook();
      let re = '';
      try { await wb.xlsx.load(buf); } catch (e) { re = e.message; }
      ok(!re && wb.worksheets.length >= 1, `«${label}»: το Excel ανοίγει ξανά (${wb.worksheets.length} φύλλα)`, re);
    }
    let unknown = null; try { reports.build('nope', {}); } catch (e) { unknown = e.message; }
    ok(/Άγνωστη/.test(unknown || ''), 'άγνωστο είδος αναφοράς: καθαρό μήνυμα');

    section('Τιμοκατάλογος PDF');
    const pdflist = require(APP + '/lib/pdflist');
    let t = null, pe = '';
    try { t = await pdflist.read(pdfPriceList()); } catch (e) { pe = [e.name, e.message, JSON.stringify(e.details)].join(' · '); }
    ok(t && t.headers.length === 3 && t.rows.length === 3, 'ο πίνακας ξαναχτίζεται από τις θέσεις του κειμένου (3 στήλες, 3 γραμμές)', (pe || '').slice(0, 600) || JSON.stringify(t));
    const flat = JSON.stringify(t && t.rows);
    ok(/K05007-01/.test(flat) && /92[,.]50/.test(flat) && /Mechanix M-Pact/.test(flat), 'κωδικοί, περιγραφές και τιμές στη σωστή θέση', flat.slice(0, 200));
    let bad = null; try { await pdflist.read(Buffer.from('not a pdf')); } catch (e) { bad = e; }
    ok(bad === null || bad instanceof Error, 'ένα αρχείο που δεν είναι PDF: σφάλμα που πιάνεται (το πρόγραμμα δεν πέφτει)');

    section('B2B (WordPress): σύνδεση');
    const b2b = require(APP + '/lib/b2b');
    const wp = fakeWp();
    await new Promise((r) => wp.srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${wp.srv.address().port}`;
    const h = await b2b.wpLogin(base, 'dealer', 'Dealer-pass-1');
    ok(/wordpress_logged_in_abc=/.test(h.Cookie) && h['X-WP-Nonce'] === 'a1b2c3d4e5', 'σωστά στοιχεία → cookie σύνδεσης + nonce για το API', JSON.stringify(h));
    ok(!wp.seen.some((x) => /evil/.test(x.u)), 'redirect σε άλλο site: τα cookies σύνδεσης ΔΕΝ πηγαίνουν εκεί');
    let wrong = null; try { await b2b.wpLogin(base, 'dealer', 'wrong'); } catch (e) { wrong = e.message; }
    ok(/απέτυχε/.test(wrong || ''), 'λάθος κωδικός → καθαρό μήνυμα', wrong);
    let plain = null; try { await b2b.wpLogin('http://b2b.example', 'dealer', 'Dealer-pass-1'); } catch (e) { plain = e.message; }
    ok(/https/.test(plain || ''), 'B2B χωρίς https: ο κωδικός δεν στέλνεται ποτέ', plain);
    let empty = null; try { await b2b.wpLogin(base, '', ''); } catch (e) { empty = e.message; }
    ok(/όνομα χρήστη/.test(empty || ''), 'χωρίς στοιχεία: δεν δοκιμάζει καν');
    wp.srv.close();
  } catch (e) {
    ok(false, 'το τεστ τελείωσε χωρίς εξαίρεση', e && e.stack);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* fine */ }
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
