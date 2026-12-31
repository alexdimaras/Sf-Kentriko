'use strict';
// SF Κέντρο — the research of the internet for one of our products: codes (SKU / maker's code), EAN, photos, brand,
// prices — from ANY shop of the internet, not only the competitors on our list.
//
//  1. A PLAN of searches from what we know: brand + code, the EAN, the exact model with its colour (in quotes), the
//     whole title, brand + model words, the model WITHOUT colour (to find the family), the code alone and without dashes,
//     the maker's code, the English kind and colour, the Latin words, a product without a brand by its model words —
//     and, when the AI of a computer is on, a few searches it proposes. Sent to every search provider that answers
//     (DuckDuckGo / Bing / Yahoo, and the optional APIs: SearXNG / Brave / Google Programmable Search). The pages the
//     competitors' catalogs already showed for this product are read too (provider «catalog»).
//  2. Every result is written down (address, site, engine, place) and every site is classed: competitor, new shop,
//     maker, supplier, marketplace, unrelated. Up to `perHost` pages of a site are read (other colours of a model often
//     have their own pages); never the same address twice.
//  3. FAMILY and VARIANT are two different answers: the same model in another colour is «the same family, another
//     variant» — kept (it tells what the model is and which variants exist), but never its code, EAN, photos or price
//     for ours. Only «the same variant» (the same EAN / the same whole code / brand + model + OUR colour) gives values.
//  4. Photos only of OUR variant: the variant's own photos (schema.org variants, WooCommerce / Shopify variations), or a
//     one-colour page in our colour; a page with several colours whose photos cannot be told apart gives none.
//  5. The research goes on until the plan's first searches are done AND what is missing is confirmed by `minShops` shops
//     (auto), or to the end of the plan («full», the button «Πλήρης έρευνα Internet») — always within the limits of the
//     settings (searches, pages per search, pages per site, pages in all).
// What happened is kept per product (every search, every result, every page and why), a failed or cut research is
// never taken for a finished one, and nothing found is lost when a research is stopped.
const store = require('./store');
const U = require('./util');

const KEY = 'web-codes';          // { products: { 'site:id': { at, okAt, status, hits, family, sum, … } }, shops: { host: {...} } }
const TRACE_KEY = 'web-trace';    // (older: one file) the detail of the researches is kept in shards: web-trace-NN
const TRACE_SHARDS = 32, TRACE_PER_SHARD = 20; // the detail of the last ~640 products researched
const DECISIONS = 'web-shop-decisions'; // { approved: [host], rejected: [host] } — a person's word about new shops
const AGAIN_DAYS = 21;            // (old entries without a status: as before)
const HIT_DAYS = 120;             // a shop page that showed the product counts for four months, unless read again and changed
const PRICE_DAYS = 14;            // a price from the internet is looked up again after two weeks
const STALE_DAYS = 60;            // a research older than this is «old»
// coverage_limited: «nothing found» said by too few working search engines (Bing ok with 0, Yahoo error, DDG paused):
// not «it does not exist» — kept apart, the old findings stay, asked again soon
const FAILED = new Set(['blocked', 'search_failed', 'pages_failed', 'cancelled', 'error', 'coverage_limited']);
const SUCCESS = new Set(['complete', 'partial', 'not_found', 'no_results', 'family_only']);
const WEIGHT = { sku: 5, price: 4, ean: 3, images: 2, brand: 1 };
// what the AI said about a page, kept with the page: which model, and — fast and strong disagreeing — «hard»
// (a case for a person / Claude: lib/aiescalate.js)
function aiNote(ai) {
  return Object.assign({ verdict: ai.verdict, reason: String(ai.reason || '').slice(0, 160), confidence: ai.confidence || 0 }, ai.by ? { by: String(ai.by).slice(0, 60) } : {}, ai.hard ? { hard: true, first: ai.first || null } : {}, ai.conflict ? { conflict: String(ai.conflict).slice(0, 20) } : {});
}
// (3/12) the shops of the brand asked at the same time (each still one request at a time) · the looks of the AI that
// change nothing in a product's result (a «similar» page), at most this many a product and never waited for in line
const SHOPS_AT_ONCE = 4, AI_LOOKS = 2;
const DEFAULT_LIMITS = { maxQueries: 12, pagesPerQuery: 8, perHost: 4, maxPages: 60, minQueries: 4, minShops: 4, fullQueries: 20, fullPages: 120, minImages: 3, stale: 3 };
// (29/11, έρευνα v2 — the speed is the pace of the engines: ~3.000 searches an hour on Bing for the whole computer; every
//  product used almost all its 12 searches, so ~250–300 products an hour) A search that brings no new shop with the SAME
//  product is a «dry» one: after the first `minQueries`, `stale` dry ones in a row end the research of the product
//  («stale»: the rest of the plan finds the same shops, measured below) — fewer searches, the same right answers.

function data() { const d = store.read(KEY, null) || {}; d.products = d.products || {}; d.shops = d.shops || {}; return d; }
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; } }
const gtin = (v) => require('./market').gtinOf(v);
const days = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 864e5 : Infinity);
const EAN_QUIET_DAYS = 60;
// An explicitly configured small server without a worker: a lighter plan —
// fewer searches and pages, and it stops as soon as what is missing is confirmed by 2 independent shops (the rule for
// «sure»). A product left partial is searched again in full by a computer later (`dueAt`). SFK_LIGHT=1 / 0 forces it.
// Measured 24/11 (test/bench/research-bench.js --light, a world with a known answer): searches −46%, pages −55% (about
// twice as fast); right shops found 60.9% → 57.6%, new codes 9 → 7, photos 33 → 30, EANs the same, no wrong match more.
const LIGHT = { maxQueries: 5, pagesPerQuery: 4, perHost: 2, maxPages: 12, minQueries: 2, minShops: 2, fullQueries: 12, fullPages: 40 };
function lightMachine() { return process.env.SFK_LIGHT === '1'; }
function lightLimits(lim) {
  const o = Object.assign({}, DEFAULT_LIMITS, lim || {});
  for (const [k, v] of Object.entries(LIGHT)) o[k] = Math.min(Number(o[k]) || v, v);
  o.light = true;
  return o;
}
// (30/11 §10.3) THREE explicit profiles of the research, chosen in ONE place by where the work runs — never the cloud's
// cut-down plan on the PC by accident:
//   cloud-light  — an explicitly configured small server: LIGHT above
//   local-full   — a computer of the shop: more searches, more pages, more shops of the brand asked directly (8, not 3),
//                  never stopped by a ceiling while searches still bring new shops — but no forced searches either. The PACE of the
//                  engines does NOT change (one search at a time per engine, its pause after a refusal, 429 backoff).
//   manual       — a product a person asked for («Πλήρης έρευνα Internet»): the whole plan, the most pages
// (30/11 β: higher CEILINGS only — the floor stays where it was: a product whose missing data was proven by enough shops,
//  or whose last searches brought no new shop, stops as before; forcing 6 searches on every product was time wasted)
const LOCAL_FULL = { maxQueries: 20, pagesPerQuery: 10, perHost: 5, maxPages: 100, fullQueries: 30, fullPages: 200, shopsPerBrand: 8 };
function profileOf(where) { if (where === 'cloud') return lightMachine() ? 'cloud-light' : 'local-full'; return where === 'manual' ? 'manual' : 'local-full'; }
const PROFILE_LABEL = { 'cloud-light': 'CLOUD LIGHT (συντονισμός, ελαφριά έρευνα)', 'local-full': 'LOCAL FULL (πλήρης έρευνα του PC)', manual: 'MANUAL PRIORITY (ζητήθηκε από άνθρωπο: όλο το πλάνο)' };
/** The limits of a profile, over what the settings say (a person's higher numbers are kept; never lower than the profile on the PC). */
function profileLimits(profile, lim) {
  if (profile === 'cloud-light') return Object.assign(lightLimits(lim), { profile });
  const o = Object.assign({}, DEFAULT_LIMITS, lim || {});
  for (const [k, v] of Object.entries(LOCAL_FULL)) o[k] = Math.max(Number(o[k]) || 0, v);
  if (profile === 'manual') { o.maxQueries = o.fullQueries; o.maxPages = o.fullPages; }
  o.profile = profile; o.light = false;
  return o;
}
function limits() { try { return Object.assign({}, DEFAULT_LIMITS, require('./settings').all().webResearch || {}); } catch (_) { return Object.assign({}, DEFAULT_LIMITS); } }

/** What a product misses that the internet can give (photos: fewer than `minImages`, not only none). */
function needsOf(p, mk, lim) {
  const L = lim || limits();
  const n = [];
  if (!String(p.sku || '').trim()) n.push('sku');
  // no price from any shop yet (the competitors' catalogs did not have it): the internet may
  if (mk && !(mk.stats && mk.stats.count)) n.push('price');
  if ((p.images || []).length < (L.minImages || 3)) n.push('images');
  if (!p.brand) n.push('brand');
  if (p.type === 'simple' && !p.ean) n.push('ean');
  return n;
}
const ORDER = { sku: 0, price: 1, images: 2, brand: 3, ean: 4 };

/**
 * Of what a product misses, what the research has NOT covered yet (field by field): a code given by one shop only is
 * looked for again (a second shop makes it sure); one photo source → more; a product found without a price → its
 * price; a price gets old after two weeks. Only «the same variant» counts here (never a family page).
 */
function openNeeds(needs, hits, prev) {
  // (1/12 audit) agreement = INDEPENDENT shops: one shop under two names (allaboutarmy.gr / .com) is one, and a price
  // comparison / marketplace repeats other shops — never a witness of a code, an EAN or a brand
  const hs = (hits || []).filter((h) => h && h.host && h.cls !== 'compare' && h.cls !== 'marketplace');
  const agree = (vals) => { const c = new Map(); vals.forEach((v, i) => { if (!v) return; const s = c.get(v) || c.set(v, new Set()).get(v); s.add(U.shopOf(hs[i].host)); }); return Math.max(0, ...[...c.values()].map((x) => x.size)); };
  const left = [];
  // (14/12) the same product on OUR SUPPLIER (its list or its page, by EAN or code): its word is enough for the code,
  // the EAN and the photos (rule 6 «προμηθευτής») — the price is never the supplier's (only Greek shops give it)
  const supHits = hs.filter((h) => h.cls === 'supplier' && h.match === 'exact' && (h.how === 'ean' || h.how === 'code'));
  for (const n of needs) {
    if (n === 'sku' && supHits.some((h) => h.code || h.sku)) continue;
    if (n === 'ean' && supHits.some((h) => gtin(h.ean))) continue;
    if (n === 'images' && supHits.some((h) => (h.images || []).length >= 2)) continue;
    if (n === 'sku' && agree(hs.map((h) => U.normSku(h.code || h.sku || ''))) >= 2) continue;
    if (n === 'ean' && agree(hs.map((h) => gtin(h.ean))) >= 2) continue;
    // (9/12) an EAN that no shop publishes: ≥2 rounds found the same product in ≥2 independent shops and none of them
    // wrote one → «not published», not «missing» (a product stayed «half» for ever because of it); asked again in 60 days
    if (n === 'ean' && prev && (prev.rounds || 0) >= 2 && days(prev.runAt || prev.at) <= EAN_QUIET_DAYS && new Set(hs.map((h) => U.shopOf(h.host))).size >= 2 && !hs.some((h) => gtin(h.ean))) continue;
    if (n === 'brand' && (agree(hs.map((h) => U.foldKey(h.brand || ''))) >= 2 || hs.some((h) => h.brand && (h.how === 'code' || h.how === 'ean')))) continue;
    // (10/12 audit) photos and prices too: two INDEPENDENT shops, never two pages / two domains of one shop
    const shops = (list) => new Set(list.map((h) => U.shopOf(h.host))).size;
    if (n === 'images') { const withImg = hs.filter((h) => (h.images || []).length); const all = new Set(withImg.flatMap((h) => h.images).map((u) => String(u).split('?')[0].split('/').pop())); if (shops(withImg) >= 2 && all.size >= 2) continue; }
    // (14/12) a price is found only when GREEK shops gave it: a shop abroad gives codes and photos, never «the price»
    if (n === 'price' && shops(hs.filter((h) => h.cls !== 'compare' && h.price > 0 && U.greekShop(h.host, h.name, h.cls) && (h.avail === 'in' || (h.avail == null && h.inStock === true)) && days(h.at) <= PRICE_DAYS)) >= 2) continue;
    left.push(n);
  }
  return left;
}

/** When a product is due again: soon after a failure, later after «nothing anywhere», in between for what is missing. */
function dueAt(prev) {
  if (!prev) return 0;
  const at = new Date(prev.at || 0).getTime();
  if (!prev.status) {
    const again = (prev.hits || []).some((h) => h.price > 0) ? 14 : (prev.hits || []).length ? 60 : AGAIN_DAYS;
    return at + again * 864e5;
  }
  // (25/12, B224) the engines rested: not the product's fault — the same 6 hours each time (its shops are not asked again)
  // (31/12, B225) …but when the engine said it opens in a minute (Google inside SearXNG rests 20″–3′), the product waits
  //  minutes: 5′, 10′, 20′… for each time in a row, never over the 6 hours (before: 30 of 36 products put off for 6 h)
  if (prev.status === 'blocked') return at + (prev.opensIn > 0 ? Math.min(6 * 36e5, Math.max(prev.opensIn, 5 * 60000 * Math.pow(2, Math.min(10, Math.max(0, (prev.fails || 1) - 1))))) : 6 * 36e5);
  if (FAILED.has(prev.status)) return at + Math.min(3 * 864e5, 6 * 36e5 * Math.pow(2, Math.max(0, (prev.fails || 1) - 1)));
  // the lighter research of the small cloud machine left something open: again in 2 days (a computer then does the whole plan)
  if (prev.light && prev.status === 'partial') return at + 2 * 864e5;
  if (prev.status === 'not_found' || prev.status === 'no_results' || prev.status === 'family_only') return at + [7, 14, 30][Math.min(2, Math.max(0, (prev.empties || 1) - 1))] * 864e5;
  // something found, something still missing: 10 days; (9/12) after 2+ rounds that brought nothing new (no new shop, no
  // field closed — `dry`) 20, 40, then 60 days: the same searches would find the same shops
  return at + Math.min(60, 10 * dryFactor(prev)) * 864e5;
}
/**
 * (14/12 #13, «αποτύπωμα») What the research of a product depends on: title, description, category, brand, codes. The
 * same fingerprint as at the last research = nothing new to look for with; a changed one = the product changed.
 */
function productFp(p) {
  const x = [p.name, p.brand, p.sku, p.ean, (p.catNames || []).join('|'), String(p.desc || '').replace(/\s+/g, ' ').slice(0, 4000)].map((v) => String(v || '')).join('\u0001');
  return require('crypto').createHash('sha1').update(x).digest('hex').slice(0, 16);
}
/**
 * (14/12 perf audit + #13) «Αυτόματα, συνεχώς» took again EVERY product that misses something after 24 hours, even after
 * rounds that found nothing (8.227 in line, the engines spent on the same searches). Now a product whose data did not
 * change waits 24 h × 2^dry (up to 30 days) after fruitless rounds; one that changed (new title, text, codes) goes at once.
 */
function fillWaitMs(prev, p) {
  const dry = Number(prev && prev.dry) || 0;
  if (prev && prev.fp && p && prev.fp !== productFp(p)) return 0;
  return Math.min(30, Math.pow(2, Math.min(5, dry))) * 864e5;
}
/**
 * (9/12 «τελείωσαν τα "δεν ερευνήθηκαν" — δεν ξέρω τι κάνει, δεν βλέπω να κατεβαίνουν τα μισά») How many rounds in a row
 * brought nothing new to a product (`dry`, written by save): 0–1 → as before; 2 → ×2; 3 → ×4; 4+ → ×6.
 */
function dryFactor(prev) { const d = Number(prev && prev.dry) || 0; return d >= 4 ? 6 : d >= 2 ? Math.pow(2, d - 1) : 1; }
/** The independent shops of a product's hits (a comparison site or a marketplace is no shop of its own). */
function shopSet(hits) { return new Set((hits || []).filter((h) => h && h.host && h.cls !== 'compare' && h.cls !== 'marketplace').map((h) => U.shopOf(h.host))); }

/** The pages of the competitors' catalogs that the price research found for a product (read like search results). */
function knownPages(key) {
  const e = require('./market').results()[key];
  return e ? (e.competitors || []).filter((c) => c.url && !c.web && !c.manual && ['exact', 'family', 'similar'].includes(c.match)).slice(0, 10).map((c) => ({ url: c.url, shop: c.shop, match: c.match })) : [];
}
// (10/12) the brand's official sites (registry) and the spellings its own address may have: sent with the product, so a
// computer without the registry knows them too (what is TRUSTED is decided again on the server: lib/officialsite.js)
function officialOf(brand) {
  if (!brand) return {};
  try { const OS = require('./officialsite'); const off = OS.sitesOf(brand); return Object.assign({ bkeys: OS.keysOf(brand) }, off.length ? { official: off } : {}); } catch (_) { return {}; }
}
// ---------- (14/12 owner: «θα κοιτάει τις πληροφορίες από τους αντιπροσώπους … μετά, άμα δεν τα έχει βρει, σε άλλα site») ----------
// The research of a product asks OUR SUPPLIERS first: what their price lists already say of it (code, EAN, brand,
// photos, their page — no search at all), then their own site's search; only what is still missing goes to the
// competitors' catalogs, the shops of the brand and the search engines, which compare and confirm as before.
/** The registrable sites of our active suppliers (Αντιπρόσωποι → website): decided on the server, never by a computer. */
function supplierSites() {
  const out = new Set();
  try { for (const x of require('./suppliers').list()) { if (x.active === false) continue; const h = hostOf(U.normUrl(x.website || '') || ''); if (h) out.add(U.siteOf(h)); } } catch (_) { /* none */ }
  return out;
}
const SUP_MS = 30 * 60000, SUP_PER = 4;
const STRONG_HOW = /EAN|Ίδιος κωδικός/;
let supIx = null, supBuilding = null;
/**
 * Every line of every supplier's price list matched to our products — the same matching as Αντιπρόσωποι → σύγκριση
 * (EAN, code, code with a prefix, the model's code, the same brand and model) — built in the quiet, in slices (never
 * blocks the screens): key → [{ sup, host, url, name, code, ean, brand, images, how, weak }], the surest first.
 */
async function buildSupplierIndex() {
  if (supBuilding) return supBuilding;
  supBuilding = (async () => {
    const v = new Map();
    try {
      const pricelist = require('./pricelist'), suppliers = require('./suppliers'), catalog = require('./catalog');
      const pace = require('./bg').pacer();
      const ixs = {};
      for (const sup of suppliers.list()) {
        if (sup.active === false) continue;
        const items = pricelist.rawItems(sup.id);
        if (!items.length) continue;
        const host = hostOf(U.normUrl(sup.website || '') || '');
        for (const site of catalog.SITES) {
          if (!ixs[site]) { ixs[site] = pricelist.ourIndex(site); if (pace.due()) await pace.rest(); }
          if (!ixs[site].prods.length) continue;
          for (const it of items) {
            if (pace.due()) await pace.rest();
            let m = null;
            try { m = pricelist.matchItem(it, ixs[site]); } catch (_) { m = null; }
            if (!m || !m.p) continue;
            const k = site + ':' + (m.p.type === 'variation' && m.p.parent ? m.p.parent : m.p.id);
            const a = v.get(k) || v.set(k, []).get(k);
            const url = /^https?:\/\//i.test(it.url || '') ? String(it.url) : '';
            a.push({ sup: String(sup.name || '').slice(0, 60), host: host || (url ? hostOf(url) : ''), url: url.slice(0, 300), name: String(it.name || '').slice(0, 200), code: String(it.code || '').slice(0, 60), ean: gtin(it.ean) || '', brand: String(it.brand || '').slice(0, 60), colour: String(it.color || '').slice(0, 40), size: String(it.size || '').slice(0, 20), images: (it.images || []).slice(0, 4), how: m.how || '', weak: !!m.weak, variation: m.p.type === 'variation' });
          }
        }
      }
      for (const [k, a] of v) v.set(k, a.sort((x, y) => Number(x.weak) - Number(y.weak) || Number(!STRONG_HOW.test(x.how)) - Number(!STRONG_HOW.test(y.how))).slice(0, SUP_PER));
    } catch (e) { console.error('supplier index:', e.message); }
    supIx = { t: Date.now(), v };
    return supIx;
  })();
  try { return await supBuilding; } finally { supBuilding = null; }
}
/** What our suppliers say of one product (the index of the quiet; an old one is rebuilt in the background). */
function supplierOf(k, p) {
  if (!supIx || Date.now() - supIx.t > SUP_MS) buildSupplierIndex().catch(() => {});
  const sup = supIx ? (supIx.v.get(k) || []).filter((x) => !x.variation) : [];
  // the supplier of the brand (Αντιπρόσωποι → μάρκες): its own site is asked through its search first
  let supSites = [];
  try { const s0 = require('./suppliers').forProduct(p); const h = s0 && hostOf(U.normUrl(s0.website || '') || ''); if (h) supSites = [h]; } catch (_) { supSites = []; }
  for (const x of sup) if (x.host && !supSites.includes(x.host)) supSites.push(x.host);
  return Object.assign(sup.length ? { sup } : {}, supSites.length ? { supSites: supSites.slice(0, 3) } : {});
}
const SHOPS_FRESH_MS = 3 * 864e5;
function itemOf(site, p, prev, needs) {
  const k = site + ':' + p.id;
  // (25/12, B224) cut only because the engines rest, after the shops were asked: next time straight to the engines
  const only = prev && prev.status === 'blocked' && prev.shopsAt && Date.now() - prev.shopsAt < SHOPS_FRESH_MS && prev.fp === productFp(p) ? { shopsAt: prev.shopsAt } : {};
  return { k, ...only, name: p.name, brand: p.brand || '', cat: (p.catNames || [])[0] || '', sku: p.sku || '', ean: p.ean || '', price: p.price || 0, inStock: p.inStock !== false, needs, round: (prev && prev.rounds) || 0, known: knownPages(k), shops: shopsFor(p.brand || guessBrand(p.name)), ...officialOf(p.brand || guessBrand(p.name)), ...supplierOf(k, p), aiQueries: (prev && prev.aiq && days(prev.aiq.at) < 60 ? prev.aiq.list : []) || [] };
}
// (29/11, έρευνα v2 «στάδιο 2») The shops that showed the SAME products of a brand, proven by EAN or code, again and
// again (≥3 products): asked directly through their own search before any search engine (lib/shopsearch.js). Never a
// marketplace, our own sites, a shop the owner said «no» to, or one whose matches proved unreliable (lib/sources.js).
const SHOP_MIN = 3, SHOPS_PER_BRAND = 3;
let shopMemo = null;
function shopsByBrand() {
  if (shopMemo && Date.now() - shopMemo.t < 10 * 60000) return shopMemo.v;
  const d = data();
  const refused = new Set(((store.read(DECISIONS, null) || {}).rejected || []).map((h) => String(h).replace(/^www\./, '')));
  let bad = new Set();
  try { bad = new Set(require('./sources').view().sources.filter((x) => x.level === 'unreliable' || x.level === 'blocked' || (x.fields.match && x.fields.match.level === 'unreliable')).map((x) => x.host)); } catch (_) { /* no measure yet */ }
  const by = new Map(); // brand → host → products
  const catalog = require('./catalog');
  for (const [k, e] of Object.entries(d.products)) {
    if (!e || !Array.isArray(e.hits) || !e.hits.length) continue;
    const m0 = String(k).match(/^(sf|st):(\d+)$/);
    let ours = '';
    try { const p = m0 ? catalog.byId(m0[1]).get(Number(m0[2])) : null; ours = p ? p.brand || guessBrand(p.name) : ''; } catch (_) { ours = ''; }
    for (const h of e.hits) {
      if (!h || !h.host || (h.how !== 'ean' && h.how !== 'code') || h.cls === 'marketplace' || h.cls === 'own' || refused.has(h.host) || bad.has(h.host)) continue;
      const b = U.foldKey(ours || h.brand || '').replace(/[^A-Z0-9]/g, '');
      if (b.length < 2) continue;
      const m = by.get(b) || by.set(b, new Map()).get(b);
      const set = m.get(h.host) || m.set(h.host, new Set()).get(h.host);
      set.add(k);
    }
  }
  const v = new Map();
  for (const [b, m] of by) {
    const top = [...m].filter(([, set]) => set.size >= SHOP_MIN).sort((a, c) => c[1].size - a[1].size).slice(0, SHOPS_PER_BRAND).map(([h]) => h);
    if (top.length) v.set(b, top);
  }
  shopMemo = { t: Date.now(), v };
  return v;
}
function shopsFor(brand) {
  const b = U.foldKey(brand || '').replace(/[^A-Z0-9]/g, '');
  if (b.length < 2) return [];
  try { return (shopsByBrand().get(b) || []).slice(); } catch (_) { return []; }
}

/** The products to look up, those with the most important gaps first (code, price, EAN, photos, brand; in stock; dearer). */
// The version of the research's rules (28/11 §26 «προϊόντα που ερευνήθηκαν με παλιά κριτήρια»): kept with every result.
//   1 (no «rv») — before 28/11: photos without «which variant they show» on older results, engines without the states
//                 consent / server error / memory of searches
//   2 — 28/11: photos tied to OUR variant on every hit, the engines' real states, the memory of searches
// A result of older rules is researched again ONLY when the product still lacks something (never the whole catalog),
// after the products never researched, and its old result is kept until the new one comes.
//   3 — 25/12 (B217): an answer of another subject (Bing: Wikipedia, banks…) or a SearXNG whose engines were all silent
//                 is no answer — before, such a product was written «not found» / «no results» although nobody had looked
const RESEARCH_VERSION = 3;
// («older rules» that change the result: before 25/11 — the photos were not tied to OUR variant then. A result of
//  25–28/11 without «rv» already followed them: not «old» — seen 28/11: 4.826 «old» was nearly the whole catalog)
const RULES_FROM = Date.parse('2026-11-25T00:00:00Z');
// (3: only the results that say «nothing» — what was found by the older rules was found)
const emptyByOldRules = (prev) => !!(prev && (prev.status === 'not_found' || prev.status === 'no_results') && (prev.queries || 0) > 0 && (Number(prev.rv) || 1) < 3);
const oldRules = (prev) => emptyByOldRules(prev) || !!(prev && prev.status && (Number(prev.rv) || 1) < RESEARCH_VERSION && (Number(prev.rv) || 1) < 2 && new Date(prev.runAt || prev.at || 0).getTime() < RULES_FROM);
/**
 * (2/12 «δεν είμαστε σε cloud, στον υπολογιστή μου είμαστε — να μην περιορίζεται») a product the computer may take BEFORE
 * its turn, when it has nothing else to do: something found and something still missing (a second shop, the EAN…) and
 * researched ≥3 days ago (the remembered searches are 3 days old: the engines are asked afresh), or nothing found and
 * researched ≥5 days ago. Never a failed one (it has its own pace) or one researched today.
 */
const PULL_PARTIAL_MS = 3 * 864e5, PULL_EMPTY_MS = 5 * 864e5;
// (11/12 «η έρευνα να μη σταματάει, προγραμματίζει για τις επόμενες μέρες, γιατί δεν τα κάνει live;») with «Αυτόματα,
// συνεχώς» on (Κέντρο AI) the free computer takes products twice as early (something missing: 1½ day · nothing found:
// 2½ days, a dry round still doubles it) and the re-checks of the next 7 days, not 48 hours. Never one researched in the
// last 24 hours: its searches would give the same pages again.
function fast() { try { return !!require('./settings').all().aiAuto; } catch (_) { return false; } }
const pullScale = () => (fast() ? 0.5 : 1);
const aheadMs = () => (fast() ? 7 * 864e5 : 48 * 36e5);
function pullable(prev, now) {
  if (!prev || !prev.status || FAILED.has(prev.status)) return false;
  const age = (now || Date.now()) - new Date(prev.at || 0).getTime();
  // (9/12) a round that brought nothing new doubles the wait (3 → 6 → 12 → 24 → 48 days; nothing found: 5 → 10 → 20 → 40):
  // the free computer takes first what may still change, not the same searches every 3 days
  const dry = Math.min(4, Number(prev.dry) || 0), k = pullScale();
  if (age < 864e5) return false;
  if (prev.status === 'partial' || prev.status === 'family_only') return age >= PULL_PARTIAL_MS * k * Math.pow(2, dry);
  if (prev.status === 'not_found' || prev.status === 'no_results') return age >= PULL_EMPTY_MS * k * Math.pow(2, Math.min(3, dry));
  return false;
}
/** When a product BECOMES pullable (the same rule as pullable(), as a time): Infinity when it never is. */
function pullAt(prev) {
  if (!prev || !prev.status || FAILED.has(prev.status)) return Infinity;
  const at = new Date(prev.at || 0).getTime();
  const dry = Math.min(4, Number(prev.dry) || 0), k = pullScale();
  if (prev.status === 'partial' || prev.status === 'family_only') return at + Math.max(864e5, PULL_PARTIAL_MS * k * Math.pow(2, dry));
  if (prev.status === 'not_found' || prev.status === 'no_results') return at + Math.max(864e5, PULL_EMPTY_MS * k * Math.pow(2, Math.min(3, dry)));
  return Infinity;
}
/**
 * (10/12 «δεν δείχνει όλα τα υπόλοιπα — όσο περνάει η ώρα δείχνει κι άλλα· λέει τελειώνει 11:40 αλλά δεν ξέρω πόσα είναι
 * πραγματικά») The WHOLE work the computers do while they work on — what feedWebResearch gives them, by the same rules as
 * candidates(), in one scan: what is due now (and the results of older rules) · whenever a runner is free, the re-checks
 * of the next 48 hours · and the products it may take early (pullable; setting webResearchPull). The old count was the
 * first part only: the computer went on with the other two and the number «found» more as the hours passed.
 * + WHEN each other product enters that work (its re-check comes within 48 h, or it may be taken early), next 14 days,
 * and how many products have nothing missing / something missing in all.
 * → { pool, due, ahead, early, later, entries: [ms], byDay: [n × 14 local days from today], complete, needing, never, total }
 */
const ENTRY_DAYS = 14;
function workPool(o) {
  const opt = o || {};
  const now = opt.now || Date.now();
  const AHEAD_MS = aheadMs();
  let pullOn = true;
  try { pullOn = require('./settings').all().webResearchPull !== false; } catch (_) { /* default */ }
  const catalog = require('./catalog');
  const L = catalog.links();
  const d = data();
  const mk = require('./market').results();
  const lim = limits();
  const out = { at: now, pool: 0, due: 0, ahead: 0, early: 0, later: 0, entries: [], byDay: new Array(ENTRY_DAYS).fill(0), complete: 0, needing: 0, never: 0, total: 0, pullOn };
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const dayOf = (t) => Math.floor((t - day0.getTime()) / 864e5);
  for (const site of catalog.SITES) {
    for (const p of catalog.load(site).products) {
      if (p.type === 'variation' || p.status === 'draft' || p.status === 'private') continue;
      if (site === 'st' && L.stToSf.has(p.id)) continue;
      out.total++;
      const k = site + ':' + p.id;
      const needs = needsOf(p, mk[k] || { stats: null }, lim);
      const prev = d.products[k];
      const left = !needs.length ? needs : prev && prev.status ? openNeeds(needs, prev.hits, prev) : needs;
      if (!left.length) { out.complete++; continue; }
      out.needing++;
      if (!prev || !prev.status) out.never++;
      const due = dueAt(prev);
      const at = new Date((prev && prev.at) || 0).getTime();
      const old = oldRules(prev);
      if (due <= now || (old && now - at > 864e5)) { out.due++; out.pool++; continue; }
      if (due <= now + AHEAD_MS) { out.ahead++; out.pool++; continue; }
      if (pullOn && pullable(prev, now)) { out.early++; out.pool++; continue; }
      if (fast() && prev && prev.status && !FAILED.has(prev.status) && now - at >= 864e5) { out.early++; out.pool++; continue; } // (11/12: «συνεχώς» takes it too)
      out.later++;
      const enter = Math.min(due - AHEAD_MS, pullOn ? pullAt(prev) : Infinity, old ? at + 864e5 : Infinity);
      if (enter <= now + ENTRY_DAYS * 864e5) {
        out.entries.push(Math.max(now + 1, enter));
        const di = dayOf(Math.max(now, enter));
        if (di >= 0 && di < ENTRY_DAYS) out.byDay[di]++;
      }
    }
  }
  return out;
}
function candidates(limit, opts) {
  const ahead = Math.max(0, Number((opts || {}).ahead) || 0); // (1/12) idle computer: what is due in the next hours, now
  const pull = !!(opts || {}).pull;
  // (11/12 «θέλω πάντα να μη σταματάει» — pack 11/12: 0 left, 8.227 «in line for later», the PC idle) «Αυτόματα, συνεχώς»
  //  and nothing else to do: ANY product that still misses something and was researched ≥24 h ago, the oldest research
  //  first — the computer never stands idle while something is missing (the engines keep their own pace)
  const fill = !!(opts || {}).fill;
  const catalog = require('./catalog');
  const L = catalog.links();
  const d = data();
  const now = Date.now();
  const out = [];
  const mk = require('./market').results();
  const lim = limits();
  for (const site of catalog.SITES) {
    for (const p of catalog.load(site).products) {
      if (p.type === 'variation' || p.status === 'draft' || p.status === 'private') continue;
      if (site === 'st' && L.stToSf.has(p.id)) continue; // the same product on SpecialForces is looked up once
      const needs = needsOf(p, mk[site + ':' + p.id] || { stats: null }, lim);
      const k = site + ':' + p.id;
      const prev = d.products[k];
      const owed = (prev && prev.again) || []; // (31/12) a person's «Έλεγχος ξανά» the engines cut short
      if (!needs.length && !owed.length) continue;
      const left0 = prev && prev.status ? openNeeds(needs, prev.hits, prev) : needs;
      const left = owed.length ? [...new Set(owed.concat(left0))] : left0;
      if (!left.length) continue;
      const old = oldRules(prev) && now - new Date(prev.at || 0).getTime() > 864e5;
      const early = pull && dueAt(prev) > now + ahead && pullable(prev, now);
      const age = prev ? now - new Date(prev.at || 0).getTime() : Infinity;
      if (fill) {
        if (!prev || !prev.status || age < 864e5 || (FAILED.has(prev.status) && dueAt(prev) > now)) continue;
        if (age < fillWaitMs(prev, p)) continue; // (14/12) fruitless rounds on an unchanged product: later and later
        out.push(Object.assign(itemOf(site, p, prev, left), { rank: Math.min(...left.map((x) => ORDER[x])), score: Math.min(365, age / 864e5) - Math.min(3, Number(prev.dry) || 0) / 2, reason: 'συνεχώς: ό,τι λείπει ακόμα, η παλιότερη έρευνα πρώτη' }));
        continue; // (all of them are looked at: the oldest are chosen, not the first in the catalog)
      }
      if (dueAt(prev) > now + ahead && !old && !early) continue;
      const score = left.reduce((a, n) => a + WEIGHT[n], 0) + (prev ? 0 : 3) + (p.inStock !== false ? 1 : 0) - (old && dueAt(prev) > now ? 1 : 0) - (early ? (prev.status === 'partial' ? 2 : 4) : 0) - Math.min(3, Number(prev && prev.dry) || 0);
      out.push(Object.assign(itemOf(site, p, prev, left), { rank: Math.min(...left.map((x) => ORDER[x])), score }));
      if (limit && out.length > limit * 4) break; // enough to choose from (never the whole catalog in memory twice)
    }
  }
  // (30/11, the owner: «specialforces.gr ΠΡΩΤΑ, ολοκληρωμένα· μετά όλο το stratiotikaeidi.gr») every product of
  // SpecialForces that still needs research comes before any of StratiotikaEidi (setting researchOrder: 'mixed' = as before)
  let order = 'sf-first';
  try { order = require('./settings').all().researchOrder || 'sf-first'; } catch (_) { /* default */ }
  const siteRank = (x) => (order === 'sf-first' && String(x.k || '').startsWith('st:') ? 1 : 0);
  out.sort((a, b) => siteRank(a) - siteRank(b) || b.score - a.score || a.rank - b.rank || b.price - a.price);
  return out.slice(0, limit || out.length);
}

/**
 * Which products need research again, and why (28/11 §26) — counted, never run all at once:
 * never (never researched, something missing) · oldRules (older rules, something still missing) · failed (the last
 * research failed: engines, pages) · stale (over 60 days, something missing) · open (researched by today's rules, due
 * later by its schedule) · notNeeded (nothing missing). → { counts, at }
 */
let restudyMemo = null;
function restudy(fresh) {
  if (!fresh && restudyMemo && Date.now() - restudyMemo.t < 10 * 60000) return restudyMemo.v; // (asked by Σύστημα every 20″)
  const v = restudy0();
  restudyMemo = { t: Date.now(), v };
  return v;
}
function restudy0() {
  const catalog = require('./catalog');
  const L = catalog.links();
  const d = data();
  const mk = require('./market').results();
  const lim = limits();
  const now = Date.now();
  const counts = { never: 0, oldRules: 0, failed: 0, stale: 0, open: 0, notNeeded: 0 };
  for (const site of catalog.SITES) {
    for (const p of catalog.load(site).products) {
      if (p.type === 'variation' || p.status === 'draft' || p.status === 'private') continue;
      if (site === 'st' && L.stToSf.has(p.id)) continue;
      const needs = needsOf(p, mk[site + ':' + p.id] || { stats: null }, lim);
      const prev = d.products[site + ':' + p.id];
      const left = prev && prev.status ? openNeeds(needs, prev.hits, prev) : needs;
      if (!left.length) { counts.notNeeded++; continue; }
      if (!prev) counts.never++;
      else if (oldRules(prev)) counts.oldRules++;
      else if (FAILED.has(prev.status)) counts.failed++;
      else if (now - new Date(prev.at || 0).getTime() > 60 * 864e5) counts.stale++;
      else counts.open++;
    }
  }
  return { counts, at: new Date(now).toISOString(), version: RESEARCH_VERSION };
}
/** The products a person chose (or one product) — searched now, whatever the schedule. mode 'full': the whole plan. */
function itemsFor(keys, mode) {
  const catalog = require('./catalog');
  const d = data();
  const mk = require('./market').results();
  const out = [];
  for (const k of keys) {
    const m = String(k).match(/^(sf|st):(\d+)$/);
    if (!m) continue;
    const p = catalog.byId(m[1]).get(Number(m[2]));
    if (!p) continue;
    const prev = d.products[k];
    const needs = needsOf(p, mk[k] || { stats: null });
    const left = prev && prev.status ? openNeeds(needs, prev.hits, prev) : needs;
    // a full research looks for everything (a product with a code is checked too: its code, EAN, photos, prices)
    const all = ['sku', 'ean', 'images', 'brand', 'price'];
    out.push(Object.assign(itemOf(m[1], p, prev, mode === 'full' ? all : left.length ? left : needs.length ? needs : all), mode === 'full' ? { mode: 'full' } : {}));
  }
  return out;
}

// the kind of product in English: the shops abroad (and many Greek ones) write it so
const KIND_EN = [[/^ΣΑΚΙΔ/, 'backpack'], [/^ΠΑΝΤΕΛ/, 'pants'], [/^ΜΠΟΥΦΑΝ/, 'jacket'], [/^ΑΡΒΥΛ|^ΜΠΟΤ/, 'boots'], [/^ΠΑΠΟΥΤΣ/, 'shoes'], [/^ΓΑΝΤ/, 'gloves'], [/^ΦΑΚΟΣ|^ΦΑΚΟΙ|^ΦΑΚΟ$/, 'flashlight'],
  [/^ΜΑΧΑΙΡ|^ΣΟΥΓΙ/, 'knife'], [/^ΘΗΚ/, 'pouch'], [/^ΖΩΝ/, 'belt'], [/^ΚΑΠΕΛ|^ΤΖΟΚΕ/, 'cap'], [/^ΣΚΟΥΦ/, 'beanie'], [/^ΓΥΑΛΙ/, 'glasses'], [/^ΚΙΑΛ/, 'binoculars'], [/^ΔΙΟΠΤΡ|^ΟΠΤΙΚ[ΟΑ]$/, 'scope'],
  [/^ΦΥΣΙΓΓ/, 'shells'], [/^ΒΟΛΙΔ|^ΣΚΑΓΙ/, 'pellets'], [/^ΜΠΛΟΥΖ|^ΦΑΝΕΛ/, 't-shirt'], [/^ΠΟΥΚΑΜ|^ΧΙΤΩΝ/, 'shirt'], [/^ΓΙΛΕΚ/, 'vest'], [/^ΚΑΛΤΣ/, 'socks'], [/^ΣΚΗΝ/, 'tent'],
  [/^ΥΠΝΟΣΑΚ/, 'sleeping bag'], [/^ΜΠΑΤΑΡ/, 'battery'], [/^ΦΟΡΤΙΣΤ/, 'charger'], [/^ΡΟΛΟΙ/, 'watch'], [/^ΣΗΜΑ|^ΔΙΑΚΡΙΤΙΚ/, 'patch'], [/^ΖΑΚΕΤ|^FLEECE/, 'fleece'], [/^ΦΟΥΤΕΡ/, 'hoodie'],
  [/^ΤΣΑΝΤ|^ΣΑΚΟΣ/, 'bag'], [/^ΒΕΡΜΟΥΔ|^ΣΟΡΤΣ/, 'shorts'], [/^ΓΕΜΙΣΤΗΡ/, 'magazine'], [/^ΑΕΡΟΒΟΛ/, 'air rifle'], [/^ΚΑΡΑΜΠΙΝ/, 'shotgun'], [/^ΜΑΣΚ/, 'mask'], [/^ΚΡΑΝ/, 'helmet'],
  [/^ΕΠΙΓΟΝΑΤ/, 'knee pads'], [/^ΠΑΓΟΥΡ/, 'bottle'], [/^ΦΙΛΤΡ/, 'filter'], [/^ΠΥΞΙΔ/, 'compass'], [/^ΣΚΟΠΕΥΤ/, 'sight'], [/^ΛΑΒ/, 'grip'], [/^ΙΜΑΝΤ/, 'sling'], [/^ΚΟΝΤΟΜΑΝΙΚ/, 't-shirt']];
function kindEn(title) {
  const first = U.stripTonos(String(title || '').split(/\s+/)[0] || '').toUpperCase();
  const k = KIND_EN.find(([re]) => re.test(first));
  return k ? k[1] : '';
}

/**
 * The plan of searches for a product → [{ q, why }] (why: code · ean · exact · title · model · family · code-alone ·
 * code-flat · mpn · english · latin · nobrand · codes · ai). it.round: later rounds put the other ways first;
 * it.aiQueries: searches the AI of a computer proposed (checked: never a search with a code that is not ours).
 */
// brands written more than one way by the shops (the first is how we search it first)
const BRAND_ALT = [[/^MORAKNIV$/i, ['Mora']], [/^MIL-?TEC$/i, ['Miltec', 'Mil-Tec']], [/^5\.?11( TACTICAL)?$/i, ['5.11 Tactical', '511']], [/^HELIKON(-TEX)?$/i, ['Helikon-Tex', 'Helikon']],
  [/^MECHANIX( WEAR)?$/i, ['Mechanix Wear', 'Mechanix']], [/^NITE ?CORE$/i, ['Nitecore']], [/^LEATHERMAN$/i, []], [/^PENTAGON$/i, []]];
function brandAlts(brand) {
  const b = U.collapse(brand || '');
  if (!b) return [];
  const out = [];
  for (const [re, alts] of BRAND_ALT) if (re.test(b)) out.push(...alts);
  // (30/11) every spelling the brand registry knows (CRKT → Columbia River Knife & Tool), never its misspellings
  try { out.push(...require('./brands').alts(b)); } catch (_) { /* registry not readable: the list above */ }
  if (/-/.test(b)) out.push(b.replace(/-/g, ''), b.replace(/-/g, ' '));
  const seen = new Set([U.foldKey(b)]);
  return out.filter((x) => { const k = U.foldKey(x); if (seen.has(k)) return false; seen.add(k); return true; });
}
/** The brand of a title filed without one: a known form (5.11 TACTICAL, MIL-TEC) or its first Latin word. */
function brandOfTitle(title) {
  const t = U.collapse(U.decodeEntities(title || ''));
  const m = t.match(/(?:^|\s)(5\.11(?:\s+TACTICAL)?)(?=\s|$)/i);
  if (m) return m[1];
  return guessBrand(t);
}

function planOf(it, max) {
  const market = require('./market');
  const title = U.collapse(U.decodeEntities(it.name));
  // no brand filed: the one the title writes (searched as such — never used as a code)
  const brand = U.collapse(U.decodeEntities(it.brand || it.brandGuess || brandOfTitle(title) || ''));
  const filed = !!(it.brand || it.brandGuess); // a brand only guessed from the title never goes before a code
  const withBrand = brand && !U.foldKey(title).includes(U.foldKey(brand)) ? brand + ' ' + title : title;
  // (7/12) with our code: a shop's code written in the title (our SKU, 0479/SW/Civ) is set apart from the model words
  // — the model is searched as the shops write it (brand + model), the code in the searches of the code
  const f = market.features({ name: it.name, brand, sku: it.sku || '' });
  // (7/12) a number with a decimal point stays as written: «COBRA 8.0», not «COBRA 80» (in quotes it found nothing)
  const shown = new Map();
  for (const t of market._id.tokensOf(title)) if (/^\d+[.,]\d+$/.test(t)) shown.set(t.replace(/[.,]/g, ''), t.replace(',', '.'));
  const keys = f.keys.filter((k) => /[A-Z0-9]/.test(k) && U.foldKey(k) !== U.foldKey(brand).replace(/[^A-Z0-9]/g, '')).map((k) => shown.get(k) || k);
  // a code with a copy's date stamp is no code (Mora-1755379572): never searched
  const sku = U.junkSku(it.sku) ? '' : U.collapse(it.sku || '');
  const skuFlat = U.normSku(sku);
  const ean = gtin(it.ean) ? String(it.ean).replace(/\D/g, '') : '';
  const mpn = U.junkSku(it.mpn) ? '' : U.collapse(it.mpn || '');
  const en = kindEn(title) || kindEn(it.cat || '');
  const colours = [...market.coloursOf(it.name)].map((c) => c.toLowerCase());
  // the model as the shops write it, in Latin letters (no Greek type words, colours or sizes)
  const latin = title.split(/\s+/).filter((w) => !/[Ͱ-Ͽ]/.test(w)).join(' ');
  const model = keys.join(' ');
  // the Greek kind of the product (its first word or its category): how Greek shops name it
  const kindGr = /^[Α-ΩΆ-Ώ]{4,}$/.test(U.greekUpper(title.split(/\s+/)[0] || '')) ? title.split(/\s+/)[0] : (it.cat && /[Ͱ-Ͽ]/.test(it.cat) ? U.collapse(it.cat).split(/\s+/)[0] : '');
  const first = [], alt = [];
  const add = (list, q, why) => list.push({ q, why });
  // a code that already writes the brand (Mora-14690 of MORAKNIV): searched alone — «MORAKNIV Mora-14690» finds less
  const skuHasBrand = sku && [brand, ...brandAlts(brand)].some((b) => { const k = U.foldKey(b).replace(/[^A-Z0-9]/g, ''); return k.length >= 3 && U.normSku(sku).startsWith(k); });
  if (sku) add(first, `${filed && !skuHasBrand ? brand : ''} ${sku}`.trim(), 'code');
  // (10/12) the brand's official site (registry): its page of our model gives the maker's code, EAN and photos
  const offSite = Array.isArray(it.official) && it.official.length ? String(it.official[0]) : '';
  if (offSite && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(offSite) && (model || mpn || sku)) add(first, `site:${offSite} ${mpn || model || sku}`.trim(), 'official');
  if (ean) add(first, ean, 'ean');
  if (brand && model && colours.length) add(first, `"${brand} ${model}" ${colours.join(' ')}`, 'exact');
  add(first, withBrand, 'title');
  // (a one-letter version word — the C / S of «(C)», «(S)» — is left to the comparison: as a search word it finds nothing)
  const model2 = keys.filter((k) => k.length > 1).length >= 2 ? keys.filter((k) => k.length > 1).join(' ') : model;
  if (brand && model) add(first, `${brand} ${model2}`, 'model');
  // the model in quotes, without colour or kind: the exact name of the model (finds the pages of all its shops)
  if (brand && model) add(first, `"${brand} ${model}"`, 'exact-model');
  // the model words without its codes («5.11 ALL HAZARDS AMMO MULE» of «… 56084»): the name the shops give it
  const words = keys.filter((k) => !f.codes.some((c) => U.normSku(c) === U.normSku(k)) && !/^\d+(\.\d+)?$/.test(k));
  if (brand && words.length >= 2 && words.length < keys.length) add(alt, `"${brand} ${words.join(' ')}"`, 'model-words');
  // the Latin name of the title as written (WATERPROOF of «PORTWEST WATERPROOF PERFORMANCE SOCK» is kept), no colour
  const latinNc = latin.split(/\s+/).filter((w) => !market.coloursOf(w).size && !/^\(.*\)$/.test(w)).join(' ');
  if (brand && latinNc.split(/\s+/).length >= 3 && U.foldKey(latinNc).includes(U.foldKey(brand))) add(alt, `"${latinNc}"`, 'exact-title');
  if (sku && skuFlat.length >= 5 && /\d/.test(skuFlat)) { add(alt, sku, 'code-alone'); if (skuFlat !== sku.toUpperCase()) add(alt, skuFlat, 'code-flat'); }
  if (mpn && U.normSku(mpn) !== skuFlat) add(alt, `${brand} ${mpn}`.trim(), 'mpn');
  if (en && (brand || keys.length)) add(alt, `${brand} ${model} ${en} ${colours.join(' ')}`.replace(/\s+/g, ' ').trim(), 'english');
  if (kindGr && brand && model && !U.foldKey(withBrand).startsWith(U.foldKey(kindGr) + ' ' + U.foldKey(brand))) add(alt, `${kindGr} ${brand} ${model}`, 'greek');
  // the brand as other shops write it (MORAKNIV / Mora, MIL-TEC / Miltec)
  for (const b of brandAlts(brand).slice(0, 2)) if (model) add(alt, `${b} ${model}${en ? ' ' + en : ''}`, 'brand-alt');
  // the model without its colour: finds the family (the other colours / sizes and their pages), never a value for ours
  if (brand && model && colours.length) add(alt, `"${brand} ${model}"${en ? ' ' + en : ''}`, 'family');
  if (!it.brand) {
    // no brand filed: the model words / codes of the title (a product without a brand is still searched in earnest)
    if (latin && latin !== title) add(alt, latin, 'latin');
    if (keys.filter((k) => /[A-Z]{2}/.test(k)).length >= 2) add(alt, model + (en ? ' ' + en : ''), 'nobrand');
  } else if (latin && U.foldKey(latin) !== U.foldKey(withBrand)) add(alt, U.foldKey(latin).includes(U.foldKey(brand)) ? latin : `${brand} ${latin}`, 'latin');
  for (const c of f.codes.slice(0, 2)) if (!U.junkSku(c)) add(alt, brand && filed ? `${brand} ${c}` : brand && U.normSku(c).length < 6 ? `${brand} ${c}` : c, 'codes');
  for (const q of (it.aiQueries || []).slice(0, 4)) add(alt, q, 'ai');
  const order = (it.round || 0) % 2 === 1 ? first.slice(0, 1).concat(alt, first.slice(1)) : first.concat(alt);
  const seen = new Set();
  return order.map((x) => ({ q: U.collapse(x.q), why: x.why })).filter((x) => { const k = U.foldKey(x.q.replace(/"/g, '')) + '|' + /"/.test(x.q); if (x.q.replace(/"/g, '').length < 4 || seen.has(k)) return false; seen.add(k); return true; }).slice(0, max || DEFAULT_LIMITS.maxQueries);
}
function queriesOf(it, max) { return planOf(it, max).map((x) => x.q); }
// ---------- (29/11 «ανοίγει πολλές άκυρες σελίδες») is a result worth opening at all? ----------
// Measured in the synthetic world: of 945 pages opened, 12% were the product, 48% another product, 22% no product at
// all. A result is opened only when what the engine shows of it (title, text, address) names our code / EAN, or our
// brand with a word of our model, or most of our model's words when the title leaves the brand out. A result the
// engine gave without any title is opened as before (nothing to judge it by).
function relevanceOf(it) {
  const market = require('./market');
  const brand = U.collapse(it.brand || it.brandGuess || brandOfTitle(it.name) || '');
  const sq = (x) => U.foldKey(x).replace(/[^A-Z0-9Α-Ω]/g, '');
  const brandKeys = [brand].concat(brandAlts(brand)).map(sq).filter((b) => b.length >= 2);
  const keys = market.features({ name: it.name, brand }).keys.map(sq).filter((k) => k.length >= 2 && !brandKeys.includes(k));
  const codes = [it.sku, it.mpn].filter((c) => c && !U.junkSku(c)).map((c) => U.normSku(c)).filter((c) => c.length >= 4);
  return { brandKeys, keys, codes, ean: gtin(it.ean) || '' };
}
function worthOpening(rel, r) {
  // (nothing to judge it by — no title, or one of a letter or two — : opened as before)
  if (!r || String((r.title || '') + (r.snippet || '')).replace(/[^A-Za-z0-9Α-Ωα-ωΆ-ώ]/g, '').length < 4) return { ok: true };
  let path = '';
  // (the site's own name too: www.mil-tec.de says MIL-TEC)
  try { const x = new URL(r.url); path = (x.hostname.replace(/^www\./, '').replace(/\.[a-z]{2,6}$/i, '') + ' ' + decodeURIComponent(x.pathname)).replace(/[-_/.+]+/g, ' '); } catch (_) { path = ''; }
  const text = `${r.title || ''} ${r.snippet || ''} ${path}`;
  const squashed = U.foldKey(text).replace(/[^A-Z0-9Α-Ω]/g, '');
  if (rel.ean && text.replace(/\D/g, ' ').split(/\s+/).some((x) => x === rel.ean || x === rel.ean.replace(/^0/, ''))) return { ok: true, why: 'ean' };
  if (rel.codes.some((c) => squashed.includes(c))) return { ok: true, why: 'code' };
  // (words as written: «M-PACT» is MPACT, «8.0» is 80 — split on spaces only, then squashed)
  const words = U.foldKey(text).split(/[\s,;:|/()\[\]«»"']+/).filter(Boolean);
  const parts = words.flatMap((t) => t.split(/[^A-Z0-9Α-Ω]+/)).filter(Boolean);
  // (and two neighbours together: «m-pact» of an address is MPACT)
  const toks = new Set(words.map((t) => t.replace(/[^A-Z0-9Α-Ω]/g, '')).concat(parts, parts.slice(1).map((t, i) => parts[i] + t)).filter(Boolean));
  const hasBrand = rel.brandKeys.some((b) => (b.length >= 3 ? squashed.includes(b) : toks.has(b)));
  if (!rel.keys.length) return { ok: hasBrand || !rel.brandKeys.length, why: 'brand' };
  const has = (k) => toks.has(k) || (/\d/.test(k) && /[A-Z]/.test(k) && k.length >= 4 && squashed.includes(k)) || (/\d/.test(k) && k.length >= 3 && [...toks].some((t) => t.startsWith(k)));
  const hits = rel.keys.filter(has).length;
  if (hasBrand && hits >= 1) return { ok: true, why: 'brand+model' };
  if (hits >= Math.min(2, rel.keys.length) && hits * 2 >= rel.keys.length) return { ok: true, why: 'model' };
  return { ok: false, why: hasBrand ? 'η μάρκα χωρίς το μοντέλο μας' : hits ? 'λίγες λέξεις του μοντέλου, όχι η μάρκα' : 'άσχετος τίτλος' };
}
/** Looser asks of a shop's search when the first found nothing: our code (a real one), then the brand + the model's main word. */
function shopLooseOf(it, first) {
  const out = [];
  const sku = U.junkSku(it.sku) ? '' : U.collapse(it.sku || '');
  if (sku && U.normSku(sku).length >= 5 && /\d/.test(sku)) out.push(sku);
  const brand = U.collapse(it.brand || guessBrand(it.name) || '');
  const words = String(first || '').split(/\s+/).filter((w) => w && U.foldKey(w) !== U.foldKey(brand) && !/^\d+([.,]\d+)?[A-ZΑ-Ω]{0,3}$/i.test(w) && w.length >= 3);
  if (brand && words[0]) out.push(brand + ' ' + words[0]);
  return [...new Set(out.filter((q) => U.foldKey(q) !== U.foldKey(first)))].slice(0, 2);
}
/** What a shop's own search is asked: the brand and the model (no colour, no quotes) — as its titles write it. */
function shopQueryOf(it, plan) {
  const pick = (w) => (plan || []).find((x) => x.why === w);
  const s = pick('model') || pick('exact-model') || pick('title');
  return s ? U.collapse(s.q.replace(/"/g, '')).slice(0, 80) : '';
}
function queryOf(it) { return queriesOf(it)[0]; }

/** One address, written one way (no #, no tracking tails, no trailing slash): the same page is never read twice. */
function normUrl(u) {
  return U.urlKey(u); // (1/12 audit: the same key as the merge of the engines — http/https and www are one page)
}
// ---------- what each site gave in earlier researches (1/12) ----------
// From the pages of every research: per site, how many were the same / another product (a product page at all), not a
// product page, blocked (Cloudflare, 403, «Just a moment») or failed. A site whose pages are never product pages (a
// forum, a magazine, a search page) or that blocks every reading is left out of the next researches for 14 days, then
// tried again (a site may change). The maker / supplier / known competitors are never left out (codefind loop).
const HOSTS_KEY = 'research-hosts';
// (1/12 audit) a 429 is «too fast» — our own pace — not a refusal of the shop: it never counts toward «blocked»
const BLOCKED_RX = /cloudflare|just a moment|\b403\b|μπλόκαρε|δεν επιτρέπει|captcha|\b1015\b/i;
// a host that does not resolve / whose certificate fails, again and again, gives nothing either (skipped like a block)
const DEAD_RX = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|CERT_|certificate|self.signed|δεν βρέθηκε η διεύθυνση/i;
function learnHosts(traces) {
  const add = new Map();
  let ti = 0;
  const deadSeen = new Set(); // (one dead count per research, not per page: a brief outage is not 3 strikes — 1/12 review)
  for (const t of Object.values(traces || {})) { ti++; for (const p of (t && t.pages) || []) {
    if (!p || !p.host) continue;
    const e = add.get(p.host) || { product: 0, notProduct: 0, blocked: 0, failed: 0 };
    if (['same', 'other', 'similar', 'family'].includes(p.outcome)) e.product++;
    else if (p.outcome === 'not_product' || p.outcome === 'no_data') e.notProduct++;
    else if (p.outcome === 'error') { const w = String(p.why || '') + ' ' + String(p.code || ''); if (BLOCKED_RX.test(w)) e.blocked++; else if (DEAD_RX.test(w)) { if (!deadSeen.has(ti + '|' + p.host)) { deadSeen.add(ti + '|' + p.host); e.dead = (e.dead || 0) + 1; } e.failed++; } else e.failed++; }
    add.set(p.host, e);
  } }
  if (!add.size) return 0;
  store.updateSoon(HOSTS_KEY, {}, (d) => {
    d.hosts = d.hosts || {};
    const now = U.nowIso();
    for (const [h, e] of add) {
      const x = d.hosts[h] = d.hosts[h] || { product: 0, notProduct: 0, blocked: 0, failed: 0 };
      for (const k of Object.keys(e)) x[k] = (x[k] || 0) + e[k];
      x.at = now;
      // a product page found: it gives products — nothing to hold against it
      if (e.product) { x.notProduct = Math.min(x.notProduct, 2); x.blocked = 0; delete x.skipUntil; }
      const why = x.product ? '' : x.blocked >= 3 ? 'blocked' : (x.dead || 0) >= 3 ? 'dead' : x.notProduct >= 5 ? 'not_product' : '';
      if (why && !x.skipUntil) { x.skipUntil = new Date(Date.now() + 14 * 864e5).toISOString(); x.why = why; }
    }
    // the oldest go when there are too many (the screen and the payload stay small)
    const keys = Object.keys(d.hosts);
    if (keys.length > 6000) for (const k of keys.sort((a, b) => String(d.hosts[a].at).localeCompare(String(d.hosts[b].at))).slice(0, keys.length - 6000)) delete d.hosts[k];
    return d;
  }, SOON_MS);
  return add.size;
}
/** The sites left out now → { skip: [hosts], view: [{ host, why, until, … }] } */
function hostAdvice(now) {
  const t = now || Date.now();
  const d = (store.read(HOSTS_KEY, null) || {}).hosts || {};
  const view = [];
  for (const [h, x] of Object.entries(d)) if (x.skipUntil && new Date(x.skipUntil).getTime() > t) view.push(Object.assign({ host: h }, x));
  view.sort((a, b) => (b.notProduct + b.blocked) - (a.notProduct + a.blocked));
  return { skip: view.map((x) => x.host).slice(0, 2000), view };
}

// pages that are never a product: the shop's search, tags, blog posts, files
// (29/11: and the shops' categories, brands, collections without a product — a list is never «the same product»)
const NOT_PRODUCT = /[?&](s|q|search|query|keyword)=|\/(showthread|viewtopic)\.php|\/(forums?|threads?|topics?|questions?|community|discussions?|wiki|search|tag|tags|blog|news|article|articles|product-category|product-tag|categor(y|ies)|kategori[a-z]*|brands?|manufacturers?|marka|markes)(\/|$)|\/collections\/[^/]+\/?$|route=product\/(category|manufacturer|search)|\.(pdf|jpe?g|png|webp|gif|zip|docx?|xlsx?)$/i;

/**
 * (1/12 audit: 27.743 pages read were «not a product» — 58%) addresses that are never ONE product, known before opening
 * them: a home page (/, /el/, /en/), a page of a list (/page/2, ?page=2, ?p=3, ?limit=, ?orderby=), the shop's list
 * itself (/shop/, /eshop/, /products/, /proionta/).
 */
function listingUrl(u) {
  let x; try { x = new URL(String(u || '')); } catch (_) { return false; }
  const p = x.pathname.replace(/\/+$/, '').toLowerCase();
  // (a home page — unless its query names one product: ?p=4567, ?product_id=…, ?route=product/…)
  if ((!p || /^\/(el|en|gr|de|it|fr|es)$/.test(p)) && !['p', 'product_id', 'id_product', 'route', 'product'].some((k) => x.searchParams.has(k))) return true;
  if (/\/page\/\d+$/.test(p)) return true;
  if (/^\/(?:(el|en|gr)\/)?(shop|eshop|store|products|proionta|προϊόντα|katastima)$/i.test(U.safeDecode(p))) return true;
  // (1/12 review: «/5-11-rush-24-backpack/» and «?p=4567» are PRODUCTS of WordPress shops — never guessed from a number)
  for (const k of x.searchParams.keys()) if (/^(page|paged|limit|orderby|per_page|product_count)$/i.test(k) && !x.searchParams.has('id_product') && !x.searchParams.has('product_id')) return true;
  return false;
}

/**
 * What kind of site a host is: own · competitor · supplier · maker · marketplace · irrelevant · shop (a shop not on our
 * list: recorded, proposed when it has several of our products — never thrown away because it is not on the list).
 */
function classify(host, ctx) {
  const sfind = require('./supplierfind');
  const c = ctx || {};
  if (c.own && c.own.has(host)) return 'own';
  if (c.compHosts && c.compHosts.has(host)) return 'competitor';
  if (c.supplierHosts && c.supplierHosts.has(host)) return 'supplier';
  if (sfind.COMPARE.test(host)) return 'compare';
  if (sfind.MARKETPLACE.test(host)) return 'marketplace';
  if (sfind.NEVER.test(host)) return 'irrelevant';
  // (10/12 «να καταλαβαίνει το site επίσημο κατασκευαστή») the registry's official site of the brand first; then an
  // address that IS the brand (alone or with a company word: 511TACTICAL, FOXOUTDOOR) = «likely», for a person's yes; the
  // brand with a shop word (MILTEC-SHOP, GLOCKSTORE) is a shop. Before: any address CONTAINING the brand was «maker».
  if (c.official && c.official.has(U.siteOf(host))) return 'official';
  const OS = require('./officialsite');
  const keys = c.bkeys && c.bkeys.length ? c.bkeys : OS.keysOf(c.brand || '');
  if (OS.looksOfficial(host, keys)) return 'maker';
  return 'shop';
}
const CLASS_LABEL = { compare: 'σύγκριση τιμών (Skroutz / BestPrice)', own: 'δικό μας', competitor: 'γνωστός ανταγωνιστής', supplier: 'αντιπρόσωπος / προμηθευτής', official: 'επίσημο site της μάρκας', maker: 'πιθανό site της μάρκας (θέλει έγκριση)', marketplace: 'marketplace', irrelevant: 'άσχετη πηγή', shop: 'νέο πιθανό κατάστημα' };

/** The brand written in a title of ours when the product has none filed: its first Latin word(s) (MIL-TEC of «ΣΑΚΙΔΙΟ MIL-TEC …»). */
// (10/12 audit, owner's #130 «η κατανόηση να βελτιώνει την έρευνα»: «ΦΑΚΟΣ P20 NITECORE» was searched with the brand
// «P20», «ΣΑΚΙΔΙΟ ASSAULT MIL-TEC» with «ASSAULT», «ΘΗΚΗ ΓΙΑ GLOCK 17» as the pistol GLOCK) first a brand of the registry
// written in the title (lib/identity.brandOf — never one after ΓΙΑ / FOR: that is what it fits), then the first Latin
// word that is no model code (no digits) and comes before ΓΙΑ / FOR
function guessBrand(name) {
  const title = U.collapse(U.decodeEntities(name || ''));
  try { const b = require('./identity').brandOf({ name: title, brand: '' }); if (b.others && b.others.length === 1) return b.others[0]; } catch (_) { /* no registry: the words */ }
  const ws = title.split(/\s+/);
  const stop = ws.findIndex((x, i) => i > 0 && /^(ΓΙΑ|ΓIA|FOR)$/i.test(U.stripTonos(x)));
  const w = (stop >= 0 ? ws.slice(0, stop) : ws).find((x) => /^[A-Za-z][A-Za-z&.-]{2,}$/.test(x) && !market0().coloursOf(x).size && !market0().MODIFIERS.has(U.foldKey(x)) && !market0()._id.WEAK.has(U.foldKey(x)));
  return w || '';
}
const market0 = () => require('./market');

/** Run `fn` over `list`, `n` at a time. */
async function pool(list, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, list.length)) }, async () => { while (i < list.length) { const x = list[i++]; await fn(x); } }));
}

// ---------- the colour of a photo, from its file name (the makers name their files: …_olive_20lt.jpg) ----------
const FILE_COLOUR = [[/(^|[^a-z])(black|schwarz|negro|noir|nero|mavro|blk)([^a-z]|$)/, 'BLACK'], [/(^|[^a-z])(olive|oliv|olivgrun|olivgruen|ladi|od[-_]?green|ranger[-_]?green)([^a-z]|$)/, 'OLIVE'],
  [/(^|[^a-z])(coyote|coyot)([^a-z]|$)/, 'COYOTE'], [/(^|[^a-z])(khaki|kaki|chaki)([^a-z]|$)/, 'KHAKI'], [/(^|[^a-z])(tan|sand|beige|desert)([^a-z]|$)/, 'SAND'], [/(^|[^a-z])(woodland)([^a-z]|$)/, 'WOODLAND'],
  [/(^|[^a-z])(multicam|mc)([^a-z]|$)/, 'MULTICAM'], [/(^|[^a-z])(flecktarn)([^a-z]|$)/, 'FLECKTARN'], [/(^|[^a-z])(grey|gray|grau|gkri)([^a-z]|$)/, 'GREY'], [/(^|[^a-z])(navy)([^a-z]|$)/, 'NAVY'],
  [/(^|[^a-z])(green|grun|gruen|prasino)([^a-z]|$)/, 'GREEN'], [/(^|[^a-z])(blue|blau|mple)([^a-z]|$)/, 'BLUE'], [/(^|[^a-z])(red|rot|kokkino)([^a-z]|$)/, 'RED'], [/(^|[^a-z])(white|weiss|lefko|aspro)([^a-z]|$)/, 'WHITE']];
function fileColours(u) {
  const f = String(u || '').split('?')[0].split('/').pop().toLowerCase().replace(/\.(jpe?g|png|webp|gif|avif)$/, '');
  const out = new Set();
  for (const [re, c] of FILE_COLOUR) if (re.test(f)) out.add(c);
  return out;
}
const COLOUR_NEAR = { GREEN: ['OLIVE'], OLIVE: ['GREEN'], SAND: ['COYOTE', 'KHAKI', 'BEIGE'], COYOTE: ['SAND'], KHAKI: ['SAND'], BEIGE: ['SAND'] };
const sameColour = (a, ours) => ours.has(a) || (COLOUR_NEAR[a] || []).some((x) => ours.has(x));

/**
 * The photos of a page that are OUR variant's, and how that is known → { images, how }
 *   variant  — the photos of the variant in our colour (schema.org / WooCommerce / Shopify variants)
 *   page     — a page of one colour, ours (its photos, minus any whose file names another colour)
 *   filename — the file name says our colour
 *   none     — several colours that cannot be told apart, or our colour is not there: no photo (never a guess)
 */
function imagesForVariant(pg, ourColours, ourSku) {
  const market = require('./market');
  const all = (pg.images || []).filter((u) => /^https?:\/\//i.test(u));
  const flat = U.normSku(ourSku || '');
  const byCode = flat.length >= 6 ? (pg.variants || []).filter((v) => v && U.normSku(v.sku || '') === flat && (v.images || []).length) : [];
  if (byCode.length) return { images: [...new Set(byCode.flatMap((v) => v.images))].slice(0, 6), how: 'variant' };
  const notOther = (u) => { const fc = fileColours(u); return !fc.size || [...fc].some((c) => sameColour(c, ourColours)); };
  const namesOurs = (u) => [...fileColours(u)].some((c) => sameColour(c, ourColours));
  const vs = (pg.variants || []).filter((v) => v && typeof v === 'object');
  const colourVars = vs.filter((v) => v.color);
  const pageColours = market.coloursOf(pg.name || '');
  if (!ourColours.size) {
    // our title names no colour: a page of several colours gives no photo (which one is ours?)
    if (new Set(colourVars.map((v) => U.foldKey(v.color))).size > 1) return { images: [], how: 'none' };
    return { images: all.filter((u) => fileColours(u).size <= 1).slice(0, 6), how: 'page' };
  }
  if (colourVars.length) {
    const mine = colourVars.filter((v) => [...market.coloursOf(v.color)].some((c) => sameColour(c, ourColours)));
    if (!mine.length) return { images: [], how: 'none' };
    const own = [...new Set(mine.flatMap((v) => v.images || []))].filter(notOther);
    if (own.length) return { images: own.concat(all.filter((u) => namesOurs(u) && !own.includes(u))).slice(0, 6), how: 'variant' };
    const named = all.filter(namesOurs);
    return { images: named.slice(0, 6), how: named.length ? 'filename' : 'none' };
  }
  if (pageColours.size && [...pageColours].some((c) => sameColour(c, ourColours))) return { images: all.filter(notOther).slice(0, 6), how: 'page' };
  // the page names no colour, ours does: only photos whose file names our colour
  const named = all.filter(namesOurs);
  return { images: named.slice(0, 6), how: named.length ? 'filename' : 'none' };
}

/** (8/12) The answer of market.score, as kept with a page (bounded). */
function decisionOf(r) {
  return { match: r.match || 'none', model: r.model || '', variant: r.variant || '', package: r.package || '', ...(r.size ? { size: r.size } : {}), why: String(r.why || '').slice(0, 200), ...(r.codeProof ? { codeProof: r.codeProof } : {}), ...(r.conflict ? { conflict: r.conflict } : {}) };
}
/**
 * (8/12) Every variant of a page — colour, size, its code, its EAN — at most 30. The variant(s) the research took as
 * ours (by our EAN, else by our whole code, else those of our colour the page view chose): ONE is marked `sel`; SEVERAL
 * are each marked `cand` and none is chosen (the research never picks one of them by itself). Marked ones are never
 * lost to the limit of 30.
 */
function pageVariantsOf(pg, view, byEan, byCode) {
  const vs = (pg.variants || []).filter((v) => v && typeof v === 'object');
  const all = vs.map((v) => ({ colour: String(v.color || '').slice(0, 40), size: String(v.size || '').slice(0, 20), sku: String(v.sku || '').slice(0, 60), ean: gtin(v.ean) || '' }));
  const idx = (fn) => all.map((v, i) => (fn(v) ? i : -1)).filter((i) => i >= 0);
  let hit = byEan ? idx((v) => v.ean === byEan) : [];
  if (!hit.length && byCode) hit = idx((v) => U.normSku(v.sku) === byCode);
  if (!hit.length && view && view.variant === 'ours' && view.pick) hit = view.pick.filter((i) => i >= 0 && i < all.length);
  const on = new Set(hit), mark = hit.length === 1 ? 'sel' : 'cand';
  const out = all.map((v, i) => (on.has(i) ? Object.assign(v, { [mark]: true }) : v)).filter((v) => v.colour || v.size || v.sku || v.ean);
  if (out.length <= 30) return out;
  const marked = out.filter((v) => v.sel || v.cand).slice(0, 30);
  const keep = new Set(marked.concat(out.filter((v) => !(v.sel || v.cand)).slice(0, 30 - marked.length)));
  return out.filter((v) => keep.has(v));
}
/**
 * (8/12) One variant of their page against OUR title: another colour, another size — '' when nothing says so.
 * (Our EAN / our whole code on a variant that is another colour or size: a contradiction, never «the same».)
 */
function variantClash(it, ourColours, v) {
  const market = require('./market');
  const vc = [...market.coloursOf(v.color || '')];
  if (ourColours.size && vc.length && !vc.some((c) => sameColour(c, ourColours))) return `η παραλλαγή τους είναι άλλο χρώμα (${v.color}) από το δικό μας (${[...ourColours].join(' ')})`;
  const cb = market.codeBase(it.sku || ''); // (our size: our title's, and the one our own code ends with — 74369-019-L)
  const a = new Set([...market.titleSizes(it.name)].concat(cb && cb.size ? [cb.size] : [])), b = market.titleSizes(v.size || '');
  if (a.size === 1 && b.size === 1 && ![...a].some((x) => b.has(x))) return `η παραλλαγή τους είναι άλλο μέγεθος (${v.size}) από το δικό μας (${[...a].join(' ')})`;
  return '';
}
const SOURCE_LABEL = { ean: 'ίδιο EAN', 'variant-sku': 'κωδικός της παραλλαγής τους = ο δικός μας', code: 'ίδιος κωδικός', market: 'κανόνες ταυτότητας (market)', 'variant-select': 'η σελίδα δεν έχει τη δική μας παραλλαγή', colour: 'άλλο χρώμα στον τίτλο', version: 'λέξη έκδοσης μόνο στη μία πλευρά', ai: 'το AI (πιο προσεκτικά)', conflict: 'αντίφαση: ο ίδιος κωδικός / EAN με άλλη παραλλαγή' };
/** (8/12) The decision of the WHOLE research for one page: category, model, variant, package, size, code proof, why, source. */
function finalOf(x) {
  const { match, chk, steps, ai } = x;
  const src = steps[steps.length - 1];
  const cat = match === 'exact' ? 'exact' : match === 'code' ? 'similar' : match === 'family' ? 'family' : chk.match === 'similar' ? 'similar' : 'none';
  const proven = match === 'exact' && (src === 'ean' || src === 'variant-sku');
  // ONE selected variant only — several candidates are never narrowed to one of them here
  const sel = x.sel.length === 1 ? x.sel[0] : null, cands = x.cands || 0;
  // (a conflict the matching or the research saw — same EAN / code with another variant or brand: never proven)
  const conflict = x.conflict || '';
  const proofSrc = src === 'conflict' ? steps[0] : src;
  const codeProof = proofSrc === 'ean' && (match === 'exact' || src === 'conflict') ? { code: x.ourEan, kind: 'ean', from: x.codeFrom, where: sel ? 'EAN παραλλαγής' : 'EAN' }
    : proofSrc === 'variant-sku' && (match === 'exact' || src === 'conflict') ? { code: x.ourSku || (sel ? sel.sku : ''), kind: x.codeFrom === 'maker' ? 'maker' : 'source', from: x.codeFrom, where: 'κωδικός παραλλαγής' }
      : chk.codeProof || null;
  return {
    match: cat,
    model: cat === 'exact' || cat === 'family' || match === 'code' ? 'same' : chk.model || 'unknown',
    variant: conflict ? 'unknown' : proven ? (sel || !cands ? 'same' : 'unknown') : cat === 'family' ? 'different' : cat === 'exact' ? chk.variant || 'unknown' : chk.variant === 'different' ? 'different' : 'unknown',
    package: chk.package || 'unknown',
    size: conflict ? '' : proven ? (sel && sel.size ? 'same' : !cands && chk.size === 'same' ? 'same' : '') : cat === 'family' && chk.size === 'different' ? 'different' : chk.size || '',
    ...(codeProof ? { codeProof } : {}),
    // (a «same» proven by the EAN / the variant's code says THAT — not what the rules had said before it)
    why: String(proven ? `${SOURCE_LABEL[src]}${sel ? ' (παραλλαγή ' + [sel.colour, sel.size].filter(Boolean).join(' ') + (sel.sku ? ', κωδικός ' + sel.sku : '') + ')' : cands ? ` (σε ${cands} παραλλαγές τους· καμία δεν επιλέγεται)` : ''}` : x.why || (src === 'ai' && ai ? 'το AI: ' + (ai.reason || ai.verdict) : '') || chk.why || '').slice(0, 200),
    source: src, sourceLabel: SOURCE_LABEL[src] || src, steps: steps.slice(0, 6),
    ...(conflict ? { conflict } : {}),
    ...(sel ? { selected: { colour: sel.colour, size: sel.size, sku: sel.sku, ean: sel.ean } } : cands ? { candidates: cands } : {}),
  };
}

/**
 * A page with sizes / colours seen for OUR product: the price, EAN, code and stock of our colour (never another
 * variant's). → { price, ean, sku, avail, priceKind: 'single' | 'from' | 'other-colour', variant: 'ours' | 'other' | 'unknown' }
 */
function variantView(pg, ourColours, ourSku) {
  const market = require('./market');
  const vs = (pg.variants || []).filter((v) => v && typeof v === 'object');
  const avail0 = pg.availability || (pg.inStock === true ? 'in' : pg.inStock === false ? 'out' : 'unknown');
  if (!vs.length) return { price: Number(pg.price) || 0, ean: gtin(pg.ean) ? String(pg.ean).replace(/\D/g, '') : '', sku: '', avail: avail0, priceKind: 'single', variant: 'unknown' };
  let poolV = vs, kind = '', variant = 'unknown';
  // the variant with OUR whole code is ours (whatever the page calls its colour)
  const flat = U.normSku(ourSku || '');
  const byCode = flat.length >= 6 ? vs.filter((v) => U.normSku(v.sku || '') === flat) : [];
  if (byCode.length) { poolV = byCode; variant = 'ours'; }
  else if (ourColours.size && vs.some((v) => v.color)) {
    poolV = vs.filter((v) => [...market.coloursOf(v.color || '')].some((c) => sameColour(c, ourColours)));
    if (!poolV.length) { poolV = vs; kind = 'other-colour'; variant = 'other'; } else variant = 'ours';
  }
  const st = (v) => (v.inStock === true ? 'in' : v.inStock === false ? 'out' : 'unknown');
  const told = poolV.filter((v) => st(v) !== 'unknown');
  const inV = poolV.filter((v) => st(v) === 'in' && v.price > 0);
  const priced = poolV.filter((v) => v.price > 0);
  const price = inV.length ? Math.min(...inV.map((v) => v.price)) : priced.length ? Math.min(...priced.map((v) => v.price)) : Number(pg.price) || 0;
  const varies = new Set((inV.length ? inV : priced).map((v) => v.price)).size > 1;
  let avail = told.length ? (told.some((v) => st(v) === 'in') ? 'in' : told.length === poolV.length ? 'out' : 'unknown') : avail0;
  if (kind === 'other-colour') avail = 'unknown'; // our colour is not on their page: nothing is known of its stock
  const eans = [...new Set(poolV.map((v) => gtin(v.ean)).filter(Boolean))];
  const ean = kind === 'other-colour' ? '' : eans.length === 1 && poolV.every((v) => gtin(v.ean) === eans[0]) ? eans[0] : !vs.some((v) => v.ean) && gtin(pg.ean) ? String(pg.ean).replace(/\D/g, '') : '';
  const skus = [...new Set(poolV.map((v) => String(v.sku || '').trim()).filter(Boolean))];
  const sku = kind === 'other-colour' ? '' : skus.length === 1 ? skus[0] : skus.length > 1 ? require('./extract').commonCode(skus) : '';
  return { price, ean, sku, avail, priceKind: kind || (varies ? 'from' : 'single'), variant, pick: variant === 'ours' ? poolV.map((v) => vs.indexOf(v)) : [] };
}

/** The same code: whole, or a word of their title that is our code (never a part of a longer number). */
function sameCodeOf(it, pg) {
  const ours = U.normSku(it.sku || '');
  if (ours.length < 4) return false;
  const theirs = [pg.code, pg.sku, pg.mpn].concat((pg.variants || []).map((v) => v.sku)).map((x) => U.normSku(x || '')).filter((x) => x.length >= 4);
  if (theirs.includes(ours)) return true;
  if (ours.length < 5) return false;
  const words = U.foldKey(pg.name || '').split(/[^A-Z0-9Α-Ω.\-_/]+/).map((w) => U.normSku(w)).filter(Boolean);
  for (let i = 0; i < words.length; i++) if (words[i] === ours || (words[i + 1] && words[i] + words[i + 1] === ours)) return true;
  return false;
}

/**
 * One product: the plan of searches, the shop pages read, «the same variant» kept, «the same family» noted — and what
 * happened, step by step.
 * io = { search(q) → [{ url, title }] (.engines), page(url) → { name, brand, code, sku, mpn, ean, price, currency,
 *        availability, images, variants }, own: Set(host), compHosts, supplierHosts, parallel, cancelled(), limits,
 *        judge(our, page, deterministic) → AI verdict (optional) }
 * → { hits, family, read, queries, status, needsLeft, sum, trace, stop }
 *   status: complete · partial (something missing) · family_only (only other variants of the model) · not_found ·
 *   no_results · pages_failed · search_failed · blocked · cancelled
 */
// (the «engines» of an answer that are not search engines: a cached answer, our catalogs, a shop's own search, Skroutz / BestPrice)
const NOT_ENGINE = new Set(['cache', 'cache-old', 'catalog', 'shop', 'skroutz', 'bestprice']);
async function lookUp(it, io) {
  const market = require('./market');
  const sfind = require('./supplierfind');
  const L = Object.assign({}, DEFAULT_LIMITS, io.limits || {});
  const full = it.mode === 'full';
  const maxQ = full ? L.fullQueries : L.maxQueries, maxPages = full ? L.fullPages : L.maxPages;
  const needs = Array.isArray(it.needs) && it.needs.length ? it.needs : ['sku', 'images', 'brand', 'price'];
  const hits = [], family = [];
  const tried = new Set(), perHost = new Map(), sameHost = new Set();
  const trace = { at: U.nowIso(), mode: full ? 'full' : 'auto', light: !!L.light, profile: L.profile || (L.light ? 'cloud-light' : ''), queries: [], results: [], pages: [] };
  const sum = { queries: 0, engines: {}, results: 0, opened: 0, read: 0, exact: 0, family: 0, rejected: 0, errors: 0, domains: 0, newShops: 0, reasons: {} };
  let read = 0, queries = 0, status = '', engineOk = 0, engineErr = 0, stop = '', deadRun = 0, dry = 0, compared = false, aiLooks = 0;
  const t0 = Date.now();
  // (3/12) where the time of a product goes: waiting for the engines · the shops' own search · reading pages · the AI
  const time = { search: 0, shops: 0, pages: 0, ai: 0 };
  const ourColours = market.coloursOf(it.name);
  const ourEan = gtin(it.ean);
  const our = { name: it.name, brand: it.brand, sku: it.sku || '', mpn: U.junkSku(it.mpn) ? '' : it.mpn || '', price: it.price, ean: it.ean || '' }; // (8/12 the maker's part number too: the same as «Γιατί;»)
  // (14/12) our suppliers' sites for this product (sent by the server) are suppliers too, whatever the computer's list says
  const supFacts = (Array.isArray(it.sup) ? it.sup : []).filter((x) => x && typeof x === 'object');
  const supSites = (Array.isArray(it.supSites) ? it.supSites : []).map(String).filter((h) => h && !(io.own && io.own.has(h)));
  const supplierHosts = new Set([...(io.supplierHosts || [])].concat(supSites, supFacts.map((x) => x.host || ''), supFacts.map((x) => hostOf(x.url || ''))).filter(Boolean));
  const ctx = { own: io.own, compHosts: io.compHosts, supplierHosts, brand: it.brand || guessBrand(it.name), official: new Set((Array.isArray(it.official) ? it.official : []).map((x) => U.siteOf(String(x)))), bkeys: Array.isArray(it.bkeys) ? it.bkeys.map(String) : null };
  const domains = new Map(); // host → class
  const reason = (k) => { sum.reasons[k] = (sum.reasons[k] || 0) + 1; };
  // «what it does right now» (asked 29/11): every search, every page opened and what it said, every question to the AI —
  // a few words each, to the live screen (Σύστημα → τι κάνει τώρα); never the whole trace
  const act = typeof io.act === 'function' ? (e) => { try { io.act(e); } catch (_) { /* the screen never stops the research */ } } : () => {};
  const note = (pg0, outcome, why, extra) => { act({ k: 'page', u: String(pg0.url).slice(0, 200), o: outcome, w: String(why || '').slice(0, 120) }); if (trace.pages.length < 200) trace.pages.push(Object.assign({ url: String(pg0.url).slice(0, 300), host: pg0.host, q: pg0.qi, cls: domains.get(pg0.host) || '', outcome, why: String(why || '').slice(0, 160), at: U.nowIso() }, extra || {})); };
  const plan = planOf(it, maxQ);
  const rel = relevanceOf(it);
  // the pages of the competitors' catalogs the price research already found for it: read first (no search needed)
  const known = (it.known || []).filter((x) => x && /^https?:\/\//.test(x.url));
  // the shops that showed this brand's products before, asked through their own search (no search engine)
  // (30/11: 3 shops of the brand was the cloud's economy; on the PC up to L.shopsPerBrand — the best first: it.shops is
  //  ordered by how often each shop had the brand's products)
  // (10/12) the brand's official site is asked through its own search first (Woo / Shopify; others answer «none» at once)
  const shopHosts = typeof io.shopSearch === 'function' ? [...new Set((Array.isArray(it.official) ? it.official.slice(0, 1).map(String) : []).concat(it.shops || []))].filter((h) => typeof h === 'string' && h && !(io.own && io.own.has(h)) && !supSites.includes(h)).slice(0, Math.max(3, Number(L.shopsPerBrand) || 3)) : [];
  const shopQ = shopHosts.length || supSites.length ? shopQueryOf(it, plan) : '';
  // (14/12) the order: 1. our suppliers (their list — below, before any step —, their page of it, their site's search)
  // 2. the competitors' catalogs 3. the official site and the shops of the brand 4. the search engines
  const supPages = [...new Map(supFacts.filter((x) => /^https?:\/\//.test(x.url || '')).map((x) => [normUrl(x.url), { url: x.url, shop: x.sup }])).values()].slice(0, 3);
  const steps = (supPages.length ? [{ q: '(αντιπρόσωποι: η σελίδα τους)', why: 'supplier', known: supPages, engine: 'supplier' }] : [])
    .concat(shopQ && supSites.length && typeof io.shopSearch === 'function' ? [{ q: shopQ, why: 'sup-shops', shops: supSites, loose: shopLooseOf(it, shopQ) }] : [])
    .concat(known.length ? [{ q: '(κατάλογοι ανταγωνιστών)', why: 'catalog', known }] : [])
    .concat(shopQ && shopHosts.length ? [{ q: shopQ, why: 'shops', shops: shopHosts, loose: shopLooseOf(it, shopQ) }] : []).concat(plan);
  // (25/12, B224) the shops and the known pages answered already, the engines were resting: only the engines now — before,
  //  every 6 hours the same shops were asked the same question and the product left again without a search
  const enginesOnly = !!it.shopsAt && !full && Date.now() - Number(it.shopsAt) < SHOPS_FRESH_MS;
  if (enginesOnly) { const e = steps.filter((s) => !s.known && !s.shops); if (e.length) steps.splice(0, steps.length, ...e); }
  // 1. what our suppliers' price lists say of it, by EAN or code (no page, no search): the product as they sell it
  for (const x of supFacts) {
    if (!x.host) continue;
    // by EAN / code (the list's matching) — or by name only, when the matching of the research says «exact» (brand, model,
    // colour): then it is the same product «by words», one source like any shop (its code is no proof by itself)
    const strong = !x.weak && STRONG_HOW.test(x.how || '');
    if (sameHost.has(U.shopOf(x.host))) continue;
    const chk = market.score(our, { name: x.name || '', sku: x.code || '', brand: x.brand || '', ean: x.ean || '', price: 0 });
    // (their title says another product, or another colour of it: nothing taken from the list)
    if (chk.match === 'none' || (!strong && chk.match !== 'exact')) { reason(chk.match === 'none' ? 'other' : 'similar'); continue; }
    if (x.colour && ourColours.size) { const th = market.coloursOf(x.colour); if (th.size && ![...th].some((c) => ourColours.has(c))) { reason('family'); continue; } }
    const how = !strong ? 'words' : /EAN/.test(x.how) ? 'ean' : 'code';
    sameHost.add(U.shopOf(x.host));
    sum.exact++;
    sum.supplierList = (sum.supplierList || 0) + 1;
    hits.push({ host: x.host, url: x.url || '', name: String(x.name || '').slice(0, 200), brand: String(x.brand || '').slice(0, 60), code: String(x.code || '').slice(0, 60), sku: String(x.code || '').slice(0, 60), mpn: '', ean: gtin(x.ean) || '', price: 0, regular: 0, currency: '', avail: 'unknown',
      img: (x.images || [])[0] || '', images: (x.images || []).slice(0, 4), imgHow: 'supplier-list', how, match: 'exact', cls: 'supplier', at: U.nowIso(), colours: [], variants: [], fromList: true,
      proof: `τιμοκατάλογος αντιπροσώπου ${x.sup || ''}: ${x.how}`.trim(), rawMatch: decisionOf(chk), finalDecision: { match: 'exact', model: 'same', variant: chk.variant || 'unknown', package: chk.package || 'unknown', why: `τιμοκατάλογος αντιπροσώπου: ${x.how}`, source: 'supplier-list', sourceLabel: 'τιμοκατάλογος αντιπροσώπου', steps: ['supplier-list'] } });
    if (trace.pages.length < 200) trace.pages.push({ url: String(x.url || '(τιμοκατάλογος)').slice(0, 300), host: x.host, q: -1, cls: 'supplier', outcome: 'same', why: `τιμοκατάλογος αντιπροσώπου (${x.sup || ''}): ${x.how}`.slice(0, 160), at: U.nowIso(), title: String(x.name || '').slice(0, 120) });
    act({ k: 'page', u: String(x.url || x.host).slice(0, 200), o: 'same', w: 'τιμοκατάλογος αντιπροσώπου' });
  }
  for (const step of steps) {
    if (io.cancelled && io.cancelled()) { status = 'cancelled'; stop = 'cancelled'; break; }
    if (sum.opened >= maxPages) { stop = 'pages'; break; }
    if (io.maxMs && Date.now() - t0 > io.maxMs) { stop = 'time'; break; }
    // three searches in a row that no engine answered: the engines are down, not the product missing
    if (deadRun >= 3) { stop = 'engines'; break; }
    // enough (auto): the first searches done, what is missing confirmed, by enough shops
    const shops = new Set(hits.map((h) => U.shopOf(h.host))).size;
    if (!full && queries >= L.minQueries && !openNeeds(needs, hits).length && shops >= Math.min(L.minShops, 2 + Math.floor(queries / 4))) { stop = 'enough'; break; }
    // (10/12 «τα προϊόντα την ώρα είναι πολύ χαμηλά», D-10d) the SAME proof sooner: what was missing confirmed by ≥2
    //  independent shops and ≥ as many shops as the rule above asks at its first stop (3) — the 2nd–3rd search found it
    //  all, so the 4th only to reach «4 searches» would add nothing to what is accepted. Never a lower bar than that.
    if (!full && queries >= 1 && queries < L.minQueries && !openNeeds(needs, hits).length && shops >= Math.max(3, Math.min(L.minShops, 2 + Math.floor(L.minQueries / 4)))) { stop = 'enough'; break; }
    // what was missing is proven before any search (the competitors' catalogs / the shops' own search gave the same
    // product by EAN or code in ≥2 independent shops): no engine is asked at all
    // (14/12) or our supplier gave it (its list / page / search, by EAN or code): no other site is needed for it
    if (!full && !queries && !openNeeds(needs, hits).length && (new Set(hits.filter((h) => (h.how === 'ean' || h.how === 'code') && h.cls !== 'compare' && h.cls !== 'marketplace').map((h) => U.shopOf(h.host))).size >= 2 || hits.some((h) => h.cls === 'supplier' && h.match === 'exact' && (h.how === 'ean' || h.how === 'code')))) { stop = hits.some((h) => h.cls === 'supplier') ? 'supplier' : 'enough'; break; }
    // the searches stopped bringing new shops with the same product
    if (!full && L.stale > 0 && queries >= L.minQueries && dry >= L.stale) { stop = 'stale'; break; }
    const hostsBefore = new Set(hits.map((h) => U.shopOf(h.host))).size;
    let results;
    if (step.known) { results = step.known.map((x, i) => ({ url: x.url, title: x.shop, rank: i, engine: step.engine || 'catalog' })); results.engines = [{ id: 'catalog', state: 'ok', n: results.length }]; }
    else if (step.shops) {
      results = [];
      const t1 = Date.now();
      // (3/12 «οι έρευνες κινούνται πολύ αργά») the shops are asked AT THE SAME TIME — each is still asked one request at
      // a time (its own permit, as before), only one shop no longer waits for another. Their lists keep the shops' order.
      const per = new Array(step.shops.length).fill(null);
      await pool(step.shops.map((host, i) => [host, i]), SHOPS_AT_ONCE, async ([host, i]) => {
        if (stop === 'cancelled' || (io.cancelled && io.cancelled())) return;
        act({ k: 'q', t: (host + ': ' + step.q).slice(0, 140), p: String(it.name || '').slice(0, 80) });
        let r = { kind: '', list: [] };
        // (29/11: 37 searches, 1 result — a shop's search wants ALL the words: «PENTAGON KYLER 36L» finds nothing where the
        //  title says «36lt») nothing → once more, looser: the code, or the brand and the model's main word
        for (const q2 of [step.q].concat(step.loose || [])) {
          try { r = await io.shopSearch(host, q2); } catch (e) { if (e && e.cancelled) { status = 'cancelled'; stop = 'cancelled'; return; } r = { kind: '', list: [], error: String(e.message || e) }; }
          if ((r.list || []).length || r.kind === 'none' || r.error) break;
        }
        const n = (r.list || []).length;
        act({ k: 'r', t: (host + ': ' + step.q).slice(0, 140), n, e: n ? ['shop'] : [], x: r.error ? ['shop'] : [] });
        per[i] = { host, r, n };
      });
      time.shops += Date.now() - t1;
      if (stop === 'cancelled') break;
      const st = [];
      for (const x of per) {
        if (!x) continue;
        st.push({ host: x.host, kind: x.r.kind || '', n: x.n, error: x.r.error ? String(x.r.error).slice(0, 100) : undefined });
        (x.r.list || []).forEach((y, i) => results.push({ url: y.url, title: y.title || '', rank: i, engine: 'shop' }));
      }
      results.engines = [{ id: 'shop', state: 'ok', n: results.length }];
      sum.shopSearch = (sum.shopSearch || []).concat(st);
    }
    else {
      act({ k: 'q', t: String(step.q).slice(0, 140), p: String(it.name || '').slice(0, 80) });
      // (the first search of the product also asks Skroutz / BestPrice)
      const t1 = Date.now();
      // (10/12 «τα προϊόντα την ώρα είναι πολύ χαμηλά», D-10d) the first search of the product asks every engine at once;
      //  each later one waits for ONE engine — first one that has not seen this product yet — and asks the rest only from
      //  turns nobody else waits for (spare): every request of an engine serves one more product instead of the same
      //  product a second time. The rules of «ίδιο» do not change; a person's product (full) stays wide every time.
      const used = Object.entries(sum.engines).concat(Object.entries(sum.cachedEng || {})).filter(([id, x]) => x && x.ok > 0 && !NOT_ENGINE.has(id)).map(([id]) => id);
      try { results = await io.search(step.q, { compare: !compared, spare: !full && compared, used }); compared = true; time.search += Date.now() - t1; } catch (e) {
        time.search += Date.now() - t1;
        if (e instanceof sfind.Blocked) {
          // nothing done yet: the job waits and asks again for this product · (25/12) but what the shops' own search / the
          //  catalogs gave — even «nothing» — is kept as «blocked» (again in 6 h): they are not asked anew every 5′ while the engines rest
          if (!queries && !hits.length && !(sum.shopSearch || []).length && !sum.opened) throw e;
          status = 'blocked'; stop = 'blocked'; trace.queries.push({ q: step.q, why: step.why, n: 0, engines: e.engines || null, error: 'οι μηχανές αναζήτησης ζήτησαν παύση' }); break;
        }
        if (e && e.cancelled) { status = 'cancelled'; stop = 'cancelled'; break; }
        engineErr++; sum.errors++; deadRun++;
        trace.queries.push({ q: step.q, why: step.why, n: 0, error: String(e.message || e).slice(0, 140) });
        continue;
      }
      queries++;
    }
    const eng = (results && results.engines) || null;
    if (eng) for (const x of eng) { if (x.id === 'catalog' || x.state === 'skipped') continue; if (x.cached && x.id !== 'cache') { const C = (sum.cachedEng = sum.cachedEng || {}); const c = (C[x.id] = C[x.id] || { ok: 0, results: 0, failed: 0, blocked: 0 }); if (x.state === 'ok') { c.ok++; c.results += x.n || 0; } else if (x.state === 'blocked' || x.state === 'paused' || x.state === 'quota') c.blocked++; else c.failed++; continue; } /* (the engines of a cached answer: for the coverage only, never counted again as live answers) */ const E = sum.engines[x.id] = sum.engines[x.id] || { ok: 0, failed: 0, blocked: 0, results: 0, odd: 0, net: 0, parse: 0, rate: 0 }; if (x.state === 'ok') { E.ok++; E.results += x.n || 0; engineOk++; if (x.inner) { E.inner = E.inner || {}; for (const [k, v] of Object.entries(x.inner)) E.inner[k] = (E.inner[k] || 0) + v; } if ((x.down || []).length) { E.innerDown = E.innerDown || {}; for (const k of x.down) E.innerDown[k] = (E.innerDown[k] || 0) + 1; } } else if (x.state === 'blocked' || x.state === 'paused' || x.state === 'quota') { E.blocked++; if (x.why === 'ratelimit') E.rate = (E.rate || 0) + 1; if (x.why === 'consent') E.consent = (E.consent || 0) + 1; if (x.why === 'down') E.down = (E.down || 0) + 1; } else { E.failed++; if (x.state === 'unrecognized') E.odd = (E.odd || 0) + 1; if (x.state === 'useless') { if (x.why === 'inner') { E.silent = (E.silent || 0) + 1; E.innerDown = E.innerDown || {}; for (const k of x.down || []) E.innerDown[k] = (E.innerDown[k] || 0) + 1; } else E.junk = (E.junk || 0) + 1; } if (x.kind === 'network') E.net = (E.net || 0) + 1; if (x.kind === 'parser') E.parse = (E.parse || 0) + 1; engineErr++; }
      // (the last thing that went wrong, said as it was: «which error» — 28/11 «λέει σφάλμα Yahoo»)
      if (x.state !== 'ok' && x.state !== 'paused') E.last = { state: x.state, why: x.why || x.kind || '', error: String(x.error || '').slice(0, 140) }; }
    else if (!step.known && !step.shops) engineOk++;
    if (eng && !step.known && !step.shops) deadRun = eng.some((x) => x.state === 'ok') ? 0 : deadRun + 1;
    const qi = trace.queries.length;
    trace.queries.push({ q: step.q, why: step.why, n: (results || []).length, engines: eng });
    const notOpenedBefore = sum.notOpened || 0;
    sum.results += step.known || step.shops ? 0 : (results || []).length;
    const pages = [];
    // the likelier pages first (a title with our code or brand), another colour last: fewer pages to open
    const ourBrand = U.foldKey(it.brand || ''), ourSku = U.normSku(it.sku || '');
    const like = (r) => { const t = String(r.title || ''); if (!t) return 0; let v = 0; if (ourSku.length >= 4 && U.normSku(t).includes(ourSku)) v += 3; if (ourBrand && U.foldKey(t).includes(ourBrand)) v += 1; const c = market.coloursOf(t); if (ourColours.size && c.size && ![...c].some((x) => ourColours.has(x))) v -= 1; return v; };
    const ranked = (results || []).map((r, i) => [r, like(r), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((x) => x[0]);
    for (const r of ranked) {
      if (!r || !/^https?:\/\//i.test(r.url)) continue;
      const host = hostOf(r.url);
      if (!host) continue;
      if (!domains.has(host)) { domains.set(host, classify(host, ctx)); if (domains.get(host) === 'shop') sum.newShops++; }
      const cls = domains.get(host);
      const nu = normUrl(r.url);
      const rec = { q: qi, url: String(r.url).slice(0, 300), host, title: String(r.title || '').slice(0, 120), snippet: String(r.snippet || '').slice(0, 200), engine: r.engine || '', rank: r.rank == null ? null : r.rank, cls, open: '', at: U.nowIso() };
      if (trace.results.length < 400) trace.results.push(rec);
      if (tried.has(nu)) { rec.open = 'ήδη'; continue; }
      // our own sites, marketplaces and unrelated sites: recorded, not read
      if (cls === 'own' || cls === 'marketplace' || cls === 'irrelevant') { tried.add(nu); rec.open = cls; continue; }
      if (NOT_PRODUCT.test(r.url) || listingUrl(r.url)) { tried.add(nu); rec.open = 'όχι σελίδα προϊόντος'; continue; }
      // (1/12, pack 10:20: «Δεν βρέθηκε το go» ×5) an address without a real site name is never opened
      if (!host.includes('.') && !(process.env.SFK_ALLOW_PRIVATE === '1' && host === 'localhost')) { tried.add(nu); rec.open = 'όχι διεύθυνση site'; continue; }
      // (1/12: 60% of the pages opened were not a product, or blocked) a site LEARNED from earlier researches to give no
      // product pages, or to block every reading (Cloudflare / 403), is not opened again for a while — the maker, a
      // supplier and a known competitor are always opened
      if (io.learnedSkip && io.learnedSkip.has(host) && !['official', 'maker', 'supplier', 'competitor'].includes(cls)) { tried.add(nu); sum.learnedSkip = (sum.learnedSkip || 0) + 1; rec.open = 'το site δεν δίνει σελίδες προϊόντων / μπλοκάρει (μάθηση)'; continue; }
      // a site that did not answer twice a little while ago (this computer): not tried again for half an hour
      if (io.skipHost && io.skipHost(host)) { tried.add(nu); rec.open = 'το site δεν απαντούσε πριν από λίγο'; continue; }
      // a price comparison: only its page of ONE product, one per product (its lists and categories are not read)
      if (cls === 'compare' && (!/\/(s|item)\/\d+\//.test(r.url) || (perHost.get(host) || 0) >= 1)) { tried.add(nu); rec.open = 'σύγκριση τιμών: μία σελίδα προϊόντος'; continue; }
      if ((perHost.get(host) || 0) >= L.perHost) { tried.add(nu); rec.open = 'όριο σελίδων του site'; continue; }
      // (the catalogs' pages were matched already; anything else: does its title speak of our product at all?)
      // (the maker's own site, a supplier, a known competitor: always opened — the maker's page of our model often names
      //  it otherwise, «US Assault Pack SM», and has our code only on its variants: CI 29/11, test/variants.js)
      if (r.engine !== 'catalog' && L.gate !== false && !['official', 'maker', 'supplier', 'competitor'].includes(cls)) { const w = worthOpening(rel, r); if (!w.ok) { sum.notOpened = (sum.notOpened || 0) + 1; rec.open = 'δεν άνοιξε: ' + w.why; continue; } }
      // over this search's limit: NOT marked as tried — the next search that brings it may open it (it used to be lost)
      if (pages.length >= L.pagesPerQuery || sum.opened + pages.length >= maxPages) { rec.open = 'όριο σελίδων'; continue; }
      tried.add(nu);
      perHost.set(host, (perHost.get(host) || 0) + 1);
      rec.open = 'ναι';
      pages.push({ host, url: r.url, qi });
    }
    // (the answer of this search, said once its results were sorted: how many, which engines, how many will be opened and
    //  how many were left as unrelated — 29/11 «ανοίγει πολλές άκυρες σελίδες»)
    if (!step.shops) act({ k: 'r', t: String(step.q).slice(0, 140), n: (results || []).length, o: pages.length, s: (sum.notOpened || 0) - notOpenedBefore, e: (eng || []).filter((x) => x.state === 'ok' && x.id !== 'catalog').map((x) => x.id).slice(0, 6), x: (eng || []).filter((x) => x.state !== 'ok' && x.state !== 'paused' && x.state !== 'skipped' && x.id !== 'catalog').map((x) => x.id).slice(0, 6) });
    const tp = Date.now();
    await pool(pages, io.parallel || 2, async (pg0) => {
      if (io.cancelled && io.cancelled()) return;
      let pg;
      sum.opened++;
      act({ k: 'open', u: String(pg0.url).slice(0, 200) });
      // (another product by what its page says: its shop's extra data is not asked for — one request less per such page)
      // (7/12) the maker's part number goes as a code of the MODEL (mpn), never as the shop's code (sku): «04.1000.0479»
      // used to be «another code» next to ours; the description and the variants of the page go to the matching too
      const codeFrom = ['official', 'maker'].includes(domains.get(pg0.host)) ? 'maker' : 'shop:' + pg0.host;
      const candOf = (x, more) => Object.assign({ name: x.name || '', sku: x.sku || (!x.mpn ? x.code || '' : ''), mpn: x.mpn || '', brand: x.brand || '', desc: x.descText || '', variants: x.variants || [], codeFrom }, more || {});
      const worth = (x) => !!x && (!!(ourEan && gtin(x.ean) === ourEan) || sameCodeOf(it, x) || market.score(our, candOf(x, { ean: x.ean || '' })).match !== 'none');
      try { pg = await io.page(pg0.url, { worth }); read++; sum.read++; sfind.count('page'); } catch (e) { sum.errors++; reason('error'); note(pg0, 'error', e.message || e, { code: String((e && (e.status || (e.cause && e.cause.code) || e.code)) || '').slice(0, 20) }); return; } // (1/12 audit: WHY a page failed — status / network code — so the failures can be told apart)
      if (!pg || !pg.name) { reason('no_data'); note(pg0, 'no_data', 'η σελίδα δεν έδωσε στοιχεία προϊόντος'); return; }
      if (pg.isProduct === false && !(Number(pg.price) > 0) && !pg.code && !pg.sku && !pg.ean) { reason('not_product'); note(pg0, 'not_product', 'δεν είναι σελίδα ενός προϊόντος', { title: String(pg.name).slice(0, 120) }); return; }
      const view = variantView(pg, ourColours, it.sku);
      const title = String(pg.name).slice(0, 200);
      const facts = { title, sku: String(pg.sku || pg.code || '').slice(0, 60), ean: view.ean, price: view.price, avail: view.avail, colour: [...market.coloursOf(pg.name)].join(' ') };
      // the same product: the same EAN, the same code as ours, or the matching of the price research says «exact»
      const sameEan = !!(ourEan && (gtin(pg.ean) === ourEan || (pg.variants || []).some((v) => gtin(v.ean) === ourEan)));
      const sameCode = sameCodeOf(it, pg);
      const chk = market.score(our, candOf(pg, { price: view.price, ean: view.ean || (pg.variants && pg.variants.length ? '' : pg.ean || '') }));
      // (8/12) the answer of market.score itself, kept before any later step (variant, colour, version, AI) changes chk
      const rawMatch = decisionOf(chk);
      let match = '', how = '', why = '';
      // the WHOLE code of ours on one variant of their page, the brand not disagreeing: the maker's page of the model
      // («US Assault Pack SM» with the variant 14002001) is ours whatever its title says
      const ourFlat = U.normSku(it.sku || '');
      const pgVs = (pg.variants || []).filter((v) => v && typeof v === 'object');
      const varCode = ourFlat.length >= 6 && pgVs.some((v) => U.normSku(v.sku || '') === ourFlat);
      const brandAgrees = !pg.brand || !(it.brand || guessBrand(it.name)) || U.foldKey(pg.brand).replace(/[^A-Z0-9]/g, '').includes(U.foldKey(it.brand || guessBrand(it.name)).replace(/[^A-Z0-9]/g, '').slice(0, 5));
      // (8/12) the same EAN / our whole code on a variant proves the product only when nothing KNOWN says otherwise: the
      // variant(s) carrying it are checked against our title (colour, size); the page itself (no such variant) by its title.
      // Several variants carrying it: none is chosen — a contradiction in any of them is a conflict for a person.
      const proofVs = sameEan ? pgVs.filter((v) => gtin(v.ean) === ourEan) : varCode && brandAgrees ? pgVs.filter((v) => U.normSku(v.sku || '') === ourFlat) : [];
      let clash = '';
      if (sameEan || (varCode && brandAgrees)) {
        const bad = proofVs.map((v) => variantClash(it, ourColours, v)).filter(Boolean);
        clash = proofVs.length ? (bad.length ? (proofVs.length > 1 ? `${sameEan ? 'το ίδιο EAN' : 'ο ίδιος κωδικός'} σε ${proofVs.length} παραλλαγές τους· ` : '') + bad[0] : '')
          : market.clashOf(our, { name: pg.name || '', brand: pg.brand || '' });
        // (the matching itself saw another brand in their field — with this EAN / code or with our brand in their title: a
        // conflict it keeps for a person, which the same EAN does not settle)
        if (!clash && sameEan && ['ean-brand', 'sku-brand', 'brand-field'].includes(chk.conflict)) clash = 'άλλη μάρκα στο πεδίο τους (' + String(pg.brand || '').slice(0, 40) + ')';
      }
      const variantConflict = chk.conflict === 'code-variant' || chk.conflict === 'ean-variant';
      if (clash) { match = ''; chk.match = 'similar'; why = `${sameEan ? 'Ίδιο EAN (' + ourEan + ')' : 'Ο κωδικός μας (' + it.sku + ') σε παραλλαγή τους'} αλλά ${clash} — αντίφαση, θέλει έλεγχο`; chk.why = why; }
      else if (sameEan) { match = 'exact'; how = 'ean'; }
      else if (varCode && brandAgrees) { match = 'exact'; how = 'code'; }
      else if (sameCode && chk.match !== 'none' && !variantConflict) { match = chk.match === 'exact' ? 'exact' : 'code'; how = 'code'; }
      else if (chk.match === 'exact') { match = 'exact'; how = 'words'; }
      else if (chk.match === 'family') { match = 'family'; why = chk.why; }
      // (8/12) WHICH step decided, in order (the matching of the market first; EAN / variant code / code override it;
      // the variant of the page, the colours, a version word and the AI may change it after) — kept with the decision
      const steps = [sameEan ? 'ean' : varCode && brandAgrees ? 'variant-sku' : sameCode && chk.match !== 'none' && !variantConflict ? 'code' : 'market'];
      if (clash) steps.push('conflict');
      // a page of the whole model with variants: the variant of OUR colour is the product; without it, the family
      if (match === 'exact' && !sameEan && !varCode && view.variant === 'other') { match = 'family'; why = 'η σελίδα έχει το μοντέλο σε άλλα χρώματα, όχι στο δικό μας'; steps.push('variant-select'); }
      if (match && match !== 'family' && !sameEan && ourColours.size && !(pg.variants || []).length) {
        // each title names a colour the other has not (URBAN of «URBAN LINE» on both sides proves nothing)
        const theirs = market.coloursOf(pg.name);
        const onlyOurs = [...ourColours].filter((c) => !theirs.has(c)), onlyTheirs = [...theirs].filter((c) => !ourColours.has(c));
        if (onlyOurs.length && onlyTheirs.length) { match = 'family'; why = 'άλλο χρώμα: ' + onlyTheirs.join(' '); steps.push('colour'); }
      }
      // another version (PRO, MK2, MINI…) found by the base of the code only: not the same (the whole code or the EAN would be)
      if (match && match !== 'family' && !sameEan && !varCode && U.normSku(pg.sku || pg.code || '') !== U.normSku(it.sku || '-')) {
        const ourW = new Set(market.keyTokens(it.name, it.brand)), theirW = market.keyTokens(pg.name, pg.brand || it.brand);
        const mod = theirW.find((w) => market.MODIFIERS.has(w) && !ourW.has(w)) || [...ourW].find((w) => market.MODIFIERS.has(w) && !theirW.includes(w));
        if (mod) { match = ''; chk.match = 'similar'; chk.why = `άλλη έκδοση («${mod}»)`; steps.push('version'); }
      }
      // a doubtful page: the AI of the computer may look at it — it can take a «same» away or propose one for a person's
      // yes, never make a page «the same» by itself
      let ai = null;
      // (3/12 «οι έρευνες κινούνται πολύ αργά») a page the rules called «similar» stays «not the same» whatever the AI
      // says (its answer is only noted): asked only when the AI is free at once, and at most AI_LOOKS times a product —
      // it used to wait up to 45″ in the AI's line (12 runners, one Ollama) with a slot of pages held
      const onlyNote = !match && chk.match === 'similar';
      if (io.judge && (match === 'code' || (onlyNote && aiLooks < AI_LOOKS) || (match === 'exact' && how === 'words' && !view.ean && !facts.sku))) {
        if (onlyNote) aiLooks++;
        act({ k: 'ai', u: String(pg0.url).slice(0, 200), t: String(pg.name || '').slice(0, 100) });
        const ta = Date.now();
        try { ai = await io.judge(our, { name: pg.name, brand: pg.brand || '', sku: pg.sku || pg.code || '', ean: view.ean, price: view.price, avail: view.avail, variants: (pg.variants || []).slice(0, 12).map((v) => [v.color, v.size, v.sku].filter(Boolean).join(' ')), url: pg0.url }, { match: match || chk.match, why: chk.why || '' }, onlyNote ? { soon: true } : undefined); } catch (_) { ai = null; }
        time.ai += Date.now() - ta;
        // (1/12 audit) the rules said «same», the AI does not: a CONFLICT of evidence — the careful side wins (no «same»), and it
        // is kept as such (ai.conflict → the list of hard cases for a person / Claude), «αβέβαιο» when the AI was only unsure
        if (ai && match === 'exact' && ai.verdict && ai.verdict !== 'exact') { ai = Object.assign({}, ai, { conflict: 'rules-exact' }); steps.push('ai'); match = ai.verdict === 'family' ? 'family' : ''; why = 'το AI: ' + (ai.reason || ai.verdict); if (!match) { chk.match = 'similar'; chk.why = (ai.verdict === 'similar' ? 'αντίφαση: οι κανόνες «ίδιο», το AI «αβέβαιο»: ' : 'αντίφαση: οι κανόνες «ίδιο», το AI είδε διαφορά: ') + (ai.reason || ''); } }
      }
      const cur = String(pg.currency || '').toUpperCase();
      const euro = cur === 'EUR' || (!cur && /\.(gr|cy)$/.test(pg0.host));
      // (8/12) two answers kept apart: rawMatch = what market.score said; finalDecision = what the WHOLE research decided
      // (EAN, variant code, same code, the variant of the page, colours, version word, AI) — with the step that decided
      const pv = pageVariantsOf(pg, view, sameEan ? ourEan : '', varCode ? ourFlat : '');
      const one = pv.find((v) => v.sel) || null; // the ONE selected variant (by EAN / code / colour) — never one of several
      const finalDecision = finalOf({ match, chk, steps, why, ai, sel: one ? [one] : [], cands: pv.filter((v) => v.cand).length, conflict: clash ? (sameEan ? (/μάρκα/.test(clash) ? 'ean-brand' : 'ean-variant') : 'code-variant') : match === 'exact' ? '' : chk.conflict || '', codeFrom, ourEan, ourSku: String(it.sku || '').slice(0, 60) });
      if (match === 'family') {
        sum.family++; reason('family');
        // the same model, another variant: kept for what it tells (the model, its colours), never as a value of ours
        const fv = (pg.variants || []).filter((v) => v.color).slice(0, 8).map((v) => ({ colour: v.color, size: v.size || '', sku: v.sku || '', ean: gtin(v.ean) || '', price: v.price || 0, avail: v.inStock === true ? 'in' : v.inStock === false ? 'out' : 'unknown', img: (v.images || [])[0] || '' }));
        if (family.length < 20) family.push({ host: pg0.host, url: pg.url || pg0.url, name: title, colour: facts.colour, sku: facts.sku, ean: gtin(pg.ean) || '', price: euro ? Number(pg.price) || 0 : 0, avail: pg.availability || 'unknown', img: (pg.images || [])[0] || '', variants: fv, at: U.nowIso(), cls: domains.get(pg0.host) });
        note(pg0, 'family', 'ίδιο μοντέλο, άλλη παραλλαγή: ' + (why || chk.why || ''), Object.assign({ title, facts, rawMatch, finalDecision }, ai ? { ai: aiNote(ai) } : {})); // (the AI turned a rules «same» into «family»: kept — 1/12 review)
        return;
      }
      if (!match) {
        sum.rejected++; reason(chk.match === 'similar' ? 'similar' : 'other');
        note(pg0, chk.match === 'similar' ? 'similar' : 'other', (chk.match === 'similar' ? 'παρόμοιο, όχι ίδιο: ' + (chk.why || '') : 'άλλο προϊόν'), Object.assign({ title, facts, rawMatch, finalDecision }, ai ? { ai: aiNote(ai) } : {}));
        return;
      }
      // one «same» per site (a second page of the same site for the same variant: written, not counted twice)
      // (14/12) the supplier's PAGE of a product its list gave: the page wins (its photos, its variants, its availability)
      const li = hits.findIndex((h) => h.fromList && U.shopOf(h.host) === U.shopOf(pg0.host));
      if (li >= 0) { hits.splice(li, 1); sameHost.delete(U.shopOf(pg0.host)); sum.exact--; }
      if (sameHost.has(U.shopOf(pg0.host))) { note(pg0, 'duplicate', 'το κατάστημα έδειξε ήδη το ίδιο προϊόν σε άλλη σελίδα', { title }); return; }
      sameHost.add(U.shopOf(pg0.host));
      sum.exact++;
      const im = imagesForVariant(pg, ourColours, it.sku);
      // a price counts only in euro (a Greek shop without a currency is in euro; any other is left out)
      hits.push({ host: pg0.host, url: pg.url || pg0.url, name: title, brand: String(pg.brand || '').slice(0, 60), code: String(view.sku || pg.mpn || pg.sku || pg.code || '').slice(0, 60), sku: String(view.sku || pg.sku || '').slice(0, 60), mpn: String(pg.mpn || '').slice(0, 60),
        ean: view.ean, price: euro ? Number(view.price) || 0 : 0, regular: euro && Number(pg.regular) > view.price ? Number(pg.regular) : 0, currency: cur, avail: view.avail, priceKind: view.priceKind,
        img: im.images[0] || '', images: im.images.slice(0, 4), imgHow: im.how, how, match, cls: domains.get(pg0.host), at: U.nowIso(),
        // the sizes / colours of their page, each with ITS code / EAN (the evidence for our variations' codes)
        // the colours their page offers (the model as options of colour: evidence for a family of ours)
        colours: [...new Set((pg.variants || []).map((v) => String((v && v.color) || '').trim()).filter(Boolean))].slice(0, 12).map((c) => c.slice(0, 40)),
        variants: (pg.variants || []).slice(0, 30).filter((v) => v && (v.sku || v.ean)).map((v) => ({ colour: String(v.color || '').slice(0, 40), size: String(v.size || '').slice(0, 20), sku: String(v.sku || '').slice(0, 60), ean: gtin(v.ean) || '' })),
        proof: how === 'ean' ? 'ίδιο EAN' : how === 'code' ? 'ίδιος κωδικός' + (match === 'code' ? ' (οι τίτλοι διαφέρουν: ' + (chk.why || 'έλεγξέ το') + ')' : '') : (chk.ev || []).join(' · ') || 'ίδιο προϊόν',
        // (8/12) what the matching read on this page, kept so that «Γιατί;» decides as the research did: the page's own
        // code (not the MPN), the EAN it compared, where the code comes from, the sentences of the description it reads
        pageSku: String(pg.sku || (!pg.mpn ? pg.code || '' : '')).slice(0, 60), mEan: String(view.ean || (pg.variants && pg.variants.length ? '' : pg.ean || '')).slice(0, 20), codeFrom, desc: market.descEvidence(pg.descText),
        // every variant of their page (colour, size, its code, its EAN; `sel` = the one(s) the research took as ours) and the
        // code / EAN of the selected variant — apart from the page's own code (pageSku)
        pageVariants: pv, selSku: one ? one.sku : '', selEan: one ? one.ean : '',
        rawMatch, finalDecision,
        ...(ai ? { ai: aiNote(ai) } : {}) });
      note(pg0, 'same', (how === 'ean' ? 'ίδιο EAN' : how === 'code' ? 'ίδιος κωδικός' : 'ίδιο προϊόν') + (chk.codeProof && chk.codeProof.where === 'περιγραφή' ? ' · ο κωδικός μας στην περιγραφή τους' : chk.package === 'standard' ? ' · η θήκη περιλαμβάνεται (περιγραφή τους)' : '') + (view.avail === 'in' ? ' · διαθέσιμο' : view.avail === 'out' ? ' · εξαντλημένο' : ' · διαθεσιμότητα άγνωστη') + (euro ? '' : ' · τιμή όχι σε ευρώ') + (im.images.length ? ` · φωτογραφίες: ${im.images.length} (${{ variant: 'της παραλλαγής', page: 'σελίδα ενός χρώματος', filename: 'όνομα αρχείου' }[im.how]})` : ' · καμία σίγουρη φωτογραφία'), Object.assign({ title, facts, imgs: im.images.length, imgHow: im.how, rawMatch, finalDecision }, ai ? { ai: aiNote(ai) } : {}));
    });
    time.pages += Date.now() - tp;
    if (!step.known && !step.shops) dry = new Set(hits.map((h) => U.shopOf(h.host))).size > hostsBefore ? 0 : dry + 1;
  }
  if (!stop && !status) stop = 'plan';
  // the coverage: how many engines really answered (one engine with 0 results while the others failed is no proof)
  const engs = Object.entries(sum.engines).concat(Object.entries(sum.cachedEng || {}).filter(([id]) => !sum.engines[id] || !sum.engines[id].ok));
  // (the shops' own search is not a search engine: it never makes the coverage «enough» by itself)
  // (1/12 audit) the cache is never an engine: its answer carries the engines of back then (what answered, what failed)
  const okEng = engs.filter(([id, e]) => id !== 'shop' && id !== 'cache' && e.ok > 0).map(([id]) => id), badEng = engs.filter(([id, e]) => id !== 'shop' && id !== 'cache' && !e.ok && (e.failed || e.blocked)).map(([id]) => id);
  const planned = steps.filter((x) => !x.known).length;
  const coverage = !engs.length ? 'unknown'
    : (okEng.length >= 2 || (okEng.length === 1 && !badEng.length)) && queries >= Math.min(L.minQueries, planned) ? 'adequate' : 'limited';
  trace.coverage = { level: coverage, ok: okEng, failed: badEng, queries, planned };
  if (!status) {
    const anyPages = sum.opened > 0;
    if (!queries && engineErr && !known.length) status = 'search_failed';
    else if (queries && !engineOk && engineErr && !hits.length) status = 'search_failed';
    else if (hits.length) status = openNeeds(needs, hits).length ? 'partial' : 'complete';
    else if (coverage === 'limited' && !(anyPages && !read)) status = 'coverage_limited';
    else if (family.length) status = 'family_only';
    else if (anyPages && !read) status = 'pages_failed';
    else if (anyPages) status = 'not_found';
    else status = 'no_results';
  }
  sum.queries = queries;
  sum.domains = domains.size;
  trace.stop = stop;
  trace.ms = Date.now() - t0;
  // (3/12) the seconds of each part (the AI is inside the pages: it is a part of their time, said apart)
  sum.time = { total: Math.round(trace.ms / 100) / 10, search: Math.round(time.search / 100) / 10, shops: Math.round(time.shops / 100) / 10, pages: Math.round(time.pages / 100) / 10, ai: Math.round(time.ai / 100) / 10 };
  trace.domains = [...domains].slice(0, 120).map(([host, cls]) => ({ host, cls }));
  // (31/12, B225) when the first resting engine opens again, as this computer knows it (0: not known)
  const opensIn = status === 'blocked' ? Math.max(0, Number((io.opensIn || sfind.opensIn)()) || 0) : 0;
  return Object.assign({ hits, family, read, queries, status, needsLeft: openNeeds(needs, hits), sum, trace, stop, coverage }, opensIn ? { opensIn } : {});
}

/** The pages of before and of now, together: a page found again is the new one; one not read again stays (4 months). */
function mergeHits(prev, r) {
  const fresh = (r.hits || []).filter((h) => h && h.host);
  if (!r.status) return fresh; // a result written as it is (by hand, or an old one): it replaces
  const byUrl = new Set(fresh.map((h) => normUrl(h.url)));
  const reread = new Set(((r.trace && r.trace.pages) || []).filter((p) => p.outcome !== 'error' && p.outcome !== 'skipped').map((p) => normUrl(p.url)));
  const keep = ((prev && prev.hits) || []).filter((h) => h && h.host && !byUrl.has(normUrl(h.url)) && !reread.has(normUrl(h.url)) && days(h.at || prev.at) <= HIT_DAYS && !fresh.some((x) => x.host === h.host));
  return fresh.concat(keep).slice(0, 20);
}

function shardOf(k) { let h = 0; for (const ch of String(k)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return 'web-trace-' + String(h % TRACE_SHARDS).padStart(2, '0'); }

/** Keep what was found for a product (with what happened), and count the sites of the internet that sell our products. */
// (7/12, docs/BENCHMARK-RESEARCH.md) the files the research changes for every product are written within a few seconds,
// together (lib/store.js writeSoon): memory has every result at once; the disk gets one save of each file, not one per
// product (each a rewrite of the whole web-codes / market file on the server's only thread)
const SOON_MS = Number(process.env.SFK_SAVE_SOON_MS) || 3000;
function save(results) {
  const own = ownHosts();
  // what went wrong with the searching (engines that refused, searches that failed): one event per kind
  try {
    const n = {};
    for (const r of Object.values(results || {})) if (r && ['blocked', 'search_failed', 'pages_failed', 'error'].includes(r.status)) n[r.status] = (n[r.status] || 0) + 1;
    const W = { blocked: ['SEARCH_BLOCKED', 'warn', 'οι μηχανές αναζήτησης ζήτησαν παύση'], search_failed: ['SEARCH_FAILED', 'warn', 'απέτυχαν οι μηχανές αναζήτησης'], pages_failed: ['PAGES_FAILED', 'warn', 'δεν διαβάστηκαν οι σελίδες'], error: ['SEARCH_ERROR', 'error', 'σφάλμα στην έρευνα'] };
    for (const [k, c] of Object.entries(n)) require('./events').record({ severity: W[k][1], service: 'search', code: W[k][0], message: `Έρευνα internet: ${W[k][2]} (${c} προϊόντα)` });
  } catch (_) { /* the log never stops the saving */ }
  // the search engines, counted per day (what each answered: results, an error, a pause, a page that was not results)
  try { engineStats(results); } catch (_) { /* the counting never stops the saving */ }
  const traces = {};
  const merged = {}, mergedFam = {};
  // (9/12) what each product misses, to say what a round brought (a field closed, a new shop) — read once, before
  const needsBy = {};
  try {
    const catalog = require('./catalog');
    const mk = require('./market').results();
    const lim = limits();
    for (const k of Object.keys(results || {})) { const m = String(k).match(/^(sf|st):(\d+)$/); const p = m ? catalog.byId(m[1]).get(Number(m[2])) : null; if (p) needsBy[k] = needsOf(p, mk[k] || { stats: null }, lim); }
  } catch (_) { /* without it: no measure of the round, as before */ }
  store.updateSoon(KEY, {}, (d) => {
    d.products = d.products || {}; d.shops = d.shops || {};
    for (const [k, r] of Object.entries(results)) {
      const prev = d.products[k] || null;
      const hits = mergeHits(prev, Object.assign({}, r, { hits: (r.hits || []).filter((h) => h && h.host && !own.has(h.host)) }));
      merged[k] = hits;
      const now = U.nowIso();
      const e = { at: now, hits, read: r.read || 0 };
      // the same research handed in twice (a part during the work, then the whole): counted once
      const again = !!(r.trace && r.trace.at && prev && prev.runAt === r.trace.at);
      if (r.status && again) { Object.assign(e, { status: prev.status, okAt: prev.okAt, queries: prev.queries, needsLeft: prev.needsLeft, sum: prev.sum, rounds: prev.rounds, fails: prev.fails, opensIn: prev.opensIn, shopsAt: prev.shopsAt, again: prev.again, empties: prev.empties, runAt: prev.runAt, at: prev.at, family: prev.family, mode: prev.mode, stop: prev.stop, gain: prev.gain, dry: prev.dry }); }
      else if (r.status) {
        const ok = SUCCESS.has(r.status);
        const gotNew = (r.hits || []).length > 0;
        Object.assign(e, {
          status: r.status, okAt: ok ? now : (prev && prev.okAt) || null, queries: r.queries || 0, needsLeft: r.needsLeft || [], sum: r.sum || null,
          rv: Number(r.rv) || 1, // (by which rules: older ones are researched again where something is still missing)
          rounds: ((prev && prev.rounds) || 0) + 1,
          fails: FAILED.has(r.status) ? ((prev && prev.fails) || 0) + 1 : 0,
          // (when its shops were asked: kept while the engines rest, so that they are not asked again meanwhile)
          ...(r.status === 'blocked' && Number(r.opensIn) > 0 ? { opensIn: Math.min(6 * 36e5, Number(r.opensIn)) } : {}),
          // (31/12, B230) a person asked for it («Έλεγχος ξανά») and the engines cut it short: owed until a research ends
          ...(r.status === 'blocked' && ((r.run && r.run.origin === 'manual' && (r.needsLeft || []).length) || (prev && prev.again)) ? { again: r.run && r.run.origin === 'manual' && (r.needsLeft || []).length ? r.needsLeft : prev.again } : {}),
          ...(r.status === 'blocked' ? { shopsAt: ((r.sum && r.sum.shopSearch) || []).length ? Date.now() : (prev && prev.shopsAt) || 0 } : {}),
          empties: ok && !gotNew ? ((prev && prev.empties) || 0) + 1 : 0,
          runAt: (r.trace && r.trace.at) || now, mode: (r.trace && r.trace.mode) || 'auto', light: !!(r.trace && r.trace.light), stop: r.stop || (r.trace && r.trace.stop) || '', coverage: r.coverage || (r.trace && r.trace.coverage && r.trace.coverage.level) || '',
          // the other variants of the model seen on the way (kept apart: never a value of ours)
          family: (r.family || []).concat(((prev && prev.family) || []).filter((x) => !(r.family || []).some((y) => normUrl(y.url) === normUrl(x.url)) && days(x.at) <= HIT_DAYS)).slice(0, 20),
          ...(prev && prev.aiq ? { aiq: prev.aiq } : {}),
        });
        if (r.aiq) e.aiq = r.aiq;
        // a failed or cut research changes nothing of what was found before
        if (FAILED.has(r.status) && prev) e.hits = mergeHits(prev, { status: r.status, hits: r.hits || [], trace: null });
        // (9/12) what this round brought: shops not seen before, fields it closed. A round of a researched product that
        // brought neither is «dry» (counted in a row): it is searched again later and later (dueAt, pullable)
        const needs = needsBy[k];
        if (needs) {
          const was = prev && prev.status;
          const before = was ? openNeeds(needs, prev.hits, prev) : needs;
          const after = openNeeds(needs, e.hits, e);
          const seen = shopSet(was ? prev.hits : []);
          const shops = [...shopSet((r.hits || []).filter((h) => h && h.host && !own.has(h.host)))].filter((x) => !seen.has(x)).length;
          const closed = before.filter((n) => !after.includes(n));
          e.gain = { shops, closed, left: after };
          e.dry = FAILED.has(r.status) ? (prev && prev.dry) || 0 : !was || shops || closed.length ? 0 : ((prev && prev.dry) || 0) + 1;
        }
        if (r.trace) traces[k] = Object.assign({ status: r.status }, r.trace, { sum: r.sum || null }, r.run ? { run: r.run } : {});
      }
      // every research of the product, in a line: a person's (last 10) apart from the program's (last 3)
      if (r.run) {
        const row = { i: String(r.run.id || '').slice(0, 40), o: r.run.origin === 'manual' ? 'm' : 'a', k: String(r.run.kind || '').slice(0, 12), b: String(r.run.by || '').slice(0, 40), r: String(r.run.reason || '').slice(0, 100), t0: r.run.at || '', t: r.run.endedAt || now, s: r.status || '', f: (r.hits || []).length, q: r.queries || 0, w: String(r.run.worker || '').slice(0, 40) };
        const before = ((prev && prev.runs) || []).filter((x) => x.i !== row.i);
        e.runs = before.filter((x) => x.o === 'm').concat(row.o === 'm' ? [row] : []).slice(-10).concat(before.filter((x) => x.o !== 'm').concat(row.o !== 'm' ? [row] : []).slice(-3)).sort((a, b) => String(a.t).localeCompare(String(b.t)));
      } else if (prev && prev.runs) e.runs = prev.runs;
      { const m0 = String(k).match(/^(sf|st):(\d+)$/); const p0 = m0 ? require('./catalog').byId(m0[1]).get(Number(m0[2])) : null; if (p0) e.fp = productFp(p0); else if (prev && prev.fp) e.fp = prev.fp; }
      d.products[k] = e;
      if ((e.family || []).length) mergedFam[k] = e.family; // (14/12) the other colours' prices go to Τιμές αγοράς too
      // every site seen: what kind it is, how often, with which of our products («the same» or only met)
      const doms = (r.trace && r.trace.domains) || [];
      for (const { host, cls } of doms) {
        if (!host || cls === 'own') continue;
        const s = d.shops[host] || { host, url: 'https://' + host + '/', products: [], seen: 0, firstAt: now };
        s.kind = cls; s.seen = (s.seen || 0) + 1; s.at = now;
        d.shops[host] = s;
      }
      for (const h of e.hits) {
        const s = d.shops[h.host] || { host: h.host, url: 'https://' + h.host + '/', products: [], seen: 0, firstAt: now, kind: h.cls || 'shop' };
        if (!s.products.includes(k)) s.products.push(k);
        s.products = s.products.slice(-50);
        s.at = now;
        d.shops[h.host] = s;
      }
    }
    // the list of sites stays small: the ones seen least (and with none of our products) go first
    const hosts = Object.keys(d.shops);
    if (hosts.length > 3000) for (const h of hosts.sort((a, b) => (d.shops[a].products.length - d.shops[b].products.length) || ((d.shops[a].seen || 0) - (d.shops[b].seen || 0))).slice(0, hosts.length - 3000)) delete d.shops[h];
    return d;
  }, SOON_MS);
  // (30/11) the pages where the AI's models disagreed: cases for a person / Claude (lib/aiescalate.js)
  try {
    const catalog = require('./catalog');
    for (const [k, t] of Object.entries(traces)) {
      if (!t || !(t.pages || []).some((p) => p && p.ai && (p.ai.hard || p.ai.conflict))) continue;
      const [site, id] = String(k).split(':');
      const p = catalog.byId(site).get(Number(id)) || {};
      require('./aiescalate').fromTrace(k, { name: p.name || '', brand: p.brand || '', sku: p.sku || '', ean: p.ean || '' }, t);
    }
  } catch (e) { console.error('hard cases:', e.message); }
  // the detail of each research, in shards (one small file is opened at a time, never all of them)
  const byShard = {};
  for (const [k, t] of Object.entries(traces)) (byShard[shardOf(k)] = byShard[shardOf(k)] || {})[k] = t;
  // (30/11) every page the AI judged → «Τι βρίσκει το AI» (the last 300)
  try { require('./aiactivity').fromTraces(traces); } catch (_) { /* the screen never stops the saving */ }
  try { learnHosts(traces); } catch (e) { console.error('research hosts:', e.message); }
  for (const [shard, items] of Object.entries(byShard)) {
    store.updateSoon(shard, {}, (t) => {
      t.items = t.items || {}; t.order = (t.order || []).filter((k) => !items[k]);
      for (const [k, v] of Object.entries(items)) {
        // the whole detail of the last research a PERSON started is kept apart: an automatic one after it never wipes
        // it out (24/11) — 40 per shard (≈1.300 products), the oldest go first
        if (v.run && v.run.origin === 'manual') { t.mine = t.mine || {}; delete t.mine[k]; t.mine[k] = v; const ks = Object.keys(t.mine); for (const x of ks.slice(0, Math.max(0, ks.length - 40))) delete t.mine[x]; }
        t.items[k] = v; t.order.push(k);
      }
      while (t.order.length > TRACE_PER_SHARD) delete t.items[t.order.shift()];
      return t;
    }, SOON_MS, { forget: true }); // (written within a few seconds, then out of memory)
  }
  // the prices of those shops go into the price research (for the products with no price from the competitors too)
  try { require('./market').mergeWeb(merged, mergedFam); } catch (e) { console.error('internet prices:', e.message); }
  // (a research a person asked for is shown at once; the automatic one, in batches — every 10 minutes at most)
  const asked = Object.values(results || {}).some((r) => r && r.trace && r.trace.mode && r.trace.mode !== 'auto');
  // (31/12, B229) «Πλήρης έλεγχος» of hundreds of approved products: once a minute, not after each of them
  const many = Object.values(results || {}).some((r) => r && r.run && r.run.kind === 'recheck');
  try { const fx = require('./fixes'); if (asked && !many) fx.invalidate(); else fx.invalidateSoon(asked ? 60000 : undefined); } catch (_) { /* not loaded */ }
}
/** Each engine per day: searches answered with results / with none, errors, pauses, pages that were not results. */
const ENGINE_KEY = 'engine-stats';
function engineStats(results) {
  const dayK = new Date().toISOString().slice(0, 10);
  const add = {};
  for (const r of Object.values(results || {})) {
    const en = r && r.sum && r.sum.engines;
    if (!en || (r.run && r.run.measured)) continue;
    for (const [id, e] of Object.entries(en)) {
      const a = add[id] || (add[id] = { ok: 0, results: 0, failed: 0, blocked: 0, odd: 0, net: 0, parse: 0, rate: 0, products: 0 });
      for (const f of ['inner', 'innerDown']) if (e[f]) { a[f] = a[f] || {}; for (const [k, v] of Object.entries(e[f])) a[f][k] = (a[f][k] || 0) + v; }
      a.ok += e.ok || 0; a.results += e.results || 0; a.failed += e.failed || 0; a.blocked += e.blocked || 0; a.odd += e.odd || 0; a.net += e.net || 0; a.parse += e.parse || 0; a.rate += e.rate || 0; a.consent = (a.consent || 0) + (e.consent || 0); a.down = (a.down || 0) + (e.down || 0); a.junk = (a.junk || 0) + (e.junk || 0); a.silent = (a.silent || 0) + (e.silent || 0); a.products++;
      if (e.last) a.last = Object.assign({ at: new Date().toISOString() }, e.last);
    }
  }
  if (!Object.keys(add).length) return;
  store.updateSoon(ENGINE_KEY, { days: {} }, (s) => {
    s.days = s.days || {};
    const d = s.days[dayK] || (s.days[dayK] = {});
    for (const [id, a] of Object.entries(add)) { const x = d[id] || (d[id] = { ok: 0, results: 0, failed: 0, blocked: 0, odd: 0, net: 0, parse: 0, rate: 0, products: 0 }); for (const k of Object.keys(a)) { if (k === 'last') x.last = a.last; else if (k === 'inner' || k === 'innerDown') { x[k] = x[k] || {}; for (const [n, v] of Object.entries(a[k])) x[k][n] = (x[k][n] || 0) + v; } else x[k] = (x[k] || 0) + a[k]; } }
    for (const k of Object.keys(s.days).sort().slice(0, -14)) delete s.days[k];
    return s;
  }, SOON_MS);
}
/** The last 24 hours of the engines (today and yesterday) → { engine: {...} } */
function engineView() {
  const s = store.read(ENGINE_KEY, { days: {} });
  const days = Object.keys(s.days || {}).sort().slice(-2);
  const out = {};
  for (const k of days) for (const [id, x] of Object.entries(s.days[k])) { const o = out[id] || (out[id] = { ok: 0, results: 0, failed: 0, blocked: 0, odd: 0, net: 0, parse: 0, rate: 0, consent: 0, down: 0, junk: 0, silent: 0, products: 0 }); for (const f of Object.keys(o)) if (typeof o[f] === 'number') o[f] += x[f] || 0; for (const f of ['inner', 'innerDown']) if (x[f]) { o[f] = o[f] || {}; for (const [n, v] of Object.entries(x[f])) o[f][n] = (o[f][n] || 0) + v; } if (x.last && (!o.last || x.last.at > o.last.at)) o.last = x.last; }
  return out;
}
function ownHosts() { const s = require('./settings').all(); return new Set(['sf', 'st'].map((x) => hostOf(s.sites[x] && s.sites[x].url)).filter(Boolean)); }
/** The hosts the research classes as competitors / suppliers (sent with the jobs). */
function contextHosts() {
  const comp = [], sup = [];
  try { for (const c of require('./market').competitors()) { const h = hostOf(c.url); if (h) comp.push(h); } } catch (_) { /* none */ }
  try { for (const s of require('./suppliers').list()) { const h = hostOf(U.normUrl(s.website || '') || ''); if (h) sup.push(h); } } catch (_) { /* none */ }
  return { compHosts: comp, supplierHosts: sup };
}

/** The pages of the web, for the program itself (the cloud machine, or a shop's PC in local mode). */
function localIO(signal, job) {
  const sfind = require('./supplierfind');
  const extract = require('./extract');
  const state = { blocked: new Set(), used: new Set(), signal };
  try { state.apis = require('./searchkeys').config(); } catch (_) { /* none */ }
  const ch = contextHosts();
  return {
    own: ownHosts(), compHosts: new Set(ch.compHosts), supplierHosts: new Set(ch.supplierHosts), limits: profileLimits(profileOf('cloud'), limits()),
    search: (q) => sfind.searchWide(q, state),
    page: (url) => extract.fromUrl(url, { gap: 1500, signal }),
    cancelled: () => !!(job && job.cancelled()),
    parallel: 2,
    state,
  };
}

/**
 * Look up the next `max` products (a job of the program). Stops when the search engines ask for a pause (it goes on
 * later: those products are due again within hours). → { looked, withCode, blocked, failed }
 */
async function run(job, opts) {
  opts = opts || {};
  const sfind = require('./supplierfind');
  const list = opts.items || candidates(Math.max(1, Number(opts.max) || 20));
  const io = opts.io || localIO(job && job.signal, job);
  let looked = 0, withCode = 0, blocked = false, failed = 0;
  const results = {};
  job && job.progress(0, list.length, `Έρευνα στο internet: ${list.length} προϊόντα (κωδικός, EAN, φωτογραφίες, μάρκα, τιμή)…`);
  for (const it of list) {
    if (job && job.cancelled()) break;
    try {
      const r = await lookUp(it, io);
      if (opts.run) r.run = Object.assign({ origin: 'automatic', kind: 'auto', by: '', reason: '' }, opts.run, { endedAt: U.nowIso(), worker: 'cloud' });
      results[it.k] = r;
      looked++;
      if (r.hits.length) withCode++;
      if (FAILED.has(r.status)) failed++;
      job && job.log(`${it.name.slice(0, 60)}: ${STATUS_LABEL[r.status] || r.status} · ${r.queries} αναζητήσεις, ${r.sum.read} σελίδες, ίδιο σε ${r.hits.length} sites, άλλη παραλλαγή σε ${r.family.length}`);
      if (r.status === 'blocked') { blocked = true; job && job.log('Οι μηχανές αναζήτησης ζήτησαν παύση· η αναζήτηση συνεχίζει αργότερα.'); break; }
      if (r.status === 'cancelled') break;
    } catch (e) {
      if (e instanceof sfind.Blocked) { blocked = true; job && job.log('Οι μηχανές αναζήτησης ζήτησαν παύση· η αναζήτηση συνεχίζει αργότερα.'); break; }
      // an error is written as an error (looked up again soon), never as «nothing found»
      results[it.k] = { hits: [], read: 0, status: 'error', trace: { at: U.nowIso(), queries: [], pages: [], error: String(e.message || e).slice(0, 200) } };
      failed++;
    }
    // each product is kept as soon as it is done (a stop or a restart loses nothing found)
    save(results); for (const k of Object.keys(results)) delete results[k];
    job && job.progress(looked, list.length, `Έρευνα στο internet: ${looked}/${list.length} · ίδιο προϊόν σε άλλα καταστήματα για ${withCode}`);
  }
  save(results);
  return { looked, withCode, blocked, failed };
}

const STATUS_LABEL = { never: 'Δεν έχει ξεκινήσει', queued: 'Σε αναμονή', running: 'Σε εξέλιξη', complete: 'Ολοκληρώθηκε με αποτελέσματα', partial: 'Ολοκληρώθηκε με ελλείψεις', family_only: 'Βρέθηκε μόνο άλλη παραλλαγή του μοντέλου',
  not_found: 'Ολοκληρώθηκε: δεν βρέθηκε το ίδιο προϊόν', no_results: 'Ολοκληρώθηκε: καμία σελίδα καταστήματος', pages_failed: 'Δεν διαβάστηκαν οι σελίδες', search_failed: 'Απέτυχαν οι μηχανές αναζήτησης', blocked: 'Μπλοκαρίστηκε προσωρινά',
  cancelled: 'Διακόπηκε', error: 'Σφάλμα', due: 'Χρειάζεται επανάληψη', stale: 'Παρωχημένη έρευνα',
  coverage_limited: 'Περιορισμένη κάλυψη: λίγες μηχανές απάντησαν — όχι «δεν υπάρχει»' };
// why a research stopped where it did
const STOP_LABEL = { supplier: 'ο αντιπρόσωπος έδωσε όσα έλειπαν (τιμοκατάλογος ή σελίδα του): δεν χρειάστηκαν άλλα sites', plan: 'έγιναν όλες οι αναζητήσεις του πλάνου', enough: 'αρκετά: βρέθηκαν όσα έλειπαν σε αρκετά καταστήματα', stale: 'οι τελευταίες αναζητήσεις δεν έφεραν νέο κατάστημα με το ίδιο προϊόν', pages: 'έφτασε το όριο σελίδων',
  time: 'έφτασε το όριο χρόνου', engines: 'οι μηχανές αναζήτησης δεν απαντούσαν (3 συνεχόμενες αναζητήσεις)', blocked: 'οι μηχανές ζήτησαν παύση', cancelled: 'διακόπηκε από εσένα ή από τον υπολογιστή' };

/** What the shops of the web say about one of our products (for the proposals): only «the same variant». */
function hitsFor(key) { const e = data().products[key]; return e ? e.hits || [] : []; }
/**
 * What the research did for one product, in detail (the last time), page by page: q.page / q.per for the pages and
 * the results (all of them are kept, not only the first ones on the screen).
 */
function traceFor(key, q) {
  const o = q || {};
  const per = Math.max(1, Math.min(200, Number(o.per) || 50)), page = Math.max(1, Number(o.page) || 1);
  const e = data().products[key] || null;
  const shard = store.read(shardOf(key), null);
  let t = shard && shard.items ? shard.items[key] || null : null;
  const runs = ((e && e.runs) || []).map((x) => ({ id: x.i, origin: x.o === 'm' ? 'manual' : 'automatic', kind: x.k, by: x.b, reason: x.r, startedAt: x.t0, endedAt: x.t, status: x.s, found: x.f, queries: x.q, worker: x.w }));
  // (?run=mine: the last research a person started, whole, even after automatic ones)
  if (o.run === 'mine' && shard && shard.mine && shard.mine[key]) t = shard.mine[key];
  store.forget(shardOf(key));
  if (!t) t = ((store.read(TRACE_KEY, null) || {}).items || {})[key] || null; // (kept by an older version)
  if (!e && !t) return null;
  const pages = (t && t.pages) || [], results = (t && t.results) || [];
  const slice = (a) => a.slice((page - 1) * per, page * per);
  const ds = data().shops;
  return {
    at: e ? e.at : t.at, okAt: e ? e.okAt || null : null, status: stateWord(e) || (t && t.status) || 'never', mode: (e && e.mode) || (t && t.mode) || 'auto', light: !!((e && e.light) || (t && t.light)), stop: (e && e.stop) || (t && t.stop) || '',
    needsLeft: e ? e.needsLeft || [] : [], nextAt: e ? new Date(dueAt(e)).toISOString() : null,
    hits: e ? (e.hits || []).map((h) => ({ host: h.host, url: h.url, name: h.name, code: h.code, ean: h.ean, price: h.price, avail: h.avail || 'unknown', how: h.how, match: h.match, images: h.images || [], imgHow: h.imgHow || '', at: h.at, cls: h.cls || (ds[h.host] && ds[h.host].kind) || '', proof: h.proof || '' })) : [],
    family: e ? e.family || [] : [],
    sum: (e && e.sum) || (t && t.sum) || null, queries: t ? t.queries : [],
    pages: slice(pages), results: slice(results), totals: { pages: pages.length, results: results.length }, page, per,
    domains: (t && t.domains) || [], error: t && t.error ? t.error : '', quality: e ? qualityOf(e) : [],
    stopWord: STOP_LABEL[(e && e.stop) || (t && t.stop) || ''] || '', coverage: (t && t.coverage) || null, ms: (t && t.ms) || 0,
    // every research of this product, newest first: «mine» (a person started it) and «the program's»
    runs: runs.slice().reverse(), shown: (t && t.run) || null,
  };
}
/** The state of a research in one word (a research needing a new pass, or old, is said so). */
function stateWord(e) {
  if (!e) return '';
  const s = e.status || ((e.hits || []).length ? 'complete' : 'not_found');
  if (FAILED.has(s)) return dueAt(e) <= Date.now() ? 'due' : s;
  if (days(e.okAt || e.at) > STALE_DAYS) return 'stale';
  return s;
}
/** What does not add up in what was found (a person should look before approving). */
function qualityOf(e) {
  const out = [];
  const hs = e.hits || [];
  const codes = new Set(hs.map((h) => U.normSku(h.code || '')).filter((x) => x.length >= 4));
  if (codes.size > 1) out.push(`Διαφορετικοί κωδικοί για το ίδιο προϊόν: ${[...codes].slice(0, 4).join(', ')}`);
  const eans = new Set(hs.map((h) => gtin(h.ean)).filter(Boolean));
  if (eans.size > 1) out.push(`Διαφορετικά EAN: ${[...eans].slice(0, 3).join(', ')} (ίσως ανά μέγεθος/χρώμα)`);
  if (hs.some((h) => h.priceKind === 'from')) out.push('Η τιμή αλλάζει ανά μέγεθος σε κάποιο κατάστημα (τιμή «από»)');
  if (hs.length && hs.every((h) => !h.avail || h.avail === 'unknown')) out.push('Καμία πηγή δεν επιβεβαιώνει διαθεσιμότητα');
  if (hs.some((h) => h.match === 'code')) out.push('Κάποια πηγή έχει ίδιο κωδικό αλλά άλλο τίτλο: επιβεβαίωσέ το');
  if ((e.family || []).length && !hs.length) out.push('Βρέθηκαν μόνο άλλες παραλλαγές του μοντέλου (άλλο χρώμα/μέγεθος)');
  return out;
}

/** (10/12) A site became / stopped being a brand's official site: the prices of the products found there are merged
 *  again at once (an official site's price never counts — it leaves the market price now, not at the next research). */
function remergeSite(site) {
  const s0 = U.siteOf(site);
  if (!s0) return 0;
  const d = data();
  const byKey = {};
  const fam = {};
  for (const [k, e] of Object.entries(d.products)) if ((e.hits || []).concat(e.family || []).some((x) => x && x.host && U.siteOf(x.host) === s0)) { byKey[k] = e.hits || []; fam[k] = e.family || []; }
  try { return require('./market').mergeWeb(byKey, fam); } catch (_) { return 0; }
}
/** A person's word about a site of the internet: approved (its prices count), rejected, or nothing. */
function decideShop(host, answer) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(h) || h.length > 100) throw new Error('Λάθος διεύθυνση καταστήματος.');
  store.update(DECISIONS, {}, (d) => {
    d.approved = (d.approved || []).filter((x) => x !== h); d.rejected = (d.rejected || []).filter((x) => x !== h);
    if (answer === 'approve') d.approved.push(h); else if (answer === 'reject') d.rejected.push(h);
    return d;
  });
  // the prices of that shop count (or stop counting) at once
  const d = data();
  const byKey = {};
  const fam = {};
  for (const [k, e] of Object.entries(d.products)) if ((e.hits || []).concat(e.family || []).some((x) => x && x.host === h)) { byKey[k] = e.hits || []; fam[k] = e.family || []; }
  try { require('./market').mergeWeb(byKey, fam); } catch (_) { /* later */ }
  return shopDecisions();
}
function shopDecisions() { const d = store.read(DECISIONS, null) || {}; return { approved: d.approved || [], rejected: d.rejected || [] }; }

/** Sites that sell several of our products and are not competitors yet: proposed for the price research. */
function suggestedShops(min) {
  const market = require('./market');
  const have = new Set(market.competitors().map((c) => hostOf(c.url)));
  const dec = shopDecisions();
  return Object.values(data().shops).filter((s) => !have.has(s.host) && !dec.rejected.includes(s.host) && ['shop', 'maker', 'supplier', undefined].includes(s.kind) && s.kind !== 'official' && (s.products.length >= (min || 3) || (s.seen || 0) >= 10 && s.products.length >= 1))
    .sort((a, b) => b.products.length - a.products.length || (b.seen || 0) - (a.seen || 0)).slice(0, 30)
    .map((s) => ({ host: s.host, url: s.url, count: s.products.length, seen: s.seen || 0, kind: s.kind || 'shop', label: CLASS_LABEL[s.kind || 'shop'], at: s.at, approved: dec.approved.includes(s.host),
      // (14/12) one plain label: its prices count, or it gives only facts (codes, EAN, photos) until you say «ναι»
      role: dec.approved.includes(s.host) ? { counts: true, label: 'Μετράει στην τιμή', why: 'το ενέκρινες' } : { counts: false, label: 'Μόνο για στοιχεία (όχι τιμή)', why: s.kind === 'maker' ? 'πιθανό site κατασκευαστή' : s.kind === 'supplier' ? 'αντιπρόσωπος' : 'νέο κατάστημα, θέλει το «ναι» σου' } }));
}
/** Every site the research met, by kind (for the screen «Πηγές του internet»). */
function sites(q) {
  const o = q || {};
  const dec = shopDecisions();
  let list = Object.values(data().shops).map((s) => ({ host: s.host, url: s.url, kind: s.kind || 'shop', label: CLASS_LABEL[s.kind || 'shop'], products: s.products.length, seen: s.seen || 0, at: s.at, approved: dec.approved.includes(s.host), rejected: dec.rejected.includes(s.host) }));
  if (o.kind) list = list.filter((s) => s.kind === o.kind);
  list.sort((a, b) => b.products - a.products || b.seen - a.seen);
  const counts = {};
  for (const s of Object.values(data().shops)) counts[s.kind || 'shop'] = (counts[s.kind || 'shop'] || 0) + 1;
  return { total: list.length, counts, rows: list.slice(0, Math.min(500, Number(o.limit) || 200)) };
}

/** Where the internet research stands for some products: { 'site:id': { at, hits, prices, status, family } } (only those looked up). */
function stateOf(keys) {
  const d = data();
  const out = {};
  for (const k of keys) { const e = d.products[k]; if (e) out[k] = { at: e.at, hits: (e.hits || []).length, prices: (e.hits || []).filter((h) => h.price > 0).length, status: stateWord(e), family: (e.family || []).length }; }
  return out;
}
/**
 * (30/11) What is left, honestly — (10/12) ALL the work of the computers (workPool: due now + the re-checks of the next 48
 * hours + what a free computer takes early), WHEN each other product enters it (14 days), and what really finished in the
 * last 1 / 3 hours (the pace) + the products of each of the last 12 hours (the little chart of the Κέντρο εργασιών).
 * dueNow = only what is due now (as before); soon24h / nextAt = what enters the work in the next 24 hours, and when first.
 */
function backlog() {
  const now = Date.now();
  const P = workPool({ now });
  const d = data();
  const hist = new Array(12).fill(0);
  let done1h = 0, done3h = 0;
  for (const e of Object.values(d.products)) {
    if (!e.runAt) continue;
    const ago = now - new Date(e.runAt).getTime();
    if (ago >= 0 && ago < 12 * 36e5) { hist[11 - Math.floor(ago / 36e5)]++; if (ago < 36e5) done1h++; if (ago < 3 * 36e5) done3h++; }
  }
  const soon = P.entries.filter((t) => t <= now + 864e5);
  return { dueNow: P.due, pool: P.pool, ahead: P.ahead, early: P.early, later: P.later, never: P.never, needing: P.needing, complete: P.complete, total: P.total, pullOn: P.pullOn,
    byDay: P.byDay, entries: P.entries, soon24h: soon.length, nextAt: P.entries.length ? P.entries.reduce((a, b) => (b < a ? b : a), Infinity) : null, done1h, done3h, hist };
}
/**
 * (30/11 «να δούμε αν κάνει σωστά αναζητήσεις ή αν σπαταλάει χρόνο») The researches of the last `hours`: searches per
 * product, how many brought the same product, pages opened per product and how many were the product, why they stopped.
 */
function efficiency(hours) {
  const since = Date.now() - (hours || 24) * 3600e3;
  const out = { n: 0, searches: 0, requests: 0, pages: 0, exactPages: 0, found: 0, nothing: 0, failed: 0, stops: {}, cacheHits: 0, engines: {}, time: { n: 0, total: 0, search: 0, shops: 0, pages: 0, ai: 0 } };
  for (const e of Object.values(data().products)) {
    if (!e.runAt || new Date(e.runAt).getTime() < since) continue;
    out.n++;
    out.searches += e.queries || 0;
    const sm = e.sum || {};
    out.pages += sm.opened || 0; out.exactPages += sm.exact || 0;
    if ((sm.exact || 0) > 0) out.found++; else if (FAILED.has(e.status)) out.failed++; else out.nothing++;
    if (e.stop) out.stops[e.stop] = (out.stops[e.stop] || 0) + 1;
    if (sm.time && sm.time.total > 0) { out.time.n++; for (const f of ['total', 'search', 'shops', 'pages', 'ai']) out.time[f] += Number(sm.time[f]) || 0; }
    // (10/12, D-10d) the requests the engines really answered or failed (a paused / skipped engine was not asked)
    for (const [k, v] of Object.entries(sm.engines || {})) if (k !== 'cache' && k !== 'cache-old' && k !== 'shop' && k !== 'catalog') out.requests += (v.ok || 0) + (v.failed || 0);
    for (const [k, v] of Object.entries(sm.engines || {})) { if (k === 'cache') { out.cacheHits += v.ok || 0; continue; } const E = out.engines[k] || (out.engines[k] = { ok: 0, results: 0, failed: 0, blocked: 0 }); E.ok += v.ok || 0; E.results += v.results || 0; E.failed += v.failed || 0; E.blocked += v.blocked || 0; }
  }
  const r = (a, b) => (b ? Math.round((a / b) * 10) / 10 : 0);
  // (3/12) the seconds of one product on average, part by part (only the researches that measured them)
  const T = out.time;
  out.secondsPerProduct = T.n ? { n: T.n, total: r(T.total, T.n), search: r(T.search, T.n), shops: r(T.shops, T.n), pages: r(T.pages, T.n), ai: r(T.ai, T.n) } : null;
  delete out.time;
  return Object.assign(out, { searchesPerProduct: r(out.searches, out.n), requestsPerProduct: r(out.requests, out.n), pagesPerProduct: r(out.pages, out.n), pageHitPct: out.pages ? Math.round((100 * out.exactPages) / out.pages) : 0, foundPct: out.n ? Math.round((100 * out.found) / out.n) : 0, stopLabels: STOP_LABEL });
}
/** How far the search has come (failed researches are counted apart: they are not «looked up»). */
let waitMemo = { at: 0, n: 0, d: null }; // (31/12) a pass over the whole catalog, 2.4″ on the real one: every opening of «Καταστήματα» stopped the program that long
function waitingNow(d) {
  if (waitMemo.d !== d || Date.now() - waitMemo.at > (Number(process.env.SFK_RESEARCH_MEMO_MS) || 120000)) waitMemo = { at: Date.now(), n: candidates(2000).length, d };
  return waitMemo.n;
}
function status() {
  const d = data();
  const all = Object.values(d.products);
  const by = {};
  for (const e of all) { const s = stateWord(e); by[s] = (by[s] || 0) + 1; }
  return { looked: all.filter((e) => !FAILED.has(e.status)).length, withCode: all.filter((e) => (e.hits || []).length).length, waiting: waitingNow(d), byStatus: by, failed: all.filter((e) => FAILED.has(e.status)).length, sites: Object.keys(d.shops).length };
}

/**
 * (2/12 «να καταλαβαίνω οπτικά πόσα προϊόντα έχει καταλάβει πλήρως, πόσα θέλει ξανά») every product of the two sites in
 * ONE of: complete (nothing missing) · partial (something found, something missing — when next) · empty (searched,
 * nothing on the internet — when next) · failed (engines / pages failed — again soon) · never (not researched yet) ·
 * running (in the queue now). + what comes in 24 h / 7 days and how many the free computer may take early.
 */
let undMemo = { at: 0, v: null };
function understanding(o) {
  if (!(o && o.fresh) && undMemo.v && Date.now() - undMemo.at < (Number(process.env.SFK_RESEARCH_MEMO_MS) || 120000)) return undMemo.v; // (11/12: a pass over the whole catalog — at most every 2′)
  const catalog = require('./catalog');
  const L = catalog.links();
  const d = data();
  const now = Date.now();
  const mk = require('./market').results();
  const lim = limits();
  const out = { total: 0, complete: 0, partial: 0, empty: 0, failed: 0, never: 0, next24h: 0, next7d: 0, pullable: 0, bySite: { sf: { total: 0, complete: 0 }, st: { total: 0, complete: 0 } }, researchedToday: 0, researched7d: 0,
    // (9/12) what the rounds of today brought · what the products not yet complete miss · how many shops showed them
    today: { closed: 0, shops: 0, same: 0, failed: 0, unmeasured: 0, completed: 0 }, missing: { sku: 0, price: 0, images: 0, brand: 0, ean: 0 }, oneShop: 0, dry: 0 };
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  for (const site of catalog.SITES) {
    for (const p of catalog.load(site).products) {
      if (p.type === 'variation' || p.status === 'draft' || p.status === 'private') continue;
      if (site === 'st' && L.stToSf.has(p.id)) continue;
      const k = site + ':' + p.id;
      const prev = d.products[k];
      const needs = needsOf(p, mk[k] || { stats: null }, lim);
      const left = prev && prev.status ? openNeeds(needs, prev.hits, prev) : needs;
      out.total++; out.bySite[site].total++;
      if (prev && prev.runAt) {
        const t = new Date(prev.runAt).getTime();
        if (t >= day0.getTime()) {
          out.researchedToday++;
          const g = prev.gain;
          if (FAILED.has(prev.status)) out.today.failed++;
          else if (!g) out.today.unmeasured++;
          else if ((g.closed || []).length) { out.today.closed++; if (!left.length) out.today.completed++; }
          else if (g.shops) out.today.shops++;
          else out.today.same++;
        }
        if (now - t < 7 * 864e5) out.researched7d++;
      }
      if (!left.length) { out.complete++; out.bySite[site].complete++; continue; }
      if (prev && prev.status) {
        for (const n of left) if (n in out.missing) out.missing[n]++;
        if (shopSet(prev.hits).size === 1) out.oneShop++;
        if ((Number(prev.dry) || 0) >= 2) out.dry++;
      }
      if (!prev || !prev.status) { out.never++; continue; }
      if (FAILED.has(prev.status)) out.failed++;
      else if (prev.status === 'not_found' || prev.status === 'no_results') out.empty++;
      else out.partial++;
      const due = dueAt(prev);
      if (due <= now + 864e5) out.next24h++; else if (due <= now + 7 * 864e5) out.next7d++;
      if (due > now + 864e5 && pullable(prev, now)) out.pullable++;
    }
  }
  out.pct = out.total ? Math.round((100 * out.complete) / out.total) : 0;
  // what the research does now, in words: the first pass while products were never researched; then rounds again
  out.phase = out.never ? 'first' : out.partial + out.empty + out.failed ? 'again' : 'done';
  undMemo = { at: Date.now(), v: out };
  return out;
}
module.exports = { supplierSites, buildSupplierIndex, supplierOf, productFp, fillWaitMs, aheadMs, kindEn, remergeSite, guessBrand, officialOf, sameCodeOf, understanding, pullable, pullAt, workPool, dryFactor, shopSet, listingUrl, learnHosts, hostAdvice, HOSTS_KEY, backlog, efficiency, LOCAL_FULL, profileOf, profileLimits, PROFILE_LABEL, NOT_PRODUCT, relevanceOf, worthOpening, shopsFor, shopQueryOf, shopLooseOf, SHOP_MIN, RESEARCH_VERSION, oldRules, restudy, lightMachine, lightLimits, LIGHT, engineView, engineStats, STOP_LABEL, itemsFor, stateOf, candidates, lookUp, run, save, hitsFor, traceFor, suggestedShops, sites, decideShop, shopDecisions, status, queryOf, queriesOf, planOf, needsOf, openNeeds, dueAt, variantView, imagesForVariant, fileColours, classify, normUrl, kindEn, contextHosts, ownHosts, limits, stateWord, qualityOf, KEY, TRACE_KEY, FAILED, STATUS_LABEL, CLASS_LABEL };
