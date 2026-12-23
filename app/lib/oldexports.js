'use strict';
// SF Κέντρο — correction files made BEFORE 23/12 (B212): changes of different kinds in one file, with blank cells where a
// product did not change. WooCommerce writes a blank as a blank: title, description, price, categories … erased, the
// product a draft. New files cannot have one (lib/wooexport.js). The old ones stay where they are, but:
//   · the program does not hand them out again,
//   · «Σήμερα» says which they are, and which of their products look hurt on the site now (gone from the public list,
//     without a title, a price or a category) — as a question for a person, never as a certainty: a product may be
//     missing for another reason.
// Only reads. Looked through once, after the start, a file at a time.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const wx = require('./wooexport');
const U = require('./util');

const KEY = 'old-exports';
let found = null; // [{ name, site, at, columns, ids }]

function readOne(name) {
  const p = store.exportPath(name);
  const text = fs.readFileSync(p, 'utf8');
  const columns = wx.erasingColumns(text);
  if (!columns.length) return null;
  const rows = U.parseCSV(text, ',').rows;
  return { name, site: /^diorthoseis-st/.test(name) ? 'st' : 'sf', at: fs.statSync(p).mtime.toISOString(), columns, ids: rows.slice(1).map((r) => Number(r[0])).filter(Boolean) };
}
/** Look through the folder of the files (after the start; between files the program goes on). */
async function scan() {
  const out = [];
  let names = [];
  try { names = fs.readdirSync(path.dirname(store.exportPath('x'))).filter((n) => /^diorthoseis-(sf|st).*\.csv$/i.test(n)); } catch (_) { names = []; }
  for (const n of names) {
    try { const f = readOne(n); if (f) out.push(f); } catch (e) { console.error('old file not read:', n, e.message); }
    await new Promise((r) => setImmediate(r));
  }
  found = out.sort((a, b) => (a.at < b.at ? 1 : -1));
  return found;
}
/** Would this file (of the folder) erase something? → its columns, [] = no. */
function erases(name) {
  if (!/^diorthoseis-(sf|st).*\.csv$/i.test(name)) return [];
  const hit = (found || []).find((f) => f.name === name);
  if (hit) return hit.columns;
  if (found) return [];
  try { const f = readOne(name); return f ? f.columns : []; } catch (_) { return []; }
}
/** For «Σήμερα» and its window: { files, products, hurt: [{ site, id, name, what }], acked } — null when there is none. */
function view() {
  if (!found || !found.length) return null;
  const catalog = require('./catalog');
  const hurt = [];
  const seen = new Set();
  for (const f of found) {
    const cat = catalog.load(f.site);
    if (!cat.products.length) continue;
    const by = catalog.byId(f.site);
    // (only a reading made after the file can show what the file did)
    if (!(cat.syncedAt > f.at)) continue;
    for (const id of f.ids) {
      const k = f.site + ':' + id;
      if (seen.has(k)) continue;
      seen.add(k);
      const p = by.get(id);
      const what = !p ? 'δεν φαίνεται πια στο site' : !String(p.name || '').trim() && p.type !== 'variation' ? 'χωρίς τίτλο' : p.type === 'simple' && !Number(p.regular || p.price) && f.columns.includes('Regular price') ? 'χωρίς τιμή' : p.type !== 'variation' && !(p.cats || []).length && f.columns.includes('Categories') ? 'χωρίς κατηγορία' : '';
      if (what) hurt.push({ site: f.site, id, name: p ? p.name : '', what, file: f.name });
    }
  }
  const ack = store.read(KEY, null) || {};
  return { files: found.map((f) => ({ name: f.name, site: f.site, at: f.at, products: f.ids.length, columns: f.columns })), products: new Set(found.flatMap((f) => f.ids.map((i) => f.site + ':' + i))).size, hurt, acked: !!ack.at && found.every((f) => f.at <= ack.at) };
}
function acknowledge(by) { store.write(KEY, { at: new Date().toISOString(), by: String(by || '') }); return view(); }
const stamp = () => (found ? found.length : -1);
module.exports = { scan, stamp, erases, view, acknowledge, _set: (v) => { found = v; } };
