/* ============================================================================
   Clicker_Game — js/math.js
   State schema + normalization + derived CPS/economy math + checksums.
   Pure functions (no DOM, no Firebase) — shared by the game, admin sandbox
   and the node tests.
   ========================================================================== */
(function (global) {
  'use strict';
  var B = global.Big.B, fmtB = global.Big.fmt, toN = global.Big.toNumber, mulB = global.Big.mul, powB = global.Big.pow,
    addB = global.Big.add, divB = global.Big.div, subB = global.Big.sub, geoSum = global.Big.geoSum, maxAff = global.Big.maxAffordable;
  var BIG_LIMIT = 1e300;

  function clampNum(v, lo, hi, dflt) {
    var n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n) || isNaN(n)) return dflt;
    return Math.min(hi, Math.max(lo, n));
  }
  function clampi(v, lo, hi, dflt) { return Math.floor(clampNum(v, lo, hi, dflt)); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function defaultSettings() {
    return { notation: 'short', lowPower: false, sound: 'thock', i18n: 'en', keybind: 'Space', particles: true, haptics: true,
      skin: 'classic', spacebarSize: 'normal', fontScale: 100, handedness: 'right', reduceMotion: false, dualKey: true,
      autoBuyReservePct: 20, volClick: 0.8, volUi: 0.7, volFanfare: 0.8, muteUntil: 0, guideDone: false, anonymous: false,
      accentHue: 0, shopCompact: false, notifySound: false };
  }

  /**
   * defaultState() — the canonical save schema (saves/{uid}).
   * Every key here is mirrored 1:1 in scripts/build_rules.py → make_saves() (harsh .validate per field).
   * Groups: economy (score/currencies), progression (owned/epics/upgrades/themes),
   * live-ops (skills/pet/challenge/calendar), social (earned/cpsBests/coopClaim) and meta (device/settings/meta).
   */
  function defaultState() {
    return {
      version: 1, score: 0, lifetimeScore: 0, totalManualClicks: 0,
      manualCPSBase: 1, autoCPSBase: 0, personalManualMult: 1, personalAutoMult: 1, personalGlobalMult: 1,
      peakManualCPS: 0, peakCPS: 0, best10sBurstCPS: 0, bestCombo: 0,
      critChanceOverride: 0, critMultOverride: 0, comboPowerOverride: 0, comboDurationOverride: 0,
      feverTimeRemaining: 0, pendingOfflineScore: 0,
      stardust: 0, lifetimeStardust: 0, eventCurrency: 0, currentUniverse: 'home',
      playtimeSeconds: 0, dailyStreak: 0, lastLoginDate: '', prestiges: 0, supernovas: 0,
      owned: {}, customOwned: {}, epics: {}, stardustOwned: {},
      upgrades: { resonance: 0, hyperdrive: 0, tap: 0, lens: 0, forge: 0, skillHaste: 0, skillDuration: 0, holdTap: 0, autobuy: 0, ptTap: 0, ptIdle: 0, ptStar: 0, ptEvent: 0 },
      themes: { equipped: 'default', owned: { default: true } },
      tasks: {}, achievements: {}, splits: {}, runs: {}, giftTree: { cap: 10, gifts: {} },
      customPricing: {}, customCooldowns: {}, resetCodeHash: '', resetCodeSalt: '', resetLockUntil: 0,
      skills: { odUntil: 0, odCd: 0, suUntil: 0, suCd: 0, wpCd: 0 },
      pet: { id: 'pet-0', xp: 0, level: 1 },
      challenge: { id: '', startedAt: 0 }, challengesDone: {},
      calendarClaimDate: '', calendarDay: 0, streakFreezeUsedAt: 0,
      earned: { manual: 0, auto: 0, offline: 0, gift: 0, task: 0, event: 0 },
      cpsBests: { s10: 0, s30: 0, s60: 0 },
      coopClaim: '', weekKey: '', weekClicks0: 0, weekPlay0: 0, weekRank0: 0, weekLife0: 0,
      settings: defaultSettings(),
      device: { ua: '', platform: 'web', touch: false },
      meta: { flags: '', clientBuild: '1.1.0', clientFlags: '' },
      pbScore: 0, lastActiveAt: 0, lastSavedAt: 0, updatedAt: 0, lastClickDelta: 0, ip: ''
    };
  }

  function todayStr(ts, tz) {
    var off = tz === 'kst' ? 9 * 3600000 : 0;
    var d = new Date((ts || Date.now()) + off);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  /** normalizeState: coerce any raw object into a rule-valid save (defensive). */
  function normalizeState(raw) {
    var s = defaultState();
    if (!isObj(raw)) return s;
    s.score = clampNum(raw.score, 0, BIG_LIMIT, 0);
    s.lifetimeScore = clampNum(raw.lifetimeScore, 0, BIG_LIMIT, 0);
    s.totalManualClicks = clampi(raw.totalManualClicks, 0, 1e15, 0);
    // keep score <= lifetimeScore sanity
    if (s.score > s.lifetimeScore) s.lifetimeScore = s.score;
    s.manualCPSBase = clampNum(raw.manualCPSBase, 0, 1e15, 1);
    s.autoCPSBase = clampNum(raw.autoCPSBase, 0, 1e15, 0);
    s.personalManualMult = clampNum(raw.personalManualMult, 0.01, 1e6, 1);
    s.personalAutoMult = clampNum(raw.personalAutoMult, 0.01, 1e6, 1);
    s.personalGlobalMult = clampNum(raw.personalGlobalMult, 0.01, 1e6, 1);
    s.peakManualCPS = clampNum(raw.peakManualCPS, 0, 1e15, 0);
    s.peakCPS = clampNum(raw.peakCPS, 0, 1e15, 0);
    s.best10sBurstCPS = clampNum(raw.best10sBurstCPS, 0, 1e15, 0);
    s.bestCombo = clampi(raw.bestCombo, 0, 1e6, 0);
    s.critChanceOverride = clampNum(raw.critChanceOverride, 0, 1, 0);
    s.critMultOverride = clampNum(raw.critMultOverride, 0, 1000, 0);
    s.comboPowerOverride = clampNum(raw.comboPowerOverride, 0, 1000, 0);
    s.comboDurationOverride = clampNum(raw.comboDurationOverride, 0, 3600, 0);
    s.feverTimeRemaining = clampNum(raw.feverTimeRemaining, 0, 86400, 0);
    s.pendingOfflineScore = clampNum(raw.pendingOfflineScore, 0, BIG_LIMIT, 0);
    s.stardust = clampNum(raw.stardust, 0, BIG_LIMIT, 0);
    s.lifetimeStardust = clampNum(raw.lifetimeStardust, 0, BIG_LIMIT, 0);
    if (s.stardust > s.lifetimeStardust) s.lifetimeStardust = s.stardust;
    s.eventCurrency = clampNum(raw.eventCurrency, 0, BIG_LIMIT, 0);
    s.currentUniverse = raw.currentUniverse === 'stardust' ? 'stardust' : 'home';
    s.playtimeSeconds = clampNum(raw.playtimeSeconds, 0, 1e13, 0);
    s.dailyStreak = clampi(raw.dailyStreak, 0, 100000, 0);
    s.lastLoginDate = typeof raw.lastLoginDate === 'string' ? raw.lastLoginDate.slice(0, 10) : '';
    s.prestiges = clampi(raw.prestiges, 0, 100000, 0);
    s.pbScore = clampNum(raw.pbScore, 0, BIG_LIMIT, 0);
    s.supernovas = clampi(raw.supernovas, 0, 10000, 0);
    s.lastActiveAt = clampNum(raw.lastActiveAt, 0, 1e15, 0);
    s.lastSavedAt = clampNum(raw.lastSavedAt, 0, 1e15, 0);
    s.updatedAt = clampNum(raw.updatedAt, 0, 1e15, 0);
    s.lastClickDelta = clampNum(raw.lastClickDelta, 0, 1e9, 0);
    s.ip = typeof raw.ip === 'string' ? raw.ip.slice(0, 64) : '';

    function cleanMap(obj, maxEntries, maxKey, keyRe, valFn) {
      var out = {}; if (!isObj(obj)) return out;
      Object.keys(obj).slice(0, maxEntries).forEach(function (k) {
        if (!keyRe.test(k) || k.length > maxKey) return;
        var v = valFn(obj[k]); if (v !== undefined) out[k] = v;
      });
      return out;
    }
    s.owned = cleanMap(raw.owned, 140, 32, /^[a-z0-9_-]{1,32}$/, function (v) { return clampi(v, 0, 1e9, 0); });
    s.customOwned = cleanMap(raw.customOwned, 300, 40, /^[A-Za-z0-9_-]{2,40}$/, function (v) { return clampi(v, 0, 1e6, 0); });
    // epics store the unlock timestamp — rules require an INTEGER (newData.val() % 1 === 0), so floor it here
    s.epics = cleanMap(raw.epics, 60, 32, /^[a-z0-9_-]{1,32}$/, function (v) { var n = clampi(v, 0, 1e15, 0); return n > 0 ? n : undefined; });
    s.stardustOwned = cleanMap(raw.stardustOwned, 40, 32, /^[a-z0-9_-]{1,32}$/, function (v) { return clampi(v, 0, 1e9, 0); });
    var up = isObj(raw.upgrades) ? raw.upgrades : {};
    s.upgrades = { resonance: clampi(up.resonance, 0, 20, 0), hyperdrive: clampi(up.hyperdrive, 0, 10, 0), tap: clampi(up.tap, 0, 30, 0), lens: clampi(up.lens, 0, 20, 0), forge: clampi(up.forge, 0, 20, 0),
      skillHaste: clampi(up.skillHaste, 0, 10, 0), skillDuration: clampi(up.skillDuration, 0, 10, 0), holdTap: clampi(up.holdTap, 0, 1, 0), autobuy: clampi(up.autobuy, 0, 1, 0),
      ptTap: clampi(up.ptTap, 0, 10, 0), ptIdle: clampi(up.ptIdle, 0, 10, 0), ptStar: clampi(up.ptStar, 0, 10, 0), ptEvent: clampi(up.ptEvent, 0, 10, 0) };
    var th = isObj(raw.themes) ? raw.themes : {};
    s.themes = { equipped: typeof th.equipped === 'string' ? th.equipped.slice(0, 40) : 'default', owned: {} };
    if (!isObj(th.owned)) s.themes.owned = { default: true };
    else Object.keys(th.owned).slice(0, 80).forEach(function (k) { if (/^[a-z0-9_-]{1,32}$/.test(k) && (th.owned[k] === true || th.owned[k] === 1 || th.owned[k] === 'true')) s.themes.owned[k] = true; });
    if (!s.themes.owned.default) s.themes.owned.default = true;
    if (!s.themes.owned[s.themes.equipped] && s.themes.equipped !== 'default') s.themes.equipped = 'default';
    s.tasks = {};
    if (isObj(raw.tasks)) Object.keys(raw.tasks).slice(0, 120).forEach(function (k) {
      var t = raw.tasks[k]; if (!isObj(t) || !/^[A-Za-z0-9_-]{2,40}$/.test(k)) return;
      s.tasks[k] = { count: clampi(t.count, 0, 1e6, 0), lastClaimedAt: clampNum(t.lastClaimedAt, 0, 1e15, 0), claimed: clampi(t.claimed, 0, 100, 0) };
    });
    s.achievements = cleanMap(raw.achievements, 120, 32, /^[a-z0-9_-]{1,32}$/, function (v) { var n = clampNum(v, 0, 1e15, 0); return n > 0 ? n : undefined; });
    s.splits = cleanMap(raw.splits, 20, 10, /^[0-9A-Za-z]{1,10}$/, function (v) { var n = clampNum(v, 0, 1e15, -1); return n >= 0 ? n : undefined; });
    s.runs = cleanMap(raw.runs, 30, 64, /^[A-Za-z0-9_-]{1,64}$/, function (v) {
      if (!isObj(v)) return undefined;
      return { at: clampNum(v.at, 0, 1e15, 0), score: clampNum(v.score, 0, BIG_LIMIT, 0), cps: clampNum(v.cps, 0, 1e9, 0), mode: String(v.mode || 'normal').slice(0, 16) };
    });
    var gt = isObj(raw.giftTree) ? raw.giftTree : {};
    s.giftTree = { cap: clampi(gt.cap, 0, 100, 10), gifts: {} };
    if (isObj(gt.gifts)) Object.keys(gt.gifts).slice(0, 100).forEach(function (k) {
      var g = gt.gifts[k]; if (!isObj(g) || !/^[A-Za-z0-9_-]{1,64}$/.test(k)) return;
      s.giftTree.gifts[k] = { from: String(g.from || 'admin').slice(0, 40), at: clampNum(g.at, 0, 1e15, 0), opened: g.opened === true, value: clampNum(g.value, 0, 100000, 5), emoji: String(g.emoji || '🎁').slice(0, 8) };
    });
    s.customPricing = cleanMap(raw.customPricing, 300, 40, /^[A-Za-z0-9_-]{2,40}$/, function (v) { return clampNum(v, 0.01, 10, 1); });
    s.customCooldowns = cleanMap(raw.customCooldowns, 300, 40, /^[A-Za-z0-9_-]{2,40}$/, function (v) { return clampNum(v, 0, 1e15, 0); });
    s.resetCodeHash = typeof raw.resetCodeHash === 'string' ? raw.resetCodeHash.slice(0, 128) : '';
    s.resetCodeSalt = typeof raw.resetCodeSalt === 'string' ? raw.resetCodeSalt.slice(0, 32) : '';
    s.resetLockUntil = clampNum(raw.resetLockUntil, 0, 1e15, 0);
    var sk = isObj(raw.skills) ? raw.skills : {};
    s.skills = { odUntil: clampNum(sk.odUntil, 0, 1e15, 0), odCd: clampNum(sk.odCd, 0, 1e15, 0), suUntil: clampNum(sk.suUntil, 0, 1e15, 0), suCd: clampNum(sk.suCd, 0, 1e15, 0), wpCd: clampNum(sk.wpCd, 0, 1e15, 0) };
    var pt = isObj(raw.pet) ? raw.pet : {};
    s.pet = { id: (typeof pt.id === 'string' && /^[a-z0-9-]{1,20}$/.test(pt.id) ? pt.id : 'pet-0'), xp: clampNum(pt.xp, 0, 1e15, 0), level: clampi(pt.level, 1, 100, 1) };
    var ch = isObj(raw.challenge) ? raw.challenge : {};
    s.challenge = { id: (typeof ch.id === 'string' && /^[a-z0-9-]{0,20}$/.test(ch.id) ? ch.id : ''), startedAt: clampNum(ch.startedAt, 0, 1e15, 0) };
    s.challengesDone = cleanMap(raw.challengesDone, 20, 20, /^[a-z0-9-]{1,20}$/, function (v) { var n = clampNum(v, 0, 1e15, 0); return n > 0 ? n : undefined; });
    s.calendarClaimDate = typeof raw.calendarClaimDate === 'string' ? raw.calendarClaimDate.slice(0, 10) : '';
    s.calendarDay = clampi(raw.calendarDay, 0, 7, 0);
    s.streakFreezeUsedAt = clampNum(raw.streakFreezeUsedAt, 0, 1e15, 0);
    var ea = isObj(raw.earned) ? raw.earned : {};
    s.earned = { manual: clampNum(ea.manual, 0, BIG_LIMIT, 0), auto: clampNum(ea.auto, 0, BIG_LIMIT, 0), offline: clampNum(ea.offline, 0, BIG_LIMIT, 0), gift: clampNum(ea.gift, 0, BIG_LIMIT, 0), task: clampNum(ea.task, 0, BIG_LIMIT, 0), event: clampNum(ea.event, 0, BIG_LIMIT, 0) };
    var cb = isObj(raw.cpsBests) ? raw.cpsBests : {};
    s.cpsBests = { s10: clampNum(cb.s10, 0, 1e6, 0), s30: clampNum(cb.s30, 0, 1e6, 0), s60: clampNum(cb.s60, 0, 1e6, 0) };
    s.coopClaim = typeof raw.coopClaim === 'string' ? raw.coopClaim.slice(0, 40) : '';
    s.weekKey = typeof raw.weekKey === 'string' ? raw.weekKey.slice(0, 10) : '';
    s.weekClicks0 = clampNum(raw.weekClicks0, 0, 1e15, 0);
    s.weekPlay0 = clampNum(raw.weekPlay0, 0, 1e13, 0);
    s.weekRank0 = clampi(raw.weekRank0, 0, 1e6, 0);
    s.weekLife0 = clampNum(raw.weekLife0, 0, BIG_LIMIT, 0);
    var st = isObj(raw.settings) ? raw.settings : {};
    s.settings = {
      notation: ['short', 'sci', 'full', 'ko'].indexOf(st.notation) >= 0 ? st.notation : 'short',
      lowPower: st.lowPower === true || st.lowPower === 'true',
      sound: ['thock', 'click', 'retro', 'silent', 'mechanical', 'laser', 'typewriter', 'bubble', 'drop'].indexOf(st.sound) >= 0 ? st.sound : 'thock',
      i18n: st.i18n === 'ko' ? 'ko' : 'en',
      keybind: (typeof st.keybind === 'string' && st.keybind.length <= 20 && st.keybind.length > 0 && ['Enter', 'Escape', 'Tab'].indexOf(st.keybind) < 0) ? st.keybind : 'Space',
      particles: st.particles !== false,
      haptics: st.haptics !== false,
      skin: ['classic', 'neon', 'gold', 'pixel', 'glass', 'rainbow'].indexOf(st.skin) >= 0 ? st.skin : 'classic',
      spacebarSize: ['compact', 'normal', 'giant'].indexOf(st.spacebarSize) >= 0 ? st.spacebarSize : 'normal',
      fontScale: clampi(st.fontScale, 90, 120, 100),
      handedness: st.handedness === 'left' ? 'left' : 'right',
      reduceMotion: st.reduceMotion === true,
      dualKey: st.dualKey !== false,
      autoBuyReservePct: clampi(st.autoBuyReservePct, 0, 90, 20),
      volClick: clampNum(st.volClick, 0, 1, 0.8), volUi: clampNum(st.volUi, 0, 1, 0.7), volFanfare: clampNum(st.volFanfare, 0, 1, 0.8),
      muteUntil: clampNum(st.muteUntil, 0, 1e15, 0),
      guideDone: st.guideDone === true,
      anonymous: st.anonymous === true,
      accentHue: clampi(st.accentHue, 0, 360, 0),
      shopCompact: st.shopCompact === true,
      notifySound: st.notifySound === true
    };
    var dv = isObj(raw.device) ? raw.device : {};
    s.device = { ua: String(dv.ua || '').slice(0, 200), platform: String(dv.platform || 'web').slice(0, 40), touch: dv.touch === true };
    var mt = isObj(raw.meta) ? raw.meta : {};
    s.meta = { flags: String(mt.flags || '').slice(0, 200), clientBuild: String(mt.clientBuild || '1.1.0').slice(0, 16), clientFlags: String(mt.clientFlags || '').slice(0, 200) };
    return s;
  }

  /* ── Offline earnings (admin-editable: economy/offlineMult + economy/offlineMaxSec) ──
     Defaults reproduce the original behaviour: 50% of auto CPS, capped at 8 hours, min 30 s idle.
     offlineMult multiplies the 50% base rate (1 = 50%, 2 = 100%, 0 = disabled). */
  var OFFLINE_BASE_RATE = 0.5, OFFLINE_MIN_IDLE_SEC = 30, OFFLINE_DEFAULT_MULT = 1, OFFLINE_DEFAULT_MAX_SEC = 28800,
    OFFLINE_MAX_MULT = 100, OFFLINE_MAX_MAX_SEC = 2592000;
  function offlineConfig(econ, extra) {
    var e = econ || {}; extra = extra || {};
    var mult = (typeof e.offlineMult === 'number' && isFinite(e.offlineMult)) ? Math.min(OFFLINE_MAX_MULT, Math.max(0, e.offlineMult)) : OFFLINE_DEFAULT_MULT;
    var maxSec = (typeof e.offlineMaxSec === 'number' && isFinite(e.offlineMaxSec)) ? Math.min(OFFLINE_MAX_MAX_SEC, Math.max(0, Math.floor(e.offlineMaxSec))) : OFFLINE_DEFAULT_MAX_SEC;
    if (typeof extra.userMult === 'number' && isFinite(extra.userMult) && extra.userMult >= 0) mult = Math.min(OFFLINE_MAX_MULT, Math.max(0, extra.userMult));
    if (typeof extra.userMaxSec === 'number' && isFinite(extra.userMaxSec) && extra.userMaxSec >= 0) maxSec = Math.min(OFFLINE_MAX_MAX_SEC, Math.max(0, Math.floor(extra.userMaxSec)));
    var minIdle = (typeof extra.minIdleSec === 'number' && isFinite(extra.minIdleSec)) ? Math.max(0, extra.minIdleSec) : OFFLINE_MIN_IDLE_SEC;
    var bonus = 1 + (typeof extra.bonus === 'number' && isFinite(extra.bonus) ? Math.max(0, extra.bonus) : 0);
    return { mult: mult, maxSec: maxSec, minIdleSec: minIdle, bonus: bonus, rate: OFFLINE_BASE_RATE * mult * bonus, baseRate: OFFLINE_BASE_RATE, enabled: mult > 0 && maxSec > 0 };
  }
  function computeOfflineGain(autoCPS, elapsedSec, econ, extra) {
    var c = offlineConfig(econ, extra);
    if (!c.enabled || !(autoCPS > 0) || !(elapsedSec > c.minIdleSec)) return 0;
    var sec = Math.min(elapsedSec, c.maxSec);
    return autoCPS * sec * c.rate;
  }
  /** Seasonal event window — economy/events.eventStartUtc..eventEndUtc (ISO strings); open when absent/invalid. */
  function eventWindowActive(econ, now) {
    var ev = (econ && econ.events) || {};
    var t = now || Date.now();
    if (ev.eventStartUtc) { var s = Date.parse(ev.eventStartUtc); if (isFinite(s) && t < s) return false; }
    if (ev.eventEndUtc) { var en = Date.parse(ev.eventEndUtc); if (isFinite(en) && t > en) return false; }
    return true;
  }

  /* ── Admin-tunable economy (economy/tuning) — #139-142, #165 ──────────────── */
  var TUNING_DEFAULTS = {
    prestigeReqBase: 1e26, prestigeReqGrowth: 1000, prestigeBonusPct: 0.25, stardustGrant: 25, supernovaBonusPct: 0.5,
    resonanceCap: 20, resonanceMaxMult: 3, hyperdriveCap: 10, hyperdriveMaxMult: 2,
    baseCritChance: 0.05, baseCritMult: 3, comboCap: 400, comboDecayMs: 1500,
    offlineMinIdleSec: 30, catchupPerDay: 0, catchupGraceDays: 0
  };
  function tuningOf(econ) {
    var t = (econ && econ.tuning) || {};
    var out = {};
    Object.keys(TUNING_DEFAULTS).forEach(function (k) {
      var v = t[k];
      out[k] = (typeof v === 'number' && isFinite(v)) ? v : TUNING_DEFAULTS[k];
    });
    return out;
  }
  function prestigeReqOf(p, econ) {
    var t = tuningOf(econ);
    return t.prestigeReqBase * Math.pow(Math.max(1.0001, t.prestigeReqGrowth), p || 0);
  }
  /** Happy Hour recurring window (#126) — economy/happyHour {enabled, mult, weekday -1|0..6, startHour, endHour} in KST (UTC+9). */
  function happyHourInfo(econ, now) {
    var h = (econ && econ.happyHour) || {};
    if (h.enabled !== true) return { active: false, mult: 1 };
    var mult = Math.min(10, Math.max(1, typeof h.mult === 'number' ? h.mult : 2));
    var d = new Date((now || Date.now()) + 9 * 3600000);
    var wd = d.getUTCDay(), hr = d.getUTCHours();
    var dayOk = (typeof h.weekday !== 'number' || h.weekday < 0 || h.weekday === wd);
    var sh = typeof h.startHour === 'number' ? h.startHour : 14, eh = typeof h.endHour === 'number' ? h.endHour : 16;
    var inWindow = sh <= eh ? (hr >= sh && hr < eh) : (hr >= sh || hr < eh);
    return { active: !!(dayOk && inWindow), mult: (dayOk && inWindow) ? mult : 1 };
  }

  /* ── Derived economy ────────────────────────────────────────────────────── */
  var DEF_ECON = { globalManualMult: 1, globalAutoMult: 1, globalStardustMult: 1, globalEventMult: 1, offlineMult: OFFLINE_DEFAULT_MULT, offlineMaxSec: OFFLINE_DEFAULT_MAX_SEC, multiplierExpiresAt: 0, feverUntil: 0, feverMult: 2, events: {}, themeBonus: {}, catalogOverrides: {}, tierLocks: {} };

  /**
   * computeDerived(state, ctx)
   * ctx = { economy, custom: [{def, count}] (owned custom definitions), customTasks, now, feverActive }
   */
  function computeDerived(s, ctx) {
    ctx = ctx || {};
    var econ = Object.assign({}, DEF_ECON, ctx.economy || {});
    var tuning = tuningOf(econ);
    var now = ctx.now || Date.now();
    // Expiry 0 / absent = permanent until changed (admin UI: "empty = permanent until changed")
    var multActive = !econ.multiplierExpiresAt || econ.multiplierExpiresAt > now;
    var hh = happyHourInfo(econ, now);
    var gMan = (multActive ? econ.globalManualMult : 1) * hh.mult;
    var gAuto = (multActive ? econ.globalAutoMult : 1) * hh.mult;
    var gStar = multActive ? econ.globalStardustMult : 1;
    var gEvent = multActive ? econ.globalEventMult : 1;
    var overrides = econ.catalogOverrides || {};

    // catalog items (milestones #304 + synergies #306)
    var rawAuto = 0, rawManual = 1, itemMult = 1, ownedCount = 0, autoByItem = {};
    var synthMap = {};
    if (global.SYNERGIES) global.SYNERGIES.forEach(function (sy) {
      var src = (s.owned && s.owned[sy.from]) || 0;
      if (src > 0) synthMap[sy.to] = (synthMap[sy.to] || 0) + sy.pct * src;
    });
    global.CATALOG.forEach(function (it) {
      var n = (s.owned && s.owned[it.id]) || 0;
      if (!n) return;
      ownedCount += n;
      var cps = it.cps;
      var o = overrides[it.id];
      if (o && typeof o.cps === 'number') cps = o.cps;
      if (cps > 0) {
        // milestone bonus: every 10 / 25 / 50 / 100 / 200 owned boosts that item's output
        var msMult = global.ClickerCatalog.milestoneMult ? global.ClickerCatalog.milestoneMult(n) : 1;
        var synMult = 1 + (synthMap[it.id] || 0);
        var eff = cps * msMult * synMult;
        rawAuto += eff * n; autoByItem[it.id] = eff * n;
      }
      if (it.manual > 0) rawManual += it.manual * n;
      if (it.mult > 0) itemMult *= Math.pow(it.mult, n);
    });
    // custom items (sale purchases + admin assignments)
    var cAutoFlat = 0, cManualFlat = 0, cAutoPct = 0, cManualPct = 0, customAutoBy = {};
    var cCritChance = 0, cCritMult = 0, cOfflineBonus = 0, cComboPower = 0;
    (ctx.custom || []).forEach(function (c) {
      var d = c.def; if (!d || !c.count) return;
      var cnt = c.count;
      cAutoFlat += (d.autoCpsFlat || 0) * cnt;
      cManualFlat += (d.manualCpsFlat || 0) * cnt;
      cAutoPct += (d.autoCpsPct || 0) * cnt;
      cManualPct += (d.manualCpsPct || 0) * cnt;
      cCritChance += (d.critChance || 0) * cnt;
      cCritMult += (d.critMult || 0) * cnt;
      cOfflineBonus += (d.offlineMult || 0) * cnt;
      cComboPower += (d.comboPower || 0) * cnt;
      if (d.autoCpsFlat) customAutoBy[d.id] = (d.autoCpsFlat || 0) * cnt;
    });
    var autoCPSBase = (rawAuto + cAutoFlat) * (1 + cAutoPct / 100);
    var manualCPSBase = (rawManual + cManualFlat) * (1 + cManualPct / 100);

    // epics
    var epicMult = 1, epicsCount = 0;
    global.EPICS.forEach(function (e) { if (s.epics && s.epics[e.id]) { epicMult *= e.mult; epicsCount++; } });

    // theme bonus (only while equipped & owned)
    var theme = global.THEMES_MAP[s.themes && s.themes.equipped] || global.THEMES_MAP['default'];
    var themeOwned = !!(s.themes && s.themes.owned && s.themes.owned[theme.id]) || theme.source === 'default';
    var themeBonus = 0;
    if (themeOwned) {
      themeBonus = (econ.themeBonus && typeof econ.themeBonus[theme.id] === 'number') ? econ.themeBonus[theme.id] : (theme.bonus || 0);
    }
    var themeMult = 1 + themeBonus;

    // task CPS bonus (claimed tasks)
    var taskBonus = 0;
    global.TASKS.forEach(function (t) {
      var st = s.tasks && s.tasks[t.id];
      if (st && st.claimed >= 1 && t.rewardType === 'cps_bonus') taskBonus += t.rewardValue;
    });
    if (ctx.customTasks && isObj(ctx.customTasks)) {
      Object.keys(ctx.customTasks).forEach(function (id) {
        var t = ctx.customTasks[id], st = s.tasks && s.tasks[id];
        if (t && st && st.claimed >= 1 && t.rewardType === 'cps_bonus' && t.active !== false && t.deleted !== true) taskBonus += (t.rewardValue || 0);
      });
    }
    // completed challenge runs: permanent CPS reward (#315)
    var challengeBonus = 0;
    if (global.CHALLENGE_MAP && s.challengesDone) {
      Object.keys(s.challengesDone).forEach(function (cid) {
        var c = global.CHALLENGE_MAP[cid]; if (c && s.challengesDone[cid] > 0) challengeBonus += (c.rewardCps || 0);
      });
    }
    var taskMult = 1 + taskBonus + challengeBonus;

    var upgrades = s.upgrades || {};
    var resonance = global.ClickerCatalog.resonanceMult(upgrades.resonance ? upgrades.resonance : 0, tuning.resonanceCap, tuning.resonanceMaxMult);
    var hyperdrive = global.ClickerCatalog.hyperdriveMult(upgrades.hyperdrive ? upgrades.hyperdrive : 0, tuning.hyperdriveCap, tuning.hyperdriveMaxMult);
    var forge = global.ClickerCatalog.forgeMult(upgrades.forge ? upgrades.forge : 0);
    var prestigeMult = 1 + tuning.prestigeBonusPct * ((s.prestiges || 0));
    var supernovaMult = 1 + tuning.supernovaBonusPct * ((s.supernovas || 0));
    var pathTap = 1 + 0.10 * (upgrades.ptTap || 0);
    var pathIdle = 1 + 0.10 * (upgrades.ptIdle || 0);
    var pathStar = 1 + 0.08 * (upgrades.ptStar || 0);

    var feverActive = ctx.feverActive === true || (econ.feverUntil && econ.feverUntil > now) || (s.feverTimeRemaining || 0) > 0;
    var feverMult = feverActive ? Math.max(1, econ.feverMult || 2) : 1;

    var common = itemMult * epicMult * themeMult * taskMult * prestigeMult * supernovaMult;
    var autoCPS = autoCPSBase * common * resonance * gAuto * s.personalAutoMult * s.personalGlobalMult * feverMult * pathIdle;
    var manualCPS = manualCPSBase * common * resonance * gMan * s.personalManualMult * s.personalGlobalMult * feverMult * pathTap;

    // stardust generators
    var genBase = 0;
    global.STARDUST_GENS.forEach(function (g) { genBase += g.rate * ((s.stardustOwned && s.stardustOwned[g.id]) || 0); });
    var forgeBonus = 1 + (upgrades.forge ? 0.05 * upgrades.forge : 0);
    var stardustRate = genBase * hyperdrive * forgeBonus * gStar * pathStar * (feverActive ? Math.min(feverMult, 2) : 1);
    var tapMult = Math.pow(2, upgrades.tap || 0);
    var lensLvl = upgrades.lens || 0;
    var stardustPerPress = tapMult * (1 + 0.01 * lensLvl * stardustRate);
    if (stardustPerPress < 1) stardustPerPress = 1;

    // pet companion passive perk (#320): +1% auto+manual per pet level
    var petLevel = (s.pet && s.pet.level) || 1;
    var petMult = 1 + 0.01 * Math.max(0, Math.min(100, petLevel));

    return {
      econ: econ, now: now, tuning: tuning, multActive: multActive, gMan: gMan, gAuto: gAuto, gStar: gStar, gEvent: gEvent,
      happyHour: hh, happyHourMult: hh.mult,
      rawAuto: rawAuto, ownedCount: ownedCount, autoByItem: autoByItem, customAutoBy: customAutoBy,
      autoCPSBase: autoCPSBase, manualCPSBase: manualCPSBase, autoCPS: autoCPS, manualCPS: manualCPS,
      itemMult: itemMult, epicMult: epicMult, epicsCount: epicsCount, themeMult: themeMult, themeBonus: themeBonus,
      taskBonus: taskBonus, challengeBonus: challengeBonus, taskMult: taskMult, resonance: resonance, hyperdrive: hyperdrive, forge: forge,
      forgeBonus: forgeBonus, prestigeMult: prestigeMult, supernovaMult: supernovaMult, pathTap: pathTap, pathIdle: pathIdle, pathStar: pathStar,
      petLevel: petLevel, petMult: petMult,
      feverActive: feverActive, feverMult: feverMult,
      customCritChance: Math.min(0.9, cCritChance), customCritMult: cCritMult, customOfflineBonus: cOfflineBonus, customComboPower: cComboPower,
      genBase: genBase, stardustRate: stardustRate, stardustPerPress: stardustPerPress,
      stardustOwnedCount: global.STARDUST_GENS.reduce(function (a, g) { return a + ((s.stardustOwned && s.stardustOwned[g.id]) || 0); }, 0)
    };
  }

  function costOf(def, owned, economy) {
    var o = economy && economy.catalogOverrides && economy.catalogOverrides[def.id];
    var cost = o && typeof o.cost === 'number' ? o.cost : def.cost;
    var scale = o && typeof o.scale === 'number' ? o.scale : def.scale;
    return { cost: cost, scale: scale };
  }

  /** batchCost(def, owned, n, economy) -> number (Big) */
  function batchCost(def, owned, n, economy) {
    var cs = costOf(def, owned, economy);
    return toN(geoSum(cs.cost, cs.scale, owned, n));
  }
  function maxBuy(def, owned, budget, economy) {
    var cs = costOf(def, owned, economy);
    var lim = Math.max(0, Math.min(1e6, (def.maxOwned || 1e9) - owned));
    return Math.min(lim, maxAff(cs.cost, cs.scale, owned, budget, lim));
  }

  /** custom item price for a user: def.cost * scale^owned * (user pricing multiplier) */
  function customItemPrice(def, owned, pricingMult) {
    var pm = (typeof pricingMult === 'number' && pricingMult > 0) ? pricingMult : 1;
    var base = B(def.cost || 0);
    var scaled = mulB(base, powB(B(def.scale || 1), owned || 0));
    return toN(mulB(scaled, B(pm)));
  }

  /* ── Tasks / achievements progress ──────────────────────────────────────── */
  function taskValue(type, s, d, session) {
    switch (type) {
      case 'totalClicks': case 'clicks': return s.totalManualClicks || 0;
      case 'lifetime': case 'score': case 'lifetimeScore': return s.lifetimeScore || 0;
      case 'ownedCount': case 'ownedTotal': return d.ownedCount || 0;
      case 'epics': return d.epicsCount || 0;
      case 'stardustUnlocked': return (s.lifetimeScore || 0) >= global.STARDUST_UNLOCK ? 1 : 0;
      case 'lifetimeStardust': case 'stardust': return s.lifetimeStardust || 0;
      case 'prestiges': return s.prestiges || 0;
      case 'streak': return s.dailyStreak || 0;
      case 'themeCount': return Object.keys(s.themes && s.themes.owned ? s.themes.owned : {}).length;
      case 'sessionClicks': return session && session.clicks || 0;
      case 'best10sBurst': return s.best10sBurstCPS || 0;
      case 'eventCurrency': return s.eventCurrency || 0;
      default: return 0;
    }
  }
  function taskProgress(t, s, d, session) {
    var v = taskValue(t.goalType, s, d, session);
    return { value: v, goal: t.goalValue, done: v >= t.goalValue, ratio: Math.max(0, Math.min(1, t.goalValue > 0 ? v / t.goalValue : 0)) };
  }
  function checkAchievements(s, d) {
    var out = [];
    global.ACHIEVEMENTS.forEach(function (a) {
      if (a.manual || a.secret) return; // unlocked explicitly by the game (combo chains, secret conditions)
      if (s.achievements[a.id]) return;
      var v = taskValue(a.type, s, d, null);
      if (v >= a.value) out.push(a.id);
    });
    return out;
  }

  /* ── Export / import with checksum ──────────────────────────────────────── */
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  function b64enc(str) {
    if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(str)));
    return Buffer.from(str, 'utf8').toString('base64');
  }
  function b64dec(str) {
    if (typeof atob === 'function') return decodeURIComponent(escape(atob(str)));
    return Buffer.from(str, 'base64').toString('utf8');
  }
  function exportSave(s) {
    var clean = normalizeState(s);
    var json = JSON.stringify(clean);
    var b64 = b64enc(json);
    return JSON.stringify({ fmt: 'CLICKER1', at: Date.now(), checksum: fnv1a(b64), data: b64 }, null, 0);
  }
  var IMPORT_MAX_SRC = 400000, IMPORT_MAX_DECODED = 220000; // #239: block zip-bomb / huge paste
  function importSave(text) {
    var src = String(text === undefined || text === null ? '' : text);
    if (src.length > IMPORT_MAX_SRC) return { ok: false, error: 'Import text is too large (max 400 KB).' };
    var parsed;
    try { parsed = JSON.parse(src); } catch (e) { return { ok: false, error: 'Not valid JSON.' }; }
    var payload, obj;
    if (parsed && parsed.fmt === 'CLICKER1' && typeof parsed.data === 'string') {
      if (parsed.data.length > IMPORT_MAX_DECODED * 1.4) return { ok: false, error: 'Save payload is too large (max 220 KB decoded).' };
      if (parsed.checksum !== fnv1a(parsed.data)) return { ok: false, error: 'Checksum mismatch — the export is corrupted.' };
      try { payload = b64dec(parsed.data); } catch (e2) { return { ok: false, error: 'Corrupted save payload.' }; }
      if (payload.length > IMPORT_MAX_DECODED) return { ok: false, error: 'Save payload is too large (max 220 KB decoded).' };
      try { obj = JSON.parse(payload); } catch (e3) { return { ok: false, error: 'Corrupted save payload.' }; }
    } else if (parsed && typeof parsed.score === 'number' && typeof parsed.lifetimeScore === 'number') {
      obj = parsed; // raw JSON save
    } else {
      return { ok: false, error: 'Unrecognized save format.' };
    }
    if (!isObj(obj) || typeof obj.score !== 'number' || typeof obj.lifetimeScore !== 'number' || !isObj(obj.owned)) {
      return { ok: false, error: 'Save schema invalid (score / lifetimeScore / owned missing).' };
    }
    if (obj.score < 0 || obj.lifetimeScore < 0) return { ok: false, error: 'Negative values are not allowed.' };
    var state = normalizeState(obj);
    var unknown = Object.keys(obj).filter(function (k) { return !(k in defaultState()); });
    return { ok: true, state: state, warnings: unknown.length ? ['Unknown fields dropped: ' + unknown.join(', ')] : [] };
  }
  /* ── Reset code hashing — salted SHA-256 (#196) ───────────────────────────
     Web Crypto in the browser, node:crypto in tests. Falls back to the legacy fnv hash only when
     no SHA-256 implementation exists at all (never in supported browsers). */
  function sha256Hex(str) {
    if (global.crypto && global.crypto.subtle && typeof TextEncoder !== 'undefined') {
      return global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
    }
    try {
      var nodeCrypto = (typeof require === 'function') ? require('crypto') : null;
      if (nodeCrypto) return Promise.resolve(nodeCrypto.createHash('sha256').update(str, 'utf8').digest('hex'));
    } catch (e) { /* ignore */ }
    return Promise.resolve(fnv1a('rc:' + str).slice(0, 16) + fnv1a('salt:' + str).slice(0, 16));
  }
  function randomSalt() {
    try {
      if (global.crypto && global.crypto.getRandomValues) {
        var a = new Uint8Array(12); global.crypto.getRandomValues(a);
        return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      }
    } catch (e) { /* ignore */ }
    return fnv1a(String(Math.random()) + ':' + Date.now());
  }
  function resetCodeHash(code, salt) {
    // async: returns a Promise<string hex> — salted SHA-256; salt is stored per user (saves/{uid}/resetCodeSalt)
    return sha256Hex(String(salt || 'nosalt') + ':' + String(code || '').trim());
  }
  /** quick synchronous legacy hash kept only for comparison with old saves */
  function legacyResetCodeHash(code) { return fnv1a('rc:' + String(code || '').trim()).slice(0, 16) + fnv1a('salt:' + String(code || '').trim()).slice(0, 16); }

  global.ClickerMath = {
    BIG_LIMIT: BIG_LIMIT, clampNum: clampNum, clampi: clampi, defaultState: defaultState, defaultSettings: defaultSettings,
    OFFLINE_BASE_RATE: OFFLINE_BASE_RATE, OFFLINE_MIN_IDLE_SEC: OFFLINE_MIN_IDLE_SEC, OFFLINE_DEFAULT_MULT: OFFLINE_DEFAULT_MULT,
    OFFLINE_DEFAULT_MAX_SEC: OFFLINE_DEFAULT_MAX_SEC, OFFLINE_MAX_MULT: OFFLINE_MAX_MULT, OFFLINE_MAX_MAX_SEC: OFFLINE_MAX_MAX_SEC,
    offlineConfig: offlineConfig, computeOfflineGain: computeOfflineGain, eventWindowActive: eventWindowActive,
    TUNING_DEFAULTS: TUNING_DEFAULTS, tuningOf: tuningOf, prestigeReqOf: prestigeReqOf, happyHourInfo: happyHourInfo,
    normalizeState: normalizeState, computeDerived: computeDerived, costOf: costOf, batchCost: batchCost, maxBuy: maxBuy,
    customItemPrice: customItemPrice, taskValue: taskValue, taskProgress: taskProgress, checkAchievements: checkAchievements,
    fnv1a: fnv1a, sha256Hex: sha256Hex, randomSalt: randomSalt, legacyResetCodeHash: legacyResetCodeHash,
    IMPORT_MAX_SRC: IMPORT_MAX_SRC, IMPORT_MAX_DECODED: IMPORT_MAX_DECODED, exportSave: exportSave, importSave: importSave, resetCodeHash: resetCodeHash, todayStr: todayStr
  };
  if (typeof module === 'object' && module.exports) module.exports = global.ClickerMath;
})(typeof window !== 'undefined' ? window : globalThis);
