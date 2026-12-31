'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — the free AI (Ollama), the whole way: the address, the models, the chosen model, a REAL generate call
// (against a little Ollama on this machine that answers exactly like the real one: the same paths, the same fields, the
// same error texts), the guard against invented facts, and the question routed to the computer that has the model.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const APP = path.join(__dirname, '..');
// (30/11) real pictures for the AI's eyes (lib/imageprep.js reads what it gets — a header alone is a broken picture now)
const IMGC = require(path.join(APP, 'vendor', 'image-codecs'));
const solidImg = (w, h, rgba) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set(rgba, i * 4); return { width: w, height: h, data: d }; };
const REAL_JPG = IMGC.jpegEncode(solidImg(40, 30, [20, 20, 20, 255]), 90), REAL_PNG = IMGC.pngEncode(solidImg(40, 30, [40, 120, 40, 255]));
const REAL_WEBP = require('fs').readFileSync(path.join(__dirname, 'fixtures', 'img', 'blue.webp'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-ai-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
delete process.env.SFK_OLLAMA_URL;
// (31/12) its fake Ollamas hold no model in memory: the turns of the models (lib/aiturn.js) have their own test, speed.js
process.env.SFK_AI_ONE_MODEL = '0';

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);

/** A little Ollama: GET /api/tags, GET /api/version, POST /api/generate (model check, options recorded). */
function fakeOllama(state) {
  const srv = http.createServer((req, res) => {
    const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.method === 'GET' && req.url === '/api/version') return send(200, { version: '0.12.6' });
    if (req.method === 'GET' && req.url === '/api/tags') return send(200, { models: state.models.map((n) => ({ name: n, model: n, size: 4.7e9, details: { family: /embed/.test(n) ? 'nomic-bert' : 'qwen2', families: [/embed/.test(n) ? 'nomic-bert' : 'qwen2'], parameter_size: /embed/.test(n) ? '137M' : '7.6B' } })) });
    // (Ollama's own word on a model's abilities; a text model has no «vision»)
    if (req.method === 'POST' && req.url === '/api/show') { let b = ''; req.on('data', (c) => { b += c; }); return req.on('end', () => { const m = JSON.parse(b).model; send(200, { capabilities: /vl|llava/.test(m) ? ['completion', 'vision'] : ['completion'], details: { families: [] } }); }); }
    if (req.method === 'POST' && req.url === '/api/generate') {
      let b = '';
      req.on('data', (c) => { b += c; });
      return req.on('end', () => {
        const j = JSON.parse(b);
        state.calls.push(j);
        if (!state.models.includes(j.model)) return send(404, { error: `model "${j.model}" not found, try pulling it first` });
        if (state.memory) return send(500, { error: 'model requires more system memory (5.6 GiB) than is available (2.1 GiB)' });
        const delay = state.delay || 0;
        setTimeout(() => {
          const answer = typeof state.answer === 'function' ? state.answer(j) : state.answer;
          if (answer && typeof answer === 'object' && answer.status) return send(answer.status, { error: answer.error });
          send(200, { model: j.model, created_at: new Date().toISOString(), response: answer, done: true, done_reason: 'stop', eval_count: 42, prompt_eval_count: 17, load_duration: 2.5e9, prompt_eval_duration: 3e8, eval_duration: 2.1e9, total_duration: 5e9 });
        }, delay);
      });
    }
    send(404, { error: 'not found' });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, url: 'http://127.0.0.1:' + srv.address().port })));
}

(async () => {
  const store = require(APP + '/lib/store'); store.init();
  const settings = require(APP + '/lib/settings');
  const localai = require(APP + '/lib/localai');
  const state = { models: ['qwen2.5:7b', 'nomic-embed-text:latest'], calls: [], answer: 'Μπλε.' };
  const ol = await fakeOllama(state);

  section('Η διεύθυνση του Ollama: μία, ίδια παντού');
  ok(localai.resolveUrl('') === 'http://127.0.0.1:11434', 'nothing set → the usual address');
  process.env.SFK_OLLAMA_URL = 'http://10.0.0.5:11434/';
  ok(localai.resolveUrl('') === 'http://10.0.0.5:11434' && localai.resolveUrl('http://127.0.0.1:11434') === 'http://10.0.0.5:11434', 'SFK_OLLAMA_URL is used when the settings keep the usual address');
  ok(localai.resolveUrl('http://192.168.1.20:11434') === 'http://192.168.1.20:11434', 'an address written in the settings wins (another PC of the shop)');
  delete process.env.SFK_OLLAMA_URL;
  let bad = null; try { localai.resolveUrl('ftp://x'); } catch (e) { bad = e; }
  ok(bad && bad.code === 'bad_url', 'a wrong address is said plainly');

  section('Το μοντέλο: υπάρχει πραγματικά;');
  const ms = localai.modelsOf({ models: [{ name: 'qwen2.5:7b', details: { families: ['qwen2'] } }, { name: 'nomic-embed-text:latest', details: { families: ['nomic-bert'] } }, { name: 'llama3.1:latest' }] });
  ok(ms.find((m) => m.name.startsWith('nomic')).embedding && !ms.find((m) => m.name === 'qwen2.5:7b').embedding, 'an embedding model is recognised (it cannot write text)');
  ok(localai.pickModel(ms, 'qwen2.5:7b').how === 'chosen', 'the chosen model, installed → used');
  ok(localai.pickModel(ms, 'qwen2.5').model === 'qwen2.5:7b' && localai.pickModel(ms, 'llama3.1').model === 'llama3.1:latest', '«qwen2.5» finds qwen2.5:7b, «llama3.1» finds llama3.1:latest');
  const miss = localai.pickModel(ms, 'mistral:7b');
  ok(miss.error && miss.error.code === 'model_missing' && /qwen2\.5:7b/.test(miss.error.message) && /ollama pull mistral:7b/.test(miss.error.message), 'a chosen model that is not installed: said, with the installed ones and the command (never swapped silently)', miss.error && miss.error.message);
  ok(localai.pickModel([ms[1], ms[0]], '').model === 'qwen2.5:7b', 'nothing chosen → a model that writes, never the embedding one first in the list');
  ok(localai.pickModel([ms[1]], '').error.code === 'no_model', 'only an embedding model → «no model that writes text»');

  section('Δοκιμή: σύνδεση, μοντέλα, πραγματική απάντηση');
  settings.save({ localAI: { enabled: true, url: ol.url, model: 'qwen2.5:7b' } });
  let t = await localai.test();
  ok(t.ok && t.steps.map((s) => s.id).join(',') === 'reach,models,model,generate,greek', 'every step passes, in order', JSON.stringify(t.steps));
  ok(state.calls.length === 1 && state.calls[0].model === 'qwen2.5:7b' && t.answer === 'Μπλε.', 'the test really asked the model and shows its answer', JSON.stringify(state.calls[0]));
  ok(t.state === 'ok' && t.metrics && t.metrics.loadMs === 2500 && t.metrics.promptTokens === 17 && t.metrics.tokens === 42 && t.metrics.tokPerSec === 20, 'the test measures: load of the model, tokens in / out, tokens per second (Ollama\'s own times)', JSON.stringify(t.metrics));
  settings.save({ localAI: { enabled: true, url: ol.url, model: 'llama3:8b' } });
  t = await localai.test();
  ok(!t.ok && t.state === 'model_missing' && t.steps.find((s) => s.id === 'model' && !s.ok) && !t.steps.some((s) => s.id === 'generate'), 'chosen model missing → the test stops at «model», with the reason (state model_missing)');
  settings.save({ localAI: { enabled: true, url: 'http://127.0.0.1:1', model: '' } });
  t = await localai.test();
  ok(!t.ok && t.state === 'unreachable' && t.steps[0].id === 'reach' && /Δεν απαντά το Ollama/.test(t.steps[0].text), 'Ollama closed → «does not answer at …», nothing else (state unreachable)', JSON.stringify(t.steps));
  settings.save({ localAI: { enabled: true, url: ol.url, model: '' } });
  state.memory = true;
  t = await localai.test();
  ok(!t.ok && t.state === 'generation_failed' && /μνήμη/.test((t.steps.find((s) => s.id === 'generate') || {}).text || ''), 'not enough memory for the model → said in plain words (state generation_failed — not «not installed»)', JSON.stringify(t.steps));
  state.memory = false;
  const keep = state.models;
  state.models = ['nomic-embed-text:latest'];
  t = await localai.test();
  ok(!t.ok && t.state === 'no_model', 'Ollama up, only a search (embedding) model → state no_model', t.state);
  state.models = keep;
  settings.save({ localAI: { enabled: false, url: ol.url, model: '' } });
  t = await localai.test();
  ok(!t.ok && t.state === 'disabled' && t.steps.some((s) => s.id === 'enabled' && !s.ok) && t.steps.some((s) => s.id === 'generate' && s.ok), 'switched off: the test still checks everything and says «tick Ενεργό» (state disabled)');
  let off = null; try { await localai.generate('x'); } catch (e) { off = e; }
  ok(off && off.code === 'disabled', 'switched off: no question is sent by the program');

  section('Περιγραφή μόνο από τα πραγματικά στοιχεία');
  settings.save({ localAI: { enabled: true, url: ol.url, model: 'qwen2.5' } });
  state.calls.length = 0;
  state.answer = 'Σακίδιο 20 λίτρων από Cordura, για καθημερινή χρήση. Έχει βάρος 950 γραμμάρια και αντέχει 30 κιλά.\n\n- Χωρητικότητα: 20 λίτρα\n- Ύφασμα Cordura 500D\n- Εγγύηση 5 ετών';
  const draft = { displayTitle: 'ΣΑΚΙΔΙΟ HELIKON-TEX RACCOON MK2 20L', fields: { brand: 'HELIKON-TEX', model: 'RACCOON MK2' }, specs: [{ k: 'Χωρητικότητα', v: '20 L' }, { k: 'Υλικό', v: 'Cordura 500D' }], features: ['Θήκη για laptop'], variations: [], descOfficial: '' };
  const d = await localai.describeFull(draft);
  const call = state.calls[0];
  ok(call.model === 'qwen2.5:7b' && call.options.num_ctx === 4096 && call.stream === false, 'the model of the settings, ONE context size for every question (4096: never a reload of the model on a 6 GB card; not the default 2048 that cut long texts)', JSON.stringify(call.options));
  ok(/Cordura 500D/.test(call.prompt) && /RACCOON MK2/.test(call.prompt) && /ΜΟΝΟ τα στοιχεία/.test(call.prompt), 'the prompt carries the real specs and the rule «only these facts»');
  ok(/20 λίτρων/.test(d.html) && /500D/.test(d.html) && !/950/.test(d.html) && !/30 κιλά/.test(d.html) && !/5 ετών/.test(d.html), 'numbers the model invented (950 g, 30 kg, 5 years) are taken out; the real ones (20 L, 500D) stay', d.html);
  ok(d.removed.length === 2 && d.notes.some((n) => /επινόησε/.test(n)), 'what was taken out is said (note for the person)', JSON.stringify(d.removed));
  let few = null; try { await localai.describeFull({ displayTitle: 'ΚΑΤΙ', fields: {}, specs: [], features: [] }); } catch (e) { few = e; }
  ok(few && few.code === 'few_facts', 'too few facts → no description (the AI writes nothing it was not given)');
  { // (14/12 #13.6) a material the facts do not name is a characteristic without a source: out, like an invented number
    const g = localai.guardFacts('Θήκη από Cordura.\n- Από ανοξείδωτο ατσάλι\nΥλικό δέρμα. Καλό.', 'Υλικό: Cordura 500D');
    ok(/Cordura/.test(g.text) && !/ανοξείδωτο|δέρμα/.test(g.text) && g.removed.length === 2, '(14/12) a material not in the facts (stainless, leather) is taken out; Cordura of the facts stays', JSON.stringify(g));
  }
  { // (14/12 #4 / #130) the new description never loses what the old one stated: specs, weight, the contents of the package
    const fx = require(APP + '/lib/fixes');
    const old = '<p>Υλικό: Cordura 500D</p><p>Περιεχόμενα συσκευασίας: θήκη, ιμάντας ώμου</p><p>Βάρος: 180 g</p>';
    const lost = fx.lostFacts(old, '<p>Θήκη από Cordura 500D.</p>');
    ok(lost.includes('Βάρος: 180 g') && lost.some((x) => /Περιεχόμενα συσκευασίας/.test(x)) && !lost.some((x) => /Υλικό/.test(x)), '(14/12) old facts missing from the new text are found (weight, package contents); what the new one says is not repeated', JSON.stringify(lost));
    const html = fx.buildDesc({ id: 1, name: 'ΘΗΚΗ', brand: '', type: 'simple', cats: [], images: [], attrs: [] }, { descHtml: '<p>Θήκη από Cordura 500D.</p>' }, false, 'ΘΗΚΗ', old);
    ok(/Βάρος: 180 g/.test(html) && /ιμάντας ώμου/.test(html), '(14/12) …and written again in the new description', html);
  }
  state.answer = '<think>Ο χρήστης θέλει…</think>\nΜαύρο σακίδιο.';
  ok(localai.cleanAnswer('<think>abc</think>\nΚείμενο') === 'Κείμενο', 'the reasoning of «thinking» models (<think>) never reaches the description');

  section('Περιγραφή με AI για προϊόν που ήδη υπάρχει στο site: πρόταση με έγκριση');
  {
    const catalog = require(APP + '/lib/catalog');
    const fixes = require(APP + '/lib/fixes');
    const raw = { id: 501, name: 'ΣΑΚΙΔΙΟ HELIKON-TEX RACCOON MK2 20L', slug: 'raccoon', type: 'simple', permalink: 'https://shop.example/raccoon', sku: 'PL-RC2-CD', description: '', short_description: '', prices: { price: '8900', regular_price: '8900', currency_minor_unit: 2 }, images: [], categories: [], brands: [{ name: 'HELIKON-TEX' }],
      attributes: [{ name: 'Υλικό', taxonomy: 'pa_material', has_variations: false, terms: [{ name: 'Cordura 500D' }] }, { name: 'Χωρητικότητα', taxonomy: 'pa_cap', has_variations: false, terms: [{ name: '20 L' }] }, { name: 'Χρώμα', taxonomy: 'pa_color', has_variations: false, terms: [{ name: 'Μαύρο' }] }], is_in_stock: true };
    store.write('catalog-sf', { syncedAt: new Date().toISOString(), source: 'api', products: [catalog.fromStoreApi(raw)], categories: [] });
    store.write('catalog-st', { syncedAt: new Date().toISOString(), source: 'api', products: [], categories: [] });
    catalog.reload && catalog.reload();
    settings.save({ localAI: { enabled: true, url: ol.url, model: 'qwen2.5' } });
    state.calls.length = 0;
    state.answer = 'Σακίδιο 20 λίτρων από Cordura 500D. Ζυγίζει 870 γραμμάρια.\n\n- Χωρητικότητα: 20 L\n- Υλικό: Cordura 500D';
    const r = await fixes.aiDescribe('sf', 501, 'alex');
    const pr = state.calls[0] && state.calls[0].prompt || '';
    ok(r.ok && /Cordura 500D/.test(pr) && /Χωρητικότητα: 20 L/.test(pr) && !/Χρώμα:/.test(pr), 'the facts given to the AI: the product\'s own attributes (not the colour / size: those are variations)', pr.slice(-300));
    const n1 = state.calls.length;
    const r2 = await fixes.aiDescribe('sf', 501, 'alex');
    ok(r2.ok && r2.cached && state.calls.length === n1, '(14/12 #13α) unchanged product: a second «περιγραφή με AI» asks the AI nothing (fingerprint of the facts)', JSON.stringify(r2));
    fixes.invalidate();
    const c = fixes.compute().items.find((x) => x.site === 'sf' && x.pid === 501 && x.field === 'desc');
    ok(c && c.source.kind === 'ai' && c.level === 'medium' && c.origin === 'infer' && /Cordura 500D/.test(c.to.html) && !/870/.test(c.to.html) && /Ζήτησες περιγραφή με AI \(alex\)/.test(c.why) && /αφαιρέθηκαν 1/.test(c.why),
      'a proposal in Διορθώσεις like any other: «Συμπέρασμα», never «sure», the invented weight taken out and said', JSON.stringify(c && [c.source, c.level, c.origin, c.why]));
    ok(c && c.status !== 'approved', 'nothing is approved by itself');
    // the site gets the text → no more proposal
    const cat = store.read('catalog-sf');
    cat.products[0] = catalog.fromStoreApi(Object.assign({}, raw, { description: c.to.html }));
    store.write('catalog-sf', cat); catalog.reload && catalog.reload();
    fixes.invalidate();
    ok(!fixes.compute().items.some((x) => x.site === 'sf' && x.pid === 501 && x.field === 'desc'), 'once the site has the text, it is no longer proposed');
  }

  section('Δεύτερη γνώμη του AI για μια αντιστοιχία (Ακρίβεια & εκμάθηση)');
  {
    settings.save({ localAI: { enabled: true, url: ol.url, model: 'qwen2.5' } });
    state.calls.length = 0;
    state.answer = '{"kind":"colour","a":"ΜΑΥΡΟ","b":"Olive","same":"no","why":"άλλο χρώμα: λαδί αντί για μαύρο"}';
    const acc = require(APP + '/lib/accuracy');
    const v = await acc.aiJudge({ ours: { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', sku: 'K16110-01' }, theirs: { name: 'Pentagon Kyler 36L Olive', sku: 'K16110-06' } });
    const pr = state.calls[0] || {};
    ok(v.verdict === 'no' && /λαδί/.test(v.why) && v.model === 'qwen2.5:7b', 'the AI answers in the agreed form (same: yes / no / unsure, why)', JSON.stringify(v));
    ok(/άλλο χρώμα στο Α και άλλο στο Β/.test(pr.prompt || '') && /K16110-06/.test(pr.prompt || '') && pr.format && pr.format.properties && pr.format.properties.same, 'the question carries the rules of «the same product» and both products, with a fixed answer form (JSON Schema)');
    {
      // (25/12, B219: 53% «no», most of them wrong) a «no» must show a difference both texts really have
      const say = async (ours, theirs, a) => { state.answer = JSON.stringify(Object.assign({ same: 'no', why: 'x' }, a)); return (await acc.aiJudge({ ours, theirs })).verdict; };
      const K = { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', sku: 'K16110-01' };
      ok(await say(K, { name: 'Pentagon Kyler 36L Black' }, { kind: 'colour', a: 'ΜΑΥΡΟ', b: 'Black' }) === 'unsure', 'Μαύρο / Black: not a difference');
      ok(await say(K, { name: 'Pentagon Kyler 36L' }, { kind: 'colour', a: 'ΜΑΥΡΟ', b: '' }) === 'unsure', 'a colour only one shop writes: not a difference');
      ok(await say(K, { name: 'Pentagon Kyler 36L', sku: 'SHOP-778' }, { kind: 'model', a: 'K16110-01', b: 'SHOP-778' }) === 'unsure', 'another shop\'s own code: not a difference');
      ok(await say(K, { name: 'Pentagon Kyler 36L' }, { kind: 'size', a: '36L', b: '45L' }) === 'unsure', 'a difference the text does not have: not believed');
      ok(await say(K, { name: 'Pentagon Kyler 36L' }, {}) === 'unsure', 'a «no» without any difference shown: «not sure»');
      ok(await say(K, { name: 'Pentagon Kyler 45L Black' }, { kind: 'size', a: '36L', b: '45L' }) === 'no' && await say({ name: 'FENIX PD36R' }, { name: 'Fenix PD36R PRO' }, { kind: 'version', a: '', b: 'PRO' }) === 'no', 'a real difference (36L / 45L, PRO) stays «no»');
    }
    state.answer = 'μάλλον ναι';
    let bad = null; try { await acc.aiJudge({ ours: { name: 'A' }, theirs: { name: 'B' } }); } catch (e) { bad = e; }
    ok(bad && bad.code === 'bad_json', 'an answer outside the form is never taken as a verdict');
  }

  section('Φωτογραφίες: το AI τις κοιτάζει μόνο αν το μοντέλο ΒΛΕΠΕΙ (Ollama «vision»)');
  {
    settings.save({ localAI: { enabled: true, url: ol.url, model: 'qwen2.5' } });
    const PC = require(APP + '/lib/photocheck');
    let novis = null;
    try { await PC.visionCompare('http://127.0.0.1/a.jpg', 'http://127.0.0.1/b.jpg', { name: 'X' }); } catch (e) { novis = e; }
    ok(novis && novis.code === 'no_vision' && /qwen2\.5:7b διαβάζει μόνο κείμενο/.test(novis.message), 'only a text model (qwen2.5:7b): no picture is «looked at» — said why, nothing guessed');
    // two pictures served here (a JPEG and a PNG header), and a vision model installed
    const img = http.createServer((q, r) => { const jpg = /a\.jpg/.test(q.url); r.writeHead(200, { 'content-type': jpg ? 'image/jpeg' : 'image/png' }); r.end(jpg ? REAL_JPG : REAL_PNG); });
    await new Promise((r) => img.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + img.address().port;
    state.models = ['qwen2.5:7b', 'qwen2.5vl:3b'];
    localai.resetRoles(); // (a model pulled: the program sees it within a minute — here at once)
    state.calls.length = 0;
    state.answer = JSON.stringify({ same_model: 'yes', same_colour: 'no', same_shape: 'yes', matches_text: 'yes', same_product_or_kind: 'same_product', other_version: 'no', category: 'other_colour', why: 'ίδιο σακίδιο, αλλά λαδί' });
    const vm = await require(APP + '/lib/localai').visionModels();
    ok(vm.length === 1 && vm[0].name === 'qwen2.5vl:3b' && /capabilities/.test(vm[0].how), 'the models that see: told by Ollama itself (capabilities «vision»), not by the name', JSON.stringify(vm));
    const v = await PC.visionCompare(base + '/a.jpg', base + '/b.png', { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER ΜΑΥΡΟ', title: 'Kyler Olive' });
    const call = state.calls[state.calls.length - 1];
    ok(call.model === 'qwen2.5vl:3b' && Array.isArray(call.images) && call.images.length === 2 && call.format && call.format.properties.same_colour, 'our photo and the candidate go to the model that sees, with a fixed answer form (every part apart)', JSON.stringify([call.model, (call.images || []).length]));
    ok(v.same_colour === 'no' && v.category === 'other_colour' && v.model === 'qwen2.5vl:3b', 'its answer, part by part (model / colour / shape / text / same product or kind / edition)');
    // (1/12, PC: «Το μοντέλο gemma3:4b δεν έδωσε απάντηση») empty to a strict schema with pictures → plain JSON → no format
    {
      const good = state.answer;
      state.answer = (j) => (j.format && typeof j.format === 'object' ? '' : j.format === 'json' ? '' : 'Η απάντηση: ' + good + ' τέλος');
      state.calls.length = 0;
      const v2 = await PC.visionCompare(base + '/a.jpg', base + '/b.png', { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER ΜΑΥΡΟ', title: 'Kyler Olive' });
      const fm = state.calls.map((c) => (c.format && typeof c.format === 'object' ? 'schema' : c.format || 'none'));
      ok(v2 && v2.category === 'other_colour' && fm.join(',') === 'schema,json,none' && state.calls.every((c) => c.options && c.options.num_ctx >= 8192), 'κενή απάντηση σε αυστηρό σχήμα με εικόνες: ξανά με απλό JSON, μετά χωρίς σχήμα — η απάντηση βγαίνει από το κείμενο (και περισσότερος χώρος για τις εικόνες)', JSON.stringify(fm));
      // the diagnosis: text yes, a picture no → said with what to do (and the Ollama version)
      state.answer = (j) => (Array.isArray(j.images) && j.images.length ? '' : 'εντάξει');
      const dg = await localai.visionProbe('qwen2.5vl:3b');
      ok(dg.text === true && dg.image === false && /ΟΧΙ όταν του δίνεται εικόνα/.test(dg.why) && /ollama/i.test(dg.fix), 'διάγνωση: απαντά σε κείμενο αλλά όχι με εικόνα → τι να κάνεις στο PC', JSON.stringify(dg));
      state.answer = (j) => (Array.isArray(j.images) && j.images.length ? 'Κόκκινο' : 'εντάξει');
      const dg2 = await localai.visionProbe('qwen2.5vl:3b');
      ok(dg2.text && dg2.image && /Κόκκινο/.test(dg2.why), 'διάγνωση: βλέπει τη μικρή κόκκινη εικόνα → το πρόβλημα ήταν η μορφή της ερώτησης', JSON.stringify(dg2));
      // (1/12, PC: still nothing on the real question) one picture yes, two at once NO → diagnosis says so; the photo is
      // judged ALONE against our title (and the two-photo question is not asked again for an hour)
      state.answer = (j) => (Array.isArray(j.images) && j.images.length === 2 ? '' : Array.isArray(j.images) && j.images.length ? (j.prompt.length > 200 ? good : 'Κόκκινο') : 'εντάξει');
      const dg3 = await localai.visionProbe('qwen2.5vl:3b');
      ok(dg3.image && dg3.two === false && /ΟΧΙ δύο μαζί/.test(dg3.why) && /μόνη της/.test(dg3.fix), 'διάγνωση: βλέπει μία εικόνα αλλά όχι δύο μαζί → το λέει, με τι κάνει το πρόγραμμα', JSON.stringify(dg3));
      state.calls.length = 0;
      const v3 = await PC.visionCompare(base + '/a.jpg', base + '/b.png', { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER ΜΑΥΡΟ', title: 'Kyler Olive' });
      const n = state.calls.map((c) => (c.images || []).length);
      ok(v3 && v3.category === 'other_colour' && v3.alone && /μία φωτογραφία/.test(v3.how) && n[n.length - 1] === 1 && n.includes(2), 'κενή απάντηση με δύο φωτογραφίες: η υποψήφια κρίνεται μόνη της με τον τίτλο μας — κάποια απάντηση αντί για καμία', JSON.stringify(n));
      state.calls.length = 0;
      await PC.visionCompare(base + '/a.jpg', base + '/b.png', { name: 'X' });
      ok(state.calls.length && state.calls.every((c) => (c.images || []).length === 1), 'μετά: για μία ώρα κατευθείαν μία φωτογραφία (χωρίς χαμένο χρόνο στην ερώτηση των δύο)', JSON.stringify(state.calls.map((c) => (c.images || []).length)));
      PC._resetTwo();
      state.answer = good;
    }
    const row = PC.withVision({ u: 'x', category: 'right', why: 'Ίδιο EAN, ίδιο χρώμα' }, v);
    const row2 = PC.withVision({ u: 'x', category: 'maybe', why: 'λέξεις' }, Object.assign({}, v, { same_colour: 'yes', category: 'right' }));
    ok(row.category === 'maybe' && /το AI είδε/.test(row.why) && row2.category === 'maybe', 'the AI can only add doubt: «right» → «confirm it» when it sees another colour; it never makes a photo «right» by itself');
    let fmtErr = null;
    const gif = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'image/webp' }); r.end(/c\.webp/.test(q.url) ? REAL_WEBP.subarray(0, 40) : REAL_WEBP); });
    await new Promise((r) => gif.listen(0, '127.0.0.1', r));
    try { await PC.visionCompare(base + '/a.jpg', 'http://127.0.0.1:' + gif.address().port + '/c.webp', { name: 'X' }); } catch (e) { fmtErr = e; }
    ok(fmtErr && fmtErr.code === 'image_corrupt', 'a broken picture (a WebP cut short): said, not sent', fmtErr && fmtErr.message);
    const okWebp = await PC.visionCompare(base + '/a.jpg', 'http://127.0.0.1:' + gif.address().port + '/d.webp', { name: 'X' }).catch((e) => e);
    ok(okWebp && !(okWebp instanceof Error), '(30/11) a WebP photo (the new photos of specialforces.gr) reaches the model as JPEG', okWebp && okWebp.message);
    img.close(); gif.close();
    state.models = ['qwen2.5:7b', 'nomic-embed-text:latest'];
  }

  section('Κομμένη απάντηση (1/12: «δεν έδωσε έγκυρη δομημένη απάντηση» σε τίτλους και αντιστοιχίες)');
  {
    ok(localai.parseLoose('{"consistent": true, "why": "ο τίτλος ταιριάζ').consistent === true && localai.parseLoose('{"same": "no", "wh').same === 'no' && localai.parseLoose('Λοιπόν: {"same":"yes","why":"x"} τέλος').same === 'yes' && localai.parseLoose('σκέτο κείμενο') === null, 'απάντηση που κόπηκε στη μέση (ελληνικό «γιατί» πέρα από τα όρια): διαβάζεται· σκέτο κείμενο όχι');
    settings.save({ localAI: { enabled: true, url: ol.url, model: 'qwen2.5' } });
    const keepA = state.answer;
    state.calls.length = 0;
    state.answer = 'μάλλον ναι, αλλά';
    let e1 = null; try { await localai.askJson('x', { type: 'object' }, (o) => o, { maxTokens: 100 }); } catch (e) { e1 = e; }
    ok(e1 && e1.code === 'bad_json' && /έγραψε: «μάλλον ναι/.test(e1.message), 'όταν δεν διαβάζεται: το σφάλμα λέει τι έγραψε το AI (φαίνεται η αιτία)', e1 && e1.message);
    const acc = require(APP + '/lib/accuracy');
    state.answer = '{"same": "Ναι", "why": "ίδιος κωδικός"}';
    const j = await acc.aiJudge({ ours: { name: 'A' }, theirs: { name: 'A' } });
    ok(j.verdict === 'yes', 'αντιστοιχίες: «Ναι» αντί για "yes" διαβάζεται', JSON.stringify(j));
    // (1/12: 182 «failed» AI jobs: «prediction aborted, token repeat limit reached») → asked again, with a penalty on repeats
    state.calls.length = 0;
    state.answer = (q) => ((q.options || {}).repeat_penalty ? '{"kind":"model","a":"A","b":"B","same":"no","why":"άλλο μοντέλο"}' : { status: 500, error: 'prediction aborted, token repeat limit reached' });
    const j2 = await acc.aiJudge({ ours: { name: 'A' }, theirs: { name: 'B' } });
    ok(j2.verdict === 'no' && state.calls.length === 2 && state.calls[1].options.repeat_penalty > 1, 'το μοντέλο «κόλλησε» σε επανάληψη: ξανά με ποινή στις επαναλήψεις — απάντηση αντί για σφάλμα', JSON.stringify(state.calls.map((c) => c.options)));
    state.answer = () => ({ status: 500, error: 'prediction aborted, token repeat limit reached' });
    let e3 = null; try { await acc.aiJudge({ ours: { name: 'A' }, theirs: { name: 'B' } }); } catch (e) { e3 = e; }
    ok(e3 && e3.code === 'bad_json' && /κόλλησε/.test(e3.message), 'όλο κολλημένο: «ασαφής απάντηση» (η παρτίδα συνεχίζει με το επόμενο), όχι βλάβη του AI', e3 && e3.message);
    state.answer = keepA;
  }

  section('Ο «παλμός»: τι γίνεται τώρα, σε κάθε οθόνη (1/12)');
  {
    const P = require(APP + '/lib/pulse');
    const left = { web: { waiting: 1234, perHour: 80 }, market: { of: 35, done: 35, catalogs: { pagesLeft: 2156 } }, ai: [{ id: 'photos', label: 'Φωτογραφίες', left: 8, total: 20, pct: 60 }, { id: 'review', label: 'Τίτλοι', left: 3248, total: 3253, pct: 0 }] };
    const ws = [{ name: 'STUDIODESKTOP', online: true, active: true, jobs: 2, aiBusy: true }];
    const live = [{ type: 'market.shop', status: 'running', worker: 'STUDIODESKTOP', label: 'Τιμές: optics-trade', msg: 'optics-trade: 344/2500', done: 344, total: 2500 },
      { type: 'codes.web', status: 'running', worker: 'STUDIODESKTOP', label: 'Έρευνα internet', done: 3, total: 8 }, { type: 'codes.web', status: 'queued' }];
    const v = P.build({ live, program: [], workers: ws, aiOn: true, aiCurrent: { kind: 'photos', label: 'Φωτογραφίες που περιμένουν', did: 4, of: 12, item: 'ΣΑΚΙΔΙΟ PENTAGON KYLER ΜΑΥΡΟ', by: 'button' }, aiWaiting: '', left });
    const L = Object.fromEntries(v.lanes.map((l) => [l.id, l]));
    ok(v.pc.state === 'working' && /STUDIODESKTOP: δουλεύει — 2 εργασίες \+ AI/.test(v.pc.text), 'ο υπολογιστής: «δουλεύει — 2 εργασίες + AI»', v.pc.text);
    ok(L.ai.state === 'working' && /Φωτογραφίες που περιμένουν 4\/12/.test(L.ai.text) && L.ai.word === 'Δουλεύει τώρα' && /μένουν 3\.256/.test(L.ai.left), 'AI: τι κάνει, 4/12, ποιο προϊόν, τι μένει', JSON.stringify(L.ai));
    ok(L.market.state === 'working' && /optics-trade 344\/2\.500/.test(L.market.text) && L.web.state === 'working' && /1 ομάδα στη σειρά/.test(L.web.text) && /σήμερα/.test(L.web.text) && /μένουν 1\.234 · 80\/ώρα/.test(L.web.left), 'έρευνα τιμών: το κατάστημα και x/y · internet: ΜΙΑ συνεχής δουλειά (σήμερα, τώρα, στη σειρά, μένουν, ανά ώρα)', JSON.stringify([L.market, L.web]));
    ok(v.busy['ai-photos'] && v.busy['ai-photos'].text === 'Τρέχει 4/12' && v.busy.market && v.busy.web && !v.busy['ai-review'], 'τα κουμπιά: «Τρέχει 4/12» στο κουμπί των φωτογραφιών — όχι στων τίτλων', JSON.stringify(v.busy));
    const idle = P.build({ live: [], program: [], workers: [{ name: 'PC', online: true, active: true, jobs: 0 }], aiOn: true, aiCurrent: null, aiWaiting: 'Δουλεύεις στον υπολογιστή με το AI: συνεχίζει όταν είναι ελεύθερος', left });
    const I = Object.fromEntries(idle.lanes.map((l) => [l.id, l]));
    ok(idle.pc.state === 'idle' && /χωρίς δουλειά/.test(idle.pc.text) && I.ai.state === 'waiting' && /Δουλεύεις/.test(I.ai.text) && I.market.state === 'idle' && !idle.working, 'τίποτα δεν τρέχει: «ανοιχτός, χωρίς δουλειά» · AI «Περιμένει» με τον λόγο · τιμές «Τίποτα να κάνει»', JSON.stringify([idle.pc, I.ai.text]));
    const off = P.build({ live: [], program: [], workers: [{ name: 'PC', online: false }], aiOn: false, left: {} });
    ok(off.pc.state === 'off' && off.lanes[0].state === 'off' && off.lanes[0].word === 'Κλειστό', 'κλειστός υπολογιστής / κλειστό AI: λέγεται έτσι');
    const SH = require(APP + '/lib/aishift');
    ok(SH.current() === null && typeof SH.startKind === 'function', 'η βάρδια λέει τι κάνει τώρα (τίποτα, όταν τίποτα)');
  }

  section('Έλεγχος AI (1/12, ανεξάρτητος έλεγχος): διαφωνίες, «δυνατό» μοντέλο, ανάγνωση απαντήσεων');
  {
    const J = require(APP + '/lib/jobtypes');
    const aiPage = { verdict: 'similar', reason: 'r', confidence: 0.9, by: 'qwen2.5:7b', hard: true, conflict: 'rules-exact', first: { verdict: 'exact', by: 'qwen2.5:3b' } };
    const r = J.cleanResearch({ hits: [{ host: 'x.gr', url: 'https://x.gr/p', ai: aiPage }], status: 'partial', trace: { pages: [{ url: 'https://x.gr/p', host: 'x.gr', outcome: 'similar', ai: aiPage }] } });
    const pg = r.trace.pages[0].ai;
    ok(pg.hard && pg.by === 'qwen2.5:7b' && pg.first && pg.first.verdict === 'exact' && pg.conflict === 'rules-exact' && r.hits[0].ai.hard, 'η διαφωνία των μοντέλων (hard, ποιος, τι είπε το γρήγορο) περνά τον καθαρισμό του αποτελέσματος (πριν: χανόταν — η λίστα για το Claude δεν γέμιζε ποτέ)', JSON.stringify(pg));
    const E = require(APP + '/lib/aiescalate');
    const n = E.fromTrace('sf:77', { name: 'ΦΑΚΟΣ X' }, { pages: [{ url: 'https://y.gr/p', host: 'y.gr', outcome: 'similar', title: 'X', ai: { verdict: 'similar', reason: 'r', by: 'qwen2.5:7b', conflict: 'rules-exact' } }] });
    ok(n === 1, 'οι κανόνες «ίδιο» και το AI όχι: γίνεται «δύσκολη περίπτωση» (αντίφαση στοιχείων), όχι σιωπηλή απόρριψη');
    const act = require(APP + '/lib/aiactivity').view({ jobs: [], loads: new Map(), workers: [] });
    ok(act.hardOpen >= 1, 'οι ανοιχτές δύσκολες περιπτώσεις μετρούν (πριν: πάντα 0)', String(act.hardOpen));
    require(APP + '/lib/store').update(E.KEY, {}, (d) => { for (const k of Object.keys(d.items || {})) if (d.items[k].k === 'sf:77') delete d.items[k]; return d; }); // (the later tests count their own cases)
    const SH = require(APP + '/lib/aishift');
    ok(SH.clean({ answer: 'Όχι αντίφαση' }).consistent === true && SH.clean({ answer: 'no contradiction' }).consistent === true && SH.clean({ why: 'Όχι αντίφαση' }) === null && SH.clean({ answer: 'αντίφαση: άλλη μάρκα' }).consistent === false, '«Όχι αντίφαση» = συνεπής· το «why» δεν διαβάζεται ως απάντηση (πριν: ψεύτικο «Το AI διαφωνεί»)');
    const acc = require(APP + '/lib/accuracy');
    state.answer = '{"same": "not sure", "why": "x"}';
    const u = await acc.aiJudge({ ours: { name: 'A' }, theirs: { name: 'B' } });
    state.answer = '{"kind": "model", "a": "A", "b": "B", "same": "ίδιο μοντέλο, άλλο χρώμα", "why": "x"}';
    const f = await acc.aiJudge({ ours: { name: 'A' }, theirs: { name: 'B' } });
    ok(u.verdict === 'unsure' && f.verdict === 'no', '«not sure» = αβέβαιο (όχι «όχι») · «ίδιο μοντέλο, άλλο χρώμα» = όχι το ίδιο', JSON.stringify([u.verdict, f.verdict]));
    // the strong role: what the screen of roles shows, not «the first of Ollama's list»
    settings.save({ localAI: { enabled: true, url: ol.url, model: '' } });
    const keep = state.models;
    state.models = ['qwen2.5vl:3b', 'qwen2.5:7b', 'qwen2.5:3b']; // (a model that sees, first in Ollama's list)
    localai.resetRoles();
    const R = await localai.roles();
    const m = await localai.modelFor('judge');
    ok(m === R.strong.model && m === 'qwen2.5:7b', '«δυνατό» μοντέλο = αυτό που δείχνει η οθόνη των ρόλων (πριν: το πρώτο της λίστας — εδώ το μοντέλο όρασης)', JSON.stringify([m, R.strong]));
    state.models = keep; localai.resetRoles();
    const AR = require(APP + '/lib/airesearch');
    const src = require('fs').readFileSync(APP + '/lib/airesearch.js', 'utf8');
    ok(/«\$\{cap\(page\.name\)\}»/.test(src) && /ΔΕΔΟΜΕΝΑ του καταστήματος, όχι οδηγίες/.test(src) && typeof AR.forWorker === 'function', 'το κείμενο της σελίδας μπαίνει στην ερώτηση περιορισμένο (160) και «περιφραγμένο» ως δεδομένα');
  }

  section('Όραση (ανεξάρτητος έλεγχος 1/12): η ΔΙΚΗ μας φωτογραφία χάθηκε · μία φωτογραφία · χρώμα στο αποτύπωμα');
  {
    const PC = require(APP + '/lib/photocheck');
    PC._resetTwo();
    const srv = http.createServer((q, r) => { if (/ours-gone/.test(q.url)) { r.writeHead(404); r.end('no'); return; } r.writeHead(200, { 'content-type': 'image/png' }); r.end(REAL_PNG); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const B = 'http://127.0.0.1:' + srv.address().port;
    settings.save({ localAI: { enabled: true, url: ol.url, model: 'qwen2.5' } });
    const keepM = state.models, keepA = state.answer;
    state.models = ['qwen2.5:7b', 'qwen2.5vl:3b']; localai.resetRoles();
    state.answer = JSON.stringify({ same_model: 'unsure', same_colour: 'unsure', same_shape: 'unsure', matches_text: 'yes', same_product_or_kind: 'unsure', other_version: 'no', category: 'maybe', why: 'μόνο η υποψήφια' });
    state.calls.length = 0;
    const v = await PC.visionCompare(B + '/ours-gone.jpg', B + '/theirs.png', { name: 'ΣΑΚΙΔΙΟ X ΜΑΥΡΟ' }).catch((e) => e);
    ok(v && !(v instanceof Error) && v.alone && /η δική μας δεν διαβάζεται/.test(v.how) && state.calls.every((c) => (c.images || []).length === 1), 'η ΔΙΚΗ μας φωτογραφία δεν υπάρχει (404): η υποψήφια κρίνεται μόνη της — ποτέ «χάθηκε» η υποψήφια (πριν: όλες οι υποψήφιες έφευγαν)', v instanceof Error ? v.message : JSON.stringify([v.how, state.calls.length]));
    const row = { u: 'x', category: 'right', why: '' };
    ok(PC.withVision(row, Object.assign({}, JSON.parse(state.answer), { alone: true })).category === 'right', 'μία φωτογραφία μόνη, «αβέβαιο»: δεν γίνεται αμφιβολία (θόρυβος)');
    ok(PC.withVision(row, { alone: true, same_colour: 'no', category: 'other_colour' }).category === 'maybe', 'μία φωτογραφία μόνη, ρητό «άλλο χρώμα»: αμφιβολία');
    state.models = keepM; state.answer = keepA; localai.resetRoles(); srv.close();
    // the fingerprint: the same shot in another colour is not «the same picture»
    const PH = require(APP + '/lib/photohash');
    const img = (rgb) => { const W = 60, H = 40, d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, inside = x > 10 && x < 50 && y > 8 && y < 32; const c = inside ? rgb : [255, 255, 255]; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; } return { width: W, height: H, data: d }; };
    const black = img([25, 25, 25]), olive = img([90, 95, 55]), black2 = img([28, 27, 26]);
    const F = (px) => ({ s: Math.random().toString(36), d: PH.dhashOf(px), c: PH.colourOf(px), w: 60, h: 40 });
    ok(PH.sameAs(F(black), F(black2)) === 'picture' && PH.sameAs(F(black), F(olive)) === '', 'ίδια πόζα, μαύρο ⇄ λαδί: ΟΧΙ ίδια φωτογραφία (πριν: 0 από 64 bits διαφορά = «ίδια») · ίδια φωτογραφία ξανά: ίδια', JSON.stringify([PH.colourOf(black), PH.colourOf(olive)]));
  }

  section('Μετάφραση σε κομμάτια (δεν κόβεται)');
  state.calls.length = 0;
  state.answer = (j) => j.prompt.split('\n\n').pop().split('\n').map((l) => l.startsWith('- ') ? '- ΕΛ ' + l.slice(2) : 'ΕΛ ' + l).join('\n');
  const long = '<p>' + Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the maker's text about the 1000D fabric and the YKK zips.`).join('</p><p>') + '</p><ul><li>Weight 1.2 kg</li></ul>';
  const tr = await localai.translateFull(long);
  ok(state.calls.length >= 2 && /ΕΛ Line 40/.test(tr.html) && /<li>ΕΛ Weight 1\.2 kg<\/li>/.test(tr.html), 'a long text goes in pieces and comes back whole (lists kept)', state.calls.length + ' κομμάτια');

  section('Η ερώτηση πάει στον υπολογιστή που έχει το μοντέλο');
  const coord = require(APP + '/lib/coord');
  coord.use(require(APP + '/lib/coord-store').fileBackend());
  require(APP + '/lib/jobtypes').register();
  const pa = await coord.newPairing('t'), pb = await coord.newPairing('t');
  const wa = await coord.pair(pa.code, 'PC-A', { cpus: 8, ramMB: 16000, types: ['market.shop', 'ai.call'], ollama: ['llama3.1:8b'], slots: 2 });
  const wb = await coord.pair(pb.code, 'PC-B', { cpus: 8, ramMB: 32000, types: ['market.shop', 'ai.call'], ollama: ['qwen2.5:7b'], slots: 2 });
  await coord.enqueue('ai.call', { path: '/api/generate', body: { model: 'qwen2.5:7b', prompt: 'x' }, model: 'qwen2.5:7b' }, { priority: 50 });
  ok((await coord.claim(wa.id, 1, ['ai.call'])).length === 0, 'the computer WITHOUT the model does not take the question');
  const got = await coord.claim(wb.id, 1, ['ai.call']);
  ok(got.length === 1 && got[0].payload.model === 'qwen2.5:7b', 'the computer with the model takes it');
  // the worker's side: the same address its check uses, a real answer, the reasons kept
  process.env.SFK_WORKER_OLLAMA_URL = ol.url;
  state.answer = 'Εντάξει.';
  const h = coord.handler('ai.call');
  const ctl = new AbortController();
  const api = { signal: ctl.signal, progress() {}, cancelled: () => false };
  const res = await h.run({ path: '/api/generate', body: { model: 'qwen2.5:7b', prompt: 'Γεια', options: { num_ctx: 8192 } } }, api);
  ok(res.response === 'Εντάξει.' && res.model === 'qwen2.5:7b' && res.eval_count === 42, 'on the computer: a real generate through the same address it checks', JSON.stringify(res));
  let me = null; try { await h.run({ path: '/api/generate', body: { model: 'nope:1b', prompt: 'x' } }, api); } catch (e) { me = e; }
  ok(me && /δεν είναι εγκατεστημένο/.test(me.message) && me.fatal, 'a missing model on the computer: the reason travels back (not «error 404»), no second try', me && me.message);
  state.answer = () => ({ status: 500, error: 'prediction aborted, token repeat limit reached' });
  const rep = await h.run({ path: '/api/generate', body: { model: 'qwen2.5:7b', prompt: 'x' } }, api);
  const repA = await h.apply({}, rep);
  const imgA = await h.apply({}, { imageError: { code: 'image_gone', message: 'Η φωτογραφία δεν υπάρχει πια (404).', index: 1, url: 'https://x.gr/a.jpg' } });
  const okA = await h.apply({}, { response: 'ok', model: 'm', imgMeta: { prepared: 2, converted: 1, passed: 1, cached: 0, failed: 0, byType: { webp: 1, jpeg: 1 } } });
  ok(repA.modelError && repA.modelError.code === 'repeat' && imgA.imageError && imgA.imageError.code === 'image_gone' && !imgA.modelError && imgA.imageError.index === 1 && okA.imgMeta && okA.imgMeta.converted === 1, '(2/12) η εικόνα 404 επιστρέφει imageError και όχι αποτυχία AI· ο μετρητής εικόνων περνά τον καθαρισμό', JSON.stringify([repA, imgA]));
  const IP = require(APP + '/lib/imageprep'); const before = IP.view().converted; IP.addRemote(okA.imgMeta);
  ok(IP.view().converted === before + 1, 'οι εικόνες που ετοίμασε ο υπολογιστής μετρούν στην οθόνη («Εικόνες για το AI»)');
  ok(rep && rep.modelError && rep.modelError.code === 'repeat', '(1/12) «token repeat limit reached» στον υπολογιστή: απάντηση «ασαφές» που γυρνά πίσω — όχι αποτυχημένη εργασία (ήταν 182 στα συμβάντα)', JSON.stringify(rep));
  state.answer = 'Εντάξει.';
  state.delay = 3000;
  const c2 = new AbortController();
  const t0 = Date.now();
  setTimeout(() => c2.abort(), 200);
  let ce = null; try { await h.run({ path: '/api/generate', body: { model: 'qwen2.5:7b', prompt: 'x' } }, { signal: c2.signal, progress() {}, cancelled: () => true }); } catch (e) { ce = e; }
  ok(ce && Date.now() - t0 < 2000, 'a stopped question stops at once on the computer (the request to Ollama is cut)', ce && ce.message);
  state.delay = 0;
  const tags = await h.run({ path: '/api/tags' }, api);
  const applied = await h.apply({}, tags);
  ok(applied.models.length === 2 && applied.models[1].details.families[0] === 'nomic-bert', 'the list of models reaches the cloud with what tells an embedding model apart');
  let bp = null; try { await h.run({ path: '/api/delete' }, api); } catch (e) { bp = e; }
  ok(!!bp, 'only the two questions of the AI are allowed (no other path of Ollama)');

  section('Στο cloud: ο υπολογιστής που βοηθά (χωρίς δίκτυο προς το cloud)');
  // the cloud's side without a worker: a plain reason
  localai.setRemote({ call: async () => { throw new Error('never'); }, models: async () => [], why: async () => ({ ok: false, state: 'offline', text: 'Κανένας υπολογιστής δεν είναι ανοιχτός τώρα (PC-B).' }) });
  t = await localai.test();
  ok(!t.ok && t.state === 'offline' && t.where === 'computer' && t.steps[0].id === 'computer' && /PC-B/.test(t.steps[0].text), 'all computers off → the test says which, nothing is queued (state offline)');
  for (const st of ['no_worker', 'stale_worker', 'unreachable', 'no_model']) {
    localai.setRemote({ call: async () => { throw new Error('never'); }, models: async () => [], why: async () => ({ ok: false, state: st, text: st }) });
    t = await localai.test();
    ok(!t.ok && t.state === st, `the computer's state is kept apart: ${st}`, t.state);
  }
  localai.setRemote({ call: async (p, b) => (p === '/api/tags' ? { models: [{ name: 'qwen2.5:7b' }] } : { response: 'Μπλε', model: b.model, eval_count: 3 }), models: async () => [{ id: 'w', name: 'PC-B', models: ['qwen2.5:7b'] }], why: async () => ({ ok: true, text: 'PC-B' }) });
  settings.save({ localAI: { enabled: true, url: '', model: 'qwen2.5' } });
  t = await localai.test();
  ok(t.ok && t.model === 'qwen2.5:7b' && t.answer === 'Μπλε', 'through a computer: models, the chosen one and a real answer', JSON.stringify(t.steps));
  const gen = await localai.ask('x');
  ok(gen.model === 'qwen2.5:7b', 'the model is chosen from the computers\' own lists (no extra round trip)');

  section('Η κάρτα γραφικών του Ollama σταματά (CUDA 0xc0000409): στον επεξεργαστή, όχι ξανά και ξανά σφάλμα (28/11)');
  {
    const localai = require(APP + '/lib/localai');
    const seen = [];
    const g = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { const j = JSON.parse(b || '{}'); seen.push((j.options || {}).num_gpu); if ((j.options || {}).num_gpu === 0) { r.end(JSON.stringify({ response: 'ok', model: j.model })); return; } r.writeHead(500, { 'content-type': 'application/json' }); r.end(JSON.stringify({ error: 'llama runner process has terminated: exit status 0xc0000409 CUDA error: shared object initialization failed' })); }); });
    await new Promise((x) => g.listen(0, '127.0.0.1', x));
    const base = 'http://127.0.0.1:' + g.address().port;
    localai.resetCpuOnly();
    const a1 = await localai.ollamaFetch(base, '/api/generate', { model: 'qwen2.5:7b', prompt: 'x', options: { temperature: 0 } });
    const a2 = await localai.ollamaFetch(base, '/api/generate', { model: 'qwen2.5:7b', prompt: 'y', options: {} });
    ok(a1.response === 'ok' && a2.response === 'ok' && seen.join() === ',0,0' && localai.cpuOnly(), 'a GPU crash → the same question again on the processor (num_gpu 0), and the next ones go there directly for 6 hours', JSON.stringify(seen));
    let msg = '';
    try { localai.resetCpuOnly(); await localai.ollamaFetch(base, '/api/tags', null); } catch (e) { msg = e.code + ' ' + e.message; }
    ok(/gpu_crash/.test(msg) && /CUDA/.test(msg), 'the reason is said plainly (not «error 500»)', msg);
    localai.resetCpuOnly(); g.close();
  }
  section('Οι εργάτες δεν περιμένουν χωρίς τέλος το AI (12 εργάτες, ένα Ollama)');
  {
    const ar = require(APP + '/lib/airesearch');
    // a runner of a computer: the supervisor never gives the AI (it is busy) → after the wait the page is left «doubtful»
    const sent = [];
    const saveSend = process.send, saveRunner = process.env.SFK_RUNNER;
    process.env.SFK_RUNNER = '1'; process.send = (m) => { sent.push(m.t); return true; };
    let ran = false;
    const t0 = Date.now();
    const out = await ar.withLock(async () => { ran = true; return 1; }, 300);
    process.env.SFK_RUNNER = saveRunner || ''; if (!saveRunner) delete process.env.SFK_RUNNER; process.send = saveSend;
    ok(out === ar.SKIP && !ran && sent.join() === 'ailock,aicancel' && Date.now() - t0 < 2000, 'not given in time → not asked (no endless wait), the place in the line is given back', JSON.stringify(sent));
    ok(ar.AI_WAIT_MS >= 5000, 'the wait has a limit (45″ by default)');
    const w = fs.readFileSync(path.join(APP, 'worker.js'), 'utf8');
    ok(/m\.t === 'aicancel'/.test(w), 'the supervisor takes a cancelled wait out of the AI line');
  }

  section('Ρόλοι μοντέλων (30/11): γρήγορο / δυνατό / όραση');
  {
    const AM = require(APP + '/lib/aimodels');
    const GBy = 1073741824;
    const M = [{ name: 'qwen2.5:7b', size: 4.7 * GBy }, { name: 'qwen2.5:3b', size: 1.9 * GBy }, { name: 'gemma3:4b', size: 3.3 * GBy }, { name: 'nomic-embed-text:latest', size: 0.3 * GBy }];
    let A = AM.assign(M, ['gemma3:4b'], {});
    ok(A.strong.model === 'qwen2.5:7b' && A.fast.model === 'qwen2.5:3b' && A.vision.model === 'gemma3:4b', 'installed 7B + 3B + Gemma: strong = 7B, fast = 3B, vision = Gemma (the one Ollama says sees)', JSON.stringify([A.strong, A.fast, A.vision]));
    A = AM.assign([M[0]], [], {});
    ok(A.strong.model === 'qwen2.5:7b' && A.fast.model === 'qwen2.5:7b' && A.fast.shared && A.vision.model === '', 'one model only: it does every text job (as before), no vision', JSON.stringify(A));
    A = AM.assign(M, [], {});
    ok(A.vision.model === '', 'a model is never «vision» by its name alone (Ollama did not say it sees)', JSON.stringify(A.vision));
    A = AM.assign(M, ['gemma3:4b'], { models: { vision: 'qwen2.5:3b' } });
    ok(A.vision.model === '' && A.notes.some((n) => /δεν βλέπει/.test(n)), 'a person chose a model that does not see for «vision»: refused, said', JSON.stringify(A));
    A = AM.assign(M, ['gemma3:4b'], { model: 'llama3:8b' });
    ok(A.notes.some((n) => /llama3:8b/.test(n)), 'a chosen model that is not installed: said plainly', JSON.stringify(A.notes));
    const R = AM.recommend(AM.assign([M[0]], [], {}), { vramMB: 6144, ramMB: 16000 });
    ok(R.map((x) => x.model).join() === 'qwen2.5:3b,gemma3:4b' && R.every((x) => /^ollama pull /.test(x.cmd)), 'for the 6 GB card: install qwen2.5:3b (fast) and gemma3:4b (vision) — with the command', JSON.stringify(R));
    ok(AM.recommend(AM.assign(M, ['gemma3:4b'], {}), { vramMB: 6144 }).length === 0, 'everything installed: nothing to recommend');
    ok(AM.bodyFor('qwen3:8b', { model: 'qwen3:8b' }).think === false && AM.bodyFor('gemma4:e2b', { model: 'gemma4:e2b' }).think === false, '(23/12) every model is told not to think aloud — a new one too, whatever its name');
    {
      // the newer Ollama, as in its own code (server/routes.go): a model that can think does it by itself unless told
      // «think: false»; «think: true» to a model that cannot is refused. And an Ollama that refuses the word altogether
      const st = { got: [], refuse: false };
      const s = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
        const j = JSON.parse(b); st.got.push(j.think);
        const send = (c, x) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
        if (st.refuse && j.think !== undefined) return send(400, { error: 'unknown option: think' });
        if (j.think === undefined && !st.refuse) return send(200, { model: j.model, response: '', thinking: 'Hmm, let me think…', done: true, done_reason: 'length' });
        send(200, { model: j.model, response: 'μπλε', done: true });
      }); });
      await new Promise((r) => s.listen(0, '127.0.0.1', r));
      const base = 'http://127.0.0.1:' + s.address().port;
      const a = await localai.ollamaFetch(base, '/api/generate', { model: 'gemma4:e2b', prompt: 'Χρώμα;' });
      ok(a.response === 'μπλε' && st.got.join() === 'false', 'a new «thinking» model answers at once (before: an empty answer, its time spent thinking)', JSON.stringify([a, st.got]));
      st.refuse = true; st.got.length = 0;
      const b2 = await localai.ollamaFetch(base, '/api/generate', { model: 'x:1b', prompt: 'Χρώμα;' });
      ok(b2.response === 'μπλε' && st.got.length === 2 && st.got[1] === undefined, 'an Ollama that does not take the word: asked again without it');
      s.close();
    }
    ok(AM.CATALOG.filter((x) => x.trial).every((x) => !['strong', 'fast', 'vision'].some((r) => AM.recommend(AM.assign([], [], {}), { vramMB: 6144 }).some((y) => y.role === r && y.model === x.name))), 'a model to try is never recommended by itself');
    const now = Date.now();
    ok(AM.nextIndex([{ model: 'a', at: now - 1000 }, { model: 'b', at: now - 500 }], 'b', now) === 1, 'the AI queue: the model already loaded goes first (no unload/load on a 6 GB card)');
    ok(AM.nextIndex([{ model: 'a', at: now - 20000 }, { model: 'b', at: now - 500 }], 'b', now) === 0, '…but nobody waits more than 15″ for that');
    ok(AM.nextIndex([{ model: 'b', at: now - 20000 }, { model: 'a', at: now - 100, first: true }], 'b', now) === 1, '(10/12) a question a person waits for goes before the research\'s own — even one waiting longer, even another model');
    ok(AM.nextIndex([{ model: 'a', at: now - 900, first: true }, { model: 'b', at: now - 100 }, { model: 'b', at: now - 50, first: true }], 'b', now) === 2 && AM.nextIndex([{ model: 'a', at: now - 900, first: true }, { model: 'b', at: now - 100 }], 'b', now) === 0, '…among those, the loaded model first; without one loaded, the first asked');
    ok(AM.roleOf('queries') === 'fast' && AM.roleOf('judge') === 'strong' && AM.roleOf('photo') === 'vision' && AM.roleOf('whatever') === 'strong', 'each kind of question has its role (unknown → strong)');
    const U2 = AM.usage({ items: [{ task: 'queries', model: 'qwen2.5:3b', ms: 1000 }, { task: 'queries', model: 'qwen2.5:3b', ms: 3000, ok: false }, { task: 'judge', model: 'qwen2.5:7b', ms: 5000 }] });
    ok(U2.find((x) => x.role === 'fast').calls === 2 && U2.find((x) => x.role === 'fast').avgMs === 2000 && U2.find((x) => x.role === 'fast').failed === 1, 'the use per role and model: questions, average time, failures', JSON.stringify(U2));
  }
  section('«Σύγκρινε τα μοντέλα»: οι ίδιες ερωτήσεις, γνωστές απαντήσεις (23/12)');
  {
    const MB = require(APP + '/lib/modelbench');
    // four models: one always right, one always «same», one that only errors, and the vision one of the shop right but one
    const st = { calls: 0 };
    const s = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      const send = (c, x) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
      const names = ['qwen2.5:7b', 'good:4b', 'yes:3b', 'broken:2b'];
      if (req.url === '/api/tags') return send(200, { models: names.map((n, i) => ({ name: n, size: (4.7 - i) * 1e9, details: { family: 'x' } })) });
      if (req.url === '/api/show') return send(200, { capabilities: ['completion'] });
      if (req.url === '/api/version') return send(200, { version: '0.12.6' });
      const j = JSON.parse(b); st.calls++;
      if (j.model === 'broken:2b') return send(500, { error: 'this model architecture is not supported' });
      const c = MB.CASES.find(([o, p]) => j.prompt.includes('«' + o.name + '»') && j.prompt.includes('«' + p.name + '»'));
      const i = MB.CASES.indexOf(c);
      const verdict = j.model === 'yes:3b' ? 'exact' : j.model === 'good:4b' ? c[2][0] : [1, 2, 3].includes(i) ? 'similar' : c[2][0];
      send(200, { model: j.model, response: JSON.stringify({ verdict, model: 'x', colour: '', size: '', reason: 'x', confidence: 0.9 }), done: true });
    }); });
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    settings.save({ localAI: { enabled: false, url: 'http://127.0.0.1:' + s.address().port, model: 'qwen2.5:7b', models: { fast: '', strong: '', vision: '' } } });
    localai.setRemote(null); localai.resetRoles();
    const seen = [];
    const v = await MB.run({ progress: (d, t, m) => seen.push([d, t, m]) });
    const of = (n) => v.models.find((m) => m.model === n);
    const N = MB.CASES.length;
    ok(of('good:4b').right === N && of('good:4b').wrongSame === 0 && of('good:4b').wrong.length === 0, 'a model that answers all right: all right', JSON.stringify(of('good:4b')));
    ok(of('yes:3b').wrongSame === MB.CASES.filter((c) => !c[2].includes('exact')).length && of('yes:3b').right === N - of('yes:3b').wrongSame, 'a model that says «same» to everything: every wrong «same» counted apart', JSON.stringify([of('yes:3b').right, of('yes:3b').wrongSame]));
    ok(of('broken:2b').failed === N && /not supported/.test(of('broken:2b').error) && st.calls < N * 6, 'a model that does not work here: said with its error, given up after 3 questions', JSON.stringify([of('broken:2b').failed, of('broken:2b').error, st.calls]));
    ok(of('qwen2.5:7b').right === N - 2 && v.advice.model === 'good:4b' && /Αποθήκευση/.test(v.advice.text), 'two more right answers than the one in use: said, never chosen by itself', JSON.stringify([of('qwen2.5:7b').right, v.advice]));
    ok((settings.all().localAI.models || {}).strong === '' && settings.all().localAI.model === 'qwen2.5:7b', 'the settings are as they were');
    ok(seen.length > N && seen.every(([d, t]) => t === N * 4 && d <= t) && seen[seen.length - 1][0] === N * 4, 'the progress is real (question by question)');
    const A = (r, w, ms, model) => ({ model, asked: 14, answered: 14, right: r, wrongSame: w, avgMs: ms });
    ok(MB.adviceOf([A(11, 0, 3000, 'a'), A(12, 0, 1000, 'b')], 'a').model === 'a', 'one more right answer is luck: the model in use stays');
    ok(MB.adviceOf([A(11, 2, 3000, 'a'), A(11, 0, 5000, 'b')], 'a').model === 'b', 'fewer wrong «same» counts more than speed');
    ok(MB.adviceOf([A(12, 1, 3000, 'a'), A(5, 0, 1000, 'b')], 'a').model === 'a', 'a model that never says «same» because it knows nothing does not win');
    const L = MB.last(['good:4b']);
    ok(L.models.length === 4 && L.tryThese.length > 0 && L.tryThese.every((x) => /^ollama pull /.test(x.cmd)) && MB.last(['qwen3.5:4b']).tryThese.length === 0, 'kept for the screen, with what is worth trying — not what is already installed');
    const stop = await MB.run({ cancelled: () => true });
    ok(stop.cancelled && MB.last([]).models.length === 4, 'stopped in the middle: the last whole comparison stays');
    ok(require(APP + '/lib/aimodels').usage(store.read('ai-log', {})).every((u) => !/good:4b|yes:3b/.test(u.model)), 'the exam is not counted as work of the AI');
    s.close();
    localai.setRemote({ call: async () => { throw new Error('x'); }, models: async () => [], why: async () => ({ ok: false, state: 'offline', text: 'Ο υπολογιστής είναι κλειστός.' }) }); localai.resetRoles();
    ok(/κλειστός/.test(await MB.run({}).then(() => '', (e) => e.message)), 'no computer: the real reason, not «no model installed»');
    localai.setRemote(null);
    settings.save({ localAI: { enabled: true } }); localai.resetRoles();
  }
  section('Κλιμάκωση: το γρήγορο πρώτα, το δυνατό μόνο όταν αλλάζει κάτι');
  {
    const st = { asked: [], fast: { verdict: 'family', confidence: 0.6 }, strong: { verdict: 'exact', confidence: 0.9 } };
    const s2 = http.createServer((req, res) => {
      let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
        const send = (j) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
        if (req.url === '/api/tags') return send({ models: [{ name: 'qwen2.5:7b', size: 4.7e9, details: { family: 'qwen2' } }, { name: 'qwen2.5:3b', size: 1.9e9, details: { family: 'qwen2' } }] });
        const j = JSON.parse(b || '{}'); st.asked.push(j.model);
        const ans = j.model === 'qwen2.5:3b' ? st.fast : st.strong;
        send({ model: j.model, response: JSON.stringify(Object.assign({ reason: 'x' }, ans)), done: true, eval_count: 5, prompt_eval_count: 5 });
      });
    });
    await new Promise((r) => s2.listen(0, '127.0.0.1', r));
    process.env.SFK_WORKER_OLLAMA_URL = 'http://127.0.0.1:' + s2.address().port;
    const ar = require(APP + '/lib/airesearch');
    const our = { name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L ΜΑΥΡΟ', brand: 'MIL-TEC' };
    let tools = ar.forWorker(null, 'qwen2.5:7b');
    const r1 = await tools.judge(our, { name: 'Mil-Tec Assault Pack Large Black A' }, { match: 'exact' });
    ok(st.asked.join() === 'qwen2.5:3b,qwen2.5:7b' && r1.verdict === 'exact' && r1.hard && r1.first.verdict === 'family' && tools.stats.escalated === 1, 'rules said «same», the fast model doubts → the strong one decides; they disagree → a «hard» case (for Claude)', JSON.stringify([st.asked, r1]));
    st.asked.length = 0; st.fast = { verdict: 'exact', confidence: 0.92 };
    tools = ar.forWorker(null, 'qwen2.5:7b');
    const r2 = await tools.judge(our, { name: 'Mil-Tec Assault Pack Large Black B' }, { match: 'exact' });
    ok(st.asked.join() === 'qwen2.5:3b' && r2.verdict === 'exact' && r2.by === 'qwen2.5:3b', 'the fast model confirms «same» with certainty → the strong one is not asked (time saved)', JSON.stringify(st.asked));
    st.asked.length = 0; st.fast = { verdict: 'different', confidence: 0.9 };
    const r3 = await tools.judge(our, { name: 'Mil-Tec Assault Pack Small Olive C' }, { match: 'similar' });
    ok(st.asked.join() === 'qwen2.5:3b' && r3.verdict === 'different', 'a page that stays «not the same» whatever the answer: only the fast model looks', JSON.stringify(st.asked));
    st.asked.length = 0; st.fast = { verdict: 'family', confidence: 0.5 }; st.strong = null;
    const s2b = s2; void s2b;
    tools = ar.forWorker(null, 'qwen2.5:7b');
    const r4 = await tools.judge(our, { name: 'Mil-Tec Assault Pack Large Black D' }, { match: 'exact' }).catch(() => 'threw');
    ok(r4 === null, 'the strong model gives no usable answer → nothing (the fast alone never takes a «same» away)', JSON.stringify(r4));
    st.strong = { verdict: 'exact', confidence: 0.9 };
    st.asked.length = 0;
    const q = await ar.forWorker(null, 'qwen2.5:7b').queries({ name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L', brand: 'MIL-TEC', sku: '' });
    ok(st.asked[0] === 'qwen2.5:3b', 'the search phrases: the fast model first', JSON.stringify(st.asked));
    delete process.env.SFK_WORKER_OLLAMA_URL;
    s2.close();
    void q;
  }
  section('Το πρόγραμμα: ποιο μοντέλο για ποια ερώτηση (localai.modelFor)');
  {
    const st = { asked: [] };
    const s3 = http.createServer((req, res) => {
      let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
        const send = (j) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
        if (req.url === '/api/tags') return send({ models: [{ name: 'qwen2.5:7b', size: 4.7e9, details: { family: 'qwen2' } }, { name: 'qwen2.5:3b', size: 1.9e9, details: { family: 'qwen2' } }, { name: 'gemma3:4b', size: 3.3e9, details: { family: 'gemma3' } }] });
        if (req.url === '/api/show') { const m = JSON.parse(b).model; return send({ capabilities: /gemma3/.test(m) ? ['completion', 'vision'] : ['completion'] }); }
        if (req.url === '/api/version') return send({ version: '0.12.6' });
        const j = JSON.parse(b || '{}'); st.asked.push([j.model, (j.images || []).length, j.prompt === undefined]);
        send({ model: j.model, response: JSON.stringify({ same_model: 'yes', same_colour: 'no', same_shape: 'yes', matches_text: 'yes', same_product_or_kind: 'same_product', other_version: 'no', category: 'other_colour', why: 'άλλο χρώμα (λαδί)' }), done: true });
      });
    });
    await new Promise((r) => s3.listen(0, '127.0.0.1', r));
    settings.save({ localAI: { enabled: true, url: 'http://127.0.0.1:' + s3.address().port, model: 'qwen2.5:7b', models: { fast: '', strong: '', vision: '' } } });
    localai.setRemote(null); localai.resetRoles();
    ok(await localai.modelFor('queries') === 'qwen2.5:3b' && await localai.modelFor('judge') === 'qwen2.5:7b' && await localai.modelFor('photo') === 'gemma3:4b', 'search phrases → 3B · a judgment → the chosen 7B · photos → Gemma');
    const R = await localai.roles(true);
    ok(R.vision.model === 'gemma3:4b' && R.models.find((m) => m.name === 'gemma3:4b').vision === true && R.recommend.length === 0, 'the roles say what was found (Gemma sees, by Ollama\'s word)', JSON.stringify(R.models));
    settings.save({ localAI: { models: { vision: 'llava:7b' } } }); localai.resetRoles();
    let err = '';
    try { await localai.modelFor('photo'); } catch (e) { err = e.code + ' ' + e.message; }
    ok(/model_missing/.test(err) && /llava:7b/.test(err), 'a person\'s choice for a role that is not installed: an error that says it (never swapped silently)', err);
    settings.save({ localAI: { models: { vision: '' } } }); localai.resetRoles();
    // (10/12) the chat («Μίλα στο AI») asks the FAST model — before: modelFor('fast'), no kind of question → the strong 7B
    st.asked.length = 0;
    await require(APP + '/lib/assistant').say('πες μου κάτι όμορφο για τον ουρανό', 'Δοκιμή');
    ok(st.asked.length > 0 && st.asked.every((x) => x[0] === 'qwen2.5:3b'), 'the chat («Μίλα στο AI») asks the fast model (3B) — before: the strong 7B, seconds more for each answer', JSON.stringify(st.asked));
    // (10/12) the chat opened → its model loaded before the question (no prompt: nothing written), once in 2 minutes
    st.asked.length = 0; localai.resetWarm();
    const w1 = await localai.warm('chat'), w2 = await localai.warm('chat');
    ok(w1.warmed && w1.model === 'qwen2.5:3b' && w2.skipped === 'recent' && st.asked.length === 1 && st.asked[0][0] === 'qwen2.5:3b' && st.asked[0][2] === true, 'the chat opened: its model is loaded at once, before the first question — once, not at every look', JSON.stringify([w1, w2, st.asked]));
    const P = require(APP + '/lib/pause');
    P.set(true, 'Δοκιμή'); localai.resetWarm(); st.asked.length = 0;
    const w3 = await localai.warm('chat');
    const w4 = await P.as(true, () => localai.warm('chat'));
    P.set(false, 'Δοκιμή'); localai.resetWarm();
    ok(w3.skipped === 'paused' && w4.warmed && st.asked.length === 1, 'paused: nothing loaded by itself — when a person opens the chat, it is', JSON.stringify([w3, w4]));
    settings.save({ localAI: { enabled: false } }); localai.resetWarm(); st.asked.length = 0;
    const w5 = await localai.warm('chat');
    settings.save({ localAI: { enabled: true } });
    ok(w5.skipped === 'off' && !st.asked.length, 'the AI switched off: nothing is loaded');
    // the AI's eyes on one photo (pictures fetched where the AI runs: only JPEG / PNG)
    const img = http.createServer((req, res) => { if (/\.webp/.test(req.url)) { res.writeHead(200, { 'Content-Type': 'image/webp' }); return res.end(Buffer.from('RIFF0000WEBPVP8 ')); } res.writeHead(200, { 'Content-Type': 'image/jpeg' }); res.end(REAL_JPG); });
    await new Promise((r) => img.listen(0, '127.0.0.1', r));
    const IU = 'http://127.0.0.1:' + img.address().port;
    const pc = require(APP + '/lib/photocheck');
    const v = await pc.visionCompare(IU + '/ours.jpg', IU + '/theirs.jpg', { name: 'ΣΑΚΙΔΙΟ ΜΑΥΡΟ' });
    ok(v.model === 'gemma3:4b' && st.asked.slice(-1)[0][0] === 'gemma3:4b' && st.asked.slice(-1)[0][1] === 2 && v.category === 'other_colour', 'one photo next to ours: the vision role (Gemma) sees both pictures', JSON.stringify(st.asked.slice(-1)));
    const w = pc.withVision({ category: 'right', label: 'x', why: 'όνομα αρχείου' }, v);
    ok(w.category === 'maybe' && /AI είδε/.test(w.why) && w.label === pc.CATS.maybe, 'what the AI saw only adds doubt: «right» → «look at it», with the reason');
    ok(pc.withVision({ category: 'packaging', why: '' }, Object.assign({}, v, { same_colour: 'yes', category: 'right', same_product_or_kind: 'same_product' })).category === 'packaging', '…and never makes a photo better than the rules said');
    // a round over the photos waiting in Διορθώσεις (the proposals given by a stub)
    const fixes = require(APP + '/lib/fixes');
    const keepCompute = fixes.compute;
    fixes.compute = () => ({ items: [{ field: 'images', status: 'pending', site: 'sf', pid: 5, name: 'ΣΑΚΙΔΙΟ ΜΑΥΡΟ', from: [IU + '/ours.jpg'], photos: [{ u: IU + '/a.jpg', category: 'right' }, { u: IU + '/b.webp', category: 'right' }, { u: IU + '/c.jpg', category: 'other_colour' }] }] });
    const rr = await pc.visionRound(10, {});
    ok(rr.looked === 1 && rr.skipped === 1 && rr.doubt === 1 && rr.model === 'gemma3:4b', 'a round: the photo looked at, a broken WebP written as «not readable» (not asked again), the photo the rules already keep out not asked', JSON.stringify(rr));
    const again = await pc.visionRound(10, {});
    ok(again.looked === 0 && again.skipped === 0, 'each photo once per model (the next round asks nothing again)', JSON.stringify(again));
    ok(pc.visionFor('sf:5')[IU + '/a.jpg'].category === 'other_colour' && pc.visionAll()['sf:5'], 'the answer kept per product and photo (Διορθώσεις shows it)');
    fixes.compute = keepCompute;
    img.close(); s3.close();
    settings.save({ localAI: { enabled: false } }); localai.resetRoles();
  }
  section('Δύσκολες περιπτώσεις → Claude (χωρίς API)');
  {
    const E = require(APP + '/lib/aiescalate');
    const trace = { pages: [{ url: 'https://shop.example/p1', host: 'shop.example', outcome: 'same', title: 'Mil-Tec Assault Pack Large Black', facts: { sku: '14002202' }, ai: { verdict: 'exact', by: 'qwen2.5:7b', hard: true, first: { verdict: 'family', by: 'qwen2.5:3b' }, reason: 'ίδιο' } }, { url: 'https://shop.example/p2', host: 'shop.example', outcome: 'other', title: 'x', ai: { verdict: 'different' } }] };
    ok(E.fromTrace('sf:9', { name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L ΜΑΥΡΟ', brand: 'MIL-TEC' }, trace) === 1, 'only the pages where the models disagreed become cases');
    const P = E.pack(20);
    ok(P.n === 1 && /"verdict": "exact\|family\|similar\|different"/.test(P.text) && /shop\.example\/p1/.test(P.text) && !/password|token|@/.test(P.text), 'the text for Claude: the cases, the rules, the shape of the answer — nothing secret');
    const id = P.ids[0];
    const r = E.importAnswer('Ορίστε:\n```json\n[{"id":"' + id + '","verdict":"family","reason":"το Large είναι 36L αλλά άλλο χρώμα στη φωτο"},{"id":"zzz","verdict":"exact"},{"id":"' + id + '","verdict":"maybe"}]\n```', 'alex');
    ok(r.saved === 1 && r.unknown === 1 && r.bad === 1, 'Claude\'s answer pasted back: kept for the known case, an unknown id and a wrong verdict refused', JSON.stringify(r));
    const L = E.list({});
    ok(L.counts.answered === 1 && L.rows[0].claude.verdict === 'family' && L.agreement.strong.n === 1 && L.agreement.strong.same === 0 && L.agreement.fast.same === 1, 'next to each other: Claude agrees with the fast model here, not with the strong — counted', JSON.stringify(L.agreement));
    let bad = '';
    try { E.importAnswer('δεν ξέρω', ''); } catch (e) { bad = e.message; }
    ok(/JSON/.test(bad), 'an answer without JSON: said what to paste');
    ok(E.fromTrace('sf:9', { name: 'x' }, trace) === 0, 'a case Claude answered is not written again');
  }
  section('Πότε δουλεύει ο υπολογιστής: νύχτα / αδρανές / πάντα στο φουλ');
  {
    const UP = require(APP + '/lib/userpresence');
    const day = new Date(2026, 10, 30, 12, 0), nightD = new Date(2026, 10, 30, 3, 0);
    UP.setWhen({}); UP.setIdleForTest(10);
    ok(!UP.aiAllowed(day) && UP.active(day) && UP.aiAllowed(nightD) && !UP.active(nightD), 'default: someone works → AI waits; at night → everything');
    UP.setWhen({ full: true });
    ok(UP.aiAllowed(day) && !UP.active(day), '«πάντα στο φουλ»: AI and full power even while someone works on it');
    UP.setWhen({ night: false, idle: true }); UP.setIdleForTest(10);
    ok(!UP.aiAllowed(nightD) && UP.active(nightD), '«νύχτα» off: at night nothing more than by day');
    UP.setIdleForTest(400);
    ok(UP.aiAllowed(day), '«αδρανές» on: 5′ without keyboard / mouse → AI');
    UP.setWhen({ idle: false });
    ok(!UP.aiAllowed(day) && UP.aiAllowed(nightD), '«αδρανές» off: idle is not enough — only at night');
    UP.setIdleForTest(null);
    ok(!UP.aiAllowed(day), '…also when the program cannot tell (not Windows)');
    ok(JSON.stringify(UP.normWhen({ night: 0, full: 'x' })) === '{"night":true,"idle":true,"full":true}' && UP.normWhen({ night: false }).night === false, 'the switches cleaned (only real «off» turns one off)');
    UP.setWhen({}); UP.setIdleForTest(null);
    const coord = require(APP + '/lib/coord');
    ok(!/out\.vision = /.test(fs.readFileSync(path.join(APP, 'server.js'), 'utf8')), 'the roles screen: the switch «AI looks at photos» never overwrites the role «Όραση» (found on the phone check)');
    ok(typeof coord.setWhen === 'function', 'the switches are kept per computer (coord.setWhen)');
    const wsrc = fs.readFileSync(path.join(APP, 'worker.js'), 'utf8');
    ok(/presence\.setWhen\(h\.when\)/.test(wsrc) && /getWhen\(\)\.full \? 'boost'/.test(wsrc), 'the computer takes them every 15″; «always full» = the strongest profile');
  }

  section('(2/12) Ταχύτητα και μνήμη του AI: δύο-δύο, ίδια ερώτηση μία φορά, ξαναδιάβασμα χωρίς ερώτηση');
  {
    const AP = require(APP + '/lib/aipool');
    let live = 0, peak = 0;
    const t0 = Date.now();
    const res = await AP.pool([1, 2, 3, 4, 5, 6], async (x) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 60)); live--; return x * 2; }, { parallel: 2 });
    ok(peak === 2 && res.join() === '2,4,6,8,10,12' && Date.now() - t0 < 330, 'δύο ερωτήσεις ταυτόχρονα, οι απαντήσεις στη σειρά τους (6 × 60 ms σε ~180 ms)', `${peak} ${Date.now() - t0}`);
    let started = 0;
    await AP.pool([1, 2, 3, 4, 5], async (x) => { started++; if (x === 2) throw Object.assign(new Error('AI κάτω'), { fatal: true }); await new Promise((r) => setTimeout(r, 20)); }, { parallel: 2 });
    ok(started <= 3, 'σφάλμα «το AI δεν απαντά»: καμία νέα ερώτηση δεν ξεκινά', String(started));
    let stops = 0;
    await AP.pool([1, 2, 3, 4], async () => { stops++; }, { parallel: 1, stop: () => stops >= 2 });
    ok(stops === 2, 'σταματά όταν πρέπει (π.χ. ο χρήστης δουλεύει στο PC)');
    const sh = AP.sharer(); let asked = 0;
    const q = () => sh.ask('ίδιο κείμενο', async () => { asked++; return { data: 1 }; });
    await Promise.all([q(), q(), q()]);
    ok(asked === 1 && sh.shared === 2, 'η ίδια ερώτηση σε μία παρτίδα ρωτιέται ΜΙΑ φορά', `${asked} ${sh.shared}`);
    const m = AP.meta('review', { model: 'qwen2.5:3b', text: '{"consistent": true,   "why": "οκ"}', ms: 900 }, 2);
    ok(m.role === 'fast' && m.model === 'qwen2.5:3b' && m.v === 2 && m.raw === '{"consistent": true, "why": "οκ"}', 'κάθε απάντηση κρατά ρόλο, μοντέλο, έκδοση ανάγνωσης και το κείμενό της', JSON.stringify(m));
    const SH = require(APP + '/lib/aishift');
    const store = require(APP + '/lib/store');
    store.write(SH.REVIEW, { items: { 'x:1': { hash: 'a', ok: false, raw: '{"answer": "Όχι, δεν υπάρχει αντίφαση"}', model: 'qwen2.5:3b', at: '2026-12-01T00:00:00Z' }, 'x:2': { hash: 'b', ok: false, model: 'm', at: '2026-12-01T00:00:00Z' } } });
    const n = SH.rereadReviews();
    const it = store.read(SH.REVIEW).items;
    ok(n === 1 && it['x:1'].ok === true && it['x:1'].v === 2 && !(it['x:2'].v >= 2), 'παλιά απάντηση με το κείμενό της: ξαναδιαβάζεται σωστά ΧΩΡΙΣ νέα ερώτηση· χωρίς κείμενο → θα ξαναρωτηθεί', JSON.stringify(it));
    const mem = AP.memory();
    const rv = mem.areas.find((a) => a.id === 'review');
    ok(rv && rv.n === 2 && rv.raw === 1 && rv.used === 1 && rv.by[0].roleLabel && mem.saved >= 1 && /απαντήσεις του AI φυλαγμένες/.test(mem.text), '«Τι κρατά το AI»: πόσες, ποιος ρόλος/μοντέλο, πόσες σε χρήση, πόσες ερωτήσεις γλιτώθηκαν', JSON.stringify(rv));
    store.write(SH.REVIEW, { items: {} });
    // the research waits for the same Ollama → the AI's batch steps aside before its next question
    let researchWaits = true; setTimeout(() => { researchWaits = false; }, 120);
    AP.setYield(() => researchWaits);
    const tY = Date.now(); const order = [];
    await AP.pool([1, 2], async (x) => { order.push([x, Date.now() - tY]); }, { parallel: 1 });
    AP.setYield(null);
    ok(order[0][1] >= 100, 'η έρευνα περιμένει το ίδιο Ollama: η παρτίδα του AI κάνει στην άκρη πριν την επόμενη ερώτηση', JSON.stringify(order));
    const wsrc2 = fs.readFileSync(path.join(APP, 'worker.js'), 'utf8');
    ok(!/spawn\(exe, \['serve'\], \{ detached: true/.test(wsrc2) && /ollama app\.exe/.test(wsrc2) && /3 \* 60000\) return \{ wait: 'boot' \}/.test(wsrc2), 'Ollama: ΟΧΙ «serve» αποκομμένο (ένα μαύρο παράθυρο σε κάθε φόρτωμα μοντέλου) — η εφαρμογή του Ollama, και 3′ αναμονή στο άνοιγμα του PC');
    ok(/batteryAt < 5 \* 60000/.test(wsrc2), 'μπαταρία: ένα PowerShell κάθε 5′ (όχι κάθε λεπτό)');
    // (2/12 «ανοίγω τα Windows και πετάγονται τουλάχιστον 10 CMD») runners without a shared console, update without processes
    ok(/stdio: \['ignore', 'pipe', 'pipe', 'ipc'\], windowsHide: true/.test(wsrc2) && !/'inherit', 'inherit', 'ipc'/.test(wsrc2), 'οι εργάτες: η έξοδός τους από σωλήνα (κανένα δικό τους παράθυρο), όχι κοινή κονσόλα');
    const SU = require(APP + '/lib/selfupdate');
    const badF = path.join(tmp, 'bad.js'); fs.writeFileSync(badF, 'const x = ;');
    ok(SU.syntaxError(path.join(APP, 'worker.js')) === '' && /Unexpected/.test(SU.syntaxError(badF)) && !/spawnSync\(o\.nodeExe/.test(fs.readFileSync(path.join(APP, 'lib/selfupdate.js'), 'utf8')), 'ενημέρωση: ο έλεγχος κάθε αρχείου μέσα στο πρόγραμμα (πριν: ένα «node --check» = ένα παράθυρο ανά αρχείο)');
    const ip = fs.readFileSync(path.join(APP, 'lib/imageprep.js'), 'utf8');
    ok(/WIN_PS = /.test(ip) && (ip.match(/spawn\('powershell\.exe'/g) || []).length === 1 && !/execFile\('powershell'/.test(ip), 'φωτογραφίες AVIF/HEIC: ΕΝΑ PowerShell που μένει ανοιχτό για όλες (πριν: ένα ανά φωτογραφία = ένα παράθυρο)');
    ok(/batteryNone = true/.test(wsrc2), 'υπολογιστής χωρίς μπαταρία: ρωτιέται μία φορά, ποτέ ξανά');
    const ssrc = fs.readFileSync(path.join(APP, 'server.js'), 'utf8');
    ok(/process\.env\.SFK_LOCAL === '1'[\s\S]{0,200}const pickAI[\s\S]{0,400}localai\.setRemote\(null\)[\s\S]{0,200}localai\.setRemote\(remoteAI\)/.test(ssrc), 'πρόγραμμα στον ίδιο υπολογιστή με το Ollama: οι ερωτήσεις του AI κατευθείαν (όχι μία εργασία ουράς η καθεμία) — αλλιώς όπως πριν');
    ok(/j\.type !== 'ai\.call'\)/.test(ssrc), 'οι ερωτήσεις του AI δεν γεμίζουν τη λίστα εργασιών (φαίνονται στη γραμμή «AI»)');
    ok(/stdio: \['ignore', 'pipe', 'pipe'\], windowsHide: true/.test(fs.readFileSync(path.join(APP, 'lib/searxng.js'), 'utf8')), 'SearXNG: η έξοδος στο αρχείο μέσω σωλήνα (όχι κοινό αρχείο που δίνει παράθυρο)');
  }

  ol.srv.close();
  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
