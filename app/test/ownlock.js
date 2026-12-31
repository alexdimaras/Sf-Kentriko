'use strict';
// SF Κέντρο — (31/12, B239) το πρόγραμμα δεν κλειδώνει ποτέ μόνο του ένα αρχείο δεδομένων: ό,τι διαβάζει τα αρχεία λίγο λίγο (ημερήσιο
// αντίγραφο, αποστολή στη βάση / στο GitHub, έλεγχος στο ξεκίνημα) αφήνει μια αποθήκευση της ίδιας στιγμής να περάσει. Στα Windows
// ένα ανοιχτό αρχείο δεν αντικαθίσταται, άρα εκεί το τεστ είναι πραγματικό (και παντού ελέγχεται ότι το διάβασμα βγαίνει ολόκληρο).
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-ownlock-'));
process.env.SFK_DATA = tmp; process.env.APPDATA = tmp + '-cfg';
const store = require('../lib/store');
const cloudsave = require('../lib/cloudsave');
let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const turn = () => new Promise((r) => setImmediate(r));

(async () => {
  store.init();
  const big = (n) => Array.from({ length: 60000 }, (_, i) => ({ id: i, n, t: 'ΣΑΚΙΔΙΟ '.repeat(20) }));
  store.write('users', [{ id: 'u1', n: 0 }]);
  store.write('products-x', big(0));
  let n = 0;
  /** While `job` runs: both files saved again and again. → the slowest save, the first error. */
  const during = async (job) => {
    let end = false, err = null, max = 0, saves = 0;
    const p = Promise.resolve().then(job).then((v) => { end = true; return v; }, (e) => { end = true; throw e; });
    for (; !end && saves < 400; saves++) {
      const t = performance.now(); n++;
      try { store.write('users', [{ id: 'u1', n }]); } catch (e) { err = err || e; }
      if (saves % 40 === 5) { try { const at = performance.now(); store.renameSync(copyOf('products-x'), path.join(tmp, 'products-x.json')); max = Math.max(max, performance.now() - at); } catch (e) { err = err || e; } }
      max = Math.max(max, performance.now() - t);
      for (let k = 0; k < 1 + saves % 7; k++) await turn();
    }
    return { v: await p, err, max: Math.round(max), saves };
  };
  const copyOf = (name) => { const c = path.join(tmp, name + '.next'); fs.copyFileSync(path.join(tmp, name + '.json'), c); return c; };
  const fine = (r) => !r.err && r.max < 1200;
  const say = (r) => JSON.stringify({ err: r.err && r.err.message, max: r.max, saves: r.saves });

  let r = await during(() => store.backupAsync(14));
  const day = store.listBackups()[0];
  ok(fine(r) && r.saves > 1, 'ημερήσιο αντίγραφο: οι αποθηκεύσεις της ίδιας στιγμής περνούν', say(r));
  ok(!!day && JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(tmp, 'backups', day, 'products-x.json.gz')))).length === 60000, 'και το αντίγραφο είναι ολόκληρο');
  r = await during(() => store.scan());
  ok(fine(r) && r.v.length === 0, 'έλεγχος στο ξεκίνημα', say(r));
  r = await during(() => store.pack({}));
  ok(fine(r) && r.v.files >= 2, 'λήψη αντιγράφου σε ένα αρχείο', say(r));
  r = await during(() => cloudsave.hashFile(path.join(tmp, 'products-x.json')));
  ok(fine(r) && r.v === require('crypto').createHash('sha256').update(fs.readFileSync(path.join(tmp, 'products-x.json'))).digest('hex'), 'αποτύπωμα για το GitHub, σωστό', say(r));
  store.forget && store.forget('products-x');
  r = await during(() => store.readAsync('products-x', [], () => new Promise((x) => setTimeout(x, 1))));
  ok(fine(r) && r.v.length === 60000, 'φόρτωση μεγάλου καταλόγου', say(r));

  // a file replaced while it is being read: one of the two, never half of each
  let mixed = 0;
  for (let k = 0; k < 12; k++) {
    const p = store.snapshot(path.join(tmp, 'products-x.json'));
    if (k % 3) await turn();
    store.write('products-x', big(k + 1));
    const got = JSON.parse(await p);
    if (got.length !== 60000 || got[0].n !== got[59999].n) mixed++;
  }
  ok(mixed === 0, 'αρχείο που αλλάζει την ώρα που διαβάζεται: ή το παλιό ή το νέο, ποτέ μισό', String(mixed));
  // nobody else in the program streams a data file
  const LIB = path.join(__dirname, '..', 'lib');
  const bad = fs.readdirSync(LIB).filter((f) => f.endsWith('.js')).filter((f) => /createReadStream\(path\.join\((store\.)?dir\(\)|fs\.promises\.readFile\(path\.join\((store\.)?dir\(\)/.test(fs.readFileSync(path.join(LIB, f), 'utf8')));
  ok(bad.length === 0, 'κανένα άλλο κομμάτι δεν κρατά ανοιχτό αρχείο δεδομένων', bad.join(', '));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* Windows may hold a file */ }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('  FAIL ' + (e && e.stack)); process.exit(1); });
