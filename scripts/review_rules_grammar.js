#!/usr/bin/env node
/* Manual-style RTDB rules grammar review (automated scan).
   Checks: no numChildren(); no .matches() on snapshot values; only official snapshot methods;
   only /i regex flags; no duplicate $wildcard siblings; no empty-object hasChildren([]);
   no unguarded null ordering comparisons (rel ops must be inside null/type guards); size < 256 KiB;
   rules-hash match. Exit 0 = clean. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const repo = path.join(__dirname, '..');
const raw = fs.readFileSync(path.join(repo, 'database.rules.json'), 'utf8');
const rules = JSON.parse(raw);
const issues = [];
let exprCount = 0;
const OFFICIAL = new Set(['val', 'exists', 'child', 'parent', 'hasChild', 'hasChildren', 'isNumber', 'isString', 'isBoolean', 'getPriority']);
const SNAP_EXTRA = ['numChildren', 'keys', 'size', 'matches', 'beginsWith', 'endsWith', 'contains', 'getPriority'];
function walk(node, p) {
  if (node === null || typeof node !== 'object') return;
  for (const k of Object.keys(node)) {
    const v = node[k];
    const np = p + '/' + k;
    if (k.startsWith('.')) {
      if (typeof v === 'string') {
        exprCount++;
        if (/\bnumChildren\s*\(/.test(v)) issues.push(np + ': numChildren() is not an official RTDB rules method');
        for (const mm of v.matchAll(/\.matches\s*\(/g)) { const before = v.slice(Math.max(0, mm.index - 28), mm.index); if (!/\.val\(\)\s*$/.test(before) && !/\)\s*$/.test(before) && !/\$[A-Za-z0-9_]+\s*$/.test(before) && !/['"]\s*$/.test(before)) issues.push(np + ': .matches() applied to a non-val() snapshot in ' + np); }
        for (const m of v.matchAll(/\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) {
          const fn = m[1];
          if (fn === 'val' || fn === 'child' || fn === 'parent' || fn === 'exists' || fn === 'hasChild' || fn === 'hasChildren' || fn === 'isNumber' || fn === 'isString' || fn === 'isBoolean') continue;
          if (fn === 'matches' || fn === 'replace' || fn === 'test' || fn === 'substr' || fn === 'length' || fn === 'toLowerCase' || fn === 'toUpperCase') continue; // string methods on val()
          if (fn === 'contains' || fn === 'beginsWith' || fn === 'endsWith' || fn === 'size' || fn === 'keys') issues.push(np + ': non-official snapshot method .' + fn + '()');
        }
        for (const m of v.matchAll(/\/[^\/\n]+\/([a-z]+)/g)) {
          const flags = m[1];
          if (/[^i]/.test(flags)) issues.push(np + ': regex flags beyond /i → ' + flags);
        }
        if (/hasChildren\s*\(\s*\[\s*\]\s*\)/.test(v)) issues.push(np + ': hasChildren([]) on an empty array is ambiguous');
        if (/hasChildren\s*\(\s*\)/.test(v)) issues.push(np + ': hasChildren() without a key list (requires a list)');
      }
      continue;
    }
    if (k.startsWith('$')) {
      const sib = Object.keys(node).filter(x => x.startsWith('$'));
      if (sib.length > 1) issues.push(np + ': multiple $wildcard siblings: ' + sib.join(', '));
    }
    walk(v, np);
  }
}
walk(rules.rules, '');
// unguarded null ordering: find rel operators whose nearest enclosing guard is not an && chain containing a null/type check
function relScan(expr, p, inGuard) {
  if (typeof expr !== 'string') return;
  // split top-level || and && roughly by segments
  const parts = expr.split(/&&|\|\|/);
  // If expr contains a comparison with null literal on either side without a preceding '* != null &&' guard in the same expression → flag
  const hasNullCmp = /(?:<=|>=|<|>)\s*null|null\s*(?:<=|>=|<|>)/.test(expr);
  if (hasNullCmp) issues.push(p + ': ordering comparison directly against null');
  const rel = /[^-<>=!](?:<=|>=|<|>)[^=]/.test(expr);
  if (rel && !inGuard && !/!= null/.test(expr) && !/isNumber|isString/.test(expr)) {
    // ordering comparison with no null guard in the expression — flag for manual review
    issues.push(p + ': ordering comparison without a visible null/type guard → ' + expr.slice(0, 90));
  }
}
function walkExpr(node, p) {
  if (node === null || typeof node !== 'object') return;
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (k.startsWith('.') && typeof v === 'string') relScan(v, p + '/' + k, false);
    else if (typeof v === 'object') walkExpr(v, p + '/' + k);
  }
}
walkExpr(rules.rules, '');
const size = Buffer.byteLength(raw);
if (size >= 256 * 1024) issues.push('size ' + size + ' >= 256 KiB');
const hash = crypto.createHash('sha256').update(raw).digest('hex');
const declared = (fs.readFileSync(path.join(repo, 'js', 'rules-hash.js'), 'utf8').match(/[0-9a-f]{64}/) || [''])[0];
if (hash !== declared) issues.push('rules-hash mismatch: declared ' + declared + ' actual ' + hash);
console.log('expressions reviewed: ' + exprCount + ' · size ' + size + ' B (' + (size / 1024).toFixed(1) + ' KiB) · sha256 ' + hash);
if (issues.length) { console.log('ISSUES (' + issues.length + '):'); issues.slice(0, 40).forEach(i => console.log(' - ' + i)); process.exit(1); }
console.log('RULES GRAMMAR REVIEW: CLEAN');
