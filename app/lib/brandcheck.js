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
function queriesFor(name, kind) {
  const n = U.collapse(name);
  return [`"${n}"`, `"${n}" official site`].concat(kind ? [`"${n}" ${kind}`] : []);
}

/**
 * The results of the searches → { verdict, label, official, shops, independent, why }. hits: [{ url, title, snippet, q }].
 * Pure: the rules alone, testable with any results.
 */
function judge(name, hits) {
  const N = sq(name), S = slug(name);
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
    const inHost = !refused.has(U.siteOf(host)) && (regSite || (S.length >= 3 && require('./officialsite').looksOfficial(host, [S].concat(require('./officialsite').keysOf(name)), { titled })));
    // its own site: the name in the address and in the page, not a marketplace / social site / price comparison
    if (inHost && (named || regSite) && !NEVER.test(host) && !MARKET.test(host) && !COMPARE.test(host)) {
      if (!official || host.split('.').length < hostOf(official.url).split('.').length) official = { host, url: (() => { try { return new URL(h.url).origin; } catch (_) { return h.url; } })(), title: U.collapse(h.title || '').slice(0, 140) };
      continue;
    }
    if (!named || NEVER.test(host) || MARKET.test(host) || COMPARE.test(host)) continue;
    const shop = U.shopOf(host);
    if (!shop || byShop.has(shop)) continue;
    byShop.set(shop, { host, url: h.url, title: U.collapse(h.title || '').slice(0, 140) });
  }
  // (a shop whose name is the brand's — the official site's own other domain — is not a second, independent one)
  if (official) for (const [k, x] of [...byShop]) if (U.shopOf(x.host) === U.shopOf(official.host) || x.host.replace(/[.-]/g, '').includes(S)) byShop.delete(k);
  const shops = [...byShop.values()].slice(0, 8);
  const why = [];
  if (official) why.push(`Δικό της site: ${official.host}`);
  if (shops.length) why.push(`${shops.length} ανεξάρτητ${shops.length === 1 ? 'ο κατάστημα' : 'α καταστήματα'} τη γράφουν: ${shops.slice(0, 4).map((x) => x.host).join(', ')}`);
  const verdict = official && shops.length >= 2 ? 'verified' : official || shops.length >= 1 ? 'small' : 'notfound';
  if (verdict === 'small') why.push(official ? 'Λιγότερα από 2 καταστήματα που την πουλούν: μικρή ή νέα μάρκα — δες το site της.' : 'Χωρίς δικό της site: μπορεί να είναι σειρά άλλης μάρκας ή μοντέλο.');
  if (verdict === 'notfound') why.push('Καμία σελίδα δεν γράφει το όνομα: μάλλον λέξη του τίτλου (μοντέλο, υλικό), όχι μάρκα.');
  return { verdict, label: LABEL[verdict], official, shops, independent: shops.length, why };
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
  const hits = [], asked = [];
  let err = '', answered = 0;
  for (const q of queriesFor(n, kind).slice(0, kind ? 3 : 2)) {
    if (opt.cancelled && opt.cancelled()) break;
    try {
      const list = await io.search(q);
      // (11/12) an answer = an engine that said «here are the results»; errors / pauses of every engine are no answer
      const engs = (list && list.engines) || null;
      const okAns = !engs || engs.some((e) => e.state === 'ok');
      if (okAns) answered++;
      else err = err || 'καμία μηχανή δεν απάντησε (' + engs.map((e) => e.id + ': ' + (e.error || e.state)).join(', ').slice(0, 160) + ')';
      asked.push(Object.assign({ q, n: (list || []).length }, okAns ? {} : { error: 'καμία απάντηση' }));
      for (const h of list || []) hits.push(Object.assign({ q }, h));
    } catch (e) { err = e.message || String(e); asked.push({ q, n: 0, error: err }); }
    // enough already: its own site and two shops after the first search
    const j = judge(n, hits);
    if (j.verdict === 'verified') break;
  }
  // nothing heard from any engine is no verdict: never «Δεν βρέθηκε» (= «not a brand») for 60 days from a network fault
  const r = hits.length || answered ? judge(n, hits) : { verdict: 'error', label: LABEL.error, official: null, shops: [], independent: 0, why: ['Οι μηχανές αναζήτησης δεν απάντησαν: ' + err] };
  const rec = Object.assign({ name: n, key: sq(n), at: U.nowIso(), asked }, r);
  if (!opt.noSave) require('./store').update(STORE, {}, (d) => { d[rec.key] = rec; return d; });
  return rec;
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

module.exports = { kindOf, check, judge, queriesFor, resultOf, actsOf, read, autoNext, LABEL, STORE };
