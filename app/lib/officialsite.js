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

/**
 * (14/12 «δεν γίνεται να μην βρίσκει το original site») the brand as the FIRST part of a longer address — the maker's
 * site under its group's domain (kershaw.kaiusa.com, flashlight.nitecore.com is already the label): the sub-name is the
 * brand exactly, and the domain under it is no shop and no platform of many sites.
 */
function subOfficial(host, keys) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  const parts = h.split('.');
  if (parts.length < 3) return false;
  const sub = parts[0].replace(/[^a-z0-9]/g, '');
  const dom = labelOf(h);
  if (sub.length < 3 || SHOP_WORD.test(dom) || PLATFORM.test(U.siteOf(h))) return false;
  return (keys || []).some((k) => k && k.length >= 3 && sub === k);
}
// sites where anyone has a sub-address (a blog, a shop of one seller on a marketplace): never «the maker's own» by name
const PLATFORM = /^(blogspot|wordpress|wixsite|weebly|tumblr|github|gitlab|substack|medium|jimdo|webnode|ebay|amazon|etsy|aliexpress|business\.site|google|facebook|squarespace|webflow|netlify|vercel|herokuapp|pages)\./;

// ---------- (14/12) the brand's own site asked DIRECTLY: brand.com, brand.de, brandtactical.com… ----------
const TLDS = ['com', 'de', 'eu', 'gr', 'co.uk', 'it', 'fr', 'es', 'pl', 'cz', 'se', 'nl', 'at', 'net', 'us'];
/**
 * The addresses a brand's own site most likely has, the likeliest first (≤ max): every spelling of it (.com first, then
 * the countries), the name with a dash (helikon-tex.com), then the name with a company / product word (k25knives.com).
 * o: { kinds: English kind words of our products of it («knife» → knives) }.
 */
function guesses(brand, o) {
  const opt = o || {};
  const keys = keysOf(brand);
  const dash = [];
  for (const n of [brand]) { const d = U.slugify(String(n || '')); if (d.includes('-') && d.split('-').length <= 3 && d.replace(/-/g, '').length >= 3) dash.push(d); }
  const bases = [...new Set(keys.concat(dash))].slice(0, 4);
  const out = [];
  const put = (h) => { if (!out.includes(h)) out.push(h); };
  for (const b of bases) put(b + '.com');
  const tails = ['tactical', 'outdoor', 'gear'];
  for (const k of opt.kinds || []) { const w = String(k).toLowerCase(); if (/knife|knive|blade/.test(w)) tails.unshift('knives'); else if (/holster/.test(w)) tails.unshift('holsters'); else if (/boot/.test(w)) tails.unshift('boots'); else if (/light|torch/.test(w)) tails.unshift('lighting'); else if (/glove/.test(w)) tails.unshift('gloves'); }
  for (const t of TLDS.slice(1, 5)) for (const b of bases.slice(0, 2)) put(b + '.' + t);
  for (const t of [...new Set(tails)].slice(0, 3)) put(bases[0] + t + '.com');
  for (const t of TLDS.slice(5)) put(bases[0] + '.' + t);
  put(bases[0] + 'usa.com');
  return out.slice(0, opt.max || 16);
}
// a domain for sale / parked / empty, or a host page («this site is not set up») — never a maker's site
const PARKED = /(domain (name )?(is |may be )?for sale|buy this domain|this domain (name )?(is|has been) (parked|registered)|parked (free|domain|by)|sedoparking|sedo\.com|hugedomains|dan\.com|afternic|bodis\.com|domain has expired|account (has been )?suspended|coming soon|under construction|website is (currently )?unavailable|default (web )?page|welcome to nginx|it works!|index of \/|plesk|cpanel|godaddy\.com\/domain)/i;
// what the field's makers write on their own pages (any of our kinds counts too)
const FIELD = /(tactical|military|army|police|law enforcement|defen[cs]e|outdoor|hunting|airsoft|survival|camping|bushcraft|knife|knives|blades?|holsters?|boots|footwear|gloves|backpacks?|rucksacks?|flashlights?|torch(es)?|optics|binoculars?|riflescopes?|scopes|rifles?|pistols?|air ?guns?|airguns?|pellets?|uniforms?|apparel|equipment|shooting|militär|taktisch|messer|jagd|στρατιωτ|κυνήγ|κυνηγ|μαχαίρ|σακίδι)/gi;
const strip = (html) => String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
const metaOf = (html, re) => { const m = String(html || '').match(re); return m ? U.decodeEntities(m[1]).trim() : ''; };
/**
 * Is a page we opened ourselves (guess → address) the brand's own site? Pure. → { ok, why, title, host }.
 *   · the final address (after redirects) still LOOKS like the brand's own (not a shop, not a parking / sale page)
 *   · the page NAMES itself with the brand: its title, its site name (og:site_name / application-name) or its © line
 *   · and it is a maker of OUR field: one of our kinds, or ≥2 different words of the field (a namesake — another company of
 *     the same name, vega.com — names itself too, but sells nothing of ours)
 */
function judgePage(brand, page, o) {
  const opt = o || {};
  const keys = keysOf(brand);
  let host = '';
  try { host = new URL(page.url).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return { ok: false, why: 'χωρίς διεύθυνση' }; }
  const html = String(page.html || page.text || '').slice(0, 600000);
  const title = metaOf(html, /<title[^>]*>([\s\S]{0,300}?)<\/title>/i);
  if (!looksOfficial(host, keys) && !subOfficial(host, keys)) return { ok: false, host, why: `η σελίδα πήγε σε άλλη διεύθυνση (${host})` };
  const body = strip(html);
  if (PARKED.test(title) || PARKED.test(body.slice(0, 4000))) return { ok: false, host, why: 'διεύθυνση προς πώληση / χωρίς site' };
  if (body.length < 200) return { ok: false, host, why: 'άδεια σελίδα' };
  const site = metaOf(html, /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,200})["']/i) || metaOf(html, /<meta[^>]+content=["']([^"']{1,200})["'][^>]+property=["']og:site_name["']/i) || metaOf(html, /<meta[^>]+name=["']application-name["'][^>]+content=["']([^"']{1,200})["']/i);
  const copy = (body.match(/(©|&copy;|copyright)[^.|]{0,120}/gi) || []).join(' ');
  const N = sq(brand);
  const names = [title, site, copy].some((t) => N.length >= 2 && sq(t).includes(N)) || keys.some((k) => [title, site, copy].some((t) => sq(t).includes(k)));
  if (!names) return { ok: false, host, title, why: 'η σελίδα δεν γράφει το όνομα της μάρκας στον τίτλο της' };
  const low = body.slice(0, 200000).toLowerCase();
  const ours = (opt.kinds || []).map((k) => String(k).toLowerCase()).filter((k) => k.length >= 4 && low.includes(k));
  const words = new Set((low.match(FIELD) || []).map((w) => w.toLowerCase().replace(/s$/, '')));
  if (!ours.length && words.size < 2) return { ok: false, host, title, why: 'ίδιο όνομα, αλλά τίποτα από τα είδη μας στη σελίδα (μάλλον άλλη εταιρεία)' };
  return { ok: true, host, title: U.collapse(title).slice(0, 140), why: ours.length ? `γράφει ${ours.slice(0, 2).join(', ')}` : `γράφει ${[...words].slice(0, 3).join(', ')}` };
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
// (14/12, measured: ~0,25″ on every ask of «Κέντρο εργασιών» / Μάρκες — a walk of the whole research) kept while the
//  research, the checks and the registry are the same, and at most 60″ while the research keeps writing
let candMemo = null;
function candidates(o) {
  const opt = o || {};
  const store = require('./store');
  const catalog = require('./catalog');
  const B = require('./brands');
  // (a person's «Ναι» / «Όχι», a check or the catalog: at once; only the research's own writing waits ≤60″)
  const fixed = [opt.limit || 100, store.ver('brand-checks'), store.ver('brand-registry'), B.indexSig(), catalog.bothVer()].join('|');
  const key = fixed + '|' + store.ver('web-codes');
  if (candMemo && candMemo.fixed === fixed && (candMemo.key === key || Date.now() - candMemo.at < 60000)) return candMemo.v;
  const v = candidates0(opt, store, catalog, B);
  candMemo = { key, fixed, at: Date.now(), v };
  return v;
}
function candidates0(opt, store, catalog, B) {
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

module.exports = { subOfficial, guesses, judgePage, PARKED, SHOP_WORD, PRODUCT, looksOfficial, keysOf, labelOf, corpTail, sitesOf, isOfficial, officialBrandOf, trust, candidates, CORP };
