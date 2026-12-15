'use strict';
// SF Κέντρο — ΗΜΕΡΟΛΟΓΙΟ (14/12 owner: «να καταγράφει κάθε μέρα τι κάνει»).
//
// One page per day (Athens time): how much of each work the program did (products researched on the internet, shops'
// prices, AI answers, brands cross-checked, your decisions, …) and a short line for every work that started / ended,
// with its result. Only counts and short texts — never product data, never secrets. Kept 120 days, ≤400 lines a day.
// Written with a delay (one write within ~5″, whatever the number of events) and flushed at the close.
const store = require('./store');

const KEY = 'journal';
const KEEP_DAYS = 120;
const MAX_LINES = 400;

// what each counter means, in the words of the screen (the order is the order shown)
const LABELS = [
  ['research.products', 'Προϊόντα που ερευνήθηκαν στο internet'],
  ['research.one', 'Έρευνες προϊόντος που ζήτησες'],
  ['research.failed', 'Έρευνες internet που απέτυχαν (ξαναγίνονται)'],
  ['prices.shops', 'Καταστήματα που διαβάστηκαν για τιμές'],
  ['prices.failed', 'Καταστήματα τιμών που δεν διαβάστηκαν'],
  ['brands.checked', 'Μάρκες που διασταυρώθηκαν στο internet'],
  ['ai.answers', 'Απαντήσεις του AI (έρευνα)'],
  ['ai.photos', 'Φωτογραφίες που κοίταξε το AI'],
  ['ai.review', 'Εγκεκριμένοι τίτλοι που έλεγξε το AI'],
  ['ai.matches', 'Αντιστοιχίες τιμών που έλεγξε το AI'],
  ['decisions.approved', 'Εγκρίσεις σου'],
  ['decisions.rejected', 'Απορρίψεις σου'],
  ['decisions.other', 'Άλλες αποφάσεις σου (αλλαγές με το χέρι, αναιρέσεις)'],
  ['jobs.done', 'Εργασίες που τελείωσαν'],
  ['jobs.error', 'Εργασίες με σφάλμα'],
  ['jobs.stopped', 'Εργασίες που σταμάτησαν'],
  ['program.start', 'Ανοίγματα του προγράμματος'],
  ['program.close', 'Κλεισίματα του προγράμματος'],
];
const LABEL = new Map(LABELS);

const fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit' });
/** The day (Athens) of a moment: 'YYYY-MM-DD'. */
function dayOf(t) { return fmtDay.format(t == null ? new Date() : new Date(t)); }

function data() { const d = store.read(KEY, null); return d && d.days ? d : { days: {} }; }
function trim(d) {
  const keys = Object.keys(d.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete d.days[k];
}
function save(fn) {
  store.updateSoon(KEY, { days: {} }, (d) => {
    d.days = d.days || {};
    const k = dayOf();
    const day = d.days[k] = d.days[k] || { counts: {}, lines: [] };
    day.counts = day.counts || {}; day.lines = day.lines || [];
    fn(day);
    if (day.lines.length > MAX_LINES) day.lines.splice(0, day.lines.length - MAX_LINES);
    trim(d);
    return d;
  }, 5000);
}

/** Count something done today. */
function count(key, n) { const v = Number(n == null ? 1 : n) || 0; if (!key || !v) return; save((day) => { day.counts[key] = (day.counts[key] || 0) + v; }); }
/** A line in today's page (kind: research / prices / brands / ai / decisions / jobs / program), and its counter if given. */
function line(kind, text, o) {
  o = o || {};
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) return;
  save((day) => {
    day.lines.push({ at: new Date().toISOString(), k: String(kind || 'other').slice(0, 20), t, lvl: o.lvl || '' });
    if (o.count) day.counts[o.count] = (day.counts[o.count] || 0) + (Number(o.n) || 1);
  });
}

/** A job of the program ended (lib/jobs.js): one line with its result, and the counter of its end. */
function job(v) {
  if (!v || !v.label) return;
  const st = v.status === 'done' ? 'done' : v.status === 'error' ? 'error' : v.status === 'cancelled' ? 'stopped' : '';
  if (!st) return;
  const mins = v.startedAt && v.endedAt ? Math.round((v.endedAt - v.startedAt) / 60000) : 0;
  const num = Number(v.total) > 0 ? ` · ${v.done || 0}/${v.total}` : '';
  const word = st === 'done' ? 'τελείωσε' : st === 'error' ? 'σφάλμα: ' + String(v.error || '').slice(0, 120) : 'σταμάτησε';
  line('jobs', `${v.label}: ${word}${num}${mins ? ` · ${mins}′` : ''}${v.auto ? ' (μόνο του)' : ''}`, { count: 'jobs.' + st, lvl: st === 'error' ? 'warn' : '' });
}

/** A job of the queue ended (lib/coord.js finish): counted, never a line each (thousands a day). */
function queue(j, status) {
  if (!j) return;
  const items = j.payload && Array.isArray(j.payload.items) ? j.payload.items.length : 0;
  const ok = status === 'completed';
  if (j.type === 'codes.web') count(ok ? 'research.products' : status === 'failed' ? 'research.failed' : '', ok ? Math.max(1, items) : 1);
  else if (j.type === 'codes.one') count(ok ? 'research.one' : status === 'failed' ? 'research.failed' : '', 1);
  else if (j.type === 'market.shop') count(ok ? 'prices.shops' : status === 'failed' ? 'prices.failed' : '', 1);
  else if (j.type === 'ai.call' && ok) count('ai.answers', 1);
}

/** Decisions written in the history (lib/decisionlog.js): counted by kind. */
function decisions(rows) {
  const c = {};
  for (const r of rows || []) { const k = r.status === 'approved' ? 'decisions.approved' : r.status === 'rejected' ? 'decisions.rejected' : 'decisions.other'; c[k] = (c[k] || 0) + 1; }
  if (Object.keys(c).length) save((day) => { for (const [k, n] of Object.entries(c)) day.counts[k] = (day.counts[k] || 0) + n; });
}

function countsView(counts) {
  const out = [];
  for (const [k, label] of LABELS) if (counts && counts[k]) out.push({ key: k, label, n: counts[k] });
  for (const [k, n] of Object.entries(counts || {})) if (!LABEL.has(k) && n) out.push({ key: k, label: k, n });
  return out;
}
/** One day for the screen: { day, counts:[{key,label,n}], lines (newest first), days:[{day, total}] }. */
function view(day) {
  const d = data();
  const k = day && d.days[day] ? day : dayOf();
  const x = d.days[k] || { counts: {}, lines: [] };
  const days = Object.keys(d.days).sort().reverse().map((dd) => ({ day: dd, total: Object.values(d.days[dd].counts || {}).reduce((a, n) => a + n, 0), lines: (d.days[dd].lines || []).length }));
  return { day: k, today: dayOf(), counts: countsView(x.counts), lines: (x.lines || []).slice().reverse(), days };
}

module.exports = { KEY, LABELS, dayOf, count, line, job, queue, decisions, view };
