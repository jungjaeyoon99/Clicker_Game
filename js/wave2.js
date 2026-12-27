/* ============================================================================
   Clicker_Game — js/wave2.js  (Wave 2: player features #101–#300)
   Modular layer loaded after js/game.js. Uses the public window.Clicker API
   (state, G, refresh, equipTheme, setSetting, claimableTasks, openModal…)
   and observes the game's DOM (popup layer / modal body / toast root) so
   game.js stays untouched. Local-only cosmetics & prefs live in
   localStorage "clicker_w2_v1"; gameplay rewards are credited straight to
   the live game state (score / lifetimeScore / stardust) and sync normally.
   ========================================================================== */
(function () {
  'use strict';
  if (!window.Clicker) return;
  var C = window.Clicker;
  var Big = window.Big, M = window.ClickerMath;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function G() { return C.G; }
  function st() { var g = C.state; return g || null; }
  function nowMs() { return Date.now() + ((C.G && C.G.serverOffset) || 0); }
  function lang() { var s = st(); return (s && s.settings && s.settings.i18n) || 'en'; }
  function tr(en, ko) { return lang() === 'ko' ? ko : en; }
  function fmt(x) { try { return Big.fmt(x || 0, (st() && st().settings && st().settings.notation) || 'short'); } catch (e) { return String(Math.round(x || 0)); } }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function today() { var d = new Date(nowMs()); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function hourNow() { return new Date(nowMs()).getHours(); }

  /* ── #184 Wave 2 local prefs (#222 corrupt-save recovery boundary) ──────── */
  var PREF_KEY = 'clicker_w2_v1';
  var DEFAULT_PREFS = { evPoints: {}, evDone: {}, skin: 'classic', fav: [], favThemes: [], rotOn: false, rotSec: 120, eraBookmark: '', freezeArmed: '', seenW2: '', lastBackupAt: 0, miniDate: '', mini: {}, greetingShown: '', comebackClaimed: 0, hubTab: 'events', hubCollapsed: {}, cratesToday: 0, cratesDate: '', tokensToday: 0, tokensDate: '', reactionBest: 0, reactionHits: 0, w2Earned: 0 };
  var P = loadPrefs();
  function loadPrefs() {
    try {
      var raw = localStorage.getItem(PREF_KEY);
      if (!raw) return Object.assign({}, DEFAULT_PREFS);
      var o = JSON.parse(raw);
      if (!o || typeof o !== 'object') throw new Error('bad prefs');
      var out = Object.assign({}, DEFAULT_PREFS);
      Object.keys(DEFAULT_PREFS).forEach(function (k) { if (o[k] !== undefined) out[k] = o[k]; });
      /* event mode is a global admin setting now — drop the legacy per-player pick (P.ev) if it is still stored */
      if (out.ev !== undefined) { delete out.ev; try { localStorage.setItem(PREF_KEY, JSON.stringify(out)); } catch (e0) { } }
      if (!Array.isArray(out.fav)) out.fav = [];
      if (!Array.isArray(out.favThemes)) out.favThemes = [];
      if (!out.evPoints || typeof out.evPoints !== 'object') out.evPoints = {};
      if (!out.mini || typeof out.mini !== 'object') out.mini = {};
      if (!out.hubCollapsed || typeof out.hubCollapsed !== 'object') out.hubCollapsed = {};
      return out;
    } catch (e) {
      /* #222 boundary: quarantine a corrupt prefs blob instead of crashing */
      try { localStorage.setItem('clicker_w2_corrupt_' + Date.now(), String(localStorage.getItem(PREF_KEY) || '')); localStorage.removeItem(PREF_KEY); } catch (e2) { }
      return Object.assign({}, DEFAULT_PREFS);
    }
  }
  var _prefT = 0;
  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(P)); } catch (e) { } }
  function savePrefsSoon() { if (_prefT) return; _prefT = setTimeout(function () { _prefT = 0; savePrefs(); }, 400); }

  /* #222 one-time scan: quarantine corrupt game localStorage saves so the game can recover */
  function scanCorruptLocalStorage() {
    if (window.__w2CorruptScan) return; window.__w2CorruptScan = true;
    try {
      var bad = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('clicker_save_v1') !== 0) continue;
        var raw = localStorage.getItem(k); if (!raw) continue;
        try { var o = JSON.parse(raw); if (!o || typeof o !== 'object' || typeof o.version !== 'number') bad.push(k); } catch (e) { bad.push(k); }
      }
      if (bad.length) {
        bad.forEach(function (k) { try { localStorage.setItem('clicker_w2_corrupt_' + Date.now() + '_' + k, localStorage.getItem(k)); localStorage.removeItem(k); } catch (e0) { } });
        W2.corruptQuarantined = bad.slice();
        w2toast('🛟 ' + tr('Recovered a corrupt local save (backed up, not deleted).', '손상된 로컬 세이브를 복구했습니다 (백업 후 분리).'), 'warn', 3600);
      }
    } catch (e) { }
  }

  /* ── toast helper (same look as game toasts; supports an Undo action) ────── */
  var _tKey = '', _tAt = 0;
  function w2toast(msg, kind, ms, actionLabel, actionFn) {
    var root = $('toastRoot'); if (!root) return;
    var key = String(msg), tn = Date.now();
    if (key === _tKey && tn - _tAt < 400) return; _tKey = key; _tAt = tn;
    while (root.children.length >= 4) root.removeChild(root.firstChild);
    var el = document.createElement('div'); el.className = 'toast' + (kind ? ' ' + kind : '');
    var span = document.createElement('span'); span.textContent = msg; el.appendChild(span);
    if (actionLabel && typeof actionFn === 'function') {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'toastAction'; b.textContent = actionLabel;
      b.addEventListener('click', function () { try { actionFn(); } catch (e) { } if (el.parentNode) el.parentNode.removeChild(el); });
      el.appendChild(b);
    }
    root.appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 350); }, ms || 2600);
  }
  function ariaSay(msg) { try { var el = $('ariaLive'); if (el) { el.textContent = ''; setTimeout(function () { el.textContent = msg; }, 30); } } catch (e) { } }
  function burst(emoji, n) {
    var root = $('fxBurst'); if (!root || fxOff()) return; root.classList.remove('hidden'); root.innerHTML = '';
    n = Math.min(n || 12, 16);
    for (var i = 0; i < n; i++) {
      var s = document.createElement('span'); s.textContent = emoji;
      var a = (Math.PI * 2 * i) / n, d = 110 + Math.random() * 150;
      s.style.setProperty('--dx', Math.cos(a) * d + 'px'); s.style.setProperty('--dy', Math.sin(a) * d + 'px');
      s.style.animationDelay = (Math.random() * 0.12) + 's'; root.appendChild(s);
    }
    setTimeout(function () { root.classList.add('hidden'); root.innerHTML = ''; }, 1250);
  }
  function fxOff() { return !!(document.body.classList.contains('low-power') || document.body.classList.contains('reduced-motion') || (st() && st().settings.lowPower)); }

  /* #187 Wave 2 sound helper (WebAudio tone) */
  function w2tone(freq, dur, vol, when) {
    try {
      if (st() && st().settings && st().settings.muteUntil && st().settings.muteUntil > nowMs()) return;
      if (st() && st().settings && st().settings.sound === 'silent') return;
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      var g = G(); if (!g.audioCtx) g.audioCtx = new AC();
      var ctx = g.audioCtx; if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e0) { } }
      var o = ctx.createOscillator(), gn = ctx.createGain(); o.connect(gn); gn.connect(ctx.destination);
      o.type = 'triangle'; var t0 = ctx.currentTime + (when || 0);
      o.frequency.setValueAtTime(freq, t0); o.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.7), t0 + dur);
      gn.gain.setValueAtTime(Math.max(0.0001, vol || 0.03), t0); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) { }
  }
  function chime() { w2tone(523.25, .25, .04, 0); w2tone(659.25, .25, .04, .08); w2tone(783.99, .3, .04, .16); w2tone(1046.5, .4, .045, .24); }

  /* #260 Wave 2 feature flags (set window.W2_FLAGS.events = false to disable a module) */
  window.W2_FLAGS = window.W2_FLAGS || { events: true, cosmetics: true, reactions: true, crates: true, showcase: true };

  /* ── state object ───────────────────────────────────────────────────────── */
  var W2 = { booted: false, showcase: false, lastClicks: 0, lastEraIdx: -1, lastSky: -1, lastTier: 0, lastCapTier: -1, lastTheme: '', prevTheme: '', lastThemeAt: 0, chain: [], chainReady: false, crate: null, crateUntil: 0, cratePos: null, tokens: [], reaction: null, reactionUntil: 0, nextReactionAt: 0, nextTokenAt: 0, rhythm: [], clickTimes: [], lastRival: '', lastHubRender: 0, themeRotNext: 0, autoPinId: '', greetingDone: false, corruptQuarantined: null, comboBonusToday: 0, superCrits: 0, cratesOpened: 0, tokensCollected: 0, eraCelebrated: {}, hubSearch: '', selfTestOut: '', lastPointer: null, lastStateAt: 0, showcaseOut: '', prefsDirty: false, eventMode: 'none', eventReady: false };

  /* ── reward helpers (credit the live game state) ────────────────────────── */
  function addScore(v, bucket) {
    var s = st(); if (!s || !(v > 0)) return;
    s.score = Math.min(1e300, (s.score || 0) + v);
    s.lifetimeScore = Math.min(1e300, (s.lifetimeScore || 0) + v);
    s.pbScore = Math.max(s.pbScore || 0, s.lifetimeScore);
    if (!s.earned) s.earned = { manual: 0, auto: 0, offline: 0, gift: 0, task: 0, event: 0 };
    var key = bucket || 'event'; if (s.earned[key] === undefined) key = 'event';
    s.earned[key] = (s.earned[key] || 0) + v;
    P.w2Earned = (P.w2Earned || 0) + v; savePrefsSoon();
    var g = G(); g.dirty = true; g.lastDirtyAt = nowMs();
  }
  function addStardust(v) {
    var s = st(); if (!s || !(v > 0)) return;
    s.stardust = Math.min(1e300, (s.stardust || 0) + v); s.lifetimeStardust = Math.min(1e300, (s.lifetimeStardust || 0) + v);
    var g = G(); g.dirty = true; g.lastDirtyAt = nowMs();
  }
  function manualValue() {
    var g = G(); var d = g.derived; if (!d) return 0;
    if (st().currentUniverse === 'stardust' && st().lifetimeScore >= window.STARDUST_UNLOCK) return d.stardustPerPress || 0;
    return d.manualCPS || 0;
  }

  /* ══════════════════════════════════════════════════════════════════════
     DOM INJECTION (#161–#163, #205–#212, #222–#227, #235–#237, #245)
     ══════════════════════════════════════════════════════════════════════ */
  function injectUI() {
    try {
      if (!$('w2Bar')) {
        var bar = document.createElement('div'); bar.id = 'w2Bar'; bar.className = 'w2Bar';
        bar.innerHTML =
          '<button type="button" class="w2Chip w2BarHub" id="w2BarHubBtn" data-w2g="open-hub" title="' + tr('Open the Wave 2 Hub — skins, events, tools', '웨이브 2 허브 열기 — 스킨, 이벤트, 도구') + '">🌊 ' + tr('Wave 2 Hub', '웨이브 2 허브') + '</button>' +
          '<button type="button" class="w2Chip" id="w2EventChip" data-w2g="open-hub" data-tab="events" title="Seasonal event">' + tr('🎉 Event: None', '🎉 이벤트: 없음') + '</button>' +
          '<span class="w2Chip" id="w2ComboChip" title="Combo tier">🔥 ' + tr('Combo ×1.00', '콤보 ×1.00') + '</span>' +
          '<span class="w2Chip" id="w2CapChip" title="Keycap wear tier">⌨️ ' + tr('Keycap: Bronze', '키캡: 브론즈') + '</span>' +
          '<span class="w2Chip" id="w2SkyChip" title="Era sky stage">🌤️ ' + tr('Sky: Stone Dusk', '하늘: 돌의 황혼') + '</span>' +
          '<span class="w2Chip" id="w2RivalChip" title="Rival tracker">🥇 ' + tr('Rival: —', '라이벌: —') + '</span>' +
          '<button type="button" class="w2Chip hidden" id="w2BookmarkPill" data-w2g="jump-bookmark">⭐ ' + tr('Bookmark', '북마크') + '</button>' +
          '<button type="button" class="w2Chip" id="w2NewestPill" data-w2g="jump-newest" title="Jump to the newest unlocked era">⏭️ ' + tr('Newest era', '최신 시대') + '</button>' +
          '<span class="w2Chip hidden" id="w2GreetChip">👋</span>' +
          '<button type="button" class="w2Chip w2Gold hidden" id="w2ComebackChip" data-w2g="claim-comeback">🎁 ' + tr('Comeback bonus', '복귀 보너스') + '</button>' +
          '<span class="w2Chip hidden" id="w2AutoPinChip">📌 ' + tr('Auto-pinned task', '과제 자동 고정') + '</span>';
        var chips = $('chipsRow');
        if (chips && chips.parentNode) chips.parentNode.insertBefore(bar, chips.nextSibling);
        else if ($('gameView')) $('gameView').insertBefore(bar, $('gameView').firstChild);
      }
      if (!$('w2BtnHub')) {
        var tb = $('toolRow'); if (tb) {
          var btn = document.createElement('button'); btn.type = 'button'; btn.id = 'w2BtnHub'; btn.className = 'toolBtn';
          btn.title = tr('Open the Wave 2 Hub — skins, events, tools & settings', '웨이브 2 허브 열기 — 스킨, 이벤트, 도구, 설정');
          btn.setAttribute('aria-label', tr('Open the Wave 2 Hub', '웨이브 2 허브 열기'));
          btn.innerHTML = '🌊 <span>Wave 2</span> <span id="w2UnreadDot" class="dotBadge"></span>';
          tb.appendChild(btn);
        }
      }
      if (!$('w2SkyLayer')) { var sk = document.createElement('div'); sk.id = 'w2SkyLayer'; sk.setAttribute('aria-hidden', 'true'); document.body.appendChild(sk); }
      if (!$('w2Showcase')) {
        var sc = document.createElement('div'); sc.id = 'w2Showcase'; sc.innerHTML = '<div class="w2ShowHead"><span>⌨️ SPACEBAR CLICKER · ' + tr('Class Showcase', '학급 쇼케이스') + '</span><span id="w2ShowClock">--:--</span></div>' +
          '<div class="w2ShowMain"><div class="w2ShowLabel">SCORE</div><div class="w2BigScore" id="w2ShowScore">0</div><div class="w2ShowSub" id="w2ShowSub"></div></div>' +
          '<div class="w2ShowTicker"><div id="w2ShowTicker"></div></div><button type="button" class="btn w2ShowExit w2ShowExitBtn" id="w2ShowExit" data-w2g="show-exit">✖ ' + tr('Exit showcase', '쇼케이스 종료') + '</button>';
        document.body.appendChild(sc);
      }
      if (!$('w2Celebrate')) { var ce = document.createElement('div'); ce.id = 'w2Celebrate'; ce.className = 'hidden'; document.body.appendChild(ce); }
      if (!$('w2PrintCard')) { var pc = document.createElement('div'); pc.id = 'w2PrintCard'; pc.className = 'hidden'; document.body.appendChild(pc); }
      /* #236 skip-to-game link */
      if (!document.querySelector('.w2Skip')) {
        var a = document.createElement('a'); a.className = 'w2Skip'; a.href = '#hero';
        a.textContent = tr('Skip to game', '게임으로 건너뛰기');
        a.addEventListener('click', function (ev) { ev.preventDefault(); var h = $('hero'); if (h && h.scrollIntoView) h.scrollIntoView(); });
        document.body.insertBefore(a, document.body.firstChild);
      }
      /* sync pills (#212, #223, #224, #221) */
      var sb = $('syncBar');
      if (sb && !$('w2SyncPills')) {
        var sp = document.createElement('span'); sp.id = 'w2SyncPills';
        sp.innerHTML = '<span id="w2DirtyDot" title="Unsaved changes"></span><span class="w2Amber hidden" id="w2LocalBadge">' + tr('Saved locally only', '로컬에만 저장됨') + '</span><span class="w2Amber hidden" id="w2OfflinePill" role="status">' + tr('Offline', '오프라인') + '</span><span class="w2Amber hidden" id="w2BackupBadge">' + tr('Backup reminder', '백업 알림') + '</span>';
        sb.appendChild(sp);
      }
      /* shop tools: compact toggle + favourites strip (#136–#138, #179) */
      var sc2 = document.querySelector('.shopControls');
      if (sc2 && !$('w2ShopCompact')) {
        var cbtn = document.createElement('button'); cbtn.type = 'button'; cbtn.id = 'w2ShopCompact'; cbtn.className = 'btn small'; cbtn.textContent = '🗂️ ' + tr('Compact cards', '간단 카드');
        cbtn.addEventListener('click', function () { toggleShopCompact(); });
        sc2.appendChild(cbtn);
      }
      var search = $('shopSearch');
      if (search && !search.parentNode.classList.contains('w2SearchWrap')) {
        var wrap = document.createElement('span'); wrap.className = 'w2SearchWrap';
        search.parentNode.insertBefore(wrap, search); wrap.appendChild(search);
        var clr = document.createElement('button'); clr.type = 'button'; clr.id = 'w2SearchClear'; clr.className = 'w2SearchClear'; clr.setAttribute('aria-label', tr('Clear search', '검색 지우기')); clr.textContent = '×';
        clr.addEventListener('click', function () { search.value = ''; wrap.classList.remove('w2HasVal'); C.searchShop(''); search.focus(); });
        wrap.appendChild(clr);
        search.addEventListener('input', function () { wrap.classList.toggle('w2HasVal', !!search.value); });
      }
      var pin = $('pinStrip');
      if (pin && pin.parentNode && !$('w2FavStrip')) {
        var fav = document.createElement('div'); fav.id = 'w2FavStrip'; fav.className = 'pinStrip w2FavStrip hidden';
        pin.parentNode.insertBefore(fav, pin);
      }
    } catch (e) { }
  }

  /* ══════════════════════════════════════════════════════════════════════
     CLICK OBSERVER — combo tiers, crit chain, lucky crates, rhythm
     ══════════════════════════════════════════════════════════════════════ */
  var COMBO_TIERS = [
    { min: 0, name: 'None', ko: '없음', mult: 1 },
    { min: 10, name: 'Warm', ko: '웜', mult: 1.05 },
    { min: 25, name: 'Hot', ko: '핫', mult: 1.1 },
    { min: 50, name: 'Blazing', ko: '블레이징', mult: 1.2 },
    { min: 100, name: 'Hyper', ko: '하이퍼', mult: 1.35 },
    { min: 250, name: 'Mythic', ko: '미시크', mult: 1.6 }
  ];
  var CAP_TIERS = [
    { min: 0, name: 'Bronze', ko: '브론즈' }, { min: 100, name: 'Silver', ko: '실버' }, { min: 1000, name: 'Gold', ko: '골드' },
    { min: 10000, name: 'Diamond', ko: '다이아몬드' }, { min: 100000, name: 'Cosmic', ko: '코즈믹' }
  ];
  function comboIndexOf(count) { for (var i = COMBO_TIERS.length - 1; i >= 0; i--) if (count >= COMBO_TIERS[i].min) return i; return 0; }
  function capIndexOf(clicks) { for (var i = CAP_TIERS.length - 1; i >= 0; i--) if (clicks >= CAP_TIERS[i].min) return i; return 0; }

  function onScoredClick(popupEl) {
    var s = st(); if (!s) return;
    var g = G(); var now = nowMs();
    var isCrit = popupEl && popupEl.classList.contains('crit') && !popupEl.classList.contains('supercrit');
    var isSuper = popupEl && popupEl.classList.contains('supercrit');
    /* rhythm 60s ring (#158) */
    var sec = Math.floor(now / 1000);
    if (!W2.rhythm.length || W2.rhythm[W2.rhythm.length - 1].sec !== sec) W2.rhythm.push({ sec: sec, n: 1 });
    else W2.rhythm[W2.rhythm.length - 1].n++;
    while (W2.rhythm.length && sec - W2.rhythm[0].sec > 59) W2.rhythm.shift();
    W2.clickTimes.push(now); while (W2.clickTimes.length && now - W2.clickTimes[0] > 10000) W2.clickTimes.shift();
    /* daily counters */
    if (P.cratesDate !== today()) { P.cratesDate = today(); P.cratesToday = 0; }
    if (P.tokensDate !== today()) { P.tokensDate = today(); P.tokensToday = 0; }
    /* #116–#118 combo tier bonus */
    var tier = comboIndexOf(g.combo ? g.combo.count : 0);
    applyComboTier(tier);
    if (tier >= 1 && !clickingBlocked()) {
      var mv = manualValue(); var extra = mv * (COMBO_TIERS[tier].mult - 1);
      if (extra > 0) {
        if (s.currentUniverse === 'stardust' && s.lifetimeScore >= window.STARDUST_UNLOCK) addStardust(extra); else addScore(extra, 'event');
        W2.comboBonusToday += extra;
      }
    }
    /* #119–#121 critical chain: 3 crits in 10 s → next click pays a guaranteed SUPER CRIT ×10 */
    var armedThisClick = false;
    if (isCrit) {
      W2.chain = W2.chain.filter(function (ts) { return now - ts < 10000; });
      W2.chain.push(now);
      if (W2.chain.length >= 3 && !W2.chainReady) {
        W2.chainReady = true; W2.chain = []; armedThisClick = true;
        w2toast('⚡ ' + tr('Super Crit ready — your next click is ×10!', '슈퍼 크리티컬 준비 — 다음 클릭은 ×10!'), 'ok', 2600);
        ariaSay(tr('Super Crit ready', '슈퍼 크리티컬 준비'));
      }
    }
    if (W2.chainReady && !armedThisClick && !isSuper) {
      var base = manualValue() * 9;
      if (base > 0) {
        if (s.currentUniverse === 'stardust' && s.lifetimeScore >= window.STARDUST_UNLOCK) addStardust(base); else addScore(base, 'manual');
        W2.chainReady = false; W2.superCrits++;
        burst('💥', 12); w2tone(880, .2, .05);
        w2toast('💥 ' + tr('SUPER CRIT ×10 payout!', '슈퍼 크리티컬 ×10 보상!'), 'ok', 2200);
      }
    } else if (isSuper) { W2.chainReady = false; }
    /* #122–#124 Lucky Drop crates (2% on click) */
    if (!W2.crate && Math.random() < 0.02 && !fxOff() && s.currentUniverse !== 'stardust') spawnCrate();
    /* #164 mini challenge hooks */
    miniProgress('clicks');
    if ((g.combo ? g.combo.count : 0) >= 50) miniProgress('combo50');
    if (isCrit) miniProgress('crit');
    /* #142 aura classes handled by applyComboTier */
    /* keep the HUD chips fresh */
    updateBar();
  }
  function clickingBlocked() {
    var g = G();
    if (!g.state) return true;
    if (g.moderation && (g.moderation.banned === true)) return true;
    if (g.moderation && g.moderation.timeoutUntil && g.moderation.timeoutUntil > nowMs()) return true;
    if (g.freezeClicking) return true;
    if (g.maintenance) return true;
    if (g.moderation && g.moderation.restrictions && g.moderation.restrictions.spectator === true) return true;
    return false;
  }
  function applyComboTier(tier) {
    if (tier === W2.lastTier) return;
    var prev = W2.lastTier; W2.lastTier = tier;
    for (var i = 1; i <= 5; i++) document.body.classList.toggle('w2-combo-' + i, tier === i);
    var chip = $('w2ComboChip');
    if (chip) {
      chip.className = 'w2Chip' + (tier ? ' w2t-' + tier : '');
      chip.textContent = '🔥 ' + tr('Combo tier: ', '콤보 등급: ') + (tier ? tr(COMBO_TIERS[tier].name, COMBO_TIERS[tier].ko) + ' ×' + COMBO_TIERS[tier].mult : '—');
    }
    if (tier > prev && tier >= 1) {
      w2toast('🔥 ' + tr('Combo tier up: ', '콤보 등급 상승: ') + tr(COMBO_TIERS[tier].name, COMBO_TIERS[tier].ko) + ' (+' + Math.round((COMBO_TIERS[tier].mult - 1) * 100) + '%)', 'ok', 2200);
      ariaSay(tr('Combo tier ', '콤보 등급 ') + COMBO_TIERS[tier].name);
      w2tone(600 + tier * 80, .12, .035);
    }
  }

  /* #122–#124 Lucky Drop crate */
  function spawnCrate() {
    if (window.W2_FLAGS && window.W2_FLAGS.crates === false) return;
    if (W2.crate) return;
    var layer = $('eventLayer'); if (!layer) return;
    var el = document.createElement('button'); el.type = 'button'; el.className = 'w2Crate'; el.setAttribute('aria-label', tr('Lucky Drop crate', '행운 상자'));
    el.textContent = '🎁';
    var x = 10 + Math.random() * 72, y = 20 + Math.random() * 55;
    W2.cratePos = { x: x, y: y };
    el.style.left = x + '%'; el.style.top = y + '%';
    el.addEventListener('click', function (ev) { ev.stopPropagation(); openCrate(); });
    layer.appendChild(el);
    W2.crate = el; W2.crateUntil = nowMs() + 7000;
  }
  function openCrate() {
    if (!W2.crate) return;
    try { W2.crate.remove(); } catch (e) { }
    W2.crate = null; W2.crateUntil = 0;
    var mv = manualValue(); var s = st();
    var bonus = Math.max(mv * 25, (s ? s.score : 0) * 0.01) * (1 + Math.random());
    if (s && s.currentUniverse === 'stardust') addStardust(bonus); else addScore(bonus, 'event');
    P.cratesToday = (P.cratesToday || 0) + 1; P.cratesDate = today(); P.cratesToday = P.cratesToday; savePrefsSoon();
    W2.cratesOpened++;
    addScore; miniProgress('crate');
    burst('📦', 8); w2tone(760, .15, .05);
    w2toast('📦 ' + tr('Lucky Drop! +', '행운 상자! +') + fmt(bonus), 'ok', 2400);
    updateBar();
  }

  /* #125–#127 Random Encounter mini-game (Reaction Flash) */
  function startReaction() {
    if (window.W2_FLAGS && window.W2_FLAGS.reactions === false) return;
    if (W2.reaction || fxOff() || document.hidden) return;
    var s = st(); if (!s || clickingBlocked()) return;
    var hero = $('heroInner'); if (!hero) return;
    var el = document.createElement('button'); el.type = 'button'; el.className = 'w2Reaction w2Flash'; el.setAttribute('aria-label', tr('Reaction Flash — click now!', '반응 플래시 — 지금 클릭!'));
    el.textContent = '⚡ ' + tr('REACTION FLASH — CLICK!', '반응 플래시 — 클릭!');
    el.addEventListener('click', function (ev) { ev.stopPropagation(); hitReaction(); });
    hero.appendChild(el);
    W2.reaction = el; W2.reactionUntil = nowMs() + 3500;
  }
  function hitReaction() {
    if (!W2.reaction) return;
    try { W2.reaction.remove(); } catch (e) { }
    W2.reaction = null; W2.reactionUntil = 0;
    var mv = manualValue(); var bonus = Math.max(mv * 30, (st() ? st().score : 0) * 0.01);
    addScore(bonus, 'event');
    P.reactionHits = (P.reactionHits || 0) + 1; savePrefsSoon();
    W2.reactionHits++;
    burst('⚡', 10); w2tone(980, .15, .05);
    w2toast('⚡ ' + tr('Reaction hit! +', '반응 성공! +') + fmt(bonus), 'ok', 2200);
  }
  function expireReaction() {
    if (!W2.reaction) return;
    if (nowMs() >= W2.reactionUntil) {
      try { W2.reaction.remove(); } catch (e) { }
      W2.reaction = null;
      w2toast('⌛ ' + tr('Reaction Flash missed — try the next encounter.', '반응 플래시 놓침 — 다음 만남을 노려 보세요.'), 'warn', 2000);
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
     SEASONAL EVENTS (#101–#115)
     ══════════════════════════════════════════════════════════════════════ */
  var EVENTS = {
    none: { name: 'None', ko: '없음', icon: '🚫', tokens: [], bonus: 1, goal: 0, reward: 0, desc: 'No seasonal event is running — normal play for everyone.', descKo: '진행 중인 계절 이벤트가 없습니다 — 모두 일반 플레이입니다.' },
    spring: { name: 'Spring Cherry Blossom', ko: '봄 벚꽃', icon: '🌸', tokens: ['🌸', '🌷', '🦋'], bonus: 1.10, goal: 30, reward: 0.05, desc: 'Cherry blossom petals drift across the hero — collect 🌸🌷🦋 tokens for bonus score.', descKo: '벚꽃잎이 영웅 영역에 흩날립니다 — 🌸🌷🦋 토큰을 모아 보너스 점수를 얻으세요.' },
    summer: { name: 'Summer Beach Splash', ko: '여름 해변 물놀이', icon: '🏖️', tokens: ['🐚', '🍦', '🏄'], bonus: 1.08, goal: 30, reward: 0.05, desc: 'Beach splash tokens 🐚🍦🏄 wash in — collect them for a summer bonus.', descKo: '여름 해변 물놀이 토큰 🐚🍦🏄이 밀려옵니다 — 모아서 여름 보너스를 받으세요.' },
    chuseok: { name: 'Chuseok Harvest Moon', ko: '추석 보름달', icon: '🌕', tokens: ['🌕', '🥮', '🍂'], bonus: 1.12, goal: 30, reward: 0.05, desc: 'Harvest moon tokens 🌕🥮🍂 appear under the full moon — collect them for a Chuseok bonus.', descKo: '보름달 아래 추석 토큰 🌕🥮🍂이 나타납니다 — 모아서 추석 보너스를 받으세요.' },
    winter: { name: 'Winter Snowball', ko: '겨울 눈싸움', icon: '❄️', tokens: ['❄️', '⛄', '🧤'], bonus: 1.10, goal: 25, reward: 0.06, snowman: true, desc: 'Snowballs ❄️⛄🧤 fall on the hero — collect them and build the ⛄ snowman meter.', descKo: '눈싸움 토큰 ❄️⛄🧤이 떨어집니다 — 모아서 ⛄ 눈사람 게이지를 채우세요.' },
    newyear: { name: 'New Year Countdown', ko: '새해 카운트다운', icon: '🎆', tokens: ['🎆', '🎇', '🥂'], bonus: 1.15, goal: 20, reward: 0.08, desc: 'New Year countdown tokens 🎆🎇🥂 light up the sky — collect them for a fireworks bonus.', descKo: '새해 카운트다운 토큰 🎆🎇🥂이 하늘을 밝힙니다 — 모아서 불꽃 보너스를 받으세요.' },
    aprilfools: { name: 'April Fools', ko: '만우절', icon: '🤡', tokens: ['🤡', '🎭', '🃏'], bonus: 1.05, goal: 20, reward: 0.05, prank: true, desc: 'April Fools prank tokens 🤡🎭🃏 appear — collect them for a playful bonus.', descKo: '만우절 장난 토큰 🤡🎭🃏이 나타납니다 — 모아서 장난 보너스를 받으세요.' }
  };
  var EV_ORDER = ['none', 'spring', 'summer', 'chuseok', 'winter', 'newyear', 'aprilfools'];
  /* Event mode is a GLOBAL admin setting: economy/events/mode (admin-only write in the rules).
     Players follow it live — nothing in the hub or console lets a player pick an event. */
  function adminEventMode() {
    var econ = (C.G && C.G.econ) || {};
    var ev = (econ && econ.events) || {};
    var m = ev.mode;
    return (typeof m === 'string' && Object.prototype.hasOwnProperty.call(EVENTS, m)) ? m : 'none';
  }
  function curEventKey() { return (W2.eventMode && EVENTS[W2.eventMode]) ? W2.eventMode : 'none'; }
  function curEvent() { return EVENTS[curEventKey()] || EVENTS.none; }
  function applyEventMode(mode, opts) {
    opts = opts || {};
    if (!EVENTS[mode]) mode = 'none';
    var changed = W2.eventMode !== mode;
    W2.eventMode = mode;
    EV_ORDER.forEach(function (k) { if (k !== 'none') document.body.classList.toggle('w2-ev-' + k, k === mode); });
    var chip = $('w2EventChip'); if (chip) chip.setAttribute('data-mode', mode);
    clearTokens();
    W2.nextTokenAt = nowMs() + 8500;
    if (!opts.silent && changed) {
      var e = EVENTS[mode];
      if (mode !== 'none') {
        w2toast(e.icon + ' ' + tr('Event mode: ', '이벤트 모드: ') + tr(e.name, e.ko) + tr(' (set by admin)', ' (관리자 설정)'), 'ok', 3200);
        w2tone(700, .15, .04);
      } else {
        w2toast(tr('🎉 Event mode: None (set by admin)', '🎉 이벤트 모드: 없음 (관리자 설정)'), '', 3000);
      }
    }
    updateBar();
    try { if (G().modal === 'w2hub') rerenderHub(); } catch (e0) { }
  }
  /* follow economy/events/mode live on the Wave 2 tick (no reload) */
  function syncEventModeFromAdmin() {
    var econ = (C.G && C.G.econ) || {};
    var loaded = Object.keys(econ).length > 0;
    if (!loaded && !W2.eventReady) return; // wait for the first economy snapshot
    var gm = adminEventMode();
    if (!W2.eventReady) { W2.eventReady = true; W2.eventMode = gm; applyEventMode(gm, { silent: true }); return; }
    if (gm !== W2.eventMode) applyEventMode(gm, {});
  }
  function evPoints(ev) { return Number((P.evPoints || {})[ev]) || 0; }
  function evDone(ev) { return !!(P.evDone && P.evDone[ev]); }
  function clearTokens() { W2.tokens.forEach(function (t) { try { t.remove(); } catch (e) { } }); W2.tokens = []; }
  function spawnToken() {
    if (window.W2_FLAGS && window.W2_FLAGS.events === false) return false;
    var e = curEvent(); if (e === EVENTS.none) return false;
    var layer = $('eventLayer'); if (!layer) return false;
    if (W2.tokens.length >= 2) return false;
    var el = document.createElement('button'); el.type = 'button'; el.className = 'w2Token'; el.setAttribute('aria-label', tr('Collectible: ', '수집품: ') + e.tokens[0]);
    el.textContent = e.tokens[Math.floor(Math.random() * e.tokens.length)];
    el.style.left = (8 + Math.random() * 78) + '%'; el.style.top = (14 + Math.random() * 60) + '%';
    el.addEventListener('click', function (ev) { ev.stopPropagation(); collectToken(el); });
    layer.appendChild(el); W2.tokens.push(el);
    setTimeout(function () { if (W2.tokens.indexOf(el) >= 0) { W2.tokens.splice(W2.tokens.indexOf(el), 1); try { el.remove(); } catch (e2) { } } }, 9000);
    return true;
  }
  function collectToken(el) {
    var curKey = curEventKey(); var e = EVENTS[curKey]; if (!e || e === EVENTS.none) return;
    var i = W2.tokens.indexOf(el); if (i >= 0) W2.tokens.splice(i, 1);
    try { el.remove(); } catch (e2) { }
    P.evPoints = P.evPoints || {};
    P.evPoints[curKey] = evPoints(curKey) + 1;
    P.tokensToday = (P.tokensToday || 0) + 1; P.tokensDate = today();
    savePrefsSoon();
    var mv = manualValue(); var gain = Math.max(mv * 12, (st() ? st().score : 0) * 0.002);
    addScore(gain, 'event');
    W2.tokensCollected++; miniProgress('token');
    w2tone(820, .1, .04);
    var n = evPoints(curKey);
    w2toast(e.icon + ' ' + tr('Collected ', '수집 ') + n + '/' + e.goal + ' (+' + fmt(gain) + ')', 'ok', 1800);
    if (n >= e.goal && !evDone(curKey)) completeEvent(curKey);
    updateBar();
  }
  function completeEvent(ev) {
    var e = EVENTS[ev]; if (!e) return;
    P.evDone = P.evDone || {}; P.evDone[ev] = nowMs(); savePrefs();
    var s = st(); var bonus = Math.max(manualValue() * 150, (s ? s.score : 0) * (e.reward || 0.05));
    addScore(bonus, 'event');
    burst(e.icon, 16); chime();
    w2toast(e.icon + ' ' + tr('Event complete! Reward +', '이벤트 완료! 보상 +') + fmt(bonus), 'ok', 3600);
    ariaSay(tr('Event complete: ', '이벤트 완료: ') + tr(e.name, e.ko));
  }
  function snowmanMeter() {
    var e = curEvent(); if (!e.snowman) return '';
    var n = Math.min(e.goal, evPoints('winter')); var parts = ['⛄'];
    var bar = '<span class="w2Snowman">⛄ <span class="w2SnowmanBar"><i style="width:' + Math.round((n / e.goal) * 100) + '%"></i></span> ' + n + '/' + e.goal + '</span>';
    return bar;
  }

  /* ══════════════════════════════════════════════════════════════════════
     COSMETICS — skins, keycap tiers, sky, themes
     ══════════════════════════════════════════════════════════════════════ */
  var SKINS = [
    ['classic', 'Classic', '클래식', 'linear-gradient(180deg,#e2e8f0,#94a3b8)'],
    ['neon', 'Neon', '네온', 'linear-gradient(180deg,#0ff,#06f)'],
    ['gold', 'Gold', '골드', 'linear-gradient(180deg,#ffe58a,#d99a12)'],
    ['pixel', 'Pixel', '픽셀', 'linear-gradient(180deg,#7dd3fc,#38bdf8)'],
    ['glass', 'Glass', '글래스', 'linear-gradient(180deg,rgba(255,255,255,.6),rgba(255,255,255,.15))'],
    ['rainbow', 'Rainbow', '레인보우', 'linear-gradient(90deg,#f87171,#fbbf24,#4ade80,#38bdf8,#a855f7)'],
    ['candy', 'Candy', '캔디', 'repeating-linear-gradient(45deg,#fda4af,#fda4af 6px,#fecdd3 6px,#fecdd3 12px)'],
    ['ocean', 'Ocean', '오션', 'linear-gradient(180deg,#38bdf8,#0369a1)'],
    ['sunset', 'Sunset', '선셋', 'linear-gradient(180deg,#fb923c,#be123c)'],
    ['matrix', 'Matrix', '매트릭스', 'linear-gradient(180deg,#052e16,#02120a)'],
    ['chrome', 'Chrome', '크롬', 'linear-gradient(180deg,#f8fafc,#94a3b8 55%,#e2e8f0)'],
    ['blossom', 'Blossom', '블로섬', 'linear-gradient(180deg,#fce7f3,#f9a8d4)']
  ];
  function applySkin() {
    var sb = $('spacebar'); if (!sb) return;
    SKINS.forEach(function (s) { sb.classList.remove('w2-sk-' + s[0]); });
    var id = P.skin || 'classic';
    sb.classList.add('w2-sk-' + id);
    var lab = SKINS.filter(function (s) { return s[0] === id; })[0] || SKINS[0];
    sb.setAttribute('data-w2-skin', id);
    sb.title = tr('Keycap skin: ', '키캡 스킨: ') + tr(lab[1], lab[2]);
  }
  function setSkin(id) {
    if (!SKINS.some(function (s) { return s[0] === id; })) return;
    P.skin = id; savePrefs(); applySkin();
    var lab = SKINS.filter(function (s) { return s[0] === id; })[0];
    w2toast('⌨️ ' + tr('Keycap skin: ', '키캡 스킨: ') + tr(lab[1], lab[2]), 'ok', 1800);
  }
  function applyCapTier(clicks) {
    var idx = capIndexOf(clicks || 0);
    if (idx === W2.lastCapTier) return;
    var prev = W2.lastCapTier; W2.lastCapTier = idx;
    var sb = $('spacebar');
    if (sb) { for (var i = 1; i <= 5; i++) sb.classList.toggle('w2-cap-' + i, idx === i); }
    var chip = $('w2CapChip'); if (chip) chip.textContent = '⌨️ ' + tr('Keycap: ', '키캡: ') + tr(CAP_TIERS[idx].name, CAP_TIERS[idx].ko);
    if (prev >= 0 && idx > prev) {
      w2toast('✨ ' + tr('Keycap promoted: ', '키캡 승급: ') + tr(CAP_TIERS[idx].name, CAP_TIERS[idx].ko), 'ok', 2600);
      burst('✨', 8); w2tone(900, .18, .04);
    }
  }

  /* #132–#133 era sky stages */
  var SKY_NAMES = [['Stone Dusk', '돌의 황혼'], ['Meadow Dawn', '초원의 새벽'], ['Forge Horizon', '용광로 지평선'], ['Ocean Depths', '바다의 깊이'], ['Deep Sea Glow', '심해의 빛'], ['Cosmic Sky', '우주의 하늘']];
  var SKY_COLORS = ['#334155', '#65a30d', '#b45309', '#1d4ed8', '#7e22ce', '#0f172a'];
  function newestEraIndex() {
    var s = st(); if (!s) return 0; var eras = window.ERAS || []; var idx = 0;
    for (var i = 0; i < eras.length; i++) if ((s.lifetimeScore || 0) >= eras[i].unlockAt) idx = i;
    return idx;
  }
  function skyStageOf(eraIdx) { var n = Math.max(1, (window.ERAS || []).length - 1); return clamp(Math.floor(eraIdx / n * 5 + 0.0001), 0, 5); }
  function applySky(idx, silent) {
    var stage = skyStageOf(idx);
    if (stage === W2.lastSky) return;
    var first = W2.lastSky < 0; W2.lastSky = stage;
    document.body.setAttribute('data-w2-sky', String(stage));
    var chip = $('w2SkyChip'); if (chip) chip.textContent = '🌤️ ' + tr('Sky: ', '하늘: ') + tr(SKY_NAMES[stage][0], SKY_NAMES[stage][1]);
    try { var mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute('content', SKY_COLORS[stage]); } catch (e) { }
    if (!first && !silent) {
      w2toast('🌤️ ' + tr('The era sky evolved: ', '시대의 하늘이 진화했습니다: ') + tr(SKY_NAMES[stage][0], SKY_NAMES[stage][1]), 'ok', 2600);
    }
  }
  function celebrateEra(era, idx) {
    var ce = $('w2Celebrate'); if (!ce) return;
    ce.classList.remove('hidden');
    ce.innerHTML = '<div>🎉 ' + esc(era.icon || '') + ' ' + tr('New Era Unlocked!', '새 시대 해금!') + '</div><div>' + esc(lang() === 'ko' ? (era.ko || era.en) : (era.en || era.ko)) + '</div>';
    ce.style.animation = 'none'; void ce.offsetWidth; ce.style.animation = '';
    setTimeout(function () { ce.classList.add('hidden'); }, 2300);
    chime(); burst('🎉', 16);
    W2.eraCelebrated[era.id] = true;
    ariaSay(tr('New era unlocked: ', '새 시대 해금: ') + (era.en || era.id));
  }

  /* #139–#141 themes rotation + undo toast */
  function favThemeIds() { return (window.THEMES || []).filter(function (t) { return P.favThemes.indexOf(t.id) >= 0; }).map(function (t) { return t.id; }); }
  function themeOwnedCheck(id) {
    var s = st(); if (!s) return false; var th = window.THEMES_MAP && window.THEMES_MAP[id]; if (!th) return false;
    if (th.source === 'default') return true;
    return !!(s.themes && s.themes.owned && s.themes.owned[id]);
  }
  function rotateTheme() {
    var favs = favThemeIds().filter(themeOwnedCheck); if (favs.length < 2) return;
    var cur = st().themes.equipped; var i = favs.indexOf(cur);
    var next = favs[(i + 1) % favs.length];
    if (next === cur) return;
    try { C.equipTheme(next); } catch (e) { }
  }
  function applyGreeting() {
    var h = hourNow();
    var g = h < 5 ? ['🌙 Good night', '🌙 안녕히 주무세요'] : h < 12 ? ['☀️ Good morning', '☀️ 좋은 아침이에요'] : h < 18 ? ['🌤️ Good afternoon', '🌤️ 좋은 오후예요'] : ['🌆 Good evening', '🌆 좋은 저녁이에요'];
    var chip = $('w2GreetChip'); if (chip) { chip.textContent = tr(g[0], g[1]); chip.classList.remove('hidden'); }
    var key = today() + '-' + (h < 12 ? 'am' : (h < 18 ? 'pm' : 'ev'));
    if (P.greetingShown !== key && !W2.greetingDone) { W2.greetingDone = true; P.greetingShown = key; savePrefsSoon(); w2toast(tr(g[0], g[1]) + ' — ' + tr('ready to click?', '클릭할 준비 되셨나요?'), '', 2600); }
  }
  function rivalInfo() {
    var g = G(); var lb = g.leaderboard || {}; var me = g.user && g.user.uid;
    var list = Object.keys(lb).map(function (k) { return lb[k]; }).filter(function (e) { return e && e.hidden !== true && e.dq !== true && e.flagged !== true; }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); });
    if (!me || !list.length) return null;
    var myIdx = list.findIndex(function (e) { return e.uid === me; });
    var myEntry = myIdx >= 0 ? list[myIdx] : null;
    var myScore = myEntry ? (myEntry.score || 0) : (st() ? st().score : 0);
    if (myIdx === 0) return { rank: 1, text: tr('Rival: 🏆 #1 — nobody ahead!', '라이벌: 🏆 1위 — 앞서는 사람 없음!') };
    if (myIdx < 0) return { rank: 0, text: tr('Rival: not on the board yet', '라이벌: 아직 순위표에 없음') };
    var above = list[myIdx - 1]; var gap = Math.max(0, (above.score || 0) - myScore);
    return { rank: myIdx + 1, text: tr('Rival: ', '라이벌: ') + (above.name || 'player') + ' −' + fmt(gap) };
  }
  function updateBar() {
    var chip = $('w2EventChip'); if (chip) { var e = curEvent(); var ck = curEventKey(); chip.textContent = e === EVENTS.none ? tr('🎉 Event: None', '🎉 이벤트: 없음') : (e.icon + ' ' + tr(e.name, e.ko) + ' ' + evPoints(ck) + '/' + e.goal + (evDone(ck) ? ' ✓' : '')); chip.classList.toggle('w2On', e !== EVENTS.none); chip.setAttribute('data-mode', ck); }
    var rc = $('w2RivalChip'); if (rc) { var r = rivalInfo(); rc.textContent = '🥇 ' + (r ? r.text : tr('Rival: —', '라이벌: —')); }
    var bm = $('w2BookmarkPill'); if (bm) { if (P.eraBookmark) { var era = (window.ERA_MAP || {})[P.eraBookmark]; bm.classList.remove('hidden'); bm.textContent = '⭐ ' + tr('Bookmark: ', '북마크: ') + (era ? (lang() === 'ko' ? (era.ko || era.en) : era.en) : P.eraBookmark); } else bm.classList.add('hidden'); }
    var dot = $('w2UnreadDot'); if (dot) dot.classList.toggle('hidden', P.seenW2 === '2.0');
    var cb = $('w2ComebackChip'); if (cb && !W2._comebackReady) cb.classList.add('hidden');
    var ap = $('w2AutoPinChip'); if (ap) ap.classList.toggle('hidden', !W2.autoPinId);
  }
  function toggleShopCompact() {
    var s = st(); if (!s) return;
    var next = !(s.settings.shopCompact === true);
    try { C.setSetting('shopCompact', next); } catch (e) { }
    var b = $('w2ShopCompact'); if (b) b.textContent = next ? '🗂️ ' + tr('Detailed cards', '자세히 보기') : '🗂️ ' + tr('Compact cards', '간단 카드');
    w2toast(next ? '🗂️ ' + tr('Compact shop cards', '간단 상점 카드') : '🗂️ ' + tr('Detailed shop cards', '자세한 상점 카드'), '', 1600);
  }
  function renderFavStrip() {
    var strip = $('w2FavStrip'); if (!strip) return;
    var hands = $('pinStrip');
    if (hands) { /* our strip sits above the game pin strip */ }
    var favs = (P.fav || []).filter(function (id) { return window.CATALOG_MAP && window.CATALOG_MAP[id]; });
    if (!favs.length) {
      strip.classList.add('hidden');
      return;
    }
    strip.classList.remove('hidden');
    strip.innerHTML = '<span class="muted" style="font-size:12px">⭐ ' + tr('Favourite items', '즐겨찾는 아이템') + ':</span>' +
      favs.map(function (id) { var it = window.CATALOG_MAP[id]; if (!it) return ''; return '<span class="w2FavItem"><button type="button" class="btn small" data-buy="' + esc(id) + '">' + esc((it.icon || '') + ' ' + (lang() === 'ko' ? (it.ko || it.en) : it.en)) + '</button><button type="button" class="btn tiny" data-w2g="unfav" data-id="' + esc(id) + '" aria-label="' + tr('Remove favourite', '즐겨찾기 해제') + '">✕</button></span>'; }).join(' ');
  }
  function toggleFavItem(id) {
    if (!id) return;
    var i = P.fav.indexOf(id);
    if (i >= 0) P.fav.splice(i, 1); else { P.fav.unshift(id); P.fav = P.fav.slice(0, 8); }
    savePrefs(); renderFavStrip();
  }

  /* ══════════════════════════════════════════════════════════════════════
     MINI-CHALLENGES (#143–#144, #167–#168, #186)
     ══════════════════════════════════════════════════════════════════════ */
  var MINIS = [
    { id: 'clicks', name: 'Quick Fingers', ko: '빠른 손가락', desc: '10 clicks in 5 seconds', descKo: '5초에 10클릭', target: 10, unit: 'clicks' },
    { id: 'combo50', name: 'Combo 50', ko: '콤보 50', desc: 'Reach a 50 combo', descKo: '콤보 50 달성', target: 50, unit: 'combo' },
    { id: 'crit', name: 'Crit Collector', ko: '치명타 수집가', desc: '3 critical hits', descKo: '치명타 3회', target: 3, unit: 'crits' },
    { id: 'crate', name: 'Crate Opener', ko: '상자 개봉자', desc: 'Open 1 Lucky Drop crate', descKo: '행운 상자 1개 열기', target: 1, unit: 'crates' },
    { id: 'token', name: 'Event Fan', ko: '이벤트 팬', desc: 'Collect 5 event tokens', descKo: '이벤트 토큰 5개 모으기', target: 5, unit: 'tokens' },
    { id: 'clicks500', name: 'Daily 500', ko: '오늘 500클릭', desc: '500 manual clicks today', descKo: '오늘 수동 500클릭', target: 500, unit: 'clicks' }
  ];
  function miniEnsure() {
    if (P.miniDate !== today()) { P.miniDate = today(); P.mini = {}; savePrefsSoon(); }
    if (!P.mini.counts) P.mini.counts = {};
    if (!P.mini.done) P.mini.done = {};
  }
  function miniProgress(kind, n) {
    miniEnsure(); var c = P.mini.counts;
    if (kind === 'clicks') {
      c.clicks = (c.clicks || 0) + 1;
      c.rapid = (c.rapid || 0) + 1;
      c.clicks500 = (c.clicks500 || 0) + 1;
      clearTimeout(W2._rapidT); W2._rapidT = setTimeout(function () { P.mini.counts.rapid = 0; savePrefsSoon(); }, 5000);
      checkMini('clicks'); checkMini('clicks500');
    } else if (kind === 'combo50') { c.combo50 = Math.max(c.combo50 || 0, G().combo ? G().combo.count : 0); checkMini('combo50'); }
    else if (kind === 'crit') { c.crit = (c.crit || 0) + 1; checkMini('crit'); }
    else if (kind === 'crate') { c.crate = (c.crate || 0) + 1; checkMini('crate'); }
    else if (kind === 'token') { c.token = (c.token || 0) + 1; checkMini('token'); }
    savePrefsSoon();
  }
  function miniValue(m) {
    miniEnsure(); var c = P.mini.counts || {};
    if (m.id === 'combo50') return Math.min(m.target, c.combo50 || 0);
    if (m.id === 'clicks') return Math.min(m.target, c.rapid || 0);
    if (m.id === 'crit') return Math.min(m.target, c.crit || 0);
    if (m.id === 'crate') return Math.min(m.target, c.crate || 0);
    if (m.id === 'token') return Math.min(m.target, c.token || 0);
    if (m.id === 'clicks500') return Math.min(m.target, c.clicks500 || 0);
    return 0;
  }
  function checkMini(id) {
    var m = MINIS.filter(function (x) { return x.id === id; })[0]; if (!m) return;
    if (P.mini.done[id]) return;
    if (miniValue(m) >= m.target) {
      P.mini.done[id] = nowMs();
      var bonus = Math.max(manualValue() * 60, (st() ? st().score : 0) * 0.005);
      addScore(bonus, 'event'); burst('🏅', 10); w2tone(860, .15, .045);
      w2toast('🏅 ' + tr('Mini-challenge complete: ', '미니 챌린지 완료: ') + tr(m.name, m.ko) + ' (+' + fmt(bonus) + ')', 'ok', 3000);
    }
  }

  /* ── #145–#146 Daily streak freeze button ─────────────────────────────── */
  function freezeStatus() {
    var s = st(); if (!s) return { armed: false, ready: false, daysLeft: 0 };
    var used = s.streakFreezeUsedAt || 0; var ready = !used || (nowMs() - used > 7 * 86400000);
    var daysLeft = ready ? 0 : Math.ceil((7 * 86400000 - (nowMs() - used)) / 86400000);
    return { armed: P.freezeArmed === today(), ready: ready, daysLeft: daysLeft };
  }
  function armFreeze() {
    var fs = freezeStatus();
    if (!fs.ready) { w2toast('🧊 ' + tr('Streak freeze is on cooldown (' + fs.daysLeft + ' day(s) left).', '연속 출석 보호권 쿨다운 (' + fs.daysLeft + '일 남음).'), 'warn', 2600); return; }
    P.freezeArmed = fs.armed ? '' : today(); savePrefs();
    w2toast(fs.armed ? '🧊 ' + tr('Streak freeze disarmed', '연속 출석 보호 해제') : '🧊 ' + tr('Streak freeze armed for today — a missed day is protected.', '오늘 연속 출석 보호 준비 완료 — 하루를 놓쳐도 안전합니다.'), 'ok', 2600);
  }

  /* ── #147–#149 era bookmark + newest era jump ─────────────────────────── */
  function jumpToEra(id) {
    if (!window.ERA_MAP || !window.ERA_MAP[id]) return;
    var g = G(); g.activeEra = id;
    try { C.refresh(); } catch (e) { }
    w2toast('⏭️ ' + tr('Jumped to era: ', '시대로 이동: ') + (lang() === 'ko' ? (window.ERA_MAP[id].ko || window.ERA_MAP[id].en) : window.ERA_MAP[id].en), '', 1800);
  }
  function jumpNewest() { var eras = window.ERAS || []; if (!eras.length) return; jumpToEra(eras[newestEraIndex()].id); }
  function setBookmark() {
    var g = G(); var id = g.activeEra;
    if (P.eraBookmark === id) { P.eraBookmark = ''; w2toast(tr('Era bookmark cleared', '시대 북마크 해제'), ''); }
    else { P.eraBookmark = id; w2toast('⭐ ' + tr('Bookmarked era: ', '시대 북마크: ') + id, 'ok'); }
    savePrefs(); updateBar();
  }

  /* ── #153 clean screenshot mode ───────────────────────────────────────── */
  function toggleCleanMode() {
    var g = G(); g.cleanMode = !g.cleanMode; document.body.classList.toggle('clean-mode', g.cleanMode);
    w2toast(g.cleanMode ? '📸 ' + tr('Clean frame on — press Esc to exit', '깔끔 프레임 켜짐 — Esc로 종료') : '', '', 2000);
  }

  /* ── #155 comeback bonus ──────────────────────────────────────────────── */
  function checkComeback() {
    var s = st(); if (!s) return;
    var idle = nowMs() - (s.lastSavedAt || 0);
    if (idle > 7 * 86400000 && P.comebackClaimed !== s.lastSavedAt) {
      W2._comebackReady = true;
      var cb = $('w2ComebackChip'); if (cb) cb.classList.remove('hidden');
    }
  }
  function claimComeback() {
    var s = st(); if (!s) return;
    if (!W2._comebackReady) { w2toast(tr('Comeback bonus needs 7+ days away.', '복귀 보너스는 7일 이상 접속하지 않았을 때 받을 수 있습니다.'), 'warn'); return; }
    var bonus = Math.max(manualValue() * 180, (s.score || 0) * 0.05);
    addScore(bonus, 'gift'); P.comebackClaimed = s.lastSavedAt; W2._comebackReady = false; savePrefs();
    var cb = $('w2ComebackChip'); if (cb) cb.classList.add('hidden');
    burst('🎁', 14); chime(); w2toast('🎁 ' + tr('Comeback bonus claimed: +', '복귀 보너스 수령: +') + fmt(bonus), 'ok', 3200);
  }

  /* ── #159 auto-pin next claimable task ────────────────────────────────── */
  function autoPinTask() {
    var id = ''; try { id = localStorage.getItem('clicker_task_pin_v1') || ''; } catch (e) { }
    var ap = $('w2AutoPinChip');
    if (id) { if (id !== W2.autoPinId) W2.autoPinId = id; if (ap) ap.classList.toggle('hidden', true); return; }
    try {
      var list = C.claimableTasks ? C.claimableTasks() : [];
      if (list && list.length) {
        try { localStorage.setItem('clicker_task_pin_v1', list[0]); } catch (e2) { }
        W2.autoPinId = list[0];
        if (ap) { ap.classList.remove('hidden'); ap.textContent = '📌 ' + tr('Auto-pinned task: ', '과제 자동 고정: ') + list[0] + ' (claimable!)'; }
      } else if (ap) ap.classList.add('hidden');
    } catch (e) { }
  }

  /* ── #156 What's New unread dot ───────────────────────────────────────── */
  function markWhatsNewSeen() { if (P.seenW2 !== '2.0') { P.seenW2 = '2.0'; savePrefs(); } var dot = $('w2UnreadDot'); if (dot) dot.classList.add('hidden'); }

  /* ══════════════════════════════════════════════════════════════════════
     WAVE 2 HUB MODAL (#161–#162, #179–#183, #243, #275)
     ══════════════════════════════════════════════════════════════════════ */
  function sec(id, title, inner, desc) {
    var collapsed = !!(P.hubCollapsed && P.hubCollapsed[id]);
    return '<div class="w2HubSec' + (collapsed ? ' w2Collapsed' : '') + '" data-w2sec="' + esc(id) + '"><h4 data-w2g="sec-toggle" data-sec="' + esc(id) + '" role="button" tabindex="0">' + (collapsed ? '▸ ' : '▾ ') + title + '</h4>' + (desc ? '<p class="w2Desc">' + desc + '</p>' : '') + '<div class="w2SecBody">' + inner + '</div></div>';
  }
  function hubTabDescHtml(tab) {
    var d = {
      events: tr('Seasonal event status — set by your admin. See the bonus and collect tokens.', '계절 이벤트 현황 — 관리자가 설정합니다. 보너스 확인과 토큰 모으기.'),
      cosmetics: tr('Spacebar skins, keycap tier, combo tiers, era sky, theme rotation and accent hue.', '스페이스바 스킨, 키캡 등급, 콤보 등급, 시대 하늘, 테마 순환, 강조 색조.'),
      tools: tr('Play now (crates, reactions, showcase) plus mini-challenges, streak freeze, bookmark, rhythm, rival, backup and test tools.', '지금 해보기(상자, 반응, 쇼케이스)와 미니 챌린지, 연속 출석 보호, 북마크, 리듬, 라이벌, 백업·테스트 도구.'),
      settings: tr('Display & accessibility, input & audio, and preferences backup.', '화면·접근성, 입력·오디오, 설정 백업.'),
      about: tr('What Wave 2 includes and the full feature list.', '웨이브 2 구성과 전체 기능 목록.')
    };
    return '<p class="w2Desc w2TabDesc" id="w2HubTabDesc">' + (d[tab] || '') + '</p>';
  }
  function hubTabsHtml(tab) {
    return [['events', '🎉 ' + tr('Events', '이벤트')], ['cosmetics', '🎨 ' + tr('Cosmetics', '꾸미기')], ['tools', '🧰 ' + tr('Tools', '도구')], ['settings', '⚙️ ' + tr('Settings', '설정')], ['about', 'ℹ️ ' + tr('About', '정보')]]
      .map(function (x) { return '<button type="button" class="' + (tab === x[0] ? 'active' : '') + '" data-w2g="tab" data-tab="' + x[0] + '">' + x[1] + '</button>'; }).join('');
  }
  function hubEventsHtml() {
    /* Read-only: the event mode is set globally by the admin (economy/events/mode) — players cannot change it. */
    var cur = curEventKey(); var e = curEvent();
    var evDesc = tr('What today’s seasonal event is, its bonus and your token progress — set globally by the admin.', '오늘의 계절 이벤트, 보너스, 토큰 진행도 — 관리자가 전체에 설정합니다.');
    var adminNote = '<p class="w2HubMsg" id="w2EvAdminNote">🌍 ' + tr('Event mode is set globally by the admin for all players.', '이벤트 모드는 관리자가 모든 플레이어에게 일괄 설정합니다.') + '</p>';
    if (cur === 'none') {
      return sec('ev-mode', '🎉 ' + tr('Seasonal event mode', '계절 이벤트 모드'), adminNote +
        '<p class="w2HubMsg" id="w2EvNone">' + tr('No event running — your admin sets event mode for everyone.', '진행 중인 이벤트가 없습니다 — 관리자가 모든 플레이어의 이벤트 모드를 설정합니다.') + '</p>', evDesc);
    }
    var pct = Math.round((e.bonus - 1) * 100); var pts = evPoints(cur);
    var curHtml = '<div class="w2HubMsg" id="w2EvCurrent"><span style="font-size:22px">' + e.icon + '</span> <b>' + esc(tr(e.name, e.ko)) + '</b> <span class="pill">' + tr('set by admin', '관리자 설정') + '</span></div>' +
      '<p class="w2HubMsg" id="w2EvDesc">' + esc(tr(e.desc, e.descKo)) + '</p>' +
      '<div class="w2DryMeta"><span class="pill" id="w2EvBonus">🎁 ' + tr('Bonus', '보너스') + ' +' + pct + '%</span><span class="pill" id="w2EvGoal">🎯 ' + tr('Goal ', '목표 ') + e.goal + '</span><span class="pill" id="w2EvProgress">' + e.icon + ' ' + pts + ' / ' + e.goal + (evDone(cur) ? ' ✓' : '') + '</span> ' + snowmanMeter() +
      ' <button type="button" class="btn small" data-w2g="spawn-token">' + tr('✨ Spawn a token now', '✨ 토큰 하나 띄우기') + '</button></div>' +
      '<p class="w2HubMsg">' + tr('Collectible tokens spawn every ~10 s; each gives a small bonus and counts toward the goal.', '약 10초마다 수집 토큰이 나타나며, 모을 때마다 작은 보너스와 목표 진행도가 쌓입니다.') + '</p>';
    return sec('ev-mode', '🎉 ' + tr('Seasonal event mode', '계절 이벤트 모드'), adminNote + curHtml, evDesc);
  }
  function hubCosmeticsHtml() {
    var s = st(); var skins = SKINS.map(function (sk) {
      return '<button type="button" class="w2Swatch' + ((P.skin || 'classic') === sk[0] ? ' active' : '') + '" data-w2g="skin" data-skin="' + sk[0] + '"><i style="background:' + sk[3] + '"></i> ' + esc(tr(sk[1], sk[2])) + '</button>';
    }).join('');
    var clicks = s ? (s.totalManualClicks || 0) : 0; var ci = capIndexOf(clicks); var nextTier = ci < CAP_TIERS.length - 1 ? CAP_TIERS[ci + 1] : null;
    var capProg = nextTier ? Math.round(((clicks - CAP_TIERS[ci].min) / (nextTier.min - CAP_TIERS[ci].min)) * 100) : 100;
    var cap = '<p class="w2HubMsg">' + tr('Current tier: ', '현재 등급: ') + '<b>' + tr(CAP_TIERS[ci].name, CAP_TIERS[ci].ko) + '</b> · ' + fmt(clicks) + ' ' + tr('clicks', '클릭') + (nextTier ? ' → ' + tr(nextTier.name, nextTier.ko) + ' @ ' + fmt(nextTier.min) + ' (' + capProg + '%)' : ' · ' + tr('MAX tier!', '최고 등급!')) + '</p>' +
      '<div class="w2SnowmanBar" style="width:100%"><i style="width:' + capProg + '%"></i></div>';
    var combos = '<div class="w2Grid3">' + COMBO_TIERS.slice(1).map(function (t, i) { var on = comboIndexOf(G().combo ? G().combo.count : 0) === i + 1; return '<div class="w2MiniCard' + (on ? ' done' : '') + '"><b>' + tr(t.name, t.ko) + ' ×' + t.mult + '</b>' + tr('combo ≥ ', '콤보 ≥ ') + t.min + '</div>'; }).join('') + '</div>';
    var sky = '<p class="w2HubMsg">' + tr('Current sky stage: ', '현재 하늘 단계: ') + '<b>' + tr(SKY_NAMES[W2.lastSky < 0 ? 0 : W2.lastSky][0], SKY_NAMES[W2.lastSky < 0 ? 0 : W2.lastSky][1]) + '</b> · ' + SKY_NAMES.map(function (x, i) { return (i === (W2.lastSky < 0 ? 0 : W2.lastSky) ? '● ' : '○ ') + tr(x[0], x[1]); }).join(' · ') + '</p>';
    var owned = (window.THEMES || []).filter(function (t) { return themeOwnedCheck(t.id); });
    var rot = '<div class="w2DryMeta"><button type="button" class="btn small ' + (P.rotOn ? 'btn-primary' : '') + '" data-w2g="rot-toggle">' + (P.rotOn ? '⏸️ ' + tr('Rotation ON', '자동 순환 켜짐') : '▶️ ' + tr('Auto-rotate favourites', '즐겨찾기 자동 순환')) + '</button>' +
      '<label class="w2RangeRow">⏱️ ' + tr('every', '간격') + ' <select id="w2RotSec" class="w2Chip"><option value="30"' + (Number(P.rotSec) === 30 ? ' selected' : '') + '>30s</option><option value="60"' + (Number(P.rotSec) === 60 ? ' selected' : '') + '>60s</option><option value="120"' + (Number(P.rotSec) === 120 ? ' selected' : '') + '>120s</option><option value="300"' + (Number(P.rotSec) === 300 ? ' selected' : '') + '>300s</option></select></label></div>' +
      '<div class="w2HubGrid">' + owned.map(function (t) { var on = P.favThemes.indexOf(t.id) >= 0; return '<button type="button" class="w2Swatch' + (on ? ' active' : '') + '" data-w2g="rot-fav" data-theme="' + esc(t.id) + '">' + (on ? '★ ' : '☆ ') + esc((t.icon || '🎨') + ' ' + (lang() === 'ko' ? (t.ko || t.en) : t.en)) + '</button>'; }).join('') + '</div>';
    var hue = (s && s.settings && s.settings.accentHue) || 0;
    var hueRow = '<div class="w2RangeRow">🌈 ' + tr('Accent hue', '강조 색조') + ' <input type="range" id="w2AccentHue" min="0" max="360" step="5" value="' + hue + '"><b id="w2AccentHueVal">' + hue + '°</b></div>';
    return sec('skins', '⌨️ ' + tr('Spacebar Skin Gallery', '스페이스바 스킨 갤러리'), '<div class="w2HubGrid">' + skins + '</div>', tr('Tap a skin to change your spacebar look instantly.', '스킨을 누르면 스페이스바 모양이 바로 바뀝니다.')) +
      sec('keycap', '⌨️ ' + tr('Keycap wear & glow tier', '키캡 마모 · 글로우 등급'), cap, tr('Your keycap tier grows with total clicks — higher tiers glow.', '총 클릭 수에 따라 키캡 등급이 올라가고 더 빛납니다.')) +
      sec('combo', '🔥 ' + tr('Combo tiers', '콤보 등급'), combos, tr('Keep clicking fast to raise your combo tier — each tier adds extra score per click.', '빠르게 계속 클릭하면 콤보 등급이 올라가고 클릭마다 보너스 점수가 붙습니다.')) +
      sec('sky', '🌤️ ' + tr('Era sky evolution', '시대 하늘 진화'), sky, tr('The background sky evolves as you unlock new eras.', '새 시대를 해금할수록 배경 하늘도 변합니다.')) +
      sec('rotation', '🎨 ' + tr('Favourite themes rotation', '즐겨찾기 테마 순환'), rot, tr('Tick favourite themes, then let the game rotate them automatically every few seconds.', '즐겨찾는 테마를 고르면 몇 초마다 자동으로 순환합니다.')) +
      sec('hue', '🌈 ' + tr('Custom accent hue', '강조 색조 조절'), hueRow, tr('Drag to tune the accent colour of buttons and highlights.', '드래그해서 버튼과 강조 색을 바꿉니다.'));
  }
  function hubToolsHtml() {
    miniEnsure();
    var miniCards = MINIS.map(function (m) {
      var v = miniValue(m); var done = !!(P.mini.done && P.mini.done[m.id]);
      return '<div class="w2MiniCard' + (done ? ' done' : '') + '" data-w2mini="' + m.id + '"><b>' + (done ? '🏅 ' : '') + esc(tr(m.name, m.ko)) + '</b>' + esc(tr(m.desc, m.descKo)) + '<div class="w2SnowmanBar" style="width:100%;margin-top:4px"><i style="width:' + Math.round((v / m.target) * 100) + '%"></i></div><span class="muted">' + v + ' / ' + m.target + (done ? ' ✓' : '') + '</span></div>';
    }).join('');
    var fs = freezeStatus();
    var freeze = '<p class="w2HubMsg">' + (fs.ready ? (fs.armed ? tr('Freeze armed for today ✓', '오늘 보호 준비 완료 ✓') : tr('Freeze available now.', '지금 보호권을 사용할 수 있습니다.')) : tr('Cooldown: ', '쿨다운: ') + fs.daysLeft + tr(' day(s) left.', '일 남음.')) + '</p><button type="button" class="btn small" data-w2g="freeze">🧊 ' + (fs.armed ? tr('Disarm streak freeze', '연속 출석 보호 해제') : tr('Arm streak freeze', '연속 출석 보호 켜기')) + '</button>';
    var era = P.eraBookmark ? ((window.ERA_MAP || {})[P.eraBookmark] || {}).en || P.eraBookmark : tr('none', '없음');
    var bm = '<p class="w2HubMsg">' + tr('Bookmarked era: ', '북마크된 시대: ') + '<b>' + esc(era) + '</b> · ' + tr('current: ', '현재: ') + esc(G().activeEra || '—') + '</p><div class="rowGap"><button type="button" class="btn small" data-w2g="bookmark-set">⭐ ' + (P.eraBookmark ? tr('Toggle bookmark on current era', '현재 시대 북마크 토글') : tr('Bookmark current era', '현재 시대 북마크')) + '</button><button type="button" class="btn small" data-w2g="jump-newest">⏭️ ' + tr('Jump to newest era', '최신 시대로 이동') + '</button></div>';
    var rhythm = '<div class="w2Rhythm" id="w2RhythmBars" aria-label="' + tr('Clicks per second, last 60 seconds', '최근 60초 초당 클릭 수') + '"></div><p class="w2HubMsg">' + tr('Last 60 seconds of manual clicks — peaks show your rhythm.', '최근 60초 수동 클릭 — 봉우리가 리듬을 보여줍니다.') + '</p>';
    var r = rivalInfo();
    var rival = '<p class="w2HubMsg">' + esc(r ? r.text : tr('No leaderboard data yet.', '아직 순위표 데이터가 없습니다.')) + (r && r.rank > 1 ? ' · ' + tr('Rank #', '순위 #') + r.rank : '') + '</p>';
    var corrupt = (W2.corruptQuarantined && W2.corruptQuarantined.length) ? '<div class="w2HubMsg">🛟 ' + tr('Quarantined corrupt local saves: ', '분리된 손상 로컬 세이브: ') + esc(W2.corruptQuarantined.join(', ')) + ' <button type="button" class="btn tiny" data-w2g="corrupt-clear">' + tr('Delete backups', '백업 삭제') + '</button></div>' : '';
    var saved = P.lastBackupAt ? tr('Last backup: ', '마지막 백업: ') + new Date(P.lastBackupAt).toLocaleString() : tr('No backup exported yet.', '아직 백업을 내보내지 않았습니다.');
    var showOn = !!W2.showcase; var cleanOn = !!(G() && G().cleanMode);
    var play = '<div class="rowGap">' +
      '<button type="button" class="btn small btn-primary" data-w2g="spawn-crate">🎁 ' + tr('Open a Lucky Drop crate', '행운 상자 열기') + '</button>' +
      '<button type="button" class="btn small" data-w2g="spawn-reaction">⚡ ' + tr('Start a Reaction Flash', '반응 플래시 시작') + '</button>' +
      '<button type="button" class="btn small ' + (showOn ? 'btn-primary' : '') + '" data-w2g="showcase-toggle">🎬 ' + (showOn ? tr('Showcase mode: ON (tap to exit)', '쇼케이스 모드: 켜짐 (눌러서 종료)') : tr('Showcase mode: OFF', '쇼케이스 모드: 꺼짐')) + '</button>' +
      '</div>' +
      '<p class="w2HubMsg">' + tr('Lucky Drop crates and Reaction Flash also appear on their own while you click. Showcase mode turns the screen into a big classroom TV counter.', '행운 상자와 반응 플래시는 클릭 중에 저절로도 나타납니다. 쇼케이스 모드는 화면을 전광판용 큰 점수판으로 바꿉니다.') + '</p>';
    var actions = '<div class="rowGap">' +
      '<button type="button" class="btn small btn-primary" data-w2g="speedrun-card">🖨️ ' + tr('Speedrun Card (print)', '스피드런 카드 (인쇄)') + '</button>' +
      '<button type="button" class="btn small ' + (cleanOn ? 'btn-primary' : '') + '" data-w2g="clean-toggle">📸 ' + (cleanOn ? tr('Clean screenshot mode: ON (tap to exit)', '깔끔 스크린샷 모드: 켜짐 (눌러서 종료)') : tr('Clean screenshot mode: OFF', '깔끔 스크린샷 모드: 꺼짐')) + '</button>' +
      '<button type="button" class="btn small" data-w2g="glossary">📖 ' + tr('Error-code glossary', '오류 코드 용어집') + '</button>' +
      '<button type="button" class="btn small" data-w2g="backup-export">💾 ' + tr('Export versioned backup', '버전 백업 내보내기') + '</button>' +
      '<button type="button" class="btn small" data-w2g="copy-diag">📋 ' + tr('Copy diagnostics', '진단 정보 복사') + '</button>' +
      '<button type="button" class="btn small" data-w2g="self-test">🧪 ' + tr('Run self-test', '자가 테스트') + '</button>' +
      '<button type="button" class="btn small btn-danger" data-w2g="reset-prefs">↺ ' + tr('Reset Wave 2 prefs', '웨이브 2 설정 초기화') + '</button></div>' +
      '<p class="w2HubMsg">' + esc(saved) + '</p>' + corrupt + '<div id="w2SelfOut" class="w2HubMsg">' + (W2.selfTestOut || '') + '</div>';
    var stats = '<div class="w2Grid3" id="w2HubStats">' + hubStatsHtml() + '</div>';
    return sec('play', '🎮 ' + tr('Play now', '지금 해보기'), play, tr('Open a Lucky Drop crate or start a Reaction Flash right now — no waiting for a random spawn. Toggle Showcase mode here too.', '지금 바로 행운 상자를 열거나 반응 플래시를 시작합니다 — 무작위 등장을 기다리지 않아도 됩니다. 쇼케이스 모드도 여기서 켜고 끕니다.')) +
      sec('mini', '🏅 ' + tr('Mini-challenge badges (daily)', '미니 챌린지 배지 (매일)'), '<div class="w2HubGrid">' + miniCards + '</div>', tr('Six daily mini-challenges — bars fill as you play.', '매일 6개의 미니 챌린지 — 플레이할수록 게이지가 차오릅니다.')) +
      sec('freeze', '🧊 ' + tr('Daily streak freeze', '연속 출석 보호'), freeze, tr('Arm a streak freeze to protect your daily streak for one missed day.', '연속 출석 보호권을 켜 두면 하루 빠져도 연속 접속이 유지됩니다.')) +
      sec('bookmark', '⭐ ' + tr('Era bookmark & jump', '시대 북마크 · 이동'), bm, tr('Bookmark the era you are on and jump back to it (or the newest era) with one tap.', '현재 시대를 북마크해 두고 한 번에 돌아오거나 최신 시대로 이동합니다.')) +
      sec('rhythm', '📈 ' + tr('Click rhythm — 60 s bar chart', '클릭 리듬 — 60초 막대 그래프'), rhythm, tr('One bar per second — see your clicking rhythm over the last minute.', '1초에 막대 하나 — 최근 1분 동안의 클릭 리듬을 보여줍니다.')) +
      sec('rival', '🥇 ' + tr('Rival tracker', '라이벌 추적'), rival, tr('The player directly above you on the leaderboard and how far ahead they are.', '리더보드에서 바로 위에 있는 플레이어와 점수 차이를 보여줍니다.')) +
      sec('actions', '🧰 ' + tr('Tools & backup', '도구 · 백업'), actions, tr('One-tap tools: speedrun card, clean screenshot mode, glossary, backup, diagnostics, self-test and reset.', '원탭 도구: 스피드런 카드, 깔끔 스크린샷 모드, 용어집, 백업, 진단, 자가 테스트, 초기화.')) +
      sec('stats', '📊 ' + tr('Wave 2 stats', '웨이브 2 통계'), stats, tr('Today’s Wave 2 counters at a glance.', '오늘의 웨이브 2 기록을 한눈에.'));
  }
  function hubStatsHtml() {
    var s = st() || {};
    var cards = [
      [tr('Wave 2 earned', '웨이브 2 획득'), fmt(P.w2Earned || 0)],
      [tr('Super crits', '슈퍼 크리티컬'), String(W2.superCrits || 0)],
      [tr('Crates opened', '상자 개봉'), String(P.cratesToday || 0) + ' / ' + tr('today', '오늘')],
      [tr('Tokens today', '오늘 토큰'), String(P.tokensToday || 0)],
      [tr('Reaction hits', '반응 성공'), String(P.reactionHits || 0)],
      [tr('Combo bonus', '콤보 보너스'), fmt(W2.comboBonusToday || 0)]
    ];
    return cards.map(function (c) { return '<div class="w2MiniCard"><b>' + esc(c[1]) + '</b>' + esc(c[0]) + '</div>'; }).join('');
  }
  function hubSettingsHtml() {
    var s = st(); var stt = (s && s.settings) || {};
    var font = Number(stt.fontScale) || 100; var sbSize = stt.spacebarSize || 'normal';
    var kb = stt.keybind || 'Space'; var kbs = ['Space', 'f', 'j', 'k', 'o', 'q', 'x']; var reservedKbs = ['b', 't', 's', 'p', 'm'];
    var range = function (id, label, val, min, max, step) { return '<div class="w2RangeRow">' + label + ' <input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"><b class="w2RangeVal">' + val + '</b></div>'; };
    return sec('display', '🖥️ ' + tr('Display & accessibility', '화면 · 접근성'),
      range('w2SetFontScale', '🔠 ' + tr('Font size', '글자 크기'), font, 90, 120, 5) +
      '<div class="w2RangeRow">⌨️ ' + tr('Spacebar size', '스페이스바 크기') + ' <select id="w2SetSpacebarSize" class="w2Chip"><option value="compact"' + (sbSize === 'compact' ? ' selected' : '') + '>' + tr('Compact', '작게') + '</option><option value="normal"' + (sbSize === 'normal' ? ' selected' : '') + '>' + tr('Normal', '보통') + '</option><option value="giant"' + (sbSize === 'giant' ? ' selected' : '') + '>' + tr('Giant', '크게') + '</option></select></div>' +
      '<label class="chk"><input type="checkbox" id="w2SetReduceMotion"' + (stt.reduceMotion === true ? ' checked' : '') + '> 🎞️ ' + tr('Reduce motion (prefers-reduced-motion)', '움직임 줄이기') + '</label>', tr('Font size, spacebar size and reduced motion — applied immediately.', '글자 크기, 스페이스바 크기, 움직임 줄이기 — 바로 적용됩니다.')) +
      sec('input', '🎮 ' + tr('Input & audio', '입력 · 오디오'),
        '<label class="chk"><input type="checkbox" id="w2SetDualKey"' + (stt.dualKey !== false ? ' checked' : '') + '> ⌨️ ' + tr('Dual-key mode (Space + F)', '듀얼 키 모드 (스페이스 + F)') + '</label>' +
        '<div class="w2RangeRow">⌨️ ' + tr('Main key bind', '주 키 설정') + ' <select id="w2SetKeybind" class="w2Chip">' + kbs.map(function (k) { return '<option value="' + k + '"' + (kb === k ? ' selected' : '') + '>' + (k === 'Space' ? 'Space' : k.toUpperCase()) + '</option>'; }).join('') + reservedKbs.map(function (k) { return '<option value="' + k + '"' + (kb === k ? ' selected' : '') + '>' + k.toUpperCase() + ' (reserved)</option>'; }).join('') + '</select> <small class="muted">' + tr('B/T/S/U/M/P are reserved hotkeys', 'B/T/S/U/M/P는 예약 단축키') + '</small></div>' +
        range('w2SetVolClick', '🖱️ ' + tr('Click volume', '클릭 음량'), Math.round((stt.volClick === undefined ? 0.6 : stt.volClick) * 100), 0, 100, 5) +
        range('w2SetVolUi', '🔔 ' + tr('UI volume', 'UI 음량'), Math.round((stt.volUi === undefined ? 0.7 : stt.volUi) * 100), 0, 100, 5) +
        range('w2SetVolFanfare', '🎺 ' + tr('Fanfare volume', '팡파레 음량'), Math.round((stt.volFanfare === undefined ? 0.8 : stt.volFanfare) * 100), 0, 100, 5) +
        '<button type="button" class="btn small" data-w2g="mute1h">🔇 ' + tr('Quick mute 1 hour', '1시간 빠른 음소거') + '</button>', tr('Dual-key mode, main key bind, click/UI/fanfare volumes and a 1-hour quick mute.', '듀얼 키 모드, 주 키 설정, 클릭·UI·팡파레 음량, 1시간 빠른 음소거.')) +
      sec('prefs', '🗂️ ' + tr('Wave 2 preferences', '웨이브 2 설정 파일'),
        '<div class="rowGap"><button type="button" class="btn small" data-w2g="prefs-export">📤 ' + tr('Export prefs', '설정 내보내기') + '</button><button type="button" class="btn small" data-w2g="prefs-import">📥 ' + tr('Import prefs', '설정 가져오기') + '</button></div>' +
        '<textarea id="w2PrefsOut" rows="2" class="w2Chip" style="width:100%" readonly placeholder="' + tr('Exported prefs JSON appears here', '내보낸 설정 JSON이 여기에 표시됩니다') + '"></textarea>' +
        '<textarea id="w2PrefsIn" rows="2" class="w2Chip" style="width:100%" placeholder="' + tr('Paste prefs JSON here, then Import', '설정 JSON을 붙여넣고 가져오기') + '"></textarea>', tr('Back up or restore your Wave 2 settings as JSON.', '웨이브 2 설정을 JSON으로 백업하거나 복원합니다.'));
  }
  function hubAboutHtml() {
    var s = st() || {};
    return sec('about', '🌟 Clicker_Game — Wave 2 (v1.1.1)',
      '<p class="w2HubMsg">' + tr('Wave 2 adds 200 player-facing features (#101–#300 of the Wave 2 release): seasonal events, combo tiers, critical chain, lucky crates, reaction mini-games, 12 keycap skins, keycap wear tiers, era sky evolution, era celebrations, favourites, theme rotation, mini-challenges, streak freeze, era bookmark, showcase mode, greeting, comeback bonus, rival tracker, rhythm chart, speedrun card and a full accessibility/settings pack.', '웨이브 2는 플레이어 기능 200개(#101–#300)를 추가합니다: 계절 이벤트, 콤보 등급, 치명타 체인, 행운 상자, 반응 미니게임, 키캡 스킨 12종, 키캡 등급, 시대 하늘 진화, 시대 해금 축하, 즐겨찾기, 테마 순환, 미니 챌린지, 연속 출석 보호, 시대 북마크, 쇼케이스 모드, 인사말, 복귀 보너스, 라이벌 추적, 리듬 그래프, 스피드런 카드와 접근성·설정 묶음을 포함합니다.') + '</p>' +
      '<ul class="w2HubMsg"><li>🛡️ ' + tr('Admin Wave 2 Power Pack: 100 new console tools (§1–§100)', '관리자 웨이브 2 파워 팩: 새 콘솔 도구 100개 (§1–§100)') + '</li>' +
      '<li>🎮 ' + tr('Player gameplay, progression, cosmetics & events: §101–§200 (this file)', '플레이어 게임플레이·성장·꾸미기·이벤트: §101–§200 (이 파일)') + '</li>' +
      '<li>♿ ' + tr('Polish, accessibility, performance & testing tools: §201–§300', '다듬기·접근성·성능·테스트 도구: §201–§300') + '</li>' +
      '<li>📄 <a href="../FEATURES_WAVE2_300.md" target="_blank" rel="noopener">FEATURES_WAVE2_300.md</a></li></ul>' +
      '<p class="w2HubMsg">' + tr('Offline note: there is no service worker — progress is kept locally and synced when back online.', '오프라인 안내: 서비스 워커는 없습니다 — 진행 상황은 로컬에 보관되고 다시 연결되면 동기화됩니다.') + '</p>' +
      '<p class="w2HubMsg">' + tr('Player stats: lifetime ', '플레이어 통계: 누적 ') + fmt(s.lifetimeScore || 0) + ' · ' + fmt(s.totalManualClicks || 0) + ' ' + tr('clicks', '클릭') + '</p>', tr('What Wave 2 includes and where the full 300-row list lives.', '웨이브 2 구성과 300행 전체 목록 위치 안내.'));
  }
  /* #254 emoji-only hub: every icon is an emoji glyph — zero external image requests */
  function hubHtml() {
    var tab = P.hubTab || 'events';
    if (['events', 'cosmetics', 'tools', 'settings', 'about'].indexOf(tab) < 0) tab = 'events';
    var body = tab === 'events' ? hubEventsHtml() : tab === 'cosmetics' ? hubCosmeticsHtml() : tab === 'tools' ? hubToolsHtml() : tab === 'settings' ? hubSettingsHtml() : hubAboutHtml();
    return '<div class="w2HubBody" id="w2HubBody">' +
      '<div class="w2HubTabs">' + hubTabsHtml(tab) + '</div>' +
      '<div class="w2RowGap" style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><span class="w2SearchWrap"><input type="search" id="w2HubSearch" class="w2Chip" style="min-width:180px;padding:6px 26px 6px 10px" placeholder="🔍 ' + tr('Search all Wave 2 tools…', '모든 웨이브 2 도구 검색…') + '" value="' + esc(W2.hubSearch || '') + '"><button type="button" id="w2HubSearchClear" class="w2SearchClear" aria-label="' + tr('Clear', '지우기') + '">×</button></span>' +
      '<span class="muted" style="font-size:11.5px">v1.1.1 · Wave 2</span></div>' +
      '<div id="w2HubResults" class="w2HubResults hidden"></div>' +
      hubTabDescHtml(tab) +
      body + '</div>';
  }
  function rerenderHub() {
    if (!G().modal || G().modal !== 'w2hub') return;
    var body = $('modalBody'); if (!body) return;
    body.innerHTML = hubHtml();
    applyHubSearch();
    updateHubDynamic();
  }
  /* #233 a11y: move keyboard focus to the active hub tab after opening */
  function focusHubTab() {
    try { var b = document.querySelector('#w2HubBody .w2HubTabs button.active'); if (b) b.focus(); } catch (e) { }
  }
  function openHub(tab) {
    if (tab) P.hubTab = tab;
    try { C.openModal('w2hub', '🌟 ' + tr('Wave 2 Hub', '웨이브 2 허브'), hubHtml()); } catch (e) { return; }
    markWhatsNewSeen();
    applyHubSearch();
    updateHubDynamic();
    focusHubTab();
  }
  /* Global quick-find registry: every Wave 2 tool, on any tab, searchable in one box (keyword EN + KO). */
  function hubToolRegistry() {
    return [
      { id: 'events', tab: 'events', sec: 'ev-mode', en: 'Event status', ko: '이벤트 상태', descEn: 'Today’s seasonal event, bonus and token progress', descKo: '오늘의 계절 이벤트·보너스·토큰 진행도', kw: 'event token seasonal spring summer chuseok winter newyear aprilfools 이벤트 토큰' },
      { id: 'play-crate', tab: 'tools', sec: 'play', en: 'Lucky Drop crate', ko: '행운 상자', descEn: 'Open a crate right now', descKo: '지금 바로 상자 열기', kw: 'crate box drop lucky 상자 박스', act: 'spawn-crate' },
      { id: 'play-reaction', tab: 'tools', sec: 'play', en: 'Reaction Flash', ko: '반응 플래시', descEn: 'Start the reaction mini-game right now', descKo: '지금 바로 반응 미니게임 시작', kw: 'reaction flash minigame 반응', act: 'spawn-reaction' },
      { id: 'showcase', tab: 'tools', sec: 'play', en: 'Showcase mode', ko: '쇼케이스 모드', descEn: 'Big-screen classroom TV counter', descKo: '전광판용 큰 점수 화면', kw: 'showcase tv classroom big screen 전광판', act: 'showcase-toggle' },
      { id: 'skins', tab: 'cosmetics', sec: 'skins', en: 'Spacebar skins', ko: '스페이스바 스킨', descEn: '12 keycap skins — tap to apply', descKo: '키캡 스킨 12종 — 눌러서 적용', kw: 'skin keycap spacebar look 스킨 키캡' },
      { id: 'keycap', tab: 'cosmetics', sec: 'keycap', en: 'Keycap wear tier', ko: '키캡 등급', descEn: 'Bronze → Silver → Gold → Diamond → Cosmic', descKo: '브론즈 → 실버 → 골드 → 다이아 → 코스믹', kw: 'keycap tier wear glow 등급 마모' },
      { id: 'combo', tab: 'cosmetics', sec: 'combo', en: 'Combo tiers', ko: '콤보 등급', descEn: 'Higher combo tiers add more score per click', descKo: '콤보 등급이 높을수록 점수 보너스', kw: 'combo tier streak 콤보' },
      { id: 'sky', tab: 'cosmetics', sec: 'sky', en: 'Era sky evolution', ko: '시대 하늘 진화', descEn: 'Sky changes with unlocked eras', descKo: '시대 해금에 따라 하늘 변화', kw: 'sky background era 하늘 배경' },
      { id: 'rotation', tab: 'cosmetics', sec: 'rotation', en: 'Theme rotation', ko: '테마 순환', descEn: 'Auto-rotate favourite themes', descKo: '즐겨찾기 테마 자동 순환', kw: 'theme rotation favourite rotate 테마 순환 즐겨찾기', act: 'rot-toggle' },
      { id: 'hue', tab: 'cosmetics', sec: 'hue', en: 'Accent hue', ko: '강조 색조', descEn: 'Tune the accent colour of the UI', descKo: 'UI 강조 색을 조절', kw: 'accent hue color colour 색조 색상' },
      { id: 'mini', tab: 'tools', sec: 'mini', en: 'Mini challenges', ko: '미니 챌린지', descEn: 'Six daily mini-challenges and badges', descKo: '매일 6개 미니 챌린지와 배지', kw: 'mini challenge badge daily 미니 챌린지 배지' },
      { id: 'freeze', tab: 'tools', sec: 'freeze', en: 'Streak freeze', ko: '연속 출석 보호', descEn: 'Protect your daily streak for one missed day', descKo: '하루 빠져도 연속 출석 유지', kw: 'streak freeze shield 연속 출석 보호', act: 'freeze' },
      { id: 'bookmark', tab: 'tools', sec: 'bookmark', en: 'Era bookmark', ko: '시대 북마크', descEn: 'Bookmark and jump to an era', descKo: '시대를 북마크하고 이동', kw: 'era bookmark jump 시대 북마크 이동', act: 'bookmark-set' },
      { id: 'rhythm', tab: 'tools', sec: 'rhythm', en: 'Rhythm chart', ko: '리듬 그래프', descEn: 'Clicks per second over the last 60 seconds', descKo: '최근 60초 초당 클릭 막대그래프', kw: 'rhythm chart graph cps 막대 그래프 리듬' },
      { id: 'rival', tab: 'tools', sec: 'rival', en: 'Rival tracker', ko: '라이벌 추적', descEn: 'The player right above you on the board', descKo: '순위표에서 바로 위 플레이어', kw: 'rival rank leaderboard competitive 라이벌 순위' },
      { id: 'speedrun', tab: 'tools', sec: 'actions', en: 'Speedrun card', ko: '스피드런 카드', descEn: 'Printable stats card', descKo: '인쇄용 스탯 카드', kw: 'speedrun card print pdf 스피드런 카드 인쇄', act: 'speedrun-card' },
      { id: 'clean', tab: 'tools', sec: 'actions', en: 'Clean screenshot mode', ko: '깔끔 스크린샷 모드', descEn: 'Hide the UI for a clean screenshot', descKo: 'UI를 숨긴 깔끔한 스크린샷', kw: 'clean screenshot photo mode 스크린샷 캡처', act: 'clean-toggle' },
      { id: 'glossary', tab: 'tools', sec: 'actions', en: 'Error-code glossary', ko: '오류 코드 용어집', descEn: 'What each error code means', descKo: '오류 코드 설명', kw: 'glossary error code help 용어집 오류', act: 'glossary' },
      { id: 'backup', tab: 'tools', sec: 'actions', en: 'Versioned backup export', ko: '버전 백업 내보내기', descEn: 'Download a versioned backup file', descKo: '버전 백업 파일 내려받기', kw: 'backup export save 백업 내보내기', act: 'backup-export' },
      { id: 'diag', tab: 'tools', sec: 'actions', en: 'Copy diagnostics', ko: '진단 정보 복사', descEn: 'Copy version + state info for bug reports', descKo: '버그 신고용 진단 정보 복사', kw: 'diagnostics copy diag bug 진단 복사', act: 'copy-diag' },
      { id: 'selftest', tab: 'tools', sec: 'actions', en: 'Self-test', ko: '자가 테스트', descEn: 'Run the Wave 2 self-test', descKo: '웨이브 2 자가 테스트 실행', kw: 'self test check 진단 자가 테스트', act: 'self-test' },
      { id: 'resetprefs', tab: 'tools', sec: 'actions', en: 'Reset Wave 2 prefs', ko: '웨이브 2 설정 초기화', descEn: 'Back to default Wave 2 preferences', descKo: '웨이브 2 설정을 기본값으로', kw: 'reset clear prefs 초기화 리셋', act: 'reset-prefs' },
      { id: 'stats', tab: 'tools', sec: 'stats', en: 'Wave 2 stats', ko: '웨이브 2 통계', descEn: 'Today’s Wave 2 counters', descKo: '오늘의 웨이브 2 기록', kw: 'stats statistics 통계' },
      { id: 'display', tab: 'settings', sec: 'display', en: 'Display & accessibility', ko: '화면 · 접근성', descEn: 'Font size, spacebar size, reduce motion', descKo: '글자 크기, 스페이스바 크기, 움직임 줄이기', kw: 'font size text spacebar size reduce motion accessibility 글자 접근성' },
      { id: 'input', tab: 'settings', sec: 'input', en: 'Input & audio', ko: '입력 · 오디오', descEn: 'Dual-key, key bind, volumes, quick mute', descKo: '듀얼 키, 주 키, 음량, 빠른 음소거', kw: 'keybind key dual key volume mute audio 키 설정 음량 음소거' },
      { id: 'prefs', tab: 'settings', sec: 'prefs', en: 'Export / import prefs', ko: '설정 내보내기 / 가져오기', descEn: 'Back up or restore Wave 2 settings JSON', descKo: '웨이브 2 설정 JSON 백업·복원', kw: 'prefs export import json 설정' },
      { id: 'about', tab: 'about', sec: 'about', en: 'About Wave 2', ko: '웨이브 2 정보', descEn: 'Feature list and version info', descKo: '기능 목록과 버전 정보', kw: 'about info features version 정보 소개' }
    ];
  }
  function applyHubSearch() {
    var inp = $('w2HubSearch'); if (!inp) return;
    W2.hubSearch = inp.value || '';
    var q = W2.hubSearch.toLowerCase().trim();
    var wrap = inp.closest && inp.closest('.w2SearchWrap'); if (wrap) wrap.classList.toggle('w2HasVal', !!q);
    Array.prototype.forEach.call(document.querySelectorAll('#w2HubBody .w2HubSec'), function (s) {
      s.style.display = (!q || (s.textContent || '').toLowerCase().indexOf(q) >= 0) ? '' : 'none';
    });
    var box = $('w2HubResults'); if (!box) return;
    if (!q) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    var hits = hubToolRegistry().filter(function (t) {
      return ((t.id + ' ' + t.en + ' ' + t.ko + ' ' + t.descEn + ' ' + t.descKo + ' ' + t.kw).toLowerCase()).indexOf(q) >= 0;
    }).slice(0, 24);
    box.classList.remove('hidden');
    box.innerHTML = hits.length ? ('<div class="w2ResHead">🔎 ' + tr('Quick results — jump straight to a tool:', '빠른 결과 — 도구로 바로 이동:') + '</div>' +
      hits.map(function (t) {
        return '<div class="w2ToolRow" data-w2tool="' + esc(t.id) + '"><div class="w2ToolTxt"><b>' + esc(tr(t.en, t.ko)) + '</b><span>' + esc(tr(t.descEn, t.descKo)) + '</span></div>' +
          '<button type="button" class="btn small w2ToolGo" data-w2g="hub-jump" data-tab="' + esc(t.tab) + '" data-sec="' + esc(t.sec) + '">' + tr('Go', '이동') + ' →</button>' +
          (t.act ? '<button type="button" class="btn small btn-primary w2ToolRun" data-w2g="hub-run" data-act="' + esc(t.act) + '">▶ ' + tr('Run', '실행') + '</button>' : '') + '</div>';
      }).join('')) : ('<div class="w2ResHead">' + tr('No Wave 2 tool matches — try: skin, combo, crate, freeze, showcase…', '일치하는 웨이브 2 도구가 없습니다 — 스킨, 콤보, 상자, 보호권, 쇼케이스…') + '</div>');
  }

  /* ── update hub dynamic parts (rhythm chart, stats, event progress) ──────── */
  function updateHubDynamic() {
    if (!G().modal || G().modal !== 'w2hub') return;
    var bars = $('w2RhythmBars');
    if (bars) {
      var sec = Math.floor(nowMs() / 1000); var map = {}; W2.rhythm.forEach(function (b) { map[b.sec] = b.n; });
      var arr = []; for (var i = 59; i >= 0; i--) arr.push(map[sec - i] || 0);
      var max = Math.max.apply(null, arr.concat([1]));
      bars.innerHTML = arr.map(function (n) { return '<i style="height:' + Math.max(2, Math.round((n / max) * 40)) + 'px" title="' + n + '"></i>'; }).join('');
    }
    var stbox = $('w2HubStats'); if (stbox) stbox.innerHTML = hubStatsHtml();
  }

  /* ── speedrun card (#160, #228) ───────────────────────────────────────── */
  function renderSpeedrunCard() {
    var s = st(); if (!s) return;
    var splits = s.splits || {}; var goals = window.SPEEDRUN_GOALS || [];
    var rows = goals.length ? goals.map(function (g) { var v = splits[g.key]; return '<tr><td>' + esc(g.key) + '</td><td class="num">' + (v ? Big.fmtDuration(v) : '—') + '</td></tr>'; }).join('') : '<tr><td colspan="2" class="muted">' + tr('No splits recorded yet.', '아직 기록된 스플릿이 없습니다.') + '</td></tr>';
    var html = '<div class="w2PrintCard" id="w2SpeedrunCard"><h3 style="margin:0 0 8px">🏁 ' + tr('Speedrun Card', '스피드런 카드') + '</h3>' +
      '<table class="tbl"><tbody>' +
      '<tr><th>' + tr('Player', '플레이어') + '</th><td>' + esc((G().profile && G().profile.displayName) || tr('Guest', '게스트')) + '</td></tr>' +
      '<tr><th>' + tr('Score', '점수') + '</th><td>' + fmt(s.score || 0) + '</td></tr>' +
      '<tr><th>' + tr('Lifetime score', '누적 점수') + '</th><td>' + fmt(s.lifetimeScore || 0) + '</td></tr>' +
      '<tr><th>' + tr('Playtime', '플레이 시간') + '</th><td>' + Big.fmtDuration((s.playtimeSeconds || 0) * 1000) + '</td></tr>' +
      '<tr><th>' + tr('Manual clicks', '수동 클릭') + '</th><td>' + fmt(s.totalManualClicks || 0) + '</td></tr>' +
      '<tr><th>' + tr('Peak manual CPS', '최고 수동 CPS') + '</th><td>' + (Number(s.peakManualCPS) || 0).toFixed(1) + '</td></tr>' +
      '<tr><th>' + tr('Prestiges / Supernovas', '환생 / 초신성') + '</th><td>' + (s.prestiges || 0) + ' / ' + (s.supernovas || 0) + '</td></tr>' +
      '<tr><th>' + tr('Best combo', '최고 콤보') + '</th><td>' + (s.bestCombo || 0) + '</td></tr>' +
      '<tr><th>' + tr('Daily streak', '연속 출석') + '</th><td>' + (s.dailyStreak || 0) + '</td></tr>' +
      '</tbody></table>' +
      '<h4 style="margin:10px 0 4px">⏱️ ' + tr('Speedrun splits', '스피드런 스플릿') + '</h4>' +
      '<table class="tbl"><thead><tr><th>' + tr('Milestone', '목표') + '</th><th>' + tr('Time', '시간') + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="muted" style="font-size:11px">' + tr('Generated', '생성') + ' ' + new Date().toLocaleString() + '</p></div>' +
      '<div class="rowGap w2NoPrint"><button type="button" class="btn btn-primary" data-w2g="do-print">🖨️ ' + tr('Print / Save PDF', '인쇄 · PDF 저장') + '</button><button type="button" class="btn" data-close="1">' + tr('Close', '닫기') + '</button></div>';
    try { C.openModal('w2Speedrun', '🏁 ' + tr('Print-friendly Speedrun Card', '인쇄용 스피드런 카드'), html); } catch (e) { }
  }

  /* ── error-code glossary (#211) ───────────────────────────────────────── */
  var GLOSSARY = [
    ['auth/invalid-credential', 'Wrong email or password.', '이메일 또는 비밀번호가 올바르지 않습니다.'],
    ['auth/too-many-requests', 'Too many attempts — wait a moment and try again.', '시도가 너무 많습니다 — 잠시 후 다시 시도하세요.'],
    ['auth/email-already-in-use', 'That email already has an account — try signing in.', '이미 가입된 이메일입니다 — 로그인해 보세요.'],
    ['auth/weak-password', 'Password needs 8+ chars, lowercase, number and special character.', '비밀번호는 8자 이상, 소문자·숫자·특수문자가 필요합니다.'],
    ['PERMISSION_DENIED', 'Blocked by the database security rules (see Rules page).', '데이터베이스 보안 규칙에 의해 차단되었습니다 (규칙 페이지 참고).'],
    ['offline', 'The connection dropped — progress is kept locally and will sync later.', '연결이 끊겼습니다 — 진행 상황은 로컬에 보관되고 나중에 동기화됩니다.'],
    ['maintenance', 'The admin turned on maintenance mode (read-only).', '관리자가 점검 모드를 켰습니다 (읽기 전용).'],
    ['frozen', 'The admin froze clicking for a moment.', '관리자가 잠시 클릭을 동결했습니다.'],
    ['spectator', 'Your account is in read-only spectator mode.', '계정이 읽기 전용 관전 모드입니다.'],
    ['saved-locally-only', 'You are offline/guest: progress is saved on this device only.', '오프라인/게스트: 진행 상황이 이 기기에만 저장됩니다.']
  ];
  function renderGlossary() {
    var rows = GLOSSARY.map(function (g) { return '<tr><td><code>' + esc(g[0]) + '</code></td><td>' + esc(tr(g[1], g[2])) + '</td></tr>'; }).join('');
    try { C.openModal('w2glossary', '📖 ' + tr('Error-code glossary', '오류 코드 용어집'), '<table class="tbl"><thead><tr><th>' + tr('Code', '코드') + '</th><th>' + tr('What it means / what to do', '뜻 · 대처법') + '</th></tr></thead><tbody>' + rows + '</tbody></table><button type="button" class="btn btn-primary btn-block" data-close="1">' + tr('Got it', '확인') + '</button>'); } catch (e) { }
  }

  /* ── #220 versioned backup export ─────────────────────────────────────── */
  function doBackupExport() {
    try {
      var code = C.exportSave ? C.exportSave() : '';
      if (!code) { w2toast(tr('Nothing to export yet.', '내보낼 데이터가 없습니다.'), 'warn'); return; }
      var d = new Date(); function p2(n) { return String(n).padStart(2, '0'); }
      var name = 'clicker-backup-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + '.txt';
      var blob = new Blob([code], { type: 'text/plain' }); var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e0) { } }, 1500);
      P.lastBackupAt = nowMs(); savePrefs();
      w2toast('💾 ' + tr('Backup exported: ', '백업 내보내기: ') + name, 'ok', 3000);
    } catch (e) { w2toast(tr('Backup failed: ', '백업 실패: ') + (e.message || e), 'err'); }
  }
  /* #219 clipboard fallback */
  function copyW2(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { var pr = navigator.clipboard.writeText(text); if (pr && pr.catch) pr.catch(function () { }); return true; } } catch (e) { }
    try { var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.focus(); ta.select(); var ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e2) { return false; }
  }
  function diagText() {
    var s = st() || {};
    return JSON.stringify({ app: 'Clicker_Game', wave: '2.0', build: '1.1.1', lang: lang(), theme: s.themes && s.themes.equipped, era: G().activeEra, score: s.score, clicks: s.totalManualClicks, event: curEventKey(), eventModeSource: 'admin', skin: P.skin, sky: W2.lastSky, combo: G().combo && G().combo.count, rulesHash: window.CLICKER_RULES_SHA256 || '', ts: nowMs() });
  }
  /* #259 self-test */
  function selfTest() {
    var out = [];
    function chk(name, ok) { out.push((ok ? '✓ ' : '✗ ') + name); }
    chk('prefs object', !!P && typeof P === 'object');
    chk('HUD bar (#w2Bar)', !!$('w2Bar'));
    chk('Hub button (#w2BtnHub)', !!$('w2BtnHub'));
    chk('Sky layer (#w2SkyLayer)', !!$('w2SkyLayer'));
    chk('Showcase overlay (#w2Showcase)', !!$('w2Showcase'));
    chk('Combo tiers table', COMBO_TIERS.length === 6);
    chk('Keycap tiers table', CAP_TIERS.length === 5);
    chk('Skin gallery (12)', SKINS.length === 12);
    chk('Event modes (7)', EV_ORDER.length === 7);
    chk('Mini challenges (6)', MINIS.length === 6);
    chk('Hub html builds', hubHtml().length > 500);
    chk('Prefs JSON round-trip', (function () { try { return JSON.parse(JSON.stringify(P)).skin === P.skin; } catch (e) { return false; } })());
    chk('localStorage writable', (function () { try { localStorage.setItem('clicker_w2_test', '1'); localStorage.removeItem('clicker_w2_test'); return true; } catch (e) { return false; } })());
    chk('Game state loaded', !!st());
    W2.selfTestOut = '<b>' + tr('Self-test', '자가 테스트') + ':</b><br>' + out.join('<br>');
    var box = $('w2SelfOut'); if (box) box.innerHTML = W2.selfTestOut;
    w2toast('🧪 ' + tr('Self-test complete', '자가 테스트 완료'), 'ok');
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════════
     SHOWCASE MODE (#150–#152, #165, #198)
     ══════════════════════════════════════════════════════════════════════ */
  function initShowcase() {
    try { if (String(location.search || '').indexOf('showcase=1') >= 0) { W2.showcase = true; document.body.classList.add('w2-showcase'); updateShowcase(); } } catch (e) { }
  }
  function updateShowcase() {
    if (!W2.showcase) return;
    var s = st(); var scoreEl = $('w2ShowScore'); if (!scoreEl) return;
    if (!s) { scoreEl.textContent = '…'; return; }
    var d = G().derived || {};
    scoreEl.textContent = fmt(s.score || 0);
    var sub = $('w2ShowSub');
    if (sub) {
      var r = rivalInfo();
      sub.innerHTML = '<span>🚀 ' + tr('Auto CPS', '자동 CPS') + ' <b>' + (d.autoCPS || 0).toFixed(1) + '</b></span>' +
        '<span>🖱️ ' + tr('Manual CPS', '수동 CPS') + ' <b>' + (d.manualCPS || 0).toFixed(1) + '</b></span>' +
        '<span>✨ ' + fmt(s.stardust || 0) + '</span>' +
        (r ? '<span>🥇 ' + esc(r.text) + '</span>' : '') +
        '<span>🔥 ' + tr('Streak', '연속') + ' <b>' + (s.dailyStreak || 0) + '</b></span>';
    }
    var clk = $('w2ShowClock'); if (clk) { var dd = new Date(); clk.textContent = dd.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
    var tk = $('w2ShowTicker');
    if (tk) {
      var lb = G().leaderboard || {};
      var list = Object.keys(lb).map(function (k) { return lb[k]; }).filter(function (e) { return e && e.hidden !== true && e.dq !== true && e.flagged !== true; }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 8);
      var items = list.map(function (e, i) { return '<span>' + (i + 1) + '. ' + esc(e.name || 'player') + ' — ' + fmt(e.score || 0) + '</span>'; }).join('') || '<span>' + tr('No leaderboard entries yet', '아직 순위표 항목이 없습니다') + '</span>';
      tk.innerHTML = items + items;
    }
  }
  function exitShowcase() { W2.showcase = false; document.body.classList.remove('w2-showcase'); w2toast(tr('Showcase exited', '쇼케이스 종료'), ''); }

  /* ══════════════════════════════════════════════════════════════════════
     WAVE 2 TICK (#229–#232 throttled, paused when hidden)
     ══════════════════════════════════════════════════════════════════════ */
  var _tickN = 0;
  function w2tick() {
    try {
      var s = st(); if (!s) { if (W2.showcase) updateShowcase(); return; }
      var g = G(); var now = nowMs();
      syncEventModeFromAdmin();
      if (W2.lastEraIdx < 0) {
        /* first tick after the session loaded */
        W2.lastEraIdx = newestEraIndex();
        W2.lastTheme = (s.themes && s.themes.equipped) || 'default';
        W2.nextReactionAt = now + 45000 + Math.random() * 45000;
        W2.themeRotNext = now + (Number(P.rotSec) || 120) * 1000;
        W2.lastClicks = s.totalManualClicks || 0;
        applySkin(); applyCapTier(s.totalManualClicks || 0); applySky(W2.lastEraIdx, true);
        applyComboTier(comboIndexOf(g.combo ? g.combo.count : 0));
        checkComeback(); applyGreeting(); miniEnsure(); updateBar();
        var sel = $('w2ShopCompact'); if (sel) sel.textContent = s.settings && s.settings.shopCompact ? '🗂️ ' + tr('Detailed cards', '자세히 보기') : '🗂️ ' + tr('Compact cards', '간단 카드');
        return;
      }
      var idx = newestEraIndex();
      if (idx > W2.lastEraIdx) {
        W2.lastEraIdx = idx;
        var era = (window.ERAS || [])[idx];
        if (era && !W2.eraCelebrated[era.id]) celebrateEra(era, idx);
      }
      applySky(idx, true);
      applyCapTier(s.totalManualClicks || 0);
      applyComboTier(comboIndexOf(g.combo ? g.combo.count : 0));
      /* keep the reduced-motion body class in sync with settings.reduceMotion */
      try {
        var wantReduce = !!(s.settings && s.settings.reduceMotion) || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        if (document.body.classList.contains('reduced-motion') !== wantReduce) document.body.classList.toggle('reduced-motion', wantReduce);
      } catch (eRm) { }
      /* theme switch → undo toast */
      var eq = (s.themes && s.themes.equipped) || 'default';
      if (eq !== W2.lastTheme) {
        var prev = W2.lastTheme; W2.lastTheme = eq;
        var th = (window.THEMES_MAP || {})[eq];
        var tname = th ? (lang() === 'ko' ? (th.ko || th.en) : th.en) : eq;
        (function (prevId) { w2toast('🎨 ' + tr('Theme switched: ', '테마 변경: ') + tname, '', 3200, tr('Undo', '되돌리기'), function () { try { C.equipTheme(prevId); } catch (e) { } }); })(prev);
      }
      /* theme rotation */
      if (P.rotOn && now >= W2.themeRotNext) { W2.themeRotNext = now + Math.max(15, Number(P.rotSec) || 120) * 1000; if (!document.hidden) rotateTheme(); }
      /* seasonal event tokens + crate + reaction */
      if (!document.hidden && curEvent() !== EVENTS.none && $('gameView') && !$('gameView').classList.contains('hidden')) {
        if (now >= W2.nextTokenAt) { spawnToken(); var base = fxOff() ? 20000 : 8500; W2.nextTokenAt = now + base + Math.random() * 4500; }
      }
      if (W2.crate && now >= W2.crateUntil) { try { W2.crate.remove(); } catch (e1) { } W2.crate = null; }
      if (W2.reaction) expireReaction();
      else if (now >= W2.nextReactionAt && !document.hidden && $('gameView') && !$('gameView').classList.contains('hidden')) { W2.nextReactionAt = now + 60000 + Math.random() * 60000; startReaction(); }
      /* HUD + pills each ~1 s */
      _tickN++;
      if (_tickN % 2 === 0) {
        updateBar();
        autoPinTask();
        var lb = $('w2LocalBadge'); if (lb) lb.classList.toggle('hidden', !(g.guest === true || g.localOnly === true || !g.user));
        var op = $('w2OfflinePill'); if (op) { var off = (typeof navigator !== 'undefined' && navigator.onLine === false) || g.offline === true || g.syncBlocked === true; op.classList.toggle('hidden', !off); op.textContent = off ? ('⚠️ ' + tr('Offline', '오프라인') + (g.dirty ? ' — ' + tr('1 change queued', '변경 1건 대기') : '')) : ''; }
        document.body.classList.toggle('w2-dirty', g.dirty === true);
        var bb = $('w2BackupBadge'); if (bb) bb.classList.toggle('hidden', !!(P.lastBackupAt && (now - P.lastBackupAt) < 7 * 86400000));
        var hc = $('w2GreetChip'); if (hc) { var h = hourNow(); hc.textContent = h < 5 ? '🌙' : h < 12 ? '☀️' : h < 18 ? '🌤️' : '🌆'; }
        if (document.querySelector('.w2Chip.w2Gold')) { /* no-op */ }
      }
      if (g.modal === 'w2hub') updateHubDynamic();
      if (W2.showcase) updateShowcase();
      if (W2.prefsDirty) { W2.prefsDirty = false; savePrefs(); }
    } catch (e) { /* never break the game loop */ }
  }

  /* ══════════════════════════════════════════════════════════════════════
     TOAST COLLAPSE (#217) + RIPPLE (#210)
     ══════════════════════════════════════════════════════════════════════ */
  function collapseToasts() {
    var root = $('toastRoot'); if (!root) return;
    var toasts = Array.prototype.slice.call(root.children).filter(function (c) { return c.classList && c.classList.contains('toast'); });
    var chip = root.querySelector('.w2ToastMore');
    toasts.forEach(function (t, i) { t.style.display = (toasts.length > 2 && i < toasts.length - 2) ? 'none' : ''; });
    if (toasts.length > 2) {
      if (!chip) { chip = document.createElement('div'); chip.className = 'w2ToastMore'; root.appendChild(chip); }
      chip.textContent = '+' + (toasts.length - 2) + ' ' + tr('earlier', '이전');
    } else if (chip) chip.remove();
  }
  function spawnW2Ripple(x, y) {
    var layer = $('popupLayer'); if (!layer) return;
    if (layer.querySelectorAll('.w2Ripple').length > 4) return; // #232 particle cap
    var r = document.createElement('span'); r.className = 'w2Ripple'; r.style.left = x + 'px'; r.style.top = y + 'px';
    layer.appendChild(r); setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 600);
  }

  /* ══════════════════════════════════════════════════════════════════════
     EVENT DELEGATION (#181–#183, settings handlers)
     ══════════════════════════════════════════════════════════════════════ */
  document.addEventListener('click', function (ev) {
    var t = ev.target; if (!t || !t.closest) return;
    if (t.closest('#w2BtnHub')) { ev.preventDefault(); openHub(); return; }
    var el = t.closest('[data-w2g]'); if (!el) return;
    var act = el.getAttribute('data-w2g');
    if (act === 'open-hub') { openHub(el.getAttribute('data-tab') || 'events'); return; }
    if (act === 'hub-jump') {
      P.hubTab = el.getAttribute('data-tab') || 'events';
      var jsec = el.getAttribute('data-sec') || '';
      if (jsec) { P.hubCollapsed = P.hubCollapsed || {}; P.hubCollapsed[jsec] = false; }
      savePrefs(); rerenderHub();
      setTimeout(function () {
        var node = document.querySelector('#w2HubBody [data-w2sec="' + jsec + '"]');
        if (node && node.scrollIntoView) { try { node.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { node.scrollIntoView(); } }
        if (node) { node.classList.add('w2JumpFlash'); setTimeout(function () { node.classList.remove('w2JumpFlash'); }, 1400); }
      }, 30);
      return;
    }
    if (act === 'hub-run') {
      var runAct = el.getAttribute('data-act');
      if (runAct) {
        var tmpBtn = document.createElement('button'); tmpBtn.type = 'button'; tmpBtn.setAttribute('data-w2g', runAct); tmpBtn.style.display = 'none';
        document.body.appendChild(tmpBtn); tmpBtn.click(); document.body.removeChild(tmpBtn);
      }
      return;
    }
    if (act === 'spawn-crate') {
      if (W2.crate) { w2toast('🎁 ' + tr('A crate is already on screen — click it!', '화면에 이미 상자가 있습니다 — 눌러서 열어 보세요!'), 'warn', 2400); return; }
      spawnCrate(); try { C.closeModal(); } catch (e) { }
      try { window.scrollTo(0, 0); } catch (e2) { }
      w2toast('🎁 ' + tr('Lucky Drop crate is on screen — click it!', '행운 상자가 화면에 나타났습니다 — 눌러서 여세요!'), 'ok', 2400);
      return;
    }
    if (act === 'spawn-reaction') {
      if (W2.reaction) { w2toast('⚡ ' + tr('A Reaction Flash is already active — hit it!', '반응 플래시가 이미 진행 중입니다 — 눌러 보세요!'), 'warn', 2400); return; }
      startReaction(); try { C.closeModal(); } catch (e) { }
      try { window.scrollTo(0, 0); } catch (e2) { }
      w2toast('⚡ ' + tr('Reaction Flash started — hit it before it disappears!', '반응 플래시 시작 — 사라지기 전에 누르세요!'), 'ok', 2400);
      return;
    }
    if (act === 'showcase-toggle') {
      if (W2.showcase) { exitShowcase(); } else {
        W2.showcase = true; document.body.classList.add('w2-showcase'); try { C.closeModal(); } catch (e) { }
        updateShowcase();
      }
      return;
    }
    if (act === 'show-exit') { exitShowcase(); return; }
    if (act === 'jump-bookmark') { if (P.eraBookmark) jumpToEra(P.eraBookmark); return; }
    if (act === 'jump-newest') { jumpNewest(); return; }
    if (act === 'claim-comeback') { claimComeback(); return; }
    if (act === 'unfav') { toggleFavItem(el.getAttribute('data-id')); return; }
    if (act === 'spawn-token') { spawnToken(); return; }
    if (act === 'skin') { setSkin(el.getAttribute('data-skin')); rerenderHub(); return; }
    if (act === 'tab') { P.hubTab = el.getAttribute('data-tab') || 'events'; savePrefs(); rerenderHub(); return; }
    if (act === 'sec-toggle') {
      var sid = el.getAttribute('data-sec'); P.hubCollapsed = P.hubCollapsed || {};
      P.hubCollapsed[sid] = !P.hubCollapsed[sid]; savePrefs(); rerenderHub(); return;
    }
    if (act === 'rot-toggle') {
      P.rotOn = !P.rotOn; savePrefs(); W2.themeRotNext = nowMs() + (Number(P.rotSec) || 120) * 1000; rerenderHub();
      w2toast(P.rotOn ? '▶️ ' + tr('Auto-rotate favourites: ON (every ' + (P.rotSec || 120) + ' s)', '즐겨찾기 자동 순환: 켜짐 (매 ' + (P.rotSec || 120) + '초)') : '⏸️ ' + tr('Auto-rotate favourites: OFF', '즐겨찾기 자동 순환: 꺼짐'), P.rotOn ? 'ok' : '', 2000);
      return;
    }
    if (act === 'rot-fav') {
      var tid = el.getAttribute('data-theme'); var i = P.favThemes.indexOf(tid);
      if (i >= 0) P.favThemes.splice(i, 1); else P.favThemes.push(tid);
      savePrefs(); rerenderHub();
      w2toast((i >= 0 ? '☆ ' + tr('Removed from rotation: ', '순환에서 제외: ') : '★ ' + tr('Added to rotation: ', '순환에 추가: ')) + tid, 'ok', 1600);
      return;
    }
    if (act === 'freeze') { armFreeze(); rerenderHub(); return; }
    if (act === 'bookmark-set') { setBookmark(); rerenderHub(); return; }
    if (act === 'speedrun-card') { renderSpeedrunCard(); return; }
    if (act === 'clean-toggle') { toggleCleanMode(); try { C.closeModal(); } catch (e) { } return; }
    if (act === 'glossary') { renderGlossary(); return; }
    if (act === 'backup-export') { doBackupExport(); return; }
    if (act === 'copy-diag') { copyW2(diagText()); w2toast('📋 ' + tr('Diagnostics copied', '진단 정보 복사됨'), 'ok'); return; }
    if (act === 'self-test') { selfTest(); return; }
    if (act === 'reset-prefs') {
      P = Object.assign({}, DEFAULT_PREFS); savePrefs();
      W2.eventReady = true; applyEventMode(adminEventMode(), { silent: true });
      applySkin(); rerenderHub(); w2toast('↺ ' + tr('Wave 2 prefs reset', '웨이브 2 설정 초기화'), 'ok'); return;
    }
    if (act === 'mute1h') { try { C.setSetting('mute1h', true); } catch (e) { } w2toast('🔇 ' + tr('Muted for 1 hour', '1시간 음소거'), ''); return; }
    if (act === 'prefs-export') { var out = $('w2PrefsOut'); if (out) out.value = JSON.stringify(P); copyW2(JSON.stringify(P)); w2toast('📤 ' + tr('Prefs exported + copied', '설정 내보내기 + 복사'), 'ok'); return; }
    if (act === 'prefs-import') {
      var inp = $('w2PrefsIn'); if (!inp) return;
      try { var o = JSON.parse(inp.value); if (!o || typeof o !== 'object') throw new Error('bad json'); delete o.ev; P = Object.assign({}, DEFAULT_PREFS, o); savePrefs(); applySkin(); rerenderHub(); w2toast('📥 ' + tr('Prefs imported', '설정 가져오기 완료'), 'ok'); }
      catch (e) { w2toast('✕ ' + tr('Invalid prefs JSON', '잘못된 설정 JSON'), 'err'); }
      return;
    }
    if (act === 'corrupt-clear') {
      try { Object.keys(localStorage).filter(function (k) { return k.indexOf('clicker_w2_corrupt_') === 0; }).forEach(function (k) { localStorage.removeItem(k); }); } catch (e) { }
      W2.corruptQuarantined = null; rerenderHub(); w2toast(tr('Corrupt-save backups deleted', '손상 세이브 백업 삭제'), 'ok'); return;
    }
    if (act === 'do-print') {
      document.body.classList.add('w2-printing');
      try { window.print(); } catch (e) { }
      setTimeout(function () { document.body.classList.remove('w2-printing'); }, 800); return;
    }
  });

  /* hub settings: change + input delegation */
  var _volT = 0;
  function applySettingLive(key, val, el) {
    try { C.setSetting(key, val); } catch (e) { }
    if (el) { var v = el.parentNode && el.parentNode.querySelector('.w2RangeVal'); if (v && key !== 'accentHue') v.textContent = val; }
  }
  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!t || !t.id) return;
    if (t.id === 'w2HubSearch') { applyHubSearch(); return; }
    if (t.id === 'w2SetFontScale') { var fv = Number(t.value) || 100; var vv = t.parentNode.querySelector('.w2RangeVal'); if (vv) vv.textContent = fv; clearTimeout(_volT); _volT = setTimeout(function () { applySettingLive('fontScale', fv, t); }, 80); return; }
    if (t.id === 'w2AccentHue') { var hv = Number(t.value) || 0; var hhl = t.parentNode.querySelector('.w2RangeVal'); if (hhl) hhl.textContent = hv + '°'; var hel = $('w2AccentHueVal'); if (hel) hel.textContent = hv + '°'; clearTimeout(_volT); _volT = setTimeout(function () { applySettingLive('accentHue', hv); }, 80); return; }
    if (t.id === 'w2SetVolClick' || t.id === 'w2SetVolUi' || t.id === 'w2SetVolFanfare') {
      var key = t.id === 'w2SetVolClick' ? 'volClick' : (t.id === 'w2SetVolUi' ? 'volUi' : 'volFanfare');
      var val = (Number(t.value) || 0) / 100; var vv2 = t.parentNode.querySelector('.w2RangeVal'); if (vv2) vv2.textContent = Math.round(val * 100);
      clearTimeout(_volT); _volT = setTimeout(function () { applySettingLive(key, val); }, 80); return;
    }
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !t.id) return;
    if (t.id === 'w2SetSpacebarSize') { applySettingLive('spacebarSize', t.value); w2toast('⌨️ ' + tr('Spacebar size: ', '스페이스바 크기: ') + t.value, '', 1500); return; }
    if (t.id === 'w2SetReduceMotion') { applySettingLive('reduceMotion', !!t.checked); document.body.classList.toggle('reduced-motion', !!t.checked || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)); return; }
    if (t.id === 'w2SetDualKey') { applySettingLive('dualKey', !!t.checked); return; }
    if (t.id === 'w2SetKeybind') {
      /* #213 keybind conflict guard: refuse keys that collide with single-letter hotkeys */
      var reserved = ['b', 't', 's', 'u', 'm', 'p', '?', 'Escape', 'Enter', 'Tab'];
      if (reserved.indexOf(String(t.value).toLowerCase()) >= 0) { w2toast('⚠️ ' + tr('That key conflicts with a game hotkey — pick another.', '게임 단축키와 겹칩니다 — 다른 키를 고르세요.'), 'warn'); t.value = (st() && st().settings.keybind) || 'Space'; return; }
      applySettingLive('keybind', t.value); w2toast('⌨️ ' + tr('Main key: ', '주 키: ') + t.value, '', 1600); return;
    }
    if (t.id === 'w2RotSec') { P.rotSec = Number(t.value) || 120; savePrefs(); W2.themeRotNext = nowMs() + P.rotSec * 1000; w2toast('⏱️ ' + tr('Rotation interval: ', '순환 간격: ') + P.rotSec + 's', '', 1600); return; }
  });
  /* keyboard support for hub section toggles (#181) + #246 'W' opens the hub + #247 Esc closes it */
  document.addEventListener('keydown', function (ev) {
    var g0 = G();
    if ((ev.key === 'Escape') && g0 && g0.modal === 'w2hub') { try { C.closeModal(); } catch (e) { } return; }
    if ((ev.key === 'w' || ev.key === 'W') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      var tg = ev.target; var tag = tg && tg.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return;
      if (!st() || !$('gameView') || $('gameView').classList.contains('hidden') || (g0 && g0.modal)) return;
      ev.preventDefault(); openHub(); return;
    }
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    var t = ev.target; if (t && t.getAttribute && t.getAttribute('data-w2g') === 'sec-toggle') { ev.preventDefault(); t.click(); }
  });

  /* ══════════════════════════════════════════════════════════════════════
     OBSERVERS + INIT
     ══════════════════════════════════════════════════════════════════════ */
  function bindObservers() {
    var pl = $('popupLayer');
    if (pl && window.MutationObserver) {
      new MutationObserver(function (muts) {
        var s = st(); if (!s) return;
        var fx = null;
        muts.forEach(function (m) {
          Array.prototype.forEach.call(m.addedNodes, function (n) {
            if (n && n.nodeType === 1 && n.classList && n.classList.contains('fx')) fx = n;
          });
        });
        if (!fx) return;
        var tc = s.totalManualClicks || 0;
        if (tc > W2.lastClicks) { W2.lastClicks = tc; onScoredClick(fx); }
      }).observe(pl, { childList: true });
    }
    var sb = $('spacebar');
    if (sb) sb.addEventListener('pointerdown', function (ev) {
      if (ev.offsetX !== undefined && !fxOff()) spawnW2Ripple(ev.offsetX, ev.offsetY);
    });
    var tr0 = $('toastRoot');
    if (tr0 && window.MutationObserver) new MutationObserver(function () { collapseToasts(); }).observe(tr0, { childList: true });
    /* refresh the favourites strip whenever the shop re-renders */
    var shopList = $('shopList');
    if (shopList && window.MutationObserver) new MutationObserver(function () { renderFavStrip(); }).observe(shopList, { childList: true });
    /* make the pin strip & fav strip handle our own buy clicks */
    var fav = $('w2FavStrip');
    if (fav) fav.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-buy]') : null;
      if (b) { try { C.buyItem(b.getAttribute('data-buy')); } catch (e) { } }
    });
    /* April Fools prank: randomised tiny popup-label joke */
  }
  function init() {
    injectUI();
    bindObservers();
    /* #242 brand tooltip shows the exact Wave 2 version */
    try { var brand = document.querySelector('#topbar .brand'); if (brand) brand.title = 'Clicker_Game v1.1.1 · Wave 2 (200 player features + 100 admin tools)'; } catch (eBr) { }
    scanCorruptLocalStorage();
    /* event mode comes only from the admin's economy/events/mode value */
    W2.eventMode = 'none'; W2.eventReady = false; syncEventModeFromAdmin();
    applySkin();
    initShowcase();
    renderFavStrip();
    setInterval(w2tick, 500);
    /* re-apply cosmetics when the game re-renders the themed body */
    if (window.MutationObserver) {
      try { new MutationObserver(function () { var sb = $('spacebar'); if (sb && !sb.classList.contains('w2-sk-' + (P.skin || 'classic'))) applySkin(); if (!$('w2Bar')) injectUI(); }).observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'data-stage'], childList: false }); } catch (e) { }
    }
    window.addEventListener('online', function () { var op = $('w2OfflinePill'); if (op) op.classList.add('hidden'); });
    window.addEventListener('offline', function () { var op = $('w2OfflinePill'); if (op) { op.classList.remove('hidden'); op.textContent = '⚠️ ' + tr('Offline', '오프라인'); } });
    window.addEventListener('afterprint', function () { document.body.classList.remove('w2-printing'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* public test surface */
  window.ClickerW2 = {
    P: P, W2: W2, version: '2.0', openHub: openHub, eventMode: curEventKey, applySkin: applySkin, setBookmark: setBookmark,
    jumpNewest: jumpNewest, compact: toggleShopCompact, miniProgress: miniProgress, selfTest: selfTest, diag: diagText,
    spawnCrate: spawnCrate, startReaction: startReaction, collapseToasts: collapseToasts, hubHtml: hubHtml, tools: hubToolRegistry,
    comboIndexOf: comboIndexOf, capIndexOf: capIndexOf, skyStageOf: skyStageOf, rivalInfo: rivalInfo, selftest: selfTest
  };
})();
