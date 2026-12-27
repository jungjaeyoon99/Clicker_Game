#!/usr/bin/env node
/* scripts/check_wave2_features.js — Wave 2 feature verifier — FEATURES_WAVE2_300.md must list every #1–#300 as SHIPPED with a
   real `file` · `token` pair. The token must literally exist in the named file (0 fake stubs). */
const fs = require('fs'), path = require('path');
const repo = path.join(__dirname, '..');
const docPath = path.join(repo, 'FEATURES_WAVE2_300.md');
if (!fs.existsSync(docPath)) { console.log('FAIL: FEATURES_WAVE2_300.md missing'); process.exit(1); }
const md = fs.readFileSync(docPath, 'utf8');
const lines = md.split(/\r?\n/);
const seen = new Map(); const problems = []; let rows = 0, notShipped = 0;
const rowRe = /^\|\s*(\d+)\s*\|\s*(.*?)\s*\|\s*([A-Z]+)\s*\|\s*`([^`]+)`\s*·\s*`([^`]*)`\s*\|\s*(.*?)\s*\|\s*$/;
const cache = {};
for (const l of lines) {
  const m = l.match(rowRe); if (!m) continue;
  const num = Number(m[1]); if (!(num >= 1 && num <= 300)) continue;
  rows++;
  if (seen.has(num)) { problems.push('#' + num + ' duplicated (first at row ' + seen.get(num) + ')'); continue; }
  seen.set(num, rows);
  const title = m[2], status = m[3], file = m[4], token = m[5].replace(/\\\|/g, '|');
  if (status !== 'SHIPPED') { notShipped++; problems.push('#' + num + ' status is ' + status + ' (expected SHIPPED)'); }
  const fp = path.join(repo, file);
  if (!fs.existsSync(fp)) { problems.push('#' + num + ' file missing: ' + file); continue; }
  if (!(file in cache)) cache[file] = fs.readFileSync(fp, 'utf8');
  if (!token || !cache[file].includes(token)) problems.push('#' + num + ' token not found in ' + file + ': ' + JSON.stringify(token));
  if (!title) problems.push('#' + num + ' has an empty title');
}
const missing = []; for (let i = 1; i <= 300; i++) if (!seen.has(i)) missing.push(i);
if (missing.length) problems.push('missing numbers: ' + missing.slice(0, 20).join(', '));
console.log('Wave 2 feature rows: ' + rows + ' · unique: ' + seen.size + ' · SHIPPED: ' + (seen.size - notShipped) + ' · problems: ' + problems.length);
if (problems.length) { problems.slice(0, 25).forEach(function (p) { console.log('  ✗ ' + p); }); console.log('WAVE 2 FEATURES CHECK FAILED'); process.exit(1); }
console.log('WAVE 2 FEATURES OK — 300/300 SHIPPED with verified file + token locations');
