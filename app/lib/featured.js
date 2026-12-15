'use strict';
// SF Κέντρο — ΠΡΟΒΕΒΛΗΜΕΝΑ ΑΠΟ ΤΗ ΘΕΣΗ ΜΑΣ ΣΤΗΝ ΑΓΟΡΑ (14/12, κάρτα ιδιοκτήτη «1+2: Λέξεις αναζήτησης + Προβεβλημένα»).
//
// Η έρευνα τιμών ξέρει για κάθε προϊόν πού στεκόμαστε: πόσα καταστήματα το έχουν, σε ποια τιμή, ποια είναι εξαντλημένα.
// Από αυτό βγαίνουν τα προϊόντα που αξίζει να φαίνονται πρώτα (WooCommerce «Is featured?» → αρχική σελίδα, μπλοκ
// «Προβεβλημένα» του θέματος) και να μπουν σε διαφήμιση:
//   cheapest — είμαστε οι φθηνότεροι, με ≥ minShops ανεξάρτητα καταστήματα να μετράνε, τουλάχιστον 5% κάτω από τη μέση
//   only     — μόνο εμείς το έχουμε διαθέσιμο: ≥2 καταστήματα έχουν το ΙΔΙΟ προϊόν εξαντλημένο και κανένα διαθέσιμο
// Πάντα: διαθέσιμο σε εμάς, με τιμή και φωτογραφία, όχι πώληση με ζημιά, όχι κάτι που απαγορεύεται στο site διαφημίσεων,
// έως 3 από το ίδιο είδος (να μη γεμίσει η αρχική με διακριτικά), έως 4 της ίδιας μάρκας, ένα χρώμα ανά μοντέλο. Έως `featuredMax` ανά site, μαζί με όσα είναι ήδη.
// Μόνο προτείνει (Διορθώσεις → Έγκριση → αρχείο CSV)· δεν βγάζει ποτέ από τα προβεβλημένα κάτι που έβαλε άνθρωπος.
const U = require('./util');

const PER_KIND = 3;
const PER_BRAND = 4;
const UNDER = 0.05;      // τουλάχιστον 5% κάτω από τη μέση αγοράς
const FRESH_DAYS = 14;   // προσφορά ανταγωνιστή παλαιότερη δεν μετράει

const money = (n) => (Number(n) || 0).toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const fresh = (c, now) => !c.at || now - new Date(c.at).getTime() <= FRESH_DAYS * 864e5;
const shopOf = (c) => U.shopOf(U.hostOf(c.url || '') || c.shop || '') || String(c.shop || '');

/** Το μοντέλο χωρίς χρώμα (ένα χρώμα ανά μοντέλο: τρία χρώματα του ίδιου παντελονιού δεν είναι τρεις λόγοι). */
function modelKey(name) {
  const K = require('./kinds');
  const m = require('./market')._id;
  return require('./sitewords').wordsOf(name).filter((w) => !K.COLOUR.test(w) && !m.colourOfTok(m.ntok(w)) && w !== 'RAL' && !m.SIZES.has(w)).map(U.foldKey).join(' ');
}

/** Γιατί ένα προϊόν αξίζει προβολή → null ή { kind, score, why } (μόνο από την έρευνα τιμών). */
function reasonOf(p, e, o) {
  o = o || {};
  const now = o.now || Date.now();
  const minShops = Math.max(2, Math.round(Number(o.minShops) || 2));
  if (!p || p.type === 'variation' || !p.inStock || !(Number(p.price) > 0) || !(p.images || []).length) return null;
  if (!e || !Array.isArray(e.competitors) || e.loss) return null;
  const st = e.stats || {};
  // είμαστε οι φθηνότεροι, με αρκετά καταστήματα που μετράνε
  if (e.rank === 1 && (st.shops || 0) >= minShops && typeof e.vsMedian === 'number' && e.vsMedian <= -UNDER && st.median > 0) {
    const pct = Math.round(-e.vsMedian * 100);
    return { kind: 'cheapest', score: 10 + st.shops * 2 + pct / 5,
      why: `Είμαστε οι φθηνότεροι από ${st.shops} καταστήματα που το έχουν διαθέσιμο: εμείς ${money(p.price)}, μέση αγοράς ${money(st.median)} (${pct}% φθηνότερα).` };
  }
  // μόνο εμείς το έχουμε: το ΙΔΙΟ προϊόν εξαντλημένο σε ≥2 καταστήματα, διαθέσιμο σε κανένα
  const same = e.competitors.filter((c) => !c.ignored && c.match === 'exact' && fresh(c, now));
  const out = new Set(same.filter((c) => c.inStock === false || c.flag === 'out').map(shopOf));
  const inn = new Set(same.filter((c) => c.inStock === true && c.flag !== 'out').map(shopOf));
  if (out.size >= 2 && !inn.size) {
    return { kind: 'only', score: 8 + out.size * 2,
      why: `Μόνο εμείς το έχουμε διαθέσιμο: είναι εξαντλημένο σε ${out.size} καταστήματα (${[...out].slice(0, 3).join(', ')}).` };
  }
  return null;
}

/**
 * Τα προϊόντα ενός site για προβολή → Map(pid → { kind, score, why, rank }).
 * o: { market, minShops, max, featured: Set(ids ήδη προβεβλημένα), allowed(p) → false για ό,τι δεν επιτρέπεται, links }
 */
function pick(site, products, o) {
  o = o || {};
  const market = o.market || {};
  const max = Math.max(0, Math.round(Number(o.max == null ? 12 : o.max)));
  const already = o.featured || new Set();
  const room = Math.max(0, max - already.size);
  const out = new Map();
  if (!room) return out;
  const cands = [];
  for (const p of products) {
    if (p.type === 'variation' || already.has(p.id)) continue;
    let e = market[site + ':' + p.id];
    // (το site διαφημίσεων: η έρευνα γίνεται στο κεντρικό — το ίδιο προϊόν εκεί, με τη ΔΙΚΗ ΜΑΣ τιμή εδώ)
    if (!e && site === 'st' && o.links) { const sfId = o.links.stToSf.get(p.id); if (sfId != null) e = market['sf:' + sfId]; if (e && Math.abs((e.ourPrice || 0) - p.price) > 0.009) e = null; }
    const r = reasonOf(p, e, o);
    if (r) cands.push({ p, r });
  }
  cands.sort((a, b) => b.r.score - a.r.score || String(a.p.name).localeCompare(String(b.p.name)));
  const perKind = new Map(), perBrand = new Map(), models = new Set();
  const kindKey = require('./sitewords').kindKey;
  for (const { p, r } of cands) {
    if (out.size >= room) break;
    const k = kindKey(p.name) || '?', b = U.foldKey(p.brand || '') || '?', mk = modelKey(p.name);
    if ((perKind.get(k) || 0) >= PER_KIND || (b !== '?' && (perBrand.get(b) || 0) >= PER_BRAND) || models.has(mk)) continue;
    if (o.allowed && !o.allowed(p)) continue;
    perKind.set(k, (perKind.get(k) || 0) + 1); perBrand.set(b, (perBrand.get(b) || 0) + 1); models.add(mk);
    out.set(p.id, Object.assign({ rank: out.size + 1 }, r));
  }
  return out;
}

module.exports = { reasonOf, pick, modelKey, PER_KIND, PER_BRAND, UNDER, FRESH_DAYS };
