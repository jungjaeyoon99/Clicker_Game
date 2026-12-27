/* ============================================================================
   Clicker_Game — js/big.js
   Mantissa-exponent big-number engine (no float glitches past Number precision).
   A Big is a plain object { m, e } with 1 <= |m| < 10, or { m: 0, e: 0 } for zero.
   Values stored in saves are plain JS numbers (capped below 1e300 by rules),
   while all cost / CPS / formatting math runs through Big.
   ========================================================================== */
(function (global) {
  'use strict';

  var SHORT = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc', 'Ud', 'Dd', 'Td', 'Qad', 'Qid', 'Sxd', 'Spd', 'Ocd', 'Nod', 'Vg'];
  var EMOJI = ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚', '🚛', '🚜', '🚲', '🛴', '🛵', '🏍️', '🚔', '🚍', '🚘', '🚖', '🚡', '🚠', '🚟', '🚃', '🚋', '🚞', '🚝', '🚄', '🚅', '🚈', '🚂', '🛩️', '🚁', '🛶', '⛵', '🚤', '🚥', '🛳️', '⛴️', '🚢'];
  var MAX = { m: 1, e: 300 };

  function norm(m, e) {
    if (!isFinite(m) || m === 0) return { m: 0, e: 0 };
    if (m < 0) { var r = norm(-m, e); r.m = -r.m; return r; }
    while (m >= 10) { m /= 10; e += 1; }
    while (m < 1) { m *= 10; e -= 1; }
    // clamp to the rule ceiling (1e300) to stay storable as a JS number
    if (e > 300 || (e === 300 && m > 1)) return { m: 1, e: 300 };
    return { m: m, e: e };
  }

  /** B(x): Big from number | string | Big */
  function B(x) {
    if (x === null || x === undefined || x === '') return { m: 0, e: 0 };
    if (typeof x === 'object' && typeof x.m === 'number' && typeof x.e === 'number') return { m: x.m, e: x.e };
    var n = typeof x === 'number' ? x : Number(x);
    if (!isFinite(n) || isNaN(n)) return { m: 0, e: 0 };
    if (n === 0) return { m: 0, e: 0 };
    var neg = n < 0; if (neg) n = -n;
    var e = Math.floor(Math.log10(n));
    var m = n / Math.pow(10, e);
    if (m >= 10) { m /= 10; e += 1; }
    if (m < 1) { m *= 10; e -= 1; }
    var r = norm(m, e); if (neg) r.m = -r.m; return r;
  }

  function isZero(a) { return !a || a.m === 0; }
  function MAXB() { return { m: MAX.m, e: MAX.e }; }

  function add(a, b) {
    a = B(a); b = B(b);
    if (a.m === 0) return b; if (b.m === 0) return a;
    if ((a.m < 0) !== (b.m < 0)) {
      // opposite signs → subtract magnitudes
      var sa = a.m < 0;
      var A1 = { m: Math.abs(a.m), e: a.e }, B1 = { m: Math.abs(b.m), e: b.e };
      var c = cmp(A1, B1);
      if (c === 0) return { m: 0, e: 0 };
      var big = c > 0 ? A1 : B1, small = c > 0 ? B1 : A1;
      var d = big.e - small.e;
      var r = d > 16 ? { m: big.m, e: big.e } : norm(big.m - small.m * Math.pow(10, -d), big.e);
      return { m: sa ? -r.m : r.m, e: r.e };
    }
    var bg = a.e >= b.e ? a : b, sm = a.e >= b.e ? b : a;
    var diff = bg.e - sm.e;
    if (diff > 16) return { m: bg.m, e: bg.e };
    return norm(bg.m + sm.m * Math.pow(10, -diff), bg.e);
  }
  function neg(a) { a = B(a); return { m: a.m === 0 ? 0 : -a.m, e: a.e }; }
  function sub(a, b) { return add(a, neg(b)); }
  function mul(a, b) {
    a = B(a); b = B(b);
    if (a.m === 0 || b.m === 0) return { m: 0, e: 0 };
    return norm(a.m * b.m, a.e + b.e);
  }
  function div(a, b) {
    a = B(a); b = B(b);
    if (b.m === 0) return { m: 0, e: 0 };
    if (a.m === 0) return { m: 0, e: 0 };
    return norm(a.m / b.m, a.e - b.e);
  }
  function pow(a, n) {
    a = B(a); n = Number(n);
    if (n === 0) return { m: 1, e: 0 };
    if (a.m === 0) return { m: 0, e: 0 };
    if (n % 1 === 0 && Math.abs(n) <= 64) { var r = { m: 1, e: 0 }; var k = Math.abs(n); for (var i = 0; i < k; i++) r = mul(r, a); return n < 0 ? div({ m: 1, e: 0 }, r) : r; }
    var lg = (Math.log(a.m) / Math.LN10 + a.e) * n;
    var e = Math.floor(lg); var m = Math.pow(10, lg - e);
    var out = norm(m, e); if (n < 0) out = div({ m: 1, e: 0 }, out); return out;
  }
  function cmp(a, b) {
    a = B(a); b = B(b);
    var a0 = a.m === 0, b0 = b.m === 0;
    if (a0 && b0) return 0;
    if (a.m < 0 && b.m >= 0) return -1;
    if (a.m >= 0 && b.m < 0) return 1;
    var neg = a.m < 0 && b.m < 0;
    var am = Math.abs(a.m), bm = Math.abs(b.m);
    var r;
    if (a.e !== b.e) r = a.e < b.e ? -1 : 1;
    else r = am === bm ? 0 : (am < bm ? -1 : 1);
    return neg ? -r : r;
  }
  function lt(a, b) { return cmp(a, b) < 0; }
  function lte(a, b) { return cmp(a, b) <= 0; }
  function gt(a, b) { return cmp(a, b) > 0; }
  function gte(a, b) { return cmp(a, b) >= 0; }
  function max(a, b) { return gte(a, b) ? B(a) : B(b); }
  function min(a, b) { return lte(a, b) ? B(a) : B(b); }
  function log10(a) { a = B(a); if (a.m <= 0) return -Infinity; return Math.log(a.m) / Math.LN10 + a.e; }
  function toNumber(a) {
    a = B(a); if (a.m === 0) return 0;
    if (a.e > 300) return a.m > 0 ? 1e300 : -1e300;
    var n = a.m * Math.pow(10, a.e);
    if (!isFinite(n)) return a.m > 0 ? 1e300 : -1e300;
    return n;
  }
  function floor(a) {
    a = B(a); if (a.e >= 15) return B(a);
    var n = toNumber(a); return B(Math.floor(n));
  }
  function sqrt(a) { return pow(a, 0.5); }

  function trimNum(n, digits) {
    var s = n.toFixed(digits);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }

  /** fmt(x, notation) — short | sci | full | ko */
  var KO_UNITS = ['', '만', '억', '조', '경', '해', '자', '양', '구', '간', '정'];
  function fmt(x, notation) {
    var a = B(x);
    if (a.m === 0) return '0';
    var negSig = a.m < 0 ? '-' : '';
    var av = { m: Math.abs(a.m), e: a.e };
    if (notation === 'sci') {
      if (av.e < 3) return negSig + trimNum(toNumber(av), 2);
      var sm = Math.round(av.m * 1000) / 1000; var se = av.e;
      if (sm >= 10) { sm /= 10; se += 1; }
      return negSig + sm.toFixed(3) + 'e' + se;
    }
    if (notation === 'full') {
      if (av.e <= 15) return negSig + Math.floor(toNumber(av)).toLocaleString('en-US');
      if (av.e <= 20) { var s = BigInt(Math.round(toNumber(av))).toString(); return negSig + s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
      return negSig + av.m.toFixed(3) + 'e' + av.e;
    }
    if (notation === 'ko') {
      // Korean 10^4 grouping: 만 / 억 / 조 / 경 / 해 / 자 / 양 / 구 / 간 / 정 (#252, #442)
      if (av.e < 4) return negSig + Math.floor(toNumber(av)).toLocaleString('en-US');
      var kt = Math.floor(av.e / 4);
      var km = av.m * Math.pow(10, av.e - kt * 4);
      km = Math.round(km * 100) / 100;
      if (km >= 10000) { km /= 10000; kt += 1; }
      if (kt >= KO_UNITS.length) return negSig + av.m.toFixed(3) + 'e' + av.e;
      var ks = km.toFixed(2); if (ks.indexOf('.') >= 0) ks = ks.replace(/0+$/, '').replace(/\.$/, '');
      // keep Korean readable: integers up to 9999 show without decimals
      if (km >= 100) ks = String(Math.round(km * 10) / 10);
      return negSig + ks + KO_UNITS[kt];
    }
    // short: < 1000 plain integer
    if (av.e < 3) {
      var v = toNumber(av);
      return negSig + (v >= 100 ? Math.floor(v).toString() : trimNum(v, v < 10 ? 1 : 0));
    }
    var tier = Math.floor(av.e / 3);
    var mant = av.m * Math.pow(10, av.e - tier * 3);
    mant = Math.round(mant * 1000) / 1000;
    if (mant >= 1000) { mant = 1; tier += 1; }   // boundary rounding: 999.9995K → 1.000M (#251)
    var suffix;
    if (tier - 1 < SHORT.length) suffix = SHORT[tier];
    else suffix = EMOJI[Math.min(EMOJI.length - 1, tier - 1 - SHORT.length)];
    return negSig + mant.toFixed(3) + suffix;
  }

  /** sum of geometric series for batching: cost0 * (scale^n - 1) / (scale - 1) */
  function geoSum(baseCost, scale, startOwned, n) {
    var b = B(baseCost), s = B(scale);
    if (n <= 0) return { m: 0, e: 0 };
    var first = mul(b, pow(s, startOwned));
    if (Math.abs(scale - 1) < 1e-9) return mul(first, B(n));
    return div(mul(first, sub(pow(s, n), B(1))), sub(s, B(1)));
  }
  /** largest n (capped at limit) whose geometric sum is <= budget */
  function maxAffordable(baseCost, scale, startOwned, budget, limit) {
    limit = limit || 100000;
    var b = B(baseCost), s = B(scale), bud = B(budget);
    var first = mul(b, pow(s, startOwned));
    if (gt(first, bud)) return 0;
    if (Math.abs(scale - 1) < 1e-9) {
      var n0 = Math.floor(toNumber(div(bud, first)));
      return Math.max(0, Math.min(limit, n0));
    }
    // n = floor( log(1 + bud*(s-1)/first) / log(s) )
    var inner = add(B(1), div(mul(bud, sub(s, B(1))), first));
    var n = Math.floor(log10(inner) / log10(s));
    // fix rounding at boundaries
    while (n > 0 && gt(geoSum(baseCost, scale, startOwned, n), bud)) n--;
    while (n < limit && lte(geoSum(baseCost, scale, startOwned, n + 1), bud)) n++;
    return Math.max(0, Math.min(limit, n));
  }

  function fmtDuration(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h > 0) return h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(sec).padStart(2, '0') + 's';
    if (m > 0) return m + 'm ' + String(sec).padStart(2, '0') + 's';
    return sec + 's';
  }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(s / 60); s = s % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  var Big = { B: B, norm: norm, add: add, sub: sub, mul: mul, div: div, pow: pow, cmp: cmp, lt: lt, lte: lte, gt: gt, gte: gte,
    max: max, min: min, log10: log10, toNumber: toNumber, floor: floor, sqrt: sqrt, fmt: fmt, fmtDuration: fmtDuration,
    fmtClock: fmtClock, geoSum: geoSum, maxAffordable: maxAffordable, isZero: isZero, MAX: MAXB,
    SHORT: SHORT, EMOJI: EMOJI, KO_UNITS: KO_UNITS };
  global.Big = Big;
  if (typeof module === 'object' && module.exports) module.exports = Big;
})(typeof window !== 'undefined' ? window : globalThis);
