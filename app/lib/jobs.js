'use strict';
// Background jobs with progress, so long tasks (sync, price research) never block the screen.
//  • One job of each kind at a time (a second request for the same kind gets the one that is running).
//  • Heavy jobs (reading the shops, the price research, the mass searches) take turns: on a small cloud machine
//    two of them together are more than it has. The second one waits in line («Στη σειρά») and starts by itself.
//    What a person asked for goes before what the program started on its own.
//  • Light jobs (one supplier, one brand, one product) start at once, also while a heavy one is running.
//  • Stopping answers at once: the job is marked «σταματάει», its open requests to other sites are cut, and it
//    ends at its next step. A job still waiting in line is simply taken out.
//  • (9/12) «Παύση» (lib/pause.js): what the program would start by itself (auto) is not started while it is on; what a
//    person starts runs as usual, and the work inside it counts as «asked by a person» (its AI questions are answered).
const { uid } = require('./util');
const pause = require('./pause');
// (14/12 «να θυμάται για όλα, όπως την έρευνα») a job started with opts.resume is written down with what is left of it
// and started again after a close / update / crash / «Παύση» (lib/resume.js); a person's «Σταμάτα» or its end forget it
let resumeMod = null;
const R = () => resumeMod || (resumeMod = require('./resume'));
let journalMod = null;
const J = () => journalMod || (journalMod = require('./journal'));

const jobs = new Map();
const listeners = new Set();
function onChange(fn) { listeners.add(fn); }
// how a job's work is started (the server runs it outside the request that asked for it, so every screen —
// also the one that started it — hears about the data it changes)
let runner = (fn) => fn();
function setRunner(r) { runner = r; }
function changed() { for (const fn of listeners) { try { fn(); } catch (_) { /* ignore */ } } }

let heavyLimit = 1;
/** How many heavy jobs may run together (1 on a small machine; the server sets it at start). */
function setHeavyLimit(n) { heavyLimit = Math.max(1, Number(n) || 1); }
const live = (j) => j.status === 'running' || j.status === 'queued';
/** A heavy job that does work here right now (not one that only waits for the shops' computers). */
const heavyWorking = () => [...jobs.values()].some((j) => j.heavy && j.status === 'running' && !j.waitsOnQueue);
const heavyRunning = () => [...jobs.values()].filter((j) => j.heavy && j.status === 'running').length;

/**
 * Start a job. opts: { heavy: takes its turn with the other heavy jobs, auto: started by the program itself }.
 * fn(job) gets: progress(done, total, msg), log(line), cancelled(), signal (cut when the job is stopped).
 */
function start(type, label, fn, opts) {
  opts = opts || {};
  // (9/12) paused: the program starts nothing by itself (said in the answer; nothing is kept for later — the next round
  //  of the program starts it again after «Συνέχεια»)
  if (opts.auto && pause.on()) return { id: '', type, label, status: 'paused', paused: true, heavy: !!opts.heavy, auto: true, done: 0, total: 0, indet: true, msg: pause.TEXT, log: [], result: null, error: null, startedAt: null, endedAt: null };
  for (const j of jobs.values()) {
    if (j.type === type && live(j)) return view(j); // one of each kind at a time
  }
  const ctl = new AbortController();
  const job = { id: uid('j'), type, label, status: 'running', done: 0, total: 0, msg: 'Ξεκινάει…', log: [], result: null, error: null, createdAt: Date.now(), startedAt: Date.now(), endedAt: null, cancel: false, heavy: !!opts.heavy, auto: !!opts.auto, fn, ctl, resume: opts.resume && opts.resume.kind ? opts.resume : null };
  jobs.set(job.id, job);
  if (job.resume) { try { R().keep(type, job.resume.kind, job.resume.args, { label, auto: job.auto, left: job.resume.left, total: job.resume.total }); } catch (_) { /* the work runs anyway */ } }
  if (job.heavy && heavyRunning() > heavyLimit) { // (this job is already counted)
    job.status = 'queued';
    const first = [...jobs.values()].find((j) => j.heavy && j.status === 'running' && j !== job);
    job.msg = 'Στη σειρά' + (first ? ` — περιμένει να τελειώσει: ${first.label}` : '');
    changed();
    return view(job);
  }
  run(job);
  return view(job);
}

function run(job) {
  job.status = 'running'; job.startedAt = Date.now(); job.msg = 'Ξεκινάει…';
  changed();
  const api = {
    /** The numbers of the work: a null value is ignored (the counters keep what they had). */
    progress(done, total, msg) { if (job.cancel) return; if (done != null) job.done = done; if (total != null) job.total = total; if (msg) job.msg = msg; },
    /**
     * A stage of the work that has no measurable count (saving, rebuilding, recalculating, finalising). The numbers
     * go back to 0/0 EXPLICITLY: `progress(null, null, …)` could not clear them (a null is ignored), so the screen
     * kept showing «480/480» and 100% while the work was still going on. With 0/0 the screen shows progress without
     * a number, with the real stage; the job stays running, and a later progress(done, total) brings the numbers back.
     */
    phase(text) { if (job.cancel) return; job.done = 0; job.total = 0; if (text) job.msg = text; },
    log(line) { job.log.push(line); if (job.log.length > 200) job.log.shift(); },
    cancelled() { return job.cancel; },
    signal: job.ctl.signal,
    id: job.id, type: job.type,
    /** this job only waits for the shops' computers (it does no heavy work here) */
    waitingOnQueue(on) { job.waitsOnQueue = on !== false; },
    /** (14/12) what is LEFT of this work, so that a restart goes on from here (only for jobs started with opts.resume) */
    remember(args, left, total) { if (!job.resume || job.cancel) return; job.resume.args = args; try { R().keep(job.type, job.resume.kind, args, { label: job.label, auto: job.auto, left, total }); } catch (_) { /* fine */ } },
  };
  const fn = job.fn; job.fn = null;
  Promise.resolve().then(() => runner(() => pause.as(!job.auto, () => fn(api)))).then((r) => {
    job.result = r === undefined ? null : r;
    job.status = job.cancel ? 'cancelled' : 'done';
  }).catch((e) => {
    if (job.cancel || (e && e.cancelled)) { job.status = 'cancelled'; return; } // a request cut by the stop is not an error
    job.status = 'error';
    job.error = e && e.message ? e.message : String(e);
    if (!(e && e.status) && !(e && e.network)) console.error('[job ' + job.type + ']', e);
  }).finally(() => {
    job.endedAt = Date.now();
    job.cancelling = false;
    if (job.resume) { try { R().end(job.type, job.status === 'cancelled' ? (job.byPerson ? 'stopped' : 'interrupted') : job.status); } catch (_) { /* fine */ } }
    try { J().job(view(job)); } catch (_) { /* the journal never breaks a job */ }
    next();
    changed();
    // keep finished jobs for 30 minutes
    setTimeout(() => jobs.delete(job.id), 30 * 60 * 1000).unref();
  });
}

/** The next job in line: a person's request first, then the oldest. */
function next() {
  while (heavyRunning() < heavyLimit) {
    // (9/12) paused: a job the program queued by itself waits (a person's goes on)
    const q = [...jobs.values()].filter((j) => j.status === 'queued' && !(j.auto && pause.on())).sort((a, b) => (a.auto ? 1 : 0) - (b.auto ? 1 : 0) || a.createdAt - b.createdAt)[0];
    if (!q) return;
    run(q);
  }
}

function view(j) {
  if (!j) return null;
  // `indet`: no measurable count right now (a phase, or a job that only says «still working») — the screen shows
  // progress without a number. One rule, read by the screen instead of it guessing from `total`.
  return { id: j.id, type: j.type, label: j.label, status: j.status, cancelling: !!j.cancelling, heavy: j.heavy, auto: j.auto, done: j.done, total: j.total, indet: !(Number(j.total) > 0), msg: j.msg, log: j.log.slice(-30), result: j.result, error: j.error, startedAt: j.startedAt, endedAt: j.endedAt };
}
function get(id) { return view(jobs.get(id)); }
/**
 * Stop a job. The answer is immediate: a job in line leaves it; a running one is marked «σταματάει» (the screen shows
 * it at once), its open requests are cut, and it ends at its next step.
 */
function cancel(id, o) {
  const j = jobs.get(id);
  if (!j) return null;
  if (o && o.person) j.byPerson = true; // («Σταμάτα» of a person: the work is not continued after a restart)
  if (j.status === 'queued') { j.status = 'cancelled'; j.cancel = true; j.endedAt = Date.now(); j.fn = null; j.msg = 'Βγήκε από τη σειρά.'; if (j.resume) { try { R().end(j.type, j.byPerson ? 'stopped' : 'interrupted'); } catch (_) { /* fine */ } } changed(); setTimeout(() => jobs.delete(j.id), 30 * 60 * 1000).unref(); return view(j); }
  if (j.status === 'running' && !j.cancel) {
    j.cancel = true; j.cancelling = true; j.msg = 'Σταματάει…';
    try { j.ctl.abort(); } catch (_) { /* ignore */ }
    changed();
  }
  return view(j);
}
/**
 * (9/12) «Παύση»: the jobs the program started by itself and that work HERE stop now (each ends at its next step; the
 * next round of the program starts it again after «Συνέχεια»). A job that only waits for the shops' computers stays: the
 * queue gives them nothing while paused. A person's job goes on. → how many were stopped
 */
function stopAuto() {
  let n = 0;
  for (const j of jobs.values()) if (j.auto && j.status === 'running' && !j.waitsOnQueue && !j.cancel) { cancel(j.id); j.msg = 'Σταματάει (Παύση)…'; n++; }
  return n;
}
/** (9/12) «Συνέχεια»: the program's own jobs that waited in line go on */
function resume() { next(); changed(); }
function running() { return [...jobs.values()].filter(live).map(view); }
function recent() { return [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 10).map(view); }
/** Is a job of this kind running or waiting? */
function busy(type) { for (const j of jobs.values()) if (j.type === type && live(j)) return true; return false; }
/** Wait while a job of this kind is running (a mass search steps aside for a person's own search). */
async function whileBusy(type, stop) {
  while (busy(type) && !(stop && stop())) await new Promise((r) => setTimeout(r, 400));
}

module.exports = { heavyWorking, start, get, cancel, stopAuto, resume, running, recent, onChange, setRunner, setHeavyLimit, busy, whileBusy };
