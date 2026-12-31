'use strict';
// SF Κέντρο — ταχύτητα και «κολλήματα» (31/12, B225–B231): what made the program feel stuck on the owner's PC.
//   1. one Ollama that holds ONE model: questions for another model are answered (they waited for ever), in turns
//   2. «Σύγκρινε τα μοντέλα»: the same weights once, the AI's other work waits meanwhile
//   3. the research in the background never rebuilds the proposals after every shop / batch
//   4. the heavy parts of a rebuild run in slices, with the same result
//   5. «Έλεγχος ξανά» of the approved: at once, never twice, and what the engines cut short comes back
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-speed-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
process.env.SFK_ALLOW_PRIVATE = '1';
process.env.SFK_AI_ONE_MODEL = '1';
process.env.SFK_AI_NUDGE_MS = '120';
process.env.SFK_AI_TURN_MS = '150';
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = (n, v) => fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v));
const now = new Date().toISOString();
const product = (id, o) => Object.assign({ id, type: 'simple', parent: 0, varLabel: '', slug: 's' + id, url: 'https://shop.example/p/' + id, regular: 50, price: 50, sale: 0, priceMax: 0, inStock: true, purchasable: true, cats: [11 + (id % 3)], catNames: ['ΣΑΚΙΔΙΑ'], tags: [], attrs: [], images: [], thumb: '', short: '', desc: '', variations: [], status: 'publish', sku: 'MT-' + id, brand: 'MIL-TEC', name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT ' + id }, o);
const cats = [11, 12, 13].map((id) => ({ id, name: ['ΣΑΚΙΔΙΑ', 'ΤΣΑΝΤΕΣ', 'ΘΗΚΕΣ'][id - 11], slug: 'c' + id, parent: 0, count: 5, url: '' }));
W('catalog-sf', { syncedAt: now, categories: cats, products: Array.from({ length: 300 }, (_, i) => product(i + 1)) });
W('catalog-st', { syncedAt: now, categories: cats, products: [] });

/** An Ollama with room for one model, as the real one behaves (0.40): a question for the loaded model keeps it there
 *  (keep_alive starts again); one for another model waits until the loaded one is let go. */
function fakeOllama() {
  const s0 = { loaded: '', asked: [], most: 0, models: ['a:7b', 'b:3b'], tags: null, ms: 20 };
  const wait = [];
  const running = {};
  const next = () => { if (!s0.loaded && wait.length) { const w = wait.shift(); s0.loaded = w.j.model; serve(w); for (let i = 0; i < wait.length;) if (wait[i].j.model === s0.loaded) serve(wait.splice(i, 1)[0]); else i++; } };
  const serve = (w) => { running[w.j.model] = (running[w.j.model] || 0) + 1; s0.most = Math.max(s0.most, Object.values(running).filter((n) => n > 0).length); s0.asked.push(w.j.model); setTimeout(() => { running[w.j.model]--; if (s0.drop && !running[w.j.model]) { s0.drop = false; s0.loaded = ''; } w.send({ model: w.j.model, response: s0.answer ? s0.answer(w.j) : 'ναι', done: true }); next(); }, s0.ms); };
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    const send = (x) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (req.url === '/api/tags') return send({ models: s0.tags || s0.models.map((n) => ({ name: n, size: 1e9, details: { family: 'x' } })) });
    if (req.url === '/api/ps') return send({ models: s0.loaded ? [{ name: s0.loaded, size: 1e9, size_vram: 1e9 }] : [] });
    if (req.url === '/api/show') return send({ capabilities: ['completion'] });
    if (req.url === '/api/version') return send({ version: '0.40.16' });
    const j = JSON.parse(b || '{}');
    if (j.keep_alive === 0) { if (j.model === s0.loaded) { if (running[j.model]) s0.drop = true; else s0.loaded = ''; next(); } return send({ model: j.model, response: '', done: true, done_reason: 'unload' }); }
    if (!s0.loaded) s0.loaded = j.model;
    if (j.model === s0.loaded) { s0.drop = false; return serve({ j, send }); }
    wait.push({ j, send });
  }); });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(Object.assign(s0, { url: 'http://127.0.0.1:' + srv.address().port, close: () => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(); } }))));
}

(async () => {
  const store = require(APP + '/lib/store');
  const settings = require(APP + '/lib/settings');
  const localai = require(APP + '/lib/localai');
  section('1. Ένα Ollama, ένα μοντέλο στη μνήμη (B227)');
  {
    const O = await fakeOllama();
    const ask = (model, timeout) => localai.ollamaFetch(O.url, '/api/generate', { model, prompt: 'x', stream: false, keep_alive: '15m' }, { timeout: timeout || 3000 }).then((r) => r.model, (e) => e.code);
    ok(await ask('a:7b') === 'a:7b' && await ask('b:3b') === 'b:3b' && await ask('a:7b') === 'a:7b', 'another model is asked for: the loaded one leaves, the question is answered (before: it waited for ever)', JSON.stringify(O.asked));
    // the other model stays busy all the time (matches, research): the photos / the comparison still get their turn
    let stop = false; const got = [];
    const busy = Array.from({ length: 3 }, async () => { while (!stop) { got.push(await ask('a:7b')); } });
    await sleep(60);
    const t0 = Date.now(); const r = await ask('b:3b'); const took = Date.now() - t0;
    await sleep(400); stop = true; await Promise.all(busy);
    ok(r === 'b:3b' && took < 1500 && got.every((x) => x === 'a:7b'), 'a model that is asked without a pause: the other one gets its turn, and nobody fails', JSON.stringify([r, took, got.filter((x) => x !== 'a:7b')]));
    ok(O.most === 1, 'never two models answering at once', String(O.most));
    // another program (the worker) holds the other model: the question is not left waiting
    O.loaded = 'z:9b';
    ok(await ask('a:7b') === 'a:7b', 'a model another program left loaded is let go too');
    O.close();
  }
  section('2. «Σύγκρινε τα μοντέλα» (B228)');
  {
    const MB = require(APP + '/lib/modelbench');
    const O = await fakeOllama();
    O.ms = 2;
    O.tags = [{ name: 'qwen2.5:7b', size: 4683087332, details: { family: 'qwen2', parameter_size: '7.6B' } }, { name: 'qwen2.5:7b-8k', size: 4683086977, details: { family: 'qwen2', parameter_size: '7.6B' } }, { name: 'qwen2.5:3b', size: 1929912432, details: { family: 'qwen2', parameter_size: '3.1B' } }];
    O.answer = () => JSON.stringify({ verdict: 'exact', model: 'x', colour: '', size: '', reason: 'x', confidence: 0.9 });
    settings.save({ localAI: { enabled: true, url: O.url, model: 'qwen2.5:7b', models: { fast: '', strong: '', vision: '' } } });
    localai.setRemote(null); localai.resetRoles();
    let during = null, other = null, otherAt = 0;
    const v = await MB.run({ progress: () => { if (during === null) { during = MB.running(); other = localai.ask('x', { task: 'learn' }).then(() => { otherAt = Date.now(); }, () => { otherAt = -1; }); } } });
    const end = Date.now();
    await other;
    ok(v.models.length === 2 && v.models[0].model === 'qwen2.5:7b' && JSON.stringify(v.models[0].sameAs) === '["qwen2.5:7b-8k"]' && O.asked.filter((m) => m === 'qwen2.5:7b-8k').length === 0, 'the same model under two names is asked once, and said', JSON.stringify(v.models.map((m) => [m.model, m.sameAs])));
    ok(during === true && MB.running() === false && otherAt >= end, 'while it runs, the AI\'s own work waits; then it goes on', JSON.stringify([during, MB.running(), otherAt - end]));
    O.close();
    settings.save({ localAI: { enabled: false } }); localai.resetRoles();
  }
  section('3. Οι έρευνες δεν ξαναφτιάχνουν όλες τις διορθώσεις κάθε φορά (B229)');
  const fixes = require(APP + '/lib/fixes');
  {
    let marks = 0;
    fixes.setLazy(true, () => { marks++; });
    process.env.SFK_WEB_FIXES_MS = '60000';
    await require(APP + '/lib/research').mergeShop('c1', now, {});
    await require(APP + '/lib/research').mergeShop('c2', now, {});
    ok(marks === 0, 'the price research hands in shop after shop: no rebuild for each', String(marks));
    ok(fixes.isDirty(), '…but one is due');
    fixes.invalidateSoon(80); await sleep(200);
    ok(marks === 1, 'something sooner asked meanwhile (a person\'s answer): the earlier time counts', String(marks));
    fixes.invalidateSoon(80); fixes.invalidate(); await sleep(200);
    ok(marks === 2, 'a rebuild asked at once takes the waiting one with it (not a second one right after)', String(marks));
    fixes.setLazy(false);
  }
  section('4. Τα βαριά κομμάτια σε φέτες, με το ίδιο αποτέλεσμα');
  {
    const CP = require(APP + '/lib/catpredict');
    const steps = (g) => { let n = 0, r; while (!(r = g.next()).done) n++; return { n, v: r.value }; };
    const plain = CP.model('sf'); CP.reset();
    const S = steps(CP.warmGen('sf'));
    ok(S.n > 100 && CP.model('sf').nRules === plain.nRules && JSON.stringify([...CP.model('sf').size]) === JSON.stringify([...plain.size]), 'the category rules: in slices, the same rules', JSON.stringify([S.n, plain.nRules]));
    const SW = require(APP + '/lib/sitewords');
    const pr = require(APP + '/lib/catalog').load('sf').products;
    const mk = Object.fromEntries(pr.map((p) => ['sf:' + p.id, { competitors: ['a.gr', 'b.gr', 'c.gr'].map((h) => ({ match: 'exact', name: 'Backpack Mil-Tec Assault', url: 'https://' + h + '/x' })) }]));
    const L = steps(SW.learnGen('sf', pr, mk));
    ok(L.n >= 300 && L.v.size > 0 && JSON.stringify([...L.v]) === JSON.stringify([...SW.learnFromShops('sf', pr, mk)]), 'the words of the shops: in slices, the same words', JSON.stringify([L.n, L.v.size]));
  }
  section('5. «Έλεγχος ξανά» των εγκεκριμένων (B230)');
  {
    const RC = require(APP + '/lib/recheck');
    const live = []; let open = 0, most = 0;
    const coord = { liveOf: async () => live, enqueue: async (type, payload, o) => { open++; most = Math.max(most, open); await sleep(5); open--; const j = { id: 'j' + live.length, type, payload, status: 'queued', label: o.label }; live.push(j); return j; } };
    const items = Array.from({ length: 95 }, (_, i) => ({ k: 'sf:' + (i + 1), needs: ['sku'] }));
    const o = { items, coord, payloadOf: (list) => ({ items: list, run: { kind: 'recheck' } }) };
    const r1 = await RC.queue(o);
    ok(r1.queued === 95 && r1.already === 0 && live.length === 10 && most > 1, '95 products: 10 groups, several at a time (one by one it took 35″)', JSON.stringify([r1, live.length, most]));
    const r2 = await RC.queue(o);
    ok(r2.queued === 0 && r2.already === 95 && live.length === 10, 'pressed again: nothing twice', JSON.stringify(r2));
    live[0].payload.run.kind = 'auto';
    ok((await RC.queue(o)).queued === 10, 'in line only for the program\'s own research (other fields): asked again for the person');
    ok(RC.oldestFirst(['sf:1', 'sf:2', 'sf:3'], { 'sf:1': { at: '2026-12-30' }, 'sf:2': { at: '2026-12-01' } }).join() === 'sf:3,sf:2,sf:1', 'more than fit at once: those researched longest ago go first, so the next press takes the next ones');
    // the engines rested in the middle of it: the product has all it needs, so nobody would ever look again
    const cf = require(APP + '/lib/codefind');
    W('web-codes', { products: {} }); store.forget('web-codes');
    const P = 'sf:7';
    store.update('catalog-sf', null, (d) => { Object.assign(d.products.find((x) => x.id === 7), { ean: '4006381333931', images: ['https://shop.example/1.jpg', 'https://shop.example/2.jpg', 'https://shop.example/3.jpg'] }); return d; });
    const blocked = (run) => ({ [P]: { hits: [], read: 0, status: 'blocked', needsLeft: ['ean'], rv: cf.RESEARCH_VERSION, opensIn: 1000, sum: {}, run, trace: { at: new Date().toISOString(), queries: [], pages: [] } } });
    cf.save(blocked({ id: 'r1', at: now, origin: 'manual', kind: 'recheck', by: 'x' }));
    const e = store.read('web-codes').products[P];
    ok(JSON.stringify(e.again) === '["ean"]', 'what a person asked and the engines cut short is kept', JSON.stringify(e.again));
    e.at = new Date(Date.now() - 3600e3).toISOString();
    const c = cf.candidates().find((x) => x.k === P);
    ok(c && c.needs.includes('ean'), '…and is researched again by itself when they open', JSON.stringify(c && c.needs));
    cf.save(blocked({ id: 'r2', at: now, origin: 'automatic', kind: 'auto' }));
    ok(JSON.stringify(store.read('web-codes').products[P].again) === '["ean"]', 'cut short once more: still owed');
    cf.save({ [P]: Object.assign(blocked(null)[P], { status: 'not_found', run: { id: 'r3', at: now, origin: 'automatic', kind: 'auto' }, trace: { at: new Date(Date.now() + 5).toISOString(), queries: [], pages: [] } }) });
    ok(!store.read('web-codes').products[P].again, 'done: not owed any more');
  }
  section('6. Το άνοιγμα του προγράμματος');
  {
    const coord = require(APP + '/lib/coord');
    const r = await coord.workersView().then((x) => x, (e) => e.message);
    ok(Array.isArray(r) && r.length === 0, 'the computers asked for before the queue is ready: none yet, not an error', JSON.stringify(r));
  }
  section('7. Το AI στις αντιστοιχίες: βλέπει τις λέξεις που διαφέρουν (B231)');
  {
    // (31/12, the owner's PC: qwen2.5:7b found 0 of 20 wrong matches; about THESPIS / THESPIS 2.0 it said «all words are the same»)
    const A = require(APP + '/lib/accuracy');
    const R = (a, b) => ({ ours: { name: a, sku: '', ean: '', variant: '' }, theirs: { name: b, sku: '', ean: '', variant: '' } });
    const T = R('ΑΜΑΝΙΚΗ ΖΑΚΕΤΑ PENTAGON THESPIS BLACK', 'Ζακέτα Αμάνικη Thespis 2.0 Pentagon Μαύρο');
    ok(JSON.stringify(A.diffWords(T)) === '{"a":[],"b":["2.0"]}', 'the program finds the words only one side writes (order, accents, Black = Μαύρο: not a difference)', JSON.stringify(A.diffWords(T)));
    ok(/μόνο το Β: 2\.0/.test(A.aiPrompt(T)) && /μόνο το Α: καμία/.test(A.aiPrompt(T)), '…and shows them to the AI');
    ok(A.unseen(T) !== '' && A.unseen(R('ΦΑΚΟΣ NITECORE MH25', 'Nitecore MH25 PRO φακός')) !== '', 'a «yes» that says nothing about another version is «not sure»');
    ok(A.unseen(R('ΓΑΝΤΙΑ PENTAGON KARIA COYOTE', 'Γάντια Pentagon Karia')) !== '', 'a colour only one side writes: «not sure», never «the same»');
    ok(A.unseen(R('ΣΑΚΙΔΙΟ 5.11 RUSH72 KANGAROO', 'Σακίδιο 5.11 Rush72 Μαύρο')) !== '', 'two different colours: a «yes» is not believed (the real model said it)');
    ok(A.unseen(R('ΣΑΚΙΔΙΟ 5.11 RUSH100 60L BLACK', 'Σακίδιο Πλάτης 5.11 Rush 100 Μαύρο')) === '', 'the same one in other words: «yes» stays', A.unseen(R('ΣΑΚΙΔΙΟ 5.11 RUSH100 60L BLACK', 'Σακίδιο Πλάτης 5.11 Rush 100 Μαύρο')));
    ok(A.hidden(R('ΚΙΑΛΙΑ FALX 8X25 HD', 'Κιάλια Falx 8x25 HD')), 'two titles with the same words: nothing to see in them either');
    ok(A.hidden(R('ΠΟΡΤΟΦΟΛΙ PENTAGON STL COYOTE', 'Πορτοφόλι Pentagon STL 35mm')) && !A.hidden(R('ΚΙΑΛΙΑ FALX 8X25', 'Κιάλια Falx 10x50')), 'a number only one side writes says nothing; two different ones do');
    // the exam asks only what the two texts can show
    ok(A.hidden(R('ΓΑΝΤΙΑ PENTAGON KARIA COYOTE', 'Γάντια Pentagon Karia')) && !A.hidden(T) && !A.hidden(R('ΣΑΚΙΔΙΟ 5.11 RUSH72 KANGAROO', 'Σακίδιο 5.11 Rush72 Μαύρο')), 'a wrong match whose colour the other shop does not write is not in the exam (nobody can see it in the texts)');
  }
  store.flushSoon();
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
