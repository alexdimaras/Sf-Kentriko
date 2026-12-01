'use strict';
// SF Κέντρο — how reliable each source is, PER FIELD (28/11, SOURCE_EVALUATION.md Ε1). A shop can be excellent for
// photos and bad for codes: said apart. Nothing new is collected — only what is already kept:
//   · the decisions of Διορθώσεις (`fixes` decisions: src = the source's site, fd = the field, approved / edited / rejected)
//   · the checks of «Ακρίβεια» (match-checks: is it the same product? per shop)
//   · the checks of photos (photo-checks: the right photo? per shop)
// Each field: a Wilson lower bound with its count — never «100%» from 3 checks. Categories:
//   reliable (lower bound ≥90%) · limited (75–90%) · unreliable (<75%) · unconfirmed (<10 checked) · do-not-use (the person said «no»)
const store = require('./store');

const MIN = 10;
const FIELDS = { match: 'Ίδιο προϊόν', photo: 'Φωτογραφίες', sku: 'Κωδικός', varsku: 'Κωδικοί παραλλαγών', gtin: 'EAN', brand: 'Μάρκα', images: 'Φωτογραφίες (προτάσεις)', desc: 'Περιγραφή', short: 'Σύντομη περιγραφή', price: 'Τιμή', name: 'Τίτλος', cats: 'Κατηγορία' };
const LEVEL = { reliable: 'Αξιόπιστη', partial: 'Αξιόπιστη για συγκεκριμένα πεδία', limited: 'Περιορισμένη', unreliable: 'Αναξιόπιστη', unconfirmed: 'Ανεπιβεβαίωτη', blocked: 'Μη χρήση' };
const hostOf = (s) => String(s || '').toLowerCase().replace(/^www\./, '').replace(/[:/].*$/, '');

function levelOf(yes, n) {
  if (n < MIN) return { level: 'unconfirmed' };
  const w = require('./accuracy').wilson(yes, n);
  return Object.assign({ level: w.low >= 90 ? 'reliable' : w.low >= 75 ? 'limited' : 'unreliable' }, w);
}

/** → { sources: [{ host, level, label, fields: { field: { yes, n, p, low, level } }, good: [labels], bad: [labels] }], min } */
function view() {
  const by = new Map();
  const cell = (host, f) => {
    const h = hostOf(host);
    if (!h) return null;
    const s = by.get(h) || by.set(h, { host: h, fields: {} }).get(h);
    return s.fields[f] || (s.fields[f] = { yes: 0, n: 0 });
  };
  // the decisions of Διορθώσεις: approved / changed by hand / rejected, per source and field
  for (const d of Object.values(store.read('fixes', null) || {})) {
    if (!d || !d.src || !d.fd || !['approved', 'rejected', 'exported'].includes(d.status)) continue;
    const c = cell(d.src, d.fd);
    if (!c) continue;
    c.n++;
    if (d.status !== 'rejected' && d.edited === undefined) c.yes++; // (changed by hand = the source was not right as it was)
    // (why it was refused, when the person said: wrong colour / product / variant / source — 29/11 master §11)
    if (d.status === 'rejected' && d.why) { c.why = c.why || {}; c.why[d.why] = (c.why[d.why] || 0) + 1; }
  }
  // «is it the same product?» checked by a person
  for (const x of Object.values((store.read('match-checks', null) || {}).items || {})) {
    if (!x || !x.host || x.verdict === 'unsure') continue;
    const c = cell(x.host, 'match'); if (!c) continue;
    c.n++; if (x.verdict === 'yes') c.yes++;
  }
  // the right photo?
  for (const x of Object.values((store.read('photo-checks', null) || {}).items || {})) {
    // (1/12 audit: a rejected photo SET counted once as «images» above and again once per photo here — every shop's
    // photos went toward «unreliable») only a person's look at ONE photo counts here
    if (!x || !x.host || x.verdict === 'unsure' || x.fromFixes) continue;
    const c = cell(x.host, 'photo'); if (!c) continue;
    c.n++; if (x.verdict === 'yes') c.yes++;
  }
  const refused = new Set(((store.read('web-shop-decisions', null) || {}).rejected || []).map(hostOf));
  const sources = [];
  for (const s of by.values()) {
    for (const [f, c] of Object.entries(s.fields)) Object.assign(c, levelOf(c.yes, c.n), { label: FIELDS[f] || f });
    const fs = Object.values(s.fields);
    const good = fs.filter((c) => c.level === 'reliable').map((c) => c.label), bad = fs.filter((c) => c.level === 'unreliable').map((c) => c.label);
    const measured = fs.filter((c) => c.level !== 'unconfirmed');
    const level = refused.has(s.host) ? 'blocked'
      : !measured.length ? 'unconfirmed'
        : measured.every((c) => c.level === 'reliable') ? 'reliable'
          : good.length ? 'partial'
            : bad.length && !good.length && measured.every((c) => c.level === 'unreliable') ? 'unreliable' : 'limited';
    sources.push(Object.assign(s, { level, label: LEVEL[level], good, bad, n: fs.reduce((a, c) => a + c.n, 0) }));
  }
  const ORDER = { blocked: 0, unreliable: 1, limited: 2, partial: 3, reliable: 4, unconfirmed: 5 };
  sources.sort((a, b) => ORDER[a.level] - ORDER[b.level] || b.n - a.n);
  return { sources, min: MIN, fields: FIELDS, levels: LEVEL };
}

/** One source's level for one field (for the certainty of a proposal: only ever downwards). */
function forField(host, field) {
  const s = view().sources.find((x) => x.host === hostOf(host));
  return s && s.fields[field] ? s.fields[field] : null;
}

module.exports = { view, forField, levelOf, MIN, FIELDS, LEVEL };
