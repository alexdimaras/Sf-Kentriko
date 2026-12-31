'use strict';
// SF Κέντρο — is this PHOTO really our product, in our variant? (asked 25/11 §1)
//
// Not enough that the page is about the same product: every candidate photo is looked at on its own.
//   1. rules, for every photo, always (cheap, explainable): the file name and the page title say another colour, another
//      edition (PRO / MK2 / V2…), an accessory or a spare part, the box, a size chart / banner / logo; the same picture
//      at another size or address (a duplicate); a thumbnail too small;
//   2. a person: a random sample of the proposed photos, answered with a category (Σωστό · Άλλο χρώμα · …) — undo;
//   3. the AI's EYES, only when a model that really sees pictures is installed (Ollama says «vision»; qwen2.5:7b does
//      not): our photo ↔ theirs, judged apart (model, colour, shape, the page's text, the same product or only the same
//      kind, another edition). Never proof on its own: with the code / EAN / title / colour of the page; never approves.
// The result is a category per photo — never one score that hides the doubts.
const store = require('./store');
const U = require('./util');
const PH = require('./photohash');

const KEY = 'photo-checks'; // { items: { 'site:id|url': { k, url, host, verdict: yes|no|unsure, category, why, by, at, sample, ver, cat, src } } }
const VER = 1;               // the version of the photo rules (25/11)
const CATS = {
  right: 'Σωστό προϊόν και σωστό χρώμα',
  other_colour: 'Σωστό μοντέλο αλλά άλλο χρώμα',
  other_version: 'Σωστό μοντέλο αλλά άλλη έκδοση',
  maybe: 'Πιθανό ίδιο προϊόν — χρειάζεται επιβεβαίωση',
  wrong_product: 'Λάθος προϊόν',
  accessory: 'Αξεσουάρ ή εξάρτημα',
  packaging: 'Φωτογραφία συσκευασίας',
  generic: 'Γενική διαφημιστική εικόνα',
  duplicate: 'Διπλή φωτογραφία',
  poor: 'Κακή ή ακατάλληλη ποιότητα',
  uncertain: 'Αβέβαιο αποτέλεσμα',
  rejected: 'Απορρίφθηκε στις Διορθώσεις',
};
// never proposed / proposed only for a look
const NEVER = new Set(['other_colour', 'other_version', 'wrong_product', 'generic', 'duplicate', 'poor', 'rejected']);
const EDITION = /\b(PRO|MK\s?[2-9]|MKII|MKIII|V[2-9]|GEN\s?[2-9]|PLUS|MAX|MINI|LITE|XL|II|III|IV|2\.0|3\.0)\b/;
const ACCESSORY = /(^|[-_ ])(spare|replacement|accessor(y|ies)|parts?|strap|clip|refill|adapter|ανταλλακτ|εξαρτημ)([-_ .]|$)/i;
const PACKAGING = /(^|[-_ ])(box|package|packaging|packshot-box|blister|συσκευασ)([-_ .]|$)/i;
const GENERIC = /(^|[-_ ])(banner|logo|placeholder|no-?image|size-?chart|sizechart|sizes?-?guide|measur|lifestyle|promo|icon|badge|youtube|play-button)([-_ .]|$)/i;

const fileOf = (u) => U.safeDecode(String(u || '').split('?')[0].split('#')[0].split('/').pop() || '').toLowerCase();
/**
 * The keys of OUR photos, also as they were before WordPress renamed them on import (kyler.jpg uploaded twice →
 * kyler-1.jpg; a big one → kyler-scaled.jpg): a candidate «kyler.jpg» is then a photo the site already has.
 */
function ourKeysOf(images) {
  const out = new Set();
  for (const u of images || []) { const k = keyOf(u); out.add(k); out.add(k.replace(/-\d{1,2}$/, '')); }
  return out;
}
/** The same picture at another size / address: the maker's file name without size and copy suffixes. */
function keyOf(u) {
  const f = fileOf(u).replace(/\.(jpe?g|png|webp|gif|avif)$/i, '');
  // (a trailing number is NOT taken off: kyler-1 and kyler-2 are two different photos of a gallery)
  return f.replace(/[-_]\d{2,4}x\d{2,4}$/, '').replace(/_\d{2,4}x$/, '').replace(/[-_](scaled|large|medium|small|thumb|thumbnail|min|copy|e\d{10,})$/g, '').replace(/[^a-z0-9α-ω]+/g, '-');
}
const tokens = (s) => U.foldKey(String(s || '').replace(/[-_.+%]/g, ' ')).split(/\s+/).filter(Boolean);

/**
 * One candidate photo, by the rules. p: our product { name }, u: the address, ctx: { title (of its page), proof
 * ('ean'|'sku'|'words'|…), exact (bool), seen: Set of keys already taken, ourKeys: Set of our photos' keys }
 * → { category, why, level }
 */
function classify(p, u, ctx) {
  const c = ctx || {};
  const mk = require('./market');
  const file = fileOf(u);
  const name = file.replace(/\.(jpe?g|png|webp|gif|avif)$/i, '');
  const k = keyOf(u);
  if (!file || !/\.(jpe?g|png|webp|gif|avif)$/i.test(file) && !/\/image|\/img|cdn/i.test(String(u))) return { category: 'uncertain', why: 'Δεν φαίνεται να είναι αρχείο εικόνας', level: 'low' };
  if ((c.ourKeys && c.ourKeys.has(k)) || (c.seen && c.seen.has(k))) return { category: 'duplicate', why: 'Η ίδια φωτογραφία (ίδιο αρχείο σε άλλο μέγεθος ή διεύθυνση)', level: 'sure' };
  const dims = name.match(/[-_](\d{2,4})x(\d{2,4})$/);
  if (dims && Math.max(Number(dims[1]), Number(dims[2])) < 300) return { category: 'poor', why: `Μικρή εικόνα (${dims[1]}×${dims[2]}): η μεγάλη δεν βρέθηκε`, level: 'sure' };
  if (GENERIC.test(name)) return { category: 'generic', why: 'Το όνομα του αρχείου δείχνει πίνακα μεγεθών / banner / λογότυπο, όχι το προϊόν', level: 'sure' };
  // colour: the file, then the page title (a page in several colours is said by its caller: c.multi)
  const ours = mk.coloursOf(p.name);
  const inFile = mk.coloursOf(U.foldKey(name.replace(/[-_.+%0-9]+/g, ' ')));
  if (ours.size && inFile.size && ![...inFile].some((x) => ours.has(x))) return { category: 'other_colour', why: `Το όνομα του αρχείου λέει άλλο χρώμα (${[...inFile].join(', ')})`, level: 'sure' };
  if (c.multi) return { category: 'other_colour', why: 'Κεντρική φωτογραφία σελίδας με πολλά χρώματα: μπορεί να δείχνει οποιοδήποτε', level: 'likely' };
  const inTitle = c.title ? mk.coloursOf(c.title) : new Set();
  if (ours.size && inTitle.size && ![...inTitle].some((x) => ours.has(x))) return { category: 'other_colour', why: `Η σελίδα της φωτογραφίας είναι για άλλο χρώμα (${[...inTitle].join(', ')})`, level: 'likely' };
  // edition: PRO / MK2 / V2 … in the file or the page title, not in ours (or in ours, not in theirs)
  const ed = (s) => new Set((U.foldKey(String(s || '').replace(/[-_]/g, ' ')).match(new RegExp(EDITION.source, 'g')) || []).map((x) => x.replace(/\s/g, '')));
  const eo = ed(p.name), ef = ed(name), et = ed(c.title);
  const other = [...ef, ...et].filter((x) => !eo.has(x));
  if (other.length && !(c.exact && !ef.size)) return { category: 'other_version', why: `Άλλη έκδοση (${[...new Set(other)].join(', ')}) από τη δική μας`, level: 'likely' };
  if (ACCESSORY.test(name) && !ACCESSORY.test(U.foldKey(p.name).toLowerCase())) return { category: 'accessory', why: 'Το όνομα του αρχείου δείχνει ανταλλακτικό / αξεσουάρ', level: 'likely' };
  if (PACKAGING.test(name)) return { category: 'packaging', why: 'Φωτογραφία της συσκευασίας (μπαίνει τελευταία)', level: 'likely' };
  if (c.wrong) return { category: 'wrong_product', why: 'Η σελίδα είναι για άλλο προϊόν', level: 'sure' };
  // the same product, proved: by EAN / the whole code, or our colour named on both sides (or neither has colours)
  const colourOk = !ours.size || inFile.size || inTitle.size;
  if (c.exact && colourOk) return { category: 'right', why: c.proof === 'ean' ? 'Ίδιο EAN, ίδιο χρώμα' : 'Ίδιος κωδικός, ίδιο χρώμα', level: 'likely' };
  if (colourOk && (c.proof === 'words' || c.proof === 'code')) return { category: 'maybe', why: 'Ίδια μάρκα / μοντέλο / χρώμα από τους τίτλους: θέλει επιβεβαίωση', level: 'low' };
  if (!colourOk) return { category: 'maybe', why: 'Ούτε το αρχείο ούτε η σελίδα λένε χρώμα (το δικό μας έχει): θέλει επιβεβαίωση', level: 'low' };
  return { category: 'uncertain', why: 'Δεν υπάρχει αρκετή απόδειξη', level: 'low' };
}

/**
 * A gallery for OUR variant: every candidate classified; what is never ours left out (with why); the right ones first,
 * then the likely ones, the box last — the details are kept (they are not the main photo, they are not dropped).
 * cands: [{ u, title, proof, exact, multi, wrong, src }] → { take: [{ u, category, why, src }], left: [...] }
 */
/**
 * (14/12 «μου δείχνει ξανά και ξανά τις ίδιες φωτογραφίες») what was already said about THIS picture, under any address:
 * the same address · the same file in another size / name (keyOf) · the same picture (perceptual hash, lib/photohash.js).
 * map: url → answer (a person's, or the AI's) → the answer, or undefined.
 */
function lookup(map, u) {
  if (!map) return undefined;
  if (map[u]) return map[u];
  const urls = Object.keys(map);
  if (!urls.length) return undefined;
  const k = keyOf(u);
  if (k) { const same = urls.find((x) => keyOf(x) === k); if (same) return map[same]; }
  const twin = PH.sameAsAny(u, urls);
  return twin ? map[twin.of] : undefined;
}
function gallery(p, cands, opts) {
  const o = opts || {};
  const ourKeys = ourKeysOf(p.images);
  const seen = new Set();
  const decided = o.checks || {}; // url → a person's answer
  const take = [], left = [];
  for (const x of cands) {
    const k = keyOf(x.u);
    const person = lookup(decided, x.u);
    let r = classify(p, x.u, Object.assign({}, x, { seen, ourKeys }));
    // the same PICTURE under another name / size (lib/photohash.js: its bytes, or what it looks like) as one of ours or
    // one already taken — whatever the file is called
    if (r.category !== 'duplicate') {
      const twin = PH.sameAsAny(x.u, (p.images || []).concat(take.map((t) => t.u)));
      if (twin) r = { category: 'duplicate', why: `${twin.how === 'file' ? 'Ίδιο αρχείο' : 'Ίδια φωτογραφία (σε άλλο μέγεθος ή αποθήκευση)'} με ${(p.images || []).includes(twin.of) ? 'φωτογραφία που έχει ήδη το site' : 'άλλη προτεινόμενη'}`, level: 'sure', of: twin.of };
    }
    if (person && person.verdict === 'no') r = { category: person.category || 'wrong_product', why: 'Το είπες εσύ: ' + (CATS[person.category] || 'όχι σωστή'), level: 'sure', person: true };
    else if (person && person.verdict === 'yes') r = { category: 'right', why: 'Το επιβεβαίωσες εσύ', level: 'sure', person: true };
    const row = Object.assign({ u: x.u, src: x.src || '', label: CATS[r.category] }, r);
    if (NEVER.has(r.category) || r.category === 'accessory' && !o.keepAccessories) left.push(row);
    else { take.push(row); seen.add(k); }
  }
  const order = { right: 0, maybe: 1, uncertain: 2, accessory: 3, packaging: 4 };
  take.sort((a, b) => (order[a.category] ?? 5) - (order[b.category] ?? 5));
  return { take, left };
}

// ---------- the person's checks: a random sample of the proposed photos ----------
function data() { const d = store.read(KEY, null) || {}; d.items = d.items || {}; return d; }
/** The answers for one product → { url: answer } (for the gallery). */
function checksFor(k) { const out = {}; for (const x of Object.values(data().items)) if (x.k === k) out[x.url] = x; return out; }
/** A random sample of photos the program proposes now (pending «Φωτογραφίες» of Διορθώσεις), each on its own. */
function sample(n) {
  const fixes = require('./fixes');
  const done = data().items;
  const pool = [];
  for (const c of fixes.compute().items) {
    if (c.field !== 'images' || c.status !== 'pending') continue;
    const k = c.site + ':' + c.pid;
    for (const ph of c.photos || []) if (!done[k + '|' + ph.u]) pool.push({ k, name: c.name, ours: (c.from || [])[0] || c.img || '', url: ph.u, category: ph.category, why: ph.why, src: ph.src || (c.source && c.source.label) || '', productUrl: c.url, ai: ph.ai || null });
  }
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return { rows: pool.slice(0, Math.max(1, Math.min(30, Number(n) || 10))), left: pool.length };
}
/** A person's answer about one photo: category right → yes; any other → no; «uncertain» → not sure. */
function check(input, by) {
  const k = String(input.k || ''), url = String(input.url || '');
  if (!/^(sf|st):\d+$/.test(k) || !/^https?:\/\//.test(url)) throw new Error('Λάθος φωτογραφία.');
  const category = CATS[input.category] ? input.category : 'uncertain';
  const verdict = category === 'right' ? 'yes' : category === 'uncertain' ? 'unsure' : 'no';
  const row = { k, url: url.slice(0, 500), host: U.hostOf(url), verdict, category, by: by || '', at: U.nowIso(), sample: !!input.sample, ver: VER, prog: String(input.prog || '').slice(0, 30), cat: catOf(k), src: String(input.src || '').slice(0, 120) };
  store.update(KEY, {}, (d) => { d.items = d.items || {}; const prev = d.items[k + '|' + row.url]; if (prev && prev.sample) row.sample = true; d.items[k + '|' + row.url] = row; return d; });
  try { require('./fixes').invalidateSoon(5000); } catch (_) { /* not loaded */ } // (answers one after the other: one rebuild)
  return row;
}
/**
 * A whole photo proposal rejected in Διορθώσεις: every NEW photo of it is remembered as «no» for that product (it does
 * not come back when the research finds one more photo and the proposal changes) — and forgotten again on undo.
 */
function recordFromFixes(k, urls, by) {
  const at = U.nowIso();
  store.update(KEY, {}, (d) => { d.items = d.items || {}; for (const u of urls || []) { const id = k + '|' + String(u).slice(0, 500); if (d.items[id] && !d.items[id].fromFixes) continue; d.items[id] = { k, url: String(u).slice(0, 500), host: U.hostOf(u), verdict: 'no', category: 'rejected', by: by || '', at, sample: false, ver: VER, fromFixes: true, cat: catOf(k) }; } return d; });
}
function forgetFromFixes(k) {
  store.update(KEY, {}, (d) => { d.items = d.items || {}; for (const [id, x] of Object.entries(d.items)) if (x.k === k && x.fromFixes) delete d.items[id]; return d; });
}
function undo(input) {
  const id = String(input.k || '') + '|' + String(input.url || '').slice(0, 500);
  let had = null;
  store.update(KEY, {}, (d) => { d.items = d.items || {}; had = d.items[id] || null; delete d.items[id]; return d; });
  try { require('./fixes').invalidateSoon(5000); } catch (_) { /* not loaded */ } // (answers one after the other: one rebuild)
  return { ok: true, was: had ? had.category : null };
}
function catOf(k) { try { const [site, id] = k.split(':'); const p = require('./catalog').byId(site).get(Number(id)); return p ? String((p.catNames || [])[0] || '') : ''; } catch (_) { return ''; } }
/** What the program said about the photos a person judged: how often each category was right. */
function agreement() {
  const rows = Object.values(data().items).filter((x) => x.prog && x.verdict !== 'unsure');
  const by = {};
  for (const r of rows) { const b = by[r.prog] || (by[r.prog] = { n: 0, same: 0 }); b.n++; if ((r.prog === 'right') === (r.verdict === 'yes')) b.same++; }
  return by;
}

// ---------- the AI's eyes (only a model that really sees) ----------
const VISION_SCHEMA = {
  type: 'object',
  properties: {
    same_model: { type: 'string', enum: ['yes', 'no', 'unsure'] },
    same_colour: { type: 'string', enum: ['yes', 'no', 'unsure'] },
    same_shape: { type: 'string', enum: ['yes', 'no', 'unsure'] },
    matches_text: { type: 'string', enum: ['yes', 'no', 'unsure'] },
    same_product_or_kind: { type: 'string', enum: ['same_product', 'same_kind_only', 'different', 'unsure'] },
    other_version: { type: 'string', enum: ['yes', 'no', 'unsure'] },
    category: { type: 'string', enum: Object.keys(CATS) },
    why: { type: 'string' },
  },
  required: ['same_model', 'same_colour', 'same_shape', 'matches_text', 'same_product_or_kind', 'other_version', 'category', 'why'],
};
/**
 * Our photo ↔ a candidate, by a model that sees. Every part apart; the category it gives is a SECOND opinion: it can
 * only make a photo more doubtful (never «sure», never approved by itself). → { ...parts, category, why, model } or
 * throws when no model sees (the reason is said).
 */
async function visionCompare(ourUrl, theirUrl, ctx) {
  const localai = require('./localai');
  // (30/11) the model of the role «Όραση» (lib/aimodels.js): the person's choice, else the installed one Ollama says sees
  let vm;
  try { vm = { name: await localai.modelFor('photo'), how: 'ρόλος «Όραση»' }; } catch (e) { throw Object.assign(new Error(e.message), { code: 'no_vision' }); }
  const c = ctx || {};
  // (a product without a photo of its own: the candidate alone, judged against our title)
  if (!ourUrl) {
    const prompt1 = `Η εικόνα είναι υποψήφια φωτογραφία για το ΔΙΚΟ ΜΑΣ προϊόν: «${String(c.name || '').slice(0, 160)}»${c.title ? ` (από σελίδα με τίτλο «${String(c.title).slice(0, 160)}»)` : ''}.
Κρίνε ΧΩΡΙΣΤΑ: δείχνει αυτό το μοντέλο; αυτό το χρώμα; συμφωνεί με τον τίτλο της σελίδας; ίδιο προϊόν ή μόνο ίδιο είδος; ενδείξεις άλλης έκδοσης (PRO, MK2, V2); Στο «ίδιο σχήμα» απάντησε «unsure» (δεν υπάρχει δική μας φωτογραφία).
Και διάλεξε κατηγορία: ${Object.entries(CATS).map(([k, v]) => `${k} = ${v}`).join(' · ')}.
Αν δεν είσαι βέβαιος, «unsure». Στο why μία σύντομη φράση (έως 12 λέξεις). Απάντησε JSON.`;
    const a1 = await localai.askJson(prompt1, VISION_SCHEMA, (o) => (o && CATS[o.category] ? o : null), { model: vm.name, task: 'photo', imageSide: 896, imageUrls: [theirUrl], maxTokens: 450, timeout: 180000 });
    return Object.assign({}, a1.data, { model: a1.model || vm.name, how: vm.how, alone: true });
  }
  const prompt = `Η πρώτη εικόνα είναι το ΔΙΚΟ ΜΑΣ προϊόν: «${String(c.name || '').slice(0, 160)}». Η δεύτερη είναι υποψήφια φωτογραφία από άλλη σελίδα${c.title ? ` με τίτλο «${String(c.title).slice(0, 160)}»` : ''}.
Κρίνε ΧΩΡΙΣΤΑ: ίδιο μοντέλο; ίδιο χρώμα; ίδιο σχήμα και βασικά χαρακτηριστικά; συμφωνεί με τον τίτλο της σελίδας; ίδιο προϊόν ή μόνο ίδιο είδος; ενδείξεις άλλης έκδοσης (PRO, MK2, V2);
Και διάλεξε κατηγορία: ${Object.entries(CATS).map(([k, v]) => `${k} = ${v}`).join(' · ')}.
Αν δεν είσαι βέβαιος, «unsure». Στο why μία σύντομη φράση (έως 12 λέξεις). Απάντησε JSON.`;
  // (1/12: the model saw one small picture but answered NOTHING to the two photos at once) two at once first; empty →
  // the candidate alone against our title (and remembered for an hour: no time lost on the two-photo question)
  if (!(twoFail.model === vm.name && Date.now() - twoFail.at < 3600e3)) {
    try {
      const a = await localai.askJson(prompt, VISION_SCHEMA, (o) => (o && CATS[o.category] ? o : null), { model: vm.name, task: 'photo', imageSide: 896, imageUrls: [ourUrl, theirUrl], maxTokens: 450, timeout: 180000 });
      return Object.assign({}, a.data, { model: a.model || vm.name, how: vm.how });
    } catch (e) {
      // (1/12 audit) OUR photo cannot be read (gone, not an image…): the candidate is judged alone — its own state is unknown,
      // never «gone» because of ours
      const oursFailed = e && /^image_/.test(String(e.code || '')) && (e.imageIndex === 0 || (e.imageUrl && e.imageUrl === String(ourUrl).slice(0, 500)) || (!Number.isInteger(e.imageIndex) && String(e.message || '').includes(String(ourUrl).slice(0, 90))));
      if (oursFailed) { const one = await visionCompare('', theirUrl, ctx); return Object.assign(one, { how: vm.how + ' · μία φωτογραφία (η δική μας δεν διαβάζεται)' }); }
      // two at once gave nothing / too slow (a processor-only Ollama after a graphics-card crash): one at a time
      const slow = e && (e.code === 'timeout' || /άργησε|timeout|timed out/i.test(String(e.message || '')));
      if (!(e && (e.code === 'empty' || e.code === 'bad_json' || slow || /δεν έδωσε (έγκυρη|απάντηση)/.test(String(e.message || ''))))) throw e;
      twoFail.model = vm.name; twoFail.at = Date.now();
    }
  }
  const one = await visionCompare('', theirUrl, ctx);
  return Object.assign(one, { how: vm.how + ' · μία φωτογραφία (με τον τίτλο μας)' });
}
const twoFail = { model: '', at: 0 };
/** The AI's answer can only add doubt: a «right» photo stays as the rules said; anything else → «look at it». */
function withVision(row, v) {
  if (!v) return row;
  // (1/12 audit) one photo judged alone (no photo of ours next to it) is mostly «unsure»: only an explicit NO counts there
  const bad = v.alone
    ? v.same_model === 'no' || v.same_colour === 'no' || v.other_version === 'yes' || ['other_colour', 'other_version', 'wrong_product', 'accessory', 'packaging', 'generic', 'poor'].includes(v.category)
    : v.same_model === 'no' || v.same_colour === 'no' || v.other_version === 'yes' || v.same_product_or_kind !== 'same_product' || (v.category && v.category !== 'right');
  return Object.assign({}, row, { ai: { category: v.category, colour: v.same_colour, model: v.same_model, version: v.other_version, kind: v.same_product_or_kind, why: v.why, by: v.model }, ...(bad && row.category === 'right' ? { category: 'maybe', label: CATS.maybe, why: (row.why ? row.why + ' · ' : '') + 'το AI είδε: ' + (v.why || CATS[v.category] || 'διαφορά') } : {}) });
}

// ---------- the AI's eyes on the proposed photos, a few at a time (30/11) ----------
// When the computer may use its AI (night / idle / «always» — lib/userpresence.js), the model of the role «Όραση»
// (gemma3:4b) looks at photos waiting in Διορθώσεις: each photo once per model. Its answer only ADDS doubt (a «right»
// photo becomes «look at it», with what it saw) — never makes one sure, never approves, never removes one.
const VKEY = 'photo-vision'; // { items: { 'site:id|url': { model, at, category, same_model, same_colour, other_version, kind, why, error } } }
function visionData() { const d = store.read(VKEY, null) || {}; d.items = d.items || {}; return d; }
/** The AI's answers for one product → { url: answer }. */
function visionFor(k) { const out = {}; for (const [id, x] of Object.entries(visionData().items)) if (id.startsWith(k + '|')) out[id.slice(k.length + 1)] = x; return out; }
/** All the AI's answers by product (for fixes.compute: one read) → { k: { url: answer } } */
function visionAll() { const o = {}; for (const [id, x] of Object.entries(visionData().items)) { const i = id.indexOf('|'); (o[id.slice(0, i)] = o[id.slice(0, i)] || {})[id.slice(i + 1)] = x; } return o; }
/**
 * One round: up to n photos of pending photo proposals that the AI has not looked at (and no person answered). →
 * { looked, doubt, skipped, errors, model, left, stopped }. budgetMs: stops in time (the next round goes on).
 */
const ROW_OF = (model, v) => ({ model, at: U.nowIso(), category: v.category, same_model: v.same_model, same_colour: v.same_colour, other_version: v.other_version, kind: v.same_product_or_kind, why: String(v.why || '').slice(0, 200), alone: !!v.alone });
const RETRY_WRITE = (write, id, model, e, prev) => { write(id, { model, at: U.nowIso(), error: 'retry', code: String((e && e.code) || 'failed').slice(0, 20), why: String((e && e.message) || '').slice(0, 160), tries: (prev.tries || 0) + 1, retryAt: new Date(Date.now() + 12 * 3600e3 * Math.min(4, (prev.tries || 0) + 1)).toISOString() }); };
async function visionRound(n, opts) {
  const o = opts || {};
  const localai = require('./localai');
  let model;
  try { model = await localai.modelFor('photo'); } catch (e) { return { looked: 0, doubt: 0, skipped: 0, errors: 0, error: e.message, model: '' }; }
  const fixes = require('./fixes');
  const seen = visionData().items, persons = data().items;
  const byK = (items, cut) => { const m = new Map(); for (const [id, x] of Object.entries(items)) { const i = id.indexOf('|'); const k0 = id.slice(0, i); let o2 = m.get(k0); if (!o2) m.set(k0, o2 = {}); o2[cut ? id.slice(i + 1) : x.url || id.slice(i + 1)] = x; } return m; };
  const pk = byK(persons), vk = byK(seen, true);
  const personsOf = (k) => pk.get(k), visionOf = (k) => vk.get(k);
  const pool = [];
  for (const c of fixes.compute().items) {
    if (c.field !== 'images' || c.status !== 'pending') continue;
    const k = c.site + ':' + c.pid;
    for (const ph of c.photos || []) {
      const id = k + '|' + ph.u;
      // (a photo the model could not answer lately waits 12 hours: never the same 3 photos stopping every round — 1/12 audit)
      if (persons[id] || (seen[id] && seen[id].model === model && !(seen[id].retryAt && Date.now() > new Date(seen[id].retryAt).getTime()))) continue;
      // (14/12) the same picture under another address, already looked at by a person or by the AI: not again
      if (!seen[id] && (lookup(personsOf(k), ph.u) || lookup(visionOf(k), ph.u))) continue;
      if (ph.category !== 'right' && ph.category !== 'maybe') continue; // (the rules already keep the others out)
      pool.push({ id, k, name: c.name, ours: (c.from || [])[0] || '', url: ph.u, title: '' });
    }
  }
  let t0 = Date.now(); const budget = o.budgetMs || 20 * 60000;
  const out = { looked: 0, doubt: 0, skipped: 0, errors: 0, model, left: pool.length };
  const write = (id, row) => store.update(VKEY, {}, (d) => { d.items = d.items || {}; d.items[id] = row; const ks = Object.keys(d.items); if (ks.length > 6000) for (const x of ks.slice(0, ks.length - 6000)) delete d.items[x]; return d; });
  let errorsInRow = 0;
  const batch = pool.slice(0, Math.max(1, Math.min(60, Number(n) || 12)));
  // (14/12 owner «η σύγκριση εικόνων με AI πιο γρήγορα») two photos at a time to the same Ollama (it answers both on the
  //  graphics card; what does not fit waits in its own line, never breaks — SFK_VISION_PARALLEL), not one after another
  const K = Math.max(1, Math.min(4, Number(process.env.SFK_VISION_PARALLEL) || 2));
  let next = 0, halt = false;
  const one = async (x) => {
    if (o.onStep) o.onStep(out.looked + out.skipped, batch.length, x.name);
    // (2/12) the research waits for the same Ollama: a moment aside first (the time does not count against the batch)
    { const w = await require('./aipool').yieldNow(); if (w) t0 += w; }
    try {
      const v = await visionCompare(x.ours, x.url, { name: x.name, title: x.title });
      const row = ROW_OF(model, v);
      write(x.id, row);
      out.looked++; errorsInRow = 0;
      if (withVision({ category: 'right', why: '' }, v).category !== 'right') out.doubt++;
    } catch (e) {
      // a photo the model cannot read (WebP, too big): written once, not asked again; anything else: tried next round
      // (1/12) an answer the model gave unclear for THIS photo (cut, repeated): set aside too — never the same first photo
      // stopping every round
      if (e && e.code && (/^image_/.test(e.code) || e.code === 'not_vision' || e.code === 'bad_json')) { write(x.id, { model, at: U.nowIso(), error: e.code, why: String(e.message).slice(0, 160) }); out.skipped++; return; }
      out.errors++; errorsInRow++;
      const systemic = e && (e.code === 'no_vision' || e.code === 'no_worker' || e.code === 'disabled' || e.code === 'old_worker');
      if (!systemic) { const prev = (visionData().items || {})[x.id] || {}; RETRY_WRITE(write, x.id, model, e, prev); }
      if (systemic || errorsInRow >= 3) { out.error = e.message; halt = true; }
    }
  };
  const lane = async () => {
    while (!halt && next < batch.length) {
      if (Date.now() - t0 > budget || (o.allowed && !o.allowed())) { out.stopped = Date.now() - t0 > budget ? 'χρόνος' : 'δουλεύεις στο PC'; halt = true; break; }
      await one(batch[next++]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(K, batch.length) }, lane));
  out.left = Math.max(0, pool.length - out.looked - out.skipped);
  if (out.looked) { try { require('./fixes').invalidateSoon(); } catch (_) { /* not loaded */ } }
  // (1/12 «Το μοντέλο gemma3:4b δεν έδωσε απάντηση» — again) an empty answer: WHY, asked once an hour (text? a picture?
  // the Ollama version?) and said with what to do — instead of the same sentence every 5 minutes
  if (out.error && !out.looked && /δεν έδωσε απάντηση|empty/i.test(out.error)) {
    try {
      const prev = store.read(DIAG_KEY, null);
      // (1/12: the old text «ρωτά πλέον με τρεις τρόπους…» stayed after the update) kept an hour, but only for the SAME
      // version of the diagnosis: a new one asks again at once
      const d = prev && prev.model === model && prev.v === DIAG_VER && Date.now() - new Date(prev.at).getTime() < 3600e3 ? prev : Object.assign(await localai.visionProbe(model), { v: DIAG_VER });
      if (d !== prev) store.write(DIAG_KEY, d);
      out.error = `${d.why} → ${d.fix}`; out.diag = d;
    } catch (_) { /* the plain error stays */ }
  }
  return out;
}

const DIAG_KEY = 'ai-vision-diag';
const DIAG_VER = 2; // (2: also two pictures at once; the photo alone when two give nothing)
module.exports = { lookup, _resetTwo: () => { twoFail.model = ''; twoFail.at = 0; }, DIAG_KEY, VKEY, visionFor, visionAll, visionRound, ourKeysOf, recordFromFixes, forgetFromFixes, KEY, VER, CATS, NEVER, classify, gallery, keyOf, sample, check, undo, checksFor, agreement, visionCompare, withVision, VISION_SCHEMA };
