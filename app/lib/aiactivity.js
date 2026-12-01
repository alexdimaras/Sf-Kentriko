'use strict';
// SF Κέντρο — ΤΙ ΚΑΝΕΙ / ΤΙ ΒΡΙΣΚΕΙ ΤΟ AI (30/11, «δημιουργία section για το τι κάνουν, εντοπίζουν τα AI»).
// Τώρα: ποιος υπολογιστής ρωτά ποιο μοντέλο, για ποιο προϊόν / ποια σελίδα, πόσες ερωτήσεις περιμένουν.
// Ευρήματα: κάθε κρίση του AI στην έρευνα («ίδιο;» για μια σελίδα — με το μοντέλο, την απάντηση, τον λόγο, αν διαφώνησαν
// τα μοντέλα), κάθε ματιά της «Όρασης» σε φωτογραφία, οι δύσκολες περιπτώσεις για άνθρωπο / Claude. Ένα μικρό αρχείο
// (τα τελευταία 300 ευρήματα) — τίποτα μυστικό, τίποτα που αλλάζει προϊόν.
const store = require('./store');
const U = require('./util');

const KEY = 'ai-findings';
const KEEP = 300;
const VERDICT = { exact: 'ίδιο προϊόν', similar: 'αβέβαιο', same: 'ίδιο προϊόν', yes: 'ίδιο προϊόν', different: 'άλλο προϊόν', no: 'άλλο προϊόν', family: 'ίδιο μοντέλο, άλλη παραλλαγή', unsure: 'αβέβαιο', maybe: 'αβέβαιο' };

/** From the traces of a saved research: every page the AI judged → the ring of findings. traces: { 'site:id': trace } */
function fromTraces(traces) {
  const add = [];
  for (const [k, t] of Object.entries(traces || {})) for (const p of (t && t.pages) || []) {
    if (!p || !p.ai) continue;
    add.push({ at: p.at || U.nowIso(), kind: 'judge', k, url: String(p.url || '').slice(0, 300), host: p.host || '', title: String(p.title || '').slice(0, 120), outcome: p.outcome || '',
      verdict: String(p.ai.verdict || ''), why: String(p.ai.reason || '').slice(0, 160), model: String(p.ai.by || '').slice(0, 40), conf: p.ai.confidence || 0, hard: !!p.ai.hard });
  }
  if (!add.length) return 0;
  store.update(KEY, { items: [] }, (d) => { d.items = (d.items || []).concat(add).slice(-KEEP); return d; });
  return add.length;
}

/**
 * The screen: now (live) + what the AI found lately.
 * live = { jobs: live jobs of the queue (with act), loads: Map(workerId → load), workers: [...] }
 */
function view(live) {
  const L = live || {};
  const catalog = require('./catalog');
  const nameOf = (k) => { try { const [s, id] = String(k).split(':'); const p = catalog.byId(s).get(Number(id)); return p ? p.name : k; } catch (_) { return k; } };
  // now: the AI of each computer, and the pages being judged this minute
  const computers = [];
  for (const w of L.workers || []) {
    const l = L.loads && L.loads.get ? L.loads.get(w.id) : null;
    if (!l || Date.now() - l.at > 30000 || !l.ai) continue;
    computers.push({ name: w.name, busy: !!l.ai.busy, model: l.ai.model || '', waiting: l.ai.waiting || 0, given: l.ai.given || 0, swaps: l.ai.swaps || 0, away: l.ai.away || 0, gpu: l.hw && l.hw.gpu ? l.hw.gpu : null });
  }
  const judging = [];
  for (const j of L.jobs || []) for (const e of ((j.progress || {}).act || j.act || [])) {
    if (e.k !== 'ai' || Date.now() - (e.at || 0) > 120000) continue;
    const prod = ((j.progress || {}).act || j.act || []).filter((x) => x.p).map((x) => x.p).pop() || '';
    judging.push({ at: e.at, url: e.u, title: e.t || '', product: prod, job: j.label || j.type });
  }
  judging.sort((a, b) => b.at - a.at);
  const calls = (L.jobs || []).filter((j) => j.type === 'ai.call').map((j) => ({ label: j.label || 'AI', msg: (j.progress || {}).msg || j.msg || '', status: j.status, at: j.startedAt || j.createdAt }));
  // found lately: the research's judgements + the photos the «Όραση» looked at
  const items = ((store.read(KEY, null) || {}).items || []).slice(-80).reverse().map((x) => Object.assign({}, x, { product: nameOf(x.k), verdictLabel: VERDICT[x.verdict] || x.verdict }));
  let vision = [];
  try {
    const vd = (store.read(require('./photocheck').VKEY, null) || {}).items || {};
    vision = Object.entries(vd).map(([id, x]) => { const i = id.indexOf('|'); return { at: x.at, kind: 'vision', k: id.slice(0, i), url: id.slice(i + 1), model: x.model || '', category: x.category || '', why: String(x.why || '').slice(0, 160), error: x.error || '' }; })
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30).map((x) => Object.assign(x, { product: nameOf(x.k) }));
  } catch (_) { /* no vision yet */ }
  const day = Date.now() - 864e5;
  const all = ((store.read(KEY, null) || {}).items || []).filter((x) => new Date(x.at).getTime() > day);
  const counts = { judged: all.length, same: all.filter((x) => /^(same|yes|exact)$/.test(x.verdict)).length, other: all.filter((x) => /^(different|no)$/.test(x.verdict)).length, unsure: all.filter((x) => /^(unsure|maybe|similar)$/.test(x.verdict)).length, hard: all.filter((x) => x.hard).length,
    vision: vision.filter((x) => new Date(x.at).getTime() > day && !x.error).length, visionFailed: vision.filter((x) => new Date(x.at).getTime() > day && x.error).length };
  // the AI's checks of the price matches (Ακρίβεια → «Έλεγχος αντιστοιχιών από το AI»)
  let matches = [];
  try {
    const acc = require('./accuracy');
    const ai = (store.read(acc.KEY, null) || {}).ai || {};
    matches = Object.values(ai).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20)
      .map((x) => ({ at: x.at, k: x.k, url: x.url, host: x.host || '', verdict: x.verdict, why: String(x.why || '').slice(0, 160), model: x.model || '', prog: (x.prog || {}).match || '', product: nameOf(x.k) }));
  } catch (_) { /* none yet */ }
  // (1/12 audit: list() is { rows, counts } — the old .filter threw and this was always 0)
  let hard = 0; try { hard = Number((require('./aiescalate').list().counts || {}).open) || 0; } catch (_) { /* none */ }
  let images = null; try { images = require('./imageprep').view(); } catch (_) { /* not loaded */ }
  return { at: Date.now(), now: { computers, judging: judging.slice(0, 10), calls: calls.slice(0, 10) }, recent: items.slice(0, 40), vision, matches, counts, hardOpen: hard, images };
}

module.exports = { fromTraces, view, KEY };
