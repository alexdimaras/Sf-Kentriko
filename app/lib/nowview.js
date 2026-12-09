'use strict';
// SF Κέντρο — «ΤΩΡΑ, ΖΩΝΤΑΝΑ»: τι κάνει ΑΥΤΗ ΤΗ ΣΤΙΓΜΗ κάθε μέρος και τι μένει ρεαλιστικά.
// (9/12 «θα ήθελα με ένα πολύ ωραίο UI να βλέπω τι κάνει όντως τώρα σε όλα τα πράγματα και τι ρεαλιστικά απομένει, να το
//  βλέπω έξυπνα και να ξέρω τι κάνει»)
//
// Τέσσερις κάρτες με την ίδια μορφή: κατάσταση (οι ίδιες λέξεις με τη γραμμή πάνω — lib/pulse.js) · ένα μεγάλο νούμερο
// «τι μένει» (στρογγυλό, lib/eta.js) · πότε τελειώνει · «Τώρα:» οι πραγματικές κινήσεις (το προϊόν που ψάχνει, η σελίδα
// που ανοίγει, το κατάστημα που διαβάζει — όπως τις στέλνουν οι υπολογιστές, coord progress.act) · ο ρυθμός των
// τελευταίων 12 ωρών. Μόνο ανάγνωση· καθαρή συνάρτηση (τα τεστ δίνουν τα δικά τους).

const eta = require('./eta');
const nf = (n) => (Number(n) || 0).toLocaleString('el-GR');
const hostOf = (u) => { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

const PAGE = {
  same: 'βρήκε το ίδιο προϊόν', family: 'ίδιο μοντέλο, άλλη παραλλαγή', similar: 'παρόμοιο, όχι το ίδιο', other: 'άλλο προϊόν',
  duplicate: 'ήδη μετρημένο κατάστημα', not_product: 'δεν είναι σελίδα προϊόντος', no_data: 'χωρίς στοιχεία', error: 'δεν άνοιξε',
};
/** One step of a research, in plain words (the kinds of lib/codefind.js io.act). */
function stepOf(a) {
  if (!a) return '';
  // (a search inside one shop is written «shop.gr: words» — lib/codefind.js)
  if (a.k === 'q') { const t = String(a.t || ''), m = t.match(/^([a-z0-9.-]+\.[a-z]{2,}):\s*(.*)$/i); return m ? `ψάχνει «${cut(m[2], 60)}» μέσα στο ${m[1]}` : `ψάχνει «${cut(t, 60)}»`; }
  if (a.k === 'r') return a.n ? `${nf(a.n)} αποτελέσματα${a.o ? ` · ανοίγει ${nf(a.o)} ${a.o === 1 ? 'σελίδα' : 'σελίδες'}` : ''}` : 'καμία απάντηση σε αυτή την αναζήτηση — δοκιμάζει την επόμενη';
  if (a.k === 'open') return `ανοίγει ${hostOf(a.u) || 'σελίδα'}`;
  if (a.k === 'page') return `${hostOf(a.u) || 'σελίδα'}: ${PAGE[a.o] || cut(a.w, 60) || a.o || ''}`;
  if (a.k === 'ai') return `ρωτά το AI αν το ${hostOf(a.u) || 'κατάστημα'} έχει το ίδιο`;
  return '';
}

/**
 * in: { now, pulse: lib/pulse build(), web: research/left web (+ understanding: today, phase…), market: research/left market,
 *       jobs: coord.snapshot().live, workers: [{ name, online, active, mode }], loads: Map/obj name → load,
 *       aiOn, aiCurrent, aiAreas: aishift.coverage().areas }
 */
function build(o) {
  const now = o.now || Date.now();
  const lanes = Object.fromEntries(((o.pulse || {}).lanes || []).map((l) => [l.id, l]));
  const paused = !!((o.pulse || {}).paused || {}).on;
  const jobs = (o.jobs || []).filter((j) => j.status !== 'queued');
  const lane = (id) => lanes[id] || { state: 'idle', word: 'Τίποτα να κάνει', text: '' };

  // ---- internet research ----
  const w = o.web || {};
  const fc = w.fc || eta.forecast({ left: w.waiting || 0, perHour: w.perHour || 0, now });
  const webJobs = jobs.filter((j) => j.type === 'codes.web' || j.type === 'codes.one');
  const webNow = webJobs.map((j) => {
    const act = j.act || [];
    const last = act[act.length - 1];
    const named = [...act].reverse().find((a) => a.p);
    return { product: cut(named ? named.p : j.what, 90), step: stepOf(last), at: last ? last.at : j.beatAt || j.startedAt || 0, worker: j.worker || '', done: j.done || 0, total: j.total || 0, person: j.type === 'codes.one' };
  }).sort((a, b) => (b.person - a.person) || (b.at - a.at)).slice(0, 5);
  const L = lane('web');
  const today = Number(w.today) || 0;
  const web = {
    state: L.state, word: L.word, text: L.text,
    left: fc.approx, comes: fc.comes ? eta.about(fc.comes) : 0, waitingNow: eta.about(fc.left),
    ends: fc.hours ? eta.duration(fc.hours) : '', endsAt: fc.endsAt || null, keepsUp: fc.keepsUp, never: !!fc.never, perHour: fc.perHour || 0,
    arrivePerHour: fc.arrivePerHour || 0, story: fc.text || '',
    today, share: today + fc.total ? Math.round((100 * today) / (today + fc.total)) : 100,
    hist: (w.hist || []).slice(-12), groups: webJobs.length, now: webNow,
    complete: w.complete || 0, total: w.total || 0, pct: w.pct || 0, phase: w.phase || '',
  };

  // ---- price research (competitor catalogs) ----
  const m = o.market || {};
  const ML = lane('market');
  const mkJobs = jobs.filter((j) => j.type === 'market.shop');
  const rest = (m.resting || []).length;
  const openShops = m.of != null ? Math.max(0, m.of - (m.done || 0) - rest) : 0;
  const market = {
    state: ML.state, word: ML.word, text: ML.text,
    left: openShops, done: m.done || 0, of: m.of || 0, resting: (m.resting || []).map((x) => x.name).slice(0, 6),
    pagesLeft: (m.catalogs || {}).pagesLeft || 0, whole: (m.catalogs || {}).whole || 0, catalogs: (m.catalogs || {}).of || 0,
    share: m.of ? Math.round((100 * (m.done || 0)) / m.of) : 100,
    now: mkJobs.map((j) => ({ shop: cut(String(j.msg || j.what || j.label || '').split(':')[0].replace(/^Τιμές\s*/, ''), 40) || 'κατάστημα', step: cut(String(j.msg || '').split(':').slice(1).join(':'), 90), done: j.done || 0, total: j.total || 0, worker: j.worker || '', at: j.progressAt || j.beatAt || 0 })).slice(0, 4),
  };

  // ---- AI ----
  const AL = lane('ai');
  const areas = (o.aiAreas || []).map((a) => ({ id: a.id, label: a.label, left: a.left || 0, total: a.total || 0, pct: a.pct == null ? 100 : a.pct, ends: a.left && a.hours ? eta.duration(a.hours) : '' }));
  const cur = o.aiCurrent || null;
  const aiLeft = areas.reduce((a, x) => a + x.left, 0);
  const ai = {
    state: AL.state, word: AL.word, text: AL.text, on: !!o.aiOn, left: eta.about(aiLeft),
    ends: aiLeft ? eta.duration((o.aiAreas || []).reduce((a, x) => a + (Number(x.hours) || 0), 0)) : '',
    now: cur ? { label: cur.label, item: cut(cur.item, 90), done: cur.all ? cur.all.done + (cur.did || 0) : cur.did || 0, total: cur.all ? cur.all.total : cur.of || 0 } : null,
    questions: jobs.filter((j) => j.type === 'ai.call').length, areas,
  };

  // ---- the computers ----
  const loadOf = (name) => (o.loads instanceof Map ? o.loads.get(name) : (o.loads || {})[name]) || null;
  const pcs = (o.workers || []).map((x) => {
    const l = loadOf(x.name);
    const fresh = l && now - (l.at || 0) < 20000;
    const mine = jobs.filter((j) => j.worker === x.name && j.type !== 'ai.call');
    let state = !x.online ? 'off' : paused ? 'paused' : x.active === false ? 'stopped' : mine.length || (fresh && l.ai && l.ai.busy) ? 'working' : 'idle';
    const kinds = {}; for (const j of mine) { const k = j.type === 'market.shop' ? 'τιμές' : j.type === 'codes.web' || j.type === 'codes.one' ? 'internet' : 'άλλο'; kinds[k] = (kinds[k] || 0) + 1; }
    return { name: x.name, state, cpu: fresh ? l.cpu : null, ram: fresh ? l.ram : null, busy: fresh ? l.busy || 0 : 0, slots: fresh ? l.slots || 0 : 0,
      doing: Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(' · '), ai: fresh && l.ai ? { busy: !!l.ai.busy, model: l.ai.model || '' } : null,
      perHour: fresh && l.perHour ? l.perHour.products || 0 : 0 };
  }).sort((a, b) => ['working', 'idle', 'paused', 'stopped', 'off'].indexOf(a.state) - ['working', 'idle', 'paused', 'stopped', 'off'].indexOf(b.state));
  const pc = (o.pulse || {}).pc || { state: 'none', text: '' };

  // ---- one sentence for the whole picture ----
  const doing = [web.state === 'working' ? 'ψάχνει στο internet' : '', market.state === 'working' ? 'διαβάζει τιμές' : '', ai.state === 'working' ? 'το AI ελέγχει' : ''].filter(Boolean);
  const head = paused ? 'Σε παύση — τίποτα δεν τρέχει μόνο του.' : doing.length ? `Τώρα ${doing.join(', ')}.` : 'Τίποτα βαρύ δεν τρέχει αυτή τη στιγμή.';
  return { at: now, paused, closing: !!((o.pulse || {}).paused || {}).closing, head, pc: { state: pc.state, text: pc.text }, pcs, web, market, ai };
}

module.exports = { build, stepOf, PAGE };
