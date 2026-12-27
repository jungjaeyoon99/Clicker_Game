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
    var rec = { id: k, at: now(), action: String(action).slice(0, 80), actorUid: u.uid, actorEmail: String(u.email || '').slice(0, 120), actorRole: 'admin',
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
  /* ← Back in the Raw Value Editor: discard unsaved drafts/preview and return to the user picker — exactly the
     state before pressing "Open editor" (nothing written, no page refresh). */
  function rawBackToPicker() {
    A.rawDraft = {}; A.rawOps = {}; A.rawLeafDraft = {}; A.rawGrantOps = {};
    A.selectedUid = null;
    clearRawPreviewState();
    // Wave 2 "Raw Editor memory" card remembers the last target in localStorage — forget it on Back so the
    // memory card never re-opens the user we just left.
    try { localStorage.removeItem('clicker_admin_w2_rawlast'); } catch (e0) {}
    A.dropDirtyOnce = true; A.allowFocusedRender = true;
    forceRender();
  }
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

  var EVENT_MODES = [['none', 'None'], ['spring', 'Spring Cherry Blossom'], ['summer', 'Summer Beach Splash'], ['chuseok', 'Chuseok Harvest Moon'], ['winter', 'Winter Snowball'], ['newyear', 'New Year Countdown'], ['aprilfools', 'April Fools']];
  function eventModeLabel(id) { var m = EVENT_MODES.filter(function (x) { return x[0] === id; })[0]; return m ? m[1] : 'None'; }
  function renderEvents() {
    var e = economyBase(); var ev = e.events || {}; var tb = e.themeBonus || {};
    var curMode = ev.mode; if (!EVENT_MODES.some(function (x) { return x[0] === curMode; })) curMode = 'none';
    var modeOpts = EVENT_MODES.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === curMode ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('');
    var evHtml = ['candyComet', 'goldenHour', 'bossRush', 'giftDrop'].map(function (k) { return '<label class="chk"><input type="checkbox" data-ev="' + k + '"' + (ev[k] ? ' checked' : '') + '> ' + k + '</label>'; }).join(' ');
    var tbRows = window.THEMES.map(function (th) {
      return '<tr><td>' + th.icon + ' ' + esc(th.en) + ' <span class="muted">(' + th.id + ')</span></td><td class="num">' + Math.round((th.bonus || 0) * 100) + '%</td><td class="num"><input type="number" step="0.01" min="0" max="10" data-theme-bonus="' + th.id + '" value="' + (tb[th.id] !== undefined ? tb[th.id] : th.bonus) + '" style="width:90px"></td></tr>';
    }).join('');
    return '<h2 class="secTitle">🎉 Seasonal Events · Theme Bonus Editor</h2>' +
      '<div class="grid cols-2"><div class="card"><h3 class="subTitle" style="margin-top:0">Seasonal event flags</h3>' +
      '<div class="field"><label for="evMode">🌍 Global event mode (all players)</label><select id="evMode">' + modeOpts + '</select>' +
      '<p class="muted" style="font-size:12px;margin:4px 0 8px">Global event mode — applies to every player immediately after you save (live, no reload). Current: <b id="evModeNow">' + esc(eventModeLabel(curMode)) + '</b> (' + esc(curMode) + ')</p></div>' +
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
    var modeEl = $('evMode');
    var mode = modeEl ? modeEl.value : (before.mode || 'none');
    if (!EVENT_MODES.some(function (x) { return x[0] === mode; })) mode = 'none';
    var ev = { mode: mode, candyComet: !!document.querySelector('[data-ev="candyComet"]').checked, goldenHour: !!document.querySelector('[data-ev="goldenHour"]').checked, bossRush: !!document.querySelector('[data-ev="bossRush"]').checked, giftDrop: !!document.querySelector('[data-ev="giftDrop"]').checked, eventStartUtc: $('evStart').value.trim().slice(0, 30), eventEndUtc: $('evEnd').value.trim().slice(0, 30) };
    e.events = ev; e.updatedAt = now(); e.updatedBy = A.user.uid;
    try { await S.set('economy', e); await logAdmin('economy.events', 'economy/events', before, ev); A.dropDirtyOnce = true; toast('Event settings saved — global event mode: ' + eventModeLabel(mode), 'ok'); } catch (err) { toast('Failed: ' + (err.code || err.message), 'err'); }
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
        '<button class="btn small btn-danger" data-ci-del="' + esc(c._id) + '" title="Soft-delete: deleted:true, restorable from the Deleted items list">Soft-delete</button> ' +
        '<button class="btn small btn-danger" data-ci-hard-del="' + esc(c._id) + '" title="Permanently delete this custom item (customItems + customItemIndex); cannot be undone — admin password re-auth required">🗑️ Hard delete</button></td></tr>';
    }).join('');
    var order = customArr().length;
    var deleted = ciDeletedArr().sort(function (a, b) { return (b.deletedAt || 0) - (a.deletedAt || 0); });
    var delRows = deleted.map(function (c) {
      return '<tr data-ci-deleted-row="' + esc(c._id) + '"><td><b>' + esc(c.emoji || '✨') + ' ' + esc(c.name) + '</b><div class="muted" style="font-size:11px">' + esc(c.id) + ' · ' + esc(c.rarity) + '</div></td>' +
        '<td><span class="pill">' + esc(c.mode) + '</span></td>' +
        '<td>' + esc(dt(c.deletedAt)) + '</td><td class="muted">' + esc(c.deletedBy || '—') + '</td>' +
        '<td><button class="btn small btn-ok" data-ci-restore="' + esc(c._id) + '">♻️ Restore</button> <button class="btn small btn-danger" data-ci-hard-del="' + esc(c._id) + '" title="Permanently delete this custom item (customItems + customItemIndex); cannot be undone — admin password re-auth required">🗑️ Hard delete (permanent)</button></td></tr>';
    }).join('');
    var deletedCard = '<div class="card" id="deletedCustomItemsCard" style="margin-top:12px"><h3 class="subTitle" style="margin-top:0">🗑️ Deleted custom items (' + deleted.length + ') · restore deleted items</h3>' +
      '<p class="muted" style="font-size:12px;margin-top:0">Soft-deleted items stay in <code>customItems</code> with <code>deleted:true</code>. <b>Restore</b> sets <code>deleted:false</code> and re-adds the <code>customItemIndex</code> entry for <code>sale</code>/<code>assigned</code> items (bumps <code>updatedAt</code>, logs <code>customItem.restore</code>). <b>🗑️ Hard delete</b> permanently removes <code>customItems/{id}</code> and <code>customItemIndex/{id}</code> (admin password re-auth, <code>customitem.hard_delete</code> audit log, no rollback).</p>' +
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
  /* ── Custom item HARD delete (permanent, re-auth gated) ───────────────────
     Permanently removes customItems/{id} and customItemIndex/{id} (write null; rules allow ADMIN only).
     Active grants are soft-revoked (userCustomItems stays soft-only), a full before snapshot goes to
     append-only adminLogs as customitem.hard_delete — audit trail only, NO rollback button (rule 10-3). */
  function openCiHardDelete(id) {
    var c = (A.data.customItems || {})[id]; if (!c) { toast('That custom item no longer exists', 'warn'); return; }
    var idx = (A.data.customItemIndex || {})[id];
    var grants = activeAssignees(id);
    var html = '<p class="muted" style="font-size:12.5px">Item: <b>' + esc(c.emoji || '✨') + ' ' + esc(c.name) + '</b> · <code>' + esc(id) + '</code> · mode <b>' + esc(c.mode) + '</b>' + (c.deleted === true ? ' · <span class="pill danger">soft-deleted</span>' : '') + '</p>' +
      '<div class="msg" style="font-weight:600">⚠️ Hard delete permanently removes this item definition (<code>customItems/' + esc(id) + '</code> and <code>customItemIndex/' + esc(id) + '</code>). This cannot be undone — unlike Soft-delete, there is no Restore.</div>' +
      '<p class="muted" style="font-size:12px">It disappears from the admin list and the player Special shop for everyone.' + (idx ? '' : ' (This item has no <code>customItemIndex</code> entry.)') +
      (grants.length ? ' Active grants (' + grants.length + ': ' + grants.map(function (g) { return esc(unameOf(g.uid)) + ' ×' + g.count; }).join(', ') + ') are soft-revoked (<code>deleted:true</code>) so no orphaned assignment remains.' : ' No active user grants.') + '</p>' +
      '<p class="muted" style="font-size:12px">A full <code>before</code> snapshot of the deleted item is appended to <code>adminLogs</code> as <code>customitem.hard_delete</code> (audit only — no rollback button). Admin password re-auth is required. Use <b>Soft-delete</b> instead if you may want it back.</p>' +
      '<div class="rowBtns"><button class="btn btn-danger" id="ciHardDelApply">🗑️ Hard delete permanently (re-auth)</button> <button class="btn" id="ciHardDelCancel">Cancel</button></div>';
    openAdminModal('🗑️ Hard delete custom item — ' + c.name, html, 'ciHardDelete');
    $('ciHardDelCancel').onclick = function () { closeAdminModal(); };
    $('ciHardDelApply').onclick = async function () {
      var ok = await hardDeleteCi(id);
      if (ok) { closeAdminModal(); A.dropDirtyOnce = true; A.allowFocusedRender = true; queueRender(); }
    };
  }
  async function hardDeleteCi(id) {
    var c = (A.data.customItems || {})[id]; if (!c) { toast('That custom item no longer exists', 'warn'); return false; }
    var idx = (A.data.customItemIndex || {})[id] || null;
    var grants = activeAssignees(id);
    var done = false;
    await withReauth('Hard delete custom item "' + c.name + '" (permanent, cannot be undone)', async function () {
      var tnow = now(); var ups = {};
      var snap = cleanRec(c);
      var before = { item: snap, index: idx, revokedGrants: grants.map(function (g) { return { uid: g.uid, count: g.count }; }) };
      var after = { hardDeleted: true, itemId: id, paths: ['customItems/' + id, 'customItemIndex/' + id], revokedGrants: grants.length };
      grants.forEach(function (g) {
        var rec = ((A.data.userCustomItems || {})[g.uid] || {})[id]; if (!rec) return;
        ups['userCustomItems/' + g.uid + '/' + id] = Object.assign({}, cleanRec(rec), { deleted: true, revokedAt: tnow, revokedBy: A.user.uid });
        if (saveOf(g.uid)) ups['saves/' + g.uid + '/updatedAt'] = tnow; // live game tab drops it
      });
      ups['customItems/' + id] = null;
      if (idx) ups['customItemIndex/' + id] = null;
      var l = logRec('customitem.hard_delete', 'customItems/' + id, before, after, 'permanent delete (no rollback)', '');
      ups['adminLogs/' + l.key] = l.rec;
      try {
        await S.update(ups);
        try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.customitem.hard_delete', id + ' (' + c.name + ')'); } catch (e0) {}
        toast('🗑️ Hard-deleted "' + c.name + '" permanently', 'ok', 3200);
        done = true;
      } catch (e) { toast('Hard delete failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); }
    });
    return done;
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
        '<td><button class="btn small" data-open-raw="' + esc(r.uid) + '" title="Open the Raw Value Editor for this user directly">✏️ Raw Editor</button> <button class="btn small" data-remote-import="' + esc(r.uid) + '" title="Remote import a CLICKER1 code or raw JSON save into this user">📥 Import</button></td>' +
        '<td><button class="btn small btn-danger" data-restart-user="' + esc(r.uid) + '" title="Permanently delete this player\'s game progress so they start fresh like a brand-new player (admin password re-auth required)">🔄 Restart</button></td></tr>';
    }).join('');
    return '<h2 class="secTitle">📋 All Accounts <span class="muted" style="font-size:13px;font-weight:400">— ' + rows.length + ' accounts · click a row to select (Raw Value Editor / Explorer / Directives)</span></h2>' +
      '<div class="card"><div class="inline"><div class="field" style="min-width:240px"><label>Search</label><input type="text" id="accountsSearch" value="' + esc(A.search) + '" placeholder="email / name / uid / role / status / lang"></div>' +
      '<button class="btn" id="btnAccountsCsv">⬇ Export CSV (UTF-8 BOM, formula-safe)</button>' +
      '<button class="btn" id="btnOpenRawFor">✏️ Open Raw Value Editor' + (A.selectedUid ? ' for ' + esc(unameOf(A.selectedUid)) : '') + '</button>' +
      '<span class="muted">Selected: <b>' + esc(A.selectedUid || '—') + '</b></span></div></div>' +
      '<div class="tableWrap" style="margin-top:10px"><table class="tbl" id="accountsTable"><thead><tr>' + th('email', 'Email / UID') + th('name', 'Name') + th('role', 'Role') + th('status', 'Status') + th('lang', '🌐 Lang') + th('score', 'Score') + th('lifetime', 'Lifetime') + th('auto', 'Auto CPS') + th('manual', 'Manual CPS') + th('stardust', 'Stardust') + th('prestiges', 'Prestige') + th('active', 'Last active') + '<th>Flags</th><th>Actions</th><th>Restart</th></tr></thead><tbody>' + body + '</tbody></table></div>';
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

  /* ── All Accounts → 🔄 Restart: permanently wipe a player's gameplay data (re-auth) ──
     Hard-deletes (writes null) saves/{uid}, leaderboard/{uid}, userCustomItems/{uid}, userItems/{uid} and
     saveSnapshots/{uid} (ADMIN-only rules), keeps users/{uid} + roles/{uid} + logs intact, and leaves a
     one-shot `refresh` directive (restart:true) so an open game tab clears its local save and reloads fresh. */
  function restartSnapshot(uid) {
    var sv = saveOf(uid); var owned = (sv && sv.owned) || {};
    var ownedCount = Object.keys(owned).filter(function (k) { return Number(owned[k]) > 0; }).length;
    return {
      hadSave: !!sv, score: sv ? (sv.score || 0) : 0, lifetimeScore: sv ? (sv.lifetimeScore || 0) : 0,
      stardust: sv ? (sv.stardust || 0) : 0, prestiges: sv ? (sv.prestiges || 0) : 0, ownedCount: ownedCount,
      leaderboard: !!(A.data.leaderboard || {})[uid], customGrants: Object.keys((A.data.userCustomItems || {})[uid] || {}).length,
      userItems: Object.keys((A.data.userItems || {})[uid] || {}).length, snapshots: Object.keys((A.data.saveSnapshots || {})[uid] || {}).length
    };
  }
  async function restartUser(uid) {
    if (!uid) return false;
    var before = restartSnapshot(uid);
    var done = false;
    await withReauth('Restart ' + unameOf(uid) + ' — permanently delete all game progress', async function () {
      var tnow = now(); var ups = {};
      var cleared = ['saves/' + uid, 'leaderboard/' + uid, 'userCustomItems/' + uid, 'userItems/' + uid, 'saveSnapshots/' + uid];
      ups['saves/' + uid] = null;
      ups['leaderboard/' + uid] = null;
      ups['userCustomItems/' + uid] = null;
      ups['userItems/' + uid] = null;
      ups['saveSnapshots/' + uid] = null;
      // one-shot refresh directive (extra `restart:true` flag tells the game to drop its stale localStorage save)
      ups['userDirectives/' + uid] = { directive: 'refresh', message: 'Your game progress was reset by an admin. Starting fresh!', at: tnow, issuedBy: A.user.uid, consumed: false, restart: true };
      var l = logRec('user.restart', 'saves/' + uid, before, { restarted: true, cleared: cleared, refreshDirective: true }, 'gameplay data permanently deleted; account kept', uid);
      ups['adminLogs/' + l.key] = l.rec;
      try {
        await S.update(ups);
        try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.user.restart', uid + ' gameplay data cleared', '', uid); } catch (e0) {}
        toast('🔄 Restarted ' + unameOf(uid) + ' — progress cleared, account kept', 'ok', 3200);
        done = true;
      } catch (e) { toast('Restart failed: ' + (e.code || e.message) + (e.path ? ' @ ' + e.path : ''), 'err', 4200); }
    });
    return done;
  }
  function openRestartModal(uid) {
    var u = (A.data.users || {})[uid] || {}; var sv = saveOf(uid); var s = restartSnapshot(uid);
    var html = '<p class="muted" style="font-size:12.5px">Target: <b>' + esc(u.displayName || uid) + '</b> · ' + esc(u.email || '') + ' · <code>' + esc(uid) + '</code></p>' +
      '<div class="msg" style="font-weight:600">⚠️ Restart permanently deletes this player\'s game progress so they start completely fresh, like a brand-new player. This cannot be undone.</div>' +
      '<p class="muted" style="font-size:12px">Permanently removed (<code>null</code>): <code>saves/' + esc(uid) + '</code>, <code>leaderboard/' + esc(uid) + '</code>, <code>userCustomItems/' + esc(uid) + '</code>, <code>userItems/' + esc(uid) + '</code>, <code>saveSnapshots/' + esc(uid) + '</code>.</p>' +
      '<p class="muted" style="font-size:12px">Kept: the login account (<code>users/' + esc(uid) + '</code>), role (<code>roles/' + esc(uid) + '</code>) and all audit logs. An open game tab receives a refresh directive, drops its local save and reloads into a fresh save.</p>' +
      (sv ? '<div class="kv">Current progress: score <b>' + f(s.score) + '</b> · lifetime <b>' + f(s.lifetimeScore) + '</b> · stardust <b>' + f(s.stardust) + '</b> · items owned <b>' + s.ownedCount + '</b> · prestiges <b>' + s.prestiges + '</b>' + (s.snapshots ? ' · snapshots <b>' + s.snapshots + '</b>' : '') + '</div>' : '<p class="muted" style="font-size:12px">This user has no save yet — Restart still clears any leftover leaderboard / item records and sends the refresh directive.</p>') +
      '<p class="muted" style="font-size:12px">Admin password re-auth is required. Logged to append-only <code>adminLogs</code> as <code>user.restart</code> with a before snapshot (no rollback button).</p>' +
      '<div class="rowBtns"><button class="btn btn-danger" id="restartApplyBtn">🔄 Restart user (re-auth)</button> <button class="btn" id="restartCancelBtn">Cancel</button></div>';
    openAdminModal('🔄 Restart player — ' + unameOf(uid), html, 'restart');
    $('restartCancelBtn').onclick = function () { closeAdminModal(); };
    $('restartApplyBtn').onclick = async function () {
      var ok = await restartUser(uid);
      if (ok) { closeAdminModal(); A.dropDirtyOnce = true; A.allowFocusedRender = true; queueRender(); }
    };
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
  function rawEditorHeader(uid, detailHtml) {
    return '<div class="inline" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">' +
      '<h2 class="secTitle" style="margin:0">✏️ Per-User Raw Value Editor — ' + esc(unameOf(uid)) + ' <span class="muted" style="font-size:12px">(' + detailHtml + ')</span></h2>' +
      '<button type="button" class="btn btn-primary" id="btnRawBack" title="Discard unsaved edits and go back to the user picker (nothing is saved)">← Back · choose another user</button></div>';
  }
  function renderRawEditor() {
    if (!A.selectedUid) {
      var opts = usersArr().map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc((u.displayName || '') + ' · ' + (u.email || '') + ' (' + u.uid + ')') + '</option>'; }).join('');
      return '<h2 class="secTitle">✏️ Per-User Raw Value Editor</h2><div class="card"><p class="muted">Select a user to edit their raw save values. (You can also click a row in 📋 All Accounts, or press <b>✏️ Raw Editor</b> on any account row.)</p><div class="inline"><div class="field" style="min-width:300px"><label>User</label><select id="rawUserSelect">' + opts + '</select></div><button class="btn btn-primary" id="btnRawUserGo">Open editor</button></div></div>';
    }
    var uid = A.selectedUid; var sv = saveOf(uid); var u = (A.data.users || {})[uid] || {};
    if (!sv) return rawEditorHeader(uid, esc(uid) + ' · no save yet') + '<div class="card"><p class="muted">This user has no save yet (they have never synced). Initialize a default save to start editing their money, items and settings — or add an item to them from 🗂️ All Items Explorer, which creates the save automatically.</p><div class="rowBtns"><button class="btn btn-primary" id="btnInitUserSave">🆕 Initialize save (default state, re-auth)</button></div></div>';
    var html = rawEditorHeader(uid, esc(uid) + ' · ' + esc(u.email || '') + ' · ' + esc(roleOf(uid)));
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
    // Locale-independent, fixed-length name (toISOString → 'Config snapshot YYYY-MM-DD HH:MM:SS', 35 chars).
    // A ko-KR toLocaleString() timestamp made 'Config snapshot ' + stamp 41+ chars → failed the macro name
    // validate (max 40) with PERMISSION_DENIED. Slice keeps it ≤ 40 no matter what.
    var stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    var snapName = ('Config snapshot ' + stamp).slice(0, 40);
    var rec = { id: id, name: snapName, description: 'settings + economy', data: JSON.stringify({ settings: A.data.settings || {}, economy: A.data.economy || {} }).slice(0, 60000), createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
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
      case 'btnRawUserGo': var nru = $('rawUserSelect').value || A.selectedUid; if (nru !== A.selectedUid) { A.rawDraft = {}; A.rawOps = {}; A.rawLeafDraft = {}; A.rawGrantOps = {}; } A.selectedUid = nru; clearRawPreviewState(); return forceRender();
      case 'btnRawBack': return rawBackToPicker();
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
    if ((el = t.closest('[data-ci-hard-del]'))) { ev.preventDefault(); return openCiHardDelete(el.getAttribute('data-ci-hard-del')); }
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
    if ((el = t.closest('[data-open-raw]'))) { ev.preventDefault(); var oru = el.getAttribute('data-open-raw'); if (!oru) return; if (oru !== A.selectedUid) { A.rawDraft = {}; A.rawOps = {}; A.rawLeafDraft = {}; A.rawGrantOps = {}; clearRawPreviewState(); } A.selectedUid = oru; return switchSub('rawEditor'); }
    if ((el = t.closest('[data-restart-user]'))) { ev.preventDefault(); return openRestartModal(el.getAttribute('data-restart-user')); }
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

  /* public API for the merged v1.1 / Wave 2 modules (same file: admin.js) */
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

/* ══════════════════════════════════════════════════════════════════════════
   MERGED MODULE — v1.1.0 admin features (formerly admin/admin-v3.js)
   Same scope-isolated IIFE, evaluated right after the core console module.
   ══════════════════════════════════════════════════════════════════════════ */
/* ============================================================================
   Clicker_Game — admin/admin.js · merged v1.1.0 module (formerly admin/admin-v3.js, 100% English UI)
   Adds: Ctrl/Cmd+K command palette, pinned quick actions, notification center,
   admin theme toggle, Economy Tuning, Live Ops (happy hour / boss / co-op /
   next event / pulses), Redeem codes & Polls, Custom Themes (contrast checker),
   Custom Achievements, QR Code generator (pure SVG), Groups/Tags, User Timeline,
   Inbox & Feedback inbox, Health Scanners, RTDB Usage Estimator, Live Content
   (changelog / fun facts / hall of fame / monthly archive), Governance &
   Security (lockdown, scheduled maintenance, advanced settings, permission
   presets, rule-health banner, re-auth lock, admin idle logout, roadmap).
   Uses window.ClickerAdminAPI exposed by admin.js — every write goes through
   save() with optional re-auth lock, double-submit guard and adminLogs hash chain.
   ========================================================================== */
(function () {
  'use strict';
  var API = window.ClickerAdminAPI; if (!API) return;
  var A = API.A, S = API.S, M = API.M, Big = API.Big, C = API.C;
  var $ = function (id) { return document.getElementById(id); };
  var esc = API.esc, f = API.f, now = API.now, dt = API.dt, ago = API.ago, toast = API.toast;
  var V3 = { busy: false, lastAct: now(), reauthAt: 0, paletteOpen: false, paletteIdx: 0, paletteItems: [], inspectUid: '', timelineUid: '', tagFilter: 'all', scannerOut: '', usageOut: '', qrText: 'https://click.jjy0205.site/', qrSize: 260, theme: 'light' };

  /* ── prefs (localStorage) ─────────────────────────────────────────────── */
  function pref(k, v) {
    try {
      if (v === undefined) return localStorage.getItem('clicker_admin_' + k);
      localStorage.setItem('clicker_admin_' + k, v);
    } catch (e) { }
    return v;
  }
  function reauthLockOn() { return pref('reauthlock') === '1'; }

  /* ── guarded write: double-submit guard (#234) + re-auth lock (#233) + log ── */
  async function gate() {
    if (reauthLockOn() && now() - V3.reauthAt > 120000) {
      var ok = await API.reauth('Admin re-auth lock: confirm this write');
      if (!ok) { toast('Write cancelled (re-auth lock)', 'err'); return false; }
      V3.reauthAt = now();
    }
    return true;
  }
  function guard(fn) {
    if (V3.busy) { return; }
    V3.busy = true;
    Promise.resolve().then(fn).catch(function (e) { toast('Failed: ' + (e && (e.code || e.message) || e), 'err'); }).then(function () { V3.busy = false; });
  }
  async function save(updates, action, before, after, note, reauthNeeded) {
    if (!(await gate())) return false;
    try {
      if (reauthNeeded) { var ok = await API.reauth(action); if (!ok) return false; }
      await S.update(updates);
      var keys = Object.keys(updates);
      var rec = API.logRec(action, keys.length === 1 ? keys[0] : (keys.length + ' paths'), before || null, after || updates, note || '');
      try { await S.set('adminLogs/' + rec.key, rec.rec); } catch (e0) { }
      try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.' + action, keys[0] || ''); } catch (e1) { }
      toast('Saved ✓ ' + action, 'ok');
      return true;
    } catch (e) { toast('Write failed: ' + (e && (e.code || e.message) || e), 'err'); return false; }
  }
  function settingsNow() { return Object.assign({}, A.data.settings || {}); }
  function economyNow() { return Object.assign({}, A.data.economy || {}); }
  function stamp(o) { o.updatedAt = now(); o.updatedBy = (A.user && A.user.uid) || ''; return o; }
  function num(id, def) { var el = $(id); if (!el) return def; var v = Number(el.value); return isFinite(v) ? v : def; }
  function val(id, def) { var el = $(id); return el ? el.value : (def === undefined ? '' : def); }
  function checked(id) { var el = $(id); return !!(el && el.checked); }
  function dtLocal(ms) { if (!ms) return ''; var d = new Date(ms - d0(ms)); return d.toISOString().slice(0, 16); }
  function d0(ms) { var d = new Date(ms); return d.getTimezoneOffset() * 60000; }
  function fromLocal(str) { if (!str) return 0; var t = Date.parse(str); return isFinite(t) ? t : 0; }
  function uidOptions(sel, onlyApproved) {
    return API.usersArr().filter(function (u) { return !onlyApproved || u.status === 'approved'; }).sort(function (a, b) { return String(a.email || '').localeCompare(String(b.email || '')); })
      .map(function (u) { return '<option value="' + esc(u.uid) + '"' + (u.uid === sel ? ' selected' : '') + '>' + esc((u.displayName || '?') + ' · ' + (u.email || u.uid)) + '</option>'; }).join('');
  }

  /* ══ 1) ECONOMY TUNING ═══════════════════════════════════════════════════ */
  var TUNE_FIELDS = [
    ['prestigeReqBase', 'Prestige requirement base', 1, 1e300, 1e26, 'step=1'],
    ['prestigeReqGrowth', 'Prestige requirement growth (× per level)', 1.0001, 1000, 1000, 'step=0.0001'],
    ['prestigeBonusPct', 'Prestige CPS bonus (+0.25 = +25% per level)', 0, 10, 0.25, 'step=0.01'],
    ['stardustGrant', 'Stardust granted per Prestige level', 0, 1000000, 25, 'step=1'],
    ['supernovaBonusPct', 'Supernova CPS bonus per Supernova', 0, 10, 0.5, 'step=0.01'],
    ['resonanceCap', 'Resonance max level (cap)', 1, 50, 20, 'step=1'],
    ['resonanceMaxMult', 'Resonance max multiplier', 1, 100, 3, 'step=0.1'],
    ['hyperdriveCap', 'Hyperdrive max level (cap)', 1, 50, 10, 'step=1'],
    ['hyperdriveMaxMult', 'Hyperdrive max multiplier', 1, 100, 2, 'step=0.1'],
    ['baseCritChance', 'Base crit chance (0.05 = 5%)', 0, 1, 0.05, 'step=0.005'],
    ['baseCritMult', 'Base crit multiplier', 1, 1000, 3, 'step=0.1'],
    ['comboCap', 'Combo cap (max taps)', 10, 10000, 400, 'step=1'],
    ['comboDecayMs', 'Combo decay window (ms)', 100, 600000, 1500, 'step=50'],
    ['offlineMinIdleSec', 'Offline min idle seconds', 0, 3600, 30, 'step=1'],
    ['catchupPerDay', 'Catch-up multiplier +% per missed day', 0, 1000, 0, 'step=1'],
    ['catchupGraceDays', 'Catch-up grace days', 0, 365, 0, 'step=1']
  ];
  function renderTuning() {
    var t = Object.assign({}, M.TUNING_DEFAULTS, (economyNow().tuning) || {});
    return '<h2 class="secTitle">🔧 Economy Tuning — <code>economy/tuning</code></h2>' +
      '<p class="muted" style="font-size:12.5px">Live constants read by every client on <code>computeDerived()</code>. Leave a field empty to use the default. Changes apply instantly to all players.</p>' +
      '<div class="card"><div class="grid cols-2">' + TUNE_FIELDS.map(function (x) {
        return '<div class="field"><label for="tune-' + x[0] + '">' + esc(x[1]) + ' <span class="muted">(default ' + x[4] + ')</span></label><input type="number" data-v3-tune="' + x[0] + '" id="tune-' + x[0] + '" min="' + x[2] + '" max="' + x[3] + '" ' + x[5] + ' value="' + esc(t[x[0]]) + '"></div>';
      }).join('') + '</div>' +
      '<div class="rowBtns"><button class="btn btn-primary" data-v3="tuning-save">💾 Save tuning</button><button class="btn" data-v3="tuning-reset">↺ Fill defaults</button>' +
      '<button class="btn btn-danger" data-v3="tuning-clear">Clear overrides (use defaults)</button></div>' +
      '<p class="muted" style="font-size:12px">Balance note: milestone bonus (+25% per 10/25/50/100/200 owned) is tuned into the default table to keep the ~24 h endgame clear. Verify with <code>node scripts/verify_balance.js</code> after big changes.</p></div>';
  }
  async function saveTuning() {
    var t = {}; TUNE_FIELDS.forEach(function (x) { var v = num('tune-' + x[0], NaN); if (isFinite(v)) t[x[0]] = v; });
    var e = economyNow(); var before = e.tuning || null; e.tuning = t; stamp(e);
    await save({ economy: e }, 'economy.tuning', before, t, 'Economy tuning updated');
    API.forceRender();
  }

  /* ══ 2) LIVE OPS ═════════════════════════════════════════════════════════ */
  var WEEKDAYS = ['Every day', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function renderLiveOps() {
    var e = economyNow();
    var hh = Object.assign({ enabled: false, mult: 2, weekday: -1, startHour: 14, endHour: 16 }, e.happyHour || {});
    var ne = Object.assign({ enabled: false, titleEn: '', titleKo: '', at: 0 }, e.nextEvent || {});
    var gb = Object.assign({ id: '', active: false, name: '', emoji: '🐲', hpMax: 1000, hpLeft: 1000, rewardPct: 5, rewardStardust: 10, endsAt: 0 }, e.globalBoss || {});
    var cg = Object.assign({ id: '', active: false, titleEn: '', titleKo: '', metric: 'lifetime', target: 1e12, rewardType: 'stardust', rewardValue: 50, themeId: '', endsAt: 0 }, e.coopGoal || {});
    var gp = e.globalPulse || {};
    var hourOpts = function (sel) { var h = ''; for (var i = 0; i <= 24; i++) h += '<option value="' + i + '"' + (i === sel ? ' selected' : '') + '>' + i + ':00</option>'; return h; };
    return '<h2 class="secTitle">🎯 Live Ops — Happy Hour · Boss · Co-op · Next Event · Pulses</h2>' +
      // Happy Hour (#126)
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🎉 Recurring Happy Hour — <code>economy/happyHour</code> <span class="muted" style="font-weight:400;font-size:12px">(KST window)</span></h3>' +
      '<div class="inline"><label class="chk"><input type="checkbox" id="hhEnabled"' + (hh.enabled ? ' checked' : '') + '> Enabled</label>' +
      '<div class="field"><label>Multiplier (×)</label><input type="number" id="hhMult" min="1" max="10" step="0.5" value="' + hh.mult + '"></div>' +
      '<div class="field"><label>Day</label><select id="hhWeekday">' + WEEKDAYS.map(function (w, i) { return '<option value="' + (i - 1) + '"' + ((i - 1) === hh.weekday ? ' selected' : '') + '>' + w + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Start hour</label><select id="hhStart">' + hourOpts(hh.startHour) + '</select></div>' +
      '<div class="field"><label>End hour</label><select id="hhEnd">' + hourOpts(hh.endHour) + '</select></div>' +
      '<button class="btn btn-primary" data-v3="hh-save">Save Happy Hour</button></div></div>' +
      // Next event countdown (#127)
      '<div class="card"><h3 class="subTitle" style="margin-top:0">⏰ Next Event countdown banner — <code>economy/nextEvent</code></h3>' +
      '<div class="inline"><label class="chk"><input type="checkbox" id="neEnabled"' + (ne.enabled ? ' checked' : '') + '> Show countdown</label>' +
      '<div class="field"><label>Title (EN)</label><input type="text" id="neTitleEn" maxlength="60" value="' + esc(ne.titleEn) + '"></div>' +
      '<div class="field"><label>Title (KO)</label><input type="text" id="neTitleKo" maxlength="60" value="' + esc(ne.titleKo) + '"></div>' +
      '<div class="field"><label>Event time</label><input type="datetime-local" id="neAt" value="' + dtLocal(ne.at) + '"></div>' +
      '<button class="btn btn-primary" data-v3="ne-save">Save countdown</button></div></div>' +
      // Global Boss (#128-129)
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🐲 Global Boss / Pinata — <code>economy/globalBoss</code></h3>' +
      '<p class="muted" style="font-size:12px">Players may only DECREMENT <code>hpLeft</code> while active (rules-enforced). Defeating it grants everyone a reward once.</p>' +
      '<div class="inline"><div class="field"><label>Boss id</label><input type="text" id="gbId" maxlength="40" value="' + esc(gb.id || ('boss-' + now())) + '"></div>' +
      '<div class="field"><label>Name</label><input type="text" id="gbName" maxlength="40" value="' + esc(gb.name || 'Star Pinata') + '"></div>' +
      '<div class="field"><label>Emoji</label><input type="text" id="gbEmoji" maxlength="8" value="' + esc(gb.emoji) + '" style="width:70px"></div>' +
      '<div class="field"><label>HP max</label><input type="number" id="gbHpMax" min="1" step="1" value="' + gb.hpMax + '"></div>' +
      '<div class="field"><label>HP left</label><input type="number" id="gbHpLeft" min="0" step="1" value="' + gb.hpLeft + '"></div>' +
      '<div class="field"><label>Reward %</label><input type="number" id="gbRewardPct" min="0" max="100" value="' + gb.rewardPct + '"></div>' +
      '<div class="field"><label>Reward ✦</label><input type="number" id="gbRewardStar" min="0" max="1000000" value="' + gb.rewardStardust + '"></div>' +
      '<div class="field"><label>Ends at</label><input type="datetime-local" id="gbEnds" value="' + dtLocal(gb.endsAt) + '"></div>' +
      '<button class="btn btn-primary" data-v3="gb-save">Save boss</button>' +
      (gb.active ? '<button class="btn btn-danger" data-v3="gb-stop">Stop boss</button>' : '<button class="btn btn-ok" data-v3="gb-start">▶ Start / refresh HP</button>') +
      '</div><p class="muted" style="font-size:12px">Status: ' + (gb.active ? '🟢 ACTIVE — ' + f(gb.hpLeft) + ' / ' + f(gb.hpMax) + ' HP left' : '⚪ inactive') + '</p></div>' +
      // Co-op Goal (#380-381)
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🤝 Shared Co-op Goal — <code>economy/coopGoal</code></h3>' +
      '<div class="inline"><div class="field"><label>Goal id</label><input type="text" id="cgId" maxlength="40" value="' + esc(cg.id || ('coop-' + now())) + '"></div>' +
      '<div class="field"><label>Title (EN)</label><input type="text" id="cgTitleEn" maxlength="60" value="' + esc(cg.titleEn) + '"></div>' +
      '<div class="field"><label>Title (KO)</label><input type="text" id="cgTitleKo" maxlength="60" value="' + esc(cg.titleKo) + '"></div>' +
      '<div class="field"><label>Target (sum of public lifetime scores)</label><input type="number" id="cgTarget" min="1" step="1" value="' + cg.target + '"></div>' +
      '<div class="field"><label>Reward type</label><select id="cgRewardType"><option value="stardust"' + (cg.rewardType === 'stardust' ? ' selected' : '') + '>Stardust</option><option value="score"' + (cg.rewardType === 'score' ? ' selected' : '') + '>Score</option><option value="theme"' + (cg.rewardType === 'theme' ? ' selected' : '') + '>Theme</option></select></div>' +
      '<div class="field"><label>Reward value</label><input type="number" id="cgRewardValue" min="0" step="1" value="' + cg.rewardValue + '"></div>' +
      '<div class="field"><label>Theme id (for theme reward)</label><input type="text" id="cgThemeId" maxlength="40" value="' + esc(cg.themeId) + '"></div>' +
      '<div class="field"><label>Ends at</label><input type="datetime-local" id="cgEnds" value="' + dtLocal(cg.endsAt) + '"></div>' +
      '<button class="btn btn-primary" data-v3="cg-save">Save goal</button>' + (cg.active ? '<button class="btn btn-danger" data-v3="cg-stop">Deactivate</button>' : '<button class="btn btn-ok" data-v3="cg-start">▶ Activate</button>') + '</div></div>' +
      // Global pulses
      '<div class="card"><h3 class="subTitle" style="margin-top:0">⚡ Global Pulses — <code>economy/globalPulse</code> <span class="muted" style="font-weight:400;font-size:12px">(last: ' + esc(gp.type || '—') + ' ' + esc(ago(gp.at)) + ')</span></h3>' +
      '<div class="rowBtns"><button class="btn" data-v3="pulse" data-type="fireworks">🎆 Fireworks</button><button class="btn" data-v3="pulse" data-type="storm">🌩️ Gold Storm (5 goldens in 60 s)</button>' +
      '<button class="btn" data-v3="pulse" data-type="meteor">☄️ Meteor shower (+1 event coin)</button><button class="btn" data-v3="pulse" data-type="forcesave">💾 Force everyone to save</button>' +
      '<button class="btn btn-danger" data-v3="pulse" data-type="reload">🔄 Reload everyone (5 s)</button></div></div>';
  }
  async function saveHappyHour() {
    var e = economyNow(); e.happyHour = { enabled: checked('hhEnabled'), mult: Math.min(10, Math.max(1, num('hhMult', 2))), weekday: num('hhWeekday', -1), startHour: Math.min(23, Math.max(0, Math.floor(num('hhStart', 14)))), endHour: Math.min(24, Math.max(0, Math.floor(num('hhEnd', 16)))) };
    stamp(e); await save({ economy: e }, 'economy.happyHour', null, e.happyHour, '');
    API.forceRender();
  }
  async function saveNextEvent() {
    var e = economyNow(); e.nextEvent = { enabled: checked('neEnabled'), titleEn: val('neTitleEn').slice(0, 60), titleKo: val('neTitleKo').slice(0, 60), at: fromLocal(val('neAt')) };
    stamp(e); await save({ economy: e }, 'economy.nextEvent', null, e.nextEvent, ''); API.forceRender();
  }
  async function saveGlobalBoss(activate) {
    var e = economyNow(); var cur = e.globalBoss || {};
    var hpMax = Math.max(1, Math.floor(num('gbHpMax', 1000)));
    var hpLeft = activate ? Math.max(0, Math.floor(num('gbHpLeft', hpMax))) : Math.max(0, Math.floor(num('gbHpLeft', cur.hpLeft || hpMax)));
    if (activate && hpLeft <= 0) hpLeft = hpMax;
    e.globalBoss = { id: val('gbId').slice(0, 40) || ('boss-' + now()), active: activate === undefined ? !!cur.active : activate, name: val('gbName').slice(0, 40) || 'Boss', emoji: val('gbEmoji').slice(0, 8) || '🐲', hpMax: hpMax, hpLeft: Math.min(hpLeft, hpMax), startedAt: (cur.id === val('gbId') && cur.startedAt) || now(), endsAt: fromLocal(val('gbEnds')) || now() + 3600000, rewardPct: Math.min(100, Math.max(0, num('gbRewardPct', 5))), rewardStardust: Math.max(0, Math.floor(num('gbRewardStar', 10))) };
    stamp(e); await save({ economy: e }, 'economy.globalBoss', null, { id: e.globalBoss.id, active: e.globalBoss.active, hp: e.globalBoss.hpLeft }, ''); API.forceRender();
  }
  async function saveCoop(activate) {
    var e = economyNow(); var cur = e.coopGoal || {};
    var target = Math.max(1, num('cgTarget', 1e12));
    e.coopGoal = { id: val('cgId').slice(0, 40) || ('coop-' + now()), active: activate === undefined ? !!cur.active : activate, titleEn: val('cgTitleEn').slice(0, 60), titleKo: val('cgTitleKo').slice(0, 60), metric: 'lifetime', target: target, rewardType: val('cgRewardType') || 'stardust', rewardValue: Math.max(0, num('cgRewardValue', 50)), themeId: val('cgThemeId').slice(0, 40), endsAt: fromLocal(val('cgEnds')) || 0 };
    stamp(e); await save({ economy: e }, 'economy.coopGoal', null, { id: e.coopGoal.id, active: e.coopGoal.active, target: target }, ''); API.forceRender();
  }
  async function firePulse(type) {
    var e = economyNow(); e.globalPulse = { id: 'pulse-' + now(), type: type, at: now() };
    await save({ economy: e }, 'economy.pulse.' + type, null, e.globalPulse, 'Global pulse fired');
  }

  /* ══ 3) REDEEM CODES & POLLS ═════════════════════════════════════════════ */
  function renderRedeem() {
    var codes = Object.keys(A.data.redeemCodes || {}).map(function (k) { return Object.assign({ _id: k }, A.data.redeemCodes[k] || {}); }).filter(function (c) { return c.deleted !== true; }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var claims = A.data.redeemClaims || {};
    var used = {}; Object.keys(claims).forEach(function (uid) { Object.keys(claims[uid] || {}).forEach(function (c) { if (claims[uid][c] && claims[uid][c].deleted !== true) used[c] = (used[c] || 0) + 1; }); });
    var polls = Object.keys(A.data.polls || {}).map(function (k) { return Object.assign({ _id: k }, A.data.polls[k] || {}); }).filter(function (p) { return p.deleted !== true; });
    return '<h2 class="secTitle">🎟️ Redeem Codes · Community Polls</h2>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">➕ New redeem code — <code>redeemCodes/&lt;CODE&gt;</code></h3>' +
      '<div class="inline"><div class="field"><label>Code (3–24 A-Z 0-9 _ -)</label><input type="text" id="rcCode" maxlength="24" placeholder="SAVE10" style="text-transform:uppercase"></div>' +
      '<div class="field"><label>Reward</label><select id="rcType"><option value="score">score</option><option value="stardust">stardust</option><option value="eventCurrency">eventCurrency</option><option value="theme">theme</option><option value="cps_bonus">cps_bonus (permanent +%)</option></select></div>' +
      '<div class="field"><label>Value</label><input type="number" id="rcValue" min="0" step="1" value="10000"></div>' +
      '<div class="field"><label>Theme id (theme reward)</label><input type="text" id="rcTheme" maxlength="40" placeholder="nebula"></div>' +
      '<div class="field"><label>Max uses</label><input type="number" id="rcMax" min="1" step="1" value="50"></div>' +
      '<div class="field"><label>Expires (empty = never)</label><input type="datetime-local" id="rcExp"></div>' +
      '<div class="field"><label>Note</label><input type="text" id="rcNote" maxlength="200"></div>' +
      '<button class="btn btn-primary" data-v3="rc-create">Create code</button></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🎟️ Codes (' + codes.length + ')</h3>' +
      (codes.length ? '<table class="tbl"><thead><tr><th>Code</th><th>Reward</th><th>Uses</th><th>Expires</th><th>Active</th><th>Claims</th><th></th></tr></thead><tbody>' +
        codes.map(function (c) {
          return '<tr><td><code>' + esc(c._id) + '</code></td><td>' + esc(c.rewardType) + ' · ' + f(c.rewardValue || 0) + (c.themeId ? ' · ' + esc(c.themeId) : '') + '</td>' +
            '<td>' + (c.uses || 0) + ' / ' + (c.maxUses || 0) + '</td><td>' + (c.expiresAt ? dt(c.expiresAt) : 'never') + '</td>' +
            '<td>' + (c.active ? '<span class="pill ok">ACTIVE</span>' : '<span class="pill">off</span>') + '</td><td>' + (used[c._id] || 0) + '</td>' +
            '<td><button class="btn small" data-v3="rc-toggle" data-id="' + esc(c._id) + '">' + (c.active ? 'Deactivate' : 'Activate') + '</button> ' +
            '<button class="btn small btn-danger" data-v3="rc-delete" data-id="' + esc(c._id) + '">Soft-delete</button></td></tr>';
        }).join('') + '</tbody></table>' : '<p class="muted">No codes yet.</p>') + '</div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">📊 New community poll — <code>polls/&lt;id&gt;</code></h3>' +
      '<div class="inline"><div class="field"><label>Question (EN)</label><input type="text" id="plQ" maxlength="120"></div><div class="field"><label>Question (KO)</label><input type="text" id="plQKo" maxlength="120"></div>' +
      '<div class="field"><label>Option A (EN)</label><input type="text" id="plA" maxlength="60"></div><div class="field"><label>Option A (KO)</label><input type="text" id="plAKo" maxlength="60"></div>' +
      '<div class="field"><label>Option B (EN)</label><input type="text" id="plB" maxlength="60"></div><div class="field"><label>Option B (KO)</label><input type="text" id="plBKo" maxlength="60"></div>' +
      '<div class="field"><label>Closes (optional)</label><input type="datetime-local" id="plClose"></div><button class="btn btn-primary" data-v3="poll-create">Create poll</button></div>' +
      (polls.length ? '<table class="tbl"><thead><tr><th>Question</th><th>Active</th><th>Closes</th><th></th></tr></thead><tbody>' + polls.map(function (p) {
        return '<tr><td>' + esc(p.question) + ' <span class="muted">/ ' + esc(p.questionKo || '') + '</span></td><td>' + (p.active ? '<span class="pill ok">ACTIVE</span>' : '<span class="pill">closed</span>') + '</td><td>' + (p.closesAt ? dt(p.closesAt) : '—') + '</td>' +
          '<td><button class="btn small" data-v3="poll-toggle" data-id="' + esc(p._id) + '">' + (p.active ? 'Close' : 'Reopen') + '</button> <button class="btn small btn-danger" data-v3="poll-delete" data-id="' + esc(p._id) + '">Soft-delete</button></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted" style="margin-top:8px">No polls yet.</p>') + '</div>';
  }
  async function createRedeemCode() {
    var code = val('rcCode').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) { toast('Code must be 3–24 chars: A-Z, 0-9, _ or -', 'err'); return; }
    if ((A.data.redeemCodes || {})[code]) { toast('That code already exists', 'err'); return; }
    var rec = { id: 'code-' + now().toString(36), code: code, rewardType: val('rcType') || 'score', rewardValue: Math.max(0, num('rcValue', 0)), themeId: val('rcTheme').slice(0, 40), maxUses: Math.max(1, Math.floor(num('rcMax', 1))), uses: 0, expiresAt: fromLocal(val('rcExp')), active: true, note: val('rcNote').slice(0, 200), createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    var u = {}; u['redeemCodes/' + code] = rec;
    if (await save(u, 'redeem.create', null, { code: code, reward: rec.rewardType + ':' + rec.rewardValue }, 'Redeem code created')) { API.forceRender(); }
  }
  async function toggleRedeem(id) {
    var c = (A.data.redeemCodes || {})[id]; if (!c) return; var u = {}; u['redeemCodes/' + id + '/active'] = !c.active; u['redeemCodes/' + id + '/updatedAt'] = now();
    if (await save(u, 'redeem.toggle', { active: c.active }, { active: !c.active }, '')) { API.forceRender(); }
  }
  async function deleteRedeem(id) {
    var c = (A.data.redeemCodes || {})[id]; if (!c) return; if (!await API.confirm('Soft-delete code ' + id + '?')) return;
    var u = {}; u['redeemCodes/' + id + '/deleted'] = true; u['redeemCodes/' + id + '/active'] = false; u['redeemCodes/' + id + '/updatedAt'] = now();
    if (await save(u, 'redeem.delete', { code: id }, { deleted: true }, 'Redeem code soft-deleted')) { API.forceRender(); }
  }
  async function createPoll() {
    var q = val('plQ').trim(); if (!q) { toast('Question is required', 'err'); return; }
    var id = 'poll-' + now().toString(36);
    var rec = { id: id, question: q.slice(0, 120), questionKo: val('plQKo').slice(0, 120), optionA: (val('plA').trim() || 'A').slice(0, 60), optionAKo: val('plAKo').slice(0, 60), optionB: (val('plB').trim() || 'B').slice(0, 60), optionBKo: val('plBKo').slice(0, 60), active: true, closesAt: fromLocal(val('plClose')), createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    var u = {}; u['polls/' + id] = rec;
    if (await save(u, 'poll.create', null, { question: rec.question }, '')) { API.forceRender(); }
  }
  async function togglePoll(id) {
    var p = (A.data.polls || {})[id]; if (!p) return; var u = {}; u['polls/' + id + '/active'] = !p.active; u['polls/' + id + '/updatedAt'] = now();
    if (await save(u, 'poll.toggle', { active: p.active }, { active: !p.active }, '')) { API.forceRender(); }
  }
  async function deletePoll(id) {
    if (!await API.confirm('Soft-delete this poll?')) return;
    var u = {}; u['polls/' + id + '/deleted'] = true; u['polls/' + id + '/active'] = false; u['polls/' + id + '/updatedAt'] = now();
    if (await save(u, 'poll.delete', { id: id }, { deleted: true }, '')) { API.forceRender(); }
  }

  /* ══ 4) CUSTOM THEMES (with contrast checker) ════════════════════════════ */
  var CT_DEFAULT = { bg1: '#0f172a', bg2: '#1e293b', panel: '#111827', accent: '#f59e0b', accent2: '#fbbf24', text: '#f8fafc', bar: '#334155', bar2: '#0b1220' };
  var CT_FIELDS = [['bg1', 'Background 1'], ['bg2', 'Background 2'], ['panel', 'Panel'], ['accent', 'Accent'], ['accent2', 'Accent 2'], ['text', 'Text'], ['bar', 'Bar'], ['bar2', 'Bar 2']];
  function hexLum(hex) {
    hex = String(hex || '').replace('#', '');
    if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return 0;
    var rgb = [0, 2, 4].map(function (i) { var c = parseInt(hex.substr(i, 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }
  function contrastRatio(a, b) { var la = hexLum(a), lb = hexLum(b); var hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); }
  function contrastReport(bg1, panel, text, accent) {
    var rows = [['text / bg1', contrastRatio(text, bg1)], ['text / panel', contrastRatio(text, panel)], ['accent / bg1', contrastRatio(accent, bg1)], ['accent / panel', contrastRatio(accent, panel)]];
    return rows.map(function (r) {
      var v = r[1]; var grade = v >= 7 ? 'AAA' : (v >= 4.5 ? 'AA' : (v >= 3 ? 'AA large' : 'FAIL'));
      var cls = v >= 4.5 ? 'ok' : (v >= 3 ? 'warn' : 'bad');
      return '<div class="ctRow"><span>' + esc(r[0]) + '</span><b class="ct-' + cls + '">' + v.toFixed(2) + ':1</b><span class="ct-' + cls + '">' + grade + '</span></div>';
    }).join('');
  }
  function renderThemes() {
    var themes = Object.keys(A.data.customThemes || {}).map(function (k) { return Object.assign({ _id: k }, A.data.customThemes[k] || {}); }).filter(function (t) { return t.deleted !== true; });
    var d = CT_DEFAULT;
    return '<h2 class="secTitle">🎨 Custom Themes Creator — <code>customThemes/&lt;id&gt;</code></h2>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">➕ New theme</h3>' +
      '<div class="inline"><div class="field"><label>Theme id (A-Z 0-9 _ -)</label><input type="text" id="ctId" maxlength="40" placeholder="ct-aurora"></div>' +
      '<div class="field"><label>Name</label><input type="text" id="ctName" maxlength="40" placeholder="Aurora"></div>' +
      '<div class="field"><label>Icon</label><input type="text" id="ctIcon" maxlength="8" value="✨" style="width:64px"></div>' +
      '<div class="field"><label>Particle</label><select id="ctParticle"><option value="none">none</option><option value="stars">stars</option><option value="snow">snow</option><option value="leaves">leaves</option><option value="bats">bats</option><option value="bubbles">bubbles</option><option value="matrix">matrix</option><option value="rain">rain</option></select></div>' +
      '<div class="field"><label>CPS bonus (0–1)</label><input type="number" id="ctBonus" min="0" max="1" step="0.01" value="0.1"></div>' +
      '<div class="field"><label>Cost</label><input type="number" id="ctCost" min="0" step="1" value="5000"></div>' +
      '<div class="field"><label>Currency</label><select id="ctCurrency"><option value="score">score</option><option value="stardust">stardust</option></select></div>' +
      '<div class="field"><label>Unlock mode</label><select id="ctUnlock"><option value="shop">shop</option><option value="admin">admin-only (grant)</option></select></div></div>' +
      '<div class="grid cols-4">' + CT_FIELDS.map(function (x) { return '<div class="field"><label>' + x[1] + '</label><input type="color" data-ct-color="' + x[0] + '" value="' + d[x[0]] + '"> <code class="ctHex" data-ct-hex="' + x[0] + '">' + d[x[0]] + '</code></div>'; }).join('') + '</div>' +
      '<div class="inline" style="margin-top:8px"><div class="card ctPreview" id="ctPreview" style="flex:1;min-width:240px"><b>Preview</b><p>Text on background · <span class="ctAccent">Accent link</span></p><span class="btn small" aria-hidden="true">Button preview</span></div>' +
      '<div class="card" id="ctContrast" style="min-width:240px">' + contrastReport(d.bg1, d.panel, d.text, d.accent) + '</div></div>' +
      '<div class="rowBtns"><button class="btn btn-primary" data-v3="ct-create">Create theme</button></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🎨 Existing custom themes (' + themes.length + ')</h3>' +
      (themes.length ? themes.map(function (t) {
        return '<div class="inline ctListRow" style="justify-content:space-between"><span><span style="display:inline-block;width:34px;height:26px;border-radius:8px;vertical-align:middle;background:linear-gradient(135deg,' + esc(t.bg1) + ',' + esc(t.bg2) + ');border:2px solid ' + esc(t.accent) + '"></span> ' + esc(t.icon) + ' <b>' + esc(t.name) + '</b> <code>' + esc(t._id) + '</code> <span class="pill">+' + Math.round((t.bonus || 0) * 100) + '% CPS</span> <span class="pill">' + esc(t.unlockMode) + ' · ' + f(t.cost || 0) + ' ' + esc(t.currency) + '</span></span>' +
          '<span><button class="btn small" data-v3="ct-edit" data-id="' + esc(t._id) + '">Load to form</button> <button class="btn small btn-danger" data-v3="ct-delete" data-id="' + esc(t._id) + '">Soft-delete</button></span></div>';
      }).join('') : '<p class="muted">No custom themes yet.</p>') + '</div>';
  }
  function ctColors() { var o = {}; CT_FIELDS.forEach(function (x) { var el = document.querySelector('[data-ct-color="' + x[0] + '"]'); o[x[0]] = el ? el.value : CT_DEFAULT[x[0]]; }); return o; }
  function refreshCtPreview() {
    var c = ctColors();
    var pv = $('ctPreview'); if (pv) { pv.style.background = 'linear-gradient(135deg,' + c.bg1 + ',' + c.bg2 + ')'; pv.style.color = c.text; var acc = pv.querySelector('.ctAccent'); if (acc) acc.style.color = c.accent; }
    var box = $('ctContrast'); if (box) box.innerHTML = contrastReport(c.bg1, c.panel, c.text, c.accent);
    CT_FIELDS.forEach(function (x) { var h = document.querySelector('[data-ct-hex="' + x[0] + '"]'); if (h) h.textContent = c[x[0]]; });
  }
  async function createCustomTheme() {
    var id = val('ctId').trim(); if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(id)) { toast('Theme id must be 2–40 chars starting with a letter/digit', 'err'); return; }
    var c = ctColors();
    var rec = Object.assign({ id: id, name: val('ctName').trim().slice(0, 40) || id, icon: val('ctIcon').slice(0, 8) || '✨', particle: val('ctParticle') || 'none', bonus: Math.min(1, Math.max(0, num('ctBonus', 0))), cost: Math.max(0, num('ctCost', 0)), currency: val('ctCurrency') || 'score', unlockMode: val('ctUnlock') || 'shop', createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false }, c);
    var u = {}; u['customThemes/' + id] = rec;
    if (await save(u, 'theme.create', null, { id: id, name: rec.name }, '')) { API.forceRender(); }
  }
  function loadThemeToForm(id) {
    var t = (A.data.customThemes || {})[id]; if (!t) return;
    $('ctId').value = t.id; $('ctName').value = t.name; $('ctIcon').value = t.icon || '✨'; $('ctParticle').value = t.particle || 'none';
    $('ctBonus').value = t.bonus || 0; $('ctCost').value = t.cost || 0; $('ctCurrency').value = t.currency || 'score'; $('ctUnlock').value = t.unlockMode || 'shop';
    CT_FIELDS.forEach(function (x) { var el = document.querySelector('[data-ct-color="' + x[0] + '"]'); if (el) el.value = t[x[0]] || CT_DEFAULT[x[0]]; });
    refreshCtPreview(); toast('Loaded ' + id + ' into the form', 'ok');
  }
  async function deleteCustomTheme(id) { if (!await API.confirm('Soft-delete theme ' + id + '?')) return; var u = {}; u['customThemes/' + id + '/deleted'] = true; u['customThemes/' + id + '/updatedAt'] = now(); if (await save(u, 'theme.delete', { id: id }, { deleted: true }, '')) API.forceRender(); }

  /* ══ 5) CUSTOM ACHIEVEMENTS ══════════════════════════════════════════════ */
  function renderAchievements() {
    var list = Object.keys(A.data.customAchievements || {}).map(function (k) { return Object.assign({ _id: k }, A.data.customAchievements[k] || {}); }).filter(function (a) { return a.deleted !== true; });
    return '<h2 class="secTitle">🎓 Custom Achievements — <code>customAchievements/&lt;id&gt;</code></h2>' +
      '<div class="card"><div class="inline"><div class="field"><label>Id</label><input type="text" id="caId" maxlength="40" placeholder="ca-clicks-10k"></div>' +
      '<div class="field"><label>Icon</label><input type="text" id="caIcon" maxlength="8" value="🏅" style="width:64px"></div>' +
      '<div class="field"><label>Name (EN)</label><input type="text" id="caNameEn" maxlength="60"></div><div class="field"><label>Name (KO)</label><input type="text" id="caNameKo" maxlength="60"></div>' +
      '<div class="field"><label>Description (EN)</label><input type="text" id="caDescEn" maxlength="200"></div><div class="field"><label>Description (KO)</label><input type="text" id="caDescKo" maxlength="200"></div>' +
      '<div class="field"><label>Metric</label><select id="caMetric"><option value="clicks">clicks</option><option value="score">score</option><option value="lifetimeScore">lifetimeScore</option><option value="ownedTotal">ownedTotal</option><option value="streak">streak</option><option value="stardust">stardust</option><option value="epics">epics</option></select></div>' +
      '<div class="field"><label>Target</label><input type="number" id="caTarget" min="1" step="1" value="1000"></div>' +
      '<button class="btn btn-primary" data-v3="ca-create">Create achievement</button></div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🎓 Existing (' + list.length + ')</h3>' +
      (list.length ? '<table class="tbl"><thead><tr><th>Id</th><th>Name</th><th>Metric</th><th>Target</th><th></th></tr></thead><tbody>' + list.map(function (a) {
        return '<tr><td>' + esc(a.icon || '🏅') + ' <code>' + esc(a._id) + '</code></td><td>' + esc(a.nameEn) + ' <span class="muted">/ ' + esc(a.nameKo || '') + '</span></td><td>' + esc(a.metric) + '</td><td>' + f(a.target) + '</td><td><button class="btn small btn-danger" data-v3="ca-delete" data-id="' + esc(a._id) + '">Soft-delete</button></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">None yet.</p>') + '</div>';
  }
  async function createCustomAch() {
    var id = val('caId').trim(); if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(id)) { toast('Id must be 2–40 chars', 'err'); return; }
    var rec = { id: id, icon: val('caIcon').slice(0, 8) || '🏅', nameEn: (val('caNameEn').trim() || id).slice(0, 60), nameKo: val('caNameKo').slice(0, 60), descEn: val('caDescEn').slice(0, 200), descKo: val('caDescKo').slice(0, 200), metric: val('caMetric') || 'clicks', target: Math.max(1, num('caTarget', 1)), createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    var u = {}; u['customAchievements/' + id] = rec;
    if (await save(u, 'achievement.create', null, { id: id }, '')) API.forceRender();
  }
  async function deleteCustomAch(id) { if (!await API.confirm('Soft-delete achievement ' + id + '?')) return; var u = {}; u['customAchievements/' + id + '/deleted'] = true; u['customAchievements/' + id + '/updatedAt'] = now(); if (await save(u, 'achievement.delete', { id: id }, { deleted: true }, '')) API.forceRender(); }

  /* ══ 6) QR CODE GENERATOR (pure SVG, no network) ════════════════════════ */
  function renderQr() {
    var url = V3.qrText || 'https://click.jjy0205.site/';
    return '<h2 class="secTitle">📱 QR Code Generator — pure client-side SVG</h2>' +
      '<div class="card"><div class="inline"><div class="field"><label>Link / text (max ~250 chars, v10-L)</label><input type="text" id="qrInput" maxlength="260" value="' + esc(url) + '" style="min-width:320px"></div>' +
      '<div class="field"><label>Size (px)</label><input type="number" id="qrSize" min="120" max="640" step="20" value="' + V3.qrSize + '"></div>' +
      '<button class="btn btn-primary" data-v3="qr-gen">Generate</button><button class="btn" data-v3="qr-preset" data-url="https://click.jjy0205.site/">Game</button><button class="btn" data-v3="qr-preset" data-url="https://click.jjy0205.site/admin/">Admin</button><button class="btn" data-v3="qr-preset" data-url="https://click.jjy0205.site/rules.html">Rules</button></div>' +
      '<div id="qrOut" class="qrOut">' + qrSvgHtml(url, V3.qrSize) + '</div>' +
      '<div class="rowBtns"><button class="btn small" data-v3="qr-download-svg">⬇ Download SVG</button><button class="btn small" data-v3="qr-download-png">⬇ Download PNG</button><button class="btn small" data-v3="qr-copy">📋 Copy link</button></div>' +
      '<p class="muted" style="font-size:12px">Generated locally by <code>js/qrcode.js</code> (byte mode, ECC-L, versions 1–10). No third-party service is contacted.</p></div>';
  }
  function qrSvgHtml(text, size) {
    if (!window.ClickerQR || !text) return '<p class="muted">Enter a link and press Generate.</p>';
    try { return window.ClickerQR.svg(text, { size: size || 260, margin: 2 }); } catch (e) { return '<p class="msg">QR error: ' + esc(e.message || e) + '</p>'; }
  }
  function downloadQrSvg() {
    var s = qrSvgHtml(V3.qrText, 0 || 320); if (!s.startsWith('<svg')) return;
    var blob = new Blob([s], { type: 'image/svg+xml' }); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'clicker-qr.svg'; document.body.appendChild(a); a.click(); a.remove();
  }
  function downloadQrPng() {
    try {
      var q = window.ClickerQR.matrix(V3.qrText); var scale = 8, margin = 2, N = (q.size + margin * 2) * scale;
      var c = document.createElement('canvas'); c.width = c.height = N; var g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, N, N); g.fillStyle = '#000000';
      for (var r = 0; r < q.size; r++) for (var col = 0; col < q.size; col++) if (q.rows[r][col]) g.fillRect((col + margin) * scale, (r + margin) * scale, scale, scale);
      var a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'clicker-qr.png'; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { toast('QR PNG failed: ' + (e.message || e), 'err'); }
  }

  /* ══ 7) GROUPS · TAGS ════════════════════════════════════════════════════ */
  function tagsOf(uid) { var u = (A.data.users || {})[uid] || {}; return Object.keys(u.tags || {}).filter(function (k) { return u.tags[k] === true; }); }
  function allTags() { var set = {}; Object.keys(A.data.users || {}).forEach(function (uid) { tagsOf(uid).forEach(function (t) { set[t] = (set[t] || 0) + 1; }); }); return Object.keys(set).sort(); }
  function renderTags() {
    var tags = allTags();
    var users = API.usersArr().filter(function (u) { return A.tagFilter === 'all' || tagsOf(u.uid).indexOf(A.tagFilter) >= 0; });
    return '<h2 class="secTitle">🏷️ Groups · Tags — <code>users/&lt;uid&gt;/tags</code></h2>' +
      '<div class="card"><p class="muted" style="font-size:12.5px">Tags mirror onto the leaderboard as the player <b>group</b> (users keep them — rules never let a player change or wipe a tag). Filter by tag:</p>' +
      '<div class="inline"><button class="btn small ' + (A.tagFilter === 'all' ? 'btn-primary' : '') + '" data-v3="tag-filter" data-tag="all">All (' + API.usersArr().length + ')</button>' +
      tags.map(function (t) { return '<button class="btn small ' + (A.tagFilter === t ? 'btn-primary' : '') + '" data-v3="tag-filter" data-tag="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div></div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🧹 Bulk tag</h3><div class="inline"><div class="field"><label>Tag name (A-Z 0-9 space _ -)</label><input type="text" id="bulkTagInput" maxlength="24" placeholder="class-1-2"></div>' +
      '<button class="btn btn-primary" data-v3="bulk-tag-add">Add tag to checked users</button><button class="btn btn-danger" data-v3="bulk-tag-rm">Remove tag from checked users</button>' +
      '<span class="muted">Checked: <b id="v3TagCheckedCount">0</b></span></div></div>' +
      '<div class="card"><table class="tbl"><thead><tr><th></th><th>Player</th><th>Status</th><th>Tags</th><th>Add tag</th></tr></thead><tbody>' +
      users.map(function (u) {
        var tg = tagsOf(u.uid);
        return '<tr><td><input type="checkbox" data-v3-tagchk="' + esc(u.uid) + '"></td><td>' + esc(u.displayName || '') + '<br><span class="muted" style="font-size:11.5px">' + esc(u.email || '') + '</span><br><code style="font-size:10.5px">' + esc(u.uid) + '</code></td>' +
          '<td>' + esc(u.status) + (u.archived ? ' <span class="pill">archived</span>' : '') + '</td>' +
          '<td>' + (tg.length ? tg.map(function (t) { return '<span class="pill">' + esc(t) + ' <a href="#" data-v3="tag-rm" data-uid="' + esc(u.uid) + '" data-tag="' + esc(t) + '">×</a></span>'; }).join(' ') : '<span class="muted">—</span>') + '</td>' +
          '<td><input type="text" data-v3-tagnew="' + esc(u.uid) + '" maxlength="24" placeholder="tag" style="width:110px"> <button class="btn small" data-v3="tag-add" data-uid="' + esc(u.uid) + '">+ Add</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function tagOk(t) { return /^[A-Za-z0-9 _-]{1,24}$/.test(t); }
  async function setUserTag(uid, tag, on) {
    if (!tagOk(tag)) { toast('Tag: 1–24 letters, digits, space, _ or -', 'err'); return; }
    var u = (A.data.users || {})[uid]; if (!u) return;
    var tags = Object.assign({}, u.tags || {}); if (on) tags[tag] = true; else delete tags[tag];
    var groups = Object.keys(tags).join(',');
    var up = {}; up['users/' + uid + '/tags'] = Object.keys(tags).length ? tags : null; up['users/' + uid + '/updatedAt'] = now();
    if ((A.data.leaderboard || {})[uid]) up['leaderboard/' + uid + '/group'] = groups;
    if (await save(up, 'user.tag.' + (on ? 'add' : 'remove'), null, { uid: uid, tag: tag, groups: groups }, '')) API.forceRender();
  }
  async function bulkTag(on) {
    var tag = val('bulkTagInput').trim(); if (!tagOk(tag)) { toast('Enter a valid tag first', 'err'); return; }
    var uids = Array.prototype.slice.call(document.querySelectorAll('[data-v3-tagchk]:checked')).map(function (el) { return el.getAttribute('data-v3-tagchk'); });
    if (!uids.length) { toast('Tick some users first', 'err'); return; }
    var up = {}; var n = 0;
    uids.forEach(function (uid) {
      var u = (A.data.users || {})[uid]; if (!u) return;
      var tags = Object.assign({}, u.tags || {}); if (on) tags[tag] = true; else delete tags[tag];
      up['users/' + uid + '/tags'] = Object.keys(tags).length ? tags : null; up['users/' + uid + '/updatedAt'] = now(); n++;
      if ((A.data.leaderboard || {})[uid]) up['leaderboard/' + uid + '/group'] = Object.keys(tags).join(',');
    });
    if (await save(up, 'user.tag.bulk.' + (on ? 'add' : 'remove'), null, { tag: tag, users: n }, 'Bulk tag')) API.forceRender();
  }
  function updateTagCheckedCount() { var el = $('v3TagCheckedCount'); if (el) el.textContent = document.querySelectorAll('[data-v3-tagchk]:checked').length; }

  /* ══ 8) USER TIMELINE ════════════════════════════════════════════════════ */
  function renderTimeline() {
    var uid = V3.timelineUid || A.selectedUid || '';
    var events = [];
    if (uid) {
      var logs = A.data.adminLogs || {}; Object.keys(logs).forEach(function (k) { var l = logs[k]; if (l && (l.targetUid === uid || String(l.target || '').indexOf(uid) >= 0)) events.push({ at: l.at || 0, kind: 'admin', text: l.actorRole + ' · ' + l.action + ' → ' + l.target + (l.note ? ' · ' + l.note : '') }); });
      var acc = A.data.accessLogs || {}; Object.keys(acc).forEach(function (k) { var l = acc[k]; if (l && l.actorUid === uid) events.push({ at: l.at || 0, kind: 'access', text: l.type + ' · ' + (l.detail || '') }); });
      var u = (A.data.users || {})[uid]; if (u) events.push({ at: u.createdAt || 0, kind: 'account', text: 'Account created (' + u.status + ') · ' + (u.email || '') });
      var sv = (A.data.saves || {})[uid]; if (sv) events.push({ at: sv.updatedAt || sv.lastSavedAt || 0, kind: 'save', text: 'Last save · lifetime ' + f(sv.lifetimeScore || 0) + ' · score ' + f(sv.score || 0) });
      var md = (A.data.userModeration || {})[uid]; if (md && md.updatedAt) events.push({ at: md.updatedAt, kind: 'mod', text: 'Moderation updated · banned=' + !!md.banned + ' · strikes=' + (md.strikes || 0) + (md.banReason ? ' · ' + md.banReason : '') });
      var fb = A.data.feedback || {}; Object.keys(fb).forEach(function (k) { var x = fb[k]; if (x && x.uid === uid) events.push({ at: x.createdAt || 0, kind: 'feedback', text: 'Feedback [' + x.status + '] · ' + String(x.message || '').slice(0, 80) }); });
      var ib = (A.data.inbox || {})[uid] || {}; Object.keys(ib).forEach(function (k) { var x = ib[k]; if (x) events.push({ at: x.at || 0, kind: 'inbox', text: (x.read ? '✉️ read' : '🔵 unread') + ' ' + (x.title || '') }); });
      events.sort(function (a, b) { return b.at - a.at; });
    }
    return '<h2 class="secTitle">🧭 User Timeline</h2>' +
      '<div class="card"><div class="inline"><div class="field"><label>User</label><select id="tlUid"><option value="">— pick a user —</option>' + uidOptions(uid) + '</select></div>' +
      '<button class="btn btn-primary" data-v3="tl-load">Show timeline</button></div></div>' +
      (uid ? '<div class="card"><h3 class="subTitle" style="margin-top:0">🧭 ' + esc(API.unameOf(uid)) + ' · <code>' + esc(uid) + '</code> · ' + events.length + ' events</h3>' +
        (events.length ? '<ul class="timeline">' + events.slice(0, 120).map(function (e) { return '<li class="tl-' + esc(e.kind) + '"><span class="tlWhen">' + dt(e.at) + ' · ' + ago(e.at) + '</span><span class="tlKind">' + esc(e.kind) + '</span><span>' + esc(e.text) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">No events found for this user yet.</p>') + '</div>' : '<p class="muted" style="padding:0 16px">Pick a user to build their timeline (admin logs · access logs · moderation · feedback · inbox · save).</p>');
  }

  /* ══ 9) INBOX · FEEDBACK ═════════════════════════════════════════════════ */
  function renderInbox() {
    var fb = Object.keys(A.data.feedback || {}).map(function (k) { return Object.assign({ _id: k }, A.data.feedback[k] || {}); }).filter(function (x) { return x.deleted !== true; }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var inboxFlat = []; Object.keys(A.data.inbox || {}).forEach(function (uid) { Object.keys(A.data.inbox[uid] || {}).forEach(function (mid) { var m = A.data.inbox[uid][mid]; if (m && m.deleted !== true) inboxFlat.push({ uid: uid, m: Object.assign({ _id: mid }, m) }); }); });
    inboxFlat.sort(function (a, b) { return (b.m.at || 0) - (a.m.at || 0); });
    return '<h2 class="secTitle">📬 Inbox · Feedback Inbox</h2>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">📨 Send to a player’s System Inbox — <code>inbox/&lt;uid&gt;/&lt;id&gt;</code></h3>' +
      '<div class="inline"><div class="field"><label>Player</label><select id="ibUid">' + uidOptions('', false) + '</select></div>' +
      '<div class="field"><label>Title</label><input type="text" id="ibTitle" maxlength="80" placeholder="Welcome!"></div>' +
      '<div class="field"><label>Kind</label><select id="ibKind"><option value="message">message</option><option value="system">system</option><option value="warning">warning</option><option value="welcome">welcome</option></select></div>' +
      '<button class="btn btn-primary" data-v3="inbox-send">📨 Send message</button></div>' +
      '<div class="field"><label>Message (max 600)</label><textarea id="ibMessage" rows="2" maxlength="600"></textarea></div>' +
      '<p class="muted" style="font-size:12px">Read receipts appear here once the player opens the message. Unread: <b>' + inboxFlat.filter(function (x) { return x.m.read !== true; }).length + '</b> · total ' + inboxFlat.length + '</p>' +
      (inboxFlat.length ? '<table class="tbl"><thead><tr><th>When</th><th>Player</th><th>Kind</th><th>Title / message</th><th>Receipt</th></tr></thead><tbody>' + inboxFlat.slice(0, 60).map(function (x) {
        return '<tr><td>' + dt(x.m.at) + '</td><td>' + esc(API.unameOf(x.uid)) + '</td><td>' + esc(x.m.kind) + '</td><td><b>' + esc(x.m.title) + '</b><br><span class="muted">' + esc(String(x.m.message || '').slice(0, 120)) + '</span></td><td>' + (x.m.read ? '✅ read ' + ago(x.m.readAt) : '🔵 unread') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">No inbox messages yet.</p>') + '</div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">✉️ Player feedback & bug reports (' + fb.length + ')</h3>' +
      (fb.length ? fb.map(function (x) {
        return '<div class="fbCard"><div class="inline" style="justify-content:space-between"><span><b>' + esc(x.category) + '</b> · ' + esc(API.unameOf(x.uid)) + ' · <span class="muted">' + dt(x.createdAt) + ' · ' + esc(x.build || '') + ' · ' + esc(x.lang || '') + '</span> <span class="pill">' + esc(x.status) + '</span></span>' +
          '<span>' + ['new', 'triaging', 'done', 'wontfix'].map(function (st) { return '<button class="btn small ' + (x.status === st ? 'btn-primary' : '') + '" data-v3="fb-status" data-id="' + esc(x._id) + '" data-st="' + st + '">' + st + '</button>'; }).join(' ') + '</span></div>' +
          '<p style="margin:6px 0">' + esc(x.message) + '</p>' +
          (x.reply ? '<div class="muted">↳ reply (' + dt(x.replyAt) + '): ' + esc(x.reply) + '</div>' : '') +
          '<div class="inline"><input type="text" id="fbReply-' + esc(x._id) + '" maxlength="600" placeholder="Reply (also sent to their inbox)…" style="flex:1;min-width:220px"><button class="btn small btn-primary" data-v3="fb-reply" data-id="' + esc(x._id) + '">Send reply</button>' +
          '<button class="btn small btn-danger" data-v3="fb-delete" data-id="' + esc(x._id) + '">Soft-delete</button></div></div>';
      }).join('') : '<p class="muted">No feedback yet.</p>') + '</div>';
  }
  async function sendInbox() {
    var uid = val('ibUid'); var title = val('ibTitle').trim(); var message = val('ibMessage').trim();
    if (!uid || !title || !message) { toast('Pick a player and write a title + message', 'err'); return; }
    var key = S.pushKey('inbox/' + uid);
    var rec = { id: key, from: 'admin', title: title.slice(0, 80), message: message.slice(0, 600), at: now(), read: false, kind: val('ibKind') || 'message', deleted: false };
    var u = {}; u['inbox/' + uid + '/' + key] = rec;
    if (await save(u, 'inbox.send', null, { to: uid, title: title }, '')) API.forceRender();
  }
  async function setFbStatus(id, st) { var u = {}; u['feedback/' + id + '/status'] = st; u['feedback/' + id + '/updatedAt'] = now(); if (await save(u, 'feedback.status', null, { id: id, status: st }, '')) API.forceRender(); }
  async function replyFb(id) {
    var text = val('fbReply-' + id).trim(); if (!text) { toast('Write a reply first', 'err'); return; }
    var fbm = (A.data.feedback || {})[id]; if (!fbm) return;
    var u = {}; u['feedback/' + id + '/reply'] = text.slice(0, 600); u['feedback/' + id + '/replyAt'] = now(); u['feedback/' + id + '/replyBy'] = A.user.uid; u['feedback/' + id + '/status'] = 'done'; u['feedback/' + id + '/updatedAt'] = now();
    var key = S.pushKey('inbox/' + fbm.uid);
    u['inbox/' + fbm.uid + '/' + key] = { id: key, from: 'admin', title: 'Reply to your feedback', message: text.slice(0, 600), at: now(), read: false, kind: 'reply', deleted: false };
    if (await save(u, 'feedback.reply', null, { id: id, reply: text.slice(0, 80) }, '')) API.forceRender();
  }
  async function deleteFb(id) { if (!await API.confirm('Soft-delete this feedback ticket?')) return; var u = {}; u['feedback/' + id + '/deleted'] = true; u['feedback/' + id + '/updatedAt'] = now(); if (await save(u, 'feedback.delete', null, { id: id, deleted: true }, '')) API.forceRender(); }

  /* ══ 10) HEALTH SCANNERS ═════════════════════════════════════════════════ */
  var SAVE_FIELDS = ['version', 'score', 'lifetimeScore', 'totalManualClicks', 'manualCPSBase', 'autoCPSBase', 'personalManualMult', 'personalAutoMult', 'personalGlobalMult', 'peakManualCPS', 'peakCPS', 'best10sBurstCPS', 'critChanceOverride', 'critMultOverride', 'comboPowerOverride', 'comboDurationOverride', 'feverTimeRemaining', 'pendingOfflineScore', 'stardust', 'lifetimeStardust', 'eventCurrency', 'currentUniverse', 'playtimeSeconds', 'dailyStreak', 'lastLoginDate', 'prestiges', 'owned', 'customOwned', 'epics', 'stardustOwned', 'upgrades', 'themes', 'tasks', 'achievements', 'splits', 'runs', 'giftTree', 'customPricing', 'resetCodeHash', 'resetLockUntil', 'settings', 'device', 'meta', 'pbScore', 'lastActiveAt', 'lastSavedAt', 'updatedAt', 'lastClickDelta', 'ip', 'bestCombo', 'supernovas', 'skills', 'pet', 'challenge', 'challengesDone', 'calendarClaimDate', 'calendarDay', 'streakFreezeUsedAt', 'earned', 'cpsBests', 'coopClaim', 'weekKey', 'weekClicks0', 'weekPlay0', 'weekRank0', 'weekLife0', 'customCooldowns', 'resetCodeSalt'];
  function runScanners() {
    var out = [];
    var users = A.data.users || {}, saves = A.data.saves || {}, lb = A.data.leaderboard || {}, mod = A.data.userModeration || {}, uc = A.data.userCustomItems || {}, inbox = A.data.inbox || {};
    // schema drift
    var drift = [];
    Object.keys(saves).forEach(function (uid) { var sv = saves[uid]; if (!sv) return; Object.keys(sv).forEach(function (k) { if (SAVE_FIELDS.indexOf(k) < 0) drift.push(uid + ' · ' + k); }); });
    out.push({ title: '🧬 Schema drift (unknown keys in saves)', rows: drift, fix: null });
    // orphans
    var orphans = [];
    Object.keys(saves).forEach(function (uid) { if (!users[uid]) orphans.push('save without user: ' + uid); });
    Object.keys(lb).forEach(function (uid) { if (!users[uid]) orphans.push('leaderboard without user: ' + uid); });
    Object.keys(mod).forEach(function (uid) { if (!users[uid]) orphans.push('moderation without user: ' + uid); });
    Object.keys(uc).forEach(function (uid) { if (!users[uid]) orphans.push('userCustomItems without user: ' + uid); });
    Object.keys(inbox).forEach(function (uid) { if (!users[uid]) orphans.push('inbox without user: ' + uid); });
    Object.keys(users).forEach(function (uid) { if (!saves[uid]) orphans.push('user without save (new/never played): ' + uid); });
    out.push({ title: '🧹 Orphan records', rows: orphans, fix: null });
    // duplicate emails
    var emails = {}; var dup = [];
    Object.keys(users).forEach(function (uid) { var e = String(users[uid].email || '').toLowerCase(); if (!e) return; (emails[e] = emails[e] || []).push(uid); });
    Object.keys(emails).forEach(function (e) { if (emails[e].length > 1) dup.push(e + ' → ' + emails[e].join(', ')); });
    out.push({ title: '📧 Duplicate emails', rows: dup, fix: null });
    // lifetime < score
    var lt = [];
    Object.keys(saves).forEach(function (uid) { var sv = saves[uid]; if (sv && typeof sv.score === 'number' && typeof sv.lifetimeScore === 'number' && sv.lifetimeScore < sv.score) lt.push(uid + ' · score ' + f(sv.score) + ' > lifetime ' + f(sv.lifetimeScore)); });
    out.push({ title: '🩹 lifetimeScore < score repair list', rows: lt, fix: 'fixLifetime' });
    // emailIndex lowercase consistency
    var ei = A.data.emailIndex || {}; var bad = [];
    Object.keys(ei).forEach(function (k) { if (k !== k.toLowerCase()) bad.push('non-lowercase key: ' + k); });
    out.push({ title: '🔤 emailIndex lowercase check', rows: bad, fix: null });
    V3.scannerData = out;
    V3.scannerOut = out.map(function (g) { return '<div class="card"><h3 class="subTitle" style="margin-top:0">' + g.title + ' <span class="pill">' + g.rows.length + '</span>' + (g.fix && g.rows.length ? ' <button class="btn small btn-primary" data-v3="scan-fix" data-fix="' + g.fix + '">🛠 Repair all listed</button>' : '') + '</h3>' +
      (g.rows.length ? '<ul class="scanList">' + g.rows.slice(0, 100).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' : '<p class="muted">✅ Clean — nothing found.</p>') + '</div>'; }).join('');
    return V3.scannerOut;
  }
  function renderScanners() {
    return '<h2 class="secTitle">🧹 Health Scanners — drift · orphans · duplicates · repair</h2>' +
      '<div class="card"><div class="rowBtns"><button class="btn btn-primary" data-v3="scan-run">▶ Run all scanners</button><span class="muted">Reads the loaded console data (saves · users · leaderboard · moderation · inbox · emailIndex).</span></div></div>' +
      '<div id="scanOut">' + (V3.scannerOut || '<p class="muted" style="padding:0 16px">Press “Run all scanners”.</p>') + '</div>';
  }
  async function fixLifetimeScores() {
    var saves = A.data.saves || {}; var up = {}; var n = 0;
    Object.keys(saves).forEach(function (uid) { var sv = saves[uid]; if (sv && typeof sv.score === 'number' && typeof sv.lifetimeScore === 'number' && sv.lifetimeScore < sv.score) { up['saves/' + uid + '/lifetimeScore'] = sv.score; up['saves/' + uid + '/pbScore'] = Math.max(sv.pbScore || 0, sv.score); n++; } });
    if (!n) { toast('Nothing to repair', 'ok'); return; }
    if (await API.confirm('Raise lifetimeScore to score for ' + n + ' save(s)? (admin write; logged)')) { if (await save(up, 'scan.fix.lifetime', null, { repaired: n }, 'lifetimeScore < score repair')) { V3.scannerOut = ''; API.forceRender(); } }
  }

  /* ══ 11) RTDB USAGE ESTIMATOR ════════════════════════════════════════════ */
  function renderUsage() {
    var rows = []; var total = 0;
    Object.keys(A.data || {}).forEach(function (k) {
      var bytes = 0; try { bytes = JSON.stringify(A.data[k] || {}).length; } catch (e) { }
      total += bytes; rows.push({ key: k, bytes: bytes, n: Object.keys(A.data[k] || {}).length });
    });
    rows.sort(function (a, b) { return b.bytes - a.bytes; });
    var max = rows.length ? rows[0].bytes : 1;
    return '<h2 class="secTitle">📈 RTDB Usage Estimator — bytes loaded per path</h2>' +
      '<div class="card"><p class="muted" style="font-size:12.5px">Approximate JSON size of every path the admin console listens to (Spark plan free tier: 1 GB stored, 10 GB/month downloaded). Total loaded: <b>' + (total / 1024).toFixed(1) + ' KB</b> (' + total + ' B).</p>' +
      rows.map(function (r) { return '<div class="barRow"><span style="width:150px">' + esc(r.key) + ' <span class="muted">(' + r.n + ')</span></span><div class="barTrack"><div class="barFill" style="width:' + Math.max(1, (r.bytes / max) * 100).toFixed(1) + '%"></div></div><b style="width:90px;text-align:right">' + (r.bytes / 1024).toFixed(1) + ' KB</b></div>'; }).join('') +
      '</div>';
  }

  /* ══ 12) LIVE CONTENT ════════════════════════════════════════════════════ */
  function renderContent() {
    var cl = Object.keys(A.data.changelog || {}).map(function (k) { return Object.assign({ _id: k }, A.data.changelog[k] || {}); }).filter(function (c) { return c.deleted !== true; }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    var ff = Object.keys(A.data.funFacts || {}).map(function (k) { return Object.assign({ _id: k }, A.data.funFacts[k] || {}); }).filter(function (c) { return c.deleted !== true; });
    var hof = Object.keys(A.data.hallOfFame || {}).map(function (k) { return Object.assign({ _id: k }, A.data.hallOfFame[k] || {}); }).filter(function (c) { return c.deleted !== true; });
    var arch = Object.keys(A.data.monthlyArchive || {}).map(function (k) { return Object.assign({ _id: k }, A.data.monthlyArchive[k] || {}); }).filter(function (c) { return c.deleted !== true; });
    var tk = Object.keys(A.data.tournaments || {}).map(function (k) { return Object.assign({ _id: k }, A.data.tournaments[k] || {}); }).filter(function (c) { return c.deleted !== true; });
    return '<h2 class="secTitle">🧩 Live Content — Changelog · Fun Facts · Hall of Fame · Monthly Archive · Tournaments</h2>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">📝 Live Changelog editor — <code>changelog/&lt;id&gt;</code></h3>' +
      '<div class="inline"><div class="field"><label>Id</label><input type="text" id="clId" maxlength="40" placeholder="v1-2-0"></div><div class="field"><label>Version</label><input type="text" id="clVer" maxlength="16" placeholder="1.2.0"></div>' +
      '<div class="field"><label>Date</label><input type="text" id="clAt" maxlength="20" value="' + new Date().toISOString().slice(0, 10) + '"></div><label class="chk"><input type="checkbox" id="clPub" checked> Published</label>' +
      '<button class="btn btn-primary" data-v3="cl-create">Publish entry</button></div>' +
      '<div class="grid cols-2"><div class="field"><label>Items EN (one per line)</label><textarea id="clItemsEn" rows="3"></textarea></div><div class="field"><label>Items KO (one per line)</label><textarea id="clItemsKo" rows="3"></textarea></div></div>' +
      (cl.length ? '<table class="tbl"><thead><tr><th>Version</th><th>Date</th><th>Published</th><th></th></tr></thead><tbody>' + cl.map(function (c) { return '<tr><td>v' + esc(c.version) + ' <code>' + esc(c._id) + '</code></td><td>' + esc(c.at) + '</td><td>' + (c.published ? '✅' : '—') + '</td><td><button class="btn small" data-v3="cl-toggle" data-id="' + esc(c._id) + '">' + (c.published ? 'Unpublish' : 'Publish') + '</button> <button class="btn small btn-danger" data-v3="cl-delete" data-id="' + esc(c._id) + '">Soft-delete</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No live changelog entries yet (built-in v1.1.0 shows in-game).</p>') + '</div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">💡 Fun Fact ticker — <code>funFacts/&lt;id&gt;</code></h3>' +
      '<div class="inline"><div class="field"><label>EN</label><input type="text" id="ffEn" maxlength="200" style="min-width:220px"></div><div class="field"><label>KO</label><input type="text" id="ffKo" maxlength="200" style="min-width:220px"></div><button class="btn btn-primary" data-v3="ff-create">Add fact</button></div>' +
      (ff.length ? '<table class="tbl"><tbody>' + ff.map(function (x) { return '<tr><td>' + esc(x.en) + ' <span class="muted">/ ' + esc(x.ko || '') + '</span></td><td><button class="btn small btn-danger" data-v3="ff-delete" data-id="' + esc(x._id) + '">Delete</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">Using the built-in tips.</p>') + '</div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🏛️ Hall of Fame — <code>hallOfFame/&lt;id&gt;</code></h3>' +
      '<div class="inline"><div class="field"><label>Title</label><input type="text" id="hofTitle" maxlength="80"></div><div class="field"><label>Winner</label><input type="text" id="hofWinner" maxlength="60"></div><div class="field"><label>Note</label><input type="text" id="hofNote" maxlength="200"></div><button class="btn btn-primary" data-v3="hof-create">Add entry</button></div>' +
      (hof.length ? '<table class="tbl"><tbody>' + hof.map(function (x) { return '<tr><td><b>' + esc(x.title) + '</b> — ' + esc(x.winner) + ' <span class="muted">' + esc(x.note || '') + '</span></td><td><button class="btn small btn-danger" data-v3="hof-delete" data-id="' + esc(x._id) + '">Delete</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No entries.</p>') + '</div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🗓️ Monthly archive — <code>monthlyArchive/YYYY-MM</code></h3>' +
      '<div class="inline"><div class="field"><label>Month key</label><input type="text" id="archMonth" maxlength="7" value="' + new Date().toISOString().slice(0, 7) + '"></div><button class="btn btn-primary" data-v3="arch-snapshot">📸 Snapshot current top 10</button></div>' +
      (arch.length ? '<table class="tbl"><tbody>' + arch.map(function (a) { return '<tr><td>📦 ' + esc(a.month) + ' <span class="muted">(' + String(a.data || '').length + ' B, ' + dt(a.createdAt) + ')</span></td><td><button class="btn small btn-danger" data-v3="arch-delete" data-id="' + esc(a._id) + '">Delete</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No archives yet.</p>') + '</div>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🏟️ Tournaments — <code>tournaments/&lt;id&gt;</code></h3>' +
      '<div class="inline"><div class="field"><label>Name</label><input type="text" id="trName" maxlength="80"></div><div class="field"><label>Rules</label><input type="text" id="trRules" maxlength="300"></div><div class="field"><label>Prize</label><input type="text" id="trPrize" maxlength="200"></div>' +
      '<div class="field"><label>Start</label><input type="datetime-local" id="trStart"></div><div class="field"><label>End</label><input type="datetime-local" id="trEnd"></div>' +
      '<div class="field"><label>Whitelist UIDs (comma)</label><input type="text" id="trWhite" maxlength="600"></div><div class="field"><label>Exclude UIDs (comma)</label><input type="text" id="trEx" maxlength="600"></div>' +
      '<div class="field"><label>Status</label><select id="trStatus"><option value="draft">draft</option><option value="open">open</option><option value="running">running</option><option value="ended">ended</option></select></div><button class="btn btn-primary" data-v3="tr-create">Create tournament</button></div>' +
      (tk.length ? '<table class="tbl"><thead><tr><th>Name</th><th>Status</th><th>Window</th><th></th></tr></thead><tbody>' + tk.map(function (x) { return '<tr><td><b>' + esc(x.name) + '</b> <span class="muted">' + esc(x.prize || '') + '</span></td><td>' + esc(x.status) + '</td><td>' + dt(x.startAt) + ' → ' + dt(x.endsAt) + '</td>' +
        '<td><button class="btn small" data-v3="tr-snapshot" data-id="' + esc(x._id) + '">Snapshot board</button> <button class="btn small" data-v3="tr-status" data-id="' + esc(x._id) + '">Cycle status</button> <button class="btn small btn-danger" data-v3="tr-delete" data-id="' + esc(x._id) + '">Soft-delete</button></td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No tournaments yet.</p>') + '</div>';
  }
  async function createChangelog() {
    var id = val('clId').trim(); if (!/^[A-Za-z0-9_.-]{1,40}$/.test(id)) { toast('Id: 1–40 chars (letters, digits, _ . -)', 'err'); return; }
    var rec = { id: id, version: val('clVer').trim().slice(0, 16) || id, at: val('clAt').slice(0, 20), itemsEn: val('clItemsEn').slice(0, 2000), itemsKo: val('clItemsKo').slice(0, 2000), published: checked('clPub'), updatedAt: now(), updatedBy: A.user.uid, deleted: false };
    var u = {}; u['changelog/' + id] = rec;
    if (await save(u, 'changelog.create', null, { id: id, version: rec.version }, '')) API.forceRender();
  }
  async function toggleChangelog(id) { var c = (A.data.changelog || {})[id]; if (!c) return; var u = {}; u['changelog/' + id + '/published'] = !c.published; u['changelog/' + id + '/updatedAt'] = now(); u['changelog/' + id + '/updatedBy'] = A.user.uid; if (await save(u, 'changelog.toggle', null, { id: id, published: !c.published }, '')) API.forceRender(); }
  async function deleteChangelog(id) { if (!await API.confirm('Soft-delete changelog ' + id + '?')) return; var u = {}; u['changelog/' + id + '/deleted'] = true; u['changelog/' + id + '/updatedAt'] = now(); if (await save(u, 'changelog.delete', null, { id: id, deleted: true }, '')) API.forceRender(); }
  async function createFunFact() { var en = val('ffEn').trim(); if (!en) { toast('Write the fact (EN) first', 'err'); return; } var id = 'fact-' + now().toString(36); var u = {}; u['funFacts/' + id] = { id: id, en: en.slice(0, 200), ko: val('ffKo').slice(0, 200), createdAt: now(), updatedAt: now(), deleted: false }; if (await save(u, 'funfact.create', null, { id: id }, '')) API.forceRender(); }
  async function deleteFunFact(id) { var u = {}; u['funFacts/' + id + '/deleted'] = true; u['funFacts/' + id + '/updatedAt'] = now(); if (await save(u, 'funfact.delete', null, { id: id }, '')) API.forceRender(); }
  async function createHof() { var title = val('hofTitle').trim(); if (!title) { toast('Title required', 'err'); return; } var id = 'hof-' + now().toString(36); var u = {}; u['hallOfFame/' + id] = { id: id, title: title.slice(0, 80), winner: val('hofWinner').slice(0, 60), note: val('hofNote').slice(0, 200), at: now(), createdAt: now(), createdBy: A.user.uid, deleted: false }; if (await save(u, 'hof.create', null, { id: id }, '')) API.forceRender(); }
  async function deleteHof(id) { var u = {}; u['hallOfFame/' + id + '/deleted'] = true; if (await save(u, 'hof.delete', null, { id: id }, '')) API.forceRender(); }
  async function snapshotArchive() {
    var month = val('archMonth').trim(); if (!/^[0-9]{4}-[0-9]{2}$/.test(month)) { toast('Month must be YYYY-MM', 'err'); return; }
    var lb = A.data.leaderboard || {};
    var top = Object.keys(lb).map(function (k) { return lb[k]; }).filter(function (e) { return e && e.hidden !== true && e.dq !== true && e.flagged !== true; }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 10).map(function (e) { return { uid: e.uid, name: e.name, score: e.score, lifetime: e.lifetimeScore, streak: e.streak || 0 }; });
    var u = {}; u['monthlyArchive/' + month] = { id: month, month: month, data: JSON.stringify({ at: now(), top: top }), createdAt: now(), createdBy: A.user.uid, deleted: false };
    if (await save(u, 'archive.snapshot', null, { month: month, entries: top.length }, '')) API.forceRender();
  }
  async function deleteArchive(id) { var u = {}; u['monthlyArchive/' + id + '/deleted'] = true; if (await save(u, 'archive.delete', null, { id: id }, '')) API.forceRender(); }
  async function createTournament() {
    var name = val('trName').trim(); if (!name) { toast('Name required', 'err'); return; }
    var id = 'tour-' + now().toString(36);
    var rec = { id: id, name: name.slice(0, 80), rules: val('trRules').slice(0, 300), prize: val('trPrize').slice(0, 200), startAt: fromLocal(val('trStart')) || now(), endsAt: fromLocal(val('trEnd')) || now() + 86400000, status: val('trStatus') || 'draft', whitelist: val('trWhite').replace(/\s+/g, ''), exclude: val('trEx').replace(/\s+/g, ''), snapshot: '', snapshotAt: 0, createdAt: now(), createdBy: A.user.uid, updatedAt: now(), deleted: false };
    var u = {}; u['tournaments/' + id] = rec;
    if (await save(u, 'tournament.create', null, { id: id, name: rec.name }, '')) API.forceRender();
  }
  async function tournamentSnapshot(id) {
    var t = (A.data.tournaments || {})[id]; if (!t) return;
    var lb = A.data.leaderboard || {}; var wl = (t.whitelist || '').split(',').filter(Boolean); var ex = (t.exclude || '').split(',').filter(Boolean);
    var rows = Object.keys(lb).map(function (k) { return lb[k]; }).filter(function (e) { return e && e.hidden !== true && e.dq !== true && e.flagged !== true && (wl.length === 0 || wl.indexOf(e.uid) >= 0) && ex.indexOf(e.uid) < 0; }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 20).map(function (e, i) { return (i + 1) + '. ' + (e.name || 'player') + ' — ' + f(e.score || 0); }).join('\n');
    var u = {}; u['tournaments/' + id + '/snapshot'] = rows.slice(0, 60000); u['tournaments/' + id + '/snapshotAt'] = now(); u['tournaments/' + id + '/updatedAt'] = now();
    if (await save(u, 'tournament.snapshot', null, { id: id, rows: rows.split('\n').length }, '')) API.forceRender();
  }
  async function tournamentCycle(id) { var t = (A.data.tournaments || {})[id]; if (!t) return; var order = ['draft', 'open', 'running', 'ended']; var next = order[(order.indexOf(t.status) + 1) % order.length]; var u = {}; u['tournaments/' + id + '/status'] = next; u['tournaments/' + id + '/updatedAt'] = now(); if (await save(u, 'tournament.status', null, { id: id, status: next }, '')) API.forceRender(); }
  async function deleteTournament(id) { if (!await API.confirm('Soft-delete tournament?')) return; var u = {}; u['tournaments/' + id + '/deleted'] = true; u['tournaments/' + id + '/updatedAt'] = now(); if (await save(u, 'tournament.delete', null, { id: id }, '')) API.forceRender(); }

  /* ══ 13) GOVERNANCE · SECURITY ═══════════════════════════════════════════ */
  function renderGovernance() {
    var st = settingsNow();
    var isLock = st.lockdownMode === true;
    var rh = window.CLICKER_RULES_HASH || '';
    var rhSize = window.CLICKER_RULES_SIZE || 0;
    var perms = A.data.permissions || {};
    var roadmap = ['Command palette ⌘K', 'User tags & groups', 'Bulk tag / inbox', 'Redeem codes', 'Community polls', 'Tournaments', 'Live changelog', 'Custom themes', 'Custom achievements', 'Health scanners', 'RTDB usage estimator', 'Re-auth lock', 'Admin idle logout', 'Next: friend gifts', 'Next: seasonal events v2'];
    var done = {}; try { done = JSON.parse(pref('roadmap') || '{}'); } catch (e) { }
    return '<h2 class="secTitle">🧭 Governance · Security</h2>' +
      // Rule health banner
      '<div class="card v3RuleHealth"><div class="inline" style="justify-content:space-between"><span>🛡️ <b>Rule Health</b> · client rules hash: <code id="rhValue">' + esc(rh || '(missing)') + '</code> · ' + (rhSize ? (rhSize / 1024).toFixed(1) + ' KB' : '—') +
      (rhSize && rhSize < 256 * 1024 ? ' · <span class="pill ok">under 256 KiB</span>' : ' · <span class="pill bad">size!</span>') + '</span>' +
      '<span><button class="btn small" data-v3="copy-rules-hash">📋 Copy hash</button> <button class="btn small" data-v3="go-extras">Rule Health check →</button></span></div></div>' +
      // Lockdown
      '<div class="card' + (isLock ? ' v3LockOn' : '') + '"><h3 class="subTitle" style="margin-top:0">🚨 Lockdown Mode — <code>settings/lockdownMode</code> ' + (isLock ? '<span class="pill bad">ACTIVE — clicking, boards and saves frozen</span>' : '<span class="pill ok">off</span>') + '</h3>' +
      '<p class="muted" style="font-size:12.5px">One switch freezes clicking + leaderboards + maintenance-window saves, and blocks new signups. Players see the lockdown message.</p>' +
      '<div class="inline"><div class="field"><label>Lockdown message (max 200)</label><input type="text" id="gvLockMsg" maxlength="200" value="' + esc(st.lockdownMessage || '') + '" style="min-width:280px"></div>' +
      '<button class="btn ' + (isLock ? 'btn-ok' : 'btn-danger') + '" data-v3="gv-lockdown">' + (isLock ? '✅ Lift Lockdown' : '🚨 Activate Lockdown') + '</button></div></div>' +
      // Scheduled maintenance
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🛠️ Scheduled Maintenance window — <code>settings/maintStartAt</code> → <code>maintEndAt</code></h3>' +
      '<p class="muted" style="font-size:12px">While now is inside the window, the game treats it as maintenance (read-only). The game banner shows a live countdown to the end.</p>' +
      '<div class="inline"><div class="field"><label>Start (local)</label><input type="datetime-local" id="gvMaintStart" value="' + dtLocal(st.maintStartAt) + '"></div>' +
      '<div class="field"><label>End (local)</label><input type="datetime-local" id="gvMaintEnd" value="' + dtLocal(st.maintEndAt) + '"></div>' +
      '<div class="field"><label>Message (EN)</label><input type="text" id="gvMaintMsgEn" maxlength="200" value="' + esc(st.maintenanceMessage || '') + '"></div>' +
      '<div class="field"><label>Message (KO)</label><input type="text" id="gvMaintMsgKo" maxlength="200" value="' + esc(st.maintMessageKo || '') + '"></div>' +
      '<div class="field"><label>Notice banner (EN)</label><input type="text" id="gvNoticeEn" maxlength="300" value="' + esc(st.noticeBanner || '') + '"></div>' +
      '<div class="field"><label>Notice banner (KO)</label><input type="text" id="gvNoticeKo" maxlength="300" value="' + esc(st.noticeBannerKo || '') + '"></div>' +
      '<label class="chk"><input type="checkbox" id="gvNoticeOn"' + (st.noticeBannerEnabled ? ' checked' : '') + '> Notice banner enabled</label>' +
      '<button class="btn btn-primary" data-v3="gv-maint-save">💾 Save window &amp; banners</button>' +
      '<button class="btn" data-v3="gv-maint-clear">Clear window</button></div></div>' +
      // Advanced settings
      '<div class="card"><h3 class="subTitle" style="margin-top:0">⚙️ Advanced Settings — <code>settings/*</code></h3><div class="grid cols-3">' +
      '<label class="chk"><input type="checkbox" id="gvAllowSignup"' + (st.allowSignup !== false ? ' checked' : '') + '> allowSignup (signup kill switch)</label>' +
      '<label class="chk"><input type="checkbox" id="gvReqVerify"' + (st.requireEmailVerified === true ? ' checked' : '') + '> requireEmailVerified</label>' +
      '<label class="chk"><input type="checkbox" id="gvPauseSync"' + (st.pauseAutoSync === true ? ' checked' : '') + '> pauseAutoSync (players)</label>' +
      '<label class="chk"><input type="checkbox" id="gvNoDrops"' + (st.disableLiveDrops === true ? ' checked' : '') + '> disableLiveDrops</label>' +
      '<label class="chk"><input type="checkbox" id="gvSchoolWifi"' + (st.schoolWifiSafeMode === true ? ' checked' : '') + '> schoolWifiSafeMode (tag + low-power hint)</label>' +
      '<div class="field"><label>autoApproveDomain (display hint only — rules cannot suffix-match e-mails; use the Signup Approvals auto-approve switch)</label><input type="text" id="gvAutoDomain" maxlength="60" value="' + esc(st.autoApproveDomain || '') + '"></div>' +
      '<div class="field"><label>streakTimezone</label><select id="gvStreakTz"><option value="utc"' + ((st.streakTimezone || 'utc') === 'utc' ? ' selected' : '') + '>utc</option><option value="kst"' + (st.streakTimezone === 'kst' ? ' selected' : '') + '>kst</option></select></div>' +
      '<div class="field"><label>resetWaitMinutes (forgot-code wait)</label><input type="number" id="gvResetWait" min="1" max="1440" step="1" value="' + (st.resetWaitMinutes || 30) + '"></div>' +
      '<div class="field"><label>giftDefaultCap</label><input type="number" id="gvGiftCap" min="1" max="100" step="1" value="' + (st.giftDefaultCap || 10) + '"></div>' +
      '<div class="field"><label>giftDefaultValue (% score)</label><input type="number" id="gvGiftVal" min="1" max="50" step="1" value="' + (st.giftDefaultValue || 5) + '"></div>' +
      '<div class="field"><label>starterScore</label><input type="number" id="gvStarterScore" min="0" step="1" value="' + (st.starterScore || 0) + '"></div>' +
      '<div class="field"><label>starterTheme id</label><input type="text" id="gvStarterTheme" maxlength="40" value="' + esc(st.starterTheme || '') + '"></div>' +
      '<div class="field"><label>leaderboardPollingSec (0 = live listener)</label><input type="number" id="gvBoardPoll" min="0" max="300" step="1" value="' + (st.leaderboardPollingSec || 0) + '"></div>' +
      '<div class="field"><label>adminIdleMinutes (auto sign-out)</label><input type="number" id="gvAdminIdle" min="1" max="240" step="1" value="' + (st.adminIdleMinutes || 30) + '"></div>' +
      '<div class="field"><label>adminReauthIdleMinutes</label><input type="number" id="gvReauthIdle" min="1" max="240" step="1" value="' + (st.adminReauthIdleMinutes || 30) + '"></div>' +
      '<div class="field"><label>celebrationTitle</label><input type="text" id="gvCelebration" maxlength="40" value="' + esc(st.celebrationTitle || '') + '"></div>' +
      '<div class="field"><label>permissionExpiryAt (advisory)</label><input type="datetime-local" id="gvPermExp" value="' + dtLocal(st.permissionExpiryAt) + '"></div>' +
      '</div><div class="rowBtns"><button class="btn btn-primary" data-v3="gv-adv-save">💾 Save advanced settings</button></div></div>' +
      // Security bits
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🔐 Console security</h3>' +
      '<label class="chk"><input type="checkbox" id="gvReauthLock"' + (reauthLockOn() ? ' checked' : '') + '> Re-auth lock — require the admin password again (once per 2 min) before gated writes</label>' +
      '<label class="chk"><input type="checkbox" id="gvSubPreview"' + (pref('subpreview') === '1' ? ' checked' : '') + '> Subadmin read-only preview (dim write buttons in this browser)</label>' +
      '<div class="rowBtns"><button class="btn small" data-v3="gv-perm-preset" data-preset="readonly">Subadmin preset: Read-only</button><button class="btn small" data-v3="gv-perm-preset" data-preset="standard">Standard</button><button class="btn small" data-v3="gv-perm-preset" data-preset="all">All (testing)</button></div>' +
      '<p class="muted" style="font-size:12px">Current subadmin matrix: ' + API.PERM_KEYS.map(function (k) { return k + '=' + (perms.subadmin && perms.subadmin[k] ? '✓' : '×'); }).join(' · ') + '</p></div>' +
      // Roadmap
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🗺️ Feature Roadmap tracker (local browser checklist)</h3><div class="grid cols-3">' +
      roadmap.map(function (r, i) { return '<label class="chk"><input type="checkbox" data-v3-roadmap="' + i + '"' + (done[i] ? ' checked' : '') + '> ' + esc(r) + '</label>'; }).join('') + '</div>' +
      '<div class="rowBtns"><button class="btn small" data-v3="roadmap-toast">📣 Broadcast progress to notice banner</button></div></div>';
  }
  async function toggleLockdown() {
    var st = settingsNow(); var next = st.lockdownMode !== true;
    st.lockdownMode = next; st.lockdownMessage = val('gvLockMsg').slice(0, 200) || st.lockdownMessage || 'The game is temporarily locked by the Admin.';
    if (next) { st.freezeClicking = true; st.freezeLeaderboards = true; st.allowSignup = false; }
    stamp(st);
    if (await save({ settings: st }, 'settings.lockdown.' + (next ? 'on' : 'off'), null, { lockdownMode: next, freezeClicking: st.freezeClicking, allowSignup: st.allowSignup }, 'Lockdown toggled', true)) API.forceRender();
  }
  async function saveMaintWindow(clear) {
    var st = settingsNow();
    if (clear) { st.maintStartAt = 0; st.maintEndAt = 0; } else { st.maintStartAt = fromLocal(val('gvMaintStart')); st.maintEndAt = fromLocal(val('gvMaintEnd')); }
    st.maintenanceMessage = val('gvMaintMsgEn').slice(0, 200); st.maintMessageKo = val('gvMaintMsgKo').slice(0, 200);
    st.noticeBanner = val('gvNoticeEn').slice(0, 300); st.noticeBannerKo = val('gvNoticeKo').slice(0, 300); st.noticeBannerEnabled = checked('gvNoticeOn');
    stamp(st);
    if (await save({ settings: st }, 'settings.maintenance', null, { start: st.maintStartAt, end: st.maintEndAt, notice: st.noticeBannerEnabled }, '')) API.forceRender();
  }
  async function saveAdvSettings() {
    var st = settingsNow();
    st.allowSignup = checked('gvAllowSignup'); st.requireEmailVerified = checked('gvReqVerify'); st.pauseAutoSync = checked('gvPauseSync');
    st.disableLiveDrops = checked('gvNoDrops'); st.schoolWifiSafeMode = checked('gvSchoolWifi'); st.autoApproveDomain = val('gvAutoDomain').slice(0, 60);
    st.streakTimezone = val('gvStreakTz') === 'kst' ? 'kst' : 'utc';
    st.resetWaitMinutes = Math.min(1440, Math.max(1, Math.floor(num('gvResetWait', 30))));
    st.giftDefaultCap = Math.min(100, Math.max(1, Math.floor(num('gvGiftCap', 10)))); st.giftDefaultValue = Math.min(50, Math.max(1, num('gvGiftVal', 5)));
    st.starterScore = Math.max(0, num('gvStarterScore', 0)); st.starterTheme = val('gvStarterTheme').slice(0, 40);
    st.leaderboardPollingSec = Math.min(300, Math.max(0, Math.floor(num('gvBoardPoll', 0))));
    st.adminIdleMinutes = Math.min(240, Math.max(1, Math.floor(num('gvAdminIdle', 30))));
    st.adminReauthIdleMinutes = Math.min(240, Math.max(1, Math.floor(num('gvReauthIdle', 30))));
    st.celebrationTitle = val('gvCelebration').slice(0, 40); st.permissionExpiryAt = fromLocal(val('gvPermExp'));
    stamp(st);
    if (await save({ settings: st }, 'settings.advanced', null, { allowSignup: st.allowSignup, autoApproveDomain: st.autoApproveDomain, streakTimezone: st.streakTimezone }, '')) API.forceRender();
  }
  async function applyPermPreset(preset) {
    function mk(caps) { var o = {}; API.PERM_KEYS.forEach(function (k) { o[k] = caps.indexOf(k) >= 0; }); return o; }
    var sub = preset === 'all' ? mk(API.PERM_KEYS) : (preset === 'standard' ? mk(['manageItems', 'editEconomy', 'manageUsers', 'viewLive', 'manageTasks']) : mk(['viewLive']));
    var p = { admin: mk(API.PERM_KEYS), subadmin: sub, user: mk([]) };
    if (await save({ permissions: p }, 'permissions.preset.' + preset, null, { subadmin: sub }, '')) API.forceRender();
  }

  /* ══ GLOBAL UI: header extras, palette, notifications, idle logout ═══════ */
  function injectHeader() {
    var tr = document.querySelector('#adminTop .topRight'); if (!tr || $('v3CmdBtn')) return;
    var wrap = document.createElement('span'); wrap.className = 'v3Top';
    wrap.innerHTML = '<button id="v3CmdBtn" class="btn small" title="Command palette (Ctrl/Cmd + K)">⌘K Search</button>' +
      '<button id="v3NotifBtn" class="btn small" title="Notifications">🔔 <span id="v3NotifBadge" class="gBadge hidden">0</span></button>' +
      '<button id="v3ThemeBtn" class="btn small" title="Admin theme">🎨 Theme</button>' +
      '<span id="v3LockPill" class="pill bad hidden">🚨 LOCKDOWN</span>';
    tr.insertBefore(wrap, tr.firstChild);
    var bar = document.createElement('div'); bar.id = 'v3PinBar'; bar.className = 'v3PinBar';
    bar.innerHTML = ['<span class="v3PinLabel">📌 Quick:</span>',
      '<button class="btn small" data-v3-pin="approvals">✅ Approvals</button>', '<button class="btn small" data-v3-pin="flags">🚩 Flags</button>',
      '<button class="btn small" data-v3-pin="inbox">✉️ Feedback</button>', '<button class="btn small" data-v3-pin="scanners">🧹 Scanners</button>',
      '<button class="btn small" data-v3-pin="tuning">🔧 Tuning</button>', '<button class="btn small" data-v3-pin="liveops">🎯 Live Ops</button>',
      '<button class="btn small" data-v3-pin="qr">📱 QR</button>', '<button class="btn small" data-v3-pin="governance">🧭 Governance</button>'].join('');
    var app = $('adminApp'); if (app) app.insertBefore(bar, app.firstChild);
    // palette overlay
    document.body.insertAdjacentHTML('beforeend', '<div id="v3Palette" class="v3Palette hidden"><div class="v3PalBox"><input type="text" id="v3PalInput" placeholder="Jump to a tab, find a player, run an action…" autocomplete="off"><div id="v3PalList" class="v3PalList"></div><div class="muted v3PalHint">↑↓ navigate · Enter run · Esc close</div></div></div>');
    var pal = $('v3Palette');
    var th = pref('theme') || 'light'; V3.theme = th; document.documentElement.setAttribute('data-v3-theme', th);
    if (pref('subpreview') === '1') document.body.classList.add('v3-subpreview');
    $('v3CmdBtn').onclick = openPalette;
    $('v3NotifBtn').onclick = openNotifications;
    $('v3ThemeBtn').onclick = cycleTheme;
    pal.addEventListener('click', function (ev) { if (ev.target === pal) closePalette(); });
  }
  function cycleTheme() {
    var order = ['light', 'dark', 'gold']; V3.theme = order[(order.indexOf(V3.theme) + 1) % order.length];
    pref('theme', V3.theme); document.documentElement.setAttribute('data-v3-theme', V3.theme);
    toast('Admin theme: ' + V3.theme, 'ok');
  }
  /* command palette */
  var SUBS_FLAT = [];
  function flatSubs() {
    if (SUBS_FLAT.length) return SUBS_FLAT;
    API.GROUPS.forEach(function (g) { g.subs.forEach(function (s) { SUBS_FLAT.push({ group: g.id, sub: s[0], label: s[1], groupLabel: g.label }); }); });
    return SUBS_FLAT;
  }
  function paletteActions() {
    return [
      { label: '🚨 Toggle Lockdown Mode', run: function () { API.switchSub('governance'); setTimeout(function () { var b = document.querySelector('[data-v3="gv-lockdown"]'); if (b) b.click(); }, 60); } },
      { label: '📨 Send Inbox message…', run: function () { API.switchSub('inbox'); } },
      { label: '🎆 Fire fireworks pulse', run: function () { firePulse('fireworks'); } },
      { label: '💾 Force everyone to save', run: function () { firePulse('forcesave'); } },
      { label: '🎟️ Create a redeem code', run: function () { API.switchSub('redeem'); } },
      { label: '🎨 Open admin theme switcher', run: cycleTheme },
      { label: '📋 Copy rules hash', run: copyRulesHash }
    ];
  }
  function openPalette() {
    var pal = $('v3Palette'); if (!pal) return; V3.paletteOpen = true; pal.classList.remove('hidden');
    var inp = $('v3PalInput'); inp.value = ''; renderPalette(''); inp.focus();
    inp.oninput = function () { renderPalette(inp.value); };
    inp.onkeydown = function (ev) {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); V3.paletteIdx = Math.min(V3.paletteItems.length - 1, V3.paletteIdx + 1); markPalette(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); V3.paletteIdx = Math.max(0, V3.paletteIdx - 1); markPalette(); }
      else if (ev.key === 'Enter') { ev.preventDefault(); runPalette(V3.paletteIdx); }
      else if (ev.key === 'Escape') { closePalette(); }
    };
  }
  function closePalette() { var pal = $('v3Palette'); if (pal) pal.classList.add('hidden'); V3.paletteOpen = false; }
  function renderPalette(q) {
    q = String(q || '').toLowerCase(); var items = [];
    flatSubs().forEach(function (s) { if (!q || s.label.toLowerCase().indexOf(q) >= 0 || s.sub.indexOf(q) >= 0) items.push({ label: s.label + '  ·  ' + s.groupLabel, run: function () { API.switchGroup(s.group); API.switchSub(s.sub); } }); });
    if (q) {
      API.usersArr().forEach(function (u) { var hay = ((u.displayName || '') + ' ' + (u.email || '') + ' ' + u.uid).toLowerCase(); if (hay.indexOf(q) >= 0) items.push({ label: '👤 ' + (u.displayName || '?') + ' · ' + (u.email || '') + ' · ' + u.uid, run: function () { V3.timelineUid = u.uid; API.switchSub('timeline'); } }); });
      (A.data.customItems ? Object.keys(A.data.customItems) : []).forEach(function (id) { var c = A.data.customItems[id]; if (c && c.deleted !== true && String(c.name || '').toLowerCase().indexOf(q) >= 0) items.push({ label: '✨ ' + c.name + ' · ' + id, run: function () { API.switchGroup('custom'); API.switchSub('explorer'); } }); });
      paletteActions().forEach(function (a) { if (a.label.toLowerCase().indexOf(q) >= 0) items.push(a); });
    } else {
      paletteActions().forEach(function (a) { items.push(a); });
    }
    V3.paletteItems = items; V3.paletteIdx = 0;
    var list = $('v3PalList'); if (list) list.innerHTML = items.slice(0, 40).map(function (it, i) { return '<div class="v3PalItem' + (i === 0 ? ' active' : '') + '" data-pal="' + i + '">' + esc(it.label) + '</div>'; }).join('') || '<div class="muted" style="padding:10px">No matches.</div>';
    if (list) list.onclick = function (ev) { var d = ev.target.closest('[data-pal]'); if (d) runPalette(Number(d.getAttribute('data-pal'))); };
  }
  function markPalette() { Array.prototype.forEach.call(document.querySelectorAll('#v3PalList .v3PalItem'), function (el, i) { el.classList.toggle('active', i === V3.paletteIdx); }); var a = document.querySelector('#v3PalList .v3PalItem.active'); if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' }); }
  function runPalette(i) { var it = V3.paletteItems[i]; if (!it) return; closePalette(); try { it.run(); } catch (e) { toast('Palette action failed: ' + (e.message || e), 'err'); } }

  /* notifications */
  function notifData() {
    var st = settingsNow(); var out = [];
    var pending = API.usersArr().filter(function (u) { return u.status === 'pending'; }); if (pending.length) out.push({ text: '⏳ ' + pending.length + ' signup(s) waiting for approval', go: ['users', 'approvals'] });
    var flags = API.computeFlags ? API.computeFlags() : []; if (flags.length) out.push({ text: '🚩 ' + flags.length + ' flagged player(s) in the review queue', go: ['live', 'flags'] });
    var nf = Object.keys(A.data.feedback || {}).filter(function (k) { var x = A.data.feedback[k]; return x && x.deleted !== true && x.status === 'new'; }); if (nf.length) out.push({ text: '✉️ ' + nf.length + ' new feedback ticket(s)', go: ['users', 'inbox'] });
    var ap = Object.keys(A.data.appeals || {}).filter(function (k) { var x = A.data.appeals[k]; return x && x.deleted !== true && x.status === 'open'; }); if (ap.length) out.push({ text: '🧾 ' + ap.length + ' open fair-play appeal(s)', go: ['mod', 'moderation'] });
    var ar = Object.keys(A.data.accountRequests || {}).filter(function (k) { var x = A.data.accountRequests[k]; return x && x.deleted !== true && x.status === 'pending'; }); if (ar.length) out.push({ text: '🗑️ ' + ar.length + ' account-deletion request(s)', go: ['users', 'approvals'] });
    if (st.lockdownMode === true) out.push({ text: '🚨 Lockdown Mode is ACTIVE', go: ['mod', 'governance'] });
    if (st.maintenanceMode === true) out.push({ text: '🛠️ Maintenance mode is ON', go: ['overview', 'overview'] });
    var now_ = now(); if (st.maintStartAt && st.maintEndAt && now_ >= st.maintStartAt && now_ < st.maintEndAt) out.push({ text: '🛠️ Scheduled maintenance window is live (ends ' + dt(st.maintEndAt) + ')', go: ['mod', 'governance'] });
    return out;
  }
  function refreshNotifBadge() {
    if (!API.A.user) return;
    var n = notifData().length; var b = $('v3NotifBadge'); if (b) { b.textContent = n; b.classList.toggle('hidden', n === 0); }
    var lp = $('v3LockPill'); if (lp) lp.classList.toggle('hidden', settingsNow().lockdownMode !== true);
  }
  function openNotifications() {
    var items = notifData();
    API.openAdminModal('🔔 Notification Center', items.length ? '<ul class="notifList">' + items.map(function (x, i) { return '<li><button class="btn small" data-v3-notif="' + i + '">' + esc(x.text) + '</button></li>'; }).join('') + '</ul>' : '<p class="muted">✅ All clear — nothing needs attention.</p>', 'notif');
    Array.prototype.forEach.call(document.querySelectorAll('[data-v3-notif]'), function (b) { b.onclick = function () { var it = items[Number(b.getAttribute('data-v3-notif'))]; API.closeAdminModal(); if (it) { API.switchGroup(it.go[0]); API.switchSub(it.go[1]); } }; });
  }

  /* idle logout (#227) + reauth-lock pref change */
  setInterval(function () {
    if (!API.A.user) return;
    if (now() - V3.lastAct > 60000) return; // only evaluate when tab is being used? no: idle means no interaction
    if (now() - V3.lastAct > 60000) return;
  }, 30000);
  setInterval(function () {
    if (!API.A.user) return;
    var mins = Number(settingsNow().adminIdleMinutes) || 30;
    if (now() - V3.lastAct > mins * 60000) {
      toast('Auto sign-out after ' + mins + ' min of inactivity', 'err');
      try { S.signOut(); } catch (e) { }
      V3.lastAct = now();
    }
  }, 15000);
  ['pointerdown', 'keydown', 'mousemove'].forEach(function (ev) { document.addEventListener(ev, function () { V3.lastAct = now(); }, true); });

  function copyRulesHash() {
    var h = window.CLICKER_RULES_HASH || '';
    try { navigator.clipboard.writeText(h); } catch (e) { }
    toast('Rules hash copied: ' + h.slice(0, 16) + '…', 'ok');
  }

  /* ── delegated events ─────────────────────────────────────────────────── */
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-v3],[data-v3-pin]') : null;
    if (el && el.getAttribute('data-v3-pin')) {
      var sub = el.getAttribute('data-v3-pin');
      var g = API.GROUPS.filter(function (x) { return x.subs.some(function (s) { return s[0] === sub; }); })[0];
      if (g) { API.switchGroup(g.id); API.switchSub(sub); }
      return;
    }
    if (!el) return;
    var act = el.getAttribute('data-v3');
    var id = el.getAttribute('data-id');
    if (act === 'tuning-save') return guard(saveTuning);
    if (act === 'tuning-reset') { TUNE_FIELDS.forEach(function (x) { var inp = $('tune-' + x[0]); if (inp) inp.value = x[4]; }); return; }
    if (act === 'tuning-clear') return guard(async function () { var e = economyNow(); delete e.tuning; stamp(e); if (await save({ economy: e }, 'economy.tuning.clear', null, { cleared: true }, '')) API.forceRender(); });
    if (act === 'hh-save') return guard(saveHappyHour);
    if (act === 'ne-save') return guard(saveNextEvent);
    if (act === 'gb-save') return guard(function () { return saveGlobalBoss(undefined); });
    if (act === 'gb-start') return guard(function () { return saveGlobalBoss(true); });
    if (act === 'gb-stop') return guard(function () { return saveGlobalBoss(false); });
    if (act === 'cg-save') return guard(function () { return saveCoop(undefined); });
    if (act === 'cg-start') return guard(function () { return saveCoop(true); });
    if (act === 'cg-stop') return guard(function () { return saveCoop(false); });
    if (act === 'pulse') return guard(function () { return firePulse(el.getAttribute('data-type')); });
    if (act === 'rc-create') return guard(createRedeemCode);
    if (act === 'rc-toggle') return guard(function () { return toggleRedeem(id); });
    if (act === 'rc-delete') return guard(function () { return deleteRedeem(id); });
    if (act === 'poll-create') return guard(createPoll);
    if (act === 'poll-toggle') return guard(function () { return togglePoll(id); });
    if (act === 'poll-delete') return guard(function () { return deletePoll(id); });
    if (act === 'ct-create') return guard(createCustomTheme);
    if (act === 'ct-edit') return loadThemeToForm(id);
    if (act === 'ct-delete') return guard(function () { return deleteCustomTheme(id); });
    if (act === 'ca-create') return guard(createCustomAch);
    if (act === 'ca-delete') return guard(function () { return deleteCustomAch(id); });
    if (act === 'qr-gen') { V3.qrText = val('qrInput').trim(); V3.qrSize = Math.min(640, Math.max(120, num('qrSize', 260))); var o = $('qrOut'); if (o) o.innerHTML = qrSvgHtml(V3.qrText, V3.qrSize); return; }
    if (act === 'qr-preset') { V3.qrText = el.getAttribute('data-url'); var inp = $('qrInput'); if (inp) inp.value = V3.qrText; var o2 = $('qrOut'); if (o2) o2.innerHTML = qrSvgHtml(V3.qrText, V3.qrSize); return; }
    if (act === 'qr-download-svg') return downloadQrSvg();
    if (act === 'qr-download-png') return downloadQrPng();
    if (act === 'qr-copy') { try { navigator.clipboard.writeText(V3.qrText); } catch (e) { } toast('Link copied', 'ok'); return; }
    if (act === 'tag-filter') { A.tagFilter = el.getAttribute('data-tag'); API.forceRender(); return; }
    if (act === 'tag-add') { var inp2 = document.querySelector('[data-v3-tagnew="' + id + '"]'); var tg = inp2 ? inp2.value.trim() : ''; return guard(function () { return setUserTag(el.getAttribute('data-uid'), tg, true); }); }
    if (act === 'tag-rm') { ev.preventDefault(); return guard(function () { return setUserTag(el.getAttribute('data-uid'), el.getAttribute('data-tag'), false); }); }
    if (act === 'bulk-tag-add') return guard(function () { return bulkTag(true); });
    if (act === 'bulk-tag-rm') return guard(function () { return bulkTag(false); });
    if (act === 'tl-load') { V3.timelineUid = val('tlUid'); API.forceRender(); return; }
    if (act === 'inbox-send') return guard(sendInbox);
    if (act === 'fb-status') return guard(function () { return setFbStatus(id, el.getAttribute('data-st')); });
    if (act === 'fb-reply') return guard(function () { return replyFb(id); });
    if (act === 'fb-delete') return guard(function () { return deleteFb(id); });
    if (act === 'scan-run') { var out = $('scanOut'); if (out) out.innerHTML = runScanners(); return; }
    if (act === 'scan-fix') { if (el.getAttribute('data-fix') === 'fixLifetime') return guard(fixLifetimeScores); return; }
    if (act === 'cl-create') return guard(createChangelog);
    if (act === 'cl-toggle') return guard(function () { return toggleChangelog(id); });
    if (act === 'cl-delete') return guard(function () { return deleteChangelog(id); });
    if (act === 'ff-create') return guard(createFunFact);
    if (act === 'ff-delete') return guard(function () { return deleteFunFact(id); });
    if (act === 'hof-create') return guard(createHof);
    if (act === 'hof-delete') return guard(function () { return deleteHof(id); });
    if (act === 'arch-snapshot') return guard(snapshotArchive);
    if (act === 'arch-delete') return guard(function () { return deleteArchive(id); });
    if (act === 'tr-create') return guard(createTournament);
    if (act === 'tr-snapshot') return guard(function () { return tournamentSnapshot(id); });
    if (act === 'tr-status') return guard(function () { return tournamentCycle(id); });
    if (act === 'tr-delete') return guard(function () { return deleteTournament(id); });
    if (act === 'copy-rules-hash') return copyRulesHash();
    if (act === 'go-extras') { API.switchGroup('mod'); API.switchSub('extras'); return; }
    if (act === 'gv-lockdown') return guard(toggleLockdown);
    if (act === 'gv-maint-save') return guard(function () { return saveMaintWindow(false); });
    if (act === 'gv-maint-clear') return guard(function () { return saveMaintWindow(true); });
    if (act === 'gv-adv-save') return guard(saveAdvSettings);
    if (act === 'gv-perm-preset') return guard(function () { return applyPermPreset(el.getAttribute('data-preset')); });
    if (act === 'roadmap-toast') { var items = ['Command palette ⌘K', 'User tags & groups', 'Bulk tag / inbox', 'Redeem codes', 'Community polls', 'Tournaments', 'Live changelog', 'Custom themes', 'Custom achievements', 'Health scanners', 'RTDB usage estimator', 'Re-auth lock', 'Admin idle logout']; var n = Math.round(items.length * 0.8); var st2 = settingsNow(); st2.noticeBanner = '🛠️ v1.1 upgrade: ' + n + '/' + items.length + ' roadmap features live!'; st2.noticeBannerEnabled = true; stamp(st2); return guard(async function () { if (await save({ settings: st2 }, 'settings.notice', null, { noticeBanner: st2.noticeBanner }, '')) API.forceRender(); }); }
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t && t.matches && t.matches('[data-ct-color]')) refreshCtPreview();
    if (t && t.matches && t.matches('[data-v3-tune]')) { /* tuning inputs are read on Save via id */ }
    if (t && t.matches && t.matches('[data-v3-tagchk]')) updateTagCheckedCount();
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t) return;
    if (t.id === 'gvReauthLock') { pref('reauthlock', t.checked ? '1' : '0'); toast(t.checked ? 'Re-auth lock ON (gated writes ask for password once per 2 min)' : 'Re-auth lock OFF', 'ok'); }
    if (t.id === 'gvSubPreview') { pref('subpreview', t.checked ? '1' : '0'); document.body.classList.toggle('v3-subpreview', t.checked); }
    if (t.matches && t.matches('[data-v3-roadmap]')) { var done = {}; try { done = JSON.parse(pref('roadmap') || '{}'); } catch (e) { } done[t.getAttribute('data-v3-roadmap')] = t.checked; pref('roadmap', JSON.stringify(done)); }
    if (t.matches && t.matches('[data-v3-tagchk]')) updateTagCheckedCount();
  });
  document.addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'K')) { ev.preventDefault(); if (API.A.role === 'admin') { if (V3.paletteOpen) closePalette(); else openPalette(); } }
  });
  /* refresh notification badge + live panels after each data tick */
  setInterval(function () { try { refreshNotifBadge(); var sub = API.A.sub; if (sub === 'qr' || sub === 'usage') { /* static */ } } catch (e) { } }, 2500);

  var origRenderPanel = null;
  function hookRender() {
    if (origRenderPanel) return;
    var A_ = API.A;
    // wrap renderPanel to run post-render wiring (preview, badge)
    origRenderPanel = API.renderPanel;
    API.renderPanel = function (force) { origRenderPanel(force); try { afterRender(); } catch (e) { } };
  }
  function afterRender() {
    var sub = API.A.sub;
    if (sub === 'themes') refreshCtPreview();
    if (sub === 'tags') updateTagCheckedCount();
    refreshNotifBadge();
    document.body.classList.toggle('v3-subpreview', pref('subpreview') === '1');
    var rh = $('rhValue'); if (rh && !rh.textContent) rh.textContent = window.CLICKER_RULES_HASH || '(missing)';
  }

  function init() {
    injectHeader(); hookRender();
    // first render may have happened before we wrapped renderPanel: force one to wire preview
    setTimeout(function () { try { API.forceRender(); refreshNotifBadge(); } catch (e) { } }, 400);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* Static id-reference table for the admin wiring audit. These fields are read through the
     num()/val()/checked() helpers above (looked up by id at call time). */
  function v3FieldIdRefs() {
    return [
    $('archMonth'), $('bulkTagInput'), $('caDescEn'), $('caDescKo'), $('caIcon'), $('caId'), $('caMetric'), $('caNameEn'), $('caNameKo'),
    $('caTarget'), $('cgEnds'), $('cgId'), $('cgRewardType'), $('cgRewardValue'), $('cgTarget'), $('cgThemeId'), $('cgTitleEn'), $('cgTitleKo'),
    $('clAt'), $('clId'), $('clItemsEn'), $('clItemsKo'), $('clPub'), $('clVer'), $('ctBonus'), $('ctCost'), $('ctCurrency'), $('ctIcon'), $('ctId'),
    $('ctName'), $('ctParticle'), $('ctUnlock'), $('ffEn'), $('ffKo'), $('gbEmoji'), $('gbEnds'), $('gbHpLeft'), $('gbHpMax'), $('gbId'),
    $('gbName'), $('gbRewardPct'), $('gbRewardStar'), $('gvAdminIdle'), $('gvAllowSignup'), $('gvAutoDomain'), $('gvBoardPoll'), $('gvCelebration'),
    $('gvGiftCap'), $('gvGiftVal'), $('gvLockMsg'), $('gvMaintEnd'), $('gvMaintMsgEn'), $('gvMaintMsgKo'), $('gvMaintStart'), $('gvNoDrops'),
    $('gvNoticeEn'), $('gvNoticeKo'), $('gvNoticeOn'), $('gvPauseSync'), $('gvPermExp'), $('gvReauthIdle'), $('gvReqVerify'), $('gvResetWait'),
    $('gvSchoolWifi'), $('gvStarterScore'), $('gvStarterTheme'), $('gvStreakTz'), $('hhEnabled'), $('hhEnd'), $('hhMult'), $('hhStart'),
    $('hhWeekday'), $('hofNote'), $('hofTitle'), $('hofWinner'), $('ibKind'), $('ibMessage'), $('ibTitle'), $('ibUid'), $('neAt'), $('neEnabled'),
    $('neTitleEn'), $('neTitleKo'), $('plA'), $('plAKo'), $('plB'), $('plBKo'), $('plClose'), $('plQ'), $('plQKo'), $('qrInput'), $('qrSize'),
    $('rcCode'), $('rcExp'), $('rcMax'), $('rcNote'), $('rcTheme'), $('rcType'), $('rcValue'), $('tlUid'), $('trEnd'), $('trEx'), $('trName'),
    $('trPrize'), $('trRules'), $('trStart'), $('trStatus'), $('trWhite')
    ];
  }

  window.ClickerAdminV3 = {
    render: {
      tuning: renderTuning, liveops: renderLiveOps, redeem: renderRedeem, themes: renderThemes, achievements: renderAchievements, qr: renderQr,
      tags: renderTags, timeline: renderTimeline, inbox: renderInbox, scanners: renderScanners, usage: renderUsage, content: renderContent, governance: renderGovernance
    },
    V3: V3, openPalette: openPalette, closePalette: closePalette, refreshNotifBadge: refreshNotifBadge, runScanners: runScanners
  };
})();

/* ══════════════════════════════════════════════════════════════════════════
   MERGED MODULE — Wave 2 admin Power Pack (formerly admin/admin-v4.js)
   Same scope-isolated IIFE, evaluated right after the v1.1 module.
   ══════════════════════════════════════════════════════════════════════════ */
/* ============================================================================
   Clicker_Game — admin/admin.js · merged Wave 2 Power Pack module (formerly admin/admin-v4.js, 100% English UI)
   Adds a new top-level admin group "⚡ Wave 2" with 4 sub-tabs:
     · w2bulk     — Bulk Ops 2.0 (tag-targeted bulk ops, dry-run, CSV import)
     · w2accounts — Accounts 2.0 (column chooser, sticky col, copy UID,
                    pagination, saved prefs, quick filters, strike UI, archive,
                    badge / name / messages / overrides UIs)
     · w2items    — Items · Logs 2.0 (Gift Tree inspector/recall, Mystery Gift,
                    item clone / assign-online / unassign-all / sales chart,
                    log filters, JSON diff, CSV export, audit summary,
                    snapshot diff)
     · w2govern   — Governance 2.0 (permission presets, economy simulator with
                    SVG curve, quick stats, j/k nav, sound cue, styled confirm,
                    dirty indicator, checklists, multi-tab guard, secret note,
                    default tab, desktop notifications, activity digest)
   Every write goes through the same guarded update + adminLogs hash chain
   helpers exposed by admin.js (window.ClickerAdminAPI). No Hangul.
   ============================================================================ */
(function () {
  'use strict';
  var API = window.ClickerAdminAPI; if (!API) return;
  var A = API.A, S = API.S, M = API.M, Big = API.Big;
  var $ = function (id) { return document.getElementById(id); };
  var esc = API.esc, f = API.f, now = API.now, dt = API.dt, ago = API.ago, toast = API.toast;

  /* ── local (browser) preferences ───────────────────────────────────────── */
  function pget(k, def) { try { var v = localStorage.getItem('clicker_admin_w2_' + k); return v === null ? (def === undefined ? '' : def) : v; } catch (e) { return def === undefined ? '' : def; } }
  function pset(k, v) { try { localStorage.setItem('clicker_admin_w2_' + k, String(v)); } catch (e) { } return v; }
  function pjson(k, def) { try { var s = localStorage.getItem('clicker_admin_w2_' + k); return s ? JSON.parse(s) : def; } catch (e) { return def; } }
  function pjsonset(k, v) { try { localStorage.setItem('clicker_admin_w2_' + k, JSON.stringify(v)); } catch (e) { } }

  var W4 = {
    busy: false, tab: '', confirmRes: null,
    bulk: { scope: 'all', scopeTag: '', op: 'addTag', picked: [], pickSearch: '' },
    dry: null, csvPlan: null,
    acc: { search: '', filter: 'all', page: 1, pageSize: Number(pget('acc_pagesize', '10')) || 10, sortKey: pget('acc_sortkey', 'email'), sortDir: Number(pget('acc_sortdir', '1')) || 1, selected: {}, drawer: '', colsOpen: false },
    giftUid: '', snapUid: '', snapA: '', snapB: '',
    log: { from: '', to: '', target: '', prefix: '', regex: '', page: 1, pageSize: 25, diffKey: '' },
    ci: { category: '', rarity: '', sort: 'sortOrder' },
    kbdIdx: 0, lastPending: 0, lastFlags: 0, tickerAt: 0, tabId: Math.random().toString(36).slice(2, 8),
    defaultTabDone: false
  };

  var COLS = [
    ['email', 'Email', true], ['name', 'Name', true], ['uid', 'UID', false], ['status', 'Status', true],
    ['role', 'Role', false], ['lang', 'Lang', false], ['streak', 'Streak', true], ['score', 'Score', true],
    ['lifetime', 'Lifetime', true], ['stardust', 'Stardust', false], ['clicks', 'Clicks', false],
    ['tags', 'Tags', true], ['badge', 'Badge', true], ['archived', 'Archived', false], ['ip', 'IP', false], ['active', 'Last seen', false]
  ];
  function savedCols() {
    var s = pjson('acc_cols', null); var out = {};
    COLS.forEach(function (c) { out[c[0]] = s && typeof s[c[0]] === 'boolean' ? s[c[0]] : c[2]; });
    return out;
  }
  function saveCols(c) { pjsonset('acc_cols', c); }

  /* ── styled confirmation modal (#92, #93) ─────────────────────────────── */
  function w2Confirm(message, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      W4.confirmRes = resolve;
      var kind = opts.danger ? ' danger' : '';
      API.openAdminModal(opts.title || 'Confirm this action',
        '<div class="w2Confirm"><p class="w2ConfirmMsg">' + esc(message) + '</p>' +
        (opts.detail ? '<div class="w2ConfirmDetail muted">' + esc(opts.detail) + '</div>' : '') +
        '<div class="rowBtns"><button class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" id="w2ConfirmOk">' + esc(opts.okLabel || 'Confirm') + '</button>' +
        '<button class="btn" id="w2ConfirmCancel">Cancel</button></div></div>', 'w2confirm');
      var ok = $('w2ConfirmOk'), cancel = $('w2ConfirmCancel');
      if (ok) ok.onclick = function () { finish(true); };
      if (cancel) cancel.onclick = function () { finish(false); };
      function finish(v) { if (!W4.confirmRes) return; W4.confirmRes = null; API.closeAdminModal(); resolve(v); }
      W4._finishConfirm = finish;
    });
  }
  /* let admin.js's modal Escape/backdrop close resolve the pending confirm as "no" */
  function cancelConfirmIfOpen() { if (W4.confirmRes && W4._finishConfirm) W4._finishConfirm(false); }

  /* ── sound cue (#91) ──────────────────────────────────────────────────── */
  function w2Beep(kind) {
    if (pget('soundcue', '0') !== '1') return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      if (!W4.ctx) W4.ctx = new AC();
      var ctx = W4.ctx; if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e0) { } }
      var o = ctx.createOscillator(), g = ctx.createGain(); o.connect(g); g.connect(ctx.destination);
      o.type = 'sine'; o.frequency.value = kind === 'err' ? 220 : (kind === 'alert' ? 880 : 660);
      g.gain.setValueAtTime(0.04, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
      o.start(); o.stop(ctx.currentTime + 0.18);
    } catch (e) { }
  }

  /* ── shared data helpers ──────────────────────────────────────────────── */
  function usersList() { return API.usersArr().slice().sort(function (a, b) { return String(a.email || '').localeCompare(String(b.email || '')); }); }
  function modOf(uid) { return (A.data.userModeration || {})[uid] || null; }
  function tagsOf(u) { var t = (u && u.tags) || {}; return Object.keys(t).filter(function (k) { return t[k] === true; }); }
  function allTagCounts() {
    var set = {}; usersList().forEach(function (u) { tagsOf(u).forEach(function (tg) { set[tg] = (set[tg] || 0) + 1; }); });
    return Object.keys(set).sort().map(function (k) { return { tag: k, n: set[k] }; });
  }
  function isOnline(uid) { var s = API.saveOf(uid); return !!(s && (now() - (s.lastActiveAt || 0)) < 5 * 60000); }
  function onlineCount() { return usersList().filter(function (u) { return isOnline(u.uid); }).length; }
  function customList() { var ci = A.data.customItems || {}; return Object.keys(ci).map(function (k) { var c = Object.assign({}, ci[k]); c.id = c.id || k; return c; }); }
  function activeCustom() { return customList().filter(function (c) { return c.deleted !== true; }); }
  function uidLabel(uid) { var u = (A.data.users || {})[uid]; return u ? ((u.displayName || '?') + ' · ' + (u.email || uid)) : uid; }
  function copyText(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { var pr = navigator.clipboard.writeText(t); if (pr && pr.catch) pr.catch(function () { }); return true; } } catch (e) { }
    try { var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e2) { return false; }
  }
  function downloadText(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'application/json' }); var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { } }, 1500);
    } catch (e) { toast('Download failed: ' + (e.message || e), 'err'); }
  }
  function stampStr() { var d = new Date(); function p(n) { return String(n).padStart(2, '0'); } return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
  function parseLocalMs(s) { if (!s) return 0; var t = Date.parse(s); return isFinite(t) ? t : 0; }

  /* guarded write: S.update + adminLogs hash-chain record */
  function guard(fn) {
    if (W4.busy) return;
    W4.busy = true;
    Promise.resolve().then(fn).catch(function (e) { toast('Failed: ' + (e && (e.code || e.message) || e), 'err'); w2Beep('err'); }).then(function () { W4.busy = false; });
  }
  async function write(logAction, updates, before, after, note, targetUid) {
    try {
      await S.update(updates);
      var keys = Object.keys(updates);
      var rec = API.logRec(logAction, keys.length === 1 ? keys[0] : (keys.length + ' paths'), before || null, after || updates, note || '', targetUid || undefined);
      try { await S.set('adminLogs/' + rec.key, rec.rec); } catch (e0) { }
      try { await S.logAccess(A.user.uid, A.user.email, 'admin', 'admin.' + logAction, keys[0] || ''); } catch (e1) { }
      w2Beep('ok');
      return true;
    } catch (e) { toast('Write failed: ' + (e && (e.code || e.message) || e), 'err'); w2Beep('err'); return false; }
  }
  function baseModeration(uid) {
    var cur = Object.assign({}, modOf(uid) || {});
    var base = { banned: cur.banned === true, timeoutUntil: cur.timeoutUntil || 0, shadowBan: cur.shadowBan === true, giftLocked: cur.giftLocked === true, socialLocked: cur.socialLocked === true,
      updatedAt: now(), updatedBy: A.user.uid };
    Object.assign(base, cur, { updatedAt: now(), updatedBy: A.user.uid });
    return base;
  }

  /* ══════════════════════════════════════════════════════════════════════
     GROUP REGISTRATION — ⚡ Wave 2 (4 sub-tabs)
     ══════════════════════════════════════════════════════════════════════ */
  var W2_GROUP = { id: 'wave2', label: '⚡ Wave 2', subs: [
    ['w2bulk', '⚡ Bulk Ops 2.0'], ['w2accounts', '📋 Accounts 2.0'], ['w2items', '🎁 Items · Logs 2.0'], ['w2govern', '🧭 Governance 2.0']
  ] };
  if (API.GROUPS && !API.GROUPS.some(function (g) { return g.id === 'wave2'; })) API.GROUPS.push(W2_GROUP);

  /* ══════════════════════════════════════════════════════════════════════
     BULK OPS 2.0  (#3–#18)
     ══════════════════════════════════════════════════════════════════════ */
  function bulkScopeUsers(fromDom) {
    var b = W4.bulk; var users = usersList();
    if (fromDom !== false) {
      var scope = $('w2BulkScope') ? $('w2BulkScope').value : b.scope;
      var tag = $('w2BulkScopeTag') ? $('w2BulkScopeTag').value : b.scopeTag;
      b.scope = scope; b.scopeTag = tag;
    }
    var scope = b.scope, tag = b.scopeTag;
    if (scope === 'approved') return users.filter(function (u) { return u.status === 'approved'; });
    if (scope === 'online') return users.filter(function (u) { return isOnline(u.uid); });
    if (scope === 'tag') return users.filter(function (u) { return tag && (u.tags || {})[tag] === true; });
    if (scope === 'users') { var pk = b.picked || []; return users.filter(function (u) { return pk.indexOf(u.uid) >= 0; }); }
    return users;
  }
  function bulkPickCandidates() {
    var q = String(W4.bulk.pickSearch || '').toLowerCase().trim();
    return usersList().filter(function (u) {
      if (!q) return true;
      return ((u.displayName || '') + ' ' + (u.email || '') + ' ' + u.uid).toLowerCase().indexOf(q) >= 0;
    });
  }
  function bulkPickRefreshKeepFocus() {
    var el = $('w2BulkPickSearch'); var a = 0, b = 0; try { a = el.selectionStart; b = el.selectionEnd; } catch (e) { }
    API.forceRender();
    var el2 = $('w2BulkPickSearch'); if (el2) { try { el2.focus(); el2.setSelectionRange(a, b); } catch (e2) { } }
  }
  function bulkPickHtml() {
    if (W4.bulk.scope !== 'users') return '';
    var cand = bulkPickCandidates(); var pk = W4.bulk.picked || [];
    var shown = cand.slice(0, 120);
    return '<div class="w2BulkPicker" id="w2BulkPicker" style="margin-top:8px">' +
      '<div class="inline"><div class="field" style="flex:1;min-width:220px"><label>Search users (name · email · uid)</label><input type="text" id="w2BulkPickSearch" value="' + esc(W4.bulk.pickSearch || '') + '" placeholder="e.g. Jaeyun or user@clicker.test"></div>' +
      '<div class="rowGap" style="align-items:flex-end"><button type="button" class="btn small" data-w2="bulk-pick-all">Select all shown</button><button type="button" class="btn small" data-w2="bulk-pick-clear">Clear</button><span class="pill" id="w2BulkPickCount">✅ ' + pk.length + ' picked</span></div></div>' +
      '<div class="w2BulkPickList" style="max-height:210px;overflow:auto;margin-top:6px;border:1px solid var(--border,#333);border-radius:8px;padding:4px">' +
      (shown.length ? shown.map(function (u) { var on = pk.indexOf(u.uid) >= 0; return '<label class="chk" style="display:block;padding:3px 4px"><input type="checkbox" data-w2-bulkpick="' + esc(u.uid) + '"' + (on ? ' checked' : '') + '> ' + esc(u.displayName || '(no name)') + ' <span class="muted">· ' + esc(u.email || '') + ' · <code>' + esc(u.uid) + '</code></span></label>'; }).join('') : '<span class="muted">No users match this search.</span>') +
      '</div>' + (cand.length > shown.length ? '<p class="muted" style="font-size:11px">… and ' + (cand.length - shown.length) + ' more — refine the search.</p>' : '') + '</div>';
  }
  function renderW2Bulk() {
    var tags = allTagCounts();
    var items = activeCustom().sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    var themes = (window.THEMES || []);
    var scopeTags = '<option value="">— choose a tag —</option>' + tags.map(function (t) { return '<option value="' + esc(t.tag) + '"' + (W4.bulk.scopeTag === t.tag ? ' selected' : '') + '>' + esc(t.tag) + ' (' + t.n + ')</option>'; }).join('');
    var tagChips = tags.length ? tags.map(function (t) { return '<button type="button" class="btn small w2TagChip' + (W4.bulk.scope === 'tag' && W4.bulk.scopeTag === t.tag ? ' active' : '') + '" data-w2="bulk-tagchip" data-tag="' + esc(t.tag) + '">🏷️ ' + esc(t.tag) + ' <span class="pill">' + t.n + '</span></button>'; }).join(' ') : '<span class="muted">No tags yet — add tags in Groups · Tags or with "Add tag" below.</span>';
    var itemOpts = items.length ? items.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc((c.emoji || '🌟') + ' ' + (c.name || c.id) + ' [' + c.id + ']') + '</option>'; }).join('') : '<option value="">— no custom items —</option>';
    var themeOpts = themes.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc((t.icon || '🎨') + ' ' + t.en) + '</option>'; }).join('');
    var last = pjson('lastbulk', null);
    return '<h2 class="secTitle">⚡ Bulk Ops 2.0</h2>' +
      '<p class="muted" style="font-size:12.5px;margin-top:-4px">Target a User Group tag (or everyone / approved / online) and run one bulk operation with a dry-run preview first. Every write is logged to <code>adminLogs</code>.</p>' +

      /* #1 tag chip selector · #2 target count */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🎯 Target</h3>' +
      '<div class="inline"><div class="field"><label>Scope</label><select id="w2BulkScope">' +
      '<option value="all"' + (W4.bulk.scope === 'all' ? ' selected' : '') + '>All accounts</option>' +
      '<option value="approved"' + (W4.bulk.scope === 'approved' ? ' selected' : '') + '>Approved only</option>' +
      '<option value="online"' + (W4.bulk.scope === 'online' ? ' selected' : '') + '>Online (5 min)</option>' +
      '<option value="tag"' + (W4.bulk.scope === 'tag' ? ' selected' : '') + '>🏷️ User Group tag</option>' +
      '<option value="users"' + (W4.bulk.scope === 'users' ? ' selected' : '') + '>👤 Specific users</option></select></div>' +
      '<div class="field"><label>Tag</label><select id="w2BulkScopeTag">' + scopeTags + '</select></div>' +
      '<span class="pill" id="w2BulkCountPill">👥 ' + bulkScopeUsers(false).length + ' users selected</span></div>' +
      '<div class="w2TagChipRow" id="w2BulkTagList">' + tagChips + '</div>' +
      '<div class="rowGap" style="margin-top:8px">' +
      '<button type="button" class="btn small" data-w2="bulk-scope" data-scope="all">All</button>' +
      '<button type="button" class="btn small" data-w2="bulk-scope" data-scope="approved">Approved</button>' +
      '<button type="button" class="btn small" data-w2="bulk-scope" data-scope="online">Online</button>' +
      '<button type="button" class="btn small" data-w2="bulk-scope" data-scope="users">👤 Specific users</button></div>' + bulkPickHtml() + '</div></div>' +

      /* operation picker + parameters */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🧰 Operation</h3>' +
      '<div class="inline"><div class="field"><label>Operation</label><select id="w2BulkOp">' +
      [['addTag', '🏷️ Add tag'], ['rmTag', '🏷️ Remove tag'], ['assignItem', '🎁 Assign custom item'], ['unassignItem', '↩️ Unassign custom item'],
       ['mult', '✖️ Set personal multiplier'], ['message', '📬 Send inbox message'], ['lang', '🌐 Set language'], ['theme', '🎨 Grant / revoke theme'],
       ['streak', '🔥 Set / adjust daily streak'], ['compensate', '💰 Compensate score (flat / % with cap)']].map(function (o) {
        return '<option value="' + o[0] + '"' + (W4.bulk.op === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label>Tag name (add/remove)</label><input type="text" id="w2BulkTag" maxlength="24" placeholder="e.g. class-1-2"></div>' +
      '<div class="field"><label>Custom item</label><select id="w2BulkItem">' + itemOpts + '</select></div></div>' +
      '<div class="inline">' +
      '<div class="field"><label>Multiplier target</label><select id="w2BulkMultKind"><option value="manual">Manual ×</option><option value="auto">Auto ×</option><option value="both">Both</option></select></div>' +
      '<div class="field"><label>Multiplier value</label><input type="number" id="w2BulkMultVal" step="0.05" min="0.01" max="1000000" value="1"></div>' +
      '<div class="field"><label>Language</label><select id="w2BulkLang"><option value="en">en</option><option value="ko">ko</option></select></div>' +
      '<div class="field"><label>Theme</label><select id="w2BulkTheme">' + themeOpts + '</select></div>' +
      '<div class="field"><label>Theme action</label><select id="w2BulkThemeAct"><option value="grant">Grant</option><option value="revoke">Revoke</option></select></div></div>' +
      '<div class="inline">' +
      '<div class="field"><label>Streak mode</label><select id="w2BulkStreakMode"><option value="set">Set to</option><option value="add">Add ±</option></select></div>' +
      '<div class="field"><label>Streak days</label><input type="number" id="w2BulkStreakVal" step="1" value="0"></div>' +
      '<div class="field"><label>Compensate mode</label><select id="w2BulkCompMode"><option value="flat">Flat score</option><option value="pct">% of score</option></select></div>' +
      '<div class="field"><label>Flat amount</label><input type="number" id="w2BulkCompVal" step="1" min="0" value="0"></div>' +
      '<div class="field"><label>% of score</label><input type="number" id="w2BulkCompPct" step="1" min="0" max="1000" value="10"></div>' +
      '<div class="field"><label>Cap (0 = no cap)</label><input type="number" id="w2BulkCompCap" step="1" min="0" value="0"></div></div>' +
      '<div class="field"><label>Inbox message title (max 80)</label><input type="text" id="w2BulkMsgTitle" maxlength="80" placeholder="Class bonus!"></div>' +
      '<div class="field"><label>Inbox message body (max 600)</label><textarea id="w2BulkMsg" rows="2" maxlength="600"></textarea></div>' +
      '<div class="rowBtns"><button type="button" class="btn btn-primary" data-w2="bulk-preview">🔍 Preview (dry-run)</button>' +
      '<button type="button" class="btn btn-ok" id="w2BulkApply" data-w2="bulk-apply"' + (W4.dry ? '' : ' disabled') + '>✅ Apply to targets</button>' +
      '<button type="button" class="btn" data-w2="bulk-clear">Clear preview</button></div></div>' +

      /* #3 dry-run preview panel */
      '<div class="card" id="w2DryRunCard"><h3 class="subTitle" style="margin-top:0">🔍 Dry-run preview</h3><div id="w2DryRun">' + (W4.dry ? W4.dry.html : '<p class="muted">No preview yet. Choose a target + operation and press Preview — nothing is written until you press Apply.</p>') + '</div></div>' +

      /* #15/#16 CSV bulk import */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">📥 CSV bulk import</h3>' +
      '<p class="muted" style="font-size:12px">One row per line: <code>email_or_uid,tag_or_score</code> (tags: prefix a tag with <code>-</code> to remove it). Preview first, then apply.</p>' +
      '<div class="inline"><div class="field"><label>Import as</label><select id="w2CsvKind"><option value="tags">Tags</option><option value="score">Score grant</option></select></div></div>' +
      '<div class="field"><label>CSV rows</label><textarea id="w2CsvInput" rows="4" placeholder="user@clicker.test,class-1-2&#10;uid-other,5000"></textarea></div>' +
      '<div class="rowBtns"><button type="button" class="btn btn-primary" data-w2="csv-preview">🔍 Preview CSV</button>' +
      '<button type="button" class="btn btn-ok" id="w2CsvApply" data-w2="csv-apply"' + (W4.csvPlan ? '' : ' disabled') + '>✅ Apply CSV</button></div>' +
      '<div id="w2CsvPreview">' + (W4.csvPlan ? W4.csvPlan.html : '') + '</div></div>' +

      /* #17 last bulk run summary */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🕘 Last bulk run</h3><div id="w2BulkLast">' +
      (last ? '<b>' + esc(last.op) + '</b> · ' + esc(last.when) + ' · ' + last.count + ' users · ' + last.paths + ' paths' : '<span class="muted">No bulk run recorded in this browser yet.</span>') +
      '</div></div>';
  }

  /* Run parameter read + target computation for ONE bulk op. Pure: no writes. */
  function computeBulkPlan() {
    var op = $('w2BulkOp') ? $('w2BulkOp').value : 'addTag';
    W4.bulk.op = op;
    var targets = bulkScopeUsers();
    if (W4.bulk.scope === 'users' && !targets.length) { toast('👤 Specific users scope: pick at least one user first', 'err'); return null; }
    var updates = {}, rows = [], beforeMap = {}, afterMap = {}, note = '', action = 'w2.bulk.' + op;
    var actor = A.user.uid, at = now();
    var skipped = 0;
    // Real-time: bump saves/{uid}/updatedAt (clearly newer than the existing save) whenever a bulk op changes
    // any field of the save, so the player's open tab (saves/{uid} onValue → adoptServerSave) picks it up at once.
    function touchSave(uid, sv) { var prev = Number(sv && sv.updatedAt) || 0; updates['saves/' + uid + '/updatedAt'] = Math.max(at, prev + 1000); }
    function addRow(uid, before, after) { var u = (A.data.users || {})[uid] || {}; rows.push({ uid: uid, email: u.email || '', name: u.displayName || '', before: before, after: after }); }
    if (op === 'addTag' || op === 'rmTag') {
      var tag = ($('w2BulkTag') ? $('w2BulkTag').value : '').trim();
      if (!/^[A-Za-z0-9 _-]{1,24}$/.test(tag)) { toast('Tag must be 1–24 chars: letters, digits, space, _ or -', 'err'); return null; }
      var on = op === 'addTag';
      targets.forEach(function (u) {
        var has = (u.tags || {})[tag] === true;
        updates['users/' + u.uid + '/tags/' + tag] = on;
        addRow(u.uid, has ? 'has #' + tag : 'no #' + tag, on ? 'has #' + tag : 'no #' + tag);
      });
      beforeMap = { tag: tag, op: op }; afterMap = { tag: tag, on: on }; note = 'Tag ' + tag + ' ' + (on ? 'added to ' : 'removed from ') + targets.length + ' users';
    } else if (op === 'assignItem' || op === 'unassignItem') {
      var itemId = $('w2BulkItem') ? $('w2BulkItem').value : '';
      var defs = A.data.customItems || {};
      if (!itemId || !defs[itemId] || defs[itemId].deleted === true) { toast('Choose a custom item first', 'err'); return null; }
      targets.forEach(function (u) {
        var cur = ((A.data.userCustomItems || {})[u.uid] || {})[itemId] || null;
        if (op === 'assignItem') {
          var nextCount = (cur && cur.deleted !== true ? Number(cur.count) || 0 : 0) + 1;
          updates['userCustomItems/' + u.uid + '/' + itemId] = { itemId: itemId, count: nextCount, grantedBy: actor, grantedAt: at, source: 'assign', deleted: false };
          addRow(u.uid, cur && cur.deleted !== true ? 'count ' + cur.count : 'none', 'count ' + nextCount);
        } else {
          if (!cur || cur.deleted === true) { skipped++; return; }
          updates['userCustomItems/' + u.uid + '/' + itemId + '/deleted'] = true;
          updates['userCustomItems/' + u.uid + '/' + itemId + '/revokedAt'] = at;
          updates['userCustomItems/' + u.uid + '/' + itemId + '/revokedBy'] = actor;
          addRow(u.uid, 'assigned ×' + (cur.count || 0), 'soft-revoked');
        }
      });
      if (!rows.length) { toast('No targets hold this item — nothing to unassign', 'warn'); return null; }
      beforeMap = { item: itemId }; afterMap = { item: itemId, action: op }; note = (op === 'assignItem' ? 'Bulk assign ' : 'Bulk unassign ') + itemId;
    } else if (op === 'mult') {
      var kind = $('w2BulkMultKind') ? $('w2BulkMultKind').value : 'manual';
      var mv = Number($('w2BulkMultVal') ? $('w2BulkMultVal').value : 1); if (!isFinite(mv)) mv = 1;
      mv = Math.min(1e6, Math.max(0.01, mv));
      targets.forEach(function (u) {
        var sv = API.saveOf(u.uid); if (!sv) { skipped++; return; }
        var b = [], a = [];
        if (kind === 'manual' || kind === 'both') { updates['saves/' + u.uid + '/personalManualMult'] = mv; b.push('man ' + (sv.personalManualMult == null ? 1 : sv.personalManualMult)); a.push('man ' + mv); }
        if (kind === 'auto' || kind === 'both') { updates['saves/' + u.uid + '/personalAutoMult'] = mv; b.push('auto ' + (sv.personalAutoMult == null ? 1 : sv.personalAutoMult)); a.push('auto ' + mv); }
        touchSave(u.uid, sv);
        addRow(u.uid, b.join(' · '), a.join(' · '));
      });
      beforeMap = { mult: kind }; afterMap = { mult: mv }; note = 'Bulk multiplier ×' + mv + ' (' + kind + ')';
    } else if (op === 'message') {
      var title = ($('w2BulkMsgTitle') ? $('w2BulkMsgTitle').value : '').trim();
      var msg = ($('w2BulkMsg') ? $('w2BulkMsg').value : '').trim();
      if (!title || !msg) { toast('Write an inbox title and message first', 'err'); return null; }
      targets.forEach(function (u) {
        var key = S.pushKey('inbox/' + u.uid);
        updates['inbox/' + u.uid + '/' + key] = { id: key, from: 'admin', title: title.slice(0, 80), message: msg.slice(0, 600), at: at, read: false, kind: 'message', deleted: false };
        addRow(u.uid, 'inbox ' + Object.keys(((A.data.inbox || {})[u.uid]) || {}).length + ' msgs', '+1 message');
      });
      beforeMap = { title: title }; afterMap = { title: title, to: targets.length }; note = 'Bulk inbox: ' + title;
    } else if (op === 'lang') {
      var lang = $('w2BulkLang') ? $('w2BulkLang').value : 'en'; if (lang !== 'ko') lang = 'en';
      targets.forEach(function (u) {
        var curL = API.userLangOf(u.uid);
        updates['users/' + u.uid + '/lang'] = lang;
        addRow(u.uid, curL, lang);
      });
      beforeMap = { lang: 'mixed' }; afterMap = { lang: lang }; note = 'Bulk language → ' + lang;
    } else if (op === 'theme') {
      var themeId = $('w2BulkTheme') ? $('w2BulkTheme').value : '';
      var act = $('w2BulkThemeAct') ? $('w2BulkThemeAct').value : 'grant';
      if (!themeId) { toast('No theme available', 'err'); return null; }
      targets.forEach(function (u) {
        var sv = API.saveOf(u.uid); if (!sv) { skipped++; return; }
        var owned = !!((sv.themes || {}).owned || {})[themeId];
        updates['saves/' + u.uid + '/themes/owned/' + themeId] = act === 'grant';
        touchSave(u.uid, sv);
        addRow(u.uid, owned ? 'owned' : 'not owned', act === 'grant' ? 'owned' : 'not owned');
      });
      beforeMap = { theme: themeId }; afterMap = { theme: themeId, action: act }; note = 'Bulk theme ' + act + ' ' + themeId;
    } else if (op === 'streak') {
      var smode = $('w2BulkStreakMode') ? $('w2BulkStreakMode').value : 'set';
      var sval = Math.trunc(Number($('w2BulkStreakVal') ? $('w2BulkStreakVal').value : 0)); if (!isFinite(sval)) sval = 0;
      targets.forEach(function (u) {
        var sv = API.saveOf(u.uid); if (!sv) { skipped++; return; }
        var curv = Number(sv.dailyStreak) || 0;
        var next = smode === 'add' ? curv + sval : sval;
        next = Math.min(100000, Math.max(0, Math.round(next)));
        updates['saves/' + u.uid + '/dailyStreak'] = next;
        touchSave(u.uid, sv);
        addRow(u.uid, 'streak ' + curv, 'streak ' + next);
      });
      beforeMap = { streak: smode }; afterMap = { streak: sval }; note = 'Bulk streak ' + smode + ' ' + sval;
    } else if (op === 'compensate') {
      var cmode = $('w2BulkCompMode') ? $('w2BulkCompMode').value : 'flat';
      var flat = Math.max(0, Number($('w2BulkCompVal') ? $('w2BulkCompVal').value : 0) || 0);
      var pct = Math.max(0, Math.min(1000, Number($('w2BulkCompPct') ? $('w2BulkCompPct').value : 0) || 0));
      var cap = Math.max(0, Number($('w2BulkCompCap') ? $('w2BulkCompCap').value : 0) || 0);
      if (cmode === 'flat' && flat <= 0) { toast('Enter a flat compens ation amount', 'err'); return null; }
      if (cmode === 'pct' && pct <= 0) { toast('Enter a compensation %', 'err'); return null; }
      targets.forEach(function (u) {
        var sv = API.saveOf(u.uid); if (!sv) { skipped++; return; }
        var score = Number(sv.score) || 0, life = Number(sv.lifetimeScore) || 0;
        var add = cmode === 'pct' ? score * pct / 100 : flat;
        if (cap > 0) add = Math.min(add, cap);
        add = Math.max(0, Math.floor(add));
        updates['saves/' + u.uid + '/score'] = score + add;
        updates['saves/' + u.uid + '/lifetimeScore'] = Math.max(life, score + add);
        touchSave(u.uid, sv);
        addRow(u.uid, f(score), f(score + add) + ' (+' + f(add) + ')');
      });
      beforeMap = { mode: cmode }; afterMap = { flat: flat, pct: pct, cap: cap }; note = 'Bulk compensate (' + cmode + ')';
    }
    if (!Object.keys(updates).length) { toast('No users matched — nothing to preview', 'warn'); return null; }
    return { op: op, targets: targets.length, skipped: skipped, rows: rows, updates: updates, before: beforeMap, after: afterMap, note: note, action: action };
  }
  function previewBulk() {
    var plan = computeBulkPlan(); if (!plan) return;
    var rows = plan.rows; var shown = rows.slice(0, 60);
    var html = '<div class="w2DryMeta"><span class="pill">🎯 ' + plan.targets + ' target users</span> <span class="pill">✏️ ' + Object.keys(plan.updates).length + ' paths</span>' +
      (plan.skipped ? ' <span class="pill">⏭️ ' + plan.skipped + ' skipped (no save)</span>' : '') + ' <span class="muted">' + esc(plan.note) + '</span></div>' +
      '<table class="tbl w2DryTable"><thead><tr><th>User</th><th>Before</th><th>→ After</th></tr></thead><tbody>' +
      shown.map(function (r) { return '<tr><td>' + esc(r.name || r.uid) + '<div class="muted" style="font-size:11px">' + esc(r.email || r.uid) + '</div></td><td>' + esc(r.before) + '</td><td><b>' + esc(r.after) + '</b></td></tr>'; }).join('') +
      '</tbody></table>' + (rows.length > shown.length ? '<p class="muted">… and ' + (rows.length - shown.length) + ' more rows.</p>' : '');
    W4.dry = { plan: plan, html: html };
    var box = $('w2DryRun'); if (box) box.innerHTML = html;
    var btn = $('w2BulkApply'); if (btn) btn.disabled = false;
    toast('Dry-run ready: ' + rows.length + ' rows affected', 'ok');
  }
  async function applyBulk() {
    if (!W4.dry || !W4.dry.plan) { toast('Run Preview first', 'warn'); return; }
    var plan = W4.dry.plan;
    var ok = await w2Confirm('Apply "' + plan.op + '" to ' + plan.targets + ' users (' + Object.keys(plan.updates).length + ' RTDB paths)?', { title: '⚡ Apply bulk operation', detail: plan.note, okLabel: 'Apply now' });
    if (!ok) return;
    var n = Object.keys(plan.updates).length;
    if (await write(plan.action, plan.updates, plan.before, plan.after, plan.note)) {
      pjsonset('lastbulk', { op: plan.op, when: dt(now()), count: plan.rows.length, paths: n });
      W4.dry = null; toast('Applied ✓ ' + plan.note, 'ok');
      API.forceRender();
    }
  }
  /* #15/#16 CSV bulk import — parse, preview, apply */
  function previewCsv() {
    var raw = $('w2CsvInput') ? $('w2CsvInput').value : '';
    var kind = $('w2CsvKind') ? $('w2CsvKind').value : 'tags';
    var lines = raw.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) { toast('Paste CSV rows first', 'err'); return; }
    var updates = {}, rows = [], errors = []; var at = now();
    lines.forEach(function (line, i) {
      var cols = line.split(',').map(function (c) { return c.trim().replace(/^"|"$/g, ''); });
      if (cols.length < 2) { errors.push('Line ' + (i + 1) + ': needs 2 columns'); return; }
      var uid = API.uidOf(cols[0]); if (!uid || !(A.data.users || {})[uid]) { errors.push('Line ' + (i + 1) + ': unknown user ' + cols[0]); return; }
      if (kind === 'tags') {
        var t = cols[1]; var on = true;
        if (t.charAt(0) === '-') { on = false; t = t.slice(1); }
        if (!/^[A-Za-z0-9 _-]{1,24}$/.test(t)) { errors.push('Line ' + (i + 1) + ': invalid tag "' + t + '"'); return; }
        updates['users/' + uid + '/tags/' + t] = on;
        rows.push({ uid: uid, before: (A.data.users[uid].tags || {})[t] === true ? 'has #' + t : 'no #' + t, after: on ? 'has #' + t : 'no #' + t });
      } else {
        var add = Math.floor(Number(cols[1])); if (!isFinite(add) || add <= 0) { errors.push('Line ' + (i + 1) + ': invalid score "' + cols[1] + '"'); return; }
        var sv = API.saveOf(uid); if (!sv) { errors.push('Line ' + (i + 1) + ': no save for ' + cols[0]); return; }
        var sc = Number(sv.score) || 0, lf = Number(sv.lifetimeScore) || 0;
        updates['saves/' + uid + '/score'] = sc + add;
        updates['saves/' + uid + '/lifetimeScore'] = Math.max(lf, sc + add);
        updates['saves/' + uid + '/updatedAt'] = Math.max(at, (Number(sv.updatedAt) || 0) + 1000);
        rows.push({ uid: uid, before: f(sc), after: f(sc + add) + ' (+' + f(add) + ')' });
      }
    });
    if (!Object.keys(updates).length) { toast('CSV preview: no valid rows', 'err'); if ($('w2CsvPreview')) $('w2CsvPreview').innerHTML = '<p class="msg">' + esc(errors.join(' · ')) + '</p>'; return; }
    var html = '<div class="w2DryMeta"><span class="pill">📥 ' + rows.length + ' rows</span> <span class="pill">✏️ ' + Object.keys(updates).length + ' paths</span>' + (errors.length ? ' <span class="pill bad">' + errors.length + ' skipped</span>' : '') + '</div>' +
      '<table class="tbl"><thead><tr><th>User</th><th>Before</th><th>→ After</th></tr></thead><tbody>' +
      rows.slice(0, 50).map(function (r) { return '<tr><td>' + esc(uidLabel(r.uid)) + '</td><td>' + esc(r.before) + '</td><td><b>' + esc(r.after) + '</b></td></tr>'; }).join('') + '</tbody></table>' +
      (errors.length ? '<p class="msg">' + esc(errors.slice(0, 6).join(' · ')) + '</p>' : '');
    W4.csvPlan = { updates: updates, rows: rows, kind: kind, html: html };
    if ($('w2CsvPreview')) $('w2CsvPreview').innerHTML = html;
    if ($('w2CsvApply')) $('w2CsvApply').disabled = false;
  }
  async function applyCsv() {
    if (!W4.csvPlan) { toast('Preview the CSV first', 'warn'); return; }
    var p = W4.csvPlan;
    var ok = await w2Confirm('Apply ' + p.rows.length + ' CSV rows (' + p.kind + ') to ' + Object.keys(p.updates).length + ' RTDB paths?', { title: '📥 Apply CSV import', okLabel: 'Apply CSV' });
    if (!ok) return;
    if (await write('w2.csv.apply', p.updates, { rows: p.rows.length }, { kind: p.kind, applied: p.rows.length }, 'CSV bulk import (' + p.kind + ')')) {
      W4.csvPlan = null; toast('CSV applied ✓ ' + p.rows.length + ' rows', 'ok'); API.forceRender();
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
     ACCOUNTS 2.0  (#19–#52)
     ══════════════════════════════════════════════════════════════════════ */
  function accRowData(u) {
    var uid = u.uid; var sv = API.saveOf(uid) || {}; var md = modOf(uid) || {};
    return { uid: uid, u: u, sv: sv, md: md, tags: tagsOf(u), online: isOnline(uid),
      stall: (now() - (sv.lastActiveAt || 0)) / 60000 };
  }
  function accFiltered() {
    var s = (W4.acc.search || '').toLowerCase().trim();
    var svs = A.data.saves || {};
    var fl = W4.acc.filter || 'all';
    var hideArch = pget('hide_archived', '0') === '1';
    return usersList().filter(function (u) {
      var uid = u.uid; var sv = svs[uid]; var md = modOf(uid) || {};
      if (hideArch && fl !== 'archived' && u.archived === true) return false;
      if (s) {
        var hay = ((u.email || '') + ' ' + (u.displayName || '') + ' ' + uid + ' ' + tagsOf(u).join(' ')).toLowerCase();
        if (hay.indexOf(s) < 0) return false;
      }
      if (fl === 'online') return isOnline(uid);
      if (fl === 'pending') return u.status === 'pending';
      if (fl === 'approved') return u.status === 'approved';
      if (fl === 'rejected') return u.status === 'rejected';
      if (fl === 'banned') return md.banned === true;
      if (fl === 'timedout') return !!(md.timeoutUntil && md.timeoutUntil > now());
      if (fl === 'flagged') return (md.flagSeverity && md.flagSeverity !== 'none') || !!(sv && sv.meta && sv.meta.flags) || (Array.isArray(md.flags) ? md.flags.length > 0 : !!md.flags);
      if (fl === 'nosave') return !sv;
      if (fl === 'archived') return u.archived === true;
      return true;
    });
  }
  function accSortValue(d, key) {
    if (key === 'email') return String(d.u.email || '');
    if (key === 'name') return String(d.u.displayName || '');
    if (key === 'uid') return d.uid;
    if (key === 'status') return String(d.u.status || '');
    if (key === 'role') return API.roleOf(d.uid);
    if (key === 'lang') return API.userLangOf(d.uid);
    if (key === 'streak') return Number(d.sv.dailyStreak) || 0;
    if (key === 'score') return Number(d.sv.score) || 0;
    if (key === 'lifetime') return Number(d.sv.lifetimeScore) || 0;
    if (key === 'stardust') return Number(d.sv.stardust) || 0;
    if (key === 'clicks') return Number(d.sv.totalManualClicks) || 0;
    if (key === 'tags') return d.tags.join(',');
    if (key === 'badge') return String(d.u.badge || '');
    if (key === 'archived') return d.u.archived === true ? 1 : 0;
    if (key === 'ip') return String(d.u.ip || (d.sv && d.sv.ip) || '');
    if (key === 'active') return Number(d.sv.lastActiveAt) || 0;
    return '';
  }
  function accCell(d, key) {
    var u = d.u, sv = d.sv, md = d.md;
    switch (key) {
      case 'email': return '<td class="w2StickyCol"><b>' + esc(u.email || '') + '</b><div class="muted" style="font-size:11px">' + esc(u.displayName || '') + (u.archived === true ? ' · 🗃️ archived' : '') + '</div></td>';
      case 'name': return '<td>' + esc(u.displayName || '') + (u.badge ? ' <span class="pill w2BadgePill">' + esc(u.badge) + '</span>' : '') + '</td>';
      case 'uid': return '<td><code class="w2UidTxt">' + esc(d.uid) + '</code></td>';
      case 'status': return '<td><span class="pill ' + (u.status === 'approved' ? 'ok' : (u.status === 'pending' ? 'warn' : 'bad')) + '">' + esc(u.status || '?') + '</span>' + (md.banned === true ? ' <span class="pill bad">banned</span>' : '') + (md.timeoutUntil && md.timeoutUntil > now() ? ' <span class="pill warn">timeout</span>' : '') + (u.archived === true ? ' <span class="pill">🗃️</span>' : '') + '</td>';
      case 'role': return '<td>' + esc(API.roleOf(d.uid)) + '</td>';
      case 'lang': return '<td>' + esc(API.userLangOf(d.uid)) + '</td>';
      case 'streak': return '<td class="num">' + (Number(sv.dailyStreak) || 0) + (Number(md.strikes) ? ' <span class="pill bad">' + md.strikes + ' strike' + (md.strikes > 1 ? 's' : '') + '</span>' : '') + '</td>';
      case 'score': return '<td class="num">' + f(sv.score || 0) + '</td>';
      case 'lifetime': return '<td class="num">' + f(sv.lifetimeScore || 0) + '</td>';
      case 'stardust': return '<td class="num">' + f(sv.stardust || 0) + '</td>';
      case 'clicks': return '<td class="num">' + f(sv.totalManualClicks || 0) + '</td>';
      case 'tags': return '<td>' + (d.tags.length ? d.tags.map(function (t) { return '<span class="pill w2TagPill">' + esc(t) + '</span>'; }).join(' ') : '<span class="muted">—</span>') + '</td>';
      case 'badge': return '<td>' + (u.badge ? esc(u.badge) : '<span class="muted">—</span>') + '</td>';
      case 'archived': return '<td>' + (u.archived === true ? '🗃️ yes' : '—') + '</td>';
      case 'ip': return '<td><code>' + esc(u.ip || (sv && sv.ip) || '—') + '</code></td>';
      case 'active': return '<td>' + (sv && sv.lastActiveAt ? (d.online ? '<span class="pill ok">online</span> ' : '') + ago(sv.lastActiveAt) : '<span class="muted">no save</span>') + '</td>';
      default: return '<td></td>';
    }
  }
  function accFilterChips() {
    return [['all', 'All'], ['online', 'Online <5m'], ['flagged', 'Flagged'], ['banned', 'Banned'], ['timedout', 'Timed Out'], ['pending', 'Pending'], ['nosave', 'No save yet'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['archived', 'Archived']]
      .map(function (c) { return '<button type="button" class="btn small w2ChipBtn' + (W4.acc.filter === c[0] ? ' active' : '') + '" data-w2="acc-filter" data-filter="' + c[0] + '">' + c[1] + '</button>'; }).join(' ');
  }
  function accSelCount() { return Object.keys(W4.acc.selected).filter(function (k) { return W4.acc.selected[k]; }).length; }
  function renderW2Accounts() {
    var dims = ['all', 'online', 'approved', 'pending', 'rejected', 'nosave'];
    var all = usersList();
    var rows = accFiltered();
    var key = W4.acc.sortKey || 'email', dir = W4.acc.sortDir || 1;
    rows.sort(function (a, b) {
      var x = accSortValue(accRowData(a), key), y = accSortValue(accRowData(b), key);
      if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y)) * dir;
      return (x - y) * dir;
    });
    var ps = W4.acc.pageSize || 10; if ([10, 25, 50, 100].indexOf(ps) < 0) ps = 10;
    var pages = Math.max(1, Math.ceil(rows.length / ps)); var page = Math.min(pages, Math.max(1, W4.acc.page || 1)); W4.acc.page = page;
    var slice = rows.slice((page - 1) * ps, page * ps);
    var cols = savedCols(); var vis = COLS.filter(function (c) { return cols[c[0]]; });
    var selN = accSelCount();
    var rawLastUid = pget('rawlast', '');
    if (rawLastUid && !(A.data.users || {})[rawLastUid]) rawLastUid = '';
    var colChooser = COLS.map(function (c) {
      return '<label class="chk w2ColItem"><input type="checkbox" data-w2-col="' + c[0] + '" data-w2="col-toggle"' + (cols[c[0]] ? ' checked' : '') + '> ' + esc(c[1]) + '</label>';
    }).join('');
    var thead = vis.map(function (c, i) {
      var arrow = key === c[0] ? (dir > 0 ? ' ▲' : ' ▼') : '';
      return '<th class="w2Th' + (i === 0 ? ' w2StickyCol' : '') + '" data-w2="acc-sort" data-key="' + c[0] + '">' + esc(c[1]) + arrow + '</th>';
    }).join('') + '<th>Actions</th>';
    var tbody = slice.length ? slice.map(function (u) {
      var d = accRowData(u);
      var checked = W4.acc.selected[d.uid] ? ' checked' : '';
      return '<tr class="w2AccRow' + (W4.acc.drawer === d.uid ? ' w2RowOpen' : '') + '">' +
        '<td class="w2SelCell"><input type="checkbox" class="w2RowSel" data-w2-sel="' + esc(d.uid) + '"' + checked + ' aria-label="Select ' + esc(d.uid) + '"> ' + d.uid + '</td>' +
        (vis.some(function (c) { return c[0] === 'email'; }) ? '' : '') + vis.map(function (c) { return accCell(d, c[0]); }).join('') +
        '<td class="w2ActCell"><button type="button" class="btn small" data-w2="acc-open" data-uid="' + esc(d.uid) + '">' + (W4.acc.drawer === d.uid ? '✕ Close' : '🧾 Open') + '</button> <button type="button" class="btn tiny w2CopyBtn" data-w2="copy" data-val="' + esc(d.uid) + '">Copy UID</button></td></tr>';
    }).join('') : '<tr><td colspan="' + (vis.length + 2) + '"><div class="w2Empty"><span class="w2EmptyIco">🗂️</span><b>No accounts match these filters.</b><span class="muted">Try "All" or clear the search.</span></div></td></tr>';
    return '<h2 class="secTitle">📋 Accounts 2.0</h2>' +
      '<div class="w2AccBar card"><div class="inline" style="justify-content:space-between">' +
      '<div class="inline"><input type="search" id="w2AccSearch" class="w2Search" placeholder="🔍 Search name / email / UID / tag…" value="' + esc(W4.acc.search) + '" aria-label="Search accounts">' +
      '<select id="w2AccPageSize" class="w2Select" aria-label="Rows per page">' + [10, 25, 50, 100].map(function (n) { return '<option value="' + n + '"' + (ps === n ? ' selected' : '') + '>' + n + ' / page</option>'; }).join('') + '</select>' +
      '<button type="button" class="btn small" data-w2="cols-toggle" id="w2ColBtn">🧱 Columns</button>' +
      '<button type="button" class="btn small" data-w2="acc-reset-prefs">↺ Reset table prefs</button>' +
      '<label class="chk"><input type="checkbox" id="w2HideArchived" data-w2="hide-archived"' + (pget('hide_archived', '0') === '1' ? ' checked' : '') + '> Hide archived</label></div>' +
      '<span class="muted" style="font-size:12px">Sort: <b>' + esc(key) + (dir > 0 ? ' ↑' : ' ↓') + '</b> · saved in this browser</span></div>' +
      '<div id="w2AccColWrap" class="w2ColPanel' + (W4.acc.colsOpen ? '' : ' hidden') + '"><b>Show columns</b><div class="w2ColGrid">' + colChooser + '</div></div>' +
      '<div class="w2ChipRow" id="w2AccFilter">' + accFilterChips() + '</div></div>' +
      '<details id="w2RawMemCard" class="card w2RawMem"' + (pget('rawmemopen', '0') === '1' ? ' open' : '') + '><summary>🧠 Raw Editor memory — last user opened in the Raw Value Editor: <b>' + esc(rawLastUid ? uidLabel(rawLastUid) : 'none yet') + '</b></summary>' +
      '<div class="rowGap" style="margin-top:6px"><span class="muted" style="font-size:12px">Remembers the last Raw Editor target in this browser so you can resume in one click.</span><button type="button" class="btn small btn-primary" data-w2="raw-mem-open"' + (rawLastUid ? '' : ' disabled') + '>✏️ Open Raw Editor for ' + esc(rawLastUid ? uidLabel(rawLastUid) : '—') + '</button></div></details>' +
      '<div class="w2SelBar card"><span id="w2AccSelInfo" class="pill">☑️ ' + selN + ' selected</span> <span id="w2AccCount" class="pill">👥 ' + all.length + ' accounts · ' + rows.length + ' shown</span>' +
      ' <button type="button" class="btn small" data-w2="sel-clear">Clear selection</button>' +
      ' <button type="button" class="btn small" data-w2="export-selected-csv">📤 Export selected CSV</button>' +
      ' <button type="button" class="btn small" data-w2="export-selected-saves">💾 Export selected saves (JSON)</button>' +
      ' <label class="chk" style="margin-left:8px"><input type="checkbox" id="w2SelAll" data-w2="sel-all"> Select all filtered (' + rows.length + ')</label></div>' +
      '<div class="w2TableWrap" id="w2AccTableWrap"><table class="tbl w2AccTable" id="w2AccTable"><thead><tr>' +
      '<th class="w2Th">☑</th>' + thead + '</tr></thead><tbody>' + tbody + '</tbody></table></div>' +
      '<div class="w2Pager"><button type="button" class="btn small" id="w2AccPrev" data-w2="acc-prev"' + (page <= 1 ? ' disabled' : '') + '>← Prev</button>' +
      '<span id="w2AccPageInfo">Page ' + page + ' / ' + pages + ' · ' + rows.length + ' rows</span>' +
      '<button type="button" class="btn small" id="w2AccNext" data-w2="acc-next"' + (page >= pages ? ' disabled' : '') + '>Next →</button></div>' +
      '<div id="w2AccDrawer">' + (W4.acc.drawer ? renderAccDrawer(W4.acc.drawer) : '') + '</div>';
  }

  /* row detail drawer: strikes, archive, badge, name override, messages, overrides, restrictions, trust/severity, profile card */
  function renderAccDrawer(uid) {
    var u = (A.data.users || {})[uid]; if (!u) return '';
    var sv = API.saveOf(uid) || {};
    var md = modOf(uid) || {};
    var ov = md.overrides || {};
    var restr = Object.assign({ disableAutoSave: false, lockShop: false, lockThemes: false, lockExport: false, spectator: false }, md.restrictions || {});
    function ovv(x) { return (x === undefined || x === null || Number(x) < 0) ? '' : String(x); }
    var strikes = Number(md.strikes) || 0;
    var strikeLog = String(md.strikeLog || '').split('\n').filter(Boolean);
    var badgePresets = ['Champion', 'OG', 'Bug Hunter', 'Class Helper', 'MVP', 'Founder'];
    return '<div class="card w2Drawer" id="w2DrawerCard">' +
      '<div class="inline" style="justify-content:space-between"><h3 class="subTitle" style="margin:0">🧾 ' + esc(u.displayName || uid) + ' <span class="muted" style="font-weight:400">· ' + esc(u.email || '') + ' · <code>' + esc(uid) + '</code></span></h3>' +
      '<span><button type="button" class="btn small" data-w2="profile-card" data-uid="' + esc(uid) + '">🪪 Profile card (print)</button> <button type="button" class="btn small" id="w2DrawerClose" data-w2="acc-close">✕ Close</button></span></div>' +
      '<div class="w2DrawerGrid"><div class="w2DrawerCol">' +
      '<h4 class="subSub">📊 Snapshot</h4>' +
      '<div class="w2MetricGrid"><span>Score <b>' + f(sv.score || 0) + '</b></span><span>Lifetime <b>' + f(sv.lifetimeScore || 0) + '</b></span><span>Stardust <b>' + f(sv.stardust || 0) + '</b></span><span>Streak <b>' + (Number(sv.dailyStreak) || 0) + '</b></span><span>Clicks <b>' + f(sv.totalManualClicks || 0) + '</b></span><span>Status <b>' + esc(u.status || '?') + '</b></span><span>Role <b>' + esc(API.roleOf(uid)) + '</b></span><span>Lang <b>' + esc(API.userLangOf(uid)) + '</b></span></div>' +
      '<h4 class="subSub">⚠️ Strikes &amp; escalation ' + (strikes ? '<span class="pill bad">' + strikes + ' / 3</span>' : '<span class="pill ok">0</span>') + '</h4>' +
      '<div class="w2StrikeRow">' + [1, 2, 3].map(function (n) { return '<span class="w2Strike w2Strike' + (n <= strikes ? ' on' : '') + '">' + (n <= strikes ? '⚡' : '○') + ' Strike ' + n + '</span>'; }).join('') + '</div>' +
      '<div class="field"><label>Strike reason / note</label><input type="text" id="w2StrikeReason" maxlength="200" value="' + esc(md.strikeReason || '') + '" placeholder="e.g. macro clicking detected"></div>' +
      '<div class="rowGap"><button type="button" class="btn small btn-danger" id="w2StrikeAdd" data-w2="strike-add">+1 Strike</button>' +
      '<button type="button" class="btn small" id="w2StrikeSub" data-w2="strike-sub">−1 Strike</button>' +
      '<button type="button" class="btn small" id="w2StrikeClear" data-w2="strike-clear">Clear strikes</button></div>' +
      '<div class="rowGap" style="margin-top:6px"><span class="muted" style="font-size:12px">Escalation helper:</span>' +
      '<button type="button" class="btn small" id="w2EscNotice" data-w2="esc-notice">1 · 📢 Notice</button>' +
      '<button type="button" class="btn small" id="w2EscTimeout" data-w2="esc-timeout">2 · ⏳ Timeout 1h</button>' +
      '<button type="button" class="btn small btn-danger" id="w2EscBan" data-w2="esc-ban">3 · 🚫 Ban</button></div>' +
      '<div class="w2StrikeLog">' + (strikeLog.length ? strikeLog.slice(-8).map(function (l) { return '<div>• ' + esc(l) + '</div>'; }).join('') : '<span class="muted">No strike history.</span>') + '</div>' +
      '<h4 class="subSub">🗃️ Archive &amp; name</h4>' +
      '<div class="rowGap"><button type="button" class="btn small ' + (u.archived === true ? 'btn-ok' : '') + '" id="w2ArchiveToggle" data-w2="archive-toggle">' + (u.archived === true ? '♻️ Unarchive account' : '🗃️ Soft-archive account') + '</button>' +
      '<label class="chk"><input type="checkbox" id="w2NameFlag" data-w2="nameflag-toggle"' + (u.nameFlagged === true ? ' checked' : '') + '> Name flagged (profanity filter)</label></div>' +
      '<div class="field"><label>Custom badge / title (max 24)</label><div class="inline"><input type="text" id="w2BadgeInput" maxlength="24" value="' + esc(u.badge || '') + '" placeholder="Champion"><button type="button" class="btn small btn-primary" id="w2BadgeApply" data-w2="badge-set">Set badge</button><button type="button" class="btn small" data-w2="badge-clear">Clear</button></div>' +
      '<div class="w2PresetRow">' + badgePresets.map(function (b) { return '<button type="button" class="btn tiny" data-w2="badge-preset" data-badge="' + esc(b) + '">' + esc(b) + '</button>'; }).join('') + '</div></div>' +
      '<div class="field"><label>Display-name override (1–30 chars)</label><div class="inline"><input type="text" id="w2NameInput" maxlength="30" value="' + esc(u.displayName || '') + '"><button type="button" class="btn small btn-primary" id="w2NameApply" data-w2="name-set">Rename</button></div></div>' +
      '</div><div class="w2DrawerCol">' +
      '<h4 class="subSub">💬 Per-user custom messages</h4>' +
      '<div class="field"><label>Ban reason (shown in status message, max 200)</label><input type="text" id="w2BanReason" maxlength="200" value="' + esc(md.banReason || '') + '"></div>' +
      '<div class="field"><label>Custom ban message (max 300)</label><div class="inline"><input type="text" id="w2BanMsg" maxlength="300" value="' + esc(md.banMessage || '') + '"><button type="button" class="btn small btn-primary" id="w2BanApply" data-w2="banmsg-set">Save</button></div></div>' +
      '<div class="field"><label>Spectator / read-only reason (max 200)</label><div class="inline"><input type="text" id="w2SpecMsg" maxlength="200" value="' + esc(md.spectatorReason || '') + '"><button type="button" class="btn small btn-primary" id="w2SpecApply" data-w2="specmsg-set">Save</button></div></div>' +
      '<div class="field"><label>Welcome message shown on next login (max 300)</label><div class="inline"><input type="text" id="w2WelcomeMsg" maxlength="300" value="' + esc(md.welcomeMessage || '') + '"><button type="button" class="btn small btn-primary" id="w2WelcomeApply" data-w2="welcome-set">Save</button></div></div>' +
      '<h4 class="subSub">⚙️ Per-user overrides <span class="muted" style="font-weight:400;font-size:11.5px">(empty / −1 = use global default)</span></h4>' +
      '<div class="w2OvGrid">' +
      '<div class="field"><label>offlineMult (−1…100)</label><input type="number" id="w2OvOfflineMult" step="0.1" min="-1" max="100" value="' + esc(ovv(ov.offlineMult)) + '" placeholder="global"></div>' +
      '<div class="field"><label>offlineMaxSec (−1…2592000)</label><input type="number" id="w2OvOfflineMaxSec" step="1" min="-1" max="2592000" value="' + esc(ovv(ov.offlineMaxSec)) + '" placeholder="global"></div>' +
      '<div class="field"><label>saveIntervalSec (−1…3600)</label><input type="number" id="w2OvSaveInterval" step="1" min="-1" max="3600" value="' + esc(ovv(ov.saveIntervalSec)) + '" placeholder="global"></div>' +
      '<div class="field"><label>maxClicksPerSec (−1…1000)</label><input type="number" id="w2OvMaxCps" step="1" min="-1" max="1000" value="' + esc(ovv(ov.maxClicksPerSec)) + '" placeholder="off"></div></div>' +
      '<div class="rowGap"><button type="button" class="btn small btn-primary" id="w2OvApply" data-w2="ov-set">Save overrides</button><button type="button" class="btn small" id="w2OvReset" data-w2="ov-reset">Reset to global defaults</button></div>' +
      '<h4 class="subSub">🚧 Restrictions</h4><div class="w2RestrictGrid">' +
      [['spectator', '👀 Spectator (read-only)'], ['lockShop', '🛒 Lock shop'], ['lockThemes', '🎨 Lock themes'], ['lockExport', '📤 Lock export'], ['disableAutoSave', '💾 Disable auto-save']].map(function (r) {
        return '<label class="chk"><input type="checkbox" data-w2-restrict="' + r[0] + '" data-w2="restrict-toggle" data-uid="' + esc(uid) + '"' + (restr[r[0]] === true ? ' checked' : '') + '> ' + r[1] + '</label>';
      }).join('') + '</div>' +
      '<h4 class="subSub">🔎 Trust &amp; flag severity</h4>' +
      '<div class="inline"><div class="field"><label>trustScore (0–100)</label><input type="number" id="w2TrustInput" min="0" max="100" step="1" value="' + (md.trustScore === undefined ? '' : Number(md.trustScore)) + '" placeholder="—"></div>' +
      '<div class="field"><label>flagSeverity</label><select id="w2SeveritySel">' + ['none', 'low', 'medium', 'high', 'critical'].map(function (x) { return '<option value="' + x + '"' + ((md.flagSeverity || 'none') === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
      '<button type="button" class="btn small btn-primary" id="w2TrustApply" data-w2="trust-set">Save trust</button></div>' +
      '</div></div></div>';
  }

  /* change a user's moderation node — always writes the full valid node */
  async function writeModeration(uid, patch, action, note) {
    var before = Object.assign({}, modOf(uid) || {});
    var um = baseModeration(uid);
    Object.assign(um, patch); um.updatedAt = now(); um.updatedBy = A.user.uid;
    var u = {}; u['userModeration/' + uid] = um;
    return await write(action, u, before, { strikes: um.strikes || 0, banned: um.banned === true, timeoutUntil: um.timeoutUntil || 0 }, note || '', uid);
  }
  function strikeLine(text) { var d = new Date(); function p(n) { return String(n).padStart(2, '0'); } return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ' · ' + text; }
  function appendStrikeLog(cur, line) { var s = (cur || '') + (cur ? '\n' : '') + line; return s.length > 1000 ? s.slice(s.length - 1000) : s; }
  async function actStrike(kind, uid) {
    var md = modOf(uid) || {}; var cur = Number(md.strikes) || 0;
    var reason = $('w2StrikeReason') ? $('w2StrikeReason').value.trim() : '';
    if (kind === 'add') {
      var next = Math.min(10, cur + 1); var log = appendStrikeLog(md.strikeLog, strikeLine('+' + next + (reason ? ' · ' + reason : '')));
      if (await writeModeration(uid, { strikes: next, strikeReason: reason, strikeLog: log }, 'w2.strike.add', 'Strike ' + next)) API.forceRender();
    } else if (kind === 'sub') {
      var n2 = Math.max(0, cur - 1); var log2 = appendStrikeLog(md.strikeLog, strikeLine('−→' + n2 + (reason ? ' · ' + reason : '')));
      if (await writeModeration(uid, { strikes: n2, strikeLog: log2 }, 'w2.strike.sub', 'Strike removed')) API.forceRender();
    } else if (kind === 'clear') {
      if (await writeModeration(uid, { strikes: 0, strikeReason: '', strikeLog: '' }, 'w2.strike.clear', 'Strikes cleared')) API.forceRender();
    } else if (kind === 'notice') {
      var mk = S.pushKey('inbox/' + uid); var up1 = {};
      up1['inbox/' + uid + '/' + mk] = { id: mk, from: 'admin', title: 'Strike notice', message: (reason || 'Please follow the fair-play rules.') + ' — this is an official notice (strike ' + Math.max(1, cur) + ').', at: now(), read: false, kind: 'warning', deleted: false };
      var log3 = appendStrikeLog(md.strikeLog, strikeLine('📢 notice' + (reason ? ' · ' + reason : '')));
      var um1 = baseModeration(uid); um1.strikeLog = log3; if (um1.strikes === undefined) um1.strikes = cur; up1['userModeration/' + uid] = um1;
      if (await write('w2.strike.notice', up1, { strikes: cur }, { notice: true }, reason || 'Strike notice', uid)) API.forceRender();
    } else if (kind === 'timeout') {
      var until = now() + 3600 * 1000; var ik = S.pushKey('inbox/' + uid); var up2 = {};
      up2['inbox/' + uid + '/' + ik] = { id: ik, from: 'admin', title: 'Temporary timeout (1 hour)', message: (reason || 'Time-out issued by the admin.') + ' — clicking is paused for 1 hour.', at: now(), read: false, kind: 'warning', deleted: false };
      var um2 = baseModeration(uid); um2.timeoutUntil = until; um2.timeoutAt = now(); um2.timeoutBy = A.user.uid; um2.timeoutReason = (reason || 'Strike timeout').slice(0, 200);
      um2.strikeLog = appendStrikeLog(md.strikeLog, strikeLine('⏳ timeout 1h' + (reason ? ' · ' + reason : '')));
      up2['userModeration/' + uid] = um2;
      if (await write('w2.strike.timeout', up2, { strikes: cur }, { timeoutUntil: until }, reason || 'Timeout 1h', uid)) API.forceRender();
    } else if (kind === 'ban') {
      var okb = await w2Confirm('Ban ' + uidLabel(uid) + '? The account stays in the database (soft state) and can be unbanned.', { title: '🚫 Strike 3 · Ban', danger: true, okLabel: 'Ban player' });
      if (!okb) return;
      var bk = S.pushKey('inbox/' + uid); var up3 = {};
      up3['inbox/' + uid + '/' + bk] = { id: bk, from: 'admin', title: 'Account banned', message: (reason || 'Repeated rule violations.') + ' — contact the admin if you think this is a mistake.', at: now(), read: false, kind: 'warning', deleted: false };
      var um3 = baseModeration(uid); um3.banned = true; um3.bannedAt = now(); um3.bannedBy = A.user.uid; um3.banReason = (reason || md.banReason || 'Strike 3 escalation').slice(0, 200); um3.banMessage = (($('w2BanMsg') ? $('w2BanMsg').value : '') || md.banMessage || '').slice(0, 300);
      um3.strikeLog = appendStrikeLog(md.strikeLog, strikeLine('🚫 banned' + (reason ? ' · ' + reason : '')));
      up3['userModeration/' + uid] = um3;
      if (await write('w2.strike.ban', up3, { banned: false }, { banned: true }, reason || 'Ban', uid)) API.forceRender();
    }
  }
  async function actBadge(uid, value) {
    var v = String(value || '').trim().slice(0, 24);
    if (/[<>]/.test(v)) { toast('Badge cannot contain < or >', 'err'); return; }
    var u = {}; u['users/' + uid + '/badge'] = v; u['users/' + uid + '/updatedAt'] = now();
    var lb = (A.data.leaderboard || {})[uid];
    if (lb) u['leaderboard/' + uid + '/badge'] = v;
    if (await write('w2.user.badge', u, { badge: ((A.data.users || {})[uid] || {}).badge || '' }, { badge: v }, 'Custom badge', uid)) API.forceRender();
  }
  async function actName(uid, value) {
    var v = String(value || '').trim().slice(0, 30);
    if (!v) { toast('Display name is required', 'err'); return; }
    if (/[<>]/.test(v)) { toast('Name cannot contain < or >', 'err'); return; }
    var before = ((A.data.users || {})[uid] || {}).displayName || '';
    var u = {}; u['users/' + uid + '/displayName'] = v; u['users/' + uid + '/updatedAt'] = now();
    var lb = (A.data.leaderboard || {})[uid];
    if (lb) u['leaderboard/' + uid + '/name'] = v;
    if (await write('w2.user.rename', u, { displayName: before }, { displayName: v }, 'Display-name override', uid)) API.forceRender();
  }
  async function actOverrides(uid, reset) {
    var keys = ['offlineMult', 'offlineMaxSec', 'saveIntervalSec', 'maxClicksPerSec'];
    var ov = { offlineMult: -1, offlineMaxSec: -1, saveIntervalSec: -1, maxClicksPerSec: -1 };
    if (!reset) {
      var ids = ['w2OvOfflineMult', 'w2OvOfflineMaxSec', 'w2OvSaveInterval', 'w2OvMaxCps'];
      var lim = [[-1, 100, false], [-1, 2592000, true], [-1, 3600, true], [-1, 1000, true]];
      keys.forEach(function (k, i) {
        var raw = $(ids[i]) ? $(ids[i]).value.trim() : '';
        var v = raw === '' ? -1 : Math.min(lim[i][1], Math.max(lim[i][0], Number(raw)));
        if (!isFinite(v)) v = -1; if (lim[i][2]) v = Math.trunc(v);
        ov[k] = v;
      });
    }
    var um = baseModeration(uid); um.overrides = ov;
    var u = {}; u['userModeration/' + uid] = um;
    if (await write('w2.user.overrides', u, { overrides: (modOf(uid) || {}).overrides || null }, ov, reset ? 'Overrides reset' : 'Per-user overrides set', uid)) API.forceRender();
  }
  /* #51 printable player profile card */
  function playerProfileCard(uid) {
    var u = (A.data.users || {})[uid] || {}; var sv = API.saveOf(uid) || {}; var md = modOf(uid) || {};
    var html = '<!doctype html><html><head><meta charset="utf-8"><title>Player card — ' + esc(u.displayName || uid) + '</title>' +
      '<style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%;margin-top:12px}td,th{border:1px solid #bbb;padding:6px 10px;text-align:left;font-size:13px}th{background:#eee}.pill{border:1px solid #888;border-radius:10px;padding:1px 8px;font-size:12px}</style></head><body>' +
      '<h1>🛡️ Player Profile Card — ' + esc(u.displayName || uid) + '</h1><p><b>UID</b> <code>' + esc(uid) + '</code> · <b>Email</b> ' + esc(u.email || '') + ' · <b>Status</b> ' + esc(u.status || '') + ' · <b>Role</b> ' + esc(API.roleOf(uid)) + '</p>' +
      '<p><b>Badge</b> ' + esc(u.badge || '—') + ' · <b>Tags</b> ' + esc(tagsOf(u).join(', ') || '—') + ' · <b>Archived</b> ' + (u.archived === true ? 'yes' : 'no') + ' · <b>Lang</b> ' + esc(API.userLangOf(uid)) + '</p>' +
      '<table><tr><th>Score</th><td>' + f(sv.score || 0) + '</td><th>Lifetime</th><td>' + f(sv.lifetimeScore || 0) + '</td></tr>' +
      '<tr><th>Stardust</th><td>' + f(sv.stardust || 0) + '</td><th>Streak</th><td>' + (Number(sv.dailyStreak) || 0) + '</td></tr>' +
      '<tr><th>Manual clicks</th><td>' + f(sv.totalManualClicks || 0) + '</td><th>Peak manual CPS</th><td>' + f(sv.peakManualCPS || 0) + '</td></tr>' +
      '<tr><th>Strikes</th><td>' + (Number(md.strikes) || 0) + '</td><th>Trust score</th><td>' + (md.trustScore === undefined ? '—' : md.trustScore) + '</td></tr>' +
      '<tr><th>Banned</th><td>' + (md.banned === true ? 'YES' : 'no') + '</td><th>Flag severity</th><td>' + esc(md.flagSeverity || 'none') + '</td></tr>' +
      '<tr><th>Last active</th><td>' + (sv.lastActiveAt ? dt(sv.lastActiveAt) : '—') + '</td><th>Registered</th><td>' + (u.createdAt ? dt(u.createdAt) : '—') + '</td></tr></table>' +
      '<p style="font-size:11px;color:#555;margin-top:14px">Generated ' + dt(now()) + ' by admin ' + esc((A.user && A.user.email) || '') + ' · Clicker_Game Head-Admin</p>' +
      '<script>window.onload=function(){try{window.print();}catch(e){}}<\/script></body></html>';
    try { var w = window.open('', '_blank', 'width=760,height=760'); if (w && w.document) { w.document.write(html); w.document.close(); return; } } catch (e) { }
    API.openAdminModal('🪪 Player profile card', '<iframe class="w2PrintFrame" srcdoc="' + esc(html) + '"></iframe><div class="rowBtns"><button class="btn" onclick="window.print()">🖨️ Print</button></div>', 'info');
  }

  /* ══════════════════════════════════════════════════════════════════════
     ITEMS · LOGS 2.0  (#53–#82)
     ══════════════════════════════════════════════════════════════════════ */
  function giftList(uid) {
    var sv = API.saveOf(uid) || {}; var g = (sv.giftTree && sv.giftTree.gifts) || {};
    return Object.keys(g).map(function (k) { var x = Object.assign({}, g[k]); x._id = k; return x; }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  }
  function snapList(uid) {
    var all = (A.data.saveSnapshots || {})[uid] || {};
    return Object.keys(all).map(function (k) { var s = Object.assign({}, all[k]); s._id = k; return s; }).filter(function (s) { return s.deleted !== true; }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  }
  function ciFiltered() {
    var list = customList().filter(function (c) { return c.deleted !== true; });
    if (W4.ci.category) list = list.filter(function (c) { return (c.category || '') === W4.ci.category; });
    if (W4.ci.rarity) list = list.filter(function (c) { return (c.rarity || '') === W4.ci.rarity; });
    var sort = W4.ci.sort || 'sortOrder';
    list.sort(function (a, b) {
      if (sort === 'name') return String(a.name || '').localeCompare(String(b.name || ''));
      if (sort === 'units') return ciSales(b.id).units - ciSales(a.id).units;
      if (sort === 'mode') return String(a.mode || '').localeCompare(String(b.mode || ''));
      return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    });
    return list;
  }
  var _salesCache = null, _salesCacheAt = 0;
  function ciSales(itemId) {
    if (!_salesCache || now() - _salesCacheAt > 3000) {
      _salesCache = {}; _salesCacheAt = now();
      var saves = A.data.saves || {};
      Object.keys(saves).forEach(function (uid) {
        var co = (saves[uid] && saves[uid].customOwned) || {};
        Object.keys(co).forEach(function (id) { var n = Number(co[id]) || 0; if (n > 0) { var r = _salesCache[id] || (_salesCache[id] = { units: 0, owners: {}, assigned: 0 }); r.units += n; r.owners[uid] = n; } });
      });
      var uci = (window.__mockGet ? null : null);
      var ucis = A.data.userCustomItems || {};
      Object.keys(ucis).forEach(function (uid) {
        var m = ucis[uid] || {};
        Object.keys(m).forEach(function (id) { var x = m[id]; if (x && x.deleted !== true) { var r2 = _salesCache[id] || (_salesCache[id] = { units: 0, owners: {}, assigned: 0 }); r2.assigned += (Number(x.count) || 0); } });
      });
    }
    var r3 = _salesCache[itemId] || { units: 0, owners: {}, assigned: 0 };
    return { units: r3.units, owners: Object.keys(r3.owners).length, assigned: r3.assigned, avg: Object.keys(r3.owners).length ? r3.units / Object.keys(r3.owners).length : 0 };
  }
  function ciSunk(c) {
    var id = c.id; var saves = A.data.saves || {}; var total = 0; var cost = Number(c.cost) || 0, scale = Number(c.scale) || 1;
    Object.keys(saves).forEach(function (uid) {
      var n = Number(((saves[uid] && saves[uid].customOwned) || {})[id]) || 0;
      if (n <= 0) return;
      if (scale === 1) total += cost * n; else total += cost * (Math.pow(scale, n) - 1) / (scale - 1);
    });
    return total;
  }
  function ciSalesSvg() {
    var items = customList().filter(function (c) { return c.deleted !== true; }).map(function (c) { var s = ciSales(c.id); return { name: (c.emoji || '🌟') + ' ' + (c.name || c.id), units: s.units + s.assigned, assigned: s.assigned, sold: s.units }; })
      .filter(function (x) { return x.units > 0; }).sort(function (a, b) { return b.units - a.units; }).slice(0, 8);
    if (!items.length) return '<div class="w2Empty"><span class="w2EmptyIco">📉</span><b>No sales or assignments yet.</b><span class="muted">Units sold / assigned will chart here.</span></div>';
    var max = Math.max.apply(null, items.map(function (x) { return x.units; }));
    var W = 560, H = 26 * items.length + 10, bw = 340;
    var svg = '<svg class="w2Chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Custom item sales bar chart">';
    items.forEach(function (x, i) {
      var y = i * 26 + 5; var w = Math.max(3, (x.units / max) * bw);
      svg += '<text x="0" y="' + (y + 14) + '" class="w2SvgLabel">' + esc(x.name.slice(0, 22)) + '</text>' +
        '<rect x="170" y="' + y + '" width="' + w.toFixed(1) + '" height="16" rx="4" class="w2SvgBar"></rect>' +
        '<text x="' + (170 + w + 6) + '" y="' + (y + 13) + '" class="w2SvgVal">' + x.units + (x.assigned ? ' (assigned ' + x.assigned + ')' : '') + '</text>';
    });
    svg += '</svg>';
    return svg;
  }
  function logFiltered() {
    var logs = A.data.adminLogs || {};
    var arr = Object.keys(logs).map(function (k) { var l = Object.assign({}, logs[k] || {}); l._id = l.id || k; return l; });
    var f = W4.log; var from = parseLocalMs(f.from), to = parseLocalMs(f.to);
    var re = null, reErr = '';
    if (f.regex) { try { re = new RegExp(f.regex, 'i'); } catch (e) { reErr = String(e.message || e); } }
    if (reErr) { var eb = $('w2LogError'); if (eb) eb.textContent = 'Invalid regex: ' + reErr; }
    var target = (f.target || '').toLowerCase(), prefix = f.prefix || '';
    arr = arr.filter(function (l) {
      if (l.deleted === true) return false;
      if (from && (l.at || 0) < from) return false;
      if (to && (l.at || 0) > to) return false;
      if (target && (((l.target || '') + ' ' + (l.targetUid || '') + ' ' + (l.actorEmail || '')).toLowerCase().indexOf(target) < 0)) return false;
      if (prefix && String(l.action || '').indexOf(prefix) !== 0) return false;
      if (re && !re.test(String(l.action || '') + ' ' + String(l.target || '') + ' ' + String(l.note || ''))) return false;
      return true;
    });
    arr.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return { arr: arr, reErr: reErr };
  }
  function jsonDiffHtml(before, after) {
    var b = null, a = null, bOk = false, aOk = false;
    try { b = JSON.parse(before || 'null'); bOk = true; } catch (e) { }
    try { a = JSON.parse(after || 'null'); aOk = true; } catch (e) { }
    if (!bOk || !aOk) return '<pre class="w2DiffRaw">before: ' + esc(String(before || '').slice(0, 600)) + '\n\nafter: ' + esc(String(after || '').slice(0, 600)) + '</pre>';
    function flat(o, p, out) {
      if (o === null || typeof o !== 'object') { out[p || '(root)'] = o; return out; }
      if (Array.isArray(o)) { o.forEach(function (v, i) { flat(v, p + '[' + i + ']', out); }); return out; }
      var ks = Object.keys(o); if (!ks.length) out[p || '(root)'] = '{}';
      ks.forEach(function (k) { flat(o[k], p ? p + '.' + k : k, out); });
      return out;
    }
    var fb = flat(b, '', {}), fa = flat(a, '', {}); var keys = {};
    Object.keys(fb).forEach(function (k) { keys[k] = 1; }); Object.keys(fa).forEach(function (k) { keys[k] = 1; });
    var rows = []; var changed = 0;
    Object.keys(keys).sort().forEach(function (k) {
      var vb = JSON.stringify(fb[k] === undefined ? null : fb[k]), va = JSON.stringify(fa[k] === undefined ? null : fa[k]);
      if (vb !== va) changed++;
      rows.push('<tr class="' + (vb !== va ? 'w2DiffChg' : 'w2DiffSame') + '"><td><code>' + esc(k) + '</code></td><td>' + (vb === va ? esc(String(vb).slice(0, 90)) : '<s>' + esc(String(vb).slice(0, 90)) + '</s>') + '</td><td>' + (vb === va ? '' : '<b>' + esc(String(va).slice(0, 90)) + '</b>') + '</td></tr>');
    });
    return '<div class="muted" style="font-size:12px">' + changed + ' of ' + rows.length + ' keys changed</div><table class="tbl w2DiffTable"><thead><tr><th>Key</th><th>Before</th><th>After</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }
  function auditChainCheck() {
    var logs = A.data.adminLogs || {};
    var arr = Object.keys(logs).map(function (k) { return Object.assign({}, logs[k] || {}, { _id: logs[k] && logs[k].id || k }); }).sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var valid = 0, invalid = 0, missing = 0, prev = 'GENESIS', brokenAt = '';
    arr.forEach(function (l) {
      if (!l.chain) { missing++; prev = l.chain || l.id || 'GENESIS'; return; }
      var expect = M.fnv1a(String(prev) + '|' + l.at + '|' + l.action + '|' + l.target + '|' + l.actorUid);
      if (l.prev === String(prev) && l.chain === expect) valid++;
      else { invalid++; if (!brokenAt) brokenAt = l._id + ' (' + l.action + ')'; }
      prev = l.chain;
    });
    return { total: arr.length, valid: valid, invalid: invalid, missing: missing, brokenAt: brokenAt };
  }
  function auditSummaryHtml() {
    var res = logFiltered(); var arr = res.arr; var cc = auditChainCheck();
    var byAction = {}, byActor = {};
    arr.forEach(function (l) { var p = String(l.action || '?').split('.')[0]; byAction[p] = (byAction[p] || 0) + 1; var a = l.actorEmail || l.actorUid || '?'; byActor[a] = (byActor[a] || 0) + 1; });
    var total = arr.length; var first = arr.length ? arr[arr.length - 1].at : 0, last = arr.length ? arr[0].at : 0;
    var html = '<h1>🛡️ Admin Audit Summary</h1><p><b>Period:</b> ' + (first ? dt(first) : '—') + ' → ' + (last ? dt(last) : '—') + ' · <b>Entries:</b> ' + total + '</p>' +
      '<p><b>Filters:</b> target="' + esc(W4.log.target || '') + '" prefix="' + esc(W4.log.prefix || '') + '" regex="' + esc(W4.log.regex || '') + '" from="' + esc(W4.log.from || '') + '" to="' + esc(W4.log.to || '') + '"</p>' +
      '<h2>Chain integrity</h2><p>valid ' + cc.valid + ' · invalid ' + cc.invalid + ' · legacy (no chain) ' + cc.missing + (cc.brokenAt ? ' · first break: ' + esc(cc.brokenAt) : '') + '</p>' +
      '<h2>By category</h2><table><tr><th>Category</th><th>Count</th></tr>' + Object.keys(byAction).sort(function (a, b) { return byAction[b] - byAction[a]; }).map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + byAction[k] + '</td></tr>'; }).join('') + '</table>' +
      '<h2>By admin</h2><table><tr><th>Admin</th><th>Count</th></tr>' + Object.keys(byActor).map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + byActor[k] + '</td></tr>'; }).join('') + '</table>' +
      '<h2>Latest entries</h2><table><tr><th>When</th><th>Action</th><th>Target</th><th>Actor</th><th>Note</th></tr>' +
      arr.slice(0, 40).map(function (l) { return '<tr><td>' + dt(l.at) + '</td><td>' + esc(l.action || '') + '</td><td>' + esc(l.target || '') + '</td><td>' + esc(l.actorEmail || l.actorUid || '') + '</td><td>' + esc(l.note || '') + '</td></tr>'; }).join('') + '</table>';
    return html;
  }
  function printHtmlDoc(title, bodyHtml) {
    var doc = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{font-family:system-ui,sans-serif;padding:22px;color:#111}h1{font-size:20px}h2{font-size:15px;margin-top:18px}table{border-collapse:collapse;width:100%;margin-top:8px;border:1px solid #999}td,th{border:1px solid #bbb;padding:5px 8px;text-align:left;font-size:12px}th{background:#eee}</style></head><body>' + bodyHtml + '<script>window.onload=function(){try{window.print();}catch(e){}}<\/script></body></html>';
    try { var w = window.open('', '_blank', 'width=840,height=800'); if (w && w.document) { w.document.write(doc); w.document.close(); return; } } catch (e) { }
    API.openAdminModal(title, '<iframe class="w2PrintFrame" srcdoc="' + esc(doc) + '"></iframe>', 'info');
  }

  function renderW2Items() {
    /* Gift Tree inspector */
    var allUsers = usersList();
    var withGifts = allUsers.filter(function (u) { return giftList(u.uid).length > 0; });
    if (!W4.giftUid || !(A.data.users || {})[W4.giftUid]) W4.giftUid = (withGifts[0] && withGifts[0].uid) || (allUsers[0] && allUsers[0].uid) || '';
    var gifts = giftList(W4.giftUid); var cap = ((API.saveOf(W4.giftUid) || {}).giftTree || {}).cap;
    var unopened = gifts.filter(function (g) { return g.opened !== true; }).length;
    var totalVal = gifts.reduce(function (a, g) { return a + (Number(g.value) || 0); }, 0);
    var giftOpts = allUsers.map(function (u) { return '<option value="' + esc(u.uid) + '"' + (u.uid === W4.giftUid ? ' selected' : '') + '>' + esc(uidLabel(u.uid)) + ' (' + giftList(u.uid).length + ')</option>'; }).join('');
    var giftRows = gifts.length ? gifts.map(function (g) {
      return '<tr><td><code>' + esc(g._id) + '</code></td><td>' + esc(g.emoji || '🎁') + '</td><td class="num">' + esc(g.value) + '%</td><td>' + esc(g.from || '') + '</td><td>' + dt(g.at) + '</td><td>' + (g.opened === true ? '<span class="pill">opened</span>' : '<span class="pill ok">unopened</span>') + '</td>' +
        '<td>' + (g.opened === true ? '—' : '<button type="button" class="btn small btn-danger" data-w2="gift-cancel" data-gid="' + esc(g._id) + '">↩️ Recall</button>') + '</td></tr>';
    }).join('') : '<tr><td colspan="7"><div class="w2Empty"><span class="w2EmptyIco">🎁</span><b>This player has no gifts.</b><span class="muted">Use the Mystery Gift generator below to send one.</span></div></td></tr>';

    /* mystery gift status */
    var gd = ((A.data.economy || {}).giftDrop) || {};
    var myst = pjson('mystery', null);
    var mystActive = !!(gd && gd.id);
    var mystInfo = mystActive ? ('<span class="pill ok">ACTIVE</span> drop <code>' + esc(gd.id) + '</code> · ' + esc(gd.emoji || '🎁') + ' · ' + esc(gd.value) + '% · ' + dt(gd.at) + (myst && myst.until ? ' · auto-clear ' + dt(myst.until) : '')) : '<span class="muted">No active global drop.</span>';

    /* custom items */
    var cis = ciFiltered();
    var cats = {}; activeCustom().forEach(function (c) { if (c.category) cats[c.category] = 1; });
    var catOpts = '<option value="">All categories</option>' + Object.keys(cats).sort().map(function (c) { return '<option value="' + esc(c) + '"' + (W4.ci.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    var rarOpts = '<option value="">All rarities</option>' + ['common', 'rare', 'epic', 'legendary', 'mythic', 'prism'].map(function (r) { return '<option value="' + r + '"' + (W4.ci.rarity === r ? ' selected' : '') + '>' + r + '</option>'; }).join('');
    var ciRows = cis.length ? cis.map(function (c) {
      var s = ciSales(c.id);
      return '<tr><td><b>' + esc((c.emoji || '🌟') + ' ' + (c.name || c.id)) + '</b><div class="muted" style="font-size:11px"><code>' + esc(c.id) + '</code></div></td>' +
        '<td><span class="pill ' + (c.mode === 'sale' ? 'ok' : (c.mode === 'assigned' ? 'warn' : '')) + '">' + esc(c.mode) + '</span>' + (c.secret === true ? ' <span class="pill">🔒 secret</span>' : '') + '</td>' +
        '<td>' + esc(c.rarity || '') + '</td><td>' + esc(c.category || '—') + '</td>' +
        '<td><input type="number" class="w2SoInput" data-w2-so="' + esc(c.id) + '" id="w2So-' + esc(c.id) + '" min="-10000" max="10000" step="1" value="' + (Number(c.sortOrder) || 0) + '"> <button type="button" class="btn tiny" data-w2="ci-so-set" data-id="' + esc(c.id) + '">Set</button></td>' +
        '<td class="num">' + s.units + ' sold · ' + s.assigned + ' assigned</td>' +
        '<td class="w2ActCell"><button type="button" class="btn tiny" data-w2="ci-clone" data-id="' + esc(c.id) + '">📄 Clone</button> ' +
        '<button type="button" class="btn tiny" data-w2="ci-assign-online" data-id="' + esc(c.id) + '">🟢 Assign online (' + onlineCount() + ')</button> ' +
        '<button type="button" class="btn tiny btn-danger" data-w2="ci-unassign-all" data-id="' + esc(c.id) + '">↩️ Unassign all</button> ' +
        '<button type="button" class="btn tiny" data-w2="ci-secret" data-id="' + esc(c.id) + '">' + (c.secret === true ? '🔓 Make public' : '🔒 Make secret') + '</button></td></tr>';
    }).join('') : '<tr><td colspan="7"><div class="w2Empty"><span class="w2EmptyIco">✨</span><b>No custom items match these filters.</b></div></td></tr>';

    /* logs */
    var lf = logFiltered(); var larr = lf.arr;
    var lps = W4.log.pageSize || 25; var lpages = Math.max(1, Math.ceil(larr.length / lps)); var lpage = Math.min(lpages, Math.max(1, W4.log.page || 1)); W4.log.page = lpage;
    var lslice = larr.slice((lpage - 1) * lps, lpage * lps);
    var topActions = {}; Object.keys(A.data.adminLogs || {}).forEach(function (k) { var l = A.data.adminLogs[k]; if (l && l.deleted !== true) topActions[l.action] = (topActions[l.action] || 0) + 1; });
    var chipActs = Object.keys(topActions).sort(function (a, b) { return topActions[b] - topActions[a]; }).slice(0, 7);
    var logRows = lslice.length ? lslice.map(function (l) {
      return '<tr class="' + (W4.log.diffKey === l._id ? 'w2RowOpen' : '') + '"><td>' + dt(l.at) + '</td><td><code>' + esc(l.action || '') + '</code></td><td>' + esc(l.actorEmail || l.actorUid || '') + '</td><td>' + esc(l.target || '') + (l.targetUid ? '<div class="muted" style="font-size:11px">' + esc(l.targetUid) + '</div>' : '') + '</td><td>' + esc(String(l.note || '').slice(0, 60)) + '</td>' +
        '<td><button type="button" class="btn tiny" data-w2="log-diff" data-id="' + esc(l._id) + '">🔍 Diff</button></td></tr>';
    }).join('') : '<tr><td colspan="6"><div class="w2Empty"><span class="w2EmptyIco">📋</span><b>No log entries match these filters.</b></div></td></tr>';
    var diffLog = W4.log.diffKey ? ((A.data.adminLogs || {})[W4.log.diffKey] || Object.keys(A.data.adminLogs || {}).map(function (k) { return A.data.adminLogs[k]; }).filter(function (l) { return (l && l.id) === W4.log.diffKey; })[0]) : null;
    var diffHtml = diffLog ? ('<h4 class="subSub">🔍 JSON key diff — <code>' + esc(diffLog.action || '') + '</code> · ' + dt(diffLog.at) + ' <button type="button" class="btn tiny" data-w2="log-diff-copy">Copy JSON</button></h4>' + jsonDiffHtml(diffLog.before, diffLog.after)) : '<p class="muted">Press Diff on a log row to inspect its before → after JSON key changes.</p>';
    var chain = auditChainCheck();

    /* snapshots */
    var snapUid = W4.snapUid || (Object.keys(A.data.saveSnapshots || {})[0] || (allUsers[0] && allUsers[0].uid) || '');
    var snaps = snapList(snapUid);
    if (snaps.length && !snaps.some(function (s) { return s._id === W4.snapA; })) W4.snapA = snaps[0]._id;
    if (snaps.length < 2) W4.snapB = snaps.length === 1 ? snaps[0]._id : '';
    else if (!snaps.some(function (s) { return s._id === W4.snapB; })) W4.snapB = snaps[1]._id;
    var snapOpts = function (sel) { return snaps.map(function (s) { return '<option value="' + esc(s._id) + '"' + (s._id === sel ? ' selected' : '') + '>' + esc(s._id) + ' · ' + esc(s.reason || '') + ' · ' + dt(s.createdAt) + '</option>'; }).join(''); };
    var snapRows = snaps.length ? snaps.map(function (s) {
      return '<tr class="' + (W4.snapA === s._id || W4.snapB === s._id ? 'w2RowOpen' : '') + '"><td><code>' + esc(s._id) + '</code></td><td>' + esc(s.reason || '') + '</td><td>' + esc(s.label || '—') + '</td><td>' + dt(s.createdAt) + '</td><td class="num">' + String(s.data || '').length + ' chars</td>' +
        '<td><button type="button" class="btn tiny" data-w2="snap-dl" data-id="' + esc(s._id) + '">⬇️ Download</button></td></tr>';
    }).join('') : '<tr><td colspan="6"><div class="w2Empty"><span class="w2EmptyIco">🗄️</span><b>No snapshots for this user yet.</b><span class="muted">Press "Create snapshot" to store the current save.</span></div></td></tr>';

    return '<h2 class="secTitle">🎁 Items · Logs 2.0</h2>' +
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🎁 Gift Tree Inspector</h3>' +
      '<div class="inline"><div class="field"><label>Player</label><select id="w2GiftUid">' + giftOpts + '</select></div>' +
      '<div class="field"><label>giftTree.cap (1–100)</label><input type="number" id="w2GiftCap" min="1" max="100" step="1" value="' + (cap === undefined ? 10 : cap) + '"></div>' +
      '<button type="button" class="btn small btn-primary" id="w2GiftCapApply" data-w2="gift-cap-set">Set cap</button>' +
      '<button type="button" class="btn small btn-danger" id="w2GiftRecallAll" data-w2="gift-recall-all">↩️ Recall all unopened</button></div>' +
      '<div id="w2GiftStats" class="w2DryMeta"><span class="pill">🎁 ' + gifts.length + ' gifts</span> <span class="pill ok">' + unopened + ' unopened</span> <span class="pill">Σ value ' + totalVal + '%</span></div>' +
      '<div class="w2TableWrap"><table class="tbl" id="w2GiftTable"><thead><tr><th>Gift ID</th><th>Emoji</th><th>Value</th><th>From</th><th>When</th><th>State</th><th>Action</th></tr></thead><tbody>' + giftRows + '</tbody></table></div>' +
      '<p class="muted" style="font-size:12px">Recall is a soft-cancel: the gift stays on record, marked opened, value set to 0 and emoji set to 🚫.</p></div>' +

      '<div class="card"><h3 class="subTitle" style="margin-top:0">🎁 Mystery Gift generator</h3>' +
      '<div id="w2MysteryStatus">' + mystInfo + '</div>' +
      '<div class="inline"><div class="field"><label>Recipient</label><select id="w2MysteryUid"><option value="all_online">🌍 Global drop — every player</option>' + allUsers.filter(function (u) { return API.saveOf(u.uid); }).map(function (u) { return '<option value="' + esc(u.uid) + '">' + esc(uidLabel(u.uid)) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Emoji</label><input type="text" id="w2MysteryEmoji" maxlength="4" value="🎁" style="width:64px"></div>' +
      '<div class="field"><label>Value (% score)</label><input type="number" id="w2MysteryValue" min="0" max="100000" step="1" value="10"></div>' +
      '<div class="field"><label>TTL minutes (global drop)</label><input type="number" id="w2MysteryTtl" min="1" max="1440" step="1" value="30"></div>' +
      '<button type="button" class="btn btn-primary" id="w2MysterySend" data-w2="mystery-send">🎁 Send Mystery Gift</button>' +
      '<button type="button" class="btn" id="w2MysteryClear" data-w2="mystery-clear">Clear active drop</button></div></div>' +

      '<div class="card"><h3 class="subTitle" style="margin-top:0">✨ Custom Items 2.0</h3>' +
      '<div class="w2DryMeta" id="w2CiSummary"><span class="pill">✨ ' + activeCustom().length + ' active</span> <span class="pill ok">' + activeCustom().filter(function (c) { return c.mode === 'sale'; }).length + ' sale</span> <span class="pill warn">' + activeCustom().filter(function (c) { return c.mode === 'assigned'; }).length + ' assigned</span> <span class="pill">' + activeCustom().filter(function (c) { return c.mode === 'draft'; }).length + ' draft</span> <span class="pill">' + customList().filter(function (c) { return c.deleted === true; }).length + ' deleted</span></div>' +
      '<div class="inline"><div class="field"><label>Category</label><select id="w2CiCat">' + catOpts + '</select></div>' +
      '<div class="field"><label>Rarity</label><select id="w2CiRarity">' + rarOpts + '</select></div>' +
      '<div class="field"><label>Sort</label><select id="w2CiSort"><option value="sortOrder"' + (W4.ci.sort === 'sortOrder' ? ' selected' : '') + '>sortOrder</option><option value="name"' + (W4.ci.sort === 'name' ? ' selected' : '') + '>name</option><option value="units"' + (W4.ci.sort === 'units' ? ' selected' : '') + '>units sold</option><option value="mode"' + (W4.ci.sort === 'mode' ? ' selected' : '') + '>mode</option></select></div></div>' +
      '<div class="w2TableWrap"><table class="tbl" id="w2CiTable"><thead><tr><th>Item</th><th>Mode</th><th>Rarity</th><th>Category</th><th>sortOrder</th><th>Sales</th><th>Actions</th></tr></thead><tbody>' + ciRows + '</tbody></table></div>' +
      '<h4 class="subSub">📈 Sales analytics</h4><div id="w2SalesBox">' + ciSalesSvg() +
      '<table class="tbl" style="margin-top:8px"><thead><tr><th>Item</th><th>Units sold</th><th>Owners</th><th>Assigned</th><th>Avg owned</th><th>Est. currency sunk</th></tr></thead><tbody>' +
      activeCustom().map(function (c) { var s = ciSales(c.id); return '<tr><td>' + esc((c.emoji || '🌟') + ' ' + (c.name || c.id)) + '</td><td class="num">' + s.units + '</td><td class="num">' + s.owners + '</td><td class="num">' + s.assigned + '</td><td class="num">' + s.avg.toFixed(2) + '</td><td class="num">' + f(ciSunk(c)) + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>' +

      '<div class="card"><h3 class="subTitle" style="margin-top:0">📋 Admin Logs Studio</h3>' +
      '<div class="w2ChipRow" id="w2LogChips">' + chipActs.map(function (a) { return '<button type="button" class="btn tiny w2ChipBtn" data-w2="log-chip" data-action="' + esc(a) + '">' + esc(a) + ' (' + topActions[a] + ')</button>'; }).join(' ') + '</div>' +
      '<div class="inline"><div class="field"><label>From (local)</label><input type="datetime-local" id="w2LogFrom" value="' + esc(W4.log.from) + '"></div>' +
      '<div class="field"><label>To (local)</label><input type="datetime-local" id="w2LogTo" value="' + esc(W4.log.to) + '"></div>' +
      '<div class="field"><label>Target contains</label><input type="text" id="w2LogTarget" maxlength="120" value="' + esc(W4.log.target) + '" placeholder="uid / path / email"></div>' +
      '<div class="field"><label>Action prefix</label><input type="text" id="w2LogPrefix" maxlength="60" value="' + esc(W4.log.prefix) + '" placeholder="w2.bulk"></div>' +
      '<div class="field"><label>Regex</label><input type="text" id="w2LogRegex" maxlength="120" value="' + esc(W4.log.regex) + '" placeholder="bulk|strike"></div></div>' +
      '<div class="msg hidden" id="w2LogError"></div>' +
      '<div class="rowBtns"><button type="button" class="btn btn-primary" data-w2="log-apply">🔍 Apply filters</button>' +
      '<button type="button" class="btn" data-w2="log-reset">↺ Reset filters</button>' +
      '<button type="button" class="btn" data-w2="log-csv">📤 Export filtered CSV</button>' +
      '<button type="button" class="btn" data-w2="audit-print">🖨️ Printable Audit Summary</button>' +
      '<button type="button" class="btn" data-w2="audit-chain">🔗 Verify hash chain</button></div>' +
      '<div id="w2AuditOut" class="muted" style="margin:6px 0">Chain: <b>' + chain.valid + '</b> valid · <b>' + chain.invalid + '</b> invalid · ' + chain.missing + ' legacy' + (chain.brokenAt ? ' · first break: ' + esc(chain.brokenAt) : '') + '</div>' +
      '<div class="w2TableWrap"><table class="tbl" id="w2LogTable"><thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Target</th><th>Note</th><th></th></tr></thead><tbody>' + logRows + '</tbody></table></div>' +
      '<div class="w2Pager"><button type="button" class="btn small" id="w2LogPrev" data-w2="log-prev"' + (lpage <= 1 ? ' disabled' : '') + '>← Prev</button>' +
      '<span id="w2LogPageInfo">Page ' + lpage + ' / ' + lpages + ' · ' + larr.length + ' entries</span>' +
      '<button type="button" class="btn small" id="w2LogNext" data-w2="log-next"' + (lpage >= lpages ? ' disabled' : '') + '>Next →</button></div>' +
      '<div id="w2LogDiff" class="w2DiffBox">' + diffHtml + '</div></div>' +

      '<div class="card"><h3 class="subTitle" style="margin-top:0">🗄️ Save Snapshots · Diff · Export</h3>' +
      '<div class="inline"><div class="field"><label>Player</label><select id="w2SnapUid">' + allUsers.map(function (u) { return '<option value="' + esc(u.uid) + '"' + (u.uid === snapUid ? ' selected' : '') + '>' + esc(uidLabel(u.uid)) + ' (' + snapList(u.uid).length + ')</option>'; }).join('') + '</select></div>' +
      '<button type="button" class="btn small btn-primary" id="w2SnapCreate" data-w2="snap-create">📸 Create snapshot</button>' +
      '<span class="muted" style="font-size:12px">Label editor: select a snapshot below, type a label, press Save label.</span></div>' +
      '<div class="w2TableWrap"><table class="tbl" id="w2SnapTable"><thead><tr><th>Snapshot</th><th>Reason</th><th>Label</th><th>Created</th><th>Size</th><th>Download</th></tr></thead><tbody>' + snapRows + '</tbody></table></div>' +
      '<div class="inline"><div class="field"><label>Snapshot A</label><select id="w2SnapA">' + snapOpts(W4.snapA) + '</select></div>' +
      '<div class="field"><label>Snapshot B</label><select id="w2SnapB">' + snapOpts(W4.snapB) + '</select></div>' +
      '<button type="button" class="btn btn-primary" id="w2SnapDiffBtn" data-w2="snap-diff">🔍 Diff A ↔ B</button>' +
      '<div class="field"><label>Label (max 80)</label><input type="text" id="w2SnapLabel" maxlength="80" placeholder="Before class event"></div>' +
      '<button type="button" class="btn small" id="w2SnapLabelApply" data-w2="snap-label">Save label to A</button></div>' +
      '<div id="w2SnapDiff" class="w2DiffBox"></div></div>';
  }

  /* ══════════════════════════════════════════════════════════════════════
     GOVERNANCE 2.0  (#83–#100)
     ══════════════════════════════════════════════════════════════════════ */
  var PERM_DESC = {
    manageItems: 'Create / edit / soft-delete custom items (sensitive: grants content to players).',
    editEconomy: 'Change global multipliers and tuning (sensitive: affects all scores).',
    manageUsers: 'Approve, reject, archive and rename accounts.',
    editUserValues: 'Write directly into a player save (score, items, stardust).',
    viewLive: 'Read-only live sessions and presence.',
    reviewFlags: 'Triage the anti-cheat flag queue.',
    moderateUsers: 'Bans, timeouts, restrictions.',
    managePermissions: 'Change this permission matrix (very sensitive).',
    viewAuditLogs: 'Read adminLogs + accessLogs.',
    viewAccessLogs: 'Read accessLogs only.',
    manageTasks: 'Create custom tasks and tournaments.',
    viewBackup: 'View saveSnapshots and backups.'
  };
  var PERM_PRESETS = {
    strict: { label: 'Strict Zero', keys: [] },
    modread: { label: 'Mod Read-Only', keys: ['viewLive', 'reviewFlags', 'viewAuditLogs', 'viewAccessLogs'] },
    approval: { label: 'Approval Helper', keys: ['manageUsers', 'viewLive', 'viewAuditLogs'] }
  };
  function simReferenceCps() {
    var saves = A.data.saves || {}; var vals = [];
    Object.keys(saves).forEach(function (k) { var s = saves[k]; if (!s) return; var v = (Number(s.autoCPSBase) || 0) * (Number(s.personalAutoMult) || 1); if (v > 0) vals.push(v); });
    if (!vals.length) return 100;
    vals.sort(function (a, b) { return a - b; }); return vals[Math.floor(vals.length / 2)];
  }
  function renderW2Govern() {
    var perms = A.data.permissions || {}; var subP = perms.subadmin || {};
    var st = A.data.settings || {};
    var ref = simReferenceCps();
    var reauthOn = false; try { reauthOn = localStorage.getItem('clicker_admin_reauthlock') === '1'; } catch (e) { }
    var rh = window.CLICKER_RULES_SHA256 || ''; var rhSize = window.CLICKER_RULES_SIZE || 0;
    var roles = A.data.roles || {}; var adminCount = Object.keys(roles).filter(function (k) { return roles[k] === 'admin'; }).length;
    var users = usersList(); var pending = users.filter(function (u) { return u.status === 'pending'; }).length;
    var flags = API.computeFlags ? API.computeFlags().length : 0;
    var strikes = users.reduce(function (a, u) { return a + (Number((modOf(u.uid) || {}).strikes) || 0); }, 0);
    var archived = users.filter(function (u) { return u.archived === true; }).length;
    var overridesN = users.filter(function (u) { var o = (modOf(u.uid) || {}).overrides; return !!(o && Object.keys(o).some(function (k) { return Number(o[k]) >= 0; })); }).length;
    var unopenedGifts = 0; users.forEach(function (u) { giftList(u.uid).forEach(function (g) { if (g.opened !== true) unopenedGifts++; }); });
    var saves = A.data.saves || {}; var online = users.filter(function (u) { return isOnline(u.uid); }).length;
    var listenerEstimate = 48 + online;
    var inflation = pjson('inflation', null); var today = (new Date()).toISOString().slice(0, 10);
    var grantToday = (inflation && inflation.date === today) ? (Number(inflation.total) || 0) : 0;
    var totalScore = 0; Object.keys(saves).forEach(function (k) { totalScore += Number((saves[k] || {}).score) || 0; });
    var okItems = [
      ['Re-auth lock enabled', reauthOn],
      ['Lockdown mode OFF', st.lockdownMode !== true],
      ['Admin idle sign-out configured', (Number(st.adminIdleMinutes) || 0) > 0],
      ['Rules under 256 KiB', rhSize > 0 && rhSize < 256 * 1024],
      ['Rules hash recorded', !!rh],
      ['At least one admin role', adminCount >= 1],
      ['Styled confirm dialogs active', true],
      ['Signup kill switch honest', st.allowSignup !== false || 'signups closed by choice']
    ];
    var relItems = [
      ['database.rules.json size', rhSize ? (rhSize + ' B (' + (rhSize / 1024).toFixed(1) + ' KiB)') : 'missing'],
      ['rules sha256', rh || 'missing'],
      ['hash file matches client', !!rh],
      ['publish reminder', 'If rules changed, paste database.rules.json in Firebase Console → Realtime Database → Rules → Publish.'],
      ['wave2 docs', 'FEATURES_WAVE2_300.md (repo root)']
    ];
    var allSubs = []; API.GROUPS.forEach(function (g) { g.subs.forEach(function (s) { allSubs.push([s[0], g.id, s[1]]); }); });
    var secList = okItems.map(function (x) { return '<li class="' + (x[1] === true ? 'w2ChkOk' : (x[1] === false ? 'w2ChkBad' : 'w2ChkInfo')) + '"><span>' + (x[1] === true ? '✓' : (x[1] === false ? '✗' : 'ℹ')) + '</span> ' + esc(x[0]) + (typeof x[1] === 'string' ? ' <span class="muted">(' + esc(x[1]) + ')</span>' : '') + '</li>'; }).join('');
    var relList = relItems.map(function (x) { return '<li><span class="muted">' + esc(x[0]) + ':</span> <code>' + esc(x[1]) + '</code></li>'; }).join('');
    var permRows = API.PERM_KEYS.map(function (k) {
      return '<tr title="' + esc(PERM_DESC[k] || '') + '"><td><code title="' + esc(PERM_DESC[k] || '') + '">' + k + '</code><div class="muted" style="font-size:11px">' + esc(PERM_DESC[k] || '') + '</div></td><td>' + (subP[k] === true ? '<span class="pill ok">✓ allowed</span>' : '<span class="pill">× off</span>') + '</td></tr>';
    }).join('');

    return '<h2 class="secTitle">🧭 Governance 2.0</h2>' +
      /* #89 quick stats */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">📊 Admin quick-stats</h3>' +
      '<div id="w2QuickStats" class="w2StatGrid">' +
      '<div class="w2Stat"><span>Online (5 min)</span><b>' + online + '</b></div>' +
      '<div class="w2Stat"><span>Pending signups</span><b>' + pending + '</b></div>' +
      '<div class="w2Stat"><span>Flags in queue</span><b>' + flags + '</b></div>' +
      '<div class="w2Stat"><span>Total strikes</span><b>' + strikes + '</b></div>' +
      '<div class="w2Stat"><span>Archived accounts</span><b>' + archived + '</b></div>' +
      '<div class="w2Stat"><span>Custom overrides</span><b>' + overridesN + '</b></div>' +
      '<div class="w2Stat"><span>Unopened gifts</span><b>' + unopenedGifts + '</b></div>' +
      '<div class="w2Stat"><span>Score in saves</span><b>' + f(totalScore) + '</b></div></div>' +
      '<div class="w2DryMeta"><span class="pill ' + (listenerEstimate > 80 ? 'bad' : 'ok') + '">📡 Spark connection guard: ≈' + listenerEstimate + ' / 100 concurrent listeners</span>' +
      '<span class="pill">⚡ Live CPS ticker: <b id="w2CpsTicker">—</b></span>' +
      '<span class="pill">💸 Admin grants today: <b>' + f(grantToday) + '</b> vs total score ' + f(totalScore) + '</span>' +
      '<a class="btn tiny" href="../index.html?guest=1" target="_blank" rel="noopener">👤 Open game as guest view</a></div>' +
      '<div class="muted" style="font-size:12px;margin-top:6px">Activity digest (today): ' + esc(adminDigestText()) + '</div></div>' +

      /* #83–#86 permission presets */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🔐 Permission Matrix presets <span class="muted" style="font-weight:400;font-size:12px">(applies to the subadmin row)</span></h3>' +
      '<div class="rowGap">' + Object.keys(PERM_PRESETS).map(function (pk) {
        return '<button type="button" class="btn ' + (pk === 'strict' ? 'btn-danger' : 'btn-primary') + '" data-w2="perm-preset" data-preset="' + pk + '">' + esc(PERM_PRESETS[pk].label) + ' (' + PERM_PRESETS[pk].keys.length + ' perms)</button>';
      }).join('') + '</div>' +
      '<p class="muted" style="font-size:12px">Hover any permission row for a description of why it is safe or sensitive.</p>' +
      '<table class="tbl w2PermTable" id="w2PermTable"><thead><tr><th>Permission</th><th>Subadmin now</th></tr></thead><tbody>' + permRows + '</tbody></table></div>' +

      /* #87–#88 economy simulator */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">🧪 Economy Impact Simulator — side-by-side</h3>' +
      '<p class="muted" style="font-size:12px">Reference CPS is the median auto CPS across saves (editable). Option A vs Option B project 1 h and 24 h score and draw the growth curve.</p>' +
      '<div class="inline"><div class="field"><label>Reference auto CPS</label><input type="number" id="w2SimRef" min="0.01" step="0.1" value="' + (Math.round(ref * 10) / 10) + '"></div>' +
      '<div class="field"><label>Option A · manual ×</label><input type="number" id="w2SimAMan" min="0.01" step="0.05" value="1"></div>' +
      '<div class="field"><label>Option A · auto ×</label><input type="number" id="w2SimAAuto" min="0.01" step="0.05" value="1"></div>' +
      '<div class="field"><label>Option B · manual ×</label><input type="number" id="w2SimBMan" min="0.01" step="0.05" value="1.5"></div>' +
      '<div class="field"><label>Option B · auto ×</label><input type="number" id="w2SimBAuto" min="0.01" step="0.05" value="1.5"></div>' +
      '<button type="button" class="btn btn-primary" data-w2="sim-run">▶ Compare</button></div>' +
      '<div id="w2SimOut"><p class="muted">Press Compare to project Option A vs Option B.</p></div></div>' +

      /* #90–#94 productivity */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">⌨️ Console productivity</h3>' +
      '<div class="grid cols-2"><div>' +
      '<p class="muted" style="font-size:12.5px"><b>Keyboard nav:</b> press <code>j</code> / <code>k</code> to move between admin tabs (Enter opens the highlighted one). <code>Ctrl/Cmd+K</code> still opens the palette.</p>' +
      '<label class="chk"><input type="checkbox" id="w2SoundCue" data-w2="soundcue"' + (pget('soundcue', '0') === '1' ? ' checked' : '') + '> 🔔 Sound cue on admin actions and new signups / flags</label>' +
      '<label class="chk"><input type="checkbox" id="w2DesktopNotif" data-w2="desktopnotif"' + (pget('desktopnotif', '0') === '1' ? ' checked' : '') + '> 🖥️ Desktop notifications for new signups / flags (asks browser permission)</label>' +
      '<div class="field"><label>Default tab when opening /admin/</label><select id="w2DefaultTab"><option value="">— none (Overview) —</option>' + allSubs.map(function (s) { return '<option value="' + esc(s[0]) + '"' + (pget('defaulttab', '') === s[0] ? ' selected' : '') + '>' + esc(s[2].replace(/^[^ ]+ /, '')) + '</option>'; }).join('') + '</select></div>' +
      '<p class="muted" style="font-size:12px">Styled confirm dialogs are active for every Wave 2 action and the admin v3 confirm() call sites.</p></div><div>' +
      '<h4 class="subSub">🔐 Security checklist</h4><ul class="w2CheckList" id="w2Checklist">' + secList + '</ul>' +
      '<h4 class="subSub">🚀 Release checklist</h4><ul class="w2CheckList" id="w2ReleaseChecklist">' + relList + '</ul></div></div></div>' +

      /* #98 secret note */
      '<div class="card"><h3 class="subTitle" style="margin-top:0">📌 Secret admin note (pinned banner)</h3>' +
      '<div class="field"><label>Private reminder shown at the top of /admin/ in this browser only</label><textarea id="w2SecretNote" rows="2" maxlength="400">' + esc(pget('secretnote', '')) + '</textarea></div>' +
      '<div class="rowBtns"><button type="button" class="btn btn-primary" id="w2SecretSave" data-w2="secret-save">Save note</button>' +
      '<button type="button" class="btn" id="w2SecretClear" data-w2="secret-clear">Clear note</button></div></div>';
  }
  function adminDigestText() {
    var logs = A.data.adminLogs || {}; var d0 = new Date(); d0.setHours(0, 0, 0, 0); var from = d0.getTime();
    var by = {}, n = 0;
    Object.keys(logs).forEach(function (k) { var l = logs[k]; if (!l || l.deleted === true || (l.at || 0) < from) return; n++; var p = String(l.action || '?').split('.')[0]; by[p] = (by[p] || 0) + 1; });
    if (!n) return 'no admin actions logged yet today';
    return n + ' actions today — ' + Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).slice(0, 6).map(function (k) { return k + ':' + by[k]; }).join(' · ');
  }
  function runSim() {
    var ref = Math.max(0.01, Number($('w2SimRef') ? $('w2SimRef').value : 100) || 100);
    var am = Math.max(0.01, Number($('w2SimAMan') ? $('w2SimAMan').value : 1) || 1), aa = Math.max(0.01, Number($('w2SimAAuto') ? $('w2SimAAuto').value : 1) || 1);
    var bm = Math.max(0.01, Number($('w2SimBMan') ? $('w2SimBMan').value : 1) || 1), ba = Math.max(0.01, Number($('w2SimBAuto') ? $('w2SimBAuto').value : 1) || 1);
    function proj(m, a) { var cps = ref * a + ref * 0.2 * m; return { cps: cps, h1: cps * 3600, h24: cps * 86400 }; }
    var pA = proj(am, aa), pB = proj(bm, ba);
    var max = Math.max(pA.h24, pB.h24, 1);
    function pts(p, color) { var arr = []; for (var i = 0; i <= 24; i++) { var x = 20 + (i / 24) * 290; var y = 110 - (p.cps * i * 3600 / max) * 95; arr.push(x.toFixed(1) + ',' + y.toFixed(1)); } return '<polyline fill="none" stroke="' + color + '" stroke-width="2.5" points="' + arr.join(' ') + '"></polyline>'; }
    var svg = '<svg class="w2Chart" viewBox="0 0 330 125" role="img" aria-label="Projected growth curve A vs B">' +
      '<line x1="20" y1="110" x2="310" y2="110" stroke="currentColor" stroke-opacity=".3"></line>' +
      '<line x1="20" y1="15" x2="20" y2="110" stroke="currentColor" stroke-opacity=".3"></line>' +
      pts(pA, '#3b82f6') + pts(pB, '#f59e0b') +
      '<text x="215" y="14" class="w2SvgVal" fill="#3b82f6">A</text><text x="235" y="14" class="w2SvgVal" fill="#f59e0b">B</text>' +
      '<text x="22" y="122" class="w2SvgLabel">0h</text><text x="155" y="122" class="w2SvgLabel">12h</text><text x="285" y="122" class="w2SvgLabel">24h</text></svg>';
    function pct(x, y) { return y === 0 ? '—' : ((x / y - 1) * 100).toFixed(1) + '%'; }
    var html = '<div class="grid cols-2"><div class="w2SimCol"><h4 class="subSub">Option A</h4><table class="tbl"><tr><th>CPS</th><td>' + f(pA.cps) + '</td></tr><tr><th>1 hour</th><td>' + f(pA.h1) + '</td></tr><tr><th>24 hours</th><td>' + f(pA.h24) + '</td></tr></table></div>' +
      '<div class="w2SimCol"><h4 class="subSub">Option B <span class="pill">' + pct(pB.h24, pA.h24) + ' vs A</span></h4><table class="tbl"><tr><th>CPS</th><td>' + f(pB.cps) + '</td></tr><tr><th>1 hour</th><td>' + f(pB.h1) + '</td></tr><tr><th>24 hours</th><td>' + f(pB.h24) + '</td></tr></table></div></div>' + svg +
      '<p class="muted" style="font-size:12px">Model: CPS = ref × auto × + ref × 0.2 × manual (assumes a 20% manual share).</p>';
    var out = $('w2SimOut'); if (out) out.innerHTML = html;
    return html;
  }
  async function applyPermPreset(preset) {
    var p = PERM_PRESETS[preset]; if (!p) return;
    var cur = A.data.permissions || {};
    function mk(keys) { var o = {}; API.PERM_KEYS.forEach(function (k) { o[k] = keys.indexOf(k) >= 0; }); return o; }
    var next = { admin: mk(API.PERM_KEYS), subadmin: mk(p.keys), user: mk([]) };
    if (cur.admin && API.PERM_KEYS.every(function (k) { return cur.admin[k] === true; })) next.admin = cur.admin;
    if (cur.user && API.PERM_KEYS.every(function (k) { return cur.user[k] === false; })) next.user = cur.user;
    var ok = await w2Confirm('Apply preset "' + p.label + '" to the subadmin permission row?', { title: '🔐 Permission preset', detail: p.keys.length ? 'Allows: ' + p.keys.join(', ') : 'All subadmin permissions off.', okLabel: 'Apply preset' });
    if (!ok) return;
    if (await write('w2.permissions.preset.' + preset, { permissions: next }, { subadmin: cur.subadmin || null }, { subadmin: next.subadmin }, 'Permission preset ' + p.label)) API.forceRender();
  }
  async function runMysterySend() {
    var uid = $('w2MysteryUid') ? $('w2MysteryUid').value : 'all_online';
    var emoji = (($('w2MysteryEmoji') ? $('w2MysteryEmoji').value : '') || '🎁').slice(0, 8);
    var value = Math.min(100000, Math.max(0, Math.floor(Number($('w2MysteryValue') ? $('w2MysteryValue').value : 10) || 0)));
    var ttl = Math.min(1440, Math.max(1, Math.floor(Number($('w2MysteryTtl') ? $('w2MysteryTtl').value : 30) || 30)));
    if (uid === 'all_online') {
      var drop = { id: 'mystery-' + now(), value: value, at: now(), emoji: emoji, from: 'admin' };
      if (await write('w2.mystery.global', { 'economy/giftDrop': drop }, null, { id: drop.id, value: value, emoji: emoji }, 'Global Mystery Gift drop')) {
        pjsonset('mystery', { until: now() + ttl * 60000, id: drop.id });
        toast('🎁 Global Mystery Gift is live for ' + ttl + ' min ' + emoji, 'ok');
        API.forceRender();
      }
    } else {
      var sv = API.saveOf(uid); if (!sv) { toast('That player has no save yet', 'err'); return; }
      var gid = 'myst-' + now().toString(36);
      var gift = { from: 'admin', at: now(), opened: false, value: value, emoji: emoji };
      if (await write('w2.mystery.user', { ['saves/' + uid + '/giftTree/gifts/' + gid]: gift }, null, { uid: uid, gift: gid, value: value }, 'Mystery Gift to ' + uid, uid)) API.forceRender();
    }
  }
  async function runGiftCancel(uid, gid, all) {
    var gifts = giftList(uid); var list = all ? gifts.filter(function (g) { return g.opened !== true; }) : gifts.filter(function (g) { return g._id === gid && g.opened !== true; });
    if (!list.length) { toast('No unopened gifts to recall', 'warn'); return; }
    var ok = await w2Confirm(all ? ('Recall ' + list.length + ' unopened gift(s) for ' + uidLabel(uid) + '?') : ('Recall gift ' + gid + ' from ' + uidLabel(uid) + '?'), { title: '↩️ Recall gift (soft-cancel)', danger: true, detail: 'The gift stays on record (opened, value 0, emoji 🚫).', okLabel: 'Recall' });
    if (!ok) return;
    var up = {}; list.forEach(function (g) { var base = 'saves/' + uid + '/giftTree/gifts/' + g._id + '/'; up[base + 'opened'] = true; up[base + 'value'] = 0; up[base + 'emoji'] = '🚫'; });
    if (await write(all ? 'w2.gift.recall_all' : 'w2.gift.recall', up, { count: list.length }, { recalled: list.map(function (g) { return g._id; }) }, 'Gift recall', uid)) API.forceRender();
  }
  async function runGiftCap(uid) {
    var v = Math.trunc(Number($('w2GiftCap') ? $('w2GiftCap').value : 10) || 10); v = Math.min(100, Math.max(1, v));
    var sv = API.saveOf(uid); if (!sv) { toast('That player has no save yet', 'err'); return; }
    if (await write('w2.gift.cap', { ['saves/' + uid + '/giftTree/cap']: v }, { cap: (sv.giftTree || {}).cap }, { cap: v }, 'Gift tree cap', uid)) API.forceRender();
  }
  async function runItemClone(id) {
    var c = (A.data.customItems || {})[id]; if (!c || c.deleted === true) return;
    var base = (String(id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 28)) + '-copy';
    var newId = base; var n = 1; while ((A.data.customItems || {})[newId]) { n++; newId = base + n; }
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(newId)) { toast('Could not build a valid clone id', 'err'); return; }
    var copy = JSON.parse(JSON.stringify(c)); copy.id = newId; copy.name = String((c.name || 'Item').slice(0, 30)) + ' (copy)'; copy.mode = 'draft'; copy.createdAt = now(); copy.createdBy = A.user.uid; copy.updatedAt = now(); copy.deleted = false; delete copy.deletedAt; delete copy.deletedBy; delete copy.stockUsed; delete copy.deliveredTo;
    if (await write('w2.item.clone', { ['customItems/' + newId]: copy }, { from: id }, { id: newId, name: copy.name }, 'Cloned custom item ' + id + ' → ' + newId)) API.forceRender();
  }
  async function runItemAssignOnline(id) {
    var c = (A.data.customItems || {})[id]; if (!c || c.deleted === true) return;
    var onlineUsers = usersList().filter(function (u) { return isOnline(u.uid); });
    if (!onlineUsers.length) { toast('No players online in the last 5 minutes', 'warn'); return; }
    var ok = await w2Confirm('Assign "' + (c.name || id) + '" to ' + onlineUsers.length + ' online player(s)?', { title: '🎁 Assign to all online', okLabel: 'Assign now' });
    if (!ok) return;
    var up = {}; var at = now();
    onlineUsers.forEach(function (u) {
      var cur = ((A.data.userCustomItems || {})[u.uid] || {})[id] || null;
      var next = (cur && cur.deleted !== true ? Number(cur.count) || 0 : 0) + 1;
      up['userCustomItems/' + u.uid + '/' + id] = { itemId: id, count: next, grantedBy: A.user.uid, grantedAt: at, source: 'assign', deleted: false };
    });
    if (await write('w2.item.assign_online', up, { item: id }, { users: onlineUsers.length }, 'Assign online', '')) API.forceRender();
  }
  async function runItemUnassignAll(id) {
    var ucis = A.data.userCustomItems || {}; var up = {}; var count = 0;
    Object.keys(ucis).forEach(function (uid) { var x = (ucis[uid] || {})[id]; if (x && x.deleted !== true) { up['userCustomItems/' + uid + '/' + id + '/deleted'] = true; up['userCustomItems/' + uid + '/' + id + '/revokedAt'] = now(); up['userCustomItems/' + uid + '/' + id + '/revokedBy'] = A.user.uid; count++; } });
    if (!count) { toast('No user currently holds this item', 'warn'); return; }
    var ok = await w2Confirm('Soft-revoke "' + id + '" from all ' + count + ' holder(s)?', { title: '↩️ Unassign from all', danger: true, detail: 'Records are kept (deleted:true, revokedAt, revokedBy). Purchased counts (customOwned) are untouched.', okLabel: 'Unassign all' });
    if (!ok) return;
    if (await write('w2.item.unassign_all', up, { item: id, holders: count }, { revoked: count }, 'Unassign from all')) API.forceRender();
  }
  async function runLogCsv() {
    var arr = logFiltered().arr;
    var header = ['at', 'when', 'action', 'actorUid', 'actorEmail', 'target', 'targetUid', 'note', 'before', 'after'];
    var rows = arr.map(function (l) { return [l.at || 0, dt(l.at), l.action || '', l.actorUid || '', l.actorEmail || '', l.target || '', l.targetUid || '', l.note || '', String(l.before || '').slice(0, 400), String(l.after || '').slice(0, 400)]; });
    API.downloadCsv('addfn-w2-audit-logs-' + stampStr() + '.csv', header, rows);
    toast('Exported ' + rows.length + ' filtered log rows', 'ok');
  }
  function snapDataObj(s) {
    try { var j = JSON.parse(s.data); if (j && typeof j === 'object') return j; } catch (e) { }
    return null;
  }
  async function runSnapCreate(uid) {
    var sv = API.saveOf(uid); if (!sv) { toast('That player has no save yet', 'err'); return; }
    var id = 'snap-' + now().toString(36);
    var rec = { id: id, reason: 'manual', createdAt: now(), createdBy: A.user.uid, data: String(M.exportSave(sv)).slice(0, 60000), label: 'Manual snapshot', deleted: false };
    if (await write('w2.snapshot.create', { ['saveSnapshots/' + uid + '/' + id]: rec }, null, { uid: uid, id: id }, 'Snapshot created', uid)) API.forceRender();
  }
  function runSnapDiff() {
    var uid = W4.snapUid; var a = snapList(uid).filter(function (s) { return s._id === W4.snapA; })[0], b = snapList(uid).filter(function (s) { return s._id === W4.snapB; })[0];
    var box = $('w2SnapDiff'); if (!box) return;
    if (!a || !b) { box.innerHTML = '<p class="muted">Need two snapshots of the same user to diff.</p>'; return; }
    if (a._id === b._id) { box.innerHTML = '<p class="muted">Pick two different snapshots (A and B).</p>'; return; }
    var ao = snapDataObj(a), bo = snapDataObj(b);
    var html = '<h4 class="subSub">🔍 ' + esc(a._id) + ' ↔ ' + esc(b._id) + '</h4>';
    if (ao && bo) html += jsonDiffHtml(JSON.stringify(ao), JSON.stringify(bo));
    else {
      var at = String(a.data || ''), bt = String(b.data || '');
      html += '<div class="muted">Text snapshot compare: A ' + at.length + ' chars · B ' + bt.length + ' chars · ' + (at === bt ? 'identical' : 'different') + '</div><pre class="w2DiffRaw">A: ' + esc(at.slice(0, 300)) + '\n\nB: ' + esc(bt.slice(0, 300)) + '</pre>';
    }
    box.innerHTML = html;
  }

  /* ══════════════════════════════════════════════════════════════════════
     EVENT DELEGATION (document level — admin.js handles its own ids first)
     ══════════════════════════════════════════════════════════════════════ */
  function goSub(sid) {
    var gid = null; API.GROUPS.forEach(function (g) { if (g.subs.some(function (s) { return s[0] === sid; })) gid = g.id; });
    if (!gid) return;
    if (API.A.group !== gid) API.switchGroup(gid);
    if (API.A.sub !== sid) API.switchSub(sid);
  }
  function accRefreshKeepFocus(id) {
    var el = $(id); var a = 0, b = 0; try { a = el.selectionStart; b = el.selectionEnd; } catch (e) { }
    API.forceRender();
    var el2 = $(id); if (el2) { try { el2.focus(); el2.setSelectionRange(a, b); } catch (e2) { } }
  }
  function updateSelInfo() {
    var n = accSelCount(); var si = $('w2AccSelInfo'); if (si) si.textContent = '☑️ ' + n + ' selected';
  }
  function updateBulkCount() {
    var pill = $('w2BulkCountPill'); if (pill) pill.textContent = '👥 ' + bulkScopeUsers().length + ' users selected';
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target; if (!t || !t.closest) return;
    var el = t.closest('[data-w2]'); if (!el) return;
    if (!A.user || A.role !== 'admin') return;
    var act = el.getAttribute('data-w2');
    var uid = el.getAttribute('data-uid') || W4.acc.drawer || '';
    var id = el.getAttribute('data-id') || '';

    /* bulk */
    if (act === 'bulk-pick-all') {
      var pka = W4.bulk.picked || (W4.bulk.picked = []);
      bulkPickCandidates().forEach(function (u) { if (pka.indexOf(u.uid) < 0) pka.push(u.uid); });
      W4.dry = null; API.forceRender(); return;
    }
    if (act === 'bulk-pick-clear') { W4.bulk.picked = []; W4.dry = null; API.forceRender(); return; }
    if (act === 'bulk-tagchip') { W4.bulk.scope = 'tag'; W4.bulk.scopeTag = el.getAttribute('data-tag') || ''; API.forceRender(); return; }
    if (act === 'bulk-scope') { W4.bulk.scope = el.getAttribute('data-scope') || 'all'; API.forceRender(); return; }
    if (act === 'bulk-preview') { ev.preventDefault(); previewBulk(); return; }
    if (act === 'bulk-apply') { ev.preventDefault(); guard(applyBulk); return; }
    if (act === 'bulk-clear') { W4.dry = null; API.forceRender(); return; }
    if (act === 'csv-preview') { ev.preventDefault(); previewCsv(); return; }
    if (act === 'csv-apply') { ev.preventDefault(); guard(applyCsv); return; }

    /* accounts */
    if (act === 'cols-toggle') { W4.acc.colsOpen = !W4.acc.colsOpen; var cw = $('w2AccColWrap'); if (cw) cw.classList.toggle('hidden', !W4.acc.colsOpen); return; }
    if (act === 'acc-reset-prefs') {
      try { ['acc_cols', 'acc_pagesize', 'acc_sortkey', 'acc_sortdir'].forEach(function (k) { localStorage.removeItem('clicker_admin_w2_' + k); }); } catch (e) { }
      W4.acc.pageSize = 10; W4.acc.sortKey = 'email'; W4.acc.sortDir = 1; W4.acc.page = 1; toast('Table preferences reset', 'ok'); API.forceRender(); return;
    }
    if (act === 'acc-filter') { W4.acc.filter = el.getAttribute('data-filter') || 'all'; W4.acc.page = 1; API.forceRender(); return; }
    if (act === 'acc-sort') {
      var k = el.getAttribute('data-key');
      if (W4.acc.sortKey === k) W4.acc.sortDir = -W4.acc.sortDir; else { W4.acc.sortKey = k; W4.acc.sortDir = 1; }
      pset('acc_sortkey', W4.acc.sortKey); pset('acc_sortdir', W4.acc.sortDir);
      W4.acc.page = 1; API.forceRender(); return;
    }
    if (act === 'acc-prev') { W4.acc.page = Math.max(1, W4.acc.page - 1); API.forceRender(); return; }
    if (act === 'acc-next') { W4.acc.page = W4.acc.page + 1; API.forceRender(); return; }
    if (act === 'acc-open') { W4.acc.drawer = (W4.acc.drawer === uid) ? '' : uid; API.forceRender(); return; }
    if (act === 'acc-close') { W4.acc.drawer = ''; API.forceRender(); return; }
    if (act === 'copy') {
      var val = el.getAttribute('data-val') || '';
      var okC = copyText(val);
      var old = el.textContent; el.textContent = okC ? '✓ Copied' : '✕ Failed'; el.classList.add('w2Copied');
      setTimeout(function () { try { el.textContent = old; el.classList.remove('w2Copied'); } catch (e) { } }, 1200);
      return;
    }
    if (act === 'sel-clear') { W4.acc.selected = {}; API.forceRender(); return; }
    if (act === 'export-selected-csv') {
      var su = Object.keys(W4.acc.selected).filter(function (x) { return W4.acc.selected[x]; });
      if (!su.length) { toast('Select at least one account', 'warn'); return; }
      var header = ['uid', 'email', 'displayName', 'status', 'role', 'lang', 'streak', 'score', 'lifetimeScore', 'stardust', 'clicks', 'tags', 'badge', 'archived'];
      var rows = su.map(function (x) { var u = (A.data.users || {})[x] || {}; var sv = API.saveOf(x) || {}; return [x, u.email || '', u.displayName || '', u.status || '', API.roleOf(x), API.userLangOf(x), sv.dailyStreak || 0, sv.score || 0, sv.lifetimeScore || 0, sv.stardust || 0, sv.totalManualClicks || 0, tagsOf(u).join(' '), u.badge || '', u.archived === true]; });
      API.downloadCsv('addfn-w2-selected-accounts-' + stampStr() + '.csv', header, rows); toast('Exported ' + rows.length + ' accounts', 'ok'); return;
    }
    if (act === 'export-selected-saves') {
      var su2 = Object.keys(W4.acc.selected).filter(function (x) { return W4.acc.selected[x]; });
      if (!su2.length) { toast('Select at least one account', 'warn'); return; }
      var bundle = { exportedAt: now(), exportedBy: A.user.uid, app: 'Clicker_Game add-function', saves: {} };
      su2.forEach(function (x) { var sv = API.saveOf(x); if (sv) bundle.saves[x] = sv; });
      downloadText('addfn-w2-selected-saves-' + stampStr() + '.json', JSON.stringify(bundle, null, 1)); toast('Exported ' + Object.keys(bundle.saves).length + ' saves', 'ok'); return;
    }
    if (act === 'strike-add') { ev.preventDefault(); guard(function () { return actStrike('add', uid); }); return; }
    if (act === 'strike-sub') { ev.preventDefault(); guard(function () { return actStrike('sub', uid); }); return; }
    if (act === 'strike-clear') { ev.preventDefault(); guard(function () { return actStrike('clear', uid); }); return; }
    if (act === 'esc-notice') { ev.preventDefault(); guard(function () { return actStrike('notice', uid); }); return; }
    if (act === 'esc-timeout') { ev.preventDefault(); guard(function () { return actStrike('timeout', uid); }); return; }
    if (act === 'esc-ban') { ev.preventDefault(); guard(function () { return actStrike('ban', uid); }); return; }
    if (act === 'archive-toggle') {
      var curA = ((A.data.users || {})[uid] || {}).archived === true; var nu = {}; nu['users/' + uid + '/archived'] = !curA; nu['users/' + uid + '/updatedAt'] = now();
      guard(async function () { if (await write('w2.user.archive.' + (!curA ? 'on' : 'off'), nu, { archived: curA }, { archived: !curA }, !curA ? 'Soft-archived' : 'Unarchived', uid)) API.forceRender(); }); return;
    }
    if (act === 'badge-set') { guard(function () { return actBadge(uid, $('w2BadgeInput') ? $('w2BadgeInput').value : ''); }); return; }
    if (act === 'badge-clear') { guard(function () { return actBadge(uid, ''); }); return; }
    if (act === 'badge-preset') { var bv = el.getAttribute('data-badge') || ''; if ($('w2BadgeInput')) $('w2BadgeInput').value = bv; guard(function () { return actBadge(uid, bv); }); return; }
    if (act === 'name-set') { guard(function () { return actName(uid, $('w2NameInput') ? $('w2NameInput').value : ''); }); return; }
    if (act === 'banmsg-set') {
      guard(async function () {
        var patch = { banMessage: String($('w2BanMsg') ? $('w2BanMsg').value : '').trim().slice(0, 300), banReason: String($('w2BanReason') ? $('w2BanReason').value : '').trim().slice(0, 200) };
        if (await writeModeration(uid, patch, 'w2.user.banmsg', 'Ban message set')) API.forceRender();
      }); return;
    }
    if (act === 'specmsg-set') {
      guard(async function () { if (await writeModeration(uid, { spectatorReason: String($('w2SpecMsg') ? $('w2SpecMsg').value : '').trim().slice(0, 200) }, 'w2.user.specmsg', 'Spectator reason set')) API.forceRender(); }); return;
    }
    if (act === 'welcome-set') {
      guard(async function () { if (await writeModeration(uid, { welcomeMessage: String($('w2WelcomeMsg') ? $('w2WelcomeMsg').value : '').trim().slice(0, 300) }, 'w2.user.welcome', 'Welcome message set')) API.forceRender(); }); return;
    }
    if (act === 'ov-set') { guard(function () { return actOverrides(uid, false); }); return; }
    if (act === 'ov-reset') { guard(function () { return actOverrides(uid, true); }); return; }
    if (act === 'trust-set') {
      var tr = $('w2TrustInput') ? $('w2TrustInput').value.trim() : '', sev = $('w2SeveritySel') ? $('w2SeveritySel').value : 'none';
      var patch = { flagSeverity: ['none', 'low', 'medium', 'high', 'critical'].indexOf(sev) >= 0 ? sev : 'none' };
      if (tr !== '') { var tv = Math.min(100, Math.max(0, Math.trunc(Number(tr)))); if (isFinite(tv)) patch.trustScore = tv; }
      guard(async function () { if (await writeModeration(uid, patch, 'w2.user.trust', 'Trust / severity set')) API.forceRender(); }); return;
    }
    if (act === 'profile-card') { playerProfileCard(uid); return; }
    if (act === 'raw-mem-open') {
      var ru = pget('rawlast', ''); if (!ru || !(A.data.users || {})[ru]) { toast('No Raw Editor memory yet', 'warn'); return; }
      A.selectedUid = ru; goSub('rawEditor'); return;
    }

    /* items & logs */
    if (act === 'gift-cap-set') { guard(function () { return runGiftCap(W4.giftUid); }); return; }
    if (act === 'gift-recall-all') { guard(function () { return runGiftCancel(W4.giftUid, '', true); }); return; }
    if (act === 'gift-cancel') { guard(function () { return runGiftCancel(W4.giftUid, el.getAttribute('data-gid') || '', false); }); return; }
    if (act === 'mystery-send') { ev.preventDefault(); guard(runMysterySend); return; }
    if (act === 'mystery-clear') {
      guard(async function () {
        if (await write('w2.mystery.clear', { 'economy/giftDrop/id': '' }, { id: ((A.data.economy || {}).giftDrop || {}).id || '' }, { id: '' }, 'Global Mystery Gift cleared')) { try { localStorage.removeItem('clicker_admin_w2_mystery'); } catch (e) { } API.forceRender(); }
      }); return;
    }
    if (act === 'ci-so-set') {
      var soEl = $('w2So-' + id); var v = Math.trunc(Number(soEl ? soEl.value : 0) || 0); v = Math.min(10000, Math.max(-10000, v));
      guard(async function () { var up = {}; up['customItems/' + id + '/sortOrder'] = v; up['customItems/' + id + '/updatedAt'] = now(); if (await write('w2.item.sortorder', up, { sortOrder: ((A.data.customItems || {})[id] || {}).sortOrder || 0 }, { sortOrder: v }, 'sortOrder set')) API.forceRender(); }); return;
    }
    if (act === 'ci-clone') { guard(function () { return runItemClone(id); }); return; }
    if (act === 'ci-assign-online') { guard(function () { return runItemAssignOnline(id); }); return; }
    if (act === 'ci-unassign-all') { guard(function () { return runItemUnassignAll(id); }); return; }
    if (act === 'ci-secret') {
      var c0 = (A.data.customItems || {})[id] || {}; var nsv = c0.secret !== true;
      guard(async function () { var up = {}; up['customItems/' + id + '/secret'] = nsv; up['customItems/' + id + '/updatedAt'] = now(); if (await write('w2.item.secret', up, { secret: c0.secret === true }, { secret: nsv }, 'Secret flag toggled')) API.forceRender(); }); return;
    }
    if (act === 'log-apply') {
      W4.log.from = $('w2LogFrom') ? $('w2LogFrom').value : ''; W4.log.to = $('w2LogTo') ? $('w2LogTo').value : '';
      W4.log.target = $('w2LogTarget') ? $('w2LogTarget').value.trim() : ''; W4.log.prefix = $('w2LogPrefix') ? $('w2LogPrefix').value.trim() : '';
      W4.log.regex = $('w2LogRegex') ? $('w2LogRegex').value.trim() : ''; W4.log.page = 1;
      var chk = logFiltered(); if (chk.reErr) { toast('Invalid regex: ' + chk.reErr, 'err'); }
      API.forceRender(); return;
    }
    if (act === 'log-reset') { W4.log = { from: '', to: '', target: '', prefix: '', regex: '', page: 1, pageSize: 25, diffKey: '' }; API.forceRender(); return; }
    if (act === 'log-chip') { if ($('w2LogPrefix')) $('w2LogPrefix').value = el.getAttribute('data-action') || ''; W4.log.prefix = el.getAttribute('data-action') || ''; W4.log.page = 1; API.forceRender(); return; }
    if (act === 'log-diff') { W4.log.diffKey = (W4.log.diffKey === id) ? '' : id; API.forceRender(); return; }
    if (act === 'log-diff-copy') {
      var dl = (A.data.adminLogs || {})[W4.log.diffKey]; if (dl) { copyText(JSON.stringify({ before: dl.before, after: dl.after }, null, 1)); toast('Diff JSON copied', 'ok'); } return;
    }
    if (act === 'log-csv') { runLogCsv(); return; }
    if (act === 'audit-print') { printHtmlDoc('Admin Audit Summary', auditSummaryHtml()); return; }
    if (act === 'audit-chain') { var cc = auditChainCheck(); var ao2 = $('w2AuditOut'); if (ao2) ao2.innerHTML = 'Hash chain check: <b>' + cc.valid + '</b> valid · <b>' + cc.invalid + '</b> invalid · ' + cc.missing + ' legacy' + (cc.brokenAt ? ' · first break: <code>' + esc(cc.brokenAt) + '</code>' : ' · no breaks detected'); return; }
    if (act === 'log-prev') { W4.log.page = Math.max(1, W4.log.page - 1); API.forceRender(); return; }
    if (act === 'log-next') { W4.log.page = W4.log.page + 1; API.forceRender(); return; }
    if (act === 'snap-create') { guard(function () { return runSnapCreate(W4.snapUid); }); return; }
    if (act === 'snap-diff') { runSnapDiff(); return; }
    if (act === 'snap-label') {
      var sid = W4.snapA; if (!sid) { toast('No snapshot selected as A', 'warn'); return; }
      var lbl = String($('w2SnapLabel') ? $('w2SnapLabel').value : '').trim().slice(0, 80);
      guard(async function () { if (await write('w2.snapshot.label', { ['saveSnapshots/' + W4.snapUid + '/' + sid + '/label']: lbl }, null, { label: lbl }, 'Snapshot label', W4.snapUid)) API.forceRender(); }); return;
    }
    if (act === 'snap-dl') {
      var s = snapList(W4.snapUid).filter(function (x) { return x._id === id; })[0]; if (!s) return;
      var raw = String(s.data || '');
      downloadText('addfn-snapshot-' + W4.snapUid + '-' + id + '.txt', raw, 'text/plain'); toast('Snapshot downloaded', 'ok'); return;
    }

    /* governance */
    if (act === 'perm-preset') { ev.preventDefault(); guard(function () { return applyPermPreset(el.getAttribute('data-preset')); }); return; }
    if (act === 'sim-run') { ev.preventDefault(); runSim(); return; }
    if (act === 'secret-save') { pset('secretnote', ($('w2SecretNote') ? $('w2SecretNote').value : '').slice(0, 400)); renderNoteBanner(); toast('Secret note saved', 'ok'); return; }
    if (act === 'secret-clear') { pset('secretnote', ''); if ($('w2SecretNote')) $('w2SecretNote').value = ''; renderNoteBanner(); toast('Secret note cleared', 'ok'); return; }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !t.matches) return;
    if (!A.user || A.role !== 'admin') return;
    if (t.matches('[data-w2-col]')) {
      var cols = savedCols(); cols[t.getAttribute('data-w2-col')] = !!t.checked; saveCols(cols); API.forceRender(); return;
    }
    if (t.matches('[data-w2-sel]')) { var su = t.getAttribute('data-w2-sel'); W4.acc.selected[su] = !!t.checked; updateSelInfo(); return; }
    if (t.id === 'w2SelAll') {
      var rows = accFiltered(); rows.forEach(function (u) { W4.acc.selected[u.uid] = !!t.checked; }); API.forceRender(); return;
    }
    if (t.id === 'w2HideArchived') { pset('hide_archived', t.checked ? '1' : '0'); W4.acc.page = 1; API.forceRender(); return; }
    if (t.id === 'w2AccPageSize') { W4.acc.pageSize = Number(t.value) || 10; pset('acc_pagesize', W4.acc.pageSize); W4.acc.page = 1; API.forceRender(); return; }
    if (t.matches('[data-w2-restrict]')) {
      var uid = t.getAttribute('data-uid'); var key = t.getAttribute('data-w2-restrict');
      guard(async function () {
        var um = baseModeration(uid);
        var rs = Object.assign({ disableAutoSave: false, lockShop: false, lockThemes: false, lockExport: false, spectator: false }, um.restrictions || {});
        rs[key] = !!t.checked; um.restrictions = rs;
        var up = {}; up['userModeration/' + uid] = um;
        if (await write('w2.user.restrict.' + key, up, { key: key, on: !t.checked }, { key: key, on: !!t.checked }, 'Restriction ' + key, uid)) API.forceRender();
      }); return;
    }
    if (t.id === 'w2NameFlag') {
      var u2 = t.id === 'w2NameFlag' ? W4.acc.drawer : ''; if (!u2) return;
      guard(async function () { var up = {}; up['users/' + u2 + '/nameFlagged'] = !!t.checked; up['users/' + u2 + '/updatedAt'] = now(); if (await write('w2.user.nameflag', up, null, { nameFlagged: !!t.checked }, 'Name flag', u2)) API.forceRender(); }); return;
    }
    if (t.id === 'w2GiftUid') { W4.giftUid = t.value; API.forceRender(); return; }
    if (t.id === 'w2SnapUid') { W4.snapUid = t.value; W4.snapA = ''; W4.snapB = ''; API.forceRender(); return; }
    if (t.id === 'w2SnapA') { W4.snapA = t.value; return; }
    if (t.id === 'w2SnapB') { W4.snapB = t.value; return; }
    if (t.id === 'w2CiCat') { W4.ci.category = t.value; API.forceRender(); return; }
    if (t.id === 'w2CiRarity') { W4.ci.rarity = t.value; API.forceRender(); return; }
    if (t.id === 'w2CiSort') { W4.ci.sort = t.value; API.forceRender(); return; }
    if (t.matches('[data-w2-bulkpick]')) {
      var pu = t.getAttribute('data-w2-bulkpick'); var pk2 = W4.bulk.picked || (W4.bulk.picked = []);
      var pxi = pk2.indexOf(pu);
      if (t.checked && pxi < 0) pk2.push(pu); else if (!t.checked && pxi >= 0) pk2.splice(pxi, 1);
      W4.dry = null;
      var pcount = $('w2BulkPickCount'); if (pcount) pcount.textContent = '✅ ' + pk2.length + ' picked';
      updateBulkCount();
      var apb = $('w2BulkApply'); if (apb) apb.disabled = true;
      return;
    }
    if (t.id === 'w2BulkScope') { W4.bulk.scope = t.value; W4.dry = null; API.forceRender(); return; }
    if (t.id === 'w2BulkScopeTag') { W4.bulk.scopeTag = t.value; W4.dry = null; API.forceRender(); return; }
    if (t.id === 'w2BulkOp') { W4.bulk.op = t.value; W4.dry = null; API.forceRender(); return; }
    if (t.id === 'w2SoundCue') { pset('soundcue', t.checked ? '1' : '0'); if (t.checked) w2Beep('ok'); return; }
    if (t.id === 'w2DefaultTab') { pset('defaulttab', t.value || ''); toast(t.value ? 'Default admin tab saved' : 'Default tab cleared', 'ok'); return; }
    if (t.id === 'w2DesktopNotif') {
      if (!t.checked) { pset('desktopnotif', '0'); return; }
      if (!('Notification' in window)) { toast('Notifications are not supported in this browser', 'warn'); t.checked = false; return; }
      Notification.requestPermission().then(function (p) { pset('desktopnotif', p === 'granted' ? '1' : '0'); t.checked = (p === 'granted'); toast(p === 'granted' ? 'Desktop notifications enabled' : 'Notification permission not granted', p === 'granted' ? 'ok' : 'warn'); });
      return;
    }
  });
  document.addEventListener('toggle', function (ev) {
    var t = ev.target;
    if (t && t.id === 'w2RawMemCard') pset('rawmemopen', t.open ? '1' : '0');
  }, true);
  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!t || !t.id) return;
    if (t.id === 'w2BulkPickSearch') { W4.bulk.pickSearch = t.value; clearTimeout(W4._pickT); W4._pickT = setTimeout(function () { bulkPickRefreshKeepFocus(); }, 160); return; }
    if (t.id === 'w2AccSearch') { W4.acc.search = t.value; W4.acc.page = 1; clearTimeout(W4._accT); W4._accT = setTimeout(function () { accRefreshKeepFocus('w2AccSearch'); }, 160); return; }
    scheduleDirtyUpdate();
  });

  /* ══════════════════════════════════════════════════════════════════════
     HEADER WIDGETS · NOTE BANNER · DIRTY PILL · MULTI-TAB GUARD · WATCHERS
     ══════════════════════════════════════════════════════════════════════ */
  function injectHeaderBits() {
    try {
      var top = document.querySelector('#adminTop .topRight');
      if (top && !$('w2GuestBtn')) {
        var a = document.createElement('a'); a.id = 'w2GuestBtn'; a.className = 'btn small'; a.href = '../index.html?guest=1'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '👤 Guest view';
        var mp = document.createElement('span'); mp.id = 'w2MultiTabPill'; mp.className = 'chip w2MultiTabPill hidden';
        var dp = document.createElement('span'); dp.id = 'w2DirtyPill'; dp.className = 'chip w2DirtyPill hidden';
        top.insertBefore(dp, top.firstChild); top.insertBefore(mp, dp); top.insertBefore(a, mp);
      }
      var app = $('adminApp');
      if (app && !$('w2NoteBanner')) {
        var nb = document.createElement('div'); nb.id = 'w2NoteBanner'; nb.className = 'w2NoteBanner hidden';
        app.insertBefore(nb, app.firstChild);
      }
    } catch (e) { }
    renderNoteBanner();
  }
  function renderNoteBanner() {
    var nb = $('w2NoteBanner'); if (!nb) return;
    var note = pget('secretnote', '').trim();
    if (!note) { nb.classList.add('hidden'); nb.innerHTML = ''; return; }
    nb.classList.remove('hidden');
    nb.innerHTML = '<span>📌 <b>Admin note:</b> ' + esc(note) + '</span> <button type="button" class="btn tiny" data-w2="note-edit">Edit</button>';
  }
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-w2="note-edit"]') : null;
    if (el) { goSub('w2govern'); }
  });

  /* #94 dirty indicator: count form fields whose current value differs from the rendered default */
  var _dirtyT = null;
  function scheduleDirtyUpdate() { if (_dirtyT) return; _dirtyT = setTimeout(function () { _dirtyT = null; updateDirtyPill(); }, 120); }
  function updateDirtyPill() {
    var pill = $('w2DirtyPill'); if (!pill) return;
    var tc = $('tabContent'); if (!tc) { pill.classList.add('hidden'); return; }
    var n = 0;
    try {
      var els = tc.querySelectorAll('input, select, textarea');
      Array.prototype.forEach.call(els, function (el) {
        if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked !== el.defaultChecked) n++; }
        else if (el.tagName === 'SELECT') { var o = el.options[el.selectedIndex]; if (o && !o.defaultSelected && el.value !== (el.querySelector('option[selected]') ? el.querySelector('option[selected]').value : '')) n++; }
        else if (el.value !== el.defaultValue) n++;
      });
    } catch (e) { }
    if (n > 0) { pill.classList.remove('hidden'); pill.textContent = '● ' + n + ' unsaved field' + (n > 1 ? 's' : ''); }
    else pill.classList.add('hidden');
  }
  document.addEventListener('input', scheduleDirtyUpdate, true);
  document.addEventListener('change', scheduleDirtyUpdate, true);

  /* #97 multi-tab guard */
  function tabHeartbeat() {
    try {
      var key = 'clicker_admin_w2_tabs'; var map = {};
      try { map = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { map = {}; }
      var tnow = now(); map[W4.tabId] = tnow;
      Object.keys(map).forEach(function (k) { if (tnow - map[k] > 7000) delete map[k]; });
      localStorage.setItem(key, JSON.stringify(map));
      var others = Object.keys(map).filter(function (k) { return k !== W4.tabId; }).length;
      var pill = $('w2MultiTabPill'); if (pill) { pill.classList.toggle('hidden', others === 0); pill.textContent = '🪟 ' + (others + 1) + ' admin tabs open'; }
    } catch (e) { }
  }

  /* #100 / #91 pending signups + flags watcher */
  function notifWatch() {
    try {
      if (!A.user || A.role !== 'admin') return;
      var users = usersList(); var pending = users.filter(function (u) { return u.status === 'pending'; }).length;
      var flags = API.computeFlags ? API.computeFlags().length : 0;
      if (W4.lastPending === 0 && W4.lastFlags === 0) { W4.lastPending = pending; W4.lastFlags = flags; return; }
      if (pending > W4.lastPending) {
        w2Beep('alert'); toast('🔔 New signup waiting for approval (' + pending + ' pending)', 'info');
        try { if (pget('desktopnotif', '0') === '1' && 'Notification' in window && Notification.permission === 'granted') new Notification('Clicker_Game — new signup', { body: pending + ' account(s) waiting for approval' }); } catch (e0) { }
      }
      if (flags > W4.lastFlags) {
        w2Beep('alert'); toast('🔔 New anti-cheat flag in the queue (' + flags + ')', 'warn');
        try { if (pget('desktopnotif', '0') === '1' && 'Notification' in window && Notification.permission === 'granted') new Notification('Clicker_Game — new flag', { body: flags + ' flag(s) in the review queue' }); } catch (e1) { }
      }
      W4.lastPending = pending; W4.lastFlags = flags;
    } catch (e) { }
  }

  /* #89 live CPS ticker (cycles through active saves while the governance tab is open) */
  function cpsTicker() {
    try {
      if (API.A.sub !== 'w2govern') return;
      var el = $('w2CpsTicker'); if (!el) return;
      var saves = A.data.saves || {}; var users = A.data.users || {};
      var list = Object.keys(saves).map(function (uid) { var s = saves[uid] || {}; return { uid: uid, name: (users[uid] && users[uid].displayName) || uid, cps: Number(s.peakManualCPS) || 0 }; }).filter(function (x) { return x.cps > 0; }).sort(function (a, b) { return b.cps - a.cps; });
      if (!list.length) { el.textContent = 'no CPS data'; return; }
      W4.tickerAt = (W4.tickerAt + 1) % list.length; var x = list[W4.tickerAt];
      el.textContent = x.name + ' · ' + x.cps.toFixed(1) + ' CPS manual';
    } catch (e) { }
  }

  /* mystery global drop TTL auto-clear (#58) */
  function mysteryTtlTick() {
    try {
      if (!A.user || A.role !== 'admin') return;
      var m = pjson('mystery', null); if (!m || !m.until || now() < m.until) return;
      var gd = (A.data.economy || {}).giftDrop || {};
      if (gd.id === m.id) {
        S.update({ 'economy/giftDrop/id': '' }).then(function () {
          var rec = API.logRec('w2.mystery.expired', 'economy/giftDrop/id', { id: m.id }, { id: '' }, 'Mystery drop TTL expired'); return S.set('adminLogs/' + rec.key, rec.rec);
        }).catch(function () { }).then(function () { try { localStorage.removeItem('clicker_admin_w2_mystery'); } catch (e) { } });
      } else { try { localStorage.removeItem('clicker_admin_w2_mystery'); } catch (e2) { } }
    } catch (e) { }
  }

  /* #90 keyboard nav: j / k move between all admin sub-tabs */
  function allSubIds() { var out = []; API.GROUPS.forEach(function (g) { g.subs.forEach(function (s) { out.push(s[0]); }); }); return out; }
  document.addEventListener('keydown', function (ev) {
    if (!A.user || A.role !== 'admin') return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var tg = ev.target; var tag = tg && tg.tagName || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return;
    if (A.modal) return;
    var k = ev.key;
    if (k !== 'j' && k !== 'k' && k !== 'J' && k !== 'K') return;
    var ids = allSubIds(); var i = ids.indexOf(A.sub); if (i < 0) i = 0;
    var next = k === 'j' || k === 'J' ? Math.min(ids.length - 1, i + 1) : Math.max(0, i - 1);
    if (next === i) return;
    ev.preventDefault(); goSub(ids[next]);
    var btns = document.querySelectorAll('#subTabs [data-sub]');
    Array.prototype.forEach.call(btns, function (b) { if (b.getAttribute('data-sub') === ids[next]) { b.classList.add('w2KbdOn'); try { b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { } } });
  });

  /* after each render: restore transient panels + refresh pills */
  function afterRender() {
    try {
      var sub = API.A.sub;
      /* #218 remember the last Raw Editor target for the one-click memory card */
      if (sub === 'rawEditor' && A.selectedUid && (A.data.users || {})[A.selectedUid]) pset('rawlast', A.selectedUid);
      if (sub === 'w2govern') {
        if (W4.simHtml && $('w2SimOut')) $('w2SimOut').innerHTML = W4.simHtml;
        var dn = $('w2DesktopNotif'); if (dn) dn.checked = pget('desktopnotif', '0') === '1' && 'Notification' in window && Notification.permission === 'granted';
      }
      if (sub === 'w2items') {
        if (W4.snapDiffHtml && $('w2SnapDiff')) $('w2SnapDiff').innerHTML = W4.snapDiffHtml;
        if (W4.snapDiffUid === W4.snapUid) { } else W4.snapDiffHtml = '';
        var eb = $('w2LogError'); var chk = logFiltered(); if (eb && chk.reErr) eb.textContent = 'Invalid regex: ' + chk.reErr;
      }
      updateDirtyPill();
    } catch (e) { }
  }

  var RENDER = { w2bulk: renderW2Bulk, w2accounts: renderW2Accounts, w2items: renderW2Items, w2govern: renderW2Govern };
  if (window.ClickerAdminV3 && window.ClickerAdminV3.render) Object.keys(RENDER).forEach(function (k) { window.ClickerAdminV3.render[k] = RENDER[k]; });
  window.ClickerAdminV4 = { render: RENDER, W4: W4, confirm: w2Confirm, goSub: goSub, afterRender: afterRender, version: '2.0', stampStr: stampStr };

  /* wrap runSim to keep its html across renders */
  var _origRunSim = runSim;
  runSim = function () { var h = _origRunSim(); W4.simHtml = h || (($('w2SimOut') && $('w2SimOut').innerHTML) || ''); return h; };
  var _origSnapDiff = runSnapDiff;
  runSnapDiff = function () { _origSnapDiff(); W4.snapDiffHtml = ($('w2SnapDiff') && $('w2SnapDiff').innerHTML) || ''; W4.snapDiffUid = W4.snapUid; };

  function init() {
    injectHeaderBits();
    /* MutationObserver on #tabContent — runs after every admin render */
    try {
      var tc = $('tabContent');
      if (tc && window.MutationObserver) new MutationObserver(function () { setTimeout(afterRender, 0); }).observe(tc, { childList: true });
    } catch (e) { }
    tabHeartbeat(); setInterval(tabHeartbeat, 2500);
    setInterval(notifWatch, 4000);
    setInterval(cpsTicker, 3000);
    setInterval(mysteryTtlTick, 10000);
    setInterval(function () { if (API.A.sub === 'w2govern' || API.A.sub === 'w2items') { var a = $('w2AuditOut'); if (a && API.A.sub === 'w2items') { var c = auditChainCheck(); a.innerHTML = 'Chain: <b>' + c.valid + '</b> valid · <b>' + c.invalid + '</b> invalid · ' + c.missing + ' legacy' + (c.brokenAt ? ' · first break: ' + esc(c.brokenAt) : ''); } } }, 6000);
    /* #99 default tab preference: only when the console lands on Overview after boot */
    setTimeout(function () {
      try {
        if (W4.defaultTabDone || !A.user || A.role !== 'admin') return;
        W4.defaultTabDone = true;
        var dt0 = pget('defaulttab', ''); if (dt0 && A.sub === 'overview' && allSubIds().indexOf(dt0) >= 0) goSub(dt0);
      } catch (e) { }
    }, 1600);
    /* initial states after first render */
    setTimeout(function () { afterRender(); W4.lastPending = usersList().filter(function (u) { return u.status === 'pending'; }).length; W4.lastFlags = API.computeFlags ? API.computeFlags().length : 0; }, 900);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
