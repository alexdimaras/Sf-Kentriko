'use strict';
// GitHub Actions: runs one test file and writes what failed on the page of the run itself (the full log is shown only to
// who is signed in).   node test/help/ci.js auth [arguments of the test]
const { spawn } = require('child_process');
const path = require('path');
const [name, ...args] = process.argv.slice(2);
const p = spawn(process.execPath, [path.join(__dirname, '..', name + '.js'), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
let out = '';
for (const s of [p.stdout, p.stderr]) s.on('data', (b) => { out += b; process.stdout.write(b); });
p.on('close', (code, sig) => {
  const lines = out.split('\n'), bad = [];
  // (a failure and the indented lines under it that say why; GitHub shows ten per step)
  lines.forEach((l, i) => { if (bad.length >= 9 || !/^\s*FAIL\b|^\S*Error:|Assertion failed/.test(l)) return; let k = i + 1; while (k < lines.length && k < i + 9 && /^ {8}/.test(lines[k])) k++; bad.push(lines.slice(i, k).map((x) => x.trim()).join(' ¶ ')); });
  if (code !== 0 && !bad.length) bad.push(`exit ${code} ${sig || ''} · ` + lines.filter((l) => l.trim()).slice(-3).join(' · '));
  if (code !== 0) for (const l of bad) console.log('::error::' + name + ': ' + l.trim().slice(0, 1800).replace(/%/g, '%25'));
  process.exitCode = code === 0 ? 0 : 1;
});
