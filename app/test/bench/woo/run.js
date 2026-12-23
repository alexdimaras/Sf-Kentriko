'use strict';
// SF Κέντρο — the whole way through a REAL WooCommerce (23/12): the program reads a local shop, a person approves one
// change of every kind on different products, the program writes its files, the shop's own importer takes them in — and
// every field of every product is compared: what was approved changed, NOTHING else did.
//   node test/bench/woo/run.js <WordPress folder with WooCommerce active, its address on 127.0.0.1>
// (WordPress and WooCommerce from their GitHub repositories, `composer install --no-dev`, a local MariaDB. Only 127.0.0.1.)
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const root = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(path.join(root, 'wp-load.php'))) { console.error('Δώσε τον φάκελο ενός τοπικού WordPress με WooCommerce.'); process.exit(2); }
const php = (...a) => { const o = execFileSync('php', [path.join(__dirname, 'shop.php'), root, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }); return JSON.parse(o.slice(o.lastIndexOf('\n@@') + 3)); };
const PORT = Number(process.env.WOO_PORT) || 18990;
let passes = 0, fails = 0;
const ok = (c, n, d) => { if (c) passes++; else fails++; console.log((c ? '  ok   ' : '  FAIL ') + n + (c || d === undefined ? '' : ' — ' + d)); };

async function round(mode) {
  console.log(`\nΚατάστημα που κρατά τη μάρκα ${mode === 'brands' ? 'στις «Μάρκες» του WooCommerce' : 'σαν ιδιότητα'}`);
  const id = php('seed', mode);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-woo-'));
  // (the program in its own process each time: a new data folder)
  const out = execFileSync(process.execPath, [__filename, root, '--child', mode, tmp, JSON.stringify(id)], { encoding: 'utf8', env: Object.assign({}, process.env, { SFK_DATA: path.join(tmp, 'data'), APPDATA: path.join(tmp, 'cfg'), SFK_ALLOW_PRIVATE: '1' }), stdio: ['ignore', 'pipe', 'inherit'] });
  const R = JSON.parse(out.slice(out.lastIndexOf('\n@@') + 3));
  console.log('   αρχεία: ' + R.files.map((f) => `${path.basename(f)}`).join(' · '));
  const before = php('show');
  const res = R.files.map((f) => php('import', f));
  ok(res.every((r) => !r.failed.length && !r.skipped.length && !r.imported && r.updated > 0), 'το WooCommerce πήρε κάθε αρχείο, χωρίς λάθη', JSON.stringify(res));
  const after = php('show');
  const got = {}, want = R.want;
  for (const p of new Set([...Object.keys(before), ...Object.keys(after)])) for (const k of Object.keys(before[p] || after[p])) {
    const a = JSON.stringify((before[p] || {})[k]), b = JSON.stringify((after[p] || {})[k]);
    if (a !== b) (got[p] = got[p] || {})[k] = (after[p] || {})[k];
  }
  const nameOf = (p) => Object.keys(id).find((k) => String(id[k]) === String(p)) || p;
  for (const p of Object.keys(want)) for (const k of Object.keys(want[p])) ok(JSON.stringify((got[p] || {})[k]) === JSON.stringify(want[p][k]), `«${nameOf(p)}»: ${k} → ${JSON.stringify(want[p][k])}`, 'έγινε ' + JSON.stringify((after[p] || {})[k]));
  const extra = []; for (const p of Object.keys(got)) for (const k of Object.keys(got[p])) if (!(want[p] && k in want[p])) extra.push(`«${nameOf(p)}».${k}: ${JSON.stringify(before[p][k])} → ${JSON.stringify(got[p][k])}`);
  ok(!extra.length, `τίποτα άλλο δεν άλλαξε (${Object.keys(before).length} προϊόντα, ${Object.keys(before[id.none]).length} πεδία το καθένα)`, extra.join(' · '));
}

/** Every column the program can write, one on each product, and the sizes of a product — through the same file maker. */
function columnsRound() {
  console.log('\nΚάθε στήλη που γράφει το πρόγραμμα, και τα μεγέθη ενός προϊόντος');
  const wx = require('../../../lib/wooexport');
  const id = php('seed', 'brands');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-woo-'));
  const before = php('show');
  const L = [
    [id.short, { 'Short description': 'Νέα σύντομη' }, { short: 'Νέα σύντομη' }],
    [id.tags, { Tags: 'φακός, led, fenix' }, { tags: ['fenix', 'led', 'φακός'] }],
    [id.featured, { 'Is featured?': 0 }, { featured: false }],
    [id.published, { Published: -1 }, { status: 'draft' }],
    [id.gla, { [wx.GLA]: 'dont-sync-and-show' }, { gla: 'dont-sync-and-show' }],
    [id.desc, { Description: '<p>Κείμενο</p>', 'Meta: _yoast_wpseo_metadesc': 'νέο meta' }, { desc: '<p>Κείμενο</p>', yoast: 'νέο meta' }],
    [id.name, { Name: 'ΤΙΤΛΟΣ' }, { name: 'ΤΙΤΛΟΣ' }],
    [id.sku, { SKU: '' }, { sku: '' }],
    [id.varM, { SKU: 'BDU-M', 'Regular price': '61.00', 'Sale price': '55.00' }, { sku: 'BDU-M', regular: '61.00', sale: '55.00' }],
    [id.varL, { SKU: 'BDU-L' }, { sku: 'BDU-L' }],
  ];
  const cols = [...new Set(L.flatMap((x) => Object.keys(x[1])))];
  const files = wx.updateFiles(L.map(([ID, o]) => Object.assign({ ID }, o)), cols);
  const res = files.map((f, i) => { const p = path.join(tmp, i + '.csv'); fs.writeFileSync(p, f.csv); return php('import', p); });
  ok(res.every((r) => !r.failed.length && !r.skipped.length && r.updated > 0), `το WooCommerce πήρε και τα ${files.length} αρχεία, χωρίς λάθη`, JSON.stringify(res));
  const after = php('show'), bad = [];
  for (const p of Object.keys(before)) { const w = (L.find((x) => String(x[0]) === p) || [])[2] || {}; for (const k of Object.keys(before[p])) { const e = JSON.stringify(k in w ? w[k] : before[p][k]), g = JSON.stringify(Array.isArray(after[p][k]) ? after[p][k].slice().sort() : after[p][k]); if (e !== g) bad.push(`#${p}.${k}: ${g} αντί ${e}`); } }
  ok(!bad.length, `άλλαξε ακριβώς ό,τι ζητήθηκε σε ${L.length} προϊόντα / μεγέθη, τίποτα άλλο`, bad.join(' · '));
}

/** The other file the program makes: NEW products (the transfer to the second shop), into an empty shop. */
async function fresh() {
  console.log('\nΝέα προϊόντα: το αρχείο μεταφοράς σε άδειο κατάστημα');
  const id = php('seed', 'attributes');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-woo-'));
  const before = php('show');
  const out = execFileSync(process.execPath, [__filename, root, '--child', 'transfer', tmp, JSON.stringify(id)], { encoding: 'utf8', env: Object.assign({}, process.env, { SFK_DATA: path.join(tmp, 'data'), APPDATA: path.join(tmp, 'cfg'), SFK_ALLOW_PRIVATE: '1' }), stdio: ['ignore', 'pipe', 'inherit'] });
  const R = JSON.parse(out.slice(out.lastIndexOf('\n@@') + 3));
  php('clear');
  const res = php('import', R.files[0], 'new');
  ok(!res.failed.length && !res.skipped.length && res.imported === 15 && res.variations === 2, 'το WooCommerce έφτιαξε 15 προϊόντα και 2 παραλλαγές, χωρίς λάθη', JSON.stringify(res));
  const after = Object.values(php('show'));
  const bad = [];
  for (const b of Object.values(before)) {
    const a = after.find((x) => x.sku === b.sku);
    if (!a) { bad.push(b.sku + ' λείπει'); continue; }
    for (const k of ['name', 'desc', 'short', 'regular', 'sale', 'cats', 'attrs']) { const v = (x) => JSON.stringify(/regular|sale/.test(k) ? Number(x[k]) || 0 : /desc|short/.test(k) ? String(x[k]).trim().replace(/^<p>([^<]*)<\/p>$/, '$1') : x[k]); if (v(a) !== v(b)) bad.push(`${b.sku}.${k}: ${v(b)} → ${v(a)}`); }
  }
  ok(!bad.length, 'τίτλος, περιγραφές, τιμές, κατηγορίες, ιδιότητες και μεγέθη ίδια με το πρώτο κατάστημα', bad.slice(0, 8).join(' · '));
  ok(after.every((x) => x.status !== 'publish' || !x.name), 'μπαίνουν ως πρόχειρα (τα δημοσιεύει άνθρωπος)', JSON.stringify(after.map((x) => x.status)));
}

/** The program's part: read the shop, approve by hand, write the files. */
async function child(mode, tmp, id) {
  const APP = process.env.SFK_APP || path.join(__dirname, '..', '..', '..'); // (SFK_APP: another copy of the program, to compare)
  fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
  const store = require(APP + '/lib/store'); store.init();
  const settings = require(APP + '/lib/settings'), catalog = require(APP + '/lib/catalog'), fixes = require(APP + '/lib/fixes');
  settings.save({ sites: { sf: { name: 'Δοκιμαστικό', url: `http://127.0.0.1:${PORT}` }, st: { name: 'ST', url: '' } } });
  await catalog.syncSite('sf', { signal: undefined, progress() {}, log() {}, cancelled: () => false }, { full: true });
  const P = catalog.byId('sf');
  if (P.size < 15) throw new Error('Διαβάστηκαν μόνο ' + P.size + ' προϊόντα.');
  if (mode === 'transfer') {
    const f = path.join(tmp, 'nea.csv'), r = require(APP + '/lib/wooexport').transfer('sf', 'st', Object.entries(id).filter(([k]) => !/^var[ML]$/.test(k)).map(([, v]) => v));
    fs.writeFileSync(f, r.csv); console.log('\n@@' + JSON.stringify({ files: [f], skipped: r.skipped })); return;
  }
  const cat = catalog.categoryIndex('sf'), idOf = (n) => [...cat.byId.values()].find((c) => c.name === n).id;
  const want = {}, w = (k, o) => { want[id[k]] = Object.assign(want[id[k]] || {}, o); };
  const set = (k, f, v) => fixes.setManual('sf', id[k], f, v, 'owner');
  set('name', 'name', 'ΦΑΚΟΣ FENIX PD36R PRO'); w('name', { name: 'ΦΑΚΟΣ FENIX PD36R PRO' });
  const html = '<p>Νέα περιγραφή, με κόμμα, "εισαγωγικά" και αρκετές λέξεις για τον έλεγχο.</p>'; set('desc', 'desc', html); w('desc', { desc: html.replace(/"/g, '&quot;') });
  set('cats', 'cats', { id: idOf('ΦΑΚΟΙ ΚΕΦΑΛΗΣ') }); w('cats', { cats: ['ΦΑΚΟΙ ΚΕΦΑΛΗΣ'] });
  set('gtin', 'gtin', '4006381333931'); w('gtin', { gtin: '4006381333931' });
  set('sku', 'sku', 'PD35-V3'); w('sku', { sku: 'PD35-V3' });
  set('price', 'price', { regular: 90, sale: 0 }); w('price', { regular: '90.00', sale: '' });
  set('brand', 'brand', 'OLIGHT');
  set('variable', 'brand', 'MIL-TEC');
  set('two', 'name', 'ΦΑΚΟΣ FENIX ΔΥΟ ΜΑΖΙ'); set('two', 'gtin', '5901234123457'); w('two', { name: 'ΦΑΚΟΣ FENIX ΔΥΟ ΜΑΖΙ', gtin: '5901234123457' });
  if (mode === 'brands') { w('brand', { brand: ['OLIGHT'] }); w('variable', { brand: ['MIL-TEC'] }); }
  else { w('brand', { attrs: ['pa_kataskeyastis=OLIGHT', 'pa_yliko=Αλουμίνιο'] }); w('variable', { attrs: ['pa_kataskeyastis=MIL-TEC', 'pa_megethos=L|M (παραλλαγή)', 'pa_yliko=Βαμβάκι'] }); }
  const files = [];
  fixes.exportFile('sf', 'owner', { save: (name, csv) => { const f = path.join(tmp, name); fs.writeFileSync(f, csv); files.push(f); return { name }; } });
  console.log('\n@@' + JSON.stringify({ files, want }));
}

(async () => {
  const at = process.argv.indexOf('--child');
  if (at > 0) { await child(process.argv[at + 1], process.argv[at + 2], JSON.parse(process.argv[at + 3])); process.exit(0); }
  const web = spawn('php', ['-S', '127.0.0.1:' + PORT, '-t', root, path.join(__dirname, 'router.php')], { env: Object.assign({}, process.env, { PHP_CLI_SERVER_WORKERS: '4' }), stdio: 'ignore' });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/wp-json/wc/store/v1/products?per_page=1`)).ok) break; } catch (_) { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
    for (const m of ['brands', 'attributes']) await round(m);
    columnsRound();
    await fresh();
  } finally { web.kill(); }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
