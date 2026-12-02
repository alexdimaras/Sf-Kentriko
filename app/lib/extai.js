'use strict';
// SF Κέντρο — ΕΞΩΤΕΡΙΚΟ AI (2/12: «ένα κουμπί και ένας μηχανισμός πλήρως λειτουργικός που θα δείχνει σε εξωτερικό AI
// μοντέλο τα δεδομένα … θα επιστρέφει αποτελέσματα όμως έγκυρα … θα δίνει τα προβλήματα που έχει ο υπολογιστής ενεργά
// και το AI θα δίνει τις λύσεις … και θα φτιάχνει prompt για ό,τι δεν είναι δεδομένα, να επισκευάσει / να φτιάξει λογική»)
//
// Χωρίς API και χωρίς πληρωμή (κανόνας 4): το πρόγραμμα φτιάχνει ΕΝΑ κείμενο («πακέτο»), ο άνθρωπος το επικολλά στο
// Claude / ChatGPT / Gemini που έχει ήδη, και επικολλά πίσω την απάντηση. Η απάντηση ΔΕΝ γίνεται πιστευτή: ελέγχεται
// σημείο-σημείο με τους ίδιους κανόνες του καταστήματος (κεφαλαία, κανένας κωδικός στον τίτλο, καμία επινοημένη λέξη
// μοντέλου, μάρκα που φαίνεται στον τίτλο, κατηγορία που υπάρχει, σελίδες δημόσιες…). Ό,τι περνά γίνεται ΠΡΟΤΑΣΗ στις
// Διορθώσεις με πηγή «Εξωτερικό AI», βεβαιότητα το πολύ «Μέτρια» (κανόνας: το AI μόνο του ποτέ Επιβεβαιωμένο / Υψηλή) —
// ποτέ έγκριση, ποτέ αλλαγή στα sites, ποτέ τιμή. Ό,τι δεν περνά λέει ΓΙΑΤΙ. Κωδικοί / EAN από εξωτερικό AI δεν
// γίνονται δεκτοί ποτέ ως τιμές: το AI δίνει ΣΕΛΙΔΕΣ, και τις σελίδες τις διαβάζει και τις κρίνει το ίδιο το πρόγραμμα.
//
// Είδη πακέτων (από τα ενεργά προβλήματα του καταλόγου — πραγματικά δεδομένα, τίποτα φτιαχτό):
//   titles   τίτλοι που οι κανόνες βρίσκουν λάθος αλλά δεν μπορούν να διορθώσουν μόνοι τους
//   brands   προϊόντα χωρίς μάρκα (ή με αντίφαση) χωρίς πρόταση
//   cats     προϊόντα μόνο στη γενική κατηγορία χωρίς πρόταση (με τη λίστα κατηγοριών του site)
//   matches  οι δύσκολες αντιστοιχίες όπου τα τοπικά μοντέλα διαφώνησαν (lib/aiescalate.js)
//   leads    προϊόντα που η έρευνα δεν βρήκε κωδικό / EAN: το AI δίνει σελίδες, το πρόγραμμα τις ελέγχει
//   system   «prompt επισκευής»: τα προβλήματα που ΔΕΝ είναι δεδομένα (σφάλματα, ποσοστά αποτυχίας, κανόνες που λείπουν) →
//            ένα κείμενο για AI προγραμματισμού (Claude Code) με τα αποδεικτικά, τους κανόνες και τι πρέπει να παραδώσει
// Τίποτα μυστικό δεν φεύγει: τίτλοι, μάρκες, κατηγορίες, δημόσιες σελίδες· στο «system» ό,τι περνά από events.redact.
const crypto = require('crypto');
const store = require('./store');
const U = require('./util');

const PACKS = 'extai-packs';     // { items: { [packId]: { id, kind, at, by, n, chars, map: { [itemId]: { k, hash, ... } }, answered } } }
const RESULTS = 'extai-results'; // { items: { 'site:id': { name|brand|cats: { to, why, at, pack, model, hash } } }, leads: { 'site:id': {...} }, log: [] }
const KINDS = [
  { id: 'titles', label: 'Τίτλοι που οι κανόνες δεν διορθώνουν', per: 25 },
  { id: 'brands', label: 'Προϊόντα χωρίς μάρκα', per: 30 },
  { id: 'cats', label: 'Προϊόντα μόνο στη γενική κατηγορία', per: 20 },
  { id: 'matches', label: 'Δύσκολες αντιστοιχίες (διαφώνησαν τα τοπικά AI)', per: 20 },
  { id: 'leads', label: 'Χωρίς κωδικό / EAN μετά την έρευνα: σελίδες για έλεγχο', per: 15 },
  { id: 'system', label: 'Προβλήματα του συστήματος → prompt επισκευής (AI προγραμματισμού)', per: 0 },
];
const MAX_CHARS = 60000; // (an answer that fits one message of a free chat)

const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12);
const packs = () => { const d = store.read(PACKS, null) || {}; d.items = d.items || {}; return d; };
const results = () => { const d = store.read(RESULTS, null) || {}; d.items = d.items || {}; d.leads = d.leads || {}; d.log = d.log || []; return d; };
const HOUSE = () => require('./brands').HOUSE;
// what a product «was» when it was sent: an answer about a product that changed since is not used
const inputHash = (p) => sha([p.name, p.brand || '', (p.cats || []).join(','), p.sku || '', p.ean || ''].join('|'));
const prod = (k) => { const [site, id] = String(k).split(':'); try { return require('./catalog').byId(site).get(Number(id)) || null; } catch (_) { return null; } };
const attrsOf = (p) => (p.attrs || []).filter((a) => (a.terms || []).length).slice(0, 6).map((a) => `${a.name}: ${(a.terms || []).slice(0, 12).join(', ')}`);
const catNames = (site, p) => { try { const idx = require('./catalog').categoryIndex(site); return (p.cats || []).map((id) => idx.pathOf(id).join(' > ')).filter(Boolean); } catch (_) { return []; } };

// ---------------------------------------------------------------- what is wrong NOW (real data only)
function pendingFields(rulesOnly) {
  const m = new Map();
  try { for (const c of require('./fixes').compute().items) { if (c.status === 'rejected' || (rulesOnly && c.source && c.source.kind === 'extai')) continue; m.set(c.site + ':' + c.pid + ':' + c.field, c.status); } } catch (_) { /* none yet */ }
  return m;
}
const TITLE_KEYS = ['typefirst', 'mixed', 'typos', 'suspect', 'colour', 'broken', 'caps', 'codetitle', 'long'];
function candidates(kind, o) {
  const opt = o || {};
  const catalog = require('./catalog');
  const pend = opt.pend || pendingFields();
  const sites = opt.site ? [opt.site] : ['sf', 'st'];
  const out = [];
  if (kind === 'titles' || kind === 'brands' || kind === 'cats') {
    let checks = [];
    try { checks = require('./checks').cached().checks; } catch (_) { checks = []; }
    const want = kind === 'titles' ? TITLE_KEYS : kind === 'brands' ? ['nobrand'] : ['nocat'];
    const field = kind === 'titles' ? 'name' : kind === 'brands' ? 'brand' : 'cats';
    const seen = new Set();
    for (const site of sites) for (const key of want) {
      const ch = checks.find((c) => c.id === site + '-' + key);
      for (const it of (ch && ch.items) || []) {
        const k = site + ':' + it.id;
        if (seen.has(k) || pend.has(k + ':' + field)) continue; // (the program has a proposal already: it is not sent)
        if (recentlyTried(k, kind)) continue; // (answered in the last 14 days: counted apart, not sent again)
        const p = catalog.byId(site).get(Number(it.id));
        if (!p || p.type === 'variation') continue;
        if (kind === 'brands' && p.brand && !HOUSE().test(require('./brands').sq(p.brand))) continue;
        seen.add(k);
        out.push({ k, site, p, why: kind === 'titles' ? (ch.title || key) : '' });
      }
    }
  } else if (kind === 'leads') {
    let web = {};
    try { web = (store.read(require('./codefind').KEY, null) || {}).products || {}; } catch (_) { web = {}; }
    const had = results().leads;
    for (const [k, e] of Object.entries(web)) {
      if (!e || !e.runAt || !(e.needsLeft || []).some((n) => ['sku', 'gtin', 'ean'].includes(n))) continue;
      if (opt.site && !k.startsWith(opt.site + ':')) continue;
      if ((had[k] && Date.now() - new Date(had[k].at).getTime() < 14 * 864e5) || recentlyTried(k, 'leads')) continue; // (asked in the last 2 weeks)
      const p = prod(k);
      if (!p || p.type === 'variation' || !p.brand) continue; // (without a brand there is nothing to search for reliably)
      out.push({ k, site: k.split(':')[0], p, why: (e.needsLeft || []).join(', ') });
    }
  } else if (kind === 'matches') {
    try { for (const x of require('./aiescalate').list({ state: 'open', n: 200 }).rows) if (x.status === 'open') out.push({ k: x.k, hard: x }); } catch (_) { /* none */ }
  }
  return out;
}

/** The active problems, each with what can solve it: the program, an external AI (which pack) or a change of logic. */
const TRIED_MS = 14 * 864e5;
let triedMemo = { at: 0, v: null };
function triedMap() { if (!triedMemo.v || Date.now() - triedMemo.at > 5000) triedMemo = { at: Date.now(), v: results().tried || {} }; return triedMemo.v; }
function recentlyTried(k, kind) { const t = triedMap()[k + '|' + kind]; return !!(t && Date.now() - new Date(t.at).getTime() < TRIED_MS); }
/** What happened to what was sent, per kind (14 days): proposals waiting for a person, «δεν ήξερε», refused by the rules. */
function triedCounts(kind) {
  const out = { accepted: 0, skipped: 0, rejected: 0 };
  for (const [key, t] of Object.entries(triedMap())) if (key.endsWith('|' + kind) && Date.now() - new Date(t.at).getTime() < TRIED_MS) out[t.o] = (out[t.o] || 0) + 1;
  return out;
}
function overview() {
  const pend = pendingFields();
  const rows = [];
  for (const k of KINDS) {
    if (k.id === 'system') continue;
    let n = 0;
    try { n = candidates(k.id, { pend }).length; } catch (_) { n = 0; }
    rows.push({ id: k.id, label: k.label, n, per: k.per, by: 'extai', tried: triedCounts(k.id) });
  }
  const sys = systemProblems();
  rows.push({ id: 'system', label: KINDS.find((x) => x.id === 'system').label, n: sys.length, by: 'logic', items: sys.slice(0, 12) });
  const rs = results();
  return { rows, last: rs.log.slice(-8).reverse(), packs: Object.values(packs().items).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 150).map((x) => ({ id: x.id, kind: x.kind, at: x.at, n: x.n, answered: x.answered || null })) };
}

// ---------------------------------------------------------------- the packs
const RULES_COMMON = `Κανόνες ακρίβειας (υποχρεωτικοί):
- Μην επινοείς ΤΙΠΟΤΑ: κωδικούς, EAN, μοντέλα, μάρκες, χρώματα, μεγέθη. Μόνο ό,τι φαίνεται στα δεδομένα ή σε δημόσια σελίδα που μπορείς να δείξεις.
- Αν δεν είσαι βέβαιος για ένα στοιχείο, γράψε "skip": true με σύντομο λόγο. Ένα "skip" είναι πολύ καλύτερο από μια εικασία.
- Απάντησε ΜΟΝΟ με ένα JSON αντικείμενο, χωρίς κείμενο πριν ή μετά, με το ίδιο "pack" και ένα στοιχείο ανά "id".`;
const SHOP = 'ένα ελληνικό e-shop στρατιωτικών, τακτικών, κυνηγετικών και outdoor ειδών';

// (2/12 «πολύ μικρά πακέτα — θέλω να στέλνω τα πάντα, όχι 25-25») a part holds as many as one answer of a chat AI can
// write back (the answer is one short line per product); «Όλα» = every open product, in numbered parts of one series
const PER = { titles: 120, brands: 150, cats: 60, matches: 40, leads: 40 };
const MAX_PARTS = 60;
function issue(kind, o) {
  const opt = o || {};
  const K = KINDS.find((x) => x.id === kind);
  if (!K) throw Object.assign(new Error('Άγνωστο είδος πακέτου.'), { status: 400 });
  if (kind === 'system') return systemPrompt(opt);
  const n = Math.max(1, Math.min(200, Number(opt.n) || PER[kind] || K.per));
  let all = candidates(kind, opt);
  if (!all.length) return { kind, n: 0, text: '', empty: true, message: 'Τίποτα ανοιχτό εδώ: δεν χρειάζεται πακέτο.' };
  // (the categories go with their whole list: one site per series, so each text stays one message)
  if (kind === 'cats') all = all.filter((x) => x.site === all[0].site);
  const parts = opt.all ? Math.min(MAX_PARTS, Math.ceil(all.length / n)) : 1;
  const series = parts > 1 ? 'S' + Date.now().toString(36).toUpperCase() : '';
  const ctx = shopContext(kind, all[0] && all[0].site);
  const out = [];
  for (let part = 0; part < parts; part++) {
    const pick = all.slice(part * n, (part + 1) * n);
    if (!pick.length) break;
    out.push(makePack(kind, pick, opt, ctx, series ? { series, part: part + 1, parts } : null));
  }
  const used = out.reduce((a, x) => a + x.n, 0);
  if (out.length === 1) return Object.assign(out[0], { left: all.length - used });
  return { kind, series, parts: out, n: used, left: all.length - used, total: all.length };
}
function makePack(kind, pick, opt, ctx, ser) {
  const id = 'P' + Date.now().toString(36).toUpperCase() + sha(Math.random()).slice(0, 4).toUpperCase();
  const map = {};
  const rows = [];
  const letter = { titles: 'T', brands: 'B', cats: 'C', matches: 'M', leads: 'L' }[kind];
  const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };
  pick.forEach((x, i) => {
    const iid = letter + (i + 1);
    if (kind === 'matches') {
      map[iid] = { k: x.k, hard: x.hard.id };
      rows.push(clean({ id: iid, our: x.hard.our, page: clean({ title: x.hard.other.name, url: x.hard.other.url, code: x.hard.other.sku || undefined, colour: x.hard.other.colour || undefined }), local_ai: (x.hard.opinions || []).map((op) => `${op.who === 'fast' ? 'γρήγορο' : 'δυνατό'}: ${op.verdict}${op.reason ? ' — ' + op.reason : ''}`) }));
      return;
    }
    const p = x.p;
    map[iid] = { k: x.k, hash: inputHash(p) };
    const cats = catNames(x.site, p), attrs = attrsOf(p);
    if (kind === 'titles') rows.push(clean({ id: iid, title: p.name, brand: p.brand || '', categories: cats, attributes: attrs, problem: x.why, sku_not_in_title: p.sku || undefined }));
    else if (kind === 'brands') rows.push(clean({ id: iid, title: p.name, categories: cats, attributes: attrs }));
    else if (kind === 'cats') rows.push(clean({ id: iid, title: p.name, brand: p.brand || '', attributes: attrs }));
    else if (kind === 'leads') rows.push(clean({ id: iid, title: p.name, brand: p.brand, our_sku: p.sku || undefined, missing: x.why }));
  });
  const catList = kind === 'cats' ? categoryList([...new Set(pick.map((x) => x.site))]) : null;
  const text = packText(kind, id, rows, catList, ctx, ser);
  store.update(PACKS, {}, (d) => {
    d.items = d.items || {};
    d.items[id] = Object.assign({ id, kind, at: U.nowIso(), by: String(opt.by || '').slice(0, 40), n: rows.length, chars: text.length, map }, ser || {});
    const ids = Object.keys(d.items).sort((a, b) => String(d.items[a].at).localeCompare(String(d.items[b].at)));
    if (ids.length > 300) for (const x of ids.slice(0, ids.length - 300)) delete d.items[x];
    return d;
  });
  return Object.assign({ kind, id, n: rows.length, text, chars: text.length, tooLong: text.length > MAX_CHARS }, ser || {});
}
/**
 * (2/12 «κατανοεί το πώς λειτουργούμε και το μεταδίδει στο εξωτερικό;») HOW this shop works, from its own data: the
 * title changes a person approved (before → after), the kind words its titles start with, the brands it carries.
 */
function shopContext(kind, site) {
  const out = [];
  try {
    if (kind === 'titles') {
      const rows = (require('./decisionlog').recent({ field: 'name', n: 1000 }) || []).filter((r) => (r.status === 'approved' || r.status === 'exported') && typeof r.from === 'string' && typeof r.to === 'string' && r.from && r.to && r.from !== r.to);
      const seen = new Set(), ex = [];
      for (const r of rows) { const k = String(r.to).split(' ')[0]; if (seen.has(k)) continue; seen.add(k); ex.push(`  «${String(r.from).slice(0, 90)}» → «${String(r.to).slice(0, 90)}»`); if (ex.length >= 12) break; }
      if (ex.length) out.push('Παραδείγματα τίτλων που ΕΓΚΡΙΘΗΚΑΝ από το κατάστημα (πριν → μετά):\n' + ex.join('\n'));
      const freq = new Map();
      for (const s of ['sf', 'st']) for (const p of require('./catalog').load(s).products) { const w = U.greekUpper(String(p.name || '').split(/\s+/)[0] || ''); if (/^[Α-Ω]{4,}$/.test(w)) freq.set(w, (freq.get(w) || 0) + 1); }
      const kinds = [...freq].filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([w]) => w);
      if (kinds.length) out.push('Λέξεις ΕΙΔΟΥΣ που χρησιμοποιεί το κατάστημα (προτίμησε αυτές): ' + kinds.join(', '));
    }
    if (kind === 'brands') {
      const cnt = new Map();
      for (const s of ['sf', 'st']) for (const p of require('./catalog').load(s).products) { const b = String(p.brand || '').trim().toUpperCase(); if (b && !HOUSE().test(require('./brands').sq(b))) cnt.set(b, (cnt.get(b) || 0) + 1); }
      const top = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 220).map(([b]) => b);
      if (top.length) out.push('Μάρκες που ήδη έχει το κατάστημα (γράψε τη μάρκα ΜΕ ΑΥΤΗ ΤΗ ΓΡΑΦΗ αν είναι μία από αυτές): ' + top.join(', '));
    }
  } catch (_) { /* no context: the rules alone */ }
  void site;
  return out.join('\n\n');
}
function categoryList(sites) {
  const catalog = require('./catalog');
  const out = {};
  for (const site of sites) {
    const idx = catalog.categoryIndex(site);
    out[site] = catalog.load(site).categories.filter((c) => !isDefaultCat(c)).map((c) => `${c.id}: ${idx.pathOf(c.id).join(' > ')}`);
  }
  return out;
}
const isDefaultCat = (c) => !c || /^(uncategorized|xoris-kathgoria)$/i.test(String(c.slug || '')) || /^(uncategorized|χωρις κατηγορια)$/i.test(U.stripTonos(String(c.name || '')).toLowerCase());

const LABELS = { title: 'τίτλος', brand: 'μάρκα', categories: 'κατηγορίες', attributes: 'ιδιότητες', problem: 'πρόβλημα', sku_not_in_title: 'κωδικός (ΟΧΙ στον τίτλο)', our_sku: 'κωδικός μας', missing: 'λείπει', our: 'δικό μας', page: 'σελίδα', local_ai: 'τοπικά AI', name: 'όνομα', url: 'url', code: 'κωδικός', colour: 'χρώμα', sku: 'κωδικός', ean: 'EAN' };
const plain = (v) => String(v == null ? '' : v).replace(/[|\t\r\n]+/g, ' / ').replace(/\s+/g, ' ').trim();
/** One product as one plain line: «T1 · τίτλος: … · μάρκα: … · κατηγορίες: A; B» (no JSON, no escapes). */
function rowText(r) {
  const val = (v) => (Array.isArray(v) ? v.map(val).join('; ') : v && typeof v === 'object' ? Object.entries(v).filter(([, x]) => x != null && x !== '').map(([k, x]) => `${LABELS[k] || k} ${val(x)}`).join(', ') : plain(v));
  return [r.id].concat(Object.entries(r).filter(([k, v]) => k !== 'id' && v != null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${LABELS[k] || k}: ${val(v)}`)).join(' · ');
}
function packText(kind, id, rows, catList, ctx, ser) {
  const head = `Είσαι ελεγκτής δεδομένων για ${SHOP} (SF Κέντρο). Κωδικός πακέτου: ${id}${ser ? ` (μέρος ${ser.part} από ${ser.parts})` : ''}.\n`;
  // (2/12) the data as plain text — JSON showed \" \t to the AI, and it wrote them back
  const data = `Δεδομένα (${rows.length}, ένα προϊόν ανά γραμμή):\n` + rows.map(rowText).join('\n');
  const how = ctx ? `\nΠΩΣ ΔΟΥΛΕΥΕΙ ΤΟ ΚΑΤΑΣΤΗΜΑ (από τα δικά του δεδομένα):\n${ctx}\n` : '';
  // (2/12) one short line per product: an answer of 100+ products fits one message of a free chat
  const form = (ex) => `ΜΟΡΦΗ ΑΠΑΝΤΗΣΗΣ (υποχρεωτική, σύντομη — για να χωρέσουν ΟΛΑ):
Γράψε την απάντηση ΜΕΣΑ σε ΕΝΑ πλαίσιο κώδικα (\`\`\`text … \`\`\`), σε απλό κείμενο: χωρίς μορφοποίηση, χωρίς πίνακες, χωρίς ανάποδες καθέτους (\\).
Πρώτη γραμμή: PACK ${id}
Μετά ΜΙΑ γραμμή για ΚΑΘΕ id, με τη σειρά, χωρίς τίποτα άλλο (χωρίς εξηγήσεις, χωρίς πίνακες):
${ex}
Αν η απάντηση κοπεί, συνέχισε στο επόμενο μήνυμα με πρώτη γραμμή πάλι PACK ${id}.`;
  const rules = `Κανόνες ακρίβειας (υποχρεωτικοί):
- Μην επινοείς ΤΙΠΟΤΑ: κωδικούς, EAN, μοντέλα, μάρκες, χρώματα, μεγέθη. Μόνο ό,τι φαίνεται στα δεδομένα ή σε δημόσια σελίδα που μπορείς να δείξεις.
- Αν δεν είσαι βέβαιος, γράψε SKIP με σύντομο λόγο. Ένα SKIP είναι πολύ καλύτερο από μια εικασία — αποφασίζει ο άνθρωπος.
- Το πρόγραμμα ελέγχει ΚΑΘΕ απάντηση με τους κανόνες του καταστήματος: ό,τι τους παραβιάζει απορρίπτεται.`;
  if (kind === 'titles') {
    return `${head}
ΤΙ ΖΗΤΑΜΕ: για κάθε προϊόν, τον σωστό τίτλο. Οι κανόνες του καταστήματος βρήκαν πρόβλημα (problem) αλλά δεν μπορούν να το διορθώσουν μόνοι τους.
Κανόνες τίτλου του καταστήματος:
- Μορφή: ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ [ΧΡΩΜΑ]. Το ΕΙΔΟΣ στην αρχή, στα ελληνικά (π.χ. ΜΠΟΥΦΑΝ, ΣΑΚΙΔΙΟ, ΦΑΚΟΣ, ΜΑΧΑΙΡΙ).
- ΜΟΝΟ κεφαλαία, χωρίς τόνους. Μονάδες / μοντέλα όπως γράφονται (4.5MM, B12I).
- ΚΑΝΕΝΑΣ κωδικός (SKU) στον τίτλο. Το μέγεθος ΔΕΝ μπαίνει στον τίτλο (είναι παραλλαγή).
- ΠΙΣΤΟΤΗΤΑ ΠΡΩΤΑ, ΟΧΙ ΟΜΟΡΦΙΑ: κράτα τη μάρκα και το μοντέλο ΑΚΡΙΒΩΣ όπως είναι στον τωρινό τίτλο — ίδιες λέξεις, ίδια σειρά, ίδια γραφή (μη μεταφράσεις, μη συντομεύσεις, μην «καθαρίσεις» ονόματα μοντέλων). Μην προσθέσεις λέξη ή χαρακτηριστικό που δεν υπάρχει.
- Η μόνη δουλειά σου: το ΕΙΔΟΣ μπροστά (αν λείπει), κεφαλαία, σωστά γράμματα (ελληνικές λέξεις γραμμένες με λατινικά ή ανάποδα), αφαίρεση κωδικού.
- Αν η διόρθωση θέλει ΟΤΙΔΗΠΟΤΕ άλλο ή δεν είσαι 100% βέβαιος για το είδος: SKIP. Ένας λάθος τίτλος στο κατάστημα είναι χειρότερος από έναν άσχημο — θα διαλέξει ο άνθρωπος.
${rules}
${how}
${form('T1 | ΝΕΟΣ ΤΙΤΛΟΣ\nT2 | SKIP | σύντομος λόγος')}

${data}`;
  }
  if (kind === 'brands') {
    return `${head}
ΤΙ ΖΗΤΑΜΕ: τη ΜΑΡΚΑ (κατασκευαστή) κάθε προϊόντος, ΜΟΝΟ όταν γράφεται μέσα στον τίτλο του.
- Γράψε τη μάρκα με την επίσημη γραφή της (π.χ. MIL-TEC, 5.11 TACTICAL, HELIKON-TEX) — αν είναι μία από τις μάρκες του καταστήματος παρακάτω, με εκείνη τη γραφή.
- Όχι το όνομα του καταστήματος (SPECIALFORCES, STRATIOTIKAEIDI). Όχι μάρκα που ακολουθεί το «ΓΙΑ» / «FOR» (εκείνη είναι συμβατότητα: «ΘΗΚΗ ΓΙΑ GLOCK» δεν είναι GLOCK).
- Αν η μάρκα ΔΕΝ γράφεται στον τίτλο αλλά την ξέρεις από δημόσια σελίδα: SKIP με τη σελίδα (θα την ελέγξει το πρόγραμμα).
${rules}
${how}
${form('B1 | ΜΑΡΚΑ\nB2 | SKIP | https://σελίδα-του-κατασκευαστή\nB3 | SKIP | σύντομος λόγος')}

${data}`;
  }
  if (kind === 'cats') {
    const lists = Object.entries(catList || {}).map(([site, l]) => `Κατηγορίες του site (id: διαδρομή):\n${l.join('\n')}`).join('\n\n');
    return `${head}
ΤΙ ΖΗΤΑΜΕ: για κάθε προϊόν, την ΠΙΟ ΣΥΓΚΕΚΡΙΜΕΝΗ κατηγορία από τη λίστα του site.
- Μόνο id που υπάρχει στη λίστα. Ποτέ νέα κατηγορία.
- Αν το site οργανώνει κατά μάρκα και είδος (π.χ. «ΜΑΡΚΑ > ΕΙΔΟΣ»), προτίμησε αυτή που ταιριάζει και στα δύο. Κατηγορία ΑΛΛΗΣ μάρκας απορρίπτεται.
${rules}
${how}
${form('C1 | 123\nC2 | SKIP | σύντομος λόγος')}

${lists}

${data}`;
  }
  if (kind === 'matches') {
    return `${head}
ΤΙ ΖΗΤΑΜΕ: είναι η σελίδα (page) ΤΟ ΙΔΙΟ προϊόν με το δικό μας (our); Τα τοπικά μοντέλα διαφώνησαν. Μπορείς να ανοίξεις τις σελίδες.
- exact ΜΟΝΟ αν: ίδια μάρκα, ίδιο μοντέλο, ίδια έκδοση (όχι PRO / MK2 / V2 / σετ), ίδιο χρώμα / ποσότητα / κέντημα.
- family: ίδιο μοντέλο, άλλο χρώμα ή μέγεθος. similar: μοιάζει, λείπει απόδειξη. different: άλλο προϊόν.
- Δύο διαφορετικές μάρκες = different, ακόμα κι αν μοιάζουν τα ονόματα (CONDOR ≠ PENTAGON).
${rules}
${form('M1 | exact | σύντομος λόγος\nM2 | different | σύντομος λόγος')}

${data}`;
  }
  // leads
  return `${head}
ΤΙ ΖΗΤΑΜΕ: για κάθε προϊόν, έως 4 ΔΗΜΟΣΙΕΣ σελίδες όπου υπάρχει ΑΚΡΙΒΩΣ αυτό το προϊόν (ίδια μάρκα, μοντέλο, χρώμα), με τον κωδικό του κατασκευαστή ή το EAN.
- Προτίμησε: τη σελίδα του κατασκευαστή, του επίσημου διανομέα, μεγάλα καταστήματα. Όχι σελίδες αναζήτησης, όχι Skroutz / BestPrice, όχι marketplaces.
- ΜΗ γράψεις κωδικούς ή EAN: μόνο τις διευθύνσεις. Το πρόγραμμα ανοίγει κάθε σελίδα και ελέγχει μόνο του αν είναι το ίδιο προϊόν.
- Μόνο σελίδες που υπάρχουν. Καλύτερα λιγότερες και σωστές.
${rules}
${form('L1 | https://… https://…\nL2 | SKIP | σύντομος λόγος')}

${data}`;
}

// ---------------------------------------------------------------- reading an answer back
/** Tolerant about the text around it (```json fences, a sentence before), strict about the content. */
function parseAnswer(raw) {
  const t = String(raw || '').replace(/```(?:json)?/gi, '');
  const tryParse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };
  let obj = null;
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) obj = tryParse(t.slice(a, b + 1));
  if (!obj || !Array.isArray(obj.answers)) { const c = t.indexOf('['), d = t.lastIndexOf(']'); if (c >= 0 && d > c) { const arr = tryParse(t.slice(c, d + 1)); if (Array.isArray(arr)) obj = { answers: arr }; } }
  if ((!obj || !Array.isArray(obj.answers)) && t.trim()) { try { const l = require('./localai').parseLoose(t); if (l) obj = l; } catch (_) { /* as it is */ } }
  if (obj && Array.isArray(obj)) obj = { answers: obj };
  if (obj && Array.isArray(obj.answers)) obj = U.deslashDeep(obj);
  if (!obj || !Array.isArray(obj.answers)) throw Object.assign(new Error('Δεν βρέθηκε η απάντηση σε μορφή JSON ({"pack": …, "answers": […]}). Επικόλλησε ΟΛΗ την απάντηση του AI.'), { status: 400 });
  return obj;
}

/**
 * The answer pasted back → checked item by item. → { pack, kind, accepted: [...], rejected: [{ id, why }], skipped, unknown }
 * Nothing is kept for a rejected item; an accepted one becomes a proposal (Διορθώσεις) / an opinion (matches) / pages to
 * read (leads). by = the person who pasted it; model = what they say they used (free text).
 */
// (2/12) the short answer: «PACK P…» and one line per product «T1 | ΤΙΤΛΟΣ» / «T2 | SKIP | λόγος» — several packs (the
// parts of «Όλα», or a part continued in a second message) in ONE paste
const LINE = /^\s*[*\-•]?\s*([TBCML]\d{1,4})\s*[|:]\s*(.*)$/;
function parseLines(raw) {
  const t = String(raw || '').replace(/```[a-z]*/gi, '');
  const groups = new Map();
  let cur = '';
  for (const line of t.split(/\r?\n/)) {
    const h = line.match(/\bPACK\s*[:#]?\s*(P[0-9A-Z]{6,})/i);
    if (h) { cur = h[1].toUpperCase(); if (!groups.has(cur)) groups.set(cur, []); continue; }
    // (2/12 «υπάρχει μια \ σε ό,τι δίνει το GPT») a chat writes «T1 \| 5\.11 TACTICAL»: the escapes go, the text stays
    const m = line.replace(/\\\|/g, '|').match(LINE);
    if (!m) continue;
    if (!groups.has(cur)) groups.set(cur, []);
    groups.get(cur).push({ id: m[1].toUpperCase(), parts: m[2].split('|').map((x) => U.deslash(x)) });
  }
  return [...groups].filter(([, l]) => l.length).map(([pack, lines]) => ({ pack, lines }));
}
const isSkip = (x) => /^(SKIP|ΠΑΡΑΛΕΙΨΗ|ΔΕΝ ΞΕΡΩ|-|—)$/i.test(String(x || '').trim());
function lineToAnswer(kind, l) {
  const [a, b] = l.parts;
  if (isSkip(a)) { const o = { id: l.id, skip: true, why: b || '' }; if (/^https?:\/\//.test(b || '')) o.url = b; return o; }
  if (kind === 'titles') return { id: l.id, title: a, why: b || '' };
  if (kind === 'brands') return { id: l.id, brand: a, why: b || '' };
  if (kind === 'cats') return { id: l.id, cat: String(a).replace(/[^0-9]/g, ''), why: b || '' };
  if (kind === 'matches') return { id: l.id, verdict: String(a).toLowerCase(), why: b || '' };
  return { id: l.id, urls: String(a).split(/[\s,]+/).filter((u) => /^https?:\/\//.test(u)), why: b || '' };
}
function importAnswer(raw, o) {
  const opt = o || {};
  const P = packs().items;
  const newest = (ids) => Object.values(P).sort((a, b) => String(b.at).localeCompare(String(a.at))).find((x) => ids.length && ids.every((i) => x.map[i]));
  const groups = parseLines(raw);
  if (groups.length) {
    // the line answer (one or many packs)
    const byPack = new Map();
    for (const g of groups) {
      const pk = (g.pack && P[g.pack]) || newest(g.lines.map((l) => l.id));
      if (!pk) continue;
      const e = byPack.get(pk.id) || byPack.set(pk.id, { pk, answers: [] }).get(pk.id);
      for (const l of g.lines) e.answers.push(lineToAnswer(pk.kind, l));
    }
    if (!byPack.size) throw Object.assign(new Error('Η απάντηση δεν αντιστοιχεί σε πακέτο που έφτιαξε το πρόγραμμα (λείπει ή είναι λάθος η γραμμή «PACK …»). Φτιάξε νέο πακέτο.'), { status: 400 });
    const reps = [...byPack.values()].map((e) => importPack(e.pk, e.answers, opt, ''));
    if (reps.length === 1) return reps[0];
    const sum = { packs: reps.map((r) => r.pack), kind: reps[0].kind, accepted: [], rejected: [], skipped: 0, unknown: 0, leads: 0 };
    for (const r of reps) { sum.accepted.push(...r.accepted); sum.rejected.push(...r.rejected); sum.skipped += r.skipped; sum.unknown += r.unknown; sum.leads += r.leads || 0; }
    sum.pack = sum.packs.join(', ');
    return sum;
  }
  const obj = parseAnswer(raw);
  let pk = obj.pack && P[String(obj.pack).trim()];
  // (the pack id left out: the newest pack whose ids are exactly these)
  if (!pk) pk = newest(obj.answers.map((x) => String((x && x.id) || '')));
  if (!pk) throw Object.assign(new Error('Η απάντηση δεν αντιστοιχεί σε πακέτο που έφτιαξε το πρόγραμμα (λείπει ή είναι λάθος το "pack"). Φτιάξε νέο πακέτο.'), { status: 400 });
  return importPack(pk, obj.answers, opt, obj.model);
}
function importPack(pk, answers, opt, model0) {
  const out = { pack: pk.id, kind: pk.kind, accepted: [], rejected: [], skipped: 0, unknown: 0 };
  const model = U.collapse(String(opt.model || model0 || '')).slice(0, 40) || 'εξωτερικό AI';
  const seen = new Set();
  const ctx = {};
  for (const x of answers.slice(0, 400)) {
    const iid = String((x && x.id) || '').trim().toUpperCase();
    const m = pk.map[iid];
    if (!m || seen.has(iid)) { out.unknown++; continue; }
    seen.add(iid);
    if (x.skip === true || x.skip === 'true') {
      out.skipped++; (out.skippedKeys = out.skippedKeys || []).push(m.k);
      if (pk.kind === 'brands' && x.url) { const r = checkUrls([x.url]); if (r.ok.length) out.accepted.push({ id: iid, k: m.k, field: 'lead', to: r.ok, why: 'Η μάρκα δεν γράφεται στον τίτλο: η σελίδα πάει για έλεγχο από το πρόγραμμα' }); }
      continue;
    }
    let v;
    try { v = VALIDATE[pk.kind](x, m, ctx); } catch (e) { v = { error: String(e.message || e) }; }
    if (v.error) out.rejected.push({ id: iid, k: m.k, name: (prod(m.k) || {}).name || '', why: v.error, said: shortSaid(x) });
    else out.accepted.push(Object.assign({ id: iid, k: m.k, name: (prod(m.k) || {}).name || '' }, v));
  }
  // keep what passed
  const at = U.nowIso();
  if (pk.kind === 'matches') {
    const arr = out.accepted.map((a) => ({ id: a.hard, verdict: a.to, reason: a.why }));
    if (arr.length) require('./aiescalate').importAnswer(JSON.stringify(arr), opt.by || model);
  } else {
    store.update(RESULTS, {}, (d) => {
      d.items = d.items || {}; d.leads = d.leads || {}; d.log = d.log || [];
      for (const a of out.accepted) {
        if (a.field === 'lead') { d.leads[a.k] = { urls: a.to, at, pack: pk.id, model, state: 'waiting', why: a.why }; continue; }
        const e = d.items[a.k] || (d.items[a.k] = {});
        e[a.field] = { to: a.to, why: a.why, at, pack: pk.id, model, hash: a.hash, note: a.note || '' };
      }
      // (2/12 «δεν λιγοστεύουν από το εξωτερικό AI») every product sent and answered is remembered with what happened:
      // it is not sent again for 14 days (an «I don't know» or a refusal does not come back in every next pack), and the
      // screen counts it where it is — a proposal waiting for you, «δεν ήξερε», refused by the rules
      d.tried = d.tried || {};
      for (const a of out.accepted) if (a.field !== 'lead') d.tried[a.k + '|' + pk.kind] = { at, o: 'accepted' };
      for (const a of out.rejected) d.tried[a.k + '|' + pk.kind] = { at, o: 'rejected', why: String(a.why || '').slice(0, 160) };
      for (const k of out.skippedKeys || []) if (!d.tried[k + '|' + pk.kind] || d.tried[k + '|' + pk.kind].o !== 'accepted') d.tried[k + '|' + pk.kind] = { at, o: 'skipped' };
      { const ks = Object.keys(d.tried); if (ks.length > 30000) for (const x of ks.sort((a1, b1) => String(d.tried[a1].at).localeCompare(String(d.tried[b1].at))).slice(0, ks.length - 30000)) delete d.tried[x]; }
      d.log.push({ at, pack: pk.id, kind: pk.kind, accepted: out.accepted.length, rejected: out.rejected.length, skipped: out.skipped, by: String(opt.by || '').slice(0, 40), model });
      if (d.log.length > 200) d.log = d.log.slice(-200);
      return d;
    });
    // the proposals appear NOW (not at the next rebuild of Διορθώσεις): product by product
    if (out.accepted.some((a) => a.field !== 'lead')) {
      try { const F = require('./fixes'); for (const a of out.accepted) if (a.field !== 'lead') { const [s0, id0] = a.k.split(':'); F.refreshProduct(s0, Number(id0)); } F.invalidate(); } catch (_) { /* rebuilt later */ }
    }
  }
  triedMemo = { at: 0, v: null };
  store.update(PACKS, {}, (d) => { if (d.items && d.items[pk.id]) d.items[pk.id].answered = { at, accepted: out.accepted.length, rejected: out.rejected.length, skipped: out.skipped }; return d; });
  if (pk.kind === 'matches') store.update(RESULTS, {}, (d) => { d.log = (d.log || []).concat([{ at, pack: pk.id, kind: pk.kind, accepted: out.accepted.length, rejected: out.rejected.length, skipped: out.skipped, by: String(opt.by || '').slice(0, 40), model }]).slice(-200); return d; });
  out.leads = out.accepted.filter((a) => a.field === 'lead').length;
  return out;
}
const shortSaid = (x) => U.collapse(String(x.title || x.brand || x.cat || x.verdict || (x.urls || []).join(' ') || '')).slice(0, 120);

// ---------------------------------------------------------------- the checks of an answer (the shop's own rules)
const VALIDATE = {
  titles(x, m, ctx) {
    const p = prod(m.k);
    if (!p) return { error: 'Το προϊόν δεν υπάρχει πια.' };
    if (inputHash(p) !== m.hash) return { error: 'Το προϊόν άλλαξε από τότε που στάλθηκε: φτιάξε νέο πακέτο.' };
    const checks = require('./checks');
    let t = U.capsTitle(U.collapse(String(x.title || '')));
    if (!t || t.length < 4) return { error: 'Κενός τίτλος.' };
    if (t.length > 150) return { error: 'Πολύ μεγάλος τίτλος (πάνω από 150 χαρακτήρες).' };
    const site = m.k.split(':')[0];
    ctx.title = ctx.title || {};
    const tctx = ctx.title[site] || (ctx.title[site] = checks.titleContext(site));
    // no code of the product in the title (checked BEFORE the rules repair anything: an answer that broke the rule is refused)
    {
      const sku0 = U.normSku(p.sku || '');
      if (sku0 && sku0.length >= 4 && t.split(/\s+/).some((w) => U.normSku(w) === sku0)) return { error: `Ο τίτλος έχει τον κωδικό του προϊόντος (${p.sku}).` };
    }
    // the shop's own title rules on the answer: what they still correct, they correct (said so)
    let note = '';
    try { const tf = checks.titleFix(Object.assign({}, p, { name: t }), tctx); if (tf.fix && tf.fix !== t) { note = 'Οι κανόνες του καταστήματος διόρθωσαν: ' + tf.steps.map((s) => s.why).join(' · '); t = tf.fix; } } catch (_) { /* as it is */ }
    if (U.foldKey(t) === U.foldKey(p.name)) return { error: 'Ίδιος με τον τωρινό τίτλο.' };
    // no code of the product in the title
    const sku = U.normSku(p.sku || '');
    const toks = t.split(/\s+/);
    if (sku && sku.length >= 4 && toks.some((w) => U.normSku(w) === sku)) return { error: `Ο τίτλος έχει τον κωδικό του προϊόντος (${p.sku}).` };
    try { const cs = checks.codesInTitle(t, p, tctx); if (cs && cs.length) return { error: 'Ο τίτλος έχει κωδικό: ' + cs.join(', ') }; } catch (_) { /* fine */ }
    // nothing made up: every word with digits / Latin letters was in the title or the product's attributes; a Greek word
    // is in the title, the attributes, the categories, or the shop's own titles (≥2 times)
    const was = new Set(U.foldKey([p.name, attrsOf(p).join(' '), catNames(site, p).join(' ')].join(' ')).split(/[\s,>/()-]+/).filter(Boolean));
    const freq = ctx.freq || (ctx.freq = (() => { try { return checks.wordStats(); } catch (_) { return { freq: new Map(), latin: new Map() }; } })());
    const fresh = [];
    for (const w0 of toks) {
      const w = U.foldKey(w0).replace(/[^\p{L}\p{N}.]/gu, '');
      if (!w || was.has(w)) continue;
      if (/\d/.test(w)) { fresh.push(w0); continue; }
      if (/[a-z]/i.test(w) && !/[α-ω]/i.test(w)) { const bare = w.replace(/[^a-z0-9]/gi, ''); if (!bare || !(was.has(w.replace(/-/g, '')) || [...was].some((x) => x.replace(/[^a-z0-9]/gi, '') === bare))) fresh.push(w0); continue; }
      const g = U.greekUpper(w0).replace(/[^Α-Ω]/g, '');
      if (g && ((freq.freq && freq.freq.get(g)) || 0) < 2) fresh.push(w0);
    }
    if (fresh.length) return { error: `Πρόσθεσε λέξεις που δεν υπάρχουν στα δεδομένα του προϊόντος ούτε στους τίτλους του καταστήματος: ${fresh.slice(0, 4).join(', ')}.` };
    // (2/12, the owner: «προτεραιότητα στην πιστότητα του αρχικού μοντέλου, όχι σε πιο όμορφο τίτλο») every model / code
    // word of the old title (Latin letters or digits) stays, written the same, in the same order — only the kind word,
    // capitals, letters and the shop's code may change
    {
      const sku1 = U.normSku(p.sku || '');
      const mw = (x) => U.capsTitle(U.collapse(x)).split(/\s+/).filter((w) => /[A-Z0-9]/.test(w) && !/^[Α-Ω]+$/.test(w) && !(sku1 && U.normSku(w) === sku1));
      const before = mw(p.name), after = mw(t);
      const lost = before.filter((w) => !after.includes(w));
      if (lost.length) return { error: `Άλλαξε ή έβγαλε λέξεις του μοντέλου: ${lost.slice(0, 4).join(', ')} — μόνο ο άνθρωπος αλλάζει το μοντέλο.` };
      const kept = after.filter((w) => before.includes(w));
      const order = before.filter((w) => kept.includes(w));
      if (kept.join(' ') !== order.join(' ')) return { error: 'Άλλαξε τη σειρά των λέξεων του μοντέλου — μόνο ο άνθρωπος αλλάζει το μοντέλο.' };
    }
    // the brand of the product stays in the title (if it was there)
    const B = require('./brands');
    if (p.brand && B.inTitle(p.name, p.brand) && !B.inTitle(t, p.brand)) return { error: `Έβγαλε τη μάρκα (${p.brand}) από τον τίτλο.` };
    return { field: 'name', to: t, why: U.collapse(String(x.why || '')).slice(0, 200), hash: m.hash, note };
  },
  brands(x, m) {
    const p = prod(m.k);
    if (!p) return { error: 'Το προϊόν δεν υπάρχει πια.' };
    if (inputHash(p) !== m.hash) return { error: 'Το προϊόν άλλαξε από τότε που στάλθηκε.' };
    const B = require('./brands');
    const said = U.collapse(String(x.brand || '')).toUpperCase().slice(0, 60);
    if (!said) return { error: 'Κενή μάρκα.' };
    if (B.HOUSE.test(B.sq(said))) return { error: 'Είναι το όνομα του καταστήματος, όχι μάρκα.' };
    const r = B.resolve(said);
    const canon = (r && r.canon) || said;
    const spellings = [said, canon].concat((B.alts && B.alts(canon)) || []);
    if (!spellings.some((n) => B.inTitle(p.name, n))) return { error: `Η μάρκα «${said}» δεν γράφεται στον τίτλο — χωρίς σελίδα-πηγή δεν γίνεται δεκτή.` };
    // a brand after «ΓΙΑ / FOR» is what it fits, not who made it (also for a brand the registry does not know)
    {
      const seq = U.foldKey(p.name).split(/\s+/);
      const bt = U.foldKey(canon).split(/\s+/);
      const at = seq.findIndex((w, i) => bt.every((b, j) => seq[i + j] === b));
      if (at > 0 && seq.slice(Math.max(0, at - 2), at).some((w) => /^(ΓIA|GIA|FOR|ΓΙΑ)$/.test(w)) && !seq.slice(0, Math.max(0, at - 2)).some((w, i) => bt.every((b, j) => seq[i + j] === b))) return { error: `Το «${canon}» είναι συμβατότητα (μετά το «ΓΙΑ»), όχι ο κατασκευαστής.` };
    }
    try { const id = require('./identity').brandOf(p); if ((id.compat || []).some((c) => B.coreKey(c) === B.coreKey(canon))) return { error: `Το «${canon}» είναι συμβατότητα (μετά το «ΓΙΑ»), όχι ο κατασκευαστής.` }; } catch (_) { /* fine */ }
    return { field: 'brand', to: canon, why: U.collapse(String(x.why || '')).slice(0, 200) || 'γράφεται στον τίτλο', hash: m.hash, note: r && r.canon && r.canon !== said ? `Μητρώο μαρκών: ${said} = ${r.canon}` : (r && r.canon ? '' : 'Δεν είναι στο μητρώο μαρκών: έλεγξέ τη') };
  },
  cats(x, m) {
    const p = prod(m.k);
    if (!p) return { error: 'Το προϊόν δεν υπάρχει πια.' };
    if (inputHash(p) !== m.hash) return { error: 'Το προϊόν άλλαξε από τότε που στάλθηκε.' };
    const site = m.k.split(':')[0];
    const catalog = require('./catalog');
    const id = Number(x.cat);
    const c = catalog.load(site).categories.find((y) => y.id === id);
    if (!c) return { error: `Η κατηγορία ${x.cat} δεν υπάρχει στο site.` };
    if (isDefaultCat(c)) return { error: 'Είναι η γενική κατηγορία.' };
    const path = catalog.categoryIndex(site).pathOf(id).join(' > ');
    // a category named after a brand must be THIS product's brand
    // a category named after a brand (on its path) must be THIS product's brand — by its field, or written in its title
    try {
      const B = require('./brands');
      const idx = catalog.categoryIndex(site);
      for (const a of idx.ancestors(id)) {
        const r = B.resolve(a.name);
        if (!r || !r.canon || B.HOUSE.test(B.sq(r.canon))) continue;
        const mine = (p.brand && (B.coreKey(r.canon) === B.coreKey(p.brand) || B.same(r.canon, p.brand))) || [r.canon].concat(B.alts(r.canon)).some((n) => B.inTitle(p.name, n));
        if (!mine) return { error: `Η κατηγορία «${path}» είναι της μάρκας ${r.canon}, όχι αυτού του προϊόντος.` };
      }
    } catch (_) { /* fine */ }
    return { field: 'cats', to: { id, path }, why: U.collapse(String(x.why || '')).slice(0, 200), hash: m.hash };
  },
  matches(x, m) {
    const v = String(x.verdict || '').toLowerCase().trim();
    if (!['exact', 'family', 'similar', 'different'].includes(v)) return { error: 'Άκυρη απάντηση (μόνο exact / family / similar / different).' };
    return { field: 'match', to: v, hard: m.hard, why: U.collapse(String(x.why || x.reason || '')).slice(0, 300) };
  },
  leads(x, m) {
    const p = prod(m.k);
    if (!p) return { error: 'Το προϊόν δεν υπάρχει πια.' };
    const r = checkUrls(Array.isArray(x.urls) ? x.urls : x.url ? [x.url] : []);
    if (!r.ok.length) return { error: r.bad.length ? 'Καμία δεκτή σελίδα: ' + r.bad.slice(0, 2).join(' · ') : 'Καμία σελίδα.' };
    return { field: 'lead', to: r.ok, why: U.collapse(String(x.why || '')).slice(0, 200) + (r.bad.length ? ` (απορρίφθηκαν ${r.bad.length})` : '') };
  },
};
/** Public product pages only: no search pages, no price comparison, no marketplaces, not our own sites. */
function checkUrls(list) {
  const out = { ok: [], bad: [] };
  let ours = [];
  try { const s = require('./settings').all().sites; ours = ['sf', 'st'].map((k) => U.hostOf((s[k] || {}).url || '')).filter(Boolean); } catch (_) { ours = []; }
  for (const u0 of (list || []).slice(0, 6)) {
    const u = String(u0 || '').trim();
    let url;
    try { url = new URL(u); } catch (_) { out.bad.push('άκυρη διεύθυνση'); continue; }
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (!/^https?:$/.test(url.protocol)) { out.bad.push(host + ': όχι http(s)'); continue; }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host === 'localhost' || !host.includes('.')) { out.bad.push(host + ': όχι δημόσια'); continue; }
    if (ours.includes(host)) { out.bad.push(host + ': δικό μας site'); continue; }
    if (/(^|\.)(google|bing|duckduckgo|yahoo)\.|skroutz\.|bestprice\.|amazon\.|ebay\.|aliexpress\.|temu\.|facebook\.|instagram\./.test(host)) { out.bad.push(host + ': αναζήτηση / σύγκριση / marketplace'); continue; }
    if (/[?&](q|s|search|query)=/.test(url.search) || /\/(search|catalogsearch)\b/.test(url.pathname)) { out.bad.push(host + ': σελίδα αναζήτησης'); continue; }
    const clean = url.toString();
    if (!out.ok.includes(clean)) out.ok.push(clean);
    if (out.ok.length >= 4) break;
  }
  return out;
}

// ---------------------------------------------------------------- the pages an external AI gave: read by the PROGRAM
/**
 * Every waiting lead → each page read and judged by the program's own rules (market.score). Only a page that is the
 * same product becomes a source of the product (as a page a person gives — medium, «one source»); the rest are kept
 * with the reason. Never more than one source per product here, never over a supplier's / a person's page.
 */
async function runLeads(job, o) {
  const opt = o || {};
  const extract = opt.extract || require('./extract');
  const market = require('./market');
  const fixes = require('./fixes');
  const waiting = Object.entries(results().leads).filter(([, x]) => x.state === 'waiting').slice(0, Math.max(1, Math.min(200, Number(opt.n) || 60)));
  let done = 0, found = 0, none = 0, failed = 0;
  for (const [k, lead] of waiting) {
    if (job && job.cancelled && job.cancelled()) break;
    if (job) job.progress(done, waiting.length, `Σελίδες από το εξωτερικό AI: ${k}`);
    const p = prod(k);
    const res = [];
    let best = null;
    if (p) {
      for (const url of lead.urls || []) {
        try {
          const x = await extract.fromUrl(url);
          const chk = market.score({ name: p.name, brand: p.brand, sku: p.sku, price: 0 }, { name: x.name || '', sku: x.code || '', brand: x.brand || '', price: 0 });
          res.push({ url, match: chk.match, name: String(x.name || '').slice(0, 120), code: x.code || '', ean: x.ean || '', why: chk.why || '' });
          if (chk.match === 'exact' && !best) best = { x, url };
        } catch (e) { res.push({ url, error: String(e.message || e).slice(0, 120) }); }
      }
    }
    let state = 'none';
    if (best) {
      const ok = addSource(p, k, best.x, best.url, lead.model);
      state = ok ? 'found' : 'kept';
      if (ok) found++; else none++;
    } else if (res.some((r) => r.error) && !res.some((r) => !r.error)) { state = 'failed'; failed++; } else none++;
    store.update(RESULTS, {}, (d) => { d.leads = d.leads || {}; if (d.leads[k]) Object.assign(d.leads[k], { state, readAt: U.nowIso(), pages: res }); return d; });
    done++;
  }
  if (found) try { fixes.invalidate(); } catch (_) { /* later */ }
  if (job) job.progress(done, waiting.length, `Έγινε: ${found} ίδιο προϊόν · ${none} όχι ίδιο · ${failed} δεν άνοιξαν`);
  return { looked: done, found, none, failed };
}
function addSource(p, k, x, url, model) {
  const CACHE = require('./fixes').CACHE;
  let ok = false;
  store.update(CACHE, { products: {}, pages: {} }, (ec) => {
    ec.products = ec.products || {};
    const prev = ec.products[k];
    if (prev && prev.src && ['supplier', 'manual'].includes(prev.src.kind)) return ec; // (a supplier's / a person's page stays)
    ec.products[k] = { at: U.nowIso(), src: { kind: 'page', label: `Σελίδα από εξωτερικό AI (${model || 'AI'}) · ${U.hostOf(x.url || url)} — ελέγχθηκε από το πρόγραμμα`, url: x.url || url, level: 'medium' },
      data: { name: x.name, brand: x.brand, ean: x.ean, code: x.code, descHtml: String(x.descHtml || '').slice(0, 20000), shortHtml: x.shortHtml || '', features: (x.features || []).slice(0, 25), specs: (x.specs || []).slice(0, 20), images: (x.images || []).slice(0, 12) } };
    ok = true;
    return ec;
  });
  if (ok) try { require('./fixes').refreshProduct(k.split(':')[0], p.id); } catch (_) { /* rebuilt later */ }
  return ok;
}

// ---------------------------------------------------------------- for Διορθώσεις: the external answers as proposals
/** fixes.js asks: the proposals of the external AI for one product (only what is still valid). */
function proposalsOf(site, p, have) {
  const e = (results().items || {})[site + ':' + p.id];
  if (!e) return [];
  const out = [];
  const h = inputHash(p);
  for (const field of ['name', 'brand', 'cats']) {
    const r = e[field];
    if (!r || have.has(field)) continue; // (the program's own proposal goes first)
    if (r.hash && r.hash !== h) continue; // (the product changed since: the answer is old)
    if (field === 'name' && U.foldKey(r.to) === U.foldKey(p.name)) continue;
    if (field === 'brand' && U.foldKey(r.to) === U.foldKey(p.brand || '')) continue;
    if (field === 'cats' && (p.cats || []).includes(r.to && r.to.id)) continue;
    out.push({ field, to: r.to, from: field === 'name' ? p.name : field === 'brand' ? p.brand || '' : (p.catNames || []).join(', ') || '—',
      why: `Πρόταση εξωτερικού AI (${r.model}), ελεγμένη από τους κανόνες του καταστήματος${r.why ? ': ' + r.why : ''}${r.note ? ' · ' + r.note : ''}`,
      source: { kind: 'extai', label: `Εξωτερικό AI (${r.model}) · ελέγχθηκε από τους κανόνες` }, level: 'medium' });
  }
  return out;
}

// ---------------------------------------------------------------- the problems that are not data → a prompt to repair the logic
function systemProblems() {
  const out = [];
  const add = (area, text, n, evidence) => out.push({ area, text, n: n || 0, evidence: evidence || [] });
  try {
    const ev = require('./events').query({ severity: 'warn', limit: 300 });
    const by = new Map();
    for (const e of ev) { const k = e.service + ':' + e.code; const g = by.get(k) || { n: 0, msg: e.message, sev: e.severity, last: e.last || e.at }; g.n += e.count || 1; by.set(k, g); }
    for (const [k, g] of [...by].sort((a, b) => b[1].n - a[1].n).slice(0, 10)) add('Συμβάντα', `${k} ×${g.n}: ${String(g.msg || '').slice(0, 160)}`, g.n, [g.sev, g.last]);
  } catch (_) { /* no events */ }
  try { const h = require('./health').view(); for (const [hid, c] of Object.entries(h || {})) if (c && c.level && !['ok', 'unknown'].includes(c.level)) add('Υγεία', `${c.label || hid}: ${c.level} — ${String(c.text || c.why || '').slice(0, 160)}`, 1); } catch (_) { /* none */ }
  try {
    const cf = require('./codefind'); const e = cf.efficiency(48);
    if (e.n >= 10 && e.foundPct < 35) add('Έρευνα internet', `Μόνο ${e.foundPct}% των ερευνών 48 ωρών βρήκαν το ίδιο προϊόν (${e.n} έρευνες, ${e.searchesPerProduct} αναζητήσεις / ${e.pagesPerProduct} σελίδες ανά προϊόν, ${e.pageHitPct}% σελίδες εύστοχες).`, e.n, [JSON.stringify(e.stops)]);
    for (const [eng, s] of Object.entries(e.engines || {})) if (s.failed > 5 && s.failed > (s.ok || 0)) add('Μηχανές αναζήτησης', `${eng}: ${s.failed} αποτυχίες / ${s.ok || 0} επιτυχίες σε 48 ώρες.`, s.failed);
  } catch (_) { /* none */ }
  try { const AM = require('./aimodels'); for (const u of AM.usage()) if (u.calls >= 10 && u.failed / u.calls > 0.15) add('AI', `${u.model} (${u.role}): ${u.failed} από ${u.calls} ερωτήσεις απέτυχαν (${Math.round((100 * u.failed) / u.calls)}%).`, u.failed); } catch (_) { /* none */ }
  try { const ag = require('./aiescalate').agreement(); if (ag.strong.n >= 10 && ag.strong.same / ag.strong.n < 0.7) add('AI', `Το δυνατό τοπικό μοντέλο συμφωνεί με το εξωτερικό AI μόνο στο ${Math.round((100 * ag.strong.same) / ag.strong.n)}% των δύσκολων περιπτώσεων (${ag.strong.n}).`, ag.strong.n); } catch (_) { /* none */ }
  try {
    const checks = require('./checks').cached().checks; const pend = pendingFields(true); // (what the external AI answered is not «the rules solved it»)
    for (const key of TITLE_KEYS.concat(['nobrand', 'nocat'])) {
      for (const site of ['sf', 'st']) {
        const ch = checks.find((c) => c.id === site + '-' + key); const items = (ch && ch.items) || [];
        const field = key === 'nobrand' ? 'brand' : key === 'nocat' ? 'cats' : 'name';
        const without = items.filter((it) => !pend.has(site + ':' + it.id + ':' + field));
        if (without.length >= 2 && without.length / Math.max(1, items.length) > 0.5) add('Κανόνες που λείπουν', `${ch.title} (${site}): οι κανόνες προτείνουν λύση μόνο για ${items.length - without.length} από ${items.length}.`, without.length, without.slice(0, 6).map((it) => it.name));
      }
    }
  } catch (_) { /* none */ }
  try {
    const rows = require('./decisionlog').recent({ n: 1000 }) || [];
    const rej = rows.filter((r) => r.status === 'rejected');
    const byF = new Map(); for (const r of rej) { const k = r.field + '|' + ((r.source && r.source.kind) || ''); byF.set(k, (byF.get(k) || 0) + 1); }
    for (const [k, n] of byF) { const [f, src] = k.split('|'); const tot = rows.filter((r) => r.field === f && ((r.source && r.source.kind) || '') === src).length; if (n >= 8 && n / Math.max(1, tot) > 0.35) add('Απορρίψεις', `Απορρίπτεις το ${Math.round((100 * n) / tot)}% των προτάσεων «${f}» από «${src || '—'}» (${n} από ${tot}): ο κανόνας μάλλον κάνει λάθος.`, n); }
  } catch (_) { /* none */ }
  return out.sort((a, b) => b.n - a.n);
}
function systemPrompt(o) {
  const opt = o || {};
  const probs = systemProblems();
  let diag = '';
  try { diag = opt.diagnostics ? String(opt.diagnostics).slice(0, 25000) : ''; } catch (_) { diag = ''; }
  let rev = '';
  try { rev = require('./workerrev'); } catch (_) { rev = ''; }
  const id = 'S' + Date.now().toString(36).toUpperCase();
  const text = `Είσαι senior developer στο repository alexdimaras/Sf-Kentriko (branch claude/friendly-sagan-bfjrkj) — back office Node 22, vanilla JS, για δύο WooCommerce καταστήματα (specialforces.gr «sf», stratiotikaeidi.gr «st»). Αναφορά ${id}, worker rev ${rev}.
Διάβασε ΠΡΩΤΑ το CLAUDE.md (κανόνες που δεν αλλάζουν) και το AGENTS.md (χάρτης κώδικα).

ΤΙ ΖΗΤΑΜΕ: τα παρακάτω είναι ΠΡΑΓΜΑΤΙΚΑ προβλήματα του συστήματος, μετρημένα αυτή τη στιγμή — όχι δεδομένα προϊόντων. Για καθένα:
1. Βρες την αιτία στον κώδικα (αρχείο:γραμμή). Γράψε «ΕΠΙΒΕΒΑΙΩΜΕΝΟ» μόνο αν το απέδειξες (τεστ ή μέτρηση)· αλλιώς «ΥΠΟΘΕΣΗ».
2. Διόρθωσε τη ΛΟΓΙΚΗ (όχι ειδική περίπτωση για ένα προϊόν). Κάθε αλλαγή με τεστ που αποτύγχανε πριν και περνά μετά.
3. Αν το πρόβλημα είναι «κανόνες που λείπουν», φτιάξε γενικό κανόνα από τα παραδείγματα, με τεστ σε πραγματικά παραδείγματα.
4. Τρέξε \`cd app && npm test\` (όλα πράσινα) πριν από κάθε push.

ΚΑΝΟΝΕΣ (δεν αλλάζουν):
- Το πρόγραμμα δεν γράφει ποτέ στα sites (μόνο αρχεία CSV). Τίποτα δεν εγκρίνεται αυτόματα. Καμία αλλαγή τιμών χωρίς έγκριση.
- Κωδικοί / EAN μόνο από εξωτερική απόδειξη (προμηθευτής ή ≥2 ανεξάρτητα καταστήματα)· ποτέ κατασκευασμένοι.
- Τίτλοι: ΜΟΝΟ κεφαλαία, ΕΙΔΟΣ ΜΑΡΚΑ ΜΟΝΤΕΛΟ [ΧΡΩΜΑ], κανένας κωδικός.
- Ακρίβεια πάνω από ταχύτητα· «ίδιο προϊόν» μόνο με απόδειξη· δύο μάρκες = δύο προϊόντα.
- Δωρεάν (Render free 5 GB/μήνα, Supabase free, χωρίς πληρωμένο AI). Κωδικοί / μυστικά ποτέ σε log ή repo.
- Αλλαγή σε κώδικα του υπολογιστή (worker.js, lib/* των εργασιών) → νέο lib/workerrev.js. Αλλαγή αντιστοίχισης → MATCH_VERSION.
- Καμία καταστροφική αλλαγή δεδομένων· οι αποφάσεις των ανθρώπων μένουν.

ΤΙ ΠΑΡΑΔΙΔΕΙΣ: για κάθε πρόβλημα → αιτία, αλλαγή (αρχεία), τεστ, μέτρηση πριν/μετά, και τι ΔΕΝ λύθηκε και γιατί. Στο τέλος ενημέρωσε docs/BUGS.md και docs/CONTINUATION.md.

ΤΑ ΕΝΕΡΓΑ ΠΡΟΒΛΗΜΑΤΑ (${probs.length}):
${probs.length ? probs.map((x, i) => `${i + 1}. [${x.area}] ${x.text}${x.evidence && x.evidence.length ? '\n   παραδείγματα / στοιχεία: ' + x.evidence.filter(Boolean).slice(0, 6).join(' | ') : ''}`).join('\n') : '(κανένα μετρήσιμο πρόβλημα αυτή τη στιγμή)'}
${diag ? '\nΠΑΚΕΤΟ ΔΙΑΓΝΩΣΗΣ (χωρίς μυστικά):\n' + diag : ''}`;
  return { kind: 'system', id, n: probs.length, problems: probs, text, chars: text.length, tooLong: text.length > MAX_CHARS };
}

function view() {
  const o = overview();
  const rs = results();
  const leads = Object.values(rs.leads);
  return Object.assign(o, {
    kinds: KINDS,
    leads: { waiting: leads.filter((x) => x.state === 'waiting').length, found: leads.filter((x) => x.state === 'found').length, none: leads.filter((x) => x.state === 'none' || x.state === 'kept').length, failed: leads.filter((x) => x.state === 'failed').length },
    proposals: Object.values(rs.items).reduce((a, e) => a + Object.keys(e).length, 0),
  });
}

module.exports = { parseLines, lineToAnswer, shopContext, KINDS, PACKS, RESULTS, MAX_CHARS, candidates, overview, view, issue, packText, parseAnswer, importAnswer, VALIDATE, checkUrls, runLeads, proposalsOf, systemProblems, systemPrompt, inputHash };
