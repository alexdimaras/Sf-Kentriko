'use strict';
// SF Κέντρο — «Δεδομένα για ανάλυση» (asked 29/11: «θα ήθελα να δεις εσύ τα δεδομένα»): ONE file the owner downloads
// and hands to an AI (Claude) to look at how the research, the approvals and the learning really go — the numbers and
// samples that answer «is it right, is it fast, does the learning work», never a secret.
//
// What is in it: the proposals by field / level / origin / status; what was approved, changed by hand, refused (by
// field, by certainty, by kind of EAN proof); the last decisions (one line each); «Ακρίβεια & εκμάθηση» (the sample, the
// AI's agreement, the calibration, the shops with mistakes); the reliability of the sources; the research (states,
// speed per day, what it opens and why it rejects, the engines) with the detail of the last researches; the events.
// What is NOT in it: passwords, tokens, keys, addresses of databases, e-mails, the names of the users (they become
// «Χρήστης 1, 2…»), the addresses of the computers. Every part on its own: a part that fails says so, the rest stays.
const store = require('./store');

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SECRETISH = /(postgres(ql)?:\/\/\S+|sk-[A-Za-z0-9]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g;
function clean(v, names) {
  if (typeof v === 'string') { let t = v.replace(EMAIL, '[email]').replace(SECRETISH, '[μυστικό]'); if (names) t = names.text(t); return t; }
  if (Array.isArray(v)) return v.map((x) => clean(x, names));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) { if (/pass|token|secret|key|cookie|csrf|sid|auth/i.test(k) && typeof x === 'string') continue; o[k] = clean(x, names); } return o; }
  return v;
}
/**
 * The names of the people → «Χρήστης 1, 2…» (the same person, the same number, in the whole file) — also inside a
 * text («Από alex» → «Από Χρήστης 1»).
 */
function people(known) {
  const m = new Map();
  const of = (name) => { const n = String(name || '').trim(); if (!n) return ''; if (!m.has(n)) m.set(n, 'Χρήστης ' + (m.size + 1)); return m.get(n); };
  for (const n of known || []) if (String(n || '').trim().length >= 2) of(n);
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  of.text = (t) => { for (const [n, a] of m) if (n.length >= 2 && t.includes(n)) t = t.replace(new RegExp('(^|[^\\p{L}\\p{N}])' + esc(n) + '(?=$|[^\\p{L}\\p{N}])', 'gu'), '$1' + a); return t; };
  return of;
}
const part = (fn) => { try { return fn(); } catch (e) { return { error: 'δεν διαβάστηκε: ' + String(e.message || e).slice(0, 160) }; } };
const inc = (o, k, n) => { o[k] = (o[k] || 0) + (n || 1); };

function proposals(fixes) {
  const all = fixes.compute().items;
  const by = {};
  for (const c of all) {
    const f = by[c.field] || (by[c.field] = { total: 0, status: {}, level: {}, origin: {}, proof: {} });
    f.total++; inc(f.status, c.status); inc(f.level, c.level); inc(f.origin, c.origin || '—');
    if (c.field === 'gtin') inc(f.proof, c.proof || '—');
  }
  return { total: all.length, byField: by };
}
/** What people did with the proposals, per field: approved as it was / changed by hand / refused — and per certainty. */
function decisions(nameOf) {
  const d = store.read('fixes', null) || {};
  const byField = {}, byConf = {}, bySource = {};
  for (const x of Object.values(d)) {
    if (!x || !x.fd || !['approved', 'rejected', 'exported'].includes(x.status)) continue;
    const f = byField[x.fd] || (byField[x.fd] = { approved: 0, changedByHand: 0, rejected: 0 });
    const k = x.status === 'rejected' ? 'rejected' : x.edited !== undefined ? 'changedByHand' : 'approved';
    f[k]++;
    const b = x.cf ? Math.floor(Math.min(99, x.cf) / 10) * 10 + '–' + (Math.floor(Math.min(99, x.cf) / 10) * 10 + 9) + '%' : 'χωρίς %';
    const c = byConf[b] || (byConf[b] = { approved: 0, changedByHand: 0, rejected: 0 });
    c[k]++;
    if (x.sk) { const s = bySource[x.sk] || (bySource[x.sk] = { approved: 0, changedByHand: 0, rejected: 0 }); s[k]++; }
    if (x.status === 'rejected' && x.why) { f.why = f.why || {}; f.why[x.why] = (f.why[x.why] || 0) + 1; }
  }
  const log = require('./decisionlog');
  const rows = log.recent({ n: 600 }).map((r) => ({ at: r.at, site: r.site, pid: r.pid, name: r.name, field: r.field, status: r.status, from: r.from, to: r.to, src: r.src, mech: r.mech, cf: r.cf, hand: r.hand, by: nameOf(r.by), batch: r.batch }));
  return { byField, byConfidence: byConf, bySourceKind: bySource, chain: part(() => log.verify()), last: rows };
}
function learning() {
  const acc = require('./accuracy');
  return {
    domains: part(() => acc.domains()), scoreboard: part(() => acc.scoreboard()), aiAgreement: part(() => acc.aiAgreement()),
    calibration: part(() => acc.calibration()), doubtShops: part(() => acc.doubtShops()),
    lastChecks: part(() => (acc.recent(80) || []).map((x) => clean(Object.assign({}, x, { by: undefined })))),
  };
}
function sourcesPart() {
  const v = require('./sources').view();
  return { min: v.min, sources: v.sources.slice(0, 120).map((s) => ({ host: s.host, level: s.level, n: s.n, fields: s.fields })) };
}
/** The research: states, products per day, what was opened and why pages were refused, engines, and the last runs. */
function research() {
  const cf = require('./codefind');
  const d = store.read(cf.KEY, null) || {};
  const prods = Object.values(d.products || {});
  const perDay = {}, reasons = {}, how = {}, hosts = {}, stops = {}, cover = {};
  const tot = { products: 0, queries: 0, opened: 0, read: 0, exact: 0, family: 0, rejected: 0, errors: 0 };
  const since = Date.now() - 14 * 864e5;
  for (const e of prods) {
    if (!e) continue;
    if (e.at && new Date(e.at).getTime() > since) inc(perDay, String(e.at).slice(0, 10));
    const s = e.sum || {};
    tot.products++;
    for (const k of ['queries', 'opened', 'read', 'exact', 'family', 'rejected', 'errors']) tot[k] += Number(s[k]) || 0;
    for (const [k, n] of Object.entries(s.reasons || {})) inc(reasons, k, n);
    for (const h of e.hits || []) { inc(how, h.how || '—'); inc(hosts, h.host || '—'); }
    if (e.stop) inc(stops, e.stop);
    if (e.coverage) inc(cover, e.coverage);
  }
  const avg = (k) => (tot.products ? Math.round((tot[k] / tot.products) * 10) / 10 : 0);
  // the detail of the last researches (searches → results, pages → what each said), trimmed
  const traces = [];
  for (let i = 0; i < 32; i++) {
    const key = 'web-trace-' + String(i).padStart(2, '0');
    const sh = store.read(key, null) || {};
    for (const [k, t] of Object.entries(sh.items || {})) if (t && t.at && Array.isArray(t.queries)) traces.push([k, t]);
    try { store.forget(key); } catch (_) { /* (read again when needed) */ }
  }
  traces.sort((a, b) => (a[1].at < b[1].at ? 1 : -1));
  // (10/12 «το Bing έφερε 1145 αποτελέσματα, βρέθηκε το 3%») what happened to the RESULTS of each search: opened, or why
  //  not (already seen, our site, marketplace, not a product page, learned skip, unrelated title, limit) — and in total
  const why = (o) => (/^δεν άνοιξε: /.test(o) ? 'δεν άνοιξε: τίτλος' : /^όριο σελίδων/.test(o) ? 'όριο σελίδων' : o || '—');
  const notOpened = {};
  for (const [, t] of traces.slice(0, 200)) for (const r of t.results || []) inc(notOpened, why(r.open));
  const fate = (t, qi) => { const c = {}; for (const r of t.results || []) if (r.q === qi) inc(c, why(r.open)); return c; };
  const resultHosts = (t, qi) => (t.results || []).filter((r) => r.q === qi && r.open !== 'ναι').slice(0, 6).map((r) => r.host + ' (' + why(r.open) + ')');
  const last = traces.slice(0, 40).map(([k, t]) => ({
    k, at: t.at, mode: t.mode, ms: t.ms, stop: t.stop, coverage: t.coverage,
    queries: (t.queries || []).slice(0, 12).map((q, qi) => ({ q: q.q, why: q.why, n: q.n, fate: fate(t, qi), notOpened: resultHosts(t, qi), ok: (q.engines || []).filter((x) => x.state === 'ok').map((x) => x.id), bad: (q.engines || []).filter((x) => x.state !== 'ok').map((x) => x.id + ':' + x.state), error: q.error })),
    pages: (t.pages || []).slice(0, 30).map((p) => ({ host: p.host, outcome: p.outcome, why: p.why, title: p.title, ai: p.ai })),
  }));
  return {
    states: part(() => cf.status()), restudy: part(() => cf.restudy()), perDay, averagesPerProduct: { queries: avg('queries'), opened: avg('opened'), read: avg('read'), same: avg('exact'), family: avg('family'), rejected: avg('rejected'), errors: avg('errors') },
    rejectReasons: reasons, resultFate: notOpened, sameBy: how, stops, coverage: cover,
    topHosts: Object.entries(hosts).sort((a, b) => b[1] - a[1]).slice(0, 60),
    engines: part(() => cf.engineView()), last,
  };
}
function settingsPart(settings) {
  const s = settings.all();
  return { webResearch: s.webResearch || null, localAI: s.localAI ? { enabled: !!s.localAI.enabled, model: s.localAI.model || '', research: s.localAI.research !== false } : null, master: s.master, strategies: s.strategy || s.strategies || null };
}

/** → { name, json } */
function pack(o) {
  // every name a person is known by: the users, and whoever decided something
  const known = [];
  try { for (const u of require('./users').list()) known.push(u.name, u.user); } catch (_) { /* no users (the PC program) */ }
  try { for (const x of Object.values(store.read('fixes', null) || {})) if (x && x.by) known.push(x.by); } catch (_) { /* fine */ }
  const nameOf = people(known);
  const fixes = require('./fixes');
  const catalog = require('./catalog');
  const out = {
    what: 'SF Κέντρο — δεδομένα για ανάλυση (χωρίς κωδικούς, κλειδιά, e-mail, ονόματα χρηστών)',
    at: new Date().toISOString(), version: o && o.version, workerRev: o && o.workerRev,
    catalog: part(() => catalog.summary()),
    proposals: part(() => proposals(fixes)),
    decisions: part(() => decisions(nameOf)),
    learning: part(learning),
    sources: part(sourcesPart),
    research: part(research),
    events: part(() => require('./events').summary()),
    settings: part(() => settingsPart(require('./settings'))),
    workers: o && o.workers ? o.workers.map((w, i) => ({ name: 'Υπολογιστής ' + (i + 1), online: w.online, mode: w.mode, perf: w.perf, rev: w.caps && w.caps.rev, cpus: w.caps && w.caps.cpus, ramMB: w.caps && w.caps.ramMB, ollama: w.caps && w.caps.ollama ? w.caps.ollama.map((m) => (typeof m === 'string' ? m : m.name)) : null, done: w.done, failed: w.failed })) : [],
  };
  const json = JSON.stringify(clean(out, nameOf));
  return { name: 'sf-kentro-analysi-' + out.at.slice(0, 16).replace(/[:T]/g, '-') + '.json', json, size: json.length };
}

module.exports = { pack, clean, people };
