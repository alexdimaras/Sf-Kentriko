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
  { canon: 'H&N', full: 'Haendler & Natermann', names: [['H&N SPORT', 'alias'], ['HAENDLER & NATERMANN', 'alias'], ['HAENDLER NATERMANN', 'alias'], ['H&N EXCITE', 'line'], ['H&N BARACUDA', 'line'], ['H&N BARRACUDA', 'line']], conf: 0.97, distinct: ['HECKLER & KOCH'],
    sources: ['https://hn-sport.de/en/about-hn', 'https://militaria.pl/en/brands/haendler-natermann'] },
  { canon: 'MIL-TEC', maker: 'STURM', names: [['MILTEC', 'alias'], ['MIL TEC', 'alias'], ['STURM MIL-TEC', 'alias'], ['STURM', 'manufacturer'], ['STURM HANDELS', 'manufacturer']], conf: 0.99, sources: ['https://www.mil-tec.de/'] },
  { canon: 'MORAKNIV', names: [['MORA', 'alias'], ['MORA OF SWEDEN', 'alias']], conf: 0.97, sources: ['https://morakniv.se/'] },
  { canon: '5.11 TACTICAL', names: [['5.11', 'alias'], ['511 TACTICAL', 'alias'], ['FIVE ELEVEN', 'alias']], conf: 0.99, sources: ['https://www.511tactical.com/'] },
  { canon: 'HELIKON-TEX', names: [['HELIKON', 'alias'], ['HELIKON TEX', 'alias']], conf: 0.99, sources: ['https://www.helikon-tex.com/'] },
  { canon: 'MECHANIX WEAR', names: [['MECHANIX', 'alias']], conf: 0.99, sources: ['https://www.mechanix.com/'] },
  { canon: 'NITECORE', names: [['NITECORE USA', 'distributor'], ['NITE CORE', 'alias']], conf: 0.97, sources: ['https://flashlight.nitecore.com/'] },
  { canon: 'CONDOR', names: [['CONDOR OUTDOOR', 'alias']], conf: 0.95, sources: ['https://www.condoroutdoor.com/'] },
  // (2/12) a brand of many of our products (K-codes): known by name only — the relation to any other brand is NOT assumed
  { canon: 'PENTAGON', names: [['PENTAGON TACTICAL', 'alias']], conf: 0.85, sources: [], note: 'Μάρκα πολλών προϊόντων των δύο καταλόγων (κωδικοί K/D). Καμία σχέση με CONDOR ή άλλη μάρκα.' },
  { canon: 'HECKLER & KOCH', names: [['H&K', 'abbr'], ['HK', 'abbr']], conf: 0.97, sources: ['https://www.heckler-koch.com/'] },
  { canon: 'TASMANIAN TIGER', names: [['TT', 'abbr']], conf: 0.9, sources: ['https://www.tasmaniantiger.info/'] },
  { canon: 'SMITH & WESSON', names: [['S&W', 'abbr']], conf: 0.97, sources: ['https://www.smith-wesson.com/'] },
  { canon: 'CZ', names: [['CESKA ZBROJOVKA', 'alias'], ['CZ USA', 'distributor']], conf: 0.97, sources: ['https://www.czub.cz/'] },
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
    if (r.verdict === 'same') {
      const e = entryOf(r.canon);
      for (const n of r.names || []) if (sq(n) !== e.key && !e.names.some((m) => sq(m.name) === sq(n))) e.names.push({ name: n, rel: r.rel || 'alias', by: r.by || 'owner', at: r.at });
      if (r.source) e.sources.push(r.source);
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
  memo = { sig, v: { byKey, distinct, entries } };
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
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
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
const MATERIALS = new Set(['KYDEX', 'CORDURA', 'KEVLAR', 'GORETEX', 'GORE TEX', 'MOLLE', 'RIPSTOP', 'NEOPRENE', 'POLYMER', 'G10', 'TITANIUM', 'NYLON', 'DYNEEMA', 'HOLOSPORT', 'THINSULATE', 'POLARTEC', 'SOFTSHELL', 'FLEECE']);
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
  if (ks.length < 2 && o.verdict !== 'undo') throw new Error('Χρειάζονται δύο ονομασίες.');
  if (!['same', 'distinct', 'undo'].includes(o.verdict)) throw new Error('Άγνωστη απόφαση.');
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
    if (o.verdict === 'same') { rec.canon = U.collapse(o.canon || o.names[0]).toUpperCase(); rec.rel = o.rel && REL[o.rel] ? o.rel : 'alias'; if (o.source) rec.source = String(o.source).slice(0, 300); }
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

module.exports = { inTitle, setSeed, HOUSE, resolve, coreKey, same, distinct, canon, alts, lookAlike, audit, decide, view, reset, sq, REL, SEED, KEY, wrongBrands };
