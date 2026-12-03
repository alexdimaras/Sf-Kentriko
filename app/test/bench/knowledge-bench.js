'use strict';
// SF Κέντρο — μέτρηση της «κατανόησης καταλόγου» στους ΠΡΑΓΜΑΤΙΚΟΥΣ δημόσιους καταλόγους (30/11).
//   node test/bench/knowledge-bench.js <φάκελος με τις σελίδες του Store API>   (δες test/bench/realdata.js)
// Σειρά: specialforces.gr ΠΡΩΤΑ, μετά stratiotikaeidi.gr — κάθε site με ΤΗ ΔΙΚΗ ΤΟΥ δομή κατηγοριών (οι κανόνες
// μαθαίνονται χωριστά ανά site· καμία κατηγορία του ενός δεν προτείνεται στο άλλο).
// Τι μετρά (όλα τα προϊόντα, όχι δείγμα):
//   κατηγορίες  — απόκρυψη μιας κατηγορίας που ΗΔΗ έβαλε το κατάστημα σε προϊόντα με ≥2 ανεξάρτητες κατηγορίες
//                 (5 ομάδες: μαθαίνει χωρίς αυτά): ανάκληση = πόσες κρυμμένες ξαναβρίσκει· ακρίβεια ≥ (κάτω όριο:
//                 πρόταση άλλης κατηγορίας μπορεί να είναι σωστή, κανείς δεν την έλεγξε)
//   μάρκες      — ομάδες γραφών (επιβεβαιωμένες / υποψήφιες), λάθος πεδία, και η ίδια ανίχνευση ΧΩΡΙΣ μητρώο
//   κενά        — τιμές διάστασης (σώματα κ.λπ.) χωρίς υποκατηγορία
// Δεν είναι «πραγματική ακρίβεια»: το σωστό εδώ είναι ό,τι έκανε το κατάστημα· η πραγματική θέλει έλεγχο ανθρώπου.
const R = require('./realdata');
const dir = process.argv[2];
if (!dir) { console.error('Χρήση: node test/bench/knowledge-bench.js <φάκελος>'); process.exit(2); }
const loaded = R.load(dir);
const C = require(R.APP + '/lib/catpredict');
const B = require(R.APP + '/lib/brands');
const catalog = require(R.APP + '/lib/catalog');

console.log('Κατάλογοι:', JSON.stringify(loaded));
for (const site of ['sf', 'st']) {
  if (!loaded[site].n) continue;
  console.log(`\n══ ${site === 'sf' ? 'specialforces.gr (Φάση Α)' : 'stratiotikaeidi.gr (Φάση Β)'} ══`);
  let t0 = Date.now();
  const m = C.model(site);
  console.log(`κανόνες: ${m.nRules} από ${m.groups} ανεξάρτητα προϊόντα (${loaded[site].n} με τα χρώματα/μεγέθη) σε ${Date.now() - t0} ms`);
  t0 = Date.now();
  const sc = C.scan(site);
  console.log(`προτάσεις κατηγορίας: δεύτερη ${sc.add} · πρώτη ${sc.primary} · πιο ειδική ${sc.refine} · μετακίνηση από κατηγορία άλλης μάρκας ${sc.move || 0} (${Date.now() - t0} ms για όλα)`);
  const ev = C.evaluate(site, null, 5);
  console.log(`απόκρυψη (πραγματικές αποφάσεις του καταστήματος): ${ev.tested} προϊόντα · ανάκληση ${ev.recall}% · ακρίβεια ≥ ${ev.precisionLB}% (${ev.right}/${ev.proposals})`);
  const g = C.gaps(site);
  console.log(`κενά διάστασης: ${g.length} (${g.reduce((a, x) => a + x.n, 0)} προϊόντα) — με ≥2 προϊόντα: ${g.filter((x) => x.propose).length}`);
  for (const x of g.filter((y) => y.propose).slice(0, 8)) console.log(`   «${x.parent}» χωρίς «${x.value}» · ${x.n} π.χ. ${x.products[0].name.slice(0, 60)}`);
}
console.log('\n══ Μάρκες (και τα δύο sites, ένα μητρώο) ══');
const A = B.audit();
const by = (s) => A.groups.filter((g) => g.status === s);
console.log(`ονομασίες: ${A.names} · ομάδες: επιβεβαιωμένες ${by('verified').length} · υποψήφιες ${by('candidate').length} · προϊόντα με γραφή προς διόρθωση ${A.groups.reduce((a, g) => a + g.products, 0)} · λάθος πεδίο μάρκας ${A.wrong.length}`);
for (const g of A.groups.slice(0, 12)) console.log(`   [${g.status}] ${g.names.map((n) => `${n.name}(πεδίο ${n.field}/τίτλοι ${n.title})`).join(' ~ ')} → ${g.canon}`);
for (const w of A.wrong.slice(0, 10)) console.log(`   λάθος: ${w.site} #${w.id} ${w.name.slice(0, 50)} · ${w.filed} → ${w.said} (${Math.round(w.conf * 100)}%)`);
B.setSeed(false);
const A0 = B.audit();
B.setSeed(true);
const found = (a, x, y) => a.groups.some((g) => g.names.some((n) => n.name === x) && g.names.some((n) => n.name === y)) || a.wrong.some((w) => w.filed === x && w.said === y);
console.log(`\nΧΩΡΙΣ μητρώο (μόνο γενική λογική): ομάδες ${A0.groups.length} · λάθος πεδία ${A0.wrong.length}`);
for (const [x, y] of [['TOKISHU', 'TOKISU'], ['CRKT', 'COLUMBIA RIVER KNIFE'], ['EARMOR', 'AMOMAX'], ['MSA', 'SORDIN']]) console.log(`   ${x} / ${y}: ${found(A0, x, y) ? 'βρέθηκε' : 'ΔΕΝ βρέθηκε'} χωρίς μητρώο · ${found(A, x, y) ? 'βρέθηκε' : 'ΔΕΝ βρέθηκε'} με μητρώο`);
const ws = catalog.load('sf').products.filter((p) => p.type !== 'variation');
console.log(`\nσυνολικά: ${ws.length + catalog.load('st').products.filter((p) => p.type !== 'variation').length} προϊόντα ελέγχθηκαν (όλα, όχι δείγμα)`);
