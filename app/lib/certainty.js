'use strict';
// SF Κέντρο — ΜΙΑ ΚΛΙΜΑΚΑ ΒΕΒΑΙΟΤΗΤΑΣ για κάθε πρόταση και κάθε εύρημα (master prompt 1/12 §4: «Μην παρουσιάζεις μια
// πιθανή αντιστοίχιση ως επιβεβαιωμένο προϊόν· να ξεχωρίζει Confirmed / High / Medium / Low / Conflicting / Insufficient»).
//
//   confirmed     Επιβεβαιωμένο       — κανόνας του καταστήματος, το άλλο μας site, ο προμηθευτής, ή ο άνθρωπος
//   high          Υψηλή βεβαιότητα     — ≥2 ανεξάρτητα καταστήματα συμφωνούν, χωρίς αμφιβολία από AI / ιστορικό
//   medium        Μέτρια               — μία ανεξάρτητη πηγή, ή κάτι που την κατέβασε (βαθμονόμηση, ιστορικό καταστήματος)
//   low           Χαμηλή               — κάτω από 70%: μόνο ένδειξη
//   conflicting   Αντιφατικά στοιχεία — οι πηγές διαφωνούν / αντίθετα με παλιότερη απόφαση / το AI διαφωνεί
//   insufficient  Ανεπαρκή στοιχεία   — καμία ανεξάρτητη πηγή (μόνο το δικό μας site ή τίποτα)
// Η «Σιγουριά %» μένει όπως είναι (confidenceOf + βαθμονόμηση)· η κλίμακα λέει ΤΙ ΕΙΔΟΥΣ βεβαιότητα είναι.
// Το AI μόνο του δεν δίνει ποτέ «Επιβεβαιωμένο» ή «Υψηλή»· μια αντίφαση δεν κρύβεται πίσω από ένα ποσοστό.

const ORDER = ['confirmed', 'high', 'medium', 'low', 'conflicting', 'insufficient'];
const LABEL = { confirmed: 'Επιβεβαιωμένο', high: 'Υψηλή βεβαιότητα', medium: 'Μέτρια βεβαιότητα', low: 'Χαμηλή βεβαιότητα', conflicting: 'Αντιφατικά στοιχεία', insufficient: 'Ανεπαρκή στοιχεία' };
const MEANS = {
  confirmed: 'Κανόνας του καταστήματος, το άλλο μας site, ο προμηθευτής ή εσύ.',
  high: '≥2 ανεξάρτητα καταστήματα λένε το ίδιο, χωρίς αμφιβολία.',
  medium: 'Μία ανεξάρτητη πηγή, ή κάτι κατέβασε τη βεβαιότητα — θέλει ματιά.',
  low: 'Μόνο ένδειξη (κάτω από 70%) — έλεγξέ το πριν το εγκρίνεις.',
  conflicting: 'Οι πηγές διαφωνούν μεταξύ τους, με παλιότερη απόφασή σου ή με το AI — δες γιατί.',
  insufficient: 'Καμία ανεξάρτητη πηγή ακόμα — χρειάζεται έρευνα.',
};
const STRONG = new Set(['rule', 'mirror', 'twin', 'manual', 'person']);

/** A proposal of Διορθώσεις (after independence, calibration and the shops' record) → one of ORDER. */
function ofFix(c) {
  if (!c) return 'insufficient';
  // a contradiction first: never hidden behind a percentage
  if ((c.prior && c.prior.status && c.prior.status !== 'rejected') || c.review || c.aiDoubt || c.descClash) return 'conflicting';
  const kinds = [c.source && c.source.kind].concat((c.sources || []).map((x) => x && x.kind)).filter(Boolean);
  const conf = Number(c.confidence) || 0;
  // (1/12 review: a 55% category suggestion of a rule showed «Επιβεβαιωμένο») a rule / our other site / the supplier / a
  // person confirm only what they state as sure — a rule that only SUGGESTS falls to medium / low like any other source
  if ((kinds.some((k) => STRONG.has(k)) || kinds.includes('supplier')) && c.level === 'high' && (!conf || conf >= 90) && !c.refused && !c.rejectedElsewhere) return 'confirmed';
  if (!kinds.length && !c.source) return 'insufficient';
  if (c.indep === 0) return 'insufficient';
  if (conf && conf < 70) return 'low';
  if (c.level === 'high' && !c.weakProof) return 'high';
  return 'medium';
}
/** A cross-check of the research (lib/evidence.js crossCheck level) → one of ORDER. */
function ofCheck(level, oursAgrees, ours) {
  // (our value empty: «ours does not agree» means nothing — 1/12 review)
  if (level === 'conflict' || (oursAgrees === false && ours != null && String(ours).trim() !== '')) return 'conflicting';
  if (level === 'strong' || level === 'extensive') return 'high'; // (shops only: «Επιβεβαιωμένο» needs a person / the supplier)
  if (level === 'single') return 'low';
  return 'insufficient'; // none · site (only our own site)
}
function view(level) { return { level, label: LABEL[level] || level, means: MEANS[level] || '' }; }

module.exports = { ORDER, LABEL, MEANS, ofFix, ofCheck, view };
