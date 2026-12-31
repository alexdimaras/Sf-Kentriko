'use strict';
process.env.SFK_QCACHE = '0'; process.env.SFK_COMPARE = process.env.SFK_COMPARE || '0'; // (Skroutz / BestPrice: not asked in the tests unless a test points them to a mock) // (the memory of searches is off in the tests: every scenario asks its own mock engines — it has its own test)
process.env.SFK_DDG_GAP_MS = process.env.SFK_DDG_GAP_MS || '1200'; // (the mock DuckDuckGo at the common pace; the real one: 8″)
// the little shops of the tests run on this machine: the program may open private addresses here (never in use)
process.env.SFK_ALLOW_PRIVATE = '1';
// SF Κέντρο — tests of the shared queue (lib/coord.js): one job to one computer, leases, retries, no double results.
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-coord-'));
process.env.SFK_DATA = path.join(tmp, 'data');
process.env.APPDATA = path.join(tmp, 'cfg');
fs.mkdirSync(process.env.SFK_DATA, { recursive: true });

let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
const LIVE = (st) => st === 'assigned' || st === 'running';
const section = (t) => console.log('\n' + t);

// a clock the tests move forward
const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const later = (ms) => { skew += ms; };

/** A backend for PostgreSQL is tested by the same suite: COORD_PG=postgres://… (see lib/db.js). */
async function makeBackend() {
  if (process.env.COORD_PG) { const db = require(APP + '/lib/db'); const pool = await db.connect(process.env.COORD_PG); await db.reset(pool); return db.coordBackend(pool); }
  return require(APP + '/lib/coord-store').fileBackend();
}

(async () => {
  const store = require(APP + '/lib/store'); store.init();
  const coord = require(APP + '/lib/coord');
  const backend = await makeBackend();
  coord.use(backend);
  const applied = [];
  coord.register('test.heavy', { label: 'Βαριά', needs: { ramMB: 6000 }, maxAttempts: 2, apply: (j, r) => { applied.push([j.id, r.n]); return { n: r.n }; }, run: async () => ({ n: 99 }) });
  coord.register('test.light', { label: 'Ελαφριά', fresh: 60 * 60000, apply: (j, r) => { applied.push([j.id, r.n]); return { n: r.n }; }, run: async (p, api) => { api.progress(1, 1, 'εδώ'); return { n: p.n * 10 }; } });
  coord.register('test.local', { label: 'Μόνο σε υπολογιστή', cloudOk: false, apply: (j, r) => r });

  section('Υπολογιστές: σύζευξη με κωδικό μίας χρήσης');
  const code = await coord.newPairing('alex');
  ok(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code.code) && code.minutes === 15, 'a one-off code of 8 characters, valid 15 minutes', code.code);
  const big = await coord.pair(code.code.toLowerCase(), 'PC Μαγαζί 1', { cpus: 8, ramMB: 16000, types: [], slots: 2, version: '1.5.0' });
  ok(big.token.startsWith('sfkw_') && big.token.length > 40, 'the computer gets a long secret token (shown only once)');
  let err = null; try { await coord.pair(code.code, 'again', {}); } catch (e) { err = e; }
  ok(err && /δεν ισχύει/.test(err.message), 'the same code cannot be used twice');
  const c2 = await coord.newPairing('alex');
  const old = await coord.pair(c2.code, 'Παλιό Core Duo', { cpus: 2, ramMB: 4000, slots: 1 });
  ok((await coord.workerByToken(big.token)).id === big.id && !(await coord.workerByToken('sfkw_wrong')) && !(await coord.workerByToken('')), 'the token finds its computer; a wrong one finds nothing');
  const saved = JSON.stringify(await backend.workers());
  ok(!saved.includes(big.token) && saved.includes(coord.sha(big.token)), 'only a fingerprint (hash) of the token is kept, never the token itself');
  const c3 = await coord.newPairing('alex');
  later(16 * 60000);
  err = null; try { await coord.pair(c3.code, 'late', {}); } catch (e) { err = e; }
  ok(err, 'a code older than 15 minutes is refused');

  section('Ουρά: κάθε εργασία σε έναν υπολογιστή, ο κατάλληλος');
  const h1 = await coord.enqueue('test.heavy', { n: 1 }, { dedupKey: 'heavy:1', priority: 1 });
  const again = await coord.enqueue('test.heavy', { n: 1 }, { dedupKey: 'heavy:1' });
  ok(again.id === h1.id && again.joined, 'asking again for the same work joins the one waiting (no second job)');
  const l1 = await coord.enqueue('test.light', { n: 2 }, { dedupKey: 'light:2', auto: true });
  const l2 = await coord.enqueue('test.light', { n: 3 }, { dedupKey: 'light:3' });
  let got = await coord.claim(old.id, 5);
  ok(got.length === 1 && got[0].id === l2.id, 'the old PC (4 GB) gets one light job — the one a person asked for before the automatic one; never the heavy job', JSON.stringify(got.map((x) => x.id)));
  got = await coord.claim(big.id, 5);
  ok(got.length === 2 && got[0].id === h1.id && got[1].id === l1.id, 'the strong PC gets the heavy job first (priority), and has room for two', JSON.stringify(got.map((x) => x.type)));
  ok((await coord.claim(big.id, 5)).length === 0, 'nothing more while it is full');

  section('Αποτέλεσμα μία φορά (idempotency)');
  const r1 = await coord.complete(old.id, l2.id, 'idem-1', { n: 30 });
  const r2 = await coord.complete(old.id, l2.id, 'idem-1', { n: 30 });
  const r3 = await coord.complete(old.id, l2.id, 'idem-2', { n: 31 });
  ok(r1.ok && r2.ok && r2.again && !r3.ok && applied.filter((a) => a[0] === l2.id).length === 1, 'the same result sent twice is written once; a different second result is refused', JSON.stringify([r1, r2, r3]));
  const cached = await coord.enqueue('test.light', { n: 3 }, { dedupKey: 'light:3' });
  ok(cached.cached && cached.id === l2.id, 'a fresh result is used again instead of doing the work again');

  section('Heartbeat, μίσθωση, επανάληψη σε άλλον');
  ok(!(await coord.heartbeat(big.id, h1.id, { done: 1, total: 4, msg: 'δουλεύει' })).cancel, 'heartbeat: the job goes on');
  await coord.heartbeat(big.id, h1.id, { done: 1, total: 4, msg: 'δουλεύει', act: [{ k: 'q', t: 'x'.repeat(500), p: 'ΣΑΚΙΔΙΟ', at: 5 }, { k: 'evil', t: '<script>' }, { k: 'page', u: 'https://a.gr/p', o: 'same', w: 'ίδιο EAN', html: '<b>' }].concat(Array.from({ length: 30 }, (_, i) => ({ k: 'open', u: 'https://b.gr/' + i }))) });
  { const row = (await coord.snapshot()).live.find((x) => x.id === h1.id); const a = row && row.act;
    ok(a && a.length === 14 && a.every((e) => ['q', 'r', 'open', 'page', 'ai'].includes(e.k) && !e.html) && a[a.length - 1].u === 'https://b.gr/29', 'the live steps a computer sends: only known kinds, short, the last 14 (shown in Σύστημα → «Τώρα»)', JSON.stringify(a && a.slice(0, 2)));
    await coord.heartbeat(big.id, h1.id, { done: 1, total: 4, msg: 'δουλεύει', act: [{ k: 'q', t: 'y'.repeat(500), at: 9 }] });
    const b = (await coord.snapshot()).live.find((x) => x.id === h1.id).act;
    ok(b.length === 1 && b[0].t.length === 140, 'a search text is cut at 140 characters'); }
  ok((await coord.heartbeat(old.id, h1.id, {})).gone, 'another computer cannot speak for a job that is not its own');
  later(60000); await coord.heartbeat(big.id, h1.id, {}); later(60000); await coord.sweep();
  ok((await coord.job(h1.id)).status === 'running', 'a worker that keeps saying «still working» keeps its job beyond the first 90 s');
  later(100000); await coord.sweep();
  let j = await coord.job(h1.id);
  ok(j.status === 'queued' && /σταμάτησε να απαντά/.test(j.error), 'a worker that goes silent loses the job when its lease ends: back to the queue', j.status + ' ' + j.error);
  const c4 = await coord.newPairing('alex');
  const big2 = await coord.pair(c4.code, 'PC Μαγαζί 2', { cpus: 8, ramMB: 8000 });
  got = await coord.claim(big2.id, 1);
  ok(got.length === 1 && got[0].id === h1.id && got[0].attempt === 2, 'another strong PC takes it (2nd attempt)');
  const late = await coord.complete(big.id, h1.id, 'k-old', { n: 5 });
  ok(!late.ok && /δεν είναι πια δική σου/.test(late.error) && !applied.some((a) => a[0] === h1.id), 'a late result from the computer that lost the job is refused (nothing is written)');
  later(200000); await coord.sweep();
  ok((await coord.job(h1.id)).status === 'failed', 'after its last attempt a job that never finishes is marked failed (not retried for ever)');

  section('Διακοπή');
  const l4 = await coord.enqueue('test.light', { n: 4 }, {});
  const cq = await coord.cancel(l4.id);
  ok(cq.status === 'cancelled', 'a job still in the queue is stopped at once');
  const l5 = await coord.enqueue('test.light', { n: 5 }, {});
  await coord.complete(big.id, l1.id, 'x', { n: 20 });
  got = await coord.claim(big.id, 1);
  await coord.cancel(l5.id);
  ok((await coord.heartbeat(big.id, l5.id, {})).cancel === true, 'a running job is told at its next heartbeat: stop');
  await coord.fail(big.id, l5.id, 'stopped', false);
  ok((await coord.job(l5.id)).status === 'cancelled', 'and ends as stopped, not as failed');

  section('Αφαίρεση υπολογιστή');
  const l6 = await coord.enqueue('test.light', { n: 6 }, {});
  got = await coord.claim(big2.id, 1);
  await coord.revoke(big2.id);
  ok((await coord.job(l6.id)).status === 'queued' && !(await coord.workerByToken(big2.token)), 'a removed computer loses its token and its jobs go back to the queue at once');

  section('Το cloud ως τελευταίος worker');
  ok(!(await coord.cloudTick()), 'while a computer of the shops is online, the cloud leaves the work to it');
  later(11 * 60000);
  ok(await coord.cloudTick(), 'no computer for 10 minutes: the cloud does the job itself');
  j = await coord.job(l6.id);
  ok(j.status === 'completed' && j.worker === 'cloud' && j.result.n === 60, 'with the same code a worker runs', JSON.stringify(j && [j.status, j.worker, j.result]));
  const loc = await coord.enqueue('test.local', {}, {});
  await coord.cloudTick();
  ok((await coord.job(loc.id)).status === 'queued', 'work that needs a shop PC is never done by the cloud');
  coord.register('test.big', { label: 'Μεγάλη', needs: { ramMB: 1500 }, cloudRamMB: 450, apply: (jj, r) => r, run: async () => ({ n: 1 }) });
  const bigJob = await coord.enqueue('test.big', {}, {});
  later(11 * 60000);
  process.env.SFK_CLOUD_RAM_MB = '400';
  await coord.cloudTick();
  ok((await coord.job(bigJob.id)).status === 'queued', 'the cloud never takes work bigger than its memory (450 MB measured > 400 MB it has)');
  process.env.SFK_CLOUD_RAM_MB = '600';
  ok(!(await coord.cloudTick({ canRun: () => false })), 'nor beside another heavy job of its own');
  await coord.cloudTick();
  ok((await coord.job(bigJob.id)).status === 'completed', 'with enough memory and nothing else heavy, it does it');
  delete process.env.SFK_CLOUD_RAM_MB;
  const ws = await coord.workersView();
  ok(ws.length === 2 && ws.every((w) => w.caps && 'online' in w) && !JSON.stringify(ws).includes('tokenHash'), 'the list of computers shows what they are, never their token');

  section('Ταυτόχρονα αιτήματα: καμία εργασία σε δύο υπολογιστές');
  {
    const ids = [];
    for (let i = 0; i < 30; i++) ids.push((await coord.enqueue('test.light', { n: i }, {})).id);
    const many = [];
    for (let i = 0; i < 6; i++) { const cc = await coord.newPairing('alex'); many.push(await coord.pair(cc.code, 'PC ' + i, { cpus: 4, ramMB: 8000, slots: 4 })); }
    const rounds = await Promise.all(many.map((w) => coord.claim(w.id, 4)));
    const given = rounds.flat().map((x) => x.id);
    const owners = new Map();
    for (const w of many) for (const j2 of (await coord.workersView()).find((x) => x.id === w.id).jobs) owners.set(j2.id, (owners.get(j2.id) || 0) + 1);
    ok(given.length === new Set(given).size && [...owners.values()].every((n) => n === 1), `6 computers asking at once: ${given.length} jobs given, each to one computer only`, JSON.stringify(given.length));
  }

  // ---- the profiles of a computer (Ήπια / Κανονική / Ενίσχυση): pure rules, then kept per computer ----
  {
    const perf = require(APP + '/lib/perf');
    const P = (x) => perf.policy(Object.assign({ cpus: 8, ramTotalMB: 16384, ramUsedPct: 40, cpuPct: 20, ollama: false }, x));
    const g = P({ profile: 'gentle' }), n = P({ profile: 'normal' }), b = P({ profile: 'boost' });
    ok(g.slots === 2 && g.pages === 1 && n.slots === 4 && n.pages === 2 && b.slots === 30 && b.pages === 3, '8 cores / 16 GB: gentle 2 jobs (1 page) · normal 4 (2) · boost by memory, not cores: 30 (3) (11/12)', JSON.stringify([g.slots, n.slots, b.slots]));
    ok(g.domainGap > n.domainGap && n.domainGap > b.domainGap && !('engineGap' in b), 'the gentler, the more polite to each shop; the pace of the search engines is not the profile\'s to change');
    ok(P({ profile: 'boost', ramTotalMB: 8192, ollama: true }).slots === 1, '8 GB with the AI model: the room of Ollama is kept → 1 job');
    // (15/12 owner «βγάλε τελείως το όριο») by default the memory in use stops nothing
    // (15/12 his PC: 72% with no runner — Windows/browser keep ~10,5 of 16 GB) runners by what is FREE, not by the total
    const pc = P({ profile: 'boost', ramUsedPct: 72, freeMB: 4500, running: 0 });
    ok(pc.slots >= 2 && pc.slots <= 9, '16 GB with 4,5 GB free: only the runners that fit, a reserve stays free (was 30 → swap, freeze)', JSON.stringify(pc.slots));
    const full = P({ profile: 'boost', ramUsedPct: 95, freeMB: 800, running: 20, runnerMB: 250 });
    ok(full.slots >= 2 && full.slots < 20 && full.used === 'boost', '95% with 20 runners: some stop, the profile stays (no crawl)', JSON.stringify(full.slots));
    ok(P({ profile: 'boost', ramUsedPct: 96, freeMB: 600, running: 20, ramBrake: false }).slots === 30, 'SFK_RAM_BRAKE=0: no brake at all');
    const down = P({ profile: 'normal', ramUsedPct: 85, ramBrake: true });
    ok(down.used === 'gentle' && down.down && /μνήμη/.test(down.reason) && down.slots === 2, 'memory over the line → one profile down by itself, and says why', JSON.stringify(down));
    ok(P({ profile: 'boost', ramUsedPct: 96, ramBrake: true }).slots === 1, '(old brake, SFK_RAM_BRAKE=1) memory almost full → one job only');
    // (15/12 D-15a: «95% RAM, όλα πολύ αργά») a computer that reports how many runners are working: only as many stop
    //  as it takes to bring the memory back to ~88% — not the whole profile down to one
    const t92 = P({ profile: 'boost', ramUsedPct: 92, running: 20, runnerMB: 250, ramBrake: true });
    ok(t92.slots < 20 && t92.slots >= 10, '92% with 20 runners: a few stop (memory back to ~88%), not all', JSON.stringify(t92.slots));
    ok(P({ profile: 'boost', ramUsedPct: 88, running: 20, runnerMB: 250, ramBrake: true }).slots === 30, '88% with runners reported: no step down (the brake starts at 90%)');
    ok(P({ profile: 'boost', ramUsedPct: 99, running: 20, runnerMB: 250, ramBrake: true }).slots >= 2, 'even at 99% at least 2 runners keep working');
    ok(P({ profile: 'boost', cpuPct: 95 }).used === 'normal', 'the processor busy with the person\'s work → one step down');
    ok(P({ profile: 'boost' }).used === 'boost' && P({ profile: 'x' }).profile === 'normal', 'free computer: the chosen profile · unknown → normal');
    const prp = await coord.newPairing('t');
    const wp = await coord.pair(prp.code, 'PC-perf', { cpus: 8, ramMB: 16000 });
    await coord.setPerf(wp.id, 'gentle');
    ok((await coord.workersView()).find((x) => x.id === wp.id).perf === 'gentle', 'the profile is kept per computer (and given to it with its «hello»)');
  }

  // ---- a computer: starts stopped, keeps no work from the cloud while stopped; installer; its own update ----
  {
    const prs = await coord.newPairing('t', 24 * 60);
    ok(prs.minutes === 24 * 60, 'the code inside an installer file lives 24 hours (a code by hand: 15 minutes)');
    const ws = await coord.pair(prs.code, 'PC-new', { cpus: 4, ramMB: 8000, types: ['test.light'] });
    ok((await coord.workersView()).find((x) => x.id === ws.id).mode === 'off', 'a new computer starts STOPPED (uses nothing until switched on)');
    coord.setActiveCheck((w) => (w.mode || 'off') !== 'off');
    const others = (await coord.workersView()).filter((x) => x.id !== ws.id);
    for (const o of others) await coord.setMode(o.id, 'off');
    const jw = await coord.enqueue('test.light', { n: 7 }, {});
    const jr = await coord.rawJob(jw.id);
    ok(await coord.someoneFor(jr) === false, 'only stopped computers → nobody keeps the job: the cloud does it');
    await coord.setMode(ws.id, 'always');
    ok(await coord.someoneFor(jr) === true, 'switched on → the job waits for the computer (faster than the cloud)');
    await coord.cancel(jw.id);
    coord.setActiveCheck(null);

    const inst = require(APP + '/lib/installer');
    const ZIP = 'https://github.com/a/b/archive/refs/heads/x.zip';
    const txt = inst.cmdText({ servers: ['https://kentro.specialforces.gr', 'http://192.168.1.10:17321'], zip: ZIP });
    ok(/set "SERVERS=https:\/\/kentro\.specialforces\.gr http:\/\/192\.168\.1\.10:17321"/.test(txt) && /worker\.js" join %SERVERS%/.test(txt) && /SF-Kentro-Worker\.vbs/.test(txt) && /\r\n/.test(txt) && !/CODE|kodiko syz/.test(txt), 'the file for another computer: every address of the program, no code inside, starts with Windows');
    // (seen 24/11: run again on an installed computer, it did not download — the old worker stayed)
    ok(!/goto connect\r\n[\s\S]*Katevasma/.test(txt.split(':connect')[0].replace(/:nodl[\s\S]*/, '')) && !/if exist "%DEST%\\runtime\\node\.exe" if exist/.test(txt) && txt.indexOf('Invoke-WebRequest') < txt.indexOf(':connect'), 'installer: always downloads the current program, also over an older installation');
    let bad = null; try { inst.cmdText({ servers: ['https://x.gr" & del *'], zip: ZIP }); } catch (e) { bad = e; }
    ok(bad, 'installer: a value that could break out of the script is refused');
    let bad2 = null; try { inst.cmdText({ servers: ['https://x.gr'], zip: 'https://evil.example/x.zip' }); } catch (e) { bad2 = e; }
    ok(bad2, 'installer: the program is downloaded only from GitHub');
    let bad3 = 0; for (const u of ['http://example.com', 'http://127.0.0.1:17321', 'http://8.8.8.8']) { try { inst.cmdText({ servers: [u], zip: ZIP }); } catch (_) { bad3++; } }
    ok(bad3 === 3, 'installer: only https or the shop\'s own network (never this computer\'s own 127.0.0.1, useless elsewhere)');

    const su = require(APP + '/lib/selfupdate');
    const rev = require(APP + '/lib/workerrev');
    ok(su.shouldUpdate('2026-11-18c', rev).ok && !su.shouldUpdate(rev, rev).ok && !su.shouldUpdate('2099-12-31z', rev).ok, 'update: newer → yes · same → no · never back to an older one');
    ok(!su.shouldUpdate('2026-11-18c', rev, { [rev]: Date.now() - 20 * 60000 }).ok && su.shouldUpdate('2026-11-18c', rev, { [rev]: Date.now() - 61 * 60000 }).ok, 'a revision that failed is tried again after 1 hour, not before (was 6 hours)');
    // (seen 23/11: a worker of 2026-11-23b refused a pack with the computer's menu file — an older one gets only what it knows)
    const OLD_NAMES = /^(worker\.js|package\.json|lib\/[\w.-]+\.js|vendor\/[\w.-]+\.js)$/;
    const pOld = JSON.parse(require('zlib').gunzipSync(su.build(APP, { forRev: '2026-11-23b' }).buf));
    ok(Object.keys(pOld.files).every((n) => OLD_NAMES.test(n)), 'an older worker gets a pack it can take (no file it does not know)', Object.keys(pOld.files).filter((n) => !OLD_NAMES.test(n)).join());
    const pNew = JSON.parse(require('zlib').gunzipSync(su.build(APP, { forRev: rev }).buf));
    ok(Object.keys(pNew.files).every((n) => su.NAME_OK.test(n)), 'a current worker gets the whole pack (also the computer\'s menu)');
    const pk = su.build(APP);
    ok(pk.rev === rev && pk.buf.length < 2e6, `the pack of the worker: its revision, ${Math.round(pk.buf.length / 1024)} KB (not the 40 MB zip)`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-upd-'));
    fs.mkdirSync(path.join(dir, 'lib')); fs.writeFileSync(path.join(dir, 'worker.js'), 'old'); fs.writeFileSync(path.join(dir, 'lib', 'workerrev.js'), "module.exports = '2026-11-18c';");
    const done = su.apply(pk.buf, dir, { want: rev });
    ok(done.rev === rev && require(path.join(dir, 'lib', 'workerrev.js')) === rev && fs.readFileSync(path.join(dir, 'worker.js'), 'utf8').length > 1000 && !fs.readdirSync(dir).some((n) => n.startsWith('.update-')), 'update applied: every file checked by Node first, then put in place (nothing left behind)');
    const zlib = require('zlib');
    const P = JSON.parse(zlib.gunzipSync(pk.buf));
    const tamper = (fn) => { const q = JSON.parse(JSON.stringify(P)); fn(q); return zlib.gzipSync(Buffer.from(JSON.stringify(q))); };
    fs.writeFileSync(path.join(dir, 'worker.js'), 'mine');
    let e1 = null; try { su.apply(tamper((q) => { q.files['worker.js'].b64 = Buffer.from('evil').toString('base64'); }), dir, { want: rev }); } catch (e) { e1 = e; }
    ok(e1 && /Χαλασμένο/.test(e1.message) && fs.readFileSync(path.join(dir, 'worker.js'), 'utf8') === 'mine', 'a file that does not match its SHA-256 → refused, nothing replaced');
    let e2 = null; try { su.apply(tamper((q) => { q.files['../evil.js'] = q.files['worker.js']; }), dir, { want: rev }); } catch (e) { e2 = e; }
    ok(e2 && /Μη επιτρεπτό/.test(e2.message) && !fs.existsSync(path.join(dir, '..', 'evil.js')), 'a name outside the worker\'s folders → refused');
    let e3 = null; try { const b = Buffer.from('module.exports = ;'); su.apply(tamper((q) => { q.files['lib/perf.js'] = { b64: b.toString('base64'), sha: require('crypto').createHash('sha256').update(b).digest('hex') }; }), dir, { want: rev }); } catch (e) { e3 = e; }
    ok(e3 && /περνά τον έλεγχο/.test(e3.message) && fs.readFileSync(path.join(dir, 'worker.js'), 'utf8') === 'mine', 'a new file Node cannot read → nothing is replaced (the running worker stays as it is)');
    fs.rmSync(dir, { recursive: true, force: true });
  }

  section('Πακέτο διάγνωσης 24/11: προσπάθεια, επιστροφή, «ζωντανός αλλά αργός»');
  {
    const cA = await coord.newPairing('alex');
    const pcA = await coord.pair(cA.code, 'PC Fence', { cpus: 8, ramMB: 8000, slots: 4 });
    coord.register('test.fence', { label: 'Φράχτης', apply: (j2, r) => { applied.push([j2.id, r.n]); return r; } });
    {
      // (31/12, B225) the engines rest again and again: a job given back for that never uses up its tries (26/12 and 31/12:
      //  after 5 returns every hand-out counted, and the group ended «failed» 2/2 the moment the program closed)
      coord.register('test.choke', { label: 'choke', maxAttempts: 2, apply: (j2, r2) => r2 }); coord.register('test.rest', { label: 'rest', maxAttempts: 2, apply: (j2, r2) => r2 });
      const rj = await coord.enqueue('test.rest', { n: 1 }, {});
      const seen = [];
      for (let i = 0; i < 9; i++) {
        const g = (await coord.claim(pcA.id, 4, ['test.rest'])).find((x) => x.id === rj.id);
        if (!g) { seen.push('no hand-out'); break; }
        await coord.release(pcA.id, rj.id, g.attempt, 'οι μηχανές είναι σε παύση', 30000);
        const z = await coord.rawJob(rj.id); seen.push(z.status + z.attempts);
        later(31000);
      }
      ok(seen.length === 9 && seen.every((x) => x === 'queued0'), 'given back 9 times because the engines rest: still in line, no try used', JSON.stringify(seen));
      await coord.cancel(rj.id);
    }
    {
      // (31/12, B226) the program itself was blocked (its opening): the «still working» waited unread, so silence proves nothing
      const cj = await coord.enqueue('test.choke', { n: 77 }, {});
      const g = (await coord.claim(pcA.id, 4, ['test.choke'])).find((x) => x.id === cj.id);
      await coord.heartbeat(pcA.id, cj.id, { done: 1, total: 5, msg: 'x' }, [], null, g && g.attempt);
      coord.setAliveCheck(() => null); coord.setChokedCheck(() => true);
      later(100000); await coord.sweep();
      const z1 = await coord.rawJob(cj.id);
      ok(z1.status === 'running' && z1.workerId === pcA.id, 'no news from the computer while the program itself was blocked: the job stays its own', JSON.stringify([z1.status, z1.error]));
      later(11 * 60000); await coord.sweep();
      ok((await coord.rawJob(cj.id)).status === 'queued', '…but not for ever: 10 minutes of silence → back to the queue');
      coord.setChokedCheck(null); coord.setAliveCheck(null);
      await coord.cancel(cj.id);
    }
    const fj = await coord.enqueue('test.fence', { n: 70 }, {});
    const g1 = (await coord.claim(pcA.id, 1, ['test.fence'])).find((x) => x.id === fj.id);
    ok(g1 && g1.attempt === 1, 'a computer takes a job: try 1', JSON.stringify(g1 && g1.attempt));
    later(100000); await coord.sweep();
    const g2 = (await coord.claim(pcA.id, 1, ['test.fence'])).find((x) => x.id === fj.id);
    ok(g2 && g2.attempt === 2, 'it lost it (silent) and took it again: try 2 — the same computer');
    ok((await coord.heartbeat(pcA.id, fj.id, {}, null, null, 1)).gone && !(await coord.heartbeat(pcA.id, fj.id, {}, null, null, 2)).gone, 'a «still working» of the older try changes nothing; the newer one goes on');
    const oldDone = await coord.complete(pcA.id, fj.id, 'try-1', { n: 1 }, 1);
    ok(!oldDone.ok && !applied.some((x) => x[0] === fj.id), 'the result of the older try is refused (a runner that woke up late never writes over the newer try)');
    ok((await coord.heldBy(pcA.id)) === 1, 'the queue knows how many jobs a computer holds (it finishes them before it rests)');
    const rel = await coord.release(pcA.id, fj.id, 2, 'ο υπολογιστής ενημερώνεται');
    let jj = await coord.job(fj.id);
    ok(rel.ok && jj.status === 'queued' && jj.attempts === 1 && /ενημερώνεται/.test(jj.error), 'a computer that has to stop gives the job back: to the queue at once, the try not counted', JSON.stringify([jj.status, jj.attempts]));
    ok(!(await coord.release(pcA.id, fj.id, 2, 'x')).ok, 'a job given back cannot be given back twice');
    await coord.claim(pcA.id, 1, ['test.fence']);
    await coord.setMode(pcA.id, 'off');
    jj = await coord.job(fj.id);
    ok(jj.status === 'queued' && jj.attempts === 1, 'switched off by a person: its jobs go back to the queue now (not 90 s later, no try used)', JSON.stringify([jj.status, jj.attempts]));
    await coord.setMode(pcA.id, 'always');
    const take = async () => { for (let i = 0; i < 5; i++) { const g = await coord.claim(pcA.id, 4, ['test.fence']); if (g.some((x) => x.id === fj.id)) return true; if (!g.length) return false; } return false; };
    ok(await take(), 'switched on again: it takes the job again');
    {
      // (7/12) the engines of a computer rest: the job goes back for a few minutes — not taken again before, no try used
      coord.register('test.later', { label: 'Αργότερα' });
      const lj = await coord.enqueue('test.later', {}, {});
      const g = (await coord.claim(pcA.id, 4, ['test.later'])).find((x) => x.id === lj.id);
      const r = await coord.release(pcA.id, lj.id, g && g.attempt, 'οι μηχανές ζήτησαν παύση', 5 * 60000);
      const back = await coord.rawJob(lj.id);
      const again = (await coord.claim(pcA.id, 4, ['test.later'])).some((x) => x.id === lj.id);
      ok(r.ok && back.status === 'queued' && back.attempts === 0 && back.notBefore >= Date.now() + 4 * 60000 && !again, 'a job given back «for 5 minutes»: queued, the try not counted, not given out before its time', JSON.stringify([r, back.status, back.attempts, back.notBefore - Date.now(), again]));
      const lj2 = await coord.enqueue('test.later', { n: 2 }, {});
      const g2b = (await coord.claim(pcA.id, 4, ['test.later'])).find((x) => x.id === lj2.id);
      const huge = await coord.release(pcA.id, lj2.id, g2b && g2b.attempt, 'x', 999 * 60000);
      const hb = await coord.rawJob(lj2.id);
      ok(huge.ok && hb.notBefore - Date.now() <= 30 * 60000 + 1000 && hb.notBefore - Date.now() > 29 * 60000, 'never more than half an hour', String(hb.notBefore - Date.now()));
      await coord.cancel(lj2.id);
      await coord.cancel(lj.id);
    }
    // its load report says a runner still has the job, its «still working» is late: it keeps the job (up to 10 minutes)
    coord.setAliveCheck((x) => x.id === fj.id ? true : null);
    later(100000); await coord.sweep();
    { const z = await coord.job(fj.id); ok(LIVE(z.status) && z.worker === 'PC Fence', 'a slow «still working» while the computer says it still works on the job: the job stays its own', JSON.stringify([z.status, z.worker, z.error])); }
    later(11 * 60000); await coord.sweep();
    ok((await coord.job(fj.id)).status === 'queued', '…but not for ever: 10 minutes without any «still working» → back to the queue');
    await take();
    // given out but never started (no «still working» at all) and no runner has it: the hand-out was lost on the way
    // (a restart of the program, the network) — back to the queue WITHOUT using up a try
    const tries0 = (await coord.rawJob(fj.id)).attempts;
    coord.setAliveCheck((x) => x.id === fj.id ? false : null);
    later(100000); await coord.sweep();
    jj = await coord.rawJob(fj.id);
    ok(jj.status === 'queued' && jj.attempts === tries0 - 1, 'a hand-out that never reached a runner: back to the queue, no try used', JSON.stringify([jj.status, jj.attempts, tries0]));
    await take();
    await coord.heartbeat(pcA.id, fj.id, { done: 1, total: 5, msg: 'x' }, [], null, (await coord.rawJob(fj.id)).attempts);
    later(200000); await coord.sweep();
    jj = await coord.job(fj.id);
    ok(jj.status !== 'assigned' && /κανένας εργάτης του/.test(jj.error), 'the computer answers but none of its runners has the job (it had started): said so (not «stopped answering»)', jj.error);
    {
    // a restart of the program (a deploy): a job that was running before it gets ONE more lease, not taken at once
    const fresh = await coord.enqueue('test.fence', { n: 2 }, { label: 'fence 2' });
    const fj = { id: fresh.id };
    for (let i = 0; i < 5; i++) { const g = await coord.claim(pcA.id, 4, ['test.fence']); if (g.some((x) => x.id === fj.id)) break; }
    await coord.heartbeat(pcA.id, fj.id, { done: 1, total: 5, msg: 'x' }, [], null, (await coord.rawJob(fj.id)).attempts);
    coord.setAliveCheck(() => null);
    coord._setStartedAt(Date.now() + 1000);
    later(150000); await coord.sweep();
    let rg = await coord.rawJob(fj.id);
    ok(['assigned', 'running'].includes(rg.status) && rg.restartGrace, 'after a restart of the program: a job the computer was running keeps one more lease (it could not reach us meanwhile)', JSON.stringify([rg.status, rg.restartGrace]));
    later(400000); await coord.sweep();
    rg = await coord.rawJob(fj.id);
    ok(['queued', 'failed'].includes(rg.status), '…once: still silent after it → back to the queue (or the end of its tries) as usual', rg.status);
    coord._setStartedAt(0);
    }
    coord.setAliveCheck(null);
    // (24/11: a click on «Έρευνα» waited for a free runner) — the research of ONE product has a lane of its own:
    // a computer full of long batches still takes it at once
    coord.register('codes.one', { label: 'Ένα προϊόν', apply: (j2, r2) => r2 });
    await coord.setMode(pcA.id, 'always');
    const fill = [];
    for (let i = 0; i < 4; i++) fill.push(await coord.enqueue('test.fence', { n: 100 + i }, {}));
    await coord.claim(pcA.id, 4, ['test.fence']);
    ok((await coord.claim(pcA.id, 1, ['test.fence'])).length === 0, 'the computer is full of long work (4 of 4)');
    const one = await coord.enqueue('codes.one', { items: [{ k: 'sf:1' }] }, { priority: 40, by: 'person' });
    const q = await coord.claim(pcA.id, 1, ['codes.one']);
    ok(q.length === 1 && q[0].id === one.id, 'the research of one product a person asked for is taken at once on the quick lane', JSON.stringify(q.map((x) => x.type)));
    // (29/11: LEASE_EXPIRED after every update of the PC) its worker starts again → what the old process held goes back
    // to the queue at once, without using up a try
    {
      await coord.hello(pcA.id, { boot: 1000 });
      const held = (await coord.workersView()).find((x) => x.id === pcA.id).jobs.length;
      const tries = (await coord.rawJob(fill[0].id)).attempts;
      await coord.hello(pcA.id, { boot: Date.now() + 5000 });
      const back = await coord.rawJob(fill[0].id);
      ok(held >= 4 && back.status === 'queued' && back.attempts === tries - 1 && /ξεκίνησε ξανά/.test(back.error) && (await coord.workersView()).find((x) => x.id === pcA.id).jobs.length === 0,
        'a worker that started again: the jobs of its old process back in the queue at once, the try not lost', JSON.stringify([held, back.status, tries, back.attempts]));
      await coord.hello(pcA.id, { boot: Date.now() + 5000 });
      ok((await coord.rawJob(fill[1].id)).status === 'queued', 'the same start said again changes nothing more');
      // a worker that said its start only now (an older one before it did not): when the lease ends, the job goes back
      // without using up a try (29/11: 7 failed at the moment of an update)
      const pcB = await coord.pair((await coord.newPairing('admin')).code.toLowerCase(), 'PC B', { cpus: 4, ramMB: 8000, types: ['test.fence'], slots: 4 });
      await coord.setMode(pcB.id, 'always');
      await coord.enqueue('test.fence', { n: 999 }, {});
      const got = await coord.claim(pcB.id, 1, ['test.fence']);
      const jbId = got[0].id;
      const triesB = (await coord.rawJob(jbId)).attempts;
      await coord.hello(pcB.id, { boot: Date.now() + 30 * 864e5 });
      coord.setAliveCheck(() => false);
      later(200000); await coord.sweep();
      coord.setAliveCheck(null);
      const jb2 = await coord.rawJob(jbId);
      ok(got.length === 1 && jb2.status === 'queued' && jb2.attempts === triesB - 1 && jb2.restarts >= 1 && /ξεκίνησε ξανά/.test(jb2.error), 'its job, given before the worker started again: back in the queue at the end of the lease, the try not lost', JSON.stringify([got.length, jb2.status, triesB, jb2.attempts]));
      await coord.revoke(pcB.id);
    }
    await coord.revoke(pcA.id);
  }

  section('Παράδοση από το cloud στον υπολογιστή όταν επιστρέψει (30/11, «στόχος ο χρόνος»)');
  {
    process.env.SFK_HANDOVER_EVERY = '1';
    coord.register('test.slow', { label: 'Αργή', apply: (jj, r) => r, run: (pp, api) => new Promise((res, rej) => { api.progress(1, 100, 'αργά στο cloud'); const t0 = realNow(); const t = setInterval(() => { if (api.signal.aborted || realNow() - t0 > 8000) { clearInterval(t); rej(Object.assign(new Error('stopped'), { cancelled: true })); } }, 30); }) });
    const sj = await coord.enqueue('test.slow', {}, { label: 'Αργή εργασία', priority: 100 });
    later(11 * 60000);
    const tick = coord.cloudTick();
    await new Promise((r) => setTimeout(r, 300));
    const run0 = await coord.rawJob(sj.id);
    ok(run0.status === 'running' && run0.workerId === 'cloud', 'κανένας υπολογιστής για 10′: το cloud την ξεκινά');
    const c9 = await coord.newPairing('alex');
    const back = await coord.pair(c9.code, 'STUDIODESKTOP', { cpus: 12, ramMB: 16000, types: [], slots: 12 });
    await coord.hello(back.id, { cpus: 12, ramMB: 16000, types: [], slots: 12 });
    later(60000); // the cloud has run a minute for 1% → ~99 minutes left: worth handing over
    await coord.hello(back.id, { cpus: 12, ramMB: 16000, types: [], slots: 12 });
    const t0 = realNow();
    await tick;
    const hj = await coord.rawJob(sj.id);
    ok(hj.status === 'queued' && hj.attempts === 0 && hj.pcOnlyUntil > Date.now(), `ο υπολογιστής φάνηκε: το cloud την παραδίδει σε ${realNow() - t0} ms, χωρίς να χαθεί προσπάθεια`, JSON.stringify([hj.status, hj.attempts]));
    ok(!(await coord.cloudTick()), 'το cloud δεν την ξαναπαίρνει (10′ μόνο για υπολογιστή)');
    const g2 = await coord.claim(back.id, 1);
    ok(g2.some((x) => x.id === sj.id), 'ο υπολογιστής την παίρνει αμέσως');
    await coord.cancel(sj.id);
    const short = await coord.enqueue('test.light', { n: 7 }, { priority: 100 });
    await coord.revoke(back.id);
    later(11 * 60000);
    let ct = false, sh = null; for (let k = 0; k < 6; k++) { ct = (await coord.cloudTick()) || ct; sh = await coord.job(short.id); if (sh.status === 'completed') break; }
    ok(ct && sh.status === 'completed', 'μια σύντομη εργασία (<1′) το cloud την τελειώνει μόνο του', JSON.stringify([ct, sh.status, sh.worker, (await coord.rawJob(sj.id)).status]));
    delete process.env.SFK_HANDOVER_EVERY;
  }

  section('Δύο έρευνες μαζί: το προϊόν που ζητά άνθρωπος βγαίνει από τις ομάδες που περιμένουν (30/11)');
  {
    coord.register('test.web', { label: 'Ομάδα', cloudOk: false, apply: (jj, r) => r });
    const g1 = await coord.enqueue('test.web', { items: [{ k: 'sf:1' }, { k: 'sf:2' }, { k: 'sf:3' }] }, {});
    const g2 = await coord.enqueue('test.web', { items: [{ k: 'sf:2' }] }, {});
    const n = await coord.takeOutWaiting('test.web', ['sf:2']);
    const a1 = await coord.rawJob(g1.id), a2 = await coord.rawJob(g2.id);
    ok(n === 2 && a1.payload.items.map((x) => x.k).join() === 'sf:1,sf:3' && a2.status === 'cancelled', 'βγαίνει από κάθε ομάδα σε αναμονή· η άδεια ομάδα φεύγει· οι άλλες συνεχίζουν', JSON.stringify([n, a1.payload.items, a2.status]));
  }

  section('(9/12) «Παύση»: μόνο ό,τι ζήτησε άνθρωπος (ερώτηση στο AI του υπολογιστή)');
  {
    coord.register('test.ask', { label: 'Ερώτηση', cloudOk: false, apply: (jj, r) => r });
    const cP = await coord.newPairing('alex');
    const pz = await coord.pair(cP.code, 'PC Παύση', { cpus: 4, ramMB: 8000, slots: 2 });
    const bg = await coord.enqueue('test.ask', { q: 'by itself' }, { priority: 60 });
    const mine = await coord.enqueue('test.ask', { q: 'a person' }, { priority: 10, by: 'person' });
    const got = await coord.claim(pz.id, 2, ['test.ask'], { personOnly: true });
    ok(got.length === 1 && got[0].id === mine.id && (await coord.job(bg.id)).status === 'queued', 'paused: the computer is given only what a person asked for, even before work of a higher priority', JSON.stringify(got.map((x) => x.id)));
    const after = await coord.claim(pz.id, 2, ['test.ask']);
    ok(after.length === 1 && after[0].id === bg.id, '«Συνέχεια»: the rest is given as before');
  }

  section('(10/12) «Να φυσάει»: ο υπολογιστής περιμένει ΣΤΗ ΓΡΑΜΜΗ — παίρνει τη δουλειά τη στιγμή που μπαίνει');
  {
    coord.register('test.lp', { label: 'Άμεση', cloudOk: false, apply: (jj, r) => r });
    coord.register('test.lpai', { label: 'Άμεση AI', cloudOk: false, apply: (jj, r) => r });
    const cL = await coord.newPairing('alex');
    const lw = await coord.pair(cL.code, 'PC Άμεσο', { cpus: 4, ramMB: 8000, slots: 1 });
    const cL2 = await coord.newPairing('alex');
    const lw2 = await coord.pair(cL2.code, 'PC Άμεσο 2', { cpus: 4, ramMB: 8000, slots: 1 });
    const ms = () => Number(process.hrtime.bigint() / 1000000n);
    const sleep = (t) => new Promise((r) => setTimeout(r, t));
    let t0 = ms();
    const none = await coord.waitClaim(lw.id, 1, ['test.lp'], {}, 300, () => false);
    ok(!none.length && ms() - t0 >= 280 && ms() - t0 < 1500 && coord.waiting() === 0, 'τίποτα στη σειρά: περιμένει όσο ζητήθηκε και απαντά άδειο (κανένας δεν μένει να περιμένει)', ms() - t0);
    t0 = ms();
    const p1 = coord.waitClaim(lw.id, 1, ['test.lp'], {}, 5000, () => false);
    await sleep(150);
    const waitedBefore = coord.waiting();
    const tq = ms();
    const j1 = await coord.enqueue('test.lp', { n: 1 }, { by: 'person' });
    const got1 = await p1;
    ok(waitedBefore === 1 && got1.length === 1 && got1[0].id === j1.id && ms() - tq < 300, 'η εργασία δίνεται τη στιγμή που μπαίνει στη σειρά (όχι μετά από 4–15″)', `${ms() - tq} ms`);
    await coord.complete(lw.id, j1.id, 'i-j1', { ok: 1 }, got1[0].attempt);
    // a waiter for the AI is not woken by research work — only by its own kind
    t0 = ms();
    const pa = coord.waitClaim(lw2.id, 1, ['test.lpai'], {}, 600, () => false);
    await sleep(50);
    const other = await coord.enqueue('test.lp', { n: 2 }, {});
    const gotA = await pa;
    ok(!gotA.length && ms() - t0 >= 550 && (await coord.rawJob(other.id)).status === 'queued', 'ο εργάτης του AI δεν ξυπνά για έρευνα (και δεν την παίρνει)');
    const pa2 = coord.waitClaim(lw2.id, 1, ['test.lpai'], {}, 5000, () => false);
    await sleep(50);
    const ask = await coord.enqueue('test.lpai', { q: 'x' }, { by: 'person' });
    const gotA2 = await pa2;
    ok(gotA2.length === 1 && gotA2[0].id === ask.id, '…ξυπνά αμέσως για ερώτηση στο AI');
    // two computers wait, one job: one gets it, the other goes on waiting (no job to two)
    await coord.complete(lw2.id, ask.id, 'i-ask', { ok: 1 }, gotA2[0].attempt);
    const w1 = coord.waitClaim(lw2.id, 1, ['test.lp'], {}, 800, () => false);
    const w2 = coord.waitClaim(lw.id, 1, ['test.lp'], {}, 800, () => false);
    await sleep(50);
    // (the queued «other» job is taken first by the one that asks first — both then wait for the next)
    const firstGot = (await Promise.race([w1, w2]));
    const third = await coord.enqueue('test.lp', { n: 3 }, {});
    const [r1, r2] = await Promise.all([w1, w2]);
    const ids = [...r1, ...r2].map((x) => x.id);
    ok(ids.length === 2 && new Set(ids).size === 2 && ids.includes(other.id) && ids.includes(third.id) && firstGot.length === 1, 'δύο υπολογιστές περιμένουν: κάθε εργασία σε έναν μόνο (καμία δύο φορές)', JSON.stringify([r1.map((x) => x.id), r2.map((x) => x.id)]));
    // a place frees (its job ends): the same computer's waiting runner takes the next one at once
    for (const x of [...r1, ...r2]) { const wid = r1.includes(x) ? lw2.id : lw.id; await coord.complete(wid, x.id, 'i-' + x.id, { ok: 1 }, x.attempt); }
    const hold = await coord.waitClaim(lw.id, 1, ['test.lp'], {}, 0, () => false);
    const busyJob = await coord.enqueue('test.lp', { n: 4 }, {});
    const hb = await coord.claim(lw.id, 1, ['test.lp']);
    const next = await coord.enqueue('test.lp', { n: 5 }, {});
    const pf = coord.waitClaim(lw.id, 1, ['test.lp'], {}, 5000, () => false);
    await sleep(100);
    const stillWaiting = coord.waiting() >= 1;
    const tf = ms();
    await coord.complete(lw.id, busyJob.id, 'i-busy', { ok: 1 }, hb[0].attempt);
    const gotF = await pf;
    ok(!hold.length && hb.length === 1 && stillWaiting && gotF.length === 1 && gotF[0].id === next.id && ms() - tf < 300, 'μία θέση στον υπολογιστή (γεμάτη): περιμένει· μόλις τελειώσει η εργασία του, παίρνει την επόμενη αμέσως', `${ms() - tf} ms`);
    // back in line later (the engines rest): taken the moment it is allowed again
    const back = await coord.enqueue('test.lp', { n: 6 }, {});
    const hb2 = await coord.claim(lw2.id, 1, ['test.lp']);
    await coord.release(lw2.id, back.id, hb2[0].attempt, 'οι μηχανές ξεκουράζονται', 400);
    const tr = ms();
    const gotR = await coord.waitClaim(lw2.id, 1, ['test.lp'], {}, 5000, () => false);
    ok(hb2[0].id === back.id && gotR.length === 1 && gotR[0].id === back.id && ms() - tr >= 350 && ms() - tr < 1500, 'εργασία που γύρισε στη σειρά «σε λίγο»: δίνεται τη στιγμή που επιτρέπεται ξανά', `${ms() - tr} ms`);
    await coord.complete(lw2.id, back.id, 'i-back', { ok: 1 }, gotR[0].attempt);
    await coord.complete(lw.id, next.id, 'i-next', { ok: 1 }, gotF[0].attempt);
    // «Παύση» / closing: the waiting computer is answered at once
    let stopNow = false;
    const tp = ms();
    const pp = coord.waitClaim(lw.id, 1, ['test.lp'], {}, 10000, () => stopNow);
    await sleep(80);
    stopNow = true; coord.kick();
    const gotP = await pp;
    ok(!gotP.length && ms() - tp < 600 && coord.waiting() === 0, '«Παύση» / κλείσιμο: ο υπολογιστής που περιμένει παίρνει απάντηση αμέσως', `${ms() - tp} ms`);
    // personOnly read at each wake (the pause may come while it waits)
    let po = true;
    const pq = coord.waitClaim(lw.id, 1, ['test.lp'], () => ({ personOnly: po }), 3000, () => false);
    await sleep(50);
    const auto = await coord.enqueue('test.lp', { n: 7 }, {});
    await sleep(120);
    const asked = await coord.enqueue('test.lp', { n: 8 }, { by: 'person' });
    const gotQ = await pq;
    ok(gotQ.length === 1 && gotQ[0].id === asked.id && (await coord.rawJob(auto.id)).status === 'queued', 'σε παύση: όσο περιμένει, παίρνει μόνο ό,τι ζήτησε άνθρωπος');
    po = false;
    // a computer removed while it waits on the line: answered at once («αφαιρέθηκε»), not at the end of its wait
    await coord.complete(lw.id, asked.id, 'i-asked', { ok: 1 }, gotQ[0].attempt);
    const trv = ms();
    const prv = coord.waitClaim(lw2.id, 1, ['test.lpai'], {}, 10000, () => false);
    await sleep(80);
    await coord.revoke(lw2.id);
    const gotRv = await prv;
    ok(!gotRv.length && gotRv.revoked === true && ms() - trv < 800 && coord.waiting() === 0, 'υπολογιστής που αφαιρέθηκε ενώ περιμένει: απάντηση αμέσως («αφαιρέθηκε»), όχι στο τέλος της αναμονής', `${ms() - trv} ms`);
  }

  {
    section('Έρευνα τιμών δεν πιάνει όλες τις θέσεις όσο περιμένει έρευνα internet (10/12)');
    coord.register('market.shop', { label: 'Κατάστημα', apply: (j2, r2) => r2 });
    coord.register('test.inet', { label: 'Internet', apply: (j2, r2) => r2 });
    const cs = await coord.newPairing('admin');
    const pcS = await coord.pair(cs.code, 'PC Shops', { cpus: 12, ramMB: 16000, types: ['market.shop', 'test.inet'], slots: 12 });
    const shopsQ = [];
    for (let i = 0; i < 10; i++) shopsQ.push(await coord.enqueue('market.shop', { shop: 'c' + i }, { priority: 5, by: 'person', key: 'shop-c' + i }));
    const webs = [];
    for (let i = 0; i < 10; i++) webs.push(await coord.enqueue('test.inet', { n: i }, { key: 'web-' + i }));
    const g1 = await coord.claim(pcS.id, 12);
    const nShop = g1.filter((x) => x.type === 'market.shop').length, nWeb = g1.filter((x) => x.type === 'test.inet').length;
    ok(g1.length === 12 && nShop === 4 && nWeb === 8, 'με 12 θέσεις: έως 4 καταστήματα (το 1/3), οι άλλες 8 θέσεις για έρευνα internet', `${nShop} καταστήματα, ${nWeb} internet`);
    for (const x of g1.filter((y) => y.type === 'test.inet')) await coord.complete(pcS.id, x.id, 'k-' + x.id, { ok: 1 }, x.attempt);
    const g2 = await coord.claim(pcS.id, 12);
    ok(g2.filter((x) => x.type === 'market.shop').length === 0 && g2.filter((x) => x.type === 'test.inet').length === 2, 'όσο περιμένει internet, δεν μπαίνει πέμπτο κατάστημα', JSON.stringify(g2.map((x) => x.type)));
    for (const x of g2) await coord.complete(pcS.id, x.id, 'k-' + x.id, { ok: 1 }, x.attempt);
    const g3 = await coord.claim(pcS.id, 12);
    ok(g3.length === 6 && g3.every((x) => x.type === 'market.shop'), 'χωρίς άλλη δουλειά στη σειρά, τα καταστήματα παίρνουν όλες τις ελεύθερες θέσεις', JSON.stringify(g3.map((x) => x.type)));
    for (const x of g1.concat(g3).filter((y) => y.type === 'market.shop')) await coord.complete(pcS.id, x.id, 'k-' + x.id, { ok: 1 }, x.attempt);
  }

  console.log(`\n${passes} ok, ${fails} failed`);
  if (backend.close) await backend.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
