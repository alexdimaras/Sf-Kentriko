'use strict';
// SF Κέντρο — Ο «ΠΑΛΜΟΣ»: μία μικρή εικόνα του τι γίνεται ΤΩΡΑ, για τη γραμμή πάνω σε κάθε οθόνη και τα κουμπιά.
// (1/12: «να βλέπω οπτικά την πρόοδο του AI συγκεντρωτικά πάντα, και έρευνες και AI … να φαίνεται στο κουμπί … να κατανοώ
//  πότε δουλεύει σε κάποια εργασία το PC και πότε όχι — απλά και κατανοητά»)
//
// Τέσσερις «λωρίδες», πάντα με τις ίδιες λέξεις κατάστασης:
//   working  «Δουλεύει τώρα»     — κάτι εκτελείται και προχωρά (με x / y όπου υπάρχει)
//   waiting  «Περιμένει»          — έχει δουλειά, αλλά κάτι το κρατά (λέει ΤΙ)
//   idle     «Τίποτα να κάνει»    — τελείωσε / δεν έχει δουλειά τώρα
//   off      «Κλειστό»            — απενεργοποιημένο από τις ρυθμίσεις / κανένας υπολογιστής
// + ο υπολογιστής: δουλεύει / ανοιχτός χωρίς δουλειά / σταματημένος / κλειστός.
// + busy: ό,τι τρέχει, με το id του κουμπιού του (Κέντρο εργασιών, σελίδα AI) → το κουμπί δείχνει την πρόοδο.
// Καθαρή συνάρτηση: όλα έρχονται ως ορίσματα (τα τεστ δίνουν τα δικά τους). Μικρή απάντηση (~1–2 KB).

// (9/12) paused «Σε παύση»: «Παύση» pressed — nothing runs by itself until «Συνέχεια» (lib/pause.js)
const WORDS = { working: 'Δουλεύει τώρα', waiting: 'Περιμένει', idle: 'Τίποτα να κάνει', off: 'Κλειστό', paused: 'Σε παύση' };
const nf = (n) => (Number(n) || 0).toLocaleString('el-GR');
const frac = (d, t) => (t ? `${nf(d)}/${nf(t)}` : '');
const shortName = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/**
 * in: { now, live: coord.live() [{ type, label, status|queued, worker, done, total, msg, startedAt }],
 *       program: jobs.running() [{ type, label, done, total, msg }],
 *       workers: [{ name, online, active, jobs, aiBusy }], aiOn, aiCurrent: aishift.current(), aiWaiting: why,
 *       left: { web: { waiting, perHour, why }, market: { of, done, running, catalogs: { pagesLeft } }, ai: [{ id, left, total, pct }] },
 *       paused: { on, at, by, closing } (9/12) }
 */
function build(o) {
  const t = o.now || Date.now();
  const P = o.paused && o.paused.on ? o.paused : null;
  // (9/12) paused: a lane that only the computers / the program by itself would move says «Σε παύση» — what a person
  //  started runs and shows as it is
  const PAUSED_TEXT = 'Σε παύση — συνεχίζει από εκεί που έμεινε με «Συνέχεια».';
  const live = (o.live || []).map((j) => Object.assign({}, j, { running: j.status ? j.status !== 'queued' : !j.queued }));
  const run = live.filter((j) => j.running);
  const busy = {};
  const lanes = [];
  const left = o.left || {};

  // ---- AI ----
  {
    const cur = o.aiCurrent;
    const aiJobs = run.filter((j) => j.type === 'ai.call');
    const areas = left.ai || [];
    const todo = areas.reduce((a, x) => a + (Number(x.left) || 0), 0);
    let lane;
    if (!o.aiOn) lane = { state: 'off', text: 'Το τοπικό AI είναι κλειστό (Ρυθμίσεις → AI).' };
    else if (cur) {
      // (2/12) a run to the end: «done of ALL» (not of the small batch)
      const d0 = cur.all ? cur.all.done + (cur.did || 0) : cur.did, t0 = cur.all ? cur.all.total : cur.of;
      lane = { state: 'working', text: `${cur.label}${t0 ? ' ' + frac(d0, t0) : ''}${cur.item ? ` · «${shortName(cur.item, 48)}»` : ''}`, done: d0, total: t0, by: cur.by, all: !!cur.all };
      busy['ai-' + cur.kind] = { done: d0, total: t0, text: t0 ? `Τρέχει ${frac(d0, t0)}` : 'Τρέχει…', all: !!cur.all };
    } else if ((o.program || []).some((j) => j.type === 'ai-vision' || j.type === 'learn-ai')) {
      const j = o.program.find((x) => x.type === 'ai-vision' || x.type === 'learn-ai');
      lane = { state: 'working', text: `${j.label}${j.total ? ' ' + frac(j.done, j.total) : ''}`, done: j.done, total: j.total };
    } else if (P && !aiJobs.length) lane = { state: 'paused', text: PAUSED_TEXT };
    else if (aiJobs.length) lane = { state: 'working', text: `Απαντά σε ${aiJobs.length === 1 ? 'μία ερώτηση' : aiJobs.length + ' ερωτήσεις'} της έρευνας (κρίση σελίδων)` };
    else if (todo && o.aiWaiting && !/^Τίποτα/.test(o.aiWaiting)) lane = { state: 'waiting', text: o.aiWaiting };
    else if (todo) lane = { state: 'waiting', text: `Επόμενη παρτίδα σε λίγα λεπτά (βάρδια AI)` };
    else lane = { state: 'idle', text: 'Όλα ελεγμένα.' };
    // (2/12) the AI buttons pressed while another runs: «Στη σειρά (2η)» on them, said in the lane too
    const line = o.aiLine || [];
    line.forEach((id, i) => { if (!busy['ai-' + id]) busy['ai-' + id] = { done: 0, total: 0, text: `Στη σειρά (${i + 1}η)`, queued: true }; });
    if (line.length && lane.state === 'working') lane.text += ` · ${line.length} ακόμα στη σειρά`;
    lane.left = todo ? `μένουν ${nf(todo)}` : '';
    lane.areas = areas.map((x) => ({ id: x.id, label: x.label, left: x.left, total: x.total, pct: x.pct }));
    lanes.push(Object.assign({ id: 'ai', title: 'AI' }, lane));
  }
  // ---- internet research ----
  {
    const w = left.web || {};
    const js = run.filter((j) => j.type === 'codes.web' || j.type === 'codes.one').concat((o.program || []).filter((j) => j.type === 'codes'));
    const queued = live.filter((j) => !j.running && (j.type === 'codes.web' || j.type === 'codes.one')).length;
    const d = js.reduce((a, j) => a + (Number(j.done) || 0), 0), tt = js.reduce((a, j) => a + (Number(j.total) || 0), 0);
    let lane;
    // (2/12 «δεν έχει μια συνέχεια — μια μπαίνει μια βγαίνει») the research is ONE continuous work: the groups that come
    // and go are counted together — today's products, now, in line — and a gap of a few seconds between two groups (the
    // next one goes in at once) is not «finished»
    const inLine = live.filter((j) => j.type === 'codes.web' || j.type === 'codes.one').reduce((a, j) => a + (Number(j.total) || 0) - (Number(j.done) || 0), 0);
    const today = Number(w.today) || 0;
    const mine = (o.program || []).some((j) => j.type === 'codes');
    // (9/12 «λέει 2985/2999 — θέλω ένα ρεαλιστικό νούμερο, να ξέρω πόσο μένει περίπου») the bar: what is left, rounded,
    //  and when it ends (lib/eta.js: everything due + what comes meanwhile, at the measured pace) — not «today / today +
    //  the few groups already in line», whose total grew with every group that went in
    const fc = w.fc || null;
    if (P && !mine) lane = { state: 'paused', text: PAUSED_TEXT + (queued || js.length ? ` (${js.length + queued === 1 ? '1 ομάδα περιμένει' : nf(js.length + queued) + ' ομάδες περιμένουν'} στη σειρά)` : '') };
    else if (js.length || queued) {
      const tot = fc ? today + fc.total : today + Math.max(0, inLine);
      // (9/12) after the first pass: rounds again on what still misses something — said so, with what they brought
      const head = w.phase === 'again' ? `ξαναψάχνει όσα έχουν κενά · σήμερα ${nf(today)}${w.newToday != null ? ` (${nf(w.newToday)} βρήκαν κάτι νέο)` : ''}` : `σήμερα ${nf(today)} προϊόντα`;
      lane = { state: 'working', text: `${head} · τώρα ${js.length === 1 ? '1 ομάδα' : js.length + ' ομάδες'}${tt ? ` (${frac(d, tt)})` : ''}${queued ? ` · ${queued === 1 ? '1 ομάδα' : queued + ' ομάδες'} στη σειρά` : ''}`, done: today, total: tot || tt };
      busy.web = { done: d, total: tt, text: tt ? `Τρέχει ${frac(d, tt)}` : 'Τρέχει…' };
    } else if (w.waiting && w.why) lane = { state: 'waiting', text: w.why };
    else if (w.waiting) lane = { state: 'waiting', text: queued ? `${queued} ομάδες στη σειρά: ξεκινούν μόλις ελευθερωθεί εργάτης` : 'Μπαίνουν στη σειρά σε λίγο (κάθε λεπτό).' };
    else lane = { state: 'idle', text: 'Κανένα προϊόν δεν περιμένει έρευνα τώρα.' };
    lane.left = [fc ? fc.text : w.waiting ? `μένουν ${nf(w.waiting)}` : '', !fc && w.perHour ? `${nf(w.perHour)}/ώρα` : '', w.total ? `κατανόηση: ${w.pct}% πλήρως (${nf(w.complete)} από ${nf(w.total)})` : ''].filter(Boolean).join(' · ');
    if (fc && (fc.left || fc.comes)) { lane.short = fc.short; lane.eta = { approx: fc.approx, hours: fc.hours, endsAt: fc.endsAt, keepsUp: fc.keepsUp, perHour: fc.perHour }; }
    lanes.push(Object.assign({ id: 'web', title: 'Έρευνα internet' }, lane));
  }
  // ---- price research (competitor catalogs) ----
  {
    const m = left.market || {};
    const js = run.filter((j) => j.type === 'market.shop');
    const pj = (o.program || []).filter((j) => j.type === 'market');
    let lane;
    if (P && !pj.length) lane = { state: 'paused', text: PAUSED_TEXT + (js.length ? ` (${js.length === 1 ? '1 κατάστημα γυρίζει' : js.length + ' καταστήματα γυρίζουν'} στη σειρά)` : '') };
    else if (js.length || pj.length) {
      const j = js[0] || pj[0];
      const shop = String(j.msg || j.label || '').split(':')[0].replace(/^Τιμές\s*/, '').trim();
      lane = { state: 'working', text: `${shortName(shop || 'κατάστημα', 28)}${j.total ? ' ' + frac(j.done, j.total) : ''}${js.length > 1 ? ` · +${js.length - 1} ακόμα` : ''}`, done: j.done, total: j.total };
      busy.market = { done: j.done, total: j.total, text: j.total ? `Τρέχει ${frac(j.done, j.total)}` : 'Τρέχει…' };
    } else {
      // (2/12 «σταματάει στον έλεγχο τιμών») a shop that blocks the reading is not «waiting» for ever: it rests (1 → 7 days)
      // and is said apart; the day's research is «done» when every shop that CAN be read was read
      const rest = (m.resting || []).length;
      const open = m.of != null ? Math.max(0, m.of - m.done - rest) : 0;
      const restTxt = rest ? ` · ${rest} ${rest === 1 ? 'κατάστημα μπλοκάρει' : 'καταστήματα μπλοκάρουν'} (ξανά αργότερα, μόνο του)` : '';
      if (m.today && !open) lane = { state: 'idle', text: `Η σημερινή έρευνα τιμών έγινε: ${nf(m.done)} από ${nf(m.of)} καταστήματα${restTxt}.` };
      else if (open) lane = { state: 'waiting', text: `${nf(open)} καταστήματα για σήμερα: ξεκινούν μόνα τους${restTxt}` };
      else if (rest) lane = { state: 'idle', text: `Τίποτα να διαβαστεί τώρα${restTxt}.` };
      else lane = { state: 'idle', text: 'Η σημερινή έρευνα τιμών έγινε.' };
    }
    lane.left = m.catalogs && m.catalogs.pagesLeft ? `κατάλογοι: μένουν ${nf(m.catalogs.pagesLeft)} σελίδες` : '';
    lanes.push(Object.assign({ id: 'market', title: 'Έρευνα τιμών' }, lane));
  }
  // ---- this program's own work (reading the two sites, files…) — only while something runs ----
  for (const j of o.program || []) {
    if (['market', 'codes', 'ai-vision', 'learn-ai'].includes(j.type)) continue;
    const id = j.type === 'sync' ? 'sync' : 'job-' + j.type;
    busy[id] = { done: j.done, total: j.total, text: j.total ? `Τρέχει ${frac(j.done, j.total)}` : 'Τρέχει…' };
    lanes.push({ id, title: shortName(j.label || 'Εργασία', 40), state: 'working', text: shortName(j.msg || '', 80) || (j.total ? frac(j.done, j.total) : 'σε εξέλιξη'), done: j.done, total: j.total, left: '' });
  }
  for (const l of lanes) l.word = WORDS[l.state];

  // ---- the computer(s) ----
  const ws = o.workers || [];
  const on = ws.filter((w) => w.online);
  const working = on.filter((w) => w.active && ((w.jobs || 0) > 0 || w.aiBusy));
  const nJobs = run.filter((j) => j.worker && j.worker !== 'cloud' && j.worker !== 'πρόγραμμα').length;
  let pc;
  if (o.paused && o.paused.closing) pc = { state: 'off', text: 'Το πρόγραμμα κλείνει…' };
  else if (P) pc = { state: 'paused', text: `Σε παύση${P.by ? ' (' + P.by + ')' : ''}: οι υπολογιστές ξεκουράζονται — καμία έρευνα και κανένα AI μόνο του. Ό,τι πατάς εσύ γίνεται κανονικά.` };
  else if (!ws.length) pc = { state: 'none', text: 'Κανένας υπολογιστής συνδεδεμένος: δουλεύει μόνο το πρόγραμμα.' };
  else if (!on.length) pc = { state: 'off', text: `${ws.length === 1 ? ws[0].name : 'Οι υπολογιστές'}: κλειστός — καμία έρευνα / AI τώρα.` };
  else if (working.length || nJobs || o.aiCurrent) pc = { state: 'working', text: `${working.map((w) => w.name).join(', ') || on[0].name}: δουλεύει — ${nJobs ? (nJobs === 1 ? '1 εργασία' : nJobs + ' εργασίες') : ''}${o.aiCurrent ? `${nJobs ? ' + ' : ''}AI` : ''}`.replace(/— $/, '— σε εξέλιξη') };
  else if (!on.some((w) => w.active)) pc = { state: 'stopped', text: `${on[0].name}: ανοιχτός αλλά σταματημένος (Ρυθμίσεις → Υπολογιστές).` };
  else pc = { state: 'idle', text: `${on[0].name}: ανοιχτός, χωρίς δουλειά αυτή τη στιγμή.` };

  const anyWorking = lanes.some((l) => l.state === 'working');
  return { at: t, pc, lanes, busy, working: anyWorking, words: WORDS, paused: P ? { on: true, at: P.at || null, by: P.by || '' } : { on: false }, closing: !!(o.paused && o.paused.closing) };
}

module.exports = { build, WORDS };
