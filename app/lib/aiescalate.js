'use strict';
// SF Κέντρο — the hard cases, for Claude (30/11: «Ollama, Qwen, Gemma και Claude να συνεργάζονται»), without an API.
//
// The local models answer the many easy questions; where they disagree with each other (the fast and the strong) or
// with the rules, the case is written here. A person copies ONE text (the cases + what is asked + the shape of the
// answer) into Claude (claude.ai, the subscription the owner already has — rule 4: no paid API), and pastes Claude's
// answer back. The answer is checked (only known cases, only the allowed verdicts) and kept next to the case as one
// more OPINION: it never makes a page «the same», never approves, never changes a price — a person decides, in
// Διορθώσεις / Ακρίβεια as always. What is counted: how often Claude agrees with the strong model, with the fast one,
// and (when a person answered the same case) with the person — so the owner sees whom to believe.
// Nothing secret goes out: names of products, shops and the pages' public addresses only.
const store = require('./store');
const U = require('./util');

const KEY = 'ai-hard';
const KEEP = 400;
const VERDICTS = ['exact', 'family', 'similar', 'different'];
const VLABEL = { exact: 'ίδιο', family: 'ίδιο μοντέλο, άλλη παραλλαγή', similar: 'μοιάζει, χωρίς απόδειξη', different: 'άλλο προϊόν' };

function data() { const d = store.read(KEY, null) || {}; d.items = d.items || {}; return d; }
const idOf = (k, url) => require('crypto').createHash('sha1').update(k + '|' + url).digest('hex').slice(0, 10);

/**
 * The hard pages of one research (codefind.save): the AI's models disagreed (ai.hard). k = 'sf:123', our = { name,
 * brand, sku, ean }, trace = { pages: [{ url, host, outcome, title, facts, ai }] } → how many were written.
 */
function fromTrace(k, our, trace) {
  // (1/12 audit) also a conflict of the rules («same») with the AI (not «same») — the comment above promised it
  const pages = ((trace && trace.pages) || []).filter((p) => p && p.ai && (p.ai.hard || p.ai.conflict) && /^https?:\/\//.test(String(p.url || '')));
  if (!pages.length) return 0;
  let n = 0;
  store.update(KEY, {}, (d) => {
    d.items = d.items || {};
    for (const p of pages) {
      const id = idOf(k, p.url);
      if (d.items[id] && d.items[id].claude) continue; // (answered already: kept as it was)
      d.items[id] = {
        id, kind: 'page', k, at: U.nowIso(), status: 'open',
        our: { name: String(our.name || '').slice(0, 160), brand: String(our.brand || '').slice(0, 60), sku: String(our.sku || '').slice(0, 60), ean: String(our.ean || '').slice(0, 14) },
        other: { name: String(p.title || '').slice(0, 160), url: String(p.url).slice(0, 300), host: String(p.host || '').slice(0, 80), sku: String((p.facts && p.facts.sku) || '').slice(0, 60), colour: String((p.facts && p.facts.colour) || '').slice(0, 40) },
        result: p.outcome === 'same' ? 'exact' : p.outcome === 'family' ? 'family' : 'similar',
        // (1/12 review) what the RULES said before the AI changed it, so the case is shown whole
        ...(p.ai && p.ai.conflict === 'rules-exact' ? { rules: 'exact' } : {}),
        opinions: [p.ai.first ? { who: 'fast', model: String(p.ai.first.by || '').slice(0, 60), verdict: p.ai.first.verdict } : null, { who: 'strong', model: String(p.ai.by || '').slice(0, 60), verdict: p.ai.verdict, reason: String(p.ai.reason || '').slice(0, 160) }].filter(Boolean),
      };
      n++;
    }
    const ids = Object.keys(d.items);
    if (ids.length > KEEP) for (const x of ids.sort((a, b) => String(d.items[a].at).localeCompare(String(d.items[b].at))).slice(0, ids.length - KEEP)) delete d.items[x];
    return d;
  });
  return n;
}

/** The list (newest first) → { rows, counts: { open, answered }, agreement } */
function list(o) {
  const q = o || {};
  const rows = Object.values(data().items).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const open = rows.filter((x) => !x.claude), answered = rows.filter((x) => x.claude);
  const pick = q.state === 'answered' ? answered : q.state === 'open' ? open : rows;
  return { rows: pick.slice(0, Math.max(1, Math.min(200, Number(q.n) || 50))), counts: { open: open.length, answered: answered.length, total: rows.length }, agreement: agreement(rows) };
}

/** Claude next to the others, on the cases it answered: with the strong model, the fast, and the result kept. */
function agreement(rows0) {
  const rows = (rows0 || Object.values(data().items)).filter((x) => x.claude && x.claude.verdict);
  const same = (a, b) => a === b || (a !== 'exact' && b !== 'exact'); // (what matters: «same» or not)
  const out = { n: rows.length, strong: { n: 0, same: 0 }, fast: { n: 0, same: 0 }, result: { n: 0, same: 0 } };
  for (const x of rows) {
    const s = (x.opinions || []).find((o) => o.who === 'strong'), f = (x.opinions || []).find((o) => o.who === 'fast');
    if (s) { out.strong.n++; if (same(s.verdict, x.claude.verdict)) out.strong.same++; }
    if (f) { out.fast.n++; if (same(f.verdict, x.claude.verdict)) out.fast.same++; }
    if (x.result) { out.result.n++; if (same(x.result, x.claude.verdict)) out.result.same++; }
  }
  return out;
}

/**
 * The text a person copies into Claude: what is asked, the rules of the shop, the cases, and the shape of the answer.
 * → { text, ids, n }
 */
function pack(n) {
  const rows = Object.values(data().items).filter((x) => !x.claude).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, Math.max(1, Math.min(40, Number(n) || 20)));
  const cases = rows.map((x) => ({ id: x.id, our: x.our, page: { title: x.other.name, url: x.other.url, code: x.other.sku || undefined, colour: x.other.colour || undefined }, local_ai: (x.opinions || []).map((o) => `${o.who === 'fast' ? 'γρήγορο' : 'δυνατό'} (${o.model}): ${o.verdict}${o.reason ? ' — ' + o.reason : ''}`) }));
  const text = `Είσαι ο ελεγκτής ποιότητας ενός ελληνικού e-shop στρατιωτικών / τακτικών / κυνηγετικών ειδών (SF Κέντρο).
Τα τοπικά μοντέλα AI (Qwen) διαφώνησαν στις παρακάτω περιπτώσεις: είναι η σελίδα ΤΟ ΙΔΙΟ προϊόν με το δικό μας;
Μπορείς να ανοίξεις τις σελίδες (url) αν θέλεις. Κανόνες του καταστήματος:
- "exact" ΜΟΝΟ αν είναι ίδια μάρκα, ίδιο μοντέλο, ίδια έκδοση (όχι PRO / MK2 / V2 / σετ) και ίδιο χρώμα ή ποσότητα.
- "family": ίδιο μοντέλο, άλλο χρώμα ή μέγεθος. "similar": μοιάζει αλλά λείπει απόδειξη. "different": άλλο προϊόν.
- Αν δεν είσαι βέβαιος, "similar". Μην επινοήσεις κωδικούς ή EAN.

Απάντησε ΜΟΝΟ με JSON, ένας πίνακας, ένα στοιχείο για κάθε περίπτωση:
[{"id": "…", "verdict": "exact|family|similar|different", "reason": "σύντομα, ελληνικά"}]

Περιπτώσεις:
${JSON.stringify(cases, null, 1)}`;
  return { text, ids: rows.map((x) => x.id), n: rows.length };
}

/**
 * Claude's answer, pasted back. Tolerant of the text around the JSON; strict about the content: a known case, an
 * allowed verdict, a short reason. → { saved, unknown, bad }
 */
function importAnswer(raw, by) {
  const t = String(raw || '');
  const a = t.indexOf('['), b = t.lastIndexOf(']');
  let arr = null;
  try { arr = JSON.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t); } catch (_) { arr = null; }
  if (arr && !Array.isArray(arr) && Array.isArray(arr.cases)) arr = arr.cases;
  if (!Array.isArray(arr)) throw Object.assign(new Error('Δεν βρέθηκε JSON πίνακας στην απάντηση. Επικόλλησε ολόκληρη την απάντηση του Claude (από το [ έως το ]).'), { status: 400 });
  const out = { saved: 0, unknown: 0, bad: 0 };
  store.update(KEY, {}, (d) => {
    d.items = d.items || {};
    for (const x of arr.slice(0, 200)) {
      const id = String((x && x.id) || '');
      const v = String((x && x.verdict) || '').toLowerCase();
      if (!d.items[id]) { out.unknown++; continue; }
      if (!VERDICTS.includes(v)) { out.bad++; continue; }
      d.items[id].claude = { verdict: v, reason: U.collapse(String(x.reason || '')).slice(0, 300), at: U.nowIso(), by: String(by || '').slice(0, 40) };
      d.items[id].status = 'answered';
      out.saved++;
    }
    return d;
  });
  return out;
}

/** A person closes a case (seen). */
function close(id) {
  let ok = false;
  store.update(KEY, {}, (d) => { d.items = d.items || {}; if (d.items[id]) { d.items[id].status = 'closed'; d.items[id].closedAt = U.nowIso(); ok = true; } return d; });
  return { ok };
}

module.exports = { KEY, VERDICTS, VLABEL, fromTrace, list, agreement, pack, importAnswer, close };
