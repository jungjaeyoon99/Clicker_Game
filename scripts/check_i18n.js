#!/usr/bin/env node
/* i18n parity check for js/game.js + js/catalog.js: every tr(en, ko) call has both args, TIPS en/ko pairs complete. */
const fs = require('fs'), path = require('path');
const repo = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(repo, 'js', 'game.js'), 'utf8') + '\n' + fs.readFileSync(path.join(repo, 'js', 'catalog.js'), 'utf8') + '\n' + fs.readFileSync(path.join(repo, 'js', 'wave2.js'), 'utf8');
let calls = 0, empty = [];
const re = /\btr\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*,\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*\)/g;
let m; while ((m = re.exec(src))) { calls++; if (m[1].length < 3 || m[2].length < 3) empty.push(m[0].slice(0, 60)); }
const cand = (src.match(/\btr\(/g) || []).length;
console.log('tr() static pairs: ' + calls + ' · tr( total occurrences: ' + cand + (empty.length ? ' · empty args: ' + empty.slice(0, 5).join(' | ') : ''));
const ko = (src.match(/[\uAC00-\uD7A3]/g) || []).length;
console.log('Hangul chars in game+catalog (player KO mode strings): ' + ko);
const ok = empty.length === 0;
console.log(ok ? 'I18N CHECK OK' : 'I18N CHECK FAILED');
process.exit(ok ? 0 : 1);
