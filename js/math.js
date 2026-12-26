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
    return { notation: 'short', lowPower: false, sound: 'thock', i18n: 'en', keybind: 'Space', particles: true, haptics: true };
  }

  function defaultState() {
    return {
      version: 1, score: 0, lifetimeScore: 0, totalManualClicks: 0,
      manualCPSBase: 1, autoCPSBase: 0, personalManualMult: 1, personalAutoMult: 1, personalGlobalMult: 1,
      peakManualCPS: 0, peakCPS: 0, best10sBurstCPS: 0,
      critChanceOverride: 0, critMultOverride: 0, comboPowerOverride: 0, comboDurationOverride: 0,
      feverTimeRemaining: 0, pendingOfflineScore: 0,
      stardust: 0, lifetimeStardust: 0, eventCurrency: 0, currentUniverse: 'home',
      playtimeSeconds: 0, dailyStreak: 0, lastLoginDate: '', prestiges: 0,
      owned: {}, customOwned: {}, epics: {}, stardustOwned: {},
      upgrades: { resonance: 0, hyperdrive: 0, tap: 0, lens: 0, forge: 0 },
      themes: { equipped: 'default', owned: { default: true } },
      tasks: {}, achievements: {}, splits: {}, runs: {}, giftTree: { cap: 10, gifts: {} },
      customPricing: {}, resetCodeHash: '', resetLockUntil: 0,
      settings: defaultSettings(),
      device: { ua: '', platform: 'web', touch: false },
      meta: { flags: '', clientBuild: '1.0.0' },
      pbScore: 0, lastActiveAt: 0, lastSavedAt: 0, updatedAt: 0, lastClickDelta: 0, ip: ''
    };
  }

  function todayStr(ts) {
    var d = new Date(ts || Date.now());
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
    s.upgrades = { resonance: clampi(up.resonance, 0, 20, 0), hyperdrive: clampi(up.hyperdrive, 0, 10, 0), tap: clampi(up.tap, 0, 30, 0), lens: clampi(up.lens, 0, 20, 0), forge: clampi(up.forge, 0, 20, 0) };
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
    s.resetCodeHash = typeof raw.resetCodeHash === 'string' ? raw.resetCodeHash.slice(0, 128) : '';
    s.resetLockUntil = clampNum(raw.resetLockUntil, 0, 1e15, 0);
    var st = isObj(raw.settings) ? raw.settings : {};
    s.settings = {
      notation: ['short', 'sci', 'full'].indexOf(st.notation) >= 0 ? st.notation : 'short',
      lowPower: st.lowPower === true || st.lowPower === 'true',
      sound: ['thock', 'click', 'retro', 'silent'].indexOf(st.sound) >= 0 ? st.sound : 'thock',
      i18n: st.i18n === 'ko' ? 'ko' : 'en',
      keybind: typeof st.keybind === 'string' && st.keybind.length <= 20 && st.keybind.length > 0 ? st.keybind : 'Space',
      particles: st.particles !== false,
      haptics: st.haptics !== false,
      consoled: false
    };
    delete s.settings.consoled; // not in schema
    var dv = isObj(raw.device) ? raw.device : {};
    s.device = { ua: String(dv.ua || '').slice(0, 200), platform: String(dv.platform || 'web').slice(0, 40), touch: dv.touch === true };
    var mt = isObj(raw.meta) ? raw.meta : {};
    s.meta = { flags: String(mt.flags || '').slice(0, 200), clientBuild: String(mt.clientBuild || '1.0.0').slice(0, 16) };
    return s;
  }

  /* ── Offline earnings (admin-editable: economy/offlineMult + economy/offlineMaxSec) ──
     Defaults reproduce the original behaviour: 50% of auto CPS, capped at 8 hours, min 30 s idle.
     offlineMult multiplies the 50% base rate (1 = 50%, 2 = 100%, 0 = disabled). */
  var OFFLINE_BASE_RATE = 0.5, OFFLINE_MIN_IDLE_SEC = 30, OFFLINE_DEFAULT_MULT = 1, OFFLINE_DEFAULT_MAX_SEC = 28800,
    OFFLINE_MAX_MULT = 100, OFFLINE_MAX_MAX_SEC = 2592000;
  function offlineConfig(econ) {
    var e = econ || {};
    var mult = (typeof e.offlineMult === 'number' && isFinite(e.offlineMult)) ? Math.min(OFFLINE_MAX_MULT, Math.max(0, e.offlineMult)) : OFFLINE_DEFAULT_MULT;
    var maxSec = (typeof e.offlineMaxSec === 'number' && isFinite(e.offlineMaxSec)) ? Math.min(OFFLINE_MAX_MAX_SEC, Math.max(0, Math.floor(e.offlineMaxSec))) : OFFLINE_DEFAULT_MAX_SEC;
    return { mult: mult, maxSec: maxSec, rate: OFFLINE_BASE_RATE * mult, baseRate: OFFLINE_BASE_RATE, enabled: mult > 0 && maxSec > 0 };
  }
  function computeOfflineGain(autoCPS, elapsedSec, econ) {
    var c = offlineConfig(econ);
    if (!c.enabled || !(autoCPS > 0) || !(elapsedSec > OFFLINE_MIN_IDLE_SEC)) return 0;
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

  /* ── Derived economy ────────────────────────────────────────────────────── */
  var DEF_ECON = { globalManualMult: 1, globalAutoMult: 1, globalStardustMult: 1, globalEventMult: 1, offlineMult: OFFLINE_DEFAULT_MULT, offlineMaxSec: OFFLINE_DEFAULT_MAX_SEC, multiplierExpiresAt: 0, feverUntil: 0, feverMult: 2, events: {}, themeBonus: {}, catalogOverrides: {}, tierLocks: {} };

  /**
   * computeDerived(state, ctx)
   * ctx = { economy, custom: [{def, count}] (owned custom definitions), now, feverActive }
   */
  function computeDerived(s, ctx) {
    ctx = ctx || {};
    var econ = Object.assign({}, DEF_ECON, ctx.economy || {});
    var now = ctx.now || Date.now();
    // Expiry 0 / absent = permanent until changed (admin UI: "empty = permanent until changed")
    var multActive = !econ.multiplierExpiresAt || econ.multiplierExpiresAt > now;
    var gMan = multActive ? econ.globalManualMult : 1;
    var gAuto = multActive ? econ.globalAutoMult : 1;
    var gStar = multActive ? econ.globalStardustMult : 1;
    var gEvent = multActive ? econ.globalEventMult : 1;
    var overrides = econ.catalogOverrides || {};

    // catalog items
    var rawAuto = 0, rawManual = 1, itemMult = 1, ownedCount = 0, autoByItem = {};
    global.CATALOG.forEach(function (it) {
      var n = (s.owned && s.owned[it.id]) || 0;
      if (!n) return;
      ownedCount += n;
      var cps = it.cps;
      var o = overrides[it.id];
      if (o && typeof o.cps === 'number') cps = o.cps;
      if (cps > 0) { rawAuto += cps * n; autoByItem[it.id] = cps * n; }
      if (it.manual > 0) rawManual += it.manual * n;
      if (it.mult > 0) itemMult *= Math.pow(it.mult, n);
    });
    // custom items (sale purchases + admin assignments)
    var cAutoFlat = 0, cManualFlat = 0, cAutoPct = 0, cManualPct = 0, customAutoBy = {};
    (ctx.custom || []).forEach(function (c) {
      var d = c.def; if (!d || !c.count) return;
      var cnt = c.count;
      cAutoFlat += (d.autoCpsFlat || 0) * cnt;
      cManualFlat += (d.manualCpsFlat || 0) * cnt;
      cAutoPct += (d.autoCpsPct || 0) * cnt;
      cManualPct += (d.manualCpsPct || 0) * cnt;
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
    var taskMult = 1 + taskBonus;

    var resonance = global.ClickerCatalog.resonanceMult(s.upgrades ? s.upgrades.resonance : 0);
    var hyperdrive = global.ClickerCatalog.hyperdriveMult(s.upgrades ? s.upgrades.hyperdrive : 0);
    var forge = global.ClickerCatalog.forgeMult(s.upgrades ? s.upgrades.forge : 0);
    var prestigeMult = 1 + 0.25 * ((s.prestiges || 0));

    var feverActive = ctx.feverActive === true || (econ.feverUntil && econ.feverUntil > now) || (s.feverTimeRemaining || 0) > 0;
    var feverMult = feverActive ? Math.max(1, econ.feverMult || 2) : 1;

    var common = itemMult * epicMult * themeMult * taskMult * prestigeMult;
    var autoCPS = autoCPSBase * common * resonance * gAuto * s.personalAutoMult * s.personalGlobalMult * feverMult;
    var manualCPS = manualCPSBase * common * resonance * gMan * s.personalManualMult * s.personalGlobalMult * feverMult;

    // stardust generators
    var genBase = 0;
    global.STARDUST_GENS.forEach(function (g) { genBase += g.rate * ((s.stardustOwned && s.stardustOwned[g.id]) || 0); });
    var forgeBonus = 1 + (s.upgrades && s.upgrades.forge ? 0.05 * s.upgrades.forge : 0);
    var stardustRate = genBase * hyperdrive * forgeBonus * gStar * (feverActive ? Math.min(feverMult, 2) : 1);
    var tapMult = Math.pow(2, (s.upgrades && s.upgrades.tap) || 0);
    var lensLvl = (s.upgrades && s.upgrades.lens) || 0;
    var stardustPerPress = tapMult * (1 + 0.01 * lensLvl * stardustRate);
    if (stardustPerPress < 1) stardustPerPress = 1;

    // speeds: manual CPS measured as effective points per second assuming 5 taps/s baseline? Keep raw values
    return {
      econ: econ, now: now, multActive: multActive, gMan: gMan, gAuto: gAuto, gStar: gStar, gEvent: gEvent,
      rawAuto: rawAuto, ownedCount: ownedCount, autoByItem: autoByItem, customAutoBy: customAutoBy,
      autoCPSBase: autoCPSBase, manualCPSBase: manualCPSBase, autoCPS: autoCPS, manualCPS: manualCPS,
      itemMult: itemMult, epicMult: epicMult, epicsCount: epicsCount, themeMult: themeMult, themeBonus: themeBonus,
      taskBonus: taskBonus, taskMult: taskMult, resonance: resonance, hyperdrive: hyperdrive, forge: forge,
      forgeBonus: forgeBonus, prestigeMult: prestigeMult, feverActive: feverActive, feverMult: feverMult,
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
      case 'totalClicks': return s.totalManualClicks || 0;
      case 'lifetime': return s.lifetimeScore || 0;
      case 'ownedCount': return d.ownedCount || 0;
      case 'epics': return d.epicsCount || 0;
      case 'stardustUnlocked': return (s.lifetimeScore || 0) >= global.STARDUST_UNLOCK ? 1 : 0;
      case 'lifetimeStardust': return s.lifetimeStardust || 0;
      case 'prestiges': return s.prestiges || 0;
      case 'streak': return s.dailyStreak || 0;
      case 'themeCount': return Object.keys(s.themes && s.themes.owned ? s.themes.owned : {}).length;
      case 'sessionClicks': return session && session.clicks || 0;
      case 'best10sBurst': return s.best10sBurstCPS || 0;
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
  function importSave(text) {
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return { ok: false, error: 'Not valid JSON.' }; }
    var payload, obj;
    if (parsed && parsed.fmt === 'CLICKER1' && typeof parsed.data === 'string') {
      if (parsed.checksum !== fnv1a(parsed.data)) return { ok: false, error: 'Checksum mismatch — the export is corrupted.' };
      try { payload = b64dec(parsed.data); obj = JSON.parse(payload); } catch (e2) { return { ok: false, error: 'Corrupted save payload.' }; }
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
  function resetCodeHash(code) { return fnv1a('rc:' + String(code || '').trim()).slice(0, 16) + fnv1a('salt:' + String(code || '').trim()).slice(0, 16); }

  global.ClickerMath = {
    BIG_LIMIT: BIG_LIMIT, clampNum: clampNum, clampi: clampi, defaultState: defaultState, defaultSettings: defaultSettings,
    OFFLINE_BASE_RATE: OFFLINE_BASE_RATE, OFFLINE_MIN_IDLE_SEC: OFFLINE_MIN_IDLE_SEC, OFFLINE_DEFAULT_MULT: OFFLINE_DEFAULT_MULT,
    OFFLINE_DEFAULT_MAX_SEC: OFFLINE_DEFAULT_MAX_SEC, OFFLINE_MAX_MULT: OFFLINE_MAX_MULT, OFFLINE_MAX_MAX_SEC: OFFLINE_MAX_MAX_SEC,
    offlineConfig: offlineConfig, computeOfflineGain: computeOfflineGain, eventWindowActive: eventWindowActive,
    normalizeState: normalizeState, computeDerived: computeDerived, costOf: costOf, batchCost: batchCost, maxBuy: maxBuy,
    customItemPrice: customItemPrice, taskValue: taskValue, taskProgress: taskProgress, checkAchievements: checkAchievements,
    fnv1a: fnv1a, exportSave: exportSave, importSave: importSave, resetCodeHash: resetCodeHash, todayStr: todayStr
  };
  if (typeof module === 'object' && module.exports) module.exports = global.ClickerMath;
})(typeof window !== 'undefined' ? window : globalThis);
