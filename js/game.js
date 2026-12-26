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
  function nowMs() { return Date.now(); }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* ── G: session state ─────────────────────────────────────────────────── */
  var G = {
    user: null, profile: null, role: 'user', guest: false,
    state: null, derived: null, econ: {}, settings: {},
    customDefs: {}, customIndex: {}, assigned: {}, userItems: {}, customTasks: {}, leaderboard: {}, moderation: null, directive: null,
    unsub: [], saveInterval: 60, syncTimer: null, tickTimer: null,
    session: { clicks: 0, startAt: Date.now(), clickTimes: [], sessionScore: 0, splits: {}, lastRunLogAt: 0 },
    combo: { count: 0, lastAt: 0 },
    event: { golden: null, boss: null, candy: {}, lastGoldenAt: 0, lastCandyAt: 0, lastBossAt: 0, nextGoldenDelay: 45000, meteorAt: 0 },
    feverUntil: 0, prestigeDone: false,
    buyAmt: 1, activeEra: 'stone', filterAffordable: false, filterHideMax: false, modal: null, modalTab: null, tabs: { tasks: 'regular', themes: 'owned' },
    localKey: 'clicker_save_v1', backupSlot: null, lastWriteJson: '', isSyncing: false, syncBlocked: false, maintenance: false, freezeClicking: false, freezeLeaderboards: false, notice: '',
    ip: '', history: [], particleTimer: null, audioCtx: null, dirtyShop: true, editing: false, localOnly: false, booted: false, lastSavedOkAt: 0, lastSaveError: '',
    authLang: 'en', signupLang: '', signupMode: false, accountLang: '', pendingSignup: null, lastSyncText: ''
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
    var st = $('syncStatus'); if (st && !G.lastSyncText) st.textContent = t('notSynced');
  }

  /* ── toast / fx ────────────────────────────────────────────────────────── */
  function toast(msg, kind, ms) {
    var root = $('toastRoot'); if (!root) return;
    var el = document.createElement('div'); el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg; root.appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 350); }, ms || 2600);
  }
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

  /* ── sound ─────────────────────────────────────────────────────────────── */
  function beep(kind) {
    if (!G.state) return; var s = G.state.settings.sound; if (s === 'silent') return;
    try {
      if (!G.audioCtx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; G.audioCtx = new AC(); }
      var ctx = G.audioCtx; if (ctx.state === 'suspended') ctx.resume();
      var o = ctx.createOscillator(), g = ctx.createGain(); o.connect(g); g.connect(ctx.destination);
      var f = s === 'retro' ? 520 : (s === 'click' ? 900 : 260); var dur = s === 'click' ? 0.03 : 0.06;
      if (kind === 'buy') { f = 660; dur = 0.09; } else if (kind === 'crit') { f = 1100; dur = 0.08; } else if (kind === 'claim') { f = 880; dur = 0.14; }
      o.type = s === 'retro' ? 'square' : 'triangle'; o.frequency.setValueAtTime(f, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(Math.max(80, f * 0.6), ctx.currentTime + dur);
      g.gain.setValueAtTime(kind === 'buy' ? 0.05 : 0.035, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      o.start(); o.stop(ctx.currentTime + dur + 0.01);
    } catch (e) { /* audio blocked — ignore */ }
  }
  function haptic(ms) { try { if (G.state && G.state.settings.haptics && navigator.vibrate) navigator.vibrate(ms || 8); } catch (e) {} }

  /* ── persistence (localStorage) ────────────────────────────────────────── */
  function localKey() { return G.localKey + '_' + (G.user ? G.user.uid : 'guest'); }
  function saveLocal() {
    if (!G.state) return;
    try { localStorage.setItem(localKey(), JSON.stringify({ state: G.state, backup: G.backupSlot, at: Date.now() })); } catch (e) {}
  }
  function loadLocal() {
    try { var raw = localStorage.getItem(localKey()); if (!raw) return null; var o = JSON.parse(raw); if (o && o.state) { G.backupSlot = o.backup || null; G.localAt = o.at || 0; return o.state; } } catch (e) {}
    return null;
  }
  var LOCAL_GUEST_KEY = 'clicker_save_v1_guest';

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
    var th = window.THEMES_MAP[id] || window.THEMES_MAP['default'];
    var root = document.documentElement;
    Object.keys(th.vars).forEach(function (k) { root.style.setProperty('--' + k, th.vars[k]); });
    document.body.setAttribute('data-theme', id);
    document.body.classList.toggle('uni-stardust', !!G.state && G.state.currentUniverse === 'stardust');
    startParticles(th);
  }
  function startParticles(th) {
    if (G.particleTimer) { clearInterval(G.particleTimer); G.particleTimer = null; }
    if (!G.state || !G.state.settings.particles || G.state.settings.lowPower || th.particle === 'none') return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    var glyphs = { stars: ['✦', '·', '✧'], snow: ['❄', '·'], leaves: ['🍃', '·'], bats: ['🦇', '·'], bubbles: ['·', '○'] }[th.particle] || ['·'];
    G.particleTimer = setInterval(function () {
      if (!G.state || G.state.settings.lowPower || document.hidden) return;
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
  }
  function authMsg(msg, ok) { var el = $('authMsg'); el.textContent = msg || ''; el.classList.toggle('hidden', !msg); el.classList.toggle('ok', !!ok); }

  function boot() {
    if (G.booted) return; G.booted = true;
    try { var al = localStorage.getItem('clicker_lang_v1'); if (al === 'ko' || al === 'en') G.authLang = al; } catch (e) {}
    var ok = S.init();
    bindUI();
    applyI18n();
    if (!ok) {
      showView('authView'); authMsg(tr('Firebase is not configured/reachable. You can play offline — progress will not sync.', 'Firebase에 연결할 수 없습니다. 오프라인으로 플레이할 수 있으며 진행 상황은 동기화되지 않습니다.'));
      $('authLocalOnly').classList.remove('hidden');
      renderAuthLocalOnly();
      return;
    }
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
          if (banned()) { showStatus('🚫', tr('Banned', '차단됨'), t('bannedMsg') + (G.moderation.banReason ? ' (' + G.moderation.banReason + ')' : '')); return; }
          if (G.profile.status === 'pending') { showStatus('⏳', t('statusWaiting'), t('pendingMsg')); return; }
          if (G.profile.status === 'rejected') { showStatus('⛔', t('statusRejected'), t('rejectedMsg')); return; }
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
  function applySettingsFlags() {
    var s = G.settings || {};
    G.maintenance = s.maintenanceMode === true;
    G.freezeClicking = s.freezeClicking === true;
    G.freezeLeaderboards = s.freezeLeaderboards === true;
    G.notice = (s.noticeBannerEnabled === true && s.noticeBanner) ? s.noticeBanner : '';
    renderBanners();
  }
  function renderBanners() {
    var nb = $('noticeBanner'); nb.textContent = G.notice || ''; nb.classList.toggle('hidden', !G.notice);
    var mb = $('maintBanner');
    mb.textContent = G.maintenance ? ('🛠️ ' + t('maintenanceMsg') + (G.settings.maintenanceMessage ? ' — ' + G.settings.maintenanceMessage : '')) : '';
    mb.classList.toggle('hidden', !G.maintenance);
    var tb = $('timeoutBanner');
    var to = timedOut() ? (G.moderation.timeoutUntil - nowMs()) : 0;
    tb.textContent = to > 0 ? ('⏱️ ' + tr('You are timed out for ', '타임아웃 남은 시간: ') + Big.fmtClock(to) + (G.moderation.timeoutReason ? ' — ' + G.moderation.timeoutReason : '')) : '';
    tb.classList.toggle('hidden', to <= 0);
    var sb = $('spectatorBanner');
    sb.textContent = restriction('spectator') ? tr('👀 Spectator mode — your clicks are disabled by an admin.', '👀 관전 모드 — 관리자가 클릭을 비활성화했습니다.') : '';
    sb.classList.toggle('hidden', !restriction('spectator'));
  }

  function showStatus(icon, title, msg) {
    showView('statusView');
    $('statusIcon').textContent = icon; $('statusTitle').textContent = title; $('statusMsg').textContent = msg || '';
  }

  async function createProfile(user) {
    var uid = user.uid;
    var auto = G.settings && G.settings.autoApproveSignup === true;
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
    chip.innerHTML = esc(name) + '<span class="roleTag">' + esc(G.role === 'admin' ? 'ADMIN' : (G.role === 'subadmin' ? 'SUBADMIN' : 'PLAYER')) + '</span>';
    chip.classList.remove('hidden');
    $('btnAdmin').classList.toggle('hidden', G.role !== 'admin');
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
    recompute(); applyTheme(); renderAll(); startLoop();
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
    // daily streak / login date (UTC day)
    var today = M.todayStr(nowMs());
    var yest = M.todayStr(nowMs() - 86400000);
    if (G.state.lastLoginDate !== today) {
      G.state.dailyStreak = (G.state.lastLoginDate === yest) ? (G.state.dailyStreak + 1) : 1;
      G.state.lastLoginDate = today;
    }
    applyLowPower(G.settings && G.settings.lowPowerDefault === true && !G.state.settings.lowPower ? true : G.state.settings.lowPower, true);
    recompute();
    // offline earnings — reads the live admin config economy/offlineMult + economy/offlineMaxSec
    var offlineGain = 0;
    var offlineCfg = M.offlineConfig(G.econ);
    if (G.state.lastSavedAt > 0 && G.derived.autoCPS > 0) {
      var idleSec = Math.max(0, (nowMs() - G.state.lastSavedAt) / 1000);
      offlineGain = M.computeOfflineGain(G.derived.autoCPS, idleSec, G.econ);
    }
    if (offlineGain > 0) {
      G.state.pendingOfflineScore = (G.state.pendingOfflineScore || 0) + offlineGain;
    }
    // prefetch custom item data (index → sale/assigned keys; userCustomItems → assigned)
    G.assigned = await S.get('userCustomItems/' + uid).catch(function () { return {}; }) || {};
    await loadCustomItems();
    applyTheme(); renderAll(); startLoop();
    await S.logAccess(uid, user.email || '', G.role, 'login', 'signed in', G.ip, deviceStr());
    scheduleSync(G.settings.saveIntervalSec);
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
  }

  function attachRealtime(user) {
    var uid = user.uid;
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
    }, function () {}));
    G.unsub.push(S.onValue('economy', function (v) { G.econ = v || {}; recompute(); refreshDynamic(); }, function () {}));
    G.unsub.push(S.onValue('userModeration/' + uid, function (v) {
      G.moderation = v || null; renderBanners();
      if (banned()) { showStatus('🚫', tr('Banned', '차단됨'), t('bannedMsg') + (G.moderation && G.moderation.banReason ? ' (' + G.moderation.banReason + ')' : '')); }
    }, function () {}));
    // live profile listener — an Admin language change (users/{uid}/lang) switches the live UI immediately
    G.unsub.push(S.onValue('users/' + uid, function (v) {
      if (!v) return;
      var prevName = G.profile && G.profile.displayName;
      var prevStatus = G.profile && G.profile.status;
      G.profile = v;
      if (v.displayName !== prevName) renderUserChip();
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
        // newer server state (e.g. an Admin edit) wins over our local copy
        adoptServerSave(v);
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
    G.unsub.push(S.onValue('leaderboard', function (v) { G.leaderboard = v || {}; if (G.modal === 'board') renderModalBody(); }, function () {}));
    G.unsub.push(S.onValue('userDirectives/' + uid, function (v) { G.directive = v; checkDirectives(); }, function () {}));
  }

  function stripTransient(s) { var c = JSON.parse(JSON.stringify(s)); delete c.lastActiveAt; delete c.lastSavedAt; delete c.updatedAt; return c; }
  function fmtOfflineCap(sec) {
    if (sec >= 3600) { var h = Math.round(sec / 360) / 10; return h + ' h'; }
    if (sec >= 60) { var m = Math.round(sec / 6) / 10; return m + ' min'; }
    return sec + ' s';
  }
  /** Adopt a newer server save (e.g. an Admin edit) — keeps the account language authoritative and the device info local. */
  function adoptServerSave(v) {
    var incoming = M.normalizeState(v);
    var beforeLang = lang();
    var keepIp = G.state.ip; G.state = incoming; G.state.ip = keepIp || incoming.ip; G.state.device = deviceObj();
    if (G.accountLang === 'ko' || G.accountLang === 'en') G.state.settings.i18n = G.accountLang;
    recompute(); refreshDynamic();
    if (lang() !== beforeLang) { applyI18n(); renderAll(); }
    if (G.modal === 'data') renderDataModal();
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

  var _lastHud = 0, _lastLocal = 0, _lastHistory = 0;
  function tick() {
    if (!G.state) return;
    var now = nowMs();
    var dtMs = clamp(now - (G.lastTick || now), 0, 2000); G.lastTick = now;
    var dt = dtMs / 1000;
    var blocked = clickingBlocked();
    var d = G.derived || (recompute(), G.derived);
    // fever from state / admin
    if (G.state.feverTimeRemaining > 0) { G.state.feverTimeRemaining = Math.max(0, G.state.feverTimeRemaining - dt); if (G.state.feverTimeRemaining === 0) { recompute(); } }
    var feverOn = (G.feverUntil > now) || (G.state.feverTimeRemaining > 0) || (G.econ.feverUntil && G.econ.feverUntil > now);
    if (blocked !== '' && blocked !== 'spectator') {
      // no income while maintenance/frozen/banned (rules enforce the same for saves)
    } else {
      var gain = d.autoCPS * dt;
      if (gain > 0) {
        G.state.score = Math.min(1e300, G.state.score + gain); G.state.lifetimeScore = Math.min(1e300, G.state.lifetimeScore + gain);
        G.session.sessionScore += gain;
      }
      if (G.state.lifetimeScore >= window.STARDUST_UNLOCK) {
        var sg = d.stardustRate * dt;
        if (sg > 0) { G.state.stardust = Math.min(1e300, G.state.stardust + sg); G.state.lifetimeStardust = Math.min(1e300, G.state.lifetimeStardust + sg); }
      }
    }
    G.state.playtimeSeconds += dt;
    // combo decay
    if (now - G.combo.lastAt > 1500 && G.combo.count > 0) { G.combo.count = 0; updateCombo(); }
    // splits
    checkSplits(); checkAchievements();
    // events
    if (!blocked) spawnEvents(now);
    if (G.event.golden && now > G.event.golden.until) removeGolden();
    if (G.event.boss && (now > G.event.boss.until || G.event.boss.hp <= 0)) endBoss();
    // quests / badges
    var dueChecks = (now - _lastHud) > 200;
    if (dueChecks) {
      _lastHud = now;
      updateHud();
      updateBuyButtons();
      updateCombo();
      if (G.modal === 'tasks' || G.modal === 'data' || G.modal === 'prestige') refreshModalDynamic();
    }
    if (now - _lastHistory > 5000) {
      _lastHistory = now;
      G.history.push(G.state.lifetimeScore); if (G.history.length > 60) G.history.shift();
      if (G.modal === 'board') renderModalBody();
    }
    if (now - _lastLocal > 3000) { _lastLocal = now; saveLocal(); }
    // timed-out banner countdown
    if (now % 1000 < 110) renderBanners();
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
  function spawnEvents(now) {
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
        el.remove(); toast('🍬 ' + tr('+1 event candy', '이벤트 캔디 +1')); updateHud();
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
    G.event.nextGoldenDelay = goldenHour ? (20000 + Math.random() * 15000) : (45000 + Math.random() * 45000);
    var g = { until: nowMs() + 12000 };
    G.event.golden = g;
    var el = spawnFloater('golden', '🌟', function (e) {
      var d = G.derived;
      var jackpot = Math.max(d.manualCPS * 30, d.autoCPS * 45, 100) * (goldenHour ? 2 : 1);
      addScore(jackpot);
      G.event.golden = null; e.remove();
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
      G.state.stardust = (G.state.stardust || 0) + (G.state.lifetimeScore >= window.STARDUST_UNLOCK ? 10 : 0);
      burst('💥', 18); toast('🐲 ' + tr('Boss defeated! +', '보스 처치! +') + fmt(reward, notation()), 'ok'); beep('claim');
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
    G.session.sessionScore += v;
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
    // silent rate-limit (Slow Mode): admin-set max clicks per second — extra clicks are ignored quietly
    var cap = (G.moderation && G.moderation.slowModeCps > 0) ? G.moderation.slowModeCps : 0;
    if (cap > 0) { var recent = 0; for (var q = G.session.clickTimes.length - 1; q >= 0; q--) { if (now - G.session.clickTimes[q] <= 1000) recent++; } if (recent >= cap) return; }
    var d = G.derived;
    // combo
    if (now - G.combo.lastAt < 1500) G.combo.count = Math.min(400, G.combo.count + 1); else G.combo.count = 1;
    G.combo.lastAt = now;
    var comboPower = (G.state.comboPowerOverride > 0 ? G.state.comboPowerOverride : 0.5);
    var comboMult = 1 + comboPower * Math.min(1, G.combo.count / 50);
    // crit
    var critChance = G.state.critChanceOverride > 0 ? G.state.critChanceOverride : 0.05;
    var critMult = G.state.critMultOverride > 0 ? G.state.critMultOverride : 3;
    var isCrit = Math.random() < critChance;
    var inStardust = G.state.currentUniverse === 'stardust' && G.state.lifetimeScore >= window.STARDUST_UNLOCK;
    var value;
    if (inStardust) {
      value = d.stardustPerPress * comboMult * (isCrit ? critMult : 1);
      G.state.stardust = Math.min(1e300, (G.state.stardust || 0) + value); G.state.lifetimeStardust = Math.min(1e300, (G.state.lifetimeStardust || 0) + value);
      G.state.eventCurrency += 0;
    } else {
      value = d.manualCPS * comboMult * (isCrit ? critMult : 1);
      addScore(value);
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
    G.state.peakManualCPS = Math.max(G.state.peakManualCPS || 0, in1s);
    G.derived.peakManualCPS = Math.max(G.derived.peakManualCPS || 0, in1s);
    if (G.session.clickTimes.length >= 5) {
      var span = Math.max(1000, Math.min(10000, now - G.session.clickTimes[0]));
      var burstCps = G.session.clickTimes.length / (span / 1000);
      G.state.best10sBurstCPS = Math.max(G.state.best10sBurstCPS || 0, burstCps);
    }
    G.state.peakCPS = Math.max(G.state.peakCPS || 0, in1s + d.autoCPS);
    // anti-auto-clicker soft heuristic: robotic interval variance
    if (G.session.clickTimes.length >= 24) {
      var deltas = []; for (var k = 1; k < 24; k++) deltas.push(G.session.clickTimes[G.session.clickTimes.length - k] - G.session.clickTimes[G.session.clickTimes.length - k - 1]);
      var mean = deltas.reduce(function (a, b) { return a + b; }, 0) / deltas.length;
      var vr = deltas.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / deltas.length;
      if (mean < 45 && Math.sqrt(vr) < 3) { if (G.state.meta.flags.indexOf('robotic') < 0) G.state.meta.flags = (G.state.meta.flags ? G.state.meta.flags + ',' : '') + 'robotic'; }
    }
    // popup + fx
    spawnPopup(value, isCrit, inStardust, opts.x, opts.y);
    var sb = $('spacebar'); sb.classList.add('recoil'); setTimeout(function () { sb.classList.remove('recoil'); }, 55);
    if (isCrit) { sb.classList.add('crit'); setTimeout(function () { sb.classList.remove('crit'); }, 140); }
    beep(isCrit ? 'crit' : 'click'); if (opts.touch) haptic(6);
    if (G.event.boss) hitBoss(value);
    updateHud();
  }

  function spawnPopup(value, isCrit, star, x, y) {
    var layer = $('popupLayer'); if (!layer) return;
    if (layer.querySelectorAll('.popup.fx').length > 24) return;
    var el = document.createElement('span');
    el.className = 'popup fx' + (isCrit ? ' crit' : '');
    el.textContent = (isCrit ? tr('CRIT +', '치명타 +') : '+') + fmt(value, notation()) + (star ? ' ✨' : '');
    el.style.left = (x !== undefined ? x + 'px' : (30 + Math.random() * 40) + '%');
    el.style.top = (y !== undefined ? y + 'px' : (40 + Math.random() * 30) + '%');
    layer.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 760);
  }

  /* ── shop buying ──────────────────────────────────────────────────────── */
  function canBuy() { if (restriction('lockShop')) { toast('🔒 ' + tr('The shop is locked by an admin for your account.', '관리자가 이 계정의 상점을 잠갔습니다.'), 'warn'); return false; } return true; }
  function eraUnlocked(eraId) {
    var e = window.ERA_MAP[eraId]; if (!e) return false;
    if (G.econ && G.econ.tierLocks && G.econ.tierLocks[eraId] === true) return false;
    return G.state.lifetimeScore >= e.unlockAt;
  }
  function itemOverride(it) { return (G.econ && G.econ.catalogOverrides && G.econ.catalogOverrides[it.id]) || null; }
  function itemLocked(it) { var o = itemOverride(it); return !!(o && o.disabled === true); }
  function itemHidden(it) { var o = itemOverride(it); return !!(o && o.hidden === true); }

  function buyItem(id, amtOpt) {
    if (!canBuy()) return false;
    var it = window.CATALOG_MAP[id]; if (!it || itemLocked(it)) return false;
    if (!eraUnlocked(it.era)) { toast('🔒 ' + tr('Locked era', '잠긴 시대'), 'warn'); return false; }
    var owned = G.state.owned[id] || 0;
    if (owned >= it.maxOwned) return false;
    var amt = amtOpt || G.buyAmt;
    var n;
    if (amt === 'max') n = M.maxBuy(it, owned, G.state.score, G.econ);
    else n = Math.min(Number(amt) || 1, it.maxOwned - owned);
    if (n <= 0) return false;
    var cost = M.batchCost(it, owned, n, G.econ);
    if (cost > G.state.score) {
      // try fewer
      n = Math.min(n, M.maxBuy(it, owned, G.state.score, G.econ)); if (n <= 0) return false;
      cost = M.batchCost(it, owned, n, G.econ);
      if (cost > G.state.score) return false;
    }
    G.state.score -= cost; G.state.owned[id] = owned + n;
    recompute(); afterPurchase();
    beep('buy');
    return true;
  }

  function customDefsList() { return customListFromState(); }
  function customPrice(def, owned) { return M.customItemPrice(def, owned, (G.state.customPricing && G.state.customPricing[def.id]) || 1); }
  function buyCustomItem(id) {
    if (!canBuy()) return false;
    var def = G.customDefs[id]; if (!def || def.deleted === true || def.mode !== 'sale') return false;
    var owned = G.state.customOwned[id] || 0;
    var max = def.maxOwned || 1;
    if (owned >= max) return false;
    var price = customPrice(def, owned);
    if (price > G.state.score) return false;
    G.state.score -= price; G.state.customOwned[id] = owned + 1;
    recompute(); afterPurchase(); beep('buy');
    toast('✨ ' + tr('Bought ', '구매 완료: ') + (def.emoji || '✨') + ' ' + def.name, 'ok');
    return true;
  }
  function afterPurchase() {
    G.dirtyShop = true;
    checkAchievements();
    renderShop(); renderCustom(); renderStardust(); updateHud(); updateBadges(); saveLocal();
  }

  function buyEpic(id) {
    var e = window.EPICS_MAP[id]; if (!e || G.state.epics[id]) return false;
    if (e.cost > G.state.score) return false;
    G.state.score -= e.cost; G.state.epics[id] = nowMs();
    recompute(); afterPurchase(); burst(e.icon, 16); beep('claim');
    toast('🏆 ' + tr('EPIC UNLOCKED: ', '에픽 해금: ') + L(e) + ' — ×' + e.mult + tr(' all CPS forever!', ' 모든 CPS 영구 배수!'), 'ok', 3600);
    if (G.modal === 'epics') renderModalBody();
    return true;
  }

  /* ── Stardust Universe ────────────────────────────────────────────────── */
  function stardustUnlocked() { return G.state.lifetimeScore >= window.STARDUST_UNLOCK; }
  function switchUniverse(u) {
    if (u === 'stardust' && !stardustUnlocked()) { toast('🔒 ' + tr('Reach ' + fmt(window.STARDUST_UNLOCK, notation()) + ' lifetime score to open the wormhole.', '웜홀을 열려면 누적 점수 ' + fmt(window.STARDUST_UNLOCK, notation()) + '이 필요합니다.'), 'warn'); return; }
    G.state.currentUniverse = u; recompute(); applyTheme(); refreshDynamic();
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
    return true;
  }
  function applyPrestige() {
    if (!stardustUnlocked() || !prestigeReady()) { toast('♾️ ' + tr('Prestige needs ' + fmt(C.prestigeReq(G.state.prestiges), notation()) + ' lifetime score.', '환생에는 누적 점수 ' + fmt(C.prestigeReq(G.state.prestiges), notation()) + '이 필요합니다.'), 'warn'); return false; }
    G.backupSlot = JSON.parse(JSON.stringify(G.state)); // 1-slot rollback backup
    var keep = { version: 1, lifetimeScore: G.state.lifetimeScore, totalManualClicks: G.state.totalManualClicks, peakManualCPS: G.state.peakManualCPS, peakCPS: G.state.peakCPS, best10sBurstCPS: G.state.best10sBurstCPS,
      personalManualMult: G.state.personalManualMult, personalAutoMult: G.state.personalAutoMult, personalGlobalMult: G.state.personalGlobalMult,
      critChanceOverride: G.state.critChanceOverride, critMultOverride: G.state.critMultOverride, comboPowerOverride: G.state.comboPowerOverride, comboDurationOverride: G.state.comboDurationOverride,
      stardust: G.state.stardust, lifetimeStardust: G.state.lifetimeStardust, eventCurrency: G.state.eventCurrency,
      playtimeSeconds: G.state.playtimeSeconds, dailyStreak: G.state.dailyStreak, lastLoginDate: G.state.lastLoginDate,
      prestiges: G.state.prestiges, epics: G.state.epics, themes: G.state.themes, tasks: G.state.tasks, achievements: G.state.achievements,
      splits: G.state.splits, runs: G.state.runs, giftTree: G.state.giftTree, customOwned: G.state.customOwned, customPricing: G.state.customPricing,
      upgrades: G.state.upgrades, settings: G.state.settings, device: G.state.device, meta: G.state.meta, pbScore: Math.max(G.state.pbScore || 0, G.state.lifetimeScore), resetCodeHash: G.state.resetCodeHash, resetLockUntil: G.state.resetLockUntil
    };
    keep.prestiges = (G.state.prestiges || 0) + 1;
    keep.score = 0; keep.owned = {}; keep.stardustOwned = {}; keep.currentUniverse = 'home'; keep.pendingOfflineScore = 0; keep.feverTimeRemaining = 0;
    keep.autoCPSBase = 0; keep.manualCPSBase = 1; keep.lastActiveAt = nowMs(); keep.lastSavedAt = 0; keep.updatedAt = nowMs(); keep.ip = G.state.ip; keep.lastClickDelta = 0;
    G.state = M.normalizeState(keep);
    if (stardustUnlocked()) { var grant = 25 * G.state.prestiges; G.state.stardust += grant; G.state.lifetimeStardust += grant; }
    recompute(); applyTheme(); renderAll(); closeModal(); beep('claim'); burst('♾️', 18);
    toast('♾️ ' + tr('Prestige #', '환생 #') + G.state.prestiges + tr(' — permanent CPS bonus ×', ' — 영구 CPS 보너스 ×') + G.derived.prestigeMult.toFixed(2) + '!', 'ok', 3600);
    doSync('prestige');
    return true;
  }
  function prestigeReady() { return G.state.lifetimeScore >= C.prestigeReq(G.state.prestiges); }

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
  function updateSyncHint() { var el = $('syncHint'); if (el) el.textContent = tr('· every ' + G.saveInterval + ' s', '· 매 ' + G.saveInterval + '초'); }

  function buildSavePayload() {
    var s = M.normalizeState(G.state);
    var now = nowMs();
    s.manualCPSBase = Math.min(1e15, G.derived.manualCPSBase); s.autoCPSBase = Math.min(1e15, G.derived.autoCPSBase);
    s.lastActiveAt = now; s.updatedAt = now; s.lastSavedAt = now; s.pbScore = Math.max(s.pbScore || 0, s.lifetimeScore);
    s.device = deviceObj(); s.ip = G.ip || ''; s.meta.clientBuild = '1.0.0';
    if (s.tasks && typeof s.tasks === 'object') { /* schema ok */ }
    return { save: s, now: now };
  }

  async function doSync(reason) {
    if (!G.state || G.guest || !G.user) return { ok: false, reason: 'guest' };
    if (G.isSyncing) return { ok: false, reason: 'busy' };
    if (!isAdmin()) {
      if (banned()) { setSyncStatus(tr('Banned — save blocked', '차단됨 — 저장 차단'), 'err'); return { ok: false, reason: 'banned' }; }
      if (G.maintenance) { setSyncStatus(tr('Maintenance — read only', '점검 중 — 읽기 전용'), 'busy'); return { ok: false, reason: 'maintenance' }; }
      if (restriction('spectator')) { setSyncStatus(tr('Spectator — save blocked', '관전 모드 — 저장 차단'), 'busy'); return { ok: false, reason: 'spectator' }; }
      if (reason === 'auto' && restriction('disableAutoSave')) { setSyncStatus(tr('Auto-save disabled by admin', '관리자가 자동 저장을 비활성화함'), 'busy'); return { ok: false, reason: 'disabled' }; }
      if (G.freezeClicking) { setSyncStatus(tr('Clicking frozen — save paused', '클릭 동결 — 저장 일시정지'), 'busy'); return { ok: false, reason: 'frozen' }; }
    }
    G.isSyncing = true; setSyncStatus(tr('Syncing…', '동기화 중…'), 'busy');
    var uid = G.user.uid;
    try {
      // Two-tab guard: if the server copy is newer than our base state (an Admin edit landed while we
      // were waiting for the next tick), adopt it FIRST so our periodic save never clobbers the Admin's edit.
      try {
        var latest = await S.get('saves/' + uid);
        if (latest && typeof latest.updatedAt === 'number' && latest.updatedAt > G.state.updatedAt) {
          var incoming = M.normalizeState(latest);
          if (JSON.stringify(stripTransient(incoming)) !== JSON.stringify(stripTransient(G.state))) adoptServerSave(latest);
        }
      } catch (eRead) { /* a read failure must never block a save */ }
      var p = buildSavePayload();
      // keep lastActiveAt/updatedAt exactly as payload
      G.state.lastActiveAt = p.save.lastActiveAt; G.state.lastSavedAt = p.save.lastSavedAt; G.state.updatedAt = p.save.updatedAt;
      await S.set('saves/' + uid, p.save);
      G.lastSavedOkAt = p.now; G.syncBlocked = false; G.lastSaveError = '';
      // leaderboard mirror (skipped when admin froze boards or admin hid/DQ'd this entry)
      try {
        var mine = G.leaderboard && G.leaderboard[uid];
        var canBoard = !G.freezeLeaderboards && !(mine && (mine.hidden === true || mine.dq === true || mine.flagged === true)) && G.state.lifetimeScore > 0;
        if (canBoard) {
          var name = ((G.profile && G.profile.displayName) || (G.user.email || 'player').split('@')[0]).slice(0, 30) || 'player';
          await S.set('leaderboard/' + uid, { uid: uid, name: name, score: G.state.lifetimeScore, lifetimeScore: G.state.lifetimeScore, manualCPS: G.derived.manualCPS, autoCPS: G.derived.autoCPS, stardust: G.state.stardust || 0, updatedAt: p.now, hidden: false, dq: false, pinned: false, flagged: false });
        }
      } catch (eL) { if (!(eL && eL.code === 'PERMISSION_DENIED')) console.warn('leaderboard write failed', eL); }
      setSyncStatus(tr('Saved ', '저장됨 ') + new Date(p.now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' · ' + tr(({ manual: 'manual', auto: 'auto', lang: 'language', logout: 'logout', visibility: 'visibility', prestige: 'prestige' })[reason] || (reason || 'manual'), ({ manual: '수동', auto: '자동', lang: '언어', logout: '로그아웃', visibility: '화면 숨김', prestige: '환생' })[reason] || (reason || '수동')), 'ok');
      saveLocal();
      G.isSyncing = false;
      return { ok: true };
    } catch (e) {
      G.isSyncing = false;
      var code = e && e.code ? e.code : '';
      G.lastSaveError = code || (e && e.message) || 'error';
      if (code === 'PERMISSION_DENIED') { G.syncBlocked = true; setSyncStatus(tr('Write blocked by rules (', '규칙에 의해 쓰기 차단 (') + (reason || 'sync') + ')', 'err'); }
      else setSyncStatus(tr('Sync failed: ', '동기화 실패: ') + G.lastSaveError, 'err');
      return { ok: false, error: G.lastSaveError, code: code };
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
    try {
      if (type === 'toast') toast('📢 ' + tr('Admin: ', '관리자: ') + msg, 'warn', 5000);
      else if (type === 'modal') openModal('directive', '📢 ' + tr('Message from the Admin', '관리자 메시지'), '<div class="kv"><p>' + esc(msg) + '</p><button class="btn btn-primary btn-block" data-close="1">' + t('ok') + '</button></div>');
      else if (type === 'golden') { spawnGolden(); if (msg) toast('📢 ' + tr('Admin: ', '관리자: ') + msg); }
      else if (type === 'boss') { spawnBoss(); if (msg) toast('📢 ' + tr('Admin: ', '관리자: ') + msg); }
      else if (type === 'meteor') { var g = Math.max(10, G.derived.stardustPerPress * 20); G.state.stardust += g; G.state.lifetimeStardust += g; burst('☄️', 12); toast('☄️ ' + tr('Meteor shower! +', '유성우! +') + fmt(g, notation()) + ' ' + t('stardustTab')); }
      else if (type === 'fever') { G.feverUntil = nowMs() + 15000; recompute(); if (msg) toast('🔥 ' + msg); }
      else if (type === 'gift') { var gid = 'adm-' + (d.at || nowMs()); if (!G.state.giftTree.gifts[gid]) G.state.giftTree.gifts[gid] = { from: d.issuedBy || 'admin', at: d.at || nowMs(), opened: false, value: 5, emoji: '🎁' }; updateBadges(); if (msg) toast('🎁 ' + msg); }
      else if (type === 'refresh') { setTimeout(function () { location.reload(); }, 150); }
      else if (type === 'signout') { setTimeout(function () { S.signOut(); }, 150); }
      else if (type === 'forcesave') { doSync('manual'); if (msg) toast('💾 ' + tr('Admin triggered a save.', '관리자가 저장을 요청했습니다.'), '', 3000); }
    } finally {
      // mark consumed (user is allowed to flip only this flag)
      var rec = { directive: d.directive, message: d.message || '', at: d.at, issuedBy: d.issuedBy, consumed: true };
      S.set('userDirectives/' + uid, rec).catch(function () {});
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
  }

  function itemCpsGain(it) {
    if (it.mult > 0) return 0;
    return it.cps;
  }

  function renderShop() {
    var list = $('shopList'); if (!list) return;
    var era = G.activeEra; var items = window.CATALOG.filter(function (c) { return c.era === era && !itemHidden(c); });
    var d = G.derived;
    var unlocked = eraUnlocked(era);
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
      if (it.mult > 0) { n = 1; var cs0 = M.costOf(it, owned, G.econ); cost = toN(Big.mul(B(cs0.cost), Big.pow(B(cs0.scale), owned))); }
      else if (amt === 'max') { n = Math.max(1, M.maxBuy(it, owned, G.state.score, G.econ)); cost = M.batchCost(it, owned, n, G.econ); }
      else { n = Math.min(Number(amt) || 1, Math.max(1, it.maxOwned - owned)); cost = M.batchCost(it, owned, n, G.econ); }
      var eligible = !locked && !maxed && !restriction('lockShop');
      var can = eligible && cost <= G.state.score;
      if (G.filterAffordable && !can) return;
      if (G.filterHideMax && maxed) return;
      var share = 0; var totalAuto = d.autoCPSBase || 0;
      if (it.cps > 0 && d.rawAuto > 0) share = Math.min(100, (it.cps * owned / ((d.rawAuto + (d.autoCPSBase - d.rawAuto)) || 1)) * 100);
      var gainTxt = it.mult > 0 ? ('×' + it.mult + ' ' + tr('ALL clicks', '모든 클릭')) : (f(it.cps) + '/s ' + tr('each', '개당'));
      var totalGain = it.mult > 0 ? '' : (' · ' + tr('total', '합계') + ' +' + f(toN(Big.mul(B(it.cps), B(owned)))) + '/s');
      var roi = (it.cps > 0 && cost > 0) ? Big.fmtDuration((cost / Math.max(1e-12, it.cps * (d.autoCPS / Math.max(1e-12, d.autoCPSBase)))) * 1000) : '';
      html += '<div class="shopCard' + (locked ? ' locked' : '') + (maxed ? ' maxed' : '') + (owned > 0 ? ' owned' : '') + '" data-item="' + it.id + '">' +
        '<div class="ico">' + it.icon + '</div><div>' +
        '<h4>' + esc(L(it)) + (owned > 0 ? ' <span class="ownedBadge">×' + owned + '</span>' : '') +
        (bestId === it.id && !locked ? ' <span class="tagBest">' + tr('BEST ROI', '최고 효율') + '</span>' : '') +
        (it.mult > 0 ? ' <span class="rarity rarity-legendary">' + tr('MULTIPLIER', '배수 아이템') + '</span>' : '') +
        (locked ? ' <span class="tagLock">🔒 ' + tr('locked', '잠김') + '</span>' : '') + '</h4>' +
        '<div class="desc">' + (it.mult > 0 ? esc(tr(it.desc || it.descEn || '', it.descKo || it.desc || '')) : (esc(L({ en: it.descEn, ko: it.descKo || it.descEn })) || '')) + '</div>' +
        '<div class="statRow"><span>' + (it.mult > 0 ? '' : '+') + esc(gainTxt) + '</span><span>' + tr('total', '합계') + ' <b>' + (it.mult ? ('×' + Math.pow(it.mult, owned + (eligible ? 1 : 0))) : ('+' + f(toN(Big.mul(B(it.cps), B(owned))) ) + '/s')) + '</b></span>' +
        (roi ? '<span>ROI <b>' + roi + '</b></span>' : '') + '</div>' +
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
  function renderCustom() {
    var list = $('customList'); if (!list) return;
    var owned = customListFromState();
    var html = '';
    // Assigned (from userCustomItems) + Sale (mode sale)
    var saleItems = [];
    Object.keys(G.customIndex || {}).forEach(function (id) {
      var idx = G.customIndex[id]; var def = G.customDefs[id];
      if (!idx || idx.deleted === true || idx.mode !== 'sale' || !def || def.deleted === true || def.mode !== 'sale') return;
      saleItems.push(def);
    });
    // also any def we loaded as sale (in case index sync lags)
    Object.keys(G.customDefs).forEach(function (id) {
      var def = G.customDefs[id];
      if (def && def.deleted !== true && def.mode === 'sale' && !saleItems.some(function (x) { return x.id === id; })) saleItems.push(def);
    });
    saleItems.forEach(function (def) {
      var own = G.state.customOwned[def.id] || 0;
      var max = def.maxOwned || 1;
      var price = customPrice(def, own);
      var eligible = own < max && !restriction('lockShop');
      var can = eligible && price <= G.state.score;
      html += '<div class="shopCard" data-custom="' + esc(def.id) + '">' +
        '<div class="ico">' + esc(def.emoji || '✨') + '</div><div>' +
        '<h4>' + esc(def.name) + ' <span class="badgeSale">판매 중 · FOR SALE</span> <span class="rarity rarity-' + esc(def.rarity || 'common') + '">' + esc(t('rarity' + (def.rarity || 'common').charAt(0).toUpperCase() + (def.rarity || 'common').slice(1))) + '</span>' + (own > 0 ? ' <span class="ownedBadge">×' + own + '</span>' : '') + '</h4>' +
        '<div class="desc">' + esc(def.description || '') + '</div>' +
        '<div class="statRow">' + customStatsHtml(def) + '</div>' +
        '<button type="button" class="buyBtn" data-buy-custom="' + esc(def.id) + '" data-curr="score" data-need="' + price + '"' + (eligible ? ' data-ok="1"' : '') + (can ? '' : ' disabled') + '>' + (own >= max ? tr('MAXED (', '최대 (') + own + '/' + max + ')' : tr('Buy — ', '구매 — ') + f(price) + (own > 0 ? ' · ' + own + '/' + max : '')) + '</button>' +
        '</div></div>';
    });
    // assigned items
    Object.keys(G.assigned || {}).forEach(function (id) {
      var a = G.assigned[id]; if (!a || a.deleted === true) return;
      var def = G.customDefs[id]; if (!def || def.deleted === true) return;
      if (a.source === 'assign' || def.mode === 'assigned' || def.mode === 'sale') {
        html += '<div class="shopCard" data-custom="' + esc(id) + '">' +
          '<div class="ico">' + esc(def.emoji || '✨') + '</div><div>' +
          '<h4>' + esc(def.name) + ' <span class="badgeAssigned">할당됨 · ASSIGNED</span> <span class="rarity rarity-' + esc(def.rarity || 'common') + '">' + esc(t('rarity' + (def.rarity || 'common').charAt(0).toUpperCase() + (def.rarity || 'common').slice(1))) + '</span> <span class="ownedBadge">×' + a.count + '</span></h4>' +
          '<div class="desc">' + esc(def.description || '') + '</div>' +
          '<div class="statRow">' + customStatsHtml(def, a.count) + '</div>' +
          '<div class="statRow"><span>' + tr('Granted by ', '지급자 ') + '<b>' + esc(a.grantedBy || 'admin') + '</b> · ' + new Date(a.grantedAt || nowMs()).toLocaleDateString() + '</span></div>' +
          '</div></div>';
      }
    });
    list.innerHTML = html;
    $('customEmpty').classList.toggle('hidden', html !== '');
  }
  function customStatsHtml(def, count) {
    var c = count || 1;
    var parts = [];
    if (def.manualCpsFlat || def.manualCpsPct) parts.push(tr('Manual', '수동') + ': <b>+' + f((def.manualCpsFlat || 0) * c) + '</b>' + (def.manualCpsPct ? ' & <b>+' + (def.manualCpsPct * c) + '%</b>' : ''));
    if (def.autoCpsFlat || def.autoCpsPct) parts.push(tr('Auto', '자동') + ': <b>+' + f((def.autoCpsFlat || 0) * c) + '/s</b>' + (def.autoCpsPct ? ' & <b>+' + (def.autoCpsPct * c) + '%</b>' : ''));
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
      if (u.id === 'resonance') effect = tr('Home CPS ×', '홈 CPS ×') + C.resonanceMult(lvl).toFixed(3) + ' → ×' + C.resonanceMult(Math.min(u.max, lvl + 1)).toFixed(3);
      else if (u.id === 'hyperdrive') effect = tr('Stardust gens ×', '스타더스트 생성기 ×') + C.hyperdriveMult(lvl).toFixed(3) + ' → ×' + C.hyperdriveMult(Math.min(u.max, lvl + 1)).toFixed(3);
      else if (u.id === 'tap') effect = tr('Stardust per press ×', '클릭 스타더스트 ×') + Math.pow(2, lvl) + ' → ×' + Math.pow(2, Math.min(u.max, lvl + 1));
      else if (u.id === 'lens') effect = tr('Press collects ', '클릭 시 ') + lvl + '% → ' + Math.min(u.max, lvl + 1) + tr('% of /s', '%/s 획득');
      else if (u.id === 'forge') effect = tr('Stardust output +', '스타더스트 생산량 +') + (lvl * 5) + '% → +' + (Math.min(u.max, lvl + 1) * 5) + '%';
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
    return G.state.lifetimeScore >= (t.target || 0);
  }
  function updateBadges() {
    var n = claimableTasks().length;
    var b = $('taskBadge'); b.textContent = n; b.classList.toggle('hidden', n === 0);
    var unopened = 0; Object.keys(G.state.giftTree.gifts || {}).forEach(function (k) { if (!G.state.giftTree.gifts[k].opened) unopened++; });
    var gb = $('giftBadge'); gb.textContent = unopened; gb.classList.toggle('hidden', unopened === 0);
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
    if (!themeOwned(id)) { toast(tr('Buy or unlock this theme first', '이 테마를 먼저 구매하거나 해금하세요'), 'warn'); return false; }
    var thm = window.THEMES_MAP[id];
    // admin-gold is admin-exclusive: persist ownership when an ADMIN equips it so normalizeState keeps `equipped`
    if (thm && thm.source === 'admin' && isAdmin()) G.state.themes.owned[id] = true;
    G.state.themes.equipped = id; recompute(); applyTheme(); afterPurchase();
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
  function setResetCode(code) {
    code = String(code || '').trim(); if (code.length < 4) { toast(tr('Reset code must be at least 4 characters', '리셋 코드는 4자 이상이어야 합니다'), 'warn'); return false; }
    G.state.resetCodeHash = M.resetCodeHash(code); G.state.resetLockUntil = 0; saveLocal();
    toast('🛡️ ' + tr('Reset code set (making or typing a code never erases progress)', '리셋 코드가 설정되었습니다 (코드를 만들거나 입력해도 진행도는 지워지지 않습니다)'), 'ok');
    if (G.modal === 'data') renderModalBody(); return true;
  }
  function enterResetCode(code) {
    var h = M.resetCodeHash(String(code || '').trim());
    if (G.state.resetCodeHash && h === G.state.resetCodeHash) { G.resetCodeOkUntil = nowMs() + 5 * 60000; toast('✅ ' + tr('Reset code accepted for 5 minutes', '리셋 코드 인증됨 (5분 유효)'), 'ok'); if (G.modal === 'data') renderModalBody(); return true; }
    toast('❌ ' + tr('Wrong reset code', '리셋 코드가 올바르지 않습니다'), 'err'); return false;
  }
  function requestForgotReset() {
    G.state.resetLockUntil = nowMs() + 30 * 60000; saveLocal();
    toast('⏳ ' + tr('Forgot your code? Erase will be available after a 30-minute wait.', '코드를 잊었나요? 30분 대기 후에 초기화할 수 있습니다.'), 'warn', 3600);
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
    if (key === 'lowPower') { applyLowPower(!!value); }
    else if (key === 'i18n') {
      G.state.settings.i18n = value === 'ko' ? 'ko' : 'en';
      G.accountLang = G.state.settings.i18n; G.authLang = G.state.settings.i18n;
      try { localStorage.setItem('clicker_lang_v1', G.state.settings.i18n); } catch (e0) {}
      applyI18n(); renderAll();
      // persist the choice to BOTH localStorage (below) and Firebase RTDB (users/{uid}/lang + save settings.i18n)
      if (G.user && !G.guest) {
        S.set('users/' + G.user.uid + '/lang', G.state.settings.i18n).catch(function () {});
        doSync('lang');
      }
    }
    else if (key === 'notation') G.state.settings.notation = ['short', 'sci', 'full'].indexOf(value) >= 0 ? value : 'short';
    else if (key === 'sound') G.state.settings.sound = ['thock', 'click', 'retro', 'silent'].indexOf(value) >= 0 ? value : 'thock';
    else if (key === 'keybind') G.state.settings.keybind = String(value || 'Space').slice(0, 20) || 'Space';
    else if (key === 'particles') G.state.settings.particles = !!value;
    else if (key === 'haptics') G.state.settings.haptics = !!value;
    afterPurchase(); applyTheme(); saveLocal();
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
  function closeModal() { G.modal = null; $('modalOverlay').classList.add('hidden'); $('modalBody').innerHTML = ''; }
  function refreshModalDynamic() {
    if (!G.modal) return;
    if (G.modal === 'data') { var el = $('syncStatus'); if (el) {/* page sync bar handles */} renderDataDynamicBits(); }
    if (G.modal === 'prestige') renderPrestigeDynamic();
  }
  function renderModalBody() {
    var id = G.modal; if (!id) return;
    if (id === 'tasks') renderTasksModal();
    else if (id === 'themes') renderThemesModal();
    else if (id === 'epics') renderEpicsModal();
    else if (id === 'stats') renderStatsModal();
    else if (id === 'data') renderDataModal();
    else if (id === 'board') renderBoardModal();
    else if (id === 'gifts') renderGiftsModal();
    else if (id === 'prestige') renderPrestigeModal();
    else if (id === 'changelog') renderChangelogModal();
  }

  /* tasks modal */
  function goalLabel(goalType) { var k = 'goal' + goalType.charAt(0).toUpperCase() + goalType.slice(1); var v = t(k); return v === k ? goalType.replace(/([A-Z])/g, ' $1') : v; }
  function renderTasksModal() {
    var tab = G.tabs.tasks || 'regular';
    var tabs = [['regular', t('tabRegular')], ['limited', t('tabLimited')], ['repeatable', t('tabRepeatable')]];
    var html = '<div class="tabs">' + tabs.map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-task-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('') +
      '<button type="button" class="btn small btn-primary" id="btnClaimAll" style="margin-left:auto">' + t('claimAll') + '</button></div>';
    var list = window.TASKS.filter(function (tk) { return tk.category === tab && (taskAvailable(tk) || (G.state.tasks[tk.id] && G.state.tasks[tk.id].claimed >= 1)); });
    if (!list.length) html += '<p class="muted">' + t('noTasks') + '</p>';
    list.forEach(function (tk) {
      var st = taskState(tk); var pr = M.taskProgress(tk, G.state, G.derived, G.session);
      var ready = taskClaimReady(tk);
      var cd = taskCooldownLeft(tk);
      var claimedOnce = st.claimed >= 1 && tk.category !== 'repeatable';
      var btn = '';
      if (tk.category === 'repeatable') btn = '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + tk.id + '"' + (ready ? '' : ' disabled') + '>' + (cd > 0 ? tr('Next in ', '다음 보상까지 ') + Big.fmtClock(cd) : t('claim')) + '</button>';
      else if (claimedOnce) btn = '<button type="button" class="btn small" disabled>' + t('claimed') + '</button>';
      else btn = '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + tk.id + '"' + (ready ? '' : ' disabled') + '>' + (ready ? tr('Claim Now!', '지금 받기!') : (pr.ratio * 100).toFixed(0) + '%') + '</button>';
      html += '<div class="taskRow"><div class="tIco">' + tk.icon + '</div><div class="tMain"><div class="tName">' + esc(L(tk)) + (tk.expiresAt ? ' <span class="pill">' + t('taskLimitedPill') + '</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(goalLabel(tk.goalType)) + ' ' + f(pr.value) + ' / ' + f(pr.goal) + ' · ' + t('rewardLabel') + ': ' + esc(rewardText(tk.rewardType, tk.rewardValue)) + '</div>' +
        '<div class="progBar"><div style="width:' + (pr.ratio * 100).toFixed(1) + '%"></div></div></div>' + btn + '</div>';
    });
    // admin-created custom tasks
    var cts = Object.keys(G.customTasks || {}).map(function (k) { return G.customTasks[k]; }).filter(function (t) { return t && t.deleted !== true && t.active !== false; });
    if (cts.length) {
      html += '<h4>✨ ' + t('adminTasks') + '</h4>';
      cts.forEach(function (t) {
        var st = taskState(t); var ready = customTaskClaimReady(t);
        var prog = Math.min(1, G.state.lifetimeScore / Math.max(1, t.target || 1));
        html += '<div class="taskRow"><div class="tIco">' + esc(t.icon || '🏁') + '</div><div class="tMain"><div class="tName">' + esc(t.name) + (t.kind === 'tournament' ? ' <span class="pill">' + t('taskTournamentPill') + '</span>' : '') + '</div>' +
          '<div class="tDesc">' + esc(t.description || '') + ' · ' + t('targetLabel') + ' ' + f(t.target) + ' · ' + t('rewardLabel') + ': ' + esc(rewardText(t.rewardType, t.rewardValue)) + '</div>' +
          '<div class="progBar"><div style="width:' + (prog * 100).toFixed(1) + '%"></div></div></div>' +
          '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + esc(t.id) + '"' + (ready ? '' : ' disabled') + '>' + (st.claimed >= 1 ? t('claimed') : (ready ? t('claim') : (prog * 100).toFixed(0) + '%')) + '</button></div>';
      });
    }
    $('modalBody').innerHTML = html;
  }

  /* themes modal */
  function renderThemesModal() {
    var tab = G.tabs.themes || 'owned';
    var tabs = [['owned', t('tabOwned')], ['shop', t('tabShop')], ['task', t('tabTask')], ['admin', t('tabAdmin')]];
    var html = '<div class="tabs">' + tabs.map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-theme-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<p class="muted" style="font-size:12px">' + t('themesNote') + '</p>';
    var list = window.THEMES.filter(function (th) {
      if (tab === 'owned') return themeOwned(th.id);
      if (tab === 'shop') return th.source === 'shop';
      if (tab === 'task') return th.source === 'task';
      if (tab === 'admin') return th.source === 'admin';
      return false;
    });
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
      html += '<div class="themeRow' + (eq ? ' equippedRow' : '') + '"><div class="tIco" style="border-radius:12px;' + sw + 'width:46px;height:40px"></div>' +
        '<div class="tMain"><div class="tName">' + th.icon + ' ' + esc(L(th)) + ' <span class="pill">+' + Math.round(bonus * 100) + '% CPS</span></div>' +
        '<div class="tDesc">' + esc(themeDesc(th)) + '</div></div>' + action + '</div>';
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
    window.EPICS.forEach(function (e) {
      var got = G.state.epics[e.id]; var can = !got && e.cost <= G.state.score;
      html += '<div class="epicRow"><div class="eIco">' + e.icon + '</div><div class="eMain"><div class="tName">' + esc(L(e)) + ' <span class="pill">×' + e.mult + ' ALL CPS</span>' + (got ? ' <span class="pill pill-gold">' + tr('UNLOCKED ', '해금 ') + new Date(got).toLocaleDateString() + '</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(tr(e.desc, e.descKo || e.desc)) + '</div></div>' +
        (got ? '' : '<button type="button" class="btn small ' + (can ? 'btn-gold' : '') + '" data-buy-epic="' + e.id + '"' + (can ? '' : ' disabled') + '>' + tr('Buy — ', '구매 — ') + f(e.cost) + '</button>') + '</div>';
    });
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
  function renderStatsModal() {
    var s = G.state, d = G.derived;
    var sessSec = Math.max(1, (nowMs() - G.session.startAt) / 1000);
    var html = '<div class="statGrid">' +
      tile(t('statSessionScore'), f(G.session.sessionScore)) + tile(t('statLifetimeScore'), f(s.lifetimeScore)) + tile(t('statScoreCurrent'), f(s.score)) +
      tile(t('statSessionClicks'), String(G.session.clicks)) + tile(t('statLifetimeClicks'), String(s.totalManualClicks)) +
      tile(t('statPeakManualCps'), f(s.peakManualCPS)) + tile(t('statBest10sBurst'), f(s.best10sBurstCPS)) +
      tile(t('statAvgCpsSession'), f(G.session.sessionScore / sessSec)) + tile(t('statPlaytime'), Big.fmtDuration(s.playtimeSeconds * 1000)) + tile(t('statPrestiges'), String(s.prestiges || 0)) +
      '</div><h4>📈 ' + t('statsTrend') + '</h4>' + sparkline() +
      '<h4>🏆 ' + t('statsSpeedrunTitle') + ' <span class="muted" style="font-weight:400;font-size:12px">' + t('statsSpeedrunSub') + '</span></h4>' +
      '<table class="runTable"><thead><tr><th>' + t('thScore') + '</th><th class="num">' + t('thPbSplit') + '</th><th class="num">' + t('thLive') + '</th></tr></thead><tbody>';
    window.SPEEDRUN_GOALS.forEach(function (g) {
      var pb = s.splits[g.key]; var reached = s.lifetimeScore >= g.value;
      html += '<tr><td>' + g.key + (g.target ? ' <span class="pill pill-gold">' + t('oneHourTarget') + '</span>' : '') + '</td><td class="num">' + (pb ? Big.fmtDuration(pb) : '—') + '</td><td class="num">' + (reached ? '✓' : ((s.lifetimeScore / g.value * 100).toFixed(1) + '%')) + '</td></tr>';
    });
    html += '</tbody></table>';
    // achievements
    html += '<h4>🎖️ ' + t('achievementsTitle') + ' (' + Object.keys(s.achievements || {}).filter(function (k) { return s.achievements[k]; }).length + '/' + window.ACHIEVEMENTS.length + ')</h4>';
    window.ACHIEVEMENTS.forEach(function (a) {
      var got = !!s.achievements[a.id]; var val = M.taskValue(a.type, s, d, G.session); var ratio = Math.max(0, Math.min(1, val / a.value));
      html += '<div class="achRow' + (got ? '' : ' locked') + '"><span>' + a.icon + '</span><span style="flex:1">' + esc(L(a)) + ' — ' + esc(goalLabel(a.type)) + ' ' + f(val) + '/' + f(a.value) + '</span>' + (got ? '<span class="pill">✓ ' + new Date(s.achievements[a.id]).toLocaleDateString() + '</span>' : '<div class="progBar" style="width:120px"><div style="width:' + (ratio * 100) + '%"></div></div>') + '</div>';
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
      '<button type="button" class="btn small btn-primary" id="btnCopyShare" style="margin-top:6px">' + t('copySummary') + '</button>';
    $('modalBody').innerHTML = html;
  }
  function tile(k, v) { return '<div class="statTile"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>'; }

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

  /* data modal */
  function resetStatusText() {
    var s = G.state; var lockLeft = resetLockRemaining();
    if (!s.resetCodeHash) return '';
    if (lockLeft > 0) return tr('Forgot-code wait: ', '코드 분실 대기: ') + Big.fmtClock(lockLeft);
    if (canEraseNow()) return tr('Code verified — you may erase.', '코드 인증됨 — 초기화할 수 있습니다.');
    return tr('Enter your reset code or choose "Forgot code?" (30-min wait).', '리셋 코드를 입력하거나 "코드 분실?"을 선택하세요 (30분 대기).');
  }
  function renderDataModal() {
    var s = G.state;
    var exportStr = M.exportSave(s);
    var lowPower = s.settings.lowPower;
    var lockLeft = resetLockRemaining();
    var canErase = canEraseNow();
    var html = '<h4>☁️ ' + t('dataSyncTitle') + '</h4>' +
      '<div class="kv"><p>' + tr('Every ', '매 ') + '<b>' + G.saveInterval + ' s</b> ' + tr('your activity snapshot is written to ', '마다 활동 스냅샷을 ') + '<code>saves/' + esc((G.user && G.user.uid) || 'guest') + '</code> ' + tr('(set live by the admin: ', '(관리자가 실시간 설정: ') + '<code>settings/saveIntervalSec</code>).<br>' +
      tr('Last saved: ', '마지막 저장: ') + '<b>' + (G.lastSavedOkAt ? new Date(G.lastSavedOkAt).toLocaleTimeString() : '—') + '</b> · ' + tr('Status: ', '상태: ') + '<span id="dataSyncState">' + ($('syncStatus') ? esc($('syncStatus').textContent) : '') + '</span></div>' +
      '<button type="button" class="btn small btn-primary" id="btnDataSyncNow" style="margin:6px 0 4px">⟳ ' + t('syncNow') + '</button>' +
      '<div id="dataSyncMsg" class="muted" style="font-size:12px;min-height:16px"></div>';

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
      (s.resetCodeHash ? tr('Status: <b>🔒 Protected</b> — a reset code is set. Making or typing a code never erases progress.', '상태: <b>🔒 보호됨</b> — 리셋 코드가 설정되어 있습니다. 코드를 만들거나 입력해도 진행도는 지워지지 않습니다.') : tr('Status: <b>🪪 Not protected</b> — set a reset code to protect your save.', '상태: <b>🪪 미보호</b> — 저장을 보호하려면 리셋 코드를 설정하세요.')) +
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
      '<div class="statTile"><div class="k">' + t('notationSetting') + '</div><select id="selNotation"><option value="short"' + (s.settings.notation === 'short' ? ' selected' : '') + '>' + t('notationShort') + '</option><option value="sci"' + (s.settings.notation === 'sci' ? ' selected' : '') + '>' + t('notationSci') + '</option><option value="full"' + (s.settings.notation === 'full' ? ' selected' : '') + '>' + t('notationFull') + '</option></select></div>' +
      '<div class="statTile"><div class="k">' + t('soundSetting') + '</div><select id="selSound">' + ['thock', 'click', 'retro', 'silent'].map(function (x) { return '<option value="' + x + '"' + (s.settings.sound === x ? ' selected' : '') + '>' + ({ thock: tr('thock', '톡'), click: tr('click', '클릭'), retro: tr('retro', '레트로'), silent: tr('silent', '무음') })[x] + '</option>'; }).join('') + '</select></div>' +
      '<div class="statTile"><div class="k">' + t('lang') + '</div><select id="selLang"><option value="en"' + (lang() === 'en' ? ' selected' : '') + '>' + t('langEn') + '</option><option value="ko"' + (lang() === 'ko' ? ' selected' : '') + '>' + t('langKo') + '</option></select></div>' +
      '<div class="statTile"><div class="k">' + t('keybindSetting') + '</div><input type="text" id="inputKeybind" value="' + esc(s.settings.keybind) + '" maxlength="20"></div>' +
      '<div class="statTile"><div class="k">' + t('effectsSetting') + '</div><label class="chk"><input type="checkbox" id="chkParticles"' + (s.settings.particles ? ' checked' : '') + '> ' + t('particlesLabel') + '</label><label class="chk"><input type="checkbox" id="chkHaptics"' + (s.settings.haptics ? ' checked' : '') + '> ' + t('hapticsLabel') + '</label></div>' +
      '</div>';
    html += '<h4>📝 ' + t('dataChangelogTitle') + '</h4><button type="button" class="btn small" data-open="changelog">' + t('openChangelog') + '</button>';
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
    g('selNotation', 'change', function (e) { setSetting('notation', e.target.value); });
    g('selSound', 'change', function (e) { setSetting('sound', e.target.value); });
    g('selLang', 'change', function (e) { setSetting('i18n', e.target.value); });
    g('inputKeybind', 'change', function (e) { setSetting('keybind', e.target.value); });
    g('chkParticles', 'change', function (e) { setSetting('particles', e.target.checked); });
    g('chkHaptics', 'change', function (e) { setSetting('haptics', e.target.checked); });
  }

  /* leaderboard modal */
  function renderBoardModal() {
    var rows = Object.keys(G.leaderboard || {}).map(function (k) { return G.leaderboard[k]; }).filter(function (e) {
      return e && e.hidden !== true && e.dq !== true && e.flagged !== true;
    }).sort(function (a, b) {
      if ((b.pinned === true) !== (a.pinned === true)) return (b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0);
      return (b.score || 0) - (a.score || 0);
    });
    var myUid = G.user && G.user.uid;
    var html = '<p class="muted" style="font-size:12.5px">' + t('boardIntro') + '</p>';
    if (!rows.length) html += '<p class="muted">' + t('boardEmpty') + '</p>';
    rows.slice(0, 50).forEach(function (e, i) {
      html += '<div class="boardRow' + (e.uid === myUid ? ' me' : '') + '"><div class="rank">' + (e.pinned ? '📌' : '#' + (i + 1)) + '</div><div class="bName">' + esc(e.name || 'player') + '</div><div class="muted" style="font-size:12px">' + f(e.lifetimeScore || e.score) + '</div></div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* gifts modal */
  function renderGiftsModal() {
    var gifts = G.state.giftTree.gifts || {}; var ids = Object.keys(gifts);
    var html = '<p class="muted" style="font-size:12.5px">' + t('giftsIntro').replace('{cap}', G.state.giftTree.cap) + '</p>';
    if (!ids.length) html += '<p class="muted">' + t('giftsEmpty') + '</p>';
    ids.forEach(function (id) {
      var g = gifts[id];
      html += '<div class="giftRow"><div class="tIco">' + esc(g.emoji || '🎁') + '</div><div class="tMain"><div class="tName">' + tr('Gift from ', '보낸 사람: ') + esc(g.from || 'admin') + ' · +' + g.value + tr('% score', '% 점수') + '</div><div class="tDesc">' + new Date(g.at || 0).toLocaleString() + '</div></div>' +
        (g.opened ? '<span class="pill">' + tr('✓ opened', '✓ 열림') + '</span>' : '<button type="button" class="btn small btn-primary" data-open-gift="' + esc(id) + '">' + t('openBtn') + '</button>') + '</div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* prestige modal */
  function renderPrestigeModal() {
    var s = G.state; var ready = prestigeReady();
    var html = '<div class="kv"><p><b>♾️ ' + t('prestigePreview') + '</b></p>' +
      '<p>' + tr('Current prestige level: ', '현재 환생 레벨: ') + '<b>' + (s.prestiges || 0) + '</b> → ' + tr('next: ', '다음: ') + '<b>' + ((s.prestiges || 0) + 1) + '</b><br>' +
      tr('Requirement: lifetime score ≥ ', '조건: 누적 점수 ≥ ') + '<b>' + f(C.prestigeReq(s.prestiges)) + '</b> (' + tr('you have ', '현재 ') + f(s.lifetimeScore) + ')<br>' +
      tr('Permanent CPS bonus after this Prestige: ', '이번 환생 후 영구 CPS 보너스: ') + '<b>×' + (1 + 0.25 * ((s.prestiges || 0) + 1)).toFixed(2) + '</b> (' + tr('currently ×', '현재 ×') + (1 + 0.25 * (s.prestiges || 0)).toFixed(2) + ')<br>' +
      tr('Stardust bonus: ', '스타더스트 보너스: ') + '<b>+' + (25 * ((s.prestiges || 0) + 1)) + ' ✨</b></p>' +
      '<p><b>' + tr('Kept:', '유지:') + '</b> ' + tr('Epics 🏆, Themes 🎨, Achievements 🎖️, Admin-assigned custom items ✨, Tasks, Stardust & its upgrades, Splits, Streak.', '에픽 🏆, 테마 🎨, 업적 🎖️, 관리자 할당 커스텀 아이템 ✨, 과제, 스타더스트와 업그레이드, 스플릿, 연속 접속.<br>') +
      '<b>' + tr('Reset:', '초기화:') + '</b> ' + tr('Score, regular item counts, Stardust generators, current universe → Home.', '점수, 일반 아이템 보유 수, 스타더스트 생성기, 현재 유니버스 → 홈.') + '</p></div>' +
      '<button type="button" class="btn btn-gold btn-block" id="btnDoPrestige"' + (ready ? '' : ' disabled') + '>' + (ready ? ('♾️ ' + tr('Prestige now — enter Prestige #', '지금 환생 — 환생 #') + ((s.prestiges || 0) + 1)) : ('🔒 ' + tr('Not ready — need ', '조건 미달 — 필요: ') + f(C.prestigeReq(s.prestiges)))) + '</button>';
    $('modalBody').innerHTML = html;
    var b = $('btnDoPrestige'); if (b) b.addEventListener('click', function () { applyPrestige(); });
  }
  function renderPrestigeDynamic() {}

  /* changelog modal */
  function renderChangelogModal() {
    var html = '';
    window.CHANGELOG.forEach(function (c) {
      var items = (lang() === 'ko' && c.itemsKo) ? c.itemsKo : c.items;
      html += '<h4>v' + c.v + ' <span class="muted" style="font-weight:400">— ' + c.at + '</span></h4><ul>' + items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>';
    });
    $('modalBody').innerHTML = html;
  }

  /* ══════════════════════════════════════════════════════════════════════
     UI EVENT BINDING
     ══════════════════════════════════════════════════════════════════════ */
  function bindUI() {
    // auth form
    $('authForm').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var email = $('authEmail').value.trim(), pw = $('authPassword').value;
      var signup = G.signupMode;
      if (!email || !pw) return;
      authMsg('');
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
        if (/password-does-not-meet-requirements/.test(m)) authMsg(t('pwWeakMsg'));
        else if (/invalid-credential|wrong-password|user-not-found/.test(m)) authMsg(tr('Wrong email or password.', '이메일 또는 비밀번호가 올바르지 않습니다.'));
        else if (/email-already-in-use/.test(m)) authMsg(tr('That email already has an account — try signing in.', '이미 가입된 이메일입니다 — 로그인해 보세요.'));
        else if (/weak-password/.test(m)) authMsg(t('pwWeakMsg'));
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

    // spacebar
    var sb = $('spacebar');
    sb.addEventListener('pointerdown', function (ev) { if (ev.button !== undefined && ev.button !== 0) return; doClick({ x: ev.offsetX, y: ev.offsetY, touch: ev.pointerType === 'touch' }); });
    sb.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('keydown', function (ev) {
      if (!G.state || $('gameView').classList.contains('hidden')) return;
      var tag = (ev.target && ev.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (ev.target && ev.target.isContentEditable)) return;
      var bind = (G.state.settings.keybind || 'Space');
      var match = (bind === 'Space' && (ev.code === 'Space' || ev.key === ' ')) || ev.key === bind || ev.code === bind;
      if (!match) return;
      ev.preventDefault();
      if (ev.repeat) return;      // no auto-repeat
      if (G.modal) return;
      doClick({});
    });
    // shop clicks (delegated)
    $('shopList').addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-buy]') : null; if (b && !b.disabled) buyItem(b.getAttribute('data-buy')); });
    $('customList').addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-buy-custom]') : null; if (b && !b.disabled) buyCustomItem(b.getAttribute('data-buy-custom')); });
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
    $('btnChangelog').addEventListener('click', function () { openModal('changelog', '📝 ' + t('changelog') + ' — v1.0.0'); renderChangelogModal(); });
    $('btnPrestige').addEventListener('click', function () { openModal('prestige', '♾️ ' + t('prestigePreview')); renderPrestigeModal(); });

    // modal close
    $('modalClose').addEventListener('click', closeModal);
    $('modalOverlay').addEventListener('click', function (ev) { if (ev.target === $('modalOverlay')) closeModal(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && G.modal) closeModal(); });
    // modal delegated clicks
    $('modalBody').addEventListener('click', function (ev) {
      var tgt = ev.target; if (!tgt.closest) return;
      var el;
      if ((el = tgt.closest('[data-close]'))) { closeModal(); return; }
      if ((el = tgt.closest('[data-task-tab]'))) { G.tabs.tasks = el.getAttribute('data-task-tab'); renderTasksModal(); return; }
      if ((el = tgt.closest('[data-theme-tab]'))) { G.tabs.themes = el.getAttribute('data-theme-tab'); renderThemesModal(); return; }
      if ((el = tgt.closest('[data-claim]'))) { if (!el.disabled) claimTask(el.getAttribute('data-claim')); return; }
      if ((el = tgt.closest('#btnClaimAll'))) { claimAllTasks(); return; }
      if ((el = tgt.closest('[data-equip-theme]'))) { equipTheme(el.getAttribute('data-equip-theme')); return; }
      if ((el = tgt.closest('[data-buy-theme]'))) { if (!el.disabled) buyTheme(el.getAttribute('data-buy-theme')); return; }
      if ((el = tgt.closest('[data-buy-epic]'))) { if (!el.disabled) buyEpic(el.getAttribute('data-buy-epic')); return; }
      if ((el = tgt.closest('[data-open-gift]'))) { openGift(el.getAttribute('data-open-gift')); return; }
      if ((el = tgt.closest('[data-open]'))) { var id = el.getAttribute('data-open'); openModal(id, id === 'tasks' ? ('📜 ' + tr('Tasks & Quests', '과제 · 퀘스트')) : ('📝 ' + t('changelog')), null); renderModalBody(); return; }
      if ((el = tgt.closest('#btnCopyShare'))) { var sc = $('shareCard'); if (sc) { try { navigator.clipboard.writeText(sc.value); } catch (e) {} toast(tr('Summary copied', '요약 복사됨'), 'ok'); } return; }
    });

    // auto-save on hide/unload
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { saveLocal(); if (G.user) doSync('visibility'); } });
    window.addEventListener('beforeunload', function () { saveLocal(); });
    setInterval(function () { if (G.state && G.user && nowMs() - G.session.lastRunLogAt > 300000 && G.state.playtimeSeconds > 60) submitRunLog('session'); }, 30000);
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
    applyPrestige: applyPrestige, prestigeReady: prestigeReady,
    setSetting: setSetting, applyLowPower: applyLowPower, applyTheme: applyTheme,
    recompute: recompute, refresh: function () { recompute(); renderAll(); },
    spawnGolden: spawnGolden, spawnBoss: spawnBoss, claimableTasks: claimableTasks, submitRunLog: submitRunLog,
    get syncing() { return G.isSyncing; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
