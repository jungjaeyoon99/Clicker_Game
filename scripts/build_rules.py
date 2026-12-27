#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Clicker_Game — database.rules.json 생성기 (단일 진실 소스)
  python3 scripts/build_rules.py            → database.rules.json + js/rules-hash.js

설계 원칙
  · roles/{uid} 는 Firebase Console 전용 (.write: false, 관리자 포함 누구도 클라이언트에서 못 씀)
  · ADMIN 우회: (auth != null && root.child('roles').child(auth.uid).val() === 'admin')
      → permissions 전부 false/없음, 프로필 pending/rejected/없음, 점검 모드,
        관리자 본인이 차단·타임아웃 상태여도 모든 읽기·쓰기 허용 (역할 노드만 본다)
      → 모든 .validate 도 ADMIN || (기존식) 으로 감싸 검증까지 우회한다 (단 roles .write:false,
        adminLogs append-only, soft-delete newData.exists() 같은 .write 게이트는 그대로 유지)
  · unauth / user / subadmin 은 모든 관리자 경로에 접근 불가 (subadmin 도 권한 매트릭스 값과 무관)
  · 소프트 삭제 전용: 레코드 쓰기 규칙에 newData.exists() (비관리자 하드 삭제 불가)
    예외 — ADMIN(만) 하드 삭제(쓰기 null) 허용: customItems/$id · customItemIndex/$id (커스텀 아이템 영구 삭제),
    saves/$uid(다른 admin 제외) · leaderboard/$uid · userCustomItems/$uid · userItems/$uid · saveSnapshots/$uid (All Accounts → Restart).
    roles/.write:false, adminLogs/accessLogs append-only, 그 밖의 모든 노드는 newData.exists() 소프트 삭제 전용 유지.
  · append-only adminLogs / accessLogs (actorUid === auth.uid, actorRole === 실제 역할, 덮어쓰기 불가)
  · anti-lockout: 다른 admin 의 제재(차단/타임아웃) 금지, 다른 admin 의 save 수정/삭제 금지
  · 엄격한 .validate: 타입·범위·열거형·길이·키 정규식, 모르는 필드는 $other: false
"""
import copy
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
OUT_RULES = os.environ.get("CLICKER_RULES_OUT", os.path.join(REPO, "database.rules.json"))
OUT_HASH = os.path.join(REPO, "js", "rules-hash.js")

# ── 표현식 헬퍼 ─────────────────────────────────────────────────────────────
def A(*parts):
    parts = [p for p in parts if p]
    if not parts:
        return "true"
    return "(" + " && ".join("(" + p + ")" for p in parts) + ")"

def O(*parts):
    parts = [p for p in parts if p]
    if not parts:
        return "false"
    return "(" + " || ".join("(" + p + ")" for p in parts) + ")"

ADMIN = "(auth != null && root.child('roles').child(auth.uid).val() === 'admin')"

def role_is(r):
    return f"(auth != null && root.child('roles').child(auth.uid).val() === '{r}')"

def OWN(uid="$uid"):
    return f"(auth != null && auth.uid === {uid})"

def admin_write(extra=None):
    """ADMIN && newData.exists() && (extra)"""
    return A(ADMIN, "newData.exists()", extra)

# 현재 로그인 사용자의 실제 역할(roles/$uid) — 없으면 'user'
ACTUAL_ROLE_IS_SELF = O(
    "newData.child('actorRole').val() === root.child('roles').child(auth.uid).val()",
    A("root.child('roles').child(auth.uid).val() === null", "newData.child('actorRole').val() === 'user'"),
)

APPROVED = "root.child('users').child(auth.uid).child('status').val() === 'approved'"
NOT_BANNED = "root.child('userModeration').child(auth.uid).child('banned').val() !== true"
NOT_TIMED_OUT = ("!(root.child('userModeration').child(auth.uid).child('timeoutUntil').exists() && "
                 "root.child('userModeration').child(auth.uid).child('timeoutUntil').val() > now)")
MAINT_OFF = "root.child('settings').child('maintenanceMode').val() !== true"
FREEZE_BOARDS_OFF = "root.child('settings').child('freezeLeaderboards').val() !== true"
SPECTATOR_OFF = "root.child('userModeration').child(auth.uid).child('restrictions').child('spectator').val() !== true"

# ── 검증 헬퍼 ───────────────────────────────────────────────────────────────
IS_OBJ = "(newData.isNumber() !== true && newData.isString() !== true && newData.isBoolean() !== true)"

def V(expr):
    return {".validate": expr}

def _lit(x):
    if isinstance(x, float) and x == int(x):
        return str(int(x))
    return str(x)

def num(lo=None, hi=None, integer=False, field="newData"):
    ps = [f"{field}.isNumber()"]
    if lo is not None:
        ps.append(f"{field}.val() >= {_lit(lo)}")
    if hi is not None:
        ps.append(f"{field}.val() <= {_lit(hi)}")
    if integer:
        ps.append(f"{field}.val() % 1 === 0")
    return {".validate": A(*ps)}

def text(maxlen, minlen=0, field="newData"):
    ps = [f"{field}.isString()", f"{field}.val().length <= {maxlen}"]
    if minlen:
        ps.append(f"{field}.val().length >= {minlen}")
    return {".validate": A(*ps)}

def safe_text(maxlen, minlen=0, field="newData"):
    """#189 XSS guard: strings that are rendered in the admin panel can never contain < or >."""
    ps = [f"{field}.isString()", f"{field}.val().length <= {maxlen}", f"{field}.val().matches(/^[^<>]*$/)"]
    if minlen:
        ps.append(f"{field}.val().length >= {minlen}")
    return {".validate": A(*ps)}

def admin_text(maxlen, minlen=0):
    """Leaf text field that only ADMIN may write (security: users cannot self-set admin metadata)."""
    ps = [ADMIN, "newData.isString()", f"newData.val().length <= {maxlen}", "newData.val().matches(/^[^<>]*$/)"]
    if minlen:
        ps.append(f"newData.val().length >= {minlen}")
    return {".validate": A(*ps)}

def admin_bool():
    return {".validate": A(ADMIN, "newData.isBoolean()")}

def enum(*vals, field="newData"):
    return {".validate": f"{field}.isString() && {field}.val().matches(/^({'|'.join(vals)})$/)", }
    # RTDB Rules: .matches() is a String method — call it on the primitive from .val(),
    # never on the RuleDataSnapshot itself ("No such method/property 'matches'.").

def boolean(field="newData"):
    return {".validate": f"{field}.isBoolean()"}

def KEY(pat):
    return pat

NUM_MAX = "1" + "0" * 300

# ══════════════════════════════════════════════════════════════════════════
#  규칙 트리
# ══════════════════════════════════════════════════════════════════════════
PERM_KEYS = [
    "manageItems", "editEconomy", "manageUsers", "editUserValues", "viewLive", "reviewFlags",
    "moderateUsers", "managePermissions", "viewAuditLogs", "viewAccessLogs", "manageTasks", "viewBackup",
]

THEME_IDS = ["default", "midnight", "light", "nebula", "deep-ocean", "school", "spring", "summer", "autumn",
             "winter", "halloween", "christmas", "new-year", "lucky-animal", "korea", "japan", "usa", "spain",
             "argentina", "mexico", "stardust-nebula", "admin-gold"]

DIFFICULTY = ["common", "rare", "epic", "legendary", "mythic", "prism"]
MODES = ["draft", "sale", "assigned"]

# #218 admin-applied flags (meta/flags) can never be cleared or altered by a regular user save.
META_FLAGS_LOCKED = O(
    "!data.exists()",
    "newData.child('meta').child('flags').val() === data.child('meta').child('flags').val()",
)
# #219 a user cannot shorten an active forgotten-code wait timer (resetLockUntil) —
# unless they change the reset code itself (new code) or the timer already expired.
RESET_LOCK_HELD = O(
    "!data.exists()",
    "!data.child('resetLockUntil').isNumber()",
    "data.child('resetLockUntil').val() <= now",
    "newData.child('resetLockUntil').val() >= data.child('resetLockUntil').val()",
    "newData.child('resetCodeHash').val() !== data.child('resetCodeHash').val()",
)

# ── saves/{uid} ─────────────────────────────────────────────────────────────
# REAL Firebase RTDB strips null / undefined / EMPTY OBJECTS `{}` from every write BEFORE
# storing and BEFORE evaluating rules. A fresh player's save therefore arrives WITHOUT
# `owned: {}`, `epics: {}`, `stardustOwned: {}` (also true for any map they have not filled yet),
# so `newData.hasChildren([...])` must NEVER require a map that can legally be empty.
# Only fields that always carry a scalar value (string / number / boolean — all of which are
# stored even when '' / 0 / false) OR a map that is guaranteed non-empty (upgrades, themes with
# themes.owned.default, settings, device, meta) are required here. When a map IS present its
# per-child `.validate` rules stay harsh (key regex + integer/value bounds + $other: false).
REQUIRED_SAVE_FIELDS = [
    "version", "score", "lifetimeScore", "totalManualClicks", "manualCPSBase", "autoCPSBase",
    "peakManualCPS", "peakCPS", "best10sBurstCPS", "stardust", "lifetimeStardust", "eventCurrency",
    "currentUniverse", "playtimeSeconds", "dailyStreak", "prestiges",
    "upgrades", "themes", "settings", "device", "meta", "pbScore", "lastActiveAt", "lastSavedAt", "updatedAt",
]

# freezeClicking: no score/currency gains while frozen. A brand-new save has NO `data` yet, so
# `data.child(...).val()` is null — ordering a number against null is a rules TYPE ERROR (deny).
# Guard with `!data.exists()` plus isNumber() on both sides of every comparison.
FROZEN_OK = O(
    "root.child('settings').child('freezeClicking').val() !== true",
    "!data.exists()",
    A(
        "data.child('lifetimeScore').isNumber()",
        "data.child('score').isNumber()",
        "data.child('stardust').isNumber()",
        "data.child('totalManualClicks').isNumber()",
        "newData.child('lifetimeScore').isNumber()",
        "newData.child('score').isNumber()",
        "newData.child('stardust').isNumber()",
        "newData.child('totalManualClicks').isNumber()",
        "newData.child('lifetimeScore').val() <= data.child('lifetimeScore').val()",
        "newData.child('score').val() <= data.child('score').val()",
        "newData.child('stardust').val() <= data.child('stardust').val()",
        "newData.child('totalManualClicks').val() <= data.child('totalManualClicks').val()",
    ),
)

# Head Chef theme (`admin-gold`): ADMIN만 사용/지급 가능. 일반 유저·서브관리자는 어드민이
# 부여한 `themes/owned/admin-gold === true` 를 유지할 수만 있고, 스스로 true 로 바꿀 수는 없다.
# (이미 부여된 상태(data === true)에서의 유지·false 로의 해제는 허용; 최초 부여는 ADMIN 쓰기만)
HEAD_CHEF_NOT_SELF_GRANTED = O(
    "newData.child('themes').child('owned').child('admin-gold').val() !== true",
    "data.child('themes').child('owned').child('admin-gold').val() === true",
)

SAVE_USER_WRITE = A(
    OWN(), "newData.exists()", APPROVED, NOT_BANNED, NOT_TIMED_OUT, MAINT_OFF, SPECTATOR_OFF, FROZEN_OK, HEAD_CHEF_NOT_SELF_GRANTED,
    META_FLAGS_LOCKED, RESET_LOCK_HELD,
)

ITEM_KEY = r"/^[a-z0-9][a-z0-9_-]{0,31}$/"  # first char alnum → blocks __proto__ / _internal keys
CUSTOM_KEY = r"/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/"  # first char alnum → blocks __proto__ (prototype-key fuzz)
HEX = {".validate": "newData.isString() && newData.val().matches(/^#[0-9a-fA-F]{3,8}$/)"}

def idmap(val_node):
    """{ $mapKey: validate } map with key regex (single $wildcard child only).
    NOTE: RTDB Rules cannot count dynamic children — arbitrary map size caps cannot be
    expressed in rules, so entry counts stay client-enforced while the key regex and the
    per-entry value validation remain harsh."""
    return {
        ".validate": A(IS_OBJ),
        "$mapKey": {".validate": A(f"$mapKey.matches({ITEM_KEY})", val_node[".validate"])},
    }

def make_saves():
    return {
        "$uid": {
            ".read": A(O(ADMIN, OWN())),
            ".write": O(
                # ADMIN may hard-delete a save (All Accounts → Restart). Anti-lockout kept: never another admin's save.
                # The OWN() branch keeps newData.exists() inside SAVE_USER_WRITE (players stay soft-delete only).
                A(ADMIN, O("auth.uid === $uid", "root.child('roles').child($uid).val() !== 'admin'")),
                A(OWN(), SAVE_USER_WRITE),
            ),
            ".validate": A(
                IS_OBJ,
                "newData.hasChildren([" + ",".join("'%s'" % f for f in REQUIRED_SAVE_FIELDS) + "])",
            ),
            "version": V("newData.isNumber() && newData.val() === 1"),
            "score": num(0, NUM_MAX),
            "lifetimeScore": num(0, NUM_MAX),
            "totalManualClicks": num(0, 1e15, integer=True),
            "manualCPSBase": num(0, 1e15),
            "autoCPSBase": num(0, 1e15),
            "personalManualMult": num(0.01, 1e6),
            "personalAutoMult": num(0.01, 1e6),
            "personalGlobalMult": num(0.01, 1e6),
            "peakManualCPS": num(0, 1e15),
            "peakCPS": num(0, 1e15),
            "best10sBurstCPS": num(0, 1e15),
            "bestCombo": num(0, 1e6, integer=True),
            "critChanceOverride": num(0, 1),
            "critMultOverride": num(0, 1000),
            "comboPowerOverride": num(0, 1000),
            "comboDurationOverride": num(0, 3600),
            "feverTimeRemaining": num(0, 86400),
            "pendingOfflineScore": num(0, NUM_MAX),
            "stardust": num(0, NUM_MAX),
            "lifetimeStardust": num(0, NUM_MAX),
            "eventCurrency": num(0, NUM_MAX),
            "currentUniverse": enum("home", "stardust"),
            "playtimeSeconds": num(0, 1e13),
            "dailyStreak": num(0, 100000, integer=True),
            "lastLoginDate": text(10),
            "prestiges": num(0, 100000, integer=True),
            "supernovas": num(0, 10000, integer=True),
            "pbScore": num(0, NUM_MAX),
            "lastActiveAt": num(0, 1e15),
            "lastSavedAt": num(0, 1e15),
            "updatedAt": num(0, 1e15),
            "lastClickDelta": num(0, 1e9),
            "ip": safe_text(64),
            "owned": {
                ".validate": A(IS_OBJ),
                "$itemId": {".validate": A(f"$itemId.matches({ITEM_KEY})", num(0, 1e9, integer=True)[".validate"])},
            },
            "customOwned": {
                ".validate": A(IS_OBJ),
                "$customId": {".validate": A(f"$customId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", num(0, 1e6, integer=True)[".validate"])},
            },
            "epics": {
                ".validate": A(IS_OBJ),
                "$epicId": {".validate": A(f"$epicId.matches({ITEM_KEY})", num(0, 1e15, integer=True)[".validate"])},
            },
            "stardustOwned": {
                ".validate": A(IS_OBJ),
                "$genId": {".validate": A(f"$genId.matches({ITEM_KEY})", num(0, 1e9, integer=True)[".validate"])},
            },
            "upgrades": {
                ".validate": A(IS_OBJ),
                "resonance": num(0, 20, integer=True),
                "hyperdrive": num(0, 10, integer=True),
                "tap": num(0, 30, integer=True),
                "lens": num(0, 20, integer=True),
                "forge": num(0, 20, integer=True),
                "skillHaste": num(0, 10, integer=True),
                "skillDuration": num(0, 10, integer=True),
                "holdTap": num(0, 1, integer=True),
                "autobuy": num(0, 1, integer=True),
                "ptTap": num(0, 10, integer=True),
                "ptIdle": num(0, 10, integer=True),
                "ptStar": num(0, 10, integer=True),
                "ptEvent": num(0, 10, integer=True),
                "$other": {".validate": False},
            },
            "themes": {
                ".validate": A(IS_OBJ),
                "equipped": text(40),
                "owned": {
                    ".validate": A(IS_OBJ),
                    "$themeId": {
                        ".validate": A(
                            f"$themeId.matches({ITEM_KEY})",
                            O("newData.isBoolean()", "newData.isNumber()"),
                        )
                    },
                },
                "$other": {".validate": False},
            },
            "tasks": {
                ".validate": A(IS_OBJ),
                "$taskId": {
                    ".validate": IS_OBJ,
                    "count": num(0, 1e6, integer=True),
                    "lastClaimedAt": num(0, 1e15),
                    "claimed": num(0, 100, integer=True),
                    "$other": {".validate": False},
                },
            },
            "achievements": {
                ".validate": A(IS_OBJ),
                "$achId": {".validate": A(f"$achId.matches({ITEM_KEY})", num(0, 1e15)[".validate"])},
            },
            "splits": {
                ".validate": A(IS_OBJ),
                "$splitKey": {".validate": A(f"$splitKey.matches(/^[0-9A-Za-z]{{1,10}}$/)", num(0, 1e15)[".validate"])},
            },
            "runs": {
                ".validate": A(IS_OBJ),
                "$runId": {
                    ".validate": IS_OBJ,
                    "at": num(0, 1e15),
                    "score": num(0, NUM_MAX),
                    "cps": num(0, 1e9),
                    "mode": text(16),
                    "$other": {".validate": False},
                },
            },
            "giftTree": {
                ".validate": A(IS_OBJ),
                "cap": num(0, 100, integer=True),
                "gifts": {
                    ".validate": A(IS_OBJ),
                    "$giftId": {
                        ".validate": IS_OBJ,
                        "from": text(40),
                        "at": num(0, 1e15),
                        "opened": {".validate": "newData.isBoolean()"},
                        "value": num(0, 100000),
                        "emoji": text(8),
                        "$other": {".validate": False},
                    },
                },
                "$other": {".validate": False},
            },
            "customPricing": {
                ".validate": A(IS_OBJ),
                "$priceId": {".validate": A(f"$priceId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", num(0.01, 10)[".validate"])},
            },
            "customCooldowns": {
                ".validate": A(IS_OBJ),
                "$cdId": {".validate": A(f"$cdId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", num(0, 1e15)[".validate"])},
            },
            "resetCodeHash": text(128),
            "resetCodeSalt": text(32),
            "resetLockUntil": num(0, 1e15),
            "skills": {
                ".validate": A(IS_OBJ),
                "odUntil": num(0, 1e15), "odCd": num(0, 1e15), "suUntil": num(0, 1e15), "suCd": num(0, 1e15), "wpCd": num(0, 1e15),
                "$other": {".validate": False},
            },
            "pet": {
                ".validate": A(IS_OBJ),
                "id": text(20), "xp": num(0, 1e15), "level": num(1, 100, integer=True),
                "$other": {".validate": False},
            },
            "challenge": {
                ".validate": A(IS_OBJ),
                "id": text(20), "startedAt": num(0, 1e15),
                "$other": {".validate": False},
            },
            "challengesDone": {
                ".validate": A(IS_OBJ),
                "$doneId": {".validate": A(f"$doneId.matches(/^[a-z0-9-]{{1,20}}$/)", num(0, 1e15)[".validate"])},
            },
            "calendarClaimDate": text(10),
            "calendarDay": num(0, 7, integer=True),
            "streakFreezeUsedAt": num(0, 1e15),
            "earned": {
                ".validate": A(IS_OBJ),
                "manual": num(0, NUM_MAX), "auto": num(0, NUM_MAX), "offline": num(0, NUM_MAX),
                "gift": num(0, NUM_MAX), "task": num(0, NUM_MAX), "event": num(0, NUM_MAX),
                "$other": {".validate": False},
            },
            "cpsBests": {
                ".validate": A(IS_OBJ),
                "s10": num(0, 1e6), "s30": num(0, 1e6), "s60": num(0, 1e6),
                "$other": {".validate": False},
            },
            "coopClaim": text(40),
            "weekKey": text(10),
            "weekClicks0": num(0, 1e15), "weekPlay0": num(0, 1e13), "weekRank0": num(0, 1e6, integer=True), "weekLife0": num(0, NUM_MAX),
            "settings": {
                ".validate": A(IS_OBJ),
                "notation": enum("short", "sci", "full", "ko"),
                "lowPower": {".validate": "newData.isBoolean()"},
                "sound": enum("thock", "click", "retro", "silent", "mechanical", "laser", "typewriter", "bubble", "drop"),
                "i18n": enum("en", "ko"),
                "keybind": text(20),
                "particles": {".validate": "newData.isBoolean()"},
                "haptics": {".validate": "newData.isBoolean()"},
                "skin": enum("classic", "neon", "gold", "pixel", "glass", "rainbow"),
                "spacebarSize": enum("compact", "normal", "giant"),
                "fontScale": num(90, 120, integer=True),
                "handedness": enum("right", "left"),
                "reduceMotion": {".validate": "newData.isBoolean()"},
                "dualKey": {".validate": "newData.isBoolean()"},
                "autoBuyReservePct": num(0, 90, integer=True),
                "volClick": num(0, 1), "volUi": num(0, 1), "volFanfare": num(0, 1),
                "muteUntil": num(0, 1e15),
                "guideDone": {".validate": "newData.isBoolean()"},
                "anonymous": {".validate": "newData.isBoolean()"},
                "accentHue": num(0, 360, integer=True),
                "shopCompact": {".validate": "newData.isBoolean()"},
                "notifySound": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            },
            "device": {
                ".validate": A(IS_OBJ, "newData.hasChildren(['ua','platform','touch'])"),
                "ua": safe_text(200),
                "platform": safe_text(40),
                "touch": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            },
            "meta": {
                ".validate": A(IS_OBJ, "newData.hasChildren(['flags','clientBuild'])"),
                "flags": text(200),
                "clientBuild": text(16),
                "clientFlags": text(200),
                "$other": {".validate": False},
            },
            "$other": {".validate": False},
        }
    }

# ── customItems / index / assignments ───────────────────────────────────────
def make_custom_items():
    readable_assigned = A(
        "data.child('mode').val() === 'assigned'",
        "data.child('deleted').val() !== true",
        "root.child('userCustomItems').child(auth.uid).child($customId).exists()",
        "root.child('userCustomItems').child(auth.uid).child($customId).child('deleted').val() !== true",
    )
    readable_sale = A("data.child('mode').val() === 'sale'", "data.child('deleted').val() !== true")
    return {
        "customItems": {
            "$customId": {
                ".read": O(ADMIN, A("auth != null", O(readable_sale, readable_assigned))),
                # ADMIN-only write AND hard delete (write null = permanent delete, re-auth gated in the admin UI).
                ".write": ADMIN,
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','name','emoji','description','rarity','mode','manualCpsFlat','manualCpsPct',"
                    "'autoCpsFlat','autoCpsPct','cost','scale','maxOwned','createdAt','createdBy','updatedAt','deleted'])",
                    "newData.child('id').val() === $customId",
                ),
                "id": text(40),
                "name": safe_text(40, 1),
                "nameEn": safe_text(40),
                "nameKo": safe_text(40),
                "emoji": text(8),
                "description": text(240),
                "descEn": text(240),
                "descKo": text(240),
                "rarity": enum(*DIFFICULTY),
                "mode": enum(*MODES),
                "manualCpsFlat": num(0, 1e12),
                "manualCpsPct": num(0, 1e6),
                "autoCpsFlat": num(0, 1e12),
                "autoCpsPct": num(0, 1e6),
                "cost": num(0, NUM_MAX),
                "scale": num(1, 100),
                "maxOwned": num(1, 100000, integer=True),
                "category": text(24),
                "glow": {".validate": "newData.isBoolean()"},
                "imageUrl": {".validate": "newData.isString() && newData.val().length <= 300 && (newData.val() === '' || newData.val().matches(/^https:\\/\\/[^\\s<>]+$/))"},
                "expiresAt": num(0, 1e15),
                "globalStock": num(0, 1e9, integer=True),
                # #105 global stock counter — an approved player may only INCREMENT it up to globalStock while on sale.
                "stockUsed": {
                    ".validate": num(0, 1e9, integer=True)[".validate"],
                    ".write": A(
                        "auth != null", APPROVED, NOT_BANNED,
                        "newData.isNumber()", "data.isNumber()",
                        "newData.val() === data.val() + 1",
                        "root.child('customItems').child($customId).child('globalStock').isNumber()",
                        "newData.val() <= root.child('customItems').child($customId).child('globalStock').val()",
                        "root.child('customItems').child($customId).child('mode').val() === 'sale'",
                        "root.child('customItems').child($customId).child('deleted').val() !== true",
                    ),
                },
                "cooldownSec": num(0, 86400, integer=True),
                "currency": enum("score", "stardust", "eventCurrency"),
                "prereqScore": num(0, NUM_MAX),
                "prereqItem": text(40),
                "secret": {".validate": "newData.isBoolean()"},
                "critChance": num(0, 1),
                "critMult": num(0, 1000),
                "offlineMult": num(0, 100),
                "comboPower": num(0, 1000),
                "bundleTheme": text(40),
                "bundleScore": num(0, NUM_MAX),
                "bundleStardust": num(0, NUM_MAX),
                "sortOrder": num(-10000, 10000, integer=True),
                "createdAt": num(0, 1e15),
                "createdBy": text(64),
                "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "deletedAt": num(0, 1e15),
                "deletedBy": text(64),
                "note": text(200),
                "deliveredTo": text(300),
                "$other": {".validate": False},
            }
        },
        "customItemIndex": {
            ".read": "auth != null",
            "$customId": {
                ".read": "auth != null",
                # ADMIN-only write AND hard delete (null) alongside the Custom Item hard delete.
                ".write": ADMIN,
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['mode','at','deleted'])",
                    f"$customId.matches({CUSTOM_KEY})",
                ),
                "mode": enum("sale", "assigned"),
                "at": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        "userCustomItems": {
            "$uid": {
                ".read": O(ADMIN, OWN()),
                # ADMIN-only write AND hard delete of the whole per-user grant tree (All Accounts → Restart).
                # Non-admin (owner/user/subadmin/unauth) stays fully blocked; UI unassign stays a soft revoke.
                ".write": ADMIN,
                "$customId": {
                    ".validate": A(
                        IS_OBJ,
                        "newData.hasChildren(['itemId','count','grantedBy','grantedAt','source','deleted'])",
                        f"$customId.matches({CUSTOM_KEY})",
                        "newData.child('itemId').val() === $customId",
                    ),
                    "itemId": text(40),
                    "count": num(1, 1e6, integer=True),
                    "grantedBy": text(64),
                    "grantedAt": num(0, 1e15),
                    "source": enum("assign", "admin"),
                    "deleted": {".validate": "newData.isBoolean()"},
                    "deletedAt": num(0, 1e15),
                    "revokedAt": num(0, 1e15),
                    "revokedBy": text(64),
                    "note": text(200),
                    "$other": {".validate": False},
                },
            }
        },
        "userItems": {
            "$uid": {
                ".read": O(ADMIN, OWN()),
                # ADMIN-only write AND hard delete of the whole per-user item record tree (All Accounts → Restart).
                ".write": ADMIN,
                "$itemId": {
                    ".validate": A(
                        IS_OBJ,
                        "newData.hasChildren(['itemId','kind','count','updatedAt','updatedBy','deleted'])",
                        f"$itemId.matches(/^[A-Za-z0-9][A-Za-z0-9_-]{{1,39}}$/)",
                        "newData.child('itemId').val() === $itemId",
                    ),
                    "itemId": text(40),
                    "kind": enum("regular", "custom"),
                    "count": num(0, 1e9, integer=True),
                    "updatedAt": num(0, 1e15),
                    "updatedBy": text(64),
                    "deleted": {".validate": "newData.isBoolean()"},
                    "$other": {".validate": False},
                },
            }
        },
        # #163-164 admin-created custom themes (read by every signed-in player, written by ADMIN only)
        "customThemes": {
            ".read": "auth != null",
            "$customThemeId": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','name','icon','bg1','bg2','panel','accent','accent2','text','bar','bar2','particle','bonus','cost','currency','unlockMode','createdAt','createdBy','updatedAt','deleted'])",
                    f"$customThemeId.matches({CUSTOM_KEY})",
                    "newData.child('id').val() === $customThemeId",
                ),
                "id": text(40), "name": safe_text(40, 1), "icon": text(8),
                "bg1": HEX, "bg2": HEX, "panel": HEX, "accent": HEX, "accent2": HEX, "text": HEX, "bar": HEX, "bar2": HEX,
                "particle": enum("none", "stars", "snow", "leaves", "bats", "bubbles", "matrix", "rain"),
                "bonus": num(0, 1), "cost": num(0, NUM_MAX), "currency": enum("score", "stardust"),
                "unlockMode": enum("shop", "admin"),
                "createdAt": num(0, 1e15), "createdBy": text(64), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #162 admin-created custom achievements
        "customAchievements": {
            ".read": "auth != null",
            "$customAchId": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','icon','nameEn','nameKo','descEn','descKo','metric','target','createdAt','createdBy','updatedAt','deleted'])",
                    f"$customAchId.matches({CUSTOM_KEY})",
                    "newData.child('id').val() === $customAchId",
                ),
                "id": text(40), "icon": text(8),
                "nameEn": safe_text(60, 1), "nameKo": safe_text(60), "descEn": text(200), "descKo": text(200),
                "metric": enum("clicks", "score", "lifetimeScore", "ownedTotal", "streak", "stardust", "epics"),
                "target": num(1, NUM_MAX),
                "createdAt": num(0, 1e15), "createdBy": text(64), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
    }

# ── users / roles / emailIndex / permissions ────────────────────────────────
def make_accounts():
    # #148 allowSignup kill switch + #215 requireEmailVerified + #147 auto-approve by email domain
    # NOTE: RTDB rules strings have no endsWith() and regex literals cannot be built dynamically,
    # so a configurable e-mail-domain rule cannot be evaluated in rules. Auto-approve at signup is
    # the boolean settings/autoApproveSignup switch (settings/autoApproveDomain stays a UI hint).
    auto_approve = "root.child('settings').child('autoApproveSignup').val() === true"
    signup_open = A(
        "root.child('settings').child('allowSignup').val() !== false",
        O(
            "root.child('settings').child('requireEmailVerified').val() !== true",
            "auth.token.email_verified === true",
        ),
    )
    self_create_ok = A(
        "!data.exists()",
        signup_open,
        "newData.child('status').val() === 'pending' || (" + auto_approve + " && newData.child('status').val() === 'approved')",
        "newData.child('deleted').val() !== true",
    )
    self_update_ok = A(
        "data.exists()",
        "newData.child('status').val() === data.child('status').val()",
        "newData.child('email').val() === data.child('email').val()",
        "newData.child('createdAt').val() === data.child('createdAt').val()",
        "newData.child('deleted').val() !== true",
        # admin-managed profile metadata can never be altered or wiped by a self-update
        "newData.child('badge').val() === data.child('badge').val()",
        "newData.child('archived').val() === data.child('archived').val()",
        "newData.child('nameFlagged').val() === data.child('nameFlagged').val()",
        "newData.child('skin').val() === data.child('skin').val()",
        "newData.child('referredBy').val() === data.child('referredBy').val()",
        "(!data.child('tags').exists() || newData.child('tags').exists())",
    )
    self_write = A(OWN(), "newData.exists()", "newData.child('email').val() === auth.token.email",
                   O(self_create_ok, self_update_ok))
    # ADMIN may set any NON-admin user's status freely (approved / pending / rejected).
    # Anti-lockout: an account whose roles/$uid is 'admin' can never be moved to pending/rejected.
    admin_write_user = A(
        ADMIN, "newData.exists()",
        O("newData.child('status').val() === 'approved'", "root.child('roles').child($uid).val() !== 'admin'"),
    )
    perm_children = {k: boolean() for k in PERM_KEYS}
    perm_children["$other"] = {".validate": False}
    return {
        "roles": {
            "$uid": {
                ".read": O(ADMIN, OWN()),
                ".write": False,   # Console only — admin 포함 누구도 클라이언트에서 수정 불가
                ".validate": "newData.isString() && newData.val().matches(/^(admin|subadmin|user)$/) && $uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
            }
        },
        "permissions": {
            ".read": ADMIN,
            ".write": admin_write(),
            ".validate": A(IS_OBJ, "newData.hasChildren(['admin','subadmin','user'])"),
            # admin permissions: .validate is literally true — any value, key, and type under
            # permissions/admin is accepted (no key list, no boolean check, no $other guard).
            "admin": {".validate": True},
            "subadmin": {".validate": A(IS_OBJ, "newData.hasChildren([" + ",".join("'%s'" % k for k in PERM_KEYS) + "])"), **perm_children},
            "user": {".validate": A(IS_OBJ, "newData.hasChildren([" + ",".join("'%s'" % k for k in PERM_KEYS) + "])"), **perm_children},
            "$other": {".validate": False},
        },
        "users": {
            "$uid": {
                ".read": O(ADMIN, OWN()),
                ".write": O(admin_write_user, self_write),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['email','displayName','status','createdAt','updatedAt'])",
                    "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                ),
                "email": {".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/)"},
                "lang": enum("en", "ko"),
                "displayName": safe_text(30, 1),
                "status": enum("pending", "approved", "rejected"),
                "createdAt": num(0, 1e15),
                "updatedAt": num(0, 1e15),
                "approvedAt": num(0, 1e15),
                "approvedBy": text(64),
                "selfApproved": {".validate": "newData.isBoolean()"},
                "lastLoginAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                # #17 user groups / tags — map tagName → true (admin-only write via leaf validate)
                "tags": {
                    ".validate": A(ADMIN, IS_OBJ),
                    "$tagKey": {".validate": A("$tagKey.matches(/^[A-Za-z0-9 _-]{1,24}$/)", "newData.isBoolean()")},
                },
                "archived": admin_bool(),          # #33 soft-archive
                "badge": admin_text(24),           # #34 custom display badge / title
                "nameFlagged": admin_bool(),       # #35 profanity filter flag
                "skin": admin_text(20),            # #40 custom spacebar skin override
                "referredBy": admin_text(64),      # #411 referral source (set at signup by rules below? admin-only validate blocks self-set)
                "bio": safe_text(60),              # #376 custom profile bio / status line (player-editable)
                "$other": {".validate": False},
            }
        },
        "emailIndex": {
            "$emailKey": {
                ".read": ADMIN,
                ".write": O(
                    A(ADMIN, "newData.exists()"),
                    A("auth != null", "newData.exists()", "!data.exists()",
                      "$emailKey === auth.token.email.toLowerCase().replace('.', ',')",
                      "newData.child('uid').val() === auth.uid"),
                ),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['uid','email','createdAt'])",
                    "newData.child('email').val().toLowerCase().replace('.', ',') === $emailKey",
                ),
                "uid": text(64),
                "email": text(120),
                "createdAt": num(0, 1e15),
                "$other": {".validate": False},
            }
        },
    }

# ── settings / economy ──────────────────────────────────────────────────────
def make_settings_economy():
    return {
        "settings": {
            ".read": "auth != null",
            ".write": admin_write(),
            ".validate": A(IS_OBJ, "newData.hasChildren(['saveIntervalSec','maintenanceMode','freezeClicking','freezeLeaderboards','autoApproveSignup'])"),
            "saveIntervalSec": num(10, 3600, integer=True),
            "maintenanceMode": {".validate": "newData.isBoolean()"},
            "maintenanceMessage": text(200),
            "maintMessageKo": text(200),
            "freezeClicking": {".validate": "newData.isBoolean()"},
            "freezeLeaderboards": {".validate": "newData.isBoolean()"},
            "noticeBanner": text(300),
            "noticeBannerKo": text(300),
            "noticeBannerEnabled": {".validate": "newData.isBoolean()"},
            "autoApproveSignup": {".validate": "newData.isBoolean()"},
            "autoApproveDomain": text(60),
            "lowPowerDefault": {".validate": "newData.isBoolean()"},
            "allowSignup": {".validate": "newData.isBoolean()"},
            "lockdownMode": {".validate": "newData.isBoolean()"},
            "lockdownMessage": text(200),
            "maintStartAt": num(0, 1e15),
            "maintEndAt": num(0, 1e15),
            "adminIdleMinutes": num(1, 240, integer=True),
            "adminReauthIdleMinutes": num(1, 240, integer=True),
            "schoolWifiSafeMode": {".validate": "newData.isBoolean()"},
            "requireEmailVerified": {".validate": "newData.isBoolean()"},
            "streakTimezone": enum("utc", "kst"),
            "resetWaitMinutes": num(1, 1440, integer=True),
            "giftDefaultCap": num(1, 100, integer=True),
            "giftDefaultValue": num(1, 50),
            "starterScore": num(0, 1e9),
            "starterTheme": text(40),
            "starterItem": text(40),
            "pauseAutoSync": {".validate": "newData.isBoolean()"},
            "leaderboardPollingSec": num(0, 300, integer=True),
            "disableLiveDrops": {".validate": "newData.isBoolean()"},
            "celebrationTitle": text(40),
            "permissionExpiryAt": num(0, 1e15),
            "version": num(0, 1e9),
            "updatedAt": num(0, 1e15),
            "updatedBy": text(64),
            "$other": {".validate": False},
        },
        "economy": {
            ".read": "auth != null",
            ".write": admin_write(),
            ".validate": A(IS_OBJ, "newData.hasChildren(['globalManualMult','globalAutoMult','globalStardustMult','globalEventMult'])" ),
            "globalManualMult": num(0.01, 1e6),
            "globalAutoMult": num(0.01, 1e6),
            "globalStardustMult": num(0.01, 1e6),
            "globalEventMult": num(0.01, 1e6),
            "offlineMult": num(0, 100),                      # 오프라인 수익 배율 (0 = 비활성, 1 = 기본 50% 속도, 2 = 2배)
            "offlineMaxSec": num(0, 2592000, integer=True),  # 오프라인 수익 최대 적립 시간(초) — 최대 30일
            "multiplierExpiresAt": num(0, 1e15),
            "feverUntil": num(0, 1e15),
            "feverMult": num(1, 100),
            "updatedAt": num(0, 1e15),
            "updatedBy": text(64),
            "events": {
                ".validate": A(IS_OBJ),
                # global seasonal event mode (admin-only) — every player follows this value live
                "mode": enum("none", "spring", "summer", "chuseok", "winter", "newyear", "aprilfools"),
                "candyComet": {".validate": "newData.isBoolean()"},
                "goldenHour": {".validate": "newData.isBoolean()"},
                "bossRush": {".validate": "newData.isBoolean()"},
                "giftDrop": {".validate": "newData.isBoolean()"},
                "eventStartUtc": text(30),
                "eventEndUtc": text(30),
                "$other": {".validate": False},
            },
            "themeBonus": {
                ".validate": A(IS_OBJ),
                "$themeId": {".validate": A(f"$themeId.matches({ITEM_KEY})", num(0, 10)[".validate"])},
            },
            "catalogOverrides": {
                ".validate": A(IS_OBJ),
                "$itemId": {
                    ".validate": IS_OBJ,
                    "cost": num(0, NUM_MAX),
                    "scale": num(1, 100),
                    "cps": num(0, 1e15),
                    "hidden": {".validate": "newData.isBoolean()"},
                    "disabled": {".validate": "newData.isBoolean()"},
                    "nameEn": text(40), "nameKo": text(40), "descEn": text(200), "descKo": text(200),
                    "$other": {".validate": False},
                },
            },
            "tierLocks": {
                ".validate": A(IS_OBJ),
                "$eraId": {".validate": A(f"$eraId.matches({ITEM_KEY})", "newData.isBoolean()")},
            },
            "giftDrop": {
                ".validate": A(IS_OBJ),
                "id": text(40), "value": num(0, 100000), "at": num(0, 1e15), "emoji": text(8), "from": text(40),
                "$other": {".validate": False},
            },
            "anticheat": {
                ".validate": A(IS_OBJ),
                "maxCps": num(1, 1000), "maxBurst": num(1, 1000), "autoFlag": {".validate": "newData.isBoolean()"},
                "autoQuarantine": {".validate": "newData.isBoolean()"},
                "robotStdMs": num(0, 200),
                "$other": {".validate": False},
            },
            # #139-142, #165 admin-tunable economy constants
            "tuning": {
                ".validate": A(IS_OBJ),
                "prestigeReqBase": num(1, NUM_MAX), "prestigeReqGrowth": num(1.0001, 1000),
                "prestigeBonusPct": num(0, 10), "stardustGrant": num(0, 1000000), "supernovaBonusPct": num(0, 10),
                "resonanceCap": num(1, 50, integer=True), "resonanceMaxMult": num(1, 100),
                "hyperdriveCap": num(1, 50, integer=True), "hyperdriveMaxMult": num(1, 100),
                "baseCritChance": num(0, 1), "baseCritMult": num(1, 1000),
                "comboCap": num(10, 10000, integer=True), "comboDecayMs": num(100, 600000, integer=True),
                "offlineMinIdleSec": num(0, 3600), "catchupPerDay": num(0, 1000, integer=True), "catchupGraceDays": num(0, 365, integer=True),
                "$other": {".validate": False},
            },
            # #126 recurring Happy Hour (KST window)
            "happyHour": {
                ".validate": A(IS_OBJ),
                "enabled": {".validate": "newData.isBoolean()"},
                "mult": num(1, 10), "weekday": num(-1, 6, integer=True), "startHour": num(0, 23, integer=True), "endHour": num(0, 24, integer=True),
                "$other": {".validate": False},
            },
            # #127 countdown to next event banner
            "nextEvent": {
                ".validate": A(IS_OBJ),
                "enabled": {".validate": "newData.isBoolean()"},
                "titleEn": text(60), "titleKo": text(60), "at": num(0, 1e15),
                "$other": {".validate": False},
            },
            # #128-129 Global Boss / Pinata — shared HP pool; approved players may only DECREMENT hpLeft
            "globalBoss": {
                ".validate": A(IS_OBJ),
                "id": text(40), "active": {".validate": "newData.isBoolean()"},
                "name": text(40), "emoji": text(8),
                "hpMax": num(1, NUM_MAX), "hpLeft": {
                    ".validate": num(0, NUM_MAX)[".validate"],
                    ".write": A(
                        "auth != null", APPROVED, NOT_BANNED,
                        "newData.isNumber()", "data.isNumber()",
                        "newData.val() >= 0", "newData.val() < data.val()",
                        "root.child('economy').child('globalBoss').child('active').val() === true",
                    ),
                },
                "startedAt": num(0, 1e15), "endsAt": num(0, 1e15),
                "rewardPct": num(0, 100), "rewardStardust": num(0, 1000000),
                "$other": {".validate": False},
            },
            # #130-132, #166-167 global pulses (storm / meteor / fireworks / reload / forcesave)
            "globalPulse": {
                ".validate": A(IS_OBJ),
                "id": text(40), "type": enum("storm", "meteor", "fireworks", "reload", "forcesave"), "at": num(0, 1e15),
                "$other": {".validate": False},
            },
            # #380-381 shared class co-op goal
            "coopGoal": {
                ".validate": A(IS_OBJ),
                "id": text(40), "active": {".validate": "newData.isBoolean()"},
                "titleEn": text(60), "titleKo": text(60), "metric": enum("clicks", "lifetime"),
                "target": num(1, NUM_MAX), "rewardType": enum("score", "stardust", "theme"), "rewardValue": num(0, NUM_MAX),
                "themeId": text(40), "endsAt": num(0, 1e15),
                "$other": {".validate": False},
            },
            "$other": {".validate": False},
        },
    }

# ── admin ops: macros / scheduledJobs / customTasks / userDirectives ────────
def make_admin_ops():
    return {
        "macros": {
            "$macroId": {
                ".read": ADMIN,
                ".write": admin_write(),
                ".validate": A(IS_OBJ, "newData.hasChildren(['id','name','description','data','createdAt','createdBy','updatedAt','deleted'])",
                               f"$macroId.matches(/^[A-Za-z0-9_-]{{1,40}}$/)", "newData.child('id').val() === $macroId"),
                "id": text(40), "name": text(40, 1), "description": text(200), "data": text(60000),
                "version": num(0, 1e9, integer=True), "note": text(200),
                "createdAt": num(0, 1e15), "createdBy": text(64), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
            }
        },
        "scheduledJobs": {
            "$jobId": {
                ".read": ADMIN,
                ".write": admin_write(),
                ".validate": A(IS_OBJ, "newData.hasChildren(['id','kind','at','payload','status','createdAt','createdBy','updatedAt','deleted'])",
                               f"$jobId.matches(/^[A-Za-z0-9_-]{{1,64}}$/)", "newData.child('id').val() === $jobId"),
                "id": text(64),
                "kind": enum("fever", "multiplier", "notice", "macro", "event", "saveInterval", "resetMultipliers"),
                "at": num(0, 1e15), "payload": text(2000),
                "status": enum("pending", "done", "canceled", "failed"),
                "error": text(200), "repeat": enum("none", "daily", "weekly"), "repeatCount": num(0, 1000, integer=True),
                "createdAt": num(0, 1e15), "createdBy": text(64), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
            }
        },
        "customTasks": {
            ".read": "auth != null",
            "$taskId": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(IS_OBJ, "newData.hasChildren(['id','name','description','icon','kind','target','rewardType','rewardValue','active','updatedAt','updatedBy','deleted'])",
                               f"$taskId.matches(/^[A-Za-z0-9][A-Za-z0-9_-]{{1,39}}$/)", "newData.child('id').val() === $taskId"),
                "id": text(40), "name": text(60, 1), "description": text(200), "icon": text(8),
                "kind": enum("custom", "tournament"),
                "target": num(0, NUM_MAX), "rewardType": enum("score", "stardust", "eventCurrency", "cps_bonus"),
                "rewardValue": num(0, 1e12), "active": {".validate": "newData.isBoolean()"},
                "metric": enum("clicks", "score", "lifetimeScore", "ownedTotal", "streak", "stardust", "epics"),
                "cooldownSec": num(0, 31536000, integer=True),
                "nameEn": text(60), "nameKo": text(60), "descEn": text(200), "descKo": text(200),
                "deletedAt": num(0, 1e15), "deletedBy": text(64),
                "verifiedUid": text(64), "verifiedScore": num(0, NUM_MAX), "verifiedAt": num(0, 1e15),
                "updatedAt": num(0, 1e15), "updatedBy": text(64), "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        "userDirectives": {
            "$uid": {
                ".read": O(ADMIN, OWN()),
                ".write": O(
                    A(ADMIN, "newData.exists()"),
                    A(OWN(), "newData.exists()", "data.exists()", "newData.child('consumed').val() === true",
                      "newData.child('at').val() === data.child('at').val()",
                      "newData.child('directive').val() === data.child('directive').val()",
                      "newData.child('issuedBy').val() === data.child('issuedBy').val()",
                      "newData.child('message').val() === data.child('message').val()"),
                ),
                ".validate": A(IS_OBJ, "newData.hasChildren(['directive','message','at','issuedBy','consumed'])",
                               "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)"),
                "directive": enum("golden", "boss", "meteor", "fever", "toast", "modal", "refresh", "signout", "gift", "forcesave"),
                "message": text(200), "at": num(0, 1e15), "issuedBy": text(64),
                "consumed": {".validate": "newData.isBoolean()"},
                "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
            }
        },
    }

# ── logs ────────────────────────────────────────────────────────────────────
def make_logs():
    return {
        "adminLogs": {
            "$logId": {
                ".read": ADMIN,
                ".write": A(
                    ADMIN, "!data.exists()", "newData.exists()",
                    "newData.child('actorUid').val() === auth.uid",
                    "newData.child('actorRole').val() === root.child('roles').child(auth.uid).val()",
                ),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','at','action','actorUid','actorEmail','actorRole','target','before','after','deleted'])",
                    "$logId.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                    "newData.child('id').val() === $logId",
                ),
                "id": text(64), "at": num(0, 1e15), "action": text(80, 1),
                "actorUid": text(64), "actorEmail": text(120), "actorRole": text(16),
                "target": text(200), "targetUid": text(64),
                "before": text(6000), "after": text(6000), "note": text(300),
                "prev": text(64), "chain": text(64),
                "deleted": {".validate": "newData.val() === false"},
                "$other": {".validate": False},
            }
        },
        "accessLogs": {
            "$logId": {
                ".read": ADMIN,
                ".write": A(
                    "!data.exists()", "newData.exists()", "auth != null",
                    "newData.child('actorUid').val() === auth.uid",
                    O(
                        ADMIN,
                        A(
                            "newData.child('actorRole').val() !== 'admin'",
                            ACTUAL_ROLE_IS_SELF,
                            "!(newData.child('type').isString() && newData.child('type').val().matches(/^(admin|perm|ban|ipban|mod|macro|customitem|economy|settings|job)/))",
                        ),
                    ),
                ),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','at','type','actorUid','actorEmail','actorRole','detail','deleted'])",
                    "$logId.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                    "newData.child('id').val() === $logId",
                ),
                "id": text(64), "at": num(0, 1e15), "type": text(40, 1),
                "actorUid": text(64), "actorEmail": text(120), "actorRole": text(16),
                "detail": text(400), "ip": text(64), "device": text(200),
                "deleted": {".validate": "newData.val() === false"},
                "$other": {".validate": False},
            }
        },
    }

# ── moderation / ipBans / memo / snapshots / leaderboard ────────────────────
def make_moderation():
    lockout = O(
        "root.child('roles').child($uid).val() !== 'admin'",
        A(
            "newData.child('banned').val() !== true",
            "!newData.child('timeoutUntil').exists() || newData.child('timeoutUntil').val() === 0",
        ),
    )
    board_user_write = A(
        OWN(), "newData.exists()", APPROVED, NOT_BANNED, NOT_TIMED_OUT, FREEZE_BOARDS_OFF,
        "newData.child('uid').val() === auth.uid",
        # #183 admin-set pins/hides/DQs/flags: a player may keep them but can never set OR clear them
        "(newData.child('hidden').val() === data.child('hidden').val() || (data.child('hidden').val() !== true && newData.child('hidden').val() !== true))",
        "(newData.child('dq').val() === data.child('dq').val() || (data.child('dq').val() !== true && newData.child('dq').val() !== true))",
        "(newData.child('pinned').val() === data.child('pinned').val() || (data.child('pinned').val() !== true && newData.child('pinned').val() !== true))",
        "(newData.child('flagged').val() === data.child('flagged').val() || (data.child('flagged').val() !== true && newData.child('flagged').val() !== true))",
        # #372/#34 admin-set group/badge tags are preserved by player writes
        "newData.child('group').val() === data.child('group').val()",
        "newData.child('badge').val() === data.child('badge').val()",
        "newData.child('score').val() <= root.child('saves').child(auth.uid).child('lifetimeScore').val()",
        "newData.child('lifetimeScore').val() <= root.child('saves').child(auth.uid).child('lifetimeScore').val()",
        "!newData.child('pureScore').isNumber() || newData.child('pureScore').val() <= newData.child('lifetimeScore').val()",
        "!newData.child('pbScore').isNumber() || newData.child('pbScore').val() <= newData.child('lifetimeScore').val()",
    )
    return {
        "userModeration": {
            "$uid": {
                ".read": O(ADMIN, OWN()),
                ".write": A(ADMIN, "newData.exists()", lockout),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['banned','timeoutUntil','shadowBan','giftLocked','socialLocked','updatedAt','updatedBy'])",
                    "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                ),
                "banned": {".validate": "newData.isBoolean()"},
                "bannedAt": num(0, 1e15), "bannedBy": text(64), "banReason": text(200), "banUntil": num(0, 1e15),
                "banMessage": text(300),
                "timeoutUntil": num(0, 1e15), "timeoutAt": num(0, 1e15), "timeoutBy": text(64), "timeoutReason": text(200),
                "shadowBan": {".validate": "newData.isBoolean()"},
                "giftLocked": {".validate": "newData.isBoolean()"},
                "socialLocked": {".validate": "newData.isBoolean()"},
                "trusted": {".validate": "newData.isBoolean()"},
                "slowModeCps": num(0, 1000),
                "flags": text(200),
                "strikes": num(0, 10, integer=True), "strikeReason": text(200), "strikeLog": text(1000),
                "spectatorReason": text(200),
                "welcomeMessage": text(300), "welcomeShownAt": num(0, 1e15),
                "flagSeverity": enum("none", "low", "medium", "high", "critical"),
                "trustScore": num(0, 100, integer=True),
                "overrides": {
                    ".validate": A(IS_OBJ),
                    "offlineMult": num(-1, 100), "offlineMaxSec": num(-1, 2592000, integer=True),
                    "saveIntervalSec": num(-1, 3600, integer=True), "maxClicksPerSec": num(-1, 1000, integer=True),
                    "$other": {".validate": False},
                },
                "restrictions": {
                    ".validate": A(IS_OBJ),
                    "disableAutoSave": {".validate": "newData.isBoolean()"},
                    "lockShop": {".validate": "newData.isBoolean()"},
                    "lockThemes": {".validate": "newData.isBoolean()"},
                    "lockExport": {".validate": "newData.isBoolean()"},
                    "spectator": {".validate": "newData.isBoolean()"},
                    "$other": {".validate": False},
                },
                "updatedAt": num(0, 1e15), "updatedBy": text(64),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        "ipBans": {
            "$ipKey": {
                ".read": ADMIN,
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['ip','banned','until','at','by','deleted'])",
                    "$ipKey === newData.child('ip').val().replace('.', '-')",
                    "$ipKey.matches(/^[0-9a-fA-F:-]{3,45}$/)",
                ),
                "ip": text(45), "banned": {".validate": "newData.isBoolean()"},
                "until": num(0, 1e15), "reason": text(200), "at": num(0, 1e15), "by": text(64),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        "adminMemo": {
            "$uid": {
                ".read": ADMIN,
                ".write": admin_write(),
                ".validate": A(IS_OBJ, "newData.hasChildren(['text','updatedAt','updatedBy','deleted'])",
                               "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)"),
                "text": text(4000), "updatedAt": num(0, 1e15), "updatedBy": text(64),
                "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
            }
        },
        "saveSnapshots": {
            "$uid": {
                # ADMIN-only write AND hard delete of the whole per-user snapshot tree (All Accounts → Restart).
                ".write": ADMIN,
                "$snapId": {
                    ".read": ADMIN,
                    ".validate": A(IS_OBJ, "newData.hasChildren(['id','reason','createdAt','createdBy','data','deleted'])",
                                   "$snapId.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                                   "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                                   "newData.child('id').val() === $snapId"),
                    "id": text(64), "reason": text(60), "createdAt": num(0, 1e15), "createdBy": text(64),
                    "data": text(60000), "label": text(80),
                    "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
                }
            }
        },
        "leaderboard": {
            ".read": "auth != null",
            "$uid": {
                ".read": "auth != null",
                # ADMIN may hard-delete a leaderboard entry (All Accounts → Restart); players keep board_user_write (newData.exists()).
                ".write": O(ADMIN, board_user_write),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['uid','name','score','lifetimeScore','manualCPS','autoCPS','stardust','updatedAt'])",
                    "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                    "newData.child('uid').val() === $uid",
                ),
                "uid": text(64), "name": safe_text(30, 1),
                "score": num(0, NUM_MAX), "lifetimeScore": num(0, NUM_MAX),
                "manualCPS": num(0, 1e15), "autoCPS": num(0, 1e15), "stardust": num(0, NUM_MAX),
                "updatedAt": num(0, 1e15),
                "streak": num(0, 100000, integer=True), "pbScore": num(0, NUM_MAX), "peakManualCPS": num(0, 1e15),
                "pureScore": num(0, NUM_MAX), "weekGained": num(0, NUM_MAX), "epics": num(0, 20, integer=True),
                "achCount": num(0, 200, integer=True), "theme": text(40), "bio": safe_text(60),
                "group": text(120), "badge": text(24), "anon": {".validate": "newData.isBoolean()"},
                "hidden": {".validate": "newData.isBoolean()"}, "dq": {".validate": "newData.isBoolean()"},
                "pinned": {".validate": "newData.isBoolean()"}, "flagged": {".validate": "newData.isBoolean()"},
                "reason": text(200), "$other": {".validate": False},
            }
        },
    }


def make_community():
    """v1.1.0 community & live-ops paths (redeem codes, inbox, feedback, polls, tournaments,
    changelog, fun facts, hall of fame, monthly archive, surveys, appeals, account requests, friends, referrals)."""
    code_re = r"/^[A-Z0-9_-]{3,24}$/"
    live_redeem = A(
        "root.child('redeemCodes').child($code).child('active').val() === true",
        "root.child('redeemCodes').child($code).child('deleted').val() !== true",
        O("root.child('redeemCodes').child($code).child('expiresAt').val() === 0",
          "root.child('redeemCodes').child($code).child('expiresAt').val() > now"),
    )
    return {
        # #133-135 promo / redeem codes — key is the normalised code; uses can only be incremented by approved players
        "redeemCodes": {
            "$code": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','code','rewardType','rewardValue','maxUses','uses','expiresAt','active','createdAt','createdBy','updatedAt','deleted'])",
                    f"$code.matches({code_re})",
                    "newData.child('code').val() === $code",
                ),
                "id": text(40), "code": text(24),
                "rewardType": enum("score", "stardust", "eventCurrency", "theme", "cps_bonus"),
                "rewardValue": num(0, NUM_MAX),
                "themeId": text(40),
                "maxUses": num(1, 1000000, integer=True),
                "uses": {
                    ".validate": num(0, 1000000, integer=True)[".validate"],
                    ".write": A(
                        "auth != null", APPROVED, NOT_BANNED,
                        "newData.isNumber()", "data.isNumber()",
                        "newData.val() === data.val() + 1",
                        "newData.val() <= root.child('redeemCodes').child($code).child('maxUses').val()",
                        live_redeem,
                    ),
                },
                "expiresAt": num(0, 1e15), "active": {".validate": "newData.isBoolean()"},
                "note": text(200),
                "createdAt": num(0, 1e15), "createdBy": text(64), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #192 write-once redeem claims per user
        "redeemClaims": {
            "$uid": {
                ".read": O(ADMIN, OWN("$uid")),
                "$code": {
                    ".write": O(
                        A(ADMIN, "newData.exists()"),
                        A(OWN("$uid"), "!data.exists()", "newData.exists()", APPROVED, NOT_BANNED,
                          "newData.child('uid').val() === $uid", "newData.child('code').val() === $code",
                          "newData.child('claimed').val() === true",
                          "root.child('redeemCodes').child($code).child('uses').val() < root.child('redeemCodes').child($code).child('maxUses').val()",
                          live_redeem),
                    ),
                    ".validate": A(
                        IS_OBJ,
                        "newData.hasChildren(['code','uid','rewardType','rewardValue','claimed','at','deleted'])",
                        f"$code.matches({code_re})", "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                        "newData.child('code').val() === $code",
                    ),
                    "code": text(24), "uid": text(64),
                    "rewardType": enum("score", "stardust", "eventCurrency", "theme", "cps_bonus"),
                    "rewardValue": num(0, NUM_MAX), "themeId": text(40),
                    "claimed": {".validate": "newData.isBoolean()"}, "at": num(0, 1e15),
                    "deleted": {".validate": "newData.isBoolean()"},
                    "$other": {".validate": False},
                },
            }
        },
        # #48-49 Admin → User System Inbox with read receipts
        "inbox": {
            "$uid": {
                ".read": O(ADMIN, OWN("$uid")),
                "$msgId": {
                    ".write": O(
                        admin_write(),
                        A(OWN("$uid"), "data.exists()", "newData.exists()",
                          "newData.child('read').val() === true",
                          "newData.child('from').val() === data.child('from').val()",
                          "newData.child('title').val() === data.child('title').val()",
                          "newData.child('message').val() === data.child('message').val()",
                          "newData.child('at').val() === data.child('at').val()",
                          "newData.child('kind').val() === data.child('kind').val()",
                          "newData.child('id').val() === data.child('id').val()"),
                    ),
                    ".validate": A(
                        IS_OBJ,
                        "newData.hasChildren(['id','from','title','message','at','read','kind','deleted'])",
                        f"$msgId.matches(/^[A-Za-z0-9_-]{{1,64}}$/)", "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                        "newData.child('id').val() === $msgId",
                    ),
                    "id": text(64), "from": safe_text(64), "title": safe_text(80, 1), "message": safe_text(600),
                    "at": num(0, 1e15), "read": {".validate": "newData.isBoolean()"}, "readAt": num(0, 1e15),
                    "kind": enum("message", "reply", "system", "welcome", "warning"),
                    "deleted": {".validate": "newData.isBoolean()"},
                    "$other": {".validate": False},
                },
            }
        },
        # #50-52, #428 player feedback / bug report inbox
        "feedback": {
            "$fbId": {
                ".read": O(ADMIN, A("auth != null", "data.child('uid').val() === auth.uid")),
                ".write": O(
                    admin_write(),
                    A("auth != null", APPROVED, "!data.exists()", "newData.exists()",
                      "newData.child('uid').val() === auth.uid", "newData.child('status').val() === 'new'",
                      "newData.child('deleted').val() === false", "newData.child('id').val() === $fbId"),
                ),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','uid','email','category','message','build','lang','status','createdAt','updatedAt','deleted'])",
                    f"$fbId.matches(/^[A-Za-z0-9_-]{{1,64}}$/)", "newData.child('id').val() === $fbId",
                ),
                "id": text(64), "uid": text(64), "email": text(120),
                "category": enum("bug", "balance", "theme", "admin", "other"),
                "message": safe_text(1000, 1), "build": text(16), "lang": enum("en", "ko"),
                "status": enum("new", "triaging", "done", "wontfix"),
                "reply": text(600), "replyAt": num(0, 1e15), "replyBy": text(64),
                "createdAt": num(0, 1e15), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #419-420 community poll (2 options) + one vote per signed-in player
        "polls": {
            ".read": "auth != null",
            "$pollId": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','question','questionKo','optionA','optionAKo','optionB','optionBKo','active','createdAt','createdBy','updatedAt','deleted'])",
                    f"$pollId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", "newData.child('id').val() === $pollId",
                ),
                "id": text(40), "question": text(120, 1), "questionKo": text(120),
                "optionA": text(60, 1), "optionAKo": text(60), "optionB": text(60, 1), "optionBKo": text(60),
                "active": {".validate": "newData.isBoolean()"}, "closesAt": num(0, 1e15),
                "createdAt": num(0, 1e15), "createdBy": text(64), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        "pollVotes": {
            "$uid": {
                ".read": O(ADMIN, OWN("$uid")),
                "$pollId": {
                    ".write": O(
                        admin_write(),
                        A(OWN("$uid"), "!data.exists()", "newData.exists()", APPROVED, NOT_BANNED,
                          "newData.child('pollId').val() === $pollId", "newData.child('uid').val() === $uid"),
                    ),
                    ".validate": A(
                        IS_OBJ,
                        "newData.hasChildren(['pollId','uid','choice','at','deleted'])",
                        f"$pollId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                    ),
                    "pollId": text(40), "uid": text(64), "choice": enum("a", "b"), "at": num(0, 1e15),
                    "deleted": {".validate": "newData.isBoolean()"},
                    "$other": {".validate": False},
                },
            }
        },
        # #136-138 tournament manager
        "tournaments": {
            ".read": "auth != null",
            "$tid": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','name','rules','prize','startAt','endsAt','status','whitelist','exclude','createdAt','createdBy','updatedAt','deleted'])",
                    f"$tid.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", "newData.child('id').val() === $tid",
                ),
                "id": text(40), "name": safe_text(80, 1), "rules": text(300), "prize": text(200),
                "startAt": num(0, 1e15), "endsAt": num(0, 1e15),
                "status": enum("draft", "open", "running", "ended"),
                "whitelist": text(600), "exclude": text(600),
                "snapshot": text(60000), "snapshotAt": num(0, 1e15),
                "createdAt": num(0, 1e15), "createdBy": text(64), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #99 live changelog editor (published entries shown in the in-game changelog modal)
        "changelog": {
            ".read": "auth != null",
            "$entryId": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','version','at','itemsEn','itemsKo','published','updatedAt','updatedBy','deleted'])",
                    f"$entryId.matches(/^[A-Za-z0-9_.-]{{1,40}}$/)", "newData.child('id').val() === $entryId",
                ),
                "id": text(40), "version": text(16), "at": text(20),
                "itemsEn": text(2000), "itemsKo": text(2000),
                "published": {".validate": "newData.isBoolean()"},
                "updatedAt": num(0, 1e15), "updatedBy": text(64),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #422 editable fun facts / tips ticker
        "funFacts": {
            ".read": "auth != null",
            "$factId": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','en','ko','createdAt','updatedAt','deleted'])",
                    f"$factId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", "newData.child('id').val() === $factId",
                ),
                "id": text(40), "en": safe_text(200, 1), "ko": text(200),
                "createdAt": num(0, 1e15), "updatedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #382 seasonal hall of fame
        "hallOfFame": {
            ".read": "auth != null",
            "$hofId": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','title','winner','note','at','createdAt','createdBy','deleted'])",
                    f"$hofId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", "newData.child('id').val() === $hofId",
                ),
                "id": text(40), "title": safe_text(80, 1), "winner": safe_text(60), "note": text(200),
                "at": num(0, 1e15), "createdAt": num(0, 1e15), "createdBy": text(64),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #436 monthly snapshot archive (previous month top 10 JSON)
        "monthlyArchive": {
            ".read": "auth != null",
            "$monthKey": {
                ".read": "auth != null",
                ".write": admin_write(),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','month','data','createdAt','createdBy','deleted'])",
                    "$monthKey.matches(/^[0-9]{4}-[0-9]{2}$/)", "newData.child('id').val() === $monthKey", "newData.child('month').val() === $monthKey",
                ),
                "id": text(7), "month": text(7), "data": text(60000),
                "createdAt": num(0, 1e15), "createdBy": text(64),
                "deleted": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            }
        },
        # #438 quick survey after clearing 100M (one per user)
        "surveys": {
            "$uid": {
                ".read": O(ADMIN, OWN("$uid")),
                ".write": O(
                    admin_write(),
                    A(OWN("$uid"), "!data.exists()", "newData.exists()", APPROVED, "newData.child('uid').val() === $uid"),
                ),
                ".validate": A(IS_OBJ, "newData.hasChildren(['uid','answer','at','deleted'])", "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)"),
                "uid": text(64), "answer": enum("too_fast", "just_right", "too_slow"), "at": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
            }
        },
        # #204 player appeal note for a flag (player edits their note; admin changes status)
        "appeals": {
            "$uid": {
                ".read": O(ADMIN, OWN("$uid")),
                ".write": O(
                    admin_write(),
                    A(OWN("$uid"), "newData.exists()", APPROVED, "newData.child('uid').val() === $uid",
                      O("!data.exists() && newData.child('status').val() === 'open'",
                        "data.exists() && newData.child('status').val() === data.child('status').val()")),
                ),
                ".validate": A(IS_OBJ, "newData.hasChildren(['uid','note','at','status','deleted'])", "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)"),
                "uid": text(64), "note": safe_text(400, 1), "at": num(0, 1e15),
                "status": enum("open", "reviewed", "closed"),
                "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
            }
        },
        # #231 soft account-delete request ticket
        "accountRequests": {
            "$uid": {
                ".read": O(ADMIN, OWN("$uid")),
                ".write": O(
                    admin_write(),
                    A(OWN("$uid"), "newData.exists()", APPROVED, "newData.child('uid').val() === $uid",
                      O("!data.exists() && newData.child('status').val() === 'pending'",
                        "data.exists() && newData.child('status').val() === data.child('status').val()")),
                ),
                ".validate": A(IS_OBJ, "newData.hasChildren(['uid','email','note','at','status','deleted'])", "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)"),
                "uid": text(64), "email": text(120), "note": text(300), "at": num(0, 1e15),
                "status": enum("pending", "resolved", "rejected"),
                "resolvedBy": text(64), "resolvedAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
            }
        },
        # #378 friend list (UID → boolean)
        "friends": {
            "$uid": {
                ".read": O(ADMIN, OWN("$uid")),
                ".write": O(admin_write(), A(OWN("$uid"), APPROVED, "newData.exists()")),
                ".validate": A(IS_OBJ, "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)"),
                "$friendUid": {".validate": A("$friendUid.matches(/^[A-Za-z0-9_-]{1,64}$/)", "newData.isBoolean()")},
            }
        },
        # #411 invite-a-friend referral log (new signup records who invited them)
        "referrals": {
            "$refUid": {
                ".read": O(ADMIN, OWN("$refUid")),
                "$newUid": {
                    ".write": O(
                        A(ADMIN, "newData.exists()"),
                        A("auth != null", "$newUid === auth.uid", "!data.exists()", "newData.exists()",
                          "newData.child('uid').val() === auth.uid", "auth.uid !== $refUid"),
                    ),
                    ".validate": A(
                        IS_OBJ,
                        "newData.hasChildren(['uid','at'])",
                        "$refUid.matches(/^[A-Za-z0-9_-]{1,64}$/)", "$newUid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                        "newData.child('uid').val() === $newUid",
                    ),
                    "uid": text(64), "at": num(0, 1e15),
                    "$other": {".validate": False},
                },
            }
        },
    }


def apply_admin_validate_bypass(node, _seen=None):
    """ADMIN 전권: 모든 .validate 앞에 ADMIN || (…) 를 붙여 관리자는 검증도 통과하게 한다.
    · True  → 그대로 True (이미 전체 허용 — permissions/admin)
    · False → ADMIN (예: $other 스키마 가드 — 비관리자는 여전히 차단, 관리자만 통과)
    · 문자열 → O(ADMIN, expr) = '((ADMIN) || (expr))' — 비관리자 평가는 기존식과 완전히 동일
    .read/.write 는 건드리지 않는다: roles .write:false(Console 전용), adminLogs/accessLogs
    append-only, soft-delete newData.exists(), anti-lockout 등은 그대로 유지된다.
    같은 dict 객체가 여러 경로에서 공유될 수 있으므로(id 기반 _seen) 한 번만 감싼다."""
    if _seen is None:
        _seen = set()
    if isinstance(node, dict):
        if id(node) in _seen:
            return
        _seen.add(id(node))
        for k in list(node.keys()):
            v = node[k]
            if k == ".validate":
                if v is True:
                    continue
                if v is False:
                    node[k] = ADMIN
                elif isinstance(v, str):
                    node[k] = True if v.strip() == "true" else O(ADMIN, v)
            elif k == ".indexOn":
                continue
            else:
                apply_admin_validate_bypass(v, _seen)
    elif isinstance(node, list):
        for x in node:
            apply_admin_validate_bypass(x, _seen)


def build_rules():
    rules = {"rules": {}}
    R = rules["rules"]
    R[".read"] = ADMIN     # ADMIN 은 모든 경로 읽기 가능 (프로필/점검/제재 상태 무관)
    R.update(make_accounts())
    R.update(make_settings_economy())
    R.update(make_admin_ops())
    R.update(make_logs())
    R.update(make_moderation())
    R.update(make_custom_items())
    R.update(make_community())
    R["saves"] = make_saves()
    R["$other"] = {".validate": False, ".read": False, ".write": False}
    # deep-copy first: shared child rule dicts (e.g. perm_children reused by subadmin/user) must be wrapped once each
    rules = copy.deepcopy(rules)
    apply_admin_validate_bypass(rules)
    return rules


def main():
    rules = build_rules()
    blob = json.dumps(rules, ensure_ascii=False, indent=2) + "\n"
    with open(OUT_RULES, "w", encoding="utf-8") as f:
        f.write(blob)
    digest = hashlib.sha256(blob.encode("utf-8")).hexdigest()
    size = len(blob.encode("utf-8"))
    hjs = ("/* AUTO-GENERATED by scripts/build_rules.py — do not edit by hand */\n"
           "window.CLICKER_RULES_SHA256 = '%s';\n"
           "window.CLICKER_RULES_SIZE = %d;\n" % (digest, size))
    with open(OUT_HASH, "w", encoding="utf-8") as f:
        f.write(hjs)
    print("database.rules.json: %d bytes, sha256=%s" % (size, digest))
    if size >= 256 * 1024:
        print("ERROR: rules exceed Firebase 256 KiB limit", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
