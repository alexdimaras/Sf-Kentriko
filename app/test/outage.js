'use strict';
// SF Κέντρο — the database away for hours (25/12, B218): the work goes on from this PC, the computers keep their settings,
// and everything returns to the database by itself. With COORD_PG the database is a real PostgreSQL whose door is closed.
const os = require('os'), fs = require('fs'), path = require('path');
process.env.SFK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-outage-'));
process.env.SFK_ALLOW_PRIVATE = '1';
const APP = path.join(__dirname, '..');
const store = require(APP + '/lib/store'); store.init();
const db = require(APP + '/lib/db'), coord = require(APP + '/lib/coord');
const { fileBackend } = require(APP + '/lib/coord-store'), { create } = require(APP + '/lib/coord-safe');
let passes = 0, fails = 0;
const ok = (c, n, d) => { if (c) passes++; else fails++; console.log((c ? '  ok   ' : '  FAIL ') + n + (c || d === undefined ? '' : ' — ' + d)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REFUSE = 'ECIRCUITBREAKER: too many authentication failures';

/** A database in memory with the same calls (when there is no PostgreSQL here). */
function memory() {
  const jobs = new Map(), workers = new Map(), c = (x) => (x ? JSON.parse(JSON.stringify(x)) : null);
  const live = (j) => ['queued', 'assigned', 'running'].includes(j.status);
  return (pool) => {
    const q = (f) => async (...a) => { await pool.query('x'); return f(...a); };
    return { kind: 'postgres',
      save: q((j) => { jobs.set(j.id, c(j)); return true; }), job: q((id) => c(jobs.get(id))), findByKey: q((k) => c([...jobs.values()].filter((j) => j.dedupKey === k))),
      live: q(() => c([...jobs.values()].filter(live))), byWorker: q((id) => c([...jobs.values()].filter((j) => j.workerId === id && live(j)))), recent: q((n) => c([...jobs.values()].slice(0, n))),
      takeNext: q((f, take) => { const j = c([...jobs.values()].find((x) => x.status === 'queued' && f(x))); if (!j) return null; take(j); jobs.set(j.id, c(j)); return j; }),
      worker: q((id) => c(workers.get(id))), workers: q(() => c([...workers.values()])), workerByHash: q((h) => c([...workers.values()].find((w) => w.tokenHash === h))), saveWorker: q((w) => { workers.set(w.id, c(w)); }) };
  };
}
/**
 * (25/12, B222) the database silent at the start («Connection terminated due to connection timeout»): the data of the PC
 * (lib/pgsave.js), through a door in front of the real PostgreSQL that takes the call and never answers.
 */
async function savedAgain(real) {
  console.log('\nΗ βάση δεν απαντά στο άνοιγμα: «Ξανά», επιστροφή, τίποτα χαμένο (PostgreSQL)');
  const net = require('net');
  const u = new URL(process.env.COORD_PG);
  const gate = { open: false, calls: 0 }, socks = new Set();
  const srv = net.createServer((s) => {
    gate.calls++; socks.add(s); s.on('error', () => {}); s.on('close', () => socks.delete(s));
    if (!gate.open) return; // (silence)
    const t = net.connect(Number(u.port) || 5432, u.hostname); t.on('error', () => s.destroy()); t.on('close', () => s.destroy()); s.on('close', () => t.destroy()); s.pipe(t); t.pipe(s);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const via = new URL(process.env.COORD_PG); via.hostname = '127.0.0.1'; via.port = srv.address().port;
  Object.assign(process.env, { SFK_DATABASE_URL: via.toString(), SFK_DB_CONNECT_MS: '200', SFK_DB_RESTORE_WAIT_MS: '10', SFK_GITHUB_DATA: '', SFK_GITHUB_TOKEN: '' });
  const P = require(APP + '/lib/pgsave');
  const inDb = async (n) => { const d = await db.docGet(real, n); return d ? JSON.parse(d.text) : null; };
  const until = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return true; await sleep(50); } return false; };
  const NAMES = ['outage-a.json', 'outage-b.json'];
  for (const n of NAMES) await db.docDelete(real, n);
  await db.docPut(real, 'outage-a.json', '{"v":"db"}', 0, 'test');
  // the start: no answer
  await P.restore().catch(() => {});
  ok(P.status().blocked && P.status().error, 'no answer at the start: nothing is written to the database before it was read');
  ok(/δεν απάντησε/.test(P.status().error) && !/\.\.|[a-z] Ξανα/.test(P.status().error), 'the reason in Greek words', P.status().error);
  store.write('outage-b', { v: 'pc' });
  // «Ξανά» while it is still silent: a real try, and the truth
  let n = gate.calls;
  let r = await P.save('χειροκίνητα');
  ok(gate.calls > n && r && r.error, '«Ξανά» asks the database at once (before: the old error, without a try)', JSON.stringify([gate.calls - n, r]));
  n = gate.calls;
  await Promise.all([P.save('χειροκίνητα'), P.save('χειροκίνητα'), P.save('χειροκίνητα')]);
  ok(gate.calls - n === 1, 'three clicks together = one try', String(gate.calls - n));
  // it answers again, and «Ξανά» is pressed; a change still waits in memory (writeSoon)
  gate.open = true;
  store.writeSoon('outage-a', { v: 'person' }, 60000);
  r = await P.save('χειροκίνητα');
  ok(r && !r.error && !P.status().blocked && !P.status().error, '«Ξανά» when the database is back: saved at once, no 5 minutes', JSON.stringify([r, P.status().error]));
  ok((await inDb('outage-b.json') || {}).v === 'pc', 'what changed on the PC meanwhile is in the database');
  ok(store.read('outage-a', {}).v === 'person' && (await inDb('outage-a.json') || {}).v === 'person', 'a change still in memory is not thrown away by the reading (before: lost)', JSON.stringify([store.read('outage-a', {}), await inDb('outage-a.json')]));
  // nobody presses anything: the queue finds the database (every 30″) → the saving goes on with it
  await P._again();
  gate.open = false; for (const s of socks) s.destroy();
  await P.restore().catch(() => {});
  store.write('outage-b', { v: 'later' });
  gate.open = true;
  const clock = Date.now; Date.now = () => clock() + 31000; // (half a minute later)
  await P.poolNow().catch(() => {});
  Date.now = clock;
  ok(await until(async () => !P.status().blocked && (await inDb('outage-b.json') || {}).v === 'later'), 'the queue finds the database: the saving returns with it, alone (before: up to 5′ later)', JSON.stringify(P.status().error));
  for (const x of NAMES) await db.docDelete(real, x);
  await P._again(); srv.close(); for (const s of socks) s.destroy();
}
(async () => {
  console.log('\nΗ βάση δεν απαντά: παύσεις στις προσπάθειες');
  {
    let asked = 0, down = true;
    const p = db.guard({ query: async () => { asked++; if (down) throw new Error(REFUSE); return { rows: [] }; } });
    for (let i = 0; i < 200; i++) await p.query('x').catch(() => {});
    ok(asked === 1 && db.resting(p) && db.downMs(p) >= 0, 'refused: 200 questions of the program = 1 question to the database', String(asked));
    const e = await p.query('x').catch((x) => x);
    ok(db.isDown(e) && /ECIRCUITBREAKER/.test(e.message), 'the others are told at once, with the real reason', e.message);
    ok(db.waitOf(1) === 4000 && db.waitOf(30) === 300000, 'the pause: 4″, longer each time, never over 5′');
    down = false; const t = Date.now; Date.now = () => t() + 10000; await p.query('x'); Date.now = t;
    ok(!db.resting(p) && db.downMs(p) === 0, 'one answer: everything as before');
    ok(!db.isDown(Object.assign(new Error('syntax error'), { code: '42601' })) && !db.isDown(Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' })), 'a mistake in a question or a slow answer is not «the database is away»');
  }

  console.log('\nΟ δίσκος της βάσης γεμίζει (25/12, B223)');
  {
    let ro = true, wrote = 0; const asked = [];
    const p = db.guard({ query: async (s) => { asked.push(s); if (/transaction_read_only/.test(s)) return { rows: [{ ro: ro ? 'on' : 'off' }] }; if (/^UPDATE/.test(s)) { if (ro) throw Object.assign(new Error('cannot execute UPDATE in a read-only transaction'), { code: '25006' }); wrote++; } return { rows: [] }; } });
    const e = await p.query('UPDATE x').catch((x) => x), t = Date.now;
    ok(db.isDown(e) && db.resting(p), 'the database takes no writes: known from the first refusal', e.message);
    Date.now = () => t() + 6e5; const e2 = await p.query('SELECT 1').catch((x) => x);
    ok(db.isDown(e2) && /γέμισε ο δίσκος/.test(e2.message) && db.resting(p), 'a reading that works does not mean it is well — and the reason is said in plain words', e2.message);
    ro = false; Date.now = () => t() + 2e6; await p.query('UPDATE x'); Date.now = t;
    ok(wrote === 1 && !db.resting(p) && db.downMs(p) === 0, 'it takes writes again: everything as before');
    ok(db.isDown(Object.assign(new Error('could not extend file "base/1": No space left on device'), { code: '53100' })), 'full disk (53100): the same');
    const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'parts', 'pgroom.js')], { env: Object.assign({}, process.env, { SFK_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-room-')) }), encoding: 'utf8', timeout: 60000 });
    let o = {}; try { o = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch (_) { o = { crashed: r.stdout + r.stderr }; }
    ok(Object.keys(o).length === 14 && !o.crashed, 'every check of what goes to the database ran', Object.keys(o).length + ' ' + (o.crashed || ''));
    for (const [k, v] of Object.entries(o)) ok(v === true, k, v);
  }

  console.log(`\nΗ βάση πέφτει ενώ δουλεύει, και επιστρέφει (${process.env.COORD_PG ? 'PostgreSQL' : 'στη μνήμη'})`);
  let real = null, make;
  if (process.env.COORD_PG) { real = await db.connect(process.env.COORD_PG); await db.reset(real); make = (p) => db.coordBackend(p); } else make = memory();
  const door = { shut: false, asked: 0 };
  const newPool = () => db.guard({ query: async (...a) => { door.asked++; if (door.shut) throw new Error(REFUSE); return real ? real.query(...a) : { rows: [] }; } });
  let pool = newPool();
  const told = [];
  const boot = () => create({ file: fileBackend(), waitMs: 0, poolNow: async () => pool, make, tell: (s, c) => told.push(c) });
  // (an old list of computers on this PC's disk, as it was on 25/12)
  store.write('coord-workers', [{ id: 'w-old', name: 'ΠΑΛΙΟΣ', tokenHash: 'x', caps: {}, mode: 'off', lastSeen: '2026-11-30T10:00:00.000Z' }]);
  coord.register('t.work', { label: 'δοκιμή', run: async () => 1, apply: async () => 1 });
  let q = boot(); await q.start(); coord.use(q);
  const caps = { cpus: 12, cpuModel: 'TEST-CPU', types: ['t.work'], slots: 4 };
  const w = { id: 'w-pc', name: 'ΚΕΝΤΡΙΚΟ', tokenHash: 'h-pc', caps, mode: 'always', when: { full: true }, perf: 'boost', lastSeen: new Date().toISOString(), online: true, createdAt: new Date().toISOString() };
  await q.saveWorker(w); await q.workers(); await sleep(50);
  ok(q.status().mode === 'database' && !(await q.workers()).some((x) => x.id === 'w-old'), 'the database answers: its list of computers, not the old one of the disk');
  const a = await coord.enqueue('t.work', { n: 1 }, {}), b = await coord.enqueue('t.work', { n: 2 }, {});
  const got = await coord.claim('w-pc', 1); await q.live();
  ok(got.length === 1, 'one of two jobs is given out');
  door.shut = true;
  await q.job('any'); // (the list on the screen may be a second old: the first real question finds the door closed)
  const list = await coord.workersView();
  const me = list.find((x) => x.id === 'w-pc');
  ok(q.status().mode === 'local' && me && me.mode === 'always' && me.perf === 'boost' && me.when.full, 'the database goes away: the computer is still there, switched on, with its settings (before: «new», stopped)', JSON.stringify([q.status(), list]));
  ok((await coord.live()).length === 2, 'its two jobs are still there');
  const g0 = (Array.isArray(got) ? got[0] : got);
  const done = await coord.complete('w-pc', g0.id, 'idem-1', {}, g0.attempt);
  const g2 = await coord.claim('w-pc', 1);
  ok(done.ok && g2.length === 1 && g2[0].id !== g0.id, 'the work goes on: a result is taken in, the next job is given', JSON.stringify([done, g2.length]));
  const before = door.asked;
  for (let i = 0; i < 50; i++) { await coord.live(); await q.tryBack(); }
  ok(door.asked - before <= 1, 'meanwhile the database is not asked again and again', String(door.asked - before));
  await coord.setPerf('w-pc', 'gentle');
  // the program closes and opens during the outage
  q.flush(); pool = newPool(); q = boot(); await q.start(); coord.use(q);
  ok(q.status().mode === 'local' && (await coord.workersView()).some((x) => x.id === 'w-pc' && x.mode === 'always' && x.perf === 'gentle') && (await coord.live()).length === 1, 'a restart during the outage: the same computer, switched on, and its job', JSON.stringify([q.status(), await coord.workersView()]));
  const fresh = await coord.enqueue('t.work', { n: 3 }, {});
  await coord.newPairing('test').then((p) => coord.pair(p.code, 'ΔΕΥΤΕΡΟΣ', { cpus: 4, cpuModel: 'B' }));
  door.shut = false; pool = newPool();
  await Promise.all([q.tryBack(), coord.enqueue('t.work', { n: 4 }, {})]);
  const pg = make(pool), ws = await pg.workers(), pc = ws.find((x) => x.id === 'w-pc');
  ok(q.status().mode === 'database' && pc && pc.mode === 'always' && pc.perf === 'gentle', 'the database is back: the queue returns to it by itself, with what was changed meanwhile', JSON.stringify([q.status(), pc]));
  ok(ws.some((x) => x.name === 'ΔΕΥΤΕΡΟΣ') && !ws.some((x) => x.id === 'w-old'), 'a computer paired meanwhile is there; the month-old line of the disk is not');
  ok((await pg.job(g0.id)).status === 'completed' && !!(await pg.job(fresh.id)) && (await pg.live()).length === 3, 'the finished job is finished there too, the new ones wait there (also one that came during the move)', JSON.stringify((await pg.live()).map((j) => [j.payload, j.status])));
  ok(told.filter((x) => x === 'DB_BACK').length === 1 && told.includes('DB_AWAY'), 'said once: away, back', told.join());
  // as on 25/12: this PC was paired again (stopped) under the older version, which left no record
  await pg.saveWorker(Object.assign({}, pc, { id: 'w-pc2', name: 'ΓΡΑΦΕΙΟ', tokenHash: 'h2', caps: { cpus: 8, cpuModel: 'C' }, mode: 'always' }));
  store.write('coord-workers', [{ id: 'w-new', name: 'ΓΡΑΦΕΙΟ', tokenHash: 'h3', caps: { cpus: 8, cpuModel: 'C' }, mode: 'off', lastSeen: new Date().toISOString(), createdAt: new Date().toISOString() }]);
  pool = newPool(); q = boot(); await q.start(); coord.use(q);
  if (real) db._dropWorkers(pool);
  const v = (await coord.workersView()).filter((x) => x.name === 'ΓΡΑΦΕΙΟ');
  ok(v.length === 1 && v[0].id === 'w-new' && v[0].mode === 'always', 'a computer paired again during the outage: one line, with the settings it had', JSON.stringify(v));
  void a; void b;
  if (real) await savedAgain(real);
  if (real) { await db.reset(real); await real.end(); }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
