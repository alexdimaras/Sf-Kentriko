'use strict';
// SF Κέντρο — «ΠΟΣΟ ΜΕΝΕΙ» στην έρευνα internet, ρεαλιστικά.
// (9/12 «λέει 2985/2999 — θα ήθελα ένα ρεαλιστικό νούμερο, να ξέρω πόσο μένει περίπου, να είναι πιο έξυπνα φτιαγμένο»)
//
// Το «2.985/2.999» ήταν «σήμερα / σήμερα + όσα είναι ΗΔΗ στη σειρά» — ο παρονομαστής μεγάλωνε μαζί με τον αριθμητή, γιατί
// η έρευνα μπαίνει στη σειρά σε μικρές ομάδες. Τώρα:
//   μένουν  = όσα περιμένουν ΤΩΡΑ (ήρθε η σειρά τους, όλα — όχι μόνο όσα μπήκαν στη σειρά) + όσα θα έρθουν μέχρι να
//             τελειώσουν αυτά (οι ξαναέλεγχοι των επόμενων ωρών: προϊόν που ερευνήθηκε πριν από 10 μέρες κ.λπ.)
//   ρυθμός  = ό,τι μέτρησε ο υπολογιστής τα τελευταία ≤10′ και ό,τι τελείωσε στην τελευταία ώρα (ο μέσος όρος τους)
//   τέλος   = πότε «προλαβαίνει» όλα: η πρώτη στιγμή που τα εναπομείναντα μηδενίζονται με αυτόν τον ρυθμό, μαζί με όσα
//             έρχονται στο μεταξύ — ή «δεν προλαβαίνει» αν έρχονται γρηγορότερα απ' όσα ψάχνει
// (10/12 «δεν δείχνει όλα τα υπόλοιπα — όσο περνάει η ώρα δείχνει κι άλλα· λέει τελειώνει 11:40 αλλά δεν ξέρω πόσα είναι
//  πραγματικά») «μένουν» = ΟΛΗ η δουλειά που κάνει ο υπολογιστής όσο δουλεύει (codefind.workPool): ό,τι ήρθε η ώρα του +
//  οι ξαναέλεγχοι των επόμενων 48 ωρών + όσα παίρνει νωρίτερα όταν είναι ελεύθερος. «Έρχονται» = πότε μπαίνει στη δουλειά
//  κάθε άλλο προϊόν, για 14 μέρες (horizonH). Ο αριθμός μόνο κατεβαίνει όσο δουλεύει· ό,τι έρχεται μετά λέγεται χωριστά.
// Καθαρές συναρτήσεις: τα τεστ δίνουν τα δικά τους νούμερα.

const nf = (n) => (Number(n) || 0).toLocaleString('el-GR');

/** A round number that says «about»: 3.775 → 3.800 · 437 → 440 · 38 → 38 (small numbers exactly). */
function stepOf(n) { return n < 50 ? 1 : n < 500 ? 10 : n < 5000 ? 50 : 100; }
function about(n, step) {
  n = Math.max(0, Math.round(Number(n) || 0));
  const s = step || stepOf(n);
  return Math.round(n / s) * s;
}

/** Hours in words: 0,2 → «~10′» · 1,4 → «~1½ ώρα» · 5,2 → «~5 ώρες» · 30 → «~1 μέρα» · 60 → «~2½ μέρες». */
function duration(h) {
  if (h == null || !isFinite(h)) return '';
  if (h < 1) return '~' + Math.max(5, Math.round((h * 60) / 5) * 5) + '′';
  const half = (x) => { const r = Math.round(x * 2) / 2; return Math.floor(r) + (r % 1 ? '½' : ''); };
  // (Greek: «1 ώρα», «1½ ώρα» = μιάμιση ώρα, «2 ώρες»)
  if (h < 10) { const t = half(h); return `~${t} ${t === '1' || t === '1½' ? 'ώρα' : 'ώρες'}`; }
  if (h < 22) return `~${Math.round(h)} ώρες`;
  const d = half(h / 24);
  return `~${d} ${d === '1' || d === '1½' ? 'μέρα' : 'μέρες'}`;
}

/**
 * The pace, products / hour: the computers' own measure (last ≤10′, `live`) and what really finished in the last hour
 * (`hour`; the last 3 hours ÷ 3 when the last hour was short of it — a pause, a restart). The average of what exists.
 */
function pace(o) {
  const live = Math.max(0, Number(o.live) || 0);
  const h1 = Math.max(0, Number(o.done1h) || 0), h3 = Math.max(0, Number(o.done3h) || 0);
  const hour = Math.max(h1, Math.round(h3 / 3));
  const parts = [live, hour >= 10 ? hour : 0].filter((x) => x > 0);
  return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : 0;
}

/**
 * in:  { now, left: the work now (all of it: due + re-checks it takes early + in the queue),
 *        arrivals: [ms when each other product enters the work] (any order), horizonH: how far `arrivals` reach (24),
 *        perHour, running: the computers work now, why: why not (paused / closed),
 *        parts: { due, early } — of `left`: its time has come / a re-check taken early (for the words only) }
 * out: { left, comes, total, approx, perHour, hours, endsAt, keepsUp, never, arrivePerHour, next: { at, n } | null,
 *        short, text }
 *   total = left + what comes until it is through = the work until «nothing waits»
 *   next  = after the end: when the next products come and how many in the 24 hours from then
 */
function forecast(o) {
  const now = o.now || Date.now();
  const H = Math.max(24, Number(o.horizonH) || 24);
  const left = Math.max(0, Math.round(Number(o.left) || 0));
  const rate = Math.max(0, Number(o.perHour) || 0);
  const arr = (o.arrivals || []).map(Number).filter((t) => t > now && t <= now + H * 36e5).sort((a, b) => a - b);
  const arrivePerHour = Math.round(arr.length / H);
  const out = { left, comes: 0, total: left, approx: about(left), perHour: rate, hours: null, endsAt: null, keepsUp: null, arrivePerHour, next: null };
  const nextAfter = (t) => { const a = arr.filter((x) => x > t); return a.length ? { at: a[0], n: a.filter((x) => x < a[0] + 864e5).length } : null; };
  const in24 = arr.filter((t) => t <= now + 864e5).length;
  // nothing waits now: said so (never «μένουν ~0»), with what comes next
  if (!left) {
    out.short = 'τίποτα δεν περιμένει'; out.hours = 0; out.keepsUp = true; out.next = nextAfter(now);
    out.text = 'Τίποτα δεν περιμένει έρευνα τώρα.' + (in24 ? ` Στις επόμενες 24 ώρες έρχεται η σειρά ~${nf(about(in24))} για ξαναέλεγχο — μπαίνουν μόνα τους.` : out.next ? ` Οι επόμενοι ξαναέλεγχοι (~${nf(about(out.next.n))}) έρχονται σε ${duration((out.next.at - now) / 36e5).replace('~', '')}.` : '');
    return out;
  }
  if (rate > 0) {
    // walk forward: between two arrivals the pile goes down at `rate`; each arrival adds one
    let r = left, t = 0, comes = 0, end = null;
    for (const a of arr) {
      const at = (a - now) / 36e5;
      if (r <= rate * (at - t)) { end = t + r / rate; break; }
      r -= rate * (at - t); t = at; r += 1; comes++;
    }
    let more = 0;
    if (end == null) {
      // past the hours we know: the same flow of re-checks goes on (~arrivePerHour) — it ends only if it is faster
      const net = rate - arrivePerHour;
      if (t < H && r <= rate * (H - t)) end = t + r / rate;
      else { const rH = t < H ? r - rate * (H - t) : r; end = net > 0 ? Math.max(H, t) + rH / net : Infinity; more = isFinite(end) ? Math.round((end - Math.max(H, t)) * arrivePerHour) : 0; }
    }
    out.comes = comes + more;
    out.total = left + out.comes;
    // (the two parts and their sum say the same: ~3.800 + ~1.200 = ~5.000, never ~4.950)
    out.approx = out.comes ? about(left) + about(out.comes) : about(left);
    out.hours = isFinite(end) ? Math.round(end * 100) / 100 : null;
    out.endsAt = isFinite(end) ? now + end * 36e5 : null;
    out.never = !isFinite(end);
    // it keeps up when it is through everything (and what comes in the meantime) within a day
    out.keepsUp = isFinite(end) && end <= 24;
    if (isFinite(end)) out.next = nextAfter(out.endsAt);
  }
  const running = o.running !== false;
  // of the work now: whose time has come / re-checks taken early (the computer is free) — and what comes in the meantime
  //  (rounded with the step of the whole, so that the two parts add up to it: ~3.750 + ~100 = ~3.850)
  const P = o.parts || null;
  const early = P ? Math.min(left, Math.max(0, Math.round(Number(P.early) || 0))) : 0;
  const earlyR = early ? about(early, stepOf(left)) : 0;
  out.parts = { onTime: about(left) - Math.min(about(left), earlyR), early: Math.min(about(left), earlyR) };
  const bits = [];
  if (earlyR && earlyR < about(left)) bits.push(`${nf(out.parts.onTime)} ήρθε η ώρα τους`, `${nf(out.parts.early)} ξαναέλεγχοι νωρίτερα, όσο ο υπολογιστής είναι ελεύθερος`);
  else if (earlyR) bits.push(`ξαναέλεγχοι νωρίτερα, όσο ο υπολογιστής είναι ελεύθερος`);
  else if (out.comes) bits.push(`${nf(about(left))} περιμένουν τώρα`);
  if (out.comes) bits.push(`~${nf(about(out.comes))} που έρχεται η σειρά τους στο μεταξύ`);
  const comesTxt = bits.length ? ` (${bits.join(' + ')})` : '';
  if (!running) {
    out.short = `μένουν ~${nf(out.approx)}`;
    out.text = `Μένουν ~${nf(out.approx)} προϊόντα${comesTxt}. ${o.paused ? 'Σε παύση: συνεχίζει με «Συνέχεια».' : (o.why || 'Οι υπολογιστές δεν ψάχνουν τώρα') + ' — συνεχίζει μόλις ξαναρχίσει ο υπολογιστής.'}`;
  } else if (!rate) {
    out.short = `μένουν ~${nf(out.approx)}`;
    out.text = `Μένουν ~${nf(out.approx)} προϊόντα${comesTxt}. Ο ρυθμός μετριέται ακόμα (λίγα λεπτά) — μετά λέει και πότε τελειώνει.`;
  } else if (out.never) {
    out.short = `μένουν ~${nf(out.approx)} · συνεχώς`;
    out.text = `Μένουν ~${nf(out.approx)} προϊόντα${comesTxt}. Ψάχνει ~${nf(rate)}/ώρα αλλά έρχονται ~${nf(arrivePerHour)}/ώρα για ξαναέλεγχο: με αυτόν τον ρυθμό δεν τελειώνει ποτέ, δουλεύει συνεχώς (ένας ακόμα υπολογιστής ή «Ενίσχυση» βοηθούν).`;
  } else if (!out.keepsUp) {
    out.short = `μένουν ~${nf(out.approx)} · ${duration(out.hours)}`;
    out.text = `Μένουν ~${nf(out.approx)} προϊόντα${comesTxt}: τελειώνει σε ${duration(out.hours)} με ~${nf(rate)}/ώρα (έρχονται και ~${nf(arrivePerHour)}/ώρα για ξαναέλεγχο, γι' αυτό παίρνει πάνω από μία μέρα).`;
  } else {
    out.short = `μένουν ~${nf(out.approx)} · ${duration(out.hours)}`;
    out.text = `Μένουν ~${nf(out.approx)} προϊόντα${comesTxt}: τελειώνει σε ${duration(out.hours)} με ~${nf(rate)}/ώρα.` + (out.next ? ` Μετά ψάχνει μόνο ό,τι έρχεται η σειρά του (επόμενοι ~${nf(about(out.next.n))}, ${duration((out.next.at - (out.endsAt || now)) / 36e5).replace('~', '')} αργότερα).` : ' Μετά ψάχνει μόνο ό,τι έρχεται η σειρά του.');
  }
  return out;
}

module.exports = { about, stepOf, duration, pace, forecast };
