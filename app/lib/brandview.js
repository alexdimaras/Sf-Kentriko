'use strict';
// SF Κέντρο — «Μάρκες» as a screen of its own (asked 10/12: «ΜΑΡΚΕΣ και κατηγορίες… σε ξεχωριστές κατηγορίες που θα
// φαίνεται τι βρίσκει το πρόγραμμα· να βρίσκει ποιες μάρκες είναι, να μην γίνεται να μην τις διασταυρώνει»).
//   statusOf   how sure the program is that a name IS a brand, and from where — never a guess: every level says its
//              sources, and «Διασταυρωμένη» needs outside proof that agrees (D-9c: its own site + ≥2 independent shops,
//              or the registry entry that was checked against outside sources with its URLs / its official site)
//   overview   every brand of both catalogs (the brand field, grouped by the registry), with its products, its spellings,
//              its official site, the findings of the discovery on it and its cross-check level
//   autoNextAll the names the program checks by itself next: first the unknown brands of the titles (brandcheck.autoNext),
//              then the brands of the field that were never cross-checked — the most products first. Nothing is
//              registered by itself: the person's click (brands.decide) as always.
// Pure reading; the searches are brandcheck.check (the engines' own calm pace).
const U = require('./util');

const LEVEL = {
  verified: ['Διασταυρωμένη', 'ok', 'Εξωτερικές πηγές συμφωνούν: δικό της site και ανεξάρτητα καταστήματα (ή το μητρώο, ελεγμένο με πηγές).'],
  person: ['Δική σου απόφαση', 'ok', 'Την καταχώρησες εσύ· ο έλεγχος στο internet συνεχίζει να μαζεύει πηγές.'],
  partial: ['Μία πηγή — θέλει ματιά', 'warn', 'Βρέθηκε μόνο μία ένδειξη (μόνο site ή μόνο ένα κατάστημα ή μόνο ο αντιπρόσωπος).'],
  conflict: ['Αντίφαση πηγών', 'crit', 'Οι πηγές λένε διαφορετικά πράγματα (π.χ. άλλο επίσημο site από το μητρώο).'],
  notbrand: ['Δεν είναι μάρκα', 'crit', 'Υλικό / χαρακτηριστικό / εταιρεία που τη φέρνει, γραμμένο στο πεδίο μάρκας.'],
  notfound: ['Δεν βρέθηκε στο internet', 'crit', 'Καμία σελίδα δεν τη γράφει: μάλλον μοντέλο ή λέξη του τίτλου.'],
  error: ['Ο έλεγχος δεν έγινε', '', 'Οι μηχανές αναζήτησης δεν απάντησαν· ξαναδοκιμάζει μόνο του.'],
  unchecked: ['Δεν διασταυρώθηκε ακόμα', '', 'Μπαίνει στη σειρά ελέγχου (5 μάρκες κάθε ώρα, ή «Διασταύρωσε τώρα»).'],
};
const ORDER = ['conflict', 'notbrand', 'notfound', 'partial', 'error', 'unchecked', 'person', 'verified'];
const OLD_DAYS = 60;
const hostOf = (s) => U.siteOf(String(s || '').replace(/^https?:\/\//i, '').split('/')[0]);

/**
 * How sure, and from where → { level, label, cls, why, sources: [{ kind, text, url?, strong }], check? }.
 * ctx (optional, for many names at once): { suppliers: Map(brandKey → supplier name), notBrand: Set(sq) }.
 */
function statusOf(name, ctx) {
  const B = require('./brands');
  const BC = require('./brandcheck');
  const c = ctx || {};
  const r = B.resolve(name);
  const canon = r && !['manufacturer', 'distributor'].includes(r.rel) ? r.canon : U.collapse(String(name || '')).toUpperCase();
  const key = B.sq(canon);
  const sources = [];
  let strong = 0, weak = 0, person = false;
  // (14/12) a person said «δεν είναι μάρκα»: their word, before any rule or search (undoable)
  const pn = c.personNot ? c.personNot.get(B.sq(name)) : (B.notBrandByPerson ? B.notBrandByPerson().get(B.sq(name)) : '');
  if (pn) return { level: 'notbrand', label: 'Δεν είναι μάρκα (δική σου απόφαση)', cls: LEVEL.notbrand[1], why: 'Το σημείωσες εσύ: δεν είναι μάρκα. Δεν ψάχνεται πια στο internet.', sources: [{ kind: 'person', text: 'Το σημείωσες: δεν είναι μάρκα', strong: true }], canon: U.collapse(String(name || '')).toUpperCase(), personNot: pn };
  // (14/12 K25) a rule's guess («a word of the title / a material») never wins over what the internet proved
  const material = !!(B.MATERIALS && (B.MATERIALS.has(B.sq(name)) || B.MATERIALS.has(U.collapse(String(name)).toUpperCase())));
  // (a material of the list stays one, whatever shops write: CORDURA is sold everywhere, never a brand of ours)
  const proven = c.notBrand && c.notBrand.has(B.sq(name)) && !material ? BC.provenBrand(name) : '';
  if (c.notBrand && c.notBrand.has(B.sq(name)) && !proven) {
    const ck0 = BC.resultOf(name);
    return { level: 'notbrand', label: LEVEL.notbrand[0], cls: LEVEL.notbrand[1], why: LEVEL.notbrand[2], sources: [{ kind: 'rule', text: material ? 'Η λέξη είναι υλικό / χαρακτηριστικό (CORDURA, MOLLE…) — ποτέ μάρκα' : 'Το πρόγραμμα την είδε στους τίτλους σαν λέξη του τίτλου (χαρακτηριστικό / είδος), όχι σαν μάρκα — το ελέγχει και στο internet', strong: material }], canon, guess: !material || undefined, check: ck0 ? { v: ck0.v || 1, verdict: ck0.verdict, label: ck0.label, at: ck0.at, why: ck0.why || [], official: ck0.official || null, shops: (ck0.shops || []).slice(0, 5), kinds: ck0.kinds || {} } : null };
  }
  if (r && ['manufacturer', 'distributor'].includes(r.rel)) {
    return { level: 'notbrand', label: LEVEL.notbrand[0], cls: LEVEL.notbrand[1], why: `Στο μητρώο: ${r.rel === 'manufacturer' ? 'κατασκευαστής' : 'διανομέας'} της ${r.canon}, όχι η μάρκα.`, sources: [{ kind: 'registry', text: `Μητρώο: ${U.collapse(name)} = ${B.REL[r.rel].toLowerCase()} της ${r.canon}`, strong: true }], canon: r.canon };
  }
  if (proven) sources.push({ kind: 'rule', text: `Ο κανόνας «λέξη του τίτλου / υλικό» δεν ισχύει εδώ: ${proven}`, strong: false });
  const official = B.officialSites(canon);
  if (r) {
    const e = r.entry || {};
    const srcs = (e.sources || []).filter(Boolean);
    if (e.origin === 'seed') {
      const checked = !!e.site || srcs.length >= 2;
      sources.push({ kind: 'registry', text: checked ? `Μητρώο μαρκών, ελεγμένο με ${srcs.length || 1} εξωτερικ${(srcs.length || 1) === 1 ? 'ή πηγή' : 'ές πηγές'}${e.full ? ` (${e.full})` : ''}` : 'Μητρώο μαρκών χωρίς εξωτερική πηγή', url: srcs[0] || '', strong: checked });
      if (checked) strong++; else weak++;
    } else {
      // (a person's «Είναι μάρκα» / «Καταχώρησε ως μάρκα»: their word — with the source the check gave, if any)
      person = true;
      const src = srcs[0] || '';
      sources.push({ kind: 'person', text: 'Την καταχώρησες στο μητρώο' + (src ? ` (πηγή: ${hostOf(src) || src})` : ''), url: src, strong: false });
    }
  }
  for (const s of official) sources.push({ kind: 'official', text: `Επίσημο site: ${s}`, url: 'https://' + s, strong: false });
  // (an official site a person approved — not the registry's own checked one — is one source more, not a proof alone)
  if (official.length && !(r && r.entry && r.entry.origin === 'seed' && r.entry.site)) weak++;
  let ck = BC.resultOf(canon) || (U.collapse(name).toUpperCase() !== canon ? BC.resultOf(name) : null);
  let conflict = '';
  if (ck) {
    const when = String(ck.at || '').slice(0, 10);
    // (14/12 VEGA) the registry knows the brand's site, the search met ANOTHER address that only looks like the name
    // (vega.com ≠ vegaholster.com): a namesake — another company — not a second «own site» and not a conflict; a conflict
    // only when that page itself says it is the official one
    const other = ck.official && official.length && !official.includes(hostOf(ck.official.host)) && !official.some((s) => U.shopOf(s) === U.shopOf(ck.official.host));
    if (other && !ck.official.titled) {
      sources.push({ kind: 'internet', text: `Internet (${when}): βρέθηκε και το ${ck.official.host} — ίδιο όνομα, μάλλον άλλη εταιρεία· ισχύει το ${official.join(', ')} του μητρώου`, url: ck.official.url, strong: false });
      ck = Object.assign({}, ck, { official: { host: official[0], url: 'https://' + official[0], reg: true } });
    }
    if (ck.verdict === 'verified') { strong++; sources.push({ kind: 'internet', text: `Internet (${when}): δικό της site ${ck.official ? ck.official.host : ''} + ${ck.independent} ανεξάρτητα καταστήματα`, url: ck.official ? ck.official.url : '', strong: true }); }
    else if (ck.verdict === 'small') { weak++; sources.push({ kind: 'internet', text: `Internet (${when}): ${ck.official ? 'μόνο δικό της site ' + ck.official.host : `${ck.independent} κατάστημα, χωρίς δικό της site`}`, url: ck.official ? ck.official.url : ((ck.shops || [])[0] || {}).url || '', strong: false }); }
    else if (ck.verdict === 'notfound' && BC.provenBrand(canon)) { const kn = BC.knowledgeOf(canon); if (kn && kn.official && kn.shops.length >= 2) strong++; else weak++; sources.push({ kind: 'internet', text: `Internet: ο τελευταίος έλεγχος (${when}) δεν τη βρήκε, οι προηγούμενοι ναι — ${BC.provenBrand(canon)}`, strong: false }); }
    else if (ck.verdict === 'notfound') sources.push({ kind: 'internet', text: `Internet (${when}): καμία σελίδα δεν τη γράφει`, strong: false, against: true });
    else sources.push({ kind: 'internet', text: `Internet (${when}): ο έλεγχος δεν έγινε`, strong: false });
    // the internet's own site for the name is not the one the registry knows → two sources that disagree
    if (ck.official && official.length && !official.includes(hostOf(ck.official.host))) {
      const shopOf = (h) => U.shopOf(h);
      if (!official.some((s) => shopOf(s) === shopOf(ck.official.host))) conflict = `Το μητρώο λέει ${official.join(', ')}, η αναζήτηση βρήκε ${ck.official.host}`;
    }
  }
  const sup = c.suppliers ? c.suppliers.get(key) || c.suppliers.get(B.sq(name)) : supplierOf(canon);
  if (sup) { weak++; sources.push({ kind: 'supplier', text: `Ο αντιπρόσωπος ${sup} τη δηλώνει ως μάρκα του`, strong: false }); }
  let level;
  if (conflict) level = 'conflict';
  else if (strong >= 1) level = 'verified';
  else if (person) level = 'person';
  else if (weak >= 1) level = 'partial';
  else if (ck && ck.verdict === 'notfound') level = 'notfound';
  else if (ck && ck.verdict === 'error') level = 'error';
  else level = 'unchecked';
  const L = LEVEL[level];
  return { level, label: L[0], cls: L[1], why: conflict || L[2], sources, canon, check: ck ? { v: ck.v || 1, verdict: ck.verdict, label: ck.label, at: ck.at, why: ck.why || [], official: ck.official || null, shops: (ck.shops || []).slice(0, 5), kinds: ck.kinds || {} } : null, know: knowOf(BC, canon) };
}

function suppliersMap() {
  const m = new Map();
  let list = [];
  try { list = require('./store').read('suppliers', []) || []; } catch (_) { list = []; }
  const B = require('./brands');
  for (const s of list) for (const b of (s && s.brands) || []) if (b) { m.set(B.coreKey(b), s.name); m.set(B.sq(b), s.name); }
  return m;
}
function supplierOf(name) { const B = require('./brands'); return suppliersMap().get(B.coreKey(name)) || ''; }

/** (11/12 «να παίρνει γνώση») what all checks of it proved so far: shops, checks, shops per kind of ours → null. */
function knowOf(BC, name) {
  const k = BC.knowledgeOf ? BC.knowledgeOf(name) : null;
  if (!k) return null;
  return { shops: k.shops.length, checks: k.checks || 0, official: k.official ? k.official.host : '', kinds: Object.entries(k.kinds || {}).map(([gr, v]) => ({ gr, n: v.n, shops: v.shops })) };
}

/** Is it time to (re)check a name on the internet? Never checked, an old check, or no outside proof yet. */
function due(st) {
  // (14/12 K25) «not a brand» by a rule's guess only (a word of the title) is checked on the internet too — never a
  // person's word, a material of the list or the registry's maker / distributor
  if (st && st.level === 'notbrand' && st.guess && (!st.check || (st.check.v || 1) < require('./brandcheck').CHECK_V)) return true;
  if (!st || ['verified', 'notbrand', 'conflict'].includes(st.level)) return false;
  const ck = st.check;
  if (!ck) return true;
  const age = Date.now() - Date.parse(ck.at || 0);
  if (ck.verdict === 'error') return age > 6 * 36e5;
  // (14/12) a check from before the program asked the brand's own addresses directly, that found no own site: again now
  if (!ck.official && (ck.v || 1) < require('./brandcheck').CHECK_V) return true;
  // (11/12 «δεν βρίσκει πολλές») a check with too little proof is tried again sooner (the searches are better now):
  // one source after 14 days, nothing after 30 — never left for 60 days as if it were settled
  if (ck.verdict === 'small') return age > 14 * 864e5;
  if (ck.verdict === 'notfound') return age > 30 * 864e5;
  return age > OLD_DAYS * 864e5;
}

// ---------- (11/12 «αυτά ήθελα: Τι βρήκε το πρόγραμμα / Τι βρήκε το internet») the two sides of each brand ----------
function sameStem(a, b) { try { return require('./kinds').sameStem(a, b); } catch (_) { return false; } }
/** The Greek kind word of a title (ΚΙΑΛΙΑ BRAUN 10X42 → ΚΙΑΛΙΑ): the first Greek word of ≥4 letters. */
function kindWord(title) {
  const ws = U.stripTonos(String(title || '')).toLocaleUpperCase('el-GR').split(/[^A-Z0-9Ͱ-Ͽ-]+/).filter(Boolean);
  return ws.find((w) => /^[Ͱ-Ͽ]{4,}$/.test(w)) || '';
}
const lowGr = (w) => String(w).toLocaleLowerCase('el-GR').replace(/σ$/, 'ς');

/**
 * One brand, side by side → { prog: [{ text, kind }], web: { verdict, label, at, official, shops, byKind, mentions,
 * withModel, asked, checks } | null, lines: [{ ok: 'yes'|'no'|'maybe', text }], state: 'agree'|'disagree'|'partial'|'none',
 * acts }. «prog» = what the program knows from OUR catalogs and registry; «web» = what the searches showed; «lines» = where
 * the two agree, disagree, or the internet has not said yet. Pure reading.
 */
function compare(x) {
  const BC = require('./brandcheck');
  const B = require('./brands');
  const prog = [];
  prog.push({ kind: 'field', text: `Στο πεδίο μάρκας σε ${[x.sf ? `${x.sf} προϊόντα SF` : '', x.st ? `${x.st} προϊόντα ST` : ''].filter(Boolean).join(' και ') || 'κανένα προϊόν'}` });
  if ((x.spellings || []).length > 1) prog.push({ kind: 'spell', text: `Γράφεται με ${x.spellings.length} τρόπους: ${x.spellings.slice(0, 4).map((s) => `${s.name} (${s.n})`).join(', ')}` });
  if (x.titleOnly) prog.push({ kind: 'title', text: `${x.titleOnly} προϊόντα την έχουν μόνο από τον τίτλο` });
  if ((x.kinds || []).length) prog.push({ kind: 'kinds', text: 'Είδη μας: ' + x.kinds.map((k) => `${k.gr} ${k.n}`).join(', ') });
  for (const s of x.sources || []) if (s.kind !== 'internet') prog.push({ kind: s.kind, text: s.text, url: s.url || '' });
  for (const i of x.issues || []) prog.push({ kind: 'issue', text: 'Εύρημα: ' + i.label });

  // the check / knowledge under the registry name or any spelling of the field (MECHANIX → MECHANIX WEAR)
  const names = [x.name].concat((x.spellings || []).map((sp) => sp.name));
  const ck = names.map((nm) => BC.resultOf(nm)).find(Boolean) || null;
  const kn = BC.knowledgeOf ? names.map((nm) => BC.knowledgeOf(nm)).find(Boolean) || null : null;
  const lines = [];
  const regSites = x.official || [];
  let web = null;
  if (ck || kn) {
    // shops: this check's and what earlier checks proved (knowledge), one per shop
    const shops = new Map();
    for (const s of (ck && ck.shops) || []) shops.set(s.host, { host: s.host, url: s.url, kinds: s.kinds || [], model: !!s.model, earlier: !!s.earlier });
    for (const s of (kn && kn.shops) || []) if (!shops.has(s.host)) shops.set(s.host, { host: s.host, url: s.url, kinds: s.kinds || [], model: !!s.model, earlier: true });
    const list = [...shops.values()].sort((a, b) => (b.model - a.model) || (a.earlier - b.earlier));
    const byKind = (x.kinds || []).map((k) => ({ gr: k.gr, n: k.n, shops: list.filter((s) => s.kinds.some((w) => w === k.gr || sameStem(w, k.gr))).map((s) => s.host) }));
    let refused = new Set();
    try { refused = new Set([...B.officialRejected()].filter((k) => k.startsWith(B.sq(x.name) + '|')).map((k) => k.split('|')[1])); } catch (_) { /* none */ }
    const ok = (o) => o && !refused.has(U.siteOf ? U.siteOf(o.host) : o.host) && !refused.has(o.host);
    const official = [ck && ck.official, kn && kn.official].find(ok) || null;
    web = { verdict: ck ? ck.verdict : '', label: ck ? ck.label : 'Γνώση από παλιότερους ελέγχους', at: ck ? ck.at : (kn && kn.lastAt) || '', official: official ? { host: official.host, url: official.url || 'https://' + official.host, titled: !!official.titled } : null,
      shops: list.slice(0, 16), nShops: list.length, byKind, mentions: (ck && ck.mentions) || 0, withModel: list.filter((s) => s.model).length,
      asked: ((ck && ck.asked) || []).map((a) => ({ q: a.q, n: a.n, error: a.error || '' })), checks: (kn && kn.checks) || (ck ? 1 : 0), why: (ck && ck.why) || [] };
    // is it a brand?
    const n = x.n || 0;
    if (x.level === 'notbrand') lines.push(web.verdict === 'verified' ? { ok: 'no', text: 'Το πρόγραμμα λέει ότι ΔΕΝ είναι μάρκα, το internet τη βρήκε ως μάρκα με δικό της site και καταστήματα.' } : { ok: 'yes', text: 'Ούτε το internet τη βρήκε ως μάρκα.' });
    else if (web.verdict === 'verified') lines.push({ ok: 'yes', text: `Είναι μάρκα: τη βρήκε δικό της site και ${web.nShops} ανεξάρτητα καταστήματα.` });
    else if (web.verdict === 'small' || (!ck && web.nShops)) lines.push({ ok: 'maybe', text: `Λίγες πηγές στο internet (${web.nShops} ${web.nShops === 1 ? 'κατάστημα' : 'καταστήματα'}${web.official ? ', δικό της site' : ''}) — θέλει κι άλλη αναζήτηση ή τη δική σου ματιά.` });
    else if (web.verdict === 'notfound') lines.push({ ok: 'no', text: `Το πρόγραμμα την έχει σε ${n} προϊόντα, το internet δεν βρήκε κανένα κατάστημα — ίσως λάθος γραφή ή λέξη του τίτλου.` });
    else if (web.verdict === 'error') lines.push({ ok: 'maybe', text: 'Οι μηχανές αναζήτησης δεν απάντησαν — ξαναδοκιμάζει σε 6 ώρες.' });
    // its own site
    const regHit = web.official && regSites.some((s) => U.shopOf(s) === U.shopOf(web.official.host));
    if (web.official && regSites.length) lines.push(regHit ? { ok: 'yes', text: `Δικό της site: το μητρώο και το internet λένε το ίδιο (${web.official.host}).` } : web.official.titled ? { ok: 'no', text: `Δικό της site: το μητρώο λέει ${regSites.join(', ')}, το internet βρήκε ${web.official.host} που γράφει ότι είναι το επίσημο.` } : { ok: 'maybe', text: `Το internet βρήκε και το ${web.official.host}: ίδιο όνομα, μάλλον άλλη εταιρεία — ισχύει το ${regSites.join(', ')} του μητρώου.` });
    else if (web.official) lines.push({ ok: 'maybe', text: `Το internet βρήκε δικό της site ${web.official.host} — δεν είναι ακόμα στο μητρώο.` });
    else if (regSites.length && ck && ck.verdict !== 'error') lines.push({ ok: 'maybe', text: `Το μητρώο ξέρει το site ${regSites.join(', ')}, η αναζήτηση δεν το έφερε.` });
    // per kind of ours
    for (const k of byKind) lines.push(k.shops.length ? { ok: 'yes', text: `${k.gr} (${k.n} δικά μας): ${k.shops.length} ${k.shops.length === 1 ? 'κατάστημα' : 'καταστήματα'} — ${k.shops.slice(0, 3).join(', ')}` } : { ok: 'maybe', text: `${k.gr} (${k.n} δικά μας): κανένα κατάστημα ακόμα — το ψάχνει στον επόμενο έλεγχο.` });
    if (web.withModel) lines.push({ ok: 'yes', text: `${web.withModel} ${web.withModel === 1 ? 'κατάστημα έχει' : 'καταστήματα έχουν'} και δικό μας μοντέλο.` });
  }
  const state = !web ? 'none' : lines.some((l) => l.ok === 'no') ? 'disagree' : lines[0] && lines[0].ok === 'yes' && !lines.some((l) => l.ok === 'maybe') ? 'agree' : 'partial';
  const acts = [];
  if (web && web.official && !regSites.length && x.level !== 'notbrand') acts.push({ do: 'brand', body: { verdict: 'official', names: [x.name], site: web.official.host }, label: `Επίσημο site: ${web.official.host}`, done: `Καταγράφηκε: ${web.official.host} = επίσημο site της ${x.name}.` });
  if (state !== 'agree' && x.level !== 'notbrand') acts.push({ do: 'brandcheck', name: x.name, label: web ? 'Ψάξε ξανά' : 'Ψάξε στο internet', primary: state === 'none' || state === 'disagree' });
  return { prog, web, lines, state, acts };
}

let memo = null;
/**
 * Every brand of both catalogs → { at, counts: { level → n }, total, items: [{ key, name, spellings, sf, st, titleOnly,
 * level, label, cls, why, sources, check, official, issues: [{ sec, label, n }], examples, due }] }.
 */
function overview(o) {
  const opt = o || {};
  const B = require('./brands');
  const catalog = require('./catalog');
  const st = require('./store');
  let v = '';
  try { v = [catalog.bothVer(), st.ver(B.KEY), st.ver(require('./brandcheck').STORE), st.ver(require('./brandcheck').KNOW), st.ver('suppliers')].join('|'); } catch (_) { v = ''; }
  if (!opt.lists && memo && v && memo.v === v) return memo.r;
  const lists = opt.lists || catalog.SITES.map((site) => ({ site, products: catalog.load(site).products }));
  const rows = new Map();
  for (const { site, products } of lists) for (const p of products) {
    if (p.type === 'variation' || !p.brand) continue;
    const raw = U.collapse(U.decodeEntities(String(p.brand))).toUpperCase();
    const sqk = B.sq(raw);
    if (!sqk || B.HOUSE.test(sqk)) continue;
    const r = B.resolve(raw);
    const key = r && !['manufacturer', 'distributor'].includes(r.rel) ? B.sq(r.canon) : sqk;
    const x = rows.get(key) || rows.set(key, { key, name: r && !['manufacturer', 'distributor'].includes(r.rel) ? r.canon : raw, spellings: new Map(), sf: 0, st: 0, titleOnly: 0, examples: [] }).get(key);
    x[site] = (x[site] || 0) + 1;
    if (p.brandSource === 'title') x.titleOnly++;
    x.spellings.set(raw, (x.spellings.get(raw) || 0) + 1);
    if (x.examples.length < 4) x.examples.push({ site, id: p.id, name: p.name });
    const kw = kindWord(p.name);
    if (kw) { x.kinds = x.kinds || new Map(); const same = [...x.kinds.keys()].find((w) => w === kw || sameStem(w, kw)); x.kinds.set(same || kw, (x.kinds.get(same || kw) || 0) + 1); }
  }
  // the findings of the discovery, on the brand they concern (what the program found that needs a person)
  const issues = new Map();
  const notBrand = new Set();
  let disc = { sections: [] };
  try { disc = opt.lists ? B.discover({ lists: opt.lists }) : B.discover(); } catch (_) { disc = { sections: [] }; }
  const addIssue = (name, sec, n) => { const k = B.coreKey(name); if (!k) return; const l = issues.get(k) || issues.set(k, []).get(k); if (!l.some((x) => x.sec === sec.id)) l.push({ sec: sec.id, label: sec.label, n: n || 0 }); };
  for (const sec of disc.sections || []) for (const x of sec.items || []) {
    if (sec.id === 'notBrand') { notBrand.add(B.sq(x.name)); addIssue(x.name, sec, x.n); }
    else if (sec.id === 'wrong' || sec.id === 'maker') { if (x.from) addIssue(x.from, sec, x.n); }
    else if (sec.id === 'spelling' || sec.id === 'homonym' || sec.id === 'lines') for (const nm of x.names || []) addIssue(nm, sec, x.n);
    else if (sec.id === 'titleOnly') addIssue(x.name, sec, x.n);
  }
  const ctx = { suppliers: suppliersMap(), notBrand, personNot: B.notBrandByPerson ? B.notBrandByPerson() : new Map() };
  const items = [...rows.values()].map((x) => {
    const s = statusOf(x.name, ctx);
    const spellings = [...x.spellings.entries()].sort((a, b) => b[1] - a[1]).map(([n, k]) => ({ name: n, n: k }));
    return { key: x.key, name: x.name, spellings, sf: x.sf || 0, st: x.st || 0, n: (x.sf || 0) + (x.st || 0), titleOnly: x.titleOnly,
      level: s.level, label: s.label, cls: s.cls, why: s.why, personNot: s.personNot || undefined, sources: s.sources, check: s.check, official: s.level === 'notbrand' ? [] : B.officialSites(x.name),
      issues: (issues.get(x.key) || []).filter((i) => i.sec !== 'notBrand' || s.level === 'notbrand'), examples: x.examples, due: due(s),
      kinds: [...(x.kinds || [])].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, n]) => ({ gr: lowGr(w), n })) };
  }).map((it) => Object.assign(it, { cmp: compare(it) })).sort((a, b) => (ORDER.indexOf(a.level) - ORDER.indexOf(b.level)) || (b.n - a.n));
  const counts = Object.fromEntries(Object.keys(LEVEL).map((k) => [k, 0]));
  for (const x of items) counts[x.level]++;
  const r = { at: U.nowIso(), total: items.length, products: items.reduce((a, x) => a + x.n, 0), counts, levels: Object.fromEntries(Object.entries(LEVEL).map(([k, [label, cls, why]]) => [k, { label, cls, why }])), items, due: items.filter((x) => x.due).length };
  if (!opt.lists && v) memo = { v, r };
  return r;
}

/**
 * The next names to check on the internet by itself (or with «Διασταύρωσε τώρα»): the unknown brands of the titles first
 * (the discovery), then the brands of the field without outside proof — the most products first.
 */
function autoNextAll(max) {
  // (11/12 «πατάω Έλεγξε τις άγνωστες και δεν ελέγχει όλες») a person's button asks for ALL: no hidden cap of 5 / 10
  const n = Math.max(1, Math.min(5000, Number(max) || 3));
  const BC = require('./brandcheck');
  const out = [];
  try { for (const x of BC.autoNext(n)) if (!out.includes(x)) out.push(x); } catch (_) { /* discovery not ready */ }
  if (out.length >= n) return out.slice(0, n);
  let ov = { items: [] };
  try { ov = overview(); } catch (_) { ov = { items: [] }; }
  for (const x of ov.items.filter((i) => i.due).sort((a, b) => b.n - a.n)) {
    if (out.length >= n) break;
    if (!out.includes(x.name)) out.push(x.name);
  }
  return out;
}

function reset() { memo = null; }

module.exports = { compare, kindWord, statusOf, overview, autoNextAll, due, reset, LEVEL, ORDER };
