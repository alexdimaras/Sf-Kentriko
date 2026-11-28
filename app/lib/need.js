'use strict';
// A library of the program, from node_modules (the cloud, a full installation) or, on a PC that runs the program from
// the GitHub zip without npm (SF-Kentro-Topiko.cmd), the same library packed in one file (app/vendor-server — not in the
// computers' updates: they do not need it). A library not packed says so in words instead of a stack of errors.
const PACKED = { 'fast-xml-parser': 'fast-xml-parser.js', 'qrcode-generator': 'qrcode-generator.js', '@e965/xlsx': 'xlsx.js', exceljs: 'exceljs.js' };
const WHAT = { 'pdf-parse/lib/pdf-parse.js': 'ανάγνωση PDF' };
function need(name) {
  try { return require(name); } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') throw e;
    if (PACKED[name]) return require('../vendor-server/' + PACKED[name]);
    throw new Error(`Η λειτουργία «${WHAT[name] || name}» δεν υπάρχει σε αυτή την εγκατάσταση (το πρόγραμμα τρέχει στον υπολογιστή χωρίς όλες τις βιβλιοθήκες). Κάν' το από το cloud.`);
  }
}
module.exports = need;
