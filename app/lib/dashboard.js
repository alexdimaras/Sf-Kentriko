'use strict';
// "What to do today": a short, ordered task list built from everything the app knows.
const settings = require('./settings');
const catalog = require('./catalog');
const checks = require('./checks');
const suppliers = require('./suppliers');
const drafts = require('./drafts');
const market = require('./market');
const pricelist = require('./pricelist');
const store = require('./store');

const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function hoursSince(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 36e5 : Infinity; }

let memo = null;
/** The Today screen. Worked out again only when something was saved, the checks were rebuilt, or the hour changed. */
function build() {
  const key = require('./oldexports').stamp() + '|' + store.stamp() + '|' + require('./engine').status().gen + '|' + new Date().toISOString().slice(0, 13);
  if (memo && memo.key === key) return memo.out;
  const out = buildNow();
  memo = { key, out };
  return out;
}
function buildNow() {
  const s = settings.all();
  const sum = catalog.summary();
  const tasks = [];
  const synced = sum.sf.syncedAt || sum.st.syncedAt;
  if (!synced) {
    tasks.push({ level: 'start', title: 'Διάβασε τα προϊόντα από τα δύο sites', text: 'Το πρόγραμμα παίρνει όλα τα δημόσια στοιχεία (τίτλους, τιμές, φωτογραφίες, κατηγορίες). Δεν αλλάζει τίποτα στα sites.', action: { kind: 'sync', label: 'Ανάγνωση τώρα' } });
  } else {
    for (const site of ['sf', 'st']) {
      const h = hoursSince(sum[site].syncedAt), rd = sum[site].read || {};
      if (rd.state === 'failed' && rd.suspended) { tasks.push({ level: 'critical', first: true, title: `Το ${sum[site].name} είναι κλειστό (σε αναστολή)`, text: `${rd.error} Ο κατάλογος που είχε διαβαστεί κρατιέται.`, action: { kind: 'sync', label: 'Έλεγξε ξανά' } }); continue; }
      if (rd.state === 'failed' && (rd.fails || 0) >= 2) { tasks.push({ level: 'high', title: `Το ${sum[site].name} δεν διαβάζεται`, text: rd.error, action: { kind: 'sync', label: 'Δοκίμασε ξανά' } }); continue; }
      if (h === Infinity) tasks.push({ level: 'high', title: `Δεν έχουν διαβαστεί τα προϊόντα του ${sum[site].name}`, text: 'Χωρίς αυτά δεν γίνονται οι έλεγχοι ανάμεσα στα δύο sites.', action: { kind: 'sync', label: 'Ανάγνωση' } });
      else if (s.autoSyncHours && h > s.autoSyncHours * 2) tasks.push({ level: 'low', title: `Τα στοιχεία του ${sum[site].name} είναι ${Math.round(h / 24) || 1} ημερών`, text: 'Ανανέωσε για να δεις τις τελευταίες αλλαγές.', action: { kind: 'sync', label: 'Ανανέωση' } });
    }
  }

  // (23/12, B212) correction files of before, with blank cells that erase in WooCommerce: said until a person has seen it
  try {
    const old = require('./oldexports').view();
    if (old && !old.acked) tasks.push({ level: 'critical', first: true, title: old.hurt.length ? `${pl(old.hurt.length, 'προϊόν θέλει', 'προϊόντα θέλουν')} έλεγχο στο site: ίσως άδειασαν πεδία από παλιό αρχείο` : 'Μην ανεβάσεις τα παλιά αρχεία διορθώσεων',
      text: `${pl(old.files.length, 'παλιό αρχείο διορθώσεων έχει', 'παλιά αρχεία διορθώσεων έχουν')} κενά κελιά, και το WooCommerce σβήνει ό,τι βρίσκει κενό (τίτλο, περιγραφή, τιμή…). Τα νέα αρχεία δεν το κάνουν.`, action: { kind: 'old-exports', label: 'Δες ποια' } });
  } catch (e) { console.error('old files:', e.message); }

  let ck = { checks: [], counts: {} };
  if (synced) {
    ck = checks.cached();
    // Only what the program could NOT correct by itself is shown as a problem: products of a check that already
    // have a ready fix (waiting, approved or in the file) are in the "fixes" task instead.
    const FIELD_OF = { broken: 'name', mixed: 'name', typos: 'name', suspect: 'name', typefirst: 'name', caps: 'name', accents: 'name', spaces: 'name', nodesc: 'desc', noimg: 'images', oneimg: 'images', nobrand: 'brand', nocat: 'cats', 'x-price': 'price', 'ads-banned': 'published', 'ads-google': 'gla' };
    const fixed = new Set();
    try { for (const x of require('./fixes').compute().items) if (x.status !== 'rejected') fixed.add(x.site + ':' + x.pid + ':' + x.field); } catch (_) { /* no fixes yet */ }
    let shown = 0;
    for (const c of ck.checks.filter((x) => ['critical', 'high'].includes(x.severity))) {
      if (shown >= 6) break;
      const field = FIELD_OF[c.id.replace(/^(sf|st)-/, '')];
      const left = field ? c.items.filter((i) => !fixed.has(i.site + ':' + i.id + ':' + field)) : c.items;
      if (!left.length) continue;
      shown++;
      tasks.push({ level: c.severity, title: `${c.title} — ${left.length}`, text: field ? `Για αυτά δεν βρέθηκε αυτόματη διόρθωση (π.χ. ο αντιπρόσωπος δεν έχει στοιχεία). ${c.help}` : c.help, site: c.site, action: { kind: 'check', id: c.id, label: c.fix ? c.fix.label : 'Δες τη λίστα' } });
    }
  }

  const ds = drafts.list();
  const waiting = ds.filter((d) => d.status === 'draft').length;
  const approved = ds.filter((d) => d.status === 'approved' && (!d.exported.sf || (d.sites.st && d.regulated !== 'critical' && !d.exported.st))).length;
  if (waiting) tasks.push({ level: 'medium', title: `${pl(waiting, 'νέο προϊόν περιμένει', 'νέα προϊόντα περιμένουν')} έλεγχο`, text: 'Έλεγξε τίτλο, τιμή, κατηγορία και φωτογραφίες, μετά έγκριση και εξαγωγή.', action: { kind: 'view', view: 'new', label: 'Έλεγχος' } });
  if (approved) tasks.push({ level: 'medium', title: `${pl(approved, 'εγκεκριμένο προϊόν δεν έχει περαστεί', 'εγκεκριμένα προϊόντα δεν έχουν περαστεί')} ακόμα`, text: 'Φτιάξε το αρχείο εισαγωγής και ανέβασέ το στο WooCommerce.', action: { kind: 'view', view: 'new', label: 'Εξαγωγή' } });

  // Orders to suppliers
  const today = new Date().toISOString().slice(0, 10);
  const ords = suppliers.orders();
  const late = ords.filter((o) => o.status === 'sent' && o.expectedAt && o.expectedAt < today);
  const due = ords.filter((o) => o.status === 'sent' && o.expectedAt === today);
  const supName = (id) => (suppliers.get(id) || {}).name || '—';
  for (const o of late) tasks.push({ level: 'high', title: `Καθυστέρηση: παραγγελία ${supName(o.supplierId)}`, text: `Αναμενόταν ${new Date(o.expectedAt).toLocaleDateString('el-GR')} · ${pl(o.items.length, 'είδος', 'είδη')}${o.customer ? ' · για πελάτη: ' + o.customer : ''}`, action: { kind: 'view', view: 'suppliers', tab: 'orders', label: 'Παραγγελίες' } });
  for (const o of due) tasks.push({ level: 'medium', title: `Σήμερα έρχεται η παραγγελία ${supName(o.supplierId)}`, text: `${pl(o.items.length, 'είδος', 'είδη')}${o.customer ? ' · για πελάτη: ' + o.customer : ''}`, action: { kind: 'view', view: 'suppliers', tab: 'orders', label: 'Παραγγελίες' } });
  const drafted = ords.filter((o) => o.status === 'draft' && o.items.length);
  if (drafted.length) tasks.push({ level: 'low', title: `${pl(drafted.length, 'παραγγελία προς αντιπρόσωπο δεν έχει σταλεί', 'παραγγελίες προς αντιπροσώπους δεν έχουν σταλεί')}`, text: drafted.map((o) => supName(o.supplierId)).join(', '), action: { kind: 'view', view: 'suppliers', tab: 'orders', label: 'Αποστολή' } });

  const sups = suppliers.list();
  if (!sups.length) tasks.push({ level: 'start', title: 'Πέρασε τους αντιπροσώπους σας', text: 'Όνομα, τηλέφωνο, email, μάρκες, χρόνος παράδοσης. Έτσι κάθε προϊόν ξέρει από πού έρχεται.', action: { kind: 'view', view: 'suppliers', label: 'Προσθήκη' } });
  else {
    const noBrands = sups.filter((x) => x.active !== false && !(x.brands || []).length);
    if (noBrands.length) tasks.push({ level: 'low', title: 'Αντιπρόσωποι χωρίς μάρκες', text: noBrands.map((x) => x.name).join(', ') + ' — χωρίς μάρκες δεν συνδέονται με προϊόντα.', action: { kind: 'view', view: 'suppliers', label: 'Συμπλήρωση' } });
    const updates = store.read('supplier-updates', []);
    for (const sp of sups) {
      const inf = pricelist.info(sp.id);
      const auto = sp.autoRefresh !== false && (sp.catalogMode === 'public' || sp.catalogMode === 'b2b' || (sp.feedUrl && inf && inf.items));
      if (sp.feedUrl && !auto && (!inf || hoursSince(inf.importedAt) > 24 * 7)) tasks.push({ level: 'low', title: `Ανανέωσε τον τιμοκατάλογο ${sp.name}`, text: 'Το αρχείο του αντιπροσώπου έχει σύνδεσμο — ένα κλικ φέρνει τις νέες τιμές και τα νέα προϊόντα.', action: { kind: 'view', view: 'suppliers', id: sp.id, tab: 'pricelist', label: 'Ανανέωση' } });
      const u = updates.find((x) => x.supplierId === sp.id);
      if (u && u.changed && hoursSince(u.at) < 36) tasks.push({ level: 'medium', title: `${sp.name}: ${pl(u.changed, 'αλλαγή τιμής', 'αλλαγές τιμής')} στον τιμοκατάλογο`, text: 'Δες ποια προϊόντα σας επηρεάζονται και φτιάξε αρχείο νέων τιμών με ένα κλικ.', action: { kind: 'view', view: 'suppliers', id: sp.id, tab: 'pricelist', label: 'Δες τις αλλαγές' } });
    }
  }

  // suppliers found automatically, waiting for approval
  const sc = store.read('supplier-candidates', null);
  if (sc) {
    const found = Object.values(sc.brands || {}).filter((b) => b.status === 'found');
    if (found.length) tasks.push({ level: 'low', title: `${pl(found.length, 'μάρκα έχει', 'μάρκες έχουν')} πρόταση αντιπροσώπου για έγκριση`, text: found.slice(0, 6).map((b) => b.brand).join(', ') + (found.length > 6 ? ' …' : '') + ' — βρέθηκαν αυτόματα στο internet· τίποτα δεν καταχωρείται χωρίς την έγκρισή σου.', action: { kind: 'view', view: 'suppliers', tab: 'find', label: 'Προτάσεις' } });
  }
  // security: a PIN protects the program and seals the B2B passwords
  if (!require('./security').hasPin()) tasks.push({ level: sups.some((x) => x.b2bPass) ? 'high' : 'low', title: 'Βάλε PIN στο πρόγραμμα', text: sups.some((x) => x.b2bPass) ? 'Υπάρχουν αποθηκευμένοι κωδικοί B2B. Με PIN κλειδώνονται επιπλέον και το πρόγραμμα κλειδώνει μόνο του μετά από 30 λεπτά χωρίς χρήση.' : 'Το πρόγραμμα κλειδώνει μόνο του μετά από 30 λεπτά χωρίς χρήση και ζητάει PIN στο άνοιγμα.', action: { kind: 'view', view: 'settings', tab: 'security', label: 'Ορισμός PIN' } });

  // fixes the program filled in by itself, waiting for a yes
  // (10/12) «one click for all» only for what may go in bulk: codes / EAN / prices are approved one by one (fixes.ONE_BY_ONE)
  const sureText = (f) => {
    const bulk = f.sureBulk == null ? f.sure : f.sureBulk, one = f.sure - bulk;
    return [bulk ? `${pl(bulk, 'είναι σίγουρη', 'είναι σίγουρες')} (ένα κλικ για ${bulk === 1 ? 'αυτή' : 'όλες'}).` : '', one ? `${pl(one, 'σίγουρη είναι κωδικός/τιμή', 'σίγουρες είναι κωδικοί/τιμές')}: έγκριση μία-μία.` : ''].filter(Boolean).join(' ');
  };
  let fx = { pending: 0, sure: 0, approved: 0, products: 0 };
  if (synced) {
    fx = require('./fixes').summary();
    if (fx.pending) tasks.push({ level: fx.sure ? 'high' : 'medium', title: `${pl(fx.pending, 'έτοιμη διόρθωση περιμένει', 'έτοιμες διορθώσεις περιμένουν')} έγκριση`, text: `Για ${pl(fx.products, 'προϊόν', 'προϊόντα')}: περιγραφές και φωτογραφίες από τους αντιπροσώπους, τίτλοι, τιμές, κατηγορίες. ${fx.sure ? sureText(fx) : ''} Τίποτα δεν αλλάζει στα sites χωρίς το αρχείο.`, action: { kind: 'view', view: 'fixes', label: 'Έλεγχος και έγκριση' } });
    // (14/12, D-14s) the search words: apart, low — they never bury the real corrections
    if (fx.words) tasks.push({ level: 'low', title: `${pl(fx.words, 'προϊόν μπορεί', 'προϊόντα μπορούν')} να βρίσκονται με περισσότερες λέξεις αναζήτησης`, text: 'Ετικέτες με τις λέξεις του πελάτη (PATCH, headlamp, άλλες γραφές της μάρκας). Διορθώσεις → «Έγκριση ανά είδος» → Λέξεις αναζήτησης: βλέπεις πρώτα δείγμα.', action: { kind: 'view', view: 'fixes', group: 'promo', label: 'Δες τις' } });
    if (fx.approved) tasks.push({ level: 'medium', title: `${pl(fx.approved, 'εγκεκριμένη διόρθωση δεν έχει', 'εγκεκριμένες διορθώσεις δεν έχουν')} περάσει στα sites`, text: 'Φτιάξε το αρχείο ενημέρωσης και ανέβασέ το στο WooCommerce.', action: { kind: 'view', view: 'fixes', tab: 'approved', label: 'Αρχείο' } });
    if (fx.exported) tasks.push({ level: 'low', title: `${pl(fx.exported, 'διόρθωση είναι', 'διορθώσεις είναι')} στο αρχείο, όχι ακόμα στο site`, text: 'Ανέβασε το αρχείο στο WooCommerce (Προϊόντα → Εισαγωγή, «Ενημέρωση υπαρχόντων») και μετά πάτα «Ανάγνωση από τα sites»: τότε φεύγουν από εδώ.', action: { kind: 'view', view: 'fixes', tab: 'exported', label: 'Δες τα' } });
  }

  // the order of work: the first step that still has open products comes first
  const flow = synced ? require('./flow') : null;
  const fl = flow ? flow.summary() : null;
  if (fl && fl.next) {
    const n = fl.next, open = n.count.sf + n.count.st;
    tasks.push({ level: 'start', title: `Βήμα ${n.n} από 4 — ${n.title}: ${pl(open, 'προϊόν χρειάζεται', 'προϊόντα χρειάζονται')} δουλειά`, text: `${n.help} ${n.n < 4 ? 'Οι τιμές έρχονται μετά: πρώτα να είναι σωστά τα προϊόντα.' : ''} Έτοιμα για όλα: ${fl.ready} από ${fl.products}.`, action: { kind: 'view', view: 'flow', label: 'Ροή εργασίας' } });
  }
  const meta = store.read('market-meta', {});
  if (synced && !meta.lastRun) tasks.push({ level: 'start', title: 'Πρώτη έρευνα τιμών αγοράς', text: 'Κατεβαίνουν οι κατάλογοι των ανταγωνιστών και συγκρίνονται όλα τα προϊόντα σας. Μετά γίνεται μόνο του κάθε μέρα.', action: { kind: 'view', view: 'market', label: 'Έρευνα' } });
  const mk = { counts: market.quickCounts('sf', flow ? (id) => flow.stageOf('sf', id) >= 4 : null) };
  if (mk.counts.similar) tasks.push({ level: 'low', title: `${pl(mk.counts.similar, 'προϊόν θέλει', 'προϊόντα θέλουν')} επιβεβαίωση «ίδιο ή όχι;»`, text: 'Βρέθηκαν παρόμοια στους ανταγωνιστές (άλλη έκδοση ή χρώμα;). Ένα κλικ το καθένα — το πρόγραμμα θυμάται την απάντηση.', action: { kind: 'view', view: 'market', tab: 'confirm', label: 'Επιβεβαίωση' } });
  const changes = store.read('market-changes', []).filter((c) => c.at === meta.lastRun);
  const cheaper = changes.filter((c) => c.to < c.from && c.to < c.ours);
  if (cheaper.length) tasks.push({ level: 'medium', title: `${pl(cheaper.length, 'τιμή ανταγωνιστή έπεσε', 'τιμές ανταγωνιστών έπεσαν')} κάτω από τις δικές σας`, text: cheaper.slice(0, 3).map((c) => `${c.shop}: ${c.name}`).join(' · ') + (cheaper.length > 3 ? ' …' : ''), action: { kind: 'view', view: 'market', tab: 'changes', label: 'Αλλαγές' } });
  const minShops = s.minShops || 2;
  if (mk.counts.loss) tasks.push({ level: 'high', title: `${pl(mk.counts.loss, 'προϊόν πουλιέται', 'προϊόντα πουλιούνται')} με ζημιά`, text: 'Η τιμή τους είναι κάτω από το κόστος αγοράς με ΦΠΑ (από τους τιμοκαταλόγους). Η πρόταση τα φέρνει στο κατώτατο όριο κέρδους.', action: { kind: 'view', view: 'market', f: 'raise', label: 'Δες τα' } });
  if (mk.counts.lower) tasks.push({ level: 'medium', title: `${pl(mk.counts.lower, 'προϊόν είναι ακριβότερο', 'προϊόντα είναι ακριβότερα')} από την αγορά`, text: `Τουλάχιστον ${minShops} καταστήματα με απόθεμα το πουλάνε φθηνότερα. Η πρόταση δεν πέφτει κάτω από το όριο κόστους.`, action: { kind: 'view', view: 'market', f: 'lower', label: 'Δες τις προτάσεις' } });
  if (mk.counts.raise) tasks.push({ level: 'medium', title: `${pl(mk.counts.raise, 'προϊόν πουλιέται πολύ φθηνότερα', 'προϊόντα πουλιούνται πολύ φθηνότερα')} από την αγορά`, text: `Τουλάχιστον ${minShops} καταστήματα το πουλάνε ακριβότερα: χάνεις κέρδος χωρίς λόγο.`, action: { kind: 'view', view: 'market', f: 'raise', label: 'Δες τις προτάσεις' } });
  if (mk.counts.suspect) tasks.push({ level: 'low', title: `${pl(mk.counts.suspect, 'προϊόν έχει', 'προϊόντα έχουν')} ύποπτα χαμηλή τιμή σε ανταγωνιστή`, text: 'Κάτω από το κόστος σας ή πολύ κάτω από τους άλλους (παλιό απόθεμα, λάθος). Δεν μετράνε στις προτάσεις — μόνο για να το ξέρεις.', action: { kind: 'view', view: 'market', f: 'watch', label: 'Δες τα' } });

  // (23/12: «η πιο σημαντική πρώτη» — a shop that is down, or a file that would erase, stood under three first steps)
  const order = { start: 1, critical: 2, high: 3, medium: 4, low: 5 };
  const rank = (t) => (t.first ? 0 : order[t.level]);
  tasks.sort((a, b) => rank(a) - rank(b));

  const L = synced ? catalog.links() : { sfToSt: new Map() };
  const history = store.read('history', []).slice(0, 6);
  return {
    sites: sum,
    kpi: {
      sf: sum.sf.products, st: sum.st.products, both: L.sfToSt.size,
      critical: ck.counts.critical || 0, high: ck.counts.high || 0,
      drafts: waiting, suppliers: sups.length, orders: ords.filter((o) => o.status === 'sent').length, fixes: fx.pending, flowOpen: fl && fl.next ? fl.next.count.sf + fl.next.count.st : 0,
    },
    tasks, history,
  };
}

module.exports = { build };
