'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// the little shops of the tests run on this machine: the program may open private addresses here (never in use)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — tests of the catalog rules (npm test runs them after test/run.js).
// A made-up shop built from REAL kinds of titles found in the two shops (November 2026): a title whose «&» was
// lost on the site (Hamp;N), codes sent encoded (SE &#8211; 40403), descriptions written in entity names, cartridges
// named by a trade name (12ΒΟΛΑ FEDERAL…), brands in front of the kind, accessories sitting in a kind's category.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-rules-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);

// ---------- the shop as its public API sends it ----------
const CATS = [
  [1, 'Uncategorized', 0], [30, 'ΦΥΣΙΓΓΙΑ ΚΥΝΗΓΙΟΥ-ΣΚΟΠΟΒΟΛΗΣ', 0], [31, 'FEDERAL', 30], [40, 'ΕΝΔΥΣΗ', 0], [41, 'ΜΠΟΥΦΑΝ/ΑΔΙΑΒΡΟΧΑ', 40],
  [50, 'ΣΟΥΓΙΑΔΕΣ', 0], [51, 'OPINEL', 50], [60, 'ΜΑΧΑΙΡΙΑ', 0], [61, 'MORAKNIV', 60], [70, 'ΒΛΗΜΑΤΑ ΑΕΡΟΒΟΛΩΝ', 0], [80, 'ΥΠΟΔΗΣΗ', 0],
  [90, 'T-SHIRT - ΠΟΛΟ ΥΠΗΡΕΣΙΑΣ', 40], [95, 'ΣΑΚΙΔΙΑ', 0],
].map(([id, name, parent]) => ({ id, name, slug: id === 1 ? 'uncategorized' : 'c' + id, parent, count: 5, permalink: '' }));
let nextId = 1000;
function api(name, o) {
  o = o || {};
  const id = o.id || nextId++;
  return {
    id, name, slug: 'p' + id, parent: 0, type: 'simple', variation: '', permalink: 'https://shop.example/p/' + id, sku: o.sku == null ? 'S' + id : o.sku,
    short_description: o.short || '', description: o.desc == null ? '<p>Αναλυτική περιγραφή του προϊόντος με όλα τα χαρακτηριστικά του, τα υλικά κατασκευής, τις διαστάσεις και τις οδηγίες χρήσης, γραμμένη για τον πελάτη του καταστήματος και για τις μηχανές αναζήτησης, ώστε να μη χρειάζεται καμία συμπλήρωση από το πρόγραμμα στη διάρκεια των δοκιμών αυτών.</p>' : o.desc,
    on_sale: false, prices: { price: String(o.price || 1990), regular_price: String(o.price || 1990), currency_minor_unit: 2 },
    images: [{ src: `https://shop.example/i/${id}a.jpg` }, { src: `https://shop.example/i/${id}b.jpg` }],
    categories: (o.cats || []).map((c) => ({ id: c, name: CATS.find((x) => x.id === c).name })), tags: [],
    brands: o.brand ? [{ id: 1, name: o.brand }] : [], attributes: [], variations: [], is_in_stock: true, is_purchasable: true,
  };
}
function shop() {
  const list = [];
  // the shop's own kind words: each leads enough titles to be learned (as in the real catalog)
  const many = (kind, cats, brand, n) => { for (let i = 1; i <= (n || 9); i++) list.push(api(`${kind} ${brand} MODEL ${kind.length}${i}`, { cats, brand })); };
  many('ΦΥΣΙΓΓΙΑ', [30], 'RIO'); many('ΣΟΥΓΙΑΣ', [50], 'SPYDERCO'); many('ΜΑΧΑΙΡΙ', [60], 'MUELA'); many('ΑΡΒΥΛΟ', [80], 'HAIX'); many('ΣΑΚΙΔΙΟ', [95], 'PENTAGON');
  many('ΚΑΡΑΜΠΙΝΑ', [], 'BENELLI'); many('ΒΑΣΗ', [], 'FAB'); many('ΜΠΟΥΦΑΝ', [41], 'PENTAGON'); many('ΒΛΗΜΑΤΑ', [70], 'H&amp;N'); many('ΒΟΛΙΔΕΣ', [70], 'GAMO');
  many('ΗΜΙΑΥΤΟΜΑΤΗ', [], 'DERYA');
  list.push(
    api('12ΒΟΛΑ FEDERAL F130 POWER SHOCK C12', { id: 252799, cats: [31], brand: 'FEDERAL', sku: 'F130 00' }),
    api('WINCHESTER SUPER-X 27 ΒΟΛΑ', { id: 2, cats: [30], brand: 'WINCHESTER' }),
    api('ΜΟΝΟΒΟΛΑ FEDERAL TRUBALL DEEP PENETRATOR', { id: 3, cats: [31], brand: 'FEDERAL' }),
    api('FEDERAL H163 HI BRASS 36gr', { id: 4, cats: [31], brand: 'FEDERAL' }),
    api('OPINEL CARBON #07', { id: 5, cats: [51], brand: 'OPINEL' }),
    api('MORAKNIV FIRE KIT ΓΙΑ ELDRIS', { id: 6, cats: [61], brand: 'MORAKNIV' }),
    api('PONCHO PENTAGON ZERO HOUR', { id: 7, cats: [41], brand: 'PENTAGON' }),
    api('MIL-TEC BLACK TACTICAL QUICK DRY', { id: 8, cats: [90], brand: 'MIL-TEC' }),
    api('BENELLI M4 S90 A.I DRONE ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ', { id: 9, brand: 'BENELLI' }),
    api('5.11 TACTICAL A.T.A.C. 2.0 ΓΥΝΑΙΚΕΙΟ ΑΡΒΥΛΟ ΜΑΥΡΟ', { id: 10, cats: [80], brand: '5.11 TACTICAL' }),
    api('NEXTORCH TA40 SET ΕΠΑΝΑΦΟΡΤΙΖΟΜΕΝΟΣ ΜΕ ΒΑΣΗ', { id: 11, brand: 'NEXTORCH' }),
    api('ΒΟΛΙΔΕΣ Hamp;N SILVER POINT 4.5mm (400pcs)', { id: 267335, sku: '' }),
    api('ΒΛΗΜΑΤΑ FIELD &#038; TARGET TROPHY H&#038;N 5.0MM', { id: 12, cats: [70], brand: 'H&amp;N' }),
    api('ΘΗΚΗ SAFARILAND 6360', { id: 191690, sku: 'SE &#8211; 40403', brand: 'SAFARILAND' }),
    api('ΑΝΙΧΝΕΥΤΗΣ ΜΕΤΑΛΛΩΝ GARRETT ACE 300', { id: 127416, brand: 'GARRETT', desc: '<p>' + '&Alpha;&nu;&iota;&chi;&nu;&epsilon;&upsilon;&tau;ή&sigmaf; &mu;&epsilon;&tau;ά&lambda;&lambda;&omega;&nu; &gamma;&iota;&alpha; &alpha;&rho;&chi;ά&rho;&iota;&omicron;&upsilon;&sigmaf; &kappa;&alpha;&iota; &pi;&rho;&omicron;&chi;&omega;&rho;&eta;&mu;έ&nu;&omicron;&upsilon;&sigmaf;. '.repeat(6) + '</p>' }),
    api('CHAMP; ΑΝΤΑΛΛΑΚΤΙΚΟ', { id: 13 }),
    api('ΦΑΚΟΣ LUMOS X100', { id: 14, sku: 'LX-100' }),
    api('ΣΑΚΙΔΙΟ PENTAGON RUSH 8 BLACK', { id: 15, brand: 'PENTAGON', sku: 'K16099-01' }),
    api('ΣΑΚΙΔΙΟ PENTAGON RUSH 8 OLIVE', { id: 16, brand: 'PENTAGON', sku: 'K16099-06' }),
  );
  return list;
}

(async () => {
  const store = require(APP + '/lib/store'); store.init();
  const U = require(APP + '/lib/util');
  const catalog = require(APP + '/lib/catalog');
  const checks = require(APP + '/lib/checks');
  const fixes = require(APP + '/lib/fixes');
  const kinds = require(APP + '/lib/kinds');
  const drafts = require(APP + '/lib/drafts');
  const wooexport = require(APP + '/lib/wooexport');
  store.write('settings', { firstRunDone: true });

  section('Ειδικοί χαρακτήρες: ό,τι στέλνει το site διαβάζεται σωστά');
  ok(U.decodeEntities('H&amp;N') === 'H&N' && U.decodeEntities('H&amp;amp;N') === 'H&N', 'H&amp;N and a twice encoded H&amp;amp;N both read H&N');
  ok(U.decodeEntities('&Eta; &omicron;&iota;&kappa;&omicron;&nu;&omicron;&mu;&iota;&kappa;ή &sigma;&epsilon;&iota;&rho;ά') === 'Η οικονομική σειρά', 'Greek letters written by name (&Eta;&omicron;…) are read as Greek');
  ok(U.decodeEntities('AT&T; S&W; R&D') === 'AT&T; S&W; R&D', 'an «&» that is not a code stays as it is');
  ok(U.repairEntities('ΒΟΛΙΔΕΣ Hamp;N SILVER POINT 4.5mm') === 'ΒΟΛΙΔΕΣ H&N SILVER POINT 4.5mm', 'a lost «&» is put back: Hamp;N → H&N');
  ok(U.repairEntities('SMITH #038; WESSON') === 'SMITH & WESSON' && U.repairEntities('ΦΑΚΟΣ 5quot; LED') === 'ΦΑΚΟΣ 5" LED', 'the same for #038; and quot;');
  ok(U.repairEntities('CHAMP; ΑΝΤΑΛΛΑΚΤΙΚΟ') === '' && U.repairEntities('ΛΑΜΠΑ; ΦΑΚΟΣ') === '' && U.repairEntities('H&amp;N') === '', 'a real word before «;» (CHAMP;) or a whole code is never "repaired"');

  await catalog.saveCatalogAsync('sf', { source: 'api', products: shop().map(catalog.fromStoreApi), categories: CATS.map((c) => ({ id: c.id, name: c.name, slug: c.slug, parent: c.parent, count: c.count, url: '' })), info: { seo: 'yoast' }, meta: { syncStartedAt: new Date().toISOString(), lastFullAt: new Date().toISOString(), engine: 2, mode: 'full' } });
  const sf = catalog.byId('sf');
  ok(sf.get(191690).sku === 'SE - 40403', 'a code sent as «SE &#8211; 40403» is kept as «SE - 40403»', sf.get(191690).sku);
  ok(sf.get(12).name === 'ΒΛΗΜΑΤΑ FIELD & TARGET TROPHY H&N 5.0MM' && sf.get(12).brand === 'H&N', 'title and brand with «&» as the site means them', sf.get(12).name + ' / ' + sf.get(12).brand);
  ok(sf.get(267335).name === 'ΒΟΛΙΔΕΣ Hamp;N SILVER POINT 4.5mm (400pcs)', 'a title that is broken ON THE SITE is shown as it is (the program does not hide it)');
  ok(sf.get(267335).brand === 'H&N' && sf.get(267335).brandSource === 'title', 'its brand is still recognised (H&N, from the repaired title)', sf.get(267335).brand);
  ok(sf.get(127416).descGr > 0.8, 'a description written in entity names counts as Greek (not "in English")', String(sf.get(127416).descGr));
  // data read by the previous version: codes were kept encoded
  const old = JSON.parse(fs.readFileSync(path.join(process.env.SFK_DATA, 'catalog-sf.json'), 'utf8'));
  old.products.find((p) => p.id === 191690).sku = 'SE &#8211; 40403';
  fs.writeFileSync(path.join(process.env.SFK_DATA, 'catalog-st.json'), JSON.stringify(Object.assign({}, old, { products: old.products.filter((p) => p.id === 191690) })));
  store.forget('catalog-st');
  ok(catalog.load('st').products[0].sku === 'SE - 40403', 'codes kept encoded by the previous version are put right when the data is loaded');
  fs.unlinkSync(path.join(process.env.SFK_DATA, 'catalog-st.json')); store.forget('catalog-st');

  section('Τίτλοι: σπασμένοι χαρακτήρες και «είδος πρώτο» με απόδειξη');
  const all = fixes.compute().items;
  const one = (pid, field) => all.find((c) => c.site === 'sf' && c.pid === pid && c.field === field);
  {
    const cat = all.find((c) => c.site === 'sf' && c.field === 'cats' && c.to && Number(c.to.id) > 0);
    if (cat) {
      const before = store.read('fixes', {});
      const decision = { status: 'approved', hash: 'older-evidence-hash', tv: cat.to.path, raw: { id: cat.to.id, path: cat.to.path }, at: new Date().toISOString(), by: 'test' };
      store.write('fixes', Object.assign({}, before, { [cat.id]: decision })); fixes.invalidate();
      const same = fixes.compute().items.find((c) => c.id === cat.id);
      ok(same && same.status === 'approved' && !same.prior, 'a changed category source with the same category id retains approval and is not reported as a contradiction', JSON.stringify(same && { status: same.status, prior: same.prior }));
      let exported = null, exportError = '';
      try { exported = fixes.exportFile('sf', 'test-category'); } catch (e) { exportError = e.message; }
      ok(!!exported && /Categories/.test(exported.csv) && exported.csv.includes(cat.to.path.split(' › ').slice(-1)[0]), 'the unchanged approved category still produces a WooCommerce CSV category value', exportError || (exported && exported.csv.slice(0, 200)));
      store.write('fixes', Object.assign({}, before, { [cat.id]: Object.assign({}, decision, { status: 'exported', exportedAt: new Date().toISOString() }) })); fixes.invalidate();
      const afterReload = fixes.compute().items.find((c) => c.id === cat.id);
      ok(afterReload && afterReload.status === 'exported' && !afterReload.prior, 'the same category decision survives recomputation/restart state without a false contradiction', JSON.stringify(afterReload && { status: afterReload.status, prior: afterReload.prior }));
      const other = CATS.find((x) => x.id !== Number(cat.to.id));
      store.write('fixes', Object.assign({}, before, { [cat.id]: Object.assign({}, decision, { raw: { id: other.id, path: other.name } }) })); fixes.invalidate();
      const changed = fixes.compute().items.find((c) => c.id === cat.id);
      ok(changed && changed.status === 'pending' && changed.prior && changed.prior.status === 'approved', 'a genuinely different category remains a pending contradiction against the earlier approval', JSON.stringify(changed && { status: changed.status, prior: changed.prior && changed.prior.tv }));
      store.write('fixes', before); fixes.invalidate();
    } else ok(false, 'category proposal fixture exists to exercise same and changed prior decisions');
  }
  section('Κατηγορία: απόφαση → CSV → επανυπολογισμός, από άκρη σε άκρη (7/12: επανεκκίνηση, διπλή απόφαση, αποτυχία εγγραφής)');
  {
    // (only the test's own data folder: no shop, no real decision is touched)
    const DL = require(APP + '/lib/decisionlog');
    const cat = fixes.compute().items.find((c) => c.site === 'sf' && c.field === 'cats' && c.status === 'pending' && c.to && Number(c.to.id) > 0);
    if (!cat) ok(false, 'a pending category proposal exists for the end-to-end check');
    else {
      const before = JSON.parse(JSON.stringify(store.read('fixes', {})));
      const dataFile = path.join(process.env.SFK_DATA, 'fixes.json');
      const onDisk = () => { try { return JSON.parse(fs.readFileSync(dataFile, 'utf8'))[cat.id] || null; } catch (_) { return null; } };
      const now = () => fixes.compute().items.find((c) => c.id === cat.id);
      const lines = () => DL.recent({ field: 'cats', n: 5000, learn: true }).filter((r) => r.id === cat.id);
      // a disk that refuses the decisions file (full, or held by an antivirus on Windows) — only while `refuse` is on
      const realRename = fs.renameSync;
      let refuse = false;
      fs.renameSync = function (from, to) { if (refuse && String(to) === dataFile) { const e = new Error('EPERM: operation not permitted (test)'); e.code = 'EPERM'; throw e; } return realRename.apply(this, arguments); };
      try {
        // 1 · the decision is saved — on disk, not only in memory — with one line of history
        const l0 = lines().length;
        const r1 = fixes.decide([cat.id], 'approved', 'test');
        const d1 = onDisk();
        ok(r1.count === 1 && d1 && d1.status === 'approved' && d1.raw && Number(d1.raw.id) === Number(cat.to.id) && now().status === 'approved', 'the category approval is written to disk with the category it chose (id + path)', JSON.stringify(d1));
        ok(lines().length === l0 + 1, 'one line in the history of decisions', String(lines().length - l0));
        // 2 · the same decision again (double click / a request sent twice): nothing changes
        const r2 = fixes.decide([cat.id], 'approved', 'test');
        ok(r2.count === 0 && onDisk().at === d1.at && lines().length === l0 + 1, 'the same decision twice: no new moment, no second line in the history', JSON.stringify({ count: r2.count, at: onDisk().at, lines: lines().length - l0 }));
        // 3 · a write the disk refuses: the error reaches the caller and memory keeps what the disk has
        refuse = true;
        let err = '';
        try { fixes.decide([cat.id], 'rejected', 'test'); } catch (e) { err = e.message; }
        refuse = false;
        ok(/EPERM/.test(err) && now().status === 'approved' && onDisk().status === 'approved', 'a refused write: the error is said and the screen shows what is really saved (still approved — before, «rejected» stood in memory and a restart lost it)', JSON.stringify({ err, mem: now().status, disk: onDisk().status }));
        ok(lines().length === l0 + 1, 'and no line of history for a decision that was not saved');
        ok(!fs.readdirSync(process.env.SFK_DATA).some((f) => /^fixes\.json\.tmp-/.test(f)), 'no temporary file left behind');
        // 4 · the CSV: a file that cannot be saved leaves the approval as it is (ready for the next try)
        let e2 = '';
        try { fixes.exportFile('sf', 'test', { save: () => { throw new Error('ENOSPC (test)'); } }); } catch (e) { e2 = e.message; }
        ok(/ENOSPC/.test(e2) && now().status === 'approved' && onDisk().status === 'approved', 'the CSV could not be saved: the change is NOT marked «in a file», it stays approved', JSON.stringify({ e2, mem: now().status }));
        // 5 · the CSV saved, but marking it «in a file» refused: still approved (the next file carries it again)
        refuse = true;
        let e3 = '', savedOnce = null;
        try { fixes.exportFile('sf', 'test', { save: (name, csv) => { savedOnce = csv; return { name }; } }); } catch (e) { e3 = e.message; }
        refuse = false;
        ok(/EPERM/.test(e3) && !!savedOnce && now().status === 'approved', 'the marking refused after the file: the change stays approved, nothing is lost', JSON.stringify({ e3, mem: now().status }));
        // 6 · the CSV for real: the category column, then «in a file»
        let csvOut = null;
        const ex = fixes.exportFile('sf', 'test', { save: (name, csv) => { csvOut = csv; return { name, saved: true }; } });
        const leaf = String(cat.to.path).split(' › ').slice(-1)[0];
        { const bad = require('./csvgolden').invariants(csvOut); ok(bad.length === 0, 'the category CSV keeps every rule of a WooCommerce import', bad.slice(0, 5).join(' · ')); }
        ok(ex.saved && ex.saved.saved && /Categories/.test(csvOut) && csvOut.includes(leaf) && csvOut.includes(String(cat.pid)), 'the CSV carries the product ID and its category (WooCommerce «Categories»)', csvOut && csvOut.slice(0, 160));
        const d6 = onDisk();
        ok(d6.status === 'exported' && !!d6.exportedAt && Number(d6.raw.id) === Number(cat.to.id) && now().status === 'exported', 'after the file: «in a file» on disk, the decided category kept', JSON.stringify(d6 && { s: d6.status, raw: d6.raw }));
        // 7 · a restart: a NEW process reads the same data folder and sees the same decision, history unbroken
        const child = spawnSync(process.execPath, ['-e', [
          "const store = require(" + JSON.stringify(APP + '/lib/store') + "); store.init();",
          "const fixes = require(" + JSON.stringify(APP + '/lib/fixes') + ");",
          "const DL = require(" + JSON.stringify(APP + '/lib/decisionlog') + ");",
          "const c = fixes.compute().items.find((x) => x.id === " + JSON.stringify(cat.id) + ");",
          "process.stdout.write(JSON.stringify({ status: c && c.status, prior: !!(c && c.prior), to: c && c.to && c.to.id, chain: DL.verify().ok }));"
        ].join('\n')], { env: process.env, encoding: 'utf8', timeout: 120000 });
        let after = null; try { after = JSON.parse(String(child.stdout || '').trim().split('\n').pop()); } catch (_) { after = null; }
        ok(after && after.status === 'exported' && after.prior === false && Number(after.to) === Number(cat.to.id) && after.chain === true, 'after a restart (new process): still «in a file», no false contradiction, the history chain intact', (child.stderr || '').slice(-300) + ' ' + JSON.stringify(after));
        // 8 · the file was made, but the shop read 20′ later still has the old category: NOT applied → waiting again, said
        const sync = new Date(catalog.load('sf').syncedAt || Date.now()).getTime();
        store.update('fixes', {}, (d) => { d[cat.id] = Object.assign({}, d[cat.id], { exportedAt: new Date(sync - 20 * 60000).toISOString() }); return d; }); fixes.invalidate();
        const na = now();
        ok(na.status === 'pending' && !!na.notApplied && !na.prior, 'in a file but not on the shop after the next read: «waiting» again with «not applied» (not a contradiction)', JSON.stringify(na && { s: na.status, na: na.notApplied, prior: !!na.prior }));
        const r8 = fixes.decide([cat.id], 'approved', 'test');
        let csv2 = null;
        fixes.exportFile('sf', 'test', { save: (name, csv) => { csv2 = csv; return { name }; } });
        ok(r8.count === 1 && csv2 && csv2.includes(leaf) && now().status === 'exported', 'approved once more → in the next file again (recompute after not applied)', JSON.stringify({ count: r8.count }));
        // 9 · undo of the decision written by mistake: back to waiting, with a line saying so
        const l9 = lines().length;
        fixes.decide([cat.id], 'pending', 'test');
        ok(now().status === 'pending' && !onDisk() && lines().length === l9 + 1 && lines()[0].status === 'undo', 'undo: back to «waiting», gone from disk, a line «undo» in the history');
      } finally {
        fs.renameSync = realRename;
        store.write('fixes', before); fixes.invalidate();
      }
    }
  }
  const broken = checks.cached().checks.find((c) => c.id === 'sf-broken');
  ok(broken && broken.items.length === 1 && broken.items[0].id === 267335, 'check «Τίτλοι με σπασμένους χαρακτήρες» finds the Hamp;N title and nothing else', broken ? broken.items.map((i) => i.name).join(' | ') : 'no check');
  ok(one(267335, 'name') && one(267335, 'name').to === 'ΒΟΛΙΔΕΣ H&N SILVER POINT 4.5MM (400PCS)' && one(267335, 'name').level === 'high', 'ready fix: ΒΟΛΙΔΕΣ H&N SILVER POINT… (sure)', one(267335, 'name') && one(267335, 'name').to);
  const f = one(252799, 'name');
  ok(f && f.to === 'ΦΥΣΙΓΓΙΑ 12ΒΟΛΑ FEDERAL F130 POWER SHOCK C12', '«12ΒΟΛΑ FEDERAL F130 POWER SHOCK C12» is recognised as cartridges: ΦΥΣΙΓΓΙΑ goes first', f && f.to);
  ok(f && /12ΒΟΛΑ/.test(f.why) && /ΦΥΣΙΓΓΙΑ/.test(f.why) && !/παρόμοια/.test(f.why), 'with the proof in plain words, not "from similar products"', f && f.why);
  ok(one(2, 'name') && one(2, 'name').to === 'ΦΥΣΙΓΓΙΑ WINCHESTER SUPER-X 27 ΒΟΛΑ', 'the same for «27 ΒΟΛΑ» written in two words', one(2, 'name') && one(2, 'name').to);
  ok(!one(3, 'name'), '«ΜΟΝΟΒΟΛΑ FEDERAL…» is left alone (a word customers look for)');
  ok(one(4, 'name') && one(4, 'name').to === 'ΦΥΣΙΓΓΙΑ FEDERAL H163 HI BRASS 36GR' && /κατηγορία «ΦΥΣΙΓΓΙΑ ΚΥΝΗΓΙΟΥ-ΣΚΟΠΟΒΟΛΗΣ › FEDERAL»/.test(one(4, 'name').why), 'a title of Latin words only takes its kind from its own category (FEDERAL under ΦΥΣΙΓΓΙΑ…)', one(4, 'name') && one(4, 'name').to);
  ok(one(5, 'name') && one(5, 'name').to === 'ΣΟΥΓΙΑΣ OPINEL CARBON #07', 'OPINEL CARBON #07 in ΣΟΥΓΙΑΔΕΣ › OPINEL → ΣΟΥΓΙΑΣ first', one(5, 'name') && one(5, 'name').to);
  ok(!one(6, 'name') || !/^ΜΑΧΑΙΡΙ/.test(one(6, 'name').to), 'an accessory in the knives category (FIRE KIT ΓΙΑ…) is NOT called a knife', one(6, 'name') && one(6, 'name').to);
  ok(!one(7, 'name') || !/κατηγορία/.test(one(7, 'name').why), 'a category of two kinds (ΜΠΟΥΦΑΝ/ΑΔΙΑΒΡΟΧΑ) proves nothing: at most a suggestion to check', one(7, 'name') && one(7, 'name').why);
  ok(!one(8, 'name') || !/^ΠΟΛΟ/.test(one(8, 'name').to), '«T-SHIRT - ΠΟΛΟ ΥΠΗΡΕΣΙΑΣ» does not make every product a ΠΟΛΟ', one(8, 'name') && one(8, 'name').to);
  ok(one(9, 'name') && one(9, 'name').to === 'ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ BENELLI M4 S90 A.I DRONE', 'the kind moves to the front together with its adjective (ΗΜΙΑΥΤΟΜΑΤΗ ΚΑΡΑΜΠΙΝΑ BENELLI…)', one(9, 'name') && one(9, 'name').to);
  ok(one(10, 'name') && one(10, 'name').to === 'ΓΥΝΑΙΚΕΙΟ ΑΡΒΥΛΟ 5.11 TACTICAL A.T.A.C. 2.0 ΜΑΥΡΟ', 'the colour stays at the end (ΓΥΝΑΙΚΕΙΟ ΑΡΒΥΛΟ 5.11 … ΜΑΥΡΟ)', one(10, 'name') && one(10, 'name').to);
  ok(!one(11, 'name') || !/^ΒΑΣΗ/.test(one(11, 'name').to), 'a word after «ΜΕ» is not the kind (… ΜΕ ΒΑΣΗ)', one(11, 'name') && one(11, 'name').to);
  ok(!all.some((c) => c.field === 'name' && /\bS\d{4}\b|F130 00/.test(String(c.to)) && !/\bS\d{4}\b|F130 00/.test(String(c.from))), 'no title fix ever adds the product code to a title');
  ok(all.filter((c) => c.field === 'name').every((c) => c.source && c.why && c.level), 'every title fix says why, from where and how sure');

  section('Αναγνώριση είδους (κοινή για τίτλους, κατηγορίες, νέα προϊόντα, αντιστοίχιση)');
  ok(kinds.compound('12ΒΟΛΑ FEDERAL F130').kind === 'ΦΥΣΙΓΓΙΑ' && kinds.compound('CLUB ΔΡΑΜΙΑ MAGNUM').kind === 'ΦΥΣΙΓΓΙΑ' && kinds.compound('RIO ROYAL BUCK 16ΒΟΛΟ').kind === 'ΦΥΣΙΓΓΙΑ', '12ΒΟΛΑ / ΔΡΑΜΙΑ / 16ΒΟΛΟ → ΦΥΣΙΓΓΙΑ');
  ok(!kinds.compound('ΑΕΡΟΒΟΛΑ ΠΙΣΤΟΛΙΑ UMAREX') && !kinds.compound('ΦΑΚΟΣ 12V'), 'ΑΕΡΟΒΟΛΑ is not «…ΒΟΛΑ» cartridges');
  ok(kinds.sameStem('ΣΑΚΙΔΙΑ', 'ΣΑΚΙΔΙΟ') && kinds.sameStem('ΖΩΝΕΣ', 'ΖΩΝΗ') && kinds.sameStem('ΣΟΥΓΙΑΔΕΣ', 'ΣΟΥΓΙΑΣ') && !kinds.sameStem('ΣΤΟΛΕΣ', 'ΣΤΟΧΟΣ'), 'plural and singular of a kind are the same word; look-alikes are not');
  ok(drafts.guessType('12ΒΟΛΑ FEDERAL F130 POWER SHOCK C12', '') === 'ΦΥΣΙΓΓΙΑ', 'a new product named «12ΒΟΛΑ FEDERAL…» gets the kind ΦΥΣΙΓΓΙΑ', drafts.guessType('12ΒΟΛΑ FEDERAL F130 POWER SHOCK C12', ''));
  const market = require(APP + '/lib/market');
  {
    const r1 = market.score({ name: 'ΦΥΣΙΓΓΙΑ ΜΟΝΟΒΟΛΑ RIO ROYAL STAR 32gr 5τμχ', brand: '', sku: '', price: 20 }, { name: 'RIO Royal Star 32gr Μονόβολα 5τμχ', brand: 'RIO', sku: '', price: 19 });
    const r2 = market.score({ name: 'ΦΥΣΙΓΓΙΑ ΜΟΝΟΒΟΛΑ RIO ROYAL STAR 32gr 5τμχ', brand: '', sku: '', price: 20 }, { name: 'RIO Royal Star 34gr Μονόβολα 5τμχ', brand: 'RIO', sku: '', price: 19 });
    const r3 = market.score({ name: 'ΜΠΛΟΥΖΑ ΠΟΛΟ ΥΑΤ QUICK DRY', brand: '', sku: '', price: 20 }, { name: 'Polo Quick Dry Pentagon', brand: 'Pentagon', sku: '', price: 19 });
    ok(r1.match === 'exact' && r1.ev.some((x) => /μάρκα στον τίτλο μας: RIO/.test(x)) && r2.match !== 'exact' && r3.match !== 'exact', 'a product without a brand: their brand counts when our title names it too (RIO … 32gr = exact; 34gr no; a brand not in our title no)', JSON.stringify([r1.match, r2.match, r3.match]));
  }
  const sc = market.score({ name: '12ΒΟΛΑ FEDERAL F130 POWER SHOCK C12', brand: 'FEDERAL', sku: 'F130 00', price: 12.4 }, { name: 'ΘΗΚΗ FEDERAL F130 POWER SHOCK', brand: 'FEDERAL', sku: '', price: 12 });
  ok(sc.match === 'none', 'in the price research a cartridge is never "the same" as another kind of product with the same words', sc.match);
  const cat = one(267335, 'cats');
  ok(cat && cat.to.id === 70, 'a product without a category goes where products of its kind are (ΒΟΛΙΔΕΣ → ΒΛΗΜΑΤΑ ΑΕΡΟΒΟΛΩΝ)', cat && JSON.stringify(cat.to));

  section('Αντιστοίχιση με ανταγωνιστές: απόδειξη, όχι μόνο τίτλοι που μοιάζουν (αληθινές περιπτώσεις)');
  const same = (our, their) => market.score(our, their);
  const O = (name, brand, sku, price, more) => Object.assign({ name, brand, sku, price }, more || {});
  let r = same(O('ΜΠΟΥΦΑΝ PENTAGON ELEMENTS PARKA COYOTE', 'PENTAGON', 'K01014-1755507139', 125.9), O('Pentagon Elements Parka', 'PENTAGON', 'K01014', 82.9));
  ok(r.match === 'exact' && r.how === 'sku' && /K01014/.test(r.ev.join()), 'the same model code is the same product, also when our code has a tail (K01014-1755507139 = K01014)', JSON.stringify(r));
  r = same(O('ΘΗΚΗ ΠΡΩΤΩΝ ΒΟΗΘΕΙΩΝ TASMANIAN TIGER IFAK POUCH ΛΑΔΙ', 'TASMANIAN TIGER', '7951', 35), O('Tasmanian Tiger IFAK Pouch', 'Tasmanian Tiger', 'ΤΤ 7951-331', 40));
  ok(r.match === 'exact' && r.how === 'sku', '7951 = «ΤΤ 7951-331» (the shop wrote the brand letters in front, in Greek)', JSON.stringify(r));
  r = same(O('ΦΑΚΟΣ NITECORE P20', 'NITECORE', '', 50, { ean: '6952506492404' }), O('Nitecore P20 V2 tactical', '', '', 55, { ean: '6952506492404' }));
  ok(r.match === 'exact' && r.how === 'ean', 'the same EAN is the same product, whatever the titles say', JSON.stringify(r));
  r = same(O('ΑΡΒΥΛΑ PENTAGON HYBRID 2.0 STR BOOT BLACK', 'PENTAGON', 'K15038-2.0-STR', 69.9), O('PENTAGON Hybrid 2.0 STR Shoes', 'PENTAGON', 'K15037-2.0STR-1', 69.9));
  ok(r.match === 'similar' && /K15038/.test(r.why) && /K15037/.test(r.why), 'the same words but another code of the same shape (K15038 / K15037: boots / shoes) is NOT the same', JSON.stringify(r));
  r = same(O('ΠΑΝΤΕΛΟΝΙ PENTAGON BDU 2.0 CAMO ΕΛΛΗΝΙΚΗ ΠΑΡΑΛΛΑΓΗ', 'PENTAGON', 'K05001-2.0-Camo', 36.9), O('PENTAGON BDU 2.0 SET CAMO', 'PENTAGON', 'K02001-K05001-2.0-56', 65));
  ok(r.match === 'similar', 'trousers are not the set (jacket + trousers)', JSON.stringify(r));
  r = same(O('ΠΑΝΤΕΛΟΝΙ PENTAGON BDU 2.0 CAMO', 'PENTAGON', '', 36.9), O('PENTAGON BDU 2.0 SET CAMO', 'PENTAGON', '', 39));
  ok(r.match === 'similar' && /σετ/.test(r.why), 'also without codes: «SET» on one side only → the person decides', JSON.stringify(r));
  r = same(O('ΜΑΧΑΙΡΙ MORAKNIV ELDRIS ΜΕ ΣΠΙΝΘΗΡΙΣΤΗ ΚΙΤΡΙΝΟ', 'MORAKNIV', '', 55), O('MORAKNIV Eldris', 'MORAKNIV', '', 30));
  ok(r.match === 'similar' && /με …/.test(r.why), 'a knife «ΜΕ ΣΠΙΝΘΗΡΙΣΤΗ» is not the plain knife', JSON.stringify(r));
  r = same(O('ΜΑΧΑΙΡΙ MORAKNIV ELDRIS ΜΕ ΣΠΙΝΘΗΡΙΣΤΗ ΠΡΑΣΙΝΟ', 'MORAKNIV', 'MORA-12633', 55), O('Morakniv Eldris με σπινθηριστή πράσινο', 'Morakniv', 'Mora-12633', 54.8));
  ok(r.match === 'exact', 'and IS the same as the one that also says «με σπινθηριστή»', JSON.stringify(r));
  r = same(O('ΔΑΚΤΥΛΙΟΙ ΣΙΛΙΚΟΝΗΣ ΓΙΑ ΩΤΟΑΣΠΙΔΕΣ EARMOR M30', 'EARMOR', 'S06-M30', 23.9), O('ΩΤΟΑΣΠΙΔΕΣ ΗΛΕΚΤΡΟΝΙΚΕΣ EARMOR M30 FOLIAGE GREEN', 'EARMOR', '9020051672', 47));
  ok(r.match === 'similar' && /Άλλο είδος/.test(r.why), 'a spare part «ΓΙΑ ΩΤΟΑΣΠΙΔΕΣ» is not the ear defenders', JSON.stringify(r));
  r = same(O('ΑΡΒΥΛΑ LOWA TIBET GTX', 'LOWA', '', 300), O('Μποτάκια Lowa Tibet GTX', 'LOWA', '', 310));
  ok(r.match === 'exact', 'two names of one kind (ΑΡΒΥΛΑ / ΜΠΟΤΑΚΙΑ) do not split a product', JSON.stringify(r));
  r = same(O('ΣΑΚΙΔΙΟ ΤΑΞΙΔΙΟΥ 100L', 'MRK', '', 43.9), O('Σακίδιο MRK στρατιωτικό 100L - Μαύρο', 'MRK', 'MRK-30-01', 44));
  ok(r.match === 'similar', 'brand + capacity (100L) alone prove nothing', JSON.stringify(r));
  r = same(O('ΚΟΝΤΟΜΑΝΙΚΟ T-SHIRT PENTAGON ΣΠΑΡΤΙΑΤΗΣ PETROL', 'PENTAGON', 'K09012-SH-1754713298', 16.9), O('ΜΠΛΟΥΖΑ PENTAGON AGERON "BLANK" K09012-01 BLACK', 'PENTAGON', 'K09012-01', 21.9));
  ok(r.match !== 'exact', 'one base code, another print (K09012-SH «ΣΠΑΡΤΙΑΤΗΣ» / K09012-01 «BLANK») is not the same', JSON.stringify(r));
  r = same(O('ΚΑΠΕΛΟ PENTAGON CREST TRUCKER CAP', 'PENTAGON', 'K13082-13083', 9.8), O('TRIAD CAP K13082', 'PENTAGON', 'K13082', 14.48));
  ok(r.match === 'similar' && /άλλο όνομα/.test(r.why), 'the same code under two model names: shown for a decision, never counted by itself', JSON.stringify(r));
  r = same(O('ΠΑΝΤΕΛΟΝΙ PENTAGON BDU ARCTIC PANTS K05068', 'PENTAGON', 'K05001-99', 48.9), O('BDU 2.0 K05001-2.0', 'PENTAGON', 'K05001-2.0', 37.28));
  ok(r.match !== 'exact', 'a title that names another code than its own code field (K05068 filed under K05001) is not matched by that code', JSON.stringify(r));
  {
    // the same valid EAN comes before «another brand» (audit 23/11, P1): the shop wrote the brand its own way
    const mk = require(APP + '/lib/market');
    const ean = '4046872183461';
    const ours = { name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT MOLLE OLIVE SMALL', brand: 'MIL-TEC', sku: '14002001', ean };
    ok(mk.score(ours, { name: 'Assault Pack Small Olive', brand: 'Sturm', ean }).match === 'exact' && mk.score(ours, { name: 'Assault Pack Small Olive', brand: 'Mil Tec', ean }).match === 'exact', 'the same EAN with the brand written another way (Sturm / Mil Tec for MIL-TEC) → the same product');
    const other = mk.score(ours, { name: 'Other Bag Black', brand: 'Helikon', ean });
    ok(other.match === 'similar' && /άλλη μάρκα/.test(other.why), 'the same EAN, another brand and no model word in common → «similar», for a person (a shop may copy a wrong EAN)', JSON.stringify(other));
    ok(mk.score(ours, { name: 'Assault Pack Small Olive', brand: 'Helikon' }).match === 'none', 'another brand without the EAN → not the same');
    ok(mk.sameBrand('MIL-TEC', 'Sturm Mil-Tec') && mk.sameBrand('MORAKNIV', 'Mora') && mk.sameBrand('5.11', '5.11 Tactical') && !mk.sameBrand('PENTAGON', 'HELIKON') && !mk.sameBrand('RIO', 'RIOT'), 'one brand in its several spellings; different brands stay apart');
  }
  r = same(O('ΔΙΠΛΗ ΓΕΜΙΣΤΗΡΟΘΗΚΗ PENTAGON DOUBLE MULTI POUCH RAL', 'PENTAGON', 'K17090-1', 16.9), O('PENTAGON DOUBLE MULTI POUCH', 'PENTAGON', 'K17090', 6.9));
  ok(r.match === 'similar' && /τιμή/.test(r.why), 'a price less than half of ours with only the base code in common → check first', JSON.stringify(r));
  r = same(O('ΓΥΑΛΙΑ SWISS EYE APACHE ΚΑΦΕ', 'SWISS EYE', 'SE - 40232', 49.8), O('Swiss Eye Apache', 'SWISS EYE', 'SE – 40231', 64.9));
  ok(r.match === 'similar', 'another colour with its own code and price (SE 40232 / SE 40231) is not the same', JSON.stringify(r));
  ok(r.ev && r.ev.includes('ίδια μάρκα'), 'every answer carries its proof in words (shown next to the offer)', JSON.stringify(r.ev));
  ok(market.codeBase('MORA-12210').base === 'MORA12210' && market.codeBase('8020860 Katadyn BeFree Gravity 10L').base === '8020860' && market.codeBase('Δυνατότητα προ-παραγγελίας') === null && market.codeBase('MORA-HD') === null, 'the base of a code is read from what shops really write in the code field');
  ok(market.gtinOf('6952506492404') === '6952506492404' && market.gtinOf('6952506492405') === '' && market.gtinOf('0844802310635') === '844802310635', 'an EAN counts only with a right check digit (a leading 0 does not matter)');

  section('Νέα προϊόντα: καθαρά ονόματα, ο κωδικός μόνο στο πεδίο του, χρώμα ως ιδιότητα');
  let d = drafts.fromExtract({ url: 'https://sup.example/p/1', host: 'sup.example', name: 'Βολίδες H&amp;N Silver Point 4.5mm', brand: 'H&amp;amp;N', price: 10, images: [] }, {});
  ok(d.title === 'ΒΟΛΙΔΕΣ H&N SILVER POINT 4.5MM' && d.fields.brand === 'H&N', 'a supplier page that sends H&amp;N gives a clean title and brand', d.title + ' / ' + d.fields.brand);
  d = drafts.fromExtract({ url: 'https://sup.example/p/2', host: 'sup.example', name: 'Pentagon Ranger 2.0 Pants K05007', brand: 'Pentagon', code: 'K05007', price: 69, images: [], variants: [{ size: 'M', color: 'Black', sku: 'K05007-01-M' }, { size: 'L', color: 'Black', sku: 'K05007-01-L' }] }, {});
  ok(!/K05007/.test(d.title) && d.sku === 'K05007', 'the supplier\'s code is not written into the title; it stays in the code field', d.title + ' / ' + d.sku);
  ok(!/K05007|Κωδικός/.test(d.short), 'nor into the short description (the text under the title)', d.short);
  const rows = wooexport.draftRows(d, 'sf');
  const attrsOf = (r) => [1, 2, 3, 4].map((n) => [r[`Attribute ${n} name`], r[`Attribute ${n} value(s)`]]).filter((x) => x[0]);
  ok(rows[0].Type === 'variable' && attrsOf(rows[0]).some(([, v]) => v === 'M, L') && rows.filter((r) => r.Type === 'variation').length === 2, 'sizes become a WooCommerce attribute with one variation each');
  ok(attrsOf(rows[0]).some(([, v]) => /ΜΑΥΡΟ|Black/i.test(v)), 'a product in one colour keeps the colour as an attribute (not only in the title)', JSON.stringify(attrsOf(rows[0])));
  // (the owner's decision 18/11/2026, as Google asks: each variation its own code — here the supplier's own code of that size)
  const vr = rows.filter((r) => r.Type === 'variation');
  ok(vr.every((r) => r.Parent === 'K05007' && attrsOf(r).length >= 1) && vr.map((r) => r.SKU).join() === 'K05007-01-M,K05007-01-L', 'each variation belongs to the product and has its own distinct code (the supplier\'s code of that size) and its size attribute', JSON.stringify(vr.map((r) => r.SKU)));
  require(APP + '/lib/settings').save({ variantSku: 'suffix' });
  ok(wooexport.draftRows(d, 'sf').filter((r) => r.Type === 'variation').every((r) => r.SKU), 'with «own code per size/colour» each variation gets its code');
  require(APP + '/lib/settings').save({ variantSku: 'same' });

  section('Έρευνα αγοράς: όλα τα προϊόντα, κατάστημα-κατάστημα, χωρίς να χάνεται η πρόοδος');
  {
    const now = new Date().toISOString();
    const W = (n, v) => { fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v)); store.forget(n); };
    W('competitors', ['cA', 'cB', 'cC'].map((id) => ({ id, name: 'shop-' + id, url: `https://${id}.example`, kind: 'woo', enabled: true })));
    W('competitors-meta', { seed: 99 });
    const mains = [...catalog.byId('sf').values()].filter((p) => p.type !== 'variation');
    const cat = (id, off) => W('comp-' + id, { kind: 'woo', at: now, products: mains.map((p, i) => ({ id: i, n: p.name, s: p.sku, b: p.brand, u: `https://${id}.example/p/${p.id}`, p: Math.round((p.price + off) * 100) / 100, pm: 0, r: 0, st: true, i: '', c: 'EUR' })) });
    cat('cA', 1); cat('cB', 2); cat('cC', 3);
    W('market', {}); W('market-meta', {}); W('market-progress', null);
    const shape = () => JSON.stringify(Object.entries(store.read('market', {})).sort().map(([k, e]) => [k, e.action, e.suggested, e.competitors.map((c) => [c.competitorId, c.price, c.match]).sort()]));
    const jobThatStopsAfter = (n) => { let stop = false; const log = []; return { log: (l) => log.push(l), lines: log, progress(d, t, m) { const x = /(\d+)\/(\d+) καταστήματα/.exec(m || ''); if (x && Number(x[1]) >= n) stop = true; }, cancelled: () => stop, signal: new AbortController().signal }; };
    let res = await market.run(null, null, { skipDownload: true });
    const wholeRun = shape();
    ok(res.done === mains.length && res.shops.complete && res.shops.done === 3, 'a whole run compares EVERY product (not a sample) with every shop', JSON.stringify(res));
    ok(res.withData >= mains.length - 3, 'and finds the offers of all three shops', String(res.withData));
    // stopped after the first shop
    W('market', {}); W('market-meta', {}); W('market-progress', null);
    const j1 = jobThatStopsAfter(1);
    res = await market.run(null, j1, { skipDownload: true });
    const saved = store.read('market', {});
    ok(res.stopped && res.shops.done === 1 && res.shops.of === 3 && !res.shops.complete, 'stopped in the middle: it says how far it got (1 of 3 shops)', JSON.stringify(res.shops));
    ok(Object.keys(saved).length >= mains.length - 3 && Object.values(saved).every((e) => e.competitors.every((c) => c.competitorId === 'cA')), 'what the first shop gave is already written down (nothing is lost)');
    ok(!store.read('market-meta', {}).lastRunDay && market.dailyDue() === false, 'the day is not marked as done, and the automatic run does not start again at once after a person stopped it');
    store.forgetAll(); // as after a restart of the program
    const j2 = jobThatStopsAfter(99);
    res = await market.run(null, j2, { skipDownload: true });
    ok(res.resumed === 1 && j2.lines.some((l) => /Συνέχεια από εκεί που είχε μείνει: 1 από 3/.test(l)), 'the next run goes on from where it was (also after a restart): the shop that was done is not compared again', JSON.stringify([res.resumed, j2.lines]));
    ok(shape() === wholeRun && res.shops.complete && store.read('market-meta', {}).lastRunDay, 'and ends with exactly the result of a run that was never stopped');
    // a shop is read again (new catalog): only that one is compared again
    cat('cB', 5);
    const before = store.read('market-progress', {}).done.cB;
    fs.writeFileSync(path.join(process.env.SFK_DATA, 'comp-cB.json'), JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(path.join(process.env.SFK_DATA, 'comp-cB.json'), 'utf8')), { at: new Date(Date.now() + 1000).toISOString() }))); store.forget('comp-cB');
    res = await market.run(null, null, { skipDownload: true });
    const anyB = Object.values(store.read('market', {})).map((e) => e.competitors.find((c) => c.competitorId === 'cB')).filter(Boolean);
    ok(res.resumed === 2 && store.read('market-progress', {}).done.cB !== before && anyB.length && anyB.filter((c) => c.match === 'exact').length > 50 && anyB.filter((c) => c.match === 'exact').every((c) => c.prevPrice != null), 'when one shop has a new catalog only that shop is compared again, and its price changes are noted', JSON.stringify([res.resumed, anyB.length]));
    // a shop taken off the list loses its offers; a shop that could not be read keeps its last ones
    W('competitors', ['cA', 'cB'].map((id) => ({ id, name: 'shop-' + id, url: `https://${id}.example`, kind: 'woo', enabled: true })));
    res = await market.run(null, null, { skipDownload: true });
    ok(Object.values(store.read('market', {})).every((e) => e.competitors.every((c) => c.competitorId !== 'cC')), 'a shop taken off the list no longer counts in any product');
  }

  section('Μάρκα, EAN, φωτογραφίες από πολλές πηγές: μόνο από καταστήματα με το ΙΔΙΟ προϊόν, με πηγή και σιγουριά');
  {
    const off = (shop, o) => Object.assign({ shop, competitorId: shop, url: `https://${shop}.example/p`, price: 20, inStock: true, match: 'exact', how: 'sku', ev: ['ίδιος κωδικός', 'ίδια μάρκα'], country: 'GR', seenAt: new Date().toISOString() }, o);
    const entry = (id, offers) => ({ at: new Date().toISOString(), name: catalog.byId('sf').get(id).name, competitors: offers, stats: { count: offers.length } });
    store.write('market', {
      'sf:14': entry(14, [off('a', { name: 'Lumos X100 φακός', brand: 'Lumos', ean: '4046872358951', img: 'https://a.example/wp-content/uploads/lumos-x100-black-300x300.jpg' }), off('b', { name: 'LUMOS X100', brand: 'LUMOS', ean: '4046872358951', img: 'https://b.example/img/lumos-x100-black.jpg' })]),
      'sf:15': entry(15, [off('a', { name: 'Pentagon Rush 8 Black', brand: 'Pentagon', ean: '5205550001117', how: 'sku', ev: ['ίδιος κωδικός μοντέλου (K16099)', 'ίδια μάρκα'] })]),
      'sf:16': entry(16, [off('a', { name: 'Pentagon Rush 8 Black', brand: 'Pentagon', ean: '5205550001117', how: 'sku', ev: ['ίδιος κωδικός μοντέλου (K16099)', 'ίδια μάρκα'] })]),
      'sf:5': entry(5, [off('c', { name: 'Opinel Carbon 07', brand: 'Opinel', ean: '3123840790010', how: 'words', ev: ['ίδια μάρκα', 'λέξεις μοντέλου: CARBON'] })]),
    });
    fixes.invalidate();
    const items = fixes.compute().items;
    const pick = (pid, field) => items.find((c) => c.site === 'sf' && c.pid === pid && c.field === field);
    const b14 = pick(14, 'brand');
    ok(b14 && /^lumos$/i.test(b14.to) && b14.source.kind === 'competitor' && (b14.sources || []).length === 1, 'a missing brand comes from the shops that have the same product (same code), each one named as a source', JSON.stringify(b14 && [b14.to, b14.source, b14.sources]));
    ok(b14 && b14.level === 'medium' && /Νέα μάρκα/.test(b14.why), 'a brand the shop has never used is only «look at it», even when two shops agree', b14 && b14.level);
    // a shop with WooCommerce «Brands» (24/11: «δεν εγκρίνει μάρκα»): the brand goes into the «Brands» column of the file
    {
      const sfp = catalog.load('sf').products; const keepSrc = sfp.map((x) => x.brandSource);
      for (const x of sfp) if (x.brand) x.brandSource = 'brands';
      const keepDec = store.read('fixes', {});
      fixes.invalidate();
      const bb = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 14 && c.field === 'brand');
      ok(bb && bb.exportable !== false && /στήλη «Brands»/.test(bb.why), 'with WooCommerce «Brands»: the brand proposal can be approved (it used to be «only to look at»)', JSON.stringify(bb && [bb.exportable, bb.why]));
      fixes.decide([bb.id], 'approved', 'test');
      const ex = fixes.exportFile('sf', 'test');
      const head = ex.csv.split('\n')[0];
      ok(/\bBrands\b/.test(head) && /Lumos|LUMOS/.test(ex.csv) && !/Attribute 1 name/.test(head), 'the file has a «Brands» column with the brand (not an attribute)', head);
      store.write('fixes', keepDec); sfp.forEach((x, i) => { x.brandSource = keepSrc[i]; }); fixes.invalidate();
    }
    const g14 = pick(14, 'gtin');
    ok(g14 && g14.to === '4046872358951' && g14.level === 'high' && /2 πηγές/.test(g14.why), 'the same EAN at two shops with the same code → sure', JSON.stringify(g14 && [g14.to, g14.level]));
    const i14 = pick(14, 'images');
    // (2 photos are «too few» now — fewer than the setting's 3 — so more are proposed; the source must be a sure one)
    ok(!i14 || (i14.to.length > 2 && i14.source && i14.source.url), 'a product with too few photos (2 of 3) gets more only from a named source', JSON.stringify(i14 && i14.source));
    const g15 = pick(15, 'gtin'), g16 = pick(16, 'gtin');
    ok(g15 && g15.to === '5205550001117' && !g16, 'only the base of the code in common: the EAN goes to the black bag (same colour), never to the olive one', JSON.stringify([g15 && g15.to, g16 && g16.to]));
    ok(!pick(5, 'gtin'), 'an offer matched by words only gives nothing (no EAN, no photo, no brand)');
    ok(items.filter((c) => ['brand', 'gtin', 'images'].includes(c.field)).every((c) => c.source && c.source.label && ['high', 'medium'].includes(c.level)), 'every such proposal has a source and a confidence');
    // codes (SKU) and photos from the matches of the research, ready for a yes
    const s14 = pick(14, 'sku');
    ok(!s14, 'a product that has a code gets no other one');
    store.write('market', {
      'sf:7': entry(7, [off('a', { name: 'Pentagon Zero Hour Poncho', brand: 'Pentagon', mpn: 'K07012-13', sku: '99881', how: 'words', ev: ['ίδια μάρκα', 'λέξεις μοντέλου: ZERO HOUR'], img: 'https://a.example/wp-content/uploads/k07012-poncho-300x300.jpg' }),
        off('b', { name: 'PENTAGON ZERO HOUR PONCHO', brand: 'PENTAGON', sku: 'K07012-13', how: 'words', ev: ['ίδια μάρκα', 'λέξεις μοντέλου: ZERO HOUR'], img: 'https://b.example/img/k07012-poncho.jpg' })]),
      'sf:6': entry(6, [off('c', { name: 'Morakniv Fire Kit', brand: 'Morakniv', sku: '3498.vs1', how: 'words', ev: ['ίδια μάρκα', 'λέξεις μοντέλου: FIRE KIT'] })]),
    });
    const c7 = catalog.byId('sf').get(7); const s7sku = c7.sku; c7.sku = ''; // as if it had none
    fixes.invalidate();
    const items2 = fixes.compute().items;
    const k7 = items2.find((c) => c.pid === 7 && c.field === 'sku');
    ok(k7 && k7.to === 'K07012-13' && k7.level === 'high' && (k7.sources || []).length === 1, 'a missing code comes from the research: two shops give the same maker code → sure, both named', JSON.stringify(k7 && [k7.to, k7.level, k7.source.label]));
    ok(!items2.find((c) => c.pid === 6 && c.field === 'sku'), 'a shop\'s own variation number («3498.vs1») is never proposed as our code');
    // codes approved under the old rules (before 19/11): looked at again, never put in a file by that approval (25/11)
    {
      const keep = store.read('fixes', {});
      store.write('fixes', Object.assign({}, keep, { [k7.id]: { status: 'approved', hash: k7.hash, at: '2026-11-17T10:00:00.000Z', by: 'alex' } }));
      fixes.invalidate();
      const old = fixes.compute().items.find((c) => c.id === k7.id);
      ok(old && old.status === 'pending' && old.oldRule, 'a code approved before the rules of 19/11: back to «waiting», marked «approved with an old rule»', JSON.stringify(old && [old.status, old.oldRule]));
      store.write('fixes', Object.assign({}, keep, { [k7.id]: { status: 'approved', hash: k7.hash, at: '2026-11-20T10:00:00.000Z', by: 'alex' } }));
      fixes.invalidate();
      ok(fixes.compute().items.find((c) => c.id === k7.id).status === 'approved', '…one approved after them stays approved');
      store.write('fixes', keep); fixes.invalidate();
    }
    // photos (24/11: «a photo of an olive product for a black one»): the listing's photo shows ONE colour
    {
      const ev = { how: 'ean', ev: ['ίδιο EAN 5205550001117'] };
      store.write('market', { 'sf:15': entry(15, [
        // a listing in several colours: we took the black price from it, its main photo may be the olive one
        off('m1', Object.assign({ name: 'Pentagon Rush 8', variant: 'Black', img: 'https://m1.example/rush8-main.jpg' }, ev)),
        off('m2', Object.assign({ name: 'Pentagon Rush 8', variant: 'Black', img: 'https://m2.example/rush8-main.jpg' }, ev)),
        // a title without colour, matched by words only
        off('w1', { name: 'Pentagon Rush 8 σακίδιο', how: 'words', ev: ['ίδια μάρκα', 'λέξεις μοντέλου: RUSH'], img: 'https://w1.example/rush8.jpg' }),
        // our colour in the title, but the FILE is the olive one
        off('f1', Object.assign({ name: 'Pentagon Rush 8 Black', img: 'https://f1.example/uploads/k16099-olive-1.jpg' }, ev)),
        off('f2', Object.assign({ name: 'Pentagon Rush 8 Black', img: 'https://f2.example/media/k16099-olive-1.jpg' }, ev)),
      ]) });
      fixes.invalidate();
      const im = fixes.compute().items.find((c) => c.pid === 15 && c.field === 'images');
      ok(!im || !im.to.some((u) => /rush8-main|w1\.example|olive/.test(u)), 'a black product never gets: the main photo of a listing in several colours, the photo of a title without colour matched by words, a file named «olive»', JSON.stringify(im && im.to));
      store.write('market', { 'sf:15': entry(15, [
        off('g1', Object.assign({ name: 'Pentagon Rush 8 Black', img: 'https://g1.example/uploads/k16099-01-black.jpg' }, ev)),
        off('g2', Object.assign({ name: 'PENTAGON RUSH 8 ΜΑΥΡΟ', img: 'https://g2.example/img/k16099-01-black.jpg' }, ev)),
      ]) });
      fixes.invalidate();
      const im2 = fixes.compute().items.find((c) => c.pid === 15 && c.field === 'images');
      ok(im2 && im2.to.some((u) => /k16099-01-black/.test(u)) && im2.level === 'high', 'the same black photo at two shops whose titles say black (same EAN) → proposed, sure', JSON.stringify(im2 && [im2.to, im2.level]));
      {
        const PC = require(APP + '/lib/photocheck');
        const ph = (im2.photos || [])[0];
        ok(ph && ph.category === 'right' && ph.src && /EAN/.test(ph.why), 'every proposed photo says its category, why and its source', JSON.stringify(ph));
      if (ph) {
        store.write(PC.VKEY, { items: { ['sf:15|' + ph.u]: { model: 'gemma3:4b', error: 'image_gone' } } });
        fixes.invalidate();
        const gone = fixes.compute().items.find((c) => c.pid === 15 && c.field === 'images');
        ok(!gone || !gone.to.includes(ph.u), 'a candidate returning 404 in the vision check is removed from image proposals', JSON.stringify(gone && gone.to));
        store.write(PC.VKEY, { items: {} }); fixes.invalidate();
      }
        const smp = PC.sample(10);
        ok(smp.rows.some((r) => r.k === 'sf:15' && r.url === ph.u && r.category === 'right'), 'the photo sample: the proposed photos one by one, with what the program said');
        PC.check({ k: 'sf:15', url: ph.u, category: 'other_colour', sample: true, prog: 'right' }, 'alex');
        fixes.invalidate();
        const im3x = fixes.compute().items.find((c) => c.pid === 15 && c.field === 'images');
        ok(!im3x || !im3x.to.includes(ph.u), 'a person said «another colour»: that photo is not proposed any more');
        const dsP = require(APP + '/lib/accuracy').domains().find((d) => d.id === 'photos');
        ok(dsP.main && dsP.main.basis === 'sample' && dsP.main.n === 1 && dsP.main.no === 1 && dsP.problems.some((p) => p.what === 'άλλο χρώμα'), 'the accuracy of photos is measured from these checks (its own domain), with the kind of mistake', JSON.stringify([dsP.main, dsP.problems]));
        PC.undo({ k: 'sf:15', url: ph.u });
        fixes.invalidate();
        const im3y = fixes.compute().items.find((c) => c.pid === 15 && c.field === 'images');
        ok(im3y && im3y.to.includes(ph.u), 'undo: proposed again as before');
      }
      // «μη μου προτείνει ίδιες φωτό συνέχεια» (25/11)
      {
        const PC = require(APP + '/lib/photocheck');
        const offer3 = (host, file) => off(host, { how: 'ean', ev: ['ίδιο EAN 5205550001117'], name: 'Pentagon Rush 8 Black', img: `https://${host}.example/img/${file}` });
        const setOffers = (list) => { store.write('market', { 'sf:15': entry(15, list) }); fixes.invalidate(); };
        const pick15 = () => fixes.compute().items.find((c) => c.pid === 15 && c.field === 'images');
        // (29/11 master §5.5) ONE shop, the same product by words only: no photo proposed (better none than a wrong one)
        setOffers([off('hw', { how: 'words', match: 'exact', ev: ['ίδια μάρκα και μοντέλο'], name: 'Pentagon Rush 8 Black', img: 'https://hw.example/img/rush8-words.jpg' })]);
        ok(!pick15() || !pick15().to.some((u) => /rush8-words/.test(u)), 'one shop that is the same product by words only: its photo is not proposed', JSON.stringify(pick15() && pick15().to));
        // …a shop measured as unreliable for photos (the person refused its photos again and again) gives none
        { const keepF = store.read('fixes', {}); const many = {}; for (let i = 0; i < 12; i++) many['sf:' + (900 + i) + ':images'] = { status: 'rejected', hash: 'x', at: new Date().toISOString(), fd: 'images', src: 'h9.example' };
          store.write('fixes', Object.assign({}, keepF, many));
          setOffers([offer3('h9', 'rush8-black-z.jpg'), offer3('h8', 'rush8-black-z.jpg')]);
          const z = pick15();
          ok(!z || !z.sources.some((x) => /h9/.test(x.label)) && !/h9/.test(z.source.label), 'a shop whose photos were refused 12 out of 12 times: its photos are not used (it still counts for codes and prices)', JSON.stringify(z && [z.source, z.sources]));
          store.write('fixes', keepF); }
        setOffers([offer3('h1', 'rush8-black-a.jpg'), offer3('h2', 'rush8-black-a.jpg')]);
        const a = pick15();
        fixes.decide([a.id], 'rejected', 'alex');
        const ra = pick15();
        ok(ra && ra.status === 'rejected' && /δεν ξαναπροτείνονται/.test(ra.why), 'a rejected photo proposal stays visible in «Απορρίφθηκαν» (so it can be taken back)', JSON.stringify(ra && [ra.status, ra.why]));
        fixes.decide([a.id], 'pending', 'alex');
        ok((pick15() || {}).to && pick15().to.some((u) => /rush8-black-a/.test(u)), 'undo of a rejection: its photos can be proposed again');
        fixes.decide([pick15().id], 'rejected', 'alex');
        // the research finds one more photo: the proposal changes — the rejected photo must NOT come back with it
        setOffers([offer3('h1', 'rush8-black-a.jpg'), offer3('h2', 'rush8-black-a.jpg'), offer3('h3', 'rush8-black-b.jpg'), offer3('h4', 'rush8-black-b.jpg')]);
        const b = pick15();
        ok(b && b.status === 'pending' && b.to.some((u) => /rush8-black-b/.test(u)) && !b.to.some((u) => /rush8-black-a/.test(u)), 'a rejected photo does not come back when the proposal changes (only the new one is proposed)', JSON.stringify(b && b.to));
        fixes.decide([b.id], 'approved', 'alex');
        // one more photo found after the approval: the approved proposal stays exactly as approved (not again «waiting» with the same photos)
        setOffers([offer3('h3', 'rush8-black-b.jpg'), offer3('h4', 'rush8-black-b.jpg'), offer3('h5', 'rush8-black-c.jpg'), offer3('h6', 'rush8-black-c.jpg')]);
        const c2 = pick15();
        ok(c2 && c2.status === 'approved' && c2.to.join() === b.to.join() && /περιμένει να μπει στο site/.test(c2.why), 'an approved photo proposal stays as it was approved until the site has the photos (no new version with the same photos)', JSON.stringify(c2 && [c2.status, c2.to]));
        fixes.decide([c2.id], 'pending', 'alex');
        require(APP + '/lib/photocheck').forgetFromFixes('sf:15');
        // the site already has the photo under the name WordPress gave it on import (…-1.jpg, …-scaled.jpg)
        const p15 = catalog.byId('sf').get(15); const keepI = p15.images;
        p15.images = keepI.concat(['https://shop.example/wp-content/uploads/rush8-black-a-1.jpg']);
        setOffers([offer3('h1', 'rush8-black-a.jpg'), offer3('h2', 'rush8-black-a.jpg')]);
        const w = pick15();
        ok(!w || !w.to.filter((u) => !p15.images.includes(u)).some((u) => /rush8-black-a\.jpg/.test(u)), 'a photo the site already has under its WordPress name (…-1.jpg) is not proposed again', JSON.stringify(w && w.to));
        p15.images = keepI;
        ok(PC.gallery({ name: 'X ΜΑΥΡΟ', images: [] }, [{ u: 'https://a.gr/k-black-1.jpg', exact: true, proof: 'ean', title: 'X Black' }, { u: 'https://a.gr/k-black-2.jpg', exact: true, proof: 'ean', title: 'X Black' }]).take.length === 2, 'two photos of a gallery (…-1, …-2) are two photos, not a duplicate');
        store.write('market', {}); fixes.invalidate();
        // «να μην είναι ίδιες» (28/11): the same PICTURE under other names is known by what it looks like
        const PH = require(APP + '/lib/photohash');
        const FX = require('path').join(__dirname, 'fixtures', 'photos');
        const hb = (f) => Object.assign(PH.hashBuffer(require('fs').readFileSync(require('path').join(FX, f))), { at: new Date().toISOString() });
        PH.put('https://h1.example/img/IMG_1234.jpg', hb('bag-maker.jpg'));
        PH.put('https://h3.example/img/mil-tec-36l-black.jpg', hb('bag-shop-small.jpg'));
        PH.put('https://h5.example/img/side-black.jpg', hb('bag-side.jpg'));
        PH.put('https://shop.example/wp-content/uploads/ours-front.jpg', hb('bag-shop-small.jpg'));
        const exB = { exact: true, proof: 'ean', title: 'Pentagon Rush 8 Black' };
        const gB = PC.gallery({ name: 'PENTAGON RUSH 8 ΜΑΥΡΟ', images: [] }, [Object.assign({ u: 'https://h1.example/img/IMG_1234.jpg' }, exB), Object.assign({ u: 'https://h3.example/img/mil-tec-36l-black.jpg' }, exB), Object.assign({ u: 'https://h5.example/img/side-black.jpg' }, exB)]);
        ok(gB.take.map((r) => r.u).join() === 'https://h1.example/img/IMG_1234.jpg,https://h5.example/img/side-black.jpg' && gB.left.length === 1 && gB.left[0].category === 'duplicate' && gB.left[0].of === 'https://h1.example/img/IMG_1234.jpg',
          'the same photo at two shops with other file names → proposed once; the other side of the product is kept', JSON.stringify([gB.take.map((r) => r.u), gB.left]));
        const gO = PC.gallery({ name: 'PENTAGON RUSH 8 ΜΑΥΡΟ', images: ['https://shop.example/wp-content/uploads/ours-front.jpg'] }, [Object.assign({ u: 'https://h1.example/img/IMG_1234.jpg' }, exB)]);
        ok(!gO.take.length && /ήδη το site/.test(gO.left[0].why), 'a photo the site already has (another name, another size) is not proposed', JSON.stringify(gO.left));
        // (14/12 «μου δείχνει ξανά και ξανά τις ίδιες φωτογραφίες») a photo already answered «no» comes back under another
        // address (another shop's name for the same picture, or a thumbnail): it is not proposed again
        const no = { 'https://h1.example/img/IMG_1234.jpg': { verdict: 'no', category: 'rejected' } };
        const gN = PC.gallery({ name: 'PENTAGON RUSH 8 ΜΑΥΡΟ', images: [] }, [Object.assign({ u: 'https://h3.example/img/mil-tec-36l-black.jpg' }, exB), Object.assign({ u: 'https://h1.example/img/IMG_1234-300x300.jpg' }, exB)], { checks: no });
        ok(!gN.take.length && gN.left.every((r) => r.person), 'φωτογραφία που απορρίφθηκε δεν ξαναπροτείνεται σε άλλο URL (perceptual hash) ή άλλο μέγεθος', JSON.stringify([gN.take, gN.left]));
        // one by one: approved with some proposed photos out and one added → the choice goes to the file; what was taken
        // out does not come back; «Αναίρεση» gives it back
        setOffers([offer3('h1', 'rush8-black-a.jpg'), offer3('h2', 'rush8-black-a.jpg'), offer3('h3', 'rush8-black-b.jpg'), offer3('h4', 'rush8-black-b.jpg')]);
        const e1 = pick15();
        const aU = e1.to.find((u) => /black-a/.test(u)), bU = e1.to.find((u) => /black-b/.test(u));
        ok(aU && bU, 'two new photos proposed', JSON.stringify(e1.to));
        let threw = '';
        try { fixes.decide([e1.id], 'approved', 'alex', { images: [] }); } catch (e) { threw = e.message; }
        try { fixes.decide([e1.id], 'approved', 'alex', { images: ['javascript:alert(1)'] }); } catch (e) { threw += ' | ' + e.message; }
        ok(/τουλάχιστον μία/.test(threw) && /Μη έγκυρη/.test(threw), 'no empty choice, no address that is not a picture address', threw);
        const mine = 'https://maker.example/media/rush8-black-front.jpg';
        fixes.decide([e1.id], 'approved', 'alex', { images: e1.from.concat([bU, mine]) });
        const e2 = pick15();
        ok(e2.status === 'approved' && e2.edited && e2.to.includes(bU) && e2.to.includes(mine) && !e2.to.includes(aU), 'approved with the person\'s choice: what goes into the file', JSON.stringify(e2 && [e2.status, e2.to]));
        ok((require(APP + '/lib/store').read(PC.KEY, {}).items || {})['sf:15|' + aU], 'the photo taken out is remembered as «no» for this product');
        fixes.decide([e2.id], 'pending', 'alex');
        const e3 = pick15();
        ok(e3.status === 'pending' && e3.to.includes(aU) && !(require(APP + '/lib/store').read(PC.KEY, {}).items || {})['sf:15|' + aU], 'undo: everything as the program proposed it, the «no» forgotten', JSON.stringify(e3 && e3.to));
        // «θέλω πλήρως τροποποιήσεις παντού» (28/11): the person writes brand / code / EAN / category / price
        {
          const err = (f, v) => { try { fixes.setManual('sf', 15, f, v, 'alex'); return ''; } catch (e) { return e.message; } };
          ok(/EAN δεν είναι σωστό/.test(err('gtin', '5205550001118')) && /κενά/.test(err('sku', 'K 16099')) && /κατηγορία του site/.test(err('cats', 999999)) && /μικρότερη/.test(err('price', { regular: 10, sale: 12 })) && /μάρκα/.test(err('brand', '  ')),
            'what a person writes is checked: the EAN check digit, a code without spaces, a category that exists, sale below the regular price');
          const catId = require(APP + '/lib/catalog').categoryIndex('sf').cats[0].id;
          fixes.setManual('sf', 15, 'brand', 'Pentagon Tactical', 'alex');
          fixes.setManual('sf', 15, 'gtin', '5205550001117', 'alex');
          fixes.setManual('sf', 15, 'cats', { id: catId }, 'alex');
          fixes.setManual('sf', 15, 'price', { regular: '59,90', sale: '' }, 'alex');
          fixes.invalidate();
          const mine = fixes.compute().items.filter((c) => c.pid === 15 && c.manual);
          const by = Object.fromEntries(mine.map((c) => [c.field, c]));
          ok(by.brand && by.brand.to === 'Pentagon Tactical' && by.gtin.to === '5205550001117' && by.cats.to.id === catId && by.cats.to.path && by.price.to.regular === 59.9 && by.price.to.sale === 0 && mine.every((c) => c.status === 'approved' && /εσένα|alex/.test(c.source.label)),
            'brand, EAN, category (from the site\'s list), price written by the person: approved, with «από εσένα» as the source', JSON.stringify(mine.map((c) => [c.field, c.to, c.status])));
          const csv = fixes.exportFile('sf', 'alex');
          { const bad = require('./csvgolden').invariants(csv.csv); ok(bad.length === 0, 'the hand-written changes CSV keeps every rule of a WooCommerce import', bad.slice(0, 5).join(' · ')); }
          ok(csv && csv.count >= 1, 'and they go into the WooCommerce file like any approved change');
          // the history that cannot be changed silently (APPROVAL_WORKFLOW ΣΤ1–ΣΤ3)
          const DL = require(APP + '/lib/decisionlog');
          const hist = DL.forProduct('sf', 15);
          const hb = hist.find((x) => x.field === 'brand');
          ok(hb && hb.to === 'Pentagon Tactical' && hb.from === 'PENTAGON' && hb.hand && hb.by === 'alex' && hb.mech === 'άνθρωπος' && hb.hash && hist.some((x) => x.field === 'cats' && x.fromRaw && x.toRaw && x.toRaw.id === catId),
            'every change is a line of the product\'s history: field, before → after, by hand, who, the mechanism, chained', JSON.stringify(hb));
          ok(DL.verify().ok, 'the chain is whole');
          const restored = fixes.setManual('sf', 15, hb.field, hb.fromRaw, 'alex');
          ok(restored.to === 'PENTAGON' && DL.forProduct('sf', 15)[0].to === 'PENTAGON', '«Επαναφορά»: the earlier value comes back as a change of its own (approved, written in the history as a new line)');
          // someone changes a line afterwards (straight in the data): the system says so
          const mk = DL.monthKey(new Date());
          const keep = JSON.parse(JSON.stringify(store.read(mk)));
          store.update(mk, { rows: [] }, (d) => { d.rows[0].to = 'ΑΛΛΟ'; return d; });
          const bad = DL.verify();
          ok(!bad.ok && /άλλαξε/.test(bad.broken.why), 'a line changed afterwards breaks the chain (shown in Σύστημα as ΚΡΙΣΙΜΟ)', JSON.stringify(bad));
          store.write(mk, keep);
          ok(DL.verify().ok, 'restored → whole again');
          // (29/11 master §3) an approval and newer data: never silently «waiting» again, never silently overwritten
          {
            const P2 = catalog.byId('sf').get(2); const keepName = P2.name;
            const n2 = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 2 && c.field === 'name');
            fixes.decide([n2.id], 'approved', 'alex');
            P2.name = keepName + ' 25ΤΕΜ'; fixes.refreshProduct('sf', 2);
            const n2b = fixes.compute().items.find((c) => c.id === n2.id);
            const vw = fixes.view({ status: 'pending', state: 'contra', site: 'sf' });
            const shown = vw.cards.flatMap((cd) => cd.changes).find((c) => c.id === n2.id);
            ok(n2b.status === 'pending' && n2b.prior && n2b.prior.status === 'approved' && n2b.prior.tv === n2.to && vw.counts.contra >= 1 && shown && shown.prior.differs && /αντικαθίσταται/.test(shown.prior.consequence),
              'approved, then the data changed: the new proposal waits WITH the earlier decision (what, when, who, what changes if taken)', JSON.stringify(shown && shown.prior));
            fixes.keepPrior(n2.id, 'alex');
            const n2c = fixes.compute().items.find((c) => c.id === n2.id);
            ok(n2c.status === 'approved' && n2c.edited && n2c.to === n2.to && !n2c.review, '«Κράτα την παλιά απόφαση»: the earlier value stays approved (as the person\'s own)', JSON.stringify([n2c.status, n2c.to]));
            P2.name = keepName + ' 10ΤΕΜ'; fixes.refreshProduct('sf', 2);
            const n2d = fixes.compute().items.find((c) => c.id === n2.id);
            ok(n2d.status === 'approved' && n2d.to === n2.to && n2d.review && n2d.review.to !== n2.to && fixes.view({ status: 'approved', state: 'review', site: 'sf' }).counts.review >= 1,
              'a value the person wrote is never changed by itself: a newer, different finding is shown next to it', JSON.stringify(n2d.review));
            fixes.ackReview(n2.id);
            ok(!fixes.compute().items.find((c) => c.id === n2.id).review, '«Κράτα τη δική μου»: that finding is not shown again');
            P2.name = keepName + ' 5ΤΕΜ'; fixes.refreshProduct('sf', 2);
            const before = fixes.compute().items.find((c) => c.id === n2.id);
            fixes.takeNew(n2.id, 'alex');
            const n2e = fixes.compute().items.find((c) => c.id === n2.id);
            ok(before.review && n2e.status === 'approved' && !n2e.edited && n2e.to === before.review.to && DL.forProduct('sf', 2)[0].status === 'approved', '«Δέξου το νέο»: the program\'s newer value, a line of the history', JSON.stringify([n2e.status, n2e.to]));
            P2.name = keepName; fixes.refreshProduct('sf', 2);
            fixes.decide([n2.id], 'pending', 'alex');
            ok(fixes.compute().items.find((c) => c.id === n2.id).status === 'pending' && fixes.compute().items.find((c) => c.id === n2.id).to === n2.to, 'back as it was (undo)');
            // (29/11 master §7.2) the description's heading follows the title; the rest stays
            {
              const P2b = catalog.byId('sf').get(2); const keepD = P2b.desc;
              // (15/12) a heading never loses an accent: with no accented form anywhere (the shop's or the product's own
              // text) there is no card; the product's own text gives «Φυσίγγια», «Βόλα»
              P2b.desc = '<h2>Winchester Super-X 27 Βολα</h2><p>Κείμενο που μένει ίδιο, με τα χαρακτηριστικά του.</p>'; fixes.refreshProduct('sf', 2);
              const dh0 = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 2 && c.field === 'desc');
              ok(!dh0, 'a heading that would lose its accents («Φυσιγγια … Βολα») is not proposed', dh0 && dh0.to.html);
              P2b.desc = '<h2>Winchester Super-X 27 Βολα</h2><p>Κείμενο που μένει ίδιο, με τα χαρακτηριστικά του: φυσίγγια με 27 βόλα.</p>'; fixes.refreshProduct('sf', 2);
              const dh = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 2 && c.field === 'desc');
              ok(dh && /^<h2>Φυσίγγια Winchester Super-X 27 Βόλα<\/h2>/.test(dh.to.html), 'the accents of the product\'s own text', dh && dh.to.html);
              ok(dh && dh.headingOnly && /^<h2>Φυσιγγια Winchester Super-X 27 Βολα<\/h2><p>Κειμενο που μενει ιδιο/i.test(U.stripTonos(dh.to.html)) && /ακολουθεί τον τίτλο/.test(dh.why), 'the title changes → the heading of the description follows it (Title Case); the text after it stays', dh && dh.to.html);
              // (14/12 «είναι ακριβώς ίδια λέξη»: «… Hammer:» → «… Hammer») only a colon apart: no proposal
              const same = (dh.to.html.match(/^<h2>([^<]+)<\/h2>/) || [])[1] || '';
              P2b.desc = `<h2>${same}:</h2><p>Κείμενο που μένει ίδιο.</p>`; fixes.refreshProduct('sf', 2);
              const dh2 = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 2 && c.field === 'desc' && c.headingOnly);
              ok(same && !dh2, 'heading = title but for a colon (or comma, brackets): no «heading follows the title» card', dh2 && dh2.why);
              P2b.desc = keepD; fixes.refreshProduct('sf', 2);
            }
            // (29/11 master §9.3) a new product that is already there: by a variation's code, the same product under
            // another title, the same model in another colour (a family: said, not held)
            {
              const D = require(APP + '/lib/drafts');
              const p15 = catalog.byId('sf').get(15);
              const dv = D.duplicates({ title: 'ΚΑΤΙ ΑΛΛΟ', code: '', variations: [{ sku: p15.sku }], fields: { brand: '' } });
              const words = p15.name.split(' ');
              const dx = D.duplicates({ title: words.slice(1).concat(words[0]).join(' '), code: '', variations: [], fields: { brand: p15.brand } });
              const df = D.duplicates({ title: p15.name.replace(/ΜΑΥΡΟ|BLACK/, 'COYOTE'), code: '', variations: [], fields: { brand: p15.brand } });
              const dol = D.duplicates({ title: p15.name.replace(/ΜΑΥΡΟ|BLACK/, 'ΛΑΔΙ'), code: '', variations: [], fields: { brand: p15.brand } });
              ok(dol.some((x) => x.id === 16 && x.strong), 'ΛΑΔΙ = the OLIVE product already on the site (the same colour in another language): already there', JSON.stringify(dol));
              ok(dv.some((x) => x.site === 'sf' && x.id === 15 && x.strong && /παραλλαγής/.test(x.how)), 'a new product whose variation has our code: «already there» (the export is held)', JSON.stringify(dv));
              ok(dx.some((x) => x.id === 15 && x.strong && /άλλος τίτλος/.test(x.how)), 'the same product under another title (brand + model + colour): already there', JSON.stringify(dx) + ' ' + p15.name);
              ok(df.some((x) => x.id === 15 && x.family && !x.strong), 'the same model in another colour: said as a family (maybe a variation of it), not held', JSON.stringify(df));
            }
            // (29/11 master §10) the last check before the file: what must not go to the site is kept out, said why
            {
              const P7 = catalog.byId('sf').get(7);
              const other = catalog.load('sf').products.find((x) => x.type !== 'variation' && x.sku && x.id !== 15 && x.id !== 7);
              const fake = (field, to, extra) => Object.assign({ id: 'sf:15:' + field, site: 'sf', pid: 15, name: 'X', field, label: field, to, status: 'approved' }, extra || {});
              const g = fixes.exportGate('sf', [
                fake('gtin', '5205550001118'), fake('sku', other.sku), fake('name', 'ΣΑΚΙΔΙΟ PENTAGON RUSH 8 ' + catalog.byId('sf').get(15).sku), fake('name', 'Σακίδιο Pentagon'),
                fake('price', { regular: 10, sale: 12 }), fake('desc', { html: '<p>x</p>' }), fake('gtin', '5205550001117'), fake('name', 'ΣΑΚΙΔΙΟ PENTAGON RUSH 8 ΜΑΥΡΟ', { review: { to: 'Y' } }),
              ]);
              const why = g.blocked.map((x) => x.field + ':' + x.why).join(' | ');
              ok(g.blocked.length === 6 && /ψηφίο ελέγχου/.test(why) && /άλλο προϊόν/.test(why) && /γράφει τον κωδικό/.test(why) && /πεζά/.test(why) && /προσφοράς/.test(why) && /κενή/.test(why) && g.ok.length === 1 && g.held.length === 1,
                'the last check: a wrong EAN check digit, a code another product has, the code in the title, lower case, a sale above the price, an empty description → kept out; a newer finding → waits for the person', why);
              require(APP + '/lib/photocheck').check({ k: 'sf:15', url: 'https://bad.example/olive.jpg', category: 'other_colour' }, 'alex');
              const g2 = fixes.exportGate('sf', [fake('images', ['https://bad.example/olive.jpg'])]);
              ok(g2.blocked.length === 1 && /άλλο χρώμα/.test(g2.blocked[0].why), 'a photo the person marked «another colour» never goes to the site, even if approved');
              void P7;
            }
            // (29/11 master §12) «Υγεία καταλόγου»: counts with their total, the products behind, compared with the one before
            {
              const CH = require(APP + '/lib/cataloghealth');
              const v1 = CH.run();
              const P15 = catalog.byId('sf').get(15); const keepB = P15.brand; P15.brand = '';
              const v2 = CH.run();
              const nb = v2.metrics.find((m) => m.id === 'no-brand');
              const items = CH.items('no-brand', 'sf');
              ok(v1.measured && v2.total > 0 && nb.n === v1.metrics.find((m) => m.id === 'no-brand').n + 1 && nb.trend === 'worse' && nb.before === nb.n - 1 && items.items.some((x) => x.id === 15),
                'two measurements: «χωρίς μάρκα» one more → «επιδείνωση (ήταν …)», and the product is in its list', JSON.stringify(nb));
              P15.brand = keepB;
              const v3 = CH.run();
              ok(v3.metrics.find((m) => m.id === 'no-brand').trend === 'better' && v3.metrics.every((m) => ['better', 'worse', 'same', 'none', 'unknown'].includes(m.trend)) && v3.metrics.length >= 18, 'brand back → «βελτίωση»; every figure has its trend');
              ok(['brand-conflict', 'brand-added-wrong'].every((id) => { const m = v3.metrics.find((x) => x.id === id); return m && m.n != null && !m.error; }), 'the brand field against the title, and the brands the program wrote in wrongly: measured (30/11)', JSON.stringify(v3.metrics.filter((x) => /^brand/.test(x.id))));
            }
            // why it was refused (29/11 master §11): kept on the decision, counted per source and field
            {
              const r2 = fixes.compute().items.find((c) => c.id === n2.id);
              fixes.decide([r2.id], 'rejected', 'alex');
              let e1 = ''; try { fixes.setReason(r2.id, 'nonsense', 'alex'); } catch (e) { e1 = e.message; }
              fixes.setReason(r2.id, 'wrong_colour', 'alex');
              const rr = fixes.compute().items.find((c) => c.id === n2.id);
              ok(/Άγνωστος/.test(e1) && rr.status === 'rejected' && rr.why0 === 'wrong_colour' && store.read('fixes', {})[n2.id].why === 'wrong_colour', 'why a change was refused (wrong colour…) is kept with the decision; an unknown reason is not');
              fixes.decide([r2.id], 'pending', 'alex');
            }
            // «Έλεγχος ξανά»: only what the internet can confirm, per product; the rules are checked anyway
            const plan = fixes.recheckPlan({ keys: ['sf:15'] });
            ok(plan.keys.join() === 'sf:15' && plan.needs['sf:15'].includes('ean') && plan.needs['sf:15'].includes('price') && plan.rules >= 1, '«Έλεγχος ξανά» of a product: research for EAN / price (approved), the category by the rules', JSON.stringify(plan));
          }
          ok(fixes.ONE_BY_ONE.has('gtin') && fixes.ONE_BY_ONE.has('sku') && fixes.ONE_BY_ONE.has('price') && !fixes.ONE_BY_ONE.has('name'), 'codes, EAN and prices are never approved in bulk («Έγκριση όλων των σίγουρων» leaves them one by one)');
          // «Πρόσφατα» (29/11): newest first, what each line is now, «Αναίρεση» while it stands
          const rec = DL.recent({ q: 'rush', n: 50 });
          const rb = rec.find((x) => x.pid === 15 && x.field === 'brand');
          ok(rb && rb.latest && rb.canUndo && rec.filter((x) => x.pid === 15 && x.field === 'brand' && !x.latest).every((x) => !x.canUndo) && DL.recent({ field: 'gtin', n: 50 }).every((x) => x.field === 'gtin'),
            '«Πρόσφατα»: the newest line of a change can be taken back; the older ones say «changed later»; the filter by field', JSON.stringify(rb));
          fixes.decide(['sf:15:brand'], 'pending', 'alex');
          fixes.invalidate();
          ok(!fixes.compute().items.some((c) => c.pid === 15 && c.field === 'brand' && c.manual) && !((store.read('fixes-manual', {}) || {})['sf:15'] || {}).brand && DL.recent({ n: 5 })[0].status === 'undo',
            '«Αναίρεση» of a value written by hand: the value is forgotten (it does not come back as a proposal), a line «αναιρέθηκε»');
          // one kind at a time (29/11): never codes or prices; the titles: all the sure ones and nothing else
          let thrown = '';
          try { fixes.approveSure('', '', 'alex', 'sku'); } catch (e) { thrown = e.message; }
          ok(/ένα-ένα/.test(thrown) && fixes.BULK_FIELDS.has('gtin') && !fixes.BULK_FIELDS.has('price'), 'bulk by kind: EAN / brands / titles only — codes and prices stay one by one');
          const nameN = fixes.sureOf('name', '').length;
          const before = fixes.compute().items.filter((c) => c.status === 'approved' && c.field !== 'name').length;
          const rn = fixes.approveSure('', '', 'alex', 'name');
          ok(rn.count === nameN && !fixes.sureOf('name', '').length && fixes.compute().items.filter((c) => c.status === 'approved' && c.field !== 'name').length === before, 'all the sure titles approved, nothing of another kind', JSON.stringify([rn, nameN]));
          ok(fixes.eanProof([{ kind: 'supplier', label: 'X' }]) === 'supplier' && fixes.eanProof([{ kind: 'web', label: 'a.gr (…)' }, { kind: 'web', label: 'b.gr (…)' }]) === 'shops2' && fixes.eanProof([{ kind: 'web', label: 'a.gr (…)' }, { kind: 'web', label: 'b.gr (…)' }], true) === 'weak' && fixes.eanProof([{ kind: 'web', label: 'a.gr x' }, { kind: 'web', label: 'a.gr y' }]) === 'one',
            'what an EAN rests on: the supplier · 2 shops · 2 shops without a colour in the title · the same shop twice = one');
          ok(/Ελλάδα/.test(fixes.gs1Of('5201234567890')) && /Γερμανία/.test(fixes.gs1Of('4006381333931')) && /ΗΠΑ/.test(fixes.gs1Of('012345678905')) && /Κίνα/.test(fixes.gs1Of('6901234567892')) && /EAN-8/.test(fixes.gs1Of('12345670')),
            'where an EAN was registered (GS1 prefix): Greece 520, Germany 400, USA 0, China 690, EAN-8');
          // «Δεδομένα για ανάλυση»: the numbers, never a name of a user or a secret
          const pk = require(APP + '/lib/analysis').pack({ version: 't' });
          ok(pk.json.length > 200 && !/alex/i.test(pk.json) && /Χρήστης 1/.test(pk.json) && JSON.parse(pk.json).decisions.last.length > 0 && JSON.parse(pk.json).proposals.byField,
            'the file for analysis: proposals, decisions, learning, research — the users become «Χρήστης 1»', pk.json.slice(0, 200));
          ok(require(APP + '/lib/analysis').clean({ a: 'postgres://u:p@h/db x', token: 'abc', b: 'x@y.gr' }).a === '[μυστικό] x' && require(APP + '/lib/analysis').clean({ token: 'abc' }).token === undefined && require(APP + '/lib/analysis').clean({ b: 'mail x@y.gr' }).b === 'mail [email]',
            'no database address, token or e-mail ever goes into it');
          // an edit of a proposal of the program: the person's value wins
          store.update('fixes-manual', {}, (d) => { delete d['sf:15']; return d; });
          fixes.invalidate();
        }
        PH.reset(); require(APP + '/lib/store').write(PH.KEY, { items: {} });
        store.write('market', {}); fixes.invalidate();
      }
      // the supplier's item of ANOTHER colour of the model: its text fits, its photos do not
      store.write('market', {});
      const keepEc = store.read('enrich-cache', null);
      store.write('enrich-cache', { products: { 'sf:15': { at: new Date().toISOString(), src: { kind: 'supplier', label: 'Αντιπρόσωπος · κωδικός', level: 'high' }, data: { name: 'PENTAGON RUSH 8 OLIVE', brand: 'PENTAGON', descHtml: '<p>' + 'Σακίδιο ημέρας 8 λίτρων. '.repeat(8) + '</p>', images: ['https://sup.example/k16099-06-a.jpg', 'https://sup.example/k16099-06-b.jpg'], features: [] } } }, pages: {} });
      fixes.invalidate();
      const im3 = fixes.compute().items.find((c) => c.pid === 15 && c.field === 'images');
      ok(!im3 || !im3.to.some((u) => /sup\.example/.test(u)), 'the supplier\'s OLIVE item matched to our BLACK product: no photos from it', JSON.stringify(im3 && im3.to));
      store.write('enrich-cache', keepEc || { products: {}, pages: {} });
      // every candidate photo on its own (25/11 §1): a category per photo, never one score
      {
        const PC = require(APP + '/lib/photocheck');
        const ours = { name: 'ΣΑΚΙΔΙΟ PENTAGON KYLER 36L ΜΑΥΡΟ', images: ['https://shop.example/wp-content/uploads/kyler-main-600x600.jpg'] };
        const cl = (u, ctx) => PC.classify(ours, u, Object.assign({ ourKeys: new Set(ours.images.map(PC.keyOf)) }, ctx || {})).category;
        const ex = { exact: true, proof: 'ean', title: 'Pentagon Kyler 36L Black' };
        ok(cl('https://a.gr/img/k16110-olive-1.jpg', ex) === 'other_colour' && cl('https://a.gr/img/kyler-a.jpg', { exact: true, proof: 'ean', title: 'Pentagon Kyler 36L Coyote' }) === 'other_colour' && cl('https://a.gr/img/kyler.jpg', Object.assign({ multi: true }, ex)) === 'other_colour',
          'another colour: in the file name · in the page title · the main photo of a page in several colours');
        ok(cl('https://a.gr/img/kyler-pro-black.jpg', ex) === 'other_version' && cl('https://a.gr/img/kyler-mk2.jpg', ex) === 'other_version', 'another edition (PRO / MK2) that ours is not');
        ok(cl('https://a.gr/img/kyler-spare-strap.jpg', ex) === 'accessory' && cl('https://a.gr/img/kyler-black-box.jpg', ex) === 'packaging' && cl('https://a.gr/img/size-chart-bags.jpg', ex) === 'generic', 'an accessory / spare part · the box · a size chart (not the product)');
        ok(cl('https://b.gr/x/kyler-main.jpg', ex) === 'duplicate' && cl('https://a.gr/img/kyler-black-150x150.jpg', ex) === 'poor', 'our own photo at another address / size · a thumbnail too small');
        ok(cl('https://a.gr/img/kyler-black-1.jpg', ex) === 'right' && cl('https://a.gr/img/kyler-1.jpg', { proof: 'words', title: 'Pentagon Kyler 36L Black' }) === 'maybe' && cl('https://a.gr/img/kyler-2.jpg', { exact: true, proof: 'ean', title: 'Pentagon Kyler 36L' }) === 'maybe',
          'the right product and colour (EAN + black) · by words only: «confirm it» · our title says a colour, theirs none: «confirm it»');
        const g = PC.gallery(ours, [
          { u: 'https://a.gr/img/kyler-black-box.jpg', exact: true, proof: 'ean', title: 'Pentagon Kyler 36L Black' },
          { u: 'https://a.gr/img/kyler-black-1.jpg', exact: true, proof: 'ean', title: 'Pentagon Kyler 36L Black' },
          { u: 'https://a.gr/img/kyler-black-1-1024x1024.jpg', exact: true, proof: 'ean', title: 'Pentagon Kyler 36L Black' },
          { u: 'https://a.gr/img/kyler-olive-1.jpg', exact: true, proof: 'ean', title: 'Pentagon Kyler 36L Black' },
          { u: 'https://a.gr/img/kyler-black-detail-zip.jpg', exact: true, proof: 'ean', title: 'Pentagon Kyler 36L Black' },
        ]);
        ok(g.take.map((x) => x.u.split('/').pop()).join() === 'kyler-black-1.jpg,kyler-black-detail-zip.jpg,kyler-black-box.jpg' && g.left.map((x) => x.category).sort().join() === 'duplicate,other_colour',
          'a gallery for our variant: the right ones first, a detail kept, the box last; the same photo at another size and the olive one left out (with why)', JSON.stringify([g.take.map((x) => x.u.split('/').pop()), g.left.map((x) => x.category)]));
        const g2 = PC.gallery(ours, [{ u: 'https://a.gr/img/kyler-black-1.jpg', exact: true, proof: 'ean', title: 'x' }], { checks: { 'https://a.gr/img/kyler-black-1.jpg': { verdict: 'no', category: 'other_version' } } });
        ok(!g2.take.length && g2.left[0].person && /Το είπες εσύ/.test(g2.left[0].why), 'a person said «another edition»: that photo is never proposed again');
      }
      ok(fixes.otherColourPhoto({ name: 'ΣΑΚΙΔΙΟ PENTAGON RUSH 8 ΜΑΥΡΟ' }, 'https://x/k16099-olive-2_1024x.jpg') && !fixes.otherColourPhoto({ name: 'ΣΑΚΙΔΙΟ PENTAGON RUSH 8 ΜΑΥΡΟ' }, 'https://x/k16099-black.jpg') && !fixes.otherColourPhoto({ name: 'ΣΑΚΙΔΙΟ PENTAGON RUSH 8' }, 'https://x/olive.jpg'),
        'a file name that says another colour is never used (our title has no colour: nothing to compare, nothing dropped)');
    }
    c7.sku = s7sku;
    store.write('market', {}); fixes.invalidate();
    // codes from the internet: shops that show the SAME product, the code sure only when two of them agree
    {
      const cf = require(APP + '/lib/codefind');
      const pages = {
        'https://shop-a.example/p/1': { name: 'H&N Silver Point 4.5mm (400pcs)', brand: 'H&N', code: 'HN-SP45-400', ean: '4046872358951', price: 9.9, currency: 'EUR', images: ['https://shop-a.example/i.jpg'] },
        'https://shop-b.example/x': { name: 'ΒΟΛΙΔΕΣ H&N SILVER POINT 4.5mm 400 τεμ.', brand: 'H&N', code: 'HN-SP45-400', ean: '4046872358951', price: 10.5, currency: 'EUR', images: [] },
        'https://shop-c.example/y': { name: 'H&N Baracuda Match 4.5mm (400pcs)', brand: 'H&N', code: 'HN-BM45', ean: '', price: 12, currency: 'EUR', images: [] },
        'https://shop.example/p/267335': { name: 'ΒΟΛΙΔΕΣ H&N SILVER POINT 4.5mm (400pcs)', brand: 'H&N', code: 'OURS', ean: '', price: 9, currency: 'EUR', images: [] },
      };
      const io = { own: new Set(['shop.example']), search: async () => Object.keys(pages).map((url) => ({ url, title: '' })), page: async (url) => Object.assign({ url }, pages[url]) };
      const it = { k: 'sf:267335', name: 'ΒΟΛΙΔΕΣ H&N SILVER POINT 4.5mm (400pcs)', brand: 'H&N', price: 9 };
      const r = await cf.lookUp(it, io);
      ok(r.hits.length === 2 && r.hits.every((x) => /shop-[ab]/.test(x.host)), 'only shop pages with the SAME product count (another model and our own site are left out)', JSON.stringify(r.hits.map((x) => x.host)));
      cf.save({ 'sf:267335': r });
      fixes.invalidate();
      const items4 = fixes.compute().items;
      const w1 = items4.find((c) => c.site === 'sf' && c.pid === 267335 && c.field === 'sku');
      ok(w1 && w1.to === 'HN-SP45-400' && w1.level === 'high' && (w1.sources || []).length === 1 && /internet/.test(w1.source.label), 'a code given by two shops of the internet with the same product → sure, both named', JSON.stringify(w1 && [w1.to, w1.level, w1.source.label]));
      cf.save({ 'sf:267335': { hits: r.hits.slice(0, 1), read: 1 } });
      fixes.invalidate();
      const w2 = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 267335 && c.field === 'sku');
      ok(w2 && w2.level === 'medium' && /μία μόνο πηγή/i.test(w2.why) && /χειροκίνητη επιβεβαίωση/.test(w2.why), 'one shop only → «look at it» (medium)', JSON.stringify(w2 && [w2.level]));
      ok(!fixes.compute().items.some((c) => c.field === 'sku' && /^S[FT]-\d/.test(String(c.to))), 'no invented codes: only codes found somewhere');
      ok(cf.suggestedShops(1).some((x) => x.host === 'shop-a.example') && !cf.suggestedShops(1).some((x) => x.host === 'shop.example'), 'the shops that sell our products are kept as proposals for the price research (never our own site)');
      {
        const market = require(APP + '/lib/market');
        const keepC = store.read('competitors', []);
        const sug = cf.suggestedShops(1).map((x) => ({ url: x.url, name: x.host }));
        const b = market.addCompetitors(sug.concat([{ url: sug[0].url, name: 'again' }, { url: '', name: 'x' }]));
        ok(b.added.length === sug.length && b.skipped.length === 2 && cf.suggestedShops(1).length === 0 && market.competitors().filter((c) => /shop-a\.example/.test(c.url)).length === 1,
          'the suggested shops are added to the competitors in one go: none twice, a broken one is said, then they are no longer suggested', JSON.stringify([b.added.length, sug.length, b.skipped]));
        store.write('competitors', keepC);
      }
      // photos: the same file at two shops of the internet with the same product = the maker's photo → sure
      const hp = catalog.byId('sf').get(267335); const keepImgs = hp.images; hp.images = [];
      const ph = (host, u, more) => Object.assign({}, r.hits[0], { host, url: `https://${host}/p`, images: [u].concat(more || []), img: u });
      cf.save({ 'sf:267335': { read: 2, hits: [ph('shop-a.example', 'https://shop-a.example/wp-content/uploads/hn-silver-point-sp45a-300x300.jpg', ['https://shop-a.example/wp-content/uploads/hn-silver-point-sp45b.jpg']), ph('shop-b.example', 'https://shop-b.example/img/hn-silver-point-sp45a.jpg', ['https://shop-b.example/img/hn-silver-point-sp45b.jpg'])] } });
      fixes.invalidate();
      const im = fixes.compute().items.find((c) => c.site === 'sf' && c.pid === 267335 && c.field === 'images');
      ok(im && im.level === 'high' && im.to.length === 2 && !im.to.some((u) => /300x300/.test(u)) && /internet/.test(JSON.stringify([im.source, im.sources])), 'a product without photos gets the photos found at two shops of the internet with the same product (full size, both views) → sure', JSON.stringify(im && [im.to, im.level]));
      hp.images = keepImgs;
      // our code, searched with the brand: a page with the same code counts even when the titles are written otherwise
      const qs = cf.queriesOf({ name: 'ΘΗΚΗ SAFARILAND 6360', brand: 'SAFARILAND', sku: '6360-832-411' });
      ok(qs[0] === 'SAFARILAND 6360-832-411' && qs.length >= 2, 'the searches: brand + our code first, then the title, then brand + model', JSON.stringify(qs));
      const r3 = await cf.lookUp({ k: 'sf:191690', name: 'ΘΗΚΗ SAFARILAND 6360', brand: 'SAFARILAND', sku: '6360-832-411', price: 150 }, { own: new Set(), search: async () => [{ url: 'https://gun.example/a' }], page: async (url) => ({ url, name: 'Safariland Model 6360 ALS/SLS Mid-Ride Level III Retention Duty Holster', brand: 'Safariland', code: '6360-832-411', ean: '', price: 160, currency: 'EUR', images: [] }) });
      ok(r3.hits.length === 1 && r3.hits[0].how === 'code', 'a shop page with our own code is the same product (even with a longer title)', JSON.stringify(r3.hits.map((x) => x.how)));
      store.write('web-codes', {}); fixes.invalidate();
    }
    // the sizes / colours: the product's code and the value, in Latin letters, each one unique
    const fakeC = { skus: { sf: new Set(['K07014XL']), st: new Set() }, vars: { sf: new Map([[50, [
      { id: 51, type: 'variation', parent: 50, varLabel: 'Μέγεθος: XL', sku: '' }, { id: 52, type: 'variation', parent: 50, varLabel: 'Μέγεθος: 43 (UK8 1/2), Χρώμα: Μαύρο', sku: '' },
      { id: 53, type: 'variation', parent: 50, varLabel: '', sku: '' }, { id: 54, type: 'variation', parent: 50, varLabel: 'Μέγεθος: L', sku: 'K07014-L' }]]]) } };
    // the owner's test plan (19/11/2026): NO code made from ours (no K07014-XL, no P-B-10-M) — a size / colour gets a code
    // only when other shops show that very size / colour with it, two independent sites at least
    require(APP + '/lib/settings').save({ variantSku: 'suffix' });
    ok(fixes.variationCodes(fakeC, 'sf', { id: 50 }, 'K07014', []).length === 0, 'no sources → no code for the sizes / colours (nothing like K07014-XL / K07014-MAVRO is made up)');
    const ev = (host, list) => ({ host, url: `https://${host}/p`, variants: list });
    const twoShops = [ev('a.gr', [{ size: 'XL', sku: 'K07014-XL-01' }, { size: 'L', sku: 'K07014-L' }]), ev('b.gr', [{ size: 'XL', sku: 'K07014-XL-01' }])];
    const vc = fixes.variationCodes(fakeC, 'sf', { id: 50 }, 'K07014', twoShops);
    ok(vc.length === 1 && vc[0].id === 51 && vc[0].sku === 'K07014-XL-01' && vc[0].srcs.map((x) => x.host).join() === 'a.gr,b.gr', 'the XL gets the code two shops show for the XL, with both sources', JSON.stringify(vc));
    ok(fixes.variationCodes(fakeC, 'sf', { id: 50 }, 'K07014', twoShops.slice(0, 1)).length === 0, 'one shop only → no code (an uncertain finding)');
    ok(fixes.variationCodes(fakeC, 'sf', { id: 50 }, 'K07014', [ev('a.gr', [{ size: 'XL', sku: 'K07014-XL-01' }]), ev('a.gr', [{ size: 'XL', sku: 'K07014-XL-01' }])]).length === 0, 'two pages of ONE site are one source, not two');
    require(APP + '/lib/settings').save({ variantSku: 'same' });
    ok(fixes.variationCodes(fakeC, 'sf', { id: 50 }, 'K07014', twoShops).length === 0, '«no codes for sizes / colours» → none at all');
    require(APP + '/lib/settings').save({ variantSku: 'suffix' });
    // codes that are not codes: the moment of a WordPress copy at their end, or the same code twice
    const junkC = { skus: { sf: new Set(), st: new Set() }, vars: { sf: new Map([[60, [
      { id: 61, type: 'variation', parent: 60, varLabel: 'Μεγεθος: 58', sku: '58-1756480828' }, { id: 62, type: 'variation', parent: 60, varLabel: 'Μεγεθος: 56', sku: '56-1758873781' }, { id: 63, type: 'variation', parent: 60, varLabel: 'Μεγεθος: 54', sku: 'K05068-54' }]]]) } };
    ok(fixes.variationCodes(junkC, 'sf', { id: 60 }, 'K05068', []).length === 0, 'the real «58-1756480828» of the site is NOT turned into K05068-58 (no sources)');
    // «one code for the whole product»: the codes that are not codes go (shown as the product's code) — none is made
    const uni = fixes.unifyCodes(junkC, 'sf', { id: 60 }, 'K05068', []);
    ok(uni.length === 3 && uni.every((v) => v.sku === '') && uni.map((v) => v.was).sort().join() === '56-1758873781,58-1756480828,K05068-54', 'BDU ARCTIC: 58-1756480828, 56-1758873781 and K05068-54 (our code + size) → one code for all (none made)', JSON.stringify(uni));
    ok(fixes.unifyCodes(junkC, 'sf', { id: 60 }, 'K05068', [{ id: 61 }]).length === 2, 'a size with a real code from ≥2 shops is left to that proposal');
    const ck = require(APP + '/lib/checks');
    const tctx = { codes: new Set(['K05068']), brands: new Set(['PENTAGON', 'NITECORE']) };
    ok(ck.codesInTitle('ΠΑΝΤΕΛΟΝΙ PENTAGON BDU ARCTIC PANTS K05068', { sku: 'K05001-2.0-MC-1', brand: 'PENTAGON' }, tctx).join() === 'K05068', 'a code inside a title is found (K05068 of the BDU ARCTIC pants)');
    ok(!ck.codesInTitle('ΦΑΚΟΣ NITECORE MULTI TASK HYBRID MH40PRO', { sku: 'MH40PRO', brand: 'NITECORE' }, tctx).length && !ck.codesInTitle('ΦΥΣΙΓΓΙΑ RIO ROYAL STAR 32GR', { sku: '' }, tctx).length, 'the model name (MH40PRO) and units (32GR) stay in the title');
    // (24/11, the real BDU ARCTIC of the site: 44-4147, 46-68529, 52-2151 were not caught; its own code is the MULTICAM's + «-1»)
    ok(fixes.sizeJunk({ sku: '44-4147', varLabel: 'Μεγεθος: 44' }) && fixes.sizeJunk({ sku: '46-68529', varLabel: 'Μεγεθος: 46' }) && fixes.sizeJunk({ sku: '58-1756480828', varLabel: 'Μεγεθος: 58' }) && !fixes.sizeJunk({ sku: 'K05001-44', varLabel: 'Μεγεθος: 44' }) && !fixes.sizeJunk({ sku: 'BK-ACH', varLabel: 'Μεγεθος: Large' }), 'a size\'s «code» that is the size and a number (44-4147) is not a code; a real code with the size stays');
    const U2 = require(APP + '/lib/util');
    const owner = { skuOwner: { sf: new Map([[U2.normSku('K05001-2.0-MC'), { id: 194747, sku: 'K05001-2.0-MC', name: 'ΠΑΝΤΕΛΟΝΙ PENTAGON BDU 2.0 MULTICAM K05001-2.0-MC' }]]) } };
    const cp = fixes.copiedFrom(owner, 'sf', { id: 265580, sku: 'K05001-2.0-MC-1' });
    ok(cp && cp.id === 194747 && !fixes.copiedFrom(owner, 'sf', { id: 194747, sku: 'K05001-2.0-MC' }) && !fixes.copiedFrom(owner, 'sf', { id: 9, sku: 'K05068-1' }) && !fixes.copiedFrom({ skuOwner: { sf: new Map([['K17140STL', { id: 1, sku: 'K17140-STL' }]]) } }, 'sf', { id: 2, sku: 'K17140-STL-01' }), 'the code of another product with «-1» (a WordPress copy) is found: the ARCTIC pants carry the MULTICAM\'s code', JSON.stringify(cp));
    ok(ck.codesInTitle('ΠΑΝΤΕΛΟΝΙ PENTAGON BDU ARCTIC PANTS K05068', { sku: 'K05001-2.0-MC-1', brand: 'PENTAGON' }, { codes: new Set(), brands: new Set(['PENTAGON']) }).join() === 'K05068' && !ck.codesInTitle('ΠΙΣΤΟΛΙ COLT M1911 A1', { sku: '', brand: 'COLT' }, { codes: new Set(), brands: new Set(['COLT']) }).length, 'a maker\'s item number in a title is found by its shape (K05068), also when no product has it; a model (M1911) stays');
    ok(fixes.originOf({ source: { kind: 'supplier' } }) === 'sources' && fixes.originOf({ source: { kind: 'rule', label: 'Κανόνες τίτλων' }, field: 'name' }) === 'rules' && fixes.originOf({ source: { kind: 'rule', label: 'Από παρόμοια προϊόντα του καταστήματος' } }) === 'infer' && fixes.originOf({ source: { kind: 'site' } }) === 'site' && fixes.originOf({ source: { kind: 'manual' } }) === 'mine', 'every proposal says where it comes from: rules · data of the site · suppliers & other sites · worked out · yours');
    ok(fixes.junkSku('Δυνατότητα προ-παραγγελίας – Άφιξη αρχές Δεκεμβρίου 2026') && fixes.junkSku('RELEASE OCTOBER 2026') && !fixes.junkSku('NB20000 GEN3') && !fixes.junkSku('EDC07 Black'), 'a sentence typed in the code field is not a code («Δυνατότητα προ-παραγγελίας…», «RELEASE OCTOBER 2026»); a model with a word stays');
    ok(fixes.junkSku('K16107-1755357657').base === 'K16107' && fixes.junkSku('Mora-1755379572') && !fixes.junkSku('14002001') && !fixes.junkSku('K05001-2.0-MC-1'), 'a code with the date of a copy at its end is told apart from a real code');
  }

  // ---------- P2-2: τα «μαθημένα» (accents + είδη) από ΜΙΑ διαδρομή των καταλόγων ----------
  section('Μαθαίνω από τους καταλόγους: μία διαδρομή, ίδιο αρχείο με την παλιά υλοποίηση');
  {
    const GREEK_WORDS = require(APP + '/lib/greekwords');
    // ΑΝΕΞΑΡΤΗΤΗ ΑΝΑΦΟΡΑ της ΠΑΛΙΑΣ λογικής — αντιγραμμένη εδώ, δεν καλεί το learnedGen του catalog.js:
    // δύο χωριστές διαδρομές (sf → st, κατηγορίες πριν από τα προϊόντα), όριο 6.001 προϊόντων ανά site για τα accents.
    // Κάθε αλλαγή στο catalog.js που θα άλλαζε το αποτέλεσμα φαίνεται εδώ.
    const OLD_STOP = new Set(['THE', 'AND', 'FOR', 'WITH', 'PRO', 'NEW', 'MINI', 'MAX', 'PLUS', 'LITE', 'GEN', 'EDITION', 'SET', 'KIT', 'BLACK', 'WHITE', 'GREEN', 'OLIVE', 'COYOTE', 'BROWN', 'GREY', 'GRAY', 'TAN', 'KHAKI', 'NAVY', 'BLUE', 'RED', 'SAND', 'MULTICAM', 'WOODLAND', 'CAMO', 'LED', 'USB']);
    function oldAccents() {
      const counts = new Map();
      for (const site of ['sf', 'st']) {
        const c = catalog.load(site);
        for (const cat of c.categories) U.learnAccents(cat.name, counts);
        let n = 0;
        for (const p of c.products) {
          if (p.type === 'variation') continue;
          if (n++ > 6000) break;
          U.learnAccents(U.stripTags(p.desc).slice(0, 3000) + ' ' + U.stripTags(p.short), counts);
        }
      }
      return Object.fromEntries(U.accentMapFrom(counts, GREEK_WORDS));
    }
    function oldTypes() {
      const votes = new Map(), first = new Map(), anyPos = new Map();
      for (const site of ['sf', 'st']) {
        for (const p of catalog.load(site).products) {
          if (p.type === 'variation') continue;
          const w = U.greekUpper(p.name).split(' ');
          if (!w[0] || !/[\u0370-\u03ff]/.test(w[0]) || w[0].length < 3) continue;
          const type = w[0];
          first.set(type, (first.get(type) || 0) + 1);
          for (const x of new Set(w)) if (/^[\u0391-\u03a9]{3,}$/.test(x)) anyPos.set(x, (anyPos.get(x) || 0) + 1);
          const brandToks = new Set(U.greekUpper(p.brand || '').split(/[\s\-.]+/));
          const seen = new Set();
          for (const t of w.slice(1)) {
            const k = t.replace(/[^A-Z]/g, '');
            if (k.length < 3 || k !== t.replace(/[-.,()\/"']/g, '') || OLD_STOP.has(k) || brandToks.has(k) || seen.has(k)) continue;
            seen.add(k);
            let m = votes.get(k);
            if (!m) { m = new Map(); votes.set(k, m); }
            m.set(type, (m.get(type) || 0) + 1);
          }
        }
      }
      const map = {};
      for (const [k, m] of votes) {
        let tot = 0, best = '', bn = 0;
        for (const [t, n] of m) { tot += n; if (n > bn) { bn = n; best = t; } }
        if (tot >= 3 && bn / tot >= 0.6) map[k] = { type: best, share: Math.round((bn / tot) * 100) / 100, n: tot };
      }
      const list = [...first.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([t]) => t);
      const nouns = [...first.entries()].filter(([t, n]) => n >= 8 && n / (anyPos.get(t) || n) >= 0.6).sort((a, b) => b[1] - a[1]).map(([t]) => t);
      return { map, list, nouns };
    }
    const storedTypes = () => { const t = store.read('types', {}); return { map: t.map, list: t.list, nouns: t.nouns }; }; // (χωρίς το «at»: η ώρα δεν συγκρίνεται)

    // (α) Ο κατάλογος που υπάρχει ήδη (έχει αποθηκευτεί μόνο το sf): ίδιο αρχείο με την παλιά υλοποίηση
    ok(JSON.stringify(store.read('accents', {})) === JSON.stringify(oldAccents()), 'accents (ένα site): ίδιο αρχείο — και ίδια σειρά κλειδιών — με την παλιά υλοποίηση');
    ok(JSON.stringify(storedTypes()) === JSON.stringify(oldTypes()), 'είδη (ένα site): ίδιος πίνακας με την παλιά υλοποίηση');

    // (β) Συνθετικός κατάλογος πάνω από το όριο: 6.350 κύρια προϊόντα στο sf, 300 στο st. Τα τελευταία 50 του sf
    // έχουν είδος («ΟΨΙΜΟΣ») που υπάρχει ΜΟΝΟ μετά το όριο των accents: τα είδη πρέπει να το μάθουν, τα accents όχι.
    const school = (n, prefix) => {
      const out = [];
      const heads = ['ΜΠΟΥΦΑΝ', 'ΠΑΝΤΕΛΟΝΙ', 'ΣΑΚΙΔΙΟ', 'ΓΑΝΤΙΑ'];
      for (let i = 0; i < n; i++) {
        const head = i >= 6300 ? 'ΟΨΙΜΟΣ' : heads[i % 4];
        out.push({
          id: 900000 + i, type: 'simple', parent: 0, name: head + ' PENTAGON MODEL' + prefix + i, brand: 'PENTAGON',
          sku: prefix + '-' + i, slug: prefix + i, cats: [11], catNames: ['Ρουχισμός'], regular: 50, sale: 0, price: 50, priceMax: 0,
          inStock: true, purchasable: true, status: 'publish', attrs: [], images: [], thumb: '', variations: [],
          short: '<p>Σύντομη περιγραφή.</p>',
          desc: '<p>' + 'Ποιοτικό προϊόν για καθημερινή και επαγγελματική χρήση, με ανθεκτικά υλικά και προσεγμένες ραφές. '.repeat(5) + '</p>',
        });
        if (i % 100 === 0) out.push({ id: 800000 + i, type: 'variation', parent: 900000 + i, name: 'ΠΑΡΑΛΛΑΓΗ', sku: '', regular: 50, sale: 0, price: 50, cats: [11], attrs: [] });
      }
      return out;
    };
    const manyCats = () => CATS.map((c) => ({ id: c.id, name: c.name, slug: c.slug, parent: c.parent, count: c.count, url: '' }));
    const bigSf = school(6350, 'sf'), bigSt = school(300, 'st');
    const saveBig = (site, products, batch) => catalog.saveCatalogAsync(site, { source: 'api', products, categories: manyCats(), info: { seo: 'yoast' }, meta: { mode: 'full', engine: 2, withVariations: true } }, null, batch ? { batch } : undefined);
    await saveBig('sf', bigSf);
    await saveBig('st', bigSt);

    // (γ) Πόσα προϊόντα αγγίζει κάθε στάδιο, μετρημένο (όχι χρόνοι): accents = κατηγορίες + 6.001 του sf + 300 του st,
    //     είδη = ΟΛΑ τα κύρια προϊόντα (2 κλήσεις ανά προϊόν: όνομα + μάρκα), δηλαδή και μετά το όριο.
    const C = { acc: 0, up: 0 };
    const lA = U.learnAccents, gU = U.greekUpper;
    U.learnAccents = (t, m) => { C.acc++; return lA(t, m); };
    U.greekUpper = (s) => { C.up++; return gU(s); };
    try { await saveBig('st', bigSt); } finally { U.learnAccents = lA; U.greekUpper = gU; }
    const nCats = manyCats().length; // (η ίδια λίστα κατηγοριών και στα δύο sites)
    ok(C.acc === nCats * 2 + 6001 + 300, `accents: ${nCats * 2} κατηγορίες + 6.001 προϊόντα του sf (όριο) + 300 του st`, String(C.acc));
    ok(C.up === 2 * (6350 + 300), 'είδη: και τα 6.650 κύρια προϊόντα, και όσα είναι μετά το όριο των accents', String(C.up));
    ok((storedTypes().list || []).includes('ΟΨΙΜΟΣ'), 'τα είδη έμαθαν είδος που υπάρχει ΜΟΝΟ μετά το όριο των accents');

    // (δ) Ίδιο αρχείο με την ανεξάρτητη αναφορά, τώρα με δύο sites και πάνω από το όριο
    ok(JSON.stringify(store.read('accents', {})) === JSON.stringify(oldAccents()), 'accents (δύο sites, πάνω από το όριο): ίδιο αρχείο με την παλιά υλοποίηση');
    ok(JSON.stringify(storedTypes()) === JSON.stringify(oldTypes()), 'είδη (δύο sites, πάνω από το όριο): ίδιος πίνακας με την παλιά υλοποίηση');

    // (ε) Η συχνότητα των yield μένει ίδια — και οι παραλλαγές δεν προσθέτουν yield
    const yields = (gen) => { let y = 0; for (;;) { const r = gen.next(); if (r.done) return y; y++; } };
    // (οι γεννήτριες γράφουν και τα δύο αρχεία στο τέλος: τελευταία τρέχει η ενιαία, ώστε το τέλος να είναι το σωστό)
    const yAcc = yields(catalog._learnedGen({ accents: true, types: false }));
    ok(yAcc === 6001 + 300, 'accents μόνα: ένα yield ανά προϊόν που διαβάζεται (6.001 sf + 300 st), σταματούν στο όριο', String(yAcc));
    const yTyp = yields(catalog._learnedGen({ accents: false, types: true }));
    ok(yTyp === 6350 + 300, 'είδη μόνα: ένα yield ανά κύριο προϊόν και των δύο sites, χωρίς τις παραλλαγές', String(yTyp));
    const yBoth = yields(catalog._learnedGen());
    ok(yBoth === 6350 + 300, 'και τα δύο μαζί: όσα και τα είδη (το όριο των accents δεν κόβει τη διαδρομή), χωρίς τις παραλλαγές', String(yBoth));
    ok(JSON.stringify(store.read('accents', {})) === JSON.stringify(oldAccents()) && JSON.stringify(storedTypes()) === JSON.stringify(oldTypes()), 'μετά και τις τρεις διαδρομές: τα αρχεία είναι πάλι αυτά της παλιάς υλοποίησης');

    // ---------- P2-3: τα κοινά (accents, είδη, byId, σύνδεσμοι, αριθμοί) ΜΙΑ φορά ανά sync δύο site ----------
    // Ντετερμινιστικοί μετρητές: πόσες φορές γράφτηκε κάθε αρχείο, πόσες φορές διαβάστηκαν οι σύνδεσμοι
    // (μία ανά linksGen) και πόσα προϊόντα αγγίχτηκαν. Καμία μέτρηση χρόνου.
    const measure = () => {
      const C = { accents: 0, types: 0, meta: 0, links: 0, acc: 0, up: 0, verAt: null };
      const w = store.write, r = store.read, lA = U.learnAccents, gU = U.greekUpper;
      store.write = function (k, v) {
        // η στιγμή που ξεκινά η κοινή εργασία: τα δύο αρχεία καταλόγων πρέπει να είναι ήδη γραμμένα (ίδιες εκδόσεις)
        if (k === 'accents') { C.accents++; if (!C.verAt) C.verAt = { sf: store.ver('catalog-sf'), st: store.ver('catalog-st') }; }
        else if (k === 'types') C.types++;
        else if (k === 'catalog-meta') C.meta++;
        return w.call(store, k, v);
      };
      store.read = function (k, d) { if (k === 'links') C.links++; return r.call(store, k, d); };
      U.learnAccents = (t, m) => { C.acc++; return lA(t, m); };
      U.greekUpper = (s) => { C.up++; return gU(s); };
      C.stop = () => { store.write = w; store.read = r; U.learnAccents = lA; U.greekUpper = gU; return C; };
      return C;
    };
    // μία διαδρομή και των δύο καταλόγων (όπως στο P2-2: όνομα και μάρκα για κάθε κύριο προϊόν)
    const ONE = { acc: nCats * 2 + 6001 + 300, up: 2 * (6350 + 300) };
    const right = () => JSON.stringify(store.read('accents', {})) === JSON.stringify(oldAccents()) && JSON.stringify(storedTypes()) === JSON.stringify(oldTypes());

    // (1) Δύο σκέτα save, χωρίς batch: η κοινή εργασία γίνεται δύο φορές — η βάση σύγκρισης
    let m = measure();
    await saveBig('sf', bigSf); await saveBig('st', bigSt);
    m.stop();
    ok(m.accents === 2 && m.types === 2 && m.meta === 2 && m.links === 2, 'χωρίς batch: accents / είδη / αριθμοί / σύνδεσμοι δύο φορές (μία ανά save)', [m.accents, m.types, m.meta, m.links].join('/'));
    ok(m.acc === 2 * ONE.acc && m.up === 2 * ONE.up, 'χωρίς batch: τα προϊόντα διαβάζονται δύο φορές από κάθε στάδιο', `${m.acc}/${m.up}`);

    // (2) Sync δύο site (όπως στη διαδρομή: και τα δύο save, μετά ένα flush)
    m = measure();
    const h = catalog.beginBatch();
    ok(h.savedCount() === 0 && (await h.flush()).ran === false, 'flush χωρίς αποθηκευμένο κατάλογο: δεν κάνει τίποτα');
    await Promise.all([saveBig('sf', bigSf, h), saveBig('st', bigSt, h)]);
    const ver = { sf: store.ver('catalog-sf'), st: store.ver('catalog-st') };
    ok(h.savedCount() === 2, 'το batch είδε και τις δύο αποθηκεύσεις', String(h.savedCount()));
    ok(m.accents === 0 && m.types === 0 && m.meta === 0 && m.links === 0, 'μετά τις δύο αποθηκεύσεις: ΚΑΜΙΑ κοινή εργασία δεν έχει τρέξει ακόμη (είναι του job, μετά την τελευταία)', [m.accents, m.types, m.meta, m.links].join('/'));
    const r1 = await h.flush();
    ok(r1.ran && !r1.error, 'το flush έτρεξε χωρίς σφάλμα', r1.error);
    ok(m.accents === 1 && m.types === 1 && m.meta === 1 && m.links === 1, 'flush: accents / είδη / αριθμοί / σύνδεσμοι ΜΙΑ φορά', [m.accents, m.types, m.meta, m.links].join('/'));
    ok(m.acc === ONE.acc && m.up === ONE.up, 'flush: μία διαδρομή των δύο καταλόγων — τα μισά από πριν', `${m.acc}/${m.up}`);
    ok(JSON.stringify(m.verAt) === JSON.stringify(ver), 'η κοινή εργασία ξεκίνησε αφού ΚΑΙ ΟΙ ΔΥΟ κατάλογοι ήταν γραμμένοι', JSON.stringify(m.verAt) + ' ≠ ' + JSON.stringify(ver));
    const r1b = await h.flush();
    ok(r1b === r1 && m.accents === 1 && m.up === ONE.up, 'δεύτερο flush: η ίδια απάντηση, καμία νέα δουλειά (δεν ξανατρέχει)', [m.accents, m.up].join('/'));
    ok(right(), 'μετά το flush: ίδια αρχεία με την ανεξάρτητη αναφορά της παλιάς υλοποίησης');
    const mapSf = catalog.byId('sf'), mapSt = catalog.byId('st');
    ok(mapSf.size === 6414 && mapSt.size === 303, 'μετά το flush: το byId και των δύο sites είναι το ΝΕΟ (release ανά site, ένα χτίσιμο)', `${mapSf.size}/${mapSt.size}`);
    m.stop();

    // (3) Ένα save χωρίς batch: ακριβώς όπως πριν (μία κοινή εργασία, σωστά αρχεία)
    m = measure();
    await saveBig('sf', bigSf);
    m.stop();
    ok(m.accents === 1 && m.types === 1 && m.meta === 1 && m.links === 1 && m.acc === ONE.acc && m.up === ONE.up, 'ένα save χωρίς batch: μία κοινή εργασία, όπως πάντα', [m.accents, m.types, m.meta, m.links].join('/'));
    ok(right(), 'ένα save χωρίς batch: ίδια αρχεία με την παλιά υλοποίηση');

    // (4) Το ένα site αποτυγχάνει: το άλλο (γραμμένο) ενημερώνεται κανονικά, τίποτα δεν χάνεται
    const h4 = catalog.beginBatch();
    await saveBig('sf', bigSf, h4);
    let failed = null;
    try { await catalog.saveCatalogAsync('st', { source: 'api', products: 'όχι λίστα', categories: [], info: {} }, null, { batch: h4 }); } catch (e) { failed = e; }
    ok(!!failed && h4.savedCount() === 1, 'μερική αποτυχία: το δεύτερο site δεν γράφτηκε, το batch ξέρει ότι γράφτηκε ένα', String(h4.savedCount()));
    const r4 = await h4.flush();
    const meta4 = store.read('catalog-meta', {});
    ok(r4.ran && !r4.error, 'μερική αποτυχία: η κοινή εργασία τρέχει με ό,τι γράφτηκε', r4.error);
    ok(meta4.sf && meta4.sf.products === 6350 && meta4.st && meta4.st.products === 300, 'μερική αποτυχία: οι αριθμοί του sf νέοι, του st όπως ήταν (τίποτα δεν χάθηκε)', JSON.stringify([meta4.sf && meta4.sf.products, meta4.st && meta4.st.products]));
    ok(catalog.load('st').products.length === 303 && right(), 'μερική αποτυχία: ο κατάλογος του st και τα κοινά αρχεία είναι σωστά');

    // (5) Ακύρωση μετά την πρώτη αποθήκευση: η κοινή εργασία τρέχει ΠΑΡ' ΟΛΑ ΑΥΤΑ (η διαδρομή δεν ρωτά
    //     «cancelled» πριν το flush — ό,τι γράφτηκε δεν μένει με τα παλιά των δύο sites)
    const h5 = catalog.beginBatch();
    await saveBig('sf', bigSf, h5);
    const stopped = true; // το job σταμάτησε πριν το δεύτερο site
    const r5 = stopped ? await h5.flush() : null;
    ok(r5 && r5.ran && !r5.error && right(), 'ακύρωση μετά την πρώτη αποθήκευση: το flush τρέχει, τα αρχεία μένουν σωστά', r5 && r5.error);

    // (6) Σφάλμα της κοινής εργασίας: οι κατάλογοι μένουν, το σφάλμα ΕΠΙΣΤΡΕΦΕΤΑΙ (δεν κρύβεται, δεν ρίχνεται)
    const h6 = catalog.beginBatch();
    await saveBig('sf', bigSf, h6);
    const wKeep = store.write;
    store.write = (k, v) => { if (k === 'accents') throw new Error('δοκιμή: αποτυχία δίσκου'); return wKeep.call(store, k, v); };
    let r6;
    try { r6 = await h6.flush(); } finally { store.write = wKeep; }
    ok(r6.ran && /αποτυχία δίσκου/.test(r6.error) && h6.error() === r6.error, 'σφάλμα στα βοηθητικά: επιστρέφεται καθαρά (το job το δείχνει ως αποτυχία), δεν ρίχνεται', r6.error);
    ok(catalog.load('sf').products.length === 6414 && catalog.load('st').products.length === 303, 'σφάλμα στα βοηθητικά: οι κατάλογοι είναι γραμμένοι και διαβάζονται');
    const r6b = await h6.flush();
    ok(r6b === r6 && /αποτυχία δίσκου/.test(r6b.error), 'δεύτερο flush μετά το σφάλμα: δεν ξανατρέχει, δίνει το ίδιο σφάλμα');

    // (7) Δύο batches (δύο jobs): καμία κατάσταση δεν μοιράζεται
    const A = catalog.beginBatch(), B = catalog.beginBatch();
    await saveBig('sf', bigSf, A);
    ok(A.savedCount() === 1 && B.savedCount() === 0, 'κάθε batch μετρά μόνο τις δικές του αποθηκεύσεις');
    const rA = await A.flush();
    const rB = await B.flush();
    ok(rA.ran && !rB.ran && A.error() === '' && B.error() === '' && A.savedCount() === 1 && B.savedCount() === 0, 'το flush του ενός δεν τρέχει για το άλλο και δεν μοιράζονται σφάλμα', `${rA.ran}/${rB.ran}`);

    // (8) Τελική κατάσταση: ένα πλήρες sync δύο site αφήνει τα αρχεία της παλιάς υλοποίησης
    const h8 = catalog.beginBatch();
    await Promise.all([saveBig('sf', bigSf, h8), saveBig('st', bigSt, h8)]);
    const r8 = await h8.flush();
    ok(r8.ran && !r8.error && right() && store.read('catalog-meta', {}).sf.products === 6350, 'τελικό sync δύο site: σωστά αρχεία και αριθμοί');
  }

  // (24/12, πραγματικοί τίτλοι) λέξη που όλα της τα γράμματα υπάρχουν και στα δύο αλφάβητα, δίπλα σε λατινική λέξη:
  // «SRC ΜΑYΡΟ» πρότεινε λατινικό MAYPO. Η λέξη του καταστήματος μετράει πριν από τη διπλανή.
  {
    const U = require('../lib/util');
    const known = new Set(['SRC', 'TAN', 'POINT', 'DROP', 'SENSOR']), dict = new Set(['ΜΑΥΡΟ', 'ΚΟΚΚΙΝΟ']), freq = new Map([['ΜΑΥΡΟ', 900], ['ΚΟΚΚΙΝΟ', 40]]);
    const fix = (t) => U.fixMixedScript(t, known, dict, freq).text;
    ok(fix('ΠΑΠΟΥΤΣΙΑ PETRI S1P SRC ΜΑ' + 'Y' + 'ΡΟ') === 'ΠΑΠΟΥΤΣΙΑ PETRI S1P SRC ΜΑΥΡΟ', 'ΜΑYΡΟ με ένα λατινικό Y δίπλα σε SRC → ΜΑΥΡΟ στα ελληνικά', fix('ΠΑΠΟΥΤΣΙΑ PETRI S1P SRC ΜΑ' + 'Y' + 'ΡΟ'));
    ok(fix('ΦΑΚΟΣ 500LM SENSOR-ΚΟΚΚΙΝΟ/ΑΣΠΡΟ') === 'ΦΑΚΟΣ 500LM SENSOR-ΚΟΚΚΙΝΟ/ΑΣΠΡΟ', 'SENSOR-ΚΟΚΚΙΝΟ: δύο σωστές λέξεις με παύλα δεν αλλάζουν', fix('ΦΑΚΟΣ 500LM SENSOR-ΚΟΚΚΙΝΟ/ΑΣΠΡΟ'));
    ok(fix('ΣΚΟΠΕΥΤΙΚΟ VORTEX GEN II - T' + 'ΑΝ') === 'ΣΚΟΠΕΥΤΙΚΟ VORTEX GEN II - TAN', 'TΑΝ (χρώμα) → TAN στα λατινικά', fix('ΣΚΟΠΕΥΤΙΚΟ VORTEX GEN II - T' + 'ΑΝ'));
    ok(fix('MOUNT DROP P' + 'ΟΙΝΤ RH-21') === 'MOUNT DROP POINT RH-21', 'PΟΙΝΤ → POINT όπως πριν', fix('MOUNT DROP P' + 'ΟΙΝΤ RH-21'));
    ok(U.fixMixedScript('PETRI SRC ΜΑ' + 'Y' + 'ΡΟ').text === 'PETRI SRC MAYPO', 'χωρίς λέξεις του καταστήματος (αντιστοίχιση): όπως πριν');
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
