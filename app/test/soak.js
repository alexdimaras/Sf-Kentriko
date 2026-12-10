'use strict';
// SF Κέντρο — (10/12/2026, R4 του risk-based πλάνου) Δοκιμή αντοχής της ουράς (lib/coord.js) με τυχαίους αλλά
// επαναλήψιμους γύρους (seed): πολλοί υπολογιστές ζητούν ΤΑΥΤΟΧΡΟΝΑ (και με αναμονή στη γραμμή, D-10c), τελειώνουν,
// αποτυγχάνουν, δίνουν πίσω, «πεθαίνουν» στη μέση και ξαναγυρνούν με αργοπορημένο αποτέλεσμα, στέλνουν το ίδιο
// αποτέλεσμα δύο φορές, και ο server «ξαναξεκινά» (νέα σύνδεση στη βάση). Μετά από κάθε γύρο ελέγχονται οι κανόνες:
//   • καμία εργασία σε δύο υπολογιστές ταυτόχρονα · κάθε αποτέλεσμα γράφεται ΜΙΑ φορά
//   • αργοπορημένο αποτέλεσμα από υπολογιστή που έχασε την εργασία: απορρίπτεται
//   • καμία εργασία «assigned/running» πέρα από 2 μισθώσεις χωρίς heartbeat
//   • στο τέλος: όλες τελειωμένες (completed / failed), καμία χαμένη, καμία κολλημένη
// Με COORD_PG=postgres://… τρέχει πάνω σε πραγματική PostgreSQL (όπως στο CI), αλλιώς με τα αρχεία.
//   node test/soak.js [γύροι] [seed]
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-soak-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

const ROUNDS = Number(process.argv[2]) || 120;
let seed = Number(process.argv[3]) || 20261210;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

let fails = 0, passes = 0;
function ok(cond, name, detail) { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); }
const section = (t) => console.log('\n' + t);

const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const later = (ms) => { skew += ms; };
const LEASE = 90000;

async function makeBackend() {
  if (process.env.COORD_PG) { const db = require(APP + '/lib/db'); const pool = await db.connect(process.env.COORD_PG); return { b: db.coordBackend(pool), pool, db }; }
  return { b: require(APP + '/lib/coord-store').fileBackend() };
}

(async () => {
  const store = require(APP + '/lib/store'); store.init();
  const coord = require(APP + '/lib/coord');
  let be = await makeBackend();
  if (be.db) await be.db.reset(be.pool);
  coord.use(be.b);
  const pools = be.pool ? [be.pool] : [];

  const applied = new Map(); // job id → times its result was written
  coord.register('soak.a', { label: 'Δοκιμή Α', maxAttempts: 3, apply: (j, r) => { applied.set(j.id, (applied.get(j.id) || 0) + 1); return { v: r.v }; } });
  coord.register('soak.b', { label: 'Δοκιμή Β (βαριά)', maxAttempts: 2, needs: { ramMB: 8000 }, apply: (j, r) => { applied.set(j.id, (applied.get(j.id) || 0) + 1); return { v: r.v }; } });

  section(`Ουρά υπό πίεση: ${ROUNDS} γύροι, ${process.env.COORD_PG ? 'PostgreSQL' : 'αρχεία'}, seed ${seed}`);
  const workers = [];
  for (const [name, ram, slots] of [['PC-1', 16000, 3], ['PC-2', 16000, 2], ['PC-3', 4000, 2], ['PC-4', 12000, 1]]) {
    const c = await coord.newPairing('soak');
    const w = await coord.pair(c.code, name, { cpus: 8, ramMB: ram, slots });
    workers.push({ id: w.id, name, ram, held: new Map(), dead: 0, ghosts: [] });
  }
  const ids = [];
  for (let i = 0; i < 160; i++) ids.push((await coord.enqueue(i % 5 === 0 ? 'soak.b' : 'soak.a', { i }, { dedupKey: 'soak:' + i, auto: i % 3 === 0, priority: i % 7 === 0 ? 1 : 0 })).id);
  ok(new Set(ids).size === 160, '160 εργασίες στη σειρά, χωρίς διπλές');

  const stats = { claims: 0, completes: 0, dupes: 0, lateRefused: 0, lateAccepted: 0, failsSent: 0, releases: 0, crashes: 0, restarts: 0, doubleHeld: 0, stuck: 0 };
  let added = 160;

  async function round(r, drain) {
    // 1 · everyone asks at the same moment (some wait on the line a little)
    const alive = workers.filter((w) => !w.dead);
    const got = await Promise.all(alive.map((w) => (rnd() < 0.3 ? coord.waitClaim(w.id, 3, null, {}, 30) : coord.claim(w.id, 3))));
    alive.forEach((w, k) => { for (const j of got[k]) { stats.claims++; w.held.set(j.id, j.attempt); } });
    // no job in the hands of two computers
    const owner = new Map();
    for (const w of workers) for (const id of w.held.keys()) { if (owner.has(id)) stats.doubleHeld++; owner.set(id, w.id); }
    // 2 · each computer does something with each job it holds
    for (const w of alive) {
      for (const [id, att] of [...w.held]) {
        const x = rnd();
        if (drain || x < 0.55) {
          const res = await coord.complete(w.id, id, 'k-' + id + '-' + att, { v: att }, att);
          if (res.ok) stats.completes++;
          if (!drain && rnd() < 0.2) { const again = await coord.complete(w.id, id, 'k-' + id + '-' + att, { v: att }, att); if (again.ok) stats.dupes++; }
          w.held.delete(id);
        } else if (x < 0.65) { await coord.fail(w.id, id, 'δοκιμαστική αποτυχία', true, att); stats.failsSent++; w.held.delete(id); }
        else if (x < 0.72) { await coord.release(w.id, id, att, 'δοκιμή: δίνει πίσω', 0); stats.releases++; w.held.delete(id); }
        else await coord.heartbeat(w.id, id, { done: 1, total: 2, msg: 'δουλεύει' }, null, null, att);
      }
    }
    // 3 · a computer dies in the middle (keeps its jobs as ghosts, to send them late when it comes back)
    if (!drain && rnd() < 0.08) {
      const w = pick(alive);
      if (w) { stats.crashes++; w.dead = 4 + Math.floor(rnd() * 4); w.ghosts = [...w.held]; w.held.clear(); }
    }
    // 4 · the server restarts now and then (a new connection to the database; the queue goes on)
    if (!drain && rnd() < 0.05) {
      stats.restarts++;
      coord.flush(); // (what the program does when it closes: server.js flushLocal)
      be = await makeBackend();
      if (be.pool) pools.push(be.pool);
      coord.use(be.b);
    }
    // 5 · new work keeps coming
    if (!drain && rnd() < 0.3) { for (let i = 0; i < 3; i++) { added++; await coord.enqueue('soak.a', { i: added }, { dedupKey: 'soak:' + added }); } }
    // 6 · time goes on, the queue sweeps
    later(30000);
    await coord.sweep();
    for (const w of workers) if (w.dead && --w.dead === 0) {
      // back: its late results must be refused when the job went to someone else
      for (const [id, att] of w.ghosts) {
        const j = await coord.rawJob(id);
        const lost = !j || j.workerId !== w.id || j.attempts !== att;
        const res = await coord.complete(w.id, id, 'late-' + id + '-' + att, { v: -1 }, att);
        if (lost && res.ok) stats.lateAccepted++;
        if (lost && !res.ok) stats.lateRefused++;
      }
      w.ghosts = [];
    }
    // 7 · no job holds on for more than 2 leases without a «still working»
    for (const j of await be.b.live()) if ((j.status === 'assigned' || j.status === 'running') && Date.now() - (j.beatAt || 0) > 2 * LEASE + 30000) stats.stuck++;
    void r;
  }

  for (let r = 0; r < ROUNDS; r++) await round(r, false);
  // drain: everyone alive, everyone finishes what it gets
  for (const w of workers) { w.dead = 0; w.ghosts = []; }
  let left = Infinity, n = 0;
  for (; n < 200 && left > 0; n++) {
    await round(n, true);
    left = (await coord.live()).length;
    if (left) later(60000); // (jobs waiting for their «again later» time)
  }
  const all0 = [];
  for (const id of ids) all0.push(await coord.rawJob(id));
  // (the file queue keeps only the newest 300 finished jobs: an older finished one is no longer there — PostgreSQL keeps all)
  const pruned = all0.filter((j) => !j).length;
  ok(!process.env.COORD_PG ? pruned === 0 || added > 300 : pruned === 0, 'καμία εργασία δεν χάθηκε από τη βάση' + (pruned ? ` (${pruned} παλιές τελειωμένες καθαρίστηκαν: η ουρά αρχείων κρατά τις 300 νεότερες)` : ''), String(pruned));
  const all = all0.filter(Boolean);

  console.log('  ' + JSON.stringify(stats));
  ok(stats.doubleHeld === 0, 'καμία εργασία σε δύο υπολογιστές ταυτόχρονα (και με ταυτόχρονα αιτήματα)', String(stats.doubleHeld));
  ok([...applied.values()].every((v) => v === 1), 'κάθε αποτέλεσμα γράφτηκε ΜΙΑ φορά (και όταν στάλθηκε δύο φορές)', JSON.stringify([...applied].filter((x) => x[1] !== 1).slice(0, 5)));
  ok(stats.lateAccepted === 0 && stats.lateRefused > 0, 'αργοπορημένα αποτελέσματα από υπολογιστή που έχασε την εργασία: όλα απορρίφθηκαν', JSON.stringify([stats.lateRefused, stats.lateAccepted]));
  ok(stats.stuck === 0, 'καμία εργασία κολλημένη πάνω από 2 μισθώσεις χωρίς heartbeat', String(stats.stuck));
  ok(left === 0, `η ουρά άδειασε (${n} γύροι εκκαθάρισης)`, String(left));
  ok(all.every((j) => j && (j.status === 'completed' || j.status === 'failed')), 'όλες οι αρχικές εργασίες τελείωσαν (completed / failed), καμία χαμένη', JSON.stringify(all.filter((j) => !j || !['completed', 'failed'].includes(j.status)).slice(0, 3).map((j) => j && [j.id, j.status])));
  ok(all.filter((j) => j.status === 'completed').every((j) => applied.get(j.id) === 1) && all.filter((j) => j.status === 'failed').every((j) => !applied.get(j.id)), 'ολοκληρωμένη = ένα γραμμένο αποτέλεσμα · αποτυχημένη = κανένα');
  ok(all.filter((j) => j.status === 'failed').every((j) => j.attempts >= j.maxAttempts), 'αποτυχία μόνο αφού εξαντλήθηκαν οι προσπάθειες', JSON.stringify(all.filter((j) => j.status === 'failed' && j.attempts < j.maxAttempts).slice(0, 3).map((j) => [j.id, j.attempts, j.maxAttempts])));
  ok(all.filter((j) => j.type === 'soak.b' && j.status === 'completed').every((j) => j.workerName !== 'PC-3'), 'η βαριά εργασία ποτέ στον υπολογιστή με λίγη μνήμη (PC-3)');
  ok(stats.restarts > 0 && stats.crashes > 0, 'ο γύρος είχε και επανεκκινήσεις server και «θανάτους» υπολογιστών', JSON.stringify([stats.restarts, stats.crashes]));

  for (const p of pools) { try { await p.end(); } catch (_) { /* fine */ } }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* fine */ }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); console.log(`\n${passes} ok, ${fails + 1} failed`); process.exit(1); });
