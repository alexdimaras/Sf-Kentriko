'use strict';
const store = require('./store');

const DEFAULTS = {
  sites: {
    sf: { name: 'SpecialForces', url: 'https://specialforces.gr', role: 'Όλα τα προϊόντα (μαζί με όπλα)' },
    st: { name: 'Στρατιωτικά Είδη', url: 'https://stratiotikaeidi.gr', role: 'Μόνο ρούχα και εξοπλισμός (διαφημίσεις)' },
  },
  master: 'sf', // which site's price is the reference when the two differ
  // (14/12, the owner on the card: «Ναι, ανοιχτό από προεπιλογή») «Αυτόματα, συνεχώς»: computers in full while open, the
  //  AI batch after batch, research of what is still missing — one click in the Κέντρο AI turns it off
  aiAuto: true,
  vat: 24,
  rounding: '90',
  strategy: 'median_minus',
  percent: 3,
  floorMargin: 25,
  // the price changes only when at least this many shops (in stock, not suspect) agree
  minShops: 2,
  // (14/12) at most this many «featured» products per site (with the ones the shop has already), proposed from the market
  featuredMax: 12,
  // sizes / colours of a product: 'suffix' = each its own code — ONLY a real one, from sources (the supplier's code of
  // that size, or the same code shown by two independent shops for that very size / colour); never made from ours
  // (no K13079-SAND, no P-B-10-XL: the owner's test plan of 19/11/2026); 'same' = no codes for sizes / colours at all.
  variantSku: 'suffix',
  skuPolicy: 0,
  // a competitor price this many % under the others (or under the supplier's retail price) is suspect: old stock, mistake
  suspectPct: 30,
  marketGreekOnly: true,
  competitorGap: 900, // ms between requests to the same competitor
  sitemapPages: 300, // shops read through their site map: how many product pages may be opened per shop in one run
  syncVariations: true,
  autoSyncHours: 12,
  descMinChars: 150,
  longTitle: 110,
  // Competitor research: every day automatically, the first time the program is open that day
  // (marketHour: not before this hour; 0 = as soon as it opens).
  marketAuto: true,
  // (30/11) the program on the shop's PC updates itself at a quiet moment (lib/localapp.js autoPlan)
  localAutoUpdate: true,
  supplierFindAuto: true,
  marketHour: 0,
  // What may be advertised on the ads site: null = the built-in rules from the Google/Meta policies (adrules.js).
  adRules: null,
  newProduct: {
    status: 'draft', // draft | publish
    footer: 'Διαθέσιμο στα καταστήματά μας στον Πειραιά και online, με αποστολή σε όλη την Ελλάδα.',
    titleTag: 'h2',
  },
  seo: { sf: 'auto', st: 'auto' }, // auto | none | yoast | rankmath
  attributes: { sf: { brand: '', size: '', color: '' }, st: { brand: '', size: '', color: '' } },
  localAI: { enabled: false, url: 'http://127.0.0.1:11434', model: '', research: true,
    // (30/11) a model per role (lib/aimodels.js) — empty = the program picks from what is installed; vision: the AI's
    // eyes on the proposed photos when the computer may use its AI
    models: { fast: '', strong: '', vision: '' }, vision: true },
  // The research on the internet (lib/codefind.js): how far it goes for one product. «auto» (by itself, for everything)
  // stops when what is missing is confirmed by `minShops` shops after at least `minQueries` searches; «full» (the
  // button «Πλήρης έρευνα Internet») runs the whole plan. Limits protect the engines, the shops, memory and processor.
  webResearch: {
    maxQueries: 12, pagesPerQuery: 8, perHost: 4, maxPages: 60, minQueries: 4, minShops: 4,
    fullQueries: 20, fullPages: 120,
    minImages: 3,            // fewer photos than this: photos are looked for
    approveNewShops: true,   // a price from a shop that is not a competitor counts only after a yes for that shop
    // (10/12) the brand's official site (registry): 'sure' = its code / EAN / photos of the SAME product are sure alone, as
    // the supplier's · 'shop' = one more independent shop. Its price never counts as a market price.
    officialTrust: 'sure',
    apis: { searxng: false, brave: false, google: false }, // optional search APIs (keys kept apart, encrypted)
  },
  firstRunDone: false,
};

function merge(def, val) {
  if (Array.isArray(def) || typeof def !== 'object' || def === null) return val === undefined ? def : val;
  const out = {};
  for (const k of Object.keys(def)) out[k] = merge(def[k], val ? val[k] : undefined);
  if (val && typeof val === 'object') for (const k of Object.keys(val)) if (!(k in out)) out[k] = val[k];
  return out;
}

/**
 * The settings. A decision of the owner reaches settings saved before it WITHOUT writing anything at the start (a write
 * there could come before the data is brought back from the database / GitHub and replace it): it is applied when they
 * are read, and kept with the next save. (skuPolicy 2, 18/11/2026: a distinct code per size / colour, as Google asks.)
 */
function all() {
  const stored = store.read('settings', {}) || {};
  const m = merge(DEFAULTS, stored);
  if ((Number(stored.skuPolicy) || 0) < 2) { m.variantSku = 'suffix'; m.skuPolicy = 2; }
  return m;
}
function save(patch) {
  const cur = all();
  const next = merge(cur, patch || {});
  // basic validation
  next.vat = clampNum(next.vat, 0, 40, 24);
  { const m = (next.localAI && next.localAI.models) || {}; const nm = (v) => String(v || '').trim().replace(/[^\w.:\/-]/g, '').slice(0, 80); next.localAI.models = { fast: nm(m.fast), strong: nm(m.strong), vision: nm(m.vision) }; next.localAI.vision = next.localAI.vision !== false; }
  next.percent = clampNum(next.percent, 0, 50, 3);
  next.floorMargin = clampNum(next.floorMargin, 0, 300, 25);
  next.minShops = Math.round(clampNum(next.minShops, 2, 5, 2)); // one shop alone never moves a price (only shown)
  next.featuredMax = Math.round(clampNum(next.featuredMax, 0, 60, 12)); // 0 = no proposals of «featured»
  next.suspectPct = clampNum(next.suspectPct, 10, 60, 30);
  next.competitorGap = clampNum(next.competitorGap, 200, 10000, 900);
  next.sitemapPages = clampNum(next.sitemapPages, 20, 3000, 300);
  next.autoSyncHours = clampNum(next.autoSyncHours, 0, 720, 12);
  next.descMinChars = clampNum(next.descMinChars, 0, 5000, 150);
  next.marketHour = clampNum(next.marketHour, 0, 23, 0);
  next.marketAuto = !!next.marketAuto;
  next.supplierFindAuto = next.supplierFindAuto !== false;
  next.variantSku = next.variantSku === 'same' ? 'same' : 'suffix';
  next.skuPolicy = 2;
  const wr = next.webResearch;
  wr.maxQueries = Math.round(clampNum(wr.maxQueries, 2, 30, 12)); wr.pagesPerQuery = Math.round(clampNum(wr.pagesPerQuery, 2, 20, 8));
  wr.perHost = Math.round(clampNum(wr.perHost, 1, 10, 4)); wr.maxPages = Math.round(clampNum(wr.maxPages, 5, 200, 60));
  wr.minQueries = Math.round(clampNum(wr.minQueries, 1, wr.maxQueries, 4)); wr.minShops = Math.round(clampNum(wr.minShops, 1, 10, 4));
  wr.fullQueries = Math.round(clampNum(wr.fullQueries, wr.maxQueries, 40, 20)); wr.fullPages = Math.round(clampNum(wr.fullPages, wr.maxPages, 300, 120));
  wr.minImages = Math.round(clampNum(wr.minImages, 1, 8, 3)); wr.approveNewShops = wr.approveNewShops !== false; wr.officialTrust = wr.officialTrust === 'shop' ? 'shop' : 'sure';
  if (!['90', '99', '00', 'none'].includes(String(next.rounding))) next.rounding = '90';
  if (!['median_minus', 'median', 'min', 'min_minus'].includes(next.strategy)) next.strategy = 'median_minus';
  store.write('settings', next);
  return next;
}
function clampNum(v, lo, hi, d) { const n = Number(v); return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; }

function lines(s) { return String(s || '').split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean); }

const STRATEGIES = {
  median_minus: 'Λίγο κάτω από τη μέση τιμή αγοράς (−X%)',
  median: 'Ίδια με τη μέση τιμή αγοράς',
  min: 'Ίδια με το φθηνότερο κατάστημα',
  min_minus: 'Κάτω από το φθηνότερο κατάστημα (−X%)',
};

module.exports = { all, save, lines, DEFAULTS, STRATEGIES };
