/* ============================================================================
   Clicker_Game — admin/admin.js
   Supreme Head-Admin panel. 2-level nested tabs (6 groups → sub tabs).
   Everything here is gated by database.rules.json: only roles/{uid}==='admin'
   can read/write these paths. NOTE: feature 10-3 (one-click rollback of an
   admin action) is intentionally EXCLUDED — adminLogs is append-only and its
   viewer offers diffs + CSV export only.
   ========================================================================== */
(function () {
  'use strict';
  var Big = window.Big, M = window.ClickerMath, S = window.ClickerStore, C = window.ClickerCatalog;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(x) { return Big.fmt(x || 0, 'short'); }
  function now() { return Date.now(); }
  function dt(ts) { if (!ts) return '—'; var d = new Date(ts); return d.toLocaleDateString() + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
  function ago(ts) { if (!ts) return '—'; var s = Math.max(0, Math.round((now() - ts) / 1000)); if (s < 60) return s + 's ago'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago'; return Math.floor(s / 86400) + 'd ago'; }

  var PERM_KEYS = ['manageItems', 'editEconomy', 'manageUsers', 'editUserValues', 'viewLive', 'reviewFlags', 'moderateUsers', 'managePermissions', 'viewAuditLogs', 'viewAccessLogs', 'manageTasks', 'viewBackup'];
  var RARITIES = ['common', 'rare', 'epic', 'legendary', 'mythic'];

  var GROUPS = [
    { id: 'overview', label: '📊 Overview', subs: [['overview', '📊 KPI · Kill Switches · RTDB Sync']] },
    { id: 'economy', label: '💰 Economy · Game', subs: [['multipliers', '🎚️ Global Multipliers'], ['offline', '🌙 Offline Earnings'], ['shopBalance', '🏪 Shop Balance Editor'], ['events', '🎉 Events · Theme Bonus'], ['automation', '⚙️ Macros · Scheduled Jobs'], ['simulator', '🧪 Impact Simulator'], ['tuning', '🔧 Economy Tuning'], ['liveops', '🎯 Live Ops'], ['redeem', '🎟️ Redeem · Polls']] },
    { id: 'custom', label: '✨ Special Items', subs: [['creator', '✨ Custom Items (Create / Manage)'], ['explorer', '🗂️ All Items Explorer'], ['themes', '🎨 Custom Themes'], ['achievements', '🎓 Custom Achievements'], ['qr', '📱 QR Code']] },
    { id: 'users', label: '👥 Users', subs: [['accounts', '📋 All Accounts (Excel)'], ['approvals', '✅ Signup Approvals'], ['rawEditor', '✏️ Raw Value Editor'], ['bulk', '🧹 Bulk Actions · Directives'], ['tags', '🏷️ Groups · Tags'], ['timeline', '🧭 User Timeline'], ['inbox', '📬 Inbox · Feedback']] },
    { id: 'live', label: '📡 Live · Anti-Cheat', subs: [['sessions', '📡 Live Sessions'], ['flags', '🚩 Flag Review Queue'], ['fingerprint', '🔗 IP / Device Linker'], ['leaderboard', '🏆 Leaderboard Manager'], ['scanners', '🧹 Health Scanners'], ['usage', '📈 RTDB Usage Estimator']] },
    { id: 'mod', label: '🛡️ Moderation · Permissions · Logs', subs: [['moderation', '🚫 UID / IP Bans'], ['permissions', '🔐 Permission Matrix'], ['tasks', '📜 Task & Tournament Manager'], ['audit', '📋 Audit Logs (adminLogs)'], ['access', '📈 Access Logs'], ['backup', '💾 Backup · Config Restore'], ['extras', '👑 Head-Admin Extras'], ['content', '🧩 Live Content'], ['governance', '🧭 Governance · Security']] }
  ];

  var A = {
    user: null, role: null, booted: false,
    data: {}, unsub: [], group: 'overview', sub: 'overview', subMem: {}, selectedUid: null,
    sortKey: 'email', sortDir: 1, search: '', auditSearch: '', accessSearch: '', explorerKind: 'all', explorerSearch: '',
    explorerLookupKind: '', explorerLookupId: '', explorerShowZero: false, approvalFilter: 'all',
    rawDraft: {}, rawOps: {}, rawLeafDraft: {}, rawGrantOps: {}, rawLangSel: null, rawLangDiffHtml: '', rawDiffHtml: '', cloneFrom: '', cloneTo: '', sandboxOut: '', impersonateUid: '', ruleHealth: null, configSnap: '',
    openDiffs: {}, renderQueued: false, modal: null, modalKind: null, holdRenderUntil: 0, holdTimer: null,
    // render pipeline state: never let a background DB tick wipe a form, preview or modal
    lastHtmlSig: '', baseline: {}, deferredRender: false, keepFocusNext: null, allowFocusedRender: false, dropDirtyOnce: false, pointerDown: false,
    jobTimer: null, jobsBusy: false
  };

  /* ── toast / modal ────────────────────────────────────────────────────── */
  function toast(msg, kind) {
    var root = $('adminToastRoot'); if (!root) return;
    var el = document.createElement('div'); el.className = 'toast' + (kind ? ' ' + kind : ''); el.textContent = msg; root.appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 300); }, 2800);
  }
  function openAdminModal(title, html, kind) { $('adminModalTitle').textContent = title; $('adminModalBody').innerHTML = html; $('adminModal').classList.remove('hidden'); A.modal = title; A.modalKind = kind || 'info'; }
  function closeAdminModal() { $('adminModal').classList.add('hidden'); $('adminModalBody').innerHTML = ''; A.modal = null; A.modalKind = null; if (A.deferredRender) { A.deferredRender = false; queueRender(); } }

  /* ── re-authentication gate ───────────────────────────────────────────── */
  function reauth(purpose) {
    return new Promise(function (resolve) {
      openAdminModal('🔐 Re-authentication required', '<p class="muted">Critical action: <b>' + esc(purpose) + '</b>. Confirm your admin password to continue.</p>' +
        '<div class="field"><label>Admin password</label><input type="password" id="reauthPw" autocomplete="current-password"></div>' +
        '<div id="reauthErr" class="msg hidden"></div>' +
        '<div class="rowBtns"><button class="btn btn-primary" id="reauthSubmit">Confirm</button><button class="btn" id="reauthCancel">Cancel</button></div>', 'reauth');
      var done = false;
      function finish(ok) { if (done) return; done = true; closeAdminModal(); resolve(ok); }
      $('reauthCancel').onclick = function () { finish(false); };
      $('reauthSubmit').onclick = async function () {
        var pw = $('reauthPw').value; $('reauthPw').value = ''; // password is discarded right after the check
        try {
          await S.reauth(pw);
          finish(true);
        } catch (e) {
          $('reauthErr').className = 'msg'; $('reauthErr').textContent = 'Incorrect password. (' + (e && e.code ? e.code : 'error') + ')';
          $('reauthPw').value = '';
          try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.reauth_fail', 're-auth failed for ' + purpose); } catch (_) {}
        }
      };
      $('reauthPw').focus();
    });
  }
  async function withReauth(purpose, fn) { var ok = await reauth(purpose); if (!ok) { toast('Re-auth cancelled', 'err'); return false; } return await fn(); }

  /* ── admin log helper ─────────────────────────────────────────────────── */
  function logRec(action, target, before, after, note, targetUid) {
    var k = S.pushKey('adminLogs'); var u = A.user;
    var rec = { id: k, at: now(), action: String(action).slice(0, 80), actorUid: u.uid, actorEmail: u.email || '', actorRole: 'admin',
      target: String(target || '').slice(0, 200), before: typeof before === 'string' ? before.slice(0, 6000) : JSON.stringify(before === undefined ? null : before).slice(0, 6000),
      after: typeof after === 'string' ? after.slice(0, 6000) : JSON.stringify(after === undefined ? null : after).slice(0, 6000), deleted: false };
    if (targetUid) rec.targetUid = String(targetUid).slice(0, 64);
    if (note) rec.note = String(note).slice(0, 300);
    // #185 append-only hash chain: prev = latest chain (or GENESIS), chain = fnv1a(prev|at|action|target|actor)
    try {
      var _logs = A.data.adminLogs || {}; var _prev = 'GENESIS', _latest = -1;
      Object.keys(_logs).forEach(function (kk) { var l = _logs[kk]; if (l && (l.at || 0) >= _latest) { _latest = l.at || 0; _prev = l.chain || l.id || 'GENESIS'; } });
      rec.prev = String(_prev).slice(0, 64);
      rec.chain = M.fnv1a(rec.prev + '|' + rec.at + '|' + rec.action + '|' + rec.target + '|' + rec.actorUid);
    } catch (eChain) { }
    return { key: k, rec: rec };
  }
  async function logAdmin(action, target, before, after, note, targetUid) {
    try { var l = logRec(action, target, before, after, note, targetUid); await S.set('adminLogs/' + l.key, l.rec); await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.' + action, target, '', 'admin-console'); } catch (e) { console.warn('log failed', e); }
  }
  async function logAccessAdmin(type, detail) { try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.' + type, detail); } catch (e) {} }

  /* ══════════════════════════════════════════════════════════════════════
     BOOTSTRAP
     ══════════════════════════════════════════════════════════════════════ */
  function boot() {
    if (A.booted) return; A.booted = true;
    bindGlobal();
    if (!S.init()) { $('gateMsg').textContent = 'Firebase not configured correctly (firebase-config.js).'; return; }
    S.onAuth(onAuth);
  }
  async function onAuth(user) {
    A.unsub.forEach(function (u) { try { u(); } catch (e) {} }); A.unsub = [];
    if (A.jobTimer) { clearInterval(A.jobTimer); A.jobTimer = null; }
    A.lastHtmlSig = ''; // force a clean full render for the next admin session
    if (!user) { A.user = null; showGate('🛡️ Head-Admin access', 'Sign in with an account whose roles/<uid> is "admin".', true); return; }
    A.user = user;
    try {
      var role = await S.get('roles/' + user.uid).catch(function () { return null; });
      A.role = role;
      if (role !== 'admin') { showGate('⛔ Not a Head-Admin', 'This account (' + (user.email || user.uid) + ') is not in roles as "admin". Ask the owner to set roles/' + user.uid + ' = "admin" in Firebase Console.', false); return; }
      $('adminGate').classList.add('hidden'); $('adminApp').classList.remove('hidden');
      $('adminUserChip').textContent = '🛡️ ' + (user.email || user.uid); $('adminUserChip').classList.remove('hidden');
      $('btnAdminSignOut').classList.remove('hidden');
      await loadAll();
      attachListeners();
      try { await S.logAccess(user.uid, user.email, 'admin', 'admin.login', 'Head-Admin console opened'); } catch (e) {}
    } catch (e) { console.error(e); showGate('⚠️ Error', String(e && e.message ? e.message : e), false); }
  }
  function showGate(title, msg, showForm) {
    $('adminGate').classList.remove('hidden'); $('adminApp').classList.add('hidden');
    $('gateTitle').textContent = title; $('gateMsg').textContent = msg;
    $('gateForm').classList.toggle('hidden', !showForm);
    $('gateSignOutWrap').classList.toggle('hidden', showForm);
    $('adminUserChip').classList.add('hidden'); $('btnAdminSignOut').classList.add('hidden');
  }
  async function loadAll() {
    var paths = ['roles', 'permissions', 'users', 'saves', 'customItems', 'customItemIndex', 'userCustomItems', 'userItems', 'settings', 'economy',
      'macros', 'scheduledJobs', 'customTasks', 'userModeration', 'ipBans', 'adminMemo', 'saveSnapshots', 'leaderboard', 'userDirectives',
      'feedback', 'inbox', 'redeemCodes', 'redeemClaims', 'polls', 'changelog', 'customThemes', 'customAchievements', 'funFacts', 'hallOfFame',
      'monthlyArchive', 'tournaments', 'appeals', 'accountRequests', 'surveys', 'friends', 'referrals'];
    var res = await Promise.all(paths.map(function (p) { return S.get(p).catch(function () { return null; }); }));
    paths.forEach(function (p, i) { A.data[p] = res[i] || {}; });
    A.data.adminLogs = await S.get('adminLogs').catch(function () { return {}; }) || {};
    A.data.accessLogs = await S.get('accessLogs').catch(function () { return {}; }) || {};
    queueRender();
  }
  function attachListeners() {
    var live = ['roles', 'permissions', 'users', 'saves', 'customItems', 'customItemIndex', 'userCustomItems', 'userItems', 'settings', 'economy',
      'macros', 'scheduledJobs', 'customTasks', 'userModeration', 'ipBans', 'adminMemo', 'saveSnapshots', 'leaderboard', 'userDirectives',
      'feedback', 'inbox', 'redeemCodes', 'pollVotesAdminSkip', 'polls', 'changelog', 'customThemes', 'customAchievements', 'funFacts', 'hallOfFame',
      'monthlyArchive', 'tournaments', 'appeals', 'accountRequests', 'surveys', 'referrals'];
    live.forEach(function (p) {
      A.unsub.push(S.onValue(p, function (v) { A.data[p] = v || {}; queueRender(); }, function () {}));
    });
    A.unsub.push(S.onValueLast('adminLogs', 300, function (v) { A.data.adminLogs = v || {}; queueRender(); }, function () {}));
    A.unsub.push(S.onValueLast('accessLogs', 300, function (v) { A.data.accessLogs = v || {}; queueRender(); }, function () {}));
    // scheduled jobs + auto-quarantine policy: run due jobs while any admin console is open
    if (A.jobTimer) clearInterval(A.jobTimer);
    A.jobTimer = setInterval(function () { processDueJobs(); }, 5000);
    setTimeout(function () { processDueJobs(); }, 1200);
  }
  /* ── render pipeline (never wipe a focused form / open dropdown / preview) ──
     · every background DB tick calls queueRender(); renderPanel() refuses to replace DOM while the
       admin is focused inside a field (#tabContent input/textarea/select) and retries on focusout.
     · live search boxes re-render while focused and restore focus + caret afterwards.
     · when a render does happen, user-modified fields (dirty vs. last rendered baseline) are
       re-applied afterwards and imperative preview boxes (raw diff / language diff / creator / offline) are restored.
     · identical markup → no DOM write at all.  Modals live outside #tabContent and are never touched. */
  var SEARCH_FOCUS_IDS = ['accountsSearch', 'explorerSearch', 'auditSearch', 'accessSearch'];
  function queueRender(opts) {
    opts = opts || {};
    if (opts.keepFocus) A.keepFocusNext = opts.keepFocus === true ? ((document.activeElement && document.activeElement.id) || '') : String(opts.keepFocus);
    if (opts.allowFocused) A.allowFocusedRender = true;
    if (A.renderQueued) return; A.renderQueued = true;
    setTimeout(function () { A.renderQueued = false; renderPanel(); }, 30);
  }
  function forceRender() { A.renderQueued = false; A.allowFocusedRender = false; A.deferredRender = false; renderPanel(true); }
  function holdRender() { /* legacy no-op: focus-based guard + dirty restore replaced the timed hold */ }
  /* ── form-state preservation ── */
  var FIELD_ATTRS = ['data-raw-field', 'data-raw-op', 'data-json-leaf', 'data-custom-grant', 'data-custom-grant-op', 'data-raw-select', 'data-restrict', 'data-ev', 'data-tier-lock', 'data-theme-bonus', 'data-bal-cost', 'data-bal-scale', 'data-bal-cps', 'data-bal-hidden', 'data-bal-disabled'];
  function fieldKey(el) {
    if (!el || !el.tagName) return null;
    if (el.id) return '#' + el.id;
    for (var i = 0; i < FIELD_ATTRS.length; i++) { var a = FIELD_ATTRS[i]; if (el.hasAttribute(a)) return a + '|' + el.getAttribute(a); }
    if (el.type === 'radio' && el.name) return 'radio|' + el.name;
    return null;
  }
  function readFormState() {
    var out = {};
    var els = document.querySelectorAll('#tabContent input, #tabContent select, #tabContent textarea');
    Array.prototype.forEach.call(els, function (el) {
      var k = fieldKey(el); if (!k) return;
      if (el.type === 'radio') { if (el.checked) out[k] = el.value; return; }
      if (el.type === 'checkbox') { out[k] = !!el.checked; return; }
      out[k] = el.value;
    });
    return out;
  }
  function captureBaseline() { A.baseline = readFormState(); }
  function collectDirtyFields() {
    var cur = readFormState(); var dirty = {};
    Object.keys(cur).forEach(function (k) { if (!(k in A.baseline) || A.baseline[k] !== cur[k]) dirty[k] = cur[k]; });
    return dirty;
  }
  function applyDirtyFields(dirty) {
    Object.keys(dirty || {}).forEach(function (k) {
      var els = [];
      if (k.indexOf('#') === 0) { var one = $(k.slice(1)); if (one) els = [one]; }
      else if (k.indexOf('radio|') === 0) els = Array.prototype.slice.call(document.querySelectorAll('#tabContent input[type=radio][name="' + k.slice(6) + '"]'));
      else { var i = k.indexOf('|'); var a = k.slice(0, i), v = k.slice(i + 1); try { els = Array.prototype.slice.call(document.querySelectorAll('#tabContent [' + a + '="' + (window.CSS && CSS.escape ? CSS.escape(v) : v) + '"]')); } catch (e) { els = []; } }
      els.forEach(function (el) {
        if (!el) return;
        if (k.indexOf('radio|') === 0) { el.checked = (el.value === dirty[k]); return; }
        if (el.type === 'checkbox') { el.checked = !!dirty[k]; return; }
        el.value = dirty[k];
      });
    });
  }
  function isFormFocused() {
    var ae = document.activeElement; if (!ae || !ae.tagName || !ae.closest) return false;
    if (!ae.closest('#tabContent')) return false;
    var tag = ae.tagName;
    if (tag === 'SELECT' || tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') { var tp = (ae.getAttribute('type') || 'text').toLowerCase(); return !(tp === 'checkbox' || tp === 'radio' || tp === 'button' || tp === 'submit'); }
    return false;
  }

  /* ── derived collections ──────────────────────────────────────────────── */
  function usersArr() { return Object.keys(A.data.users || {}).map(function (k) { var u = A.data.users[k]; u.uid = k; return u; }); }
  function uidOf(x) {
    x = String(x || '').trim(); if (!x) return '';
    if (A.data.users && A.data.users[x]) return x;
    var low = x.toLowerCase();
    var hit = usersArr().filter(function (u) { return String(u.email || '').toLowerCase() === low; })[0];
    return hit ? hit.uid : x;
  }
  function roleOf(uid) { return (A.data.roles || {})[uid] || 'user'; }
  function unameOf(uid) { var u = (A.data.users || {})[uid]; return (u && (u.displayName || u.email)) || uid; }
  function saveOf(uid) { return (A.data.saves || {})[uid] || null; }
  /* current language of a user: users/{uid}/lang first, then save settings.i18n, else 'en' */
  function userLangOf(uid) {
    var u = (A.data.users || {})[uid] || {};
    if (u.lang === 'ko' || u.lang === 'en') return u.lang;
    var s = saveOf(uid);
    if (s && s.settings && (s.settings.i18n === 'ko' || s.settings.i18n === 'en')) return s.settings.i18n;
    return 'en';
  }
  function langLabel(l) { return l === 'ko' ? 'ko · Korean' : 'en · English'; }

  /* ══════════════════════════════════════════════════════════════════════
     RENDER SHELL
     ══════════════════════════════════════════════════════════════════════ */
  function renderPanel(force) {
    if (!A.user || A.role !== 'admin') return;
    // never swap the DOM while a pointer button is held down: mousedown on a control, replace DOM, mouseup → click is swallowed
    if (!force && A.pointerDown) { A.deferredRender = true; return; }
    var ae = document.activeElement;
    var keepId = null, keepSel = null;
    if (!force && isFormFocused()) {
      var searchOk = ae && SEARCH_FOCUS_IDS.indexOf(ae.id) >= 0 && A.keepFocusNext === ae.id;
      var allowOnce = A.allowFocusedRender === true;
      if (searchOk) { keepId = ae.id; try { keepSel = [ae.selectionStart, ae.selectionEnd]; } catch (e) {} }
      else if (!allowOnce) { A.deferredRender = true; return; }
    }
    A.keepFocusNext = null; A.allowFocusedRender = false; A.deferredRender = false;
    // group tabs
    var gHtml = '';
    GROUPS.forEach(function (g) {
      var badge = groupBadge(g.id);
      gHtml += '<button type="button" data-group="' + g.id + '" class="' + (A.group === g.id ? 'active' : '') + '">' + g.label + (badge ? ' <span class="gBadge">' + badge + '</span>' : '') + '</button>';
    });
    var g = GROUPS.filter(function (x) { return x.id === A.group; })[0];
    var sHtml = g.subs.map(function (s) { return '<button type="button" data-sub="' + s[0] + '" class="' + (A.sub === s[0] ? 'active' : '') + '">' + s[1] + '</button>'; }).join('');
    var cHtml = renderSub(A.sub);
    var sig = gHtml + '\u0001' + sHtml + '\u0001' + cHtml;
    if (sig === A.lastHtmlSig) { return; } // markup unchanged → keep the live DOM (and any previews / caret) untouched
    // capture user-modified form fields before the DOM is replaced
    var dirty = A.dropDirtyOnce ? null : collectDirtyFields();
    A.dropDirtyOnce = false;
    var _sx = window.scrollX || 0, _sy = window.scrollY || 0; // #264 scroll-position preservation
    $('groupTabs').innerHTML = gHtml;
    $('subTabs').innerHTML = sHtml;
    $('tabContent').innerHTML = cHtml;
    A.lastHtmlSig = sig;
    captureBaseline();          // pristine values rendered from current data (dirty comparison reference)
    if (dirty) applyDirtyFields(dirty);
    wireAfterRender();
    try { window.scrollTo(_sx, _sy); } catch (eScroll) { }
    if (keepId) { var el = $(keepId); if (el) { try { el.focus(); if (keepSel) el.setSelectionRange(keepSel[0], keepSel[1]); } catch (e2) {} } }
  }
  function groupBadge(gid) {
    if (gid === 'users') { var p = usersArr().filter(function (u) { return u.status === 'pending'; }).length; return p || ''; }
    if (gid === 'live') { var fl = computeFlags().length; return fl || ''; }
    if (gid === 'custom') { var n = Object.keys(A.data.customItems || {}).filter(function (k) { return A.data.customItems[k] && A.data.customItems[k].deleted !== true; }).length; return n || ''; }
    return '';
  }
  function clearRawPreviewState() { A.rawDiffHtml = ''; A.rawLangDiffHtml = ''; A.rawLangSel = null; }
  function switchGroup(gid) { A.group = gid; var g = GROUPS.filter(function (x) { return x.id === gid; })[0]; A.sub = g.subs[0][0]; clearRawPreviewState(); renderPanel(true); }
  function switchSub(sid) { if (sid !== A.sub) clearRawPreviewState(); A.sub = sid; renderPanel(true); }

  function renderSub(sub) {
    switch (sub) {
      case 'overview': return renderOverview();
      case 'multipliers': return renderMultipliers();
      case 'offline': return renderOffline();
      case 'shopBalance': return renderShopBalance();
      case 'events': return renderEvents();
      case 'automation': return renderAutomation();
      case 'simulator': return renderSimulator();
      case 'creator': return renderCustomCreator();
      case 'explorer': return renderExplorer();
      case 'accounts': return renderAccounts();
      case 'approvals': return renderApprovals();
      case 'rawEditor': return renderRawEditor();
      case 'bulk': return renderBulk();
      case 'sessions': return renderSessions();
      case 'flags': return renderFlags();
      case 'fingerprint': return renderFingerprint();
      case 'leaderboard': return renderLeaderboard();
      case 'moderation': return renderModeration();
      case 'permissions': return renderPermissions();
      case 'tasks': return renderTaskManager();
      case 'audit': return renderAudit();
      case 'access': return renderAccess();
      case 'backup': return renderBackup();
      case 'extras': return renderExtras();
    }
    if (window.ClickerAdminV3 && window.ClickerAdminV3.render && window.ClickerAdminV3.render[sub]) return window.ClickerAdminV3.render[sub]();
    return '<p class="muted">Unknown tab.</p>';
  }

  /* ══════════════════════════════════════════════════════════════════════
     1) OVERVIEW
     ══════════════════════════════════════════════════════════════════════ */
  function renderOverview() {
    var users = usersArr(); var saves = A.data.saves || {}; var st = A.data.settings || {};
    var approved = users.filter(function (u) { return u.status === 'approved'; }).length;
    var pending = users.filter(function (u) { return u.status === 'pending'; }).length;
    var online = Object.keys(saves).filter(function (k) { return saves[k] && (now() - (saves[k].lastActiveAt || 0)) < 5 * 60000; }).length;
    var totalLife = 0, totalStardust = 0; Object.keys(saves).forEach(function (k) { totalLife += (saves[k].lifetimeScore || 0); totalStardust += (saves[k].stardust || 0); });
    var kpi = '<div class="grid cols-4">' +
      kpiCard('Accounts', users.length, approved + ' approved · ' + pending + ' pending', 'kpiUsers') +
      kpiCard('Online (5 min)', online, 'active saves', 'kpiOnline') +
      kpiCard('Total lifetime score', f(totalLife), 'across all players', 'kpiLifetime') +
      kpiCard('Total Stardust', f(totalStardust), 'second currency', 'kpiStardust') +
      kpiCard('Save interval', (st.saveIntervalSec || 60) + ' s', 'settings/saveIntervalSec', 'kpiInterval') +
      kpiCard('Maintenance', st.maintenanceMode ? 'ON' : 'off', st.freezeClicking ? 'clicking FROZEN' : 'clicking live', 'kpiMaint') +
      '</div>';
    // 7 day chart (accessLogs per day, Asia/Seoul)
    var days = []; for (var i = 6; i >= 0; i--) days.push(new Date(now() - i * 86400000));
    var counts = days.map(function (d) { return 0; });
    Object.keys(A.data.accessLogs || {}).forEach(function (k) {
      var l = A.data.accessLogs[k]; if (!l || !l.at) return;
      for (var j = 0; j < 7; j++) { if (new Date(l.at).toDateString() === days[j].toDateString()) counts[j]++; }
    });
    var max = Math.max.apply(null, counts.concat([1]));
    var chart = '<div class="card"><h3 class="subTitle" style="margin-top:0">7-day activity (accessLogs)</h3><div class="grid cols-2" id="chart7d">' +
      '<div>' + days.map(function (d, idx) { return '<div class="barRow"><span style="width:46px">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span><div class="barTrack"><div class="barFill" style="width:' + ((counts[idx] / max) * 100).toFixed(1) + '%"></div></div><b style="width:34px;text-align:right">' + counts[idx] + '</b></div>'; }).join('') + '</div>' +
      '<div class="muted" style="font-size:12.5px">Total events in window: <b>' + counts.reduce(function (a, b) { return a + b; }, 0) + '</b><br>Access log entries loaded: ' + Object.keys(A.data.accessLogs || {}).length + '<br>Admin log entries loaded: ' + Object.keys(A.data.adminLogs || {}).length + '</div></div></div>';

    var ks = '<div class="card"><h3 class="subTitle" style="margin-top:0">⛔ Global Kill Switches <span class="muted" style="font-weight:400;font-size:12px">(re-auth required)</span></h3>' +
      '<div class="grid cols-2">' +
      '<label class="chk"><input type="checkbox" id="chkMaintenance"' + (st.maintenanceMode ? ' checked' : '') + '> Global Maintenance Mode (users read-only)</label>' +
      '<label class="chk"><input type="checkbox" id="chkFreezeClicking"' + (st.freezeClicking ? ' checked' : '') + '> Freeze All Clicking / Scoring (rules-enforced)</label>' +
      '<label class="chk"><input type="checkbox" id="chkFreezeLeaderboards"' + (st.freezeLeaderboards ? ' checked' : '') + '> Freeze All Leaderboards</label>' +
      '<label class="chk"><input type="checkbox" id="chkNoticeEnabled"' + (st.noticeBannerEnabled ? ' checked' : '') + '> Global Notice Banner enabled</label>' +
      '</div>' +
      '<div class="field" style="margin-top:8px"><label>Maintenance message</label><input type="text" id="inpMaintMsg" maxlength="200" value="' + esc(st.maintenanceMessage || '') + '"></div>' +
      '<div class="field"><label>Global notice banner text (max 300)</label><input type="text" id="inpNotice" maxlength="300" value="' + esc(st.noticeBanner || '') + '"></div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnApplyKillSwitches">Apply kill switches</button>' +
      '<button class="btn btn-ok" id="btnNoticeBroadcast">Enable banner &amp; broadcast</button>' +
      '<button class="btn" id="btnAllClear">All clear (off)</button></div></div>';

    var interval = '<div class="card"><h3 class="subTitle" style="margin-top:0">⏱️ RTDB Save Interval — <code>settings/saveIntervalSec</code></h3>' +
      '<p class="muted" style="margin:0 0 8px;font-size:12.5px">Every game client listens live to <code>settings</code> and re-schedules its periodic activity sync. Range 10–3600 seconds (integer).</p>' +
      '<div class="inline"><div class="field"><label>Interval (seconds)</label><input type="number" id="inpSaveInterval" min="10" max="3600" step="1" value="' + (st.saveIntervalSec || 60) + '"></div>' +
      '<button class="btn btn-primary" id="btnSaveInterval">Apply interval</button>' +
      '<span class="muted">Quick:</span>' +
      '<button class="btn small" data-interval="15">15s</button><button class="btn small" data-interval="30">30s</button><button class="btn small" data-interval="60">60s</button><button class="btn small" data-interval="120">120s</button><button class="btn small" data-interval="300">300s</button></div>' +
      '<div class="muted" style="font-size:12px;margin-top:8px">Current: <b id="curInterval">' + (st.saveIntervalSec || 60) + ' s</b> · last changed ' + ago(st.updatedAt) + ' by ' + esc(st.updatedBy || '—') + '</div></div>';

    return '<h2 class="secTitle">📊 Overview</h2>' + kpi + '<div class="grid cols-2" style="margin-top:12px">' + ks + interval + '</div>' + '<div style="margin-top:12px">' + chart + '</div>';
  }
  function kpiCard(k, v, s, id) { return '<div class="card kpi"><div class="k">' + esc(k) + '</div><div class="v" id="' + (id || '') + '">' + esc(v) + '</div><div class="s">' + esc(s || '') + '</div></div>'; }

  async function applyKillSwitches(over) {
    await withReauth('Apply global kill switches', async function () {
      var before = A.data.settings || {};
      var next = Object.assign({}, before, {
        saveIntervalSec: M.clampi(before.saveIntervalSec || 60, 10, 3600, 60),
        maintenanceMode: over.maintenance, maintenanceMessage: over.maintMsg || '', freezeClicking: over.freezeClicking, freezeLeaderboards: over.freezeLeaderboards,
        noticeBanner: over.notice || '', noticeBannerEnabled: over.noticeEnabled, autoApproveSignup: before.autoApproveSignup === true,
        updatedAt: now(), updatedBy: A.user.uid
      });
      try { await S.set('settings', next); await logAdmin('settings.killswitch', 'settings', { maintenanceMode: before.maintenanceMode, freezeClicking: before.freezeClicking, freezeLeaderboards: before.freezeLeaderboards, noticeBannerEnabled: before.noticeBannerEnabled }, { maintenanceMode: next.maintenanceMode, freezeClicking: next.freezeClicking, freezeLeaderboards: next.freezeLeaderboards, noticeBannerEnabled: next.noticeBannerEnabled }, ''); A.dropDirtyOnce = true; toast('Kill switches applied', 'ok'); }
      catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
     2) ECONOMY & LIVE
     ══════════════════════════════════════════════════════════════════════ */
  function economyBase() {
    var e = A.data.economy || {};
    return Object.assign({ globalManualMult: 1, globalAutoMult: 1, globalStardustMult: 1, globalEventMult: 1, multiplierExpiresAt: 0, feverUntil: 0, feverMult: 2, updatedAt: now(), updatedBy: A.user.uid, events: {}, themeBonus: {}, catalogOverrides: {}, tierLocks: {} }, e);
  }
  /* ms → value for <input type=datetime-local> in the admin's LOCAL time (toISOString() would show UTC, 9 h off in KST) */
  function toLocalDateTimeInput(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    function p(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function renderMultipliers() {
    var e = economyBase(); var exp = toLocalDateTimeInput(e.multiplierExpiresAt);
    var oc = M.offlineConfig(e);
    return '<h2 class="secTitle">💰 Global Multipliers &amp; Live Controls</h2>' +
      '<div class="grid cols-2"><div class="card"><h3 class="subTitle" style="margin-top:0">Global multiplier overrides</h3>' +
      '<div class="inline"><div class="field"><label>Manual ×</label><input type="number" id="ecMan" step="0.1" min="0.01" value="' + e.globalManualMult + '"></div>' +
      '<div class="field"><label>Auto ×</label><input type="number" id="ecAuto" step="0.1" min="0.01" value="' + e.globalAutoMult + '"></div>' +
      '<div class="field"><label>Stardust ×</label><input type="number" id="ecStar" step="0.1" min="0.01" value="' + e.globalStardustMult + '"></div>' +
      '<div class="field"><label>Event ×</label><input type="number" id="ecEvent" step="0.1" min="0.01" value="' + e.globalEventMult + '"></div></div>' +
      '<div class="field" style="margin-top:8px"><label>Expires at (local time, optional — empty = permanent until changed)</label><input type="datetime-local" id="ecExp" value="' + esc(exp) + '"></div>' +
      '<p class="muted" style="font-size:12px;margin:0 0 6px">' + (e.multiplierExpiresAt ? (e.multiplierExpiresAt > now() ? ('Active until ' + dt(e.multiplierExpiresAt)) : ('Expired ' + dt(e.multiplierExpiresAt) + ' — reset to ×1')) : 'No expiry set — multipliers stay active until changed.') + '</p>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveMultipliers">Apply multipliers</button><button class="btn" id="btnResetMultipliers">Reset to ×1</button></div>' +
      '<p class="muted" style="font-size:12px;margin:8px 0 0">🌙 Offline earnings: <b id="offlineSummary">' + (oc.enabled ? ('×' + oc.mult + ' · ' + Math.round(oc.rate * 1000) / 10 + '% rate · cap ' + Big.fmtDuration(oc.maxSec * 1000)) : 'OFF (disabled)') + '</b> — edit in the 🌙 Offline Earnings sub-tab.</p></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🔥 Global Fever Time</h3>' +
      '<div class="inline"><div class="field"><label>Fever multiplier</label><input type="number" id="feverMultIn" step="0.5" min="1" max="100" value="' + (e.feverMult || 2) + '"></div>' +
      '<div class="field"><label>Minutes from now</label><input type="number" id="feverMin" step="1" min="1" max="240" value="15"></div>' +
      '<button class="btn btn-gold" id="btnGlobalFever">🔥 One-click Global Fever Time</button></div>' +
      '<p class="muted" style="font-size:12px">Fever ends: <b id="feverUntilTxt">' + (e.feverUntil ? dt(e.feverUntil) : '—') + '</b></p>' +
      '<h4 class="subSub">Preset Admin Macros</h4><div class="rowBtns">' +
      '<button class="btn btn-gold" data-macro="tournament">🏆 Tournament Mode</button><button class="btn btn-gold" data-macro="weekend2x">🎉 Weekend ×2</button><button class="btn btn-gold" data-macro="normal">⚖️ Normal Balance</button></div>' +
      '<p class="muted" style="font-size:12px">Tournament: freezes leaderboards + notice. Weekend ×2: ×2 global multipliers for 48 h. Normal: resets everything to baseline (incl. offline earnings ×1 · 8 h).</p></div></div>';
  }
  async function saveMultipliers(man, auto, star, evt, expMs) {
    var e = economyBase(); var before = { globalManualMult: e.globalManualMult, globalAutoMult: e.globalAutoMult, globalStardustMult: e.globalStardustMult, globalEventMult: e.globalEventMult, multiplierExpiresAt: e.multiplierExpiresAt };
    e.globalManualMult = M.clampNum(man, 0.01, 1e6, 1); e.globalAutoMult = M.clampNum(auto, 0.01, 1e6, 1); e.globalStardustMult = M.clampNum(star, 0.01, 1e6, 1); e.globalEventMult = M.clampNum(evt, 0.01, 1e6, 1);
    e.multiplierExpiresAt = expMs || 0; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.multipliers', 'economy', before, { globalManualMult: e.globalManualMult, globalAutoMult: e.globalAutoMult, globalStardustMult: e.globalStardustMult, globalEventMult: e.globalEventMult, multiplierExpiresAt: e.multiplierExpiresAt }); A.dropDirtyOnce = true; toast('Global multipliers applied', 'ok'); }
    catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function globalFever(mult, minutes) {
    var e = economyBase(); var before = { feverUntil: e.feverUntil, feverMult: e.feverMult };
    e.feverMult = M.clampNum(mult, 1, 100, 2); e.feverUntil = now() + M.clampNum(minutes, 1, 240, 15) * 60000; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.fever', 'economy/feverUntil', before, { feverUntil: e.feverUntil, feverMult: e.feverMult }); A.dropDirtyOnce = true; toast('🔥 Global Fever Time started', 'ok'); }
    catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function applyPresetMacro(name) {
    var e = economyBase(), st = Object.assign({}, A.data.settings || {});
    var beforeE = { globalAutoMult: e.globalAutoMult, globalManualMult: e.globalManualMult, multiplierExpiresAt: e.multiplierExpiresAt, feverUntil: e.feverUntil, offlineMult: e.offlineMult, offlineMaxSec: e.offlineMaxSec }, beforeS = { freezeLeaderboards: st.freezeLeaderboards, noticeBannerEnabled: st.noticeBannerEnabled, freezeClicking: st.freezeClicking };
    if (name === 'tournament') {
      st.freezeLeaderboards = true; st.noticeBanner = '🏆 Tournament in progress — leaderboards are frozen for verified results.'; st.noticeBannerEnabled = true; e.feverUntil = 0;
    } else if (name === 'weekend2x') {
      e.globalAutoMult = 2; e.globalManualMult = 2; e.multiplierExpiresAt = now() + 48 * 3600000; st.noticeBanner = '🎉 Weekend ×2 — all clickers get DOUBLE CPS until ' + new Date(e.multiplierExpiresAt).toLocaleString() + '!'; st.noticeBannerEnabled = true;
    } else {
      e.globalAutoMult = 1; e.globalManualMult = 1; e.globalStardustMult = 1; e.globalEventMult = 1; e.multiplierExpiresAt = 0; e.feverUntil = 0; e.offlineMult = 1; e.offlineMaxSec = 28800; st.freezeLeaderboards = false; st.freezeClicking = false; st.noticeBannerEnabled = false; st.maintenanceMode = false;
    }
    st.updatedAt = now(); st.updatedBy = A.user.uid; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try {
      var l = logRec('macro.preset.' + name, 'macro:' + name, { economy: beforeE, settings: beforeS }, { economy: { globalAutoMult: e.globalAutoMult, globalManualMult: e.globalManualMult, multiplierExpiresAt: e.multiplierExpiresAt, feverUntil: e.feverUntil, offlineMult: e.offlineMult, offlineMaxSec: e.offlineMaxSec }, settings: { freezeLeaderboards: st.freezeLeaderboards, noticeBannerEnabled: st.noticeBannerEnabled } });
      await S.update({ economy: e, settings: st, ['adminLogs/' + l.key]: l.rec });
      A.dropDirtyOnce = true; toast('Preset applied: ' + name, 'ok');
    } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }

  /* ══════════════════════════════════════════════════════════════════════
     OFFLINE EARNINGS — economy/offlineMult + economy/offlineMaxSec
     ══════════════════════════════════════════════════════════════════════ */
  function offlineState() {
    var e = A.data.economy || {};
    var hasM = typeof e.offlineMult === 'number' && isFinite(e.offlineMult), hasS = typeof e.offlineMaxSec === 'number' && isFinite(e.offlineMaxSec);
    return { mult: hasM ? M.clampNum(e.offlineMult, 0, 100, 1) : M.OFFLINE_DEFAULT_MULT, maxSec: hasS ? M.clampi(e.offlineMaxSec, 0, M.OFFLINE_MAX_MAX_SEC, 28800) : M.OFFLINE_DEFAULT_MAX_SEC, set: hasM || hasS };
  }
  function renderOffline() {
    var o = offlineState();
    var hours = Math.round(o.maxSec / 360) / 10;
    var enabled = o.mult > 0 && o.maxSec > 0;
    var ratePct = Math.round(M.OFFLINE_BASE_RATE * o.mult * 1000) / 10;
    var capTxt = Big.fmtDuration(o.maxSec * 1000);
    return '<h2 class="secTitle">🌙 Offline Earnings</h2>' +
      '<div class="grid cols-2"><div class="card"><h3 class="subTitle" style="margin-top:0">Global offline earnings — <code>economy/offlineMult</code> · <code>economy/offlineMaxSec</code></h3>' +
      '<p class="muted" style="font-size:12.5px;margin-top:0">When a player returns after being away (≥ 30 s) they receive <b>Auto CPS × time away × 50% × offline multiplier</b>, capped at the max duration. Set <b>multiplier 0</b> or <b>max duration 0</b> to disable offline earnings completely. Game clients read this live on sign-in and show it in the “Welcome back” modal.</p>' +
      '<div class="inline">' +
      '<div class="field"><label>Saved status</label><span class="pill ' + (enabled ? 'ok' : 'danger') + '" id="offlineStatusPill">' + (enabled ? 'ON · ' + ratePct + '% rate' : 'OFF (disabled)') + '</span></div>' +
      '<div class="field"><label>Saved values</label><span class="muted" id="offlineCurrent">' + (o.set ? ('×' + o.mult + ' · ' + capTxt) : ('not set → defaults ×1 · ' + capTxt)) + '</span></div></div>' +
      '<div class="inline">' +
      '<div class="field" style="min-width:180px"><label>Offline Multiplier × (0 = off, 1 = 50%, 2 = 100%)</label><input type="number" id="inpOfflineMult" min="0" max="100" step="0.1" value="' + o.mult + '"></div>' +
      '<div class="field" style="min-width:180px"><label>Max Duration in hours (0 = off, max 720)</label><input type="number" id="inpOfflineHours" min="0" max="720" step="0.25" value="' + hours + '"></div>' +
      '</div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveOffline">💾 Save offline earnings (re-auth)</button>' +
      '<button class="btn" id="btnResetOffline">↩ Reset to defaults (×1 · 8 h)</button></div>' +
      '<div class="muted" style="font-size:12px;margin-top:8px">Last economy change: ' + (A.data.economy && A.data.economy.updatedAt ? dt(A.data.economy.updatedAt) + ' by ' + esc(A.data.economy.updatedBy || '—') : '—') + '</div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">📈 Live preview</h3>' +
      '<div class="inline"><div class="field"><label>Reference Auto CPS (pts/s)</label><input type="number" id="offlineRefCps" min="0" step="any" value="100"></div>' +
      '<div class="field"><label>Away for (hours)</label><input type="number" id="offlineRefHours" min="0" step="0.25" value="1"></div></div>' +
      '<div id="offlinePreviewBox" class="card" style="margin-top:10px;background:var(--bg2)"></div>' +
      '<p class="muted" style="font-size:12px;margin-bottom:0">Preview uses the values typed above (before saving). The in-game “Welcome back” modal shows the same rate and cap.</p></div></div>';
  }
  function updateOfflinePreview() {
    var box = $('offlinePreviewBox'); if (!box) return;
    var mult = Number($('inpOfflineMult').value), hours = Number($('inpOfflineHours').value);
    var cps = Math.max(0, Number($('offlineRefCps').value) || 0), awayH = Math.max(0, Number($('offlineRefHours').value) || 0);
    if (!isFinite(mult) || mult < 0) mult = 0; if (mult > 100) mult = 100;
    if (!isFinite(hours) || hours < 0) hours = 0; if (hours > 720) hours = 720;
    var maxSec = Math.round(hours * 3600);
    var ratePct = Math.round(M.OFFLINE_BASE_RATE * mult * 1000) / 10;
    var effSec = Math.min(awayH * 3600, maxSec);
    var gain = (mult > 0 && maxSec > 0 && effSec > M.OFFLINE_MIN_IDLE_SEC) ? cps * effSec * M.OFFLINE_BASE_RATE * mult : 0;
    var gain1h = (mult > 0 && maxSec > 0) ? cps * Math.min(3600, maxSec) * M.OFFLINE_BASE_RATE * mult : 0;
    var capTxt = Big.fmtDuration(maxSec * 1000);
    box.innerHTML = '<div class="grid cols-3">' + kpiCard('Effective rate', (mult > 0 && maxSec > 0) ? ratePct + '%' : 'OFF', '50% × ×' + mult) +
      kpiCard('Max duration', capTxt, maxSec + ' s') +
      kpiCard('Preview gain', '+' + f(gain) + ' pts', f(cps) + '/s away ' + awayH + ' h' + (awayH * 3600 > maxSec ? ' (capped)' : '')) + '</div>' +
      '<p class="muted" style="font-size:12px;margin:6px 0 0" id="offlinePreview">' + esc(f(cps) + '/s · 1 h away → +' + f(gain1h) + ' pts at ×' + mult + ' (' + ratePct + '%), cap ' + capTxt + '.' + (mult <= 0 || maxSec <= 0 ? ' Offline earnings OFF.' : '')) + '</p>';
  }
  async function saveOffline(multRaw, hoursRaw, note) {
    var mult = Number(multRaw), hours = Number(hoursRaw);
    if (!isFinite(mult) || mult < 0 || mult > 100) { toast('Offline multiplier must be a number from 0 to 100', 'err'); return; }
    if (!isFinite(hours) || hours < 0 || hours > 720) { toast('Max duration must be 0–720 hours (30 days)', 'err'); return; }
    var multR = Math.round(mult * 100) / 100, maxSec = Math.round(hours * 3600);
    await withReauth('Save offline earnings (×' + multR + ' · ' + hours + ' h)', async function () {
      var e = economyBase();
      var before = { offlineMult: e.offlineMult === undefined ? null : e.offlineMult, offlineMaxSec: e.offlineMaxSec === undefined ? null : e.offlineMaxSec };
      e.offlineMult = multR; e.offlineMaxSec = maxSec; e.updatedAt = now(); e.updatedBy = A.user.uid;
      try {
        await S.set('economy', e);
        await logAdmin('economy.offline', 'economy/offlineMult+offlineMaxSec', before, { offlineMult: e.offlineMult, offlineMaxSec: e.offlineMaxSec }, note || '');
        A.dropDirtyOnce = true;
        toast('🌙 Offline earnings saved: ×' + e.offlineMult + ' · ' + Big.fmtDuration(e.offlineMaxSec * 1000), 'ok', 3200);
      } catch (err) { toast('Failed: ' + (err.code || err.message), 'err', 3600); }
    });
  }

  function renderShopBalance() {
    var e = economyBase(); var ov = e.catalogOverrides || {}, locks = e.tierLocks || {};
    var rows = window.CATALOG.map(function (it) {
      var o = ov[it.id] || {};
      return '<tr data-bal-item="' + it.id + '"><td>' + it.icon + ' ' + esc(it.en) + '<div class="muted" style="font-size:11px">' + it.id + ' · ' + it.era + '</div></td>' +
        '<td class="num"><input type="number" data-bal-cost="' + it.id + '" value="' + (o.cost !== undefined ? o.cost : it.cost) + '" style="width:120px"></td>' +
        '<td class="num"><input type="number" data-bal-scale="' + it.id + '" step="0.01" value="' + (o.scale !== undefined ? o.scale : it.scale) + '" style="width:70px"></td>' +
        '<td class="num"><input type="number" data-bal-cps="' + it.id + '" step="0.001" value="' + (o.cps !== undefined ? o.cps : it.cps) + '" style="width:110px"' + (it.mult ? ' disabled' : '') + '></td>' +
        '<td><label class="chk"><input type="checkbox" data-bal-hidden="' + it.id + '"' + (o.hidden ? ' checked' : '') + '> hidden</label> <label class="chk"><input type="checkbox" data-bal-disabled="' + it.id + '"' + (o.disabled ? ' checked' : '') + '> disabled</label></td>' +
        '<td>' + (it.mult ? '×' + it.mult + ' mult' : '') + '</td></tr>';
    }).join('');
    var eraLocks = window.ERAS.map(function (er) { return '<label class="chk" style="margin-right:10px"><input type="checkbox" data-tier-lock="' + er.id + '"' + (locks[er.id] ? ' checked' : '') + '> ' + er.icon + ' ' + esc(er.en) + '</label>'; }).join('');
    return '<h2 class="secTitle">🏪 Regular Shop Balance Editor</h2>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Era tier locks (force-lock an era)</h3><div>' + eraLocks + '</div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveBalance">Save balance overrides</button><button class="btn" id="btnClearBalance">Clear all overrides</button><button class="btn btn-gold" id="btnSaveTierLocks">Save tier locks</button></div></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl"><thead><tr><th>Item</th><th class="num">Cost</th><th class="num">Scale</th><th class="num">CPS</th><th>Flags</th><th>Note</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  async function saveShopBalance() {
    var e = economyBase(); var ov = {}; var base = e.catalogOverrides || {};
    window.CATALOG.forEach(function (it) {
      var costEl = document.querySelector('[data-bal-cost="' + it.id + '"]'), scaleEl = document.querySelector('[data-bal-scale="' + it.id + '"]'), cpsEl = document.querySelector('[data-bal-cps="' + it.id + '"]');
      if (!costEl) return;
      var cost = Number(costEl.value), scale = Number(scaleEl.value), cps = it.mult ? undefined : Number(cpsEl.value);
      var hidden = document.querySelector('[data-bal-hidden="' + it.id + '"]').checked, disabled = document.querySelector('[data-bal-disabled="' + it.id + '"]').checked;
      var changed = (cost !== it.cost) || (scale !== it.scale) || (cps !== undefined && cps !== it.cps) || hidden || disabled;
      if (changed) { var o = { cost: M.clampNum(cost, 0, 1e300, it.cost), scale: M.clampNum(scale, 1, 100, it.scale), hidden: !!hidden, disabled: !!disabled }; if (cps !== undefined) o.cps = M.clampNum(cps, 0, 1e15, it.cps); ov[it.id] = o; }
    });
    e.catalogOverrides = ov; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.shopbalance', 'economy/catalogOverrides', { count: Object.keys(base).length }, { count: Object.keys(ov).length, items: Object.keys(ov).slice(0, 40) }); A.dropDirtyOnce = true; toast('Shop balance saved (' + Object.keys(ov).length + ' overridden items)', 'ok'); }
    catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function saveTierLocks() {
    var e = economyBase(); var locks = {};
    window.ERAS.forEach(function (er) { var el = document.querySelector('[data-tier-lock="' + er.id + '"]'); if (el && el.checked) locks[er.id] = true; });
    var before = e.tierLocks || {}; e.tierLocks = locks; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.tierlocks', 'economy/tierLocks', before, locks); A.dropDirtyOnce = true; toast('Tier locks saved', 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }

  function renderEvents() {
    var e = economyBase(); var ev = e.events || {}; var tb = e.themeBonus || {};
    var evHtml = ['candyComet', 'goldenHour', 'bossRush', 'giftDrop'].map(function (k) { return '<label class="chk"><input type="checkbox" data-ev="' + k + '"' + (ev[k] ? ' checked' : '') + '> ' + k + '</label>'; }).join(' ');
    var tbRows = window.THEMES.map(function (th) {
      return '<tr><td>' + th.icon + ' ' + esc(th.en) + ' <span class="muted">(' + th.id + ')</span></td><td class="num">' + Math.round((th.bonus || 0) * 100) + '%</td><td class="num"><input type="number" step="0.01" min="0" max="10" data-theme-bonus="' + th.id + '" value="' + (tb[th.id] !== undefined ? tb[th.id] : th.bonus) + '" style="width:90px"></td></tr>';
    }).join('');
    return '<h2 class="secTitle">🎉 Seasonal Events · Theme Bonus Editor</h2>' +
      '<div class="grid cols-2"><div class="card"><h3 class="subTitle" style="margin-top:0">Seasonal event flags</h3>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:8px">' + evHtml + '</div>' +
      '<div class="inline"><div class="field"><label>UTC start (ISO)</label><input type="text" id="evStart" value="' + esc(ev.eventStartUtc || '2026-12-20T00:00:00Z') + '"></div>' +
      '<div class="field"><label>UTC end (ISO)</label><input type="text" id="evEnd" value="' + esc(ev.eventEndUtc || '2027-01-05T00:00:00Z') + '"></div></div>' +
      '<h4 class="subSub">Global Gift Drop</h4><div class="inline"><div class="field"><label>Emoji</label><input type="text" id="gdEmoji" value="' + esc((e.giftDrop && e.giftDrop.emoji) || '🎁') + '" style="width:60px"></div>' +
      '<div class="field"><label>Value (% of score)</label><input type="number" id="gdValue" min="0" max="1000" value="' + ((e.giftDrop && e.giftDrop.value) || 5) + '"></div>' +
      '<button class="btn btn-gold" id="btnGiftDrop">🎁 Send Global Gift Drop</button></div>' +
      (e.giftDrop && e.giftDrop.at ? '<p class="muted" style="font-size:12px">Last drop: ' + esc(e.giftDrop.emoji || '') + ' +' + esc(e.giftDrop.value) + '% at ' + dt(e.giftDrop.at) + '</p>' : '') +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveEvents">Save event flags</button></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Theme CPS bonus editor</h3><p class="muted" style="font-size:12px">Override the equipped CPS bonus (fraction: 0.15 = +15%) — only active while the theme is equipped.</p>' +
      '<div class="tableWrap" style="max-height:360px"><table class="tbl"><thead><tr><th>Theme</th><th class="num">Default</th><th class="num">Override</th></tr></thead><tbody>' + tbRows + '</tbody></table></div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveThemeBonus">Save theme bonuses</button></div></div></div>';
  }
  async function saveEvents() {
    var e = economyBase(); var before = e.events || {};
    var ev = { candyComet: !!document.querySelector('[data-ev="candyComet"]').checked, goldenHour: !!document.querySelector('[data-ev="goldenHour"]').checked, bossRush: !!document.querySelector('[data-ev="bossRush"]').checked, giftDrop: !!document.querySelector('[data-ev="giftDrop"]').checked, eventStartUtc: $('evStart').value.trim().slice(0, 30), eventEndUtc: $('evEnd').value.trim().slice(0, 30) };
    e.events = ev; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.events', 'economy/events', before, ev); A.dropDirtyOnce = true; toast('Event flags saved', 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function sendGiftDrop() {
    var e = economyBase(); var before = e.giftDrop || null;
    e.giftDrop = { id: 'drop-' + now().toString(36), value: M.clampNum($('gdValue').value, 0, 100000, 5), at: now(), emoji: ($('gdEmoji').value || '🎁').slice(0, 8), from: 'admin' };
    e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.giftdrop', 'economy/giftDrop', before, e.giftDrop); A.dropDirtyOnce = true; toast('🎁 Gift drop sent to all players', 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function saveThemeBonus() {
    var e = economyBase(); var tb = {}; var before = e.themeBonus || {};
    window.THEMES.forEach(function (th) { var el = document.querySelector('[data-theme-bonus="' + th.id + '"]'); var v = Number(el.value); if (isFinite(v) && v !== th.bonus) tb[th.id] = M.clampNum(v, 0, 10, th.bonus); });
    e.themeBonus = tb; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.themebonus', 'economy/themeBonus', before, tb); A.dropDirtyOnce = true; toast('Theme bonuses saved', 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }

  function renderAutomation() {
    var macros = Object.keys(A.data.macros || {}).map(function (k) { return Object.assign({}, A.data.macros[k] || {}, { _id: k }); }).filter(function (m) { return m && m.deleted !== true; });
    var jobs = Object.keys(A.data.scheduledJobs || {}).map(function (k) { return Object.assign({}, A.data.scheduledJobs[k] || {}, { _id: k }); }).filter(function (j) { return j && j.deleted !== true; }).sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var mHtml = macros.length ? macros.map(function (m) { return '<tr><td>' + esc(m.name) + '<div class="muted" style="font-size:11px">' + esc(m.description || '') + '</div></td><td>' + dt(m.createdAt) + '</td><td><button class="btn small" data-apply-macro="' + esc(m._id) + '">Apply</button> <button class="btn small btn-danger" data-del-macro="' + esc(m._id) + '">Delete</button></td></tr>'; }).join('') : '<tr><td colspan="3" class="muted">No saved macros yet.</td></tr>';
    var jHtml = jobs.length ? jobs.map(function (j) { return '<tr><td>' + esc(j.kind) + '</td><td>' + dt(j.at) + '</td><td><code>' + esc((j.payload || '').slice(0, 80)) + '</code></td><td><span class="pill ' + (j.status === 'pending' ? 'warn' : 'ok') + '">' + esc(j.status) + '</span></td><td>' + (j.status === 'pending' ? '<button class="btn small btn-danger" data-cancel-job="' + esc(j._id) + '">Cancel</button>' : '') + '</td></tr>'; }).join('') : '<tr><td colspan="3" class="muted">No scheduled jobs.</td></tr>';
    return '<h2 class="secTitle">⚙️ Macros · Scheduled Automation Queue</h2>' +
      '<div class="grid cols-2"><div class="card"><h3 class="subTitle" style="margin-top:0">Saved Admin Macros</h3>' +
      '<div class="inline"><div class="field"><label>Name</label><input type="text" id="macroName" maxlength="40" placeholder="e.g. Exam Week ×1.5"></div><div class="field"><label>Description</label><input type="text" id="macroDesc" maxlength="200"></div></div>' +
      '<div class="field"><label>Payload JSON (economy/settings overrides)</label><textarea id="macroData" rows="3">{"economy":{"globalAutoMult":1.5,"globalManualMult":1.5}}</textarea></div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveMacro">Save macro</button></div>' +
      '<div class="tableWrap" style="margin-top:8px"><table class="tbl"><thead><tr><th>Macro</th><th>Created</th><th>Actions</th></tr></thead><tbody>' + mHtml + '</tbody></table></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Scheduled automation queue</h3>' +
      '<div class="inline"><div class="field"><label>Kind</label><select id="jobKind"><option value="fever">fever</option><option value="multiplier">multiplier</option><option value="notice">notice</option><option value="event">event</option><option value="saveInterval">saveInterval</option><option value="resetMultipliers">resetMultipliers</option></select></div>' +
      '<div class="field"><label>Run at (local time)</label><input type="datetime-local" id="jobAt"></div>' +
      '<button class="btn btn-primary" id="btnScheduleJob">Schedule</button></div>' +
      '<div class="field"><label>Payload JSON</label><input type="text" id="jobPayload" placeholder=\'{"minutes":10,"mult":2} or {"value":30}\'></div>' +
      '<div class="tableWrap" style="margin-top:8px"><table class="tbl"><thead><tr><th>Kind</th><th>When</th><th>Payload</th><th>Status</th><th></th></tr></thead><tbody>' + jHtml + '</tbody></table></div>' +
      '<p class="muted" style="font-size:12px">Pending jobs run when the due time passes while any admin console is open (or on your next visit).</p></div></div>';
  }
  async function saveMacro() {
    var name = $('macroName').value.trim(); if (!name) { toast('Name required', 'err'); return; }
    var id = 'm-' + now().toString(36); var data = $('macroData').value.trim() || '{}'; try { JSON.parse(data); } catch (e) { toast('Payload must be valid JSON', 'err'); return; }
    var rec = { id: id, name: name.slice(0, 40), description: $('macroDesc').value.trim().slice(0, 200), data: data.slice(0, 60000), createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    try { await S.set('macros/' + id, rec); await logAdmin('macro.save', 'macros/' + id, null, { name: rec.name }); A.dropDirtyOnce = true; toast('Macro saved', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function applyMacro(id) {
    var m = (A.data.macros || {})[id]; if (!m) return;
    var payload; try { payload = JSON.parse(m.data); } catch (e) { toast('Macro payload invalid', 'err'); return; }
    var e = economyBase(); var st = Object.assign({}, A.data.settings || {});
    if (payload.economy) Object.assign(e, payload.economy); if (payload.settings) Object.assign(st, payload.settings);
    e.updatedAt = now(); e.updatedBy = A.user.uid; st.updatedAt = now(); st.updatedBy = A.user.uid;
    try { var l = logRec('macro.apply', 'macros/' + id, null, payload); await S.update({ economy: e, settings: st, ['adminLogs/' + l.key]: l.rec }); toast('Macro applied: ' + m.name, 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  function cleanRec(rec) { var c = Object.assign({}, rec || {}); delete c._id; delete c._key; return c; }
  async function delMacro(id) { var m = (A.data.macros || {})[id]; if (!m) return; try { await S.set('macros/' + id, Object.assign(cleanRec(m), { deleted: true, updatedAt: now() })); await logAdmin('macro.delete', 'macros/' + id, { name: m.name }, { deleted: true }); toast('Macro soft-deleted', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); } }
  async function scheduleJob() {
    var kind = $('jobKind').value; var atStr = $('jobAt').value; var at = atStr ? new Date(atStr).getTime() : now() + 60000; if (!isFinite(at)) at = now() + 60000;
    var payload = $('jobPayload').value.trim() || '{}'; try { JSON.parse(payload); } catch (e) { toast('Payload must be valid JSON', 'err'); return; }
    var id = 'job-' + now().toString(36); var rec = { id: id, kind: kind, at: at, payload: payload.slice(0, 2000), status: 'pending', createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    try { await S.set('scheduledJobs/' + id, rec); await logAdmin('job.schedule', 'scheduledJobs/' + id, null, { kind: kind, at: at }); A.dropDirtyOnce = true; toast('Job scheduled', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function cancelJob(id) { var j = (A.data.scheduledJobs || {})[id]; if (!j) return; try { await S.set('scheduledJobs/' + id, Object.assign(cleanRec(j), { status: 'canceled', deleted: true, updatedAt: now() })); await logAdmin('job.cancel', 'scheduledJobs/' + id, { status: j.status }, { status: 'canceled' }); toast('Job canceled', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); } }
  async function processDueJobs() {
    if (A.jobsBusy || !A.user || A.role !== 'admin') return;
    A.jobsBusy = true;
    try {
      var jobs = Object.keys(A.data.scheduledJobs || {}).map(function (k) { return A.data.scheduledJobs[k]; }).filter(function (j) { return j && j.status === 'pending' && j.deleted !== true && j.at <= now(); });
      for (var i = 0; i < jobs.length; i++) {
        var j = jobs[i]; var payload = {}; try { payload = JSON.parse(j.payload || '{}'); } catch (e) {}
        try {
          if (j.kind === 'fever') { await globalFever(payload.mult || 2, payload.minutes || 10); }
          else if (j.kind === 'multiplier') { var e = economyBase(); var b4 = { globalAutoMult: e.globalAutoMult, globalManualMult: e.globalManualMult, multiplierExpiresAt: e.multiplierExpiresAt }; if (payload.auto) e.globalAutoMult = M.clampNum(payload.auto, 0.01, 1e6, 1); if (payload.manual) e.globalManualMult = M.clampNum(payload.manual, 0.01, 1e6, 1); if (payload.hours) e.multiplierExpiresAt = now() + M.clampNum(payload.hours, 0.1, 8760, 24) * 3600000; e.updatedAt = now(); e.updatedBy = A.user.uid; await S.set('economy', e); await logAdmin('job.multiplier', 'economy', b4, { globalAutoMult: e.globalAutoMult, globalManualMult: e.globalManualMult, multiplierExpiresAt: e.multiplierExpiresAt }); }
          else if (j.kind === 'notice') { var st = Object.assign({}, A.data.settings || {}); st.noticeBanner = String(payload.text || '').slice(0, 300); st.noticeBannerEnabled = payload.enabled !== false; st.updatedAt = now(); st.updatedBy = A.user.uid; await S.set('settings', st); await logAdmin('job.notice', 'settings/noticeBanner', null, { noticeBanner: st.noticeBanner, noticeBannerEnabled: st.noticeBannerEnabled }); }
          else if (j.kind === 'event') { var e2 = economyBase(); Object.keys(payload).forEach(function (k) { if (['candyComet', 'goldenHour', 'bossRush', 'giftDrop'].indexOf(k) >= 0) e2.events[k] = !!payload[k]; }); e2.updatedAt = now(); e2.updatedBy = A.user.uid; await S.set('economy', e2); await logAdmin('job.event', 'economy/events', null, e2.events); }
          else if (j.kind === 'saveInterval') { var st2 = Object.assign({}, A.data.settings || {}); st2.saveIntervalSec = M.clampi(payload.value, 10, 3600, 60); st2.updatedAt = now(); st2.updatedBy = A.user.uid; await S.set('settings', st2); await logAdmin('job.saveinterval', 'settings/saveIntervalSec', null, st2.saveIntervalSec); }
          else if (j.kind === 'resetMultipliers') { await applyPresetMacro('normal'); }
          await S.set('scheduledJobs/' + j.id, Object.assign(cleanRec(j), { status: 'done', updatedAt: now() }));
          await logAdmin('job.run', 'scheduledJobs/' + j.id, { status: 'pending' }, { status: 'done', kind: j.kind });
        } catch (err) { console.warn('job failed', j.id, err); }
      }
      // auto-quarantine policy: when enabled, flagged players are DQ'd on the leaderboard automatically
      var th = acThresholds();
      if (th.autoFlag && th.autoQuarantine) {
        var flags = computeFlags();
        for (var q = 0; q < flags.length; q++) {
          var fl = flags[q]; var entry = (A.data.leaderboard || {})[fl.uid];
          if (entry && entry.dq !== true) {
            try { await S.set('leaderboard/' + fl.uid, Object.assign({}, entry, { dq: true, reason: 'auto-quarantine (flagged)', updatedAt: now() })); await logAdmin('anticheat.autoquarantine', 'leaderboard/' + fl.uid, { dq: false }, { dq: true }, fl.reasons.join('; ').slice(0, 300), fl.uid); } catch (e3) { console.warn('autoquarantine failed', fl.uid, e3); }
          }
        }
      }
    } finally { A.jobsBusy = false; }
  }

  function renderSimulator() {
    var e = economyBase();
    return '<h2 class="secTitle">🧪 Dry-run / Impact Simulator</h2><div class="card"><p class="muted">Preview how a global multiplier or fever change affects a typical player before applying it. Nothing is written.</p>' +
      '<div class="inline"><div class="field"><label>Base Auto CPS</label><input type="number" id="simAuto" value="1000" step="any"></div>' +
      '<div class="field"><label>Base Manual CPS</label><input type="number" id="simManual" value="10" step="any"></div>' +
      '<div class="field"><label>Clicks / s</label><input type="number" id="simClicks" value="2.5" step="0.1"></div>' +
      '<div class="field"><label>Current Auto ×</label><input type="number" id="simCur" value="' + e.globalAutoMult + '" step="0.1"></div>' +
      '<div class="field"><label>Proposed Auto ×</label><input type="number" id="simNew" value="' + (e.globalAutoMult * 2) + '" step="0.1"></div>' +
      '<div class="field"><label>Fever × (new)</label><input type="number" id="simFever" value="' + (e.feverMult || 2) + '" step="0.5"></div>' +
      '<button class="btn btn-primary" id="btnSimRun">Run simulation</button></div>' +
      '<div id="simOut" class="card" style="margin-top:10px;background:var(--bg2)"></div></div>';
  }
  function runSimulator() {
    var auto = Number($('simAuto').value) || 0, manual = Number($('simManual').value) || 0, cps = Number($('simClicks').value) || 0, cur = Number($('simCur').value) || 1, nw = Number($('simNew').value) || 1, fev = Number($('simFever').value) || 1;
    var beforeRate = auto * cur + manual * cur * cps;
    var afterRate = auto * nw * fev + manual * nw * fev * cps;
    var h1 = beforeRate * 3600, h24 = beforeRate * 86400;
    $('simOut').innerHTML = '<div class="grid cols-4">' + kpiCard('Before (pts/s)', f(beforeRate), 'current settings') + kpiCard('After (pts/s)', f(afterRate), 'proposed × fever') +
      kpiCard('Gain', (beforeRate > 0 ? ((afterRate / beforeRate - 1) * 100).toFixed(1) : '∞') + '%', 'multiplier impact') + kpiCard('24h delta', '+' + f(afterRate * 86400 - h24) + ' pts', 'per player per day') + '</div>' +
      '<p class="muted" style="font-size:12.5px;margin-top:8px">1h before: ' + f(h1) + ' → after: ' + f(beforeRate ? h1 * (afterRate / beforeRate) : 0) + '. Simulated only — nothing was written.</p>';
  }

  /* ══════════════════════════════════════════════════════════════════════
     3) ADMIN CUSTOM ITEMS — dedicated space
     ══════════════════════════════════════════════════════════════════════ */
  function customArr() { return Object.keys(A.data.customItems || {}).map(function (k) { return Object.assign({}, A.data.customItems[k] || {}, { _id: k }); }).filter(function (c) { return c && c.deleted !== true; }); }
  function renderCustomCreator() {
    var list = customArr().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var rows = list.map(function (c) {
      var idx = (A.data.customItemIndex || {})[c._id];
      var grants = activeAssignees(c._id);
      var grantedHtml = grants.length ? grants.map(function (g) {
        return '<span class="pill" style="margin:1px;display:inline-flex;align-items:center;gap:4px">' + esc(unameOf(g.uid)) + ' <span class="muted">(' + esc(g.uid) + ')</span> ×' + g.count +
          ' <button class="btn small btn-danger" style="padding:0 5px;font-size:10px" data-ci-unassign="' + esc(c._id) + '" data-ci-uid="' + esc(g.uid) + '">Unassign</button></span>';
      }).join(' ') : '—';
      return '<tr><td><b>' + esc(c.emoji || '✨') + ' ' + esc(c.name) + '</b><div class="muted" style="font-size:11px">' + esc(c.id) + ' · ' + esc(c.rarity) + '</div></td>' +
        '<td><span class="pill ' + (c.mode === 'sale' ? 'ok' : (c.mode === 'assigned' ? 'info' : 'warn')) + '">' + esc(c.mode) + '</span>' + (idx ? ' <span class="muted" style="font-size:11px">indexed</span>' : ' <span class="muted" style="font-size:11px">not listed</span>') + '</td>' +
        '<td class="num">M +' + f(c.manualCpsFlat) + (c.manualCpsPct ? ' · +' + c.manualCpsPct + '%' : '') + '<br>A +' + f(c.autoCpsFlat) + '/s' + (c.autoCpsPct ? ' · +' + c.autoCpsPct + '%' : '') + '</td>' +
        '<td class="num">' + f(c.cost) + '<div class="muted" style="font-size:11px">×' + c.scale + ' · max ' + c.maxOwned + '</div></td>' +
        '<td>' + grantedHtml + '</td>' +
        '<td><button class="btn small" data-ci-edit="' + esc(c._id) + '">Edit</button> ' +
        (c.mode === 'draft' ? '<button class="btn small btn-ok" data-ci-mode="sale" data-ci-id="' + esc(c._id) + '">→ Sale</button>' : (c.mode === 'sale' ? '<button class="btn small" data-ci-mode="draft" data-ci-id="' + esc(c._id) + '">→ Draft</button>' : '')) +
        ' <button class="btn small btn-gold" data-ci-assign="' + esc(c._id) + '">Assign…</button> ' +
        '<button class="btn small btn-danger" data-ci-del="' + esc(c._id) + '">Soft-delete</button></td></tr>';
    }).join('');
    var order = customArr().length;
    var deleted = ciDeletedArr().sort(function (a, b) { return (b.deletedAt || 0) - (a.deletedAt || 0); });
    var delRows = deleted.map(function (c) {
      return '<tr data-ci-deleted-row="' + esc(c._id) + '"><td><b>' + esc(c.emoji || '✨') + ' ' + esc(c.name) + '</b><div class="muted" style="font-size:11px">' + esc(c.id) + ' · ' + esc(c.rarity) + '</div></td>' +
        '<td><span class="pill">' + esc(c.mode) + '</span></td>' +
        '<td>' + esc(dt(c.deletedAt)) + '</td><td class="muted">' + esc(c.deletedBy || '—') + '</td>' +
        '<td><button class="btn small btn-ok" data-ci-restore="' + esc(c._id) + '">♻️ Restore</button></td></tr>';
    }).join('');
    var deletedCard = '<div class="card" id="deletedCustomItemsCard" style="margin-top:12px"><h3 class="subTitle" style="margin-top:0">🗑️ Deleted custom items (' + deleted.length + ') · restore deleted items</h3>' +
      '<p class="muted" style="font-size:12px;margin-top:0">Soft-deleted items stay in <code>customItems</code> with <code>deleted:true</code>. <b>Restore</b> sets <code>deleted:false</code> and re-adds the <code>customItemIndex</code> entry for <code>sale</code>/<code>assigned</code> items (bumps <code>updatedAt</code>, logs <code>customItem.restore</code>).</p>' +
      '<div class="tableWrap"><table class="tbl" id="deletedCustomItemsTable"><thead><tr><th>Item</th><th>Mode</th><th>Deleted at</th><th>Deleted by</th><th>Action</th></tr></thead><tbody>' + (delRows || '<tr><td colspan="5" class="muted">No soft-deleted custom items.</td></tr>') + '</tbody></table></div></div>';
    return '<h2 class="secTitle">✨ Admin Custom Items — dedicated space</h2>' +
      '<p class="muted" style="margin-top:-4px">Custom items appear in the game in a <b>separate “Special · Custom Items” space</b>, apart from the regular shop. Three distribution modes: <b>Draft only</b> (created, not sold, not assigned → invisible to players), <b>For Sale</b> (buyable in the Special space), <b>Assign</b> (granted directly to chosen users).</p>' +
      '<div class="grid cols-2"><div class="card"><h3 class="subTitle" style="margin-top:0">Create custom item</h3>' +
      '<div class="inline"><div class="field" style="flex:0 0 64px"><label>Emoji</label><input type="text" id="ciEmoji" maxlength="8" value="🌟" style="width:56px"></div>' +
      '<div class="field" style="flex:1"><label>Name (≤40)</label><input type="text" id="ciName" maxlength="40" placeholder="e.g. Jaeyun\'s Golden Key"></div>' +
      '<div class="field"><label>Rarity</label><select id="ciRarity">' + RARITIES.map(function (r) { return '<option value="' + r + '">' + r + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="field"><label>Description (≤240)</label><textarea id="ciDesc" rows="2" maxlength="240"></textarea></div>' +
      '<div class="inline"><div class="field"><label>Manual CPS flat</label><input type="number" id="ciManualFlat" value="0" step="any" min="0"></div>' +
      '<div class="field"><label>Manual CPS +%</label><input type="number" id="ciManualPct" value="0" step="any" min="0"></div>' +
      '<div class="field"><label>Auto CPS flat/s</label><input type="number" id="ciAutoFlat" value="0" step="any" min="0"></div>' +
      '<div class="field"><label>Auto CPS +%</label><input type="number" id="ciAutoPct" value="0" step="any" min="0"></div></div>' +
      '<div class="inline"><div class="field"><label>Cost (if sold)</label><input type="number" id="ciCost" value="10000" step="any" min="0"></div>' +
      '<div class="field"><label>Price scale</label><input type="number" id="ciScale" value="1.5" step="0.1" min="1" max="100"></div>' +
      '<div class="field"><label>Max owned</label><input type="number" id="ciMaxOwned" value="10" step="1" min="1" max="100000"></div>' +
      '<div class="field"><label>Item ID (optional)</label><input type="text" id="ciId" maxlength="40" placeholder="auto: c-xxxx"></div></div>' +
      '<h4 class="subSub">Distribution mode</h4><div style="display:flex;gap:12px;flex-wrap:wrap">' +
      '<label class="chk"><input type="radio" name="ciMode" value="draft" checked> 📝 Draft only (create only)</label>' +
      '<label class="chk"><input type="radio" name="ciMode" value="sale"> 🛒 For Sale (list in Special space)</label>' +
      '<label class="chk"><input type="radio" name="ciMode" value="assign"> 🎁 Assign to user(s)</label></div>' +
      '<div class="field" style="margin-top:6px"><label>Assign to (UIDs or emails, comma-separated — used for “Assign”)</label><input type="text" id="ciAssignList" placeholder="uid-user, friend@example.com"></div>' +
      '<div class="rowBtns"><button class="btn btn-gold" id="btnCreateCustomItem">✨ Create custom item</button></div>' +
      '<div class="card" id="ciPreview" style="margin-top:10px;background:var(--bg2)"></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Custom items (' + order + ')</h3><div class="tableWrap" style="max-height:520px"><table class="tbl" id="customItemsTable"><thead><tr><th>Item</th><th>Mode</th><th class="num">CPS bonus</th><th class="num">Price</th><th>Assigned to</th><th>Actions</th></tr></thead><tbody>' + (rows || '<tr><td colspan="6" class="muted">No custom items yet.</td></tr>') + '</tbody></table></div></div></div>' + deletedCard;
  }
  function ciFormValues() {
    var modeEl = document.querySelector('input[name="ciMode"]:checked'); var mode = modeEl ? modeEl.value : 'draft';
    return {
      emoji: ($('ciEmoji').value || '✨').slice(0, 8), name: $('ciName').value.trim(), desc: $('ciDesc').value.trim(), rarity: $('ciRarity').value,
      manualFlat: M.clampNum($('ciManualFlat').value, 0, 1e12, 0), manualPct: M.clampNum($('ciManualPct').value, 0, 1e6, 0), autoFlat: M.clampNum($('ciAutoFlat').value, 0, 1e12, 0), autoPct: M.clampNum($('ciAutoPct').value, 0, 1e6, 0),
      cost: M.clampNum($('ciCost').value, 0, 1e300, 0), scale: M.clampNum($('ciScale').value, 1, 100, 1.5), maxOwned: M.clampi($('ciMaxOwned').value, 1, 100000, 10),
      id: $('ciId').value.trim(), mode: mode, assign: $('ciAssignList').value.trim()
    };
  }
  function updateCiPreview() {
    var el = $('ciPreview'); if (!el) return;
    var v = ciFormValues();
    var modeLabel = v.mode === 'draft' ? '📝 Draft only' : (v.mode === 'sale' ? '🛒 For Sale' : '🎁 Assign');
    el.innerHTML = '<div style="display:flex;gap:8px;align-items:center"><div style="font-size:30px">' + esc(v.emoji) + '</div><div><b>' + esc(v.name || 'Custom item name') + '</b> <span class="pill">' + modeLabel + '</span> <span class="pill">' + esc(v.rarity) + '</span>' +
      '<div class="muted" style="font-size:12px">' + esc(v.desc || 'description…') + '</div><div style="font-size:12px">Manual +' + f(v.manualFlat) + ' · ' + v.manualPct + '% — Auto +' + f(v.autoFlat) + '/s · ' + v.autoPct + '% · ' + (v.mode === 'draft' ? 'not listed' : f(v.cost) + ' (×' + v.scale + ', max ' + v.maxOwned + ')') + '</div></div></div>';
  }
  async function createCustomItem() {
    var v = ciFormValues();
    if (!v.name) { toast('Name is required', 'err'); return; }
    var id = v.id ? v.id.slice(0, 40) : ('c-' + now().toString(36) + Math.random().toString(36).slice(2, 5));
    if (!/^[A-Za-z0-9_-]{2,40}$/.test(id)) { toast('Item ID must be 2–40 chars [A-Za-z0-9_-]', 'err'); return; }
    if ((A.data.customItems || {})[id] && A.data.customItems[id].deleted !== true) { toast('That item ID already exists', 'err'); return; }
    var mode = v.mode === 'assign' ? 'assigned' : v.mode;
    var item = { id: id, name: v.name.slice(0, 40), emoji: v.emoji || '✨', description: v.desc.slice(0, 240), rarity: v.rarity, mode: mode,
      manualCpsFlat: v.manualFlat, manualCpsPct: v.manualPct, autoCpsFlat: v.autoFlat, autoCpsPct: v.autoPct,
      cost: v.cost, scale: v.scale, maxOwned: v.maxOwned, createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    var ups = {}; ups['customItems/' + id] = item;
    var assignedUids = [];
    if (v.mode === 'sale') ups['customItemIndex/' + id] = { mode: 'sale', at: now(), deleted: false };
    if (v.mode === 'assign') {
      var targets = v.assign.split(',').map(uidOf).filter(Boolean);
      if (!targets.length) { toast('Assign mode needs at least one UID/email', 'err'); return; }
      ups['customItemIndex/' + id] = { mode: 'assigned', at: now(), deleted: false };
      targets.forEach(function (uid) { ups['userCustomItems/' + uid + '/' + id] = { itemId: id, count: 1, grantedBy: A.user.uid, grantedAt: now(), source: 'assign', deleted: false }; assignedUids.push(uid); });
      item.deliveredTo = targets.join(',').slice(0, 300); ups['customItems/' + id] = item;
    }
    var l = logRec('customitem.create', 'customItems/' + id, null, { id: id, name: item.name, mode: item.mode, assigned: assignedUids }, '', '');
    ups['adminLogs/' + l.key] = l.rec;
    try {
      await S.update(ups);
      await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.customitem.create', id + ' (' + item.mode + ')');
      toast('✨ Created "' + item.name + '" [' + item.mode + ']', 'ok', 3200);
      $('ciName').value = ''; $('ciDesc').value = ''; $('ciId').value = ''; $('ciAssignList').value = ''; A.dropDirtyOnce = true; A.allowFocusedRender = true; queueRender();
    } catch (e) { toast('Create failed: ' + (e.code || e.message), 'err', 3600); }
  }
  function openCiEdit(id) {
    var c = (A.data.customItems || {})[id]; if (!c) return;
    openAdminModal('✏️ Edit custom item — ' + c.name,
      '<div class="inline"><div class="field"><label>Name</label><input type="text" id="ceName" maxlength="40" value="' + esc(c.name) + '"></div><div class="field"><label>Emoji</label><input type="text" id="ceEmoji" maxlength="8" value="' + esc(c.emoji || '') + '"></div></div>' +
      '<div class="field"><label>Description</label><textarea id="ceDesc" rows="2" maxlength="240">' + esc(c.description || '') + '</textarea></div>' +
      '<div class="inline"><div class="field"><label>Manual flat</label><input type="number" id="ceMF" value="' + c.manualCpsFlat + '"></div><div class="field"><label>Manual %</label><input type="number" id="ceMP" value="' + c.manualCpsPct + '"></div>' +
      '<div class="field"><label>Auto flat</label><input type="number" id="ceAF" value="' + c.autoCpsFlat + '"></div><div class="field"><label>Auto %</label><input type="number" id="ceAP" value="' + c.autoCpsPct + '"></div></div>' +
      '<div class="inline"><div class="field"><label>Cost</label><input type="number" id="ceCost" value="' + c.cost + '" step="any"></div><div class="field"><label>Scale</label><input type="number" id="ceScale" value="' + c.scale + '" step="0.1"></div><div class="field"><label>Max owned</label><input type="number" id="ceMax" value="' + c.maxOwned + '"></div></div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="ceSave">Save changes</button><button class="btn" id="ceCancel">Cancel</button></div>');
    $('ceCancel').onclick = closeAdminModal;
    $('ceSave').onclick = async function () {
      var next = Object.assign({}, c, { name: $('ceName').value.trim().slice(0, 40) || c.name, emoji: $('ceEmoji').value.slice(0, 8) || c.emoji, description: $('ceDesc').value.slice(0, 240),
        manualCpsFlat: M.clampNum($('ceMF').value, 0, 1e12, 0), manualCpsPct: M.clampNum($('ceMP').value, 0, 1e6, 0), autoCpsFlat: M.clampNum($('ceAF').value, 0, 1e12, 0), autoCpsPct: M.clampNum($('ceAP').value, 0, 1e6, 0),
        cost: M.clampNum($('ceCost').value, 0, 1e300, c.cost), scale: M.clampNum($('ceScale').value, 1, 100, c.scale), maxOwned: M.clampi($('ceMax').value, 1, 100000, c.maxOwned), updatedAt: now() });
      delete next._id;
      var tnow = now(); next.updatedAt = tnow;
      var ups = {}; ups['customItems/' + id] = next;
      // bump the public index so live game tabs re-read the edited definition
      ups['customItemIndex/' + id] = { mode: next.mode === 'draft' ? 'sale' : next.mode, at: tnow, deleted: false };
      if (next.mode === 'draft' && !(A.data.customItemIndex || {})[id]) delete ups['customItemIndex/' + id];
      var lc = logRec('customitem.edit', 'customItems/' + id, { name: c.name, manualCpsFlat: c.manualCpsFlat, autoCpsFlat: c.autoCpsFlat, cost: c.cost }, { name: next.name, manualCpsFlat: next.manualCpsFlat, autoCpsFlat: next.autoCpsFlat, cost: next.cost }, '', '');
      ups['adminLogs/' + lc.key] = lc.rec;
      try { await S.update(ups); closeAdminModal(); toast('Custom item updated', 'ok'); }
      catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    };
  }
  async function switchCiMode(id, to) {
    var c = (A.data.customItems || {})[id]; if (!c || c.deleted === true) return;
    var next = Object.assign({}, c, { mode: to, updatedAt: now() }); delete next._id;
    var tnow = now(); var ups = {}; ups['customItems/' + id] = next;
    // customItemIndex.mode may only be 'sale' or 'assigned' (rules enum) — going back to draft = soft-delete the index entry
    var prevIdx = (A.data.customItemIndex || {})[id];
    if (to === 'draft') { if (prevIdx) ups['customItemIndex/' + id] = { mode: prevIdx.mode === 'assigned' ? 'assigned' : 'sale', at: tnow, deleted: true }; }
    else ups['customItemIndex/' + id] = { mode: to, at: tnow, deleted: false };
    var l = logRec('customitem.mode', 'customItems/' + id, { mode: c.mode }, { mode: to }); ups['adminLogs/' + l.key] = l.rec;
    try { await S.update(ups); toast('Mode switched: ' + c.mode + ' → ' + to, 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function softDeleteCi(id) {
    var c = (A.data.customItems || {})[id]; if (!c) return;
    var next = Object.assign({}, c, { deleted: true, deletedAt: now(), deletedBy: A.user.uid }); delete next._id;
    var ups = {}; ups['customItems/' + id] = next;
    if ((A.data.customItemIndex || {})[id]) ups['customItemIndex/' + id] = Object.assign({}, A.data.customItemIndex[id], { deleted: true, at: now() });
    var l = logRec('customitem.delete', 'customItems/' + id, { name: c.name, mode: c.mode }, { deleted: true }); ups['adminLogs/' + l.key] = l.rec;
    try { await S.update(ups); toast('Soft-deleted "' + c.name + '"', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  function openCiAssign(id) {
    var c = (A.data.customItems || {})[id]; if (!c) return;
    var options = usersArr().map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc((u.displayName || '') + ' · ' + (u.email || '') + ' (' + u.uid + ')') + '</option>'; }).join('');
    var current = activeAssignees(id);
    var curHtml = current.length ? '<div class="card" style="background:var(--bg2)"><h4 class="subSub" style="margin-top:0">Currently assigned (' + current.length + ')</h4>' +
      current.map(function (g) { return '<div class="inline" style="justify-content:space-between;align-items:center;gap:8px"><span>' + esc(unameOf(g.uid)) + ' · <code>' + esc(g.uid) + '</code> · ×' + g.count + '</span><button class="btn small btn-danger" data-ci-unassign="' + esc(id) + '" data-ci-uid="' + esc(g.uid) + '">Unassign</button></div>'; }).join('') + '</div>' : '<p class="muted">Nobody is currently assigned this item.</p>';
    openAdminModal('🎁 Assign "' + c.name + '" to user(s)',
      '<p class="muted">Grants the item directly to the selected users (writes <code>userCustomItems/&lt;uid&gt;/' + esc(id) + '</code>). They will see it in the Special space with a <b>ASSIGNED</b> badge.</p>' +
      curHtml +
      '<div class="field"><label>Users (Ctrl/Cmd-click for multiple)</label><select id="ciAssignSel" multiple size="8">' + options + '</select></div>' +
      '<div class="field"><label>Count per user</label><input type="number" id="ciAssignCount" value="1" min="1" max="1000"></div>' +
      '<div class="rowBtns"><button class="btn btn-gold" id="ciAssignGo">Assign</button><button class="btn" id="ciAssignCancel">Cancel</button></div>');
    $('ciAssignCancel').onclick = closeAdminModal;
    Array.prototype.forEach.call(document.querySelectorAll('#adminModalBody [data-ci-unassign]'), function (b) {
      b.onclick = async function () { var ok = await unassignCustomItem(b.getAttribute('data-ci-unassign'), b.getAttribute('data-ci-uid')); if (ok) openCiAssign(id); };
    });
    $('ciAssignGo').onclick = async function () {
      var sel = $('ciAssignSel'); var uids = Array.prototype.slice.call(sel.selectedOptions).map(function (o) { return o.value; });
      if (!uids.length) { toast('Pick at least one user', 'err'); return; }
      var count = M.clampi($('ciAssignCount').value, 1, 1000, 1);
      var item = Object.assign({}, c, { mode: 'assigned', updatedAt: now() }); delete item._id;
      var ups = {}; ups['customItems/' + id] = item; ups['customItemIndex/' + id] = { mode: 'assigned', at: now(), deleted: false };
      uids.forEach(function (uid) { ups['userCustomItems/' + uid + '/' + id] = { itemId: id, count: count, grantedBy: A.user.uid, grantedAt: now(), source: 'assign', deleted: false }; });
      var l = logRec('customitem.assign', 'customItems/' + id, { mode: c.mode }, { mode: 'assigned', uids: uids, count: count }); ups['adminLogs/' + l.key] = l.rec;
      try { await S.update(ups); closeAdminModal(); toast('Assigned to ' + uids.length + ' user(s)', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    };
  }

  function renderExplorer() {
    var savedUid = A.selectedUid || '';
    var rows = [];
    window.CATALOG.forEach(function (it) {
      var o = (A.economyNow = A.data.economy || {}).catalogOverrides ? (A.data.economy.catalogOverrides || {})[it.id] : null;
      rows.push({ kind: 'regular', id: it.id, icon: it.icon, name: it.en, group: it.era, power: it.mult ? ('×' + it.mult) : (f(it.cps) + '/s'), cost: it.cost, status: o ? ((o.disabled ? 'disabled ' : '') + (o.hidden ? 'hidden' : 'override')) : 'active' });
    });
    customArr().forEach(function (c) { rows.push({ kind: 'custom', id: c._id, icon: c.emoji || '✨', name: c.name, group: c.rarity, power: 'M+' + f(c.manualCpsFlat) + ' A+' + f(c.autoCpsFlat) + '/s', cost: c.cost, status: c.mode }); });
    if (A.explorerKind !== 'all') rows = rows.filter(function (r) { return r.kind === A.explorerKind; });
    if (A.explorerSearch) { var q = A.explorerSearch.toLowerCase(); rows = rows.filter(function (r) { return (r.name + ' ' + r.id + ' ' + r.group).toLowerCase().indexOf(q) >= 0; }); }
    var userOpts = '<option value="">— select user —</option>' + usersArr().map(function (u) { return '<option value="' + esc(u.uid) + '"' + (u.uid === savedUid ? ' selected' : '') + '>' + esc((u.displayName || '') + ' · ' + (u.email || '') + ' (' + u.uid + ')') + '</option>'; }).join('');
    var allItems = [];
    window.CATALOG.forEach(function (it) { allItems.push({ kind: 'regular', id: it.id, label: (it.icon || '') + ' ' + it.en + ' [' + it.id + ']' }); });
    customArr().forEach(function (c) { allItems.push({ kind: 'custom', id: c._id, label: (c.emoji || '✨') + ' ' + c.name + ' [' + c._id + ']' }); });
    var lookupOpts = '<option value="">— select an item —</option>' + allItems.map(function (it) { var v = it.kind + ':' + it.id; return '<option value="' + esc(v) + '"' + ((A.explorerLookupKind || 'regular') + ':' + A.explorerLookupId === v ? ' selected' : '') + '>' + esc(it.label) + '</option>'; }).join('');
    var sv = savedUid ? saveOf(savedUid) : null;
    var grantMap = (A.data.userCustomItems || {})[savedUid] || {};
    var body = rows.slice(0, 400).map(function (r) {
      var has = '—';
      if (savedUid) {
        if (r.kind === 'regular') has = String(((sv && sv.owned) || {})[r.id] || 0);
        else {
          var co = (sv && sv.customOwned && sv.customOwned[r.id]) || 0;
          var gr = grantMap[r.id]; var gc = (gr && gr.deleted !== true) ? (gr.count || 0) : 0;
          has = co + (gc ? (co ? ' + ' : '') + gc + ' assigned' : '');
          if (!co && !gc) has = '0';
        }
      }
      var acts = (savedUid ? '<button class="btn small btn-ok" data-x-add="' + esc(r.id) + '" data-x-kind="' + r.kind + '">+1</button> <button class="btn small btn-danger" data-x-remove="' + esc(r.id) + '" data-x-kind="' + r.kind + '">remove</button>' : '<span class="muted">pick user</span>') +
        ' <button class="btn small btn-gold" data-x-who="' + esc(r.id) + '" data-x-who-kind="' + r.kind + '">🔍 Who owns? · check owners</button>';
      return '<tr><td><span class="pill ' + (r.kind === 'regular' ? '' : 'info') + '">' + r.kind + '</span></td><td>' + r.icon + ' ' + esc(r.name) + '<div class="muted" style="font-size:11px">' + esc(r.id) + '</div></td><td>' + esc(r.group) + '</td><td>' + esc(r.power) + '</td><td class="num">' + f(r.cost) + '</td><td><span class="pill">' + esc(r.status) + '</span></td>' +
        '<td class="num">' + esc(has) + '</td><td>' + acts + '</td></tr>';
    }).join('');
    var noSaveNotice = (savedUid && !sv) ? '<p class="msg" id="explorerNoSave">⚠️ ' + esc(unameOf(savedUid)) + ' has no save yet — pressing <b>+1</b> on a regular item first creates a default save for them (saves/&lt;uid&gt;), then adds the item.</p>' : '';
    return '<h2 class="secTitle">🗂️ All Items Explorer — regular catalog + admin custom items</h2>' +
      '<div class="card"><div class="inline"><div class="field"><label>Search</label><input type="text" id="explorerSearch" value="' + esc(A.explorerSearch) + '" placeholder="name / id / era"></div>' +
      '<div class="field"><label>Kind</label><select id="explorerKind"><option value="all"' + (A.explorerKind === 'all' ? ' selected' : '') + '>All</option><option value="regular"' + (A.explorerKind === 'regular' ? ' selected' : '') + '>Regular</option><option value="custom"' + (A.explorerKind === 'custom' ? ' selected' : '') + '>Custom (admin)</option></select></div>' +
      '<div class="field" style="min-width:280px"><label>Per-user add/remove target</label><select id="explorerUser">' + userOpts + '</select></div>' +
      '<div class="field" style="min-width:280px"><label>Per-Item Ownership Lookup</label><select id="explorerLookupSel">' + lookupOpts + '</select></div></div>' +
      noSaveNotice +
      '<p class="muted" style="font-size:12px">Pick a user, then use <b>+1</b> / <b>remove</b> on any item row to add or soft-remove it for that user. Regular items write <code>saves/&lt;uid&gt;/owned/&lt;id&gt;</code> (+ <code>updatedAt</code> so an open game tab adopts it live) + a <code>userItems</code> record; custom items write <code>userCustomItems/&lt;uid&gt;/&lt;id&gt;</code> (draft items switch to assigned mode so that user can see them; sale items stay on sale). Every change is logged. Press <b>🔍 Who owns?</b> (or pick an item above) to see every user holding that item with inline count editing.</p></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl" id="explorerTable"><thead><tr><th>Kind</th><th>Item</th><th>Group</th><th>Power</th><th class="num">Cost</th><th>Status</th><th class="num">Owned by user</th><th>Action</th></tr></thead><tbody>' + (body || '<tr><td colspan="8" class="muted">No items match.</td></tr>') + '</tbody></table></div>' + explorerLookupHtml();
  }
  async function explorerAdjust(uid, itemId, kind, add) {
    if (!uid) { toast('Pick a user first', 'err'); return; }
    var sv = saveOf(uid);
    if (!add && !sv) { toast('That user has no save yet', 'err'); return; }
    var tnow = now(); var ups = {}; var l;
    if (kind === 'regular') {
      if (!sv) {
        // brand-new user (never synced): create a valid default save AND add the item atomically
        var base = M.defaultState();
        base.settings.i18n = userLangOf(uid);
        base.owned[itemId] = 1;
        base.updatedAt = tnow; base.lastSavedAt = tnow; base.lastActiveAt = tnow;
        ups['saves/' + uid] = base;
        ups['userItems/' + uid + '/' + itemId] = { itemId: itemId, kind: 'regular', count: 1, updatedAt: tnow, updatedBy: A.user.uid, deleted: false };
        l = logRec('useritem.add', 'saves/' + uid + '/owned/' + itemId, null, { itemId: itemId, kind: kind, add: true, createdSave: true }, 'created default save', uid);
      } else {
        var cur = Number((sv.owned || {})[itemId] || 0); var nextCount = add ? cur + 1 : Math.max(0, cur - 1);
        ups['saves/' + uid + '/owned/' + itemId] = nextCount;
        ups['saves/' + uid + '/updatedAt'] = tnow; // newer than a live game tab's state → it adopts the change
        ups['userItems/' + uid + '/' + itemId] = { itemId: itemId, kind: 'regular', count: nextCount, updatedAt: tnow, updatedBy: A.user.uid, deleted: !add && nextCount === 0 };
        l = logRec(add ? 'useritem.add' : 'useritem.remove', 'saves/' + uid + '/owned/' + itemId, cur, nextCount, '', uid);
      }
    } else {
      var rec = ((A.data.userCustomItems || {})[uid] || {})[itemId];
      var cdef = (A.data.customItems || {})[itemId];
      if (add) {
        var nextGrant = (rec && rec.deleted !== true ? (rec.count || 1) : 0) + 1;
        ups['userCustomItems/' + uid + '/' + itemId] = { itemId: itemId, count: nextGrant, grantedBy: A.user.uid, grantedAt: tnow, source: 'assign', deleted: false };
        if (cdef && cdef.mode === 'draft') {
          var itemNext = Object.assign({}, cdef, { mode: 'assigned', updatedAt: tnow }); delete itemNext._id;
          ups['customItems/' + itemId] = itemNext;
          ups['customItemIndex/' + itemId] = { mode: 'assigned', at: tnow, deleted: false };
        } else if (cdef && (cdef.mode === 'sale' || cdef.mode === 'assigned')) {
          // keep sale items on sale; bump index.at so live game tabs re-read the definition
          ups['customItemIndex/' + itemId] = { mode: cdef.mode, at: tnow, deleted: false };
        }
        ups['userItems/' + uid + '/' + itemId] = { itemId: itemId, kind: 'custom', count: nextGrant, updatedAt: tnow, updatedBy: A.user.uid, deleted: false };
        l = logRec('useritem.add', 'userCustomItems/' + uid + '/' + itemId, (rec && rec.count) || 0, nextGrant, '', uid);
      } else if (rec && rec.deleted !== true) {
        ups['userCustomItems/' + uid + '/' + itemId] = Object.assign({}, rec, { deleted: true, deletedAt: tnow });
        ups['userItems/' + uid + '/' + itemId] = { itemId: itemId, kind: 'custom', count: 0, updatedAt: tnow, updatedBy: A.user.uid, deleted: true };
        l = logRec('useritem.remove', 'userCustomItems/' + uid + '/' + itemId, rec.count || 1, 0, '', uid);
      } else {
        var cc = Number((sv && sv.customOwned && sv.customOwned[itemId]) || 0);
        if (!cc) { toast('Nothing to remove for ' + unameOf(uid) + ' (not assigned, owns 0)', 'err'); return; }
        ups['saves/' + uid + '/customOwned/' + itemId] = Math.max(0, cc - 1);
        ups['saves/' + uid + '/updatedAt'] = tnow;
        ups['userItems/' + uid + '/' + itemId] = { itemId: itemId, kind: 'custom', count: 0, updatedAt: tnow, updatedBy: A.user.uid, deleted: true };
        l = logRec('useritem.remove', 'saves/' + uid + '/customOwned/' + itemId, cc, Math.max(0, cc - 1), '', uid);
      }
    }
    ups['adminLogs/' + l.key] = l.rec;
    try { await S.update(ups); toast((add ? 'Added ' : 'Removed ') + itemId + (add ? ' → ' : ' ← ') + unameOf(uid), 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }

  /* ══════════════════════════════════════════════════════════════════════
     CUSTOM ITEM OPS v2 — restore soft-deleted item / unassign / ownership lookup / counts
     ══════════════════════════════════════════════════════════════════════ */
  function activeAssignees(itemId) {
    var out = [];
    Object.keys(A.data.userCustomItems || {}).forEach(function (uid) {
      var rec = (A.data.userCustomItems[uid] || {})[itemId];
      if (rec && rec.deleted !== true) out.push({ uid: uid, count: rec.count || 0, rec: rec });
    });
    return out;
  }
  function ciDeletedArr() { return Object.keys(A.data.customItems || {}).map(function (k) { return Object.assign({}, A.data.customItems[k] || {}, { _id: k }); }).filter(function (c) { return c && c.deleted === true; }); }

  /** Restore a soft-deleted custom item: deleted:true → false, re-add the customItemIndex entry when
      mode is sale/assigned (bump at), bump updatedAt, log customItem.restore. */
  async function restoreCi(id) {
    var c = (A.data.customItems || {})[id]; if (!c || c.deleted !== true) { toast('That item is not soft-deleted', 'warn'); return false; }
    var tnow = now();
    var next = Object.assign({}, cleanRec(c), { deleted: false, updatedAt: tnow });
    delete next.deletedAt; delete next.deletedBy;
    var ups = {}; ups['customItems/' + id] = next;
    if (next.mode === 'sale' || next.mode === 'assigned') ups['customItemIndex/' + id] = { mode: next.mode, at: tnow, deleted: false };
    var l = logRec('customItem.restore', 'customItems/' + id, { name: c.name, mode: c.mode, deleted: true, deletedAt: c.deletedAt || null }, { deleted: false, mode: next.mode, updatedAt: tnow }, '', '');
    ups['adminLogs/' + l.key] = l.rec;
    try { await S.update(ups); toast('♻️ Restored "' + c.name + '" [' + next.mode + ']', 'ok', 3200); return true; }
    catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); return false; }
  }

  /** Soft-revoke one user's assigned custom item (Unassign). Purchased customOwned counts are untouched. */
  async function unassignCustomItem(itemId, uid) {
    var rec = ((A.data.userCustomItems || {})[uid] || {})[itemId];
    if (!rec || rec.deleted === true) { toast('No active assignment for that user', 'warn'); return false; }
    var tnow = now();
    var next = Object.assign({}, cleanRec(rec), { deleted: true, revokedAt: tnow, revokedBy: A.user.uid });
    var ups = {};
    ups['userCustomItems/' + uid + '/' + itemId] = next;
    if (saveOf(uid)) ups['saves/' + uid + '/updatedAt'] = tnow;   // live game tab adopts → drops the assigned item
    var idx = (A.data.customItemIndex || {})[itemId];
    if (idx) ups['customItemIndex/' + itemId] = Object.assign({}, cleanRec(idx), { at: tnow }); // live tabs re-read defs
    var l = logRec('customItem.unassign', 'userCustomItems/' + uid + '/' + itemId, { assigned: true, count: rec.count, grantedAt: rec.grantedAt || null }, { deleted: true, revokedAt: tnow, revokedBy: A.user.uid }, '', uid);
    ups['adminLogs/' + l.key] = l.rec;
    try {
      await S.update(ups);
      toast('↩️ Unassigned ' + unameOf(uid) + ' ← ' + itemId, 'ok');
      return true;
    } catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); return false; }
  }

  /** Set an integer count for a user's owned regular item / purchased customOwned item (0 allowed).
      Creates a default save when the user has none; bumps updatedAt + userItems + adminLogs. */
  async function setOwnedCount(uid, itemId, kind, raw) {
    var rawS = String(raw === undefined || raw === null ? '' : raw).trim();
    var v = Math.floor(Number(rawS));
    if (rawS === '' || !isFinite(v) || v < 0) { toast('Enter a non-negative integer', 'err'); return false; }
    var hi = kind === 'custom' ? 1e6 : 1e9;
    if (v > hi) v = hi;
    var sv = saveOf(uid); var tnow = now(); var ups = {};
    var field = kind === 'custom' ? 'customOwned' : 'owned';
    var before = sv ? Number((sv[field] || {})[itemId] || 0) : 0;
    var created = false;
    if (!sv) {
      var base = M.defaultState(); base.settings.i18n = userLangOf(uid);
      if (kind === 'custom') base.customOwned[itemId] = v; else base.owned[itemId] = v;
      base.updatedAt = tnow; base.lastSavedAt = tnow; base.lastActiveAt = tnow;
      ups['saves/' + uid] = base; created = true;
    } else {
      ups['saves/' + uid + '/' + field + '/' + itemId] = v;
      ups['saves/' + uid + '/updatedAt'] = tnow;
    }
    if (kind === 'regular') ups['userItems/' + uid + '/' + itemId] = { itemId: itemId, kind: 'regular', count: v, updatedAt: tnow, updatedBy: A.user.uid, deleted: false };
    var l = logRec('useritem.setcount', 'saves/' + uid + '/' + field + '/' + itemId, { itemId: itemId, count: before, createdSave: created || undefined }, { itemId: itemId, count: v }, '', uid);
    ups['adminLogs/' + l.key] = l.rec;
    try { await S.update(ups); toast('🔢 ' + itemId + ' for ' + unameOf(uid) + ': ' + before + ' → ' + v, 'ok', 2800); return true; }
    catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); return false; }
  }

  /** Set a user's assigned count for a custom item (userCustomItems/{uid}/{itemId}/count). 0 = soft-remove. */
  async function setAssignedCount(uid, itemId, raw) {
    var rawS = String(raw === undefined || raw === null ? '' : raw).trim();
    var v = Math.floor(Number(rawS));
    if (rawS === '' || !isFinite(v) || v < 0) { toast('Enter a non-negative integer', 'err'); return false; }
    if (v > 1e6) v = 1e6;
    var rec = ((A.data.userCustomItems || {})[uid] || {})[itemId];
    if (v === 0) {
      if (!rec || rec.deleted === true) { toast('Already no active assignment', 'warn'); return false; }
      return await unassignCustomItem(itemId, uid);
    }
    var tnow = now(); var ups = {};
    var before = (rec && rec.deleted !== true) ? (rec.count || 0) : 0;
    var next;
    if (rec) {
      next = Object.assign({}, cleanRec(rec), { count: v, deleted: false });
      delete next.revokedAt; delete next.revokedBy; delete next.deletedAt;
    } else {
      next = { itemId: itemId, count: v, grantedBy: A.user.uid, grantedAt: tnow, source: 'assign', deleted: false };
    }
    ups['userCustomItems/' + uid + '/' + itemId] = next;
    if (saveOf(uid)) ups['saves/' + uid + '/updatedAt'] = tnow;
    var idx = (A.data.customItemIndex || {})[itemId];
    if (idx) ups['customItemIndex/' + itemId] = Object.assign({}, cleanRec(idx), { at: tnow });
    var cdef = (A.data.customItems || {})[itemId];
    if (cdef && cdef.mode === 'draft') { // a draft item must become assigned before the grantee can read it
      ups['customItems/' + itemId] = Object.assign({}, cleanRec(cdef), { mode: 'assigned', updatedAt: tnow });
      if (!idx) ups['customItemIndex/' + itemId] = { mode: 'assigned', at: tnow, deleted: false };
    }
    var l = logRec('useritem.setassigned', 'userCustomItems/' + uid + '/' + itemId, { count: before }, { count: v, deleted: false }, '', uid);
    ups['adminLogs/' + l.key] = l.rec;
    try { await S.update(ups); toast('🔢 Assigned count ' + itemId + ' for ' + unameOf(uid) + ': ' + before + ' → ' + v, 'ok', 2800); return true; }
    catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); return false; }
  }

  async function bumpLookupOwned(uid, delta) {
    var kind = A.explorerLookupKind || 'regular'; var id = A.explorerLookupId; if (!id) return false;
    var sv = saveOf(uid) || {};
    var field = kind === 'custom' ? 'customOwned' : 'owned';
    var cur = Number((sv[field] || {})[id] || 0);
    return await setOwnedCount(uid, id, kind, Math.max(0, cur + delta));
  }

  /** Per-Item Ownership Lookup table (All Items Explorer → “Who owns?”). */
  function explorerLookupHtml() {
    var kind = A.explorerLookupKind || 'regular', id = A.explorerLookupId;
    if (!id) return '';
    var def = kind === 'custom' ? (A.data.customItems || {})[id] : window.CATALOG_MAP[id];
    var icon = def ? (def.emoji || def.icon || '✨') : '❔';
    var name = def ? (def.name || def.en || id) : id;
    var line = usersArr().map(function (u) {
      var sv = saveOf(u.uid) || {};
      var owned = kind === 'custom' ? Number((sv.customOwned || {})[id] || 0) : Number((sv.owned || {})[id] || 0);
      var arec = kind === 'custom' ? ((A.data.userCustomItems || {})[u.uid] || {})[id] : null;
      var assigned = (arec && arec.deleted !== true) ? (arec.count || 0) : 0;
      return { uid: u.uid, name: u.displayName || '', email: u.email || '', owned: owned, assigned: assigned, total: owned + assigned };
    });
    var owners = line.filter(function (x) { return x.total > 0; });
    var totalOwned = line.reduce(function (a, x) { return a + x.owned; }, 0);
    var totalAssigned = line.reduce(function (a, x) { return a + x.assigned; }, 0);
    var visible = line.filter(function (x) { return A.explorerShowZero || x.total > 0; });
    visible.sort(function (a, b) { return (b.total - a.total) || String(a.name || a.email).localeCompare(String(b.name || b.email)); });
    var rows = visible.map(function (x) {
      var assignedCell = kind === 'custom'
        ? '<input type="number" id="xl-assigned-' + esc(x.uid) + '" min="0" step="1" value="' + x.assigned + '" style="width:78px"> <button class="btn small btn-primary" data-xl-set-assigned="' + esc(x.uid) + '">Set</button>'
        : '<span class="muted">—</span>';
      return '<tr data-xl-row="' + esc(x.uid) + '"><td><b>' + esc(x.name) + '</b><div class="muted" style="font-size:11px">' + esc(x.email) + '</div><div class="muted" style="font-size:10.5px">' + esc(x.uid) + '</div></td>' +
        '<td class="num"><input type="number" id="xl-owned-' + esc(x.uid) + '" min="0" step="1" value="' + x.owned + '" style="width:78px"> <button class="btn small btn-primary" data-xl-set-owned="' + esc(x.uid) + '" data-xl-kind="' + esc(kind) + '">Set</button></td>' +
        '<td class="num" data-xl-assigned-cell="' + esc(x.uid) + '">' + assignedCell + '</td>' +
        '<td class="num"><b data-xl-total="' + esc(x.uid) + '">' + x.total + '</b></td>' +
        '<td><button class="btn small btn-ok" data-xl-add="' + esc(x.uid) + '">+1</button> <button class="btn small btn-danger" data-xl-sub="' + esc(x.uid) + '">−1</button>' +
        (kind === 'custom' && x.assigned > 0 ? ' <button class="btn small btn-danger" data-xl-unassign="' + esc(x.uid) + '" data-xl-id="' + esc(id) + '">Unassign</button>' : '') + '</td></tr>';
    }).join('');
    return '<div class="card" id="explorerLookupCard" style="margin-top:12px">' +
      '<h3 class="subTitle" style="margin-top:0">🔍 Per-Item Ownership Lookup — ' + esc(icon) + ' ' + esc(name) + ' <span class="pill">' + esc(kind) + '</span> <span class="muted" style="font-size:11.5px">' + esc(id) + '</span> <button class="btn small" id="btnLookupClose">✕ Close</button></h3>' +
      '<p class="muted" id="xLookupSummary" style="font-size:12.5px;margin:0 0 6px">Owners: ' + owners.length + ' users · Total owned: ' + totalOwned + ' · Total assigned: ' + totalAssigned + '</p>' +
      '<label class="chk" style="margin-bottom:6px"><input type="checkbox" id="chkExplorerShowZero"' + (A.explorerShowZero ? ' checked' : '') + '> Show users with 0</label>' +
      '<div class="tableWrap" style="max-height:460px"><table class="tbl" id="explorerLookupTable"><thead><tr><th>User (Name / Email / UID)</th><th class="num">' + (kind === 'custom' ? 'Owned (customOwned)' : 'Owned (owned)') + '</th><th class="num">Assigned (userCustomItems)</th><th class="num">Total</th><th>Quick actions</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="muted">No user owns this item yet — tick “Show users with 0” to list every user.</td></tr>') + '</tbody></table></div></div>';
  }

  /* ══════════════════════════════════════════════════════════════════════
     USER STATUS · SCORE EDIT · REMOTE IMPORT · HEAD CHEF THEME
     ══════════════════════════════════════════════════════════════════════ */
  /** Admin sets any non-admin user's signup status: approved / pending / rejected (anti-lockout: admins stay approved). */
  async function setUserStatus(uid, status) {
    status = ['approved', 'pending', 'rejected'].indexOf(status) >= 0 ? status : 'pending';
    var u = (A.data.users || {})[uid]; if (!u) { toast('User profile not found', 'err'); return false; }
    if (roleOf(uid) === 'admin' && status !== 'approved') { toast('🛡️ Anti-lockout: an admin account cannot be set to ' + status, 'err', 3600); return false; }
    var before = u.status || null;
    if (before === status) { toast('Status is already ' + status, 'warn'); return false; }
    var tnow = now();
    var next = Object.assign({}, u, { status: status, updatedAt: tnow }); delete next.uid;
    if (status === 'approved') { next.approvedAt = tnow; next.approvedBy = A.user.uid; next.selfApproved = false; }
    else { delete next.approvedAt; delete next.approvedBy; delete next.selfApproved; }
    var l = logRec('user.status.set', 'users/' + uid + '/status', { status: before }, { status: status, approvedBy: status === 'approved' ? A.user.uid : null }, '', uid);
    var ups = {}; ups['users/' + uid] = next; ups['adminLogs/' + l.key] = l.rec;
    try {
      await S.update(ups);
      try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.user.status', uid + ' ' + before + ' → ' + status, '', uid); } catch (e0) {}
      toast('👤 ' + unameOf(uid) + ' status: ' + before + ' → ' + status, 'ok', 3000);
      return true;
    } catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); return false; }
  }

  function computeScoreEdit(uid, op, raw) {
    var sv = saveOf(uid); var b = sv ? (Number(sv.score) || 0) : 0; var life = sv ? (Number(sv.lifetimeScore) || 0) : 0;
    var rawS = String(raw === undefined || raw === null ? '' : raw).trim();
    var v = Number(rawS);
    if (rawS === '' || !isFinite(v)) return { error: 'Enter a numeric value', op: op };
    var after = op === 'add' ? b + v : (op === 'sub' ? b - v : (op === 'mult' ? b * v : v));
    if (!isFinite(after)) return { error: 'Result is not a finite number', op: op };
    after = Math.max(0, Math.min(1e300, Math.round(after * 1e6) / 1e6));
    var lifeAfter = Math.max(life, after);
    return { op: op, value: v, before: b, after: after, beforeLife: life, lifeAfter: lifeAfter, exists: !!sv };
  }
  function scoreDiffHtml(uid, op, raw) {
    var r = computeScoreEdit(uid, op, raw);
    if (r.error) return '<span class="muted">' + esc(r.error) + '</span>';
    return '<div class="diffBox"><div class="diffBefore"><b>BEFORE</b>' +
      '<div><span class="jsonKey">saves/' + esc(uid) + '/score</span>: ' + esc(JSON.stringify(r.before)) + ' (' + esc(f(r.before)) + ')</div>' +
      '<div><span class="jsonKey">saves/' + esc(uid) + '/lifetimeScore</span>: ' + esc(JSON.stringify(r.beforeLife)) + '</div></div>' +
      '<div class="diffAfter"><b>AFTER</b>' +
      '<div class="diffChanged"><span class="jsonKey">saves/' + esc(uid) + '/score</span>: ' + esc(JSON.stringify(r.after)) + ' (' + esc(f(r.after)) + ')</div>' +
      '<div' + (r.lifeAfter !== r.beforeLife ? ' class="diffChanged"' : '') + '><span class="jsonKey">saves/' + esc(uid) + '/lifetimeScore</span>: ' + esc(JSON.stringify(r.lifeAfter)) + (r.lifeAfter > r.beforeLife ? ' (auto-raised)' : '') + '</div></div></div>' +
      '<div class="muted" style="font-size:11.5px;margin-top:4px">op: <b>' + esc(r.op) + '</b> value: <b>' + esc(r.value) + '</b>' + (r.exists ? '' : ' · <b>no save yet → a default save will be created</b>') + '</div>';
  }
  async function applyScoreEdit(uid, r) {
    var tnow = now(); var sv = saveOf(uid); var ups = {}; var created = false;
    if (!sv) {
      var base = M.defaultState(); base.settings.i18n = userLangOf(uid);
      base.score = r.after; base.lifetimeScore = r.lifeAfter; base.pbScore = Math.max(base.pbScore || 0, r.lifeAfter);
      base.updatedAt = tnow; base.lastSavedAt = tnow; base.lastActiveAt = tnow;
      ups['saves/' + uid] = base; created = true;
    } else {
      ups['saves/' + uid + '/score'] = r.after;
      if (r.lifeAfter !== r.beforeLife) ups['saves/' + uid + '/lifetimeScore'] = r.lifeAfter;
      ups['saves/' + uid + '/updatedAt'] = tnow;
    }
    var okDone = false;
    await withReauth('Edit score for ' + unameOf(uid) + ' (' + r.before + ' → ' + r.after + ')', async function () {
      var l = logRec('user.score.edit', 'saves/' + uid + '/score', { score: r.before, lifetimeScore: r.beforeLife, createdSave: created || undefined }, { score: r.after, lifetimeScore: r.lifeAfter, op: r.op, value: r.value }, '', uid);
      ups['adminLogs/' + l.key] = l.rec;
      try {
        await S.update(ups);
        try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.user.score', uid + ' ' + r.before + ' → ' + r.after, '', uid); } catch (e0) {}
        toast('💰 Score for ' + unameOf(uid) + ': ' + r.before + ' → ' + r.after, 'ok', 3200);
        okDone = true;
      } catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); }
    });
    return okDone;
  }
  function openScoreEdit(uid) {
    var u = (A.data.users || {})[uid] || {}; var sv = saveOf(uid);
    var html = '<p class="muted" style="font-size:12.5px">User: <b>' + esc(u.displayName || uid) + '</b> · ' + esc(u.email || '') + ' · <code>' + esc(uid) + '</code>' + (sv ? '' : ' — <b>no save yet</b> (a default save will be created)') + '</p>' +
      '<div class="kv" id="scoreCurBox">Current: score <b>' + (sv ? (Number(sv.score) || 0) : 0) + '</b> · lifetimeScore <b>' + (sv ? (Number(sv.lifetimeScore) || 0) : 0) + '</b></div>' +
      '<div class="inline" style="margin-top:8px"><div class="field"><label>Operation</label><select id="scoreOp"><option value="set">Set (=)</option><option value="add">Add (+)</option><option value="sub">Subtract (−)</option><option value="mult">Multiply (×)</option></select></div>' +
      '<div class="field" style="min-width:220px"><label>Value</label><input type="number" id="scoreVal" step="any" placeholder="e.g. 100000"></div></div>' +
      '<div id="scoreDiff" class="muted" style="font-size:12px;margin-top:8px">Enter a value to preview Before → After.</div>' +
      '<p class="muted" style="font-size:12px">Writes <code>saves/{uid}/score</code> + <code>updatedAt</code> (and raises <code>lifetimeScore</code> when the new score exceeds it). Logged to <code>adminLogs</code> (<code>user.score.edit</code>). Admin password re-auth required.</p>' +
      '<div class="rowBtns"><button class="btn btn-gold" id="scoreApplyBtn">💾 Apply score change (re-auth)</button> <button class="btn" id="scoreCancelBtn">Cancel</button></div>';
    openAdminModal('✏️ Edit Score — ' + unameOf(uid), html, 'scoreedit');
    $('scoreCancelBtn').onclick = function () { closeAdminModal(); };
    var redraw = function () { var box = $('scoreDiff'); if (box) box.innerHTML = scoreDiffHtml(uid, $('scoreOp').value, $('scoreVal').value); };
    $('scoreVal').addEventListener('input', redraw); $('scoreOp').addEventListener('change', redraw);
    $('scoreApplyBtn').onclick = async function () {
      var r = computeScoreEdit(uid, $('scoreOp').value, $('scoreVal').value);
      if (r.error) { toast(r.error, 'err'); return; }
      var ok = await applyScoreEdit(uid, r);
      if (ok) { closeAdminModal(); A.dropDirtyOnce = true; A.allowFocusedRender = true; queueRender(); }
    };
  }

  /* ── Remote import data (remote data import) — CLICKER1 code or raw JSON → any target user ── */
  function rimSummary(s) {
    return { score: s.score || 0, lifetimeScore: s.lifetimeScore || 0, stardust: s.stardust || 0, owned: Object.keys(s.owned || {}).length,
      customOwned: Object.keys(s.customOwned || {}).length, epics: Object.keys(s.epics || {}).length, prestiges: s.prestiges || 0 };
  }
  function rimParse(text) { return M.importSave(String(text === undefined || text === null ? '' : text)); }
  function rimDiffHtml(uid, text) {
    var raw = String(text || '').trim();
    if (!raw) return '<span class="muted">Paste a CLICKER1 export code or raw save JSON and press Preview.</span>';
    var r = rimParse(raw);
    if (!r.ok) return '<div class="msg">✗ ' + esc(r.error) + '</div>';
    var sv = saveOf(uid); var b = sv ? rimSummary(sv) : { score: 0, lifetimeScore: 0, stardust: 0, owned: 0, customOwned: 0, epics: 0, prestiges: 0 };
    var a = rimSummary(r.state);
    var keys = ['score', 'lifetimeScore', 'stardust', 'owned', 'customOwned', 'epics', 'prestiges'];
    return '<div class="diffBox"><div class="diffBefore"><b>BEFORE</b>' + (sv ? keys.map(function (k) { return '<div><span class="jsonKey">saves/' + esc(uid) + '/' + k + '</span>: ' + esc(JSON.stringify(b[k])) + '</div>'; }).join('') : '<div><span class="jsonKey">saves/' + esc(uid) + '</span>: (no save yet)</div>') + '</div>' +
      '<div class="diffAfter"><b>AFTER</b>' + keys.map(function (k) { return '<div class="' + (sv && b[k] === a[k] ? '' : 'diffChanged') + '"><span class="jsonKey">saves/' + esc(uid) + '/' + k + '</span>: ' + esc(JSON.stringify(a[k])) + '</div>'; }).join('') + '</div></div>' +
      '<div class="muted" style="font-size:11.5px;margin-top:4px">Valid ' + (/"fmt"\s*:\s*"CLICKER1"/.test(raw) ? 'CLICKER1 code (checksum OK)' : 'raw JSON save') + ' · normalized via ClickerMath.normalizeState()' + (r.warnings && r.warnings.length ? ' · <b>' + esc(r.warnings.join('; ')) + '</b>' : '') + '</div>';
  }
  async function remoteImportApply(uid, textId) {
    var raw = String(($(textId) && $(textId).value) || '');
    var r = rimParse(raw);
    if (!r.ok) { toast('Import failed: ' + r.error, 'err', 3600); return false; }
    var imp = M.normalizeState(r.state);
    var sv = saveOf(uid); var tnow = now();
    imp.updatedAt = tnow; imp.lastSavedAt = tnow; imp.lastActiveAt = tnow;
    if (sv) { imp.device = sv.device || imp.device; imp.ip = sv.ip || imp.ip; }
    imp.settings.i18n = userLangOf(uid);
    var okDone = false;
    await withReauth('Remote import data into ' + unameOf(uid), async function () {
      var ups = {};
      var snapId = 'snap-' + tnow.toString(36) + '-' + Math.random().toString(36).slice(2, 5);
      if (sv) ups['saveSnapshots/' + uid + '/' + snapId] = { id: snapId, reason: 'remote-import-before', createdAt: tnow, createdBy: A.user.uid, data: JSON.stringify(sv).slice(0, 60000), deleted: false };
      ups['saves/' + uid] = imp;
      var before = sv ? rimSummary(sv) : null; var after = rimSummary(imp);
      var l = logRec('user.import', 'saves/' + uid, before, Object.assign({}, after, { snapshot: sv ? snapId : null, source: /"fmt"\s*:\s*"CLICKER1"/.test(raw) ? 'clicker1' : 'raw-json' }), 'remote import', uid);
      ups['adminLogs/' + l.key] = l.rec;
      try {
        await S.update(ups);
        try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.user.import', uid + ' ← ' + (l.rec.after || '').slice(0, 120), '', uid); } catch (e0) {}
        toast('📥 Imported data into ' + unameOf(uid) + (sv ? ' (previous save archived)' : ' (new save created)'), 'ok', 3200);
        okDone = true;
      } catch (e) { toast('Import failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); }
    });
    return okDone;
  }
  function openRemoteImportModal(uid) {
    var u = (A.data.users || {})[uid] || {};
    var html = '<p class="muted" style="font-size:12.5px">Target: <b>' + esc(u.displayName || uid) + '</b> · ' + esc(u.email || '') + ' · <code>' + esc(uid) + '</code>' + (saveOf(uid) ? '' : ' — <b>no save yet</b> (a new save will be created)') + '</p>' +
      '<div class="field"><label>Paste a CLICKER1 export code (JSON with "fmt":"CLICKER1") or a raw save JSON object</label>' +
      '<textarea id="rimText" rows="6" placeholder=\'{"fmt":"CLICKER1","at":...,"checksum":"...","data":"..."}  or  {"score":123,"lifetimeScore":123,"owned":{...}}\' style="font-size:11px"></textarea></div>' +
      '<div class="rowBtns"><button class="btn small btn-primary" id="rimPreview">🔍 Preview Before → After</button></div>' +
      '<div id="rimDiff" class="muted" style="font-size:12px;margin-top:6px">Paste a backup and press Preview.</div>' +
      '<p class="muted" style="font-size:12px">The current save is archived to <code>saveSnapshots/' + esc(uid) + '</code> first (soft backup). The normalized save is written to <code>saves/' + esc(uid) + '</code> with a bumped <code>updatedAt</code> so the live game adopts it, and a <code>user.import</code> entry is appended to <code>adminLogs</code>. Admin password re-auth required.</p>' +
      '<div class="rowBtns"><button class="btn btn-gold" id="rimApply">📥 Import data (re-auth)</button> <button class="btn" id="rimCancel">Cancel</button></div>';
    openAdminModal('📥 Remote Import Data — ' + unameOf(uid), html, 'remoteimport');
    $('rimCancel').onclick = function () { closeAdminModal(); };
    $('rimPreview').onclick = function () { var box = $('rimDiff'); if (box) box.innerHTML = rimDiffHtml(uid, $('rimText').value); };
    $('rimApply').onclick = async function () { var ok = await remoteImportApply(uid, 'rimText'); if (ok) { closeAdminModal(); A.dropDirtyOnce = true; A.allowFocusedRender = true; queueRender(); } };
  }

  /* ── Head Chef theme (admin-gold) grant / revoke for one user ── */
  async function headChefTheme(grant) {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) { toast('This user has no save yet', 'err'); return; }
    var owned = (sv.themes && sv.themes.owned) || {};
    var before = owned['admin-gold'] === true;
    if (before === grant) { toast('Head Chef theme is already ' + (grant ? 'granted' : 'not granted'), 'warn'); return; }
    var tnow = now(); var ups = {};
    ups['saves/' + uid + '/themes/owned/admin-gold'] = grant;
    if (!grant && sv.themes && sv.themes.equipped === 'admin-gold') ups['saves/' + uid + '/themes/equipped'] = 'default';
    ups['saves/' + uid + '/updatedAt'] = tnow;
    var l = logRec(grant ? 'user.theme.headchef.grant' : 'user.theme.headchef.revoke', 'saves/' + uid + '/themes/owned/admin-gold', { owned: before }, { owned: grant }, '', uid);
    ups['adminLogs/' + l.key] = l.rec;
    try {
      await S.update(ups);
      try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.user.theme', uid + ' head-chef ' + (grant ? 'grant' : 'revoke'), '', uid); } catch (e0) {}
      toast(grant ? '👑 Head Chef theme granted to ' + unameOf(uid) : '👑 Head Chef theme revoked from ' + unameOf(uid), 'ok', 3000);
    } catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); }
  }

  /* ══════════════════════════════════════════════════════════════════════
     4) USERS — Excel-style table, approvals, raw value editor, directives
     ══════════════════════════════════════════════════════════════════════ */
  function accountsRows() {
    var users = usersArr(); var saves = A.data.saves || {};
    var rows = users.map(function (u) {
      var s = saves[u.uid] || {};
      return { uid: u.uid, email: u.email || '', name: u.displayName || '', role: roleOf(u.uid), status: u.status || '', lang: userLangOf(u.uid), score: s.score || 0, lifetime: s.lifetimeScore || 0,
        auto: s.autoCPSBase || 0, manual: s.manualCPSBase || 0, stardust: s.stardust || 0, prestiges: s.prestiges || 0, playtime: s.playtimeSeconds || 0,
        active: s.lastActiveAt || 0, flags: (s.meta && s.meta.flags) || '', mod: (A.data.userModeration || {})[u.uid] || null, created: u.createdAt || 0 };
    });
    if (A.search) { var q = A.search.toLowerCase(); rows = rows.filter(function (r) { return (r.email + ' ' + r.name + ' ' + r.uid + ' ' + r.role + ' ' + r.status + ' ' + r.lang).toLowerCase().indexOf(q) >= 0; }); }
    rows.sort(function (a, b) { var k = A.sortKey; var va = a[k], vb = b[k]; if (typeof va === 'string') return va.localeCompare(vb) * A.sortDir; return ((va || 0) - (vb || 0)) * A.sortDir; });
    return rows;
  }
  function renderAccounts() {
    var rows = accountsRows();
    var th = function (k, label) { return '<th data-sort="' + k + '" style="cursor:pointer">' + label + (A.sortKey === k ? (A.sortDir > 0 ? ' ▲' : ' ▼') : '') + '</th>'; };
    var body = rows.map(function (r) {
      var st = r.mod ? (r.mod.banned ? '<span class="pill danger">banned</span>' : (r.mod.timeoutUntil > now() ? '<span class="pill warn">timeout</span>' : (r.mod.shadowBan ? '<span class="pill warn">shadow</span>' : ''))) : '';
      return '<tr data-uid="' + esc(r.uid) + '" class="' + (A.selectedUid === r.uid ? 'selected' : '') + '"><td>' + esc(r.email) + '<div class="muted" style="font-size:11px">' + esc(r.uid) + '</div></td><td>' + esc(r.name) + '</td><td><span class="pill ' + (r.role === 'admin' ? 'info' : '') + '">' + esc(r.role) + '</span></td>' +
        '<td><span class="pill ' + (r.status === 'approved' ? 'ok' : (r.status === 'pending' ? 'warn' : 'danger')) + '">' + esc(r.status) + '</span> ' + st + '</td>' +
        '<td><span class="pill ' + (r.lang === 'ko' ? 'info' : '') + '" data-user-lang-pill="' + esc(r.uid) + '">' + esc(r.lang) + '</span> <select data-user-lang="' + esc(r.uid) + '" title="Change user language (Before → After diff + adminLogs)" style="width:74px;padding:3px 4px;font-size:11px"><option value="en"' + (r.lang === 'en' ? ' selected' : '') + '>en</option><option value="ko"' + (r.lang === 'ko' ? ' selected' : '') + '>ko</option></select></td>' +
        '<td class="num">' + f(r.score) + ' <button class="btn small btn-gold" data-edit-score="' + esc(r.uid) + '" title="Edit this user score (Set / Add / Subtract / Multiply) — admin only">✏️ Edit Score</button></td><td class="num">' + f(r.lifetime) + '</td><td class="num">' + f(r.auto) + '</td><td class="num">' + f(r.manual) + '</td><td class="num">' + f(r.stardust) + '</td><td class="num">' + r.prestiges + '</td><td>' + ago(r.active) + '</td><td>' + esc(r.flags) + '</td>' +
        '<td><button class="btn small" data-remote-import="' + esc(r.uid) + '" title="Remote import a CLICKER1 code or raw JSON save into this user">📥 Import</button></td></tr>';
    }).join('');
    return '<h2 class="secTitle">📋 All Accounts <span class="muted" style="font-size:13px;font-weight:400">— ' + rows.length + ' accounts · click a row to select (Raw Value Editor / Explorer / Directives)</span></h2>' +
      '<div class="card"><div class="inline"><div class="field" style="min-width:240px"><label>Search</label><input type="text" id="accountsSearch" value="' + esc(A.search) + '" placeholder="email / name / uid / role / status / lang"></div>' +
      '<button class="btn" id="btnAccountsCsv">⬇ Export CSV (UTF-8 BOM, formula-safe)</button>' +
      '<button class="btn" id="btnOpenRawFor">✏️ Open Raw Value Editor' + (A.selectedUid ? ' for ' + esc(unameOf(A.selectedUid)) : '') + '</button>' +
      '<span class="muted">Selected: <b>' + esc(A.selectedUid || '—') + '</b></span></div></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl" id="accountsTable"><thead><tr>' + th('email', 'Email / UID') + th('name', 'Name') + th('role', 'Role') + th('status', 'Status') + th('lang', '🌐 Lang') + th('score', 'Score') + th('lifetime', 'Lifetime') + th('auto', 'Auto CPS') + th('manual', 'Manual CPS') + th('stardust', 'Stardust') + th('prestiges', 'Prestige') + th('active', 'Last active') + '<th>Flags</th><th>Actions</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  function csvCell(v) { var s = String(v === undefined || v === null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
  function downloadCsv(name, header, rows) {
    var csv = '\ufeff' + [header.map(csvCell).join(',')].concat(rows.map(function (r) { return r.map(csvCell).join(','); })).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    return csv;
  }
  function exportAccountsCsv() {
    var rows = accountsRows();
    var header = ['uid', 'email', 'name', 'role', 'status', 'lang', 'score', 'lifetime', 'autoCPS', 'manualCPS', 'stardust', 'prestiges', 'playtimeSec', 'lastActive', 'flags'];
    var csv = downloadCsv('clicker-accounts.csv', header, rows.map(function (r) { return [r.uid, r.email, r.name, r.role, r.status, r.lang, r.score, r.lifetime, r.auto, r.manual, r.stardust, r.prestiges, r.playtime, r.active ? new Date(r.active).toISOString() : '', r.flags]; }));
    logAdmin('users.csv', 'users', null, { count: rows.length });
    return csv;
  }

  /* ── User language (ko / en) — Before → After diff + append-only adminLogs ── */
  function langBeforeAfterHtml(uid, nextLang) {
    var u = (A.data.users || {})[uid] || {}; var sv = saveOf(uid);
    var curUser = (u.lang === 'ko' || u.lang === 'en') ? u.lang : null;
    var curSave = (sv && sv.settings && sv.settings.i18n) || null;
    return '<div class="diffBox"><div class="diffBefore"><b>BEFORE</b>' +
      '<div><span class="jsonKey">users/' + esc(uid) + '/lang</span>: ' + esc(JSON.stringify(curUser)) + '</div>' +
      (sv ? '<div><span class="jsonKey">saves/' + esc(uid) + '/settings/i18n</span>: ' + esc(JSON.stringify(curSave)) + '</div>' : '') +
      '</div><div class="diffAfter"><b>AFTER</b>' +
      '<div class="diffChanged"><span class="jsonKey">users/' + esc(uid) + '/lang</span>: ' + esc(JSON.stringify(nextLang)) + '</div>' +
      (sv ? '<div class="diffChanged"><span class="jsonKey">saves/' + esc(uid) + '/settings/i18n</span>: ' + esc(JSON.stringify(nextLang)) + '</div>' : '') +
      '</div></div>';
  }
  function openLangModal(uid, nextLang) {
    nextLang = nextLang === 'ko' ? 'ko' : 'en';
    var cur = userLangOf(uid);
    var html = langBeforeAfterHtml(uid, nextLang) +
      '<p class="muted" style="font-size:12px">User: <b>' + esc(unameOf(uid)) + '</b> · current language: <b>' + esc(langLabel(cur)) + '</b> → <b>' + esc(langLabel(nextLang)) + '</b><br>' +
      'Writes <code>users/{uid}/lang</code>' + (saveOf(uid) ? ' and <code>saves/{uid}/settings/i18n</code>' : '') + ' atomically and logs <code>user.lang.set</code> to append-only <code>adminLogs</code>. The live game switches immediately (users/{uid}/lang listener).</p>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="langApplyBtn">🌐 Save language → ' + esc(nextLang) + '</button> <button class="btn" id="langCancelBtn">Cancel</button></div>';
    openAdminModal('🌐 Change user language — ' + unameOf(uid), html, 'lang');
    $('langApplyBtn').onclick = async function () { var ok = await changeUserLang(uid, nextLang); if (ok) { closeAdminModal(); A.dropDirtyOnce = true; forceRender(); } };
    $('langCancelBtn').onclick = function () { closeAdminModal(); A.dropDirtyOnce = true; forceRender(); };
  }
  async function changeUserLang(uid, nextLang) {
    nextLang = nextLang === 'ko' ? 'ko' : 'en';
    var u = (A.data.users || {})[uid] || null;
    var sv = saveOf(uid);
    var beforeUser = (u && (u.lang === 'ko' || u.lang === 'en')) ? u.lang : null;
    var beforeSave = (sv && sv.settings && sv.settings.i18n) || null;
    var ups = {};
    if (u) ups['users/' + uid + '/lang'] = nextLang;
    if (sv) ups['saves/' + uid + '/settings/i18n'] = nextLang;
    if (!Object.keys(ups).length) { toast('User has no profile or save yet', 'err'); return false; }
    var l = logRec('user.lang.set', u ? ('users/' + uid + '/lang') : ('saves/' + uid + '/settings/i18n'), { userLang: beforeUser, saveI18n: beforeSave }, { userLang: nextLang, saveI18n: nextLang }, '', uid);
    ups['adminLogs/' + l.key] = l.rec;
    try {
      await S.update(ups);
      try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.user.lang', uid + ' → ' + nextLang, '', uid); } catch (e0) {}
      toast('🌐 Language for ' + unameOf(uid) + ' set to ' + nextLang, 'ok');
      return true;
    } catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); return false; }
  }

  function renderApprovals() {
    var filter = A.approvalFilter || 'all';
    var all = usersArr().filter(function (u) { return roleOf(u.uid) !== 'admin'; });
    var counts = { all: all.length, pending: all.filter(function (u) { return (u.status || 'pending') === 'pending'; }).length, approved: all.filter(function (u) { return u.status === 'approved'; }).length, rejected: all.filter(function (u) { return u.status === 'rejected'; }).length };
    var list = filter === 'all' ? all : all.filter(function (u) { return (u.status || 'pending') === filter; });
    list.sort(function (a, b) { return String(a.email || '').localeCompare(String(b.email || '')); });
    var rows = list.map(function (u) {
      var st = u.status || 'pending';
      return '<tr data-approval-row="' + esc(u.uid) + '"><td>' + esc(u.email) + '<div class="muted" style="font-size:11px">' + esc(u.uid) + '</div></td><td>' + esc(u.displayName || '') + '</td><td>' + dt(u.createdAt) + '</td>' +
        '<td><span class="pill ' + (st === 'approved' ? 'ok' : (st === 'pending' ? 'warn' : 'danger')) + '" data-status-pill="' + esc(u.uid) + '">' + esc(st) + '</span></td>' +
        '<td><button class="btn small btn-ok" data-approve="' + esc(u.uid) + '"' + (st === 'approved' ? ' disabled' : '') + '>✅ Approve</button> ' +
        '<button class="btn small" data-set-status="' + esc(u.uid) + '" data-status-val="pending"' + (st === 'pending' ? ' disabled' : '') + '>⏳ Set Pending</button> ' +
        '<button class="btn small btn-danger" data-reject="' + esc(u.uid) + '"' + (st === 'rejected' ? ' disabled' : '') + '>⛔ Reject</button></td></tr>';
    }).join('');
    var tabs = [['all', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']].map(function (x) {
      return '<button type="button" class="btn small ' + (filter === x[0] ? 'btn-primary' : '') + '" data-approval-tab="' + x[0] + '">' + x[1] + ' (' + counts[x[0]] + ')</button>';
    }).join(' ');
    var st = A.data.settings || {};
    var me = usersArr().filter(function (u) { return u.uid === A.user.uid; })[0];
    return '<h2 class="secTitle">✅ Signup Approval & Status Control</h2>' +
      '<div class="card"><div class="inline" style="gap:6px"><span class="muted" style="font-size:12.5px">Filter:</span> ' + tabs + '</div>' +
      '<p class="muted" style="font-size:12px;margin:8px 0 0">Every non-admin account (admins are protected by the anti-lockout guard). Switch any user between <b>Approved</b> / <b>Pending</b> / <b>Rejected</b> — logs <code>user.status.set</code> with before/after and the live game tab immediately hits the Pending/Rejected gate.</p></div>' +
      '<div class="card" style="margin-top:10px"><h3 class="subTitle" style="margin-top:0">Users (' + list.length + ' shown / ' + all.length + ' non-admin)</h3><div class="tableWrap"><table class="tbl" id="approvalsTable"><thead><tr><th>Email / UID</th><th>Name</th><th>Created</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="muted">No users in this filter.</td></tr>') + '</tbody></table></div></div>' +
      '<div class="grid cols-2" style="margin-top:12px"><div class="card"><h3 class="subTitle" style="margin-top:0">Signup settings</h3>' +
      '<label class="chk"><input type="checkbox" id="chkAutoApprove"' + (st.autoApproveSignup ? ' checked' : '') + '> Auto-approve new signups (status = approved immediately)</label>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveAutoApprove">Save auto-approve setting</button></div>' +
      '<h4 class="subSub">Admin self-approval</h4>' + (me ? '<p class="muted" style="font-size:12.5px">Your profile status: <b>' + esc(me.status) + '</b>' + (me.status !== 'approved' ? ' — you can self-approve as Head-Admin.' : ' ✓') + '</p>' + (me.status !== 'approved' ? '<button class="btn btn-gold" id="btnAdminSelfApprove">✔ Self-approve my admin account</button>' : '') : '<p class="muted">No profile record for your UID yet — it is created on first sign-in to the game.</p>') + '</div></div>';
  }
  async function decideSignup(uid, approve) {
    var ok = await setUserStatus(uid, approve ? 'approved' : 'rejected');
    if (ok) { try { await logAdmin(approve ? 'signup.approve' : 'signup.reject', 'users/' + uid + '/status', null, { status: approve ? 'approved' : 'rejected' }, '', uid); } catch (e0) {} }
    return ok;
  }

  /* ── Raw value editor ─────────────────────────────────────────────────── */
  var RAW_GROUPS = [
    { key: 'core', label: '💰 Core score / currency', fields: ['score', 'lifetimeScore', 'stardust', 'eventCurrency', 'pendingOfflineScore'] },
    { key: 'speed', label: '⚡ Clicking / speed', fields: ['manualCPSBase', 'autoCPSBase', 'personalManualMult', 'personalAutoMult', 'personalGlobalMult', 'totalManualClicks', 'peakManualCPS', 'best10sBurstCPS', 'critChanceOverride', 'critMultOverride', 'comboPowerOverride', 'comboDurationOverride', 'feverTimeRemaining'] },
    { key: 'timer', label: '⏱️ Timers / streak / reset', fields: ['playtimeSeconds', 'dailyStreak', 'prestiges', 'pbScore', 'resetLockUntil'] }
  ];
  function getPath(obj, path) { var cur = obj; path.split('.').forEach(function (k) { cur = cur && typeof cur === 'object' ? cur[k] : undefined; }); return cur; }
  function setPathLocal(obj, path, val) { var segs = path.split('.'); var cur = obj; for (var i = 0; i < segs.length - 1; i++) { if (cur[segs[i]] == null || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {}; cur = cur[segs[i]]; } cur[segs[segs.length - 1]] = val; return obj; }
  function applyOp(before, op, value) {
    var b = Number(before) || 0, v = Number(value); if (!isFinite(v)) return before;
    if (op === 'add') return b + v; if (op === 'sub') return b - v; if (op === 'mult') return b * v;
    return v;
  }
  function renderRawEditor() {
    if (!A.selectedUid) {
      var opts = usersArr().map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc((u.displayName || '') + ' · ' + (u.email || '') + ' (' + u.uid + ')') + '</option>'; }).join('');
      return '<h2 class="secTitle">✏️ Per-User Raw Value Editor</h2><div class="card"><p class="muted">Select a user to edit their raw save values. (You can also click a row in 📋 All Accounts.)</p><div class="inline"><div class="field" style="min-width:300px"><label>User</label><select id="rawUserSelect">' + opts + '</select></div><button class="btn btn-primary" id="btnRawUserGo">Open editor</button></div></div>';
    }
    var uid = A.selectedUid; var sv = saveOf(uid); var u = (A.data.users || {})[uid] || {};
    if (!sv) return '<h2 class="secTitle">✏️ Per-User Raw Value Editor — ' + esc(unameOf(uid)) + ' (' + esc(uid) + ')</h2><div class="card"><p class="muted">This user has no save yet (they have never synced). Initialize a default save to start editing their money, items and settings — or add an item to them from 🗂️ All Items Explorer, which creates the save automatically.</p><div class="rowBtns"><button class="btn btn-primary" id="btnInitUserSave">🆕 Initialize save (default state, re-auth)</button><button class="btn" id="btnRawBack">← choose another user</button></div></div>';
    var html = '<h2 class="secTitle">✏️ Per-User Raw Value Editor — ' + esc(unameOf(uid)) + ' <span class="muted" style="font-size:12px">(' + esc(uid) + ' · ' + esc(u.email || '') + ' · ' + roleOf(uid) + ')</span></h2>';
    html += '<div class="card"><div class="inline"><label class="chk"><input type="checkbox" id="rawSnapshot" checked> snapshot backup before save (saveSnapshots)</label><span class="muted" style="font-size:12px">Fill a field to change it · choose an operation (Set / Add / Sub / Mult) · preview the Before → After diff, then Save (re-auth required for critical writes).</span></div></div>';
    // Remote import data card (CLICKER1 code / raw JSON → this user), snapshot archived first, re-auth gated
    html += '<div class="card" style="margin-top:10px" id="rawRemoteImportCard"><h3 class="subTitle" style="margin-top:0">📥 Remote Import Data — <code>saves/' + esc(uid) + '</code></h3>' +
      '<p class="muted" style="font-size:12px;margin-top:0">Accept a <b>CLICKER1</b> export code (checksum verified) or a raw save JSON object, preview the key fields Before → After, archive the current save into <code>saveSnapshots/' + esc(uid) + '</code> (soft backup), then write the normalized save with a bumped <code>updatedAt</code> (the live game adopts it) and log <code>user.import</code>.</p>' +
      '<div class="field"><label>Backup code or raw save JSON</label><textarea id="rawRimText" rows="5" placeholder=\'{"fmt":"CLICKER1","at":...,"checksum":"...","data":"..."}  or  {"score":123,"lifetimeScore":123,"owned":{...}}\' style="font-size:11px"></textarea></div>' +
      '<div class="rowBtns"><button class="btn small btn-primary" id="rawRimPreview">🔍 Preview Before → After</button><button class="btn btn-gold" id="rawRimApply">📥 Import data (re-auth)</button></div>' +
      '<div id="rawRimDiff" class="muted" style="font-size:12px;margin-top:6px">Paste a backup and press Preview.</div></div>';
    // language (ko / en) — Before → After diff + append-only adminLogs
    var curLang = userLangOf(uid);
    var selLang = A.rawLangSel || curLang;
    var langHint = 'Change the language and press “Preview diff” to see the Before → After values. Saving writes both paths atomically and appends a <code>user.lang.set</code> adminLog. The live game switches immediately.';
    html += '<div class="card" style="margin-top:10px"><h3 class="subTitle" style="margin-top:0">🌐 Language — <code>users/' + esc(uid) + '/lang</code> · <code>saves/' + esc(uid) + '/settings/i18n</code></h3>' +
      '<div class="inline"><div class="field"><label>Current language</label><span class="pill" id="rawLangCurrent">' + esc(langLabel(curLang)) + '</span></div>' +
      '<div class="field"><label>Change to</label><select id="rawLangSelect"><option value="en"' + (selLang === 'en' ? ' selected' : '') + '>en — English</option><option value="ko"' + (selLang === 'ko' ? ' selected' : '') + '>ko — Korean</option></select></div>' +
      '<button class="btn small btn-primary" id="btnRawLangPreview">🔍 Preview diff</button> <button class="btn small btn-gold" id="btnRawLangSave">💾 Save language</button></div>' +
      '<div id="rawLangDiff" class="muted" style="font-size:12px;margin-top:6px">' + (A.rawLangDiffHtml || langHint) + '</div></div>';
    RAW_GROUPS.forEach(function (g) {
      html += '<div class="card" style="margin-top:10px"><h3 class="subTitle" style="margin-top:0">' + g.label + '</h3><div class="tableWrap" style="max-height:none"><table class="tbl"><thead><tr><th>Field</th><th class="num">Current</th><th>Op</th><th class="num">New value</th><th class="num">Preview</th></tr></thead><tbody>';
      g.fields.forEach(function (fld) {
        var cur = sv[fld]; var draft = A.rawDraft[fld]; var opv = A.rawOps[fld] || 'set';
        html += '<tr><td><code>' + fld + '</code></td><td class="num">' + esc(typeof cur === 'number' ? (Math.abs(cur) >= 1e6 ? f(cur) + ' (' + cur + ')' : cur) : cur) + '</td>' +
          '<td><select data-raw-op="' + fld + '">' + ['set', 'add', 'sub', 'mult'].map(function (o) { return '<option value="' + o + '"' + (opv === o ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></td>' +
          '<td class="num"><input type="text" data-raw-field="' + fld + '" value="' + (draft !== undefined ? esc(draft) : '') + '" placeholder="(unchanged)" style="width:140px"></td>' +
          '<td class="num" data-raw-preview="' + fld + '">—</td></tr>';
      });
      html += '</tbody></table></div></div>';
    });
    // items: regular owned counts + admin custom grants (userCustomItems)
    var ownedIds = Object.keys(sv.owned || {}).filter(function (k) { return Number(sv.owned[k]) > 0; }).sort();
    var grantMap = ((A.data.userCustomItems || {})[uid] || {});
    var grantIds = Object.keys(grantMap).filter(function (k) { return grantMap[k] && grantMap[k].deleted !== true; });
    html += '<div class="card" style="margin-top:10px" id="rawItemsCard"><h3 class="subTitle" style="margin-top:0">🎒 Per-user items — regular owned counts &amp; custom grants</h3>' +
      '<p class="muted" style="font-size:12px;margin-top:0">Add / subtract owned counts (Set / Add / Sub / Mult) or edit granted custom item counts. To grant a brand-new item use <button class="btn small" id="btnOpenExplorerForUser" type="button">🗂️ Open All Items Explorer for this user</button>. Custom grant count 0 = soft-remove (deleted:true).</p>' +
      '<div class="tableWrap" style="max-height:260px"><table class="tbl" id="rawItemsTable"><thead><tr><th>Kind</th><th>Item</th><th class="num">Current</th><th>Op</th><th class="num">Value</th></tr></thead><tbody>' +
      (ownedIds.length ? ownedIds.map(function (id) {
        var it = window.CATALOG_MAP[id]; var p = 'owned.' + id; var draft = A.rawDraft[p]; var opv = A.rawOps[p] || 'set';
        return '<tr><td>regular</td><td>' + (it ? it.icon + ' ' + esc(it.en) : esc(id)) + ' <span class="muted">(' + esc(p) + ')</span></td><td class="num">' + sv.owned[id] + '</td>' +
          '<td><select data-raw-op="' + esc(p) + '">' + ['set', 'add', 'sub', 'mult'].map(function (o) { return '<option value="' + o + '"' + (opv === o ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></td>' +
          '<td class="num"><input type="text" data-raw-field="' + esc(p) + '" value="' + (draft !== undefined ? esc(draft) : '') + '" placeholder="(unchanged)" style="width:120px"></td></tr>';
      }).join('') : '<tr><td colspan="5" class="muted">No regular items owned — use the All Items Explorer to add some.</td></tr>') +
      grantIds.map(function (id) {
        var rec = grantMap[id]; var cdef = (A.data.customItems || {})[id]; var draft = A.rawDraft['grant:' + id]; var opv = A.rawGrantOps[id] || 'set';
        return '<tr><td>custom</td><td>' + (cdef ? ((cdef.emoji || '✨') + ' ' + esc(cdef.name)) : esc(id)) + ' <span class="muted">(userCustomItems/' + esc(id) + ')</span></td><td class="num">' + rec.count + '</td>' +
          '<td><select data-custom-grant-op="' + esc(id) + '">' + ['set', 'add', 'sub', 'mult'].map(function (o) { return '<option value="' + o + '"' + (opv === o ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></td>' +
          '<td class="num"><input type="text" data-custom-grant="' + esc(id) + '" value="' + (draft !== undefined ? esc(draft) : '') + '" placeholder="(unchanged)" style="width:120px"></td></tr>';
      }).join('') +
      (grantIds.length ? '' : '<tr><td colspan="5" class="muted">No custom items granted to this user.</td></tr>') +
      '</tbody></table></div></div>';
    // progression: items, epics, stardust, upgrades
    html += '<div class="card" style="margin-top:10px"><h3 class="subTitle" style="margin-top:0">🎮 Progression — epics / Stardust Universe</h3><div class="tableWrap" style="max-height:none"><table class="tbl"><thead><tr><th>Kind</th><th>Id</th><th class="num">Current</th><th>Op</th><th class="num">Value</th></tr></thead><tbody>';
    ['resonance', 'hyperdrive', 'tap', 'lens', 'forge'].forEach(function (k) {
      var p = 'upgrades.' + k; var cur = (sv.upgrades || {})[k] || 0;
      html += rawRow(p, 'upgrade', k, cur, 'set'); });
    window.EPICS.forEach(function (e) { var cur = (sv.epics || {})[e.id] ? 1 : 0; html += rawRow('epics.' + e.id, 'epic', e.icon + ' ' + e.en, cur, 'set'); });
    window.STARDUST_GENS.forEach(function (g) { var cur = (sv.stardustOwned || {})[g.id] || 0; html += rawRow('stardustOwned.' + g.id, 'gen', g.icon + ' ' + g.en, cur, 'set'); });
    html += '</tbody></table></div><p class="muted" style="font-size:12px">Item counts are editable in the 🎒 Per-user items card above (and for every catalog item in 🗂️ All Items Explorer); custom price multipliers below.</p>' +
      '<h4 class="subSub">Custom item price discount / markup (customPricing)</h4><div class="inline">' + customArr().map(function (c) { var cur = (sv.customPricing || {})[c._id]; var d = A.rawDraft['customPricing.' + c._id]; return '<div class="field"><label>' + esc(c.emoji || '') + ' ' + esc(c.name) + '</label><input type="text" data-raw-field="customPricing.' + esc(c._id) + '" value="' + (d !== undefined ? esc(d) : (cur !== undefined ? cur : '')) + '" placeholder="1 = normal" style="width:110px"></div>'; }).join('') + '</div></div>';
    // themes / tasks / achievements / gifts
    html += '<div class="card" style="margin-top:10px"><h3 class="subTitle" style="margin-top:0">🎨 Themes · 📜 Tasks · 🎖️ Achievements · 🎁 Gifts</h3>' +
      '<div class="inline"><div class="field"><label>Force-equip theme</label><select data-raw-select="themes.equipped">' + window.THEMES.map(function (th) { return '<option value="' + th.id + '"' + ((sv.themes || {}).equipped === th.id ? ' selected' : '') + '>' + th.icon + ' ' + esc(th.en) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Theme bonus override (economy/themeBonus, global)</label><input type="text" id="rawThemeBonusId" placeholder="theme id" style="width:130px"><input type="text" id="rawThemeBonusVal" placeholder="e.g. 0.25" style="width:100px"></div>' +
      '<button class="btn small" id="btnApplyThemeBonus">Apply bonus override</button></div>' +
      '<div class="inline" style="margin-top:6px"><div class="field"><label>Grant theme to user</label><select id="rawGrantTheme">' + window.THEMES.map(function (th) { return '<option value="' + th.id + '">' + th.icon + ' ' + esc(th.en) + '</option>'; }).join('') + '</select></div><button class="btn small btn-ok" id="btnGrantTheme">Grant theme</button><button class="btn small btn-danger" id="btnRevokeThemes">Soft-revoke all non-default themes</button></div>' +
      '<div class="inline" style="margin-top:6px" id="rawHeadChefRow"><div class="field"><label>👑 Head Chef theme (<code>admin-gold</code>) — admin-exclusive</label><span class="pill ' + (((sv.themes || {}).owned || {})['admin-gold'] === true ? 'ok' : '') + '" id="rawHeadChefState">' + (((sv.themes || {}).owned || {})['admin-gold'] === true ? '✓ owned (granted)' : 'not granted') + '</span></div>' +
      '<button class="btn small btn-gold" id="btnGrantHeadChef">👑 Grant Head Chef</button><button class="btn small btn-danger" id="btnRevokeHeadChef">Revoke Head Chef</button></div>' +
      '<h4 class="subSub">Tasks — claim / reset per task</h4><div class="tableWrap" style="max-height:220px"><table class="tbl"><thead><tr><th>Task</th><th class="num">Claimed</th><th>Action</th></tr></thead><tbody>' +
      window.TASKS.map(function (tk) { var s = (sv.tasks || {})[tk.id]; var cl = s ? s.claimed : 0; return '<tr><td>' + tk.icon + ' ' + esc(tk.en) + '</td><td class="num">' + cl + '</td><td><button class="btn small btn-ok" data-raw-task="' + tk.id + '" data-raw-task-op="claim">Force-complete</button> <button class="btn small btn-danger" data-raw-task="' + tk.id + '" data-raw-task-op="reset">Reset</button></td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<h4 class="subSub">Achievements — grant / revoke</h4><div style="display:flex;gap:6px;flex-wrap:wrap">' + window.ACHIEVEMENTS.map(function (a) { var got = (sv.achievements || {})[a.id]; return '<button class="btn small ' + (got ? 'btn-ok' : '') + '" data-raw-ach="' + a.id + '">' + a.icon + ' ' + esc(a.en) + (got ? ' ✓' : '') + '</button>'; }).join('') + '</div>' +
      '<h4 class="subSub">Gift Tree</h4><div class="inline"><div class="field"><label>Cap</label><input type="text" data-raw-field="giftTree.cap" value="" placeholder="' + ((sv.giftTree || {}).cap || 10) + '" style="width:80px"></div>' +
      '<button class="btn small btn-ok" id="btnInjectGift">🎁 Inject gift (+5%)</button><button class="btn small btn-danger" id="btnClearGifts">Soft-clear gifts</button></div>' +
      '<h4 class="subSub">Speedrun splits & reset code</h4><div style="display:flex;gap:6px;flex-wrap:wrap">' + window.SPEEDRUN_GOALS.map(function (g) { var s = (sv.splits || {})[g.key]; return '<button class="btn small" data-raw-split="' + g.key + '">' + g.key + ': ' + (s ? Big.fmtDuration(s) : '—') + ' ✕ wipe</button>'; }).join('') + '</div>' +
      '<div class="rowBtns"><button class="btn small btn-danger" id="btnClearResetLock">Clear reset code &amp; 30-min lock</button></div>' +
      '<h4 class="subSub">Per-user restrictions (userModeration.restrictions)</h4><div style="display:flex;gap:10px;flex-wrap:wrap">' +
      ['disableAutoSave', 'lockShop', 'lockThemes', 'lockExport', 'spectator'].map(function (k) { var on = ((A.data.userModeration || {})[uid] || {}).restrictions && A.data.userModeration[uid].restrictions[k]; return '<label class="chk"><input type="checkbox" data-restrict="' + k + '"' + (on ? ' checked' : '') + '> ' + k + '</label>'; }).join('') + '</div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnSaveRestrictions">Save restrictions</button></div></div>';
    // Raw JSON inspector
    html += '<div class="card" style="margin-top:10px"><h3 class="subTitle" style="margin-top:0">🧬 Raw JSON Value Inspector</h3><p class="muted" style="font-size:12px">Collapsible tree — edit any leaf inline (numbers / booleans / strings are JSON-validated) then “Apply JSON leaf edits”.</p>' + jsonTreeHtml(sv, '', 0) + '</div>';
    // diff + save buttons
    html += '<div class="card" style="margin-top:10px"><h3 class="subTitle" style="margin-top:0">🔍 Before → After diff preview</h3><div id="rawDiffPreview" class="muted">Enter new values and press “Preview diff”.</div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnPreviewRaw">Preview diff</button><button class="btn btn-gold" id="btnSaveRaw">💾 Save user values (re-auth)</button>' +
      '<button class="btn btn-danger" id="btnSoftResetUser">🧹 Soft-Reset save (archive snapshot)</button></div>' +
      '<h4 class="subSub">Copy / Clone user state (A → B, re-auth gated)</h4><div class="inline"><div class="field"><label>From (A)</label><select id="cloneFromUid">' + usersArr().filter(function (x) { return (A.data.saves || {})[x.uid]; }).map(function (x) { return '<option value="' + esc(x.uid) + '"' + (x.uid === uid ? ' selected' : '') + '>' + esc(unameOf(x.uid)) + ' (' + esc(x.uid) + ')</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>To (B)</label><select id="cloneToUid">' + usersArr().map(function (x) { return '<option value="' + esc(x.uid) + '">' + esc(unameOf(x.uid)) + ' (' + esc(x.uid) + ')</option>'; }).join('') + '</select></div>' +
      '<button class="btn" id="btnCloneState">📋 Clone state A → B</button></div></div>';
    return html;
  }
  function rawRow(path, kind, label, cur, op) {
    var draft = A.rawDraft[path];
    return '<tr><td>' + esc(kind) + '</td><td>' + esc(label) + ' <span class="muted">(' + esc(path) + ')</span></td><td class="num">' + cur + '</td><td><select data-raw-op="' + path + '"><option>set</option></select></td><td class="num"><input type="text" data-raw-field="' + path + '" value="' + (draft !== undefined ? esc(draft) : '') + '" placeholder="(unchanged)" style="width:120px"></td></tr>';
  }
  function jsonTreeHtml(obj, prefix, depth) {
    if (obj === null || typeof obj !== 'object') {
      var shown = obj === null ? 'null' : JSON.stringify(obj);
      if (A.rawLeafDraft[prefix] !== undefined) shown = A.rawLeafDraft[prefix];
      return '<input class="jsonLeaf" data-json-leaf="' + esc(prefix) + '" value="' + esc(shown) + '">';
    }
    var keys = Object.keys(obj);
    if (!keys.length) return '<span class="muted">{}</span>';
    if (depth === 0) {
      return keys.map(function (k) { var val = obj[k]; var p = prefix ? prefix + '.' + k : k;
        if (val !== null && typeof val === 'object') return '<details class="jsonNode"' + (depth < 1 ? ' open' : '') + '><summary><span class="jsonKey">' + esc(k) + '</span> <span class="muted">(' + Object.keys(val).length + ')</span></summary><div style="padding-left:14px">' + jsonTreeHtml(val, p, depth + 1) + '</div></details>';
        return '<div class="jsonRow"><span class="jsonKey">' + esc(k) + ':</span> ' + jsonTreeHtml(val, p, depth + 1) + '</div>';
      }).join('');
    }
    return keys.map(function (k) { var val = obj[k]; var p = prefix ? prefix + '.' + k : k;
      if (val !== null && typeof val === 'object') return '<details class="jsonNode"><summary><span class="jsonKey">' + esc(k) + '</span> <span class="muted">(' + Object.keys(val).length + ')</span></summary><div style="padding-left:14px">' + jsonTreeHtml(val, p, depth + 1) + '</div></details>';
      return '<div class="jsonRow"><span class="jsonKey">' + esc(k) + ':</span> ' + jsonTreeHtml(val, p, depth + 1) + '</div>';
    }).join('');
  }
  /** collect pending edits from the raw editor: returns [{path, before, after}] + custom grant edits.
      Only fields the admin actually modified (DOM value ≠ baseline rendered from data) count as edits — a
      background DB tick that changed the save while the render was deferred never shows up as a fake edit. */
  function collectRawEdits() {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return { edits: [], grants: [], errors: [] };
    var edits = [], grants = [], errors = [];
    function touched(el, k) { var base = Object.prototype.hasOwnProperty.call(A.baseline, k) ? A.baseline[k] : null; return base === null ? true : el.value !== base; }
    Array.prototype.forEach.call(document.querySelectorAll('[data-raw-field]'), function (el) {
      var path = el.getAttribute('data-raw-field'); var raw = String(el.value || '').trim(); if (raw === '') return;
      if (el.id && !touched(el, '#' + el.id)) return;
      if (!el.id && !touched(el, 'data-raw-field|' + path)) return;
      var opEl = document.querySelector('[data-raw-op="' + CSS.escape(path) + '"]'); var op = opEl ? opEl.value : 'set';
      var before = getPath(sv, path); var after;
      if (path === 'themes.equipped') after = raw;
      else {
        var num = Number(raw);
        if (!isFinite(num)) { errors.push(path + ': not a number'); return; }
        after = applyOp(before === undefined ? 0 : before, op, num);
        if (op === 'set') after = num;
        var isItem = path.indexOf('owned.') === 0 || path.indexOf('customOwned.') === 0;
        if (after < 0 && (isItem || ['score', 'lifetimeScore', 'stardust', 'eventCurrency', 'pendingOfflineScore', 'playtimeSeconds', 'totalManualClicks', 'dailyStreak', 'prestiges'].indexOf(path) >= 0)) after = 0;
        if (isItem || ['totalManualClicks', 'dailyStreak', 'prestiges', 'giftTree.cap', 'upgrades.resonance', 'upgrades.hyperdrive', 'upgrades.tap', 'upgrades.lens', 'upgrades.forge', 'stardustOwned', 'epics'].some(function (k) { return path.indexOf(k) === 0; })) after = Math.floor(after);
        if (isItem && after > 1e9) after = 1e9;
        if (after > 1e300) after = 1e300;
      }
      if (JSON.stringify(before) !== JSON.stringify(after)) edits.push({ path: path, before: before === undefined ? null : before, after: after });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-raw-select]'), function (el) {
      var path = el.getAttribute('data-raw-select'); if (!touched(el, 'data-raw-select|' + path)) return;
      var before = getPath(sv, path); if (el.value !== before) edits.push({ path: path, before: before, after: el.value });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-json-leaf]'), function (el) {
      var path = el.getAttribute('data-json-leaf'); if (!touched(el, 'data-json-leaf|' + path)) return;
      var before = getPath(sv, path); var raw = el.value;
      var parsed; try { parsed = JSON.parse(raw); } catch (e) { if (typeof before === 'string') parsed = raw; else { errors.push(path + ': invalid JSON value (‘' + raw + '’)'); return; } }
      if (JSON.stringify(parsed) !== JSON.stringify(before)) edits.push({ path: path, before: before, after: parsed });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-custom-grant]'), function (el) {
      var id = el.getAttribute('data-custom-grant'); var raw = String(el.value || '').trim(); if (raw === '') return;
      if (!touched(el, 'data-custom-grant|' + id)) return;
      var rec = ((A.data.userCustomItems || {})[uid] || {})[id];
      if (!rec || rec.deleted === true) { errors.push('userCustomItems/' + id + ': no active grant'); return; }
      var opEl2 = document.querySelector('[data-custom-grant-op="' + CSS.escape(id) + '"]'); var op2 = opEl2 ? opEl2.value : 'set';
      var num2 = Number(raw); if (!isFinite(num2)) { errors.push('userCustomItems/' + id + ': not a number'); return; }
      var before2 = rec.count; var after2 = op2 === 'set' ? num2 : applyOp(before2, op2, num2); after2 = Math.floor(after2);
      if (after2 > 1e6) after2 = 1e6;
      if (JSON.stringify(before2) !== JSON.stringify(after2)) grants.push({ itemId: id, before: before2, after: after2 });
    });
    return { edits: edits, grants: grants, errors: errors };
  }
  function scheduleRawDiff() { clearTimeout(A.diffTimer); A.diffTimer = setTimeout(function () { if (A.pointerDown) { scheduleRawDiff(); return; } renderRawDiff(); }, 40); }
  function renderRawDiff() {
    var r = collectRawEdits(); var box = $('rawDiffPreview'); if (!box) return r;
    if (r.errors.length) { box.innerHTML = '<div class="msg">' + r.errors.map(esc).join('<br>') + '</div>'; A.rawDiffHtml = ''; return r; }
    if (!r.edits.length && !r.grants.length) { box.innerHTML = '<span class="muted">No changes yet.</span>'; A.rawDiffHtml = ''; return r; }
    box.innerHTML = '<div class="diffBox"><div class="diffBefore"><b>BEFORE</b>' + r.edits.map(function (e) { return '<div><span class="jsonKey">' + esc(e.path) + '</span>: ' + esc(JSON.stringify(e.before)) + '</div>'; }).join('') + r.grants.map(function (g) { return '<div><span class="jsonKey">userCustomItems/' + esc(g.itemId) + '/count</span>: ' + esc(JSON.stringify(g.before)) + '</div>'; }).join('') + '</div>' +
      '<div class="diffAfter"><b>AFTER</b>' + r.edits.map(function (e) { return '<div class="diffChanged"><span class="jsonKey">' + esc(e.path) + '</span>: ' + esc(JSON.stringify(e.after)) + '</div>'; }).join('') + r.grants.map(function (g) { return '<div class="diffChanged"><span class="jsonKey">userCustomItems/' + esc(g.itemId) + '/count</span>: ' + esc(JSON.stringify(g.after <= 0 ? 'deleted:true' : g.after)) + '</div>'; }).join('') + '</div></div>' +
      '<p class="muted" style="font-size:12px">' + (r.edits.length + r.grants.length) + ' field(s) will change. ' + (r.edits.length + r.grants.length > 3 ? 'Critical write — password re-auth required.' : 'Password re-auth required.') + '</p>';
    A.rawDiffHtml = box.innerHTML;
    return r;
  }
  function renderRawLangDiff() {
    var uid = A.selectedUid; var box = $('rawLangDiff'); if (!uid || !box) return;
    var next = A.rawLangSel || ($('rawLangSelect') && $('rawLangSelect').value === 'ko' ? 'ko' : 'en');
    box.innerHTML = langBeforeAfterHtml(uid, next) + '<div style="margin-top:4px">' + esc(unameOf(uid)) + ': <b>' + esc(langLabel(userLangOf(uid))) + '</b> → <b>' + esc(langLabel(next)) + '</b></div>';
    A.rawLangDiffHtml = box.innerHTML;
  }
  async function saveRawLangFromEditor() {
    var uid = A.selectedUid; if (!uid) return;
    var next = (A.rawLangSel || ($('rawLangSelect') && $('rawLangSelect').value === 'ko' ? 'ko' : 'en')) === 'ko' ? 'ko' : 'en';
    renderRawLangDiff();
    var ok = await changeUserLang(uid, next);
    if (ok) { A.rawLangSel = null; A.rawLangDiffHtml = ''; A.dropDirtyOnce = true; A.allowFocusedRender = true; queueRender(); }
  }
  async function saveRawEdits() {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) { toast('This user has no save yet — initialize one first', 'err'); return; }
    var r = renderRawDiff(); if (r.errors.length) { toast('Fix invalid values first', 'err'); return; }
    if (!r.edits.length && !r.grants.length) { toast('Nothing to save', 'err'); return; }
    await withReauth('Edit raw save values for ' + unameOf(uid) + ' (' + (r.edits.length + r.grants.length) + ' fields)', async function () {
      var ups = {}; var beforeSnap = {}; var afterSnap = {};
      r.edits.forEach(function (e) { ups['saves/' + uid + '/' + e.path.split('.').join('/')] = e.after; beforeSnap[e.path] = e.before; afterSnap[e.path] = e.after; });
      var grantMap = ((A.data.userCustomItems || {})[uid] || {});
      r.grants.forEach(function (g) {
        var rec = grantMap[g.itemId]; if (!rec) return;
        var nextRec = Object.assign({}, rec); delete nextRec._id;
        if (g.after <= 0) { nextRec.deleted = true; nextRec.deletedAt = now(); } else { nextRec.count = g.after; nextRec.deleted = false; nextRec.grantedBy = A.user.uid; nextRec.grantedAt = now(); }
        ups['userCustomItems/' + uid + '/' + g.itemId] = nextRec;
        beforeSnap['userCustomItems/' + g.itemId + '/count'] = g.before; afterSnap['userCustomItems/' + g.itemId + '/count'] = g.after <= 0 ? 'deleted:true' : g.after;
      });
      ups['saves/' + uid + '/updatedAt'] = now();
      var snapId = 'snap-' + now().toString(36);
      if ($('rawSnapshot') && $('rawSnapshot').checked) {
        ups['saveSnapshots/' + uid + '/' + snapId] = { id: snapId, reason: 'raw-value-edit', createdAt: now(), createdBy: A.user.uid, data: JSON.stringify(sv).slice(0, 60000), deleted: false };
      }
      var l = logRec('user.rawvalue.edit', 'saves/' + uid, beforeSnap, afterSnap, 'snapshot ' + snapId, uid);
      ups['adminLogs/' + l.key] = l.rec;
      try {
        await S.update(ups);
        await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.user.rawvalue', uid + ' ' + Object.keys(afterSnap).join(','), '', uid);
        toast('Saved ' + (r.edits.length + r.grants.length) + ' value(s) for ' + unameOf(uid), 'ok', 3200);
        A.rawDraft = {}; A.rawOps = {}; A.rawLeafDraft = {}; A.rawGrantOps = {}; A.rawDiffHtml = ''; A.dropDirtyOnce = true; A.allowFocusedRender = true; queueRender();
      } catch (e) { toast('Save failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); }
    });
  }
  async function initUserSave(uid) {
    if (!uid || saveOf(uid)) { toast('That user already has a save', 'err'); return; }
    await withReauth('Initialize a default save for ' + unameOf(uid), async function () {
      var base = M.defaultState();
      base.settings.i18n = userLangOf(uid);
      var tnow = now(); base.updatedAt = tnow; base.lastSavedAt = tnow; base.lastActiveAt = tnow;
      var l = logRec('user.save.init', 'saves/' + uid, null, { initialized: true, score: 0 }, '', uid);
      try {
        await S.update({ ['saves/' + uid]: base, ['adminLogs/' + l.key]: l.rec });
        A.dropDirtyOnce = true; A.allowFocusedRender = true;
        toast('🆕 Default save created for ' + unameOf(uid), 'ok', 3200);
        queueRender();
      } catch (e) { toast('Failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); }
    });
  }
  async function grantTheme(themeId) {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    try { await S.update({ ['saves/' + uid + '/themes/owned/' + themeId]: true, ['saves/' + uid + '/updatedAt']: now() }); await logAdmin('user.theme.grant', 'saves/' + uid + '/themes/owned/' + themeId, null, true, '', uid); toast('Theme granted', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function revokeThemes() {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    var owned = Object.assign({}, (sv.themes && sv.themes.owned) || {});
    var next = { default: true };
    Object.keys(owned).forEach(function (k) { next[k] = (k === 'default'); }); // soft: kept as owned:false, never deleted
    try { await S.update({ ['saves/' + uid + '/themes/owned']: next, ['saves/' + uid + '/themes/equipped']: 'default', ['saves/' + uid + '/updatedAt']: now() }); await logAdmin('user.theme.revoke', 'saves/' + uid + '/themes', Object.keys(owned), next, '', uid); toast('Themes soft-revoked (owned:false, default kept)', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function rawTaskAction(taskId, op) {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    var rec = op === 'claim' ? { count: 1, lastClaimedAt: now(), claimed: 1 } : { count: 0, lastClaimedAt: 0, claimed: 0 };
    try { var l = logRec('user.task.' + op, 'saves/' + uid + '/tasks/' + taskId, (sv.tasks || {})[taskId] || null, rec, '', uid); var ups = { }; ups['saves/' + uid + '/tasks/' + taskId] = rec; ups['saves/' + uid + '/updatedAt'] = now(); ups['adminLogs/' + l.key] = l.rec; await S.update(ups); toast('Task ' + op + ': ' + taskId, 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function rawAchToggle(achId) {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    var got = (sv.achievements || {})[achId];
    try {
      var l2 = logRec('user.ach.' + (got ? 'revoke' : 'grant'), 'saves/' + uid + '/achievements/' + achId, got || null, got ? 0 : now(), '', uid);
      await S.update({ ['saves/' + uid + '/achievements/' + achId]: got ? 0 : now(), ['saves/' + uid + '/updatedAt']: now(), ['adminLogs/' + l2.key]: l2.rec }); // 0 = soft revoke
      toast('Achievement ' + (got ? 'revoked' : 'granted') + ': ' + achId, 'ok');
    } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function injectGift() {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    var gid = 'adm-' + now().toString(36);
    try { var l = logRec('user.gift.inject', 'saves/' + uid + '/giftTree/gifts/' + gid, null, { value: 5 }, '', uid); var ups = { }; ups['saves/' + uid + '/giftTree/gifts/' + gid] = { from: String(A.user.email || 'admin').slice(0, 40), at: now(), opened: false, value: 5, emoji: '🎁' }; ups['saves/' + uid + '/updatedAt'] = now(); ups['adminLogs/' + l.key] = l.rec; await S.update(ups); toast('Gift injected', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function clearGifts() {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    var gifts = (sv.giftTree && sv.giftTree.gifts) || {}; var n = {};
    Object.keys(gifts).forEach(function (k) { n[k] = Object.assign({}, gifts[k], { opened: true }); });
    try { var l3 = logRec('user.gift.clear', 'saves/' + uid + '/giftTree/gifts', Object.keys(gifts).length, 0, '', uid); await S.update({ ['saves/' + uid + '/giftTree/gifts']: n, ['saves/' + uid + '/updatedAt']: now(), ['adminLogs/' + l3.key]: l3.rec }); toast('Gifts soft-cleared (all marked opened)', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function saveRestrictions() {
    var uid = A.selectedUid; if (!uid) return;
    var base = Object.assign({ banned: false, bannedAt: 0, bannedBy: '', banReason: '', banUntil: 0, timeoutUntil: 0, timeoutAt: 0, timeoutBy: '', timeoutReason: '', shadowBan: false, giftLocked: false, socialLocked: false }, (A.data.userModeration || {})[uid] || {});
    var r = {};
    ['disableAutoSave', 'lockShop', 'lockThemes', 'lockExport', 'spectator'].forEach(function (k) { var el = document.querySelector('[data-restrict="' + k + '"]'); r[k] = !!(el && el.checked); });
    base.restrictions = r; base.updatedAt = now(); base.updatedBy = A.user.uid;
    try { await S.set('userModeration/' + uid, base); await logAdmin('user.restrictions', 'userModeration/' + uid, null, r, '', uid); A.dropDirtyOnce = true; toast('Restrictions saved', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function saveSelectedUserState(uid, nextSave, action, note, extraUpdates) {
    var before = saveOf(uid) || {};
    var ups = Object.assign({}, extraUpdates || {});
    ups['saves/' + uid] = nextSave;
    var snapId = 'snap-' + now().toString(36);
    ups['saveSnapshots/' + uid + '/' + snapId] = { id: snapId, reason: action, createdAt: now(), createdBy: A.user.uid, data: JSON.stringify(before).slice(0, 60000), deleted: false };
    var l = logRec(action, 'saves/' + uid, { score: before.score, lifetimeScore: before.lifetimeScore, owned: before.owned ? Object.keys(before.owned).length : 0 }, { score: nextSave.score, lifetimeScore: nextSave.lifetimeScore, owned: nextSave.owned ? Object.keys(nextSave.owned).length : 0 }, note || ('snapshot ' + snapId), uid);
    ups['adminLogs/' + l.key] = l.rec;
    return S.update(ups);
  }
  async function softResetUserCore(uid) {
    var sv = saveOf(uid); if (!sv) return false;
    var fresh = M.defaultState();
    fresh.settings = Object.assign({}, sv.settings || fresh.settings); fresh.device = sv.device || fresh.device; fresh.meta = sv.meta || fresh.meta;
    fresh.lastLoginDate = sv.lastLoginDate || ''; fresh.dailyStreak = sv.dailyStreak || 0; fresh.epics = sv.epics || {}; fresh.themes = sv.themes || fresh.themes;
    fresh.achievements = sv.achievements || {}; fresh.tasks = sv.tasks || {}; fresh.runs = sv.runs || {}; fresh.customPricing = sv.customPricing || {}; fresh.giftTree = sv.giftTree || fresh.giftTree;
    fresh.updatedAt = now(); fresh.lastSavedAt = now(); fresh.lastActiveAt = now(); fresh.ip = sv.ip || ''; fresh.pbScore = sv.pbScore || 0;
    await saveSelectedUserState(uid, M.normalizeState(fresh), 'user.softreset', 'soft reset (snapshot archived)');
    return true;
  }
  async function softResetUser(uid) {
    var sv = saveOf(uid); if (!sv) { toast('That user has no save yet — use Initialize save', 'err'); return; }
    await withReauth('Soft-reset save for ' + unameOf(uid), async function () {
      try { await softResetUserCore(uid); toast('Soft-reset save for ' + unameOf(uid), 'ok'); }
      catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    });
  }
  async function cloneState() {
    var from = $('cloneFromUid').value, to = $('cloneToUid').value; if (!from || !to || from === to) { toast('Pick two different users', 'err'); return; }
    var src = saveOf(from); if (!src) { toast('Source has no save', 'err'); return; }
    await withReauth('Clone user state ' + unameOf(from) + ' → ' + unameOf(to), async function () {
      var copy = M.normalizeState(JSON.parse(JSON.stringify(src)));
      copy.updatedAt = now(); copy.lastSavedAt = now(); copy.lastActiveAt = now(); copy.ip = (saveOf(to) || {}).ip || '';
      try { await saveSelectedUserState(to, copy, 'user.clone', 'cloned from ' + from); toast('Cloned ' + from + ' → ' + to, 'ok'); }
      catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    });
  }

  /* ── Bulk actions & directives ────────────────────────────────────────── */
  function renderBulk() {
    var uid = A.selectedUid || '';
    var userOpts = '<option value="">— select user —</option>' + usersArr().map(function (u) { return '<option value="' + esc(u.uid) + '"' + (u.uid === uid ? ' selected' : '') + '>' + esc((u.displayName || '') + ' · ' + (u.email || '') + ' (' + u.uid + ')') + '</option>'; }).join('');
    return '<h2 class="secTitle">🧹 Targeted Live Actions · Bulk Actions</h2>' +
      '<div class="grid cols-2"><div class="card"><h3 class="subTitle" style="margin-top:0">🎯 Targeted live action (one user)</h3>' +
      '<div class="inline"><div class="field" style="min-width:260px"><label>User</label><select id="dirUID">' + userOpts + '</select></div>' +
      '<div class="field"><label>Directive</label><select id="dirType"><option value="golden">🌟 Trigger Golden Spacebar</option><option value="boss">🐲 Trigger Boss Pinata</option><option value="meteor">☄️ Meteor shower (stardust)</option><option value="fever">🔥 Trigger Fever Time</option><option value="gift">🎁 Send gift</option><option value="toast">💬 Direct toast message</option><option value="modal">📩 Direct modal message</option><option value="refresh">🔄 Force refresh</option><option value="signout">🚪 Force sign-out</option></select></div></div>' +
      '<div class="field"><label>Message (optional, ≤200)</label><input type="text" id="dirMsg" maxlength="200"></div>' +
      '<div class="rowBtns"><button class="btn btn-gold" id="btnSendDirective">Send directive</button></div>' +
      '<h4 class="subSub">Other live actions</h4><div class="rowBtns"><button class="btn" id="btnForceSaveMsg">💾 Force-Save (toast)</button><button class="btn" id="btnForceRefresh">🔄 Force-Refresh</button><button class="btn btn-danger" id="btnForceSignOut">🚪 Force-Sign-Out</button></div>' +
      '<h4 class="subSub">Private admin memo (<code>adminMemo/&lt;uid&gt;</code>)</h4><div class="field"><textarea id="memoText" rows="2" maxlength="4000" placeholder="Only admins can read this">' + esc(((A.data.adminMemo || {})[uid] || {}).text || '') + '</textarea></div><div class="rowBtns"><button class="btn btn-primary" id="btnSaveMemo">Save memo</button></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">⚙️ Bulk user actions</h3>' +
      '<label class="chk"><input type="checkbox" id="bulkAll" checked> All approved users (else the comma-separated UIDs below)</label>' +
      '<div class="field" style="margin-top:6px"><label>UIDs (comma-separated, used when “all” unchecked)</label><input type="text" id="bulkUids" placeholder="uid-user, uid-other"></div>' +
      '<div class="inline"><div class="field"><label>Action</label><select id="bulkAction"><option value="grantScore">Grant score (+)</option><option value="grantStardust">Grant Stardust (+)</option><option value="setMult">Set personalGlobalMult</option><option value="giftDrop">Inject gift (+5%)</option><option value="softReset">Soft-reset save (archive snapshot)</option><option value="clearFlags">Clear anti-cheat flags</option><option value="initSave">Initialize save (only users without a save)</option></select></div>' +
      '<div class="field"><label>Value</label><input type="text" id="bulkValue" placeholder="e.g. 1000000 or 2"></div></div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnBulkApply">Apply to targets</button></div>' +
      '<p class="muted" style="font-size:12px">Each target gets an atomic update (save + snapshot + adminLog) and its <code>updatedAt</code> is bumped so an open game tab adopts the change on its next sync. Multipliers/score grants are applied on top of the current save.</p></div></div>';
  }
  async function sendDirective(type, msg) {
    var uid = $('dirUID') ? $('dirUID').value : A.selectedUid; if (!uid) { toast('Pick a user', 'err'); return; }
    if (document.querySelector('#dirType') && type === undefined) type = $('dirType').value;
    if (msg === undefined) msg = ($('dirMsg') && $('dirMsg').value) || '';
    var rec = { directive: type, message: String(msg).slice(0, 200), at: now(), issuedBy: A.user.uid, consumed: false };
    try { await S.set('userDirectives/' + uid, rec); await logAdmin('user.directive.' + type, 'userDirectives/' + uid, null, { directive: type, message: rec.message }, '', uid); toast('Directive "' + type + '" sent to ' + unameOf(uid), 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function saveMemo() {
    var uid = A.selectedUid || ($('dirUID') && $('dirUID').value); if (!uid) { toast('Pick a user', 'err'); return; }
    try { await S.set('adminMemo/' + uid, { text: $('memoText').value.slice(0, 4000), updatedAt: now(), updatedBy: A.user.uid, deleted: false }); A.dropDirtyOnce = true; toast('Memo saved', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function bulkApply() {
    var action = $('bulkAction').value, valueRaw = $('bulkValue').value.trim();
    var picked;
    if ($('bulkAll').checked) picked = usersArr().filter(function (u) { return u.status === 'approved'; }).map(function (u) { return u.uid; });
    else picked = $('bulkUids').value.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var withSave = picked.filter(function (uid) { return (A.data.saves || {})[uid]; });
    var noSave = picked.filter(function (uid) { return !(A.data.saves || {})[uid]; });
    var targets = action === 'initSave' ? noSave : withSave;
    if (!targets.length) { toast(action === 'initSave' ? 'Every target already has a save' : 'No target users with saves', 'err'); return; }
    await withReauth('Bulk action "' + action + '" on ' + targets.length + ' user(s)', async function () {
      var n = 0, fails = 0;
      for (var i = 0; i < targets.length; i++) {
        var uid = targets[i]; var sv = saveOf(uid);
        try {
          if (action === 'softReset') { if (await softResetUserCore(uid)) n++; continue; }
          var tnow = now(); var ups = {}; var afterL = {};
          var beforeL = sv ? { score: sv.score, lifetimeScore: sv.lifetimeScore, stardust: sv.stardust, personalGlobalMult: sv.personalGlobalMult, flags: (sv.meta || {}).flags } : null;
          if (action === 'initSave') {
            var base = M.defaultState(); base.settings.i18n = userLangOf(uid); base.updatedAt = tnow; base.lastSavedAt = tnow; base.lastActiveAt = tnow;
            ups['saves/' + uid] = base; afterL = { initialized: true };
          } else {
            if (!sv) continue;
            if (action === 'grantScore') { var v = Number(valueRaw) || 0; var ns = Math.max(0, Math.min(1e300, (sv.score || 0) + v)); var nl = Math.max(ns, Math.min(1e300, (sv.lifetimeScore || 0) + Math.max(0, v))); ups['saves/' + uid + '/score'] = ns; ups['saves/' + uid + '/lifetimeScore'] = nl; afterL = { score: ns, lifetimeScore: nl }; }
            else if (action === 'grantStardust') { var v2 = Number(valueRaw) || 0; var nst = Math.max(0, (sv.stardust || 0) + v2); ups['saves/' + uid + '/stardust'] = nst; ups['saves/' + uid + '/lifetimeStardust'] = Math.max(sv.lifetimeStardust || 0, nst); afterL = { stardust: nst }; }
            else if (action === 'setMult') { var m = M.clampNum(valueRaw, 0.01, 1e6, 1); ups['saves/' + uid + '/personalGlobalMult'] = m; afterL = { personalGlobalMult: m }; }
            else if (action === 'giftDrop') { var gid = 'adm-' + tnow.toString(36) + '-' + i; ups['saves/' + uid + '/giftTree/gifts/' + gid] = { from: String(A.user.email || 'admin').slice(0, 40), at: tnow, opened: false, value: 5, emoji: '🎁' }; afterL = { gift: gid }; }
            else if (action === 'clearFlags') { ups['saves/' + uid + '/meta/flags'] = ''; afterL = { flags: '' }; }
            ups['saves/' + uid + '/updatedAt'] = tnow;
          }
          // snapshot + per-target audit log (atomic with the save write)
          if (sv) { var snapId = 'snap-' + tnow.toString(36) + '-' + i; ups['saveSnapshots/' + uid + '/' + snapId] = { id: snapId, reason: 'bulk-' + action, createdAt: tnow, createdBy: A.user.uid, data: JSON.stringify(sv).slice(0, 60000), deleted: false }; }
          var lg = logRec('bulk.' + action + '.target', 'saves/' + uid, beforeL, afterL, '', uid); ups['adminLogs/' + lg.key] = lg.rec;
          await S.update(ups);
          n++;
        } catch (e) { fails++; console.warn('bulk fail', uid, e); }
      }
      await logAdmin('bulk.' + action, 'bulk:' + targets.length + ' users', null, { action: action, value: valueRaw, applied: n, failed: fails }, '');
      toast('Bulk ' + action + ': ' + n + ' applied' + (fails ? ', ' + fails + ' failed' : ''), fails ? 'err' : 'ok', 3600);
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
     5) LIVE WATCH & ANTI-CHEAT
     ══════════════════════════════════════════════════════════════════════ */
  function renderSessions() {
    var saves = A.data.saves || {};
    var rows = Object.keys(saves).map(function (uid) { var s = saves[uid] || {}; return '<tr><td>' + esc(unameOf(uid)) + '<div class="muted" style="font-size:11px">' + esc(uid) + '</div></td>' +
      '<td class="num">' + f(s.score) + '</td><td class="num">' + f(s.manualCPSBase) + '</td><td class="num">' + f(s.autoCPSBase) + '</td><td>' + esc(s.currentUniverse || 'home') + '</td><td>' + esc((s.themes && s.themes.equipped) || 'default') + '</td>' +
      '<td class="num">' + (s.lastClickDelta || 0) + ' ms</td><td>' + esc(s.ip || '—') + '</td><td>' + esc((s.device && s.device.platform) || '—') + '</td><td>' + ago(s.lastSavedAt) + '</td><td>' + ago(s.lastActiveAt) + ' ' + ((now() - (s.lastActiveAt || 0)) < 300000 ? '<span class="pill ok">online</span>' : '') + '</td></tr>'; }).join('');
    return '<h2 class="secTitle">📡 Live Player Sessions <span class="muted" style="font-size:13px;font-weight:400">— from <code>saves/*</code> (updated every save interval)</span></h2>' +
      '<div class="tableWrap"><table class="tbl" id="liveTable"><thead><tr><th>Player</th><th class="num">Score</th><th class="num">Manual CPS</th><th class="num">Auto CPS</th><th>Universe</th><th>Theme</th><th class="num">Last click Δ</th><th>IP</th><th>Device</th><th>Last saved</th><th>Active</th></tr></thead><tbody>' + (rows || '<tr><td colspan="11" class="muted">No saves yet.</td></tr>') + '</tbody></table></div>';
  }
  function acThresholds() { var ac = (A.data.economy && A.data.economy.anticheat) || {}; return { maxCps: ac.maxCps || 40, maxBurst: ac.maxBurst || 60, autoFlag: ac.autoFlag !== false, autoQuarantine: ac.autoQuarantine === true }; }

  function computeFlags() {
    var th = acThresholds(); var out = []; var saves = A.data.saves || {};
    Object.keys(saves).forEach(function (uid) {
      var s = saves[uid] || {}; if (!s || (A.data.userModeration || {})[uid] && A.data.userModeration[uid].trusted === true) return;
      var reasons = [];
      if ((s.peakManualCPS || 0) > th.maxCps) reasons.push('impossible CPS: peak ' + s.peakManualCPS + ' > ' + th.maxCps);
      if ((s.best10sBurstCPS || 0) > th.maxBurst) reasons.push('burst CPS ' + s.best10sBurstCPS.toFixed(1) + ' > ' + th.maxBurst);
      if (((s.meta && s.meta.flags) || '').indexOf('robotic') >= 0) reasons.push('robotic interval variance');
      if ((s.lastActiveAt || 0) > now() + 300000) reasons.push('clock skew: lastActiveAt in the future');
      if ((s.lastClickDelta || 0) > 0 && s.lastClickDelta < 8) reasons.push('last click delta ' + s.lastClickDelta + ' ms');
      if (reasons.length) out.push({ uid: uid, name: unameOf(uid), reasons: reasons, save: s });
    });
    return out;
  }
  function renderFlags() {
    var th = acThresholds(); var flags = computeFlags();
    var rows = flags.map(function (fl) { return '<tr><td>' + esc(fl.name) + '<div class="muted" style="font-size:11px">' + esc(fl.uid) + '</div></td><td>' + fl.reasons.map(function (r) { return '<span class="pill danger" style="margin:1px">' + esc(r) + '</span>'; }).join(' ') + '</td><td class="num">' + f(fl.save.score) + '</td>' +
      '<td><button class="btn small btn-ok" data-flag-clean="' + esc(fl.uid) + '">Mark Clean</button> <button class="btn small btn-danger" data-flag-strip="' + esc(fl.uid) + '">Strip Flagged Score</button> <button class="btn small" data-flag-split="' + esc(fl.uid) + '">Reset PB Split</button> <button class="btn small" data-flag-dq="' + esc(fl.uid) + '">Exclude Leaderboard</button> <button class="btn small" data-flag-to="' + esc(fl.uid) + '">Timeout 1h</button> <button class="btn small btn-danger" data-flag-ban="' + esc(fl.uid) + '">Ban</button></td></tr>'; }).join('');
    return '<h2 class="secTitle">🚩 Auto-Flag Engine · Review Queue <span class="pill ' + (flags.length ? 'danger' : 'ok') + '">' + flags.length + ' flagged</span></h2>' +
      '<div class="card"><div class="inline"><div class="field"><label>Max peak manual CPS</label><input type="number" id="acMaxCps" value="' + th.maxCps + '" style="width:110px"></div>' +
      '<div class="field"><label>Max 10s burst CPS</label><input type="number" id="acMaxBurst" value="' + th.maxBurst + '" style="width:110px"></div>' +
      '<label class="chk"><input type="checkbox" id="acAutoFlag"' + (th.autoFlag ? ' checked' : '') + '> auto-flag engine</label>' +
      '<label class="chk"><input type="checkbox" id="acAutoQuarantine"' + (th.autoQuarantine ? ' checked' : '') + '> auto-quarantine (DQ on flag)</label>' +
      '<button class="btn btn-primary" id="btnSaveAnticheat">Save thresholds</button></div></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl" id="flagQueue"><thead><tr><th>Player</th><th>Reasons</th><th class="num">Score</th><th>Actions</th></tr></thead><tbody>' + (rows || '<tr><td colspan="4" class="muted">Queue is clean. ✅</td></tr>') + '</tbody></table></div>';
  }
  async function saveAnticheat() {
    var e = economyBase(); e.anticheat = { maxCps: M.clampNum($('acMaxCps').value, 1, 1000, 40), maxBurst: M.clampNum($('acMaxBurst').value, 1, 1000, 60), autoFlag: $('acAutoFlag').checked, autoQuarantine: $('acAutoQuarantine').checked }; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.anticheat', 'economy/anticheat', null, e.anticheat); A.dropDirtyOnce = true; toast('Anti-cheat thresholds saved', 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function flagAction(uid, action) {
    var sv = saveOf(uid); if (!sv) return;
    try {
      if (action === 'clean') { await S.update({ ['saves/' + uid + '/meta/flags']: '', ['saves/' + uid + '/peakManualCPS']: Math.min(sv.peakManualCPS || 0, 15), ['saves/' + uid + '/best10sBurstCPS']: Math.min(sv.best10sBurstCPS || 0, 12), ['saves/' + uid + '/updatedAt']: now() }); await logAdmin('anticheat.clean', 'saves/' + uid, { flags: (sv.meta || {}).flags }, { flags: '' }, '', uid); }
      else if (action === 'strip') { var cap = M.clampNum(sv.autoCPSBase * 86400 + sv.manualCPSBase * 300, 0, 1e300, 0); var ns = M.normalizeState(JSON.parse(JSON.stringify(sv))); ns.score = Math.min(ns.score, cap); ns.lifetimeScore = Math.min(ns.lifetimeScore, cap); ns.peakManualCPS = 0; ns.best10sBurstCPS = 0; ns.meta.flags = ''; ns.updatedAt = now(); await saveSelectedUserState(uid, ns, 'anticheat.strip', 'stripped flagged score to ' + f(cap)); }
      else if (action === 'split') { var oldSp = sv.splits || {}; var zeroed = {}; Object.keys(oldSp).forEach(function (k) { zeroed[k] = 0; }); await S.update({ ['saves/' + uid + '/splits']: zeroed, ['saves/' + uid + '/pbScore']: 0, ['saves/' + uid + '/updatedAt']: now() }); await logAdmin('anticheat.resetsplit', 'saves/' + uid + '/splits', oldSp, zeroed, '', uid); }
      else if (action === 'dq') { var b = Object.assign({ uid: uid, name: unameOf(uid).slice(0, 30), score: sv.lifetimeScore || 0, lifetimeScore: sv.lifetimeScore || 0, manualCPS: sv.manualCPSBase || 0, autoCPS: sv.autoCPSBase || 0, stardust: sv.stardust || 0, updatedAt: now(), hidden: false, pinned: false, flagged: false }, (A.data.leaderboard || {})[uid] || {}, { dq: true, reason: 'flagged by anti-cheat' }); await S.set('leaderboard/' + uid, b); await logAdmin('anticheat.dq', 'leaderboard/' + uid, null, { dq: true }, '', uid); }
      else if (action === 'timeout') { await moderate(uid, { timeoutUntil: now() + 3600000, timeoutReason: 'flagged by anti-cheat' }); }
      else if (action === 'ban') { await moderate(uid, { banned: true, bannedAt: now(), bannedBy: A.user.uid, banReason: 'flagged by anti-cheat', timeoutUntil: 0 }); }
      toast('Flag action "' + action + '" applied to ' + unameOf(uid), 'ok');
    } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  function renderFingerprint() {
    var saves = A.data.saves || {}; var groups = {};
    Object.keys(saves).forEach(function (uid) { var s = saves[uid] || {}; var key = (s.ip || 'no-ip') + '|' + ((s.device && s.device.platform) || 'web'); (groups[key] = groups[key] || []).push({ uid: uid, name: unameOf(uid), score: s.lifetimeScore || 0, ip: s.ip || '', ua: (s.device && s.device.ua) || '' }); });
    var rows = Object.keys(groups).map(function (k) { var parts = k.split('|'); return '<tr><td>' + esc(parts[0]) + '</td><td>' + esc(parts[1]) + '</td><td>' + groups[k].map(function (g) { return '<span class="pill">' + esc(g.name) + ' (' + esc(g.uid) + ')</span>'; }).join(' ') + '</td><td>' + (groups[k].length > 1 ? '<span class="pill danger">shared fingerprint (' + groups[k].length + ')</span>' : '—') + '</td><td>' + esc((groups[k][0].ua || '').slice(0, 80)) + '</td></tr>'; }).join('');
    var tb = Object.keys(A.data.ipBans || {}).filter(function (k) { return A.data.ipBans[k] && A.data.ipBans[k].deleted !== true; }).map(function (k) { var b = A.data.ipBans[k]; return '<span class="pill danger">' + esc(b.ip) + (b.until ? ' · until ' + dt(b.until) : ' · permanent') + '</span>'; }).join(' ');
    return '<h2 class="secTitle">🔗 IP / Device Fingerprint Linker</h2><p class="muted">Groups players who share an IP + platform fingerprint (multi-account detection).</p>' +
      '<div class="tableWrap"><table class="tbl" id="fingerprintTable"><thead><tr><th>IP</th><th>Platform</th><th>Players</th><th>Link</th><th>UA</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="muted">No device data yet.</td></tr>') + '</tbody></table></div>' +
      '<div class="card" style="margin-top:10px"><b>Active IP bans:</b> ' + (tb || '<span class="muted">none</span>') + '</div>';
  }
  function renderLeaderboard() {
    var lb = A.data.leaderboard || {};
    var rows = Object.keys(lb).map(function (uid) { var e = lb[uid] || {}; return '<tr><td>' + esc(e.name || unameOf(uid)) + '<div class="muted" style="font-size:11px">' + esc(uid) + '</div></td><td class="num">' + f(e.score) + '</td><td class="num">' + f(e.lifetimeScore) + '</td><td>' + ago(e.updatedAt) + '</td>' +
      '<td>' + (e.hidden ? '<span class="pill warn">hidden</span> ' : '') + (e.dq ? '<span class="pill danger">DQ</span> ' : '') + (e.pinned ? '<span class="pill info">📌 pinned</span> ' : '') + (e.flagged ? '<span class="pill danger">flagged</span>' : '') + (!e.hidden && !e.dq && !e.flagged && !e.pinned ? '<span class="pill ok">visible</span>' : '') + '</td>' +
      '<td><button class="btn small" data-lb-hide="' + esc(uid) + '">Hide</button> <button class="btn small" data-lb-restore="' + esc(uid) + '">Restore</button> <button class="btn small btn-danger" data-lb-dq="' + esc(uid) + '">DQ</button> <button class="btn small btn-gold" data-lb-pin="' + esc(uid) + '">Pin official</button></td></tr>'; }).join('');
    return '<h2 class="secTitle">🏆 Leaderboard Manager</h2><div class="tableWrap"><table class="tbl" id="lbTable"><thead><tr><th>Player</th><th class="num">Score</th><th class="num">Lifetime</th><th>Updated</th><th>State</th><th>Actions</th></tr></thead><tbody>' + (rows || '<tr><td colspan="6" class="muted">Leaderboard is empty.</td></tr>') + '</tbody></table></div>';
  }
  async function lbAction(uid, action) {
    var e = (A.data.leaderboard || {})[uid] || { uid: uid, name: unameOf(uid).slice(0, 30), score: (saveOf(uid) || {}).lifetimeScore || 0, lifetimeScore: (saveOf(uid) || {}).lifetimeScore || 0, manualCPS: 0, autoCPS: 0, stardust: 0, updatedAt: now() };
    var next = Object.assign({}, e, { updatedAt: now() });
    if (action === 'hide') next.hidden = true; else if (action === 'restore') { next.hidden = false; next.dq = false; next.flagged = false; next.reason = ''; } else if (action === 'dq') next.dq = true; else if (action === 'pin') { next.pinned = !e.pinned; }
    try { await S.set('leaderboard/' + uid, next); await logAdmin('leaderboard.' + action, 'leaderboard/' + uid, { hidden: e.hidden, dq: e.dq, pinned: e.pinned }, { hidden: next.hidden, dq: next.dq, pinned: next.pinned }, '', uid); toast('Leaderboard: ' + action + ' → ' + unameOf(uid), 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }

  /* ══════════════════════════════════════════════════════════════════════
     6) MODERATION / PERMISSIONS / TASKS / LOGS / BACKUP / EXTRAS
     ══════════════════════════════════════════════════════════════════════ */
  function modBase(uid) {
    var m = Object.assign({ banned: false, bannedAt: 0, bannedBy: '', banReason: '', banUntil: 0, timeoutUntil: 0, timeoutAt: 0, timeoutBy: '', timeoutReason: '', shadowBan: false, giftLocked: false, socialLocked: false, slowModeCps: 0, trusted: false, flags: '', restrictions: { disableAutoSave: false, lockShop: false, lockThemes: false, lockExport: false, spectator: false } }, (A.data.userModeration || {})[uid] || {});
    m.updatedAt = now(); m.updatedBy = A.user.uid; return m;
  }
  async function moderate(uid, patch, label) {
    var before = (A.data.userModeration || {})[uid] || null; var next = Object.assign(modBase(uid), patch);
    // fill audit fields
    if (patch.banned === true) { next.bannedAt = now(); next.bannedBy = A.user.uid; }
    if (patch.timeoutUntil && patch.timeoutUntil > now() && !before || (patch.timeoutUntil > now() && (!before || before.timeoutUntil !== patch.timeoutUntil))) { next.timeoutAt = now(); next.timeoutBy = A.user.uid; }
    try { await S.set('userModeration/' + uid, next); await logAdmin('moderation.' + (label || 'update'), 'userModeration/' + uid, before ? { banned: before.banned, timeoutUntil: before.timeoutUntil, shadowBan: before.shadowBan, giftLocked: before.giftLocked, socialLocked: before.socialLocked } : null, { banned: next.banned, timeoutUntil: next.timeoutUntil, shadowBan: next.shadowBan, giftLocked: next.giftLocked, socialLocked: next.socialLocked }, '', uid); return true; }
    catch (e) { toast('Failed: ' + (e.code || e.message), 'err', 3600); return false; }
  }
  function renderModeration() {
    var uid = A.selectedUid || '';
    var userOpts = '<option value="">— select user —</option>' + usersArr().map(function (u) { return '<option value="' + esc(u.uid) + '"' + (u.uid === uid ? ' selected' : '') + '>' + esc((u.displayName || '') + ' · ' + (u.email || '') + ' (' + u.uid + ')') + '</option>'; }).join('');
    var mod = uid ? modBase(uid) : {};
    var isAdminTarget = uid && roleOf(uid) === 'admin';
    var uidRows = Object.keys(A.data.userModeration || {}).map(function (k) { var m = A.data.userModeration[k]; if (!m) return ''; return '<tr><td>' + esc(unameOf(k)) + '<div class="muted" style="font-size:11px">' + esc(k) + '</div></td><td>' + (m.banned ? '<span class="pill danger">banned</span>' : '') + ' ' + (m.timeoutUntil > now() ? '<span class="pill warn">timeout ' + Big.fmtClock(m.timeoutUntil - now()) + '</span>' : '') + ' ' + (m.shadowBan ? '<span class="pill warn">shadow</span>' : '') + ' ' + (m.giftLocked ? '<span class="pill">gift lock</span>' : '') + ' ' + (m.socialLocked ? '<span class="pill">social lock</span>' : '') + ' ' + (m.trusted ? '<span class="pill ok">trusted</span>' : '') + '</td><td>' + dt(m.updatedAt) + '</td></tr>'; }).join('');
    var ipRows = Object.keys(A.data.ipBans || {}).map(function (k) { var b = A.data.ipBans[k]; if (!b || b.deleted === true) return ''; return '<tr><td>' + esc(b.ip) + '</td><td>' + (b.banned ? '<span class="pill danger">banned</span>' : '<span class="pill">lifted</span>') + '</td><td>' + (b.until ? dt(b.until) : 'permanent') + '</td><td>' + esc(b.reason || '') + '</td><td><button class="btn small btn-ok" data-ip-lift="' + esc(k) + '">Lift (soft)</button></td></tr>'; }).join('');
    return '<h2 class="secTitle">🚫 Moderation — UID Bans &amp; IP Bans</h2><div class="grid cols-2">' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">UID moderation</h3><div class="field"><label>Target user</label><select id="modUID">' + userOpts + '</select></div>' +
      (isAdminTarget ? '<p class="msg">🛡️ Anti-lockout guard: this target is an <b>admin</b> — ban / timeout / wipe are blocked by rules and UI.</p>' : '') +
      '<div class="field"><label>Ban reason</label><input type="text" id="modBanReason" maxlength="200" value="' + esc(mod.banReason || '') + '"></div>' +
      '<div class="rowBtns"><button class="btn btn-danger" id="btnBanUID"' + (isAdminTarget ? ' disabled' : '') + '>🚫 Ban UID</button><button class="btn btn-ok" id="btnUnbanUID">Unban</button></div>' +
      '<div class="inline" style="margin-top:8px"><div class="field"><label>Timeout (minutes)</label><input type="number" id="modTimeoutMin" value="60" min="1" max="100000"></div><div class="field"><label>Reason</label><input type="text" id="modTimeoutReason" maxlength="200"></div><button class="btn" id="btnTimeoutUID"' + (isAdminTarget ? ' disabled' : '') + '>⏱️ Timeout</button><button class="btn" id="btnClearTimeout">Clear timeout</button></div>' +
      '<h4 class="subSub">Modes</h4><div style="display:flex;gap:12px;flex-wrap:wrap"><label class="chk"><input type="checkbox" id="chkShadowBan"' + (mod.shadowBan ? ' checked' : '') + '> Shadow-Ban (excluded from public views)</label>' +
      '<label class="chk"><input type="checkbox" id="chkGiftLocked"' + (mod.giftLocked ? ' checked' : '') + '> Gift Lock</label><label class="chk"><input type="checkbox" id="chkSocialLocked"' + (mod.socialLocked ? ' checked' : '') + '> Social Lock</label>' +
      '<label class="chk"><input type="checkbox" id="chkTrusted"' + (mod.trusted ? ' checked' : '') + '> Trusted (whitelist — never flagged)</label></div>' +
      '<div class="inline" style="margin-top:8px"><div class="field"><label>Silent rate-limit — Slow Mode max CPS cap (0 = off)</label><input type="number" id="modSlowCps" value="' + (mod.slowModeCps || 0) + '" min="0" max="1000"></div><button class="btn" id="btnSaveModFlags">Save moderation flags</button></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">IP bans</h3><p class="muted" style="font-size:12px;margin-top:0">IP bans are stored under <code>ipBans/&lt;ip-with-dashes&gt;</code> for admin reference (rules keep ipBans admin-only, so game clients do not read or enforce this list).</p><div class="inline"><div class="field"><label>IP address</label><input type="text" id="ipInput" placeholder="203.0.113.7"></div><div class="field"><label>Minutes (0 = permanent)</label><input type="number" id="ipMinutes" value="1440" min="0"></div><div class="field"><label>Reason</label><input type="text" id="ipReason" maxlength="200"></div><button class="btn btn-danger" id="btnBanIP">Ban IP</button></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl"><thead><tr><th>IP</th><th>State</th><th>Until</th><th>Reason</th><th></th></tr></thead><tbody>' + (ipRows || '<tr><td colspan="5" class="muted">No IP bans.</td></tr>') + '</tbody></table></div>' +
      '<h4 class="subSub">Moderated users</h4><div class="tableWrap" style="max-height:240px"><table class="tbl"><thead><tr><th>User</th><th>State</th><th>Updated</th></tr></thead><tbody>' + (uidRows || '<tr><td colspan="3" class="muted">None.</td></tr>') + '</tbody></table></div></div></div>';
  }
  async function banIP() {
    var ip = ($('ipInput').value || '').trim(); if (!/^[0-9a-fA-F:.]+$/.test(ip)) { toast('Invalid IP', 'err'); return; }
    var key = ip.replace(/\./g, '-'); var mins = Number($('ipMinutes').value) || 0;
    var rec = { ip: ip, banned: true, until: mins > 0 ? now() + mins * 60000 : 0, reason: ($('ipReason').value || '').slice(0, 200), at: now(), by: A.user.uid, deleted: false };
    try { await S.set('ipBans/' + key, rec); await logAdmin('ipban.add', 'ipBans/' + key, null, { ip: ip, until: rec.until }, '', ''); A.dropDirtyOnce = true; toast('IP banned: ' + ip, 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function liftIP(key) {
    var b = (A.data.ipBans || {})[key]; if (!b) return;
    try { await S.set('ipBans/' + key, Object.assign({}, b, { banned: false, deleted: true, at: now(), by: A.user.uid })); await logAdmin('ipban.lift', 'ipBans/' + key, { banned: true }, { banned: false, deleted: true }); toast('IP ban lifted', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function saveModFlags() {
    var uid = $('modUID') ? $('modUID').value : ''; if (!uid) { toast('Pick a user', 'err'); return; }
    var ok = await moderate(uid, { shadowBan: $('chkShadowBan').checked, giftLocked: $('chkGiftLocked').checked, socialLocked: $('chkSocialLocked').checked, trusted: $('chkTrusted').checked, slowModeCps: M.clampNum($('modSlowCps').value, 0, 1000, 0) }, 'flags');
    if (ok) { A.dropDirtyOnce = true; toast('Moderation flags saved', 'ok'); }
  }

  function renderPermissions() {
    var p = A.data.permissions || null;
    var matrix = { admin: {}, subadmin: {}, user: {} };
    ['admin', 'subadmin', 'user'].forEach(function (r) { PERM_KEYS.forEach(function (k) { matrix[r][k] = p && p[r] ? p[r][k] === true : false; }); });
    var rows = PERM_KEYS.map(function (k) {
      return '<tr><td><code>' + k + '</code></td>' + ['admin', 'subadmin', 'user'].map(function (r) { return '<td style="text-align:center"><input type="checkbox" data-perm-role="' + r + '" data-perm-key="' + k + '"' + (matrix[r][k] ? ' checked' : '') + '></td>'; }).join('') + '</tr>';
    }).join('');
    return '<h2 class="secTitle">🔐 Permission Matrix <span class="muted" style="font-size:12.5px;font-weight:400">admin &gt; subadmin &gt; user · saving requires re-auth</span></h2>' +
      '<div class="card"><p class="muted" style="font-size:12.5px">Sub-admin defaults to <b>all false</b>. Note: database rules give <b>zero</b> admin-path access to subadmin / user regardless of these flags (defence in depth) — the matrix documents intent and future delegation.</p>' +
      '<div class="rowBtns"><button class="btn small" id="btnPermSubOff">Subadmin: all OFF (default)</button><button class="btn small" id="btnPermSubOn">Subadmin: all ON</button><button class="btn small" id="btnPermAdminAll">Admin: all ON</button><button class="btn btn-primary" id="btnSavePermissions">💾 Save permissions (re-auth)</button></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl" id="permTable"><thead><tr><th>Permission key</th><th style="text-align:center">admin</th><th style="text-align:center">subadmin</th><th style="text-align:center">user</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }
  function setPermChecks(role, val) { Array.prototype.forEach.call(document.querySelectorAll('[data-perm-role="' + role + '"]'), function (el) { el.checked = val; }); }
  async function savePermissions() {
    var matrix = { admin: {}, subadmin: {}, user: {} };
    Array.prototype.forEach.call(document.querySelectorAll('[data-perm-role]'), function (el) { matrix[el.getAttribute('data-perm-role')][el.getAttribute('data-perm-key')] = !!el.checked; });
    await withReauth('Save permission matrix', async function () {
      var before = A.data.permissions || null;
      try { await S.set('permissions', matrix); await logAdmin('permissions.save', 'permissions', before, matrix); A.dropDirtyOnce = true; toast('Permission matrix saved', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    });
  }

  function renderTaskManager() {
    var cts = Object.keys(A.data.customTasks || {}).map(function (k) { return Object.assign({}, A.data.customTasks[k] || {}, { _id: k }); }).filter(function (t) { return t && t.deleted !== true; });
    var rows = cts.map(function (t) {
      return '<tr><td>' + esc(t.icon || '') + ' ' + esc(t.name) + '<div class="muted" style="font-size:11px">' + esc(t.id) + ' · ' + esc(t.kind) + '</div></td><td class="num">' + f(t.target) + '</td><td>' + esc(t.rewardType) + ' ' + f(t.rewardValue) + '</td>' +
        '<td>' + (t.active ? '<span class="pill ok">active</span>' : '<span class="pill">inactive</span>') + (t.verifiedUid ? ' <span class="pill info">verified: ' + esc(unameOf(t.verifiedUid)) + ' @ ' + f(t.verifiedScore) + '</span>' : '') + '</td>' +
        '<td><button class="btn small" data-ct-toggle="' + esc(t._id) + '">' + (t.active ? 'Disable' : 'Enable') + '</button> ' + (t.kind === 'tournament' ? '<button class="btn small btn-gold" data-ct-verify="' + esc(t._id) + '">Verify result…</button> ' : '') + '<button class="btn small btn-danger" data-ct-retire="' + esc(t._id) + '">Retire</button></td></tr>';
    }).join('');
    var staticRows = window.TASKS.map(function (tk) { return '<tr><td>' + tk.icon + ' ' + esc(tk.en) + '</td><td>' + esc(tk.category) + '</td><td>' + esc(tk.goalType) + ' ' + f(tk.goalValue) + '</td><td>' + esc(rewardTxt(tk.rewardType, tk.rewardValue)) + '</td></tr>'; }).join('');
    return '<h2 class="secTitle">📜 Task &amp; Tournament Manager</h2><div class="grid cols-2">' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Create admin task (<code>customTasks</code>)</h3>' +
      '<div class="inline"><div class="field" style="flex:0 0 60px"><label>Icon</label><input type="text" id="ctIcon" value="🏁" maxlength="8" style="width:52px"></div><div class="field" style="flex:1"><label>Name</label><input type="text" id="ctName" maxlength="60"></div><div class="field"><label>Kind</label><select id="ctKind"><option value="custom">custom</option><option value="tournament">tournament</option></select></div></div>' +
      '<div class="field"><label>Description</label><input type="text" id="ctDesc" maxlength="200"></div>' +
      '<div class="inline"><div class="field"><label>Target score</label><input type="text" id="ctTarget" value="1000000"></div><div class="field"><label>Reward type</label><select id="ctRewardType"><option>score</option><option>stardust</option><option>eventCurrency</option><option>cps_bonus</option></select></div><div class="field"><label>Reward value</label><input type="text" id="ctRewardVal" value="10000"></div></div>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnCreateTask">Create task</button></div>' +
      '<div class="tableWrap" style="margin-top:10px;max-height:260px"><table class="tbl"><thead><tr><th>Task</th><th class="num">Target</th><th>Reward</th><th>State</th><th>Actions</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="muted">No admin tasks yet.</td></tr>') + '</tbody></table></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Built-in tasks (code-defined, read-only reference)</h3><div class="tableWrap" style="max-height:420px"><table class="tbl"><thead><tr><th>Task</th><th>Category</th><th>Goal</th><th>Reward</th></tr></thead><tbody>' + staticRows + '</tbody></table></div></div></div>';
  }
  function rewardTxt(type, value) { if (type === 'score') return '+' + f(value) + ' pts'; if (type === 'stardust') return '+' + f(value) + ' ✨'; if (type === 'eventCurrency') return '+' + value + ' 🍬'; if (type === 'cps_bonus') return '+' + Math.round(value * 100) + '% CPS'; if (type === 'theme') return 'theme'; return String(value); }
  async function createCustomTask() {
    var name = $('ctName').value.trim(); if (!name) { toast('Name required', 'err'); return; }
    var id = 'task-' + now().toString(36); var kind = $('ctKind').value; var target = M.clampNum($('ctTarget').value, 0, 1e300, 0); var rv = M.clampNum($('ctRewardVal').value, 0, 1e12, 0);
    if ($('ctRewardType').value === 'cps_bonus') rv = Math.min(rv, 1); // fraction
    var rec = { id: id, name: name.slice(0, 60), description: ($('ctDesc').value || '').slice(0, 200), icon: ($('ctIcon').value || '🏁').slice(0, 8), kind: kind, target: target, rewardType: $('ctRewardType').value, rewardValue: rv, active: true, updatedAt: now(), updatedBy: A.user.uid, deleted: false };
    try { await S.set('customTasks/' + id, rec); await logAdmin('task.create', 'customTasks/' + id, null, { name: rec.name, kind: kind, target: target }, '', ''); A.dropDirtyOnce = true; toast('Task created: ' + rec.name, 'ok'); $('ctName').value = ''; } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function ctAction(id, action) {
    var t = (A.data.customTasks || {})[id]; if (!t) return; var next = Object.assign({}, t, { updatedAt: now(), updatedBy: A.user.uid }); delete next._id;
    if (action === 'toggle') next.active = !t.active; else if (action === 'retire') { next.active = false; next.deleted = true; }
    else if (action === 'verify') {
      var uid = prompt('Verify tournament result for which UID? (verified score will be their lifetime score)'); if (!uid) return;
      var sv = saveOf(uid) || {}; next.verifiedUid = uid; next.verifiedScore = sv.lifetimeScore || 0; next.verifiedAt = now(); next.kind = 'tournament';
    }
    try { await S.set('customTasks/' + id, next); await logAdmin('task.' + action, 'customTasks/' + id, null, { active: next.active, deleted: next.deleted, verifiedUid: next.verifiedUid || '' }, '', ''); toast('Task updated', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }

  function renderAudit() {
    var logs = Object.keys(A.data.adminLogs || {}).map(function (k) { return Object.assign({}, A.data.adminLogs[k] || {}, { _key: k }); }).filter(Boolean).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    if (A.auditSearch) { var q = A.auditSearch.toLowerCase(); logs = logs.filter(function (l) { return ((l.action || '') + ' ' + (l.actorEmail || '') + ' ' + (l.target || '') + ' ' + (l.note || '')).toLowerCase().indexOf(q) >= 0; }); }
    var rows = logs.slice(0, 120).map(function (l) {
      var open = !!A.openDiffs[l._key];
      return '<div class="auditRow" data-log="' + esc(l._key) + '"><div class="aHead"><span class="pill">' + dt(l.at) + '</span><span class="aAction">' + esc(l.action) + '</span><span class="muted">by ' + esc(l.actorEmail || l.actorUid) + ' (' + esc(l.actorRole) + ')</span><span class="muted">→ ' + esc(l.target || '') + '</span>' +
        (l.note ? '<span class="pill info">' + esc(l.note) + '</span>' : '') +
        '<span style="margin-left:auto"><button class="btn small" data-audit-diff="' + esc(l._key) + '">' + (open ? 'Hide diff' : 'View before → after diff') + '</button></span></div>' +
        (open ? '<div class="aBody"><div class="diffBox"><div class="diffBefore"><b>BEFORE</b>\n' + esc(prettyJson(l.before)) + '</div><div class="diffAfter"><b>AFTER</b>\n' + esc(prettyJson(l.after)) + '</div></div></div>' : '') + '</div>';
    }).join('');
    // NOTE: append-only. There is intentionally NO rollback button (feature 10-3 excluded).
    return '<h2 class="secTitle">📋 Audit Logs — <code>adminLogs</code> <span class="pill ok">append-only</span></h2>' +
      '<div class="card"><div class="inline"><div class="field" style="min-width:240px"><label>Search</label><input type="text" id="auditSearch" value="' + esc(A.auditSearch) + '" placeholder="action / actor / target / note"></div>' +
      '<button class="btn" id="btnAuditCsv">⬇ Export CSV</button><span class="muted" style="font-size:12.5px">Sequential before → after diff viewer. Entries are permanent: append-only, never overwritten or deleted.</span></div></div>' +
      '<div id="auditTable" style="margin-top:10px">' + (rows || '<p class="muted">No audit entries yet.</p>') + '</div>';
  }
  function prettyJson(s) { if (s === undefined || s === null || s === '') return '—'; try { return JSON.stringify(JSON.parse(s), null, 1); } catch (e) { return String(s); } }
  function exportAuditCsv() {
    var logs = Object.keys(A.data.adminLogs || {}).map(function (k) { return A.data.adminLogs[k]; }).filter(Boolean).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return downloadCsv('clicker-adminlogs.csv', ['at', 'action', 'actorUid', 'actorEmail', 'actorRole', 'target', 'targetUid', 'before', 'after', 'note'], logs.map(function (l) { return [l.at ? new Date(l.at).toISOString() : '', l.action, l.actorUid, l.actorEmail, l.actorRole, l.target, l.targetUid || '', l.before, l.after, l.note || '']; }));
  }
  function renderAccess() {
    var logs = Object.keys(A.data.accessLogs || {}).map(function (k) { return Object.assign({}, A.data.accessLogs[k] || {}, { _key: k }); }).filter(Boolean).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    if (A.accessSearch) { var q = A.accessSearch.toLowerCase(); logs = logs.filter(function (l) { return ((l.type || '') + ' ' + (l.actorEmail || '') + ' ' + (l.detail || '') + ' ' + (l.ip || '')).toLowerCase().indexOf(q) >= 0; }); }
    var rows = logs.slice(0, 150).map(function (l) { return '<tr><td>' + dt(l.at) + '</td><td>' + esc(l.actorEmail || l.actorUid) + '</td><td>' + esc(l.actorRole) + '</td><td><span class="pill ' + (/fail|denied|ban/.test(l.type) ? 'danger' : '') + '">' + esc(l.type) + '</span></td><td>' + esc(l.detail || '') + '</td><td>' + esc(l.ip || '') + '</td><td>' + esc(l.device || '') + '</td></tr>'; }).join('');
    return '<h2 class="secTitle">📈 Access &amp; Anti-Cheat Logs — <code>accessLogs</code> <span class="pill ok">append-only</span></h2>' +
      '<div class="card"><div class="inline"><div class="field" style="min-width:240px"><label>Search</label><input type="text" id="accessSearch" value="' + esc(A.accessSearch) + '" placeholder="type / email / detail / ip"></div><button class="btn" id="btnAccessCsv">⬇ Export CSV</button></div></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl" id="accessTable"><thead><tr><th>When</th><th>User</th><th>Role</th><th>Type</th><th>Detail</th><th>IP</th><th>Device</th></tr></thead><tbody>' + (rows || '<tr><td colspan="7" class="muted">No access log entries.</td></tr>') + '</tbody></table></div>';
  }
  function exportAccessCsv() {
    var logs = Object.keys(A.data.accessLogs || {}).map(function (k) { return A.data.accessLogs[k]; }).filter(Boolean).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return downloadCsv('clicker-accesslogs.csv', ['at', 'type', 'actorUid', 'actorEmail', 'actorRole', 'detail', 'ip', 'device'], logs.map(function (l) { return [l.at ? new Date(l.at).toISOString() : '', l.type, l.actorUid, l.actorEmail, l.actorRole, l.detail, l.ip || '', l.device || '']; }));
  }

  function renderBackup() {
    var macros = Object.keys(A.data.macros || {}).map(function (k) { return Object.assign({}, A.data.macros[k] || {}, { _id: k }); }).filter(function (m) { return m && m.deleted !== true; });
    var snaps = []; Object.keys(A.data.saveSnapshots || {}).forEach(function (uid) { Object.keys(A.data.saveSnapshots[uid] || {}).forEach(function (sid) { var sn = A.data.saveSnapshots[uid][sid]; if (sn && sn.deleted !== true) snaps.push({ uid: uid, sid: sid, reason: sn.reason, createdAt: sn.createdAt, size: (sn.data || '').length }); }); });
    snaps.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var cfgOpts = '<option value="">— select config snapshot —</option>' + macros.filter(function (m) { return m.id && m.id.indexOf('cfg-') === 0; }).map(function (m) { return '<option value="' + esc(m._id) + '">' + esc(m.name) + ' · ' + dt(m.createdAt) + '</option>'; }).join('');
    return '<h2 class="secTitle">💾 Backup · Config Soft-Restore</h2><div class="grid cols-2">' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Full sanitized JSON backup</h3><p class="muted" style="font-size:12.5px">Exports config + catalog + moderation flags + leaderboard (no auth secrets; emails masked).</p>' +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnExportBackup">Generate backup JSON</button><button class="btn" id="btnDownloadBackup">⬇ Download .json</button></div>' +
      '<textarea id="backupOut" rows="9" readonly style="margin-top:8px;font-size:11px">' + esc(A.configSnap || '') + '</textarea>' +
      '<h4 class="subSub">Config snapshot (settings + economy)</h4><div class="rowBtns"><button class="btn btn-ok" id="btnSaveConfigSnapshot">📸 Save config snapshot</button></div>' +
      '<div class="inline" style="margin-top:8px"><div class="field" style="min-width:240px"><label>Restore config from snapshot</label><select id="restoreConfigSelect">' + cfgOpts + '</select></div><button class="btn btn-danger" id="btnRestoreConfig">Restore (re-auth)</button></div>' +
      '<p class="muted" style="font-size:12px">Soft-restore: replaces <code>settings</code> + <code>economy</code> with the snapshot values (never deletes records; a snapshot of the current config is taken first).</p></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">Save snapshots (' + snaps.length + ')</h3><div class="tableWrap" style="max-height:420px"><table class="tbl"><thead><tr><th>User</th><th>Reason</th><th>When</th><th class="num">Size</th></tr></thead><tbody>' +
      (snaps.slice(0, 80).map(function (s) { return '<tr><td>' + esc(unameOf(s.uid)) + '</td><td>' + esc(s.reason) + '</td><td>' + dt(s.createdAt) + '</td><td class="num">' + s.size + ' B</td></tr>'; }).join('') || '<tr><td colspan="4" class="muted">No snapshots yet.</td></tr>') + '</tbody></table></div></div></div>';
  }
  function sanitizeBackup() {
    var d = A.data; var emails = {}; Object.keys(d.saves || {}).forEach(function (uid) { emails[uid] = 'user-' + uid.slice(-4); });
    var usersSan = usersArr().map(function (u) { return { uid: u.uid, name: u.displayName || '', role: roleOf(u.uid), status: u.status, createdAt: u.createdAt }; });
    return JSON.stringify({ fmt: 'CLICKER_ADMIN_BACKUP', at: now(), settings: d.settings || {}, economy: d.economy || {}, permissions: d.permissions || null, roles: d.roles || {}, users: usersSan, customItems: d.customItems || {}, customTasks: d.customTasks || {}, macros: d.macros || {}, scheduledJobs: d.scheduledJobs || {}, userModeration: d.userModeration || {}, ipBans: d.ipBans || {}, leaderboard: d.leaderboard || {}, adminMemo: d.adminMemo || {} }, null, 1);
  }
  async function saveConfigSnapshot(silent) {
    var id = 'cfg-' + now().toString(36);
    var rec = { id: id, name: 'Config snapshot ' + new Date().toLocaleString(), description: 'settings + economy', data: JSON.stringify({ settings: A.data.settings || {}, economy: A.data.economy || {} }).slice(0, 60000), createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    try { await S.set('macros/' + id, rec); await logAdmin('config.snapshot', 'macros/' + id, null, { name: rec.name }); if (!silent) toast('Config snapshot saved', 'ok'); return rec; } catch (e) { if (!silent) toast('Failed: ' + (e.code || e.message), 'err'); return null; }
  }
  async function restoreConfig() {
    var id = $('restoreConfigSelect').value; var m = (A.data.macros || {})[id]; if (!m) { toast('Pick a config snapshot', 'err'); return; }
    var data; try { data = JSON.parse(m.data); } catch (e) { toast('Snapshot corrupt', 'err'); return; }
    await withReauth('Restore settings + economy from ' + m.name, async function () {
      // take a snapshot of the CURRENT config first so the restore itself can be undone
      var pre = await saveConfigSnapshot(true);
      var st = Object.assign({}, data.settings || A.data.settings || {}); var ec = Object.assign({}, data.economy || A.data.economy || {});
      st.updatedAt = now(); st.updatedBy = A.user.uid; ec.updatedAt = now(); ec.updatedBy = A.user.uid;
      var l = logRec('config.restore', 'macros/' + id, { settings: A.data.settings || {}, economy: A.data.economy || {} }, { settings: st, economy: ec }, pre ? ('pre-restore snapshot macros/' + pre.id) : '');
      try { await S.update({ settings: st, economy: ec, ['adminLogs/' + l.key]: l.rec }); A.dropDirtyOnce = true; toast('Config soft-restored from snapshot' + (pre ? ' (current config archived as ' + pre.id + ')' : ''), 'ok', 3600); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    });
  }

  function renderExtras() {
    var opts = usersArr().map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc((u.displayName || '') + ' · ' + (u.email || '') + ' (' + u.uid + ')') + '</option>'; }).join('');
    var imp = A.impersonateUid ? saveOf(A.impersonateUid) : null;
    var impHtml = '';
    if (A.impersonateUid) {
      if (!imp) impHtml = '<p class="muted">No save for this user.</p>';
      else impHtml = '<div class="grid cols-4">' + kpiCard('Score', f(imp.score), 'lifetime ' + f(imp.lifetimeScore)) + kpiCard('Auto CPS', f(imp.autoCPSBase), 'manual ' + f(imp.manualCPSBase)) + kpiCard('Stardust', f(imp.stardust), 'prestiges ' + (imp.prestiges || 0)) + kpiCard('Owned items', String(Object.keys(imp.owned || {}).length), 'epics ' + Object.keys(imp.epics || {}).length + '/9') + '</div>' +
        '<p class="muted" style="font-size:12px;margin-top:8px">READ-ONLY preview as ' + esc(unameOf(A.impersonateUid)) + ' — nothing can be changed from this view.</p>';
    }
    var rh = A.ruleHealth;
    var rhHtml = rh ? ('<div class="card" style="background:var(--bg2);margin-top:8px"><div class="kv">File: <code>database.rules.json</code><br>Size: <b>' + rh.size + '</b> bytes (limit 262,144)<br>SHA-256 (fetched): <code style="word-break:break-all">' + esc(rh.actual) + '</code><br>SHA-256 (expected in rules-hash.js): <code style="word-break:break-all">' + esc(rh.expected) + '</code><br>Match: <b style="color:' + (rh.match ? 'var(--ok)' : 'var(--danger)') + '">' + (rh.match ? '✓ MATCH' : '✗ MISMATCH — published rules differ from this build') + '</b>' +
      '<ul style="margin:6px 0 0 18px">' + rh.checks.map(function (c) { return '<li>' + (c.ok ? '✅' : '❌') + ' ' + esc(c.name) + '</li>'; }).join('') + '</ul></div>' +
      (rh.match ? '' : '<p class="muted" style="font-size:12px">If this site is served from GitHub Pages, the file in the repo matches <code>rules-hash.js</code>. A mismatch means the build and the rules file are out of sync — re-run <code>scripts/build_rules.py</code> and redeploy.</p>') + '</div>') : '<p class="muted">Run the check to fetch database.rules.json and compare its SHA-256 against rules-hash.js.</p>';
    return '<h2 class="secTitle">👑 Head-Admin Exclusive Extras</h2><div class="grid cols-2">' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">👁️ Impersonate / Preview-as-User <span class="pill">read-only</span></h3>' +
      '<div class="inline"><div class="field" style="min-width:280px"><label>Preview which user?</label><select id="impersonateUid">' + opts + '</select></div><button class="btn btn-primary" id="btnImpersonate">Preview (read-only)</button></div>' + impHtml + '</div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🧪 Custom Test Sandbox <span class="pill">no DB writes</span></h3>' +
      '<div class="inline"><div class="field"><label>Base manual CPS</label><input type="number" id="sbManual" value="10"></div><div class="field"><label>Base auto CPS</label><input type="number" id="sbAuto" value="1000"></div><div class="field"><label>Theme +%</label><input type="number" id="sbTheme" value="20"></div><div class="field"><label>Epics unlocked</label><input type="number" id="sbEpics" value="0" min="0" max="9"></div><div class="field"><label>Prestiges</label><input type="number" id="sbPrestige" value="0" min="0"></div><button class="btn btn-gold" id="btnSandbox">Simulate</button></div>' +
      '<div id="sandboxOut" class="muted" style="margin-top:8px;font-size:12.5px">' + (A.sandboxOut || 'Nothing yet.') + '</div></div>' +
      '<div class="card" style="grid-column:1/-1"><h3 class="subTitle" style="margin-top:0">🩺 Rule Health Check (SHA-256)</h3>' + rhHtml +
      '<div class="rowBtns"><button class="btn btn-primary" id="btnRuleHealth">Run rule health check</button></div></div></div>';
  }
  async function ruleHealthCheck() {
    try {
      var res = await fetch('../database.rules.json?ts=' + now(), { cache: 'no-store' });
      var text = await res.text(); var bytes = new TextEncoder().encode(text);
      var buf = await crypto.subtle.digest('SHA-256', bytes);
      var hex = Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      var expected = window.CLICKER_RULES_SHA256 || '';
      var rules; try { rules = JSON.parse(text).rules; } catch (e) { rules = null; }
      var plain = JSON.stringify(rules || {});
      var checks = [
        { name: 'rules object parses, size ' + bytes.length + ' B < 256 KiB', ok: !!rules && bytes.length < 262144 },
        { name: 'roles/{uid}.write === false (Console only)', ok: !!(rules && rules.roles && rules.roles.$uid && rules.roles.$uid['.write'] === false) },
        { name: 'no literal .write: true anywhere', ok: plain.indexOf('".write":true') < 0 },
        { name: 'root .read is ADMIN-only', ok: !!(rules && typeof rules['.read'] === 'string' && rules['.read'].indexOf("'admin'") >= 0) },
        { name: 'admin bypass expression present', ok: plain.indexOf("root.child('roles').child(auth.uid).val() === 'admin'") >= 0 },
        { name: 'saves/$uid write requires newData.exists() (soft-delete only)', ok: !!(rules && rules.saves && rules.saves.$uid && String(rules.saves.$uid['.write']).indexOf('newData.exists()') >= 0) },
        { name: 'adminLogs append-only (!data.exists())', ok: !!(rules && rules.adminLogs && rules.adminLogs.$logId && String(rules.adminLogs.$logId['.write']).indexOf('!data.exists()') >= 0) },
        { name: 'settings/saveIntervalSec bounds 10..3600', ok: />= 10\)\).*<= 3600/s.test(String(rules && rules.settings && rules.settings.saveIntervalSec && rules.settings.saveIntervalSec['.validate'])) },
        { name: 'economy/offlineMult bounds 0..100 + offlineMaxSec bounds 0..2592000', ok: />= 0\).*<= 100/s.test(String(rules && rules.economy && rules.economy.offlineMult && rules.economy.offlineMult['.validate'])) && />= 0\).*<= 2592000/s.test(String(rules && rules.economy && rules.economy.offlineMaxSec && rules.economy.offlineMaxSec['.validate'])) },
        { name: 'customItems read hides draft (mode === sale/assigned)', ok: !!(rules && rules.customItems && rules.customItems.$customId && String(rules.customItems.$customId['.read']).indexOf("'sale'") >= 0) },
        { name: 'rules-hash.js SHA-256 matches fetched file', ok: expected === hex }
      ];
      A.ruleHealth = { size: bytes.length, actual: hex, expected: expected, match: expected === hex, checks: checks };
      A.allowFocusedRender = true; queueRender();
    } catch (e) { toast('Rule health check failed: ' + e.message, 'err'); }
  }
  function runSandbox() {
    var st = M.defaultState(); var n = M.clampi($('sbEpics').value, 0, 9, 0);
    window.EPICS.slice(0, n).forEach(function (e) { st.epics[e.id] = 1; });
    st.prestiges = M.clampi($('sbPrestige').value, 0, 100000, 0);
    var manual = M.clampNum($('sbManual').value, 0, 1e15, 10), auto = M.clampNum($('sbAuto').value, 0, 1e15, 1000), themePct = M.clampNum($('sbTheme').value, 0, 1000, 0);
    st.themes.owned['admin-gold'] = true; st.themes.equipped = 'admin-gold';
    var ctx = { economy: { themeBonus: { 'admin-gold': themePct / 100 } }, custom: [], customTasks: null, now: now(), feverActive: false };
    // synthetic: emulate base cps via one owned item? computeDerived needs items; use personalGlobalMult path instead: just compose multipliers
    st.owned = {}; // no items — compute factors via derived
    var d = M.computeDerived(st, ctx);
    st.personalManualMult = 1; st.personalGlobalMult = 1;
    var finalManual = manual * d.itemMult * d.epicMult * d.themeMult * d.taskMult * d.prestigeMult * d.resonance;
    var finalAuto = auto * d.itemMult * d.epicMult * d.themeMult * d.taskMult * d.prestigeMult * d.resonance;
    A.sandboxOut = '<div class="grid cols-4">' + kpiCard('Effective manual CPS', f(finalManual), 'base ' + f(manual)) + kpiCard('Effective auto CPS', f(finalAuto), 'base ' + f(auto)) + kpiCard('Multiplier stack', '×' + f(d.epicMult * d.themeMult * d.taskMult * d.prestigeMult * d.resonance), 'epic × theme × task × prestige × resonance') + kpiCard('1h idle total', f(finalAuto * 3600), 'sandbox only') + '</div>';
    A.allowFocusedRender = true; queueRender();
  }
  function renderImpersonate() {
    A.impersonateUid = $('impersonateUid').value; A.allowFocusedRender = true; queueRender();
  }

  /* ══════════════════════════════════════════════════════════════════════
     WIRING
     ══════════════════════════════════════════════════════════════════════ */
  function bindGlobal() {
    $('gateSignIn').onclick = async function () {
      var e = $('gateEmail').value.trim(), p = $('gatePassword').value; if (!e || !p) return;
      $('gateError').classList.add('hidden');
      try { await S.signIn(e, p); } catch (err) { $('gateError').classList.remove('hidden'); $('gateError').textContent = 'Sign-in failed: ' + (err.code || err.message); }
    };
    $('gateSignOut').onclick = function () { S.signOut(); };
    $('gateSignOutWrap').querySelector('button').onclick = function () { S.signOut(); };
    $('btnAdminSignOut').onclick = function () { S.signOut(); };
    $('adminModalClose').onclick = closeAdminModal;
    $('adminModal').addEventListener('click', function (ev) { if (ev.target === $('adminModal') && A.modalKind !== 'reauth') closeAdminModal(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && A.modal && A.modalKind !== 'reauth') closeAdminModal(); });
    // when a focused field blurs and a render was deferred while editing, render now (after the click finishes)
    document.addEventListener('pointerdown', function () { A.pointerDown = true; }, true);
    document.addEventListener('mousedown', function () { A.pointerDown = true; }, true);
    ['pointerup', 'mouseup', 'pointercancel'].forEach(function (evName) {
      document.addEventListener(evName, function () { setTimeout(function () { if (A.pointerDown) { A.pointerDown = false; if (A.deferredRender) { A.deferredRender = false; queueRender(); } } }, 0); }, true);
    });
    document.addEventListener('focusout', function () { setTimeout(function () { if (A.deferredRender && !A.pointerDown) { A.deferredRender = false; queueRender(); } }, 0); });

    $('groupTabs').addEventListener('click', function (ev) { var b = ev.target.closest('[data-group]'); if (b) switchGroup(b.getAttribute('data-group')); });
    $('subTabs').addEventListener('click', function (ev) { var b = ev.target.closest('[data-sub]'); if (b) switchSub(b.getAttribute('data-sub')); });

    $('tabContent').addEventListener('click', onContentClick);
    $('tabContent').addEventListener('change', onContentChange);
    $('tabContent').addEventListener('input', onContentInput);
  }
  function byId(id, fn) { var el = $(id); if (el) el.onclick = fn; }

  function onContentInput(ev) {
    var t = ev.target;
    if (t.id === 'accountsSearch') { A.search = t.value; queueRender({ keepFocus: 'accountsSearch' }); return; }
    if (t.id === 'auditSearch') { A.auditSearch = t.value; queueRender({ keepFocus: 'auditSearch' }); return; }
    if (t.id === 'accessSearch') { A.accessSearch = t.value; queueRender({ keepFocus: 'accessSearch' }); return; }
    if (t.id === 'explorerSearch') { A.explorerSearch = t.value; queueRender({ keepFocus: 'explorerSearch' }); return; }
    if (t.id === 'inpOfflineMult' || t.id === 'inpOfflineHours' || t.id === 'offlineRefCps' || t.id === 'offlineRefHours') { updateOfflinePreview(); return; }
    if (t.matches && t.matches('[data-raw-field]')) { A.rawDraft[t.getAttribute('data-raw-field')] = t.value; scheduleRawDiff(); return; }
    if (t.matches && t.matches('[data-json-leaf]')) { A.rawLeafDraft[t.getAttribute('data-json-leaf')] = t.value; scheduleRawDiff(); return; }
    if (t.matches && t.matches('[data-custom-grant]')) { A.rawDraft['grant:' + t.getAttribute('data-custom-grant')] = t.value; scheduleRawDiff(); return; }
  }
  function onContentChange(ev) {
    var t = ev.target;
    if (t.id === 'explorerUser') { A.selectedUid = t.value || A.selectedUid; A.allowFocusedRender = true; queueRender(); return; }
    if (t.id === 'modUID') { A.selectedUid = t.value || ''; A.allowFocusedRender = true; queueRender(); return; }
    if (t.id === 'explorerKind') { A.explorerKind = t.value; A.allowFocusedRender = true; queueRender(); return; }
    if (t.id === 'explorerLookupSel') {
      var lv = String(t.value || ''); var li = lv.indexOf(':');
      if (li > 0) { A.explorerLookupKind = lv.slice(0, li); A.explorerLookupId = lv.slice(li + 1); } else { A.explorerLookupId = ''; }
      A.allowFocusedRender = true; queueRender(); return;
    }
    if (t.id === 'chkExplorerShowZero') { A.explorerShowZero = !!t.checked; A.allowFocusedRender = true; queueRender(); return; }
    if (t.id === 'rawLangSelect') { A.rawLangSel = t.value === 'ko' ? 'ko' : 'en'; return; }
    if (t.matches && t.matches('[data-raw-select]')) { scheduleRawDiff(); return; }
    if (t.matches && t.matches('[data-user-lang]')) {
      var lu = t.getAttribute('data-user-lang'); var ln = t.value === 'ko' ? 'ko' : 'en';
      openLangModal(lu, ln); return;
    }
    if (t.matches && t.matches('[data-raw-op]')) { A.rawOps[t.getAttribute('data-raw-op')] = t.value; scheduleRawDiff(); return; }
    if (t.matches && t.matches('[data-custom-grant-op]')) { A.rawGrantOps[t.getAttribute('data-custom-grant-op')] = t.value; scheduleRawDiff(); return; }
    if (t.matches && t.matches('[data-raw-field]')) { A.rawDraft[t.getAttribute('data-raw-field')] = t.value; scheduleRawDiff(); return; }
    if (t.matches && t.matches('[data-json-leaf]')) { A.rawLeafDraft[t.getAttribute('data-json-leaf')] = t.value; scheduleRawDiff(); return; }
    if (t.matches && t.matches('[data-custom-grant]')) { A.rawDraft['grant:' + t.getAttribute('data-custom-grant')] = t.value; scheduleRawDiff(); return; }
  }
  function onContentClick(ev) {
    var t = ev.target; if (!t.closest) return; var el;
    // generic hooked buttons
    switch (t.id) {
      case 'btnApplyKillSwitches': return applyKillSwitches({ maintenance: $('chkMaintenance').checked, maintMsg: $('inpMaintMsg').value, freezeClicking: $('chkFreezeClicking').checked, freezeLeaderboards: $('chkFreezeLeaderboards').checked, notice: $('inpNotice').value, noticeEnabled: $('chkNoticeEnabled').checked });
      case 'btnNoticeBroadcast': return applyKillSwitches({ maintenance: $('chkMaintenance').checked, maintMsg: $('inpMaintMsg').value, freezeClicking: $('chkFreezeClicking').checked, freezeLeaderboards: $('chkFreezeLeaderboards').checked, notice: $('inpNotice').value, noticeEnabled: true });
      case 'btnAllClear': return applyKillSwitches({ maintenance: false, maintMsg: '', freezeClicking: false, freezeLeaderboards: false, notice: '', noticeEnabled: false });
      case 'btnSaveInterval': return saveInterval();
      case 'btnSaveMultipliers': return saveMultipliers($('ecMan').value, $('ecAuto').value, $('ecStar').value, $('ecEvent').value, $('ecExp').value ? new Date($('ecExp').value).getTime() : 0);
      case 'btnResetMultipliers': return saveMultipliers(1, 1, 1, 1, 0);
      case 'btnGlobalFever': return globalFever($('feverMultIn').value, $('feverMin').value);
      case 'btnSaveOffline': return saveOffline($('inpOfflineMult').value, $('inpOfflineHours').value);
      case 'btnResetOffline': return saveOffline(1, 8, 'reset to defaults');
      case 'btnSaveBalance': return saveShopBalance();
      case 'btnClearBalance': return clearBalance();
      case 'btnSaveTierLocks': return saveTierLocks();
      case 'btnSaveEvents': return saveEvents();
      case 'btnGiftDrop': return sendGiftDrop();
      case 'btnSaveThemeBonus': return saveThemeBonus();
      case 'btnSaveMacro': return saveMacro();
      case 'btnScheduleJob': return scheduleJob();
      case 'btnSimRun': return runSimulator();
      case 'btnCreateCustomItem': return createCustomItem();
      case 'btnAccountsCsv': return exportAccountsCsv();
      case 'btnOpenRawFor': if (!A.selectedUid) { toast('Select an account row first', 'err'); return; } return switchSub('rawEditor');
      case 'btnRawUserGo': A.selectedUid = $('rawUserSelect').value || A.selectedUid; clearRawPreviewState(); return forceRender();
      case 'btnRawBack': A.selectedUid = null; clearRawPreviewState(); return forceRender();
      case 'btnInitUserSave': return A.selectedUid ? initUserSave(A.selectedUid) : null;
      case 'btnOpenExplorerForUser': if (A.selectedUid) { A.explorerKind = 'all'; A.allowFocusedRender = true; return switchSub('explorer'); } return;
      case 'btnPreviewRaw': return renderRawDiff();
      case 'btnRawLangPreview': return renderRawLangDiff();
      case 'btnRawLangSave': return saveRawLangFromEditor();
      case 'btnSaveRaw': return saveRawEdits();
      case 'btnSoftResetUser': return A.selectedUid ? softResetUser(A.selectedUid) : null;
      case 'btnCloneState': return cloneState();
      case 'btnGrantTheme': return grantTheme($('rawGrantTheme').value);
      case 'btnRevokeThemes': return revokeThemes();
      case 'btnApplyThemeBonus': return applyThemeBonusOverride();
      case 'btnInjectGift': return injectGift();
      case 'btnClearGifts': return clearGifts();
      case 'btnSaveRestrictions': return saveRestrictions();
      case 'btnClearResetLock': return clearResetLock();
      case 'btnSendDirective': return sendDirective();
      case 'btnForceSaveMsg': return sendDirective('forcesave', 'Admin triggered a force-save.');
      case 'btnForceRefresh': return sendDirective('refresh', '');
      case 'btnForceSignOut': return sendDirective('signout', '');
      case 'btnSaveMemo': return saveMemo();
      case 'btnBulkApply': return bulkApply();
      case 'btnSaveAnticheat': return saveAnticheat();
      case 'btnBanIP': return banIP();
      case 'btnBanUID': return A.selectedUid || ($('modUID') && $('modUID').value) ? (async function () { var uid = $('modUID').value; if (!uid) { toast('Pick a user', 'err'); return; } await moderate(uid, { banned: true, bannedAt: now(), bannedBy: A.user.uid, banReason: $('modBanReason').value.slice(0, 200), banUntil: 0 }, 'ban'); toast('UID banned (rules block banning admins)', 'ok'); })() : null;
      case 'btnUnbanUID': return (async function () { var uid = $('modUID').value; if (!uid) return; await moderate(uid, { banned: false, banReason: '', banUntil: 0 }, 'unban'); toast('Unbanned', 'ok'); })();
      case 'btnTimeoutUID': return (async function () { var uid = $('modUID').value; if (!uid) return; var mins = M.clampi($('modTimeoutMin').value, 1, 100000, 60); await moderate(uid, { timeoutUntil: now() + mins * 60000, timeoutReason: $('modTimeoutReason').value.slice(0, 200) }, 'timeout'); toast('Timed out for ' + mins + ' min', 'ok'); })();
      case 'btnClearTimeout': return (async function () { var uid = $('modUID').value; if (!uid) return; await moderate(uid, { timeoutUntil: 0, timeoutReason: '' }, 'untimeout'); toast('Timeout cleared', 'ok'); })();
      case 'btnSaveModFlags': return saveModFlags();
      case 'btnPermSubOff': setPermChecks('subadmin', false); return;
      case 'btnPermSubOn': setPermChecks('subadmin', true); return;
      case 'btnPermAdminAll': setPermChecks('admin', true); return;
      case 'btnSavePermissions': return savePermissions();
      case 'btnCreateTask': return createCustomTask();
      case 'btnAuditCsv': return exportAuditCsv();
      case 'btnAccessCsv': return exportAccessCsv();
      case 'btnExportBackup': A.configSnap = sanitizeBackup(); var bo = $('backupOut'); if (bo) bo.value = A.configSnap; return;
      case 'btnDownloadBackup': var s = A.configSnap || sanitizeBackup(); var blob = new Blob([s], { type: 'application/json' }); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'clicker-admin-backup.json'; document.body.appendChild(a); a.click(); a.remove(); return;
      case 'btnSaveConfigSnapshot': return saveConfigSnapshot();
      case 'btnRestoreConfig': return restoreConfig();
      case 'btnImpersonate': return renderImpersonate();
      case 'btnSandbox': return runSandbox();
      case 'btnRuleHealth': return ruleHealthCheck();
      case 'rawRimPreview': { var rb = $('rawRimDiff'); if (rb) rb.innerHTML = rimDiffHtml(A.selectedUid, $('rawRimText') ? $('rawRimText').value : ''); return; }
      case 'rawRimApply': return A.selectedUid ? remoteImportApply(A.selectedUid, 'rawRimText') : null;
      case 'btnGrantHeadChef': return headChefTheme(true);
      case 'btnRevokeHeadChef': return headChefTheme(false);
      case 'btnLookupClose': A.explorerLookupId = ''; A.allowFocusedRender = true; queueRender(); return;
    }
    if ((el = t.closest('[data-interval]'))) { var inp = $('inpSaveInterval'); if (inp) inp.value = el.getAttribute('data-interval'); return; }
    if ((el = t.closest('[data-macro]'))) return applyPresetMacro(el.getAttribute('data-macro'));
    if ((el = t.closest('[data-sort]'))) { var k = el.getAttribute('data-sort'); if (A.sortKey === k) A.sortDir *= -1; else { A.sortKey = k; A.sortDir = 1; } return queueRender(); }
    if ((el = t.closest('#accountsTable tr[data-uid]')) && !t.closest('select, input, textarea, button, a, label')) {
      var nu = el.getAttribute('data-uid');
      if (nu !== A.selectedUid) { A.rawDraft = {}; A.rawOps = {}; A.rawLeafDraft = {}; A.rawGrantOps = {}; clearRawPreviewState(); }
      A.selectedUid = nu; return queueRender();
    }
    if ((el = t.closest('[data-approve]'))) return decideSignup(el.getAttribute('data-approve'), true);
    if ((el = t.closest('[data-reject]'))) return decideSignup(el.getAttribute('data-reject'), false);
    if (t.id === 'btnSaveAutoApprove') return saveAutoApprove();
    if (t.id === 'btnAdminSelfApprove') return adminSelfApprove();
    if ((el = t.closest('[data-apply-macro]'))) return applyMacro(el.getAttribute('data-apply-macro'));
    if ((el = t.closest('[data-del-macro]'))) return delMacro(el.getAttribute('data-del-macro'));
    if ((el = t.closest('[data-cancel-job]'))) return cancelJob(el.getAttribute('data-cancel-job'));
    if ((el = t.closest('[data-ci-edit]'))) return openCiEdit(el.getAttribute('data-ci-edit'));
    if ((el = t.closest('[data-ci-mode]'))) return switchCiMode(el.getAttribute('data-ci-id'), el.getAttribute('data-ci-mode'));
    if ((el = t.closest('[data-ci-del]'))) return softDeleteCi(el.getAttribute('data-ci-del'));
    if ((el = t.closest('[data-ci-restore]'))) return restoreCi(el.getAttribute('data-ci-restore'));
    if ((el = t.closest('[data-ci-unassign]'))) return unassignCustomItem(el.getAttribute('data-ci-unassign'), el.getAttribute('data-ci-uid'));
    if ((el = t.closest('[data-ci-assign]'))) return openCiAssign(el.getAttribute('data-ci-assign'));
    if ((el = t.closest('[data-x-who]'))) { A.explorerLookupKind = el.getAttribute('data-x-who-kind') || 'regular'; A.explorerLookupId = el.getAttribute('data-x-who'); A.allowFocusedRender = true; queueRender(); return; }
    if ((el = t.closest('[data-xl-set-owned]'))) { var xu1 = el.getAttribute('data-xl-set-owned'); return setOwnedCount(xu1, A.explorerLookupId, A.explorerLookupKind, $('xl-owned-' + xu1) ? $('xl-owned-' + xu1).value : ''); }
    if ((el = t.closest('[data-xl-set-assigned]'))) { var xu2 = el.getAttribute('data-xl-set-assigned'); return setAssignedCount(xu2, A.explorerLookupId, $('xl-assigned-' + xu2) ? $('xl-assigned-' + xu2).value : ''); }
    if ((el = t.closest('[data-xl-add]'))) return bumpLookupOwned(el.getAttribute('data-xl-add'), 1);
    if ((el = t.closest('[data-xl-sub]'))) return bumpLookupOwned(el.getAttribute('data-xl-sub'), -1);
    if ((el = t.closest('[data-xl-unassign]'))) return unassignCustomItem(el.getAttribute('data-xl-id'), el.getAttribute('data-xl-unassign'));
    if ((el = t.closest('[data-edit-score]'))) return openScoreEdit(el.getAttribute('data-edit-score'));
    if ((el = t.closest('[data-remote-import]'))) return openRemoteImportModal(el.getAttribute('data-remote-import'));
    if ((el = t.closest('[data-set-status]'))) return setUserStatus(el.getAttribute('data-set-status'), el.getAttribute('data-status-val'));
    if ((el = t.closest('[data-approval-tab]'))) { A.approvalFilter = el.getAttribute('data-approval-tab'); A.allowFocusedRender = true; queueRender(); return; }
    if ((el = t.closest('[data-x-add]'))) return explorerAdjust(A.selectedUid, el.getAttribute('data-x-add'), el.getAttribute('data-x-kind'), true);
    if ((el = t.closest('[data-x-remove]'))) return explorerAdjust(A.selectedUid, el.getAttribute('data-x-remove'), el.getAttribute('data-x-kind'), false);
    if ((el = t.closest('[data-raw-task]'))) return rawTaskAction(el.getAttribute('data-raw-task'), el.getAttribute('data-raw-task-op'));
    if ((el = t.closest('[data-raw-ach]'))) return rawAchToggle(el.getAttribute('data-raw-ach'));
    if ((el = t.closest('[data-raw-split]'))) return wipeSplit(el.getAttribute('data-raw-split'));
    if ((el = t.closest('[data-flag-clean]'))) return flagAction(el.getAttribute('data-flag-clean'), 'clean');
    if ((el = t.closest('[data-flag-strip]'))) return flagAction(el.getAttribute('data-flag-strip'), 'strip');
    if ((el = t.closest('[data-flag-split]'))) return flagAction(el.getAttribute('data-flag-split'), 'split');
    if ((el = t.closest('[data-flag-dq]'))) return flagAction(el.getAttribute('data-flag-dq'), 'dq');
    if ((el = t.closest('[data-flag-to]'))) return flagAction(el.getAttribute('data-flag-to'), 'timeout');
    if ((el = t.closest('[data-flag-ban]'))) return flagAction(el.getAttribute('data-flag-ban'), 'ban');
    if ((el = t.closest('[data-lb-hide]'))) return lbAction(el.getAttribute('data-lb-hide'), 'hide');
    if ((el = t.closest('[data-lb-restore]'))) return lbAction(el.getAttribute('data-lb-restore'), 'restore');
    if ((el = t.closest('[data-lb-dq]'))) return lbAction(el.getAttribute('data-lb-dq'), 'dq');
    if ((el = t.closest('[data-lb-pin]'))) return lbAction(el.getAttribute('data-lb-pin'), 'pin');
    if ((el = t.closest('[data-ip-lift]'))) return liftIP(el.getAttribute('data-ip-lift'));
    if ((el = t.closest('[data-ct-toggle]'))) return ctAction(el.getAttribute('data-ct-toggle'), 'toggle');
    if ((el = t.closest('[data-ct-retire]'))) return ctAction(el.getAttribute('data-ct-retire'), 'retire');
    if ((el = t.closest('[data-ct-verify]'))) return ctAction(el.getAttribute('data-ct-verify'), 'verify');
    if ((el = t.closest('[data-audit-diff]'))) { var key = el.getAttribute('data-audit-diff'); A.openDiffs[key] = !A.openDiffs[key]; return queueRender(); }
  }

  async function saveInterval() {
    var v = Number($('inpSaveInterval').value);
    if (!isFinite(v) || v % 1 !== 0 || v < 10 || v > 3600) { toast('Interval must be an integer between 10 and 3600 seconds', 'err'); return; }
    await withReauth('Change RTDB save interval to ' + v + ' s', async function () {
      var before = A.data.settings || {}; var next = Object.assign({}, before, { saveIntervalSec: v, updatedAt: now(), updatedBy: A.user.uid });
      try { await S.set('settings', next); await logAdmin('settings.save_interval', 'settings/saveIntervalSec', before.saveIntervalSec, v); A.dropDirtyOnce = true; toast('Save interval set to ' + v + ' s — live-updating all clients', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
    });
  }
  async function clearBalance() {
    var e = economyBase(); var before = Object.keys(e.catalogOverrides || {}).length; e.catalogOverrides = {}; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.shopbalance.clear', 'economy/catalogOverrides', { count: before }, { count: 0 }); A.dropDirtyOnce = true; toast('Balance overrides cleared', 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function saveAutoApprove() {
    var st = Object.assign({}, A.data.settings || {}); var before = st.autoApproveSignup === true; st.autoApproveSignup = $('chkAutoApprove').checked; st.updatedAt = now(); st.updatedBy = A.user.uid;
    try { await S.set('settings', st); await logAdmin('settings.autoapprove', 'settings/autoApproveSignup', before, st.autoApproveSignup); A.dropDirtyOnce = true; toast('Auto-approve ' + (st.autoApproveSignup ? 'ON' : 'OFF'), 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function adminSelfApprove() {
    var u = (A.data.users || {})[A.user.uid] || { email: A.user.email || '', displayName: (A.user.email || 'admin').split('@')[0], createdAt: now(), updatedAt: now(), status: 'pending' };
    var next = Object.assign({}, u, { status: 'approved', approvedBy: A.user.uid, selfApproved: true, approvedAt: now(), updatedAt: now() }); delete next.uid;
    try { await S.set('users/' + A.user.uid, next); await logAdmin('signup.selfapprove', 'users/' + A.user.uid, { status: u.status || null }, { status: 'approved', selfApproved: true }, '', A.user.uid); toast('Self-approved as Head-Admin', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function applyThemeBonusOverride() {
    var id = ($('rawThemeBonusId').value || '').trim(); var v = Number($('rawThemeBonusVal').value);
    if (!/^[a-z0-9_-]{1,32}$/.test(id) || !isFinite(v)) { toast('Enter a theme id and numeric bonus', 'err'); return; }
    var e = economyBase(); var before = (e.themeBonus || {})[id]; e.themeBonus = Object.assign({}, e.themeBonus || {}, { [id]: M.clampNum(v, 0, 10, 0) }); e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.themebonus.override', 'economy/themeBonus/' + id, before, e.themeBonus[id]); A.dropDirtyOnce = true; toast('Theme bonus override set for ' + id, 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
  }
  async function wipeSplit(key) {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    try { await S.update({ ['saves/' + uid + '/splits/' + key]: 0, ['saves/' + uid + '/updatedAt']: now() }); await logAdmin('user.split.wipe', 'saves/' + uid + '/splits/' + key, (sv.splits || {})[key] || null, 0, '', uid); toast('Split ' + key + ' wiped (0)', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }
  async function clearResetLock() {
    var uid = A.selectedUid; var sv = saveOf(uid); if (!sv) return;
    try { await S.update({ ['saves/' + uid + '/resetCodeHash']: '', ['saves/' + uid + '/resetLockUntil']: 0, ['saves/' + uid + '/updatedAt']: now() }); await logAdmin('user.resetcode.clear', 'saves/' + uid, { resetLockUntil: sv.resetLockUntil || 0 }, { resetCodeHash: '', resetLockUntil: 0 }, '', uid); toast('Reset code & lock cleared', 'ok'); } catch (e) { toast('Failed: ' + (e.code || e.message), 'err'); }
  }

  /* hooks for other handlers outside the delegated switch */
  document.addEventListener('click', function (ev) {
    var t = ev.target; if (!t || !t.closest) return;
    if (t.id === 'btnSaveAutoApprove') { /* handled in onContentClick via switch? no — it's a case; fine */ }
  });

  /* wire dynamic fields after each render (called from renderPanel after the DOM is replaced) */
  function wireAfterRender() {
    if (A.sub === 'creator') { ['ciEmoji', 'ciName', 'ciDesc', 'ciRarity', 'ciManualFlat', 'ciManualPct', 'ciAutoFlat', 'ciAutoPct', 'ciCost', 'ciScale', 'ciMaxOwned', 'ciId'].forEach(function (id) { var el = $(id); if (el) el.addEventListener('input', updateCiPreview); }); Array.prototype.forEach.call(document.querySelectorAll('input[name="ciMode"]'), function (r) { r.addEventListener('change', updateCiPreview); }); updateCiPreview(); }
    if (A.sub === 'offline') updateOfflinePreview();
    if (A.sub === 'rawEditor' && A.selectedUid) {
      var diffBox = $('rawDiffPreview'); if (diffBox && A.rawDiffHtml) diffBox.innerHTML = A.rawDiffHtml;
      var langBox = $('rawLangDiff'); if (langBox && A.rawLangDiffHtml) langBox.innerHTML = A.rawLangDiffHtml;
      if (A.rawLangSel) { var ls = $('rawLangSelect'); if (ls) ls.value = A.rawLangSel; }
    }
  }

  /* public API for admin-v3.js (v1.1 feature module) */
  window.ClickerAdminAPI = {
    A: A, S: S, M: M, Big: Big, C: C, esc: esc, f: f, now: now, dt: dt, ago: ago, toast: toast,
    openAdminModal: openAdminModal, closeAdminModal: closeAdminModal, reauth: reauth, withReauth: withReauth,
    logRec: logRec, logAdmin: logAdmin, logAccessAdmin: logAccessAdmin,
    queueRender: queueRender, forceRender: forceRender, renderPanel: renderPanel, switchGroup: switchGroup, switchSub: switchSub,
    usersArr: usersArr, uidOf: uidOf, roleOf: roleOf, unameOf: unameOf, saveOf: saveOf, userLangOf: userLangOf,
    GROUPS: GROUPS, computeFlags: computeFlags, customArr: customArr, downloadCsv: downloadCsv, csvCell: csvCell,
    RARITIES: RARITIES, PERM_KEYS: PERM_KEYS, cleanRec: cleanRec, exportAccountsCsv: exportAccountsCsv,
    openScoreEdit: openScoreEdit, openRemoteImportModal: openRemoteImportModal, openLangModal: openLangModal
  };
  // messages that arrive from the game (e.g. reauth) are logged; nothing else pending.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
