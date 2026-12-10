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

const ENGINE = { bing: 'Bing', ddg: 'DuckDuckGo', yahoo: 'Yahoo', searxng: 'SearXNG', brave: 'Brave', google: 'Google', skroutz: 'Skroutz', bestprice: 'BestPrice', serper: 'Google (κλειδί)', bingapi: 'Bing (κλειδί)' };
const PART = { search: 'αναζητήσεις στις μηχανές', pages: 'άνοιγμα σελίδων καταστημάτων', shops: 'αναζήτηση μέσα στα καταστήματα', ai: 'ερωτήσεις στο AI' };
/**
 * (10/12 «γιατί να είναι μέχρι το 12, γιατί να είναι τόσο αργές») WHAT holds the internet research back, from what was
 * measured on the computers — never a guess: where the seconds of one product go (last 24 h, codefind.efficiency), how
 * often the runners wait for their turn at the search engines (perf.govern, waitShare), which engines answer (24 h + now),
 * and why this many runners (one per core / memory; the profile of now). → null when nothing was measured yet.
 * eff: codefind.efficiency(24) · loads: [load] of the computers that report now
 */
function speedOf(eff, loads) {
  const E = eff || {};
  const S = E.secondsPerProduct || null;
  const L = (loads || []).filter(Boolean);
  if (!(S && S.total > 0) && !L.length) return null;
  const parts = S && S.total > 0 ? Object.keys(PART).map((k) => ({ k, label: PART[k], sec: Math.round(Number(S[k]) || 0), pct: Math.round((100 * (Number(S[k]) || 0)) / S.total) })).filter((x) => x.pct > 0).sort((a, b) => b.pct - a.pct) : [];
  const ws = L.map((l) => l.perf && l.perf.waitShare).filter((x) => x != null);
  const waitPct = ws.length ? Math.round(ws.reduce((a, b) => a + b, 0) / ws.length) : null;
  const max = L.reduce((a, l) => a + ((l.perf && l.perf.max) || l.slots || 0), 0);
  const allowed = L.reduce((a, l) => a + ((l.perf && l.perf.slots) || l.slots || 0), 0);
  const busy = L.reduce((a, l) => a + (l.busy || 0), 0);
  const searchesPerHour = L.reduce((a, l) => a + ((l.perHour && l.perHour.searches) || 0), 0);
  const pausedNow = new Set(L.flatMap((l) => Object.entries(l.engines || {}).filter(([, v]) => v === 'paused').map(([k]) => k)));
  // the engines of the last 24 hours: who answered, who refused (a page of cookies, «too many»), who failed
  const eng = Object.entries(E.engines || {}).filter(([id]) => id !== 'shop' && id !== 'catalog').map(([id, v]) => {
    const all = (v.ok || 0) + (v.failed || 0) + (v.blocked || 0);
    const okShare = all ? (v.ok || 0) / all : 0;
    const state = pausedNow.has(id) ? 'paused' : !all ? 'idle' : okShare >= 0.7 ? 'ok' : okShare >= 0.2 ? 'partly' : (v.blocked || 0) >= (v.failed || 0) ? 'blocked' : 'failing';
    return { id, label: ENGINE[id] || id, ok: v.ok || 0, all, state };
  }).filter((x) => x.all || x.state === 'paused');
  const okAll = eng.reduce((a, x) => a + x.ok, 0);
  for (const x of eng) x.share = okAll ? Math.round((100 * x.ok) / okAll) : 0;
  eng.sort((a, b) => b.ok - a.ok);
  const working = eng.filter((x) => x.state === 'ok' || x.state === 'partly');
  const top = parts[0] || null;
  const limit = waitPct != null && waitPct >= 50 ? 'engines' : top && top.k === 'pages' && top.pct >= 45 ? 'pages' : top && top.k === 'ai' && top.pct >= 30 ? 'ai' : top && top.k === 'search' ? 'engines' : top ? top.k : 'unknown';
  const lines = [];
  if (limit === 'engines') {
    lines.push(`Το όριο είναι οι μηχανές αναζήτησης: από τον ίδιο υπολογιστή δέχονται μία αναζήτηση κάθε 1–8″ η καθεμία — πιο γρήγορα μπλοκάρουν.${working.length ? ` Τώρα απαντούν ${working.map((x) => x.label).join(', ')}.` : ''}`);
    lines.push(waitPct != null ? `Οι εργάτες περιμένουν τη σειρά τους το ${waitPct}% του χρόνου: περισσότεροι εργάτες δεν θα την έκαναν πιο γρήγορη — θα περίμεναν κι αυτοί.` : 'Οι εργάτες περιμένουν κυρίως τη σειρά τους στις μηχανές: περισσότεροι εργάτες δεν θα βοηθούσαν.');
  } else if (limit === 'pages') lines.push(`Τον περισσότερο χρόνο τον παίρνει το άνοιγμα σελίδων καταστημάτων (~${nf(Math.round(E.pagesPerProduct || 0))} ανά προϊόν): κάθε κατάστημα διαβάζεται ευγενικά, λίγες σελίδες τη φορά.`);
  else if (limit === 'ai') lines.push('Τον περισσότερο χρόνο τον παίρνει το AI: ένα μοντέλο στον υπολογιστή απαντά μία ερώτηση τη φορά (μόνο σε ελεύθερο PC ή τη νύχτα).');
  else if (limit === 'shops') lines.push('Τον περισσότερο χρόνο τον παίρνει η αναζήτηση μέσα στα ίδια τα καταστήματα της μάρκας.');
  // (10/12, D-10d) one engine per search after the first of a product; a second only from a turn nobody waits for
  const spGiven = L.reduce((a, l) => a + ((l.spare && l.spare.given) || 0), 0), spSkip = L.reduce((a, l) => a + ((l.spare && l.spare.skipped) || 0), 0);
  if (spGiven + spSkip > 0) lines.push(`Μετά την 1η αναζήτηση κάθε προϊόντος ρωτιέται μία μηχανή· δεύτερη μόνο όταν δεν περιμένει άλλη αναζήτηση (δόθηκαν ${nf(spGiven)}, παραλείφθηκαν ${nf(spSkip)}) — έτσι κάθε αίτημα πάει σε ένα ακόμα προϊόν.`);
  // why this many runners (the «12»): one per core with the memory it has; how many the profile of now allows
  // (the profile of the computer — «Κανονική» = half of them while someone works on it, so that the PC does not drag)
  const prof = L.length === 1 ? L[0].perf || null : null;
  const PROF = { 'Ήπια': 'το πολύ 2', 'Κανονική': 'οι μισοί, έως 6, για να μη σέρνεται το PC όσο δουλεύεις', 'Ενίσχυση': 'όλοι' };
  if (max) lines.push(`Εργάτες: έως ${nf(max)}${L.length > 1 ? ` σε ${L.length} υπολογιστές` : ''} — ένας ανά πυρήνα του επεξεργαστή, όσο φτάνει η μνήμη${allowed && allowed < max ? `· τώρα επιτρέπονται ${nf(allowed)}${prof && prof.label ? ` («${prof.label}»: ${prof.reason ? cut(prof.reason, 90) : PROF[prof.label] || ''})` : ''}` : ''}${busy ? `· δουλεύουν ${nf(busy)}` : ''}.${allowed && allowed < max && prof && prof.label === 'Κανονική' ? ' Όλοι μαζί δουλεύουν τη νύχτα ή όταν το PC είναι αδρανές («Πότε στο φουλ» στην κάρτα του υπολογιστή).' : ''}`);
  return {
    limit, waitPct, max, allowed, busy, searchesPerHour,
    perProduct: S && S.total > 0 ? { sec: Math.round(S.total), searches: Math.round((E.searchesPerProduct || 0) * 10) / 10, requests: Math.round((E.requestsPerProduct || 0) * 10) / 10, pages: Math.round(E.pagesPerProduct || 0), n: S.n || 0 } : null,
    parts, engines: eng.slice(0, 6), lines,
  };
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
  // (10/12) of the work now: whose time has come / re-checks a free computer takes early · the next 14 days, day by day
  // (today = the work now + what enters later today) · beyond them · the whole catalog
  const early = Math.min(fc.left, (Number(w.ahead) || 0) + (Number(w.early) || 0));
  const byDay = (w.byDay || []).slice(0, 14);
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const days = byDay.map((n, i) => ({ at: new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i).getTime(), n: i === 0 ? fc.left + n : n }));
  const inDays = byDay.reduce((a, b) => a + b, 0);
  const web = {
    state: L.state, word: L.word, text: L.text,
    left: fc.approx, comes: fc.comes ? eta.about(fc.comes) : 0, waitingNow: eta.about(fc.left),
    ends: fc.hours ? eta.duration(fc.hours) : '', endsAt: fc.endsAt || null, keepsUp: fc.keepsUp, never: !!fc.never, perHour: fc.perHour || 0,
    arrivePerHour: fc.arrivePerHour || 0, story: fc.text || '',
    today, share: today + fc.total ? Math.round((100 * today) / (today + fc.total)) : 100,
    hist: (w.hist || []).slice(-12), groups: webJobs.length, now: webNow,
    complete: w.complete || 0, total: w.total || 0, pct: w.pct || 0, phase: w.phase || '',
    onTime: fc.parts ? fc.parts.onTime : eta.about(Math.max(0, fc.left - early)), early: fc.parts ? fc.parts.early : eta.about(early), pullOn: w.pullOn !== false,
    next: fc.next ? { at: fc.next.at, n: eta.about(fc.next.n) } : null,
    days: days.some((x) => x.n > 0) ? days : [], beyond: Math.max(0, (Number(w.later) || 0) - inDays),
    needing: w.needing || Math.max(0, (w.total || 0) - (w.complete || 0)),
    speed: speedOf(w.eff, (o.workers || []).map((x) => { const l = (o.loads instanceof Map ? o.loads.get(x.name) : (o.loads || {})[x.name]) || null; return l && now - (l.at || 0) < 20000 && x.online ? l : null; })),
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

module.exports = { build, stepOf, speedOf, PAGE, ENGINE };
