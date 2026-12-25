'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// SF Κέντρο — the parts that had no test of their own (checked 24/11): the network guard (DNS rebinding), the ads
// rules (what may be advertised), the PIN lock and the vault of passwords, the suppliers, the audit log.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const dns = require('dns');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-units-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
delete process.env.SFK_ALLOW_PRIVATE;
delete process.env.SFK_TREAT_PUBLIC;

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);

(async () => {
  const store = require(APP + '/lib/store'); store.init();

  section('Δίκτυο: η διεύθυνση που ελέγχθηκε είναι αυτή που συνδέεται (DNS rebinding)');
  const H = require(APP + '/lib/http');
  const srv = http.createServer((q, r) => r.end('SECRET of this machine'));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  // a name that says «public» when it is checked, and «this machine» when the connection is made
  const real = dns.lookup;
  let n = 0;
  dns.lookup = (host, opts, cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    if (host !== 'rebind.example') return real(host, opts, cb);
    n++;
    const addr = n === 1 ? '93.184.216.34' : '127.0.0.1';
    return opts && opts.all ? cb(null, [{ address: addr, family: 4 }]) : cb(null, addr, 4);
  };
  let err = null, body = '';
  try { const r = await H.get(`http://rebind.example:${port}/`, { retries: 0, timeout: 5000 }); body = r.text; } catch (e) { err = e; }
  dns.lookup = real;
  ok(n >= 2 && err && err.private && !/SECRET/.test(body), 'a name that answers «public» to the check and «127.0.0.1» to the connection gets nothing', JSON.stringify([n, err && err.message, body.slice(0, 20)]));
  let e2 = null; try { await H.get(`http://127.0.0.1:${port}/`, { retries: 0, timeout: 5000 }); } catch (e) { e2 = e; }
  ok(e2 && e2.private, 'an address of this machine is refused (as before)');
  srv.close();
  ok(H.privateIp('10.1.2.3') && H.privateIp('169.254.169.254') && H.privateIp('::ffff:127.0.0.1') && !H.privateIp('93.184.216.34'), 'private ranges: LAN, the cloud\'s metadata, IPv6-mapped loopback — a public one passes');

  section('Cloudflare: ποιο μπλοκ, και η ανάγνωση του δικού μας site δεν χάνεται σε ένα όριο ρυθμού');
  {
    const hdr = (o) => ({ get: (k) => o[k.toLowerCase()] || null, keys: () => Object.keys(o)[Symbol.iterator]() });
    const cfh = { server: 'cloudflare', 'cf-ray': '8f00aa11bb22cc33-ATH' };
    const k1 = H.cloudflareOf(429, '<title>Access denied</title> error code: 1015', hdr(cfh));
    const k2 = H.cloudflareOf(403, '<h1>Error 1020</h1> Access denied', hdr(cfh));
    const k3 = H.cloudflareOf(403, '<title>Just a moment...</title>', hdr(Object.assign({ 'cf-mitigated': 'challenge' }, cfh)));
    const k4 = H.cloudflareOf(403, 'forbidden', hdr({ server: 'nginx' }));
    ok(k1.kind === 'rate' && k1.code === '1015' && k1.ray === '8f00aa11bb22cc33-ATH' && k2.kind === 'firewall' && k3.kind === 'challenge' && k4 === null, 'which Cloudflare mechanism: rate limit (1015), a firewall rule (1020), the «Just a moment» check; not Cloudflare = nothing', JSON.stringify([k1, k2.kind, k3.kind, k4]));
    process.env.SFK_ALLOW_PRIVATE = '1'; process.env.SFK_CF_WAITS = '50,50';
    let hits = 0, page2 = 0;
    const woo = http.createServer((q, r) => {
      hits++;
      const pg = Number(new URL(q.url, 'http://x').searchParams.get('page') || 1);
      // page 2 is refused twice by the «rate limit», then given
      if (pg === 2 && page2++ < 2) { r.writeHead(429, { server: 'cloudflare', 'cf-ray': 'abc-ATH', 'content-type': 'text/html' }); return r.end('<title>Access denied</title> error code: 1015'); }
      r.writeHead(200, { 'content-type': 'application/json', 'x-wp-total': '250', 'x-wp-totalpages': '3' });
      r.end(JSON.stringify(Array.from({ length: pg === 3 ? 50 : 100 }, (_, i) => ({ id: pg * 1000 + i }))));
    });
    await new Promise((r) => woo.listen(0, '127.0.0.1', r));
    delete require.cache[require.resolve(APP + '/lib/catalog')];
    const catalog = require(APP + '/lib/catalog');
    const waits = [];
    const res = await catalog.fetchAll(`http://127.0.0.1:${woo.address().port}`, 'products', '', { onWait: (ms, cf) => waits.push(cf.kind) });
    ok(res.items.length === 250 && waits.join() === 'rate,rate' && page2 === 3, 'a page refused by the rate limit: a pause and the same page again — the whole reading is not lost', JSON.stringify([res.items.length, waits, page2]));
    const fw = http.createServer((q, r) => { r.writeHead(403, { server: 'cloudflare', 'cf-ray': 'fw-ATH' }); r.end('<h1>Error 1020</h1> Access denied'); });
    await new Promise((r) => fw.listen(0, '127.0.0.1', r));
    let fe = null; const w2 = [];
    try { await catalog.fetchAll(`http://127.0.0.1:${fw.address().port}`, 'products', '', { onWait: () => w2.push(1) }); } catch (e) { fe = e; }
    ok(fe && fe.cf && fe.cf.kind === 'firewall' && !w2.length && /κανόνας firewall/.test(fe.message) && /fw-ATH/.test(fe.message), 'a firewall rule of the site (1020): said at once, with its Ray (waiting does not change it)', fe && fe.message);
    woo.close(); fw.close(); delete process.env.SFK_ALLOW_PRIVATE; delete process.env.SFK_CF_WAITS;
  }

  section('Ενημέρωση υπολογιστών: το cloud (Docker) έχει όλα τα αρχεία του πακέτου');
  {
    // 24/11: every update answered HTTP 400 — the image of the cloud had no worker.js / vendor, the pack could not be built
    const su = require(APP + '/lib/selfupdate');
    const docker = fs.readFileSync(path.join(APP, 'Dockerfile'), 'utf8');
    const copied = [...docker.matchAll(/^COPY\s+(.+?)\s+\S+\s*$/gm)].flatMap((m) => m[1].split(/\s+/));
    const img = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-img-'));
    for (const c of copied) { const from = path.join(APP, c); if (!fs.existsSync(from)) continue; fs.cpSync(from, path.join(img, c), { recursive: true }); }
    let pk = null, perr = null;
    try { pk = su.build(img, { forRev: '2026-11-24a' }); } catch (e) { perr = e; }
    ok(pk && pk.buf.length > 100000 && !perr, 'the pack of the computers is built from exactly the files the cloud image has (worker.js, lib, vendor)', perr && perr.message);
    const names = pk ? Object.keys(JSON.parse(require('zlib').gunzipSync(pk.buf).toString('utf8')).files) : [];
    ok(names.includes('worker.js') && names.includes('vendor/node-html-parser.js') && names.includes('lib/workerrev.js'), 'it has the worker, its HTML reader and its revision', names.filter((n) => !n.startsWith('lib/')).join(','));
    fs.rmSync(img, { recursive: true, force: true });
  }

  section('Τι κάνει τώρα ο υπολογιστής: online ≠ εργάτης ≠ εκτέλεση (μόνο από πραγματικές ενδείξεις)');
  {
    const LV = require(APP + '/lib/liveview');
    const t = Date.now();
    const j = (id, o) => Object.assign({ id, type: 'codes.web', label: 'Έρευνα', status: 'running', workerId: 'w1', worker: 'PC', attempts: 1, maxAttempts: 2, what: 'ΣΑΚΙΔΙΟ MIL-TEC', startedAt: t - 120000, beatAt: t - 5000, progressAt: t - 20000, leaseUntil: t + 60000, done: 3, total: 8, msg: 'αναζήτηση DuckDuckGo' }, o);
    const live = [
      j('a'),                                                           // a runner holds it, «still working» fresh, it moved: runs
      j('b'),                                                           // handed out 2′ ago, no runner holds it: orphan
      j('c', { beatAt: t - 200000 }),                                   // held, but no «still working» for 3′+: stalled
      j('d', { progressAt: t - 10 * 60000 }),                           // held, alive, no progress for 10′: running, not moving
      j('e', { startedAt: t - 3000 }),                                  // just handed out: starting
      j('f', { status: 'queued', workerId: '', attempts: 1 }),          // again in line after a failure
      j('g', { workerId: 'cloud', type: 'market.shop' }),
    ];
    const recent = [j('r1', { status: 'completed', endedAt: t - 3600e3 }), j('r2', { status: 'failed', endedAt: t - 7200e3, error: 'x' })];
    const loads = new Map([['w1', { at: t - 2000, cpu: 40, ram: 50, runners: 6, slots: 4, perf: { slots: 4, label: 'Κανονική' }, held: ['a', 'c', 'd'].map((id, i) => ({ id, attempt: 1, runner: i, lane: '' })), runnerList: [0, 1, 2, 3].map((i) => ({ i, lane: '', job: ['a', 'c', 'd'][i] || '', paused: false, rssMB: 90 })).concat([{ i: 4, lane: 'ai.call', job: '', paused: false }, { i: 5, lane: 'codes.one', job: '', paused: false }]), ai: { busy: false, waiting: 0 }, engines: { ddg: 'ok' } }]]);
    const workers = [{ id: 'w1', name: 'STUDIODESKTOP', online: true, lastSeen: new Date(t - 5000).toISOString(), mode: 'always', caps: { rev: '2026-11-25a', ollama: ['qwen2.5:7b'], ollamaInfo: { ok: true } } }];
    const v = LV.build({ now: t, snap: { live, recent }, workers, loads, active: () => true, workerRev: '2026-11-25a' });
    const c = v.computers[0];
    const st = Object.fromEntries(c.jobs.map((x) => [x.id, x.state]));
    ok(st.a === 'moving' && st.b === 'orphan' && st.c === 'stalled' && st.d === 'running' && st.e === 'starting', 'every job as it really is: runs and moves · NO runner (orphan) · held without «still working» · runs without progress · just handed out', JSON.stringify(st));
    ok(c.jobs.find((x) => x.id === 'b').text === 'Ο υπολογιστής επικοινωνεί, αλλά η εργασία δεν εκτελείται από ενεργό εργάτη' && c.verdict.state === 'crit', 'said in words, and the card of the computer is red (it talks, but a job runs nowhere)', c.verdict.text);
    ok(c.jobs.find((x) => x.id === 'a').runner === 0 && c.jobs.find((x) => x.id === 'a').via === 'DuckDuckGo', 'which runner runs it, and through what');
    const L = Object.fromEntries(c.layers.map((x) => [x.id, x.ok]));
    ok(L.online && L.worker && L.runners && !L.running, 'the layers apart: talks ✓ · worker ✓ · runners ✓ · «really running» ✗ (one orphan)', JSON.stringify(L));
    ok(v.queue.assigned === 6 && v.queue.withRunner === 4 && v.queue.orphan === 1 && v.queue.queued === 1 && v.queue.failed24 === 1 && v.queue.done24 === 1, 'the queue in one moment: handed out 6, with a runner 4 (3 + the cloud), orphan 1, in line 1', JSON.stringify(v.queue));
    ok(v.byKind.find((k) => k.id === 'web').retry === 1, 'by kind of work: «again after a failure» apart from «in line»');
    const stale = LV.build({ now: t, snap: { live, recent }, workers, loads: new Map([['w1', Object.assign({}, loads.get('w1'), { at: t - 60000 })]]), active: () => true });
    ok(stale.computers[0].jobs.every((x) => ['unknown', 'starting'].includes(x.state)) && stale.computers[0].verdict.state === 'unknown', 'no fresh report from the computer: «we do not know» — never «running»');
    const off = LV.build({ now: t, snap: { live: [], recent: [] }, workers: [Object.assign({}, workers[0], { online: false })], loads: new Map(), active: () => true });
    ok(off.computers[0].verdict.state === 'off' && !off.computers[0].layers[0].ok, 'switched off: said, nothing else claimed');
    ok(c.ai.state === 'idle' && LV.aiOf(workers[0], { ai: { busy: true, waiting: 2 } }, []).state === 'busy' && LV.aiOf({ caps: { ollamaInfo: { ok: false, error: 'ECONNREFUSED' } } }, null, []).state === 'down', 'the AI: connected and idle · answering now · not answering');
  }

  section('Εκτίμηση κίνησης δικτύου για διάγνωση: μετριέται ανά κατηγορία');
  {
    process.env.SFK_BANDWIDTH_GB = String(1 / 1024); // (1 MB for the test)
    delete require.cache[require.resolve(APP + '/lib/bandwidth')];
    const bw = require(APP + '/lib/bandwidth');
    store.write(bw.KEY, { months: {} });
    bw.add('http.screens', 200 * 1024);
    let v = bw.view();
    ok(v.level === 'ok' && v.used >= 200 * 1024 && v.by['http.screens'] === 200 * 1024, 'traffic is counted by kind with an allowance for protocol overhead', JSON.stringify([v.level, v.used]));
    bw.add('db.docs', 500 * 1024); bw.flush();
    v = bw.view();
    ok(v.level === 'economy' && bw.economy() && !bw.strict(), 'from 60% of the month\'s allowance: economy (more slowly, the same work)');
    bw.add('github', 300 * 1024); bw.flush();
    ok(bw.strict(), 'from 85%: only what must be sent (the GitHub copy waits)');
    ok(store.read(bw.KEY).months[new Date().toISOString().slice(0, 7)].by.github === 300 * 1024, 'kept by month, so that a restart does not forget it');
    store.write(bw.KEY, { months: {} });
    delete process.env.SFK_BANDWIDTH_GB;
    delete require.cache[require.resolve(APP + '/lib/bandwidth')];
  }

  section('Διαφημίσεις: τι επιτρέπεται σε Google / Meta');
  const ad = require(APP + '/lib/adrules');
  const ev = (name, cats, brand) => ad.evaluate({ name, brand: brand || '' }, cats ? [cats.map((c) => ({ name: c, slug: c.toLowerCase() }))] : []);
  ok(ev('ΠΙΣΤΟΛΙ GLOCK 17 GEN5', ['ΟΠΛΑ', 'ΠΙΣΤΟΛΙΑ']).level === 'banned', 'a pistol in the weapons category: banned on Google and Meta');
  ok(ev('ΟΠΛΟΚΙΒΩΤΙΟ RIEFFEL 5 ΟΠΛΩΝ', ['ΟΠΛΑ', 'ΟΠΛΟΚΙΒΩΤΙΑ']).level === 'ok', 'a gun safe, even inside the weapons category: allowed (the safe rule comes first)');
  ok(ev('ΦΥΣΙΓΓΙΑ FEDERAL 12ΒΟΛΑ', ['ΦΥΣΙΓΓΙΑ']).level === 'banned', 'ammunition: banned');
  ok(ad.rank('banned') > ad.rank('google') && ad.rank('google') > ad.rank('ok'), 'the levels in order (banned > not Google > allowed)');
  const tac = ev('ΣΑΚΙΔΙΟ 5.11 TACTICAL RUSH 12', ['ΣΑΚΙΔΙΑ'], '5.11 TACTICAL');
  ok(tac.level !== 'banned', 'the brand «5.11 TACTICAL» is not a weapon word (a backpack stays allowed)', JSON.stringify(tac));

  section('Κλείδωμα με PIN και θησαυροφυλάκιο κωδικών');
  const sec = require(APP + '/lib/security');
  let pe = null; try { sec.setPin('123456'); } catch (e) { pe = e; }
  ok(pe && /εύκολο/.test(pe.message), 'an easy PIN (123456) is refused');
  sec.setPin('7391-alpha');
  ok(sec.hasPin() && !sec.isLocked(), 'a PIN is set; the program stays open for the one who set it');
  const saved = JSON.stringify(store.read('security'));
  ok(!saved.includes('7391-alpha') && /"hash"/.test(saved), 'the PIN itself is never kept: only its slow hash');
  const blob = sec.wrap('b2b-pass-xyz');
  ok(blob !== 'b2b-pass-xyz' && sec.unwrap(blob) === 'b2b-pass-xyz', 'a supplier\'s password is sealed with the PIN and opened again');
  sec.lock();
  ok(sec.isLocked(), 'locked');
  let we = null; try { sec.unlock('wrong-pin-1'); } catch (e) { we = e; }
  ok(we && /Λάθος PIN/.test(we.message) && sec.isLocked(), 'a wrong PIN: refused, stays locked');
  ok(sec.unlock('7391-alpha') && !sec.isLocked(), 'the right PIN opens it');
  sec.removePin('7391-alpha');
  ok(!sec.hasPin(), 'the PIN can be removed (with the PIN)');

  section('Αντιπρόσωποι');
  const sup = require(APP + '/lib/suppliers');
  let se = null; try { sup.save({ name: '   ' }); } catch (e) { se = e; }
  ok(se && /υποχρεωτικό/.test(se.message), 'a supplier without a name is refused');
  const s1 = sup.save({ name: 'Αντιπρόσωπος Α', brands: 'PENTAGON, MIL-TEC ,PENTAGON', markup: '', code: 'ab-12!' }).supplier;
  ok(s1.brands.join() === 'PENTAGON,MIL-TEC' && s1.markup === 80 && s1.code === 'AB12', 'brands without doubles, the default markup 80%, a clean short code', JSON.stringify([s1.brands, s1.markup, s1.code]));
  const r2 = sup.save({ name: 'Αντιπρόσωπος Β', brands: ['PENTAGON'] });
  const s2 = r2.supplier;
  ok(r2.clashes.length === 1 && r2.clashes[0].brand === 'PENTAGON', 'the same brand at two suppliers is said when it is saved (who brings it?)', JSON.stringify(r2.clashes));
  ok(!JSON.stringify(sup.view(Object.assign({}, s2, { b2bPass: 'x' }))).includes('"b2bPass"'), 'a supplier\'s B2B password never goes back to the screen');
  const info = require(APP + '/lib/supplierinfo');
  ok(info.normPhone('+30 210 1234567') === '210 123 4567' && info.normPhone('6971234567') === '697 123 4567' && info.normPhone('12') === '', 'phone numbers: +30 taken off, grouped; a broken one is left empty');

  section('Ιστορικό ενεργειών');
  const audit = require(APP + '/lib/audit');
  const sm = audit.summary({ password: 'p', token: 't', ids: [1, 2, 3, 4, 5, 6, 7], name: 'Χ', obj: { a: 1 } });
  ok(!('password' in sm) && !('token' in sm) && sm.ids === '7 στοιχεία' && sm.name === 'Χ' && sm.obj === '…', 'what is written: no password or token, counts instead of long lists', JSON.stringify(sm));
  await audit.record('alex', 'έγκριση', 'sf:1', { n: 1 });
  const l = await audit.list(5);
  ok(Array.isArray(l) && l[0] && l[0].actor === 'alex' && l[0].action === 'έγκριση', 'who did what and when is kept');


  section('Ακρίβεια & εκμάθηση: πόσες από τις 100 αντιστοιχίες είναι σωστές, μετρημένο από τους ελέγχους σου');
  {
    const catalog = require(APP + '/lib/catalog');
    const acc = require(APP + '/lib/accuracy');
    const market = require(APP + '/lib/market');
    const prods = Array.from({ length: 12 }, (_, i) => catalog.fromStoreApi({ id: 100 + i, name: 'ΣΑΚΙΔΙΟ PENTAGON MODEL' + i + ' ΜΑΥΡΟ', slug: 's' + i, type: 'simple', permalink: 'https://shop.example/s' + i, sku: 'K' + (100 + i), prices: { price: '5000', regular_price: '5000', currency_minor_unit: 2 }, images: [], categories: [], is_in_stock: true }));
    store.write('catalog-sf', { syncedAt: new Date().toISOString(), source: 'api', products: prods, categories: [] });
    store.write('catalog-st', { syncedAt: new Date().toISOString(), source: 'api', products: [], categories: [] });
    const offer = (host, i, o) => Object.assign({ shop: host, competitorId: host, url: `https://${host}/p${i}`, name: 'Pentagon Model' + i + ' Black' + (host === 'bad.gr' ? ' Set' : ''), price: 49, inStock: true, match: 'exact', how: 'sku', ev: ['ίδιος κωδικός'], score: 1, country: 'GR', seenAt: new Date().toISOString() }, o || {});
    const m = {};
    for (let i = 0; i < 12; i++) m['sf:' + (100 + i)] = { at: new Date().toISOString(), competitors: [offer('good.gr', i), offer('bad.gr', i), offer('sim.gr', i, { match: 'similar', how: 'words' })] };
    store.write('market', m);
    const smp = acc.sample(10);
    ok(smp.rows.length === 10 && smp.left === 24 && smp.rows.every((r) => r.prog.match === 'exact' && r.ours.name && r.theirs.url), 'the sample: 10 matches the program counts by itself (never the «similar» ones), at random, with ours next to theirs', JSON.stringify([smp.rows.length, smp.left]));
    // the owner checks: good.gr always right, bad.gr wrong 3 of 4
    for (let i = 0; i < 4; i++) acc.check({ k: 'sf:' + (100 + i), url: `https://good.gr/p${i}`, verdict: 'yes', sample: true }, 'alex');
    for (let i = 0; i < 4; i++) acc.check({ k: 'sf:' + (100 + i), url: `https://bad.gr/p${i}`, verdict: i ? 'no' : 'yes', reason: i === 1 ? 'variant' : 'other', sample: true }, 'alex');
    acc.check({ k: 'sf:104', url: 'https://good.gr/p4', verdict: 'unsure', sample: true }, 'alex');
    const sb = acc.scoreboard();
    ok(sb.sample.n === 8 && sb.sample.yes === 5 && sb.sample.unsure === 1 && sb.sample.p === 62.5 && sb.sample.low < 62.5 && sb.sample.high > 62.5, 'the answer: 5 of 8 right = 62.5%, with its margin (few checks = wide margin); «not sure» does not count', JSON.stringify(sb.sample));
    ok(sb.wrongKinds.all === 3 && sb.wrongKinds.variant === 1, '«another colour / size» is a «no» (it counts as a mistake) and is told apart from «another product»', JSON.stringify(sb.wrongKinds));
    ok(acc.sample(30).rows.every((r) => !(r.k === 'sf:100' && /good\.gr/.test(r.theirs.url))), 'a checked match is not asked again');
    ok(sb.doubtShops.includes('bad.gr') && !sb.doubtShops.includes('good.gr'), 'it learns: a shop with 3 wrong of 4 is no longer believed by itself', JSON.stringify(sb.doubtShops));
    const e5 = market.compute('sf', catalog.byId('sf').get(105), store.read('market')['sf:105']);
    const b5 = e5.competitors.find((c) => /bad\.gr/.test(c.url)), g5 = e5.competitors.find((c) => /good\.gr/.test(c.url));
    ok(b5 && b5.flag === 'doubt' && !b5.used && /λάθος 3 από 4/.test(b5.note) && g5 && g5.flag !== 'doubt', 'its matches on other products now wait for a yes (their price does not count by itself); the good shop\'s still count', JSON.stringify([b5 && b5.flag, b5 && b5.note, g5 && g5.flag]));
    const md = store.read('market-decisions');
    ok(md['sf:102'] && md['sf:102'].no.includes('https://bad.gr/p2') && md['sf:101'].variant.includes('https://bad.gr/p1') && md['sf:100'].yes.includes('https://good.gr/p0') && !md['sf:104'], '«Άλλο προϊόν» here is «Όχι ίδιο» of Τιμές, «Ίδιο» the same «Ίδιο», «Άλλο χρώμα» kept as another colour; «not sure» changes nothing');
    // a person's yes / no in Τιμές is kept too, with what the program had said («similar» → it was the same)
    market.decide('sf', 106, 'https://sim.gr/p6', 'yes', { by: 'alex' });
    const sb2 = acc.scoreboard();
    ok(sb2.confirmations.n === 1 && sb2.confirmations.yes === 1, 'the answers in Τιμές count too («similar» that was the same)', JSON.stringify(sb2.confirmations));
    const d = acc.dossier('sf', 101);
    ok(d.rows.length === 3 && d.rows[0].prog.match === 'exact' && d.rows.some((r) => r.check && r.check.verdict === 'no'), 'one product: every match with what the program decided, why, and the owner\'s answer', JSON.stringify(d.rows.map((r) => [r.theirs.shop, r.prog.match, r.check && r.check.verdict])));
    // the AI's second opinion (a fake AI here: «no» for sim-looking shop bad.gr, «yes» otherwise)
    const judge = async (r) => ({ verdict: /bad\.gr/.test(r.theirs.url) ? 'no' : 'yes', why: 'δοκιμή', model: 'fake' });
    const ar = await acc.aiRound(50, { judge });
    const sb3 = acc.scoreboard();
    ok(ar.judged === 15 && sb3.ai.n === 15 && sb3.ai.doubts > 0, 'the AI judges the matches nobody judged (not those you answered), kept apart from yours', JSON.stringify([ar, sb3.ai.n, sb3.ai.doubts]));
    ok(acc.aiDoubts(20).every((r) => /bad\.gr/.test(r.theirs.url) && r.ai.verdict === 'no'), 'the AI\'s «no» are shown to you first (outside the random sample)');
    ok(!acc.aiAgreement().proven, 'the AI does not count in what is learned before it has agreed with you on ≥20 matches');
    const keepAi = store.read('match-checks').ai; store.update('match-checks', {}, (d) => { d.ai = {}; return d; });
    {
      const R = (want, said, n) => Array.from({ length: n }, () => ({ want, said }));
      ok(!acc.examResult(R('yes', 'no', 10).concat(R('yes', 'yes', 10), R('no', 'no', 20))).ok && !acc.examResult(R('yes', 'yes', 20).concat(R('no', 'yes', 20))).ok && acc.examResult(R('yes', 'yes', 17).concat(R('yes', 'no', 3), R('no', 'no', 12), R('no', 'unsure', 8))).ok, 'the exam: «no» for half the right ones, or «yes» for everything → fails; few wrong «no» and the wrong matches found → passes');
      // 22 matches the owner judged: an AI that always says «no» stops there, a good one goes on
      const keepAll = store.read('match-checks'), M0 = store.read('market'), ids = Object.keys(M0).slice(0, 1), k0 = ids[0];
      const M1 = JSON.parse(JSON.stringify(M0)); const urls = Array.from({ length: 22 }, (_, i) => `https://exam${i}.gr/p`);
      M1[k0].competitors = (M1[k0].competitors || []).concat(urls.map((url, i) => ({ url, shop: `exam${i}.gr`, name: (i % 2 ? 'WRONG ' : 'RIGHT ') + i, price: 10, match: 'exact', how: 'words' })));
      store.write('market', M1);
      store.update('match-checks', {}, (d) => { d.ai = {}; urls.forEach((url, i) => { d.items[k0 + '|' + url] = { k: k0, url, host: `exam${i}.gr`, kind: 'price', prog: { match: 'exact' }, verdict: i % 2 ? 'no' : 'yes', at: new Date().toISOString() }; }); return d; });
      const nCases = acc.examCases().cases.length;
      let q1 = 0; const no = { model: 'm1', judge: async () => { q1++; return { verdict: 'no', why: '', model: 'm1' }; } };
      const x1 = await acc.aiRound(50, no), asked1 = q1; const x2 = await acc.aiRound(50, no);
      ok(nCases >= 20 && x1.judged === 0 && /λάθος «όχι»/.test(x1.error) && asked1 === nCases && q1 === asked1 && x2.judged === 0 && !acc.aiDoubts(20).length && acc.scoreboard().ai.doubts === 0, 'an AI that says «no» to everything: stops after the exam, says why, sends no doubts to the owner, and is not asked again', JSON.stringify([nCases, asked1, q1, x1]));
      const x3 = await acc.aiRound(50, { model: 'm2', judge: async (r) => ({ verdict: /WRONG|bad\.gr/.test(r.theirs.name + r.theirs.url) ? 'no' : 'yes', why: '', model: 'm2' }) });
      ok(x3.judged > 0 && !x3.error && acc.aiAgreement().exam.ok, 'another model: examined again, passes, and the work goes on', JSON.stringify([x3, acc.aiAgreement()]));
      store.write('market', M0); store.write('match-checks', Object.assign({}, keepAll, { ai: {}, aiExam: null }));
    }
    ok(acc.codeProven({ sku: 'K16110-01', name: 'KYLER ΜΑΥΡΟ' }, { match: 'exact', how: 'code', sku: 'k16110 01', name: 'Kyler Black' }) && !acc.codeProven({ sku: 'K16110-01', name: 'KYLER ΜΑΥΡΟ' }, { match: 'exact', how: 'code', sku: 'K16110-01', name: 'Kyler Olive' }) && !acc.codeProven({ sku: '3610' }, { match: 'exact', how: 'code', sku: '3610' }), 'the same maker\'s code on both sides is proven (no question); not with another colour, not a short number');
    let bad = 0; const ar2 = await acc.aiRound(5, { judge: async () => { if (++bad >= 2) throw new Error('Ollama off'); return { verdict: 'yes', why: '', model: 'fake' }; } });
    ok(ar2.judged === 1 && /Ollama off/.test(ar2.error), 'an AI that stops answering: the round stops at once and says why');
    store.update('match-checks', {}, (d) => { d.ai = keepAi; return d; });
    // (11/12 «14 χιλιάδες αντιστοιχίες») same EAN both sides = no question; the same question once; all answers kept
    ok(acc.eanProven({ ean: '5012345678900' }, { match: 'exact', how: 'ean', ean: '5012345678900' }) && !acc.eanProven({ ean: '5012345678900' }, { match: 'exact', how: 'words', ean: '5012345678900' }) && !acc.eanProven({ ean: '' }, { match: 'exact', how: 'ean', ean: '' }) && !acc.eanProven({ ean: '5012345678900' }, { match: 'exact', how: 'ean', ean: '5012345678900', conflict: 'x' }), 'same valid EAN on both sides, found by the EAN, no conflict = proven (no AI question); words / no EAN / a conflict = asked');
    ok(acc.AI_MAX >= 50000, 'the AI\'s answers are kept for every match (5.000 made 14.000 a work that never ended)');
    { let asked = 0; const keep2 = store.read('match-checks').ai; store.update('match-checks', {}, (d) => { d.ai = {}; return d; });
      const r1 = await acc.aiRound(200, { judge: async () => { asked++; return { verdict: 'yes', why: '', model: 'fake' }; } });
      const w1 = acc.aiWork();
      ok(r1.judged > 0 && w1.pool.length === 0 && w1.done === w1.total && asked <= r1.judged, 'one big round answers all; what is left is 0 and «done» = all', JSON.stringify([r1, asked, w1.total, w1.done]));
      store.update('match-checks', {}, (d) => { for (const a of Object.values(d.ai)) { a.verdict = 'no'; a.v = 1; } return d; }); // (stale → asked again)
      asked = 0; const r2 = await acc.aiRound(200, { judge: async () => { asked++; return { verdict: 'yes', why: '', model: 'fake' }; } });
      ok(r2.judged === r1.judged && asked > 0 && asked <= r2.judged && r2.reused === 0, 'an old misread answer is asked again (the question text is the same, but the old answer is not believed); the same question in a batch: once', JSON.stringify([r2, asked]));
      store.update('match-checks', {}, (d) => { d.ai = keep2; return d; }); }
    { const sh = require(APP + '/lib/aishift'); const t = new Date().toISOString();
      const o1 = sh.order({ kinds: { matches: { did: 40, ms: 60000, at: t }, photos: { did: 5, ms: 120000, at: t }, review: { did: 10, ms: 60000, at: t } } }).map((k) => k.id);
      const o2 = sh.order({ kinds: { matches: { did: 40, ms: 60000, at: t }, photos: { did: 5, ms: 120000, at: t }, review: { did: 1, ms: 600000, at: new Date(Date.now() - 8 * 3600e3).toISOString() } } }).map((k) => k.id);
      ok(o1[0] === 'matches' && o1.indexOf('review') > o1.indexOf('photos') && o2[0] === 'review', 'AI shift order: useful × fast first; a kind that waited hours comes first (none waits for ever)', JSON.stringify([o1, o2])); }
    { const A = require(APP + '/lib/aimodels'); const e0 = process.env.SFK_AI_PARALLEL; delete process.env.SFK_AI_PARALLEL;
      ok(A.parallelFor({ vramMB: 24000 }) === 6 && A.parallelFor({ vramMB: 12000 }) === 4 && A.parallelFor({ vramMB: 8000 }) === 3 && A.parallelFor({ vramMB: 4000 }) === 2 && A.parallelFor({ ramMB: 65536 }) === 4 && A.parallelFor({ ramMB: 16000 }) === 2, 'AI questions at once by the card / the memory: 2…6');
      process.env.SFK_AI_PARALLEL = '5'; ok(A.parallelFor({ vramMB: 4000 }) === 5, 'SFK_AI_PARALLEL wins');
      if (e0 == null) delete process.env.SFK_AI_PARALLEL; else process.env.SFK_AI_PARALLEL = e0; }
    // the certainty of proposals corrected by what happened: «sure» photos approved 14 of 20 → 70%, no longer sure
    const dec = {};
    for (let i = 0; i < 20; i++) dec['sf:' + i + ':images'] = { status: i < 14 ? 'approved' : 'rejected', cf: 94, fd: 'images', og: 'sources', at: new Date().toISOString() };
    for (let i = 0; i < 25; i++) dec['sf:' + i + ':brand'] = { status: 'approved', cf: 92, fd: 'brand', og: 'sources', at: new Date().toISOString() };
    store.write('fixes', dec);
    await new Promise((r) => setTimeout(r, 5));
    const ac2 = require(APP + '/lib/accuracy');
    ac2.record({ k: 'sf:111', url: 'https://x.gr/1', verdict: 'unsure' }); // (clears the memo)
    const ci = ac2.calibrationFor('images', 94), cb = ac2.calibrationFor('brand', 92);
    ok(ci && ci.p === 70 && ci.n === 20 && cb && cb.p === 100 && !ac2.calibrationFor('gtin', 95), 'measured: «sure» photos approved 70% (20), brands 100% (25); a kind with too few answers is not touched', JSON.stringify([ci, cb]));
    const fixes = require(APP + '/lib/fixes');
    const c = { site: 'sf', pid: 1, field: 'images', to: ['x'], level: 'high', source: { kind: 'web', label: 'x' }, sources: [{ kind: 'web' }] };
    fixes.finishForTest(c);
    ok(c.confidence === 70 && c.level === 'medium' && c.confidence0 >= 90 && /εγκρίθηκαν 14 από 20/.test(c.why), 'a «sure» photo proposal now says 70% and is «look at it» (not in «approve all sure»), with why', JSON.stringify([c.confidence, c.confidence0, c.level, c.why]));
    const cb2 = { site: 'sf', pid: 1, field: 'brand', to: 'X', level: 'high', source: { kind: 'competitor', label: 'x' }, sources: [{ kind: 'competitor' }] };
    fixes.finishForTest(cb2);
    ok(cb2.level === 'high' && !cb2.calibrated, 'a kind that is approved as often as said stays as it is (only ever more careful)');
    // undo (asked 24/11): an answer taken back no longer counts, and the match is as the program had it
    const before = acc.scoreboard().sample.n;
    const hist = acc.recent(100);
    ok(hist.length >= 9 && hist[0].product && hist.every((x, i) => !i || x.at <= hist[i - 1].at), 'the history: every answer, newest first, with the product', JSON.stringify(hist.slice(0, 2).map((x) => [x.product, x.verdict])));
    const u = acc.undo({ k: 'sf:101', url: 'https://bad.gr/p1' }, 'alex');
    const md2 = store.read('market-decisions');
    const e1 = store.read('market')['sf:101'].competitors.find((c) => c.url === 'https://bad.gr/p1');
    ok(u.was === 'no' && acc.scoreboard().sample.n === before - 1 && !(md2['sf:101'] && md2['sf:101'].no.includes('https://bad.gr/p1')) && e1 && !e1.ignored, 'undo: it no longer counts, «Όχι ίδιο» is taken off in Τιμές too, the page counts again as the program had it', JSON.stringify([u, e1 && e1.ignored]));
    ok(!acc.recent(100).some((x) => x.k === 'sf:101' && x.url === 'https://bad.gr/p1'), 'and it leaves the history (it can be answered again)');
    // another colour of the same model (24/11): not thrown away — evaluated, and a sign when our colour is at too few shops
    {
      const p8 = catalog.byId('sf').get(108);
      const fam = (host, o) => offer(host, 8, Object.assign({ match: 'family', why: 'άλλο χρώμα', name: 'Pentagon Model8 Olive' }, o));
      const e8 = market.compute('sf', p8, { at: new Date().toISOString(), competitors: [offer('good.gr', 8), fam('olive1.gr', { variantOk: true }), fam('olive2.gr', { vSame: true }), fam('olive3.gr'), fam('olive4.gr', { vSame: true, inStock: false })] });
      const f = (h) => e8.competitors.find((c) => c.url.includes(h));
      // (2/12, the owner: «το ίδιο προϊόν σε άλλο χρώμα — δεν μας περιορίζει στην τιμή… μη βασιστείς στο stock») every
      // other colour counts, evaluated or not; only a page that says «εξαντλημένο» stays out
      ok(f('good.gr').flag === 'used' && f('olive1.gr').flag === 'variant' && f('olive2.gr').flag === 'variant' && f('olive3.gr').flag === 'variant' && f('olive4.gr').flag === 'family',
        'άλλο χρώμα του ίδιου μοντέλου: μετράει στην τιμή (με ή χωρίς αξιολόγηση) — όχι αν η σελίδα λέει «εξαντλημένο»', JSON.stringify(e8.competitors.map((c) => [c.shop, c.flag])));
      ok(/άλλο χρώμα/.test(f('olive2.gr').note) && e8.stats.variants === 3 && e8.stats.count === 4, 'φαίνεται χωριστά («άλλο χρώμα») και μετράει στην αγορά', JSON.stringify([f('olive2.gr').note, e8.stats.variants, e8.stats.count]));
      const e9 = market.compute('sf', p8, { at: new Date().toISOString(), competitors: [offer('good.gr', 8), offer('bad2.gr', 8), fam('olive2.gr', { vSame: true })] });
      ok(e9.competitors.find((c) => c.url.includes('olive2')).flag === 'variant', 'και με το δικό μας χρώμα σε 2+ καταστήματα, το άλλο χρώμα μετράει (ίδια τιμή)');
      const ST0 = require(APP + '/lib/settings');
      const keepVP = ST0.all().variantPrices;
      ST0.save({ variantPrices: 'hint' });
      const e10 = market.compute('sf', p8, { at: new Date().toISOString(), competitors: [offer('good.gr', 8), offer('bad2.gr', 8), fam('olive2.gr', { vSame: true })] });
      ok(e10.competitors.find((c) => c.url.includes('olive2')).flag === 'family', 'ο παλιός τρόπος («μόνο ένδειξη») μένει ως επιλογή (variantPrices: hint)');
      ST0.save({ variantPrices: keepVP || 'full' });
      // the answer «Άλλο χρώμα / μέγεθος» → evaluated (★), and an undo gives back what the program had said
      acc.check({ k: 'sf:107', url: 'https://good.gr/p7', verdict: 'no', reason: 'variant' }, 'alex');
      const c7 = store.read('market')['sf:107'].competitors.find((c) => c.url === 'https://good.gr/p7');
      ok(c7.match === 'family' && c7.variantOk && !c7.ignored && store.read('market-decisions')['sf:107'].variant.includes('https://good.gr/p7'), '«Άλλο χρώμα / μέγεθος»: kept as the same model in another colour (its price evaluated), not thrown away', JSON.stringify([c7.match, c7.variantOk, c7.ignored]));
      // an answer «Άλλο χρώμα / μέγεθος» given with the older version (kept as «Όχι ίδιο» by Τιμές) is moved at start
      market.decide('sf', 109, 'https://good.gr/p9', 'no', { noRecord: true });
      acc.record({ k: 'sf:109', url: 'https://good.gr/p9', verdict: 'no', reason: 'variant', by: 'alex' });
      const moved = acc.migrateVariants();
      const c9 = store.read('market')['sf:109'].competitors.find((c) => c.url === 'https://good.gr/p9');
      ok(moved >= 1 && c9.match === 'family' && c9.variantOk && !c9.ignored && acc.migrateVariants() === 0, 'answers «another colour» of the older version are moved once (their price evaluated, no longer thrown away)', JSON.stringify([moved, c9.match, c9.ignored]));
      acc.undo({ k: 'sf:107', url: 'https://good.gr/p7' }, 'alex');
      const c7b = store.read('market')['sf:107'].competitors.find((c) => c.url === 'https://good.gr/p7');
      ok(c7b.match === 'exact' && !c7b.variantOk && !(store.read('market-decisions')['sf:107'] || {}).variant, 'undo: back to what the program had said', JSON.stringify([c7b.match, c7b.variantOk]));
    }
    // accuracy by DOMAIN (25/11 §2): each from its own evidence, never one number for everything
    {
      const dec = {};
      for (let i = 0; i < 12; i++) dec['sf:' + i + ':sku'] = { status: i < 11 ? 'approved' : 'rejected', cf: 96, fd: 'sku', og: 'sources', src: i === 11 ? 'bad.gr' : 'good.gr', cat: 'ΣΑΚΙΔΙΑ', ver: 1, at: new Date().toISOString() };
      dec['sf:50:gtin'] = { status: 'approved', edited: '123', cf: 96, fd: 'gtin', og: 'sources', at: new Date().toISOString() };
      store.write('fixes', dec);
      const ds = acc.domains();
      const D = Object.fromEntries(ds.map((d) => [d.id, d]));
      ok(ds.length === 10 && D.match.main.basis === 'sample' && D.sku.main.basis === 'decisions' && D.sku.main.n === 12 && D.sku.main.yes === 11 && !D.ean.main.yes && D.ean.main.partial === 1,
        'ten domains, each from its own evidence: matching from the random sample, codes from your decisions; an EAN approved WITH your change is not «right as proposed»', JSON.stringify([D.match.main.basis, D.sku.main, D.ean.main]));
      ok(D.sku.problems.some((p) => p.what === 'bad.gr') && !D.sku.enough && D.sku.need === 18 && /18 ακόμη/.test(D.sku.next.text), 'what is needed: the source of the mistakes, and how many more decisions for a sound sample', JSON.stringify([D.sku.problems, D.sku.next]));
      ok(!D.specs.main && D.specs.next.who === 'none' && /Δεν μετριέται/.test(D.specs.next.text), 'a domain the program does not measure says so (never a made-up number)');
      ok(D.match.evidence.some((e) => e.type === 'bench' && e.t.p === 99.1) && D.match.main.p !== 99.1 && !D.sku.evidence.some((e) => e.type === 'bench'), 'the synthetic benchmark is shown apart and is never the number of the domain (nor of another one)');
      const acts = acc.actions(ds);
      ok(acts.length && acts.some((a) => /χρειάζονται \d+ ακόμη/.test(a.text)) && acts.some((a) => /bad\.gr/.test(a.text)) && acts.every((a) => a.why), 'what to do now: with priority and why (more checks where the sample is small, the shop with mistakes)', JSON.stringify(acts.map((a) => a.text)));
      const h = store.read('accuracy-history');
      ok(h && Object.keys(h.days).length === 1 && h.days[Object.keys(h.days)[0]].sku.n === 12, 'one measurement a day is kept (for «how it changed since»)');
      store.write('fixes', {});
    }
    ok(acc.wilson(98, 100).low > 92 && acc.wilson(3, 3).low < 45, 'the margin: 98 of 100 → at least ~93%; 3 of 3 says little (from ~44%)', JSON.stringify([acc.wilson(98, 100), acc.wilson(3, 3)]));
  }

  section('Φωτογραφίες: η ίδια εικόνα με άλλο όνομα / μέγεθος (28/11 «να μην είναι ίδιες»)');
  {
    const PH = require(APP + '/lib/photohash');
    const zlib = require('zlib');
    const FX = path.join(__dirname, 'fixtures', 'photos');
    const [maker, small, side] = ['bag-maker.jpg', 'bag-shop-small.jpg', 'bag-side.jpg'].map((f) => fs.readFileSync(path.join(FX, f)));
    const a = PH.hashBuffer(maker), b = PH.hashBuffer(small), c = PH.hashBuffer(side);
    ok(a.t === 'jpeg' && a.w === 600 && b.w === 320 && b.h === 400 && a.d.length === 16, 'JPEG: size and fingerprint read without any npm package', JSON.stringify([a, b]));
    ok(PH.sameAs(a, b) === 'picture' && PH.bits(a.d, b.d) <= PH.SAME_BITS, 'the maker\'s photo, smaller, re-saved at a lower quality and on another white canvas → the same picture', PH.bits(a.d, b.d));
    ok(PH.sameAs(a, c) === '' && PH.bits(a.d, c.d) > 20, 'the same product from another side → another photo (kept)', PH.bits(a.d, c.d));
    ok(PH.sameAs(a, Object.assign({}, a, { d: '' })) === 'file', 'the very same bytes → the same file, whatever its address');
    // PNG decoded here (colour + filters), transparency on white
    const png = (w, hh, px, ct) => {
      const ch = ct === 6 ? 4 : 3, raw = Buffer.alloc((w * ch + 1) * hh);
      for (let y = 0; y < hh; y++) { raw[y * (w * ch + 1)] = y % 5; for (let x = 0; x < w; x++) { const v = px(x, y); for (let k = 0; k < ch; k++) raw[y * (w * ch + 1) + 1 + x * ch + k] = v[k]; } }
      // (filter bytes 0–4 by row: the decoder un-filters; the encoder here writes the raw values with filter 0 only)
      for (let y = 0; y < hh; y++) raw[y * (w * ch + 1)] = 0;
      const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); return Buffer.concat([l, Buffer.from(t), d, Buffer.alloc(4)]); };
      const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(hh, 4); ih[8] = 8; ih[9] = ct;
      return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    };
    const shape = (cx, cy, r) => (x, y) => (Math.hypot(x - cx, y - cy) < r ? [Math.round(100 + 80 * (x - cx) / r), 60, Math.round(90 + 60 * (y - cy) / r), 255] : Math.abs(y - cy - r * 1.2) < r * 0.15 && Math.abs(x - cx) < r ? [20, 20, 20, 255] : [255, 255, 255, 0]);
    const p1 = PH.hashBuffer(png(200, 200, shape(100, 90, 60), 6)), p2 = PH.hashBuffer(png(500, 400, shape(250, 180, 120), 2));
    ok(p1.t === 'png' && p1.d && PH.sameAs(p1, p2) === 'picture', 'PNG (with transparency) and the same drawing bigger on a white canvas → the same picture', JSON.stringify([p1.d, p2.d, PH.bits(p1.d, p2.d)]));
    ok(PH.dimsOf(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8X'), Buffer.alloc(8), Buffer.from([0x57, 0x02, 0, 0x1f, 0x03, 0])])).w === 600, 'WebP: its size from the header (looked at by its bytes only)');
    ok(PH.dimsOf(Buffer.from('<html>not a picture</html>'.padEnd(40))) === null, 'a page that is not a picture is said so');
    // fetched once, read in a thread of its own, with a size limit
    process.env.SFK_ALLOW_PRIVATE = '1';
    let served = 0;
    const isrv = http.createServer((q, r) => { served++; if (q.url === '/big.jpg') { r.writeHead(200, { 'content-type': 'image/jpeg' }); r.end(Buffer.alloc(9 * 1048576)); return; } r.writeHead(200, { 'content-type': 'image/jpeg' }); r.end(q.url === '/IMG_1234.jpg' ? maker : small); });
    await new Promise((r) => isrv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${isrv.address().port}`;
    const f1 = await PH.fingerprint(base + '/IMG_1234.jpg', { gap: 0 });
    const f2 = await PH.fingerprint(base + '/mil-tec-assault-36l-black.jpg', { gap: 0 });
    const n0 = served;
    await PH.fingerprint(base + '/IMG_1234.jpg', { gap: 0 });
    ok(f1.d === a.d && f2.d === b.d && served === n0, 'fetched once and read in its own thread (the program never waits on a big picture); asked again → from memory', JSON.stringify([f1.d, f2.d, served]));
    ok(PH.sameAsAny(base + '/mil-tec-assault-36l-black.jpg', [base + '/IMG_1234.jpg']).how === 'picture' && PH.duplicatesIn([base + '/IMG_1234.jpg', base + '/mil-tec-assault-36l-black.jpg']).size === 1, 'two addresses with different names → known as one picture');
    const big = await PH.fingerprint(base + '/big.jpg', { gap: 0 });
    ok(big.e && /μεγάλο/.test(big.e), 'a file over 8 MB is not read whole (a note instead of a fingerprint)', JSON.stringify(big));
    PH.flush();
    PH.reset();
    ok(PH.get(base + '/IMG_1234.jpg') && PH.get(base + '/IMG_1234.jpg').d === a.d, 'the fingerprints are kept with the data (not fetched again after a restart)');
    isrv.close(); delete process.env.SFK_ALLOW_PRIVATE;
  }

  section('Ένα αρχείο για να μπαίνεις, που ενημερώνεται μόνο του (28/11)');
  {
    const LA = require(APP + '/lib/localapp');
    const L = fs.readFileSync(path.join(APP, 'launcher', 'SF-Kentro.cmd'), 'utf8');
    const T = fs.readFileSync(path.join(APP, '..', 'SF-Kentro-Topiko.cmd'), 'utf8');
    ok(L.replace(/\r/g, '') === T.replace(/\r/g, ''), 'the older SF-Kentro-Topiko.cmd is the same launcher (whichever file a person has, it becomes the one icon)');
    const first = L.split(/\r?\n/).findIndex((l) => /SF-Kentro\.new\.cmd/.test(l));
    ok(first > 0 && first < 25 && /exit \/b 0\s*\)/.test(L.slice(L.indexOf('SF-Kentro.new.cmd'), L.indexOf('setlocal'))), 'a newer copy of the launcher takes its place at the very top, in one block (a running batch file is never changed under itself)');
    ok(/commits\/' \+ \$env:SFK_BRANCH/.test(L) && /\$sha -eq \$have/.test(L) && L.includes('"%CODE%"=="4" goto update'), 'it downloads only when GitHub has a newer version, and «Ενημέρωση τώρα» (code 4) updates and starts again');
    ok(!/'User-Agent'=/.test(L) && /Invoke-RestMethod -UseBasicParsing -TimeoutSec 20 -UserAgent 'sf-kentro'/.test(L) && /katevainei i trexousa gia sigouria/.test(L), 'the version is asked the way Windows PowerShell 5.1 accepts (-UserAgent, not a «User-Agent» header that it refuses: 28/11 «to GitHub den apantise»); no answer and an unknown version → the current one is downloaded anyway');
    ok(L.indexOf('(?<!\\r)\\n') > 0 && L.indexOf('(?<!\\r)\\n') < L.indexOf(':installed') && /if errorlevel 9 \(/.test(L), 'a copy saved with bare LF (GitHub «raw») is written again with Windows line ends before any label is used');
    ok(L.includes('start "" wscript.exe "%DEST%\\SF-Kentro.vbs"') && /:haveGitHub\r?\nrem \(what only a window can ask/.test(L), 'the local setup checks Supabase and GitHub backup first, then continues without a window');
    ok(/CreateShortcut/.test(L) && /goto installed/.test(L) && !/wp-admin|consumer_secret|password/i.test(L), 'the first time: its permanent place and the desktop icon; never a password of the sites');
    // (6/12 «when I start SF-Kentro many CMD open»: a copy started from the window-less one inherited «hidden», so it
    //  started another copy — a new window each time, without end; a copy that needs something typed must open ONE)
    ok(/^set "HIDDEN="\r?$/m.test(L) && L.indexOf('set "HIDDEN="') < L.indexOf('if /i "%~1"=="kryfa"'), 'the «window-less» flag is never inherited: a copy started by a window-less one is not window-less itself');
    ok(/if defined HIDDEN \(\r?\n  call :handOver\r?\n  exit \/b 0\r?\n\)/.test(L) && /:handOver\r?\nif defined SFK_ONE_WINDOW exit \/b 1\r?\nset "SFK_ONE_WINDOW=1"\r?\nset "HIDDEN="\r?\n(?:rem[^\r\n]*\r?\n)?call :releaseLock\r?\nstart "" "%DEST%\\SF-Kentro\.cmd"/.test(L), 'a window opens only for the database, and only once (never again from the window it opened)');
    ok(/if defined HIDDEN goto haveGitHub/.test(L) && !/:nogithub/.test(L), 'the GitHub backup is optional: a window-less start never opens a window to ask for it and never waits');
    ok(/:startHidden/.test(L) && L.includes('launcher-%SFK_RUN%.log') && L.includes('cmd /c ""%~f0" kryfa2" >> "%LLOG%" 2>&1') && /move \/y "%LLOG%"/.test(L) && !/launcher\.busy\.log/.test(L), 'the log of each start is a file nothing can block: if an old process still holds launcher.log, this start writes its own file (before, the redirect failed in silence and the icon did nothing)');
    const V = fs.readFileSync(path.join(APP, 'launcher', 'SF-Kentro.vbs'), 'utf8');
    ok(V.includes('sh.Run "cmd /c """"" & cmdFile & """ kryfa""", 0, False') && /db\.txt/.test(V) && !/[^\x00-\x7f]/.test(V), 'the icon opens the program with NO window (only the first time, to ask the database, a window); the .vbs is ASCII (read in the code page of Windows)');
    ok(L.includes('call :alreadyOn && exit /b 0') && L.includes('"%SLOG%" 2>&1') && /-Action tunnel-find/.test(L) && /:claimTunnel/.test(L) && L.includes('call :releaseLock') && !/taskkill \/im cloudflared/.test(L) && /:stopTunnel/.test(L) && L.includes('start "" /b cmd /c "%DEST%\\tunnel.cmd"'), 'a second click only opens the browser · the program\'s log in logs\\server.log · the phone link started through its own pid with no second window');
    ok(/:takeLock/.test(L) && /-Action lock/.test(L) && /if errorlevel 3 goto secondStart/.test(L) && /:releaseLock/.test(L), 'B23-2: the lock is taken before the version check/download and a second start only opens the program');
    ok(/:replaceLauncher/.test(L) && /fc \/b "%NEW%" "%TRY%"/.test(L) && /SF-Kentro\.update-failed\.txt/.test(L) && !/copy \/y "%~dp0SF-Kentro\.new\.cmd" "%~f0" >nul/.test(L), 'B23-5: the newer launcher is copied, compared byte for byte and kept when the copy fails (no silent loss)');
    // (B24, 7/12 «η ενημέρωση απέτυχε και η εγκατάσταση είναι ελλιπής»: runtime\node.exe is held by this PC's worker,
    //  the old update DELETED runtime and stopped halfway — new app, old version file, the same failure at every start)
    {
      const U = (L.split(/\r?\n/).find((l) => /katevasma tis neas ekdosis/.test(l)) || '');
      ok(U && !/foreach \(\$d in 'app','runtime'\)/.test(U) && !/Remove-Item -Recurse -Force \$rd/.test(U) && /Get-FileHash \$d\)\.Hash -eq \(Get-FileHash \$f\.FullName\)\.Hash\)\) \{ continue \}/.test(U),
        'B24: runtime is never deleted — copied file by file, and a file that did not change (the node.exe the worker runs) is left alone');
      ok(/Copy-Item -Recurse \(Join-Path \$src 'app'\) \$an/.test(U) && /Rename-Item \$a 'app\.palia'/.test(U) && /Rename-Item \$an 'app'/.test(U) && /Rename-Item \$ao 'app'/.test(U),
        'B24: the new app is built beside (app.nea) and swapped in by a rename, put back when the swap fails');
      ok(U.indexOf('Set-Content -Path $v -Value $sha') > U.indexOf("$step='runtime'") && /Add-Content -Path \$fail/.test(U) && /SF-Kentro\.update-failed\.txt/.test(U) && /exit 2 \}; exit 1 \}/.test(U),
        'B24: the version file is written only after every step; a failure is written in SF-Kentro.update-failed.txt and the installed version goes on');
      ok(U.length < 8000 && !/%/.test(U.replace(/%[A-Z_]+%/g, '')) && !/"[^"]*"[^"]*"/.test(U.slice(U.indexOf('"') + 1, U.lastIndexOf('"'))), 'B24: the update line fits a cmd line (under 8191 characters, no stray % or ")');
      ok(L.includes('if errorlevel 1 if not exist "%DEST%\\app\\server.js" goto nodl'), 'B24: a failed update with the program still in place starts the program that is there');
    }
    {
      // (7/12: the owner typed the program's login name «admin» to an English question and got an error)
      const G = fs.readFileSync(path.join(APP, 'launcher', 'Set-GitHub-Backup.ps1'), 'utf8');
      ok(!/[^\x00-\x7f]/.test(G) && /DEN einai to onoma syndesis/.test(G) && /alexdimaras\/sf-kentro-data/.test(G) && /if \(-not \$repo\) \{[^}]*exit 1 \}/.test(G) && /for \(\$i = 0; \$i -lt 3/.test(G) && !/throw 'Repository must/.test(G) && L.includes('if errorlevel 1 goto haveGitHub'),
        'the optional GitHub backup question says what it is (not the login name), gives an example, Enter skips it, a wrong form is asked again; ASCII only');
    }
    ok(/\[guid\]::NewGuid\(\)/.test(L) && /:probeLog/.test(L) && /:pickServerLog/.test(L) && !/>> "%LOGS%\\server\.log" 2>&1/.test(L), 'B23-4/B23-1: a real run id (GUID) and a checked log per start, never a blind redirect');
    ok(L.includes('CRASHES% LEQ 3') && /MessageBox/.test(L) && L.includes('"%CODE%"=="0" goto stopped'), 'it stopped by itself → started again up to 3 times, then a message (never silently); «Τερματισμός» (0) ends it');
    const home = path.join(tmp, 'topiko'); fs.mkdirSync(path.join(home, 'config'), { recursive: true });
    const r1 = LA.ensureLauncher({ home, shortcut: () => 'made' });
    ok(fs.readFileSync(path.join(home, 'SF-Kentro.vbs'), 'utf8').includes('kryfa') && /\r\n/.test(fs.readFileSync(path.join(home, 'SF-Kentro.vbs'), 'utf8')), 'the window-less start is put beside it (also by the older file)');
    const placed = fs.readFileSync(path.join(home, 'SF-Kentro.cmd'), 'utf8');
    ok(r1.launcher === 'placed' && r1.shortcut === 'made' && /\r\n/.test(placed) && !/[^\r]\n/.test(placed), 'started by the older file: the launcher is put in place (Windows line ends) and the icon made', JSON.stringify(r1));
    ok(LA.ensureLauncher({ home, shortcut: () => 'there' }).launcher === 'same' && !fs.existsSync(path.join(home, 'SF-Kentro.new.cmd')), 'the same launcher: nothing written');
    fs.writeFileSync(path.join(home, 'SF-Kentro.cmd'), '@echo old\r\n');
    ok(LA.ensureLauncher({ home, shortcut: () => 'there' }).launcher === 'newer' && fs.readFileSync(path.join(home, 'SF-Kentro.new.cmd'), 'utf8') === placed && fs.readFileSync(path.join(home, 'SF-Kentro.cmd'), 'utf8') === '@echo old\r\n', 'an older launcher is not touched while it runs: the newer one waits beside it');
    // (the worker at login: a line left by an older copy of the program pointed at the OLD folder — two supervisors,
    //  two pools of runners for the same pairing)
    {
      const wasApp = process.env.APPDATA;
      const fake = path.join(tmp, 'appdata-cfg');
      const startup = path.join(fake, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
      fs.mkdirSync(startup, { recursive: true });
      process.env.APPDATA = fake;
      try {
        const home2 = path.join(tmp, 'topiko2');
        ok(LA.ensureWorkerStartup(home2) === 'none', 'the worker is not paired here: nothing is added at the login (the person\'s choice stays)');
        const f = path.join(startup, 'SF-Kentro-Worker.vbs');
        fs.writeFileSync(f, 'Set sh = CreateObject("WScript.Shell")\r\nDo\r\n  rc = sh.Run("""C:\\Users\\x\\AppData\\Local\\SF-Kentro\\runtime\\node.exe"" ""C:\\Users\\x\\AppData\\Local\\SF-Kentro\\app\\worker.js""", 0, True)\r\nLoop\r\n');
        ok(LA.ensureWorkerStartup(home2) === 'fixed' && fs.readFileSync(f, 'utf8').includes(path.join(home2, 'app', 'worker.js')) && fs.readFileSync(f, 'utf8').includes(path.join(home2, 'runtime', 'node.exe')), 'a login line left by an older copy is pointed at this instal (two supervisors = two pools of runners)');
        ok(LA.ensureWorkerStartup(home2) === 'same', 'already this instal: the login line is left alone');
      } finally { process.env.APPDATA = wasApp; }
    }
    process.env.SFK_ALLOW_PRIVATE = '1';
    let asked = '';
    const gh = http.createServer((q, r) => { asked = q.url + ' ' + q.headers.accept; r.end('b'.repeat(40)); });
    await new Promise((x) => gh.listen(0, '127.0.0.1', x));
    process.env.SFK_LOCAL = '1'; process.env.SFK_LOCAL_SHA = 'a'.repeat(40);
    const v1 = await LA.checkUpdate({ api: 'http://127.0.0.1:' + gh.address().port });
    ok(v1.newer && v1.current === 'aaaaaaa' && v1.latest === 'bbbbbbb' && v1.canRestart && /\/repos\/alexdimaras\/Sf-Kentriko\/commits\/local-first-no-render application\/vnd\.github\.sha/.test(asked), 'one small question to GitHub (the newest commit id): a newer version is said', JSON.stringify([v1, asked]));
    process.env.SFK_LOCAL_SHA = 'b'.repeat(40);
    ok(!LA.view().newer, 'the same version: nothing to do');
    gh.close(); delete process.env.SFK_LOCAL; delete process.env.SFK_LOCAL_SHA; delete process.env.SFK_ALLOW_PRIVATE;
    ok(!LA.canRestart(), 'not started by the launcher: «Ενημέρωση τώρα» is not offered (the program would only stop)');
    const SV = fs.readFileSync(path.join(APP, 'server.js'), 'utf8'), VS = fs.readFileSync(path.join(APP, 'public', 'js', 'v-settings.js'), 'utf8');
    ok(SV.includes("'POST /api/system/check-update'") && SV.includes("label: 'Έλεγχος για ενημέρωση'") && /PIN = \['program', 'searxng', 'phone'\]/.test(VS) && /const waitRestart/.test(VS) && /setTimeout\(tick, 5000\)/.test(fs.readFileSync(path.join(APP, 'lib', 'localapp.js'), 'utf8')),
      'the version line is always in sight with «Έλεγχος για ενημέρωση» (a plain answer now), the check runs 5″ after the start and every 10′, and after an update / restart the page waits and opens again by itself (28/11 «δεν βγάζει ποτέ το ενημέρωση»)');
  }

  section('SearXNG στον υπολογιστή, μόνο του, χωρίς Linux / WSL / Docker (28/11)');
  {
    const SX = require(APP + '/lib/searxng');
    const zlib = require('zlib');
    // a small zip, made here (stored + deflate), with a top folder like GitHub's
    const mkzip = (entries) => {
      const locals = [], centrals = []; let off = 0;
      for (const [name, text, deflate] of entries) {
        const raw = Buffer.from(text || ''), data = deflate ? zlib.deflateRawSync(raw) : raw, nb = Buffer.from(name);
        const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
        const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
        locals.push(lh, nb, data); centrals.push(ch, nb); off += 30 + nb.length + data.length;
      }
      const cd = Buffer.concat(centrals), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
      return Buffer.concat([...locals, cd, end]);
    };
    const zdir = path.join(tmp, 'sxzip');
    const n = SX.unzip(mkzip([['searxng-abc/', ''], ['searxng-abc/searx/webapp.py', 'print(1)\n'.repeat(50), true], ['searxng-abc/requirements.txt', 'flask==3.1.3\n']]), zdir, { strip: 1 });
    ok(n === 2 && fs.readFileSync(path.join(zdir, 'searx', 'webapp.py'), 'utf8') === 'print(1)\n'.repeat(50) && fs.existsSync(path.join(zdir, 'requirements.txt')), 'its own unzip (no PowerShell, no npm): GitHub\'s top folder taken off');
    let slip = '';
    try { SX.unzip(mkzip([['../../evil.cmd', 'x']]), zdir); } catch (e) { slip = e.message; }
    ok(/Ύποπτη/.test(slip) && !fs.existsSync(path.join(tmp, '..', 'evil.cmd')), 'a zip that tries to write outside its folder is refused');
    const st = SX.settingsText('ab'.repeat(16));
    ok(/bind_address: "127\.0\.0\.1"/.test(st) && /formats: \[html, json\]/.test(st) && /limiter: false/.test(st) && /- name: brave\n    disabled: false/.test(st) && /- name: wikipedia\n    disabled: true/.test(st) && !/startpage|mojeek/.test(st), 'only on this computer (127.0.0.1), JSON for the program, the engines of shops (no engines that need a CAPTCHA solved)');
    ok(/import site/.test(SX.pthText()) && /\.\.\\src/.test(SX.pthText()) && /def getpwuid/.test(SX.pwdStub()), 'the embeddable Python with its packages and SearXNG\'s source; the one stand-in Windows needs (pwd)');
    // the whole setup with the downloads and the commands only recorded (the real ones run on the shop's Windows PC)
    const H = path.join(tmp, 'sxhome'); const calls = [];
    const pyExe = path.join(H, 'python', 'python.exe');
    const fake = { download: async (url, dest) => { calls.push('dl ' + url.replace(/^https:\/\/([^/]+).*$/, '$1')); const b = /searxng\/archive/.test(url) ? mkzip([['searxng-x/searx/webapp.py', 'x'], ['searxng-x/requirements.txt', 'flask\n']]) : /python-.*embed/.test(url) ? mkzip([['python.exe', 'MZ']]) : Buffer.from('# get-pip'); if (dest) fs.writeFileSync(dest, b); return b; },
      run: async (file, args) => { calls.push('run ' + args.slice(0, 3).join(' ').replace(/.*get-pip\.py/, 'get-pip.py')); if (/get-pip/.test(args[0])) fs.mkdirSync(path.join(H, 'python', 'Lib', 'site-packages', 'pip'), { recursive: true }); return ''; } };
    await SX.install(Object.assign({ home: H }, fake));
    ok(calls.join(' | ') === 'dl www.python.org | dl bootstrap.pypa.io | run get-pip.py --no-warn-script-location --disable-pip-version-check | dl github.com | run -m pip install' && fs.existsSync(pyExe) && /secret_key: "[0-9a-f]{48}"/.test(fs.readFileSync(path.join(H, 'settings.yml'), 'utf8')), 'the first time: Python, pip, SearXNG at its tested version, its packages (Windows wheels only), the settings with a secret of this computer', calls.join(' | '));
    const vfz = fs.readFileSync(path.join(H, 'src', 'searx', 'version_frozen.py'), 'utf8');
    ok(['VERSION_STRING', 'VERSION_TAG', 'DOCKER_TAG', 'GIT_URL', 'GIT_BRANCH'].every((k) => new RegExp('^' + k + ' = "', 'm').test(vfz)), 'SearXNG gets its version from a file, not from git (no git on the shop\'s PC — 28/11: «No module named searx.version_frozen» → «git … WinError 2» at every start)');
    const secret = fs.readFileSync(path.join(H, 'settings.yml'), 'utf8').match(/secret_key: "(\w+)"/)[1];
    calls.length = 0;
    await SX.install(Object.assign({ home: H }, fake));
    ok(calls.length === 0 && fs.readFileSync(path.join(H, 'settings.yml'), 'utf8').includes(secret), 'the next starts: nothing downloaded again, the same secret');
    // it answers → the research uses it (the address and the switch), never over a person's own instance
    const sxs = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ results: [{ url: 'https://shop.gr/p', title: 'x' }] })); });
    await new Promise((x) => sxs.listen(0, '127.0.0.1', x));
    const u = 'http://127.0.0.1:' + sxs.address().port;
    ok(await SX.probe(u) && !(await SX.probe('http://127.0.0.1:9')), 'it is «running» only when it answers a search with JSON');
    const keys = require(APP + '/lib/searchkeys');
    keys.save({ searxng: { url: '' } });
    ok(SX.useIt(u) && keys.view().searxng.url === u && keys.config().searxng && keys.config().searxng.url === u, 'the research uses it at once (Ρυθμίσεις → Τιμές → SearXNG filled in and on)');
    keys.save({ searxng: { url: 'https://my.searx.example' } });
    ok(SX.useIt(u) === false && keys.view().searxng.url === 'https://my.searx.example', 'a SearXNG the person set up themselves stays theirs');
    keys.save({ searxng: { url: u } });
    const apis = require(APP + '/lib/supplierfind').apiEngines({ searxng: { url: u } });
    ok(apis.some((e) => e.id === 'searxng'), 'the PC-first program can use SearXNG running locally on the same PC');
    ok(!SX.view().on, 'not on Windows / not the program on the PC: never set up');
    {
      // which engine inside SearXNG brought the results, which did not answer — kept and shown (28/11)
      const sf = require(APP + '/lib/supplierfind');
      const eng = sf.apiEngines({ searxng: { url: 'http://127.0.0.1:8888' } }).find((e) => e.id === 'searxng');
      const lst = eng.parse({ results: [{ url: 'https://a.gr/1', title: 'a', engines: ['google cse', 'brave'] }, { url: 'https://b.gr/2', title: 'b', engine: 'qwant' }], unresponsive_engines: [['duckduckgo', 'CAPTCHA']] });
      ok(lst.length === 2 && lst.inner['google cse'] === 1 && lst.inner.brave === 1 && lst.inner.qwant === 1 && lst.down[0] === 'duckduckgo', 'SearXNG: what each engine inside it brought, and which did not answer', JSON.stringify([lst.inner, lst.down]));
      const cfy = require(APP + '/lib/codefind');
      cfy.save({ 'sf:9': { hits: [], read: 0, status: 'coverage_limited', queries: 1, sum: { engines: { searxng: { ok: 2, results: 6, failed: 0, blocked: 0, inner: { 'google cse': 4, brave: 2 }, innerDown: { duckduckgo: 1 } } } }, trace: { at: new Date().toISOString(), queries: [], pages: [] } } });
      const evs = cfy.engineView().searxng;
      ok(evs && evs.inner['google cse'] >= 4 && evs.inner.brave >= 2 && evs.innerDown.duckduckgo >= 1, 'kept per day with the engine (Σύστημα: «SearXNG … μέσα του: Google 4 · Brave 2 · δεν απάντησαν: DuckDuckGo ×1»)', JSON.stringify(evs));
    }
    fs.writeFileSync(path.join(H, 'searxng.log'), ['2026-11-28 ERROR:searx.botdetection: X-Forwarded-For nor X-Real-IP header is set!', 'Traceback (most recent call last):', '  File "searx/webapp.py", line 5', 'OSError: [WinError 10048] Only one usage of each socket address is normally permitted'].join('\r\n'));
    const why = SX.logReason(H);
    ok(/WinError 10048/.test(why) && !/X-Forwarded-For/.test(why) && SX.logTail(H, 2).split('\n').length === 2, 'it does not answer: the reason is taken from searxng.log (a Python error, a port in use) — not its harmless warnings', why);
    sxs.close(); keys.save({ searxng: { url: '' } });
  }

  {
    const W = fs.readFileSync(path.join(APP, 'worker.js'), 'utf8');
    ok(/FLOOR = \{ ddg: Math\.max\(MIN_GAP, Number\(process\.env\.SFK_DDG_GAP_MS\) \|\| \(process\.env\.SFK_SEARCH_GAP_MS \? 0 : 8000\)\), skroutz: [^}]*3000[^}]*\}, CEIL = \{ searxng: 20000, ddg: 30000, skroutz: 30000, bestprice: 30000 \}/.test(W) && /Math\.max\(floorOf\(e\)/.test(W), 'DuckDuckGo is asked at most every 8″ (30″ after a refusal), Skroutz / BestPrice every 3″ — never sped up below that (28/11: 47 answers and 5.618 pauses a day at the common pace)');
  }
  section('Αξιοπιστία πηγών ανά πεδίο (Ε1, 28/11)');
  {
    const SRC = require(APP + '/lib/sources');
    const keepF = store.read('fixes', null), keepP = store.read('photo-checks', null);
    const dec = {};
    for (let i = 0; i < 40; i++) dec['sf:' + i + ':gtin'] = { status: 'approved', src: 'good-ean.gr', fd: 'gtin' };
    for (let i = 0; i < 20; i++) dec['sf:' + i + ':sku'] = { status: i < 8 ? 'approved' : 'rejected', src: 'good-ean.gr', fd: 'sku' };
    for (let i = 0; i < 4; i++) dec['st:' + i + ':brand'] = { status: 'approved', src: 'new.gr', fd: 'brand' };
    store.write('fixes', dec);
    const ph = { items: {} };
    for (let i = 0; i < 12; i++) ph.items['sf:' + i + '|u' + i] = { host: 'www.good-ean.gr', verdict: 'yes' };
    store.write('photo-checks', ph);
    const v = SRC.view();
    const g = v.sources.find((x) => x.host === 'good-ean.gr'), n = v.sources.find((x) => x.host === 'new.gr');
    ok(g && g.fields.gtin.level === 'reliable' && g.fields.sku.level === 'unreliable' && g.fields.photo.level === 'limited' && g.level === 'partial' && g.good.includes('EAN') && g.bad.includes('Κωδικός'),
      'one shop: reliable for EAN, unreliable for codes, photos apart (12/12 = 76% lower bound: «limited», never «100%»)', JSON.stringify(g && [g.level, g.fields.gtin.low, g.fields.sku.low, g.fields.photo.low]));
    ok(n && n.level === 'unconfirmed', 'fewer than 10 checked → «Ανεπιβεβαίωτη» (never a 100% from 4)');
    store.write('fixes', keepF || {}); store.write('photo-checks', keepP || { items: {} });
  }

  section('AI μόνο όταν το PC είναι ελεύθερο ή τη νύχτα · ενίσχυση όταν δεν δουλεύεις (29/11)');
  {
    const P = require(APP + '/lib/userpresence');
    const day = new Date(2026, 10, 29, 14, 0), night = new Date(2026, 10, 29, 3, 0);
    P.setIdleForTest(null);
    ok(P.aiAllowed(day) && !P.active(day) && P.view(day).known === false, 'not known (not Windows / no answer): nothing changes — the AI works as before');
    P.setIdleForTest(30);
    ok(P.active(day) && !P.aiAllowed(day), 'someone used the keyboard / mouse 30″ ago at 14:00: active — the AI of the research waits');
    ok(!P.active(night) && P.aiAllowed(night), '…at 03:00 (night 01–08): not «active», the AI works');
    P.setIdleForTest(400);
    ok(!P.active(day) && P.aiAllowed(day), 'nobody for ≥5′: the AI works also by day');
    P.setIdleForTest(null);
    const perf = require(APP + '/lib/perf');
    const busy = perf.policy({ profile: 'boost', cpus: 12, ramTotalMB: 16000, ramUsedPct: 50, cpuPct: 40, active: true });
    const free = perf.policy({ profile: 'boost', cpus: 12, ramTotalMB: 16000, ramUsedPct: 50, cpuPct: 40, active: false });
    ok(busy.used === 'normal' && /δουλεύεις στο PC/.test(busy.reason) && free.used === 'boost' && free.slots > busy.slots, '«Ενίσχυση» while someone works on the PC → «Κανονική»; free again (or night) → «Ενίσχυση»', JSON.stringify([busy.slots, free.slots]));
  }

  section('Οικογένειες που είναι ήδη μεταβλητές · διπλότυπα (29/11 master §4)');
  {
    const VA = require(APP + '/lib/variantaudit');
    const P = [
      { id: 1, type: 'variable', name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L', sku: 'K16110' },
      { id: 11, type: 'variation', parent: 1, varLabel: 'Χρώμα: Μαύρο', sku: 'K16110-01', ean: '5205550001117', price: 80, inStock: true, image: 'https://s.gr/k-black.jpg' },
      { id: 12, type: 'variation', parent: 1, varLabel: 'Χρώμα: Λαδί', sku: 'K16110-06', ean: '5205550001118', price: 80, inStock: true, image: 'https://s.gr/k-black-300x300.jpg' },
      { id: 13, type: 'variation', parent: 1, varLabel: 'Χρώμα: Λαδί', sku: 'K16110-01', price: 0, inStock: true, image: '' },
      { id: 2, type: 'variable', name: 'ΜΠΛΟΥΖΑ X', sku: '' },
      { id: 3, type: 'simple', name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L', sku: 'K16110-06' },
      { id: 4, type: 'simple', name: 'ΦΑΚΟΣ NITECORE MH40', sku: 'MH40', ean: '6952506400000' },
    ];
    const a = VA.audit('sf', P);
    const k = (id, kind) => (a.products.get(id) || []).some((x) => x.kind === kind);
    ok(k(1, 'dup-variation') && k(1, 'no-price') && k(1, 'colour-same-photo') && k(1, 'bad-ean') && k(2, 'no-variations'),
      'a variable product: the same colour twice, a variation in stock without price, two colours with the same photo (another size of it), a wrong EAN check digit; one without variations', JSON.stringify(a.counts));
    ok(a.issues.some((x) => x.kind === 'dup-sku' && x.code === 'K1611001') && a.issues.some((x) => x.kind === 'dup-sku' && x.code === 'K1611006') && k(4, 'bad-ean'),
      'one code on two variations · a variation\'s code that is another product\'s · a wrong EAN of a simple product');
    ok(a.issues.some((x) => x.kind === 'dup-title' && x.ids.join() === '1,3') && a.checked === 4 && a.variable === 2, 'the same title twice → a probable duplicate (said, never merged by itself)');
    ok(VA.labelOf({ varLabel: 'Χρώμα: Coyote Brown, Μέγεθος: XL' }).colour === 'COYOTE BROWN' && VA.labelOf({ varLabel: 'Μέγεθος: 42' }).size === '42' && VA.gtinOk('4006381333931') && !VA.gtinOk('4006381333932'), 'the colour and size of a variation; the EAN check digit');
  }

  section('Κατηγορίες: η δομή του καταστήματος (CZ, BREDA, νέα υποκατηγορία, ασυνέπειες) — 29/11 master §6');
  {
    const CS = require(APP + '/lib/catstructure');
    const cats = [
      { id: 1, name: 'ΟΠΛΑ', slug: 'opla', parent: 0 }, { id: 2, name: 'ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ', slug: 'pistolia', parent: 1 },
      { id: 3, name: 'CZ', slug: 'cz', parent: 2 }, { id: 4, name: 'GLOCK', slug: 'glock', parent: 2 }, { id: 5, name: 'BERETTA', slug: 'beretta', parent: 2 },
      { id: 6, name: 'ΚΑΡΑΜΠΙΝΕΣ', slug: 'karabines', parent: 1 }, { id: 7, name: 'ΗΜΙΑΥΤΟΜΑΤΕΣ ΚΑΡΑΜΠΙΝΕΣ BREDA', slug: 'breda', parent: 6 }, { id: 8, name: 'ΗΜΙΑΥΤΟΜΑΤΕΣ ΚΑΡΑΜΠΙΝΕΣ BENELLI', slug: 'benelli', parent: 6 },
      { id: 9, name: 'Uncategorized', slug: 'uncategorized', parent: 0 }, { id: 10, name: 'CZ', slug: 'cz-2', parent: 2 },
    ];
    const byId = new Map(cats.map((c) => [c.id, c]));
    const pathOf = (id) => { const a = []; let c = byId.get(id); while (c) { a.unshift(c.name); c = byId.get(c.parent); } return a; };
    const ancestors = (id) => { const a = []; let c = byId.get(id); while (c) { a.push(c); c = byId.get(c.parent); } return a; };
    const idx = { cats, byId, pathOf, ancestors };
    const P = [
      { id: 1, name: 'ΠΙΣΤΟΛΙ CZ P-10 SC (OR/SR) 9x19 mm', brand: 'CZ', cats: [2] },
      { id: 2, name: 'ΠΙΣΤΟΛΙ GLOCK 17', brand: 'GLOCK', cats: [4] }, { id: 3, name: 'ΠΙΣΤΟΛΙ GLOCK 19', brand: 'GLOCK', cats: [4] },
      { id: 4, name: 'ΠΙΣΤΟΛΙ BERETTA 92', brand: 'BERETTA', cats: [5] },
      { id: 5, name: 'ΠΙΣΤΟΛΙ WALTHER PDP', brand: 'WALTHER', cats: [2] }, { id: 6, name: 'ΠΙΣΤΟΛΙ WALTHER PPQ', brand: 'WALTHER', cats: [2] },
      { id: 7, name: 'ΠΙΣΤΟΛΙ SIG P320', brand: 'SIG SAUER', cats: [2] },
      { id: 8, name: 'ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ BREDA ECHO', brand: 'BREDA', cats: [6] },
      { id: 9, name: 'ΠΙΣΤΟΛΙ GLOCK 26', brand: 'GLOCK', cats: [3] },
      { id: 10, name: 'ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ', brand: '', cats: [9] }, { id: 11, name: 'ΚΑΤΙ', brand: '', cats: [] },
    ];
    const brands = new Map([['CZ', 'CZ'], ['GLOCK', 'GLOCK'], ['BERETTA', 'BERETTA'], ['WALTHER', 'WALTHER'], ['SIG SAUER', 'SIG SAUER'], ['BREDA', 'BREDA'], ['BENELLI', 'BENELLI']]);
    const S = CS.structure('sf', { idx, products: P, brands });
    const cz = CS.brandPlace(S, P[0]), walther = CS.brandPlace(S, P[4]), sig = CS.brandPlace(S, P[6]), breda = CS.brandPlace(S, P[7]);
    ok(cz && cz.kind === 'existing' && cz.path === 'ΟΠΛΑ › ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ › CZ', 'CZ P-10 SC in «ΟΠΛΑ › ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ» → its brand\'s subcategory «… › CZ», not the general one', JSON.stringify(cz));
    ok(breda && breda.kind === 'existing' && /ΗΜΙΑΥΤΟΜΑΤΕΣ ΚΑΡΑΜΠΙΝΕΣ BREDA$/.test(breda.path), 'BREDA in ΚΑΡΑΜΠΙΝΕΣ → «ΗΜΙΑΥΤΟΜΑΤΕΣ ΚΑΡΑΜΠΙΝΕΣ BREDA» (a category that carries the brand in its name)', JSON.stringify(breda));
    ok(walther && walther.kind === 'new' && walther.path === 'ΟΠΛΑ › ΠΙΣΤΟΛΙΑ - ΠΕΡΙΣΤΡΟΦΑ › WALTHER' && walther.others === 2, 'two WALTHER in a parent organised by brand → a NEW subcategory «… › WALTHER» (proposed, never made by itself)', JSON.stringify(walther));
    ok(!sig, 'one SIG SAUER alone → no new category made up for one product');
    const A = CS.audit('sf', { idx, products: P, brands });
    ok(A.counts.general === 1 && A.counts.none === 1 && A.items['wrong-brand'].some((x) => x.id === 9) && A.counts['parent-only'] >= 3 && A.items['dup-cat'].some((x) => x.ids.join() === '3,10') && A.brandOrganised.some((x) => /ΠΙΣΤΟΛΙΑ/.test(x.path)),
      'the whole catalog: no category · only the general one · only a parent with subcategories · a GLOCK in the CZ category · the same category twice', JSON.stringify(A.counts));
  }

  section('Τίτλοι: η μάρκα στον τίτλο · η επικεφαλίδα της περιγραφής (29/11 master §7)');
  {
    const ch = require(APP + '/lib/checks'), fx = require(APP + '/lib/fixes');
    const B = (t, brand, src) => ch.brandToAdd(t, { brand, brandSource: src });
    ok(B('ΠΑΝΤΕΛΟΝΙ RANGER 2.0', 'Pentagon', 'brands').title === 'ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0' && !B('ΠΑΝΤΕΛΟΝΙ RANGER 2.0', 'Pentagon', 'brands').sure && B('ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ M4 S90', 'BENELLI', 'attr:Μάρκα').title === 'ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ BENELLI M4 S90',
      'the filed brand goes after the kind (ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER 2.0 · ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ BENELLI M4 S90) — never «sure» (30/11: the site\'s brand field is often wrong)');
    // (30/11, the owner: «ΚΙΑΛΙΑ FALX OPTICS → ΚΙΑΛΙΑ FALCON FALX OPTICS») — real titles of the sf catalog
    {
      const P = [];
      const add = (name, brand) => P.push({ id: P.length + 1, name, brand, brandSource: 'brands' });
      for (let i = 0; i < 4; i++) add('ΚΙΑΛΙΑ FALX OPTICS VIPER ' + (8 + i) + 'X42', 'FALX');
      for (let i = 0; i < 4; i++) add('ΠΙΣΤΟΛΙ CZ P-' + (7 + i), 'CZ');
      for (let i = 0; i < 3; i++) add('ΠΙΣΤΟΛΙ GLOCK ' + (17 + i), 'GLOCK');
      for (let i = 0; i < 3; i++) add('ΣΚΟΠΕΥΤΙΚΟ AIMPOINT ACRO P-' + i, 'AIMPOINT');
      add('ΓΕΜΙΣΤΗΡΑ MEG-GAR ΓΙΑ GLOCK 17', 'MEG-GAR'); add('ΣΑΚΙΔΙΟ TAC MAVEN PLUTO', 'PENTAGON'); add('ΣΟΥΓΙΑΣ CRKT M16', 'CRKT'); add('ΒΛΗΜΑΤΑ H&N SPORT BARACUDA', 'H&N SPORT');
      const known = new Map(P.map((p) => [p.brand, p.brand]));
      const ix = ch.brandIndex(P, known);
      const T = (t, brand) => ch.brandToAdd(t, { brand, brandSource: 'brands' }, ix);
      const falx = T('ΚΙΑΛΙΑ FALX OPTICS STABILIZER 15X42 IP67', 'FALCON');
      ok(falx && !falx.title && falx.conflict === 'FALX', 'the title says FALX, the brand field FALCON → nothing added, said as a disagreement (the field is the suspect)', JSON.stringify(falx));
      const cz = T('ΜΕΤΑΧΕΙΡΙΣΜΕΝΟ ΠΙΣΤΟΛΙ CZ 75D ΣΕ ΑΡΙΣΤΗ ΚΑΤΑΣΤΑΣΗ', 'GLOCK');
      ok(cz && !cz.title && cz.conflict === 'CZ', 'a CZ pistol with the field GLOCK → no GLOCK in its title', JSON.stringify(cz));
      ok(!(T('ΣΚΟΠΕΥΤΙΚΟ RED DOT AIMPOINT ACRO C-2', 'HOLOSUN') || {}).title, 'AIMPOINT in the title, HOLOSUN in the field → nothing added');
      const mag = T('ΓΕΜΙΣΤΗΡΑ ΓΙΑ CZ 75 B 9MM ANTI-FRICTION', 'MEG-GAR');
      ok(mag && mag.title === 'ΓΕΜΙΣΤΗΡΑ MEG-GAR ΓΙΑ CZ 75 B 9MM ANTI-FRICTION', 'a magazine «ΓΙΑ CZ 75»: CZ is the gun it fits, not a disagreement — the maker goes before «ΓΙΑ»', JSON.stringify(mag));
      ok(!T('ΣΟΥΓΙΑΣ COLUMBIA RIVER KNIFE DRIFTER', 'CRKT') && !T('ΘΗΚΗ TT TACTICAL PHONE COVER', 'TASMANIAN TIGER') && !T('ΦΥΣΙΓΓΙΑ B&P F2 CLASSIC', 'BASCHIERI & PELLAGRI') && !T('ΒΛΗΜΑΤΑ H&N FIELD TARGET', 'H&N SPORT') && !T('ΙΣΟΘΕΡΜΙΚΕΣ ΚΑΛΤΣΕΣ LASTING MERINO 85', 'LASTINGS'), 'the brand already there in another spelling: CRKT = COLUMBIA RIVER KNIFE, TT = TASMANIAN TIGER, B&P, H&N = H&N SPORT, LASTING = LASTINGS → nothing added');
      ok(!T('ΦΟΥΤΕΡ ΕΛΛΗΝΙΚΗ ΑΣΤΥΝΟΜΙΑ ΚΕΝΤΗΜΕΝΟ', 'SPECIALFORCES') && !T('ΒΑΛΙΤΣΑΚΙ ΑΠΟΘΗΚΕΥΣΗΣ ΜΙΚΡΟΑΝΤΙΚΕΙΜΕΝΩΝ', 'NEGRINI'), 'the shop\'s own name is never written in; a title without a model in Latin letters is left as it is');
      const th = T('ΘΗΚΗ ΓΙΑ ΟΠΛΟ ΜΕ RED-DOT LEVEL III 6365RDS', 'SAFARILAND');
      ok(th && th.title === 'ΘΗΚΗ SAFARILAND ΓΙΑ ΟΠΛΟ ΜΕ RED-DOT LEVEL III 6365RDS', '«ΜΕ» is a Greek word (not «ME»): the brand right after the kind', JSON.stringify(th));
      ok(T('ΣΑΚΙΔΙΟ PLUTO 9LT', 'PENTAGON').title === 'ΣΑΚΙΔΙΟ PENTAGON PLUTO 9LT', 'a plain case still works');
    }
    ok(!B('ΠΑΝΤΕΛΟΝΙ PENTAGON RANGER', 'PENTAGON', 'brands') && !B('ΣΑΚΙΔΙΟ MILTEC ASSAULT', 'MIL-TEC', 'brands') && !B('ΜΠΟΥΦΑΝ 5.11 SABRE', '5.11 TACTICAL', 'brands') && !B('ΦΑΚΟΣ MH40', 'NITECORE', '') && !B('ΣΑΚΙΔΙΟ ΣΤΡΑΤΟΥ', 'ΕΛΛΗΝΙΚΟΣ', 'brands') && !B('NITECORE MH40', 'NITECORE', 'brands'),
      'never twice (MIL-TEC = MILTEC, 5.11), never a brand not filed on the site, never a Greek «brand», never without a kind first');
    ok(!B('ΣΑΚΙΔΙΟ ΜΑΥΡΟ', 'ACME', 'brands'), 'only Greek words (no model in Latin letters): left as it is — where the brand would go is a guess (30/11: «ΒΑΛΙΤΣΑΚΙ NEGRINI ΑΠΟΘΗΚΕΥΣΗΣ»)');
    const hd = fx.descHeading('<h2>Φακός Nitecore Mh40</h2><p>Κείμενο που μένει.</p>');
    ok(hd && hd.text === 'Φακός Nitecore Mh40' && hd.before + 'X' + hd.after === '<h2>X</h2><p>Κείμενο που μένει.</p>' && fx.descHeading('<p><strong>Παντελόνι Ranger</strong></p><ul><li>a</li></ul>').text === 'Παντελόνι Ranger' && !fx.descHeading('<p>Κείμενο</p>'),
      'the heading of a description (<h2> or <p><strong>) is found and replaced alone — the rest stays as it is');
  }

  section('Τιμοκατάλογοι: ίδιος κωδικός σε πολλές γραμμές, χρώματα, μεγέθη, ΦΠΑ, ό,τι λείπει από νέο αρχείο (29/11 master §9)');
  {
    const PL = require(APP + '/lib/pricelist');
    const SUP = require(APP + '/lib/suppliers');
    const sv = SUP.save({ name: 'Δοκιμαστικός αντιπρόσωπος', brands: ['PENTAGON'] });
    const sid = sv.id || (SUP.list ? SUP.list().find((x) => x.name === 'Δοκιμαστικός αντιπρόσωπος').id : '');
    const csv = (rows) => ({ base64: Buffer.from(['Κωδικός;Περιγραφή;Χρώμα;Μέγεθος;Τιμή'].concat(rows).join('\n'), 'utf8').toString('base64'), fileName: 'list.csv' });
    await PL.preview(sid, csv(['K16110;ΣΑΚΙΔΙΟ KYLER;Μαύρο;;80', 'K16110;ΣΑΚΙΔΙΟ KYLER;Λαδί;;82', 'K16110;ΣΑΚΙΔΙΟ KYLER;Coyote;;82', 'K05007;ΠΑΝΤΕΛΟΝΙ RANGER;Μαύρο;M;45', 'K05007;ΠΑΝΤΕΛΟΝΙ RANGER;Μαύρο;L;47', 'K05007;ΠΑΝΤΕΛΟΝΙ RANGER;Μαύρο;L;47', 'H100;ΚΑΠΕΛΟ;;;12']));
    const map = { code: 'Κωδικός', name: 'Περιγραφή', color: 'Χρώμα', size: 'Μέγεθος', price: 'Τιμή' };
    const r1 = PL.importList(sid, { mapping: map, priceKind: 'retail', vatIncluded: true });
    const items = PL.rawItems(sid);
    ok(r1.items === 6 && r1.dupRows === 1 && items.filter((x) => x.code === 'K16110').length === 3 && items.filter((x) => x.code === 'K05007').map((x) => x.size + ':' + x.price).sort().join() === 'L:47,M:45' && items.find((x) => x.code === 'H100').key === 'c:H100',
      'the same code on 3 lines (3 colours) and on 2 sizes: every line kept with its colour / size / price (they used to be one); the exact same line twice counted once; a code on one line keeps its old key', JSON.stringify(r1));
    await PL.preview(sid, csv(['K16110;ΣΑΚΙΔΙΟ KYLER;Μαύρο;;81', 'K16110;ΣΑΚΙΔΙΟ KYLER;Λαδί;;82', 'H100;ΚΑΠΕΛΟ;;;12']));
    const r2 = PL.importList(sid, { mapping: map, priceKind: 'retail', vatIncluded: true });
    const saved = require(APP + '/lib/store').read('pricelist-' + sid, {});
    ok(r2.diff.price === 1 && r2.diff.gone === 3 && saved.gone.some((x) => x.code === 'K05007') && PL.rawItems(sid).length === 3, 'a new file: the black one\'s price changed (80 → 81) · what is not in it is kept apart as «gone», never deleted', JSON.stringify(r2.diff));
    ok(PL.splitOption('Χρώμα: Μαύρο, Μέγεθος: XL').color === 'Μαύρο' && PL.splitOption('Coyote / 42').size === '42', 'a variation of a supplier\'s catalog: its colour and size');
    ok(PL.vatCheck([], { priceKind: 'retail', vatIncluded: true }).warn === '', 'the VAT setting is checked only with enough products to compare (never a guess)');
  }

  section('Αντίγραφα: η ένδειξη OK μόνο με αντίγραφο που ανοίγει πραγματικά (29/11 master §15)');
  {
    const store = require(APP + '/lib/store');
    const H = require(APP + '/lib/health');
    const keepLocal = process.env.SFK_LOCAL; process.env.SFK_LOCAL = '1';
    store.write('backup-verify', null);
    store.write('backup-meta', null);
    // none at all → «κρίσιμο»
    const root = require('path').join(store.dir(), 'backups');
    require('fs').rmSync(root, { recursive: true, force: true });
    H.probeBackup(false);
    ok(H.view().backup.level === 'crit', 'no daily copy on the PC → ΚΡΙΣΙΜΟ (not «δεν χρειάζεται»)', H.view().backup.text);
    store.write('fixes', store.read('fixes', {}) || {});
    await store.backupAsync(14);
    H.probeBackup(false);
    ok(H.view().backup.level === 'warn' && /δεν έχει ελεγχθεί/.test(H.view().backup.text), 'a copy made but not yet opened → ΠΡΟΣΟΧΗ', H.view().backup.text);
    const v = await store.verifyBackup();
    store.write('backup-verify', v);
    store.write('backup-meta', { at: new Date().toISOString() });
    H.probeBackup(false);
    ok(v.ok && v.files >= 1 && H.view().backup.level === 'ok' && /ανοίγει και διαβάζεται/.test(H.view().backup.text), 'opened and read whole, and a recent copy outside the PC → OK', H.view().backup.text);
    // a broken file in the copy → ΚΡΙΣΙΜΟ
    const day = store.listBackups()[0];
    require('fs').writeFileSync(require('path').join(root, day, 'broken.json.gz'), 'not gzip');
    const v2 = await store.verifyBackup(day);
    store.write('backup-verify', v2);
    H.probeBackup(false);
    ok(!v2.ok && v2.bad.includes('broken') && H.view().backup.level === 'crit', 'a file of the copy that does not open → ΚΡΙΣΙΜΟ, said which', H.view().backup.text);
    store.write('backup-meta', { at: new Date(Date.now() - 10 * 864e5).toISOString() });
    store.write('backup-verify', v);
    H.probeBackup(false);
    ok(H.view().backup.level === 'warn' && /εκτός PC/.test(H.view().backup.text), 'the copy outside the PC is 10 days old (the cloud is closed) → ΠΡΟΣΟΧΗ, said plainly');
    // (30/11, the shop's PC: «κανένα ημερήσιο αντίγραφο» — on Windows a busy file / the antivirus made the whole copy fail)
    {
      const fs2 = require('fs'), path2 = require('path');
      fs2.rmSync(root, { recursive: true, force: true });
      store.write('locked-thing', { a: 1 });
      const keepRS = fs2.createReadStream, keepRen = fs2.renameSync;
      let renTries = 0;
      fs2.createReadStream = function (f, ...a) { if (/locked-thing\.json$/.test(String(f))) { const st = keepRS.call(fs2, __filename); process.nextTick(() => st.destroy(Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }))); return st; } return keepRS.call(fs2, f, ...a); };
      fs2.renameSync = function (a, b) { if (/\.part$/.test(String(a)) && renTries++ < 2) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }); return keepRen.call(fs2, a, b); };
      let err = null;
      try { await store.backupAsync(14); } catch (e) { err = e; }
      fs2.createReadStream = keepRS; fs2.renameSync = keepRen;
      const L = store.read('backup-last', null);
      const days = store.listBackups();
      ok(!err && days.length === 1 && L && L.ok && L.skipped.includes('locked-thing') && renTries >= 3 && fs2.existsSync(path2.join(root, days[0], 'fixes.json.gz')) && !fs2.existsSync(path2.join(root, days[0], 'locked-thing.json.gz')),
        'a locked file (EBUSY) is tried again then left out and SAID; the folder move refused twice by the antivirus (EPERM) is tried again — the copy is made', JSON.stringify({ err: err && err.message, L, renTries }));
      const src = fs2.readFileSync(path2.join(APP, 'server.js'), 'utf8');
      ok(/^function dailyCopy\(\)/m.test(src) && /BACKUP_FAILED/.test(src) && /if \(localCopyOn\(\)\) \{ await dailyCopy\(\)/.test(src) && /function dailyCopy\(\) \{ if \(localCopyOn\(\)\)/.test(src), 'a failed copy is said (Συμβάντα); the repair «Ημερήσιο αντίγραφο τώρα» makes the PC\'s own copy when GitHub is not set');
      store.write('backup-last', { ok: false, error: 'EPERM: x' }); fs2.rmSync(root, { recursive: true, force: true });
      H.probeBackup(false);
      ok(H.view().backup.level === 'crit' && /απέτυχε: EPERM/.test(H.view().backup.text), 'no copy, and why the last try failed: in the health line', H.view().backup.text);
    }
    { // (14/12 owner's PC: «EPERM … rename fixes.json.tmp-… -> fixes.json») the save of a file held for a moment is tried again
      const fs2 = require('fs'), path2 = require('path');
      const keepRen = fs2.renameSync;
      let tries = 0;
      fs2.renameSync = function (a, b) { if (/held-(sync|async)\.json\.tmp-/.test(String(a)) && tries++ % 4 < 3) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }); return keepRen.call(fs2, a, b); };
      let err = null;
      try { store.write('held-sync', { d: 1 }); await store.writeAsync('held-async', { d: 2 }, () => new Promise((r) => setImmediate(r))); } catch (e) { err = e; }
      fs2.renameSync = keepRen;
      const disk = (n) => JSON.parse(fs2.readFileSync(path2.join(store.dir(), n + '.json'), 'utf8'));
      ok(!err && tries === 8 && disk('held-sync').d === 1 && disk('held-async').d === 2, 'a save refused 3 times (EPERM: antivirus / indexer holding the file) is tried again and reaches the disk — not an error on the screen', JSON.stringify({ err: err && err.message, tries }));
      fs2.renameSync = function () { throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }); };
      let err2 = null; try { store.write('held-sync', { d: 3 }); } catch (e) { err2 = e; }
      fs2.renameSync = keepRen;
      ok(err2 && err2.code === 'EPERM' && disk('held-sync').d === 1 && store.read('held-sync').d === 1, 'held for good: the error is said and memory keeps what the disk has (as before)');
    }
    if (keepLocal == null) delete process.env.SFK_LOCAL; else process.env.SFK_LOCAL = keepLocal;
  }

  section('(3/12) Πόσο περιμένουν οι οθόνες: χρόνος ανά είδος αιτήματος, η αναμονή προετοιμασίας χωριστά');
  {
    const rt = require('../lib/reqtime');
    rt.reset();
    rt.record('GET /api/fixes', 120, 0); rt.record('GET /api/fixes', 80, 0); rt.record('GET /api/work', 3500, 3000);
    const v = rt.view();
    const w = v.routes.find((r) => r.route === 'GET /api/work'), f = v.routes.find((r) => r.route === 'GET /api/fixes');
    ok(v.routes[0].route === 'GET /api/work' && w.slow === 1 && w.waitMs === 3000 && f.n === 2 && f.avgMs === 100 && f.slow === 0 && f.maxMs === 120,
      'the slowest kind first · how many slow (>2″) · how much was waiting for the data after a start', JSON.stringify(v.routes));
    const ev = require('../lib/events').query({ limit: 50 }).filter((e) => e.code === 'SLOW_REQUEST');
    rt.record('GET /api/work', 2600, 0);
    ok(ev.length === 1 && /GET \/api\/work/.test(ev[0].message) && require('../lib/events').query({ limit: 50 }).filter((e) => e.code === 'SLOW_REQUEST').length === 1, 'a slow answer is written once an hour per kind (not every time)');
  }

  section('Ταχύτητα (7/12): αποθήκευση σε λίγα δευτερόλεπτα, χάρτες σε φέτες, ρυθμιστής εργατών, μετρητές');
  {
    const store = require(APP + '/lib/store');
    const fsx = require('fs');
    const f = (n) => path.join(store.dir(), n + '.json');
    store.updateSoon('perf-a', { n: 0 }, (v) => { v.n++; }, 150);
    store.updateSoon('perf-a', { n: 0 }, (v) => { v.n++; }, 150);
    ok(store.read('perf-a').n === 2 && !fsx.existsSync(f('perf-a')) && store.pendingSoon() >= 1, 'a save that waits a moment: memory has the new value at once, the disk not yet');
    await new Promise((x) => setTimeout(x, 400));
    ok(JSON.parse(fsx.readFileSync(f('perf-a'), 'utf8')).n === 2, 'within the moment the disk has it — ONE save for two changes');
    store.writeSoon('perf-b', { x: 1 }, 60000);
    store.write('perf-b', { x: 2 });
    ok(JSON.parse(fsx.readFileSync(f('perf-b'), 'utf8')).x === 2 && store.pendingSoon() === 0, 'a direct save replaces a waiting one (nothing older is written after it)');
    store.writeSoon('perf-c', { y: 1 }, 60000);
    store.flushSoon();
    ok(JSON.parse(fsx.readFileSync(f('perf-c'), 'utf8')).y === 1, 'before a backup / at the end of the program the waiting saves are written');
    store.writeSoon('perf-d', { z: 1 }, 60000, { forget: true });
    store.forget('perf-d');
    ok(JSON.parse(fsx.readFileSync(f('perf-d'), 'utf8')).z === 1, 'a file taken out of memory is written first (nothing lost)');
    store.writeSoon('perf-e', { z: 1 }, 60000);
    store.forgetAll();
    ok(store.pendingSoon() === 0 && !fsx.existsSync(f('perf-e')), 'a restore from outside drops the waiting saves (the restored files win)');
    // a keyed map of thousands of entries: written in slices, the same bytes as JSON.stringify
    const big = { products: {}, shops: { a: [1] }, at: 'x' };
    for (let i = 0; i < 1500; i++) big.products['sf:' + i] = { i, t: 'ΣΑΚΙΔΙΟ «' + i + '»', u: undefined, l: [i, null] };
    store.write('perf-map', big);
    ok(fsx.readFileSync(f('perf-map'), 'utf8') === JSON.stringify(big), 'a big keyed map (web-codes) is written entry by entry — exactly the JSON it always was');
    store.writeSoon('perf-map', Object.assign({}, big, { at: 'y' }), 50);
    await new Promise((x) => setTimeout(x, 400));
    ok(JSON.parse(fsx.readFileSync(f('perf-map'), 'utf8')).at === 'y' && store.read('perf-map').products['sf:7'].i === 7, 'by its timer a big file is written in slices (the program answers in between) and read back whole');
    const perf = require(APP + '/lib/perf');
    const st = { cap: Infinity, samples: [] };
    let t = 0;
    const push = (n, waiting, working, depth) => { for (let i = 0; i < n; i++) { t += 5000; st.samples.push([t, waiting, working, depth]); } };
    push(30, 3, 4, { bing: 2, ddg: 1 });
    ok(perf.govern(st, 4, t).cap === 4 && !perf.govern(st, 4, t).why, 'most runners wait (75%) but one engine has ~1 in line: no runner fewer (it would leave the engine idle — the benchmark lost ~12% that way)', JSON.stringify(st));
    Object.assign(st, { cap: Infinity, samples: [], movedAt: 0 });
    push(30, 10, 12, { bing: 5, ddg: 5, yahoo: 0 });
    const g1 = perf.govern(st, 12, t);
    ok(g1.cap === 11 && /≥2/.test(g1.why), 'every busy engine has ≥2 waiting all the time: one runner fewer (same pace, less memory); a rarely used engine does not count', JSON.stringify(g1));
    push(10, 10, 11, { bing: 5, ddg: 5 });
    ok(perf.govern(st, 12, t).cap === 11, 'never two steps within 2 minutes');
    for (let k = 0; k < 20; k++) { push(30, 5, 6, { bing: 3, ddg: 2 }); perf.govern(st, 12, t); }
    ok(st.cap === 6, 'never below half the profile\'s number', String(st.cap));
    push(30, 1, 6, { bing: 1, ddg: 0 });
    ok(perf.govern(st, 12, t).cap === 8, 'an engine with nobody in line while all runners work: a quarter more (6 → 8, 11/12: up faster than down)');
    const bigCap = { cap: Infinity, samples: [] };
    ok(perf.govern(bigCap, 30, 1).cap === 12, '30 allowed by the memory: it starts with 12, never 30 processes at once');
    const quiet = { cap: Infinity, samples: [[1, 0, 0], [2, 0, 0]] };
    ok(perf.govern(quiet, 4, 1e6).cap === 4, 'little seen: the profile\'s number, unchanged');
    const ps = require(APP + '/lib/perfstats');
    ps.reset();
    ps.dbQuery('SELECT data FROM jobs WHERE id = $1', 50); ps.dbQuery('select data from workers', 30); ps.storeWrite('web-codes', 1048576, 90);
    ps.jobTimes('codes.web', 1000, null); ps.jobTimes('codes.web', null, 5000); ps.partialTaken(1, 4);
    const v = ps.view();
    ok(v.db.queries === 2 && v.db.kinds[0].kind === 'SELECT DATA FROM' && v.db.kinds[0].n === 2 && v.store.writes === 1 && v.store.mb === 1 && v.queue['codes.web'].waitP50 === 1000 && v.queue['codes.web'].workP50 === 5000 && v.partial.products === 1, 'the counters: queries by kind, saves with bytes, queue wait / work, results taken in', JSON.stringify(v).slice(0, 300));
    const wm = ps.waitMeter(); wm.add('bing', 1200); wm.add('site:shop.gr', 300); wm.add('site:other.gr', 100);
    const wv = wm.view();
    ok(wv.bing.n === 1 && wv.site.n === 2 && wv.site.avgMs === 200, 'a computer\'s waits: per engine, the shops together', JSON.stringify(wv));
  }

  section('(14/12, D-14e) κλείνει η τελευταία καρτέλα: 1′ μετά κλείνουν όλα');
  {
    process.env.SFK_TAB_CLOSE_MS = '60000';
    const AC = require(APP + '/lib/appclose');
    let open = false, closed = '';
    const w = AC.tabWatch({ open: () => open, close: (why) => { closed = why; }, every: 1e9 });
    w.tick(); w.tick();
    ok(!closed, 'before any screen was seen (the program starting): nothing closes');
    open = true; w.tick(); open = false; w.tick();
    const real = Date.now; Date.now = () => real() + 30000; w.tick();
    ok(!closed, 'the tab closed 30″ ago: still open (a reload, a moment without a screen)');
    open = true; w.tick(); open = false; w.tick(); Date.now = () => real() + 61000; w.tick(); w.tick();
    ok(!closed, 'a screen came back in between: the minute starts again');
    Date.now = () => real() + 125000; w.tick();
    Date.now = real; w.stop();
    ok(/τελευταία καρτέλα/.test(closed), 'one full minute with no screen: the program closes (server, workers, Ollama)', closed);
    delete process.env.SFK_TAB_CLOSE_MS;
  }

  section('(14/12 «όταν κλείνω το ταμπ δεν κλείνουν όλα») ανοιχτή οθόνη = ό,τι λέει η ίδια η καρτέλα');
  {
    const AC = require(APP + '/lib/appclose');
    const tabs = new Map(), t0 = 1e12;
    ok(AC.tabSay(tabs, 'pcTab01', true, false, t0) && !AC.tabSay(tabs, 'x', true, false, t0), 'a tab says «here» (a bad id is not kept)');
    // the PC's tab + a live connection of a tab that already spoke (kept by the phone's link after it closed)
    const streams = [{ client: 'pcTab01', alive: true, local: true }, { client: 'phoneTab1', alive: true, local: false }];
    AC.tabSay(tabs, 'phoneTab1', false, false, t0);
    ok(AC.screens(tabs, streams, t0 + 1000).local === 1 && AC.screens(tabs, streams, t0 + 1000).remote === 1, 'both tabs open: counted where they are');
    AC.tabSay(tabs, 'pcTab01', true, true, t0 + 2000);
    const s1 = AC.screens(tabs, streams, t0 + 3000);
    ok(s1.local === 0 && s1.remote === 1 && s1.old === 0, 'the PC tab said «gone»: its live connection no longer counts', JSON.stringify(s1));
    const s2 = AC.screens(tabs, streams, t0 + 200000);
    ok(!s2.open, 'the phone stopped saying «here» (closed, asleep): nothing open, even with its connection still there', JSON.stringify(s2));
    const s3 = AC.screens(tabs, [{ client: 'oldPage1', alive: true }], t0 + 200000);
    ok(s3.open && s3.old === 1, 'a page of the older version (never says anything): its live connection still counts');
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
