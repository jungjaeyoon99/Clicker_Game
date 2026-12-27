/* ============================================================================
   Clicker_Game — admin/admin-v3.js  (v1.1.0 feature module, 100% English UI)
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
