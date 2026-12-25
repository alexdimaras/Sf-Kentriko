'use strict';
// What goes to the database and when (25/12, B223): run by test/outage.js in a process of its own, on a database in memory.
// Prints one line of JSON: { name: true | what was wrong }.
const fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '..', '..');
process.env.SFK_DATABASE_URL = 'postgres://test:test@127.0.0.1:1/none'; // (never asked: connect is replaced below)
const store = require(APP + '/lib/store'); store.init();
const db = require(APP + '/lib/db');
const docs = new Map(), log = [];
db.connect = async () => ({});
db.docList = async () => [...docs].map(([name, d]) => ({ name, version: d.version, size: d.buf.length }));
db.docGetRaw = async (p, f) => { log.push('get ' + f); return docs.has(f) ? { buf: docs.get(f).buf, version: docs.get(f).version } : null; };
db.docPutRaw = async (p, f, buf, base) => { log.push('put ' + f); const v = docs.has(f) ? docs.get(f).version : 0; if (v !== base) throw Object.assign(new Error('conflict ' + f), { conflict: true }); docs.set(f, { version: v + 1, buf }); return { version: v + 1, gz: buf.length }; };
db.pruneJobs = async () => 7;
let roomNow = db.roomOf(100, 100);
db.room = async () => roomNow;
const P = require(APP + '/lib/pgsave');
const file = (f) => path.join(store.dir(), f);
let n = 0;
const write = (f, kb) => fs.writeFileSync(file(f), JSON.stringify({ n: ++n, x: 'x'.repeat((kb || 1) * 1024) }));
const puts = () => { const l = log.filter((x) => x.startsWith('put ')).map((x) => x.slice(4)).sort(); log.length = 0; return l.join(); };
const later = (ms, f) => { const t = Date.now; Date.now = () => t() + ms; return Promise.resolve(f()).finally(() => { Date.now = t; }); };
const out = {}, ok = (c, name, d) => { out[name] = c ? true : String(d === undefined ? 'όχι' : d); };
(async () => {
  docs.set('settings.json', { version: 4, buf: Buffer.from('{"a":1}') });
  docs.set('derived-fixes.json', { version: 1334, buf: Buffer.from('{"old":1}') });
  const r = await P._restoreOnce();
  ok(fs.existsSync(file('settings.json')) && !fs.existsSync(file('derived-fixes.json')) && !log.includes('get derived-fixes.json'), 'the start: what is worked out again here is not brought from the database', JSON.stringify([r, log]));
  await P.restore(); log.length = 0;
  const all = () => { write('web-codes.json', 2500); write('market.json', 2500); write('fixes.json', 20); write('match-checks.json', 20); write('derived-fixes.json', 40); write('settings.json'); };
  all(); await P.save('αλλαγές');
  ok(puts() === 'fixes.json,market.json,match-checks.json,settings.json,web-codes.json', 'the first time: everything, except derived-*', JSON.stringify([...docs.keys()]));
  all(); await later(31000, () => P.save('αλλαγές'));
  const a = puts();
  ok(a === 'fixes.json,match-checks.json,settings.json' && P._state.waiting === 2, '30″ later: decisions and settings go, the big findings of the research wait', a + ' / ' + P._state.waiting);
  await later(2 * 3600e3, () => P.save('αυτοεπισκευή')); const b = puts();
  await later(3.1 * 3600e3, () => P.save('αλλαγές')); const c = puts();
  ok(b === '' && c === 'market.json,web-codes.json' && P._state.waiting === 0, 'they go every 3 hours', b + ' / ' + c);
  all(); await P.save('χειροκίνητα');
  ok(puts() === 'fixes.json,market.json,match-checks.json,settings.json,web-codes.json', 'a person pressed «save now»: everything goes');
  const k = JSON.parse(fs.readFileSync(file('.pg-known'), 'utf8'));
  ok(k['web-codes.json'].at > 0 && !k['derived-fixes.json'], 'when each was sent is remembered after a restart', JSON.stringify(k['web-codes.json']));
  // (a restart as the next process sees it: the memory of versions is read from the disk)
  write('web-codes.json', 2500); const mine = fs.readFileSync(file('web-codes.json'), 'utf8');
  await P._restoreOnce(); P.flushKnown(); await P.save('αλλαγές');
  ok(puts() === '' && fs.readFileSync(file('web-codes.json'), 'utf8') === mine, 'a restart meanwhile: this PC\'s newer findings stay, and are not all sent again');
  fs.unlinkSync(file('derived-fixes.json')); await P.save('αλλαγές');
  ok(!log.some((x) => /derived/.test(x)), 'derived-* gone from the disk: not asked from the database');
  // --- almost full
  roomNow = db.roomOf(300, 1600);
  const t = await P.tidy();
  ok(t && t.room.level === 'crit' && P._state.pruned === 7, 'the disk of the database almost full is seen (data + journal)', JSON.stringify(t));
  all(); await later(9 * 3600e3, () => P.save('χειροκίνητα')); const d = puts();
  ok(d === 'fixes.json,match-checks.json,settings.json', 'almost full: only decisions, settings, products — the findings stay on this PC', d);
  await P.tidy();
  const ev = require(APP + '/lib/events').query({}), said = (ev.items || ev.events || ev).filter((x) => x.code === 'DB_ROOM');
  ok(said.length === 1 && (said[0].count || 1) === 1 && said[0].severity === 'error', 'and it is said once, before the database stops', JSON.stringify(said));
  roomNow = db.roomOf(100, 100); await P.tidy(); await later(10 * 3600e3, () => P.save('αλλαγές'));
  ok(puts() === 'market.json,web-codes.json', 'room again: they go too');
  // --- never in the list of «found by the program»: what a person answered
  const H = ['fixes', 'fixes-manual', 'match-checks', 'photo-checks', 'ai-hard', 'supplier-candidates', 'market-decisions', 'web-shop-decisions', 'families-decisions', 'brand-registry', 'knowledge', 'settings', 'users', 'competitors', 'catalog-sf', 'catalog-st', 'decision-log-2026-12', 'extai-results', 'catmerge-no', 'suppliers', 'drafts'];
  ok(H.every((x) => P.gapOf(x + '.json', 1000) === 0 && P.gapOf(x + '.json', 3e6) === 15 * 60000), 'files with a person\'s answers keep their old pace', H.filter((x) => P.gapOf(x + '.json', 1000)).join());
  const L = (x, y) => db.roomOf(x, y).level;
  ok(L(100, 200) === 'ok' && L(410, 100) === 'warn' && L(485, 0) === 'crit' && L(300, 1300) === 'warn' && L(300, null) === 'ok', 'the limits: 500 MB of data, 2 GB of disk');
  console.log(JSON.stringify(out)); process.exit(0);
})().catch((e) => { console.log(JSON.stringify(Object.assign(out, { crashed: e.stack }))); process.exit(1); });
