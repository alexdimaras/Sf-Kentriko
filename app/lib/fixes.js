'use strict';
// Ready fixes, waiting for a yes. Whatever is missing or wrong, the program fills it in by itself HERE, in the
// program (never on the sites): each change says what, why, from where, and how sure it is.
//   high   — mechanical rules or a sure source (same EAN / code at the supplier, our own other site)
//   medium — probably right (match by name, spelling, type word, category): worth a look
// Nothing is guessed: no source → no proposal. Approved changes become ONE WooCommerce update file per site,
// with the product ID and only the changed columns.
//
// Sources of content, in order of trust: the same product on our other site, the supplier's price list / feed
// (code, EAN, description, photos), the supplier's product page (read politely, kept for 30 days), a page the
// user gives. Competitors' texts are never copied (their work, and duplicate content hurts SEO).
const crypto = require('crypto');
const store = require('./store');
const settings = require('./settings');
const U = require('./util');

const KEY = 'fixes';            // decisions: changeId -> { status, hash, at, by, edited }
const CACHE = 'enrich-cache';   // what was found for each product + the supplier pages read (re-readable: not in backups)
const PAGE_DAYS = 30;

const FIELD = {
  name: 'Τίτλος', desc: 'Περιγραφή', short: 'Σύντομη περιγραφή', images: 'Φωτογραφίες', brand: 'Μάρκα', gtin: 'EAN / GTIN',
  price: 'Τιμή', cats: 'Κατηγορία', published: 'Δημοσίευση', gla: 'Google Shopping', sku: 'Κωδικός (SKU)', varsku: 'Κωδικοί μεγεθών / χρωμάτων',
  tags: 'Λέξεις αναζήτησης', featured: 'Προβεβλημένο',
};
const GROUP = { name: 'titles', desc: 'content', short: 'content', images: 'content', brand: 'content', gtin: 'content', price: 'prices', cats: 'cats', published: 'ads', gla: 'ads', sku: 'codes', varsku: 'codes', tags: 'promo', featured: 'promo' };
const GROUPS = { codes: 'Κωδικοί (SKU)', content: 'Περιεχόμενο', titles: 'Τίτλοι', prices: 'Τιμές', cats: 'Κατηγορίες', ads: 'Διαφημίσεις', promo: 'Προβολή στο site' };

/** Meta description for Google: the text after the title heading, cut at ~155 characters on a word. */
function metaOf(html) { return require('./wooexport').metaDescription(String(html || '').replace(/^\s*<(h[1-6]|p)>(?:<strong>)?[^<]*(?:<\/strong>)?<\/\1>/i, ''), ''); }
const hashOf = (v) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 12);
const stripText = (html) => { const h = String(html || ''); return h ? U.collapse(U.stripTags(h)) : ''; };
/** Share of Greek letters among all letters (0..1): below ~0.3 the text is in English (or another language). */
function greekShare(text) {
  const t = String(text || '');
  let gr = 0, all = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if ((c >= 0x370 && c <= 0x3ff) || (c >= 0x1f00 && c <= 0x1fff)) { gr++; all++; } else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0xc0 && c <= 0xff)) all++;
  }
  return all ? gr / all : 1;
}
/** GTIN-8/12/13/14 with a correct check digit. */
// what an EAN proposal rests on (asked 29/11 «κατηγοριοποίηση το τι είναι EAN»): the supplier · 3+ shops · 2 shops ·
// 2 shops but our title names no colour (each colour has its own EAN) · one shop only (never «sure»)
const EAN_PROOF = { supplier: 'Από τον αντιπρόσωπο', shops3: '3+ καταστήματα συμφωνούν', shops2: '2 καταστήματα συμφωνούν', weak: '2+ καταστήματα, χωρίς χρώμα στον τίτλο', one: 'Ένα κατάστημα μόνο' };
function eanProof(srcs, weak) {
  if ((srcs || []).some((x) => x.kind === 'supplier')) return 'supplier';
  // (1/12 audit) independent SHOPS (util.shopOf through srcKey), not the first word of a label
  const n = new Set((srcs || []).map((x) => srcKey(x))).size;
  return n >= 2 && weak ? 'weak' : n >= 3 ? 'shops3' : n >= 2 ? 'shops2' : 'one';
}
// the first digits of an EAN say WHERE the code was registered (GS1), not where the product was made
const GS1 = [[0, 19, 'ΗΠΑ / Καναδάς'], [20, 29, 'εσωτερικός κωδικός καταστήματος'], [30, 37, 'Γαλλία'], [380, 380, 'Βουλγαρία'], [383, 383, 'Σλοβενία'], [385, 385, 'Κροατία'], [400, 440, 'Γερμανία'], [450, 459, 'Ιαπωνία'], [460, 469, 'Ρωσία'], [471, 471, 'Ταϊβάν'], [489, 489, 'Χονγκ Κονγκ'], [490, 499, 'Ιαπωνία'], [500, 509, 'Ηνωμένο Βασίλειο'], [520, 521, 'Ελλάδα'], [529, 529, 'Κύπρος'], [535, 535, 'Μάλτα'], [539, 539, 'Ιρλανδία'], [540, 549, 'Βέλγιο / Λουξεμβούργο'], [560, 560, 'Πορτογαλία'], [570, 579, 'Δανία'], [590, 590, 'Πολωνία'], [594, 594, 'Ρουμανία'], [599, 599, 'Ουγγαρία'], [640, 649, 'Φινλανδία'], [690, 699, 'Κίνα'], [700, 709, 'Νορβηγία'], [729, 729, 'Ισραήλ'], [730, 739, 'Σουηδία'], [750, 750, 'Μεξικό'], [760, 769, 'Ελβετία'], [779, 779, 'Αργεντινή'], [789, 790, 'Βραζιλία'], [800, 839, 'Ιταλία'], [840, 849, 'Ισπανία'], [858, 858, 'Σλοβακία'], [859, 859, 'Τσεχία'], [869, 869, 'Τουρκία'], [870, 879, 'Ολλανδία'], [880, 880, 'Νότια Κορέα'], [885, 885, 'Ταϊλάνδη'], [888, 888, 'Σιγκαπούρη'], [890, 890, 'Ινδία'], [893, 893, 'Βιετνάμ'], [899, 899, 'Ινδονησία'], [900, 919, 'Αυστρία'], [930, 939, 'Αυστραλία'], [940, 949, 'Νέα Ζηλανδία'], [977, 977, 'περιοδικό (ISSN)'], [978, 979, 'βιβλίο (ISBN)']];
function gs1Of(g0) {
  const g = String(g0 || '').replace(/\D/g, '');
  if (g.length === 8) return 'EAN-8 (μικρός κωδικός)';
  const d = g.length === 12 ? '0' + g : g.length === 14 ? g.slice(1) : g;
  if (d.length !== 13) return '';
  const p3 = Number(d.slice(0, 3));
  for (const [a, b, c] of GS1) { const lo = a < 100 && b < 100 ? a * 10 : a, hi = a < 100 && b < 100 ? b * 10 + 9 : b; if (p3 >= lo && p3 <= hi) return 'Καταχωρημένο: ' + c; }
  return '';
}
function validGtin(s) {
  const g = String(s || '').replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(g.length) || /^0+$/.test(g)) return '';
  let sum = 0;
  for (let i = 0; i < g.length - 1; i++) sum += Number(g[g.length - 2 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(g[g.length - 1]) ? g : '';
}

function decisions() { return store.read(KEY, null) || {}; }
function cache() { const c = store.read(CACHE, null) || {}; c.products = c.products || {}; c.pages = c.pages || {}; return c; }

// ---------- what a product needs ----------
// What the description is like, worked out once per text (the description is kept compressed: opening it for
// every product at every pass would be slow). Kept on the product, not saved.
const NEED = new WeakMap(); // beside the products, not on them (an extra field on each product changes its shape: 1 KB each)
function textInfo(p) {
  // still about the same texts? (the texts themselves are compared, never copied: a copy of every compressed
  // description as a "key" cost 35 MB)
  const c = NEED.get(p);
  if (c && c.dz === p.descZ && c.sz === p.shortZ && c.name === p.name) return c;
  // products packed by this version carry the facts of their description; older ones are opened once
  let desc, gr;
  if (p.descHead !== undefined && p.descGr !== undefined) { desc = { length: p.descLen || 0, head: p.descHead }; gr = p.descGr; }
  else { const t = stripText(p.desc); desc = { length: t.length, head: t.slice(0, 200) }; gr = greekShare(t); }
  let onlyTitle = false;
  if (desc.length && desc.length <= p.name.length + 40) {
    const title = U.foldKey(p.name), fd = U.foldKey(desc.head);
    onlyTitle = fd.replace(/[^A-Z0-9Α-Ω ]/g, '').trim().length <= title.length + 12 && fd.includes(title.slice(0, Math.min(20, title.length)));
  }
  const info = { dz: p.descZ, sz: p.shortZ, name: p.name, len: desc.length, onlyTitle, english: desc.length >= 80 && gr < 0.3, greek: desc.length ? gr : 0, short: p.shortLen !== undefined ? p.shortLen > 0 : !!stripText(p.short) };
  NEED.set(p, info);
  return info;
}
function contentNeeds(p, s) {
  const ti = textInfo(p);
  const desc = { length: ti.len };
  // a "description" that is only the title again (checked only for short texts: it is cheap that way)
  const onlyTitle = ti.onlyTitle, english = ti.english;
  return {
    desc: !desc.length || desc.length < Math.max(300, s.descMinChars || 150) || onlyTitle || english,
    descWhy: !desc.length ? 'Δεν έχει περιγραφή' : onlyTitle ? 'Η περιγραφή επαναλαμβάνει μόνο τον τίτλο' : english ? 'Η περιγραφή είναι στα αγγλικά' : `Πολύ μικρή περιγραφή (${desc.length} χαρακτήρες)`,
    english, hasOwn: desc.length >= 40 && !onlyTitle && !english,
    short: !ti.short,
    images: (p.images || []).length < ((s.webResearch || {}).minImages || 3), // too few photos, not only none
    brand: !p.brand,
  };
}

// ---------- what must never reach our site from a supplier's text ----------
// Paragraphs / list items with the supplier's contacts, links, prices, "our shop", wholesale / B2B words
// are dropped (they are true for the supplier, wrong on our site).
// (checked without accents, in small letters: ΑΝΤΙΠΡΟΣΩΠΟΣ = αντιπρόσωπος = αντιπροσωπος)
const RISKY = /@|https?:\/\/|www\.|(?:\+?30\s?)?(?:^|\D)(?:2\d{9}|69\d{8})(?:\D|$)|\d{3}[\s.-]\d{3}[\s.-]\d{4}|τηλ[.:ε]|τηλεφων|επικοινων|χονδρικ|b2b|αντιπροσωπ|αποκλειστικ|e-?mail|καταστηματα μας|καταστημα μας|(?:^|[^α-ωa-z])τιμη(?:[^α-ωa-z]|$)|€|(?:^|[^a-z])eur(?:[^a-z]|$)|δωρεαν μεταφορικ|αποστολη σε|παραδοση σε|cookie|καλαθι|add to cart|in stock|σε αποθεμα|διαθεσιμοτητα|ημερες παραδοσης/;
const LEGAL = /\b(AE|EPE|IKE|OE|EE|LTD|GMBH|SA|SRL|INC|CO|ΑΕ|ΕΠΕ|ΙΚΕ|ΟΕ|ΕΕ)\b\.?/g;
const risky = (t) => RISKY.test(U.stripTonos(String(t || '')).toLowerCase());
function scrub(html, supName) {
  const name = U.foldKey(supName || '').replace(LEGAL, ' ').replace(/[^A-Z0-9Α-Ω ]/g, ' ').replace(/\s+/g, ' ').trim();
  const bad = (inner) => { const t = U.stripTags(inner); return risky(t) || (name.length >= 4 && (' ' + U.foldKey(t).replace(/[^A-Z0-9Α-Ω ]/g, ' ').replace(/\s+/g, ' ') + ' ').includes(' ' + name + ' ')); };
  let out = String(html || '').replace(/<(p|li|h[2-5]|blockquote)>([\s\S]*?)<\/\1>/g, (m, tag, inner) => (bad(inner) ? '' : m));
  out = out.replace(/<(ul|ol)>\s*<\/\1>/g, '').replace(/<table>[\s\S]*?<\/table>/g, (m) => (bad(m) ? '' : m));
  return out.trim();
}

// ---------- the description, in the shop's style ----------
// <h2>Title in Title Case</h2> + what the shop already wrote (kept) + the supplier's official text
// + a list: manufacturer, code, specs, features + the shop's footer (Settings → New products).
/**
 * (14/12 #4 / #13.4–5) What the OLD description states that matters — specs, materials, dimensions, weight, the contents
 * of the package, a «Χαρακτηριστικά» list (lib/identity.specsOf, the same reading as «Κατανόηση») — and is not in the
 * new text: written again below it. Only from the old text itself (a source): nothing is made up. → ['Κλειδί: τιμή', …]
 */
function lostFacts(oldHtml, newHtml) {
  const I = require('./identity');
  if (!String(oldHtml || '').trim()) return [];
  const { specs, features } = I.specsOf({ desc: oldHtml, attrs: [] });
  const have = ' ' + U.foldKey(stripText(newHtml)).replace(/[^A-Z0-9Α-Ω]+/g, ' ') + ' ';
  const inNew = (v) => { const k = U.foldKey(v).replace(/[^A-Z0-9Α-Ω]+/g, ' ').trim(); return !k || have.includes(' ' + k + ' '); };
  const out = [];
  for (const sp of specs) if (!['brandk', 'code', 'model', 'colour', 'size'].includes(sp.key) && !inNew(sp.value) && !risky(sp.label + ' ' + sp.value)) out.push(`${sp.label}: ${sp.value}`);
  for (const f of features) if (!inNew(f) && !risky(f)) out.push(f);
  return [...new Set(out)].slice(0, 20);
}
function buildDesc(p, data, own, fixedName, prior) {
  const catalog = require('./catalog');
  const s = settings.all();
  const extract = require('./extract');
  const title = U.titleCase(fixedName || p.name, catalog.accents());
  const tag = ['h2', 'h3', 'p'].includes(s.newProduct.titleTag) ? s.newProduct.titleTag : 'h2';
  let html = tag === 'p' ? `<p><strong>${U.escapeHtml(title)}</strong></p>` : `<${tag}>${U.escapeHtml(title)}</${tag}>`;
  const ownHtml = own ? extract.cleanHtml(p.desc).replace(/^<h\d>[^<]*<\/h\d>/, '') : '';
  const ownText = U.foldKey(stripText(ownHtml));
  if (ownHtml) html += ownHtml;
  let official = data.descHtml ? scrub(extract.cleanHtml(data.descHtml), data.supplier) : '';
  if (official && ownText && ownText.length > 60 && U.foldKey(stripText(official)).includes(ownText.slice(0, 60))) official = ''; // already there
  if (official) html += official;
  const have = U.foldKey(stripText(html));
  const li = [];
  const brand = p.brand || data.brand;
  if (brand && !/ΚΑΤΑΣΚΕΥΑΣΤΗΣ|MANUFACTURER|BRAND/.test(have)) li.push(`Κατασκευαστής: ${U.escapeHtml(brand)}`);
  if (p.sku && !have.includes(U.foldKey(p.sku))) li.push(`Κωδικός: ${U.escapeHtml(p.sku)}`);
  for (const sp of (data.specs || []).slice(0, 15)) if (!have.includes(U.foldKey(sp.v)) && !risky(sp.k + ' ' + sp.v)) li.push(`${U.escapeHtml(sp.k)}: ${U.escapeHtml(sp.v)}`);
  for (const f of (data.features || []).slice(0, 12)) if (!have.includes(U.foldKey(f).slice(0, 40)) && !risky(f)) li.push(U.escapeHtml(f));
  // (14/12 #4) nothing important of the old description is lost: what it stated and the new one does not, below
  if (prior !== undefined) for (const x of lostFacts(prior, html + li.join(' '))) li.push(U.escapeHtml(x));
  if (li.length) html += `<ul>${li.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  if (s.newProduct.footer && !have.includes(U.foldKey(s.newProduct.footer).slice(0, 30))) html += `<p>${U.escapeHtml(s.newProduct.footer)}</p>`;
  return html;
}
/** The heading the description starts with (<h1-6> or <p><strong>) → { text, before, after } (the html around its text), or null. */
/**
 * (2/12) Do the heading of the description and the title say the SAME product? The words with Latin letters or digits
 * (brand, model, version, variant: LOW / MID, V2, 20L) must be the same; Greek words (the kind) may differ. → null when
 * they agree, else { onlyHeading, onlyTitle, typos: [[title word, heading word]] } (a misspelling: same letters / one apart)
 */
function headingClash(heading, title) {
  const words = (t) => [...new Set(U.capsTitle(U.stripTonos(U.collapse(String(t || '')))).split(/[\s,()/]+/).map((w) => w.replace(/[^A-Z0-9.\-]/g, '')).filter((w) => w && /[A-Z0-9]/.test(w)))];
  const a = words(heading), b = words(title);
  const onlyHeading = a.filter((w) => !b.includes(w)), onlyTitle = b.filter((w) => !a.includes(w));
  // a generic heading (no brand / model words: «Χαρακτηριστικά») is not about the product: nothing to compare — and it
  // is not replaced by a rule either; a heading that only says LESS than the title (a subset) follows it safely
  if (!a.length) return { generic: true, onlyHeading: [], onlyTitle: [], typos: [] };
  if (!onlyHeading.length) return null;
  const near = (x, y) => {
    if (x.length !== y.length || x.length < 4) return false;
    if ([...x].sort().join('') === [...y].sort().join('')) return true; // letters swapped (ATHELTIC / ATHLETIC)
    let d = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) d++; return d === 1;
  };
  const typos = [];
  for (const t of onlyTitle) { const h = onlyHeading.find((x) => near(t, x)); if (h) typos.push([t, h]); }
  return { onlyHeading, onlyTitle, typos };
}
// (14/12 owner «δεν το κατάλαβα, είναι ακριβώς ίδια λέξη»: «… Chigan Hammer:» → «… Chigan Hammer») the heading and the
//  title compared by their letters and numbers only: a change of a colon, comma or brackets alone is not a proposal
const headKey = (s) => U.foldKey(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/**
 * (15/12) The accents for a heading: the product's own text first (its description says «Ημιαυτόματη»), then the
 * shop's map (catalog.accents). → { get(KEY) }
 */
function ownAccents(html) {
  const base = require('./catalog').accents();
  const own = U.accentMapFrom(U.learnAccents(U.stripTags(String(html || '')).slice(0, 6000)), []);
  return { get: (k) => own.get(k) || base.get(k) };
}
// (Greek words of two syllables or more need an accent; ΓΙΑ / ΜΙΑ are one syllable)
const ONE_SYLLABLE = new Set(['ΓΙΑ', 'ΜΙΑ', 'ΠΙΑ', 'ΠΙΟ', 'ΔΥΟ']);
/** The Greek words of a text (mixed case) that have lost their accent: [word] */
function lostAccents(t) {
  const out = [];
  for (const w of String(t || '').match(/[\u0370-\u03ff]{2,}/g) || []) {
    if (/[ΆΈΉΊΌΎΏάέήίόύώΐΰ]/.test(w) || /^[\u0391-\u03a9]+$/.test(w) || ONE_SYLLABLE.has(U.greekUpper(w))) continue; // (all capitals: a code / an abbreviation, kept as it is)
    const v = w.toLocaleLowerCase('el-GR').replace(/αι|ει|οι|ου|αυ|ευ/g, 'α').match(/[αεηιουωϊϋ]/g) || [];
    if (v.length >= 2) out.push(w);
  }
  return out;
}
/** (15/12) The description without the hidden code of an AI answer and its citation links → cleandesc result | null. */
function cleanOf(html, C) {
  if (!html || !/data-|<!--|class=|<a\b|mso-/i.test(html)) return null;
  if (!C.cleanOpt) {
    const own = new Set(), comp = new Set();
    try { for (const k of ['sf', 'st']) { const h = U.hostOf((C.s.sites[k] || {}).url || ''); if (h) own.add(U.siteOf(h)); } } catch (_) { /* none */ }
    try { const ch = require('./codefind').contextHosts(); for (const h of ch.supplierHosts) own.add(U.siteOf(h)); for (const h of ch.compHosts) comp.add(U.siteOf(h)); } catch (_) { /* none */ }
    const off = require('./officialsite');
    C.cleanOpt = { keepSites: own, compSites: comp, isOfficial: (h) => !!off.officialBrandOf(h) };
  }
  const r = require('./cleandesc').clean(html, C.cleanOpt);
  return r.changed ? r : null;
}
function descHeading(html0) {
  const html = String(html0 || '');
  const m = html.match(/^(\s*<(h[1-6])\b[^>]*>\s*)([^<]{2,200}?)(\s*<\/\2>)/i) || html.match(/^(\s*<p\b[^>]*>\s*<strong>\s*)([^<]{2,200}?)(\s*<\/strong>\s*<\/p>)/i);
  if (!m) return null;
  const parts = m.length === 5 ? [m[1], m[3], m[4]] : [m[1], m[2], m[3]];
  const text = U.collapse(U.decodeEntities(parts[1]));
  if (!text) return null;
  return { text, before: parts[0], after: parts[2] + html.slice(m[0].length) };
}
/** Short description: the 3–6 facts a customer looks for next to the price. */
function buildShort(p, data, sizes) {
  const facts = [];
  for (const f of (data.features || []).filter((x) => x.length <= 90 && !risky(x)).slice(0, 3)) facts.push(U.escapeHtml(f));
  if (!facts.length) for (const sp of (data.specs || []).filter((x) => !risky(x.k + ' ' + x.v)).slice(0, 3)) facts.push(`${U.escapeHtml(sp.k)}: ${U.escapeHtml(sp.v)}`);
  if (sizes.length) facts.push(`Μεγέθη: ${U.escapeHtml(sizes.join(', '))}`);
  if (!facts.length) return ''; // only brand and code: not worth a box
  const brand = p.brand || data.brand;
  // (no product code here: this text stands right under the title — the code has its own field and its line in the description)
  const pts = (brand ? [`Κατασκευαστής: ${U.escapeHtml(brand)}`] : []).concat(facts);
  return `<ul>${pts.map((x) => `<li>${x}</li>`).join('')}</ul>`;
}
function sizesOf(site, p) {
  if (p.type !== 'variable') return [];
  const catalog = require('./catalog');
  const out = [];
  for (const v of catalog.load(site).products) {
    if (v.type !== 'variation' || v.parent !== p.id) continue;
    const m = String(v.varLabel || '').match(/(?:μέγεθος|μεγεθος|νούμερο|νουμερο|size)[^:]*:\s*([^,]+)/i);
    if (m && !out.includes(m[1].trim())) out.push(m[1].trim());
  }
  return out.slice(0, 20);
}
/**
 * The shops that sell the SAME product (from the price research): only offers proven by the same code or EAN, or
 * confirmed by a person — never a match by words alone. → [{ shop, url, brand, ean, img, proof }]
 */
function witnessesFor(C, site, pid) {
  if (!C.market) return [];
  let e = C.market[site + ':' + pid];
  if (!e && site === 'st') { const sfId = C.L.stToSf.get(pid); if (sfId != null) e = C.market['sf:' + sfId]; }
  if (!e || !Array.isArray(e.competitors)) return [];
  const out = [];
  for (const c of e.competitors) {
    if (c.ignored || c.manual || c.web || c.match !== 'exact') continue; // (the internet's are counted on their own: webHits)
    let proof = c.confirmed ? 'το επιβεβαίωσες εσύ' : c.how === 'ean' ? 'ίδιο EAN' : c.how === 'sku' ? 'ίδιος κωδικός' : '';
    // matched by the words of the title (brand + model): good enough for a code or a photo to look at, never for sure
    const byWords = !proof && (c.ev || []).includes('ίδια μάρκα') && (c.ev || []).some((x) => /^λέξεις μοντέλου/.test(x));
    if (byWords) proof = 'ίδια μάρκα και μοντέλο';
    if (!proof) continue;
    // «exact»: the whole code, the EAN, or a person's yes — not only the base of a code (that one is shared by every
    // colour and size of a model: good enough for the brand, never for an EAN or a photo)
    const ev = c.ev || [];
    const exact = !!c.confirmed || c.how === 'ean' || ev.includes('ίδιος κωδικός');
    out.push({ multi: !!c.variant, shop: c.shop, url: c.url, brand: c.brand || '', ean: c.ean || '', img: c.img || '', proof: exact || c.how !== 'sku' || byWords ? proof : 'ίδιος κωδικός μοντέλου', exact: exact && !byWords, byWords, name: c.name || '', code: c.mpn || c.sku || '' });
  }
  return out;
}
/** A brand as the shop writes it: one of its known brands when the names agree («511 TACTICAL SERIES» → «5.11 TACTICAL»). */
function brandName(raw, known) {
  // (30/11) the registry's canonical name for an alias / misspelling (a maker or distributor is never taken as the brand)
  const R = require('./brands');
  const r0 = R.resolve(raw);
  if (r0 && ['manufacturer', 'distributor'].includes(r0.rel)) return null;
  // (31/12) the NAME of the shop read as a brand («OYK SHOP | ΣΤΡΑΤΙΩΤΙΚΑ ΕΙΔΗ» for a tourniquet): never a brand
  if (!r0 && /[|]|\b(?:E-?SHOP|SHOP|STORE)\b|\.(?:GR|COM|EU|NET)\b|ΣΤΡΑΤΙΩΤΙΚΑ|ΚΑΤΑΣΤΗΜΑ|(?:^| )ΕΙΔΗ(?: |$)/.test(U.greekUpper(U.decodeEntities(String(raw || ''))))) return null;
  const t = r0 ? r0.canon : U.collapse(U.decodeEntities(String(raw || '')));
  const k = U.foldKey(t).replace(/[^A-Z0-9Α-Ω]/g, '');
  if (k.length < 2 || /^(BRAND|NOBRAND|ΧΩΡΙΣ|GENERIC|OEM|ΔΙΑΦΟΡΑ)$/.test(k)) return null;
  let best = null;
  for (const [fk, name] of known) {
    const kk = fk.replace(/[^A-Z0-9Α-Ω]/g, '');
    if (kk.length < 2) continue;
    if (kk === k || (kk.length >= 4 && k.startsWith(kk) && k.length - kk.length <= 8)) { if (!best || kk.length > best.kk.length) best = { kk, name }; }
  }
  return best ? { key: best.kk, name: best.name, known: true } : { key: k, name: storeCase(t, known), known: false };
}
/**
 * (14/12, D-14a) A brand found in small letters («Apu» at a shop) is shown and kept the way the shop writes its brands:
 * capitals when most of its brands are in capitals (SpecialForces: all), else as found.
 */
function storeCase(t, known) {
  let up = 0, n = 0;
  for (const [, name] of known || []) { const x = String(name || ''); if (!/[A-Za-zΑ-Ωα-ωά-ώ]/.test(x)) continue; n++; if (x === x.toUpperCase()) up++; }
  return !n || up / n >= 0.6 ? U.greekUpper(t) : t;
}
/** The full photo instead of a shop's small copy (WordPress «-300x300», Shopify «_200x»). */
/**
 * Is a shop's offer close enough to take its EAN or photo? → 'sure' | 'maybe' | false. The whole code (or the EAN) is the same, or the base of
 * the code is the same AND both titles name the same colour (the base alone is shared by every colour and size).
 */
function safeWitness(p, w) {
  if (!sameColours(p.name, w.name)) return false;
  if (w.exact) return 'sure';
  const m = require('./market');
  if (m.coloursOf(p.name).size > 0 && m.coloursOf(w.name).size > 0) return 'sure';
  // our title names no colour: maybe a product in one colour, maybe not — at most «look at it»
  return m.coloursOf(p.name).size === 0 ? 'maybe' : false;
}
/**
 * May a shop's photo be used for OUR product? Stricter than for a code or a brand (asked 24/11: «a photo of an olive
 * product for a black one»): the listing's main photo shows ONE colour, whatever variant the price was taken from.
 *   • a listing in several colours (we took our colour's price from it): its photo is of any colour → never;
 *   • our title names a colour and theirs names none: only with the whole code / EAN (one listing = one variant), at most «look at it»;
 *   • the titles name different colours → never.
 */
function photoWitness(p, w) {
  if (w.multi) return false;
  if (!sameColours(p.name, w.name)) return false;
  const m = require('./market');
  if (m.coloursOf(p.name).size && !m.coloursOf(w.name).size) return w.exact ? 'maybe' : false;
  return safeWitness(p, w);
}
/** A photo whose FILE NAME names another colour than our title (…-olive-1.jpg for a black product) → never proposed. */
function otherColourPhoto(p, u) {
  const m = require('./market');
  const ours = m.coloursOf(p.name);
  if (!ours.size) return false;
  const file = String(u || '').split('?')[0].split('/').pop().replace(/\.[a-z0-9]+$/i, '');
  const theirs = m.coloursOf(U.foldKey(file.replace(/[-_.+%0-9]+/g, ' ')));
  if (!theirs.size) return false;
  for (const c of theirs) if (ours.has(c)) return false;
  return true;
}
/** The sizes / colours of a product that have no code yet (WooCommerce variations), by product. */
function variationsOf(C, site) {
  C.vars = C.vars || {};
  if (!C.vars[site]) {
    const m = new Map();
    for (const v of require('./catalog').load(site).products) if (v.type === 'variation') { if (!m.has(v.parent)) m.set(v.parent, []); m.get(v.parent).push(v); }
    C.vars[site] = m;
  }
  return C.vars[site];
}
/**
 * A code for every size / colour without one: the product's code and the values of the variation, in Latin letters
 * («SF-24761-XL», «K07014-MAVRO-42»). The same labels give the same codes on both sites. → [{ id, label, sku }]
 */
/**
 * A code that is not a code: a WordPress copy of a product writes the moment of the copy at its end
 * (K16107-1755357657, 58-1756480828: «-» + ten digits of a date between 2017 and 2033). → the code before it, or ''.
 */
function junkSku(sku) { return U.junkSku(sku); }
/**
 * The code of a size / colour that is its own size with a number of a copy after it (44-4147, 46-68529, 58-1756480828):
 * not a code of the maker. Seen 24/11 on ΠΑΝΤΕΛΟΝΙ PENTAGON BDU ARCTIC: 9 of the 12 sizes were caught, these 3 were not.
 */
function sizeJunk(v) {
  const m = String((v && v.sku) || '').trim().match(/^(.+?)[-_ ](\d{3,})$/);
  if (!m) return false;
  const want = variantWant(v.varLabel);
  const head = U.normSku(U.greeklish(m[1]));
  return !!head && (head === want.size || [...String(v.varLabel || '').split(',')].some((x) => U.normSku(U.greeklish(x.slice(x.indexOf(':') + 1).trim())) === head));
}
/**
 * A product's code that is the code of ANOTHER product of the shop with «-1», «-2» after it: what WordPress writes when a
 * product is copied (ΠΑΝΤΕΛΟΝΙ PENTAGON BDU ARCTIC PANTS K05068 has «K05001-2.0-MC-1»: the code of the BDU 2.0
 * MULTICAM it was copied from). Never «the product's code» for its sizes. → the other product, or null.
 */
function copiedFrom(C, site, p) {
  // (one digit 1–9, as WordPress writes it — never «-01» / «-16»: a maker's colour or length, K17140-STL-01, TSR-16)
  const m = String((p && p.sku) || '').trim().match(/^(.+?)\s*-([1-9])$/);
  if (!m || !C.skuOwner) return null;
  const o = C.skuOwner[site] && C.skuOwner[site].get(U.normSku(m[1]));
  return o && o.id !== p.id ? o : null;
}
/** «Μέγεθος: 43 (UK8 1/2), Χρώμα: Μαύρο» → { size: '43UK812', colours: Set } (what a shop's variant must match). */
function variantWant(label) {
  const parts = String(label || '').split(',').map((x) => x.trim()).filter(Boolean);
  let size = '', colourText = '';
  for (const x of parts) {
    const k = x.includes(':') ? x.slice(0, x.indexOf(':')) : '', v = x.includes(':') ? x.slice(x.indexOf(':') + 1).trim() : x;
    if (/χρώμ|χρωμ|colou?r/i.test(k)) colourText += ' ' + v; else if (!size) size = U.normSku(U.greeklish(v));
  }
  return { size, colours: require('./market').coloursOf(colourText) };
}
/**
 * «One code for the whole product» (the shop's rule when no other shop shows a real code for a size / colour): the
 * sizes / colours whose code is not a code — the date of a copy (60-1755476639), the same code twice, or our own code
 * with the size at its end (K05068-54) — lose it, and show the product's code. Never a new code. Those with a real
 * code from other shops (`ev`) are left to that proposal. → [{ id, label, sku: '', was, srcs: [] }]
 */
function unifyCodes(C, site, p, code, ev) {
  const all = variationsOf(C, site).get(p.id) || [];
  const count = new Map();
  for (const v of all) if (v.sku) count.set(U.normSku(v.sku), (count.get(U.normSku(v.sku)) || 0) + 1);
  const own = U.normSku(code || '');
  const done = new Set((ev || []).map((v) => v.id));
  return all.filter((v) => {
    const k = U.normSku(v.sku || '');
    if (!k || done.has(v.id)) return false;
    return !!junkSku(v.sku) || sizeJunk(v) || count.get(k) > 1 || (own.length >= 4 && k !== own && k.startsWith(own)) || (own.length >= 4 && k === own);
  }).map((v) => ({ id: v.id, label: v.varLabel || '', sku: '', was: String(v.sku || ''), srcs: [] }));
}
/**
 * The codes of a product's sizes / colours that have none (or a «code» that is the date of a copy, or the same code
 * twice) — ONLY from other shops that show the same product with that very size / colour and its code: the same code
 * at two independent sites at least. Never made from our own code (no K07014-XL, no P-B-10-M): a code nobody shows is
 * not a code. → [{ id, label, sku, was, srcs: [{ host, url }] }]
 */
function variationCodes(C, site, p, code, hits) {
  if (settings.all().variantSku === 'same') return []; // one code for the product and all its sizes / colours
  const all = variationsOf(C, site).get(p.id) || [];
  const count = new Map();
  for (const v of all) if (v.sku) count.set(U.normSku(v.sku), (count.get(U.normSku(v.sku)) || 0) + 1);
  const bad = (v) => !String(v.sku || '').trim() || !!junkSku(v.sku) || sizeJunk(v) || count.get(U.normSku(v.sku)) > 1 || (code && U.normSku(v.sku) === U.normSku(code));
  const vs = all.filter(bad);
  if (!vs.length) return [];
  let H = hits;
  if (!H) { try { H = webHits(C, site, p); } catch (_) { H = []; } }
  const taken = new Set();
  for (const v of all) if (v.sku && !bad(v)) taken.add(U.normSku(v.sku));
  const m = require('./market');
  const out = [];
  for (const v of vs) {
    const want = variantWant(v.varLabel);
    if (!want.size && !want.colours.size) continue;
    const votes = new Map();
    for (const h of H || []) {
      for (const x of h.variants || []) {
        const sku = String(x.sku || '').trim();
        if (!sku || junkSku(sku) || !/\d/.test(sku)) continue;
        if (want.size && U.normSku(U.greeklish(x.size || '')) !== want.size) continue;
        if (want.colours.size && ![...m.coloursOf(x.colour || '')].some((c) => want.colours.has(c))) continue;
        const k = U.normSku(sku);
        const e = votes.get(k) || { sku, hosts: new Map() };
        if (!e.hosts.has(U.siteOf(h.host))) e.hosts.set(U.siteOf(h.host), h.url);
        votes.set(k, e);
      }
    }
    const ranked = [...votes.values()].sort((a, b) => b.hosts.size - a.hosts.size);
    const top = ranked[0];
    // two independent sites at least, nobody else disagreeing as strongly, not a code already used here
    if (!top || top.hosts.size < 2 || (ranked[1] && ranked[1].hosts.size >= top.hosts.size) || taken.has(U.normSku(top.sku)) || C.skus[site].has(U.normSku(top.sku))) continue;
    taken.add(U.normSku(top.sku));
    out.push({ id: v.id, label: v.varLabel || '', sku: top.sku, was: String(v.sku || ''), srcs: [...top.hosts].map(([host, url]) => ({ host, url })) });
  }
  return out;
}
/** What the shops of the internet say about a product (lib/codefind.js); the same product on SpecialForces counts for the ads site. */
function webHits(C, site, p) {
  if (!C.web) C.web = (store.read('web-codes', null) || {}).products || {};
  let e = C.web[site + ':' + p.id];
  if (!e && site === 'st') { const sfId = C.L.stToSf.get(p.id); if (sfId != null) e = C.web['sf:' + sfId]; }
  if (!e || !Array.isArray(e.hits)) return [];
  // (14/12) a page of one of OUR suppliers (their site in Αντιπρόσωποι — decided here, never by the computer's «cls»):
  // marked, and its code / EAN / brand of the same product counts as the supplier's word (rule 6: «προμηθευτής»)
  if (!C.supHosts) C.supHosts = require('./codefind').supplierSites();
  const sup = (h) => !!(h && h.host && C.supHosts.has(U.siteOf(h.host)) && ['ean', 'code'].includes(h.how) && h.match === 'exact');
  // a page a person said is NOT the same product (Τιμές «Όχι ίδιο», or the check of Ακρίβεια): nothing is taken from it
  if (!C.mdec) C.mdec = store.read('market-decisions', null) || {};
  const no = new Set([].concat(((C.mdec[site + ':' + p.id] || {}).no) || []));
  const hits = (no.size ? e.hits.filter((h) => !no.has(h.url)) : e.hits).map((h) => (sup(h) ? Object.assign({}, h, { supplier: true }) : h));
  // (10/12) a page of the brand's OFFICIAL site (registry — decided here, never by the computer's «cls»): marked
  const brand = p.brand || require('./codefind').guessBrand(p.name);
  if (!brand) return hits;
  const OS = require('./officialsite');
  if (!OS.sitesOf(brand).length) return hits;
  return hits.map((h) => (h && h.host && OS.isOfficial(h.host, brand) ? Object.assign({}, h, { official: true }) : h));
}
/**
 * A product code as shops write it, cleaned: the first word of «8020860 Katadyn BeFree…»; never an EAN, a long
 * internal number of a shop (10+ digits), or a word without digits. For a product with sizes/colours: the model part.
 */
function codeOf(raw, variable) {
  let t = U.collapse(U.decodeEntities(String(raw || ''))).replace(/[–—]/g, '-');
  if (!t) return '';
  const words = t.split(' ');
  if (words.length > 2) t = words[0];
  if (t.length < 3 || t.length > 40 || !/\d/.test(t)) return '';
  if (/^\d+$/.test(t) && (t.length >= 9 || t.length <= 3)) return '';
  if (validGtin(t)) return '';
  if (/\.vs\d+$/i.test(t)) return ''; // a shop's own number for a variation (amerikaniki-agora: «3498.vs1»), not the maker's code
  if (junkSku(t)) return ''; // the date of a copy at its end (Mora-1755379572): not a code
  if (variable) { const cb = require('./market').codeBase(t); if (cb && cb.base.length >= 4 && cb.base !== U.normSku(t)) return baseText(t, cb.base); }
  return t;
}
/** The part of a written code that makes its base (K09012-01 → K09012, MORA-12210-B → MORA-12210). */
function baseText(t, base) {
  let acc = '';
  for (let i = 0; i < t.length; i++) { const ch = t[i].toUpperCase(); if (/[A-Z0-9]/.test(ch)) acc += ch; if (acc === base) return t.slice(0, i + 1); }
  return t;
}
/** No colour named on one side that the other does not name (a black and a green bag share the model, not the EAN). */
function sameColours(a, b) {
  const m = require('./market');
  const ca = m.coloursOf(a), cb = m.coloursOf(b);
  if (!ca.size || !cb.size) return true;
  for (const c of ca) if (cb.has(c)) return true;
  return false;
}
function fullImage(u) { return String(u || '').replace(/-\d{2,4}x\d{2,4}(?=\.(jpe?g|png|webp|gif)(\?|$))/i, '').replace(/_\d{2,4}x(?=\.(jpe?g|png|webp|gif)(\?|$))/i, ''); }
function imageKey(u) { return require('./market').imageKey(u); }
function sameImage(a, b) { const k = (u) => String(u || '').replace(/\?.*$/, '').replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/, '').toLowerCase().split('/').pop(); return k(a) === k(b); }

/**
 * The category of similar products, for products that are only in the general category: the categories of
 * the shop's products whose title starts with the same type word (same brand counts more), plus the
 * categories named after the type (ΣΑΚΙΔΙΟ → ΣΑΚΙΔΙΑ). Built once per site, answers are remembered.
 */
function categoryGuesser(site, isDefault) {
  const catalog = require('./catalog');
  const idx = catalog.categoryIndex(site);
  let keyed = null, catWords = null;
  const prepare = () => {
    keyed = catalog.load(site).products.filter((p) => p.type !== 'variation' && (p.cats || []).some((c) => !isDefault(c))).map((p) => ({ t: U.foldKey(p.name), b: U.foldKey(p.brand || ''), cats: p.cats.filter((c) => !isDefault(c)) }));
    catWords = idx.cats.filter((c) => !isDefault(c.id)).map((c) => ({ id: c.id, words: U.foldKey(c.name).split(/[\s\-–/,]+/) }));
    // (15/12 audit, real catalog: 32 of 186 went into ANOTHER brand's category — CONDOR PALADIN → ΠΑΝΤΕΛΟΝΙΑ › PENTAGON,
    // CLAWGEAR socks → 5.11, MIL-TEC boots → HAIX — against D-30s) the brand of every category: its own (catstructure,
    // the same reading as «Δομή κατηγοριών»), or the nearest parent's
    try {
      const CS = require('./catstructure');
      const brands = catalog.knownBrands();
      const byCat = new Map();
      for (const p of catalog.load(site).products) if (p.type !== 'variation') for (const c of p.cats || []) { let a = byCat.get(c); if (!a) byCat.set(c, a = []); a.push(p); }
      const own = new Map();
      for (const c of idx.cats) {
        let b = CS.brandOfCategory(c, byCat.get(c.id) || [], brands);
        // (a brand not in the list yet — ΚΑΛΤΣΕΣ › MUND, ΘΗΚΕΣ › LAWMAN: a Latin name under a Greek parent that most of
        // its products write in their title)
        const ps = byCat.get(c.id) || [], par = idx.byId.get(c.parent);
        if (!b && par && /[\u0370-\u03ff]/.test(par.name) && /^[A-Z0-9 .&-]{3,}$/.test(U.foldKey(c.name)) && ps.length >= 2) {
          const k = U.foldKey(c.name);
          if (ps.filter((p) => U.foldKey(p.name).includes(k)).length / ps.length >= 0.6) b = k;
        }
        own.set(c.id, b);
      }
      catBrand = new Map();
      for (const c of idx.cats) {
        let x = c, b = '', guard = 0;
        while (x && guard++ < 12 && !(b = own.get(x.id) || '')) x = idx.byId.get(x.parent);
        if (b) catBrand.set(c.id, b);
      }
    } catch (_) { catBrand = new Map(); }
  };
  let catBrand = null;
  const sameBrand = (a, b) => { try { return require('./brands').same(a, b); } catch (_) { return U.foldKey(a).replace(/[^A-Z0-9]/g, '') === U.foldKey(b).replace(/[^A-Z0-9]/g, ''); } };
  const memo = new Map();
  return (typeRaw, brandRaw) => {
    const type = U.foldKey(typeRaw), brand = U.foldKey(brandRaw || '');
    const mk = type + '|' + brand;
    if (memo.has(mk)) return memo.get(mk);
    if (!keyed) prepare();
    const score = new Map();
    for (const k of keyed) {
      if (k.t !== type && !k.t.startsWith(type + ' ')) continue;
      for (const c of k.cats) score.set(c, (score.get(c) || 0) + 2 + (brand && k.b === brand ? 1 : 0));
    }
    const word = type.split(' ')[0] || '';
    if (word.length >= 4) { const stem = word.slice(0, Math.max(4, word.length - 2)); for (const c of catWords) if (c.words.some((w) => w.startsWith(stem))) score.set(c.id, (score.get(c.id) || 0) + 3); }
    const best = [...score.entries()].filter(([id]) => idx.byId.has(id) && (!catBrand.has(id) || (brand && sameBrand(catBrand.get(id), brand)))).sort((a, b) => b[1] - a[1] || idx.pathOf(b[0]).length - idx.pathOf(a[0]).length)[0];
    const res = best ? { id: best[0], path: idx.pathOf(best[0]).join(' › '), score: best[1] } : null;
    memo.set(mk, res);
    return res;
  };
}

// ---------- proposals ----------
// The heavy part: what the program proposes for every product, from the catalogs, the checks and the sources.
// It knows nothing about decisions (yes / no): those, and the "ignore" marks, are laid over it by compute(). So a
// yes never recalculates anything here — on a small cloud machine that used to take half a minute per approval.
const bg = require('./bg');
const TITLE_CHECKS = ['broken', 'mixed', 'typos', 'suspect', 'typefirst', 'caps', 'accents', 'spaces', 'codetitle'];
const MIRROR = ['name', 'desc', 'short', 'images', 'brand', 'gtin', 'sku'];
const QK = ['desc', 'images', 'brand', 'short', 'title', 'sku'];
const QW = [30, 25, 10, 10, 15, 10];

let prop = null;      // { at, cacheAt, byProduct: Map('site:pid' → items), tw, q, qv, rev }
let dirty = false;    // the data changed: build again
let lazy = false;     // server: keep answering from the last result while the new one is built in the background
let onDirty = null;
let ctx = null;       // what the proposals of one product need (kept to refresh single products)
let memo = null;      // the proposals with the decisions laid over them
function setLazy(on, fn) { lazy = !!on; onDirty = fn || null; }
function invalidate() { dirty = true; ctx = null; if (soonTimer) { clearTimeout(soonTimer); soonTimer = null; } if (onDirty) onDirty('fixes'); } // (one waiting for later is covered by this one)
/**
 * The same, at most once every `ms` (the research on the internet hands in a few products every few seconds, from
 * 12 runners at once: on the small cloud machine each rebuild of the proposals takes ~90 s — seen 24/11 on /ping as
 * «Έτοιμες διορθώσεις…» without end, the program slow for everyone). Not in the background engine: at once.
 */
// (31/12, B229) the price research (after EVERY shop), the photos and the AI's rounds asked for it at once: on the owner's
// PC the list was built again and again without end (20–60″ each) and every screen waited behind it. Whatever the program
// does by itself now asks for it here (without a number: at most every 10 minutes); a sooner wish moves it forward.
var soonTimer = null, soonAt = 0; // (var: invalidate() above may run before this line)
const BACK_MS = () => Number(process.env.SFK_WEB_FIXES_MS) || 10 * 60000;
function invalidateSoon(ms) {
  if (ms === undefined) ms = BACK_MS();
  if (!lazy || !(ms > 0)) return invalidate();
  dirty = true;
  const at = Date.now() + ms;
  if (soonTimer) { if (soonAt <= at) return; clearTimeout(soonTimer); }
  soonAt = at;
  soonTimer = setTimeout(() => { soonTimer = null; invalidate(); }, ms);
  if (soonTimer.unref) soonTimer.unref();
}
function isDirty() { return dirty || !prop; }

/**
 * How sure a proposal is, in %, from where it comes and how many sources agree: a rule of the shop or our own other
 * site 97–99; a sure source 90–96 (+2 for each other source that says the same); «look at it» 60–85.
 */
/**
 * (15/12) Which rule made a proposal — its key for the certainty and for learning from decisions (each rule apart, not
 * every title rule as one): similar (guessed from similar products), title-warn (a code taken out of a title whose
 * description writes it), price-jump (our other site's price, more than 30% away), heading-guess (a description heading
 * built from a title that is itself still a proposal).
 */
const RULE_CONF = { similar: 65, 'title-warn': 80, 'price-jump': 75, 'heading-guess': 70 };
const RULE_WHY = {
  similar: ' (Συμπέρασμα από παρόμοια προϊόντα, όχι σταθερός κανόνας — ποτέ στις «σίγουρες».)',
  'title-warn': '',
  'price-jump': ' (Μεγάλη αλλαγή τιμής, πάνω από 30% — δες το πριν την έγκριση.)',
  'heading-guess': ' (Η επικεφαλίδα βγαίνει από τίτλο που ακόμα δεν έχεις εγκρίνει.)',
};
function ruleOf(c) {
  const lab = String((c.source && c.source.label) || '');
  if (/παρόμοια προϊόντα|όμοιων προϊόντων/.test(lab)) return 'similar';
  if (c.field === 'name' && /ΠΡΟΣΟΧΗ: η περιγραφή λέει/.test(String(c.why || ''))) return 'title-warn';
  if (c.field === 'price' && lab === 'Η τιμή του κεντρικού site') {
    const was = Number(c.from && c.from.price) || 0, to = Number(c.to && (c.to.sale || c.to.regular)) || 0;
    if (was > 0 && to > 0 && Math.abs(to - was) / Math.min(was, to) > 0.3) return 'price-jump';
  }
  if (c.headingGuess) return 'heading-guess';
  return '';
}
function confidenceOf(c) {
  // (30/11) a proposal that measured its own certainty (brand registry, category patterns) says it as it is
  if (typeof c.conf0 === 'number') return Math.max(1, Math.min(99, Math.round(c.conf0 * 100)));
  const kinds = [c.source && c.source.kind].concat((c.sources || []).map((x) => x && x.kind)).filter(Boolean);
  // (30/11) independent shops, not pages: a shop's catalog and its page on the internet are one
  const n = c.indep != null ? c.indep : 1 + (c.sources || []).length;
  // (15/12 audit, real catalogs: every rule said 98% — a guess from similar products as much as a fixed rule; «SUPER POSE →
  // ΜΑΚΡΥΜΑΝΙΚΗ» 98%) a rule that guesses says how much it guesses: RULE_CONF by the rule's own key
  if (c.rule && RULE_CONF[c.rule] != null) return RULE_CONF[c.rule];
  if (kinds.includes('rule') || kinds.includes('mirror')) return 98;
  if (kinds.includes('twin')) return 97;
  if (c.level === 'high') return Math.min(96, 90 + 2 * (n - 1) + (kinds.includes('supplier') ? 2 : 0));
  return Math.min(85, 70 + 5 * (n - 1) + (kinds.includes('supplier') ? 5 : 0));
}
/**
 * Where a proposal comes from, in four kinds people can tell apart (asked 24/11: «τι βρέθηκε από το site, τι από κανόνες,
 * τι από τι κατάλαβες»): rules of the shop · the data of our site itself · other sites (supplier first, our other site,
 * shops, internet) · what the program worked out (similar products, AI) · a person's own change.
 */
const ORIGINS = { rules: 'Κανόνες', site: 'Δεδομένα του site', sources: 'Αντιπρόσωποι & άλλα sites', infer: 'Συμπέρασμα', mine: 'Δικές σου' };
function originOf(c) {
  const k = (c.source && c.source.kind) || ((c.sources || [])[0] || {}).kind || '';
  if (k === 'manual') return 'mine';
  if (k === 'site') return 'site';
  if (['supplier', 'twin', 'competitor', 'web', 'page'].includes(k)) return 'sources';
  if (k === 'ai' || /παρόμοια προϊόντα|AI/.test((c.source && c.source.label) || '')) return 'infer';
  if (k === 'rule' || k === 'mirror') return c.field === 'varsku' || c.field === 'sku' ? 'site' : 'rules';
  return k ? 'sources' : 'rules';
}
/**
 * (30/11, «allaboutarmy + allaboutarmy.gr = 2 πηγές, 91%») The shop a source belongs to: its catalog of the price research
 * and its page found on the internet are ONE witness. Key: the site of its address without the ending (allaboutarmy.gr →
 * allaboutarmy), or its shop name; our own site / the supplier / a rule / a person count by themselves.
 */
const STRONG_KIND0 = new Set(['twin', 'supplier', 'rule', 'manual', 'mirror']);
// (10/12, owner's card) the brand's official site (registry) is as sure as the supplier — unless Ρυθμίσεις say «shop»
const STRONG_KIND = { has: (k) => STRONG_KIND0.has(k) || (k === 'official' && require('./officialsite').trust() === 'sure') };
function srcKey(x) {
  if (!x) return '';
  if (STRONG_KIND.has(x.kind)) return x.kind + ':' + String(x.label || '');
  let host = '';
  try { host = x.url && /^https?:/i.test(x.url) ? new URL(x.url).hostname : ''; } catch (_) { host = ''; }
  if (!host) { const m = String(x.label || '').match(/([a-z0-9-]+\.)+[a-z]{2,}/i); host = m ? m[0] : ''; }
  return 'shop:' + U.shopOf(host || String(x.label || '').split(/[ (]/)[0]); // (one shop under any of its names: util.shopOf)
}
/** How many INDEPENDENT witnesses a proposal has, and the sources merged per shop. */
function independence(c) {
  const all = [c.source].concat(c.sources || []).filter(Boolean);
  const byKey = new Map();
  for (const x of all) { const k = srcKey(x); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(x); }
  const strong = all.some((x) => STRONG_KIND.has(x.kind));
  const same = [...byKey.values()].filter((l) => l.length > 1).map((l) => l.map((x) => String(x.label || '').split(' (')[0]).join(' + '));
  return { n: byKey.size, strong, same };
}
// fields whose proposal stands on what OTHER shops show (a code, an EAN, a brand, photos, a price): their certainty is
// the number of independent shops — never the number of pages
const EVIDENCE_FIELDS = new Set(['sku', 'varsku', 'gtin', 'brand', 'images']);
const finish = (c) => {
  c.id = `${c.site}:${c.pid}:${c.field}`; c.group = GROUP[c.field]; c.label = FIELD[c.field]; c.hash = hashOf(c.to);
  if (EVIDENCE_FIELDS.has(c.field)) {
    const ind = independence(c);
    c.indep = ind.n;
    if (ind.n < 2 && c.why) c.why = c.why.replace(/ Τον ίδιο κωδικό δίνουν \d+ πηγές\./, '').replace(/ Συμφωνούν \d+ πηγές\./, '');
    if (ind.same.length) c.sameShop = ind.same;
    // «sure» only with ≥2 independent shops (or our other site / the supplier / a rule / a person)
    if (c.level === 'high' && !ind.strong && ind.n < 2) { c.level = 'medium'; c.why = String(c.why || '') + ` (Μία ανεξάρτητη πηγή: ${ind.same.length ? ind.same.join(', ') + ' είναι το ίδιο κατάστημα' : 'ένα κατάστημα'} — όχι «σίγουρο».)`; }
  }
  c.rule = ruleOf(c);
  if (c.rule && RULE_CONF[c.rule] != null && c.conf0 == null) {
    // (a guess is never «sure»: never in «Έγκριση ανά είδος» / the bulk approval of sure ones)
    if (c.level === 'high') c.level = 'medium';
    if (RULE_WHY[c.rule] && !String(c.why || '').includes(RULE_WHY[c.rule].trim())) c.why = String(c.why || '') + RULE_WHY[c.rule];
  }
  c.confidence = confidenceOf(c); c.origin = originOf(c); calibrate(c); shopTrust(c);
  rejectedBefore(c);
  c.certainty = require('./certainty').ofFix(c); // (1/12 §4: one scale — confirmed / high / medium / low / conflicting / insufficient)
  return c;
};
/**
 * (1/12 audit: the shops' own record — how often a person said no to what they gave — never lowered the certainty of a
 * code, an EAN or a brand) when EVERY shop behind a proposal has a measured record for that field (≥10 decisions), the
 * certainty is at most the best of them (upper bound of Wilson), and a shop known as unreliable for the field never
 * makes it «sure». Only ever more careful (DECISIONS 24/11). Photos keep their own rule (C.photoTrust).
 */
const TRUST_FIELDS = new Set(['sku', 'varsku', 'gtin', 'brand']);
/**
 * (1/12 audit) the same VALUE already refused for other products (a code / EAN / brand a shop gives for many products,
 * wrongly): the new proposal of it says so and is never «sure» — the person decides each time, the program does not hide it.
 */
let rejMemo = { at: 0, v: null };
const normVal = (field, v) => (field === 'brand' ? U.foldKey(String(v || '')) : String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
function rejectedValues() {
  if (rejMemo.v && Date.now() - rejMemo.at < 60000) return rejMemo.v;
  const m = new Map();
  try {
    const latest = new Set(); // (recent() is newest first: the first line of a product+field is its decision now — 1/12 review)
    for (const r of require('./decisionlog').recent({ n: 5000, learn: true }) || []) {
      const pk = r.site + ':' + r.pid + ':' + r.field;
      if (latest.has(pk)) continue;
      latest.add(pk);
      if (r.status !== 'rejected' || !TRUST_FIELDS.has(r.field)) continue;
      const v = normVal(r.field, typeof r.toRaw === 'string' ? r.toRaw : r.to);
      if (v.length < 3) continue;
      const k = r.field + '|' + v;
      const e = m.get(k) || m.set(k, new Set()).get(k);
      e.add(r.site + ':' + r.pid);
    }
  } catch (_) { /* no history */ }
  rejMemo = { at: Date.now(), v: m };
  return m;
}
function rejectedBefore(c) {
  if (!TRUST_FIELDS.has(c.field) || typeof c.to !== 'string') return;
  const pids = rejectedValues().get(c.field + '|' + normVal(c.field, c.to));
  if (!pids) return;
  const others = [...pids].filter((x) => x !== c.site + ':' + c.pid).length;
  if (!others) return;
  c.rejectedElsewhere = others;
  if (c.level === 'high') c.level = 'medium';
  c.why = String(c.why || '') + ` (ΠΡΟΣΟΧΗ: την ίδια τιμή «${c.to}» την απέρριψες ήδη σε ${others} άλλ${others === 1 ? 'ο προϊόν' : 'α προϊόντα'} — δες αν ισχύει εδώ.)`;
}
let trustMemo = { at: 0, v: null };
function fieldTrust() {
  if (trustMemo.v && Date.now() - trustMemo.at < 60000) return trustMemo.v;
  const m = new Map();
  try { for (const s0 of require('./sources').view().sources) m.set(U.shopOf(s0.host), s0.fields || {}); } catch (_) { /* nothing measured */ }
  trustMemo = { at: Date.now(), v: m };
  return m;
}
function shopTrust(c) {
  if (!TRUST_FIELDS.has(c.field)) return;
  const kinds = [c.source].concat(c.sources || []).filter(Boolean);
  if (!kinds.length || kinds.some((x) => STRONG_KIND.has(x.kind) || x.kind === 'rule' || x.kind === 'mirror' || x.kind === 'twin')) return;
  const T = fieldTrust();
  const recs = kinds.map((x) => { const k = srcKey(x); const shop = k.startsWith('shop:') ? k.slice(5) : ''; return shop ? (T.get(shop) || {})[c.field] : null; });
  if (!recs.length || recs.some((r) => !r || !(r.n >= 10))) return; // (a shop without a record: nothing to say)
  const best = Math.max(...recs.map((r) => Number(r.high) || 0));
  if (best && c.confidence > best) { c.trustCap = { was: c.confidence, cap: Math.round(best) }; c.confidence = Math.max(1, Math.round(best)); }
  if (c.level === 'high' && recs.every((r) => r.level === 'unreliable' || r.level === 'limited')) { c.level = 'medium'; c.why = String(c.why || '') + ' (Τα καταστήματα αυτής της πρότασης έχουν συχνά λάθη σε αυτό το πεδίο — για ματιά.)'; }
}
/**
 * The certainty said, corrected by what really happened (lib/accuracy.js): proposals of this kind given as this sure
 * were approved less often → the measured certainty; under 90% no longer «sure». Silent, by measurement only, and
 * it never approves anything: it only makes the program more careful.
 */
function calibrate(c) {
  c.confidence0 = c.confidence;
  let g = null;
  try { g = require('./accuracy').calibrationFor(c.field, c.confidence, c.rule); } catch (_) { g = null; }
  if (!g || g.p == null || g.p >= c.confidence) return;
  c.confidence = Math.max(1, Math.round(g.p));
  c.calibrated = { n: g.n, ok: g.ok, claimed: c.confidence0 };
  if (c.level === 'high' && g.p < 90) c.level = 'medium';
  c.why = (c.why || '') + ` (Σιγουριά διορθωμένη από τις αποφάσεις σου: τέτοιες προτάσεις εγκρίθηκαν ${g.ok} από ${g.n}.)`;
}

function buildCtx(o) {
  const catalog = require('./catalog');
  const checks = require('./checks');
  const wx = require('./wooexport');
  const L = catalog.links();
  const C = { dec: store.read(KEY, null) || {}, photoChecks: (() => { const o = {}; for (const x of Object.values((store.read('photo-checks', null) || {}).items || {})) (o[x.k] = o[x.k] || {})[x.url] = x; return o; })(), photoVision: (() => { try { return require('./photocheck').visionAll(); } catch (_) { return {}; } })(), aiDesc: store.read(AIDESC, null) || {}, manual: store.read(MANUAL, null) || {}, s: settings.all(), L, ec: cache(), ign: checks.ignored(), banned: catalog.bannedOnAds(), sites: {}, price: new Map(), tw: new Map(), market: store.read('market', null) || {}, brands: catalog.knownBrands(), skus: { sf: new Set(), st: new Set() } };
  C.skuOwner = { sf: new Map(), st: new Map() }; // code → the product (not a variation) that has it
  // (29/11 master §5.3) how each shop has done FOR PHOTOS (the person's decisions on its photo proposals + the photo
  // checks): an unreliable one gives no photos (it still counts for codes, prices…); a limited one never alone
  C.photoTrust = new Map();
  try {
    for (const s0 of require('./sources').view().sources) {
      const lv = [s0.fields.images, s0.fields.photo].filter(Boolean).map((x) => x.level);
      const t = s0.level === 'blocked' || lv.includes('unreliable') ? 'unreliable' : lv.includes('limited') ? 'limited' : lv.includes('reliable') ? 'reliable' : '';
      if (t) C.photoTrust.set(s0.host, t);
    }
  } catch (_) { /* nothing measured yet */ }
  for (const st of catalog.SITES) for (const x of catalog.load(st).products) if (x.sku) { C.skus[st].add(U.normSku(x.sku)); if (x.type !== 'variation') C.skuOwner[st].set(U.normSku(x.sku), x); }
  for (const site of catalog.SITES) {
    const cat = catalog.load(site);
    if (!cat.syncedAt) continue;
    const other = site === 'sf' ? 'st' : 'sf';
    const idx = catalog.categoryIndex(site);
    const isDefault = (id) => { const cc = idx.byId.get(id); return !cc || /^(uncategorized|default|xoris-katigoria|χωρις-κατηγορια|genika)$/i.test(String(cc.slug || '')) || /^(uncategorized|χωρις κατηγορια)$/i.test(U.stripTonos(cc.name).toLowerCase()); };
    C.sites[site] = { cat, other, oById: catalog.byId(other), map: site === 'sf' ? L.sfToSt : L.stToSf, title: checks.titleContext(site), idx, isDefault, attrBrands: !wx.usesBrandTaxonomy(site), guessCat: categoryGuesser(site, isDefault), seo: wx.seoColumns(wx.seoMode(site)) };
  }
  // (30/11 §2) the brand FIELD that the registry / the product's own title, category and model prove wrong → a proposal
  // (14/12) the brands' audit (~0,9″ on the real catalogs) is its own step in the background build (proposalsGen)
  C.brandFix = o && o.later ? new Map() : brandFixes();
  // prices: the two sites must agree (the reference site wins)
  for (const it of (checks.raw().checks.find((c) => c.id === 'x-price') || { items: [] }).items) C.price.set(it.site + ':' + it.id, it);
  // (14/12, owner's card «1+2») the words customers search with (tags) and the products worth showing first (featured)
  try { C.words = require('./sitewords').context(Object.keys(C.sites), C.market); } catch (e) { C.words = {}; console.error('sitewords:', e.message); }
  for (const site of Object.keys(C.sites)) {
    const S = C.sites[site];
    try {
      const other = S.other;
      S.featured = require('./featured').pick(site, S.cat.products, {
        market: C.market, minShops: C.s.minShops, max: C.s.featuredMax, links: L, featured: new Set(S.cat.featured || []),
        allowed: site === 'st' ? (p) => { const oid = S.map.get(p.id); return catalog.adStatus(site, p, oid ? S.oById.get(oid) : null, other).level !== 'banned'; } : null,
      });
    } catch (e) { S.featured = new Map(); console.error('featured:', e.message); }
  }
  return C;
}

/**
 * The brand fields to correct, from lib/brands.js (never from a spelling likeness alone):
 *  • a name of a group the registry knows (or a person merged) → its canonical name (TOKISHU → TOKISU);
 *  • a group only alike in spelling → only for the products whose OWN title writes the other spelling;
 *  • the field contradicted by the title + ≥1 more sign (category, the same model, the registry) → the title's brand;
 *  • the field holding the maker / distributor of the brand the title says (MSA → SORDIN).
 * A person's earlier yes/no on the same change (from → to) counts: ≥2 approvals and no refusal → «σίγουρο» for the rest,
 * a refusal → the rest stay «για ματιά». → Map('site:pid' → { to, why, level, conf, sources })
 */
function brandFixes() {
  const out = new Map();
  let A;
  try { A = require('./brands').audit(); } catch (e) { console.error('brands audit:', e.message); return out; }
  // what a person decided before on the same change
  const said = new Map();
  try { for (const r of require('./decisionlog').recent({ field: 'brand', n: 2000, learn: true }) || []) { if (!r.from || !r.to) continue; const k = U.foldKey(r.from) + '→' + U.foldKey(r.to); const e = said.get(k) || said.set(k, { yes: 0, no: 0, pids: new Set() }).get(k); const pk = r.site + ':' + r.pid; if (e.pids.has(pk)) continue; e.pids.add(pk); if (['approved', 'exported'].includes(r.status)) e.yes++; else if (r.status === 'rejected') e.no++; } } catch (_) { /* no history yet */ }
  const learned = (from, to) => said.get(U.foldKey(from) + '→' + U.foldKey(to)) || { yes: 0, no: 0 };
  const put = (k, v) => { if (!out.has(k) || out.get(k).conf < v.conf) out.set(k, v); };
  for (const g of A.groups) {
    if (g.status === 'distinct') continue;
    for (const f of g.fix) for (const x of f.pids) {
      const known = g.status === 'verified' || g.status === 'merged';
      if (!known && !x.title) continue;
      if (!known && g.likeness !== 'spelling') continue; // (a company name / a line: the person decides the group first)
      const L0 = learned(f.from, f.to);
      // (1/12 audit: ONE refusal dropped the change for every product, against the comment above) a refusal → the rest
      // «για ματιά» (with the refusals said); only ≥2 refusals and no approval leave it out
      if (L0.no >= 2 && !L0.yes) continue;
      const conf0 = known ? (x.title ? 0.97 : 0.9) : 0.75;
      const conf = L0.no ? Math.min(conf0, 0.7) : L0.yes >= 2 ? Math.max(conf0, 0.95) : conf0;
      const rel = (g.rels.find((r) => r.name === f.from) || {}).rel || '';
      put(x.k, { to: f.to, conf, level: L0.no ? 'medium' : (known && x.title) || L0.yes >= 2 ? 'high' : 'medium', sources: g.sources || [], ...(L0.no ? { refused: L0.no } : {}),
        why: `Η μάρκα γράφεται «${f.from}» σε ${f.n} προϊόντα, ενώ η σωστή γραφή είναι «${f.to}»` + (known ? ` (${g.status === 'merged' ? 'απόφασή σου' : 'μητρώο μαρκών: ' + ((require('./brands').REL[rel]) || 'ίδια μάρκα').toLowerCase()})` : ` (ομοιότητα γραφής: ${g.evidence[0] || ''})`) + (x.title ? ' · ο τίτλος του προϊόντος γράφει ' + f.to : '') + (g.note ? ' · ' + g.note : '') + (L0.yes ? ` · ενέκρινες ήδη την ίδια αλλαγή σε ${L0.yes} προϊόντα` : '') });
    }
  }
  for (const w of A.wrong) {
    const L0 = learned(w.filed, w.said);
    if (L0.no >= 2 && !L0.yes) continue;
    const conf = L0.no ? Math.min(w.conf, 0.7) : L0.yes >= 2 ? Math.max(w.conf, 0.95) : w.conf;
    put(w.site + ':' + w.id, { to: w.said, conf, level: conf >= 0.9 && !w.fieldCat && !L0.no ? 'high' : 'medium', ...(L0.no ? { refused: L0.no } : {}), sources: [], why: (w.kind === 'maker' ? w.why + ' · ' : `Η μάρκα στο site (${w.filed}) δεν συμφωνεί με το προϊόν: `) + w.proofs.join(' · ') + (w.fieldCat ? ` · προσοχή: η κατηγορία του λέει ${w.filed}` : '') + (L0.yes ? ` · ενέκρινες ήδη την ίδια αλλαγή σε ${L0.yes} προϊόντα` : '') });
  }
  return out;
}

/** Every proposal for one product (no status yet). */
// a person's own change written on the product's page (title, short text, description): it IS the approval;
// it waits in Διορθώσεις with the rest until the file for the site is made. { 'site:id': { name|short|desc: { to, at, by } } }
const MANUAL = 'fixes-manual';
const MANUAL_FIELDS = ['name', 'short', 'desc', 'brand', 'sku', 'gtin', 'cats', 'price'];
// descriptions written by the local AI when a person asked for one («Γράψε περιγραφή με AI», for a product already on
// the site): only from the product's real facts, numbers the AI added taken out — and a proposal like any other.
const AIDESC = 'fixes-ai-desc'; // { 'site:id': { html, at, by, model, notes: [..], removed } }
function proposalsFor(site, p, C) {
  const list = proposalsFor0(site, p, C);
  // (2/12) what an external AI answered (lib/extai.js), checked by the shop's rules when it was pasted: a proposal only
  // where the program has none of its own for that field, never above «Μέτρια», never approved by itself
  try {
    const have = new Set(list.map((c) => c.field));
    for (const x of require('./extai').proposalsOf(site, p, have)) list.push(finish(Object.assign({ site, pid: p.id, name: p.name, img: p.thumb || (p.images || [])[0] || '', url: p.url, sku: p.sku, type: p.type }, x)));
  } catch (_) { /* none */ }
  // (2/12) the description and the title disagree on the product (LOW ⇄ MID, a misspelling): every title proposal says
  // it — «Αντιφατικά» — so the title is checked before it is approved (and the heading is not copied over by a rule)
  const hc = C.headClash && C.headClash.get(site + ':' + p.id);
  if (hc) for (const c of list) if (c.field === 'name') {
    const typo = hc.typos.length ? ` Πιθανό ορθογραφικό στον τίτλο: ${hc.typos.map(([t, h]) => `${t} → ${h}`).join(', ')} (όπως γράφει η περιγραφή).` : '';
    c.descClash = { heading: hc.heading, onlyHeading: hc.onlyHeading, onlyTitle: hc.onlyTitle, typos: hc.typos };
    c.why = String(c.why || '') + ` · ΠΡΟΣΟΧΗ: η περιγραφή λέει «${hc.heading}» — διαφέρει στα: ${[hc.onlyTitle.join(' '), hc.onlyHeading.join(' ')].filter(Boolean).join(' ⇄ ')}.${typo} Έλεγξε ποιο ισχύει πριν εγκρίνεις.`;
    // (15/12 audit: 974 such titles, most of them «σίγουρα» 98% — and so in the bulk approval) the title and its own
    // description disagree: never sure, the certainty of the rule that guesses
    c.rule = 'title-warn';
    if (c.level === 'high') c.level = 'medium';
    if (c.confidence > RULE_CONF['title-warn']) c.confidence = RULE_CONF['title-warn'];
    c.certainty = require('./certainty').ofFix(c);
  }
  const man = (C.manual || {})[site + ':' + p.id];
  if (!man) return list;
  const out = list.filter((c) => !(man[c.field] && MANUAL_FIELDS.includes(c.field)));
  for (const f of MANUAL_FIELDS) {
    const m = man[f];
    if (!m) continue;
    // (the site has it already: nothing to send)
    if (manualOnSite(f, p, m.to, site)) continue;
    const from = f === 'desc' ? '' : f === 'cats' ? (p.catNames || []).join(', ') || '—' : f === 'price' ? { price: p.price } : f === 'gtin' ? String(p.ean || '') : String((f === 'name' ? p.name : f === 'short' ? p.short : p[f]) || '');
    out.push(finish({ site, pid: p.id, name: p.name, img: p.thumb || (p.images || [])[0] || '', url: p.url, sku: p.sku, type: p.type, field: f, from, to: m.to, manual: true,
      why: 'Η αλλαγή γράφτηκε από ' + (m.by || 'εσένα') + ' στη σελίδα του προϊόντος.', source: { kind: 'manual', label: 'Από ' + (m.by || 'εσένα') }, level: 'high' }));
  }
  return out;
}
/** Has the site already got the value a person wrote? */
function manualOnSite(f, p, to, site) {
  if (f === 'brand') return p.brandSource !== 'title' && U.foldKey(p.brand || '') === U.foldKey(to || '');
  // (8/12) a NEW subcategory a person chose: on the site once the product is in a category with that path (after the import)
  if (f === 'cats' && to && to.newCat) {
    try { const idx = require('./catalog').categoryIndex(site || p.site || 'sf'); return (p.cats || []).some((id) => U.foldKey(idx.pathOf(id).join(' › ')) === U.foldKey(to.path)) && !(to.remove || []).some((id) => (p.cats || []).includes(id)); } catch (_) { return false; }
  }
  if (f === 'sku') return U.normSku(p.sku || '') === U.normSku(to || '');
  if (f === 'gtin') return String(p.ean || '') === String(to || '');
  if (f === 'cats') return to && to.add ? (p.cats || []).includes(to.id) && !(to.remove || []).some((id) => (p.cats || []).includes(id)) : (p.cats || []).length === 1 && p.cats[0] === (to && to.id);
  if (f === 'price') return Number(p.regular || 0) === Number(to.regular) && Number(p.sale || 0) === Number(to.sale || 0);
  const cur = f === 'name' ? p.name : f === 'short' ? p.short : p.desc;
  const val = f === 'desc' ? (to && to.html) || '' : to;
  return U.collapse(stripText(String(cur || ''))) === U.collapse(stripText(String(val || '')));
}
/** Write a person's own change (it counts as approved) → the proposal as the screens show it. */
function setManual(site, pid, field, value, by) {
  if (!MANUAL_FIELDS.includes(field)) throw new Error('Αυτό το πεδίο δεν αλλάζει από εδώ.');
  const p0 = require('./catalog').byId(site).get(Number(pid));
  if (!p0) throw new Error('Δεν βρέθηκε το προϊόν.');
  const to = manualValue(site, p0, field, value);
  const r = writeManual([{ site, p0, field, to }], by)[0];
  let headings = 0;
  if (field === 'name') { try { const x = followTitle(site, Number(pid), to, r.id); if (x) headings = writeFollow([x], by); } catch (e) { console.error('heading follows title:', e.message); } }
  refreshProduct(site, Number(pid));
  return headings ? { id: r.id, to, headings } : { id: r.id, to };
}
/**
 * (9/12) The heading at the start of the description says the title: when a person approves a title (a proposal or
 * their own), the heading follows it AT ONCE — approved with it, by the same person, the rest of the text untouched.
 * Not when: the description has no heading, the person approved a description of their own, or the heading names
 * another model word (LOW ⇄ MID: a contradiction for a person, headingClash). → true when the heading was approved.
 */
function followTitle(site, pid, title, nameId, dec0) {
  if (typeof title !== 'string' || !title.trim()) return null;
  const catalog = require('./catalog');
  const p = catalog.byId(site).get(Number(pid));
  if (!p) return null;
  const descId = `${site}:${Number(pid)}:desc`;
  const own = (dec0 || store.read(KEY, {}) || {})[descId];
  // (a description the person approved — a new text — is theirs: never written over; one that followed a title, again)
  if (own && own.status === 'approved' && !own.withTitle) return null;
  const hd = descHeading(p.desc);
  if (!hd) return null;
  // (a word only the heading has is fine when it is one the person took out of the title — the code C216GPBBK; any other
  // — LOW ⇄ MID — is a contradiction for a person)
  const clash = headingClash(hd.text, title);
  if (clash && clash.generic) return null;
  if (clash) { const gone = headingClash(p.name, title); const out = new Set(gone && !gone.generic ? gone.onlyHeading : []); if (clash.onlyHeading.some((w) => !out.has(w))) return null; }
  const target = U.titleCase(title, catalog.accents());
  if (headKey(hd.text) === headKey(target)) return null;
  return { site, p0: p, field: 'desc', to: manualValue(site, p, 'desc', { html: hd.before + U.escapeHtml(target) + hd.after }), via: 'ακολουθεί τον τίτλο', nameId };
}
/** The headings that follow their titles, written in one go (one moment: undone together in «Πρόσφατα»). */
function writeFollow(list, by) {
  if (!list.length) return 0;
  writeManual(list, by);
  store.update(KEY, {}, (d) => { for (const x of list) { const k = `${x.site}:${Number(x.p0.id)}:desc`; if (d[k]) d[k].withTitle = x.nameId; } return d; });
  try { refreshProducts(list.map((x) => [x.site, Number(x.p0.id)])); } catch (_) { invalidate(); }
  return list.length;
}
/** The title's «Αναίρεση»: the heading that followed it goes back too (only that one — never a description of the person). */
function unfollowTitle(site, pid, nameId, by) {
  const descId = `${site}:${Number(pid)}:desc`;
  const d = (store.read(KEY, {}) || {})[descId];
  if (!d || d.withTitle !== nameId) return false;
  decide0([descId], 'pending', by);
  return true;
}
/** A person's value for a field, checked as when it is written by hand on the product's page. */
function manualValue(site, p0, field, value) {
  const c0 = { field, site, type: p0.type, to: field === 'desc' ? { html: '', meta: '' } : '' };
  return editedValue(c0, value);
}
/**
 * Write people's own changes ([{ site, p0, field, to }]): the value, its approval and ONE line each in the history of
 * decisions, written in one go (a bulk change shares its moment: «Πρόσφατα» shows it as one group, undone together).
 */
function writeManual(list, by) {
  const at = U.nowIso();
  store.update(MANUAL, {}, (d) => { for (const x of list) { const key = x.site + ':' + Number(x.p0.id); d[key] = Object.assign({}, d[key], { [x.field]: { to: x.to, at, by: by || '' } }); } return d; });
  store.update(KEY, {}, (d) => { for (const x of list) d[`${x.site}:${Number(x.p0.id)}:${x.field}`] = { status: 'approved', hash: hashOf(x.to), at, by: by || '' }; return d; });
  const rows = list.map((x) => {
    const p0 = x.p0, field = x.field;
    const from = field === 'cats' ? { id: (p0.cats || [])[0], path: (p0.catNames || []).join(', ') } : field === 'price' ? { regular: p0.regular, sale: p0.sale || 0 } : field === 'gtin' ? p0.ean || '' : field === 'desc' ? '' : field === 'name' ? p0.name : field === 'short' ? p0.short : field === 'brand' && p0.brandSource === 'title' ? '' : p0[field];
    return { id: `${x.site}:${Number(p0.id)}:${field}`, site: x.site, pid: p0.id, field, label: FIELD[field] || field, name: p0.name, status: 'approved', from, to: x.to, source: { kind: 'manual', label: 'Από ' + (by || 'εσένα') + (x.via ? ' · ' + x.via : '') }, origin: 'manual', confidence: 100, by, manual: true };
  });
  try { require('./decisionlog').append(rows); } catch (e) { console.error('decision log:', e.message); }
  // (30/11) a title written by hand teaches: the words it replaced become a proposed rule (lib/knowledge.js patterns)
  for (const x of list) if (x.field === 'name' && typeof x.to === 'string' && x.to !== x.p0.name) {
    try { if (require('./knowledge').learn({ site: x.site, pid: Number(x.p0.id), cats: x.p0.cats || [], from: x.p0.name, to: x.to, edited: x.to, manual: true, status: 'approved', by })) require('./checks').invalidate(); } catch (_) { /* learning never stops a change */ }
  }
  return rows;
}
// (8/12 «να πράττει, όχι μόνο να δείχνει») the same change for many products at once — ONLY the brand or a category,
// never codes / EAN / prices (ONE_BY_ONE) and never titles (each title is its own): a preview first (dry), then the
// products the person kept. Each product: the same checks as by hand; one that already has it is left out.
const MANY_FIELDS = new Set(['brand', 'cats']);
const MANY_MAX = 500;
function setManualMany(items, field, value, by, o) {
  const opt = o || {};
  if (!MANY_FIELDS.has(field)) throw new Error('Μαζικά αλλάζει μόνο η μάρκα ή η κατηγορία· κωδικοί, EAN, τιμές και τίτλοι ένα-ένα.');
  const catalog = require('./catalog');
  const seen = new Set(), list = [];
  for (const it of [].concat(items || [])) {
    const site = (Array.isArray(it) ? it[0] : it && it.site) === 'st' ? 'st' : 'sf';
    const pid = Number(Array.isArray(it) ? it[1] : it && it.id);
    const k = site + ':' + pid;
    if (!pid || seen.has(k)) continue;
    seen.add(k); list.push({ site, pid });
  }
  if (!list.length) throw new Error('Δεν διάλεξες προϊόντα.');
  if (list.length > MANY_MAX) throw new Error(`Έως ${MANY_MAX} προϊόντα τη φορά.`);
  const rows = [], todo = [];
  for (const { site, pid } of list) {
    const p0 = catalog.byId(site).get(pid);
    if (!p0) { rows.push({ site, id: pid, name: '', skip: 'Δεν βρέθηκε το προϊόν.' }); continue; }
    const from = field === 'cats' ? (p0.catNames || []).join(', ') : p0.brandSource === 'title' ? '' : String(p0.brand || '');
    const row = { site, id: pid, name: p0.name, from };
    rows.push(row);
    if (p0.type === 'variation') { row.skip = 'Παραλλαγή: αλλάζει το γονικό προϊόν.'; continue; }
    let v = value;
    // (the maker / distributor / a material in the brand field: each product gets the brand ITS title says)
    if (field === 'brand' && value && typeof value === 'object' && value.fromTitle) {
      const br = require('./identity').brandOf(p0);
      // (ANOTHER brand than the field's: the field is what is wrong here — CORDURA in a CORDURA title stays nothing)
      v = (br.others || []).length === 1 ? br.others[0] : '';
      if (!v) { row.skip = (br.others || []).length > 1 ? 'Ο τίτλος γράφει δύο μάρκες: ένα-ένα.' : 'Ο τίτλος δεν γράφει άλλη μάρκα.'; continue; }
    }
    let to;
    try { to = manualValue(site, p0, field, v); } catch (e) { row.skip = e.message; continue; }
    row.to = field === 'cats' ? to.path : to;
    if (manualOnSite(field, p0, to, site)) { row.skip = 'Το έχει ήδη.'; continue; }
    const man = (store.read(MANUAL, {}) || {})[site + ':' + pid];
    if (man && man[field] && JSON.stringify(man[field].to) === JSON.stringify(to)) { row.skip = 'Εγκρίθηκε ήδη (περιμένει το αρχείο).'; continue; }
    todo.push({ site, p0, field, to, via: opt.via ? String(opt.via).slice(0, 80) : '' });
  }
  const out = { field, n: rows.length, ready: todo.length, skipped: rows.filter((r) => r.skip).length, rows };
  if (opt.dry || !todo.length) return Object.assign(out, { count: 0, dry: !!opt.dry });
  writeManual(todo, by);
  // the products again, with ONE context for all of them (not one per product)
  refreshProducts(todo.map((x) => [x.site, x.p0.id]));
  return Object.assign(out, { count: todo.length });
}
function proposalsFor0(site, p, C) {
  const catalog = require('./catalog');
  const checks = require('./checks');
  const S = C.sites[site];
  const { title: ctx, isDefault, guessCat, map, oById, seo, attrBrands, other } = S; // eslint-disable-line no-shadow
  const s = C.s, ec = C.ec;
  const key = site + ':' + p.id;
  const list = [];
  // (31/12) a category that mixes real guns, air guns, airsoft, or rifle and pistol magazines is never proposed (lib/gunrules.js)
  const GR = require('./gunrules');
  const add = (c) => { if (c.field === 'cats' && c.to && GR.conflict(p.name, c.to.path, S.gun || (S.gun = GR.shopOf(S.idx)))) return; list.push(finish(c)); };
  const ignoredIn = (id) => { const arr = C.ign[id]; return !!arr && arr.includes(key); };
  const base = { site, pid: p.id, name: p.name, img: p.thumb || (p.images || [])[0] || '', url: p.url, sku: p.sku, type: p.type };
  // ads site: what Google / Meta do not allow. A product that is not allowed there only gets "take it off the site":
  // no text, photo, price or title is ever asked for it.
  let adLevel = '', adWhy = '';
  if (site === 'st') {
    const oid = map.get(p.id);
    const ad = catalog.adStatus(site, p, oid ? oById.get(oid) : null, other);
    adLevel = ad.level; adWhy = ad.why;
    if (ad.level === 'banned') {
      if (!ignoredIn('st-ads-banned')) add(Object.assign({}, base, { field: 'published', ign: ['st-ads-banned'], from: 'Δημοσιευμένο', to: -1, why: `Απαγορεύεται σε Google και Meta (${ad.why}): γίνεται «Πρόχειρο» στο ${s.sites.st.name}, δεν διαγράφεται. Στο ${s.sites.sf.name} μένει κανονικά.`, source: { kind: 'rule', label: 'Κανόνες διαφημίσεων Google / Meta' }, level: 'high' }));
      return list;
    }
  }
    // titles: every rule of the checks, combined into one corrected title
    let fixedName = '';
    if (!TITLE_CHECKS.some((k) => ignoredIn(site + '-' + k))) {
      const tf = checks.titleFix(p, ctx);
      if (tf.fix && tf.fix !== p.name && tf.steps.length) {
        fixedName = tf.fix;
        add(Object.assign({}, base, { field: 'name', ign: TITLE_CHECKS.map((k) => site + '-' + k), from: p.name, to: tf.fix, why: tf.steps.map((x) => x.why).join(' · '), source: tf.steps.some((x) => x.how === 'similar') ? { kind: 'rule', label: 'Από παρόμοια προϊόντα του καταστήματος (λέξη είδους — έλεγξέ το)' } : { kind: 'rule', label: 'Κανόνες τίτλων του καταστήματος' }, level: tf.steps.some((x) => x.level === 'medium') ? 'medium' : 'high' }));
      }
    }
    // category: only in the general category → the category of similar products (same type word)
    if ((!p.cats.length || p.cats.every(isDefault)) && !ignoredIn(site + '-nocat')) {
      // the type word: the first Greek word of the title (5.11 TACTICAL ΜΠΟΥΦΑΝ … → ΜΠΟΥΦΑΝ)
      // the kind: the word the (corrected) title starts with, or what a trade name proves (12ΒΟΛΑ → ΦΥΣΙΓΓΙΑ)
      const kn = require('./kinds');
      const t0 = fixedName || p.name;
      const comp = kn.startsWithoutKind(t0) ? kn.compound(t0) : null;
      const type = comp ? comp.kind : (U.greekUpper(t0).match(/[Α-Ω]{3,}(?:\s[Α-Ω]{3,})?/) || [''])[0];
      const sug = type ? guessCat(type, p.brand) : null;
      if (sug && sug.score >= 6) add(Object.assign({}, base, { field: 'cats', ign: [site + '-nocat'], from: (p.catNames || []).join(', ') || '—', to: { id: sug.id, path: sug.path }, why: `Είναι μόνο στη γενική κατηγορία. Προϊόντα «${type}» είναι στην «${sug.path}».`, source: { kind: 'rule', label: 'Από παρόμοια προϊόντα του καταστήματος' }, level: 'medium' }));
    }
    // (29/11 master §6) a category organised by brand (ΠΙΣΤΟΛΙΑ › CZ / GLOCK…): the product of a brand left in the parent
    // → its brand's subcategory, or a NEW one when the parent is clearly organised by brand and ≥2 of the brand wait in it
    else if (p.brand && !ignoredIn(site + '-brandcat')) {
      const CS = require('./catstructure');
      const SS = S.cs || (S.cs = CS.structure(site));
      const pl = CS.brandPlace(SS, p);
      if (pl) add(Object.assign({}, base, { field: 'cats', ign: [site + '-brandcat'], from: (p.catNames || []).join(', ') || '—',
        to: pl.kind === 'existing' ? { id: pl.id, path: pl.path } : { id: 0, path: pl.path, newCat: true },
        why: pl.kind === 'existing' ? `Η «${pl.parent}» έχει υποκατηγορίες ανά μάρκα· η μάρκα του είναι ${p.brand} και υπάρχει η «${pl.path}».` : `Η «${pl.parent}» είναι οργανωμένη ανά μάρκα (${pl.brandCats} υποκατηγορίες μαρκών)· ${pl.others} προϊόντα ${p.brand} είναι ακόμα στη γονική. Νέα υποκατηγορία: «${pl.path}» (τη φτιάχνει η εισαγωγή του αρχείου στο WooCommerce).`,
        source: { kind: 'rule', label: 'Δομή κατηγοριών του καταστήματος (οργάνωση ανά μάρκα)' }, level: 'medium' }));
    }
    // (30/11 §1) the categories the shop's OWN comparable products have (lib/catpredict.js): a second / third category,
    // the first one for a product without, or out of another brand's category — with the rule, the count and the %
    if (!list.some((c) => c.field === 'cats') && !ignoredIn(site + '-catadd')) {
      let sg = null;
      try { sg = (require('./catpredict').suggest(site, p) || [])[0] || null; } catch (e) { sg = null; }
      if (sg) add(Object.assign({}, base, { field: 'cats', ign: [site + '-catadd'], from: (p.catNames || []).join(', ') || '—',
        to: sg.kind === 'primary' ? { id: sg.id, path: sg.path, rule: sg.rule, kind: sg.kindKey } : { id: sg.id, path: sg.path, add: true, remove: sg.remove || [], rule: sg.rule, kind: sg.kindKey },
        why: sg.why + (sg.examples.length ? ` Π.χ.: ${sg.examples.slice(0, 2).join(' · ')}.` : ''),
        source: { kind: 'rule', label: `Κατηγορίες όμοιων προϊόντων του καταστήματος (${sg.n} από ${sg.N} ανεξάρτητα, ${sg.pct}%)` },
        level: sg.conf >= 0.9 && sg.n >= 20 && sg.kind !== 'move' ? 'high' : 'medium', conf0: sg.conf, catKind: sg.kind }));
    }
    // ads site, Google Shopping only
    if (adLevel === 'google' && !ignoredIn('st-ads-google')) add(Object.assign({}, base, { field: 'gla', ign: ['st-ads-google'], from: 'Στο Google Shopping', to: 'dont-sync-and-show', why: `Το Google δεν το δέχεται (${adWhy}): μένει στο site, βγαίνει από το Google Shopping.`, source: { kind: 'rule', label: 'Κανόνες διαφημίσεων Google' }, level: 'high' }));
    // (14/12) the words a customer searches with, as tags (what the product has stays; only adds)
    if (!ignoredIn(site + '-tags') && C.words && C.words[site]) {
      const tg = require('./sitewords').proposalFor(C.words[site], p);
      if (tg) add(Object.assign({}, base, { field: 'tags', ign: [site + '-tags'], from: (p.tags || []).slice(), to: tg.to, added: tg.added, why: tg.why, source: tg.source, level: tg.level }));
    }
    // (14/12) worth showing first: the cheapest of the market, or the only shop that has it in stock
    const fe = S.featured && S.featured.get(p.id);
    if (fe && !ignoredIn(site + '-featured')) add(Object.assign({}, base, { field: 'featured', ign: [site + '-featured'], from: 0, to: 1, why: fe.why + ' Αξίζει να φαίνεται πρώτο (αρχική σελίδα, «Προβεβλημένα») και να μπει στη διαφήμιση.', featKind: fe.kind, source: { kind: 'rule', label: 'Έρευνα τιμών: η θέση μας στην αγορά' }, level: 'medium', conf0: 0.8 }));
    // content: description, short description, photos, brand, EAN — only from a real source
    const need = contentNeeds(p, s);
    const found = ec.products[site + ':' + p.id];
    const twin = (() => { const oid = map.get(p.id); return oid ? oById.get(oid) : null; })();
    // our other site already has a good text / more photos: the safest source of all (our own work)
    const twinDesc = need.desc && !need.hasOwn && twin && textInfo(twin).len >= 300 && textInfo(twin).greek >= 0.3 ? twin.desc : '';
    const aiD = (C.aiDesc || {})[key];
    // (once the site has the text — the AI's part of it — nothing more is proposed)
    if (aiD && aiD.html && !U.foldKey(stripText(p.desc)).includes(U.foldKey(stripText(aiD.html)).slice(0, 160))) {
      // a person asked for it: proposed even when the product has a text (it is their choice), never «sure» (a person reads it)
      const html = buildDesc(Object.assign({}, p, { desc: '' }), { descHtml: aiD.html, brand: p.brand }, false, fixedName, p.desc || '');
      add(Object.assign({}, base, { field: 'desc', lazyFrom: true, to: { html, meta: seo ? metaOf(html) : '' },
        why: `Ζήτησες περιγραφή με AI (${aiD.by || 'χρήστης'}): γράφτηκε ΜΟΝΟ από τα στοιχεία του προϊόντος` + (aiD.removed ? `· αφαιρέθηκαν ${aiD.removed} φράσεις με αριθμούς που δεν υπάρχουν στα στοιχεία` : '') + '. Διάβασέ τη πριν την έγκριση.' + (aiD.notes || []).filter((x) => !/Αφαιρέθηκαν/.test(x)).map((x) => ' ' + x).join(''),
        source: { kind: 'ai', label: 'AI του υπολογιστή' + (aiD.model ? ` (${aiD.model})` : '') + ' · από τα στοιχεία του προϊόντος' }, level: 'medium' }));
    } else if (need.desc && twinDesc && !need.hasOwn) {
      add(Object.assign({}, base, { field: 'desc', lazyFrom: true, to: { html: twinDesc, meta: seo ? metaOf(twinDesc) : '' }, why: need.descWhy + `. Το ίδιο προϊόν στο ${s.sites[other].name} έχει πλήρη περιγραφή.`, source: { kind: 'twin', label: 'Από το ' + s.sites[other].name, url: twin.url }, level: 'high' }));
    } else if (need.desc && found && found.data && stripText(scrub(found.data.descHtmlEl || found.data.descHtml, found.data.supplier)).length >= 80) {
      const html = buildDesc(p, Object.assign({}, found.data, found.data.descHtmlEl ? { descHtml: found.data.descHtmlEl } : {}), need.hasOwn, fixedName, p.desc || '');
      const englishSrc = !found.data.descHtmlEl && greekShare(stripText(found.data.descHtml)) < 0.3;
      add(Object.assign({}, base, { field: 'desc', lazyFrom: true, to: { html, meta: seo ? metaOf(html) : '' }, why: need.descWhy + '.' + (englishSrc ? ' Το κείμενο του αντιπροσώπου είναι στα αγγλικά: μετάφρασέ το (AI) ή κράτα το.' : '') + (found.data.descHtmlEl ? ' Μετάφραση με AI: διάβασέ τη πριν την έγκριση.' : ''), source: found.src, level: found.src.level === 'high' && !englishSrc && !found.data.descHtmlEl ? 'high' : 'medium', english: englishSrc }));
    }
    // (29/11 master §7.2) the heading at the start of the description says the title (in Title Case): when the title
    // changes — or the heading says something else — the heading follows it; the rest of the description stays as it is
    if (!list.some((c) => c.field === 'desc')) {
      // (15/12 «Καθαρή περιγραφή», lib/cleandesc.js) the hidden code of an AI answer / Word and the AI's citation links to
      // other shops leave first; the heading rule below works on the clean text — one card for both
      const cd = cleanOf(p.desc, C);
      const hd = descHeading(cd ? cd.html : p.desc);
      // (2/12, HAIX BLACK EAGLE 331018: the rule copied a WRONG title — «ATHELTIC … MID» — over a right heading «Athletic …
      // Low») the heading follows the title that is being proposed (the rules', or an external AI's checked one), and
      // only when the two say the same product: a model / variant word that differs (LOW ⇄ MID, a misspelling) is a
      // contradiction for a person — never copied by a rule; it is said on the title's proposal
      let extTitle = '';
      try { const ex = require('./extai').proposalsOf(site, p, new Set()).find((x) => x.field === 'name'); if (ex) extTitle = ex.to; } catch (_) { /* none */ }
      const goal = fixedName || extTitle || p.name;
      // (15/12 audit, real catalogs: 124 headings came out with Greek words without accents — «Μεταχειρισμενο … Καλη
      // Κατασταση», «Ημιαυτοματη», «Διποδας» — and 5 with a word twice) the accents of the product's OWN text first (its
      // heading, its description), then the shop's; a heading that would still lose an accent is not proposed
      let target = U.titleCase(goal, require('./catalog').accents());
      let unaccented = lostAccents(target);
      if (unaccented.length) { target = U.titleCase(goal, ownAccents(p.desc)); unaccented = lostAccents(target); }
      const clash = hd ? headingClash(hd.text, goal) : null;
      if (clash && !clash.generic) { C.headClash = C.headClash || new Map(); C.headClash.set(key, Object.assign({ heading: hd.text }, clash)); }
      if (hd && !clash && !unaccented.length && headKey(hd.text) !== headKey(target) && hd.text.length < 200) {
        const html = hd.before + U.escapeHtml(target) + hd.after;
        add(Object.assign({}, base, { field: 'desc', lazyFrom: true, to: { html, meta: seo ? metaOf(html) : '' }, headingOnly: true,
          why: `Η επικεφαλίδα της περιγραφής λέει «${hd.text}»· ακολουθεί τον τίτλο${fixedName || extTitle ? ' (όπως προτείνεται να γίνει — εγκρίνεται μαζί του)' : ''}: «${target}». Το υπόλοιπο κείμενο μένει ίδιο.` + (cd ? ' ' + require('./cleandesc').whyOf(cd) : ''),
          source: { kind: 'rule', label: 'Κανόνας: η επικεφαλίδα της περιγραφής = ο τίτλος' }, level: U.foldKey(hd.text) === U.foldKey(p.name) || U.foldKey(hd.text) === U.foldKey(fixedName || '') ? 'high' : 'medium',
          // (a heading built from a title that is itself only a proposal: as sure as a guess, until the title is approved)
          headingGuess: !!(fixedName || extTitle) && U.foldKey(goal) !== U.foldKey(p.name) }));
      } else if (cd) {
        add(Object.assign({}, base, { field: 'desc', lazyFrom: true, to: { html: cd.html, meta: seo ? metaOf(cd.html) : '' }, cleanOnly: true,
          why: require('./cleandesc').whyOf(cd),
          source: { kind: 'rule', label: 'Κανόνας: καθαρή περιγραφή (χωρίς κρυφό κώδικα AI και συνδέσμους σε άλλα καταστήματα)' }, level: cd.links.length ? 'medium' : 'high' }));
      }
    }
    if (need.short && found && found.data) {
      const sh = buildShort(p, found.data, sizesOf(site, p));
      if (sh) add(Object.assign({}, base, { field: 'short', lazyFrom: true, to: sh, why: 'Δεν έχει σύντομη περιγραφή: τα βασικά δίπλα στην τιμή βοηθούν τον πελάτη να αποφασίσει.', source: found.src, level: found.src.level }));
    }
    // ---- several sources, one answer ----
    // Besides the supplier, the shops that sell THE SAME product (proven by the same code or EAN in the price research,
    // or confirmed by a person) are witnesses: what they agree on (brand, EAN, the maker's photo) is proposed, with every
    // source named and a confidence that grows with the agreement. Their texts are never copied (their work, and the
    // same text on two shops hurts both in Google).
    const wit = witnessesFor(C, site, p.id);
    // photos from ONE source: our other site first (our own photos), else the supplier's, else the same product at other shops
    const extraImgs = [];
    let fromTwin = false, imgSource = null, imgLevel = 'medium', imgWhy = '';
    let photoRows = [], photoLeft = [];
    const imgAlso = [];
    // photos already decided (approved / in a file): the proposal stays exactly as it was decided until the site has
    // them — no new version of it with the same photos again («μη μου προτείνει ίδιες φωτό συνέχεια», 25/11)
    const dImg = C.dec[key + ':images'];
    const PC = require('./photocheck');
    const onSite = PC.ourKeysOf(p.images);
    const stickyImg = dImg && (dImg.status === 'approved' || dImg.status === 'exported') && Array.isArray(dImg.to) && dImg.to.some((u) => !onSite.has(PC.keyOf(u)));
    if (stickyImg) add(Object.assign({}, base, { field: 'images', from: p.images || [], to: dImg.to, photos: dImg.photos || [], why: `Εγκρίθηκε ${String(dImg.at || '').slice(0, 10)}: περιμένει να μπει στο site με το αρχείο των Διορθώσεων (οι ίδιες φωτογραφίες δεν ξαναπροτείνονται).`, source: dImg.src0 || { kind: 'web', label: 'Όπως εγκρίθηκε' }, level: 'high' }));
    // (14/12 #8γ, D-14d) the brand's OFFICIAL site confirmed (registry) with the same product by code / EAN: its photos
    //  are proposed even when the product already has enough — the maker's own views, added next to ours
    const offPics = !need.images && STRONG_KIND.has('official') && webHits(C, site, p).some((hh) => hh.official && (hh.how === 'code' || hh.how === 'ean') && hh.imgHow && hh.imgHow !== 'none' && (hh.images || []).length);
    if ((need.images || offPics) && !stickyImg) {
      const twinMore = !offPics && twin && (twin.images || []).length > (p.images || []).length;
      fromTwin = !!twinMore;
      // (a page found by the older photo research: its photos only when its title shows OUR colour — it took a whole gallery)
      const oldResearch = found && found.src && found.src.kind === 'research' && !(require('./market').coloursOf(p.name).size === 0 ? require('./market').coloursOf(found.data.name || '').size <= 1 : sameColours(p.name, found.data.name || '') && require('./market').coloursOf(found.data.name || '').size > 0);
      // (the supplier's item of ANOTHER colour of the model — its text fits, its photos do not)
      const otherVariant = found && found.data && (found.data.otherVariant || !sameColours(p.name, found.data.name || ''));
      let cand = twinMore ? twin.images : !offPics && found && found.data && !oldResearch && !otherVariant ? found.data.images || [] : [];
      // (where each candidate comes from, for the photo check: its page's title, the proof, the source)
      const pctx = new Map();
      if (twinMore) for (const u of cand) pctx.set(u, { title: twin.name, proof: 'twin', exact: true, src: 'Από το ' + s.sites[other].name });
      else if (cand.length) for (const u of cand) pctx.set(u, { title: found.data.name || '', proof: found.src.level === 'high' ? 'sku' : 'words', exact: found.src.level === 'high', src: found.src.label || '' });
      if (fromTwin) { imgSource = { kind: 'twin', label: 'Από το ' + s.sites[other].name, url: twin.url }; imgLevel = 'high'; }
      else if (cand.length) { imgSource = found.src; imgLevel = found.src.level; }
      else if ((p.images || []).length < ((s.webResearch || {}).minImages || 3) || offPics) {
        // only the photo of a shop that has the SAME product (code / EAN, or brand + model + colour), never of a look-alike
        const byKey = new Map();
        const trustOf = (url) => C.photoTrust.get(U.hostOf(url || '').replace(/^www\./, '')) || '';
        for (const w of wit) { const safe = photoWitness(p, w); if (!safe) continue; if (trustOf(w.url) === 'unreliable') continue; const u = fullImage(w.img); if ((p.images || []).some((x) => sameImage(x, u))) continue; const k = imageKey(u); if (!u || !k) continue; const e = byKey.get(k) || { u, shops: [] }; if (!e.shops.some((x) => x.shop === w.shop)) e.shops.push(w); if (safe === 'maybe' || w.byWords) e.weak = true; byKey.set(k, e); if (!pctx.has(u)) pctx.set(u, { title: w.name || '', proof: /EAN/.test(w.proof || '') ? 'ean' : w.exact ? 'sku' : 'words', exact: !!w.exact, src: w.shop }); }
        // …and the shops of the internet with the same product (each photo of their page; the same file at two shops = the maker's)
        for (const hh of webHits(C, site, p)) {
          // only photos the research tied to OUR variant (its own photos, a one-colour page in our colour, or the file
          // name says our colour): an older result without that knowledge gives none (it is researched again)
          if (!hh.imgHow || hh.imgHow === 'none' || hh.match === 'code') continue;
          if (trustOf(hh.url || 'https://' + hh.host) === 'unreliable') continue;
          const w = { shop: hh.host, url: hh.url, name: hh.name, web: true, official: !!hh.official, exact: hh.how === 'code' || hh.how === 'ean', proof: (hh.how === 'ean' ? 'ίδιο EAN' : hh.how === 'code' ? 'ίδιος κωδικός' : 'ίδιο προϊόν') + (hh.official ? ', επίσημο site της μάρκας' : ', internet') };
          const safe = safeWitness(p, w);
          if (!safe) continue;
          for (const u0 of (hh.images || []).slice(0, hh.official && w.exact ? 8 : 4)) {
            // (a short file name has no «maker's file» key: the address itself is its key — never dropped silently)
            const u = fullImage(u0); const k = imageKey(u) || String(u).split('?')[0].toLowerCase();
            if (!u || !k || (p.images || []).some((x) => sameImage(x, u)) || otherColourPhoto(p, u)) continue;
            const e = byKey.get(k) || { u, shops: [] };
            if (!e.shops.some((x) => x.shop === w.shop)) e.shops.push(w);
            if (safe === 'maybe') e.weak = true;
            // (a photo the page itself ties to OUR variant, or a page of one colour — ours: as sure as a photo of one shop gets)
            if (w.exact && (hh.imgHow === 'variant' || hh.imgHow === 'page')) e.tied = true;
            byKey.set(k, e);
            if (!pctx.has(u)) pctx.set(u, { title: hh.name || '', proof: hh.how === 'ean' ? 'ean' : hh.how === 'code' ? 'sku' : 'words', exact: !!w.exact, src: hh.host });
          }
        }
        let best = [...byKey.values()].sort((a1, b1) => b1.shops.length - a1.shops.length)[0];
        // (29/11 master §5.5 — of the photo proposals of medium certainty only ~16% were approved) ONE shop only: proposed
        // only when its page is the same product by code / EAN AND the photo is tied to our variant; a shop measured as
        // «limited» for photos is never enough alone. Else no photo at all (better none than a wrong one)
        if (best && best.shops.length < 2) {
          const w0 = best.shops[0];
          const strong = !best.weak && !!w0.exact && (best.tied || !w0.web || w0.official) && trustOf(w0.url) !== 'limited';
          if (!strong) best = null;
        }
        if (best) {
          // the best photo, and the other views of the same product (as surely sourced as the best one)
          cand = [best.u].concat([...byKey.values()].filter((e) => e !== best && (e.shops.length >= Math.min(2, best.shops.length) || e.shops.some((w) => w.official && w.exact)) && !(e.weak && !best.weak)).sort((a1, b1) => b1.shops.length - a1.shops.length).map((e) => e.u)).slice(0, best.shops.some((w) => w.official) ? 8 : 5);
          const w0 = best.shops[0];
          const offSure = best.shops.some((w) => w.official && w.exact) && !best.weak && STRONG_KIND.has('official');
          imgSource = { kind: w0.official ? 'official' : w0.web ? 'web' : 'competitor', label: `Φωτογραφία του ίδιου προϊόντος στο ${w0.shop} (${w0.proof})`, url: w0.url };
          imgLevel = (best.shops.length >= 2 && !best.weak) || offSure ? 'high' : 'medium';
          for (const w of best.shops.slice(1)) imgAlso.push({ kind: w.official ? 'official' : w.web ? 'web' : 'competitor', label: `ίδια φωτογραφία στο ${w.shop}`, url: w.url });
          imgWhy = (offSure ? ` Φωτογραφία από το επίσημο site της μάρκας (${best.shops.find((w) => w.official).shop}).` : best.shops.length >= 2 ? ` Η ίδια φωτογραφία (ίδιο αρχείο) σε ${best.shops.length} καταστήματα: είναι του κατασκευαστή.` : ' Είναι φωτογραφία άλλου καταστήματος: δες ότι είναι του κατασκευαστή (χωρίς λογότυπο καταστήματος) πριν την έγκριση.') + ((p.images || []).length ? ' Προστίθεται δίπλα στην υπάρχουσα: δες ότι δεν είναι η ίδια λήψη.' : '');
        }
      }
      // every candidate looked at on its own (lib/photocheck.js): another colour / edition, an accessory, the box, a size
      // chart / banner, a duplicate, a thumbnail — left out with why; the right ones first, the box last; a person's answer wins
      const fresh = cand.filter((u) => !(p.images || []).some((x) => sameImage(x, u)) && !onSite.has(PC.keyOf(u)) && !otherColourPhoto(p, u));
      const g = PC.gallery(p, fresh.map((u) => Object.assign({ u }, pctx.get(u) || {})), { checks: C.photoChecks[key] || {} });
      // the AI's eyes (role «Όραση», when installed): only more doubt — a «right» photo it saw differently → «look at it»
      const seen = C.photoVision[key] || {};
      // (1/12) a photo that is no longer on its shop (404) is not proposed: a broken image on our site helps nobody
      // (… or a «photo» address that answers with a web page — soft 404; 1/12 audit)
      // (14/12) what the AI said about the same picture under another address counts too (lib/photocheck.lookup)
      const seenOf = (u) => PC.lookup(seen, u);
      g.take = g.take.filter((r) => { const v = seenOf(r.u); return !(v && (v.error === 'image_gone' || v.error === 'image_not_image')); });
      for (const r of g.take) if (!extraImgs.some((x) => sameImage(x, r.u))) extraImgs.push(r.u);
      g.take = g.take.map((r) => { const v = seenOf(r.u); const r2 = v && !v.error && !r.person ? PC.withVision(r, { alone: !!v.alone, category: v.category, same_model: v.same_model, same_colour: v.same_colour, other_version: v.other_version, same_product_or_kind: v.kind, why: v.why, model: v.model }) : r; return r2.ai || r2.person ? r2 : Object.assign({}, r2, { aiNot: true }); });
      photoRows = g.take; photoLeft = g.left;
      if (g.take.some((r) => r.category !== 'right')) imgLevel = 'medium';
      // the same photo file at a shop with the same product: a second witness for the supplier's photos
      if (imgSource && imgSource.kind !== 'competitor') for (const w of wit) { const k = imageKey(fullImage(w.img)); if (k && extraImgs.some((u) => imageKey(u) === k) && !imgAlso.some((x) => x.label.endsWith(w.shop))) imgAlso.push({ kind: 'competitor', label: `ίδια φωτογραφία στο ${w.shop}`, url: w.url }); }
      if (imgAlso.length && imgLevel === 'medium' && imgSource && imgSource.kind !== 'competitor') imgLevel = 'high';
      // (1/12 audit: «the AI saw another colour» was raised back to «sure» by a second witness, and then bulk-approved) the
      // AI's doubt only adds doubt: such a set stays «for a look»
      if (g.take.some((r) => r.ai && r.category !== 'right' && !r.person)) imgLevel = 'medium';
    }
    // a rejected photo proposal with nothing new since: it stays visible in «Απορρίφθηκαν» (with «Αναίρεση»), as decided
    if (!stickyImg && !extraImgs.length && dImg && dImg.status === 'rejected' && Array.isArray(dImg.to) && dImg.to.some((u) => !onSite.has(PC.keyOf(u)))) {
      add(Object.assign({}, base, { field: 'images', from: p.images || [], to: dImg.to, photos: dImg.photos || [], why: `Απορρίφθηκε ${String(dImg.at || '').slice(0, 10)}: αυτές οι φωτογραφίες δεν ξαναπροτείνονται («Αναίρεση» για να ξαναμπούν).`, source: dImg.src0 || { kind: 'web', label: 'Όπως απορρίφθηκε' }, level: 'medium' }));
    }
    if (extraImgs.length) {
      add(Object.assign({}, base, { photos: photoRows.slice(0, 8).map((r) => Object.assign({ u: r.u, category: r.category, label: r.label, why: r.why, src: r.src, person: !!r.person }, r.ai ? { ai: r.ai } : r.aiNot ? { aiNot: true } : {})), photosLeft: photoLeft.slice(0, 8).map((r) => ({ u: r.u, category: r.category, label: r.label, why: r.why, src: r.src, of: r.of || '' })), siteDups: siteDupsOf(p.images), field: 'images', from: p.images || [], to: (p.images || []).concat(extraImgs).slice(0, 6), why: ((p.images || []).length ? 'Μόνο μία φωτογραφία: περισσότερες όψεις = περισσότερες πωλήσεις.' : 'Δεν έχει φωτογραφία: χωρίς αυτή δεν πουλάει και το Google Shopping το απορρίπτει.') + imgWhy, source: imgSource, sources: imgAlso, level: imgLevel }));
    }
    if (need.brand) {
      // votes: the supplier (its list or page) and every shop with the same product; a brand the shop already uses wins
      const votes = new Map();
      const vote = (raw, src, weight) => { const b = brandName(raw, C.brands); if (!b) return; const e = votes.get(b.key) || { name: b.name, known: b.known, n: 0, srcs: [] }; e.n += weight; e.srcs.push(src); votes.set(b.key, e); };
      if (found && found.data && found.data.brand) vote(found.data.brand, found.src, found.src.level === 'high' ? 2 : 1);
      for (const w of wit) if (w.brand && !w.byWords) vote(w.brand, { kind: 'competitor', label: `${w.shop} (${w.proof})`, url: w.url }, 1);
      for (const hh of webHits(C, site, p)) if (hh.brand && (hh.how === 'code' || ((hh.official || hh.supplier) && hh.how === 'ean'))) vote(hh.brand, hh.official ? { kind: 'official', label: `${hh.host} (επίσημο site της μάρκας)`, url: hh.url } : hh.supplier ? { kind: 'supplier', label: `${hh.host} (αντιπρόσωπος, ίδιο προϊόν)`, url: hh.url } : { kind: 'web', label: `${hh.host} (ίδιος κωδικός, internet)`, url: hh.url }, hh.official && STRONG_KIND.has('official') ? 2 : 1);
      const ranked = [...votes.values()].sort((a1, b1) => b1.n - a1.n);
      // (31/12) a brand the shop does not know, from ONE shop, that the title does not say either («AUTOLITE» for a head lamp
      //  APOLLON): a coincidence of codes more often than a brand — not proposed until a second source says it
      const tkey = U.foldKey(p.name);
      const top = ranked[0] && !ranked[0].known && ranked[0].n < 2 && !U.foldKey(ranked[0].name).split(/[^A-Z0-9Α-Ω]+/).some((w) => w.length >= 3 && tkey.includes(w)) ? null : ranked[0];
      // two sources that disagree (and neither is clearly ahead): nothing is proposed — a wrong brand is worse than none
      if (top && !(ranked[1] && ranked[1].n >= top.n)) {
        // a shop with WooCommerce «Brands»: the importer takes a «Brands» column (WooCommerce documentation, checked 24/11
        // — it used to have none); a shop with a «Κατασκευαστής» attribute: only where it does not touch other attributes
        const exportable = !attrBrands || (p.type === 'simple' && !(p.attrs || []).length);
        const sure = top.n >= 2 && (top.known || top.srcs.some((x) => x.kind === 'supplier' || STRONG_KIND.has(x.kind)));
        add(Object.assign({}, base, { field: 'brand', from: '', to: top.name, why: 'Χωρίς μάρκα: η μάρκα μπαίνει στα φίλτρα, στο Google και συνδέει το προϊόν με τον αντιπρόσωπο.' + (top.srcs.length > 1 ? ` Συμφωνούν ${top.srcs.length} πηγές.` : '') + (top.known ? '' : ' (Νέα μάρκα για το κατάστημα: έλεγξε τη γραφή.)') + (exportable ? (attrBrands ? '' : ' (Μπαίνει στο αρχείο στη στήλη «Brands» του WooCommerce.)') : ' (Δεν μπαίνει στο αρχείο: το προϊόν έχει ήδη ιδιότητες/μεγέθη — βάλ’ τη από τη μαζική επεξεργασία.)'), source: top.srcs[0], sources: top.srcs.slice(1), level: sure ? 'high' : 'medium', exportable }));
      }
    }
    // (30/11 §2) a brand field proven wrong / misspelled → the right one (lib/brands.js), never from spelling alone
    else if (p.brand && C.brandFix && C.brandFix.has(key) && !ignoredIn(site + '-brandfix')) {
      const bf = C.brandFix.get(key);
      if (U.foldKey(bf.to) !== U.foldKey(p.brand)) add(Object.assign({}, base, { field: 'brand', ign: [site + '-brandfix'], from: p.brand, to: bf.to, why: bf.why + (bf.refused ? ` · ΠΡΟΣΟΧΗ: την ίδια αλλαγή την απέρριψες ήδη σε ${bf.refused} προϊόν${bf.refused > 1 ? 'τα' : ''} — δες αν ισχύει εδώ` : ''), source: { kind: 'rule', label: 'Μητρώο μαρκών + στοιχεία του ίδιου του προϊόντος', url: (bf.sources || [])[0] || '' }, sources: (bf.sources || []).slice(1, 4).map((u) => ({ kind: 'web', label: 'πηγή: ' + (U.siteOf(String(u).replace(/^https?:\/\//, '').split('/')[0]) || 'σύνδεσμος'), url: u })), level: bf.level, conf0: bf.conf, exportable: !attrBrands || (p.type === 'simple' && !(p.attrs || []).length) }));
    }
    const copy = copiedFrom(C, site, p);
    const junk = junkSku(p.sku) || copy;
    if (!String(p.sku || '').trim() || junk) {
      // Code: our other site → the supplier's list → the shops with the same product (their maker's code). A «code»
      // that is the date of a copy (Mora-1755379572) is replaced only by a code that sources show — never «cleaned»
      // into what is left of it («Mora» is the brand, not a code).
      const cv = new Map();
      const addCode = (raw, src, weak) => { const c = codeOf(raw, p.type === 'variable'); if (!c) return; const k = U.normSku(c); const e = cv.get(k) || { code: c, srcs: [], weak: false }; if (!e.srcs.some((x) => x.label === src.label)) e.srcs.push(src); if (weak) e.weak = true; cv.set(k, e); };
      if (twin && twin.sku && !junkSku(twin.sku)) addCode(twin.sku, { kind: 'twin', label: 'Από το ' + s.sites[other].name, url: twin.url }, false);
      if (found && found.data && found.data.code) addCode(found.data.code, found.src, found.src.level !== 'high');
      for (const w of wit) { if (!w.code || !safeWitness(p, w)) continue; addCode(w.code, { kind: 'competitor', label: `${w.shop} (${w.proof})`, url: w.url }, w.byWords || !w.exact); }
      // …and the shops of the internet that show the same product (searched for the products without a code)
      // (the maker's code of their page when it gives one; a shop's own code alone is weaker: it may be theirs only)
      // (10/12) the brand's OFFICIAL site: its code of the SAME product (by EAN / code, our colour) is the maker's own
      for (const h of webHits(C, site, p)) { const raw = h.mpn || h.code; if (!raw || !sameColours(p.name, h.name) || h.match === 'code') continue; const off = h.official && ['ean', 'code'].includes(h.how); addCode(raw, off ? { kind: 'official', label: `${h.host} (επίσημο site της μάρκας, κωδικός κατασκευαστή)`, url: h.url } : h.supplier ? { kind: 'supplier', label: `${h.host} (αντιπρόσωπος, ίδιο προϊόν)`, url: h.url } : { kind: 'web', label: `${h.host} (ίδιο προϊόν στο internet${h.mpn ? ', κωδικός κατασκευαστή' : ''})`, url: h.url }, !(off && STRONG_KIND.has('official'))); }
      const ranked = [...cv.values()].sort((a1, b1) => b1.srcs.length - a1.srcs.length);
      const top = ranked[0];
      // two different codes with the same support: nothing (a wrong code is worse than none)
      // replacing a code that is there (the date of a copy): two independent sources at least
      let added = false;
      const warnCopy = (found0) => {
        added = true;
        // what the sources say (the supplier first, then the shops): when it is a code another product of ours has, both are said
        const holder = found0 && C.skuOwner[site].get(U.normSku(found0.code));
        const srcTxt = found0 ? ` Οι πηγές (${found0.srcs.map((x) => x.label).slice(0, 3).join(' · ')}) δείχνουν «${found0.code}»` + (holder && holder.id !== p.id ? `, όμως αυτόν τον έχει ήδη το «${holder.name}»: ένα από τα δύο προϊόντα έχει λάθος κωδικό — έλεγξέ τα μαζί.` : '.') : '';
        // (a copied code: nothing replaces it without proof, but it is said — its sizes must never get it as «the product's code»)
        const mk = require('./market');
        const inTitle = U.collapse(p.name).split(' ').filter((w) => /\d/.test(w) && /[A-Z]/i.test(w) && mk.codeBase(w) && U.normSku(w) !== U.normSku(p.sku)).slice(0, 2);
        add(Object.assign({}, base, { field: 'sku', from: p.sku, to: 'ο πραγματικός κωδικός (χειροκίνητα)', exportable: false, why: `Ο κωδικός «${p.sku}» είναι ο κωδικός άλλου προϊόντος (${copy.sku} — ${copy.name}) με «-${String(p.sku).split('-').pop()}»: το προϊόν αντιγράφηκε από εκείνο και κράτησε τον κωδικό του. Δεν μπαίνει ούτε στα μεγέθη/χρώματα.` + (inTitle.length ? ` Ο τίτλος γράφει «${inTitle.join(' ')}»: αν είναι ο κωδικός του κατασκευαστή, γράψ' τον στο προϊόν (και βγάλ' τον από τον τίτλο).` : '') + (srcTxt || ' Δεν βρέθηκε ακόμα πηγή (αντιπρόσωπος ή ≥2 καταστήματα) για τον σωστό.'), source: { kind: 'site', label: 'Από τα δεδομένα του site (αντιγραμμένος κωδικός)' }, level: 'medium' }));
      };
      if (top && junk && top.srcs.filter((x) => x.kind !== 'twin').length < 2 && !top.srcs.some((x) => x.kind === 'twin' || x.kind === 'supplier' || (x.kind === 'official' && STRONG_KIND.has('official')))) { if (copy) warnCopy(top); /* else: an uncertain finding, shown in the product's quality report */ }
      else if (top && !(ranked[1] && ranked[1].srcs.length >= top.srcs.length) && !C.skus[site].has(U.normSku(top.code))) {
        const fromUs = top.srcs.some((x) => x.kind === 'twin' || x.kind === 'supplier' || (x.kind === 'official' && STRONG_KIND.has('official')));
        // sure: our own other site, a sure supplier source, or two shops that give the same code on their own
        let sure = top.srcs.some((x) => x.kind === 'twin') || (fromUs && !top.weak) || top.srcs.length >= 2;
        // the title names another code of the same shape (… MK II 7664 / code 7265): one of the two is wrong
        const mk = require('./market');
        const cb = mk.codeBase(top.code);
        const clash = cb && U.collapse(p.name).split(' ').map((x) => mk.codeBase(x)).find((x) => x && x.shape === cb.shape && x.base !== cb.base && !(x.run && cb.run && x.run === cb.run));
        if (clash) sure = false;
        // (10/12) the brand's official site gives another code: never «sure» against it
        if (ranked.slice(1).some((e) => e.srcs.some((x) => x.kind === 'official'))) sure = false;
        const ev = p.type === 'variable' ? variationCodes(C, site, p, top.code) : [];
        const vars = p.type === 'variable' ? ev.concat(unifyCodes(C, site, p, top.code, ev)) : [];
        added = true;
        add(Object.assign({}, base, { field: 'sku', from: junk ? p.sku : '', to: top.code, vars, why: (copy ? `Ο κωδικός «${p.sku}» είναι ο κωδικός άλλου προϊόντος (${copy.sku} — ${copy.name}) με «-${String(p.sku).split('-').pop()}»: αντιγράφηκε από εκεί. ` : junk ? `Ο κωδικός «${p.sku}» δεν είναι κωδικός (έχει στο τέλος την ώρα αντιγραφής του προϊόντος). ` : 'Χωρίς κωδικό: χωρίς αυτόν δεν γίνεται αντιστοίχιση με τιμοκαταλόγους, ανταγωνιστές και Google.') + (top.srcs.length > 1 ? ` Τον ίδιο κωδικό δίνουν ${top.srcs.length} πηγές.` : '') + (clash ? ` Ο τίτλος γράφει άλλον κωδικό (${clash.base}): ποιος είναι ο σωστός;` : sure ? '' : ' Αβέβαιο εύρημα — μία μόνο πηγή (ίσως κωδικός του καταστήματος, όχι του κατασκευαστή): χρειάζεται χειροκίνητη επιβεβαίωση.') + (vars.length ? ` Μαζί παίρνουν κωδικό και ${vars.length} μεγέθη/χρώματα.` : ''), source: top.srcs[0], sources: top.srcs.slice(1), level: sure ? 'high' : 'medium' }));
      }
      if (copy && !added) warnCopy(top);
    } else if (p.type === 'variable') {
      // the product has a code, some of its sizes / colours do not (or have a date of a copy, or the same code twice)
      const vars = variationCodes(C, site, p, String(p.sku).trim());
      // only codes other shops show for that very size / colour (two sites at least): never made from ours
      const hostsOf = (v) => v.srcs.map((x) => x.host);
      // the rest: one code for the whole product (no code made of ours — the size / colour shows the product's code)
      const unify = unifyCodes(C, site, p, String(p.sku).trim(), vars);
      if (unify.length && !vars.length) add(Object.assign({}, base, { field: 'varsku', from: unify.map((v) => ({ label: v.label, sku: v.was })), to: unify.map((v) => ({ label: v.label, sku: '' })), vars: unify,
        why: `Ένας ενιαίος κωδικός για όλο το προϊόν (${p.sku}): ${unify.length === 1 ? 'ένα μέγεθος/χρώμα έχει' : unify.length + ' μεγέθη/χρώματα έχουν'} κωδικό που δεν είναι πραγματικός (${unify.slice(0, 2).map((v) => v.was).join(', ')}${unify.length > 2 ? '…' : ''}: αυτόματος αριθμός αντιγραφής, διπλός, ή ο κωδικός του προϊόντος με το μέγεθος στο τέλος). Μένουν χωρίς δικό τους κωδικό και δείχνουν τον κωδικό του προϊόντος. Δικός τους κωδικός μόνο όταν τον δείχνουν ≥2 άλλα καταστήματα για ακριβώς αυτό το μέγεθος/χρώμα.`,
        source: { kind: 'rule', label: 'Κανόνας του καταστήματος: ένας κωδικός ανά προϊόν' }, level: 'high' }));
      if (vars.length) add(Object.assign({}, base, { field: 'varsku', from: vars.filter((v) => v.was).map((v) => ({ label: v.label, sku: v.was })).concat(unify.map((v) => ({ label: v.label, sku: v.was }))), to: vars.map((v) => ({ label: v.label, sku: v.sku })).concat(unify.map((v) => ({ label: v.label, sku: '' }))), vars: vars.concat(unify), why: `${vars.length === 1 ? 'Ένα μέγεθος/χρώμα' : vars.length + ' μεγέθη/χρώματα'} χωρίς σωστό κωδικό: τον ίδιο κωδικό για ακριβώς αυτό το μέγεθος/χρώμα δείχνουν ${[...new Set(vars.flatMap(hostsOf))].length} ανεξάρτητα καταστήματα (${[...new Set(vars.flatMap(hostsOf))].slice(0, 3).join(', ')}).` + (vars.some((v) => v.was) ? ` (Οι τωρινοί «${vars.find((v) => v.was).was}…» είναι αυτόματοι αριθμοί ή διπλοί.)` : ''), source: { kind: 'web', label: vars[0].srcs[0].host + ' (ίδιο μέγεθος/χρώμα)', url: vars[0].srcs[0].url }, sources: vars[0].srcs.slice(1).map((x) => ({ kind: 'web', label: x.host + ' (ίδιο μέγεθος/χρώμα)', url: x.url })), level: 'high' }));
    }
    if (p.type === 'simple' && !p.ean) {
      // EAN: from the supplier (sure source) and from the shops with the same product; different EANs → nothing
      const gv = new Map();
      if (found && found.data && found.src.level === 'high') { const g = validGtin(found.data.ean); if (g) gv.set(g, [found.src]); }
      let weak = false;
      for (const w of wit) { const safe = !w.byWords && safeWitness(p, w); if (!safe) continue; const g = validGtin(w.ean); if (!g) continue; if (!gv.has(g)) gv.set(g, []); if (!gv.get(g).some((x) => x.label.startsWith(w.shop))) { gv.get(g).push({ kind: 'competitor', label: `${w.shop} (${w.proof})`, url: w.url }); if (safe === 'maybe') weak = true; } }
      // (1/12 audit) from the internet only a page of the SAME variant gives an EAN: never «same code, titles differ», never a
      // price comparison / marketplace, and a page matched by words only (our title naming no colour) is a weak witness
      for (const h of webHits(C, site, p)) { const g = validGtin(h.ean); if (!g || h.match === 'code' || h.cls === 'compare' || h.cls === 'marketplace' || !sameColours(p.name, h.name)) continue; if (!['ean', 'code'].includes(h.how) && !require('./market').coloursOf(p.name).size && require('./market').coloursOf(h.name).size) weak = true; /* (the shop names a colour, ours none: maybe another variant's EAN — rule 6) */ if (!gv.has(g)) gv.set(g, []); if (!gv.get(g).some((x) => x.label.startsWith(h.host))) gv.get(g).push(h.official && ['ean', 'code'].includes(h.how) ? { kind: 'official', label: `${h.host} (επίσημο site της μάρκας)`, url: h.url } : h.supplier ? { kind: 'supplier', label: `${h.host} (αντιπρόσωπος, ίδιο προϊόν)`, url: h.url } : { kind: 'web', label: `${h.host} (ίδιο προϊόν στο internet)`, url: h.url }); }
      if (gv.size === 1) {
        const [g, srcs] = [...gv][0];
        const sure = srcs.some((x) => x.kind === 'supplier') || (srcs.some((x) => x.kind === 'official' && STRONG_KIND.has('official')) && !weak) || (srcs.length >= 2 && !weak);
        add(Object.assign({}, base, { field: 'gtin', proof: eanProof(srcs, weak), gs1: gs1Of(g), from: '', to: g, why: 'Το EAN βοηθά το Google Shopping να δείξει το προϊόν (σωστό ψηφίο ελέγχου).' + (srcs.length > 1 ? ` Το ίδιο EAN σε ${srcs.length} πηγές.` : sure ? '' : ' Μία μόνο πηγή: κατάστημα με το ίδιο προϊόν.') + (weak ? ' Ο τίτλος μας δεν λέει χρώμα: αν το προϊόν έχει πολλά χρώματα, κάθε χρώμα έχει δικό του EAN — έλεγξέ το.' : ''), source: srcs[0], sources: srcs.slice(1), level: sure ? 'high' : 'medium' }));
      }
    }
  // prices: the two sites must agree (the reference site wins)
  const it = C.price.get(key);
  if (it && it.fix && Number(it.fix.regular) > 0 && !ignoredIn('x-price')) {
    add({ site: it.site, pid: it.id, name: it.name, img: it.img, url: it.url, sku: it.sku, type: it.type, field: 'price', ign: ['x-price'], from: { price: it.site === 'st' ? it.stPrice : it.sfPrice }, to: { regular: Number(it.fix.regular), sale: Number(it.fix.sale) || 0, srcId: it.srcId }, why: `Διαφορετική τιμή στα δύο sites (${it.why}). Σωστή είναι του ${settings.all().sites[settings.all().master === 'st' ? 'st' : 'sf'].name}.`, source: { kind: 'rule', label: 'Η τιμή του κεντρικού site' }, level: 'high' });
  }
  // The ads site follows the main site: the same product there (if it may be there) gets the approved change by itself
  if (site === 'sf' && list.length) {
    const sid = C.L.sfToSt.get(p.id);
    const sp = sid != null ? oById.get(sid) : null;
    if (sp && sp.type !== 'variation' && sp.status !== 'draft' && sp.status !== 'private' && !C.banned.has(sid)) {
      let any = false;
      for (const c of list) if (MIRROR.includes(c.field)) { c.twin = sid; any = true; }
      if (any) C.tw.set(sid, { name: sp.name, img: sp.thumb || (sp.images || [])[0] || '', url: sp.url, sku: sp.sku, type: sp.type });
    }
  }
  return list;
}

/** How complete a product is, 0..1 for each of: description, photos, brand, short description, title, code. */
function qualityVec(p, s) {
  const n = contentNeeds(p, s);
  const desc = textInfo(p).len;
  const imgs = (p.images || []).length;
  return [
    n.desc ? (desc >= 80 && !n.english ? 0.4 : 0) : 1,
    imgs >= 2 ? 1 : imgs === 1 ? 0.5 : 0,
    p.brand ? 1 : 0, n.short ? 0 : 1,
    /^[Α-Ω]/.test(U.greekUpper(p.name)) && p.name.length <= (s.longTitle || 110) && !/[a-zά-ώ]/.test(p.name) ? 1 : 0,
    p.sku ? 1 : 0,
  ];
}

/** All the proposals, in slices (a generator: run in one go by proposals(), in the background by rebuild()). */
function* proposalsGen() {
  const catalog = require('./catalog');
  try { yield* require('./sitewords').warmGen(catalog.SITES.filter((s) => catalog.load(s).syncedAt), require('./market').results()); } catch (_) { /* made with the context, as before */ }
  const C = buildCtx({ later: true });
  yield;
  // (31/12) the two heavy readings behind the brands and the categories, in slices too (1–1,5″ in one piece each)
  try { yield* require('./brands').auditWarm(); } catch (_) { /* brandFixes says it */ }
  C.brandFix = brandFixes();
  yield;
  for (const site of catalog.SITES) if (C.sites[site]) { try { yield* require('./catpredict').warmGen(site); } catch (_) { /* without category proposals, as before */ } }
  const byProduct = new Map(), qv = new Map(), q = {};
  for (const site of catalog.SITES) {
    const S = C.sites[site];
    if (!S) continue;
    const acc = q[site] = { n: 0, total: 0, parts: [0, 0, 0, 0, 0, 0] };
    for (const p of S.cat.products) {
      if (p.type === 'variation' || p.status === 'draft' || p.status === 'private') continue;
      yield;
      const key = site + ':' + p.id;
      const list = proposalsFor(site, p, C);
      if (list.length) byProduct.set(key, list);
      if (site === 'st' && C.banned.has(p.id)) continue; // not counted in the quality of the ads site
      const v = qualityVec(p, C.s);
      qv.set(key, v);
      acc.n++;
      for (let i = 0; i < 6; i++) { acc.parts[i] += v[i]; acc.total += v[i] * QW[i]; }
    }
  }
  // one EAN belongs to one product: an EAN proposed for two of ours (or for one we sell under another code) is dropped
  const seenG = new Map();
  // (the same product on our two sites is one product)
  const one = (k) => { const [st, id] = k.split(':'); const sfId = st === 'st' ? C.L.stToSf.get(Number(id)) : null; return sfId != null ? 'sf:' + sfId : k; };
  // …and so does a code (SKU): one proposed for two of our products is dropped from both
  // (23/12, B213) …but never what a PERSON wrote or approved: it left the list without a word, and never reached a file —
  // enough that the research proposed the same code for a similar product. It stays; two approved ones: exportGate says so
  const decided = (c) => { if (c.manual) return true; const d = C.dec[`${c.site}:${c.pid}:${c.field}`]; return !!d && (d.status === 'approved' || d.status === 'exported') && d.hash === hashOf(c.to); };
  for (const [k, list] of byProduct) for (const c of list) if (c.field === 'gtin' || c.field === 'sku') { const id = c.field + ':' + (c.field === 'sku' ? U.normSku(c.to) : c.to); const a = seenG.get(id) || []; a.push(k); seenG.set(id, a); }
  for (const [id, keys] of seenG) if (new Set(keys.map(one)).size > 1) { const field = id.split(':')[0]; for (const k of keys) { const l = (byProduct.get(k) || []).filter((c) => c.field !== field || decided(c)); if (l.length) byProduct.set(k, l); else byProduct.delete(k); } }
  return { at: U.nowIso(), cacheAt: C.ec.at || null, byProduct, tw: C.tw, q, qv, rev: 0, C };
}
function proposals() {
  if (prop && (!dirty || lazy)) return prop;
  dirty = false;
  const P = bg.drainSync(proposalsGen());
  delete P.C; ctx = null; // the working context points into the catalogs: not kept
  prop = P;
  return prop;
}
/** Build again in slices (the program keeps answering); the old result is used until the new one is whole. */
let building = 0;          // a rebuild in slices is running
const touched = new Set(); // products a person changed while it ran (its context was read before): done again on its result
async function rebuild() {
  dirty = false;
  building++;
  let P;
  try { P = await bg.drain(proposalsGen()); } finally { building--; }
  delete P.C; ctx = null;
  prop = P;
  if (touched.size && !building) { const keys = [...touched]; touched.clear(); refreshProducts(keys); }
  return P;
}
/**
 * Products again (a person's change, a new source page, a translation): the rest stays as it is, ONE context for all.
 * (8/12) Also while the whole result waits to be built again (the internet research marks it, built every 10 minutes):
 * the person's click shows at once, not 10 minutes later — and a product changed during a rebuild is done again on
 * the rebuild's result (its context was read before the change). keys: [[site, id]] or 'site:id'.
 */
function refreshProducts(keys) {
  const catalog = require('./catalog');
  if (!prop || (dirty && !lazy)) { if (!lazy) proposals(); return; }
  const list = [];
  for (const k of [].concat(keys || [])) { const [s0, id0] = Array.isArray(k) ? k : String(k).split(':'); if (Number(id0)) list.push([s0 === 'st' ? 'st' : 'sf', Number(id0)]); }
  if (!list.length) return;
  if (building) for (const [s0, id0] of list) touched.add(s0 + ':' + id0);
  const C = buildCtx(); // made for these products and let go (a rare action of a person)
  for (const [site, pid] of list) {
    const p = C.sites[site] && catalog.byId(site).get(pid);
    if (!p || p.type === 'variation') continue;
    const l = proposalsFor(site, p, C);
    if (l.length) prop.byProduct.set(site + ':' + pid, l); else prop.byProduct.delete(site + ':' + pid);
  }
  for (const [k, v] of C.tw) prop.tw.set(k, v);
  prop.rev++;
}
function refreshProduct(site, pid) { refreshProducts([[site, pid]]); }
/** For keeping the result over a restart (it is only calculated again when the data changes). */
function forSave() {
  if (!prop) return null;
  const items = [];
  for (const l of prop.byProduct.values()) for (const c of l) items.push(c);
  return { v: 2, at: prop.at, cacheAt: prop.cacheAt, items, tw: [...prop.tw], q: prop.q, qv: [...prop.qv].map(([k, v]) => [k].concat(v)) };
}
function setSaved(o) {
  if (!o || o.v !== 2 || !Array.isArray(o.items) || !o.q) return false;
  const byProduct = new Map();
  for (const c of o.items) { const k = c.site + ':' + c.pid; const l = byProduct.get(k); if (l) l.push(c); else byProduct.set(k, [c]); }
  prop = { at: o.at, cacheAt: o.cacheAt || null, byProduct, tw: new Map(o.tw || []), q: o.q, qv: new Map((o.qv || []).map((r) => [r[0], r.slice(1)])), rev: 0 };
  memo = null; ctx = null;
  return true;
}

/**
 * The proposals with the decisions (and the "ignore" marks) laid over them: what every screen and file uses.
 * Light: a pass over the proposals, done again only after a decision.
 */
function compute() {
  const P = proposals();
  const dv = store.ver(KEY), iv = store.ver('ignored');
  if (memo && memo.P === P && memo.rev === P.rev && memo.dv === dv && memo.iv === iv) return memo;
  const dec = decisions();
  const ign = require('./checks').ignored();
  const sets = new Map();
  const ignored = (id, key) => { let st = sets.get(id); if (st === undefined) { st = ign[id] && ign[id].length ? new Set(ign[id]) : null; sets.set(id, st); } return !!st && st.has(key); };
  let out = [];
  const lead = [], leadKey = new Set();
  for (const [key, list] of P.byProduct) {
    for (const c0 of list) {
      if (c0.ign && c0.ign.some((id) => ignored(id, key))) continue;
      const c = Object.assign({}, c0);
      const d = dec[c.id];
      // The evidence/source hash can change while the proposed category stays identical. Compare the stored semantic
      // category value so a new source for the same category does not become a false contradiction.
      const sameValue = d && d.hash !== c.hash && sameDecisionValue(c, d);
      c.status = 'pending';
      // (29/11 master §3.4) the state of a decision, told apart:
      //   valid    — decided, and the proposal is still the same one
      //   manual   — the person's own value: never changed by itself; a newer, different finding is SHOWN (c.review)
      //   contra   — decided, but a newer proposal says something else: waiting again, WITH the earlier decision (c.prior)
      if (d && d.edited !== undefined && d.hash !== c.hash && ['approved', 'exported'].includes(d.status) && d.ack !== c.hash) {
        c.review = { at: d.at, by: d.by || '', to: c0.to, why: c0.why, source: c0.source || null, confidence: c0.confidence || 0, level: c0.level };
      }
      if (d && d.hash !== c.hash && !sameValue && d.edited === undefined && ['approved', 'exported', 'rejected'].includes(d.status)) {
        c.prior = { status: d.status, at: d.at, by: d.by || '', tv: d.tv !== undefined ? d.tv : c.field === 'images' && Array.isArray(d.to) ? require('./decisionlog').short(d.to) : undefined, raw: d.raw !== undefined ? d.raw : c.field === 'images' && Array.isArray(d.to) ? d.to : undefined, exportedAt: d.exportedAt || null };
      }
      if (d && (d.hash === c.hash || d.edited !== undefined || sameValue)) {
        c.status = d.status; c.at = d.at; c.by = d.by || '';
        if (d.why) c.why0 = d.why;
        if (d.edited !== undefined) { c.edited = true; c.to = d.edited; }
        // (D-14a) the same value written otherwise («Apu» for an approved «APU»): what was approved is what stands
        else if (sameValue && FOLD_FIELDS.has(c.field)) c.to = d.raw !== undefined ? d.raw : d.tv;
        // in the file, but the site read AFTER it still has the old value: the import did not happen (or did not take) —
        // back to «waiting», said so (seen 24/11: old changes stood as done while nothing changed on the site)
        if (d.status === 'exported' && d.exportedAt && syncedAfter(c.site, d.exportedAt)) { c.status = 'pending'; c.notApplied = d.exportedAt; }
        // codes approved before the rules of codes of 19/11 (no code made of ours; a size / colour has a real code or the
        // product's): never put in a file by that old approval — looked at again («παλιός κανόνας», asked 25/11)
        if ((c.field === 'sku' || c.field === 'varsku') && d.status === 'approved' && String(d.at || '') < CODE_RULES_FROM) { c.status = 'pending'; c.oldRule = d.at; }
        // (30/11 «αναθεώρησε όσα έχω εγκρίνει») approved on ONE independent shop (counted twice before: its catalog + its
        // internet page): the approval stays the person's, but it waits for a second shop (the research looks for it
        // first) or for the person to keep it again — it does not go into a file until then
        if (EVIDENCE_FIELDS.has(c.field) && d.edited === undefined && ['approved', 'exported'].includes(d.status) && c.indep != null && c.indep < 2 && !(c.source && STRONG_KIND.has(c.source.kind)) && !([].concat(c.sources || []).some((x) => x && STRONG_KIND.has(x.kind))) && d.ack !== c.hash) {
          c.weakProof = { indep: c.indep, same: c.sameShop || [], at: d.at };
        }
        // (1/12) the AI's shift looked at the approved title against its category and brand and found a contradiction:
        // said here for a look («Κράτα την έγκριση» hides it) — it never changes anything, and is never proof by itself
        if (c.field === 'name' && ['approved', 'exported'].includes(d.status) && d.ack !== c.hash) {
          try { const rv = require('./aishift').reviewOf(c); if (rv && rv.ok === false) c.aiDoubt = { why: rv.why, model: rv.model, at: rv.at }; } catch (_) { /* no review yet */ }
        }
      }
      // (1/12 review) the scale once more, now that an earlier decision / a newer finding / the AI's doubt is known
      c.certainty = require('./certainty').ofFix(c);
      out.push(c);
      if (c.twin != null && c.status !== 'rejected') { lead.push(c); leadKey.add(c.twin + ':' + c.field); }
    }
  }
  // The ads site follows the main site: what is approved for a product on SpecialForces is made, by itself, on the same
  // product of the ads site (no second approval, no second proposal). Not for what differs between the sites
  // (categories, prices), and never for products that are not allowed there.
  if (leadKey.size) {
    // the ads site's own proposal for the same field is dropped: the main site's change is the only one
    out = out.filter((c) => !(c.site === 'st' && leadKey.has(c.pid + ':' + c.field)));
    const sfName = settings.all().sites.sf.name;
    for (const c of lead) {
      if (c.status !== 'approved' && c.status !== 'exported') continue; // waits for the yes on the main site
      const sp = P.tw.get(c.twin);
      if (!sp) continue;
      const m = { site: 'st', pid: c.twin, name: sp.name, img: sp.img, url: sp.url, sku: sp.sku, type: sp.type, field: c.field, lazyFrom: true, to: c.to,
        why: `Ίδια αλλαγή με το ${sfName}: έγινε δεκτή εκεί, γίνεται αυτόματα και εδώ.`, source: { kind: 'mirror', label: 'Από το ' + sfName + ' (εγκεκριμένο)', url: c.url, level: 'high' }, level: 'high', mirrorOf: c.id };
      finish(m);
      const d = dec[m.id];
      m.status = d && d.hash === m.hash && (d.status === 'exported' || d.status === 'rejected') ? d.status : 'approved';
      if (d && d.hash === m.hash) { m.at = d.at; m.by = d.by || ''; }
      else { m.by = c.by || ''; m.at = c.at; }
      out.push(m);
    }
  }
  memo = { at: P.at, items: out, cacheAt: P.cacheAt, P, rev: P.rev, dv, iv };
  return memo;
}
// (14/12 «APU» → «Apu», D-14a) a text value that differs only in capitals / small letters, spaces or accents is the SAME
// value: never a contradiction, never a new card. Only plain-text fields (a description's wording is not folded).
const FOLD_FIELDS = new Set(['brand', 'name', 'sku', 'gtin']);
const foldValue = (v) => U.foldKey(String(v == null ? '' : v)).replace(/[^A-Z0-9Α-Ω]/g, '');
function sameText(a, b) { const x = foldValue(a); return !!x && x === foldValue(b); }
function sameDecisionValue(c, d) {
  if (!c || !d) return false;
  if (FOLD_FIELDS.has(c.field) && typeof c.to === 'string') {
    const prior = d.edited !== undefined ? d.edited : d.raw !== undefined ? d.raw : d.tv;
    return typeof prior === 'string' && sameText(prior, c.to);
  }
  if (c.field !== 'cats' || d.edited !== undefined) return false;
  const prior = d.raw !== undefined ? d.raw : d.to;
  const current = c.to;
  if (!prior || !current || typeof prior !== 'object' || typeof current !== 'object') return false;
  if (Number(prior.id) > 0 && Number(current.id) > 0) return Number(prior.id) === Number(current.id);
  const foldPath = (x) => U.foldKey(String(x && x.path || '')).replace(/[›>\\/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const a = foldPath(prior), b = foldPath(current);
  return !!a && a === b;
}
/** Was this site's catalog read again (15 minutes or more) after that moment? */
function syncedAfter(site, iso) {
  const cat = require('./catalog').load(site);
  const t = new Date(cat.syncedAt || 0).getTime();
  return t > 0 && t - new Date(iso).getTime() > 15 * 60000;
}
/** The value on the site now, for showing "before → after" (looked up only for what is shown). */
function withFrom(c) {
  if (!c.lazyFrom || c.from !== undefined) return c;
  const p = require('./catalog').byId(c.site).get(c.pid);
  const cur = p ? { name: p.name, desc: p.desc || '', short: p.short || '', images: p.images || [], brand: p.brand || '', gtin: '' }[c.field] : '';
  return Object.assign({}, c, { from: cur === undefined ? '' : cur });
}

/**
 * The earlier decision of a contradiction, said in full (29/11 master §3.2): what was decided (its value — from the
 * decision, or, for decisions older than 29/11, from the history of decisions), when, by whom, whether it is on the
 * site, and whether the new value differs at all. Only for the cards shown.
 */
function withPriors(cards) {
  const need = cards.some((cd) => cd.changes.some((c) => c.prior && c.prior.tv === undefined));
  let last = null;
  if (need) {
    last = new Map();
    try { for (const r of require('./decisionlog').recent({ n: 1000 })) if (!last.has(r.id) && (r.status === 'approved' || r.status === 'rejected')) last.set(r.id, r); } catch (_) { /* no history */ }
  }
  const DL = require('./decisionlog');
  for (const cd of cards) {
    cd.changes = cd.changes.map((c) => {
      if (!c.prior) return c;
      const p = Object.assign({}, c.prior);
      if (p.tv === undefined && last && last.has(c.id)) { const r = last.get(c.id); p.tv = r.to; p.raw = r.toRaw; }
      p.differs = p.tv !== undefined ? p.tv !== DL.short(c.to) : true;
      p.onSite = p.status === 'exported';
      // what the source of the NEW finding is worth for this field (lib/sources.js — measured, or «not measured yet»)
      try { const host = c.source && c.source.url ? U.hostOf(c.source.url) : ''; const f = host ? require('./sources').forField(host, c.field) : null; if (f) p.newSource = { host, level: f.level, low: f.low, n: f.n }; } catch (_) { /* fine */ }
      // what happens if the new one is taken
      p.consequence = p.onSite ? `Στο επόμενο αρχείο το «${c.label}» αλλάζει στο site από «${p.tv || '—'}» σε «${DL.short(c.to)}».` : p.status === 'approved' ? `Η εγκεκριμένη τιμή «${p.tv || '—'}» (δεν έχει μπει ακόμα σε αρχείο) αντικαθίσταται από «${DL.short(c.to)}».` : 'Η παλιά πρόταση είχε απορριφθεί· αυτή είναι νέα.';
      return Object.assign({}, c, { prior: p });
    });
  }
  return cards;
}

/** «Κράτα την παλιά απόφαση» of a contradiction: on the site already → the new proposal is refused; approved, not in a file → the earlier value stays as the person's own (it is a value of a field that can be written by hand) */
function keepPrior(id, by) {
  const c = compute().items.find((x) => x.id === id);
  if (!c || !c.prior) throw new Error('Δεν υπάρχει προηγούμενη απόφαση για αυτή την αλλαγή.');
  if (c.prior.status === 'exported' || c.prior.status === 'rejected') return decide([id], 'rejected', by);
  let raw = c.prior.raw;
  if (raw === undefined) { const r = (withPriors([{ changes: [c] }])[0].changes[0].prior || {}); raw = r.raw; }
  if (raw === undefined || raw === null || raw === '') throw new Error('Η παλιά τιμή αυτού του πεδίου δεν κρατήθηκε ολόκληρη: πάτα «Όχι» στη νέα πρόταση και γράψε την τιμή με το χέρι.');
  return decide([id], 'approved', by, c.field === 'cats' && raw && raw.id ? raw.id : raw);
}
// (29/11 master §11) why a proposal was refused, said by the person: what the learning and the sources' measure use
const REJECT_REASONS = { wrong_product: 'Λάθος προϊόν', wrong_colour: 'Λάθος χρώμα', wrong_variant: 'Λάθος παραλλαγή / έκδοση', bad_source: 'Κακή πηγή', bad_quality: 'Κακή ποιότητα', other: 'Άλλο' };
function setReason(id, reason, by) {
  if (!REJECT_REASONS[reason]) throw new Error('Άγνωστος λόγος.');
  let ok = false;
  store.update(KEY, {}, (d) => { if (d[id] && d[id].status === 'rejected') { d[id].why = reason; d[id].whyBy = by || ''; ok = true; } return d; });
  if (!ok) throw new Error('Ο λόγος γράφεται μόνο σε απορριμμένη αλλαγή.');
  return { ok: true };
}
/** «Κράτα τη δική μου» on a newer finding: the person's value stays; this finding is not shown again (until it changes). */
function ackReview(id) {
  const c = compute().items.find((x) => x.id === id);
  if (!c || !(c.review || c.weakProof || c.aiDoubt)) throw new Error('Δεν υπάρχει νέο εύρημα εδώ.');
  store.update(KEY, {}, (d) => { if (d[id]) d[id].ack = c.hash; return d; });
  invalidate();
  return { ok: true };
}
/** (30/11) The approved changes that stand on one independent shop: the research looks for a second one first. */
function weakList() { return compute().items.filter((c) => c.weakProof && c.status === 'approved').map((c) => ({ site: c.site, pid: c.pid, field: c.field, id: c.id })); }
/** «Δέξου το νέο»: the program's newer value instead of the person's (a decision of its own, in the history). */
function takeNew(id, by) {
  const c = compute().items.find((x) => x.id === id);
  if (!c || !c.review) throw new Error('Δεν υπάρχει νέο εύρημα εδώ.');
  store.update(KEY, {}, (d) => { if (d[id]) { delete d[id].edited; d[id].hash = ''; } return d; });
  memo = null;
  return decide([id], 'approved', by, null);
}
/**
 * «ΕΠΑΝΕΡΕΥΝΑ / ΕΛΕΓΧΟΣ ΞΑΝΑ» (29/11 master §3.3): the products of approved (and in-file) changes → what the internet
 * research should check again for each: only the fields that research can confirm (code, EAN, photos, brand, price)
 * — the rules (titles, categories, descriptions) are checked again by themselves at every computation. A product
 * researched AFTER its approvals, by today's rules and with enough coverage, is not searched again (unless full).
 * → { keys: [site:pid], needs: { key: [needs] }, skipped, rules }
 */
const RECHECK_NEED = { sku: 'sku', varsku: 'sku', gtin: 'ean', images: 'images', brand: 'brand', price: 'price' };
function recheckPlan(o) {
  const q = o || {};
  const cf = require('./codefind');
  const web = store.read(cf.KEY, null) || { products: {} };
  const want = new Set((q.ids || []).map(String));
  const keys = new Set((q.keys || []).map(String));
  const byKey = new Map();
  let rules = 0;
  for (const c of compute().items) {
    if (c.status !== 'approved' && c.status !== 'exported') continue;
    if (q.site && c.site !== q.site) continue;
    if (q.group && c.group !== q.group) continue;
    if (q.field && c.field !== q.field) continue;
    const k = c.site + ':' + c.pid;
    if ((want.size || keys.size) && !want.has(c.id) && !keys.has(k)) continue;
    const need = RECHECK_NEED[c.field];
    if (!need) { rules++; continue; }
    const e = byKey.get(k) || byKey.set(k, { needs: new Set(), at: '' }).get(k);
    e.needs.add(need);
    if (!e.at || String(c.at || '') > e.at) e.at = String(c.at || '');
  }
  const out = { keys: [], needs: {}, skipped: 0, rules };
  for (const [k, e] of byKey) {
    const r = (web.products || {})[k];
    const fresh = r && r.status && (Number(r.rv) || 1) >= cf.RESEARCH_VERSION && r.coverage === 'adequate' && String(r.runAt || r.at || '') > e.at;
    if (fresh && !q.full) { out.skipped++; continue; }
    out.keys.push(k); out.needs[k] = [...e.needs];
  }
  return out;
}

// ---------- quality score of the catalog (0–100 per product) ----------
// "Now" comes with the proposals (one pass over the catalog); "after" adds what the waiting fixes would complete.
function quality(site) {
  const m = compute();
  if (m.quality && m.quality[site]) return m.quality[site];
  const P = m.P, q = P.q[site] || { n: 0, total: 0, parts: [0, 0, 0, 0, 0, 0] };
  const fields = new Map();
  for (const c of m.items) if (c.site === site && c.status !== 'rejected') { let f = fields.get(c.pid); if (!f) fields.set(c.pid, f = new Set()); f.add(c.field === 'name' ? 'title' : c.field); }
  let gain = 0;
  for (const [pid, f] of fields) {
    const v = P.qv.get(site + ':' + pid);
    if (!v) continue;
    for (let i = 0; i < 5; i++) if (f.has(QK[i])) gain += (1 - v[i]) * QW[i];
  }
  const n = q.n || 1;
  const pct = (i) => Math.round((q.parts[i] / n) * 100);
  const res = {
    site, products: q.n, score: Math.round(q.total / n), after: Math.round((q.total + gain) / n),
    parts: [
      { key: 'desc', label: 'Περιγραφή', pct: pct(0), weight: QW[0] }, { key: 'images', label: 'Φωτογραφίες (2+)', pct: pct(1), weight: QW[1] },
      { key: 'title', label: 'Τίτλος σωστός', pct: pct(4), weight: QW[4] }, { key: 'brand', label: 'Μάρκα', pct: pct(2), weight: QW[2] },
      { key: 'short', label: 'Σύντομη περιγραφή', pct: pct(3), weight: QW[3] }, { key: 'sku', label: 'Κωδικός (SKU)', pct: pct(5), weight: QW[5] },
    ],
  };
  (m.quality = m.quality || {})[site] = res;
  return res;
}

// ---------- the screen ----------
// (10/12 «ενσωμάτωσε έξυπνα τις διορθώσεις, ωραία φίλτρα») the filters of the screen and how many each leaves
const CERT_ORDER = ['confirmed', 'high', 'medium', 'low', 'conflicting', 'insufficient'];
const CERTS = { confirmed: 'Επιβεβαιωμένο', high: 'Υψηλή', medium: 'Μέτρια', low: 'Χαμηλή', conflicting: 'Αντιφατικά', insufficient: 'Ανεπαρκή' };
const FLAGS = { contra: 'Αντίφαση με παλιότερη έγκριση', review: 'Νεότερο εύρημα σε δική σου τιμή', na: 'Δεν μπήκε στο site', ai: 'Το AI διαφωνεί', weak: 'Μία μόνο πηγή', edited: 'Αλλαγμένο από εσένα', stock: 'Διαθέσιμα προϊόντα' };
const SORTS = { sure: 'Πιο σίγουρα πρώτα', many: 'Περισσότερες αλλαγές', value: 'Ακριβότερα προϊόντα πρώτα', name: 'Αλφαβητικά', recent: 'Πιο πρόσφατα' };
const certOf = (c) => c.certainty || (c.level === 'high' ? 'high' : 'medium');
const flagOf = {
  contra: (c) => c.status === 'pending' && !!(c.prior && c.prior.status !== 'rejected'),
  review: (c) => !!c.review, na: (c) => !!c.notApplied, ai: (c) => !!c.aiDoubt, weak: (c) => !!c.weakProof, edited: (c) => !!c.edited,
};
/** The product behind each change: brand, the top categories, in stock, price (one walk per catalog, kept by its version). */
const metaMemo = new Map();
function productMeta(site) {
  const catalog = require('./catalog');
  const map = catalog.byId(site);
  const hit = metaMemo.get(site);
  if (hit && hit.map === map) return hit.meta;
  const idx = catalog.categoryIndex(site);
  const meta = new Map();
  for (const [id, p] of map) {
    const roots = new Set();
    for (const cid of p.cats || []) { const a = idx.ancestors(cid); const top = a[a.length - 1]; if (top) roots.add(U.untexturize(U.decodeEntities(top.name))); }
    const brand = String(p.brand || '').trim();
    meta.set(id, { brand, bkey: brand ? U.foldKey(brand) : '', roots: [...roots], inStock: p.inStock !== false, price: Number(p.price) || 0 });
  }
  metaMemo.set(site, { map, meta });
  return meta;
}

function view(q) {
  q = q || {};
  const all = compute().items;
  const site = q.site === 'st' ? 'st' : q.site === 'sf' ? 'sf' : '';
  const status = ['pending', 'approved', 'exported', 'rejected'].includes(q.status) ? q.status : 'pending';
  const counts = { groups: {}, origins: {}, status: { pending: 0, approved: 0, exported: 0, rejected: 0 }, high: 0, sites: { sf: 0, st: 0 }, wait: { sf: 0, st: 0 }, notApplied: 0, sureBy: { gtin: 0, brand: 0, name: 0 }, ean: {} };
  const origin = ORIGINS[q.origin] ? q.origin : '';
  // (31/12) one or more kinds, by comma («sku,varsku») · the search words (thousands of small ones) only when they are asked for:
  //  they buried the ~2.500 real corrections, and the numbers of the screen never agreed with each other
  const wanted = new Set(String(q.field || '').split(',').map((x) => x.trim()).filter(Boolean));
  if (wanted.has('one')) for (const f of ONE_BY_ONE) wanted.add(f);
  const isWords = (c) => c.status === 'pending' && BY_KIND_ONLY.has(c.field);
  for (const c of all) {
    if (site && c.site !== site) continue;
    if (isWords(c)) { counts.words = (counts.words || 0) + 1; if (![...wanted].some((f) => BY_KIND_ONLY.has(f))) continue; }
    if (!isWords(c)) counts.status[c.status]++;
    if (c.status === 'pending' && c.field === 'gtin') counts.ean[c.proof || 'one'] = (counts.ean[c.proof || 'one'] || 0) + 1;
    if (c.status === 'pending' && c.prior && c.prior.status !== 'rejected') counts.contra = (counts.contra || 0) + 1;
    if ((c.status === 'approved' || c.status === 'exported') && c.review) counts.review = (counts.review || 0) + 1;
    if (c.status !== status) continue;
    if (c.notApplied) counts.notApplied++;
    counts.origins[c.origin] = (counts.origins[c.origin] || 0) + 1;
    if (origin && c.origin !== origin) continue;
    counts.groups[c.group] = (counts.groups[c.group] || 0) + 1;
    // the sure ones of what is shown (the button «approve all the sure ones» takes the chosen group)
    if (c.level === 'high' && !BY_KIND_ONLY.has(c.field) && (!q.group || c.group === q.group) && c.exportable !== false) counts.high++;
  }
  for (const c of all) { if (c.status === 'approved') counts.sites[c.site]++; else if (c.status === 'pending' && !isWords(c)) counts.wait[c.site]++; }
  for (const f of BULK_FIELDS) counts.sureBy[f] = sureOf(f, site).length;
  // (10/12) the filters: each is a test; the count of a filter = what the OTHER filters leave (as in a shop's filters)
  const meta = { sf: productMeta('sf'), st: productMeta('st') };
  const mOf = (c) => meta[c.site].get(c.pid) || { brand: '', bkey: '', roots: [], inStock: true, price: 0 };
  const cert = CERTS[q.cert] ? q.cert : '';
  const flag = FLAGS[q.flag] ? q.flag : '';
  const bq = q.brand ? (q.brand === '-' ? '-' : U.foldKey(q.brand)) : '';
  const words = q.q ? U.foldKey(q.q).split(' ').filter(Boolean) : [];
  const T = {
    group: (c) => !q.group || c.group === q.group,
    origin: (c) => !origin || c.origin === origin,
    level: (c) => q.level !== 'high' || c.level === 'high',
    na: (c) => q.notApplied !== '1' || !!c.notApplied,
    field: (c) => (wanted.size ? wanted.has(c.field) : q.group || !isWords(c)),
    proof: (c) => !q.proof || c.proof === q.proof,
    // (29/11 master §3) a contradiction of an earlier decision · a newer finding on a value the person wrote
    state: (c) => (q.state !== 'contra' || flagOf.contra(c)) && (q.state !== 'review' || !!c.review) && (q.state !== 'look' || !!(c.review || c.weakProof || c.aiDoubt)),
    cert: (c) => !cert || certOf(c) === cert,
    flag: (c) => !flag || (flag === 'stock' ? mOf(c).inStock : flagOf[flag](c)),
    brand: (c) => !bq || (bq === '-' ? !mOf(c).bkey : mOf(c).bkey === bq),
    cat: (c) => !q.cat || mOf(c).roots.includes(q.cat),
    q: (c) => !words.length || ((h) => words.every((x) => h.includes(x)))(U.foldKey(c.name + ' ' + (c.sku || '') + ' ' + mOf(c).brand)),
  };
  const keys = Object.keys(T);
  const base = all.filter((c) => (!site || c.site === site) && c.status === status);
  // («Τι αλλάζει» = group and field together: the count of a field does not depend on the group chosen, and back)
  const pass = (c, skip) => keys.every((k) => k === skip || (skip === 'field' && k === 'group') || (skip === 'group' && k === 'field') || T[k](c));
  const list = base.filter((c) => pass(c));
  const facets = { fields: {}, cert: {}, flags: {}, brands: [], cats: [], origins: {}, groups: {} };
  const brandN = new Map(), catN = new Map();
  for (const c of base) {
    const m = mOf(c);
    if (pass(c, 'field')) facets.fields[c.field] = (facets.fields[c.field] || 0) + 1;
    if (pass(c, 'cert')) { const k = certOf(c); facets.cert[k] = (facets.cert[k] || 0) + 1; }
    if (pass(c, 'origin')) facets.origins[c.origin] = (facets.origins[c.origin] || 0) + 1;
    if (pass(c, 'group')) facets.groups[c.group] = (facets.groups[c.group] || 0) + 1;
    if (pass(c, 'flag')) { for (const k of Object.keys(flagOf)) if (flagOf[k](c)) facets.flags[k] = (facets.flags[k] || 0) + 1; if (m.inStock) facets.flags.stock = (facets.flags.stock || 0) + 1; }
    if (pass(c, 'brand')) { const k = m.bkey || '-'; const e = brandN.get(k) || { k, label: m.brand || 'Χωρίς μάρκα', n: 0 }; e.n++; brandN.set(k, e); }
    if (pass(c, 'cat')) for (const r of m.roots.length ? m.roots : []) catN.set(r, (catN.get(r) || 0) + 1);
  }
  facets.brands = [...brandN.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'el')).slice(0, 60);
  if (bq && !facets.brands.some((x) => x.k === bq)) facets.brands.unshift({ k: bq, label: q.brand === '-' ? 'Χωρίς μάρκα' : String(q.brand), n: 0 });
  facets.cats = [...catN.entries()].map(([k, n]) => ({ k, label: k, n })).sort((a, b) => b.n - a.n).slice(0, 40);
  if (q.cat && !facets.cats.some((x) => x.k === q.cat)) facets.cats.unshift({ k: String(q.cat), label: String(q.cat), n: 0 });
  // one card per product
  const by = new Map();
  for (const c of list) { const k = c.site + ':' + c.pid; if (!by.has(k)) by.set(k, { site: c.site, pid: c.pid, name: c.name, img: c.img, url: c.url, sku: c.sku, changes: [] }); by.get(k).changes.push(c); }
  // (2/12 «φέρνει τον τίτλο ως δεύτερη επιλογή») what the product IS first (title, brand), then what depends on it
  const order = { name: 0, brand: 1, desc: 2, short: 3, images: 4, cats: 5, price: 6, published: 7, gla: 8, gtin: 9, sku: 10, varsku: 11, tags: 12, featured: 13 };
  const cards = [...by.values()];
  for (const cd of cards) {
    cd.changes.sort((a, b) => order[a.field] - order[b.field]);
    const m = meta[cd.site].get(cd.pid);
    if (m) { cd.brand = m.brand; cd.inStock = m.inStock; cd.price = m.price; }
  }
  // waiting: the products with the most (and surest) changes first · decided: the newest decision first (asked 29/11:
  // «χρονολογική σειρά στο Εγκρίθηκαν») · (10/12) or as the person chose
  const lastAt = (cd) => cd.changes.reduce((m, c) => (c.at && c.at > m ? c.at : m), '');
  const sureN = (cd) => cd.changes.filter((c) => c.level === 'high').length;
  const sort = SORTS[q.sort] ? q.sort : status === 'pending' ? 'sure' : 'recent';
  const cmp = {
    sure: (a, b) => sureN(b) - sureN(a) || b.changes.length - a.changes.length,
    many: (a, b) => b.changes.length - a.changes.length || sureN(b) - sureN(a),
    value: (a, b) => (b.price || 0) - (a.price || 0) || sureN(b) - sureN(a),
    name: (a, b) => String(a.name).localeCompare(String(b.name), 'el'),
    recent: (a, b) => (lastAt(a) < lastAt(b) ? 1 : lastAt(a) > lastAt(b) ? -1 : 0),
  }[sort];
  cards.sort(cmp);
  const per = Math.min(100, Number(q.per) || 30), page = Math.max(1, Number(q.page) || 1);
  return {
    at: compute().at, cacheAt: compute().cacheAt, counts, total: cards.length, changes: list.length, cards: withPriors(cards.slice((page - 1) * per, page * per).map((cd) => Object.assign({}, cd, { changes: cd.changes.map(withFrom) }))), groups: GROUPS, origins: ORIGINS, fields: FIELD, eanProof: EAN_PROOF,
    facets, certs: CERTS, certOrder: CERT_ORDER, flags: FLAGS, sorts: SORTS, sort, fieldGroup: GROUP,
    quality: ['sf', 'st'].filter((x) => compute().P.q[x]).map((x) => quality(x)),
    ai: !!(settings.all().localAI || {}).enabled,
    plan: planOf(compute().items.filter((c) => !site || c.site === site)), oneByOne: [...ONE_BY_ONE], notInAll: [...NOT_IN_ALL],
  };
}
/**
 * (1/12 «οι διορθώσεις είναι λίγο χαοτικές, δεν μου τις ξεκαθαρίζει») The order of work, the same every time:
 *   1. the sure ones, approved by kind with a preview · 2. what needs your eyes (contradictions, newer findings, one
 *   source, the AI disagrees, not on the site) · 3. codes / EAN / prices one by one · 4. the rest, by group ·
 *   5. the file for the site. Each step: how many, and where it opens (the filters of this screen).
 */
function planOf(items) {
  const n = (f) => items.filter(f).length;
  const look = (c) => c.status === 'approved' && !!(c.review || c.weakProof || c.aiDoubt);
  return [
    { id: 'sure', n: n((c) => c.status === 'pending' && c.level === 'high' && !ONE_BY_ONE.has(c.field) && !NOT_IN_ALL.has(c.field) && c.exportable !== false), label: 'Σίγουρες: έγκριση ανά είδος', how: 'Από κανόνες ή σίγουρη πηγή. Βλέπεις δείγμα και εγκρίνεις όλο το είδος μαζί.', go: { status: 'pending', level: 'high' } },
    { id: 'look', n: n(look), label: 'Θέλουν τη ματιά σου', how: 'Εγκεκριμένες με νεότερο διαφορετικό εύρημα, με μία μόνο πηγή, ή όπου το AI διαφωνεί: κρατάς ή αλλάζεις.', go: { status: 'approved', state: 'look' } },
    { id: 'one', n: n((c) => c.status === 'pending' && ONE_BY_ONE.has(c.field)), label: 'Κωδικοί, EAN, τιμές: ένα-ένα', how: 'Ποτέ μαζικά: κάθε ένα με την πηγή του.', go: { status: 'pending', field: 'one' } },
    { id: 'rest', n: n((c) => c.status === 'pending' && c.level !== 'high' && !ONE_BY_ONE.has(c.field) && !BY_KIND_ONLY.has(c.field)), label: 'Οι υπόλοιπες, ανά ομάδα', how: 'Τίτλοι, περιεχόμενο, κατηγορίες, φωτογραφίες — διάλεξε ομάδα από τα κουμπιά.', go: { status: 'pending' } },
    { id: 'file', n: n((c) => c.status === 'approved' && c.exportable !== false && !c.weakProof && !c.review), label: 'Αρχείο για το site', how: 'Τα εγκεκριμένα μπαίνουν στο site μόνο με το αρχείο (WooCommerce → Εισαγωγή).', go: { status: 'approved' } },
  ];
}

// (a title approved, changed or refused teaches the shop's naming: lib/knowledge.js — written after the decision)
const learnQueue = [];
function decide(ids, status, by, edited) {
  try {
    const r = decide0(ids, status, by, edited);
    // (9/12 «αν αλλάξω τίτλο να πάει αυτόματα και η διόρθωση ακαριαία για περιγραφή») a title approved → the heading of
    // its description follows at once (approved with it); the title's «Αναίρεση» takes it back too
    const names = [].concat(ids || []).filter((id) => /:name$/.test(String(id)));
    if (names.length && (status === 'approved' || status === 'pending')) {
      const dec = store.read(KEY, {}) || {};
      const byId = status === 'approved' ? new Map(compute().items.map((c) => [c.id, c])) : null;
      let followed = 0;
      const go = [];
      for (const id of names) {
        const [site, pid] = String(id).split(':');
        if (status === 'pending') { if (unfollowTitle(site, Number(pid), id, by)) followed++; continue; }
        const d = dec[id];
        if (!d || d.status !== 'approved') continue;
        const c = byId.get(id);
        const title = d.edited !== undefined ? d.edited : c ? c.to : '';
        try { const x = followTitle(site, Number(pid), title, id, dec); if (x) go.push(x); } catch (e) { console.error('heading follows title:', e.message); }
      }
      followed += writeFollow(go, by);
      if (followed && r) r.headings = followed;
    }
    return r;
  } finally {
    // (the photo memory, written after the decision: not inside the write of the decisions)
    if (photoQueue.length) { for (const f of photoQueue.splice(0)) { try { f(); } catch (e) { console.error('photo memory:', e.message); } } invalidate(); }
    if (learnQueue.length) {
      const catalog = require('./catalog'), K = require('./knowledge');
      let refused = false;
      for (const x of learnQueue.splice(0)) { try { const p = catalog.byId(x.site).get(Number(x.pid)); const r = K.learn(Object.assign({}, x, { cats: p ? p.cats || [] : [] })); if (r && r.word) refused = true; } catch (_) { /* learning never stops a decision */ } }
      // (only a refusal changes what is proposed: the checks are built again then — an approval is only remembered)
      if (refused) { try { require('./checks').invalidate(); } catch (_) { /* fine */ } }
    }
  }
}
// the version of the rules of the proposals: raised when they change, so that «did the change help» is measured
// (25/11: 1 = the photo rules of B34, the brand of B36, the certainty corrected by the decisions)
const FIX_VERSION = 1;
/** The site's own photos that are the same picture as an earlier one of the product (lib/photohash.js) → { url: of } */
function siteDupsOf(images) {
  try { const m = require('./photohash').duplicatesIn(images || []); return m.size ? Object.fromEntries([...m].map(([u, x]) => [u, x.of])) : undefined; } catch (_) { return undefined; }
}
function catName(c) { try { const p = require('./catalog').byId(c.site).get(Number(c.pid)); return p ? String((p.catNames || [])[0] || '').slice(0, 60) : ''; } catch (_) { return ''; } }
const photoQueue = [];
// the day the rules of codes changed (the owner's plan of 19/11/2026): code approvals before it are looked at again
const CODE_RULES_FROM = '2026-11-19';
function decide0(ids, status, by, edited) {
  const logged = [];
  const forgetHand = []; // «Αναίρεση» of a value written by hand: the value is forgotten too (else it comes back as a proposal)
  if (!['approved', 'rejected', 'pending'].includes(status)) throw new Error('Λάθος κατάσταση.');
  const items = new Map(compute().items.map((c) => [c.id, c]));
  let n = 0;
  store.update(KEY, {}, (d) => {
    for (const id of [].concat(ids || [])) {
      const c = items.get(id);
      if (!c && status === 'pending' && d[id]) { const [st0, pid0, f0] = String(id).split(':'); logged.push({ id, site: st0, pid: pid0, field: f0, status: 'undo', from: d[id].status, to: 'σε αναμονή', by }); forgetHand.push({ site: st0, pid: pid0, field: f0 }); }
      if (!c) { if (status === 'pending' && d[id]) { if (String(id).endsWith(':images') && (d[id].status === 'rejected' || d[id].dropped)) { const k = String(id).split(':').slice(0, 2).join(':'); photoQueue.push(() => require('./photocheck').forgetFromFixes(k)); } delete d[id]; n++; } continue; }
      if (status === 'pending' && d[id]) logged.push(Object.assign({}, c, { status: 'undo', from: d[id].status, to: 'σε αναμονή', by }));
      if (status === 'pending' && c.source && c.source.kind === 'manual') forgetHand.push(c);
      if (status === 'pending') { if (c.field === 'images' && d[id] && (d[id].status === 'rejected' || d[id].dropped)) photoQueue.push(() => require('./photocheck').forgetFromFixes(c.site + ':' + c.pid)); delete d[id]; n++; continue; }
      const prev = d[id] || {};
      // (7/12) the SAME decision again on the same proposal (a double click, a request sent twice by a weak phone link):
      // nothing changes — not its moment, not the history of decisions (before: a second line in «Πρόσφατα» and in the
      // data the certainty is learned from). A different value written by hand is a new decision.
      if (prev.status === status && prev.hash === c.hash && (edited === undefined || edited === null || ids.length !== 1 || JSON.stringify(editedValue(c, edited)) === JSON.stringify(prev.edited))) continue;
      // (with the certainty it was given and where it came from: «we said 98% — how often was it approved?»)
      d[id] = { status, hash: c.hash, at: U.nowIso(), by: by || '', cf: c.confidence0 || c.confidence || 0, og: c.origin || '', fd: c.field, rk: c.rule || '',
        // (for «where are the mistakes»: the source's site, the kind of source, the product's category, the version of the rules)
        src: c.source && c.source.url ? U.hostOf(c.source.url) : '', sk: (c.source && c.source.kind) || '', cat: catName(c), ver: FIX_VERSION };
      if (edited !== undefined && edited !== null && ids.length === 1) d[id].edited = editedValue(c, edited);
      else if (prev.edited !== undefined && edited !== null) d[id].edited = prev.edited;
      // (29/11 master §3) the value decided, kept with the decision: a later proposal that says otherwise is shown as a
      // contradiction of THIS decision (never silently «waiting» again as if nothing had been decided)
      { const DL = require('./decisionlog'); const v = d[id].edited !== undefined ? d[id].edited : c.to; d[id].tv = DL.short(v); const raw = DL.rawOf(c.field, v); if (raw !== undefined) d[id].raw = raw; }
      // «keep mine» on a newer finding: the finding seen (its hash) — not shown again until it changes
      if (prev.ack && prev.ack === c.hash) d[id].ack = prev.ack;
      // photos: what was decided is kept (the proposal stays as it is until the site has them); a rejected one's new photos
      // are remembered as «no» (they do not come back with the next version of the proposal); undo forgets them
      if (c.field === 'images') {
        const k = c.site + ':' + c.pid;
        const chosen = d[id].edited !== undefined ? d[id].edited : c.to;
        if (status === 'approved' || status === 'rejected') Object.assign(d[id], { to: chosen, photos: c.photos || [], src0: c.source || null });
        const fresh = (c.to || []).filter((u) => !(c.from || []).includes(u));
        if (status === 'rejected') photoQueue.push(() => require('./photocheck').recordFromFixes(k, fresh, by));
        // approved with some proposed photos taken out by the person: those are «no» for this product (they do not
        // come back with the next proposal) — «Αναίρεση» forgets them again
        if (status === 'approved' && d[id].edited !== undefined) {
          const out = fresh.filter((u) => !chosen.includes(u));
          if (out.length) { d[id].dropped = out; photoQueue.push(() => require('./photocheck').recordFromFixes(k, out, by)); }
        }
      }
      if (c.field === 'name') learnQueue.push({ site: c.site, pid: c.pid, from: c.from, to: c.to, status, edited: d[id].edited, by });
      // (the history that cannot be changed silently: lib/decisionlog.js — written after this write of the decisions)
      logged.push(Object.assign({}, c, { status, to: d[id].edited !== undefined ? d[id].edited : c.to, edited: d[id].edited !== undefined, by }));
      n++;
    }
    return d;
  });
  if (logged.length) { try { require('./decisionlog').append(logged); } catch (e) { console.error('decision log:', e.message); } }
  if (forgetHand.length) {
    store.update(MANUAL, {}, (m) => { for (const c of forgetHand) { const k = c.site + ':' + Number(c.pid); if (m[k]) { delete m[k][c.field]; if (!Object.keys(m[k]).length) delete m[k]; } } return m; });
    refreshProducts(forgetHand.map((c) => [c.site, c.pid])); // (8/12) one context for a whole group undone, not one each
  }
  return { count: n };
}
function editedValue(c, v) {
  if (c.field === 'name') { const t = U.capsTitle(String(v || '')); if (!t) throw new Error('Ο τίτλος δεν μπορεί να είναι κενός.'); return t; }
  if (c.field === 'desc') { const html = require('./extract').cleanHtml(String(v && v.html != null ? v.html : v || '')); if (stripText(html).length < 20) throw new Error('Πολύ μικρή περιγραφή.'); return { html, meta: c.to && c.to.meta ? metaOf(html) : '' }; }
  if (c.field === 'short') return require('./extract').cleanHtml(String(v || ''));
  // (asked 28/11: «θέλω πλήρως τροποποιήσεις παντού» — the program is not always right: the person writes the value)
  if (c.field === 'brand') { const b = U.collapse(String(v || '')).slice(0, 60); if (!b) throw new Error('Γράψε τη μάρκα.'); return b; }
  if (c.field === 'sku') { const k = String(v || '').trim(); if (!k) throw new Error('Γράψε τον κωδικό.'); if (/\s/.test(k) || k.length > 60) throw new Error('Ο κωδικός δεν έχει κενά (έως 60 χαρακτήρες).'); return k; }
  if (c.field === 'gtin') { const g = String(v || '').replace(/\D/g, ''); if (!validGtin(g)) throw new Error('Το EAN δεν είναι σωστό (8, 12, 13 ή 14 ψηφία με σωστό ψηφίο ελέγχου).'); return g; }
  if (c.field === 'cats') {
    const idx = require('./catalog').categoryIndex(c.site);
    const o = v && typeof v === 'object' ? v : {};
    const rmOf = (l, keep) => [...new Set([].concat(l || []).map(Number).filter((x) => idx.byId.has(x) && x !== keep))];
    // (8/12) a NEW subcategory a person chose (Υγεία καταλόγου → Νέες υποκατηγορίες): its parent must exist; the
    // category itself is made by WooCommerce when the person imports the file — never by the program
    if (o.newCat) {
      const parentId = Number(o.parentId);
      if (!idx.byId.has(parentId)) throw new Error('Διάλεξε τη γονική κατηγορία του site.');
      const name = U.collapse(String(o.name || '').replace(/\(όνομα για απόφαση\)/g, ' ').replace(/[›>,|\\/]+/g, ' '));
      if (name.length < 2 || name.length > 60) throw new Error('Γράψε το όνομα της νέας κατηγορίας (2–60 χαρακτήρες).');
      // (one with that name under the parent exists already — made by an earlier import: that one, not a second)
      const ex = idx.cats.find((x) => x.parent === parentId && U.foldKey(U.decodeEntities(x.name)) === U.foldKey(name));
      if (ex) return { id: ex.id, path: idx.pathOf(ex.id).join(' › '), add: true, remove: rmOf(o.remove, ex.id), rule: '' };
      return { id: 0, path: idx.pathOf(parentId).concat([name]).join(' › '), newCat: true, parentId, name, add: true, remove: rmOf(o.remove, 0) };
    }
    const id = Number(v && typeof v === 'object' ? v.id : v);
    if (!idx.cats.some((x) => x.id === id)) throw new Error('Διάλεξε μια κατηγορία του site.');
    // (a proposal that ADDS a category stays one that adds: the person chose another category to add)
    if (c.to && c.to.add) return { id, path: idx.pathOf(id).join(' › '), add: true, remove: c.to.remove || [], rule: '' };
    // (8/12) a person's «add this one» / «out of that one» (Κατανόηση προϊόντος → Κατηγορίες): the others stay
    if (o.add) return { id, path: idx.pathOf(id).join(' › '), add: true, remove: rmOf(o.remove, id), rule: '' };
    return { id, path: idx.pathOf(id).join(' › ') };
  }
  if (c.field === 'price') {
    if (c.type === 'variable') throw new Error('Προϊόν με μεγέθη/χρώματα: η τιμή αλλάζει ανά παραλλαγή, όχι από εδώ.');
    const regular = Number(String(v && v.regular != null ? v.regular : v).replace(',', '.')), sale = Number(String((v && v.sale) || 0).replace(',', '.')) || 0;
    if (!(regular > 0) || regular > 100000) throw new Error('Γράψε την κανονική τιμή (π.χ. 49,90).');
    if (sale < 0 || (sale && sale >= regular)) throw new Error('Η τιμή προσφοράς πρέπει να είναι μικρότερη από την κανονική (ή κενή).');
    const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
    return { regular: r2(regular), sale: sale ? r2(sale) : 0 };
  }
  if (c.field === 'images') {
    // the photos the person chose, one by one, in their order (asked 28/11: «επιλογή μία-μία»): what the site has, what
    // was proposed, what the check left out, or a photo they added themselves — never an address that is not a picture
    const list = Array.isArray(v) ? v : v && Array.isArray(v.images) ? v.images : null;
    if (!list) throw new Error('Λάθος επιλογή φωτογραφιών.');
    const out = [];
    for (const u0 of list) {
      const u = String(u0 || '').trim().slice(0, 500);
      if (!/^https?:\/\/[^\s"'<>]+$/i.test(u)) throw new Error('Μη έγκυρη διεύθυνση φωτογραφίας: ' + u.slice(0, 80));
      if (!out.includes(u)) out.push(u);
    }
    if (!out.length) throw new Error('Διάλεξε τουλάχιστον μία φωτογραφία (ή πάτα «Όχι»).');
    if (out.length > 12) throw new Error('Έως 12 φωτογραφίες ανά προϊόν.');
    return out;
  }
  throw new Error('Αυτή η αλλαγή δεν διορθώνεται με το χέρι εδώ.');
}
/** Approve every sure (high) change that waits, of a site / group. */
// the policy of each kind of change (APPROVAL_WORKFLOW.md ΣΤ4): codes, EAN and prices — what Google Shopping, the stock
// and the customer depend on — are never approved in bulk, always one by one (also when «sure»)
const ONE_BY_ONE = new Set(['sku', 'varsku', 'gtin', 'price']);
// (14/12, D-14s) the search words are thousands of small sure proposals: never in «Έγκριση όλων των σίγουρων» or the counts
// of the day — only by their own «Έγκριση ανά είδος» (with a preview), so they never bury the real corrections
const BY_KIND_ONLY = new Set(['tags']);
// (asked 29/11: «για τα σίγουρα EAN να γίνουν όλα έγκριση, και οι μάρκες, και οι τίτλοι»): ONE kind at a time, chosen
// by name, with its count shown and confirmed first — the sure EAN only (the supplier, or ≥2 independent shops with a
// colour in our title); codes of products / variations and prices stay one by one
// (31/12 «πιο απλό στο μάτι») every kind that may go in bulk at all is offered by name, in ONE box with a preview
const BULK_FIELDS = new Set(['name', 'brand', 'gtin', 'desc', 'short', 'images', 'cats', 'gla', 'published', 'featured', 'tags']);
// (31/12) «Έγκριση όλων των σίγουρων» took products OFF the ads site along with the commas of the titles: that kind only by
// its own name, with its preview
const NOT_IN_ALL = new Set(['tags', 'published']);
function sureOf(field, site) {
  return compute().items.filter((c) => c.status === 'pending' && c.level === 'high' && c.field === field && (!site || c.site === site) && c.exportable !== false && (field !== 'gtin' || (c.proof && c.proof !== 'one' && c.proof !== 'weak')));
}
/**
 * (31/12) The sure ones that wait, kind by kind, for the ONE box of the screen: how many of each, a few to see, whether the kind
 * is ticked at first (what takes a product off a site is not). Codes and prices are not here: always one by one.
 */
function sureKinds(site, only) {
  const short = (c, x) => (x == null || x === '' ? '' : typeof x === 'string' ? U.collapse(x.replace(/<[^>]+>/g, ' ')).slice(0, 140) : Array.isArray(x) ? (c.field === 'images' ? U.plural ? U.plural(x.length, 'φωτογραφία', 'φωτογραφίες') : x.length + ' φωτογραφίες' : x.join(', ').slice(0, 140)) : x.path || U.collapse(String(x.html || '').replace(/<[^>]+>/g, ' ')).slice(0, 140));
  const want = new Set([].concat(only || []).filter(Boolean));
  return [...BULK_FIELDS].filter((f) => !want.size || want.has(f)).map((f) => {
    const l = sureOf(f, site);
    return { field: f, label: FIELD[f] || f, n: l.length, on: !NOT_IN_ALL.has(f) || want.has(f), sample: l.slice(0, 6).map((c) => { const w = withFrom(c); return { name: c.name, site: c.site, from: short(c, w.from), to: f === 'published' ? 'Πρόχειρο (δεν φαίνεται στο site)' : f === 'gla' ? 'Μόνο στο site, όχι στο Google' : short(c, c.to), why: c.why }; }) };
  }).filter((x) => x.n);
}
/** Approve the kinds the person ticked, each with the count they saw: anything that changed meanwhile → nothing is approved. */
function approveKinds(site, kinds, by) {
  const ids = [];
  for (const [f, n] of Object.entries(kinds || {})) {
    if (!BULK_FIELDS.has(f)) throw new Error('Αυτό το είδος αλλαγής εγκρίνεται μόνο ένα-ένα.');
    const l = sureOf(f, site);
    if (l.length !== Number(n)) { const e = new Error('Οι προτάσεις άλλαξαν στο μεταξύ. Ξαναδές τη λίστα και πάτα πάλι.'); e.status = 409; throw e; }
    for (const c of l) ids.push(c.id);
  }
  if (!ids.length) throw new Error('Δεν διάλεξες κανένα είδος.');
  return decide(ids, 'approved', by);
}
function approveSure(site, group, by, field) {
  if (field) {
    if (!BULK_FIELDS.has(field)) throw new Error('Αυτό το είδος αλλαγής εγκρίνεται μόνο ένα-ένα.');
    return decide(sureOf(field, site).map((c) => c.id), 'approved', by);
  }
  const ids = compute().items.filter((c) => c.status === 'pending' && c.level === 'high' && !ONE_BY_ONE.has(c.field) && !NOT_IN_ALL.has(c.field) && (!site || c.site === site) && (!group || c.group === group) && c.exportable !== false).map((c) => c.id);
  return decide(ids, 'approved', by);
}

// ---------- the WooCommerce update file ----------
/**
 * (29/11 master §10) The last check before the file: every approved change of a site, as it would go to WooCommerce →
 * { ok: [], notes: [{ id, why }], held: [{ id, why }], blocked: [{ id, why }] }:
 *   ok        accepted as it is
 *   notes     accepted, with something to know (a big change of price, a photo of the box, a new category…)
 *   held      needs a person first (a newer finding differs from what was approved): stays approved, not in the file
 *   blocked   must not go to the site until corrected (a wrong EAN check digit, a code another product has, a code
 *             in the title, a photo a person marked as another colour / product, a price that cannot be…)
 * A percentage of completeness is never the proof: one wrong colour is enough to hold a product.
 */
const BAD_PHOTO = new Set(['other_colour', 'other_version', 'wrong_product', 'generic', 'duplicate', 'poor', 'rejected']);
function exportGate(site, list) {
  const catalog = require('./catalog');
  const items = list || compute().items.filter((c) => c.site === site && c.status === 'approved' && c.exportable !== false);
  const cat = catalog.load(site);
  const byId = new Map(cat.products.map((p) => [p.id, p]));
  const skuOwner = new Map(), eanOwner = new Map();
  for (const p of cat.products) {
    const pid = p.type === 'variation' ? p.parent : p.id;
    if (p.sku) { const k = U.normSku(p.sku); if (!skuOwner.has(k)) skuOwner.set(k, new Set()); skuOwner.get(k).add(pid); }
    if (p.ean) { const k = String(p.ean).replace(/\D/g, ''); if (!eanOwner.has(k)) eanOwner.set(k, new Set()); eanOwner.get(k).add(pid); }
  }
  const checks = (store.read('photo-checks', null) || {}).items || {};
  const out = { ok: [], notes: [], held: [], blocked: [] };
  const put = (k, c, why) => out[k].push({ id: c.id, pid: c.pid, name: c.name, field: c.field, label: c.label, why });
  // (23/12) the same code or EAN approved for TWO products of this very file: the site has it nowhere yet, so the check
  // above saw nothing, and WooCommerce refuses the second product (or, for an EAN, Google drops both)
  const codesOf = (c) => (c.field === 'sku' ? [c.to] : []).concat(c.field === 'sku' || c.field === 'varsku' ? (c.vars || []).filter(() => c.site === site).map((v) => v.sku) : []).map(U.normSku).filter(Boolean);
  const newSku = new Map(), newEan = new Map();
  const claim = (m, k, pid) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(pid); };
  for (const c of items) { for (const k of codesOf(c)) claim(newSku, k, c.pid); if (c.field === 'gtin') claim(newEan, String(c.to).replace(/\D/g, ''), c.pid); }
  const twice = (m, k, pid) => [...(m.get(k) || [])].find((x) => x !== pid);
  // (9/12) the own code in a title is held only when the title checks take it out: the model's only name (MH40PRO of
  // «ΦΑΚΟΣ NITECORE MH40PRO», TCH930) stays — before, every such title was held, a caps fix of a Nitecore title too
  let cctx = null;
  const codeOut = (t, p, code) => {
    try { const CK = require('./checks'); cctx = cctx || CK.codeContext(); return CK.codesInTitle(t, p, cctx).some((w) => U.normSku(w.replace(/^[([]+|[)\],.;:]+$/g, '')) === code); } catch (_) { return true; }
  };
  for (const c of items) {
    const p = byId.get(c.pid);
    if (!p) { put('blocked', c, 'Το προϊόν δεν υπάρχει πια στο site (διαβάστηκε ξανά).'); continue; }
    if (c.review) { put('held', c, 'Νεότερο εύρημα διαφέρει από την εγκεκριμένη τιμή: δες το πρώτα («Κράτα τη δική μου» / «Δέξου το νέο»).'); continue; }
    if (c.weakProof) { put('held', c, `Εγκρίθηκε με μία μόνο ανεξάρτητη πηγή${c.weakProof.same.length ? ' (' + c.weakProof.same.join(', ') + ' = ίδιο κατάστημα)' : ''}: ψάχνει δεύτερη πηγή — ή «Κράτα την έγκριση».`); continue; }
    const others = (owners, key) => [...(owners.get(key) || [])].filter((id) => id !== c.pid);
    let why = '', note = '';
    if (c.field === 'gtin') {
      if (!validGtin(c.to)) why = `Το EAN ${c.to} δεν έχει σωστό ψηφίο ελέγχου.`;
      else if (others(eanOwner, String(c.to).replace(/\D/g, '')).length) why = `Το EAN ${c.to} το έχει ήδη άλλο προϊόν του site (#${others(eanOwner, String(c.to).replace(/\D/g, ''))[0]}).`;
      else { const o2 = twice(newEan, String(c.to).replace(/\D/g, ''), c.pid); if (o2) why = `Το ίδιο EAN ${c.to} εγκρίθηκε και για το προϊόν #${o2}: κράτα το μόνο στο ένα.`; }
    } else if (c.field === 'sku') {
      const k = U.normSku(c.to);
      if (!k || U.junkSku(c.to)) why = `«${c.to}» δεν είναι κωδικός.`;
      else if (others(skuOwner, k).length) why = `Τον κωδικό ${c.to} τον έχει ήδη άλλο προϊόν του site (#${others(skuOwner, k)[0]}).`;
      else { const o2 = codesOf(c).map((x) => twice(newSku, x, c.pid)).find(Boolean); if (o2) why = `Ο ίδιος κωδικός εγκρίθηκε και για το προϊόν #${o2}: κράτα τον μόνο στο ένα.`; }
    } else if (c.field === 'varsku') {
      const hit = codesOf(c).map((k) => [k, others(skuOwner, k)[0] || twice(newSku, k, c.pid)]).find((x) => x[1]);
      if (hit) why = `Τον κωδικό ${hit[0]} τον έχει ή τον παίρνει και το προϊόν #${hit[1]}.`;
    } else if (c.field === 'name') {
      const t = String(c.to || '');
      const code = U.normSku(p.sku || '');
      if (!t.trim()) why = 'Κενός τίτλος.';
      else if (code.length >= 5 && t.split(/\s+/).some((w) => U.normSku(w) === code) && codeOut(t, p, code)) why = `Ο τίτλος γράφει τον κωδικό ${p.sku} (κανένας κωδικός σε τίτλο).`;
      else if (/[a-zα-ωάέήίόύώ]/.test(t)) why = 'Ο τίτλος έχει πεζά γράμματα (μόνο κεφαλαία).';
    } else if (c.field === 'desc' && c.to && c.to.html && stripText(c.to.html).length >= 20) {
      // (1/12, pack 10:20: «Διόπτρα Holosun…» approved as the heading of «ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ HOLOSUN…» — the heading had
      // followed a title PROPOSAL that was never approved) the heading must say the title the product will really have
      const hd = descHeading(c.to.html);
      const title = (items.find((x) => x.pid === c.pid && x.field === 'name' && typeof x.to === 'string') || {}).to || p.name;
      if (hd && c.headingOnly && headKey(hd.text) !== headKey(title)) why = `Η επικεφαλίδα λέει «${hd.text}» αλλά ο τίτλος του προϊόντος μένει «${title}»: εγκρίνεις πρώτα τον τίτλο, ή απορρίπτεις αυτή την αλλαγή.`;
      else if (hd && U.foldKey(hd.text) !== U.foldKey(title) && U.foldKey(hd.text).split(' ')[0] !== U.foldKey(title).split(' ')[0]) note = `Η επικεφαλίδα («${hd.text}») δεν λέει το ίδιο είδος με τον τίτλο («${title}»).`;
    } else if (c.field === 'images') {
      const k = c.site + ':' + c.pid;
      const bad = (c.to || []).filter((u) => { const x = checks[k + '|' + u]; return x && x.verdict === 'no' && BAD_PHOTO.has(x.category) && !(p.images || []).includes(u); });
      if (bad.length) why = `${bad.length === 1 ? 'Μία φωτογραφία' : bad.length + ' φωτογραφίες'} που σημείωσες ως λάθος (άλλο χρώμα / προϊόν / διπλή): βγάλ' τες.`;
      else if (!(c.to || []).length) why = 'Καμία φωτογραφία.';
      else if ((c.photos || []).some((x) => (c.to || []).includes(x.u) && ['packaging', 'accessory'].includes(x.category))) note = 'Περιέχει φωτογραφία συσκευασίας / αξεσουάρ.';
    } else if (c.field === 'price' && c.to && p.type !== 'variable') {
      const reg = Number(c.to.regular) || 0, sale = Number(c.to.sale) || 0;
      if (!(reg > 0)) why = 'Χωρίς κανονική τιμή.';
      else if (sale && sale >= reg) why = 'Η τιμή προσφοράς δεν είναι μικρότερη από την κανονική.';
      else { const now = Number(p.price) || 0, nw = sale || reg; if (now > 0 && Math.abs(nw - now) / now > 0.3) note = `Μεγάλη αλλαγή τιμής: ${now} € → ${nw} € (${Math.round(((nw - now) / now) * 100)}%).`; }
    } else if (c.field === 'cats') {
      if (c.to && c.to.newCat) { if (String(c.to.path).split(' › ').some((x) => !x.trim())) why = 'Λάθος διαδρομή νέας κατηγορίας.'; else note = `Φτιάχνει νέα κατηγορία: «${c.to.path}».`; }
    } else if (c.field === 'desc') {
      if (stripText((c.to && c.to.html) || '').length < 20) why = 'Η περιγραφή είναι σχεδόν κενή.';
    } else if (c.field === 'tags') {
      // (WooCommerce replaces the whole list: every tag the product has on the site must still be in it)
      const now = (p && p.tags) || [];
      if (!Array.isArray(c.to) || !c.to.length) why = 'Κενή λίστα λέξεων αναζήτησης.';
      else { const keep = new Set(c.to.map((t) => U.foldKey(t))); const lost = now.filter((t) => !keep.has(U.foldKey(t))); if (lost.length) note = `Βγαίνουν ετικέτες που έχει τώρα: ${lost.join(', ')}.`; }
    } else if (c.field === 'featured') {
      if (p && !p.inStock) note = 'Δεν είναι πια διαθέσιμο: ίσως δεν αξίζει προβολή τώρα.';
    }
    if (why) put('blocked', c, why);
    else if (note) put('notes', c, note);
    else put('ok', c, '');
  }
  return out;
}
/**
 * The WooCommerce update file of a site's approved changes. o.save(name, csv) — the program's own saving of the file —
 * runs BEFORE the changes are marked «in a file» (7/12): a file that could not be saved leaves them approved, ready for
 * the next try (before, they were marked first and a failed save left them out of the list with no file to import).
 */
function exportFile(site, by, o) {
  const catalog = require('./catalog');
  const wx = require('./wooexport');
  const s = settings.all();
  const all0 = compute().items.filter((c) => c.site === site && c.status === 'approved' && c.exportable !== false);
  if (!all0.length) throw new Error('Δεν υπάρχουν εγκεκριμένες διορθώσεις για το ' + s.sites[site].name + '.');
  // (29/11 master §10) only what passes the last check goes into the file; the rest stays approved, said why
  const gate = exportGate(site, all0);
  const stop = new Set(gate.blocked.concat(gate.held).map((x) => x.id));
  const items = all0.filter((c) => !stop.has(c.id));
  if (!items.length) { const e = new Error('Καμία αλλαγή δεν πέρασε τον τελικό έλεγχο: ' + gate.blocked.concat(gate.held).slice(0, 5).map((x) => `${x.name} (${x.label}): ${x.why}`).join(' · ')); e.gate = gate; throw e; }
  const cat = catalog.load(site);
  const byId = new Map(cat.products.map((p) => [p.id, p]));
  const seo = wx.seoColumns(wx.seoMode(site));
  const rows = new Map();
  const extraRows = [];
  const cols = new Set();
  const row = (pid) => { if (!rows.has(pid)) rows.set(pid, { ID: pid }); return rows.get(pid); };
  const set = (r, k, v) => { r[k] = v; cols.add(k); };
  let xc = null;
  const exportCtx = () => { if (!xc) { xc = { L: catalog.links(), skus: { sf: new Set(), st: new Set() } }; for (const st2 of catalog.SITES) for (const x of catalog.load(st2).products) if (x.sku) xc.skus[st2].add(U.normSku(x.sku)); } return xc; };
  const brandAttr = catalog.detectAttribute(site, 'brand');
  const brandTax = wx.usesBrandTaxonomy(site);
  for (const c of items) {
    const p = byId.get(c.pid);
    if (!p) continue;
    const r = row(c.pid);
    if (c.field === 'name') set(r, 'Name', c.to);
    else if (c.field === 'desc') { set(r, 'Description', c.to.html); if (seo && c.to.meta) set(r, seo.desc, c.to.meta); }
    else if (c.field === 'short') set(r, 'Short description', c.to);
    else if (c.field === 'images') set(r, 'Images', wx.imgs(c.to));
    else if (c.field === 'cats') {
      const idx = catalog.categoryIndex(site);
      // (30/11 §1) ADD a category: the column carries every category the product keeps (WooCommerce replaces the list),
      // without the parents of its other categories and without the ones proven wrong (another brand's)
      if (c.to.add) {
        const rm = new Set(c.to.remove || []);
        const ids = (p.cats || []).filter((id) => idx.byId.has(id) && !rm.has(id)).concat(c.to.newCat ? [] : [c.to.id]);
        const anc = new Set(); for (const id of ids) for (const a of idx.ancestors(id).slice(1)) anc.add(a.id);
        // (8/12) a new subcategory of a parent it is in: it goes INTO the new one (the parent comes with it, as for any child)
        if (c.to.newCat && c.to.parentId) for (const a of idx.ancestors(Number(c.to.parentId))) anc.add(a.id);
        const paths = [...new Set(ids)].filter((id) => !anc.has(id)).map((id) => idx.pathOf(id));
        if (c.to.newCat) paths.push(String(c.to.path).split(' › '));
        set(r, 'Categories', wx.cats(paths));
      } else set(r, 'Categories', wx.cats([c.to.newCat ? String(c.to.path).split(' › ') : idx.pathOf(c.to.id)]));
    }
    else if (c.field === 'published') set(r, 'Published', -1);
    else if (c.field === 'gla') set(r, wx.GLA, 'dont-sync-and-show');
    else if (c.field === 'tags') set(r, 'Tags', require('./sitewords').csvValue(c.to));
    else if (c.field === 'featured') set(r, 'Is featured?', c.to ? 1 : 0);
    else if (c.field === 'gtin') set(r, 'GTIN, UPC, EAN, or ISBN', c.to);
    else if (c.field === 'sku' || c.field === 'varsku') {
      if (c.field === 'sku') set(r, 'SKU', c.to);
      cols.add('SKU');
      // the sizes / colours: worked out again from THIS site's catalog (a change approved on SpecialForces and made by
      // itself on the ads site carries the other site's variations)
      const code = c.field === 'sku' ? c.to : p.sku;
      // (the codes the approval saw, for this site's own variations; else worked out again from the same sources)
      const vlist = (c.vars || []).length && c.site === site ? c.vars : p.type === 'variable' && code ? variationCodes(exportCtx(), site, p, code) : [];
      for (const v of vlist) extraRows.push({ ID: v.id, SKU: v.sku });
    }
    else if (c.field === 'brand' && brandTax) set(r, 'Brands', String(c.to).replace(/,/g, '\\,')); // (a comma in a name is escaped)
    else if (c.field === 'brand') {
      // (23/12, proven on a real WooCommerce) the importer REPLACES the product's whole list of attributes: the brand alone
      // took the sizes and colours away. Every attribute the site shows is written again, the brand in its place
      const same = (a) => U.foldKey(a.name) === U.foldKey(brandAttr);
      const own = (p.attrs || []).filter((a) => a && a.name && (a.terms || []).length);
      const list = own.map((a) => (same(a) ? { name: a.name, values: [c.to], visible: true, global: !!a.taxonomy } : { name: a.name, values: a.terms, visible: true, global: !!a.taxonomy }));
      if (!own.some(same)) list.unshift({ name: brandAttr, values: [c.to], visible: true, global: true });
      wx.setAttrs(r, list, 40);
      for (const k of Object.keys(r)) if (/^Attribute \d+ /.test(k)) cols.add(k);
    }
    else if (c.field === 'price') {
      if (p.type === 'variable') {
        // every size gets the price of the same size on the reference site
        const master = s.master === 'st' ? 'st' : 'sf';
        const src = catalog.load(master);
        const sv = src.products.filter((x) => x.type === 'variation' && x.parent === c.to.srcId);
        for (const v of cat.products.filter((x) => x.type === 'variation' && x.parent === p.id)) {
          const m = sv.find((x) => (x.sku && v.sku && U.normSku(x.sku) === U.normSku(v.sku)) || U.foldKey(x.varLabel) === U.foldKey(v.varLabel));
          if (m && m.regular > 0) extraRows.push({ ID: v.id, 'Regular price': m.regular.toFixed(2), 'Sale price': m.sale ? m.sale.toFixed(2) : '' });
        }
        cols.add('Regular price'); cols.add('Sale price');
      } else { set(r, 'Regular price', Number(c.to.regular).toFixed(2)); set(r, 'Sale price', c.to.sale ? Number(c.to.sale).toFixed(2) : ''); }
    }
  }
  const order = ['SKU', 'Name', 'Published', 'Short description', 'Description', 'Regular price', 'Sale price', 'Categories', 'Brands', 'Images', 'GTIN, UPC, EAN, or ISBN', 'Attribute 1 name', 'Attribute 1 value(s)', 'Attribute 1 visible', 'Attribute 1 global'];
  const columns = order.filter((k) => cols.has(k)).concat([...cols].filter((k) => !order.includes(k)));
  const all = [...rows.values()].filter((r) => Object.keys(r).length > 1).concat(extraRows);
  // (23/12) changes of different kinds → different files: a blank cell erases (lib/wooexport.js updateFiles)
  const files = wx.updateFiles(all, columns).map((f, i, L) => ({ name: `diorthoseis-${site}-${L.length > 1 ? `${i + 1}-apo-${L.length}-` : ''}${f.slug}.csv`, label: f.label, count: f.rows.length, csv: f.csv }));
  if (!files.length) throw new Error('Δεν βγήκε καμία γραμμή για το αρχείο.');
  const csv = files[0].csv, name = files[0].name;
  // (an attribute that is neither shown nor used for sizes is not in the public catalog: the program cannot know it)
  if (!brandTax && items.some((c) => c.field === 'brand')) gate.notes.push({ id: '', pid: 0, name: 'Μάρκες', field: 'brand', label: 'Ιδιότητες', why: `Το ${s.sites[site].name} κρατά τη μάρκα σαν ιδιότητα. Το αρχείο ξαναγράφει όλες τις ιδιότητες που φαίνονται στο site· αν κάποιο προϊόν έχει κρυφή ιδιότητα, κοίτα το πρώτα.` });
  if (o && typeof o.save === 'function') for (const f of files) f.saved = o.save(f.name, f.csv);
  const saved = files[0].saved;
  const at = U.nowIso();
  store.update(KEY, {}, (d) => { for (const c of items) d[c.id] = Object.assign({}, d[c.id] || { hash: c.hash }, { status: 'exported', at, by: by || '', exportedAt: at }); return d; });
  return { saved, csv, files, count: new Set(all.map((r) => r.ID)).size, products: rows.size, changes: items.length, site, name, gtin: cols.has('GTIN, UPC, EAN, or ISBN'), gate: { ok: gate.ok.length, notes: gate.notes, held: gate.held, blocked: gate.blocked } };
}

// ---------- finding the sources (background job: supplier price lists + supplier pages) ----------
/**
 * For every product that misses content: the same product in the suppliers' price lists (code / EAN / name),
 * then — when the list has no text or photos — the supplier's product page, read politely (one page every
 * 1.5 s per site, at most opts.maxPages per run, each page kept for 30 days).
 * A source counts only if its title really is our product (the same strict check as the price research).
 */
async function findSources(job, opts) {
  opts = opts || {};
  const catalog = require('./catalog');
  const suppliers = require('./suppliers');
  const pricelist = require('./pricelist');
  const extract = require('./extract');
  const market = require('./market');
  const s = settings.all();
  const ec = cache();
  const maxPages = Math.max(0, Number(opts.maxPages == null ? 120 : opts.maxPages));
  const sites = catalog.SITES.filter((x) => catalog.load(x).syncedAt);
  // 1. who needs what (in slices: 17.000 products in one go froze a small cloud machine for half a minute)
  const pace = bg.pacer();
  const needs = [];
  const bannedAds = catalog.bannedOnAds();
  for (const site of sites) {
    for (const p of catalog.load(site).products) {
      if (pace.due()) await pace.rest();
      if (p.type === 'variation' || p.status === 'draft' || p.status === 'private') continue;
      if (site === 'st' && bannedAds.has(p.id)) continue; // not allowed on the ads site: nothing is looked up for it
      const n = contentNeeds(p, s);
      if (n.desc || n.short || n.images || n.brand) needs.push({ site, p, n });
    }
  }
  job && job.progress(0, needs.length, `${needs.length.toLocaleString('el-GR')} προϊόντα θέλουν περιεχόμενο — αντιστοίχιση με τους τιμοκαταλόγους…`);
  // 2. the suppliers' lists, matched to our products (code, EAN, name — the same matching as the price lists)
  const cand = new Map(); // site:id -> [{ sup, item, how, weak }]
  for (const sup of suppliers.list()) {
    if (job && job.cancelled()) return null;
    const items = pricelist.rawItems(sup.id);
    if (!items.length) continue;
    const byKey = new Map(items.map((i) => [i.key, i]));
    for (const site of sites) {
      const cmp = pricelist.compare(sup.id, site);
      if (!cmp) continue;
      for (const r of cmp.rows) {
        if (pace.due()) await pace.rest();
        if (!r.match) continue;
        const k = site + ':' + (r.match.parent || r.match.id);
        if (!cand.has(k)) cand.set(k, []);
        cand.get(k).push({ sup, item: byKey.get(r.key), how: r.match.how, weak: !!r.match.weak });
      }
    }
  }
  // 3. the best source for each product, checked against our title
  let pages = 0, found = 0, done = 0, errors = 0;
  const now = Date.now();
  const gap = 1500;
  for (const { site, p, n } of needs) {
    if (job && job.cancelled()) break;
    if (pace.due()) await pace.rest();
    done++;
    if (done % 50 === 0) job && job.progress(done, needs.length, `${found.toLocaleString('el-GR')} πηγές βρέθηκαν · ${pages} σελίδες αντιπροσώπων διαβάστηκαν`);
    const key = site + ':' + p.id;
    const list = (cand.get(key) || []).filter((x) => x.item).sort((a, b) => Number(a.weak) - Number(b.weak));
    let best = null;
    for (const c of list) {
      const it = c.item;
      const chk = market.score({ name: p.name, brand: p.brand, sku: p.sku, price: 0 }, { name: it.name + (it.brand && !U.foldKey(it.name).includes(U.foldKey(it.brand)) ? ' ' + it.brand : ''), sku: it.code, brand: it.brand, price: 0 });
      const strong = !c.weak && /EAN|κωδικ/i.test(c.how);
      if (chk.match === 'none' && !strong) continue; // the title is another product: never take its text
      best = { c, level: strong && chk.match !== 'none' ? 'high' : 'medium', chk };
      break;
    }
    if (!best) { if (ec.products[key] && ec.products[key].src && ec.products[key].src.kind === 'manual') continue; delete ec.products[key]; continue; }
    const it = best.c.item;
    const data = { name: it.name, brand: it.brand || '', ean: it.ean || '', code: it.code || '', descHtml: it.desc ? (/<[a-z]/i.test(it.desc) ? extract.cleanHtml(it.desc) : extract.textToHtml(it.desc)) : '', images: extract.cleanImages(it.images || [], it.url || 'https://x/'), features: [], specs: [] };
    let url = /^https?:\/\//i.test(it.url || '') ? it.url : '';
    // the page has more (full text, all photos, specs) when the list has little
    const wantPage = url && ((n.desc && stripText(data.descHtml).length < 200) || (n.images && data.images.length < 2) || (n.short && !data.features.length));
    if (wantPage) {
      let pg = ec.pages[url];
      if (!(pg && now - new Date(pg.at).getTime() < PAGE_DAYS * 864e5) && pages < maxPages) {
        pages++;
        try {
          const x = await extract.fromUrl(url, { gap });
          pg = { at: U.nowIso(), data: { name: x.name, brand: x.brand, ean: x.ean, code: x.code, descHtml: String(x.descHtml || '').slice(0, 20000), shortHtml: String(x.shortHtml || '').slice(0, 4000), features: (x.features || []).slice(0, 25), specs: (x.specs || []).slice(0, 20), images: (x.images || []).slice(0, 12) } };
        } catch (e) { errors++; pg = { at: U.nowIso(), error: e.message }; }
        ec.pages[url] = pg;
      }
      if (pg && pg.data) {
        // the page must show the same product (a B2B page may redirect to a login or a category)
        const pchk = market.score({ name: p.name, brand: p.brand, sku: p.sku, price: 0 }, { name: pg.data.name, sku: pg.data.code, brand: pg.data.brand, price: 0 });
        if (pchk.match !== 'none') {
          if (stripText(pg.data.descHtml).length > stripText(data.descHtml).length) data.descHtml = pg.data.descHtml;
          if ((pg.data.images || []).length > data.images.length) data.images = pg.data.images;
          data.features = pg.data.features || []; data.specs = pg.data.specs || [];
          data.brand = data.brand || pg.data.brand || ''; data.ean = data.ean || pg.data.ean || '';
          if (pchk.match === 'family') data.otherVariant = true; // (its page is of another colour / variant: no photos from it)
          if (pchk.match === 'similar' && best.level === 'high' && !/EAN|κωδικ/i.test(best.c.how)) best.level = 'medium';
        } else url = '';
      }
    }
    // the supplier's item of another colour / variant of the model: its text fits, its photos do not (proposals skip them)
    if (best.chk.match === 'family') data.otherVariant = true;
    if (!stripText(data.descHtml) && !data.images.length && !data.brand && !data.features.length) { delete ec.products[key]; continue; }
    const prev = ec.products[key];
    data.supplier = best.c.sup.name;
    ec.products[key] = { at: U.nowIso(), src: { kind: 'supplier', label: `${best.c.sup.name} · ${best.c.how}`, url: url || '', supplierId: best.c.sup.id, level: best.level }, data: Object.assign(data, prev && prev.data && prev.data.descHtmlEl && prev.data.descHtml === data.descHtml ? { descHtmlEl: prev.data.descHtmlEl } : {}) };
    found++;
  }
  // 4. photos: nothing (or too little) from a supplier → the research on the internet (lib/codefind): the same plan of
  // searches as for codes, only pages of the SAME variant, only the photos of that variant (never a whole gallery of
  // colours). With computers that help, it is theirs (the queue is fed with these products too); else done here.
  let researched = 0;
  const minImg = (s.webResearch && s.webResearch.minImages) || 3;
  const maxResearch = process.env.SFK_NO_RESEARCH ? 0 : Math.max(0, Number(opts.maxResearch == null ? 40 : opts.maxResearch));
  if (maxResearch) {
    const cf = require('./codefind');
    const L = catalog.links();
    const web = (store.read(cf.KEY, null) || {}).products || {};
    const todo = needs.filter(({ site, p }) => (p.images || []).length < minImg && !(site === 'st' && L.stToSf.has(p.id)) && !(ec.products[site + ':' + p.id] && (ec.products[site + ':' + p.id].data.images || []).length >= minImg) && cf.dueAt(web[site + ':' + p.id]) <= now);
    todo.sort((a, b) => (a.p.images || []).length - (b.p.images || []).length || (b.p.inStock !== false) - (a.p.inStock !== false)); // none first
    job && job.log(`Φωτογραφίες: ${todo.length} προϊόντα με λιγότερες από ${minImg} φωτογραφίες χωρίς πηγή αντιπροσώπου.`);
    if (todo.length && !opts.viaQueue) {
      const items = cf.itemsFor(todo.slice(0, maxResearch).map(({ site, p }) => site + ':' + p.id)).map((it) => Object.assign(it, { needs: [...new Set(['images'].concat(it.needs || []))] }));
      const r = await cf.run(job, { items });
      researched = r.looked;
      found += r.withCode;
    }
  }
  // pages not needed any more are forgotten after 30 days
  for (const [u, pg] of Object.entries(ec.pages)) if (now - new Date(pg.at).getTime() > PAGE_DAYS * 864e5) delete ec.pages[u];
  ec.at = U.nowIso();
  store.write(CACHE, ec);
  invalidate();
  // on the server the engine builds it once, when the job ends (a build here as well = two at once on a small machine)
  if (!lazy) await rebuild();
  // decisions about changes that no longer exist (fixed on the site, product gone) are forgotten after 2 weeks
  const alive = new Set(compute().items.map((c) => c.id));
  store.update(KEY, {}, (d) => { for (const [id, x] of Object.entries(d)) if (!alive.has(id) && now - new Date(x.at).getTime() > 14 * 864e5) delete d[id]; return d; });
  job && job.progress(needs.length, needs.length, `Έτοιμο: πηγές για ${found.toLocaleString('el-GR')} προϊόντα · ${pages} σελίδες αντιπροσώπων διαβάστηκαν`);
  return { needs: needs.length, found, pages, errors, researched };
}

/** A page given by the user (manufacturer / supplier) as the source of one product. */
async function fromPage(site, id, url) {
  const catalog = require('./catalog');
  const extract = require('./extract');
  const market = require('./market');
  const p = catalog.load(site).products.find((x) => x.id === Number(id));
  if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
  const x = await extract.fromUrl(url);
  const chk = market.score({ name: p.name, brand: p.brand, sku: p.sku, price: 0 }, { name: x.name, sku: x.code, brand: x.brand, price: 0 });
  const ec = cache();
  ec.products[site + ':' + p.id] = { at: U.nowIso(), src: { kind: 'manual', label: 'Σελίδα που έδωσες · ' + U.hostOf(x.url || url), url: x.url || url, level: chk.match === 'none' ? 'medium' : 'high' }, data: { name: x.name, brand: x.brand, ean: x.ean, code: x.code, descHtml: String(x.descHtml || '').slice(0, 20000), shortHtml: x.shortHtml || '', features: (x.features || []).slice(0, 25), specs: (x.specs || []).slice(0, 20), images: (x.images || []).slice(0, 12) } };
  store.write(CACHE, ec);
  refreshProduct(site, p.id);
  return { ok: true, sameProduct: chk.match !== 'none', name: x.name };
}

/**
 * A description written by the local AI for a product already on the site (a person asked): from the product's own
 * facts only — its attributes, the supplier's / given page's text and specs, its own text — never from guesses.
 * → { ok, notes } (the text waits in Διορθώσεις as a proposal).
 */
async function aiDescribe(site, id, by) {
  const catalog = require('./catalog');
  const localai = require('./localai');
  const p = catalog.load(site).products.find((x) => x.id === Number(id) && x.type !== 'variation');
  if (!p) throw new Error('Δεν βρέθηκε το προϊόν.');
  const key = site + ':' + p.id;
  const data = ((cache().products[key] || {}).data) || {};
  const ti = textInfo(p);
  const own = ti.len >= 40 && !ti.onlyTitle ? stripText(p.desc) : '';
  const skip = /χρωμα|χρώμα|μεγεθ|μέγεθ|size|colou?r|μαρκα|μάρκα|brand|κατασκευαστ/i;
  const specs = (data.specs || []).concat((p.attrs || []).filter((a) => a.terms && a.terms.length && !skip.test(a.name)).map((a) => ({ k: a.name, v: a.terms.slice(0, 6).join(', ') })));
  const sizes = sizesOf(site, p);
  const d = {
    title: p.name, fields: { brand: p.brand || data.brand || '' }, specs, features: data.features || [],
    variations: (sizes || []).map((x) => ({ size: x })),
    descOfficial: [data.descHtmlEl || data.descHtml || '', own ? '<p>' + U.escapeHtml(own) + '</p>' : ''].filter(Boolean).join('\n'),
  };
  // (14/12 #13) the same facts as the last time = the same text: no second question to the AI (the fingerprint of what
  //  it was given — title, brand, specs, features, sizes, our text and the maker's)
  const fp = require('crypto').createHash('sha1').update(JSON.stringify(d)).digest('hex').slice(0, 16);
  const had = (store.read(AIDESC, null) || {})[key];
  if (had && had.fp === fp && had.html) return { ok: true, cached: true, notes: had.notes || [], model: had.model || '' };
  const r = await localai.describeFull(d);
  store.update(AIDESC, {}, (x) => { x[key] = { html: r.html, at: U.nowIso(), by: by || '', model: r.model || '', notes: r.notes || [], removed: (r.removed || []).length, fp }; return x; });
  refreshProduct(site, p.id);
  return { ok: true, notes: r.notes || [], model: r.model || '' };
}

/** Greek translation of the supplier's English text, with the free local AI (if it is on). */
async function translate(site, id) {
  const localai = require('./localai');
  const ec = cache();
  const e = ec.products[site + ':' + Number(id)];
  if (!e || !e.data || !e.data.descHtml) throw new Error('Δεν υπάρχει κείμενο αντιπροσώπου για μετάφραση.');
  e.data.descHtmlEl = await localai.translate(e.data.descHtml);
  store.write(CACHE, ec);
  refreshProduct(site, Number(id));
  return { ok: true };
}

/** For the "Today" screen and the menu badge. */
function summary() {
  try {
    const m = compute();
    if (m.summary) return m.summary;
    const items = m.items;
    const pending = items.filter((c) => c.status === 'pending' && !BY_KIND_ONLY.has(c.field));
    return m.summary = { words: items.filter((c) => c.status === 'pending' && BY_KIND_ONLY.has(c.field)).length, pending: pending.length, sure: pending.filter((c) => c.level === 'high' && !BY_KIND_ONLY.has(c.field)).length, sureBulk: pending.filter((c) => c.level === 'high' && !ONE_BY_ONE.has(c.field) && !NOT_IN_ALL.has(c.field) && c.exportable !== false).length, approved: items.filter((c) => c.status === 'approved').length, exported: items.filter((c) => c.status === 'exported').length, products: new Set(pending.map((c) => c.site + ':' + c.pid)).size };
  } catch (e) { return { pending: 0, sure: 0, sureBulk: 0, approved: 0, exported: 0, products: 0, error: e.message }; }
}

module.exports = { sureKinds, approveKinds, lostFacts, _sameDecisionValue: sameDecisionValue, _brandName: brandName, headingClash, _shopTrust: shopTrust, _trustReset: () => { trustMemo = { at: 0, v: null }; rejMemo = { at: 0, v: null }; }, _rejectedBefore: rejectedBefore, planOf, weakList, srcKey, independence, exportGate, descHeading, REJECT_REASONS, setReason, withPriors, keepPrior, ackReview, takeNew, recheckPlan, RECHECK_NEED, FIELDS: FIELD, BULK_FIELDS, EAN_PROOF, eanProof, gs1Of, sureOf, ONE_BY_ONE, CODE_RULES_FROM, FIX_VERSION, finishForTest: (c) => finish(c), photoWitness, otherColourPhoto, aiDescribe, AIDESC, ORIGINS, originOf, sizeJunk, copiedFrom, syncedAfter, invalidateSoon, setManual, setManualMany, MANY_FIELDS, MANUAL, unifyCodes, junkSku, variationCodes, setLazy, isDirty, proposals, rebuild, refreshProduct, refreshProducts, forSave, setSaved, scrub, compute, view, decide, approveSure, exportFile, findSources, fromPage, translate, summary, quality, invalidate, validGtin, greekShare, contentNeeds, buildDesc, CACHE, GROUPS };
