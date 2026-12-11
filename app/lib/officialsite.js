'use strict';
// SF Κέντρο — the OFFICIAL site of a brand (owner 10/12: «να καταλαβαίνει το site επίσημο κατασκευαστή του»).
//
// Before: any site whose address CONTAINED the brand was taken for the maker's own — miltec-shop.gr, victorinox-shop.gr,
// glockstore.com were «επίσημος κατασκευαστής», while mil-tec.de was missed for «STURM MIL-TEC» and mechanix.com for
// «MECHANIX WEAR». And a recognised maker counted as one more shop only, while its price counted without approval.
//
// Now three steps, the safe side first:
//   1. OFFICIAL (`official`): the site is written in the brand registry — the seed (sites checked by hand, 30/11), or a
//      person's yes (Μάρκες → «Πιθανά επίσημα sites» / «Έλεγξε τη μάρκα»). Only this is trusted.
//   2. LIKELY (`maker`): the address IS the brand (one of its spellings, its maker), alone or with a company word
//      (511TACTICAL, FOXOUTDOOR, FENIXLIGHTING, BRANDIT-WEAR). Always opened and searched, shown to a person as a
//      candidate — trusted like any shop until a person says yes.
//   3. A shop: the brand plus a shop word (MILTEC-SHOP, GLOCKSTORE, CATSHOP) or any other address.
// What an official site is trusted for (Ρυθμίσεις → Έρευνα internet → `webResearch.officialTrust`):
//   'sure' (default, owner's card 10/12): the maker's code, EAN, photos and brand from its page of the SAME product are
//          «σίγουρα» alone, as the supplier's are · 'shop': it counts as one independent shop, as before.
//   Its price is NEVER a market price (a list price, often another country / VAT): shown, never counted.
// Pure parts (looksOfficial, keysOf) run on the computers too; what is trusted is always decided again on the server
// from its own registry (a computer's word about a site is never trusted as it is).
const U = require('./util');

const sq = (s) => U.foldKey(U.decodeEntities(String(s || ''))).replace(/[^A-Z0-9]/g, '').toLowerCase();
// the words a company puts next to its name in its own address (never a shop's: shop, store, outlet, army…)
const CORP = new Set(['tactical', 'outdoor', 'outdoors', 'gear', 'wear', 'knives', 'knife', 'optics', 'optic', 'lighting', 'light', 'lights', 'flashlight', 'flashlights',
  'usa', 'us', 'eu', 'europe', 'uk', 'de', 'official', 'group', 'global', 'international', 'intl', 'inc', 'gmbh', 'ag', 'co', 'company', 'corp', 'brand', 'brands',
  'sport', 'sports', 'equipment', 'defense', 'defence', 'arms', 'industries', 'products', 'tools', 'tool', 'safety', 'protection', 'apparel', 'clothing', 'boots', 'footwear',
  'airguns', 'firearms', 'holsters', 'bags', 'packs', 'lifestyle', 'hq', 'world', 'thebrand', 'ltd', 'srl', 'spa', 'sa', 'as', 'ab', 'oy']);
// (11/12, K25 → k25-tacticalknives.com) what a maker sells, written after its name in its own address
const PRODUCT = new Set(['knives', 'knife', 'blades', 'blade', 'cutlery', 'axes', 'axe', 'multitools', 'multitool', 'gloves', 'glove', 'bags', 'backpacks', 'backpack',
  'holsters', 'holster', 'scopes', 'scope', 'sights', 'optic', 'watches', 'watch', 'socks', 'uniforms', 'garments', 'pants', 'jackets', 'survival', 'hunting', 'camping',
  'shooting', 'paintball', 'pouches', 'belts', 'helmets', 'eyewear', 'glasses', 'goggles', 'compass', 'tents', 'torch', 'torches', 'lamps', 'batteries', 'pellets', 'ammo']);
// the words of a SHOP (never the maker's own address): a brand with one of these is someone who sells it
const SHOP_WORD = /(shop|store|outlet|market|mart|deals|sale|discount|depot|army|military|militar|surplus|hellas|greece|eshop|buy|online|direct|center|centre|dealer|reseller|warehouse|bazaar|emporium|trade|supply|supplies)/;
// a company word may be two of them: 511TACTICAL, FOXOUTDOOR, OPSMENUSA, PENTAGONTACTICALGEAR, K25-TACTICALKNIVES
function corpTail(rest) {
  if (!rest) return true;
  for (let i = 2; i <= rest.length; i++) { const w = rest.slice(0, i); if ((CORP.has(w) || PRODUCT.has(w)) && corpTail(rest.slice(i))) return true; }
  return false;
}
// …or in front: THEFRIDGE, GETNITECORE (rare) — only «the» / «get» / «my» / «official»
const HEAD = /^(the|get|my|official|team)/;

/** The name of a site without its ending and dots/dashes: «www.mil-tec.de» → «miltec», «flashlight.nitecore.com» → «nitecore». */
function labelOf(host) { const s = U.siteOf(host); return (s.includes('.') ? s.split('.')[0] : s).replace(/[^a-z0-9]/g, ''); }

/** Every spelling of a brand that its own address could be (keys, lower-case letters/digits only, ≥3). */
function keysOf(brand) {
  const out = new Set();
  const put = (x) => { const k = sq(x); if (k.length >= 3) out.add(k); };
  put(brand);
  try {
    const B = require('./brands');
    const r = B.resolve(brand);
    if (r) { put(r.canon); if (r.entry.full) put(r.entry.full); if (r.entry.maker) put(r.entry.maker); for (const n of r.entry.names || []) if (['alias', 'abbr', 'manufacturer'].includes(n.rel)) put(n.name); }
  } catch (_) { /* a computer without the registry: the name itself */ }
  return [...out];
}

/**
 * Does the ADDRESS itself say «the site of this brand»? (no shop word; the brand alone or with company / product words)
 * o.titled: the page itself says «Official» / «Original» next to the name (a search result's title): then any other
 * words after the name are accepted too — never a shop word (K25 ORIGINAL TACTICAL KNIVES → k25-tacticalknives.com).
 */
function looksOfficial(host, keys, o) {
  const label = labelOf(host);
  if (label.length < 3) return false;
  for (const k of keys || []) {
    if (!k || k.length < 3) continue;
    if (o && o.titled && label.startsWith(k) && label.length - k.length <= 24 && !SHOP_WORD.test(label.slice(k.length))) return true;
    if (label === k) return true;
    if (label.startsWith(k) && corpTail(label.slice(k.length))) return true;
    // the brand written with a company word, the address without it: MECHANIX WEAR → mechanix.com
    if (k.startsWith(label) && label.length >= 4 && corpTail(k.slice(label.length))) return true;
    const h = label.match(HEAD);
    if (h && label.slice(h[0].length) === k) return true;
  }
  return false;
}

// ---------- the registry's official sites (server) ----------
/** The official sites (registrable domains: mil-tec.de) of a brand, from the brand registry. */
function sitesOf(brand) {
  if (!brand) return [];
  try { return require('./brands').officialSites(brand); } catch (_) { return []; }
}
/** Is this host one of the brand's official sites (registry, approved)? */
function isOfficial(host, brand) {
  if (!host || !brand) return false;
  const s = U.siteOf(host);
  return sitesOf(brand).includes(s);
}
/** (10/12 market) The brand whose official site this host is, for ANY brand of the registry → its name, or ''. */
function officialBrandOf(host) {
  if (!host) return '';
  try { return require('./brands').officialSiteMap().get(U.siteOf(host)) || ''; } catch (_) { return ''; }
}
/** What an official site is trusted for: 'sure' | 'shop' (Ρυθμίσεις). */
function trust() {
  try { const t = (require('./settings').all().webResearch || {}).officialTrust; return t === 'shop' ? 'shop' : 'sure'; } catch (_) { return 'sure'; }
}

/**
 * (for a person) the sites the research met that LOOK like a brand's own and are not in the registry yet: what the
 * research read there, of which brand. → [{ brand, host, site, products, exact, examples: [{ site, id, name }] }]
 */
function candidates(o) {
  const opt = o || {};
  const store = require('./store');
  const catalog = require('./catalog');
  const B = require('./brands');
  const web = store.read('web-codes', null) || {};
  const no = B.officialRejected();
  const byKey = new Map(); // brand|site → row
  const prodOf = (k) => { const m = String(k).match(/^(sf|st):(\d+)$/); return m ? catalog.byId(m[1]).get(Number(m[2])) : null; };
  for (const [k, e] of Object.entries(web.products || {})) {
    const p = prodOf(k);
    const brand = p && (p.brand || '');
    if (!brand) continue;
    const keys = keysOf(brand);
    const off = new Set(sitesOf(brand));
    for (const h of e.hits || []) {
      if (!h || !h.host) continue;
      const site = U.siteOf(h.host);
      if (off.has(site) || !looksOfficial(h.host, keys)) continue;
      const canon = B.canon(brand);
      if (no.has(B.sq(canon) + '|' + site)) continue;
      const key = sq(canon) + '|' + site;
      const row = byKey.get(key) || byKey.set(key, { brand: canon, host: h.host, site, url: 'https://' + h.host + '/', products: 0, exact: 0, examples: [] }).get(key);
      row.products++;
      if (h.how === 'ean' || h.how === 'code') row.exact++;
      if (row.examples.length < 5) row.examples.push({ site: k.split(':')[0], id: p.id, name: p.name });
    }
  }
  // what «Έλεγξε τη μάρκα» found for a brand of the registry with no official site yet
  try {
    for (const r of Object.values(require('./brandcheck').read())) {
      if (!r || !r.official || !r.official.host) continue;
      const site = U.siteOf(r.official.host);
      const canon = B.canon(r.name);
      if (sitesOf(canon).includes(site) || no.has(B.sq(canon) + '|' + site)) continue;
      const key = sq(canon) + '|' + site;
      if (!byKey.has(key)) byKey.set(key, { brand: canon, host: r.official.host, site, url: r.official.url || 'https://' + r.official.host + '/', products: 0, exact: 0, examples: [], check: r.verdict });
      else byKey.get(key).check = r.verdict;
    }
  } catch (_) { /* no checks */ }
  return [...byKey.values()].sort((a, b) => b.exact - a.exact || b.products - a.products).slice(0, opt.limit || 100);
}

module.exports = { SHOP_WORD, PRODUCT, looksOfficial, keysOf, labelOf, corpTail, sitesOf, isOfficial, officialBrandOf, trust, candidates, CORP };
