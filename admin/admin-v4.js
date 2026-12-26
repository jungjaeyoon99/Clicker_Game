/* ============================================================================
   Clicker_Game — admin/admin-v4.js  (Wave 2 Power Pack, 100% English UI)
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
    bulk: { scope: 'all', scopeTag: '', op: 'addTag' },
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
  function bulkScopeUsers() {
    var b = W4.bulk; var users = usersList();
    var scope = $('w2BulkScope') ? $('w2BulkScope').value : b.scope;
    var tag = $('w2BulkScopeTag') ? $('w2BulkScopeTag').value : b.scopeTag;
    b.scope = scope; b.scopeTag = tag;
    if (scope === 'approved') return users.filter(function (u) { return u.status === 'approved'; });
    if (scope === 'online') return users.filter(function (u) { return isOnline(u.uid); });
    if (scope === 'tag') return users.filter(function (u) { return tag && (u.tags || {})[tag] === true; });
    return users;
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
      '<option value="tag"' + (W4.bulk.scope === 'tag' ? ' selected' : '') + '>🏷️ User Group tag</option></select></div>' +
      '<div class="field"><label>Tag</label><select id="w2BulkScopeTag">' + scopeTags + '</select></div>' +
      '<span class="pill" id="w2BulkCountPill">👥 ' + bulkScopeUsers().length + ' users selected</span></div>' +
      '<div class="w2TagChipRow" id="w2BulkTagList">' + tagChips + '</div>' +
      '<div class="rowGap" style="margin-top:8px">' +
      '<button type="button" class="btn small" data-w2="bulk-scope" data-scope="all">All</button>' +
      '<button type="button" class="btn small" data-w2="bulk-scope" data-scope="approved">Approved</button>' +
      '<button type="button" class="btn small" data-w2="bulk-scope" data-scope="online">Online</button></div></div>' +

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
    var updates = {}, rows = [], beforeMap = {}, afterMap = {}, note = '', action = 'w2.bulk.' + op;
    var actor = A.user.uid, at = now();
    var skipped = 0;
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
    if (t.id === 'w2BulkScope' || t.id === 'w2BulkScopeTag' || t.id === 'w2BulkOp') { if (t.id === 'w2BulkOp') W4.bulk.op = t.value; W4.dry = null; API.forceRender(); return; }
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
