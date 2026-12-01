// SF Κέντρο — μέτρηση ΑΠΟΦΑΣΕΩΝ (1/12): πόσο συμφωνεί η «Σιγουριά %» με ό,τι εγκρίνει / απορρίπτει ο άνθρωπος.
//   node test/bench/decision-bench.js <αρχείο «Δεδομένα για ανάλυση» (.json)>
// Μόνο διαβάζει το αρχείο· δεν στέλνει τίποτα πουθενά. Βασικές τιμές 1/12 (4.409 αποφάσεις): σφάλμα βαθμονόμησης 8,46
// μονάδες (το 63% από φωτογραφίες «μέτριες»: δηλωμένο 72%, παρατηρημένο 17,7%) · ένα-ένα ελεγμένα «σίγουρα» 92,1%.
const fs = require('fs');
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const D = d.decisions;
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '-');
function wilson(y, n) { if (!n) return [null, null]; const z = 1.96, p = y / n, den = 1 + z * z / n, c = (p + z * z / (2 * n)) / den, m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den; return [(100 * (c - m)).toFixed(1), (100 * (c + m)).toFixed(1)]; }
function table(title, obj) {
  console.log('\n## ' + title);
  console.log('key | approved | edited | rejected | n | strict% (unchanged) | lenient% (incl edited) | Wilson strict');
  for (const [k, v] of Object.entries(obj).sort((a, b) => (b[1].approved + b[1].changedByHand + b[1].rejected) - (a[1].approved + a[1].changedByHand + a[1].rejected))) {
    const n = v.approved + v.changedByHand + v.rejected;
    console.log([k, v.approved, v.changedByHand, v.rejected, n, pct(v.approved, n), pct(v.approved + v.changedByHand, n), wilson(v.approved, n).join('–')].join(' | '));
  }
}
table('byField (all decisions in fixes store)', D.byField);
table('bySourceKind', D.bySourceKind);
table('byConfidence (stated band)', D.byConfidence);
console.log('\n## Calibration (accuracy.calibration: field|band, ok = approved incl. edited)');
for (const [k, g] of Object.entries(d.learning.calibration).sort()) console.log(`${k} | n ${g.n} | claimed ${g.claimed} | observed ${g.p} [${g.low}–${g.high}] | gap ${(g.p - g.claimed).toFixed(1)}`);
// crosstab from last[] rows
const L = D.last;
const st = {}; for (const r of L) st[r.status] = (st[r.status] || 0) + 1;
console.log('\n## last[] rows', L.length, L[L.length - 1].at, '→', L[0].at, JSON.stringify(st));
const band = (cf) => cf >= 90 ? '90+' : cf >= 80 ? '80-89' : cf >= 70 ? '70-79' : cf ? '<70' : '0';
// only latest line per product-field id (decision as it stands)
const seen = new Set(), latest = [];
for (const r of L) { const id = r.site + ':' + r.pid + ':' + r.field; if (seen.has(id)) continue; seen.add(id); latest.push(r); }
const X = {};
for (const r of latest) { if (!['approved', 'rejected'].includes(r.status)) continue; const k = `${r.field} | ${r.mech} | ${band(r.cf)}`; const e = X[k] || (X[k] = { a: 0, e: 0, r: 0, cf: 0 }); if (r.status === 'rejected') e.r++; else if (r.hand) e.e++; else e.a++; e.cf += r.cf; }
console.log('\n## last[] crosstab field | mech | band  (latest line per id)');
for (const [k, e] of Object.entries(X).sort((a, b) => (b[1].a + b[1].e + b[1].r) - (a[1].a + a[1].e + a[1].r))) { const n = e.a + e.e + e.r; console.log(`${k} | a ${e.a} e ${e.e} r ${e.r} | n ${n} | stated ${(e.cf / n).toFixed(0)} | strict ${pct(e.a, n)} | lenient ${pct(e.a + e.e, n)}`); }
// source host from src label for rejections
const R = latest.filter((r) => r.status === 'rejected');
const bySrc = {}; for (const r of R) { const h = (r.src.match(/([a-z0-9-]+\.)+[a-z]{2,}/i) || [r.src.split(' ')[0]])[0]; bySrc[r.field + ' ' + h] = (bySrc[r.field + ' ' + h] || 0) + 1; }
console.log('\n## rejections by field+source (last[])', JSON.stringify(Object.entries(bySrc).sort((a, b) => b[1] - a[1]).slice(0, 15)));
// repeated from->to (non-images)
const ft = {}; for (const r of L) { if (r.field === 'images' || r.field === 'desc') continue; const k = r.field + ': ' + r.from + ' → ' + r.to; (ft[k] = ft[k] || { approved: 0, rejected: 0, undo: 0, pids: new Set() })[r.status] = (ft[k][r.status] || 0) + 1; ft[k].pids.add(r.pid); }
console.log('\n## repeated from→to (≥2)'); for (const [k, v] of Object.entries(ft).filter(([, v]) => (v.approved || 0) + (v.rejected || 0) >= 2).sort((a, b) => (b[1].rejected || 0) - (a[1].rejected || 0)).slice(0, 15)) console.log(k.slice(0, 120), JSON.stringify({ a: v.approved || 0, r: v.rejected || 0, u: v.undo || 0, products: v.pids.size }));
// same id decided more than once (flip-flops / came back)
const byId = {}; for (const r of L) { const id = r.site + ':' + r.pid + ':' + r.field; (byId[id] = byId[id] || []).push(r); }
const multi = Object.entries(byId).filter(([, v]) => v.filter((x) => x.status === 'rejected').length && v.length > 1);
console.log('\n## ids with a rejection and >1 line:', multi.length);
for (const [id, v] of multi.slice(0, 8)) console.log(id, v.map((x) => x.at.slice(5, 16) + ' ' + x.status + ' ' + x.mech + ' cf' + x.cf + ' ' + String(x.to).slice(0, 40)).reverse().join(' || '));
const rej = L.filter((r) => r.status === 'rejected'); const rejBy = {}; for (const r of rej) rejBy[r.field] = (rejBy[r.field] || 0) + 1; console.log('\nrejections in last[] by field', JSON.stringify(rejBy));
const batches = L.filter((r) => r.batch > 1).length; console.log('rows in bulk batches (batch>1):', batches, '/', L.length);
console.log('reasons set (why) any field:', JSON.stringify(Object.fromEntries(Object.entries(D.byField).map(([k, v]) => [k, v.why || 0]))));
// ECE over field|band groups (claimed = mean stated, observed = lenient p as accuracy.calibration computes it)
{ let N = 0, s = 0; for (const [k, g] of Object.entries(d.learning.calibration)) { if (k.startsWith('*')) continue; N += g.n; s += g.n * Math.abs(g.p - g.claimed); } console.log('\nECE (field|band, pre-calibration claimed):', (s / N).toFixed(2), 'points over', N, 'decisions'); }
console.log('doubtShops in export (Map serialised?):', JSON.stringify(d.learning.doubtShops));
