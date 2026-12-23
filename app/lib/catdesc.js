'use strict';
// SF Κέντρο — the descriptions of the categories (asked 9/12: «θέλω να καταλάβεις πώς γράφουμε την περιγραφή για τις
// κατηγορίες και εννοείται με έγκυρες πληροφορίες της εκάστοτε μάρκας ή του εκάστοτε είδους να γράψεις και εσύ για την
// καινούρια. Να γράφει το σύστημα»).
//   style    what the shop's own descriptions look like (sf: a logo, «Είδος ΜΑΡΚΑ» as a centred heading, a centred
//            paragraph of ~350 characters) — learnt from the descriptions themselves, never assumed
//   draft    a description for a category that has none (a new one too) from VALID facts only, each with its source:
//            the shop's own words about the brand (another category of the same brand) and about the kind (the parent
//            category), the brand's logo the shop already uses, the models and the features of the products in it.
//            Nothing from other sites, nothing invented: without a fact the sentence is simply not written.
//   decide   the person approves (or edits, or leaves it); WooCommerce's product file cannot carry a category's
//            description, so the approved text is copied and pasted in the category's page (a link) — then «Έγινε».
// Nothing is written to a site by the program.
const U = require('./util');

const STORE = 'catdesc';
const stripHtml = (s) => U.collapse(U.decodeEntities(String(s || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')));
const esc = (s) => U.escapeHtml(String(s || ''));
const sq = (s) => U.foldKey(String(s || '')).replace(/[^A-Z0-9Α-Ω]/g, '');
// (Greek words as Greek: foldKey turns the Latin-looking Greek letters into Latin ones — ΠΑΝΤΕΛΟΝΙΑ would not be Greek)
const gwords = (s) => U.stripTonos(U.decodeEntities(String(s || ''))).toLocaleUpperCase('el-GR').split(/[^A-Z0-9\u0370-\u03ff]+/).filter(Boolean);
const greek = (w) => /^[\u0370-\u03ff]+$/.test(w);
const keyOf = (site, path) => site + ':' + U.foldKey(String(path || '')).replace(/[^A-Z0-9Α-Ω›]+/g, ' ').trim();
// (10/12: «αποστολή» alone is a mission too — «για κάθε αποστολή στο πεδίο»: only the shipping phrases are the shop's talk)
const GENERIC_SENT = /(specialforces|special forces|κατάστημ|καταστημ|τιμ[έεή]ς|προσφορ|δωρε[άα]ν αποστολ|έξοδα αποστολ|εξοδα αποστολ|αποστολ[ήέη]ς? (εντός|εντος|σε όλη|σε ολη|με courier|σε \d)|παραγγελ|εκπτώσ|εκπτωσ|στο site|e-?shop)/i;

/** What a description is made of → { logo, heading, paras, center, text }. */
function parse(html) {
  const s = String(html || '');
  const img = s.match(/<img[^>]*\bsrc="(https?:\/\/[^"]+)"[^>]*>/i);
  const heads = [...s.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => stripHtml(m[1])).filter(Boolean);
  const paras = [...s.matchAll(/<(p|div)[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => stripHtml(m[2])).filter((t) => t.length >= 25);
  return { logo: img ? img[1] : '', heading: heads[0] || '', paras, center: /text-align:\s*center|align="center"/i.test(s), text: stripHtml(s) };
}

/** The shop's way of writing them (from its own descriptions) → { n, of, logo, center, heading, medianLen, examples }. */
function style(site, input) {
  const cats = input ? input.cats : require('./catalog').load(site).categories;
  const withDesc = cats.filter((c) => stripHtml(c.desc).length >= 20);
  const P = withDesc.map((c) => Object.assign(parse(c.desc), { name: c.name }));
  const pct = (n) => (P.length ? Math.round((100 * n) / P.length) : 0);
  const lens = P.map((x) => x.text.length).sort((a, b) => a - b);
  // the heading names the category's kind and brand («Κυάλια TASCO»): how often it carries the category's own name
  const headNamed = P.filter((x) => x.heading && sq(x.heading).includes(sq(x.name))).length;
  return {
    n: P.length, of: cats.length,
    logo: pct(P.filter((x) => x.logo).length), center: pct(P.filter((x) => x.center).length), heading: pct(P.filter((x) => x.heading).length), headNamed: pct(headNamed),
    medianLen: lens.length ? lens[Math.floor(lens.length / 2)] : 0,
    examples: P.filter((x) => x.heading && x.paras.length && x.text.length < 600 && !GENERIC_SENT.test(x.paras[0])).slice(0, 3).map((x) => ({ name: x.name, heading: x.heading, text: x.paras[0].slice(0, 300) })),
  };
}

const sentences = (t) => String(t || '').split(/(?<=[.!;·])\s+(?=[Α-ΩA-Z«"])/).map((x) => U.collapse(x)).filter((x) => x.length >= 30 && x.length <= 320);

/**
 * The facts for one category → { kind, brand, logo, brandSays: [{ text, from }], kindSays: [{ text, from }], models,
 * features, n }. target: { id } (an existing category) · { parentId, name, products } (a new one).
 */
function facts(site, target, input, ctx) {
  const catalog = input ? null : require('./catalog');
  const CS = require('./catstructure');
  const S = ctx && ctx.S ? ctx.S : CS.structure(site, input ? { idx: input.idx, products: input.products, brands: input.brands || new Map() } : undefined);
  const idx = S.idx;
  const products = S.products;
  const cat = target.id ? idx.byId.get(Number(target.id)) : null;
  const name = cat ? cat.name : U.collapse(String(target.name || ''));
  const parentId = cat ? cat.parent : Number(target.parentId) || 0;
  const prods = cat ? (S.byCat.get(cat.id) || []) : (target.products || []).map((q) => (catalog ? catalog.byId(site).get(Number(q.id)) : products.find((p) => p.id === Number(q.id)))).filter(Boolean);
  // the brand: the category's own (by its name / its products), else none — a kind category
  let brandKey = cat ? S.brandOf.get(cat.id) || '' : '';
  if (!brandKey) { try { brandKey = CS.brandOfCategory({ name }, prods, input ? input.brands || new Map() : catalog.knownBrands()); } catch (_) { brandKey = ''; } }
  // the kind: the nearest ancestor that is not a brand category (ΣΑΚΙΔΙΑ › ΣΤΡΑΤΙΩΤΙΚΑ ΣΑΚΙΔΙΑ › 5.11 → ΣΤΡΑΤΙΩΤΙΚΑ ΣΑΚΙΔΙΑ)
  let kindCat = null;
  if (brandKey) { let c = idx.byId.get(parentId); let g = 0; while (c && g++ < 8 && S.brandOf.get(c.id)) c = idx.byId.get(c.parent); kindCat = c || null; }
  const kind = brandKey ? (kindCat ? kindCat.name : '') : name;
  const brandName = brandKey ? (sq(name) === brandKey || !kind ? name : brandDisplay(brandKey, name)) : '';
  const out = { name, kind, brand: brandName, brandKey, logo: '', logoFrom: '', brandAbout: null, aboutSite: null, brandSays: [], kindSays: [], brandFacts: [], children: [], brandsIn: [], materials: [], n: prods.length };
  // (10/12 «τις περιγραφές να τις φτιάχνει καλά») a sentence naming ANOTHER brand of the catalog is never about this one
  const knownB = (() => { try { return [...(input ? input.brands || new Map() : catalog.knownBrands()).keys()].map(sq).filter((b) => b.length >= 3 && b !== brandKey); } catch (_) { return []; } })();
  const namesOther = (t) => { const ws = wordSet(t); return knownB.some((b) => ws.has(b)); };
  // the shop's own words about the brand: the other categories of the same brand (their general sentences)
  // (the words that name a KIND in the shop: the Greek words of its category names — a brand sentence naming one that is
  // not this category's kind talks about another kind: «Τα άρβυλα της Pentagon…» is no sentence for its jackets)
  const kindVocab = vocab(idx);
  const ownKind = gwords(kind).filter((w) => w.length >= 4);
  const stem = (a, b) => require('./kinds').sameStem(a, b);
  const otherKind = (t) => gwords(t).some((w) => w.length >= 4 && greek(w) && !ownKind.some((k) => stem(w, k)) && kindVocab.some((k) => stem(w, k)));
  const shopHost = (() => { try { return new URL(require('./catalog').siteUrl(site)).host.replace(/^www\./, ''); } catch (_) { return ''; } })();
  const ownImage = (u) => { try { const h = new URL(u).host.replace(/^www\./, ''); return !shopHost || h === shopHost; } catch (_) { return false; } };
  if (brandKey) {
    for (const c of idx.cats) {
      if ((cat && c.id === cat.id) || S.brandOf.get(c.id) !== brandKey || !c.desc) continue;
      const P = parse(c.desc);
      // (the logo the shop already shows for the brand — only a picture of the shop's own site, never another's)
      if (P.logo && !out.logo && ownImage(P.logo)) { out.logo = P.logo; out.logoFrom = idx.pathOf(c.id).join(' › '); }
      for (const t of P.paras.flatMap(sentences)) {
        if (GENERIC_SENT.test(t) || !sq(t).includes(brandKey) || otherKind(t) || namesOther(t)) continue;
        if (!out.brandSays.some((x) => x.text === t)) out.brandSays.push({ text: t, from: idx.pathOf(c.id).join(' › ') });
      }
    }
  }
  // the shop's own words about the kind: the kind category's description (no other brand named in the sentence)
  let kc = brandKey ? kindCat : cat;
  // (10/12) no words of its own for the kind: the nearest category above it that has them and is not a brand's
  // (ΣΑΚΙΔΙΑ › ΣΑΚΙΔΙΑ ΗΜΕΡΑΣ: what the shop says of its backpacks is true of its day backpacks too — never the reverse)
  for (let g = 0; kc && stripHtml(kc.desc).length < 20 && g < 4; g++) { let up = idx.byId.get(kc.parent); while (up && S.brandOf.get(up.id)) up = idx.byId.get(up.parent); kc = up || null; }
  if (kc && kc.desc) {
    const brands = (() => { try { return input ? input.brands || new Map() : catalog.knownBrands(); } catch (_) { return new Map(); } })();
    for (const t of parse(kc.desc).paras.flatMap(sentences)) {
      if (GENERIC_SENT.test(t)) continue;
      const ws = wordSet(t);
      if ([...brands.keys()].some((b) => sq(b).length >= 3 && ws.has(sq(b)) && sq(b) !== brandKey)) continue;
      out.kindSays.push({ text: t, from: idx.pathOf(kc.id).join(' › ') });
    }
  }
  // (14/12 «να έχει κάνει μια έρευνα για αυτές τις μάρκες … από τις μάρκες που έχουν το site τους και έγκυρες
  //  πληροφορίες, 2-3 λόγια, ωραίο ύφος») what the brand says of itself on its OWN site, in Greek (lib/brandabout.js)
  if (brandKey && !(ctx && ctx.noAbout)) {
    try {
      const BA = require('./brandabout');
      const who = brandName || name;
      const r = BA.of(who) || BA.of(brandKey);
      if (r && r.el) out.brandAbout = { text: r.el, from: r.person ? 'γραμμένο από ' + r.person : `επίσημο site ${r.host} (${r.sure === 'registry' ? 'σίγουρο, από το μητρώο' : 'διασταυρωμένο: δικό της site + ≥2 καταστήματα'})`, url: (r.pages || [])[0] || r.url || '' };
      out.aboutSite = BA.ownSite(who);
    } catch (_) { /* none */ }
  }
  // the brand's registry: its country, from the entry checked against outside sources (never a guess, never a note)
  if (brandKey) {
    try {
      const B = require('./brands');
      const r = B.resolve(brandKey);
      const e = r && r.entry;
      const adj = e && COUNTRY[String(e.country || '').toUpperCase()];
      if (adj && e.origin === 'seed' && (e.sources || []).length) out.brandFacts.push({ text: `Η ${r.canon}${e.full && sq(e.full) !== sq(r.canon) ? ` (${e.full})` : ''} είναι ${adj} μάρκα.`, from: 'μητρώο μαρκών (ελεγμένο με ' + (e.sources || []).length + ' πηγές)' });
    } catch (_) { /* no registry */ }
  }
  // what is inside: its own subcategories with products (the shop's own names), and — for a category of a kind — the
  // brands of the brand FIELD that ≥2 of its products carry (a title alone is not a brand)
  if (cat) {
    // (a brand's subcategory is said by «από μάρκες όπως …»; the same name twice is said once)
    const kids = [...(S.children.get(cat.id) || [])].map((id) => idx.byId.get(id)).filter((c) => c && !S.brandOf.get(c.id) && (S.byCat.get(c.id) || []).length);
    const seenK = new Set();
    out.children = kids.sort((a, b) => (S.byCat.get(b.id) || []).length - (S.byCat.get(a.id) || []).length)
      .filter((c) => { const k = sq(c.name); if (seenK.has(k)) return false; seenK.add(k); return true; }).slice(0, 6).map((c) => U.collapse(c.name));
  }
  if (!brandKey) {
    const all = [];
    const walk = (id, g) => { if (g > 6) return; for (const p of S.byCat.get(id) || []) all.push(p); for (const k of S.children.get(id) || []) walk(k, g + 1); };
    if (cat) walk(cat.id, 0); else all.push(...prods);
    const seen = new Set(), cnt = new Map();
    let MATB = new Set(), HOUSE = /$^/;
    try { const B = require('./brands'); MATB = B.MATERIALS; HOUSE = B.HOUSE; } catch (_) { /* none */ }
    for (const p of all) {
      if (!p.brand || p.brandSource === 'title' || seen.has(p.id)) continue;
      seen.add(p.id);
      let nm = U.collapse(U.decodeEntities(p.brand)).toUpperCase();
      try { nm = require('./brands').canon(nm).toUpperCase(); } catch (_) { /* as written */ }
      if (HOUSE.test(sq(nm)) || MATB.has(nm)) continue;
      cnt.set(nm, (cnt.get(nm) || 0) + 1);
    }
    out.brandsIn = [...cnt.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([nm]) => nm);
  }
  // the products: the materials their titles write (≥2 products — a fact of the category, not of one product)
  const I = require('./identity');
  let MATS = new Set();
  try { MATS = require('./brands').MATERIALS || new Set(); } catch (_) { MATS = new Set(); }
  const mats = new Map();
  for (const p of prods) {
    // (a word of the product's own brand is no material: HELIKON-TEX is not «TEX»)
    const own = new Set(U.foldKey(String(p.brand || '')).split(/[^A-Z0-9Α-Ω]+/).filter(Boolean));
    const seen = new Set(U.foldKey(String(p.name || '')).split(/[^A-Z0-9Α-Ω]+/).filter((w) => w.length >= 3 && (I.MATERIAL.test(w) || MATS.has(w)) && sq(w) !== brandKey && !own.has(w)));
    for (const w of seen) mats.set(w, (mats.get(w) || 0) + 1);
  }
  out.materials = [...mats.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 4);
  return out;
}
// the words of a sentence, and each two words together (HELIKON-TEX = HELIKON + TEX = the key HELIKONTEX)
function wordSet(t) {
  const w = U.foldKey(t).split(/[^A-Z0-9Α-Ω]+/).filter(Boolean);
  const ws = new Set(w.filter((x) => x.length >= 3));
  for (let i = 0; i + 1 < w.length; i++) ws.add(w[i] + w[i + 1]);
  return ws;
}
const vocabMemo = new WeakMap();
function vocab(idx) {
  if (vocabMemo.has(idx)) return vocabMemo.get(idx);
  const v = [...new Set(idx.cats.flatMap((c) => gwords(c.name)).filter((w) => w.length >= 4 && greek(w)))];
  vocabMemo.set(idx, v);
  return v;
}
function brandDisplay(key, fallback) {
  try { const B = require('./brands'); const r = B.resolve(key); if (r) return r.canon; } catch (_) { /* by the name */ }
  return fallback;
}

const COUNTRY = { GR: 'ελληνική', DE: 'γερμανική', US: 'αμερικανική', USA: 'αμερικανική', IT: 'ιταλική', TW: 'ταϊβανέζικη', CZ: 'τσέχικη', ES: 'ισπανική', SE: 'σουηδική', PL: 'πολωνική', GB: 'βρετανική', UK: 'βρετανική', FR: 'γαλλική', AT: 'αυστριακή', CH: 'ελβετική', FI: 'φινλανδική', NO: 'νορβηγική', DK: 'δανική', JP: 'ιαπωνική', CN: 'κινέζικη', NL: 'ολλανδική', BE: 'βελγική', TR: 'τουρκική', IL: 'ισραηλινή', CA: 'καναδική', AU: 'αυστραλιανή', PT: 'πορτογαλική', SI: 'σλοβενική', HR: 'κροατική', RU: 'ρωσική', KR: 'κορεατική', BG: 'βουλγαρική' };
const accentsMap = () => { try { return require('./catalog').accents(); } catch (_) { return new Map(); } };
const list3 = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' και ' + a[a.length - 1]);

/**
 * A description in the shop's way, from the facts only → { html, text, heading, sources: [{ what, from }], thin }.
 * thin: too few facts for a real paragraph (only the heading and the products) — said, not padded.
 */
function compose(F, st) {
  const A = accentsMap();
  const kindT = F.kind ? F.kind.split('/').map((x) => U.titleCase(U.collapse(x), A)).join('/') : '';
  const heading = U.collapse([kindT, F.brand].filter(Boolean).join(' ')) || F.name;
  const sources = [];
  const end = (t) => (/[.!;…]$/.test(t) ? t : t + '.');
  // (10/12) as long as the shop's own descriptions (their median), never a wall of text: the facts in order of worth
  const budget = Math.max(320, Math.min(900, Math.round(((st && st.medianLen) || 350) * 1.6)));
  let used = 0;
  const take = (list, max, what, from) => {
    const out = [];
    for (const x of list || []) {
      if (out.length >= max) break;
      const t = end(x.text);
      if (out.length && used + t.length > budget) break;
      if (out.some((y) => y === t)) continue;
      out.push(t); used += t.length;
      sources.push({ what, from: from(x) });
    }
    return out;
  };
  // the brand's own words first (its site, in Greek), then the country (only when its words do not say one) and the shop's own
  const about = F.brandAbout && F.brandAbout.text ? [{ text: F.brandAbout.text, from: F.brandAbout.from }] : [];
  const pA = about.length ? take(about, 1, 'Η μάρκα', (x) => x.from) : [];
  const saysCountry = pA.length && /(ελληνικ|γερμανικ|αμερικ|ιταλικ|ταϊβαν|τσεχικ|ισπανικ|σουηδικ|πολωνικ|βρετανικ|γαλλικ|αυστριακ|ελβετικ|φινλανδ|νορβηγ|δανικ|ιαπων|ολλανδ|βελγικ|τουρκικ|ισραηλ|καναδ|αυστραλ|πορτογαλ|σλοβεν|κροατ|κορεατ|βουλγαρ)/i.test(pA[0]);
  const p1 = (saysCountry ? [] : take(F.brandFacts, 1, 'Χώρα της μάρκας', (x) => x.from)).concat(pA, take(F.brandSays, pA.length ? 1 : 2, 'Πρόταση για τη μάρκα', (x) => 'δική σας περιγραφή: ' + x.from));
  const p2 = take(F.kindSays, 2, 'Πρόταση για το είδος', (x) => 'δική σας περιγραφή: ' + x.from);
  const p3 = [];
  // a category's name inside a sentence: the Greek words in lower case with their accents, the Latin ones (brands) as they are
  const inSentence = (x) => U.collapse(x).split(' ').map((w) => (/[\u0370-\u03ff]/.test(w) ? U.titleCase(w, A).toLocaleLowerCase('el-GR') : w)).join(' ');
  // (14/12 «δεν θέλω να λέει "διάλεξε ανάμεσα στα μοντέλα των…" … ούτε κάτι παρόμοιο, καθόλου: μπορεί να προσθέσω μια μάρκα
  //  και να μην το θυμηθώ») a category's text NEVER lists the brands inside it — it would go stale with the next brand.
  //  What is in it is said by its own subcategories only.
  const kids = (F.children || []).map(inSentence);
  if (kids.length) {
    p3.push(`Εδώ θα βρείτε ${list3(kids)}.`);
    sources.push({ what: 'Τι περιέχει', from: 'οι υποκατηγορίες της, με προϊόντα' });
  }
  if ((F.materials || []).length) { p3.push(`Διαθέσιμα σε ${list3(F.materials)}, ανάλογα με το μοντέλο.`); sources.push({ what: 'Υλικά', from: 'οι τίτλοι ≥2 προϊόντων της κατηγορίας' }); }
  const own = p1.length + p2.length;
  const thin = !own && !p3.length;
  // (nothing the shop has said and nothing in it to name: one plain sentence, true of any category — never a claim)
  if (thin) p3.push(`Δείτε όλα τα διαθέσιμα μοντέλα της κατηγορίας «${heading}».`);
  if (F.logo) sources.push({ what: 'Λογότυπο', from: 'το ίδιο με την ' + F.logoFrom });
  const center = !st || st.center >= 50;
  const al = center ? ' style="text-align: center"' : '';
  const paras = [p1.concat(p2).join(' '), p3.join(' ')].filter(Boolean);
  const html = [
    F.logo && (!st || st.logo >= 30) ? `<h2${al}><img src="${esc(F.logo)}" alt="${esc(F.brand || F.name)}" /></h2>` : '',
    `<h2${al}>${esc(heading)}</h2>`,
    ...paras.map((t) => `<p${al}>${esc(t)}</p>`),
  ].filter(Boolean).join('\n');
  const text = [heading].concat(paras).join('\n');
  // quality: how much of it is the shop's own words (shown next to the text: «καλό» / «μέτριο» / «λίγα στοιχεία»)
  const quality = thin ? 'thin' : own >= 2 || (own >= 1 && p3.length) ? 'good' : 'fair';
  return { html, text, heading, sources, thin, quality };
}

function read() { try { return require('./store').read(STORE, null) || {}; } catch (_) { return {}; } }
// the old texts' lists of brands (before 14/12)
const STALE_BRANDS = /(Διαλέξτε ανάμεσα (σε|στα) μοντέλα|από μάρκες όπως|Μάρκες που θα συναντήσετε)/;

/**
 * The categories that wait for a description (with products, no description of their own) and the new ones the
 * products wait for → [{ key, site, id, path, n, draft, state, acts }]. state: draft | approved | done.
 */
const listMemo = new Map();
const verOf = (site) => { try { const st = require('./store'); return [require('./catalog').bothVer(), st.ver(STORE), st.ver('fixes-manual'), st.ver('brands'), st.ver('brand-about'), st.ver('brand-checks'), site].join('|'); } catch (_) { return ''; } };
function list(site, o) {
  const opt = o || {};
  const v = verOf(site) + '|' + (opt.withNew !== false);
  const hit = listMemo.get(site + (opt.withNew !== false));
  if (v && hit && hit.v === v) return hit.r;
  const r = require('./bg').drainSync(listGen(site, opt));
  if (v) listMemo.set(site + (opt.withNew !== false), { v, r });
  return r;
}
/** (23/12) The same for a screen: made in short slices, so nobody else waits (hundreds of categories: seconds). */
const making = new Map();
function listSoon(site) {
  const k = site + 'true', v = verOf(site) + '|true', hit = listMemo.get(k);
  if (hit && hit.v === v) return Promise.resolve(hit.r);
  const on = making.get(k);
  if (on && on.v === v) return on.p;
  const p = require('./bg').drainNow(listGen(site, {})).then((r) => { if (verOf(site) + '|true' === v) listMemo.set(k, { v, r }); return r; }).finally(() => { if ((making.get(k) || {}).p === p) making.delete(k); });
  making.set(k, { v, p });
  return p;
}
function* listGen(site, o) {
  const opt = o || {};
  const CS = require('./catstructure');
  const S = CS.structure(site);
  const idx = S.idx;
  const st = style(site);
  const saved = read();
  const out = [];
  const add = (target, path, n) => {
    const key = keyOf(site, path);
    let rec = saved[key];
    if (rec && rec.status === 'done') return;
    // (14/12) an approved text — not pasted yet — that still lists the brands inside it («Διαλέξτε ανάμεσα σε μοντέλα των…»,
    //  «από μάρκες όπως…») is shown again as a draft, with the new text: the person approved the program's words, not a list
    const stale = rec && rec.status === 'approved' && STALE_BRANDS.test(stripHtml(rec.html));
    if (stale) rec = null;
    let F;
    try { F = facts(site, target, null, { S }); } catch (e) { F = null; }
    if (!F) return;
    const d = compose(F, st);
    const html = rec && rec.html ? rec.html : d.html;
    const edit = target.id ? require('./catmerge').editUrl(site, target.id) : '';
    // (a brand category whose brand has an own site but no words of it yet: read them now)
    const aboutAct = F.brandKey && !F.brandAbout && F.aboutSite ? { do: 'brandabout', name: F.brand || F.name, label: 'Γράψε για τη μάρκα από το επίσημο site', ghost: true, note: F.aboutSite.host } : null;
    const acts = rec && rec.status === 'approved'
      ? [{ do: 'copy', text: html, label: 'Αντιγραφή HTML', primary: true, done: 'Αντιγράφηκε: επικόλλησέ το στην «Περιγραφή» της κατηγορίας (καρτέλα «Κείμενο»).' },
        edit ? { do: 'link', url: edit, label: 'Άνοιξε την κατηγορία στο WooCommerce' } : null,
        { do: 'catdesc', key, verdict: 'done', label: 'Έγινε, την πέρασα', ghost: true },
        { do: 'catdesc', key, verdict: 'undo', label: 'Αναίρεση', ghost: true }]
      : [{ do: 'catdesc', key, verdict: 'approve', html, label: 'Έγκριση κειμένου', primary: !d.thin, site, id: target.id || 0, path },
        { do: 'catdesc-edit', key, html, label: 'Αλλαγή κειμένου', site, id: target.id || 0, path }, aboutAct];
    out.push({ key, site, id: target.id || 0, path, n, isNew: !target.id, kind: F.kind, brand: F.brand, heading: d.heading, html, text: stripHtml(html), sources: d.sources, thin: d.thin, quality: d.quality, state: rec ? rec.status : 'draft', stale: !!stale, about: F.brandAbout ? 'yes' : F.brandKey ? (F.aboutSite ? 'site' : 'nosite') : '', by: rec ? rec.by : '', at: rec ? rec.at : '', acts: acts.filter(Boolean) });
  };
  for (const c of idx.cats) {
    if (S.isDefault(c.id) || stripHtml(c.desc).length >= 20) continue;
    const n = (S.byCat.get(c.id) || []).length;
    if (!n) continue;
    add({ id: c.id }, idx.pathOf(c.id).join(' › '), n);
    yield;
  }
  if (opt.withNew !== false) {
    let nc = [];
    try { nc = CS.newCategories(site).filter((x) => !(x.certainty && x.certainty.provisional)); } catch (_) { nc = []; }
    yield;
    for (const x of nc.slice(0, 40)) { yield; add({ parentId: x.parentId, name: String(x.name || '').replace(/\s*\(όνομα για απόφαση\)\s*$/, ''), products: x.products || [] }, x.path, (x.products || []).length); }
  }
  const order = { approved: 0, draft: 1 };
  const qo = { good: 0, fair: 1, thin: 2 };
  return { site, style: st, items: out.sort((a, b) => (order[a.state] - order[b.state]) || ((qo[a.quality] || 0) - (qo[b.quality] || 0)) || (b.n - a.n)) };
}

/** The person's answer: approve (with their text) · done (pasted in WooCommerce) · undo (back to a draft). */
function decide(b, by) {
  const key = String(b && b.key || '').slice(0, 300);
  if (!/^(sf|st):/.test(key)) throw new Error('Άγνωστη κατηγορία.');
  const verdict = String(b.verdict || '');
  const store = require('./store');
  const cur = Object.assign({}, read());
  const rec = cur[key] || {};
  if (verdict === 'approve') {
    const html = require('./extract').cleanHtml(String(b.html || ''));
    if (stripHtml(html).length < 10) throw new Error('Πολύ μικρό κείμενο.');
    cur[key] = { status: 'approved', html, site: key.slice(0, 2), id: Number(b.id) || 0, path: String(b.path || rec.path || '').slice(0, 300), by: String(by || '').slice(0, 60), at: U.nowIso() };
  } else if (verdict === 'done') {
    if (rec.status !== 'approved') throw new Error('Πρώτα έγκριση του κειμένου.');
    cur[key] = Object.assign({}, rec, { status: 'done', doneBy: String(by || '').slice(0, 60), doneAt: U.nowIso() });
  } else if (verdict === 'undo') {
    delete cur[key];
  } else throw new Error('Άγνωστη απάντηση.');
  store.write(STORE, cur);
  return { key, verdict, status: cur[key] ? cur[key].status : 'draft' };
}

/** For the Κέντρο εργασιών: how many wait for a text, how many are approved and wait to be pasted. */
function summary(site) {
  // (cheap: the categories with products and no description, and the approved texts — the drafts are written when looked at)
  try {
    const CS = require('./catstructure');
    const S = CS.structure(site);
    const saved = read();
    let todo = 0;
    for (const c of S.idx.cats) {
      if (S.isDefault(c.id) || stripHtml(c.desc).length >= 20 || !(S.byCat.get(c.id) || []).length) continue;
      const rec = saved[keyOf(site, S.idx.pathOf(c.id).join(' › '))];
      if (!rec) todo++;
    }
    const approved = Object.entries(saved).filter(([k, r]) => k.startsWith(site + ':') && r.status === 'approved').length;
    return { site, todo, approved };
  } catch (e) { return { site, todo: 0, approved: 0, error: e.message }; }
}

module.exports = { listSoon, style, facts, compose, list, decide, summary, parse, keyOf, COUNTRY, STALE_BRANDS };
