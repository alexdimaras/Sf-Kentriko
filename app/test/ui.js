'use strict';
// SF Κέντρο — κάθε οθόνη σε πραγματικό browser (10/12, «UI με μηδενικά σφάλματα και λογικά αποτελέσματα παντού»).
// Ο πραγματικός server με έναν μικρό κατάλογο (πραγματικά προϊόντα από το test/fixtures) και κάθε οθόνη του μενού,
// σε υπολογιστή και κινητό, φωτεινό και σκοτεινό θέμα: κανένα σφάλμα JavaScript, κανένα σφάλμα στην κονσόλα, κανένα
// αίτημα που αποτυγχάνει, καμία οθόνη που βγαίνει έξω από το πλάτος, κανένα «NaN / undefined / [object Object]» στο κείμενο,
// σωστός ενικός («1 προϊόν», «πριν 1 λεπτό») και τα σημεία που έλεγαν άλλα από αυτά που έκαναν.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * (23/12) «The screen has everything it asked for»: no request in flight for half a second, at most 10″. Playwright's own
 * «networkidle» counts the live line (/api/events) too, which never closes: every screen waited the whole 10″ (14′ in CI).
 */
function watched(page) {
  const live = new Set(); let last = Date.now();
  page.on('request', (r) => { if (!/\/api\/events/.test(r.url())) { live.add(r); last = Date.now(); } });
  const done = (r) => { if (live.delete(r)) last = Date.now(); };
  page.on('requestfinished', done); page.on('requestfailed', done);
  page.settled = async () => { const t0 = Date.now(); last = Date.now(); while (Date.now() - t0 < 10000 && (live.size || Date.now() - last < 500)) await sleep(50); };
  return page;
}
const freePort = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const PASS = 'Test-pass-123456';

// a small world: the real products of the fixture on SpecialForces, 15 of them on the second site with other prices,
// two competitors and one supplier (nothing leaves this computer: every address is .example)
function seed(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const catalog = require(path.join(APP, 'lib/catalog.js'));
  const now = new Date().toISOString();
  const W = (n, v) => fs.writeFileSync(path.join(dir, n + '.json'), JSON.stringify(v));
  const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sf-miltec-products.json'), 'utf8')).map((p) => catalog.fromStoreApi(p));
  const cats = new Map();
  for (const p of real) (p.cats || []).forEach((id, i) => cats.set(id, { id, name: (p.catNames || [])[i] || 'Κατηγορία ' + id, slug: 'c' + id, parent: 0, count: 1, url: '' }));
  const st = real.slice(0, 15).map((p) => { const v = Math.round((p.regular || 30) * 1.07 * 100) / 100; return Object.assign({}, p, { id: p.id + 900000, regular: v, price: v }); });
  const cat = (products) => ({ syncedAt: now, source: 'api', products, categories: [...cats.values()], info: { seo: 'yoast' }, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full', withVariations: true });
  W('catalog-sf', cat(real)); W('catalog-st', cat(st));
  W('competitors', [{ id: 'cA', name: 'shop-a', url: 'https://shop-a.example', kind: 'woo', enabled: true }, { id: 'cB', name: 'shop-b', url: 'https://shop-b.example', kind: 'woo', enabled: true }]);
  const comp = (id, f) => W('comp-' + id, { kind: 'woo', at: now, products: real.slice(0, 20).map((p, i) => ({ id: i, s: p.sku || '', u: `https://${id}.example/p/${i}`, pm: 0, r: 0, st: true, i: '', c: 'EUR', n: p.name, b: p.brand || 'MIL-TEC', p: Math.round((p.regular || 30) * f * 100) / 100 })) });
  comp('cA', 0.95); comp('cB', 1.04);
  W('competitors-meta', { seed: 99 });
  W('suppliers', [{ id: 's1', name: 'Tactical Imports ΑΕ', brands: ['MIL-TEC'], keywords: [], priceMode: 'retail', markup: 80, discount: 35, active: true, catalogMode: 'none', autoRefresh: false, createdAt: now }]);
  W('settings', { firstRunDone: true });
  return real.length;
}
function startServer(dataDir, port) {
  const env = Object.assign({}, process.env, { SFK_DATA: dataDir, APPDATA: dataDir + '-cfg', SFK_MODE: 'server', SFK_PORT: String(port), SFK_NO_AUTOSYNC: '1', SFK_NO_OPEN: '1', SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: PASS, SFK_PHOTO_HASH: '0', SFK_TUNNEL: '0' });
  delete env.SFK_LOCAL;
  const c = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  c.out = ''; c.stdout.on('data', (d) => { c.out += d; }); c.stderr.on('data', (d) => { c.out += d; });
  return c;
}
async function waitReady(port, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const r = await fetch(`http://127.0.0.1:${port}/readyz`); if (r.status === 200) return true; } catch (_) { /* not yet */ } await sleep(250); } return false; }

const ROUTES = ['today', 'work', 'flow', 'fixes', 'products', 'sites', 'checks', 'health', 'brands', 'categories', 'new', 'market', 'learn', 'suppliers', 'ai', 'extai', 'settings', 'settings?tab=workers'];
const BAD_TEXT = /NaN|undefined|\[object Object\]|Invalid Date|Infinity/;
// a plural noun right after the number 1 (the words fmt.pl knows)
const ONE_PLURAL = /(?<![\d.,])1 (προϊόντα|αλλαγές|λεπτά|καταστήματα|πηγές|φορές|μάρκες|κατηγορίες|υπολογιστές|προτάσεις|διορθώσεις|ευρήματα|παραλλαγές|ώρες|μέρες)(?![Ͱ-Ͽ])/;

(async () => {
  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (_) { /* below */ }
  if (!chromium) {
    console.log('\n  ΠΑΡΑΛΕΙΦΘΗΚΕ: δεν υπάρχει Playwright εδώ (npm i --no-save playwright && npx playwright install chromium).');
    if (process.env.SFK_REQUIRE_BROWSER === '1') { fails++; console.log('  FAIL ζητήθηκε browser (SFK_REQUIRE_BROWSER=1)'); }
    console.log(`\n${passes} ok, ${fails} failed`);
    process.exit(fails ? 1 : 0);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-ui-'));
  const n = seed(path.join(tmp, 'data'));
  const port = await freePort();
  const srv = startServer(path.join(tmp, 'data'), port);
  const BASE = `http://127.0.0.1:${port}`;
  ok(await waitReady(port, 60000), `ο server ξεκίνησε με ${n} προϊόντα`, srv.out.slice(-400));
  const browser = await chromium.launch(process.env.SFK_UI_CHANNEL ? { channel: process.env.SFK_UI_CHANNEL } : {}); // (SFK_UI_CHANNEL=chrome: the Chrome of this computer)
  try {
    const VIEWS = [{ name: 'υπολογιστής', viewport: { width: 1440, height: 900 } }, { name: 'κινητό', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }];
    for (const v of VIEWS) for (const scheme of ['light', 'dark']) {
      section(`Όλες οι οθόνες · ${v.name} · ${scheme === 'light' ? 'φωτεινό' : 'σκοτεινό'} θέμα`);
      const ctx = await browser.newContext({ viewport: v.viewport, isMobile: !!v.isMobile, hasTouch: !!v.hasTouch, colorScheme: scheme, locale: 'el-GR' });
      const page = watched(await ctx.newPage());
      let errs = [];
      page.on('console', (m) => { if (m.type() === 'error') errs.push('κονσόλα: ' + m.text().slice(0, 200)); });
      page.on('pageerror', (e) => errs.push('JS: ' + String(e.message).slice(0, 200)));
      page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/session')) errs.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`); });
      page.on('dialog', (d) => d.dismiss());
      await page.goto(BASE + '/');
      await page.locator('input[type=password]').first().waitFor({ timeout: 60000 });
      await page.locator('input[type=text]').first().fill('admin');
      await page.locator('input[type=password]').first().fill(PASS);
      await page.keyboard.press('Enter');
      await page.locator('#nav a').first().waitFor({ timeout: 60000 }); // (under the load of the whole npm test the first screen can take longer)
      for (const r of ROUTES) {
        errs = [];
        await page.goto(BASE + '/#/' + r);
        await page.settled();
        await page.waitForTimeout(500);
        if (process.env.SFK_UI_SHOTS) await page.screenshot({ path: path.join(process.env.SFK_UI_SHOTS, `${r.replace(/[^a-z]/g, "-")}-${v.isMobile ? "phone" : "desk"}-${scheme}.png`), fullPage: false }); // (a picture of every screen, when asked)
        const info = await page.evaluate(() => {
          const W = document.documentElement.clientWidth;
          const main = document.querySelector('main');
          return { W, docW: document.documentElement.scrollWidth, text: main ? main.innerText : '', side: (document.querySelector('#syncbox') || {}).innerText || '', crit: [...document.querySelectorAll('main > .note.crit')].map((x) => x.innerText.slice(0, 160)) };
        });
        const bad = (info.text.match(new RegExp('.{0,40}(' + BAD_TEXT.source + ').{0,40}')) || [''])[0];
        const one = ((info.text + '\n' + info.side).match(new RegExp('.{0,30}' + ONE_PLURAL.source + '.{0,20}')) || [''])[0];
        const problems = [...new Set(errs)];
        if (info.docW > info.W + 1) problems.push(`βγαίνει έξω από την οθόνη: ${info.docW}px > ${info.W}px`);
        if (bad) problems.push('κείμενο: …' + bad.replace(/\n/g, ' ') + '…');
        if (one) problems.push('πληθυντικός με το 1: …' + one.replace(/\n/g, ' ') + '…');
        if (info.crit.length) problems.push('σφάλμα οθόνης: ' + info.crit.join(' | '));
        if (!info.text.trim()) problems.push('άδεια οθόνη');
        ok(!problems.length, `#/${r}`, problems.join(' · '));
      }
      await ctx.close();
    }

    section('Λόγια που λένε ό,τι κάνουν');
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'el-GR' });
      const page = watched(await ctx.newPage());
      await page.goto(BASE + '/');
      await page.locator('input[type=password]').first().waitFor({ timeout: 60000 });
      await page.locator('input[type=text]').first().fill('admin');
      await page.locator('input[type=password]').first().fill(PASS);
      await page.keyboard.press('Enter');
      await page.locator('#nav a').first().waitFor({ timeout: 60000 }); // (under the load of the whole npm test the first screen can take longer)
      const pl = await page.evaluate(() => [App.fmt.pl(1, 'προϊόντα'), App.fmt.pl(2, 'προϊόντα'), App.fmt.pl('1.234', 'αλλαγές'), App.fmt.pl(1, 'λεπτά'), App.fmt.pl('1,5', 'ώρες'), App.fmt.pl(0, 'καταστήματα'), App.fmt.ago(new Date(Date.now() - 61000).toISOString())]);
      ok(JSON.stringify(pl) === JSON.stringify(['1 προϊόν', '2 προϊόντα', '1.234 αλλαγές', '1 λεπτό', '1,5 ώρες', '0 καταστήματα', 'πριν 1 λεπτό']), 'ενικός μόνο για το 1 (και «πριν 1 λεπτό»)', JSON.stringify(pl));
      // Διορθώσεις: the 15 sure changes of this world are all prices — never approved in bulk (fixes.ONE_BY_ONE)
      await page.goto(BASE + '/#/fixes');
      await page.settled();
      await page.waitForTimeout(800);
      const fx = await page.evaluate(() => ({ bulk: !![...document.querySelectorAll('main button')].find((b) => /Έγκριση όλων των σίγουρων/.test(b.textContent)), text: document.querySelector('main').innerText }));
      // (11/12 «χάος στις Διορθώσεις») one decision = one «Έγκριση»; the cards in groups of the same kind with a heading
      const fx2 = await page.evaluate(() => ({ twice: [...document.querySelectorAll('.fx-card')].filter((c) => c.querySelectorAll('.fx-change[data-id]').length === 1 && [...c.querySelectorAll('button')].filter((b) => /Έγκριση/.test(b.textContent)).length > 1).length, groups: document.querySelectorAll('.fx-grp').length, compact: document.querySelectorAll('.fx-card.compact').length }));
      ok(fx2.twice === 0 && fx2.groups > 0 && fx2.compact > 0, 'Διορθώσεις: ένα «Έγκριση» ανά απόφαση, κάρτες ανά είδος με επικεφαλίδα, απλές αλλαγές σε μία γραμμή', JSON.stringify(fx2));
      ok(!fx.bulk && /ένας-ένας|ένα-ένα/.test(fx.text), 'σίγουρες που είναι μόνο τιμές: κανένα κουμπί «Έγκριση όλων των σίγουρων» (θα ενέκρινε 0), λέει ότι πάνε ένα-ένα');
      // (31/12) the box says it before any press; the menu at the left: whole in every tab, also when everything is approved
      const menu = () => page.evaluate(() => { const a = document.querySelector('.fx-facets'); const r = a && a.getBoundingClientRect(); return a ? { w: Math.round(r.width), rows: a.querySelectorAll('.fc-kinds .fc-row').length } : { w: 0, rows: 0 }; });
      const jsErr = []; page.on('pageerror', (e) => jsErr.push(e.message));
      const seen = [];
      for (const k of ['recent', 'approved', 'exported', 'rejected', 'pending']) { await page.locator('.fx-tabs [data-k="' + k + '"]').click(); await page.settled(); seen.push(await menu()); }
      ok(seen.every((m) => m.w > 200 && m.rows >= 10), 'Διορθώσεις: το αριστερό μενού ολόκληρο σε κάθε καρτέλα', JSON.stringify(seen));
      await page.goto(BASE + '/#/fixes?site=sf'); await page.settled();
      const left = await page.evaluate(async () => { const r = await App.GET('/api/fixes', { site: 'sf', status: 'pending', per: 100 }); const ids = r.cards.flatMap((c) => c.changes.map((x) => x.id)); await App.POST('/api/fixes/decide', { ids, status: 'approved' }); return ids.length; });
      await page.reload(); await page.locator('.fx-tabs').waitFor(); await page.settled(); await page.waitForTimeout(400);
      const m1 = await menu();
      const said = await page.locator('main').innerText();
      ok(left > 0 && m1.w > 200 && m1.rows >= 10 && /Τελείωσαν όλες/.test(said) && /Κατέβασε το αρχείο SF/.test(said) && !jsErr.length, 'SpecialForces, όλα εγκεκριμένα: το μενού μένει, λέει «Τελείωσαν όλες» και τι κάνεις μετά', JSON.stringify([left, m1, jsErr, said.slice(0, 300)]));
      // the menu of the program: where the person left it, whatever is redrawn
      await page.setViewportSize({ width: 1366, height: 520 });
      const navTop = () => page.evaluate(() => document.querySelector('#nav').scrollTop);
      await page.evaluate(() => { document.querySelector('#nav').scrollTop = 9999; });
      const n0 = await navTop();
      await page.evaluate(() => App.refreshBadges()); await page.settled(); const n1 = await navTop();
      await page.goto(BASE + '/#/settings'); await page.settled(); const n2 = await navTop();
      ok(n0 > 0 && n1 === n0 && n2 === n0, 'το μενού μένει εκεί που το άφησες (ανανέωση, αλλαγή οθόνης)', JSON.stringify([n0, n1, n2]));
      await page.setViewportSize({ width: 1440, height: 900 });
      // Σύστημα: the total counts the lines that need attention, «not checked yet» apart
      await page.goto(BASE + '/#/settings?tab=workers');
      await page.settled();
      await page.waitForTimeout(1200);
      const sys = await page.evaluate(() => {
        const all = document.querySelector('.sys-all');
        if (!all) return null;
        const list = all.parentElement;
        const said = (all.innerText.match(/(\d+) γραμμ/) || [])[1];
        const look = [...list.children].filter((li) => li !== all && /\b(warn|crit|bad)\b/.test(li.className) && !/unknown/.test(li.className)).length;
        return { said: said == null ? 0 : Number(said), look, text: all.innerText };
      });
      ok(sys && (sys.said === 0 || sys.said <= sys.look + 1) && !/(\d+) γραμμές θέλουν προσοχή/.test(sys.text) === !sys.said, 'Σύστημα: «Συνολικά» μετρά μόνο τις γραμμές που θέλουν προσοχή', sys && JSON.stringify(sys));
      // (10/12) the menu: 8 places, the screens of a place as tabs; the same check never twice on one page
      await page.goto(BASE + '/#/flow');
      await page.settled();
      await page.waitForTimeout(600);
      const nav = await page.evaluate(() => ({ items: [...document.querySelectorAll('#nav a.nav-item')].map((a) => a.textContent.replace(/\d+$/, '').trim()), here: (document.querySelector('#nav a[aria-current=page]') || {}).textContent || '', tabs: [...document.querySelectorAll('main .hubbar .hub-tab')].map((a) => a.textContent.replace(/\d+$/, '').trim()) }));
      ok(nav.items.slice(0, 10).join('|') === 'Σήμερα|Κέντρο AI|Διορθώσεις|Προϊόντα|Κατάλογος|Μάρκες|Κατηγορίες|Τιμές αγοράς|Αντιπρόσωποι|AI' && /Κέντρο AI/.test(nav.here) && nav.tabs.join('|') === 'Κέντρο AI|Ροή εργασίας', 'μενού με 10 θέσεις (Μάρκες, Κατηγορίες χωριστά, 10/12)· η Ροή εργασίας είναι καρτέλα του Κέντρου AI (11/12)', JSON.stringify(nav));
      await page.goto(BASE + '/#/checks');
      await page.settled();
      await page.waitForTimeout(600);
      const titles = await page.evaluate(() => [...document.querySelectorAll('main .check-row h3')].map((x) => x.textContent));
      ok(titles.length && new Set(titles).size === titles.length, 'Έλεγχοι: κάθε έλεγχος μία φορά (τα δύο sites στην ίδια γραμμή)', JSON.stringify(titles));
      await page.goto(BASE + '/#/today');
      await page.settled();
      await page.waitForTimeout(600);
      const today = await page.evaluate(() => document.querySelector('main').innerText);
      ok(!/ένα κλικ για όλες/.test(today) && /έγκριση μία-μία/.test(today), 'Σήμερα: οι σίγουρες τιμές δεν λέγονται «ένα κλικ για όλες»', (today.match(/.{0,60}σίγουρ.{0,80}/) || [''])[0]);
      // (11/12) the save sign sits quietly at the foot of the menu, never floats over the page, never says «Αποθηκεύεται» by itself
      const sign = await page.evaluate(() => { const s = document.querySelector('.savepill'); return s ? { inFoot: !!s.closest('.side-foot'), pos: getComputedStyle(s).position, text: s.textContent } : null; });
      ok(sign && sign.inFoot && sign.pos !== 'fixed' && !/Αποθηκεύεται/.test(sign.text), 'η αποθήκευση: ήσυχη γραμμή στο μενού, όχι «Αποθηκεύεται» συνέχεια', JSON.stringify(sign));
      // (11/12 «με πετάει πάνω πάνω») the same screen drawn again (a button, a job that ended) keeps the reader's place
      await page.goto(BASE + '/#/products');
      await page.settled();
      await page.waitForTimeout(600);
      const place = await page.evaluate(async () => {
        const max = document.documentElement.scrollHeight - innerHeight; if (max < 400) return { skip: true };
        window.scrollTo(0, Math.min(900, max)); await new Promise((r) => setTimeout(r, 100));
        const y0 = scrollY; await App.route(); await new Promise((r) => setTimeout(r, 300));
        const y1 = scrollY; App.redrawSoon(); await new Promise((r) => setTimeout(r, 300));
        return { y0, y1, y2: scrollY, bar: !!document.querySelector('.livebar') };
      });
      ok(place.skip || (Math.abs(place.y1 - place.y0) < 80 && Math.abs(place.y2 - place.y0) < 80 && place.bar), 'η ίδια οθόνη ξανά: η θέση μένει, όχι πέταγμα στην κορυφή', JSON.stringify(place));
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.kill();
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
