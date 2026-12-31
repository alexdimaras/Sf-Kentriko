'use strict';
// SF Κέντρο — (23/12/2026) «όλα τα σενάρια δουλεμένα και τεσταρισμένα»: τα δεδομένα αντέχουν ό,τι συμβαίνει σε έναν
// πραγματικό υπολογιστή καταστήματος. Κάθε σενάριο αναπαρήχθη πρώτα στον παλιό κώδικα (docs/BUGS.md B200–B209).
//   Α · αποθήκευση στον δίσκο: αρχείο κλειδωμένο από antivirus, διακοπή ρεύματος (μηδενικά / μισό αρχείο), αρχείο που
//       εξαφανίστηκε, δίσκος που αρνείται, επαναφορά ενώ γράφεται ένα μεγάλο αρχείο.
//   Β · η ουρά: «δουλεύω ακόμα» την ίδια στιγμή με το αποτέλεσμα ή το «Σταμάτα» (αρχεία, και PostgreSQL με COORD_PG).
//   Γ · βάση (COORD_PG): ένα χαλασμένο αρχείο του PC δεν πατά ποτέ το καλό της βάσης· αρχείο που έλειψε δεν σβήνεται εκεί.
//   Δ · αιτήματα που δεν στέκουν (χαλασμένη διεύθυνση, cookie, σώμα): απάντηση αμέσως, ποτέ σιωπή.
//   ΣΤ · αρχεία διορθώσεων: ό,τι δεν αλλάζει δεν σβήνεται, τα παλιά αρχεία δεν ξαναδίνονται.
//   Ε · ανάγνωση των sites: κατάστημα που αργεί / πέφτει / είναι σε αναστολή, και η ανάγνωση «κάθε 12 ώρες» στην ώρα της.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawn, spawnSync } = require('child_process');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-durable-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
process.env.SFK_SAVE_RETRY_MS = '60';
const store = require('../lib/store');
const events = require('../lib/events');
store.init();

let passes = 0, fails = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = (n) => path.join(store.dir(), n + '.json');
const onDisk = (n) => JSON.parse(fs.readFileSync(file(n), 'utf8'));
const eventOf = async (code) => { await sleep(20); return events.query({ code, limit: 5 })[0] || null; };
/** The disk refuses `times` times one operation on the files of one name, as Windows does while the antivirus has them. */
function lock(op, name, times, code) {
  const real = fs[op];
  let n = 0;
  fs[op] = function (f, ...a) {
    const target = op === 'renameSync' ? String(a[0]) : String(f);
    if (typeof f === 'string' && path.basename(target) === name + '.json' && n < times) { n++; throw Object.assign(new Error(code + ': locked'), { code }); }
    return real.call(fs, f, ...a);
  };
  return { count: () => n, free() { fs[op] = real; } };
}
function dailyCopy(day, files) {
  const d = path.join(store.dir(), 'backups', day);
  fs.mkdirSync(d, { recursive: true });
  for (const [n, v] of Object.entries(files)) fs.writeFileSync(path.join(d, n + '.json.gz'), Buffer.isBuffer(v) ? v : zlib.gzipSync(JSON.stringify(v)));
}

async function disk() {
  section('Α · Αρχείο κλειδωμένο για μια στιγμή (antivirus / αντίγραφα των Windows)');
  const three = { approved: Object.fromEntries(Array.from({ length: 301 }, (_, i) => ['p' + i, { by: 'owner' }])) };
  fs.writeFileSync(file('fixes'), JSON.stringify(three));
  let l = lock('readFileSync', 'fixes', 4, 'EBUSY');
  let v = store.read('fixes', { approved: {} });
  l.free();
  ok(Object.keys(v.approved).length === 301 && l.count() === 4, 'κλειδωμένο 4 φορές στη σειρά: ξαναζητιέται και διαβάζονται και οι 301 αποφάσεις (πριν: 0)', Object.keys(v.approved).length);
  store.forget('fixes');
  l = lock('readFileSync', 'fixes', 1e9, 'EPERM');
  let err = null;
  const t0 = Date.now();
  try { store.update('fixes', { approved: {} }, (x) => { x.approved.new1 = 1; }); } catch (e) { err = e; }
  const took = Date.now() - t0;
  l.free();
  ok(err && /άλλο πρόγραμμα/.test(err.message) && took < 4000, `κλειδωμένο συνέχεια: καθαρό μήνυμα σε ${took} ms, όχι «δεν υπάρχουν δεδομένα»`, err ? err.message : 'χωρίς σφάλμα');
  ok(Object.keys(onDisk('fixes').approved).length === 301, 'στον δίσκο μένουν οι 301 αποφάσεις (πριν: η επόμενη έγκριση έγραφε 1 πάνω στις 301)', Object.keys(onDisk('fixes').approved).length);
  store.update('fixes', { approved: {} }, (x) => { x.approved.new1 = 1; });
  ok(Object.keys(onDisk('fixes').approved).length === 302, 'μόλις ελευθερωθεί, η έγκριση γράφεται δίπλα στις υπόλοιπες (302)');
  ok(!fs.readdirSync(store.dir()).some((f) => /broken/.test(f)), 'ένα κλειδωμένο αρχείο δεν θεωρείται ποτέ χαλασμένο');
  ok(await eventOf('DATA_LOCKED'), 'γράφεται στα Συμβάντα');

  section('Α · Το ίδιο το πρόγραμμα γράφει το αρχείο στον δίσκο τη στιγμή που έρχεται νέα αποθήκευση (31/12)');
  {
    const realSync = fs.fsync; let begun = 0;
    fs.fsync = (fd, cb) => { begun++; setTimeout(() => realSync.call(fs, fd, cb), 2500); }; // (a slow disk)
    try {
      store.write('idio', { n: 1 }); store.write('idio', { n: 2 }); // (the second is flushed one second later)
      const t0 = Date.now(); while (!begun && Date.now() - t0 < 4000) await sleep(20);
      const t = Date.now(); let e = null; try { store.write('idio', { n: 3 }); } catch (x) { e = x; }
      ok(begun === 1 && !e && Date.now() - t < 400 && onDisk('idio').n === 3, 'η νέα αποθήκευση μπαίνει αμέσως: ούτε περιμένει τον εαυτό της ούτε χάνεται', `${begun} · ${Date.now() - t}ms · ${e && e.message}`);
    } finally { fs.fsync = realSync; }
  }

  section('Α · Διακοπή ρεύματος: το αρχείο έμεινε με μηδενικά, μισό ή άδειο');
  dailyCopy('2026-12-20', { decisions: { n: 20 } });
  dailyCopy('2026-12-21', { decisions: { n: 21 } });
  dailyCopy('2026-12-22', { decisions: zlib.gzipSync(Buffer.alloc(300)) }); // (a copy made after the damage: damaged too)
  for (const [what, bytes] of [['μηδενικά', Buffer.alloc(300)], ['μισό', Buffer.from('{"n":22,"list":[1,2,')], ['άδειο', Buffer.alloc(0)], ['μηδενικά στο τέλος', Buffer.concat([Buffer.from('{"n":22,"list":[1'), Buffer.alloc(64)])]]) {
    fs.writeFileSync(file('decisions'), bytes);
    store.forget('decisions');
    const got = store.read('decisions', { n: 0 });
    ok(got.n === 21 && onDisk('decisions').n === 21, `${what}: επανέρχεται από το νεότερο αντίγραφο που ανοίγει (21/12, όχι το χαλασμένο της 22/12)`, JSON.stringify(got));
  }
  ok(fs.readdirSync(store.dir()).filter((f) => f.startsWith('decisions.json.broken-')).length === 3, 'το χαλασμένο κρατιέται δίπλα (έως 3)', fs.readdirSync(store.dir()).join(' '));
  const e = await eventOf('DATA_REPAIRED');
  ok(e && /2026-12-21/.test(e.message), 'το λέει στα Συμβάντα, με τη μέρα του αντιγράφου', e && e.message);
  fs.writeFileSync(file('nocopy'), '{"a":');
  ok(JSON.stringify(store.read('nocopy', { d: 1 })) === '{"d":1}' && (await eventOf('DATA_DAMAGED')), 'χαλασμένο χωρίς κανένα αντίγραφο: ανοίγει άδειο, το χαλασμένο κρατιέται και το λέει');
  { // a big file read in slices
    const items = Array.from({ length: 1500 }, (_, i) => ({ id: i, t: 'προϊόν ' + i }));
    dailyCopy('2026-12-21', { decisions: { n: 21 }, bigone: { items } });
    fs.writeFileSync(file('bigone'), Buffer.concat([Buffer.from('{"items":[\n{"id":0}\n,{"id":1}\n'), Buffer.alloc(4096)]));
    const g = await store.readAsync('bigone', { items: [] }, () => new Promise((r) => setImmediate(r)));
    ok(g.items.length === 1500, 'το ίδιο για μεγάλο αρχείο που διαβάζεται σε φέτες', g.items.length);
  }
  ok(store.whole(Buffer.from(' {"a":1}\n')) && store.whole(Buffer.from('[\n]')) && store.whole(Buffer.from('12')) && store.whole(Buffer.from('null')) && store.whole(Buffer.from('"x"'))
    && !store.whole(Buffer.alloc(9)) && !store.whole(Buffer.from('{"a":1')) && !store.whole(Buffer.from('{"a":[1]')) && !store.whole(Buffer.alloc(0)), 'ο γρήγορος έλεγχος «ολόκληρο αρχείο» ξεχωρίζει σωστά');

  section('Α · Αρχείο που εξαφανίστηκε (καραντίνα antivirus)');
  dailyCopy('2026-12-23', { vanished: { keep: 7 }, decisions: { n: 23 } });
  const cp = require.resolve('../lib/store'); void cp;
  await sleep(5);
  store._forgetCopyNames();
  const w = store.read('vanished', { keep: 0 });
  ok(w.keep === 7 && fs.existsSync(file('vanished')) && (await eventOf('DATA_BROUGHT_BACK')), 'υπάρχει στο τελευταίο αντίγραφο αλλά λείπει από τον φάκελο: επανέρχεται και το λέει', JSON.stringify(w));
  ok(store.read('never-was', { a: 1 }).a === 1 && !fs.existsSync(file('never-was')), 'αρχείο που δεν υπήρξε ποτέ: η προεπιλογή, όπως πριν');

  section('Α · Ο δίσκος αρνείται την αποθήκευση (γεμάτος / κλειδωμένο αρχείο)');
  store.write('web-codes', { n: 0 });
  l = lock('renameSync', 'web-codes', 1e9, 'ENOSPC');
  store.updateSoon('web-codes', {}, (x) => { x.n = 1; }, 50);
  await sleep(150);
  ok(store.read('web-codes', {}).n === 1 && onDisk('web-codes').n === 0, 'το νέο αποτέλεσμα μένει στη μνήμη όσο ο δίσκος αρνείται (πριν: χανόταν με μία γραμμή στο log)', JSON.stringify(store.read('web-codes', {})));
  store.updateSoon('web-codes', {}, (x) => { x.m = 2; }, 50);
  await sleep(500);
  ok(await eventOf('SAVE_RETRY'), 'μετά από 3 αρνήσεις το λέει στα Συμβάντα');
  l.free();
  for (let i = 0; i < 60 && onDisk('web-codes').m !== 2; i++) await sleep(50);
  ok(onDisk('web-codes').n === 1 && onDisk('web-codes').m === 2, 'μόλις ο δίσκος δεχτεί, γράφονται όλα μόνα τους', JSON.stringify(onDisk('web-codes')));
  l = lock('renameSync', 'fixes', 1e9, 'EACCES');
  err = null; try { store.update('fixes', {}, (x) => { x.approved.new2 = 1; }); } catch (x) { err = x; }
  l.free();
  ok(err && !store.read('fixes', {}).approved.new2, 'μια έγκριση που δεν γράφτηκε λέγεται αμέσως ως σφάλμα (δεν φαίνεται ποτέ ως αποθηκευμένη)');

  section('Α · Πρώτα στον δίσκο, μετά στη θέση του παλιού');
  {
    const order = [];
    const rs = fs.fsyncSync, rn = fs.renameSync;
    fs.fsyncSync = (fd) => { order.push('fsync'); return rs.call(fs, fd); };
    fs.renameSync = (a, b) => { order.push('rename'); return rn.call(fs, a, b); };
    store.write('order-small', { a: 1 });
    store.write('order-big', { items: Array.from({ length: 700 }, (_, i) => i) });
    const first = order.join(',');
    order.length = 0;
    for (let i = 0; i < 50; i++) store.write('order-small', { a: i });
    const burst = order.filter((x) => x === 'fsync').length;
    fs.fsyncSync = rs; fs.renameSync = rn;
    ok(first === 'fsync,rename,fsync,rename', 'κάθε αποθήκευση γράφεται πραγματικά στον δίσκο πριν πάρει τη θέση του παλιού αρχείου (πριν: ποτέ)', first);
    ok(burst <= 1, `50 αποθηκεύσεις στη σειρά του ίδιου αρχείου: έως μία αναμονή του δίσκου (${burst}) — καμία καθυστέρηση στην έρευνα`);
  }

  section('Α · Επαναφορά αντιγράφου ενώ γράφεται ένα μεγάλο αρχείο');
  {
    const big = (tag) => ({ items: Array.from({ length: 40000 }, (_, i) => ({ i, tag, pad: 'x'.repeat(500) })) });
    store.write('bigsave', big('restored'));
    dailyCopy('2026-12-19', { bigsave: big('restored'), fixes: { approved: { only: 1 } } });
    let steps = 0;
    const p = store.writeAsync('bigsave', big('old'), async () => { if (++steps === 1) { store.restoreBackup('2026-12-19'); } await new Promise((r) => setImmediate(r)); });
    await p.catch(() => {});
    ok(steps > 0 && store.read('bigsave', {}).items[0].tag === 'restored' && onDisk('bigsave').items[0].tag === 'restored', 'η παλιά τιμή που γραφόταν δεν πατά ποτέ ό,τι επανήλθε', onDisk('bigsave').items[0].tag);
    ok(Object.keys(store.read('fixes', {}).approved).join() === 'only', 'τα υπόλοιπα αρχεία επανήλθαν κι αυτά');
    // a damaged file inside the copy: nothing is touched
    dailyCopy('2026-12-18', { fixes: { approved: { x: 1 } }, bigsave: zlib.gzipSync(Buffer.alloc(50)) });
    err = null; try { store.restoreBackup('2026-12-18'); } catch (x) { err = x; }
    ok(err && /bigsave/.test(err.message) && Object.keys(onDisk('fixes').approved).join() === 'only', 'αντίγραφο με χαλασμένο αρχείο: η επαναφορά δεν αρχίζει καν (ποτέ μισή)', err && err.message);
    let told = 0; const off = store.onWrite(() => { told++; });
    store.restoreBackup('2026-12-19'); off();
    ok(told >= 2, 'μετά την επαναφορά ειδοποιείται η αποθήκευση στη βάση (πριν: έμενε ως την επόμενη αλλαγή)', told);
  }
}

// ---------- B: the queue ----------
async function queue(kind, backend, delay) {
  const coord = require('../lib/coord');
  section(`Β · Ουρά (${kind}): «δουλεύω ακόμα» την ίδια στιγμή με αποτέλεσμα / «Σταμάτα» / αλλαγή λίστας`);
  coord.use(backend);
  coord.register('t', { label: 't', needs: {}, apply: async (j, r) => { await sleep(delay); return r; }, run: async () => 1 });
  const p = await coord.newPairing('x');
  const w = await coord.pair(p.code, 'PC', { types: ['t'], slots: 32, ramMB: 16000 });
  await coord.setMode(w.id, 'always');
  const N = 60;
  await Promise.all(Array.from({ length: N }, (_, i) => coord.enqueue('t', { i })));
  let got = [], back = 0, lost = 0, wrongAnswer = 0;
  while (got.length < N) {
    const g = await coord.claim(w.id, 32, null);
    if (!g.length) break;
    got = got.concat(g);
    await Promise.all(g.map(async (j, i) => {
      if (i % 2) {
        const c = coord.complete(w.id, j.id, 'k' + j.id, { ok: 1 }, j.attempt);
        await sleep(Math.random() * delay * 2);
        const [r] = await Promise.all([c, coord.heartbeat(w.id, j.id, { done: 1, total: 2, msg: 'm' }, [], null, j.attempt)]);
        const v = await coord.rawJob(j.id);
        if (v.status !== 'completed') back++;
        if (!r.ok) wrongAnswer++;
      } else {
        const b = coord.heartbeat(w.id, j.id, { done: 1, total: 2, msg: 'm' }, [], null, j.attempt);
        await sleep(Math.random() * delay);
        await Promise.all([coord.cancel(j.id), b]);
        const h = await coord.heartbeat(w.id, j.id, { done: 1, total: 2, msg: 'm' }, [], null, j.attempt);
        if (!h.cancel) lost++;
        await coord.complete(w.id, j.id, 'z' + j.id, {}, j.attempt);
      }
    }));
  }
  ok(got.length === N && back === 0 && wrongAnswer === 0, `καμία τελειωμένη εργασία δεν ξαναγυρνά σε «τρέχει» (${back}/${N / 2})`);
  ok(lost === 0, `κανένα «Σταμάτα» δεν χάνεται (${lost}/${N / 2})`);
  // products taken out of a waiting group while a computer takes that very group
  let twice = 0;
  for (let k = 0; k < 12; k++) {
    const j = await coord.enqueue('t', { items: [{ k: 'a' + k }, { k: 'b' + k }] });
    const [, g] = await Promise.all([sleep(Math.random() * delay * 3).then(() => coord.takeOutWaiting('t', ['a' + k])), coord.claim(w.id, 1, null)]);
    const v = await coord.rawJob(j.id);
    if (g.length && (v.status === 'queued' || v.workerId !== w.id)) twice++;
    if (g.length) await coord.complete(w.id, g[0].id, 'x' + k, {}, g[0].attempt);
    else for (const x of await coord.claim(w.id, 5, null)) await coord.complete(w.id, x.id, 'y' + x.id, {}, x.attempt);
  }
  ok(twice === 0, `εργασία που μόλις δόθηκε δεν ξαναμπαίνει στη σειρά (δεν γίνεται δύο φορές) (${twice}/12)`);
  // the mode a person chose, while the computer says «I am here» all the time
  let undone = 0;
  for (let k = 0; k < 10; k++) {
    if (backend._dropWorkers) backend._dropWorkers();
    const mode = k % 2 ? 'always' : 'off';
    await Promise.all([coord.hello(w.id, { types: ['t'], slots: 32, ramMB: 16000, boot: k + 1 }), coord.setMode(w.id, mode), coord.hello(w.id, { types: ['t'], slots: 32, ramMB: 16000, freeMB: k })]);
    if (backend._dropWorkers) backend._dropWorkers();
    if ((await coord.workersView()).find((x) => x.id === w.id).mode !== mode) undone++;
  }
  ok(undone === 0, `«Άνοιξε» / «Σταμάτα» υπολογιστή: δεν το αναιρεί ποτέ ένα «είμαι εδώ» που ερχόταν εκείνη τη στιγμή (${undone}/10)`);
  // a long intake of a result: the sweep never takes the job away meanwhile
  coord.register('slow', { label: 'slow', needs: {}, apply: async () => { await sleep(400); return 1; }, run: async () => 1 });
  await coord.hello(w.id, { types: ['t', 'slow'], slots: 32, ramMB: 16000 });
  await coord.setMode(w.id, 'always');
  const sj = await coord.enqueue('slow', {});
  const [sg] = await coord.claim(w.id, 1, ['slow']);
  const raw = await coord.rawJob(sj.id); raw.leaseUntil = Date.now() - 1000; raw.beatAt = Date.now(); await backend.save(raw, { light: true });
  const cp = coord.complete(w.id, sg.id, 'slow1', {}, sg.attempt);
  await sleep(100); await coord.sweep();
  const cr = await cp;
  ok(cr.ok && (await coord.rawJob(sj.id)).status === 'completed', 'αποτέλεσμα που αργεί να μπει (μεγάλος κατάλογος): η εργασία δεν φεύγει στο μεταξύ', JSON.stringify(cr));
  // the disk / database refuses for a moment while a result is taken in: the computer is asked to send it again
  let refuse = true;
  coord.register('once', { label: 'once', needs: {}, apply: async () => { if (refuse) throw Object.assign(new Error('EPERM: locked'), { code: 'EPERM' }); return 5; }, run: async () => 1 });
  await coord.hello(w.id, { types: ['once'], slots: 32, ramMB: 16000 });
  const oj = await coord.enqueue('once', {});
  const [og] = await coord.claim(w.id, 1, ['once']);
  let e1 = null; try { await coord.complete(w.id, og.id, 'o1', {}, og.attempt); } catch (x) { e1 = x; }
  refuse = false;
  const r2 = await coord.complete(w.id, og.id, 'o1', {}, og.attempt);
  ok(e1 && e1.status === 503 && r2.ok && (await coord.rawJob(oj.id)).result === 5, 'ο δίσκος αρνήθηκε για μια στιγμή: το αποτέλεσμα ξαναστέλνεται και μπαίνει (πριν: η έρευνα πεταγόταν ως «απέτυχε»)', e1 ? e1.message : 'χωρίς σφάλμα ' + JSON.stringify(r2));
}

// ---------- C: the database ----------
const PG = process.env.COORD_PG || '';
async function database() {
  if (!PG) { section('Γ · Βάση: παραλείπεται (χωρίς COORD_PG)'); return; }
  const db = require('../lib/db');
  const pool = await db.connect(PG);
  await db.reset(pool);
  const q = pool.query.bind(pool);
  const slow = { query: async (...a) => { await sleep(6 + Math.random() * 12); const r = await q(...a); await sleep(6 + Math.random() * 6); return r; } };
  const be = db.coordBackend(slow);
  be._dropWorkers = () => db._dropWorkers(slow);
  await queue('PostgreSQL, με την καθυστέρηση του Supabase', be, 40);
  await db.reset(pool);

  section('Γ · Βάση: τα δεδομένα του PC και της βάσης');
  const NAMES = ['durable-a.json', 'durable-b.json'];
  for (const n of NAMES) await db.docDelete(pool, n);
  const run = (dir, script) => {
    const r = spawnSync(process.execPath, ['-e', `(async()=>{const fs=require('fs'),path=require('path');const store=require(${JSON.stringify(path.join(APP, 'lib/store'))});store.init();const P=require(${JSON.stringify(path.join(APP, 'lib/pgsave'))});const F=(n)=>path.join(process.env.SFK_DATA,n);${script}})().then(()=>process.exit(0),(e)=>{console.error(e);process.exit(1);})`], { encoding: 'utf8', timeout: 60000, env: Object.assign({}, process.env, { SFK_DATA: dir, APPDATA: path.join(dir, 'cfg'), SFK_DATABASE_URL: PG, SFK_GITHUB_DATA: '', SFK_GITHUB_TOKEN: '' }) });
    if (r.status !== 0) console.log(r.stdout, r.stderr);
    try { return JSON.parse((r.stdout.match(/^@@(.*)$/m) || [])[1]); } catch (_) { return {}; }
  };
  const inDb = async (n) => { const d = await db.docGet(pool, n); return d ? d.text : null; };
  const dir = path.join(tmp, 'pc'); fs.mkdirSync(dir, { recursive: true });
  run(dir, `await P.restore();store.write('durable-a',{n:1,list:[1,2,3]});store.write('durable-b',{b:1});await P.save('τέλος',{force:true});console.log('@@{}');`);
  ok(await inDb('durable-a.json') === '{"n":1,"list":[1,2,3]}', 'αρχή: τα δεδομένα είναι και στη βάση');
  // the power went: the same size, only zeros — with the old time kept, and with a new one
  for (const keepTime of [true, false]) {
    const f = path.join(dir, 'durable-a.json');
    const st = fs.statSync(f);
    fs.writeFileSync(f, Buffer.alloc(st.size)); if (keepTime) fs.utimesSync(f, st.atime, st.mtime);
    const a = run(dir, `await P.restore();const here=store.read('durable-a',{});await P.save('τέλος',{force:true});await P.save('τέλος',{force:true});console.log('@@'+JSON.stringify({here}));`);
    const d = await inDb('durable-a.json');
    ok(a.here && a.here.n === 1 && d === '{"n":1,"list":[1,2,3]}', `διακοπή ρεύματος (${keepTime ? 'ίδια ώρα αρχείου' : 'νέα ώρα'}): το χαλασμένο του PC δεν γράφεται στη βάση — το καλό της βάσης επανέρχεται στο PC (πριν: η βάση έπαιρνε τα μηδενικά)`, JSON.stringify({ a, d }));
  }
  // damaged while the program runs
  const b = run(dir, `await P.restore();store.read('durable-a',{});fs.writeFileSync(F('durable-a.json'),Buffer.alloc(40));store.write('durable-b',{b:2});await P.save('αλλαγές');await P.save('αλλαγές');console.log('@@'+JSON.stringify({disk:fs.readFileSync(F('durable-a.json'),'utf8')}));`);
  ok(b.disk === '{"n":1,"list":[1,2,3]}' && await inDb('durable-a.json') === '{"n":1,"list":[1,2,3]}' && await inDb('durable-b.json') === '{"b":2}', 'χαλασμένο όσο το πρόγραμμα τρέχει: δεν στέλνεται ποτέ, ξαναγράφεται από τη μνήμη, τα άλλα αρχεία συνεχίζουν', JSON.stringify(b));
  // the file disappears while the program runs (in memory / not in memory)
  const c = run(dir, `await P.restore();store.read('durable-a',{});fs.unlinkSync(F('durable-a.json'));fs.unlinkSync(F('durable-b.json'));await P.save('αλλαγές');await P.save('αλλαγές');console.log('@@'+JSON.stringify({a:fs.existsSync(F('durable-a.json'))&&store.read('durable-a',{}),b:fs.existsSync(F('durable-b.json'))&&store.read('durable-b',{})}));`);
  ok(await inDb('durable-a.json') && await inDb('durable-b.json'), 'αρχείο που έλειψε από τον φάκελο ΔΕΝ σβήνεται από τη βάση (πριν: σβηνόταν)');
  ok(c.a && c.a.n === 1 && c.b && c.b.b === 2, '…και επανέρχεται στον φάκελο (από τη μνήμη ή από τη βάση)', JSON.stringify(c));
  // a real change of this PC still goes up as always
  const d2 = run(dir, `await P.restore();store.write('durable-a',{n:5});P.flushKnown();console.log('@@{}');`); void d2;
  run(dir, `await P.restore();await P.save('τέλος',{force:true});console.log('@@{}');`);
  ok(await inDb('durable-a.json') === '{"n":5}', 'μια πραγματική αλλαγή του PC που δεν πρόλαβε, ανεβαίνει στην επόμενη εκκίνηση όπως πριν', await inDb('durable-a.json'));
  for (const n of NAMES) await db.docDelete(pool, n);
  await pool.end();
}

// ---------- D: requests that make no sense ----------
async function requests() {
  section('Δ · Αιτήματα που δεν στέκουν: απάντηση αμέσως, ποτέ σιωπή');
  const net = require('net');
  const port = 20000 + Math.floor(Math.random() * 20000);
  const dir = path.join(tmp, 'srv'); fs.mkdirSync(dir, { recursive: true });
  const srv = spawn(process.execPath, [path.join(APP, 'server.js')], { env: Object.assign({}, process.env, { SFK_DATA: dir, APPDATA: path.join(dir, 'cfg'), SFK_MODE: 'server', SFK_PORT: String(port), PORT: String(port), SFK_HOST: '127.0.0.1', SFK_NO_OPEN: '1', SFK_NO_AUTOSYNC: '1', SFK_LOCAL: '', SFK_DATABASE_URL: '' }), stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', (x) => { log += x; }); srv.stderr.on('data', (x) => { log += x; });
  const raw = (text, ms) => new Promise((res) => {
    const s = net.connect(port, '127.0.0.1'); let out = '';
    const t = setTimeout(() => { s.destroy(); res(out || '(σιωπή)'); }, ms || 3000);
    s.on('connect', () => s.write(text)); s.on('data', (x) => { out += x; if (/\r\n\r\n/.test(out)) { clearTimeout(t); s.destroy(); res(out); } }); s.on('error', () => { clearTimeout(t); res('(σφάλμα)'); }); s.on('close', () => { clearTimeout(t); res(out || '(έκλεισε)'); });
  });
  const line = (p, h) => `GET ${p} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${h || ''}Connection: close\r\n\r\n`;
  try {
    let up = false;
    for (let i = 0; i < 150 && !up; i++) { up = /^HTTP\/1\.1 200/.test(await raw(line('/healthz'), 500)); if (!up) await sleep(100); }
    ok(up, 'ο server απαντά', log.slice(-400));
    for (const [what, text] of [['GET //', line('//')], ['GET ///x', line('///x')], ['χαλασμένο %', line('/%E0%A4%A')], ['χαλασμένο cookie', line('/api/session', 'Cookie: sfk_sid=%E0%A4%A; x=%\r\n')], ['χαλασμένη εξαγωγή', line('/api/export/%E0%A4%A', 'Cookie: a=%\r\n')], ['χαλασμένη διεύθυνση API', line('/api/%ZZ')], ['σώμα που δεν είναι JSON', `POST /api/login HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: 5\r\nConnection: close\r\n\r\n{"a":`]]) {
      const r = await raw(text);
      ok(/^HTTP\/1\.1 [2-4]\d\d/.test(r), `${what}: ${r.split('\r\n')[0]}`);
    }
    ok(/^HTTP\/1\.1 200/.test(await raw(line('/healthz'))) && srv.exitCode === null, 'ο server συνεχίζει κανονικά μετά');
    ok(!/UnhandledPromise|unhandledRejection|uncaught/i.test(log), 'κανένα σφάλμα που ξέφυγε', log.slice(-500));
  } finally { srv.kill(); }
}

// ---------- E: reading the shops ----------
async function shops() {
  const http = require('http');
  process.env.SFK_ALLOW_PRIVATE = '1';
  Object.assign(process.env, { SFK_GENTLE_FLOOR_MS: '90', SFK_GENTLE_SLOW_MS: '2000', SFK_GENTLE_WAITS: '20,150,200', SFK_GENTLE_TIMEOUT_MS: '400' });
  const catalog = require('../lib/catalog'), gently = require('../lib/gently'), settings = require('../lib/settings');
  const prod = (id) => ({ id, name: 'ΠΡΟΪΟΝ ' + id, sku: 'S' + id, type: 'simple', prices: { price: '1000', regular_price: '1000', sale_price: '1000', currency_minor_unit: 2, currency_code: 'EUR' }, images: [], categories: [{ id: 1 }], permalink: 'https://x/p/' + id, is_in_stock: true, is_purchasable: true, variations: [], parent: 0 });
  /** A little WooCommerce. o.answer(q) → { ms, status, body, headers, never } for each page of products. */
  const shop = async (pages, answer) => {
    const st = { now: 0, max: 0, log: [], server: null, base: '' };
    st.server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x'), page = Number(u.searchParams.get('page') || 1), cats = /categories/.test(u.pathname), feat = u.searchParams.get('featured') === 'true', variation = u.searchParams.get('type') === 'variation';
      const products = /store\/v1\/products$/.test(u.pathname) && !feat && !variation;
      st.now++; const e = { t: Date.now(), page, products, with: st.now, end: 0 }; st.log.push(e);
      const done = () => { st.now--; e.end = Date.now(); };
      res.on('close', done);
      const a = answer({ page, products, cats, variation, st, e }) || {};
      if (a.never) return;
      setTimeout(() => {
        if (res.destroyed) return;
        const list = cats ? [{ id: 1, name: 'Κ', slug: 'k', parent: 0, count: 1 }] : feat || variation ? [] : Array.from({ length: 100 }, (_, i) => prod(page * 1000 + i));
        res.writeHead(a.status || 200, Object.assign({ 'content-type': a.body ? 'text/html' : 'application/json', 'x-wp-total': String(products ? pages * 100 : list.length), 'x-wp-totalpages': String(products ? pages : 1) }, a.headers || {}));
        res.end(a.body || JSON.stringify(list));
      }, a.ms == null ? 15 : a.ms);
    });
    await new Promise((r) => st.server.listen(0, '127.0.0.1', r));
    st.base = 'http://127.0.0.1:' + st.server.address().port;
    st.close = () => { st.server.closeAllConnections(); st.server.close(); };
    return st;
  };
  const use = (sf) => { const s = settings.all(); settings.save(Object.assign({}, s, { syncVariations: false, sites: Object.assign({}, s.sites, { sf: Object.assign({}, s.sites.sf, { url: sf }) }) })); };
  const job = () => ({ lines: [], log(x) { this.lines.push(x); }, progress() {}, cancelled: () => false });

  section('Ε · Ανάγνωση καταστήματος που αρχίζει να αργεί (23/12: το specialforces.gr σταμάτησε να απαντά στη σελίδα 76)');
  {
    let slowMax = 0;
    const s = await shop(24, ({ page, products, st }) => { if (products && page >= 10 && page <= 15) { slowMax = Math.max(slowMax, st.now); return { ms: 250 }; } return { ms: 15 }; });
    gently.begin(s.base);
    const said = [];
    const r = await catalog.fetchAll(s.base, 'products', '', { onSlow: (ms) => said.push('slow'), onFast: () => said.push('fast') });
    const P = s.log.filter((x) => x.products).sort((a, b) => a.t - b.t);
    const slow = P.filter((x) => x.page >= 12 && x.page <= 15);
    const rests = slow.map((x) => { const next = P.find((y) => y.t > x.t); return next ? next.t - x.end : 1e9; });
    ok(r.items.length === 2400 && said.join() === 'slow,fast', 'διαβάζεται ολόκληρο, και η οθόνη λέει πότε αργεί και πότε συνήλθε', r.items.length + ' ' + said);
    ok(slow.every((x) => x.with === 1), 'μόλις αργήσει: μία σελίδα τη φορά (όχι δύο μαζί)', slow.map((x) => x.with).join());
    ok(rests.every((x) => x >= 200), `και παύση όση η απάντηση ανάμεσα στις σελίδες (${rests.join(', ')} ms για απαντήσεις 250 ms)`);
    s.close();
  }
  section('Ε · Κατάστημα που σταματά να απαντά στη μέση');
  {
    let dead = false;
    const s = await shop(30, ({ page, products }) => { if (products && page >= 6) dead = true; return dead ? { never: true } : { ms: 15 }; });
    use(s.base);
    store.write('catalog-sf', { syncedAt: '2026-12-01T00:00:00Z', source: 'api', products: [{ id: 7, name: 'ΠΑΛΙΟ', type: 'simple', cats: [], images: [], variations: [], price: 5 }], categories: [], info: {} });
    catalog.readStarted('sf', true);
    const j = job();
    let err = null; try { await catalog.syncSite('sf', j, { full: true }); } catch (e) { err = e; }
    catalog.readEnded('sf', null, err, false);
    const after = s.log.filter((x) => x.products && x.page >= 6).length;
    await sleep(700);
    const later = s.log.filter((x) => x.products && x.page >= 6).length;
    ok(err && err.down && /παύσεις/.test(err.message), 'σταματά και το λέει καθαρά', err && err.message);
    ok(after <= 5 && later === after, `σε κατάστημα που έχει πέσει στέλνει ${after} αιτήσεις, μία τη φορά, και μετά καμία (πριν: 6, δύο μαζί, χωρίς παύση)`, after + ' → ' + later);
    ok(store.read('catalog-sf', {}).products[0].name === 'ΠΑΛΙΟ', 'ο προηγούμενος κατάλογος μένει όπως ήταν');
    ok(j.lines.some((x) => /παύση/i.test(x)), 'οι παύσεις φαίνονται στην εργασία');
    s.close();
  }
  {
    let n = 0;
    const s = await shop(8, ({ page, products }) => (products && page === 4 && n++ < 2 ? { status: 500, body: '<h1>Error</h1>' } : { ms: 10 }));
    gently.begin(s.base);
    const r = await catalog.fetchAll(s.base, 'products', '', {});
    ok(r.items.length === 800 && n === 3, 'ένα στιγμιαίο σφάλμα του καταστήματος: μετά από παύση η ίδια σελίδα, τίποτα δεν χάνεται', r.items.length + ' ' + n);
    s.close();
  }
  {
    const H = require('../lib/http'); let begun = 0;
    let e1 = null; try { await H.pool(Array.from({ length: 40 }, (_, i) => i), 2, async (i) => { begun++; await sleep(5); if (i === 3) throw new Error('σελίδα 3'); }); } catch (e) { e1 = e; }
    await sleep(300);
    ok(e1 && begun <= 6, `όταν μια σελίδα αποτύχει οριστικά, δεν ξεκινά καμία άλλη (${begun} από 40· πριν: διαβάζονταν όλες για έναν κατάλογο που δεν θα φυλαγόταν)`, begun);
  }
  section('Ε · Site σε αναστολή («Suspended Domain», όπως το stratiotikaeidi.gr στις 23/12)');
  {
    const s = await shop(3, () => ({ status: 503, headers: { server: 'cloudflare', 'cf-ray': 'abc-ATH', 'retry-after': '86400' }, body: '<!doctype html><html><head><title>Suspended Domain</title><style>*{margin:0}</style></head><body><h1>This domain is suspended</h1></body></html>' }));
    use(s.base);
    catalog.readStarted('sf', true);
    const t0 = Date.now();
    let err = null; try { await catalog.syncSite('sf', job(), { full: true }); } catch (e) { err = e; }
    catalog.readEnded('sf', null, err, false);
    ok(err && err.suspended && /σε αναστολή/.test(err.message) && !/Cloudflare/.test(err.message), 'λέει «σε αναστολή» και πού λύνεται (πριν: «μπλοκ του Cloudflare»)', err && err.message);
    ok(s.log.length === 1 && Date.now() - t0 < 1500, `μία αίτηση, αμέσως (πριν: 3 αιτήσεις και 4 λεπτά αναμονή) — ${s.log.length}`);
    const task = require('../lib/dashboard').build().tasks.find((t) => /αναστολή/.test(t.title));
    ok(task && task.level === 'critical', 'φαίνεται πρώτο στη σελίδα «Σήμερα»', JSON.stringify(task));
    ok(store.read('catalog-sf', {}).products[0].name === 'ΠΑΛΙΟ', 'ο κατάλογος που είχε διαβαστεί κρατιέται');
    s.close();
    const H = require('../lib/http'), hdr = (o) => ({ get: (k) => o[k] || null, keys: () => Object.keys(o)[Symbol.iterator]() });
    ok(!H.cloudflareOf(503, '<h1>Briefly unavailable for scheduled maintenance.</h1>', hdr({ server: 'cloudflare' })) && H.cloudflareOf(503, '<title>Just a moment...</title>', hdr({ server: 'cloudflare' })).kind === 'challenge', 'συντήρηση του ίδιου του site δεν λέγεται «μπλοκ του Cloudflare»· ο έλεγχος του Cloudflare ναι');
    ok(!H.suspendedOf('<title>Suspenders for tactical trousers</title><p>our site</p>') && H.suspendedOf('<title>Account Suspended</title>') && !H.suspendedOf('<title>404</title>'), 'ένα προϊόν «suspenders» δεν είναι αναστολή');
  }
  section('Ε · «Μόνο του κάθε 12 ώρες», και όσο το πρόγραμμα μένει ανοιχτό');
  {
    const now = Date.now(), ago = (h) => new Date(now - h * 36e5).toISOString();
    const due = (synced, read) => { store.write('catalog-meta', { sf: { syncedAt: synced, source: 'api' }, st: { syncedAt: ago(1), source: 'api' } }); store.write('sync-status', { sf: read }); const real = catalog.summary; void real; return catalog.syncDue(now).includes('sf'); };
    store.forget('catalog-sf'); store.forget('catalog-st');
    ok(due(ago(13), { state: 'ok', endedAt: ago(13) }) && !due(ago(11), { state: 'ok', endedAt: ago(11) }), 'μετά από 12 ώρες ναι, νωρίτερα όχι');
    ok(!due(ago(30), { state: 'failed', fails: 1, endedAt: ago(0.5) }) && due(ago(30), { state: 'failed', fails: 1, endedAt: ago(1.1) }) && !due(ago(30), { state: 'failed', fails: 4, endedAt: ago(7) }) && due(ago(30), { state: 'failed', fails: 4, endedAt: ago(8.1) }), 'μετά από αποτυχία: 1 ώρα, 2, 4, 8, έως 12');
    ok(!due(ago(90), { state: 'failed', suspended: true, fails: 1, endedAt: ago(11) }) && due(ago(90), { state: 'failed', suspended: true, fails: 1, endedAt: ago(12.1) }), 'σε αναστολή: δύο φορές τη μέρα');
    ok(!due(ago(30), { state: 'cancelled', endedAt: ago(2) }) && due(ago(30), { state: 'failed', interrupted: true, endedAt: ago(0.01) }) && !due(ago(30), { state: 'running', startedAt: ago(0.1) }), 'αν τη σταμάτησες εσύ περιμένει· αν κόπηκε από επανεκκίνηση συνεχίζει αμέσως');
    // the real server, left open: the reading comes by itself
    const s = await shop(2, () => ({ ms: 5 }));
    const dir = path.join(tmp, 'open'); fs.mkdirSync(dir, { recursive: true });
    const W = (n, v) => fs.writeFileSync(path.join(dir, n + '.json'), JSON.stringify(v));
    const set = settings.all();
    W('settings', Object.assign({}, set, { syncVariations: false, sites: { sf: Object.assign({}, set.sites.sf, { url: s.base }), st: Object.assign({}, set.sites.st, { url: s.base }) } }));
    const cat = (h) => ({ syncedAt: ago(h), syncStartedAt: ago(h), lastFullAt: ago(h), engine: 2, mode: 'full', source: 'api', withVariations: false, products: [{ id: 7, name: 'ΠΑΛΙΟ', type: 'simple', sku: '', brand: '', cats: [], catNames: [], images: [], variations: [], price: 5, regular: 5, slug: 'a', url: 'https://x/p/7' }], categories: [], info: { seo: 'x' } });
    W('catalog-sf', cat(20)); W('catalog-st', cat(1));
    W('sync-status', { sf: { state: 'failed', fails: 1, endedAt: new Date(Date.now() - 36e5 + 7000).toISOString() } });
    const port = 20000 + Math.floor(Math.random() * 20000);
    const srv = spawn(process.execPath, [path.join(APP, 'server.js')], { env: Object.assign({}, process.env, { SFK_DATA: dir, APPDATA: path.join(dir, 'cfg'), SFK_MODE: 'server', SFK_PORT: String(port), PORT: String(port), SFK_HOST: '127.0.0.1', SFK_NO_OPEN: '1', SFK_AUTOSYNC_LOOK_MS: '300', SFK_DATABASE_URL: '' }), stdio: ['ignore', 'pipe', 'pipe'] });
    let log = ''; srv.stdout.on('data', (x) => { log += x; }); srv.stderr.on('data', (x) => { log += x; });
    await sleep(4000);
    const early = s.log.length;
    let read = null;
    for (let i = 0; i < 120 && !(read && read.sf.state === 'ok'); i++) { await sleep(100); try { read = JSON.parse(fs.readFileSync(path.join(dir, 'sync-status.json'), 'utf8')); } catch (_) { /* being written */ } }
    ok(early === 0 && read && read.sf.state === 'ok' && read.sf.fails === 0, 'πραγματικός server που μένει ανοιχτός: η ανάγνωση έρχεται μόνη της στην ώρα της (πριν: μόνο όταν άνοιγε το πρόγραμμα)', JSON.stringify({ early, read, log: log.slice(-300) }));
    srv.kill(); s.close();
  }
}

// ---------- F: the files of the corrections ----------
async function files() {
  section('ΣΤ · Αρχεία διορθώσεων: κανένα δεν σβήνει, τα παλιά δεν ξαναδίνονται (B212)');
  const settings = require('../lib/settings'), catalog = require('../lib/catalog'), fixes = require('../lib/fixes'), old = require('../lib/oldexports'), dashboard = require('../lib/dashboard');
  const P = (id, o) => Object.assign({ id, name: 'ΦΑΚΟΣ FENIX E' + id, type: 'simple', sku: '', ean: '', price: 50, regular: 50, sale: 0, cats: [1], images: ['https://x/' + id + '.jpg'], desc: '<p>' + 'κείμενο '.repeat(20) + '</p>', short: 'σύντομη', brand: 'FENIX', attrs: [], inStock: true, slug: 'p' + id, link: 'https://x/p' + id }, o);
  const write = (list) => store.write('catalog-sf', { syncedAt: new Date(Date.now() + 1000).toISOString(), source: 'api', engine: 2, products: list, categories: [{ id: 1, name: 'ΦΑΚΟΙ', parent: 0, slug: 'fakoi', count: 9 }], info: {} });
  write([P(1), P(2), P(3), P(4), P(5, { sku: 'ZX-900' })]);
  catalog.invalidate && catalog.invalidate();
  // two products, the same code and the same EAN — approved in the same afternoon, the site has neither yet
  fixes.setManual('sf', 1, 'sku', 'PD35-V3', 'owner'); fixes.setManual('sf', 2, 'sku', 'pd35-V3', 'owner');
  fixes.setManual('sf', 3, 'gtin', '4006381333931', 'owner'); fixes.setManual('sf', 4, 'gtin', '4006381333931', 'owner');
  fixes.setManual('sf', 5, 'name', 'ΦΑΚΟΣ FENIX PD40R', 'owner');
  const g = fixes.exportGate('sf');
  const why = (pid) => (g.blocked.find((x) => x.pid === pid) || {}).why || '';
  ok(/και για το προϊόν #2/.test(why(1)) && /και για το προϊόν #1/.test(why(2)), 'ο ίδιος κωδικός σε δύο προϊόντα του ίδιου αρχείου: δεν μπαίνει κανένα, λέει ποιο άλλο τον έχει', JSON.stringify(g.blocked.map((x) => x.why)));
  ok(/και για το προϊόν #4/.test(why(3)) && /και για το προϊόν #3/.test(why(4)), 'το ίδιο EAN σε δύο προϊόντα: το ίδιο');
  // (B213) the whole list worked out again (every night, after every reading): the approvals must still be there
  fixes.invalidate(); let again = fixes.compute().items.filter((c) => c.status === 'approved');
  ok([1, 2].every((i) => again.some((c) => c.pid === i && c.field === 'sku')) && [3, 4].every((i) => again.some((c) => c.pid === i && c.field === 'gtin')), 'ό,τι ενέκρινε άνθρωπος δεν χάνεται ποτέ από τη λίστα, ούτε όταν δύο προϊόντα πήραν τον ίδιο κωδικό', JSON.stringify(again.map((c) => c.pid + c.field)));
  const saved = [];
  let n = 0;
  fixes.setManual('sf', 2, 'sku', 'PD35-V2', 'owner');
  let err = '';
  try { fixes.exportFile('sf', 'owner', { save: () => { if (n++) throw new Error('δίσκος γεμάτος'); return { name: 'a' }; } }); } catch (e) { err = e.message; }
  ok(/δίσκος/.test(err) && fixes.compute().items.filter((c) => c.site === 'sf' && c.status === 'exported').length === 0, 'το δεύτερο από τα αρχεία δεν σώθηκε: καμία αλλαγή δεν σημειώνεται «στο αρχείο»', err);
  const r = fixes.exportFile('sf', 'owner', { save: (name, csv) => { fs.writeFileSync(store.exportPath(name), csv); saved.push(name); return { name }; } });
  ok(r.files.length === 2 && saved.length === 2 && saved.every((x, i) => new RegExp('^diorthoseis-sf-' + (i + 1) + '-apo-2-').test(x)), 'δύο είδη αλλαγών → δύο αρχεία με αρίθμηση', saved.join());
  // a file of before: titles for some, prices for others, in one file
  const OLD = 'diorthoseis-sf-20261220-101500.csv';
  fs.writeFileSync(store.exportPath(OLD), '\uFEFFID,Name,Regular price,Categories\r\n1,ΤΙΤΛΟΣ,,\r\n2,,60.00,\r\n77,,,ΦΑΚΟΙ\r\n');
  const t = new Date(Date.now() - 864e5); fs.utimesSync(store.exportPath(OLD), t, t);
  const l = await old.scan();
  ok(l.length === 1 && l[0].name === OLD && l[0].columns.join() === 'Name,Regular price,Categories', 'το παλιό αρχείο αναγνωρίζεται, τα νέα όχι', JSON.stringify(l.map((x) => x.name)));
  write([P(1, { price: 0, regular: 0 }), P(2, { name: '' }), P(3), P(4), P(5)]);
  const v = old.view();
  ok(v.hurt.map((x) => x.id + ' ' + x.what).join() === '1 χωρίς τιμή,2 χωρίς τίτλο,77 δεν φαίνεται πια στο site', 'λέει ποια προϊόντα του ίσως άδειασαν — και μόνο αυτά', JSON.stringify(v.hurt));
  const task = () => dashboard.build().tasks.find((x) => x.action && x.action.kind === 'old-exports');
  ok(task() && task().level === 'critical' && /^3 προϊόντα/.test(task().title), '«Σήμερα» το βάζει πρώτο', JSON.stringify(task()));
  old.acknowledge('owner');
  ok(!task() && fs.existsSync(store.exportPath(OLD)), '«Το είδα»: δεν ξαναρωτά, το αρχείο μένει στη θέση του');
  // through the real program: the old file is refused, a new one is given
  const port = 20000 + Math.floor(Math.random() * 20000);
  const srv = spawn(process.execPath, [path.join(APP, 'server.js')], { env: Object.assign({}, process.env, { SFK_PORT: String(port), PORT: String(port), SFK_HOST: '127.0.0.1', SFK_NO_OPEN: '1', SFK_NO_AUTOSYNC: '1' }) });
  let log = ''; srv.stdout.on('data', (x) => { log += x; }); srv.stderr.on('data', (x) => { log += x; });
  try {
    const base = 'http://127.0.0.1:' + port;
    let page = '';
    for (let i = 0; i < 150 && !page; i++) { try { page = await (await fetch(base + '/')).text(); } catch (_) { await sleep(100); } }
    const token = (page.match(/[?&"'=]([a-f0-9]{24,})/) || [])[1] || '';
    const get = async (n2) => { const x = await fetch(base + '/api/export/' + encodeURIComponent(n2) + '?t=' + token); return { s: x.status, t: await x.text() }; };
    const a = await get(OLD), b = await get(saved[0]);
    ok(a.s === 409 && /σβην|έσβηνε/.test(a.t) && b.s === 200 && /^\uFEFF?ID,/.test(b.t), 'το πρόγραμμα δεν ξαναδίνει το παλιό αρχείο (409, με τον λόγο) και δίνει το νέο', JSON.stringify([a.s, a.t.slice(0, 120), b.s, b.t.slice(0, 40), token.length, log.slice(-200)]));
  } finally { srv.kill(); }
}

(async () => {
  const only = process.argv.slice(2);
  const want = (k) => !only.length || only.includes(k);
  if (want('disk')) await disk();
  if (want('queue')) await queue('αρχεία', require('../lib/coord-store').fileBackend(), 20);
  if (want('db')) await database();
  if (want('http')) await requests();
  if (want('shops')) await shops();
  if (want('files')) await files();
  console.log(`\n${passes} ok, ${fails} failed`);
  try { store.flushSoon(); } catch (_) { /* nothing waits */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* temp */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
