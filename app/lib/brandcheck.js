'use strict';
// SF Κέντρο — «Έλεγξε τη μάρκα» (asked 9/12): is a name the program found in the titles a real brand? The internet is
// asked the way the research asks it (the same engines, at their own calm pace, lib/supplierfind.searchWide), and the
// answer is ONLY what the results show:
//   Επαληθευμένη  its own site (the name in the address, the name in the page) AND ≥2 independent shops that sell it
//   Λίγες πηγές   one of the two only (a small brand, a new one, a line of another brand) — a person looks
//   Δεν βρέθηκε   nothing: maybe a model, a material, a word of the title — not a brand
// Nothing enters the brand registry by itself: «Καταχώρησε ως μάρκα» is the person's click (brands.decide, undoable).
// Our own shops, marketplaces, social sites and price comparisons are never a proof (two pages of one shop = one).
const U = require('./util');

const STORE = 'brand-checks';
const OWN = /(^|\.)(specialforces|stratiotikaeidi)\.gr$/i;
const LABEL = { verified: 'Επαληθευμένη μάρκα', small: 'Λίγες πηγές (για ματιά)', notfound: 'Δεν βρέθηκε στο internet', error: 'Δεν έγινε ο έλεγχος' };
const sq = (s) => U.foldKey(String(s || '')).replace(/[^A-Z0-9Α-Ω]/g, '');
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; } };
const slug = (s) => U.slugify(String(s || '')).replace(/-/g, '');

/** The searches for a name: the name alone, and the name with «official» (its own site comes up first). */
function queriesFor(name, kind, more) {
  const n = U.collapse(name);
  const m = more || {};
  // (11/12 «δεν βρίσκει πολλές… μήπως δεν είναι καλή η λογική;») a name alone brings its own site and pages ABOUT it
  // (news, Wikipedia: PENTAGON, CONDOR) — the shops that SELL it come up with one of OUR models of it, and the Greek shops
  // with the Greek word of what it is: the two searches that find the independent shops the proof needs
  // (11/12 «να καταλαβαίνει βάσει της κατηγορίας τι να ψάξει — κιάλια BRAUN κατασκευαστής — χωρίς να περιορίζεται σε ένα:
  // μια μάρκα έχει 4–5 διαφορετικά προϊόντα») every kind of OUR products of it gets its own search, the first one also
  // with «κατασκευαστής» (its maker / own site)
  const kinds = (m.kinds || []).map((k) => k.gr).filter(Boolean);
  if (!kinds.length && m.gr) kinds.push(m.gr);
  return [`"${n}"`, `"${n}" official site`].concat(kinds.length ? [`"${n}" ${kinds[0]} κατασκευαστής`] : [], kind ? [`"${n}" ${kind}`] : [], kinds.slice(0, 5).map((g) => `"${n}" ${g}`), m.model ? [`"${n}" "${m.model}"`] : []);
}

// a page that SELLS (a shop's product / brand / category page) — not a page that only talks about the name
const SHOPPATH = /\/(products?|p|shop|store|item|items|proion|proionta|catalog|catalogue|collections?|brands?|manufacturers?|marka|marques?|marken|kategori[ae]?|category|categories|buy|artikel|produkt|produit|prodotto|producto)(\/|[-_.]|$)/i;
const SHOPWORD = /(shop|store|tactical|army|military|militar|outdoor|hunting|kynig|airsoft|survival|gear|equipment|knives|knife|militaria|surplus|police|security|camping|sport)/i;
const SELLTEXT = /(€|\$|£|eur\b|τιμή|τιμη|σε απόθεμα|διαθέσιμο|καλάθι|αγορά|add to cart|in stock|buy now|kaufen|warenkorb|price|prix|prezzo|precio|cena)/i;
const NOTSHOP = /(\.gov|\.mil|\.edu|\.ac\.[a-z]+)$|(^|\.)(news|times|post|herald|guardian|reuters|bbc|cnn|nytimes|forbes|bloomberg|magazine|blog|blogspot|wordpress|medium|forum|wiki|fandom|press|tv|radio|gazette|kathimerini|naftemporiki|protothema|iefimerida|in|newsbomb|ertnews|imdb|github|archive)\./i;
const NOTSHOPPATH = /\/(news|blog|article|articles|forum|threads?|wiki|press|story|stories|video|watch)(\/|$)/i;
/** Does a result look like a shop selling the name (not a page that only mentions it)? slugName: the name as in addresses. */
function shopLike(h, slugName, strongQuery) {
  const host = hostOf(h.url);
  let path = '';
  try { path = decodeURIComponent(new URL(h.url).pathname).toLowerCase(); } catch (_) { path = ''; }
  if (NOTSHOP.test(host) || NOTSHOPPATH.test(path)) return false;
  const text = `${h.title || ''} ${h.snippet || ''}`;
  if (SHOPPATH.test(path) || SELLTEXT.test(text) || SHOPWORD.test(host)) return true;
  // the name in a page's address (…/nordkap-alpha, /p/nordkap-omega) — a product page of it
  if (slugName && slugName.length >= 3 && path.replace(/[^a-z0-9]/g, '').includes(slugName)) return true;
  // a result of «name + our model» / «name + what it is» that writes both: a product of it
  return !!strongQuery;
}

/**
 * The results of the searches → { verdict, label, official, shops, independent, why }. hits: [{ url, title, snippet, q }].
 * Pure: the rules alone, testable with any results.
 */
function judge(name, hits, o) {
  const N = sq(name), S = slug(name);
  const opt = o || {};
  const M = opt.model ? sq(opt.model) : '';
  const mentions = new Map(), models = new Set();
  let NEVER = /$^/, MARKET = /$^/, COMPARE = /$^/;
  try { const F = require('./supplierfind'); NEVER = F.NEVER; MARKET = F.MARKETPLACE; COMPARE = F.COMPARE; } catch (_) { /* tests without it */ }
  const byShop = new Map();
  let official = null;
  // (10/12 «να τις διασταυρώνει») what the registry already knows: the brand's official sites (checked by hand / approved
  // by a person) are its own site whatever their address looks like; a site a person refused never is
  let known = [], refused = new Set();
  try { const B = require('./brands'); known = B.officialSites(name).map((s) => U.shopOf(s)); refused = new Set([...B.officialRejected()].filter((k) => k.startsWith(B.sq(B.canon(name)) + '|') || k.startsWith(B.sq(name) + '|')).map((k) => k.split('|')[1])); } catch (_) { /* tests without the registry */ }
  for (const h of hits || []) {
    const host = hostOf(h.url);
    if (!host || !/^https?:/i.test(h.url) || OWN.test(host)) continue;
    const text = sq(`${h.title || ''} ${h.snippet || ''}`);
    const named = N.length >= 2 && text.includes(N);
    // (10/12) the address IS the name (alone or with a company word) — «name + shop» (miltec-shop.gr) is a shop
    const regSite = known.includes(U.shopOf(host));
    // (11/12, K25) the result's own title says «Official» / «Original» next to the name: more words after the name in its
    // address are accepted (never a shop word) — K25 ORIGINAL TACTICAL KNIVES → k25-tacticalknives.com
    const titled = named && /\b(official|original|oficial|offiziell|officiel|ufficiale)\b|επίσημ/i.test(`${h.title || ''} ${h.snippet || ''}`);
    const OS = require('./officialsite');
    const keys = [S].concat(OS.keysOf(name));
    // (14/12) also the brand as the first part of its group's address (kershaw.kaiusa.com)
    const inHost = !refused.has(U.siteOf(host)) && (regSite || (S.length >= 3 && (OS.looksOfficial(host, keys, { titled }) || OS.subOfficial(host, keys))));
    // its own site: the name in the address and in the page, not a marketplace / social site / price comparison
    if (inHost && (named || regSite) && !NEVER.test(host) && !MARKET.test(host) && !COMPARE.test(host)) {
      // (14/12 VEGA: vegaholster.com of the registry lost to vega.com, a namesake with a shorter address → «Αντίφαση πηγών»)
      // the registry's own site always wins over an address that only LOOKS like the name; `titled` = the page says «official»
      const better = !official || (regSite && !official.reg) || (!!regSite === !!official.reg && host.split('.').length < hostOf(official.url).split('.').length);
      if (better) official = { host, url: (() => { try { return new URL(h.url).origin; } catch (_) { return h.url; } })(), title: U.collapse(h.title || '').slice(0, 140), reg: regSite || undefined, titled: titled || undefined };
      continue;
    }
    if (!named || NEVER.test(host) || MARKET.test(host) || COMPARE.test(host)) continue;
    const shop = U.shopOf(host);
    if (!shop) continue;
    // (11/12) the same model of OURS on the page: the strongest sign that it sells this brand (not a namesake)
    const hasModel = !!M && M.length >= 3 && text.includes(M);
    const qKind = opt.kindQs ? opt.kindQs.get(h.q) : '';
    const strong = hasModel || !!qKind || (!!opt.kindQ && h.q === opt.kindQ) || (!!opt.grQ && h.q === opt.grQ);
    if (!shopLike(h, S, strong)) { if (!mentions.has(shop)) mentions.set(shop, { host, url: h.url, title: U.collapse(h.title || '').slice(0, 140) }); continue; }
    if (hasModel) models.add(shop);
    if (byShop.has(shop)) { const x = byShop.get(shop); if (qKind && !x.kinds.includes(qKind)) x.kinds.push(qKind); if (hasModel) x.model = true; continue; }
    byShop.set(shop, { host, url: h.url, title: U.collapse(h.title || '').slice(0, 140), model: hasModel || undefined, kinds: qKind ? [qKind] : [] });
  }
  // (11/12 «να παίρνει γνώση») what earlier checks of the name already proved (lib/brandcheck knowledge, ≤180 days): the
  // shops found then still count — each check adds to what the program knows, it does not start from nothing
  for (const x of (opt.prior && opt.prior.shops) || []) {
    const shop = U.shopOf(x.host);
    if (!shop || byShop.has(shop) || refused.has(U.siteOf(x.host)) || (official && U.shopOf(official.host) === shop)) continue;
    byShop.set(shop, Object.assign({}, x, { earlier: true }));
  }
  // (14/12) the brand's own site opened directly (brandcheck.probe): the page itself named the brand and our field
  if (!official && opt.probed && !refused.has(U.siteOf(opt.probed.host))) official = Object.assign({ probed: true }, opt.probed);
  if (!official && opt.prior && opt.prior.official && !refused.has(U.siteOf(opt.prior.official.host))) official = Object.assign({ earlier: true }, opt.prior.official);
  // (a shop whose name is the brand's — the official site's own other domain — is not a second, independent one)
  if (official) for (const [k, x] of [...byShop]) if (U.shopOf(x.host) === U.shopOf(official.host) || x.host.replace(/[.-]/g, '').includes(S)) byShop.delete(k);
  // (shops with one of our own models first: they are the ones that show it IS this brand)
  const shops = [...byShop.values()].sort((a, b) => (b.model ? 1 : 0) - (a.model ? 1 : 0)).slice(0, 8);
  for (const k of byShop.keys()) mentions.delete(k);
  const why = [];
  if (official) why.push(`Δικό της site: ${official.host}` + (official.probed ? ' (το άνοιξε το πρόγραμμα: ' + (official.why || 'γράφει το όνομα') + ')' : ''));
  if (shops.length) why.push(`${shops.length} ανεξάρτητ${shops.length === 1 ? 'ο κατάστημα την πουλάει' : 'α καταστήματα την πουλούν'}: ${shops.slice(0, 4).map((x) => x.host).join(', ')}` + (models.size ? ` (${models.size} με δικό μας μοντέλο${opt.model ? ' ' + opt.model : ''})` : '') + (shops.some((x) => x.earlier) ? ` · ${shops.filter((x) => x.earlier).length} από προηγούμενο έλεγχο` : ''));
  const byKind = new Map();
  for (const x of shops) for (const k of x.kinds || []) byKind.set(k, (byKind.get(k) || 0) + 1);
  if (byKind.size) why.push('Ανά είδος: ' + [...byKind].map(([k, c]) => `${k} ${c}`).join(' · '));
  if (mentions.size) why.push(`${mentions.size} σελίδες μόνο την αναφέρουν (ειδήσεις, άρθρα, φόρουμ) — δεν μετράνε ως καταστήματα`);
  const verdict = official && shops.length >= 2 ? 'verified' : official || shops.length >= 1 ? 'small' : 'notfound';
  if (verdict === 'small') why.push(official ? 'Λιγότερα από 2 καταστήματα που την πουλούν: μικρή ή νέα μάρκα — δες το site της.' : 'Χωρίς δικό της site: μπορεί να είναι σειρά άλλης μάρκας ή μοντέλο.');
  if (verdict === 'notfound') why.push('Καμία σελίδα δεν γράφει το όνομα: μάλλον λέξη του τίτλου (μοντέλο, υλικό), όχι μάρκα.');
  return { verdict, label: LABEL[verdict], official, shops, independent: shops.length, withModel: models.size, mentions: mentions.size, kinds: Object.fromEntries(byKind), why };
}

function read() { try { return require('./store').read(STORE, null) || {}; } catch (_) { return {}; } }

/**
 * Check one name on the internet. io: { search(q) → [{ url, title, snippet }] } (the program's own engines when left
 * out). The answer is kept (one per name) and shown next to the brand everywhere it is found.
 */
async function check(name, o) {
  const opt = o || {};
  const n = U.collapse(String(name || '')).slice(0, 60);
  if (sq(n).length < 2) throw new Error('Ποιο όνομα;');
  let io = opt.io;
  if (!io) {
    const sfind = require('./supplierfind');
    const state = { blocked: new Set(), used: new Set(), signal: opt.signal };
    try { state.apis = require('./searchkeys').config(); } catch (_) { /* none */ }
    io = { search: (q) => sfind.searchWide(q, state) };
  }
  // (11/12 «με μία αναζήτηση βρίσκω ότι αυτή είναι η official σελίδα του K25, γιατί όχι το πρόγραμμα;») a short name
  // (K25, ESP, CAT) is lost among other things of the same name: the third search says what our products of it ARE
  const kind = opt.kind || (opt.io ? '' : kindOf(n));
  // (11/12) one of our models of it and the Greek word of what it is (from our own titles; tests give them)
  const more = opt.more || (opt.io ? {} : ourWords(n));
  const kindQs = new Map();
  for (const k of (more.kinds || []).slice(0, 5)) { kindQs.set(`"${n}" ${k.gr}`, k.gr); kindQs.set(`"${n}" ${k.gr} κατασκευαστής`, k.gr); }
  const prior = opt.noKnowledge ? null : knowledgeOf(n);
  const jo = { model: more.model || '', kindQ: kind ? `"${n}" ${kind}` : '', grQ: more.gr ? `"${n}" ${more.gr}` : '', kindQs, prior };
  // (14/12 «να είναι to the point και γρήγορες όλες οι έρευνες — 1,9 ώρες για 268 μάρκες») three changes, same rules:
  //  · a kind of ours that earlier checks already found in a shop is not searched again (the knowledge counts for it)
  //  · the searches go out three at a time — each engine keeps its own pace, but Bing, SearXNG, DuckDuckGo and Yahoo
  //    serve different searches at once instead of one after the other
  //  · the brand's own addresses are opened at once, next to the searches; once its site is found, «official site» is
  //    not searched any more, and the check stops as soon as the proof is there
  const known = new Set();
  for (const x of (prior && prior.shops) || []) for (const k of x.kinds || []) known.add(k);
  const OFFQ = `"${n}" official site`;
  const qs = queriesFor(n, kind, more).filter((q) => q !== OFFQ && !(kindQs.has(q) && known.has(kindQs.get(q))));
  qs.splice(Math.min(3, qs.length), 0, OFFQ); // (second round: the direct opening of its addresses usually answers first)
  let probe = null;
  const probeP = !opt.noProbe && (io.fetch || !opt.io)
    ? findOwnSite(n, { fetch: io.fetch, kinds: [kind].concat((more.kinds || []).map((k) => k.gr)).filter(Boolean), signal: opt.signal, cancelled: opt.cancelled })
      .then((r) => { probe = r; if (r.found) jo.probed = r.found; }, () => { probe = { found: null, tried: [] }; })
    : null;
  const hits = [], asked = [];
  let err = '', answered = 0, i = 0;
  const BATCH = Math.max(1, opt.batch || 3);
  while (i < qs.length) {
    if (opt.cancelled && opt.cancelled()) break;
    const batch = [];
    while (batch.length < BATCH && i < qs.length) { const q = qs[i++]; if (q === OFFQ && probe && probe.found) continue; batch.push(q); }
    if (!batch.length) break;
    const res = await Promise.all(batch.map((q) => io.search(q).then((list) => ({ q, list }), (e) => ({ q, e }))));
    for (const { q, list, e } of res) {
      if (e) { err = e.message || String(e); asked.push({ q, n: 0, error: err }); continue; }
      // (11/12) an answer = an engine that said «here are the results»; errors / pauses of every engine are no answer
      const engs = (list && list.engines) || null;
      const okAns = !engs || engs.some((x) => x.state === 'ok');
      if (okAns) answered++;
      else err = err || 'καμία μηχανή δεν απάντησε (' + engs.map((x) => x.id + ': ' + (x.error || x.state)).join(', ').slice(0, 160) + ')';
      asked.push(Object.assign({ q, n: (list || []).length }, okAns ? {} : { error: 'καμία απάντηση' }));
      for (const h of list || []) hits.push(Object.assign({ q }, h));
    }
    // enough already: its own site and two shops — once every KIND of ours still unknown was searched too
    const j = judge(n, hits, jo);
    const left = qs.slice(i);
    if (j.verdict === 'verified' && !left.some((x) => kindQs.has(x) && !Object.prototype.hasOwnProperty.call(j.kinds || {}, kindQs.get(x)))) break;
  }
  if (probeP) await probeP;
  const fromSearch = !!judge(n, hits, Object.assign({}, jo, { probed: null })).official;
  if (fromSearch) delete jo.probed;
  // nothing heard from any engine is no verdict: never «Δεν βρέθηκε» (= «not a brand») for 60 days from a network fault
  const r = hits.length || answered || jo.probed ? judge(n, hits, jo) : { verdict: 'error', label: LABEL.error, official: null, shops: [], independent: 0, why: ['Οι μηχανές αναζήτησης δεν απάντησαν: ' + err] };
  const rec = Object.assign({ name: n, key: sq(n), at: U.nowIso(), asked, v: CHECK_V }, r, probe && !fromSearch ? { tried: probe.tried } : {});
  if (!opt.noSave) {
    require('./store').update(STORE, {}, (d) => { d[rec.key] = rec; return d; });
    if (rec.verdict !== 'error') learn(n, rec, more);
    try { require('./journal').line('brands', `${n}: ${rec.label || rec.verdict}${rec.official && rec.official.host ? ' · site ' + rec.official.host : ''}${rec.shops && rec.shops.length ? ' · ' + rec.shops.length + ' καταστήματα' : ''}`, { count: 'brands.checked' }); } catch (_) { /* fine */ }
  }
  return rec;
}

// (14/12) a check of this version or later also asked the brand's likeliest addresses directly; older checks without
// an own site are due again (lib/brandview.due)
const CHECK_V = 2;
/**
 * The brand's own site, asked directly → { found: { host, url, title, why } | null, tried: [{ host, why }] }.
 * o: { fetch(url) → { url (final), text } (the program's own guarded GET when left out), kinds, max, signal, cancelled }.
 * Four addresses at a time, the likeliest first; the first that passes officialsite.judgePage wins.
 */
async function findOwnSite(name, o) {
  const opt = o || {};
  const OS = require('./officialsite');
  let refused = new Set();
  try { const B = require('./brands'); refused = new Set([...B.officialRejected()].filter((k) => k.startsWith(B.sq(B.canon(name)) + '|') || k.startsWith(B.sq(name) + '|')).map((k) => k.split('|')[1])); } catch (_) { /* none */ }
  const get = opt.fetch || (async (url) => { const r = await require('./http').get(url, { timeout: 9000, retries: 0, maxBytes: 900000, signal: opt.signal }); return { url: r.url, text: r.text }; });
  const en = (opt.kinds || []).map((k) => String(k));
  const list = OS.guesses(name, { kinds: en, max: opt.max || 16 }).filter((h) => !refused.has(U.siteOf(h)));
  const tried = [];
  for (let i = 0; i < list.length; i += 4) {
    if (opt.cancelled && opt.cancelled()) break;
    const batch = list.slice(i, i + 4);
    const res = await Promise.all(batch.map(async (h) => {
      try {
        const page = await get('https://' + h + '/');
        const j = OS.judgePage(name, { url: page.url || 'https://' + h + '/', html: page.text }, { kinds: en });
        if (j.ok && refused.has(U.siteOf(j.host))) return { host: h, why: 'το απέρριψες' };
        return j.ok ? { host: h, ok: true, found: { host: j.host, url: 'https://' + j.host, title: j.title, why: j.why } } : { host: h, why: j.why };
      } catch (e) { return { host: h, why: /Δεν βρέθηκε|ENOTFOUND/.test(e.message || '') ? 'δεν υπάρχει' : 'δεν απάντησε' }; }
    }));
    for (const r of res) tried.push({ host: r.host, ok: !!r.ok, why: r.why || '' });
    const hit = res.find((r) => r.ok);
    if (hit) return { found: hit.found, tried };
  }
  return { found: null, tried };
}

// ---------- (11/12 «να παίρνει γνώση») what the program knows of each brand, added to by every check ----------
const KNOW = 'brand-knowledge';
const KEEP_DAYS = 180;
function knowledge() { try { return require('./store').read(KNOW, null) || {}; } catch (_) { return {}; } }
/** What earlier checks proved of a name → { official, shops: [{ host, url, kinds, model, at }], kinds, checks } · null. */
function knowledgeOf(name) {
  const k = knowledge()[sq(name)];
  if (!k) return null;
  const fresh = (t) => Date.now() - Date.parse(t || 0) < KEEP_DAYS * 864e5;
  return Object.assign({}, k, { shops: Object.values(k.shops || {}).filter((x) => fresh(x.at)), official: k.official && fresh(k.official.at) ? k.official : null });
}
function learn(name, rec, more) {
  const now = U.nowIso();
  require('./store').update(KNOW, {}, (d) => {
    const k = d[sq(name)] || { name, shops: {}, kinds: {}, checks: 0 };
    k.name = name; k.checks = (k.checks || 0) + 1; k.lastAt = now; k.lastVerdict = rec.verdict;
    if (rec.official && !rec.official.earlier) k.official = { host: rec.official.host, url: rec.official.url, at: now };
    for (const x of rec.shops || []) {
      if (x.earlier) continue;
      const cur = k.shops[x.host] || { host: x.host, url: x.url, kinds: [], first: now };
      cur.url = x.url; cur.at = now; cur.model = cur.model || !!x.model;
      for (const kd of x.kinds || []) if (!cur.kinds.includes(kd)) cur.kinds.push(kd);
      k.shops[x.host] = cur;
    }
    // our kinds of it, and how many shops each one has (what is known well, what still needs searching)
    for (const kd of (more && more.kinds) || []) k.kinds[kd.gr] = { n: kd.n, shops: Object.values(k.shops).filter((x) => x.kinds.includes(kd.gr)).length };
    const hosts = Object.values(k.shops).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    k.shops = Object.fromEntries(hosts.slice(0, 40).map((x) => [x.host, x]));
    d[sq(name)] = k;
    return d;
  });
}

/** What our products of a brand mostly are, in English («knife» for K25): the word engines need next to a short name. */
function kindOf(name) {
  try {
    const catalog = require('./catalog');
    const cf = require('./codefind');
    const B = require('./brands');
    const k = B.coreKey(name);
    const n = new Map();
    for (const site of catalog.SITES) for (const p of catalog.load(site).products) {
      if (!p.brand || B.coreKey(p.brand) !== k) continue;
      const w = cf.kindEn ? cf.kindEn(p.name) : '';
      if (w) n.set(w, (n.get(w) || 0) + 1);
    }
    const top = [...n].sort((a, b) => b[1] - a[1])[0];
    return top ? top[0] : '';
  } catch (_) { return ''; }
}

/**
 * (11/12) What our own titles say of a brand → { model, gr }: the most common model word right after the brand (not a
 * colour / size / number / material) and the most common Greek kind word (ΣΑΚΙΔΙΟ → «σακίδιο»). Nothing invented.
 */
function ourWords(name) {
  try {
    const catalog = require('./catalog');
    const B = require('./brands');
    const k = B.coreKey(name);
    const bw = new Set(U.foldKey(String(name)).split(/[^A-Z0-9]+/).filter(Boolean));
    const COL = /^(BLACK|BLK|WHITE|OLIVE|OD|GREEN|KHAKI|COYOTE|TAN|SAND|BROWN|GREY|GRAY|NAVY|BLUE|RED|MULTICAM|WOODLAND|CAMO|BEIGE|ORANGE|YELLOW|FOLIAGE|FDE|XS|XL|XXL|XXXL|SMALL|MEDIUM|LARGE|NEW|PRO|TACTICAL)$/;
    const models = new Map(), kinds = new Map();
    for (const site of catalog.SITES) for (const p of catalog.load(site).products) {
      if (p.type === 'variation' || !p.brand || B.coreKey(p.brand) !== k) continue;
      const ws = U.stripTonos(String(p.name || '')).toLocaleUpperCase('el-GR').split(/[^A-Z0-9\u0370-\u03ff-]+/).filter(Boolean);
      const g = ws.find((w) => /^[\u0370-\u03ff]{4,}$/.test(w));
      if (g) { const same = [...kinds.keys()].find((x) => x === g || require('./kinds').sameStem(x, g)); kinds.set(same || g, (kinds.get(same || g) || 0) + 1); }
      const at = ws.findIndex((w) => bw.has(U.foldKey(w).replace(/[^A-Z0-9]/g, '')) || sq(w) === sq(name));
      const m = (at >= 0 ? ws.slice(at + 1) : []).find((w) => /^[A-Z][A-Z0-9-]{2,}$/.test(w) && !COL.test(w) && !bw.has(w) && !(B.MATERIALS && B.MATERIALS.has(w)));
      if (m) models.set(m, (models.get(m) || 0) + 1);
    }
    const top = (mm) => ([...mm].sort((a, b) => b[1] - a[1])[0] || [''])[0];
    const low = (w) => w.toLocaleLowerCase('el-GR').replace(/σ$/, 'ς');
    const gr = top(kinds);
    // every kind of our products of it (up to 5, the most products first) — not only the first one
    const all = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, c]) => ({ gr: low(w), n: c }));
    return { model: top(models), gr: gr ? low(gr) : '', kinds: all };
  } catch (_) { return {}; }
}

/**
 * (14/12 «το K25 το έχει συναντήσει ότι είναι μάρκα σε πολλά site, δεν γίνεται να μου λέει ότι δεν είναι μάρκα») what the
 * internet already PROVED of a name, from the last check and from everything earlier checks learned → '' | a reason.
 * Its own site, or ≥2 independent shops that sell it: a rule that only GUESSES «a word of the title» never wins over it.
 */
function provenBrand(name) {
  const r = resultOf(name);
  const k = knowledgeOf(name);
  const shops = new Set();
  for (const x of (r && r.shops) || []) shops.add(U.shopOf(x.host));
  for (const x of (k && k.shops) || []) shops.add(U.shopOf(x.host));
  const site = (r && r.official && r.official.host) || (k && k.official && k.official.host) || '';
  if (r && r.verdict === 'verified') return `το internet την επαλήθευσε (${site ? 'δικό της site ' + site + ' + ' : ''}${shops.size} καταστήματα)`;
  if (site && shops.size) return `δικό της site ${site} + ${shops.size} ${shops.size === 1 ? 'κατάστημα' : 'καταστήματα'}`;
  if (shops.size >= 2) return `${shops.size} ανεξάρτητα καταστήματα την πουλούν ως μάρκα`;
  return '';
}

/** The last check of a name (or null). */
function resultOf(name) { return read()[sq(name)] || null; }

/** The acts of a checked name (App.acts): register it (the person's click), check again. */
function actsOf(rec, name) {
  const acts = [];
  if (rec && rec.verdict === 'verified') acts.push({ do: 'brand', body: { verdict: 'same', known: true, names: [rec.name], canon: rec.name, rel: 'alias', source: rec.official ? rec.official.url : '', site: rec.official ? rec.official.url : '' }, label: 'Καταχώρησε ως μάρκα', primary: true, done: `Καταχωρήθηκε: ${rec.name} είναι μάρκα (πηγή: ${rec.official ? rec.official.host : 'internet'}).` });
  if (rec && rec.verdict === 'small') acts.push({ do: 'brand', body: { verdict: 'same', known: true, names: [rec.name], canon: rec.name, rel: 'alias', source: rec.official ? rec.official.url : (rec.shops[0] || {}).url || '' }, label: 'Είναι μάρκα (το ξέρω)', done: `Καταχωρήθηκε: ${rec.name} είναι μάρκα.` });
  if (rec && rec.official) acts.push({ do: 'link', url: rec.official.url, label: 'Άνοιξε το site της', ghost: true });
  acts.push({ do: 'brandcheck', name: rec ? rec.name : name, label: rec ? 'Έλεγξε ξανά' : 'Έλεγξε τη μάρκα στο internet', ghost: !!rec, primary: !rec || rec.verdict === 'error' });
  return acts;
}

/**
 * (automatic, «όλα αυτά θέλω να δουλεύουν αυτόματα») the next names to check by itself: the unknown brands the discovery
 * found in ≥2 products, never checked or checked more than 60 days ago — a few at a time, at the engines' own pace.
 */
function autoNext(max) {
  let secs = [];
  try { secs = require('./brands').discoverView().sections; } catch (_) { secs = []; }
  const done = read();
  // (11/12) a check the engines did not answer is tried again in 6 hours, not in 60 days
  const old = (r) => !r || Date.now() - Date.parse(r.at || 0) > (r.verdict === 'error' ? 6 * 36e5 : 60 * 864e5);
  const out = [];
  for (const sec of secs) {
    if (sec.id !== 'unknown') continue;
    for (const x of sec.items) {
      if (out.length >= (max || 3)) break;
      if (x.status !== 'candidate' || !(x.acts || []).length || !old(done[sq(x.name)])) continue;
      out.push(x.name);
    }
  }
  return out;
}

module.exports = { provenBrand, CHECK_V, findOwnSite, kindOf, check, judge, queriesFor, shopLike, ourWords, knowledgeOf, knowledge, KNOW, resultOf, actsOf, read, autoNext, LABEL, STORE };
