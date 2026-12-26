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
    ip: '', history: [], particleTimer: null, audioCtx: null, dirtyShop: true, editing: false, localOnly: false, booted: false, lastSavedOkAt: 0, lastSaveError: ''
  };

  /* ── i18n ─────────────────────────────────────────────────────────────── */
  function lang() { return (G.state && G.state.settings && G.state.settings.i18n) || 'en'; }
  function t(k) { var d = window.I18N[lang()] || window.I18N.en; return d[k] !== undefined ? d[k] : (window.I18N.en[k] !== undefined ? window.I18N.en[k] : k); }
  function L(o) { if (!o) return ''; var l = lang(); return o[l] !== undefined ? o[l] : (o.en !== undefined ? o.en : o); }
  function applyI18n() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    $('btnLang').textContent = lang() === 'ko' ? 'English' : '한국어';
    document.documentElement.lang = lang();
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
    try { var raw = localStorage.getItem(localKey()); if (!raw) return null; var o = JSON.parse(raw); if (o && o.state) { G.backupSlot = o.backup || null; return o.state; } } catch (e) {}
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
    var ok = S.init();
    bindUI();
    if (!ok) {
      showView('authView'); authMsg('Firebase is not configured/reachable. You can play offline — progress will not sync.');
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
        // 4) moderation (own record readable)
        G.moderation = await S.get('userModeration/' + uid).catch(function () { return null; });
        // 5) UI chip
        renderUserChip();
        // 6) gate
        if (G.role !== 'admin') {
          if (banned()) { showStatus('🚫', 'Banned', t('bannedMsg') + (G.moderation.banReason ? ' (' + G.moderation.banReason + ')' : '')); return; }
          if (G.profile.status === 'pending') { showStatus('⏳', 'Waiting for approval', t('pendingMsg')); return; }
          if (G.profile.status === 'rejected') { showStatus('⛔', 'Rejected', t('rejectedMsg')); return; }
        }
        showView('gameView');
        await startGameSession(user);
        attachRealtime(user);
      } catch (e) {
        console.error(e);
        showView('authView'); authMsg('Could not load your account: ' + (e && e.message ? e.message : e));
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
    tb.textContent = to > 0 ? ('⏱️ You are timed out for ' + Big.fmtClock(to) + (G.moderation.timeoutReason ? ' — ' + G.moderation.timeoutReason : '')) : '';
    tb.classList.toggle('hidden', to <= 0);
    var sb = $('spectatorBanner');
    sb.textContent = restriction('spectator') ? '👀 Spectator mode — your clicks are disabled by an admin.' : '';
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
    var prof = { email: user.email || '', displayName: (user.email || 'player').split('@')[0].slice(0, 30) || 'player', status: st, createdAt: now, updatedAt: now };
    if (st === 'approved') { prof.approvedAt = now; prof.approvedBy = uid; prof.selfApproved = true; }
    var updates = {};
    updates['users/' + uid] = prof;
    var key = String(user.email || '').toLowerCase().replace(/\./g, ',');
    if (key) updates['emailIndex/' + key] = { uid: uid, email: user.email || '', createdAt: now };
    try { await S.update(updates); } catch (e) { console.warn('profile create failed', e); }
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
    showView('gameView');
    $('userChip').textContent = 'Guest (offline)'; $('userChip').classList.remove('hidden');
    recompute(); applyTheme(); renderAll(); startLoop();
    setSyncStatus('Offline guest — progress stays on this device', '');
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
    var local = loadLocal();
    var serverN = server ? M.normalizeState(server) : null;
    var localN = local ? M.normalizeState(local) : null;
    var chosen;
    if (serverN && localN) chosen = (serverN.updatedAt >= localN.updatedAt) ? serverN : localN;
    else chosen = serverN || localN || M.defaultState();
    G.state = chosen;
    G.state.device = deviceObj(); G.state.ip = G.ip || '';
    // local prefs (i18n/sound) always from the freshest local copy
    if (localN) { G.state.settings.i18n = localN.settings.i18n; }
    // daily streak / login date (UTC day)
    var today = M.todayStr(nowMs());
    var yest = M.todayStr(nowMs() - 86400000);
    if (G.state.lastLoginDate !== today) {
      G.state.dailyStreak = (G.state.lastLoginDate === yest) ? (G.state.dailyStreak + 1) : 1;
      G.state.lastLoginDate = today;
    }
    applyLowPower(G.settings && G.settings.lowPowerDefault === true && !G.state.settings.lowPower ? true : G.state.settings.lowPower, true);
    recompute();
    // offline earnings
    var offlineGain = 0;
    if (G.state.lastSavedAt > 0 && G.derived.autoCPS > 0) {
      var elapsed = clamp((nowMs() - G.state.lastSavedAt) / 1000, 0, 8 * 3600);
      if (elapsed > 30) offlineGain = G.derived.autoCPS * elapsed * 0.5;
    }
    if (offlineGain > 0) {
      G.state.pendingOfflineScore = (G.state.pendingOfflineScore || 0) + offlineGain;
    }
    // prefetch custom item data (index → sale/assigned keys; userCustomItems → assigned)
    await loadCustomItems();
    applyTheme(); renderAll(); startLoop();
    await S.logAccess(uid, user.email || '', G.role, 'login', 'signed in', G.ip, deviceStr());
    scheduleSync(G.settings.saveIntervalSec);
    updateSyncHint();
    // offline welcome modal
    if (G.state.pendingOfflineScore > 0) {
      var amt = G.state.pendingOfflineScore;
      G.state.score += amt; G.state.lifetimeScore += amt; G.state.pendingOfflineScore = 0;
      G.session.sessionScore += amt;
      openModal('welcome', '👋 Welcome back!', '<div class="kv"><p>Your helpers kept working while you were away.</p>' +
        '<p>Offline earnings: <b>' + fmt(amt, notation()) + '</b> points (50% rate, capped at 8 h).</p>' +
        '<button class="btn btn-primary btn-block" data-close="1">Collect</button></div>');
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
        toast('⏱️ Admin set the RTDB save interval to ' + G.saveInterval + ' s', '', 3200);
        if (G.modal === 'data') renderDataModal();
      }
      updateSyncHint();
    }, function () {}));
    G.unsub.push(S.onValue('economy', function (v) { G.econ = v || {}; recompute(); refreshDynamic(); }, function () {}));
    G.unsub.push(S.onValue('userModeration/' + uid, function (v) {
      G.moderation = v || null; renderBanners();
      if (banned()) { showStatus('🚫', 'Banned', t('bannedMsg') + (G.moderation && G.moderation.banReason ? ' (' + G.moderation.banReason + ')' : '')); }
    }, function () {}));
    G.unsub.push(S.onValue('saves/' + uid, function (v) {
      if (!v) return; // missing/denied
      var incoming = M.normalizeState(v);
      // adopt live admin edits (server newer) without clobbering our own just-written save
      var localJson = JSON.stringify(stripTransient(G.state));
      if (JSON.stringify(stripTransient(incoming)) === localJson) return;
      if (incoming.updatedAt > G.state.updatedAt || Math.abs(incoming.updatedAt - G.state.updatedAt) <= 5 && incoming.score !== G.state.score) {
        var keepIp = G.state.ip; G.state = incoming; G.state.ip = keepIp || incoming.ip; G.state.device = deviceObj();
        recompute(); refreshDynamic();
        if (G.modal === 'data') renderDataModal();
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

  async function loadCustomItems() {
    // fetch defs for every key referenced by the public index or my assignments
    var keys = {};
    Object.keys(G.customIndex || {}).forEach(function (k) { var e = G.customIndex[k]; if (e && e.deleted !== true) keys[k] = true; });
    Object.keys(G.assigned || {}).forEach(function (k) { var a = G.assigned[k]; if (a && a.deleted !== true) keys[k] = true; });
    var ids = Object.keys(keys).filter(function (id) { return !G.customDefs[id] || G.customDefs[id]._stale; });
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
    // re-fetch items I already know if the index marks them changed/deleted
    for (var k in (G.customIndex || {})) {
      var e2 = G.customIndex[k];
      if (e2 && G.customDefs[k] && e2.at > (G.customDefs[k].updatedAt || 0)) {
        try { var d2 = await S.get('customItems/' + k); if (d2) G.customDefs[k] = d2; } catch (err) {}
      }
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
     GAME LOOP
     ══════════════════════════════════════════════════════════════════════ */
  function applyLowPower(on, silent) {
    if (G.state) G.state.settings.lowPower = !!on;
    document.body.classList.toggle('low-power', !!on);
    if (!silent) toast(on ? '🔋 Low-power mode ON (fewer animations)' : '⚡ Low-power mode OFF');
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
        if (prev && prev > ms) toast('🏆 ' + g.key + ' reached — new PB split ' + Big.fmtDuration(ms) + ' (' + Big.fmtDuration(prev - ms) + ' faster)');
      }
    });
  }
  function checkAchievements() {
    var newly = M.checkAchievements(G.state, G.derived);
    if (!newly.length) return;
    newly.forEach(function (id) {
      G.state.achievements[id] = nowMs();
      var a = window.ACHIEVEMENTS.filter(function (x) { return x.id === id; })[0];
      if (a) toast('🎖️ Achievement unlocked: ' + L(a), 'ok');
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
    // golden spacebar (rare)
    if (!G.event.golden && now - (G.event.lastGoldenAt || 0) > G.event.nextGoldenDelay) {
      if (!G.session.goldenChecked) { G.session.goldenChecked = true; }
      spawnGolden();
    }
    // candy comet (seasonal event flag)
    if (G.econ && G.econ.events && G.econ.events.candyComet === true && now - (G.event.lastCandyAt || 0) > 22000) {
      G.event.lastCandyAt = now;
      spawnFloater('candy', '🍬', function (el) {
        G.state.eventCurrency = (G.state.eventCurrency || 0) + 1;
        el.remove(); toast('🍬 +1 event candy'); updateHud();
      }, 8000);
    }
    // boss (bossRush flag)
    if (G.econ && G.econ.events && G.econ.events.bossRush === true && !G.event.boss && now - (G.event.lastBossAt || 0) > 180000) {
      spawnBoss();
    }
    // gift drop from economy
    checkGiftDrop();
  }
  function spawnGolden() {
    if (G.event.golden) return;
    G.event.lastGoldenAt = nowMs();
    G.event.nextGoldenDelay = 45000 + Math.random() * 45000;
    var g = { until: nowMs() + 12000 };
    G.event.golden = g;
    var el = spawnFloater('golden', '🌟', function (e) {
      var d = G.derived;
      var jackpot = Math.max(d.manualCPS * 30, d.autoCPS * 45, 100);
      addScore(jackpot);
      G.event.golden = null; e.remove();
      burst('🌟', 16); toast('🌟 GOLDEN SPACEBAR! +' + fmt(jackpot, notation()), 'ok'); beep('claim');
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
      burst('💥', 18); toast('🐲 Boss defeated! +' + fmt(reward, notation()), 'ok'); beep('claim');
      endBoss();
    } else updateBossBar();
  }
  function endBoss() { G.event.boss = null; $('bossBar').classList.add('hidden'); }
  function updateBossBar() {
    var b = G.event.boss; if (!b) return;
    var pct = Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100));
    $('bossFill').style.width = pct + '%'; $('bossLabel').textContent = 'BOSS ' + Math.ceil(pct) + '%';
  }

  function checkGiftDrop() {
    var gd = G.econ && G.econ.giftDrop;
    if (!gd || !gd.id || !gd.at) return;
    if (G.state.giftTree.gifts[gd.id]) return;
    if (Object.keys(G.state.giftTree.gifts).length >= G.state.giftTree.cap) return;
    G.state.giftTree.gifts[gd.id] = { from: String(gd.from || 'admin').slice(0, 40), at: gd.at, opened: false, value: Number(gd.value) || 5, emoji: String(gd.emoji || '🎁').slice(0, 8) };
    toast('🎁 A gift drop from Admin arrived!', 'ok'); updateBadges();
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
    if (blocked === 'frozen') { toast('❄️ Clicking is frozen by the admin right now.', 'warn'); return; }
    if (blocked === 'spectator') { toast('👀 Spectator mode', 'warn'); return; }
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
    el.textContent = (isCrit ? 'CRIT +' : '+') + fmt(value, notation()) + (star ? ' ✨' : '');
    el.style.left = (x !== undefined ? x + 'px' : (30 + Math.random() * 40) + '%');
    el.style.top = (y !== undefined ? y + 'px' : (40 + Math.random() * 30) + '%');
    layer.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 760);
  }

  /* ── shop buying ──────────────────────────────────────────────────────── */
  function canBuy() { if (restriction('lockShop')) { toast('🔒 The shop is locked by an admin for your account.', 'warn'); return false; } return true; }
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
    if (!eraUnlocked(it.era)) { toast('🔒 Locked era', 'warn'); return false; }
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
    toast('✨ Bought ' + (def.emoji || '✨') + ' ' + def.name, 'ok');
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
    toast('🏆 EPIC UNLOCKED: ' + L(e) + ' — ×' + e.mult + ' all CPS forever!', 'ok', 3600);
    if (G.modal === 'epics') renderModalBody();
    return true;
  }

  /* ── Stardust Universe ────────────────────────────────────────────────── */
  function stardustUnlocked() { return G.state.lifetimeScore >= window.STARDUST_UNLOCK; }
  function switchUniverse(u) {
    if (u === 'stardust' && !stardustUnlocked()) { toast('🔒 Reach ' + fmt(window.STARDUST_UNLOCK, notation()) + ' lifetime score to open the wormhole.', 'warn'); return; }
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
    if (id === 'forge') toast('🔥 Star Forge Lv.' + (lvl + 1) + ' — Stardust output boosted');
    return true;
  }
  function applyPrestige() {
    if (!stardustUnlocked() || !prestigeReady()) { toast('♾️ Prestige needs ' + fmt(C.prestigeReq(G.state.prestiges), notation()) + ' lifetime score.', 'warn'); return false; }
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
    toast('♾️ Prestige #' + G.state.prestiges + ' — permanent CPS bonus ×' + G.derived.prestigeMult.toFixed(2) + '!', 'ok', 3600);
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
  function updateSyncHint() { var el = $('syncHint'); if (el) el.textContent = '· every ' + G.saveInterval + ' s'; }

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
      if (banned()) { setSyncStatus('Banned — save blocked', 'err'); return { ok: false, reason: 'banned' }; }
      if (G.maintenance) { setSyncStatus('Maintenance — read only', 'busy'); return { ok: false, reason: 'maintenance' }; }
      if (restriction('spectator')) { setSyncStatus('Spectator — save blocked', 'busy'); return { ok: false, reason: 'spectator' }; }
      if (reason === 'auto' && restriction('disableAutoSave')) { setSyncStatus('Auto-save disabled by admin', 'busy'); return { ok: false, reason: 'disabled' }; }
      if (G.freezeClicking) { setSyncStatus('Clicking frozen — save paused', 'busy'); return { ok: false, reason: 'frozen' }; }
    }
    G.isSyncing = true; setSyncStatus('Syncing…', 'busy');
    var uid = G.user.uid;
    try {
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
      setSyncStatus('Saved ' + new Date(p.now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' · ' + (reason || 'manual'), 'ok');
      saveLocal();
      G.isSyncing = false;
      return { ok: true };
    } catch (e) {
      G.isSyncing = false;
      var code = e && e.code ? e.code : '';
      G.lastSaveError = code || (e && e.message) || 'error';
      if (code === 'PERMISSION_DENIED') { G.syncBlocked = true; setSyncStatus('Write blocked by rules (' + (reason || 'sync') + ')', 'err'); }
      else setSyncStatus('Sync failed: ' + G.lastSaveError, 'err');
      return { ok: false, error: G.lastSaveError, code: code };
    }
  }
  function setSyncStatus(text, cls) {
    var st = $('syncStatus'); if (st) st.textContent = text;
    var dot = $('syncDot'); if (dot) dot.className = 'dot' + (cls ? ' ' + cls : '');
  }

  /* ── directives from admin ────────────────────────────────────────────── */
  function checkDirectives() {
    var d = G.directive; if (!d || d.consumed === true) return;
    var type = d.directive, msg = d.message || '';
    var uid = G.user && G.user.uid; if (!uid) return;
    try {
      if (type === 'toast') toast('📢 Admin: ' + msg, 'warn', 5000);
      else if (type === 'modal') openModal('directive', '📢 Message from the Admin', '<div class="kv"><p>' + esc(msg) + '</p><button class="btn btn-primary btn-block" data-close="1">OK</button></div>');
      else if (type === 'golden') { spawnGolden(); if (msg) toast('📢 Admin: ' + msg); }
      else if (type === 'boss') { spawnBoss(); if (msg) toast('📢 Admin: ' + msg); }
      else if (type === 'meteor') { var g = Math.max(10, G.derived.stardustPerPress * 20); G.state.stardust += g; G.state.lifetimeStardust += g; burst('☄️', 12); toast('☄️ Meteor shower! +' + fmt(g, notation()) + ' Stardust'); }
      else if (type === 'fever') { G.feverUntil = nowMs() + 15000; recompute(); if (msg) toast('🔥 ' + msg); }
      else if (type === 'gift') { var gid = 'adm-' + (d.at || nowMs()); if (!G.state.giftTree.gifts[gid]) G.state.giftTree.gifts[gid] = { from: d.issuedBy || 'admin', at: d.at || nowMs(), opened: false, value: 5, emoji: '🎁' }; updateBadges(); if (msg) toast('🎁 ' + msg); }
      else if (type === 'refresh') { setTimeout(function () { location.reload(); }, 150); }
      else if (type === 'signout') { setTimeout(function () { S.signOut(); }, 150); }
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
    $('spacebarText').textContent = (u === 'stardust' && unlocked) ? 'SPACEBAR · ✨ STARDUST' : 'SPACEBAR';
  }

  function updateHud() {
    if (!G.state || !G.derived) return;
    var s = G.state, d = G.derived;
    $('bigScore').textContent = f(s.score);
    $('lifeScore').textContent = f(s.lifetimeScore);
    $('statAuto').textContent = f(d.autoCPS);
    $('statManual').textContent = f(d.manualCPS);
    $('statStardust').textContent = f(s.stardust || 0);
    $('statStardustRate').textContent = '+' + f(d.stardustRate) + '/s · press +' + f(d.stardustPerPress);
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
    document.title = f(s.score) + ' ⚡ SPACEBAR CLICKER';
    // golden/boss extras
    if (G.event.boss) updateBossBar();
  }

  function updateCombo() {
    var comboPower = (G.state.comboPowerOverride > 0 ? G.state.comboPowerOverride : 0.5);
    var heat = Math.min(1, G.combo.count / 50);
    var mult = 1 + comboPower * heat;
    $('comboFill').style.width = (heat * 100).toFixed(1) + '%';
    $('comboText').textContent = 'COMBO ×' + mult.toFixed(2) + (G.combo.count > 1 ? ' · ' + G.combo.count + ' taps' : '');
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
      html += '<div class="shopCard locked"><div class="ico">🔒</div><div><h4>' + e.icon + ' ' + esc(L(e)) + '</h4><div class="desc">Locked — reach <b>' + f(e.unlockAt) + '</b> lifetime score to unlock this era. (You have ' + f(G.state.lifetimeScore) + ')</div></div></div>';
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
      var can = !locked && !maxed && cost <= G.state.score && !restriction('lockShop');
      if (G.filterAffordable && !can) return;
      if (G.filterHideMax && maxed) return;
      var share = 0; var totalAuto = d.autoCPSBase || 0;
      if (it.cps > 0 && d.rawAuto > 0) share = Math.min(100, (it.cps * owned / ((d.rawAuto + (d.autoCPSBase - d.rawAuto)) || 1)) * 100);
      var gainTxt = it.mult > 0 ? ('×' + it.mult + ' ALL clicks') : ('+' + f(it.cps) + '/s each');
      var totalGain = it.mult > 0 ? '' : (' · total +' + f(toN(Big.mul(B(it.cps), B(owned)))) + '/s');
      var roi = (it.cps > 0 && cost > 0) ? Big.fmtDuration((cost / Math.max(1e-12, it.cps * (d.autoCPS / Math.max(1e-12, d.autoCPSBase)))) * 1000) : '';
      html += '<div class="shopCard' + (locked ? ' locked' : '') + (maxed ? ' maxed' : '') + (owned > 0 ? ' owned' : '') + '" data-item="' + it.id + '">' +
        '<div class="ico">' + it.icon + '</div><div>' +
        '<h4>' + esc(L(it)) + (owned > 0 ? ' <span class="ownedBadge">×' + owned + '</span>' : '') +
        (bestId === it.id && !locked ? ' <span class="tagBest">BEST ROI</span>' : '') +
        (it.mult > 0 ? ' <span class="rarity rarity-legendary">MULTIPLIER</span>' : '') +
        (locked ? ' <span class="tagLock">🔒 locked</span>' : '') + '</h4>' +
        '<div class="desc">' + (it.mult > 0 ? esc(it.desc || it.descEn || '') : (esc(L({ en: it.descEn, ko: '' })) || '')) + '</div>' +
        '<div class="statRow"><span>+' + esc(gainTxt.replace('+', '')) + '</span><span>total <b>' + (it.mult ? ('×' + Math.pow(it.mult, owned + (can ? 1 : 0))) : ('+' + f(toN(Big.mul(B(it.cps), B(owned))) ) + '/s')) + '</b></span>' +
        (roi ? '<span>ROI <b>' + roi + '</b></span>' : '') + '</div>' +
        '<div class="contribBar" title="Share of your auto CPS"><div style="width:' + share.toFixed(1) + '%"></div></div>' +
        '<button type="button" class="buyBtn" data-buy="' + it.id + '"' + (can ? '' : ' disabled') + '>' +
        (maxed ? 'MAXED (' + owned + ')' : (restriction('lockShop') ? '🔒 Shop locked' : (it.mult > 0 ? 'Buy ×1 — ' : ('Buy ×' + n + ' — ')) + f(cost) + (locked ? ' (locked)' : ''))) + '</button>' +
        '</div></div>';
    });
    list.innerHTML = html;
    $('shopEmpty').classList.toggle('hidden', html !== '');
    var e2 = window.ERA_MAP[era]; var next = window.ERAS[window.ERAS.indexOf(e2) + 1];
    $('earaProgress').textContent = next ? ('· next era ' + next.icon + ' ' + L(next) + ' at ' + f(next.unlockAt)) : '· final era';
  }

  function updateBuyButtons() {
    // cheap pass: keep disabled state in sync with affordability between renders
    var list = $('shopList'); if (!list) return;
    var btns = list.querySelectorAll('.buyBtn[data-buy]');
    if (!btns.length) return;
    var d = G.derived; if (!d) return;
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i]; var id = b.getAttribute('data-buy'); var it = window.CATALOG_MAP[id]; if (!it) continue;
      if (b.disabled && b.textContent.indexOf('MAXED') >= 0) continue;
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
      var can = own < max && price <= G.state.score && !restriction('lockShop');
      html += '<div class="shopCard" data-custom="' + esc(def.id) + '">' +
        '<div class="ico">' + esc(def.emoji || '✨') + '</div><div>' +
        '<h4>' + esc(def.name) + ' <span class="badgeSale">판매 중 · FOR SALE</span> <span class="rarity rarity-' + esc(def.rarity || 'common') + '">' + esc(def.rarity || 'common') + '</span>' + (own > 0 ? ' <span class="ownedBadge">×' + own + '</span>' : '') + '</h4>' +
        '<div class="desc">' + esc(def.description || '') + '</div>' +
        '<div class="statRow">' + customStatsHtml(def) + '</div>' +
        '<button type="button" class="buyBtn" data-buy-custom="' + esc(def.id) + '"' + (can ? '' : ' disabled') + '>' + (own >= max ? 'MAXED (' + own + '/' + max + ')' : 'Buy — ' + f(price) + (own > 0 ? ' · ' + own + '/' + max : '')) + '</button>' +
        '</div></div>';
    });
    // assigned items
    Object.keys(G.assigned || {}).forEach(function (id) {
      var a = G.assigned[id]; if (!a || a.deleted === true) return;
      var def = G.customDefs[id]; if (!def || def.deleted === true) return;
      if (a.source === 'assign' || def.mode === 'assigned' || def.mode === 'sale') {
        html += '<div class="shopCard" data-custom="' + esc(id) + '">' +
          '<div class="ico">' + esc(def.emoji || '✨') + '</div><div>' +
          '<h4>' + esc(def.name) + ' <span class="badgeAssigned">할당됨 · ASSIGNED</span> <span class="rarity rarity-' + esc(def.rarity || 'common') + '">' + esc(def.rarity || 'common') + '</span> <span class="ownedBadge">×' + a.count + '</span></h4>' +
          '<div class="desc">' + esc(def.description || '') + '</div>' +
          '<div class="statRow">' + customStatsHtml(def, a.count) + '</div>' +
          '<div class="statRow"><span>Granted by <b>' + esc(a.grantedBy || 'admin') + '</b> · ' + new Date(a.grantedAt || nowMs()).toLocaleDateString() + '</span></div>' +
          '</div></div>';
      }
    });
    list.innerHTML = html;
    $('customEmpty').classList.toggle('hidden', html !== '');
  }
  function customStatsHtml(def, count) {
    var c = count || 1;
    var parts = [];
    if (def.manualCpsFlat || def.manualCpsPct) parts.push('Manual: <b>+' + f((def.manualCpsFlat || 0) * c) + '</b>' + (def.manualCpsPct ? ' & <b>+' + (def.manualCpsPct * c) + '%</b>' : ''));
    if (def.autoCpsFlat || def.autoCpsPct) parts.push('Auto: <b>+' + f((def.autoCpsFlat || 0) * c) + '/s</b>' + (def.autoCpsPct ? ' & <b>+' + (def.autoCpsPct * c) + '%</b>' : ''));
    if (!parts.length) parts.push('No CPS bonus');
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
      var can = !maxed && cost <= cur && !restriction('lockShop');
      var effect = '';
      if (u.id === 'resonance') effect = 'Home CPS ×' + C.resonanceMult(lvl).toFixed(3) + ' → ×' + C.resonanceMult(Math.min(u.max, lvl + 1)).toFixed(3);
      else if (u.id === 'hyperdrive') effect = 'Stardust gens ×' + C.hyperdriveMult(lvl).toFixed(3) + ' → ×' + C.hyperdriveMult(Math.min(u.max, lvl + 1)).toFixed(3);
      else if (u.id === 'tap') effect = 'Stardust per press ×' + Math.pow(2, lvl) + ' → ×' + Math.pow(2, Math.min(u.max, lvl + 1));
      else if (u.id === 'lens') effect = 'Press collects ' + lvl + '% → ' + Math.min(u.max, lvl + 1) + '% of /s';
      else if (u.id === 'forge') effect = 'Stardust output +' + (lvl * 5) + '% → +' + (Math.min(u.max, lvl + 1) * 5) + '%';
      upHtml += '<div class="shopCard' + (lvl > 0 ? ' owned' : '') + '">' +
        '<div class="ico">' + u.icon + '</div><div><h4>' + esc(L(u)) + ' <span class="ownedBadge">Lv.' + lvl + '/' + u.max + '</span></h4>' +
        '<div class="desc">' + esc(u.descEn) + '</div><div class="statRow"><span>' + effect + '</span></div>' +
        '<button type="button" class="buyBtn" data-buy-upgrade="' + u.id + '"' + (can ? '' : ' disabled') + '>' + (maxed ? 'MAX' : 'Buy — ' + f(cost) + (u.currency === 'score' ? ' pts' : ' ✨')) + '</button></div></div>';
    });
    $('stardustUpgrades').innerHTML = upHtml;
    var gHtml = '';
    window.STARDUST_GENS.forEach(function (g) {
      var n = G.state.stardustOwned[g.id] || 0;
      var cost = genCost(g, n);
      var can = cost <= G.state.stardust && !restriction('lockShop');
      gHtml += '<div class="shopCard' + (n > 0 ? ' owned' : '') + '"><div class="ico">' + g.icon + '</div><div>' +
        '<h4>' + esc(L(g)) + (n > 0 ? ' <span class="ownedBadge">×' + n + '</span>' : '') + '</h4>' +
        '<div class="desc">+' + f(g.rate) + ' Stardust/s each' + (n > 0 ? ' · total +' + f(g.rate * n) + '/s' : '') + '</div>' +
        '<div class="statRow"><span>×2 output at ' + (n + 10) + ' owned</span></div>' +
        '<button type="button" class="buyBtn" data-buy-gen="' + g.id + '"' + (can ? '' : ' disabled') + '>Buy — ' + f(cost) + ' ✨</button></div></div>';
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
      beep('claim'); toast('📜 Claimed: ' + L(tk) + ' (' + rewardText(tk.rewardType, tk.rewardValue) + ')', 'ok');
    } else {
      var t = window.TASKS_MAP[id] || (G.customTasks || {})[id];
      if (!t || !customTaskClaimReady(t)) return false;
      G.state.tasks[id] = { count: 1, lastClaimedAt: nowMs(), claimed: 1 };
      applyTaskReward(t.rewardType, t.rewardValue, null);
      beep('claim'); toast('📜 Claimed: ' + t.name + ' (' + rewardText(t.rewardType, t.rewardValue) + ')', 'ok');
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
    if (type === 'score') return '+' + f(value) + ' pts';
    if (type === 'stardust') return '+' + f(value) + ' ✨';
    if (type === 'eventCurrency') return '+' + value + ' 🍬';
    if (type === 'cps_bonus') return '+' + Math.round(value * 100) + '% CPS (permanent)';
    if (type === 'theme') return 'theme';
    return String(value);
  }
  function claimAllTasks() {
    var n = 0; claimableTasks().slice().forEach(function (id) { if (claimTask(id)) n++; });
    if (n === 0) toast('Nothing to claim yet');
    return n;
  }

  /* ══════════════════════════════════════════════════════════════════════
     THEMES
     ══════════════════════════════════════════════════════════════════════ */
  function themeOwned(id) { var th = window.THEMES_MAP[id]; if (!th) return false; if (th.source === 'default') return true; return !!(G.state.themes.owned && G.state.themes.owned[id]); }
  function themeBonusOf(th) { return (G.econ && G.econ.themeBonus && typeof G.econ.themeBonus[th.id] === 'number') ? G.econ.themeBonus[th.id] : (th.bonus || 0); }
  function equipTheme(id) {
    if (restriction('lockThemes')) { toast('🔒 Themes are locked by an admin for your account.', 'warn'); return false; }
    if (!themeOwned(id)) { toast('Buy or unlock this theme first', 'warn'); return false; }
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
    toast('🎨 Bought theme: ' + L(th), 'ok');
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
    toast('🎁 Opened gift from ' + g.from + ': +' + f(bonus) + ' (' + g.value + '% of your score)', 'ok');
    if (G.modal === 'gifts') renderModalBody();
    return true;
  }

  /* ══════════════════════════════════════════════════════════════════════
     DATA PAGE — export / import / rollback / reset code / settings
     ══════════════════════════════════════════════════════════════════════ */
  function doExport() {
    if (restriction('lockExport')) { toast('🔒 Save export is locked by an admin for your account.', 'warn'); return ''; }
    var s = M.exportSave(G.state);
    try { navigator.clipboard.writeText(s); } catch (e) {}
    S.logAccess(G.user && G.user.uid, G.user && G.user.email, G.role, 'export', 'save exported', G.ip, deviceStr());
    return s;
  }
  function doImport(text) {
    var r = M.importSave(text);
    if (!r.ok) { toast('Import failed: ' + r.error, 'err', 3600); return r; }
    G.backupSlot = JSON.parse(JSON.stringify(G.state));
    G.state = r.state; G.state.device = deviceObj(); G.state.ip = G.ip || '';
    recompute(); applyTheme(); renderAll(); saveLocal();
    toast('Save imported' + (r.warnings && r.warnings.length ? ' (' + r.warnings.join('; ') + ')' : ''), 'ok', 3600);
    if (G.modal === 'data') renderModalBody();
    return r;
  }
  function rollbackBackup() {
    if (!G.backupSlot) { toast('No rollback backup yet', 'warn'); return false; }
    var cur = JSON.parse(JSON.stringify(G.state));
    G.state = M.normalizeState(G.backupSlot); G.backupSlot = cur;
    recompute(); applyTheme(); renderAll(); saveLocal();
    toast('↩️ Rolled back to the 1-slot backup (current state saved as the new backup)', 'ok');
    if (G.modal === 'data') renderModalBody();
    return true;
  }
  function setResetCode(code) {
    code = String(code || '').trim(); if (code.length < 4) { toast('Reset code must be at least 4 characters', 'warn'); return false; }
    G.state.resetCodeHash = M.resetCodeHash(code); G.state.resetLockUntil = 0; saveLocal();
    toast('🛡️ Reset code set (making or typing a code never erases progress)', 'ok');
    if (G.modal === 'data') renderModalBody(); return true;
  }
  function enterResetCode(code) {
    var h = M.resetCodeHash(String(code || '').trim());
    if (G.state.resetCodeHash && h === G.state.resetCodeHash) { G.resetCodeOkUntil = nowMs() + 5 * 60000; toast('✅ Reset code accepted for 5 minutes', 'ok'); if (G.modal === 'data') renderModalBody(); return true; }
    toast('❌ Wrong reset code', 'err'); return false;
  }
  function requestForgotReset() {
    G.state.resetLockUntil = nowMs() + 30 * 60000; saveLocal();
    toast('⏳ Forgot your code? Erase will be available after a 30-minute wait.', 'warn', 3600);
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
    toast('🗑️ Progress erased. A safety backup was kept (Rollback restores it).', 'warn', 3600);
    if (G.modal === 'data') renderModalBody();
    return true;
  }

  function setSetting(key, value) {
    if (key === 'lowPower') { applyLowPower(!!value); }
    else if (key === 'i18n') { G.state.settings.i18n = value === 'ko' ? 'ko' : 'en'; applyI18n(); }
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
  function renderTasksModal() {
    var tab = G.tabs.tasks || 'regular';
    var tabs = [['regular', 'Regular'], ['limited', 'Limited'], ['repeatable', 'Repeatable']];
    var html = '<div class="tabs">' + tabs.map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-task-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('') +
      '<button type="button" class="btn small btn-primary" id="btnClaimAll" style="margin-left:auto">Claim All</button></div>';
    var list = window.TASKS.filter(function (tk) { return tk.category === tab && (taskAvailable(tk) || (G.state.tasks[tk.id] && G.state.tasks[tk.id].claimed >= 1)); });
    if (!list.length) html += '<p class="muted">No tasks in this tab yet.</p>';
    list.forEach(function (tk) {
      var st = taskState(tk); var pr = M.taskProgress(tk, G.state, G.derived, G.session);
      var ready = taskClaimReady(tk);
      var cd = taskCooldownLeft(tk);
      var claimedOnce = st.claimed >= 1 && tk.category !== 'repeatable';
      var btn = '';
      if (tk.category === 'repeatable') btn = '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + tk.id + '"' + (ready ? '' : ' disabled') + '>' + (cd > 0 ? 'Next in ' + Big.fmtClock(cd) : (ready ? 'Claim' : 'Claim')) + '</button>';
      else if (claimedOnce) btn = '<button type="button" class="btn small" disabled>Claimed</button>';
      else btn = '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + tk.id + '"' + (ready ? '' : ' disabled') + '>' + (ready ? 'Claim Now!' : (pr.ratio * 100).toFixed(0) + '%') + '</button>';
      html += '<div class="taskRow"><div class="tIco">' + tk.icon + '</div><div class="tMain"><div class="tName">' + esc(L(tk)) + (tk.expiresAt ? ' <span class="pill">⏳ limited</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(tk.goalType.replace(/([A-Z])/g, ' $1')) + ' ' + f(pr.value) + ' / ' + f(pr.goal) + ' · Reward: ' + esc(rewardText(tk.rewardType, tk.rewardValue)) + '</div>' +
        '<div class="progBar"><div style="width:' + (pr.ratio * 100).toFixed(1) + '%"></div></div></div>' + btn + '</div>';
    });
    // admin-created custom tasks
    var cts = Object.keys(G.customTasks || {}).map(function (k) { return G.customTasks[k]; }).filter(function (t) { return t && t.deleted !== true && t.active !== false; });
    if (cts.length) {
      html += '<h4>✨ Admin Tasks</h4>';
      cts.forEach(function (t) {
        var st = taskState(t); var ready = customTaskClaimReady(t);
        var prog = Math.min(1, G.state.lifetimeScore / Math.max(1, t.target || 1));
        html += '<div class="taskRow"><div class="tIco">' + esc(t.icon || '🏁') + '</div><div class="tMain"><div class="tName">' + esc(t.name) + (t.kind === 'tournament' ? ' <span class="pill">🏆 tournament</span>' : '') + '</div>' +
          '<div class="tDesc">' + esc(t.description || '') + ' · target ' + f(t.target) + ' · Reward: ' + esc(rewardText(t.rewardType, t.rewardValue)) + '</div>' +
          '<div class="progBar"><div style="width:' + (prog * 100).toFixed(1) + '%"></div></div></div>' +
          '<button type="button" class="btn small ' + (ready ? 'btn-primary' : '') + '" data-claim="' + esc(t.id) + '"' + (ready ? '' : ' disabled') + '>' + (st.claimed >= 1 ? 'Claimed' : (ready ? 'Claim' : (prog * 100).toFixed(0) + '%')) + '</button></div>';
      });
    }
    $('modalBody').innerHTML = html;
  }

  /* themes modal */
  function renderThemesModal() {
    var tab = G.tabs.themes || 'owned';
    var tabs = [['owned', 'Owned'], ['shop', 'Purchasable'], ['task', 'Task Rewards'], ['admin', 'Admin']];
    var html = '<div class="tabs">' + tabs.map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-theme-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<p class="muted" style="font-size:12px">✶ CPS bonuses are active only while the theme is equipped.</p>';
    var list = window.THEMES.filter(function (th) {
      if (tab === 'owned') return themeOwned(th.id);
      if (tab === 'shop') return th.source === 'shop';
      if (tab === 'task') return th.source === 'task';
      if (tab === 'admin') return th.source === 'admin';
      return false;
    });
    if (!list.length) html += '<p class="muted">No themes here yet.</p>';
    list.forEach(function (th) {
      var owned = themeOwned(th.id); var eq = G.state.themes.equipped === th.id;
      var bonus = themeBonusOf(th);
      var v = th.vars; var sw = 'background:linear-gradient(135deg,' + v.bg1 + ',' + v.bg2 + ');border:2px solid ' + v.accent + ';';
      var action = '';
      if (eq) action = '<span class="pill">✓ Equipped</span>';
      else if (owned) action = '<button type="button" class="btn small btn-primary" data-equip-theme="' + th.id + '">Equip</button>';
      else if (th.source === 'shop') {
        var cur = th.currency === 'stardust' ? G.state.stardust : G.state.score;
        action = '<button type="button" class="btn small btn-primary" data-buy-theme="' + th.id + '"' + (cur >= th.cost ? '' : ' disabled') + '>Buy — ' + f(th.cost) + (th.currency === 'stardust' ? ' ✨' : '') + '</button>';
      } else if (th.source === 'task') action = '<a class="btn small" data-open="tasks">View Tasks</a>';
      else action = '<span class="pill">Admin only</span>';
      html += '<div class="themeRow' + (eq ? ' equippedRow' : '') + '"><div class="tIco" style="border-radius:12px;' + sw + 'width:46px;height:40px"></div>' +
        '<div class="tMain"><div class="tName">' + th.icon + ' ' + esc(L(th)) + ' <span class="pill">+' + Math.round(bonus * 100) + '% CPS</span></div>' +
        '<div class="tDesc">' + esc(th.descEn || themeDesc(th)) + '</div></div>' + action + '</div>';
    });
    $('modalBody').innerHTML = html;
  }
  function themeDesc(th) { return th.descEn || (th.id === 'default' ? 'Your starting room.' : (th.en + ' theme — cosmetic background & spacebar skin.')); }

  /* epics modal */
  function renderEpicsModal() {
    var html = '<p class="muted" style="font-size:12.5px">🏆 <b>Epic Trophy Shelf</b> — one-time milestone purchases. Each is permanent (kept through Prestige) and multiplies ALL CPS forever.</p>';
    window.EPICS.forEach(function (e) {
      var got = G.state.epics[e.id]; var can = !got && e.cost <= G.state.score;
      html += '<div class="epicRow"><div class="eIco">' + e.icon + '</div><div class="eMain"><div class="tName">' + esc(L(e)) + ' <span class="pill">×' + e.mult + ' ALL CPS</span>' + (got ? ' <span class="pill pill-gold">UNLOCKED ' + new Date(got).toLocaleDateString() + '</span>' : '') + '</div>' +
        '<div class="tDesc">' + esc(e.desc) + '</div></div>' +
        (got ? '' : '<button type="button" class="btn small ' + (can ? 'btn-gold' : '') + '" data-buy-epic="' + e.id + '"' + (can ? '' : ' disabled') + '>Buy — ' + f(e.cost) + '</button>') + '</div>';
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
      tile('Session Score', f(G.session.sessionScore)) + tile('Lifetime Score', f(s.lifetimeScore)) + tile('Score (current)', f(s.score)) +
      tile('Session Clicks', String(G.session.clicks)) + tile('Lifetime Clicks', String(s.totalManualClicks)) +
      tile('Peak Manual CPS', f(s.peakManualCPS)) + tile('Best 10s Burst CPS', f(s.best10sBurstCPS)) +
      tile('Average CPS (session)', f(G.session.sessionScore / sessSec)) + tile('Playtime', Big.fmtDuration(s.playtimeSeconds * 1000)) + tile('Prestiges', String(s.prestiges || 0)) +
      '</div><h4>📈 Lifetime score trend</h4>' + sparkline() +
      '<h4>🏆 Speedrun Goals <span class="muted" style="font-weight:400;font-size:12px">— PB splits (playtime at first reach)</span></h4>' +
      '<table class="runTable"><thead><tr><th>Score</th><th class="num">PB split</th><th class="num">Live</th></tr></thead><tbody>';
    window.SPEEDRUN_GOALS.forEach(function (g) {
      var pb = s.splits[g.key]; var reached = s.lifetimeScore >= g.value;
      html += '<tr><td>' + g.key + (g.target ? ' <span class="pill pill-gold">1h target</span>' : '') + '</td><td class="num">' + (pb ? Big.fmtDuration(pb) : '—') + '</td><td class="num">' + (reached ? '✓' : ((s.lifetimeScore / g.value * 100).toFixed(1) + '%')) + '</td></tr>';
    });
    html += '</tbody></table>';
    // achievements
    html += '<h4>🎖️ Achievements (' + Object.keys(s.achievements || {}).length + '/' + window.ACHIEVEMENTS.length + ')</h4>';
    window.ACHIEVEMENTS.forEach(function (a) {
      var got = !!s.achievements[a.id]; var val = M.taskValue(a.type, s, d, G.session); var ratio = Math.max(0, Math.min(1, val / a.value));
      html += '<div class="achRow' + (got ? '' : ' locked') + '"><span>' + a.icon + '</span><span style="flex:1">' + esc(L(a)) + ' — ' + a.type + ' ' + f(val) + '/' + f(a.value) + '</span>' + (got ? '<span class="pill">✓ ' + new Date(s.achievements[a.id]).toLocaleDateString() + '</span>' : '<div class="progBar" style="width:120px"><div style="width:' + (ratio * 100) + '%"></div></div>') + '</div>';
    });
    // run log
    var runs = Object.keys(s.runs || {}).map(function (k) { return s.runs[k]; }).sort(function (a, b) { return b.at - a.at; }).slice(0, 10);
    html += '<h4>🗂️ Run log</h4>' + (runs.length ? '<table class="runTable"><thead><tr><th>When</th><th class="num">Score</th><th class="num">CPS</th><th>Mode</th></tr></thead><tbody>' + runs.map(function (r) { return '<tr><td>' + new Date(r.at).toLocaleString() + '</td><td class="num">' + f(r.score) + '</td><td class="num">' + f(r.cps) + '</td><td>' + esc(r.mode) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No runs logged yet (logged every 5 min and on Prestige).</p>');
    // benchmark
    html += '<h4>🌍 Global benchmark</h4><table class="runTable"><thead><tr><th>Milestone</th><th>Your position</th></tr></thead><tbody>' +
      [[1e3, 'Beginner'], [1e6, 'Investor'], [1e9, 'Tycoon'], [1e12, 'Mogul'], [1e15, 'Magnate'], [1e18, 'Cosmic player'], [1e21, 'Stardust pioneer'], [1e24, 'Deep-sea legend']].map(function (x) {
        return '<tr><td>' + f(x[0]) + ' · ' + x[1] + '</td><td>' + (s.lifetimeScore >= x[0] ? '✅ reached' : '🔒 ' + ((s.lifetimeScore / x[0]) * 100).toFixed(2) + '%') + '</td></tr>';
      }).join('') + '</tbody></table>';
    // share card
    var top = window.CATALOG.filter(function (c) { return (s.owned[c.id] || 0) > 0; }).sort(function (a, b) { return (b.cps * (s.owned[b.id] || 0)) - (a.cps * (s.owned[a.id] || 0)); })[0];
    var shareTxt = '⌨️ SPACEBAR CLICKER — ' + ((G.profile && G.profile.displayName) || 'Player') + '\nLifetime: ' + f(s.lifetimeScore) + ' · Auto CPS: ' + f(d.autoCPS) + ' · Manual CPS: ' + f(d.manualCPS) + '\nEpics: ' + d.epicsCount + '/9 · Prestiges: ' + (s.prestiges || 0) + ' · Stardust: ' + f(s.stardust || 0) + '\nFavorite helper: ' + (top ? (top.icon + ' ' + L(top) + ' ×' + s.owned[top.id]) : '—') + '\nClicker_Game challenge code: ' + btoa(JSON.stringify({ u: (G.profile && G.profile.displayName) || 'Player', l: s.lifetimeScore, s: s.stardust || 0 })).replace(/=+$/, '');
    html += '<h4>📤 Shareable summary card</h4><textarea readonly id="shareCard" rows="6" style="font-size:12px">' + esc(shareTxt) + '</textarea>' +
      '<button type="button" class="btn small btn-primary" id="btnCopyShare" style="margin-top:6px">Copy summary</button>';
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
  function renderDataModal() {
    var s = G.state;
    var exportStr = M.exportSave(s);
    var lowPower = s.settings.lowPower;
    var lockLeft = resetLockRemaining();
    var canErase = canEraseNow();
    var html = '<h4>☁️ Periodic RTDB activity sync</h4>' +
      '<div class="kv"><p>Every <b>' + G.saveInterval + ' s</b> your activity snapshot is written to <code>saves/' + esc((G.user && G.user.uid) || 'guest') + '</code> (set live by the admin: <code>settings/saveIntervalSec</code>).<br>' +
      'Last saved: <b>' + (G.lastSavedOkAt ? new Date(G.lastSavedOkAt).toLocaleTimeString() : '—') + '</b> · Status: <span id="dataSyncState">' + ($('syncStatus') ? esc($('syncStatus').textContent) : '') + '</span></div>' +
      '<button type="button" class="btn small btn-primary" id="btnDataSyncNow" style="margin:6px 0 4px">⟳ Sync now</button>' +
      '<div id="dataSyncMsg" class="muted" style="font-size:12px;min-height:16px"></div>';

    html += '<h4>📦 Export</h4><textarea id="dataExportText" readonly rows="4" style="font-size:11px">' + esc(exportStr) + '</textarea>' +
      '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn small btn-primary" id="btnDataCopyExport">Copy export</button>' +
      '<button type="button" class="btn small" id="btnDataDownload">Download .json</button></div>';

    html += '<h4>📥 Import <span class="muted" style="font-weight:400;font-size:12px">(schema-validated, checksum verified)</span></h4>' +
      '<textarea id="dataImportText" rows="3" placeholder="Paste a CLICKER1 export or raw save JSON…" style="font-size:11px"></textarea>' +
      '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn small btn-primary" id="btnDataImport">Validate & Import</button>' +
      '<button type="button" class="btn small" id="btnDataRollback"' + (G.backupSlot ? '' : ' disabled') + '>↩ Rollback 1-slot backup</button></div>' +
      '<div id="dataImportMsg" class="muted" style="font-size:12px;min-height:16px"></div>';

    html += '<h4>🔑 Reset Code Protection</h4><div class="kv"><p>' +
      (s.resetCodeHash ? 'Status: <b>🔒 Protected</b> — a reset code is set. Making or typing a code never erases progress.' : 'Status: <b>🪪 Not protected</b> — set a reset code to protect your save.') +
      '</p></div><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
      '<input type="password" id="resetCodeInput" class="codeInput" placeholder="Reset code (4+ chars)" style="max-width:220px">' +
      '<button type="button" class="btn small" id="btnSetResetCode">Set code</button>' +
      '<button type="button" class="btn small" id="btnEnterResetCode">Enter code</button></div>' +
      '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
      '<button type="button" class="btn small" id="btnForgotReset">Forgot code?</button>' +
      '<button type="button" class="btn small btn-danger" id="btnHoldErase"' + (canErase ? '' : ' disabled') + '>Hold 2s to erase all progress</button>' +
      '<span id="eraseLockMsg" class="muted" style="font-size:12px">' + (!s.resetCodeHash ? '' : (lockLeft > 0 ? ('Forgot-code wait: ' + Big.fmtClock(lockLeft)) : (canErase ? 'Code verified — you may erase.' : 'Enter your reset code or choose "Forgot code?" (30-min wait).'))) + '</span></div>';

    html += '<h4>⚙️ Settings</h4><div class="statGrid">' +
      '<div class="statTile"><div class="k">Low-power / Chromebook</div><label class="chk"><input type="checkbox" id="chkLowPower"' + (lowPower ? ' checked' : '') + '> reduced effects (250ms tick)</label></div>' +
      '<div class="statTile"><div class="k">Notation</div><select id="selNotation"><option value="short"' + (s.settings.notation === 'short' ? ' selected' : '') + '>Short (1.23M)</option><option value="sci"' + (s.settings.notation === 'sci' ? ' selected' : '') + '>Scientific (1.23e6)</option><option value="full"' + (s.settings.notation === 'full' ? ' selected' : '') + '>Full (1,234,567)</option></select></div>' +
      '<div class="statTile"><div class="k">Sound</div><select id="selSound">' + ['thock', 'click', 'retro', 'silent'].map(function (x) { return '<option value="' + x + '"' + (s.settings.sound === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
      '<div class="statTile"><div class="k">Language</div><select id="selLang"><option value="en"' + (lang() === 'en' ? ' selected' : '') + '>English</option><option value="ko"' + (lang() === 'ko' ? ' selected' : '') + '>한국어</option></select></div>' +
      '<div class="statTile"><div class="k">Trigger key</div><input type="text" id="inputKeybind" value="' + esc(s.settings.keybind) + '" maxlength="20"></div>' +
      '<div class="statTile"><div class="k">Effects</div><label class="chk"><input type="checkbox" id="chkParticles"' + (s.settings.particles ? ' checked' : '') + '> particles</label><label class="chk"><input type="checkbox" id="chkHaptics"' + (s.settings.haptics ? ' checked' : '') + '> haptics</label></div>' +
      '</div>';
    html += '<h4>📝 Changelog</h4><button type="button" class="btn small" data-open="changelog">Open changelog (v1.0.0)</button>';
    $('modalBody').innerHTML = html;
    wireDataModal();
  }
  function renderDataDynamicBits() {
    var lockLeft = resetLockRemaining();
    var m = $('eraseLockMsg'); var btn = $('btnHoldErase');
    if (m) m.textContent = !G.state.resetCodeHash ? '' : (lockLeft > 0 ? ('Forgot-code wait: ' + Big.fmtClock(lockLeft)) : (canEraseNow() ? 'Code verified — you may erase.' : 'Enter your reset code or choose "Forgot code?" (30-min wait).'));
    if (btn) btn.disabled = !canEraseNow();
  }
  function wireDataModal() {
    var g = function (id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); };
    g('btnDataSyncNow', 'click', async function () { var r = await doSync('manual'); var m = $('dataSyncMsg'); if (m) m.textContent = r.ok ? 'Synced ✓' : ('Sync failed: ' + (r.error || r.reason || '')); });
    g('btnDataCopyExport', 'click', function () { try { navigator.clipboard.writeText(M.exportSave(G.state)); } catch (e) {} toast('Export copied', 'ok'); });
    g('btnDataDownload', 'click', function () {
      var blob = new Blob([M.exportSave(G.state)], { type: 'application/json' }); var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'clicker-game-save.json'; document.body.appendChild(a); a.click(); a.remove();
    });
    g('btnDataImport', 'click', function () { var t = $('dataImportText'); var r = doImport(t ? t.value : ''); var m = $('dataImportMsg'); if (m) m.textContent = r.ok ? 'Imported ✓ (backup slot replaced)' : ('✗ ' + r.error); });
    g('btnDataRollback', 'click', function () { rollbackBackup(); });
    g('btnSetResetCode', 'click', function () { setResetCode($('resetCodeInput') ? $('resetCodeInput').value : ''); });
    g('btnEnterResetCode', 'click', function () { enterResetCode($('resetCodeInput') ? $('resetCodeInput').value : ''); });
    g('btnForgotReset', 'click', function () { requestForgotReset(); });
    var holdBtn = $('btnHoldErase');
    if (holdBtn) {
      var holdTimer = null, startAt = 0;
      var cancel = function () { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } holdBtn.textContent = 'Hold 2s to erase all progress'; holdBtn.dataset.holding = ''; };
      holdBtn.addEventListener('pointerdown', function () {
        if (holdBtn.disabled) return;
        holdBtn.dataset.holding = '1'; startAt = nowMs(); holdBtn.textContent = 'Keep holding… 2';
        var tickTxt = setInterval(function () { if (!holdTimer) { clearInterval(tickTxt); return; } var left = 2000 - (nowMs() - startAt); holdBtn.textContent = 'Keep holding… ' + Math.max(1, Math.ceil(left / 1000)); }, 200);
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
    var html = '<p class="muted" style="font-size:12.5px">Public leaderboard (hidden / DQ / flagged entries are excluded). Updated on every RTDB sync.</p>';
    if (!rows.length) html += '<p class="muted">No scores yet — be the first!</p>';
    rows.slice(0, 50).forEach(function (e, i) {
      html += '<div class="boardRow' + (e.uid === myUid ? ' me' : '') + '"><div class="rank">' + (e.pinned ? '📌' : '#' + (i + 1)) + '</div><div class="bName">' + esc(e.name || 'player') + '</div><div class="muted" style="font-size:12px">' + f(e.lifetimeScore || e.score) + '</div></div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* gifts modal */
  function renderGiftsModal() {
    var gifts = G.state.giftTree.gifts || {}; var ids = Object.keys(gifts);
    var html = '<p class="muted" style="font-size:12.5px">Gift Tree — holds up to ' + G.state.giftTree.cap + ' gifts. Open one for +value% of your current score.</p>';
    if (!ids.length) html += '<p class="muted">No gifts yet. Friends and the admin can send you one.</p>';
    ids.forEach(function (id) {
      var g = gifts[id];
      html += '<div class="giftRow"><div class="tIco">' + esc(g.emoji || '🎁') + '</div><div class="tMain"><div class="tName">Gift from ' + esc(g.from || 'admin') + ' · +' + g.value + '% score</div><div class="tDesc">' + new Date(g.at || 0).toLocaleString() + '</div></div>' +
        (g.opened ? '<span class="pill">✓ opened</span>' : '<button type="button" class="btn small btn-primary" data-open-gift="' + esc(id) + '">Open</button>') + '</div>';
    });
    $('modalBody').innerHTML = html;
  }

  /* prestige modal */
  function renderPrestigeModal() {
    var s = G.state; var ready = prestigeReady();
    var html = '<div class="kv"><p><b>♾️ Prestige Preview</b></p>' +
      '<p>Current prestige level: <b>' + (s.prestiges || 0) + '</b> → next: <b>' + ((s.prestiges || 0) + 1) + '</b><br>' +
      'Requirement: lifetime score ≥ <b>' + f(C.prestigeReq(s.prestiges)) + '</b> (you have ' + f(s.lifetimeScore) + ')<br>' +
      'Permanent CPS bonus after this Prestige: <b>×' + (1 + 0.25 * ((s.prestiges || 0) + 1)).toFixed(2) + '</b> (currently ×' + (1 + 0.25 * (s.prestiges || 0)).toFixed(2) + ')<br>' +
      'Stardust bonus: <b>+' + (25 * ((s.prestiges || 0) + 1)) + ' ✨</b></p>' +
      '<p><b>Kept:</b> Epics 🏆, Themes 🎨, Achievements 🎖️, Admin-assigned custom items ✨, Tasks, Stardust & its upgrades, Splits, Streak.<br>' +
      '<b>Reset:</b> Score, regular item counts, Stardust generators, current universe → Home.</p></div>' +
      '<button type="button" class="btn btn-gold btn-block" id="btnDoPrestige"' + (ready ? '' : ' disabled') + '>' + (ready ? '♾️ Prestige now — enter Prestige #' + ((s.prestiges || 0) + 1) : '🔒 Not ready — need ' + f(C.prestigeReq(s.prestiges))) + '</button>';
    $('modalBody').innerHTML = html;
    var b = $('btnDoPrestige'); if (b) b.addEventListener('click', function () { applyPrestige(); });
  }
  function renderPrestigeDynamic() {}

  /* changelog modal */
  function renderChangelogModal() {
    var html = '';
    window.CHANGELOG.forEach(function (c) {
      html += '<h4>v' + c.v + ' <span class="muted" style="font-weight:400">— ' + c.at + '</span></h4><ul>' + c.items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>';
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
      var signup = !$('authName').classList.contains('hidden');
      if (!email || !pw) return;
      authMsg('');
      try {
        if (signup) {
          var cred = await S.signUp(email, pw);
          if (cred && cred.user && $('authName').value.trim()) {
            try { await S.update({ ['users/' + cred.user.uid + '/displayName']: $('authName').value.trim().slice(0, 30) }); } catch (e2) {}
          }
        } else {
          await S.signIn(email, pw);
        }
      } catch (e) {
        var m = (e && e.code ? e.code : '') + ' ' + (e && e.message ? e.message : '');
        if (/invalid-credential|wrong-password|user-not-found/.test(m)) authMsg('Wrong email or password.');
        else if (/email-already-in-use/.test(m)) authMsg('That email already has an account — try signing in.');
        else if (/weak-password/.test(m)) authMsg('Password must be at least 6 characters.');
        else authMsg('Sign-in failed: ' + m);
      }
    });
    $('btnToggleSignup').addEventListener('click', function () {
      var nameEl = $('authName'); var toSignup = nameEl.classList.contains('hidden');
      nameEl.classList.toggle('hidden', !toSignup);
      $('authSubmit').textContent = toSignup ? t('signUp') : t('signIn');
      $('authSwitchText').textContent = toSignup ? 'Already have an account?' : 'New here?';
      $('btnToggleSignup').textContent = toSignup ? 'Sign in instead' : 'Create an account';
    });
    $('btnSignOut').addEventListener('click', function () { saveLocal(); if (G.user) doSync('logout'); S.signOut(); });
    $('btnStatusSignOut').addEventListener('click', function () { S.signOut(); });
    $('btnStatusCheck').addEventListener('click', function () { location.reload(); });
    $('btnLang').addEventListener('click', function () { setSetting('i18n', lang() === 'ko' ? 'en' : 'ko'); if (G.modal) renderModalBody(); });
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
    $('btnSyncNow').addEventListener('click', function () { doSync('manual').then(function (r) { if (r.ok) toast('☁️ Synced', 'ok'); }); });
    $('btnUniHome').addEventListener('click', function () { switchUniverse('home'); });
    $('btnUniStardust').addEventListener('click', function () { switchUniverse('stardust'); });

    // tool buttons
    $('btnTasks').addEventListener('click', function () { openModal('tasks', '📜 Tasks & Quests'); renderTasksModal(); });
    $('btnThemes').addEventListener('click', function () { openModal('themes', '🎨 Themes — Extra Shop'); renderThemesModal(); });
    $('btnEpics').addEventListener('click', function () { openModal('epics', '🏆 Epic Trophy Shelf'); renderEpicsModal(); });
    $('btnStats').addEventListener('click', function () { openModal('stats', '📊 Statistics'); renderStatsModal(); });
    $('btnData').addEventListener('click', function () { openModal('data', '🛡️ Data & Save Protection'); renderDataModal(); });
    $('btnBoard').addEventListener('click', function () { openModal('board', '🏆 Leaderboard'); renderBoardModal(); });
    $('btnGifts').addEventListener('click', function () { openModal('gifts', '🎁 Gift Tree'); renderGiftsModal(); });
    $('btnChangelog').addEventListener('click', function () { openModal('changelog', '📝 Changelog — v1.0.0'); renderChangelogModal(); });
    $('btnPrestige').addEventListener('click', function () { openModal('prestige', '♾️ Prestige Preview'); renderPrestigeModal(); });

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
      if ((el = tgt.closest('[data-open]'))) { var id = el.getAttribute('data-open'); openModal(id, id === 'tasks' ? '📜 Tasks & Quests' : '📝 Changelog'); renderModalBody(); return; }
      if ((el = tgt.closest('#btnCopyShare'))) { var sc = $('shareCard'); if (sc) { try { navigator.clipboard.writeText(sc.value); } catch (e) {} toast('Summary copied', 'ok'); } return; }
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
