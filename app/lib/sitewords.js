'use strict';
// SF Κέντρο — ΛΕΞΕΙΣ ΑΝΑΖΗΤΗΣΗΣ (ετικέτες / Tags) για το site (14/12, κάρτα ιδιοκτήτη «1+2: Λέξεις αναζήτησης + Προβεβλημένα»).
//
// Ο πελάτης γράφει «patch», «headlamp», «ΣΗΜΑ» ή τη λέξη που χρησιμοποιεί ένα άλλο κατάστημα· το site μας λέει
// «ΔΙΑΚΡΙΤΙΚΟ», «ΦΑΚΟΣ ΚΕΦΑΛΗΣ». Η αναζήτηση του site (Advanced Woo Search) διαβάζει και τις ετικέτες, άρα οι
// ετικέτες είναι ο τρόπος να βρίσκεται το προϊόν με τις λέξεις του πελάτη χωρίς να αλλάξει ο τίτλος.
//
// Οι λέξεις έρχονται ΜΟΝΟ από όσα ήδη ξέρει το πρόγραμμα, κάθε μία με την πηγή της:
//   owner   — η γνώση του καταστήματος (Ρυθμίσεις → Γνώση): ΣΗΜΑ / PATCH → ΔΙΑΚΡΙΤΙΚΟ — η παλιά / ξένη λέξη γίνεται ετικέτα
//   english — το αγγλικό όνομα του είδους (τα είδη του πίνακα των σελίδων αντιπροσώπων: headlamp → ΦΑΚΟΣ ΚΕΦΑΛΗΣ)
//   brand   — οι άλλες γραφές της μάρκας από το μητρώο μαρκών (STURM / MIL TEC → MIL-TEC)
//   shops   — λέξη που γράφουν ΑΛΛΑ καταστήματα για το ίδιο ακριβώς προϊόν (έρευνα τιμών, μόνο «ίδιο»), σε ≥3 προϊόντα
//             του ίδιου είδους και ≥2 ανεξάρτητα καταστήματα, και που είναι λέξη ΑΥΤΟΥ του είδους (όχι κάθε τίτλου: TACTICAL)
// Οι ετικέτες που έχει ήδη το προϊόν μένουν (το WooCommerce αντικαθιστά όλη τη λίστα): η πρόταση μόνο προσθέτει.
// Ποτέ κωδικός, χρώμα, μέγεθος ή αριθμός· ποτέ λέξη που υπάρχει ήδη στον τίτλο.
const store = require('./store');
const U = require('./util');

const MAX_NEW = 8;               // νέες ετικέτες ανά προϊόν
const LEARN = { products: 3, shops: 2, share: 0.2, lift: 3 };
const STOP = new Set(['ΓΙΑ', 'ΚΑΙ', 'ΜΕ', 'ΣΕ', 'ΑΠΟ', 'ΤΟΥ', 'ΤΗΣ', 'ΤΩΝ', 'ΤΟ', 'ΤΑ', 'Η', 'Ο', 'ΟΙ', 'ΝΕΟ', 'ΝΕΑ', 'ΝΕΟΣ', 'ΠΡΟΣΦΟΡΑ',
  'THE', 'AND', 'FOR', 'WITH', 'NEW', 'SALE', 'PACK', 'SET', 'PCS', 'MINI', 'PLUS', 'EDITION', 'VERSION', 'GEN', 'MEN', 'MENS', 'WOMEN', 'WOMENS',
  'TACTICAL', 'MILITARY', 'ARMY', 'ΤΑΚΤΙΚΟ', 'ΤΑΚΤΙΚΗ', 'ΤΑΚΤΙΚΟΣ', 'ΣΤΡΑΤΙΩΤΙΚΟ', 'ΣΤΡΑΤΙΩΤΙΚΗ', 'ΣΤΡΑΤΙΩΤΙΚΟΣ', 'ΑΝΔΡΙΚΟ', 'ΑΝΔΡΙΚΗ', 'ΑΝΔΡΙΚΑ', 'ΓΥΝΑΙΚΕΙΟ', 'ΓΥΝΑΙΚΕΙΑ', 'ΓΥΝΑΙΚΕΙΟΣ', 'ΠΑΙΔΙΚΟ', 'ΠΑΙΔΙΚΑ', 'ΠΑΙΔΙΚΗ']);

/** Οι λέξεις ενός τίτλου, κεφαλαία χωρίς τόνους (για σύγκριση και εμφάνιση). */
function wordsOf(name) { return U.greekUpper(String(name || '')).replace(/[^A-ZΑ-Ω0-9\- ]+/g, ' ').split(/\s+/).filter(Boolean); }
const fold = (w) => U.foldKey(w);

/** Το είδος ενός τίτλου: η πρώτη λέξη (+ η δεύτερη όταν λέει «τίνος»: ΦΑΚΟΣ ΚΕΦΑΛΗΣ, ΘΗΚΗ ΓΕΜΙΣΤΗΡΑ) — '' όταν δεν αρχίζει με ελληνική λέξη. */
function kindKey(name) {
  const K = require('./kinds');
  const ws = wordsOf(name);
  const a = ws[0] || '', b = ws[1] || '';
  if (!/^[Α-Ω]{3,}$/.test(a) || STOP.has(a)) return '';
  return /^[Α-Ω]{4,}$/.test(b) && K.GENITIVE.test(b) && !K.COLOUR.test(b) ? a + ' ' + b : a;
}

/**
 * Οι αγγλικές λέξεις κάθε είδους — τα ίδια είδη με τον πίνακα που διαβάζει τις σελίδες αντιπροσώπων (lib/drafts.js
 * EN_TYPES), γραμμένα όπως τα πληκτρολογεί ο πελάτης (χωρίς τα γερμανικά των σελίδων). Ένα είδος που η γνώση του
 * καταστήματος έχει αντικαταστήσει (ΣΗΜΑ → ΔΙΑΚΡΙΤΙΚΟ) πάει στη λέξη του καταστήματος.
 */
const EN = {
  'ΤΣΑΝΤΑΚΙ ΜΗΡΟΥ': ['thigh bag', 'drop leg bag'], 'ΘΗΚΗ ΓΕΜΙΣΤΗΡΑ': ['magazine pouch', 'mag pouch'], 'ΘΗΚΗ ΠΙΣΤΟΛΙΟΥ': ['holster'],
  'ΓΙΛΕΚΟ PLATE CARRIER': ['plate carrier'], 'ΓΙΛΕΚΟ CHEST RIG': ['chest rig'], 'ΘΗΚΗ ΠΡΩΤΩΝ ΒΟΗΘΕΙΩΝ': ['first aid', 'ifak'],
  'ΦΑΚΟΣ ΚΕΦΑΛΗΣ': ['headlamp', 'head torch'], 'ΦΑΚΟΣ': ['flashlight', 'torch'], 'ΜΠΛΟΥΖΑ': ['t-shirt'], 'ΜΠΛΟΥΖΑ POLO': ['polo'],
  'ΠΟΥΚΑΜΙΣΟ': ['shirt'], 'ΒΕΡΜΟΥΔΑ': ['shorts'], 'ΠΑΝΤΕΛΟΝΙ': ['pants', 'trousers'], 'ΜΠΟΥΦΑΝ SOFTSHELL': ['softshell jacket'],
  'ΜΠΟΥΦΑΝ': ['jacket', 'parka'], 'ΖΑΚΕΤΑ FLEECE': ['fleece'], 'ΦΟΥΤΕΡ': ['hoodie', 'sweatshirt'], 'ΠΛΕΚΤΟ': ['sweater', 'pullover'],
  'ΓΙΛΕΚΟ': ['vest'], 'ΑΡΒΥΛΑ': ['boots'], 'ΠΑΠΟΥΤΣΙΑ': ['shoes'], 'ΓΑΝΤΙΑ': ['gloves'], 'ΚΟΥΚΟΥΛΑ': ['balaclava'],
  'ΣΚΟΥΦΟΣ': ['beanie'], 'ΜΠΕΡΕΣ': ['beret'], 'ΚΑΠΕΛΟ': ['cap', 'hat'], 'ΚΑΛΤΣΕΣ': ['socks'], 'ΣΑΚΙΔΙΟ': ['backpack'],
  'ΘΗΚΗ': ['pouch'], 'ΖΩΝΗ': ['belt'], 'ΙΜΑΝΤΑΣ': ['sling'], 'ΤΣΑΝΤΑ': ['bag'], 'ΥΠΝΟΣΑΚΟΣ': ['sleeping bag'], 'ΣΚΗΝΗ': ['tent'],
  'ΠΑΓΟΥΡΙ': ['canteen', 'water bottle'], 'ΚΡΑΝΟΣ': ['helmet'], 'ΓΥΑΛΙΑ': ['glasses'], 'ΣΗΜΑ': ['patch'],
  'ΡΟΛΟΙ': ['watch'], 'ΠΥΞΙΔΑ': ['compass'], 'ΠΟΝΤΣΟ': ['poncho'], 'ΓΚΕΤΕΣ': ['gaiters'], 'ΠΑΤΟΙ': ['insoles'], 'ΚΟΡΔΟΝΙΑ': ['laces'],
  'ΧΕΙΡΟΠΕΔΕΣ': ['handcuffs'], 'ΓΚΛΟΠ': ['baton'], 'ΠΟΛΥΕΡΓΑΛΕΙΟ': ['multitool'], 'ΤΣΕΚΟΥΡΙ': ['axe', 'hatchet'],
  'ΦΤΥΑΡΑΚΙ': ['shovel'], 'ΣΤΡΩΜΑΤΑΚΙ': ['sleeping mat'], 'ΜΑΧΑΙΡΙ': ['knife'], 'ΔΙΟΠΤΡΑ': ['scope'], 'ΚΙΑΛΙΑ': ['binoculars'],
  'ΜΠΑΤΑΡΙΑ': ['battery'], 'ΦΟΡΤΙΣΤΗΣ': ['charger'], 'ΦΥΣΙΓΓΙΑ': ['ammo'], 'ΑΕΡΟΒΟΛΟ': ['airgun'],
  'ΚΑΡΑΜΠΙΝΑ': ['shotgun'], 'ΤΟΥΦΕΚΙ': ['rifle'], 'ΠΙΣΤΟΛΙ': ['pistol'], 'ΘΗΚΗ ΟΠΛΟΥ': ['gun case', 'rifle case'], 'ΠΕΡΙΛΑΙΜΙΟ': ['neck gaiter', 'buff'],
};
function english() {
  const pref = require('./knowledge').terms().preferred;
  const out = new Map();
  for (const [kind0, words] of Object.entries(EN)) {
    const kind = (pref.get(kind0) || {}).to || kind0;
    if (!out.has(kind)) out.set(kind, new Set());
    for (const w of words) out.get(kind).add(w);
  }
  return out;
}

/** Η γνώση του καταστήματος ανάποδα: ΕΙΔΟΣ → οι λέξεις που αντικαθιστά (ΔΙΑΚΡΙΤΙΚΟ → ΣΗΜΑ, PATCH, PATCHES). */
function ownerWords() {
  const t = require('./knowledge').terms();
  const out = new Map();
  const put = (k, w) => { if (!out.has(k)) out.set(k, new Set()); out.get(k).add(w); };
  for (const [w, v] of t.foreign) put(v.to, w);
  for (const [w, v] of t.preferred) put(v.to, w);
  for (const [w, v] of t.phrases) put(v.to, w);
  return out;
}

/** Μία λέξη αξίζει να γίνει ετικέτα; (όχι κωδικός, αριθμός, χρώμα, μέγεθος, μικρή ή «γενική» λέξη) */
function goodWord(w) {
  const m = require('./market')._id;
  const K = require('./kinds');
  if (!w || w.length < 4 || STOP.has(w) || /\d/.test(w) || /^-|-$/.test(w)) return false;
  if (m.SIZES.has(w) || m.WEAK.has(w) || K.COLOUR.test(w) || m.colourOfTok(m.ntok(w))) return false;
  return /^[A-Z][A-Z-]+$/.test(w) || /^[Α-Ω]+$/.test(w);
}

/**
 * Ό,τι γράφουν τα ΑΛΛΑ καταστήματα για τα ίδια προϊόντα (από την έρευνα τιμών): ΕΙΔΟΣ → [{ w, n, shops, share }].
 * Μόνο αντιστοιχίες «ίδιο» (κωδικός / EAN / επιβεβαίωση ανθρώπου / exact) — ποτέ «παρόμοιο».
 * Η λέξη πρέπει να είναι λέξη του ΕΙΔΟΥΣ: μερίδιο στο είδος ≥ 20% και ≥3 φορές πιο συχνή εκεί από όσο σε όλα τα άλλα.
 */
function learnFromShops(site, catalogProducts, market) { return require('./bg').drainSync(learnGen(site, catalogProducts, market)); }
function* learnGen(site, catalogProducts, market) {
  const brands = require('./brands');
  const K = require('./kinds');
  // (14/12, measured on the real catalogs: AGERON, KRYO, NOMEX — a model / material, not what the thing IS) a learned word
  // is a word of a KIND: an English kind word of the lexicon, or a Greek word our own titles start with (≥3), or a
  // Greek «of what» word (ΠΛΑΤΗΣ, ΜΕΤΩΠΗΣ)
  const enWords = new Set(); for (const ws of Object.values(EN)) for (const w of ws) if (!w.includes(' ')) enWords.add(w.toUpperCase());
  const firsts = new Map(); for (const p of catalogProducts) { if (p.type === 'variation') continue; const a = wordsOf(p.name)[0]; if (a) firsts.set(a, (firsts.get(a) || 0) + 1); }
  const kindWord = (w) => (/^[A-Z-]+$/.test(w) ? enWords.has(w) : (firsts.get(w) || 0) >= 3 || (K.GENITIVE.test(w) && w.length >= 5));
  const byKind = new Map(); // ΕΙΔΟΣ → { n: προϊόντα με στοιχεία, words: Map(w → { pids:Set, shops:Set }) }
  const total = new Map();  // λέξη → προϊόντα (όλα τα είδη)
  let all = 0;
  for (const p of catalogProducts) {
    if (p.type === 'variation') continue;
    yield;
    const e = market[site + ':' + p.id];
    if (!e || !Array.isArray(e.competitors) || !e.competitors.some((c) => c.match === 'exact' && !c.ignored && c.name)) continue;
    const kind = kindKey(p.name);
    if (!kind) continue;
    const ours = new Set(wordsOf(p.name).map(fold));
    const ourGreek = wordsOf(p.name).filter((w) => /^[Α-Ω]{4,}$/.test(w));
    const brandK = new Set([p.brand].concat(p.brand ? brands.alts(p.brand) : []).flatMap((b) => wordsOf(b)).map(fold));
    const seen = new Map(); // λέξη → Set(shops) για ΑΥΤΟ το προϊόν
    for (const c of e.competitors) {
      if (c.ignored || c.match !== 'exact' || !c.name) continue;
      const shop = U.shopOf(U.hostOf(c.url || '') || c.shop || '') || String(c.shop || '');
      for (const w of wordsOf(c.name)) {
        const f = fold(w);
        if (ours.has(f) || brandK.has(f) || !goodWord(w) || !kindWord(w)) continue;
        if (/^[Α-Ω]+$/.test(w) && ourGreek.some((o) => K.sameStem(o, w))) continue; // ΦΑΚΟΙ = ΦΑΚΟΣ
        if (!seen.has(w)) seen.set(w, new Set());
        seen.get(w).add(shop);
      }
    }
    all++;
    let k = byKind.get(kind);
    if (!k) byKind.set(kind, (k = { n: 0, words: new Map() }));
    k.n++;
    for (const [w, shops] of seen) {
      total.set(w, (total.get(w) || 0) + 1);
      let x = k.words.get(w);
      if (!x) k.words.set(w, (x = { pids: new Set(), shops: new Set() }));
      x.pids.add(p.id); for (const s of shops) x.shops.add(s);
    }
  }
  const out = new Map();
  for (const [kind, k] of byKind) {
    const list = [];
    for (const [w, x] of k.words) {
      const n = x.pids.size;
      if (n < LEARN.products || x.shops.size < LEARN.shops) continue;
      const share = n / k.n;
      const elsewhere = ((total.get(w) || 0) - n) / Math.max(1, all - k.n);
      if (share < LEARN.share || (elsewhere > 0 && share / elsewhere < LEARN.lift)) continue;
      list.push({ w: /^[A-Z-]+$/.test(w) ? w.toLowerCase() : w, n, of: k.n, shops: x.shops.size, share: Math.round(share * 100) / 100 });
    }
    if (list.length) out.set(kind, list.sort((a, b) => b.n - a.n).slice(0, 6));
  }
  return out;
}

// (31/12, B229) kept while the catalogs, the prices and the brands are the same: also every click on one product made
// it again (~0,35″); warmGen: made in slices before the whole list is calculated
const learnedMemo = new Map(); // site → { sig, v }
const learnedSig = (site) => { const store = require('./store'), c = require('./catalog').load(site); return [c.syncedAt, c.products.length, store.ver('market'), store.ver(require('./brands').KEY)].join('|'); };
function* warmGen(sites, market) {
  for (const site of sites) {
    const sig = learnedSig(site);
    if ((learnedMemo.get(site) || {}).sig === sig) continue;
    const v = yield* learnGen(site, require('./catalog').load(site).products, market || {});
    if (learnedSig(site) === sig) learnedMemo.set(site, { sig, v });
  }
}

/**
 * Το πλαίσιο μία φορά ανά υπολογισμό (Διορθώσεις): οι λέξεις κάθε είδους από όλες τις πηγές.
 * → { site → Map(ΕΙΔΟΣ → [{ w, from: 'owner'|'english'|'shops', n?, shops? }]) }
 */
function context(sites, market) {
  const catalog = require('./catalog');
  const owner = ownerWords(), en = english();
  const out = {};
  for (const site of sites) {
    const had = learnedMemo.get(site);
    const learned = had && had.sig === learnedSig(site) ? had.v : learnFromShops(site, catalog.load(site).products, market || {});
    out[site] = { owner, en, learned };
  }
  return out;
}

/** Οι λέξεις ενός είδους (από όλες τις πηγές), με το πρόθεμα του τίτλου που ταιριάζει περισσότερο. */
function kindWords(X, name) {
  const T = U.greekUpper(String(name || ''));
  const out = [];
  const add = (kind, words, from, extra) => { for (const w of words) out.push(Object.assign({ w, from, kind }, extra ? extra(w) : {})); };
  // ο πιο μακρύς τύπος που είναι αρχή του τίτλου (ΦΑΚΟΣ ΚΕΦΑΛΗΣ πριν από ΦΑΚΟΣ)
  const starts = (k) => T === k || T.startsWith(k + ' ');
  const pick = (map) => { let best = ''; for (const k of map.keys()) if (k.length > best.length && starts(k)) best = k; return best; };
  const ko = pick(X.owner); if (ko) add(ko, X.owner.get(ko), 'owner');
  const ke = pick(X.en); if (ke) add(ke, X.en.get(ke), 'english');
  const kk = kindKey(name);
  if (kk && X.learned.has(kk)) for (const x of X.learned.get(kk)) out.push({ w: x.w, from: 'shops', kind: kk, n: x.n, of: x.of, shops: x.shops });
  return out;
}

/**
 * Η πρόταση ετικετών ενός προϊόντος → null ή { to: [όλες οι ετικέτες], added: [νέες], why, source, level }.
 * X = context()[site]. Οι ετικέτες που έχει μένουν πρώτες.
 */
function proposalFor(X, p) {
  if (!X || !p || p.type === 'variation' || !p.name) return null;
  const has = (p.tags || []).map((t) => String(t).trim()).filter(Boolean);
  const known = new Set(has.map(fold).concat(wordsOf(p.name).map(fold)));
  const added = [];
  const take = (w, x) => {
    const f = fold(w);
    if (!f || known.has(f) || added.length >= MAX_NEW) return;
    known.add(f); added.push(Object.assign({ w }, x));
  };
  for (const x of kindWords(X, p.name)) take(x.from === 'english' ? x.w : U.greekUpper(x.w), x);
  // οι άλλες γραφές της μάρκας (όχι ο κατασκευαστής / διανομέας)
  // (μετρημένο 14/12: «PENTAGON TACTICAL» σε τίτλο με PENTAGON δεν φέρνει τίποτα νέο· «COLUMBIA RIVER KNIFE» δίπλα στο
  //  «Columbia River Knife & Tool» είναι το ίδιο δύο φορές) μόνο γραφή με λέξη που δεν έχει ο τίτλος, μία ανά «ρίζα»
  if (p.brand) {
    let alts = [];
    try { alts = require('./brands').alts(p.brand); } catch (_) { /* χωρίς μητρώο */ }
    const title = new Set(wordsOf(p.name).map(fold));
    const roots = [];
    for (const a of alts) {
      const ws = wordsOf(a).filter((w) => !STOP.has(w) && w !== '&');
      if (!ws.length || ws.every((w) => title.has(fold(w)))) continue;
      const r = fold(ws.join(''));
      if (roots.some((x) => x.startsWith(r) || r.startsWith(x))) continue;
      roots.push(r);
      take(a, { from: 'brand' });
    }
  }
  if (!added.length) return null;
  const parts = [];
  const of = (k) => added.filter((x) => x.from === k).map((x) => x.w);
  if (of('owner').length) parts.push(`λέξεις που αντικαθιστά η γνώση του καταστήματος για «${added.find((x) => x.from === 'owner').kind}»: ${of('owner').join(', ')}`);
  if (of('english').length) parts.push(`το αγγλικό όνομα του είδους: ${of('english').join(', ')}`);
  if (of('brand').length) parts.push(`άλλες γραφές της μάρκας ${p.brand}: ${of('brand').join(', ')}`);
  const sh = added.filter((x) => x.from === 'shops');
  if (sh.length) parts.push(`λέξεις που γράφουν άλλα καταστήματα για «${sh[0].kind}»: ` + sh.map((x) => `${x.w} (${x.n} από ${x.of} προϊόντα, ${x.shops} καταστήματα)`).join(', '));
  const onlyLearned = added.every((x) => x.from === 'shops');
  return {
    to: has.concat(added.map((x) => x.w)),
    added: added.map((x) => x.w),
    why: `Για να βρίσκεται με τις λέξεις του πελάτη χωρίς να αλλάξει ο τίτλος: ${parts.join(' · ')}.${has.length ? ' Οι ετικέτες που έχει μένουν.' : ''}`,
    source: onlyLearned ? { kind: 'competitor', label: 'Τίτλοι άλλων καταστημάτων για τα ίδια προϊόντα (έρευνα τιμών)' } : { kind: 'rule', label: 'Γνώση καταστήματος · αγγλικά ονόματα ειδών · μητρώο μαρκών' + (sh.length ? ' · τίτλοι άλλων καταστημάτων' : '') },
    level: onlyLearned ? 'medium' : 'high',
  };
}

/** Η τιμή της στήλης «Tags» του WooCommerce (κόμμα μέσα σε ετικέτα → \,). */
function csvValue(list) { return [].concat(list || []).map((t) => String(t).replace(/,/g, '\\,')).join(', '); }

module.exports = { warmGen, learnGen, kindKey, english, ownerWords, learnFromShops, context, kindWords, proposalFor, csvValue, wordsOf, goodWord, LEARN, MAX_NEW };
