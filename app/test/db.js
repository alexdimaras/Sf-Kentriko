'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// the little shops of the tests run on this machine: the program may open private addresses here (never in use)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — the shared database (lib/db.js): versions of documents, no lost writes. Needs COORD_PG=postgres://…
// (skipped without it: npm test runs it only where a PostgreSQL is there).
const path = require('path');
const APP = path.join(__dirname, '..');
let fails = 0, passes = 0;
const ok = (c, n, d) => { if (c) passes++; else fails++; console.log((c ? '  ok   ' : '  FAIL ') + n + (c || d === undefined ? '' : ' — ' + d)); };
(async () => {
  if (!process.env.COORD_PG) { console.log('\nΒάση δεδομένων: παραλείπεται (δεν υπάρχει COORD_PG)\n\n0 ok, 0 failed'); return; }
  console.log('\nΒάση δεδομένων: εκδόσεις, καμία χαμένη εγγραφή');
  const db = require(APP + '/lib/db');
  const pool = await db.connect(process.env.COORD_PG);
  await db.docDelete(pool, 'test-doc.json');
  const v1 = await db.docPut(pool, 'test-doc.json', '{"a":1}', 0, 'alex');
  ok(v1 === 1, 'a new document starts at version 1');
  let err = null; try { await db.docPut(pool, 'test-doc.json', '{"a":9}', 0, 'maria'); } catch (e) { err = e; }
  ok(err && err.conflict, 'a second «new» with the same name is refused (no silent overwrite)');
  const v2 = await db.docPut(pool, 'test-doc.json', '{"a":2}', 1, 'alex');
  ok(v2 === 2, 'a change made from version 1 becomes version 2');
  err = null; try { await db.docPut(pool, 'test-doc.json', '{"a":3}', 1, 'maria'); } catch (e) { err = e; }
  ok(err && err.conflict && err.have === 2 && /άλλαξε στο μεταξύ/.test(err.message), 'a change made from an older version is refused: the newer one is not lost', err && err.message);
  const got = await db.docGet(pool, 'test-doc.json');
  ok(got.text === '{"a":2}' && got.version === 2, 'what is kept is the newer change');
  const big = Buffer.from(JSON.stringify({ products: Array.from({ length: 20000 }, (_, i) => ({ id: i, name: 'ΠΡΟΪΟΝ ' + i, desc: 'κείμενο '.repeat(20) })) }));
  const r = await db.docPutRaw(pool, 'test-big.json', big, 0, 'test');
  const back = await db.docGetRaw(pool, 'test-big.json');
  ok(back.buf.equals(big) && r.gz < big.length / 5, `a big file goes in compressed and comes back the same (${Math.round(big.length / 1e6)} MB → ${Math.round(r.gz / 1e3)} KB)`);
  await db.docDelete(pool, 'test-doc.json'); await db.docDelete(pool, 'test-big.json');
  await db.audit(pool, 'alex', 'δοκιμή', 'x', { n: 1 });
  ok((await db.auditList(pool, 5)).some((a) => a.action === 'δοκιμή'), 'the audit log keeps actions');
  ok((await db.size(pool)) > 0, 'the size of the database can be shown (free plan: 500 MB)');
  // (2/12 [CRIT] «η αποθήκευση είναι σταματημένη: statement timeout») a start brings ONLY what changed in the database;
  // after a failed reading it recovers by itself, never replacing what changed here meanwhile
  {
    const os = require('os'), fs = require('fs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-pgk-'));
    await db.docDelete(pool, 'pgk-a.json');
    await db.docPut(pool, 'pgk-a.json', '{"v":1}', 0, 'test');
    const script = `
      const fs = require('fs'), path = require('path');
      const P = require(${JSON.stringify(APP + '/lib/pgsave')}), db = require(${JSON.stringify(APP + '/lib/db')});
      (async () => {
        const f = path.join(process.env.SFK_DATA, 'pgk-a.json');
        fs.writeFileSync(f, '{"v":1}'); // (already here, the same file: the first start does not bring it again)
        const r1 = await P._restoreOnce();
        const m1 = fs.statSync(f).mtimeMs;
        await new Promise((x) => setTimeout(x, 50));
        const r2 = await P._restoreOnce();
        const same = fs.statSync(f).mtimeMs === m1;
        const pool = await db.connect(process.env.SFK_DATABASE_URL);
        await db.docPut(pool, 'pgk-a.json', '{"v":2}', 1, 'other');
        await P._restoreOnce();
        const got2 = fs.readFileSync(f, 'utf8');
        const t = Date.now();
        await new Promise((x) => setTimeout(x, 30));
        fs.writeFileSync(f, '{"v":"mine"}');
        await db.docPut(pool, 'pgk-a.json', '{"v":3}', 2, 'other');
        await P._restoreOnce({ keepAfter: t });
        const got3 = fs.readFileSync(f, 'utf8');
        console.log(JSON.stringify({ skipped1: r1.skipped, skipped2: r2.skipped, files: r2.files, same, got2, got3, known: fs.existsSync(path.join(process.env.SFK_DATA, '.pg-known')) }));
        process.exit(0);
      })().catch((e) => { console.log(JSON.stringify({ error: e.message })); process.exit(1); });`;
    const out = require('child_process').spawnSync(process.execPath, ['-e', script], { env: Object.assign({}, process.env, { SFK_DATABASE_URL: process.env.COORD_PG, SFK_DATA: dir }), encoding: 'utf8', timeout: 120000 });
    let res = {}; try { res = JSON.parse(String(out.stdout).trim().split('\n').pop()); } catch (_) { res = { raw: out.stdout + out.stderr }; }
    ok(res.known && res.skipped2 >= 1 && res.skipped2 === res.files && res.same, 'δεύτερο ξεκίνημα: ΚΑΝΕΝΑ αρχείο δεν ξανακατεβαίνει (πριν: όλα, ~100 MB κάθε φορά)', JSON.stringify(res));
    ok(res.skipped1 >= 1, 'πρώτο ξεκίνημα (χωρίς μνήμη εκδόσεων): ό,τι υπάρχει ήδη ίδιο εδώ δεν ξανακατεβαίνει', JSON.stringify(res));
    ok(res.got2 === '{"v":2}', 'ό,τι άλλαξε στη βάση (νέα έκδοση) κατεβαίνει', JSON.stringify(res));
    ok(res.got3 === '{"v":"mine"}', 'ανάκαμψη μετά από αποτυχία: ό,τι άλλαξε εδώ στο μεταξύ μένει (δεν το σβήνει το παλιό της βάσης)', JSON.stringify(res));
    await db.docDelete(pool, 'pgk-a.json');
  }
  // the health check of «Σύστημα» (audit 23/11): the database proved by a real question and a test write read back
  {
    const health = require(APP + '/lib/health');
    const r = await health.probeDb(pool);
    ok(r.level === 'ok' && /γράφει και διαβάζει/.test(r.text) && r.evidence.ping >= 0, 'health: the database answers (SELECT 1), a test write is read back the same → ΟΚ', JSON.stringify(r));
    ok(!(await db.docList(pool)).some((d) => /\.json$/.test(d.name) && /health/.test(d.name)), 'the test document is never one of the data files (not brought to the folder, not in the backup)');
    const broken = { query: async () => { throw new Error('connect ECONNREFUSED'); } };
    const b = await health.probeDb(broken);
    ok(b.level === 'crit' && /ECONNREFUSED/.test(b.text), 'health: a database that does not answer → ΚΡΙΣΙΜΟ, with the reason', b.text);
    await db.docDelete(pool, health.PROBE_DOC);
  }
  {
    // a «still working» sends only the few fields that change, merged into the row: the job's list of products is not
    // sent again (28/11: whole jobs every 15″ used up Render's free outbound traffic) — and nothing of it is lost
    const be = db.coordBackend(pool);
    const j = { id: 'bw-test-1', type: 'codes.web', status: 'assigned', priority: 0, auto: true, dedupKey: '', workerId: 'w1', workerName: 'PC', leaseUntil: Date.now() + 90000, attempts: 1, createdAt: new Date().toISOString(), payload: { items: Array.from({ length: 40 }, (_, i) => ({ k: 'sf:' + i, name: 'ΣΑΚΙΔΙΟ ' + 'X'.repeat(200) })) }, progress: { done: 0, total: 40, msg: 'x' }, log: [] };
    await be.save(j);
    const bw = require(APP + '/lib/bandwidth');
    const before = (bw.view().by['db.jobs'] || 0);
    Object.assign(j, { status: 'running', leaseUntil: Date.now() + 90000, beatAt: Date.now(), progress: { done: 7, total: 40, msg: 'σελίδα 7' }, progressAt: Date.now() });
    await be.save(j, { light: true });
    const sentLight = (bw.view().by['db.jobs'] || 0) - before;
    const back = await be.job('bw-test-1');
    ok(back.status === 'running' && back.progress.done === 7 && back.payload.items.length === 40 && back.payload.items[39].name.length > 200, 'a light save: status / lease / progress written, the job\'s products kept as they were', JSON.stringify([back.status, back.progress, back.payload.items.length]));
    ok(sentLight > 0 && sentLight < 1000 && JSON.stringify(j).length > 8000, `only the small part is sent (${sentLight} bytes, not ${JSON.stringify(j).length})`);
    await pool.query("DELETE FROM jobs WHERE id = 'bw-test-1'");
  }
  await pool.end();
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
