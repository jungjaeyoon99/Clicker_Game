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
  · unauth / user / subadmin 은 모든 관리자 경로에 접근 불가 (subadmin 도 권한 매트릭스 값과 무관)
  · 소프트 삭제 전용: 모든 레코드 쓰기 규칙에 newData.exists() (하드 삭제 불가, admin 포함)
  · append-only adminLogs / accessLogs (actorUid === auth.uid, actorRole === 실제 역할, 덮어쓰기 불가)
  · anti-lockout: 다른 admin 의 제재(차단/타임아웃) 금지, 다른 admin 의 save 수정/삭제 금지
  · 엄격한 .validate: 타입·범위·열거형·길이·키 정규식, 모르는 필드는 $other: false
"""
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

DIFFICULTY = ["common", "rare", "epic", "legendary", "mythic"]
MODES = ["draft", "sale", "assigned"]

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
)

ITEM_KEY = r"/^[a-z0-9_-]{1,32}$/"
CUSTOM_KEY = r"/^[A-Za-z0-9_-]{2,40}$/"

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
                A(ADMIN, "newData.exists()", O("auth.uid === $uid", "root.child('roles').child($uid).val() !== 'admin'")),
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
            "pbScore": num(0, NUM_MAX),
            "lastActiveAt": num(0, 1e15),
            "lastSavedAt": num(0, 1e15),
            "updatedAt": num(0, 1e15),
            "lastClickDelta": num(0, 1e9),
            "ip": text(64),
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
            "resetCodeHash": text(128),
            "resetLockUntil": num(0, 1e15),
            "settings": {
                ".validate": A(IS_OBJ),
                "notation": enum("short", "sci", "full"),
                "lowPower": {".validate": "newData.isBoolean()"},
                "sound": enum("thock", "click", "retro", "silent"),
                "i18n": enum("en", "ko"),
                "keybind": text(20),
                "particles": {".validate": "newData.isBoolean()"},
                "haptics": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            },
            "device": {
                ".validate": A(IS_OBJ, "newData.hasChildren(['ua','platform','touch'])"),
                "ua": text(200),
                "platform": text(40),
                "touch": {".validate": "newData.isBoolean()"},
                "$other": {".validate": False},
            },
            "meta": {
                ".validate": A(IS_OBJ, "newData.hasChildren(['flags','clientBuild'])"),
                "flags": text(200),
                "clientBuild": text(16),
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
                ".write": A(ADMIN, "newData.exists()"),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['id','name','emoji','description','rarity','mode','manualCpsFlat','manualCpsPct',"
                    "'autoCpsFlat','autoCpsPct','cost','scale','maxOwned','createdAt','createdBy','updatedAt','deleted'])",
                    "newData.child('id').val() === $customId",
                ),
                "id": text(40),
                "name": text(40, 1),
                "emoji": text(8),
                "description": text(240),
                "rarity": enum(*DIFFICULTY),
                "mode": enum(*MODES),
                "manualCpsFlat": num(0, 1e12),
                "manualCpsPct": num(0, 1e6),
                "autoCpsFlat": num(0, 1e12),
                "autoCpsPct": num(0, 1e6),
                "cost": num(0, NUM_MAX),
                "scale": num(1, 100),
                "maxOwned": num(1, 100000, integer=True),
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
                ".write": A(ADMIN, "newData.exists()"),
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
                "$customId": {
                    ".write": A(ADMIN, "newData.exists()"),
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
                "$itemId": {
                    ".write": A(ADMIN, "newData.exists()"),
                    ".validate": A(
                        IS_OBJ,
                        "newData.hasChildren(['itemId','kind','count','updatedAt','updatedBy','deleted'])",
                        f"$itemId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)",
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
    }

# ── users / roles / emailIndex / permissions ────────────────────────────────
def make_accounts():
    auto_approve = "root.child('settings').child('autoApproveSignup').val() === true"
    self_create_ok = A(
        "!data.exists()",
        "newData.child('status').val() === 'pending' || (" + auto_approve + " && newData.child('status').val() === 'approved')",
        "newData.child('deleted').val() !== true",
    )
    self_update_ok = A(
        "data.exists()",
        "newData.child('status').val() === data.child('status').val()",
        "newData.child('email').val() === data.child('email').val()",
        "newData.child('createdAt').val() === data.child('createdAt').val()",
        "newData.child('deleted').val() !== true",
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
            "admin": {".validate": A(IS_OBJ, "newData.hasChildren([" + ",".join("'%s'" % k for k in PERM_KEYS) + "])"), **perm_children},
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
                "displayName": text(30, 1),
                "status": enum("pending", "approved", "rejected"),
                "createdAt": num(0, 1e15),
                "updatedAt": num(0, 1e15),
                "approvedAt": num(0, 1e15),
                "approvedBy": text(64),
                "selfApproved": {".validate": "newData.isBoolean()"},
                "lastLoginAt": num(0, 1e15),
                "deleted": {".validate": "newData.isBoolean()"},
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
            "freezeClicking": {".validate": "newData.isBoolean()"},
            "freezeLeaderboards": {".validate": "newData.isBoolean()"},
            "noticeBanner": text(300),
            "noticeBannerEnabled": {".validate": "newData.isBoolean()"},
            "autoApproveSignup": {".validate": "newData.isBoolean()"},
            "lowPowerDefault": {".validate": "newData.isBoolean()"},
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
                "status": enum("pending", "done", "canceled"),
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
                               f"$taskId.matches(/^[A-Za-z0-9_-]{{2,40}}$/)", "newData.child('id').val() === $taskId"),
                "id": text(40), "name": text(60, 1), "description": text(200), "icon": text(8),
                "kind": enum("custom", "tournament"),
                "target": num(0, NUM_MAX), "rewardType": enum("score", "stardust", "eventCurrency", "cps_bonus"),
                "rewardValue": num(0, 1e12), "active": {".validate": "newData.isBoolean()"},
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
        "newData.child('hidden').val() !== true",
        "newData.child('dq').val() !== true",
        "newData.child('pinned').val() !== true",
        "newData.child('flagged').val() !== true",
        "newData.child('score').val() <= root.child('saves').child(auth.uid).child('lifetimeScore').val()",
        "newData.child('lifetimeScore').val() <= root.child('saves').child(auth.uid).child('lifetimeScore').val()",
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
                "timeoutUntil": num(0, 1e15), "timeoutAt": num(0, 1e15), "timeoutBy": text(64), "timeoutReason": text(200),
                "shadowBan": {".validate": "newData.isBoolean()"},
                "giftLocked": {".validate": "newData.isBoolean()"},
                "socialLocked": {".validate": "newData.isBoolean()"},
                "trusted": {".validate": "newData.isBoolean()"},
                "slowModeCps": num(0, 1000),
                "flags": text(200),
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
                "$snapId": {
                    ".read": ADMIN,
                    ".write": admin_write(),
                    ".validate": A(IS_OBJ, "newData.hasChildren(['id','reason','createdAt','createdBy','data','deleted'])",
                                   "$snapId.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                                   "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                                   "newData.child('id').val() === $snapId"),
                    "id": text(64), "reason": text(60), "createdAt": num(0, 1e15), "createdBy": text(64),
                    "data": text(60000),
                    "deleted": {".validate": "newData.isBoolean()"}, "$other": {".validate": False},
                }
            }
        },
        "leaderboard": {
            ".read": "auth != null",
            "$uid": {
                ".read": "auth != null",
                ".write": O(A(ADMIN, "newData.exists()"), board_user_write),
                ".validate": A(
                    IS_OBJ,
                    "newData.hasChildren(['uid','name','score','lifetimeScore','manualCPS','autoCPS','stardust','updatedAt'])",
                    "$uid.matches(/^[A-Za-z0-9_-]{1,64}$/)",
                    "newData.child('uid').val() === $uid",
                ),
                "uid": text(64), "name": text(30, 1),
                "score": num(0, NUM_MAX), "lifetimeScore": num(0, NUM_MAX),
                "manualCPS": num(0, 1e15), "autoCPS": num(0, 1e15), "stardust": num(0, NUM_MAX),
                "updatedAt": num(0, 1e15),
                "hidden": {".validate": "newData.isBoolean()"}, "dq": {".validate": "newData.isBoolean()"},
                "pinned": {".validate": "newData.isBoolean()"}, "flagged": {".validate": "newData.isBoolean()"},
                "reason": text(200), "$other": {".validate": False},
            }
        },
    }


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
    R["saves"] = make_saves()
    R["$other"] = {".validate": False, ".read": False, ".write": False}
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
