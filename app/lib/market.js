'use strict';
// Free competitor price research for EVERY product.
//  1. The whole public catalog of each competitor shop is kept on this PC (lib/compcat.js), refreshed daily.
//  2. Each of our products is matched locally against those catalogs: brand + model words + codes,
//     with guards against look-alikes (PRO/MAX/II versions, shirt vs pants, women's, very different price).
//  3. Only "same product" matches set the suggested price; "similar" ones wait for a yes/no from the user,
//     and every answer is remembered for the next run.
const store = require('./store');
const settings = require('./settings');
const http = require('./http');
const compcat = require('./compcat');
const U = require('./util');

// Greek shops that sell the same kind of products (military/tactical gear, hunting, airguns), found by web search.
// Each one is checked by the program: the ones with a public catalog (WooCommerce/Shopify) are read automatically.
const SEED = [
  'tactical-corner.gr', 'army-market.gr', 'oyk-shop.gr', 'allaboutarmy.gr', 'amerikaniki-agora.gr', 'tacticalshop.gr', 'tacticalextreme.gr',
  'kopelakis.gr', 'no80511.gr', 'hellenic-arms.gr', 'sergeant.gr', 'hardgearhellas.gr', 'armyland.gr', 'armyaction.gr', 'polimprizo.gr', 'ergo-rocket.gr', 'espithas.gr',
  'diamanco.gr', 'gkioulekas.com.gr', 'airguncenter.gr', 'airgunshop.gr', 'kkeses.com', 'vasadis.shop', 'all4hobby.gr',
];
const SEED_VERSION = 3; // 3: shops that could not be read are checked once more (they may be readable through their site map)

// ---------- Competitors ----------
function competitors() {
  let c = store.read('competitors', null);
  const meta = store.read('competitors-meta', { seed: c ? 1 : 0 });
  if (!c || (meta.seed || 0) < SEED_VERSION) {
    c = c || [];
    const have = new Set(c.map((x) => U.hostOf(x.url).replace(/^www\./, '')));
    // shops marked «only by hand» before the site-map reader existed are looked at again at the next research
    if ((meta.seed || 0) < 3) for (const x of c) if (x.kind === 'manual' && !/Cloudflare/.test(x.status || '')) { x.kind = 'auto'; x.status = 'Θα ελεγχθεί ξανά στην επόμενη έρευνα'; }
    for (const d of SEED) if (!have.has(d)) c.push({ id: U.uid('c'), name: d.replace(/\.(gr|com|shop)$/, '').replace(/\.com$/, ''), url: 'https://' + d, kind: 'auto', enabled: true, searchUrl: '', status: '', checkedAt: null });
    store.write('competitors', c);
    store.write('competitors-meta', { seed: SEED_VERSION });
  }
  return c;
}
function competitorsView() {
  return competitors().map((c) => Object.assign({}, c, { catalog: compcat.info(c.id) }));
}
function saveCompetitor(input) {
  const all = competitors();
  const url = U.normUrl(input.url);
  if (!url) throw new Error('Δώσε τη διεύθυνση του καταστήματος.');
  const own = ['sf', 'st'].map((s) => U.hostOf(settings.all().sites[s].url));
  if (own.includes(U.hostOf(url))) throw new Error('Αυτό είναι δικό σας site.');
  let c = input.id ? all.find((x) => x.id === input.id) : null;
  if (!c && all.some((x) => U.hostOf(x.url) === U.hostOf(url))) throw new Error('Υπάρχει ήδη στη λίστα.');
  if (!c) { c = { id: U.uid('c'), kind: 'auto', status: '', checkedAt: null }; all.push(c); }
  const hostChanged = c.url && U.hostOf(url) !== U.hostOf(c.url);
  Object.assign(c, { name: U.collapse(input.name || U.hostOf(url)), url, enabled: input.enabled !== false, searchUrl: String(input.searchUrl || '').trim() });
  if (hostChanged) { c.kind = 'auto'; compcat.remove(c.id); }
  if (input.kind) c.kind = input.kind;
  store.write('competitors', all);
  return c;
}
/** Many at once (the shops the internet research suggests): { url, name }[] → { added: [competitor], skipped: [{ url, why }] } */
function addCompetitors(list) {
  const added = [], skipped = [];
  for (const x of (list || []).slice(0, 50)) {
    try { added.push(saveCompetitor({ url: x.url, name: x.name })); } catch (e) { skipped.push({ url: x.url, why: e.message }); }
  }
  return { added, skipped };
}
function removeCompetitor(id) { store.write('competitors', competitors().filter((c) => c.id !== id)); compcat.remove(id); }

/** Find out how we can read a competitor: WooCommerce Store API, Shopify, or only manual. */
async function detect(c) {
  try {
    const r = await http.getJson(`${c.url}/wp-json/wc/store/v1/products?per_page=1`, { retries: 0, timeout: 15000 });
    if (Array.isArray(r.json)) return { kind: 'woo', status: 'Αυτόματα (WooCommerce) · ' + (parseInt(r.headers.get('x-wp-total') || '0', 10) || '?') + ' προϊόντα' };
  } catch (e) { if (/Cloudflare/.test(e.message)) return { kind: 'manual', status: 'Μπλοκάρει την αυτόματη ανάγνωση (Cloudflare) — μόνο χειροκίνητα' }; }
  try {
    const r = await http.getJson(`${c.url}/products.json?limit=1`, { retries: 0, timeout: 15000 });
    if (r.json && Array.isArray(r.json.products)) return { kind: 'shopify', status: 'Αυτόματα (Shopify)' };
  } catch (_) { /* not shopify */ }
  // neither: most shops still publish a site map and the standard product data on each page (see lib/sitemapcat.js)
  try {
    const r = await require('./sitemapcat').probe(c, {});
    if (r.ok) return { kind: 'sitemap', sitemaps: r.sitemaps, status: 'Αυτόματα, σταδιακά (χάρτης του site): διαβάζονται οι σελίδες που μοιάζουν με δικά μας προϊόντα' };
  } catch (e) { if (/Cloudflare/.test(e.message)) return { kind: 'manual', status: 'Μπλοκάρει την αυτόματη ανάγνωση (Cloudflare) — μόνο χειροκίνητα' }; }
  return { kind: 'manual', status: 'Δεν έχει δημόσιο κατάλογο — μόνο χειροκίνητα (άνοιγμα αναζήτησης)' };
}
async function detectAll(job, only) {
  const all = competitors();
  const list = only ? all.filter(only) : all;
  let i = 0;
  await http.pool(list, 4, async (c) => {
    const d = await detect(c);
    Object.assign(c, d, { checkedAt: U.nowIso() });
    job && job.progress(++i, list.length, c.name + ': ' + d.status);
  });
  store.write('competitors', all);
  return all;
}
function searchUrlFor(c, q) {
  const tpl = c.searchUrl || (c.kind === 'shopify' ? '{url}/search?q={q}' : '{url}/?s={q}&post_type=product');
  return tpl.replace('{url}', c.url).replace('{q}', encodeURIComponent(q));
}

// ---------- Words of a product name ----------
const COLORS = new Set(['BLACK', 'WHITE', 'GREY', 'GRAY', 'NAVY', 'BLUE', 'RED', 'BROWN', 'GREEN', 'OLIVE', 'KHAKI', 'BEIGE', 'SAND', 'TAN', 'COYOTE', 'ORANGE', 'YELLOW', 'MULTICAM', 'WOODLAND', 'CAMO', 'FLECKTARN', 'ATACS', 'ACU', 'UCP', 'MARPAT', 'OD', 'FOLIAGE', 'MOSS', 'RAL', 'CLEAR', 'SMOKE', 'ROSE', 'BRONZE', 'CHAMPAGNE', 'COPPER', 'TITANIUMGREY', 'PINK', 'PURPLE', 'SILVER', 'GOLD', 'CHARCOAL', 'STONE', 'DESERT', 'URBAN', 'DIGITAL', 'NIGHT', 'ARID', 'TROPIC', 'ALPINE', 'MC', 'BLK', 'GRN', 'WHT', 'NAVYBLUE', 'DARKBLUE', 'LIGHTBLUE', 'DARKGREY', 'LIGHTGREY']);
const SIZES = new Set(['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '2XL', '3XL', '4XL', '5XL', 'XXS', 'ONE', 'SIZE', 'ONESIZE']);
// Materials and general words: they exist in many products, so they never prove "same model" on their own.
const WEAK = new Set(['CORDURA', 'NYLON', 'LEATHER', 'COTTON', 'POLYESTER', 'RIPSTOP', 'MOLLE', 'VELCRO', 'CANVAS', 'NEOPRENE', 'KEVLAR', 'TPU', 'ABS', 'ALUMINUM', 'ALUMINIUM', 'STEEL', 'RUBBER', 'SILICONE', 'PVC', 'EVA', 'G10', 'UNIVERSAL', 'UTILITY', 'MULTI', 'ADJUSTABLE', 'BASIC', 'CLASSIC', 'STANDARD', 'QUICK', 'DRY', 'QUICKDRY', 'FIELD', 'DUTY', 'HEAVY', 'LIGHT', 'LIGHTWEIGHT', 'SPORT', 'PREMIUM', 'HD', 'TACTICAL', 'COMBAT', 'SHOOTING', 'HUNTING', 'OPERATOR', 'ASSAULT', 'PATROL', 'RANGER', 'SPECIAL', 'FORCES', 'SECURITY', 'TRAINING']);
// Words that say what the product is or describe it: they must not decide the "same model" question.
const FILLER = new Set(['TACTICAL', 'NEW', 'ORIGINAL', 'MEN', 'MENS', 'UNISEX', 'WITH', 'AND', 'FOR', 'THE', 'OF', 'IN', 'SET', 'KIT', 'LUMENS', 'LUMEN', 'EDITION', 'SERIES', 'STYLE', 'TYPE', 'MODEL', 'MOD', 'ARMY', 'MILITARY', 'POLICE', 'OUTDOOR', 'OUTDOORS', 'GEAR', 'COLOR', 'COLOUR', 'BY', 'TO', 'A', 'W', 'WATERPROOF', 'LED', 'PCS', 'PC',
  'PANTS', 'PANT', 'TROUSERS', 'TROUSER', 'SHORTS', 'SHIRT', 'TSHIRT', 'TEE', 'POLO', 'JACKET', 'PARKA', 'SOFTSHELL', 'FLEECE', 'HOODIE', 'SWEATSHIRT', 'VEST', 'BOOT', 'BOOTS', 'SHOES', 'SHOE', 'CAP', 'HAT', 'BERET', 'BEANIE', 'GLOVES', 'GLOVE', 'POUCH', 'HOLSTER', 'CASE', 'BELT', 'BACKPACK', 'RUCKSACK', 'BAG', 'FLASHLIGHT', 'TORCH', 'HEADLAMP', 'KNIFE', 'SOCKS', 'SCOPE', 'RIFLESCOPE', 'BINOCULAR', 'BINOCULARS', 'WATCH', 'SUNGLASSES', 'GLASSES', 'PATCH',
  // (10/12 audit: «Holosun HS510C Red Dot» was only «similar» to «ΣΚΟΠΕΥΤΙΚΟ HOLOSUN HS510C» for the word DOT) what a sight IS
  'SIGHT', 'REFLEX']);
// A competitor title with one of these extra words is another version of the model.
const MODIFIERS = new Set(['PRO', 'PLUS', 'MAX', 'MINI', 'MICRO', 'NANO', 'LITE', 'II', 'III', 'IV', 'V2', 'V3', 'V4', 'MK2', 'MKII', 'MK3', 'GEN', 'GEN2', 'GEN3', 'GEN4', 'GEN5', 'ULTRA', 'ELITE', 'COMPACT', 'CARRY', 'SUBCOMPACT', 'SLIM', 'XL', 'XXL', 'LONG', 'SHORT', 'LOW', 'MID', 'HIGH', 'WOMEN', 'WOMENS', 'LADY', 'LADIES', 'KIDS', 'KID', 'JUNIOR', 'JR', 'YOUTH', 'GTX', 'GORETEX', 'WP', 'WIDE', 'SE', 'EVO', 'RS', 'LE', 'SPECIAL', 'LIMITED', 'TI', 'TITANIUM', 'CARBON', 'SIDEZIP', 'SZ', 'ZIP', 'INSULATED', 'COMPOSITE', 'SAFETY', 'XP', 'XT', 'XR', 'R', 'RT', 'T', 'X',
  'SMALL', 'MEDIUM', 'LARGE', 'REGULAR', 'PORTED', 'HOLLOW', 'THREADED', 'LASER', 'WOOD', 'WALNUT', 'SYNTHETIC', 'POLYMER', 'STAINLESS', 'INOX', 'BLUED', 'CERAKOTE', 'TARGET', 'COMP', 'COMPETITION', 'MATCH', 'OR', 'NEXTGEN', 'ADVANCED', 'MITT', 'MITTS', 'MITTEN', 'LEFT', 'RIGHT', 'LH', 'RH']);
const ntok = (t) => t.replace(/[-./]/g, '');
const SPEC = /^\d+(?:[.,]\d+)?(?:MM|CM|M|ML|LT|L|LTR|G|GR|KG|LM|MAH|W|V|OZ|IN|INCH|ΕΚ|ΜΜ|ΓΡ)$/;
// (10/12) words that describe a product, never name its model (a shop adds them to the title): not «their extra word»
const DESCRIBES = new Set(['RECHARGEABLE', 'ΕΠΑΝΑΦΟΡΤΙΖΟΜΕΝΟΣ', 'ΕΠΑΝΑΦΟΡΤΙΖΟΜΕΝΗ', 'ΕΠΑΝΑΦΟΡΤΙΖΟΜΕΝΟ', 'WATERPROOF', 'ΑΔΙΑΒΡΟΧΟ', 'ΑΔΙΑΒΡΟΧΟΣ', 'ΑΔΙΑΒΡΟΧΗ', 'ΑΔΙΑΒΡΟΧΑ', 'LUMENS', 'LUMEN', 'KEYCHAIN', 'ΜΠΡΕΛΟΚ', 'USB', 'USBC']);
// a number followed by its unit as a word («700 Lumens»): the unit, as SPEC writes it
const UNIT_WORD = { LUMENS: 'LM', LUMEN: 'LM' };
// (only the light of a lamp: a capacity, a length, a weight often IS the version — 20L / 36L — and stays a model word)
const LOOSE_UNITS = new Set(['LM']);
// a page's empty value written as a word (JSON-LD «brand: false») is no brand
const JUNK_BRAND = /^\s*(false|true|null|undefined|none|n\/?a|-+|0)\s*$/i;

function tokensOf(name) {
  return U.greekUpper(U.untexturize(U.decodeEntities(name))).replace(/["'«»()[\],;:!?+*&|]/g, ' ').split(/\s+/).filter(Boolean).map((t) => U.fixMixedScript(t).text);
}
const GENERIC_BRAND = new Set(['TACTICAL', 'GEAR', 'OUTDOOR', 'OUTDOORS', 'ARMS', 'INC', 'CO', 'GMBH', 'LTD', 'USA', 'INTERNATIONAL', 'GROUP', 'THE', 'EQUIPMENT', 'APPAREL', 'TEX', 'DEFENSE', 'DEFENCE', 'INDUSTRIES', 'KNIVES', 'OPTICS']);
// one brand, written in several ways by the shops (letters and digits only; the maker and its trade names)
const BRAND_SAME = { STURM: 'MILTEC', STURMMILTEC: 'MILTEC', MORA: 'MORAKNIV', '511TACTICAL': '511', HELIKONTEX: 'HELIKON', MECHANIXWEAR: 'MECHANIX', NITECOREUSA: 'NITECORE', CONDOROUTDOOR: 'CONDOR' };
// (30/11) the brand registry first (lib/brands.js: aliases, abbreviations, misspellings, the maker of the brand)
function brandCore(k) { const c = U.foldKey(k || '').replace(/[^A-Z0-9Α-Ω]/g, ''); const r = c && require('./brands').resolve(k); if (r && r.rel !== 'distributor') return r.key; return BRAND_SAME[c] || c; }
/** MIL-TEC = Mil Tec = Miltec = Sturm Mil-Tec · MORAKNIV = Mora · 5.11 = 5.11 Tactical */
const EMB = / (ΚΕΝΤΗΜΑ|ΚΕΝΤΗΜΕΝΟ|ΤΥΠΩΜΑ|ΤΥΠΩΜΕΝΟ|ΣΤΑΜΠΑ|ΛΟΓΟΤΥΠΟ|ΣΗΜΑ) /;
const EMB_COMMON = new Set(['ΚΕΝΤΗΜΑ', 'ΚΕΝΤΗΜΕΝΟ', 'ΤΥΠΩΜΑ', 'ΤΥΠΩΜΕΝΟ', 'ΣΤΑΜΠΑ', 'ΛΟΓΟΤΥΠΟ', 'ΣΗΜΑ', 'ΖΑΚΕΤΑ', 'ΜΠΛΟΥΖΑ', 'ΜΠΛΟΥΖΑΚΙ', 'ΜΑΚΟ', 'ΚΑΠΕΛΟ', 'ΜΠΟΥΦΑΝ', 'ΦΟΥΤΕΡ', 'ΠΑΝΤΕΛΟΝΙ', 'ΓΙΛΕΚΟ', 'ΜΑΥΡΟ', 'ΜΑΥΡΗ', 'ΜΠΛΕ', 'ΧΑΚΙ', 'ΛΑΔΙ', 'ΓΚΡΙ', 'ΑΣΠΡΟ', 'ΛΕΥΚΟ', 'ΚΟΝΤΟΜΑΝΙΚΟ', 'ΜΑΚΡΥΜΑΝΙΚΟ', 'FLEECE']);
function sameBrand(a, b) {
  const x = brandCore(a), y = brandCore(b);
  if (!x || !y) return false;
  // verified different companies (AMOMAX / EARMOR) are never «the same brand», whatever the spelling
  if (x !== y && require('./brands').distinct(a, b)) return false;
  if (x === y) return true;
  // (2/12) two brands the registry knows as two DIFFERENT entries are never joined by spelling
  const B = require('./brands'), ra = B.resolve(a), rb = B.resolve(b);
  if (ra && rb && ra.canon !== rb.canon && !B.same(a, b, { maker: true })) return false;
  // one written inside the other (STURMMILTEC / MILTEC), long enough not to be a chance
  return Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x));
}
function brandTokens(brand) { return tokensOf(brand || '').map(ntok).filter((t) => t && !GENERIC_BRAND.has(t)); }

/** Latin/number words that identify the model (brand, colours, sizes, type words left out). */
function keyTokens(name, brand) {
  const bt = new Set(tokensOf(brand || '').map(ntok));
  const out = [];
  const toks = tokensOf(name);
  for (let i = 0; i < toks.length; i++) {
    let t = toks[i];
    // pieces, written in any of the ways shops write them, are one word: 400PCS = 400 PCS = 400 ΤΕΜ. = 400 ΤΜΧ
    const pcs = t.match(/^(\d+)(PCS|PC|ΤΕΜ|ΤΜΧ|ΤΕΜΑΧΙΑ)\.?$/);
    if (pcs) t = pcs[1] + 'PCS';
    if (/^(PCS|PC|ΤΕΜ|ΤΜΧ|ΤΕΜΑΧΙΑ)\.?$/.test(t) && i > 0 && /^\d+$/.test(toks[i - 1])) {
      const prev = ntok(toks[i - 1]);
      const at = out.indexOf(prev);
      if (at >= 0) out[at] = prev + 'PCS'; else out.push(prev + 'PCS');
      continue;
    }
    // a unit after a number is one word: 9 MM = 9MM, 100 ML = 100ML
    if (/^(MM|CM|ML|LT|LTR|G|GR|KG|MAH|W|V|OZ|LB|LBS|IN|INCH|LM|M|ΕΚ|ΓΡ|ΜΜ|ΛΙΤΡΑ)\.?$/.test(t) && i > 0 && /^\d+(?:[.,]\d+)?$/.test(toks[i - 1])) {
      const prev = ntok(toks[i - 1]);
      const at = out.indexOf(prev);
      const merged = prev + t.replace('.', '');
      if (at >= 0) out[at] = merged; else out.push(merged);
      continue;
    }
    // a single letter right after a model number belongs to it: P-10 S, P-10 C, GLOCK 19 X
    if (/^[A-Z]$/.test(t) && i > 0 && /\d/.test(toks[i - 1]) && !/[\u0370-\u03ff]/.test(toks[i - 1])) {
      const prev = ntok(toks[i - 1]);
      const at = out.indexOf(prev);
      if (at >= 0) out[at] = prev + t; else out.push(prev + t);
      continue;
    }
    // Greek words describe the type, not the model — but numbers count (9ΒΟΛΑ, 12ΓΡ, 70ΕΚ)
    if (/[Ͱ-Ͽ]/.test(t) && !/\d/.test(t)) continue;
    const n = ntok(t);
    if (!n || bt.has(n) || COLORS.has(n) || SIZES.has(n) || FILLER.has(n)) continue;
    out.push(n);
  }
  return [...new Set(out)];
}
function codeTokens(name, sku) {
  const set = new Set();
  for (const t of tokensOf(name + ' ' + (sku || ''))) {
    const n = ntok(t);
    if (SPEC.test(n) || /^\d+X\d+(MM)?$/.test(n) || /^\d+(GA|CAL|MAG)$/.test(n)) continue; // sizes, calibres, units
    if (n.length >= 4 && /\d/.test(n) && /[A-Z]/.test(n)) set.add(n);
    else if (/^\d{5,}$/.test(n)) set.add(n);
  }
  return [...set];
}
function tokenSet(name, sku) {
  const toks = tokensOf(name + ' ' + (sku || '')).map(ntok).filter(Boolean);
  const set = new Set(toks);
  for (let i = 0; i < toks.length - 1; i++) set.add(toks[i] + toks[i + 1]); // "MH 40" = "MH40", "MAX S" = "MAXS"
  // pieces, however written: 400PCS = 400 PCS = 400 ΤΕΜ. = 400ΤΜΧ
  for (let i = 0; i < toks.length; i++) {
    const m = toks[i].match(/^(\d+)(PCS|PC|ΤΕΜ|ΤΜΧ|ΤΕΜΑΧΙΑ)$/);
    if (m) set.add(m[1] + 'PCS');
    if (i > 0 && /^(PCS|PC|ΤΕΜ|ΤΜΧ|ΤΕΜΑΧΙΑ)$/.test(toks[i]) && /^\d+$/.test(toks[i - 1])) set.add(toks[i - 1] + 'PCS');
  }
  return set;
}

// Product type groups, so a BDU shirt never counts as the same product as BDU pants.
const TYPE_GROUPS = [
  ['ΠΑΝΤΕΛ', 'PANTS', 'PANT', 'TROUSERS', 'TROUSER', 'CARGO'], ['ΒΕΡΜΟΥΔ', 'ΣΟΡΤΣ', 'SHORTS'], ['ΠΟΥΚΑΜ', 'ΧΙΤΩΝ', 'SHIRT'], ['ΜΠΛΟΥΖ', 'ΦΑΝΕΛ', 'ΠΟΛΟ', 'TSHIRT', 'TEE', 'POLO'],
  ['ΜΠΟΥΦΑΝ', 'JACKET', 'PARKA', 'ΑΝΤΙΑΝΕΜ', 'SOFTSHELL'], ['ΖΑΚΕΤ', 'FLEECE', 'ΦΟΥΤΕΡ', 'HOODIE', 'SWEATSHIRT'], ['ΓΙΛΕΚ', 'ΑΜΑΝΙΚ', 'ΦΟΡΕΑ', 'VEST', 'CARRIER', 'RIG'],
  ['ΑΡΒΥΛ', 'ΜΠΟΤ', 'BOOT', 'BOOTS', 'ΠΑΠΟΥΤΣ', 'SHOES', 'SHOE'], ['ΚΑΠΕΛ', 'CAP', 'HAT', 'ΤΖΟΚΕ', 'ΜΠΕΡΕ', 'BERET', 'ΣΚΟΥΦ', 'BEANIE'],
  ['ΓΑΝΤ', 'GLOVES', 'GLOVE'], ['ΘΗΚ', 'POUCH', 'HOLSTER', 'CASE'], ['ΖΩΝ', 'BELT'], ['ΣΑΚΙΔ', 'BACKPACK', 'RUCKSACK'], ['ΤΣΑΝΤ', 'BAG', 'ΣΑΚΟΣ'],
  ['ΦΑΚΟ', 'FLASHLIGHT', 'TORCH', 'HEADLAMP'], ['ΜΑΧΑΙΡ', 'KNIFE', 'ΣΟΥΓΙΑ'], ['ΚΑΛΤΣ', 'SOCKS'], ['ΔΙΟΠΤΡ', 'ΟΠΤΙΚΟ', 'ΟΠΤΙΚΑ', 'SCOPE', 'RIFLESCOPE'] /* (30/11 owner: ΔΙΟΠΤΡΑ = ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ) */, ['ΚΙΑΛ', 'BINOCULAR', 'BINOCULARS'],
  ['ΓΥΑΛ', 'SUNGLASSES', 'GLASSES', 'GOGGLES'], ['ΡΟΛΟ', 'WATCH'], ['ΣΗΜΑ', 'PATCH'],
  ['ΠΙΣΤΟΛ', 'ΠΕΡΙΣΤΡΟΦ', 'PISTOL', 'HANDGUN', 'REVOLVER'], ['ΚΑΡΑΜΠΙΝ', 'SHOTGUN'], ['ΤΥΦΕΚ', 'ΤΟΥΦΕΚ', 'RIFLE'], ['ΓΕΜΙΣΤΗΡ', 'MAGAZINE'],
  ['ΦΥΣΙΓΓ', 'AMMO', 'AMMUNITION', 'CARTRIDGES', 'SHELLS'], ['ΒΛΗΜΑΤ', 'ΒΟΛΙΔ', 'ΣΚΑΓΙ', 'PELLETS', 'BBS'], ['ΣΚΟΠΕΥΤ', 'SIGHT', 'REDDOT'],
  ['ΦΙΛΤΡ', 'FILTER'], ['ΜΕΓΕΘΥΝΤ', 'MAGNIFIER'], ['ΜΠΑΤΑΡ', 'BATTERY', 'BATTERIES'], ['ΦΟΡΤΙΣΤ', 'CHARGER'], ['ΣΚΗΝ', 'TENT'], ['ΥΠΝΟΣΑΚ', 'SLEEPING'],
];
const AMMO_GROUP = TYPE_GROUPS.findIndex((g) => g[0] === 'ΦΥΣΙΓΓ');
function typeGroupsOf(toks) {
  const groups = new Set();
  if (toks.some((t) => /^\d{1,2}-?ΒΟΛ[ΑΟ]$|^ΜΟΝΟΒΟΛ[ΑΟ]$|^ΔΡΑΜΙΑ?$/.test(t))) groups.add(AMMO_GROUP);
  for (const t of toks) {
    const n = ntok(t);
    TYPE_GROUPS.forEach((g, i) => { if (g.some((w) => (/[Ͱ-Ͽ]/.test(w) ? n.startsWith(w) : n === w))) groups.add(i); });
  }
  return groups;
}
const PATTERNS = new Set(['MULTICAM', 'KRYPTEK', 'ATACS', 'PENCOTT', 'CAMO', 'WOODLAND', 'FLECKTARN', 'MARPAT', 'DIGITAL', 'URBAN', 'ACU', 'UCP', 'TROPIC', 'ARID', 'ALPINE', 'SNOW', 'TIGER', 'REALTREE', 'MOSSYOAK']);
const COLOR_ALIAS = { GRAY: 'GREY', OD: 'OLIVE', BLK: 'BLACK', GRN: 'GREEN', WHT: 'WHITE', NAVYBLUE: 'NAVY', DARKBLUE: 'NAVY', MC: 'MULTICAM',
  // the German shops and makers (Mil-Tec, Brandit…): their colour words
  OLIV: 'OLIVE', OLIVGRUN: 'OLIVE', SCHWARZ: 'BLACK', GRAU: 'GREY', ROT: 'RED', BLAU: 'BLUE', WEISS: 'WHITE', BRAUN: 'BROWN', STEINGRAU: 'GREY', OLIVEDRAB: 'OLIVE' };
// (1/12 audit, real catalogs: «ΚΟΓΙΟΤ», «TΑΝ» (Latin T + Greek ΑΝ), FDE, DARK EARTH, RAL7013, CIEL… were not colours)
Object.assign(COLOR_ALIAS, { FDE: 'FDE', EARTH: 'FDE', DARKEARTH: 'FDE', TRANSPARENT: 'CLEAR', CIEL: 'LIGHTBLUE', ANTHRACITE: 'ANTHRACITE', CHARCOAL: 'ANTHRACITE' });
for (const k of Object.keys(COLOR_ALIAS)) COLORS.add(k);
const GREEK_COLORS = [[/^ΜΑΥΡ/, 'BLACK'], [/^(ΛΕΥΚ|ΑΣΠΡ)/, 'WHITE'], [/^ΓΚΡΙ/, 'GREY'], [/^ΜΠΛΕ/, 'BLUE'], [/^ΚΟΚΚΙΝ/, 'RED'], [/^ΚΑΦΕ/, 'BROWN'], [/^ΠΡΑΣΙΝ/, 'GREEN'],
  [/^ΛΑΔΙ/, 'OLIVE'], [/^ΧΑΚΙ/, 'KHAKI'], [/^ΜΠΕΖ/, 'BEIGE'], [/^ΠΟΡΤΟΚΑΛ/, 'ORANGE'], [/^ΚΙΤΡΙΝ/, 'YELLOW'], [/^ΡΟΖ$/, 'PINK'], [/^ΜΩΒ$/, 'PURPLE'], [/^ΑΣΗΜ/, 'SILVER'],
  [/^ΧΡΥΣ/, 'GOLD'], [/^ΠΑΡΑΛΛΑΓ/, 'CAMO'], [/^ΚΑΜΟΥΦΛΑΖ/, 'CAMO'], [/^ΚΟΓΙΟΤ/, 'COYOTE'], [/^ΤΑΝ$/, 'TAN'], [/^ΑΝΘΡΑΚΙ$/, 'ANTHRACITE'], [/^ΔΙΑΦΑΝΕΣ$/, 'CLEAR'], [/^ΕΡΗΜΟΥ$/, 'DESERT'], [/^ΑΜΜΟΥ$/, 'SAND'], [/^ΜΠΟΡΝΤΟ/, 'RED'], [/^ΔΙΑΦΑΝ/, 'CLEAR'], [/^ΦΙΜΕ$/, 'SMOKE']];
/** The colour of ONE word (its alias, a pattern, a Greek colour word) or '' — the same reading as colorsOf. */
// a word written half in Latin, half in Greek look-alike letters («TΑΝ», «BLΑCK»): read as Latin
const LOOK = { Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X' };
const latinish = (n) => (/[A-Z]/.test(n) && /[Α-Ω]/.test(n) && [...n].every((c) => !/[Α-Ω]/.test(c) || LOOK[c]) ? [...n].map((c) => LOOK[c] || c).join('') : n);
function colourOfTok(n0) {
  const n = latinish(n0);
  if (/^RAL\d{4}$/.test(n)) return n;
  if (COLORS.has(n) || PATTERNS.has(n)) return COLOR_ALIAS[n] || n;
  if (/^[Α-Ω]+$/.test(n)) { const g = GREEK_COLORS.find(([re]) => re.test(n)); if (g) return g[1]; }
  return '';
}
/**
 * (1/12, the research benchmark: «ΓΑΝΤΙΑ MIL-TEC BLACK EAGLE ΛΑΔΙ» was taken as the same as «BLACK EAGLE Gloves Black»
 * — «ίδιο χρώμα») a colour word that is part of the MODEL name both titles write (BLACK EAGLE, URBAN LINE, DESERT FOX:
 * the colour word followed by the same model word on both sides) is the model, not the colour: one such word is left out
 * on each side, and the colours are what is left. Without word order (an attribute colour) → the colours as they are.
 */
function variantColours(f, cf) {
  const a = f.seq, b = cf.seq;
  if (!a || !b) return [f.colors, cf.colors];
  const pairs = (seq) => { const m = new Map(); for (let i = 0; i + 1 < seq.length; i++) if (colourOfTok(seq[i]) && !colourOfTok(seq[i + 1])) { const k = seq[i] + ' ' + seq[i + 1]; if (!m.has(k)) m.set(k, i); } return m; };
  const pa = pairs(a), pb = pairs(b);
  const skipA = new Set(), skipB = new Set();
  for (const [k, i] of pa) if (pb.has(k) && !FILLER.has(k.split(' ')[1])) { skipA.add(i); skipB.add(pb.get(k)); }
  if (!skipA.size) return [f.colors, cf.colors];
  const left = (seq, skip) => { const out = new Set(); seq.forEach((t, i) => { if (skip.has(i)) return; const c = colourOfTok(t); if (c) out.add(c); }); return out; };
  return [left(a, skipA), left(b, skipB)];
}
/** The sizes a title names (S M L XL 42 …; MEN'S is no size S; ONE SIZE is none). */
function titleSizes(seq) { return new Set((seq || []).filter((t, i) => SIZES.has(t) && !['ONE', 'SIZE', 'ONESIZE'].includes(t) && !(t === 'S' && /^(MEN|WOMEN|KID|LADIE|GIRL|BOY)$/.test(seq[i - 1] || '')))); }
/** The generation tokens of a title, by kind: MK2 / MKII → MK 2, GEN4 → GEN 4, V3 → V 3. */
const ROMAN = { II: '2', III: '3', IV: '4' };
function generations(seq) {
  const out = new Map();
  for (const t of seq || []) { const m = /^(MK|GEN|V)(\d{1,2}|II|III|IV)$/.exec(t); if (m) { if (!out.has(m[1])) out.set(m[1], new Set()); out.get(m[1]).add(ROMAN[m[2]] || m[2]); } }
  return out;
}
/**
 * (8/12) What the two TITLES say against each other about the variant — another colour, another size, another
 * generation (MK2 ⇄ MK3), women's / kids', used — '' when nothing. The same whole code or the same EAN never hides it:
 * it is a conflict for a person (real catalogs: PENTAGON MILON VEST MK2 COYOTE and … ΜΑΥΡΟΣ under ONE code K20007).
 */
function knownClash(f, cf) {
  const [a, b] = variantColours(f, cf);
  // (a colour written in part on one side is no other colour: RAL ⇄ RAL7013)
  const has = (set, c) => [...set].some((x) => x === c || x.startsWith(c) || c.startsWith(x));
  if (a.size && b.size && [...a].some((c) => !has(b, c)) && [...b].some((c) => !has(a, c))) return `άλλο χρώμα στους τίτλους (εμείς ${[...a].join(' ')}, εκείνοι ${[...b].join(' ')})`;
  const sa = titleSizes(f.seq), sb = titleSizes(cf.seq);
  // (one size on each side: «S - 3XL» on a page is the range sold, not another size)
  if (sa.size === 1 && sb.size === 1 && ![...sa].some((x) => sb.has(x))) return `άλλο μέγεθος στους τίτλους (εμείς ${[...sa].join(' ')}, εκείνοι ${[...sb].join(' ')})`;
  // (the generation both titles name — MK2 ⇄ MK3, GEN4 ⇄ GEN5, V2 ⇄ V3; one side alone proves nothing)
  const ga = generations(f.seq), gb = generations(cf.seq);
  for (const [g, xs] of ga) if (gb.has(g) && ![...xs].some((x) => gb.get(g).has(x))) return `άλλη έκδοση στους τίτλους (εμείς ${g}${[...xs].join('/')}, εκείνοι ${g}${[...gb.get(g)].join('/')})`;
  if (f.women !== cf.women) return 'γυναικείο / ανδρικό στους τίτλους';
  if (f.kids !== cf.kids) return 'παιδικό / ενηλίκων στους τίτλους';
  if (!!f.used !== !!cf.used) return 'μεταχειρισμένο / καινούργιο στους τίτλους';
  return '';
}
function colorsOf(toks) {
  const out = new Set();
  toks.forEach((t, i) => { const n = ntok(t); if (n === 'RAL' && /^\d{4}$/.test(ntok(toks[i + 1] || ''))) return; const c = /^\d{4}$/.test(n) && ntok(toks[i - 1] || '') === 'RAL' ? 'RAL' + n : colourOfTok(n); if (c) out.add(c); }); // (RAL 7013 = RAL7013)
  return out;
}
const USED = /ΜΕΤΑΧΕΙΡΙΣΜΕΝ|\bUSED\b|\bΜΤΧ\b|ΣΕ (ΚΑΛΗ|ΑΡΙΣΤΗ|ΠΟΛΥ ΚΑΛΗ) ΚΑΤΑΣΤΑΣΗ|\bREFURBISHED\b|\bΕΚΘΕΣΙΑΚΟ\b/;
const FLAGS = [
  [/ΑΝΤΑΛΛΑΚΤΙΚ|\bREPLACEMENT\b|\bSPARE\b|\bREFILL\b/, 'ανταλλακτικό'],
  [/ΜΕΓΑΛ|\bLARGE\b|\bBIG\b/, 'μέγεθος', /ΜΙΚΡ|\bSMALL\b/],
  [/ΑΡΙΣΤΕΡ|\bLEFT\b|\bLH\b|\bLEFTY\b/, 'αριστερόχειρο'],
  [/ΗΛΕΚΤΡΟΝΙΚ|\bELECTRONIC\b|\bDIGITAL LOCK\b/, 'ηλεκτρονική κλειδαριά', /ΚΛΕΙΔΙΟΥ|\bKEY LOCK\b/],
  [/ΚΟΝΤΟΜΑΝΙΚ|\bSHORT SLEEVE|\bS\/S\b|\bSS\b/, 'κοντομάνικο', /ΜΑΚΡΥΜΑΝΙΚ|\bLONG SLEEVE|\bL\/S\b|\bLS\b/],
];
function flagsOf(up) { return FLAGS.map(([a, , b]) => (a.test(up) ? 1 : b && b.test(up) ? -1 : 0)); }
const WOMEN = /ΓΥΝΑΙΚ|\bWOMEN|\bWOMAN|\bLADY|\bLADIES|\bWMNS\b|\bW'S\b/;
const KIDS = /ΠΑΙΔΙΚ|\bKIDS?\b|\bJUNIOR\b|\bYOUTH\b|\bJR\b/;

// ---------- proof beyond the words of a title ----------
// A product code as shops write it has a base (the model) and often a tail (colour, size, a stray number):
//   K01014-1755507139 → K01014 · MORA-12210 → MORA12210 · SE - 40233 → SE40233 · CWKMG-58-008 → CWKMG58 ·
//   «8020860 Katadyn BeFree Gravity 10L» → 8020860 · ΤΤ 7951-331 → TT7951
// Same base = the same model (proof). Two bases of the same shape that differ (K15038 / K15037) = another model.
function codeBase(sku) {
  const toks = U.foldKey(String(sku || '')).replace(/[–—]/g, '-').split(/\s+/).filter((t) => t && !/^[-.]+$/.test(t));
  if (!toks.length) return null;
  let chunk = toks[0];
  if (!/\d/.test(chunk) && toks[1] && /\d/.test(toks[1]) && /^[A-Z]{1,6}$/.test(chunk)) chunk += '-' + toks[1];
  // (1/12 audit: «K09012 -BA» read as K09012 alone) a tail written after a space still belongs to the code
  else if (toks[1] && /^-[A-Z0-9]{1,6}$/.test(toks[1])) chunk += toks[1];
  let base = '', size = '', afterV = false;
  const tails = [], vtails = [], letters = [];
  for (const seg0 of chunk.split(/[-_./]+/)) {
    const seg = seg0.replace(/[^A-Z0-9]/g, '');
    if (!seg) continue;
    if (base && /\d/.test(base)) {
      const wasV = afterV; afterV = false;
      // (7/12) a size written right after a padded colour number (K13079-01-L, 74369-019-XL): the SIZE of one variant —
      // only in that place (FORCE-22-L is a model: 22 is no padded colour number)
      if (wasV && !size && SIZE_SEG.test(seg)) { size = seg; continue; }
      if (/^[A-Z]{2,6}$/.test(seg) || /^\d[A-Z]$/.test(seg)) { tails.push(seg); letters.push(seg); } // -SH, -ACR, -3T: a print or version of the model
      // (1/12 audit, real catalogs: K13079-01 / K13079-06 · MCR6-001 olive / MCR6-498 coyote · 546398-150 / -300 pcs —
      // «the same product» because a NUMBER tail was dropped) a short number after the model = its variant (colour,
      // size, pack); a long one (a copy's timestamp K01014-1755507139) still says nothing
      else if (/^\d{1,6}$/.test(seg)) { vtails.push(String(Number(seg))); afterV = /^0\d{1,2}$|^\d{3}$/.test(seg); }
      // (7/12) one letter (TL/77/A, GE.250.E, 0479/SW/D) or a short mixed ending (3B1): kept — its meaning is decided
      // per brand (SUFFIX_MEANING) or stays UNKNOWN; it used to be thrown away (GE.250.E = GE.250.K)
      else if (/^[A-Z]$/.test(seg) || (/[A-Z]/.test(seg) && seg.length <= 4)) letters.push(seg);
      continue;
    }
    base += seg;
  }
  if (!/\d/.test(base)) return null;
  const digits = /^\d+$/.test(base);
  if (base.length < 4 || (digits && base.length > 9)) return null; // too short to prove anything / a date-like number
  letters.sort();
  // unknown = the endings whose meaning no rule knows (a colour word like BLK / MC is a colour, not unknown)
  return { base, digits, shape: base.replace(/\d/g, '9').replace(/[A-Z]/g, 'A'), run: (base.match(/\d{4,}/) || [''])[0], tail: tails.sort().join('-'), vtail: vtails.join('-'),
    size, letters, unknown: letters.filter((x) => !COLORS.has(x)) };
}
// (7/12) What an ending after a model code MEANS — only where it is documented. Everything else stays «unknown»: an
// unknown ending never makes two products the same (nor different): it leaves the variant unconfirmed.
// Source of each entry: our own two catalogs (read-only scan 7/12) — the title next to the code says what it is.
const SIZE_SEG = /^(XXS|XS|S|M|L|XL|XXL|XXXL|[2-5]XL)$/;
// (8/12) What one letter at the end of a brand's code means. NONE of these is a rule published by the maker: each was
// read from the titles of OUR catalogs (two products of one base, the ending and a title word that differ together) —
// «provisional», with its source written down. A provisional rule only ever makes the answer MORE careful (another
// version → «similar»; another colour → «family»): never «the same». Everything else stays «unknown» → a person checks.
const PROVISIONAL = 'provisional';
const SUFFIX_MEANING = {
  GRIFFON: { E: { kind: 'version', means: 'ΗΛΕΚΤΡΟΝΙΚΗ ΚΛΕΙΔΑΡΙΑ', status: PROVISIONAL, source: 'τίτλοι καταλόγου: GLT.700.E «ΜΕ ΗΛΕΚΤΡΟΝΙΚΗ ΚΛΕΙΔΑΡΙΑ» ⇄ GLT.700.K (το K δεν εξηγείται)' } },
  PENTAGON: { R: { kind: 'version', means: 'RIPSTOP', status: PROVISIONAL, source: 'τίτλοι καταλόγου: K13025-R «… RIPSTOP …»' } },
  VORTEX: { T: { kind: 'colour', means: 'TAN', status: PROVISIONAL, source: 'τίτλοι καταλόγου: CF-RD2-T «… DESERT TAN»' } },
  TANFOGLIO: { C: { kind: 'version', means: 'CUSTOM', status: PROVISIONAL, source: 'τίτλοι καταλόγου: FT-1911-C «FT 1911 CUSTOM»' } },
  CZ: { F: { kind: 'version', means: 'F', status: PROVISIONAL, source: 'τίτλοι καταλόγου: CZ-P-10-F «P-10 F»' }, C: { kind: 'version', means: 'C', status: PROVISIONAL, source: 'τίτλοι καταλόγου: CZ-P-10-C «P-10 C»' } },
};
/** The rules of code endings, as documented (for the screens / a person who checks them). */
function suffixRules() {
  const out = [];
  for (const [brand, m] of Object.entries(SUFFIX_MEANING)) for (const [seg, r] of Object.entries(m)) out.push(Object.assign({ brand, ending: seg }, r));
  return out;
}
/** The kind of a code ending for one brand: colour | version | unknown (with what it means, when known, and how sure). */
function endingOf(brandKey, seg) {
  const m = (SUFFIX_MEANING[brandKey] || {})[seg];
  if (m) return { kind: m.kind, label: m.means && m.means !== seg ? `${seg} = ${m.means}` : seg, rule: { status: m.status, source: m.source } };
  if (COLORS.has(seg)) return { kind: 'colour', label: seg };
  return { kind: 'unknown', label: seg };
}
/**
 * Two codes of ONE base whose endings differ (0479/SW/CIV ⇄ 0479/SW/D, GE.250.E ⇄ GE.250.K, K09011 ⇄ K09011-STR):
 * → null (same endings) | { kind: version|colour|unknown, ours, theirs } — the model is the same, the variant is not
 * confirmed. Sizes and the numbers of a variant are judged elsewhere (vClash, size).
 */
function endingsDiff(a, b, brandKey) {
  if (!a || !b || a.base !== b.base) return null;
  const la = a.letters || [], lb = b.letters || [];
  if (la.join('-') === lb.join('-')) return null;
  const onlyA = la.filter((x) => !lb.includes(x)), onlyB = lb.filter((x) => !la.includes(x));
  const all = onlyA.concat(onlyB).map((x) => endingOf(brandKey, x));
  const kind = all.some((x) => x.kind === 'version') ? 'version' : all.some((x) => x.kind === 'unknown') ? 'unknown' : 'colour';
  const say = (xs) => xs.length ? xs.map((x) => endingOf(brandKey, x).label).join('-') : '(χωρίς κατάληξη)';
  const rule = all.find((x) => x.rule && x.kind === kind);
  return { kind, ours: say(onlyA), theirs: say(onlyB), base: a.base, ...(rule ? { rule: rule.rule } : {}) };
}
function codeSame(a, b) {
  if (!a || !b) return false;
  if (a.base === b.base) return a.base.length >= 5 || !a.digits;
  return (a.digits && a.base === b.run && !b.digits) || (b.digits && b.base === a.run && !a.digits);
}
function titleCodeClash(code, titleCodes) {
  if (!code) return false;
  for (const t of titleCodes) { const b = codeBase(t); if (b && b.shape === code.shape && b.base !== code.base) return true; }
  return false;
}
const FOR_RE = new RegExp(' (' + U.foldKey('ΓΙΑ') + '|FOR) ');
/** Do the two titles start with different kinds of thing? (never when a model code is in both, or the kinds are known to be one) */
function kindClash(f, cf) {
  if (!f.kind || !cf.kind || require('./kinds').sameStem(f.kind, cf.kind)) return false;
  const g1 = typeGroupsOf([f.kind]), g2 = typeGroupsOf([cf.kind]);
  for (const g of g1) if (g2.has(g)) return false; // ΑΡΒΥΛΑ / ΜΠΟΤΑΚΙΑ: two names of one kind
  const st = (w) => ' ' + U.foldKey(w).slice(0, Math.max(4, w.length - 2));
  if (cf.nameKey.includes(st(f.kind))) return false; // they name our kind too
  const at = f.nameKey.indexOf(st(cf.kind));
  if (at >= 0) { const forAt = f.nameKey.search(FOR_RE); return forAt >= 0 && forAt < at; } // «… ΓΙΑ ΩΤΟΑΣΠΙΔΕΣ»: ours is a part FOR their kind
  return true;
}
function codeClash(a, b) { return !!a && !!b && a.shape === b.shape && a.base !== b.base && a.base.length >= 5; }
/** GTIN / EAN with a correct check digit ('' otherwise): the one identity of a product that every shop shares. */
function gtinOf(v) {
  const g = String(v || '').replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(g.length) || /^0+$/.test(g)) return '';
  let sum = 0;
  for (let i = 0; i < g.length - 1; i++) sum += Number(g[g.length - 2 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(g[g.length - 1]) ? g.replace(/^0+/, '') : '';
}
// a set or a pack is not the single product (ΠΑΝΤΕΛΟΝΙ BDU ≠ BDU SET)
const BUNDLE = /^(SET|ΣΕΤ|KIT|ΚΙΤ|ΠΑΚΕΤΟ|COMBO|BUNDLE|PACK|2PACK|3PACK|ΣΥΣΚΕΥΑΣΙΑ)$/;
const EMPTY = Object.freeze([]);
/** What a title says comes WITH the product (ΜΕ ΣΠΙΝΘΗΡΙΣΤΗ, WITH SURVIVAL KIT, + ΘΗΚΗ): the stems of those words. */
function partsOf(toks) {
  let out = null;
  for (let i = 0; i < toks.length - 1; i++) {
    if (!/^(ΜΕ|WITH|\+|W\/)$/.test(toks[i])) continue;
    for (let j = i + 1; j < Math.min(toks.length, i + 3); j++) {
      const w = ntok(toks[j]);
      if (w.length < 4 || /\d/.test(w) || COLORS.has(w) || FILLER.has(w) && !BUNDLE.test(w)) continue;
      (out = out || []).push(U.foldKey(w).slice(0, Math.max(4, w.length - 2)));
    }
  }
  return out || EMPTY;
}
/** (7/12) «… BLACK + KYDEX SHEATH»: the «+» is gone from the words of a title — what follows it is read here. */
function plusParts(name) {
  const segs = String(name || '').split(/(?:^|\s)\+\s*/).slice(1);
  if (!segs.length) return EMPTY;
  const toks = [];
  for (const sg of segs) toks.push('ΜΕ', ...tokensOf(sg).slice(0, 2));
  return partsOf(toks);
}
const partsOfName = (toks, name) => { const a = partsOf(toks), b = plusParts(name); return b.length ? [...new Set(a.concat(b))] : a; };
/** The file name of a photo without size endings: shops often keep the maker's own file (56053-019.jpg). */
function imageKey(u) {
  const f = String(u || '').split('?')[0].split('/').pop().toLowerCase().replace(/\.(jpe?g|png|webp|gif|avif)$/, '').replace(/-\d{2,4}x\d{2,4}$/, '').replace(/[-_](scaled|large|medium|thumb|thumbnail|home_default|\d{3,4})$/, '');
  return f.length >= 8 && /\d/.test(f) && /[a-z]/.test(f) ? f : '';
}

// ---------- (7/12) codes written inside a title ----------
// A shop's code in a title (0479/SW/Civ, BL-BRG-PO-01, our own SKU M800297) is not a word of the model: another shop
// writes the model without it. It is set apart from the model words when the title still names the model by itself
// (a real word of 4+ letters is left: MISERICORDIA, COBRA, RANGE). A code that IS the model (MH40, P20 V2) stays.
const ACC = new Set(['SHEATH', 'HOLSTER', 'POUCH', 'CASE', 'COVER', 'SCABBARD', 'MOUNT', 'ΘΗΚΗ', 'ΘΗΚΕΣ']);
function titleCodesOf(name, sku, keys) {
  const own = U.normSku(sku || '');
  const found = [];
  for (const t of tokensOf(name)) {
    const n = ntok(t);
    if (n.length < 4 || !/\d/.test(n) || !/[A-Z]/.test(n) || SPEC.test(n) || !codeTokens(t, '').length) continue; // (1-8X0.98-1.25 = a magnification, no code)
    // (our own code: 6+ characters — a short one is usually the model itself: MH40, P35I, UL109, XQ35)
    if ((own.length >= 6 && n === own) || (t.match(/[-./]/g) || []).length >= 2) found.push({ raw: t, n, code: codeBase(t) });
  }
  if (!found.length) return EMPTY;
  // (the words after ΓΙΑ / FOR name what it is FOR — «ΦΟΡΤΙΣΤΗΣ … UL109 ΓΙΑ LEICA» — not the model)
  const toks = tokensOf(name).map(ntok), forAt = toks.findIndex((t, i) => i > 0 && (t === 'ΓΙΑ' || t === 'FOR'));
  const after = new Set(forAt >= 0 ? toks.slice(forAt + 1) : []);
  const rest = keys.filter((k) => !found.some((x) => x.n === k) && !after.has(k));
  const named = rest.some((k) => /^[A-Z]{4,}$/.test(k) && !MODIFIERS.has(k) && !WEAK.has(k));
  return named ? found : EMPTY;
}
const notWords = (keys, tc) => (tc.length ? keys.filter((k) => !tc.some((x) => x.n === k)) : keys);
/** What a description says of a sheath / holster: included | not | '' (nothing said). Never a word of the model. */
function packageOf(desc) {
  const d = U.stripTonos(String(desc || '')).toLowerCase();
  if (!d) return '';
  const W = '(?:sheath|holster|scabbard|θηκη)';
  if (new RegExp(W + '[^.;]{0,30}(?:not included|δεν περιλαμβαν)|(?:without|χωρις) (?:a |the )?' + W + '|(?:not included|δεν περιλαμβανεται)[^.;]{0,20}' + W).test(d)) return 'not';
  if (new RegExp(W + '[^.;]{0,40}(?:included|περιλαμβαν)|(?:supplied|comes|delivered|shipped) with (?:a |an |the )?[^.;]{0,30}' + W + '|(?:includes?|including|περιλαμβανει|μαζι με)[^.;]{0,30}' + W).test(d)) return 'included';
  return '';
}
const SHEATH_STEMS = ['ΘΗΚ', 'SHEA', 'HOLS', 'SCAB'].map((w) => U.foldKey(w));
const isSheath = (st) => SHEATH_STEMS.some((x) => st.startsWith(x));
/** The codes a description writes (0479/BLK/CIV): only as codes, never as words of a model. */
function descCodes(desc) {
  const out = new Map();
  for (const t0 of U.greekUpper(String(desc || '')).split(/[\s,;:()\[\]«»"']+/)) {
    const t = t0.replace(/^[-./]+|[-./]+$/g, '');
    const n = U.normSku(t);
    if (n.length >= 5 && /\d/.test(n) && /[A-Z]/.test(n) && !SPEC.test(n) && !out.has(n)) out.set(n, { raw: t, n, code: codeBase(t) });
  }
  return out;
}
/**
 * (8/12) What of a page's description is kept with an offer, so that «Γιατί;» reads it as the research did: ONLY the
 * sentences the matching reads (a code; a sheath / holster included or not), in order, up to `max` characters (1500).
 * The matching reads nothing else of a description (no model words), so the decision stays the same; '' = nothing to keep.
 */
function descEvidence(desc, max) {
  const lim = max || 1500;
  const d = String(desc || '').replace(/\s+/g, ' ').trim();
  if (!d) return '';
  const says = (x) => descCodes(x).size > 0 || /sheath|holster|scabbard|θ[ηή]κ/i.test(x);
  let out = '';
  for (let x of d.split(/(?<=[.;!?])\s+/)) {
    if (!says(x)) continue;
    if (!/[.;]$/.test(x)) x += '.';
    if (out.length + x.length + 1 > lim) break;
    out += (out ? ' ' : '') + x;
  }
  return out;
}
/** «KYDEX SHEATH FOR MISERICORDIA»: an accessory FOR a product → the words after FOR / ΓΙΑ (null otherwise). */
function accessoryFor(seq) {
  const i = seq.findIndex((t, j) => j > 0 && (t === 'FOR' || t === 'ΓΙΑ'));
  if (i < 0 || !seq.slice(0, i).some((t) => ACC.has(t))) return null;
  return new Set(seq.slice(i + 1));
}

/** Everything about one of OUR products that the matching needs. extra: { ean } known from a supplier. */
function features(p, extra) {
  const toks = tokensOf(p.name);
  const up = toks.join(' ');
  const keys0 = keyTokens(p.name, p.brand);
  const tcodes = titleCodesOf(p.name, p.sku, keys0);
  const keys = notWords(keys0, tcodes);
  const sku = U.normSku(p.sku || '');
  let colors = colorsOf(toks);
  // a colour kept as an attribute of the product counts like a colour in its title (not for products sold in many colours)
  if (!colors.size && Array.isArray(p.attrs)) {
    const a = p.attrs.find((x) => /χρωμ|χρώμ|colou?r/i.test(x.name || '') && !x.variation && (x.terms || []).length === 1);
    if (a) colors = colorsOf(tokensOf(a.terms[0]));
  }
  const first = toks[0] || '';
  return {
    name: p.name, price: p.price || 0, brand: p.brand || '', bt: brandTokens(p.brand), brandKey: U.foldKey(p.brand || ''),
    keys, alpha: keys.filter((k) => /[A-Z]/.test(k)), digits: keys.filter((k) => /\d/.test(k)), codes: codeTokens(p.name, ''), keys0,
    sku: sku.length >= 6 || (/\d/.test(sku) && /[A-Z]/.test(sku) && sku.length >= 4) ? sku : '',
    code: codeBase(p.sku), gtin: gtinOf((extra && extra.ean) || p.ean || p.gtin), nameKey: ' ' + U.foldKey(p.name) + ' ',
    kind: /^[Α-Ω]{4,}$/.test(first) ? first : '', bundle: toks.some((t) => BUNDLE.test(ntok(t))), parts: partsOfName(toks, p.name), img: imageKey((p.images || [])[0] || p.thumb),
    group: (() => { const g = typeGroupsOf(toks.slice(0, 1)); return g.size ? [...g][0] : -1; })(),
    groups: typeGroupsOf(toks), colors, used: USED.test(up), flags: flagsOf(up),
    women: WOMEN.test(up), kids: KIDS.test(up),
    src: p, extra: extra || null, tokSet: new Set(toks.map(ntok).filter(Boolean)), seq: toks.map(ntok),
    // (7/12) the maker's part number (a code of the MODEL, never of the variant) · the codes set apart from the title
    mpn: U.normSku(p.mpn || ''), tcodes, acc: toks.some((t) => ACC.has(ntok(t))), accFor: accessoryFor(toks.map(ntok)),
  };
}
/**
 * Our product has no brand, but their brand is written in our title as well (RIO, XTAR, LAMBRO…): then that IS our
 * brand — the two titles agree on it — and the matching goes on as for a product with a brand (memoized per brand).
 */
function withTheirBrand(f, brand) {
  if (f.bt.length || !brand || !f.src) return null;
  const bt = brandTokens(brand);
  if (!bt.length || bt.join('').length < 3 || !bt.every((t) => f.tokSet.has(t))) return null;
  f._wb = f._wb || new Map();
  const k = U.foldKey(brand);
  if (!f._wb.has(k)) { const g = features(Object.assign({}, f.src, { brand }), f.extra); g.brandFromTitle = brand; f._wb.set(k, g); }
  return f._wb.get(k);
}
/** The same for a competitor product (computed once per catalog). */
function candFeatures(c) {
  const toks = tokensOf(c.n);
  const up = toks.join(' ');
  const first = toks[0] || '';
  const keys0 = keyTokens(c.n, c.b);
  const tcodes = titleCodesOf(c.n, c.s, keys0);
  const seq = toks.map(ntok);
  // (7/12) what the page says beside its title: the description (codes, what comes in the box — never model words),
  // its variants (the colours a model page offers), where its code comes from (a shop's code ≠ the maker's)
  const vcols = new Set();
  for (const v of c.v || []) for (const x of colorsOf(tokensOf(String((v && (v.color || v.name)) || '')))) vcols.add(x);
  return {
    tcodes, dcodes: c.d ? descCodes(c.d) : null, pkg: c.d ? packageOf(c.d) : '', vcols, from: String(c.f || ''), accFor: accessoryFor(seq), acc: seq.some((t) => ACC.has(t)),
    set: tokenSet(c.n, c.s), keys: notWords(keys0, tcodes), keys0, groups: typeGroupsOf(toks), brandKey: U.foldKey(c.b || ''), nameKey: ' ' + U.foldKey(c.n) + ' ',
    sku: U.normSku(c.s || ''), women: WOMEN.test(up), kids: KIDS.test(up), colors: colorsOf(toks), used: USED.test(up),
    codes: codeTokens(c.n, ''), flags: flagsOf(up),
    // proof beyond the words: the code (and the maker's part number), the EAN, what kind it says it is, sets, what comes with it
    code: codeBase(c.s), mpn: c.m ? codeBase(c.m) : null, gtin: gtinOf(c.g), gtins: c.gs && c.gs.length ? new Set(c.gs.map(gtinOf).filter(Boolean)) : null, kind: /^[Α-Ω]{4,}$/.test(first) ? first : '',
    bundle: toks.some((t) => BUNDLE.test(ntok(t))), parts: partsOfName(toks, c.n), img: imageKey(c.i), seq,
  };
}

/**
 * Is a competitor product the same as ours?  → { match: exact|similar|none, score 0..1, why }
 * exact = same brand and every model word/code of ours is there, no extra version word, same type, same gender,
 * a believable price. similar = probably, but something is missing → the user decides.
 */
function compare(f, cand, cf) { return annotate(f, cand, cf, compareCore(f, cand, cf)); }
/**
 * (7/12, real catalogs: SPYDERCO «MATRIARCH 2 FRN … C12SBK2» ⇄ «PACIFIC SALT 2 FRN … C91PBBK2» became «similar» once the
 * codes were set apart) both titles write a code, none shared, none of one base: the codes are kept as model words, as
 * before — they speak against the match. A code set apart only helps where the other title writes no other code.
 */
function unrelatedTitleCodes(f, cf) {
  if (!(f.tcodes.length || cf.tcodes.length)) return false;
  const bases = (x) => x.codes.map((c) => codeBase(c)).concat([x.code], x.tcodes.map((t) => t.code)).filter(Boolean).map((c) => c.base);
  const a = bases(f), b = bases(cf);
  if (a.some((x) => b.includes(x)) || f.codes.some((c) => cf.set.has(c))) return false; // a code / a base shared: related
  // (our code set apart from our title, their code field another code of the same shape: K05031 ⇄ K05001)
  if ((f.tcodes.length && codeClash(f.code, cf.code)) || (cf.tcodes.length && codeClash(cf.code, f.code))) return true;
  return f.codes.length > 0 && cf.codes.length > 0;
}
const asBefore = (x) => (x.tcodes.length ? Object.assign({}, x, { keys: x.keys0, alpha: x.alpha ? x.keys0.filter((k) => /[A-Z]/.test(k)) : undefined, digits: x.digits ? x.keys0.filter((k) => /\d/.test(k)) : undefined, tcodes: EMPTY }) : x);
// (a SET / KIT is often the product itself — ΣΕΤ ΚΑΘΑΡΙΣΜΟΥ; an offer pack / combo is what a shop put together)
const offerPack = (x) => (x.seq || []).some((t) => /^(ΠΑΚΕΤΟ|COMBO|BUNDLE|ΠΡΟΣΦΟΡΑΣ)$/.test(t));
function compareCore(f, cand, cf) {
  if (unrelatedTitleCodes(f, cf)) { f = asBefore(f); cf = asBefore(cf); }
  // no brand on our side: theirs, if our title says it too
  if (!f.bt.length && cand && cand.b) {
    const g = withTheirBrand(f, cand.b);
    if (g) { const r = compare(g, cand, cf); if (r && r.ev && r.match !== 'none') r.ev = r.ev.concat(['μάρκα στον τίτλο μας: ' + g.brandFromTitle]); return r; }
  }
  // ---- (2/12 Product Intelligence) the BRAND FIELDS of the two sides, before any word of a title ----
  // Two different brands in the fields (not one brand written two ways, not maker / distributor / line of the other in
  // the registry, not a shop's own house name) are two products — a similar title never makes them one. With the same
  // EAN or the same whole code, or with their TITLE naming our brand, it is a CONFLICT for a person: never chosen alone.
  {
    const Bx = require('./brands');
    // (10/12, owner's PC: «το πεδίο λέει false») a page's empty value written as a word is no brand
    const theirField = cand && cand.b && !JUNK_BRAND.test(String(cand.b)) ? String(cand.b) : '';
    const house = (v) => Bx.HOUSE.test(Bx.sq(v));
    const differ = !!(f.brand && theirField && !house(f.brand) && !house(theirField) && f.brandKey !== cf.brandKey && !sameBrand(f.brand, theirField) && !Bx.same(f.brand, theirField, { maker: true }) && Bx.coreKey(f.brand) !== Bx.coreKey(theirField));
    if (differ) {
      const gtinSame = !!(f.gtin && ((cf.gtin && f.gtin === cf.gtin) || (cf.gtins && cf.gtins.has(f.gtin))));
      const skuSame = !!(f.sku && cf.sku && f.sku === cf.sku);
      const titleOurs = f.bt.length > 0 && f.bt.every((b) => cf.set.has(b));
      if (gtinSame) return { match: 'similar', conflict: 'ean-brand', score: 0.6, how: 'ean', why: `Ίδιο EAN (${f.gtin}) αλλά άλλη μάρκα: εμείς ${f.brand}, εκείνοι ${theirField} — σύγκρουση, θέλει έλεγχο (ένα κατάστημα μπορεί να έχει λάθος EAN ή λάθος μάρκα)`, ev: ['ίδιο EAN ' + f.gtin, `άλλη μάρκα στο πεδίο («${theirField}»)`] };
      if (skuSame) return { match: 'similar', conflict: 'sku-brand', score: 0.5, how: 'sku', why: `Ίδιος κωδικός (${f.sku}) αλλά άλλη μάρκα: εμείς ${f.brand}, εκείνοι ${theirField} — σύγκρουση, θέλει έλεγχο`, ev: ['ίδιος κωδικός', `άλλη μάρκα στο πεδίο («${theirField}»)`] };
      if (titleOurs) return { match: 'similar', conflict: 'brand-field', score: 0.4, how: 'words', why: `Αντίφαση στη μάρκα τους: το πεδίο λέει ${theirField}, ο τίτλος γράφει ${f.brand} — δεν διαλέγω μόνος μου`, ev: [`πεδίο μάρκας: ${theirField}`, `τίτλος: ${f.brand}`] };
      return { match: 'none', score: 0, why: `Άλλη μάρκα: εμείς ${f.brand}, εκείνοι ${theirField}`, ev: [`άλλη μάρκα στο πεδίο («${theirField}»)`] };
    }
  }
  const brandOk = f.bt.length ? (f.bt.some((b) => cf.set.has(b)) || (f.brandKey && (cf.brandKey === f.brandKey || cf.nameKey.includes(' ' + f.brandKey + ' '))) || sameBrand(f.brandKey, cf.brandKey)) : false;
  const sameGtin = !!(f.gtin && ((cf.gtin && f.gtin === cf.gtin) || (cf.gtins && cf.gtins.has(f.gtin))));
  if (f.bt.length && cf.brandKey && !brandOk) {
    // another brand written on their page — but the same valid EAN: the EAN is checked first. With a model word of ours
    // in their title it is the same product (the shop wrote the brand its own way: «Sturm» for MIL-TEC); without one,
    // only «similar»: a shop may have copied a wrong EAN — the person decides
    if (sameGtin) {
      const shared = f.keys.filter((k) => cf.set.has(k) && /[A-Z]{3}/.test(k) && !MODIFIERS.has(k) && !WEAK.has(k));
      if (shared.length) return { match: 'exact', score: 1, why: '', how: 'ean', ev: ['ίδιο EAN ' + f.gtin, `η μάρκα γράφεται αλλιώς εκεί («${cf.b || cf.brandKey}»)`, 'λέξεις μοντέλου: ' + shared.join(' ')] };
      return { match: 'similar', score: 0.6, why: `Ίδιο EAN (${f.gtin}) αλλά άλλη μάρκα («${cf.b || cf.brandKey}») και καμία κοινή λέξη μοντέλου: έλεγξέ το`, how: 'ean', ev: ['ίδιο EAN ' + f.gtin, 'άλλη μάρκα'] };
    }
    return { match: 'none', score: 0 }; // another brand
  }
  // the same EAN is the same product, whatever the titles say
  if (f.gtin && cf.gtin && f.gtin === cf.gtin) {
    const cl = knownClash(f, cf);
    if (cl) return { match: 'similar', conflict: 'ean-variant', model: 'same', variant: 'unknown', score: 0.6, how: 'ean', why: `Ίδιο EAN (${f.gtin}) αλλά ${cl} — αντίφαση, θέλει έλεγχο (ένα από τα δύο είναι λάθος)`, ev: ['ίδιο EAN ' + f.gtin, cl] };
    return { match: 'exact', score: 1, why: '', how: 'ean', ev: ['ίδιο EAN ' + f.gtin] };
  }
  // … also the EAN of one of their sizes / colours (a product of theirs with an EAN per variant)
  if (f.gtin && cf.gtins && cf.gtins.has(f.gtin) && (!f.bt.length || brandOk || !cf.brandKey)) return { match: 'exact', score: 1, why: '', how: 'ean', ev: ['ίδιο EAN ' + f.gtin + ' (ενός μεγέθους/χρώματος)'] };
  // (7/12) an accessory FOR our product («KYDEX SHEATH FOR MISERICORDIA») — or ours for theirs — is another product,
  // whatever model words the two titles share
  {
    const named = (ks, set) => ks.some((k) => /^[A-Z]{4,}$/.test(k) && !MODIFIERS.has(k) && !WEAK.has(k) && set.has(k));
    if (!f.acc && cf.accFor && named(f.keys, cf.accFor)) return { match: 'none', score: 0, why: 'Εκείνοι πουλάνε αξεσουάρ για το μοντέλο (θήκη / βάση …), όχι το ίδιο προϊόν', ev: [], model: 'different' };
    if (!cf.acc && f.accFor && named(cf.keys, f.accFor)) return { match: 'none', score: 0, why: 'Το δικό μας είναι αξεσουάρ για το μοντέλο τους, όχι το ίδιο προϊόν', ev: [], model: 'different' };
  }
  // the same code: whole, or the same base with the brand agreeing (K01014-1755507139 = K01014)
  // (not when a title names another code of the same shape than its own code field: «… BDU ARCTIC PANTS K05068» filed
  // under K05001 — one of the two is wrong, so the code proves nothing)
  const skuFull = !!(f.sku && cf.sku && f.sku === cf.sku);
  // (nor when the tails name different prints / versions of one base: K09012-SH «ΣΠΑΡΤΙΑΤΗΣ» is not K09012-01 «BLANK»)
  const theirCode = codeSame(f.code, cf.code) ? cf.code : codeSame(f.code, cf.mpn) ? cf.mpn : null;
  // (nor when both codes name a variant and the variants differ: K13079-01 is not K13079-06)
  // (a size written after the colour number — K13079-01-42 ⇄ K13079-01 — is the same colour: no clash; 1/12 review)
  const vPrefix = (a, b) => (a + '-').startsWith(b + '-') || (b + '-').startsWith(a + '-');
  const vClash = !!(theirCode && f.code.vtail && theirCode.vtail && f.code.vtail !== theirCode.vtail && !vPrefix(f.code.vtail, theirCode.vtail));
  // ((7/12) an ending of one letter that differs — GE.250.E / GE.250.K — still proves the MODEL here; the variant is
  //  judged below, «codeDiff»: never «the same» with endings that differ)
  let baseHit = brandOk && !!theirCode && f.code.tail === theirCode.tail && !vClash && !titleCodeClash(f.code, f.codes) && !titleCodeClash(cf.code, cf.codes);
  const hit = f.keys.filter((k, i) => cf.set.has(k) || (i + 1 < f.keys.length && cf.set.has(k + f.keys[i + 1])) || (i > 0 && cf.set.has(f.keys[i - 1] + k))); // BODY SHOCK = BODYSHOCK
  // the same base code under two different model names (CREST TRUCKER / TRIAD): one of the shops filed it wrong — the person decides
  const named = (ks) => ks.some((k) => /^[A-Z]{4,}$/.test(k) && !MODIFIERS.has(k) && !WEAK.has(k));
  const nameClash = baseHit && !skuFull && !hit.length && named(f.keys) && named(cf.keys.filter((k) => !f.bt.includes(k)));
  // … or one base with another print / edition on each side (FEARLESS WARRIOR / BLANK)
  const isNamed = (k) => /^[A-Z]{4,}$/.test(k) && !MODIFIERS.has(k) && !WEAK.has(k);
  const missN = f.keys.filter((k) => !hit.includes(k) && isNamed(k));
  const extraN = cf.keys.filter((k) => isNamed(k) && !f.keys.includes(k) && !f.bt.includes(k) && !f.keys.some((o, i) => k === o + (f.keys[i + 1] || '')));
  const editionClash = baseHit && !skuFull && !nameClash && missN.length > 0 && extraN.length > 0;
  if (nameClash || editionClash) baseHit = false;
  // the same model code but two different EANs (both real): another size, pack or edition of the model — the person decides
  const eanClash = baseHit && !skuFull && f.gtin && cf.gtin && f.gtin !== cf.gtin && !(cf.gtins && cf.gtins.has(f.gtin));
  if (eanClash) return { match: 'similar', score: 0.7, why: `Ίδιος κωδικός μοντέλου (${f.code.base}) αλλά άλλο EAN: ίσως άλλο μέγεθος / συσκευασία`, how: 'sku', ev: ['ίδιος κωδικός μοντέλου', 'ίδια μάρκα'] };
  // (7/12) our WHOLE code written in their description (no code field of theirs saying otherwise, no other code of the
  // same model there): the same product by its code — the description gives codes only, never words of the model
  let descHit = null;
  // ((8/12) or the code our title writes — C218047901 with «0479/SW/Civ» in the title — whole in their description)
  if (!skuFull && cf.dcodes && cf.dcodes.size && brandOk && hit.some((k) => /[A-Z]{3}/.test(k))) {
    for (const [n, code] of [[f.sku, f.code]].concat(f.tcodes.map((x) => [x.n, x.code]))) {
      if (!n || n.length < 5 || !cf.dcodes.has(n) || (cf.sku && cf.sku !== n)) continue;
      const others = [...cf.dcodes.values()].some((x) => x.n !== n && x.code && code && x.code.base === code.base);
      if (!others) { descHit = cf.dcodes.get(n); break; }
    }
  }
  // (7/12) the maker's part number: the same MODEL (evidence), never the variant
  const theirMpn = U.normSku(cand.m || '');
  const mpnHit = !!(f.mpn && f.mpn.length >= 5 && (theirMpn === f.mpn || cf.sku === f.mpn));
  // (8/12, real catalogs: our SKU is C218047901 and the shop's code 0479/SW/Civ is written ONLY in our title) the code our
  // title writes, whole, is their code: the same SOURCE code — proof as a shop's code, the colours still checked below
  const titleHit = !skuFull && !baseHit && !descHit && brandOk && cf.sku && cf.sku.length >= 5 ? f.tcodes.find((x) => x.n === cf.sku) || null : null;
  const skuHit = skuFull || baseHit || !!descHit || !!titleHit;
  const ratio = f.keys.length ? hit.length / f.keys.length : 0;
  if (nameClash) return { match: 'similar', score: 0.6, why: `Ίδιος κωδικός μοντέλου (${f.code.base}) αλλά άλλο όνομα: έλεγξέ το`, how: 'sku', ev: ['ίδιος κωδικός μοντέλου', 'ίδια μάρκα'] };
  if (editionClash) return { match: 'similar', score: 0.7, why: `Ίδιος κωδικός μοντέλου (${f.code.base}) αλλά άλλο σχέδιο / έκδοση: εμείς «${missN.slice(0, 2).join(' ')}», εκείνοι «${extraN.slice(0, 2).join(' ')}»`, how: 'sku', ev: ['ίδιος κωδικός μοντέλου', 'ίδια μάρκα'] };
  if (!brandOk && !skuHit) {
    // our product has no brand: at most "similar", and only when every model word is there
    if (!f.bt.length && ratio === 1 && f.keys.length >= 2 && (f.group < 0 || !cf.groups.size || cf.groups.has(f.group))) return { match: 'similar', score: 0.5, why: 'Το δικό μας προϊόν δεν έχει μάρκα', how: 'words' };
    return { match: 'none', score: 0 };
  }
  const codeHit = f.codes.some((c) => cf.set.has(c));
  const digitsOk = f.digits.every((k) => cf.set.has(k));
  const alphaOk = !f.alpha.length || f.alpha.some((k) => cf.set.has(k));
  // (8/12) the maker's part number on both sides: the MODEL is the same even when the titles share no word — «similar»,
  // the variant unknown (never «none» by the words, never «the same» by the MPN alone)
  const mpnOnly = mpnHit && !skuHit && !codeHit && (!alphaOk || !hit.length);
  if (!skuHit && !codeHit && !mpnHit && (!alphaOk || !hit.length)) return { match: 'none', score: Math.round(ratio * 100) / 100 };
  // their model words that we do not have
  const ourSet = new Set(f.keys0 || f.keys); // (7/12) our code set apart from the model words, written in their title: no «extra» word
  const brandSet = new Set(f.bt);
  // (10/12 audit: «Holosun HS510C Red Dot» was only «similar» to «ΣΚΟΠΕΥΤΙΚΟ HOLOSUN HS510C») «RED DOT» / «GREEN DOT» is
  // what the product IS (a sight), not another model word — only after a colour word, so a model named DOT still counts
  const dotKind = (k) => k === 'DOT' && cf.seq && cf.seq.some((t, i) => t === 'DOT' && i > 0 && colourOfTok(cf.seq[i - 1]));
  // (10/12, owner's PC: NITECORE TIP SE was «similar» in 9 shops of 10 because their title adds «Rechargeable» / «700lm»)
  // a word that DESCRIBES the product (rechargeable, waterproof, lumens…) or the lumens of a lamp when our title writes none
  // are no model word: not «extra». Lumens we DO write (our 500LM, their 700LM) still count, and so does every other spec (20L / 36L); a modifier
  // (PRO, MINI, SE…) and another model code are still checked below as before.
  const ourUnits = new Set([...ourSet].map((o) => (String(o).match(SPEC) ? String(o).replace(/^[\d.,]+/, '') : '')).filter(Boolean));
  const specOnly = (k) => { const u = SPEC.test(k) ? k.replace(/^[\d.,]+/, '') : /^\d+$/.test(k) && cf.seq ? UNIT_WORD[cf.seq[cf.seq.indexOf(k) + 1]] || '' : ''; return !!u && LOOSE_UNITS.has(u) && !ourUnits.has(u); };
  const extra = cf.keys.filter((k) => !ourSet.has(k) && !brandSet.has(k) && !dotKind(k) && !DESCRIBES.has(k) && !specOnly(k) && ![...ourSet].some((o) => o.length >= 3 && k.length >= 3 && (o.includes(k) || k.includes(o))));
  const theirKeys = cf.keys.filter((k) => !brandSet.has(k));
  const back = theirKeys.length ? (theirKeys.length - extra.length) / theirKeys.length : 1;
  // different kind of product (shirt vs pants, pouch vs bag): not the same, whatever the model words say
  if (f.groups.size && cf.groups.size && ![...f.groups].some((g) => cf.groups.has(g))) return { match: 'none', score: 0 };
  const groupsDiffer = f.groups.size && cf.groups.size && ([...f.groups].some((g) => !cf.groups.has(g)) || [...cf.groups].some((g) => !f.groups.has(g)));
  let match = 'none', why = '';
  if (skuHit) match = 'exact';
  else if (codeHit && digitsOk && ratio >= 0.75) match = 'exact';
  else if (ratio === 1 && f.keys.length >= 1) match = 'exact';
  // ((7/12) «similar» from part of the words: our code set apart still counts as a word they do not have — otherwise
  //  «RONIN 2 G-10 … FB09GP2» ⇄ «MILITARY 2 G10» would be «similar» by «2 G10» alone)
  else if ((f.keys0 && f.keys0.length > f.keys.length ? (hit.length + f.tcodes.filter((x) => cf.set.has(x.n)).length) / f.keys0.length : ratio) >= 0.6 || codeHit) { match = 'similar'; why = 'Λείπει από τον τίτλο τους: ' + f.keys.filter((k) => !cf.set.has(k)).slice(0, 3).join(' '); }
  if (mpnOnly || (match === 'none' && mpnHit)) { match = 'similar'; why = 'Ίδιος κωδικός μοντέλου κατασκευαστή (MPN), αλλά οι τίτλοι διαφέρουν: η παραλλαγή δεν επιβεβαιώνεται'; }
  if (match === 'none') return { match, score: Math.round(ratio * 100) / 100 };
  // (7/12) the answer in three parts: the MODEL (same / unknown), the VARIANT, what comes in the box (package)
  let model = match === 'exact' ? 'same' : '', variant = '', pkg = '';
  const missing = f.keys.filter((k) => !cf.set.has(k));
  // (7/12) a code their title writes (set apart from their model words) that is not ours and not of our model's base:
  // another code — as when it was one of their model words
  const ourBases = [f.code].concat(f.tcodes.map((x) => x.code)).filter(Boolean).map((x) => x.base);
  const tcOther = cf.tcodes.find((x) => !f.codes.includes(x.n) && !f.tokSet.has(x.n) && x.n !== f.sku && !(x.code && ourBases.includes(x.code.base)));
  if (match === 'exact' && !skuHit) {
    const mod = extra.find((k) => MODIFIERS.has(k));
    const lost = missing.find((k) => MODIFIERS.has(k));
    const code = extra.find((k) => cf.codes.includes(k) || /^[A-Z]{1,3}\d{1,3}[A-Z]?$/.test(k));
    // (1/12 audit: «… - F» matched «ΥΦΑΣΜΑ - F») one letter names no model; M4 / G17 (with a number) do
    const realHit = hit.some((k) => !MODIFIERS.has(k) && !WEAK.has(k) && /[A-Z]/.test(k) && (k.length >= 3 || /\d/.test(k)) && !SPEC.test(k) && !/^\d+[A-Z]{1,2}$/.test(k)); // a size or capacity (100L, 20MM) names no model
    if (mod) { match = 'similar'; why = `Έχει επιπλέον «${mod}» (άλλη έκδοση;)`; }
    else if (lost) { match = 'similar'; why = `Δεν έχει το «${lost}» (άλλη έκδοση;)`; }
    else if (code) { match = 'similar'; why = `Έχει άλλο κωδικό μοντέλου «${code}»`; }
    else if (tcOther) { match = 'similar'; why = `Έχει άλλο κωδικό μοντέλου «${tcOther.raw}»`; }
    // only general words (ASSAULT MOLLE SMALL): together they still name one model when ALL of them are there, three
    // or more, with the same brand, the same colour named on both sides and nothing more in their title
    else if (!realHit && !codeHit && ratio === 1 && f.keys.length >= 3 && brandOk && !extra.length && f.colors.size && cf.colors.size) {
      const same = [...f.colors].every((c) => cf.colors.has(c)) && [...cf.colors].every((c) => f.colors.has(c));
      if (!same) { match = 'family'; why = `Ίδιο μοντέλο, άλλη παραλλαγή: εκείνοι ${[...cf.colors].join(' ')}, εμείς ${[...f.colors].join(' ')}`; }
    }
    else if (!realHit && !codeHit) { match = 'similar'; why = 'Ταιριάζουν μόνο γενικές λέξεις/νούμερα (' + hit.join(' ') + ')'; }
    else if (missing.some((k) => /\d/.test(k) || (k.length <= 4 && /^[A-Z]+$/.test(k)))) { match = 'similar'; why = 'Δεν έχει το «' + missing.find((k) => /\d/.test(k) || k.length <= 4) + '» (άλλη έκδοση;)'; }
    else if (missing.length && extra.length) { match = 'similar'; why = `Εμείς «${missing.slice(0, 2).join(' ')}», εκείνοι «${extra.slice(0, 2).join(' ')}»`; }
    else if (extra.length && back < 0.75) { match = 'similar'; why = 'Ο τίτλος τους έχει κι άλλες λέξεις: ' + extra.slice(0, 3).join(' '); }
    else if (groupsDiffer) { match = 'similar'; why = 'Άλλο είδος;'; }
    else if (back < 0.5 && extra.length >= 2) { match = 'similar'; why = 'Ο τίτλος τους έχει κι άλλες λέξεις μοντέλου: ' + extra.slice(0, 3).join(' '); }
    if (match !== 'exact') model = match === 'family' ? 'same' : '';
  }
  if (match === 'exact' && !skuHit) {
    const fi = f.flags.findIndex((v, i) => (FLAGS[i][2] ? v * cf.flags[i] === -1 : v !== cf.flags[i]));
    if (fi >= 0) { match = 'similar'; why = 'Διαφέρει: ' + FLAGS[fi][1]; model = ''; }
  }
  // what comes with it: «ΜΕ ΘΗΚΗ» on one side only. The standard sheath that their description says is INCLUDED is
  // the same box (package = standard); «not included» = another box; an extra one (+ KYDEX SHEATH) = another box
  const partMissing0 = f.parts.find((st) => !cf.nameKey.includes(' ' + st));
  const partExtra = cf.parts.find((st) => !f.nameKey.includes(' ' + st));
  const stdIncluded = !!(partMissing0 && isSheath(partMissing0) && cf.pkg === 'included' && !partExtra);
  const partMissing = stdIncluded ? null : partMissing0;
  pkg = partExtra ? 'extra' : partMissing0 ? (stdIncluded ? 'standard' : cf.pkg === 'not' && isSheath(partMissing0) ? 'different' : 'unknown') : f.parts.length && cf.parts.length ? 'same' : '';
  // ---- proof against: things that make two products with the same words different products ----
  if (match === 'exact' && !skuHit) {
    const colourOnly = f.colors.size && cf.colors.size && [...f.colors].some((c) => !cf.colors.has(c)) && [...cf.colors].some((c) => !f.colors.has(c));
    // one model code, two variant numbers: the colour differs → the same family; otherwise another size / pack / edition
    if (vClash && colourOnly) { match = 'family'; variant = 'different'; why = `Ίδιο μοντέλο, άλλη παραλλαγή: εκείνοι ${[...cf.colors].join(' ')} (-${theirCode.vtail}), εμείς ${[...f.colors].join(' ')} (-${f.code.vtail})`; }
    else if (vClash) { match = 'similar'; variant = 'different'; why = `Ίδιος κωδικός μοντέλου, άλλη παραλλαγή: εμείς -${f.code.vtail}, εκείνοι -${theirCode.vtail} (άλλο χρώμα / μέγεθος / συσκευασία;)`; }
    // two codes of one model that differ where the colour differs (PL-RCN-CD-11 coyote / -02 olive): the same family
    else if (codeClash(f.code, cf.code) && colourOnly) { match = 'family'; variant = 'different'; why = `Ίδιο μοντέλο, άλλη παραλλαγή: εκείνοι ${[...cf.colors].join(' ')} (${cf.code.base}), εμείς ${[...f.colors].join(' ')} (${f.code.base})`; }
    else if (codeClash(f.code, cf.code)) { match = 'similar'; model = ''; why = `Άλλος κωδικός: εμείς ${f.code.base}, εκείνοι ${cf.code.base}`; }
    else if (f.gtin && cf.gtin && f.gtin !== cf.gtin) { match = 'similar'; model = ''; why = 'Άλλο EAN'; }
    else if (f.bundle !== cf.bundle) { match = 'similar'; pkg = 'different'; model = ''; why = cf.bundle ? 'Εκείνοι πουλάνε σετ / πακέτο' : 'Εμείς πουλάμε σετ / πακέτο'; }
    // (10/12, owner's #130 «πακέτα — GAMO C-15 ΠΑΚΕΤΟ ΠΡΟΣΦΟΡΑΣ») a pack on both sides whose contents neither title names:
    // two shops' «offer packs» hold different things — without a code / EAN it is for a person, never counted by itself
    else if (offerPack(f) && offerPack(cf) && !f.parts.length && !cf.parts.length && !(f.gtin && f.gtin === cf.gtin)) { match = 'similar'; pkg = 'unknown'; why = 'Πακέτο και στα δύο, χωρίς να φαίνεται τι περιέχει: επιβεβαίωσε ότι είναι το ίδιο περιεχόμενο'; }
    else if (partMissing) { match = 'similar'; why = pkg === 'different' ? 'Εκείνοι γράφουν ότι η θήκη δεν περιλαμβάνεται (το δικό μας έχει θήκη)' : 'Το δικό μας έχει και κάτι ακόμα («με …») που δεν φαίνεται στο δικό τους'; }
    else if (partExtra) { match = 'similar'; why = 'Το δικό τους έχει και κάτι ακόμα («με …») που δεν έχει το δικό μας'; }
    else if (!codeHit && kindClash(f, cf)) { match = 'similar'; model = ''; why = `Άλλο είδος; Εμείς «${f.kind}», εκείνοι «${cf.kind}»`; }
  }
  // (1/12 audit) the base of a code (not the whole code) proves the MODEL, not the variant: a version word (PRO, MK2…)
  // or a set on one side only still makes it another product
  if (match === 'exact' && (baseHit || descHit || titleHit) && !skuFull) {
    const mod = extra.find((k) => MODIFIERS.has(k)) || missing.find((k) => MODIFIERS.has(k));
    if (mod) { match = 'similar'; variant = 'different'; why = `Ίδιος κωδικός μοντέλου αλλά «${mod}» μόνο στον έναν τίτλο (άλλη έκδοση;)`; }
    else {
      // (PACK / KIT name models too — ASSAULT PACK — so here only the words that always mean «several»)
      const several = (x) => (x.seq || []).some((t) => /^(SET|ΣΕΤ|ΠΑΚΕΤΟ|COMBO|BUNDLE|\dPACK)$/.test(t)); // (3X / X300 = magnification / a model: no)
      if (several(f) !== several(cf)) { match = 'similar'; pkg = 'different'; why = several(cf) ? 'Ίδιος κωδικός μοντέλου, εκείνοι πουλάνε σετ / πακέτο' : 'Ίδιος κωδικός μοντέλου, εμείς πουλάμε σετ / πακέτο'; }
    }
  }
  // (2/12, real catalogs: «ΖΑΚΕΤΑ PORTWEST F205 ΛΙΜΕΝΙΚΟ ΣΩΜΑ ΜΕ ΚΕΝΤΗΜΑ» was «exact» with «… ΣΩΦΡΟΝΙΣΤΙΚΗΣ ΥΠΗΡΕΣΙΑΣ ΜΕ
  // ΚΕΝΤΗΜΑ») an embroidery / print names WHOSE it is: another organisation on each side = another product
  const seqStr = (x) => ' ' + (x.seq || []).join(' ') + ' ';
  if (match === 'exact' && !skuFull && (EMB.test(seqStr(f)) || EMB.test(seqStr(cf)))) {
    const gw = (x) => new Set((x.seq || []).filter((w) => /^[Α-Ω]{4,}$/.test(w) && !EMB_COMMON.has(w)));
    const a = gw(f), b = gw(cf);
    const onlyA = [...a].filter((w) => !b.has(w)), onlyB = [...b].filter((w) => !a.has(w));
    if (onlyA.length && onlyB.length && b.size) { match = 'similar'; variant = 'different'; why = `Άλλο κέντημα / τύπωμα: εμείς «${onlyA.slice(0, 3).join(' ')}», εκείνοι «${onlyB.slice(0, 3).join(' ')}»`; }
  }
  if (f.used || cf.used) { if (f.used !== cf.used) { match = 'similar'; variant = 'different'; why = 'Μεταχειρισμένο / καινούργιο'; } }
  if (match === 'exact' && (f.women !== cf.women || f.kids !== cf.kids)) { match = 'similar'; variant = 'different'; why = f.women !== cf.women ? 'Γυναικείο / ανδρικό;' : 'Παιδικό;'; }
  // (7/12, after the edition / used / women checks: those say more) ONE model code, other endings (0479/SW/CIV ⇄ 0479/SW/D, GE.250.E ⇄ GE.250.K, K09011 ⇄ K09011-STR,
  // 1.3713.3 ⇄ 1.3713.3B1): the model is the same, the variant is NOT confirmed. An ending of documented meaning decides
  // (another version → not the same; a colour → the family); an unknown one leaves it «similar», variant unknown —
  // never «the same», never a conflict by itself. The colours of the titles still decide the family.
  let codeDiff = null;
  if (match === 'exact' && !skuFull) {
    const bk = brandCore(f.brand || cand.b || '');
    const ours = [f.code].concat(f.tcodes.map((x) => x.code)).filter(Boolean);
    const theirs = [cf.code].concat(cf.tcodes.map((x) => x.code)).filter(Boolean).map((x) => [x, '']);
    if (cf.dcodes) for (const x of cf.dcodes.values()) if (x.code && ours.some((a) => a.base === x.code.base)) theirs.push([x.code, 'περιγραφή']);
    const sameCode = ours.some((a) => theirs.some(([b]) => a.base === b.base && (a.letters || []).join('-') === (b.letters || []).join('-') && a.vtail === b.vtail));
    if (!sameCode) {
      for (const a of ours) { for (const [b, where] of theirs) { const d = endingsDiff(a, b, bk); if (d) { codeDiff = Object.assign(d, { where }); break; } } if (codeDiff) break; }
      // a code without a readable base, the one the other plus an ending (1.3713.3 ⇄ 1.3713.3B1, C230GP ⇄ C230GPWC)
      const ourSku = U.normSku((f.src && f.src.sku) || '');
      if (!codeDiff && ourSku && cf.sku && ourSku !== cf.sku) {
        const [s1, s2] = ourSku.length < cf.sku.length ? [ourSku, cf.sku] : [cf.sku, ourSku];
        const ext = s2.slice(s1.length);
        if ((s1.length >= 5 || (/^\d{3,}$/.test(s1) && /^[A-Z]/.test(ext))) && s2.startsWith(s1) && /[A-Z]/.test(ext) && ext.length <= 4 && !SIZE_SEG.test(ext) && !COLORS.has(ext)) codeDiff = { kind: 'unknown', ours: ourSku === s1 ? '(χωρίς κατάληξη)' : ext, theirs: ourSku === s1 ? ext : '(χωρίς κατάληξη)', base: s1, where: '' };
      }
    }
    if (codeDiff) {
      const [fc0, cc0] = variantColours(f, cf);
      const colClash = fc0.size && cc0.size && [...fc0].some((c) => !cc0.has(c)) && [...cc0].some((c) => !fc0.has(c));
      const at = (codeDiff.where ? ' (στην περιγραφή τους)' : '') + (codeDiff.rule && codeDiff.rule.status === PROVISIONAL ? ' — προσωρινός κανόνας από τίτλους του καταλόγου, όχι του κατασκευαστή' : '');
      model = 'same';
      if (colClash) { match = 'family'; variant = 'different'; why = `Ίδιο μοντέλο (${codeDiff.base}), άλλη παραλλαγή: εκείνοι ${[...cc0].join(' ')}, εμείς ${[...fc0].join(' ')}`; }
      else if (codeDiff.kind === 'version') { match = 'similar'; variant = 'different'; why = `Ίδιο μοντέλο (${codeDiff.base}), άλλη έκδοση από τον κωδικό: εμείς ${codeDiff.ours}, εκείνοι ${codeDiff.theirs}${at}`; }
      else if (codeDiff.kind === 'colour' && !(fc0.size && cc0.size)) { match = 'family'; variant = 'different'; why = `Ίδιο μοντέλο (${codeDiff.base}), άλλο χρώμα από τον κωδικό: εμείς ${codeDiff.ours}, εκείνοι ${codeDiff.theirs}${at}`; }
      else if (codeDiff.kind === 'colour') { match = 'similar'; variant = 'unknown'; why = `Ίδιο μοντέλο (${codeDiff.base}), άλλο χρώμα στον κωδικό (εμείς ${codeDiff.ours}, εκείνοι ${codeDiff.theirs}${at}) ενώ οι τίτλοι δεν διαφέρουν στο χρώμα — η παραλλαγή δεν επιβεβαιώνεται`; }
      else { match = 'similar'; variant = 'unknown'; why = `Ίδιο μοντέλο (${codeDiff.base}), άλλη κατάληξη κωδικού: εμείς ${codeDiff.ours}, εκείνοι ${codeDiff.theirs}${at} — άγνωστη σημασία, η παραλλαγή δεν επιβεβαιώνεται`; }
    }
  }
  // colours: the MODEL may be the same, the VARIANT is not. Each title names a colour the other does not (URBAN of
  // «URBAN LINE» on both sides proves nothing) → «the same family, another variant»: shown, never counted as the same
  // product (its price, code, EAN and photos are the other colour's) — unless the whole code or the EAN is the same
  let colour = 0;
  const [fCol, cCol] = variantColours(f, cf);
  if (fCol.size && cCol.size) {
    const onlyOurs = [...fCol].filter((c) => !cCol.has(c)), onlyTheirs = [...cCol].filter((c) => !fCol.has(c));
    const clash = onlyOurs.length > 0 && onlyTheirs.length > 0;
    colour = clash ? -1 : [...fCol].some((c) => cCol.has(c)) ? 1 : 0;
    if (clash && match === 'exact' && !skuFull) { match = 'family'; variant = 'different'; why = `Ίδιο μοντέλο, άλλη παραλλαγή: εκείνοι ${onlyTheirs.join(' ')}, εμείς ${onlyOurs.join(' ')}`; }
  }
  // (1/12 audit, real catalog: ANTONINI SICILIANO S / M / L — three products, three codes — were «exact») a size named
  // in both titles and different = another variant of the model
  // (1/12, real catalogs: «P211-GT4 [211CA-9-GT4]» ⇄ «P211-GT4 COYOTE [211CA-9-GT4-COY]», «SAS 45lt [D16010]» ⇄ «… ΠΑΡΑΛΛΑΓΗ
  // [D16010-CAMO]») only ONE title names a colour and both have a code that differs: the coloured one is another variant
  // (not when the code itself already proved the model: K01014-1755507139 = K01014)
  if (match === 'exact' && !skuFull && !baseHit && !titleHit && f.sku && cf.sku && f.sku !== cf.sku) {
    const [fc, cc] = variantColours(f, cf);
    if ((fc.size > 0) !== (cc.size > 0)) { match = 'similar'; variant = 'unknown'; if (!(theirCode || codeDiff)) model = ''; why = `Χρώμα μόνο στον ένα τίτλο (${[...fc, ...cc].join(' ')}) και άλλος κωδικός (${f.sku} / ${cf.sku}): ίσως άλλη παραλλαγή`; }
  }
  const sz = titleSizes;
  if (match === 'exact' && !skuFull && f.seq && cf.seq) {
    const a = sz(f.seq), b = sz(cf.seq);
    if (a.size && b.size && ![...a].some((x) => b.has(x))) { match = 'family'; variant = 'different'; why = `Ίδιο μοντέλο, άλλο μέγεθος: εκείνοι ${[...b].join(' ')}, εμείς ${[...a].join(' ')}`; }
  }
  // (8/12) a size written in a CODE (74369-019-L ⇄ 74369-019-XL; read only right after a variant number — FORCE-22-L is
  // no size): one model, one colour number, and the size decides the variant. Another size → another variant (never
  // «the same»); a size on one side only (the other code / title names none) → the variant is unknown, not the same;
  // the same size → the same variant. A title that names one size stands in for a code without one.
  let sizeOf = '';
  if (theirCode && f.code && !vClash && (f.code.size || theirCode.size) && f.code.vtail === theirCode.vtail) {
    const one = (x) => { const s = sz(x.seq); return s.size === 1 ? [...s][0] : ''; };
    const a = f.code.size || one(f), b = theirCode.size || one(cf);
    sizeOf = a && b ? (a === b ? 'same' : 'different') : 'unknown';
    if (!skuFull && (match === 'exact' || match === 'similar' || match === 'family')) {
      if (sizeOf === 'different') { if (match === 'exact') match = 'family'; variant = 'different'; why = match === 'family' && !why ? `Ίδιο μοντέλο (${f.code.base}), άλλο μέγεθος από τον κωδικό: εμείς ${a}, εκείνοι ${b}` : why || `Άλλο μέγεθος από τον κωδικό: εμείς ${a}, εκείνοι ${b}`; }
      else if (sizeOf === 'unknown' && match === 'exact') { match = 'similar'; variant = 'unknown'; why = `Ίδιο μοντέλο (${f.code.base}), μέγεθος μόνο στον ${a ? 'δικό μας' : 'δικό τους'} κωδικό (${a || b}): η παραλλαγή δεν επιβεβαιώνεται`; }
      else if (sizeOf === 'same' && match === 'exact' && !variant) variant = 'same';
    }
  }
  if (match === 'exact' && !skuFull && f.price > 0 && cand.p > 0) {
    const r = cand.p / f.price;
    if (r < 0.45 || r > 2.2) { match = 'similar'; model = ''; why = 'Πολύ διαφορετική τιμή (ίσως άλλο προϊόν ή συσκευασία)'; }
  }
  // (8/12) the same WHOLE code with titles that say another colour / size / women's / used: a conflict, never «the same»
  let conflict = '';
  if (skuFull && (match === 'exact' || match === 'similar')) {
    const cl = knownClash(f, cf);
    if (cl) { match = 'similar'; conflict = 'code-variant'; variant = 'unknown'; why = `Ίδιος ολόκληρος κωδικός (${cand.s}) αλλά ${cl} — αντίφαση, θέλει έλεγχο (ένα από τα δύο είναι λάθος)`; }
  }
  // what speaks for the match, in words (shown next to every offer)
  const ev = [];
  if (skuHit) ev.push(titleHit ? `ίδιος κωδικός με αυτόν του τίτλου μας (${titleHit.raw})` : descHit && !skuFull ? `ίδιος κωδικός στην περιγραφή τους (${descHit.raw})` : baseHit && !(f.sku && f.sku === cf.sku) ? `ίδιος κωδικός μοντέλου (${f.code.base})` : 'ίδιος κωδικός');
  if (mpnHit) ev.push(`ίδιος κωδικός μοντέλου κατασκευαστή (${cand.m || f.src.mpn})`);
  if (brandOk) ev.push('ίδια μάρκα');
  if (pkg === 'standard') ev.push('η θήκη περιλαμβάνεται (περιγραφή τους)');
  if (hit.length) ev.push('λέξεις μοντέλου: ' + hit.slice(0, 4).join(' '));
  if (colour === 1) ev.push('ίδιο χρώμα');
  const imgHit = !!(f.img && cf.img && f.img === cf.img);
  if (imgHit) ev.push('ίδια φωτογραφία (αρχείο κατασκευαστή)');
  // where the proof of a code comes from: a shop's code is a SOURCE code (its shop named), the maker's part number a
  // code of the MODEL — never the one taken for the other
  const from = cf.from || '';
  const codeProof = skuFull ? { code: String(cand.s || ''), kind: from === 'maker' ? 'maker' : 'source', from, where: 'κωδικός' }
    : descHit ? { code: descHit.raw, kind: from === 'maker' ? 'maker' : 'source', from, where: 'περιγραφή' }
      : titleHit ? { code: String(cand.s || titleHit.raw), kind: from === 'maker' ? 'maker' : 'source', from, where: 'τίτλος μας' }
      : mpnHit ? { code: String(cand.m || cand.s || ''), kind: 'maker-model', from, where: 'MPN' }
        : baseHit ? { code: theirCode.base, kind: 'model-base', from, where: 'κωδικός' } : null;
  if (match === 'family' || match === 'exact') model = 'same';
  if (mpnHit || codeDiff) model = 'same';
  // (a variant left «unknown» while the colours of the two titles differ: another variant)
  if (match === 'similar' && !conflict && (!variant || variant === 'unknown') && colour === -1) variant = 'different';
  return { match, score: Math.round((skuHit || codeHit ? 1 : ratio) * Math.max(0.5, back) * 100) / 100 + colour * 0.05 + (imgHit ? 0.05 : 0), why, how: skuHit ? 'sku' : codeHit ? 'code' : 'words', ev,
    model: model || '', variant, package: pkg, ...(sizeOf ? { size: sizeOf } : {}), ...(codeProof ? { codeProof } : {}), ...(conflict ? { conflict } : {}) };
}
/**
 * (7/12) Every answer says three things apart: model (same | different | unknown), variant (same | different |
 * unknown), package (same | standard | extra | different | unknown) — filled here when the rules above said nothing.
 */
function annotate(f, cand, cf, r) {
  if (!r || r._done) return r;
  const m = r.match;
  if (!r.model) r.model = m === 'exact' || m === 'family' ? 'same' : m === 'none' ? 'different' : 'unknown';
  if (!r.variant) {
    if (m === 'family') r.variant = 'different';
    else if (m !== 'exact') r.variant = 'unknown';
    else if (r.how === 'ean' || (f.sku && cf.sku && f.sku === cf.sku)) r.variant = 'same';
    else {
      const [fc, cc] = variantColours(f, cf);
      r.variant = fc.size && cc.size ? 'same' : !fc.size && !cc.size && !cf.vcols.size ? 'same' : 'unknown';
    }
  }
  if (!r.package) r.package = 'unknown';
  Object.defineProperty(r, '_done', { value: true, enumerable: false });
  return r;
}


// Backwards compatible single comparison (used for products found by search).
/** A page / offer as the matching reads it (7/12: its description, variants and where its code comes from too). */
function candOf(cand) {
  const c = { n: cand.name, s: cand.sku, b: JUNK_BRAND.test(String(cand.brand || '')) ? '' : cand.brand, p: cand.price, g: cand.ean || '', m: cand.mpn || '', i: cand.img || '' };
  if (cand.desc) c.d = String(cand.desc).slice(0, 6000);
  if (Array.isArray(cand.variants) && cand.variants.length) c.v = cand.variants.slice(0, 40);
  if (cand.codeFrom) c.f = cand.codeFrom;
  return c;
}
function score(our, cand) {
  const c = candOf(cand);
  return compare(features(our), c, candFeatures(c));
}

// ---------- Index of a competitor catalog ----------
const idxCache = new Map();
function indexFor(compId) { return require('./bg').drainSync(indexGen(compId)); }
/** The same in slices (the research builds one index per shop: in one go it froze a small machine for seconds). */
function* indexGen(compId) {
  const cat = compcat.load(compId);
  yield;
  const hit = idxCache.get(compId);
  if (hit && hit.cat === cat) return hit;
  const items = cat.products || [];
  const feats = new Array(items.length);
  const post = new Map();
  const put = (k, i) => { let a = post.get(k); if (!a) post.set(k, (a = [])); a.push(i); };
  for (let i = 0; i < items.length; i++) {
    if (i % 50 === 0) yield;
    const cf = candFeatures(items[i]);
    feats[i] = cf;
    for (const t of cf.set) put(t, i);
    if (cf.sku) put('#' + cf.sku, i);
    for (const cb of [cf.code, cf.mpn]) if (cb) { put('~' + cb.base, i); if (cb.run && cb.run !== cb.base) put('~' + cb.run, i); }
    if (cf.gtin) put('=' + cf.gtin, i);
    if (cf.gtins) for (const g of cf.gtins) put('=' + g, i);
  }
  const res = { cat, items, feats, post };
  idxCache.set(compId, res);
  return res;
}

const FEW = 30;
const FRESH_FOR_FEW_MS = 24 * 36e5;
/**
 * A small index of a shop for a few of our products: only the items whose text holds one of their model words or
 * codes (the same candidates bestIn would find in the whole index, at a fraction of the work).
 */
function* quickIndexGen(compId, work) {
  const cat = compcat.load(compId);
  const items0 = cat.products || [];
  const words = new Set(), codes = new Set();
  for (const w of work) {
    const f = w.f;
    for (const k of f.keys) if (k.length >= 2) words.add(k);
    for (const c of [f.sku, f.gtin, f.code && f.code.base, f.code && f.code.run].concat(f.codes || [])) { const k = String(c || '').replace(/[^A-Z0-9Α-Ω]/g, ''); if (k.length >= 3) codes.add(k); }
  }
  const ws = [...words], cs = [...codes];
  const items = [], feats = [], post = new Map();
  const put = (k, i) => { let a = post.get(k); if (!a) post.set(k, (a = [])); a.push(i); };
  for (let j = 0; j < items0.length; j++) {
    if (j % 200 === 0) yield;
    const it = items0[j];
    const hay = ' ' + tokensOf([it.n, it.s, it.b].filter(Boolean).join(' ')).join(' ') + ' ';
    const flat = hay.replace(/[^A-Z0-9Α-Ω]/g, '');
    if (!ws.some((k) => hay.includes(' ' + k + ' ')) && !cs.some((k) => flat.includes(k))) continue;
    const i = items.length;
    const cf = candFeatures(it);
    items.push(it); feats.push(cf);
    for (const t of cf.set) put(t, i);
    if (cf.sku) put('#' + cf.sku, i);
    for (const cb of [cf.code, cf.mpn]) if (cb) { put('~' + cb.base, i); if (cb.run && cb.run !== cb.base) put('~' + cb.run, i); }
    if (cf.gtin) put('=' + cf.gtin, i);
    if (cf.gtins) for (const g of cf.gtins) put('=' + g, i);
  }
  return { cat, items, feats, post };
}

/** Best offer of one competitor for one of our products. */
/**
 * Our variant among the variants of a competitor's product (its own colours, kept by compcat): by our EAN, else by our
 * colour. → null (nothing to choose: one colour, or ours has no colour) · { list, price: {p, pm, r, st, s, g, vo} } ·
 * { none: 'their colours' } (they do not sell our colour)
 */
function variantOf(f, c) {
  const vs = c && c.v;
  if (!Array.isArray(vs) || vs.length < 2) return null;
  let list = f.gtin ? vs.filter((v) => v.g && v.g === f.gtin) : [];
  let by = 'ean';
  if (!list.length) {
    if (!f.colors || !f.colors.size) return null;
    by = 'colour';
    list = vs.filter((v) => { const cs = colorsOf(tokensOf(v.o)); return cs.size && [...f.colors].every((x) => cs.has(x)); });
    if (!list.length) return { none: [...new Set(vs.map((v) => [...colorsOf(tokensOf(v.o))].join('+')).filter(Boolean))].slice(0, 4).join(', ') || 'άλλα' };
  }
  const avail = list.filter((v) => v.st);
  const pool = avail.length ? avail : list;
  const prices = pool.map((v) => v.p).filter((x) => x > 0);
  const skus = [...new Set(list.map((v) => v.s).filter(Boolean))];
  const gs = [...new Set(list.map((v) => v.g).filter(Boolean))];
  return { list, by, price: { p: prices.length ? Math.min(...prices) : c.p, pm: prices.length ? Math.max(...prices) : 0, r: Math.max(0, ...pool.map((v) => v.r || 0)), st: avail.length > 0, s: skus.length === 1 ? skus[0] : c.s, g: gs.length === 1 ? gs[0] : c.g, vo: list.map((v) => v.o).slice(0, 6).join(' · '), vby: by } };
}
function bestIn(f, ix, comp, confirmed, ignored) {
  const cand = new Set();
  const add = (k) => { const a = ix.post.get(k); if (a && a.length <= 600) for (const i of a) cand.add(i); };
  if (f.sku) add('#' + f.sku);
  if (f.code) { add('~' + f.code.base); if (f.code.run) add('~' + f.code.run); }
  if (f.gtin) add('=' + f.gtin);
  for (const c of f.codes) add(c);
  // the two rarest model words are enough to find every candidate
  const ks = f.keys.map((k) => [k, (ix.post.get(k) || []).length]).filter((x) => x[1] > 0).sort((a, b) => a[1] - b[1]).slice(0, 2);
  for (const [k] of ks) add(k);
  let best = null;
  for (const i of cand) {
    const c = ix.items[i];
    if (ignored && ignored.has(c.u)) continue;
    let s = compare(f, c, ix.feats[i]);
    if (confirmed && confirmed.has(c.u)) s = { match: 'exact', score: 1, why: '', how: 'confirmed' };
    if (s.match === 'none') continue;
    // the same product wins over a similar one; an in-stock listing wins over an out-of-stock one
    const rank = (s.match === 'exact' ? 3 : s.match === 'family' ? 2 : 1) + (c.st ? 0.5 : 0) + s.score / 10;
    if (!best || rank > best.rank || (rank === best.rank && c.p < best.c.p)) best = { rank, c, s };
  }
  if (!best) return null;
  let c = best.c;
  // their product comes in several colours (kept one by one): OUR colour's price, stock, code and EAN — or, when they do
  // not have our colour, «another variant» (family), never the price of another colour (spec 2.0, P1)
  const pick = variantOf(f, c);
  if (pick && pick.none && best.s.match === 'exact' && !(confirmed && confirmed.has(c.u))) best.s = Object.assign({}, best.s, { match: 'family', why: `έχει άλλα χρώματα (${pick.none}), όχι το δικό μας` });
  // (another colour of the same model at a shop that asks ONE price for every colour: a good sign of our colour's price)
  const vSame = !!(pick && pick.none && Array.isArray(best.c.v) && best.c.v.length >= 2 && best.c.v.every((x) => x.p > 0 && Math.abs(x.p - best.c.v[0].p) <= 0.011 * best.c.v[0].p));
  if (pick && pick.list) c = Object.assign({}, c, pick.price);
  return { shop: comp.name, competitorId: comp.id, name: c.n, sku: c.s, mpn: c.m || '', brand: c.b, url: c.u, price: c.p, priceMax: c.pm > c.p ? c.pm : 0, regular: c.r > c.p ? c.r : 0, inStock: c.st, img: c.i, match: best.s.match, score: best.s.score, why: best.s.why || '', how: best.s.how || '', ev: best.s.ev || [], ean: c.g || '', country: comp.foreign ? 'other' : 'GR', seenAt: c.t || (ix.cat && ix.cat.at) || U.nowIso(), ...(c.vo ? { variant: c.vo, variantBy: c.vby } : {}), ...(vSame ? { vSame: true } : {}) };
}

// ---------- Stats & decision ----------
// The rule of thumb: a price changes only when the market agrees, never because of one shop.
//  - Only offers that are really comparable count: the same product ("Ίδιο"), in stock, from a Greek shop
//    (setting), seen in the last week.
//  - A "suspect" price does not count either: below OUR cost (they may sell old stock bought cheaper, or it is
//    a mistake), far below the supplier's retail price, or far below the other shops.
//  - To lower (or raise) our price, at least `minShops` shops (default 2) must be cheaper (or dearer) than us.
//    One cheaper shop is shown for information only: "watch", no suggested price.
// Every offer gets a flag (used / suspect / out / stale / high / foreign / similar / ignored) and, when it does
// not count, a reason in plain words (c.note), so the screen can show exactly why.
const money = (n) => (Number(n) || 0).toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const pctOf = (a, b) => Math.round((1 - a / b) * 100);

/** What we know about our own cost for a product: cost (without VAT), the same with VAT, the price floor, the supplier's retail price. */
function costInfo(site, p) {
  const c = store.read('costs', {})[site + ':' + p.id];
  const s = settings.all();
  const vat = 1 + s.vat / 100;
  const cost = c && c.cost > 0 ? c.cost : 0;
  return {
    cost, costVat: cost ? U.r2(cost * vat) : 0,
    floor: cost ? U.roundPrice(cost * (1 + s.floorMargin / 100) * vat, s.rounding) : 0,
    rrp: c && c.rrp > 0 ? c.rrp : 0,
  };
}

/** How far another colour's price tells ours: ★★ the shop asks one price for every colour · ★ you said it is the same model. */
function variantEval(c) {
  if (c.vSame) return { level: 2, why: '★★ το κατάστημα έχει ίδια τιμή σε όλα τα χρώματα' };
  if (c.variantOk) return { level: 1, why: '★ το επιβεβαίωσες: ίδιο μοντέλο' };
  return null;
}
function doubtOf(url) { try { return require('./accuracy').doubtShops().get(U.hostOf(url)) || ''; } catch (_) { return ''; } }
function officialOf(host) { try { return require('./officialsite').officialBrandOf(host); } catch (_) { return ''; } }
function ownSites() { try { const s = settings.all(); return new Set(['sf', 'st'].map((x) => U.siteOf(U.hostOf((s.sites && s.sites[x] && s.sites[x].url) || ''))).filter(Boolean)); } catch (_) { return new Set(); } }
const MANUAL_DAYS = 14; // a competitor's price written by hand counts this long, unless «no end» was chosen
/**
 * (14/12 «Ανταγωνιστές: τι μετράει» — «το "προσθήκη στις τιμές" μπερδεύει») ONE clear label per competitor offer:
 * «Μετράει στην τιμή» or «Μόνο για στοιχεία (όχι τιμή)», with the reason in a few words. → { counts, label, why }
 */
const ROLE_WHY = {
  variant: 'άλλο χρώμα, ίδια τιμή', official: 'επίσημο site', own: 'δικό μας site', newshop: 'νέο κατάστημα, θέλει το «ναι» σου',
  family: 'άλλη παραλλαγή ή μέγεθος', similar: 'όχι σίγουρα ίδιο', doubt: 'κατάστημα με λάθη, θέλει το «ναι» σου', foreign: 'κατάστημα εξωτερικού',
  out: 'εξαντλημένο', stale: 'παλιά τιμή', unknown: 'άγνωστη διαθεσιμότητα', dup: 'ίδιο κατάστημα, μετρήθηκε ήδη', suspect: 'ύποπτη τιμή',
  high: 'πολύ ακριβότερο από τα άλλα', ignored: 'το απέρριψες',
};
function priceRole(c) {
  if (c && c.used) return { counts: true, label: 'Μετράει στην τιμή', why: c.flag === 'variant' ? ROLE_WHY.variant : c.manual ? 'τιμή με το χέρι' : c.confirmed ? 'το επιβεβαίωσες εσύ' : 'ίδιο προϊόν' };
  const f = (c && c.flag) || (c && c.ignored ? 'ignored' : c && c.match === 'family' ? 'family' : 'similar');
  return { counts: false, label: 'Μόνο για στοιχεία (όχι τιμή)', why: ROLE_WHY[f] || 'όχι σίγουρα ίδιο' };
}
function stats(list, ctx) {
  ctx = ctx || {};
  const s = settings.all();
  const weekAgo = Date.now() - 7 * 864e5;
  const lim = 1 - (Number(s.suspectPct) || 30) / 100;
  const greekKeys = new Set(list.filter((c) => c && !c.ignored && ((!c.web && c.country !== 'other') || U.greekShop(U.hostOf(c.url) || c.shop, '', ''))).map((c) => U.shopOf(U.hostOf(c.url) || c.shop)).filter(Boolean));
  for (const c of list) {
    c.used = false; c.note = ''; c.flag = '';
    if (c.ignored) { c.flag = 'ignored'; continue; }
    // (10/12) the brand's OFFICIAL site sells at its list price (often abroad, another VAT): shown, never a market price
    // (D-10e) — whatever brand field our product has; and our own two sites are never «the market»
    if (!c.manual && c.url) {
      const host = U.hostOf(c.url);
      const ob = officialOf(host);
      if (ob) { c.flag = 'official'; c.note = `επίσημο site της ${ob}: τιμή καταλόγου, δεν μετράει ποτέ στην τιμή αγοράς`; continue; }
      if (ownSites().has(U.siteOf(host))) { c.flag = 'own'; c.note = 'δικό μας site: δεν είναι ανταγωνιστής'; continue; }
    }
    // (14/12 owner: «για τις τιμές ειδικά πρέπει να είναι ελληνικές») ONLY Greek shops count in the price — always, not a
    // setting any more; said before «new shop», so nobody is asked to approve a shop abroad for a price that never counts.
    // A price of the internet is judged again here with today's rule (older results said .cy and any Greek title «GR»).
    // (the same shop under its other address — allaboutarmy.com of allaboutarmy.gr — is the Greek shop: counted once, as «dup»)
    if (c.web && !c.manual && /\./.test(U.hostOf(c.url) || c.shop || '')) c.country = U.greekShop(U.hostOf(c.url) || c.shop, c.name, c.fromSupplier ? 'supplier' : '') || greekKeys.has(U.shopOf(U.hostOf(c.url) || c.shop)) ? 'GR' : 'other';
    if (!c.manual && c.country === 'other') { c.flag = 'foreign'; c.note = 'κατάστημα εξωτερικού: μόνο ελληνικές τιμές μετράνε (στοιχεία όπως κωδικός, EAN, φωτογραφίες κρατιούνται)'; continue; }
    // another colour / size of the same model: its price is that variant's (counted only after a person's yes)
    if (c.web && c.pendingShop && !c.confirmed) { c.flag = 'newshop'; c.note = 'νέο κατάστημα του internet: μετράει όταν εγκρίνεις το κατάστημα'; continue; }
    if (c.match === 'family') { c.flag = 'family'; c.vEval = variantEval(c); c.note = c.vEval ? `άλλο χρώμα του ίδιου μοντέλου — ${c.vEval.why}` : (c.note || 'άλλη παραλλαγή του ίδιου μοντέλου: η τιμή της δεν μετράει'); continue; }
    if (c.match !== 'exact') { c.flag = 'similar'; continue; }
    // a shop whose matches a person found wrong again and again: not believed by itself (lib/accuracy.js)
    if (!c.confirmed && !c.manual) { const why = doubtOf(c.url); if (why) { c.flag = 'doubt'; c.note = why; continue; } }
    if (c.inStock === false) { c.flag = 'out'; c.note = 'εξαντλημένο: δεν μετράει'; continue; }
    // not known whether it is in stock (a page that does not say; an internet price found before this was kept): it
    // is shown, but never counts for a change of price (only prices a buyer can pay today do)
    // a price written by hand: it counts until its end date (an old one without a date: 14 days from when it was written)
    if (c.manual) {
      const end = c.expires === null ? Infinity : c.expires ? new Date(c.expires).getTime() : new Date(c.at || 0).getTime() + MANUAL_DAYS * 864e5;
      if (end < Date.now()) { c.flag = 'stale'; c.note = 'χειροκίνητη τιμή που έληξε: επιβεβαίωσέ τη ξανά'; continue; }
    }
    if (!c.manual && (c.inStock == null || (c.web && !c.avail))) { c.flag = 'unknown'; c.note = 'άγνωστη διαθεσιμότητα: δεν μετράει'; continue; }
    if (!c.manual && c.seenAt && new Date(c.seenAt).getTime() < (c.web ? Date.now() - WEB_DAYS * 864e5 : weekAgo)) { c.flag = 'stale'; c.note = 'παλιά τιμή (το κατάστημα δεν διαβάστηκε)'; continue; }
    c.used = true; c.flag = 'used';
  }
  // another colour of the same model (asked 24/11; 2/12, the owner: «πολλοί περνάνε τα χρώματα χωριστά, εγώ mix — το
  // πρόγραμμα να καταλαβαίνει ότι είναι το ίδιο προϊόν σε άλλο χρώμα· δεν μας περιορίζει αυτό στην τιμή, εκτός αν έχει
  // τρομερή διαφορά· μη βασιστείς στο stock, δεν το γράφουν όλοι»): the price of the same model in another colour counts
  // like the same product — unless it is far from the price the same colour shows (or ours, when no shop has our colour);
  // only a page that SAYS «εξαντλημένο» is left out (an unknown stock does not keep it out). Old way: variantPrices 'hint'.
  const minShops = Math.max(2, Math.round(Number(s.minShops) || 2));
  const mode = s.variantPrices || 'full';
  if (mode === 'full') {
    const exactP = list.filter((c) => c.used).map((c) => c.price);
    const ref = exactP.length ? U.median(exactP) : Number(ctx.ours) || 0;
    const far = Number(s.variantFarPct) > 0 ? Number(s.variantFarPct) / 100 : 0.25;
    for (const c of list) {
      if (c.flag !== 'family' || c.ignored || c.inStock === false || !(c.price > 0)) continue;
      if (c.country === 'other') continue;
      if (!c.confirmed && !c.manual && doubtOf(c.url)) continue;
      if (c.seenAt && new Date(c.seenAt).getTime() < (c.web ? Date.now() - WEB_DAYS * 864e5 : weekAgo)) continue;
      if (ref > 0 && Math.abs(c.price - ref) / ref > far) { c.flag = 'family'; c.note = `άλλο χρώμα του ίδιου μοντέλου με πολύ διαφορετική τιμή (${c.price > ref ? '+' : ''}${Math.round((100 * (c.price - ref)) / ref)}% από ${money(ref)}): δεν μετράει`; continue; }
      c.used = true; c.flag = 'variant'; c.note = 'ίδιο μοντέλο σε άλλο χρώμα: μετράει στην τιμή (ίδια τιμή με το δικό μας χρώμα)';
    }
  } else if (mode !== 'off' && list.filter((c) => c.used).length < minShops) {
    for (const c of list) {
      if (c.flag !== 'family' || !c.vEval || c.ignored || c.inStock !== true) continue;
      if (c.country === 'other') continue;
      if (c.seenAt && new Date(c.seenAt).getTime() < (c.web ? Date.now() - WEB_DAYS * 864e5 : weekAgo)) continue;
      c.used = true; c.flag = 'variant'; c.note = `άλλο χρώμα του ίδιου μοντέλου, μετράει ως ένδειξη (${c.vEval.why})`;
    }
  }
  // (10/12) ONE shop is ONE witness (D-30y, B124): a shop read from its catalog and found again on the internet under
  // another address (allaboutarmy.gr / allaboutarmy.com), or added twice, counts once — in the median, the cheapest,
  // the «N shops are cheaper» and the rank. Kept: our own colour over another colour, its catalog over a web page,
  // the newest reading, then the lower price. A web page of a shop that IS a competitor needs no approval as «new».
  const keyed = new Map();
  for (const c of list) if (c.used || c.flag === 'newshop') { const k = shopKey(c); if (!keyed.has(k)) keyed.set(k, []); keyed.get(k).push(c); }
  const rankOf = (c) => [c.flag === 'used' ? 0 : c.flag === 'variant' ? 1 : 2, c.web ? 1 : 0, -(new Date(c.seenAt || c.at || 0).getTime() || 0), c.price];
  const better = (a, b) => { const x = rankOf(a), y = rankOf(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
  for (const group of keyed.values()) {
    if (group.length < 2) continue;
    const counted = group.filter((c) => c.used);
    if (!counted.length) continue; // only new shops of the internet: each waits for its yes
    let keep = counted[0];
    for (const c of counted) if (better(c, keep)) keep = c;
    for (const c of group) if (c !== keep) { c.used = false; c.flag = 'dup'; c.note = `ίδιο κατάστημα με το ${keep.shop}${keep.web ? '' : ' (κατάλογος)'}: μετράει μία φορά`; }
  }
  const suspect = (c, why) => { c.used = false; c.flag = 'suspect'; c.note = why; };
  // against what we know: our cost and the supplier's retail price
  for (const c of list) {
    if (!c.used) continue;
    if (ctx.costVat > 0 && c.price < ctx.costVat) suspect(c, `κάτω από το δικό μας κόστος αγοράς (${money(ctx.costVat)} με ΦΠΑ): μάλλον παλιό απόθεμα, ξεπούλημα ή λάθος`);
    else if (ctx.rrp > 0 && c.price < ctx.rrp * lim) suspect(c, `${pctOf(c.price, ctx.rrp)}% κάτω από τη λιανική του αντιπροσώπου (${money(ctx.rrp)}): μάλλον παλιό απόθεμα ή λάθος`);
  }
  // against the other shops
  let use = list.filter((c) => c.used);
  if (use.length >= 3) {
    const marks = [];
    for (const c of use) {
      const mid = U.median(use.filter((x) => x !== c).map((x) => x.price));
      if (c.price < mid * lim) marks.push([c, 'low', mid]);
      else if (c.price > mid * 2) marks.push([c, 'high', mid]);
    }
    for (const [c, kind, mid] of marks) {
      if (kind === 'low') suspect(c, `${pctOf(c.price, mid)}% φθηνότερο από τα άλλα καταστήματα (μέση ${money(mid)}): μάλλον παλιό απόθεμα ή λάθος`);
      else { c.used = false; c.flag = 'high'; c.note = 'πολύ ακριβότερο από τα άλλα καταστήματα: δεν μετράει'; }
    }
  } else if (use.length === 2) {
    // two shops far apart: the cheap one is the odd one out when our price (or the supplier's) sides with the other
    const [a, b] = use.slice().sort((x, y) => x.price - y.price);
    const ref = ctx.rrp || ctx.ours;
    if (a.price < b.price * lim && ref && Math.abs(ref - b.price) < Math.abs(ref - a.price)) suspect(a, `${pctOf(a.price, b.price)}% φθηνότερο από το ${b.shop}: μάλλον παλιό απόθεμα ή λάθος`);
  }
  use = list.filter((c) => c.used);
  for (const c of list) c.role = priceRole(c); // (14/12) one plain label per shop: counts in the price, or only for facts
  const prices = use.map((c) => c.price).sort((a, b) => a - b);
  const cheapest = use.reduce((m, c) => (!m || c.price < m.price ? c : m), null);
  const dearest = use.reduce((m, c) => (!m || c.price > m.price ? c : m), null);
  return {
    count: prices.length, min: prices[0] || 0, max: prices[prices.length - 1] || 0, median: U.median(prices),
    minShop: cheapest ? cheapest.shop : '', maxShop: dearest ? dearest.shop : '',
    similar: list.filter((c) => c.flag === 'similar' || c.flag === 'doubt').length,
    family: list.filter((c) => c.flag === 'family').length,
    variants: list.filter((c) => c.flag === 'variant').length,
    newShops: list.filter((c) => c.flag === 'newshop').length,
    official: list.filter((c) => c.flag === 'official').length,
    dups: list.filter((c) => c.flag === 'dup').length,
    outOfStock: list.filter((c) => c.flag === 'out').length,
    unknownStock: list.filter((c) => c.flag === 'unknown').length,
    suspect: list.filter((c) => c.flag === 'suspect').length,
    // how much to trust the market price: 3+ shops high, 2 medium, 1 low
    // (10/12: counted in independent shops — two domains of one shop are one)
    shops: nShops(use), confidence: nShops(use) >= 3 ? 'high' : nShops(use) === 2 ? 'medium' : prices.length ? 'low' : '',
  };
}

/** Target price from the chosen strategy (never under the cost floor). */
function suggest(st, floor) {
  const s = settings.all();
  if (!st.count) return { price: 0, floor: floor || 0, raised: false };
  const pct = Math.max(0, Number(s.percent) || 0);
  let t, cap;
  switch (s.strategy) {
    case 'min': t = st.min; cap = st.min; break;
    case 'min_minus': t = st.min * (1 - pct / 100); cap = st.min - 0.01; break;
    case 'median': t = st.median; cap = st.median; break;
    default: t = st.median * (1 - pct / 100); cap = st.median;
  }
  // Nice ending (,90) when it stays at or below the reference price; a few cents down is fine too;
  // otherwise keep the exact target so we never drop a whole euro.
  const up = U.roundPrice(t, s.rounding);
  const down = U.roundDown(t, s.rounding);
  let price = up <= cap + 0.0001 ? up : (t - down <= 0.5 && down > 0 ? down : U.r2(t));
  let raised = false;
  if (floor && price < floor) { price = floor; raised = true; }
  return { price, floor: floor || 0, raised };
}

/** (10/12) How the suggested price came out, in words: «μέση 114,00 € − 3% = 110,58 € → 110,90 € (κατάληξη)». */
function howOf(st, sug, floor, loss) {
  if (!sug) return '';
  if (loss) return `κατώτατο όριο: κόστος + περιθώριο + ΦΠΑ = ${money(floor)}`;
  const s = settings.all();
  const pct = Math.max(0, Number(s.percent) || 0);
  const ref = { min: ['φθηνότερο', st.min, 0], min_minus: ['φθηνότερο', st.min, pct], median: ['μέση', st.median, 0] }[s.strategy] || ['μέση', st.median, pct];
  const t = U.r2(ref[1] * (1 - ref[2] / 100));
  let out = `${ref[0]} ${money(ref[1])}` + (ref[2] ? ` − ${ref[2]}% = ${money(t)}` : '');
  if (floor && sug <= floor + 0.0001 && t < floor) return out + ` → κατώτατο όριο κόστους ${money(floor)}`;
  if (Math.abs(sug - t) >= 0.01) out += ` → ${money(sug)} (κατάληξη τιμής)`;
  return out;
}

const ACTIONS = { lower: 'Μείωσε', raise: 'Μπορείς να ανεβάσεις', hold: 'Σωστή τιμή', watch: 'Μόνο ενημέρωση', nodata: 'Χωρίς στοιχεία' };

/**
 * What to do with our price → { action, suggested, raised, reason }.
 *  lower  — at least minShops shops (in stock, not suspect) are cheaper and we are over the market → suggested price
 *  raise  — at least minShops shops are dearer and we are far under the market → suggested price
 *  hold   — we are inside the market (or already at the cost floor)
 *  watch  — something looks cheaper/dearer, but the proof is too weak (one shop, suspect prices): no change
 *  nodata — no comparable offer
 */
// (10/12 audit) ONE shop is one witness, whatever its domain: a competitor «allaboutarmy.gr» and an internet page of
// «allaboutarmy.com» are the same shop (util.shopOf, D-30y) — an address by number keeps its port (local test servers)
function shopKey(c) {
  let host = '';
  try { const u = new URL(c.url); host = u.hostname.replace(/^www\./, '').toLowerCase(); if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return host + ':' + u.port; } catch (_) { /* no url */ }
  return U.shopOf(host || c.shop || '') || String(c.shop || c.url || '');
}
const nShops = (list) => new Set(list.map(shopKey)).size;
function decision(ours, st, list, floor, costVat) {
  const s = settings.all();
  const minShops = Math.max(2, Math.round(Number(s.minShops) || 2)); // one shop alone: only shown, never an action (decision 23/11)
  const used = list.filter((c) => c.used);
  const sus = list.filter((c) => c.flag === 'suspect').sort((a, b) => a.price - b.price);
  const susText = sus.length ? ` ${sus[0].shop} (${money(sus[0].price)}) δεν μετράει: ${sus[0].note.split(':')[0]}.` : '';
  const none = { suggested: 0, raised: false };
  // first of all: never sell at a loss, whatever the others do (they may have old stock bought cheaper)
  if (costVat > 0 && ours > 0 && ours < costVat - 0.009 && floor > ours) {
    const mkt = st.count ? ` Η αγορά: μέση ${money(st.median)}, από ${money(st.min)} έως ${money(st.max)}.` : '';
    return { action: 'raise', suggested: floor, raised: true, loss: true, reason: `Πουλάς με ζημιά: η τιμή σου είναι κάτω από το κόστος αγοράς με ΦΠΑ (${money(costVat)}). Πρόταση: το κατώτατο όριο (κόστος + ${s.floorMargin}% + ΦΠΑ).${mkt}${susText}` };
  }
  if (!st.count || !ours) {
    let reason = 'Δεν βρέθηκε το ίδιο προϊόν διαθέσιμο σε άλλο κατάστημα.';
    if (st.outOfStock && !st.unknownStock) reason = 'Κανείς άλλος δεν το έχει διαθέσιμο: δεν χρειάζεται μείωση τιμής.';
    else if (st.unknownStock) reason = `Βρέθηκε σε ${st.unknownStock} ${st.unknownStock === 1 ? 'κατάστημα' : 'καταστήματα'} χωρίς επιβεβαιωμένη διαθεσιμότητα: δεν μετράει για αλλαγή τιμής.`;
    else if (sus.length) reason = 'Οι μόνες τιμές που βρέθηκαν είναι ύποπτες.' + susText;
    else if (st.newShops) reason = `Βρέθηκε σε ${st.newShops} ${st.newShops === 1 ? 'νέο κατάστημα' : 'νέα καταστήματα'} του internet: μετράει μόλις εγκρίνεις το κατάστημα.`;
    else if (st.family) reason = (s.variantPrices || 'full') === 'full'
      ? `Βρέθηκε μόνο άλλη παραλλαγή του ίδιου μοντέλου (${st.family}) με πολύ διαφορετική τιμή ή που δεν μετράει: δεν φτάνει για απόφαση.`
      : `Βρέθηκε το ίδιο μοντέλο σε άλλο χρώμα/παραλλαγή (${st.family}): η τιμή του μετράει ως ένδειξη μόνο με αξιολόγηση (★★ ίδια τιμή σε όλα τα χρώματα στο κατάστημα, ή ★ «Άλλο χρώμα / μέγεθος» από σένα) και με διαθεσιμότητα.`;
    else if (st.similar) reason = 'Υπάρχουν μόνο παρόμοια προϊόντα: επιβεβαίωσε αν είναι ίδια.';
    else if (st.official) reason = 'Βρέθηκε μόνο στο επίσημο site της μάρκας: η τιμή καταλόγου του δεν μετράει ποτέ ως τιμή αγοράς.';
    return Object.assign({ action: 'nodata', reason }, none);
  }
  // the market said by one shop is a hint only (decision 23/11): said, so that «Σωστή τιμή» is never read as proof
  const thin = st.shops < minShops ? ` Βάση: μόνο ${st.shops === 1 ? '1 κατάστημα' : st.shops + ' καταστήματα'} — ένδειξη, όχι απόδειξη.` : '';
  const cheaper = used.filter((c) => c.price < ours * 0.98);
  const dearer = used.filter((c) => c.price > ours * 1.02);
  const band = `μέση αγοράς ${money(st.median)}, από ${money(st.min)} έως ${money(st.max)}`;
  if (ours > st.median * 1.05) {
    if (nShops(cheaper) < minShops) {
      const c = cheaper.slice().sort((a, b) => a.price - b.price)[0] || used[0];
      const who = nShops(cheaper) > 1 ? `Μόνο ${nShops(cheaper)} καταστήματα είναι φθηνότερα (φθηνότερο: ${c.shop}, ${money(c.price)}).` : `Μόνο 1 κατάστημα (${c.shop}, ${money(c.price)}) είναι φθηνότερο από εσένα.`;
      return Object.assign({ action: 'watch', reason: `${who} Για αλλαγή τιμής χρειάζονται τουλάχιστον ${minShops}: ίσως έχει παλιό απόθεμα, προσφορά ή λάθος.${susText}` }, none);
    }
    const sug = suggest(st, floor);
    if (!(sug.price < ours * 0.99)) return Object.assign({ action: 'hold', reason: sug.raised ? `${nShops(cheaper)} καταστήματα είναι φθηνότερα (${band}), αλλά είσαι ήδη στο κατώτατο όριο κόστους.${susText}` : `${nShops(cheaper)} καταστήματα είναι φθηνότερα (${band}), αλλά η τιμή-στόχος (${money(sug.price)}) διαφέρει λιγότερο από 1%: δεν αξίζει αλλαγή.${susText}` }, none);
    return { action: 'lower', suggested: sug.price, raised: sug.raised, reason: `${nShops(cheaper)} καταστήματα είναι φθηνότερα από εσένα (${band}).${sug.raised ? ' Η πρόταση σταματάει στο κατώτατο όριο κόστους.' : ''}${susText}` };
  }
  if (ours < st.median * 0.85) {
    if (nShops(dearer) < minShops) return Object.assign({ action: 'watch', reason: `Είσαι πολύ φθηνότερος από ${nShops(dearer) > 1 ? nShops(dearer) + ' καταστήματα' : 'το ' + (dearer[0] || used[0]).shop + ' (' + money((dearer[0] || used[0]).price) + ')'}, αλλά για αύξηση χρειάζονται τουλάχιστον ${minShops}.${susText}` }, none);
    const sug = suggest(st, floor);
    if (!(sug.price > ours * 1.01)) return Object.assign({ action: 'hold', reason: `Η τιμή σου είναι μέσα στην αγορά (${band}).${susText}` }, none);
    return { action: 'raise', suggested: sug.price, raised: sug.raised, reason: `${nShops(dearer)} καταστήματα το πουλάνε ακριβότερα (${band}): χάνεις κέρδος χωρίς λόγο.${susText}` };
  }
  return Object.assign({ action: 'hold', reason: `Η τιμή σου είναι μέσα στην αγορά (${band}).${thin}${susText}` }, none);
}

/** Old name, kept for callers that only need the label of the result. */
function verdict(entry) { return (entry && entry.action) || 'nodata'; }

function floorFor(site, p) { return costInfo(site, p).floor; }

function compute(site, p, entry) {
  const ci = costInfo(site, p);
  const st = stats(entry.competitors, { ours: p.price, costVat: ci.costVat, rrp: ci.rrp });
  const d = decision(p.price, st, entry.competitors, ci.floor, ci.costVat);
  // a big drop (over 20%) with fewer than 3 shops is shown as "check before changing" and needs a yes on export
  const bigDrop = !!(d.suggested && p.price && d.suggested < p.price * 0.8);
  const used = entry.competitors.filter((c) => c.used);
  // (10/12) the rank among SHOPS (each counted once, as in the median), not among pages
  const cheaperShops = nShops(used.filter((c) => c.price < p.price - 0.009));
  return Object.assign(entry, {
    stats: st, suggested: d.suggested, floor: ci.floor, raised: d.raised, cost: ci.cost, rrp: ci.rrp, ourPrice: p.price,
    action: d.action, verdict: d.action, reason: d.reason, loss: !!d.loss, bigDrop, careful: bigDrop && (st.shops || st.count) < 3,
    how: howOf(st, d.suggested, ci.floor, d.loss),
    // where we stand: 1 = the cheapest, among the shops that count and us
    rank: st.count ? cheaperShops + 1 : 0, of: st.count ? (st.shops || st.count) + 1 : 0,
    vsMedian: st.median && p.price ? U.r2((p.price - st.median) / st.median) : null,
  });
}

/** The products waiting in the queue of the internet research (server.js keeps it up to date). */
let queuedWeb = new Set();
function setQueuedWeb(keys) { queuedWeb = new Set(keys); }
const WEB_DAYS = 21; // a price found on a shop page of the internet counts for three weeks (it is looked up again before)
/**
 * Prices found on the internet (lib/codefind.js: shop pages that show the SAME product) into the price research:
 * one offer per shop, beside the competitors' (never over them: a shop that is a competitor is read from its catalog).
 * byKey: { 'site:id': [hits] } → how many products changed.
 */
/** (8/12) One hit of the internet research → the offer kept with our product (what «Γιατί;» reads later). */
function webOffer(h, at) {
  return {
    shop: h.host, competitorId: 'web:' + h.host, name: h.name || '', sku: h.code || '', brand: h.brand || '', url: h.url, price: U.r2(Number(h.price)), priceMax: 0, regular: Number(h.regular) > h.price ? U.r2(Number(h.regular)) : 0,
    inStock: h.avail === 'in' ? true : h.avail === 'out' ? false : null, avail: h.avail || 'unknown', img: h.img || '',
    // the same code with titles that differ: shown as «similar» until a person says yes (never counted by itself)
    match: h.match === 'code' ? 'similar' : 'exact', why: h.match === 'code' ? 'Ίδιος κωδικός, αλλά οι τίτλοι διαφέρουν: επιβεβαίωσέ το' : '', score: h.how === 'code' || h.how === 'ean' ? 1 : 0.9, how: h.how === 'ean' ? 'ean' : h.how === 'code' ? 'sku' : 'words',
    ev: [h.how === 'ean' ? 'ίδιο EAN' : h.how === 'code' ? 'ίδιος κωδικός' : 'ίδια μάρκα και μοντέλο', 'βρέθηκε στο internet'].concat(h.priceKind === 'from' ? ['τιμή «από» (τα μεγέθη έχουν άλλες τιμές)'] : []), country: U.greekShop(h.host, h.name, h.cls) ? 'GR' : 'other', /* (14/12) a Greek shop only: .gr, a supplier of ours, or a Greek title on a generic address */ ...(h.cls === 'supplier' ? { fromSupplier: true } : {}), seenAt: h.at || at || U.nowIso(), web: true,
    // (8/12) what the research read on the page, for «Γιατί;» (the same decision, the same evidence)
    ...(h.codeFrom ? { mpn: h.mpn || '', pageSku: h.pageSku || '', mEan: h.mEan || '', codeFrom: h.codeFrom, desc: h.desc || '', colours: h.colours || [] } : {}),
    // (8/12) every variant of the page (colour, size, code, EAN, the selected one) and the selected variant's code / EAN
    ...(Array.isArray(h.pageVariants) ? { pageVariants: h.pageVariants, selSku: h.selSku || '', selEan: h.selEan || '' } : {}),
    ...(h.rawMatch ? { rawMatch: h.rawMatch } : {}), ...(h.finalDecision ? { finalDecision: h.finalDecision } : {}),
  };
}
/**
 * (14/12 «οι τιμές της πλήρους αναζήτησης internet να αποθηκεύονται και να ξαναχρησιμοποιούνται στις Τιμές αγοράς») the
 * other colours / editions of the model the research met on the way (codefind `family`, kept with their price) become
 * offers too, as «family»: the SAME rules decide (D-2e other colour counts within 25%, same shop = 1, official never).
 */
function familyOffer(f, at) {
  return Object.assign(webOffer({ host: f.host, url: f.url, name: f.name, code: f.sku, ean: f.ean, price: f.price, avail: f.avail, img: f.img, how: 'family' }, f.at || at), {
    match: 'family', score: 0.8, why: 'άλλο χρώμα / έκδοση του ίδιου μοντέλου (internet)', ev: ['ίδιο μοντέλο, άλλο χρώμα', 'βρέθηκε στο internet'], fromFamily: true });
}
function mergeWeb(byKey, famByKey) {
  const catalog = require('./catalog');
  const all = results();
  const dec = decisions();
  const byId = { sf: catalog.byId('sf'), st: catalog.byId('st') };
  const compHosts = new Set(competitors().map((c) => U.hostOf(c.url)).filter(Boolean));
  const at = U.nowIso();
  // a shop of the internet that is not on our list: its price is shown, and counts only after a person's yes for that
  // shop (Τιμές → «Έγκριση καταστήματος», or adding it to the competitors); a rejected shop is not shown at all
  const needOk = (settings.all().webResearch || {}).approveNewShops !== false;
  const shopDec = require('./codefind').shopDecisions();
  const approved = new Set(shopDec.approved), rejected = new Set(shopDec.rejected);
  let n = 0;
  const touchedKeys = {};
  for (const [key, hits] of Object.entries(byKey || {})) {
    const [site, id] = key.split(':');
    const p = byId[site] && byId[site].get(Number(id));
    if (!p) continue;
    // (only prices in euro; a page that showed another currency gave none) · in stock only when the page said so
    // (unknown stays unknown) · the date is the day the PAGE was read, not the day of this merge
    // (a price comparison's «from» price is not a shop's offer: shown with its source, never counted — 29/11)
    // (10/12) the brand's OFFICIAL site (registry, decided here — never by a computer's word) sells at its list price,
    // often abroad: never a market price. A site that only LOOKS like the brand's (cls «maker») is a shop like any other:
    // its price counts after a person's yes for it (before 10/12 it counted at once — and miltec-shop.gr was «maker»).
    const OS = require('./officialsite');
    const offers = (hits || []).filter((h) => Number(h.price) > 0 && h.host && h.cls !== 'compare' && h.cls !== 'official' && !OS.isOfficial(h.host, p.brand) && !compHosts.has(h.host) && !rejected.has(h.host) && (!h.currency || h.currency === 'EUR')).map((h) => Object.assign({
      pendingShop: needOk && !approved.has(h.host) && h.cls !== 'supplier',
    }, webOffer(h, at)));
    // the model's other colours with a price, from the same research (never one already there as «same»)
    const seenUrl = new Set(offers.map((o) => o.url));
    for (const f of (famByKey && famByKey[key]) || []) {
      if (!(Number(f.price) > 0) || !f.host || !f.url || seenUrl.has(f.url) || f.cls === 'compare' || f.cls === 'official' || OS.isOfficial(f.host, p.brand) || compHosts.has(f.host) || rejected.has(f.host)) continue;
      seenUrl.add(f.url);
      offers.push(Object.assign({ web: true, pendingShop: needOk && !approved.has(f.host) && f.cls !== 'supplier' }, familyOffer(f, at)));
    }
    const prev = all[key] || null;
    if (!offers.length && !(prev && prev.competitors.some((c) => c.web))) continue;
    const list = (prev ? prev.competitors.filter((c) => !c.web) : []).concat(offers);
    const d = dec[key] || {};
    const yes = new Set(d.yes || []), no = new Set(d.no || []), vr = new Set(d.variant || []);
    for (const x of list) { x.ignored = no.has(x.url); if (yes.has(x.url)) { x.match = 'exact'; x.confirmed = true; } if (vr.has(x.url)) { x.match = 'family'; x.variantOk = true; } }
    all[key] = compute(site, p, { at: prev ? prev.at : at, name: p.name, competitors: list, prevStats: prev ? prev.prevStats || null : null });
    touchedKeys[key] = all[key];
    n++;
  }
  if (n) store.writeSoon('market', all, Number(process.env.SFK_SAVE_SOON_MS) || 3000); // (7/12: one save every few seconds, not one per product)
  // (the history of the prices of the same products — what changed, with the day: lib/pricehistory.js)
  if (n) { try { require('./pricehistory').observe(touchedKeys); } catch (e) { console.error('price history:', e.message); } }
  return n;
}

function results() { return store.read('market', {}); }
function decisions() { return store.read('market-decisions', {}); } // 'site:id' -> { yes: [url], no: [url] }
function resultFor(site, id) {
  const r = results()[site + ':' + id];
  if (r || site !== 'st') return r || null;
  const catalog = require('./catalog');
  const sfId = catalog.links().stToSf.get(Number(id));
  return sfId ? Object.assign({ master: true }, results()['sf:' + sfId] || {}) : null;
}

// ---------- The research run ----------
function targetsAll() {
  const catalog = require('./catalog');
  const L = catalog.links();
  const t = [];
  for (const p of catalog.load('sf').products) if (p.type !== 'variation') t.push({ site: 'sf', id: p.id });
  // products of the ads site that are not also on SpecialForces (the rest follow the SpecialForces price)
  const banned = catalog.bannedOnAds();
  for (const p of catalog.load('st').products) if (p.type !== 'variation' && !L.stToSf.has(p.id) && !banned.has(p.id)) t.push({ site: 'st', id: p.id });
  return t;
}

/**
 * How whole the competitors' catalogs are (apart from how far the comparison came): a site map still being read, or
 * a shop over the page limit, is compared with what was read so far — «the comparison ended» is then not «the whole
 * market was seen». → { whole, partial: [{ id, name, left, wanted, limit }] }
 */
function catalogCoverage(list) {
  const compcat = require('./compcat');
  const partial = [];
  let whole = 0;
  for (const c of list) {
    const i = compcat.info(c.id);
    if (i.complete) whole++;
    else partial.push({ id: c.id, name: c.name, left: (i.leftNew != null ? i.leftNew : i.left) || 0, wanted: i.wanted || 0, limit: !!i.limitReached }); // (only pages never read / changed: the rest is re-read by the daily research)
  }
  return { whole, of: list.length, partial };
}
function readable() { return competitors().filter((c) => c.enabled !== false && (c.kind === 'woo' || c.kind === 'shopify' || c.kind === 'sitemap')); }

/**
 * Which pages of a shop's site map are worth opening: those whose address names one of OUR products — a brand of
 * ours together with a model word of a product of that brand, or one of our codes. Returns want(tokens of an address).
 */
async function wantedPages(list, byId) {
  const pace = require('./bg').pacer();
  const byBrand = new Map(), codes = new Set(), pairs = new Map();
  for (const t of list) {
    if (pace.due()) await pace.rest();
    const p = byId[t.site] && byId[t.site].get(Number(t.id));
    if (!p) continue;
    const f = features(p);
    const keys = f.alpha.filter((k) => k.length >= 3 && !WEAK.has(k) && !MODIFIERS.has(k));
    for (const b of f.bt) { if (b.length < 3) continue; let set = byBrand.get(b); if (!set) byBrand.set(b, (set = new Set())); for (const k of keys) set.add(k); }
    // no brand (and no code): two of its model words in the address (RACCOON + MK2) — a product without a brand is
    // looked for too (it used to be left out of every site map)
    if (!f.bt.length && keys.length >= 2) for (const k of keys) { let set = pairs.get(k); if (!set) pairs.set(k, (set = new Set())); for (const o of keys) if (o !== k) set.add(o); }
    for (const c of f.codes) codes.add(c);
    if (f.code && f.code.base.length >= 5) codes.add(f.code.base);
  }
  return (tokens) => {
    for (const t of tokens) {
      if (codes.has(t)) return true;
      const ks = byBrand.get(t);
      if (ks) for (const k of tokens) if (ks.has(k)) return true;
      const ps = pairs.get(t);
      if (ps) for (const k of tokens) if (ps.has(k)) return true;
    }
    return false;
  };
}

/**
 * Full research: refresh the competitor catalogs, then compare every product (or only `targets`).
 * opts: { targets, skipDownload, auto }
 */
async function run(targets, job, opts) {
  opts = opts || {};
  const catalog = require('./catalog');
  const t0 = Date.now();
  const comps0 = competitors().filter((c) => c.enabled !== false);
  const undetected = comps0.filter((c) => c.kind === 'auto' || !c.kind);
  if (undetected.length) {
    job && job.progress(0, 0, 'Έλεγχος ανταγωνιστών…');
    await detectAll(null, (c) => undetected.some((u) => u.id === c.id));
  }
  const comps = readable();
  if (!comps.length) throw new Error('Κανένας ανταγωνιστής δεν διαβάζεται αυτόματα. Πρόσθεσε καταστήματα WooCommerce ή Shopify στη λίστα.');
  let dl = { done: [], errors: [] };
  if (!opts.skipDownload) {
    job && job.log(`Ενημέρωση καταλόγων ${comps.length} ανταγωνιστών…`);
    // shops read through their site map open only the pages that look like our products, a limited number per run
    let extra = null;
    if (comps.some((c) => c.kind === 'sitemap')) {
      const tl = targets && targets.length ? targets : targetsAll();
      extra = { want: await wantedPages(tl, { sf: catalog.byId('sf'), st: catalog.byId('st') }), budget: Math.max(20, Number(settings.all().sitemapPages) || 200) };
    }
    // a few products (a research from a product's page): the shops read in the last day are not read again — the
    // daily research keeps them fresh; only an old or missing catalog is read now
    const fresh = (c) => { const at = compcat.load(c.id).at; store.forget('comp-' + c.id); return at && Date.now() - new Date(at).getTime() < FRESH_FOR_FEW_MS; };
    const toRead = targets && targets.length ? comps.filter((c) => !fresh(c)) : comps;
    if (toRead.length < comps.length) job && job.log(`${comps.length - toRead.length} από ${comps.length} καταστήματα διαβάστηκαν πρόσφατα: χρησιμοποιείται ο κατάλογός τους.`);
    if (toRead.length) dl = await compcat.syncAll(toRead, job, catalog.makeProgress(job), extra);
    if (job && job.cancelled()) { const m = store.read('market-meta', {}); m.pausedUntil = new Date(Date.now() + 2 * 36e5).toISOString(); store.write('market-meta', m); return { stopped: true, done: 0, withData: 0, similar: 0, changes: 0, errors: dl.errors }; }
  }
  const withCatalog = comps.filter((c) => (compcat.load(c.id).products || []).length);
  if (!withCatalog.length) throw new Error('Δεν κατέβηκε κανένας κατάλογος ανταγωνιστή: ' + dl.errors.map((e) => e.name + ' — ' + e.error).join(' · '));

  const whole = !(targets && targets.length);
  const list = whole ? targetsAll() : targets;
  const byId = { sf: catalog.byId('sf'), st: catalog.byId('st') };
  // 17.000 products against every shop: in slices, so the screens keep answering (a small cloud machine would
  // otherwise freeze for half a minute per competitor)
  const bg = require('./bg');
  const pace = bg.pacer();
  const all = results();
  const dec = decisions();
  const changes = [];
  const at = U.nowIso();
  // EANs we know for our own products (found at the suppliers): the surest proof of "the same product"
  const found = (store.read('enrich-cache', null) || {}).products || {};
  const eanOf = (key) => { const e = found[key]; return e && e.data && e.data.ean ? e.data.ean : ''; };
  const readableIds = new Set(comps.map((c) => c.id));
  // our products once; then one competitor catalog in memory at a time (the indexes are the big part)
  const work = [];
  for (const t of list) {
    if (pace.due()) await pace.rest();
    const p = byId[t.site] && byId[t.site].get(Number(t.id));
    if (!p) continue;
    const key = t.site + ':' + p.id;
    const d = dec[key] || {};
    const f = features(p, { ean: eanOf(key) });
    const prev = all[key] || null;
    // what each shop offered at the last run: replaced shop by shop as each one is compared again (a shop whose
    // catalog could not be read today keeps its last offer; a shop taken off the list loses it)
    const cur = new Map(), manual = [];
    let dropped = false;
    // (the prices found on the internet stay beside them, like the ones written by hand)
    if (prev) for (const c of prev.competitors) { if (c.manual || c.web) manual.push(c); else if (readableIds.has(c.competitorId)) cur.set(c.competitorId, c); else dropped = true; }
    work.push({ t, p, key, f, prev, cur, manual, touched: !prev || dropped, yes: new Set(d.yes || []), no: new Set(d.no || []), variant: new Set(d.variant || []), searchable: !!(f.keys.length || f.sku || f.codes.length || f.gtin || f.code) });
  }
  // ---- progress that is never lost ----
  // A whole run is done shop by shop, and after each shop what was found is written down together with a note
  // «this shop is done, with this reading of its catalog». If the run is stopped (by a person, a restart of the free
  // cloud machine, a crash) the next run goes on with the shops that are left: nothing is compared twice, nothing
  // that was found is thrown away.
  const cm = store.read('catalog-meta', null) || {};
  const sig = [localDay(new Date(at)), LOGIC_VERSION, MATCH_VERSION, (cm.sf || {}).syncedAt || '', (cm.st || {}).syncedAt || ''].join('|');
  let prog = whole ? store.read(PROGRESS, null) : null;
  if (!prog || prog.sig !== sig || opts.fresh) prog = { sig, startedAt: at, done: {}, changes: 0 };
  const resumed = whole ? withCatalog.filter((c) => prog.done[c.id] && prog.done[c.id] === (compcat.load(c.id).at || '')).length : 0;
  if (resumed) job && job.log(`Συνέχεια από εκεί που είχε μείνει: ${resumed} από ${withCatalog.length} καταστήματα είχαν ήδη συγκριθεί.`);
  job && job.progress(0, list.length, 'Σύγκριση με ' + withCatalog.length + ' καταστήματα…');
  const commit = (w) => {
    const offers = [...w.cur.values()].concat(w.manual);
    for (const o of offers) { o.ignored = w.no.has(o.url); if (w.yes.has(o.url)) { o.match = 'exact'; o.confirmed = true; } if (w.variant && w.variant.has(o.url)) { o.match = 'family'; o.variantOk = true; } }
    const prev = w.prev;
    const entry = compute(w.t.site, w.p, { at, name: w.p.name, competitors: offers, prevStats: prev && prev.stats && prev.stats.count && prev.at !== at ? { min: prev.stats.min, median: prev.stats.median, at: prev.at } : (prev && prev.prevStats) || null });
    if (!offers.length && !prev && !entry.loss) { delete all[w.key]; return; } // nothing to keep (a sale at a loss is always kept)
    all[w.key] = entry;
  };
  let lastSave = Date.now(), unsaved = [], step = 0, compared = 0;
  const save = async (force) => {
    if (!(unsaved.length || (force && work.some((w) => w.touched))) || (!force && Date.now() - lastSave < 45000)) return;
    for (const w of work) { if (w.touched) { commit(w); w.touched = false; } if (pace.due()) await pace.rest(); }
    await store.writeAsync('market', all, bg.breathe);
    if (force) { try { require('./pricehistory').observe(all); } catch (e) { console.error('price history:', e.message); } }
    if (whole) { for (const [id, catAt] of unsaved) prog.done[id] = catAt; prog.at = U.nowIso(); prog.changes += changes.length; store.write(PROGRESS, prog); }
    if (changes.length) { const log = store.read('market-changes', []); store.write('market-changes', changes.splice(0).concat(log).slice(0, 400)); }
    unsaved = []; lastSave = Date.now();
  };
  for (const c of withCatalog) {
    if (job && job.cancelled()) break;
    step++;
    const catAt = compcat.load(c.id).at || '';
    if (whole && !opts.fresh && prog.done[c.id] && prog.done[c.id] === catAt) { store.forget('comp-' + c.id); continue; } // already compared with this reading of its catalog
    // a few products: only the shop's items that share a word or a code with them are indexed (a whole index per shop
    // is the slow part of a research, and pointless for one product)
    const ix = !whole && work.length <= FEW ? await bg.drain(quickIndexGen(c.id, work)) : await bg.drain(indexGen(c.id));
    for (const w of work) {
      if (pace.due()) { await pace.rest(); if (job && job.cancelled()) break; }
      const o = w.searchable ? bestIn(w.f, ix, c, w.yes, w.no) : null;
      const before = w.cur.get(c.id);
      if (!o && !before) continue;
      if (o) {
        // price changes since the last run (only for products they can actually sell)
        if (before && before.url === o.url && before.price > 0 && Math.abs(before.price - o.price) >= 0.01 && o.match === 'exact' && o.inStock !== false) {
          o.prevPrice = before.price;
          changes.push({ at, site: w.t.site, id: w.p.id, name: w.p.name, shop: o.shop, url: o.url, from: before.price, to: o.price, ours: w.p.price });
        }
        w.cur.set(c.id, o);
      } else w.cur.delete(c.id);
      w.touched = true;
    }
    idxCache.delete(c.id);
    store.forget('comp-' + c.id);
    if (job && job.cancelled()) break; // a shop compared only in part is not marked as done
    compared++;
    unsaved.push([c.id, catAt]);
    job && job.progress(Math.round((step / withCatalog.length) * list.length * 0.95), list.length, `Σύγκριση… ${step}/${withCatalog.length} καταστήματα`);
    await save(false);
  }
  const stopped = !!(job && job.cancelled());
  // products without any offer and without an earlier result still get their entry looked at once (sale at a loss)
  if (!stopped) for (const w of work) if (!w.prev && !w.cur.size && !w.manual.length) w.touched = true;
  await save(true);
  let done = 0, withData = 0, similar = 0;
  for (const w of work) { done++; const e = all[w.key]; if (!e) continue; if (e.stats && e.stats.count) withData++; if (e.stats && e.stats.similar) similar++; }
  const complete = !stopped && (!whole || withCatalog.every((c) => prog.done[c.id]));
  const coverage = catalogCoverage(withCatalog);
  const meta = Object.assign(store.read('market-meta', {}), {
    seconds: Math.round((Date.now() - t0) / 1000), compared: done, withData, similar, competitors: withCatalog.length,
    errors: dl.errors.map((e) => ({ name: e.name, error: e.error })),
    // where a whole run stands: how many shops are done, whether it is finished
    progress: whole ? { at: U.nowIso(), done: withCatalog.filter((c) => prog.done[c.id]).length, of: withCatalog.length, complete, stopped, catalogs: coverage } : store.read('market-meta', {}).progress || null,
  });
  if (whole && complete) Object.assign(meta, { lastRun: at, lastRunDay: localDay(new Date(at)), auto: !!opts.auto, changes: prog.changes, pausedUntil: null });
  // stopped by a person: the automatic run does not start again at once (it goes on later, from where it was)
  if (whole && stopped) meta.pausedUntil = new Date(Date.now() + 2 * 36e5).toISOString();
  store.write('market-meta', meta);
  // the competitor catalogs are big: free the memory until the next run
  idxCache.clear();
  // the fixes take brands, EANs and photos from the shops with the same product: built again (in the background)
  try { require('./fixes').invalidate(); } catch (_) { /* not loaded */ }
  if (stopped) { job && job.log(`Σταμάτησε: ${meta.progress ? meta.progress.done : compared} από ${withCatalog.length} καταστήματα είναι φυλαγμένα· η επόμενη έρευνα συνεχίζει από εκεί.`); return { done, withData, similar, changes: prog.changes, errors: dl.errors, stopped: true, shops: meta.progress }; }
  job && job.progress(list.length, list.length, `Έτοιμο: ${withData.toLocaleString('el-GR')} από ${done.toLocaleString('el-GR')} προϊόντα έχουν τιμές αγοράς.`);
  return { done, withData, similar, changes: prog.changes, errors: dl.errors, shops: meta.progress, resumed };
}
const PROGRESS = 'market-progress';
// bump when the rules of «the same product» change: every shop is then compared again once
const MATCH_VERSION = 14; // 14: (10/12) words that describe (rechargeable, waterproof, lumens) and a spec of a unit our title does not write are no «extra» model word // 13: (10/12) DOT / SIGHT / REFLEX are what a sight IS, not a model word (Holosun HS510C Red Dot = HS510C); a pack on both sides with unnamed contents = for a person // 12: (8/12) a size read from the code (74369-019-L ≠ -XL), the maker's MPN, a code written in our title, provisional suffix rules; the same EAN / whole code with titles naming another colour / size / generation = conflict, never «the same» // 11: brand FIELDS first (two brands = two products; same EAN / code / our brand in their title with another field = conflict), another embroidery = another product // 10: a number after the model code is the variant (K13079-01 ≠ -06), more colour words, sizes S/M/L, one letter is no model word // 9: a colour word inside the model name both titles write (BLACK EAGLE, URBAN LINE) is the model, not the colour // 8: a competitor's product in several colours (Shopify, kept one by one): OUR colour's price / stock / code, or «another variant» when they lack it // 7: the same valid EAN is checked before «another brand» (MIL-TEC / Sturm / Mil Tec) // 6: another colour = the same family, another variant (not counted) // 5: 5: EANs of their variants count; same model code + another EAN = similar // 4: 4: a product without a brand takes theirs when our title names it // 3: pieces written as PCS / ΤΕΜ / ΤΜΧ are the same word

/** The date on this PC's calendar (not UTC), e.g. 2026-10-29. */
function localDay(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/** Is today's automatic research due? (once a day, after the chosen hour, while the app is open) */
function dailyDue(now) {
  const s = settings.all();
  if (!s.marketAuto) return false;
  if (!readable().length) return false;
  const meta = store.read('market-meta', {});
  const d = now || new Date();
  if (meta.lastRunDay === localDay(d)) return false;
  if (meta.pausedUntil && new Date(meta.pausedUntil).getTime() > d.getTime()) return false; // a person stopped it: later, from where it was
  return d.getHours() >= (Number(s.marketHour) || 0);
}

// ---------- Search (fallback for new products when no catalog is there yet) ----------
function queriesFor(p) {
  const brandAll = tokensOf(p.brand || '');
  const brand = (brandAll.find((t) => !GENERIC_BRAND.has(ntok(t))) || '').toLowerCase();
  const keys = tokensOf(p.name).filter((t) => !/[Ͱ-Ͽ]/.test(t) && !COLORS.has(ntok(t)) && !SIZES.has(ntok(t)) && !FILLER.has(ntok(t)) && !brandAll.includes(t));
  const codes = codeTokens(p.name, '');
  const q = [];
  if (keys.length) q.push((brand ? brand + ' ' : '') + keys.slice(0, 4).join(' '));
  for (const c of codes.slice(0, 1)) q.push(c);
  if (keys.length >= 2) q.push(keys.slice(0, 3).join(' '));
  if (!q.length) q.push(U.collapse(p.name).split(' ').slice(0, 5).join(' '));
  const sku = String(p.sku || '').trim();
  if (sku.length >= 5 && /\d/.test(sku) && /[A-Za-z]/.test(sku)) q.push(sku);
  return [...new Set(q.map((x) => x.toLowerCase()))];
}
async function searchWoo(c, q, gap) {
  const r = await http.getJson(`${c.url}/wp-json/wc/store/v1/products?search=${encodeURIComponent(q)}&per_page=20`, { gap, retries: 1, timeout: 20000 });
  return (Array.isArray(r.json) ? r.json : []).map(compcat.fromWoo);
}
async function searchShopify(c, q, gap) {
  const r = await http.getJson(`${c.url}/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=10`, { gap, retries: 1, timeout: 20000 });
  const items = (((r.json || {}).resources || {}).results || {}).products || [];
  return items.map((p) => ({ id: p.id, n: p.title, s: '', b: p.vendor || '', u: p.url && p.url.startsWith('/') ? c.url + p.url.split('?')[0] : p.url, p: U.parseNumber(p.price), pm: 0, r: 0, st: p.available !== false, i: p.image || '', c: 'EUR' }));
}

/**
 * Research one product (e.g. a new product before it is in the shop): the downloaded catalogs first,
 * a live search on the shops that have no catalog yet.
 */
async function researchOne(p, comps, gap) {
  const f = features(p);
  const found = [];
  const errors = [];
  const qs = queriesFor(p);
  await Promise.all(comps.map(async (c) => {
    const cat = compcat.load(c.id);
    if ((cat.products || []).length) { const o = bestIn(f, indexFor(c.id), c); if (o) found.push(o); return; }
    const items = [];
    for (const q of qs) {
      try { items.push(...(c.kind === 'shopify' ? await searchShopify(c, q, gap) : await searchWoo(c, q, gap))); } catch (e) { errors.push(c.name + ': ' + e.message); if (/Cloudflare|404|403/.test(e.message)) break; }
    }
    const ix = { items, feats: items.map(candFeatures), post: new Map() };
    items.forEach((x, i) => { for (const t of ix.feats[i].set) { let a = ix.post.get(t); if (!a) ix.post.set(t, (a = [])); a.push(i); } if (ix.feats[i].sku) { const k = '#' + ix.feats[i].sku; let a = ix.post.get(k); if (!a) ix.post.set(k, (a = [])); a.push(i); } });
    const o = bestIn(f, ix, c);
    if (o) found.push(o);
  }));
  return { competitors: found, queries: qs, errors };
}

// ---------- The user's corrections ----------
function decide(site, id, url, answer, opts) {
  const key = site + ':' + Number(id);
  // every yes / no is kept with what the program had said (Ακρίβεια & εκμάθηση: how right it is, what it learns)
  if (!(opts && opts.noRecord) && (answer === 'yes' || answer === 'no')) {
    const c0 = ((results()[key] || {}).competitors || []).find((c) => c.url === url);
    if (c0) try { require('./accuracy').record({ k: key, url, kind: c0.web ? 'web' : 'price', prog: { match: c0.confirmed ? 'confirmed' : c0.match, how: c0.how, why: c0.why, score: c0.score, used: !!c0.used }, verdict: answer, by: (opts && opts.by) || '' }); } catch (_) { /* measuring only */ }
  }
  store.update('market-decisions', {}, (all) => {
    const d = all[key] || { yes: [], no: [] };
    d.yes = d.yes.filter((u) => u !== url); d.no = d.no.filter((u) => u !== url); d.variant = (d.variant || []).filter((u) => u !== url);
    // «variant»: the same model in another colour / size — not «the same», not thrown away: its price is evaluated
    if (answer === 'yes') d.yes.push(url); else if (answer === 'no') d.no.push(url); else if (answer === 'variant') d.variant.push(url);
    if (!d.variant.length) delete d.variant;
    if (d.yes.length || d.no.length || (d.variant || []).length) all[key] = d; else delete all[key];
    return all;
  });
  const catalog = require('./catalog');
  const p = catalog.load(site).products.find((x) => x.id === Number(id));
  const all = results();
  const e = all[key];
  if (!e || !p) throw new Error('Δεν βρέθηκε.');
  for (const c of e.competitors) if (c.url === url) {
    c.ignored = answer === 'no';
    // (what the program had said is kept, so that an undo gives it back)
    if ((answer === 'yes' || answer === 'variant') && !c.match0) c.match0 = c.match;
    if (answer === 'yes') { c.match = 'exact'; c.confirmed = true; } else if (c.confirmed) { delete c.confirmed; }
    if (answer === 'variant') { c.match = 'family'; c.variantOk = true; } else if (c.variantOk) delete c.variantOk;
    if (!answer && c.match0) { c.match = c.match0; delete c.match0; }
  }
  e.competitors = e.competitors.filter((c) => !(c.manual && c.ignored));
  all[key] = compute(site, p, e);
  // (31/12, B229) the answer itself is already on the disk (market-decisions); this 46 MB file is written in slices a few
  //  seconds later — every «ναι / όχι» stopped the program for ~0,6″ (2–5″ with the computer busy)
  store.writeSoon('market', all);
  return all[key];
}
function toggleIgnore(site, id, url) {
  const e = results()[site + ':' + id];
  const c = e && e.competitors.find((x) => x.url === url);
  return decide(site, id, url, c && c.ignored ? '' : 'no');
}

function addManual(site, id, input) {
  const catalog = require('./catalog');
  const p = catalog.load(site).products.find((x) => x.id === Number(id));
  if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
  const price = U.parseNumber(input.price);
  if (!(price > 0)) throw new Error('Δώσε τιμή.');
  const all = results();
  const key = site + ':' + p.id;
  const e = all[key] || { at: U.nowIso(), name: p.name, competitors: [] };
  const shop = U.collapse(input.shop || 'Κατάστημα');
  e.competitors = e.competitors.filter((c) => !(c.manual && c.shop === shop));
  // a price written by hand counts for 14 days (then it must be confirmed again), or with no end when asked for
  const days = input.noExpiry ? 0 : Math.max(1, Math.min(365, Number(input.days) || MANUAL_DAYS));
  e.competitors.push({ shop, url: String(input.url || ''), name: p.name, price, inStock: input.inStock !== false, match: 'exact', score: 1, manual: true, country: 'GR', at: U.nowIso(), expires: days ? new Date(Date.now() + days * 864e5).toISOString() : null });
  all[key] = compute(site, p, e);
  store.write('market', all);
  return all[key];
}

/** Recalculate suggestions after settings or our prices change. */
const LOGIC_VERSION = 9; // 9: (14/12) only Greek shops count in the price, always (a shop abroad never asks for approval; .cy is not Greek) // 8: (10/12) one shop counts once (two addresses, catalog + internet), a brand's official site / our own sites never count, rank in shops // 7: the same model in another colour counts for the price (unless far from it; unknown stock is no reason) // 6: a competitor's price written by hand counts 14 days (or with no end) // 5: a new shop of the internet counts after a yes for it // // bump when the rules of stats()/suggest()/decision() change // 4: unknown stock never counts
/** A price written by hand whose time has come (it still counts in the saved results) → those results are worked out again. */
function manualExpired() {
  const now = Date.now();
  for (const e of Object.values(results())) for (const c of e.competitors || []) {
    if (!c.manual || c.expires === null || c.flag === 'stale' || c.ignored) continue;
    const end = c.expires ? new Date(c.expires).getTime() : new Date(c.at || 0).getTime() + MANUAL_DAYS * 864e5;
    if (end < now) return true;
  }
  return false;
}
function recompute() {
  const catalog = require('./catalog');
  const all = results();
  const byId = { sf: new Map(catalog.load('sf').products.map((p) => [p.id, p])), st: new Map(catalog.load('st').products.map((p) => [p.id, p])) };
  for (const key of Object.keys(all)) {
    const [site, id] = key.split(':');
    const p = byId[site] && byId[site].get(Number(id));
    if (p) compute(site, p, all[key]); else delete all[key];
  }
  store.write('market', all);
}
/** The same in slices: the screens keep answering while thousands of results are recalculated (small cloud machine). */
async function recomputeAsync() {
  const catalog = require('./catalog');
  const pace = require('./bg').pacer();
  const all = results();
  const byId = { sf: catalog.byId('sf'), st: catalog.byId('st') };
  for (const key of Object.keys(all)) {
    const [site, id] = key.split(':');
    const p = byId[site] && byId[site].get(Number(id));
    if (p) compute(site, p, all[key]); else delete all[key];
    if (pace.due()) await pace.rest();
  }
  store.write('market', all);
}

/**
 * Rows for the screen / reports. q: { verdict, q (text), page, per, similar: '1' }
 * On the ads site, products that are also on SpecialForces show the SpecialForces research.
 */
function overview(site, q) {
  q = q || {};
  const catalog = require('./catalog');
  const all = results();
  const cat = catalog.load(site);
  const rows = [];
  const L = site === 'st' ? catalog.links() : null;
  const flow = require('./flow');
  const banned = site === 'st' ? catalog.bannedOnAds() : new Set(); // not allowed on the ads site: no price work for them
  for (const p of cat.products) {
    if (p.type === 'variation' || banned.has(p.id)) continue;
    let e = all[site + ':' + p.id], master = false;
    if (!e && L && L.stToSf.has(p.id)) { e = all['sf:' + L.stToSf.get(p.id)]; master = !!e; }
    // never found at any shop: shown too («Χωρίς στοιχεία»), with where the search on the internet stands
    if (!e) e = { at: null, stats: { count: 0 }, competitors: [], action: 'nodata', reason: 'Δεν βρέθηκε ακόμα σε κανένα κατάστημα (ούτε στους ανταγωνιστές, ούτε στο internet).' };
    const st = e.stats || { count: 0 };
    // (10/12) a product of the ads site that is also on SpecialForces shows SpecialForces' research: its decision and
    // new price were worked out for SpecialForces' price, so that is «our price» on the row (this site's own, when it
    // differs, is said beside it) — before, the row put this site's price next to the other's decision
    const ours = master && e.ourPrice > 0 ? e.ourPrice : p.price;
    rows.push({
      id: p.id, name: p.name, brand: p.brand, sku: p.sku, img: p.thumb || p.images[0] || '', url: p.url, ourPrice: ours, sitePrice: master && Math.abs((p.price || 0) - ours) >= 0.01 ? p.price : 0, at: e.at, stats: st, suggested: e.suggested, how: e.how || '',
      floor: e.floor, raised: e.raised, cost: e.cost || 0, rrp: e.rrp || 0, verdict: verdict(e), action: verdict(e), reason: e.reason || '', rank: e.rank || 0, of: e.of || 0, vsMedian: e.vsMedian == null ? null : e.vsMedian,
      competitors: e.competitors, diff: e.suggested && ours ? U.r2(e.suggested - ours) : 0, type: p.type, master,
      prevStats: e.prevStats || null, bigDrop: !!e.bigDrop, careful: !!e.careful, stage: flow.stageOf(site, p.id),
      key: (master ? 'sf:' + L.stToSf.get(p.id) : site + ':' + p.id),
    });
  }
  // the search on the internet: waiting in the queue, looked up (with or without a price), not yet
  const ws = require('./codefind').stateOf(rows.map((r) => r.key));
  for (const r of rows) {
    const w = ws[r.key];
    // «no price» is not «not found», and «not found» is not «the search failed»: each said as it is
    const st = !w ? 'never' : w.prices ? 'found' : w.hits ? 'noprice' : ['not_found', 'no_results', 'family_only'].includes(w.status) || !w.status ? 'notfound' : w.status;
    r.web = queuedWeb.has(r.key) ? { state: 'queued' } : w ? { state: st, status: w.status || '', at: w.at, hits: w.hits, prices: w.prices, family: w.family || 0 } : { state: 'never' };
  }
  const counts = { lower: 0, raise: 0, hold: 0, watch: 0, nodata: 0, similar: 0, suspect: 0, all: rows.length, products: cat.products.filter((p) => p.type !== 'variation').length, notReady: rows.filter((r) => r.stage && r.stage < 4).length };
  for (const r of rows) { counts[r.action] = (counts[r.action] || 0) + 1; if (r.stats.similar) counts.similar++; if (r.stats.suspect) counts.suspect++; }
  // (10/12) what the suggestions mean in money, per piece sold (the products that can change here, not SpecialForces')
  const sum = (a) => { const xs = rows.filter((r) => r.action === a && r.suggested && !r.master && r.ourPrice); return { n: xs.length, eur: U.r2(xs.reduce((t, r) => t + r.diff, 0)), pct: xs.length ? U.r2(xs.reduce((t, r) => t + r.diff / r.ourPrice, 0) / xs.length) : 0 }; };
  counts.money = { lower: sum('lower'), raise: sum('raise') };
  // how sure the market is: products whose price stands on ≥ minShops shops (each counted once)
  const need = Math.max(2, Math.round(Number(settings.all().minShops) || 2));
  counts.solid = rows.filter((r) => (r.stats.shops || 0) >= need).length;
  counts.thin = rows.filter((r) => r.stats.count && (r.stats.shops || 0) < need).length;
  counts.searching = rows.filter((r) => r.action === 'nodata' && r.web.state !== 'notfound').length;
  counts.notfound = rows.filter((r) => r.action === 'nodata' && r.web.state === 'notfound').length;
  const order = { lower: 0, raise: 1, watch: 2, hold: 3, nodata: 4 };
  let list = rows;
  const want = q.action || q.verdict;
  if (want && order[want] !== undefined) list = list.filter((r) => r.action === want);
  if (q.ready === '1') list = list.filter((r) => !r.stage || r.stage >= 4); // prices only for products whose code, facts and texts are done
  if (q.similar === '1') list = list.filter((r) => r.stats.similar > 0);
  if (q.suspect === '1') list = list.filter((r) => r.stats.suspect > 0);
  // «Χωρίς στοιχεία» in two: still to be looked up on the internet / looked up and not found anywhere
  if (q.web === 'searching') list = list.filter((r) => r.action === 'nodata' && r.web.state !== 'notfound');
  if (q.web === 'notfound') list = list.filter((r) => r.action === 'nodata' && r.web.state === 'notfound');
  if (q.q) { const t = U.foldKey(q.q).split(' ').filter(Boolean); list = list.filter((r) => { const h = U.foldKey(r.name + ' ' + (r.sku || '') + ' ' + (r.brand || '')); return t.every((x) => h.includes(x)); }); }
  // the biggest money first: the largest change, then the farthest from the market
  list.sort((a, b) => order[a.action] - order[b.action] || Math.abs(b.diff) - Math.abs(a.diff) || Math.abs(b.vsMedian || 0) - Math.abs(a.vsMedian || 0));
  const total = list.length;
  if (q.per) { const per = Math.min(500, Number(q.per) || 100), page = Math.max(1, Number(q.page) || 1); list = list.slice((page - 1) * per, page * per); }
  // the shown page only: what the history of each offer says (lowest / highest of 30 days, a «discount» never asked before)
  try {
    const ph = require('./pricehistory');
    list = list.map((r) => { const hist = ph.forProduct(r.key); if (!Object.keys(hist).length) return r; return Object.assign({}, r, { competitors: r.competitors.map((c) => (hist[c.url] && hist[c.url].sum ? Object.assign({}, c, { hist: hist[c.url].sum }) : c)) }); });
  } catch (_) { /* the history is optional */ }
  return { rows: list, counts, total, actions: ACTIONS, meta: store.read('market-meta', {}), changes: store.read('market-changes', []).filter((c) => c.site === site || (site === 'st' && c.site === 'sf')).slice(0, 50) };
}

/** Counts per action without building the rows (for the dashboard). */
function quickCounts(site, isReady) {
  const catalog = require('./catalog');
  const all = results();
  const byId = new Map(catalog.load(site).products.map((p) => [p.id, p]));
  const c = { lower: 0, raise: 0, hold: 0, watch: 0, nodata: 0, similar: 0, suspect: 0, loss: 0 };
  const banned = site === 'st' ? catalog.bannedOnAds() : new Set();
  for (const [key, e] of Object.entries(all)) {
    if (!key.startsWith(site + ':')) continue;
    const p = byId.get(Number(key.slice(site.length + 1)));
    if (!p || banned.has(p.id) || (isReady && !isReady(p.id))) continue;
    c[verdict(e)]++;
    if (e.stats && e.stats.similar) c.similar++;
    if (e.stats && e.stats.suspect) c.suspect++;
    if (e.loss && p.price > 0) c.loss++;
  }
  return c;
}

/** Many costs in one write: items [{ site, id, cost, rrp }]; only: keep a cost set by hand or by another list. */
function setCosts(items, source, onlyIf) {
  let n = 0;
  store.update('costs', {}, (c) => {
    for (const it of items) {
      const k = it.site + ':' + it.id;
      if (onlyIf && !onlyIf(c[k])) continue;
      const cost = U.r2(U.parseNumber(it.cost));
      if (!(cost > 0)) continue;
      const rrp = U.parseNumber(it.rrp);
      c[k] = Object.assign({ cost, source, at: U.nowIso() }, rrp > 0 ? { rrp: U.r2(rrp) } : {});
      n++;
    }
    return c;
  });
  return n;
}

/** Our cost (without VAT) for a product; rrp = the supplier's suggested retail price, when the price list has one. */
function setCost(site, id, cost, source, rrp) {
  store.update('costs', {}, (c) => {
    const n = U.parseNumber(cost);
    const r = U.parseNumber(rrp) || (c[site + ':' + id] && c[site + ':' + id].rrp) || 0;
    if (n > 0) c[site + ':' + id] = Object.assign({ cost: U.r2(n), source: source || 'manual', at: U.nowIso() }, r > 0 ? { rrp: U.r2(r) } : {}); else delete c[site + ':' + id];
    return c;
  });
}

module.exports = { priceRole, descEvidence, suffixRules, webOffer, clashOf: (our, cand) => { const c = candOf(cand); return knownClash(features(our), candFeatures(c)); }, titleSizes: (name) => titleSizes(tokensOf(name).map(ntok)), _id: { SIZES, WEAK, MODIFIERS, USED, WOMEN, KIDS, BUNDLE, tokensOf, ntok, colorsOf, colourOfTok, variantColours, sameBrand, brandTokens, FLAGS, EMB },  addCompetitors, variantOf, catalogCoverage, manualExpired, MANUAL_DAYS, sameBrand, MODIFIERS, setQueuedWeb, mergeWeb, WEB_DAYS, LOGIC_VERSION, ACTIONS, costInfo, decision, localDay, setCosts,
  quickCounts, competitors, competitorsView, saveCompetitor, removeCompetitor, detect, detectAll, searchUrlFor, run, dailyDue, addManual, decide, toggleIgnore, recompute, recomputeAsync, overview,
  candOf, wantedPages, coloursOf: (name) => colorsOf(tokensOf(name)), bestIn, indexGen, compute, decisions, PROGRESS, MATCH_VERSION, clearIndexes: () => idxCache.clear(),
  resultFor, results, suggest, stats, score, compare, features, candFeatures, codeBase, codeSame, codeClash, gtinOf, imageKey, queriesFor, keyTokens, setCost, floorFor, researchOne, targetsAll, readable,
};
