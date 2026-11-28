'use strict';
// SF Κέντρο — the history of every decision, that cannot be changed silently (28/11, APPROVAL_WORKFLOW.md ΣΤ1–ΣΤ3).
//
// Every approval / rejection / undo / change by hand is ONE new line, never written over: what changed (field, before,
// after), where it came from (source, mechanism: rules · AI · a shop · a person), how sure, who, when. Each line carries
// the hash of the one before it (sha256): a line changed or removed afterwards breaks the chain, and Σύστημα says so.
// Kept a month per document (`decision-log-YYYY-MM`) — in the database like the rest; never trimmed.
// A product's history = its lines, newest first; «Επαναφορά» makes the old value a change of its own (with approval,
// through the CSV like every change — nothing is ever written to the sites).
const crypto = require('crypto');
const store = require('./store');

const HEAD = 'decision-log-head'; // { hash, month, n }
const monthKey = (d) => 'decision-log-' + (d || new Date()).toISOString().slice(0, 7);
const MECH = { rules: 'κανόνες', site: 'δεδομένα του site', supplier: 'αντιπρόσωπος', competitor: 'κατάστημα', web: 'internet', research: 'έρευνα', twin: 'το άλλο site', ai: 'AI', manual: 'άνθρωπος', computed: 'υπολογισμός' };

/** A value shown in a line (short) and, for the fields that can be written back, kept as it was (raw). */
function short(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'string') return v.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (Array.isArray(v)) return `${v.length} ${v.length === 1 ? 'στοιχείο' : 'στοιχεία'}`;
  if (typeof v === 'object') { if (v.path) return String(v.path).slice(0, 200); if (v.regular != null) return `${v.regular}${v.sale ? ' (προσφορά ' + v.sale + ')' : ''} €`; if (v.price != null) return `${v.price} €`; if (v.html != null) return short(v.html); }
  return String(v).slice(0, 200);
}
const RAW_FIELDS = new Set(['name', 'short', 'brand', 'sku', 'gtin', 'cats', 'price']);
function rawOf(field, v) {
  if (!RAW_FIELDS.has(field) || v == null) return undefined;
  const j = JSON.stringify(v);
  return j && j.length <= 4000 ? JSON.parse(j) : undefined;
}
const hashOf = (prev, row) => crypto.createHash('sha256').update(prev + '|' + JSON.stringify(row)).digest('hex');

/**
 * Write the lines of one decision. items: [{ id, site, pid, field, label, status, from, to, source, origin, confidence, by,
 * edited, name }] → the number written.
 */
function append(items) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return 0;
  const now = new Date();
  const key = monthKey(now);
  let head = store.read(HEAD, null) || { hash: '', n: 0 };
  const rows = list.map((c) => {
    const row = {
      at: now.toISOString(), id: String(c.id || '').slice(0, 80), site: c.site, pid: Number(c.pid) || 0, field: c.field, label: String(c.label || c.field || '').slice(0, 40),
      name: String(c.name || '').slice(0, 120), status: c.status, from: short(c.from), to: short(c.to), fromRaw: rawOf(c.field, c.from), toRaw: rawOf(c.field, c.to),
      src: c.source ? String(c.source.label || '').slice(0, 160) : '', srcUrl: c.source && c.source.url ? String(c.source.url).slice(0, 300) : '',
      mech: MECH[c.origin] || MECH[c.source && c.source.kind] || String(c.origin || (c.source && c.source.kind) || '').slice(0, 30), cf: Number(c.confidence) || 0,
      by: String(c.by || '').slice(0, 60), hand: !!(c.edited || c.manual),
    };
    const prev = head.hash || '';
    row.prev = prev;
    row.hash = hashOf(prev, row);
    head = { hash: row.hash, n: (head.n || 0) + 1, month: key.slice(-7) };
    return row;
  });
  store.update(key, { rows: [] }, (d) => { d.rows = (d.rows || []).concat(rows); return d; });
  store.write(HEAD, head);
  return rows.length;
}

/** The months kept (newest first), at most `n`. */
function months(n) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < (n || 12); i++) { out.push(monthKey(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)))); }
  return out;
}
/** A product's history: its lines, newest first (the last 12 months). */
function forProduct(site, pid) {
  const out = [];
  for (const k of months(12)) for (const r of (store.read(k, null) || {}).rows || []) if (r.site === site && r.pid === Number(pid)) out.push(r);
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}
/** The latest lines of everything (Ρυθμίσεις / Διορθώσεις → «Τελευταίες αλλαγές»), with a filter by field. */
function recent(o) {
  const q = o || {};
  const out = [];
  for (const k of months(3)) for (const r of (store.read(k, null) || {}).rows || []) if (!q.field || r.field === q.field) out.push(r);
  return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, Math.min(500, q.n || 100));
}
/**
 * Is the chain whole? Every line's hash again, in order, over the months kept → { ok, n, broken: { at, id } | null }.
 * (a line changed, one taken out, two swapped: all break it)
 */
function verify() {
  const keys = months(24).reverse();
  let prev = null, n = 0;
  for (const k of keys) {
    for (const r of (store.read(k, null) || {}).rows || []) {
      const { hash, ...rest } = r;
      if (prev !== null && r.prev !== prev) return { ok: false, n, broken: { at: r.at, id: r.id, why: 'λείπει ή άλλαξε η προηγούμενη γραμμή' } };
      if (hashOf(r.prev || '', Object.assign(rest, { prev: r.prev })) !== hash) return { ok: false, n, broken: { at: r.at, id: r.id, why: 'η γραμμή άλλαξε μετά' } };
      prev = hash; n++;
    }
  }
  const head = store.read(HEAD, null);
  if (head && prev !== null && head.hash !== prev) return { ok: false, n, broken: { at: '', id: '', why: 'οι τελευταίες γραμμές λείπουν' } };
  return { ok: true, n, broken: null };
}

module.exports = { append, forProduct, recent, verify, short, RAW_FIELDS, HEAD, monthKey };
