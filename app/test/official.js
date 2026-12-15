'use strict';
// SF Κέντρο — the OFFICIAL site of a brand (owner 10/12 «να καταλαβαίνει το site επίσημο κατασκευαστή του»):
// which address is the brand's own, what the registry knows, a person's yes / no, what the research does with it
// (searched first, classed «official»), what it is trusted for (code / EAN / photos as sure as the supplier's — or as one
// shop, by the setting) and that its price never counts. Nothing goes to the internet.
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-official-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const section = (t) => console.log('\n' + t);
const now = new Date().toISOString();
const gtin = (base) => { const d = String(base).padStart(12, '0').slice(0, 12); let t = 0; for (let i = 0; i < 12; i++) t += Number(d[11 - i]) * (i % 2 === 0 ? 3 : 1); return d + ((10 - (t % 10)) % 10); };
const E1 = gtin('404687212345'), E2 = gtin('404687299999');
const store = require(APP + '/lib/store');
const W = (n, v) => { store.flushSoon(); fs.writeFileSync(path.join(process.env.SFK_DATA, n + '.json'), JSON.stringify(v)); store.forget(n); };

const OS = require(APP + '/lib/officialsite');
const B = require(APP + '/lib/brands');
const cf = require(APP + '/lib/codefind');

section('Η διεύθυνση: της μάρκας ή κατάστημα με το όνομά της;');
{
  const yes = [['MIL-TEC', 'mil-tec.de'], ['STURM MIL-TEC', 'www.mil-tec.de'], ['5.11', '511tactical.com'], ['HELIKON-TEX', 'helikon-tex.com'], ['FOX', 'foxoutdoor.com'], ['FENIX', 'fenixlighting.com'],
    ['MECHANIX WEAR', 'mechanix.com'], ['NITECORE', 'flashlight.nitecore.com'], ['MORA', 'morakniv.se'], ['EARMOR', 'opsmen.com'], ['BRANDIT', 'brandit-wear.com'], ['CRKT', 'crkt.com'], ['TRU-SPEC', 'truspec.com']];
  const no = [['MIL-TEC', 'miltec-shop.gr'], ['VICTORINOX', 'victorinox-shop.gr'], ['FOX', 'foxshop.gr'], ['GLOCK', 'glockstore.com'], ['NITECORE', 'nitecorestore.com'], ['CAT', 'catshop.gr'],
    ['ESP', 'espresso.gr'], ['PENTAGON', 'pentagonshop.gr'], ['FENIX', 'fenix-store.com'], ['MIL-TEC', 'army-miltec.gr']];
  const badYes = yes.filter(([b, h]) => !OS.looksOfficial(h, OS.keysOf(b)));
  const badNo = no.filter(([b, h]) => OS.looksOfficial(h, OS.keysOf(b)));
  ok(!badYes.length, 'the brand\'s own address is recognised (alone, with a company word, any of its spellings, its maker)', JSON.stringify(badYes));
  ok(!badNo.length, 'a shop named after the brand («shop», «store», another word) is NOT the brand\'s site', JSON.stringify(badNo));
}

section('K25 (11/12): «με μία αναζήτηση βρίσκω το official site, γιατί όχι το πρόγραμμα;»');
{
  ok(OS.looksOfficial('www.k25-tacticalknives.com', OS.keysOf('K25')), 'k25-tacticalknives.com: the brand + what it makes (tactical knives) = its own address');
  ok(OS.looksOfficial('acmeprotools.com', ['acme'], { titled: true }) && !OS.looksOfficial('acmeprotools.com', ['acme']), 'other words after the name: accepted only when the page itself says «Official» / «Original»');
  ok(!OS.looksOfficial('k25knivesshop.com', ['k25'], { titled: true }) && !OS.looksOfficial('miltec-shop.gr', OS.keysOf('MIL-TEC'), { titled: true }) && !OS.looksOfficial('fenix-store.com', ['fenix'], { titled: true }), '…never with a shop word, whatever the title says (miltec-shop.gr, fenix-store.com stay shops)');
  const BC = require(APP + '/lib/brandcheck');
  const j = BC.judge('K25', [{ url: 'https://www.k25-tacticalknives.com/en/', title: 'K25 Original Tactical Knives', snippet: 'In our product catalog you will find a wide variety of pocket knives' },
    { url: 'https://www.knivesandtools.com/k25', title: 'K25 knives', snippet: 'K25 pocket knives' }, { url: 'https://k25-shop.gr/', title: 'K25 Official Store Greece', snippet: 'K25 knives' }]);
  ok(j.official && j.official.host === 'k25-tacticalknives.com', 'the check of the brand finds it as K25\'s own site — not k25-shop.gr «Official Store»', JSON.stringify(j.official));
  ok(BC.queriesFor('K25', 'knife').length === 3 && /official/.test(BC.queriesFor('K25')[1]), 'a short name is searched with «official site» and with what our products are');
}

section('Ταξινόμηση στην έρευνα');
{
  ok(cf.classify('mil-tec.de', { brand: 'MIL-TEC', official: new Set(['mil-tec.de']) }) === 'official', 'the registry\'s site → «official»');
  ok(cf.classify('mil-tec.de', { brand: 'STURM MIL-TEC' }) === 'maker' && cf.classify('miltec-shop.gr', { brand: 'MIL-TEC' }) === 'shop', 'an address that IS the brand → «likely» (maker), the brand + shop → shop (before: both «maker» / mil-tec.de missed)');
  ok(cf.classify('glockstore.com', { brand: 'GLOCK' }) === 'shop' && cf.classify('victorinox-shop.gr', { brand: 'VICTORINOX' }) === 'shop', 'glockstore.com / victorinox-shop.gr are shops');
  ok(cf.classify('opsmen.com', { brand: 'EARMOR', bkeys: ['earmor', 'opsmen'] }) === 'maker', 'the keys the server sends (the maker OPSMEN of EARMOR) are used on a computer without the registry');
  ok(cf.CLASS_LABEL.official && /επίσημο/.test(cf.CLASS_LABEL.official) && /πιθανό/.test(cf.CLASS_LABEL.maker), 'the labels say official / likely');
}

section('Μητρώο: ελεγμένα sites, «Ναι» / «Όχι» του ανθρώπου, αναίρεση');
{
  ok(B.officialSites('MIL-TEC').includes('mil-tec.de') && B.officialSites('STURM MIL-TEC').includes('mil-tec.de') && B.officialSites('MORA').includes('morakniv.se') && B.officialSites('5.11').includes('511tactical.com'), 'the seed\'s sites (checked by hand 30/11) under every spelling of the brand');
  ok(!B.officialSites('PENTAGON').length, 'a brand without a known site has none (nothing guessed)');
  const rec = B.decide({ verdict: 'official', names: ['PENTAGON'], site: 'https://www.pentagon-tactical.com/el/' }, 'test');
  ok(rec.site === 'pentagon-tactical.com' && B.officialSites('PENTAGON').includes('pentagon-tactical.com') && B.officialSites('PENTAGON TACTICAL').includes('pentagon-tactical.com'), 'a person\'s yes: the site (registrable domain) for the brand and its spellings');
  ok(OS.isOfficial('shop.pentagon-tactical.com', 'PENTAGON') && !OS.isOfficial('pentagon-tactical.gr', 'PENTAGON'), 'the same site under any sub-address; another domain is not it');
  B.decide({ verdict: 'undo', id: rec.id }, 'test');
  ok(!B.officialSites('PENTAGON').length, 'undo takes it back');
  B.decide({ verdict: 'official-no', names: ['MIL-TEC'], site: 'mil-tec.de' }, 'test');
  ok(!B.officialSites('MIL-TEC').length, '«Δεν είναι επίσημο» removes even a seed site');
  const no2 = B.decide({ verdict: 'official-no', names: ['MIL-TEC'], site: 'miltec.de' }, 'test');
  ok(B.officialRejected().has('MILTEC|miltec.de'.replace('MILTEC', B.sq('MIL-TEC'))), 'a «no» is remembered (not proposed again)');
  B.decide({ verdict: 'undo', id: no2.id }, 'test');
  B.decide({ verdict: 'official', names: ['MIL-TEC'], site: 'mil-tec.de' }, 'test');
  ok(B.officialSites('MIL-TEC').includes('mil-tec.de'), 'a later yes wins over the earlier no');
  let threw = false; try { B.decide({ verdict: 'official', names: ['MIL-TEC'], site: 'not a site' }, 'test'); } catch (_) { threw = true; }
  ok(threw, 'a yes without a real site is refused');
}

section('Έρευνα: ψάχνει πρώτα μέσα στο επίσημο site');
{
  const it = { name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L OLIVE', brand: 'MIL-TEC', sku: '14002201', official: ['mil-tec.de'] };
  const plan = cf.queriesOf(it, 12);
  ok(plan.slice(0, 3).some((q) => /^site:mil-tec\.de /.test(q)), 'one «site:» search on the official site among the first', JSON.stringify(plan.slice(0, 4)));
  ok(!cf.queriesOf(Object.assign({}, it, { official: undefined }), 12).some((q) => /site:/.test(q)), 'no official site known: the plan as before');
  ok(!cf.queriesOf(Object.assign({}, it, { official: ['bad host; rm'] }), 12).some((q) => /site:/.test(q)), 'a malformed site is never searched');
}

section('Εμπιστοσύνη: σίγουρη πηγή, εκτός τιμής (κάρτα ιδιοκτήτη 10/12)');
{
  const ev = require(APP + '/lib/evidence');
  const src = (host, ean, official) => ({ origin: 'web', host, site: require(APP + '/lib/util').shopOf(host), match: 'exact', ean, price: 50, ...(official ? { official: true } : {}) });
  const one = ev.crossCheck('ean', '', [src('mil-tec.de', E1, true)]);
  ok(one.level === 'strong' && one.official === 'mil-tec.de', 'the official site alone → «strong» (as two shops)', JSON.stringify(one));
  const shop = ev.crossCheck('ean', '', [src('army.gr', E1)]);
  ok(shop.level === 'single', 'one ordinary shop stays «single»');
  const conflict = ev.crossCheck('ean', '', [src('mil-tec.de', E1, true), src('a.gr', E2), src('b.gr', E2)]);
  ok(conflict.level === 'conflict', 'two shops against the official site: «conflict» — never silently the official');
  const price = ev.crossCheck('price', 0, [src('mil-tec.de', '', true)]);
  ok(price.level === 'single' && !price.official, 'the official site\'s price is never made «strong»');
  W('settings', Object.assign({}, require(APP + '/lib/settings').all(), { webResearch: Object.assign({}, require(APP + '/lib/settings').all().webResearch, { officialTrust: 'shop' }) }));
  ok(OS.trust() === 'shop' && ev.crossCheck('ean', '', [src('mil-tec.de', E1, true)]).level === 'single', 'setting «shop»: the official site is one shop (needs a second)');
  require(APP + '/lib/settings').save({ webResearch: { officialTrust: 'nonsense' } });
  ok(OS.trust() === 'sure', 'an unknown value of the setting = the owner\'s choice «sure»');
  const F = require(APP + '/lib/fixes');
  const c = F.finishForTest({ site: 'sf', pid: 9, field: 'gtin', to: E1, level: 'high', source: { kind: 'official', label: 'mil-tec.de (επίσημο site της μάρκας)', url: 'https://www.mil-tec.de/x' }, why: '' });
  ok(c.level === 'high' && !/όχι «σίγουρο»/.test(c.why), 'a proposal from the official site alone stays «sure» (as the supplier\'s)', c.why);
  const c2 = F.finishForTest({ site: 'sf', pid: 9, field: 'gtin', to: E1, level: 'high', source: { kind: 'web', label: 'army.gr (ίδιο προϊόν στο internet)', url: 'https://army.gr/x' }, why: '' });
  ok(c2.level === 'medium', 'from one ordinary shop: not «sure» (as before)');
}

section('Τιμές: του επίσημου site δεν μετράει, του «πιθανού» μετά από έγκριση');
{
  W('catalog-sf', { syncedAt: now, source: 'api', products: [{ id: 1, type: 'simple', name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L OLIVE', brand: 'MIL-TEC', sku: '14002201', price: 79.9, inStock: true, images: [], status: 'publish', attrs: [], cats: [], catNames: [], variations: [] }], categories: [] });
  W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [] });
  try { require(APP + '/lib/catalog').invalidate(); } catch (_) { /* older */ }
  W('market', {});
  const market = require(APP + '/lib/market');
  market.mergeWeb({ 'sf:1': [
    { host: 'www.mil-tec.de', url: 'https://www.mil-tec.de/1', name: 'MIL-TEC ASSAULT 36L OLIVE', price: 45, avail: 'in', how: 'code', cls: 'shop', at: now },
    { host: 'miltec.com', url: 'https://miltec.com/1', name: 'MIL-TEC ASSAULT 36L OLIVE', price: 60, avail: 'in', how: 'code', cls: 'maker', at: now }] });
  const r = market.results()['sf:1'];
  const shops = r ? r.competitors.map((x) => x.shop) : [];
  ok(r && !shops.some((s) => /mil-tec\.de/.test(s)), 'the official site\'s price is left out — even when a computer called it «shop» (decided on the server)', JSON.stringify(shops));
  const likely = r && r.competitors.find((x) => /miltec\.com/.test(x.shop));
  ok(likely && likely.flag === 'newshop' && r.stats.count === 0, 'a «likely» site of the brand: a shop like any other — its price counts only after a yes (before: at once)', JSON.stringify(likely && likely.flag));
  // (14/12 #10) the prices of the model's other colours the internet research met are kept and reused in Τιμές αγοράς,
  // by the same rules: same shop counted once, the official site never
  require(APP + '/lib/codefind').decideShop('a-shop.gr', 'approve'); require(APP + '/lib/codefind').decideShop('b-shop.gr', 'approve');
  W('market', {});
  market.mergeWeb({ 'sf:1': [{ host: 'a-shop.gr', url: 'https://a-shop.gr/1', name: 'MIL-TEC ASSAULT 36L OLIVE', price: 80, avail: 'in', how: 'code', cls: 'shop', at: now }] },
    { 'sf:1': [{ host: 'b-shop.gr', url: 'https://b-shop.gr/black', name: 'MIL-TEC ASSAULT 36L BLACK', colour: 'BLACK', price: 79, avail: 'in', cls: 'shop', at: now },
      { host: 'a-shop.gr', url: 'https://a-shop.gr/black', name: 'MIL-TEC ASSAULT 36L BLACK', colour: 'BLACK', price: 80, avail: 'in', cls: 'shop', at: now },
      { host: 'www.mil-tec.de', url: 'https://www.mil-tec.de/black', name: 'MIL-TEC ASSAULT 36L BLACK', price: 45, avail: 'in', cls: 'shop', at: now }] });
  const r2 = market.results()['sf:1'];
  const fam = r2 ? r2.competitors.filter((x) => x.fromFamily) : [];
  ok(fam.some((x) => x.shop === 'b-shop.gr' && x.used) && !r2.competitors.some((x) => /mil-tec\.de/.test(x.shop)) && r2.stats.shops === 2,
    'άλλο χρώμα από την έρευνα internet μετράει στις Τιμές αγοράς (ίδιο κατάστημα μία φορά, επίσημο ποτέ)', JSON.stringify(r2 && r2.competitors.map((x) => [x.shop, x.flag, x.used]).concat([r2 && r2.stats.shops])));
}

section('Τι είναι τα προϊόντα μας μιας μάρκας (για την αναζήτηση)');
{
  const BC = require(APP + '/lib/brandcheck');
  W('catalog-sf', { syncedAt: now, source: 'api', products: [1, 2, 3].map((i) => ({ id: 10 + i, type: 'simple', name: i < 3 ? 'ΜΑΧΑΙΡΙ K25 MODEL ' + i : 'ΘΗΚΗ K25 ' + i, brand: 'K25', sku: '', price: 30, inStock: true, images: [], status: 'publish', attrs: [], cats: [], catNames: [], variations: [] })).concat([{ id: 1, type: 'simple', name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L OLIVE', brand: 'MIL-TEC', sku: '14002201', price: 79.9, inStock: true, images: [], status: 'publish', attrs: [], cats: [], catNames: [], variations: [] }]), categories: [] });
  try { require(APP + '/lib/catalog').invalidate(); } catch (_) { /* older */ }
  ok(BC.kindOf('K25') === 'knife', 'K25 → «knife» (most of our K25 products are knives)', BC.kindOf('K25'));
}

section('Οθόνη Μάρκες: πιθανά επίσημα sites με «Ναι» / «Όχι»');
{
  W('web-codes', { products: { 'sf:1': { at: now, hits: [
    { host: 'miltec.com', url: 'https://miltec.com/1', name: 'MIL-TEC ASSAULT 36L', how: 'code', at: now },
    { host: 'miltec-shop.gr', url: 'https://miltec-shop.gr/1', name: 'MIL-TEC ASSAULT 36L', how: 'code', at: now }] } }, shops: {} });
  const cands = OS.candidates();
  ok(cands.some((c) => c.site === 'miltec.com' && c.brand === 'MIL-TEC' && c.exact === 1) && !cands.some((c) => c.site === 'miltec-shop.gr'), 'the site that IS the brand is proposed, the shop named after it is not', JSON.stringify(cands));
  const secs = B.officialSections();
  const sec = secs.find((s) => s.id === 'official');
  const item = sec && sec.items.find((x) => /miltec\.com/.test(x.name));
  ok(item && item.acts.some((a) => a.do === 'brand' && a.body.verdict === 'official' && a.body.site === 'miltec.com') && item.acts.some((a) => a.do === 'brand' && a.body.verdict === 'official-no') && item.acts.some((a) => a.do === 'link'), 'each with «Ναι», «Όχι, είναι κατάστημα» and «Άνοιξε το site»');
  const known = secs.find((s) => s.id === 'officialKnown');
  ok(known && known.items.some((x) => /mil-tec\.de/.test(x.name)) && known.items.every((x) => x.acts.some((a) => a.body && a.body.verdict === 'official-no')), 'the approved ones are listed, each can be taken back');
  B.decide({ verdict: 'official-no', names: ['MIL-TEC'], site: 'miltec.com' }, 'test');
  ok(!OS.candidates().some((c) => c.site === 'miltec.com'), 'after «Όχι» it is not proposed again');
}

section('(14/12 #8γ, D-14d) επίσημο site με το ίδιο προϊόν: οι φωτογραφίες του προτείνονται και όταν έχουμε ήδη αρκετές');
{
  const pics = ['https://shop.example/a.jpg', 'https://shop.example/b.jpg', 'https://shop.example/c.jpg'];
  W('catalog-sf', { syncedAt: now, source: 'api', products: [{ id: 1, type: 'simple', name: 'ΣΑΚΙΔΙΟ MIL-TEC ASSAULT 36L OLIVE', brand: 'MIL-TEC', sku: '14002201', price: 79.9, inStock: true, images: pics, status: 'publish', attrs: [], cats: [], catNames: [], variations: [] }], categories: [] });
  W('catalog-st', { syncedAt: now, source: 'api', products: [], categories: [] });
  try { require(APP + '/lib/catalog').invalidate(); } catch (_) { /* older */ }
  W('web-codes', { products: { 'sf:1': { at: now, status: 'found', hits: [{ host: 'www.mil-tec.de', url: 'https://www.mil-tec.de/14002201', name: 'MIL-TEC ASSAULT 36L OLIVE', how: 'code', imgHow: 'page', images: ['https://www.mil-tec.de/media/14002201_side.jpg', 'https://www.mil-tec.de/media/14002201_back.jpg'], at: now }] } }, shops: {} });
  const F = require(APP + '/lib/fixes');
  F.invalidate();
  const c = F.compute().items.find((x) => x.site === 'sf' && x.pid === 1 && x.field === 'images');
  ok(c && c.source && c.source.kind === 'official' && (c.to || []).some((u) => /14002201_side/.test(u)), 'the maker\'s views from its official site (same code) are proposed next to our 3 photos', JSON.stringify(c && [c.source, c.to]));
  ok(!F.compute().items.some((x) => x.site === 'sf' && x.pid === 1 && x.field === 'price'), 'its price never (D-10e)');
}

section('(14/12 #8α) VEGA: «Αντίφαση πηγών» vegaholster.com (μητρώο) ή vega.com (ίδιο όνομα)');
{
  const BC = require(APP + '/lib/brandcheck');
  B.decide({ verdict: 'official', names: ['VEGA'], site: 'vegaholster.com' }, 'test');
  const hits = [{ url: 'https://vega.com/', title: 'Vega — plant-based protein', snippet: 'Vega nutrition' },
    { url: 'https://www.vegaholster.com/en/', title: 'Vega Holster — holsters', snippet: 'Vega holsters and belts' }];
  const j = BC.judge('VEGA', hits);
  ok(j.official && j.official.host === 'vegaholster.com', 'the registry\'s own site wins over a shorter address that only looks like the name (before: vega.com, fewer letters)', JSON.stringify(j.official));
  W(BC.STORE || 'brand-checks', { [B.sq('VEGA')]: { name: 'VEGA', verdict: 'verified', label: 'x', at: now, official: { host: 'vega.com', url: 'https://vega.com' }, shops: [{ host: 'a.gr', url: 'https://a.gr/v' }, { host: 'b.gr', url: 'https://b.gr/v' }], independent: 2 } });
  const st = require(APP + '/lib/brandview').statusOf('VEGA');
  ok(st.level !== 'conflict' && st.sources.some((x) => /vega\.com — ίδιο όνομα/.test(x.text)), 'an older check that met vega.com: a namesake noted, not «Αντίφαση πηγών»', JSON.stringify([st.level, st.why]));
}

{ // (14/12 #3) one clear label per competitor: «Μετράει στην τιμή» / «Μόνο για στοιχεία (όχι τιμή)» + why
  const M = require(APP + '/lib/market');
  const a = M.priceRole({ used: true, flag: 'used' }), b = M.priceRole({ used: false, flag: 'official' }), c = M.priceRole({ used: false, flag: 'family' }), d = M.priceRole({ used: true, flag: 'variant' });
  ok(a.counts && a.label === 'Μετράει στην τιμή' && !b.counts && b.label === 'Μόνο για στοιχεία (όχι τιμή)' && b.why === 'επίσημο site' && c.why === 'άλλη παραλλαγή ή μέγεθος' && d.counts && /άλλο χρώμα/.test(d.why), 'ανταγωνιστής: μία ετικέτα «Μετράει στην τιμή» ή «Μόνο για στοιχεία (όχι τιμή)» με τον λόγο', JSON.stringify([a, b, c, d]));
}

(async () => {
  section('(14/12 «δεν γίνεται να μην βρίσκει το original site τους») το επίσημο site ανοίγοντας απευθείας τη διεύθυνση');
  const BC = require(APP + '/lib/brandcheck');
  const BV = require(APP + '/lib/brandview');
  const page = (title, body, more) => `<html><head><title>${title}</title>${more || ''}</head><body>${body} ${'Lorem text of the page. '.repeat(20)}</body></html>`;
  const g = OS.guesses('HELIKON-TEX', { kinds: ['backpack'] });
  ok(g[0].endsWith('.com') && g.includes('helikon-tex.com') && g.includes('helikontex.de') && g.length <= 16, 'the likeliest addresses first: every spelling .com, the dashed name, then the countries', g.slice(0, 6).join(' '));
  ok(OS.guesses('K25', { kinds: ['knife'] }).includes('k25knives.com'), 'a maker of knives is also asked as «brandknives.com»');
  const maker = { url: 'https://www.clawgear.com/en/', html: page('Clawgear | Tactical equipment', 'Gloves, pants and tactical apparel by Clawgear', '<meta property="og:site_name" content="Clawgear">') };
  ok(OS.judgePage('CLAWGEAR', maker).ok, 'its own page: names the brand in its title and writes our field → its own site');
  ok(!OS.judgePage('CLAWGEAR', { url: 'https://clawgear.com/', html: page('clawgear.com is for sale', 'Buy this domain. This domain may be for sale.') }).ok, 'a domain for sale / parked is never its site');
  ok(!OS.judgePage('VEGA', { url: 'https://vega.com/', html: page('Vega — plant-based protein', 'Vega nutrition shakes and protein powders for your day') }).ok, 'a namesake (vega.com, protein) names itself but sells nothing of our field → not its site');
  ok(OS.judgePage('VEGA', { url: 'https://vega.com/', html: page('Vega', 'Vega shakes') }, { kinds: ['holster'] }).ok === false && OS.judgePage('VEGA', { url: 'https://vegaholster.com/', html: page('Vega Holster', 'Θήκη πιστολιού') }, { kinds: ['θήκη'] }).ok, '…and one of OUR kinds on the page is enough (θήκη)');
  ok(!OS.judgePage('MIL-TEC', { url: 'https://www.miltec-shop.gr/', html: page('MIL-TEC', 'military tactical outdoor') }).ok, 'an address that went (redirect) to a shop of the brand is not its site');
  ok(!OS.judgePage('BRANDIT', { url: 'https://brandit.com/', html: page('Welcome', 'military outdoor clothing, tactical gear') }).ok, 'a page that does not name the brand in its title / site name / © → not proved');
  ok(OS.subOfficial('kershaw.kaiusa.com', OS.keysOf('KERSHAW')) && !OS.subOfficial('kershaw.blogspot.com', ['kershaw']) && !OS.subOfficial('kershaw.army-shop.gr', ['kershaw']), 'the brand as the first part of its group\'s address (kershaw.kaiusa.com) — never a blog / a shop\'s');
  const js = BC.judge('KERSHAW', [{ url: 'https://kershaw.kaiusa.com/', title: 'Kershaw Knives', snippet: 'Kershaw pocket knives' }]);
  ok(js.official && js.official.host === 'kershaw.kaiusa.com', 'the search result kershaw.kaiusa.com is its own site', JSON.stringify(js.official));

  // the whole check: the engines bring only shops (no own site), the program opens the likeliest addresses itself
  const shops = [{ url: 'https://army-market.gr/p/clawgear-c18', title: 'Γάντια Clawgear C18', snippet: 'Clawgear γάντια τιμή 39€' }, { url: 'https://tacticalshop.gr/clawgear-raider', title: 'Clawgear Raider pants', snippet: 'Clawgear €119 in stock' }];
  const asked = [];
  const fetch = async (url) => { asked.push(url); if (url === 'https://clawgear.com/') return { url: 'https://www.clawgear.com/en/', text: maker.html }; throw new Error('Δεν βρέθηκε το ' + url); };
  const r = await BC.check('CLAWGEAR', { io: { search: async () => shops, fetch }, noSave: true, noKnowledge: true });
  ok(r.official && r.official.host === 'clawgear.com' && r.official.probed && r.verdict === 'verified', 'searches without its site + clawgear.com opened directly → its own site, «Επαληθευμένη» (before: «Λίγες πηγές», no site)', JSON.stringify([r.verdict, r.official]));
  ok(asked[0] === 'https://clawgear.com/' && r.why.some((w) => /το άνοιξε το πρόγραμμα/.test(w)) && r.v === BC.CHECK_V, 'the .com first; the «why» says the program opened it');
  const asked2 = [];
  const r2 = await BC.check('CLAWGEAR', { io: { search: async () => shops, fetch: async (u) => { asked2.push(u); return { url: u, text: page('For sale', 'This domain is for sale') }; } }, noSave: true, noKnowledge: true });
  ok(!r2.official && r2.verdict === 'small' && asked2.length >= 12 && (r2.tried || []).length === asked2.length, 'every guess parked → no own site (never guessed), what was tried is kept', JSON.stringify([r2.verdict, asked2.length]));
  let net = 0;
  const H = require(APP + '/lib/http'), realGet = H.get;
  H.get = async () => { net++; throw new Error('no network in tests'); };
  const r3 = await BC.check('CLAWGEAR', { io: { search: async () => [{ url: 'https://www.clawgear.com/', title: 'Clawgear official', snippet: 'Clawgear' }].concat(shops), fetch }, noSave: true, noKnowledge: true });
  await BC.check('CLAWGEAR', { io: { search: async () => shops }, noSave: true, noKnowledge: true });
  H.get = realGet;
  ok(net === 0 && r3.official && !r3.official.probed && !r3.tried, 'its own site already in the results → nothing opened; tests with fake engines never go to the internet');
  section('(14/12 «to the point και γρήγορες — 1,9 ώρες για 268 μάρκες») λιγότερες αναζητήσεις, μαζί, και τα «όχι» του ανθρώπου');
  let inFlight = 0, maxFlight = 0;
  const slow = async (q) => { inFlight++; maxFlight = Math.max(maxFlight, inFlight); await new Promise((r) => setTimeout(r, 20)); inFlight--; return []; };
  await BC.check('ΤΑΧΥΤΗΤΑ', { io: { search: slow }, noSave: true, noKnowledge: true, more: { kinds: [{ gr: 'σακιδιο', n: 3 }, { gr: 'γαντια', n: 2 }] } });
  ok(maxFlight === 3, 'the searches of one brand go out three at a time (before: one after the other)', String(maxFlight));
  const qsOf = [];
  W('brand-knowledge', { [B.sq('ΓΝΩΣΤΗ')]: { name: 'ΓΝΩΣΤΗ', checks: 1, shops: { 'shop-a.gr': { host: 'shop-a.gr', url: 'https://shop-a.gr/x', kinds: ['σακιδιο'], at: new Date().toISOString() } } } });
  await BC.check('ΓΝΩΣΤΗ', { io: { search: async (q) => { qsOf.push(q); return []; } }, noSave: true, more: { kinds: [{ gr: 'σακιδιο', n: 3 }, { gr: 'γαντια', n: 2 }] } });
  ok(!qsOf.some((q) => /σακιδιο/.test(q)) && qsOf.some((q) => /γαντια/.test(q)), 'a kind an earlier check already found in a shop is not searched again; the unknown kind is', JSON.stringify(qsOf));
  const offQ = [];
  await BC.check('CLAWGEAR', { io: { search: async (q) => { offQ.push(q); await new Promise((r) => setTimeout(r, 15)); return shops; }, fetch }, noSave: true, noKnowledge: true, more: { kinds: [{ gr: 'γαντια', n: 2 }, { gr: 'παντελονι', n: 1 }, { gr: 'μπουφαν', n: 1 }, { gr: 'ζωνη', n: 1 }] } });
  ok(offQ.length < BC.queriesFor('CLAWGEAR', '', { kinds: [{ gr: 'γαντια' }, { gr: 'παντελονι' }, { gr: 'μπουφαν' }, { gr: 'ζωνη' }] }).length, 'its own site opened directly while searching: fewer searches than before', `${offQ.length} αναζητήσεις`);
  B.decide({ verdict: 'ignore', names: ['TACTICAL'], sec: 'notBrand' }, 'test');
  const nb = BV.statusOf('TACTICAL');
  ok(nb.level === 'notbrand' && nb.personNot && /δική σου απόφαση/.test(nb.label) && !BV.due(nb), '«Δεν είναι μάρκα» of a person: the brand is «not a brand», never searched again (undoable)', JSON.stringify([nb.level, nb.label]));
  B.decide({ verdict: 'undo', id: nb.personNot, names: ['TACTICAL'] }, 'test');
  ok(BV.statusOf('TACTICAL').level !== 'notbrand' || !BV.statusOf('TACTICAL').personNot, '…and its undo gives it back');
  B.decide({ verdict: 'official-no', names: ['VEGA'], site: 'vegaholster.com' }, 'test');
  ok(!B.officialSites('VEGA').includes('vegaholster.com') && !BC.judge('VEGA', [{ url: 'https://www.vegaholster.com/en/', title: 'Vega Holster', snippet: 'Vega holsters' }]).official, '«Δεν είναι το site της»: the site leaves the brand and is never its own site again');

  section('(14/12 «το K25 το έχει συναντήσει ότι είναι μάρκα σε πολλά site — δεν γίνεται να λέει ότι δεν είναι μάρκα»)');
  const guess = new Set([B.sq('K25'), B.sq('CORDURA'), B.sq('ΑΓΝΩΣΤΟ')]);
  const k0 = BV.statusOf('ΑΓΝΩΣΤΟ', { notBrand: guess });
  ok(k0.level === 'notbrand' && k0.guess && BV.due(k0), 'a guess from the titles alone («λέξη του τίτλου»), never checked: still searched on the internet (before: never — «not a brand» was never checked)', JSON.stringify([k0.level, BV.due(k0)]));
  const now2 = new Date().toISOString();
  W('brand-checks', { [B.sq('K25')]: { name: 'K25', key: B.sq('K25'), v: 2, verdict: 'verified', at: now2, official: { host: 'k25-tacticalknives.com', url: 'https://k25-tacticalknives.com' }, shops: [{ host: 'knivesandtools.com' }, { host: 'airguncenter.gr' }], independent: 2 },
    [B.sq('CORDURA')]: { name: 'CORDURA', key: B.sq('CORDURA'), v: 2, verdict: 'verified', at: now2, official: { host: 'cordura.com', url: 'https://cordura.com' }, shops: [{ host: 'a.gr' }, { host: 'b.gr' }], independent: 2 } });
  W('brand-knowledge', {});
  const k25 = BV.statusOf('K25', { notBrand: guess });
  ok(k25.level === 'verified' && k25.sources.some((x) => /δεν ισχύει εδώ/.test(x.text)), 'K25: the internet proved it (own site + shops) → a brand with proof, the rule\'s guess noted as overruled', JSON.stringify([k25.level, k25.sources.map((x) => x.text)]));
  ok(BV.statusOf('CORDURA', { notBrand: guess }).level === 'notbrand', 'a material of the list (CORDURA) stays «not a brand» whatever the shops write');
  W('brand-checks', { [B.sq('K25')]: { name: 'K25', key: B.sq('K25'), v: 2, verdict: 'notfound', at: now2, official: null, shops: [], independent: 0 } });
  W('brand-knowledge', { [B.sq('K25')]: { name: 'K25', checks: 3, official: { host: 'k25-tacticalknives.com', url: 'https://k25-tacticalknives.com', at: now2 }, shops: { 'airguncenter.gr': { host: 'airguncenter.gr', at: now2, kinds: [] }, 'polimprizo.gr': { host: 'polimprizo.gr', at: now2, kinds: [] } } } });
  const k25b = BV.statusOf('K25');
  ok(!['notfound', 'notbrand'].includes(k25b.level) && BC.provenBrand('K25'), 'a last check that found nothing does not erase what earlier checks proved (knowledge): never «Δεν βρέθηκε»', JSON.stringify([k25b.level, k25b.why]));

  const old = { level: 'partial', check: { v: 1, verdict: 'small', at: new Date().toISOString(), official: null } };
  ok(BV.due(old) && !BV.due({ level: 'partial', check: Object.assign({}, old.check, { v: BC.CHECK_V }) }), 'an older check without its own site is due again now (not in 14 days)');
})().catch((e) => { fails++; console.log('  FAIL ' + (e && e.stack || e)); }).then(() => {
  console.log(`\n${passes} ok, ${fails} failed`);
  store.flushSoon && store.flushSoon();
  setTimeout(() => process.exit(fails ? 1 : 0), 50);
});
