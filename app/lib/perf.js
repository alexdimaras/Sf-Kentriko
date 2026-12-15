'use strict';
// SF Κέντρο — how much of a helping computer the work may use: three profiles, chosen per computer in
// Ρυθμίσεις → Υπολογιστές (Ήπια · Κανονική · Ενίσχυση). Pure rules (no I/O): the worker asks them every 15″ with what
// it measures and follows the answer; the tests check them alone.
//
//   slots      — jobs at once (runners); the rest wait, nothing is lost
//   pages      — pages of a product read at once inside one job
//   domainGap  — the least time between two pages of the same shop, for the whole computer (all its runners)
//   The pace of the search engines is NEVER made faster by a profile: one search at a time per engine, its own
//   pause after a refusal — the profile only says how many products are worked on, not how fast the engines are asked.
//
// Memory: the room of Ollama's model is kept free (qwen2.5:7b ≈ 5 GB) when the computer has the AI; when the memory in
// use goes over the profile's line the computer goes one profile down by itself (and back when it is free again).

const PROFILES = {
  gentle: { label: 'Ήπια', share: 0.25, maxSlots: 2, pages: 1, domainGap: 3000, ramHigh: 70 },
  normal: { label: 'Κανονική', share: 0.5, maxSlots: 6, pages: 2, domainGap: 1500, ramHigh: 80 },
  // (11/12) «Ενίσχυση»: not tied to the cores — the memory decides (the work waits for the internet), up to 48
  boost: { label: 'Ενίσχυση', share: 0, maxSlots: 48, pages: 3, domainGap: 1000, ramHigh: 88 },
};
const ORDER = ['gentle', 'normal', 'boost'];
const RUNNER_MB = 450;       // what one runner may take at most (measured: 150–350 MB while reading pages)
const OLLAMA_MB = 5500;      // the room of a 7B model in memory (q4 ≈ 4,7 GB + its context)
const SYSTEM_MB = 2500;      // what Windows and the person's own programs keep

function profileOf(name) { return PROFILES[name] ? name : 'normal'; }

/**
 * m: { profile, cpus, ramTotalMB, ramUsedPct, cpuPct, ollama (has a model), aiBusy (a question is being answered) }
 * → { profile, used (after a step down), label, slots, pages, domainGap, reason, down }
 */
function policy(m) {
  const want = profileOf(m && m.profile);
  let used = want;
  const why = [];
  const ram = Number(m && m.ramUsedPct) || 0;
  const targeted = !!(m && ((Number.isFinite(Number(m.running)) && Number(m.running) > 0) || Number(m.freeMB) > 0));
  // (15/12 owner, after D-15b «κολλάει τέζα … ούτε να μην ανοίγει ούτε να σέρνεται») the brake is back, but by what is
  //  FREE on this computer: his PC keeps ~10,5 GB of 16 for Windows / browser / other programs (72% with no runner), so a
  //  count from the total (16 GB − 2,5) let 17 runners + an AI model swap and freeze. With freeMB known: runners only
  //  while a reserve stays free (12%, ≥1,2 GB), over 90% only enough of them stop to get back to ~85%, never under 2.
  //  No brake at all: SFK_RAM_BRAKE=0 (or m.ramBrake false).
  const brake = m && m.ramBrake !== undefined ? !!m.ramBrake : process.env.SFK_RAM_BRAKE !== '0';
  // too much memory in use: one step down — and one more when it is very full. (14/12) With the runners known, the
  //  profile stays: over its line no runner is added (govern) and the idle ones end at once; only over 90% just enough
  //  of them stop (below) — the step down («Ενίσχυση» 30 → «Κανονική» 4) was the «όλα πάρα πολύ αργά» at 88%
  if (brake && !targeted && ram >= PROFILES[used].ramHigh && used !== 'gentle') { used = ORDER[ORDER.indexOf(used) - 1]; why.push(`μνήμη ${ram}% ≥ ${PROFILES[want].ramHigh}%`); }
  // (14/12 owner «η μνήμη πάει 95% και όλα γίνονται πάρα πολύ αργά») with the computer's runners known (m.running), a very
  //  full memory no longer throws it down to «Ήπια» / ONE job (48 → 1: the work crawled): only as many runners as hold
  //  the memory above 88% stop (below); without that number (older callers) the old rule
  if (brake && !targeted && ram >= 92 && used !== 'gentle') { used = 'gentle'; why.push('μνήμη σχεδόν γεμάτη'); }
  // the processor busy with the person's own work (not ours): one step down
  if ((Number(m && m.cpuPct) || 0) >= 90 && used !== 'gentle') { used = ORDER[ORDER.indexOf(used) - 1]; why.push(`επεξεργαστής ${m.cpuPct}%`); }
  // (29/11 the owner: «στο τέρμα όταν δεν κάνω κάτι στο PC και τη νύχτα») someone works on it now: «Ενίσχυση» waits —
  // «Κανονική» until the keyboard / mouse rest 2 minutes or it is night (the pace of the engines is the same: little is lost)
  if (m && m.active && used === 'boost') { used = 'normal'; why.push('δουλεύεις στο PC (ενίσχυση ξανά όταν σταματήσεις ή τη νύχτα)'); }
  const P = PROFILES[used];
  const cpus = Math.max(1, Number(m && m.cpus) || 1);
  let slots = Math.max(1, Math.min(P.maxSlots, P.share ? Math.round(cpus * P.share) : P.maxSlots));
  // memory: what is left after the system and (when it has the AI) Ollama's model, one runner per RUNNER_MB
  const total = Number(m && m.ramTotalMB) || 0;
  if (total) {
    const room = total - SYSTEM_MB - (m && m.ollama ? OLLAMA_MB : 0);
    const byRam = Math.max(1, Math.floor(room / RUNNER_MB));
    if (byRam < slots) { slots = byRam; why.push(`μνήμη ${Math.round(total / 1024)} GB${m && m.ollama ? ' (με χώρο για το μοντέλο του Ollama)' : ''}`); }
  }
  // the very full memory: just enough runners stop to bring it under 88% (each gives back what it measured it takes)
  // what is free now: as many runners as fit and still leave the reserve free (the ones working count as theirs)
  const free = Number(m && m.freeMB);
  if (brake && total && Number.isFinite(free) && free > 0) {
    const running = Math.max(0, Number(m.running) || 0), per = Math.max(120, Number(m.runnerMB) || 300);
    const reserve = Math.max(1200, Math.round(total * 0.12));
    const fit = Math.max(2, Math.floor((free + running * per - reserve) / per));
    if (fit < slots) { slots = fit; why.push(`ελεύθερη μνήμη ${(free / 1024).toFixed(1).replace('.', ',')} GB: ${fit} εργάτες χωρούν (μένει ${(reserve / 1024).toFixed(1).replace('.', ',')} GB ελεύθερο για τα Windows)`); }
  }
  if (brake && targeted && ram >= 90 && total) {
    const running = Number(m.running), per = Math.max(120, Number(m.runnerMB) || 250);
    const cut = Math.ceil(((ram - 85) / 100) * total / per);
    const keep = Math.max(2, Math.min(slots, running - cut));
    if (keep < slots) { slots = keep; why.push(`μνήμη ${ram}%: ${cut} ${cut === 1 ? 'εργάτης' : 'εργάτες'} λιγότεροι (~${per} MB ο καθένας) ώσπου να πέσει στο ~85% — όχι μία εργασία`); }
  } else if (brake && !targeted && ram >= 95) { slots = 1; why.push('μνήμη ≥ 95%: μία εργασία'); }
  return { profile: want, used, label: P.label, slots, pages: P.pages, domainGap: P.domainGap, down: used !== want, reason: why.join(' · ') };
}

/**
 * (7/12, docs/BENCHMARK-RESEARCH.md) How many runners are USEFUL now — inside what the profile allows. The research is
 * limited by the search engines' pace (one permit per engine per ~1,2–8″ for the whole computer), not by the processor.
 * An engine works at its full pace only while somebody stands in its line; a runner fewer is free only when EVERY busy
 * engine had at least 2 runners waiting almost all the time (after one fewer, still ≥1 in every line). (The first version
 * looked at the share of waiting runners alone: in the benchmark 76% «waiting» still meant ~1,5 per engine — it went
 * 4 → 2 and the research became ~12% slower. Measured, not assumed.)
 * Every 5″ the supervisor gives [time, waiting, working, {engine: runners in its line}]; over 2 minutes:
 *   every busy engine (someone in line in ≥ half the samples) with ≥ 2 waiting in ≥ 90% of samples → one runner fewer
 *     (never below half the profile's number, never below 2)
 *   ≤ 45% of the working runners waiting, or a busy engine with nobody in line in ≥ 25% of samples while all runners
 *     work → one more (up to the profile's number)
 * The engines' pace itself never changes here. state = { cap, samples } (kept by the caller).
 * → the new cap, with { why } when it moved.
 */
const GOV_WINDOW_MS = 120000, GOV_DEEP = 0.9, GOV_EMPTY = 0.25, GOV_LOW = 45;
function govern(state, slots, nowMs) {
  const t = nowMs || Date.now();
  const st = state;
  st.samples = (st.samples || []).filter((x) => t - x[0] <= GOV_WINDOW_MS);
  // (11/12) a start of at most 12 (the old number) and up from there only when the engines have room: 48 processes
  //  are never started at once just because the memory would hold them
  const START = 12;
  if (!Number.isFinite(st.cap)) st.cap = Math.min(slots, START);
  if (st.cap > slots) st.cap = slots;
  const floor = Math.min(slots, Math.max(2, Math.ceil(Math.min(slots, START) / 2)));
  if (st.cap < floor) st.cap = floor;
  if (t - (st.movedAt || 0) < GOV_WINDOW_MS) return { cap: st.cap };
  const used = st.samples.filter((x) => x[2] > 0);
  if (used.length < 18) return { cap: st.cap }; // (too little seen: no change)
  st.share = Math.round((used.reduce((a, x) => a + Math.min(1, x[1] / x[2]), 0) / used.length) * 100);
  const keys = [...new Set(used.flatMap((x) => Object.keys(x[3] || {})))];
  const busy = keys.filter((k) => used.filter((x) => ((x[3] || {})[k] || 0) > 0).length >= used.length / 2);
  const deep = busy.length > 0 && busy.every((k) => used.filter((x) => ((x[3] || {})[k] || 0) >= 2).length >= used.length * GOV_DEEP);
  const empty = st.share <= GOV_LOW || busy.some((k) => used.filter((x) => !((x[3] || {})[k] > 0) && x[2] >= st.cap).length >= used.length * GOV_EMPTY);
  if (deep && st.cap > floor) { st.cap--; st.movedAt = t; st.samples = []; return { cap: st.cap, why: `σε κάθε μηχανή αναζήτησης περιμένουν πάντα ≥2 εργάτες (${busy.join(', ')}): ένας λιγότερος (ίδια ταχύτητα, λιγότερη μνήμη)` }; }
  // (11/12) up faster than down (additive increase by a quarter, one at a time down): room in the engines is filled
  //  within minutes, not one runner every 2 minutes
  // (14/12) more runners only while the memory has room for them (5 points under the profile's line): a new runner on a
  //  full memory only made Windows swap, and everything slower
  const roomy = !(process.env.SFK_RAM_BRAKE !== '0' && Number(st.ramPct) > 0 && Number(st.ramHigh) > 0 && st.ramPct >= st.ramHigh - 5);
  if (empty && st.cap < slots && !roomy) return { cap: st.cap };
  if (empty && st.cap < slots) { const add = Math.max(1, Math.round(st.cap / 4)); st.cap = Math.min(slots, st.cap + add); st.movedAt = t; st.samples = []; return { cap: st.cap, why: `οι μηχανές αναζήτησης έχουν περιθώριο (αναμονή ${st.share}%): ${add === 1 ? 'ένας εργάτης' : add + ' εργάτες'} ακόμα` }; }
  return { cap: st.cap };
}

module.exports = { PROFILES, ORDER, policy, profileOf, RUNNER_MB, OLLAMA_MB, govern };
