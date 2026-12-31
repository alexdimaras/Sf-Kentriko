'use strict';
// The kinds of work the shared queue (lib/coord.js) hands out. Each one runs the SAME code on a shop's computer
// (app/worker.js) or, when no computer can, in the cloud: `run(payload, api, io)` gets what it needs through `io`
// (over the internet on a computer, directly in the cloud), and the cloud alone takes the result in (`apply`).
const zlib = require('zlib');
const store = require('./store');
const coord = require('./coord');
const U = require('./util');

const KEY_RE = /^(sf|st):\d+$/;

/** In the cloud: the pack and the competitor catalogs are right here. */
const localIO = {
  local: true,
  async pack() { const r = require('./research'); return r.readPack((await r.matchPack()).gz); },
  async prev() { return null; }, // the catalog is already in this program's store
};

function register() {
  registerCodes();
  registerAI();
  // ---- the price research for ONE competitor: read its catalog (or part of its site map), compare with ours ----
  coord.register('market.shop', {
    label: 'Έρευνα τιμών σε ένα κατάστημα',
    // a shop's computer: room to spare; the cloud: one shop at a time measured at ~450 MB in all (test/perf: the whole
    // research of 10 shops on a 512 MB machine peaked at 452 MB) — it takes it only with that much memory
    needs: { ramMB: 1500 },
    cloudRamMB: 450,
    cloudOk: true,
    maxAttempts: 3,
    async run(payload, api, io0) {
      const io = io0 || localIO;
      const research = require('./research');
      const compcat = require('./compcat');
      const comp = payload.comp;
      api.progress(0, 0, `${comp.name}: τα δικά μας προϊόντα…`);
      const pack = await io.pack();
      if (!io.local) {
        // the catalog as the cloud keeps it (incremental reading needs it; site-map shops know which pages they read)
        // what THIS computer already read of the shop (kept every 20″, also through an update / restart) is joined with
        // the program's copy — never written over (1/12: 344/2.500 lost at every push)
        const prev = await io.prev(comp.id);
        const mine = store.read('comp-' + comp.id, null);
        const both = compcat.mergeStaged(mine, prev);
        if (both && both !== mine) store.write('comp-' + comp.id, both);
        if (mine && both && both.merged) api.progress(0, 0, `${comp.name}: συνεχίζει από εκεί που έμεινε (${Object.keys(both.pages || {}).length} σελίδες ήδη διαβασμένες)…`);
      }
      // (1/12 «21 από 35 διαβάστηκαν ολόκληροι — tacticalshop μένουν 4.386 από 4.905…») 300 pages / 6′ a day was the
      // cloud's measure; a shop's computer reads the whole catalog over a few days at most: 2.500 pages / 45′ per shop and
      // run, at the shop's own polite pace (one page every ≥1,2″, never faster) — the cloud keeps the small measure
      const local = !api.cloud;
      const extra = { budget: local ? Math.max(Number(payload.budget) || 300, Number(process.env.SFK_SHOP_PAGES) || 2500) : payload.budget || 300, maxMs: local ? (Number(process.env.SFK_SHOP_MINUTES) || 45) * 60000 : 6 * 60000, want: comp.kind === 'sitemap' ? await research.wantedFromPack(pack) : null };
      let total = 0, done = 0;
      const prog = { note: (t) => api.progress(done, total, `${comp.name}: ${t}`), addTotal: (n) => { total += n; api.progress(done, total, `${comp.name}: κατάλογος…`); }, add: (n) => { done += n; api.progress(done, total, `${comp.name}: ${done.toLocaleString('el-GR')}/${total.toLocaleString('el-GR')}`); } };
      let read = null;
      if (!payload.skipDownload) read = await compcat.syncOne(comp, Object.assign({ prog, cancelled: api.cancelled, signal: api.signal, full: false }, extra));
      if (api.cancelled()) throw Object.assign(new Error('Σταμάτησε.'), { cancelled: true });
      const cmp = await research.compareShop(pack, comp, api);
      const out = { catAt: cmp.catAt, offers: cmp.offers, read };
      if (!io.local) out.catalogGz = zlib.gzipSync(Buffer.from(JSON.stringify(compcat.load(comp.id)))).toString('base64');
      return out;
    },
    async apply(job, result) {
      const comp = job.payload.comp;
      const r = result || {};
      if (r.catalogGz) {
        // at most 64 MB once opened (a shop's catalog is a few MB): a result that would open bigger is refused
        let raw;
        try { raw = zlib.gunzipSync(Buffer.from(String(r.catalogGz), 'base64'), { maxOutputLength: 64 * 1024 * 1024 }); } catch (e) { throw new Error('Ο κατάλογος του αποτελέσματος είναι πολύ μεγάλος ή χαλασμένος.'); }
        const cat = JSON.parse(raw.toString('utf8'));
        if (!cat || !Array.isArray(cat.products) || cat.products.length > 200000) throw new Error('Λάθος κατάλογος.');
        if (!cat || !Array.isArray(cat.products)) throw new Error('Λάθος κατάλογος.');
        // (2/12 optics-trade) joined with what is kept — a job that started earlier and ends later never writes its older
        // reading over pages another run read meanwhile (each page: the newer reading wins)
        store.forget('comp-' + comp.id);
        const keptCat = store.read('comp-' + comp.id, null);
        store.write('comp-' + comp.id, require('./compcat').mergeStaged(keptCat, cat) || cat);
        store.forget('comp-' + comp.id);
      }
      // only offers for our products, from this competitor (a result never writes anything else)
      const offers = {};
      for (const [k, o] of Object.entries(r.offers || {})) {
        if (!KEY_RE.test(k) || !o || typeof o !== 'object' || !(Number(o.price) > 0)) continue;
        offers[k] = Object.assign({}, o, { competitorId: comp.id, shop: comp.name, price: U.r2(Number(o.price)) });
      }
      const m = await require('./research').mergeShop(comp.id, String(r.catAt || ''), offers);
      return { offers: Object.keys(offers).length, products: m.touched, changes: m.changes, read: r.read || null };
    },
    // (2/12: «σταματάει στον έλεγχο τιμών» — trazeras.gr: 179 αποτυχίες) a shop that blocks the reading (Cloudflare) was
    // put aside only by the DAILY research: the catalog's «συνέχεια» asked it again every 10′, 3 tries each, for ever,
    // holding the computer. Now every way it fails puts it aside (1 → 2 → 4 → 7 days); a success brings it back.
    async after(j) {
      const id = j && j.payload && j.payload.comp && j.payload.comp.id;
      if (!id) return;
      const research = require('./research');
      if (j.status === 'failed') research.shopFailed(String(id), j.error || '');
      else if (j.status === 'completed') research.shopOk(String(id));
    },
  });
}

function registerAI() {
  // ---- the free AI (Ollama) of a shop's computer, for the program in the cloud: one question, one answer ----
  // ---- the internet research measured for real on a computer (Σύστημα → «Μέτρηση έρευνας»): its result comes back ----
  coord.register('research.measure', {
    label: 'Μέτρηση της έρευνας internet',
    needs: { ramMB: 500 },
    // a computer of the shop does it (its own network, its own engines); with none of the current version on, the cloud
    // does it (its network reaches the engines too — slower, and it says so in the result)
    cloudOk: true,
    cloudRamMB: 250,
    maxAttempts: 2,
    canTake(w) { return String((w.caps && w.caps.rev) || '') >= '2026-11-23c'; },
    async run(payload, api, io0) {
      let apis; try { apis = api.cloud ? require('./searchkeys').config() : (io0 && io0.searchKeys ? await io0.searchKeys() : undefined); } catch (_) { apis = undefined; }
      const r = await require('./measure').run(payload && payload.n, { apis, progress: (d, t, msg) => api.progress(d, t, msg), cancelled: api.cancelled, log: (t) => api.log && api.log(t) });
      return { summary: r.summary, stats: Object.assign({}, r.stats, { rows: r.stats.rows.slice(0, 100) }) };
    },
    apply(job, result) {
      const r = result || {};
      const st = r.stats && typeof r.stats === 'object' ? r.stats : {};
      const num = (v) => Math.max(0, Math.round(Number(v) || 0));
      const out = { at: new Date().toISOString(), worker: job.workerId === 'cloud' ? 'cloud' : String(job.workerName || '').slice(0, 60), summary: String(r.summary || '').slice(0, 600),
        stats: { products: num(st.products), found: num(st.found), sku: num(st.sku), ean: num(st.ean), price: num(st.price), images: num(st.images), family: num(st.family), wrongColour: num(st.wrongColour), ms: num(st.ms),
          statuses: Object.fromEntries(Object.entries(st.statuses || {}).slice(0, 20).map(([k, v]) => [String(k).slice(0, 20), num(v)])),
          engines: Object.fromEntries(Object.entries(st.engines || {}).slice(0, 10).map(([k, v]) => [String(k).slice(0, 20), { ok: num(v && v.ok), failed: num(v && v.failed), blocked: num(v && v.blocked), results: num(v && v.results), odd: num(v && v.odd) }])),
          rows: (Array.isArray(st.rows) ? st.rows : []).slice(0, 100).map((x) => ({ name: String(x.name || '').slice(0, 100), status: String(x.status || '').slice(0, 20), queries: num(x.queries), found: (Array.isArray(x.found) ? x.found : []).slice(0, 8).map((h) => String(h).slice(0, 80)), family: num(x.family) })) } };
      store.write('research-measure', out);
      try { require('./events').record({ severity: 'info', service: 'search', code: 'SEARCH_QUALITY', message: (out.worker ? out.worker + ': ' : '') + out.summary }); } catch (_) { /* fine */ }
      return { summary: out.summary };
    },
  });

  coord.register('ai.call', {
    label: 'Τοπικό AI (Ollama)',
    needs: { ramMB: 4000 },
    cloudOk: false,
    maxAttempts: 1,
    // only a computer that has the model asked for (and the one asked for, when the cloud names it)
    canTake(w, j) {
      const p = j.payload || {};
      if (p.worker && p.worker !== w.id) return false;
      if (p.model && Array.isArray(w.caps.ollama) && w.caps.ollama.length && !w.caps.ollama.includes(p.model)) return false;
      return true;
    },
    async run(payload, api) {
      const localai = require('./localai');
      const path = payload.path === '/api/tags' ? '/api/tags' : payload.path === '/api/generate' ? '/api/generate' : payload.path === '/api/show' ? '/api/show' : null;
      if (!path) throw new Error('Άγνωστη ερώτηση προς το AI.');
      api.progress(0, 1, path === '/api/tags' ? 'Έλεγχος του Ollama…' : 'Το AI του υπολογιστή γράφει…');
      // the same address the worker checks every minute (worker.json «ollamaUrl», else SFK_OLLAMA_URL, else 127.0.0.1)
      const base = localai.resolveUrl(process.env.SFK_WORKER_OLLAMA_URL || '');
      const b = payload.body || {};
      // structured output (Ollama «format»: 'json' or a JSON Schema) and a system text travel too (they used to be dropped)
      const fmt = b.format === 'json' ? 'json' : b.format && typeof b.format === 'object' && JSON.stringify(b.format).length < 8000 ? b.format : undefined;
      const body = path === '/api/generate' ? Object.assign({ model: String(b.model || ''), prompt: String(b.prompt || '').slice(0, 60000), stream: false, keep_alive: b.keep_alive || '15m', options: b.options && typeof b.options === 'object' ? b.options : {} }, fmt ? { format: fmt } : {}, b.system ? { system: String(b.system).slice(0, 4000) } : {}, b.think === false ? { think: false } : {}) : null;
      const t0 = Date.now();
      let j, imgMeta = null;
      // (a question with pictures: the computer fetches them itself — only public addresses, JPEG / PNG)
      let send = path === '/api/show' ? { model: String(b.model || '').slice(0, 200) } : body;
      // (1/12) a small picture sent as it is (the diagnosis of a model that gives nothing): at most 2, ≤ 300 KB each
      if (path === '/api/generate' && Array.isArray(b.images) && b.images.length) send = Object.assign({}, send, { images: b.images.slice(0, 2).map(String).filter((x) => x.length < 400000 && /^[A-Za-z0-9+/=]+$/.test(x)) });
      if (path === '/api/generate' && Array.isArray(b.imageUrls) && b.imageUrls.length) {
        // (1/12: 184 «failed» AI jobs = photos gone from a shop, 404) a photo that cannot be read is an ANSWER about the
        // photo (gone / broken / not an image), not a failure of the AI: handed back as such, the job ends normally
        try { send = await localai.withImages(Object.assign({}, body, { imageUrls: b.imageUrls.slice(0, 4).map(String) }, Number(b.imageSide) >= 256 && Number(b.imageSide) <= 1344 ? { imageSide: Number(b.imageSide) } : {})); imgMeta = send.imgMeta || null; } catch (e) { if (e && /^image_/.test(String(e.code || ''))) return { imageError: { code: e.code, message: String(e.message || '').slice(0, 300), index: Number.isInteger(e.imageIndex) ? e.imageIndex : null, url: String(e.imageUrl || '').slice(0, 500) } }; throw Object.assign(new Error(e.message), { fatal: true }); }
      }
      try { j = await localai.ollamaFetch(base, path, send, { timeout: path === '/api/tags' || path === '/api/show' ? 15000 : Number(payload.timeout) || 300000, signal: api.signal }); } catch (e) {
        // (1/12: 182 «failed» jobs) the model repeating itself is an unclear ANSWER: handed back as such, the job ends normally
        if (e && e.code === 'repeat') return { modelError: { code: 'repeat', message: String(e.message || '').slice(0, 300) } };
        // the reason travels to the cloud as it is (missing model, memory, Ollama closed…)
        throw Object.assign(new Error(e.message), { fatal: true, cancelled: !!e.cancelled });
      }
      if (path === '/api/show') return { capabilities: Array.isArray(j.capabilities) ? j.capabilities.map(String).slice(0, 10) : null, families: j.details && Array.isArray(j.details.families) ? j.details.families.map(String).slice(0, 10) : [] };
      if (path === '/api/tags') return { models: (j.models || []).map((x) => ({ name: x.name, size: x.size || 0, details: x.details ? { family: x.details.family || '', families: x.details.families || [], parameter_size: x.details.parameter_size || '' } : {} })) };
      return { ...(imgMeta ? { imgMeta } : {}), response: String(j.response || ''), model: String(j.model || body.model), eval_count: Number(j.eval_count) || 0, prompt_eval_count: Number(j.prompt_eval_count) || 0, done_reason: String(j.done_reason || ''), ms: Date.now() - t0,
        // Ollama's own times (nanoseconds): loading the model, reading the question, writing the answer, in all
        load_duration: Number(j.load_duration) || 0, prompt_eval_duration: Number(j.prompt_eval_duration) || 0, eval_duration: Number(j.eval_duration) || 0, total_duration: Number(j.total_duration) || 0 };
    },
    async apply(job, result) {
      const r = result || {};
      // (2/12: the cause of a failed picture / a stuck model came back from the computer and was dropped HERE — what was
      // left looked like an EMPTY answer: «το μοντέλο δεν έδωσε απάντηση» for a photo that was simply gone (404))
      const str = (v, n) => String(v == null ? '' : v).slice(0, n);
      if (r.imageError && typeof r.imageError === 'object') return { imageError: { code: /^image_[a-z_]{2,20}$/.test(String(r.imageError.code || '')) ? r.imageError.code : 'image_download', message: str(r.imageError.message, 300), index: Number.isInteger(r.imageError.index) ? r.imageError.index : null, url: /^https?:\/\//.test(String(r.imageError.url || '')) ? str(r.imageError.url, 500) : '' } };
      if (r.modelError && typeof r.modelError === 'object') return { modelError: { code: r.modelError.code === 'repeat' ? 'repeat' : 'model', message: str(r.modelError.message, 300) } };
      if (r.models) return { models: r.models.slice(0, 50).map((x) => ({ name: String(x.name || '').slice(0, 100), size: Number(x.size) || 0, details: { family: String((x.details || {}).family || '').slice(0, 40), families: ((x.details || {}).families || []).slice(0, 6).map((f) => String(f).slice(0, 40)), parameter_size: String((x.details || {}).parameter_size || '').slice(0, 20) } })) };
      const im = r.imgMeta && typeof r.imgMeta === 'object' ? { imgMeta: { prepared: Number(r.imgMeta.prepared) || 0, passed: Number(r.imgMeta.passed) || 0, converted: Number(r.imgMeta.converted) || 0, cached: Number(r.imgMeta.cached) || 0, failed: Number(r.imgMeta.failed) || 0, byType: r.imgMeta.byType && typeof r.imgMeta.byType === 'object' ? r.imgMeta.byType : {} } } : {};
      return { ...im, response: String(r.response || '').slice(0, 40000), model: String(r.model || '').slice(0, 100), eval_count: Number(r.eval_count) || 0, prompt_eval_count: Number(r.prompt_eval_count) || 0, done_reason: String(r.done_reason || '').slice(0, 20), ms: Number(r.ms) || 0,
        load_duration: Number(r.load_duration) || 0, prompt_eval_duration: Number(r.prompt_eval_duration) || 0, eval_duration: Number(r.eval_duration) || 0, total_duration: Number(r.total_duration) || 0 };
    },
  });
}

/** (8/12) The decision of the matching on a page, as a worker sent it: only known values, bounded. */
function cleanDecided(d) {
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const one = (v, ok) => (ok.includes(v) ? v : '');
  const cp = d.codeProof && typeof d.codeProof === 'object' ? { code: str(d.codeProof.code, 60), kind: one(d.codeProof.kind, ['source', 'maker', 'maker-model', 'model-base', 'ean']), from: str(d.codeProof.from, 110), where: str(d.codeProof.where, 30) } : null;
  const SRC = ['ean', 'variant-sku', 'code', 'market', 'variant-select', 'colour', 'version', 'ai', 'conflict', 'supplier-list'];
  const CONFLICT = ['ean-brand', 'sku-brand', 'brand-field', 'ean-variant', 'code-variant'];
  const sel = d.selected && typeof d.selected === 'object' ? { colour: str(d.selected.colour, 40), size: str(d.selected.size, 20), sku: str(d.selected.sku, 60), ean: String(d.selected.ean || '').replace(/\D/g, '').slice(0, 14) } : null;
  return { match: one(d.match, ['exact', 'family', 'similar', 'none']), model: one(d.model, ['same', 'different', 'unknown']), variant: one(d.variant, ['same', 'different', 'unknown']),
    package: one(d.package, ['same', 'standard', 'extra', 'different', 'unknown']), ...(one(d.size, ['same', 'different', 'unknown']) ? { size: d.size } : {}), why: str(d.why, 200), ...(cp ? { codeProof: cp } : {}),
    ...(SRC.includes(d.source) ? { source: d.source, sourceLabel: str(d.sourceLabel, 80), steps: (Array.isArray(d.steps) ? d.steps : []).filter((x) => SRC.includes(x)).slice(0, 6) } : {}),
    ...(CONFLICT.includes(d.conflict) ? { conflict: d.conflict } : {}), ...(sel ? { selected: sel } : Number(d.candidates) > 1 ? { candidates: Math.min(999, Math.floor(Number(d.candidates))) } : {}) };
}
/** A research result as the cloud keeps it: only known fields, bounded (a computer's answer is never trusted as it is). */
function cleanResearch(r) {
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const url = (v) => (/^https?:\/\//.test(String(v || '')) ? String(v).slice(0, 500) : '');
  const num = (v) => (Number(v) > 0 ? U.r2(Number(v)) : 0);
  const avail = (v) => (['in', 'out'].includes(v) ? v : 'unknown');
  const CLS = ['competitor', 'supplier', 'official', 'maker', 'marketplace', 'irrelevant', 'shop', 'own', 'compare'];
  const cls = (v) => (CLS.includes(v) ? v : '');
  const at = (v) => (/^\d{4}-\d\d-\d\dT/.test(String(v || '')) ? str(v, 30) : U.nowIso());
  const out = { rv: require('./codefind').RESEARCH_VERSION, read: Number(r.read) || 0, hits: r.hits.slice(0, 20).filter((h) => h && typeof h === 'object').map((h) => ({
    host: str(h.host, 100), url: url(h.url), name: str(h.name, 200), brand: str(h.brand, 60), code: str(h.code, 60), sku: str(h.sku, 60), mpn: str(h.mpn, 60),
    ean: String(h.ean || '').replace(/\D/g, '').slice(0, 14), price: num(h.price), regular: num(h.regular),
    currency: str(h.currency, 5).toUpperCase(), avail: avail(h.avail), priceKind: ['single', 'from', 'other-colour'].includes(h.priceKind) ? h.priceKind : 'single',
    img: url(h.img), images: (Array.isArray(h.images) ? h.images : []).map(url).filter(Boolean).slice(0, 4), imgHow: ['variant', 'page', 'filename', 'none', 'supplier-list'].includes(h.imgHow) ? h.imgHow : '',
    how: ['code', 'ean'].includes(h.how) ? h.how : 'words', match: h.match === 'code' ? 'code' : 'exact', cls: cls(h.cls), at: at(h.at), proof: str(h.proof, 200),
    variants: (Array.isArray(h.variants) ? h.variants : []).slice(0, 30).map((v) => ({ colour: str(v.colour, 40), size: str(v.size, 20), sku: str(v.sku, 60), ean: String(v.ean || '').replace(/\D/g, '').slice(0, 14) })),
    colours: (Array.isArray(h.colours) ? h.colours : []).slice(0, 12).map((c) => str(c, 40)).filter(Boolean),
    // (8/12) what the matching read on the page (for «Γιατί;»): kept only from a worker that sends it
    ...(/^(maker|shop:[a-z0-9.-]{1,100})$/.test(String(h.codeFrom || '')) ? { codeFrom: String(h.codeFrom), pageSku: str(h.pageSku, 60), mEan: String(h.mEan || '').replace(/\D/g, '').slice(0, 14), desc: str(h.desc, 1500) } : {}),
    ...(h.rawMatch && typeof h.rawMatch === 'object' ? { rawMatch: cleanDecided(h.rawMatch) } : {}),
    ...(h.finalDecision && typeof h.finalDecision === 'object' ? { finalDecision: cleanDecided(h.finalDecision) } : {}),
    // (8/12) every variant of their page (≤30) and the code / EAN of the variant the research selected (≠ pageSku)
    ...(Array.isArray(h.pageVariants) ? { pageVariants: h.pageVariants.slice(0, 30).filter((v) => v && typeof v === 'object').map((v) => ({ colour: str(v.colour, 40), size: str(v.size, 20), sku: str(v.sku, 60), ean: String(v.ean || '').replace(/\D/g, '').slice(0, 14), ...(v.sel === true ? { sel: true } : v.cand === true ? { cand: true } : {}) })), selSku: str(h.selSku, 60), selEan: String(h.selEan || '').replace(/\D/g, '').slice(0, 14) } : {}),
    // (1/12 audit) who answered, whether the two models disagreed («hard» → the list for Claude), what the fast one said
    ...(h.ai && typeof h.ai === 'object' ? { ai: { verdict: str(h.ai.verdict, 12), reason: str(h.ai.reason, 160), by: str(h.ai.by, 60), hard: !!h.ai.hard, conflict: str(h.ai.conflict, 20), first: h.ai.first && typeof h.ai.first === 'object' ? { verdict: str(h.ai.first.verdict, 12), by: str(h.ai.first.by, 60) } : null } } : {}),
  })).filter((h) => h.host) };
  // what happened (a result from an older worker has none: it is kept as before)
  const ST = ['complete', 'partial', 'family_only', 'not_found', 'no_results', 'pages_failed', 'search_failed', 'blocked', 'cancelled', 'error', 'coverage_limited'];
  if (ST.includes(r.status)) {
    out.status = r.status;
    out.queries = Number(r.queries) || 0;
    out.stop = str(r.stop, 10);
    if (r.status === 'blocked' && Number(r.opensIn) > 0) out.opensIn = Math.min(6 * 36e5, Math.round(Number(r.opensIn))); // (31/12, B225) when an engine opens again
    out.needsLeft = (Array.isArray(r.needsLeft) ? r.needsLeft : []).filter((x) => ['sku', 'ean', 'images', 'brand', 'price'].includes(x));
    if (r.sum && typeof r.sum === 'object') {
      // (3/12) a summary over the size is kept without its detail — it was cut in the middle of the JSON, and the cut text
      // could not be read back (the product's whole answer lost)
      const j = JSON.stringify(r.sum, (k, v) => (typeof v === 'string' ? v.slice(0, 40) : v));
      out.sum = j.length <= 3000 ? JSON.parse(j) : Object.fromEntries(Object.entries(JSON.parse(j)).filter(([k, v]) => typeof v === 'number' || k === 'time'));
    }
    out.family = (Array.isArray(r.family) ? r.family : []).slice(0, 20).filter((x) => x && typeof x === 'object').map((x) => ({ host: str(x.host, 100), url: url(x.url), name: str(x.name, 200), colour: str(x.colour, 60), sku: str(x.sku, 60), ean: String(x.ean || '').replace(/\D/g, '').slice(0, 14), price: num(x.price), avail: avail(x.avail), img: url(x.img), cls: cls(x.cls), at: at(x.at),
      variants: (Array.isArray(x.variants) ? x.variants : []).slice(0, 8).map((v) => ({ colour: str(v.colour, 40), size: str(v.size, 20), sku: str(v.sku, 60), ean: String(v.ean || '').replace(/\D/g, '').slice(0, 14), price: num(v.price), avail: avail(v.avail), img: url(v.img) })) })).filter((x) => x.host && x.url);
    if (r.aiq && Array.isArray(r.aiq.list)) out.aiq = { at: at(r.aiq.at), list: r.aiq.list.slice(0, 6).map((q) => str(q, 120)).filter(Boolean), model: str(r.aiq.model, 60) };
    const t = r.trace && typeof r.trace === 'object' ? r.trace : null;
    if (t) out.trace = { at: str(t.at, 30), error: str(t.error, 200), mode: t.mode === 'full' ? 'full' : 'auto', stop: str(t.stop, 10),
      queries: (Array.isArray(t.queries) ? t.queries : []).slice(0, 40).map((q) => ({ q: str(q.q, 160), why: str(q.why, 12), n: Number(q.n) || 0, error: str(q.error, 140), engines: Array.isArray(q.engines) ? q.engines.slice(0, 8).map((e) => ({ id: str(e.id, 10), state: str(e.state, 10), n: Number(e.n) || 0, error: str(e.error, 120) })) : null })),
      results: (Array.isArray(t.results) ? t.results : []).slice(0, 400).map((x) => ({ q: Number(x.q) || 0, url: url(x.url).slice(0, 300), host: str(x.host, 100), title: str(x.title, 120), snippet: str(x.snippet, 200), engine: str(x.engine, 10), rank: Number.isFinite(x.rank) ? x.rank : null, cls: cls(x.cls), open: str(x.open, 30), at: at(x.at) })),
      pages: (Array.isArray(t.pages) ? t.pages : []).slice(0, 200).map((x) => ({ url: url(x.url).slice(0, 300), host: str(x.host, 100), q: Number(x.q) || 0, cls: cls(x.cls), outcome: str(x.outcome, 16), why: str(x.why, 160), ...(x.code ? { code: str(x.code, 20) } : {}), at: at(x.at), title: str(x.title, 120),
        ...(x.facts && typeof x.facts === 'object' ? { facts: { title: str(x.facts.title, 120), sku: str(x.facts.sku, 60), ean: String(x.facts.ean || '').replace(/\D/g, '').slice(0, 14), price: num(x.facts.price), avail: avail(x.facts.avail), colour: str(x.facts.colour, 40) } } : {}),
        ...(x.imgs != null ? { imgs: Number(x.imgs) || 0, imgHow: str(x.imgHow, 10) } : {}),
        ...(x.rawMatch && typeof x.rawMatch === 'object' ? { rawMatch: cleanDecided(x.rawMatch) } : {}),
        ...(x.finalDecision && typeof x.finalDecision === 'object' ? { finalDecision: cleanDecided(x.finalDecision) } : {}),
        ...(x.ai && typeof x.ai === 'object' ? { ai: { verdict: str(x.ai.verdict, 12), reason: str(x.ai.reason, 160), confidence: Number(x.ai.confidence) || 0, by: str(x.ai.by, 60), hard: !!x.ai.hard, conflict: str(x.ai.conflict, 20), first: x.ai.first && typeof x.ai.first === 'object' ? { verdict: str(x.ai.first.verdict, 12), by: str(x.ai.first.by, 60) } : null } } : {}) })),
      domains: (Array.isArray(t.domains) ? t.domains : []).slice(0, 120).map((d) => ({ host: str(d.host, 100), cls: cls(d.cls) })).filter((d) => d.host),
      ms: Number(t.ms) || 0,
      ...(t.coverage && typeof t.coverage === 'object' ? { coverage: { level: ['adequate', 'limited', 'unknown'].includes(t.coverage.level) ? t.coverage.level : 'unknown', ok: (Array.isArray(t.coverage.ok) ? t.coverage.ok : []).slice(0, 8).map((x) => str(x, 12)), failed: (Array.isArray(t.coverage.failed) ? t.coverage.failed : []).slice(0, 8).map((x) => str(x, 12)), queries: Number(t.coverage.queries) || 0, planned: Number(t.coverage.planned) || 0 } } : {}) };
    if (['adequate', 'limited', 'unknown'].includes(r.coverage)) out.coverage = r.coverage;
  }
  return out;
}

function registerCodes() {
  // (29/11) a site that did not answer (timeout, network, 403, 5xx) twice in a row: skipped for half an hour on this
  // computer — its pages cost 15″ each for nothing
  const hostFails = new Map();
  const hostKey = (u) => U.hostOf(String(u || '').includes('://') ? u : 'https://' + u).replace(/^www\./, '');
  function hostOk(u) { hostFails.delete(hostKey(u)); }
  function hostFailed(u, e) {
    const st = Number(e && e.status) || 0;
    if (st && st < 500 && st !== 403 && st !== 429) return; // (a 404 is the page, not the site)
    const k = hostKey(u), x = hostFails.get(k) || { n: 0, until: 0 };
    x.n++; if (x.n >= 2) x.until = Date.now() + 30 * 60000;
    hostFails.set(k, x);
  }
  function hostBad(h) { const x = hostFails.get(hostKey(h)); if (!x || !x.until) return false; if (x.until < Date.now()) { hostFails.delete(hostKey(h)); return false; } return true; }
  // ---- codes (SKU / EAN) of products without one, from the shops of the internet that show the same product ----
  // A shop's computer searches from its own connection (the search engines often turn a cloud machine away); when no
  // computer has been on for a while, the cloud does a few itself (coord.cloudTick), more slowly.
  // the first worker revision whose research follows the plan of 19/11 (rich plan, coverage, stop reasons)
  const MIN_RESEARCH_REV = '2026-11-23a';
  // (7/12) how long a group given back for paused engines waits in the queue before it is taken again
  const BLOCK_REST_MS = Number(process.env.SFK_BLOCK_REST_MS) || 5 * 60000;
  const WEB = {
    label: 'Έρευνα στο internet (κωδικοί, EAN, φωτογραφίες, μάρκα, τιμή)',
    needs: { ramMB: 500 },
    cloudOk: true,
    cloudRamMB: 250,
    maxAttempts: 2,
    // a computer with an older worker searches the old way (fewer searches, no coverage check): it does not take
    // research until its folder is downloaded again (Ρυθμίσεις → Υπολογιστές says so); the cloud and new ones do
    canTake(w) { return String((w.caps && w.caps.rev) || '') >= MIN_RESEARCH_REV; },
    // a group left waiting for days (all computers off, the cloud turned away by the engines): it ends, it is queued anew
    expireMs: 3 * 864e5,
    // a second attempt (the first computer went off): the products already handed in are not searched again
    prepare(payload) {
      const done = new Set(payload.doneKeys || []);
      return done.size ? Object.assign({}, payload, { items: (payload.items || []).filter((x) => !done.has(x.k)) }) : payload;
    },
    async run(payload, api, io0) {
      const cf = require('./codefind');
      const sfind = require('./supplierfind');
      const extract = require('./extract');
      const state = { blocked: new Set(), used: new Set(), signal: api.signal };
      // the optional search APIs: their keys come on the computer's own line, never inside the job (io.searchKeys)
      try { state.apis = api.cloud ? require('./searchkeys').config() : (io0 && io0.searchKeys ? await io0.searchKeys() : null); } catch (_) { state.apis = null; }
      const io = { own: new Set(payload.own || []), compHosts: new Set(payload.compHosts || []), supplierHosts: new Set(payload.supplierHosts || []),
        // the small cloud machine searches lighter (lib/codefind.js LIGHT); a computer, the whole plan
        // (30/11 §10.3) the cloud: CLOUD LIGHT · a computer: LOCAL FULL · a product a person asked for: MANUAL PRIORITY
        limits: cf.profileLimits(api.cloud && cf.lightMachine() ? 'cloud-light' : (payload.items || []).some((x) => x && x.mode === 'full') ? 'manual' : 'local-full', payload.limits),
        search: (q, o) => sfind.searchWide(q, state, o),
        // on a computer: one page of a shop at a time for all its runners, at the pace of its profile (Ρυθμίσεις → Υπολογιστές)
        page: async (url, o) => {
          if (process.env.SFK_RUNNER && process.send) await sfind.askPermit('site:' + U.siteOf(U.hostOf(url)));
          try { const r = await extract.fromUrl(url, { gap: 1500, signal: state.signal, timeout: 15000, retries: 0, worth: o && o.worth }); hostOk(url); return r; } catch (e) { if (!(state.signal && state.signal.aborted)) hostFailed(url, e); throw e; }
        },
        skipHost: (h) => hostBad(h) || require('./shopsearch').resting(h),
        learnedSkip: new Set(payload.skipHosts || []),
        cancelled: api.cancelled, parallel: api.cloud ? 2 : Math.max(1, Math.min(6, Number(process.env.SFK_PAGES_PARALLEL) || 2)) };
      // (what it searches and which pages it opens, now: to the live screen)
      if (api.act) io.act = api.act;
      // (έρευνα v2) the shops that showed this brand before: asked through their own search, no search engine
      io.shopSearch = (host, q) => require('./shopsearch').find(host, q, { signal: state.signal });
      // the AI of this computer, when it has one: a few more searches, and a second look at doubtful pages (never more)
      const aiTools = payload.ai && !api.cloud ? require('./airesearch').forWorker(api, payload.aiModel || '', payload.aiModels || null) : null;
      if (aiTools) io.judge = aiTools.judge;
      const results = {};
      const items = (payload.items || []).slice(0, 40);
      let i = 0;
      let rested = 0, waiting = 0;
      let sent = {};
      for (const it of items) {
        if (api.cancelled()) break;
        api.progress(i, items.length, `Έρευνα στο internet: ${it.name}`);
        let r = null;
        // the AI proposes searches for a product that was searched before without the same product being found
        let aiq = null;
        // (11/12 «όλες οι έρευνες αργές») in the normal research the AI's searches come LAST in the plan and the research
        //  stops long before them (no new shop for 3 searches after the first 4: «stale» — 7.259 of 10.588 products); every
        //  product of a second round still waited for the ONE Ollama of the computer (12 runners in its line) to write
        //  searches nobody asked. Now: always in a full research; in the normal one only when its plan is short enough
        //  that they can be reached.
        const L0 = Object.assign({}, io.limits || {});
        const reach = it.mode === 'full' || cf.planOf(Object.assign({}, it, { aiQueries: [] }), Number(L0.maxQueries) || 12).length < (Number(L0.minQueries) || 4) + (Number(L0.stale) || 3);
        if (aiTools && reach && !(it.aiQueries || []).length && (it.mode === 'full' || (it.round || 0) >= 1)) { try { aiq = await aiTools.queries(it); if (aiq && aiq.list.length) it.aiQueries = aiq.list; } catch (_) { aiq = null; } }
        for (;;) {
          try { r = await cf.lookUp(it, io); if (aiq) r.aiq = aiq; break; } catch (e) {
            if (!(e instanceof sfind.Blocked)) { r = { hits: [], read: 0, status: e && e.cancelled ? 'cancelled' : 'error', trace: { at: U.nowIso(), queries: [], pages: [], error: String(e.message || e).slice(0, 200) } }; break; }
            // the search engines rest: on a computer, wait a minute and go on (up to a quarter of an hour); in the cloud
            // (one job at a time there) stop: the products left are due again in a few hours
            if (api.cloud || rested >= 15 || api.cancelled()) break;
            // (7/12) a computer whose worker can give a job back: the products left go back to the queue for a few minutes
            //  (another computer, or this one when the engines open again, takes them) and the runner is free for work
            //  that needs no engine (the competitors' catalogs) — not asleep up to 15′ holding its place
            // (25/12) first the other products of the group: many are looked for inside the shops, without an engine
            if (api.giveBack) { waiting++; break; }
            api.progress(i, items.length, 'Οι μηχανές αναζήτησης ζήτησαν παύση· συνεχίζει σε λίγο…');
            await new Promise((x) => setTimeout(x, 60000));
            rested++; state.blocked.clear();
          }
        }
        if (!r && api.giveBack && waiting && !api.cancelled()) continue;
        if (!r) break; // blocked: what is left stays for later (never written as «nothing found»)
        results[it.k] = r; sent[it.k] = r;
        // handed in as it goes: a computer switched off in the middle loses nothing that was found
        // (every product, as soon as it is done: a computer switched off loses at most the product it was on — 28/11 §21)
        if (api.partial && Object.keys(sent).length >= 1) { await api.partial({ results: sent }); sent = {}; }
        if (r.status === 'blocked' && api.cloud) break;
        if (r.status === 'cancelled') break;
        sfind.count('product');
        i++;
      }
      if (api.partial && Object.keys(sent).length) await api.partial({ results: sent });
      if (waiting && !api.cancelled()) { const opens = sfind.opensIn(); await api.giveBack(opens ? Math.min(BLOCK_REST_MS, opens + 3000) : BLOCK_REST_MS, 'Οι μηχανές αναζήτησης είναι σε παύση· τα προϊόντα που τις χρειάζονται ξανά στη σειρά σε λίγα λεπτά.'); return { results: {}, givenBack: true }; }
      if (aiTools && (aiTools.stats.calls || aiTools.stats.skipped || aiTools.stats.failed)) api.log(`AI του υπολογιστή: ${aiTools.stats.calls} ερωτήσεις, ${Math.round(aiTools.stats.ms / 1000)}″, ${aiTools.stats.tokens} tokens` + (aiTools.stats.skipped ? ` · ${aiTools.stats.skipped} χωρίς AI (περίμεναν πολύ τη σειρά τους· η σελίδα μένει «αμφίβολη»)` : '') + (aiTools.stats.failed ? ` · ${aiTools.stats.failed} απέτυχαν` : ''));
      // (2/12: «δεν γράφονται επιδόσεις για AI» — the questions of the research to the AI of the computer were never written
      // down) what this job asked the AI, for the screen of performance
      const ms0 = aiTools ? aiTools.models() : {};
      const aiStats = aiTools && (aiTools.stats.calls || aiTools.stats.failed) ? { calls: aiTools.stats.calls || 0, ms: aiTools.stats.ms || 0, tokens: aiTools.stats.tokens || 0, failed: aiTools.stats.failed || 0, fast: aiTools.stats.fast || 0, strong: aiTools.stats.strong || 0, model: String(ms0.strong || ''), fastModel: String(ms0.fast || '') } : null;
      return aiStats ? { results, aiStats } : { results };
    },
    async applyPartial(job, result) {
      const want = new Set((job.payload.items || []).map((x) => x.k));
      // each product is written once (a part handed in during the work is not written again with the whole result)
      const done = new Set(job.payload.doneKeys || []);
      const clean = {};
      for (const [k, r] of Object.entries((result && result.results) || {})) {
        if (!KEY_RE.test(k) || !want.has(k) || done.has(k) || !r || !Array.isArray(r.hits)) continue;
        clean[k] = cleanResearch(r);
        // who / why / when this research ran (study 24/11 §8): «mine» kept apart from the program's own
        const run = (job.payload && job.payload.run) || {};
        clean[k].run = { id: String(run.id || job.id).slice(0, 40), job: job.id, origin: run.origin === 'manual' ? 'manual' : 'automatic', kind: String(run.kind || (job.auto ? 'auto' : 'button')).slice(0, 20), by: String(run.by || '').slice(0, 60), reason: String(run.reason || job.label || '').slice(0, 160), at: String(run.at || job.createdAt || '').slice(0, 30), endedAt: U.nowIso(), worker: String(job.workerName || '').slice(0, 60) };
      }
      if (Object.keys(clean).length) require('./codefind').save(clean);
      return Object.keys(clean);
    },
    async apply(job, result) {
      await this.applyPartial(job, result);
      const A = result && result.aiStats;
      if (A && typeof A === 'object') { try { require('./localai').logBatch('research', { model: String(A.model || '').slice(0, 60), calls: Math.min(500, Number(A.calls) || 0), ms: Math.min(36e5, Number(A.ms) || 0), tokens: Math.min(5e6, Number(A.tokens) || 0), failed: Math.min(500, Number(A.failed) || 0), where: 'pc' }); } catch (_) { /* a counter only */ } }
      const res = (result && result.results) || {};
      const keys = Object.keys(res).filter((k) => KEY_RE.test(k) && res[k] && Array.isArray(res[k].hits));
      return { products: keys.length, withCode: keys.filter((k) => (res[k].hits || []).some((h) => h.code || h.ean)).length, failed: keys.filter((k) => require('./codefind').FAILED.has(res[k].status)).length };
    },
  };
  coord.register('codes.web', WEB);
  // ONE product a person is waiting for (a click on «Έρευνα», or opening a product with something missing): the same
  // research, on the computers' quick lane — a runner of its own, never behind the long batches, and first in the
  // search engines' line (study 24/11 §8: a click used to wait up to ~25 minutes for a free runner)
  coord.register('codes.one', Object.assign({}, WEB, {
    label: 'Έρευνα ενός προϊόντος (με προτεραιότητα)',
    maxAttempts: 2,
    canTake(w) { return String((w.caps && w.caps.rev) || '') >= QUICK_REV; },
  }));
}
// the first worker with the quick lane of the research of one product
const QUICK_REV = '2026-11-24d';

/** The data a computer may fetch for a job it holds: the pack, and the catalog of that job's competitor. */
async function packFor() { return require('./research').matchPack(); }
/**
 * The catalog of a competitor as the cloud keeps it, for the computer that researches that shop. have: the version the
 * computer already keeps (its «at») → an empty answer when it is the same (a few MB per shop saved every day).
 * → { gz, v } or { same: true, v } or null
 */
function compFor(job, compId, have) {
  if (!job || job.type !== 'market.shop' || job.payload.comp.id !== compId) return null;
  const c = store.read('comp-' + compId, null);
  if (!c) return null;
  const v = String(c.at || c.syncStartedAt || '');
  if (have && v && have === v) return { same: true, v };
  return { gz: zlib.gzipSync(Buffer.from(JSON.stringify(c))), v };
}

module.exports = { register, localIO, packFor, compFor, cleanResearch };
