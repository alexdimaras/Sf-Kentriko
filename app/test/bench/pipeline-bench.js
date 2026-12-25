'use strict';
// SF Κέντρο — the whole research pipeline measured end to end, in a closed world (7/12, docs/BENCHMARK-RESEARCH.md).
//
//   node test/bench/pipeline-bench.js [--n 220] [--runs 2] [--db-rtt 50] [--profile boost] [--out <folder>] [--split] [--searxng] [--as-pc --burst 6]
//
// What runs is the REAL program: server.js (queue, feeding, taking results in, saving, sync to PostgreSQL) and
// worker.js (supervisor + runners, permits, the research codefind.lookUp) — exactly as on the shop's PC. Only the
// outside world is local and known:
//   • ~16 shops on 127.0.0.2…17 (product pages with JSON-LD, listing pages, «traps»: the same model in another colour),
//     each answering in 120–400 ms with pages of 30–150 KB;
//   • the search engines Bing / DuckDuckGo / Yahoo (SFK_SEARCH_*), ranking the pages of this world by the words of the
//     query; Yahoo answers with its consent wall (as in Europe, seen 28/11), the others at their usual speed;
//   • PostgreSQL on this machine, reached through a proxy that adds a network round trip (--db-rtt, like Supabase);
//   • no Ollama (the AI of the research is not measured here: its waits are counted by the supervisor on the PC).
// The engines keep their real pace (the supervisor's permits: Bing ~1,2–1,5″, DuckDuckGo 8″): the throughput is the
// per-PC ceiling of THIS code with these engines, not of the live internet.
//
// It measures, per run (each run from an EMPTY data folder, database and search memory — protocol §6.2):
//   products/hour, seconds per product (p50/p90/p99 and search / shops / pages / ai), queue wait, engine requests and
//   shop pages per product, permit waits per engine, CPU and RSS of the server and of the worker processes, the
//   server's event-loop delay, database queries, whole-file saves, the time of the screens (/api/pulse, /api/work)
//   during the run, and the accuracy against the known truth (precision, recall, wrong colour).
// Nothing here touches real shops, real data or a real database.
process.env.SFK_ALLOW_PRIVATE = '1';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn, execSync } = require('child_process');

const APP = path.join(__dirname, '..', '..');
const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes('--' + k) ? argv[argv.indexOf('--' + k) + 1] : d);
const N = Number(arg('n', 220));
const RUNS = Number(arg('runs', 2));
const DB_RTT = Number(arg('db-rtt', 50));
const PROFILE = arg('profile', 'boost');
const LABEL = arg('label', 'run');
const OUT = arg('out', path.join(os.tmpdir(), 'sfk-pipeline-bench'));
const PG = process.env.COORD_PG || 'postgres://sfk:sfk-test-pass@127.0.0.1:5432/sfkbench';
const TIMEOUT_MIN = Number(arg('timeout', 90));
fs.mkdirSync(OUT, { recursive: true });
// one measurement at a time on this machine: two would share the test database (each run empties it) and the processor
const LOCK = path.join(os.tmpdir(), 'sfk-pipeline-bench.lock');
try { fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); } catch (_) {
  const other = Number(fs.readFileSync(LOCK, 'utf8')) || 0;
  let alive = false; try { process.kill(other, 0); alive = true; } catch (_e) { alive = false; }
  if (alive) { console.error(`Τρέχει ήδη μέτρηση (pid ${other}): μία τη φορά.`); process.exit(2); }
  fs.writeFileSync(LOCK, String(process.pid));
}
process.on('exit', () => { try { if (fs.readFileSync(LOCK, 'utf8') === String(process.pid)) fs.rmSync(LOCK); } catch (_) { /* gone */ } });
// (7/12) every server / worker this benchmark started ends with it — however it ends (Ctrl+C, kill, an error). A server
//  left without its parent writes to a closed pipe: before the fix in server.js that was a loop that filled the disk.
const kids = new Set();
const killKids = () => { for (const pid of kids) { try { for (const p of tree(pid).reverse()) process.kill(p, 'SIGKILL'); } catch (_) { /* gone */ } } kids.clear(); };
process.on('exit', killKids);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { killKids(); process.exit(130); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- a seeded world ----------
let seed = 20261207;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const gtin = (base) => { const d = String(base).padStart(12, '0').slice(0, 12); let s = 0; for (let i = 0; i < 12; i++) s += Number(d[11 - i]) * (i % 2 === 0 ? 3 : 1); return d + ((10 - (s % 10)) % 10); };
const KINDS = [['ΣΑΚΙΔΙΟ', 'Backpack'], ['ΠΑΝΤΕΛΟΝΙ', 'Pants'], ['ΜΠΟΥΦΑΝ', 'Jacket'], ['ΓΑΝΤΙΑ', 'Gloves'], ['ΦΑΚΟΣ', 'Flashlight'], ['ΜΑΧΑΙΡΙ', 'Knife'], ['ΑΡΒΥΛΑ', 'Boots'], ['ΘΗΚΗ', 'Pouch'], ['ΖΩΝΗ', 'Belt'], ['ΚΑΠΕΛΟ', 'Cap']];
const BRANDS = ['PENTAGON', 'HELIKON-TEX', 'MIL-TEC', 'NITECORE', 'MECHANIX', '5.11 TACTICAL', 'HAIX', 'MORAKNIV', 'FENIX', 'CONDOR', 'MAGNUM', 'OLIGHT', 'INVADER GEAR', 'TRU-SPEC'];
const MODELS = ['KYLER', 'RACCOON', 'ASSAULT', 'MH40', 'M-PACT', 'SABRE', 'BLACK EAGLE', 'ELDRIS', 'PD36R', 'SUMMIT', 'COBRA', 'WARRIOR', 'URBAN LINE', 'RANGER', 'TITAN', 'NOMAD', 'VIPER', 'GHOST', 'ATLAS', 'FALCON', 'ORION', 'DELTA', 'SPECTRE', 'HUNTER'];
const COLOURS = [['ΜΑΥΡΟ', 'Black'], ['ΧΑΚΙ', 'Khaki'], ['ΛΑΔΙ', 'Olive'], ['COYOTE', 'Coyote']];
const SHOPS = Array.from({ length: 16 }, (_, i) => '127.0.0.' + (i + 2));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const world = { ours: [], pages: new Map() }; // pages: host+path → page
const usedModel = new Set();
for (let i = 0; i < N; i++) {
  const kind = pick(KINDS), brand = pick(BRANDS);
  let model = pick(MODELS) + ' ' + (10 + Math.floor(rnd() * 89));
  while (usedModel.has(brand + model)) model = pick(MODELS) + ' ' + (10 + Math.floor(rnd() * 89));
  usedModel.add(brand + model);
  const ci = Math.floor(rnd() * COLOURS.length), col = COLOURS[ci];
  const code = (brand.replace(/[^A-Z]/g, '').slice(0, 2) || 'XX') + String(10000 + i * 37) + '-' + String(ci + 1).padStart(2, '0');
  const ean = gtin(520000000000 + i * 101 + ci);
  const hasSku = rnd() < 0.5, hasEan = rnd() < 0.25;
  const p = { id: 5000 + i, name: [kind[0], brand, model, col[0]].join(' '), brand, sku: hasSku ? code : '', ean: hasEan ? ean : '', price: 30 + Math.round(rnd() * 150), truth: { code, ean, kind, model, ci }, shops: [] };
  world.ours.push(p);
  // 15% of the products no other shop sells (the research must find nothing — and stop early)
  const n = rnd() < 0.15 ? 0 : 1 + Math.floor(rnd() * 5);
  const shops = SHOPS.slice().sort(() => rnd() - 0.5).slice(0, n);
  for (const host of shops) {
    const style = Math.floor(rnd() * 4);
    const t = style === 0 ? `${brand} ${model} ${kind[1]} ${col[1]}` : style === 1 ? `${kind[0]} ${brand} ${model} ${col[0]}` : style === 2 ? `${brand} ${model} ${col[1]} ${code}` : `${kind[1]} ${brand} ${model} - ${col[1]}`;
    const showCode = rnd() < 0.75, showEan = rnd() < 0.45;
    const pth = '/product/' + slug(t) + '-' + p.id;
    world.pages.set(host + pth, { host, path: pth, title: t, sku: showCode ? code : '', ean: showEan ? ean : '', brand, price: (p.price * (0.85 + rnd() * 0.3)).toFixed(2), inStock: rnd() < 0.8, of: p.id, trap: false });
    p.shops.push(host);
    // a trap in the same shop or another: the same model in another colour (another code, another EAN)
    if (rnd() < 0.35) {
      const cj = (ci + 1 + Math.floor(rnd() * 3)) % COLOURS.length, oc = COLOURS[cj];
      const th = rnd() < 0.5 ? host : pick(SHOPS);
      const tt = `${brand} ${model} ${kind[1]} ${oc[1]}`;
      const tp = '/product/' + slug(tt) + '-' + p.id + '-c' + cj;
      const tcode = code.replace(/-\d\d$/, '-' + String(cj + 1).padStart(2, '0'));
      world.pages.set(th + tp, { host: th, path: tp, title: tt, sku: rnd() < 0.7 ? tcode : '', ean: rnd() < 0.4 ? gtin(520000000000 + i * 101 + cj) : '', brand, price: (p.price * 1.02).toFixed(2), inStock: true, of: p.id, trap: true });
    }
  }
}
// listing pages (a category with many products: never «one product») — the engines love them
for (const host of SHOPS) for (const k of KINDS) {
  const items = [...world.pages.values()].filter((x) => x.host === host && x.title.includes(k[1])).slice(0, 30);
  if (!items.length) continue;
  const pth = '/product-category/' + slug(k[1]) + '/';
  world.pages.set(host + pth, { host, path: pth, title: k[1] + ' - ' + items.map((x) => x.title).join(' · '), listing: items });
}
const PAGES = [...world.pages.values()];
const fold = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9Α-Ω]+/g, ' ').trim();
const tokens = (s) => new Set(fold(s).split(' ').filter((w) => w.length >= 2));
for (const pg of PAGES) pg.tok = tokens(pg.title + ' ' + (pg.sku || '') + ' ' + (pg.brand || ''));

// ---------- the outside world: shops + engines on one local server ----------
const C = { engine: {}, shop: 0, shopBytes: 0, shop404: 0 };
const pad = (n) => '<div class="desc">' + 'Lorem ipsum dolor sit amet, tactical gear quality materials. '.repeat(Math.ceil(n / 60)) + '</div>';
function pageHtml(pg, port) {
  if (pg.listing) return `<!doctype html><html><head><title>${pg.title.slice(0, 60)}</title></head><body><ul class="products">${pg.listing.map((x) => `<li class="product"><a href="http://${x.host}:${port}${x.path}">${x.title}</a> <span class="price">${x.price} €</span></li>`).join('')}</ul>${pad(40000)}</body></html>`;
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: pg.title, brand: { '@type': 'Brand', name: pg.brand }, image: [`http://${pg.host}:${port}/img/${slug(pg.title)}-1.jpg`, `http://${pg.host}:${port}/img/${slug(pg.title)}-2.jpg`], offers: { '@type': 'Offer', priceCurrency: 'EUR', price: pg.price, availability: pg.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' } };
  if (pg.sku) ld.sku = pg.sku;
  if (pg.ean) ld.gtin13 = pg.ean;
  const size = 30000 + ((pg.path.length * 7919) % 120000);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${pg.title}</title><meta property="og:title" content="${pg.title}"><meta property="og:image" content="${ld.image[0]}"><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><h1 class="product_title">${pg.title}</h1>${pg.sku ? `<span class="sku">${pg.sku}</span>` : ''}${pad(size)}</body></html>`;
}
// (10/12, D-10d) --split: Bing and DuckDuckGo do not know the same pages (each ~70% of this world, as real engines
//  differ) — asking one engine instead of two can then lose a shop: the accuracy measured says how much
const SPLIT = argv.includes('--split');
// (10/12, D-10d) --searxng: the PC's own SearXNG too (JSON, its own ~70% of the world with --split), set up as on the PC
const SEARXNG = argv.includes('--searxng');
// (25/12, B224) --as-pc: the engines as the owner's PC found them — Bing answers about something else, Yahoo 500, the line of
//  DuckDuckGo is cut, and inside SearXNG only Google works: `--burst` answers (6), then «too many requests» and SearXNG
//  itself rests it for 180″ (its own setting), answering every question meanwhile with nothing
const AS_PC = argv.includes('--as-pc'), BURST = Number(arg('burst', 6));
const goog = { left: BURST, lastAt: 0, till: 0 };
const hashOf = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
function rank(q, max, eng) {
  const qt = tokens(q.replace(/\bsite:\S+/g, ''));
  const out = [];
  for (const pg of PAGES) {
    if (SPLIT && eng && hashOf(pg.host + pg.path + '#' + eng) % 10 >= 7) continue;
    let s = 0; for (const w of qt) if (pg.tok.has(w)) s++;
    if (s >= Math.max(2, Math.ceil(qt.size * 0.5))) out.push([s + (pg.listing ? 0.5 : 0), pg]); // (listings rank high, as on the real engines)
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, max).map((x) => x[1]);
}
function startWorld() {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const host = String(req.headers.host || '').split(':')[0];
      const u = new URL(req.url, 'http://x');
      const eng = u.pathname.slice(1);
      if (eng === 'searxng/search' && host === '127.0.0.1') {
        C.engine.searxng = (C.engine.searxng || 0) + 1;
        if (AS_PC) {
          const t = Date.now(), nothing = (why) => { C.engine.sxSilent = (C.engine.sxSilent || 0) + 1; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ results: [], unresponsive_engines: [['brave', 'Suspended: access denied'], ['google cse', why]] })); };
          if (t < goog.till) return nothing('Suspended: too many requests');
          goog.left = Math.min(BURST, goog.left + (t - (goog.lastAt || t)) / 20000); goog.lastAt = t; // (a place comes back every 20″)
          if (goog.left < 1) { goog.till = t + 180000; return nothing('too many requests'); }
          goog.left--; C.engine.sxGood = (C.engine.sxGood || 0) + 1;
        }
        await sleep(400 + Math.random() * 600); // (it asks its own engines first)
        const q = u.searchParams.get('q') || '';
        const port = srv.address().port;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ results: rank(q, 10, 'searxng').map((pg) => ({ url: `http://${pg.host}:${port}${pg.path}`, title: pg.title.slice(0, 70), content: pg.title, engines: ['google'] })), unresponsive_engines: [] }));
      }
      if (['bing', 'ddg', 'yahoo'].includes(eng) && host === '127.0.0.1') {
        C.engine[eng] = (C.engine[eng] || 0) + 1;
        await sleep(250 + Math.random() * 450);
        const q = u.searchParams.get('q') || u.searchParams.get('p') || '';
        const port = srv.address().port;
        res.writeHead(AS_PC && eng === 'yahoo' ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
        if (AS_PC && eng === 'ddg') return res.destroy();
        if (AS_PC && eng === 'yahoo') return res.end('');
        if (AS_PC) return res.end('<html><body><ol id="b_results">' + ['The Pentagon - Wikipedia', 'Internet Banking', 'Gmail Help', 'Speedtest', 'Santa Tracker', 'IMDb', 'Booking'].map((t, i) => `<li class="b_algo"><h2><a href="https://site${i}.com/">${t}</a></h2><p>x</p></li>`).join('') + '</ol></body></html>');
        if (eng === 'yahoo') return res.end('<html><body><form action="https://consent.yahoo.com/v2/collectConsent" name="consentUUID">Before you continue</form></body></html>');
        const list = rank(q, 10, eng);
        if (eng === 'bing') return res.end(`<html><body><ol id="b_results">${list.map((pg) => `<li class="b_algo"><h2><a href="http://${pg.host}:${port}${pg.path}">${pg.title.slice(0, 70)}</a></h2><p>${pg.title}</p></li>`).join('') || '<li class="b_no">No results</li>'}</ol></body></html>`);
        return res.end(`<html><body><div class="results">${list.slice().sort(() => Math.random() - 0.5).map((pg) => `<div class="result results_links"><a class="result__a" href="http://${pg.host}:${port}${pg.path}">${pg.title.slice(0, 70)}</a><a class="result__snippet">${pg.title}</a></div>`).join('') || '<div class="no-results">No results.</div>'}</div></body></html>`);
      }
      // a shop
      C.shop++;
      await sleep(120 + Math.random() * 280);
      const pg = world.pages.get(host + u.pathname);
      if (!pg) { C.shop404++; res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end('<html><body>Not found</body></html>'); }
      const html = pageHtml(pg, srv.address().port);
      C.shopBytes += html.length;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    srv.keepAliveTimeout = 5000;
    srv.listen(0, '0.0.0.0', () => resolve(srv));
  });
}

// ---------- PostgreSQL through a «far away» proxy ----------
function startDbProxy(rttMs) {
  const half = Math.max(0, rttMs / 2);
  const target = new URL(PG);
  return new Promise((resolve) => {
    const srv = net.createServer((c) => {
      const up = net.connect(Number(target.port) || 5432, target.hostname);
      const pipe = (from, to) => from.on('data', (b) => { setTimeout(() => { try { to.write(b); } catch (_) { /* closed */ } }, half); });
      pipe(c, up); pipe(up, c);
      const end = () => { setTimeout(() => { c.destroy(); up.destroy(); }, half + 5); };
      c.on('close', end); up.on('close', end); c.on('error', () => {}); up.on('error', () => {});
    });
    srv.listen(0, '127.0.0.1', () => { const u = new URL(PG); u.port = String(srv.address().port); resolve({ srv, url: u.toString() }); });
  });
}

// ---------- CPU / RSS of a process tree (Linux /proc) ----------
const TICK = Number(execSync('getconf CLK_TCK').toString().trim()) || 100;
function children(pid) { try { return fs.readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number); } catch (_) { return []; } }
function tree(pid) { const out = [pid]; for (let i = 0; i < out.length; i++) out.push(...children(out[i])); return out; }
function procStat(pid) {
  try {
    const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); const f = s.slice(s.lastIndexOf(')') + 2).split(' ');
    return { cpu: (Number(f[11]) + Number(f[12])) / TICK, rss: Number(f[21]) * 4096 };
  } catch (_) { return null; }
}
function sampler(pids) {
  let prev = null;
  return () => {
    const now = Date.now();
    const cur = {};
    for (const [name, root] of Object.entries(pids)) {
      let cpu = 0, rss = 0, n = 0;
      for (const p of tree(root)) { const s = procStat(p); if (s) { cpu += s.cpu; rss += s.rss; n++; } }
      cur[name] = { cpu, rss, n };
    }
    const out = { t: now };
    if (prev) for (const k of Object.keys(cur)) out[k] = { cpuPct: Math.round((100 * (cur[k].cpu - prev.cur[k].cpu)) / ((now - prev.t) / 1000)), rssMB: Math.round(cur[k].rss / 1048576), procs: cur[k].n };
    prev = { t: now, cur };
    return out;
  };
}

// ---------- one run ----------
const pct = (a, p) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
async function oneRun(runNo) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-pbench-'));
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  for (const k of Object.keys(C)) delete C[k];
  Object.assign(C, { engine: {}, shop: 0, shopBytes: 0, shop404: 0 });
  const W = (n, v) => fs.writeFileSync(path.join(DATA, n + '.json'), JSON.stringify(v));
  const now = new Date().toISOString();
  W('catalog-sf', { syncedAt: now, source: 'api', products: world.ours.map((p) => ({ id: p.id, type: 'simple', parent: 0, name: p.name, varLabel: '', slug: 'p' + p.id, sku: p.sku, ean: p.ean, url: 'https://shop.example/p/' + p.id, price: p.price, regular: p.price, sale: 0, priceMax: 0, inStock: true, purchasable: true, cats: [11], catNames: [p.truth.kind[0]], tags: [], brand: p.brand, brandSource: 'brands', attrs: [], images: ['https://shop.example/i/' + p.id + '.jpg'], thumb: '', imageAlts: [], desc: '<p>Περιγραφή.</p>', short: '', variations: [], status: 'publish' })), categories: [{ id: 11, name: 'Είδη', slug: 'eidi', parent: 0, count: N, url: '' }], info: {}, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full' });
  W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [], info: {}, lastFullAt: now, syncStartedAt: now, engine: 2, mode: 'full' });
  W('settings', SEARXNG ? { firstRunDone: true, webResearch: { apis: { searxng: true, brave: false, google: false } } } : { firstRunDone: true });
  W('competitors', []); W('competitors-meta', { seed: 99 }); W('costs', {});

  const worldSrv = await startWorld();
  const wport = worldSrv.address().port;
  if (SEARXNG) W('search-keys', { searxng: { url: `http://127.0.0.1:${wport}/searxng` } });
  const proxy = await startDbProxy(DB_RTT);
  { const db = require(path.join(APP, 'lib/db')); const pool = await db.connect(PG); await db.reset(pool); await pool.query('TRUNCATE documents'); await pool.end(); }
  const port = 21000 + Math.floor(Math.random() * 2000);
  const base = `http://127.0.0.1:${port}`;
  const noProxy = '127.0.0.1,localhost,' + SHOPS.join(',');
  const env = Object.assign({}, process.env, { SFK_MODE: 'server', SFK_PORT: String(port), SFK_DATA: DATA, APPDATA: path.join(tmp, 'cfg'), SFK_NO_AUTOSYNC: '1', SFK_ADMIN_USER: 'admin', SFK_ADMIN_PASSWORD: 'Bench-pass-123456', SFK_SECRET_KEY: 'k'.repeat(40),
    SFK_DATABASE_URL: proxy.url, NO_PROXY: noProxy, no_proxy: noProxy, SFK_GITHUB_DATA: '', SFK_GITHUB_TOKEN: '', SFK_COMPARE: '0',
    SFK_SEARCH_BING: `http://127.0.0.1:${wport}/bing`, SFK_SEARCH_DDG: `http://127.0.0.1:${wport}/ddg`, SFK_SEARCH_YAHOO: `http://127.0.0.1:${wport}/yahoo`, SFK_OLLAMA_URL: `http://127.0.0.1:${wport}/no-ollama` });
  const server = spawn(process.execPath, [path.join(APP, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.add(server.pid); server.on('exit', () => kids.delete(server.pid));
  let slog = ''; server.stdout.on('data', (b) => { slog += b; if (slog.length > 2e6) slog = slog.slice(-1e6); }); server.stderr.on('data', (b) => { slog += b; });
  for (let i = 0; i < 600 && !/Ready:/.test(slog); i++) await sleep(100);
  await sleep(1500);
  const li = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'Bench-pass-123456' }) });
  const H = { Cookie: (li.headers.get('set-cookie') || '').split(';')[0], 'X-SFK': (await li.json()).csrf, 'Content-Type': 'application/json' };
  const get = async (p) => (await fetch(base + p, { headers: H })).json();
  const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(b || {}) })).json();
  // a paired computer (its own home: its own, empty, search memory)
  const home = path.join(tmp, 'worker');
  const wenv = Object.assign({}, env, { SFK_WORKER_HOME: home, APPDATA: path.join(home, 'cfg'), LOCALAPPDATA: path.join(home, 'local'), SFK_QCACHE_DIR: path.join(home, 'qcache') });
  delete wenv.SFK_DATA; delete wenv.SFK_MODE; delete wenv.SFK_PORT; delete wenv.SFK_DATABASE_URL;
  const code = (await post('/api/workers/pair')).code;
  await new Promise((r) => { const p = spawn(process.execPath, [path.join(APP, 'worker.js'), 'pair', base, code], { env: wenv }); p.on('exit', r); });
  const ws = await get('/api/workers');
  const wid = ws.workers[0].id;
  await post('/api/workers/perf', { id: wid, profile: PROFILE });
  await get('/api/system/perf?reset=1');
  const t0 = Date.now();
  await post('/api/workers/mode', { id: wid, mode: 'always' });
  const worker = spawn(process.execPath, [path.join(APP, 'worker.js')], { env: wenv, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.add(worker.pid);
  let wlog = ''; worker.stdout.on('data', (b) => { wlog += b; if (wlog.length > 2e6) wlog = wlog.slice(-1e6); }); worker.stderr.on('data', (b) => { wlog += b; });

  // samples every 2″: CPU / RSS, the screens' time, progress
  const sample = sampler({ server: server.pid, worker: worker.pid });
  sample();
  const series = [], ui = { pulse: [], work: [], ping: [] };
  let done = 0;
  const webCodes = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'web-codes.json'), 'utf8')).products || {}; } catch (_) { return null; } };
  const timeUi = async (p, list) => { const a = Date.now(); try { const r = await fetch(base + p, { headers: H, signal: AbortSignal.timeout(20000) }); await r.arrayBuffer(); list.push(Date.now() - a); } catch (_) { list.push(20000); } };
  let last = null;
  const deadline = t0 + TIMEOUT_MIN * 60000;
  for (let tick = 0; Date.now() < deadline; tick++) {
    await sleep(2000);
    const s = sample();
    // (an open screen: the pulse every 8″ as in the program, the work centre every 10″, /ping as the server's own clock)
    await Promise.all([tick % 4 === 0 ? timeUi('/api/pulse', ui.pulse) : null, timeUi('/ping', ui.ping), tick % 5 === 0 ? timeUi('/api/work', ui.work) : null]);
    if (tick % 5 === 0) { const wc = webCodes(); if (wc) { last = wc; done = Object.values(wc).filter((e) => e && e.status).length; } }
    s.done = done;
    series.push(s);
    if (tick % 30 === 0) process.stdout.write(`  [${LABEL} #${runNo}] ${Math.round((Date.now() - t0) / 1000)}″ · ${done}/${N} προϊόντα · server ${s.server ? s.server.cpuPct + '% ' + s.server.rssMB + 'MB' : ''} · worker ${s.worker ? s.worker.cpuPct + '% ' + s.worker.rssMB + 'MB/' + s.worker.procs : ''}\n`);
    if (done >= N) break;
  }
  const wall = (Date.now() - t0) / 1000;
  if (AS_PC) console.log(`  [${LABEL}] Google μέσα στο SearXNG: ${C.engine.sxGood || 0} απαντήσεις, ${C.engine.sxSilent || 0} χωρίς απάντηση σε ${Math.round(wall / 60)}′`);
  const perf = await get('/api/system/perf');
  const jobs = await get('/api/jobs').catch(() => []);
  worker.kill('SIGTERM'); await sleep(500); try { for (const p of tree(worker.pid)) process.kill(p, 'SIGKILL'); } catch (_) { /* gone */ }
  await sleep(1500);
  server.kill('SIGTERM'); await sleep(1500); try { server.kill('SIGKILL'); } catch (_) { /* gone */ }
  killKids();
  worldSrv.close(); proxy.srv.close();
  const wc = webCodes() || last || {};

  // ---------- the numbers ----------
  const entries = Object.entries(wc).filter(([, e]) => e && e.status);
  const times = entries.map(([, e]) => (e.sum && e.sum.time) || null).filter(Boolean);
  const T = (k) => times.map((t) => Number(t[k]) || 0);
  let hits = 0, right = 0, trap = 0, other = 0, found = 0, truthShops = 0, foundShops = 0;
  const byId = new Map(world.ours.map((p) => [p.id, p]));
  for (const [k, e] of entries) {
    const p = byId.get(Number(k.split(':')[1]));
    if (!p) continue;
    truthShops += p.shops.length;
    const got = new Set();
    for (const h of e.hits || []) {
      hits++;
      let u; try { u = new URL(h.url); } catch (_) { continue; }
      const pg = world.pages.get(u.hostname + u.pathname);
      if (pg && pg.of === p.id && !pg.trap) { right++; got.add(u.hostname); } else if (pg && pg.of === p.id && pg.trap) trap++; else other++;
    }
    foundShops += got.size;
    if (got.size) found++;
  }
  // (10/12) why each research stopped, and how many searches it made (the work per product: docs/BENCHMARK-RESEARCH.md §15)
  const stops = {}; let searchesAll = 0;
  for (const [, e] of entries) { stops[e.stop || '-'] = (stops[e.stop || '-'] || 0) + 1; searchesAll += Number(e.queries) || 0; }
  const productsDone = entries.length;
  const engineReq = Object.values(C.engine).reduce((a, x) => a + x, 0);
  const avg = (list, k) => { const v = list.map((x) => x[k]).filter((x) => x && x.cpuPct != null); return v.length ? { cpuAvg: Math.round(v.reduce((a, x) => a + x.cpuPct, 0) / v.length), cpuP95: pct(v.map((x) => x.cpuPct), 95), rssAvgMB: Math.round(v.reduce((a, x) => a + x.rssMB, 0) / v.length), rssMaxMB: Math.max(...v.map((x) => x.rssMB)), procs: Math.max(...v.map((x) => x.procs)) } : null; };
  const w0 = (perf.workers || [])[0] || {};
  const R = {
    label: LABEL, run: runNo, at: new Date(t0).toISOString(), commit: (() => { try { return execSync('git rev-parse --short HEAD', { cwd: APP }).toString().trim(); } catch (_) { return ''; } })(),
    workerRev: require(path.join(APP, 'lib/workerrev')), cpus: os.cpus().length, ramGB: Math.round(os.totalmem() / 1073741824), profile: PROFILE, dbRttMs: DB_RTT, n: N,
    wallS: Math.round(wall), productsDone, productsPerHour: Math.round((productsDone * 3600) / wall),
    // (the rate in the middle of the run, 10% → 90% done: without the start and the last group running alone)
    steadyPerHour: (() => { const a = series.find((x) => x.done >= N * 0.1), b = series.find((x) => x.done >= N * 0.9); return a && b && b.t > a.t ? Math.round(((b.done - a.done) * 3600000) / (b.t - a.t)) : null; })(),
    perProductS: { p50: pct(T('total'), 50), p90: pct(T('total'), 90), p99: pct(T('total'), 99), search: pct(T('search'), 50), shops: pct(T('shops'), 50), pages: pct(T('pages'), 50), ai: pct(T('ai'), 50) },
    requests: { engines: C.engine, enginePerProduct: +(engineReq / Math.max(1, productsDone)).toFixed(1), shopPages: C.shop, shopPagesPerProduct: +(C.shop / Math.max(1, productsDone)).toFixed(1), shop404: C.shop404, shopMB: Math.round(C.shopBytes / 1048576) },
    research: { stops, searchesPerProduct: entries.length ? +(searchesAll / entries.length).toFixed(2) : null },
    accuracy: { hits, right, trapWrongColour: trap, otherWrong: other, precision: hits ? +(right / hits).toFixed(3) : null, recallShops: truthShops ? +(foundShops / truthShops).toFixed(3) : null, productsWithSame: found, productsSellable: world.ours.filter((p) => p.shops.length).length },
    queue: perf.server.queue, waits: w0.wait || null,
    resources: { server: avg(series, 'server'), worker: avg(series, 'worker'), serverPeakHeapMB: perf.mem && perf.mem.heapMB },
    loop: perf.server.loop, db: { queries: perf.server.db.queries, ms: perf.server.db.ms, perProduct: +(perf.server.db.queries / Math.max(1, productsDone)).toFixed(1), top: perf.server.db.kinds.slice(0, 8) },
    store: { writes: perf.server.store.writes, mb: perf.server.store.mb, ms: perf.server.store.ms, top: perf.server.store.files.slice(0, 6) },
    partial: perf.server.partial,
    ui: { pulseP50: pct(ui.pulse, 50), pulseP95: pct(ui.pulse, 95), pingP95: pct(ui.ping, 95), workP50: pct(ui.work, 50), workP95: pct(ui.work, 95) },
    routes: (perf.routes && perf.routes.routes || []).filter((r) => /worker|pulse|work/.test(r.route)).slice(0, 8),
    jobs: Array.isArray(jobs) ? jobs.length : null,
  };
  fs.writeFileSync(path.join(OUT, `${LABEL}-${runNo}.json`), JSON.stringify(Object.assign({}, R, { series }), null, 1));
  if (process.env.BENCH_KEEP_LOGS) { fs.writeFileSync(path.join(OUT, `${LABEL}-${runNo}.server.log`), slog); fs.writeFileSync(path.join(OUT, `${LABEL}-${runNo}.worker.log`), wlog); }
  if (process.env.BENCH_KEEP_DATA) console.log('data kept: ' + DATA); else try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* left */ }
  return R;
}

(async () => {
  console.log(`Μέτρηση ροής έρευνας: ${N} προϊόντα, ${PAGES.length} σελίδες σε ${SHOPS.length} καταστήματα, ${RUNS} εκτελέσεις, βάση +${DB_RTT} ms, προφίλ ${PROFILE}`);
  const all = [];
  for (let r = 1; r <= RUNS; r++) {
    const R = await oneRun(r);
    all.push(R);
    console.log(JSON.stringify(R, null, 1));
  }
  fs.writeFileSync(path.join(OUT, `${LABEL}-summary.json`), JSON.stringify(all, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
