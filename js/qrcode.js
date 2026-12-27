/* ============================================================================
   Clicker_Game — js/qrcode.js
   Pure client-side QR Code generator (byte mode, ECC level L, versions 1–10).
   No network, no third-party service. Used by the Admin QR modal (#97-98).
   API: ClickerQR.matrix(text) → { size, version, rows: [[1|0,...]] }
        ClickerQR.svg(text, opts) → '<svg …>…</svg>'
   ========================================================================== */
(function (global) {
  'use strict';

  // ECC-L block table (versions 1..10): [ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
  var ECC_L = {
    1: [7, 1, 19, 0, 0], 2: [10, 1, 34, 0, 0], 3: [15, 1, 55, 0, 0], 4: [20, 1, 80, 0, 0],
    5: [26, 1, 108, 0, 0], 6: [18, 2, 68, 0, 0], 7: [20, 2, 78, 0, 0], 8: [24, 2, 97, 0, 0],
    9: [30, 2, 116, 0, 0], 10: [18, 2, 68, 2, 69]
  };
  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };
  var MAX_VERSION = 10;

  /* ── GF(256) with primitive polynomial 0x11D ─────────────────────────────── */
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gfMul(a, b) { if (a === 0 || b === 0) return 0; return EXP[LOG[a] + LOG[b]]; }

  function rsGenerator(degree) {
    var poly = [1];
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1).fill(0);
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }
  function rsEncode(data, ecLen) {
    var gen = rsGenerator(ecLen);
    var res = new Array(ecLen).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      res.shift(); res.push(0);
      if (factor !== 0) {
        for (var j = 0; j < ecLen; j++) res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return res;
  }

  function utf8Bytes(str) {
    var out = [];
    if (typeof TextEncoder !== 'undefined') { return Array.prototype.slice.call(new TextEncoder().encode(str)); }
    var s = unescape(encodeURIComponent(str));
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }

  function pickVersion(byteLen) {
    for (var v = 1; v <= MAX_VERSION; v++) {
      var t = ECC_L[v];
      var dataCw = t[1] * t[2] + t[3] * t[4];
      var countBits = v <= 9 ? 8 : 16;
      var needBits = 4 + countBits + byteLen * 8;
      if (needBits <= dataCw * 8) return v;
    }
    return -1;
  }

  function buildCodewords(bytes, version) {
    var t = ECC_L[version];
    var dataCw = t[1] * t[2] + t[3] * t[4];
    var bits = [];
    function push(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); }
    push(4, 4); // byte mode
    push(bytes.length, version <= 9 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) push(bytes[i], 8);
    // terminator + pad
    for (var z = 0; z < 4 && bits.length < dataCw * 8; z++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var cw = [];
    for (var b = 0; b < bits.length; b += 8) {
      var v = 0; for (var k = 0; k < 8; k++) v = (v << 1) | bits[b + k];
      cw.push(v);
    }
    var pad = [0xEC, 0x11], pi = 0;
    while (cw.length < dataCw) { cw.push(pad[pi % 2]); pi++; }
    // split into blocks
    var blocks = [], ecBlocks = [];
    var pos = 0;
    for (var g = 0; g < 2; g++) {
      var nBlocks = g === 0 ? t[1] : t[3];
      var dLen = g === 0 ? t[2] : t[4];
      for (var n = 0; n < nBlocks; n++) {
        var d = cw.slice(pos, pos + dLen); pos += dLen;
        blocks.push(d);
        ecBlocks.push(rsEncode(d, t[0]));
      }
    }
    // interleave
    var out = [];
    var maxD = Math.max(t[2], t[4]);
    for (var c = 0; c < maxD; c++) {
      for (var bi = 0; bi < blocks.length; bi++) if (c < blocks[bi].length) out.push(blocks[bi][c]);
    }
    for (var e = 0; e < t[0]; e++) {
      for (var bj = 0; bj < ecBlocks.length; bj++) out.push(ecBlocks[bj][e]);
    }
    return out;
  }

  function formatBits(mask) {
    // ECC L = 01
    var data = (1 << 3) | mask;
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    var bits = ((data << 10) | rem) ^ 0x5412;
    return bits;
  }
  function versionBits(version) {
    var rem = version;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1F25);
    return (version << 12) | rem;
  }

  function buildMatrix(version, codewords) {
    var size = version * 4 + 17;
    var m = [], reserved = [];
    for (var r = 0; r < size; r++) { m.push(new Array(size).fill(0)); reserved.push(new Array(size).fill(false)); }
    function set(r, c, v) { if (r < 0 || c < 0 || r >= size || c >= size) return; m[r][c] = v ? 1 : 0; reserved[r][c] = true; }
    function finder(top, left) {
      for (var r = -1; r <= 7; r++) for (var c = -1; c <= 7; c++) {
        var rr = top + r, cc = left + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        var inRing = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        var onBorder = (r === 0 || r === 6) && c >= 0 && c <= 6 || (c === 0 || c === 6) && r >= 0 && r <= 6;
        if (r < 0 || r > 6 || c < 0 || c > 6) set(rr, cc, 0);
        else set(rr, cc, (onBorder || inRing) ? 1 : 0);
      }
    }
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    // timing
    for (var i = 8; i < size - 8; i++) { if (!reserved[6][i]) set(6, i, i % 2 === 0 ? 1 : 0); if (!reserved[i][6]) set(i, 6, i % 2 === 0 ? 1 : 0); }
    // alignment
    var al = ALIGN[version];
    for (var a = 0; a < al.length; a++) for (var b = 0; b < al.length; b++) {
      var ar = al[a], ac = al[b];
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
      for (var dr = -2; dr <= 2; dr++) for (var dc = -2; dc <= 2; dc++) {
        var on = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        set(ar + dr, ac + dc, on ? 1 : 0);
      }
    }
    // dark module + reserve format areas
    set(size - 8, 8, 1);
    for (var f = 0; f <= 8; f++) { if (!reserved[8][f]) set(8, f, 0); if (!reserved[f][8]) set(f, 8, 0); }
    for (var f2 = 0; f2 < 8; f2++) { set(8, size - 1 - f2, 0); set(size - 1 - f2, 8, 0); }
    // version info (v7+)
    if (version >= 7) {
      var vb = versionBits(version);
      for (var vi = 0; vi < 18; vi++) {
        var bit = (vb >> vi) & 1;
        var rr = Math.floor(vi / 3), cc = size - 11 + (vi % 3);
        set(rr, cc, bit); set(cc, rr, bit);
      }
    }
    // data placement (zigzag)
    var bits = [];
    for (var cw = 0; cw < codewords.length; cw++) for (var bi = 7; bi >= 0; bi--) bits.push((codewords[cw] >> bi) & 1);
    var bitIdx = 0, col = size - 1, upward = true;
    while (col > 0) {
      if (col === 6) col -= 1;
      for (var step = 0; step < size; step++) {
        var row = upward ? size - 1 - step : step;
        for (var dx = 0; dx < 2; dx++) {
          var cc2 = col - dx;
          if (!reserved[row][cc2]) {
            m[row][cc2] = bitIdx < bits.length ? bits[bitIdx] : 0;
            bitIdx++;
          }
        }
      }
      col -= 2; upward = !upward;
    }
    return { size: size, m: m, reserved: reserved };
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  }
  function applyMask(base, mask) {
    var size = base.size, m = base.m.map(function (row) { return row.slice(); });
    for (var r = 0; r < size; r++) for (var c = 0; c < size; c++) {
      if (!base.reserved[r][c] && maskFn(mask, r, c)) m[r][c] ^= 1;
    }
    // format info bits (15) — mask chosen
    var fb = formatBits(mask);
    function bit(i) { return (fb >> i) & 1; }
    // copy 1 (around top-left finder)
    var coords1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    for (var i = 0; i < 15; i++) { m[coords1[i][0]][coords1[i][1]] = bit(14 - i); }
    // copy 2 (split top-right / bottom-left)
    for (var j = 0; j < 7; j++) m[size - 1 - j][8] = bit(14 - j);
    for (var k = 0; k < 8; k++) m[8][size - 8 + k] = bit(7 - k);
    m[size - 8][8] = 1; // dark module
    return m;
  }
  function penalty(m) {
    var n = m.length, score = 0;
    // rule 1: runs ≥ 5
    for (var r = 0; r < n; r++) {
      var run = 1;
      for (var c = 1; c < n; c++) {
        if (m[r][c] === m[r][c - 1]) run++; else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (var c2 = 0; c2 < n; c2++) {
      var run2 = 1;
      for (var r2 = 1; r2 < n; r2++) {
        if (m[r2][c2] === m[r2 - 1][c2]) run2++; else { if (run2 >= 5) score += 3 + (run2 - 5); run2 = 1; }
      }
      if (run2 >= 5) score += 3 + (run2 - 5);
    }
    // rule 2: 2x2 blocks
    for (var r3 = 0; r3 < n - 1; r3++) for (var c3 = 0; c3 < n - 1; c3++) {
      var v = m[r3][c3];
      if (v === m[r3][c3 + 1] && v === m[r3 + 1][c3] && v === m[r3 + 1][c3 + 1]) score += 3;
    }
    // rule 3: finder-like patterns
    var patA = '10111010000', patB = '00001011101';
    for (var r4 = 0; r4 < n; r4++) {
      var rowStr = m[r4].join('');
      for (var c4 = 0; c4 <= n - 11; c4++) {
        var sub = rowStr.substr(c4, 11);
        if (sub === patA || sub === patB) score += 40;
      }
    }
    for (var c5 = 0; c5 < n; c5++) {
      var colStr = '';
      for (var r5 = 0; r5 < n; r5++) colStr += m[r5][c5];
      for (var r6 = 0; r6 <= n - 11; r6++) {
        var sub2 = colStr.substr(r6, 11);
        if (sub2 === patA || sub2 === patB) score += 40;
      }
    }
    // rule 4: dark ratio
    var dark = 0;
    for (var r7 = 0; r7 < n; r7++) for (var c7 = 0; c7 < n; c7++) dark += m[r7][c7];
    var pct = (dark * 100) / (n * n);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function matrix(text, opts) {
    opts = opts || {};
    var bytes = utf8Bytes(String(text === undefined || text === null ? '' : text));
    var version = opts.version || pickVersion(bytes.length);
    if (version < 0 || version > MAX_VERSION) throw new Error('QR: text too long (' + bytes.length + ' bytes; max for v10-L is 271)');
    var cw = buildCodewords(bytes, version);
    var base = buildMatrix(version, cw);
    var best = null, bestScore = Infinity, bestMask = 0;
    var masks = (opts.mask !== undefined) ? [opts.mask] : [0, 1, 2, 3, 4, 5, 6, 7];
    for (var mi = 0; mi < masks.length; mi++) {
      var mask = masks[mi];
      var cand = applyMask(base, mask);
      var sc = penalty(cand);
      if (sc < bestScore) { bestScore = sc; best = cand; bestMask = mask; }
    }
    return { size: best.length, version: version, mask: bestMask, rows: best };
  }

  function svg(text, opts) {
    opts = opts || {};
    var q = matrix(text);
    var margin = opts.margin === undefined ? 2 : opts.margin;
    var total = q.size + margin * 2;
    var rects = [];
    for (var r = 0; r < q.size; r++) for (var c = 0; c < q.size; c++) {
      if (q.rows[r][c]) rects.push('M' + (c + margin) + ' ' + (r + margin) + 'h1v1h-1z');
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" shape-rendering="crispEdges" role="img" aria-label="QR code"' +
      (opts.size ? ' width="' + opts.size + '" height="' + opts.size + '"' : '') + '>' +
      '<rect width="' + total + '" height="' + total + '" fill="' + (opts.light || '#ffffff') + '"/>' +
      '<path d="' + rects.join('') + '" fill="' + (opts.dark || '#000000') + '"/></svg>';
  }

  global.ClickerQR = { matrix: matrix, svg: svg, maxVersion: MAX_VERSION };
  if (typeof module === 'object' && module.exports) module.exports = global.ClickerQR;
})(typeof window !== 'undefined' ? window : globalThis);
