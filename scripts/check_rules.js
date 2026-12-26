#!/usr/bin/env node
/* ============================================================================
   Clicker_Game — scripts/check_rules.js
   database.rules.json 정적 린트 + 규칙 엔진(rule_engine.js) 기반 역할별
   (unauth / user / subadmin / admin / adminbypass) 권한 · 커스텀 아이템 노출 ·
   멀티패스(root=before) · 소프트 삭제 · 설정/밸런스 범위 검증.
   실제 Firebase/DB 접근 0.  `node scripts/check_rules.js [--json-out PATH]`
   ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const RE = require('./rule_engine.js');

const RULES_PATH = process.env.CLICKER_RULES_PATH || path.join(__dirname, '..', 'database.rules.json');
const RULES_RAW = fs.readFileSync(RULES_PATH, 'utf8');
const RULES = JSON.parse(RULES_RAW);
const ENGINE = RE.createEngine(RULES);

const NOW = 1790000000000;
const T0 = NOW - 5 * 24 * 3600 * 1000;
const FUT = NOW + 3600 * 1000;
const HASH_FILE = path.join(__dirname, '..', 'js', 'rules-hash.js');

// ── 결과 집계 ───────────────────────────────────────────────────────────────
const results = { passed: 0, failed: 0, groups: {} };
let curGroup = 'static';
function setGroup(g) { curGroup = g; if (!results.groups[g]) results.groups[g] = { pass: 0, fail: 0 }; }
function check(name, cond, extra) {
  if (!results.groups[curGroup]) results.groups[curGroup] = { pass: 0, fail: 0 };
  if (cond) { results.passed++; results.groups[curGroup].pass++; }
  else { results.failed++; results.groups[curGroup].fail++; console.log('  ✗ [' + curGroup + '] ' + name + (extra ? ' :: ' + extra : '')); }
  return !!cond;
}
const clone = (o) => o === undefined ? undefined : JSON.parse(JSON.stringify(o));

// ── 계정/시드 ───────────────────────────────────────────────────────────────
const EMAILS = {
  'uid-admin': 'admin@clicker.test', 'uid-fresh-admin': 'freshadmin@clicker.test', 'uid-sub': 'sub@clicker.test',
  'uid-user': 'user@clicker.test', 'uid-other': 'other@clicker.test', 'uid-pend': 'pend@clicker.test',
  'uid-rej': 'rej@clicker.test', 'uid-banned': 'banned@clicker.test', 'uid-timed': 'timed@clicker.test',
  'uid-new': 'newbie@clicker.test',
};
const UIDS = Object.keys(EMAILS);
function authOf(uid) { return uid ? { uid: uid, token: { email: EMAILS[uid] || (uid + '@clicker.test') } } : null; }

const PERM_KEYS = ['manageItems', 'editEconomy', 'manageUsers', 'editUserValues', 'viewLive', 'reviewFlags',
  'moderateUsers', 'managePermissions', 'viewAuditLogs', 'viewAccessLogs', 'manageTasks', 'viewBackup'];

function defaultPerms(subTrue) {
  const all = (v) => { const o = {}; PERM_KEYS.forEach((k) => { o[k] = v; }); return o; };
  return { admin: all(true), subadmin: all(!!subTrue), user: all(false) };
}

function mkSave(uid, over) {
  const s = {
    version: 1, score: 1234, lifetimeScore: 5000, totalManualClicks: 300,
    manualCPSBase: 12.5, autoCPSBase: 40, personalManualMult: 1, personalAutoMult: 1, personalGlobalMult: 1,
    peakManualCPS: 9.2, peakCPS: 55.5, best10sBurstCPS: 8.4,
    critChanceOverride: 0, critMultOverride: 0, comboPowerOverride: 0, comboDurationOverride: 0,
    feverTimeRemaining: 0, pendingOfflineScore: 0,
    stardust: 42, lifetimeStardust: 150, eventCurrency: 3, currentUniverse: 'home',
    playtimeSeconds: 3600, dailyStreak: 2, lastLoginDate: '2026-12-26', prestiges: 0,
    owned: { stone: 5, knife: 2, bullet: 1 }, customOwned: { 'c-sale': 1 }, epics: { 'first-spark': T0 },
    stardustOwned: { 'dust-collector': 3 },
    upgrades: { resonance: 1, hyperdrive: 0, tap: 2, lens: 0, forge: 0 },
    themes: { equipped: 'default', owned: { default: true } },
    tasks: { 'daily-click-100': { count: 3, lastClaimedAt: T0, claimed: 1 } },
    achievements: { 'first-click': T0 },
    splits: { '1K': 42000 }, runs: { r1: { at: T0, score: 1000, cps: 5.5, mode: 'normal' } },
    giftTree: { cap: 10, gifts: { g1: { from: 'admin', at: T0, opened: false, value: 5, emoji: '🎁' } } },
    customPricing: { 'c-sale': 1 },
    resetCodeHash: '', resetLockUntil: 0,
    settings: { notation: 'short', lowPower: false, sound: 'thock', i18n: 'en', keybind: 'Space', particles: true, haptics: true },
    device: { ua: 'Mozilla/5.0 test', platform: 'web', touch: false },
    meta: { flags: '', clientBuild: '1.0.0' },
    pbScore: 5000, lastActiveAt: NOW - 5000, lastSavedAt: NOW - 5000, updatedAt: NOW - 5000,
    lastClickDelta: 180, ip: '203.0.113.7',
  };
  return Object.assign(s, over || {});
}
function mkUser(uid, over) {
  const email = EMAILS[uid] || (uid + '@clicker.test');
  return Object.assign({
    email: email, displayName: uid.replace('uid-', ''), status: 'approved', createdAt: T0, updatedAt: T0,
    approvedAt: T0 + 10, approvedBy: 'uid-admin',
  }, over || {});
}
function mkMod(over) {
  return Object.assign({
    banned: false, bannedAt: 0, bannedBy: '', banReason: '', banUntil: 0,
    timeoutUntil: 0, timeoutAt: 0, timeoutBy: '', timeoutReason: '',
    shadowBan: false, giftLocked: false, socialLocked: false,
    restrictions: { disableAutoSave: false, lockShop: false, lockThemes: false, lockExport: false, spectator: false },
    updatedAt: T0, updatedBy: 'uid-admin',
  }, over || {});
}
function mkCustom(id, mode, over) {
  return Object.assign({
    id: id, name: 'Admin ' + id, emoji: '🌟', description: 'Custom admin item', rarity: 'epic', mode: mode,
    manualCpsFlat: 50, manualCpsPct: 10, autoCpsFlat: 0, autoCpsPct: 25, cost: 5000, scale: 1.5, maxOwned: 25,
    createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false,
  }, over || {});
}
function mkLog(id, over) {
  return Object.assign({
    id: id, at: NOW - 1000, action: 'settings.update', actorUid: 'uid-admin', actorEmail: EMAILS['uid-admin'],
    actorRole: 'admin', target: 'settings/saveIntervalSec', before: JSON.stringify({ saveIntervalSec: 60 }),
    after: JSON.stringify({ saveIntervalSec: 30 }), deleted: false,
  }, over || {});
}
function mkAcc(id, over) {
  return Object.assign({
    id: id, at: NOW - 1000, type: 'login', actorUid: 'uid-user', actorEmail: EMAILS['uid-user'], actorRole: 'user',
    detail: 'sign-in', ip: '203.0.113.7', device: 'web', deleted: false,
  }, over || {});
}
function mkSettings(over) {
  return Object.assign({
    saveIntervalSec: 60, maintenanceMode: false, maintenanceMessage: '', freezeClicking: false, freezeLeaderboards: false,
    noticeBanner: '', noticeBannerEnabled: false, autoApproveSignup: false, lowPowerDefault: false, version: 1,
    updatedAt: T0, updatedBy: 'uid-admin',
  }, over || {});
}
function mkEconomy(over) {
  return Object.assign({
    globalManualMult: 1, globalAutoMult: 1, globalStardustMult: 1, globalEventMult: 1,
    multiplierExpiresAt: 0, feverUntil: 0, feverMult: 2, updatedAt: T0, updatedBy: 'uid-admin',
    events: { candyComet: true, goldenHour: false, bossRush: false, giftDrop: false, eventStartUtc: '2026-12-20T00:00:00Z', eventEndUtc: '2027-01-05T00:00:00Z' },
    themeBonus: { nebula: 0.2, christmas: 0.15 },
    catalogOverrides: { stone: { cost: 10, scale: 1.1, cps: 0.1, hidden: false, disabled: false } },
    tierLocks: { stone: false },
    giftDrop: { id: 'drop-1', value: 10, at: T0, emoji: '🎁', from: 'admin' },
    anticheat: { maxCps: 40, maxBurst: 60, autoFlag: true, autoQuarantine: false },
  }, over || {});
}
function mkSnapshot(id, over) {
  return Object.assign({ id: id, reason: 'soft-reset', createdAt: T0, createdBy: 'uid-admin', data: JSON.stringify(mkSave('uid-user')), deleted: false }, over || {});
}

function mkBoard(uid, over) {
  return Object.assign({
    uid: uid, name: uid.replace('uid-', ''), score: 5000, lifetimeScore: 5000, manualCPS: 12.5, autoCPS: 40,
    stardust: 42, updatedAt: T0, hidden: false, dq: false, pinned: false, flagged: false,
  }, over || {});
}

function buildSeed() {
  const roles = { 'uid-admin': 'admin', 'uid-fresh-admin': 'admin', 'uid-sub': 'subadmin' };
  ['uid-user', 'uid-other', 'uid-pend', 'uid-rej', 'uid-banned', 'uid-timed'].forEach((u) => { roles[u] = 'user'; });
  const users = {};
  UIDS.filter((u) => u !== 'uid-new' && u !== 'uid-fresh-admin').forEach((u) => {
    users[u] = mkUser(u, { status: u === 'uid-pend' ? 'pending' : (u === 'uid-rej' ? 'rejected' : 'approved') });
  });
  const emailIndex = {};
  UIDS.filter((u) => users[u]).forEach((u) => { emailIndex[EMAILS[u].toLowerCase().replace(/\./g, ',')] = { uid: u, email: EMAILS[u], createdAt: T0 }; });
  const saves = {
    'uid-user': mkSave('uid-user'),
    'uid-other': mkSave('uid-other', { score: 4000, lifetimeScore: 4000 }),
    'uid-admin': mkSave('uid-admin', { score: 99999, lifetimeScore: 99999 }),
  };
  const customItems = {
    'c-draft': mkCustom('c-draft', 'draft', { name: 'Secret Draft' }),
    'c-sale': mkCustom('c-sale', 'sale'),
    'c-assigned': mkCustom('c-assigned', 'assigned', { name: 'VIP Gift' }),
  };
  const customItemIndex = {
    'c-sale': { mode: 'sale', at: T0, deleted: false },
    'c-assigned': { mode: 'assigned', at: T0, deleted: false },
  };
  return {
    roles: roles,
    permissions: defaultPerms(false),
    users: users,
    emailIndex: emailIndex,
    saves: saves,
    customItems: customItems,
    customItemIndex: customItemIndex,
    userCustomItems: { 'uid-user': { 'c-assigned': { itemId: 'c-assigned', count: 1, grantedBy: 'uid-admin', grantedAt: T0, source: 'assign', deleted: false } } },
    userItems: { 'uid-user': { 'regular_stone': { itemId: 'regular_stone', kind: 'regular', count: 5, updatedAt: T0, updatedBy: 'uid-admin', deleted: false } } },
    settings: mkSettings(),
    economy: mkEconomy(),
    macros: { 'm-1': { id: 'm-1', name: 'Weekend ×2', description: 'x2 weekend preset', data: JSON.stringify({ globalAutoMult: 2 }), createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false } },
    scheduledJobs: { 'job-1': { id: 'job-1', kind: 'fever', at: FUT + 60000, payload: JSON.stringify({ minutes: 5, mult: 2 }), status: 'pending', createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false } },
    customTasks: { 'task-admin-1': { id: 'task-admin-1', name: 'Admin Challenge', description: 'Reach 1M', icon: '🏁', kind: 'custom', target: 1000000, rewardType: 'score', rewardValue: 10000, active: true, updatedAt: T0, updatedBy: 'uid-admin', deleted: false } },
    userDirectives: { 'uid-user': { directive: 'toast', message: 'Hello from admin', at: T0, issuedBy: 'uid-admin', consumed: false } },
    adminLogs: { 'log-1': mkLog('log-1') },
    accessLogs: { 'acc-1': mkAcc('acc-1') },
    userModeration: {
      'uid-user': mkMod(),
      'uid-banned': mkMod({ banned: true, bannedAt: T0, bannedBy: 'uid-admin', banReason: 'test ban' }),
      'uid-timed': mkMod({ timeoutUntil: FUT, timeoutAt: T0, timeoutBy: 'uid-admin', timeoutReason: 'cool down' }),
    },
    ipBans: { '203-0-113-7': { ip: '203.0.113.7', banned: true, until: 0, reason: 'abuse', at: T0, by: 'uid-admin', deleted: false } },
    adminMemo: { 'uid-user': { text: 'watch this one', updatedAt: T0, updatedBy: 'uid-admin', deleted: false } },
    saveSnapshots: { 'uid-user': { 's1': mkSnapshot('s1') } },
    leaderboard: { 'uid-user': mkBoard('uid-user'), 'uid-other': mkBoard('uid-other', { score: 4000, lifetimeScore: 4000 }) },
  };
}

// ── 규칙 평가 헬퍼 ──────────────────────────────────────────────────────────
function canRead(uid, p, root) {
  return ENGINE.canRead(p, { auth: authOf(uid), root: root || SEED, now: NOW });
}
function canWrite(uid, p, val, root) {
  return ENGINE.checkWrite(p, val === undefined ? null : val, { auth: authOf(uid), root: root || SEED, now: NOW });
}
function multiWrite(uid, entries, root) {
  root = root || SEED;
  let post = clone(root);
  entries.forEach(([p, v]) => { post = RE.setAtPath(post, p, v); });
  const errs = [];
  for (const [p, v] of entries) {
    const r = ENGINE.checkWrite(p, v === undefined ? null : v, { auth: authOf(uid), root: root, postRoot: post, now: NOW });
    if (!r.allowed) errs.push(p + ':' + r.code + ':' + (r.path || ''));
  }
  return { allowed: errs.length === 0, post: post, errs: errs };
}
function setPath(root, p, v) { return RE.setAtPath(root, p, v); }
const allowRead = (uid, p, label) => check('ALLOW read  ' + (label || p), canRead(uid, p), 'expected allow');
const denyRead = (uid, p, label) => check('DENY  read  ' + (label || p), !canRead(uid, p), 'expected deny');
const allowWrite = (uid, p, v, label, root) => { const r = canWrite(uid, p, v, root); return check('ALLOW write ' + (label || p), r.allowed, r.code + ' @ ' + r.path); };
const denyWrite = (uid, p, v, label, root) => { const r = canWrite(uid, p, v, root); return check('DENY  write ' + (label || p), !r.allowed, 'unexpected allow'); };

// ── static ──────────────────────────────────────────────────────────────────
function staticLint() {
  setGroup('static');
  const bytes = Buffer.byteLength(RULES_RAW, 'utf8');
  check('database.rules.json < 256 KiB (' + bytes + ' bytes)', bytes < 256 * 1024);
  check('top-level "rules" object exists', RULES && RULES.rules && typeof RULES.rules === 'object');

  // 1) 중복 $wildcard 형제 금지
  let dupWild = 0, trueWrites = [], writeCount = 0, readCount = 0, exprCount = 0;
  const regexFlagBad = [];
  const badMethods = [];
  const ALLOWED_METHODS = new Set(['val', 'exists', 'child', 'parent', 'hasChild', 'hasChildren', 'numChildren',
    'isNumber', 'isString', 'isBoolean', 'matches', 'beginsWith', 'endsWith', 'contains', 'replace',
    'toLowerCase', 'toUpperCase', 'trim', 'length']);
  const RX_OK = new Set(['val', 'exists', 'child', 'parent', 'hasChild', 'hasChildren', 'numChildren', 'isNumber', 'isString', 'isBoolean']);
  (function walk(node, p) {
    if (!node || typeof node !== 'object') return;
    const wild = Object.keys(node).filter((k) => k[0] === '$');
    if (wild.length > 1) { dupWild++; console.log('  dup wildcard at', p, wild); }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (k === '.write') {
        writeCount++;
        if (v === true) trueWrites.push(p);
        if (typeof v === 'string') {
          const fn = RE.compileExpression(v, []);
          if (fn.__compileError) check('compile .write @ ' + p, false, fn.__compileError.message);
        }
      } else if (k === '.read') {
        readCount++;
        if (typeof v === 'string') { const fn = RE.compileExpression(v, []); if (fn.__compileError) check('compile .read @ ' + p, false, fn.__compileError.message); }
      } else if (k === '.validate') {
        if (typeof v === 'string') { const fn = RE.compileExpression(v, []); if (fn.__compileError) check('compile .validate @ ' + p, false, fn.__compileError.message); }
      } else if (k[0] !== '.') walk(v, p + '/' + k);
    }
  })(RULES.rules, '');
  check('no duplicate $wildcard siblings in any rule node', dupWild === 0, dupWild + ' found');
  check('zero literal `.write: true` anywhere (every write is an explicit expression)', trueWrites.length === 0, JSON.stringify(trueWrites));

  // 2) 모든 표현식: 정규식 플래그는 i 만, 허용된 메서드만
  (function walk(node, p) {
    if (!node || typeof node !== 'object') return;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if ((k === '.read' || k === '.write' || k === '.validate') && typeof v === 'string') {
        exprCount++;
        let inStr = null;
        for (let i = 0; i < v.length; i++) {
          const c = v[i];
          if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
          if (c === "'" || c === '"') { inStr = c; continue; }
          if (c === '/' && v[i - 1] !== '(' && v[i - 1] !== '=' ) {
            // regex literal candidate: find closing / then flags
            let j = i + 1, ok = false;
            while (j < v.length) { if (v[j] === '\\') { j += 2; continue; } if (v[j] === '/') { ok = true; break; } j++; }
            if (ok) {
              let f = j + 1, flags = '';
              while (f < v.length && /[a-z]/i.test(v[f])) { flags += v[f]; f++; }
              if (flags && !/^i?$/.test(flags)) regexFlagBad.push(p + ' ' + k + ' /' + v.slice(i + 1, j) + '/' + flags);
              i = f - 1; continue;
            }
          }
          if (/[A-Za-z_$]/.test(c)) {
            let j = i; while (j < v.length && /[A-Za-z0-9_$]/.test(v[j])) j++;
            const ident = v.slice(i, j);
            if (v[j] === '(' && !['if', 'true', 'false', 'null', 'matches'].includes(ident)) {
              const prev = v.slice(Math.max(0, i - 12), i).trimEnd();
              if (!prev.endsWith('.') || true) {
                // method call: previous non-space char must be '.'
                if (v[i - 1] !== '.') badMethods.push(p + ' ' + ident + '()');
                else if (!ALLOWED_METHODS.has(ident)) badMethods.push(p + ' .' + ident + '()');
              }
            }
            i = j - 1;
          }
        }
      } else if (k[0] !== '.') walk(v, p + '/' + k);
    }
  })(RULES.rules, '');
  check('regex flags only "i" (RTDB restriction) — ' + exprCount + ' expressions scanned', regexFlagBad.length === 0, JSON.stringify(regexFlagBad.slice(0, 5)));
  check('only valid Firebase RTDB rule methods used', badMethods.length === 0, JSON.stringify(badMethods.slice(0, 5)));

  // 3) roles 는 Console 전용
  check('roles/$uid .write === false (Console only)', RULES.rules.roles && RULES.rules.roles.$uid && RULES.rules.roles.$uid['.write'] === false);
  check('root .read is ADMIN-only (no public read)', /roles/.test(RULES.rules['.read']) && /'admin'/.test(RULES.rules['.read']));

  // 4) 해시 파일 일치
  try {
    const hashSrc = fs.readFileSync(HASH_FILE, 'utf8');
    const m = hashSrc.match(/CLICKER_RULES_SHA256\s*=\s*'([0-9a-f]{64})'/);
    const actual = crypto.createHash('sha256').update(RULES_RAW, 'utf8').digest('hex');
    check('js/rules-hash.js SHA-256 matches database.rules.json (' + actual.slice(0, 12) + '…)', !!m && m[1] === actual);
    const sm = hashSrc.match(/CLICKER_RULES_SIZE\s*=\s*(\d+)/);
    check('js/rules-hash.js size matches bytes (' + bytes + ')', !!sm && Number(sm[1]) === bytes);
  } catch (e) { check('js/rules-hash.js readable', false, e.message); }

  // 5) 관리자 전용 경로 목록이 모두 존재하고 ADMIN 조건을 포함
  ['customItems', 'settings', 'economy', 'macros', 'scheduledJobs', 'adminLogs', 'accessLogs', 'userModeration',
    'ipBans', 'permissions', 'adminMemo', 'saveSnapshots', 'userItems', 'userCustomItems', 'customTasks', 'userDirectives', 'customItemIndex', 'leaderboard', 'saves', 'users', 'roles', 'emailIndex']
    .forEach((k) => check('top-level path exists: ' + k, !!RULES.rules[k]));
  ['customItems', 'settings', 'economy', 'macros', 'scheduledJobs', 'adminLogs', 'accessLogs', 'userModeration',
    'ipBans', 'permissions', 'adminMemo', 'saveSnapshots', 'customTasks', 'userDirectives', 'customItemIndex']
    .forEach((k) => {
      const s = JSON.stringify(RULES.rules[k]);
      check('ADMIN bypass string present under ' + k, /root\.child\('roles'\)\.child\(auth\.uid\)\.val\(\) === 'admin'/.test(s));
    });
}

// ── unauth ──────────────────────────────────────────────────────────────────
function testUnauth() {
  setGroup('unauth');
  ['saves/uid-user', 'users/uid-user', 'customItems/c-sale', 'customItemIndex', 'settings', 'economy',
    'leaderboard/uid-user', 'adminLogs/log-1', 'accessLogs/acc-1', 'roles/uid-user', 'customTasks/task-admin-1',
    'userCustomItems/uid-user', 'userModeration/uid-user', 'permissions', 'adminMemo/uid-user', 'ipBans/203-0-113-7',
    'saveSnapshots/uid-user/s1', 'macros/m-1', 'scheduledJobs/job-1', 'userItems/uid-user', 'userDirectives/uid-user', 'emailIndex']
    .forEach((p) => denyRead(null, p));
  denyWrite(null, 'saves/uid-user', mkSave('uid-user'));
  denyWrite(null, 'leaderboard/uid-user', mkBoard('uid-user'));
  denyWrite(null, 'accessLogs/acc-x', mkAcc('acc-x', { actorUid: 'anon', actorEmail: 'x@x.test' }));
  denyWrite(null, 'users/uid-new', mkUser('uid-new', { status: 'pending' }));
  denyWrite(null, 'customItems/c-x', mkCustom('c-x', 'sale'));
  denyWrite(null, 'settings', mkSettings({ saveIntervalSec: 30 }));
  denyWrite(null, 'economy', mkEconomy());
  denyWrite(null, 'customItemIndex/c-x', { mode: 'sale', at: NOW, deleted: false });
  denyWrite(null, 'userModeration/uid-user', mkMod({ shadowBan: true }));
  denyWrite(null, 'adminLogs/log-2', mkLog('log-2'));
  denyWrite(null, 'roles/uid-user', 'admin');
}

// ── user ────────────────────────────────────────────────────────────────────
function testUser() {
  setGroup('user');
  const U = 'uid-user';
  // reads
  ['saves/uid-user', 'users/uid-user', 'roles/uid-user', 'settings', 'economy', 'customItemIndex', 'customItemIndex/c-sale',
    'customTasks/task-admin-1', 'leaderboard/uid-user', 'leaderboard/uid-other', 'customItems/c-sale', 'customItems/c-assigned',
    'userCustomItems/uid-user', 'userCustomItems/uid-user/c-assigned', 'userModeration/uid-user', 'userDirectives/uid-user',
    'userItems/uid-user'].forEach((p) => allowRead(U, p));
  denyRead(U, 'emailIndex/' + EMAILS[U].toLowerCase().replace(/\./g, ','), 'emailIndex (own email key, admin only)');
  ['saves/uid-other', 'saves/uid-admin', 'users/uid-other', 'roles/uid-other', 'customItems/c-draft', 'userCustomItems/uid-other',
    'userModeration/uid-other', 'adminLogs', 'adminLogs/log-1', 'accessLogs', 'accessLogs/acc-1', 'permissions', 'adminMemo/uid-user',
    'saveSnapshots/uid-user/s1', 'ipBans/203-0-113-7', 'macros/m-1', 'scheduledJobs/job-1', 'userItems/uid-other',
    'userDirectives/uid-other', 'emailIndex/' + EMAILS['uid-other'].toLowerCase().replace(/\./g, ',')].forEach((p) => denyRead(U, p));
  // draft hidden even by direct key; assigned item not granted to other
  denyRead('uid-other', 'customItems/c-assigned');
  denyRead('uid-other', 'customItems/c-draft');
  allowRead('uid-other', 'customItems/c-sale');

  // own save write
  allowWrite(U, 'saves/uid-user', mkSave(U, { score: 2000, lifetimeScore: 6000 }));
  allowWrite(U, 'saves/uid-user', mkSave(U, { score: 3000, lifetimeScore: 90000, customOwned: { 'c-sale': 3 }, owned: { stone: 50 } }), 'with sale custom item purchase + owned counts');
  // writes denied
  denyWrite(U, 'saves/uid-other', mkSave('uid-other'));
  denyWrite(U, 'saves/uid-admin', mkSave('uid-admin'));
  denyWrite(U, 'leaderboard/uid-other', mkBoard('uid-other'));
  denyWrite(U, 'settings', mkSettings({ saveIntervalSec: 30 }));
  denyWrite(U, 'economy', mkEconomy({ globalAutoMult: 100 }));
  denyWrite(U, 'customItems/c-draft', mkCustom('c-draft', 'sale'));
  denyWrite(U, 'customItems/c-new', mkCustom('c-new', 'sale'));
  denyWrite(U, 'customItemIndex/c-new', { mode: 'sale', at: NOW, deleted: false });
  denyWrite(U, 'userCustomItems/uid-user/c-sale', { itemId: 'c-sale', count: 1, grantedBy: U, grantedAt: NOW, source: 'assign', deleted: false });
  denyWrite(U, 'userItems/uid-user/regular_x', { itemId: 'regular_x', kind: 'regular', count: 99, updatedAt: NOW, updatedBy: U, deleted: false });
  denyWrite(U, 'userModeration/uid-user', mkMod({ shadowBan: true }));
  denyWrite(U, 'adminMemo/uid-user', { text: 'hack', updatedAt: NOW, updatedBy: U, deleted: false });
  denyWrite(U, 'saveSnapshots/uid-user/s2', mkSnapshot('s2'));
  denyWrite(U, 'macros/m-2', { id: 'm-2', name: 'x', description: '', data: '{}', createdAt: NOW, createdBy: U, updatedAt: NOW, deleted: false });
  denyWrite(U, 'scheduledJobs/job-2', { id: 'job-2', kind: 'fever', at: NOW, payload: '{}', status: 'pending', createdAt: NOW, createdBy: U, updatedAt: NOW, deleted: false });
  denyWrite(U, 'customTasks/task-x', { id: 'task-x', name: 'x', description: '', icon: '🏁', kind: 'custom', target: 1, rewardType: 'score', rewardValue: 1, active: true, updatedAt: NOW, updatedBy: U, deleted: false });
  denyWrite(U, 'customTasks/task-admin-1', { id: 'task-admin-1', name: 'Admin Challenge', description: 'Reach 1M', icon: '🏁', kind: 'custom', target: 1, rewardType: 'score', rewardValue: 999999, active: true, updatedAt: NOW, updatedBy: U, deleted: false });
  denyWrite(U, 'permissions', defaultPerms(true));
  denyWrite(U, 'permissions/subadmin/viewAuditLogs', true);
  denyWrite(U, 'roles/uid-user', 'admin');
  denyWrite(U, 'ipBans/203-0-113-7', { ip: '203.0.113.7', banned: false, until: 0, reason: '', at: NOW, by: U, deleted: false });
  denyWrite(U, 'users/uid-other', mkUser('uid-other', { displayName: 'pwned' }));
  denyWrite(U, 'emailIndex/' + EMAILS['uid-other'].toLowerCase().replace(/\./g, ',') + 'x', { uid: U, email: EMAILS['uid-other'] + 'x', createdAt: NOW });
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { hidden: true }), 'self-hide leaderboard');
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { dq: true }), 'self-dq');
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { pinned: true }), 'self-pin');
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { flagged: true }), 'self-flag');
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { score: 999999, lifetimeScore: 999999 }), 'score above own save');
  // leaderboard own OK within save lifetime (5000)
  allowWrite(U, 'leaderboard/uid-user', mkBoard(U, { score: 5000, lifetimeScore: 5000, updatedAt: NOW }));
  denyWrite(U, 'leaderboard/uid-user', mkBoard('uid-other', { name: 'other' }), 'leaderboard with other uid');
  // accessLogs append own
  allowWrite(U, 'accessLogs/acc-user-1', mkAcc('acc-user-1', { id: 'acc-user-1', type: 'login', at: NOW }));
  allowWrite(U, 'accessLogs/acc-user-2', mkAcc('acc-user-2', { id: 'acc-user-2', type: 'save', at: NOW }));
  denyWrite(U, 'accessLogs/acc-user-3', mkAcc('acc-user-3', { id: 'acc-user-3', actorUid: 'uid-other', actorEmail: EMAILS['uid-other'] }), 'spoof actor');
  denyWrite(U, 'accessLogs/acc-user-4', mkAcc('acc-user-4', { id: 'acc-user-4', type: 'admin.action' }), 'admin log type from user');
  denyWrite(U, 'accessLogs/acc-user-5', mkAcc('acc-user-5', { id: 'acc-user-5', actorRole: 'admin' }), 'spoof role');
  denyWrite(U, 'accessLogs/acc-1', mkAcc('acc-1'), 'overwrite existing log');
  // userDirectives consumed flip allowed, altering denied
  allowWrite(U, 'userDirectives/uid-user', { directive: 'toast', message: 'Hello from admin', at: T0, issuedBy: 'uid-admin', consumed: true }, 'mark directive consumed');
  denyWrite(U, 'userDirectives/uid-user', { directive: 'toast', message: 'hacked', at: T0, issuedBy: 'uid-admin', consumed: true }, 'rewrite directive message');
  denyWrite(U, 'userDirectives/uid-other', { directive: 'golden', message: '', at: NOW, issuedBy: 'uid-admin', consumed: true });

  // signup flow: uid-new (no profile, no roles entry)
  const N = 'uid-new';
  const newProfile = { email: EMAILS[N], displayName: 'newbie', status: 'pending', createdAt: NOW, updatedAt: NOW };
  allowWrite(N, 'users/uid-new', newProfile, 'signup create pending');
  allowWrite(N, 'emailIndex/' + EMAILS[N].toLowerCase().replace(/\./g, ',') + '', { uid: N, email: EMAILS[N], createdAt: NOW }, 'signup email index');
  allowWrite(N, 'accessLogs/acc-new-1', mkAcc('acc-new-1', { id: 'acc-new-1', at: NOW, type: 'signup', actorUid: N, actorEmail: EMAILS[N], actorRole: 'user' }), 'signup log');
  denyWrite(N, 'users/uid-new', Object.assign({}, newProfile, { status: 'approved' }), 'self-approve pending without autoApprove');
  denyWrite(N, 'users/uid-new', Object.assign({}, newProfile, { email: EMAILS['uid-user'] }), 'email spoof');
  denyWrite(N, 'users/uid-other', Object.assign({}, newProfile, { email: EMAILS['uid-other'] }), 'someone else profile');
  denyWrite(N, 'users/uid-new', Object.assign({}, newProfile, { status: 'pending', deleted: true }));
  denyWrite(N, 'saves/uid-new', mkSave(N), 'pending user cannot save');
  denyWrite(N, 'leaderboard/uid-new', mkBoard(N), 'pending user cannot leaderboard');

  // autoApproveSignup true → approved allowed at create
  const seedAuto = clone(SEED); seedAuto.settings.autoApproveSignup = true;
  allowWrite(N, 'users/uid-new', Object.assign({}, newProfile, { status: 'approved', approvedAt: NOW, selfApproved: true }), 'autoApprove signup → approved', seedAuto);
  denyWrite(N, 'users/uid-new', Object.assign({}, newProfile, { status: 'rejected' }), 'autoApprove cannot self-reject', seedAuto);
  // profile update self
  allowWrite(U, 'users/uid-user', mkUser(U, { displayName: 'Jaeyun', lastLoginAt: NOW }), 'update own displayName');
  denyWrite(U, 'users/uid-user', mkUser(U, { status: 'rejected' }), 'self status change');
  denyWrite(U, 'users/uid-user', mkUser(U, { email: 'x@y.test' }), 'self email change');
  denyWrite(U, 'users/uid-user', mkUser(U, { deleted: true }), 'self soft delete');
  denyWrite(U, 'users/uid-user', mkUser(U, { role: 'admin' }), 'unknown field role');
  allowWrite(U, 'users/uid-user', { ...mkUser(U), approvedBy: 'uid-admin' }, 'profile keeps approvedBy (admin-set field)');

  // pending/rejected/banned/timed-out saves denied
  denyWrite('uid-pend', 'saves/uid-pend', mkSave('uid-pend'));
  denyWrite('uid-rej', 'saves/uid-rej', mkSave('uid-rej'));
  denyWrite('uid-banned', 'saves/uid-banned', mkSave('uid-banned'));
  denyWrite('uid-timed', 'saves/uid-timed', mkSave('uid-timed'));
}

// ── subadmin ────────────────────────────────────────────────────────────────
function testSubadmin() {
  setGroup('subadmin');
  const S = 'uid-sub';
  const seedAllTrue = clone(SEED); seedAllTrue.permissions = defaultPerms(true);
  allowRead(S, 'saves/uid-sub', 'own save (empty)');
  allowRead(S, 'settings');
  allowRead(S, 'economy');
  allowRead(S, 'leaderboard/uid-user');
  allowRead(S, 'customItems/c-sale');
  ['saves/uid-user', 'saves/uid-other', 'users/uid-user', 'customItems/c-draft', 'adminLogs', 'accessLogs', 'permissions',
    'adminMemo/uid-user', 'saveSnapshots/uid-user/s1', 'ipBans/203-0-113-7', 'macros/m-1', 'scheduledJobs/job-1',
    'userCustomItems/uid-user', 'userItems/uid-user', 'userModeration/uid-user', 'userDirectives/uid-user', 'roles/uid-other']
    .forEach((p) => { denyRead(S, p, 'perm-all-true ' + p, seedAllTrue); });
  denyWrite(S, 'settings', mkSettings({ saveIntervalSec: 30 }), 'settings', seedAllTrue);
  denyWrite(S, 'economy', mkEconomy({ globalAutoMult: 100 }), 'economy', seedAllTrue);
  denyWrite(S, 'customItems/c-x', mkCustom('c-x', 'sale'), 'custom item', seedAllTrue);
  denyWrite(S, 'customItemIndex/c-x', { mode: 'sale', at: NOW, deleted: false }, 'index', seedAllTrue);
  denyWrite(S, 'userCustomItems/uid-user/c-sale', { itemId: 'c-sale', count: 5, grantedBy: S, grantedAt: NOW, source: 'assign', deleted: false }, 'assign', seedAllTrue);
  denyWrite(S, 'saves/uid-user', mkSave('uid-user', { score: 999999 }), 'other save', seedAllTrue);
  const seedNoSubProfile = clone(seedAllTrue); delete seedNoSubProfile.users['uid-sub'];
  denyWrite(S, 'saves/uid-sub', mkSave('uid-sub'), 'own save (no approved profile)', seedNoSubProfile);
  denyWrite(S, 'users/uid-pend', mkUser('uid-pend', { status: 'approved' }), 'approve signup', seedAllTrue);
  denyWrite(S, 'permissions', defaultPerms(false), 'permissions', seedAllTrue);
  denyWrite(S, 'permissions/subadmin/viewAuditLogs', false, 'permission leaf', seedAllTrue);
  denyWrite(S, 'adminLogs/log-2', mkLog('log-2', { actorUid: S, actorRole: 'subadmin' }), 'append log', seedAllTrue);
  denyWrite(S, 'accessLogs/acc-s-1', mkAcc('acc-s-1', { id: 'acc-s-1', type: 'admin.ban', actorUid: S, actorEmail: EMAILS[S], actorRole: 'subadmin' }), 'admin-type access log', seedAllTrue);
  allowWrite(S, 'accessLogs/acc-s-2', mkAcc('acc-s-2', { id: 'acc-s-2', type: 'login', actorUid: S, actorEmail: EMAILS[S], actorRole: 'subadmin', at: NOW }), 'subadmin own login log', seedAllTrue);
  denyWrite(S, 'leaderboard/uid-user', mkBoard('uid-user', { hidden: true }), 'leaderboard hide', seedAllTrue);
  denyWrite(S, 'roles/uid-sub', 'admin', 'role escalation', seedAllTrue);
  denyWrite(S, 'userDirectives/uid-user', { directive: 'toast', message: 'x', at: NOW, issuedBy: S, consumed: false }, 'directive', seedAllTrue);
  denyWrite(S, 'macros/m-1', { id: 'm-1', name: 'x', description: '', data: '{}', createdAt: NOW, createdBy: S, updatedAt: NOW, deleted: true }, 'macro', seedAllTrue);
  // subadmin with all-true matrix behaves like a normal user for own stuff
  const seedSubUser = clone(seedAllTrue);
  seedSubUser.roles['uid-sub'] = 'user'; // approved as subadmin → profile status approved in below
  const seedWithSubProfile = clone(seedAllTrue); seedWithSubProfile.users['uid-sub'] = mkUser('uid-sub');
  seedWithSubProfile.saves['uid-sub'] = null; delete seedWithSubProfile.saves['uid-sub'];
  allowWrite(S, 'saves/uid-sub', mkSave('uid-sub'), 'approved subadmin own save', seedWithSubProfile);
}

// ── admin ───────────────────────────────────────────────────────────────────
function testAdmin() {
  setGroup('admin');
  const A = 'uid-admin';
  // reads across the board
  ['saves/uid-user', 'saves/uid-other', 'users', 'users/uid-pend', 'roles/uid-sub', 'emailIndex', 'permissions',
    'customItems/c-draft', 'customItems/c-sale', 'customItemIndex', 'userCustomItems/uid-user', 'userItems/uid-user',
    'settings', 'economy', 'macros/m-1', 'scheduledJobs/job-1', 'adminLogs', 'adminLogs/log-1', 'accessLogs', 'accessLogs/acc-1',
    'userModeration/uid-user', 'ipBans', 'adminMemo/uid-user', 'saveSnapshots/uid-user/s1', 'leaderboard', 'customTasks',
    'userDirectives/uid-user', 'emailIndex/' + EMAILS['uid-user'].toLowerCase().replace(/\./g, ',')].forEach((p) => allowRead(A, p));

  // writes
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 30, updatedAt: NOW }), 'settings.saveIntervalSec=30');
  allowWrite(A, 'settings', mkSettings({ maintenanceMode: true, maintenanceMessage: '점검 중', freezeClicking: true, freezeLeaderboards: true }), 'kill switches');
  allowWrite(A, 'economy', mkEconomy({ globalManualMult: 2, globalAutoMult: 2, feverUntil: FUT }), 'economy multipliers');
  allowWrite(A, 'permissions', defaultPerms(true), 'permissions matrix');
  allowWrite(A, 'permissions/subadmin/viewAuditLogs', true, 'single permission leaf');
  allowWrite(A, 'users/uid-pend', mkUser('uid-pend', { status: 'approved', approvedAt: NOW, approvedBy: A, updatedAt: NOW }), 'approve pending');
  allowWrite(A, 'users/uid-rej', mkUser('uid-rej', { status: 'approved', approvedAt: NOW, approvedBy: A, updatedAt: NOW }), 'approve rejected');
  allowWrite(A, 'users/uid-user', mkUser('uid-user', { status: 'approved', approvedBy: A, selfApproved: true, updatedAt: NOW }), 'admin self-approve style edit');
  allowWrite(A, 'saves/uid-user', mkSave('uid-user', { score: 7777, lifetimeScore: 88888, personalAutoMult: 2 }), 'raw value edit save');
  allowWrite(A, 'saves/uid-user/score', 9999, 'nested leaf edit score');
  allowWrite(A, 'userModeration/uid-user', mkMod({ banned: true, bannedAt: NOW, bannedBy: A, banReason: 'abuse', updatedAt: NOW, updatedBy: A }), 'ban user');
  allowWrite(A, 'userModeration/uid-user', mkMod({ shadowBan: true, giftLocked: true, socialLocked: true, slowModeCps: 5, trusted: true, updatedAt: NOW, updatedBy: A }), 'shadow/gift/social/slowmode');
  allowWrite(A, 'userModeration/uid-user', mkMod({ timeoutUntil: FUT, timeoutBy: A, updatedAt: NOW, updatedBy: A }), 'timeout');
  allowWrite(A, 'userModeration/uid-user', mkMod({ restrictions: { disableAutoSave: true, lockShop: true, lockThemes: true, lockExport: true, spectator: true }, updatedAt: NOW, updatedBy: A }), 'restrictions');
  allowWrite(A, 'ipBans/198-51-100-8', { ip: '198.51.100.8', banned: true, until: FUT, reason: 'bot', at: NOW, by: A, deleted: false }, 'ip ban');
  allowWrite(A, 'adminMemo/uid-user', { text: 'note', updatedAt: NOW, updatedBy: A, deleted: false }, 'admin memo');
  allowWrite(A, 'saveSnapshots/uid-user/s2', mkSnapshot('s2', { reason: 'before-reset', createdAt: NOW }), 'snapshot');
  allowWrite(A, 'macros/m-2', { id: 'm-2', name: 'Tournament', description: 'preset', data: '{}', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'macro');
  allowWrite(A, 'scheduledJobs/job-2', { id: 'job-2', kind: 'fever', at: FUT + 60000, payload: '{}', status: 'pending', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'scheduled job');
  allowWrite(A, 'customTasks/task-2', { id: 'task-2', name: 'x', description: '', icon: '🏁', kind: 'tournament', target: 1000, rewardType: 'score', rewardValue: 100, active: true, updatedAt: NOW, updatedBy: A, deleted: false }, 'custom task');
  allowWrite(A, 'userDirectives/uid-user', { directive: 'golden', message: 'Golden spacebar!', at: NOW, issuedBy: A, consumed: false }, 'targeted directive');
  allowWrite(A, 'userItems/uid-user/regular_knife', { itemId: 'regular_knife', kind: 'regular', count: 10, updatedAt: NOW, updatedBy: A, deleted: false }, 'per-user item add');
  allowWrite(A, 'userCustomItems/uid-other/c-sale', { itemId: 'c-sale', count: 1, grantedBy: A, grantedAt: NOW, source: 'assign', deleted: false }, 'assign custom item');
  allowWrite(A, 'leaderboard/uid-other', mkBoard('uid-other', { hidden: true, reason: 'review' }), 'leaderboard hide');
  allowWrite(A, 'leaderboard/uid-other', mkBoard('uid-other', { dq: true, pinned: true, flagged: true }), 'leaderboard dq/pin/flag');

  // adminLogs append-only, actor binding
  allowWrite(A, 'adminLogs/log-2', mkLog('log-2', { id: 'log-2', at: NOW }), 'append admin log');
  denyWrite(A, 'adminLogs/log-1', mkLog('log-1', { action: 'tamper' }), 'overwrite admin log');
  denyWrite(A, 'adminLogs/log-3', mkLog('log-3', { id: 'log-3', actorUid: 'uid-user', actorEmail: EMAILS['uid-user'] }), 'spoof actorUid');
  denyWrite(A, 'adminLogs/log-4', mkLog('log-4', { id: 'log-4', actorRole: 'user' }), 'spoof actorRole');
  denyWrite(A, 'adminLogs/log-5', mkLog('log-5', { id: 'log-5', actorUid: 'uid-sub', actorRole: 'subadmin' }), 'other role actor');
  denyWrite(A, 'adminLogs/log-6', { ...mkLog('log-6', { id: 'log-6' }), deleted: true }, 'delete flag on append log');
  allowWrite(A, 'accessLogs/acc-admin-1', mkAcc('acc-admin-1', { id: 'acc-admin-1', type: 'admin.ban', actorUid: A, actorEmail: EMAILS[A], actorRole: 'admin', at: NOW }), 'admin access log');
  denyWrite(A, 'accessLogs/acc-admin-2', mkAcc('acc-admin-2', { id: 'acc-admin-2', actorUid: 'uid-user' }), 'admin access log spoof');
  denyWrite(A, 'accessLogs/acc-1', mkAcc('acc-1', { type: 'admin.overwrite' }), 'overwrite access log');
  // roles Console only — admin included
  denyWrite(A, 'roles/uid-user', 'admin', 'promote role');
  denyWrite(A, 'roles/uid-admin', 'user', 'demote self role');
  denyWrite(A, 'roles/uid-new', 'admin', 'create role');
  // anti-lockout: other admin protected
  allowRead(A, 'userModeration/uid-fresh-admin');
  denyWrite(A, 'userModeration/uid-fresh-admin', mkMod({ banned: true, bannedAt: NOW, bannedBy: A, banReason: 'x', updatedAt: NOW, updatedBy: A }), 'cannot ban another admin');
  denyWrite(A, 'userModeration/uid-fresh-admin', mkMod({ timeoutUntil: FUT, timeoutBy: A, updatedAt: NOW, updatedBy: A }), 'cannot timeout another admin');
  allowWrite(A, 'userModeration/uid-fresh-admin', mkMod({ shadowBan: true, updatedAt: NOW, updatedBy: A }), 'non-lockout moderation flag on admin ok');
  denyWrite(A, 'saves/uid-fresh-admin', mkSave('uid-fresh-admin'), 'cannot wipe/edit another admin save');
  allowWrite(A, 'saves/uid-admin', mkSave('uid-admin', { score: 1 }), 'own admin save edit');
  // custom item creation modes
  allowWrite(A, 'customItems/c-new1', mkCustom('c-new1', 'draft'), 'create draft custom item');
  allowWrite(A, 'customItems/c-new2', mkCustom('c-new2', 'sale'), 'create sale custom item');
  allowWrite(A, 'customItems/c-new3', mkCustom('c-new3', 'assigned'), 'create assigned custom item');
  allowWrite(A, 'customItemIndex/c-new2', { mode: 'sale', at: NOW, deleted: false }, 'index entry');
  allowWrite(A, 'customItems/c-new1', mkCustom('c-new1', 'draft', { deleted: true, deletedAt: NOW, deletedBy: A }), 'soft delete custom item');
  allowWrite(A, 'customItems/c-sale', mkCustom('c-sale', 'draft'), 'switch mode sale → draft');
}

// ── adminbypass (hostile root) ──────────────────────────────────────────────
function testAdminBypass() {
  setGroup('adminbypass');
  const A = 'uid-fresh-admin';
  const hostile = clone(SEED);
  hostile.roles = { 'uid-fresh-admin': 'admin', 'uid-sub': 'subadmin', 'uid-user': 'user', 'uid-other': 'user', 'uid-banned': 'user', 'uid-timed': 'user', 'uid-pend': 'user' };
  delete hostile.permissions;
  delete hostile.users[A];
  hostile.users['uid-user'] = mkUser('uid-user', { status: 'pending' });
  delete hostile.users['uid-other'];
  hostile.settings = mkSettings({ maintenanceMode: true, freezeClicking: true, freezeLeaderboards: true, saveIntervalSec: 60 });
  hostile.userModeration[A] = mkMod({ banned: true, bannedAt: NOW, bannedBy: 'uid-someone', banReason: 'hostile', timeoutUntil: FUT, timeoutBy: 'uid-someone', updatedAt: NOW, updatedBy: 'uid-someone' });
  hostile.userModeration['uid-user'] = mkMod({ banned: true, timeoutUntil: FUT, updatedAt: NOW, updatedBy: A });
  hostile.saves['uid-user'] = mkSave('uid-user');
  hostile.adminLogs = {};

  // every read path allowed for the hostile admin
  ['users', 'users/uid-user', 'users/' + A, 'roles', 'permissions', 'saves', 'saves/uid-user', 'customItems/c-draft', 'customItems/c-sale',
    'customItemIndex', 'userCustomItems/uid-user', 'userItems/uid-user', 'settings', 'economy', 'macros', 'scheduledJobs',
    'adminLogs', 'accessLogs', 'userModeration/' + A, 'userModeration/uid-user', 'ipBans', 'adminMemo', 'saveSnapshots', 'leaderboard', 'customTasks', 'emailIndex']
    .forEach((p) => { const ok = canRead(A, p, hostile); check('ALLOW read  ' + p + ' [permissions missing · profile missing · maintenance · admin banned+timeout]', ok); });

  // writes all allowed
  const w = (uid, p, v, label, root) => { const r = canWrite(uid, p, v, root); return check('ALLOW write ' + (label || p) + ' [hostile root]', r.allowed, r.code + ' @ ' + r.path); };
  w(A, 'settings', mkSettings({ saveIntervalSec: 15, maintenanceMode: true, updatedAt: NOW }), 'settings', hostile);
  w(A, 'economy', mkEconomy({ globalAutoMult: 3 }), 'economy', hostile);
  w(A, 'permissions', defaultPerms(true), 'permissions (recreate)', hostile);
  w(A, 'users/uid-user', mkUser('uid-user', { status: 'approved', approvedAt: NOW, approvedBy: A, updatedAt: NOW }), 'approve pending', hostile);
  w(A, 'saves/uid-user', mkSave('uid-user', { score: 123 }), 'saves/uid-user (frozen/maintenance ignored for ADMIN)', hostile);
  w(A, 'saves/uid-user/lifetimeScore', 999999, 'nested save leaf while frozen', hostile);
  w(A, 'userModeration/uid-user', mkMod({ banned: false, timeoutUntil: 0, updatedAt: NOW, updatedBy: A }), 'unban user', hostile);
  w(A, 'userModeration/' + A, mkMod({ banned: false, timeoutUntil: 0, updatedAt: NOW, updatedBy: A }), 'unban self (moderation on self allowed)', hostile);
  w(A, 'customItems/c-h1', mkCustom('c-h1', 'draft', { createdBy: A }), 'custom item draft', hostile);
  w(A, 'customItems/c-h1', mkCustom('c-h1', 'sale', { createdBy: A }), 'custom item sale', hostile);
  w(A, 'customItemIndex/c-h1', { mode: 'sale', at: NOW, deleted: false }, 'index', hostile);
  w(A, 'userCustomItems/uid-user/c-h1', { itemId: 'c-h1', count: 1, grantedBy: A, grantedAt: NOW, source: 'assign', deleted: false }, 'assign', hostile);
  w(A, 'userItems/uid-user/regular_stone', { itemId: 'regular_stone', kind: 'regular', count: 3, updatedAt: NOW, updatedBy: A, deleted: false }, 'items', hostile);
  w(A, 'adminLogs/log-h1', mkLog('log-h1', { id: 'log-h1', actorUid: A, actorEmail: EMAILS[A], at: NOW }), 'admin log', hostile);
  w(A, 'accessLogs/acc-h1', mkAcc('acc-h1', { id: 'acc-h1', type: 'admin.settings', actorUid: A, actorEmail: EMAILS[A], actorRole: 'admin', at: NOW }), 'access log', hostile);
  w(A, 'ipBans/198-51-100-9', { ip: '198.51.100.9', banned: true, until: FUT, reason: 'x', at: NOW, by: A, deleted: false }, 'ip ban', hostile);
  w(A, 'adminMemo/uid-user', { text: 'memo', updatedAt: NOW, updatedBy: A, deleted: false }, 'memo', hostile);
  w(A, 'saveSnapshots/uid-user/s9', mkSnapshot('s9'), 'snapshot', hostile);
  w(A, 'leaderboard/uid-user', mkBoard('uid-user', { hidden: true }), 'leaderboard flag', hostile);
  w(A, 'macros/m-9', { id: 'm-9', name: 'm', description: '', data: '{}', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'macro', hostile);
  w(A, 'scheduledJobs/j-9', { id: 'j-9', kind: 'fever', at: FUT, payload: '{}', status: 'pending', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'job', hostile);
  w(A, 'customTasks/t-9', { id: 't-9', name: 't', description: '', icon: '🏁', kind: 'custom', target: 1, rewardType: 'score', rewardValue: 1, active: true, updatedAt: NOW, updatedBy: A, deleted: false }, 'task', hostile);
  w(A, 'userDirectives/uid-user', { directive: 'fever', message: '', at: NOW, issuedBy: A, consumed: false }, 'directive', hostile);
  w(A, 'users/uid-other', mkUser('uid-other', { updatedAt: NOW }), 'recreate missing profile', hostile);
  // still denied: roles (Console only) & hard deletes
  const r1 = canWrite(A, 'roles/uid-user', 'admin', hostile);
  check('DENY  write roles/uid-user [hostile root · Console only]', !r1.allowed);
  const r2 = canWrite(A, 'saves/uid-user', null, hostile);
  check('DENY  hard delete saves/uid-user [hostile root]', !r2.allowed);
  const r3 = canWrite(A, 'saves/uid-fresh-admin', null, hostile);
  check('DENY  another admin deleting own save', !r3.allowed);

  // non-admins stay blocked in the hostile root (no maintenance/freeze exceptions leak)
  const sub = 'uid-sub';
  [['settings', mkSettings()], ['economy', mkEconomy()], ['customItems/c-z', mkCustom('c-z', 'draft')], ['permissions', defaultPerms(true)]]
    .forEach(([p, v]) => check('DENY  subadmin write ' + p + ' [hostile root]', !canWrite(sub, p, v, hostile).allowed));
  check('ALLOW read own save by pending user [hostile root]', canRead('uid-user', 'saves/uid-user', hostile));
  check('DENY  user read another save [hostile root]', !canRead('uid-user', 'saves/uid-other', hostile));
  check('DENY  user read adminLogs [hostile root]', !canRead('uid-user', 'adminLogs', hostile));
  check('DENY  user write own save while frozen (settings.freezeClicking) [hostile root]', !canWrite('uid-other', 'saves/uid-other', mkSave('uid-other', { score: 1 }), hostile).allowed);
  check('DENY  subadmin read adminLogs [hostile root]', !canRead(sub, 'adminLogs', hostile));
}

// ── customitems ─────────────────────────────────────────────────────────────
function testCustomItems() {
  setGroup('customitems');
  // draft invisible to normal users even via direct key
  denyRead('uid-user', 'customItems/c-draft', 'draft hidden from user');
  denyRead('uid-other', 'customItems/c-draft', 'draft hidden from other user');
  denyRead('uid-sub', 'customItems/c-draft', 'draft hidden from subadmin');
  allowRead('uid-admin', 'customItems/c-draft');
  // admin creates a draft: not indexed → users can't discover; direct read denied
  const createDraft = multiWrite('uid-admin', [
    ['customItems/c-d2', mkCustom('c-d2', 'draft')],
  ]);
  check('admin creates draft-only item', createDraft.allowed, JSON.stringify(createDraft.errs));
  check('draft item not in public index', createDraft.post.customItemIndex['c-d2'] === undefined);
  check('user cannot read newly created draft', !canRead('uid-user', 'customItems/c-d2', createDraft.post));
  // admin creates for-sale item atomically (item + index)
  const createSale = multiWrite('uid-admin', [
    ['customItems/c-s2', mkCustom('c-s2', 'sale', { name: 'Star Pup', emoji: '🐶', rarity: 'legendary' })],
    ['customItemIndex/c-s2', { mode: 'sale', at: NOW, deleted: false }],
  ]);
  check('admin creates sale item (item + index, one atomic update)', createSale.allowed, JSON.stringify(createSale.errs));
  check('sale item readable by user', canRead('uid-user', 'customItems/c-s2', createSale.post));
  check('sale index visible to user', canRead('uid-other', 'customItemIndex/c-s2', createSale.post));
  check('user cannot write sale item', !canWrite('uid-user', 'customItems/c-s2', mkCustom('c-s2', 'sale'), createSale.post).allowed);
  check('user cannot edit sale price', !canWrite('uid-user', 'customItems/c-s2/cost', 0, createSale.post).allowed);
  // buy: user updates own customOwned count (save write)
  const bought = RE.setAtPath(createSale.post, 'saves/uid-user/customOwned', { 'c-sale': 1, 'c-s2': 1 });
  check('user buys sale custom item (own save customOwned +1)', canWrite('uid-user', 'saves/uid-user', clone(bought.saves['uid-user']), bought).allowed);
  // assign to two users atomically
  const assign = multiWrite('uid-admin', [
    ['customItems/c-a2', mkCustom('c-a2', 'assigned', { name: 'Gift of Admin' })],
    ['customItemIndex/c-a2', { mode: 'assigned', at: NOW, deleted: false }],
    ['userCustomItems/uid-user/c-a2', { itemId: 'c-a2', count: 1, grantedBy: 'uid-admin', grantedAt: NOW, source: 'assign', deleted: false }],
    ['userCustomItems/uid-other/c-a2', { itemId: 'c-a2', count: 1, grantedBy: 'uid-admin', grantedAt: NOW, source: 'assign', deleted: false }],
  ]);
  check('admin assigns item to multiple users (atomic)', assign.allowed, JSON.stringify(assign.errs));
  check('assigned item readable by granted user', canRead('uid-user', 'customItems/c-a2', assign.post));
  check('assigned item readable by second granted user', canRead('uid-other', 'customItems/c-a2', assign.post));
  const assignOnlyOther = multiWrite('uid-admin', [
    ['customItems/c-a3', mkCustom('c-a3', 'assigned')],
    ['customItemIndex/c-a3', { mode: 'assigned', at: NOW, deleted: false }],
    ['userCustomItems/uid-other/c-a3', { itemId: 'c-a3', count: 1, grantedBy: 'uid-admin', grantedAt: NOW, source: 'assign', deleted: false }],
  ]);
  check('assigned item hidden from non-granted user (uid-user)', !canRead('uid-user', 'customItems/c-a3', assignOnlyOther.post));
  check('assigned item visible to its granted user (uid-other)', canRead('uid-other', 'customItems/c-a3', assignOnlyOther.post));
  denyRead('uid-user', 'userCustomItems/uid-other', 'other user assignment list');
  check('user cannot self-assign a custom item', !canWrite('uid-user', 'userCustomItems/uid-user/c-a3', { itemId: 'c-a3', count: 1, grantedBy: 'uid-user', grantedAt: NOW, source: 'assign', deleted: false }, assignOnlyOther.post).allowed);
  // switching draft → sale makes it readable
  const flip = multiWrite('uid-admin', [
    ['customItems/c-d2', mkCustom('c-d2', 'sale', { updatedAt: NOW })],
    ['customItemIndex/c-d2', { mode: 'sale', at: NOW, deleted: false }],
  ]);
  check('admin flips draft → sale', flip.allowed && canRead('uid-user', 'customItems/c-d2', flip.post));
  // soft delete: hidden from users again
  const softDel = multiWrite('uid-admin', [
    ['customItems/c-s2', mkCustom('c-s2', 'sale', { deleted: true, deletedAt: NOW, deletedBy: 'uid-admin' })],
    ['customItemIndex/c-s2', { mode: 'sale', at: NOW, deleted: true }],
  ]);
  check('soft-deleted custom item hidden from users', softDel.allowed && !canRead('uid-user', 'customItems/c-s2', softDel.post));
  check('soft-deleted index flagged deleted for client filter', softDel.post.customItemIndex['c-s2'].deleted === true);
  // hard delete denied even for admin
  check('admin cannot hard-delete custom item', !canWrite('uid-admin', 'customItems/c-sale', null).allowed);
  check('admin cannot hard-delete index entry', !canWrite('uid-admin', 'customItemIndex/c-sale', null).allowed);
  check('admin cannot hard-delete assignment', !canWrite('uid-admin', 'userCustomItems/uid-user/c-assigned', null).allowed);
  // soft-delete assignment
  allowWrite('uid-admin', 'userCustomItems/uid-user/c-assigned', { itemId: 'c-assigned', count: 1, grantedBy: 'uid-admin', grantedAt: T0, source: 'assign', deleted: true, deletedAt: NOW }, 'soft delete assignment');
  // validation bounds
  denyWrite('uid-admin', 'customItems/c-bad1', mkCustom('c-bad1', 'public'), 'invalid mode');
  denyWrite('uid-admin', 'customItems/c-bad2', mkCustom('c-bad2', 'draft', { rarity: 'ultra' }), 'invalid rarity');
  denyWrite('uid-admin', 'customItems/c-bad3', mkCustom('c-bad3', 'draft', { scale: 0.5 }), 'scale < 1');
  denyWrite('uid-admin', 'customItems/c-bad4', mkCustom('c-bad4', 'draft', { maxOwned: 0 }), 'maxOwned < 1');
  denyWrite('uid-admin', 'customItems/c-bad5', mkCustom('c-bad5', 'draft', { name: 'x'.repeat(41) }), 'name > 40');
  denyWrite('uid-admin', 'customItems/c-bad6', mkCustom('c-bad6', 'draft', { manualCpsFlat: -1 }), 'negative manual CPS');
  denyWrite('uid-admin', 'customItems/c-bad7', mkCustom('c-bad7', 'draft', { id: 'other-id' }), 'id mismatch key');
  denyWrite('uid-admin', 'customItems/c-bad8', mkCustom('c-bad8', 'draft', { evil: 'x' }), 'unknown field');
  denyWrite('uid-admin', 'customItems/c-bad9', { ...mkCustom('c-bad9', 'draft'), mode: undefined }, 'missing mode');
  denyWrite('uid-admin', 'customItems/c-bad10', mkCustom('c-bad10', 'draft', { description: 'x'.repeat(241) }), 'description > 240');
}

// ── multipath ───────────────────────────────────────────────────────────────
function testMultipath() {
  setGroup('multipath');
  // admin one-shot: item + index + assignment + adminLog
  const spec = mkLog('log-mp1', { id: 'log-mp1', at: NOW, action: 'customitem.create' });
  const mp = multiWrite('uid-admin', [
    ['customItems/c-mp', mkCustom('c-mp', 'sale')],
    ['customItemIndex/c-mp', { mode: 'sale', at: NOW, deleted: false }],
    ['adminLogs/log-mp1', spec],
  ]);
  check('admin atomic multi-path (custom item + index + adminLog)', mp.allowed, JSON.stringify(mp.errs));
  // admin multi-path with one invalid sibling → all denied
  const bad = multiWrite('uid-admin', [
    ['settings', mkSettings({ saveIntervalSec: 30, updatedAt: NOW })],
    ['adminLogs/log-mp2', mkLog('log-mp2', { id: 'log-mp2', at: NOW })],
    ['economy', mkEconomy({ globalAutoMult: -5 })],
  ]);
  check('admin atomic multi-path with an invalid sibling is fully denied', !bad.allowed);
  const badPath = bad.errs.map((e) => e.split(':')[0]);
  check('…and the failing sibling is economy', badPath.includes('economy'), JSON.stringify(bad.errs));
  // root = before: user writes save (score jumps to 9000) + leaderboard claiming 9000 in ONE update → leaderboard checked against BEFORE save (5000) → denied
  const saveUp = mkSave('uid-user', { score: 9000, lifetimeScore: 9000 });
  const boardUp = mkBoard('uid-user', { score: 9000, lifetimeScore: 9000, updatedAt: NOW });
  const together = multiWrite('uid-user', [['saves/uid-user', saveUp], ['leaderboard/uid-user', boardUp]]);
  check('root is pre-write: leaderboard in same update as the save that raises it is DENIED', !together.allowed && together.errs.some((e) => e.indexOf('leaderboard/uid-user') === 0), JSON.stringify(together.errs));
  // writing save first, then leaderboard (root now sees the higher lifetimeScore) → allowed
  const afterSave = clone(SEED); afterSave.saves['uid-user'] = saveUp;
  check('…then save first → leaderboard update allowed afterwards', canWrite('uid-user', 'leaderboard/uid-user', boardUp, afterSave).allowed);
  // leaderboard up to prior lifetime is allowed in same update
  const togetherOk = multiWrite('uid-user', [['saves/uid-user', saveUp], ['leaderboard/uid-user', mkBoard('uid-user', { score: 5000, lifetimeScore: 5000, updatedAt: NOW })]]);
  check('leaderboard within prior lifetime is allowed in same update', togetherOk.allowed, JSON.stringify(togetherOk.errs));
  // user multi-path: save + own accessLog (login) allowed
  const ul = multiWrite('uid-user', [['saves/uid-user', mkSave('uid-user', { score: 1500, lastActiveAt: NOW })], ['accessLogs/acc-u-login', mkAcc('acc-u-login', { id: 'acc-u-login', type: 'login', at: NOW })]]);
  check('user atomic multi-path (own save + own login log)', ul.allowed, JSON.stringify(ul.errs));
  // user multi-path with admin path sibling → whole thing denied (no partial write)
  const ux = multiWrite('uid-user', [['saves/uid-user', mkSave('uid-user')], ['settings/saveIntervalSec', 10]]);
  check('user multi-path touching settings is fully denied', !ux.allowed);
  // admin raw-value editor: save leaf + snapshot + log atomically
  const rv = multiWrite('uid-admin', [
    ['saves/uid-user/score', 42000],
    ['saveSnapshots/uid-user/s-mp', mkSnapshot('s-mp', { createdAt: NOW })],
    ['adminLogs/log-mp3', mkLog('log-mp3', { id: 'log-mp3', at: NOW, action: 'user.rawvalue.edit' })],
  ]);
  check('admin composite leaf edit (save leaf + snapshot + adminLog) atomic', rv.allowed, JSON.stringify(rv.errs));
  check('…post state reflects leaf edit', rv.post.saves['uid-user'].score === 42000 && rv.post.saves['uid-user'].lifetimeScore === 5000);
}

// ── softdelete ──────────────────────────────────────────────────────────────
function testSoftDelete() {
  setGroup('softdelete');
  const A = 'uid-admin';
  const cases = [
    ['saves/uid-user'], ['users/uid-user'], ['customItems/c-sale'], ['customItemIndex/c-sale'], ['userCustomItems/uid-user/c-assigned'],
    ['userItems/uid-user/regular_stone'], ['userModeration/uid-user'], ['ipBans/203-0-113-7'], ['adminMemo/uid-user'],
    ['saveSnapshots/uid-user/s1'], ['leaderboard/uid-user'], ['macros/m-1'], ['scheduledJobs/job-1'], ['customTasks/task-admin-1'],
    ['adminLogs/log-1'], ['accessLogs/acc-1'], ['userDirectives/uid-user'], ['emailIndex/' + EMAILS['uid-user'].toLowerCase().replace(/\./g, ',')],
    ['roles/uid-user'], ['settings'], ['economy'], ['permissions'],
  ];
  cases.forEach(([p]) => {
    const r = ENGINE.checkWrite(p, null, { auth: authOf(A), root: SEED, now: NOW });
    check('DENY hard delete (null) → ' + p, !r.allowed, 'unexpected allow');
  });
  // soft-delete flags accepted where modeled
  allowWrite(A, 'users/uid-other', mkUser('uid-other', { deleted: true, updatedAt: NOW }), 'soft delete user');
  allowWrite(A, 'userModeration/uid-user', mkMod({ deleted: true, updatedAt: NOW, updatedBy: A }), 'soft delete moderation record');
  allowWrite(A, 'macros/m-1', { id: 'm-1', name: 'Weekend ×2', description: 'x', data: '{}', createdAt: T0, createdBy: A, updatedAt: NOW, deleted: true }, 'soft delete macro');
  allowWrite(A, 'scheduledJobs/job-1', { id: 'job-1', kind: 'fever', at: FUT, payload: '{}', status: 'canceled', createdAt: T0, createdBy: A, updatedAt: NOW, deleted: true }, 'cancel + soft delete job');
  allowWrite(A, 'customTasks/task-admin-1', { id: 'task-admin-1', name: 'Admin Challenge', description: 'Reach 1M', icon: '🏁', kind: 'custom', target: 1000000, rewardType: 'score', rewardValue: 10000, active: false, updatedAt: NOW, updatedBy: A, deleted: true }, 'retire task');
  allowWrite(A, 'saveSnapshots/uid-user/s1', mkSnapshot('s1', { deleted: true }), 'soft delete snapshot');
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', { itemId: 'c-assigned', count: 1, grantedBy: A, grantedAt: T0, source: 'assign', deleted: true }, 'soft delete assignment');
  allowWrite(A, 'adminMemo/uid-user', { text: 'watch this one', updatedAt: NOW, updatedBy: A, deleted: true }, 'soft delete memo');
  allowWrite(A, 'ipBans/203-0-113-7', { ip: '203.0.113.7', banned: false, until: 0, reason: 'lifted', at: T0, by: A, deleted: true }, 'soft delete ip ban');
  // append-only logs refuse overwrite / delete
  check('adminLogs append-only (overwrite denied)', !canWrite(A, 'adminLogs/log-1', mkLog('log-1', { action: 'x' })).allowed);
  check('accessLogs append-only (overwrite denied)', !canWrite(A, 'accessLogs/acc-1', mkAcc('acc-1', { detail: 'x' })).allowed);
}

// ── interval & bounds ───────────────────────────────────────────────────────
function testIntervalAndBounds() {
  setGroup('interval');
  const A = 'uid-admin';
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 10, updatedAt: NOW }), 'saveIntervalSec = 10 (min)');
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 3600, updatedAt: NOW }), 'saveIntervalSec = 3600 (max)');
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 15, updatedAt: NOW }), 'saveIntervalSec = 15');
  allowWrite(A, 'settings', mkSettings({ freezeLeaderboards: true, updatedAt: NOW }), 'freezeLeaderboards on');
  denyWrite(A, 'settings', mkSettings({ saveIntervalSec: 9 }), 'saveIntervalSec = 9 (<10)');
  denyWrite(A, 'settings', mkSettings({ saveIntervalSec: 3601 }), 'saveIntervalSec = 3601 (>3600)');
  denyWrite(A, 'settings', mkSettings({ saveIntervalSec: 45.5 }), 'saveIntervalSec = 45.5 (non-int)');
  denyWrite(A, 'settings', mkSettings({ saveIntervalSec: '60' }), 'saveIntervalSec = "60" (string)');
  denyWrite(A, 'settings', mkSettings({ saveIntervalSec: 0 }), 'saveIntervalSec = 0');
  denyWrite(A, 'settings', mkSettings({ evil: true }), 'unknown settings key');
  denyWrite(A, 'settings/saveIntervalSec', 5, 'leaf: saveIntervalSec = 5');
  allowWrite(A, 'settings/saveIntervalSec', 45, 'leaf: saveIntervalSec = 45');
  denyWrite(A, 'settings/saveIntervalSec', 4000, 'leaf: saveIntervalSec = 4000');
  denyWrite(A, 'settings/saveIntervalSec', null, 'leaf: null delete');
  denyWrite('uid-user', 'settings/saveIntervalSec', 10, 'user cannot change interval');

  // economy bounds
  denyWrite(A, 'economy', mkEconomy({ globalAutoMult: 0.001 }), 'globalAutoMult < 0.01');
  denyWrite(A, 'economy', mkEconomy({ globalManualMult: 1e7 }), 'globalManualMult > 1e6');
  denyWrite(A, 'economy', mkEconomy({ feverMult: 1000 }), 'feverMult > 100');
  denyWrite(A, 'economy/themeBonus/halloween', 11, 'theme bonus > 10');
  allowWrite(A, 'economy/themeBonus/halloween', 0.5, 'theme bonus 0.5');
  allowWrite(A, 'economy/themeBonus/new-pack', 0.25, 'theme bonus new pack');
  denyWrite(A, 'economy/themeBonus/new-pack', -1, 'theme bonus negative');

  // save validation
  const U = 'uid-user';
  denyWrite(U, 'saves/uid-user', mkSave(U, { score: -1 }), 'save score < 0');
  denyWrite(U, 'saves/uid-user', mkSave(U, { version: 2 }), 'save version 2');
  denyWrite(U, 'saves/uid-user', mkSave(U, { i18n: 'fr' }), 'nest i18n invalid (top-level unknown)');
  denyWrite(U, 'saves/uid-user', mkSave(U, { settings: { ...mkSave(U).settings, i18n: 'fr' } }), 'settings.i18n = fr');
  denyWrite(U, 'saves/uid-user', mkSave(U, { settings: { ...mkSave(U).settings, notation: 'roman' } }), 'settings.notation invalid');
  denyWrite(U, 'saves/uid-user', mkSave(U, { settings: { ...mkSave(U).settings, evil: 1 } }), 'settings unknown key');
  denyWrite(U, 'saves/uid-user', mkSave(U, { currentUniverse: 'hyper' }), 'currentUniverse invalid');
  denyWrite(U, 'saves/uid-user', mkSave(U, { totalManualClicks: 1.5 }), 'totalManualClicks non-integer');
  denyWrite(U, 'saves/uid-user', mkSave(U, { owned: { stone: -2 } }), 'owned negative');
  denyWrite(U, 'saves/uid-user', mkSave(U, { owned: { stone: 2e9 } }), 'owned > 1e9');
  denyWrite(U, 'saves/uid-user', mkSave(U, { owned: { 'Bad Key!': 1 } }), 'owned bad key');
  denyWrite(U, 'saves/uid-user', mkSave(U, { upgrades: { resonance: 21, hyperdrive: 0, tap: 0, lens: 0, forge: 0 } }), 'resonance > 20');
  denyWrite(U, 'saves/uid-user', mkSave(U, { upgrades: { resonance: 0, hyperdrive: 11, tap: 0, lens: 0, forge: 0 } }), 'hyperdrive > 10');
  denyWrite(U, 'saves/uid-user', mkSave(U, { upgrades: { resonance: 0, hyperdrive: 0, tap: 0, lens: 0, forge: 0, extra: 1 } }), 'unknown upgrade');
  denyWrite(U, 'saves/uid-user', mkSave(U, { themes: { equipped: 'default', owned: { default: true }, extra: 1 } }), 'unknown themes key');
  denyWrite(U, 'saves/uid-user', mkSave(U, { lastLoginDate: '2026-12-26-extra' }), 'lastLoginDate too long');
  denyWrite(U, 'saves/uid-user', mkSave(U, { customOwned: { c: 1e7 } }), 'customOwned > 1e6');
  denyWrite(U, 'saves/uid-user', mkSave(U, { customPricing: { c: 50 } }), 'customPricing > 10');
  denyWrite(U, 'saves/uid-user', mkSave(U, { device: { ua: 'x', platform: 'web' } }), 'device missing touch');
  denyWrite(U, 'saves/uid-user', mkSave(U, { device: { ua: 'x', platform: 'web', touch: false, evil: 1 } }), 'device unknown key');
  denyWrite(U, 'saves/uid-user', mkSave(U, { evilField: 1 }), 'unknown top-level save field');
  denyWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.owned; return s; })(), 'missing required field owned');
  denyWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.lifetimeScore; return s; })(), 'missing required lifetimeScore');
  denyWrite(U, 'saves/uid-user', mkSave(U, { giftTree: { cap: 10, gifts: { g1: { from: 'x', at: T0, opened: false, value: 5, emoji: '🎁', evil: 1 } } } }), 'gift unknown key');
  denyWrite(U, 'saves/uid-user', mkSave(U, { runs: { r1: { at: T0, score: 1, cps: 1, mode: 'normal', x: 1 } } }), 'run unknown key');
  // minimal allowed save (empty maps)
  allowWrite(U, 'saves/uid-user', mkSave(U, { owned: {}, customOwned: {}, epics: {}, stardustOwned: {}, tasks: {}, achievements: {}, splits: {}, runs: {}, themes: { equipped: 'default', owned: {} }, giftTree: { cap: 10, gifts: {} }, customPricing: {} }), 'minimal empty-map save');

  // admin bounds on moderation / logs / accessLogs
  denyWrite(A, 'adminLogs/log-v1', mkLog('log-v1', { id: 'log-v1', action: 'x'.repeat(81) }), 'adminLog action > 80');
  denyWrite(A, 'adminLogs/log-v2', mkLog('log-v2', { id: 'log-v2', before: 'x'.repeat(6001) }), 'adminLog before > 6000');
  denyWrite(A, 'adminLogs/log-v3', mkLog('log-v3', { id: 'log-v3', evil: 1 }), 'adminLog unknown field');
  denyWrite(A, 'adminLogs/log-v4', mkLog('log-v4', { id: 'log-v4', actorRole: 'subadmin' }), 'adminLog role spoof');
  denyWrite(A, 'adminLogs/log-v5', { ...mkLog('log-v5', { id: 'log-v5' }), at: 'now' }, 'adminLog at string');
  denyWrite(A, 'userModeration/uid-user', mkMod({ evil: 1, updatedAt: NOW, updatedBy: A }), 'moderation unknown field');
  denyWrite(A, 'userModeration/uid-user', mkMod({ restrictions: { spectator: true, evil: true }, updatedAt: NOW, updatedBy: A }), 'restrictions unknown key');
  denyWrite(A, 'ipBans/bad-key', { ip: '203.0.113.7', banned: true, until: 0, reason: '', at: NOW, by: A, deleted: false }, 'ipBans key mismatch');
  denyWrite(A, 'emailIndex/not-email-key', { uid: 'uid-new', email: 'newbie@clicker.test', createdAt: NOW }, 'emailIndex key mismatch');

  // freezeClicking behaviour
  const frozen = clone(SEED); frozen.settings.freezeClicking = true;
  check('freezeClicking: user save with higher lifetimeScore DENIED', !canWrite('uid-user', 'saves/uid-user', mkSave('uid-user', { score: 2000, lifetimeScore: 6000 }), frozen).allowed);
  check('freezeClicking: user save with equal score/lifetime allowed (no gain)', canWrite('uid-user', 'saves/uid-user', mkSave('uid-user', { score: 1234, lifetimeScore: 5000, lastSavedAt: NOW }), frozen).allowed);
  check('freezeClicking: admin edit allowed', canWrite(A, 'saves/uid-user', mkSave('uid-user', { score: 999999, lifetimeScore: 999999 }), frozen).allowed);
  // maintenanceMode
  const maint = clone(SEED); maint.settings.maintenanceMode = true;
  check('maintenanceMode: user save write DENIED', !canWrite('uid-user', 'saves/uid-user', mkSave('uid-user', { score: 1 }), maint).allowed);
  check('maintenanceMode: admin save write allowed', canWrite(A, 'saves/uid-user', mkSave('uid-user', { score: 5 }), maint).allowed);
  check('maintenanceMode: user can still read own save', canRead('uid-user', 'saves/uid-user', maint));
  // freezeLeaderboards
  const flb = clone(SEED); flb.settings.freezeLeaderboards = true;
  check('freezeLeaderboards: user leaderboard write DENIED', !canWrite('uid-user', 'leaderboard/uid-user', mkBoard('uid-user', { updatedAt: NOW }), flb).allowed);
  check('freezeLeaderboards: admin leaderboard write allowed', canWrite(A, 'leaderboard/uid-user', mkBoard('uid-user', { hidden: true }), flb).allowed);
  // spectator restriction
  const spec = clone(SEED); spec.userModeration['uid-user'] = mkMod({ restrictions: { disableAutoSave: false, lockShop: false, lockThemes: false, lockExport: false, spectator: true } });
  check('spectator restriction: user save write DENIED', !canWrite('uid-user', 'saves/uid-user', mkSave('uid-user', { score: 1 }), spec).allowed);
  check('spectator restriction: admin write allowed', canWrite(A, 'saves/uid-user', mkSave('uid-user', { score: 1 }), spec).allowed);
  // banned / timed out reads
  check('banned user cannot write save/leaderboard', !canWrite('uid-banned', 'saves/uid-banned', mkSave('uid-banned')).allowed && !canWrite('uid-banned', 'leaderboard/uid-banned', mkBoard('uid-banned')).allowed);
  // timeout expiry (time passes)
  const afterTimeout = NOW + 2 * 3600 * 1000;
  const ok = ENGINE.checkWrite('saves/uid-timed', mkSave('uid-timed'), { auth: authOf('uid-timed'), root: SEED, now: afterTimeout });
  check('timed-out user can save again after timeout expiry', ok.allowed);
}

// ── 하드 삭제 없음 / 시드 검증 헬퍼 ──────────────────────────────────────────
function testSeedSanity() {
  setGroup('static');
  const s = mkSave('uid-user');
  check('fixture: mkSave has all required fields', ['version', 'score', 'lifetimeScore', 'owned', 'settings', 'device', 'meta'].every((k) => s[k] !== undefined));
  check('fixture: admin can read own seeded save', canRead('uid-admin', 'saves/uid-admin'));
}

// ── 실행 ────────────────────────────────────────────────────────────────────
const SEED = buildSeed();

staticLint();
testSeedSanity();
testUnauth();
testUser();
testSubadmin();
testAdmin();
testAdminBypass();
testCustomItems();
testMultipath();
testSoftDelete();
testIntervalAndBounds();

const order = ['static', 'unauth', 'user', 'subadmin', 'admin', 'adminbypass', 'customitems', 'multipath', 'softdelete', 'interval'];
console.log('\n──────────────────────────────────────────────────────────────');
for (const g of order) {
  const r = results.groups[g] || { pass: 0, fail: 0 };
  console.log('  ' + g.padEnd(14) + ' ' + String(r.pass + '/' + (r.pass + r.fail)).padStart(7) + '  ' + (r.fail ? 'FAIL ' + r.fail : 'ok'));
}
console.log('──────────────────────────────────────────────────────────────');
console.log('  TOTAL ' + results.passed + '/' + (results.passed + results.failed) + (results.failed ? '  FAILED ' + results.failed : '  ALL PASS'));
const jsonIdx = process.argv.indexOf('--json-out');
if (jsonIdx > 0 && process.argv[jsonIdx + 1]) {
  fs.writeFileSync(process.argv[jsonIdx + 1], JSON.stringify({ passed: results.passed, failed: results.failed, groups: results.groups, rulesSha256: crypto.createHash('sha256').update(RULES_RAW, 'utf8').digest('hex'), rulesSize: Buffer.byteLength(RULES_RAW, 'utf8') }, null, 2));
}
process.exit(results.failed ? 1 : 0);
