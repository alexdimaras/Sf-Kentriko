'use strict';
// The coordinator: one shared queue of work, many computers that do it.
//
//  • The cloud program (this server) is the only place that decides: what is to be done, who does it, and what the
//    result is. The computers of the shops (workers, app/worker.js) only DO the work they are given and send the
//    result back; they never decide which data is right.
//  • A job is given to ONE worker at a time, with a lease (a time limit). The worker says «still working» every few
//    seconds (heartbeat), which extends the lease. A worker that disappears (switched off, asleep, no internet) loses
//    the job when its lease ends: the job goes back to the queue and another worker takes it — up to `maxAttempts`.
//  • The same work is never done twice at the same time: a job has a `dedupKey`; asking again for a job that is
//    waiting or running joins it, and a fresh enough result (`fresh` ms) is used again instead of doing it again.
//  • A result is written once: it carries the job id and the worker's idempotency key, so a result sent twice (the
//    answer was lost on the way and the worker sent it again) changes nothing the second time.
//  • Each worker says what it can do (job types, memory, processors, version); a job says what it needs. A small old
//    PC gets the light jobs, a strong one the heavy ones.
//  • The cloud itself is a worker too ("cloud"), with the smallest capacity: it takes a job only when no computer of
//    the shops can (none is online, or none has been seen for `cloudAfterMs`), so the work never stops at night.
//
// Storage: through `backend` (lib/coord-store.js: the program's data folder today, PostgreSQL when it is set up).
const crypto = require('crypto');
const U = require('./util');

const LEASE_MS = Number(process.env.SFK_LEASE_MS) || 90 * 1000;          // a job is lost by its worker 90 s after its last sign of life
const OFFLINE_MS = Number(process.env.SFK_OFFLINE_MS) || 2 * 60 * 1000;    // a worker not heard of for 2 minutes is offline
const CLOUD_AFTER_MS = Number(process.env.SFK_CLOUD_AFTER_MS) || 10 * 60 * 1000; // the cloud takes waiting jobs when no computer has been online for 10 minutes

const handlers = new Map(); // type -> { label, needs: { ramMB }, cloudOk, maxAttempts, fresh, prepare(payload), apply(job, result), run(job, api) }
let backend = null;
const listeners = new Set();
function onChange(fn) { listeners.add(fn); }
function changed() { for (const fn of listeners) { try { fn(); } catch (_) { /* a listener never breaks the queue */ } } }
// (10/12 «να φυσάει — κάθε έρευνα ή εργασία AI αμέσως») the computers wait ON the line for work (waitClaim): told the
// moment a job they can take is in line (a new one, one back in line, a place freed) — no more 4–15″ between asks
const waiters = new Set();
/** A job of this type can be taken now ('' = any type: a place freed, the pause ended) — by any computer, or by `wid`'s. */
function ready(type, wid) { for (const w of [...waiters]) if ((!wid || w.wid === wid) && (!type || !w.only || w.only.has(type))) w.wake(); }
/** Every computer waiting on the line asks again now (the pause ended / the program closes / a test). */
function kick() { ready(''); }
/** (10/12) what the file queue still holds in memory, to the disk now (the program closes) — PostgreSQL: nothing to do. */
function flush() { try { if (backend && backend.flush) backend.flush(); } catch (_) { /* written at the next change */ } }
const now = () => Date.now();
const iso = (ms) => new Date(ms == null ? now() : ms).toISOString();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const perf = () => require('./perfstats');

function use(b) { backend = b; }
/** A kind of job: what it needs, how its result is taken in, and how it is run (by a worker or, as a last resort, here). */
function register(type, h) { handlers.set(type, Object.assign({ label: type, needs: {}, cloudOk: true, maxAttempts: 3, fresh: 0 }, h)); }
function handler(type) { return handlers.get(type) || null; }
/** The kinds of work known here. */
function types() { return handlers.keys(); }

// ---------- jobs ----------
const LIVE = new Set(['queued', 'assigned', 'running']);
/**
 * (23/12) One thing at a time for each job. Every change reads the job, thinks, and writes it back — with the database
 * between (30–100 ms each way) two of them overlapped: «still working» read the job, the result was taken in, and «still
 * working» wrote its own older copy back — a finished research went back to «running» and was done again (7 of 20 in the
 * test with Supabase's delay), «Σταμάτα» was lost (3 of 20). Now the changes of one job wait for each other; different
 * jobs never do. `fn` must not ask for the same job's turn again.
 */
const turns = new Map(); // job id → the last change in its line
function turn(id, fn) {
  const prev = turns.get(id) || Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.then(() => {}, () => {});
  turns.set(id, tail);
  tail.then(() => { if (turns.get(id) === tail) turns.delete(id); });
  return run;
}
// jobs whose result is being taken in right now (a big catalog: seconds) — a «still working» meanwhile is answered at once
const taking = new Set();
// the disk or the database refused for a moment (locked file, full disk, no connection): not the result's fault
const PASSING = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOSPC', 'EMFILE', 'ENFILE', 'EIO', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57014', '53300', '08006', '08001']);
const passing = (e) => !!e && (e.locked || PASSING.has(e.code) || /timeout exceeded when trying to connect|Connection terminated/i.test(String(e.message)));
/**
 * Ask for work. → the job (a new one, the one already waiting/running with the same dedupKey, or a fresh finished
 * one). opts: { priority (higher first), dedupKey, by (who asked), label, auto (started by the program itself) }
 */
async function enqueue(type, payload, opts) {
  const o = opts || {};
  const h = handler(type);
  if (!h) throw new Error('Άγνωστο είδος εργασίας: ' + type);
  const key = o.dedupKey || '';
  if (key) {
    const same = await backend.findByKey(key);
    const live = same.find((j) => LIVE.has(j.status));
    if (live) {
      // a person asks for what the program queued by itself: it goes up the queue
      if (!o.auto && live.auto && live.status === 'queued') { live.auto = false; live.priority = Math.max(live.priority, o.priority || 0); await backend.save(live, { ifStatus: 'queued' }); changed(); }
      return Object.assign({ joined: true }, live);
    }
    const done = same.filter((j) => j.status === 'completed').sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''))[0];
    if (done && h.fresh && now() - new Date(done.completedAt).getTime() < h.fresh) return Object.assign({ cached: true }, done);
  }
  const job = {
    id: U.uid('q'), type, label: o.label || h.label, priority: Number(o.priority) || 0, status: 'queued', dedupKey: key,
    workerId: '', leaseUntil: 0, attempts: 0, maxAttempts: h.maxAttempts, payload: payload || {}, result: null, error: '',
    progress: { done: 0, total: 0, msg: 'Στη σειρά' }, by: o.by || '', auto: !!o.auto, cancel: false,
    createdAt: iso(), startedAt: null, completedAt: null, notBefore: 0, log: [],
  };
  await backend.save(job);
  changed();
  ready(type);
  return job;
}

/** How much memory the cloud machine has for one job (SFK_CLOUD_RAM_MB, else what the machine is given, 90%). */
function cloudRamMB() {
  if (Number(process.env.SFK_CLOUD_RAM_MB) > 0) return Number(process.env.SFK_CLOUD_RAM_MB);
  const lim = typeof process.constrainedMemory === 'function' ? process.constrainedMemory() : 0;
  const total = lim > 0 && lim < require('os').totalmem() ? lim : require('os').totalmem();
  return Math.floor((total / 1048576) * 0.9);
}
/** Can this worker do this job? (the job's type, its memory, the worker's free places) */
function fits(w, j) {
  const h = handler(j.type);
  if (!h) return false;
  // the cloud machine: only what it may do, and only what fits in its memory (measured, not the computers' sizing)
  if (w.id === 'cloud') return !!h.cloudOk && ((h.cloudRamMB || (h.needs && h.needs.ramMB) || 0) <= cloudRamMB());
  if (Array.isArray(w.caps.types) && w.caps.types.length && !w.caps.types.includes(j.type)) return false;
  // a job may ask for more than memory: e.g. the AI question, only a computer that has the model asked for
  if (h.canTake && !h.canTake(w, j)) return false;
  const need = (h.needs && h.needs.ramMB) || 0;
  return !need || (Number(w.caps.ramMB) || 0) >= need;
}

/**
 * A worker asks for work. → up to `max` jobs, now its own until their lease ends. The best job first: the highest
 * priority, what a person asked for before what the program queued, the oldest.
 */
// quick work (a question to the AI of a computer): a lane of its own on each computer, never behind the long jobs
// (and the research of ONE product a person waits for: its own lane too — codes.one, lib/jobtypes.js)
const QUICK = new Set(['ai.call', 'codes.one']);
// (9/12) o.personOnly («Παύση»): only what a person asked for and is waiting for (a question to the AI of this computer)
async function claim(workerId, max, types, o) {
  const personOnly = !!(o && o.personOnly);
  const w = await backend.worker(workerId);
  if (!w || w.revoked) return Object.assign([], { revoked: true }); // (10/12: the wait on the line ends at once)
  await touchWorker(w, {});
  const only = Array.isArray(types) && types.length ? new Set(types.map(String)) : null;
  const quick = only && [...only].every((t) => QUICK.has(t));
  const mine = quick ? [] : await backend.byWorker(w.id);
  const room = quick ? 1 : Math.max(0, Math.min(Number(max) || 1, (Number(w.caps.slots) || 1) - mine.filter((x) => !QUICK.has(x.type)).length));
  if (!room) return [];
  // (10/12 «η έρευνα τιμών κρατά πολλές θέσεις… δεν μπορεί παράλληλα;») the catalogs of the competitors (one job per shop,
  //  most of the time waiting politely between two pages) took every runner of the computer at once, and the internet
  //  research waited behind them. While internet research waits in line, a computer reads at most a third of its places
  //  of catalogs (at least 2) — the rest goes on with the products; with nothing else waiting, the catalogs take them all.
  const shopCap = Math.max(2, Math.ceil((Number(w.caps.slots) || 1) / 3));
  let shopsNow = mine.filter((x) => x.type === 'market.shop').length;
  let otherWaits = false;
  if (!quick && (!only || only.has('market.shop')) && shopsNow + room > shopCap) {
    otherWaits = (await backend.live()).some((x) => x.status === 'queued' && x.type !== 'market.shop' && !QUICK.has(x.type) && (!x.notBefore || x.notBefore <= now()) && (!only || only.has(x.type)) && fits(w, x));
  }
  const shopOk = () => !otherWaits || shopsNow < shopCap;
  const noShops = !shopOk();
  const out = [];
  // the backend hands a job to one worker only, even when two ask at the same moment (PostgreSQL: an update that
  // succeeds only while the job is still queued — compare-and-set, lib/db.js takeNext)
  // (7/12) the kinds this computer could take at all (its types, its memory, the cloud's limits): the database reads only
  //  those — fits() still decides each job (a job may ask for more, e.g. a model of the AI)
  const kinds = [...handlers.keys()].filter((t) => (!only || only.has(t)) && !(noShops && t === 'market.shop') && fits(w, { type: t, payload: {} }));
  if (!kinds.length) return [];
  for (let i = 0; i < room; i++) {
    const j = await backend.takeNext((x) => fits(w, x) && (!only || only.has(x.type)) && (x.type !== 'market.shop' || shopOk()) && (!personOnly || x.by === 'person') && (!x.notBefore || x.notBefore <= now()), (x) => {
      // (7/12) the time it waited in line, from its creation (or from the moment it was allowed again) — counted once per try
      perf().jobTimes(x.type, now() - Math.max(Date.parse(x.createdAt) || now(), Number(x.notBefore) || 0), null);
      x.status = 'assigned'; x.workerId = w.id; x.workerName = w.name; x.attempts++; x.leaseUntil = now() + LEASE_MS;
      x.startedAt = iso(); x.firstStartedAt = x.firstStartedAt || x.startedAt; x.beatAt = now(); x.restartGrace = 0; x.progress = { done: 0, total: 0, msg: 'Ξεκινάει στο ' + w.name };
    }, { types: shopOk() ? kinds : kinds.filter((t) => t !== 'market.shop') });
    if (!j) break;
    if (j.type === 'market.shop') shopsNow++;
    const h = handler(j.type);
    out.push({ id: j.id, type: j.type, attempt: j.attempts, payload: h.prepare ? await h.prepare(j.payload, j) : j.payload, leaseMs: LEASE_MS });
  }
  if (out.length) changed();
  return out;
}
/**
 * (10/12) claim() — and when there is nothing now, wait up to `ms` ON the line: the moment a job this computer may take
 * is in line, it is taken and answered (one of the waiting computers gets it: the hand-out stays compare-and-set). `o` may
 * be a function (what holds NOW: «Παύση» may come while it waits) · `gone()` true = stop waiting (the computer hung up,
 * the program closes, it is paused) → [] at once.
 */
async function waitClaim(workerId, max, types, o, ms, gone) {
  const opts = () => (typeof o === 'function' ? o() : o);
  const stop = () => (typeof gone === 'function' ? !!gone() : false);
  const until = now() + Math.max(0, Math.min(Number(ms) || 0, 60000));
  const only = Array.isArray(types) && types.length ? new Set(types.map(String)) : null;
  for (;;) {
    if (stop()) return [];
    const got = await claim(workerId, max, types, opts());
    if (got.length || got.revoked || stop()) return got;
    const left = until - now();
    if (left <= 0) return [];
    await new Promise((res) => {
      const w = { only, wid: workerId, wake: () => { clearTimeout(t); waiters.delete(w); res(); } };
      const t = setTimeout(w.wake, left);
      waiters.add(w);
    });
  }
}
/** How many computers' workers wait on the line now (the screens / tests). */
function waiting() { return waiters.size; }

/**
 * The last steps of a job as the computer sent them (searches, pages, AI questions — lib/codefind.js io.act): only known
 * kinds, short texts, at most 14 (never a whole page or anything else a computer might send).
 */
const ACT_KINDS = new Set(['q', 'r', 'open', 'page', 'ai']);
function actsOf(list) {
  if (!Array.isArray(list)) return null;
  const s = (v, n) => (v == null ? undefined : String(v).slice(0, n));
  return list.filter((e) => e && ACT_KINDS.has(e.k)).slice(-14).map((e) => {
    const o = { k: e.k, at: Number(e.at) || now() };
    for (const [k, n] of [['t', 140], ['p', 80], ['u', 200], ['o', 20], ['w', 120]]) if (e[k] != null && e[k] !== '') o[k] = s(e[k], n);
    if (e.n != null) o.n = Number(e.n) || 0;
    if (e.o != null) o.o = Number(e.o) || 0;
    if (e.s != null) o.s = Number(e.s) || 0;
    if (Array.isArray(e.e)) o.e = e.e.slice(0, 6).map((x) => s(x, 20));
    if (Array.isArray(e.x) && e.x.length) o.x = e.x.slice(0, 6).map((x) => s(x, 20));
    return o;
  });
}
const actLast = (a) => (Array.isArray(a) && a.length ? a[a.length - 1].at + a[a.length - 1].k : '');
/** «Still working»: the lease is extended, the progress shown. → { cancel } (the person stopped it: end now). */
// (attempt fencing: a try of a job that was given out again — even to the same computer — is not the job any more)
const staleTry = (j, attempt) => attempt != null && attempt !== '' && Number(attempt) !== Number(j.attempts);
function heartbeat(workerId, jobId, progress, logLines, partial, attempt) {
  if (taking.has(jobId)) return Promise.resolve({ cancel: false, taking: true }); // its result is here and is being taken in
  return turn(jobId, () => beatNow(workerId, jobId, progress, logLines, partial, attempt));
}
async function beatNow(workerId, jobId, progress, logLines, partial, attempt) {
  const j = await backend.job(jobId);
  if (!j || j.workerId !== workerId || !LIVE.has(j.status) || staleTry(j, attempt)) return { cancel: true, gone: true };
  j.status = 'running';
  j.leaseUntil = now() + LEASE_MS;
  j.beatAt = now();
  if (progress) {
    const np = { done: Number(progress.done) || 0, total: Number(progress.total) || 0, msg: String(progress.msg || '').slice(0, 300) };
    const act = actsOf(progress.act);
    if (act) np.act = act;
    // (real progress: the count or the step changed, or a new search / page — a «still working» alone is not progress)
    if (!j.progress || np.done !== j.progress.done || np.msg !== j.progress.msg || np.total !== j.progress.total || (act && actLast(act) !== actLast(j.progress.act))) j.progressAt = now();
    j.progress = np;
  }
  const newLog = Array.isArray(logLines) && logLines.length > 0;
  if (newLog) { j.log = (j.log || []).concat(logLines.map((l) => String(l).slice(0, 200))).slice(-40); }
  // a part of the result, handed in while the work goes on: taken in now (a computer that goes off loses nothing)
  let took = 0;
  if (partial && typeof partial === 'object') took = await takePartial(j, partial);
  if (await backend.save(j, { light: !took, log: newLog }) === false) return { cancel: true, gone: true };
  const w = await backend.worker(workerId);
  if (w) await touchWorker(w, {});
  changed();
  return { cancel: !!j.cancel, took };
}
/** A part of a job's result (handler.applyPartial → the keys it wrote): remembered, so a retry does not redo them. */
async function takePartial(j, partial) {
  const h = handler(j.type);
  if (!h || !h.applyPartial) return 0;
  let keys = [];
  const t0 = now();
  try { keys = (await h.applyPartial(j, partial)) || []; } catch (e) { console.error('[coord partial]', j.type, e.message); return 0; }
  perf().partialTaken(keys.length, now() - t0);
  if (keys.length) j.payload = Object.assign({}, j.payload, { doneKeys: [...new Set((j.payload.doneKeys || []).concat(keys))].slice(0, 500) });
  return keys.length;
}

/**
 * The result of a job. Taken in once: a second delivery of the same result (same idempotency key) is answered «ok»
 * without doing anything; a result for a job that is no longer this worker's is refused.
 */
function complete(workerId, jobId, idemKey, result, attempt) {
  return turn(jobId, async () => { taking.add(jobId); try { return await completeNow(workerId, jobId, idemKey, result, attempt); } finally { taking.delete(jobId); } });
}
async function completeNow(workerId, jobId, idemKey, result, attempt) {
  const j = await backend.job(jobId);
  if (!j) return { ok: false, error: 'Η εργασία δεν υπάρχει.' };
  if (j.status === 'completed') return j.idem && j.idem === idemKey ? { ok: true, again: true } : { ok: false, error: 'Η εργασία έχει ήδη ολοκληρωθεί από άλλον.' };
  if (j.workerId !== workerId || !LIVE.has(j.status) || staleTry(j, attempt)) return { ok: false, error: 'Η εργασία δεν είναι πια δική σου (έληξε ο χρόνος ή σταμάτησε).' };
  const h = handler(j.type);
  let summary = null;
  try { summary = h.apply ? await h.apply(j, result) : result; } catch (e) {
    // (23/12) the disk / the database refused for a moment: the computer keeps the result and sends it again (worker.js
    //  deliver, up to 20′) — before, minutes of research were thrown away as «απέτυχε»
    if (passing(e)) throw Object.assign(new Error('Το αποτέλεσμα δεν γράφτηκε ακόμα (' + e.message + ')· ξαναστείλε το σε λίγο.'), { status: 503, retry: true });
    j.error = 'Το αποτέλεσμα δεν έγινε δεκτό: ' + e.message;
    return finish(j, 'failed');
  }
  j.idem = String(idemKey || '');
  j.result = summary === undefined ? null : summary;
  return finish(j, j.cancel ? 'cancelled' : 'completed');
}
function ev(e) { try { require('./events').record(e); } catch (_) { /* the log never breaks the queue */ } }
async function finish(j, status, o) {
  const was = j.status, wasAt = j.completedAt;
  j.status = status; j.completedAt = iso(); j.leaseUntil = 0;
  if (status === 'completed' && j.startedAt) perf().jobTimes(j.type, null, now() - (Date.parse(j.startedAt) || now()));
  if (status === 'failed') ev({ severity: 'error', service: 'queue', code: 'JOB_FAILED', message: `${j.label || j.type}: ${j.error || 'απέτυχε'} (προσπάθειες ${j.attempts}/${j.maxAttempts})`, jobId: j.id });
  if (status !== 'completed' && status !== 'failed') j.progress = Object.assign({}, j.progress, { msg: status === 'cancelled' ? 'Σταμάτησε.' : j.progress.msg });
  if (await backend.save(j, o) === false) { j.status = was; j.completedAt = wasAt; return null; } // (taken by a computer meanwhile)
  try { require('./journal').queue(j, status); } catch (_) { /* the day's journal never breaks the queue */ }
  const h = handler(j.type);
  if (h && h.after) { try { await h.after(j); } catch (e) { console.error('[coord after]', j.type, e.message); } }
  changed();
  // (10/12) a place of that computer is free: its runners waiting on the line ask again
  if (j.workerId) ready('', j.workerId);
  return { ok: status === 'completed', status };
}

/** The worker could not do it. Retryable errors go back to the queue (a little later), up to maxAttempts. */
function fail(workerId, jobId, error, retryable, attempt) { return turn(jobId, () => failNow(workerId, jobId, error, retryable, attempt)); }
async function failNow(workerId, jobId, error, retryable, attempt) {
  const j = await backend.job(jobId);
  if (!j || j.workerId !== workerId || !LIVE.has(j.status) || staleTry(j, attempt)) return { ok: false };
  j.error = String(error || 'Άγνωστο σφάλμα').slice(0, 500);
  if (j.cancel) return finish(j, 'cancelled');
  if (retryable !== false && j.attempts < j.maxAttempts) return requeue(j, 30000 * j.attempts);
  return finish(j, 'failed');
}
/**
 * The computer gives a job back (it updates itself, a person switched it off, it closes): to the queue at once and the
 * try is not counted — up to 5 times for one job (a computer that always gives it back does not hold it for ever).
 */
function release(workerId, jobId, attempt, why, afterMs) { return turn(jobId, () => releaseNow(workerId, jobId, attempt, why, afterMs)); }
async function releaseNow(workerId, jobId, attempt, why, afterMs) {
  const j = await backend.job(jobId);
  if (!j || j.workerId !== workerId || !LIVE.has(j.status) || staleTry(j, attempt)) return { ok: false };
  if (j.cancel) return finish(j, 'cancelled');
  // (31/12, B225) «again in a few minutes» (the engines rest) is no failure of the job, however often: its wait (≥30″)
  //  keeps it from turning in a circle. Only a hand-out given back at once is counted (after 5: a try each)
  if (!(Number(afterMs) > 0)) j.releases = (j.releases || 0) + 1;
  if (Number(afterMs) > 0 || j.releases <= 5) j.attempts = Math.max(0, (j.attempts || 1) - 1);
  j.error = String(why || 'Ο υπολογιστής την έδωσε πίσω.').slice(0, 200);
  ev({ severity: 'info', service: 'queue', code: 'JOB_RELEASED', message: `${j.label || j.type}: ${j.workerName || workerId} την έδωσε πίσω (${j.error}) — ξανά στη σειρά`, jobId: j.id });
  if (j.attempts >= j.maxAttempts) return finish(j, 'failed');
  // (7/12) «again in a few minutes» (the engines of that computer rest): never more than half an hour
  return requeue(j, Math.max(0, Math.min(30 * 60000, Number(afterMs) || 0)));
}
async function requeue(j, delayMs) {
  j.status = 'queued'; j.workerId = ''; j.leaseUntil = 0; j.notBefore = now() + (delayMs || 0);
  j.progress = { done: 0, total: 0, msg: 'Ξανά στη σειρά' + (j.error ? ' (' + j.error.slice(0, 80) + ')' : '') };
  await backend.save(j);
  changed();
  // (10/12) back in line: the computers waiting on the line hear it now — or the moment it is allowed again
  const type = j.type;
  if (!(delayMs > 0)) ready(type);
  else { const t = setTimeout(() => ready(type), delayMs + 50); if (t.unref) t.unref(); }
  return { ok: true, requeued: true };
}

/** Stop a job: one in line leaves it; a running one is told at its next heartbeat. */
function cancel(jobId) { return turn(jobId, () => cancelNow(jobId)); }
async function cancelNow(jobId) {
  let j = await backend.job(jobId);
  if (!j || !LIVE.has(j.status)) return j ? view(j) : null;
  if (j.status === 'queued') {
    if (await finish(j, 'cancelled', { ifStatus: 'queued' })) return view(j);
    j = await backend.job(jobId); // (a computer took it at this very moment: told to stop, as a running one)
    if (!j || !LIVE.has(j.status)) return j ? view(j) : null;
  }
  j.cancel = true; j.progress = Object.assign({}, j.progress, { msg: 'Σταματάει…' });
  await backend.save(j);
  changed();
  return view(j);
}

/**
 * Is this job still worked on, by what its computer says (the jobs of its runners, in its load report every 3 s)?
 * Set by the program; lib/coord knows no load reports. → true | false | null (nothing known: the lease decides).
 */
let aliveCheck = null;
function setAliveCheck(fn) { aliveCheck = typeof fn === 'function' ? fn : null; }
// (31/12, B226) was this program itself blocked in the last minute? Then the «still working» of the computers wait unread
// behind the sweep, and silence says nothing about them (its opening: 4 researches «failed» in the same moment)
let chokedCheck = null;
function setChokedCheck(fn) { chokedCheck = typeof fn === 'function' ? fn : null; }
function choked() { try { return !!(chokedCheck && chokedCheck()); } catch (_) { return false; } }
// a computer that says its runner still works on the job, while its «still working» does not arrive (a slow answer of
// the cloud, a request that hangs): the job waits up to 10 minutes since its last «still working», not 90 seconds
const ALIVE_GRACE_MS = Number(process.env.SFK_ALIVE_GRACE_MS) || 10 * 60000;
// A restart of the central PC: the computers could not reach it meanwhile — no «still working»,
// no result delivered. A job that was running when this program started gets ONE more lease of this length, counted
// from the start, instead of being taken away at the first sweep (24/11: LEASE_EXPIRED / JOB_FAILED after deploys).
const RESTART_GRACE_MS = Number(process.env.SFK_RESTART_GRACE_MS) || 3 * 60000;
let startedAt = Date.now(); // (when this program started: jobs that beat before it ran on the previous instance)
let lastSweep = 0;
/** Every few seconds: leases that ended go back to the queue; workers not heard of are offline. */
async function sweep() {
  const t = now();
  // the program itself could not run for a while (a small cloud machine busy, a restart): the «still working» of the
  // computers waited in line too — the leases that ended meanwhile get one more lease before they are taken away
  const SWEEP_GAP = Number(process.env.SFK_SWEEP_GAP_MS) || 45000;
  // (the real clock of this machine: how long the program itself did not run — not the time of the queue)
  const wall = Number(process.hrtime.bigint() / 1000000n); // (monotonic: a changed clock does not count)
  const stalled = !!lastSweep && wall - lastSweep > SWEEP_GAP;
  lastSweep = wall;
  for (const seen of await backend.live()) {
    // work the program queued by itself that nobody could take for days (all computers off): it ends, said why;
    // the program queues what is still needed anew (a person's request never expires)
    const h = handler(seen.type);
    if (seen.status === 'queued' && seen.auto && h && h.expireMs && t - new Date(seen.createdAt).getTime() > h.expireMs) { seen.error = 'Κανείς δεν την πήρε για μέρες (υπολογιστές κλειστοί): μπαίνει ξανά στη σειρά όταν χρειαστεί.'; await finish(seen, 'cancelled', { ifStatus: 'queued' }); continue; }
    if (seen.status === 'queued' || !seen.leaseUntil || seen.leaseUntil > t) continue;
    // (23/12) something is happening to this job right now (its result is being taken in, its «still working» arrives):
    //  it is not lost — looked at again in a few seconds. And what is decided below is decided on the job as it is NOW
    if (turns.has(seen.id)) continue;
    await turn(seen.id, async () => {
      const j = await backend.job(seen.id);
      if (j && LIVE.has(j.status) && j.status !== 'queued' && j.leaseUntil && j.leaseUntil <= t) await expired(j, t, stalled);
    });
  }
  let any = false;
  for (const w of await backend.workers()) {
    const online = !w.revoked && t - new Date(w.lastSeen || 0).getTime() < OFFLINE_MS;
    if (w.online !== online) { w.online = online; await backend.saveWorker(w, { light: true }); any = true; }
  }
  if (any) changed();
}
/** The lease of a running job ended: one more lease, back in the queue, or the end of its tries. */
async function expired(j, t, stalled) {
    if (j.workerId !== 'cloud' && !j.cancel && (j.beatAt || 0) < startedAt && !j.restartGrace) {
      j.restartGrace = startedAt; j.leaseUntil = startedAt + RESTART_GRACE_MS;
      if (j.leaseUntil > t) { await backend.save(j, { light: true }); return; }
    }
    let still = null;
    if (j.workerId !== 'cloud' && !j.cancel) {
      try { still = aliveCheck ? aliveCheck(j) : null; } catch (_) { still = null; }
      // its computer's worker started AFTER this job was given (an update, a restart — 29/11: 7 failed at once): not the
      // job's fault — back to the queue without using up a try (up to 3 times)
      if (still !== true) {
        const wk = await backend.worker(j.workerId);
        const boot = Number(wk && wk.caps && wk.caps.boot) || 0;
        if (boot && j.startedAt && new Date(j.startedAt).getTime() < boot && (j.restarts || 0) < 3) {
          j.restarts = (j.restarts || 0) + 1; j.attempts = Math.max(0, (j.attempts || 1) - 1);
          j.error = `Ο worker του «${j.workerName || j.workerId}» ξεκίνησε ξανά: η εργασία συνεχίζει από όπου έμεινε.`;
          ev({ severity: 'info', service: 'queue', code: 'WORKER_RESTART_REQUEUE', message: `${j.label || j.type}: ${j.error}` });
          await requeue(j, 0);
          return;
        }
      }
      if (stalled || ((still === true || (still === null && choked())) && t - (j.beatAt || 0) < ALIVE_GRACE_MS)) { j.leaseUntil = t + LEASE_MS; await backend.save(j, { light: true }); return; }
    }
    // given out, never started (no «still working» at all): the answer of the hand-out was lost on the way (a restart,
    // the network) — back to the queue at once, WITHOUT using up a try
    if (still === false && j.status === 'assigned') {
      j.attempts = Math.max(0, (j.attempts || 1) - 1);
      j.error = '';
      ev({ severity: 'info', service: 'queue', code: 'CLAIM_LOST', message: `${j.label || j.type}: η ανάθεση στο ${j.workerName || j.workerId} δεν έφτασε σε εργάτη — ξανά στη σειρά (χωρίς να χαθεί προσπάθεια)` });
      await requeue(j, 0);
      return;
    }
    // (the computer answers and says none of its runners has this job: said so — not «stopped answering»)
    j.error = still === false ? `Ο υπολογιστής «${j.workerName || j.workerId}» απαντά, αλλά κανένας εργάτης του δεν δουλεύει πια αυτή την εργασία.` : `Ο υπολογιστής «${j.workerName || j.workerId}» σταμάτησε να απαντά.`;
    ev({ severity: 'warn', service: 'queue', code: 'LEASE_EXPIRED', message: `${j.label || j.type}: ${j.error} — ${j.cancel ? 'ακυρώνεται' : j.attempts < j.maxAttempts ? 'ξανά στη σειρά' : 'τέλος προσπαθειών'}`, jobId: j.id });
    if (j.cancel) await finish(j, 'cancelled');
    else if (j.attempts < j.maxAttempts) await requeue(j, 0);
    else await finish(j, 'failed');
}

// ---------- workers ----------
/** A one-off code (15 minutes) an administrator gives to a new computer. */
async function newPairing(by, minutes) {
  const code = Array.from(crypto.randomBytes(8)).map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  // 15 minutes for a code typed by hand; the one inside an installer file lives longer (one use, all the same)
  const m = Math.max(5, Math.min(48 * 60, Number(minutes) || 15));
  await backend.savePairing({ hash: sha(code), by: by || '', until: now() + m * 60000 });
  return { code: code.slice(0, 4) + '-' + code.slice(4), minutes: m };
}
/** A computer with a pairing code becomes a worker. → { id, token } (the token is shown only this once). */
async function pair(code, name, caps) {
  const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const p = c.length === 8 ? await backend.takePairing(sha(c)) : null;
  if (!p || p.until < now()) throw Object.assign(new Error('Ο κωδικός δεν ισχύει (λάθος ή έληξε). Φτιάξε νέο από Ρυθμίσεις → Υπολογιστές.'), { status: 403 });
  const token = 'sfkw_' + crypto.randomBytes(32).toString('base64url');
  // a new computer starts stopped (it uses nothing until a person switches it on: Ρυθμίσεις → Σύστημα)
  const w = { id: U.uid('w'), name: U.collapse(String(name || 'Υπολογιστής')).slice(0, 60), tokenHash: sha(token), caps: cleanCaps(caps), createdAt: iso(), by: p.by, mode: 'off', lastSeen: iso(), online: true, revoked: false, load: 0, done: 0, failed: 0 };
  await backend.saveWorker(w);
  changed();
  return { id: w.id, name: w.name, token };
}
function cleanCaps(caps) {
  const c = caps || {};
  return {
    cpus: Math.max(0, Math.min(256, Number(c.cpus) || 0)), cpuModel: String(c.cpuModel || '').slice(0, 80), ramMB: Math.max(0, Number(c.ramMB) || 0), freeMB: Math.max(0, Number(c.freeMB) || 0),
    version: String(c.version || '').slice(0, 20), platform: String(c.platform || '').slice(0, 20), types: Array.isArray(c.types) ? c.types.map(String).slice(0, 30) : [],
    // (as many as the computer says, up to 32: a cap of 4 left 8 of the 12 runners of a strong PC without work)
    slots: Math.max(1, Math.min(32, Number(c.slots) || 1)), battery: !!c.battery, busyUser: !!c.busyUser,
    ollama: Array.isArray(c.ollama) ? c.ollama.map((x) => String(x).slice(0, 80)).slice(0, 20) : null,
    // why its Ollama can / cannot answer (shown in Ρυθμίσεις → Υπολογιστές and in the AI test)
    ollamaInfo: c.ollamaInfo && typeof c.ollamaInfo === 'object' ? { ok: !!c.ollamaInfo.ok, version: String(c.ollamaInfo.version || '').slice(0, 20), error: String(c.ollamaInfo.error || '').slice(0, 200), at: Number(c.ollamaInfo.at) || 0 } : null,
    // (30/11) each model's size and whether Ollama says it SEES (the roles of lib/aimodels.js), and the graphics card
    ollamaModels: Array.isArray(c.ollamaModels) ? c.ollamaModels.slice(0, 20).filter((m) => m && m.name).map((m) => ({ name: String(m.name).slice(0, 80), size: Math.max(0, Number(m.size) || 0), vision: !!m.vision })) : null,
    gpu: c.gpu && typeof c.gpu === 'object' ? { name: String(c.gpu.name || '').slice(0, 60), vramMB: Math.max(0, Number(c.gpu.vramMB) || 0) } : null,
    rev: String(c.rev || '').slice(0, 20),
    // when its worker process started (a worker from 2026-11-29b on): a new one = the old one's jobs are gone
    boot: Math.max(0, Number(c.boot) || 0),
  };
}
/** The worker of a token (constant-time compare of the hashes), or null. */
async function workerByToken(token) {
  const t = String(token || '');
  if (!t.startsWith('sfkw_')) return null;
  const h = sha(t);
  const w = await backend.workerByHash(h);
  if (!w || w.revoked) return null;
  const a = Buffer.from(w.tokenHash), b = Buffer.from(h);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? w : null;
}
/** (31/12) Does the program know this computer? 'yes' | 'removed' (a person took it away) | '' */
async function knows(id) { const w = await backend.worker(String(id || '')); return !w ? '' : w.revoked ? 'removed' : 'yes'; }
/** (31/12) «Is this really my program?» — asked by a computer before it sends its key to a NEW address: only the program that
 *  knows the key can answer; the key itself is never sent for it. */
async function prove(id, nonce) {
  const w = await backend.worker(String(id || ''));
  if (!w || w.revoked || !/^[\w-]{16,80}$/.test(String(nonce || ''))) return '';
  return crypto.createHmac('sha256', w.tokenHash).update('sfk-who:' + nonce).digest('hex');
}
async function touchWorker(w, caps) {
  const t = now();
  const before = w.online;
  // (7/12) what the computer IS (its start, its slots, its kinds…) is always written at once; only «last seen» waits
  //  (the time Ollama was last asked changes at every hello and says nothing new)
  const print = (c) => JSON.stringify(Object.assign({}, c || {}, { ollamaInfo: c && c.ollamaInfo ? Object.assign({}, c.ollamaInfo, { at: 0 }) : null }));
  const was = print(w.caps);
  if (caps && Object.keys(caps).length) w.caps = cleanCaps(Object.assign({}, w.caps, caps));
  w.online = true;
  // the last sign of life is written at most once a minute (a heartbeat every few seconds would be a write each time)
  const stale = t - new Date(w.lastSeen || 0).getTime() > 60000;
  w.lastSeen = iso(t);
  await backend.saveWorker(w, { light: !stale && before && print(w.caps) === was });
}
/** How a computer works: 'always' (in the background), 'app' (only while the program is open somewhere), 'off'. */
async function setMode(id, mode) {
  const w = await backend.worker(id);
  if (!w || w.revoked) return false;
  w.mode = ['always', 'app', 'off'].includes(mode) ? mode : 'always';
  w.modeAt = iso(); // (a person chose it: kept over an older setting, lib/coord-safe.js)
  await backend.saveWorker(w);
  // switched off by a person: what it was doing goes back to the queue now (another computer or the cloud takes it),
  // without using up a try; its runners learn it at their next «still working» and stop
  if (w.mode === 'off') for (const j of await backend.byWorker(id)) if (j.type !== 'ai.call') await release(id, j.id, null, 'Ο υπολογιστής σταμάτησε από τις Ρυθμίσεις.');
  changed();
  return true;
}
/** How much of a computer the work may use: 'gentle' (Ήπια) · 'normal' (Κανονική) · 'boost' (Ενίσχυση) — lib/perf.js. */
async function setPerf(id, profile) {
  const w = await backend.worker(id);
  if (!w || w.revoked) return false;
  w.perf = ['gentle', 'normal', 'boost'].includes(profile) ? profile : 'normal';
  await backend.saveWorker(w);
  changed();
  return true;
}
/** When the computer works fully (30/11): { night, idle, full } — lib/userpresence.js. */
async function setWhen(id, when) {
  const w = await backend.worker(id);
  if (!w || w.revoked) return false;
  w.when = require('./userpresence').normWhen(when);
  await backend.saveWorker(w);
  changed();
  return true;
}
async function hello(workerId, caps) {
  const w = await backend.worker(workerId);
  if (!w) return null;
  const before = Number(w.caps && w.caps.boot) || 0, boot = Number(caps && caps.boot) || 0;
  await touchWorker(w, caps || {});
  // (29/11: LEASE_EXPIRED ×60 a day, failed research «σταμάτησε να απαντά» after every update or restart of the PC) The
  // computer's worker started again: what its old process held is not running any more — back to the queue now, without
  // using up a try (up to 3 such restarts per job), instead of waiting 90″ and counting it as the job's failure
  if (boot && before && boot > before) {
    let n = 0;
    for (const seen of await backend.byWorker(workerId)) await turn(seen.id, async () => {
      const j = await backend.job(seen.id);
      if (!j || !LIVE.has(j.status) || j.status === 'queued' || j.workerId !== workerId) return;
      const started = j.startedAt ? new Date(j.startedAt).getTime() : 0;
      if (started && started >= boot) return; // (given to the new process already)
      j.restarts = (j.restarts || 0) + 1;
      j.error = `Ο worker του «${w.name}» ξεκίνησε ξανά (ενημέρωση / επανεκκίνηση): η εργασία συνεχίζει από όπου έμεινε.`;
      if (j.cancel) await finish(j, 'cancelled');
      else if (j.restarts <= 3) { j.attempts = Math.max(0, (j.attempts || 1) - 1); await requeue(j, 0); }
      else return; // (a job that keeps meeting restarts ends the usual way, with its lease)
      n++;
    });
    if (n) ev({ severity: 'info', service: 'queue', code: 'WORKER_RESTART_REQUEUE', message: `${w.name}: ο worker ξεκίνησε ξανά — ${n} ${n === 1 ? 'εργασία ξαναμπήκε' : 'εργασίες ξαναμπήκαν'} στη σειρά χωρίς να χαθεί προσπάθεια` });
  }
  changed();
  return w;
}
async function revoke(id) {
  const w = await backend.worker(id);
  if (!w) return false;
  w.revoked = true; w.online = false;
  await backend.saveWorker(w);
  // its jobs go back to the queue at once
  for (const seen of await backend.byWorker(id)) await turn(seen.id, async () => {
    const j = await backend.job(seen.id);
    if (!j || !LIVE.has(j.status) || j.status === 'queued' || j.workerId !== id) return;
    j.error = 'Ο υπολογιστής αφαιρέθηκε.';
    if (j.cancel) await finish(j, 'cancelled'); else await requeue(j, 0);
  });
  changed();
  ready('', id); // (10/12) its runners waiting on the line hear it now (not at the end of their wait)
  return true;
}

// ---------- the cloud as the last worker ----------
let cloudBusy = false;
/**
 * At the start of the program: the jobs the cloud itself was doing when it stopped (a restart, a deploy) are not
 * running any more — they go back to the queue at once (they used to wait an hour for their lease), counted as a try.
 */
async function recoverCloud() {
  let n = 0;
  for (const j of await backend.live()) {
    if (j.workerId !== 'cloud' || j.status === 'queued') continue;
    // a restart of the cloud (a new version, the free plan's sleep) is not the job's fault: it does not use up one of
    // its tries — up to 3 restarts (a job that brings the machine down every time still ends, said why)
    j.restarts = (j.restarts || 0) + 1;
    j.error = 'Το πρόγραμμα στο cloud ξεκίνησε ξανά στη μέση της εργασίας.';
    if (j.cancel) await finish(j, 'cancelled');
    else if (j.restarts <= 3) { j.attempts = Math.max(0, (j.attempts || 1) - 1); await requeue(j, 0); }
    else await finish(j, 'failed');
    n++;
  }
  return n;
}
// whether a computer should work now (its mode, set by the program: lib/coord knows no screens) — a stopped computer
// never keeps work from the cloud
let activeCheck = null;
function setActiveCheck(fn) { activeCheck = typeof fn === 'function' ? fn : null; }
/** Is any computer of the shops able to take this job now (or lately)? */
async function someoneFor(j) {
  const t = now();
  for (const w of await backend.workers()) if (!w.revoked && fits(w, j) && (!activeCheck || activeCheck(w)) && t - new Date(w.lastSeen || 0).getTime() < CLOUD_AFTER_MS) return true;
  return false;
}
/**
 * (30/11 «πότε μεταβαίνει από το cloud στον υπολογιστή — στόχος ο χρόνος») A computer that can take this job is here NOW
 * (seen in the last minute, active by its mode)? The cloud (0,1 CPU, a light plan) then hands its running job over.
 */
const HANDOVER_SEEN_MS = 60000, HANDOVER_MIN_LEFT_MS = Number(process.env.SFK_HANDOVER_MIN_LEFT_MS) || 60000;
async function someoneNow(j) {
  const t = now();
  for (const w of await backend.workers()) if (!w.revoked && fits(w, j) && (!activeCheck || activeCheck(w)) && t - new Date(w.lastSeen || 0).getTime() < HANDOVER_SEEN_MS) return w;
  return null;
}
/** How long the cloud still needs for a job, from its own pace (null: it cannot tell yet). */
function leftMs(j) {
  const p = j.progress || {}, t0 = j.startedAt ? new Date(j.startedAt).getTime() : 0;
  if (!t0 || !(p.total > 0) || !(p.done > 0)) return null;
  return ((now() - t0) / p.done) * Math.max(0, p.total - p.done);
}
/**
 * Called every few seconds: when a job has waited and no computer can take it, the cloud does it itself, in this
 * process, one at a time (a small machine). The handler's run() is the same code a worker runs.
 */
async function cloudTick(opts) {
  if (cloudBusy) return false;
  const o = opts || {};
  // never beside other heavy work of this machine (one big job at a time on a small cloud machine)
  if (o.canRun && !o.canRun()) return false;
  const waiting = (await backend.live()).filter((j) => j.status === 'queued' && (!j.notBefore || j.notBefore <= now()) && fits({ id: 'cloud' }, j) && !(j.pcOnlyUntil > now()));
  let pick = null;
  for (const j of waiting.sort(order)) {
    if (o.always || !(await someoneFor(j))) { pick = j; break; }
  }
  if (!pick) return false;
  cloudBusy = true;
  const w = { id: 'cloud', name: 'cloud' };
  try {
    const j = await backend.takeNext((x) => x.id === pick.id, (x) => { x.status = 'running'; x.workerId = 'cloud'; x.workerName = 'cloud'; x.attempts++; x.leaseUntil = now() + 3600e3; x.startedAt = iso(); });
    if (!j) return false;
    const h = handler(j.type);
    const payload = h.prepare ? await h.prepare(j.payload, j) : j.payload;
    const ctl = new AbortController();
    const api = {
      signal: ctl.signal, id: j.id, type: j.type, cloud: true,
      cancelled: () => !!j.cancel,
      partial: (part) => turn(j.id, async () => { try { if (await takePartial(j, part)) { const cur = await backend.job(j.id); if (cur && cur.cancel) j.cancel = true; await backend.save(j); } } catch (_) { /* the whole result comes at the end anyway */ } }),
      progress: (done, total, msg) => { j.progress = { done: done == null ? j.progress.done : done, total: total == null ? j.progress.total : total, msg: msg || j.progress.msg }; j.leaseUntil = now() + 3600e3; changed(); },
      log: (l) => { j.log = (j.log || []).concat([String(l).slice(0, 300)]).slice(-100); },
      act: (e) => { const a = ((j.progress || {}).act || []).concat([Object.assign({ at: now() }, e)]); j.progress = Object.assign({}, j.progress, { act: actsOf(a) }); },
    };
    let checks = 0, handTo = null;
    const stopWatch = setInterval(async () => {
      const cur = await backend.job(j.id); if (cur && cur.cancel) { j.cancel = true; ctl.abort(); return; }
      // every 15″: a computer came back and the job needs more than a minute here → hand it over (its partial results are
      // already kept; the computer goes on from them — nothing is lost, no try is used up)
      if (++checks % (Number(process.env.SFK_HANDOVER_EVERY) || 15) || handTo || o.always) return;
      const left = leftMs(j);
      const started = j.startedAt ? now() - new Date(j.startedAt).getTime() : 0;
      if (left != null ? left < HANDOVER_MIN_LEFT_MS : started < 30000) return;
      const w = await someoneNow(j).catch(() => null);
      if (w) { handTo = w; ctl.abort(); }
    }, 1000);
    try {
      const result = await h.run(payload, api);
      if (handTo && !j.cancel) { await handOver(j, handTo); return true; }
      if (j.cancel) await finish(j, 'cancelled');
      else await complete(w.id, j.id, 'cloud-' + j.id + '-' + j.attempts, result);
    } catch (e) {
      if (handTo && !j.cancel) { await handOver(j, handTo); return true; }
      if (j.cancel || (e && e.cancelled)) await finish(j, 'cancelled');
      else await fail(w.id, j.id, e.message, !(e && e.fatal));
    } finally { clearInterval(stopWatch); }
    return true;
  } finally { cloudBusy = false; }
}
/**
 * (30/11 «τι γίνεται αν δύο έρευνες ξεκινήσουν μαζί») Products a person now asks for on their own: taken out of the groups
 * that only WAIT in line (a group that runs keeps them — its results merge, nothing is lost); an emptied group leaves.
 * → how many were taken out.
 */
async function takeOutWaiting(type, keys) {
  const ks = new Set(keys || []);
  if (!ks.size) return 0;
  let n = 0;
  for (const j of await backend.live()) {
    if (j.type !== type || j.status !== 'queued') continue;
    const items = (j.payload && j.payload.items) || [];
    const keep = items.filter((x) => !ks.has(x.k));
    if (keep.length === items.length) continue;
    n += items.length - keep.length;
    // (23/12) only while it still waits: a computer that took it at this very moment keeps it whole (the products are
    //  searched there — before, the group went back in line and was given out a second time)
    if (!keep.length) { if (!await finish(j, 'cancelled', { ifStatus: 'queued' })) n -= items.length; } else {
      j.payload = Object.assign({}, j.payload, { items: keep });
      if (await backend.save(j, { ifStatus: 'queued' }) === false) n -= items.length - keep.length;
      changed();
    }
  }
  return n;
}
/** The cloud gives its job to a computer: back in line for the computers only (10′), the try not counted, said in Συμβάντα. */
async function handOver(j, w) {
  j.attempts = Math.max(0, (j.attempts || 1) - 1);
  j.pcOnlyUntil = now() + 10 * 60000;
  j.error = '';
  j.log = (j.log || []).concat([`Παραδόθηκε από το cloud στον υπολογιστή ${w.name || w.id} (γρηγορότερος)· ό,τι βρέθηκε μένει.`]).slice(-100);
  try { require('./events').record({ severity: 'info', service: 'queue', code: 'HANDOVER_TO_PC', message: `${j.label || j.type}: από το cloud στον υπολογιστή ${w.name || w.id}` }); } catch (_) { /* never stops the queue */ }
  await requeue(j, 0);
  j.progress = { done: 0, total: 0, msg: 'Πάει στον υπολογιστή ' + (w.name || w.id) };
  await backend.save(j);
}
function order(a, b) { return (b.priority - a.priority) || ((a.auto ? 1 : 0) - (b.auto ? 1 : 0)) || a.createdAt.localeCompare(b.createdAt); }

// ---------- views ----------
function view(j) {
  if (!j) return null;
  return { id: j.id, type: j.type, label: j.label, status: j.status === 'assigned' ? 'running' : j.status, queued: j.status === 'queued', cancelling: !!j.cancel && LIVE.has(j.status), worker: j.workerName || '', attempts: j.attempts,
    done: j.progress.done, total: j.progress.total, msg: j.progress.msg, log: (j.log || []).slice(-30), result: j.result, error: j.error || null, startedAt: j.startedAt ? new Date(j.startedAt).getTime() : null,
    endedAt: j.completedAt ? new Date(j.completedAt).getTime() : null, createdAt: j.createdAt, auto: j.auto, distributed: true };
}
async function job(id) { return view(await backend.job(id)); }
/** The job itself (the server checks with it that a computer only fetches data for its own job). */
async function rawJob(id) { return backend ? backend.job(id) : null; }
/** The waiting / running jobs of one type, as they are (with their payload): for whoever keeps the queue fed. */
/** How many jobs (not the quick questions to the AI) a computer holds now — it finishes them before it rests. */
async function heldBy(workerId) { return (await backend.byWorker(workerId)).filter((j) => j.type !== 'ai.call' && (j.status === 'assigned' || j.status === 'running') && !j.cancel).length; }
async function liveOf(type) { return (await backend.live()).filter((j) => j.type === type); }
async function live() { return (await backend.live()).sort(order).map(view); }
async function recent(n) { return (await backend.recent(n || 20)).map(view); }
async function workersView() {
  if (!backend) return []; // (31/12) a screen that asks before the queue is ready
  const t = now();
  const jobsBy = new Map();
  for (const j of await backend.live()) if (j.workerId) { const a = jobsBy.get(j.workerId) || []; a.push(Object.assign(view(j), { log: undefined, result: undefined })); jobsBy.set(j.workerId, a); }
  return (await backend.workers()).filter((w) => !w.revoked).map((w) => ({ id: w.id, name: w.name, caps: w.caps, mode: w.mode || 'off', perf: w.perf || 'normal', when: require('./userpresence').normWhen(w.when), createdAt: w.createdAt, lastSeen: w.lastSeen, online: t - new Date(w.lastSeen || 0).getTime() < OFFLINE_MS, jobs: jobsBy.get(w.id) || [], done: w.done || 0, failed: w.failed || 0 }));
}
/**
 * Everything the queue knows, read ONCE (one moment for every number of the screen «τι κάνει τώρα»): the live jobs as
 * they are (with their times) and the last finished ones. → { at, live: [...], recent: [...] }
 */
async function snapshot(n) {
  const at = now();
  const what = (j) => { const p = j.payload || {}; if (p.comp && p.comp.name) return p.comp.name; const it = Array.isArray(p.items) ? p.items : []; return it.length ? (it[0].name || it[0].k || '') + (it.length > 1 ? ` (+${it.length - 1})` : '') : (p.what || ''); };
  const row = (j) => ({ id: j.id, type: j.type, label: j.label || j.type, status: j.status, workerId: j.workerId || '', worker: j.workerName || '', attempts: j.attempts || 0, maxAttempts: j.maxAttempts || 0,
    what: String(what(j)).slice(0, 120), createdAt: j.createdAt, startedAt: j.startedAt ? new Date(j.startedAt).getTime() : null, beatAt: j.beatAt || null, progressAt: j.progressAt || null,
    leaseUntil: j.leaseUntil || 0, done: (j.progress || {}).done || 0, total: (j.progress || {}).total || 0, msg: (j.progress || {}).msg || '', act: j.status === 'queued' ? [] : (j.progress || {}).act || [], error: j.error || '', cancel: !!j.cancel,
    endedAt: j.completedAt ? new Date(j.completedAt).getTime() : null, auto: !!j.auto, notBefore: j.notBefore || 0 });
  return { at, live: (await backend.live()).map(row), recent: (await backend.recent(n || 60, true)).map(row) };
}
/** For the health check: work stuck (its lease long gone), waiting for days, failed in the last day. */
async function healthOf() {
  const t = now();
  const live = await backend.live();
  const failed = (await backend.recent(100, true)).filter((j) => j.status === 'failed' && j.completedAt && t - new Date(j.completedAt).getTime() < 864e5);
  return {
    queued: live.filter((j) => j.status === 'queued').length, running: live.filter((j) => j.status !== 'queued').length,
    stuck: live.filter((j) => j.status !== 'queued' && j.leaseUntil && j.leaseUntil < t - 5 * 60000).length,
    old: live.filter((j) => j.status === 'queued' && j.createdAt && t - new Date(j.createdAt).getTime() > 2 * 864e5).length,
    failed: failed.length,
    // (the last 3 hours apart: failures of a problem already solved do not keep the queue yellow for a whole day)
    failedRecent: failed.filter((j) => t - new Date(j.completedAt).getTime() < 3 * 3600e3).length,
  };
}
async function stats() {
  const l = await backend.live();
  const ws = await workersView();
  return { queued: l.filter((j) => j.status === 'queued').length, running: l.filter((j) => j.status !== 'queued').length, workers: ws.length, online: ws.filter((w) => w.online).length };
}

module.exports = { knows, prove, flush, waitClaim, kick, ready, waiting, types, takeOutWaiting, someoneNow, leftMs, handOver, HANDOVER_MIN_LEFT_MS, snapshot, _setStartedAt: (t) => { startedAt = t; }, heldBy, release, setAliveCheck, setChokedCheck, healthOf, someoneFor, setActiveCheck, recoverCloud, takePartial, setMode, setPerf, setWhen, cloudRamMB, liveOf, rawJob, use, register, handler, enqueue, claim, heartbeat, complete, fail, cancel, sweep, newPairing, pair, workerByToken, hello, revoke, cloudTick, job, live, recent, workersView, stats, onChange, LEASE_MS, OFFLINE_MS, sha };
