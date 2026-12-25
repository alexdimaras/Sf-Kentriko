'use strict';
// Automatic search for suppliers (Greek importers / distributors / wholesalers), for approval.
// Two kinds of brands are searched:
//   1. brands we sell that have no supplier in the program ("χωρίς αντιπρόσωπο")
//   2. brands that competitors sell and we don't ("ευκαιρία")
// For each brand: a few web searches, the results are scored (distributor words, Greek site, brand mentioned,
// repeated in several searches), the best sites are opened and checked (does their catalog have the brand,
// contact details, B2B). Nothing is created without approval: approve → new supplier (opens for editing),
// reject → that site is never suggested again for that brand.
const http = require('./http');
const U = require('./util');
const store = require('./store');

const KEY = 'supplier-candidates';
const OWN = /(^|\.)(specialforces|stratiotikaeidi)\.gr$/i;
// marketplaces, social, search engines, directories, news, big chains: never a supplier
const NEVER = /(^|\.)(skroutz|bestprice|amazon|ebay|aliexpress|alibaba|temu|shein|wish|etsy|facebook|instagram|youtube|youtu|linkedin|wikipedia|wikiwand|pinterest|tiktok|twitter|x|threads|reddit|quora|google|bing|duckduckgo|yahoo|yandex|baidu|xo|vrisko|11888|europages|kompass|dnb|opencorporates|trustpilot|tripadvisor|glami|shopflix|public|plaisio|kotsovolos|e-shop|insomnia|carousell|car|spitogatos|vendora|gumtree|olx|allegro|idealo|pricerunner|kelkoo|ceneo|heureka|zbozi|compari|gunbroker|armslist|reddit|imdb|fandom|scribd|issuu|slideshare|medium|blogspot|wordpress|wix|weebly)\.[a-z.]+$/i;
// what kind of site a host is, for the research on the internet (recorded, never thrown away silently)
// (29/11) the two Greek price comparisons: searched like an engine and their product page read (one per product) —
// one source each, never «2 shops»; their lowest price is never a shop's offer (lib/market.js mergeWeb)
const COMPARE = /(^|\.)(skroutz|bestprice)\.gr$/i;
const MARKETPLACE = /(^|\.)(skroutz|bestprice|amazon|ebay|aliexpress|alibaba|temu|shein|wish|etsy|glami|shopflix|public|vendora|gumtree|olx|allegro|idealo|pricerunner|kelkoo|ceneo|heureka|zbozi|compari|gunbroker|armslist|carousell)\.[a-z.]+$/i;
const DIST = /ΑΝΤΙΠΡΟΣΩΠ|ΕΙΣΑΓΩΓ|ΔΙΑΝΟΜ|ΧΟΝΔΡ|ΑΠΟΚΛΕΙΣΤΙΚ|ΕΠΙΣΗΜΟΣ ΑΝΤΙΠΡ|DISTRIBUT|IMPORTER|IMPORT |WHOLESAL|DEALER|RESELLER|OFFICIAL|EXCLUSIVE|B2B|ΕΜΠΟΡΙΑ/;
const SHOPISH = /ΚΑΛΑΘΙ|ΑΓΟΡΑ ΤΩΡΑ|ΠΡΟΣΘΗΚΗ|ADD TO CART|BUY NOW|ΤΙΜΗ:|€/;

function data() {
  const d = store.read(KEY, null) || { brands: {}, rejected: {}, never: [], lastRun: null, blocked: null };
  d.brands = d.brands || {}; d.rejected = d.rejected || {}; d.never = d.never || [];
  return d;
}
function save(d) { store.write(KEY, d); }

const JUNK_BRAND = /^(NO ?BRAND|GENERIC|UNBRANDED|OEM|VARIOUS|ΔΙΑΦΟΡΑ|ΑΛΛΟ|OTHER|N\/?A|-|ΧΩΡΙΣ|BRAND)$/;
const nk = (x) => U.foldKey(x).replace(/[^A-Z0-9Α-Ω]/g, '');
function okBrand(name) {
  const k = U.foldKey(name);
  return nk(name).length >= 2 && k.length <= 40 && !/^\d+$/.test(k) && !JUNK_BRAND.test(k);
}

/** Brands to search: ours without a supplier, and competitors' brands that we don't have. */
function targets() {
  const catalog = require('./catalog');
  const suppliers = require('./suppliers');
  const market = require('./market');
  const compcat = require('./compcat');
  const ours = new Map();
  for (const site of ['sf', 'st']) {
    const per = new Map();
    for (const p of catalog.load(site).products) {
      if (p.type === 'variation' || !p.brand || !okBrand(p.brand)) continue;
      const k = nk(p.brand);
      const e = per.get(k) || { name: p.brand, count: 0, unsupplied: 0 };
      e.count++;
      if (!suppliers.forProduct(p)) e.unsupplied++;
      per.set(k, e);
    }
    for (const [k, e] of per) {
      const o = ours.get(k);
      if (!o || e.count > o.count) ours.set(k, e); // the same products are often on both sites: keep the bigger
    }
  }
  const compNames = new Set();
  const theirs = new Map();
  for (const c of market.competitors()) {
    if (c.enabled === false || c.foreign) continue;
    compNames.add(nk(c.name));
    const cat = compcat.load(c.id);
    const per = new Map();
    for (const x of cat.products || []) {
      if (!x.b || !okBrand(x.b)) continue;
      const k = nk(x.b);
      if (ours.has(k)) continue;
      const e = per.get(k) || { name: x.b, count: 0, inStock: 0 };
      e.count++; if (x.st) e.inStock++;
      per.set(k, e);
    }
    for (const [k, e] of per) {
      const t = theirs.get(k) || { name: e.name, products: 0, inStock: 0, shops: [] };
      t.products += e.count; t.inStock += e.inStock; t.shops.push(c.name);
      theirs.set(k, t);
    }
  }
  const out = [];
  for (const [k, e] of ours) {
    if (e.unsupplied / e.count < 0.5) continue;
    out.push({ key: k, brand: e.name, reason: 'unsupplied', stats: { ourProducts: e.count, unsupplied: e.unsupplied }, rank: 1000 + e.unsupplied });
  }
  for (const [k, t] of theirs) {
    if (compNames.has(k)) continue; // a competitor's own name as "brand" (house brand)
    if (t.shops.length < 2 && t.products < 8) continue;
    out.push({ key: k, brand: t.name, reason: 'opportunity', stats: { compProducts: t.products, compInStock: t.inStock, shops: t.shops.slice(0, 8), shopCount: t.shops.length }, rank: t.shops.length * 40 + Math.min(200, t.products) });
  }
  return out.sort((a, b) => b.rank - a.rank);
}

// ---------- web search ----------
class Blocked extends Error {}
const serverErrs = {}, downUntil = {}, downDay = {};
const DOWN_AFTER = 3, DOWN_MS = 60 * 60000;
// an engine that turns us away: forbidden, too many, unavailable, «accepted, later», and Yahoo's own «999»
const REFUSED = [403, 429, 503, 202, 999];
/** A consent / cookie wall instead of the results (its address, or its page with no results in it). */
function consentPage(finalUrl, html, eng) {
  if (/^https?:\/\/(consent|guce)\.(yahoo|google|bing)\.com\//i.test(String(finalUrl || ''))) return true;
  const t = String(html || '').slice(0, 40000);
  return /collectConsent|consent\.yahoo\.com|guce\.yahoo\.com|name="consentUUID"|consent-page/i.test(t) && !(eng && eng.known && eng.known.test(t));
}
function cleanText(s) { return U.collapse(U.decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))); }
function parseDdg(html) {
  const out = [];
  if (/anomaly-modal|challenge-form|bots use DuckDuckGo/i.test(html)) throw new Blocked('DuckDuckGo');
  for (const block of html.split(/<div[^>]+class="[^"]*\bresult\b/).slice(1)) {
    if (/result--ad\b/.test(block.slice(0, 200))) continue;
    const a = block.match(/<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/) || block.match(/<a[^>]+href="([^"]+)"[^>]+class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let url = U.decodeEntities(a[1]);
    const m = url.match(/[?&]uddg=([^&]+)/);
    if (m) url = U.safeDecode(m[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    const sn = block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|td)>/);
    out.push({ url, title: cleanText(a[2]), snippet: sn ? cleanText(sn[1]) : '' });
  }
  return out;
}
/**
 * The result page of a price comparison → its product pages ({ url, title }), at most 8. A search that went straight
 * to one product (a single result) is that product. The title is the address's own words when the link has none.
 */
function parseCompare(re, base) {
  return (html, finalUrl) => {
    const out = [], seen = new Set();
    const add = (path, text) => {
      const u = new URL(path, base).toString().split(/[?#]/)[0];
      if (seen.has(u) || out.length >= 8) return;
      seen.add(u);
      const slug = U.safeDecode((u.match(/\/([^/]+)\.html$/) || [])[1] || '').replace(/[-_]+/g, ' ');
      out.push({ url: u, title: U.collapse(String(text || '').replace(/<[^>]+>/g, ' ')).slice(0, 160) || slug, snippet: '' });
    };
    if (finalUrl && re.test(new URL(finalUrl).pathname)) add(new URL(finalUrl).pathname, '');
    const rx = new RegExp('href="(?:https?://(?:www\\.)?[a-z.]+)?(' + re.source.replace(/^\^/, '') + ')(?:[?#][^"]*)?"[^>]*>([\\s\\S]{0,300}?)</a>', 'gi');
    for (const m of String(html || '').matchAll(rx)) add(m[1], (m[m.length - 1] || '').replace(/<img[^>]*alt="([^"]*)"[^>]*>/i, '$1'));
    return out;
  };
}
function parseBing(html) {
  const out = [];
  if (/\/challenge\/|captcha/i.test(html.slice(0, 20000)) && !/b_algo/.test(html)) throw new Blocked('Bing');
  for (const block of html.split(/<li class="b_algo/).slice(1)) {
    const a = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let url = U.decodeEntities(a[1]);
    const m = url.match(/[?&]u=a1([^&]+)/);
    if (/bing\.com\/ck\//.test(url) && m) { try { url = Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch (_) { continue; } }
    const sn = block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    out.push({ url, title: cleanText(a[2]), snippet: sn ? cleanText(sn[1]) : '' });
  }
  return out;
}
// Yahoo: the links of the results go through r.search.yahoo.com/…/RU=<the address>/RK=… (taken from there)
function parseYahoo(html) {
  if (/captcha|unusual traffic/i.test(html.slice(0, 30000)) && !/RU=/.test(html)) throw new Blocked('Yahoo');
  const out = [], seen = new Set();
  const re = /RU=([^/"&]+)\/RK=/g;
  let m;
  while ((m = re.exec(html))) {
    let url;
    try { url = decodeURIComponent(m[1]); } catch (_) { continue; }
    if (!/^https?:\/\//i.test(url) || /(^|\.)(yahoo|bing|yimg)\.com/i.test(new URL(url).hostname) || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, title: '', snippet: '' });
  }
  return out;
}
const ENGINES = [
  // known: the page IS a page of results (its list of results, or its own «no results») — an answer 200 without it
  // (a consent page, a page for robots, a changed layout) is not «0 results» (seen 24/11: «Bing ok 218» with nothing found)
  { id: 'ddg', name: 'DuckDuckGo', url: (q) => (process.env.SFK_SEARCH_DDG || 'https://html.duckduckgo.com/html/') + '?q=' + encodeURIComponent(q) + '&kl=gr-el', parse: parseDdg, host: 'duckduckgo.com', known: /result__a|no-results|class="[^"]*\bresults\b/ },
  { id: 'bing', name: 'Bing', url: (q) => (process.env.SFK_SEARCH_BING || 'https://www.bing.com/search') + '?q=' + encodeURIComponent(q) + '&setlang=el&cc=GR', parse: parseBing, host: 'bing.com', known: /id="b_results"|class="b_no|b_algo/ },
  { id: 'skroutz', name: 'Skroutz', url: (q) => (process.env.SFK_SEARCH_SKROUTZ || 'https://www.skroutz.gr/search') + '?keyphrase=' + encodeURIComponent(q), parse: parseCompare(/^\/s\/\d+\/[^"#?\s]+\.html/, 'https://www.skroutz.gr/'), host: 'skroutz.gr', wideOnly: true, compare: true, known: /\/s\/\d+\/|keyphrase|δεν βρ[έε]θηκ|no-results/i },
  { id: 'bestprice', name: 'BestPrice', url: (q) => (process.env.SFK_SEARCH_BESTPRICE || 'https://www.bestprice.gr/search') + '?q=' + encodeURIComponent(q), parse: parseCompare(/^\/item\/\d+\/[^"#?\s]+\.html/, 'https://www.bestprice.gr/'), host: 'bestprice.gr', wideOnly: true, compare: true, known: /\/item\/\d+\/|δεν βρ[έε]θηκ|no-results|search/i },
  { id: 'yahoo', name: 'Yahoo', url: (q) => (process.env.SFK_SEARCH_YAHOO || 'https://search.yahoo.com/search') + '?p=' + encodeURIComponent(q) + '&ei=UTF-8', parse: parseYahoo, host: 'yahoo.com', wideOnly: true, known: /RU=|id="web"|compText|[Nn]o results for/ },
];
// Optional search APIs (the user's choice, with the user's key): never required — without them the engines above are
// used. SearXNG is free (a person's own instance, also on the shop's PC); Brave and Google Programmable Search have free
// daily quotas. Google's own result pages are never scraped (against its terms, and it blocks them anyway).
// cfg: { searxng: { url }, brave: { key, perDay }, google: { key, cx, perDay } } — kept encrypted (lib/searchkeys.js).
const usage = { day: '', n: {} };
function underQuota(id, perDay, look) {
  const d = new Date().toISOString().slice(0, 10);
  if (usage.day !== d) { usage.day = d; usage.n = {}; }
  if (perDay > 0 && (usage.n[id] || 0) >= perDay) return false;
  if (!look) usage.n[id] = (usage.n[id] || 0) + 1;
  return true;
}
// ---------- the engines INSIDE SearXNG, tuned by themselves (29/11: «να ρυθμίζονται αυτόματα») ----------
// Seen 29/11: DuckDuckGo and Qwant inside SearXNG did not answer 4.897 / 4.895 times out of 4.895 searches, Brave 4.828:
// every search waited for them in vain. An inner engine that failed ≥90% of at least 30 searches is left out (the
// `engines=` of SearXNG's own API) for an hour; then one search asks all of them again and the count starts anew.
// Nothing is decided for good: an engine that comes back is used again.
const ANCHORS = ['bing', 'searxng', 'yahoo', 'ddg'];
// how soon an engine's turn must come for it to take a search as its anchor (≈ its own pace: a free slot, not a queue)
const ANCHOR_SOON_MS = { bing: 1800, searxng: 3000, yahoo: 1800, ddg: 2000, other: 2000 };
// (an engine that answers but brings nothing — 20 answers in a row without a result on this process — is not trusted
//  as the anchor of a search for 30 minutes: its searches would come back empty; it still joins others as before)
// (30/11, πακέτο διάγνωσης 18:10: SearXNG 20.424 απαντήσεις → 13.747 αποτελέσματα = 0,7 ανά αναζήτηση, Bing ~9,8) an
// engine is the ANCHOR of a search only if its answers bring results: average ≥ 3 over its last answers (measured on
// this computer, from the 10th answer on). A poor one still joins searches as before — it only never replaces a good one.
const health = {};
const ANCHOR_MIN_AVG = Number(process.env.SFK_ANCHOR_MIN_AVG) || 3;
function learnHealth(id, n) {
  const h = health[id] || (health[id] = { empty: 0, until: 0, avg: null, seen: 0 });
  const k = Number(n) || 0;
  h.seen++; h.avg = h.avg == null ? k : h.avg * 0.9 + k * 0.1;
  if (k > 0) { h.empty = 0; h.until = 0; } else if (++h.empty >= 20) { h.until = Date.now() + 30 * 60000; h.empty = 0; }
}
// (relative to the best engine of this computer: when every engine brings little, the best of them still leads)
function healthy(id) {
  const h = health[id];
  if (!h) return true;
  if (h.until > Date.now()) return false;
  if (h.seen < 10) return true;
  const best = Math.max(0, ...Object.values(health).filter((x) => x.seen >= 10 && x.avg != null).map((x) => x.avg));
  return h.avg >= Math.min(ANCHOR_MIN_AVG, 0.3 * best);
}
function healthView() { return Object.fromEntries(Object.entries(health).map(([k, h]) => [k, { avg: h.avg == null ? null : Math.round(h.avg * 10) / 10, seen: h.seen, anchor: healthy(k) }])); }
// ---------- answers that have nothing to do with the question (25/12, B217) ----------
// Seen 24–25/12 (5.150 products in a night): Bing answered every search with 10 results of ANOTHER subject — Wikipedia,
// Google Support, banks, «santatracker» for a 5.11 shirt — and each counted as «Bing answered»: the research said
// «adequate, not found» for products nobody had looked for. And SearXNG «answered» 21.652 times while none of the
// engines inside it did. An answer counts only when it speaks of what was asked.
const GENERIC_WORD = new Set(['ΜΑΥΡΟ', 'ΜΑΥΡΗ', 'ΧΑΚΙ', 'ΛΕΥΚΟ', 'BLACK', 'GREEN', 'BROWN', 'WHITE', 'KHAKI', 'NAVY', 'GOLD', 'BLUE', 'SITE', 'GREECE'].map((x) => U.foldKey(x)));
const squash = (s) => U.foldKey(String(s || '')).replace(/[^A-Z0-9Α-Ω]/g, '');
/**
 * Which results speak of the question at all: { judged, on: [results that do] }. Only a clear case is judged: at least 5
 * results with titles, and a question with a word (4+ letters / digits, not a colour) to look for. A result speaks of it
 * with two words of the question, or its code; with one plain word (the brand) only where things are sold: a Greek site,
 * a product's address, or the brand's own site. Whether it is OUR product is decided elsewhere.
 * (measured 25/12 on the real Bing: it answers only the FIRST word — «PENTAGON K13071» → the Pentagon of the USA, Wikipedia,
 *  war.gov; «explorer mesh… pentagon» → Ford Explorer — so the brand's word alone proves nothing)
 */
const SELLS = /\/(product|products|produkt|proion|proionta|shop|store|eshop|p)\b|product_id=|\/item\b/i;
function onTopic(q, list) {
  const text = String(q || ''), site = ((text.match(/\bsite:([^\s]+)/i) || [])[1] || '').toLowerCase().replace(/^www\./, '');
  // the brand and the model are in Latin letters / digits: when the question has them, «ΦΑΚΟΣ» alone (a dictionary's page) says nothing
  const pick = (t) => [...new Set(U.foldKey(t).split(/[^A-Z0-9Α-Ω]+/).filter((w) => w.length >= 4 && !GENERIC_WORD.has(w)))];
  const toks = text.replace(/\bsite:[^\s]+/ig, ' ').split(/[\s"]+/), latin = toks.filter((t) => /[A-Za-z0-9]/.test(t) && !/[\u0370-\u03ff]/.test(t));
  let words = pick(latin.join(' '));
  // (a code written with dashes: «5172-000» is also 5172000)
  for (const w of latin) { const c = squash(w); if (/\d/.test(c) && c.length >= 4 && !words.includes(c)) words.push(c); }
  const all = [...new Set(pick(toks.join(' ')).concat(words))];
  if (!words.length) words = all;
  const rows = (list || []).filter((r) => r && r.url);
  if (rows.length < 5 || !words.length || rows.filter((r) => r.title).length < rows.length * 0.6) return { judged: false, on: rows };
  const on = rows.filter((r) => {
    let url = String(r.url); try { url = decodeURIComponent(url); } catch (_) { /* as it is */ }
    if (site && U.hostOf(r.url).endsWith(site)) return true;
    const hay = squash(`${r.title} ${r.snippet || ''} ${url}`);
    const got = words.filter((w) => hay.includes(w));
    if (!got.length) return false;
    if (got.some((w) => /\d/.test(w)) || all.filter((w) => hay.includes(w)).length >= 2) return true;
    const host = U.hostOf(r.url);
    return /\.(gr|eu|cy)$/i.test(host) || SELLS.test(url) || got.some((w) => squash(host).includes(w));
  });
  return { judged: true, on };
}
/** An answer of another subject: at most one in ten of its results speaks of the question (one may do so by chance). */
function junkAnswer(q, list) { const t = onTopic(q, list); return t.judged && t.on.length <= list.length * 0.1; }
// an engine whose last answers were mostly useless rests: 1 h, then 3 h, then 6 h the same day (the others go on); after a
// pause three useless answers are enough — it is not asked thousands of times for nothing
const useless = {};
const USELESS_N = 10, USELESS_SHARE = 0.8, EMPTY_RUN = 25;
/** bad: true (useless) · false (it spoke of the question) · null («0 results»: neither — but 25 in a row are not an answer). */
function learnUse(id, bad) {
  const u = useless[id] || (useless[id] = { last: [], probation: false, empty: 0 });
  if (bad === null) { if (++u.empty < EMPTY_RUN) return 0; u.empty = 0; u.last = []; u.probation = true; return restMs(id); }
  if (!bad) { u.empty = 0; u.goodAt = Date.now(); }
  u.last.push(!!bad); if (u.last.length > USELESS_N) u.last.shift();
  if (!bad) u.probation = false;
  const n = u.last.length, b = u.last.filter(Boolean).length;
  if (!(u.probation ? n >= 3 && b === n : n >= USELESS_N && b >= n * USELESS_SHARE)) return 0;
  u.last = []; u.probation = true;
  return restMs(id);
}
/** Its last answers were useless: a «0 results» of it now is no answer either. */
function suspect(id) {
  const u = useless[id]; if (!u) return false;
  return u.probation || (u.last.length >= 3 && u.last.filter(Boolean).length >= u.last.length * USELESS_SHARE);
}
/**
 * «0 results» counts only from an engine that gave a real answer within the hour (this process): the real Bing said «no
 * results» for NITECORE EDC07, sold everywhere — 12 of 16 searches (25/12) — and that is not «nobody sells it».
 */
const PROVEN_MS = 3600e3;
function proven(id) { const u = useless[id]; return !!(u && u.goodAt && Date.now() - u.goodAt < PROVEN_MS); }
// (25/12, B224) SearXNG with nobody answering inside it is not «useless»: the engines in it ask for a slower pace
const PERF = require('./perfstats');
let innerRest = PERF.restMeter();
/** Only slow / a cut line, of the engines that ever brought something here (the others are silent all day). */
function softSilence(why) {
  const all = Object.entries(why || {}), useful = all.filter(([k]) => ((sx.stat[k.toLowerCase()] || {}).ok || 0) > 0), l = useful.length ? useful : all;
  return !!l.length && l.every(([, w]) => /time ?out|connection|network|crash/i.test(w) && !/suspended/i.test(w));
}
function restMs(id) {
  const today = (downDay[id] = downDay[id] && Date.now() - downDay[id].at < 864e5 ? downDay[id] : { at: Date.now(), n: 0 });
  today.n++;
  return [DOWN_MS, 3 * DOWN_MS, 6 * DOWN_MS][Math.min(2, today.n - 1)];
}
const OPTIONAL_WAIT_MS = Number(process.env.SFK_OPTIONAL_WAIT_MS) || 1500, COMPARE_WAIT_MS = 4000;
const SX_MIN = 30, SX_DEAD = 0.9, SX_PROBE_MS = 3600e3, SX_USEFUL = 0.03;
const sx = { stat: {}, since: Date.now(), probeAt: 0, probing: false };
// (Google inside SearXNG fails 91% of the time but brings most of its results: kept — only one that also almost never
//  brings anything is left out)
function sxDead() { return Object.entries(sx.stat).filter(([, x]) => x.asked >= SX_MIN && x.down / x.asked >= SX_DEAD && x.ok / x.asked < SX_USEFUL).map(([k]) => k); }
function sxEnginesParam() {
  const dead = new Set(sxDead());
  if (!dead.size) return '';
  // once an hour: ask all of them (does a «dead» one answer again?)
  if (Date.now() - sx.probeAt > SX_PROBE_MS) { sx.probeAt = Date.now(); sx.probing = true; return ''; }
  const live = Object.keys(sx.stat).filter((k) => !dead.has(k));
  return live.length ? '&engines=' + encodeURIComponent(live.join(',')) : '';
}
function sxLearn(inner, down) {
  const asked = sx.probing ? Object.keys(sx.stat) : Object.keys(sx.stat).filter((k) => !sxDead().includes(k));
  const seen = new Set(Object.keys(inner || {}).concat(down || []).map((k) => String(k).toLowerCase()));
  for (const k of seen) if (!sx.stat[k]) { sx.stat[k] = { asked: 0, down: 0, ok: 0 }; asked.push(k); }
  for (const k of new Set(asked)) {
    const x = sx.stat[k];
    // (after the hourly probe a «dead» one that answered starts again from zero)
    if (sx.probing && x.asked >= SX_MIN && x.down / x.asked >= SX_DEAD && x.ok / x.asked < SX_USEFUL && !(down || []).map((d) => String(d).toLowerCase()).includes(k)) { x.asked = 0; x.down = 0; }
    x.asked++;
    if ((down || []).some((d) => String(d).toLowerCase() === k)) x.down++;
    if (inner && inner[k]) x.ok++;
    // a sliding count: the last ~200 searches weigh
    if (x.asked > 200) { x.asked = Math.round(x.asked / 2); x.down = Math.round(x.down / 2); x.ok = Math.round(x.ok / 2); }
  }
  sx.probing = false;
}
function sxView() { return { stat: JSON.parse(JSON.stringify(sx.stat)), dead: sxDead() }; }
function apiEngines(cfg) {
  const c = cfg || {};
  const out = [];
  // SearXNG may run on this PC (127.0.0.1) or elsewhere on the trusted LAN.
  if (c.searxng && /^https?:\/\//.test(String(c.searxng.url || ''))) {
    const base = String(c.searxng.url).replace(/\/+$/, '');
    out.push({ id: 'searxng', name: 'SearXNG', api: true, own: true, perDay: Number(c.searxng.perDay) || 0, url: (q) => `${base}/search?format=json&language=el&q=${encodeURIComponent(q)}${sxEnginesParam()}`, parse: (j) => {
      // (which engine inside SearXNG brought each result, and which did not answer: shown in Σύστημα — 28/11
      //  «να βλέπουμε αν δουλεύουν οι καινούργιες»)
      const list = (j.results || []).map((r) => ({ url: r.url, title: r.title || '', snippet: r.content || '' }));
      const inner = {};
      for (const r of j.results || []) for (const e of (Array.isArray(r.engines) && r.engines.length ? r.engines : [r.engine]).filter(Boolean)) inner[String(e).slice(0, 30)] = (inner[String(e).slice(0, 30)] || 0) + 1;
      list.inner = inner;
      list.down = (j.unresponsive_engines || []).map((x) => String(Array.isArray(x) ? x[0] : x).slice(0, 30)).filter(Boolean);
      // (25/12, B224) and why: «too many requests», «timeout»…
      list.downWhy = Object.fromEntries((j.unresponsive_engines || []).filter((x) => Array.isArray(x) && x[0]).map((x) => [String(x[0]).slice(0, 30), String(x[1] || '').slice(0, 60)]));
      sxLearn(inner, list.down);
      return list;
    } });
  }
  if (c.brave && c.brave.key) out.push({ id: 'brave', name: 'Brave Search API', api: true, perDay: Number(c.brave.perDay) || 60, headers: { 'X-Subscription-Token': c.brave.key, Accept: 'application/json' }, url: (q) => `${process.env.SFK_SEARCH_BRAVE || 'https://api.search.brave.com/res/v1/web/search'}?count=20&q=${encodeURIComponent(q)}`, parse: (j) => (((j.web || {}).results) || []).map((r) => ({ url: r.url, title: r.title || '', snippet: r.description || '' })) });
  if (c.google && c.google.key && c.google.cx) out.push({ id: 'google', name: 'Google Programmable Search', api: true, perDay: Number(c.google.perDay) || 90, url: (q) => `${process.env.SFK_SEARCH_GOOGLE || 'https://www.googleapis.com/customsearch/v1'}?key=${encodeURIComponent(c.google.key)}&cx=${encodeURIComponent(c.google.cx)}&num=10&q=${encodeURIComponent(q)}`, parse: (j) => (j.items || []).map((r) => ({ url: r.link, title: r.title || '', snippet: r.snippet || '' })) });
  return out;
}
async function apiSearch(eng, q, state, maxWait, spare, given) {
  if (!underQuota(eng.id, eng.perDay, true)) { const e = new Error('όριο ημέρας του παρόχου'); e.quota = true; throw e; }
  // (given: its turn was already taken as the anchor of this search)
  if (!given) await paced(eng, state, maxWait, spare);
  // (10/12) counted once the turn is given: a search that went without this engine does not use up its daily limit
  underQuota(eng.id, eng.perDay);
  if (eng.own) {
    // the person's own instance may be on the shop's network: asked directly (its address was written by an administrator)
    // (its reasons in English, whatever the computer's language: they are read below)
    const r = await fetch(eng.url(q), { headers: { Accept: 'application/json', 'Accept-Language': 'en' }, signal: AbortSignal.any([AbortSignal.timeout(20000)].concat(state.signal ? [state.signal] : [])) });
    if (r.status === 429) throw new Blocked(eng.name);
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
    return eng.parse(await r.json());
  }
  const r = await http.getJson(eng.url(q), { retries: 0, timeout: 20000, signal: state.signal, headers: eng.headers });
  return eng.parse(r.json || {});
}

// a calm pace for each search engine, like a person searching: 4–7 seconds between two searches on the same one
// (a helping computer may set its own: SFK_SEARCH_GAP_MS)
const lastBy = {};
function gapMs() { const g = Number(process.env.SFK_SEARCH_GAP_MS) || 0; return g > 0 ? g + Math.random() * g * 0.5 : 4000 + Math.random() * 3000; }
// On a helping computer the searches of all its runners (one process per core) are paced together by the supervisor
// (app/worker.js): one permit per search, per engine; an engine that turned us away is paused for all of them.
let permitSeq = 0;
// (25/12, B224) until when each engine rests, as the supervisor said when it refused a turn
const restsTo = {};
/** ms until the first resting engine opens again (0: not known) — a job given back returns then, not a fixed 5′ later */
function opensIn(now) {
  const t = now || Date.now(), l = ANCHORS.map((id) => Math.max(restsTo[id] || 0, downUntil[id] || 0)).filter((x) => x > t);
  return l.length ? Math.min(...l) - t : 0;
}
const permits = new Map();
// maxWait (29/11): «only if your turn comes within this» — the computer answers 'busy' instead of a place far in the line
function askPermit(eng, maxWait, spare) {
  if (!permits.size && !askPermit.on) { askPermit.on = true; process.on('message', (m) => { if (m && m.t === 'permit' && permits.has(m.id)) { const f = permits.get(m.id); permits.delete(m.id); f(m.busy ? 'busy' : m.ok !== false, Number(m.rest) || 0); } }); }
  const id = ++permitSeq;
  return new Promise((ok) => { permits.set(id, (v, rest) => { if (rest > 0) restsTo[eng] = Date.now() + rest; ok(v); }); process.send(Object.assign({ t: 'permit', id, eng }, maxWait != null ? { maxWait } : {}, spare ? { spare: 1 } : {})); });
}
function tellBlocked(eng, why) { if (process.env.SFK_RUNNER && process.send) try { process.send({ t: 'blocked', eng, why: why || '' }); } catch (_) { /* parent gone */ } }
function tellAnswered(eng) { if (process.env.SFK_RUNNER && process.send) try { process.send({ t: 'answered', eng }); } catch (_) { /* parent gone */ } }
function count(k) { if (process.env.SFK_RUNNER && process.send) try { process.send({ t: 'count', k }); } catch (_) { /* parent gone */ } }
// spare (10/12 «να ανέβει δραστικά»): only a turn nobody else is waiting for — an extra engine for a search that has its
// own already never takes the place of another runner's search (on one computer alone, nothing changes)
async function paced(eng, state, maxWait, spare) {
  if (process.env.SFK_RUNNER && process.send) {
    const r = await askPermit(eng.id, maxWait, spare);
    // its turn is far (a slow engine — DuckDuckGo every 8″ — with many searches waiting): this search goes without it
    if (r === 'busy') throw Object.assign(new Error('η σειρά της ήταν μακριά: αυτή η αναζήτηση έγινε χωρίς αυτήν'), { skipped: true });
    // refused: that engine is resting (it turned someone away a little while ago) — not a new refusal
    if (!r) throw Object.assign(new Blocked(eng.name), { paused: true });
    if (state.signal && state.signal.aborted) throw new Error('Σταμάτησε.');
    count('search'); count('search:' + eng.id);
    return;
  }
  const wait = (lastBy[eng.id] || 0) + gapMs() - Date.now();
  if (maxWait != null && wait > maxWait && !process.env.SFK_SEARCH_FAST) throw Object.assign(new Error('η σειρά της ήταν μακριά'), { skipped: true });
  if (wait > 0 && !process.env.SFK_SEARCH_FAST) await http.nap(wait, state.signal);
  if (state.signal && state.signal.aborted) throw new Error('Σταμάτησε.');
  lastBy[eng.id] = Date.now();
}
/**
 * Every search engine that answers, together (more shops than one engine shows): the results merged by address,
 * in the order they came. An engine that turns us away is left for this round; all of them → Blocked.
 */
// ---------- the memory of searches (28/11 §21: «να μην ξανακάνει όλες τις αναζητήσεις που έχουν ήδη γίνει») ----------
// A search that answered is kept for 3 days on this computer: a product whose research was cut (the computer switched
// off, the program restarted) is taken up again without asking the engines the same questions. A file per process
// (no two runners write the same file), read by all; only answers with results; never a secret in it.
const QCACHE_MS = 3 * 864e5;
let qmem = null, qfile = '';
function qdir() {
  if (process.env.SFK_QCACHE === '0') return '';
  const base = process.env.SFK_QCACHE_DIR || (process.env.LOCALAPPDATA ? require('path').join(process.env.LOCALAPPDATA, 'SF-Kentro-Worker', 'search-cache') : require('path').join(require('os').homedir(), '.sf-kentro', 'search-cache'));
  return base;
}
function qload() {
  if (qmem) return qmem;
  qmem = new Map();
  const fs = require('fs'), path = require('path'), dir = qdir();
  if (!dir) return qmem;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => a.t - b.t);
    let size = 0;
    for (const x of files) {
      if (Date.now() - x.t > QCACHE_MS) { try { fs.unlinkSync(path.join(dir, x.f)); } catch (_) { /* another runner */ } continue; }
      const text = fs.readFileSync(path.join(dir, x.f), 'utf8'); size += text.length;
      for (const line of text.split('\n')) { if (!line) continue; try { const e = JSON.parse(line); if (e && e.q && Date.now() - e.at < QCACHE_MS) qmem.set(e.q, e); } catch (_) { /* a cut line */ } }
    }
    if (size > 20 * 1048576 && files.length > 1) try { fs.unlinkSync(path.join(dir, files[0].f)); } catch (_) { /* next time */ }
    qfile = path.join(dir, `q-${process.pid}-${Date.now().toString(36)}.jsonl`);
  } catch (_) { qfile = ''; }
  return qmem;
}
// (on a computer's runners — or when asked: SFK_QCACHE=1; never in the cloud, whose disk is wiped at every restart)
const qon = () => process.env.SFK_QCACHE === '1' || (!!process.env.SFK_RUNNER && process.env.SFK_QCACHE !== '0');
function qget(q) { if (!qon()) return null; const e = qload().get(q); return e && Date.now() - e.at < QCACHE_MS ? e : null; }
function qput(q, list) {
  if (!qon()) return;
  // (1/12 audit) which engines answered — and which failed — back then: a cached answer is no more coverage than it was
  const e = { q, at: Date.now(), eng: (list.engines || []).filter((x) => x && x.id && x.id !== 'cache').slice(0, 12).map((x) => ({ id: x.id, state: x.state, n: Number(x.n) || 0 })), list: list.slice(0, 40).map((x) => ({ url: x.url, title: String(x.title || '').slice(0, 200), snippet: String(x.snippet || '').slice(0, 300), rank: x.rank, engine: x.engine, engines: x.engines })) };
  qload().set(q, e);
  if (qfile) try { require('fs').appendFileSync(qfile, JSON.stringify(e) + '\n'); } catch (_) { /* a memory only */ }
}
function qreset() { qmem = null; qfile = ''; }

async function searchWide(q, state, o) {
  // asked already (this computer, the last 3 days) with results: the same answer, no engine asked again
  let hit = state.noCache ? null : qget(q);
  // (25/12) an answer of another subject kept from before is not an answer; a SearXNG that brought nothing did not answer
  if (hit && junkAnswer(q, hit.list)) hit = null;
  if (hit && hit.eng) hit = Object.assign({}, hit, { eng: hit.eng.filter((x) => !(x.id === 'searxng' && x.state === 'ok' && !x.n)) });
  if (hit && hit.list.length) { const l = hit.list.map((x) => Object.assign({}, x)); l.engines = [{ id: 'cache', state: 'ok', n: l.length, cached: true }].concat(hit.eng ? hit.eng.map((x) => Object.assign({}, x, { cached: true })) : [{ id: 'cache-old', state: 'ok', n: l.length, cached: true }]); /* (an entry from before 1/12 says no engines: it counts as one answer, as it did — 1/12 review) */ l.cached = true; return l; }
  const list = await searchWide0(q, state, o);
  if (list.length && (list.engines || []).some((e) => e.state === 'ok' && e.n > 0)) qput(q, list);
  return list;
}
async function searchWide0(q, state, o) {
  const out = [], seen = new Set();
  // what each engine did with this search (kept with the research of the product: «which engines, how many results»)
  const engines = [];
  let any = false;
  // (Skroutz / BestPrice: only when asked — the first search of a product — at their own calm pace; every other search
  //  would wait for them)
  const all = ENGINES.filter((e) => !e.compare || (o && o.compare && (process.env.SFK_COMPARE !== '0' || process.env['SFK_SEARCH_' + e.id.toUpperCase()]))).concat(state.apiEngines || (state.apis ? (state.apiEngines = apiEngines(state.apis)) : []));
  // (29/11) ONE engine is waited for — the first that works of Bing → SearXNG → DuckDuckGo → Yahoo; every other one only
  // if its turn comes within a moment: a slow engine never holds every search back (DuckDuckGo is asked every 8″)
  const usable = (id) => all.some((e) => e.id === id) && !state.blocked.has(id) && !((downUntil[id] || 0) > Date.now()) && healthy(id);
  // (30/11, «12 εργάτες αλλά 390 προϊόντα/ώρα»: EVERY search waited for Bing, so the whole computer searched at Bing's
  //  pace alone ~2.400–3.000 an hour, whatever the number of runners.) Now the anchor of a search is the first engine of
  //  the list WHOSE TURN COMES SOON: Bing when free, else SearXNG / Yahoo / DuckDuckGo — each at its own unchanged pace
  //  and pauses, but all of them serving DIFFERENT searches at the same time. Nobody is asked faster; the engines add up.
  //  None free soon → wait for the first one, as before. A permit asked «only if soon» and refused costs nothing.
  // (10/12 «τα προϊόντα την ώρα είναι πολύ χαμηλά») o.used: the engines that already answered this product's earlier
  //  searches — one that has not seen it yet is asked first (each product still sees every working engine, now one
  //  search on each instead of every engine on every search); the order of quality stays among the rest
  const used = new Set((o && o.used) || []);
  const best = ANCHORS.filter(usable);
  const cands = best.slice().sort((a, b) => (used.has(a) ? 1 : 0) - (used.has(b) ? 1 : 0));
  // o.spare: the extra engines of this search only from turns nobody else waits for (the supervisor says)
  const spare = !!(o && o.spare);
  // (25/12, B224) the engines the supervisor said are resting: only it knows (another runner found out) — never waited for
  const resting = new Set();
  let anchor = '', granted = '';
  if (cands.length > 1 && process.env.SFK_ANCHOR_SPREAD !== '0') {
    for (const id of cands) {
      const eng = all.find((e) => e.id === id);
      // (10/12, D-10d) SearXNG of the PC too, as the list above always said: it was left out here, so every search
      //  waited for Bing's turn and SearXNG only joined as an extra — now a search whose Bing turn is far takes
      //  SearXNG's free turn instead (only while its answers bring results: healthy). A provider over its daily limit: no.
      if (!eng || (eng.api && !underQuota(eng.id, eng.perDay, true))) continue;
      try { await paced(eng, state, ANCHOR_SOON_MS[id] || ANCHOR_SOON_MS.other); anchor = id; granted = id; break; } catch (e) { if (e && e.skipped) continue; if (e instanceof Blocked) { resting.add(id); continue; } throw e; }
    }
  }
  // (none free soon: wait for the best one, as before — never a long line for the sake of variety)
  if (!anchor) anchor = best.find((id) => !resting.has(id)) || ANCHORS.find((id) => !resting.has(id) && all.some((e) => e.id === id) && !state.blocked.has(id) && !((downUntil[id] || 0) > Date.now())) || '';
  await Promise.all(all.map(async (eng) => {
    if (state.blocked.has(eng.id) || (downUntil[eng.id] || 0) > Date.now()) { engines.push({ id: eng.id, state: 'paused' }); return; }
    const maxWait = eng.id === anchor ? null : eng.compare ? COMPARE_WAIT_MS : OPTIONAL_WAIT_MS;
    try {
      let res;
      // (the anchor is waited for as before; Skroutz / BestPrice are asked only on the first, wide search)
      const extra = spare && maxWait != null && !eng.compare;
      if (eng.api) res = await apiSearch(eng, q, state, maxWait, extra, eng.id === granted);
      else {
        if (eng.id !== granted) await paced(eng, state, maxWait, extra);
        const r = await http.get(eng.url(q), { retries: 0, timeout: 20000, signal: state.signal });
        if (r.status === 202) throw new Blocked(eng.name);
        // a page that asks for consent to cookies (Yahoo in Europe sends every visitor to consent.yahoo.com /
        // guce.yahoo.com first): not «0 results», not a fault of ours — the engine cannot be used from here (28/11)
        if (consentPage(r.url, r.text, eng)) throw Object.assign(new Blocked(eng.name), { consent: true });
        // (a page the reader cannot take apart is told apart from a network error: «parser»)
        try { res = eng.parse(r.text, r.url); } catch (pe) { if (pe instanceof Blocked) throw pe; throw Object.assign(new Error('η σελίδα αποτελεσμάτων δεν διαβάστηκε: ' + pe.message), { parser: true }); }
        if (!res.length && eng.known && !eng.known.test(String(r.text || ''))) { learnHealth(eng.id, 0); engines.push({ id: eng.id, state: 'unrecognized', error: `απάντηση ${r.status} χωρίς σελίδα αποτελεσμάτων (${String(r.text || '').length} bytes)` }); return; }
      }
      // (25/12, B217) not an answer: SearXNG when no engine inside it answered; any engine whose results are of another subject
      const silent = !res.length && (res.down || []).length > 0, doubt = suspect(eng.id), empty = !silent && !res.length && !eng.compare && (doubt || (!proven(eng.id) && (!eng.api || eng.id === 'searxng'))), junk = !silent && !eng.compare && (empty || junkAnswer(q, res));
      if (!eng.compare) {
        const inner = silent && eng.id === 'searxng';
        // (25/12, B224) a silent SearXNG rests for minutes, not hours; on a helping computer the supervisor decides for all
        //  its runners (it also slows the pace) — asked again after it, by the same group of products too
        const softly = inner && softSilence(res.downWhy);
        const wait = inner ? innerRest.silent(Date.now(), softly) : 0;
        if (inner) { if (process.env.SFK_RUNNER && process.send) tellBlocked(eng.id, softly ? 'inner-soft' : 'inner'); else downUntil[eng.id] = Date.now() + wait; }
        const rest = inner ? 0 : learnUse(eng.id, silent ? true : !res.length ? (doubt ? true : null) : junk);
        if (silent || junk) {
          if (!inner) learnHealth(eng.id, 0); // (a rest it asked for says nothing about the quality of its answers)
          const why = silent ? 'inner' : 'junk';
          const error = silent ? 'καμία μηχανή μέσα του δεν απάντησε (' + res.down.slice(0, 5).map((d) => d + ((res.downWhy || {})[d] ? ': ' + res.downWhy[d].replace(/^Suspended: /i, '') : '')).join(', ') + ')' + (wait ? ` · ξανά σε ~${wait < 60000 ? Math.round(wait / 1000) + '″' : Math.round(wait / 60000) + '′'}` : '') : empty ? (doubt ? 'κανένα αποτέλεσμα, ενώ οι προηγούμενες απαντήσεις της ήταν άσχετες' : 'κανένα αποτέλεσμα, και δεν έχει δώσει ακόμα καμία χρήσιμη απάντηση') : `${res.length} αποτελέσματα άσχετα με την αναζήτηση`;
          if (rest) { downUntil[eng.id] = Date.now() + rest; state.blocked.add(eng.id); tellBlocked(eng.id, 'useless'); }
          engines.push(Object.assign({ id: eng.id, state: 'useless', why, n: 0, error: error + (rest ? `: παύση ${Math.round(rest / 3600000)} ώρ.` : '') }, silent ? { down: res.down } : {}));
          return;
        }
      }
      any = true;
      if (eng.id === 'searxng') { innerRest.answered(); tellAnswered(eng.id); }
      learnHealth(eng.id, res.length);
      state.used.add(eng.name);
      res.forEach((x, i) => { x.rank = i; x.engine = eng.id; });
      out.push(...res);
      engines.push(Object.assign({ id: eng.id, state: 'ok', n: res.length }, res.inner ? { inner: res.inner, down: res.down || [] } : {}));
      serverErrs[eng.id] = 0;
    } catch (e) {
      if (e && e.skipped) { engines.push({ id: eng.id, state: 'skipped' }); return; }
      // (an answer that failed brings nothing: it counts as an empty one for the choice of the anchor)
      if (!(e instanceof Blocked)) learnHealth(eng.id, 0);
      // an engine that answers «server error» (5xx) again and again does not work for us (seen 28/11: Yahoo, 2.895
      // times in a day): after 3 in a row it rests an hour — on this machine and, through the supervisor, on all its runners
      // (also a network that does not connect again and again — seen 29/11: DuckDuckGo 1.850 «δίκτυο» in a day; an
      //  engine that keeps failing rests longer each time it fails again the same day: 1 h, 3 h, 6 h)
      const netErr = !e.status && !(e instanceof Blocked) && (e.network || /άργησε|σύνδεση|δεν βρέθηκε το|ECONN|socket/i.test(String(e.message)));
      if (((e.status >= 500 && e.status < 600) || netErr) && !eng.api && (serverErrs[eng.id] = (serverErrs[eng.id] || 0) + 1) >= DOWN_AFTER) {
        serverErrs[eng.id] = 0;
        const ms = restMs(eng.id);
        downUntil[eng.id] = Date.now() + ms; state.blocked.add(eng.id); tellBlocked(eng.id, 'down');
        engines.push({ id: eng.id, state: 'blocked', why: 'down', error: (e.status ? 'HTTP ' + e.status : 'δίκτυο') + ` ${DOWN_AFTER} φορές στη σειρά: παύση ${Math.round(ms / 3600000)} ώρ.` });
      } else if (e.quota) engines.push({ id: eng.id, state: 'quota', error: e.message });
      // what went wrong, in kinds (spec 2.0 P1): a limit of the rate (429) apart from a refusal, a network that did not
      // connect apart from an answer of the engine, a page that could not be read
      // (1/12 audit: a 10′ pause of the supervisor knocked the engine out for the whole 40-product job) a pause is asked
      // again next time (a cheap refusal); only a real refusal of the engine leaves it out for this job
      else if (e instanceof Blocked || (e.status && REFUSED.includes(e.status))) { if (!e.paused) state.blocked.add(eng.id); if (!e.paused && !eng.api) tellBlocked(eng.id, e.consent ? 'consent' : ''); engines.push({ id: eng.id, state: 'blocked', why: e.consent ? 'consent' : e.status === 429 || e.status === 999 ? 'ratelimit' : e.paused ? 'paused' : 'refused', error: e.consent ? 'σελίδα συγκατάθεσης cookies' : e.status ? 'HTTP ' + e.status : '' }); }
      else engines.push({ id: eng.id, state: 'error', kind: e.parser ? 'parser' : e.network || /άργησε|σύνδεση|δεν βρέθηκε το/i.test(String(e.message)) ? 'network' : e.status ? 'http' : 'other', error: String(e.message || e).slice(0, 120) });
      if (state.signal && state.signal.aborted) throw Object.assign(new Error('Σταμάτησε.'), { cancelled: true });
    }
  }));
  // (25/12) also when every search engine rests by the supervisor's word («paused»): nothing was asked, so nothing is
  // «not found» — the product waits for an engine. (Before: an empty list, and the product was written as researched.)
  // (25/12, B224) …and when SearXNG only rests for some minutes while what the others said was useless or an error (Bing beside
  //  the point, Yahoo 500): the product waits for it — before, three such searches wrote it «απέτυχε» for 6 hours and more
  const soon = engines.some((x) => x.id === 'searxng' && (x.why === 'inner' || x.why === 'paused' || x.state === 'paused'));
  const real = all.filter((e) => !e.compare), out1 = (e) => (soon && engines.some((x) => x.id === e.id && x.state !== 'ok')) || state.blocked.has(e.id) || engines.some((x) => x.id === e.id && (x.state === 'paused' || x.state === 'blocked' || x.state === 'quota' || x.why === 'inner'));
  if (!any && real.length && real.every(out1)) throw Object.assign(new Blocked('all'), { engines });
  // the two lists interleaved by rank: the best of each engine first
  out.sort((a, b) => a.rank - b.rank);
  // (1/12 audit: the query was dropped — two products of an OpenCart shop became one — and http/https, www were not)
  // one page = one key; the engines that brought it are all kept (what each engine contributes can be measured)
  const first = new Map();
  const list = out.filter((x) => { const k = U.urlKey(x.url); const f = first.get(k); if (f) { if (x.engine && !f.engines.includes(x.engine)) f.engines.push(x.engine); return false; } x.engines = x.engine ? [x.engine] : []; first.set(k, x); seen.add(k); return true; });
  list.engines = engines;
  return list;
}
async function search(q, state) {
  for (const eng of ENGINES) {
    if (state.blocked.has(eng.id) || eng.wideOnly) continue;
    await paced(eng, state);
    try {
      const r = await http.get(eng.url(q), { retries: 0, timeout: 20000, signal: state.signal });
      if (r.status === 202 || consentPage(r.url, r.text, eng)) throw new Blocked(eng.name);
      const res = eng.parse(r.text);
      state.used.add(eng.name);
      return res;
    } catch (e) {
      if (e instanceof Blocked || (e.status && REFUSED.includes(e.status))) { state.blocked.add(eng.id); continue; }
      throw e;
    }
  }
  throw new Blocked('all');
}

// the third search only runs when the first two found nothing convincing
function queriesFor(brand) {
  return [`"${brand}" αντιπρόσωπος Ελλάδα`, `${brand} distributor Greece`, `"${brand}" εισαγωγέας χονδρική`];
}

// ---------- scoring ----------
function brandInDomain(host, brand) {
  const b = U.slugify(brand).replace(/-/g, '');
  return b.length >= 3 && host.replace(/[.-]/g, '').includes(b);
}
// (10/12) the brand's own site: the registry's, or an address that IS the brand (not «brand + shop»: miltec-shop.gr)
function makerSite(host, brand) {
  try { const OS = require('./officialsite'); return OS.isOfficial(host, brand) || (!/\.gr$/.test(host) && OS.looksOfficial(host, OS.keysOf(brand))); } catch (_) { return brandInDomain(host, brand) && !/\.gr$/.test(host); }
}
function score(brand, hits, comps) {
  const byHost = new Map();
  for (const h of hits) {
    let host;
    try { host = new URL(h.url).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { continue; }
    if (!/^https?:/.test(h.url) || OWN.test(host) || NEVER.test(host)) continue;
    const e = byHost.get(host) || { host, url: new URL(h.url).origin, title: h.title, snippet: h.snippet, pages: [], queries: new Set(), score: 0, why: [] };
    e.pages.push({ url: h.url, title: h.title, snippet: h.snippet });
    e.queries.add(h.q);
    e.bestRank = Math.min(e.bestRank == null ? 99 : e.bestRank, h.rank);
    byHost.set(host, e);
  }
  const out = [];
  for (const e of byHost.values()) {
    const text = U.foldKey(e.pages.map((p) => p.title + ' ' + p.snippet).join(' '));
    const textN = text.replace(/[^A-Z0-9Α-Ω]/g, '');
    const gr = /\.gr$/.test(e.host) || /[Α-Ω]{3}/.test(U.stripTonos(e.pages.map((p) => p.title + ' ' + p.snippet).join(' ')).toUpperCase().replace(/[A-Z]/g, ''));
    let s = 0;
    const why = [];
    s += Math.max(0, 3 - e.bestRank / 3);
    if (e.queries.size > 1) { s += 2 * (e.queries.size - 1); why.push(`βγήκε σε ${e.queries.size} αναζητήσεις`); }
    const dist = DIST.test(text);
    if (dist) { s += 4; why.push('γράφει αντιπρόσωπος / εισαγωγέας / διανομέας'); }
    if (textN.includes(nk(brand))) { s += 2; why.push('αναφέρει τη μάρκα'); }
    if (gr) { s += 2; why.push('ελληνικό site'); }
    let kind = 'distributor';
    const comp = comps.find((c) => c.host === e.host);
    if (comp) { kind = 'competitor'; s -= 3; why.push(`είναι ανταγωνιστής (${comp.name}) — μπορεί να είναι και εισαγωγέας`); }
    else if (makerSite(e.host, brand)) { kind = 'maker'; why.push('το site της ίδιας της μάρκας: ρώτα τους ποιος είναι ο αντιπρόσωπος στην Ελλάδα'); }
    else if (brandInDomain(e.host, brand)) { s += 2; why.push('ελληνικό site με το όνομα της μάρκας'); }
    if (SHOPISH.test(text) && !DIST.test(text)) { s -= 1; }
    out.push({ host: e.host, url: e.url, title: e.title, snippet: e.snippet, pages: e.pages.slice(0, 3), score: Math.round(s * 10) / 10, why, kind, gr, dist });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Open the best sites: contact details, B2B, and whether their catalog really has the brand. */
async function verify(brand, cand) {
  const info = require('./supplierinfo');
  const r = await Promise.race([info.lookup(cand.url), U.sleep(60000).then(() => { throw new Error('άργησε'); })]);
  const B = nk(brand);
  const all = [...(r.brands.common || []), ...(r.brands.other || [])];
  const has = all.find((b) => nk(b.name) === B);
  const sg = r.suggestions || {};
  cand.info = {
    name: sg.name ? sg.name.value : '', email: sg.email ? sg.email.value : '', phone: sg.phone ? sg.phone.value : (sg.mobile ? sg.mobile.value : ''), address: sg.address ? sg.address.value : '', vat: sg.vat ? sg.vat.value : '',
    platform: r.platform && r.platform.kind, b2b: (r.b2b || []).length > 0, feeds: (r.feeds || []).length, commonBrands: (r.brands.common || []).length, brandCount: all.length, hasBrand: has ? has.count || true : false,
  };
  if (has) { cand.score += 6; cand.why.unshift('έχει τη μάρκα στον κατάλογό του' + (has.count ? ` (${has.count} προϊόντα)` : '')); }
  if (cand.info.b2b) { cand.score += 2; cand.why.push('έχει B2B για επαγγελματίες'); }
  if (cand.info.commonBrands >= 3) { cand.score += 1; cand.why.push(`έχει και ${cand.info.commonBrands} μάρκες που πουλάμε`); }
  if (cand.info.vat) cand.score += 0.5;
  cand.verified = true;
}
// a real lead: a distributor-like site that says so, or whose catalog has the brand
function useful(c) { return c.kind === 'distributor' && (c.dist || (c.info && c.info.hasBrand)) && c.score >= 6; }
function confidence(c) {
  if (c.kind !== 'distributor') return 'low';
  if ((c.info && c.info.hasBrand && c.score >= 12) || c.score >= 15) return 'high';
  return useful(c) && c.score >= 8 ? 'medium' : 'low';
}

/**
 * Search for suppliers. opts: { brands: [keys] (only these), limit }.
 * Stops politely if the search engines block, and continues from there next time.
 */
async function run(job, opts) {
  const o = Object.assign({ limit: 30 }, opts || {});
  const d = data();
  const market = require('./market');
  const comps = market.competitors().map((c) => ({ host: U.hostOf(c.url).replace(/^www\./, ''), name: c.name }));
  const all = targets();
  const monthAgo = Date.now() - 30 * 864e5;
  let todo = all.filter((t) => {
    const b = d.brands[t.key];
    if (o.brands) return o.brands.includes(t.key);
    if (!b) return true;
    if (b.status === 'dismissed' || b.status === 'approved') return false;
    // by itself (o.auto): only what is new, or found nothing long ago — see autoTodo()
    if (o.auto) return b.status === 'nothing' && (!b.searchedAt || new Date(b.searchedAt).getTime() < Date.now() - 90 * 864e5);
    return !b.searchedAt || new Date(b.searchedAt).getTime() < monthAgo;
  });
  todo = todo.slice(0, o.limit);
  // (11/12 «αντιπρόσωποι δεν δουλεύουν») the same engines as the research of products — SearXNG of the PC, the user's
  //  search APIs, Bing, Yahoo, DuckDuckGo, each at its own pace (searchWide). It asked DuckDuckGo → Bing alone before,
  //  and a DuckDuckGo that did not connect lost the whole question (Bing never asked): every brand «nothing», for a month.
  const state = { blocked: new Set(), used: new Set(), signal: job && job.signal };
  try { state.apis = require('./searchkeys').config(); } catch (_) { /* none */ }
  const ask = o.search || ((q) => searchWide(q, state));
  let done = 0, found = 0;
  d.blocked = null;
  for (const t of todo) {
    // the mass search steps aside while a person's own search (one brand, now) is running: the search engines allow
    // only so many questions, and the person is waiting
    if (o.yieldTo && require('./jobs').busy(o.yieldTo)) { if (job) job.progress(done, todo.length, 'Περιμένει: προηγείται η αναζήτηση που ζήτησες…'); await require('./jobs').whileBusy(o.yieldTo, () => !!(job && job.cancelled())); }
    if (job && job.cancelled()) break;
    if (job) job.progress(done, todo.length, `Αναζήτηση αντιπροσώπου: ${t.brand}`);
    const hits = [];
    let stop = false, answered = 0;
    const qs = queriesFor(t.brand);
    for (let qi = 0; qi < qs.length; qi++) {
      const q = qs[qi];
      if (qi === 2 && score(t.brand, hits, comps).some((c) => c.kind === 'distributor' && c.score >= 7)) break;
      try {
        const res = await ask(q);
        // an answer = at least one engine said «here are the results» (even none); errors / pauses are no answer
        if (!res.engines || res.engines.some((e) => e.state === 'ok')) answered++;
        // (searchWide keeps each result's place in its own engine's list: that is the rank)
        res.slice(0, 15).forEach((r, i) => hits.push(Object.assign({}, r, { q, rank: (Number.isFinite(r.rank) ? r.rank : i) + 1 })));
      } catch (e) {
        if (e instanceof Blocked || e.cancelled) { stop = !e.cancelled; break; }
        if (job) job.log(`${t.brand}: ${e.message}`);
      }
      if (job && job.cancelled()) break;
    }
    if (job && job.cancelled()) break;
    // no engine answered any question of this brand: nothing was learned — not «nothing found» for a month (stop here,
    // the next run continues from this brand)
    if (!stop && !answered) {
      stop = true;
      d.blocked = { at: U.nowIso(), msg: 'Καμία μηχανή αναζήτησης δεν απάντησε (δίκτυο ή παύση των μηχανών). Θα συνεχίσει αυτόματα σε επόμενη εκτέλεση.' };
    }
    if (stop) {
      d.blocked = d.blocked || { at: U.nowIso(), msg: 'Οι μηχανές αναζήτησης ζήτησαν να σταματήσουμε για λίγο (πολλές αναζητήσεις). Θα συνεχίσει αυτόματα σε επόμενη εκτέλεση.' };
      if (job) job.log(d.blocked.msg);
      break;
    }
    const rejected = new Set([...(d.rejected[t.key] || []), ...d.never]);
    let cands = score(t.brand, hits, comps).filter((c) => !rejected.has(c.host));
    // open the 3 best (not the maker's or competitors') to check them
    // (11/12, «πιο γρήγορα») the three sites are three different companies: opened at the same time, each at its own
    //  polite pace (it was one after the other — up to 3 × 60″ per brand)
    await Promise.all(cands.filter((x) => x.kind === 'distributor' && x.score >= 3).slice(0, 3).map(async (c) => {
      if (job && job.cancelled()) return;
      try { await verify(t.brand, c); } catch (e) {
        if (e.network && /Δεν βρέθηκε|αρνήθηκε/.test(e.message)) c.dead = true; // the site does not exist any more
        else { c.score -= 2; c.why.push('δεν άνοιξε: ' + e.message); }
      }
    }));
    cands = cands.filter((c) => !c.dead).sort((a, b) => b.score - a.score).slice(0, 6).map((c) => Object.assign(c, { confidence: confidence(c) }));
    const prev = d.brands[t.key] || {};
    const good = cands.filter(useful);
    const maker = cands.find((c) => c.kind === 'maker');
    d.brands[t.key] = { key: t.key, brand: t.brand, reason: t.reason, stats: t.stats, status: good.length ? 'found' : 'nothing', maker: maker ? maker.url : '', candidates: cands, searchedAt: U.nowIso(), firstAt: prev.firstAt || U.nowIso() };
    if (good.length) found++;
    done++;
    save(d);
    if (job) job.log(`${t.brand}: ${good.length ? good.length + ' προτάσεις (καλύτερη: ' + good[0].host + ')' : maker ? 'μόνο το site του κατασκευαστή' : 'δεν βρέθηκε κάτι σίγουρο'}`);
  }
  if (!d.blocked) d.lastRun = U.nowIso(); // when blocked, it tries again in a few hours (weeklyDue)
  d.lastEngines = [...state.used];
  save(d);
  return { searched: done, found, remaining: Math.max(0, all.filter((t) => !d.brands[t.key]).length), blocked: d.blocked };
}

/**
 * Is the automatic search worth running now? Only when there is something new to look for: a brand that was never
 * searched (a new brand in the shop or at the competitors), or one where nothing was found three months ago.
 * Brands with proposals waiting for an answer are not searched again by themselves (the answer is the person's);
 * any brand can be searched at once, on request. So the weekly run costs nothing when the catalog has not changed.
 */
function autoTodo() {
  const d = data();
  const old = Date.now() - 90 * 864e5;
  return targets().filter((t) => {
    const b = d.brands[t.key];
    if (!b) return true;
    return b.status === 'nothing' && (!b.searchedAt || new Date(b.searchedAt).getTime() < old);
  });
}
// (once a month: suppliers seldom change; a search for one brand can be run at any time from Αντιπρόσωποι)
function weeklyDue() {
  const d = data();
  if (d.blocked) { if (Date.now() - new Date(d.blocked.at).getTime() <= 6 * 36e5) return false; }
  else if (d.lastRun && Date.now() - new Date(d.lastRun).getTime() <= 30 * 864e5) return false;
  return autoTodo().length > 0;
}

function view() {
  const d = data();
  const t = targets();
  const tk = new Map(t.map((x) => [x.key, x]));
  // (11/12) a brand that got a supplier by hand since its search («Τον ξέρω ήδη», Νέος αντιπρόσωπος) is no question any more
  const rows = Object.values(d.brands).map((b) => Object.assign({}, b, { stats: (tk.get(b.key) || b).stats, stillTarget: tk.has(b.key) }))
    .filter((b) => b.stillTarget || b.status === 'approved' || b.status === 'dismissed');
  rows.sort((a, b) => ({ found: 0, nothing: 1, approved: 2, dismissed: 3 }[a.status] - { found: 0, nothing: 1, approved: 2, dismissed: 3 }[b.status]) || ((b.candidates[0] || {}).score || 0) - ((a.candidates[0] || {}).score || 0));
  return {
    rows,
    waiting: t.filter((x) => !d.brands[x.key]).map((x) => ({ key: x.key, brand: x.brand, reason: x.reason, stats: x.stats })),
    counts: { unsupplied: t.filter((x) => x.reason === 'unsupplied').length, opportunity: t.filter((x) => x.reason === 'opportunity').length, found: rows.filter((r) => r.status === 'found').length },
    lastRun: d.lastRun, blocked: d.blocked,
  };
}

/** Approve a candidate: creates the supplier (with the brand) and returns it, to be checked in the form. */
function approve(key, host) {
  const d = data();
  const b = d.brands[key];
  if (!b) throw new Error('Δεν βρέθηκε η πρόταση.');
  const c = b.candidates.find((x) => x.host === host);
  if (!c) throw new Error('Δεν βρέθηκε η πρόταση.');
  const suppliers = require('./suppliers');
  const existing = suppliers.list().find((s) => U.hostOf(U.normUrl(s.website) || '').replace(/^www\./, '') === host);
  let r;
  if (existing) {
    const brands = [...new Set([...(existing.brands || []), b.brand])];
    r = suppliers.save(Object.assign({}, existing, { brands }));
  } else {
    const i = c.info || {};
    const name = i.name || host.replace(/\.(gr|com|eu|net)$/, '').replace(/^\w/, (x) => x.toUpperCase());
    r = suppliers.save({ name, website: c.url, email: i.email || '', phone: i.phone || '', address: i.address || '', vat: i.vat || '', brands: [b.brand], notes: `Βρέθηκε αυτόματα (${U.nowIso().slice(0, 10)}): ${c.why.join(', ')}.` });
  }
  b.status = 'approved'; b.approved = { host, supplierId: r.supplier.id, at: U.nowIso() };
  save(d);
  return Object.assign(r, { existing: !!existing });
}
function reject(key, host, never) {
  const d = data();
  if (never) { if (!d.never.includes(host)) d.never.push(host); }
  else d.rejected[key] = [...new Set([...(d.rejected[key] || []), host])];
  const b = d.brands[key];
  if (b) {
    b.candidates = b.candidates.filter((c) => c.host !== host);
    if (!b.candidates.some(useful)) b.status = 'nothing';
  }
  if (never) for (const x of Object.values(d.brands)) x.candidates = x.candidates.filter((c) => c.host !== host);
  save(d);
  return { ok: true };
}
/** Not interested in this brand (it will not be searched again); undo with restore. */
function dismiss(key, undo) {
  const d = data();
  const b = d.brands[key] || (() => { const t = targets().find((x) => x.key === key); if (!t) throw new Error('Δεν βρέθηκε η μάρκα.'); return (d.brands[key] = { key, brand: t.brand, reason: t.reason, stats: t.stats, candidates: [], searchedAt: null }); })();
  b.status = undo ? (b.candidates.some(useful) ? 'found' : 'nothing') : 'dismissed';
  if (undo) b.searchedAt = null;
  save(d);
  return { ok: true };
}

module.exports = { onTopic, junkAnswer, learnUse, suspect, proven, healthView, COMPARE, parseCompare, sxView, sxLearn, sxEnginesParam, sxReset: () => { sx.stat = {}; sx.probeAt = 0; sx.probing = false; }, resetEngineErrors: () => { for (const o of [serverErrs, downUntil, downDay, health, useless]) for (const k of Object.keys(o)) delete o[k]; innerRest = PERF.restMeter(); for (const k of Object.keys(restsTo)) delete restsTo[k]; }, opensIn, qget, qreset, QCACHE_MS, downUntil, consentPage, REFUSED, askPermit, apiEngines, MARKETPLACE, parseYahoo, count, targets, run, view, approve, reject, dismiss, weeklyDue, parseDdg, parseBing, score, queriesFor, search, searchWide, NEVER, Blocked };
