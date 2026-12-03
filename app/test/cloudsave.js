'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfk-cloudsave-'));
let fails = 0, passes = 0;
function ok(cond, name, detail) {
  if (cond) passes++; else fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || detail === undefined ? '' : ' — ' + detail));
}
(async () => {
  try {
    const bytes = Buffer.alloc(2 * 1024 * 1024 + 17, 0x5a);
    const file = path.join(tmp, 'payload.json');
    fs.writeFileSync(file, bytes);
    const expected = crypto.createHash('sha256').update(bytes).digest('hex');
    const cloudsave = require('../lib/cloudsave');
    const originalRead = fs.readFileSync;
    fs.readFileSync = () => { throw new Error('unexpected synchronous file read'); };
    let actual = '';
    try { actual = await cloudsave.hashFile(file); }
    finally { fs.readFileSync = originalRead; }
    ok(actual === expected, 'backup hashing streams file contents and matches SHA-256 without readFileSync', actual);
    let rejected = false;
    try { await cloudsave.hashFile(file + '.missing'); } catch (_) { rejected = true; }
    ok(rejected, 'a backup hash read error is returned to the save path');
  } catch (e) {
    ok(false, 'streamed backup hash test completes', e.message);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${passes} ok, ${fails} failed`);
    process.exitCode = fails ? 1 : 0;
  }
})();
