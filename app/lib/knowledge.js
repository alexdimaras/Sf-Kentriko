'use strict';
// SF Κέντρο — the shop's own words for what a product IS (study 24/11 «Μελέτη Γνώσης Προϊόντων», §4 / §6):
//   preferred — the word the shop uses, and the words it replaces: ΣΗΜΑ / ΣΗΜΑΤΑ → ΔΙΑΚΡΙΤΙΚΟ / ΔΙΑΚΡΙΤΙΚΑ
//   foreign   — a foreign word on a page or in a title and the shop's kind for it: PATCH → ΔΙΑΚΡΙΤΙΚΟ
//   kinds     — kind words the shop uses even where its titles carry them in the middle (5.11 TACTICAL ΔΙΑΚΡΙΤΙΚΟ …)
// Every rule says where it comes from (the owner's decision, or a person's rule written in Ρυθμίσεις) and a person's
// rule can be taken back. Nothing here is guessed: the AI and the «similar products» suggestion only READ it.
const store = require('./store');
const U = require('./util');

const KEY = 'shop-knowledge';
// the owner's decisions (spec 2.0 §11 and the study 24/11): always there, never removed by a person's rule
const OWNER = [
  { id: 'o-diakritiko', kind: 'preferred', from: ['ΣΗΜΑ'], to: 'ΔΙΑΚΡΙΤΙΚΟ', source: 'Απόφαση ιδιοκτήτη 24/11 (ΔΙΑΚΡΙΤΙΚΟ, όχι ΣΗΜΑ)' },
  { id: 'o-diakritika', kind: 'preferred', from: ['ΣΗΜΑΤΑ'], to: 'ΔΙΑΚΡΙΤΙΚΑ', source: 'Απόφαση ιδιοκτήτη 24/11 (ΔΙΑΚΡΙΤΙΚΟ, όχι ΣΗΜΑ)' },
  { id: 'o-patch', kind: 'foreign', from: ['PATCH', 'PATCHES'], to: 'ΔΙΑΚΡΙΤΙΚΟ', source: 'Απόφαση ιδιοκτήτη 24/11 (PATCH = ΔΙΑΚΡΙΤΙΚΟ)' },
  // (30/11 «διόπτρα με οπτικό βοήθημα είναι το ίδιο… να έχουν όλα ένα κοινό όνομα») the same kind under two names: ONE
  // name for all — (1/12 «δεν θα χρησιμοποιούμε από εδώ και πέρα τη λέξη διόπτρα, θα χρησιμοποιούμε οπτικό βοήθημα»)
  // ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ. The person can turn it the other way round with one button (flip) or by saying so to the assistant;
  // the titles come as proposals for approval either way. (New ids: a flip made on the older rule does not turn this one.)
  { id: 'o-optiko', kind: 'preferred', from: ['ΔΙΟΠΤΡΑ'], to: 'ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ', source: 'Απόφαση ιδιοκτήτη 1/12 (ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ, όχι ΔΙΟΠΤΡΑ — ένα κοινό όνομα)', flippable: true },
  { id: 'o-optika', kind: 'preferred', from: ['ΔΙΟΠΤΡΕΣ'], to: 'ΟΠΤΙΚΑ ΒΟΗΘΗΜΑΤΑ', source: 'Απόφαση ιδιοκτήτη 1/12 (ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ, όχι ΔΙΟΠΤΡΑ — ένα κοινό όνομα)', flippable: true, pair: 'o-optiko' },
];
const word = (w) => U.greekUpper(String(w || '')).replace(/[^A-ZΑ-Ω0-9]/g, '');
// a kind may be two words (ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ): the words, one space between them
const phrase = (w) => U.greekUpper(String(w || '')).replace(/[^A-ZΑ-Ω0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function own() { const d = store.read(KEY, null); return (d && Array.isArray(d.rules) ? d.rules : []).filter((r) => r && !r.removed); }
/** The owner's rules, each the way round the person chose (flip: «ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ» is the common name instead). */
function ownerRules() {
  const fl = (store.read(KEY, null) || {}).flip || {};
  return OWNER.map((r) => { const f = r.flippable && fl[r.pair || r.id]; return f ? Object.assign({}, r, { from: [r.to], to: r.from[0], flipped: true }) : r; });
}
let memo = null;
/** Every rule, the owner's first → { preferred: Map(from → {to, source}), foreign: Map, kinds: Set, rules: [...] } */
function terms() {
  const mine = own();
  const sig = JSON.stringify(mine.map((r) => r.id).concat(Object.keys((store.read(KEY, null) || {}).flip || {}).filter((k) => ((store.read(KEY, null) || {}).flip || {})[k])));
  if (memo && memo.sig === sig) return memo.v;
  // preferred: one word → the shop's word(s) · phrases: two or more words at the start of a title → the shop's word(s)
  const preferred = new Map(), foreign = new Map(), kinds = new Set(), phrases = new Map();
  const owner = ownerRules();
  for (const r of owner.concat(mine)) {
    const to = phrase(r.to);
    if (!to) continue;
    if (r.kind === 'preferred') {
      for (const f of r.from || []) { const pf = phrase(f); if (!pf || pf === to) continue; if (pf.includes(' ')) phrases.set(pf, { to, source: r.source || '' }); else preferred.set(pf, { to, source: r.source || '' }); }
      if (!to.includes(' ')) kinds.add(to);
    } else if (r.kind === 'foreign') { for (const f of r.from || []) if (word(f)) foreign.set(word(f), { to, source: r.source || '' }); if (!to.includes(' ')) kinds.add(to); }
    else if (r.kind === 'kind' && !to.includes(' ')) kinds.add(to);
  }
  // the plural of a preferred word is a kind too (ΔΙΑΚΡΙΤΙΚΑ)
  for (const v of preferred.values()) if (!v.to.includes(' ')) kinds.add(v.to);
  memo = { sig, v: { preferred, foreign, kinds, phrases, rules: owner.map((r) => Object.assign({ owner: true }, r)).concat(mine) } };
  return memo.v;
}
/** A person's rule (Ρυθμίσεις → Γνώση καταστήματος): { kind: preferred|foreign|kind, from: [..], to } → the rule. */
function addRule(input, by) {
  const kind = ['preferred', 'foreign', 'kind'].includes(input && input.kind) ? input.kind : '';
  const to = phrase(input && input.to);
  const from = [].concat((input && input.from) || []).map(phrase).filter(Boolean).slice(0, 10);
  if (!kind || !to || (kind !== 'kind' && !from.length)) throw new Error('Γράψε τη λέξη του καταστήματος και (εκτός από «είδος») τις λέξεις που αντικαθιστά.');
  if (!/[Α-Ω]/.test(to)) throw new Error('Η λέξη του καταστήματος γράφεται στα ελληνικά (π.χ. ΔΙΑΚΡΙΤΙΚΟ).');
  const r = { id: U.uid('k'), kind, from, to, by: by || '', at: U.nowIso(), source: input.learned ? `Από τις αλλαγές σου (${input.learned})` : 'Κανόνας του ' + (by || 'χρήστη') };
  store.update(KEY, {}, (d) => { d.rules = (d.rules || []).concat([r]).slice(-500); return d; });
  memo = null;
  return r;
}
/** Take a person's rule back (the owner's ones stay). */
function removeRule(id, by) {
  let ok = false;
  store.update(KEY, {}, (d) => { for (const r of d.rules || []) if (r.id === id && !r.removed) { r.removed = U.nowIso(); r.removedBy = by || ''; ok = true; } return d; });
  memo = null;
  return ok;
}

// ---------- what the program learns from a person's decisions (study 24/11 §6) ----------
// approved / changed titles = approved EXAMPLES (given to the AI, and kept for the measuring of the naming);
// «no» to a kind word added in front = a REJECTION: the same word is not proposed again from «similar products» in
// that category after two of them. A proposal of the AI or of a rule is never an example until a person approves it.
// Every entry has who / when and can be taken back.
/** d: { site, pid, cats: [ids], from, to, status: approved|rejected, edited (the person's own title), by } */
function learn(d) {
  if (!d || !d.pid || !['approved', 'rejected'].includes(d.status)) return null;
  const k = d.site + ':' + d.pid;
  const at = U.nowIso();
  let row = null;
  store.update(KEY, {}, (s) => {
    s.examples = s.examples || []; s.rejections = s.rejections || [];
    if (d.status === 'approved') {
      const title = U.collapse(d.edited || d.to || '');
      if (!title) return s;
      row = { id: U.uid('e'), k, title, cats: (d.cats || []).slice(0, 6), how: d.edited ? 'edited' : 'approved', by: d.by || '', at };
      s.examples = s.examples.filter((x) => x.k !== k).concat([row]).slice(-3000);
      // (30/11 «ανάλυση στο τι κάνω στις αλλαγές, για να κάνει πρόταση την επόμενη φορά») what the person's OWN title
      // replaced: the words changed (ΟΠΤΙΚΟ ΒΟΗΘΗΜΑ → ΔΙΟΠΤΡΑ) — the same change, seen again, becomes a proposed rule
      if (d.edited || d.manual) {
        const sub = substitution(d.from, title);
        if (sub) { s.edits = (s.edits || []).filter((x) => !(x.k === k && x.from === sub.from)).concat([{ id: U.uid('d'), k, from: sub.from, to: sub.to, lead: sub.lead, by: d.by || '', at }]).slice(-3000); }
      }
    } else {
      const before = new Set(String(d.from || '').split(/\s+/).map(word));
      const added = word(String(d.to || '').split(/\s+/)[0]);
      if (!added || before.has(added)) return s;
      row = { id: U.uid('r'), k, word: added, cats: (d.cats || []).slice(0, 6), from: String(d.from || '').slice(0, 120), by: d.by || '', at };
      s.rejections = s.rejections.filter((x) => !(x.k === k && x.word === added)).concat([row]).slice(-3000);
    }
    return s;
  });
  memo = null;
  return row;
}
/**
 * The words a person's title replaced in the old one → { from, to, lead } (one block of ≤3 words each side, the rest
 * the same; lead = at the start, i.e. the KIND). Nothing for a reordering, a number, a colour-only or a size-only change.
 */
function substitution(before, after) {
  const a = phrase(before).split(' ').filter(Boolean), b = phrase(after).split(' ').filter(Boolean);
  if (!a.length || !b.length) return null;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const from = a.slice(i, a.length - j), to = b.slice(i, b.length - j);
  if (!from.length || !to.length || from.length > 3 || to.length > 3) return null;
  const f = from.join(' '), t = to.join(' ');
  if (!/[Α-ΩA-Z]{3,}/.test(f) || !/[Α-ΩA-Z]{3,}/.test(t) || /\d/.test(f + t)) return null;
  // the rest of the title must really be the same (a whole new title is not «a word replaced»)
  if (a.length - from.length < 1) return null;
  return { from: f, to: t, lead: i === 0 };
}
const startsWith = (title, ph) => { const t = phrase(title); return t === ph || t.startsWith(ph + ' '); };
const hasWords = (title, ph) => (' ' + phrase(title) + ' ').includes(' ' + ph + ' ');
/**
 * What the person keeps changing by hand → proposed rules: each change (from → to), how many times, in which products,
 * how many OTHER titles of the catalogs still write «from» (that a rule would propose to change — as proposals, for
 * approval), and whether a rule already covers it. A change seen twice (or once at the start = the kind) is proposed.
 */
function patterns() {
  const d = store.read(KEY, null) || {};
  const T = terms();
  const by = new Map();
  for (const x of (d.edits || []).filter((e) => !e.removed)) {
    const key = x.from + '→' + x.to;
    const e = by.get(key) || by.set(key, { from: x.from, to: x.to, lead: x.lead, times: 0, products: [], last: x.at, ids: [] }).get(key);
    e.times++; e.products.push(x.k); e.ids.push(x.id); if (x.at > e.last) e.last = x.at; e.lead = e.lead && x.lead;
  }
  let cat = null; try { cat = require('./catalog'); } catch (_) { cat = null; }
  const out = [];
  for (const e of by.values()) {
    let affected = 0, sample = [];
    if (cat) for (const site of ['sf', 'st']) { let list = []; try { list = cat.load(site).products || []; } catch (_) { list = []; } for (const p of list) { if (!(e.lead ? startsWith(p.name, e.from) : hasWords(p.name, e.from))) continue; affected++; if (sample.length < 3) sample.push(p.name); } }
    const covered = e.lead && (T.phrases.get(e.from) || T.preferred.get(e.from) || {}).to === e.to;
    out.push(Object.assign(e, { affected, sample, covered, proposed: !covered && e.lead && (e.times >= 2 || affected > 0), products: e.products.slice(-10) }));
  }
  return out.sort((a, b) => Number(b.proposed) - Number(a.proposed) || b.times - a.times || b.affected - a.affected);
}
/** Make a seen change a rule (a person's rule, taken back like any other). Only a change at the start: the kind. */
function adopt(from, to, by) {
  const e = patterns().find((x) => x.from === phrase(from) && x.to === phrase(to));
  if (!e) throw new Error('Δεν βρέθηκε αυτή η αλλαγή.');
  if (!e.lead) throw new Error('Μόνο αλλαγή στην αρχή του τίτλου (το είδος) γίνεται κανόνας.');
  if (!/[Α-Ω]/.test(e.to)) throw new Error('Η λέξη του καταστήματος γράφεται στα ελληνικά.');
  return addRule({ kind: 'preferred', from: [e.from], to: e.to, learned: `${e.times} φορές` }, by);
}
/** Turn an owner's «same kind, two names» rule the other way round (which of the two is the common name). */
function flip(id, by) {
  const r = OWNER.find((x) => x.id === id && x.flippable);
  if (!r) throw new Error('Αυτός ο κανόνας δεν αλλάζει φορά.');
  const key = r.pair || r.id;
  let now = false;
  store.update(KEY, {}, (d) => { d.flip = d.flip || {}; d.flip[key] = !d.flip[key]; now = d.flip[key]; d.flipLog = (d.flipLog || []).concat([{ id: key, to: now, by: by || '', at: U.nowIso() }]).slice(-50); return d; });
  memo = null;
  return { id: key, flipped: now };
}
/** How many times a kind word was refused for products of these categories → Map(word → n) */
function refusedIn(cats) {
  const d = store.read(KEY, null) || {};
  const set = new Set((cats || []).map(Number));
  const m = new Map();
  for (const r of d.rejections || []) if (!r.removed && (r.cats || []).some((c) => set.has(Number(c)))) m.set(r.word, (m.get(r.word) || 0) + 1);
  return m;
}
/** Approved titles of the same categories (the newest first, at most n) — the AI's examples. */
function examplesFor(cats, n) {
  const d = store.read(KEY, null) || {};
  const set = new Set((cats || []).map(Number));
  return (d.examples || []).filter((x) => !x.removed && (x.cats || []).some((c) => set.has(Number(c)))).slice(-(n || 3)).reverse().map((x) => x.title);
}
/** What was learned (the newest first) → { examples, rejections } · take one back by id. */
function learned(n) {
  const d = store.read(KEY, null) || {};
  const live = (a) => (a || []).filter((x) => !x.removed).slice(-(n || 50)).reverse();
  return { examples: live(d.examples), rejections: live(d.rejections), counts: { examples: (d.examples || []).filter((x) => !x.removed).length, rejections: (d.rejections || []).filter((x) => !x.removed).length } };
}
function forget(id, by) {
  let ok = false;
  store.update(KEY, {}, (s) => { for (const x of (s.examples || []).concat(s.rejections || [])) if (x.id === id && !x.removed) { x.removed = U.nowIso(); x.removedBy = by || ''; ok = true; } return s; });
  return ok;
}

module.exports = { phrase, substitution, patterns, adopt, flip, terms, addRule, removeRule, learn, refusedIn, examplesFor, learned, forget, KEY, OWNER, word };
