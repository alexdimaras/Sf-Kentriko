'use strict';
// The queue's rows in PostgreSQL (25/12, B223): the same answers with a small part of the bytes, and old finished jobs that
// leave. Run by test/db.js on a real PostgreSQL (COORD_PG). `pool.query` only: any PostgreSQL will do.
module.exports = async function pgqueue(db, pool0, ok) {
  let bytes = 0;
  const pool = { query: async (t, p) => { const r = await pool0.query(t, p); bytes += JSON.stringify(r.rows || []).length; return r; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await db.reset(pool);
  const b = db.coordBackend(pool), other = db.coordBackend({ query: pool.query }); // (two programs on one database)
  const items = Array.from({ length: 40 }, (_, i) => ({ k: 'sf:' + i, name: 'ΠΡΟΪΟΝ '.repeat(12) + i }));
  const J = (i, o) => Object.assign({ id: 'q' + i, type: 't', status: 'queued', priority: 0, auto: false, dedupKey: 'k' + i, workerId: '', leaseUntil: 0, attempts: 0, createdAt: new Date(1e12 + i * 1000).toISOString(), completedAt: null, payload: { items }, result: null, log: [], progress: { done: 0 } }, o);
  const sorted = (l) => JSON.stringify(l.slice().sort((x, y) => (x.id < y.id ? -1 : 1)));
  for (let i = 0; i < 30; i++) await b.save(J(i));
  bytes = 0; const l1 = await other.live(); const first = bytes;
  await sleep(1100); bytes = 0; const l2 = await other.live(); const again = bytes;
  ok(l1.length === 30 && sorted(l1) === sorted(l2) && again < first / 50, `the jobs in line read again: only what changed comes (${Math.round(first / 1e3)} KB → ${Math.round(again / 100) / 10} KB)`, `${first} → ${again}`);
  l2[0].payload.items = []; await sleep(1100);
  ok((await other.live()).every((j) => j.payload.items.length === 40), 'what a caller changes on its copy never reaches the memory of rows');

  const t = await b.takeNext((j) => j.id === 'q3', (j) => { j.status = 'running'; j.workerId = 'w'; j.attempts = 1; }, { types: ['t'] });
  ok(t && t.id === 'q3' && (await other.job('q3')).status === 'running' && !(await other.takeNext((j) => j.id === 'q3', () => {}, { types: ['t'] })), 'a job taken is seen by the other program at once, and never given twice');
  t.progress = { done: 5 }; t.log = ['α'];
  await b.save(t, { light: true, log: true });
  bytes = 0; const j3 = await b.job('q3');
  ok(j3.progress.done === 5 && j3.log[0] === 'α' && j3.payload.items.length === 40 && bytes < 300, '«still working»: known without the whole job coming back', bytes);
  const o3 = await other.job('q3'); o3.progress = { done: 9 }; await other.save(o3, { light: true });
  ok((await b.job('q3')).progress.done === 9, 'what another program wrote is seen at once');
  // (another program writes between the reading and the «still working»: its change is not hidden by the memory)
  const o4 = await other.job('q3'); o4.payload = { items: [], other: 1 }; await other.save(o4);
  t.progress = { done: 11 }; await b.save(t, { light: true });
  const m = await b.job('q3');
  ok(m.progress.done === 11 && m.payload.other === 1, 'a light save over another program\'s newer row: both changes stand', JSON.stringify(m).slice(0, 120));
  ok(await b.save(Object.assign({}, t, { attempts: 7 }), { light: true }) === false, 'a light save of another try is refused as before');
  Object.assign(t, { status: 'completed', completedAt: new Date().toISOString(), result: { big: 'x'.repeat(5000) } }); await b.save(t);
  await b.save(J(3000, { dedupKey: 'k3', status: 'completed', completedAt: new Date(Date.now() - 864e5).toISOString() }));
  ok((await other.findByKey('k3'))[0].id === 'q3' && (await other.findByKey('k3')).length === 2, 'the last finished one of the same work comes first');
  await b.save(J(3001, { dedupKey: 'k3' }));
  ok((await other.findByKey('k3'))[0].id === 'q3001', 'the one still in line comes before the finished ones');
  const light = await b.recent(50, true), full = await b.recent(50);
  ok(light.every((j) => j.result === undefined && j.log === undefined) && full.find((j) => j.id === 'q3').result.big.length === 5000, 'the screens\' light list and the full one never mix');
  const q4 = await b.job('q4'); q4.status = 'cancelled';
  ok(await b.save(q4, { ifStatus: 'running' }) === false && (await b.job('q4')).status === 'queued', 'ifStatus: refused, and the memory keeps the real row');

  for (let i = 100; i < 1000; i++) await pool0.query('INSERT INTO jobs (id, type, status, created_at, completed_at, data) VALUES ($1, $4, $5, $2, $2, $3)', ['q' + i, new Date(Date.now() - (i < 900 ? 9 : 1) * 864e5 + i * 1000).toISOString(), J(i, { payload: {} }), 't', 'completed']);
  const n = await db.pruneJobs(pool, { pause: 0 });
  const left = (await pool0.query(`SELECT count(*)::int AS c, (count(*) FILTER (WHERE status = 'queued'))::int AS q FROM jobs`)).rows[0];
  ok(n === 602 && left.c - left.q === 300 && left.q === 30, 'finished jobs over 3 days leave; the last 300 and everything in line stay', JSON.stringify([n, left]));
  ok(await db.pruneJobs(pool, { pause: 0 }) === 0 && (await b.job('q3')).status === 'completed', 'again: nothing more to take');
  const r = await db.room(pool);
  ok(r.dataMB > 0 && r.level === 'ok', 'how full the database is: data and its journal', JSON.stringify(r));
  await db.reset(pool);
};
