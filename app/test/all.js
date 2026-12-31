'use strict';
// SF Κέντρο — every test file, one after another, EVERY one run (29/11: «npm test» stopped at the first file that
// failed, so a broken file further on stayed unseen until the CI said so). At the end: each file's result, and the
// exit code 1 if any failed.
//   node test/all.js                 all the files
//   node test/all.js research rules  only these
const { spawnSync } = require('child_process');
const path = require('path');

const FILES = ['run', 'sitewords', 'rules', 'knowledge', 'units', 'launcher', 'nightoff', 'brain', 'images', 'conn', 'jobs', 'engine', 'speed', 'hotupdate', 'titlecheck', 'integrity', 'ownlock', 'durable', 'outage', 'coord', 'workers', 'computers', 'ai', 'research', 'official', 'suppliers', 'supfirst', 'variants', 'identity', 'understand', 'catalogwork', 'shoplogic', 'brandscats', 'extai', 'cloudsave', 'single', 'auth', 'csvgolden', 'ui', 'buttons', 'soak', 'restore', 'smoke', 'db'];
const only = process.argv.slice(2);
const list = only.length ? FILES.filter((f) => only.includes(f)) : FILES;
const rows = [];
let bad = 0;
// (a test file nobody runs, or a name here without its file, is said — never skipped in silence)
const fs = require('fs');
const extra = fs.readdirSync(__dirname).filter((n) => /\.js$/.test(n) && n !== 'all.js' && !FILES.includes(n.replace(/\.js$/, '')));
for (const f of list) {
  const file = path.join(__dirname, f + '.js');
  if (!fs.existsSync(file)) { bad++; rows.push({ f, ok: false, line: 'το αρχείο λείπει', s: 0, fails: [] }); continue; }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env: process.env, maxBuffer: 64 * 1048576 });
  const out = (r.stdout || '') + (r.stderr || '');
  process.stdout.write(out);
  const sum = (out.match(/(\d+) ok, (\d+) failed\s*$/m) || []);
  const fails = out.split('\n').filter((l) => /^\s*FAIL\b/.test(l));
  const ok = r.status === 0;
  if (!ok) bad++;
  rows.push({ f, ok, line: sum[0] ? `${sum[1]} ok, ${sum[2]} failed` : `έξοδος ${r.status}`, s: Math.round((Date.now() - t0) / 1000), fails });
}
console.log('\n══ Σύνοψη τεστ ══');
for (const x of rows) console.log(`${x.ok ? '✓' : '✗'} ${x.f.padEnd(10)} ${x.line.padEnd(20)} ${x.s}″` + (x.fails.length ? '\n    ' + x.fails.slice(0, 8).map((l) => l.trim()).join('\n    ') : ''));
if (extra.length && !only.length) { bad++; console.log(`✗ αρχεία τεστ που δεν τρέχουν: ${extra.join(', ')} (πρόσθεσέ τα στο FILES του test/all.js)`); }
console.log(bad ? `\n${bad} αρχεία με αποτυχίες` : '\nΌλα πράσινα');
process.exit(bad ? 1 : 0);
