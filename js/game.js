/* ============================================================================
   Clicker_Game — js/game.js
   Spacebar Clicker game client: clicking, economy, 17 eras, epics, Stardust
   Universe (second realm + prestige), admin-made Special/Custom items space,
   tasks, themes, achievements, speedrun, leaderboard, gifts, Data page and
   the periodic RTDB activity sync driven by settings/saveIntervalSec.
   ========================================================================== */
(function () {
  'use strict';
  var Big = window.Big, M = window.ClickerMath, S = window.ClickerStore, C = window.ClickerCatalog;
  var B = Big.B, fmt = Big.fmt, toN = Big.toNumber;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nowMs() { return Date.now() + (G.serverOffset || 0); }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function safeCopy(text) {
    // #492 safe clipboard fallback for older HTTP / WebView contexts
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text); return true; } } catch (e) {}
    try {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.focus(); ta.select(); var ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e2) { return false; }
  }
  function weekKey(ts) {
    var d = new Date(ts || nowMs()); var day = (d.getUTCDay() + 6) % 7; // Monday = 0
    d.setUTCDate(d.getUTCDate() - day); var th = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var week = Math.ceil(((d - th) / 86400000 + 1) / 7);
    return d.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
  }
  function markDirty() { G.dirty = true; G.lastDirtyAt = nowMs(); }

  /* ── G: session state ─────────────────────────────────────────────────── */
  var G = {
    user: null, profile: null, role: 'user', guest: false,
    state: null, derived: null, econ: {}, settings: {},
    customDefs: {}, customIndex: {}, assigned: {}, userItems: {}, customTasks: {}, leaderboard: {}, moderation: null, directive: null,
    customThemes: {}, customAch: {}, funFacts: [], changelogLive: {}, polls: {}, myVotes: {}, inbox: {}, friends: {}, tournaments: {}, hallOfFame: {}, monthlyArchive: {}, redeems: [], appeals: {}, surveys: {},
    unsub: [], saveInterval: 60, syncTimer: null, tickTimer: null, boardPollTimer: null, boardPollSec: 0,
    session: { clicks: 0, startAt: Date.now(), clickTimes: [], sessionScore: 0, splits: {}, lastRunLogAt: 0, clickBuckets: {}, themeSwaps: 0, highestEra: 0, weekLifeStart: 0, goldenTaken: 0 },
    combo: { count: 0, lastAt: 0, critTimes: [] },
    event: { golden: null, boss: null, candy: {}, lastGoldenAt: 0, lastCandyAt: 0, lastBossAt: 0, nextGoldenDelay: 45000, meteorAt: 0, bossRushAt: 0 },
    feverUntil: 0, prestigeDone: false,
    buyAmt: 1, activeEra: 'stone', filterAffordable: false, filterHideMax: false, modal: null, modalTab: null, tabs: { tasks: 'regular', themes: 'owned', board: 'alltime' },
    localKey: 'clicker_save_v1', backupSlot: null, lastWriteJson: '', isSyncing: false, syncBlocked: false, maintenance: false, freezeClicking: false, freezeLeaderboards: false, notice: '', restarting: false,
    ip: '', history: [], particleTimer: null, audioCtx: null, dirtyShop: true, editing: false, localOnly: false, booted: false, lastSavedOkAt: 0, lastSaveError: '',
    authLang: 'en', signupLang: '', signupMode: false, accountLang: '', pendingSignup: null, lastSyncText: '',
    // v1.1 additions
    serverOffset: 0, dirty: false, lastDirtyAt: 0, pulseId: '', bossRewardId: '', storm: null, lastAutoBuy: 0, lastBossHitAt: 0,
    lastBoardAt: 0, retryAt: 0, retryDelay: 0, offline: false, lastRank: 0, tipIndex: 0, zen: false, cleanMode: false,
    boardError: '', boardDeniedToastAt: 0,
    critic: { lastChainAt: 0 }, held: null, introGuide: -1, muteCheckAt: 0, welcomeShownMsg: '', lastMilestoneIdx: 0,
    lastCpsModalAt: 0, cpsTest: null, fxPool: [], favThemes: {}, previewSoundEl: null, lastSyncReason: '', lastHudFaviconAt: 0, lastTickVisibleAt: 0
  };

  /* ── i18n ─────────────────────────────────────────────────────────────── */
  function lang() { return (G.state && G.state.settings && G.state.settings.i18n) || G.authLang || 'en'; }
  function t(k) { var d = window.I18N[lang()] || window.I18N.en; return d[k] !== undefined ? d[k] : (window.I18N.en[k] !== undefined ? window.I18N.en[k] : k); }
  function L(o) { if (!o) return ''; var l = lang(); return o[l] !== undefined ? o[l] : (o.en !== undefined ? o.en : o); }
  function tr(en, ko) { return lang() === 'ko' ? ko : en; }
  function setAuthLang(l) {
    G.authLang = (l === 'ko') ? 'ko' : 'en';
    try { localStorage.setItem('clicker_lang_v1', G.authLang); } catch (e) {}
    applyI18n();
  }
  /* Firebase Auth sign-up password policy (Console: Notify mode, lowercase + number + special, 8–4096, uppercase NOT required) */
  function pwPolicy(pw) {
    pw = String(pw || '');
    return { len: pw.length >= 8 && pw.length <= 4096, lower: /[a-z]/.test(pw), num: /[0-9]/.test(pw), special: /[^A-Za-z0-9\s]/.test(pw) };
  }
  function pwOk(pw) { var r = pwPolicy(pw); return r.len && r.lower && r.num && r.special; }
  function updatePwChecklist() {
    var box = $('pwChecklist'); if (!box) return;
    var inp = $('authPassword'); var r = pwPolicy(inp ? inp.value : '');
    ['len', 'lower', 'num', 'special'].forEach(function (k) {
      var row = box.querySelector('[data-pw-rule="' + k + '"]'); if (!row) return;
      row.classList.toggle('ok', !!r[k]); row.classList.toggle('bad', !r[k] && !!(inp && inp.value.length > 0));
      var mark = row.querySelector('.pwMark'); if (mark) mark.textContent = r[k] ? '✓' : '○';
    });
  }
  function syncAuthModeTexts() {
    var nameEl = $('authName'), pwc = $('pwChecklist'), langSel = $('authLang');
    if (nameEl) nameEl.classList.toggle('hidden', !G.signupMode);
    if (pwc) pwc.classList.toggle('hidden', !G.signupMode);
    if (langSel) { langSel.classList.toggle('hidden', !G.signupMode); langSel.value = G.signupMode ? ((G.signupLang || G.authLang) === 'ko' ? 'ko' : 'en') : (G.authLang === 'ko' ? 'ko' : 'en'); }
    var sub = $('authSubmit'); if (sub) sub.innerHTML = '<span>' + esc(t(G.signupMode ? 'signUp' : 'signIn')) + '</span>';
    var sw = $('authSwitchText'); if (sw) sw.textContent = t(G.signupMode ? 'authSwitchSignUp' : 'authSwitchSignIn');
    var tg = $('btnToggleSignup'); if (tg) tg.textContent = t(G.signupMode ? 'btnToggleSignIn' : 'btnToggleSignUp');
    var pw = $('authPassword'); if (pw) pw.setAttribute('placeholder', t(G.signupMode ? 'pwPlaceholder' : 'password'));
    updatePwChecklist();
  }
  function applyI18n() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-placeholder]'), function (el) { el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder'))); });
    $('btnLang').textContent = lang() === 'ko' ? 'English' : '한국어';
    document.documentElement.lang = lang();
    syncAuthModeTexts();
    if (G.booted) labelUiModeButton();
    var st = $('syncStatus'); if (st && !G.lastSyncText) st.textContent = t('notSynced');
  }

  /* ── toast / fx ────────────────────────────────────────────────────────── */
  var _lastToastKey = '', _lastToastAt = 0;
  function toast(msg, kind, ms, actionLabel, actionFn) {
    var root = $('toastRoot'); if (!root) return;
    // collapse duplicate spam (e.g. slow-mode warning) — #283 toast stack auto-collapse
    var key = String(msg); var tnow = Date.now();
    if (key === _lastToastKey && tnow - _lastToastAt < 400) return;
    _lastToastKey = key; _lastToastAt = tnow;
    while (root.children.length >= 4) { root.removeChild(root.firstChild); } // keep max 4 visible
    var el = document.createElement('div'); el.className = 'toast' + (kind ? ' ' + kind : '');
    var span = document.createElement('span'); span.textContent = msg; el.appendChild(span);
    if (actionLabel && typeof actionFn === 'function') {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'toastAction'; b.textContent = actionLabel;
      b.addEventListener('click', function () { try { actionFn(); } catch (e) {} if (el.parentNode) el.parentNode.removeChild(el); });
      el.appendChild(b);
    }
    root.appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 350); }, ms || 2600);
  }
  function ariaAnnounce(msg) { try { var el = $('ariaLive'); if (el) { el.textContent = ''; setTimeout(function () { el.textContent = msg; }, 30); } } catch (e) {} }
  function burst(emoji, n) {
    var root = $('fxBurst'); if (!root) return; root.classList.remove('hidden'); root.innerHTML = '';
    n = n || 14;
    for (var i = 0; i < n; i++) {
      var s = document.createElement('span'); s.textContent = emoji;
      var a = (Math.PI * 2 * i) / n, d = 110 + Math.random() * 160;
      s.style.setProperty('--dx', Math.cos(a) * d + 'px'); s.style.setProperty('--dy', Math.sin(a) * d + 'px');
      s.style.animationDelay = (Math.random() * 0.12) + 's'; root.appendChild(s);
    }
    setTimeout(function () { root.classList.add('hidden'); root.innerHTML = ''; }, 1250);
  }

  /* ── sound (sound packs #350, volumes #483, mute #484, polyphony cap #263, combo pitch #351, fanfare #352) ── */
  var _voices = 0;
  function packOf(id) { var list = window.SOUND_PACKS || []; for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return list[0]; }
  function soundAllowed() {
    if (!G.state) return false; var st = G.state.settings;
    if (st.sound === 'silent') return false;
    if (st.muteUntil && st.muteUntil > nowMs()) return false;
    return true;
  }
  function ensureAudio() {
    try {
      if (!G.audioCtx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; G.audioCtx = new AC(); }
      if (G.audioCtx.state === 'suspended') { try { G.audioCtx.resume(); } catch (e0) {} }
      return G.audioCtx;
    } catch (e) { return null; }
  }
  function tone(freq, dur, wave, vol, when) {
    var ctx = ensureAudio(); if (!ctx) return;
    if (_voices >= 6) return; // polyphony cap — no clipping at 15+ CPS
    _voices++;
    try {
      var o = ctx.createOscillator(), g = ctx.createGain(); o.connect(g); g.connect(ctx.destination);
      o.type = wave || 'triangle';
      var t0 = ctx.currentTime + (when || 0);
      o.frequency.setValueAtTime(freq, t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.6), t0 + dur);
      g.gain.setValueAtTime(Math.max(0.0001, vol || 0.03), t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.start(t0); o.stop(t0 + dur + 0.02);
      setTimeout(function () { _voices = Math.max(0, _voices - 1); }, (dur + 0.05) * 1000);
    } catch (e) { _voices = Math.max(0, _voices - 1); }
  }
  function beep(kind) {
    if (!G.state) return; if (!soundAllowed()) return;
    var st = G.state.settings; var pk = packOf(st.sound);
    if (pk.wave === 'none') return;
    var vol = kind === 'buy' ? st.volUi : (kind === 'crit' ? st.volClick : (kind === 'claim' ? st.volUi : st.volClick));
    if (kind === 'fanfare') {
      // epic / milestone chord fanfare (#352)
      var notes = [523.25, 659.25, 783.99, 1046.5];
      for (var i = 0; i < notes.length; i++) tone(notes[i], 0.35, 'triangle', (st.volFanfare || 0.8) * 0.05, i * 0.08);
      return;
    }
    var f = pk.freq, dur = pk.dur, wave = pk.wave;
    // combo pitch ramp (#351): up to +40% pitch as combo climbs
    var heat = G.combo && G.combo.count ? Math.min(1, G.combo.count / 50) : 0;
    f = f * (1 + 0.4 * heat);
    f = f * (0.95 + Math.random() * 0.1); // slight pitch randomization (anti-clip)
    if (kind === 'buy') { f *= 1.25; dur = Math.max(dur, 0.08); }
    else if (kind === 'crit') { f *= 1.7; dur = Math.max(dur, 0.07); }
    else if (kind === 'claim') { f *= 1.35; dur = Math.max(dur, 0.12); }
    tone(f, dur, wave, Math.max(0.005, vol * 0.045));
  }
  function previewPack(id) {
    if (!G.state) return; var prev = G.state.settings.sound; G.state.settings.sound = id; G.state.settings.muteUntil = 0;
    beep('claim'); G.state.settings.sound = prev;
  }
  function haptic(kind) {
    try {
      if (!G.state || !G.state.settings.haptics || !navigator.vibrate) return;
      if (kind === 'crit') navigator.vibrate([12, 20, 12]);
      else if (kind === 'epic') navigator.vibrate([20, 30, 20, 30, 40]);
      else navigator.vibrate(typeof kind === 'number' ? kind : 8);
    } catch (e) {}
  }

  /* ── persistence (localStorage) ────────────────────────────────────────── */
  function localKey() { return G.localKey + '_' + (G.user ? G.user.uid : 'guest'); }
  var _lastLocalWrite = 0;
  function saveLocal(force) {
    if (!G.state) return;
    var tnow = nowMs();
    if (!force && tnow - _lastLocalWrite < 800) return; // debounce ultra-fast tapping (#247)
    _lastLocalWrite = tnow;
    try { localStorage.setItem(localKey(), JSON.stringify({ state: G.state, backup: G.backupSlot, at: tnow })); } catch (e) {}
  }
  function loadLocal() {
    try {
      var raw = localStorage.getItem(localKey()); if (!raw) return null;
      var o = JSON.parse(raw);
      if (o && o.state && typeof o.state === 'object') { G.backupSlot = o.backup || null; G.localAt = o.at || 0; return o.state; }
      throw new Error('bad shape');
    } catch (e) {
      // #275 graceful corrupt-localStorage boundary: keep the raw text for download and tell the player
      try { var rawBad = localStorage.getItem(localKey()); if (rawBad) { G.corruptLocal = rawBad; } } catch (e0) {}
      return null;
    }
  }
  var LOCAL_GUEST_KEY = 'clicker_save_v1_guest';

  /* ── custom themes (#163): merge RTDB customThemes into the built-in catalog maps ── */
  var BUILTIN_THEMES = (window.THEMES || []).slice();
  function registerCustomThemes(defs) {
    var list = BUILTIN_THEMES.slice();
    Object.keys(defs || {}).forEach(function (id) {
      var d = defs[id]; if (!d || d.deleted === true || !d.id) return;
      var th = { id: d.id, icon: d.icon || '✨', en: d.name, ko: d.name, source: d.unlockMode === 'admin' ? 'admin' : 'shop',
        cost: d.cost || 0, currency: d.currency || 'score', bonus: d.bonus || 0, particle: d.particle || 'none', group: 'custom', custom: true,
        vars: { bg1: d.bg1, bg2: d.bg2, panel: d.panel, accent: d.accent, accent2: d.accent2, text: d.text, bar: d.bar, bar2: d.bar2 } };
      list.push(th);
    });
    window.THEMES = list;
    var map = {}; list.forEach(function (t) { map[t.id] = t; });
    window.THEMES_MAP = map;
  }

  /* ── derived context ───────────────────────────────────────────────────── */
  function customListFromState() {
    var out = [];
    // purchased sale custom items
    Object.keys(G.state.customOwned || {}).forEach(function (id) {
      var def = G.customDefs[id];
      if (def && def.deleted !== true && (def.mode === 'sale' || def.mode === 'assigned')) out.push({ def: def, count: G.state.customOwned[id], via: 'sale' });
    });
    // admin-assigned custom items
    Object.keys(G.assigned || {}).forEach(function (id) {
      var a = G.assigned[id]; if (!a || a.deleted === true || a.count < 1) return;
      var def = G.customDefs[id]; if (!def || def.deleted === true) return;
      var existing = out.filter(function (x) { return x.def.id === id; })[0];
      if (existing) existing.count += a.count; else out.push({ def: def, count: a.count, via: 'assigned' });
    });
    return out;
  }
  function recompute() {
    if (!G.state) return;
    G.derived = M.computeDerived(G.state, {
      economy: G.econ || {}, custom: customListFromState(), customTasks: G.customTasks || {},
      now: nowMs(), feverActive: G.feverUntil > nowMs() || (G.state.feverTimeRemaining || 0) > 0
    });
    G.state.manualCPSBase = G.derived.manualCPSBase; G.state.autoCPSBase = G.derived.autoCPSBase;
  }
  function overrides() { return (G.moderation && G.moderation.overrides) || {}; }
  function offlineExtraArgs() {
    var o = overrides(), d = G.derived, tn = (d && d.tuning) || M.TUNING_DEFAULTS;
    return { userMult: o.offlineMult, userMaxSec: o.offlineMaxSec, minIdleSec: tn.offlineMinIdleSec, bonus: d ? d.customOfflineBonus : 0 };
  }
  function offlineConfigForUser() { return M.offlineConfig(G.econ, offlineExtraArgs()); }
  function userSaveInterval() {
    var o = overrides();
    if (typeof o.saveIntervalSec === 'number' && o.saveIntervalSec >= 0) return Math.max(10, Math.min(3600, o.saveIntervalSec));
    return (G.settings && G.settings.saveIntervalSec) || 60;
  }
  function clickRateCap() {
    var o = overrides();
    var slow = (G.moderation && typeof G.moderation.slowModeCps === 'number' && G.moderation.slowModeCps > 0) ? G.moderation.slowModeCps : 0;
    var over = (typeof o.maxClicksPerSec === 'number' && o.maxClicksPerSec >= 0) ? o.maxClicksPerSec : 0;
    var caps = [];
    if (slow) caps.push(slow); if (over) caps.push(over);
    return caps.length ? Math.min.apply(null, caps) : 1000;
  }
  function challengeActive() { return !!(G.state && G.state.challenge && G.state.challenge.id && window.CHALLENGE_MAP && window.CHALLENGE_MAP[G.state.challenge.id]); }
  function challengeDef() { return challengeActive() ? window.CHALLENGE_MAP[G.state.challenge.id] : null; }

  /* ── permissions / status gate ─────────────────────────────────────────── */
  function isAdmin() { return G.role === 'admin'; }
  function approved() { return isAdmin() || (G.profile && G.profile.status === 'approved'); }
  function banned() { return !!(G.moderation && G.moderation.banned === true); }
  function timedOut() { return !!(G.moderation && G.moderation.timeoutUntil && G.moderation.timeoutUntil > nowMs()); }
  function restriction(key) { return !!(G.moderation && G.moderation.restrictions && G.moderation.restrictions[key] === true); }
  function clickingBlocked() {
    if (banned()) return 'banned';
    if (!isAdmin() && G.maintenance) return 'maintenance';
    if (!isAdmin() && G.freezeClicking) return 'frozen';
    if (restriction('spectator')) return 'spectator';
    return '';
  }

  /* ── theme ─────────────────────────────────────────────────────────────── */
  function applyTheme() {
    var id = (G.state && G.state.themes && G.state.themes.equipped) || 'default';
    var th = window.THEMES_MAP[id];
    if (!th) { th = window.THEMES_MAP['default']; id = th.id; }
    // #267 gracefully fall back when the equipped theme was revoked or hidden by an admin
    if (G.state && G.state.themes && id !== 'default' && th.source !== 'default' && !isAdmin()) {
      var ownedTh = !!(G.state.themes.owned && G.state.themes.owned[id]);
      if (!ownedTh && th.source !== 'task') {
        if (!G._themeFallbackAt || nowMs() - G._themeFallbackAt > 15000) {
          G._themeFallbackAt = nowMs();
          toast(tr('⚠️ Your equipped theme is no longer available — switched back to the default room.', '⚠️ 장착한 테마를 더 이상 사용할 수 없어 기본 방으로 되돌렸습니다.'), 'warn', 3600);
        }
        G.state.themes.equipped = 'default'; id = 'default'; th = window.THEMES_MAP['default'];
      }
    }
    var root = document.documentElement;
    Object.keys(th.vars).forEach(function (k) { root.style.setProperty('--' + k, th.vars[k]); });
    document.body.setAttribute('data-theme', id);
    document.body.classList.toggle('uni-stardust', !!G.state && G.state.currentUniverse === 'stardust');
    // v1.1 appearance settings
    var st = (G.state && G.state.settings) || {};
    var hue = st.accentHue || 0;
    if (hue) root.style.filter = 'hue-rotate(' + hue + 'deg)'; else root.style.filter = '';
    var scale = st.fontScale || 100; root.style.fontSize = (scale === 100 ? '' : (16 * scale / 100) + 'px');
    document.body.classList.toggle('handed-left', st.handedness === 'left');
    document.body.classList.toggle('skin-' + (st.skin || 'classic'), true);
    ['skin-neon', 'skin-gold', 'skin-pixel', 'skin-glass', 'skin-rainbow', 'skin-classic'].forEach(function (c) { document.body.classList.toggle(c, c === 'skin-' + (st.skin || 'classic')); });
    document.body.classList.toggle('sb-compact', st.spacebarSize === 'compact');
    document.body.classList.toggle('sb-giant', st.spacebarSize === 'giant');
    document.body.classList.toggle('shop-compact', st.shopCompact === true);
    // dynamic background evolution by highest era (#329)
    var stage = 0;
    window.ERAS.forEach(function (e) { if (G.state && G.state.lifetimeScore >= e.unlockAt && window.ERA_STAGE_STYLE && window.ERA_STAGE_STYLE[e.id] !== undefined) stage = Math.max(stage, window.ERA_STAGE_STYLE[e.id]); });
    document.body.setAttribute('data-stage', String(stage));
    // #463 theme-color matches the active theme
    try { var mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute('content', th.vars.bg1 || '#101020'); } catch (e) {}
    startParticles(th);
  }
  function startParticles(th) {
    if (G.particleTimer) { clearInterval(G.particleTimer); G.particleTimer = null; }
    if (!G.state || !G.state.settings.particles || G.state.settings.lowPower || th.particle === 'none') return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce && !G.state.settings.reduceMotion) return; // #455 respects prefers-reduced-motion unless explicitly overridden
    var glyphs = { stars: ['✦', '·', '✧'], snow: ['❄', '·'], leaves: ['🍃', '·'], bats: ['🦇', '·'], bubbles: ['·', '○'], matrix: ['0', '1', '7', '·'], rain: ['💧', '·', '|'] }[th.particle] || ['·'];
    G.particleTimer = setInterval(function () {
      if (!G.state || G.state.settings.lowPower || document.hidden) return; // #261 pause canvas particles when hidden
      var layer = $('popupLayer'); if (!layer || layer.children.length > 34) return;
      var p = document.createElement('span'); p.className = 'popup'; p.style.pointerEvents = 'none';
      p.style.left = (Math.random() * 96 + 2) + '%'; p.style.top = (70 + Math.random() * 30) + '%';
      p.style.fontSize = (11 + Math.random() * 10) + 'px'; p.style.opacity = '0.5'; p.style.color = 'var(--accent)';
      p.textContent = glyphs[Math.floor(Math.random() * glyphs.length)];
      p.style.animationDuration = (3 + Math.random() * 3) + 's';
      layer.appendChild(p); setTimeout(function () { if (p.parentNode) p.parentNode.removeChild(p); }, 6000);
    }, 900);
  }

  /* ══════════════════════════════════════════════════════════════════════
     AUTH / SESSION
     ══════════════════════════════════════════════════════════════════════ */
  function showView(name) {
    ['authView', 'statusView', 'gameView'].forEach(function (id) { $(id).classList.toggle('hidden', id !== name); });
    var bo = $('bootOverlay'); if (bo) bo.classList.add('hidden');
  }
  function authMsg(msg, ok) { var el = $('authMsg'); el.textContent = msg || ''; el.classList.toggle('hidden', !msg); el.classList.toggle('ok', !!ok); }

  /* ══════════════════════════════════════════════════════════════════════
     UI MODE — Desktop / Mobile-optimized layout (css/mobile.css)
     Saved in localStorage 'clicker_ui_mode' = 'auto' | 'mobile' | 'desktop'.
     auto → mobile on narrow screens (≤ 768px), desktop otherwise.
     ══════════════════════════════════════════════════════════════════════ */
  var UI_MODE_KEY = 'clicker_ui_mode', UI_MODE_MQ = '(max-width: 768px)';
  function storedUiMode() {
    try { var v = localStorage.getItem(UI_MODE_KEY); return (v === 'mobile' || v === 'desktop' || v === 'auto') ? v : 'auto'; } catch (e) { return 'auto'; }
  }
  function isNarrowViewport() {
    try { return !!(window.matchMedia && window.matchMedia(UI_MODE_MQ).matches); } catch (e) { return (window.innerWidth || 0) <= 768; }
  }
  function uiModePref() { return G.uiMode || storedUiMode(); }
  function effectiveUiMode(mode) {
    mode = mode || uiModePref();
    if (mode === 'mobile' || mode === 'desktop') return mode;
    return isNarrowViewport() ? 'mobile' : 'desktop';
  }
  function labelUiModeButton() {
    var btn = $('btnUiMode'); if (!btn) return;
    var eff = effectiveUiMode();
    btn.textContent = eff === 'mobile' ? '🖥️' : '📱';
    btn.title = eff === 'mobile' ? tr('Switch to Desktop mode', '데스크톱 모드로 전환') : tr('Switch to Mobile mode', '모바일 모드로 전환');
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('data-ui-mode', eff);
    btn.setAttribute('aria-pressed', eff === 'mobile' ? 'true' : 'false');
  }
  function applyUiMode(mode, silent) {
    if (mode !== 'mobile' && mode !== 'desktop' && mode !== 'auto') mode = 'auto';
    G.uiMode = mode;
    try { localStorage.setItem(UI_MODE_KEY, mode); } catch (e) { }
    var eff = effectiveUiMode(mode);
    G.uiModeEff = eff;
    document.body.classList.toggle('ui-mobile', eff === 'mobile');
    document.body.classList.toggle('ui-desktop', eff === 'desktop');
    document.body.setAttribute('data-ui-mode', eff);
    document.body.setAttribute('data-ui-pref', mode);
    labelUiModeButton();
    var sel = $('selUiMode'); if (sel) sel.value = mode;
    if (!silent) toast(eff === 'mobile' ? '📱 ' + tr('Mobile mode', '모바일 모드') : '🖥️ ' + tr('Desktop mode', '데스크톱 모드'));
    if (eff !== 'mobile') syncMobNavActive();
    return eff;
  }
  function toggleUiMode() { return applyUiMode(effectiveUiMode() === 'mobile' ? 'desktop' : 'mobile'); }
  function setMobTab(id) {
    var nav = $('mobileNav'); if (!nav) return;
    Array.prototype.forEach.call(nav.querySelectorAll('button'), function (b) {
      var on = b.id === id; b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  function syncMobNavActive() {
    if (!G.state || G.modal) return;
    var gv = $('gameView'); if (!gv || gv.classList.contains('hidden')) return;
    var vh = window.innerHeight || 0, tab = 'mobPlay';
    var sd = $('stardustSection'), sh = $('shopSection');
    if (sd && !sd.classList.contains('hidden')) { try { if (sd.getBoundingClientRect().top < vh * 0.5) tab = 'mobStardust'; } catch (e0) { } }
    if (tab === 'mobPlay' && sh) { try { if (sh.getBoundingClientRect().top < vh * 0.45) tab = 'mobShop'; } catch (e1) { } }
    setMobTab(tab);
  }

  function boot() {
    if (G.booted) return; G.booted = true;
    applyUiMode(storedUiMode(), true);
    try {
      var uiMq = window.matchMedia && window.matchMedia(UI_MODE_MQ);
      if (uiMq) {
        var uiMqHandler = function () { if ((G.uiMode || 'auto') === 'auto') applyUiMode('auto', true); };
        if (uiMq.addEventListener) uiMq.addEventListener('change', uiMqHandler); else if (uiMq.addListener) uiMq.addListener(uiMqHandler);
      }
    } catch (eUi) { }
    try { var al = localStorage.getItem('clicker_lang_v1'); if (al === 'ko' || al === 'en') G.authLang = al; } catch (e) {}
    // #456 respect prefers-color-scheme for first-time visitors
    try { if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) document.body.classList.add('prefers-dark'); } catch (e0) {}
    // #455 reduced-motion preference (overridable in Settings)
    try { if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) document.body.classList.add('reduced-motion'); } catch (e1) {}
    // #276 startup 6s timeout + retry
    setTimeout(function () {
      var bo = $('bootOverlay');
      if (bo && !bo.classList.contains('hidden')) {
        var msg = $('bootMsg'), rb = $('bootRetry');
        if (msg) msg.textContent = tr('Still connecting… check your network and try again.', '연결 중입니다… 네트워크를 확인한 뒤 다시 시도해 주세요.');
        if (rb) rb.classList.remove('hidden');
      }
    }, 6000);
    var ok = S.init();
    bindUI();
    applyI18n();
    if (!ok) {
      showView('authView'); authMsg(tr('Firebase is not configured/reachable. You can play offline — progress will not sync.', 'Firebase에 연결할 수 없습니다. 오프라인으로 플레이할 수 있으며 진행 상황은 동기화되지 않습니다.'));
      $('authLocalOnly').classList.remove('hidden');
      renderAuthLocalOnly();
      return;
    }
    // #96 guest view link from the admin panel: ?guest=1 skips auth
    var qs = ''; try { qs = String(location.search || ''); } catch (e2) { }
    if (qs.indexOf('guest=1') >= 0) { startGuest(); return; }
    S.onAuth(onAuthChange);
  }

  function renderAuthLocalOnly() {
    var btn = $('btnPlayLocal');
    if (btn) btn.onclick = function () { startGuest(); };
    $('authForm').classList.add('hidden');
  }

  function onAuthChange(user) {
    if (!user) {
      G.user = null; detachSession();
      G.signupMode = false;
      showView('authView'); $('userChip').classList.add('hidden'); $('btnSignOut').classList.add('hidden'); $('btnAdmin').classList.add('hidden');
      applyI18n();
      return;
    }
    attachSession(user);
  }

  function detachSession() {
    G.unsub.forEach(function (u) { try { u(); } catch (e) {} }); G.unsub = [];
    if (G.syncTimer) { clearInterval(G.syncTimer); G.syncTimer = null; }
    if (G.tickTimer) { clearInterval(G.tickTimer); G.tickTimer = null; }
  }

  function attachSession(user) {
    detachSession();
    G.user = user; G.guest = false; G.localKey = 'clicker_save_v1';
    $('btnSignOut').classList.remove('hidden');
    (async function () {
      try {
        var uid = user.uid;
        // 1) role (roles/{uid} is Console-only; absence means normal user)
        var role = await S.get('roles/' + uid).catch(function () { return null; });
        G.role = role === 'admin' ? 'admin' : (role === 'subadmin' ? 'subadmin' : 'user');
        // 2) settings & economy (needed for signup auto-approve + interval)
        await fetchSettingsOnce();
        // 3) profile — create on first sign-in (admin self-approve)
        var prof = await S.get('users/' + uid).catch(function () { return null; });
        if (!prof) prof = await createProfile(user);
        G.profile = prof;
        G.accountLang = (prof && (prof.lang === 'ko' || prof.lang === 'en')) ? prof.lang : '';
        // 4) moderation (own record readable)
        G.moderation = await S.get('userModeration/' + uid).catch(function () { return null; });
        // 5) UI chip
        renderUserChip();
        // 6) gate
        if (G.role !== 'admin') {
          if (banned()) { showStatus('🚫', tr('Banned', '차단됨'), (G.moderation && G.moderation.banMessage) ? G.moderation.banMessage : (t('bannedMsg') + (G.moderation.banReason ? ' (' + G.moderation.banReason + ')' : ''))); return; }
          if (G.profile.status === 'pending') { showStatus('⏳', t('statusWaiting'), t('pendingMsg')); return; }
          if (G.profile.status === 'rejected') { showStatus('⛔', t('statusRejected'), t('rejectedMsg')); return; }
          // #215 optional email verification gate
          if (G.settings && G.settings.requireEmailVerified === true && user.emailVerified !== true) {
            showStatus('✉️', tr('Verify your email', '이메일 인증이 필요합니다'), tr('Your account requires a verified email address. Press “Check again” after verifying.', '이메일 인증이 완료되어야 합니다. 인증 후 “다시 확인”을 눌러 주세요.'));
            var chk = $('btnStatusCheck');
            if (chk) { chk.textContent = tr('Send verification email', '인증 메일 보내기'); chk.onclick = function () { try { user.sendEmailVerification(); toast(tr('Verification email sent.', '인증 메일을 보냈습니다.'), 'ok'); } catch (e0) { toast(tr('Could not send the email.', '메일을 보내지 못했습니다.'), 'err'); } }; }
            return;
          }
        }
        showView('gameView');
        await startGameSession(user);
        attachRealtime(user);
      } catch (e) {
        console.error(e);
        showView('authView'); authMsg(tr('Could not load your account: ', '계정을 불러오지 못했습니다: ') + (e && e.message ? e.message : e));
      }
    })();
  }

  async function fetchSettingsOnce() {
    var st = await S.get('settings').catch(function () { return null; });
    G.settings = st || { saveIntervalSec: 60 };
    var ec = await S.get('economy').catch(function () { return null; });
    G.econ = ec || {};
    applySettingsFlags();
  }
  function maintenanceActive(s) {
    if (s.maintenanceMode === true || s.lockdownMode === true) return true;
    var tnow = nowMs();
    if (s.maintStartAt && s.maintEndAt && tnow >= s.maintStartAt && tnow < s.maintEndAt) return true; // #10 scheduled window
    return false;
  }
  function applySettingsFlags() {
    var s = G.settings || {};
    G.maintenance = maintenanceActive(s);
    G.freezeClicking = s.freezeClicking === true || s.lockdownMode === true;
    G.freezeLeaderboards = s.freezeLeaderboards === true || s.lockdownMode === true;
    G.notice = (s.noticeBannerEnabled === true) ? (lang() === 'ko' && s.noticeBannerKo ? s.noticeBannerKo : (s.noticeBanner || '')) : '';
    renderBanners();
  }
  function renderBanners() {
    var s = G.settings || {};
    var nb = $('noticeBanner'); nb.textContent = G.notice || ''; nb.classList.toggle('hidden', !G.notice);
    var mb = $('maintBanner');
    var maintTxt = lang() === 'ko' && s.maintMessageKo ? s.maintMessageKo : (s.maintenanceMessage || '');
    var windowLeft = (s.maintStartAt && s.maintEndAt && nowMs() >= s.maintStartAt && nowMs() < s.maintEndAt) ? (s.maintEndAt - nowMs()) : 0;
    mb.textContent = G.maintenance ? ('🛠️ ' + t('maintenanceMsg') + (maintTxt ? ' — ' + maintTxt : '') + (windowLeft > 0 ? ' · ' + Big.fmtClock(windowLeft) : '')) : '';
    mb.classList.toggle('hidden', !G.maintenance);
    var tb = $('timeoutBanner');
    var to = timedOut() ? (G.moderation.timeoutUntil - nowMs()) : 0;
    tb.textContent = to > 0 ? ('⏱️ ' + tr('You are timed out for ', '타임아웃 남은 시간: ') + Big.fmtClock(to) + (G.moderation.timeoutReason ? ' — ' + G.moderation.timeoutReason : '')) : '';
    tb.classList.toggle('hidden', to <= 0);
    var sb = $('spectatorBanner');
    var specReason = (G.moderation && G.moderation.spectatorReason) ? (' — ' + G.moderation.spectatorReason) : '';
    sb.textContent = restriction('spectator') ? (tr('👀 Spectator mode — your clicks are disabled by an admin.', '👀 관전 모드 — 관리자가 클릭을 비활성화했습니다.') + specReason) : '';
    sb.classList.toggle('hidden', !restriction('spectator'));
    // #126 Happy Hour banner
    var hb = $('happyBanner');
    if (hb) {
      var hh = M.happyHourInfo(G.econ, nowMs());
      hb.textContent = hh.active ? ('🎉 ' + tr('HAPPY HOUR — all CPS ×' + hh.mult + ' right now!', '해피 아워 — 지금 모든 CPS ×' + hh.mult + '!')) : '';
      hb.classList.toggle('hidden', !hh.active);
    }
    // #127 next event countdown banner
    var eb = $('eventBanner');
    if (eb) {
      var ne = G.econ && G.econ.nextEvent;
      if (ne && ne.enabled === true && ne.at > nowMs()) {
        var title = lang() === 'ko' && ne.titleKo ? ne.titleKo : (ne.titleEn || tr('Next event', '다음 이벤트'));
        eb.textContent = '⏰ ' + title + ' — ' + Big.fmtDuration(ne.at - nowMs());
        eb.classList.remove('hidden');
      } else eb.classList.add('hidden');
    }
    // #381 co-op goal progress banner
    var cb = $('coopBanner');
    if (cb) {
      var cg = G.econ && G.econ.coopGoal;
      if (cg && cg.active === true && cg.id) {
        var prog = coopProgress(cg);
        var ctitle = lang() === 'ko' && cg.titleKo ? cg.titleKo : (cg.titleEn || 'Co-op Goal');
        cb.innerHTML = '<span>🤝 ' + esc(ctitle) + ' — ' + esc(f(prog.current)) + ' / ' + esc(f(cg.target)) + ' (' + (prog.ratio * 100).toFixed(1) + '%)</span><div class="coopTrack"><div style="width:' + (prog.ratio * 100).toFixed(1) + '%"></div></div>' +
          (prog.reached && G.state && G.state.coopClaim !== cg.id ? ' <button type="button" class="btn small btn-gold" id="btnCoopClaim">' + tr('Claim reward', '보상 받기') + '</button>' : (G.state && G.state.coopClaim === cg.id ? ' <span class="pill">✓ ' + tr('claimed', '수령됨') + '</span>' : ''));
        cb.classList.remove('hidden');
      } else cb.classList.add('hidden');
    }
    // #493 explicit "saved locally only" warning
    var lw = $('localWarning');
    if (lw) {
      var warn = '';
      if (G.guest) warn = tr('⚠️ Guest mode — progress is saved on this device only and does not sync to the cloud.', '⚠️ 게스트 모드 — 진행 상황이 이 기기에만 저장되며 클라우드에 동기화되지 않습니다.');
      else if (G.syncBlocked || (G.lastSaveError && G.lastSaveError.indexOf('PERMISSION_DENIED') >= 0)) warn = tr('⚠️ Saved locally only — the cloud write is currently blocked. Check the Data page.', '⚠️ 로컬에만 저장됨 — 클라우드 쓰기가 차단되었습니다. 데이터 페이지를 확인하세요.');
      else if (G.offline) warn = tr('📴 Offline — progress is saved locally and will sync automatically when you reconnect.', '📴 오프라인 — 로컬에 저장되며 연결되면 자동으로 동기화됩니다.');
      lw.textContent = warn; lw.classList.toggle('hidden', !warn);
    }
  }
  function coopProgress(cg) {
    // public aggregate from the leaderboard (hidden / DQ / flagged entries excluded)
    var cur = 0;
    Object.keys(G.leaderboard || {}).forEach(function (uid) {
      var e = G.leaderboard[uid]; if (!e || e.hidden === true || e.dq === true || e.flagged === true) return;
      cur += Number(e.lifetimeScore || e.score || 0) || 0;
    });
    if (cur > 1e300) cur = 1e300;
    return { current: cur, ratio: Math.max(0, Math.min(1, cg.target > 0 ? cur / cg.target : 0)), reached: cur >= cg.target };
  }

  function showStatus(icon, title, msg) {
    showView('statusView');
    $('statusIcon').textContent = icon; $('statusTitle').textContent = title; $('statusMsg').textContent = msg || '';
  }

  async function createProfile(user) {
    var uid = user.uid;
    var domRule = String((G.settings && G.settings.autoApproveDomain) || '').toLowerCase();
    var emailLc = String(user.email || '').toLowerCase();
    var auto = (G.settings && G.settings.autoApproveSignup === true); // rules can only auto-approve via the boolean switch (autoApproveDomain is a display hint)
    var adminSelf = G.role === 'admin';
    var st = (adminSelf || auto) ? 'approved' : 'pending';
    var now = nowMs();
    var pend = G.pendingSignup || {};
    var dn = (pend.displayName || '').slice(0, 30) || (user.email || 'player').split('@')[0].slice(0, 30) || 'player';
    var prof = { email: user.email || '', displayName: dn, status: st, createdAt: now, updatedAt: now };
    var pl = (pend.lang === 'ko' || pend.lang === 'en') ? pend.lang : (G.authLang === 'ko' ? 'ko' : 'en');
    prof.lang = pl;
    if (st === 'approved') { prof.approvedAt = now; prof.approvedBy = uid; prof.selfApproved = true; }
    var updates = {};
    updates['users/' + uid] = prof;
    var key = String(user.email || '').toLowerCase().replace(/\./g, ',');
    if (key) updates['emailIndex/' + key] = { uid: uid, email: user.email || '', createdAt: now };
    // #411 capture ?ref=UID from the invite link (write-once referral log; the new user is allowed to write it)
    try {
      var ref = '';
      try { ref = new URLSearchParams(location.search).get('ref') || ''; } catch (eR) { ref = ''; }
      if (/^[A-Za-z0-9_-]{4,64}$/.test(ref) && ref !== uid) updates['referrals/' + ref + '/' + uid] = { uid: uid, at: now };
    } catch (eRef) {}
    try { await S.update(updates); } catch (e) { console.warn('profile create failed', e); }
    G.pendingSignup = null;
    await S.logAccess(uid, user.email || '', G.role, 'signup', 'account created (' + st + ')', G.ip || '', deviceStr());
    return prof;
  }

  function deviceStr() { return (navigator.platform || 'web') + ' · ' + (window.innerWidth + 'x' + window.innerHeight); }
  function deviceObj() {
    return { ua: String(navigator.userAgent || '').slice(0, 200), platform: String(navigator.platform || 'web').slice(0, 40), touch: ('ontouchstart' in window) || navigator.maxTouchPoints > 0 };
  }
  function renderUserChip() {
    var chip = $('userChip'); if (!G.user) return;
    var name = (G.profile && G.profile.displayName) || (G.user.email || '').split('@')[0];
    var badge = (G.profile && G.profile.badge) ? '<span class="userBadge">' + esc(String(G.profile.badge).slice(0, 24)) + '</span>' : '';
    chip.innerHTML = esc(name) + badge + '<span class="roleTag">' + esc(G.role === 'admin' ? 'ADMIN' : (G.role === 'subadmin' ? 'SUBADMIN' : 'PLAYER')) + '</span>';
    chip.classList.remove('hidden');
    $('btnAdmin').classList.toggle('hidden', G.role !== 'admin');
    var fab = $('btnAdminFab'); if (fab) fab.classList.toggle('hidden', G.role !== 'admin');
    // #40 admin-assigned custom spacebar skin override (applies locally, not saved to the player save)
    var skinOverride = G.profile && G.profile.skin;
    if (skinOverride && ['classic', 'neon', 'gold', 'pixel', 'glass', 'rainbow'].indexOf(skinOverride) >= 0 && G.state) {
      G.state.settings.skin = skinOverride;
    }
  }

  /* ── guest/offline play ────────────────────────────────────────────────── */
  function startGuest() {
    G.user = null; G.guest = true; G.role = 'user'; G.profile = { displayName: 'Guest', status: 'approved' };
    G.localKey = 'clicker_save_v1_guest';
    var raw = loadLocal();
    G.state = M.normalizeState(raw || M.defaultState());
    if (!raw) G.state.settings.i18n = (G.authLang === 'ko') ? 'ko' : 'en';
    showView('gameView');
    $('userChip').textContent = tr('Guest (offline)', '게스트 (오프라인)'); $('userChip').classList.remove('hidden');
    $('btnSignOut').classList.add('hidden');
    recompute(); applyTheme(); renderAll(); startLoop();
    renderBanners();
    setSyncStatus(tr('Offline guest — progress stays on this device', '오프라인 게스트 — 진행 상황은 이 기기에만 저장됩니다'), '');
  }

  /* ══════════════════════════════════════════════════════════════════════
     GAME SESSION START
     ══════════════════════════════════════════════════════════════════════ */
  async function startGameSession(user) {
    var uid = user.uid;
    // IP for activity tracking (best-effort; failure → '')
    try { var r = await fetch('https://api.ipify.org?format=json'); var j = await r.json(); G.ip = String(j.ip || '').slice(0, 64); } catch (e) { G.ip = ''; }
    // load server save + local save
    var server = await S.get('saves/' + uid).catch(function () { return null; });
    var local = loadLocal(); var localAt = G.localAt || 0;
    var serverN = server ? M.normalizeState(server) : null;
    var localN = local ? M.normalizeState(local) : null;
    var chosen;
    if (serverN && localN) {
      // newer server state (e.g. an Admin edit bumps updatedAt) wins; otherwise the local copy wins when it was saved after the last server sync (keeps progress that has not synced yet)
      if (serverN.updatedAt > localN.updatedAt) chosen = serverN;
      else if (localN.updatedAt > serverN.updatedAt) chosen = localN;
      else chosen = (localAt >= (serverN.lastSavedAt || 0)) ? localN : serverN;
    }
    else chosen = serverN || localN || M.defaultState();
    G.state = chosen;
    G.state.device = deviceObj(); G.state.ip = G.ip || '';
    // language: account preference (users/{uid}/lang, admin-changeable) wins; else signup choice; else freshest local copy
    if (G.accountLang === 'ko' || G.accountLang === 'en') G.state.settings.i18n = G.accountLang;
    else if (G.signupLang === 'ko' || G.signupLang === 'en') G.state.settings.i18n = G.signupLang;
    else if (localN && localN.settings && (localN.settings.i18n === 'ko' || localN.settings.i18n === 'en')) G.state.settings.i18n = localN.settings.i18n;
    if (G.signupLang) G.signupLang = '';
    // #146 starter pack for brand-new accounts (no server save and no local save yet)
    var isBrandNew = !serverN && !localN;
    if (isBrandNew && G.settings) {
      var ss = Number(G.settings.starterScore) || 0;
      if (ss > 0) { G.state.score += ss; G.state.lifetimeScore += ss; G.state.pbScore = Math.max(G.state.pbScore || 0, ss); }
      var stheme = String(G.settings.starterTheme || '');
      if (stheme && window.THEMES_MAP && window.THEMES_MAP[stheme] && window.THEMES_MAP[stheme].source !== 'default') { G.state.themes.owned[stheme] = true; G.state.themes.equipped = stheme; }
    }
    // #416/#324 daily streak with admin timezone + streak freeze (protects one missed day per 7 days)
    var tz = (G.settings && G.settings.streakTimezone === 'kst') ? 'kst' : 'utc';
    var today = M.todayStr(nowMs(), tz);
    var yest = M.todayStr(nowMs() - 86400000, tz);
    var dayBefore = M.todayStr(nowMs() - 2 * 86400000, tz);
    if (G.state.lastLoginDate !== today) {
      if (G.state.lastLoginDate === yest) G.state.dailyStreak = (G.state.dailyStreak + 1);
      else if (G.state.lastLoginDate === dayBefore && G.state.dailyStreak > 0 && (!G.state.streakFreezeUsedAt || nowMs() - G.state.streakFreezeUsedAt > 7 * 86400000)) {
        G.state.streakFreezeUsedAt = nowMs(); G.state.dailyStreak = G.state.dailyStreak + 1;
        G._freezeUsedToast = true;
      } else G.state.dailyStreak = 1;
      G.state.lastLoginDate = today;
    }
    // #417 weekly quest baseline
    var wk = weekKey(nowMs());
    if (G.state.weekKey !== wk) { G.state.weekKey = wk; G.state.weekClicks0 = G.state.totalManualClicks || 0; G.state.weekPlay0 = G.state.playtimeSeconds || 0; G.state.weekRank0 = 0; G.state.weekLife0 = G.state.lifetimeScore || 0; }
    G.session.weekLifeStart = G.state.weekLife0 || 0;
    applyLowPower(G.settings && G.settings.lowPowerDefault === true && !G.state.settings.lowPower ? true : G.state.settings.lowPower, true);
    recompute();
    // offline earnings — live admin config + per-user overrides + tuning (#41, #142, #297, #335)
    var offlineGain = 0, offlineExtra = 0;
    var overrides = (G.moderation && G.moderation.overrides) || {};
    var offlineCfg = offlineConfigForUser();
    if (G.state.lastSavedAt > 0 && G.derived.autoCPS > 0) {
      var idleSec = Math.max(0, (nowMs() - G.state.lastSavedAt) / 1000);
      offlineGain = M.computeOfflineGain(G.derived.autoCPS, idleSec, G.econ, offlineExtraArgs());
      // #418 comeback bonus: after 7+ days away, +50% of the offline gain on top
      if (idleSec >= 7 * 86400 && offlineGain > 0) offlineExtra = offlineGain * 0.5;
    }
    if (offlineExtra > 0) { G.state.score += offlineExtra; G.state.lifetimeScore += offlineExtra; G.state.earned = G.state.earned || {}; G.state.earned.gift = (G.state.earned.gift || 0) + offlineExtra; G.state.pbScore = Math.max(G.state.pbScore || 0, G.state.lifetimeScore); }
    if (offlineGain > 0) {
      G.state.pendingOfflineScore = (G.state.pendingOfflineScore || 0) + offlineGain;
      G.state.earned = G.state.earned || {}; G.state.earned.offline = (G.state.earned.offline || 0) + offlineGain;
    }
    G.state.earned = G.state.earned || { manual: 0, auto: 0, offline: 0, gift: 0, task: 0, event: 0 };
    G.state.meta.clientBuild = '1.1.0';
    G.dirty = isBrandNew; G.lastRank = 0; G._coopClicks = 0;
    if (G._freezeUsedToast) { toast(tr('🧊 Streak Freeze used — your daily streak is safe!', '🧊 연속 출석 보호권을 사용했습니다!'), 'ok', 3200); G._freezeUsedToast = false; }
    // prefetch custom item data (index → sale/assigned keys; userCustomItems → assigned)
    G.assigned = await S.get('userCustomItems/' + uid).catch(function () { return {}; }) || {};
    await loadCustomItems();
    applyTheme(); renderAll(); startLoop();
    await S.logAccess(uid, user.email || '', G.role, 'login', 'signed in', G.ip, deviceStr());
    scheduleSync(userSaveInterval());
    updateSyncHint();
    // offline welcome modal — shows the live rate (50% × offlineMult) and cap (offlineMaxSec)
    if (G.state.pendingOfflineScore > 0) {
      var amt = G.state.pendingOfflineScore;
      G.state.score += amt; G.state.lifetimeScore += amt; G.state.pendingOfflineScore = 0;
      G.session.sessionScore += amt;
      G.state.updatedAt = nowMs(); // local change: the welcome-back credit must win over the pre-login server snapshot the saves listener delivers
      var ratePct = Math.round(offlineCfg.rate * 1000) / 10;
      var capTxt = fmtOfflineCap(offlineCfg.maxSec);
      openModal('welcome', tr('👋 Welcome back!', '👋 다시 오신 것을 환영합니다!'), '<div class="kv"><p>' + tr('Your helpers kept working while you were away.', '자리를 비운 동안 도우미들이 계속 일하고 있었습니다.') + '</p>' +
        '<p>' + tr('Offline earnings: ', '오프라인 수익: ') + '<b id="offlineAmt">' + fmt(amt, notation()) + '</b> ' +
        '<span id="offlineCfg">' + tr('points (base 50% × offline ×' + offlineCfg.mult + ' = ' + ratePct + '% rate, capped at ' + capTxt + ').', '점 (기본 50% × 오프라인 ×' + offlineCfg.mult + ' = ' + ratePct + '% 속도, 최대 ' + capTxt + ').') + '</span></p>' +
        '<button class="btn btn-primary btn-block" data-close="1">' + t('claim') + '</button></div>');
      recompute();
    }
    // one-shot directives already waiting
    checkDirectives();
    // v1.1 boot bits
    renderTaskChip(); renderGoalChip(); renderChallengeBar(); renderMeters(); updateSkillBar(); checkCalendarReady();
    if (G._freezeComms) G._freezeComms = false;
    if (isBrandNew && !G.state.settings.guideDone) startGuide();
    updateFaviconProgress();
  }

  function attachRealtime(user) {
    var uid = user.uid;
    G.listenersAt = nowMs();
    // #181 clock-skew protection: listen to .info/serverTimeOffset (wrapped — the local mock rejects .info paths)
    try {
      // The local mock (scripts/mock_firebase.js) rejects '.'-segments in paths, so only the real SDK listens.
      if (typeof window.__mockGet === 'function') { G.serverOffset = 0; }
      else {
        var _offRef = S.ref ? S.ref('.info/serverTimeOffset') : null;
        if (_offRef && _offRef.on) { _offRef.on('value', function (snap) { var v = Number(snap && snap.val && snap.val()); G.serverOffset = isFinite(v) ? v : 0; }, function () { G.serverOffset = 0; }); }
      }
    } catch (eOff) { G.serverOffset = 0; }
    G.unsub.push(S.onValue('settings', function (v) {
      var prev = G.settings && G.settings.saveIntervalSec;
      G.settings = v || G.settings;
      applySettingsFlags();
      if (G.settings && G.settings.saveIntervalSec && G.settings.saveIntervalSec !== prev) {
        scheduleSync(G.settings.saveIntervalSec);
        toast('⏱️ ' + tr('Admin set the RTDB save interval to ' + G.saveInterval + ' s', '관리자가 RTDB 저장 주기를 ' + G.saveInterval + '초로 설정했습니다'), '', 3200);
        if (G.modal === 'data') renderDataModal();
      }
      updateSyncHint();
      syncBoardSource();
    }, function () {}));
    G.unsub.push(S.onValue('economy', function (v) { G.econ = v || {}; recompute(); applyTheme(); renderBanners(); refreshDynamic(); }, function () {}));
    G.unsub.push(S.onValue('userModeration/' + uid, function (v) {
      G.moderation = v || null; renderBanners();
      if (banned()) { showStatus('🚫', tr('Banned', '차단됨'), t('bannedMsg') + (G.moderation && G.moderation.banReason ? ' (' + G.moderation.banReason + ')' : '')); }
      // #39 per-user welcome message from an admin (shown once per message text, remembered locally)
      var wm = G.moderation && G.moderation.welcomeMessage;
      if (wm && G.state && G.state.lastLoginDate) {
        var wkey = 'clicker_welcome_v1_' + uid;
        var seen = '';
        try { seen = localStorage.getItem(wkey) || ''; } catch (e0) { }
        if (seen !== wm) {
          try { localStorage.setItem(wkey, wm); } catch (e1) { }
          openModal('welcomeMsg', '👋 ' + tr('Welcome!', '환영합니다!'), '<div class="kv"><p>' + esc(wm) + '</p><button class="btn btn-primary btn-block" data-close="1">' + t('ok') + '</button></div>');
        }
      }
    }, function () {}));
    // live profile listener — an Admin language change (users/{uid}/lang) switches the live UI immediately
    G.unsub.push(S.onValue('users/' + uid, function (v) {
      if (!v) return;
      var prevName = G.profile && G.profile.displayName;
      var prevStatus = G.profile && G.profile.status;
      var prevTags = G.profile && G.profile.tags ? JSON.stringify(G.profile.tags) : '';
      G.profile = v;
      if (v.displayName !== prevName) renderUserChip();
      // live admin tag change (e.g. Bulk Ops add/remove tag) — keep the board group filter in sync
      if ((v.tags ? JSON.stringify(v.tags) : '') !== prevTags && G.modal === 'board') renderModalBody();
      // live approval status change by an admin: pending/rejected instantly hits the gate screen
      if (G.role !== 'admin' && prevStatus && v.status !== prevStatus) {
        if (v.status === 'pending') { showStatus('⏳', t('statusWaiting'), t('pendingMsg')); return; }
        if (v.status === 'rejected') { showStatus('⛔', t('statusRejected'), t('rejectedMsg')); return; }
        if (v.status === 'approved') { location.reload(); return; }
      }
      if ((v.lang === 'ko' || v.lang === 'en') && v.lang !== lang()) {
        G.state.settings.i18n = v.lang; G.accountLang = v.lang; G.authLang = v.lang;
        try { localStorage.setItem('clicker_lang_v1', v.lang); } catch (e0) {}
        saveLocal(); applyI18n(); renderAll(); if (G.modal) renderModalBody();
        toast(tr('🌐 Language changed by admin: English', '🌐 관리자가 언어를 변경했습니다: 한국어'), '', 3000);
      }
    }, function () {}));
    G.unsub.push(S.onValue('saves/' + uid, function (v) {
      if (!v) return; // missing/denied
      var incoming = M.normalizeState(v);
      // adopt live admin edits (server newer) without clobbering our own just-written save
      var localJson = JSON.stringify(stripTransient(G.state));
      if (JSON.stringify(stripTransient(incoming)) === localJson) return;
      if (incoming.updatedAt > G.state.updatedAt || Math.abs(incoming.updatedAt - G.state.updatedAt) <= 5 && incoming.score !== G.state.score) {
        // #243 newer server state (e.g. an Admin edit) wins over our local copy — tell the player.
        // Live edits arriving after boot always toast; a big gap right at initial load (another device's save) stays silent.
        var liveEdit = (incoming.updatedAt <= G.state.updatedAt + 1500) || !G.listenersAt || (nowMs() - G.listenersAt > 1500);
        adoptServerSave(v, !liveEdit);
      } else if (incoming.settings && (incoming.settings.i18n === 'ko' || incoming.settings.i18n === 'en') && incoming.settings.i18n !== G.state.settings.i18n) {
        // admin changed only the save's language leaf → apply it live (unless it conflicts with the account preference users/{uid}/lang)
        if (!G.accountLang || incoming.settings.i18n === G.accountLang) {
          G.state.settings.i18n = incoming.settings.i18n;
          applyI18n(); renderAll(); if (G.modal) renderModalBody();
        }
      }
    }, function () {}));
    G.unsub.push(S.onValue('customItemIndex', async function (index) {
      G.customIndex = index || {};
      await loadCustomItems();
      renderCustom(); if (G.modal) refreshModalDynamic();
    }, function () { G.customIndex = {}; }));
    G.unsub.push(S.onValue('userCustomItems/' + uid, async function (v) {
      G.assigned = v || {};
      await loadCustomItems(); renderCustom(); recompute(); refreshDynamic();
    }, function () {}));
    G.unsub.push(S.onValue('userItems/' + uid, function (v) { G.userItems = v || {}; }, function () {}));
    G.unsub.push(S.onValue('customTasks', function (v) { G.customTasks = v || {}; recompute(); updateBadges(); if (G.modal === 'tasks') renderModalBody(); }, function () {}));
    G.unsub.push(S.onValue('userDirectives/' + uid, function (v) { G.directive = v; checkDirectives(); }, function () {}));
    // ── v1.1 live community data ─────────────────────────────────────────────
    function onList(path, apply) { G.unsub.push(S.onValue(path, function (v) { apply(v || {}); }, function () { apply({}); })); }
    var refreshLive = function () { if (G.modal === 'more' || G.modal === 'board' || G.modal === 'changelog' || G.modal === 'polls' || G.modal === 'synergy' || G.modal === 'collection' || G.modal === 'hotkeys') refreshModalDynamic(); updateBadges(); };
    onList('customThemes', function (v) { G.customThemes = v; registerCustomThemes(v); applyTheme(); refreshLive(); });
    onList('customAchievements', function (v) { G.customAch = v; refreshLive(); });
    onList('funFacts', function (v) { G.funFacts = Object.keys(v).filter(function (k) { return v[k] && v[k].deleted !== true; }).map(function (k) { return v[k]; }); });
    onList('changelog', function (v) { G.changelogLive = v; updateBadges(); });
    onList('polls', function (v) { G.polls = v; });
    onList('pollVotes/' + uid, function (v) { G.myVotes = v; });
    onList('inbox/' + uid, function (v) {
      var prevInbox = G.inbox || {};
      if (G._inboxInit) {
        Object.keys(v || {}).forEach(function (k) {
          var m = v[k];
          if (m && m.deleted !== true && m.read !== true && !prevInbox[k]) toast('📬 ' + tr('New message from admin: ', '관리자 새 메시지: ') + (m.title || ''), '', 3200);
        });
      }
      G._inboxInit = true;
      G.inbox = v; updateBadges(); if (G.modal === 'inbox') renderModalBody();
    });
    onList('friends/' + uid, function (v) { G.friends = v; });
    onList('tournaments', function (v) { G.tournaments = v; });
    onList('hallOfFame', function (v) { G.hallOfFame = v; });
    onList('monthlyArchive', function (v) { G.monthlyArchive = v; });
    onList('appeals/' + uid, function (v) { G.appeals = v; });
    onList('surveys/' + uid, function (v) { G.surveys = v; });
    onList('redeemClaims/' + uid, function (v) { G.redeems = Object.keys(v || {}).filter(function (k) { return v[k] && v[k].deleted !== true; }); });
    syncBoardSource();
  }

  /* #94 leaderboard polling toggle — live listener (0) or periodic S.get (sec > 0) */
  function syncBoardSource() {
    var wantPoll = Number(G.settings && G.settings.leaderboardPollingSec) || 0;
    if (G.boardPollSec === wantPoll && (G.unsubBoard || G.boardPollTimer)) return;
    G.boardPollSec = wantPoll;
    if (G.unsubBoard) { try { G.unsubBoard(); } catch (e) { } G.unsubBoard = null; }
    if (G.boardPollTimer) { clearInterval(G.boardPollTimer); G.boardPollTimer = null; }
    var applyBoard = function (v) { G.leaderboard = v || {}; if (G.modal === 'board') renderModalBody(); renderBanners(); };
    if (wantPoll > 0) {
      var pull = function () { S.get('leaderboard').then(applyBoard).catch(function () { }); };
      pull(); G.boardPollTimer = setInterval(pull, Math.max(5, wantPoll) * 1000);
    } else {
      G.unsubBoard = S.onValue('leaderboard', applyBoard, function () { });
    }
  }

  function stripTransient(s) { var c = JSON.parse(JSON.stringify(s)); delete c.lastActiveAt; delete c.lastSavedAt; delete c.updatedAt; return c; }
  function fmtOfflineCap(sec) {
    if (sec >= 3600) { var h = Math.round(sec / 360) / 10; return h + ' h'; }
    if (sec >= 60) { var m = Math.round(sec / 6) / 10; return m + ' min'; }
    return sec + ' s';
  }
  /** Adopt a newer server save (e.g. an Admin edit) — keeps the account language authoritative and the device info local. */
  function adoptServerSave(v, silent) {
    var incoming = M.normalizeState(v);
    var beforeLang = lang();
    var keepIp = G.state.ip; G.state = incoming; G.state.ip = keepIp || incoming.ip; G.state.device = deviceObj();
    if (G.accountLang === 'ko' || G.accountLang === 'en') G.state.settings.i18n = G.accountLang;
    recompute(); refreshDynamic(); applyTheme();
    if (lang() !== beforeLang) { applyI18n(); renderAll(); }
    if (G.modal === 'data') renderDataModal();
    if (!silent) {
      toast(tr('☁️ A newer cloud save was found (e.g. an admin edit) — synced from the cloud.', '☁️ 더 최신 클라우드 저장을 발견했습니다 (예: 관리자 수정) — 클라우드에서 동기화했습니다.'), '', 3200);
      G.dirty = false;
    }
    return incoming;
  }

  async function loadCustomItems() {
    // Admin edits/deletes bump customItemIndex.at → always re-fetch whatever the index or my grants reference.
    // Draft items and assigned items not granted to me are rule-denied; for those (and index.deleted) mark hidden.
    var keys = {};
    Object.keys(G.customIndex || {}).forEach(function (k) {
      var e = G.customIndex[k]; if (!e) return;
      if (e.deleted === true) { G.customDefs[k] = { id: k, deleted: true }; return; }
      // assigned items are only readable when granted to me (userCustomItems/{uid}) — skip others
      if (e.mode === 'assigned' && !(G.assigned && G.assigned[k] && G.assigned[k].deleted !== true)) {
        G.customDefs[k] = { id: k, deleted: true };
        return;
      }
      keys[k] = true;
    });
    Object.keys(G.assigned || {}).forEach(function (k) { var a = G.assigned[k]; if (a && a.deleted !== true) keys[k] = true; });
    var ids = Object.keys(keys);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (!/^[A-Za-z0-9_-]{2,40}$/.test(id)) continue;
      try {
        var d = await S.get('customItems/' + id);
        if (d) G.customDefs[id] = d; else G.customDefs[id] = { id: id, deleted: true };
      } catch (e) {
        // rule-denied means draft or ungranted assigned item → invisible, skip silently
        if (e && e.code !== 'PERMISSION_DENIED') console.warn('custom item load failed', id, e);
      }
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
     GAME LOOP
     ══════════════════════════════════════════════════════════════════════ */
  function applyLowPower(on, silent) {
    if (G.state) G.state.settings.lowPower = !!on;
    document.body.classList.toggle('low-power', !!on);
    if (!silent) toast(on ? tr('🔋 Low-power mode ON (fewer animations)', '🔋 저전력 모드 켜짐 (애니메이션 최소화)') : tr('⚡ Low-power mode OFF', '⚡ 저전력 모드 꺼짐'));
    if (G.tickTimer) { clearInterval(G.tickTimer); G.tickTimer = null; }
    if (G.booted && G.state) G.tickTimer = setInterval(tick, on ? 250 : 100);
  }

  function startLoop() {
    if (G.tickTimer) clearInterval(G.tickTimer);
    G.tickTimer = setInterval(tick, G.state.settings.lowPower ? 250 : 100);
    G.lastTick = nowMs();
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.body.classList.toggle('reduced-motion', !!reduce);
    if (G.state.settings.i18n === 'ko') $('btnLang').textContent = 'English';
    applyI18n();
  }

  var _lastHud = 0, _lastLocal = 0, _lastHistory = 0, _lastRankCheck = 0, _lastUiSlow = 0, _lastSkillHud = 0;
  function tick() {
    if (!G.state) return;
    var now = nowMs();
    var dtMs = clamp(now - (G.lastTick || now), 0, 2000); G.lastTick = now;
    var dt = dtMs / 1000;
    var blocked = clickingBlocked();
    var d = G.derived || (recompute(), G.derived);
    if (G.state.feverTimeRemaining > 0) { G.state.feverTimeRemaining = Math.max(0, G.state.feverTimeRemaining - dt); if (G.state.feverTimeRemaining === 0) { recompute(); } }
    if (blocked === '' || blocked === 'spectator') {
      var gain = d.autoCPS * dt;
      if (gain > 0) {
        G.state.score = Math.min(1e300, G.state.score + gain); G.state.lifetimeScore = Math.min(1e300, G.state.lifetimeScore + gain);
        G.session.sessionScore += gain;
        G.state.earned.auto = (G.state.earned.auto || 0) + gain;
        if (G.state.lifetimeScore > (G.state.pbScore || 0)) G.state.pbScore = G.state.lifetimeScore;
        markDirty();
      }
      if (G.state.lifetimeScore >= window.STARDUST_UNLOCK) {
        var sg = d.stardustRate * dt;
        if (sg > 0) { G.state.stardust = Math.min(1e300, G.state.stardust + sg); G.state.lifetimeStardust = Math.min(1e300, G.state.lifetimeStardust + sg); }
      }
    }
    // #254 playtime only while the tab is visible (hidden time is not playtime)
    if (!document.hidden) G.state.playtimeSeconds += dt;
    // combo decay (tunable — #143)
    var decayMs = (d.tuning && d.tuning.comboDecayMs) || 1500;
    if (now - G.combo.lastAt > decayMs && G.combo.count > 0) { G.combo.count = 0; updateCombo(); }
    // state-level skill expiry
    var sk = G.state.skills || (G.state.skills = { odUntil: 0, odCd: 0, suUntil: 0, suCd: 0, wpCd: 0 });
    if ((sk.odUntil && now > sk.odUntil) || (sk.suUntil && now > sk.suUntil)) { sk.odUntil = 0; sk.suUntil = 0; recompute(); }
    checkSplits(); checkAchievements(); checkMilestones(now); checkCustomAchievements(now); checkCalendarReady();
    if (!blocked) spawnEvents(now);
    if (G.event.golden && now > G.event.golden.until) removeGolden();
    if (G.event.boss && (now > G.event.boss.until || G.event.boss.hp <= 0)) endBoss();
    handleGlobalPulse(now);
    handleGlobalBoss(now);
    tickStorm(now);
    // #313 auto-buyer (Stardust upgrade)
    if (G.state.upgrades && G.state.upgrades.autobuy && blocked === '' && !challengeActive() && now - G.lastAutoBuy > 2500) { G.lastAutoBuy = now; autoBuyTick(); }
    // #320 pet companion passive XP (visible playtime only)
    if (!document.hidden && now - (G._lastPetXp || 0) > 1000) { G._lastPetXp = now; addPetXp(0.2); }
    // #331 local Boss Rush every 60 min of visible playtime
    if (blocked === '' && !G.event.boss && !(G.settings && G.settings.disableLiveDrops === true) && !challengeActive() &&
        G.state.playtimeSeconds - (G.session.bossRushAt || 0) > 3600 && G.state.lifetimeScore > 100000) {
      G.session.bossRushAt = G.state.playtimeSeconds;
      var rushHp = Math.max(25, Math.floor(Math.min(1e14, (d.autoCPS * 35 + d.manualCPS * 45))));
      G.event.boss = { hp: rushHp, maxHp: rushHp, until: now + 45000, local: true, name: tr('Boss Rush', '보스 러시'), emoji: '👹' };
      $('bossBar').classList.remove('hidden'); toast('👹 ' + tr('Boss Rush! Click fast to defeat it.', '보스 러시! 빠르게 클릭해 처치하세요.'), 'warn', 3200);
    }
    // #315 challenge run timeout + completion
    if (challengeActive()) {
      var ch = challengeDef();
      if (ch.timeLimitSec && (now - G.state.challenge.startedAt) > ch.timeLimitSec * 1000) {
        toast(tr('⌛ Challenge failed — time is up. You can try again!', '⌛ 챌린지 실패 — 시간이 끝났습니다. 다시 도전할 수 있어요!'), 'warn', 3400);
        G.state.challenge = { id: '', startedAt: 0 }; renderChallengeBar();
      } else checkChallengeProgress();
    }
    // #242 sync retry with exponential backoff
    if (G.retryAt && now >= G.retryAt && !G.isSyncing && !G.guest) { G.retryAt = 0; doSync('retry'); }
    // HUD (throttled)
    if (now - _lastHud > 200) {
      _lastHud = now;
      updateHud();
      updateBuyButtons();
      updateCombo();
      updateSkillBar();
      if (G.modal === 'tasks' || G.modal === 'data' || G.modal === 'prestige' || G.modal === 'more' || G.modal === 'board' || G.modal === 'calendar' || G.modal === 'challenges' || G.modal === 'cpsTest') refreshModalDynamic();
    }
    if (now - _lastSkillHud > 500) { _lastSkillHud = now; updateSkillBar(); }
    if (now - _lastHistory > 5000) {
      _lastHistory = now;
      G.history.push(G.state.lifetimeScore); if (G.history.length > 60) G.history.shift();
      if (G.modal === 'board') renderModalBody();
    }
    if (now - _lastLocal > 3000) { _lastLocal = now; saveLocal(); }
    if (now - _lastUiSlow > 1000) { _lastUiSlow = now; renderBanners(); renderTicker(now); renderTaskChip(); renderGoalChip(); renderChallengeBar(); renderMeters(); }
    if (now - _lastRankCheck > 10000) { _lastRankCheck = now; updateRankStatus(); }
  }

  /* ── v1.1 tick helpers ─────────────────────────────────────────────────── */
  function handleGlobalPulse(now) {
    var gp = G.econ && G.econ.globalPulse;
    if (!gp || !gp.id || gp.id === G.pulseId) return;
    G.pulseId = gp.id;
    var type = gp.type;
    if (type === 'storm') {
      G.storm = { until: now + 60000, nextAt: now + 500, left: 5, bonus: 2 };
      toast('🌩️ ' + tr('Gold Storm — 5 golden coins are about to rain down!', '🌩️ 골드 스톰 — 황금 코인이 5개 떨어집니다!'), 'ok', 3200);
    } else if (type === 'meteor') {
      var d = G.derived; var bonus = d ? Math.max(10, d.manualCPS * 60 + d.autoCPS * 60) : 50;
      G.state.score += bonus; G.state.lifetimeScore += bonus; G.state.eventCurrency = (G.state.eventCurrency || 0) + 1; G.state.earned.event = (G.state.earned.event || 0) + bonus;
      G.state.pbScore = Math.max(G.state.pbScore || 0, G.state.lifetimeScore);
      burst('☄️', 18); beep('fanfare'); markDirty(); recompute();
      toast('☄️ ' + tr('Meteor shower! +', '☄️ 유성우! +') + f(bonus) + tr(' and +1 event coin', ' 및 이벤트 코인 +1'), 'ok', 3400);
    } else if (type === 'fireworks') {
      burst('🎆', 20); beep('fanfare'); toast('🎆 ' + tr('Admin fireworks!', '🎆 관리자 불꽃놀이!'), 'ok', 2600);
    } else if (type === 'reload') {
      toast('🔄 ' + tr('Admin asked everyone to reload. Reloading in 5 s…', '🔄 관리자가 새로고침을 요청했습니다. 5초 후 새로고침…'), 'warn', 5200);
      setTimeout(function () { try { if (G.user) doSync('manual').finally(function () { location.reload(); }); else location.reload(); } catch (e) { location.reload(); } }, 5000);
    } else if (type === 'forcesave') {
      toast('💾 ' + tr('Admin requested a save — saving now.', '💾 관리자가 저장을 요청했습니다.'), 'ok');
      if (!G.guest) doSync('manual');
    }
  }
  function handleGlobalBoss(now) {
    var gb = G.econ && G.econ.globalBoss;
    var bar = $('bossBar');
    if (!gb || gb.active !== true || !gb.id || gb.endsAt <= now) {
      // local Boss Rush fallback
      if (G.event.boss && G.event.boss.local) { bar.classList.remove('hidden'); $('bossFill').style.width = Math.max(0, (G.event.boss.hp / G.event.boss.maxHp) * 100) + '%'; $('bossLabel').textContent = G.event.boss.emoji + ' ' + G.event.boss.name + ' — ' + f(G.event.boss.hp); }
      else if (bar && !G.event.boss) bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    var pct = Math.max(0, Math.min(100, (gb.hpLeft / gb.hpMax) * 100));
    $('bossFill').style.width = pct + '%';
    $('bossLabel').textContent = (gb.emoji || '🐲') + ' ' + (gb.name || 'Boss') + ' — ' + f(gb.hpLeft) + ' / ' + f(gb.hpMax);
    if (gb.hpLeft <= 0 && G.bossRewardId !== gb.id && !gb._rewardedLocal) {
      G.bossRewardId = gb.id;
      var d = G.derived;
      var bonus = d ? (d.autoCPS + d.manualCPS) * 120 : 0;
      bonus = bonus * (1 + (Number(gb.rewardPct) || 0) / 100);
      if (bonus > 0) { G.state.score += bonus; G.state.lifetimeScore += bonus; G.state.earned.event = (G.state.earned.event || 0) + bonus; G.state.pbScore = Math.max(G.state.pbScore || 0, G.state.lifetimeScore); }
      if (gb.rewardStardust > 0) { G.state.stardust += gb.rewardStardust; G.state.lifetimeStardust += gb.rewardStardust; }
      burst('🎉', 18); beep('fanfare'); markDirty(); recompute();
      toast('🐲 ' + tr('Global boss defeated! Reward: +', '🐲 글로벌 보스 처치! 보상: +') + f(bonus) + (gb.rewardStardust > 0 ? ' · +' + gb.rewardStardust + ' ✦' : ''), 'ok', 3800);
    }
  }
  function tickStorm(now) {
    if (!G.storm) return;
    if (now > G.storm.until || G.storm.left <= 0) { G.storm = null; return; }
    if (now >= G.storm.nextAt) {
      G.storm.nextAt = now + 9000; G.storm.left--;
      spawnGolden(); // existing burst
      if (G.event.golden) { G.event.golden.until = Math.min(G.event.golden.until, now + 9000); }
    }
  }
  function hitGlobalBoss(dmg) {
    var gb = G.econ && G.econ.globalBoss;
    if (!gb || gb.active !== true || !(gb.hpLeft > 0) || G.guest) return;
    var now = nowMs();
    if (now - G.lastBossHitAt < 400) return; // throttle: max ~2.5 writes/s per player
    G.lastBossHitAt = now;
    var decrease = Math.max(1, Math.floor(dmg));
    var next = Math.max(0, gb.hpLeft - decrease);
    if (next >= gb.hpLeft) return;
    gb.hpLeft = next; // optimistic local mirror
    S.set('economy/globalBoss/hpLeft', next).catch(function () {});
  }
  function addPetXp(amount) {
    var pet = G.state.pet || (G.state.pet = { id: 'pet-0', xp: 0, level: 1 });
    pet.xp = Math.min(1e12, (pet.xp || 0) + amount);
    var nextLevel = Math.max(1, Math.min(100, Math.floor(Math.sqrt(pet.xp / 40)) + 1));
    if (nextLevel > (pet.level || 1)) {
      pet.level = nextLevel; recompute();
      toast('🐾 ' + tr('Pet reached level ' + nextLevel + '! (+1% CPS)', '펫이 레벨 ' + nextLevel + '에 도달했습니다! (CPS +1%)'), 'ok', 2400);
      updateHud();
    }
  }
  var _milestoneIdx = 0;
  function checkMilestones(now) {
    var life = G.state.lifetimeScore;
    var idx = 0; window.SPEEDRUN_GOALS.forEach(function (g) { if (life >= g.value) idx++; });
    if (idx > _milestoneIdx && _milestoneIdx > 0) {
      burst('🎆', 16); beep('fanfare'); haptic([15, 25, 15]);
      toast('🎉 ' + tr('Milestone reached: ', '마일스톤 달성: ') + window.SPEEDRUN_GOALS[idx - 1].key, 'ok', 2800);
    }
    _milestoneIdx = idx;
  }
  function checkCustomAchievements(now) {
    var defs = G.customAch || {};
    Object.keys(defs).forEach(function (id) {
      var a = defs[id]; if (!a || a.deleted === true || !a.target) return;
      if (G.state.achievements['ca-' + id]) return;
      var v = 0;
      if (a.metric === 'clicks') v = G.state.totalManualClicks || 0;
      else if (a.metric === 'score') v = G.state.score || 0;
      else if (a.metric === 'lifetimeScore') v = G.state.lifetimeScore || 0;
      else if (a.metric === 'ownedTotal') v = G.derived ? G.derived.ownedCount : 0;
      else if (a.metric === 'streak') v = G.state.dailyStreak || 0;
      else if (a.metric === 'stardust') v = G.state.lifetimeStardust || 0;
      else if (a.metric === 'epics') v = G.derived ? G.derived.epicsCount : 0;
      if (v >= a.target) {
        G.state.achievements['ca-' + id] = now; markDirty();
        burst('🏅', 12); toast('🏅 ' + tr('Achievement unlocked: ', '업적 달성: ') + (lang() === 'ko' && a.nameKo ? a.nameKo : a.nameEn), 'ok', 3000);
      }
    });
  }
  function checkCalendarReady() {
    if (!G.state) return;
    var badge = $('calDot');
    if (badge) badge.classList.toggle('hidden', G.state.calendarClaimDate === M.todayStr(nowMs(), (G.settings && G.settings.streakTimezone === 'kst') ? 'kst' : 'utc'));
  }
  function autoBuyTick() {
    if (!G.state || !G.derived) return;
    var reservePct = (G.state.settings.autoBuyReservePct === undefined ? 20 : G.state.settings.autoBuyReservePct) / 100;
    var budget = G.state.score * (1 - reservePct);
    if (!(budget > 0)) return;
    var bestId = null, bestRatio = 0;
    window.CATALOG.forEach(function (it) {
      if (G.state.lifetimeScore < it.unlockAt) return;
      if (it.manual > 0 && !G.state.upgrades.resonance) return;
      var n = G.state.owned[it.id] || 0;
      if (n >= (it.maxOwned || 1e9)) return;
      var cost = M.batchCost(it, n, 1, G.econ);
      if (cost > budget) return;
      var cps = (it.cps || 0) * (G.derived.autoByItem && G.derived.autoByItem[it.id] && n > 0 ? 1 : 1);
      var gain = it.cps > 0 ? it.cps : (it.manual || 0) * 0.5;
      var ratio = gain / Math.max(1e-9, cost);
      if (ratio > bestRatio) { bestRatio = ratio; bestId = it.id; }
    });
    if (bestId) { buyItem(bestId, 1, true); }
  }
  function updateRankStatus() {
    if (!G.user || !G.leaderboard) return;
    var list = Object.keys(G.leaderboard).filter(function (u) { var e = G.leaderboard[u]; return e && e.hidden !== true && e.dq !== true && e.flagged !== true; })
      .sort(function (a, b) { return (G.leaderboard[b].score || 0) - (G.leaderboard[a].score || 0); });
    var idx = list.indexOf(G.user.uid);
    var rank = idx >= 0 ? idx + 1 : 0;
    if (rank > 0 && G.lastRank > 0 && rank < G.lastRank) {
      toast('📈 ' + tr('Rank up! You are now #' + rank, '순위 상승! 이제 ' + rank + '위입니다'), 'ok', 2800);
      burst('📈', 8);
    }
    if (rank > 0) G.lastRank = rank;
    var el = $('rankChip'); if (el) { el.textContent = rank > 0 ? '#' + rank : ''; el.classList.toggle('hidden', !(rank > 0 && G.state && G.state.lifetimeScore > 0)); }
  }
  function updateFaviconProgress() {
    try {
      if (!G.state) return;
      var link = document.querySelector('link[rel="icon"]');
      if (!link) return;
      var d = G.derived; if (!d) return;
      var nextUnlock = null;
      window.ERAS.forEach(function (e) { if (!nextUnlock && G.state.lifetimeScore < e.unlockAt) nextUnlock = e; });
      var ratio = nextUnlock ? Math.max(0.04, Math.min(0.97, G.state.lifetimeScore / nextUnlock.unlockAt)) : 1;
      var hours = new Date().getHours();
      var dark = hours >= 19 || hours < 6;
      var c = document.createElement('canvas'); c.width = c.height = 64; var g = c.getContext('2d');
      g.fillStyle = dark ? '#0b1020' : '#101a33'; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
      g.lineWidth = 7; g.strokeStyle = '#3b4a6b'; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#ffd166'; g.lineCap = 'round'; g.beginPath(); g.arc(32, 32, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio); g.stroke();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(32, 32, 8, 0, Math.PI * 2); g.fill();
      link.href = c.toDataURL('image/png');
    } catch (e) { /* ignore */ }
  }
  var _tickerIdx = 0, _tickerAt = 0;
  function renderTicker(now) {
    var el = $('tipTicker'); if (!el) return;
    var facts = (G.funFacts || []).map(function (x) { return lang() === 'ko' && x.ko ? x.ko : x.en; }).filter(Boolean);
    var tips = facts.length ? facts : (window.TIPS || []).map(function (x) { return lang() === 'ko' ? x.ko : x.en; });
    if (!tips.length) { el.textContent = ''; return; }
    if (now - _tickerAt > 5000 || !el.textContent) {
      _tickerAt = now; _tickerIdx = (_tickerIdx + 1) % tips.length;
      el.textContent = '💡 ' + tips[_tickerIdx];
    }
  }

  function checkSplits() {
    var life = G.state.lifetimeScore;
    window.SPEEDRUN_GOALS.forEach(function (g) {
      if (life >= g.value && !G.state.splits[g.key]) {
        var ms = Math.round(G.state.playtimeSeconds * 1000);
        var prev = G.bestSplits && G.bestSplits[g.key];
        G.session.splits[g.key] = ms;
        G.state.splits[g.key] = ms;
        if (prev && prev > ms) toast('🏆 ' + g.key + tr(' reached — new PB split ', ' 달성 — 신기록 스플릿 ') + Big.fmtDuration(ms) + ' (' + Big.fmtDuration(prev - ms) + tr(' faster', ' 단축') + ')');
      }
    });
  }
  function checkAchievements() {
    var newly = M.checkAchievements(G.state, G.derived);
    if (!newly.length) return;
    newly.forEach(function (id) {
      G.state.achievements[id] = nowMs();
      var a = window.ACHIEVEMENTS.filter(function (x) { return x.id === id; })[0];
      if (a) toast('🎖️ ' + tr('Achievement unlocked: ', '업적 달성: ') + L(a), 'ok');
    });
    updateBadges();
  }

  /* ── events (golden spacebar, boss, candy comet, meteor) ──────────────── */
  function spawnFloater(kind, emoji, onClick, ttlMs) {
    var layer = $('eventLayer'); if (!layer) return null;
    var el = document.createElement('button'); el.type = 'button'; el.className = 'floater ' + kind; el.textContent = emoji;
    el.style.left = (12 + Math.random() * 72) + '%'; el.style.top = (10 + Math.random() * 50) + '%';
    el.style.border = 'none'; el.style.background = 'transparent'; el.style.pointerEvents = 'auto'; el.style.cursor = 'pointer'; el.style.padding = '0';
    el.addEventListener('click', function (ev) { ev.stopPropagation(); onClick(el); });
    layer.appendChild(el);
    if (ttlMs) setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, ttlMs);
    return el;
  }
  function unlockAchievement(id, silent) {
    if (!G.state || G.state.achievements[id]) return false;
    var a = window.ACHIEVEMENTS.filter(function (x) { return x.id === id; })[0];
    if (!a) return false;
    G.state.achievements[id] = nowMs(); markDirty();
    if (!silent) toast('🎖️ ' + (a.secret ? tr('Secret achievement unlocked: ', '비밀 업적 달성: ') : tr('Achievement unlocked: ', '업적 달성: ')) + L(a), 'ok', 2800);
    updateBadges();
    return true;
  }
  function spawnEvents(now) {
    if (G.settings && G.settings.disableLiveDrops === true) { checkGiftDrop(); return; } // #95 admin kill switch
    // Seasonal events respect the admin UTC window (economy/events.eventStartUtc..eventEndUtc)
    var evWin = M.eventWindowActive(G.econ, now);
    var flags = (G.econ && G.econ.events) || {};
    // golden spacebar (rare) — goldenHour flag doubles the jackpot and spawns it ~2× as often
    if (!G.event.golden && now - (G.event.lastGoldenAt || 0) > G.event.nextGoldenDelay) {
      if (!G.session.goldenChecked) { G.session.goldenChecked = true; }
      spawnGolden();
    }
    // candy comet (seasonal event flag)
    if (evWin && flags.candyComet === true && now - (G.event.lastCandyAt || 0) > 22000) {
      G.event.lastCandyAt = now;
      spawnFloater('candy', '🍬', function (el) {
        G.state.eventCurrency = (G.state.eventCurrency || 0) + 1;
        G.state.earned.event = (G.state.earned.event || 0) + 1;
        el.remove(); toast('🍬 ' + tr('+1 event candy', '이벤트 캔디 +1')); markDirty(); updateHud();
      }, 8000);
    }
    // boss (bossRush flag)
    if (evWin && flags.bossRush === true && !G.event.boss && now - (G.event.lastBossAt || 0) > 180000) {
      spawnBoss();
    }
    // gift drop from economy
    checkGiftDrop();
  }
  function spawnGolden() {
    if (G.event.golden) return;
    G.event.lastGoldenAt = nowMs();
    var goldenHour = !!(G.econ && G.econ.events && G.econ.events.goldenHour === true && M.eventWindowActive(G.econ, nowMs()));
    var storm = G.storm ? (G.storm.bonus || 1) : 1;
    G.event.nextGoldenDelay = goldenHour ? (20000 + Math.random() * 15000) : (45000 + Math.random() * 45000);
    var g = { until: nowMs() + 12000, storm: !!G.storm };
    G.event.golden = g;
    var el = spawnFloater('golden', '🌟', function (e) {
      var d = G.derived;
      var jackpot = Math.max(d.manualCPS * 30, d.autoCPS * 45, 100) * (goldenHour ? 2 : 1) * storm;
      addScore(jackpot);
      G.state.earned.event = (G.state.earned.event || 0) + jackpot;
      G.session.goldenTaken = (G.session.goldenTaken || 0) + 1;
      G.event.golden = null; e.remove(); markDirty();
      burst('🌟', 16); toast('🌟 ' + tr('GOLDEN SPACEBAR! +', '황금 스페이스바! +') + fmt(jackpot, notation()), 'ok'); beep('claim');
    }, 12000);
    g.el = el;
    setTimeout(function () { if (G.event.golden === g) removeGolden(); }, 12000);
  }
  function removeGolden() { if (G.event.golden && G.event.golden.el) G.event.golden.el.remove(); G.event.golden = null; }

  function spawnBoss() {
    var d = G.derived;
    var hp = Math.max(100, (d.autoCPS * 25 + d.manualCPS * 40));
    G.event.boss = { hp: hp, maxHp: hp, until: nowMs() + 15000 }; G.event.lastBossAt = nowMs();
    $('bossBar').classList.remove('hidden'); updateBossBar();
  }
  function hitBoss(dmg) {
    var b = G.event.boss; if (!b) return;
    b.hp -= dmg;
    if (b.hp <= 0) {
      var d = G.derived; var reward = Math.max(500, d.autoCPS * 90 + d.manualCPS * 120);
      addScore(reward);
      G.state.earned.event = (G.state.earned.event || 0) + reward;
      G.state.stardust = (G.state.stardust || 0) + (G.state.lifetimeScore >= window.STARDUST_UNLOCK ? 10 : 0);
      markDirty();
      burst('💥', 18); toast('🐲 ' + tr('Boss defeated! +', '보스 처치! +') + fmt(reward, notation()), 'ok'); beep('fanfare');
      endBoss();
    } else updateBossBar();
  }
  function endBoss() { G.event.boss = null; $('bossBar').classList.add('hidden'); }
  function updateBossBar() {
    var b = G.event.boss; if (!b) return;
    var pct = Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100));
    $('bossFill').style.width = pct + '%'; $('bossLabel').textContent = tr('BOSS ', '보스 ') + Math.ceil(pct) + '%';
  }

  function checkGiftDrop() {
    var gd = G.econ && G.econ.giftDrop;
    if (!gd || !gd.id || !gd.at) return;
    if (G.state.giftTree.gifts[gd.id]) return;
    if (Object.keys(G.state.giftTree.gifts).length >= G.state.giftTree.cap) return;
    G.state.giftTree.gifts[gd.id] = { from: String(gd.from || 'admin').slice(0, 40), at: gd.at, opened: false, value: Number(gd.value) || 5, emoji: String(gd.emoji || '🎁').slice(0, 8) };
    toast('🎁 ' + tr('A gift drop from Admin arrived!', '관리자로부터 선물이 도착했습니다!'), 'ok'); updateBadges();
  }

  function addScore(v) {
    v = Math.min(v, 1e300);
    G.state.score = Math.min(1e300, G.state.score + v); G.state.lifetimeScore = Math.min(1e300, G.state.lifetimeScore + v);
    if (G.state.lifetimeScore > (G.state.pbScore || 0)) G.state.pbScore = G.state.lifetimeScore;
    G.session.sessionScore += v; markDirty();
  }

  /* ── clicking ───────────────────────────────────────────────────────────── */
  function doClick(opts) {
    opts = opts || {};
    if (!G.state || !G.derived) return;
    var blocked = clickingBlocked();
    if (blocked === 'maintenance') { toast('🛠️ ' + t('maintenanceMsg'), 'warn'); return; }
    if (blocked === 'frozen') { toast('❄️ ' + tr('Clicking is frozen by the admin right now.', '지금은 관리자가 클릭을 동결했습니다.'), 'warn'); return; }
    if (blocked === 'spectator') { toast('👀 ' + tr('Spectator mode', '관전 모드'), 'warn'); return; }
    if (blocked === 'banned') return;
    var now = nowMs();
    // silent rate-limit (Slow Mode + per-user override): admin-set max clicks per second — extra clicks ignored quietly
    var cap = clickRateCap();
    if (cap > 0 && cap < 1000) { var recent = 0; for (var q = G.session.clickTimes.length - 1; q >= 0; q--) { if (now - G.session.clickTimes[q] <= 1000) recent++; } if (recent >= cap) return; }
    var d = G.derived, tn = d.tuning || M.TUNING_DEFAULTS;
    // combo (cap & decay from economy/tuning #143)
    if (now - G.combo.lastAt < tn.comboDecayMs) G.combo.count = Math.min(tn.comboCap, G.combo.count + 1); else G.combo.count = 1;
    G.combo.lastAt = now;
    if (G.combo.count >= 50) unlockAchievement('combo-50', true);
    if (G.combo.count >= 100) unlockAchievement('combo-100', true);
    if (G.combo.count >= 250) unlockAchievement('combo-250', true);
    if (G.combo.count >= 500) unlockAchievement('combo-500', true);
    if (G.combo.count > (G.state.bestCombo || 0)) G.state.bestCombo = G.combo.count;
    var comboPower = (G.state.comboPowerOverride > 0 ? G.state.comboPowerOverride : 0.5) + (d.customComboPower || 0);
    var comboMult = 1 + comboPower * Math.min(1, G.combo.count / 50);
    // crit (base from economy/tuning + custom item bonuses)
    var critChance = G.state.critChanceOverride > 0 ? G.state.critChanceOverride : clamp(tn.baseCritChance + (d.customCritChance || 0), 0, 0.9);
    var critMult = G.state.critMultOverride > 0 ? G.state.critMultOverride : (tn.baseCritMult + (d.customCritMult || 0));
    var isCrit = Math.random() < critChance;
    // #318 crit chain: 3 crits within 10 s → the next crit is a SUPER CRIT (×10)
    if (isCrit) {
      G.combo.critTimes = (G.combo.critTimes || []).filter(function (ts) { return now - ts < 10000; });
      G.combo.critTimes.push(now);
      if (G.combo.critTimes.length >= 3) { G.combo.critTimes = []; critMult *= 10; isCrit = 2; }
    }
    // #301 Overdrive skill: ×3 manual clicks while active
    var sk = G.state.skills || {};
    var odMult = (sk.odUntil && sk.odUntil > now) ? 3 : 1;
    var inStardust = G.state.currentUniverse === 'stardust' && G.state.lifetimeScore >= window.STARDUST_UNLOCK;
    var value;
    if (inStardust) {
      value = d.stardustPerPress * comboMult * (isCrit ? critMult : 1);
      G.state.stardust = Math.min(1e300, (G.state.stardust || 0) + value); G.state.lifetimeStardust = Math.min(1e300, (G.state.lifetimeStardust || 0) + value);
    } else {
      value = d.manualCPS * comboMult * (isCrit ? critMult : 1) * odMult;
      // #319 lucky drop: 1% chance of a small bonus
      if (Math.random() < 0.01) { value *= 5; G._luckyAt = now; }
      addScore(value);
      G.state.earned.manual = (G.state.earned.manual || 0) + value;
      if (Math.floor(G.state.score) === 1234) unlockAchievement('secret-1234', true);
      if (!G._midnightUnlocked && new Date(now).getHours() === 0 && new Date(now).getMinutes() === 0) { G._midnightUnlocked = true; unlockAchievement('secret-midnight', true); }
    }
    G.state.totalManualClicks += 1;
    G.state.lastClickDelta = G.combo.lastAt && G.session.clickTimes.length ? (now - G.session.clickTimes[G.session.clickTimes.length - 1]) : 0;
    G.session.clicks += 1;
    // rolling click times (10 s window)
    G.session.clickTimes.push(now);
    while (G.session.clickTimes.length && now - G.session.clickTimes[0] > 10000) G.session.clickTimes.shift();
    var in1s = 0, in5s = 0;
    for (var i = G.session.clickTimes.length - 1; i >= 0; i--) {
      var dtc = now - G.session.clickTimes[i];
      if (dtc <= 1000) in1s++; if (dtc <= 5000) in5s++;
    }
    // #357 rhythm chart buckets (10 seconds)
    var secKey = Math.floor(now / 1000);
    G.session.clickBuckets[secKey] = (G.session.clickBuckets[secKey] || 0) + 1;
    Object.keys(G.session.clickBuckets).forEach(function (k) { if (secKey - Number(k) > 30) delete G.session.clickBuckets[k]; });
    G.state.peakManualCPS = Math.max(G.state.peakManualCPS || 0, in1s);
    G.derived.peakManualCPS = Math.max(G.derived.peakManualCPS || 0, in1s);
    if (G.session.clickTimes.length >= 5) {
      var span = Math.max(1000, Math.min(10000, now - G.session.clickTimes[0]));
      var burstCps = G.session.clickTimes.length / (span / 1000);
      G.state.best10sBurstCPS = Math.max(G.state.best10sBurstCPS || 0, burstCps);
    }
    // #355 CPS test buckets: s10 / s30 / s60 bests
    [10, 30, 60].forEach(function (w) { updateCpsBest(w, in1s, now); });
    G.state.peakCPS = Math.max(G.state.peakCPS || 0, in1s + d.autoCPS);
    // #198 anti-auto-clicker soft heuristic: robotic interval variance → recorded on meta.clientFlags
    // (meta.flags is admin-locked by rules #218, so the client never writes it)
    if (G.session.clickTimes.length >= 24) {
      var deltas = []; for (var k = 1; k < 24; k++) deltas.push(G.session.clickTimes[G.session.clickTimes.length - k] - G.session.clickTimes[G.session.clickTimes.length - k - 1]);
      var mean = deltas.reduce(function (a, b) { return a + b; }, 0) / deltas.length;
      var vr = deltas.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / deltas.length;
      if (mean < 45 && Math.sqrt(vr) < 3 && (G.state.meta.clientFlags || '').indexOf('robotic') < 0) {
        G.state.meta.clientFlags = ((G.state.meta.clientFlags || '') ? G.state.meta.clientFlags + ',' : '') + 'robotic';
      }
    }
    // popup + fx
    spawnPopup(value, isCrit, inStardust, opts.x, opts.y, odMult > 1);
    if (opts.x !== undefined) spawnRipple(opts.x, opts.y);
    var sb = $('spacebar'); sb.classList.add('recoil'); setTimeout(function () { sb.classList.remove('recoil'); }, 55);
    if (isCrit) { sb.classList.add('crit'); setTimeout(function () { sb.classList.remove('crit'); }, 140); }
    if (isCrit === 2 && !document.body.classList.contains('low-power')) { document.body.classList.add('shake'); setTimeout(function () { document.body.classList.remove('shake'); }, 220); }
    beep(isCrit === 2 ? 'fanfare' : (isCrit ? 'crit' : 'click')); if (opts.touch) haptic(isCrit ? 'crit' : 6);
    if (G.event.boss) hitBoss(value); else hitGlobalBoss(value);
    addPetXp(0.5);
    G.session.sessionScore += 0;
    markDirty();
    updateHud();
  }

  function updateCpsBest(windowSec, in1s, now) {
    // best CPS over a sliding window (10/30/60 s) from the click-time log
    var n = 0, cutoff = now - windowSec * 1000;
    for (var i = G.session.clickTimes.length - 1; i >= 0; i--) { if (G.session.clickTimes[i] > cutoff) n++; else break; }
    var cb = cpsBestsObj();
    if (n > (cb['s' + windowSec] || 0) && G.session.clickTimes.length >= 10) cb['s' + windowSec] = n;
  }
  function spawnRipple(x, y) {
    if (G.state.settings.lowPower || document.body.classList.contains('reduced-motion')) return;
    var layer = $('popupLayer'); if (!layer) return;
    if (layer.querySelectorAll('.ripple').length > 6) return; // #486 pooled ripple
    var r = document.createElement('span'); r.className = 'ripple';
    r.style.left = x + 'px'; r.style.top = y + 'px';
    layer.appendChild(r); setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 500);
  }

  function spawnPopup(value, isCrit, star, x, y, od) {
    var layer = $('popupLayer'); if (!layer) return;
    var cap = (G.state && G.state.settings.lowPower) ? 10 : 24; // #259 particle cap
    if (layer.querySelectorAll('.popup.fx').length >= cap) {
      // reuse the oldest pooled popup (#260)
      var old = layer.querySelector('.popup.fx'); if (old && old.parentNode) old.parentNode.removeChild(old);
    }
    var el = document.createElement('span');
    el.className = 'popup fx' + (isCrit === 2 ? ' supercrit' : (isCrit ? ' crit' : '')) + (od ? ' od' : '');
    var label = isCrit === 2 ? 'SUPER CRIT +' : (isCrit ? tr('CRIT +', '치명타 +') : '+');
    el.textContent = (star ? '✨' : '') + label + fmt(value, notation()) + (star ? ' ✨' : '');
    el.style.left = (x !== undefined ? x + 'px' : (30 + Math.random() * 40) + '%');
    el.style.top = (y !== undefined ? y + 'px' : (40 + Math.random() * 30) + '%');
    layer.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 760);
  }

  /* ── Active skills (#301) ──────────────────────────────────────────────── */
  function skillCooldownRemaining(sk) {
    var now = nowMs(), s = G.state.skills || {};
    if (sk.id === 'overdrive') return sk.odUntil > now ? 0 : Math.max(0, (s.odCd || 0) - now);
    if (sk.id === 'surge') return sk.suUntil > now ? 0 : Math.max(0, (s.suCd || 0) - now);
    return Math.max(0, (s.wpCd || 0) - now);
  }
  function skillHasteMult() { return G.derived ? (1 - 0.01 * ((G.state.upgrades && G.state.upgrades.skillHaste) || 0)) : 1; }
  function skillDurationMult() { return 1 + 0.1 * ((G.state.upgrades && G.state.upgrades.skillDuration) || 0); }
  function activateSkill(id) {
    if (!G.state || !G.derived) return false;
    var sk = (window.SKILL_MAP || {})[id]; if (!sk) return false;
    if (clickingBlocked()) return false;
    var now = nowMs(), s = G.state.skills || (G.state.skills = { odUntil: 0, odCd: 0, suUntil: 0, suCd: 0, wpCd: 0 });
    if (skillCooldownRemaining(sk) > 0) return false;
    var cd = Math.round(sk.cooldownMs * skillHasteMult());
    if (id === 'overdrive') {
      var dur = Math.round(sk.durationMs * skillDurationMult());
      s.odUntil = now + dur; s.odCd = now + cd; beep('claim'); burst('⚡', 10); toast('⚡ ' + tr('Overdrive! ×3 manual clicks for ' + Math.round(dur / 1000) + 's', '오버드라이브! ' + Math.round(dur / 1000) + '초 동안 수동 클릭 ×3'), 'ok');
    } else if (id === 'surge') {
      var dur2 = Math.round(sk.durationMs * skillDurationMult());
      s.suUntil = now + dur2; s.suCd = now + cd; beep('claim'); burst('🚀', 10); toast('🚀 ' + tr('Auto Surge! ×2.5 auto CPS for ' + Math.round(dur2 / 1000) + 's', '오토 서지! ' + Math.round(dur2 / 1000) + '초 동안 자동 CPS ×2.5'), 'ok');
    } else if (id === 'warp') {
      var d = G.derived; var gain = d.autoCPS * (sk.instantSec || 300);
      if (gain > 0) { addScore(gain); G.state.earned.event = (G.state.earned.event || 0) + gain; }
      s.wpCd = now + cd; burst('⏳', 10); beep('fanfare'); toast('⏳ ' + tr('Time Warp! +', '타임 워프! +') + f(gain), 'ok');
    }
    recompute(); updateSkillBar(); markDirty();
    return true;
  }
  function updateSkillBar() {
    var bar = $('skillBar'); if (!bar || !G.state) return;
    var now = nowMs(), s = G.state.skills || {};
    window.SKILLS.forEach(function (sk) {
      var btn = $('skill-' + sk.id); if (!btn) return;
      var rem = skillCooldownRemaining(sk);
      var activeUntil = sk.id === 'overdrive' ? s.odUntil : (sk.id === 'surge' ? s.suUntil : 0);
      var active = activeUntil && activeUntil > now;
      btn.classList.toggle('cooling', rem > 0);
      btn.classList.toggle('active', !!active);
      var sub = btn.querySelector('.skillSub');
      if (sub) sub.textContent = active ? Math.ceil((activeUntil - now) / 1000) + 's' : (rem > 0 ? Big.fmtClock(rem) : 'READY');
    });
  }

  /* ── shop buying ──────────────────────────────────────────────────────── */
  function canBuy() {
    if (restriction('lockShop')) { toast('🔒 ' + tr('The shop is locked by an admin for your account.', '관리자가 이 계정의 상점을 잠갔습니다.'), 'warn'); return false; }
    if (challengeActive() && challengeDef().disableAuto ) { /* only blocks auto items — checked per item */ }
    return true;
  }
  function challengeCostMult() { var c = challengeDef(); return c && c.costMult ? c.costMult : 1; }
  function eraUnlocked(eraId) {
    var e = window.ERA_MAP[eraId]; if (!e) return false;
    if (G.econ && G.econ.tierLocks && G.econ.tierLocks[eraId] === true && !isAdmin()) return false;
    return G.state.lifetimeScore >= e.unlockAt;
  }
  function itemOverride(it) { return (G.econ && G.econ.catalogOverrides && G.econ.catalogOverrides[it.id]) || null; }
  function itemLocked(it) { var o = itemOverride(it); return !!(o && o.disabled === true); }
  function itemHidden(it) { var o = itemOverride(it); return !!(o && o.hidden === true); }
  function itemDisplayName(it) {
    var o = itemOverride(it);
    if (o && lang() === 'ko' && o.nameKo) return o.nameKo;
    if (o && o.nameEn) return o.nameEn;
    return L(it);
  }
  function batchCostFor(it, owned, n) { return M.batchCost(it, owned, n, G.econ) * challengeCostMult(); }

  function buyItem(id, amtOpt, silent) {
    if (!canBuy()) return false;
    var it = window.CATALOG_MAP[id]; if (!it || itemLocked(it)) return false;
    if (challengeActive()) {
      var ch = challengeDef();
      if (ch.disableAuto && (it.cps || 0) > 0) { if (!silent) toast('🚫 ' + tr('No Auto CPS Challenge: auto-gain items are blocked.', '자동 CPS 금지 챌린지: 자동 생산 아이템은 살 수 없습니다.'), 'warn'); return false; }
      if (ch.maxOwnedCap && (G.state.owned[id] || 0) >= ch.maxOwnedCap) { if (!silent) toast('🧘 ' + tr('Minimalist Challenge: max ' + ch.maxOwnedCap + ' of each item.', '미니멀리스트 챌린지: 아이템당 최대 ' + ch.maxOwnedCap + '개입니다.'), 'warn'); return false; }
    }
    if (!eraUnlocked(it.era)) { if (!silent) toast('🔒 ' + tr('Locked era', '잠긴 시대'), 'warn'); return false; }
    var owned = G.state.owned[id] || 0;
    if (owned >= it.maxOwned) return false;
    var amt = amtOpt || G.buyAmt;
    var n;
    if (amt === 'max') n = M.maxBuy(it, owned, G.state.score / challengeCostMult(), G.econ);
    else n = Math.min(Number(amt) || 1, it.maxOwned - owned);
    if (challengeActive() && challengeDef().maxOwnedCap) n = Math.min(n, Math.max(0, challengeDef().maxOwnedCap - owned));
    if (n <= 0) return false;
    var cost = batchCostFor(it, owned, n);
    if (cost > G.state.score) {
      // try fewer
      n = Math.min(n, M.maxBuy(it, owned, G.state.score / challengeCostMult(), G.econ)); if (n <= 0) return false;
      cost = batchCostFor(it, owned, n);
      if (cost > G.state.score) return false;
    }
    G.state.score -= cost; G.state.owned[id] = owned + n;
    recompute(); afterPurchase();
    if (!silent) beep('buy');
    return true;
  }

  function customDefsList() { return customListFromState(); }
  function customPrice(def, owned) { return M.customItemPrice(def, owned, (G.state.customPricing && G.state.customPricing[def.id]) || 1); }
  function customItemExpired(def) { return !!(def.expiresAt && def.expiresAt > 0 && nowMs() > def.expiresAt); }
  function customPrereqMet(def) {
    if (def.prereqScore && G.state.lifetimeScore < def.prereqScore) return false;
    if (def.prereqItem && !((G.state.owned[def.prereqItem] || 0) > 0 || (G.state.customOwned[def.prereqItem] || 0) > 0)) return false;
    return true;
  }
  function customCooldownLeft(def) {
    if (!def.cooldownSec) return 0;
    var last = (G.state.customCooldowns && G.state.customCooldowns[def.id]) || 0;
    return Math.max(0, last + def.cooldownSec * 1000 - nowMs());
  }
  function buyCustomItem(id) {
    if (!canBuy()) return false;
    if (G.role !== 'admin' && restriction('lockShop')) return false;
    var def = G.customDefs[id]; if (!def || def.deleted === true || def.mode !== 'sale') return false;
    if (customItemExpired(def)) { toast('⌛ ' + tr('This item has expired.', '이 아이템은 판매 기간이 끝났습니다.'), 'warn'); return false; }
    if (!customPrereqMet(def)) { toast('🔒 ' + tr('Prerequisite not met for this item.', '이 아이템의 선행 조건을 충족하지 못했습니다.'), 'warn'); return false; }
    var cdLeft = customCooldownLeft(def); if (cdLeft > 0) { toast('⏳ ' + tr('Cooldown: ' + Big.fmtClock(cdLeft), '쿨다운: ' + Big.fmtClock(cdLeft)), 'warn'); return false; }
    var owned = G.state.customOwned[id] || 0;
    var max = def.maxOwned || 1;
    if (owned >= max) return false;
    if (def.globalStock && def.globalStock > 0 && (def.stockUsed || 0) >= def.globalStock) { toast('🚫 ' + tr('Sold out!', '품절되었습니다!'), 'warn'); return false; }
    var price = customPrice(def, owned);
    var cur = def.currency || 'score';
    if (cur === 'stardust') { if (price > G.state.stardust) return false; }
    else if (cur === 'eventCurrency') { if (price > (G.state.eventCurrency || 0)) return false; }
    else { if (price > G.state.score) return false; }
    // #105 global stock — rules allow only +1 up to globalStock on sale items (atomic single write)
    if (def.globalStock && def.globalStock > 0) {
      var nextUsed = (def.stockUsed || 0) + 1;
      if (nextUsed > def.globalStock) { toast('🚫 ' + tr('Sold out!', '품절되었습니다!'), 'warn'); return false; }
      def.stockUsed = nextUsed; // optimistic
      if (!G.guest) S.set('customItems/' + id + '/stockUsed', nextUsed).catch(function () {
        def.stockUsed = Math.max(0, nextUsed - 1);
        toast('🚫 ' + tr('The last one was just sold — stock ran out.', '방금 마지막 수량이 판매되었습니다.'), 'warn');
      });
    }
    if (cur === 'stardust') G.state.stardust -= price;
    else if (cur === 'eventCurrency') G.state.eventCurrency -= price;
    else G.state.score -= price;
    G.state.customOwned[id] = owned + 1;
    // #106 cooldown stamp
    if (def.cooldownSec) { G.state.customCooldowns = G.state.customCooldowns || {}; G.state.customCooldowns[id] = nowMs(); }
    // #111 bundle contents on first purchase
    if (owned === 0) {
      if (def.bundleTheme && window.THEMES_MAP && window.THEMES_MAP[def.bundleTheme]) G.state.themes.owned[def.bundleTheme] = true;
      if (def.bundleScore > 0) addScore(def.bundleScore);
      if (def.bundleStardust > 0) { G.state.stardust += def.bundleStardust; G.state.lifetimeStardust += def.bundleStardust; }
    }
    recompute(); afterPurchase(); beep('buy'); markDirty();
    var nm = (lang() === 'ko' && def.nameKo) ? def.nameKo : (def.nameEn || def.name);
    toast('✨ ' + tr('Bought ', '구매 완료: ') + (def.emoji || '✨') + ' ' + nm + (def.secret ? ' 🤫' : ''), 'ok');
    return true;
  }
  function afterPurchase() {
    G.dirtyShop = true; markDirty();
    checkAchievements();
    checkChallengeProgress();
    renderShop(); renderCustom(); renderStardust(); updateHud(); updateBadges(); saveLocal();
  }

  function buyEpic(id) {
    var e = window.EPICS_MAP[id]; if (!e || G.state.epics[id]) return false;
    if (e.cost > G.state.score) return false;
    G.state.score -= e.cost; G.state.epics[id] = nowMs();
    recompute(); afterPurchase(); burst(e.icon, 16); beep('fanfare'); haptic('epic');
    toast('🏆 ' + tr('EPIC UNLOCKED: ', '에픽 해금: ') + L(e) + ' — ×' + e.mult + tr(' all CPS forever!', ' 모든 CPS 영구 배수!'), 'ok', 3600);
    if (G.modal === 'epics') renderModalBody();
    return true;
  }
  function buyAllAffordableEpics() {
    var n = 0;
    window.EPICS.forEach(function (e) { if (!G.state.epics[e.id] && e.cost <= G.state.score) { if (buyEpic(e.id)) n++; } });
    if (!n) toast(tr('No epic is affordable right now.', '지금 구매 가능한 에픽이 없습니다.'), 'warn');
    return n;
  }

  /* ── Stardust Universe ────────────────────────────────────────────────── */
  function stardustUnlocked() { return G.state.lifetimeScore >= window.STARDUST_UNLOCK; }
  function switchUniverse(u) {
    if (u === 'stardust' && !stardustUnlocked()) { toast('🔒 ' + tr('Reach ' + fmt(window.STARDUST_UNLOCK, notation()) + ' lifetime score to open the wormhole.', '웜홀을 열려면 누적 점수 ' + fmt(window.STARDUST_UNLOCK, notation()) + '이 필요합니다.'), 'warn'); return; }
    G.state.currentUniverse = u; recompute(); applyTheme(); refreshDynamic(); markDirty();
  }
  function genCost(g, owned) { return g.cost * Math.pow(1.15, owned); }
  function buyStardustGen(id, amtOpt) {
    if (!stardustUnlocked()) return false; if (!canBuy()) return false;
    var g = C.GEN_MAP[id]; if (!g) return false;
    var owned = G.state.stardustOwned[id] || 0;
    var amt = amtOpt || 1;
    var n = amt === 'max' ? Math.min(100, Math.floor(Math.log(1 + (G.state.stardust * 0.15) / (g.cost * Math.pow(1.15, owned))) / Math.log(1.15))) : 1;
    if (n <= 0) return false;
    var total = 0; for (var i = 0; i < n; i++) total += genCost(g, owned + i);
    while (n > 1 && total > G.state.stardust) { n--; total = 0; for (var j = 0; j < n; j++) total += genCost(g, owned + j); }
    if (total > G.state.stardust) return false;
    G.state.stardust -= total; G.state.stardustOwned[id] = owned + n;
    recompute(); afterPurchase(); beep('buy'); return true;
  }
  function buyUpgrade(id) {
    if (!stardustUnlocked()) return false; if (!canBuy()) return false;
    var u = C.UP_MAP[id]; if (!u) return false;
    var lvl = G.state.upgrades[id] || 0; if (lvl >= u.max) return false;
    var cost = C.upgradeCost(u, lvl);
    if (u.currency === 'score') { if (cost > G.state.score) return false; G.state.score -= cost; }
    else { if (cost > G.state.stardust) return false; G.state.stardust -= cost; }
    G.state.upgrades[id] = lvl + 1;
    recompute(); afterPurchase(); beep('claim');
    if (id === 'forge') toast('🔥 ' + tr('Star Forge Lv.', '별의 용광로 Lv.') + (lvl + 1) + tr(' — Stardust output boosted', ' — 스타더스트 생산량 증가'));
    if (id === 'holdTap') toast('👆 ' + tr('Hold-to-Tap unlocked — hold the spacebar to auto-tap.', '길게 누르기 해금 — 스페이스바를 누르고 있으면 자동 탭!'), 'ok');
    if (id === 'autobuy') toast('🛒 ' + tr('Auto-Buyer unlocked — it buys the best value items for you.', '자동 구매 해금 — 가장 효율 좋은 아이템을 대신 사줍니다.'), 'ok');
    return true;
  }
  function buyAllAffordableUpgrades() {
    var n = 0;
    (window.STARDUST_UPGRADES || []).forEach(function (u) {
      var lvl = G.state.upgrades[u.id] || 0;
      while (lvl < u.max && n < 200) {
        var cost = C.upgradeCost(u, lvl);
        var bal = u.currency === 'score' ? G.state.score : G.state.stardust;
        if (cost > bal) break;
        if (!buyUpgrade(u.id)) break;
        lvl++; n++;
      }
    });
    if (!n) toast(tr('Nothing affordable right now.', '지금 구매 가능한 항목이 없습니다.'), 'warn');
    return n;
  }
  function exchangeStardustToScore() { // #337
    if (!stardustUnlocked()) return;
    var d = G.derived;
    var amount = Math.min(G.state.stardust, Math.max(10, Math.floor(G.state.stardust * 0.25)));
    if (amount < 10) { toast(tr('Not enough stardust (min 10).', '스타더스트가 부족합니다 (최소 10).'), 'warn'); return; }
    var gain = amount * 120 * Math.max(1, d.manualCPS + d.autoCPS) / 10;
    G.state.stardust -= amount; addScore(gain);
    burst('✦', 10); beep('claim'); toast('✦ ' + tr('Exchanged ' + amount + ' stardust → +', '스타더스트 ' + amount + ' 교환 → +') + f(gain), 'ok');
    afterPurchase();
  }
  function applyPrestige() {
    if (!stardustUnlocked() || !prestigeReady()) { toast('♾️ ' + tr('Prestige needs ' + fmt(C.prestigeReq(G.state.prestiges, G.econ), notation()) + ' lifetime score.', '환생에는 누적 점수 ' + fmt(C.prestigeReq(G.state.prestiges, G.econ), notation()) + '이 필요합니다.'), 'warn'); return false; }
    G.backupSlot = JSON.parse(JSON.stringify(G.state)); // 1-slot rollback backup
    var keep = { version: 1, lifetimeScore: G.state.lifetimeScore, totalManualClicks: G.state.totalManualClicks, peakManualCPS: G.state.peakManualCPS, peakCPS: G.state.peakCPS, best10sBurstCPS: G.state.best10sBurstCPS,
      personalManualMult: G.state.personalManualMult, personalAutoMult: G.state.personalAutoMult, personalGlobalMult: G.state.personalGlobalMult,
      critChanceOverride: G.state.critChanceOverride, critMultOverride: G.state.critMultOverride, comboPowerOverride: G.state.comboPowerOverride, comboDurationOverride: G.state.comboDurationOverride,
      stardust: G.state.stardust, lifetimeStardust: G.state.lifetimeStardust, eventCurrency: G.state.eventCurrency,
      playtimeSeconds: G.state.playtimeSeconds, dailyStreak: G.state.dailyStreak, lastLoginDate: G.state.lastLoginDate,
      prestiges: G.state.prestiges, epics: G.state.epics, themes: G.state.themes, tasks: G.state.tasks, achievements: G.state.achievements,
      splits: G.state.splits, runs: G.state.runs, giftTree: G.state.giftTree, customOwned: G.state.customOwned, customPricing: G.state.customPricing,
      upgrades: G.state.upgrades, settings: G.state.settings, device: G.state.device, meta: G.state.meta, pbScore: Math.max(G.state.pbScore || 0, G.state.lifetimeScore), resetCodeHash: G.state.resetCodeHash, resetLockUntil: G.state.resetLockUntil,
      supernovas: G.state.supernovas || 0, bestCombo: G.state.bestCombo, challengesDone: G.state.challengesDone, calendarClaimDate: G.state.calendarClaimDate, calendarDay: G.state.calendarDay, streakFreezeUsedAt: G.state.streakFreezeUsedAt,
      earned: G.state.earned, cpsBests: G.state.cpsBests, weekKey: G.state.weekKey, weekClicks0: G.state.weekClicks0, weekPlay0: G.state.weekPlay0, weekRank0: G.state.weekRank0, weekLife0: G.state.weekLife0,
      resetCodeSalt: G.state.resetCodeSalt, pet: G.state.pet, coopClaim: G.state.coopClaim
    };
    keep.prestiges = (G.state.prestiges || 0) + 1;
    keep.score = 0; keep.owned = {}; keep.stardustOwned = {}; keep.currentUniverse = 'home'; keep.pendingOfflineScore = 0; keep.feverTimeRemaining = 0;
    keep.autoCPSBase = 0; keep.manualCPSBase = 1; keep.lastActiveAt = nowMs(); keep.lastSavedAt = 0; keep.updatedAt = nowMs(); keep.ip = G.state.ip; keep.lastClickDelta = 0;
    keep.customCooldowns = {};
    G.state = M.normalizeState(keep);
    if (stardustUnlocked()) { var grant = 25 * G.state.prestiges; G.state.stardust += grant; G.state.lifetimeStardust += grant; }
    G.dirty = true;
    recompute(); applyTheme(); renderAll(); closeModal(); beep('fanfare'); burst('♾️', 18);
    toast('♾️ ' + tr('Prestige #', '환생 #') + G.state.prestiges + tr(' — permanent CPS bonus ×', ' — 영구 CPS 보너스 ×') + G.derived.prestigeMult.toFixed(2) + '!', 'ok', 3600);
    doSync('prestige');
    return true;
  }
  function supernovaReady() { return (G.state.prestiges || 0) >= 3 || G.state.lifetimeScore >= 1e30; }
  function applySupernova() { // #312 second-layer prestige
    if (!supernovaReady()) { toast('💫 ' + tr('Supernova unlocks at Prestige 3.', '초신성은 환생 3회부터 열립니다.'), 'warn'); return false; }
    G.backupSlot = JSON.parse(JSON.stringify(G.state));
    G.state.supernovas = (G.state.supernovas || 0) + 1;
    G.state.prestiges = 0; G.state.score = 0; G.state.owned = {}; G.state.stardustOwned = {}; G.state.currentUniverse = 'home';
    G.state.pendingOfflineScore = 0; G.state.feverTimeRemaining = 0; G.state.autoCPSBase = 0; G.state.manualCPSBase = 1; G.state.updatedAt = nowMs(); G.state.lastSavedAt = 0;
    G.state.lastActiveAt = nowMs();
    var bonusStar = 100 * G.state.supernovas; G.state.stardust += bonusStar; G.state.lifetimeStardust += bonusStar;
    G.dirty = true;
    recompute(); applyTheme(); renderAll(); closeModal(); beep('fanfare'); burst('💫', 22); haptic('epic');
    toast('💫 ' + tr('SUPERNOVA #', '초신성 #') + G.state.supernovas + tr(' — permanent CPS bonus ×', ' — 영구 CPS 보너스 ×') + G.derived.supernovaMult.toFixed(2) + '!', 'ok', 4200);
    doSync('prestige');
    return true;
  }
  function prestigeReady() { return G.state.lifetimeScore >= C.prestigeReq(G.state.prestiges, G.econ); }

  /* ══════════════════════════════════════════════════════════════════════
     RTDB SYNC (periodic activity snapshot)
     ══════════════════════════════════════════════════════════════════════ */
  function scheduleSync(sec) {
    var v = clamp(Math.floor(Number(sec) || 60), 10, 3600);
    G.saveInterval = v;
    if (G.syncTimer) clearInterval(G.syncTimer);
    G.syncTimer = setInterval(function () { doSync('auto'); }, v * 1000);
    updateSyncHint();
  }
  function updateSyncHint() {
    var el = $('syncHint'); if (!el) return;
    var usr = userSaveInterval();
    el.textContent = tr('· every ' + usr + ' s', '· 매 ' + usr + '초');
  }

  function buildSavePayload() {
    var s = M.normalizeState(G.state);
    var now = nowMs();
    s.manualCPSBase = Math.min(1e15, G.derived.manualCPSBase); s.autoCPSBase = Math.min(1e15, G.derived.autoCPSBase);
    s.lastActiveAt = now; s.updatedAt = now; s.lastSavedAt = now; s.pbScore = Math.max(s.pbScore || 0, s.lifetimeScore);
    s.device = deviceObj(); s.ip = G.ip || ''; s.meta.clientBuild = '1.1.0';
    // admin-owned flag string is preserved exactly (never cleared) — #218
    s.meta.flags = (G.state.meta && G.state.meta.flags) || '';
    if (s.tasks && typeof s.tasks === 'object') { /* schema ok */ }
    return { save: s, now: now };
  }
  /* ── Leaderboard mirror write (#245 + admin diagnostics) ───────────────
     Returns { ok, skipped?, why?, error? }. Blocking reasons: frozen / hidden / dq / flagged / zero / throttled.
     Never swallows a PERMISSION_DENIED: it is logged, toasted (throttled) and recorded in G.boardError for the board modal. */
  function boardBlockedReason(mine) {
    if (mine && mine.hidden === true) return 'hidden';
    if (mine && mine.dq === true) return 'dq';
    if (mine && mine.flagged === true) return 'flagged';
    if (G.freezeLeaderboards) return 'frozen';
    if (!(G.state && G.state.lifetimeScore > 0)) return 'zero';
    return '';
  }
  function buildBoardPayload(uid, mine, nowTs, lifeCap) {
    var prof = G.profile || {};
    var autoItemsOwned = 0; window.CATALOG.forEach(function (it) { if ((it.cps || 0) > 0) autoItemsOwned += (G.state.owned[it.id] || 0); });
    var rawName = G.state.settings.anonymous === true
      ? ('Player #' + String(uid).slice(-4))
      : (((prof.displayName) || (G.user.email || 'player').split('@')[0]).slice(0, 30) || 'player');
    // rules: name safe_text(30,1) / bio safe_text(60) reject < and > — strip them so a profile bio/name can never break the mirror
    var safeName = String(rawName).replace(/[<>]/g, '').slice(0, 30) || 'player';
    var life = Math.max(0, Number(G.state.lifetimeScore) || 0);
    // board_user_write requires score/lifetimeScore <= saves/{uid}.lifetimeScore — cap at the value actually saved
    // (the game ticks between the save write and this write, so G.state.lifetimeScore can be a few points higher)
    if (typeof lifeCap === 'number' && lifeCap >= 0 && lifeCap < life) life = lifeCap;
    var clamp = function (v, max) { v = Number(v) || 0; return v < 0 ? 0 : (v > max ? max : v); };
    var payload = {
      uid: uid, name: safeName, score: life, lifetimeScore: life,
      manualCPS: clamp(G.derived.manualCPS, 1e15), autoCPS: clamp(G.derived.autoCPS, 1e15),
      stardust: clamp(G.state.stardust, 1e15), updatedAt: Math.min(1e15, nowTs),
      hidden: false, dq: false, pinned: false, flagged: false,
      streak: Math.min(100000, Math.floor(Number(G.state.dailyStreak) || 0)),
      pbScore: Math.max(0, Math.min(Number(G.state.pbScore) || 0, life)),
      peakManualCPS: clamp(G.state.peakManualCPS, 1e15),
      pureScore: autoItemsOwned === 0 ? life : 0,
      epics: Math.min(20, Math.floor(Number(G.derived.epicsCount) || 0)),
      achCount: Math.min(200, Object.keys(G.state.achievements || {}).length),
      theme: String((G.state.themes && G.state.themes.equipped) || 'default').slice(0, 40),
      bio: String(prof.bio || '').replace(/[<>]/g, '').slice(0, 60),
      weekGained: Math.max(0, life - (G.state.weekLife0 || 0)),
      anon: G.state.settings.anonymous === true
    };
    // #183 keep admin-set fields (rules allow keeping, never editing/clearing them)
    if (mine) ['hidden', 'dq', 'pinned', 'flagged', 'group', 'badge'].forEach(function (k) { if (mine[k] !== undefined) payload[k] = mine[k]; });
    return payload;
  }
  async function writeLeaderboardEntry(opts) {
    opts = opts || {};
    var uid = G.user && G.user.uid; if (!uid || !G.state || G.guest) return { ok: false, skipped: true, why: 'guest' };
    var nowTs = opts.now || nowMs();
    if (!opts.force && opts.reason === 'auto' && (nowTs - (G.lastBoardAt || 0) < 60000)) return { ok: true, skipped: true, why: 'throttled' };
    var mine = G.leaderboard && G.leaderboard[uid];
    if (mine === undefined) {
      // the live listener / poll may not have delivered our entry yet — read it so admin-set hidden/dq/flagged/group/badge are preserved
      try { var fetched = await S.get('leaderboard/' + uid); if (fetched && typeof fetched === 'object') { mine = fetched; G.leaderboard = G.leaderboard || {}; G.leaderboard[uid] = fetched; } } catch (eM) { }
    }
    var blocked = boardBlockedReason(mine);
    if (blocked) return { ok: false, skipped: true, why: blocked };
    var lifeCap = opts.lifeCap;
    if (lifeCap === undefined) {
      // standalone call (e.g. Join button): cap at the last saved lifetimeScore so the write rule (score <= saves) passes
      try { var sv = await S.get('saves/' + uid); if (sv && typeof sv.lifetimeScore === 'number') lifeCap = sv.lifetimeScore; } catch (eS) { }
      if (!(lifeCap > 0)) return { ok: false, skipped: true, why: 'zero' };
    }
    var payload = buildBoardPayload(uid, mine, nowTs, lifeCap);
    try {
      await S.set('leaderboard/' + uid, payload);
      G.lastBoardAt = nowTs; G.boardError = '';
      // update the local mirror immediately (essential in polling mode where onValue is off)
      G.leaderboard = G.leaderboard || {}; G.leaderboard[uid] = payload;
      if (G.modal === 'board') renderModalBody();
      return { ok: true, payload: payload };
    } catch (eL) {
      var code = (eL && eL.code) || 'ERROR';
      G.lastBoardAt = nowTs; // back off auto retries for 60 s; manual Sync now / Join always retries
      G.boardError = code;
      console.warn('leaderboard write failed: ' + code, eL && eL.message ? eL.message : eL);
      if (code === 'PERMISSION_DENIED' && (!G.boardDeniedToastAt || nowMs() - G.boardDeniedToastAt > 30000)) {
        G.boardDeniedToastAt = nowMs();
        toast(tr('Leaderboard write blocked by rules (PERMISSION_DENIED) — your score was saved, but your leaderboard entry was not updated.', '리더보드 쓰기가 규칙에 의해 차단되었습니다 (PERMISSION_DENIED) — 점수는 저장됐지만 리더보드 항목은 갱신되지 않았습니다.'), 'err', 5000);
      }
      return { ok: false, error: code };
    }
  }
  function setSyncBusy(on) {
    var b = $('btnSyncNow'); if (!b) return;
    b.disabled = !!on; b.classList.toggle('spinning', !!on);
  }

  async function doSync(reason) {
    if (G.restarting) return { ok: false, reason: 'restarting' }; // admin Restart: never write the old state back
    if (!G.state || G.guest || !G.user) return { ok: false, reason: 'guest' };
    if (G.isSyncing) return { ok: false, reason: 'busy' };
    if (!isAdmin()) {
      if (banned()) { setSyncStatus(tr('Banned — save blocked', '차단됨 — 저장 차단'), 'err'); return { ok: false, reason: 'banned' }; }
      if (G.maintenance) { setSyncStatus(tr('Maintenance — read only', '점검 중 — 읽기 전용'), 'busy'); return { ok: false, reason: 'maintenance' }; }
      if (restriction('spectator')) { setSyncStatus(tr('Spectator — save blocked', '관전 모드 — 저장 차단'), 'busy'); return { ok: false, reason: 'spectator' }; }
      if (reason === 'auto' && restriction('disableAutoSave')) { setSyncStatus(tr('Auto-save disabled by admin', '관리자가 자동 저장을 비활성화함'), 'busy'); return { ok: false, reason: 'disabled' }; }
      if (G.freezeClicking) { setSyncStatus(tr('Clicking frozen — save paused', '클릭 동결 — 저장 일시정지'), 'busy'); return { ok: false, reason: 'frozen' }; }
    }
    // #92 admin Pause Auto-Sync toggle — manual saves still work
    if (reason === 'auto' && G.settings && G.settings.pauseAutoSync === true) {
      setSyncStatus(tr('Auto-sync paused by admin', '관리자가 자동 동기화를 일시정지함'), 'busy'); return { ok: false, reason: 'paused' };
    }
    var uid = G.user.uid;
    var syncNow = nowMs();
    var reasonLabelEn = ({ manual: 'manual', auto: 'auto', lang: 'language', logout: 'logout', visibility: 'visibility', prestige: 'prestige', pagehide: 'page close', online: 'reconnected', retry: 'retry' })[reason] || (reason || 'manual');
    var reasonLabelKo = ({ manual: '수동', auto: '자동', lang: '언어', logout: '로그아웃', visibility: '화면 숨김', prestige: '환생', pagehide: '페이지 닫기', online: '재연결', retry: '재시도' })[reason] || (reason || '수동');
    var stamp = function (t) { return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };

    // #244 dirty-flag save check: when nothing changed, send a tiny heartbeat instead of the full save
    if (reason === 'auto' && !G.dirty && G.lastSavedOkAt > 0) {
      G.isSyncing = true;
      try {
        var hb = {};
        hb['saves/' + uid + '/lastActiveAt'] = syncNow; hb['saves/' + uid + '/lastSavedAt'] = syncNow; hb['saves/' + uid + '/updatedAt'] = syncNow;
        hb['saves/' + uid + '/playtimeSeconds'] = Math.floor(G.state.playtimeSeconds || 0);
        await S.update(hb);
        G.state.lastActiveAt = syncNow; G.state.lastSavedAt = syncNow; G.state.updatedAt = syncNow;
        G.lastSavedOkAt = syncNow; G.isSyncing = false; G.retryAt = 0; G.retryDelay = 0;
        setSyncStatus(tr('Synced (no changes) ', '동기화됨 (변경 없음) ') + stamp(syncNow) + ' · ' + tr(reasonLabelEn, reasonLabelKo), 'ok');
        saveLocal();
        return { ok: true, heartbeat: true };
      } catch (eHb) { G.isSyncing = false; /* heartbeat blocked → fall through to a full save */ }
    }

    G.isSyncing = true; setSyncStatus(tr('Syncing…', '동기화 중…'), 'busy'); setSyncBusy(true);
    try {
      // Two-tab guard: if the server copy is newer than our base state (an Admin edit landed while we
      // were waiting for the next tick), adopt it FIRST so our periodic save never clobbers the Admin's edit.
      try {
        var latest = await S.get('saves/' + uid);
        if (latest && typeof latest.updatedAt === 'number' && latest.updatedAt > G.state.updatedAt) {
          var incoming = M.normalizeState(latest);
          if (JSON.stringify(stripTransient(incoming)) !== JSON.stringify(stripTransient(G.state))) adoptServerSave(latest, true);
        }
      } catch (eRead) { /* a read failure must never block a save */ }
      var p = buildSavePayload();
      // keep lastActiveAt/updatedAt exactly as payload
      G.state.lastActiveAt = p.save.lastActiveAt; G.state.lastSavedAt = p.save.lastSavedAt; G.state.updatedAt = p.save.updatedAt;
      await S.set('saves/' + uid, p.save);
      G.lastSavedOkAt = p.now; G.syncBlocked = false; G.lastSaveError = ''; G.retryAt = 0; G.retryDelay = 0; G.dirty = false;
      // leaderboard mirror (#245 separate throttle: at most 1 write / 60 s for auto saves)
      var boardRes = await writeLeaderboardEntry({ reason: reason, now: p.now, lifeCap: p.save.lifetimeScore });
      if (boardRes && boardRes.error) {
        setSyncStatus(tr('Saved ', '저장됨 ') + stamp(p.now) + ' · ' + tr(reasonLabelEn, reasonLabelKo) + ' · ⚠ ' + tr('Leaderboard write failed (' + boardRes.error + ')', '리더보드 쓰기 실패 (' + boardRes.error + ')'), 'err');
        saveLocal();
        return { ok: true, boardError: boardRes.error };
      }
      setSyncStatus(tr('Saved ', '저장됨 ') + stamp(p.now) + ' · ' + tr(reasonLabelEn, reasonLabelKo), 'ok');
      saveLocal();
      return { ok: true, boardSkipped: (boardRes && boardRes.skipped) ? (boardRes.why || 'skipped') : '' };
    } catch (e) {
      var code = e && e.code ? e.code : '';
      G.lastSaveError = code || (e && e.message) || 'error';
      // #242 retry with exponential backoff (5 s → 10 s → … → max 120 s)
      G.retryDelay = Math.min(120000, Math.max(5000, (G.retryDelay || 2500) * 2));
      G.retryAt = nowMs() + G.retryDelay;
      if (code === 'PERMISSION_DENIED') { G.syncBlocked = true; setSyncStatus(tr('Write blocked by rules (', '규칙에 의해 쓰기 차단 (') + (reason || 'sync') + ')', 'err'); }
      else setSyncStatus(tr('Sync failed: ', '동기화 실패: ') + G.lastSaveError + ' · ' + tr('retrying in ' + Math.round(G.retryDelay / 1000) + ' s', Math.round(G.retryDelay / 1000) + '초 후 재시도'), 'err');
      return { ok: false, error: G.lastSaveError, code: code };
    } finally {
      G.isSyncing = false; setSyncBusy(false);
    }
  }
  function setSyncStatus(text, cls) {
    G.lastSyncText = text || '';
    var st = $('syncStatus'); if (st) st.textContent = text;
    var dot = $('syncDot'); if (dot) dot.className = 'dot' + (cls ? ' ' + cls : '');
  }

  /* ── directives from admin ────────────────────────────────────────────── */
  function checkDirectives() {
    var d = G.directive; if (!d || d.consumed === true) return;
    var type = d.directive, msg = d.message || '';
    var uid = G.user && G.user.uid; if (!uid) return;
    var reloadAfterSet = false;
    try {
      if (type === 'toast') toast('📢 ' + tr('Admin: ', '관리자: ') + msg, 'warn', 5000);
      else if (type === 'modal') openModal('directive', '📢 ' + tr('Message from the Admin', '관리자 메시지'), '<div class="kv"><p>' + esc(msg) + '</p><button class="btn btn-primary btn-block" data-close="1">' + t('ok') + '</button></div>');
      else if (type === 'golden') { spawnGolden(); if (msg) toast('📢 ' + tr('Admin: ', '관리자: ') + msg); }
      else if (type === 'boss') { spawnBoss(); if (msg) toast('📢 ' + tr('Admin: ', '관리자: ') + msg); }
      else if (type === 'meteor') { var g = Math.max(10, G.derived.stardustPerPress * 20); G.state.stardust += g; G.state.lifetimeStardust += g; burst('☄️', 12); toast('☄️ ' + tr('Meteor shower! +', '유성우! +') + fmt(g, notation()) + ' ' + t('stardustTab')); }
      else if (type === 'fever') { G.feverUntil = nowMs() + 15000; recompute(); if (msg) toast('🔥 ' + msg); }
      else if (type === 'gift') { var gid = 'adm-' + (d.at || nowMs()); if (!G.state.giftTree.gifts[gid]) G.state.giftTree.gifts[gid] = { from: d.issuedBy || 'admin', at: d.at || nowMs(), opened: false, value: 5, emoji: '🎁' }; updateBadges(); if (msg) toast('🎁 ' + msg); }
      else if (type === 'refresh') {
        // Admin All Accounts → Restart sends refresh with restart:true: drop this device's stale local save so the
        // reloaded game starts like a brand-new player, and only reload AFTER the consumed flag is persisted
        // (one guarded reload per directive `at`, so a failed write can never cause a reload loop).
        var rkey = 'clicker_restart_v1_' + uid + '_' + String(d.at || 0);
        if (d.restart === true) {
          var already = false; try { already = sessionStorage.getItem(rkey) === '1'; } catch (eR0) { }
          // no sync may flush the old progress back to the server while we clear and reload
          G.restarting = true; G.dirty = false;
          if (G.syncTimer) { clearInterval(G.syncTimer); G.syncTimer = null; }
          try { localStorage.removeItem(localKey()); } catch (eR1) { }
          if (!already) { try { sessionStorage.setItem(rkey, '1'); } catch (eR2) { } reloadAfterSet = true; }
        }
        if (!reloadAfterSet) setTimeout(function () { location.reload(); }, 150);
      }
      else if (type === 'signout') { setTimeout(function () { S.signOut(); }, 150); }
      else if (type === 'forcesave') { doSync('manual'); if (msg) toast('💾 ' + tr('Admin triggered a save.', '관리자가 저장을 요청했습니다.'), '', 3000); }
    } finally {
      // mark consumed (user is allowed to flip only this flag)
      var rec = { directive: d.directive, message: d.message || '', at: d.at, issuedBy: d.issuedBy, consumed: true };
      var p = S.set('userDirectives/' + uid, rec).catch(function () {});
      if (reloadAfterSet) Promise.resolve(p).then(function () { setTimeout(function () { location.reload(); }, 80); });
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
     RENDERING
     ══════════════════════════════════════════════════════════════════════ */
  function notation() { return (G.state && G.state.settings.notation) || 'short'; }
  function f(x) { return fmt(x, notation()); }

  function renderAll() {
    applyTheme(); renderEraTabs(); renderShop(); renderCustom(); renderStardust(); updateHud(); updateBadges(); updateUniverseUI(); renderBanners(); applyI18n();
  }
  function refreshDynamic() { renderEraTabs(); renderShop(); renderCustom(); renderStardust(); updateHud(); updateUniverseUI(); }

  function updateUniverseUI() {
    var unlocked = stardustUnlocked();
    var u = G.state.currentUniverse;
    $('btnUniHome').classList.toggle('active', u === 'home');
    $('btnUniStardust').classList.toggle('active', u === 'stardust');
    $('btnUniStardust').classList.toggle('locked', !unlocked);
    $('wormholeLock').textContent = unlocked ? '🌀' : '🔒';
    document.body.classList.toggle('uni-stardust', u === 'stardust' && unlocked);
    $('stardustSection').classList.toggle('hidden', !unlocked);
    $('spacebarText').textContent = (u === 'stardust' && unlocked) ? (t('spacebar') + ' · ✨ ' + t('stardustTab')) : t('spacebar');
  }

  function updateHud() {
    if (!G.state || !G.derived) return;
    var s = G.state, d = G.derived;
    $('bigScore').textContent = f(s.score);
    $('lifeScore').textContent = f(s.lifetimeScore);
    $('statAuto').textContent = f(d.autoCPS);
    $('statManual').textContent = f(d.manualCPS);
    $('statStardust').textContent = f(s.stardust || 0);
    $('statStardustRate').textContent = '+' + f(d.stardustRate) + '/s · ' + tr('press', '클릭') + ' +' + f(d.stardustPerPress);
    $('statPlaytime').textContent = Big.fmtDuration(s.playtimeSeconds * 1000);
    $('statStreak').textContent = s.dailyStreak;
    $('cpsAutoVal').textContent = d.autoCPS < 1000 ? d.autoCPS.toFixed(3) : f(d.autoCPS);
    $('cpsManualVal').textContent = d.manualCPS < 1000 ? d.manualCPS.toFixed(3) : f(d.manualCPS);
    $('stardustBank').textContent = f(s.stardust || 0);
    // fever
    var now = nowMs(); var feverLeft = Math.max(0, Math.max(G.feverUntil - now, (s.feverTimeRemaining || 0) * 1000, (G.econ.feverUntil && G.econ.feverUntil > now) ? (G.econ.feverUntil - now) : 0));
    $('feverPill').classList.toggle('hidden', feverLeft <= 0);
    $('feverBar').classList.toggle('hidden', feverLeft <= 0);
    if (feverLeft > 0) { $('feverMultVal').textContent = d.feverMult; $('feverClock').textContent = Big.fmtClock(feverLeft); $('feverTimeClock').textContent = Big.fmtClock(feverLeft); }
    // title
    document.title = f(s.score) + ' ⚡ ' + t('title');
    // golden/boss extras
    if (G.event.boss) updateBossBar();
    // v1.1 HUD: pet, happy-hour mult pill, depth meters (#338-339), skill bar
    var petEl = $('petCompanion'); if (petEl) { petEl.textContent = petStage().emoji; petEl.title = petInfoText(); }
    var hh = $('happyPill'); if (hh) { var hhi = M.happyHourInfo(G.econ, now); hh.textContent = hhi.active ? ('🎉 ×' + hhi.mult) : ''; hh.classList.toggle('hidden', !hhi.active); }
    var fev = $('feverPill'); if (fev && G.econ.feverUntil && G.econ.feverUntil > now) fev.classList.remove('hidden');
  }
  function renderMeters() {
    if (!G.state) return;
    var s = G.state, d = G.derived; if (!d) return;
    // #338 Deep Sea depth meter — 0m → 11,000m scaled to the deepsea era progress
    var seaEra = window.ERA_MAP['deepsea'];
    var meterRow = $('metersRow'); if (!meterRow) return;
    var depth = 0;
    if (seaEra && s.lifetimeScore >= seaEra.unlockAt) {
      var nextEra = window.ERAS[window.ERAS.indexOf(seaEra) + 1];
      var frac = nextEra ? Math.min(1, Math.log10(Math.max(1, s.lifetimeScore / seaEra.unlockAt)) / Math.max(0.001, Math.log10(nextEra.unlockAt / seaEra.unlockAt))) : 1;
      depth = Math.round(frac * 11000);
    }
    var alt = 0;
    var spaceEra = window.ERA_MAP['spaceflight'];
    if (spaceEra && s.lifetimeScore >= spaceEra.unlockAt) {
      var nextE2 = window.ERAS[window.ERAS.indexOf(spaceEra) + 1];
      var frac2 = nextE2 ? Math.min(1, Math.log10(Math.max(1, s.lifetimeScore / spaceEra.unlockAt)) / Math.max(0.001, Math.log10(nextE2.unlockAt / spaceEra.unlockAt))) : 1;
      alt = Math.round(frac2 * 100000);
    }
    var html = '';
    if (depth > 0) html += '<span class="meterChip">🌊 ' + tr('Depth ', '수심 ') + depth.toLocaleString() + ' m / 11,000 m</span>';
    if (alt > 0) html += '<span class="meterChip">🚀 ' + tr('Altitude ', '고도 ') + alt.toLocaleString() + ' m</span>';
    if (d.happyHourMult > 1) html += '<span class="meterChip">🎉 Happy Hour ×' + d.happyHourMult + '</span>';
    if (G.storm) html += '<span class="meterChip">🌩️ Gold Storm</span>';
    meterRow.innerHTML = html;
    meterRow.classList.toggle('hidden', html === '');
  }

  function updateCombo() {
    var comboPower = (G.state.comboPowerOverride > 0 ? G.state.comboPowerOverride : 0.5);
    var heat = Math.min(1, G.combo.count / 50);
    var mult = 1 + comboPower * heat;
    $('comboFill').style.width = (heat * 100).toFixed(1) + '%';
    $('comboText').textContent = tr('COMBO', '콤보') + ' ×' + mult.toFixed(2) + (G.combo.count > 1 ? ' · ' + G.combo.count + tr(' taps', ' 탭') : '');
  }

  function renderEraTabs() {
    var nav = $('eraTabs'); if (!nav) return;
    var html = '';
    window.ERAS.forEach(function (e) {
      var unlocked = eraUnlocked(e.id);
      html += '<button type="button" class="eraPill' + (unlocked ? ' unlocked' : '') + (G.activeEra === e.id ? ' active' : '') + '" data-era="' + e.id + '">' +
        e.icon + ' ' + esc(L(e)) + (unlocked ? '' : ' <span class="lock">🔒</span>') + '</button>';
    });
    nav.innerHTML = html;
    var lore = $('eraLore'); if (lore) { var curE = window.ERA_MAP[G.activeEra]; if (curE) lore.textContent = (lang() === 'ko' ? (curE.loreKo || '') : (curE.loreEn || '')) || ''; }
  }

  function itemCpsGain(it) {
    if (it.mult > 0) return 0;
    return it.cps;
  }

  /* ── shop helpers (v1.1) ─────────────────────────────────────────────── */
  function pinList() { try { return JSON.parse(localStorage.getItem('clicker_pins_v1') || '[]'); } catch (e) { return []; } }
  function savePins(list) { try { localStorage.setItem('clicker_pins_v1', JSON.stringify(list.slice(0, 6))); } catch (e) { } }
  function togglePin(id) { var p = pinList(); var i = p.indexOf(id); if (i >= 0) p.splice(i, 1); else { p.unshift(id); p = p.slice(0, 6); } savePins(p); renderShop(); }
  function etaFor(cost) {
    var d = G.derived; if (!d) return '';
    var cps = d.autoCPS + d.manualCPS * 3;
    if (!(cps > 0)) return '';
    var sec = Math.max(0, (cost - G.state.score) / cps);
    if (sec <= 0) return tr('now', '지금');
    return Big.fmtDuration(sec * 1000);
  }
  function milestoneRow(it, owned) {
    var ms = window.MILESTONES || [10, 25, 50, 100, 200];
    if (!(it.cps > 0)) return '';
    var next = null; for (var i = 0; i < ms.length; i++) if (owned < ms[i]) { next = ms[i]; break; }
    var pctTotal = Math.min(100, (owned / ms[ms.length - 1]) * 100);
    if (next === null) return '<div class="msRow done"><span>🌟 ' + tr('All milestones reached (+' + Math.round(ms.length * (window.MILESTONE_BONUS || 0.25) * 100) + '%)', '모든 마일스톤 달성 (+' + Math.round(ms.length * (window.MILESTONE_BONUS || 0.25) * 100) + '%)') + '</span></div>';
    var pct = Math.min(100, (owned / next) * 100);
    return '<div class="msRow" title="' + tr('Milestone bonus: +25% output for this item at each milestone', '마일스톤 보너스: 마일스톤마다 이 아이템 생산량 +25%') + '">' +
      '<span class="msLabel">🏁 ' + tr('Milestone ' + next + ' · ', '마일스톤 ' + next + ' · ') + owned + '/' + next + ' → <b>+' + Math.round((window.MILESTONE_BONUS || 0.25) * 100) + '%</b></span>' +
      '<div class="msTrack"><div style="width:' + pct.toFixed(1) + '%"></div></div></div>';
  }

  function renderShop() {
    var list = $('shopList'); if (!list) return;
    var era = G.activeEra; var items = window.CATALOG.filter(function (c) { return c.era === era && !itemHidden(c); });
    if (G.shopSearch) { var q = String(G.shopSearch).toLowerCase(); items = items.filter(function (it) { return (itemDisplayName(it) + ' ' + (it.descEn || '')).toLowerCase().indexOf(q) >= 0; }); }
    var d = G.derived;
    var unlocked = eraUnlocked(era);
    // #367 pinned quick-buy strip
    var ps = $('pinStrip');
    if (ps) {
      var pins = pinList().filter(function (id) { return window.CATALOG_MAP[id]; });
      ps.innerHTML = pins.map(function (id) {
        var it = window.CATALOG_MAP[id]; var owned = G.state.owned[id] || 0;
        var cost = M.batchCost(it, owned, 1, G.econ) * challengeCostMult();
        var ok = eraUnlocked(it.era) && owned < it.maxOwned && cost <= G.state.score;
        return '<span class="pinChip">' + it.icon + ' ' + esc(itemDisplayName(it)) + ' <b>' + f(cost) + '</b>' +
          '<button type="button" class="btn tiny" data-buy="' + id + '"' + (ok ? '' : ' disabled') + '>' + tr('Buy', '구매') + '</button>' +
          '<button type="button" class="btn tiny" data-unpin="' + id + '" title="Unpin">×</button></span>';
      }).join('');
      ps.classList.toggle('hidden', !pins.length);
    }
    // best efficiency item in this era
    var bestId = null, bestRatio = 0;
    items.forEach(function (it) {
      if (it.mult || itemLocked(it)) return;
      var cs = M.costOf(it, 0, G.econ);
      var gainCost = (it.cps * (d.autoByItem ? 1 : 1)) / Math.max(1, cs.cost);
      if (gainCost > bestRatio) { bestRatio = gainCost; bestId = it.id; }
    });
    var html = '';
    if (!unlocked) {
      var e = window.ERA_MAP[era];
      html += '<div class="shopCard locked"><div class="ico">🔒</div><div><h4>' + e.icon + ' ' + esc(L(e)) + '</h4><div class="desc">' + tr('Locked — reach ', '잠김 — 누적 점수 ') + '<b>' + f(e.unlockAt) + '</b> ' + tr('lifetime score to unlock this era. (You have ' + f(G.state.lifetimeScore) + ')', '가 되면 이 시대가 열립니다. (현재 ' + f(G.state.lifetimeScore) + ')') + '</div></div></div>';
    }
    items.forEach(function (it) {
      var locked = !unlocked || itemLocked(it);
      var owned = G.state.owned[it.id] || 0;
      var maxed = owned >= it.maxOwned;
      var amt = G.buyAmt;
      var n, cost;
      var cm = challengeCostMult();
      if (it.mult > 0) { n = 1; var cs0 = M.costOf(it, owned, G.econ); cost = toN(Big.mul(B(cs0.cost), Big.pow(B(cs0.scale), owned))) * cm; }
      else if (amt === 'max') { n = Math.max(1, M.maxBuy(it, owned, G.state.score / cm, G.econ)); cost = M.batchCost(it, owned, n, G.econ) * cm; }
      else { n = Math.min(Number(amt) || 1, Math.max(1, it.maxOwned - owned)); cost = M.batchCost(it, owned, n, G.econ) * cm; }
      if (challengeActive() && challengeDef().maxOwnedCap) n = Math.max(0, Math.min(n, challengeDef().maxOwnedCap - owned));
      var eligible = !locked && !maxed && !restriction('lockShop') && n > 0;
      var can = eligible && cost <= G.state.score;
      if (G.filterAffordable && !can) return;
      if (G.filterHideMax && maxed) return;
      var share = 0; var totalAuto = d.autoCPSBase || 0;
      if (it.cps > 0 && d.rawAuto > 0) share = Math.min(100, (it.cps * owned / ((d.rawAuto + (d.autoCPSBase - d.rawAuto)) || 1)) * 100);
      var gainTxt = it.mult > 0 ? ('×' + it.mult + ' ' + tr('ALL clicks', '모든 클릭')) : (f(it.cps) + '/s ' + tr('each', '개당'));
      var msMult = it.cps > 0 && C.milestoneMult ? C.milestoneMult(owned) : 1;
      var totalGain = it.mult > 0 ? '' : (' · ' + tr('total', '합계') + ' +' + f(toN(Big.mul(B(it.cps * msMult), B(owned)))) + '/s');
      var roi = (it.cps > 0 && cost > 0) ? Big.fmtDuration((cost / Math.max(1e-12, it.cps * (d.autoCPS / Math.max(1e-12, d.autoCPSBase)))) * 1000) : '';
      var eta = (it.cps > 0 && !maxed && !locked) ? etaFor(cost) : '';
      var pinned = pinList().indexOf(it.id) >= 0;
      html += '<div class="shopCard' + (locked ? ' locked' : '') + (maxed ? ' maxed' : '') + (owned > 0 ? ' owned' : '') + '" data-item="' + it.id + '">' +
        '<div class="ico">' + it.icon + '</div><div>' +
        '<h4>' + esc(itemDisplayName(it)) + (owned > 0 ? ' <span class="ownedBadge">×' + owned + '</span>' : '') +
        (bestId === it.id && !locked ? ' <span class="tagBest">' + tr('BEST ROI', '최고 효율') + '</span>' : '') +
        (it.mult > 0 ? ' <span class="rarity rarity-legendary">' + tr('MULTIPLIER', '배수 아이템') + '</span>' : '') +
        (locked ? ' <span class="tagLock">🔒 ' + tr('locked', '잠김') + '</span>' : '') +
        '<button type="button" class="pinBtn' + (pinned ? ' active' : '') + '" data-pin="' + it.id + '" title="' + tr('Pin to quick-buy strip', '빠른 구매 줄에 고정') + '">📌</button></h4>' +
        '<div class="desc">' + (it.mult > 0 ? esc(tr(it.desc || it.descEn || '', it.descKo || it.desc || '')) : (esc(L({ en: (itemOverride(it) && itemOverride(it).descEn) || it.descEn, ko: it.descKo || it.descEn })) || '')) + '</div>' +
        '<div class="statRow"><span>' + (it.mult > 0 ? '' : '+') + esc(gainTxt) + '</span><span>' + tr('total', '합계') + ' <b>' + (it.mult ? ('×' + Math.pow(it.mult, owned + (eligible ? 1 : 0))) : ('+' + f(toN(Big.mul(B(it.cps * msMult), B(owned)))) + '/s')) + '</b></span>' +
        (roi ? '<span>ROI <b>' + roi + '</b></span>' : '') + (eta ? '<span>ETA <b>' + eta + '</b></span>' : '') + '</div>' +
        milestoneRow(it, owned) +
        '<div class="contribBar" title="' + tr('Share of your auto CPS', '자동 CPS 기여율') + '"><div style="width:' + share.toFixed(1) + '%"></div></div>' +
        '<button type="button" class="buyBtn" data-buy="' + it.id + '" data-curr="score" data-need="' + cost + '"' + (eligible ? ' data-ok="1"' : '') + (can ? '' : ' disabled') + '>' +
        (maxed ? tr('MAXED (', '최대 (') + owned + ')' : (restriction('lockShop') ? '🔒 ' + tr('Shop locked', '상점 잠김') : (it.mult > 0 ? tr('Buy ×1 — ', '×1 구매 — ') : (tr('Buy ×', '구매 ×') + n + ' — ')) + f(cost) + (locked ? ' ' + tr('(locked)', '(잠김)') : ''))) + '</button>' +
        '</div></div>';
    });
    list.innerHTML = html;
    $('shopEmpty').classList.toggle('hidden', html !== '');
    var e2 = window.ERA_MAP[era]; var next = window.ERAS[window.ERAS.indexOf(e2) + 1];
    $('earaProgress').textContent = next ? ('· ' + tr('next era ', '다음 시대 ') + next.icon + ' ' + L(next) + ' ' + tr('at ', '— ') + f(next.unlockAt)) : tr('· final era', '· 마지막 시대');
  }

  function updateBuyButtons() {
    // cheap pass: keep disabled state in sync with affordability as score / stardust grow between renders
    var d = G.derived; if (!d || !G.state) return;
    var btns = document.querySelectorAll('.buyBtn[data-need]');
    if (!btns.length) return;
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var ok = b.getAttribute('data-ok') === '1';
      var need = Number(b.getAttribute('data-need'));
      var cur = b.getAttribute('data-curr') === 'stardust' ? (G.state.stardust || 0) : (G.state.score || 0);
      var enable = ok && isFinite(need) && need <= cur;
      if (b.disabled === enable) b.disabled = !enable;
    }
  }

  /* ── Admin Special / Custom Items space ───────────────────────────────── */
  function customItemName(def) {
    if (lang() === 'ko' && def.nameKo) return def.nameKo;
    if (def.nameEn) return def.nameEn;
    if (lang() === 'en' && def.nameEn) return def.nameEn;
    return def.name || '';
  }
  function customItemDesc(def) {
    if (lang() === 'ko' && def.descKo) return def.descKo;
    if (def.descEn) return def.descEn;
    if (lang() === 'ko' && def.descKo === undefined && def.description) return def.description;
    return def.description || '';
  }
  function currencySymbol(cur) { return cur === 'stardust' ? ' ✨' : (cur === 'eventCurrency' ? ' 🍬' : ''); }
  function currencyName(cur) { return cur === 'stardust' ? tr('Stardust', '스타더스트') : (cur === 'eventCurrency' ? tr('Event coins', '이벤트 코인') : tr('score', '점수')); }
  function renderCustom() {
    var list = $('customList'); if (!list) return;
    var html = '';
    function customCard(def, count, assignedInfo) {
      var own = G.state.customOwned[def.id] || 0;
      var max = def.maxOwned || 1;
      var price = customPrice(def, own);
      var cur = def.currency || 'score';
      var bal = cur === 'stardust' ? (G.state.stardust || 0) : (cur === 'eventCurrency' ? (G.state.eventCurrency || 0) : G.state.score);
      var curSym = currencySymbol(cur);
      var cd = customCooldownLeft(def);
      var soldOut = !!(def.globalStock && def.globalStock > 0 && (def.stockUsed || 0) >= def.globalStock);
      var prereqOk = customPrereqMet(def);
      var eligible = own < max && !restriction('lockShop') && !soldOut && prereqOk && cd <= 0;
      var can = eligible && price <= bal;
      var chips = '';
      if (def.category) chips += ' <span class="catChip">' + esc(def.category) + '</span>';
      if (def.secret) chips += ' <span class="catChip secret">🤫 ' + tr('secret', '비밀') + '</span>';
      if (def.globalStock && def.globalStock > 0) chips += ' <span class="catChip">' + tr('stock ', '재고 ') + (def.stockUsed || 0) + '/' + def.globalStock + '</span>';
      if (def.expiresAt) chips += ' <span class="catChip">⌛ ' + new Date(def.expiresAt).toLocaleDateString() + '</span>';
      if (def.imageUrl) chips += ' <span class="catChip">🖼️</span>';
      var img = def.imageUrl ? '<img class="itemImg" src="' + esc(def.imageUrl) + '" alt="" loading="lazy">' : '';
      var statusLine = '';
      if (soldOut) statusLine = '<div class="statRow warnRow"><span>🚫 ' + tr('Sold out', '품절') + '</span></div>';
      else if (!prereqOk) statusLine = '<div class="statRow warnRow"><span>🔒 ' + tr('Requires ', '조건: ') + (def.prereqScore ? f(def.prereqScore) + ' ' + tr('lifetime', '누적') : '') + (def.prereqItem ? ' · ' + tr('own ', '보유 ') + esc(def.prereqItem) : '') + '</span></div>';
      else if (cd > 0) statusLine = '<div class="statRow warnRow"><span>⏳ ' + tr('Cooldown ', '쿨다운 ') + Big.fmtClock(cd) + '</span></div>';
      if (assignedInfo) {
        return '<div class="shopCard' + (def.glow ? ' glow' : '') + '" data-custom="' + esc(def.id) + '">' +
          '<div class="ico">' + esc(def.emoji || '✨') + '</div>' + img + '<div>' +
          '<h4>' + esc(customItemName(def)) + ' <span class="badgeAssigned">' + tr('ASSIGNED', '지급됨') + '</span> <span class="rarity rarity-' + esc(def.rarity || 'common') + '">' + esc(t('rarity' + (def.rarity || 'common').charAt(0).toUpperCase() + (def.rarity || 'common').slice(1))) + '</span> <span class="ownedBadge">×' + count + '</span>' + chips + '</h4>' +
          '<div class="desc">' + esc(customItemDesc(def)) + '</div>' +
          '<div class="statRow">' + customStatsHtml(def, count) + '</div>' +
          '<div class="statRow"><span>' + tr('Granted by ', '지급자 ') + '<b>' + esc(assignedInfo.grantedBy || 'admin') + '</b> · ' + new Date(assignedInfo.grantedAt || nowMs()).toLocaleDateString() + '</span></div>' +
          '</div></div>';
      }
      return '<div class="shopCard' + (def.glow ? ' glow' : '') + '" data-custom="' + esc(def.id) + '">' +
        '<div class="ico">' + esc(def.emoji || '✨') + '</div>' + img + '<div>' +
        '<h4>' + esc(customItemName(def)) + ' <span class="badgeSale">' + tr('FOR SALE', '판매 중') + '</span> <span class="rarity rarity-' + esc(def.rarity || 'common') + '">' + esc(t('rarity' + (def.rarity || 'common').charAt(0).toUpperCase() + (def.rarity || 'common').slice(1))) + '</span>' + (own > 0 ? ' <span class="ownedBadge">×' + own + '</span>' : '') + chips + '</h4>' +
        '<div class="desc">' + esc(customItemDesc(def)) + '</div>' +
        '<div class="statRow">' + customStatsHtml(def) + '</div>' + statusLine +
        '<button type="button" class="buyBtn" data-buy-custom="' + esc(def.id) + '" data-curr="' + esc(cur) + '" data-need="' + price + '"' + (eligible ? ' data-ok="1"' : '') + (can ? '' : ' disabled') + '>' + (own >= max ? tr('MAXED (', '최대 (') + own + '/' + max + ')' : (soldOut ? '🚫 ' + tr('Sold out', '품절') : tr('Buy — ', '구매 — ') + f(price) + curSym + ' (' + currencyName(cur) + ')' + (own > 0 ? ' · ' + own + '/' + max : ''))) + '</button>' +
        '</div></div>';
    }
    // Assigned (from userCustomItems) + Sale (mode sale)
    var saleItems = [];
    Object.keys(G.customIndex || {}).forEach(function (id) {
      var idx = G.customIndex[id]; var def = G.customDefs[id];
      if (!idx || idx.deleted === true || idx.mode !== 'sale' || !def || def.deleted === true || def.mode !== 'sale') return;
      saleItems.push(def);
    });
    Object.keys(G.customDefs).forEach(function (id) {
      var def = G.customDefs[id];
      if (def && def.deleted !== true && def.mode === 'sale' && !saleItems.some(function (x) { return x.id === id; })) saleItems.push(def);
    });
    saleItems.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0) || (a.createdAt || 0) - (b.createdAt || 0); });
    // visible = secret items only when owned; expired hidden
    saleItems = saleItems.filter(function (d) { if (customItemExpired(d)) return false; if (d.secret && !(G.state.customOwned[d.id] > 0)) return false; return true; });
    // #101 category chips
    var catBox = $('customCats');
    if (catBox) {
      var cats = {}; saleItems.forEach(function (d) { cats[d.category || 'misc'] = true; });
      var keys = Object.keys(cats);
      if (keys.length > 1 || (keys.length === 1 && keys[0] !== 'misc')) {
        catBox.innerHTML = '<button type="button" class="catChip' + ((G.customCat || 'all') === 'all' ? ' active' : '') + '" data-cat="all">' + tr('All', '전체') + '</button>' +
          keys.map(function (k) { return '<button type="button" class="catChip' + ((G.customCat || 'all') === k ? ' active' : '') + '" data-cat="' + esc(k) + '">' + esc(k) + '</button>'; }).join('');
        catBox.classList.remove('hidden');
      } else catBox.classList.add('hidden');
    }
    var curCat = G.customCat || 'all';
    saleItems.forEach(function (def) {
      if (curCat !== 'all' && (def.category || 'misc') !== curCat) return;
      html += customCard(def);
    });
    Object.keys(G.assigned || {}).forEach(function (id) {
      var a = G.assigned[id]; if (!a || a.deleted === true) return;
      var def = G.customDefs[id]; if (!def || def.deleted === true) return;
      if (a.source === 'assign' || def.mode === 'assigned' || def.mode === 'sale') html += customCard(def, a.count, a);
    });
    list.innerHTML = html;
    $('customEmpty').classList.toggle('hidden', html !== '');
  }
  function customStatsHtml(def, count) {
    var c = count || 1;
    var parts = [];
    if (def.manualCpsFlat || def.manualCpsPct) parts.push(tr('Manual', '수동') + ': <b>+' + f((def.manualCpsFlat || 0) * c) + '</b>' + (def.manualCpsPct ? ' & <b>+' + (def.manualCpsPct * c) + '%</b>' : ''));
    if (def.autoCpsFlat || def.autoCpsPct) parts.push(tr('Auto', '자동') + ': <b>+' + f((def.autoCpsFlat || 0) * c) + '/s</b>' + (def.autoCpsPct ? ' & <b>+' + (def.autoCpsPct * c) + '%</b>' : ''));
    if (def.critChance) parts.push(tr('Crit chance', '치명타 확률') + ': <b>+' + (def.critChance * 100 * c).toFixed(1) + '%</b>');
    if (def.critMult) parts.push(tr('Crit dmg', '치명타 배율') + ': <b>+' + (def.critMult * c) + '×</b>');
    if (def.offlineMult) parts.push(tr('Offline rate', '오프라인 수익') + ': <b>+' + (def.offlineMult * 100 * c) + '%</b>');
    if (def.comboPower) parts.push(tr('Combo power', '콤보 파워') + ': <b>+' + (def.comboPower * c) + '</b>');
    if (def.bundleTheme) parts.push(tr('Bundle theme', '번들 테마') + ': <b>' + esc(def.bundleTheme) + '</b>');
    if (def.bundleScore) parts.push(tr('Bundle score', '번들 점수') + ': <b>+' + f(def.bundleScore) + '</b>');
    if (def.bundleStardust) parts.push(tr('Bundle stardust', '번들 스타더스트') + ': <b>+' + f(def.bundleStardust) + ' ✨</b>');
    if (!parts.length) parts.push(tr('No CPS bonus', 'CPS 보너스 없음'));
    return parts.map(function (p) { return '<span>' + p + '</span>'; }).join('');
  }

  function renderStardust() {
    if (!stardustUnlocked()) return;
    var upHtml = '';
    window.STARDUST_UPGRADES.forEach(function (u) {
      var lvl = G.state.upgrades[u.id] || 0;
      var cost = C.upgradeCost(u, lvl);
      var maxed = lvl >= u.max;
      var cur = u.currency === 'score' ? G.state.score : G.state.stardust;
      var eligible = !maxed && !restriction('lockShop');
      var can = eligible && cost <= cur;
      var effect = '';
      var tn = (G.derived && G.derived.tuning) || M.TUNING_DEFAULTS;
      if (u.id === 'resonance') effect = tr('Home CPS ×', '홈 CPS ×') + C.resonanceMult(lvl, tn.resonanceCap, tn.resonanceMaxMult).toFixed(3) + ' → ×' + C.resonanceMult(Math.min(u.max, lvl + 1), tn.resonanceCap, tn.resonanceMaxMult).toFixed(3);
      else if (u.id === 'hyperdrive') effect = tr('Stardust gens ×', '스타더스트 생성기 ×') + C.hyperdriveMult(lvl, tn.hyperdriveCap, tn.hyperdriveMaxMult).toFixed(3) + ' → ×' + C.hyperdriveMult(Math.min(u.max, lvl + 1), tn.hyperdriveCap, tn.hyperdriveMaxMult).toFixed(3);
      else if (u.id === 'tap') effect = tr('Stardust per press ×', '클릭 스타더스트 ×') + Math.pow(2, lvl) + ' → ×' + Math.pow(2, Math.min(u.max, lvl + 1));
      else if (u.id === 'lens') effect = tr('Press collects ', '클릭 시 ') + lvl + '% → ' + Math.min(u.max, lvl + 1) + tr('% of /s', '%/s 획득');
      else if (u.id === 'forge') effect = tr('Stardust output +', '스타더스트 생산량 +') + (lvl * 5) + '% → +' + (Math.min(u.max, lvl + 1) * 5) + '%';
      else if (u.id === 'skillHaste') effect = tr('Skill cooldowns −', '스킬 쿨타임 −') + (lvl) + '% → −' + Math.min(50, lvl + 1) + '%';
      else if (u.id === 'skillDuration') effect = tr('Skill duration +', '스킬 지속시간 +') + (lvl * 10) + '% → +' + (Math.min(u.max, lvl + 1) * 10) + '%';
      else if (u.id === 'holdTap') effect = tr('Hold the spacebar to auto-tap', '스페이스바를 누르고 있으면 자동 탭');
      else if (u.id === 'autobuy') effect = tr('Auto-buys the best value item every few seconds', '몇 초마다 가장 효율 좋은 아이템을 자동 구매');
      else if (u.id === 'ptTap') effect = tr('Manual CPS +', '수동 CPS +') + (lvl * 10) + '% → +' + (Math.min(u.max, lvl + 1) * 10) + '%';
      else if (u.id === 'ptIdle') effect = tr('Auto CPS +', '자동 CPS +') + (lvl * 10) + '% → +' + (Math.min(u.max, lvl + 1) * 10) + '%';
      else if (u.id === 'ptStar') effect = tr('Stardust rate +', '스타더스트 속도 +') + (lvl * 8) + '% → +' + (Math.min(u.max, lvl + 1) * 8) + '%';
      else if (u.id === 'ptEvent') effect = tr('Event coins +', '이벤트 코인 +') + (lvl) + '% → +' + Math.min(u.max, lvl + 1) + '%';
      upHtml += '<div class="shopCard' + (lvl > 0 ? ' owned' : '') + '">' +
        '<div class="ico">' + u.icon + '</div><div><h4>' + esc(L(u)) + ' <span class="ownedBadge">Lv.' + lvl + '/' + u.max + '</span></h4>' +
        '<div class="desc">' + esc(tr(u.descEn, u.descKo || u.descEn)) + '</div><div class="statRow"><span>' + effect + '</span></div>' +
        '<button type="button" class="buyBtn" data-buy-upgrade="' + u.id + '" data-curr="' + (u.currency === 'score' ? 'score' : 'stardust') + '" data-need="' + cost + '"' + (eligible ? ' data-ok="1"' : '') + (can ? '' : ' disabled') + '>' + (maxed ? t('max') : tr('Buy — ', '구매 — ') + f(cost) + (u.currency === 'score' ? ' ' + tr('pts', '점') : ' ✨')) + '</button></div></div>';
    });
    $('stardustUpgrades').innerHTML = upHtml;
    var gHtml = '';
    window.STARDUST_GENS.forEach(function (g) {
      var n = G.state.stardustOwned[g.id] || 0;
      var cost = genCost(g, n);
      var eligible = !restriction('lockShop');
      var can = eligible && cost <= G.state.stardust;
      gHtml += '<div class="shopCard' + (n > 0 ? ' owned' : '') + '"><div class="ico">' + g.icon + '</div><div>' +
        '<h4>' + esc(L(g)) + (n > 0 ? ' <span class="ownedBadge">×' + n + '</span>' : '') + '</h4>' +
        '<div class="desc">+' + f(g.rate) + ' ' + tr('Stardust/s each', '스타더스트/s 개당') + (n > 0 ? ' · ' + tr('total', '합계') + ' +' + f(g.rate * n) + '/s' : '') + '</div>' +
        '<div class="statRow"><span>' + tr('×2 output at ', '×2 생산: 보유 ') + (n + 10) + tr(' owned', '개') + '</span></div>' +
        '<button type="button" class="buyBtn" data-buy-gen="' + g.id + '" data-curr="stardust" data-need="' + cost + '"' + (eligible ? ' data-ok="1"' : '') + (can ? '' : ' disabled') + '>' + tr('Buy — ', '구매 — ') + f(cost) + ' ✨</button></div></div>';
    });
    $('stardustGens').innerHTML = gHtml;
    var ex = $('btnExchangeStardust'); if (ex) ex.disabled = (G.state.stardust || 0) < 10;
  }

  /* ── badges ────────────────────────────────────────────────────────────── */
  function claimableTasks() {
    var out = [];
    window.TASKS.forEach(function (tk) {
      if (!taskAvailable(tk)) return;
      if (taskClaimReady(tk)) out.push(tk.id);
    });
    Object.keys(G.customTasks || {}).forEach(function (id) {
      var t = G.customTasks[id]; if (!t || t.deleted === true || t.active === false) return;
      if (customTaskClaimReady(t)) out.push(id);
    });
    return out;
  }
  function taskAvailable(tk) {
    if (tk.category === 'limited' && tk.expiresAt && nowMs() > Date.parse(tk.expiresAt)) {
      // retired tasks stay visible only if already claimed at least once (archive rule)
      var st = G.state.tasks[tk.id]; return !!(st && st.claimed >= 1 && st.lastClaimedAt > 0);
    }
    return true;
  }
  function taskState(tk) { return G.state.tasks[tk.id] || { count: 0, lastClaimedAt: 0, claimed: 0 }; }
  function taskCooldownLeft(tk) {
    if (!tk.cooldownMs) return 0;
    var st = taskState(tk); return Math.max(0, (st.lastClaimedAt || 0) + tk.cooldownMs - nowMs());
  }
  function taskClaimReady(tk) {
    if (!taskAvailable(tk)) return false;
    var st = taskState(tk);
    if (tk.category !== 'repeatable' && st.claimed >= 1) return false;
    if (taskCooldownLeft(tk) > 0) return false;
    return M.taskProgress(tk, G.state, G.derived, G.session).done;
  }
  function customTaskClaimReady(t) {
    var st = taskState(t);
    if (st.claimed >= 1) return false;
    if (t.kind === 'tournament') return t.verifiedUid === (G.user && G.user.uid) && (G.state.lifetimeScore >= (t.target || 0) || (t.verifiedScore || 0) > 0);
    // #160-161 custom task metric + cooldown
    var metric = t.metric || 'lifetimeScore';
    var v = 0;
    if (metric === 'clicks') v = G.state.totalManualClicks || 0;
    else if (metric === 'score') v = G.state.score || 0;
    else if (metric === 'ownedTotal') v = G.derived ? G.derived.ownedCount : 0;
    else if (metric === 'streak') v = G.state.dailyStreak || 0;
    else if (metric === 'stardust') v = G.state.lifetimeStardust || 0;
    else if (metric === 'epics') v = G.derived ? G.derived.epicsCount : 0;
    else v = G.state.lifetimeScore || 0;
    if (t.cooldownSec && st.lastClaimedAt && nowMs() < st.lastClaimedAt + t.cooldownSec * 1000) return false;
    return v >= (t.target || 0);
  }

  function updateBadges() {
    var n = claimableTasks().length;
    var b = $('taskBadge'); if (b) { b.textContent = n; b.classList.toggle('hidden', n === 0); }
    var unopened = 0; Object.keys(G.state.giftTree.gifts || {}).forEach(function (k) { if (!G.state.giftTree.gifts[k].opened) unopened++; });
    var gb = $('giftBadge'); if (gb) { gb.textContent = unopened; gb.classList.toggle('hidden', unopened === 0); }
    // #48 unread inbox badge
    var unread = 0; Object.keys(G.inbox || {}).forEach(function (k) { var m = G.inbox[k]; if (m && m.deleted !== true && m.read !== true) unread++; });
    var ib = $('inboxBadge'); if (ib) { ib.textContent = unread; ib.classList.toggle('hidden', unread === 0); }
    // #431 unread changelog dot (per browser: last seen version stored in localStorage)
    var cl = unreadChangelogCount();
    var cb = $('changelogDot'); if (cb) cb.classList.toggle('hidden', cl === 0);
    // #323 calendar ready dot
    checkCalendarReady();
  }
  function liveChangelogEntries() {
    var list = [];
    Object.keys(G.changelogLive || {}).forEach(function (k) { var e = G.changelogLive[k]; if (e && e.deleted !== true && e.published === true) list.push(e); });
    list.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return list;
  }
  function unreadChangelogCount() {
    var live = liveChangelogEntries();
    var seen = '';
    try { seen = localStorage.getItem('clicker_changelog_seen_v1') || ''; } catch (e) { }
    if (!live.length) return 0;
    if (!seen) return live.length;
    return live.filter(function (e) { return (e.at || '') > seen; }).length;
  }
  function markChangelogSeen() {
    var live = liveChangelogEntries();
    if (live.length) { try { localStorage.setItem('clicker_changelog_seen_v1', live[0].at || ''); } catch (e) { } }
    updateBadges();
  }

  /* ══════════════════════════════════════════════════════════════════════
     TASKS
     ══════════════════════════════════════════════════════════════════════ */
  function claimTask(id) {
    var tk = window.TASKS_MAP[id];
    if (tk) {
      if (!taskClaimReady(tk)) return false;
      var st = taskState(tk);
      G.state.tasks[id] = { count: (st.count || 0) + 1, lastClaimedAt: nowMs(), claimed: (st.claimed || 0) + 1 };
      applyTaskReward(tk.rewardType, tk.rewardValue, tk.themeId);
      beep('claim'); toast('📜 ' + tr('Claimed: ', '보상 수령: ') + L(tk) + ' (' + rewardText(tk.rewardType, tk.rewardValue) + ')', 'ok');
    } else {
      var t = window.TASKS_MAP[id] || (G.customTasks || {})[id];
      if (!t || !customTaskClaimReady(t)) return false;
      G.state.tasks[id] = { count: 1, lastClaimedAt: nowMs(), claimed: 1 };
      applyTaskReward(t.rewardType, t.rewardValue, null);
      beep('claim'); toast('📜 ' + tr('Claimed: ', '보상 수령: ') + t.name + ' (' + rewardText(t.rewardType, t.rewardValue) + ')', 'ok');
    }
    recompute(); afterPurchase(); updateBadges(); if (G.modal === 'tasks') renderModalBody();
    return true;
  }
  function applyTaskReward(type, value, themeId) {
    if (type === 'score') addScore(value);
    else if (type === 'stardust') { G.state.stardust += value; G.state.lifetimeStardust += value; }
    else if (type === 'eventCurrency') G.state.eventCurrency += value;
    else if (type === 'theme') { if (themeId) G.state.themes.owned[themeId] = true; else G.state.themes.owned['stardust-nebula'] = true; }
    // cps_bonus is derived from claimed tasks automatically
  }
  function rewardText(type, value) {
    if (type === 'score') return '+' + f(value) + tr(' pts', ' 점');
    if (type === 'stardust') return '+' + f(value) + ' ✨';
    if (type === 'eventCurrency') return '+' + value + ' 🍬';
    if (type === 'cps_bonus') return '+' + Math.round(value * 100) + '% CPS ' + tr('(permanent)', '(영구)');
    if (type === 'theme') return tr('theme', '테마');
    return String(value);
  }
  function claimAllTasks() {
    var n = 0; claimableTasks().slice().forEach(function (id) { if (claimTask(id)) n++; });
    if (n === 0) toast(tr('Nothing to claim yet', '받을 보상이 없습니다'));
    return n;
  }

  /* ══════════════════════════════════════════════════════════════════════
     THEMES
     ══════════════════════════════════════════════════════════════════════ */
  /* Head Chef theme (admin-gold): ADMIN always owns/uses it; regular players only once an admin
     granted `themes.owned['admin-gold'] === true` in their save (rules forbid self-granting). */
  function themeOwned(id) { var th = window.THEMES_MAP[id]; if (!th) return false; if (th.source === 'default') return true; if (th.source === 'admin' && isAdmin()) return true; return !!(G.state.themes.owned && G.state.themes.owned[id]); }
  function themeBonusOf(th) { return (G.econ && G.econ.themeBonus && typeof G.econ.themeBonus[th.id] === 'number') ? G.econ.themeBonus[th.id] : (th.bonus || 0); }
  function equipTheme(id) {
    if (restriction('lockThemes')) { toast('🔒 ' + tr('Themes are locked by an admin for your account.', '관리자가 이 계정의 테마를 잠갔습니다.'), 'warn'); return false; }
    if (id !== 'default' && !themeOwned(id)) { toast(tr('Buy or unlock this theme first', '이 테마를 먼저 구매하거나 해금하세요'), 'warn'); return false; }
    var thm = window.THEMES_MAP[id]; if (!thm) return false;
    // admin-gold is admin-exclusive: persist ownership when an ADMIN equips it so normalizeState keeps `equipped`
    if (thm.source === 'admin' && isAdmin()) G.state.themes.owned[id] = true;
    if (G.state.themes.equipped !== id) {
      G.state.themes.equipped = id; recompute(); applyTheme(); afterPurchase();
      // #326 secret: swap themes 10 times
      G.session.themeSwaps = (G.session.themeSwaps || 0) + 1;
      if (G.session.themeSwaps >= 10) unlockAchievement('secret-theme10', true);
      beep('claim');
    } else { recompute(); applyTheme(); }
    if (G.modal === 'themes') renderModalBody();
    return true;
  }
  function buyTheme(id) {
    var th = window.THEMES_MAP[id]; if (!th || themeOwned(id)) return false;
    if (th.source === 'task' || th.source === 'admin' || th.source === 'default') return false;
    if (th.currency === 'stardust') { if (th.cost > G.state.stardust) return false; G.state.stardust -= th.cost; }
    else { if (th.cost > G.state.score) return false; G.state.score -= th.cost; }
    G.state.themes.owned[id] = true; recompute(); afterPurchase(); beep('buy');
    toast('🎨 ' + tr('Bought theme: ', '테마 구매: ') + L(th), 'ok');
    if (G.modal === 'themes') renderModalBody();
    return true;
  }
  function toggleFavTheme(id) {
    var fav = favoriteThemeIds();
    if (fav[id]) delete fav[id]; else fav[id] = true;
    try { localStorage.setItem('clicker_fav_themes_v1', JSON.stringify(fav)); } catch (e2) { }
    if (G.modal === 'themes') renderModalBody();
  }
  function favoriteThemeIds() {
    try { return JSON.parse(localStorage.getItem('clicker_fav_themes_v1') || '{}'); } catch (e) { return {}; }
  }

  /* ── gifts ─────────────────────────────────────────────────────────────── */
  function openGift(gid) {
    var g = G.state.giftTree.gifts[gid]; if (!g || g.opened) return false;
    g.opened = true;
    var bonus = G.state.score * (Math.max(0, g.value) / 100);
    if (bonus > 0) addScore(bonus);
    recompute(); afterPurchase(); beep('claim');
    toast('🎁 ' + tr('Opened gift from ', '선물 열기: ') + g.from + ': +' + f(bonus) + ' (' + g.value + tr('% of your score)', '% • 현재 점수 기준)'), 'ok');
    if (G.modal === 'gifts') renderModalBody();
    return true;
  }

  /* ══════════════════════════════════════════════════════════════════════
     DATA PAGE — export / import / rollback / reset code / settings
     ══════════════════════════════════════════════════════════════════════ */
  function doExport() {
    if (restriction('lockExport')) { toast('🔒 ' + tr('Save export is locked by an admin for your account.', '관리자가 이 계정의 저장 내보내기를 잠갔습니다.'), 'warn'); return ''; }
    var s = M.exportSave(G.state);
    try { navigator.clipboard.writeText(s); } catch (e) {}
    S.logAccess(G.user && G.user.uid, G.user && G.user.email, G.role, 'export', 'save exported', G.ip, deviceStr());
    return s;
  }
  function localizeSaveError(err) {
    var map = {
      'Not valid JSON.': 'JSON 형식이 올바르지 않습니다.',
      'Checksum mismatch — the export is corrupted.': '체크섬 불일치 — 내보내기 파일이 손상되었습니다.',
      'Corrupted save payload.': '저장 데이터가 손상되었습니다.',
      'Unrecognized save format.': '인식할 수 없는 저장 형식입니다.',
      'Save schema invalid (score / lifetimeScore / owned missing).': '저장 스키마가 올바르지 않습니다 (score / lifetimeScore / owned 누락).',
      'Negative values are not allowed.': '음수 값은 허용되지 않습니다.'
    };
    var s = String(err || '');
    if (lang() === 'ko' && map[s]) return map[s];
    if (lang() === 'ko' && s.indexOf('Unknown fields dropped: ') === 0) return '알 수 없는 필드 제거됨: ' + s.slice('Unknown fields dropped: '.length);
    return s;
  }
  function doImport(text) {
    // Data import (CLICKER1 code / raw JSON) is ADMIN-only — non-admin clients are blocked in UI and here.
    if (!isAdmin()) { var deny = t('importAdminOnly'); toast('🔒 ' + deny, 'warn', 3600); return { ok: false, error: 'Admin-only', localizedError: deny }; }
    var r = M.importSave(text);
    if (!r.ok) { var le = localizeSaveError(r.error); toast(tr('Import failed: ', '가져오기 실패: ') + le, 'err', 3600); r.localizedError = le; return r; }
    G.backupSlot = JSON.parse(JSON.stringify(G.state));
    G.state = r.state; G.state.device = deviceObj(); G.state.ip = G.ip || '';
    recompute(); applyTheme(); renderAll(); saveLocal();
    toast(tr('Save imported', '저장 가져오기 완료') + (r.warnings && r.warnings.length ? ' (' + r.warnings.map(localizeSaveError).join('; ') + ')' : ''), 'ok', 3600);
    if (G.modal === 'data') renderModalBody();
    return r;
  }
  function rollbackBackup() {
    // Restoring the 1-slot backup overwrites the save on the next sync → ADMIN-only like import.
    if (!isAdmin()) { toast('🔒 ' + t('importAdminOnly'), 'warn', 3600); return false; }
    if (!G.backupSlot) { toast(tr('No rollback backup yet', '되돌릴 백업이 아직 없습니다'), 'warn'); return false; }
    var cur = JSON.parse(JSON.stringify(G.state));
    G.state = M.normalizeState(G.backupSlot); G.backupSlot = cur;
    recompute(); applyTheme(); renderAll(); saveLocal();
    toast('↩️ ' + tr('Rolled back to the 1-slot backup (current state saved as the new backup)', '1슬롯 백업으로 되돌렸습니다 (현재 상태는 새 백업으로 저장됨)'), 'ok');
    if (G.modal === 'data') renderModalBody();
    return true;
  }
  /* #196 salted SHA-256 reset code + #197 brute-force backoff */
  function resetWaitMinutes() { var v = Number(G.settings && G.settings.resetWaitMinutes); return (v >= 1 && v <= 1440) ? v : 30; }
  function setResetCode(code) {
    code = String(code || '').trim(); if (code.length < 4) { toast(tr('Reset code must be at least 4 characters', '리셋 코드는 4자 이상이어야 합니다'), 'warn'); return Promise.resolve(false); }
    var salt = M.randomSalt();
    return M.resetCodeHash(code, salt).then(function (h) {
      G.state.resetCodeSalt = salt; G.state.resetCodeHash = h; G.state.resetLockUntil = 0; markDirty(); saveLocal();
      toast('🛡️ ' + tr('Reset code set (making or typing a code never erases progress)', '리셋 코드가 설정되었습니다 (코드를 만들거나 입력해도 진행도는 지워지지 않습니다)'), 'ok');
      if (G.modal === 'data') renderModalBody(); return true;
    });
  }
  function enterResetCode(code) {
    var now = nowMs();
    if (G.resetBackoffUntil && now < G.resetBackoffUntil) { toast('⏳ ' + tr('Too many attempts — wait ' + Big.fmtClock(G.resetBackoffUntil - now), '시도가 너무 많습니다 — ' + Big.fmtClock(G.resetBackoffUntil - now) + ' 후 다시 시도'), 'warn'); return Promise.resolve(false); }
    var input = String(code || '').trim();
    function check(h) {
      if (G.state.resetCodeHash && h === G.state.resetCodeHash) {
        G.resetCodeOkUntil = now + 5 * 60000; G.resetFails = 0; G.resetBackoffUntil = 0;
        toast('✅ ' + tr('Reset code accepted for 5 minutes', '리셋 코드 인증됨 (5분 유효)'), 'ok');
        if (G.modal === 'data') renderModalBody(); return true;
      }
      G.resetFails = (G.resetFails || 0) + 1;
      if (G.resetFails >= 3) { G.resetBackoffUntil = now + Math.min(300000, 5000 * Math.pow(2, G.resetFails - 3)); toast('❌ ' + tr('Wrong reset code — backing off ' + Math.round((G.resetBackoffUntil - now) / 1000) + ' s', '리셋 코드 불일치 — ' + Math.round((G.resetBackoffUntil - now) / 1000) + '초 대기'), 'err'); }
      else toast('❌ ' + tr('Wrong reset code', '리셋 코드가 올바르지 않습니다'), 'err');
      return false;
    }
    // legacy (unsalted fnv) hashes from older saves are still accepted once
    if (!G.state.resetCodeSalt && G.state.resetCodeHash) return Promise.resolve(check(M.legacyResetCodeHash(input)));
    return M.resetCodeHash(input, G.state.resetCodeSalt || 'nosalt').then(check);
  }
  function requestForgotReset() {
    G.state.resetLockUntil = nowMs() + resetWaitMinutes() * 60000; markDirty(); saveLocal();
    toast('⏳ ' + tr('Forgot your code? Erase will be available after a ' + resetWaitMinutes() + '-minute wait.', '코드를 잊었나요? ' + resetWaitMinutes() + '분 대기 후에 초기화할 수 있습니다.'), 'warn', 3600);
    if (G.modal === 'data') renderModalBody();
  }

  function resetLockRemaining() { return Math.max(0, (G.state.resetLockUntil || 0) - nowMs()); }
  function canEraseNow() {
    if (!G.state.resetCodeHash) return true;
    if (resetLockRemaining() > 0) return false;
    return !!(G.resetCodeOkUntil && G.resetCodeOkUntil > nowMs());
  }
  function eraseProgress() {
    // 2-second hold required by the UI (#btnHoldErase); this is the actual action
    G.backupSlot = JSON.parse(JSON.stringify(G.state));
    var fresh = M.defaultState();
    fresh.settings = G.state.settings; fresh.device = deviceObj(); fresh.ip = G.state.ip;
    fresh.resetCodeHash = ''; fresh.lastLoginDate = G.state.lastLoginDate; fresh.dailyStreak = G.state.dailyStreak;
    G.state = fresh; recompute(); applyTheme(); renderAll(); saveLocal();
    S.logAccess(G.user && G.user.uid, G.user && G.user.email, G.role, 'reset', 'progress erased', G.ip, deviceStr());
    toast('🗑️ ' + tr('Progress erased. A safety backup was kept (Rollback restores it).', '진행도가 초기화되었습니다. 안전 백업이 보관되어 있습니다 (되돌리기로 복원 가능).'), 'warn', 3600);
    if (G.modal === 'data') renderModalBody();
    return true;
  }

  function setSetting(key, value) {
    var st = G.state.settings;
    if (key === 'lowPower') { applyLowPower(!!value); }
    else if (key === 'i18n') {
      st.i18n = value === 'ko' ? 'ko' : 'en';
      G.accountLang = st.i18n; G.authLang = st.i18n;
      try { localStorage.setItem('clicker_lang_v1', st.i18n); } catch (e0) {}
      applyI18n(); renderAll();
      // persist the choice to BOTH localStorage (below) and Firebase RTDB (users/{uid}/lang + save settings.i18n)
      if (G.user && !G.guest) {
        S.set('users/' + G.user.uid + '/lang', st.i18n).catch(function () {});
        doSync('lang');
      }
    }
    else if (key === 'notation') st.notation = ['short', 'sci', 'full', 'ko'].indexOf(value) >= 0 ? value : 'short';
    else if (key === 'sound') st.sound = ['thock', 'click', 'retro', 'silent', 'mechanical', 'laser', 'typewriter', 'bubble', 'drop'].indexOf(value) >= 0 ? value : 'thock';
    else if (key === 'keybind') { var kb = String(value || 'Space').slice(0, 20) || 'Space'; if (kb === 'Enter' || kb === 'Escape' || kb === 'Tab') { toast(tr('That key is reserved — choose another.', '그 키는 사용할 수 없습니다 — 다른 키를 선택하세요.'), 'warn'); kb = st.keybind; } st.keybind = kb; }
    else if (key === 'particles') st.particles = !!value;
    else if (key === 'haptics') st.haptics = !!value;
    else if (key === 'skin') st.skin = ['classic', 'neon', 'gold', 'pixel', 'glass', 'rainbow'].indexOf(value) >= 0 ? value : 'classic';
    else if (key === 'spacebarSize') st.spacebarSize = ['compact', 'normal', 'giant'].indexOf(value) >= 0 ? value : 'normal';
    else if (key === 'fontScale') st.fontScale = clamp(Math.round(Number(value) || 100), 90, 120);
    else if (key === 'handedness') st.handedness = value === 'left' ? 'left' : 'right';
    else if (key === 'reduceMotion') st.reduceMotion = !!value;
    else if (key === 'dualKey') st.dualKey = !!value;
    else if (key === 'autoBuyReservePct') st.autoBuyReservePct = clamp(Math.round(Number(value) || 0), 0, 90);
    else if (key === 'volClick' || key === 'volUi' || key === 'volFanfare') st[key] = clamp(Number(value) || 0, 0, 1);
    else if (key === 'anonymous') st.anonymous = !!value;
    else if (key === 'accentHue') st.accentHue = clamp(Math.round(Number(value) || 0), 0, 360);
    else if (key === 'shopCompact') st.shopCompact = !!value;
    else if (key === 'notifySound') { st.notifySound = !!value; if (st.notifySound && 'Notification' in window && window.Notification.permission === 'default') { try { Notification.requestPermission(); } catch (e1) {} } }
    else if (key === 'mute1h') { st.muteUntil = value ? nowMs() + 3600000 : 0; toast(value ? tr('🔇 Muted for 1 hour', '🔇 1시간 음소거') : tr('🔊 Unmuted', '🔊 음소거 해제'), ''); }
    else if (key === 'guideDone') st.guideDone = !!value;
    markDirty(); afterPurchase(); applyTheme(); saveLocal();
    if (G.modal === 'data') renderModalBody();
  }

  /* ══════════════════════════════════════════════════════════════════════
     MODALS
     ══════════════════════════════════════════════════════════════════════ */
  function openModal(id, title, bodyHtml) {
    G.modal = id; G.modalTitle = title || '';
    $('modalTitle').textContent = title || '';
    $('modalBody').innerHTML = bodyHtml || '';
    $('modalOverlay').classList.remove('hidden');
    if (id === 'data') renderModalBody();
  }
  function closeModal() { G.modal = null; $('modalOverlay').classList.add('hidden'); $('modalBody').innerHTML = ''; syncMobNavActive(); }
  function refreshModalDynamic() {
    if (!G.modal) return;
    if (G.modal === 'data') renderDataDynamicBits();
    if (G.modal === 'prestige') renderPrestigeDynamic();
    if (G.modal === 'calendar') { var el = $('calClaimBtn'); if (el) el.disabled = (G.state.calendarClaimDate === M.todayStr(nowMs(), streakTz())); }
    if (G.modal === 'cpsTest') updateCpsTestLive();
    if (G.modal === 'goal') { var g = $('goalEta'); if (g) g.textContent = goalEtaText(); }
    if (G.modal === 'pet') { var l = $('petInfo'); if (l) l.textContent = petInfoText(); }
  }
  function renderModalBody() {
    var id = G.modal; if (!id) return;
    switch (id) {
      case 'tasks': return renderTasksModal();
      case 'themes': return renderThemesModal();
      case 'epics': return renderEpicsModal();
      case 'stats': return renderStatsModal();
      case 'data': return renderDataModal();
      case 'board': return renderBoardModal();
      case 'gifts': return renderGiftsModal();
      case 'prestige': return renderPrestigeModal();
      case 'changelog': return renderChangelogModal();
      case 'more': return renderMoreModal();
      case 'synergy': return renderSynergyModal();
      case 'collection': return renderCollectionModal();
      case 'challenges': return renderChallengesModal();
      case 'pet': return renderPetModal();
      case 'calendar': return renderCalendarModal();
      case 'museum': return renderMuseumModal();
      case 'poll': return renderPollModal();
      case 'cpsTest': return renderCpsTestModal();
      case 'hotkeys': return renderHotkeysModal();
      case 'inbox': return renderInboxModal();
      case 'redeem': return renderRedeemModal();
      case 'friends': return renderFriendsModal();
      case 'tournaments': return renderTournamentModal();
      case 'halloffame': return renderHallOfFameModal();
      case 'wrapped': return renderWrappedModal();
      case 'feedback': return renderFeedbackModal();
      case 'rules': return renderRulesModal();
      case 'privacy': return renderPrivacyModal();
      case 'glossary': return renderGlossaryModal();
      case 'duel': return renderDuelModal();
      case 'goal': return renderGoalModal();
      case 'showcase': return renderShowcaseModal();
      default: return;
    }
  }
  /* tasks modal */
  function goalLabel(goalType) { var k = 'goal' + goalType.charAt(0).toUpperCase() + goalType.slice(1); var v = t(k); return v === k ? goalType.replace(/([A-Z])/g, ' $1') : v; }
  function pinnedTaskId() { try { return localStorage.getItem('clicker_task_pin_v1') || ''; } catch (e) { return ''; } }
  function pinTask(id) { try { if (pinnedTaskId() === id) localStorage.removeItem('clicker_task_pin_v1'); else localStorage.setItem('clicker_task_pin_v1', id); } catch (e) { } renderTaskChip(); if (G.modal === 'tasks') renderTasksModal(); }
  function renderTaskChip() {
    var el = $('taskPinChip'); if (!el) return;
    var id = pinnedTaskId(); if (!id) { el.classList.add('hidden'); return; }
    var tk = window.TASKS_MAP[id] || (G.customTasks || {})[id]; if (!tk) { el.classList.add('hidden'); return; }
    var pr = window.TASKS_MAP[id] ? M.taskProgress(tk, G.state, G.derived, G.session) : { ratio: Math.min(1, (G.state.lifetimeScore || 0) / Math.max(1, tk.target || 1)), value: G.state.lifetimeScore, goal: tk.target };
    el.innerHTML = '📌 ' + (window.TASKS_MAP[id] ? esc(L(tk)) : esc(tk.nameEn || tk.name)) + ' — ' + (pr.ratio * 100).toFixed(0) + '%<div class="chipTrack"><div style="width:' + (pr.ratio * 100).toFixed(1) + '%"></div></div>';
    el.classList.remove('hidden');
  }
  function renderTasksModal() {
    var tab = G.tabs.tasks || 'regular';
    var tabs = [['regular', t('tabRegular')], ['limited', t('tabLimited')], ['repeatable', t('tabRepeatable')], ['weekly', tr('Weekly', '주간')]];
    var html = '<div class="tabs">' + tabs.map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-task-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('') +
      '<button type="button" class="btn small btn-primary" id="btnClaimAll" style="margin-left:auto">' + t('claimAll') + '</button></div>';
    if (tab === 'weekly') {
      var wkLeft = 7 * 86400000 - (((nowMs() - 4 * 86400000) % (7 * 86400000)));
      html += '<p class="muted" style="font-size:12px">🗓️ ' + tr('Weekly quests reset every Monday (UTC). Session clicks this week: ', '주간 퀘스트는 매주 월요일(UTC) 초기화됩니다. 이번 주 세션 클릭: ') + Math.max(0, (G.state.totalManualClicks || 0) - (G.state.weekClicks0 || 0)) + ' · ' + tr('playtime ', '플레이 시간 ') + Big.fmtDuration(Math.max(0, (G.state.playtimeSeconds || 0) - (G.state.weekPlay0 || 0)) * 1000) + '</p>';
    }
    var list = window.TASKS.filter(function (tk) { return tk.category === tab && (taskAvailable(tk) || (G.state.tasks[tk.id] && G.state.tasks[tk.id].claimed >= 1)); });
    if (!list.length) html += '<p class="muted">' + t('noTasks') + '</p>';
    var pinId = pinnedTaskId();
    list.forEach(function (tk) {
      var st = taskState(tk); var pr = M.taskProgress(tk, G.state, G.derived, G.session);
      var ready = taskClaimReady(tk);
      var cd = taskCooldownLeft(tk);
      var claimedOnce = st.claimed >= 1 && tk.category !== 'repeatable' && tk.category !== 'weekly';
      var btn = '';
      var repeatable = tk.category === 'repeatable' || tk.category === 'weekly';
      if (repeatable) btn = '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + tk.id + '"' + (ready ? '' : ' disabled') + '>' + (cd > 0 ? tr('Next in ', '다음 보상까지 ') + Big.fmtClock(cd) : (ready ? t('claim') : (pr.ratio * 100).toFixed(0) + '%')) + '</button>';
      else if (claimedOnce) btn = '<button type="button" class="btn small" disabled>' + t('claimed') + '</button>';
      else btn = '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + tk.id + '"' + (ready ? '' : ' disabled') + '>' + (ready ? tr('Claim Now!', '지금 받기!') : (pr.ratio * 100).toFixed(0) + '%') + '</button>';
      html += '<div class="taskRow"><div class="tIco">' + tk.icon + '</div><div class="tMain"><div class="tName">' + esc(L(tk)) + (tk.expiresAt ? ' <span class="pill">' + t('taskLimitedPill') + '</span>' : '') +
        (repeatable && st.claimed >= 1 ? ' <span class="pill">' + tr('done ×' + st.claimed, '완료 ×' + st.claimed) + '</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(goalLabel(tk.goalType)) + ' ' + f(pr.value) + ' / ' + f(pr.goal) + ' · ' + t('rewardLabel') + ': ' + esc(rewardText(tk.rewardType, tk.rewardValue)) + '</div>' +
        '<div class="progBar"><div style="width:' + (pr.ratio * 100).toFixed(1) + '%"></div></div></div>' +
        '<button type="button" class="btn small pinBtn' + (pinId === tk.id ? ' active' : '') + '" data-pin-task="' + tk.id + '" title="' + tr('Pin progress to the top bar', '진행률 상단 고정') + '">📌</button>' + btn + '</div>';
    });
    // admin-created custom tasks
    var cts = Object.keys(G.customTasks || {}).map(function (k) { return G.customTasks[k]; }).filter(function (t) { return t && t.deleted !== true && t.active !== false; });
    if (cts.length) {
      html += '<h4>✨ ' + t('adminTasks') + '</h4>';
      cts.forEach(function (t) {
        var st = taskState(t); var ready = customTaskClaimReady(t);
        var metric = t.metric || 'lifetimeScore';
        var val = metric === 'clicks' ? (G.state.totalManualClicks || 0) : (metric === 'score' ? G.state.score : (metric === 'stardust' ? (G.state.lifetimeStardust || 0) : (metric === 'streak' ? G.state.dailyStreak : (metric === 'ownedTotal' ? G.derived.ownedCount : (metric === 'epics' ? G.derived.epicsCount : G.state.lifetimeScore)))));
        var prog = Math.min(1, val / Math.max(1, t.target || 1));
        var cd2 = t.cooldownSec && st.lastClaimedAt ? Math.max(0, st.lastClaimedAt + t.cooldownSec * 1000 - nowMs()) : 0;
        html += '<div class="taskRow"><div class="tIco">' + esc(t.icon || '🏁') + '</div><div class="tMain"><div class="tName">' + esc((lang() === 'ko' && t.nameKo) ? t.nameKo : (t.nameEn || t.name)) + (t.kind === 'tournament' ? ' <span class="pill">' + t('taskTournamentPill') + '</span>' : '') + (t.cooldownSec ? ' <span class="pill">⏳ ' + (t.cooldownSec >= 3600 ? Math.round(t.cooldownSec / 3600) + 'h' : Math.round(t.cooldownSec / 60) + 'm') + '</span>' : '') + '</div>' +
          '<div class="tDesc">' + esc((lang() === 'ko' && t.descKo ? t.descKo : (t.descEn || t.description || ''))) + ' · ' + t('targetLabel') + ' ' + f(t.target) + ' · ' + t('rewardLabel') + ': ' + esc(rewardText(t.rewardType, t.rewardValue)) + '</div>' +
          '<div class="progBar"><div style="width:' + (prog * 100).toFixed(1) + '%"></div></div></div>' +
          '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + esc(t.id) + '"' + (ready ? '' : ' disabled') + '>' + (cd2 > 0 ? Big.fmtClock(cd2) : (st.claimed >= 1 ? t('claimed') : (ready ? t('claim') : (prog * 100).toFixed(0) + '%'))) + '</button></div>';
      });
    }
    $('modalBody').innerHTML = html;
  }

  /* themes modal */
  function renderThemesModal() {
    var tab = G.tabs.themes || 'owned';
    var tabs = [['owned', t('tabOwned')], ['shop', t('tabShop')], ['task', t('tabTask')], ['admin', t('tabAdmin')]];
    var fav = favoriteThemeIds();
    var html = '<div class="tabs">' + tabs.map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-theme-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<p class="muted" style="font-size:12px">' + t('themesNote') + '</p>';
    // #385 accent hue slider — unlocked after first Prestige
    if ((G.state.prestiges || 0) >= 1) {
      html += '<div class="accentRow"><label for="accentHue">🌈 ' + tr('Accent hue shift', '강조 색상 색조 이동') + ' <b id="accentHueVal">' + (G.state.settings.accentHue || 0) + '°</b></label>' +
        '<input type="range" id="accentHue" min="0" max="360" step="5" value="' + (G.state.settings.accentHue || 0) + '" class="hueSlider"></div>';
    }
    if (tab === 'owned') {
      var ownedCount = window.THEMES.filter(function (th) { return themeOwned(th.id); }).length;
      html += '<div class="galleryStrip"><span>🖼️ ' + tr('Gallery: ', '갈러리: ') + ownedCount + '/' + window.THEMES.length + '</span><span class="muted">★ ' + tr('favorites float to the top', '즐겨찾기는 위로 올라갑니다') + '</span></div>';
    }
    var list = window.THEMES.filter(function (th) {
      if (tab === 'owned') return themeOwned(th.id);
      if (tab === 'shop') return th.source === 'shop';
      if (tab === 'task') return th.source === 'task';
      if (tab === 'admin') return th.source === 'admin';
      return false;
    });
    if (tab === 'owned') list = list.slice().sort(function (a, b) { return (fav[b.id] ? 1 : 0) - (fav[a.id] ? 1 : 0); });
    if (!list.length) html += '<p class="muted">' + t('noThemes') + '</p>';
    list.forEach(function (th) {
      var owned = themeOwned(th.id); var eq = G.state.themes.equipped === th.id;
      var bonus = themeBonusOf(th);
      var v = th.vars; var sw = 'background:linear-gradient(135deg,' + v.bg1 + ',' + v.bg2 + ');border:2px solid ' + v.accent + ';';
      var action = '';
      if (eq) action = '<span class="pill">' + t('equippedPill') + '</span>';
      else if (owned) action = '<button type="button" class="btn small btn-primary" data-equip-theme="' + th.id + '">' + t('equip') + '</button>';
      else if (th.source === 'shop') {
        var cur = th.currency === 'stardust' ? G.state.stardust : G.state.score;
        action = '<button type="button" class="btn small btn-primary" data-buy-theme="' + th.id + '"' + (cur >= th.cost ? '' : ' disabled') + '>' + tr('Buy — ', '구매 — ') + f(th.cost) + (th.currency === 'stardust' ? ' ✨' : '') + '</button>';
      } else if (th.source === 'task') action = '<a class="btn small" data-open="tasks">' + t('viewTasks') + '</a>';
      else action = '<span class="pill">' + t('adminOnly') + '</span>';
      html += '<div class="themeRow' + (eq ? ' equippedRow' : '') + (owned ? '' : ' lockedTheme') + '"><div class="tIco" style="border-radius:12px;' + sw + 'width:46px;height:40px"></div>' +
        '<div class="tMain"><div class="tName">' + th.icon + ' ' + esc(L(th)) + (owned ? '' : ' 🔒') + ' <span class="pill">+' + Math.round(bonus * 100) + '% CPS</span>' + (th.custom ? ' <span class="pill">' + tr('custom', '커스텀') + '</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(themeDesc(th)) + '</div></div>' +
        '<button type="button" class="btn small favBtn' + (fav[th.id] ? ' active' : '') + '" data-fav-theme="' + th.id + '" title="' + tr('Favorite', '즐겨찾기') + '">' + (fav[th.id] ? '★' : '☆') + '</button>' + action + '</div>';
    });
    $('modalBody').innerHTML = html;
  }
  function themeDesc(th) {
    if (th.descEn) return th.descEn;
    if (th.id === 'default') return tr('Your starting room.', '기본으로 주어지는 방입니다.');
    var name = L(th);
    return tr(name + ' theme — cosmetic background & spacebar skin.', name + ' 테마 — 꾸미기 배경과 스페이스바 스킨.');
  }

  /* epics modal */
  function renderEpicsModal() {
    var html = '<p class="muted" style="font-size:12.5px">🏆 <b>' + t('epics') + '</b> — ' + tr('one-time milestone purchases. Each is permanent (kept through Prestige) and multiplies ALL CPS forever.', '1회성 마일스톤 구매입니다. 영구 적용(환생 유지)되며 모든 CPS에 영원히 곱해집니다.') + '</p>';
    var affordable = 0;
    window.EPICS.forEach(function (e) {
      var got = G.state.epics[e.id]; var can = !got && e.cost <= G.state.score;
      if (can) affordable++;
      html += '<div class="epicRow' + (got ? ' owned' : '') + '"><div class="eIco">' + e.icon + '</div><div class="eMain"><div class="tName">' + esc(L(e)) + ' <span class="pill">×' + e.mult + ' ALL CPS</span>' + (got ? ' <span class="pill pill-gold">' + tr('UNLOCKED ', '해금 ') + new Date(got).toLocaleDateString() + '</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(tr(e.desc, e.descKo || e.desc)) + '</div></div>' +
        (got ? '' : '<button type="button" class="btn small ' + (can ? 'btn-gold' : '') + '" data-buy-epic="' + e.id + '"' + (can ? '' : ' disabled') + '>' + tr('Buy — ', '구매 — ') + f(e.cost) + '</button>') + '</div>';
    });
    html += '<button type="button" class="btn btn-gold btn-block" id="btnBuyAllEpics"' + (affordable ? '' : ' disabled') + '>' + tr('Buy all affordable epics (' + affordable + ')', '구매 가능한 에픽 모두 구매 (' + affordable + ')') + '</button>';
    $('modalBody').innerHTML = html;
  }

  /* stats modal */
  function sparkline() {
    var pts = G.history && G.history.length > 1 ? G.history : [G.state.lifetimeScore];
    var w = 320, h = 64; var max = Math.max.apply(null, pts), min = Math.min.apply(null, pts);
    var range = max - min || 1;
    var path = pts.map(function (v, i) { var x = (i / Math.max(1, pts.length - 1)) * w; var y = h - ((v - min) / range) * (h - 6) - 3; return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1); }).join(' ');
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="64" preserveAspectRatio="none"><path d="' + path + '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/></svg>';
  }
  function rhythmBars() {
    var nowSec = Math.floor(nowMs() / 1000);
    var bars = '';
    for (var s = nowSec - 19; s <= nowSec; s++) {
      var v = (G.session.clickBuckets && G.session.clickBuckets[s]) || 0;
      var hgt = Math.min(100, v * 12);
      bars += '<div class="rhythmBar" style="height:' + Math.max(2, hgt) + '%" title="' + v + ' clicks"></div>';
    }
    return '<div class="rhythmChart">' + bars + '</div>';
  }
  function earnedBreakdown() {
    var e = G.state.earned || {};
    var keys = [['manual', tr('Manual clicks', '수동 클릭')], ['auto', tr('Auto CPS', '자동 CPS')], ['offline', tr('Offline', '오프라인')], ['gift', tr('Gifts', '선물')], ['task', tr('Tasks', '과제')], ['event', tr('Events', '이벤트')]];
    var total = 0; keys.forEach(function (k) { total += Number(e[k[0]] || 0) || 0; });
    if (!(total > 0)) return '';
    return '<div class="earnedBars">' + keys.map(function (k) {
      var v = Number(e[k[0]] || 0) || 0; var pct = (v / total) * 100;
      return '<div class="earnedRow"><span class="earnedLbl">' + k[1] + '</span><div class="earnedTrack"><div style="width:' + pct.toFixed(1) + '%"></div></div><span class="earnedVal">' + pct.toFixed(1) + '% · ' + f(v) + '</span></div>';
    }).join('') + '</div>';
  }
  function renderStatsModal() {
    var s = G.state, d = G.derived;
    var cbStats = cpsBestsObj();
    var sessSec = Math.max(1, (nowMs() - G.session.startAt) / 1000);
    var secrets = (window.ACHIEVEMENTS || []).filter(function (a) { return a.secret === true; });
    var secretsFound = secrets.filter(function (a) { return s.achievements[a.id]; }).length;
    var totalAch = window.ACHIEVEMENTS.length + Object.keys(G.customAch || {}).filter(function (k) { return G.customAch[k] && G.customAch[k].deleted !== true; }).length;
    var gotAch = Object.keys(s.achievements || {}).filter(function (k) { return s.achievements[k]; }).length;
    var html = '<div class="statGrid">' +
      tile(t('statSessionScore'), f(G.session.sessionScore)) + tile(t('statLifetimeScore'), f(s.lifetimeScore)) + tile(t('statScoreCurrent'), f(s.score)) +
      tile(t('statSessionClicks'), String(G.session.clicks)) + tile(t('statLifetimeClicks'), String(s.totalManualClicks)) +
      tile(t('statPeakManualCps'), f(s.peakManualCPS)) + tile(t('statBest10sBurst'), f(s.best10sBurstCPS)) +
      tile(t('statAvgCpsSession'), f(G.session.sessionScore / sessSec)) + tile(t('statPlaytime'), Big.fmtDuration(s.playtimeSeconds * 1000)) + tile(t('statPrestiges'), String(s.prestiges || 0)) +
      tile(tr('Best combo', '최고 콤보'), String(s.bestCombo || 0)) + tile(tr('Supernovas', '초신성'), String(s.supernovas || 0)) +
      '</div>' +
      '<h4>🏆 ' + tr('CPS Mini-Test records', 'CPS 미니 테스트 기록') + '</h4>' +
      '<div class="cpsBests"><span>10s <b>' + (cbStats.s10 || 0) + '</b> cps</span><span>30s <b>' + (cbStats.s30 || 0) + '</b> cps</span><span>60s <b>' + (cbStats.s60 || 0) + '</b> cps</span>' +
      '<button type="button" class="btn small btn-primary" data-open="cpsTest">⚡ ' + tr('Run CPS test', 'CPS 테스트 하기') + '</button></div>' +
      '<h4>🥁 ' + tr('Click rhythm (last 20 s)', '클릭 리듬 (최근 20초)') + '</h4>' + rhythmBars() +
      earnedBreakdown() +
      '<h4>📈 ' + t('statsTrend') + '</h4>' + sparkline() +
      '<h4>🏆 ' + t('statsSpeedrunTitle') + ' <span class="muted" style="font-weight:400;font-size:12px">' + t('statsSpeedrunSub') + '</span></h4>' +
      '<table class="runTable"><thead><tr><th>' + t('thScore') + '</th><th class="num">' + t('thPbSplit') + '</th><th class="num">' + t('thLive') + '</th></tr></thead><tbody>';
    window.SPEEDRUN_GOALS.forEach(function (g) {
      var pb = s.splits[g.key]; var reached = s.lifetimeScore >= g.value;
      html += '<tr><td>' + g.key + (g.target ? ' <span class="pill pill-gold">' + t('oneHourTarget') + '</span>' : '') + '</td><td class="num">' + (pb ? Big.fmtDuration(pb) : '—') + '</td><td class="num">' + (reached ? '✓' : ((s.lifetimeScore / g.value * 100).toFixed(1) + '%')) + '</td></tr>';
    });
    html += '</tbody></table>';
    // achievements (secret ones stay hidden until unlocked)
    html += '<h4>🎖️ ' + t('achievementsTitle') + ' (' + gotAch + '/' + totalAch + ') <span class="pill">🤫 ' + tr('secrets ', '비밀 업적 ') + secretsFound + '/' + secrets.length + '</span></h4>';
    window.ACHIEVEMENTS.forEach(function (a) {
      var got = !!s.achievements[a.id];
      if (a.secret && !got) {
        html += '<div class="achRow locked"><span>❓</span><span style="flex:1">' + tr('Secret achievement — keep playing to discover it', '비밀 업적 — 계속 플레이하며 발견해 보세요') + '</span></div>';
        return;
      }
      var val = Math.min(a.value, M.taskValue(a.type, s, d, G.session)); var ratio = Math.max(0, Math.min(1, val / a.value));
      html += '<div class="achRow' + (got ? '' : ' locked') + '"><span>' + a.icon + '</span><span style="flex:1">' + esc(L(a)) + ' — ' + esc(a.secret ? tr('Secret', '비밀') : goalLabel(a.type)) + ' ' + f(val) + '/' + f(a.value) + '</span>' + (got ? '<span class="pill">✓ ' + new Date(s.achievements[a.id]).toLocaleDateString() + '</span>' : '<div class="progBar" style="width:120px"><div style="width:' + (ratio * 100) + '%"></div></div>') + '</div>';
    });
    // custom achievements (admin-created)
    Object.keys(G.customAch || {}).forEach(function (id) {
      var a = G.customAch[id]; if (!a || a.deleted === true) return;
      var got2 = !!s.achievements['ca-' + id];
      var val2 = a.metric === 'clicks' ? (s.totalManualClicks || 0) : (a.metric === 'score' ? s.score : (a.metric === 'ownedTotal' ? d.ownedCount : (a.metric === 'streak' ? s.dailyStreak : (a.metric === 'stardust' ? s.lifetimeStardust : (a.metric === 'epics' ? d.epicsCount : s.lifetimeScore)))));
      var ratio2 = Math.max(0, Math.min(1, val2 / Math.max(1, a.target)));
      html += '<div class="achRow' + (got2 ? '' : ' locked') + '"><span>' + esc(a.icon || '🏅') + '</span><span style="flex:1">' + esc((lang() === 'ko' && a.nameKo) ? a.nameKo : a.nameEn) + ' — ' + esc((lang() === 'ko' && a.descKo) ? a.descKo : (a.descEn || '')) + ' ' + f(Math.min(val2, a.target)) + '/' + f(a.target) + '</span>' + (got2 ? '<span class="pill">✓</span>' : '<div class="progBar" style="width:120px"><div style="width:' + (ratio2 * 100) + '%"></div></div>') + '</div>';
    });
    // run log
    var runs = Object.keys(s.runs || {}).map(function (k) { return s.runs[k]; }).sort(function (a, b) { return b.at - a.at; }).slice(0, 10);
    html += '<h4>🗂️ ' + tr('Run log', '런 기록') + '</h4>' + (runs.length ? '<table class="runTable"><thead><tr><th>' + t('thWhen') + '</th><th class="num">' + t('thScore') + '</th><th class="num">' + t('thCps') + '</th><th>' + t('thMode') + '</th></tr></thead><tbody>' + runs.map(function (r) { return '<tr><td>' + new Date(r.at).toLocaleString() + '</td><td class="num">' + f(r.score) + '</td><td class="num">' + f(r.cps) + '</td><td>' + esc(tr(r.mode, ({ session: '세션', prestige: '환생', normal: '일반' })[r.mode] || r.mode)) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">' + t('noRuns') + '</p>');
    // benchmark
    html += '<h4>🌍 ' + t('statsBenchmarkTitle') + '</h4><table class="runTable"><thead><tr><th>' + t('thMilestone') + '</th><th>' + t('thYourPosition') + '</th></tr></thead><tbody>' +
      [[1e3, 'tierBeginner'], [1e6, 'tierInvestor'], [1e9, 'tierTycoon'], [1e12, 'tierMogul'], [1e15, 'tierMagnate'], [1e18, 'tierCosmic'], [1e21, 'tierStardust'], [1e24, 'tierDeepsea']].map(function (x) {
        return '<tr><td>' + f(x[0]) + ' · ' + t(x[1]) + '</td><td>' + (s.lifetimeScore >= x[0] ? t('reached') : '🔒 ' + ((s.lifetimeScore / x[0]) * 100).toFixed(2) + '%') + '</td></tr>';
      }).join('') + '</tbody></table>';
    // share card
    var top = window.CATALOG.filter(function (c) { return (s.owned[c.id] || 0) > 0; }).sort(function (a, b) { return (b.cps * (s.owned[b.id] || 0)) - (a.cps * (s.owned[a.id] || 0)); })[0];
    var pname = (G.profile && G.profile.displayName) || tr('Player', '플레이어');
    var shareTxt = tr('⌨️ SPACEBAR CLICKER — ', '⌨️ 스페이스바 클리커 — ') + pname + '\n' +
      tr('Lifetime: ', '누적: ') + f(s.lifetimeScore) + ' · ' + tr('Auto CPS: ', '자동 CPS: ') + f(d.autoCPS) + ' · ' + tr('Manual CPS: ', '수동 CPS: ') + f(d.manualCPS) + '\n' +
      tr('Epics: ', '에픽: ') + d.epicsCount + '/9 · ' + tr('Prestiges: ', '환생: ') + (s.prestiges || 0) + ' · ' + tr('Stardust: ', '스타더스트: ') + f(s.stardust || 0) + '\n' +
      tr('Favorite helper: ', '최애 도우미: ') + (top ? (top.icon + ' ' + L(top) + ' ×' + s.owned[top.id]) : '—') + '\n' +
      tr('Clicker_Game challenge code: ', 'Clicker_Game 챌린지 코드: ') + btoa(JSON.stringify({ u: (G.profile && G.profile.displayName) || 'Player', l: s.lifetimeScore, s: s.stardust || 0 })).replace(/=+$/, '');
    html += '<h4>📤 ' + t('shareCardTitle') + '</h4><textarea readonly id="shareCard" rows="6" style="font-size:12px">' + esc(shareTxt) + '</textarea>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' +
      '<button type="button" class="btn small btn-primary" id="btnCopyShare">' + t('copySummary') + '</button>' +
      '<button type="button" class="btn small" id="btnCopyReplay">📋 ' + tr('Copy replay summary', '리플레이 요약 복사') + '</button>' +
      '<button type="button" class="btn small" id="btnDownloadCard">🖼️ ' + tr('Download stat card (PNG)', '스탯 카드 다운로드 (PNG)') + '</button>' +
      '<button type="button" class="btn small" data-open="wrapped">🎁 ' + tr('Clicker Wrapped', '클리커 결산') + '</button>' +
      '</div>' +
      '<p class="muted" style="font-size:11.5px;margin-top:8px">🔒 <b>' + tr('Fair-play seal', '공정 플레이 인장') + '</b> — ' + tr('every save is validated by strict server rules; no cloud functions, no paid services, no injected scripts.', '모든 저장은 엄격한 서버 규칙으로 검증됩니다. 클라우드 함수, 유료 서비스, 주입 스크립트 없음.') + ' <a data-open="rules">' + tr('Rules', '규칙') + '</a></p>';
    $('modalBody').innerHTML = html;
  }
  function tile(k, v) { return '<div class="statTile"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>'; }

  /* data modal */
  function resetStatusText() {
    var s = G.state; var lockLeft = resetLockRemaining();
    if (!s.resetCodeHash) return '';
    if (lockLeft > 0) return tr('Forgot-code wait: ', '코드 분실 대기: ') + Big.fmtClock(lockLeft);
    if (canEraseNow()) return tr('Code verified — you may erase.', '코드 인증됨 — 초기화할 수 있습니다.');
    return tr('Enter your reset code or choose "Forgot code?" — salted SHA-256 protected.', '리셋 코드를 입력하거나 "코드 분실?"을 선택하세요 — 솔트 적용 SHA-256 보호.');
  }
  function soundPackLabel(pk) {
    if (pk.unlock) {
      var ok = !!((G.state.achievements || {})[pk.unlock]) || pk.id === 'laser' && (G.state.totalManualClicks || 0) >= 1000 || pk.id === 'typewriter' && (G.state.totalManualClicks || 0) >= 100000 || pk.id === 'bubble' && (G.derived ? G.derived.ownedCount >= 50 : false) || pk.id === 'drop' && (G.state.best10sBurstCPS || 0) >= 10;
      if (!ok) return L(pk) + ' 🔒';
    }
    return L(pk);
  }
  function renderDataModal() {
    var s = G.state;
    var exportStr = M.exportSave(s);
    var lowPower = s.settings.lowPower;
    var canErase = canEraseNow();
    var st = s.settings;
    var html = '<h4>☁️ ' + t('dataSyncTitle') + '</h4>' +
      '<div class="kv"><p>' + tr('Every ', '매 ') + '<b>' + userSaveInterval() + ' s</b> ' + tr('your activity snapshot is written to ', '마다 활동 스냅샷을 ') + '<code>saves/' + esc((G.user && G.user.uid) || 'guest') + '</code> ' + tr('(set live by the admin: ', '(관리자가 실시간 설정: ') + '<code>settings/saveIntervalSec</code>).<br>' +
      tr('Last saved: ', '마지막 저장: ') + '<b>' + (G.lastSavedOkAt ? new Date(G.lastSavedOkAt).toLocaleTimeString() : '—') + '</b> · ' + tr('Status: ', '상태: ') + '<span id="dataSyncState">' + ($('syncStatus') ? esc($('syncStatus').textContent) : '') + '</span></div>' +
      '<button type="button" class="btn small btn-primary" id="btnDataSyncNow" style="margin:6px 0 4px">⟳ ' + t('syncNow') + '</button>' +
      '<div id="dataSyncMsg" class="muted" style="font-size:12px;min-height:16px"></div>' +
      (G.guest ? '<p class="muted" style="font-size:12px">👤 ' + tr('Guest mode — progress stays on this device only.', '게스트 모드 — 진행 상황은 이 기기에만 저장됩니다.') + '</p>' : '') + '</div>';

    html += '<h4>📦 ' + t('dataExportTitle') + '</h4><textarea id="dataExportText" readonly rows="4" style="font-size:11px">' + esc(exportStr) + '</textarea>' +
      '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn small btn-primary" id="btnDataCopyExport">' + t('copyExport') + '</button>' +
      '<button type="button" class="btn small" id="btnDataDownload">' + t('downloadJson') + '</button></div>';

    html += '<h4>📥 ' + t('dataImportTitle') + ' <span class="muted" style="font-weight:400;font-size:12px">' + tr('(schema-validated, checksum verified)', '(스키마 검증 · 체크섬 확인)') + '</span></h4>';
    if (isAdmin()) {
      // Data import / backup rollback overwrites the save → ADMIN-only (everyone can still EXPORT above)
      html += '<textarea id="dataImportText" rows="3" placeholder="' + tr('Paste a CLICKER1 export or raw save JSON…', 'CLICKER1 내보내기 또는 저장 JSON을 붙여넣으세요…') + '" style="font-size:11px"></textarea>' +
        '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn small btn-primary" id="btnDataImport">' + t('validateImport') + '</button>' +
        '<button type="button" class="btn small" id="btnDataRollback"' + (G.backupSlot ? '' : ' disabled') + '>' + t('rollbackBackupBtn') + '</button></div>' +
        '<div id="dataImportMsg" class="muted" style="font-size:12px;min-height:16px"></div>';
    } else {
      html += '<div class="kv" id="dataImportAdminOnly"><p>🔒 ' + esc(t('importAdminOnly')) + '</p></div>';
    }

    html += '<h4>🔑 ' + t('dataResetTitle') + '</h4><div class="kv"><p>' +
      (s.resetCodeHash ? tr('Status: <b>🔒 Protected</b> — a reset code is set (salted SHA-256). Making or typing a code never erases progress.', '상태: <b>🔒 보호됨</b> — 리셋 코드가 설정되어 있습니다 (솔트 적용 SHA-256). 코드를 만들거나 입력해도 진행도는 지워지지 않습니다.') : tr('Status: <b>🪪 Not protected</b> — set a reset code to protect your save.', '상태: <b>🪪 미보호</b> — 저장을 보호하려면 리셋 코드를 설정하세요.')) +
      '</p></div><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
      '<input type="password" id="resetCodeInput" class="codeInput" placeholder="' + tr('Reset code (4+ chars)', '리셋 코드 (4자 이상)') + '" style="max-width:220px">' +
      '<button type="button" class="btn small" id="btnSetResetCode">' + tr('Set code', '코드 설정') + '</button>' +
      '<button type="button" class="btn small" id="btnEnterResetCode">' + tr('Enter code', '코드 입력') + '</button></div>' +
      '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
      '<button type="button" class="btn small" id="btnForgotReset">' + tr('Forgot code?', '코드 분실?') + '</button>' +
      '<button type="button" class="btn small btn-danger" id="btnHoldErase"' + (canErase ? '' : ' disabled') + '>' + tr('Hold 2s to erase all progress', '2초간 눌러 모든 진행도 초기화') + '</button>' +
      '<span id="eraseLockMsg" class="muted" style="font-size:12px">' + esc(resetStatusText()) + '</span></div>';

    html += '<h4>⚙️ ' + t('dataSettingsTitle') + '</h4><div class="statGrid">' +
      '<div class="statTile"><div class="k">' + t('lowPowerSetting') + '</div><label class="chk"><input type="checkbox" id="chkLowPower"' + (lowPower ? ' checked' : '') + '> ' + tr('reduced effects (250ms tick)', '효과 축소 (250ms 틱)') + '</label></div>' +
      '<div class="statTile"><div class="k">' + t('notationSetting') + '</div><select id="selNotation"><option value="short"' + (st.notation === 'short' ? ' selected' : '') + '>' + t('notationShort') + '</option><option value="sci"' + (st.notation === 'sci' ? ' selected' : '') + '>' + t('notationSci') + '</option><option value="full"' + (st.notation === 'full' ? ' selected' : '') + '>' + t('notationFull') + '</option><option value="ko"' + (st.notation === 'ko' ? ' selected' : '') + '>' + tr('Korean units (만/억/조/경/해)', '한국어 단위 (만/억/조/경/해)') + '</option></select>' +
        '<div class="muted" id="notationPreview" style="font-size:12px;margin-top:4px">1,234,567 → <b>' + f(1234567) + '</b> · 9.87e14 → <b>' + f(987654321098765) + '</b></div></div>' +
      '<div class="statTile"><div class="k">' + t('soundSetting') + '</div><select id="selSound">' + (window.SOUND_PACKS || []).map(function (pk) { return '<option value="' + pk.id + '"' + (st.sound === pk.id ? ' selected' : '') + '>' + esc(soundPackLabel(pk)) + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="btn small" id="btnPreviewSound" style="margin-top:4px">🔊 ' + tr('Preview', '미리듣기') + '</button></div>' +
      '<div class="statTile"><div class="k">' + tr('Volume', '음량') + '</div>' +
        '<label class="chk">' + tr('Clicks', '클릭') + ' <input type="range" id="rngVolClick" min="0" max="1" step="0.05" value="' + (st.volClick === undefined ? 0.8 : st.volClick) + '"></label>' +
        '<label class="chk">' + tr('UI', 'UI') + ' <input type="range" id="rngVolUi" min="0" max="1" step="0.05" value="' + (st.volUi === undefined ? 0.7 : st.volUi) + '"></label>' +
        '<label class="chk">' + tr('Fanfare', '팡파레') + ' <input type="range" id="rngVolFanfare" min="0" max="1" step="0.05" value="' + (st.volFanfare === undefined ? 0.8 : st.volFanfare) + '"></label>' +
        '<button type="button" class="btn small" id="btnMute1h">' + (st.muteUntil && st.muteUntil > nowMs() ? tr('🔇 Muted (' + Big.fmtClock(st.muteUntil - nowMs()) + ') — unmute', '🔇 음소거 (' + Big.fmtClock(st.muteUntil - nowMs()) + ') — 해제') : tr('🔇 Mute 1 hour', '🔇 1시간 음소거')) + '</button></div>' +
      '<div class="statTile"><div class="k">' + t('lang') + '</div><select id="selLang"><option value="en"' + (lang() === 'en' ? ' selected' : '') + '>' + t('langEn') + '</option><option value="ko"' + (lang() === 'ko' ? ' selected' : '') + '>' + t('langKo') + '</option></select></div>' +
      '<div class="statTile"><div class="k">' + tr('UI mode', '화면 모드') + '</div><select id="selUiMode">' +
        '<option value="auto"' + (uiModePref() === 'auto' ? ' selected' : '') + '>' + tr('Auto (by screen width)', '자동 (화면 너비)') + '</option>' +
        '<option value="mobile"' + (uiModePref() === 'mobile' ? ' selected' : '') + '>' + tr('Mobile optimized', '모바일 최적화') + '</option>' +
        '<option value="desktop"' + (uiModePref() === 'desktop' ? ' selected' : '') + '>' + tr('Desktop', '데스크톱') + '</option>' +
        '</select><div class="muted" style="font-size:11.5px;margin-top:4px">' + tr('Mobile adds a bottom nav and big touch controls.', '모바일은 하단 내비게이션과 큰 터치 버튼을 씁니다.') + '</div></div>' +
      '<div class="statTile"><div class="k">' + t('keybindSetting') + '</div><input type="text" id="inputKeybind" value="' + esc(st.keybind) + '" maxlength="20">' +
        '<div class="muted" style="font-size:11.5px">' + tr('Space / letter keys work. Enter, Esc and Tab are reserved.', 'Space 또는 문자 키를 쓰세요. Enter, Esc, Tab은 사용할 수 없습니다.') + '</div></div>' +
      '<div class="statTile"><div class="k">' + t('effectsSetting') + '</div><label class="chk"><input type="checkbox" id="chkParticles"' + (st.particles ? ' checked' : '') + '> ' + t('particlesLabel') + '</label><label class="chk"><input type="checkbox" id="chkHaptics"' + (st.haptics ? ' checked' : '') + '> ' + t('hapticsLabel') + '</label>' +
        '<label class="chk"><input type="checkbox" id="chkReduceMotion"' + (st.reduceMotion ? ' checked' : '') + '> ' + tr('Reduce motion', '애니메이션 줄이기') + '</label></div>' +
      '<div class="statTile"><div class="k">' + tr('Spacebar style', '스페이스바 스타일') + '</div>' +
        '<select id="selSkin">' + ['classic', 'neon', 'gold', 'pixel', 'glass', 'rainbow'].map(function (x) { return '<option value="' + x + '"' + (st.skin === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +
        '<select id="selSpacebarSize" style="margin-top:4px">' + ['compact', 'normal', 'giant'].map(function (x) { return '<option value="' + x + '"' + (st.spacebarSize === x ? ' selected' : '') + '>' + tr(x, ({ compact: '작게', normal: '보통', giant: '크게' })[x]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="statTile"><div class="k">' + tr('Accessibility', '접근성') + '</div>' +
        '<label class="chk">' + tr('Font size', '글자 크기') + ' <input type="range" id="rngFontScale" min="90" max="120" step="5" value="' + (st.fontScale || 100) + '"></label>' +
        '<label class="chk"><input type="checkbox" id="chkLeftHand"' + (st.handedness === 'left' ? ' checked' : '') + '> ' + tr('Left-handed layout', '왼손잡이 배치') + '</label>' +
        '<label class="chk"><input type="checkbox" id="chkDualKey"' + (st.dualKey !== false ? ' checked' : '') + '> ' + tr('Two-key mode (Space + F)', '두 키 모드 (Space + F)') + '</label></div>' +
      '<div class="statTile"><div class="k">' + tr('Privacy & listing', '공개 설정') + '</div>' +
        '<label class="chk"><input type="checkbox" id="chkAnon"' + (st.anonymous ? ' checked' : '') + '> ' + tr('Hide my name on the leaderboard (Player #xxxx)', '리더보드에서 이름 숨기기 (Player #xxxx)') + '</label>' +
        '<label class="chk"><input type="checkbox" id="chkShopCompact"' + (st.shopCompact ? ' checked' : '') + '> ' + tr('Compact shop cards', '상점 카드 간단히') + '</label>' +
        '<label class="chk"><input type="checkbox" id="chkNotifySound"' + (st.notifySound ? ' checked' : '') + '> ' + tr('Desktop notification when a gift arrives', '선물 도착 시 데스크톱 알림') + '</label></div>' +
      '</div>';

    // #204 appeal box + #231 soft delete ticket + #230 privacy
    var ap = G.appeals || {};
    var dell = G.accountDeleteReq || {};
    html += '<h4>🧾 ' + tr('Fair-play appeal', '공정 플레이 이의 신청') + '</h4>' +
      '<p class="muted" style="font-size:12px">' + (ap.note ? tr('Your appeal (status: ' + (ap.status || 'open') + '): ', '내 이의 내용 (상태: ' + (ap.status || 'open') + '): ') + esc(ap.note) : tr('If you think a flag or timeout was a mistake, leave a note here for the admin.', '플래그나 타임아웃이 실수였다고 생각되면 여기에 남겨 주세요.')) + '</p>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap"><input type="text" id="appealInput" maxlength="400" placeholder="' + tr('Why should this be reviewed?', '재검토가 필요한 이유를 적어 주세요') + '" style="flex:1;min-width:180px">' +
      '<button type="button" class="btn small" id="btnSendAppeal">' + tr('Send appeal', '이의 신청 보내기') + '</button></div>';
    html += '<h4>🗑️ ' + tr('Account', '계정') + '</h4>' +
      '<p class="muted" style="font-size:12px">' + (dell.status ? tr('Deletion request status: ', '삭제 요청 상태: ') + '<b>' + esc(dell.status) + '</b> · ' + new Date(dell.at || 0).toLocaleString() : tr('Need to leave? Send a soft account-delete request — the admin resolves it, nothing is hard-deleted automatically.', '떠나야 하나요? 소프트 계정 삭제 요청을 보내면 관리자가 처리합니다. 자동으로 영구 삭제되지 않습니다.')) + '</p>' +
      '<button type="button" class="btn small btn-danger" id="btnRequestDelete"' + (dell.status === 'pending' ? ' disabled' : '') + '>' + tr('Request account deletion', '계정 삭제 요청') + '</button> ' +
      '<button type="button" class="btn small" data-open="privacy">📜 ' + tr('Privacy notice', '개인정보 안내') + '</button> ' +
      '<button type="button" class="btn small" data-open="feedback">✉️ ' + tr('Send feedback', '피드백 보내기') + '</button>';
    html += '<h4>📝 ' + t('dataChangelogTitle') + '</h4><button type="button" class="btn small" data-open="changelog">' + t('openChangelog') + '</button> ' +
      '<button type="button" class="btn small" data-open="glossary">📖 ' + tr('Glossary', '용어 사전') + '</button>';
    $('modalBody').innerHTML = html;
    wireDataModal();
  }
  function renderDataDynamicBits() {
    var m = $('eraseLockMsg'); var btn = $('btnHoldErase');
    if (m) m.textContent = resetStatusText();
    if (btn) btn.disabled = !canEraseNow();
  }
  function wireDataModal() {
    var g = function (id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); };
    g('btnDataSyncNow', 'click', async function () { var r = await doSync('manual'); var m = $('dataSyncMsg'); if (m) m.textContent = r.ok ? tr('Synced ✓', '동기화 완료 ✓') : (tr('Sync failed: ', '동기화 실패: ') + (r.error || r.reason || '')); });
    g('btnDataCopyExport', 'click', function () { try { navigator.clipboard.writeText(M.exportSave(G.state)); } catch (e) {} toast(tr('Export copied', '내보내기 복사됨'), 'ok'); });
    g('btnDataDownload', 'click', function () {
      var blob = new Blob([M.exportSave(G.state)], { type: 'application/json' }); var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'clicker-game-save.json'; document.body.appendChild(a); a.click(); a.remove();
    });
    g('btnDataImport', 'click', function () { var t = $('dataImportText'); var r = doImport(t ? t.value : ''); var m = $('dataImportMsg'); if (m) m.textContent = r.ok ? tr('Imported ✓ (backup slot replaced)', '가져오기 완료 ✓ (백업 슬롯 교체됨)') : ('✗ ' + (r.localizedError || r.error)); });
    g('btnDataRollback', 'click', function () { rollbackBackup(); });
    g('btnSetResetCode', 'click', function () { setResetCode($('resetCodeInput') ? $('resetCodeInput').value : ''); });
    g('btnEnterResetCode', 'click', function () { enterResetCode($('resetCodeInput') ? $('resetCodeInput').value : ''); });
    g('btnForgotReset', 'click', function () { requestForgotReset(); });
    g('btnSendAppeal', 'click', function () { sendAppeal($('appealInput') ? $('appealInput').value : ''); });
    g('btnRequestDelete', 'click', function () { requestAccountDelete(); });
    var holdBtn = $('btnHoldErase');
    if (holdBtn) {
      var holdTimer = null, startAt = 0;
      var cancel = function () { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } holdBtn.textContent = tr('Hold 2s to erase all progress', '2초간 눌러 모든 진행도 초기화'); holdBtn.dataset.holding = ''; };
      holdBtn.addEventListener('pointerdown', function () {
        if (holdBtn.disabled) return;
        holdBtn.dataset.holding = '1'; startAt = nowMs(); holdBtn.textContent = tr('Keep holding… 2', '계속 누르세요… 2');
        var tickTxt = setInterval(function () { if (!holdTimer) { clearInterval(tickTxt); return; } var left = 2000 - (nowMs() - startAt); holdBtn.textContent = tr('Keep holding… ', '계속 누르세요… ') + Math.max(1, Math.ceil(left / 1000)); }, 200);
        holdTimer = setTimeout(function () { clearInterval(tickTxt); holdBtn.dataset.holding = ''; holdTimer = null; eraseProgress(); }, 2000);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { holdBtn.addEventListener(ev, cancel); });
      if (!G._eraseWatcher) { G._eraseWatcher = setInterval(function () { if (G.modal === 'data') renderDataDynamicBits(); }, 500); }
    }
    g('chkLowPower', 'change', function (e) { setSetting('lowPower', e.target.checked); });
    g('selNotation', 'change', function (e) { setSetting('notation', e.target.value); applyTheme(); renderAll(); });
    g('selSound', 'change', function (e) { setSetting('sound', e.target.value); previewPack(e.target.value); });
    g('btnPreviewSound', 'click', function () { previewPack(G.state.settings.sound); });
    g('rngVolClick', 'change', function (e) { setSetting('volClick', e.target.value); previewPack(G.state.settings.sound); });
    g('rngVolUi', 'change', function (e) { setSetting('volUi', e.target.value); });
    g('rngVolFanfare', 'change', function (e) { setSetting('volFanfare', e.target.value); });
    g('btnMute1h', 'click', function () { setSetting('mute1h', !(G.state.settings.muteUntil && G.state.settings.muteUntil > nowMs())); });
    g('selLang', 'change', function (e) { setSetting('i18n', e.target.value); });
    g('selUiMode', 'change', function (e) { applyUiMode(e.target.value); });
    g('inputKeybind', 'change', function (e) { setSetting('keybind', e.target.value); });
    g('chkParticles', 'change', function (e) { setSetting('particles', e.target.checked); });
    g('chkHaptics', 'change', function (e) { setSetting('haptics', e.target.checked); });
    g('chkReduceMotion', 'change', function (e) { setSetting('reduceMotion', e.target.checked); document.body.classList.toggle('reduced-motion', e.target.checked || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)); });
    g('selSkin', 'change', function (e) { setSetting('skin', e.target.value); });
    g('selSpacebarSize', 'change', function (e) { setSetting('spacebarSize', e.target.value); });
    g('rngFontScale', 'change', function (e) { setSetting('fontScale', e.target.value); });
    g('chkLeftHand', 'change', function (e) { setSetting('handedness', e.target.checked ? 'left' : 'right'); });
    g('chkDualKey', 'change', function (e) { setSetting('dualKey', e.target.checked); });
    g('chkAnon', 'change', function (e) { setSetting('anonymous', e.target.checked); });
    g('chkShopCompact', 'change', function (e) { setSetting('shopCompact', e.target.checked); });
    g('chkNotifySound', 'change', function (e) { setSetting('notifySound', e.target.checked); });
  }

  /* leaderboard modal — tabs (#371), sticky my-rank (#373), rival (#374), inspect (#377), group filter (#372) */
  function boardEntries() {
    return Object.keys(G.leaderboard || {}).map(function (k) { return G.leaderboard[k]; })
      .filter(function (e) { return e && e.hidden !== true && e.dq !== true && e.flagged !== true; });
  }
  function boardValue(e, tab) {
    switch (tab) {
      case 'pb': return e.pbScore || 0;
      case 'manual': return e.peakManualCPS || 0;
      case 'auto': return e.autoCPS || 0;
      case 'stardust': return e.stardust || 0;
      case 'streak': return e.streak || 0;
      case 'pure': return e.pureScore || 0;
      case 'weekly': return e.weekGained || 0;
      default: return e.score || e.lifetimeScore || 0;
    }
  }
  function renderBoardModal() {
    var tab = G.tabs.board || 'alltime';
    var tabs = [['alltime', tr('All-Time', '누적')], ['pb', tr('1-Hour PB', '1시간 PB')], ['manual', tr('Peak Manual CPS', '수동 CPS 최고')], ['auto', tr('Auto CPS', '자동 CPS')], ['stardust', tr('Stardust', '스타더스트')], ['streak', tr('Streak', '연속 접속')], ['pure', tr('Pure Clicker', '순수 클리커')], ['weekly', tr('Weekly', '주간')]];
    var myUid = G.user && G.user.uid;
    var me = G.profile || {};
    var myGroups = me.tags ? Object.keys(me.tags).filter(function (k) { return me.tags[k] === true; }) : [];
    var gf = G.boardGroup || 'all';
    var rows = boardEntries();
    if (gf !== 'all') rows = rows.filter(function (e) { return String(e.group || '').split(',').map(function (x) { return x.trim(); }).indexOf(gf) >= 0; });
    rows.sort(function (a, b) {
      if ((b.pinned === true) !== (a.pinned === true)) return (b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0);
      return boardValue(b, tab) - boardValue(a, tab);
    });
    var myIdx = rows.map(function (e) { return e.uid; }).indexOf(myUid);
    var myEntry = myIdx >= 0 ? rows[myIdx] : null;
    var rival = null;
    if (myIdx > 0) rival = rows[myIdx - 1];
    var html = '<div class="tabs boardTabs">' + tabs.map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-board-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
    // group filter (#372)
    var groups = {};
    boardEntries().forEach(function (e) { String(e.group || '').split(',').forEach(function (g) { g = g.trim(); if (g) groups[g] = true; }); });
    myGroups.forEach(function (g) { groups[g] = true; });
    var gkeys = Object.keys(groups);
    if (gkeys.length) {
      html += '<div class="catChips" id="boardGroups"><button type="button" class="catChip' + (gf === 'all' ? ' active' : '') + '" data-board-group="all">' + tr('Everyone', '전체') + '</button>' +
        gkeys.map(function (k) { return '<button type="button" class="catChip' + (gf === k ? ' active' : '') + '" data-board-group="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') + '</div>';
    }
    html += '<p class="muted" style="font-size:12.5px">' + t('boardIntro') + ' · 👥 ' + tr('Crowd: ', '접속자: ') + rows.length + (G.freezeLeaderboards ? ' <span class="pill">🧊 ' + tr('FROZEN', '동결됨') + '</span>' : '') + '</p>';
    // #373 sticky my-rank + #374 rival
    if (myEntry) {
      html += '<div class="stickyMe"><span>#' + (myIdx + 1) + ' ' + esc(myEntry.name) + ' · ' + f(boardValue(myEntry, tab)) + '</span>' +
        (rival ? '<span class="rival">⚔️ ' + tr('Rival: ', '라이벌: ') + esc(rival.name) + ' +' + f(boardValue(rival, tab) - boardValue(myEntry, tab)) + '</span>' : '<span class="rival">👑 ' + tr('You are #1!', '1위입니다!') + '</span>') + '</div>';
    } else {
      var myRaw = G.leaderboard && G.leaderboard[myUid];
      var inBoardUnfiltered = !!myUid && boardEntries().some(function (e) { return e.uid === myUid; });
      var statusMsg = '', joinBtn = false;
      if (myRaw && myRaw.hidden === true) {
        statusMsg = tr('🔒 Your leaderboard entry is hidden by an admin. Your score is saved, but you are not shown until an admin restores it.', '🔒 관리자가 내 리더보드 항목을 숨겼습니다. 점수는 저장되지만 관리자가 복원할 때까지 표시되지 않습니다.');
      } else if (myRaw && myRaw.dq === true) {
        statusMsg = tr('⛔ Your leaderboard entry is disqualified (DQ) by an admin.', '⛔ 관리자가 내 리더보드 항목을 실격(DQ) 처리했습니다.');
      } else if (myRaw && myRaw.flagged === true) {
        statusMsg = tr('🚩 Your leaderboard entry is flagged for review by an admin.', '🚩 관리자가 내 리더보드 항목을 검토 대상으로 표시했습니다.');
      } else if (G.freezeLeaderboards) {
        statusMsg = tr('🧊 Leaderboards are frozen by an admin — scores cannot be posted right now. Try Sync now again once they are unfrozen.', '🧊 관리자가 리더보드를 동결했습니다 — 지금은 점수를 등록할 수 없습니다. 동결이 풀린 뒤 지금 동기화를 다시 눌러 주세요.');
      } else if (inBoardUnfiltered && gf !== 'all') {
        statusMsg = tr('👥 You are on the board, but not in the "' + esc(gf) + '" group filter.', '👥 보드에 있지만 "' + esc(gf) + '" 그룹 필터에 없습니다.') + ' <button type="button" class="btn small" data-board-group="all">' + tr('Show Everyone', '전체 보기') + '</button>';
      } else if (!(G.state && G.state.lifetimeScore > 0)) {
        statusMsg = tr('Your lifetime score is 0 — score once to appear on the board.', '누적 점수가 0입니다 — 점수를 올리면 보드에 나타납니다.');
      } else if (G.boardError === 'PERMISSION_DENIED') {
        statusMsg = tr('⚠ Your leaderboard write was blocked by rules (PERMISSION_DENIED). Your save succeeded — try again.', '⚠ 리더보드 쓰기가 규칙에 의해 차단되었습니다 (PERMISSION_DENIED). 저장은 됐습니다 — 다시 시도해 주세요.');
        joinBtn = true;
      } else {
        statusMsg = tr('You are not on this board yet — save once to join.', '아직 이 보드에 없습니다 — 한 번 저장하면 참가합니다.');
        joinBtn = true;
      }
      html += '<div class="stickyMe"><span id="boardJoinStatus">' + statusMsg + '</span>' + (joinBtn ? ' <button type="button" class="btn small btn-primary" id="btnBoardJoin">🔄 ' + tr('Sync now / Join leaderboard', '지금 동기화 / 리더보드 참가') + '</button>' : '') + '</div>';
    }
    if (G.boardInspect && G.leaderboard[G.boardInspect]) {
      var ie = G.leaderboard[G.boardInspect];
      html += '<div class="inspectCard"><div><b>' + esc(ie.name) + '</b> · ' + tr('updated ', '업데이트 ') + new Date(ie.updatedAt || 0).toLocaleString() + '</div>' +
        '<div class="statRow"><span>Score <b>' + f(ie.score) + '</b></span><span>Lifetime <b>' + f(ie.lifetimeScore) + '</b></span><span>Manual CPS <b>' + f(ie.peakManualCPS || 0) + '</b></span><span>Auto CPS <b>' + f(ie.autoCPS || 0) + '</b></span><span>Stardust <b>' + f(ie.stardust || 0) + '</b></span><span>Streak <b>' + (ie.streak || 0) + '</b></span><span>Epics <b>' + (ie.epics || 0) + '</b></span><span>Achievements <b>' + (ie.achCount || 0) + '</b></span></div>' +
        (ie.bio ? '<div class="tDesc">“' + esc(ie.bio) + '”</div>' : '') +
        (ie.badge ? '<span class="pill pill-gold">' + esc(ie.badge) + '</span>' : '') +
        (ie.group ? '<span class="pill">' + esc(ie.group) + '</span>' : '') +
        '</div>';
    }
    if (!rows.length) html += '<p class="muted">' + t('boardEmpty') + '</p>';
    rows.slice(0, 50).forEach(function (e, i) {
      var isMe = e.uid === myUid;
      var timeVal = tab === 'alltime' ? f(e.lifetimeScore || e.score) : (tab === 'manual' ? f(e.peakManualCPS || 0) + ' cps' : (tab === 'auto' ? f(e.autoCPS || 0) + '/s' : (tab === 'streak' ? (e.streak || 0) + 'd' : f(boardValue(e, tab)))));
      html += '<div class="boardRow' + (isMe ? ' me' : '') + '" data-inspect="' + esc(e.uid) + '"><div class="rank">' + (e.pinned ? '📌' : '#' + (i + 1)) + '</div>' +
        '<div class="bName">' + esc(e.name || 'player') + (e.badge ? ' <span class="pill">' + esc(e.badge) + '</span>' : '') + (e.theme && e.theme !== 'default' ? ' <span class="muted" style="font-size:11px">🎨' + esc(e.theme) + '</span>' : '') + '</div>' +
        '<div class="muted" style="font-size:12px">' + timeVal + '</div></div>';
    });
    html += '<div class="rowGap"><button type="button" class="btn small" data-open="halloffame">🏛️ ' + tr('Hall of Fame', '명예의 전당') + '</button> ' +
      '<button type="button" class="btn small" data-open="tournaments">🏟️ ' + tr('Tournaments', '토너먼트') + '</button> ' +
      '<button type="button" class="btn small" data-open="duel">⚔️ ' + tr('Ghost duel', '고스트 대결') + '</button></div>';
    $('modalBody').innerHTML = html;
  }

  /* gifts modal */
  function renderGiftsModal() {
    var gifts = G.state.giftTree.gifts || {}; var ids = Object.keys(gifts);
    var html = '<p class="muted" style="font-size:12.5px">' + t('giftsIntro').replace('{cap}', G.state.giftTree.cap) + ' · ' + tr('Inbox messages: ', '인박스 메시지: ') + Object.keys(G.inbox || {}).filter(function (k) { return G.inbox[k] && G.inbox[k].deleted !== true; }).length + '</p>' +
      '<div class="rowGap"><button type="button" class="btn small btn-primary" data-open="inbox">📬 ' + tr('Open inbox', '인박스 열기') + '</button></div>';
    if (!ids.length) html += '<p class="muted">' + t('giftsEmpty') + '</p>';
    ids.forEach(function (id) {
      var g = gifts[id];
      html += '<div class="giftRow' + (g.revoked ? ' revoked' : '') + '"><div class="tIco">' + esc(g.emoji || '🎁') + '</div><div class="tMain"><div class="tName">' + tr('Gift from ', '보낸 사람: ') + esc(g.from || 'admin') + ' · +' + g.value + tr('% score', '% 점수') + '</div><div class="tDesc">' + new Date(g.at || 0).toLocaleString() + '</div></div>' +
        (g.revoked ? '<span class="pill">' + tr('↩️ revoked', '↩️ 회수됨') + '</span>' : (g.opened ? '<span class="pill">' + tr('✓ opened', '✓ 열림') + '</span>' : '<button type="button" class="btn small btn-primary" data-open-gift="' + esc(id) + '">' + t('openBtn') + '</button>')) + '</div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* prestige modal */
  function renderPrestigeModal() {
    var s = G.state; var ready = prestigeReady(); var tn = (G.derived && G.derived.tuning) || M.TUNING_DEFAULTS;
    var req = C.prestigeReq(s.prestiges, G.econ);
    var ratio = Math.max(0, Math.min(1, (s.lifetimeScore || 0) / Math.max(1, req)));
    var eta = (G.derived && G.derived.autoCPS > 0) ? Big.fmtDuration(((req - s.lifetimeScore) / G.derived.autoCPS) * 1000) : '—';
    var html = '<div class="kv"><p><b>♾️ ' + t('prestigePreview') + '</b></p>' +
      '<p>' + tr('Current prestige level: ', '현재 환생 레벨: ') + '<b>' + (s.prestiges || 0) + '</b> → ' + tr('next: ', '다음: ') + '<b>' + ((s.prestiges || 0) + 1) + '</b><br>' +
      tr('Requirement: lifetime score ≥ ', '조건: 누적 점수 ≥ ') + '<b>' + f(req) + '</b> (' + tr('you have ', '현재 ') + f(s.lifetimeScore) + ')<br>' +
      '<span class="muted">' + tr('Progress: ', '진행: ') + (ratio * 100).toFixed(1) + '% · ' + tr('ETA ', '예상 ') + eta + '</span></p>' +
      '<div class="progBar"><div style="width:' + (ratio * 100).toFixed(1) + '%"></div></div>' +
      '<p>' + tr('Permanent CPS bonus after this Prestige: ', '이번 환생 후 영구 CPS 보너스: ') + '<b>×' + (1 + tn.prestigeBonusPct * ((s.prestiges || 0) + 1)).toFixed(2) + '</b> (' + tr('currently ×', '현재 ×') + (1 + tn.prestigeBonusPct * (s.prestiges || 0)).toFixed(2) + ')<br>' +
      tr('Stardust bonus: ', '스타더스트 보너스: ') + '<b>+' + Math.round(tn.stardustGrant * ((s.prestiges || 0) + 1)) + ' ✨</b></p>' +
      '<p><b>' + tr('Kept:', '유지:') + '</b> ' + tr('Epics 🏆, Themes 🎨, Achievements 🎖️, Admin-assigned custom items ✨, Tasks, Stardust & its upgrades, Splits, Streak, Calendar, Challenges.', '에픽 🏆, 테마 🎨, 업적 🎖️, 관리자 할당 커스텀 아이템 ✨, 과제, 스타더스트와 업그레이드, 스플릿, 연속 접속, 달력, 챌린지.') +
      '<b> ' + tr('Reset:', '초기화:') + '</b> ' + tr('Score, regular item counts, Stardust generators, current universe → Home.', '점수, 일반 아이템 보유 수, 스타더스트 생성기, 현재 유니버스 → 홈.') + '</p></div>' +
      '<button type="button" class="btn btn-gold btn-block" id="btnDoPrestige"' + (ready ? '' : ' disabled') + '>' + (ready ? ('♾️ ' + tr('Prestige now — enter Prestige #', '지금 환생 — 환생 #') + ((s.prestiges || 0) + 1)) : ('🔒 ' + tr('Not ready — need ', '조건 미달 — 필요: ') + f(req))) + '</button>';
    // #311 prestige skill tree (bought with score)
    html += '<h4>🌳 ' + tr('Prestige Paths (bought with score)', '환생 스킬 트리 (점수로 구매)') + '</h4>';
    window.STARDUST_UPGRADES.filter(function (u) { return u.id.indexOf('pt') === 0; }).forEach(function (u) {
      var lvl = s.upgrades[u.id] || 0; var cost = C.upgradeCost(u, lvl); var maxed = lvl >= u.max; var can = !maxed && cost <= s.score;
      html += '<div class="rowBetween"><span>' + u.icon + ' ' + esc(L(u)) + ' <span class="pill">Lv.' + lvl + '/' + u.max + '</span></span>' +
        (maxed ? '<span class="pill">MAX</span>' : '<button type="button" class="btn small ' + (can ? 'btn-primary' : '') + '" data-buy-upgrade="' + u.id + '" data-curr="score" data-need="' + cost + '"' + (can ? '' : ' disabled') + '>' + f(cost) + '</button>') + '</div>';
    });
    // #312 supernova
    html += '<h4>💫 ' + tr('Supernova (second-layer prestige)', '초신성 (2차 환생)') + '</h4>' +
      '<p class="muted" style="font-size:12px">' + tr('Unlocks at Prestige 3. Resets prestige level & progress for a permanent +' + Math.round(tn.supernovaBonusPct * 100) + '% CPS per Supernova (kept forever).', '환생 3회부터 열립니다. 환생 레벨과 진행도를 초기화하고 초신성당 영구 CPS +' + Math.round(tn.supernovaBonusPct * 100) + '%를 얻습니다.') + '</p>' +
      '<button type="button" class="btn btn-block" id="btnDoSupernova"' + (supernovaReady() ? '' : ' disabled') + '>' + (supernovaReady() ? ('💫 ' + tr('Trigger Supernova #', '초신성 실행 #') + ((s.supernovas || 0) + 1)) : ('🔒 ' + tr('Needs Prestige 3', '환생 3회 필요'))) + '</button>';
    $('modalBody').innerHTML = html;
    var b = $('btnDoPrestige'); if (b) b.addEventListener('click', function () { applyPrestige(); });
    var sb = $('btnDoSupernova'); if (sb) sb.addEventListener('click', function () { if (confirm(tr('Trigger a Supernova? Prestige level resets to 0.', '초신성을 실행할까요? 환생 레벨이 0으로 초기화됩니다.'))) applySupernova(); });
  }
  function renderPrestigeDynamic() { }

  /* changelog modal */
  function renderChangelogModal() {
    var html = '';
    var live = liveChangelogEntries();
    if (live.length) {
      html += '<h4>📡 ' + tr('Live updates from the Admin', '관리자 실시간 업데이트') + '</h4>';
      live.forEach(function (c) {
        var items = (lang() === 'ko' && c.itemsKo ? c.itemsKo : c.itemsEn).split('\n').filter(Boolean);
        html += '<h4>v' + esc(c.version) + ' <span class="muted" style="font-weight:400">— ' + esc(c.at) + '</span></h4><ul>' + items.map(function (i) { return '<li>' + esc(i.replace(/^[-•]\s*/, '')) + '</li>'; }).join('') + '</ul>';
      });
    }
    window.CHANGELOG.forEach(function (c) {
      var items = (lang() === 'ko' && c.itemsKo) ? c.itemsKo : c.items;
      html += '<h4>v' + c.v + ' <span class="muted" style="font-weight:400">— ' + c.at + '</span></h4><ul>' + items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>';
    });
    $('modalBody').innerHTML = html;
    markChangelogSeen();
  }


  /* ══════════════════════════════════════════════════════════════════════
     v1.1 NEW MODALS & ACTIONS
     ══════════════════════════════════════════════════════════════════════ */
  function streakTz() { return (G.settings && G.settings.streakTimezone === 'kst') ? 'kst' : 'utc'; }
  function todayStrTz() { return M.todayStr(nowMs(), streakTz()); }

  /* ── More hub ─────────────────────────────────────────────────────────── */
  function renderMoreModal() {
    var items = [
      ['synergy', '🔗', tr('Synergy Cards', '시너지 카드'), tr('Item pairs that boost each other', '서로 강화하는 아이템 조합')],
      ['collection', '📚', tr('Collection Index', '컬렉션 도감'), tr('Every item & era you have met', '발견한 아이템과 시대')],
      ['challenges', '🎯', tr('Challenge Runs', '챌린지 런'), tr('Self-imposed rules with permanent rewards', '영구 보상을 거는 도전 모드')],
      ['pet', '🐾', tr('Pet Companion', '펫 컴패니언'), tr('A buddy that grows with your clicks', '클릭할수록 자라는 친구')],
      ['calendar', '📅', tr('Daily Login Calendar', '출석 달력'), tr('7-day login rewards', '7일 연속 보상')],
      ['museum', '🏛️', tr('Museum & Era Lore', '박물관 · 시대 설화'), tr('The story of each era', '시대별 이야기')],
      ['poll', '📊', tr('Community Poll', '커뮤니티 투표'), tr('Vote for what comes next', '다음 업데이트 투표')],
      ['cpsTest', '⚡', tr('CPS Mini-Test', 'CPS 미니 테스트'), tr('10s / 30s / 60s click test', '10초 / 30초 / 60초 클릭 테스트')],
      ['goal', '🎯', tr('Goal Pin & ETA', '목표 고정 · 예상 시간'), tr('Pin a target and watch the ETA', '목표를 고정하고 남은 시간 보기')],
      ['friends', '👥', tr('Friends & Invite', '친구 · 초대'), tr('Friend list and invite link', '친구 목록과 초대 링크')],
      ['redeem', '🎟️', tr('Redeem Code', '교환 코드'), tr('Enter a promo code', '프로모 코드 입력')],
      ['tournaments', '🏟️', tr('Tournaments', '토너먼트'), tr('Class competitions', '학급 대회')],
      ['hotkeys', '⌨️', tr('Hotkeys & Guide', '단축키 · 가이드'), tr('Keyboard cheat-sheet', '키보드 단축키 모음')],
      ['showcase', '📺', tr('Class Showcase', '학급 쇼케이스'), tr('Big-screen leaderboard view', '전광판용 순위 보기')],
      ['feedback', '✉️', tr('Feedback / Bug Report', '피드백 · 버그 신고'), tr('Tell the admin what to fix', '관리자에게 의견 보내기')],
      ['rules', '📜', tr('Rules & Fair Play', '규칙 · 공정 플레이'), tr('How the game is kept fair', '공정한 게임 규칙')]
    ];
    var html = '<div class="moreGrid">' + items.map(function (x) {
      return '<button type="button" class="moreCard" data-open="' + x[0] + '"><span class="moreIco">' + x[1] + (x[0] === 'calendar' ? '<span id="calDot" class="dotBadge hidden"></span>' : '') + '</span><span class="moreName">' + x[2] + '</span><span class="moreDesc">' + x[3] + '</span></button>';
    }).join('') + '</div>' +
      '<div class="rowGap" style="margin-top:10px">' +
      '<button type="button" class="btn small" id="btnZenToggle">🧘 ' + (G.zen ? tr('Exit Zen mode', '젠 모드 나가기') : tr('Zen mode', '젠 모드')) + '</button>' +
      '<button type="button" class="btn small" id="btnCleanToggle">📸 ' + (G.cleanMode ? tr('Exit clean frame', '깔끔 프레임 나가기') : tr('Screenshot clean frame', '스크린샷 깔끔 프레임')) + '</button>' +
      '<button type="button" class="btn small" data-open="glossary">📖 ' + tr('Glossary', '용어 사전') + '</button>' +
      '<button type="button" class="btn small" data-open="privacy">📜 ' + tr('Privacy notice', '개인정보 안내') + '</button>' +
      '</div>';
    $('modalBody').innerHTML = html;
  }

  /* ── Synergy cards (#306) ─────────────────────────────────────────────── */
  function renderSynergyModal() {
    var html = '<p class="muted" style="font-size:12.5px">🔗 ' + tr('Synergies: owning the source item boosts the target item (stacks per owned unit, applies automatically).', '시너지: 원본 아이템을 보유하면 대상 아이템이 강화됩니다 (개당 중첩, 자동 적용).') + '</p>';
    (window.SYNERGIES || []).forEach(function (sy) {
      var from = window.CATALOG_MAP[sy.from], to = window.CATALOG_MAP[sy.to];
      if (!from || !to) return;
      var haveFrom = G.state.owned[sy.from] || 0;
      var haveTo = G.state.owned[sy.to] || 0;
      var pct = Math.round(sy.pct * 100 * haveFrom * 10) / 10;
      var active = haveFrom > 0 && haveTo > 0;
      html += '<div class="synergyCard' + (active ? ' active' : '') + '"><div class="synIcons">' + from.icon + '→' + to.icon + '</div>' +
        '<div class="tMain"><div class="tName">' + esc(tr(sy.en, sy.ko)) + '</div>' +
        '<div class="tDesc">' + from.icon + ' ' + esc(L(from)) + ' ×' + haveFrom + ' → ' + to.icon + ' ' + esc(L(to)) + ' ×' + haveTo + ' · <b>+' + pct + '%</b> ' + (active ? '✅' : '⏳') + '</div></div></div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* ── Collection index (#327) ──────────────────────────────────────────── */
  function renderCollectionModal() {
    var total = window.CATALOG.length, seen = 0;
    Object.keys(G.state.owned).forEach(function (k) { if ((G.state.owned[k] || 0) > 0 && window.CATALOG_MAP[k]) seen++; });
    var html = '<p class="muted" style="font-size:12.5px">📚 ' + tr('Collection: ' + seen + ' / ' + total + ' helpers owned at least once. Locked ones show as silhouettes.', '도감: ' + seen + ' / ' + total + ' 도우미를 한 번 이상 보유했습니다. 잠긴 항목은 실루엣으로 표시됩니다.') + '</p>';
    window.ERAS.forEach(function (e) {
      var items = window.CATALOG.filter(function (c) { return c.era === e.id; });
      if (!items.length) return;
      var got = items.filter(function (c) { return (G.state.owned[c.id] || 0) > 0; }).length;
      var unlocked = eraUnlocked(e.id);
      html += '<h4>' + e.icon + ' ' + esc(L(e)) + ' <span class="pill">' + got + '/' + items.length + '</span>' + (unlocked ? '' : ' 🔒') + '</h4><div class="collGrid">' +
        items.map(function (c) {
          var own = G.state.owned[c.id] || 0;
          return '<div class="collCell' + (own > 0 ? ' got' : '') + '" title="' + esc(L(c)) + '">' + (own > 0 ? c.icon + '<span>' + own + '</span>' : '❔') + '</div>';
        }).join('') + '</div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* ── Challenge runs (#315) ────────────────────────────────────────────── */
  function startChallenge(id) {
    var ch = (window.CHALLENGE_MAP || {})[id]; if (!ch) return false;
    if (challengeActive()) { toast(tr('Finish or abandon your current challenge first.', '먼저 진행 중인 챌린지를 완료하거나 포기하세요.'), 'warn'); return false; }
    if (G.state.challengesDone && G.state.challengesDone[id]) { toast(tr('You already cleared this challenge — reward is active.', '이미 클리어한 챌린지입니다 — 보상이 적용 중입니다.'), 'ok'); return false; }
    if (ch.disableAuto && (G.state.owned['stone'] || 0) >= 0) {
      var anyAuto = false; window.CATALOG.forEach(function (it) { if ((it.cps || 0) > 0 && (G.state.owned[it.id] || 0) > 0) anyAuto = true; });
      if (anyAuto) { toast(tr('No-Auto challenge: you already own auto-gain items. Prestige or erase to try it.', '자동 CPS 금지 챌린지: 이미 자동 생산 아이템을 보유 중입니다. 환생하거나 초기화 후 도전하세요.'), 'warn', 3600); return false; }
    }
    G.state.challenge = { id: id, startedAt: nowMs() }; markDirty(); recompute(); renderChallengeBar(); beep('claim');
    toast('🎯 ' + tr('Challenge started: ', '챌린지 시작: ') + tr(ch.en, ch.ko), 'ok', 3200);
    if (G.modal === 'challenges') renderChallengesModal();
    return true;
  }
  function abandonChallenge() {
    if (!challengeActive()) return;
    G.state.challenge = { id: '', startedAt: 0 }; markDirty(); recompute(); renderChallengeBar();
    toast(tr('Challenge abandoned.', '챌린지를 포기했습니다.'), 'warn');
    if (G.modal === 'challenges') renderChallengesModal();
  }
  function checkChallengeProgress() {
    if (!challengeActive()) return;
    var ch = challengeDef();
    if ((G.state.lifetimeScore || 0) >= ch.goal) {
      G.state.challengesDone = G.state.challengesDone || {};
      G.state.challengesDone[ch.id] = nowMs();
      G.state.challenge = { id: '', startedAt: 0 };
      markDirty(); recompute(); renderChallengeBar(); burst('🏅', 16); beep('fanfare');
      toast('🏅 ' + tr('Challenge cleared: ', '챌린지 클리어: ') + tr(ch.en, ch.ko) + ' (+' + Math.round(ch.rewardCps * 100) + '% CPS forever)', 'ok', 3800);
      if (G.modal === 'challenges') renderChallengesModal();
    }
  }
  function renderChallengeBar() {
    var el = $('challengeBar'); if (!el) return;
    if (!challengeActive()) { el.classList.add('hidden'); return; }
    var ch = challengeDef();
    var pr = Math.min(1, (G.state.lifetimeScore || 0) / Math.max(1, ch.goal));
    var leftTxt = ch.timeLimitMs ? (' · ⏳ ' + Big.fmtClock(Math.max(0, G.state.challenge.startedAt + ch.timeLimitMs - nowMs()))) : '';
    el.innerHTML = '<span>' + ch.icon + ' ' + esc(tr(ch.en, ch.ko)) + ' — ' + (pr * 100).toFixed(1) + '%' + leftTxt + '</span><div class="chipTrack"><div style="width:' + (pr * 100).toFixed(1) + '%"></div></div><button type="button" class="btn tiny" id="btnAbandonChallenge">✖</button>';
    el.classList.remove('hidden');
  }
  function renderChallengesModal() {
    var html = '<p class="muted" style="font-size:12.5px">🎯 ' + tr('Challenge Runs are self-imposed rules. Clearing one grants a permanent CPS bonus and a badge.', '챌린지 런은 스스로 정하는 규칙입니다. 클리어하면 영구 CPS 보너스와 배지를 얻습니다.') + '</p>';
    (window.CHALLENGES || []).forEach(function (ch) {
      var done = G.state.challengesDone && G.state.challengesDone[ch.id];
      var active = challengeActive() && G.state.challenge.id === ch.id;
      var pr = Math.min(1, (G.state.lifetimeScore || 0) / Math.max(1, ch.goal));
      html += '<div class="challengeRow' + (active ? ' active' : '') + (done ? ' done' : '') + '"><div class="tIco">' + ch.icon + '</div><div class="tMain"><div class="tName">' + esc(tr(ch.en, ch.ko)) + ' <span class="pill">+' + Math.round(ch.rewardCps * 100) + '% CPS</span>' + (done ? ' <span class="pill pill-gold">✓ ' + tr('cleared', '클리어') + '</span>' : '') + (active ? ' <span class="pill">' + tr('ACTIVE', '진행 중') + '</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(tr(ch.descEn, ch.descKo)) + ' · ' + tr('Goal ', '목표 ') + f(ch.goal) + (active ? ' — ' + (pr * 100).toFixed(1) + '%' : '') + '</div>' +
        (active ? '<div class="progBar"><div style="width:' + (pr * 100).toFixed(1) + '%"></div></div>' : '') + '</div>' +
        (done ? '<span class="pill">✓</span>' : (active ? '<button type="button" class="btn small" data-abandon-challenge="1">' + tr('Give up', '포기') + '</button>' : '<button type="button" class="btn small btn-primary" data-start-challenge="' + ch.id + '">' + tr('Start', '시작') + '</button>')) + '</div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* ── Pet companion (#320-321) ─────────────────────────────────────────── */
  var PET_STAGES = [
    { id: 'pet-0', emoji: '🥚', en: 'Egg', ko: '알' }, { id: 'pet-1', emoji: '🐣', en: 'Chick', ko: '병아리' },
    { id: 'pet-2', emoji: '🐥', en: 'Sprout Bird', ko: '아기 새' }, { id: 'pet-3', emoji: '🦜', en: 'Parrot', ko: '앵무새' },
    { id: 'pet-4', emoji: '🦅', en: 'Sky Guardian', ko: '하늘 수호자' }, { id: 'pet-5', emoji: '🐉', en: 'Star Dragon', ko: '별 드래곤' }
  ];
  function petStage() { var lvl = (G.state.pet && G.state.pet.level) || 1; return PET_STAGES[Math.min(PET_STAGES.length - 1, Math.floor(lvl / 20))]; }
  function petInfoText() { var pet = G.state.pet || { xp: 0, level: 1 }; return tr('Level ' + pet.level + ' · ' + Math.floor(pet.xp) + ' XP · +' + (pet.level) + '% CPS', '레벨 ' + pet.level + ' · ' + Math.floor(pet.xp) + ' XP · CPS +' + (pet.level) + '%'); }
  function renderPetModal() {
    var pet = G.state.pet || { xp: 0, level: 1 };
    var nextXp = Math.ceil(Math.pow(pet.level, 2) * 40);
    var prevXp = Math.ceil(Math.pow(pet.level - 1, 2) * 40);
    var pr = Math.max(0, Math.min(1, (pet.xp - prevXp) / Math.max(1, nextXp - prevXp)));
    var html = '<div class="petBox"><div class="petEmoji">' + petStage().emoji + '</div><div class="tMain"><div class="tName">' + esc(tr(petStage().en, petStage().ko)) + ' <span class="pill">Lv.' + pet.level + '</span></div>' +
      '<div class="tDesc" id="petInfo">' + esc(petInfoText()) + '</div><div class="progBar"><div style="width:' + (pr * 100).toFixed(1) + '%"></div></div>' +
      '<div class="tDesc">' + tr('Pet stages: ', '펫 진화: ') + PET_STAGES.map(function (s) { return s.emoji; }).join(' → ') + '</div></div></div>' +
      '<p class="muted" style="font-size:12px">🐾 ' + tr('Earn XP by clicking (0.5 XP) and playing (0.2 XP/s). Each level gives +1% to all CPS.', '클릭하면 0.5 XP, 플레이하면 초당 0.2 XP를 얻습니다. 레벨마다 모든 CPS +1%.') + '</p>';
    $('modalBody').innerHTML = html;
  }

  /* ── Daily login calendar (#323) ──────────────────────────────────────── */
  function calendarRewards() {
    var base = Math.max(200, (G.state.lifetimeScore || 0) * 0.02 + (G.derived ? G.derived.manualCPS * 30 + G.derived.autoCPS * 120 : 100));
    return [base, base * 2, 30, base * 3, 60, base * 5, 120];
  }
  function claimCalendar() {
    var today = todayStrTz();
    if (G.state.calendarClaimDate === today) { toast(tr('Already claimed today — come back tomorrow!', '오늘은 이미 받았습니다 — 내일 다시 오세요!'), 'warn'); return false; }
    var day = ((G.state.calendarDay || 0) % 7) + 1;
    var rewards = calendarRewards();
    var rw = rewards[day - 1];
    if (day === 3 || day === 5 || day === 7) { G.state.stardust += rw; G.state.lifetimeStardust += rw; toast('📅 ' + tr('Day ' + day + ': +' + rw + ' stardust', 'Day ' + day + ': 스타더스트 +' + rw), 'ok'); }
    else { addScore(rw); toast('📅 ' + tr('Day ' + day + ': +' + f(rw) + ' score', 'Day ' + day + ': 점수 +' + f(rw)), 'ok'); }
    if (day === 7) { G.state.personalGlobalMult = Math.min(10, (G.state.personalGlobalMult || 1) * 1.03); toast('📅 ' + tr('Week complete! +3% CPS until erased', '7일 완주! 초기화 전까지 CPS +3%'), 'ok', 3200); }
    G.state.calendarClaimDate = today; G.state.calendarDay = day % 7;
    markDirty(); recompute(); afterPurchase(); beep('claim'); burst('📅', 8);
    if (G.modal === 'calendar') renderCalendarModal();
    return true;
  }
  function renderCalendarModal() {
    var today = todayStrTz();
    var claimedToday = G.state.calendarClaimDate === today;
    var cur = ((G.state.calendarDay || 0) % 7) + 1; // next day to claim
    var rewards = calendarRewards();
    var html = '<p class="muted" style="font-size:12.5px">📅 ' + tr('7-day login calendar — day ' + cur + ' of 7. Claim once per day (' + (streakTz() === 'kst' ? 'KST' : 'UTC') + ').', '7일 출석 달력 — ' + cur + '일차 / 7. 하루에 한 번 받을 수 있습니다 (' + (streakTz() === 'kst' ? 'KST' : 'UTC') + ').') + '</p>' +
      '<div class="calGrid">';
    for (var d = 1; d <= 7; d++) {
      var isToday = d === cur && !claimedToday;
      var done = d < cur || (d === cur && claimedToday);
      html += '<div class="calDay' + (isToday ? ' today' : '') + (done ? ' done' : '') + '"><div class="calD">D' + d + '</div><div class="calR">' + (d === 3 || d === 5 || d === 7 ? '✦ ' + rewards[d - 1] : f(rewards[d - 1])) + '</div>' + (done ? '<div>✓</div>' : '') + '</div>';
    }
    html += '</div><button type="button" class="btn btn-primary btn-block" id="calClaimBtn"' + (claimedToday ? ' disabled' : '') + '>' + (claimedToday ? tr('Claimed today — see you tomorrow', '오늘 수령 완료 — 내일 봐요') : tr('Claim Day ' + cur + ' reward', 'Day ' + cur + ' 보상 받기')) + '</button>' +
      '<p class="muted" style="font-size:12px">🔥 ' + tr('Daily login streak: ', '연속 접속: ') + (G.state.dailyStreak || 0) + tr(' days. A 7-day streak earns +3% CPS. Streak Freeze protects one missed day per week.', '일. 7일 연속이면 CPS +3%. 연속 출석 보호권은 주 1회 결석을 지켜 줍니다.') + '</p>';
    $('modalBody').innerHTML = html;
  }

  /* ── Museum & era lore (#328, #332) ───────────────────────────────────── */
  function renderMuseumModal() {
    var html = '<p class="muted" style="font-size:12.5px">🏛️ ' + tr('Era lore — every era you reach adds a hall to your museum.', '시대 설화 — 새 시대로 갈수록 박물관에 전시실이 추가됩니다.') + '</p>';
    window.ERAS.forEach(function (e) {
      var unlocked = G.state.lifetimeScore >= e.unlockAt;
      html += '<div class="loreCard' + (unlocked ? '' : ' locked') + '"><div class="loreHead">' + e.icon + ' <b>' + esc(L(e)) + '</b> <span class="pill">' + f(e.unlockAt) + '</span>' + (unlocked ? ' <span class="pill pill-gold">' + tr('visited', '방문') + '</span>' : ' 🔒') + '</div>' +
        '<div class="tDesc">' + esc(unlocked ? (lang() === 'ko' ? (e.loreKo || '') : (e.loreEn || '')) : tr('Unlocks at ' + f(e.unlockAt) + ' lifetime score.', f(e.unlockAt) + ' 누적 점수에 열립니다.')) + '</div></div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* ── Community poll (#419-420) ────────────────────────────────────────── */
  function renderPollModal() {
    var polls = Object.keys(G.polls || {}).map(function (k) { return G.polls[k]; }).filter(function (p) { return p && p.deleted !== true && p.active !== false; });
    if (!polls.length) { $('modalBody').innerHTML = '<p class="muted">' + tr('No active poll right now.', '진행 중인 투표가 없습니다.') + '</p>'; return; }
    var html = '';
    polls.forEach(function (p) {
      var my = G.myVotes && G.myVotes[p.id];
      var q = lang() === 'ko' && p.questionKo ? p.questionKo : p.question;
      var a = lang() === 'ko' && p.optionAKo ? p.optionAKo : p.optionA;
      var b = lang() === 'ko' && p.optionBKo ? p.optionBKo : p.optionB;
      var closed = p.closesAt && p.closesAt > 0 && nowMs() > p.closesAt;
      html += '<div class="pollCard"><div class="tName">' + esc(q) + '</div>' +
        (my ? '<div class="pill">✓ ' + tr('You voted: ', '내 투표: ') + esc(my.choice === 'a' ? a : b) + '</div>' : (closed ? '<div class="pill">' + tr('Closed', '마감') + '</div>' :
          '<div class="rowGap"><button type="button" class="btn small btn-primary" data-vote="' + esc(p.id) + '" data-choice="a">' + esc(a) + '</button><button type="button" class="btn small" data-vote="' + esc(p.id) + '" data-choice="b">' + esc(b) + '</button></div>')) +
        '</div>';
    });
    $('modalBody').innerHTML = html;
  }
  function votePoll(pollId, choice) {
    if (!G.user || G.guest) { toast(tr('Sign in to vote.', '투표는 로그인 후 가능합니다.'), 'warn'); return; }
    if (G.myVotes && G.myVotes[pollId]) { toast(tr('You already voted on this poll.', '이미 투표했습니다.'), 'warn'); return; }
    var now = nowMs();
    S.set('pollVotes/' + G.user.uid + '/' + pollId, { pollId: pollId, uid: G.user.uid, choice: choice === 'b' ? 'b' : 'a', at: now, deleted: false })
      .then(function () { G.myVotes[pollId] = { choice: choice }; toast('📊 ' + tr('Vote recorded!', '투표 완료!'), 'ok'); renderPollModal(); })
      .catch(function () { toast(tr('Could not record the vote.', '투표를 저장하지 못했습니다.'), 'err'); });
  }

  /* ── CPS mini test (#355) ─────────────────────────────────────────────── */
  /* Lazily create G.cpsTest so the default "Tap to start" pad works on the very first tap
     (the modal can be opened from Stats / More without ever pressing a 10s/30s/60s tab). */
  function ensureCpsTest() {
    var ct = G.cpsTest;
    if (!ct || typeof ct !== 'object') ct = G.cpsTest = { sec: 10, running: false, startAt: 0, clicks: 0, until: 0, done: false };
    if ([10, 30, 60].indexOf(ct.sec) < 0) ct.sec = 10;
    return ct;
  }
  function cpsBestsObj() {
    var s = G.state; if (!s) return { s10: 0, s30: 0, s60: 0 };
    if (!s.cpsBests || typeof s.cpsBests !== 'object') s.cpsBests = { s10: 0, s30: 0, s60: 0 };
    ['s10', 's30', 's60'].forEach(function (k) { var v = Number(s.cpsBests[k]); s.cpsBests[k] = (isFinite(v) && v > 0) ? Math.min(1e6, v) : 0; });
    return s.cpsBests;
  }
  function startCpsTest(sec) {
    sec = Number(sec) || 10;
    if ([10, 30, 60].indexOf(sec) < 0) sec = 10;
    G.cpsTest = { sec: sec, running: false, startAt: 0, clicks: 0, until: 0, done: false };
    renderCpsTestModal();
  }
  function cpsTestClick() {
    var ct = ensureCpsTest();
    if (ct.done) return;
    var started = false;
    if (!ct.running) { ct.running = true; ct.startAt = nowMs(); ct.until = ct.startAt + ct.sec * 1000; started = true; }
    if (nowMs() > ct.until) return finishCpsTest();
    ct.clicks++;
    if (started) renderCpsTestModal(); // swap the pad into the live layout on the first tap
    updateCpsTestLive();
  }
  function finishCpsTest() {
    var ct = G.cpsTest; if (!ct || ct.done) return;
    ct.done = true; ct.running = false;
    var cps = Math.round(ct.clicks / Math.max(0.1, ct.sec) * 10) / 10;
    var cb = cpsBestsObj(); var key = 's' + ct.sec;
    var isBest = ct.clicks > (cb[key] || 0);
    if (isBest) cb[key] = ct.clicks;
    markDirty(); beep('claim');
    toast('⚡ ' + tr('CPS test: ' + ct.clicks + ' clicks in ' + ct.sec + 's = ' + cps + ' CPS', 'CPS 테스트: ' + ct.sec + '초에 ' + ct.clicks + '회 = ' + cps + ' CPS') + (isBest ? ' 🏆 ' + tr('NEW RECORD!', '신기록!') : ''), 'ok', 3400);
    renderCpsTestModal();
  }
  function updateCpsTestLive() {
    var ct = G.cpsTest; if (!ct || !ct.running || ct.done) return;
    var now = nowMs();
    if (now > ct.until) { finishCpsTest(); return; }
    var el2 = $('cpsClock'); if (el2) el2.textContent = ((ct.until - now) / 1000).toFixed(1) + 's';
    var el = $('cpsLive'); if (el) el.textContent = '⚡ ' + ct.clicks + ' (' + (ct.clicks / Math.max(0.2, (now - ct.startAt) / 1000)).toFixed(1) + ' cps)';
  }
  function renderCpsTestModal() {
    var ct = ensureCpsTest();
    var cb = cpsBestsObj();
    var html = '<p class="muted" style="font-size:12.5px">⚡ ' + tr('Tap for 10 / 30 / 60 seconds. Your bests are stored in your save.', '10 / 30 / 60초 동안 탭하세요. 최고 기록은 저장됩니다.') + '</p>' +
      '<div class="tabs"><button type="button" class="' + (ct.sec === 10 ? 'active' : '') + '" data-cps-sec="10">10s</button><button type="button" class="' + (ct.sec === 30 ? 'active' : '') + '" data-cps-sec="30">30s</button><button type="button" class="' + (ct.sec === 60 ? 'active' : '') + '" data-cps-sec="60">60s</button></div>' +
      '<button type="button" class="cpsPad" id="cpsPad">' + (ct.done ? '<span>' + ct.clicks + ' ' + tr('clicks', '회') + ' · ' + (ct.clicks / Math.max(0.1, ct.sec)).toFixed(1) + ' CPS</span><small>' + tr('Press Restart to go again', '다시 하려면 재시작을 누르세요') + '</small>' : (ct.running ? '<span id="cpsLive">⚡ ' + ct.clicks + '</span><small id="cpsClock">' + ct.sec + 's</small>' : '<span>👆 ' + tr('Tap to start', '탭해서 시작') + '</span><small>' + ct.sec + ' ' + tr('seconds', '초') + '</small>')) + '</button>' +
      '<div class="rowGap" style="margin-top:8px"><button type="button" class="btn small btn-primary" id="btnCpsRestart">🔄 ' + tr('Restart', '재시작') + '</button>' +
      '<span class="muted">' + tr('Best: 10s ', '최고: 10초 ') + (cb.s10 || 0) + ' · 30s ' + (cb.s30 || 0) + ' · 60s ' + (cb.s60 || 0) + '</span></div>';
    $('modalBody').innerHTML = html;
  }

  /* ── Goal pin (#333) ──────────────────────────────────────────────────── */
  function goalData() { try { return JSON.parse(localStorage.getItem('clicker_goal_v1') || 'null'); } catch (e) { return null; } }
  function setGoal(data) { try { if (data) localStorage.setItem('clicker_goal_v1', JSON.stringify(data)); else localStorage.removeItem('clicker_goal_v1'); } catch (e) { } renderGoalChip(); }
  function goalEtaText() {
    var g = goalData(); if (!g) return '';
    var need = g.target - (G.state.lifetimeScore || 0);
    if (need <= 0) return '🏆 ' + tr('Goal reached!', '목표 달성!');
    var rate = (G.derived.autoCPS || 0) + (G.derived.manualCPS || 0) * 3;
    if (!(rate > 0)) return '—';
    return Big.fmtDuration((need / rate) * 1000);
  }
  function renderGoalChip() {
    var el = $('goalChip'); if (!el) return;
    var g = goalData();
    if (!g || !G.state) { el.classList.add('hidden'); return; }
    el.textContent = '🎯 ' + g.label + ' — ETA ' + goalEtaText();
    el.classList.remove('hidden');
  }
  function renderGoalModal() {
    var g = goalData() || { label: '', target: 0 };
    var html = '<p class="muted" style="font-size:12.5px">🎯 ' + tr('Pin a target score / era to the top bar with a live ETA.', '목표 점수나 시대를 상단 바에 고정하면 예상 남은 시간이 표시됩니다.') + '</p>' +
      '<div class="rowGap"><input type="number" id="goalInput" min="1" placeholder="' + tr('Custom target (lifetime score)', '목표 누적 점수 직접 입력') + '" value="' + (g.target || '') + '"><button type="button" class="btn small btn-primary" id="btnSetGoal">' + tr('Pin', '고정') + '</button><button type="button" class="btn small" id="btnClearGoal">' + tr('Clear', '해제') + '</button></div>' +
      '<h4>' + tr('Or pick an era', '시대 선택') + '</h4><div class="rowGap">' +
      window.ERAS.filter(function (e) { return G.state.lifetimeScore < e.unlockAt; }).slice(0, 6).map(function (e) { return '<button type="button" class="btn small" data-goal-era="' + e.id + '">' + e.icon + ' ' + esc(L(e)) + ' · ' + f(e.unlockAt) + '</button>'; }).join('') + '</div>' +
      '<p class="muted" id="goalEta" style="font-size:12.5px;margin-top:8px">' + (g.label ? '🎯 ' + esc(g.label) + ' — ' + esc(goalEtaText()) : '') + '</p>';
    $('modalBody').innerHTML = html;
  }

  /* ── Inbox (#48-49) ───────────────────────────────────────────────────── */
  function renderInboxModal() {
    var msgs = Object.keys(G.inbox || {}).map(function (k) { return G.inbox[k]; }).filter(function (m) { return m && m.deleted !== true; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    var html = '<p class="muted" style="font-size:12.5px">📬 ' + tr('Messages from the Admin. Opening a message sends a read receipt.', '관리자 메시지입니다. 열면 읽음 확인이 전송됩니다.') + '</p>';
    if (!msgs.length) html += '<p class="muted">' + tr('Your inbox is empty.', '인박스가 비어 있습니다.') + '</p>';
    msgs.forEach(function (m) {
      html += '<div class="inboxRow' + (m.read ? '' : ' unread') + '"><div class="tMain"><div class="tName">' + (m.read ? '✉️ ' : '🔵 ') + esc(m.title) + ' <span class="pill">' + esc(m.kind || 'message') + '</span></div>' +
        '<div class="tDesc">' + esc(m.message) + '</div><div class="tDesc muted">' + new Date(m.at || 0).toLocaleString() + (m.readAt ? ' · ' + tr('read ', '읽음 ') + new Date(m.readAt).toLocaleString() : '') + '</div></div>' +
        (m.read ? '' : '<button type="button" class="btn small btn-primary" data-read-msg="' + esc(m.id) + '">' + tr('Mark read', '읽음') + '</button>') + '</div>';
    });
    $('modalBody').innerHTML = html;
  }
  function markInboxRead(id) {
    var m = G.inbox && G.inbox[id]; if (!m || m.read === true) return;
    var rec = { id: m.id, from: m.from || 'admin', title: m.title || '', message: m.message || '', at: m.at || 0, read: true, readAt: nowMs(), kind: m.kind || 'message', deleted: false };
    S.set('inbox/' + G.user.uid + '/' + id, rec).then(function () { m.read = true; m.readAt = rec.readAt; updateBadges(); if (G.modal === 'inbox') renderInboxModal(); }).catch(function () { toast(tr('Could not mark as read.', '읽음 처리 실패.'), 'err'); });
  }

  /* ── Redeem codes (#135) ──────────────────────────────────────────────── */
  function renderRedeemModal() {
    var html = '<p class="muted" style="font-size:12.5px">🎟️ ' + tr('Enter a promo code from the Admin (case-insensitive). Each code can be used once per account.', '관리자가 알려 준 프로모 코드를 입력하세요 (대소문자 무관). 코드는 계정당 한 번만 사용할 수 있습니다.') + '</p>' +
      '<div class="rowGap"><input type="text" id="redeemInput" maxlength="24" placeholder="' + tr('CODE', '코드') + '" style="text-transform:uppercase;flex:1;min-width:150px"><button type="button" class="btn small btn-primary" id="btnRedeemCode">' + tr('Redeem', '교환') + '</button></div>' +
      '<div id="redeemMsg" class="muted" style="font-size:12px;min-height:16px;margin-top:6px"></div>';
    var done = (G.redeems || []);
    if (done.length) html += '<h4>' + tr('Redeemed', '사용한 코드') + '</h4><div class="rowGap">' + done.map(function (c) { return '<span class="pill">✓ ' + esc(c) + '</span>'; }).join('') + '</div>';
    $('modalBody').innerHTML = html;
  }
  function redeemCode(raw) {
    var code = String(raw || '').trim().toUpperCase();
    var msg = $('redeemMsg');
    function say(txt) { if (msg) msg.textContent = txt; toast('🎟️ ' + txt, 'warn'); }
    if (!G.user || G.guest) { say(tr('Sign in to redeem codes.', '코드 교환은 로그인 후 가능합니다.')); return Promise.resolve(false); }
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) { say(tr('Codes are 3–24 letters/digits.', '코드는 3~24자의 영문·숫자입니다.')); return Promise.resolve(false); }
    if (G.redeems && G.redeems.indexOf(code) >= 0) { say(tr('You already redeemed this code.', '이미 사용한 코드입니다.')); return Promise.resolve(false); }
    return S.get('redeemCodes/' + code).then(function (def) {
      if (!def || def.deleted === true || def.active !== true) { say(tr('Invalid or inactive code.', '유효하지 않거나 비활성 코드입니다.')); return false; }
      if (def.expiresAt && def.expiresAt > 0 && nowMs() > def.expiresAt) { say(tr('This code has expired.', '기간이 지난 코드입니다.')); return false; }
      if ((def.uses || 0) >= (def.maxUses || 0)) { say(tr('This code has reached its usage limit.', '사용 한도를 넘은 코드입니다.')); return false; }
      var uid = G.user.uid; var now = nowMs();
      var updates = {};
      updates['redeemClaims/' + uid + '/' + code] = { code: code, uid: uid, rewardType: def.rewardType, rewardValue: def.rewardValue || 0, themeId: def.themeId || '', claimed: true, at: now, deleted: false };
      updates['redeemCodes/' + code + '/uses'] = (def.uses || 0) + 1;
      return S.update(updates).then(function () {
        applyTaskReward(def.rewardType, def.rewardValue || 0, def.themeId);
        if (def.rewardType === 'eventCurrency') G.state.eventCurrency += 0;
        G.redeems = (G.redeems || []).concat([code]);
        markDirty(); recompute(); afterPurchase(); beep('claim'); burst('🎟️', 12);
        var msgTxt = tr('Redeemed! ', '교환 완료! ') + rewardText(def.rewardType, def.rewardValue || 0) + (def.rewardType === 'theme' && def.themeId ? ' — ' + def.themeId : '');
        toast('🎟️ ' + msgTxt, 'ok', 3400);
        if (G.modal === 'redeem') renderRedeemModal();
        return true;
      }).catch(function () {
        say(tr('Could not redeem — the code may have just run out.', '교환하지 못했습니다 — 방금 소진되었을 수 있습니다.')); return false;
      });
    }).catch(function () { say(tr('Could not check the code (offline?).', '코드를 확인하지 못했습니다 (오프라인?).')); return false; });
  }

  /* ── Friends & invite (#378, #411) ────────────────────────────────────── */
  function renderFriendsModal() {
    var fids = Object.keys(G.friends || {}).filter(function (k) { return G.friends[k] === true; });
    var link = location.origin + location.pathname + '?ref=' + ((G.user && G.user.uid) || '');
    var html = '<p class="muted" style="font-size:12.5px">👥 ' + tr('Friends are other player UIDs. Add one to see them highlighted on the board.', '친구는 다른 플레이어의 UID입니다. 추가하면 리더보드에서 강조 표시됩니다.') + '</p>' +
      '<div class="rowGap"><input type="text" id="friendUidInput" maxlength="64" placeholder="' + tr('Friend UID', '친구 UID') + '" style="flex:1;min-width:150px"><button type="button" class="btn small btn-primary" id="btnAddFriend">' + tr('Add friend', '친구 추가') + '</button></div>' +
      '<div class="rowGap" style="margin-top:8px">' + (fids.length ? fids.map(function (fid) { var e = G.leaderboard[fid]; return '<span class="pill">' + esc(e ? e.name : fid) + ' <button type="button" class="btn tiny" data-remove-friend="' + esc(fid) + '">×</button></span>'; }).join('') : '<span class="muted">' + tr('No friends yet.', '아직 친구가 없습니다.') + '</span>') + '</div>' +
      '<h4>🔗 ' + tr('Invite link', '초대 링크') + '</h4><div class="rowGap"><input type="text" id="inviteLink" readonly value="' + esc(link) + '" style="flex:1;min-width:150px"><button type="button" class="btn small" id="btnCopyInvite">' + tr('Copy', '복사') + '</button></div>' +
      '<p class="muted" style="font-size:12px">' + tr('When a new player signs up through your link, the referral is logged for the admin.', '새 플레이어가 내 링크로 가입하면 관리자에게 추천 기록이 남습니다.') + '</p>';
    $('modalBody').innerHTML = html;
  }
  function addFriend(uid) {
    uid = String(uid || '').trim(); if (!/^[A-Za-z0-9_-]{4,64}$/.test(uid) || uid === (G.user && G.user.uid)) { toast(tr('Enter a valid UID.', '올바른 UID를 입력하세요.'), 'warn'); return; }
    S.set('friends/' + G.user.uid + '/' + uid, true).then(function () { G.friends[uid] = true; toast('👥 ' + tr('Friend added', '친구 추가됨'), 'ok'); renderFriendsModal(); }).catch(function () { toast(tr('Could not add friend.', '친구를 추가하지 못했습니다.'), 'err'); });
  }
  function removeFriend(uid) {
    S.set('friends/' + G.user.uid + '/' + uid, false).then(function () { G.friends[uid] = false; renderFriendsModal(); }).catch(function () { });
  }

  /* ── Tournaments (#136-138), Hall of fame (#382) ──────────────────────── */
  function renderTournamentModal() {
    var list = Object.keys(G.tournaments || {}).map(function (k) { return G.tournaments[k]; }).filter(function (x) { return x && x.deleted !== true; });
    if (!list.length) { $('modalBody').innerHTML = '<p class="muted">' + tr('No tournaments scheduled right now.', '예정된 토너먼트가 없습니다.') + '</p>'; return; }
    var html = '';
    list.forEach(function (x) {
      var live = x.status === 'running' || (x.startAt <= nowMs() && x.endsAt > nowMs());
      var ex = (x.exclude || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      var wl = (x.whitelist || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      var eligible = !G.user || (wl.length === 0 || wl.indexOf(G.user.uid) >= 0) && ex.indexOf(G.user.uid) < 0;
      html += '<div class="tourCard' + (live ? ' live' : '') + '"><div class="tName">🏟️ ' + esc(x.name) + ' <span class="pill">' + esc(x.status) + '</span>' + (live ? ' <span class="pill pill-gold">LIVE</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(x.rules || '') + '</div><div class="tDesc">🎁 ' + esc(x.prize || '') + '</div>' +
        '<div class="tDesc muted">' + new Date(x.startAt || 0).toLocaleString() + ' → ' + new Date(x.endsAt || 0).toLocaleString() + (eligible ? '' : ' · ⛔ ' + tr('not eligible', '참가 대상 아님')) + '</div>' +
        (x.snapshot ? '<details><summary class="btn small">' + tr('Standings snapshot', '순위 스냅샷') + '</summary><pre class="snapPre">' + esc(x.snapshot) + '</pre></details>' : '') + '</div>';
    });
    $('modalBody').innerHTML = html;
  }
  function renderHallOfFameModal() {
    var list = Object.keys(G.hallOfFame || {}).map(function (k) { return G.hallOfFame[k]; }).filter(function (x) { return x && x.deleted !== true; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    var arch = Object.keys(G.monthlyArchive || {}).map(function (k) { return G.monthlyArchive[k]; }).filter(function (x) { return x && x.deleted !== true; }).sort(function (a, b) { return String(b.month).localeCompare(String(a.month)); });
    var html = '<h4>🏛️ ' + tr('Hall of Fame', '명예의 전당') + '</h4>';
    if (!list.length) html += '<p class="muted">' + tr('No entries yet.', '아직 항목이 없습니다.') + '</p>';
    list.forEach(function (x) { html += '<div class="hofRow"><b>' + esc(x.title) + '</b> — ' + esc(x.winner) + ' <span class="muted">' + esc(x.note || '') + ' · ' + new Date(x.at || 0).toLocaleDateString() + '</span></div>'; });
    html += '<h4>🗓️ ' + tr('Monthly archives', '월간 아카이브') + '</h4>';
    if (!arch.length) html += '<p class="muted">' + tr('No archives yet.', '아직 아카이브가 없습니다.') + '</p>';
    arch.forEach(function (a) { html += '<details class="archRow"><summary>📦 ' + esc(a.month) + '</summary><pre class="snapPre">' + esc(a.data || '') + '</pre></details>'; });
    $('modalBody').innerHTML = html;
  }

  /* ── Wrapped (#437) ───────────────────────────────────────────────────── */
  function renderWrappedModal() {
    var s = G.state, d = G.derived;
    var days = Math.max(1, Math.ceil((s.playtimeSeconds || 0) / 86400));
    var top = window.CATALOG.filter(function (c) { return (s.owned[c.id] || 0) > 0; }).sort(function (a, b) { return (b.cps * (s.owned[b.id] || 0)) - (a.cps * (s.owned[a.id] || 0)); })[0];
    var era = window.ERAS.slice().reverse().filter(function (e) { return s.lifetimeScore >= e.unlockAt; })[0];
    var html = '<div class="wrapped"><h3>🎁 ' + tr('Your Clicker Wrapped', '나의 클리커 결산') + '</h3>' +
      '<div class="wrapRow"><span>🏆 ' + tr('Lifetime score', '누적 점수') + '</span><b>' + f(s.lifetimeScore) + '</b></div>' +
      '<div class="wrapRow"><span>👆 ' + tr('Manual clicks', '수동 클릭') + '</span><b>' + (s.totalManualClicks || 0).toLocaleString() + '</b></div>' +
      '<div class="wrapRow"><span>⏱️ ' + tr('Playtime', '플레이 시간') + '</span><b>' + Big.fmtDuration((s.playtimeSeconds || 0) * 1000) + ' (' + days + 'd)</b></div>' +
      '<div class="wrapRow"><span>🔥 ' + tr('Best combo', '최고 콤보') + '</span><b>' + (s.bestCombo || 0) + '</b></div>' +
      '<div class="wrapRow"><span>⚡ ' + tr('Peak manual CPS', '수동 CPS 최고') + '</span><b>' + f(s.peakManualCPS || 0) + '</b></div>' +
      '<div class="wrapRow"><span>♾️ ' + tr('Prestiges / Supernovas', '환생 / 초신성') + '</span><b>' + (s.prestiges || 0) + ' / ' + (s.supernovas || 0) + '</b></div>' +
      '<div class="wrapRow"><span>🎖️ ' + tr('Achievements', '업적') + '</span><b>' + Object.keys(s.achievements || {}).filter(function (k) { return s.achievements[k]; }).length + '</b></div>' +
      '<div class="wrapRow"><span>🗺️ ' + tr('Farthest era', '최고 도달 시대') + '</span><b>' + (era ? era.icon + ' ' + L(era) : '—') + '</b></div>' +
      '<div class="wrapRow"><span>💛 ' + tr('Favorite helper', '최애 도우미') + '</span><b>' + (top ? top.icon + ' ' + L(top) + ' ×' + (s.owned[top.id] || 0) : '—') + '</b></div>' +
      '<div class="wrapRow"><span>🔥 ' + tr('Daily streak', '연속 접속') + '</span><b>' + (s.dailyStreak || 0) + ' ' + tr('days', '일') + '</b></div>' +
      '</div>';
    $('modalBody').innerHTML = html;
  }

  /* ── Feedback (#428) ──────────────────────────────────────────────────── */
  function renderFeedbackModal() {
    var html = '<p class="muted" style="font-size:12.5px">✉️ ' + tr('Send a bug report or idea to the Admin. Replies appear in your Inbox.', '버그 신고나 아이디어를 관리자에게 보내세요. 답장은 인박스에 도착합니다.') + '</p>' +
      '<div class="rowGap"><select id="fbCategory"><option value="bug">🐞 ' + tr('Bug', '버그') + '</option><option value="balance">⚖️ ' + tr('Balance', '밸런스') + '</option><option value="theme">🎨 ' + tr('Theme', '테마') + '</option><option value="admin">🛡️ ' + tr('Admin', '관리') + '</option><option value="other">💬 ' + tr('Other', '기타') + '</option></select></div>' +
      '<textarea id="fbMessage" rows="4" maxlength="1000" placeholder="' + tr('What happened? What would you like to see?', '무슨 일이 있었나요? 어떤 점을 바꾸고 싶나요?') + '" style="margin-top:6px"></textarea>' +
      '<button type="button" class="btn btn-primary btn-block" id="btnSendFeedback" style="margin-top:6px">' + tr('Send feedback', '피드백 보내기') + '</button>' +
      '<p class="muted" style="font-size:11.5px">🔒 ' + tr('Only you and the Admin can read your ticket.', '본인과 관리자만 내용을 볼 수 있습니다.') + '</p>';
    $('modalBody').innerHTML = html;
  }
  function submitFeedback() {
    var m = $('fbMessage'); var cat = $('fbCategory');
    var text = m ? m.value.trim() : '';
    if (text.length < 2) { toast(tr('Please write a short message first.', '먼저 내용을 적어 주세요.'), 'warn'); return; }
    if (!G.user || G.guest) { toast(tr('Sign in to send feedback.', '피드백은 로그인 후 보내실 수 있습니다.'), 'warn'); return; }
    var now = nowMs();
    var rec = { uid: G.user.uid, email: G.user.email || '', category: (cat && cat.value) || 'other', message: text.slice(0, 1000), build: '1.1.0', lang: lang(), status: 'new', createdAt: now, updatedAt: now, deleted: false };
    S.push('feedback', rec).then(function () { toast('✉️ ' + tr('Feedback sent — thank you!', '피드백을 보냈습니다 — 감사합니다!'), 'ok', 3000); if (G.modal === 'feedback') closeModal(); }).catch(function () { toast(tr('Could not send feedback right now.', '지금은 피드백을 보낼 수 없습니다.'), 'err'); });
  }

  /* ── Static info modals (#429, #230, #494) ────────────────────────────── */
  function renderRulesModal() {
    var lines = lang() === 'ko' ? [
      '공정 플레이: 자동 클릭·매크로·스크립트는 금지입니다 (로봇 감지 시 플래그가 붙습니다).',
      '모든 저장은 서버 규칙으로 검증됩니다 — 점수는 누적 점수를 넘을 수 없고, 관리자 필드는 플레이어가 바꿀 수 없습니다.',
      '관리자가 동결/점검/관전 모드를 켜면 클릭과 저장이 일시 중지됩니다.',
      '모든 삭제는 소프트 삭제이며, 계정 삭제는 관리자가 요청을 검토합니다.',
      '버그를 발견하면 피드백으로 알려 주세요. 악용하지 말아 주세요!',
      '관리자 판단(플래그·타임아웃·차단)이 잘못됐다고 생각되면 데이터 페이지의 "이의 신청"에 남겨 주세요.'
    ] : [
      'Fair play: no auto-clickers, macros or scripts (robotic click rhythm gets a flag).',
      'Every save is validated by server rules — score can never exceed lifetime score and admin fields cannot be changed by players.',
      'When an admin enables freeze / maintenance / spectator mode, clicking and saving pause.',
      'Every deletion is a soft delete; account deletion requests are reviewed by the admin.',
      'Found a bug? Report it through Feedback — please do not abuse it!',
      'Think a flag, timeout or ban was a mistake? Leave a note in the Fair-play appeal box on the Data page.'
    ];
    $('modalBody').innerHTML = '<ul>' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
  }
  function renderPrivacyModal() {
    var lines = lang() === 'ko' ? [
      '저장되는 정보: 이메일, 표시 이름, Firebase UID, 게임 진행 데이터, 최근 접속 시각, IP 주소(활동 기록용), 기기 정보(브라우저).',
      '공개되는 정보: 리더보드의 표시 이름, 점수, 수동/자동 CPS, 스타더스트, 연속 접속, 테마, 에픽 수, 업적 수(이름 숨기기 옵션으로 "Player #xxxx" 표시 가능).',
      '비공개: 저장 데이터(saves), 이의 신청, 인박스, 제출한 피드백, 계정 삭제 요청은 본인과 관리자만 볼 수 있습니다.',
      '비밀번호는 Firebase Auth에만 저장되며 이 게임은 비밀번호를 읽거나 저장하지 않습니다.',
      '계정 삭제를 원하면 데이터 페이지의 "계정 삭제 요청"을 보내 주세요. 모든 데이터는 소프트 삭제됩니다.'
    ] : [
      'Stored: email, display name, Firebase UID, game progress, last seen time, IP address (activity log), device info (browser).',
      'Public: leaderboard display name, score, manual/auto CPS, stardust, streak, theme, epic count and achievement count (you can hide your name as "Player #xxxx").',
      'Private: your save, appeals, inbox, feedback tickets and deletion requests are visible only to you and the Admin.',
      'Passwords live only in Firebase Auth — this game never reads or stores them.',
      'Want your account removed? Use "Request account deletion" on the Data page. All data is soft-deleted.'
    ];
    $('modalBody').innerHTML = '<ul>' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
  }
  function renderGlossaryModal() {
    var terms = [['CPS', 'clicks per second — your score gain rate'], ['Lifetime score', 'total score ever earned (never resets on prestige)'], ['Epic', 'one-time permanent ×CPS unlock'], ['Prestige', 'reset score/items for a permanent CPS bonus'], ['Supernova', 'second-layer prestige (from Prestige 3)'], ['Stardust', 'second currency for generators & upgrades'], ['Milestone', 'own 10/25/50/100/200 of an item for +25% each'], ['Synergy', 'one item boosts another'], ['Combo', 'consecutive taps give up to +50%'], ['Crit', 'chance for a big multiplier click'], ['Happy Hour', 'admin-scheduled ×CPS window'], ['Challenge run', 'self-imposed rule set with permanent reward'], ['Gift Tree', 'admin gifts you open for % of your score'], ['Overdrive / Surge / Warp', 'active skills']];
    var html = '<table class="runTable"><tbody>' + terms.map(function (tc) { return '<tr><td><b>' + esc(tc[0]) + '</b></td><td>' + esc(tc[1]) + '</td></tr>'; }).join('') + '</tbody></table>';
    $('modalBody').innerHTML = html;
  }

  /* ── Ghost duel (#379) ────────────────────────────────────────────────── */
  function renderDuelModal() {
    var rows = boardEntries().sort(function (a, b) { return (b.score || 0) - (a.score || 0); });
    var myUid = G.user && G.user.uid;
    var myScore = G.state.lifetimeScore || 0;
    var target = rows.filter(function (e) { return e.uid !== myUid && (e.score || 0) > myScore; }).sort(function (a, b) { return (a.score || 0) - (b.score || 0); })[0];
    var html = '<p class="muted" style="font-size:12.5px">⚔️ ' + tr('Ghost duel: pick the next player above you and try to catch their score.', '고스트 대결: 바로 위 플레이어를 따라잡아 보세요.') + '</p>';
    if (!target) html += '<p class="muted">👑 ' + tr('No one is above you — you are #1!', '위에 아무도 없습니다 — 1위입니다!') + '</p>';
    else {
      var need = (target.score || 0) - myScore;
      var rate = (G.derived.autoCPS || 0) + (G.derived.manualCPS || 0) * 3;
      html += '<div class="duelCard"><div class="tName">⚔️ ' + esc(target.name) + ' <span class="pill">' + f(target.score) + '</span></div>' +
        '<div class="tDesc">' + tr('You need ', '필요: ') + '<b>+' + f(need) + '</b>' + (rate > 0 ? ' · ' + tr('ETA ', '예상 ') + Big.fmtDuration((need / rate) * 1000) : '') + '</div>' +
        '<div class="progBar"><div style="width:' + Math.min(100, (myScore / Math.max(1, target.score)) * 100).toFixed(1) + '%"></div></div>' +
        '<div class="tDesc muted">' + tr('Their manual CPS peak: ', '상대 수동 CPS 최고: ') + f(target.peakManualCPS || 0) + ' · ' + tr('auto: ', '자동: ') + f(target.autoCPS || 0) + '</div></div>';
    }
    var top = rows.slice(0, 8);
    html += '<h4>' + tr('Leaderboard', '리더보드') + '</h4>' + top.map(function (e, i) { return '<div class="boardRow' + (e.uid === myUid ? ' me' : '') + '"><div class="rank">#' + (i + 1) + '</div><div class="bName">' + esc(e.name) + '</div><div class="muted">' + f(e.score) + '</div></div>'; }).join('');
    $('modalBody').innerHTML = html;
  }

  /* ── Class showcase / smartboard view (#410) ──────────────────────────── */
  function renderShowcaseModal() {
    var rows = boardEntries().sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 10);
    var html = '<div class="showcase"><h2>📺 ' + tr('Class Showcase', '학급 쇼케이스') + '</h2><ol>' + rows.map(function (e) { return '<li><b>' + esc(e.name) + '</b> — ' + f(e.score) + '</li>'; }).join('') + '</ol>' +
      '<p class="muted">' + tr('Open /admin/ → Showcase for the full smartboard view with QR code.', '/admin/ → 쇼케이스에서 QR 코드가 있는 전광판 화면을 열 수 있습니다.') + '</p></div>';
    $('modalBody').innerHTML = html;
  }

  /* ── Admin floating quick actions (#498, admin only) ──────────────────── */
  function adminGameAction(kind) {
    if (!isAdmin()) return;
    var now = nowMs();
    var uid = G.user.uid;
    if (kind === 'fireworks') S.set('economy/globalPulse', { id: 'pulse-' + now, type: 'fireworks', at: now }).then(function () { toast('🎆 Fireworks sent to everyone!', 'ok'); }).catch(function () { toast('Failed', 'err'); });
    else if (kind === 'storm') S.set('economy/globalPulse', { id: 'pulse-' + now, type: 'storm', at: now }).catch(function () { });
    else if (kind === 'forcesave') S.set('economy/globalPulse', { id: 'pulse-' + now, type: 'forcesave', at: now }).catch(function () { });
    else if (kind === 'reload') S.set('economy/globalPulse', { id: 'pulse-' + now, type: 'reload', at: now }).catch(function () { });
    else if (kind === 'freeze') { var val = !G.freezeClicking; S.update({ 'settings/freezeClicking': val, 'settings/updatedAt': now, 'settings/updatedBy': uid }).then(function () { toast(val ? '❄️ Clicking frozen' : '▶️ Clicking unfrozen', 'ok'); }).catch(function () { toast('Failed', 'err'); }); }
    else if (kind === 'lockdown') { var lv = !G.settings.lockdownMode; S.update({ 'settings/lockdownMode': lv, 'settings/updatedAt': now, 'settings/updatedBy': uid }).then(function () { toast(lv ? '🚨 Lockdown ON' : '✅ Lockdown OFF', 'ok'); }).catch(function () { toast('Failed', 'err'); }); }
  }
  function renderAdminDrawerModal() {
    if (!isAdmin()) return;
    var html = '<p class="muted" style="font-size:12.5px">🛡️ ' + tr('Admin quick actions (visible to admins only — players never see this button).', '관리자 빠른 작업 (관리자에게만 보이며 플레이어는 이 버튼을 볼 수 없습니다).') + '</p>' +
      '<div class="rowGap"><a class="btn small btn-primary" href="/admin/">🛡️ ' + tr('Open Admin Panel', '관리자 패널 열기') + '</a>' +
      '<a class="btn small" href="/admin/#board">🏆 ' + tr('Leaderboard admin', '리더보드 관리') + '</a>' +
      '<a class="btn small" href="/admin/#users">👥 ' + tr('Users', '사용자') + '</a></div>' +
      '<h4>' + tr('Live pulses (everyone)', '실시간 신호 (전체)') + '</h4><div class="rowGap">' +
      '<button type="button" class="btn small" data-adm-action="fireworks">🎆 ' + tr('Fireworks', '불꽃놀이') + '</button>' +
      '<button type="button" class="btn small" data-adm-action="storm">🌩️ ' + tr('Gold storm', '골드 스톰') + '</button>' +
      '<button type="button" class="btn small" data-adm-action="forcesave">💾 ' + tr('Force save', '강제 저장') + '</button>' +
      '<button type="button" class="btn small btn-danger" data-adm-action="reload">🔄 ' + tr('Reload all', '전체 새로고침') + '</button></div>' +
      '<h4>' + tr('Switches', '스위치') + '</h4><div class="rowGap">' +
      '<button type="button" class="btn small ' + (G.freezeClicking ? 'btn-danger' : '') + '" data-adm-action="freeze">❄️ ' + (G.freezeClicking ? tr('Unfreeze clicking', '클릭 동결 해제') : tr('Freeze clicking', '클릭 동결')) + '</button>' +
      '<button type="button" class="btn small ' + (G.settings.lockdownMode ? 'btn-danger' : '') + '" data-adm-action="lockdown">🚨 ' + (G.settings.lockdownMode ? tr('Lift lockdown', '긴급 잠금 해제') : tr('Lockdown Mode', '긴급 잠금 모드')) + '</button></div>';
    $('modalBody').innerHTML = html;
  }

  function renderHotkeysModal() {
    var keys = [['Space / custom key (F also works)', 'Click the spacebar (two-key mode)'], ['1 – 9', 'Buy the matching helper in the current era'], ['B', 'Smart buy — best ROI affordable helper'], ['T', 'Tasks & Quests'], ['S', 'Stats'], ['P', 'Leaderboard'], ['M', 'More menu'], ['U', 'Switch universe (Home / Stardust)'], ['?', 'This cheat-sheet'], ['Esc', 'Close any modal / exit Zen & clean frame'], ['↑↑↓↓←→←→BA', '…something secret?']];
    $('modalBody').innerHTML = '<table class="runTable"><tbody>' + keys.map(function (k) { return '<tr><td><kbd>' + esc(k[0]) + '</kbd></td><td>' + esc(k[1]) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<div class="rowGap" style="margin-top:8px"><button type="button" class="btn small btn-primary" id="btnReplayGuide">🎓 ' + tr('Replay the first-time guide', '첫 방문 가이드 다시 보기') + '</button></div>';
  }

  function submitRunLog(mode) {
    var s = G.state; if (!s) return;
    var id = 'r' + nowMs().toString(36);
    var keys = Object.keys(s.runs || {});
    s.runs[id] = { at: nowMs(), score: s.lifetimeScore, cps: G.derived.autoCPS + G.derived.manualCPS * 2.5, mode: mode || 'session' };
    if (keys.length >= 29) { // keep 30
      var oldest = keys.sort(function (a, b) { return (s.runs[a].at || 0) - (s.runs[b].at || 0); })[0];
      delete s.runs[oldest];
    }
    G.session.lastRunLogAt = nowMs();
  }

  function sendAppeal(note) {
    note = String(note || '').trim();
    if (note.length < 3) { toast(tr('Write a short note first.', '내용을 먼저 적어 주세요.'), 'warn'); return; }
    if (!G.user || G.guest) { toast(tr('Sign in first.', '먼저 로그인하세요.'), 'warn'); return; }
    var cur = G.appeals || {};
    S.set('appeals/' + G.user.uid, { uid: G.user.uid, note: note.slice(0, 400), at: nowMs(), status: cur.status || 'open', deleted: false })
      .then(function () { G.appeals = Object.assign({}, cur, { note: note.slice(0, 400), status: cur.status || 'open', at: nowMs() }); toast('🧾 ' + tr('Appeal sent to the Admin.', '이의 신청을 보냈습니다.'), 'ok'); if (G.modal === 'data') renderDataModal(); })
      .catch(function () { toast(tr('Could not send the appeal.', '이의 신청을 보내지 못했습니다.'), 'err'); });
  }
  function requestAccountDelete() {
    if (!G.user || G.guest) return;
    if (!confirm(tr('Send a soft account-deletion request to the Admin? Your save stays intact until the Admin resolves it.', '관리자에게 소프트 계정 삭제 요청을 보낼까요? 관리자가 처리할 때까지 저장은 유지됩니다.'))) return;
    var rec = { uid: G.user.uid, email: G.user.email || '', note: 'Player requested account deletion', at: nowMs(), status: 'pending', deleted: false };
    S.set('accountRequests/' + G.user.uid, rec).then(function () { G.accountDeleteReq = rec; toast('🗑️ ' + tr('Deletion request sent.', '삭제 요청을 보냈습니다.'), 'ok'); if (G.modal === 'data') renderDataModal(); })
      .catch(function () { toast(tr('Could not send the request.', '요청을 보내지 못했습니다.'), 'err'); });
  }
  function copyReplaySummary() {
    var s = G.state;
    var txt = tr('Clicker_Game replay — ', 'Clicker_Game 리플레이 — ') + f(s.lifetimeScore) + ' lifetime · ' + (s.totalManualClicks || 0) + ' clicks · best combo ' + (s.bestCombo || 0) + ' · ' + Big.fmtDuration((s.playtimeSeconds || 0) * 1000) + ' · ' + tr('prestige ', '환생 ') + (s.prestiges || 0);
    if (safeCopy(txt)) toast(tr('Replay summary copied', '리플레이 요약 복사됨'), 'ok');
  }
  function downloadStatCard() {
    try {
      var s = G.state, d = G.derived;
      var c = document.createElement('canvas'); c.width = 640; c.height = 360;
      var g = c.getContext('2d');
      var th = window.THEMES_MAP[s.themes.equipped] || window.THEMES_MAP['default'];
      var grd = g.createLinearGradient(0, 0, 640, 360); grd.addColorStop(0, th.vars.bg1); grd.addColorStop(1, th.vars.bg2);
      g.fillStyle = grd; g.fillRect(0, 0, 640, 360);
      g.fillStyle = th.vars.accent; g.font = 'bold 30px system-ui, sans-serif';
      g.fillText('⌨️ SPACEBAR CLICKER', 28, 52);
      g.fillStyle = th.vars.text; g.font = 'bold 54px system-ui, sans-serif';
      g.fillText(fmt(s.lifetimeScore, 'short') + ' lifetime', 28, 130);
      g.font = '20px system-ui, sans-serif'; g.fillStyle = th.vars.bar;
      g.fillText('Auto ' + fmt(d.autoCPS, 'short') + '/s · Manual ' + fmt(d.manualCPS, 'short') + ' · Epics ' + d.epicsCount + '/9', 28, 176);
      g.fillText('Prestige ' + (s.prestiges || 0) + ' · Stardust ' + fmt(s.stardust || 0, 'short') + ' · Streak ' + (s.dailyStreak || 0), 28, 208);
      g.fillText('Clicks ' + (s.totalManualClicks || 0) + ' · Playtime ' + Big.fmtDuration((s.playtimeSeconds || 0) * 1000), 28, 240);
      g.fillText(((G.profile && G.profile.displayName) || 'Player') + ' · ' + new Date().toLocaleDateString(), 28, 300);
      var a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'clicker-stat-card.png'; document.body.appendChild(a); a.click(); a.remove();
      toast('🖼️ ' + tr('Stat card downloaded', '스탯 카드 저장됨'), 'ok');
    } catch (e) { toast(tr('Could not create the card.', '카드를 만들지 못했습니다.'), 'err'); }
  }
  function smartBuy() {
    if (!G.state || !G.derived) return false;
    if (challengeActive() && challengeDef().disableAuto) return false;
    var bestId = null, bestRatio = 0;
    window.CATALOG.forEach(function (it) {
      if (itemLocked(it) || itemHidden(it) || !eraUnlocked(it.era)) return;
      var n = G.state.owned[it.id] || 0;
      if (n >= it.maxOwned) return;
      if (challengeActive() && challengeDef().maxOwnedCap && n >= challengeDef().maxOwnedCap) return;
      var cost = batchCostFor(it, n, 1);
      if (cost > G.state.score || cost <= 0) return;
      var gain = it.mult > 0 ? (G.derived.manualCPS * 0.2) : (it.cps || 0);
      var ratio = gain / cost;
      if (ratio > bestRatio) { bestRatio = ratio; bestId = it.id; }
    });
    if (!bestId) { toast(tr('Nothing affordable to smart-buy yet.', '지금 스마트 구매할 수 있는 아이템이 없습니다.'), 'warn'); return false; }
    var ok = buyItem(bestId, 1);
    if (ok) { var it = window.CATALOG_MAP[bestId]; toast('🛒 ' + tr('Smart buy: ', '스마트 구매: ') + it.icon + ' ' + itemDisplayName(it), 'ok', 1600); }
    return ok;
  }
  /* #344 first-time guide */
  function startGuide() {
    var steps = [
      { el: 'spacebar', en: 'Tap the big spacebar — or press the Space key — to earn score!', ko: '큰 스페이스바를 클릭하거나 Space 키를 눌러 점수를 모으세요!' },
      { el: 'shopList', en: 'Buy helpers here. Each one adds auto income every second.', ko: '여기서 도우미를 구매하세요. 초당 자동 수익이 생깁니다.' },
      { el: 'toolRow', en: 'Tasks, Themes, Stats and Data live here. Come back daily for rewards!', ko: '과제, 테마, 통계, 데이터는 여기에 있습니다. 매일 출석 보상도 받아 가세요!' }
    ];
    var i = 0;
    function show() {
      var ov = $('guideOverlay'); if (!ov) return;
      if (i >= steps.length) { ov.classList.add('hidden'); setSetting('guideDone', true); return; }
      var st = steps[i];
      ov.innerHTML = '<div class="guideCard"><div class="guideStep">' + (i + 1) + ' / ' + steps.length + '</div><p>' + esc(tr(st.en, st.ko)) + '</p><div class="rowGap"><button type="button" class="btn small btn-primary" id="guideNext">' + tr('Next', '다음') + '</button><button type="button" class="btn small" id="guideSkip">' + tr('Skip guide', '건너뛰기') + '</button></div></div>';
      ov.classList.remove('hidden');
      var target = $(st.el); if (target) { target.classList.add('guidePulse'); setTimeout(function () { target.classList.remove('guidePulse'); }, 2500); }
      $('guideNext').onclick = function () { i++; show(); };
      $('guideSkip').onclick = function () { i = steps.length; show(); };
    }
    show();
  }

  /* ══════════════════════════════════════════════════════════════════════
     UI EVENT BINDING
     ══════════════════════════════════════════════════════════════════════ */
  var _konamiPos = 0, _konamiSeq = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  function bindUI() {
    // auth form
    $('authForm').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var email = $('authEmail').value.trim(), pw = $('authPassword').value;
      var signup = G.signupMode;
      if (!email || !pw) return;
      authMsg('');
      if (signup && G.settings && G.settings.allowSignup === false) { authMsg(tr('New signups are temporarily closed by the Admin.', '관리자가 신규 가입을 잠시 닫았습니다.')); return; }
      if (signup && !pwOk(pw)) { authMsg(t('pwWeakMsg')); updatePwChecklist(); return; }
      try {
        if (signup) {
          var chosenLang = ($('authLang') && $('authLang').value === 'ko') ? 'ko' : 'en';
          G.signupLang = chosenLang; G.authLang = chosenLang;
          try { localStorage.setItem('clicker_lang_v1', chosenLang); } catch (e0) {}
          G.pendingSignup = { displayName: ($('authName') ? $('authName').value.trim() : '').slice(0, 30), lang: chosenLang };
          await S.signUp(email, pw);
        } else {
          await S.signIn(email, pw);
        }
      } catch (e) {
        var m = (e && e.code ? e.code : '') + ' ' + (e && e.message ? e.message : '');
        // #277 friendly auth error mapping
        if (/password-does-not-meet-requirements/.test(m)) authMsg(t('pwWeakMsg'));
        else if (/invalid-credential|wrong-password|user-not-found|invalid-login-credentials/.test(m)) authMsg(tr('Wrong email or password.', '이메일 또는 비밀번호가 올바르지 않습니다.'));
        else if (/email-already-in-use/.test(m)) authMsg(tr('That email already has an account — try signing in.', '이미 가입된 이메일입니다 — 로그인해 보세요.'));
        else if (/weak-password/.test(m)) authMsg(t('pwWeakMsg'));
        else if (/too-many-requests/.test(m)) authMsg(tr('Too many attempts — please wait a moment and try again.', '시도가 너무 많습니다 — 잠시 후 다시 시도해 주세요.'));
        else if (/network|offline|unavailable/.test(m.toLowerCase())) authMsg(tr('Network problem — check your connection and try again.', '네트워크 문제 — 연결을 확인한 뒤 다시 시도해 주세요.'));
        else if (/user-disabled/.test(m)) authMsg(tr('This account has been disabled.', '이 계정은 비활성화되었습니다.'));
        else if (/operation-not-allowed/.test(m)) authMsg(tr('Email sign-in is not enabled for this project.', '이 프로젝트에서는 이메일 로그인이 비활성화되어 있습니다.'));
        else authMsg(tr('Sign-in failed: ', '로그인 실패: ') + m);
      }
    });
    $('authPassword').addEventListener('input', updatePwChecklist);
    $('btnToggleSignup').addEventListener('click', function () {
      G.signupMode = !G.signupMode;
      authMsg('');
      syncAuthModeTexts();
      if (G.signupMode && $('authLang')) $('authLang').value = (G.signupLang || G.authLang) === 'ko' ? 'ko' : 'en';
    });
    var alSel = $('authLang');
    if (alSel) alSel.addEventListener('change', function (e) { G.signupLang = e.target.value === 'ko' ? 'ko' : 'en'; setAuthLang(e.target.value); });
    $('btnSignOut').addEventListener('click', function () { saveLocal(); if (G.user) { var u = G.user; doSync('logout').then(function () { S.signOut(); }, function () { S.signOut(); }); } else S.signOut(); });
    $('btnStatusSignOut').addEventListener('click', function () { S.signOut(); });
    $('btnStatusCheck').addEventListener('click', function () { location.reload(); });
    $('btnLang').addEventListener('click', function () {
      if (!G.state) { var nl = lang() === 'ko' ? 'en' : 'ko'; if (G.signupMode) G.signupLang = nl; setAuthLang(nl); return; }
      setSetting('i18n', lang() === 'ko' ? 'en' : 'ko'); if (G.modal) renderModalBody();
    });
    $('btnLowPower').addEventListener('click', function () { applyLowPower(!G.state.settings.lowPower); });
    var btnUiModeEl = $('btnUiMode'); if (btnUiModeEl) btnUiModeEl.addEventListener('click', function () { toggleUiMode(); });
    var btnHelp = $('btnHelp'); if (btnHelp) btnHelp.addEventListener('click', function () { openModal('hotkeys', '⌨️ ' + tr('Hotkeys & Guide', '단축키 · 가이드')); renderHotkeysModal(); });
    var bootRetry = $('bootRetry'); if (bootRetry) bootRetry.addEventListener('click', function () { location.reload(); });
    // #446 mobile bottom nav — 5 tabs (Play · Shop · Stardust · Hub · Data)
    function closeModalIfOpen() { if (G.modal) closeModal(); }
    function scrollToEl(el) { if (el && el.scrollIntoView) { try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { el.scrollIntoView(); } } }
    var mobPlay = $('mobPlay'); if (mobPlay) mobPlay.addEventListener('click', function () {
      closeModalIfOpen(); setMobTab('mobPlay');
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
    });
    var mobShop = $('mobShop'); if (mobShop) mobShop.addEventListener('click', function () {
      closeModalIfOpen(); setMobTab('mobShop'); scrollToEl($('shopSection'));
    });
    var mobStardust = $('mobStardust'); if (mobStardust) mobStardust.addEventListener('click', function () {
      closeModalIfOpen(); if (!G.state) return;
      if (stardustUnlocked()) { setMobTab('mobStardust'); scrollToEl($('stardustSection')); }
      else switchUniverse('stardust'); // shows the unlock requirement toast
    });
    var mobHub = $('mobHub'); if (mobHub) mobHub.addEventListener('click', function () {
      setMobTab('mobHub');
      if (window.ClickerW2 && window.ClickerW2.openHub) { window.ClickerW2.openHub(); return; }
      openModal('more', '✨ ' + tr('More', '더보기')); renderMoreModal();
    });
    var mobData = $('mobData'); if (mobData) mobData.addEventListener('click', function () {
      setMobTab('mobData'); openModal('data', '🛡️ ' + tr('Data & Save Protection', '데이터 · 저장 보호')); renderDataModal();
    });
    if ($('mobileNav')) {
      var mobSpyAt = 0;
      window.addEventListener('scroll', function () {
        var tnow = Date.now(); if (tnow - mobSpyAt < 120) return; mobSpyAt = tnow;
        syncMobNavActive();
      }, { passive: true });
    }

    // spacebar (with hold-to-tap #303)
    var sb = $('spacebar');
    sb.addEventListener('pointerdown', function (ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      doClick({ x: ev.offsetX, y: ev.offsetY, touch: ev.pointerType === 'touch' });
      if (G.state && G.state.upgrades && G.state.upgrades.holdTap && !G.modal) {
        clearHold();
        G.held = { timer: setTimeout(function () { G.held.iv = setInterval(function () { if (!G.held || G.modal) { clearHold(); return; } doClick({}); }, 140); }, 260) };
      }
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { sb.addEventListener(ev, clearHold); });
    sb.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    function clearHold() { if (G.held) { clearTimeout(G.held.timer); if (G.held.iv) clearInterval(G.held.iv); G.held = null; } }

    document.addEventListener('keydown', function (ev) {
      if (!G.state || $('gameView').classList.contains('hidden')) return;
      var tag = (ev.target && ev.target.tagName) || '';
      var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (ev.target && ev.target.isContentEditable);
      if (typing) return;
      // #326 secret konami code (works even while browsing)
      var kk = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      if (kk === _konamiSeq[_konamiPos]) { _konamiPos++; if (_konamiPos === _konamiSeq.length) { _konamiPos = 0; unlockAchievement('secret-konami', false); } }
      else _konamiPos = (kk === _konamiSeq[0]) ? 1 : 0;
      // CPS test typing pad
      if (G.modal === 'cpsTest' && (ev.code === 'Space' || ev.key === ' ')) { ev.preventDefault(); if (!ev.repeat) cpsTestClick(); return; }
      if (G.modal) return; // Spacebar refocus after closing modals (#255): no click while modal open
      if (ev.key === '?' || (ev.key === '/' && ev.shiftKey)) { ev.preventDefault(); openModal('hotkeys', '⌨️ ' + tr('Hotkeys & Guide', '단축키 · 가이드')); renderHotkeysModal(); return; }
      // hotkeys (#309)
      if (!ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        if (ev.key === 'b' || ev.key === 'B') { ev.preventDefault(); smartBuy(); return; }
        if (ev.key === 't' || ev.key === 'T') { ev.preventDefault(); openModal('tasks', '📜 ' + tr('Tasks & Quests', '과제 · 퀘스트')); renderTasksModal(); return; }
        if (ev.key === 's' || ev.key === 'S') { ev.preventDefault(); openModal('stats', '📊 ' + t('stats')); renderStatsModal(); return; }
        if (ev.key === 'u' || ev.key === 'U') { ev.preventDefault(); switchUniverse(G.state.currentUniverse === 'home' ? 'stardust' : 'home'); return; }
        if (ev.key === 'm' || ev.key === 'M') { ev.preventDefault(); openModal('more', '✨ ' + tr('More', '더보기')); renderMoreModal(); return; }
        if (ev.key === 'p' || ev.key === 'P') { ev.preventDefault(); openModal('board', '🏆 ' + t('leaderboard')); renderBoardModal(); return; }
        if (ev.key >= '1' && ev.key <= '9') {
          var eraItems = window.CATALOG.filter(function (c) { return c.era === G.activeEra && !itemHidden(c); });
          var it = eraItems[Number(ev.key) - 1];
          if (it) { ev.preventDefault(); buyItem(it.id); }
          return;
        }
      }
      var bind = (G.state.settings.keybind || 'Space');
      var dual = (G.state.settings.dualKey !== false) && (ev.key === 'f' || ev.key === 'F');
      var match = (bind === 'Space' && (ev.code === 'Space' || ev.key === ' ')) || ev.key === bind || ev.code === bind || dual;
      if (!match) return;
      ev.preventDefault();
      if (ev.repeat) return;      // no auto-repeat
      doClick({});
    });
    // shop clicks (delegated) + pins
    $('shopList').addEventListener('click', function (ev) {
      var p = ev.target.closest ? ev.target.closest('[data-pin]') : null; if (p) { togglePin(p.getAttribute('data-pin')); return; }
      var b = ev.target.closest ? ev.target.closest('[data-buy]') : null; if (b && !b.disabled) buyItem(b.getAttribute('data-buy'));
    });
    var pinStrip = $('pinStrip');
    if (pinStrip) pinStrip.addEventListener('click', function (ev) {
      var u = ev.target.closest ? ev.target.closest('[data-unpin]') : null; if (u) { togglePin(u.getAttribute('data-unpin')); return; }
      var b = ev.target.closest ? ev.target.closest('[data-buy]') : null; if (b && !b.disabled) buyItem(b.getAttribute('data-buy'));
    });
    $('customList').addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-buy-custom]') : null; if (b && !b.disabled) buyCustomItem(b.getAttribute('data-buy-custom')); });
    var catBox = $('customCats');
    if (catBox) catBox.addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-cat]') : null; if (b) { G.customCat = b.getAttribute('data-cat'); renderCustom(); } });
    $('stardustGens').addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-buy-gen]') : null; if (b && !b.disabled) buyStardustGen(b.getAttribute('data-buy-gen')); });
    $('stardustUpgrades').addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-buy-upgrade]') : null; if (b && !b.disabled) buyUpgrade(b.getAttribute('data-buy-upgrade')); });
    $('eraTabs').addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-era]') : null; if (b) { G.activeEra = b.getAttribute('data-era'); renderEraTabs(); renderShop(); } });
    $('buyAmounts').addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-amt]') : null; if (!b) return;
      Array.prototype.forEach.call($('buyAmounts').children, function (c) { c.classList.toggle('active', c === b); });
      var v = b.getAttribute('data-amt'); G.buyAmt = v === 'max' ? 'max' : Number(v); renderShop();
    });
    $('chkAffordable').addEventListener('change', function (e) { G.filterAffordable = e.target.checked; renderShop(); });
    $('chkHideMax').addEventListener('change', function (e) { G.filterHideMax = e.target.checked; renderShop(); });
    var shopSearch = $('shopSearch');
    if (shopSearch) { var _searchTimer = null; shopSearch.addEventListener('input', function (e) { clearTimeout(_searchTimer); _searchTimer = setTimeout(function () { G.shopSearch = e.target.value || ''; renderShop(); }, 160); }); } // #370 debounced search
    $('btnSyncNow').addEventListener('click', function () { doSync('manual').then(function (r) { if (r.ok) toast('☁️ ' + tr('Synced', '동기화 완료'), 'ok'); }); });
    $('btnUniHome').addEventListener('click', function () { switchUniverse('home'); });
    $('btnUniStardust').addEventListener('click', function () { switchUniverse('stardust'); });

    // tool buttons
    $('btnTasks').addEventListener('click', function () { openModal('tasks', '📜 ' + tr('Tasks & Quests', '과제 · 퀘스트')); renderTasksModal(); });
    $('btnThemes').addEventListener('click', function () { openModal('themes', '🎨 ' + tr('Themes — Extra Shop', '테마 — 추가 상점')); renderThemesModal(); });
    $('btnEpics').addEventListener('click', function () { openModal('epics', '🏆 ' + t('epics')); renderEpicsModal(); });
    $('btnStats').addEventListener('click', function () { openModal('stats', '📊 ' + t('stats')); renderStatsModal(); });
    $('btnData').addEventListener('click', function () { openModal('data', '🛡️ ' + tr('Data & Save Protection', '데이터 · 저장 보호')); renderDataModal(); });
    $('btnBoard').addEventListener('click', function () { openModal('board', '🏆 ' + t('leaderboard')); renderBoardModal(); });
    $('btnGifts').addEventListener('click', function () { openModal('gifts', '🎁 ' + t('giftTree')); renderGiftsModal(); });
    $('btnChangelog').addEventListener('click', function () { openModal('changelog', '📝 ' + t('changelog') + ' — v1.1.0'); renderChangelogModal(); });
    $('btnPrestige').addEventListener('click', function () { openModal('prestige', '♾️ ' + t('prestigePreview')); renderPrestigeModal(); });
    var btnMore = $('btnMore'); if (btnMore) btnMore.addEventListener('click', function () { openModal('more', '✨ ' + tr('More', '더보기')); renderMoreModal(); });
    var btnInbox = $('btnInbox'); if (btnInbox) btnInbox.addEventListener('click', function () { openModal('inbox', '📬 ' + tr('Inbox', '인박스')); renderInboxModal(); });
    var btnRedeem = $('btnRedeem'); if (btnRedeem) btnRedeem.addEventListener('click', function () { openModal('redeem', '🎟️ ' + tr('Redeem Code', '교환 코드')); renderRedeemModal(); });
    var fab = $('btnAdminFab'); if (fab) fab.addEventListener('click', function () { openModal('adminDrawer', '🛡️ ' + tr('Admin Quick Actions', '관리자 빠른 작업')); renderAdminDrawerModal(); });
    var zenExit = $('zenExit'); if (zenExit) zenExit.addEventListener('click', function () { G.zen = false; document.body.classList.remove('zen'); });
    ['skill-overdrive', 'skill-surge', 'skill-warp'].forEach(function (id) {
      var el = $(id); if (el) el.addEventListener('click', function () { activateSkill(id.replace('skill-', '')); });
    });
    var ab = $('challengeBar'); if (ab) ab.addEventListener('click', function (ev) { if (ev.target && ev.target.id === 'btnAbandonChallenge') abandonChallenge(); });
    var cb = $('coopBanner'); if (cb) cb.addEventListener('click', function (ev) { if (ev.target && ev.target.id === 'btnCoopClaim') claimCoopReward(); });

    // modal close
    $('modalClose').addEventListener('click', closeModal);
    $('modalOverlay').addEventListener('click', function (ev) { if (ev.target === $('modalOverlay')) closeModal(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && G.modal) { closeModal(); return; } if (ev.key === 'Escape' && (G.zen || G.cleanMode)) { G.zen = false; G.cleanMode = false; document.body.classList.remove('zen', 'clean-mode'); var ze2 = $('zenExit'); if (ze2) ze2.classList.add('hidden'); } });
    // modal delegated clicks
    $('modalBody').addEventListener('click', function (ev) {
      var tgt = ev.target; if (!tgt.closest) return;
      var el;
      if ((el = tgt.closest('[data-close]'))) { closeModal(); return; }
      if ((el = tgt.closest('[data-task-tab]'))) { G.tabs.tasks = el.getAttribute('data-task-tab'); renderTasksModal(); return; }
      if ((el = tgt.closest('[data-theme-tab]'))) { G.tabs.themes = el.getAttribute('data-theme-tab'); renderThemesModal(); return; }
      if ((el = tgt.closest('[data-board-tab]'))) { G.tabs.board = el.getAttribute('data-board-tab'); renderBoardModal(); return; }
      if ((el = tgt.closest('[data-board-group]'))) { G.boardGroup = el.getAttribute('data-board-group'); renderBoardModal(); return; }
      if ((el = tgt.closest('#btnBoardJoin'))) {
        if (el.disabled) return;
        el.disabled = true; el.textContent = '⏳ ' + tr('Syncing…', '동기화 중…');
        doSync('manual').then(function (r) {
          if (r && r.boardError) toast(tr('Leaderboard write failed (' + r.boardError + ')', '리더보드 쓰기 실패 (' + r.boardError + ')'), 'err', 4000);
          else if (r && r.ok && r.boardSkipped) toast(tr('Leaderboard entry not updated (' + r.boardSkipped + ')', '리더보드 항목이 갱신되지 않았습니다 (' + r.boardSkipped + ')'), 'warn', 4000);
          else if (r && r.ok) toast(tr('Leaderboard entry updated', '리더보드 항목을 갱신했습니다'), 'ok');
          else toast(tr('Sync failed (' + ((r && r.error) || (r && r.reason) || 'error') + ')', '동기화 실패 (' + ((r && r.error) || (r && r.reason) || 'error') + ')'), 'err', 4000);
          if (G.modal === 'board') renderBoardModal();
        });
        return;
      }
      if ((el = tgt.closest('[data-inspect]'))) { var iu = el.getAttribute('data-inspect'); G.boardInspect = (G.boardInspect === iu) ? '' : iu; renderBoardModal(); return; }
      if ((el = tgt.closest('[data-claim]'))) { if (!el.disabled) claimTask(el.getAttribute('data-claim')); return; }
      if ((el = tgt.closest('#btnClaimAll'))) { claimAllTasks(); return; }
      if ((el = tgt.closest('[data-pin-task]'))) { pinTask(el.getAttribute('data-pin-task')); return; }
      if ((el = tgt.closest('[data-equip-theme]'))) { equipTheme(el.getAttribute('data-equip-theme')); return; }
      if ((el = tgt.closest('[data-buy-theme]'))) { if (!el.disabled) buyTheme(el.getAttribute('data-buy-theme')); return; }
      if ((el = tgt.closest('[data-fav-theme]'))) { toggleFavTheme(el.getAttribute('data-fav-theme')); return; }
      if ((el = tgt.closest('[data-buy-epic]'))) { if (!el.disabled) buyEpic(el.getAttribute('data-buy-epic')); return; }
      if ((el = tgt.closest('#btnBuyAllEpics'))) { buyAllAffordableEpics(); renderEpicsModal(); return; }
      if ((el = tgt.closest('[data-open-gift]'))) { openGift(el.getAttribute('data-open-gift')); return; }
      if ((el = tgt.closest('[data-start-challenge]'))) { startChallenge(el.getAttribute('data-start-challenge')); return; }
      if ((el = tgt.closest('[data-abandon-challenge]'))) { abandonChallenge(); return; }
      if ((el = tgt.closest('[data-vote]'))) { votePoll(el.getAttribute('data-vote'), el.getAttribute('data-choice')); return; }
      if ((el = tgt.closest('[data-read-msg]'))) { markInboxRead(el.getAttribute('data-read-msg')); return; }
      if ((el = tgt.closest('[data-cps-sec]'))) { startCpsTest(Number(el.getAttribute('data-cps-sec'))); return; }
      if ((el = tgt.closest('#cpsPad'))) { cpsTestClick(); return; }
      if ((el = tgt.closest('#btnCpsRestart'))) { startCpsTest(G.cpsTest ? G.cpsTest.sec : 10); return; }
      if ((el = tgt.closest('[data-goal-era]'))) { var ge = window.ERA_MAP[el.getAttribute('data-goal-era')]; if (ge) { setGoal({ label: L(ge), target: ge.unlockAt }); renderGoalModal(); } return; }
      if ((el = tgt.closest('#btnSetGoal'))) { var gi = $('goalInput'); var gv = gi ? Number(gi.value) : 0; if (gv > 0) { setGoal({ label: f(gv), target: gv }); renderGoalModal(); } return; }
      if ((el = tgt.closest('#btnClearGoal'))) { setGoal(null); renderGoalModal(); return; }
      if ((el = tgt.closest('#btnAddFriend'))) { addFriend($('friendUidInput') ? $('friendUidInput').value : ''); return; }
      if ((el = tgt.closest('[data-remove-friend]'))) { removeFriend(el.getAttribute('data-remove-friend')); return; }
      if ((el = tgt.closest('#btnCopyInvite'))) { var iv = $('inviteLink'); if (iv && safeCopy(iv.value)) toast(tr('Invite link copied', '초대 링크 복사됨'), 'ok'); return; }
      if ((el = tgt.closest('#btnSendFeedback'))) { submitFeedback(); return; }
      if ((el = tgt.closest('#btnRedeemCode'))) { redeemCode($('redeemInput') ? $('redeemInput').value : ''); return; }
      if ((el = tgt.closest('#calClaimBtn'))) { claimCalendar(); return; }
      if ((el = tgt.closest('#btnExchangeStardust'))) { exchangeStardustToScore(); return; }
      if ((el = tgt.closest('#btnBuyAllUpgrades'))) { buyAllAffordableUpgrades(); renderStardust(); return; }
      if ((el = tgt.closest('#btnZenToggle'))) { G.zen = !G.zen; document.body.classList.toggle('zen', G.zen); var ze = $('zenExit'); if (ze) ze.classList.toggle('hidden', !G.zen); closeModal(); toast(G.zen ? '🧘 ' + tr('Zen mode — press Esc to exit', '젠 모드 — Esc로 나가기') : '', ''); return; }
      if ((el = tgt.closest('#btnCleanToggle'))) { G.cleanMode = !G.cleanMode; document.body.classList.toggle('clean-mode', G.cleanMode); closeModal(); toast(G.cleanMode ? '📸 ' + tr('Clean frame — press Esc to exit', '깔끔 프레임 — Esc로 나가기') : '', ''); return; }
      if ((el = tgt.closest('[data-adm-action]'))) { adminGameAction(el.getAttribute('data-adm-action')); return; }
      if ((el = tgt.closest('#btnCopyReplay'))) { copyReplaySummary(); return; }
      if ((el = tgt.closest('#btnDownloadCard'))) { downloadStatCard(); return; }
      if ((el = tgt.closest('[data-open]'))) {
        var id = el.getAttribute('data-open');
        var titles = { tasks: '📜 ' + tr('Tasks & Quests', '과제 · 퀘스트'), changelog: '📝 ' + t('changelog'), cpsTest: '⚡ ' + tr('CPS Mini-Test', 'CPS 미니 테스트'), wrapped: '🎁 ' + tr('Clicker Wrapped', '클리커 결산'), poll: '📊 ' + tr('Community Poll', '커뮤니티 투표'), inbox: '📬 ' + tr('Inbox', '인박스'), privacy: '📜 ' + tr('Privacy notice', '개인정보 안내'), feedback: '✉️ ' + tr('Feedback', '피드백'), rules: '📜 ' + tr('Rules & Fair Play', '규칙 · 공정 플레이'), glossary: '📖 ' + tr('Glossary', '용어 사전'), halloffame: '🏛️ ' + tr('Hall of Fame', '명예의 전당'), tournaments: '🏟️ ' + tr('Tournaments', '토너먼트'), duel: '⚔️ ' + tr('Ghost duel', '고스트 대결'), more: '✨ ' + tr('More', '더보기'), synergy: '🔗 ' + tr('Synergy Cards', '시너지 카드'), collection: '📚 ' + tr('Collection Index', '컬렉션 도감'), challenges: '🎯 ' + tr('Challenge Runs', '챌린지 런'), pet: '🐾 ' + tr('Pet Companion', '펫 컴패니언'), calendar: '📅 ' + tr('Daily Login Calendar', '출석 달력'), museum: '🏛️ ' + tr('Museum & Era Lore', '박물관 · 시대 설화'), hotkeys: '⌨️ ' + tr('Hotkeys & Guide', '단축키 · 가이드'), redeem: '🎟️ ' + tr('Redeem Code', '교환 코드'), friends: '👥 ' + tr('Friends & Invite', '친구 · 초대'), goal: '🎯 ' + tr('Goal Pin & ETA', '목표 고정 · 예상 시간'), showcase: '📺 ' + tr('Class Showcase', '학급 쇼케이스') };
        openModal(id, titles[id] || id, null); renderModalBody();
        return;
      }
      if ((el = tgt.closest('#btnReplayGuide'))) { closeModal(); startGuide(); return; }
      if ((el = tgt.closest('#btnCopyShare'))) { var sc = $('shareCard'); if (sc && safeCopy(sc.value)) toast(tr('Summary copied', '요약 복사됨'), 'ok'); return; }
    });
    // ranges inside modalBody (change events don't bubble as click; delegate via input)
    $('modalBody').addEventListener('input', function (ev) {
      var el = ev.target;
      if (el && el.id === 'accentHue') { G.state.settings.accentHue = clamp(Number(el.value) || 0, 0, 360); var v = $('accentHueVal'); if (v) v.textContent = G.state.settings.accentHue + '°'; applyTheme(); markDirty(); }
    });

    // auto-save on hide/unload (#248 pagehide flush) + offline detection (#241)
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { if (G.restarting) return; saveLocal(true); if (G.user && !G.guest) doSync('visibility'); }
      else { G.lastTick = nowMs(); } // resume without a giant offline jump
    });
    window.addEventListener('pagehide', function () { if (G.restarting) return; saveLocal(true); if (G.state && G.user && !G.guest) doSync('pagehide'); });
    window.addEventListener('beforeunload', function () { if (G.restarting) return; saveLocal(true); });
    window.addEventListener('offline', function () { G.offline = true; renderBanners(); });
    window.addEventListener('online', function () { G.offline = false; renderBanners(); if (G.user && !G.guest) doSync('online'); });
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('fullscreenchange', function () {}); // noop placeholder
    }
    setInterval(function () { if (G.state && G.user && nowMs() - G.session.lastRunLogAt > 300000 && G.state.playtimeSeconds > 60) submitRunLog('session'); }, 30000);
  }
  function claimCoopReward() {
    var cg = G.econ && G.econ.coopGoal; if (!cg || cg.active !== true || !cg.id) return;
    var pr = coopProgress(cg); if (!pr.reached) { toast(tr('The co-op goal has not been reached yet.', '아직 협동 목표에 도달하지 않았습니다.'), 'warn'); return; }
    if (G.state.coopClaim === cg.id) return;
    var granted = false;
    if (cg.rewardType === 'stardust') { G.state.stardust += cg.rewardValue || 0; G.state.lifetimeStardust += cg.rewardValue || 0; granted = true; }
    else if (cg.rewardType === 'theme') { if (cg.themeId && window.THEMES_MAP[cg.themeId]) { G.state.themes.owned[cg.themeId] = true; granted = true; } else { addScore(cg.rewardValue || 0); granted = true; } }
    else { addScore(cg.rewardValue || 0); granted = true; }
    if (granted) { G.state.coopClaim = cg.id; markDirty(); recompute(); afterPurchase(); beep('fanfare'); burst('🤝', 14); toast('🤝 ' + tr('Co-op reward claimed!', '협동 보상을 받았습니다!'), 'ok', 3200); renderBanners(); }
  }

  /* ── public API for tests ─────────────────────────────────────────────── */
  window.Clicker = {
    get state() { return G.state; }, get derived() { return G.derived; }, get G() { return G; },
    doClick: doClick, buyItem: buyItem, buyCustomItem: buyCustomItem, buyEpic: buyEpic, buyTheme: buyTheme, equipTheme: equipTheme,
    buyStardustGen: buyStardustGen, buyUpgrade: buyUpgrade, switchUniverse: switchUniverse,
    claimTask: claimTask, claimAllTasks: claimAllTasks, openGift: openGift,
    openModal: openModal, closeModal: closeModal, renderModalBody: renderModalBody,
    doSync: doSync, scheduleSync: scheduleSync, exportSave: function () { return M.exportSave(G.state); }, importSave: doImport,
    doExport: doExport, rollbackBackup: rollbackBackup,
    setResetCode: setResetCode, enterResetCode: enterResetCode, requestForgotReset: requestForgotReset, eraseProgress: eraseProgress, canEraseNow: canEraseNow,
    applyPrestige: applyPrestige, prestigeReady: prestigeReady, applySupernova: applySupernova, supernovaReady: supernovaReady,
    setSetting: setSetting, applyLowPower: applyLowPower, applyTheme: applyTheme,
    uiMode: function () { return uiModePref(); }, uiModeEffective: effectiveUiMode,
    setUiMode: applyUiMode, toggleUiMode: toggleUiMode, syncMobNavActive: syncMobNavActive,
    recompute: recompute, refresh: function () { recompute(); renderAll(); },
    spawnGolden: spawnGolden, spawnBoss: spawnBoss, claimableTasks: claimableTasks, submitRunLog: submitRunLog,
    // v1.1 test surface
    activateSkill: activateSkill, smartBuy: smartBuy, startChallenge: startChallenge, claimCalendar: claimCalendar,
    redeemCode: redeemCode, votePoll: votePoll, markInboxRead: markInboxRead, startCpsTest: startCpsTest, cpsTestClick: cpsTestClick,
    startGuide: startGuide, searchShop: function (q) { G.shopSearch = q || ''; renderShop(); }, togglePin: togglePin,
    get syncing() { return G.isSyncing; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
