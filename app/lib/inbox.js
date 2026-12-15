'use strict';
// SF Κέντρο — (10/12 «ενσωμάτωσε με λεπτομέρεια και έξυπνα το Διορθώσεις … και όλες τις αλλαγές από παντού εδώ»)
//
// Every place of the program that waits for the person's yes, in ONE list for the Διορθώσεις: the changes of the
// products (lib/fixes.js), the brands found (lib/brands.js), the same category twice (lib/catmerge.js), the
// subcategories the products wait for (catalog health → lib/catstructure.js), the descriptions of categories
// (lib/catdesc.js), the same model as separate products (lib/families.js), the shops the research met on the internet
// (lib/codefind.js), the suppliers' pages found for a brand (lib/supplierfind.js), what the catalog check found
// (lib/cataloghealth.js) and the hard cases for an AI outside (lib/aiescalate.js).
//
// Only READS: each count is the module's own; the decisions are taken where they always were (the same routes and the
// same approvals — nothing reaches a site without the file or the person's paste). Each part on its own: one that
// fails says so, the others show. Kept 60″ (the brands' walk of the catalog takes ~1–2″ the first time).

// (10/12) a count with the right Greek form: «1 μάρκα», «2 μάρκες»
const cnt = (n, one, many) => `${(Number(n) || 0).toLocaleString('el-GR')} ${Number(n) === 1 ? one : many}`;
const AREAS = { products: 'Προϊόντα', catalog: 'Κατάλογος', research: 'Έρευνα', ai: 'AI' };

function parts() {
  const out = [];
  const add = (id, area, label, f) => {
    const t0 = Date.now();
    try { const r = f(); if (r) out.push(Object.assign({ id, area, label, n: 0 }, r, { ms: Date.now() - t0 })); } catch (e) { out.push({ id, area, label, n: 0, error: String(e.message || e).slice(0, 160), ms: Date.now() - t0 }); }
  };
  add('products', 'products', 'Αλλαγές προϊόντων', () => {
    const items = require('./fixes').compute().items;
    let n = 0, high = 0, file = 0, look = 0;
    const prods = new Set();
    for (const c of items) {
      if (c.status === 'pending') { n++; prods.add(c.site + ':' + c.pid); if (c.level === 'high') high++; }
      else if (c.status === 'approved') { if (c.review || c.weakProof || c.aiDoubt) look++; else if (c.exportable !== false) file++; }
    }
    return { n, products: prods.size, high, file, look,
      sub: `${cnt(prods.size, 'προϊόν', 'προϊόντα')} · ${cnt(high, 'σίγουρη', 'σίγουρες')}${look ? ` · ${cnt(look, 'θέλει', 'θέλουν')} ματιά` : ''}${file ? ` · ${cnt(file, 'εγκρίθηκε, περιμένει', 'εγκρίθηκαν, περιμένουν')} το αρχείο` : ''}`,
      how: 'Τίτλοι, περιγραφές, φωτογραφίες, μάρκες, κατηγορίες, κωδικοί, EAN, τιμές — έγκριση εδώ, στο site με το αρχείο.' };
  });
  add('brands', 'catalog', 'Μάρκες για απόφαση', () => {
    const B = require('./brands');
    // (14/12) not made yet for this catalog (~2″ on the real ones): made in slices behind, this list asks again in a moment
    if (!B.discoverReady()) { if (!discovering) discovering = B.discoverAsync().catch(() => null).finally(() => { discovering = null; memo.at = 0; }); return { n: 0, pending: true, panel: 'brands', sub: 'μετριέται τώρα — σε λίγα δευτερόλεπτα' }; }
    const d = B.discoverView();
    const live = (x) => x.status === 'candidate' && (x.acts || []).length;
    const n = d.sections.reduce((a, s) => a + (['compat', 'titleOnly'].includes(s.id) ? 0 : s.items.filter(live).length), 0);
    const unk = ((d.sections.find((s) => s.id === 'unknown') || {}).items || []).filter(live).length;
    return { n, panel: 'brands', sub: unk ? `${cnt(unk, 'άγνωστη μάρκα', 'άγνωστες μάρκες')} · λάθος μάρκες, κατασκευαστές, γραφές` : 'λάθος μάρκες, κατασκευαστές, άλλες γραφές', how: 'Νέα μάρκα μόνο με ≥2 ανεξάρτητα προϊόντα· «Έλεγξε τη μάρκα» ψάχνει το δικό της site και καταστήματα.' };
  });
  add('cat-merge', 'catalog', 'Ίδιες ή παρόμοιες κατηγορίες', () => {
    const s = require('./catmerge').summary('sf');
    return { n: s.todo, panel: 'merge', sub: `${cnt(s.sure, 'σίγουρη', 'σίγουρες')} · ${cnt(s.products, 'προϊόν', 'προϊόντα')} για μετακίνηση${s.waiting ? ` · ${cnt(s.waiting, 'εγκρίθηκε', 'εγκρίθηκαν')}` : ''}`, how: 'Μόνο από τα δικά σας: ίδιο όνομα στο ίδιο σημείο. Μετακίνηση = έγκριση κατηγορίας στο αρχείο.' };
  });
  add('cat-new', 'catalog', 'Νέες υποκατηγορίες', () => {
    const H = require('./cataloghealth').view();
    if (!H.measured) return { n: 0, panel: 'newcats', sub: 'δεν έχει μετρηθεί ακόμα (Υγεία καταλόγου)' };
    const n = (H.metrics.find((x) => x.id === 'cat-new') || {}).n || 0;
    return { n, panel: 'newcats', sub: 'προϊόντα που περιμένουν υποκατηγορία (≥2 για πρόταση)', how: 'Η κατηγορία φτιάχνεται με την εισαγωγή του αρχείου στο WooCommerce.' };
  });
  add('cat-desc', 'catalog', 'Περιγραφές κατηγοριών', () => {
    const s = require('./catdesc').summary('sf');
    return { n: (s.todo || 0) + (s.approved || 0), panel: 'desc', sub: [s.todo ? `${s.todo.toLocaleString('el-GR')} χωρίς περιγραφή` : '', s.approved ? `${cnt(s.approved, 'εγκρίθηκε', 'εγκρίθηκαν')} — μένει η επικόλληση` : ''].filter(Boolean).join(' · ') || 'όλες έχουν περιγραφή', how: 'Κείμενα μόνο από ό,τι έχετε ήδη γράψει· έγκριση → αντιγραφή → επικόλληση στο WooCommerce.' };
  });
  add('families', 'research', 'Ίδιο μοντέλο σε χρώματα', () => {
    const F = require('./families');
    let n = 0, maybe = 0;
    for (const site of ['sf', 'st']) for (const f of F.list(site)) { if (f.status !== 'pending') continue; if (f.proof === 'confirmed') n++; else maybe++; }
    return { n, maybe, panel: 'families', sub: `επιβεβαιωμένες από 2 καταστήματα${maybe ? ` · ${cnt(maybe, 'πιθανή (περιμένει', 'πιθανές (περιμένουν')} απόδειξη)` : ''}`, how: 'Ξεχωριστά προϊόντα του ίδιου μοντέλου → ένα προϊόν με επιλογή χρώματος (αρχεία μετατροπής).' };
  });
  add('shops', 'research', 'Νέα καταστήματα από το internet', () => {
    const list = require('./codefind').suggestedShops(3).filter((x) => !x.approved && x.kind === 'shop');
    return { n: list.length, panel: 'shops', sub: 'πουλάνε ≥3 ίδια προϊόντα με εσάς — οι τιμές τους μετράνε μόνο με έγκριση', how: '«Έγκριση τιμών» = πραγματικό κατάστημα· «Όχι» = να μην ξαναπροταθεί.' };
  });
  add('suppliers', 'research', 'Αντιπρόσωποι που βρέθηκαν', () => {
    const v = require('./supplierfind').view();
    const n = v.rows.filter((r) => r.status === 'found').length;
    return { n, panel: 'suppliers', sub: `${cnt(v.counts.unsupplied || 0, 'μάρκα', 'μάρκες')} χωρίς αντιπρόσωπο`, how: 'Σελίδες αντιπροσώπων για μάρκες χωρίς τιμοκατάλογο: «Έγκριση» = γίνεται αντιπρόσωπος της μάρκας.' };
  });
  add('health', 'catalog', 'Ευρήματα ελέγχου καταλόγου', () => {
    const H = require('./cataloghealth').view();
    if (!H.measured) return { n: 0, overlap: true, panel: 'health', sub: 'δεν έχει μετρηθεί ακόμα', how: 'Η μέτρηση γίνεται μόνη της μία φορά τη μέρα, ή με «Μέτρηση τώρα».' };
    const pr = H.priority || [];
    return { n: pr.reduce((a, x) => a + (x.n || 0), 0), overlap: true, kinds: pr.length, panel: 'health', sub: `${cnt(pr.length, 'είδος', 'είδη')} ευρημάτων με σειρά προτεραιότητας — πολλά έχουν ήδη πρόταση στις «Αλλαγές προϊόντων»`, how: 'Χωρίς μάρκα, λάθος κατηγορία, διπλά… — κάθε λίστα με Ναι / Όχι ανά προϊόν.' };
  });
  add('ai-hard', 'ai', 'Δύσκολες περιπτώσεις για AI', () => {
    const c = require('./aiescalate').list({}).counts || {};
    return { n: c.open || 0, go: 'extai', sub: 'τα τοπικά μοντέλα διαφώνησαν: κείμενο για ένα AI έξω (αντιγραφή / επικόλληση)', how: 'Η απάντηση ελέγχεται από τους κανόνες και γίνεται πρόταση εδώ.' };
  });
  return out;
}

let memo = { at: 0, v: null };
let discovering = null;
/** The list (kept 60″; `fresh` counts again). */
function view(o) {
  if (!(o && o.fresh) && memo.v && Date.now() - memo.at < 60000) return memo.v;
  const t0 = Date.now();
  const list = parts();
  const v = { at: new Date().toISOString(), ms: Date.now() - t0, areas: AREAS, parts: list, total: list.reduce((a, x) => a + (x.overlap ? 0 : x.n || 0), 0) }; // (the findings of the check: many are the same products as the changes — not counted twice)
  v.pending = list.some((x) => x.pending);
  memo = { at: v.pending ? Date.now() - 55000 : Date.now(), v }; // (a part still measured: asked again in 5″)
  return v;
}
function invalidate() { memo.at = 0; }

module.exports = { view, invalidate, AREAS };
