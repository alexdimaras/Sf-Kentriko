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
// Καθαρές συναρτήσεις: τα τεστ δίνουν τα δικά τους νούμερα.

const nf = (n) => (Number(n) || 0).toLocaleString('el-GR');

/** A round number that says «about»: 3.775 → 3.800 · 437 → 440 · 38 → 38 (small numbers exactly). */
function about(n) {
  n = Math.max(0, Math.round(Number(n) || 0));
  const step = n < 50 ? 1 : n < 500 ? 10 : n < 5000 ? 50 : 100;
  return Math.round(n / step) * step;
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
 * in:  { now, left: due now + in the queue, arrivals: [ms when each of the next 24 h becomes due] (any order),
 *        perHour, running: the computers work now, why: why not (paused / closed) }
 * out: { left, comes, total, approx, perHour, hours, endsAt, keepsUp, never, arrivePerHour, short, text }
 *   total = left + what comes until it is caught up = the work until «nothing waits»
 */
function forecast(o) {
  const now = o.now || Date.now();
  const left = Math.max(0, Math.round(Number(o.left) || 0));
  const rate = Math.max(0, Number(o.perHour) || 0);
  const arr = (o.arrivals || []).map(Number).filter((t) => t > now && t <= now + 864e5).sort((a, b) => a - b);
  const arrivePerHour = Math.round(arr.length / 24);
  const out = { left, comes: 0, total: left, approx: about(left), perHour: rate, hours: null, endsAt: null, keepsUp: null, arrivePerHour };
  // nothing waits now: said so (never «μένουν ~0»), with what the next 24 hours bring
  if (!left) {
    out.short = 'τίποτα δεν περιμένει'; out.hours = 0; out.keepsUp = true;
    out.text = 'Τίποτα δεν περιμένει έρευνα τώρα.' + (arr.length ? ` Στις επόμενες 24 ώρες έρχεται η σειρά ~${nf(about(arr.length))} για ξαναέλεγχο (~${nf(Math.max(1, arrivePerHour))}/ώρα) — μπαίνουν μόνα τους.` : '');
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
      // past the 24 hours we know: the same flow of re-checks goes on (~arrivePerHour) — it ends only if it is faster
      const net = rate - arrivePerHour;
      if (t < 24 && r <= rate * (24 - t)) end = t + r / rate;
      else { const r24 = t < 24 ? r - rate * (24 - t) : r; end = net > 0 ? Math.max(24, t) + r24 / net : Infinity; more = isFinite(end) ? Math.round((end - Math.max(24, t)) * arrivePerHour) : 0; }
    }
    out.comes = comes + more;
    out.total = left + out.comes;
    // (the two parts and their sum say the same: ~3.800 + ~1.200 = ~5.000, never ~4.950)
    out.approx = out.comes ? about(left) + about(out.comes) : about(left);
    out.hours = isFinite(end) ? Math.round(end * 100) / 100 : null;
    out.endsAt = isFinite(end) ? now + end * 36e5 : null;
    out.never = !isFinite(end);
    // it keeps up when it is through everything (and what comes in the 24 hours) within a day
    out.keepsUp = isFinite(end) && end <= 24;
  }
  const running = o.running !== false;
  const comesTxt = out.comes ? ` (${nf(about(left))} περιμένουν τώρα + ~${nf(about(out.comes))} ξαναέλεγχοι που έρχεται η σειρά τους στο μεταξύ)` : '';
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
    out.text = `Μένουν ~${nf(out.approx)} προϊόντα${comesTxt}: τελειώνει σε ${duration(out.hours)} με ~${nf(rate)}/ώρα. Μετά ψάχνει μόνο ό,τι έρχεται η σειρά του (~${nf(arrivePerHour)}/ώρα).`;
  }
  return out;
}

module.exports = { about, duration, pace, forecast };
