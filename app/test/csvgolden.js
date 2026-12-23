'use strict';
// SF Κέντρο — (10/12/2026, R2 του risk-based πλάνου) «Χρυσά» αρχεία CSV για το WooCommerce.
// Το CSV είναι το ΜΟΝΟ σημείο που αλλάζει τα sites (μέσω της εισαγωγής του χρήστη). Εδώ κλειδώνεται byte-byte η μορφή
// του αρχείου ενημέρωσης (BOM, κόμμα, CRLF, εισαγωγικά, κατηγορίες, φωτογραφίες), ώστε κάθε αλλαγή της να φαίνεται
// σε τεστ πριν φτάσει στο κατάστημα. Και οι κανόνες που ισχύουν για ΚΑΘΕ αρχείο ενημέρωσης (`invariants`), που τους
// ελέγχει και το test/run.js πάνω σε πραγματική εξαγωγή.
const fs = require('fs');
const os = require('os');
const path = require('path');

/** A strict little CSV reader (RFC 4180 + the BOM of our files): rows of cells, or throws. */
function parse(text) {
  let s = String(text);
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const rows = []; let row = [], cell = '', q = false, i = 0, quoted = false;
  const endCell = () => { row.push(quoted ? { v: cell, q: true } : { v: cell, q: false }); cell = ''; quoted = false; };
  while (i < s.length) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"') { if (cell !== '') throw new Error('εισαγωγικό στη μέση κελιού, γραμμή ' + (rows.length + 1)); q = true; quoted = true; i++; continue; }
    if (ch === ',') { endCell(); i++; continue; }
    if (ch === '\r' && s[i + 1] === '\n') { endCell(); rows.push(row); row = []; i += 2; continue; }
    if (ch === '\n' || ch === '\r') throw new Error('γυμνή αλλαγή γραμμής εκτός εισαγωγικών, γραμμή ' + (rows.length + 1));
    cell += ch; i++;
  }
  if (q) throw new Error('ανοιχτά εισαγωγικά στο τέλος του αρχείου');
  if (cell !== '' || row.length) { endCell(); rows.push(row); }
  return rows;
}

/** The rules every update file must keep. Returns a list of problems (empty = fine). */
function invariants(csv) {
  const bad = [];
  if (!String(csv).startsWith('﻿')) bad.push('λείπει το BOM (το Excel/WooCommerce διαβάζει λάθος τα ελληνικά)');
  let rows;
  try { rows = parse(csv); } catch (e) { return bad.concat('δεν διαβάζεται ως CSV: ' + e.message); }
  if (!rows.length) return bad.concat('άδειο αρχείο');
  const head = rows[0].map((c) => c.v);
  if (head[0] !== 'ID') bad.push('η πρώτη στήλη δεν είναι ID: ' + head[0]);
  if (new Set(head).size !== head.length) bad.push('διπλή στήλη: ' + head.join('|'));
  const ids = new Set();
  rows.slice(1).forEach((r, n) => {
    const line = n + 2;
    if (r.length !== head.length) bad.push(`γραμμή ${line}: ${r.length} κελιά αντί για ${head.length}`);
    const id = r[0] && r[0].v;
    if (!/^[1-9]\d*$/.test(id || '')) bad.push(`γραμμή ${line}: ID «${id}» δεν είναι αριθμός προϊόντος`);
    if (ids.has(id)) bad.push(`γραμμή ${line}: το ID ${id} υπάρχει δύο φορές (η δεύτερη γραμμή σβήνει την πρώτη στην εισαγωγή)`);
    ids.add(id);
    // (23/12, proven on a real WooCommerce) a blank cell ERASES the field — a blank «Published» makes the product a draft.
    // Only a sale that ends and a code that goes away are blank on purpose; «Images» / a nameless attribute touch nothing
    r.forEach((c, k) => { if (k && c.v === '' && !/^(Sale price|SKU|Images|Attribute \d+ .+)$/.test(head[k])) bad.push(`γραμμή ${line}, ${head[k]}: κενό κελί (σβήνει το πεδίο στο site)`); });
    if (r.slice(1).every((c) => c.v === '') && !head.includes('SKU')) bad.push(`γραμμή ${line}: μόνο ID, καμία αλλαγή`);
    r.forEach((c, k) => {
      // (a cell of spaces is NOT «empty» for the importer: it can overwrite / clear the field — forum reports)
      if (c.v !== '' && !c.v.trim()) bad.push(`γραμμή ${line}, ${head[k]}: κελί μόνο με κενά`);
      if (head[k] === 'Name' && c.v && c.v !== c.v.toUpperCase()) bad.push(`γραμμή ${line}: τίτλος όχι μόνο κεφαλαία «${c.v}»`);
      if (/price/i.test(head[k]) && c.v && !/^\d+\.\d{2}$/.test(c.v)) bad.push(`γραμμή ${line}, ${head[k]}: τιμή «${c.v}» όχι σε μορφή 12.34`);
      if (head[k] === 'Published' && c.v && !['-1', '0', '1'].includes(c.v)) bad.push(`γραμμή ${line}: Published «${c.v}»`);
    });
  });
  return bad;
}

module.exports = { parse, invariants };

if (require.main === module) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-csv-'));
  process.env.SFK_DATA = path.join(tmp, 'data'); process.env.APPDATA = path.join(tmp, 'cfg');
  fs.mkdirSync(process.env.SFK_DATA, { recursive: true });
  const wx = require('../lib/wooexport');
  let passes = 0, fails = 0;
  const ok = (cond, name, detail) => { if (cond) passes++; else fails++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail)); };

  console.log('\nΑρχείο ενημέρωσης WooCommerce: ακριβώς τα ίδια bytes');
  const csv = wx.updateFile([
    { ID: 101, Name: 'ΣΑΚΙΔΙΟ "X", 20L', Description: '<p>a\nb</p>', 'Regular price': '69.90' },
    { ID: 102, Name: 'ΦΑΚΟΣ', Description: '<p>c</p>', 'Regular price': '5.00' },
  ], ['Name', 'Description', 'Regular price']);
  const GOLDEN = '\uFEFFID,Name,Description,Regular price\r\n101,"ΣΑΚΙΔΙΟ ""X"", 20L","<p>a\nb</p>",69.90\r\n102,ΦΑΚΟΣ,<p>c</p>,5.00\r\n';
  ok(csv === GOLDEN, 'BOM, κόμμα, CRLF, διπλά εισαγωγικά, αλλαγή γραμμής μέσα σε εισαγωγικά', JSON.stringify(csv));
  ok(invariants(csv).length === 0, 'το χρυσό αρχείο περνά όλους τους κανόνες', invariants(csv).join(' · '));
  const back = parse(csv);
  ok(back[1][1].v === 'ΣΑΚΙΔΙΟ "X", 20L' && back[1][2].v === '<p>a\nb</p>', 'διαβάζεται πίσω ακριβώς όπως γράφτηκε');

  // (23/12) B212: in a real WooCommerce a blank cell ERASED title, description, price, categories, tags, brand, EAN and
  // made the product a draft (test/bench/woo/). No file with such a cell can be written any more
  console.log('\nΚενό κελί = σβήσιμο: κανένα τέτοιο αρχείο');
  let no = ''; try { wx.updateFile([{ ID: 1, Name: 'A' }, { ID: 2, Description: '<p>x</p>' }], ['Name', 'Description']); } catch (e) { no = e.message; }
  ok(/προϊόντος 1 δεν έχει τιμή για «Description»/.test(no), 'τίτλος για το ένα και περιγραφή για το άλλο στο ίδιο αρχείο: δεν γράφεται', no);
  const COLS = ['SKU', 'Name', 'Published', 'Description', 'Regular price', 'Sale price', 'Categories', 'Images', 'Tags', 'Attribute 1 name', 'Attribute 1 value(s)', 'Attribute 1 visible', 'Attribute 1 global'];
  const mixed = [{ ID: 1, Name: 'A' }, { ID: 2, Description: '<p>x</p>' }, { ID: 3, Published: -1 }, { ID: 4, Name: 'D', Description: '<p>y</p>', Categories: 'Κ' }, { ID: 5, 'Regular price': '9.00', 'Sale price': '' }, { ID: 6, SKU: '' }, { ID: 7, Tags: 'a' }, { ID: 7, Name: 'G' }];
  const F = wx.updateFiles(mixed, COLS);
  const cell = {}; for (const f of F) { const r = parse(f.csv), hd = r[0].map((c) => c.v); for (const l of r.slice(1)) hd.forEach((c, i) => { if (i) (cell[l[0].v] = cell[l[0].v] || {})[c] = l[i].v; }); }
  const want = {}; for (const r of mixed) { want[r.ID] = want[r.ID] || {}; for (const c of COLS) if (r[c] !== undefined) want[r.ID][c] = String(r[c]); }
  const norm = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, Object.keys(o[k]).sort().map((c) => [c, o[k][c]])]));
  ok(norm(cell) === norm(want), 'όλες οι αλλαγές μπαίνουν, και ΜΟΝΟ αυτές (καμία στήλη σε προϊόν που δεν αλλάζει)', norm(cell));
  ok(F.every((f) => invariants(f.csv).length === 0), 'κάθε αρχείο περνά τους κανόνες', F.flatMap((f) => invariants(f.csv)).join(' · '));
  ok(F.length === 7 && F.every((f) => f.label && f.slug), 'ένα αρχείο ανά είδος αλλαγής, με όνομα που το λέει', F.map((f) => f.slug).join());
  ok(wx.updateFiles([{ ID: 1, Name: 'A', Tags: 'x' }, { ID: 2, Name: 'B', Tags: 'y' }], COLS).length === 1, 'όσα αλλάζουν τα ίδια πεδία μένουν μαζί σε ένα αρχείο');
  ok(wx.updateFiles([{ ID: 1, Images: 'https://x/1.jpg', Name: 'A' }, { ID: 2, Name: 'B' }], COLS).length === 1, 'κενές φωτογραφίες δεν σβήνουν τίποτα: δεν χωρίζουν το αρχείο');
  const many = Array.from({ length: 400 }, (_, i) => { const r = { ID: i + 1 }; ['Name', 'Description', 'Tags', 'Categories', 'Published'].forEach((c, k) => { if (((i * 7 + 3) >> k) & 1) r[c] = c === 'Published' ? -1 : 'Χ'; }); return r; }).filter((r) => Object.keys(r).length > 1);
  ok(wx.updateFiles(many, COLS).length === 5, 'πολλοί συνδυασμοί: ποτέ περισσότερα αρχεία από τα είδη των αλλαγών', String(wx.updateFiles(many, COLS).length));
  ok(wx.erasingColumns('\uFEFFID,Name,Description\r\n1,A,\r\n2,,<p>x</p>\r\n').join() === 'Name,Description' && !wx.erasingColumns(csv).length && !wx.erasingColumns(F.find((f) => /times/.test(f.slug)).csv).length && !wx.erasingColumns('\uFEFFType,SKU,Name\r\nsimple,,A\r\n').length, 'ένα παλιό αρχείο με κενά που σβήνουν αναγνωρίζεται, ένα σωστό όχι');

  console.log('\nΚατηγορίες και φωτογραφίες');
  ok(wx.cats([['Ρουχισμός', 'Μπουφάν, Αδιάβροχα'], ['A>B']]) === 'Ρουχισμός > Μπουφάν\\, Αδιάβροχα, AB', 'κόμμα μέσα σε όνομα κατηγορίας με \\, · «>» αφαιρείται από το όνομα', wx.cats([['Ρουχισμός', 'Μπουφάν, Αδιάβροχα'], ['A>B']]));
  ok(wx.imgs(['https://x/a,b.jpg', 'ftp://no', 'javascript:x']) === 'https://x/a%2Cb.jpg', 'φωτογραφίες: μόνο http(s), κόμμα → %2C', wx.imgs(['https://x/a,b.jpg', 'ftp://no', 'javascript:x']));

  console.log('\nΟι κανόνες πιάνουν ό,τι θα χαλούσε την εισαγωγή');
  const has = (c, re) => invariants(c).some((x) => re.test(x));
  ok(has(wx.updateFile([{ ID: 101, Name: ' ' }], ['Name']), /μόνο με κενά/), 'κελί μόνο με κενά');
  ok(has(wx.updateFile([{ ID: 101, Name: 'Σακίδιο' }], ['Name']), /κεφαλαία/), 'τίτλος με πεζά');
  ok(has(wx.updateFile([{ ID: 101, Name: 'A' }, { ID: 101, Name: 'B' }], ['Name']), /δύο φορές/), 'ίδιο ID δύο φορές');
  ok(has(wx.updateFile([{ ID: '', Name: 'A' }], ['Name']), /δεν είναι αριθμός/), 'γραμμή χωρίς ID');
  ok(has(wx.updateFile([{ ID: 7, 'Regular price': '69,9' }], ['Regular price']), /τιμή/), 'τιμή με κόμμα');
  ok(has('\uFEFFID,Name\r\n7,\r\n', /μόνο ID/) && has('\uFEFFID,Name\r\n7,\r\n', /σβήνει/), 'γραμμή χωρίς καμία αλλαγή');
  ok(has('ID,Name\r\n7,A\r\n', /BOM/), 'αρχείο χωρίς BOM');

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* fine */ }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
}
