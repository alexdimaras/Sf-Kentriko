'use strict';
// SF Κέντρο — ΕΝΙΑΙΟ ΜΗΤΡΩΟ ΜΑΡΚΩΝ (master prompt 30/11 §2). One place that knows, for every brand:
//   the canonical name · other official spellings (aliases) · abbreviations · wrong spellings seen in the data ·
//   the official site · the sources that prove it · the relation of each name to the brand (same brand / abbreviation /
//   misspelling / the MANUFACTURER of the brand / a DISTRIBUTOR / verified DIFFERENT brand) · how sure · which products.
// Brand ≠ manufacturer ≠ distributor: STURM makes MIL-TEC (a match between them is the same maker, not a misspelling);
// a distributor never counts as the brand.
//
// Rules (they never change):
//   • Names are never merged because they LOOK alike. Similar spelling only makes a CANDIDATE for the report
//     («Μάρκες προς ενοποίηση»), with the products and the evidence; a person decides (decide()), and can take it back.
//   • A relation is «verified» only from the seed below (official site / independent shops, sources written down) or a
//     person's decision. Everything else is a candidate.
//   • Nothing here writes to a product: changes go through Διορθώσεις (a proposal with before/after, why, sources, %).
// Used by: market (matching, sameBrand), checks (titles), codefind (searches with every spelling), families (family
// key), fixes (brand proposals + «λάθος μάρκα»), cataloghealth (duplicates / wrong brand), catpredict (categories).
const store = require('./store');
const U = require('./util');

const KEY = 'brand-registry';
// («SMITH AND WESSON» = «SMITH & WESSON»; ™ ® out)
const sq = (s) => U.foldKey(U.decodeEntities(String(s || ''))).replace(/\s+(AND|ΚΑΙ|KAI)\s+/g, ' ').replace(/[^A-Z0-9Α-Ω]/g, '');
const REL = {
  alias: 'Ίδια μάρκα, άλλη επίσημη γραφή', abbr: 'Συντομογραφία της μάρκας', misspelling: 'Λάθος γραφή (βρέθηκε στα δεδομένα)',
  manufacturer: 'Κατασκευαστής της μάρκας (όχι η μάρκα)', distributor: 'Διανομέας / αντιπρόσωπος (όχι η μάρκα)', line: 'Σειρά προϊόντων της μάρκας', distinct: 'Διαφορετική μάρκα (επιβεβαιωμένο)',
};

// The seed: only what was checked against outside sources (30/11/2026 research, URLs kept). conf = how sure the relation is.
const SEED = [
  { canon: 'CRKT', full: 'Columbia River Knife & Tool', site: 'crkt.com', names: [['COLUMBIA RIVER KNIFE & TOOL', 'alias'], ['COLUMBIA RIVER KNIFE & TOOLS', 'misspelling'], ['COLUMBIA RIVER KNIFE', 'alias'], ['COLUMBIA RIVER KNIFE AND TOOL', 'alias']], conf: 0.99, sources: ['https://www.crkt.com/'] },
  // (ALBAINOX is the company AND a brand of its own: written as the maker only in text, never merged with TOKISU)
  { canon: 'TOKISU', maker: 'MARTINEZ ALBAINOX', names: [['TOKISHU', 'misspelling']], conf: 0.95,
    sources: ['https://www.surplusstore.co.uk/manufacturers/tokisu.html', 'https://knifecountryusa.com/store/manufacturer/2096/tokisu.html', 'https://www.chicagoknifeworks.com/manufacturer/tokisu/'], note: 'Σειρά μαχαιριών ιαπωνικού τύπου της ισπανικής Martinez Albainox· «TOKISHU» δεν υπάρχει ως μάρκα.' },
  { canon: 'DRYFIREMAG', names: [['DRY FIRE MAG', 'alias'], ['DRYFIRE MAG', 'alias'], ['DRYDIREMAG', 'misspelling'], ['DRY DIRE MAG', 'misspelling']], conf: 0.95,
    sources: ['https://www.brownells.com/brands/dryfiremag/', 'https://www.americanrifleman.org/content/preview-dryfiremag-training-magazine/'] },
  { canon: 'AMOMAX', country: 'TW', names: [], conf: 0.95, distinct: ['EARMOR', 'OPSMEN'],
    sources: ['https://military.eu/brands/amomax', 'https://militaria.pl/en/brands/amomax', 'https://www.airsoftgi.com/brand/Amomax-462', 'https://www.anareus.cz/gb/pistol-magazine-pouches/17770-amomax-universal-pistol-magazine-pouch-tan-AMX006-FDE.html'],
    note: 'Ταϊβανέζικη μάρκα θηκών/θηκών γεμιστήρων. Καμία εταιρική σχέση με EARMOR/OPSMEN (ωτοασπίδες) στις πηγές.' },
  { canon: 'EARMOR', maker: 'OPSMEN', names: [['OPSMEN', 'manufacturer']], conf: 0.95, distinct: ['AMOMAX'],
    sources: ['https://military.eu/en/brands/earmor', 'https://evike.com/brands/631/OPSMEN'], note: 'Ωτοασπίδες / επικοινωνίες της OPSMEN.' },
  { canon: 'ALBAINOX', full: 'Martinez Albainox', names: [['MARTINEZ ALBAINOX', 'alias']], conf: 0.9, sources: ['https://www.surplusstore.co.uk/manufacturers/tokisu.html'] },
  { canon: 'SORDIN', maker: 'WIKMANSHYTTAN SAFETY', names: [['MSA SORDIN', 'alias'], ['MSA', 'distributor']], conf: 0.9,
    sources: ['https://www.ishn.com/articles/108945-msa-completes-divestiture-of-sordin-ab-of-sweden', 'https://www.biospace.com/b-msa-b-completes-acquisition-of-b-sordin-ab-b-of-sweden'],
    note: 'Η MSA είχε τη Sordin 2004–2020 και μετά έμεινε διανομέας· η μάρκα των ωτοασπίδων είναι SORDIN.' },
  { canon: 'H&N', site: 'hn-sport.de', full: 'Haendler & Natermann', names: [['H&N SPORT', 'alias'], ['HAENDLER & NATERMANN', 'alias'], ['HAENDLER NATERMANN', 'alias'], ['H&N EXCITE', 'line'], ['H&N BARACUDA', 'line'], ['H&N BARRACUDA', 'line']], conf: 0.97, distinct: ['HECKLER & KOCH'],
    sources: ['https://hn-sport.de/en/about-hn', 'https://militaria.pl/en/brands/haendler-natermann'] },
  { canon: 'MIL-TEC', site: 'mil-tec.de', maker: 'STURM', names: [['MILTEC', 'alias'], ['MIL TEC', 'alias'], ['STURM MIL-TEC', 'alias'], ['STURM', 'manufacturer'], ['STURM HANDELS', 'manufacturer']], conf: 0.99, sources: ['https://www.mil-tec.de/'] },
  { canon: 'MORAKNIV', site: 'morakniv.se', names: [['MORA', 'alias'], ['MORA OF SWEDEN', 'alias']], conf: 0.97, sources: ['https://morakniv.se/'] },
  { canon: '5.11 TACTICAL', site: '511tactical.com', names: [['5.11', 'alias'], ['511 TACTICAL', 'alias'], ['FIVE ELEVEN', 'alias']], conf: 0.99, sources: ['https://www.511tactical.com/'] },
  { canon: 'HELIKON-TEX', site: 'helikon-tex.com', names: [['HELIKON', 'alias'], ['HELIKON TEX', 'alias']], conf: 0.99, sources: ['https://www.helikon-tex.com/'] },
  { canon: 'MECHANIX WEAR', site: 'mechanix.com', names: [['MECHANIX', 'alias']], conf: 0.99, sources: ['https://www.mechanix.com/'] },
  { canon: 'NITECORE', site: 'nitecore.com', names: [['NITECORE USA', 'distributor'], ['NITE CORE', 'alias']], conf: 0.97, sources: ['https://flashlight.nitecore.com/'] },
  { canon: 'CONDOR', site: 'condoroutdoor.com', names: [['CONDOR OUTDOOR', 'alias']], conf: 0.95, sources: ['https://www.condoroutdoor.com/'] },
  // (2/12) a brand of many of our products (K-codes): known by name only — the relation to any other brand is NOT assumed
  { canon: 'PENTAGON', names: [['PENTAGON TACTICAL', 'alias']], conf: 0.85, sources: [], note: 'Μάρκα πολλών προϊόντων των δύο καταλόγων (κωδικοί K/D). Καμία σχέση με CONDOR ή άλλη μάρκα.' },
  { canon: 'HECKLER & KOCH', site: 'heckler-koch.com', names: [['H&K', 'abbr'], ['HK', 'abbr']], conf: 0.97, sources: ['https://www.heckler-koch.com/'] },
  { canon: 'TASMANIAN TIGER', site: 'tasmaniantiger.info', names: [['TT', 'abbr']], conf: 0.9, sources: ['https://www.tasmaniantiger.info/'] },
  { canon: 'SMITH & WESSON', site: 'smith-wesson.com', names: [['S&W', 'abbr']], conf: 0.97, sources: ['https://www.smith-wesson.com/'] },
  { canon: 'CZ', site: 'czub.cz', names: [['CESKA ZBROJOVKA', 'alias'], ['CZ USA', 'distributor']], conf: 0.97, sources: ['https://www.czub.cz/'] },
  // (30/11 D-30n, real catalog: FALCON was filed on FALX OPTICS binoculars, GLOCK on CZ pistols — different brands)
  { canon: 'FALX OPTICS', names: [['FALX', 'alias']], conf: 0.8, distinct: ['FALCON'], sources: [] },
];

// (tests / measurements: the detection WITHOUT any seed knowledge — proves it is general, not a list of known cases)
let useSeed = true;
function setSeed(on) { useSeed = !!on; memo = null; }
// the shops' own names are not brands of the products (SPECIALFORCES on an embroidered ΕΚΑΒ cap)
const HOUSE = /^(SPECIALFORCES|SPECIALFORCESGR|STRATIOTIKAEIDI|STRATIOTIKAEIDIGR|SF|NOBRAND|GENERIC|OEM)$/;
function data() { const d = store.read(KEY, null) || {}; d.learned = Array.isArray(d.learned) ? d.learned : []; d.history = Array.isArray(d.history) ? d.history : []; return d; }

let memo = null;
/** The registry (seed + a person's decisions) → { byKey: Map(sqName → { canon, rel, entry, conf, by }), distinct: Set('a|b'), entries } */
function index() {
  const d = data();
  const sig = useSeed + ':' + d.learned.length + ':' + (d.learned[d.learned.length - 1] || {}).at;
  if (memo && memo.sig === sig) return memo.v;
  const byKey = new Map(), distinct = new Set(), entries = new Map();
  // (10/12) the official sites a person approved / refused for a brand (by its key): brandKey → Set(site)
  const official = new Map(), officialNo = new Set();
  const pair = (a, b) => [sq(a), sq(b)].sort().join('|');
  const entryOf = (canon) => { const k = sq(canon); if (!entries.has(k)) entries.set(k, { canon, key: k, names: [], sources: [], conf: 0.9, distinct: [], origin: 'learned' }); return entries.get(k); };
  for (const e of useSeed ? SEED : []) {
    const x = Object.assign({ origin: 'seed' }, e, { key: sq(e.canon), names: e.names.map(([n, rel]) => ({ name: n, rel, by: 'seed' })), distinct: e.distinct || [] });
    entries.set(x.key, x);
  }
  // a person's decisions, oldest first; an undone decision does not count
  for (const r of d.learned) {
    if (r.undone) continue;
    if (r.verdict === 'distinct') { distinct.add(pair(r.a, r.b)); continue; }
    if (r.verdict === 'official' || r.verdict === 'official-no') {
      const bk = sq((r.names || [])[0] || ''), site = U.siteOf(r.site || '');
      if (!bk || !site) continue;
      if (r.verdict === 'official') { if (!official.has(bk)) official.set(bk, new Set()); official.get(bk).add(site); officialNo.delete(bk + '|' + site); }
      else { officialNo.add(bk + '|' + site); if (official.has(bk)) official.get(bk).delete(site); }
      continue;
    }
    if (r.verdict === 'same') {
      const e = entryOf(r.canon);
      for (const n of r.names || []) if (sq(n) !== e.key && !e.names.some((m) => sq(m.name) === sq(n))) e.names.push({ name: n, rel: r.rel || 'alias', by: r.by || 'owner', at: r.at });
      if (r.source) e.sources.push(r.source);
      if (r.site && !e.site) e.site = U.siteOf(String(r.site).replace(/^https?:\/\//i, '').split('/')[0]);
    }
  }
  for (const e of entries.values()) {
    for (const o of e.distinct) distinct.add(pair(e.canon, o));
    byKey.set(e.key, { canon: e.canon, rel: 'canon', entry: e, conf: e.conf });
    for (const n of e.names) {
      const k = sq(n.name);
      if (!k || byKey.has(k) && byKey.get(k).rel === 'canon') continue;
      byKey.set(k, { canon: e.canon, rel: n.rel, entry: e, conf: n.by === 'seed' ? e.conf : 0.97, by: n.by });
    }
  }
  memo = { sig, v: { byKey, distinct, entries, official, officialNo } };
  return memo.v;
}

/** What the registry knows about a name → { canon, key, rel, conf, entry } · null (unknown name). */
function resolve(name) {
  const k = sq(name);
  if (!k) return null;
  const hit = index().byKey.get(k);
  return hit ? { canon: hit.canon, key: sq(hit.canon), rel: hit.rel, conf: hit.conf, entry: hit.entry, by: hit.by || 'seed' } : null;
}
/** The key two names are compared by: the canonical brand for a name of the brand itself (alias, abbreviation,
 *  misspelling). A manufacturer / distributor keeps its own key (it is not the brand) unless `maker` is asked. */
function coreKey(name, o) {
  const r = resolve(name);
  if (!r) return sq(name);
  if (r.rel === 'distributor') return sq(name);
  if (r.rel === 'manufacturer' && !(o && o.maker)) return sq(name);
  return r.key;
}
/** Verified different brands (seed / a person said so): never merged, whatever the spelling. */
function distinct(a, b) { const x = coreKey(a, { maker: true }), y = coreKey(b, { maker: true }); return !!x && !!y && x !== y && index().distinct.has([x, y].sort().join('|')); }
/** The same brand by the registry (also the maker of the brand, when `maker`: MIL-TEC = STURM for matching shops). */
function same(a, b, o) { const x = coreKey(a, o), y = coreKey(b, o); return !!x && x === y; }
/** The canonical display name of a brand name (or the name itself, collapsed). */
function canon(name) { const r = resolve(name); return r && !['manufacturer', 'distributor'].includes(r.rel) ? r.canon : U.collapse(U.decodeEntities(String(name || ''))); }
/** Every spelling worth searching with (canonical, aliases, abbreviations of ≥3 letters) — never the misspellings. */
function alts(name) {
  const r = resolve(name);
  if (!r || ['manufacturer', 'distributor'].includes(r.rel)) return [];
  const out = [r.canon].concat(r.entry.full ? [r.entry.full] : []).concat(r.entry.names.filter((n) => n.rel === 'alias' || (n.rel === 'abbr' && sq(n.name).length >= 3)).map((n) => n.name));
  const seen = new Set([sq(name)]);
  return out.filter((x) => { const k = sq(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * (10/12 «να καταλαβαίνει το site επίσημο κατασκευαστή») The official sites of a brand (registrable domains: mil-tec.de):
 * the registry's own (seed, checked by hand) and the ones a person approved — for the brand, for any of its spellings and
 * for its maker (STURM → MIL-TEC's). A site a person refused never counts. lib/officialsite.js decides what they are trusted for.
 */
function officialSites(name) {
  const ix = index();
  const r = resolve(name);
  const keys = new Set([sq(name)]);
  const out = new Set();
  if (r) {
    keys.add(sq(r.canon));
    for (const n of r.entry.names || []) keys.add(sq(n.name));
    for (const s of [].concat(r.entry.site || [], r.entry.sites || [])) { const x = U.siteOf(s); if (x) out.add(x); }
  }
  for (const k of keys) for (const s of ix.official.get(k) || []) out.add(s);
  const canonK = sq(r ? r.canon : name);
  for (const s of [...out]) if ([...keys].some((k) => ix.officialNo.has(k + '|' + s)) || ix.officialNo.has(canonK + '|' + s)) out.delete(s);
  return [...out];
}
/**
 * (10/12 market) Every official site of every brand of the registry → site → brand name. A brand's own site sells at its
 * list price: never a market price, whatever brand the product has (an empty brand field, another spelling).
 */
const offMapMemo = new WeakMap();
function officialSiteMap() {
  const ix = index();
  let m = offMapMemo.get(ix);
  if (m) return m;
  m = new Map();
  for (const e of ix.entries.values()) for (const site of officialSites(e.canon)) if (!m.has(site)) m.set(site, e.canon);
  for (const [bk, set] of ix.official) for (const site of set) if (!m.has(site) && officialSites(bk).includes(site)) m.set(site, bk);
  offMapMemo.set(ix, m);
  return m;
}
/** The (brandKey|site) a person said are NOT the brand's official site (not proposed again). */
function officialRejected() { return new Set(index().officialNo); }
// (14/12) what a memo of answers that read the registry keys on: changes with every learned decision
function indexSig() { index(); return memo ? memo.sig : ''; }

// ---------- candidates (similar spelling ≠ proof) ----------
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return 9;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
const initials = (name) => U.foldKey(String(name || '')).split(/[\s&/.-]+/).filter((w) => /[A-Z]/.test(w) && !/^(AND|OF|THE)$/.test(w)).map((w) => w[0]).join('');
/** Why two names might be one brand (no proof): → { how, score } · null */
const lk = (s) => U.foldKey(U.decodeEntities(String(s || ''))).replace(/[^A-Z0-9Α-Ω]/g, '');
function lookAlike(a, b) {
  const x = lk(a), y = lk(b);
  if (!x || !y || x === y) return x && x === y ? { how: 'ίδια γράμματα (άλλα σημεία/κενά)', score: 0.9 } : null;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  // (one inside the other only as WHOLE words: PANDA / PANDA SAFETY yes — HERMAN / LEATHERMAN, HOPPE / GRASSHOPPERS no)
  const wa = U.foldKey(U.decodeEntities(String(a || ''))).split(/[^A-Z0-9Α-Ω]+/).filter(Boolean), wb = U.foldKey(U.decodeEntities(String(b || ''))).split(/[^A-Z0-9Α-Ω]+/).filter(Boolean);
  const [ws, wl] = wa.join('').length <= wb.join('').length ? [wa, wb] : [wb, wa];
  const wordIn = ws.length && wl.some((_, i) => ws.every((w, j) => wl[i + j] === w));
  if (s.length >= 4 && l.startsWith(s) && wordIn) return { how: `η μία γραφή είναι η άλλη με λέξη ακόμα (${ws.join(' ')} / ${wl.join(' ')})`, score: 0.6, ext: true };
  const d = lev(x, y);
  if (s.length >= 5 && d === 1) return { how: 'ένα γράμμα διαφορά', score: 0.7 };
  // the same sound written otherwise (X = KS, PH = F, CK = K, double letters, Y = I): ZORVEX / ZORVEKS
  const ph = (t) => t.replace(/KS/g, 'X').replace(/PH/g, 'F').replace(/CK/g, 'K').replace(/Y/g, 'I').replace(/(.)\1+/g, '$1');
  if (s.length >= 4 && ph(x) === ph(y)) return { how: 'ίδια προφορά, άλλη γραφή', score: 0.7 };
  if (s.length >= 7 && d === 2) return { how: 'δύο γράμματα διαφορά', score: 0.5 };
  const ia = initials(a), ib = initials(b);
  if (ia.length >= 3 && ia === y) return { how: `αρχικά του «${a}»`, score: 0.6 };
  if (ib.length >= 3 && ib === x) return { how: `αρχικά του «${b}»`, score: 0.6 };
  if (s.length >= 5 && wordIn) return { how: `η μία γραφή περιέχει την άλλη ως λέξη (${ws.join(' ')} / ${wl.join(' ')})`, score: 0.5, ext: true };
  return null;
}

/**
 * The brands of the catalogs, every name with where it is written (brand field · title · category name) → the groups of
 * names that might be ONE brand, and the products whose brand field contradicts their own title AND category.
 * lists: [{ site, products, categories }] (default: both catalogs). Pure reading.
 * → { names: n, groups: [{ key, canon, names: [{ name, field, title, cat, sites }], status, rel, why, evidence, products, sources, conf }],
 *     wrong: [{ site, id, name, filed, said, why, conf, proofs }] }
 */
function audit(lists) {
  if (lists) return require('./bg').drainSync(auditGen(lists));
  const v = auditVer();
  if (!auditMemo || auditMemo.v !== v) auditMemo = { v, r: require('./bg').drainSync(auditGen()) };
  return auditMemo.r;
}
// (23/12) the audit of both catalogs takes ~1″ and is asked by 5 screens: made once per state of the catalogs and of the
// brands' registry (the learned decisions, the suppliers)
let auditMemo = null, auditOn = null;
const auditVer = () => [require('./catalog').bothVer(), store.ver(KEY), store.ver('suppliers')].join('|');
/** The same as a generator, for a calculation that already runs in slices (the proposals). */
function* auditWarm() {
  const v = auditVer();
  if (auditMemo && auditMemo.v === v) return;
  const r = yield* auditGen();
  if (auditVer() === v) auditMemo = { v, r };
}
/** The same for a screen: in short slices (nobody else waits), one at a time. */
function auditSoon() {
  const v = auditVer();
  if (auditMemo && auditMemo.v === v) return Promise.resolve(auditMemo.r);
  if (auditOn && auditOn.v === v) return auditOn.p;
  const p = require('./bg').drainNow(auditGen()).then((r) => { if (auditVer() === v) auditMemo = { v, r }; return r; }).finally(() => { if (auditOn && auditOn.p === p) auditOn = null; });
  auditOn = { v, p };
  return p;
}
function* auditGen(lists) {
  const catalog = lists ? null : require('./catalog');
  const L = lists || catalog.SITES.map((site) => { const c = catalog.load(site); return { site, products: c.products, categories: c.categories }; });
  const names = new Map(); // sq → { name, field, title, cat, sites:Set, pids: [] }
  const note = (name, kind, site, pid) => {
    const k = sq(name);
    if (k.length < 2) return;
    const e = names.get(k) || names.set(k, { name: U.collapse(U.decodeEntities(name)).toUpperCase(), field: 0, title: 0, cat: 0, sites: new Set(), pids: [] }).get(k);
    e[kind]++; e.sites.add(site); if (pid && e.pids.length < 400) e.pids.push(site + ':' + pid);
  };
  const lead = new Map(); // the brand the title says (word after the Greek kind) per product
  const titleOf = new Map();
  for (const { site, products, categories } of L) {
    for (const p of products) {
      if (p.type === 'variation') continue;
      yield;
      titleOf.set(site + ':' + p.id, p.name);
      if (p.brand) note(p.brand, 'field', site, p.id);
    }
    for (const c of categories || []) note(c.name, 'cat', site, 0);
  }
  // a name in titles: only names already known as brands (field / registry), whole words
  const known = new Map([...names].filter(([, e]) => e.field > 0));
  for (const e of index().entries.values()) for (const n of [e.canon].concat(e.names.map((x) => x.name))) if (!known.has(sq(n))) known.set(sq(n), { name: n });
  const firstTok = new Map();
  for (const [k, e] of known) { const t = tokens(e.name); if (!t.length) continue; const l = firstTok.get(t[0]) || firstTok.set(t[0], []).get(t[0]); l.push({ k, t }); }
  for (const { site, products } of L) for (const p of products) {
    if (p.type === 'variation') continue;
    yield;
    const said = brandsSaid(p.name, firstTok);
    lead.set(site + ':' + p.id, said);
    for (const k of said) { const e = names.get(k); if (e) { e.title++; e.sites.add(site); } }
  }
  // (30/11, real catalog: TOKISHU in the field of 24 products, never in a title — their titles write TOKISU; CRKT, their
  // titles «COLUMBIA RIVER KNIFE») a brand of the field that its OWN products' titles (almost) never write: what do they
  // write in its place? A span of 1–4 words in ≥60% of them that looks like it (spelling, sound, initials) joins it.
  const fromTitles = new Map(); // span key → { name, n, of, brand }
  for (const [k, e] of names) {
    if (e.field < 2 || e.title > e.field * 0.2) continue;
    yield;
    const ps = e.pids.map((x) => titleOf.get(x)).filter(Boolean);
    if (ps.length < 2) continue;
    const cnt = new Map();
    for (const t of ps) { const tk = tokens(t); const seen = new Set(); for (let i = 0; i < tk.length; i++) for (let n = 1; n <= 4 && i + n <= tk.length; n++) { const sp = tk.slice(i, i + n).join(' '); if (seen.has(sp)) continue; seen.add(sp); cnt.set(sp, (cnt.get(sp) || 0) + 1); } }
    let best = null;
    for (const [sp, c] of cnt) {
      if (c < Math.max(2, Math.ceil(ps.length * 0.6)) || sq(sp) === k || sq(sp).length < 3) continue;
      if (/[Α-Ω]/.test(sp)) continue; // (a Greek word is the kind of the product, never its brand)
      const look = lookAlike(e.name, sp);
      const ini = initials(sp);
      const abbr = ini.length >= 3 && sp.split(' ').length >= 3 && lk(e.name).startsWith(ini) && lk(e.name).length - ini.length <= 1;
      const score = look ? look.score : abbr ? 0.6 : 0;
      if (score && (!best || c > best.c || (c === best.c && sp.length > best.sp.length))) best = { sp, c, how: look ? look.how : `αρχικά του «${sp}»`, score, ext: !!(look && look.ext) };
    }
    if (best) {
      const kk = sq(best.sp);
      const ex = names.get(kk) || names.set(kk, { name: best.sp, field: 0, title: 0, cat: 0, sites: new Set(e.sites), pids: [] }).get(kk);
      ex.title = Math.max(ex.title, best.c);
      fromTitles.set(kk, { brand: k, c: best.c, of: ps.length, how: best.how, score: best.score, ext: best.ext });
    }
  }
  // groups: names that look alike, or the registry ties
  const keys = [...names.keys()].filter((k) => names.get(k).field > 0 || resolve(names.get(k).name) || fromTitles.has(k));
  const parent = new Map(keys.map((k) => [k, k]));
  const find = (k) => { while (parent.get(k) !== k) k = parent.get(k); return k; };
  const why = new Map(), weak = [];
  for (let i = 0; i < keys.length; i++) for (let j = (yield, i + 1); j < keys.length; j++) {
    const a = names.get(keys[i]).name, b = names.get(keys[j]).name;
    if (distinct(a, b)) continue;
    const reg = same(a, b, { maker: true });
    const ft = fromTitles.get(keys[i]) && fromTitles.get(keys[i]).brand === keys[j] ? fromTitles.get(keys[i]) : fromTitles.get(keys[j]) && fromTitles.get(keys[j]).brand === keys[i] ? fromTitles.get(keys[j]) : null;
    const look = reg ? null : ft ? { how: `οι τίτλοι ${ft.c} από ${ft.of} προϊόντων με αυτή τη μάρκα γράφουν «${names.get(fromTitles.get(keys[i]) === ft ? keys[i] : keys[j]).name}» (${ft.how})`, score: Math.max(0.6, ft.score), ext: ft.ext } : lookAlike(a, b);
    if (!reg && !look) continue;
    why.set(keys[i] + '|' + keys[j], reg ? { how: 'μητρώο', score: 1 } : look);
    // (a weak likeness — two letters, one inside the other — never chains names into one group: GRASSHOPPERS is not
    //  CRAGHOPPERS because both look like GRAGHOPPERS; it stays a pair of its own for a person to look at)
    if (reg || look.score >= 0.6) parent.set(find(keys[i]), find(keys[j])); else weak.push([keys[i], keys[j]]);
  }
  const groups = new Map();
  for (const k of keys) { const r = find(k); (groups.get(r) || groups.set(r, []).get(r)).push(k); }
  for (const [a, b] of weak) if (find(a) !== find(b)) groups.set(a + '~' + b, [a, b]);
  const d = data();
  const out = [];
  for (const ks of groups.values()) {
    if (ks.length < 2) continue;
    const members = ks.map((k) => Object.assign({ key: k }, names.get(k), { sites: [...names.get(k).sites] }));
    const regs = members.map((m) => resolve(m.name)).filter(Boolean);
    const reg = regs[0] && regs.every((r) => r.key === regs[0].key) && members.every((m) => resolve(m.name)) ? regs[0] : null;
    // the canonical name: the registry's; else the spelling the titles use most (what customers read), then the field
    const ranked = members.slice().sort((a, b) => (b.title - a.title) || (b.field - a.field));
    const canonName = reg ? reg.canon : ranked[0].name;
    const decided = d.learned.filter((r) => !r.undone && r.group === groupKey(ks)).slice(-1)[0];
    const evidence = [];
    for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const w = why.get(ks[i] + '|' + ks[j]) || why.get(ks[j] + '|' + ks[i]); if (w) evidence.push(`${names.get(ks[i]).name} ~ ${names.get(ks[j]).name}: ${w.how}`); }
    const status = decided ? (decided.verdict === 'same' ? 'merged' : 'distinct') : reg ? 'verified' : 'candidate';
    // spelling (a letter, the sound: a misspelling — a proposal per product) or extension (COMETA / COMETA AIRGUNS: a
    // company name or a line — ONE decision of a person first, nothing proposed before it)
    let likeness = 'extension';
    for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const w = why.get(ks[i] + '|' + ks[j]) || why.get(ks[j] + '|' + ks[i]); if (w && !w.ext && w.how !== 'μητρώο') likeness = 'spelling'; }
    const rels = members.map((m) => { const r = resolve(m.name); return { name: m.name, rel: r ? r.rel : sq(m.name) === sq(canonName) ? 'canon' : 'unverified' }; });
    // misspellings in the brand FIELD are the ones to fix (a category or title may need a look too)
    const toFix = members.filter((m) => sq(m.name) !== sq(canonName) && m.field > 0 && (!resolve(m.name) || ['misspelling', 'alias', 'abbr'].includes(resolve(m.name).rel)));
    out.push({ likeness, key: groupKey(ks), canon: canonName, names: members.map((m) => ({ name: m.name, field: m.field, title: m.title, cat: m.cat, sites: m.sites })), rels,
      status, evidence, sources: reg ? reg.entry.sources : [], note: reg ? reg.entry.note || '' : '', conf: reg ? reg.conf : Math.max(0.3, ...evidence.map(() => 0.5)),
      products: toFix.reduce((a, m) => a + m.field, 0),
      // per product: does its OWN title write the canonical spelling? (product-level proof, for a group the registry
      // does not know yet: TOKISHU in the field, «ΜΑΧΑΙΡΙ TOKISU …» in the title)
      fix: toFix.map((m) => ({ from: m.name, to: canonName, n: m.field, pids: m.pids.slice(0, 400).map((k) => ({ k, title: inTitle(titleOf.get(k), canonName) && !inTitle(titleOf.get(k), m.name) })) })), decided: decided || null });
  }
  out.sort((a, b) => (b.status === 'verified') - (a.status === 'verified') || b.products - a.products);
  nameOf = new Map([...names].map(([k, e]) => [k, e.name]));
  return { names: names.size, groups: out, wrong: wrongBrands(L, lead) };
}
const COLOURW = /^(BLACK|BLK|WHITE|OLIVE|OD|GREEN|KHAKI|COYOTE|TAN|SAND|BROWN|GREY|GRAY|NAVY|BLUE|RED|MULTICAM|WOODLAND|CAMO|BEIGE|ORANGE|YELLOW|FOLIAGE|FDE|ΜΑΥΡΟ|ΜΑΥΡΗ|ΛΑΔΙ|ΧΑΚΙ|ΜΠΛΕ|ΓΚΡΙ|ΚΑΦΕ|ΑΣΠΡΟ|ΛΕΥΚΟ|ΚΟΚΚΙΝΟ|ΠΡΑΣΙΝΟ|ΜΠΕΖ)$/;
function inTitle(t, name) { const a = ' ' + tokens(t).join(' ') + ' ', b = tokens(name).join(' '); return !!b && a.includes(' ' + b + ' '); }
function tokens(name) { return U.foldKey(U.decodeEntities(String(name || ''))).split(/[^A-Z0-9Α-Ω&.]+/).map((w) => w.replace(/[.&]/g, '')).filter(Boolean); }
function brandsSaid(title, firstTok) {
  const t = tokens(title);
  const out = [];
  // («ΓΙΑ GLOCK»: the gun it fits, not its brand)
  const raw = U.foldKey(title).split(/\s+/);
  const skip = new Set(); raw.forEach((w, i) => { if (/^(ΓIA|GIA|FOR|ΓΙΑ)$/.test(w.replace(/[ΑΙ]/g, (c) => c))) { skip.add(i + 1); skip.add(i + 2); } });
  for (let i = 0; i < t.length; i++) {
    if (skip.has(i)) continue;
    for (const c of firstTok.get(t[i]) || []) if (c.t.every((x, j) => t[i + j] === x) && !out.includes(c.k)) out.push(c.k);
  }
  return out;
}
let nameOf = new Map();
function names0(k) { return nameOf.get(k) || ''; }
function groupKey(ks) { return ks.slice().sort().join('|'); }

/**
 * Products whose brand FIELD is contradicted: the title says another brand, and at least one more independent sign
 * agrees with the title (the product's category is named after the title's brand · the same model's other products ·
 * the registry says the two are different companies). One sign alone is never enough. → [{ site, id, name, filed, said, why, conf, proofs }]
 */
// materials and standards written in titles of MANY makers' products — never «the brand the title says»
const MATERIALS = new Set(['KYDEX', 'CORDURA', 'KEVLAR', 'GORETEX', 'GORE TEX', 'MOLLE', 'RIPSTOP', 'NEOPRENE', 'POLYMER', 'G10', 'FRN', 'TITANIUM', 'NYLON', 'DYNEEMA', 'HOLOSPORT', 'THINSULATE', 'POLARTEC', 'SOFTSHELL', 'FLEECE']);
function wrongBrands(L, lead) {
  const out = [];
  for (const { site, products, categories } of L) {
    const catName = new Map((categories || []).map((c) => [c.id, c.name]));
    // the same model: products whose title is the same except the colour/last word → their brand fields
    const byStem = new Map();
    // (the same model: the title without its colour / size words)
    const stem = (p) => tokens(p.name).filter((w) => !COLOURW.test(w) && !/^(XXS|XS|S|M|L|XL|XXL|XXXL|\dXL)$/.test(w)).slice(0, 5).join(' ');
    for (const p of products) if (p.type !== 'variation' && p.brand) { const s = stem(p); const m = byStem.get(s) || byStem.set(s, new Map()).get(s); const k = coreKey(p.brand); m.set(k, (m.get(k) || 0) + 1); }
    for (const p of products) {
      if (p.type === 'variation' || !p.brand || HOUSE.test(sq(p.brand))) continue;
      const said = (lead.get(site + ':' + p.id) || []).filter((k) => k !== sq(p.brand));
      const fieldKey = coreKey(p.brand);
      // the field holds the MAKER / DISTRIBUTOR of the brand the title says (MSA on SORDIN): another kind of finding
      const rf = resolve(p.brand);
      const makerOf = said.find((k) => rf && ['manufacturer', 'distributor'].includes(rf.rel) && rf.key === coreKey(k));
      if (makerOf) { out.push({ site, id: p.id, name: p.name, filed: p.brand, said: rf.canon, kind: 'maker', proofs: [`ο τίτλος γράφει ${rf.canon}`, `μητρώο: ${p.brand} = ${REL[rf.rel].toLowerCase()} της ${rf.canon}`], conf: 0.8, why: `Στο πεδίο μάρκας είναι ο ${rf.rel === 'manufacturer' ? 'κατασκευαστής' : 'διανομέας'} (${p.brand}), όχι η μάρκα (${rf.canon}).` }); continue; }
      const other = said.filter((k) => coreKey(k) !== fieldKey && !same(k, p.brand, { maker: true }));
      if (other.length !== 1) continue; // none, or two brands in the title (compatibility lists): not decided here
      const t = other[0];
      if (HOUSE.test(t)) continue;
      // (1/12, real catalog: «KYDEX SPEC OPS HOLSTERS» · SPEC OPS HOLSTERS → KYDEX, «MKA ARMS HUSAN» → HUSAN, «CYBERGUN SWISS
      // ARMS» · Swiss Arms → CYBERGUN) the title ALSO writes the brand of the field: the other word is a material, a model
      // line or the distributor — not a contradiction of the field
      if (inTitle(p.name, p.brand)) continue;
      if (MATERIALS.has(t)) continue; // (KYDEX, CORDURA…: what it is made of, written in titles of many makers)
      // («ΜΑΚΟ ΜΠΛΟΥΖΑΚΙ Ε.Κ.Α.Β» · JHK → E.K.A.B) letters with dots are an organisation (ΕΚΑΒ, Υ.Ε.Φ.Κ.Κ), never a maker
      if ((U.foldKey(p.name).match(/(?:[A-ZΑ-Ω]\.){2,}[A-ZΑ-Ω]?\.?/g) || []).some((x) => x.replace(/\./g, '') === t)) continue;
      // the brand the title says must not be the FIELD brand written otherwise (TOKISU / TOKISHU is a misspelling, not another brand)
      if (lookAlike(t, p.brand)) continue;
      const proofs = [`ο τίτλος γράφει ${t}`];
      const cats = (p.cats || []).map((id) => catName.get(id) || '').filter(Boolean);
      if (cats.some((c) => coreKey(c) === coreKey(t) || same(c, t))) proofs.push(`η κατηγορία του είναι «${cats.find((c) => coreKey(c) === coreKey(t) || same(c, t))}»`);
      const m = byStem.get(stem(p));
      if (m) { const n = m.get(coreKey(t)) || 0; if (n >= 1) proofs.push(`${n} ίδιο μοντέλο με μάρκα ${t}`); }
      if (distinct(t, p.brand)) proofs.push(`μητρώο: ${t} και ${p.brand} είναι διαφορετικές εταιρείες`);
      if (proofs.length < 2) continue;
      // a product whose category is the FIELD's brand: both sides have a sign — a person looks, never «sure»
      const fieldCat = cats.some((c) => coreKey(c) === fieldKey);
      const r = resolve(t);
      out.push({ site, id: p.id, name: p.name, filed: p.brand, said: r ? r.canon : (names0(t) || t), kind: 'other', proofs, fieldCat, conf: fieldCat ? 0.5 : Math.min(0.95, 0.55 + 0.15 * (proofs.length - 1)),
        why: proofs.join(' · ') + (fieldCat ? ` · αλλά η κατηγορία του λέει ${p.brand}` : '') });
    }
  }
  return out;
}

/** A person's decision on a group of names: same brand (with the canonical spelling) or different brands. Undoable. */
function decide(o, by) {
  const ks = (o.names || []).map(sq).filter(Boolean);
  // (9/12) one name alone: «δεν ισχύει», or a NEW brand the internet check verified (known: its official site as the source)
  if (ks.length < (o.verdict === 'ignore' || o.verdict === 'official' || o.verdict === 'official-no' || (o.verdict === 'same' && o.known) ? 1 : 2) && o.verdict !== 'undo') throw new Error(o.verdict === 'ignore' || o.known ? 'Ποιο όνομα;' : 'Χρειάζονται δύο ονομασίες.');
  if (!['same', 'distinct', 'undo', 'ignore', 'official', 'official-no'].includes(o.verdict)) throw new Error('Άγνωστη απόφαση.');
  if ((o.verdict === 'official' || o.verdict === 'official-no') && !U.siteOf(String(o.site || '').replace(/^https?:\/\//i, '').split('/')[0]).includes('.')) throw new Error('Ποιο site;');
  let res = null;
  store.update(KEY, {}, (d) => {
    d.learned = Array.isArray(d.learned) ? d.learned : []; d.history = Array.isArray(d.history) ? d.history : [];
    if (o.verdict === 'undo') {
      const r = d.learned.filter((x) => !x.undone && (x.id === o.id || x.group === groupKey(ks))).slice(-1)[0];
      if (!r) throw new Error('Δεν βρέθηκε απόφαση για αναίρεση.');
      r.undone = U.nowIso(); r.undoneBy = by || '';
      d.history.push({ at: U.nowIso(), by: by || '', what: 'undo', id: r.id });
      res = r; return d;
    }
    const rec = { id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: U.nowIso(), by: by || '', verdict: o.verdict, group: groupKey(ks), names: o.names.map((n) => U.collapse(n).toUpperCase()) };
    if (o.verdict === 'same') { rec.canon = U.collapse(o.canon || o.names[0]).toUpperCase(); rec.rel = o.rel && REL[o.rel] ? o.rel : 'alias'; if (o.source) rec.source = String(o.source).slice(0, 300); if (o.known) { rec.known = true; if (o.site) rec.site = String(o.site).slice(0, 200); } }
    // (8/12) «δεν ισχύει» for a finding of the discovery (a word that is not a brand, a model that is not that brand's)
    // (10/12) «this is / is not the official site of the brand»: one brand, one site (undoable like every decision)
    else if (o.verdict === 'official' || o.verdict === 'official-no') { const site = U.siteOf(String(o.site).replace(/^https?:\/\//i, '').split('/')[0]); rec.site = site; rec.canon = canon(o.names[0]).toUpperCase(); rec.names = [rec.canon]; rec.group = 'official:' + sq(rec.canon) + ':' + site; }
    else if (o.verdict === 'ignore') { rec.sec = Object.prototype.hasOwnProperty.call(DISC, o.sec) ? o.sec : 'unknown'; rec.group = 'ignore:' + rec.sec + ':' + groupKey(ks); }
    else { rec.a = o.names[0]; rec.b = o.names[1]; }
    d.learned.push(rec);
    d.history.push({ at: rec.at, by: rec.by, what: rec.verdict, id: rec.id, names: rec.names });
    d.history = d.history.slice(-500);
    res = rec; return d;
  });
  memo = null;
  return res;
}

/** The registry as the page shows it (seed + decisions), with the relation of every name. */
function view() {
  const { entries } = index();
  return { rel: REL, entries: [...entries.values()].map((e) => ({ canon: e.canon, full: e.full || '', maker: e.maker || '', country: e.country || '', site: e.site || '', origin: e.origin, conf: e.conf, note: e.note || '',
    names: e.names.map((n) => ({ name: n.name, rel: n.rel, label: REL[n.rel] || n.rel, by: n.by })), distinct: e.distinct, sources: e.sources })), learned: data().learned.slice(-100).reverse() };
}

function reset() { memo = null; }

/**
 * (8/12, Product Intelligence §3) Brand DISCOVERY over both catalogs: what the registry and the brand fields do not say
 * yet — every finding with its relation and its proof. A name that looks like another is never proof; one product
 * (or both sites of ONE product) is a provisional finding, ≥2 independent products a candidate; nothing here is
 * «confirmed» — a person decides (POST /api/brands/decide) or fixes the field in WooCommerce. Pure reading.
 * → { v, at, ms, counts, sections: [{ id, label, why, action, items: [{ name, names?, rel, status, n, proof: [], examples: [{ site, id, name }] }] }] }
 */
const DISC = {
  unknown: ['Άγνωστες μάρκες', 'Λέξη στη θέση της μάρκας (μετά το είδος) σε προϊόντα χωρίς μάρκα, που δεν είναι μάρκα κανενός άλλου προϊόντος ούτε του μητρώου.', 'Αν το ξέρεις: «Είναι μάρκα» (μπαίνει στα προϊόντα με το αρχείο των Διορθώσεων). Αν όχι: «Έλεγξε τη μάρκα στο internet» — το site της και ≥2 καταστήματα.'],
  byModel: ['Χωρίς μάρκα — το μοντέλο είναι γνωστής μάρκας', 'Ο τίτλος γράφει όνομα μοντέλου που αλλού γράφεται μόνο σε προϊόντα μίας μάρκας.', 'Έλεγξε αν είναι το ίδιο μοντέλο και πάτα τη μάρκα (ή «Όχι»).'],
  titleOnly: ['Μάρκα μόνο στον τίτλο (κενό πεδίο)', 'Ο τίτλος γράφει γνωστή μάρκα, το πεδίο μάρκας του site είναι κενό.', 'Συμπλήρωσε το πεδίο μάρκας με το κουμπί (το φίλτρο μαρκών και το Google το διαβάζουν από εκεί).'],
  compat: ['Μάρκα μετά το «ΓΙΑ» — συμβατότητα, όχι μάρκα', 'Η μόνη μάρκα του τίτλου είναι αυτή που το προϊόν ΤΑΙΡΙΑΖΕΙ (θήκη ΓΙΑ GLOCK): δεν είναι η μάρκα του.', 'Μην τη βάλεις στο πεδίο μάρκας· η πραγματική μάρκα είναι άγνωστη.'],
  wrong: ['Λάθος μάρκα στο πεδίο', 'Ο τίτλος γράφει άλλη μάρκα ΚΑΙ μία ακόμη ανεξάρτητη ένδειξη συμφωνεί (κατηγορία, ίδιο μοντέλο, μητρώο).', 'Διορθώσεις → μάρκα, ή διόρθωση στο WooCommerce.'],
  maker: ['Κατασκευαστής / διανομέας στη θέση της μάρκας', 'Στο πεδίο μάρκας είναι η εταιρεία που φτιάχνει ή φέρνει το προϊόν, όχι η μάρκα του.', 'Βάλε στο πεδίο τη μάρκα που γράφει ο τίτλος.'],
  notBrand: ['Υλικό / χαρακτηριστικό στο πεδίο μάρκας', 'CORDURA, MOLLE, POLARTEC, WATERPROOF… περιγράφουν υλικό ή χαρακτηριστικό· δεν είναι ποτέ μάρκα.', 'Άδειασε ή διόρθωσε το πεδίο μάρκας.'],
  spelling: ['Ίδια μάρκα με άλλη γραφή (για απόφαση)', 'Ονόματα που μοιάζουν (γράμμα, ήχος, αρχικά) ή που γράφουν οι τίτλοι των ίδιων προϊόντων. Η ομοιότητα μόνη της δεν είναι απόδειξη.', '«Ίδια μάρκα» ή «Διαφορετικές».'],
  lines: ['Σειρές / υπο-μάρκες', 'Μάρκα που ξεκινά με άλλη μάρκα, ή λέξη που γράφουν πολλά μοντέλα μίας μάρκας πριν από το όνομά τους.', '«Σειρά της μάρκας» ή «Διαφορετικές».'],
  homonym: ['Παρόμοια ονόματα — πιθανώς διαφορετικές εταιρείες', 'Ονόματα που μοιάζουν αλλά τα προϊόντα τους δεν έχουν κανένα κοινό είδος.', '«Διαφορετικές» (δεν ξαναπροτείνεται) ή «Ίδια μάρκα».'],
};
// the words of a company's long name (CHIAPPA FIREARMS, WERTHEIM SAFES, KRISS USA): not a line of the brand
const CORP = /^(TACTICAL|GEAR|ARMS|ARMORY|OUTDOORS?|KNIVES|KNIFE|OPTICS|INC|LTD|GMBH|SPA|SRL|CO|USA|ITALY|GERMANY|SWISS|GROUP|INTERNATIONAL|INDUSTRIES|DEFEN[CS]E|EQUIPMENT|SAFES?|HOLSTERS?|FIREARMS|AIRGUNS|SPORTS?|PRODUCTS?|PRODUKT|COMPANY|CORP|MANUFACTURING|ACTIVE|WEAR|SAFETY|CASES?)$/;
let discMemo = null;
// (14/12 «σε όλες τις εργασίες πολύ γρήγορη ταχύτητα»: measured on the real catalogs, the first discovery took 2,4″ in ONE
//  go, and every screen and every computer's report waited behind it) a generator: in slices in the background
//  (discoverAsync), in one go only where a caller needs it at once (discover)
function discover(o) { return require('./bg').drainSync(discoverGen(o)); }
/** The same, in slices (the program answers in between); the result is kept as discover's. */
function discoverAsync(o) { return require('./bg').drain(discoverGen(o)); }
/** Is the discovery of the current catalog already made (a screen may then ask it without waiting)? */
function discoverReady() { try { const catalog = require('./catalog'); const v = catalog.bothVer() + '|' + store.ver(KEY) + '|' + store.ver('suppliers'); return !!(discMemo && discMemo.v === v); } catch (_) { return false; } }
function* discoverGen(o) {
  o = o || {};
  const t0 = Date.now();
  const catalog = require('./catalog');
  const I = require('./identity');
  let v = '';
  if (!o.lists) { try { v = catalog.bothVer() + '|' + store.ver(KEY) + '|' + store.ver('suppliers') + '|' + store.ver('brand-checks') + '|' + store.ver('brand-knowledge'); } catch (_) { v = ''; } if (discMemo && v && discMemo.v === v) return discMemo.r; }
  // (14/12 K25) what the internet proved of a name, asked once per name
  const provenMemo = new Map();
  const provenOf = (fk, nm) => { if (!provenMemo.has(fk)) { let r = ''; try { r = require('./brandcheck').provenBrand(nm); } catch (_) { r = ''; } provenMemo.set(fk, r); } return provenMemo.get(fk); };
  const lists = o.lists || catalog.SITES.map((site) => { const c = catalog.load(site); return { site, products: c.products, categories: c.categories }; });
  const L = I.lexicon(o.lists ? lists : undefined);
  yield;
  const W = I.words;
  const S = Object.fromEntries(Object.keys(DISC).map((k) => [k, new Map()]));
  const ex = (site, p) => ({ site, id: p.id, name: p.name });
  const add = (sec, key, init, site, p, model) => {
    const m = S[sec];
    const x = m.get(key) || m.set(key, Object.assign({ n: 0, examples: [], all: [], models: new Set(), sites: new Set(), proof: [] }, init)).get(key);
    x.n++; x.sites.add(site); if (model !== undefined) x.models.add(model); if (x.examples.length < 8) x.examples.push(ex(site, p));
    if (x.all.length < 500 && p.id) x.all.push([site, p.id]); // (every product: «βάλε τη μάρκα σε όλα» — a preview first)
    return x;
  };
  // the display name of a brand key, the kinds (first Greek word) of each brand's products, the suppliers
  const display = new Map(), kindsOf = new Map(), catNames = new Set();
  const KN = () => require('./kinds');
  const kindOfTitle = (t) => (W(t).find((w) => /^[Α-Ω]{3,}$/.test(w)) || '');
  for (const { products, categories } of lists) {
    for (const c of categories || []) catNames.add(sq(c.name));
    for (const p of products) {
      yield;
      if (p.type === 'variation' || !p.brand || p.brandSource === 'title') continue;
      const k = coreKey(p.brand);
      if (!display.has(k)) display.set(k, U.collapse(U.decodeEntities(p.brand)).toUpperCase());
      const kk = kindOfTitle(p.name); if (!kk) continue;
      for (const kx of new Set([sq(p.brand), k])) { const m = kindsOf.get(kx) || kindsOf.set(kx, new Map()).get(kx); m.set(kk, (m.get(kk) || 0) + 1); }
    }
  }
  const fieldSq = new Map([...display.values()].map((nm) => [sq(nm), nm]));
  const suppliers = (() => { try { return store.read('suppliers', []) || []; } catch (_) { return []; } })();
  const supByName = new Map(suppliers.filter((s) => s && s.name).map((s) => [sq(s.name), s]));
  const supBrand = new Map(); for (const s of suppliers) for (const b of (s && s.brands) || []) if (b) supBrand.set(sq(b), s.name);
  // the model words of a title after position i: what tells products apart (colours, sizes, numbers out)
  const stemAfter = (ws, i) => ws.slice(i + 1).filter((w) => !L.isCol(w) && !/^\d+([.,]\d+)?$/.test(w) && !/^(XXS|XS|S|M|L|XL|XXL|XXXL|\dXL)$/.test(w)).slice(0, 2).join(' ');
  for (const { site, products } of lists) for (const p of products) {
    yield;
    if (p.type === 'variation') continue;
    const ws = W(p.name);
    // 1. a brand only in the title (the catalog filled it from the title) — or only after «ΓΙΑ» (what it fits)
    if (p.brand && p.brandSource === 'title') {
      const br = I.brandOf(p);
      const nm = U.collapse(String(p.brand)).toUpperCase();
      if ((br.compat || []).some((c) => coreKey(c) === coreKey(nm))) add('compat', sq(nm), { name: nm, rel: 'compat' }, site, p);
      else add('titleOnly', sq(nm), { name: nm, rel: 'brand' }, site, p);
      continue;
    }
    if (p.brand) {
      // 2. what is in the field is not a brand at all, or is the maker / distributor
      const fk = sq(p.brand), nm = U.collapse(U.decodeEntities(p.brand)).toUpperCase();
      if (HOUSE.test(fk)) continue;
      const one = W(p.brand);
      const role = one.length === 1 ? I.roleOf(L, one[0]) : '';
      // (14/12 K25) a guess from the titles (feature / kind word) gives way to what the internet proved of the name
      const guessOnly = !(MATERIALS.has(fk) || MATERIALS.has(nm)) && (role === 'material' || role === 'feature' || role === 'kindword');
      if (guessOnly && !o.lists && provenOf(fk, nm)) { /* proven a brand: no «not a brand» finding */ }
      else if (MATERIALS.has(fk) || MATERIALS.has(nm) || role === 'material' || role === 'feature' || role === 'kindword') {
        const x = add('notBrand', fk, { name: nm, rel: role || 'material' }, site, p);
        if (!x.proof.length) x.proof.push(role === 'material' || MATERIALS.has(fk) || MATERIALS.has(nm) ? `«${nm}» είναι υλικό / πρότυπο, γράφεται σε προϊόντα πολλών κατασκευαστών` : (I.roleWhy(L, one[0], role) || `«${nm}» είναι γενική λέξη`));
        continue;
      }
      const r = resolve(p.brand);
      if (r && ['manufacturer', 'distributor'].includes(r.rel)) { const x = add('maker', fk, { name: nm, rel: r.rel, to: r.canon }, site, p); if (!x.proof.length) x.proof.push(`μητρώο: ${nm} = ${REL[r.rel].toLowerCase()} της ${r.canon}`); continue; }
      const sp = supByName.get(fk);
      if (sp && !(sp.brands || []).some((b) => sq(b) === fk) && (sp.brands || []).length) { const x = add('maker', fk, { name: nm, rel: 'distributor', to: (sp.brands || []).join(', ') }, site, p); if (!x.proof.length) x.proof.push(`«${nm}» είναι αντιπρόσωπος στη λίστα Αντιπροσώπων (φέρνει: ${(sp.brands || []).slice(0, 6).join(', ')})`); }
      continue;
    }
    // 3. no brand at all: the Latin word where the brand stands (after the Greek kind), not after «ΓΙΑ»
    const at = ws.findIndex((w) => !/^[Α-Ω]+$/.test(w));
    if (at < 0) continue;
    if (at > 0 && /^(ΓΙΑ|FOR|GIA)$/.test(ws[at - 1])) continue;
    const w = ws[at];
    if (w.length < 3 || /\d/.test(w) || !/^[A-Z][A-Z&'-]*$/.test(w)) continue;
    const role = I.roleOf(L, w);
    const e = L.tok.get(w);
    if (role === 'brand' || role === 'brandpart') continue; // (a brand already: the catalog fills it, or the title says it whole)
    if (role || resolve(w)) continue;
    // (a known brand further on in the title — ΜΠΛΟΥΖΑ QUICKDRY MIL-TEC: the brand is that one, not this word)
    const gia = ws.findIndex((x) => /^(ΓΙΑ|FOR|GIA)$/.test(x));
    if (ws.some((x, i) => i > at && (gia < 0 || i < gia) && /^[A-Z][A-Z0-9&.-]+$/.test(x) && I.roleOf(L, x) === 'brand')) continue;
    // (ALPINPRO, WITHARMOUR: a brand of the field written without its space — the brand, only in the title)
    if (fieldSq.has(sq(w))) { const nm = fieldSq.get(sq(w)); add('titleOnly', sq(nm), { name: nm, rel: 'brand' }, site, p); continue; }
    const kind = kindOfTitle(p.name);
    if (e && [...e.brands].some((bk) => HOUSE.test(bk))) continue; // (HELLENIC FIRE SERVICE: the shop's own patches)
    if (e && e.brands.size === 1) {
      // written elsewhere only by ONE brand's products (GRAMMOS → PENTAGON): its model, probably — when that brand makes
      // this kind of thing too (FENIX: a COMETA airgun, and a torch maker of its own)
      const bk = [...e.brands][0];
      const kb = kindsOf.get(bk) || new Map();
      const sameKind = !!kind && [...kb.keys()].some((k) => k === kind || KN().sameStem(k, kind));
      if (!HOUSE.test(bk) && sameKind) {
        const x = add('byModel', w + '|' + bk, { name: w, rel: 'model-of', to: display.get(bk) || bk }, site, p);
        if (!x.proof.length) x.proof.push(`«${w}» γράφεται σε ${Math.max(1, e.n - 1)} άλλα προϊόντα, όλα μάρκας ${display.get(bk) || bk}, που φτιάχνει και «${kind}»`, 'το όνομα μόνο του δεν αποδεικνύει ίδιο προϊόν — έλεγχος');
        continue;
      }
    } else if (e && e.brands.size >= 2) continue; // (written by several brands' products: a common word, not who makes it)
    const x = add('unknown', w, { name: w, rel: 'brand?', next: new Map(), models2: new Set() }, site, p, stemAfter(ws, at));
    const nx = ws[at + 1] || '';
    if (nx) x.next.set(nx, (x.next.get(nx) || 0) + 1);
    x.models2.add(stemAfter(ws, at + 1));
    if (e && e.brands.size === 1 && !x.other) x.other = display.get([...e.brands][0]) || '';
  }
  // the registry's view of the names: groups that look alike (spelling / extension), wrong fields
  let A = { groups: [], wrong: [] };
  yield;
  try { A = audit(o.lists ? lists : undefined); } catch (_) { A = { groups: [], wrong: [] }; }
  yield;
  for (const w of A.wrong) {
    const sec = w.kind === 'maker' ? 'maker' : 'wrong';
    const key = sq(w.filed) + '>' + sq(w.said);
    const x = add(sec, key, { name: `${U.collapse(String(w.filed)).toUpperCase()} → ${w.said}`, rel: sec === 'maker' ? 'manufacturer' : 'wrong', from: w.filed, to: w.said, conf: w.conf }, w.site, { id: w.id, name: w.name });
    for (const pr of w.proofs) if (x.proof.length < 4 && !x.proof.includes(pr)) x.proof.push(pr);
  }
  const grouped = new Set();
  for (const g of A.groups) {
    if (g.status === 'verified' || g.status === 'merged' || g.status === 'distinct') { for (let i = 0; i < g.names.length; i++) for (let j = i + 1; j < g.names.length; j++) grouped.add([sq(g.names[i].name), sq(g.names[j].name)].sort().join('|')); continue; }
    const ns = g.names.filter((n) => n.field > 0 || n.title > 0);
    // (the kinds each name's products are: no kind in common → maybe two companies with similar names)
    const ks = g.names.map((n) => kindsOf.get(sq(n.name)) || new Map());
    const big = ks.filter((m) => [...m.values()].reduce((a, b) => a + b, 0) >= 2);
    let common = false;
    for (let i = 0; i < ks.length && !common; i++) for (let j = i + 1; j < ks.length && !common; j++) for (const k of ks[i].keys()) if ([...ks[j].keys()].some((k2) => k2 === k || KN().sameStem(k, k2))) { common = true; break; }
    // (the titles of one name's products write the other name: the same company, whatever the kinds)
    const titled = g.evidence.some((e) => /οι τίτλοι \d+ από/.test(e));
    for (let i = 0; i < g.names.length; i++) for (let j = i + 1; j < g.names.length; j++) grouped.add([sq(g.names[i].name), sq(g.names[j].name)].sort().join('|'));
    const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ${n}`).join(', ');
    if (!common && !titled && big.length >= 2) {
      S.homonym.set(g.key, { name: ns.map((n) => n.name).join(' / '), names: g.names.map((n) => n.name), rel: 'distinct?', status: 'candidate', n: g.names.reduce((a, n) => a + n.field, 0), examples: [], sites: new Set(), models: new Set(),
        proof: g.evidence.slice(0, 2).concat(g.names.map((n, i) => `${n.name}: ${top(ks[i]) || '—'}`)).concat(['κανένα κοινό είδος προϊόντος']) });
      continue;
    }
    // (WERTHEIM SAFES / WERTHEIM, CHIAPPA FIREARMS / CHIAPPA: the company's long name — the same brand; DIADORA UTILITY: a line)
    let sec = 'spelling', rel = 'misspelling?';
    if (g.likeness === 'extension' && g.names.length === 2) {
      const [a, b] = g.names.map((n) => W(n.name)).sort((x, y) => y.length - x.length);
      const rest = b.every((x, i) => a[i] === x) ? a.slice(b.length) : [];
      if (rest.length && rest.every((x) => CORP.test(x))) rel = 'alias?'; else { sec = 'lines'; rel = 'line?'; }
    }
    S[sec].set(g.key, { name: g.names.map((n) => n.name).join(' / '), names: g.names.map((n) => n.name), canon: g.canon, rel, status: 'candidate',
      n: g.products || g.names.reduce((a, n) => a + n.field, 0), examples: [], sites: new Set(), models: new Set(), proof: g.evidence.slice(0, 3).concat(g.names.map((n) => `${n.name}: πεδίο ${n.field} · τίτλοι ${n.title}${n.cat ? ' · κατηγορίες ' + n.cat : ''}`)) });
  }
  // a brand field that starts with another brand field (ALPIN PRO / ALPIN) and no group or decision has them yet
  const fields = [...display.entries()];
  const byFirst = new Map();
  for (const [k, nm] of fields) { const t = W(nm); if (t.length) (byFirst.get(t[0]) || byFirst.set(t[0], []).get(t[0])).push({ k, nm, t }); }
  for (const list of byFirst.values()) for (const a of list) for (const b of list) {
    if (a.t.length >= b.t.length || !b.t.every((x, i) => a.t[i] === x)) continue;
    const pair = [sq(a.nm), sq(b.nm)].sort().join('|');
    if (grouped.has(pair) || same(a.nm, b.nm) || distinct(a.nm, b.nm)) continue;
    const rest = a.t.slice(b.t.length);
    if (rest.every((x) => CORP.test(x))) continue; // (the company's long name: spelling, not a line — the audit groups handle it)
    grouped.add(pair);
    const ka = kindsOf.get(sq(a.nm)) || new Map(), kb = kindsOf.get(sq(b.nm)) || new Map();
    const na = [...ka.values()].reduce((x, y) => x + y, 0), nb = [...kb.values()].reduce((x, y) => x + y, 0);
    S.lines.set(pair, { name: `${a.nm} ⊂ ${b.nm}`, names: [a.nm, b.nm], canon: b.nm, rel: 'line?', status: na >= 2 ? 'candidate' : 'provisional', n: na, examples: [], sites: new Set(), models: new Set(),
      proof: [`η μάρκα «${a.nm}» (${na} προϊόντα) ξεκινά με τη μάρκα «${b.nm}» (${nb} προϊόντα)`, `μένει «${rest.join(' ')}»: σειρά της ${b.nm}, ή άλλη εταιρεία — ένα όνομα που μοιάζει δεν το αποδεικνύει`] });
  }
  // a word that many models of ONE brand write before their own name (a line inside the brand) — internal, provisional
  const ln = [];
  for (const [bk, m] of L.lines) for (const [w, s] of m) {
    if (s.n < 6 || s.next.size < 4 || I.FINISH.test(w) || sq(w) === bk || sq(w) === sq(display.get(bk) || '')) continue;
    const role = I.roleOf(L, w);
    if (role && role !== 'common') continue;
    if (L.tok.get(w) && L.tok.get(w).brands.size > 1) continue;
    if (resolve(w) && resolve(w).rel === 'line') continue;
    ln.push({ bk, w, s });
  }
  ln.sort((a, b) => b.s.n - a.s.n);
  const perBrand = new Map();
  for (const { bk, w, s } of ln) {
    if ((perBrand.get(bk) || 0) >= 3) continue;
    perBrand.set(bk, (perBrand.get(bk) || 0) + 1);
    const bn = display.get(bk) || bk;
    S.lines.set(bk + '/' + w, { name: `${bn} ${w}`, names: [], brand: bn, line: w, rel: 'line?', status: 'provisional', n: s.n, examples: [], sites: new Set(), models: new Set(),
      proof: [`${s.n} προϊόντα ${bn} γράφουν «${w}» πριν από ${s.next.size}${s.next.size >= 30 ? '+' : ''} διαφορετικά ονόματα (${[...s.next].slice(0, 4).join(', ')})`, 'εύρημα από τους δικούς μας τίτλους μόνο: σειρά, όχι επιβεβαιωμένη'] });
  }
  // status by independent products; the proofs of the unknown ones
  for (const [k, x] of [...S.unknown]) {
    // (DIRTY BIRD, GROUND STRIKE: the next word follows it every time → a name of two words)
    const top = [...x.next].sort((a, b) => b[1] - a[1])[0];
    if (top && x.n >= 2 && top[1] >= x.n * 0.8 && /^[A-Z][A-Z&'-]{1,}$/.test(top[0]) && !I.roleOf(L, top[0])) { x.name = x.name + ' ' + top[0]; x.models = x.models2; }
    if (x.other) x.proof.push(`το «${k}» γράφεται και σε προϊόντα ${x.other} άλλου είδους — το όνομα μόνο του δεν δείχνει ποια εταιρεία είναι`);
    const indep = x.models.size;
    x.status = indep >= 2 ? 'candidate' : 'provisional';
    x.proof.push(`${x.n} ${x.n === 1 ? 'προϊόν' : 'προϊόντα'} χωρίς μάρκα το γράφουν μετά το είδος${indep >= 2 ? ` (${indep} διαφορετικά μοντέλα)` : x.n > 1 ? ' (ίδιο μοντέλο: μετρά ως ένα)' : ''}`);
    if (x.sites.size > 1) x.proof.push('και στα δύο sites (ίδια επιχείρηση: δεν είναι δεύτερη πηγή)');
    if (catNames.has(k)) x.proof.push(`υπάρχει κατηγορία με το όνομα «${x.name}»`);
    if (supBrand.has(k)) { x.proof.push(`ο αντιπρόσωπος ${supBrand.get(k)} τη δηλώνει ως μάρκα του`); x.status = 'candidate'; }
    x.proof.push('καμία εξωτερική πηγή ακόμη — υπόθεση, όχι επιβεβαίωση');
  }
  for (const sec of ['byModel', 'titleOnly', 'compat', 'notBrand', 'maker', 'wrong']) for (const x of S[sec].values()) {
    if (!x.status) x.status = x.n >= 2 ? 'candidate' : 'provisional';
    if (sec === 'titleOnly' && !x.proof.length) x.proof.push(`${x.n} ${x.n === 1 ? 'προϊόν' : 'προϊόντα'}: ο τίτλος γράφει ${x.name}, το πεδίο μάρκας είναι κενό`);
    if (sec === 'compat' && !x.proof.length) x.proof.push(`${x.n} ${x.n === 1 ? 'προϊόν' : 'προϊόντα'}: «ΓΙΑ ${x.name}» — τι ταιριάζει, όχι ποιος το φτιάχνει`);
  }
  const STL = { candidate: 'Υποψήφιο', provisional: 'Προσωρινό (μία ένδειξη)' };
  // (8/12) a finding a person said «δεν ισχύει» for (Ανακάλυψη μαρκών → «Δεν είναι μάρκα» / «Κρύψ' το»): not shown again
  const ignored = new Set(o.lists ? [] : data().learned.filter((r) => r.verdict === 'ignore' && !r.undone).map((r) => r.sec + '|' + sq((r.names || [])[0] || '')));
  const sections = Object.entries(DISC).map(([id, [label, why, action]]) => {
    const items = [...S[id].values()].map((x) => ({ name: x.name, names: x.names || [x.name], canon: x.canon || '', from: x.from || '', to: x.to || '', brand: x.brand || '', line: x.line || '', rel: x.rel, status: x.status, statusLabel: STL[x.status] || x.status,
      n: x.n, sites: [...(x.sites || [])], proof: x.proof, examples: x.examples || [], all: x.all || [] }))
      .filter((x) => !ignored.has(id + '|' + sq(x.name)))
      .filter((x) => id !== 'unknown' || x.status === 'candidate' || x.n >= 1)
      .sort((a, b) => (a.status === 'candidate' ? 0 : 1) - (b.status === 'candidate' ? 0 : 1) || b.n - a.n);
    return { id, label, why, action, n: items.length, products: items.reduce((a, x) => a + (x.n || 0), 0), items: items.slice(0, o.limit || 150) };
  });
  const r = { v, at: U.nowIso(), ms: Date.now() - t0, counts: Object.fromEntries(sections.map((s) => [s.id, s.n])), sections };
  if (v) discMemo = { v, r };
  return r;
}

/**
 * (8/12 «να πράττει, όχι μόνο να δείχνει») The findings with the buttons that act on them → discover() + per item
 * `acts` and `done` (products a person already gave a brand: they wait in Διορθώσεις for the file, not shown again).
 * A brand for many products is always a preview first (POST /api/fixes/manual-many dry), then what the person kept.
 */
// (14/12) the view of the same discovery is kept while nothing it shows changed (it was made again on every ask: ~0,8″
//  on the real catalogs, in «Κέντρο εργασιών», «Από παντού» and the brands' auto round)
let viewMemo = null;
function discoverView() {
  const r = discover();
  const vk = [store.ver('fixes-manual'), store.ver('brand-checks'), store.ver(KEY), store.ver('brand-knowledge'), indexSig()].join('|');
  if (viewMemo && viewMemo.r === r && viewMemo.k === vk && Date.now() - viewMemo.at < 10 * 60000) return withOfficial(viewMemo.v);
  const v = discoverView0(r);
  viewMemo = { r, k: vk, v, at: Date.now() };
  return withOfficial(v);
}
// (the official sites follow the research: asked fresh every time, outside the kept view)
function withOfficial(v) {
  let off = [];
  try { off = officialSections(); } catch (e) { console.error('official sites:', e.message); }
  return Object.assign({}, v, { sections: off.concat(v.sections) });
}
function discoverView0(r) {
  let man = {};
  try { man = store.read('fixes-manual', null) || {}; } catch (_) { man = {}; }
  const has = (site, id) => !!(man[site + ':' + id] || {}).brand;
  const num = (n) => (n === 1 ? '1 προϊόν' : n + ' προϊόντα');
  const sections = r.sections.map((sec) => {
    const items = [];
    for (const x0 of sec.items) {
      const all = (x0.all || []).filter(([st, id]) => !has(st, id));
      const done = (x0.all || []).length - all.length;
      if (done && !all.length) continue; // (every product of it decided already)
      const x = Object.assign({}, x0, { done, all: undefined });
      const keys = all.map(([st, id]) => ({ site: st, id }));
      const many = (value, label, note) => ({ do: 'many', field: 'brand', value, items: keys, label, note: note || '', primary: true, via: sec.label });
      const research = { do: 'research-many', keys: all.map(([st, id]) => st + ':' + id).slice(0, 400), label: `Έρευνα internet (${num(Math.min(all.length, 400))})` };
      const ignore = (label) => ({ do: 'brand', body: { verdict: 'ignore', names: [x.name], sec: sec.id }, label, ghost: true, done: 'Δεν θα ξαναεμφανιστεί.' });
      const acts = [];
      if (!keys.length && ['unknown', 'byModel', 'titleOnly', 'compat', 'wrong', 'maker', 'notBrand'].includes(sec.id)) { /* nothing left to do */ }
      else if (sec.id === 'unknown') {
        // (9/12) «Έλεγξε τη μάρκα»: what the internet showed for the name (its own site, independent shops) — a person decides
        let ck = null;
        try { const BC = require('./brandcheck'); ck = BC.resultOf(x.name); x.check = ck ? { verdict: ck.verdict, label: ck.label, why: ck.why, official: ck.official, shops: (ck.shops || []).slice(0, 4), at: ck.at } : null; } catch (_) { ck = null; }
        // (10/12 «να μην γίνεται να μην τις διασταυρώνει») without outside proof the button says so and is never the first
        const sure = !!ck && ck.verdict === 'verified';
        const m = many(x.name, sure ? `Είναι μάρκα: «${x.name}» σε ${num(keys.length)}` : `Είναι μάρκα (χωρίς διασταύρωση): «${x.name}» σε ${num(keys.length)}`,
          sure ? 'Κράτα μόνο τα προϊόντα που ξέρεις ότι είναι αυτής της μάρκας.' : 'ΔΕΝ έχει διασταυρωθεί στο internet (δικό της site + ≥2 καταστήματα). Πάτα το μόνο αν το ξέρεις σίγουρα· αλλιώς «Έλεγξε τη μάρκα».');
        m.primary = sure;
        if (!sure) m.ghost = true;
        let bc = [];
        try { bc = require('./brandcheck').actsOf(ck, x.name); } catch (_) { bc = []; }
        acts.push(m, ...bc, ignore('Δεν είναι μάρκα'));
      }
      else if (sec.id === 'byModel') acts.push(many(x.to, `Μάρκα ${x.to} σε ${num(keys.length)}`, 'Το όνομα του μοντέλου μόνο του δεν αποδεικνύει ίδιο προϊόν: κράτα μόνο όσα ξέρεις.'), ignore('Δεν ισχύει'));
      else if (sec.id === 'titleOnly') acts.push(many(x.name, `Γράψε μάρκα ${x.name} σε ${num(keys.length)}`, 'Ο τίτλος τη γράφει ήδη· μπαίνει και στο πεδίο μάρκας (φίλτρα, Google).'));
      else if (sec.id === 'compat') acts.push(research, ignore('Κρύψ\' το'));
      else if (sec.id === 'wrong') acts.push(many(x.to, `Μάρκα ${x.to} αντί για ${x.from} (${num(keys.length)})`), { do: 'go', view: 'fixes', params: { field: 'brand' }, label: 'Προτάσεις μάρκας στις Διορθώσεις', ghost: true });
      else if (sec.id === 'maker') acts.push(x.to && !/,/.test(x.to) ? many(x.to, `Μάρκα ${x.to} (${num(keys.length)})`) : many({ fromTitle: true }, `Βάλε τη μάρκα του τίτλου (${num(keys.length)})`, 'Κάθε προϊόν παίρνει τη μάρκα που γράφει ο δικός του τίτλος· όσα δεν γράφουν μάρκα μένουν.'));
      else if (sec.id === 'notBrand') acts.push(many({ fromTitle: true }, `Βάλε τη μάρκα του τίτλου (${num(keys.length)})`, 'Κάθε προϊόν παίρνει τη μάρκα που γράφει ο δικός του τίτλος· όσα δεν γράφουν μάρκα μένουν για έρευνα.'), research);
      x.acts = acts;
      items.push(x);
    }
    return Object.assign({}, sec, { items });
  });
  // (10/12 «να καταλαβαίνει το site επίσημο κατασκευαστή») the sites that LOOK like a brand's own (the research met them,
  // or «Έλεγξε τη μάρκα» found them): a person says yes / no; and the approved ones, to take one back
  return Object.assign({}, r, { sections });
}
function officialSections() {
  const OS = require('./officialsite');
  const num = (n) => (n === 1 ? '1 προϊόν' : n + ' προϊόντα');
  const items = OS.candidates().map((c) => {
    const proof = [];
    if (c.products) proof.push(`η έρευνα βρήκε εκεί ${num(c.products)} της ${c.brand}${c.exact ? ` (${c.exact} με ίδιο κωδικό / EAN)` : ''}`);
    if (c.check) proof.push(`«Έλεγξε τη μάρκα»: ${c.check === 'verified' ? 'δικό της site + ≥2 καταστήματα' : 'δικό της site'}`);
    proof.push(`η διεύθυνση ${c.site} είναι το όνομα της μάρκας (όχι «shop» / «store»)`);
    proof.push('άνοιξέ το: επίσημο = χωρίς καλάθι άλλων μαρκών, «About us» της εταιρείας');
    return { name: `${c.brand} → ${c.site}`, names: [c.brand], status: c.exact >= 2 || c.check === 'verified' ? 'candidate' : 'provisional', statusLabel: c.exact >= 2 || c.check === 'verified' ? 'Υποψήφιο' : 'Προσωρινό (μία ένδειξη)',
      n: c.products, proof, examples: c.examples, acts: [
        { do: 'brand', body: { verdict: 'official', names: [c.brand], site: c.site }, label: `Ναι, επίσημο site της ${c.brand}`, primary: true, done: `Καταγράφηκε: ${c.site} = επίσημο site της ${c.brand}. Η έρευνα το ψάχνει πρώτο και το εμπιστεύεται.` },
        { do: 'link', url: c.url, label: 'Άνοιξε το site', ghost: true },
        { do: 'brand', body: { verdict: 'official-no', names: [c.brand], site: c.site }, label: 'Όχι, είναι κατάστημα', ghost: true, done: 'Δεν θα ξαναπροταθεί.' }] };
  });
  const out = [{ id: 'official', label: 'Πιθανά επίσημα sites μαρκών', why: 'Sites που η διεύθυνσή τους είναι το όνομα μιας μάρκας μας (μόνο ή με λέξη εταιρείας, π.χ. 511tactical.com) και τα βρήκε η έρευνα ή ο «Έλεγχος μάρκας». Μέχρι να πεις «Ναι» μετρούν σαν ένα κατάστημα.', action: 'Άνοιξε το site: αν είναι της ίδιας της εταιρείας, «Ναι». Τότε η έρευνα το ψάχνει πρώτο και κωδικός / EAN / φωτογραφίες του ίδιου προϊόντος από εκεί είναι σίγουρα (Ρυθμίσεις → Έρευνα internet). Η τιμή του δεν μετρά ποτέ.', n: items.length, products: items.reduce((a, x) => a + (x.n || 0), 0), items: items.slice(0, 150) }];
  // the approved ones (seed and a person's), to take one back
  const known = [];
  const ix = index();
  for (const e of ix.entries.values()) for (const site of officialSites(e.canon)) known.push({ brand: e.canon, site, seed: [].concat(e.site || [], e.sites || []).map((x) => U.siteOf(x)).includes(site) });
  const seen = new Set(known.map((k) => sq(k.brand) + '|' + k.site));
  for (const [bk, set] of ix.official) for (const site of set) if (!seen.has(bk + '|' + site)) { const d = data().learned.filter((r) => r.verdict === 'official' && !r.undone && sq((r.names || [])[0]) === bk).slice(-1)[0]; known.push({ brand: d ? d.names[0] : bk, site, seed: false }); }
  if (known.length) out.push({ id: 'officialKnown', label: 'Επίσημα sites μαρκών (εγκεκριμένα)', why: 'Η έρευνα τα ψάχνει πρώτα και τα εμπιστεύεται για κωδικό / EAN / φωτογραφίες του ίδιου προϊόντος. Η τιμή τους δεν μετρά.', action: 'Αν κάποιο είναι λάθος: «Δεν είναι επίσημο».', n: known.length, products: 0,
    items: known.sort((a, b) => a.brand.localeCompare(b.brand)).map((k) => ({ name: `${k.brand} → ${k.site}`, names: [k.brand], status: 'candidate', statusLabel: k.seed ? 'Ελεγμένο (μητρώο)' : 'Εγκρίθηκε από σένα', n: 0, proof: [k.seed ? 'ελέγχθηκε με το χέρι (μητρώο μαρκών 30/11)' : 'το ενέκρινες'], examples: [],
      acts: [{ do: 'link', url: 'https://' + k.site + '/', label: 'Άνοιξε το site', ghost: true }, { do: 'brand', body: { verdict: 'official-no', names: [k.brand], site: k.site }, label: 'Δεν είναι επίσημο', ghost: true, done: 'Αφαιρέθηκε από τα επίσημα sites.' }] })) });
  return out;
}

/** (14/12 «κουμπί ότι δεν είναι αυτή η μάρκα») the names a person marked «δεν είναι μάρκα» on the Μάρκες screen → Map(sq → decision id). */
function notBrandByPerson() {
  const m = new Map();
  for (const r of data().learned || []) if (r.verdict === 'ignore' && r.sec === 'notBrand' && !r.undone) for (const n of r.names || []) m.set(sq(n), r.id);
  return m;
}

module.exports = { auditSoon, auditWarm, notBrandByPerson, discoverAsync, discoverReady, indexSig, officialSections, officialSites, officialSiteMap, officialRejected, discoverView, inTitle, setSeed, HOUSE, resolve, coreKey, same, distinct, canon, alts, lookAlike, audit, decide, view, reset, sq, REL, SEED, KEY, wrongBrands, MATERIALS, discover, DISC };
