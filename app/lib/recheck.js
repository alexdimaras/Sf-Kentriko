'use strict';
// SF Κέντρο — «Έλεγχος ξανά» / «Πλήρης έλεγχος» of the approved changes → groups in the queue of the computers.
// (31/12, B230) the button took 35″ (150 groups written one after the other) and, pressed again, put everything in line
// once more. Now several groups are written at a time, and a product already in line for a re-check is not added again.
const GROUP = 10;
const AT_ONCE = 8;

/** o: { items, coord, payloadOf(items) } → { queued, already } */
async function queue(o) {
  const busy = new Set();
  for (const j of await o.coord.liveOf('codes.web')) {
    const p = j.payload || {};
    if (p.run && p.run.kind === 'recheck') for (const it of p.items || []) busy.add(it.k);
  }
  const items = o.items.filter((x) => !busy.has(x.k));
  const groups = [];
  for (let i = 0; i < items.length; i += GROUP) groups.push(items.slice(i, i + GROUP));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, groups.length) }, async () => {
    while (next < groups.length) {
      const g = groups[next++];
      await o.coord.enqueue('codes.web', o.payloadOf(g), { priority: 25, auto: true, label: 'Έλεγχος ξανά εγκεκριμένων (' + g.length + ')' });
    }
  }));
  return { queued: items.length, already: o.items.length - items.length };
}
/** Which first when they do not all fit at once: never researched, then the oldest research. */
function oldestFirst(keys, products) { const at = (k) => (products[k] && products[k].at) || ''; return keys.slice().sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0)); }
module.exports = { queue, oldestFirst, GROUP };
