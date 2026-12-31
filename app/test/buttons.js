'use strict';
// SF Κέντρο — (31/12 «θέλω να δουλεύουν όλα τα κουμπιά όλης της εφαρμογής … με αποδείξεις, δεν θέλω να κολλάνε τίποτα»)
// Κάθε κουμπί κάθε οθόνης πατιέται πραγματικά, σε Chrome, σε έναν μικρό κόσμο με δικά του δεδομένα και ΧΩΡΙΣ internet:
//   • κάτι πρέπει να γίνει στην οθόνη μέσα σε λίγα δευτερόλεπτα (αλλαγή, παράθυρο, μήνυμα, αρχείο),
//   • κανένα σφάλμα JavaScript, καμία απάντηση 5xx, καμία «άγνωστη λειτουργία»,
//   • ό,τι χρειάζεται internet / AI / άλλον υπολογιστή το λέει καθαρά αντί να περιμένει για πάντα.
// Τα κουμπιά μέσα στα παράθυρα που ανοίγουν πατιούνται κι αυτά. SFK_BUTTONS_OUT=<αρχείο.json>: όλα τα αποτελέσματα.
//   node test/buttons.js [οθόνη …]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const APP = path.join(__dirname, '..');
const { seed } = require('./help/world');
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

const SCREENS = ['today', 'work', 'flow', 'fixes', 'products', 'new', 'new?tab=added', 'checks', 'health', 'brands', 'categories', 'market', 'market?tab=competitors', 'market?tab=confirm', 'market?tab=changes', 'sites', 'suppliers', 'suppliers?tab=orders', 'suppliers?tab=find', 'ai', 'learn', 'learn?tab=sample', 'extai',
  ...['sites', 'prices', 'ads', 'new', 'cats', 'words', 'ai', 'phone', 'devices', 'workers', 'audit', 'security', 'data'].map((t) => 'settings?tab=' + t)];
const only = process.argv.slice(2);
const TODO = only.length ? SCREENS.filter((s) => only.some((o) => s === o || s.split('?')[0] === o)) : SCREENS;
const PAR = Number(process.env.SFK_BUTTONS_PAR) || 4;

// ---- what runs inside the page
function inPage() {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && (!e.checkVisibility || e.checkVisibility({ contentVisibilityAuto: true })) && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
  const words = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const top = () => document.querySelector('#modal[aria-hidden="false"] .modal-panel') || document.querySelector('#drawer[aria-hidden="false"] .drawer-panel') || null;
  const T = window.__T = {
    /** Every control of the screen (or of the open window), the same kind once: [{ sig, label }] */
    list() {
      const root = top() || document.getElementById('main'), out = [], seen = {};
      for (const e of root.querySelectorAll('button, summary, a[href^="#"], select, input[type=checkbox], input[type=radio], [role=button], [role=tab]')) {
        if (!vis(e) || e.getAttribute('aria-current') === 'page' || (e.getAttribute('aria-selected') === 'true' && e.closest('.tabs'))) continue; // (where we already are)
        const lab = words(e.getAttribute('aria-label') || (e.tagName === 'SELECT' ? 'επιλογή ' + words(e.closest('label') ? e.closest('label').firstChild.textContent : (e.options[0] || {}).text) : e.tagName === 'INPUT' ? 'τετραγωνάκι ' + words((e.closest('label') || e.parentElement).innerText).slice(0, 40) : e.innerText) || e.title).slice(0, 70);
        const sec = e.closest('.panel, details, .fx-card, .card, tr, li, .toolbar, .tabs, section, .row');
        const sig = [e.tagName, String(e.className).split(' ')[0], lab.replace(/[\d.,]+/g, '#').replace(/«[^»]*»/g, '«»'), sec ? sec.tagName + '.' + String(sec.className).split(' ')[0] : ''].join('|');
        // (the same product link / card button a hundred times: the first one speaks for all)
        const kind = /^(A|SUMMARY)$/.test(e.tagName) && sec && /^(TR|LI)|card/.test(sec.tagName + String(sec.className)) ? e.tagName + '|' + String(e.className) + '|' + sec.tagName + '.' + String(sec.className).split(' ')[0] : sig;
        if (seen[kind]) continue; seen[kind] = 1;
        out.push({ sig, label: lab || '(χωρίς όνομα)', off: !!e.disabled });
      }
      return out;
    },
    /** The same window opened from many places (the card of a product: its tabs name it) is pressed through once. */
    kind() { const w = top(), t = w && w.querySelector('.tabs'); return t ? words(t.innerText).replace(/[\d.,]+/g, '#') : ''; },
    find(sig) {
      const root = top() || document.getElementById('main');
      const [tag, cls, lab, sec] = sig.split('|');
      for (const e of root.querySelectorAll(tag)) {
        if (!vis(e) || String(e.className).split(' ')[0] !== cls) continue;
        const one = T.sigOf(e);
        if (one === [tag, cls, lab, sec].join('|')) return e;
      }
      return null;
    },
    sigOf(e) {
      const lab = words(e.getAttribute('aria-label') || (e.tagName === 'SELECT' ? 'επιλογή ' + words(e.closest('label') ? e.closest('label').firstChild.textContent : (e.options[0] || {}).text) : e.tagName === 'INPUT' ? 'τετραγωνάκι ' + words((e.closest('label') || e.parentElement).innerText).slice(0, 40) : e.innerText) || e.title).slice(0, 70);
      const sec = e.closest('.panel, details, .fx-card, .card, tr, li, .toolbar, .tabs, section, .row');
      return [e.tagName, String(e.className).split(' ')[0], lab.replace(/[\d.,]+/g, '#').replace(/«[^»]*»/g, '«»'), sec ? sec.tagName + '.' + String(sec.className).split(' ')[0] : ''].join('|');
    },
    /** Watch what happens from now on (the bars that move by themselves do not count). */
    watch() {
      const own = (n) => { const e = n.nodeType === 1 ? n : n.parentElement; return !e || e.closest('#pulse, #syncbox, #jobs, #conndot, #nav, #tabbar, #mbar'); };
      T.n = 0; T.at = 0; T.t0 = performance.now(); T.toasts = [];
      if (T.mo) T.mo.disconnect();
      T.mo = new MutationObserver((l) => { for (const m of l) { if (m.target.closest && m.target.closest('#toasts')) for (const a of m.addedNodes) if (a.innerText) T.toasts.push((a.className.includes('err') ? '✗ ' : '') + words(a.innerText).slice(0, 220)); if (own(m.target)) continue; if (!T.n) T.at = performance.now() - T.t0; T.n++; } });
      T.mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-hidden', 'aria-pressed', 'aria-selected', 'aria-expanded', 'aria-current', 'open', 'disabled', 'checked', 'value', 'style', 'hidden', 'href', 'src'] });
      T.url = location.href;
    },
    state() { const w = top(); return { n: T.n, at: Math.round(T.at || 0), toasts: T.toasts, moved: location.href !== T.url ? location.hash : '', win: w ? words(w.innerText).slice(0, 90) : '', errs: [...document.querySelectorAll('main .note.crit, #modal[aria-hidden="false"] .note.crit, #drawer[aria-hidden="false"] .note.crit')].map((x) => words(x.innerText).slice(0, 160)), focus: document.activeElement && document.activeElement.matches('input, textarea') }; },
  };
}

(async () => {
  let chromium = null;
  try { ({ chromium } = require('playwright')); } catch (_) { /* below */ }
  if (!chromium) {
    console.log('\n  ΠΑΡΑΛΕΙΦΘΗΚΕ: δεν υπάρχει Playwright εδώ (npm i --no-save playwright && npx playwright install chromium).');
    if (process.env.SFK_REQUIRE_BROWSER === '1') { fails++; console.log('  FAIL ζητήθηκε browser (SFK_REQUIRE_BROWSER=1)'); }
    console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-btn-'));
  const browser = await chromium.launch(process.env.SFK_UI_CHANNEL ? { channel: process.env.SFK_UI_CHANNEL } : {});
  const results = [], servers = [], sharedDone = new Set();
  const queue = TODO.map((s) => ({ s, round: 1 })); let busy = 0;

  const lane = async (k) => {
    for (;;) {
      const job = queue.shift(); if (!job) { if (!busy) return; await sleep(300); continue; } // (another lane may still add a second round)
      busy++; const { s } = job;
      // each screen in a world of its own: what one button changes never spoils another screen
      const dir = path.join(tmp, 's' + results.length + '-' + k + '-' + s.replace(/\W/g, '_')), port = await freePort(), base = `http://127.0.0.1:${port}`;
      seed(dir);
      const env = Object.assign({}, process.env, { NODE_OPTIONS: '--require ' + JSON.stringify(path.join(__dirname, 'help', 'offline.js').replace(/\\/g, '/')), SFK_DATA: dir, APPDATA: dir + '-cfg', SFK_MODE: 'server', SFK_PORT: String(port), SFK_NO_AUTOSYNC: '1', SFK_NO_OPEN: '1', SFK_KEEP_AWAKE: '0', SFK_SEARXNG: '0', SFK_PHOTO_HASH: '0', SFK_OLLAMA_URL: 'http://127.0.0.1:9' });
      delete env.SFK_LOCAL; delete env.SFK_DATABASE_URL;
      const srv = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      servers.push(srv); srv.out = ''; srv.stdout.on('data', (b) => { srv.out = (srv.out + b).slice(-20000); }); srv.stderr.on('data', (b) => { srv.out = (srv.out + b).slice(-20000); });
      for (let i = 0; i < 240; i++) { try { if ((await fetch(base + '/readyz')).ok) break; } catch (_) { /* not yet */ } await sleep(250); }
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'el-GR', acceptDownloads: true, serviceWorkers: 'block' });
      await ctx.route((u) => !u.href.startsWith(base) && /^https?:$/.test(u.protocol), (r) => r.abort()); // (nor does the browser: no picture, no shop page)
      await ctx.addInitScript(inPage);
      let page = null;
      let bad = [], files = [], pops = 0, picker = false, crashed = false; const live = new Set();
      const fresh = async () => {
      page = await ctx.newPage(); crashed = false; page.on('crash', () => { crashed = true; });
      // (Playwright before 1.66 blocks service workers with a script of its own that fails inside a sandboxed frame — our preview
      //  of a description, where no script of ours runs)
      page.on('pageerror', (e) => { if (!/'serviceWorker' property.*sandboxed/.test(e.message)) bad.push('JS: ' + String(e.message).slice(0, 200)); });
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text())) bad.push('κονσόλα: ' + m.text().slice(0, 200)); });
      page.on('response', async (r) => { if (r.status() < 400 || !r.url().startsWith(base)) return; const t = await r.text().catch(() => ''); bad.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(base, '')} ${t.slice(0, 160)}`); });
      page.on('request', (r) => { if (!/\/api\/events/.test(r.url())) live.add(r); }); const fin = (r) => live.delete(r); page.on('requestfinished', fin); page.on('requestfailed', fin);
      page.on('download', (d) => { files.push(d.suggestedFilename()); d.cancel().catch(() => {}); });
      page.on('filechooser', () => { pops++; picker = true; });
      page.on('popup', (p) => { pops++; p.close().catch(() => {}); });
      page.on('dialog', (d) => { bad.push('παλιό παράθυρο του browser: ' + d.message().slice(0, 80)); d.dismiss().catch(() => {}); });
      };
      await fresh();
      const calm = async (ms) => { const t0 = Date.now(); let q = Date.now(); while (Date.now() - t0 < ms) { if (live.size) q = Date.now(); if (Date.now() - q > 250) return true; await sleep(40); } return false; };
      const open = async (trail) => {
        if (crashed) { await page.close().catch(() => {}); await fresh(); }
        await page.goto('about:blank'); live.clear();
        await page.goto(base + '/#/' + s); await page.locator('#nav a').first().waitFor({ timeout: 30000 });
        await calm(8000); await sleep(120);
        for (const sig of trail) { const h = await page.evaluateHandle((x) => window.__T.find(x), sig); const el = h.asElement(); if (!el) return false; await el.click({ timeout: 4000 }).catch(() => {}); await calm(5000); await sleep(250); }
        return true;
      };
      /** Press one control and see what follows. trail = the presses that lead to the window it is in. */
      const gone = [];
      const press = async (trail, c) => {
        const r = { screen: s, path: trail.map((x) => x.split('|')[2]), label: c.label, sig: c.sig };
        if (c.off) { r.did = 'ανενεργό'; results.push(r); return null; }
        if (!(await open(trail))) { r.did = 'λείπει'; gone.push({ trail, c, r }); return null; }
        const h = (await page.evaluateHandle((x) => window.__T.find(x), c.sig)).asElement();
        if (!h) { r.did = 'λείπει'; gone.push({ trail, c, r }); return null; }
        bad = []; files = []; pops = 0; picker = false;
        await page.evaluate(() => window.__T.watch());
        const tag = c.sig.split('|')[0]; const t0 = Date.now();
        try {
          if (tag === 'SELECT') { const v = await h.evaluate((e) => { const o = [...e.options].find((x) => !x.selected && !x.disabled); return o ? o.value : null; }); if (v == null) { r.did = 'μία επιλογή'; results.push(r); return null; } await h.selectOption(v); } else await h.click({ timeout: 4000 });
        } catch (e) { r.bad = ['δεν πατιέται: ' + e.message.split('\n')[0].slice(0, 160)]; results.push(r); return null; }
        const quiet = await calm(12000); await sleep(tag === 'INPUT' ? 60 : 180);
        if (crashed) { r.did = 'ΕΠΕΣΕ Η ΣΕΛΙΔΑ'; r.bad = ['η σελίδα του browser κατέρρευσε']; results.push(r); return null; }
        let st = await page.evaluate(() => window.__T.state()).catch(() => null);
        if (!st) { await page.locator('#nav a').first().waitFor({ timeout: 20000 }).catch(() => {}); st = { n: 1, at: 0, toasts: [], moved: 'νέα φόρτωση', win: '', errs: [] }; }
        r.ms = Date.now() - t0; r.first = st.at; r.toasts = st.toasts; r.files = files.slice(); r.win = st.win; r.moved = st.moved;
        r.bad = bad.filter((b) => !/HTTP 40[09] |HTTP 429 /.test(b)); r.said = bad.filter((b) => /HTTP 40[09] |HTTP 429 /.test(b));
        if (st.errs.length) r.errs = st.errs;
        if (!quiet) r.bad.push('ακόμη περιμένει μετά από 12″: ' + [...live].map((x) => x.url().replace(base, '')).slice(0, 3).join(' '));
        const checked = /^(INPUT|SELECT)$/.test(tag) && await h.evaluate((e) => e.isConnected).catch(() => false);
        r.did = files.length ? 'αρχείο' : picker ? 'διάλεξε αρχείο (παράθυρο των Windows)' : pops ? 'νέα καρτέλα' : st.moved ? 'πήγε ' + st.moved : st.win ? 'παράθυρο' : st.toasts.length ? 'μήνυμα' : st.n ? 'άλλαξε η οθόνη' : checked ? 'κράτησε την επιλογή' : st.focus ? 'εστίαση' : 'ΤΙΠΟΤΑ';
        // (an answer «no» of the program must be seen by the person, not only by the browser)
        const why = r.said.length ? (/"error":"([^"]{1,60})/.exec(r.said[0]) || [])[1] || '' : '';
        const seen = !!why && await page.evaluate((t) => document.body.innerText.replace(/\s+/g, ' ').includes(t), why.replace(/\s+/g, ' ')).catch(() => false);
        if (r.said.length && !seen && !st.toasts.length && !st.errs.length && !st.win) r.bad.push('το πρόγραμμα είπε όχι και η οθόνη δεν το έδειξε: ' + r.said[0]);
        if (r.did === 'ΤΙΠΟΤΑ' && c.label === 'Αποστολή' && s === 'settings?tab=phone') r.did = 'κοινή χρήση (παράθυρο των Windows)';
        if (pops && st.toasts.some((t) => /μπλόκαρε/.test(t))) r.bad.push('άνοιξε καρτέλα και λέει ότι δεν άνοιξε');
        if (r.did === 'ΤΙΠΟΤΑ') r.bad.push('δεν έγινε τίποτα που να φαίνεται');
        results.push(r);
        if (st.moved) return null;
        if (!st.win) return trail.length > 1 ? null : page.evaluate(() => window.__T.list()); // (what this press uncovered: a section, a tab)
        const l = await page.evaluate(() => ({ kind: window.__T.kind(), list: window.__T.list() }));
        return l.kind ? l.list.filter((x) => { const k = l.kind + '|' + x.sig; if (sharedDone.has(k)) return false; sharedDone.add(k); return true; }) : l.list;
      };
      try {
        await open([]);
        if (job.todo) { for (const x of job.todo) await press(x.trail, x.c); }
        const first = job.todo ? [] : (await page.evaluate(() => window.__T.list())).filter((c) => { if (!/DIV\.tabs$/.test(c.sig) || !s.startsWith('settings')) return true; if (sharedDone.has(c.sig)) return false; sharedDone.add(c.sig); return true; });
        first.sort((a, b) => /^Παύση/.test(a.label) - /^Παύση/.test(b.label)); // (last: while paused, every «τώρα» only says that it is paused)
        const doneIn = new Set(first.map((c) => c.sig));
        for (const c of first) {
          const inside = await press([], c);
          for (const d of inside || []) {
            const key = d.sig; if (doneIn.has(key)) continue; doneIn.add(key);
            const deeper = await press([c.sig], d);
            for (const e of deeper || []) { if (doneIn.has(e.sig)) continue; doneIn.add(e.sig); await press([c.sig, d.sig], e); }
          }
        }
        if (srv.exitCode != null) results.push({ screen: s, label: 'ΤΟ ΠΡΟΓΡΑΜΜΑ ΕΠΕΣΕ', bad: [srv.out.slice(-600)] });
        const crash = /(TypeError|ReferenceError|RangeError)[^\n]*/.exec(srv.out); if (crash) results.push({ screen: s, label: 'σφάλμα στον server', bad: [srv.out.slice(Math.max(0, crash.index - 100), crash.index + 400)] });
      } catch (e) { results.push({ screen: s, label: 'το τεστ', bad: [e.message.slice(0, 300)] }); }
      // what an earlier press used up (the product was approved, the window has nothing more to say): in a new world, up to
      // three times; what is then still not there is said by name
      const again = gone.length && job.round < 4 && !(job.todo && gone.length === job.todo.length);
      if (again) queue.push({ s, round: job.round + 1, todo: gone.map(({ trail, c }) => ({ trail, c })) }); else for (const g of gone) results.push(g.r);
      const mine = results.filter((r) => r.screen === s), broken = mine.filter((r) => (r.bad || []).length);
      ok(!broken.length, `#/${s}${job.round > 1 ? ' (γύρος ' + job.round + ')' : ''}: ${mine.length} κουμπιά${again ? `, ${gone.length} ξανά σε καθαρό κόσμο` : gone.length ? `, ${gone.length} δεν εμφανίστηκαν ξανά` : ''}`, broken.map((r) => `\n        [${(r.path || []).concat(r.label).join(' › ')}] ${r.bad.join(' · ')}`).join(''));
      if (process.env.SFK_BUTTONS_OUT) fs.writeFileSync(process.env.SFK_BUTTONS_OUT, JSON.stringify(results, null, 1));
      await ctx.close(); srv.kill(); busy--;
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(PAR, TODO.length) }, (_, k) => lane(k))); } finally {
    await browser.close(); for (const c of servers) { try { c.kill(); } catch (_) { /* ended */ } }
    await sleep(600); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) { /* Windows may hold a file */ }
  }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
