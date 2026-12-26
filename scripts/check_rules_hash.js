#!/usr/bin/env node
/* Pre-commit rule-hash check: database.rules.json size + sha256 must equal js/rules-hash.js. */
const fs = require('fs'), crypto = require('crypto'), path = require('path');
const repo = path.join(__dirname, '..');
const raw = fs.readFileSync(path.join(repo, 'database.rules.json'));
const actual = crypto.createHash('sha256').update(raw).digest('hex');
const src = fs.readFileSync(path.join(repo, 'js', 'rules-hash.js'), 'utf8');
const m = src.match(/[0-9a-f]{64}/);
const declared = m ? m[0] : '';
let ok = true;
if (raw.length >= 256 * 1024) { console.log('FAIL size ' + raw.length + ' >= 256 KiB'); ok = false; }
if (declared !== actual) { console.log('FAIL hash mismatch: rules-hash.js=' + declared + ' actual=' + actual); ok = false; }
const sm = src.match(/(\d{5,7})/);
console.log('rules size: ' + raw.length + ' B (' + (raw.length / 1024).toFixed(1) + ' KiB) · sha256 ' + actual);
console.log(ok ? 'RULES HASH OK' : 'RULES HASH CHECK FAILED');
process.exit(ok ? 0 : 1);
