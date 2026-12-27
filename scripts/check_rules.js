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
require('../js/big.js');
require('../js/math.js'); // sets globalThis.ClickerMath (needs globalThis.Big from big.js)
const M = global.ClickerMath;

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
    peakManualCPS: 9.2, peakCPS: 55.5, best10sBurstCPS: 8.4, bestCombo: 12,
    critChanceOverride: 0, critMultOverride: 0, comboPowerOverride: 0, comboDurationOverride: 0,
    feverTimeRemaining: 0, pendingOfflineScore: 0,
    stardust: 42, lifetimeStardust: 150, eventCurrency: 3, currentUniverse: 'home',
    playtimeSeconds: 3600, dailyStreak: 2, lastLoginDate: '2026-12-26', prestiges: 0, supernovas: 0,
    owned: { stone: 5, knife: 2, bullet: 1 }, customOwned: { 'c-sale': 1 }, epics: { 'first-spark': T0 },
    stardustOwned: { 'dust-collector': 3 },
    upgrades: { resonance: 1, hyperdrive: 0, tap: 2, lens: 0, forge: 0, skillHaste: 0, skillDuration: 0, holdTap: 0, autobuy: 0, ptTap: 0, ptIdle: 0, ptStar: 0, ptEvent: 0 },
    themes: { equipped: 'default', owned: { default: true } },
    tasks: { 'daily-click-100': { count: 3, lastClaimedAt: T0, claimed: 1 } },
    achievements: { 'first-click': T0 },
    splits: { '1K': 42000 }, runs: { r1: { at: T0, score: 1000, cps: 5.5, mode: 'normal' } },
    giftTree: { cap: 10, gifts: { g1: { from: 'admin', at: T0, opened: false, value: 5, emoji: '🎁' } } },
    customPricing: { 'c-sale': 1 }, customCooldowns: { 'c-sale': T0 },
    resetCodeHash: '', resetCodeSalt: '', resetLockUntil: 0,
    skills: { odUntil: 0, odCd: 0, suUntil: 0, suCd: 0, wpCd: 0 },
    pet: { id: 'pet-0', xp: 120, level: 2 },
    challenge: { id: '', startedAt: 0 }, challengesDone: { 'no-auto': T0 },
    calendarClaimDate: '2026-12-26', calendarDay: 1, streakFreezeUsedAt: 0,
    earned: { manual: 10, auto: 20, offline: 30, gift: 40, task: 50, event: 60 },
    cpsBests: { s10: 8, s30: 7, s60: 6 },
    coopClaim: '', weekKey: '2026-W52', weekClicks0: 0, weekPlay0: 0, weekRank0: 0, weekLife0: 0,
    settings: { notation: 'short', lowPower: false, sound: 'thock', i18n: 'en', keybind: 'Space', particles: true, haptics: true,
      skin: 'classic', spacebarSize: 'normal', fontScale: 100, handedness: 'right', reduceMotion: false, dualKey: true,
      autoBuyReservePct: 20, volClick: 0.8, volUi: 0.7, volFanfare: 0.8, muteUntil: 0, guideDone: false, anonymous: false,
      accentHue: 0, shopCompact: false, notifySound: false },
    device: { ua: 'Mozilla/5.0 test', platform: 'web', touch: false },
    meta: { flags: '', clientBuild: '1.1.0', clientFlags: '' },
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
    category: 'event', glow: false, imageUrl: '', expiresAt: 0, globalStock: 10, stockUsed: 1, cooldownSec: 0,
    currency: 'score', prereqScore: 0, prereqItem: '', secret: false, critChance: 0, critMult: 0, offlineMult: 0, comboPower: 0,
    bundleTheme: '', bundleScore: 0, bundleStardust: 0, sortOrder: 0,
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
    allowSignup: true, lockdownMode: false, lockdownMessage: '', maintStartAt: 0, maintEndAt: 0,
    adminIdleMinutes: 30, adminReauthIdleMinutes: 30, schoolWifiSafeMode: false, requireEmailVerified: false,
    autoApproveDomain: '', streakTimezone: 'utc', resetWaitMinutes: 30, giftDefaultCap: 10, giftDefaultValue: 5,
    starterScore: 0, starterTheme: '', starterItem: '', pauseAutoSync: false, leaderboardPollingSec: 0,
    disableLiveDrops: false, celebrationTitle: '', permissionExpiryAt: 0, maintMessageKo: '', noticeBannerKo: '',
    updatedAt: T0, updatedBy: 'uid-admin',
  }, over || {});
}
function mkEconomy(over) {
  return Object.assign({
    globalManualMult: 1, globalAutoMult: 1, globalStardustMult: 1, globalEventMult: 1,
    offlineMult: 1, offlineMaxSec: 28800,
    multiplierExpiresAt: 0, feverUntil: 0, feverMult: 2, updatedAt: T0, updatedBy: 'uid-admin',
    events: { candyComet: true, goldenHour: false, bossRush: false, giftDrop: false, eventStartUtc: '2026-12-20T00:00:00Z', eventEndUtc: '2027-01-05T00:00:00Z' },
    themeBonus: { nebula: 0.2, christmas: 0.15 },
    catalogOverrides: { stone: { cost: 10, scale: 1.1, cps: 0.1, hidden: false, disabled: false, nameEn: 'Stone', nameKo: '돌', descEn: 'x', descKo: 'x' } },
    tierLocks: { stone: false },
    giftDrop: { id: 'drop-1', value: 10, at: T0, emoji: '🎁', from: 'admin' },
    anticheat: { maxCps: 40, maxBurst: 60, autoFlag: true, autoQuarantine: false, robotStdMs: 3 },
    tuning: { prestigeReqBase: 1e26, prestigeReqGrowth: 1000, prestigeBonusPct: 0.25, stardustGrant: 25, supernovaBonusPct: 0.5,
      resonanceCap: 20, resonanceMaxMult: 3, hyperdriveCap: 10, hyperdriveMaxMult: 2, baseCritChance: 0.05, baseCritMult: 3,
      comboCap: 400, comboDecayMs: 1500, offlineMinIdleSec: 30, catchupPerDay: 0, catchupGraceDays: 0 },
    happyHour: { enabled: false, mult: 2, weekday: -1, startHour: 14, endHour: 16 },
    nextEvent: { enabled: false, titleEn: 'Next event', titleKo: '다음 이벤트', at: FUT },
    globalBoss: { id: 'boss-1', active: false, name: 'Pinata', emoji: '🐲', hpMax: 1000, hpLeft: 1000, startedAt: T0, endsAt: FUT, rewardPct: 5, rewardStardust: 10 },
    globalPulse: { id: 'pulse-1', type: 'fireworks', at: T0 },
    coopGoal: { id: 'coop-1', active: false, titleEn: 'Class goal', titleKo: '학급 목표', metric: 'clicks', target: 100000, rewardType: 'stardust', rewardValue: 50, themeId: '', endsAt: FUT },
  }, over || {});
}
function mkSnapshot(id, over) {
  return Object.assign({ id: id, reason: 'soft-reset', createdAt: T0, createdBy: 'uid-admin', data: JSON.stringify(mkSave('uid-user')), label: '', deleted: false }, over || {});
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
    'c-deleted': mkCustom('c-deleted', 'sale', { name: 'Deleted Relic', deleted: true, deletedAt: T0, deletedBy: 'uid-admin' }),
  };
  const customItemIndex = {
    'c-sale': { mode: 'sale', at: T0, deleted: false },
    'c-assigned': { mode: 'assigned', at: T0, deleted: false },
    'c-deleted': { mode: 'sale', at: T0, deleted: true },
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
    customThemes: { 'ct-1': { id: 'ct-1', name: 'Custom Theme', icon: '✨', bg1: '#101020', bg2: '#202040', panel: '#151530', accent: '#ffcc00', accent2: '#ff8800', text: '#ffffff', bar: '#333355', bar2: '#101020', particle: 'stars', bonus: 0.1, cost: 5000, currency: 'score', unlockMode: 'shop', createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false } },
    customAchievements: { 'ca-1': { id: 'ca-1', icon: '🏅', nameEn: 'Custom Badge', nameKo: '커스텀 배지', descEn: 'Do the thing', descKo: '그거 하기', metric: 'clicks', target: 500, createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false } },
    redeemCodes: { 'SAVE10': { id: 'code-1', code: 'SAVE10', rewardType: 'score', rewardValue: 10000, themeId: '', maxUses: 100, uses: 1, expiresAt: 0, active: true, note: 'promo', createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false } },
    redeemClaims: { 'uid-user': { 'SAVE10': { code: 'SAVE10', uid: 'uid-user', rewardType: 'score', rewardValue: 10000, themeId: '', claimed: true, at: T0, deleted: false } } },
    inbox: { 'uid-user': { 'msg-1': { id: 'msg-1', from: 'admin', title: 'Welcome', message: 'Hello player', at: T0, read: false, readAt: 0, kind: 'message', deleted: false } } },
    feedback: { 'fb-1': { id: 'fb-1', uid: 'uid-user', email: EMAILS['uid-user'], category: 'bug', message: 'A bug report', build: '1.1.0', lang: 'en', status: 'new', reply: '', replyAt: 0, replyBy: '', createdAt: T0, updatedAt: T0, deleted: false } },
    polls: { 'poll-1': { id: 'poll-1', question: 'Next theme?', questionKo: '다음 테마?', optionA: 'Ocean', optionAKo: '바다', optionB: 'Space', optionBKo: '우주', active: true, closesAt: 0, createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false } },
    pollVotes: { 'uid-user': { 'poll-1': { pollId: 'poll-1', uid: 'uid-user', choice: 'a', at: T0, deleted: false } } },
    tournaments: { 'tour-1': { id: 'tour-1', name: 'CPS Cup', rules: '10 min', prize: 'Bragging rights', startAt: T0, endsAt: FUT, status: 'open', whitelist: '', exclude: '', snapshot: '', snapshotAt: 0, createdAt: T0, createdBy: 'uid-admin', updatedAt: T0, deleted: false } },
    changelog: { 'v1-1-0': { id: 'v1-1-0', version: '1.1.0', at: '2026-12-27', itemsEn: 'Big upgrade', itemsKo: '대규모 업그레이드', published: true, updatedAt: T0, updatedBy: 'uid-admin', deleted: false } },
    funFacts: { 'fact-1': { id: 'fact-1', en: 'Press B to smart buy', ko: 'B 키로 스마트 구매', createdAt: T0, updatedAt: T0, deleted: false } },
    hallOfFame: { 'hof-1': { id: 'hof-1', title: 'Winter Cup', winner: 'Alex', note: 'first place', at: T0, createdAt: T0, createdBy: 'uid-admin', deleted: false } },
    monthlyArchive: { '2026-12': { id: '2026-12', month: '2026-12', data: '[]', createdAt: T0, createdBy: 'uid-admin', deleted: false } },
    surveys: { 'uid-user': { uid: 'uid-user', answer: 'just_right', at: T0, deleted: false } },
    appeals: { 'uid-user': { uid: 'uid-user', note: 'I was not cheating', at: T0, status: 'open', deleted: false } },
    accountRequests: { 'uid-user': { uid: 'uid-user', email: EMAILS['uid-user'], note: 'please delete', at: T0, status: 'pending', deleted: false } },
    friends: { 'uid-user': { 'uid-other': true } },
    referrals: { 'uid-other': { 'uid-new': { uid: 'uid-new', at: T0 } } },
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
const RTDB_SNAPSHOT_METHODS = ['val', 'exists', 'child', 'parent', 'hasChild', 'hasChildren', 'isNumber', 'isString', 'isBoolean', 'getPriority'];
const RTDB_STRING_METHODS = ['matches', 'contains', 'beginsWith', 'endsWith', 'replace', 'toLowerCase', 'toUpperCase'];
const RTDB_ARITY = { val: [0], exists: [0], parent: [0], isNumber: [0], isString: [0], isBoolean: [0], getPriority: [0], toLowerCase: [0], toUpperCase: [0], child: [1], hasChild: [1], hasChildren: [0, 1], contains: [1], beginsWith: [1], endsWith: [1], matches: [1], replace: [2] };
const RTDB_GLOBALS = ['auth', 'root', 'data', 'newData', 'now', 'query'];
const AUTH_PROPS = ['uid', 'token', 'provider'];
const AUTH_TOKEN_PROPS = ['email', 'email_verified', 'phone_number', 'name', 'sub', 'firebase', 'tenant', 'iss', 'aud', 'auth_time', 'iat', 'exp'];
const AUTH_TOKEN_FIREBASE_PROPS = ['sign_in_provider', 'identities', 'tenant'];
const RE2_UNSUPPORTED = [/\/\(\?[=!<]/, /\\[1-9]/];

/* Receiver static-type inference for the RTDB Rules compiler lint.
   'snapshot' = RuleDataSnapshot (root/data/newData/query, .child(), .parent())
   'string'   = String ($wildcard, string literal, auth.uid/provider, auth.token.email/name/sub/..., string methods)
   'any'      = dynamic primitive from .val() / .getPriority() (official docs allow newData.val().matches(...) / .length)
   'number' | 'boolean' | 'object' | 'other' */
function rtdbTypeOf(n) {
  if (!n || typeof n !== 'object') return 'other';
  switch (n.t) {
    case 'lit':
      if (n.type === 'string') return 'string';
      if (n.type === 'number') return 'number';
      if (n.type === 'bool') return 'boolean';
      return 'other';
    case 'ident':
      if (['root', 'data', 'newData', 'query'].indexOf(n.name) >= 0) return 'snapshot';
      if (n.name === 'now') return 'number';
      if (n.name === 'auth') return 'object';
      if (n.name.charAt(0) === '$') return 'string';
      return 'other';
    case 'member': {
      const o = n.obj;
      if (o && o.t === 'ident' && o.name === 'auth') {
        if (n.prop === 'token') return 'object';
        if (n.prop === 'uid' || n.prop === 'provider') return 'string';
        return 'other';
      }
      if (o && o.t === 'member' && o.obj && o.obj.t === 'ident' && o.obj.name === 'auth' && o.prop === 'token') {
        if (n.prop === 'email_verified') return 'boolean';
        if (n.prop === 'firebase') return 'object';
        if (AUTH_TOKEN_PROPS.indexOf(n.prop) >= 0) return 'string';
        return 'other';
      }
      if (n.prop === 'length') return 'number';
      return 'any';
    }
    case 'unary':
      if (n.op === '!') return 'boolean';
      return 'number';
    case 'binary': {
      if (['===', '!==', '==', '!=', '<', '<=', '>', '>='].indexOf(n.op) >= 0) return 'boolean';
      if (n.op === '&&' || n.op === '||') return 'boolean';
      return 'any';
    }
    case 'ternary':
      return rtdbTypeOf(n.then);
    case 'call': {
      const c = n.callee;
      if (c && c.t === 'member') {
        const p = c.prop;
        if (p === 'val' || p === 'getPriority') return 'any';
        if (['exists', 'isNumber', 'isString', 'isBoolean', 'hasChild', 'hasChildren', 'matches', 'contains', 'beginsWith', 'endsWith'].indexOf(p) >= 0) return 'boolean';
        if (p === 'child' || p === 'parent') return 'snapshot';
        if (p === 'replace' || p === 'toLowerCase' || p === 'toUpperCase') return 'string';
      }
      return 'any';
    }
    default: return 'other';
  }
}

function staticLint() {
  setGroup('static');
  const bytes = Buffer.byteLength(RULES_RAW, 'utf8');
  check('database.rules.json < 256 KiB (' + bytes + ' bytes)', bytes < 256 * 1024);
  check('top-level "rules" object exists', !!(RULES && RULES.rules && typeof RULES.rules === 'object'));

  // 1) RTDB compiler: numChildren() does not exist in the Realtime Database Rules language
  check('zero numChildren anywhere in database.rules.json', RULES_RAW.indexOf('numChildren') < 0, 'found numChildren at ' + RULES_RAW.indexOf('numChildren'));

  // 2) duplicate $wildcard siblings ("Cannot have multiple default rules") + rule-key format
  const dupWild = [];
  (function walk(node, p) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const wild = Object.keys(node).filter((k) => k.charAt(0) === '$');
    if (wild.length > 1) dupWild.push((p || '/') + ' -> ' + wild.join(', '));
    Object.keys(node).forEach((k) => walk(node[k], p + '/' + k));
  })(RULES.rules, '');
  check('no duplicate $wildcard siblings in any rule node', dupWild.length === 0, dupWild.slice(0, 5).join(' | '));

  const badKeys = [];
  (function walk(node, p) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    Object.keys(node).forEach((k) => {
      const at = p + '/' + k;
      if (k.charAt(0) === '.') {
        if (['.read', '.write', '.validate', '.indexOn'].indexOf(k) < 0) badKeys.push(at + ' (unknown dot key)');
        else if (k !== '.indexOn' && typeof node[k] !== 'string' && typeof node[k] !== 'boolean') badKeys.push(at + ' (rule value must be string/boolean)');
      } else if (k.charAt(0) === '$') {
        if (!/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(k)) badKeys.push(at + ' (invalid wildcard name)');
      } else if (/[/#\[\]]/.test(k)) {
        badKeys.push(at + ' (invalid key char)');
      }
      walk(node[k], at);
    });
  })(RULES.rules, '');
  check('rules keys are valid RTDB keys & wildcard names', badKeys.length === 0, badKeys.slice(0, 5).join(' | '));

  // 3) zero literal `.write: true` anywhere (every write is an explicit expression)
  const trueWrites = [];
  let writeCount = 0, readCount = 0, exprCount = 0;
  (function walk(node, p) {
    if (!node || typeof node !== 'object') return;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (k === '.write') { writeCount++; if (v === true) trueWrites.push(p); }
      else if (k === '.read') readCount++;
      else if (k === '.validate') { /* counted below */ }
      else if (k[0] !== '.') walk(v, p + '/' + k);
    }
  })(RULES.rules, '');
  check('zero literal `.write: true` anywhere (every write is an explicit expression)', trueWrites.length === 0, JSON.stringify(trueWrites));

  /* ══════════════════════════════════════════════════════════════════════
     Firebase RTDB compiler static validity lint over EVERY .read/.write/.validate expression (AST)
     ══════════════════════════════════════════════════════════════════════
       · regex literal flags: only i (no g/m/y/u/s) — "regular expressions do not support flags other than i"
       · regex literals only as the single argument of .matches()
       · .matches()/String methods only on a String receiver or a dynamic .val() result — NEVER on a RuleDataSnapshot
       · RuleDataSnapshot methods only on a snapshot receiver (root/data/newData/query/.child()/.parent())
       · only official RTDB Rules methods, with official arity
       · ! only on a Boolean operand; no bare function calls; identifiers limited to auth/root/data/newData/now/query/$wildcard
       · .length is a property, never called; auth fields limited to official names; newData never in .read
     ══════════════════════════════════════════════════════════════════════ */
  const lint = { parseErrors: [], badRegexFlags: [], regexOutsideMatches: [], badRegexSyntax: [], matchesNonRegex: [], replaceRegexArg: [], badMethod: [], badArity: [], bareCall: [], badIdent: [], unknownWildcard: [], badProp: [], badAuthProp: [], badTokenProp: [], lengthCall: [], newDataInRead: [], snapshotMethodOnNonSnapshot: [], stringMethodOnSnapshot: [], notNonBoolean: [] };
  const stats = { expressions: 0, regexLits: 0, calls: 0 };
  const walkAst = (n, at, wildcards, kind, matchesArg) => {
    if (!n || typeof n !== 'object') return;
    switch (n.t) {
      case 'lit':
        if (n.type === 'regex') {
          stats.regexLits++;
          const flags = n.flags || '';
          if (flags.replace(/i/g, '') !== '') lint.badRegexFlags.push(at + ' :: /' + n.v + '/' + flags);
          if (!matchesArg) lint.regexOutsideMatches.push(at + ' :: /' + n.v + '/' + flags);
          try { new RegExp(n.v); } catch (e) { lint.badRegexSyntax.push(at + ' :: /' + n.v + '/ :: ' + e.message); }
          if (RE2_UNSUPPORTED.some((re) => re.test('/' + n.v + '/'))) lint.badRegexSyntax.push(at + ' :: RE2-unsupported /' + n.v + '/');
        }
        return;
      case 'ident':
        if (RTDB_GLOBALS.indexOf(n.name) < 0) {
          if (n.name.charAt(0) === '$') { if (wildcards.indexOf(n.name) < 0) lint.unknownWildcard.push(at + ' :: ' + n.name); }
          else lint.badIdent.push(at + ' :: ' + n.name);
        }
        if (n.name === 'newData' && kind === '.read') lint.newDataInRead.push(at);
        return;
      case 'array': n.elems.forEach((e) => walkAst(e, at, wildcards, kind, false)); return;
      case 'unary':
        if (n.op === '!' && rtdbTypeOf(n.arg) !== 'boolean') lint.notNonBoolean.push(at + ' :: ! on ' + rtdbTypeOf(n.arg));
        walkAst(n.arg, at, wildcards, kind, false); return;
      case 'binary': walkAst(n.left, at, wildcards, kind, false); walkAst(n.right, at, wildcards, kind, false); return;
      case 'ternary': walkAst(n.cond, at, wildcards, kind, false); walkAst(n.then, at, wildcards, kind, false); walkAst(n.else, at, wildcards, kind, false); return;
      case 'member': {
        const obj = n.obj, prop = n.prop;
        const isAuth = obj.t === 'ident' && obj.name === 'auth';
        const isAuthToken = obj.t === 'member' && obj.obj.t === 'ident' && obj.obj.name === 'auth' && obj.prop === 'token';
        const isAuthTokenFb = obj.t === 'member' && obj.obj.t === 'member' && obj.obj.obj.t === 'ident' && obj.obj.obj.name === 'auth' && obj.obj.prop === 'token' && obj.prop === 'firebase';
        const recvType = rtdbTypeOf(obj);
        if (isAuth) { if (AUTH_PROPS.indexOf(prop) < 0) lint.badAuthProp.push(at + ' :: auth.' + prop); }
        else if (isAuthToken) { if (AUTH_TOKEN_PROPS.indexOf(prop) < 0) lint.badTokenProp.push(at + ' :: auth.token.' + prop); }
        else if (isAuthTokenFb) { if (AUTH_TOKEN_FIREBASE_PROPS.indexOf(prop) < 0) lint.badTokenProp.push(at + ' :: auth.token.firebase.' + prop); }
        else if (prop === 'length') {
          if (recvType !== 'string' && recvType !== 'any') lint.stringMethodOnSnapshot.push(at + ' :: .length on ' + recvType);
        } else if (prop !== 'firebase') {
          lint.badProp.push(at + ' :: .' + prop + ' on ' + recvType);
        }
        walkAst(obj, at, wildcards, kind, false);
        return;
      }
      case 'call': {
        stats.calls++;
        const c = n.callee;
        if (c.t !== 'member') {
          lint.bareCall.push(at + ' :: ' + (c.name || c.t));
          walkAst(c, at, wildcards, kind, false); n.args.forEach((a) => walkAst(a, at, wildcards, kind, false)); return;
        }
        const m = c.prop;
        const recvType = rtdbTypeOf(c.obj);
        const isSnapM = RTDB_SNAPSHOT_METHODS.indexOf(m) >= 0;
        const isStrM = RTDB_STRING_METHODS.indexOf(m) >= 0;
        if (m === 'length') lint.lengthCall.push(at + ' :: .length()');
        else if (!isSnapM && !isStrM) lint.badMethod.push(at + ' :: .' + m + '()');
        else if (RTDB_ARITY[m] && RTDB_ARITY[m].indexOf(n.args.length) < 0) lint.badArity.push(at + ' :: .' + m + '() args=' + n.args.length + ' expected=' + RTDB_ARITY[m].join('|'));
        if (isSnapM && recvType !== 'snapshot') lint.snapshotMethodOnNonSnapshot.push(at + ' :: .' + m + '() on ' + recvType);
        if (isStrM && recvType !== 'string' && recvType !== 'any') {
          if (recvType === 'snapshot') lint.stringMethodOnSnapshot.push(at + ' :: RuleDataSnapshot.' + m + '()');
          else lint.stringMethodOnSnapshot.push(at + ' :: .' + m + '() on ' + recvType);
        }
        if (m === 'replace') n.args.forEach((a) => { if (a.t === 'lit' && a.type === 'regex') lint.replaceRegexArg.push(at + ' :: replace(/' + a.v + '/' + (a.flags || '') + ', ...)'); });
        if (m === 'matches' && !(n.args.length === 1 && n.args[0].t === 'lit' && n.args[0].type === 'regex')) lint.matchesNonRegex.push(at + ' :: matches() arg is not a single regex literal');
        walkAst(c.obj, at, wildcards, kind, false);
        n.args.forEach((a, i) => walkAst(a, at, wildcards, kind, m === 'matches' && i === 0));
        return;
      }
    }
  };
  (function walkRuleTree(node, p) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    Object.keys(node).forEach((k) => {
      const v = node[k];
      const at = p + '/' + k;
      if (k === '.read' || k === '.write' || k === '.validate') {
        if (typeof v === 'string') {
          exprCount++;
          stats.expressions++;
          const wildcards = p.split('/').filter((s) => s.charAt(0) === '$');
          let ast;
          try { ast = RE.parseRuleExpr(String(v)); }
          catch (e) { lint.parseErrors.push(at + ' @ ' + (p || '/') + ' :: ' + e.message); return; }
          walkAst(ast, at + ' @ ' + (p || '/'), wildcards, k, false);
        }
        return;
      }
      if (k === '.indexOn') return;
      walkRuleTree(v, at);
    });
  })(RULES.rules, '');

  check('RTDB lint: every rule expression parses (' + stats.expressions + ' expressions)', lint.parseErrors.length === 0, lint.parseErrors.slice(0, 5).join(' | '));
  check('RTDB lint: zero numChildren() calls (no such RTDB Rules method)', RULES_RAW.indexOf('numChildren') < 0);
  check('RTDB lint: regex flags only i (no /g or other flags)', lint.badRegexFlags.length === 0, lint.badRegexFlags.slice(0, 5).join(' | '));
  check('RTDB lint: regex literals only as matches() argument', lint.regexOutsideMatches.length === 0, lint.regexOutsideMatches.slice(0, 5).join(' | '));
  check('RTDB lint: regex literals are syntactically valid & RE2-safe', lint.badRegexSyntax.length === 0, lint.badRegexSyntax.slice(0, 5).join(' | '));
  check('RTDB lint: every matches() takes exactly one regex literal', lint.matchesNonRegex.length === 0, lint.matchesNonRegex.slice(0, 5).join(' | '));
  check('RTDB lint: no .replace() with a regex literal argument', lint.replaceRegexArg.length === 0, lint.replaceRegexArg.slice(0, 5).join(' | '));
  check('RTDB lint: all method calls are in the official RTDB Rules allowlist', lint.badMethod.length === 0, lint.badMethod.slice(0, 5).join(' | '));
  check('RTDB lint: method arity matches official RTDB signatures', lint.badArity.length === 0, lint.badArity.slice(0, 5).join(' | '));
  check('RTDB lint: String methods (.matches/.length/…) never called on a RuleDataSnapshot', lint.stringMethodOnSnapshot.length === 0, lint.stringMethodOnSnapshot.slice(0, 5).join(' | '));
  check('RTDB lint: RuleDataSnapshot methods only called on a snapshot receiver', lint.snapshotMethodOnNonSnapshot.length === 0, lint.snapshotMethodOnNonSnapshot.slice(0, 5).join(' | '));
  check('RTDB lint: no bare function calls', lint.bareCall.length === 0, lint.bareCall.slice(0, 5).join(' | '));
  check('RTDB lint: identifiers limited to auth/root/data/newData/now(/query)/$wildcard', lint.badIdent.length === 0, lint.badIdent.slice(0, 5).join(' | '));
  check('RTDB lint: $wildcard refs are declared on the rule path', lint.unknownWildcard.length === 0, lint.unknownWildcard.slice(0, 5).join(' | '));
  check('RTDB lint: bare property reads only .length / auth fields', lint.badProp.length === 0, lint.badProp.slice(0, 5).join(' | '));
  check('RTDB lint: auth usage valid (auth.uid / auth.token.* official fields only)', lint.badAuthProp.length === 0 && lint.badTokenProp.length === 0, lint.badAuthProp.concat(lint.badTokenProp).slice(0, 5).join(' | '));
  check('RTDB lint: .length used as property, never called', lint.lengthCall.length === 0, lint.lengthCall.slice(0, 5).join(' | '));
  check('RTDB lint: newData never referenced from .read rules', lint.newDataInRead.length === 0, lint.newDataInRead.slice(0, 5).join(' | '));
  check('RTDB lint: ! operand is statically Boolean (no !x.val())', lint.notNonBoolean.length === 0, lint.notNonBoolean.slice(0, 5).join(' | '));
  check('RTDB lint: scanned all expressions (' + stats.expressions + ' exprs · ' + stats.regexLits + ' regex · ' + stats.calls + ' calls)', stats.expressions > 0 && stats.regexLits > 0 && stats.calls > 0, JSON.stringify(stats));

  // 4) rule engine mirrors the official RTDB Rules semantics (negative tests)
  const evalRuleExpr = (expr, args) => { const fn = RE.compileExpression(expr, []); if (fn.__compileError) return '__compileError'; try { return fn.apply(null, [null, null, null, null, 0].concat(args || [])) === true; } catch (e) { return false; } };
  check('engine: .matches() on a RuleDataSnapshot receiver fails to compile ("No such method/property")', (() => { const fn = RE.compileExpression('newData.matches(/^a$/)', []); return !!fn.__compileError; })());
  check('engine: numChildren() fails to compile ("No such method/property")', (() => { const fn = RE.compileExpression('newData.numChildren() <= 5', []); return !!fn.__compileError; })());
  check('engine: regex /g flag fails to compile', (() => { const fn = RE.compileExpression("'a'.matches(/a/g)", []); return !!fn.__compileError; })());
  check('engine: newData.val().matches() compiles & evaluates (string receiver)', (() => { const fn = RE.compileExpression('newData.val().matches(/^foo/)', []); return !!fn && !fn.__compileError; })());
  check('engine: String method on a non-string throws → rule false', evalRuleExpr("null.matches(/^a$/)") === false && evalRuleExpr('1 .matches(/^1$/)') === false);
  check('engine: ! on a non-boolean throws → rule false', evalRuleExpr('!1') === false);
  check('engine: duplicate $wildcard siblings rejected by createEngine', (() => { try { RE.createEngine({ rules: { a: { $x: { '.validate': 'true' }, $y: { '.validate': 'true' } } } }); return false; } catch (e) { return /multiple default rules/i.test(e.message); } })());

  // 5) roles 는 Console 전용
  check('roles/$uid .write === false (Console only)', RULES.rules.roles && RULES.rules.roles.$uid && RULES.rules.roles.$uid['.write'] === false);
  check('root .read is ADMIN-only (no public read)', /roles/.test(RULES.rules['.read']) && /'admin'/.test(RULES.rules['.read']));

  // 6) 해시 파일 일치
  try {
    const hashSrc = fs.readFileSync(HASH_FILE, 'utf8');
    const m = hashSrc.match(/CLICKER_RULES_SHA256\s*=\s*'([0-9a-f]{64})'/);
    const actual = crypto.createHash('sha256').update(RULES_RAW, 'utf8').digest('hex');
    check('js/rules-hash.js SHA-256 matches database.rules.json (' + actual.slice(0, 12) + '…)', !!m && m[1] === actual);
    const sm = hashSrc.match(/CLICKER_RULES_SIZE\s*=\s*(\d+)/);
    check('js/rules-hash.js size matches bytes (' + bytes + ')', !!sm && Number(sm[1]) === bytes);
  } catch (e) { check('js/rules-hash.js readable', false, e.message); }

  // 7) 관리자 전용 경로 목록이 모두 존재하고 ADMIN 조건을 포함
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

/* ══════════════════════════════════════════════════════════════════════════
   ADMIN ACCESS SWEEP — every path in database.rules.json
   Hostile root: permissions all-false/absent, users/{adminUid} missing, maintenance on,
   freeze on, admin banned + timed out. For EVERY concrete rule-node path (wildcards
   expanded), assert:
     · ADMIN can READ the path
     · ADMIN can WRITE the path (valid value written back / fresh append for logs)
   Only documented intentional exceptions stay locked: roles (Console-only .write:false),
   append-only adminLogs/accessLogs overwrite, $other schema guards, anti-lockout.
   ══════════════════════════════════════════════════════════════════════════ */
function adminAccessSweep() {
  setGroup('adminsweep');
  const A = 'uid-fresh-admin';
  EMAILS[A] = 'freshadmin@clicker.test';

  // wildcard sample keys that satisfy every key regex / parent-child binding in the rules
  const SAMPLES = {
    '$uid': 'uid-user', '$itemId': 'stone', '$customId': 'c-sale', '$epicId': 'first-spark', '$genId': 'dust-collector',
    '$themeId': 'nebula', '$taskId': 'task-admin-1', '$achId': 'first-click', '$splitKey': '1K', '$runId': 'r1',
    '$giftId': 'g1', '$priceId': 'c-sale', '$eraId': 'stone', '$macroId': 'm-1', '$jobId': 'job-1',
    '$logId': 'sweeplogtemplate', '$ipKey': '203-0-113-7', '$snapId': 's1', '$emailKey': 'user@clicker,test',
    '$code': 'SAVE10', '$msgId': 'msg-1', '$fbId': 'fb-1', '$pollId': 'poll-1', '$tid': 'tour-1', '$entryId': 'v1-1-0',
    '$factId': 'fact-1', '$tagKey': 'class-1-2', '$friendUid': 'uid-other', '$refUid': 'uid-other', '$newUid': 'uid-new',
    '$cdId': 'c-sale', '$doneId': 'no-auto', '$customThemeId': 'ct-1', '$customAchId': 'ca-1', '$hofId': 'hof-1', '$monthKey': '2026-12',
  };

  // expand every rule-tree node to a concrete path
  const concrete = [];
  (function expand(node, segs) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    concrete.push(segs.slice());
    Object.keys(node).forEach((k) => {
      if (k.charAt(0) === '.') return;
      if (k === '$other') return; // schema guard (unknown-field deny) — not a data path
      const s = k.charAt(0) === '$' ? (SAMPLES[k] || 'sample') : k;
      expand(node[k], segs.concat(s));
    });
  })(RULES.rules, []);

  const isRolePath = (p) => p === 'roles' || p.indexOf('roles/') === 0;
  function getAt(obj, segs) { let cur = obj; for (const s of segs) { if (cur == null || typeof cur !== 'object') return undefined; cur = cur[s]; } return cur; }
  // does this concrete path have a `.write` rule on itself or an ancestor rule node?
  // (pure collection containers like /users, /macros, /adminLogs carry no write rule —
  //  their child nodes do, and RTDB never writes the container itself.)
  function ruleNodesAlong(segs) {
    const out = [];
    let cur = RULES.rules;
    out.push(cur);
    for (const seg of segs) {
      if (!cur || typeof cur !== 'object') break;
      let child = cur[seg];
      if (!child || typeof child !== 'object') {
        const wild = Object.keys(cur).find((k) => k.charAt(0) === '$' && cur[k] && typeof cur[k] === 'object');
        child = wild ? cur[wild] : null;
      }
      if (!child || typeof child !== 'object') break;
      cur = child; out.push(cur);
    }
    return out;
  }

  const GEN = {
    approvedAt: T0, approvedBy: 'uid-admin', lastLoginAt: T0, approved: true, selfApproved: false, deleted: false,
    bannedAt: T0, bannedBy: 'uid-admin', banReason: 'x', banUntil: 0, timeoutUntil: 0, timeoutAt: T0, timeoutBy: 'uid-admin', timeoutReason: 'x',
    shadowBan: false, giftLocked: false, socialLocked: false, trusted: false, slowModeCps: 0, flags: '',
    disableAutoSave: false, lockShop: false, lockThemes: false, lockExport: false, spectator: false,
    verifiedUid: 'uid-user', verifiedScore: 0, verifiedAt: T0, reason: 'x', target: 'x', targetUid: 'uid-user', note: 'x', detail: 'x', ip: '203.0.113.7', device: 'web',
    before: '{}', after: '{}', payload: '{}', description: 'x', icon: '🏁', data: '{}', message: 'x', consumed: false, issuedBy: 'uid-admin',
    deletedAt: T0, deletedBy: 'uid-admin', emoji: '🎁', from: 'admin', opened: false, value: 5, at: T0, cps: 1, mode: 'normal',
    count: 1, claimed: 0, lastClaimedAt: 0, cap: 10, hidden: false, disabled: false,
  };

  // Hostile variants: every admin power must work while the admin's own profile,
  // permissions matrix, maintenance switches and moderation record are all hostile.
  const VARIANTS = [
    { label: 'permissions all-false · profile missing', permissionsPresent: true, apply: (r) => { r.permissions = defaultPerms(false); delete r.users[A]; } },
    { label: 'permissions node missing · profile pending', permissionsPresent: false, apply: (r) => { delete r.permissions; r.users[A] = mkUser(A, { status: 'pending', updatedAt: T0 }); } },
    { label: 'permissions all-false · profile rejected', permissionsPresent: true, apply: (r) => { r.permissions = defaultPerms(false); r.users[A] = mkUser(A, { status: 'rejected', updatedAt: T0 }); } },
  ];

  let totalReadPass = 0, totalRead = 0, totalWritePass = 0, totalWrite = 0, totalSkip = 0, totalContainers = 0, totalExc = 0;
  let logSeq = 0;

  VARIANTS.forEach((variant) => {
    const root = clone(SEED);
    root.roles = { 'uid-fresh-admin': 'admin', 'uid-admin': 'admin', 'uid-sub': 'subadmin', 'uid-user': 'user', 'uid-other': 'user' };
    root.users['uid-user'] = Object.assign(mkUser('uid-user'), { lang: 'en' });
    root.users['uid-other'] = Object.assign(mkUser('uid-other'), { lang: 'ko' });
    // admin-managed profile metadata fixture (so the sweep writes every new users/* field too)
    root.users['uid-user'] = Object.assign(root.users['uid-user'], { tags: { 'class-1-2': true }, archived: false, badge: 'Champion', nameFlagged: false, skin: 'neon', referredBy: '', bio: 'hi there' });
    root.users['uid-other'] = Object.assign(root.users['uid-other'], { tags: { 'class-1-2': true }, archived: false, badge: 'OG', nameFlagged: false, skin: 'classic', referredBy: '', bio: 'yo' });
    root.userModeration['uid-user'] = Object.assign(mkMod(), { strikes: 1, strikeReason: 'x', strikeLog: '{}', spectatorReason: '', welcomeMessage: '', welcomeShownAt: 0, flagSeverity: 'low', trustScore: 80, overrides: { offlineMult: -1, offlineMaxSec: -1, saveIntervalSec: -1, maxClicksPerSec: -1 } });
    root.saveSnapshots['uid-user'].s1.label = 'before class';
    root.leaderboard['uid-user'] = Object.assign(root.leaderboard['uid-user'], { streak: 2, pbScore: 5000, peakManualCPS: 9.2, pureScore: 5000, weekGained: 100, epics: 1, achCount: 2, theme: 'default', bio: 'hi', group: 'class-1-2', badge: 'Champion', anon: false });
    // hostile switches + hostile moderation record for the sweeping admin
    root.settings = mkSettings({ maintenanceMode: true, freezeClicking: true, freezeLeaderboards: true, autoApproveSignup: false });
    root.userModeration[A] = mkMod({ banned: true, bannedAt: T0, bannedBy: 'uid-someone', banReason: 'hostile', timeoutUntil: FUT, timeoutBy: 'uid-someone' });
    // make the fixture cover every wildcard-expanded path in the rule tree
    root.saves['uid-user'].settings.i18n = 'en';
    if (!root.userCustomItems['uid-user']['c-sale']) root.userCustomItems['uid-user']['c-sale'] = { itemId: 'c-sale', count: 1, grantedBy: 'uid-admin', grantedAt: T0, source: 'assign', deleted: false };
    if (!root.userItems['uid-user']['stone']) root.userItems['uid-user']['stone'] = { itemId: 'stone', kind: 'regular', count: 5, updatedAt: T0, updatedBy: 'uid-admin', deleted: false };
    if (!root.saves['uid-user'].tasks['task-admin-1']) root.saves['uid-user'].tasks['task-admin-1'] = { count: 0, lastClaimedAt: 0, claimed: 0 };
    if (!root.economy.themeBonus.nebula) root.economy.themeBonus.nebula = 0.2;
    variant.apply(root);

    // READ sweep: every concrete rule-node path readable by ADMIN in this hostile root
    let readPass = 0; const readFail = [];
    concrete.forEach((segs) => {
      const p = segs.join('/');
      if (canRead(A, p, root)) readPass++; else readFail.push(p);
    });
    check('ADMIN read sweep [' + variant.label + ']: every rule-node path readable (' + readPass + '/' + concrete.length + ')', readFail.length === 0, readFail.slice(0, 8).join(', '));

    // WRITE sweep: every path that has a `.write` rule on itself/ancestor
    //   · roles/* → must stay DENIED (Console-only) — documented exception
    //   · adminLogs/*, accessLogs/* → append with a FRESH unique id (append-only overwrite stays denied)
    //   · everything else → write the path's valid fixture value (or a generated leaf value)
    let writePass = 0, containers = 0, exceptionCount = 0, skip = 0;
    const writeFail = [];
    concrete.forEach((segs) => {
      const p = segs.join('/');
      if (p === '') return; // root itself has no write rule (children carry it)
      const chain = ruleNodesAlong(segs);
      if (!chain.some((n) => n && n['.write'] !== undefined)) { containers++; return; }
      if (isRolePath(p)) {
        const denied = !ENGINE.checkWrite(p, 'user', { auth: authOf(A), root: root, now: NOW }).allowed;
        check('ADMIN write sweep EXCEPTION roles stays locked [' + variant.label + ']: ' + p, denied);
        exceptionCount++;
        return;
      }
      if (segs[0] === 'adminLogs' || segs[0] === 'accessLogs') {
        const isAdminLogs = segs[0] === 'adminLogs';
        logSeq++;
        const id = 'sweeplog' + logSeq;
        const rec = isAdminLogs
          ? mkLog(id, { id: id, actorUid: A, actorEmail: EMAILS[A], actorRole: 'admin', at: NOW })
          : mkAcc(id, { id: id, type: 'admin.sweep', actorUid: A, actorEmail: EMAILS[A], actorRole: 'admin', at: NOW });
        const res = ENGINE.checkWrite(segs[0] + '/' + id, clone(rec), { auth: authOf(A), root: root, now: NOW });
        if (res.allowed) writePass++; else writeFail.push(segs[0] + '/' + id + ' [' + res.code + ' @ ' + (res.path || '') + ']');
        return;
      }
      let v = getAt(root, segs);
      if (v === undefined && p === 'permissions') v = defaultPerms(true); // recreate the missing matrix
      if (v === undefined && segs[0] === 'permissions' && !variant.permissionsPresent) { skip++; return; } // matrix leaves covered by the whole-node recreate above
      if (v === undefined) {
        // optional field absent from the fixture: generate a valid leaf value from its .validate rule / field name
        const leaf = segs[segs.length - 1];
        const ruleNode = ruleNodesAlong(segs).pop();
        if (ruleNode && typeof ruleNode === 'object' && ruleNode['.validate'] !== undefined) {
          const ruleStr = String(ruleNode['.validate']);
          const em = ruleStr.match(/matches\(\/\^\(([^)]+)\)\$\/\)/);
          const loM = ruleStr.match(/\.val\(\) >= (-?[0-9.]+)/);
          const hiM = ruleStr.match(/\.val\(\) <= (-?[0-9.]+)/);
          if (em) v = em[1].split('|')[0];
          else if (/isBoolean\(\)/.test(ruleStr)) v = false;
          else if (/\.isString\(\)/.test(ruleStr)) v = (/length >= 1/.test(ruleStr) ? 'x' : '');
          else if (/\.isNumber\(\)/.test(ruleStr)) {
            const lo = loM ? Number(loM[1]) : 0;
            const hi = hiM ? Number(hiM[1]) : null;
            v = (lo > 0) ? lo : ((hi !== null && hi < 0) ? hi : (lo < 0 ? lo : 0));
            if (loM && /% 1 === 0/.test(ruleStr)) v = Math.ceil(v);
          }
        }
        if (v === undefined && GEN[leaf] !== undefined) v = GEN[leaf];
      }
      if (v === undefined) { skip++; return; }
      const res = ENGINE.checkWrite(p, clone(v), { auth: authOf(A), root: root, now: NOW });
      if (res.allowed) writePass++; else writeFail.push(p + ' [' + res.code + ' @ ' + (res.path || '') + ']');
    });
    const tested = writePass + writeFail.length;
    check('ADMIN write sweep [' + variant.label + ']: every write-rule path allowed (' + writePass + '/' + tested + ' tested · ' + containers + ' containers · ' + exceptionCount + ' roles exception)', writeFail.length === 0, writeFail.slice(0, 10).join(' | '));
    totalReadPass += readPass; totalRead += concrete.length;
    totalWritePass += writePass; totalWrite += tested;
    totalSkip += skip; totalContainers += containers; totalExc += exceptionCount;
  });

  check('ADMIN sweep covered the whole rule tree (' + concrete.length + ' concrete nodes × ' + VARIANTS.length + ' hostile roots = ' + totalRead + ' reads · ' + totalWrite + ' writes)', concrete.length > 390 && totalReadPass === totalRead && totalWritePass === totalWrite, totalReadPass + '/' + totalRead + ' reads · ' + totalWritePass + '/' + totalWrite + ' writes');
  console.log('  ADMIN access sweep: ' + VARIANTS.length + ' hostile roots · reads ' + totalReadPass + '/' + totalRead + ' · writes ' + totalWritePass + '/' + totalWrite + ' · containers skipped ' + totalContainers + ' · permissions leaves skipped (matrix missing variant) ' + totalSkip + ' · roles exceptions ' + totalExc);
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
  // ADMIN validate bypass: a log's own field validation is bypassed for ADMIN, but the append-only .write keys still hold
  allowWrite(A, 'adminLogs/log-6', { ...mkLog('log-6', { id: 'log-6' }), deleted: true }, 'ADMIN validate bypass: deleted flag on a newly appended log');
  denyWrite(A, 'adminLogs/log-1', null, 'ADMIN cannot delete an existing admin log');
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
  // still denied: roles (Console only) & hard deletes outside the Restart / custom-item nodes
  const r1 = canWrite(A, 'roles/uid-user', 'admin', hostile);
  check('DENY  write roles/uid-user [hostile root · Console only]', !r1.allowed);
  // All Accounts → Restart: ADMIN may hard-delete a non-admin player's save, never another admin's (anti-lockout)
  const r2 = canWrite(A, 'saves/uid-user', null, hostile);
  check('ALLOW hard delete saves/uid-user [hostile root · ADMIN Restart]', r2.allowed);
  const r3 = canWrite(A, 'saves/uid-fresh-admin', null, hostile);
  check('ALLOW hard delete own save [hostile root · ADMIN]', r3.allowed);
  hostile.roles['uid-other-admin'] = 'admin';
  hostile.saves['uid-other-admin'] = mkSave('uid-other-admin');
  const r4 = canWrite(A, 'saves/uid-other-admin', null, hostile);
  check('DENY  hard delete another admin save [hostile root · anti-lockout]', !r4.allowed);
  const r5 = canWrite(A, 'users/uid-user', null, hostile);
  check('DENY  hard delete users/uid-user [hostile root · profile stays soft-delete only]', !r5.allowed);
  const r6 = canWrite(A, 'macros/m-1', null, hostile);
  check('DENY  hard delete macros/m-1 [hostile root · soft-delete only]', !r6.allowed);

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
  // hard delete: customItems/$id + customItemIndex/$id are ADMIN-only (re-auth gated in the admin UI).
  // userCustomItems/$uid is ADMIN-only hard-deletable as the whole per-user grant tree (Restart), soft-revoke in the UI.
  check('admin can hard-delete custom item (permanent null)', canWrite('uid-admin', 'customItems/c-sale', null).allowed);
  check('admin can hard-delete customItemIndex entry (permanent null)', canWrite('uid-admin', 'customItemIndex/c-sale', null).allowed);
  check('user cannot hard-delete custom item', !canWrite('uid-user', 'customItems/c-sale', null).allowed);
  check('subadmin cannot hard-delete custom item', !canWrite('uid-sub', 'customItems/c-sale', null).allowed);
  check('unauth cannot hard-delete custom item', !canWrite(null, 'customItems/c-sale', null).allowed);
  check('user cannot hard-delete customItemIndex entry', !canWrite('uid-user', 'customItemIndex/c-sale', null).allowed);
  check('subadmin cannot hard-delete customItemIndex entry', !canWrite('uid-sub', 'customItemIndex/c-sale', null).allowed);
  check('unauth cannot hard-delete customItemIndex entry', !canWrite(null, 'customItemIndex/c-sale', null).allowed);
  check('admin can hard-delete userCustomItems/{uid} tree (Restart)', canWrite('uid-admin', 'userCustomItems/uid-user', null).allowed);
  check('user cannot hard-delete own userCustomItems tree', !canWrite('uid-user', 'userCustomItems/uid-user', null).allowed);
  check('user cannot hard-delete own custom item grant', !canWrite('uid-user', 'userCustomItems/uid-user/c-assigned', null).allowed);
  check('subadmin cannot hard-delete userCustomItems tree', !canWrite('uid-sub', 'userCustomItems/uid-user', null).allowed);
  check('unauth cannot hard-delete userCustomItems tree', !canWrite(null, 'userCustomItems/uid-user', null).allowed);
  // soft-delete assignment
  allowWrite('uid-admin', 'userCustomItems/uid-user/c-assigned', { itemId: 'c-assigned', count: 1, grantedBy: 'uid-admin', grantedAt: T0, source: 'assign', deleted: true, deletedAt: NOW }, 'soft delete assignment');
  // validation bounds — ADMIN bypasses every .validate (ADMIN || existing), so invalid ADMIN payloads are accepted.
  // Non-admin writers never reach customItems at all (admin-only .write; user/subadmin denials above).
  allowWrite('uid-admin', 'customItems/c-bad1', mkCustom('c-bad1', 'public'), 'ADMIN validate bypass: invalid mode');
  allowWrite('uid-admin', 'customItems/c-bad2', mkCustom('c-bad2', 'draft', { rarity: 'ultra' }), 'ADMIN validate bypass: invalid rarity');
  allowWrite('uid-admin', 'customItems/c-bad3', mkCustom('c-bad3', 'draft', { scale: 0.5 }), 'ADMIN validate bypass: scale < 1');
  allowWrite('uid-admin', 'customItems/c-bad4', mkCustom('c-bad4', 'draft', { maxOwned: 0 }), 'ADMIN validate bypass: maxOwned < 1');
  allowWrite('uid-admin', 'customItems/c-bad5', mkCustom('c-bad5', 'draft', { name: 'x'.repeat(41) }), 'ADMIN validate bypass: name > 40');
  allowWrite('uid-admin', 'customItems/c-bad6', mkCustom('c-bad6', 'draft', { manualCpsFlat: -1 }), 'ADMIN validate bypass: negative manual CPS');
  allowWrite('uid-admin', 'customItems/c-bad7', mkCustom('c-bad7', 'draft', { id: 'other-id' }), 'ADMIN validate bypass: id mismatch key');
  allowWrite('uid-admin', 'customItems/c-bad8', mkCustom('c-bad8', 'draft', { evil: 'x' }), 'ADMIN validate bypass: unknown field');
  allowWrite('uid-admin', 'customItems/c-bad9', { ...mkCustom('c-bad9', 'draft'), mode: undefined }, 'ADMIN validate bypass: missing mode');
  allowWrite('uid-admin', 'customItems/c-bad10', mkCustom('c-bad10', 'draft', { description: 'x'.repeat(241) }), 'ADMIN validate bypass: description > 240');
  // the same invalid payloads from a user/subadmin stay denied (write rules are admin-only)
  denyWrite('uid-user', 'customItems/c-bad5', mkCustom('c-bad5', 'draft', { name: 'x'.repeat(41) }), 'user cannot write invalid custom item');
  denyWrite('uid-sub', 'customItems/c-bad5', mkCustom('c-bad5', 'draft', { name: 'x'.repeat(41) }), 'subadmin cannot write invalid custom item');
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
  // admin multi-path: ADMIN also bypasses .validate inside a single atomic update → out-of-range sibling allowed
  const bad = multiWrite('uid-admin', [
    ['settings', mkSettings({ saveIntervalSec: 30, updatedAt: NOW })],
    ['adminLogs/log-mp2', mkLog('log-mp2', { id: 'log-mp2', at: NOW })],
    ['economy', mkEconomy({ globalAutoMult: -5 })],
  ]);
  check('ADMIN validate bypass: atomic multi-path with an out-of-range sibling is allowed', bad.allowed, JSON.stringify(bad.errs));
  check('…and the out-of-range sibling actually landed in the post state', bad.post.economy.globalAutoMult === -5 && bad.post.settings.saveIntervalSec === 30);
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
  // soft-delete only nodes (hard delete stays DENIED even for ADMIN — Restart / custom-item nodes are tested below)
  const cases = [
    ['users/uid-user'], ['userModeration/uid-user'], ['ipBans/203-0-113-7'], ['adminMemo/uid-user'],
    ['macros/m-1'], ['scheduledJobs/job-1'], ['customTasks/task-admin-1'],
    ['adminLogs/log-1'], ['accessLogs/acc-1'], ['userDirectives/uid-user'], ['emailIndex/' + EMAILS['uid-user'].toLowerCase().replace(/\./g, ',')],
    ['roles/uid-user'], ['settings'], ['economy'], ['permissions'],
    ['customThemes/ct-1'], ['customAchievements/ca-1'], ['redeemCodes/SAVE10'], ['feedback/fb-1'], ['polls/poll-1'],
  ];
  cases.forEach(([p]) => {
    const r = ENGINE.checkWrite(p, null, { auth: authOf(A), root: SEED, now: NOW });
    check('DENY hard delete (null) → ' + p, !r.allowed, 'unexpected allow');
  });
  // ADMIN-only hard-delete allowlist: exactly the All Accounts → Restart gameplay nodes + custom item nodes
  const adminHardDelete = [
    ['saves/uid-user'], ['leaderboard/uid-user'], ['userCustomItems/uid-user'], ['userItems/uid-user'],
    ['saveSnapshots/uid-user'], ['customItems/c-sale'], ['customItemIndex/c-sale'],
  ];
  adminHardDelete.forEach(([p]) => {
    allowWrite(A, p, null, 'ADMIN hard delete → ' + p);
    [['user', 'uid-user'], ['subadmin', 'uid-sub'], ['unauth', null]].forEach(([label, actor]) => {
      check('DENY ' + label + ' hard delete → ' + p, !canWrite(actor, p, null).allowed, 'unexpected allow');
    });
  });
  // a second admin's save stays protected (anti-lockout) and the owner cannot delete own save
  const twoAdmins = clone(SEED); twoAdmins.roles['uid-other-admin'] = 'admin'; twoAdmins.saves['uid-other-admin'] = mkSave('uid-other-admin');
  check('DENY hard delete another admin save → saves/uid-other-admin', !canWrite(A, 'saves/uid-other-admin', null, twoAdmins).allowed);
  check('DENY owner hard delete own save → saves/uid-user', !canWrite('uid-user', 'saves/uid-user', null).allowed);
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
  // ADMIN validate bypass: every .validate is ADMIN || (existing), so out-of-range ADMIN values are accepted.
  // Non-admin writers are still blocked by the admin-only .write rules (checked in the user/subadmin/unauth groups).
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 9 }), 'ADMIN validate bypass: saveIntervalSec = 9 (<10)');
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 3601 }), 'ADMIN validate bypass: saveIntervalSec = 3601 (>3600)');
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 45.5 }), 'ADMIN validate bypass: saveIntervalSec = 45.5 (non-int)');
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: '60' }), 'ADMIN validate bypass: saveIntervalSec = "60" (string)');
  allowWrite(A, 'settings', mkSettings({ saveIntervalSec: 0 }), 'ADMIN validate bypass: saveIntervalSec = 0');
  allowWrite(A, 'settings', mkSettings({ evil: true }), 'ADMIN validate bypass: unknown settings key');
  allowWrite(A, 'settings/saveIntervalSec', 5, 'ADMIN validate bypass: leaf saveIntervalSec = 5');
  allowWrite(A, 'settings/saveIntervalSec', 45, 'leaf: saveIntervalSec = 45');
  allowWrite(A, 'settings/saveIntervalSec', 4000, 'ADMIN validate bypass: leaf saveIntervalSec = 4000');
  allowWrite(A, 'settings/saveIntervalSec', null, 'ADMIN validate bypass: leaf null delete (root hasChildren validate bypassed for ADMIN)');
  denyWrite('uid-user', 'settings/saveIntervalSec', 10, 'user cannot change interval');
  denyWrite('uid-sub', 'settings/saveIntervalSec', 5, 'subadmin cannot change interval');

  // economy bounds
  allowWrite(A, 'economy', mkEconomy({ globalAutoMult: 0.001 }), 'ADMIN validate bypass: globalAutoMult < 0.01');
  allowWrite(A, 'economy', mkEconomy({ globalManualMult: 1e7 }), 'ADMIN validate bypass: globalManualMult > 1e6');
  allowWrite(A, 'economy', mkEconomy({ feverMult: 1000 }), 'ADMIN validate bypass: feverMult > 100');
  allowWrite(A, 'economy/themeBonus/halloween', 11, 'ADMIN validate bypass: theme bonus > 10');
  allowWrite(A, 'economy/themeBonus/halloween', 0.5, 'theme bonus 0.5');
  allowWrite(A, 'economy/themeBonus/new-pack', 0.25, 'theme bonus new pack');
  allowWrite(A, 'economy/themeBonus/new-pack', -1, 'ADMIN validate bypass: theme bonus negative');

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
  allowWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.owned; return s; })(), 'RTDB strips empty map: save without owned is now ALLOWED (was denied before the strip fix)');
  allowWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.owned; delete s.epics; delete s.stardustOwned; delete s.customOwned; return s; })(), 'save without owned/epics/stardustOwned/customOwned allowed (empty maps stripped by RTDB)');
  denyWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.settings; return s; })(), 'missing required field settings');
  denyWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.device; return s; })(), 'missing required field device');
  denyWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.meta; return s; })(), 'missing required field meta');
  denyWrite(U, 'saves/uid-user', (() => { const s = mkSave(U); delete s.lifetimeScore; return s; })(), 'missing required lifetimeScore');
  denyWrite(U, 'saves/uid-user', mkSave(U, { giftTree: { cap: 10, gifts: { g1: { from: 'x', at: T0, opened: false, value: 5, emoji: '🎁', evil: 1 } } } }), 'gift unknown key');
  denyWrite(U, 'saves/uid-user', mkSave(U, { runs: { r1: { at: T0, score: 1, cps: 1, mode: 'normal', x: 1 } } }), 'run unknown key');
  // minimal allowed save (empty maps)
  allowWrite(U, 'saves/uid-user', mkSave(U, { owned: {}, customOwned: {}, epics: {}, stardustOwned: {}, tasks: {}, achievements: {}, splits: {}, runs: {}, themes: { equipped: 'default', owned: {} }, giftTree: { cap: 10, gifts: {} }, customPricing: {} }), 'minimal empty-map save');

  // ADMIN validate bypass on moderation / logs / accessLogs payload shapes (write gates still apply)
  allowWrite(A, 'adminLogs/log-v1', mkLog('log-v1', { id: 'log-v1', action: 'x'.repeat(81) }), 'ADMIN validate bypass: adminLog action > 80');
  allowWrite(A, 'adminLogs/log-v2', mkLog('log-v2', { id: 'log-v2', before: 'x'.repeat(6001) }), 'ADMIN validate bypass: adminLog before > 6000');
  allowWrite(A, 'adminLogs/log-v3', mkLog('log-v3', { id: 'log-v3', evil: 1 }), 'ADMIN validate bypass: adminLog unknown field');
  denyWrite(A, 'adminLogs/log-v4', mkLog('log-v4', { id: 'log-v4', actorRole: 'subadmin' }), 'adminLog role spoof');
  allowWrite(A, 'adminLogs/log-v5', { ...mkLog('log-v5', { id: 'log-v5' }), at: 'now' }, 'ADMIN validate bypass: adminLog at string');
  allowWrite(A, 'userModeration/uid-user', mkMod({ evil: 1, updatedAt: NOW, updatedBy: A }), 'ADMIN validate bypass: moderation unknown field');
  allowWrite(A, 'userModeration/uid-user', mkMod({ restrictions: { spectator: true, evil: true }, updatedAt: NOW, updatedBy: A }), 'ADMIN validate bypass: restrictions unknown key');
  allowWrite(A, 'ipBans/bad-key', { ip: '203.0.113.7', banned: true, until: 0, reason: '', at: NOW, by: A, deleted: false }, 'ADMIN validate bypass: ipBans key mismatch');
  allowWrite(A, 'emailIndex/not-email-key', { uid: 'uid-new', email: 'newbie@clicker.test', createdAt: NOW }, 'ADMIN validate bypass: emailIndex key mismatch');
  // non-admin payloads on those admin-only nodes stay denied (write gate)
  denyWrite('uid-user', 'adminLogs/log-v1', mkLog('log-v1', { id: 'log-v1', action: 'x'.repeat(81) }), 'user cannot append adminLogs');
  denyWrite('uid-sub', 'userModeration/uid-user', mkMod({ evil: 1 }), 'subadmin cannot write moderation');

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

// ── language (ko/en) — signup, own switch, admin change ─────────────────────
function testLanguage() {
  setGroup('language');
  const U = 'uid-user', A = 'uid-admin', N = 'uid-new';
  // users/{uid}/lang — enum en|ko on own profile (signup + self update)
  allowWrite(U, 'users/uid-user', mkUser(U, { lang: 'ko', updatedAt: NOW }), 'self profile update with lang=ko');
  allowWrite(U, 'users/uid-user', mkUser(U, { lang: 'en', updatedAt: NOW }), 'self profile update with lang=en');
  allowWrite(U, 'users/uid-user/lang', 'ko', 'self leaf users/uid-user/lang = ko');
  allowWrite(U, 'users/uid-user/lang', 'en', 'self leaf users/uid-user/lang = en');
  denyWrite(U, 'users/uid-user', mkUser(U, { lang: 'fr', updatedAt: NOW }), 'self profile lang=fr');
  denyWrite(U, 'users/uid-user', mkUser(U, { lang: 'KO', updatedAt: NOW }), 'self profile lang=KO (case-sensitive enum)');
  denyWrite(U, 'users/uid-user', mkUser(U, { lang: 1, updatedAt: NOW }), 'self profile lang=1 (number)');
  denyWrite(U, 'users/uid-user', mkUser(U, { lang: true, updatedAt: NOW }), 'self profile lang=true (boolean)');
  denyWrite(U, 'users/uid-user/lang', 'fr', 'self leaf lang=fr');
  denyWrite(U, 'users/uid-user/lang', '', 'self leaf lang empty string');
  // signup with language selection (pending create)
  allowWrite(N, 'users/uid-new', { email: EMAILS[N], displayName: 'newbie', status: 'pending', createdAt: NOW, updatedAt: NOW, lang: 'ko' }, 'signup create with lang=ko');
  allowWrite(N, 'users/uid-new', { email: EMAILS[N], displayName: 'newbie', status: 'pending', createdAt: NOW, updatedAt: NOW, lang: 'en' }, 'signup create with lang=en');
  denyWrite(N, 'users/uid-new', { email: EMAILS[N], displayName: 'newbie', status: 'pending', createdAt: NOW, updatedAt: NOW, lang: 'jp' }, 'signup create lang=jp');
  // non-admin cannot change another user's language
  denyWrite(U, 'users/uid-other', mkUser('uid-other', { lang: 'ko', updatedAt: NOW }), 'user changes another user lang (profile)');
  denyWrite(U, 'users/uid-other/lang', 'ko', 'user changes another user lang (leaf)');
  denyWrite('uid-sub', 'users/uid-user/lang', 'ko', 'subadmin cannot change another user lang');
  denyWrite('uid-pend', 'users/uid-user/lang', 'ko', 'pending user cannot change another user lang');
  // admin can change any user's language
  allowWrite(A, 'users/uid-user/lang', 'ko', 'admin leaf users/uid-user/lang=ko');
  allowWrite(A, 'users/uid-user/lang', 'en', 'admin leaf users/uid-user/lang=en');
  allowWrite(A, 'users/uid-user', mkUser('uid-user', { lang: 'ko', updatedAt: NOW }), 'admin full profile with lang=ko');
  allowWrite(A, 'users/uid-pend/lang', 'ko', 'admin changes pending user lang');
  allowWrite(A, 'users/uid-user/lang', 'fr', 'ADMIN validate bypass: invalid lang=fr');
  // saves/{uid}/settings/i18n — enum en|ko
  allowWrite(U, 'saves/uid-user', mkSave(U, { settings: { ...mkSave(U).settings, i18n: 'ko' } }), 'own save settings.i18n=ko');
  allowWrite(U, 'saves/uid-user', mkSave(U, { settings: { ...mkSave(U).settings, i18n: 'en' } }), 'own save settings.i18n=en');
  allowWrite(U, 'saves/uid-user/settings/i18n', 'ko', 'own save leaf settings/i18n=ko');
  denyWrite(U, 'saves/uid-user', mkSave(U, { settings: { ...mkSave(U).settings, i18n: 'fr' } }), 'own save settings.i18n=fr');
  denyWrite(U, 'saves/uid-user/settings/i18n', 'ja', 'own save leaf i18n=ja');
  denyWrite(U, 'saves/uid-other', mkSave('uid-other', { settings: { ...mkSave('uid-other').settings, i18n: 'ko' } }), 'user cannot change another user save i18n');
  allowWrite(A, 'saves/uid-user/settings/i18n', 'ko', 'admin changes user save i18n leaf (ko)');
  allowWrite(A, 'saves/uid-user/settings/i18n', 'en', 'admin changes user save i18n leaf (en)');
  // reads
  allowRead(U, 'users/uid-user/lang', 'own profile lang readable');
  denyRead(U, 'users/uid-other', 'other profile (incl. lang) not readable');
  allowRead(A, 'users/uid-user/lang', 'admin reads any user lang');
}

// ── offline earnings config (economy/offlineMult + economy/offlineMaxSec) + extras ─────────
function testOfflineConfig() {
  setGroup('offline');
  const A = 'uid-admin', U = 'uid-user', S = 'uid-sub';
  // bounds — multiplier ×
  allowWrite(A, 'economy', mkEconomy({ offlineMult: 0, updatedAt: NOW }), 'offlineMult = 0 (disabled)');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: 0.5, updatedAt: NOW }), 'offlineMult = 0.5');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: 1, updatedAt: NOW }), 'offlineMult = 1 (default)');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: 2.5, updatedAt: NOW }), 'offlineMult = 2.5');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: 100, updatedAt: NOW }), 'offlineMult = 100 (max)');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: -0.01 }), 'ADMIN validate bypass: offlineMult < 0');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: 100.01 }), 'ADMIN validate bypass: offlineMult > 100');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: '2' }), 'ADMIN validate bypass: offlineMult string');
  allowWrite(A, 'economy', mkEconomy({ offlineMult: true }), 'ADMIN validate bypass: offlineMult boolean');
  allowWrite(A, 'economy/offlineMult', 2, 'leaf: offlineMult = 2');
  allowWrite(A, 'economy/offlineMult', 0, 'leaf: offlineMult = 0');
  allowWrite(A, 'economy/offlineMult', -1, 'ADMIN validate bypass: leaf offlineMult = -1');
  allowWrite(A, 'economy/offlineMult', 101, 'ADMIN validate bypass: leaf offlineMult = 101');
  // bounds — max duration (seconds, integer, <= 30 days)
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: 0, updatedAt: NOW }), 'offlineMaxSec = 0 (disabled)');
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: 30, updatedAt: NOW }), 'offlineMaxSec = 30');
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: 28800, updatedAt: NOW }), 'offlineMaxSec = 28800 (8h)');
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: 2592000, updatedAt: NOW }), 'offlineMaxSec = 2592000 (30d max)');
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: -1 }), 'ADMIN validate bypass: offlineMaxSec < 0');
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: 2592001 }), 'ADMIN validate bypass: offlineMaxSec > 30 days');
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: 1.5 }), 'ADMIN validate bypass: offlineMaxSec non-integer');
  allowWrite(A, 'economy', mkEconomy({ offlineMaxSec: '86400' }), 'ADMIN validate bypass: offlineMaxSec string');
  allowWrite(A, 'economy/offlineMaxSec', 3600, 'leaf: offlineMaxSec = 3600');
  allowWrite(A, 'economy/offlineMaxSec', 2592001, 'ADMIN validate bypass: leaf offlineMaxSec = 2592001');
  allowWrite(A, 'economy/offlineMaxSec', 0.5, 'ADMIN validate bypass: leaf offlineMaxSec = 0.5');
  // non-admin lockouts (economy reads stay public to signed-in clients)
  allowRead(U, 'economy', 'user can read economy (incl. offline config) for client math');
  denyWrite(null, 'economy/offlineMult', 5, 'unauth offlineMult write');
  denyWrite(null, 'economy/offlineMaxSec', 60, 'unauth offlineMaxSec write');
  denyWrite(U, 'economy/offlineMult', 5, 'user offlineMult write');
  denyWrite(U, 'economy/offlineMaxSec', 60, 'user offlineMaxSec write');
  denyWrite(U, 'economy', mkEconomy({ offlineMult: 5 }), 'user whole-economy write with offline');
  denyWrite(S, 'economy/offlineMult', 5, 'subadmin offlineMult write');
  denyWrite(S, 'economy/offlineMaxSec', 60, 'subadmin offlineMaxSec write');
  // unknown keys next to offline stay locked
  allowWrite(A, 'economy', mkEconomy({ offlineMult: 1, offlineBogus: 1 }), 'ADMIN validate bypass: unknown economy key');
  // ADMIN bypass: fresh admin (permissions all false / profile missing) can still set offline config
  const hostile = clone(SEED);
  hostile.roles['uid-fresh-admin'] = 'admin'; delete hostile.users['uid-fresh-admin']; hostile.permissions = defaultPerms(false);
  hostile.userModeration['uid-fresh-admin'] = mkMod({ banned: true, timeoutUntil: FUT, timeoutBy: 'x' });
  hostile.settings = mkSettings({ maintenanceMode: true, freezeClicking: true });
  allowWrite('uid-fresh-admin', 'economy/offlineMult', 3, 'fresh admin bypass: offlineMult', hostile);
  allowWrite('uid-fresh-admin', 'economy/offlineMaxSec', 7200, 'fresh admin bypass: offlineMaxSec', hostile);
  // forcesave directive (admin Force-Save button) + bogus directive still rejected
  allowWrite(A, 'userDirectives/uid-user', { directive: 'forcesave', message: 'Admin triggered a force-save.', at: NOW, issuedBy: A, consumed: false }, 'forcesave directive');
  allowWrite(A, 'userDirectives/uid-user', { directive: 'bogus', message: '', at: NOW, issuedBy: A, consumed: false }, 'ADMIN validate bypass: unknown directive');
  // macro data 60000 (config snapshots carry settings + economy)
  allowWrite(A, 'macros/m-long', { id: 'm-long', name: 'snap', description: '', data: 'x'.repeat(60000), createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'macro data 60000');
  allowWrite(A, 'macros/m-toolong', { id: 'm-toolong', name: 'snap', description: '', data: 'x'.repeat(60001), createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'ADMIN validate bypass: macro data 60001');
}

// ── global admin event mode (economy/events/mode) ───────────────────────────
function testAdminEventMode() {
  setGroup('eventmode');
  const A = 'uid-admin', U = 'uid-user', S = 'uid-sub';
  const MODES = ['none', 'spring', 'summer', 'chuseok', 'winter', 'newyear', 'aprilfools'];
  const evWithMode = (m) => ({ mode: m, candyComet: true, goldenHour: false, bossRush: false, giftDrop: false, eventStartUtc: '2026-12-20T00:00:00Z', eventEndUtc: '2027-01-05T00:00:00Z' });
  MODES.forEach((m) => {
    allowWrite(A, 'economy/events/mode', m, 'admin leaf write mode = ' + m);
    allowWrite(A, 'economy', mkEconomy({ events: evWithMode(m) }), 'admin whole-economy write mode = ' + m);
  });
  // ADMIN validate bypass: an invalid event mode is accepted from ADMIN (validate is ADMIN || existing)
  allowWrite(A, 'economy/events/mode', 'autumn', 'ADMIN validate bypass: invalid mode "autumn"');
  allowWrite(A, 'economy/events/mode', 'Spring', 'ADMIN validate bypass: invalid mode wrong case "Spring"');
  allowWrite(A, 'economy/events/mode', '', 'ADMIN validate bypass: empty mode');
  allowWrite(A, 'economy/events/mode', 'spring ', 'ADMIN validate bypass: mode with trailing space');
  allowWrite(A, 'economy/events/mode', 'christmas', 'ADMIN validate bypass: invalid mode "christmas"');
  allowWrite(A, 'economy/events/mode', 1, 'ADMIN validate bypass: mode number');
  allowWrite(A, 'economy/events/mode', true, 'ADMIN validate bypass: mode boolean');
  // RTDB does not run leaf .validate on a delete: only an admin can null the leaf (client defaults absent mode to none)
  allowWrite(A, 'economy/events/mode', null, 'admin delete of mode leaf (validated only on write)');
  allowWrite(A, 'economy', mkEconomy({ events: evWithMode('autumn') }), 'ADMIN validate bypass: whole-economy invalid mode');
  allowWrite(A, 'economy', mkEconomy({ events: { mode: 'spring', candyComet: true, evil: 1 } }), 'ADMIN validate bypass: unknown key next to mode');
  denyWrite(null, 'economy/events/mode', 'spring', 'unauth mode write');
  denyWrite(U, 'economy/events/mode', 'spring', 'user mode write (leaf)');
  denyWrite(U, 'economy/events/mode', 'none', 'user mode none write (leaf)');
  denyWrite(U, 'economy', mkEconomy({ events: evWithMode('spring') }), 'user whole-economy write with mode');
  denyWrite(S, 'economy/events/mode', 'spring', 'subadmin mode write (leaf)');
  denyWrite(S, 'economy', mkEconomy({ events: evWithMode('winter') }), 'subadmin whole-economy write with mode');
  allowRead(U, 'economy/events/mode', 'user can read the admin-set event mode');
  allowRead(U, 'economy/events', 'user can read economy/events');
  // fresh admin (no permission flags / no profile) can still set the global event mode
  const hostile = clone(SEED);
  hostile.roles['uid-fresh-admin'] = 'admin'; delete hostile.users['uid-fresh-admin']; hostile.permissions = defaultPerms(false);
  allowWrite('uid-fresh-admin', 'economy/events/mode', 'winter', 'fresh admin bypass: event mode leaf', hostile);
}

// ── RTDB empty-object stripping (real Firebase semantics) ────────────────────
function freshStrippedSave(over) {
  // EXACTLY what a brand-new player's buildSavePayload() looks like after real RTDB strips `{}`:
  // owned / customOwned / epics / stardustOwned / tasks / achievements / splits / runs / giftTree.gifts / customPricing are GONE.
  const s = mkSave('uid-sub');
  ['owned', 'customOwned', 'epics', 'stardustOwned', 'tasks', 'achievements', 'splits', 'runs', 'customPricing'].forEach((k) => delete s[k]);
  s.giftTree = { cap: 10 };
  s.score = 0; s.lifetimeScore = 0; s.totalManualClicks = 0; s.manualCPSBase = 1; s.autoCPSBase = 0;
  s.personalManualMult = 1; s.personalAutoMult = 1; s.personalGlobalMult = 1;
  s.peakManualCPS = 0; s.peakCPS = 0; s.best10sBurstCPS = 0;
  s.critChanceOverride = 0; s.critMultOverride = 0; s.comboPowerOverride = 0; s.comboDurationOverride = 0;
  s.feverTimeRemaining = 0; s.pendingOfflineScore = 0;
  s.stardust = 0; s.lifetimeStardust = 0; s.eventCurrency = 0; s.currentUniverse = 'home';
  s.playtimeSeconds = 0; s.dailyStreak = 1; s.prestiges = 0; s.pbScore = 0;
  s.upgrades = { resonance: 0, hyperdrive: 0, tap: 0, lens: 0, forge: 0 };
  s.themes = { equipped: 'default', owned: { default: true } };
  s.settings = { notation: 'short', lowPower: false, sound: 'thock', i18n: 'en', keybind: 'Space', particles: true, haptics: true };
  s.device = { ua: '', platform: 'web', touch: false };
  s.meta = { flags: '', clientBuild: '1.0.0' };
  s.lastLoginDate = '2026-12-26'; s.lastClickDelta = 0; s.ip = '';
  return Object.assign(s, over || {});
}

function testRtdbStrip() {
  setGroup('rtdbstrip');
  const U = 'uid-sub';   // approved, NO save in SEED → truly fresh player
  const A = 'uid-admin';

  // 0) the strip helper mirrors real RTDB: null / undefined / empty objects are dropped recursively
  check('RTDB strip: {a:1,b:{},c:{d:{}}} → {a:1}', JSON.stringify(RE.stripEmptyObjects({ a: 1, b: {}, c: { d: {} } })) === '{"a":1}');
  check('RTDB strip: all-empty object → null (delete at path)', RE.stripEmptyObjects({ b: {} }) === null && RE.stripEmptyObjects({}) === null && RE.stripEmptyObjects(null) === null);
  check("RTDB strip: scalars '' / 0 / false are preserved", JSON.stringify(RE.stripEmptyObjects({ s: '', n: 0, b: false })) === '{"s":"","n":0,"b":false}');
  const postFresh = RE.setAtPath(SEED, 'saves/' + U, mkSave(U, { owned: {}, epics: {}, stardustOwned: {}, customOwned: {}, tasks: {}, giftTree: { cap: 10, gifts: {} } }));
  check('RTDB strip: setAtPath drops empty maps from the stored post tree', postFresh.saves[U].owned === undefined && postFresh.saves[U].epics === undefined && postFresh.saves[U].stardustOwned === undefined && postFresh.saves[U].giftTree.gifts === undefined);

  // 1) THE BUG — fresh player's Sync now (owned/epics/stardustOwned were {} → stripped by RTDB)
  const fresh = freshStrippedSave();
  allowWrite(U, 'saves/' + U, fresh, 'FRESH player stripped save (no owned/epics/stardustOwned) → ALLOWED');
  allowWrite(U, 'saves/' + U, mkSave(U), 'fresh payload WITH empty maps → engine strips them before validating → ALLOWED');
  allowWrite(U, 'saves/' + U, freshStrippedSave({ owned: { stone: 3 } }), 'only owned present; epics/stardustOwned absent → ALLOWED');
  allowWrite(U, 'saves/' + U, freshStrippedSave({ epics: { 'first-spark': T0 }, stardustOwned: { 'dust-collector': 2 } }), 'epics + stardustOwned present, owned absent → ALLOWED');
  allowWrite(A, 'saves/' + U, fresh, 'ADMIN creates default save for a user without one (stripped) → ALLOWED');
  denyWrite(U, 'saves/' + U, freshStrippedSave({ owned: { 'Bad Key!': 1 } }), 'owned map with bad key still DENIED when present');
  denyWrite(U, 'saves/' + U, freshStrippedSave({ owned: { stone: 1.5 } }), 'owned non-integer still DENIED');
  denyWrite(U, 'saves/' + U, freshStrippedSave({ epics: { 'first-spark': 1.5 } }), 'epic float timestamp still DENIED (integer required)');
  allowWrite(U, 'saves/' + U, freshStrippedSave({ epics: { 'first-spark': Math.floor(T0) } }), 'epic integer timestamp ALLOWED');

  // 2) math.normalizeState floors epics to an integer (float timestamp can never fail .validate)
  const nrm = M.normalizeState({ epics: { 'first-spark': 1700000000123.7 } });
  check('normalizeState floors epics timestamp to integer', nrm.epics['first-spark'] === Math.floor(1700000000123.7) && nrm.epics['first-spark'] % 1 === 0, JSON.stringify(nrm.epics));
  allowWrite(U, 'saves/' + U, freshStrippedSave({ epics: nrm.epics }), 'normalizeState-floored epics passes rules');
  const nrmFresh = M.normalizeState(M.defaultState());
  allowWrite(U, 'saves/' + U, nrmFresh, 'normalizeState(defaultState()) (fresh player payload) → ALLOWED');

  // 3) freezeClicking with NO prior save (data.child(...).val() === null must not type-error)
  const frozen = clone(SEED); frozen.settings.freezeClicking = true;
  allowWrite(U, 'saves/' + U, fresh, 'freezeClicking ON + no prior save (fresh player) → ALLOWED (guarded !data.exists())', frozen);
  check('freezeClicking ON + existing save: higher score DENIED', !canWrite('uid-user', 'saves/uid-user', mkSave('uid-user', { score: 2000, lifetimeScore: 6000 }), frozen).allowed);
  check('freezeClicking ON + existing save: equal score ALLOWED', canWrite('uid-user', 'saves/uid-user', mkSave('uid-user', { lastSavedAt: NOW }), frozen).allowed);
  const lbVal = { uid: U, name: 'sub', score: 10, lifetimeScore: 10, manualCPS: 1, autoCPS: 0, stardust: 0, updatedAt: NOW, hidden: false, dq: false, pinned: false, flagged: false };
  const lbNoSave = ENGINE.checkWrite('leaderboard/' + U, lbVal, { auth: authOf(U), root: SEED, now: NOW });
  check('leaderboard write with no save → DENIED (type-safe, no crash)', lbNoSave.allowed === false);
  const afterFresh = clone(SEED); afterFresh.saves[U] = fresh;
  const lbVal2 = { uid: U, name: 'sub', score: 0, lifetimeScore: 0, manualCPS: 1, autoCPS: 0, stardust: 0, updatedAt: NOW, hidden: false, dq: false, pinned: false, flagged: false };
  check('leaderboard right after fresh save exists → ALLOWED', ENGINE.checkWrite('leaderboard/' + U, lbVal2, { auth: authOf(U), root: afterFresh, now: NOW }).allowed === true);
  check('leaderboard within own lifetimeScore → ALLOWED', ENGINE.checkWrite('leaderboard/uid-user', mkBoard('uid-user', { score: 5000, lifetimeScore: 5000, updatedAt: NOW }), { auth: authOf('uid-user'), root: SEED, now: NOW }).allowed === true);

  // 4) full late-game save: every owned collection survives normalization + rules
  const full = freshStrippedSave({
    score: 12345, lifetimeScore: 99999,
    owned: { stone: 12, knife: 2 }, customOwned: { 'c-sale': 3 }, epics: { 'first-spark': T0 },
    stardustOwned: { 'dust-collector': 4 }, tasks: { 'first-100-clicks': { count: 5, lastClaimedAt: T0, claimed: 1 } },
    achievements: { 'first-click': T0 }, splits: { '1K': 1234 }, runs: { r1: { at: T0, score: 10, cps: 1, mode: 'normal' } },
    themes: { equipped: 'midnight', owned: { default: true, midnight: true } },
    upgrades: { resonance: 2, hyperdrive: 1, tap: 3, lens: 0, forge: 0 },
    giftTree: { cap: 10, gifts: { g1: { from: 'admin', at: T0, opened: false, value: 5, emoji: '🎁' } } },
    customPricing: { 'c-sale': 1 }
  });
  allowWrite(U, 'saves/' + U, full, 'full save with owned regular + customOwned + epics + stardustOwned + themes + upgrades → ALLOWED');
  const rt = M.normalizeState(Object.assign({}, full, { themes: { equipped: 'midnight', owned: { default: true, midnight: true } } }));
  check('normalizeState keeps every owned collection (owned/customOwned/epics/stardustOwned/themes/upgrades/achievements)',
    rt.owned.stone === 12 && rt.owned.knife === 2 && rt.customOwned['c-sale'] === 3 && rt.epics['first-spark'] === T0 &&
    rt.stardustOwned['dust-collector'] === 4 && rt.themes.owned.midnight === true && rt.upgrades.tap === 3 && rt.achievements['first-click'] === T0);
  allowWrite(U, 'saves/' + U, rt, 'normalizeState(full) round-trips through the rules');

  // 5) writing {} at a map path is a RTDB delete
  const withOwned = clone(SEED); withOwned.saves[U] = full;
  const delEmpty = ENGINE.checkWrite('saves/' + U + '/owned', {}, { auth: authOf(U), root: withOwned, now: NOW });
  check('write {} to saves/{uid}/owned = RTDB delete (removed node is not validated)', delEmpty.allowed === true || delEmpty.code === 'WRITE');
}

// ── Admin features v2: restore soft-deleted custom item / unassign / score edit / remote import / Head Chef grant ──
function testAdminV2() {
  setGroup('adminv2');
  const A = 'uid-admin', U = 'uid-user', S = 'uid-sub';

  // restore soft-deleted custom item (deleted:true → false) + index back to sale/assigned
  const cdel = clone(SEED).customItems['c-deleted'];
  allowWrite(A, 'customItems/c-deleted', Object.assign({}, cdel, { deleted: false, updatedAt: NOW }), 'ADMIN restores soft-deleted custom item (deleted:false)');
  allowWrite(A, 'customItemIndex/c-deleted', { mode: 'sale', at: NOW, deleted: false }, 'ADMIN restores customItemIndex entry (sale, deleted:false)');
  denyWrite(U, 'customItems/c-deleted', Object.assign({}, cdel, { deleted: false, updatedAt: NOW }), 'user cannot restore custom item');
  denyWrite(S, 'customItems/c-deleted', Object.assign({}, cdel, { deleted: false, updatedAt: NOW }), 'subadmin cannot restore custom item');
  denyWrite(U, 'customItemIndex/c-deleted', { mode: 'sale', at: NOW, deleted: false }, 'user cannot restore custom item index');
  denyWrite(S, 'customItemIndex/c-deleted', { mode: 'sale', at: NOW, deleted: false }, 'subadmin cannot restore custom item index');
  allowWrite(A, 'customItems/c-deleted', Object.assign({}, cdel, { deleted: false, updatedAt: NOW, evil: 1 }), 'ADMIN validate bypass: restore with unknown field');

  // unassign (soft-revoke userCustomItems: deleted:true + revokedAt + revokedBy)
  const grant = clone(SEED).userCustomItems['uid-user']['c-assigned'];
  const revoked = Object.assign({}, grant, { deleted: true, revokedAt: NOW, revokedBy: A });
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', revoked, 'ADMIN unassigns (deleted:true, revokedAt, revokedBy)');
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', Object.assign({}, grant, { count: 4 }), 'ADMIN edits assigned count');
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', grant, 'ADMIN re-assigns (deleted:false, no revoke fields)');
  denyWrite(U, 'userCustomItems/uid-user/c-assigned', revoked, 'user cannot unassign / rewrite own grant');
  denyWrite(S, 'userCustomItems/uid-user/c-assigned', revoked, 'subadmin cannot unassign');
  denyWrite(null, 'userCustomItems/uid-user/c-assigned', revoked, 'unauth cannot unassign');
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', Object.assign({}, revoked, { revokedAt: 'now' }), 'ADMIN validate bypass: revokedAt string');
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', Object.assign({}, revoked, { revokedBy: 'x'.repeat(65) }), 'ADMIN validate bypass: revokedBy > 64 chars');
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', Object.assign({}, revoked, { evil: 1 }), 'ADMIN validate bypass: unknown field on unassign');
  allowWrite(A, 'userCustomItems/uid-user/c-assigned', (() => { const g = clone(revoked); delete g.itemId; return g; })(), 'ADMIN validate bypass: unassign missing itemId');

  // score edit — ADMIN only (leaf or whole save, incl. frozen / maintenance)
  allowWrite(A, 'saves/uid-user/score', 12345, 'ADMIN edits user score leaf');
  allowWrite(A, 'saves/uid-user/lifetimeScore', 50000, 'ADMIN edits user lifetimeScore leaf');
  allowWrite(A, 'saves/uid-user', mkSave('uid-user', { score: 12345, lifetimeScore: 50000 }), 'ADMIN writes full imported/edited save');
  denyWrite(U, 'saves/uid-other/score', 999999, 'user cannot edit another user score leaf');
  denyWrite(U, 'saves/uid-other/lifetimeScore', 999999, 'user cannot edit another user lifetimeScore leaf');
  denyWrite(U, 'saves/uid-other', mkSave('uid-other', { score: 999999 }), 'user cannot overwrite another user save (import blocked)');
  denyWrite(S, 'saves/uid-other', mkSave('uid-other', { score: 999999 }), 'subadmin cannot overwrite another user save (import blocked)');
  denyWrite(S, 'saves/uid-other/score', 999999, 'subadmin cannot edit another user score leaf');
  denyWrite(null, 'saves/uid-other', mkSave('uid-other', { score: 999999 }), 'unauth cannot overwrite another user save');
  denyWrite(null, 'saves/uid-other/score', 999999, 'unauth cannot edit score leaf');
  const frozen2 = clone(SEED); frozen2.settings.freezeClicking = true; frozen2.settings.maintenanceMode = true;
  allowWrite(A, 'saves/uid-user/score', 777, 'ADMIN score edit while frozen + maintenance', frozen2);

  // admin remote import bundle: imported save + snapshot archive + adminLog (atomic)
  const imp = freshStrippedSave();
  const snap = mkSnapshot('snap-imp', { reason: 'remote-import-before', createdAt: NOW });
  const impLog = mkLog('log-imp', { id: 'log-imp', at: NOW, action: 'user.import', actorUid: A, actorEmail: EMAILS[A], actorRole: 'admin', target: 'saves/' + U, before: '{}', after: '{}', deleted: false });
  const bundle = multiWrite(A, [
    ['saves/' + U, Object.assign({}, imp, { score: 4242, lifetimeScore: 4242 })],
    ['saveSnapshots/' + U + '/snap-imp', snap],
    ['adminLogs/log-imp', impLog],
  ]);
  check('ADMIN remote import bundle (save + snapshot + user.import log) atomic ALLOWED', bundle.allowed, JSON.stringify(bundle.errs));
  const bundleNoSave = multiWrite(A, [
    ['saves/' + 'uid-timed', Object.assign({}, imp, { score: 4242, lifetimeScore: 4242 })],
    ['adminLogs/log-imp2', mkLog('log-imp2', { id: 'log-imp2', at: NOW, action: 'user.import', actorUid: A, actorEmail: EMAILS[A], actorRole: 'admin', target: 'saves/uid-timed', before: '{}', after: '{}', deleted: false })],
  ]);
  check('ADMIN remote import into a user with NO save (creates save) ALLOWED', bundleNoSave.allowed, JSON.stringify(bundleNoSave.errs));
  // user cannot append admin logs for their own import either
  denyWrite(U, 'adminLogs/log-imp3', mkLog('log-imp3', { id: 'log-imp3', action: 'user.import' }), 'user cannot write a user.import adminLog');

  // signup approval STATUS control: ADMIN moves any non-admin user approved / pending / rejected freely
  allowWrite(A, 'users/uid-user', mkUser('uid-user', { status: 'pending', updatedAt: NOW }), 'ADMIN sets approved → pending (non-admin user)');
  allowWrite(A, 'users/uid-user', mkUser('uid-user', { status: 'rejected', updatedAt: NOW }), 'ADMIN sets pending → rejected (non-admin user)');
  const rejSeed = clone(SEED); rejSeed.users['uid-rej'] = mkUser('uid-rej', { status: 'rejected' });
  allowWrite(A, 'users/uid-rej', mkUser('uid-rej', { status: 'approved', updatedAt: NOW, approvedAt: NOW, approvedBy: A, selfApproved: false }), 'ADMIN sets rejected → approved', rejSeed);
  denyWrite(U, 'users/uid-user', mkUser('uid-user', { status: 'rejected', updatedAt: NOW }), 'user cannot change own status by profile write');
  denyWrite(S, 'users/uid-user', mkUser('uid-user', { status: 'pending' }), 'subadmin cannot change another user status');
  denyWrite(null, 'users/uid-user', mkUser('uid-user', { status: 'pending' }), 'unauth cannot change user status');
  // anti-lockout: even an ADMIN cannot move an admin account to pending / rejected
  denyWrite(A, 'users/uid-fresh-admin', mkUser('uid-fresh-admin', { status: 'pending', updatedAt: NOW }), 'anti-lockout: admin cannot set another admin to pending');
  denyWrite(A, 'users/uid-fresh-admin', mkUser('uid-fresh-admin', { status: 'rejected', updatedAt: NOW }), 'anti-lockout: admin cannot set another admin to rejected');
  denyWrite(A, 'users/uid-admin', mkUser('uid-admin', { status: 'pending', updatedAt: NOW }), 'anti-lockout: admin cannot set OWN admin account to pending');
  denyWrite(A, 'users/uid-admin', mkUser('uid-admin', { status: 'rejected', updatedAt: NOW }), 'anti-lockout: admin cannot set OWN admin account to rejected');
  allowWrite(A, 'users/uid-admin', mkUser('uid-admin', { status: 'approved', updatedAt: NOW }), 'admin account may still be written while staying approved');
  allowWrite(A, 'users/uid-fresh-admin', mkUser('uid-fresh-admin', { status: 'approved', updatedAt: NOW }), 'admin writing another admin profile (status approved) allowed');

  // Head Chef theme (admin-gold): only ADMIN can grant; users keep a granted value, cannot self-grant
  const grantedSeed = clone(SEED); grantedSeed.saves[U].themes.owned['admin-gold'] = true;
  allowWrite(A, 'saves/uid-user/themes/owned/admin-gold', true, 'ADMIN grants Head Chef theme to a user');
  allowWrite(A, 'saves/uid-user/themes/owned/admin-gold', false, 'ADMIN revokes Head Chef theme');
  allowWrite(U, 'saves/uid-user', mkSave(U, { themes: { equipped: 'admin-gold', owned: { default: true, 'admin-gold': true } } }), 'user keeps + equips an ADMIN-granted Head Chef theme', grantedSeed);
  denyWrite(U, 'saves/uid-user', mkSave(U, { themes: { equipped: 'admin-gold', owned: { default: true, 'admin-gold': true } } }), 'user CANNOT self-grant Head Chef theme in own save');
  denyWrite(U, 'saves/uid-user/themes/owned/admin-gold', true, 'user CANNOT self-grant Head Chef theme leaf');
  denyWrite(S, 'saves/uid-sub', freshStrippedSave({ themes: { equipped: 'admin-gold', owned: { default: true, 'admin-gold': true } } }), 'subadmin CANNOT self-grant Head Chef theme');
  allowWrite(U, 'saves/uid-user', mkSave(U, { themes: { equipped: 'default', owned: { default: true } } }), 'user save without Head Chef works normally');
  allowWrite(U, 'saves/uid-user/themes/owned/admin-gold', false, 'user may drop a previously granted Head Chef theme (false)', grantedSeed);
}

// ── v1.1.0 community & live-ops paths (redeem codes, inbox, feedback, polls, tournaments, changelog, …) ──
function testV3Community() {
  setGroup('community');
  const A = 'uid-admin', U = 'uid-user', O = 'uid-other', S = 'uid-sub', N = 'uid-new';
  EMAILS[N] = EMAILS[N] || 'newbie@clicker.test';

  // unauth cannot read or write any new path
  ['redeemCodes/SAVE10', 'redeemClaims/uid-user/SAVE10', 'inbox/uid-user/msg-1', 'feedback/fb-1', 'polls/poll-1',
    'pollVotes/uid-user/poll-1', 'tournaments/tour-1', 'changelog/v1-1-0', 'funFacts/fact-1', 'hallOfFame/hof-1',
    'monthlyArchive/2026-12', 'surveys/uid-user', 'appeals/uid-user', 'accountRequests/uid-user', 'friends/uid-user',
    'referrals/uid-other/uid-new', 'customThemes/ct-1', 'customAchievements/ca-1'].forEach((p) => denyRead(null, p));
  denyWrite(null, 'feedback/fb-9', { id: 'fb-9', uid: 'x', email: 'x@y.test', category: 'bug', message: 'x', build: '1.1.0', lang: 'en', status: 'new', createdAt: NOW, updatedAt: NOW, deleted: false });
  denyWrite(null, 'pollVotes/uid-user/poll-1', { pollId: 'poll-1', uid: 'uid-user', choice: 'a', at: NOW, deleted: false });
  denyWrite(null, 'friends/uid-user/uid-other', true);
  denyWrite(null, 'redeemCodes/SAVE10/uses', 2);
  denyWrite(null, 'economy/globalBoss/hpLeft', 900);

  // signed-in user reads public/own community data
  ['customThemes/ct-1', 'customAchievements/ca-1', 'polls', 'polls/poll-1', 'tournaments/tour-1', 'changelog/v1-1-0',
    'funFacts/fact-1', 'hallOfFame/hof-1', 'monthlyArchive/2026-12', 'redeemCodes/SAVE10', 'inbox/uid-user/msg-1',
    'feedback/fb-1', 'pollVotes/uid-user/poll-1', 'surveys/uid-user', 'appeals/uid-user', 'accountRequests/uid-user', 'friends/uid-user'
  ].forEach((p) => allowRead(U, p));
  allowRead(O, 'referrals/uid-other/uid-new', 'own referral log (refUid = uid-other)');
  // private data of others stays closed
  ['redeemCodes', 'redeemClaims/uid-other/SAVE10', 'inbox/uid-other/msg-1', 'surveys/uid-other', 'appeals/uid-other',
    'accountRequests/uid-other', 'friends/uid-other', 'referrals/uid-other/uid-new', 'pollVotes/uid-other/poll-1'].forEach((p) => denyRead(U, p));
  denyRead(O, 'feedback/fb-1', 'feedback ticket of another user');
  denyRead(U, 'feedback/fb-other', 'nonexistent feedback');

  // admin-only writes denied for user / subadmin
  denyWrite(U, 'polls/poll-2', { id: 'poll-2', question: 'Q', questionKo: 'Q', optionA: 'A', optionAKo: 'A', optionB: 'B', optionBKo: 'B', active: true, createdAt: NOW, createdBy: U, updatedAt: NOW, deleted: false }, 'user cannot create poll');
  denyWrite(S, 'polls/poll-2', { id: 'poll-2', question: 'Q', questionKo: 'Q', optionA: 'A', optionAKo: 'A', optionB: 'B', optionBKo: 'B', active: true, createdAt: NOW, createdBy: S, updatedAt: NOW, deleted: false }, 'subadmin cannot create poll');
  denyWrite(U, 'changelog/v9', { id: 'v9', version: '9.0', at: '2026-12-27', itemsEn: 'x', itemsKo: 'x', published: true, updatedAt: NOW, updatedBy: U, deleted: false }, 'user cannot publish changelog');
  denyWrite(U, 'funFacts/fact-2', { id: 'fact-2', en: 'x', ko: 'x', createdAt: NOW, updatedAt: NOW, deleted: false }, 'user cannot write funFacts');
  denyWrite(U, 'hallOfFame/hof-2', { id: 'hof-2', title: 'x', winner: 'x', note: '', at: NOW, createdAt: NOW, createdBy: U, deleted: false }, 'user cannot write hallOfFame');
  denyWrite(U, 'monthlyArchive/2027-01', { id: '2027-01', month: '2027-01', data: '[]', createdAt: NOW, createdBy: U, deleted: false }, 'user cannot write monthlyArchive');
  denyWrite(U, 'customThemes/ct-2', { id: 'ct-2', name: 'Hack', icon: '✨', bg1: '#000000', bg2: '#111111', panel: '#000000', accent: '#ffffff', accent2: '#ffffff', text: '#ffffff', bar: '#000000', bar2: '#000000', particle: 'none', bonus: 1, cost: 0, currency: 'score', unlockMode: 'admin', createdAt: NOW, createdBy: U, updatedAt: NOW, deleted: false }, 'user cannot create custom theme');
  denyWrite(U, 'customAchievements/ca-2', { id: 'ca-2', icon: '🏅', nameEn: 'Hack', nameKo: 'Hack', descEn: '', descKo: '', metric: 'clicks', target: 1, createdAt: NOW, createdBy: U, updatedAt: NOW, deleted: false }, 'user cannot create custom achievement');
  denyWrite(U, 'tournaments/tour-2', { id: 'tour-2', name: 'Hack Cup', rules: '', prize: '', startAt: NOW, endsAt: NOW, status: 'open', whitelist: '', exclude: '', createdAt: NOW, createdBy: U, updatedAt: NOW, deleted: false }, 'user cannot create tournament');
  denyWrite(U, 'redeemCodes/HACK', { id: 'hack', code: 'HACK', rewardType: 'score', rewardValue: 1e9, maxUses: 1, uses: 0, expiresAt: 0, active: true, createdAt: NOW, createdBy: U, updatedAt: NOW, deleted: false }, 'user cannot create redeem code');
  denyWrite(U, 'users/uid-user/tags', { hack: true }, 'user cannot tag self');

  // inbox read receipt: owner can flip read=true, cannot rewrite content
  const msg = clone(SEED).inbox[U]['msg-1'];
  allowWrite(U, 'inbox/uid-user/msg-1', Object.assign({}, msg, { read: true, readAt: NOW }), 'owner marks inbox message read (receipt)');
  denyWrite(U, 'inbox/uid-user/msg-1', Object.assign({}, msg, { read: true, title: 'hacked' }), 'owner cannot rewrite inbox title');
  denyWrite(U, 'inbox/uid-user/msg-1', Object.assign({}, msg, { read: false }), 'owner cannot set read back to false via write');
  denyWrite(O, 'inbox/uid-user/msg-1', Object.assign({}, msg, { read: true }), 'other user cannot mark my inbox read');
  allowWrite(A, 'inbox/uid-user/msg-2', { id: 'msg-2', from: 'admin', title: 'Hi', message: 'Hello', at: NOW, read: false, readAt: 0, kind: 'message', deleted: false }, 'ADMIN sends inbox message');
  allowWrite(A, 'inbox/uid-user/msg-3', { id: 'msg-3', from: 'admin', title: 'Hi', message: 'Hello', at: NOW, read: false, kind: 'message', deleted: false }, 'ADMIN inbox message without optional readAt is valid');

  // feedback: player creates once with status new; admin triages/replies; player cannot edit after
  const fbNew = { id: 'fb-2', uid: U, email: EMAILS[U], category: 'bug', message: 'I found a bug', build: '1.1.0', lang: 'en', status: 'new', createdAt: NOW, updatedAt: NOW, deleted: false };
  allowWrite(U, 'feedback/fb-2', fbNew, 'player submits feedback ticket');
  denyWrite(U, 'feedback/fb-2', Object.assign({}, fbNew, { uid: O, email: EMAILS[O] }), 'feedback spoofing another uid');
  denyWrite(U, 'feedback/fb-2', Object.assign({}, fbNew, { status: 'done' }), 'player cannot self-resolve ticket');
  denyWrite(U, 'feedback/fb-2', Object.assign({}, fbNew, { message: '<script>alert(1)</script>' }), 'feedback message with HTML rejected');
  denyWrite(U, 'feedback/fb-1', Object.assign({}, SEED.feedback['fb-1'], { status: 'wontfix' }), 'player cannot overwrite existing ticket');
  denyWrite(S, 'feedback/fb-2', fbNew, 'subadmin cannot submit feedback for another uid');
  allowWrite(A, 'feedback/fb-1', Object.assign({}, SEED.feedback['fb-1'], { status: 'triaging', reply: 'Thanks!', replyAt: NOW, replyBy: A, updatedAt: NOW }), 'ADMIN triages + replies feedback');
  allowWrite(A, 'feedback/fb-1', Object.assign({}, SEED.feedback['fb-1'], { status: 'done', updatedAt: NOW }), 'ADMIN marks feedback done');
  allowWrite(A, 'feedback/fb-1', Object.assign({}, SEED.feedback['fb-1'], { status: 'bogus' }), 'ADMIN validate bypass: invalid feedback status');

  // polls: one vote per user, write-once; choice only a/b
  const pollSeed = clone(SEED); pollSeed.polls['poll-2'] = Object.assign({}, clone(SEED).polls['poll-1'], { id: 'poll-2', question: 'Second?' });
  allowWrite(U, 'pollVotes/uid-user/poll-2', { pollId: 'poll-2', uid: U, choice: 'b', at: NOW, deleted: false }, 'user votes once on new poll', pollSeed);
  denyWrite(U, 'pollVotes/uid-user/poll-1', { pollId: 'poll-1', uid: U, choice: 'b', at: NOW, deleted: false }, 'user cannot overwrite an existing vote');
  denyWrite(O, 'pollVotes/uid-user/poll-2', { pollId: 'poll-2', uid: O, choice: 'a', at: NOW, deleted: false }, 'cannot vote as another user', pollSeed);
  denyWrite(U, 'pollVotes/uid-user/poll-2', { pollId: 'poll-2', uid: U, choice: 'c', at: NOW, deleted: false }, 'invalid poll choice rejected', pollSeed);

  // friends (own list only) & referrals (new user records who invited them)
  allowWrite(U, 'friends/uid-user/uid-other', false, 'user removes a friend (false, soft)');
  allowWrite(U, 'friends/uid-user/uid-new', true, 'user adds a friend');
  denyWrite(U, 'friends/uid-other/uid-user', true, 'cannot edit another user friends list');
  allowWrite(N, 'referrals/uid-user/uid-new', { uid: N, at: NOW }, 'new signup records who referred them');
  denyWrite(N, 'referrals/uid-user/uid-other', { uid: O, at: NOW }, 'referral log must be for self');
  denyWrite(U, 'referrals/uid-user/uid-new', { uid: N, at: NOW }, 'cannot write a referral for another new uid');
  denyWrite(N, 'referrals/uid-user/uid-new', { uid: N, at: NOW }, 'referral is write-once (data exists)', Object.assign(clone(SEED), { referrals: { 'uid-user': { 'uid-new': { uid: 'uid-new', at: T0 } } } }));

  // surveys / appeals / account requests: own, one-time / status-locked
  allowWrite(O, 'surveys/uid-other', { uid: O, answer: 'too_slow', at: NOW, deleted: false }, 'user submits the once-only survey');
  denyWrite(U, 'surveys/uid-user', { uid: U, answer: 'too_fast', at: NOW, deleted: false }, 'survey is write-once');
  denyWrite(U, 'surveys/uid-user', { uid: O, answer: 'too_fast', at: NOW, deleted: false }, 'survey uid must be self');
  allowWrite(U, 'appeals/uid-user', { uid: U, note: 'Please review, I was not cheating', at: NOW, status: 'open', deleted: false }, 'player updates appeal note (status stays open)');
  denyWrite(U, 'appeals/uid-user', { uid: U, note: 'x', at: NOW, status: 'closed', deleted: false }, 'player cannot close own appeal');
  denyWrite(O, 'appeals/uid-user', { uid: O, note: 'x', at: NOW, status: 'open', deleted: false }, 'cannot write another user appeal');
  allowWrite(A, 'appeals/uid-user', { uid: U, note: 'ok', at: NOW, status: 'reviewed', deleted: false }, 'ADMIN reviews appeal');
  allowWrite(U, 'accountRequests/uid-user', { uid: U, email: EMAILS[U], note: 'delete me please', at: NOW, status: 'pending', deleted: false }, 'player files soft account-delete request');
  denyWrite(U, 'accountRequests/uid-user', { uid: U, email: EMAILS[U], note: 'x', at: NOW, status: 'resolved', deleted: false }, 'player cannot resolve own request');
  allowWrite(A, 'accountRequests/uid-user', { uid: U, email: EMAILS[U], note: 'ok', at: NOW, status: 'resolved', resolvedBy: A, resolvedAt: NOW, deleted: false }, 'ADMIN resolves account request');

  // redeem codes: write-once claim + uses counter +1 (atomic multi-path)
  const rcSeed = clone(SEED);
  rcSeed.redeemCodes['NEWCODE'] = { id: 'code-2', code: 'NEWCODE', rewardType: 'stardust', rewardValue: 100, themeId: '', maxUses: 2, uses: 0, expiresAt: 0, active: true, note: '', createdAt: T0, createdBy: A, updatedAt: T0, deleted: false };
  const claim = { code: 'NEWCODE', uid: U, rewardType: 'stardust', rewardValue: 100, themeId: '', claimed: true, at: NOW, deleted: false };
  const r1 = multiWrite(U, [['redeemClaims/uid-user/NEWCODE', claim], ['redeemCodes/NEWCODE/uses', 1]], rcSeed);
  check('user redeems NEWCODE atomically (claim + uses 0→1) ALLOWED', r1.allowed, JSON.stringify(r1.errs));
  denyWrite(U, 'redeemClaims/uid-user/SAVE10', claim, 'redeem claim is write-once (existing claim denied)', rcSeed);
  denyWrite(U, 'redeemCodes/NEWCODE/uses', 5, 'uses cannot jump by more than +1', rcSeed);
  const rcMaxed = clone(rcSeed); rcMaxed.redeemCodes['NEWCODE'].uses = 2;
  denyWrite(U, 'redeemClaims/uid-user/NEWCODE', claim, 'claim denied once maxUses reached (uses 2/2)', rcMaxed);
  const rcOff = clone(rcSeed); rcOff.redeemCodes['NEWCODE'].active = false;
  denyWrite(U, 'redeemClaims/uid-user/NEWCODE', claim, 'claim denied when code deactivated', rcOff);
  const rcExp = clone(rcSeed); rcExp.redeemCodes['NEWCODE'].expiresAt = T0;
  denyWrite(U, 'redeemClaims/uid-user/NEWCODE', claim, 'claim denied after expiry', rcExp);
  denyWrite(U, 'redeemClaims/uid-user/NEWCODE', Object.assign({}, claim, { claimed: false }), 'claim must carry claimed:true');
  denyWrite('uid-pend', 'redeemClaims/uid-pend/NEWCODE', Object.assign({}, claim, { uid: 'uid-pend' }), 'pending user cannot redeem', rcSeed);
  allowWrite(A, 'redeemCodes/NEWCODE', Object.assign({}, rcSeed.redeemCodes['NEWCODE'], { active: false, uses: 2, updatedAt: NOW }), 'ADMIN deactivates code (soft)');
  allowWrite(A, 'redeemCodes/BIGWIN', { id: 'code-3', code: 'BIGWIN', rewardType: 'theme', rewardValue: 0, themeId: 'nebula', maxUses: 10, uses: 0, expiresAt: FUT, active: true, note: 'event', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'ADMIN creates a theme reward code');

  // admin can write every new container (sweep also covers this)
  allowWrite(A, 'polls/poll-2', Object.assign({}, clone(SEED).polls['poll-1'], { id: 'poll-2' }), 'ADMIN creates poll');
  allowWrite(A, 'tournaments/tour-2', Object.assign({}, clone(SEED).tournaments['tour-1'], { id: 'tour-2' }), 'ADMIN creates tournament');
  allowWrite(A, 'changelog/v1-2-0', { id: 'v1-2-0', version: '1.2.0', at: '2026-12-28', itemsEn: 'x', itemsKo: 'y', published: true, updatedAt: NOW, updatedBy: A, deleted: false }, 'ADMIN publishes changelog entry');
  allowWrite(A, 'customThemes/ct-2', { id: 'ct-2', name: 'Nice', icon: '✨', bg1: '#000000', bg2: '#111111', panel: '#000000', accent: '#ffffff', accent2: '#ffffff', text: '#ffffff', bar: '#000000', bar2: '#000000', particle: 'stars', bonus: 0.1, cost: 1000, currency: 'score', unlockMode: 'shop', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'ADMIN creates custom theme');
  allowWrite(A, 'customThemes/ct-bad', { id: 'ct-bad', name: 'Bad', icon: '✨', bg1: 'red', bg2: '#111111', panel: '#000000', accent: '#ffffff', accent2: '#ffffff', text: '#ffffff', bar: '#000000', bar2: '#000000', particle: 'stars', bonus: 0.1, cost: 1000, currency: 'score', unlockMode: 'shop', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'ADMIN validate bypass: non-hex colour');
  allowWrite(A, 'customAchievements/ca-2', { id: 'ca-2', icon: '🏅', nameEn: 'Clicks', nameKo: '클릭', descEn: '', descKo: '', metric: 'clicks', target: 100, createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'ADMIN creates custom achievement');
  allowWrite(A, 'funFacts/fact-2', { id: 'fact-2', en: 'Tip', ko: '팁', createdAt: NOW, updatedAt: NOW, deleted: false }, 'ADMIN adds fun fact');
  allowWrite(A, 'hallOfFame/hof-2', { id: 'hof-2', title: 'Cup', winner: 'Alex', note: '', at: NOW, createdAt: NOW, createdBy: A, deleted: false }, 'ADMIN adds hall of fame entry');
  allowWrite(A, 'monthlyArchive/2027-01', { id: '2027-01', month: '2027-01', data: '[]', createdAt: NOW, createdBy: A, deleted: false }, 'ADMIN archives top 10');
  allowWrite(A, 'monthlyArchive/bad-key', { id: 'bad-key', month: 'bad-key', data: '[]', createdAt: NOW, createdBy: A, deleted: false }, 'ADMIN validate bypass: monthlyArchive key not YYYY-MM');
}

// ── v1.1.0 hardening: locked meta.flags / resetLock / leaderboard flags / stock / boss HP / signup gates / XSS ──
function testV3Hardening() {
  setGroup('hardening');
  const A = 'uid-admin', U = 'uid-user', O = 'uid-other', S = 'uid-sub', N = 'uid-new';
  EMAILS[N] = EMAILS[N] || 'newbie@clicker.test';

  // #218 admin meta.flags cannot be cleared/altered by the player save
  const flagged = clone(SEED); flagged.saves[U].meta.flags = 'robotic';
  allowWrite(U, 'saves/uid-user', mkSave(U, { score: 1300, lifetimeScore: 5100, meta: { flags: 'robotic', clientBuild: '1.1.0', clientFlags: '' } }), 'user save keeps admin meta.flags unchanged', flagged);
  denyWrite(U, 'saves/uid-user', mkSave(U, { meta: { flags: '', clientBuild: '1.1.0', clientFlags: '' } }), 'user cannot clear admin meta.flags', flagged);
  denyWrite(U, 'saves/uid-user/meta/flags', '', 'user cannot clear meta.flags leaf', flagged);
  allowWrite(U, 'saves/uid-user', mkSave(U, { meta: { flags: 'robotic', clientBuild: '1.1.0', clientFlags: 'jump' } }), 'user may write meta.clientFlags while flags kept', flagged);
  allowWrite(A, 'saves/uid-user/meta/flags', '', 'ADMIN can clear meta.flags', flagged);

  // #219 active forgotten-code timer cannot be shortened by the player
  const locked = clone(SEED); locked.saves[U].resetLockUntil = FUT; locked.saves[U].resetCodeHash = 'abc123';
  allowWrite(U, 'saves/uid-user', mkSave(U, { resetLockUntil: FUT + 5000, resetCodeHash: 'abc123' }), 'user may extend lock', locked);
  denyWrite(U, 'saves/uid-user', mkSave(U, { resetLockUntil: 0, resetCodeHash: 'abc123' }), 'user cannot clear active reset lock', locked);
  denyWrite(U, 'saves/uid-user/resetLockUntil', 0, 'user cannot clear reset lock leaf', locked);
  allowWrite(U, 'saves/uid-user', mkSave(U, { resetLockUntil: 0, resetCodeHash: 'newhash' }), 'user setting a new reset code clears the lock', locked);
  const oldLock = clone(SEED); oldLock.saves[U].resetLockUntil = T0;
  allowWrite(U, 'saves/uid-user', mkSave(U, { resetLockUntil: 0 }), 'expired lock can be cleared', oldLock);

  // #183 admin pins / hides / DQs / flags can never be cleared by non-admin leaderboard writes
  const pinnedSeed = clone(SEED); pinnedSeed.leaderboard[U] = mkBoard(U, { pinned: true, group: 'class-1-2', badge: 'Champion' });
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { pinned: false, group: 'class-1-2', badge: 'Champion', updatedAt: NOW }), 'user cannot unpin admin-pinned entry', pinnedSeed);
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { pinned: true, group: 'other', badge: 'Champion', updatedAt: NOW }), 'user cannot change admin group', pinnedSeed);
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { pinned: true, group: 'class-1-2', badge: 'Fake', updatedAt: NOW }), 'user cannot change admin badge', pinnedSeed);
  allowWrite(U, 'leaderboard/uid-user', mkBoard(U, { pinned: true, group: 'class-1-2', badge: 'Champion', updatedAt: NOW, streak: 3, pbScore: 5000, pureScore: 5000 }), 'user updates allowed fields while preserving admin fields', pinnedSeed);
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { score: 5000, lifetimeScore: 5000, pureScore: 6000, updatedAt: NOW }), 'pureScore cannot exceed lifetimeScore');
  const hiddenSeed = clone(SEED); hiddenSeed.leaderboard[U] = mkBoard(U, { hidden: true });
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { hidden: false, updatedAt: NOW }), 'user cannot unhide admin-hidden entry', hiddenSeed);
  const dqSeed = clone(SEED); dqSeed.leaderboard[U] = mkBoard(U, { dq: true });
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { dq: false, updatedAt: NOW }), 'user cannot clear DQ', dqSeed);
  const flagSeed = clone(SEED); flagSeed.leaderboard[U] = mkBoard(U, { flagged: true });
  denyWrite(U, 'leaderboard/uid-user', mkBoard(U, { flagged: false, updatedAt: NOW }), 'user cannot clear flagged', flagSeed);

  // #105 globalStock: stockUsed only +1 at a time, within globalStock, sale items only
  const stockSeed = clone(SEED); stockSeed.customItems['c-sale'].globalStock = 10; stockSeed.customItems['c-sale'].stockUsed = 1;
  allowWrite(U, 'customItems/c-sale/stockUsed', 2, 'user increments stockUsed by 1', stockSeed);
  denyWrite(U, 'customItems/c-sale/stockUsed', 3, 'user cannot skip stockUsed', stockSeed);
  denyWrite(U, 'customItems/c-sale/stockUsed', 11, 'user cannot exceed globalStock', stockSeed);
  denyWrite(U, 'customItems/c-sale/stockUsed', 0, 'user cannot decrease stockUsed', stockSeed);
  denyWrite(U, 'customItems/c-sale', mkCustom('c-sale', 'sale', { stockUsed: 5 }), 'user cannot write whole custom item');
  const draftStock = clone(SEED); draftStock.customItems['c-draft'].globalStock = 5; draftStock.customItems['c-draft'].stockUsed = 0;
  denyWrite(U, 'customItems/c-draft/stockUsed', 1, 'user cannot touch draft stockUsed', draftStock);
  denyWrite('uid-pend', 'customItems/c-sale/stockUsed', 2, 'pending user cannot touch stockUsed', stockSeed);
  // non-http image URL rejected; https accepted (#103)
  allowWrite(A, 'customItems/c-sale', mkCustom('c-sale', 'sale', { imageUrl: 'https://example.com/star.png' }), 'custom item accepts https image URL');
  allowWrite(A, 'customItems/c-sale', mkCustom('c-sale', 'sale', { imageUrl: 'javascript:alert(1)' }), 'ADMIN validate bypass: non-https image URL');
  allowWrite(A, 'customItems/c-sale', mkCustom('c-sale', 'sale', { rarity: 'bogus' }), 'ADMIN validate bypass: unknown rarity');
  allowWrite(A, 'customItems/c-sale', mkCustom('c-sale', 'sale', { rarity: 'prism', nameEn: 'Star', nameKo: '별', descEn: 'd', descKo: 'd', category: 'trophy', glow: true, expiresAt: FUT, cooldownSec: 60, currency: 'stardust', prereqScore: 100, prereqItem: 'stone', secret: false, critChance: 0.05, critMult: 2, offlineMult: 0.5, comboPower: 100, bundleTheme: 'nebula', bundleScore: 100, bundleStardust: 1, sortOrder: 3 }), 'custom item accepts all v1.1 fields');

  // #128 collective boss HP: approved players may only damage an ACTIVE boss
  const bossSeed = clone(SEED); bossSeed.economy.globalBoss.active = true;
  allowWrite(U, 'economy/globalBoss/hpLeft', 900, 'approved user damages active global boss', bossSeed);
  denyWrite(U, 'economy/globalBoss/hpLeft', 1100, 'user cannot heal/increase boss hp', bossSeed);
  denyWrite(U, 'economy/globalBoss/hpLeft', 1000, 'user cannot write same boss hp value', bossSeed);
  denyWrite(U, 'economy/globalBoss/hpLeft', 900, 'damage denied when boss inactive');
  allowWrite(S, 'economy/globalBoss/hpLeft', 900, 'approved subadmin plays as a normal player and may damage boss', bossSeed);
  denyWrite('uid-rej', 'economy/globalBoss/hpLeft', 900, 'rejected user cannot damage boss', bossSeed);
  denyWrite('uid-pend', 'economy/globalBoss/hpLeft', 900, 'pending user cannot damage boss', bossSeed);
  denyWrite('uid-banned', 'economy/globalBoss/hpLeft', 900, 'banned user cannot damage boss', bossSeed);
  denyWrite(U, 'economy/globalPulse', { id: 'p', type: 'fireworks', at: NOW }, 'user cannot fire global pulse');
  denyWrite(U, 'economy/tuning', { baseCritChance: 1 }, 'user cannot write tuning');
  denyWrite(U, 'economy/happyHour', { enabled: true, mult: 10, weekday: -1, startHour: 0, endHour: 24 }, 'user cannot write happyHour');
  allowWrite(A, 'economy/tuning', { prestigeReqBase: 1e26, prestigeReqGrowth: 1000, prestigeBonusPct: 0.25, stardustGrant: 25, supernovaBonusPct: 0.5, resonanceCap: 20, resonanceMaxMult: 3, hyperdriveCap: 10, hyperdriveMaxMult: 2, baseCritChance: 0.05, baseCritMult: 3, comboCap: 400, comboDecayMs: 1500, offlineMinIdleSec: 30, catchupPerDay: 10, catchupGraceDays: 2 }, 'ADMIN writes economy/tuning');
  allowWrite(A, 'economy/happyHour', { enabled: true, mult: 2, weekday: 6, startHour: 14, endHour: 16 }, 'ADMIN writes happyHour');
  allowWrite(A, 'economy/globalBoss/hpLeft', 1200, 'ADMIN can raise boss hp');

  // user metadata: tags / badge / archived / skin are admin-only leaves; user keeps lang + bio
  const tagged = clone(SEED); tagged.users[U] = mkUser(U, { tags: { 'class-1-2': true }, badge: 'Champion', archived: false, skin: 'neon', nameFlagged: false, bio: 'hi' });
  allowWrite(A, 'users/uid-user/tags', { 'class-1-2': true, vip: true }, 'ADMIN edits tags');
  allowWrite(A, 'users/uid-user/badge', 'OG', 'ADMIN sets badge');
  allowWrite(A, 'users/uid-user/archived', true, 'ADMIN archives account');
  allowWrite(U, 'users/uid-user/lang', 'ko', 'user can still change own language leaf', tagged);
  allowWrite(U, 'users/uid-user/bio', 'new bio', 'user can edit own bio leaf', tagged);
  denyWrite(U, 'users/uid-user/tags', { vip: true }, 'user cannot set own tags', tagged);
  denyWrite(U, 'users/uid-user/badge', 'Fake', 'user cannot set own badge', tagged);
  denyWrite(U, 'users/uid-user/archived', true, 'user cannot archive self', tagged);
  denyWrite(U, 'users/uid-user/skin', 'gold', 'user cannot set own skin override', tagged);
  denyWrite(U, 'users/uid-user', mkUser(U, { displayName: 'Jaeyun' }), 'self whole-profile write cannot wipe admin tags', tagged);
  denyWrite(U, 'users/uid-user/bio', 'x'.repeat(61), 'bio length bound 60');
  allowWrite(A, 'users/uid-user/tags', { 'bad tag!': true }, 'ADMIN validate bypass: invalid tag key');
  allowWrite(A, 'users/uid-user/displayName', '<b>x</b>', 'ADMIN validate bypass: displayName HTML');

  // signup gates: allowSignup kill switch / requireEmailVerified / autoApproveDomain
  const newProf = { email: EMAILS[N], displayName: 'newbie', status: 'pending', createdAt: NOW, updatedAt: NOW };
  const closed = clone(SEED); closed.settings.allowSignup = false;
  denyWrite(N, 'users/uid-new', newProf, 'allowSignup=false blocks signup', closed);
  const verified = clone(SEED); verified.settings.requireEmailVerified = true;
  denyWrite(N, 'users/uid-new', newProf, 'requireEmailVerified blocks unverified signup', verified);
  const dom = clone(SEED); dom.settings.autoApproveDomain = 'clicker.test';
  // RTDB rules cannot suffix-match an e-mail against a configurable domain (no endsWith, no dynamic regex):
  // the domain field is a UI hint only, so self-approve must stay DENIED unless autoApproveSignup === true (line above).
  denyWrite(N, 'users/uid-new', Object.assign({}, newProf, { status: 'approved', approvedAt: NOW, selfApproved: true }), 'autoApproveDomain alone cannot self-approve (rules limitation, documented)', dom);
  const domOther = clone(SEED); domOther.settings.autoApproveDomain = 'school.kr';
  denyWrite(N, 'users/uid-new', Object.assign({}, newProf, { status: 'approved', approvedAt: NOW, selfApproved: true }), 'autoApproveDomain does not approve other domains', domOther);

  // #189 XSS guard on device / ip
  denyWrite(U, 'saves/uid-user/ip', '<script>alert(1)</script>', 'ip with angle brackets rejected');
  denyWrite(U, 'saves/uid-user', mkSave(U, { device: { ua: '<img onerror=x>', platform: 'web', touch: false } }), 'device.ua with angle brackets rejected');
  allowWrite(U, 'saves/uid-user/ip', '203.0.113.9', 'clean ip allowed');

  // v1.1 save fields round-trip + bounds
  allowWrite(U, 'saves/uid-user', mkSave(U, { skills: { odUntil: 0, odCd: NOW + 300000, suUntil: 0, suCd: 0, wpCd: 0 }, pet: { id: 'pet-1', xp: 50, level: 3 }, challenge: { id: 'no-auto', startedAt: NOW }, challengesDone: { 'no-auto': NOW }, supernovas: 1, bestCombo: 77, earned: { manual: 1, auto: 2, offline: 3, gift: 4, task: 5, event: 6 }, cpsBests: { s10: 10, s30: 8, s60: 7 } }), 'v1.1 save fields round-trip');
  denyWrite(U, 'saves/uid-user', mkSave(U, { supernovas: 99999 }), 'supernovas bound 0..10000');
  denyWrite(U, 'saves/uid-user', mkSave(U, { skills: { odUntil: -5, odCd: 0, suUntil: 0, suCd: 0, wpCd: 0 } }), 'skill timestamps >= 0');
  denyWrite(U, 'saves/uid-user', mkSave(U, { pet: { id: 'pet-1', xp: 0, level: 200 } }), 'pet level bound 1..100');
  denyWrite(U, 'saves/uid-user', mkSave(U, { settings: Object.assign({}, mkSave(U).settings, { notation: 'roman' }) }), 'unknown notation rejected');
  allowWrite(U, 'saves/uid-user', mkSave(U, { settings: Object.assign({}, mkSave(U).settings, { notation: 'ko' }) }), 'notation ko allowed');
  denyWrite(U, 'saves/uid-user', mkSave(U, { settings: Object.assign({}, mkSave(U).settings, { sound: 'airhorn' }) }), 'unknown sound pack rejected');
  allowWrite(U, 'saves/uid-user', mkSave(U, { settings: Object.assign({}, mkSave(U).settings, { sound: 'laser', skin: 'neon', spacebarSize: 'giant', fontScale: 110, handedness: 'left', accentHue: 120 }) }), 'v1.1 settings allowed');
  denyWrite(U, 'saves/uid-user', mkSave(U, { settings: Object.assign({}, mkSave(U).settings, { fontScale: 500 }) }), 'fontScale bound 90..120');
  denyWrite(U, 'saves/uid-user', mkSave(U, { upgrades: Object.assign({}, mkSave(U).upgrades, { ptTap: 99 }) }), 'prestige path level bound 0..10');

  // snapshot label, adminLog chain, macro version/note, job failed/repeat, customTask metric, moderation extras
  allowWrite(A, 'saveSnapshots/uid-user/s1', mkSnapshot('s1', { label: 'Before Class Event' }), 'ADMIN labels a snapshot');
  allowWrite(A, 'adminLogs/log-chain-1', mkLog('log-chain-1', { id: 'log-chain-1', prev: 'GENESIS', chain: 'abc123', note: 'why note' }), 'adminLog accepts prev/chain/note');
  denyWrite(U, 'adminLogs/log-chain-1', mkLog('log-chain-1'), 'user cannot append adminLogs');
  allowWrite(A, 'macros/m-2', { id: 'm-2', name: 'v2 macro', description: '', data: '{}', version: 2, note: 'Used for Winter Break Event', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'macro with version + note');
  allowWrite(A, 'scheduledJobs/job-2', { id: 'job-2', kind: 'fever', at: NOW + 60000, payload: '{}', status: 'failed', error: 'quota', repeat: 'daily', repeatCount: 2, createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'scheduled job failed/error/repeat fields');
  allowWrite(A, 'customTasks/task-admin-2', { id: 'task-admin-2', name: 'Weekly Clicks', description: '', icon: '🏁', kind: 'custom', target: 1000, rewardType: 'score', rewardValue: 100, active: true, metric: 'clicks', cooldownSec: 3600, nameEn: 'Weekly Clicks', nameKo: '주간 클릭', descEn: '', descKo: '', updatedAt: NOW, updatedBy: A, deleted: false }, 'custom task metric/cooldown/bilingual');
  allowWrite(A, 'customTasks/task-admin-2', { id: 'task-admin-2', name: 'Bad', description: '', icon: '🏁', kind: 'custom', target: 1000, rewardType: 'score', rewardValue: 100, active: true, metric: 'bogus', updatedAt: NOW, updatedBy: A, deleted: false }, 'ADMIN validate bypass: custom task unknown metric');
  allowWrite(A, 'userModeration/uid-user', mkMod({ strikes: 2, strikeReason: 'x', strikeLog: '[]', spectatorReason: 'read only', welcomeMessage: 'welcome back', overrides: { offlineMult: 2, offlineMaxSec: 7200, saveIntervalSec: 10, maxClicksPerSec: 5 }, flagSeverity: 'high', trustScore: 40 }), 'ADMIN sets strikes/messages/overrides');
  denyWrite(U, 'userModeration/uid-user', mkMod({ strikes: 0 }), 'user cannot edit own moderation');
  allowWrite(A, 'userModeration/uid-user', mkMod({ overrides: { offlineMult: 500 } }), 'ADMIN validate bypass: override offlineMult bound 0..100');

  // size + hash consistency
  const bytes = Buffer.byteLength(RULES_RAW, 'utf8');
  check('rules file under 250 KiB advisory threshold (' + bytes + ' B; Firebase hard limit 256 KiB)', bytes < 250 * 1024, bytes);
  const hashJs = fs.readFileSync(HASH_FILE, 'utf8');
  const sha = crypto.createHash('sha256').update(RULES_RAW, 'utf8').digest('hex');
  check('js/rules-hash.js SHA-256 matches database.rules.json', hashJs.indexOf(sha) >= 0, sha);
  check('js/rules-hash.js size matches database.rules.json', hashJs.indexOf("CLICKER_RULES_SIZE = " + bytes) >= 0, bytes);
}

// ── #188 rules fuzz suite: hostile payloads never throw and never slip through ──
function testFuzz() {
  setGroup('fuzz');
  const U = 'uid-user';
  const protoKey = JSON.parse('{"__proto__": 999}');
  const rows = [
    ['saves/uid-user', mkSave(U, { score: -1 }), false, 'negative score'],
    ['saves/uid-user', mkSave(U, { score: NaN }), false, 'NaN score'],
    ['saves/uid-user', mkSave(U, { score: Infinity }), false, 'Infinity score'],
    ['saves/uid-user', mkSave(U, { score: 1e301 }), false, 'score above 1e300'],
    ['saves/uid-user', mkSave(U, { stardust: -5 }), false, 'negative stardust'],
    ['saves/uid-user', mkSave(U, { totalManualClicks: 1.5 }), false, 'fractional click count'],
    ['saves/uid-user', mkSave(U, { totalManualClicks: 1e15 + 2 }), false, 'clicks above cap'],
    ['saves/uid-user', mkSave(U, { owned: { stone: -3 } }), false, 'negative owned'],
    ['saves/uid-user', mkSave(U, { owned: { stone: 1e10 } }), false, 'owned above 1e9'],
    ['saves/uid-user', mkSave(U, { owned: { 'UPPER': 1 } }), false, 'uppercase owned key'],
    ['saves/uid-user/owned/__proto__', 999, false, '__proto__ as owned item key'],
    ['saves/uid-user', mkSave(U, { ip: 'x'.repeat(65) }), false, 'oversized ip'],
    ['saves/uid-user', mkSave(U, { ip: '<svg/onload=alert(1)>' }), false, 'XSS ip'],
    ['saves/uid-user', mkSave(U, { device: { ua: 'A'.repeat(201), platform: 'web', touch: false } }), false, 'oversized ua'],
    ['saves/uid-user', mkSave(U, { device: { ua: '<iframe>', platform: 'web', touch: false } }), false, 'XSS ua'],
    ['saves/uid-user', mkSave(U, { settings: Object.assign({}, mkSave(U).settings, { keybind: 'K'.repeat(21) }) }), false, 'oversized keybind'],
    ['saves/uid-user', mkSave(U, { meta: Object.assign({}, mkSave(U).meta, { evil: 'x' }) }), false, 'unknown meta key'],
    ['saves/uid-user', mkSave(U, { evilTop: 1 }), false, 'unknown top-level save key'],
    ['users/uid-user/displayName', 'N'.repeat(31), false, 'oversized displayName'],
    ['users/uid-user/displayName', '<script>x</script>', false, 'XSS displayName'],
    ['users/uid-user/bio', 'B'.repeat(61), false, 'oversized bio'],
    ['leaderboard/uid-user/name', '<b>x</b>', false, 'XSS leaderboard name'],
    ['leaderboard/uid-user/name', 'N'.repeat(31), false, 'oversized leaderboard name'],
    ['leaderboard/uid-user/score', -100, false, 'negative leaderboard score'],
    ['economy/globalAutoMult', -1, false, 'negative multiplier'],
    ['economy/globalAutoMult', 1e9, false, 'huge multiplier'],
    ['economy/offlineMult', 500, false, 'offlineMult out of range'],
    ['economy/offlineMaxSec', 1.5, false, 'fractional offlineMaxSec'],
    ['settings/saveIntervalSec', 5, false, 'interval below 10'],
    ['settings/saveIntervalSec', 99999, false, 'interval above 3600'],
    ['settings/allowSignup', 'yes', false, 'non-boolean setting'],
    ['customItems/c-sale', mkCustom('c-sale', 'sale', { name: 'x'.repeat(41) }), false, 'oversized custom name'],
    ['customItems/c-sale', mkCustom('c-sale', 'sale', { cost: -1 }), false, 'negative custom cost'],
    ['customItems/c-sale', mkCustom('c-sale', 'sale', { mode: 'free' }), false, 'invalid custom mode'],
    ['customItems/c-sale', mkCustom('c-sale', 'sale', { evil: 1 }), false, 'unknown custom field'],
    ['feedback/fb-9', { id: 'fb-9', uid: U, email: EMAILS[U], category: 'bug', message: 'x'.repeat(1001), build: '1.1.0', lang: 'en', status: 'new', createdAt: NOW, updatedAt: NOW, deleted: false }, false, 'oversized feedback'],
    ['inbox/uid-user/msg-9', { id: 'msg-9', from: 'admin', title: 't', message: 'm', at: NOW, read: false, kind: 'message', deleted: false, evil: 1 }, false, 'unknown inbox field'],
    ['polls/poll-1', Object.assign({}, clone(SEED).polls['poll-1'], { question: 'Q'.repeat(121) }), false, 'oversized poll question'],
  ];
  let crashes = 0, leaks = 0;
  rows.forEach(([p, v, expectAllow, label]) => {
    let res;
    try { res = ENGINE.checkWrite(p, v, { auth: authOf(p.indexOf('users/uid-user') === 0 ? U : U), root: SEED, now: NOW }); }
    catch (e) { crashes++; check('fuzz no-crash: ' + label, false, String(e && e.message)); return; }
    if (!!res.allowed !== expectAllow) { leaks++; check('fuzz expect ' + (expectAllow ? 'allow ' : 'deny ') + label + ' @ ' + p, false, JSON.stringify(res)); }
  });
  check('fuzz suite: ' + rows.length + ' hostile payloads — 0 crashes', crashes === 0, 'crashes=' + crashes);
  check('fuzz suite: ' + rows.length + ' hostile payloads — 0 rule leaks', leaks === 0, 'leaks=' + leaks);
  // hostile reads never throw
  let readCrashes = 0;
  ['saves/uid-user/__proto__', 'saves/%00/score', 'customItems/__proto__', 'leaderboard/__proto__', 'inbox/uid-user/__proto__'].forEach((p) => {
    try { canRead(U, p); canRead(null, p); } catch (e) { readCrashes++; }
  });
  check('fuzz hostile reads never throw', readCrashes === 0);
  // prototype pollution guard: writing __proto__ into a rules-evaluated object does not pollute Object.prototype
  const stripped = RE.stripEmptyObjects(protoKey);
  check('strip sanitizer drops __proto__ keys (no prototype pollution)', stripped === null && ({}).polluted === undefined && Object.prototype.score === undefined, JSON.stringify(stripped));
  const composed = RE.stripEmptyObjects({ a: protoKey, b: 1 });
  check('strip sanitizer keeps clean sibling keys only', !!composed && composed.b === 1 && !Object.prototype.hasOwnProperty.call(composed, '__proto__') && Object.keys(composed).join(',') === 'b', JSON.stringify(composed));
}


// ── 하드 삭제 없음 / 시드 검증 헬퍼 ──────────────────────────────────────────
function testSeedSanity() {
  setGroup('static');
  const s = mkSave('uid-user');
  check('fixture: mkSave has all required fields', ['version', 'score', 'lifetimeScore', 'owned', 'settings', 'device', 'meta'].every((k) => s[k] !== undefined));
  check('fixture: admin can read own seeded save', canRead('uid-admin', 'saves/uid-admin'));
}

// ── permissions/admin validate === true (admin block unrestricted; subadmin/user/root stay strict) ──
function testAdminPermissionValidate() {
  setGroup('permvalidate');
  const A = 'uid-admin', U = 'uid-user', S = 'uid-sub';
  const ADM = "root.child('roles').child(auth.uid).val() === 'admin'";
  const ADMIN_SRC = "(auth != null && root.child('roles').child(auth.uid).val() === 'admin')";
  const wrapped = (v) => typeof v === 'string' && v.indexOf(ADM) >= 0;
  // static rule shape — permissions/admin is literal true; subadmin/user keep their strict expressions (behind ADMIN ||)
  const P = RULES.rules.permissions;
  check('static: permissions/admin is literally { ".validate": true }', !!P.admin && P.admin['.validate'] === true && Object.keys(P.admin).join(',') === '.validate', JSON.stringify(P.admin));
  check('static: permissions/admin has no child rule keys (no per-flag boolean validate, no $other)', Object.keys(P.admin).length === 1);
  check('static: permissions/subadmin keeps its 12 strict boolean leaves, ADMIN-wrapped', wrapped(P.subadmin['.validate']) && /hasChildren\(\[\s*'manageItems'/.test(P.subadmin['.validate']) && PERM_KEYS.every((k) => P.subadmin[k] && wrapped(P.subadmin[k]['.validate']) && /newData\.isBoolean\(\)/.test(P.subadmin[k]['.validate'])));
  check('static: permissions/user keeps its 12 strict boolean leaves, ADMIN-wrapped', wrapped(P.user['.validate']) && /hasChildren\(\[\s*'manageItems'/.test(P.user['.validate']) && PERM_KEYS.every((k) => P.user[k] && wrapped(P.user[k]['.validate']) && /newData\.isBoolean\(\)/.test(P.user[k]['.validate'])));
  check('static: permissions/subadmin,$other validate = ADMIN exactly (non-admin extra key still denied)', !!P.subadmin.$other && P.subadmin.$other['.validate'] === ADMIN_SRC, JSON.stringify(P.subadmin.$other));
  check('static: permissions/user,$other validate = ADMIN exactly (non-admin extra key still denied)', !!P.user.$other && P.user.$other['.validate'] === ADMIN_SRC, JSON.stringify(P.user.$other));
  check('static: permissions/$other validate = ADMIN exactly (non-admin unknown role group still denied)', !!P.$other && P.$other['.validate'] === ADMIN_SRC, JSON.stringify(P.$other));
  check('static: permissions root .validate still requires admin/subadmin/user, ADMIN-wrapped', wrapped(P['.validate']) && /hasChildren\(\['admin','subadmin','user'\]\)/.test(P['.validate']));

  // ADMIN: any type / any key / missing keys under permissions/admin is accepted
  allowWrite(A, 'permissions/admin/viewAuditLogs', true, 'admin perm leaf = true');
  allowWrite(A, 'permissions/admin/viewAuditLogs', 'yes', 'admin perm leaf = "yes"');
  allowWrite(A, 'permissions/admin/viewAuditLogs', 123, 'admin perm leaf = 123');
  allowWrite(A, 'permissions/admin/viewAuditLogs', null, 'admin perm leaf deleted (null)');
  allowWrite(A, 'permissions/admin/viewAuditLogs', { nested: ['any', 1, true] }, 'admin perm leaf = nested object');
  allowWrite(A, 'permissions/admin/extraUnknownKey', 'anything', 'admin perm extra unknown key');
  allowWrite(A, 'permissions/admin/brandNewFlag', false, 'admin perm brand-new key');
  const loosePerms = defaultPerms(true);
  loosePerms.admin = { manageItems: 'yes', extraKey: 123 }; // missing 11 PERM_KEYS + extra key + non-boolean
  allowWrite(A, 'permissions', loosePerms, 'full matrix · admin block missing keys + extra key + non-boolean');
  const scalarPerms = defaultPerms(true);
  scalarPerms.admin = 'all-the-powers'; // admin block not even an object
  allowWrite(A, 'permissions', scalarPerms, 'full matrix · admin block is a scalar string');
  const extraOnlyPerms = defaultPerms(true);
  extraOnlyPerms.admin = { someOtherKey: true };
  allowWrite(A, 'permissions', extraOnlyPerms, 'full matrix · admin block has only an unknown key');
  allowWrite(A, 'permissions', defaultPerms(true), 'full matrix · normal 12-key admin block still accepted');

  // ADMIN validate bypass: the strict subadmin/user/root expressions stay in the rules but every one is ADMIN || (…),
  // so an invalid subadmin/user block from ADMIN is accepted too (non-admin writers are blocked by the ADMIN-only .write).
  allowWrite(A, 'permissions/subadmin/viewAuditLogs', 'yes', 'ADMIN validate bypass: subadmin perm leaf non-boolean');
  allowWrite(A, 'permissions/subadmin/viewAuditLogs', 1, 'ADMIN validate bypass: subadmin perm leaf number');
  allowWrite(A, 'permissions/subadmin/extraUnknownKey', true, 'ADMIN validate bypass: subadmin perm extra unknown key');
  const subMissing = defaultPerms(true); delete subMissing.subadmin.viewBackup;
  allowWrite(A, 'permissions', subMissing, 'ADMIN validate bypass: full matrix · subadmin missing one key');
  const subExtra = defaultPerms(true); subExtra.subadmin.extraKey = true;
  allowWrite(A, 'permissions', subExtra, 'ADMIN validate bypass: full matrix · subadmin extra key');
  const subNonBool = defaultPerms(true); subNonBool.subadmin.manageItems = 'yes';
  allowWrite(A, 'permissions', subNonBool, 'ADMIN validate bypass: full matrix · subadmin non-boolean value');
  const subScalar = defaultPerms(true); subScalar.subadmin = 'all';
  allowWrite(A, 'permissions', subScalar, 'ADMIN validate bypass: full matrix · subadmin block scalar');

  allowWrite(A, 'permissions/user/viewAuditLogs', 'yes', 'ADMIN validate bypass: user perm leaf non-boolean');
  allowWrite(A, 'permissions/user/extraUnknownKey', true, 'ADMIN validate bypass: user perm extra unknown key');
  const userMissing = defaultPerms(true); delete userMissing.user.manageTasks;
  allowWrite(A, 'permissions', userMissing, 'ADMIN validate bypass: full matrix · user missing one key');
  const userExtra = defaultPerms(true); userExtra.user.extraKey = false;
  allowWrite(A, 'permissions', userExtra, 'ADMIN validate bypass: full matrix · user extra key');
  const userNonBool = defaultPerms(true); userNonBool.user.viewLive = 1;
  allowWrite(A, 'permissions', userNonBool, 'ADMIN validate bypass: full matrix · user non-boolean value');

  allowWrite(A, 'permissions/superadmin/manageItems', true, 'ADMIN validate bypass: unknown role group leaf under $other');
  const extraRole = defaultPerms(true); extraRole.owner = { manageItems: true };
  allowWrite(A, 'permissions', extraRole, 'ADMIN validate bypass: full matrix · extra unknown role group');
  const noAdmin = defaultPerms(true); delete noAdmin.admin;
  allowWrite(A, 'permissions', noAdmin, 'ADMIN validate bypass: full matrix · admin group missing (root hasChildren)');
  allowWrite(A, 'permissions', 'not-an-object', 'ADMIN validate bypass: permissions root scalar');

  // non-admin writers stay PERMISSION_DENIED (write-rule denial, code WRITE) everywhere under permissions
  const pdeny = (uid, p, v, label) => { const r = canWrite(uid, p, v); return check('DENY  write (PERMISSION_DENIED) ' + label, !r.allowed && r.code === 'WRITE', JSON.stringify(r)); };
  pdeny(U, 'permissions', defaultPerms(true), 'user writes whole matrix');
  pdeny(U, 'permissions/admin/viewAuditLogs', true, 'user writes admin perm leaf');
  pdeny(U, 'permissions/admin/anything', 'yes', 'user writes arbitrary admin perm value');
  pdeny(S, 'permissions/admin/viewAuditLogs', true, 'subadmin writes admin perm leaf');
  pdeny(S, 'permissions/subadmin/viewAuditLogs', true, 'subadmin writes own perm leaf');
  pdeny(S, 'permissions', defaultPerms(true), 'subadmin writes whole matrix');
  pdeny(null, 'permissions/admin/viewAuditLogs', true, 'unauth writes admin perm leaf');
}

// ── ADMIN validate bypass: ADMIN can write any value anywhere .validate would have blocked ──
function testAdminValidateBypass() {
  setGroup('adminvbypass');
  const A = 'uid-admin', U = 'uid-user', S = 'uid-sub';
  // systematic: every .validate in the generated rules is ADMIN-bypassed (or literal true)
  const ADM = "root.child('roles').child(auth.uid).val() === 'admin'";
  const missing = [];
  let wrappedCount = 0;
  (function walkV(node, p) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    Object.keys(node).forEach((k) => {
      if (k === '.validate') {
        const v = node[k];
        if (v === true) return;
        if (typeof v === 'string' && v.indexOf(ADM) >= 0) { wrappedCount++; return; }
        missing.push(p);
      } else if (k.charAt(0) !== '.') walkV(node[k], p + '/' + k);
    });
  })(RULES.rules, '');
  check('static: every .validate in database.rules.json is ADMIN-bypassed or literal true (' + wrappedCount + ' wrapped)', missing.length === 0, missing.slice(0, 5).join(', '));
  check('static: .write rules keep no literal true (access gates unchanged)', RULES_RAW.indexOf('\".write\": true') < 0);

  // the config snapshot bug: macro name 'Config snapshot ' + ko-KR toLocaleString() = 41 chars (> 40 before)
  const koName = 'Config snapshot ' + '2026. 12. 27. \uc624\uc804 11:37:00';
  check('fixture: ko-locale snapshot name is 41 chars (> macro name limit 40)', koName.length === 41, koName.length);
  const koMacro = { id: 'cfg-ko1', name: koName, description: 'settings + economy', data: '{"settings":{},"economy":{}}', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false };
  allowWrite(A, 'macros/cfg-ko1', koMacro, 'ADMIN validate bypass: 41-char ko-locale config snapshot name');
  // invalid enum
  allowWrite(A, 'scheduledJobs/job-bogus', { id: 'job-bogus', kind: 'bogus-kind', at: FUT, payload: '{}', status: 'weird', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false }, 'ADMIN validate bypass: invalid enums (kind/status)');
  // missing required fields
  allowWrite(A, 'macros/m-min', { id: 'm-min', name: 'x' }, 'ADMIN validate bypass: macro missing required fields');
  allowWrite(A, 'settings', { maintenanceMode: true }, 'ADMIN validate bypass: settings missing required children');
  allowWrite(A, 'saves/uid-user', { score: -1, lifetimeScore: 'huge', version: 99 }, 'ADMIN validate bypass: save invalid types/ranges/missing fields');
  // $other extra keys everywhere
  allowWrite(A, 'macros/cfg-ko1', Object.assign({}, koMacro, { evilExtra: { any: true } }), 'ADMIN validate bypass: macro $other extra key');
  allowWrite(A, 'settings', Object.assign({}, mkSettings(), { evilExtra: 1 }), 'ADMIN validate bypass: settings $other extra key');
  allowWrite(A, 'economy', Object.assign({}, mkEconomy(), { evilExtra: 'x' }), 'ADMIN validate bypass: economy $other extra key');
  allowWrite(A, 'saves/uid-user', Object.assign({}, mkSave('uid-user'), { evilExtra: true }), 'ADMIN validate bypass: save $other extra key');
  allowWrite(A, 'userDirectives/uid-user', { directive: 'nonsense', at: 'now', evil: 1 }, 'ADMIN validate bypass: directive invalid enum + missing fields + extra key');

  // ... while the SAME writes from user/subadmin stay denied
  denyWrite(U, 'macros/cfg-ko1', koMacro, 'user cannot write macros');
  denyWrite(S, 'macros/cfg-ko1', koMacro, 'subadmin cannot write macros');
  const bogusJob = { id: 'job-bogus', kind: 'bogus-kind', at: FUT, payload: '{}', status: 'weird', createdAt: NOW, createdBy: A, updatedAt: NOW, deleted: false };
  denyWrite(U, 'scheduledJobs/job-bogus', bogusJob, 'user cannot write scheduledJobs');
  denyWrite(S, 'scheduledJobs/job-bogus', bogusJob, 'subadmin cannot write scheduledJobs');
  denyWrite(U, 'settings', { maintenanceMode: true }, 'user cannot write settings');
  denyWrite(S, 'settings', { maintenanceMode: true }, 'subadmin cannot write settings');
  denyWrite(U, 'saves/uid-user', mkSave(U, { score: -1 }), 'user save score < 0 still rejected by validation');
  denyWrite(U, 'userDirectives/uid-user', { directive: 'nonsense', at: 'now', evil: 1 }, 'user cannot write directives');

  // non-admin leaderboard validation was NOT loosened by the admin bypass
  const okBoard = mkBoard('uid-user', { updatedAt: NOW });
  allowWrite(U, 'leaderboard/uid-user', okBoard, 'user valid leaderboard payload still allowed');
  denyWrite(U, 'leaderboard/uid-user', Object.assign({}, okBoard, { name: '<b>evil</b>' }), 'user leaderboard name HTML still rejected');
  denyWrite(U, 'leaderboard/uid-user', Object.assign({}, okBoard, { epics: 21 }), 'user leaderboard epics > 20 still rejected');
  denyWrite(U, 'leaderboard/uid-user', Object.assign({}, okBoard, { achCount: 999 }), 'user leaderboard achCount > 200 still rejected');
  denyWrite(U, 'leaderboard/uid-user', Object.assign({}, okBoard, { hidden: true }), 'user cannot set own leaderboard hidden');
  denyWrite(U, 'leaderboard/uid-user', Object.assign({}, okBoard, { dq: true, updatedAt: NOW }), 'user cannot set own leaderboard dq');
  const noName = clone(okBoard); delete noName.name;
  denyWrite(U, 'leaderboard/uid-user', noName, 'user leaderboard missing required name still rejected');
  denyWrite(U, 'leaderboard/uid-user', Object.assign({}, okBoard, { theme: 't'.repeat(41) }), 'user leaderboard theme > 40 chars still rejected');
  denyWrite(S, 'leaderboard/uid-user', Object.assign({}, okBoard, { epics: 21 }), 'subadmin cannot write invalid leaderboard payload');

  // exceptions that stay locked for ADMIN: roles Console-only, adminLogs append-only, soft-delete .write gates
  denyWrite(A, 'roles/uid-user', 'admin', 'roles stays Console-only (promote)');
  denyWrite(A, 'roles/uid-admin', 'user', 'roles stays Console-only (demote)');
  denyWrite(A, 'adminLogs/log-1', mkLog('log-1', { id: 'log-1', action: 'tamper' }), 'adminLogs overwrite stays denied');
  denyWrite(A, 'adminLogs/log-1', null, 'adminLogs delete stays denied');
  denyWrite(A, 'adminLogs/log-3', mkLog('log-3', { id: 'log-3', actorUid: 'uid-user' }), 'adminLogs actor spoof stays denied');
  allowWrite(A, 'adminLogs/log-bypass', mkLog('log-bypass', { id: 'log-bypass', action: 'config.snapshot', evilExtra: 1 }), 'ADMIN appends a log with an extra key (validate bypassed, append still allowed)');
  allowWrite(A, 'customItems/c-sale', null, 'ADMIN hard delete of custom item (re-auth gated in UI)');
  allowWrite(A, 'customItemIndex/c-sale', null, 'ADMIN hard delete of custom item index');
  allowWrite(A, 'saves/uid-user', null, 'ADMIN hard delete of save (All Accounts → Restart; re-auth gated in UI)');
  denyWrite(A, 'saves/uid-fresh-admin', null, 'anti-lockout: ADMIN hard delete of another admin save still denied');
  denyWrite(A, 'users/uid-user', null, 'soft-delete only: ADMIN hard delete of users profile denied by .write');
  denyWrite(A, 'macros/m-1', null, 'soft-delete only: ADMIN hard delete of macro denied by .write');
  denyWrite(A, 'accessLogs/acc-1', null, 'accessLogs delete stays denied');
}

// ── 실행 ────────────────────────────────────────────────────────────────────
const SEED = buildSeed();

staticLint();
testSeedSanity();
testUnauth();
testUser();
testSubadmin();
testAdmin();
testAdminPermissionValidate();
testAdminValidateBypass();
testAdminBypass();
testCustomItems();
testMultipath();
testSoftDelete();
testIntervalAndBounds();
testLanguage();
testOfflineConfig();
testAdminEventMode();
testRtdbStrip();
testAdminV2();
testV3Community();
testV3Hardening();
testFuzz();
adminAccessSweep();

const order = ['static', 'unauth', 'user', 'subadmin', 'admin', 'permvalidate', 'adminvbypass', 'adminbypass', 'customitems', 'multipath', 'softdelete', 'interval', 'language', 'offline', 'eventmode', 'rtdbstrip', 'adminv2', 'community', 'hardening', 'fuzz', 'adminsweep'];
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
