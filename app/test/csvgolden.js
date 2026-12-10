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
    if (r.slice(1).every((c) => c.v === '')) bad.push(`γραμμή ${line}: μόνο ID, καμία αλλαγή`);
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
    { ID: 5001, SKU: 'K1-XL' },
  ], ['SKU', 'Name', 'Description', 'Regular price']);
  const GOLDEN = '﻿ID,SKU,Name,Description,Regular price\r\n101,,"ΣΑΚΙΔΙΟ ""X"", 20L","<p>a\nb</p>",69.90\r\n5001,K1-XL,,,\r\n';
  ok(csv === GOLDEN, 'BOM, κόμμα, CRLF, διπλά εισαγωγικά, αλλαγή γραμμής μέσα σε εισαγωγικά', JSON.stringify(csv));
  ok(invariants(csv).length === 0, 'το χρυσό αρχείο περνά όλους τους κανόνες', invariants(csv).join(' · '));
  const back = parse(csv);
  ok(back[1][2].v === 'ΣΑΚΙΔΙΟ "X", 20L' && back[1][3].v === '<p>a\nb</p>', 'διαβάζεται πίσω ακριβώς όπως γράφτηκε');
  ok(back[2][2].v === '' && back[2][4].v === '', 'η γραμμή παραλλαγής αφήνει κενά τα άλλα πεδία (κενό κελί = «δεν αγγίζεται» στην εισαγωγή — B11: ανεπιβεβαίωτο σε πραγματικό WooCommerce)');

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
  ok(has(wx.updateFile([{ ID: 7 }], ['Name']), /μόνο ID/), 'γραμμή χωρίς καμία αλλαγή');
  ok(has('ID,Name\r\n7,A\r\n', /BOM/), 'αρχείο χωρίς BOM');

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* fine */ }
  console.log(`\n${passes} ok, ${fails} failed`);
  process.exit(fails ? 1 : 0);
}
