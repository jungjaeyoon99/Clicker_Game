#!/usr/bin/env node
/* Admin panel must be 100% English: zero Hangul in admin/*, css/admin.css. */
const fs = require('fs'), path = require('path');
const repo = path.join(__dirname, '..');
const files = ['admin/admin.js', 'admin/admin-v3.js', 'admin/admin-v4.js', 'admin/index.html', 'css/admin.css', 'css/wave2.css'];
let bad = 0;
for (const f of files) {
  const t = fs.readFileSync(path.join(repo, f), 'utf8');
  const lines = t.split('\n');
  lines.forEach((l, i) => { if (/[\uAC00-\uD7A3\u3130-\u318F]/.test(l)) { bad++; console.log(f + ':' + (i + 1) + ' ' + l.trim().slice(0, 90)); } });
}
console.log(bad === 0 ? 'ADMIN ENGLISH OK (0 Hangul)' : 'ADMIN HANGUL FOUND: ' + bad);
process.exit(bad ? 1 : 0);
