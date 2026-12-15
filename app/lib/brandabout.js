'use strict';
// SF Κέντρο — what a brand says of itself on its OWN site, written in Greek in 2–3 sentences for the descriptions of the
// categories (asked 14/12: «δεν θέλω να λέει "διάλεξε ανάμεσα στα μοντέλα των…" … να έχει κάνει μια έρευνα για αυτές τις
// μάρκες … να διασταυρώσεις τις πληροφορίες που παίρνουμε από τις μάρκες που βλέπουμε ότι έχουν το site τους και έχουν
// έγκυρες πληροφορίες, να γράφει 2-3 λόγια, πολύ ωραία, να έχει ωραίο ύφος»).
//   source   ONLY the brand's own site, and only when it is known as its own: the registry's official site (seed / the
//            person's «Ναι») = «σίγουρο», or the site the program's own check found for it AND the same check found the
//            brand in ≥2 independent shops (verdict «verified») = «διασταυρωμένο». Nothing else is read.
//   read     the home page + up to 3 «about» pages of the same site (links named about / company / history …): the meta
//            description and the paragraphs that talk about the brand (never cookies, shipping, prices, newsletters, other
//            brands of our catalog)
//   write    the local AI (Ollama) turns those sentences into 2–3 Greek sentences in the shop's tone; then the guard: every
//            number / material must be in the source, no other brand, no «εμείς», no «ο καλύτερος» the source never said,
//            no country other than the registry's, really Greek. What does not pass is taken out; too little = nothing.
//   use      lib/catdesc puts it first in a brand category's text, with its source (the page). Never in a category of a
//            kind: those name no brand at all.
const U = require('./util');

const STORE = 'brand-about';
const FRESH_DAYS = 120;
const sq = (s) => U.foldKey(String(s || '')).replace(/[^A-Z0-9Α-Ω]/g, '');
const strip = (s) => U.collapse(U.decodeEntities(String(s || '').replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')));

// the talk of a shop / a site, never of a brand
const NOISE = /(cookie|privacy|datenschutz|newsletter|subscribe|abonn|sign ?up|log ?in|warenkorb|basket|\bcart\b|checkout|shipping|versand|delivery|free returns|€|\$|£|\bprice|\bpreis|discount|rabatt|sale\b|% off|javascript|browser|captcha|copyright|all rights reserved|terms (and|&) conditions|\bagb\b|impressum|imprint|click here|read more|mehr erfahren|learn more|shop now|add to|wishlist|gift card|follow us|instagram|facebook|youtube|tiktok|twitter|whatsapp|e-?mail|tel\.|phone|fax|address|adresse|opening hours|öffnungszeiten|we use|wir verwenden|this site|diese website|dealer locator|händler|retailer|distributor|job|career|karriere)/i;
// what an «about» text says (en / de / it / fr / es / pl / el)
const ABOUT = /(founded|established|since \d|in \d{4}|family|company|brand|manufactur|develop|design|engineer|quality|tradition|heritage|history|mission|innovation|military|tactical|outdoor|hunting|police|professional|gegründet|seit \d|unternehmen|marke|hersteller|entwick|qualität|tradition|familie|fondat|azienda|marchio|fondée|entreprise|marque|fundad|empresa|marca|założ|firma|marka|ιδρύθηκε|εταιρ|μάρκα|κατασκευ)/i;
const ABOUT_LINK = /(about|ueber-uns|uber-uns|über|ueber|company|unternehmen|history|geschichte|our-story|story|who-we-are|wir-sind|chi-siamo|azienda|qui-sommes|entreprise|quienes-somos|empresa|o-nas|o-firmie|sxetika|σχετικά|εταιρεία|heritage|mission|philosophy|philosophie)/i;

function read() { try { return require('./store').read(STORE, null) || {}; } catch (_) { return {}; } }
/** What is kept for a brand → { name, host, url, sure, src: [{ text, url }], el, model, at, … } · null. */
function of(name) { const r = read()[sq(name)]; return r || null; }

/**
 * The brand's own site, and how sure we are of it → { host, url, sure: 'registry' | 'check' } · null.
 * (never a «πιθανό» site alone: the program's own find counts only with the same check's ≥2 independent shops)
 */
function ownSite(name) {
  const B = (() => { try { return require('./brands'); } catch (_) { return null; } })();
  if (B) {
    try {
      const r = B.resolve(name);
      const sites = B.officialSites(r ? r.canon : name) || [];
      if (sites.length) return { host: sites[0], url: 'https://' + sites[0] + '/', sure: 'registry' };
    } catch (_) { /* none */ }
  }
  try {
    const BC = require('./brandcheck');
    const res = BC.resultOf(name);
    const k = BC.knowledgeOf(name);
    const off = (res && res.official) || (k && k.official);
    if (off && off.host && res && res.verdict === 'verified') {
      // (the person said «όχι» to this site for this brand: never)
      let refused = false;
      try { refused = [...B.officialRejected()].some((x) => x === B.sq(B.canon(name)) + '|' + U.siteOf(off.host)); } catch (_) { refused = false; }
      if (!refused) return { host: U.siteOf(off.host) || off.host, url: off.url || 'https://' + off.host + '/', sure: 'check' };
    }
  } catch (_) { /* none */ }
  return null;
}

const knownOthers = (key) => { try { return [...require('./catalog').knownBrands().keys()].map(sq).filter((b) => b.length >= 3 && b !== key); } catch (_) { return []; } };
const wordsOf = (t) => new Set(U.foldKey(t).split(/[^A-Z0-9Α-Ω]+/).filter((w) => w.length >= 3));
// another brand of our catalog named in a sentence (HELIKON-TEX is two words in the text, one key: pairs count too)
const namesOther = (t, others) => {
  const w = U.foldKey(t).split(/[^A-Z0-9Α-Ω]+/).filter(Boolean);
  const ws = new Set(w.filter((x) => x.length >= 3));
  for (let i = 0; i + 1 < w.length; i++) ws.add(w[i] + w[i + 1]);
  return others.some((b) => ws.has(b));
};

/**
 * The sentences of one page that talk about the brand → [{ text, url, score }] (best first).
 * o: { others: [keys of the other brands of our catalog], about: true for an «about» page }
 */
function sentencesOf(brand, html, url, o) {
  const opt = o || {};
  const key = sq(brand);
  const others = opt.others || [];
  const s = String(html || '');
  const meta = [];
  for (const m of s.matchAll(/<meta[^>]+>/gi)) {
    const tag = m[0];
    if (!/(name|property)=["'](description|og:description)["']/i.test(tag)) continue;
    const c = tag.match(/content=["']([^"']{20,800})["']/i);
    if (c) meta.push(strip(c[1]));
  }
  const paras = [...s.replace(/<(header|footer|nav|form|aside)[\s\S]*?<\/\1>/gi, ' ').matchAll(/<(p|h2|h3)[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => strip(m[2])).filter((t) => t.length >= 40);
  const out = [];
  const seen = new Set();
  for (const block of meta.concat(paras)) {
    for (const t0 of block.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜΑ-Ω«"])/)) {
      const t = U.collapse(t0);
      if (t.length < 40 || t.length > 420 || NOISE.test(t)) continue;
      const ws = wordsOf(t);
      if (namesOther(t, others)) continue;
      const k = t.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      const names = ws.has(key) || sq(t).includes(key);
      const about = ABOUT.test(t);
      if (!names && !about) continue;
      out.push({ text: t, url, score: (names ? 3 : 0) + (about ? 2 : 0) + (opt.about ? 1 : 0) + (/\b(1[89]\d\d|20[0-2]\d)\b/.test(t) ? 1 : 0) });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The «about» pages a home page links to, on the same site → [url] (≤3). */
function aboutLinks(html, base) {
  const out = [];
  let site = '';
  try { site = U.siteOf(new URL(base).host); } catch (_) { return out; }
  for (const m of String(html || '').matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u;
    try { u = new URL(U.decodeEntities(m[1]), base); } catch (_) { continue; }
    if (!/^https?:$/.test(u.protocol) || U.siteOf(u.host) !== site) continue;
    const label = strip(m[2]);
    if (!ABOUT_LINK.test(u.pathname) && !(label.length <= 40 && ABOUT_LINK.test(label))) continue;
    if (/\.(pdf|jpe?g|png|zip)$/i.test(u.pathname) || /(career|karriere|jobs?|privacy|datenschutz|imprint|impressum|contact|kontakt)/i.test(u.pathname)) continue;
    const href = u.origin + u.pathname;
    if (!out.includes(href)) out.push(href);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * Read the brand's own site → the kept record. o: { fetch(url) → { url, text } (tests), ai(prompt) → text (tests),
 * signal, force }. Without an own site nothing is read: { skipped: 'no-site' }.
 */
async function refresh(name, o) {
  const opt = o || {};
  const n = U.collapse(String(name || '')).slice(0, 60);
  const key = sq(n);
  if (key.length < 2) throw new Error('Ποια μάρκα;');
  const site = opt.site || ownSite(n);
  if (!site) return { name: n, skipped: 'no-site', text: `Δεν ξέρω ακόμα το επίσημο site της ${n}: πρώτα «Έλεγξε τη μάρκα» ή γράψε το στο μητρώο.` };
  const get = opt.fetch || (async (url) => { const r = await require('./http').get(url, { timeout: 12000, retries: 0, maxBytes: 1500000, signal: opt.signal }); return { url: r.url, text: r.text }; });
  const others = opt.others || knownOthers(key);
  const pages = [], src = [];
  let err = '';
  try {
    const home = await get(site.url);
    // (still the brand's own site after redirects: another host = not its words)
    let finalSite = site.host;
    try { finalSite = U.siteOf(new URL(home.url || site.url).host); } catch (_) { /* as asked */ }
    if (finalSite !== U.siteOf(site.host)) throw new Error(`το ${site.host} οδηγεί στο ${finalSite}`);
    pages.push(home.url || site.url);
    src.push(...sentencesOf(n, home.text, home.url || site.url, { others }));
    for (const u of aboutLinks(home.text, home.url || site.url)) {
      try {
        const p = await get(u);
        let h = '';
        try { h = U.siteOf(new URL(p.url || u).host); } catch (_) { h = ''; }
        if (h !== finalSite) continue;
        pages.push(p.url || u);
        src.push(...sentencesOf(n, p.text, p.url || u, { others, about: true }));
      } catch (_) { /* that page did not open */ }
    }
  } catch (e) { err = e.message || String(e); }
  // the best sentences, ≤1.600 characters (what the AI reads)
  const best = [];
  let len = 0;
  for (const x of src.sort((a, b) => b.score - a.score)) {
    if (best.some((y) => y.text === x.text)) continue;
    if (len + x.text.length > 1600) continue;
    best.push({ text: x.text, url: x.url }); len += x.text.length;
    if (best.length >= 8) break;
  }
  const rec = { name: n, key, host: site.host, url: site.url, sure: site.sure, pages, src: best, readAt: U.nowIso(), error: err || (best.length ? '' : 'καμία πρόταση για τη μάρκα στις σελίδες της') };
  if (best.length) Object.assign(rec, await write(n, best, opt));
  rec.at = U.nowIso();
  if (!opt.noSave) require('./store').update(STORE, {}, (d) => { const prev = d[key]; d[key] = Object.assign({}, rec, prev && prev.person ? { el: prev.el, person: prev.person } : {}); return d; });
  return rec;
}

const COUNTRY_WORDS = /(ελληνικ|γερμανικ|αμερικ|ιταλικ|ταϊβαν|ταιβαν|τσεχικ|ισπανικ|σουηδικ|πολωνικ|βρετανικ|αγγλικ|γαλλικ|αυστριακ|ελβετικ|φινλανδ|νορβηγ|δανικ|ιαπων|κινεζ|κινέζ|ολλανδ|βελγικ|τουρκικ|ισραηλ|καναδ|αυστραλ|πορτογαλ|σλοβεν|κροατ|ρωσικ|κορεατ|βουλγαρ)/i;
const SUPER = /(καλύτερ|κορυφαί|νούμερο (1|ένα)|απόλυτ|μοναδικ|ασύγκριτ|παγκόσμιος ηγέτ|ηγέτιδα|θρυλικ)/i;
const SUPER_SRC = /(best|leading|leader|top|unique|number one|no\. ?1|legendary|world.?class|führend|beste|einzigartig|migliore|leader)/i;

/**
 * Two to three Greek sentences from the brand's own sentences, guarded → { el, model, removed, notes } (el '' = nothing
 * that passed). o.ai(prompt) → text replaces the local AI (tests).
 */
async function write(name, src, o) {
  const opt = o || {};
  const source = src.map((x) => x.text).join('\n');
  const prompt = `Είσαι κειμενογράφος ελληνικού ηλεκτρονικού καταστήματος στρατιωτικών, τακτικών, κυνηγετικών και outdoor ειδών.
Γράψε 2 έως 3 προτάσεις στα ελληνικά που παρουσιάζουν τη μάρκα ${name}, για την περιγραφή της κατηγορίας της στο κατάστημα.
Κανόνες:
- Χρησιμοποίησε ΜΟΝΟ όσα λέει το κείμενο του επίσημου site της μάρκας παρακάτω. Μην προσθέσεις χρονολογίες, αριθμούς, χώρες, υλικά, πιστοποιήσεις ή πελάτες που δεν γράφει.
- Τρίτο πρόσωπο («Η ${name} …»), ποτέ «εμείς» ή «μας». Καμία άλλη μάρκα, κανένα όνομα μοντέλου, καμία τιμή, καμία προτροπή αγοράς.
- Ύφος ζεστό, επαγγελματικό και ρέον, σαν καλό περιοδικό εξοπλισμού: τι είναι η μάρκα, τι τη χαρακτηρίζει, για ποιους φτιάχνει. Χωρίς υπερβολές.
- Συνολικά 200 έως 420 χαρακτήρες. Επέστρεψε ΜΟΝΟ τις προτάσεις, χωρίς τίτλο, χωρίς εισαγωγικά.

ΚΕΙΜΕΝΟ ΤΟΥ ΕΠΙΣΗΜΟΥ SITE:
${source}`;
  let text = '', model = '';
  try {
    if (opt.ai) { text = String(await opt.ai(prompt) || ''); model = 'test'; } else {
      const a = await require('./localai').ask(prompt, { maxTokens: 500, temperature: 0.4, task: 'text', quietLog: true });
      text = a.text; model = a.model;
    }
  } catch (e) { return { el: '', model: '', removed: [], notes: ['Το AI δεν απάντησε: ' + (e.message || e)], aiError: true }; }
  return Object.assign(guard(name, text, source), { model });
}

/** The guard of a Greek text against its source → { el, removed, notes }. */
function guard(name, text, source) {
  const key = sq(name);
  const others = (() => { try { return knownOthers(key); } catch (_) { return []; } })();
  const regCountry = (() => { try { const r = require('./brands').resolve(name); return r && r.entry && r.entry.origin === 'seed' && (r.entry.sources || []).length ? String(r.entry.country || '').toUpperCase() : ''; } catch (_) { return ''; } })();
  const regAdj = regCountry ? (require('./catdesc').COUNTRY[regCountry] || '') : '';
  const clean = String(text || '').replace(/^["«“]+|["»”]+$/g, '').replace(/\*\*/g, '').replace(/^#+.*$/gm, '').replace(/\s+/g, ' ').trim();
  // numbers and materials: the same guard as the products' AI descriptions (lib/localai.guardFacts)
  const g = require('./localai').guardFacts(clean.split(/(?<=[.!;])\s+/).join('\n'), source);
  const removed = g.removed.slice();
  const keep = [];
  for (const s of g.text.split('\n').map((x) => U.collapse(x)).filter(Boolean)) {
    const latin = (s.match(/[A-Za-z]/g) || []).length, greekN = (s.match(/[Ͱ-Ͽ]/g) || []).length;
    const why = namesOther(s, others) ? 'άλλη μάρκα'
      : /(^|[\s,.(])(εμείς|μας)([\s,.;!)]|$)/i.test(s) ? 'πρώτο πρόσωπο'
        : SUPER.test(s) && !SUPER_SRC.test(source) ? 'υπερβολή που δεν γράφει το site'
          : COUNTRY_WORDS.test(s) && regAdj && !U.stripTonos(s).toLowerCase().includes(U.stripTonos(regAdj).toLowerCase().slice(0, 6)) ? 'χώρα που διαφωνεί με το μητρώο'
            : COUNTRY_WORDS.test(s) && !regAdj ? 'χώρα χωρίς ελεγμένη πηγή'
              : greekN < latin ? 'όχι ελληνικά'
                : /(€|ευρώ|τιμή|αγοράστε|παραγγ|καλάθι|προσφορ)/i.test(s) ? 'κατάστημα / τιμή'
                  : s.length < 30 ? 'πολύ μικρή' : '';
    if (why) { removed.push(s + ' (' + why + ')'); continue; }
    keep.push(/[.!…]$/.test(s) ? s : s + '.');
  }
  // 2–3 sentences, ≤ ~480 characters
  const out = [];
  let len = 0;
  for (const s of keep) { if (out.length >= 3 || (out.length && len + s.length > 480)) break; out.push(s); len += s.length; }
  const el = out.length && (out.length >= 2 || len >= 120) ? out.join(' ') : '';
  const notes = [];
  if (removed.length) notes.push(`Αφαιρέθηκαν ${removed.length} φράσεις που δεν στηρίζονται στο επίσημο site.`);
  if (!el) notes.push('Δεν έμεινε αρκετό κείμενο που να στηρίζεται στο επίσημο site.');
  return { el, removed, notes };
}

/** Is it time to read the brand's site (again)? An own site, and nothing / an old / an unwritten reading. */
function due(name, now) {
  const t = now || Date.now();
  const r = of(name);
  if (r && r.person) return false;
  if (!ownSite(name)) return false;
  if (!r) return true;
  const age = t - Date.parse(r.at || 0);
  if (r.aiError && age > 6 * 36e5) return true; // (the AI was off: again once it may be on)
  if (!r.el && r.src && r.src.length && age > 3 * 864e5) return true;
  return age > FRESH_DAYS * 864e5;
}

/**
 * The brands to read next: first those of our brand categories without a description (what the person waits for),
 * then the other brands of our categories → [names] (≤ max).
 */
function next(max) {
  const out = [];
  try {
    const CS = require('./catstructure');
    const S = CS.structure('sf');
    const without = [], withD = [];
    for (const c of S.idx.cats) {
      const k = S.brandOf.get(c.id);
      if (!k || !(S.byCat.get(c.id) || []).length) continue;
      const nm = (() => { try { const r = require('./brands').resolve(k); return r ? r.canon : c.name; } catch (_) { return c.name; } })();
      (strip(c.desc).length < 20 ? without : withD).push(nm);
    }
    for (const nm of without.concat(withD)) {
      if (out.length >= (max || 5)) break;
      if (out.some((x) => sq(x) === sq(nm))) continue;
      if (due(nm)) out.push(nm);
    }
  } catch (_) { /* no catalog */ }
  return out;
}

/** The person's own words for the brand (they win over the AI's, kept until «Αναίρεση»). */
function setPerson(name, el, by) {
  const key = sq(name);
  const text = U.collapse(String(el || '')).slice(0, 600);
  require('./store').update(STORE, {}, (d) => {
    if (!text) { if (d[key]) { delete d[key].person; } return d; }
    d[key] = Object.assign({}, d[key] || { name, key }, { el: text, person: String(by || 'person').slice(0, 60), at: U.nowIso() });
    return d;
  });
  return of(name);
}

module.exports = { STORE, of, read, ownSite, sentencesOf, aboutLinks, refresh, write, guard, due, next, setPerson };
