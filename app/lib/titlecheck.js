'use strict';
// SF Κέντρο — the matches of the prices checked by their titles, WITHOUT the AI (31/12, B232, D-31c).
// The owner's model (qwen2.5:7b) found none of the wrong matches and called KANGAROO and Μαύρο the same. What two titles
// plainly say needs no model: another colour on each side, or a version (2.0, MK2, PRO) only one of them writes → shown
// to the owner first · the same words on both sides → nothing to ask. It only sorts: no match changes without an answer.
// Made in slices in the background and kept in memory, each result with the titles it was made from.
const A = () => require('./accuracy');
const key = (r) => [r.ours.name, r.theirs.name, r.theirs.variant || ''].join('\n');

/** One pair of titles → { v: 'colour' | 'version' | 'same' | '', why } */
function check(r) {
  const acc = A(), d = acc.diffWords(r);
  if (!d.a.length && !d.b.length) return { v: 'same', why: '' };
  const x = [...acc.coloursIn(r.ours.name)], y = [...acc.coloursIn([r.theirs.name, r.theirs.variant].filter(Boolean).join(' '))];
  if (x.length && y.length && !x.some((c) => y.includes(c))) {
    const has = (words) => words.filter((w) => acc.coloursIn(w).size).join(' ');
    return { v: 'colour', why: `Άλλο χρώμα: το δικό μας γράφει «${has(d.a) || x.join(' ')}», το δικό τους «${has(d.b) || y.join(' ')}».` };
  }
  const ver = acc.versionWords(r);
  if (ver.a.length || ver.b.length) {
    return { v: 'version', why: ver.a.length && ver.b.length ? `Άλλη έκδοση: «${ver.a.join(' ')}» στο δικό μας, «${ver.b.join(' ')}» στο δικό τους.` : `Την έκδοση «${(ver.a.length ? ver.a : ver.b).join(' ')}» τη γράφει μόνο το ${ver.a.length ? 'δικό μας' : 'δικό τους'}.` };
  }
  return { v: '', why: '' };
}

let kept = new Map(); // «site:id|address» → { t: the titles, v, why }
let sig = '', busy = null, at = null;
/** What is known about this match now (null: not checked yet, or a title changed since). */
function known(k, p, c) {
  const x = kept.get(k + '|' + c.url);
  return x && x.t === key({ ours: p, theirs: { name: c.name || '', variant: c.vo || '' } }) ? x : null;
}
function* all() {
  const catalog = require('./catalog'), next = new Map();
  for (const { k, c } of A().automatic()) {
    yield;
    const i = k.indexOf(':'), p = catalog.byId(k.slice(0, i)).get(Number(k.slice(i + 1)));
    if (!p) continue;
    const r = { ours: { name: p.name || '' }, theirs: { name: c.name || '', variant: c.vo || '' } };
    next.set(k + '|' + c.url, known(k, p, c) || Object.assign({ t: key(r) }, check(r)));
  }
  return next;
}
/** Check whatever is new (at once when nothing changed). */
async function refresh() {
  if (busy) return busy;
  const store = require('./store'), catalog = require('./catalog');
  const s = [store.ver('market')].concat(catalog.SITES.map((x) => catalog.load(x).syncedAt)).join('|');
  if (s === sig) return null;
  busy = require('./bg').drain(all()).then((m) => { kept = m; sig = s; at = new Date().toISOString(); }).finally(() => { busy = null; });
  return busy;
}
const ORDER = { colour: 0, version: 1 };
/** The suspicious ones nobody answered, another colour first → { rows (n), left, colour, version, same, at } */
function doubts(n, skip) {
  const catalog = require('./catalog'), res = require('./market').results(), acc = A();
  const answered = acc.answered(), list = [];
  let same = 0;
  for (const [id, x] of kept) {
    if (x.v === 'same') same++;
    if (ORDER[x.v] === undefined || answered[id]) continue;
    const i = id.indexOf('|'), k = id.slice(0, i), url = id.slice(i + 1), j = k.indexOf(':');
    const c = ((res[k] && res[k].competitors) || []).find((m) => m.url === url), p = catalog.byId(k.slice(0, j)).get(Number(k.slice(j + 1)));
    if (!c || !p || c.match !== 'exact' || c.confirmed || c.ignored || c.manual || !known(k, p, c)) continue;
    list.push({ k, c, p, x });
  }
  list.sort((a, b) => ORDER[a.x.v] - ORDER[b.x.v]);
  return { left: list.length, colour: list.filter((r) => r.x.v === 'colour').length, version: list.filter((r) => r.x.v === 'version').length, same, at,
    rows: list.slice(Number(skip) || 0).slice(0, Math.max(0, Math.min(50, n === undefined ? 10 : Number(n) || 0))).map((r) => Object.assign(acc.view(r.k, r.p, r.c), { title: { v: r.x.v, why: r.x.why } })) };
}
module.exports = { check, refresh, known, doubts };
