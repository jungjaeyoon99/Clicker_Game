#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Clicker_Game — UI 스모크 테스트 (Playwright, 로컬 127.0.0.1 전용)
  python3 scripts/ui_smoke.py [--json-out PATH]

· 실제 Firebase/DB 접근 0: 로컬 127.0.0.1 서버 + 가짜 Firebase SDK(scripts/mock_firebase.js)가
  실제 database.rules.json 을 rule_engine.js 로 그대로 평가한다.
· 역할별(unauth / user / pending / banned / subadmin / admin) 게임 + Supreme Head-Admin 패널을
  직접 조작하며 검증하고, 스크린샷은 downloads/clicker-*.png 에 저장한다.
"""
import json
import os
import sys
import threading
import time
import traceback
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
WORKSPACE = os.path.dirname(os.path.dirname(REPO))
DOWNLOADS = os.path.join(WORKSPACE, "downloads")
os.makedirs(DOWNLOADS, exist_ok=True)

from playwright.sync_api import sync_playwright  # noqa: E402

MOCK_JS = open(os.path.join(HERE, "mock_firebase.js"), encoding="utf-8").read()
RULE_ENGINE_JS = open(os.path.join(HERE, "rule_engine.js"), encoding="utf-8").read()
RULES_RAW = open(os.path.join(REPO, "database.rules.json"), encoding="utf-8").read()
RULES_JSON = json.loads(RULES_RAW)
MOCK_BUNDLE_JS = (
    "window.__CLICKER_MOCK_RULES = " + json.dumps(RULES_JSON, ensure_ascii=False) + ";\n"
    + RULE_ENGINE_JS + "\n" + MOCK_JS
)
DEFAULT_VIEWPORT = {"width": 1440, "height": 900}
NOW = int(time.time() * 1000)
T0 = NOW - 3 * 24 * 3600 * 1000

TEST_CONFIG_JS = """
window.CLICKER_FIREBASE_CONFIG = {
  apiKey: 'test-api-key', authDomain: 'clicker-test.firebaseapp.com',
  databaseURL: 'https://clicker-test-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'clicker-test', storageBucket: 'clicker-test.appspot.com',
  messagingSenderId: '1234567890', appId: '1:1234567890:web:testapp'
};
"""

EMAILS = {
    "uid-admin": "admin@clicker.test", "uid-sub": "sub@clicker.test", "uid-user": "user@clicker.test",
    "uid-other": "other@clicker.test", "uid-pend": "pend@clicker.test", "uid-banned": "banned@clicker.test",
    "uid-timed": "timed@clicker.test",
}
ACCOUNTS = {
    "uid-admin": {"email": EMAILS["uid-admin"], "password": "adminpw123"},
    "uid-sub": {"email": EMAILS["uid-sub"], "password": "subpw123"},
    "uid-user": {"email": EMAILS["uid-user"], "password": "userpw123"},
    "uid-other": {"email": EMAILS["uid-other"], "password": "otherpw123"},
    "uid-pend": {"email": EMAILS["uid-pend"], "password": "pendpw123"},
    "uid-banned": {"email": EMAILS["uid-banned"], "password": "banpw123"},
    "uid-timed": {"email": EMAILS["uid-timed"], "password": "timedpw123"},
}


class Checks:
    def __init__(self):
        self.passed = 0
        self.failed = 0
        self.groups = {}
        self.failures = []
        self.group = "general"

    def set_group(self, g):
        self.group = g
        if g not in self.groups:
            self.groups[g] = {"pass": 0, "fail": 0}

    def check(self, name, cond, extra=""):
        if self.group not in self.groups:
            self.groups[self.group] = {"pass": 0, "fail": 0}
        if cond:
            self.passed += 1
            self.groups[self.group]["pass"] += 1
        else:
            msg = "[" + self.group + "] " + name + (" :: " + str(extra) if extra else "")
            self.failures.append(msg)
            print("  ✗ " + msg)
            self.failed += 1
            self.groups[self.group]["fail"] += 1
        return bool(cond)


C = Checks()


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def start_server():
    handler = partial(QuietHandler, directory=REPO)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, port


def mk_save(uid, **kw):
    s = {
        "version": 1, "score": 1234, "lifetimeScore": 5000, "totalManualClicks": 300,
        "manualCPSBase": 12.5, "autoCPSBase": 40, "personalManualMult": 1, "personalAutoMult": 1, "personalGlobalMult": 1,
        "peakManualCPS": 9.2, "peakCPS": 55.5, "best10sBurstCPS": 8.4,
        "critChanceOverride": 0, "critMultOverride": 0, "comboPowerOverride": 0, "comboDurationOverride": 0,
        "feverTimeRemaining": 0, "pendingOfflineScore": 0,
        "stardust": 42, "lifetimeStardust": 150, "eventCurrency": 3, "currentUniverse": "home",
        "playtimeSeconds": 3600, "dailyStreak": 2, "lastLoginDate": time.strftime("%Y-%m-%d", time.gmtime()),
        "prestiges": 0,
        "owned": {"stone": 5, "knife": 2, "bullet": 1}, "customOwned": {}, "epics": {}, "stardustOwned": {},
        "upgrades": {"resonance": 1, "hyperdrive": 0, "tap": 2, "lens": 0, "forge": 0},
        "themes": {"equipped": "default", "owned": {"default": True, "midnight": True}},
        "tasks": {}, "achievements": {}, "splits": {}, "runs": {},
        "giftTree": {"cap": 10, "gifts": {"g1": {"from": "admin", "at": T0, "opened": False, "value": 5, "emoji": "🎁"}}},
        "customPricing": {},
        "resetCodeHash": "", "resetLockUntil": 0,
        "settings": {"notation": "short", "lowPower": False, "sound": "thock", "i18n": "en", "keybind": "Space", "particles": True, "haptics": True},
        "device": {"ua": "Mozilla/5.0 test", "platform": "web", "touch": False},
        "meta": {"flags": "", "clientBuild": "1.0.0"},
        "pbScore": 5000, "lastActiveAt": NOW - 5000, "lastSavedAt": NOW - 5000, "updatedAt": NOW - 5000,
        "lastClickDelta": 180, "ip": "203.0.113.7",
    }
    s.update(kw)
    return s


def mk_custom(cid, mode, name=None, **kw):
    d = {
        "id": cid, "name": name or ("Custom " + cid), "emoji": "🌟", "description": "Admin made custom item", "rarity": "epic",
        "mode": mode, "manualCpsFlat": 250, "manualCpsPct": 10, "autoCpsFlat": 0, "autoCpsPct": 25,
        "cost": 500, "scale": 1.5, "maxOwned": 25, "createdAt": T0, "createdBy": "uid-admin", "updatedAt": T0, "deleted": False,
    }
    d.update(kw)
    return d


def mk_settings(**kw):
    d = {"saveIntervalSec": 12, "maintenanceMode": False, "maintenanceMessage": "", "freezeClicking": False,
         "freezeLeaderboards": False, "noticeBanner": "", "noticeBannerEnabled": False, "autoApproveSignup": False,
         "lowPowerDefault": False, "version": 1, "updatedAt": T0, "updatedBy": "uid-admin"}
    d.update(kw)
    return d


def mk_economy(**kw):
    d = {"globalManualMult": 1, "globalAutoMult": 1, "globalStardustMult": 1, "globalEventMult": 1,
         "multiplierExpiresAt": 0, "feverUntil": 0, "feverMult": 2, "updatedAt": T0, "updatedBy": "uid-admin",
         "events": {"candyComet": False, "goldenHour": False, "bossRush": False, "giftDrop": False,
                    "eventStartUtc": "2026-12-20T00:00:00Z", "eventEndUtc": "2027-01-05T00:00:00Z"},
         "themeBonus": {}, "catalogOverrides": {}, "tierLocks": {}, "anticheat": {"maxCps": 40, "maxBurst": 60, "autoFlag": True, "autoQuarantine": False}}
    d.update(kw)
    return d


def mk_perm(sub_true=False):
    keys = ["manageItems", "editEconomy", "manageUsers", "editUserValues", "viewLive", "reviewFlags", "moderateUsers",
            "managePermissions", "viewAuditLogs", "viewAccessLogs", "manageTasks", "viewBackup"]
    return {"admin": {k: True for k in keys}, "subadmin": {k: bool(sub_true) for k in keys}, "user": {k: False for k in keys}}


def build_seed():
    fresh = int(time.time() * 1000)
    roles = {"uid-admin": "admin", "uid-sub": "subadmin", "uid-user": "user", "uid-other": "user", "uid-pend": "user", "uid-banned": "user", "uid-timed": "user"}
    users = {}
    for uid, email in EMAILS.items():
        name = {"uid-admin": "Head Admin", "uid-user": "Jaeyun", "uid-other": "Friend", "uid-pend": "Pending Kid", "uid-sub": "Sub Admin", "uid-banned": "Banned Kid", "uid-timed": "Timed Kid"}[uid]
        status = "pending" if uid == "uid-pend" else "approved"
        users[uid] = {"email": email, "displayName": name, "status": status, "createdAt": T0, "updatedAt": T0}
        if status == "approved":
            users[uid]["approvedAt"] = T0 + 10
            users[uid]["approvedBy"] = "uid-admin"
    # a user whose displayName starts with '=' to verify CSV formula-injection protection
    users["uid-formula"] = {"email": "formula@clicker.test", "displayName": "=HYPERLINK(\"http://evil\")", "status": "approved", "createdAt": T0, "updatedAt": T0, "approvedAt": T0, "approvedBy": "uid-admin"}
    return {
        "roles": roles,
        "permissions": mk_perm(False),
        "users": users,
        "emailIndex": {EMAILS[u].lower().replace(".", ","): {"uid": u, "email": EMAILS[u], "createdAt": T0} for u in EMAILS},
        "saves": {
            "uid-user": mk_save("uid-user", lastActiveAt=fresh - 5000, lastSavedAt=fresh - 5000, updatedAt=fresh - 5000),
            "uid-other": mk_save("uid-other", score=4000, lifetimeScore=4000, peakManualCPS=190, best10sBurstCPS=210, lastActiveAt=fresh - 5000, lastSavedAt=fresh - 5000, updatedAt=fresh - 5000, meta={"flags": "robotic", "clientBuild": "1.0.0"}),
            "uid-admin": mk_save("uid-admin", score=99999, lifetimeScore=99999, lastActiveAt=fresh - 5000, lastSavedAt=fresh - 5000, updatedAt=fresh - 5000),
            "uid-formula": mk_save("uid-formula", score=0, lifetimeScore=0, owned={}, totalManualClicks=0, lastActiveAt=fresh - 5000, lastSavedAt=fresh - 5000, updatedAt=fresh - 5000),
        },
        "customItems": {
            "c-draft": mk_custom("c-draft", "draft", "Secret Draft"),
            "c-sale": mk_custom("c-sale", "sale", "Star Pup", emoji="🐶", rarity="legendary", cost=100, maxOwned=5),
            "c-assigned": mk_custom("c-assigned", "assigned", "VIP Gift", emoji="🎁"),
        },
        "customItemIndex": {"c-sale": {"mode": "sale", "at": T0, "deleted": False}, "c-assigned": {"mode": "assigned", "at": T0, "deleted": False}},
        "userCustomItems": {"uid-user": {"c-assigned": {"itemId": "c-assigned", "count": 1, "grantedBy": "uid-admin", "grantedAt": T0, "source": "assign", "deleted": False}}},
        "userItems": {},
        "settings": mk_settings(),
        "economy": mk_economy(),
        "macros": {},
        "scheduledJobs": {},
        "customTasks": {},
        "userDirectives": {},
        "adminLogs": {"log-seed-1": {"id": "log-seed-1", "at": T0, "action": "seed.init", "actorUid": "uid-admin", "actorEmail": EMAILS["uid-admin"], "actorRole": "admin", "target": "system", "before": json.dumps({"demo": True}), "after": json.dumps({"demo": False}), "deleted": False}},
        "accessLogs": {},
        "userModeration": {
            "uid-banned": {"banned": True, "bannedAt": T0, "bannedBy": "uid-admin", "banReason": "test ban", "banUntil": 0, "timeoutUntil": 0, "shadowBan": False, "giftLocked": False, "socialLocked": False, "restrictions": {"disableAutoSave": False, "lockShop": False, "lockThemes": False, "lockExport": False, "spectator": False}, "updatedAt": T0, "updatedBy": "uid-admin"},
        },
        "ipBans": {},
        "adminMemo": {},
        "saveSnapshots": {},
        "leaderboard": {
            "uid-other": {"uid": "uid-other", "name": "Friend", "score": 4000, "lifetimeScore": 4000, "manualCPS": 12.5, "autoCPS": 40, "stardust": 42, "updatedAt": T0, "hidden": False, "dq": False, "pinned": False, "flagged": False},
        },
    }


def make_context(browser, seed_db, base, ip="203.0.113.7", bridge=False, viewport=None):
    ctx = browser.new_context(viewport=viewport or DEFAULT_VIEWPORT, accept_downloads=True)
    init = "window.__CLICKER_MOCK_SEED = " + json.dumps({"db": seed_db, "accounts": ACCOUNTS}, ensure_ascii=False) + ";"
    if bridge:
        init += "window.__CLICKER_MOCK_BRIDGE = true;"
    ctx.add_init_script(init)
    state = {"ip": ip}

    def handler(route):
        url = route.request.url
        try:
            if "/js/firebase-config.js" in url:
                route.fulfill(status=200, content_type="application/javascript; charset=utf-8", body=TEST_CONFIG_JS)
                return
            if "gstatic.com/firebasejs" in url:
                route.fulfill(status=200, content_type="application/javascript; charset=utf-8", body=MOCK_BUNDLE_JS)
                return
            if "api.ipify.org" in url:
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"ip": state["ip"]}))
                return
            if url.startswith(base):
                route.continue_()
                return
            if url.endswith(".css") or "fonts.googleapis" in url:
                route.fulfill(status=200, content_type="text/css", body="")
            else:
                route.fulfill(status=200, content_type="application/javascript", body="")
        except Exception:
            try:
                route.abort()
            except Exception:
                pass

    ctx.route("**/*", handler)
    return ctx, state


def new_page(ctx, uid=None, errs=None, url=None):
    page = ctx.new_page()
    page.set_default_timeout(15000)
    if uid:
        page.add_init_script("window.__MOCK_AUTH_UID = '" + uid + "';")
    e = errs if errs is not None else []
    page.on("console", lambda m: e.append("console.error: " + m.text) if m.type == "error" else None)
    page.on("pageerror", lambda ex: e.append("pageerror: " + str(ex)))
    page.on("dialog", lambda d: d.accept())
    if url:
        page.goto(url)
    return page


def mock_get(page, path):
    return page.evaluate("(p) => window.__mockGet(p)", path)


def mock_update(page, path, value):
    return page.evaluate("([p, v]) => window.__mockUpdate(p, v)", [path, value])


def denied(page):
    return page.evaluate("window.__mockDenied || []")


def clear_denied(page):
    try:
        page.evaluate("window.__mockDenied.length = 0; 0")
    except Exception:
        pass


def no_denied(page, label=""):
    d = denied(page)
    C.check("0 PERMISSION_DENIED (rules-enforced mock) " + label, len(d) == 0, str(d[:4]))
    return d


def path_errors(page):
    return page.evaluate("window.__mockPathErrors || []")


def no_path_errors(page, label=""):
    pe = path_errors(page)
    C.check("0 invalid-path errors " + label, len(pe) == 0, str(pe[:4]))
    return pe


def no_hard_delete(page, label=""):
    ops = page.evaluate("window.__mockOps || []")
    bad = [o for o in ops if o.get("op") == "remove" or (o.get("op") == "set" and o.get("value") is None)]
    C.check("no hard delete (remove/null) in mock ops " + label, len(bad) == 0, str(bad[:3]))


def no_errors(errs, label=""):
    C.check("0 console/page errors " + label, len(errs) == 0, str(errs[:4]))
    return errs


def wait_until(fn, timeout=8.0, interval=0.25):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(interval)
    return False


def reauth_fill(page, pw):
    page.wait_for_selector("#reauthPw", timeout=5000)
    page.fill("#reauthPw", pw)
    page.click("#reauthSubmit")
    page.wait_for_timeout(350)


# ════════════════════════════════════════════════════════════════════════════
#  SCENARIOS
# ════════════════════════════════════════════════════════════════════════════
def scenario_unauth(browser, base):
    C.set_group("unauth")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, None, errs, base + "/index.html")
    page.wait_for_timeout(900)
    C.check("auth view visible when signed out", page.is_visible("#authView"))
    C.check("game view hidden when signed out", not page.is_visible("#gameView"))
    C.check("login form has email+password inputs", page.is_visible("#authEmail") and page.is_visible("#authPassword"))
    C.check("footer copyright present", "© 2026 Jeong Jae Yun. All rights reserved." in page.inner_text("footer"))
    # wrong sign in shows message
    page.fill("#authEmail", "user@clicker.test")
    page.fill("#authPassword", "wrongpass")
    page.click("#authSubmit")
    page.wait_for_timeout(500)
    C.check("wrong password shows error message", page.is_visible("#authMsg") and "Wrong" in page.inner_text("#authMsg"))
    no_denied(page, "unauth")
    no_errors(errs, "unauth")
    ctx.close()


def scenario_signup(browser, base):
    """Sign-up: language selector (한국어/English), live password policy checklist, weak passwords blocked,
    pass123! (lowercase + number + special, no uppercase) accepted, pending gate in chosen language,
    and post-signup top-bar toggle persisting to RTDB."""
    C.set_group("signup")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, None, errs, base + "/index.html")
    page.wait_for_selector("#authView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(500)
    page.click("#btnToggleSignup")
    page.wait_for_timeout(250)
    C.check("sign-up mode reveals name, language selector and password checklist", page.is_visible("#authName") and page.is_visible("#authLang") and page.is_visible("#pwChecklist"))
    C.check("sign-up submit label switches to Sign up", "Sign up" in page.inner_text("#authSubmit"))
    opts = page.eval_on_selector_all("#authLang option", "els => els.map(e => e.textContent)")
    C.check("sign-up language selector offers English and 한국어", "English" in opts and "한국어" in opts, opts)
    C.check("password input enforces minlength 8 / maxlength 4096", page.get_attribute("#authPassword", "minlength") == "8" and page.get_attribute("#authPassword", "maxlength") == "4096")
    C.check("password input has NO uppercase requirement text", "uppercase" not in page.inner_text("#pwChecklist").lower())
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-signup-en.png"))
    # choose 한국어 on the sign-up form → auth screen switches to Korean
    page.select_option("#authLang", "ko")
    page.wait_for_timeout(250)
    C.check("sign-up language = ko translates the auth screen (회원가입)", "회원가입" in page.inner_text("#authSubmit"), page.inner_text("#authSubmit"))
    C.check("KO password checklist text shown (소문자 / 숫자 / 특수문자)", "소문자" in page.inner_text("#pwChecklist") and "숫자" in page.inner_text("#pwChecklist") and "특수문자" in page.inner_text("#pwChecklist"))
    page.fill("#authName", "New Kid")
    page.fill("#authEmail", "newkid@clicker.test")
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-signup-ko.png"))
    pw_msg_ko = page.evaluate("window.I18N.ko.pwWeakMsg")
    pw_msg_en = page.evaluate("window.I18N.en.pwWeakMsg")
    C.check("weak-password message exists in EN and KO", len(pw_msg_ko) > 10 and len(pw_msg_en) > 10)

    def exists_newkid():
        return page.evaluate("Object.values(window.__mockGet('users')||{}).some(u => u && u.email === 'newkid@clicker.test')")

    weak = [("PASS123!", "lower", "missing lowercase"), ("password!", "num", "missing number"), ("pass1234", "special", "missing special"), ("pa1!", "len", "shorter than 8")]
    for pw, rule, label in weak:
        page.fill("#authPassword", pw)
        page.wait_for_timeout(120)
        row_cls = page.locator('[data-pw-rule="' + rule + '"]').get_attribute("class") or ""
        C.check("live checklist flags missing rule (" + rule + "): " + label, "bad" in row_cls.split() and "ok" not in row_cls.split(), row_cls)
        page.click("#authSubmit")
        page.wait_for_timeout(350)
        C.check("weak password blocked on sign-up: " + label, page.is_visible("#authView") and page.is_visible("#authMsg") and pw_msg_ko[:14] in page.inner_text("#authMsg"), page.inner_text("#authMsg"))
        C.check("no account created for weak password (" + label + ")", not exists_newkid())
    no_denied(page, "signup weak passwords")

    # pass123! — lowercase + number + special, NO uppercase needed → all 4 checklist rules ok
    page.fill("#authPassword", "pass123!")
    page.wait_for_timeout(150)
    ok_rules = page.evaluate("Array.from(document.querySelectorAll('#pwChecklist [data-pw-rule]')).every(el => el.classList.contains('ok'))")
    C.check("live checklist: pass123! satisfies all 4 rules (no uppercase required)", ok_rules)
    page.click("#authSubmit")
    ok_pending = wait_until(lambda: page.is_visible("#statusView"), 7)
    C.check("valid sign-up pass123! accepted → pending approval gate", ok_pending)
    C.check("pending gate is Korean (승인 대기 중) for the ko sign-up", "승인 대기 중" in page.inner_text("#statusTitle"), page.inner_text("#statusTitle"))
    uid = page.evaluate("(() => { var us = window.__mockGet('users')||{}; return Object.keys(us).find(k => us[k] && us[k].email === 'newkid@clicker.test') || ''; })()")
    C.check("new user profile created with users/{uid}/lang = ko", bool(uid) and (mock_get(page, "users/" + uid) or {}).get("lang") == "ko", uid)
    C.check("new user profile keeps chosen display name", bool(uid) and (mock_get(page, "users/" + uid) or {}).get("displayName") == "New Kid")
    C.check("language choice remembered locally (clicker_lang_v1 = ko)", page.evaluate("localStorage.getItem('clicker_lang_v1')") == "ko")
    no_denied(page, "signup valid account")

    if uid:
        prof = mock_get(page, "users/" + uid) or {}
        prof["status"] = "approved"
        mock_update(page, "users/" + uid, prof)
        page.reload()
        ok_game = wait_until(lambda: page.is_visible("#gameView"), 9)
        C.check("approved sign-up enters the game in Korean (과제)", ok_game and "과제" in page.inner_text("#btnTasks"))
        C.check("KO game shop shows 돌멩이", "돌멩이" in page.inner_text("#shopList"))
        C.check("KO game: main tools translated (통계 / 데이터 / 순위표)", "통계" in page.inner_text("#btnStats") and "데이터" in page.inner_text("#btnData") and "순위표" in page.inner_text("#btnBoard"))
        # top-bar toggle → English, persisted to RTDB users/{uid}/lang and saves/{uid}/settings/i18n
        page.click("#btnLang")
        page.wait_for_timeout(450)
        C.check("top-bar toggle switches live UI to English (Tasks)", "Tasks" in page.inner_text("#btnTasks"))
        C.check("toggle persists users/{uid}/lang = en", (mock_get(page, "users/" + uid) or {}).get("lang") == "en")
        ok_sv = wait_until(lambda: ((mock_get(page, "saves/" + uid) or {}).get("settings") or {}).get("i18n") == "en", 7)
        C.check("toggle persists saves/{uid}/settings/i18n = en", ok_sv, mock_get(page, "saves/" + uid))
        page.click("#btnLang")
        page.wait_for_timeout(450)
        C.check("toggle back to Korean → 과제 + users/{uid}/lang = ko", "과제" in page.inner_text("#btnTasks") and (mock_get(page, "users/" + uid) or {}).get("lang") == "ko")
        # a Korean-mode modal renders in Korean (Tasks modal: 일반 / 기간 한정 / 반복 / 모두 받기)
        page.click("#btnTasks")
        page.wait_for_timeout(350)
        tb = page.inner_text("#modalBody")
        C.check("KO Tasks modal translates tabs + buttons (일반 / 기간 한정 / 반복 / 모두 받기)", "일반" in tb and "기간 한정" in tb and "반복" in tb and "모두 받기" in tb, tb[:120])
        page.click("#modalClose")
    no_denied(page, "signup game flow")
    no_errors(errs, "signup")
    ctx.close()


def scenario_pending_and_banned(browser, base):
    C.set_group("gate")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    p1 = new_page(ctx, "uid-pend", errs, base + "/index.html")
    p1.wait_for_timeout(1500)
    C.check("pending user sees status view", p1.is_visible("#statusView") and not p1.is_visible("#gameView"))
    C.check("pending message shown", "Waiting for approval" in p1.inner_text("#statusTitle"))
    no_denied(p1, "pending")
    p2 = new_page(ctx, "uid-banned", [], base + "/index.html")
    p2.wait_for_timeout(1500)
    C.check("banned user sees banned status", p2.is_visible("#statusView") and "Banned" in p2.inner_text("#statusTitle"))
    no_denied(p2, "banned")
    # non-admin cannot enter admin console
    p3 = new_page(ctx, "uid-user", [], base + "/admin/index.html")
    p3.wait_for_timeout(1500)
    C.check("non-admin /admin/ shows gate (not console)", p3.is_visible("#adminGate") and not p3.is_visible("#adminApp"))
    C.check("gate explains not a Head-Admin", "Not a Head-Admin" in p3.inner_text("#gateTitle"))
    no_denied(p3, "non-admin gate")
    no_errors(errs, "gate")
    ctx.close()


def scenario_user(browser, base, shots):
    C.set_group("user-game")
    seed = build_seed()
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(700)
    C.check("game view visible for approved user", page.is_visible("#gameView"))
    C.check("user chip shows PLAYER role", "PLAYER" in page.inner_text("#userChip"))
    C.check("admin link hidden for normal user", not page.is_visible("#btnAdmin"))
    C.check("seeded score rendered", page.inner_text("#bigScore") not in ("0", ""), page.inner_text("#bigScore"))
    C.check("shop renders stone card", page.locator('#shopList [data-item="stone"]').count() == 1)
    C.check("era tabs = 17 eras", page.locator("#eraTabs .eraPill").count() == 17)

    # clicking the spacebar
    before_clicks = page.evaluate("Clicker.state.totalManualClicks")
    before_score = page.evaluate("Clicker.state.score")
    page.click("#spacebar")
    page.click("#spacebar")
    page.keyboard.press("Space")
    page.keyboard.press("Space")
    page.wait_for_timeout(200)
    after_clicks = page.evaluate("Clicker.state.totalManualClicks")
    C.check("spacebar click + key press increments totalManualClicks (4)", after_clicks == before_clicks + 4, "%s → %s" % (before_clicks, after_clicks))
    C.check("clicking increases score", page.evaluate("Clicker.state.score") > before_score)
    C.check("combo text updates", "COMBO" in page.inner_text("#comboText"))
    C.check("peakManualCPS recorded", page.evaluate("Clicker.state.peakManualCPS") >= 1)

    # buying regular item x1
    page.evaluate("Clicker.state.score = 100000; Clicker.refresh(); 0")
    page.click('#shopList [data-buy="stone"]')
    page.wait_for_timeout(200)
    C.check("buy stone increments owned", page.evaluate("Clicker.state.owned.stone") == 6, page.evaluate("Clicker.state.owned.stone"))
    # buy x10 then switch to MAX
    page.click('#buyAmounts [data-amt="10"]')
    page.wait_for_timeout(120)
    C.check("x10 buy button label shows ×10", "×10" in page.inner_text('#shopList [data-item="stone"] .buyBtn'))
    page.click('#buyAmounts [data-amt="max"]')
    page.wait_for_timeout(120)
    C.check("MAX buy button label shows ×", "×" in page.inner_text('#shopList [data-item="stone"] .buyBtn'))
    page.click('#buyAmounts [data-amt="1"]')
    page.wait_for_timeout(120)
    # filters
    page.evaluate("Clicker.state.score = 0; Clicker.refresh(); 0")
    page.wait_for_timeout(150)
    page.check("#chkAffordable")
    page.wait_for_timeout(200)
    C.check("affordable-only filter keeps only affordable cards (none when broke)", page.locator("#shopList .shopCard").count() == 0, page.locator("#shopList .shopCard").count())
    page.uncheck("#chkAffordable")
    page.wait_for_timeout(150)
    page.evaluate("Clicker.state.score = 50000; Clicker.refresh(); 0")
    # locked era view
    page.click('#eraTabs [data-era="deepsea"]')
    page.wait_for_timeout(200)
    C.check("locked era shows locked notice", "Locked" in page.inner_text("#shopList"))
    page.click('#eraTabs [data-era="tools"]')
    page.wait_for_timeout(200)
    C.check("tools era lists knife", page.locator('#shopList [data-item="knife"]').count() == 1)

    # ── Admin Special / Custom items space (separate) ───────────────────────
    C.check("custom section exists as separate space", page.locator("#customSection.specialSpace").count() == 1)
    C.check("sale custom item shown with For Sale badge", page.locator('#customList [data-custom="c-sale"] .badgeSale').count() == 1)
    C.check("assigned custom item shown with Assigned badge", page.locator('#customList [data-custom="c-assigned"] .badgeAssigned').count() == 1)
    C.check("draft custom item is NOT in the game DOM", page.locator('#customList [data-custom="c-draft"]').count() == 0 and "Secret Draft" not in page.inner_text("#customList"))
    C.check("custom section is not inside #shopList", page.locator("#shopList [data-custom]").count() == 0)
    page.evaluate("Clicker.state.score = 5000; Clicker.refresh(); 0")
    page.wait_for_timeout(150)
    page.click('#customList [data-buy-custom="c-sale"]')
    page.wait_for_timeout(200)
    C.check("buying sale custom item increments customOwned", page.evaluate("Clicker.state.customOwned['c-sale']") == 1)
    C.check("custom item boosts derived manual CPS (flat+pct)", page.evaluate("Clicker.derived.manualCPSBase") > 100, page.evaluate("Clicker.derived.manualCPSBase"))

    # ── Themes: equip only-while-equipped bonus ──────────────────────────────
    page.click("#btnThemes")
    page.wait_for_selector("#modalOverlay:not(.hidden)")
    C.check("themes modal has tabs", page.locator('[data-theme-tab]').count() == 4)
    page.click('[data-theme-tab="owned"]')
    page.wait_for_timeout(150)
    tm_before = page.evaluate("Clicker.derived.themeMult")
    page.click('[data-equip-theme="midnight"]')
    page.wait_for_timeout(200)
    C.check("equipping midnight theme sets state", page.evaluate("Clicker.state.themes.equipped") == "midnight")
    C.check("body data-theme updated", page.get_attribute("body", "data-theme") == "midnight")
    C.check("equipped theme bonus active (themeMult > 1)", page.evaluate("Clicker.derived.themeMult") > tm_before, page.evaluate("Clicker.derived.themeMult"))
    page.click("#modalClose")
    page.wait_for_timeout(150)
    page.click('[data-equip-theme="default"]') if page.locator('[data-equip-theme="default"]').count() else None
    page.evaluate("Clicker.equipTheme('default'); 0")

    # ── Tasks modal + claim ──────────────────────────────────────────────────
    page.click("#btnTasks")
    page.wait_for_selector("#modalOverlay:not(.hidden)")
    C.check("tasks modal has Regular/Limited/Repeatable tabs", page.locator('[data-task-tab]').count() == 3)
    C.check("task rows rendered", page.locator("#modalBody .taskRow").count() >= 5)
    page.click('[data-task-tab="repeatable"]')
    page.wait_for_timeout(120)
    page.click('[data-task-tab="regular"]')
    page.wait_for_timeout(120)
    # force enough clicks to make first task claimable
    page.evaluate("Clicker.state.totalManualClicks = 500; Clicker.refresh(); Clicker.openModal('tasks','x'); Clicker.renderModalBody(); 0")
    page.wait_for_timeout(200)
    page.click('[data-claim="first-100-clicks"]')
    page.wait_for_timeout(200)
    C.check("task claim recorded in state", page.evaluate("Clicker.state.tasks['first-100-clicks'].claimed") == 1)
    page.click("#modalClose")

    # ── Epics / stats / board / gifts / changelog / data modals ─────────────
    for btn, needle in [("#btnEpics", "The First Spark"), ("#btnStats", "Speedrun Goals"), ("#btnBoard", "Public leaderboard"),
                        ("#btnGifts", "Gift Tree"), ("#btnChangelog", "v1.0.0")]:
        page.click(btn)
        page.wait_for_timeout(200)
        C.check("modal via " + btn + " renders", needle in page.inner_text("#modalBody"), needle)
        page.click("#modalClose")
        page.wait_for_timeout(100)
    # gift open
    page.click("#btnGifts")
    page.wait_for_timeout(150)
    sc_before = page.evaluate("Clicker.state.score")
    page.click('[data-open-gift="g1"]')
    page.wait_for_timeout(150)
    C.check("opening gift adds % of score and marks opened", page.evaluate("Clicker.state.giftTree.gifts.g1.opened") and page.evaluate("Clicker.state.score") > sc_before)
    page.click("#modalClose")
    # stats modal extras
    page.click("#btnStats")
    page.wait_for_timeout(150)
    C.check("stats modal has SVG sparkline", page.locator("#modalBody svg").count() >= 1)
    C.check("stats modal has share card", page.locator("#shareCard").count() == 1)
    page.click("#modalClose")

    # ── Data page: export / import / reset code / settings ──────────────────
    page.click("#btnData")
    page.wait_for_selector("#modalOverlay:not(.hidden)")
    C.check("data modal shows save interval", "12 s" in page.inner_text("#modalBody"))
    export_txt = page.input_value("#dataExportText")
    C.check("export is CLICKER1 format with checksum", "CLICKER1" in export_txt and "checksum" in export_txt)
    page.fill("#dataImportText", "{not valid")
    page.click("#btnDataImport")
    page.wait_for_timeout(150)
    C.check("invalid import rejected with message", "✗" in page.inner_text("#dataImportMsg"))
    # import a modified valid export
    mod_txt = page.evaluate("(() => { var s = Clicker.state; var c = JSON.parse(JSON.stringify(s)); c.score = 777777; return JSON.stringify(c); })()")
    page.fill("#dataImportText", mod_txt)
    page.click("#btnDataImport")
    page.wait_for_timeout(200)
    C.check("raw JSON import applied", page.evaluate("Clicker.state.score") >= 777777 and page.evaluate("Clicker.state.score") < 777777 + 50000)
    page.click("#btnDataRollback")
    page.wait_for_timeout(200)
    C.check("1-slot rollback restores previous state", page.evaluate("Clicker.state.score") < 777777)
    # reset code
    page.fill("#resetCodeInput", "1234")
    page.click("#btnSetResetCode")
    page.wait_for_timeout(150)
    C.check("reset code stored as hash (not plaintext)", page.evaluate("!!Clicker.state.resetCodeHash && Clicker.state.resetCodeHash !== '1234'"))
    page.fill("#resetCodeInput", "9999")
    page.click("#btnEnterResetCode")
    page.wait_for_timeout(150)
    C.check("wrong reset code rejected → erase disabled", not page.evaluate("Clicker.canEraseNow()"))
    page.fill("#resetCodeInput", "1234")
    page.click("#btnEnterResetCode")
    page.wait_for_timeout(150)
    C.check("correct reset code unlocks erase", page.evaluate("Clicker.canEraseNow()"))
    page.click("#btnForgotReset")
    page.wait_for_timeout(150)
    C.check("forgot code starts 30-min wait and locks erase", page.evaluate("Clicker.state.resetLockUntil > Date.now()") and not page.evaluate("Clicker.canEraseNow()"))
    C.check("erase button disabled while locked", page.is_disabled("#btnHoldErase"))
    # settings: low power, language, notation
    page.check("#chkLowPower")
    page.wait_for_timeout(200)
    C.check("low-power toggles body class", page.evaluate("document.body.classList.contains('low-power')"))
    page.uncheck("#chkLowPower")
    page.select_option("#selLang", "ko")
    page.wait_for_timeout(350)
    C.check("language switch to Korean updates UI text", "과제" in page.inner_text("#btnTasks"))
    C.check("KO mode: top-bar language button offers English", "English" in page.inner_text("#btnLang"))
    C.check("KO mode: era tabs translated (돌 시대)", "돌 시대" in page.inner_text("#eraTabs"))
    C.check("KO mode: shop item labels translated (칼 in Tools era)", "칼" in page.inner_text("#shopList"))
    C.check("KO mode: stat labels translated (점수 / 누적)", "점수" in page.inner_text("#statsRow") and "누적" in page.inner_text("#statsRow"))
    C.check("KO mode: HTML lang attribute = ko", page.evaluate("document.documentElement.lang") == "ko")
    C.check("KO mode: data modal is translated (주기적 RTDB 활동 동기화)", "주기적 RTDB 활동 동기화" in page.inner_text("#modalBody"))
    C.check("language choice persisted to users/uid-user/lang = ko (RTDB)", (mock_get(page, "users/uid-user") or {}).get("lang") == "ko", mock_get(page, "users/uid-user"))
    ok_lang_save = wait_until(lambda: ((mock_get(page, "saves/uid-user") or {}).get("settings") or {}).get("i18n") == "ko", 5)
    C.check("language choice persisted to saves/uid-user/settings/i18n = ko (RTDB)", ok_lang_save)
    C.check("language choice persisted to localStorage", page.evaluate("localStorage.getItem('clicker_lang_v1')") == "ko")
    # top-bar toggle switches the live UI back to English and persists
    page.click("#modalClose")
    page.wait_for_timeout(150)
    page.click("#btnLang")
    page.wait_for_timeout(400)
    C.check("top-bar toggle switches live UI to English (Tasks / Stone Age)", "Tasks" in page.inner_text("#btnTasks") and "Stone Age" in page.inner_text("#eraTabs"))
    C.check("toggle persists users/uid-user/lang = en", (mock_get(page, "users/uid-user") or {}).get("lang") == "en")
    # reopen data modal and switch via Settings select back to en (canonical path)
    page.click("#btnData")
    page.wait_for_timeout(350)
    page.select_option("#selLang", "ko")
    page.wait_for_timeout(300)
    C.check("settings select KO re-renders modal in Korean", "주기적 RTDB 활동 동기화" in page.inner_text("#modalBody"))
    page.select_option("#selLang", "en")
    page.wait_for_timeout(250)
    page.select_option("#selNotation", "full")
    page.wait_for_timeout(150)
    C.check("notation switch to full shows comma format", "," in page.inner_text("#lifeScore") or page.inner_text("#lifeScore").isdigit())
    page.select_option("#selNotation", "short")
    page.wait_for_timeout(100)
    page.click("#modalClose")
    page.wait_for_timeout(150)

    # ── Sync now (writes saves + leaderboard) ────────────────────────────────
    page.evaluate("Clicker.state.score = 4321; Clicker.state.lifetimeScore = 98765; Clicker.refresh(); 0")
    page.click("#btnSyncNow")
    ok = wait_until(lambda: abs((mock_get(page, "saves/uid-user") or {}).get("score", 0) - 4321) < 50000 and (mock_get(page, "saves/uid-user") or {}).get("lastSavedAt", 0) > NOW, 5)
    C.check("Sync now writes saves/{uid} (PDV via rules)", ok, (mock_get(page, "saves/uid-user") or {}).get("score"))
    sv = mock_get(page, "saves/uid-user") or {}
    C.check("synced save carries derived CPS + lastSavedAt", sv.get("autoCPSBase", 0) > 0 and sv.get("lastSavedAt", 0) > 0)
    lbv = mock_get(page, "leaderboard/uid-user") or {}
    C.check("leaderboard mirror written", 98765 <= lbv.get("score", 0) < 98765 + 50000, lbv)
    C.check("sync status shows Saved", "Saved" in page.inner_text("#syncStatus"))
    no_denied(page, "user flow")
    no_hard_delete(page, "user flow")
    no_path_errors(page, "user flow")

    # ── periodic sync fires on the interval (12 s seed) ──────────────────────
    t_before = mock_get(page, "saves/uid-user").get("lastSavedAt")
    ok2 = wait_until(lambda: mock_get(page, "saves/uid-user").get("lastSavedAt", 0) != t_before, 15, 0.5)
    C.check("periodic RTDB sync fires automatically on settings.saveIntervalSec (12 s)", ok2)
    C.check("sync hint shows interval", "12" in page.inner_text("#syncHint"), page.inner_text("#syncHint"))

    # ── screenshots ──────────────────────────────────────────────────────────
    page.evaluate("window.scrollTo(0,0); 0")
    page.wait_for_timeout(250)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-game-main.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-game-main.png"))
    page.locator("#customSection").scroll_into_view_if_needed()
    page.wait_for_timeout(250)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-game-custom-items.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-game-custom-items.png"))

    no_denied(page, "user flow end")
    no_errors(errs, "user flow")
    ctx.close()


def scenario_mobile(browser, base, shots):
    C.set_group("mobile")
    ctx, _ = make_context(browser, build_seed(), base, viewport={"width": 390, "height": 844})
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    C.check("mobile: spacebar visible", page.is_visible("#spacebar"))
    sw = page.evaluate("document.documentElement.scrollWidth")
    C.check("mobile: no horizontal overflow (scrollWidth <= 392)", sw <= 392, sw)
    b = page.evaluate("Clicker.state.totalManualClicks")
    page.click("#spacebar")
    page.wait_for_timeout(200)
    C.check("mobile: tapping the spacebar clicks", page.evaluate("Clicker.state.totalManualClicks") == b + 1)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-game-mobile.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-game-mobile.png"))
    no_denied(page, "mobile")
    no_errors(errs, "mobile")
    ctx.close()


def scenario_admin(browser, base, shots):
    C.set_group("admin")
    seed = build_seed()
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    C.check("admin console visible", page.is_visible("#adminApp"))
    C.check("6 top-level group tabs", page.locator("#groupTabs [data-group]").count() == 6)
    C.check("KPI cards present", page.locator("#kpiUsers").count() == 1 and page.inner_text("#kpiUsers") == "8", page.inner_text("#kpiUsers"))
    C.check("7-day chart present", page.locator("#chart7d").count() == 1)
    C.check("save interval field shows seed 12", page.input_value("#inpSaveInterval") == "12")

    # ── RTDB Save Interval with re-auth (wrong then right) ───────────────────
    page.fill("#inpSaveInterval", "20")
    page.click("#btnSaveInterval")
    page.wait_for_selector("#reauthPw")
    page.fill("#reauthPw", "WRONGPW")
    page.click("#reauthSubmit")
    page.wait_for_timeout(400)
    C.check("wrong re-auth password shows error and clears the field", page.is_visible("#reauthErr") and page.input_value("#reauthPw") == "")
    C.check("settings unchanged after failed re-auth", mock_get(page, "settings/saveIntervalSec") == 12)
    acc = mock_get(page, "accessLogs") or {}
    C.check("failed re-auth logged to accessLogs (admin.reauth_fail)", any((l or {}).get("type") == "admin.reauth_fail" for l in acc.values()))
    page.fill("#reauthPw", "adminpw123")
    page.click("#reauthSubmit")
    page.wait_for_timeout(500)
    C.check("correct re-auth saves settings/saveIntervalSec = 20", mock_get(page, "settings/saveIntervalSec") == 20, mock_get(page, "settings/saveIntervalSec"))
    logs = mock_get(page, "adminLogs") or {}
    C.check("interval change appended to adminLogs", any(l.get("action") == "settings.save_interval" for l in logs.values()))

    # ── kill switches ────────────────────────────────────────────────────────
    page.check("#chkFreezeClicking")
    page.click("#btnApplyKillSwitches")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(300)
    C.check("kill switch freezeClicking on", mock_get(page, "settings/freezeClicking") is True)
    page.uncheck("#chkFreezeClicking")
    page.click("#btnApplyKillSwitches")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(300)
    C.check("kill switch freezeClicking off again", mock_get(page, "settings/freezeClicking") is False)

    # ── Custom items (dedicated space) ───────────────────────────────────────
    C.set_group("admin-custom")
    page.click('#groupTabs [data-group="custom"]')
    page.wait_for_timeout(250)
    C.check("custom sub-tabs = creator + explorer", page.locator("#subTabs [data-sub]").count() == 2)
    page.fill("#ciName", "Golden Key")
    page.fill("#ciEmoji", "🗝️")
    page.fill("#ciDesc", "Opens the admin vault")
    page.fill("#ciManualFlat", "500")
    page.fill("#ciManualPct", "15")
    page.fill("#ciAutoFlat", "250")
    page.fill("#ciAutoPct", "30")
    page.fill("#ciCost", "2500")
    page.fill("#ciMaxOwned", "3")
    page.check('input[name="ciMode"][value="draft"]')
    page.wait_for_timeout(100)
    C.check("live custom item preview renders", "Golden Key" in page.inner_text("#ciPreview"))
    page.click("#btnCreateCustomItem")
    page.wait_for_timeout(500)
    items = mock_get(page, "customItems") or {}
    created = [c for c in items.values() if c.get("name") == "Golden Key"]
    C.check("draft custom item created (mode draft)", len(created) == 1 and created[0].get("mode") == "draft")
    did = created[0]["id"] if created else ""
    C.check("draft item NOT in customItemIndex (invisible to players)", did and did not in (mock_get(page, "customItemIndex") or {}))
    C.check("draft item list shows it", "Golden Key" in page.inner_text("#customItemsTable"))
    # switch draft → sale
    page.click('[data-ci-mode="sale"][data-ci-id="' + did + '"]')
    page.wait_for_timeout(400)
    C.check("draft → sale writes index (mode sale)", (mock_get(page, "customItemIndex/" + did) or {}).get("mode") == "sale")
    C.check("item mode updated to sale", (mock_get(page, "customItems/" + did) or {}).get("mode") == "sale")
    # create assigned item for uid-user (by email) + uid-other
    page.fill("#ciName", "Personal Trophy")
    page.fill("#ciEmoji", "🏅")
    page.fill("#ciManualFlat", "0")
    page.fill("#ciAutoFlat", "1000")
    page.fill("#ciAutoPct", "0")
    page.check('input[name="ciMode"][value="assign"]')
    page.fill("#ciAssignList", "user@clicker.test, uid-other")
    page.click("#btnCreateCustomItem")
    page.wait_for_timeout(600)
    items = mock_get(page, "customItems") or {}
    created2 = [c for c in items.values() if c.get("name") == "Personal Trophy"]
    C.check("assigned custom item created (mode assigned)", len(created2) == 1 and created2[0].get("mode") == "assigned")
    aid = created2[0]["id"] if created2 else ""
    C.check("assigned item granted to both users (userCustomItems)", bool((mock_get(page, "userCustomItems/uid-user/" + aid) or {}).get("count")) and bool((mock_get(page, "userCustomItems/uid-other/" + aid) or {}).get("count")))
    C.check("assigned item in index (assigned)", (mock_get(page, "customItemIndex/" + aid) or {}).get("mode") == "assigned")
    # edit + soft-delete
    page.click('[data-ci-edit="' + aid + '"]')
    page.wait_for_selector("#ceName")
    page.fill("#ceName", "Personal Trophy v2")
    page.click("#ceSave")
    page.wait_for_timeout(400)
    C.check("edit custom item saves new name", (mock_get(page, "customItems/" + aid) or {}).get("name") == "Personal Trophy v2")
    page.click('[data-ci-assign="' + did + '"]')
    page.wait_for_selector("#ciAssignSel")
    page.select_option("#ciAssignSel", ["uid-user"])
    page.click("#ciAssignGo")
    page.wait_for_timeout(400)
    C.check("assign modal grants item to uid-user", bool((mock_get(page, "userCustomItems/uid-user/" + did) or {}).get("count")))
    page.click('[data-ci-del="' + aid + '"]')
    page.wait_for_timeout(400)
    C.check("soft-delete custom item (deleted:true, record kept)", (mock_get(page, "customItems/" + aid) or {}).get("deleted") is True)
    C.check("soft-deleted index flagged deleted:true", (mock_get(page, "customItemIndex/" + aid) or {}).get("deleted") is True)
    page.wait_for_timeout(200)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-custom-items.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-custom-items.png"))

    # ── All Items Explorer ───────────────────────────────────────────────────
    page.click('#subTabs [data-sub="explorer"]')
    page.wait_for_timeout(300)
    C.check("explorer lists regular + custom items", page.locator("#explorerTable tbody tr").count() > 50)
    page.select_option("#explorerUser", "uid-user")
    page.wait_for_timeout(300)
    before_stone = (mock_get(page, "saves/uid-user/owned/stone") or 0)
    page.click('[data-x-add="stone"][data-x-kind="regular"]')
    page.wait_for_timeout(400)
    C.check("explorer +1 regular item updates saves/uid-user/owned/stone", mock_get(page, "saves/uid-user/owned/stone") == before_stone + 1)
    C.check("explorer writes userItems record", bool((mock_get(page, "userItems/uid-user/stone") or {}).get("itemId") == "stone"))
    page.click('[data-x-remove="stone"][data-x-kind="regular"]')
    page.wait_for_timeout(400)
    C.check("explorer remove regular item decrements count", mock_get(page, "saves/uid-user/owned/stone") == before_stone)
    # custom item add for user via explorer
    page.fill('[data-raw-field="score"]', "") if False else None
    page.evaluate("A_selected = null; 0") if False else None
    # add a custom (sale) item for uid-user via explorer row
    page.click('[data-x-add="c-sale"][data-x-kind="custom"]')
    page.wait_for_timeout(400)
    C.check("explorer add custom item writes userCustomItems for uid-user", bool((mock_get(page, "userCustomItems/uid-user/c-sale") or {}).get("count")))

    # ── Users: accounts, CSV, approvals, raw editor ──────────────────────────
    C.set_group("admin-users")
    page.click('#groupTabs [data-group="users"]')
    page.wait_for_timeout(300)
    C.check("accounts table lists all users (incl. formula user)", page.locator("#accountsTable tbody tr").count() == 8)
    page.fill("#accountsSearch", "jaeyun")
    ok_search = wait_until(lambda: page.locator("#accountsTable tbody tr").count() <= 2, 4)
    C.check("accounts search filters rows", ok_search, page.locator("#accountsTable tbody tr").count())
    page.fill("#accountsSearch", "")
    wait_until(lambda: page.locator("#accountsTable tbody tr").count() >= 8, 4)
    page.wait_for_timeout(150)
    # CSV export
    try:
        with page.expect_download(timeout=5000) as dl:
            page.click("#btnAccountsCsv")
        d = dl.value
        path = d.path()
        raw = open(path, "rb").read().decode("utf-8")
        C.check("accounts CSV has UTF-8 BOM", raw.startswith("\ufeff"))
        C.check("accounts CSV protects against formula injection (='HYPERLINK' prefixed with ')", "'=HYPERLINK" in raw)
        C.check("accounts CSV lists emails", "user@clicker.test" in raw)
    except Exception as e:
        C.check("accounts CSV download works", False, repr(e))
    # ── Admin changes a user's language from the accounts table (Before → After diff + adminLogs) ──
    C.check("accounts table has a Lang column with a per-user language selector", page.locator('#accountsTable [data-user-lang="uid-user"]').count() == 1 and page.input_value('#accountsTable [data-user-lang="uid-user"]') == "en")
    page.select_option('#accountsTable [data-user-lang="uid-user"]', "ko")
    page.wait_for_timeout(350)
    C.check("changing language opens a Before → After diff modal", page.is_visible("#adminModal") and "BEFORE" in page.inner_text("#adminModalBody") and "AFTER" in page.inner_text("#adminModalBody") and "users/uid-user/lang" in page.inner_text("#adminModalBody"))
    page.click("#langApplyBtn")
    page.wait_for_timeout(500)
    C.check("admin language change applied: users/uid-user/lang = ko", (mock_get(page, "users/uid-user") or {}).get("lang") == "ko")
    C.check("admin language change applied: saves/uid-user/settings/i18n = ko", ((mock_get(page, "saves/uid-user/settings/i18n") or "") == "ko"))
    C.check("admin language change logged to append-only adminLogs (user.lang.set)", any(l.get("action") == "user.lang.set" for l in (mock_get(page, "adminLogs") or {}).values()))
    ok_pill = wait_until(lambda: "ko" in page.inner_text('#accountsTable [data-user-lang-pill="uid-user"]'), 4)
    C.check("Lang pill reflects ko after change", ok_pill, page.inner_text('#accountsTable [data-user-lang-pill="uid-user"]') if page.locator('#accountsTable [data-user-lang-pill="uid-user"]').count() else "")
    # switch back to en via the table select (cancel path tested second)
    page.select_option('#accountsTable [data-user-lang="uid-user"]', "en")
    page.wait_for_timeout(300)
    page.click("#langCancelBtn")
    page.wait_for_timeout(250)
    C.check("cancelling the language modal writes nothing (stays ko)", (mock_get(page, "users/uid-user") or {}).get("lang") == "ko")
    # select uid-user row
    page.click('#accountsTable tr[data-uid="uid-user"]')
    page.wait_for_timeout(250)
    C.check("clicking account row selects user", "uid-user" in page.inner_text("#tabContent"))
    # approvals
    page.click('#subTabs [data-sub="approvals"]')
    page.wait_for_timeout(300)
    C.check("pending signup listed", "pend@clicker.test" in page.inner_text("#tabContent"))
    page.click('[data-approve="uid-pend"]')
    page.wait_for_timeout(450)
    C.check("approve button sets users/uid-pend status approved", (mock_get(page, "users/uid-pend") or {}).get("status") == "approved")
    C.check("approve logged in adminLogs", any(l.get("action") == "signup.approve" for l in (mock_get(page, "adminLogs") or {}).values()))
    # raw value editor
    page.click('#subTabs [data-sub="rawEditor"]')
    page.wait_for_timeout(350)
    C.check("raw editor opens for selected user", "uid-user" in page.inner_text("#tabContent") and page.locator('[data-raw-field="score"]').count() == 1)
    C.check("raw editor lists groups (core/speed/timer)", page.locator('[data-raw-field="manualCPSBase"]').count() == 1 and page.locator('[data-raw-field="playtimeSeconds"]').count() == 1)
    C.check("raw editor has JSON leaf inspector", page.locator("[data-json-leaf]").count() > 20)
    # language card in the Per-User Raw Value Editor (diff preview + save + adminLogs)
    C.check("raw editor shows the user's current language (ko · 한국어)", page.locator("#rawLangCurrent").count() == 1 and "ko" in page.inner_text("#rawLangCurrent"), page.inner_text("#rawLangCurrent") if page.locator("#rawLangCurrent").count() else "")
    page.select_option("#rawLangSelect", "en")
    page.click("#btnRawLangPreview")
    page.wait_for_timeout(250)
    rl_diff = page.inner_text("#rawLangDiff")
    C.check("raw editor language Preview diff shows BEFORE → AFTER for users/{uid}/lang and settings/i18n", "BEFORE" in rl_diff and "AFTER" in rl_diff and "users/uid-user/lang" in rl_diff and "settings/i18n" in rl_diff, rl_diff[:200])
    page.click("#btnRawLangSave")
    page.wait_for_timeout(600)
    C.check("raw editor language save writes users/uid-user/lang = en", (mock_get(page, "users/uid-user") or {}).get("lang") == "en")
    C.check("raw editor language save writes saves/uid-user/settings/i18n = en", mock_get(page, "saves/uid-user/settings/i18n") == "en")
    C.check("raw editor language save logs user.lang.set (≥2 entries)", sum(1 for l in (mock_get(page, "adminLogs") or {}).values() if l.get("action") == "user.lang.set") >= 2)
    # set language back to ko via the same control and verify the editor stays compatible with raw edits
    page.select_option("#rawLangSelect", "ko")
    page.click("#btnRawLangSave")
    page.wait_for_timeout(600)
    sc0 = (mock_get(page, "saves/uid-user") or {}).get("score")
    lf0 = (mock_get(page, "saves/uid-user") or {}).get("lifetimeScore")
    page.fill('[data-raw-field="score"]', "5000")
    page.select_option('[data-raw-op="score"]', "set")
    page.fill('[data-raw-field="lifetimeScore"]', "1000")
    page.select_option('[data-raw-op="lifetimeScore"]', "add")
    page.fill('[data-raw-field="personalAutoMult"]', "2")
    page.select_option('[data-raw-op="personalAutoMult"]', "mult")
    page.fill('[data-json-leaf="stardust"]', "777")
    page.click("#btnPreviewRaw")
    page.wait_for_timeout(200)
    diff_txt = page.inner_text("#rawDiffPreview")
    C.check("before → after diff preview shows BEFORE and AFTER", "BEFORE" in diff_txt and "AFTER" in diff_txt and "score" in diff_txt)
    C.check("diff preview shows computed values (5000 / lifetime+1000 / stardust 777)", "5000" in diff_txt and str(lf0 + 1000) in diff_txt and "777" in diff_txt, diff_txt[:200])
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-raw-editor.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-raw-editor.png"))
    page.click("#btnSaveRaw")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(600)
    sv = mock_get(page, "saves/uid-user") or {}
    C.check("raw save applied: score=5000", sv.get("score") == 5000, sv.get("score"))
    C.check("raw save applied: lifetimeScore = old + 1000", sv.get("lifetimeScore") == lf0 + 1000, sv.get("lifetimeScore"))
    C.check("raw save applied: personalAutoMult ×2", sv.get("personalAutoMult") == 2)
    C.check("raw save applied: JSON leaf stardust=777", sv.get("stardust") == 777)
    C.check("raw save wrote a saveSnapshots backup", bool(mock_get(page, "saveSnapshots/uid-user")))
    C.check("raw save logged as user.rawvalue.edit", any(l.get("action") == "user.rawvalue.edit" for l in (mock_get(page, "adminLogs") or {}).values()))
    # restrictions via raw editor
    page.check('[data-restrict="lockShop"]')
    page.click("#btnSaveRestrictions")
    page.wait_for_timeout(400)
    C.check("restrictions saved (lockShop true)", ((mock_get(page, "userModeration/uid-user") or {}).get("restrictions") or {}).get("lockShop") is True)
    page.uncheck('[data-restrict="lockShop"]')
    page.click("#btnSaveRestrictions")
    page.wait_for_timeout(300)
    # grants: theme, task force-complete, achievement, gift, split wipe, reset lock clear
    page.click('#btnGrantTheme')
    page.wait_for_timeout(400)
    C.check("grant theme writes themes/owned", (mock_get(page, "saves/uid-user/themes/owned") or {}).get("default") is True)
    page.click('[data-raw-task="reach-1m"][data-raw-task-op="claim"]')
    page.wait_for_timeout(400)
    C.check("force-complete task sets claimed=1", ((mock_get(page, "saves/uid-user/tasks/reach-1m") or {}).get("claimed")) == 1)
    page.click('[data-raw-ach="first-click"]')
    page.wait_for_timeout(400)
    C.check("grant achievement writes timestamp", (mock_get(page, "saves/uid-user/achievements/first-click") or 0) > 0)
    page.click("#btnInjectGift")
    page.wait_for_timeout(400)
    C.check("inject gift adds a gift to giftTree", len((mock_get(page, "saves/uid-user/giftTree/gifts") or {})) >= 2)
    page.click('[data-raw-split="1K"]')
    page.wait_for_timeout(300)
    C.check("split wipe writes 0", mock_get(page, "saves/uid-user/splits/1K") == 0)
    page.click("#btnClearResetLock")
    page.wait_for_timeout(300)
    C.check("clear reset code & lock", (mock_get(page, "saves/uid-user/resetCodeHash") or "") == "" and mock_get(page, "saves/uid-user/resetLockUntil") == 0)
    # clone state A → B (reauth)
    page.select_option("#cloneFromUid", "uid-user")
    page.select_option("#cloneToUid", "uid-formula")
    page.click("#btnCloneState")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(600)
    sv2 = mock_get(page, "saves/uid-formula") or {}
    C.check("clone A→B copies score to target", sv2.get("score") == 5000, sv2.get("score"))

    # ── Bulk actions + directives + memo ─────────────────────────────────────
    C.set_group("admin-live")
    page.click('#subTabs [data-sub="bulk"]')
    page.wait_for_timeout(300)
    page.select_option("#dirUID", "uid-user")
    page.select_option("#dirType", "toast")
    page.fill("#dirMsg", "Hello from the Head-Admin")
    page.click("#btnSendDirective")
    page.wait_for_timeout(400)
    d = mock_get(page, "userDirectives/uid-user") or {}
    C.check("directive written to userDirectives", d.get("directive") == "toast" and d.get("message") == "Hello from the Head-Admin" and d.get("consumed") is False)
    page.fill("#memoText", "private note about jaeyun")
    page.click("#btnSaveMemo")
    page.wait_for_timeout(350)
    C.check("private adminMemo saved", (mock_get(page, "adminMemo/uid-user") or {}).get("text") == "private note about jaeyun")
    page.select_option("#bulkAction", "grantStardust")
    page.fill("#bulkUids", "uid-user")
    page.uncheck("#bulkAll")
    page.fill("#bulkValue", "100")
    page.click("#btnBulkApply")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(600)
    C.check("bulk grantStardust applied to uid-user", (mock_get(page, "saves/uid-user") or {}).get("stardust") == 877, (mock_get(page, "saves/uid-user") or {}).get("stardust"))

    # ── Live watch / flags / fingerprint / leaderboard ───────────────────────
    page.click('#groupTabs [data-group="live"]')
    page.wait_for_timeout(300)
    C.check("live sessions table shows players", "uid-user" in page.inner_text("#liveTable") and "uid-other" in page.inner_text("#liveTable"))
    page.click('#subTabs [data-sub="flags"]')
    page.wait_for_timeout(300)
    C.check("flag queue detects uid-other (impossible CPS + robotic)", "uid-other" in page.inner_text("#flagQueue") and "impossible CPS" in page.inner_text("#flagQueue"))
    page.click('[data-flag-clean="uid-other"]')
    page.wait_for_timeout(500)
    C.check("Mark Clean clears flags & caps peaks", ((mock_get(page, "saves/uid-other") or {}).get("meta") or {}).get("flags") == "" and (mock_get(page, "saves/uid-other") or {}).get("peakManualCPS", 99) <= 20)
    page.fill("#acMaxCps", "50")
    page.click("#btnSaveAnticheat")
    page.wait_for_timeout(350)
    C.check("anti-cheat thresholds saved to economy/anticheat.maxCps", (mock_get(page, "economy/anticheat") or {}).get("maxCps") == 50)
    page.click('#subTabs [data-sub="fingerprint"]')
    page.wait_for_timeout(300)
    C.check("fingerprint linker groups by IP + platform", "203.0.113.7" in page.inner_text("#fingerprintTable"))
    page.click('#subTabs [data-sub="leaderboard"]')
    page.wait_for_timeout(300)
    page.click('[data-lb-hide="uid-other"]')
    page.wait_for_timeout(350)
    C.check("leaderboard hide sets hidden=true", (mock_get(page, "leaderboard/uid-other") or {}).get("hidden") is True)
    page.click('[data-lb-restore="uid-other"]')
    page.wait_for_timeout(350)
    C.check("leaderboard restore clears hidden", (mock_get(page, "leaderboard/uid-other") or {}).get("hidden") is False)
    page.click('[data-lb-pin="uid-other"]')
    page.wait_for_timeout(350)
    C.check("leaderboard pin toggles pinned=true", (mock_get(page, "leaderboard/uid-other") or {}).get("pinned") is True)
    page.click('[data-lb-pin="uid-other"]')
    page.wait_for_timeout(300)

    # ── Moderation, permissions, tasks, audit, access, backup, extras ────────
    C.set_group("admin-mod")
    page.click('#groupTabs [data-group="mod"]')
    page.wait_for_timeout(300)
    C.check("moderation sub-tab is default", page.locator("#modUID").count() == 1)
    page.select_option("#modUID", "uid-user")
    page.fill("#modBanReason", "spam test")
    page.click("#btnBanUID")
    page.wait_for_timeout(450)
    C.check("ban UID sets banned:true", (mock_get(page, "userModeration/uid-user") or {}).get("banned") is True)
    page.click("#btnUnbanUID")
    page.wait_for_timeout(450)
    C.check("unban clears banned", (mock_get(page, "userModeration/uid-user") or {}).get("banned") is False)
    page.fill("#ipInput", "198.51.100.8")
    page.fill("#ipMinutes", "30")
    page.fill("#ipReason", "bot")
    page.click("#btnBanIP")
    page.wait_for_timeout(400)
    C.check("IP ban stored under ipBans/198-51-100-8", (mock_get(page, "ipBans/198-51-100-8") or {}).get("banned") is True)
    page.click('[data-ip-lift="198-51-100-8"]')
    page.wait_for_timeout(350)
    C.check("IP ban lift is a soft delete (deleted:true)", (mock_get(page, "ipBans/198-51-100-8") or {}).get("deleted") is True)
    page.check("#chkShadowBan")
    page.click("#btnSaveModFlags")
    page.wait_for_timeout(400)
    C.check("shadow-ban saved", (mock_get(page, "userModeration/uid-user") or {}).get("shadowBan") is True)
    page.uncheck("#chkShadowBan")
    page.click("#btnSaveModFlags")
    page.wait_for_timeout(300)

    page.click('#subTabs [data-sub="permissions"]')
    page.wait_for_timeout(350)
    C.check("permission matrix = 12 keys × 3 roles", page.locator("#permTable tbody tr").count() == 12 and page.locator('#permTable [data-perm-role="admin"]').count() == 12)
    C.check("subadmin defaults all false", page.locator('#permTable [data-perm-role="subadmin"]:checked').count() == 0)
    page.check('#permTable [data-perm-role="subadmin"][data-perm-key="editEconomy"]')
    page.click("#btnSavePermissions")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(500)
    C.check("permission save writes permissions/subadmin/editEconomy = true", mock_get(page, "permissions/subadmin/editEconomy") is True)
    page.click("#btnPermSubOff")
    page.click("#btnSavePermissions")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(500)
    C.check("subadmin reset all OFF persisted", mock_get(page, "permissions/subadmin/editEconomy") is False)

    page.click('#subTabs [data-sub="tasks"]')
    page.wait_for_timeout(350)
    page.fill("#ctName", "Weekend Warrior")
    page.fill("#ctDesc", "Reach 1M this weekend")
    page.fill("#ctTarget", "1000000")
    page.select_option("#ctRewardType", "score")
    page.fill("#ctRewardVal", "50000")
    page.click("#btnCreateTask")
    page.wait_for_timeout(450)
    cts = mock_get(page, "customTasks") or {}
    C.check("admin task created in customTasks", any(t.get("name") == "Weekend Warrior" for t in cts.values()))

    page.click('#subTabs [data-sub="audit"]')
    page.wait_for_timeout(350)
    C.check("audit log rows render", page.locator("#auditTable .auditRow").count() >= 5)
    html_audit = page.evaluate("document.getElementById('tabContent').innerHTML")
    C.check("audit view has NO rollback button (feature 10-3 excluded)", ("data-rollback" not in html_audit) and ("rollback" not in html_audit.lower()) and ("10-3" not in html_audit) and ("되돌리기" not in html_audit))
    C.check("audit view offers diff viewer", page.locator("#auditTable [data-audit-diff]").count() >= 5)
    page.locator("#auditTable [data-audit-diff]").first.click()
    wait_until(lambda: "BEFORE" in page.inner_text("#auditTable") and "AFTER" in page.inner_text("#auditTable"), 4)
    C.check("diff viewer shows BEFORE / AFTER columns", "BEFORE" in page.inner_text("#auditTable") and "AFTER" in page.inner_text("#auditTable"))
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-audit.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-audit.png"))
    try:
        with page.expect_download(timeout=5000) as dl2:
            page.click("#btnAuditCsv")
        raw2 = open(dl2.value.path(), "rb").read().decode("utf-8")
        C.check("audit CSV export (BOM + rows)", raw2.startswith("\ufeff") and "settings.save_interval" in raw2)
    except Exception as e:
        C.check("audit CSV export works", False, repr(e))

    page.click('#subTabs [data-sub="access"]')
    page.wait_for_timeout(350)
    C.check("access log lists events (incl. reauth_fail)", "admin.reauth_fail" in page.inner_text("#accessTable"))
    try:
        with page.expect_download(timeout=5000) as dl3:
            page.click("#btnAccessCsv")
        raw3 = open(dl3.value.path(), "rb").read().decode("utf-8")
        C.check("access CSV export (BOM + rows)", raw3.startswith("\ufeff") and "admin.reauth_fail" in raw3)
    except Exception as e:
        C.check("access CSV export works", False, repr(e))

    page.click('#subTabs [data-sub="backup"]')
    page.wait_for_timeout(350)
    page.click("#btnExportBackup")
    page.wait_for_timeout(200)
    bk = page.input_value("#backupOut")
    C.check("sanitized backup JSON generated", "CLICKER_ADMIN_BACKUP" in bk and "eventStartUtc" in bk)
    C.check("backup does not include raw user emails", "user@clicker.test" not in bk)
    page.click("#btnSaveConfigSnapshot")
    page.wait_for_timeout(400)
    cfg = [m for m in (mock_get(page, "macros") or {}).values() if str(m.get("id", "")).startswith("cfg-")]
    C.check("config snapshot saved as macro cfg-*", len(cfg) == 1)
    # change interval then restore snapshot (threshold: snapshot had saveIntervalSec=20)
    mock_update(page, "settings/saveIntervalSec", 99)
    page.wait_for_timeout(600)
    wait_until(lambda: page.locator("#restoreConfigSelect option").count() >= 2, 5)
    page.click('#subTabs [data-sub="backup"]') if page.locator('#subTabs [data-sub="backup"]').count() == 0 else None
    page.wait_for_timeout(300)
    sel_val = page.locator("#restoreConfigSelect option").nth(1).get_attribute("value")
    page.select_option("#restoreConfigSelect", sel_val)
    page.click("#btnRestoreConfig")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(500)
    C.check("config soft-restore brings settings back from snapshot (20)", mock_get(page, "settings/saveIntervalSec") == 20, mock_get(page, "settings/saveIntervalSec"))

    page.click('#subTabs [data-sub="extras"]')
    page.wait_for_timeout(350)
    page.select_option("#impersonateUid", "uid-user")
    page.click("#btnImpersonate")
    page.wait_for_timeout(300)
    C.check("read-only impersonate preview shows user stats", "READ-ONLY preview" in page.inner_text("#tabContent"))
    page.fill("#sbAuto", "2500")
    page.click("#btnSandbox")
    page.wait_for_timeout(400)
    C.check("custom test sandbox computes without DB writes", "EFFECTIVE AUTO CPS" in page.inner_text("#tabContent").upper())
    page.click("#btnRuleHealth")
    page.wait_for_timeout(900)
    txt = page.inner_text("#tabContent")
    C.check("rule health check: SHA-256 MATCH", "✓ MATCH" in txt, txt[-400:])
    C.check("rule health check lists static checks", "roles/{uid}.write === false" in txt)

    no_denied(page, "admin flows")
    no_hard_delete(page, "admin flows")
    no_path_errors(page, "admin flows")
    no_errors(errs, "admin flows")
    ctx.close()


def scenario_bridge(browser, base, shots):
    """Two tabs in one context: admin changes reach the live game tab (storage bridge) AND the game tab's
    auto-save never clobbers an admin edit made while the game tab is open."""
    C.set_group("live-bridge")
    ctx, _ = make_context(browser, build_seed(), base, bridge=True)
    e1, e2 = [], []
    game = new_page(ctx, "uid-user", e1, base + "/index.html")
    game.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    game.wait_for_timeout(600)
    admin = new_page(ctx, "uid-admin", e2, base + "/admin/index.html")
    admin.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    admin.wait_for_timeout(600)

    C.check("game tab starts on 12 s interval", game.evaluate("Clicker.G.saveInterval") == 12, game.evaluate("Clicker.G.saveInterval"))
    admin.fill("#inpSaveInterval", "15")
    admin.click("#btnSaveInterval")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(500)
    ok = wait_until(lambda: game.evaluate("Clicker.G.saveInterval") == 15, 6)
    C.check("admin interval change reaches the live game tab (realtime listener → 15 s)", ok, game.evaluate("Clicker.G.saveInterval"))
    C.check("game sync hint reflects 15 s", "15" in game.inner_text("#syncHint"))

    # freeze clicking from admin → game click blocked
    admin.check("#chkFreezeClicking")
    admin.click("#btnApplyKillSwitches")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(500)
    ok = wait_until(lambda: game.evaluate("Clicker.G.freezeClicking") is True, 6)
    C.check("game tab receives freezeClicking flag", ok)
    clicks0 = game.evaluate("Clicker.state.totalManualClicks")
    game.click("#spacebar")
    game.wait_for_timeout(200)
    C.check("frozen game blocks clicking (no click counted)", game.evaluate("Clicker.state.totalManualClicks") == clicks0)
    admin.uncheck("#chkFreezeClicking")
    admin.click("#btnApplyKillSwitches")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(500)
    wait_until(lambda: game.evaluate("Clicker.G.freezeClicking") is False, 6)

    # admin raw edit score → game adopts via saves listener
    admin.click('#groupTabs [data-group="users"]')
    admin.wait_for_timeout(300)
    admin.click('#accountsTable tr[data-uid="uid-user"]')
    admin.wait_for_timeout(300)
    admin.click('#subTabs [data-sub="rawEditor"]')
    admin.wait_for_timeout(400)
    admin.fill('[data-raw-field="score"]', "55555")
    admin.select_option('[data-raw-op="score"]', "set")
    admin.click("#btnPreviewRaw")
    admin.click("#btnSaveRaw")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(700)
    C.check("admin raw edit persists score 55555", (mock_get(admin, "saves/uid-user") or {}).get("score") == 55555)
    ok2 = wait_until(lambda: game.evaluate("Clicker.state.lastSavedAt") >= 0 and abs(game.evaluate("Clicker.state.score") - 55555) < 5000 and game.evaluate("Clicker.state.score") >= 55555, 7)
    C.check("game tab adopts admin raw edit in realtime (score → 55555)", ok2, game.evaluate("Clicker.state.score"))

    # admin changes uid-user's language to Korean via the raw editor → live game tab switches immediately
    admin.wait_for_selector("#rawLangSelect", timeout=5000)
    admin.select_option("#rawLangSelect", "ko")
    admin.click("#btnRawLangPreview")
    admin.wait_for_timeout(250)
    C.check("bridge: admin language diff preview shows BEFORE → AFTER", "BEFORE" in admin.inner_text("#rawLangDiff") and "AFTER" in admin.inner_text("#rawLangDiff"))
    admin.click("#btnRawLangSave")
    admin.wait_for_timeout(600)
    C.check("bridge: admin language change stored users/uid-user/lang = ko", (mock_get(admin, "users/uid-user") or {}).get("lang") == "ko")
    ok_lang = wait_until(lambda: game.evaluate("Clicker.G.state.settings.i18n") == "ko" and "과제" in game.inner_text("#btnTasks"), 7)
    C.check("live game tab switches to Korean when Admin changes the user's language", ok_lang, game.evaluate("Clicker.G.state.settings.i18n"))
    C.check("live game tab: shop shows Korean 돌멩이 after admin change", "돌멩이" in game.inner_text("#shopList"))
    admin.select_option("#rawLangSelect", "en")
    admin.click("#btnRawLangSave")
    admin.wait_for_timeout(600)
    ok_lang2 = wait_until(lambda: game.evaluate("Clicker.G.state.settings.i18n") == "en" and "Tasks" in game.inner_text("#btnTasks"), 7)
    C.check("live game tab switches back to English when Admin sets en", ok_lang2)

    # admin sends directive toast → game shows toast & marks consumed
    admin.click('#subTabs [data-sub="bulk"]')
    admin.wait_for_timeout(350)
    admin.select_option("#dirUID", "uid-user")
    admin.select_option("#dirType", "modal")
    admin.fill("#dirMsg", "Announcement from HQ")
    admin.click("#btnSendDirective")
    admin.wait_for_timeout(400)
    ok3 = wait_until(lambda: game.evaluate("Clicker.G.modal === 'directive' && document.getElementById('modalBody').innerText.indexOf('Announcement from HQ') >= 0"), 6)
    C.check("directive arrives in game tab as modal", ok3)
    ok4 = wait_until(lambda: (mock_get(admin, "userDirectives/uid-user") or {}).get("consumed") is True, 5)
    C.check("game marks directive consumed:true", ok4)
    game.click("#modalClose") if game.is_visible("#modalClose") else None

    # admin publishes a new sale custom item → game special space shows it
    admin.click('#groupTabs [data-group="custom"]')
    admin.wait_for_timeout(350)
    admin.fill("#ciName", "Live Drop")
    admin.fill("#ciEmoji", "💎")
    admin.fill("#ciAutoPct", "5")
    admin.check('input[name="ciMode"][value="sale"]')
    admin.click("#btnCreateCustomItem")
    admin.wait_for_timeout(700)
    ok5 = wait_until(lambda: "Live Drop" in game.inner_text("#customList"), 8)
    C.check("new admin sale item appears live in the game's Special space", ok5)
    C.check("game special space shows the new item with For Sale badge", game.locator('#customList .badgeSale').count() >= 2)

    # ── two-tab persistence: Admin edit made while the game tab keeps auto-syncing ─────────────────
    C.set_group("two-tab")
    admin.click('#groupTabs [data-group="overview"]'); admin.wait_for_timeout(250)
    admin.fill("#inpSaveInterval", "10")
    admin.click("#btnSaveInterval")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(500)
    ok = wait_until(lambda: game.evaluate("Clicker.G.saveInterval") == 10, 6)
    C.check("game tab switched to the 10 s auto-save interval", ok, game.evaluate("Clicker.G.saveInterval"))
    admin.click('#groupTabs [data-group="users"]'); admin.wait_for_timeout(250)
    admin.click('#subTabs [data-sub="accounts"]'); admin.wait_for_timeout(250)
    admin.click('#accountsTable tr[data-uid="uid-user"]'); admin.wait_for_timeout(250)
    admin.click('#subTabs [data-sub="rawEditor"]'); admin.wait_for_timeout(350)
    # wait for a fresh auto-sync of the game tab so we know its cadence is alive
    t_sync0 = (mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0
    ok_sync = wait_until(lambda: ((mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0) > t_sync0, 14, 0.4)
    C.check("game tab auto-syncs to RTDB on its own (lastSavedAt advances)", ok_sync)
    C.check("game status line reads 'Saved … · auto' after the automatic sync", "Saved" in game.inner_text("#syncStatus") and "auto" in game.inner_text("#syncStatus"), game.inner_text("#syncStatus"))
    score_before_add = (mock_get(admin, "saves/uid-user") or {}).get("score") or 0
    admin.fill('[data-raw-field="score"]', "1000")
    admin.select_option('[data-raw-op="score"]', "add")
    admin.wait_for_timeout(200)
    # keep the form open while the game tab's next auto-sync tick lands
    t_sync1 = (mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0
    wait_until(lambda: ((mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0) > t_sync1, 14, 0.4)
    admin.wait_for_timeout(300)
    C.check("op select + value + diff preview survive the game tab's auto-sync tick while editing", admin.input_value('[data-raw-op="score"]') == "add" and admin.input_value('[data-raw-field="score"]') == "1000" and "BEFORE" in admin.inner_text("#rawDiffPreview"))
    sv_now = (mock_get(admin, "saves/uid-user") or {}).get("score") or 0
    admin.click("#btnSaveRaw"); reauth_fill(admin, "adminpw123"); admin.wait_for_timeout(700)
    saved_score = (mock_get(admin, "saves/uid-user") or {}).get("score") or 0
    C.check("raw op 'add' saved while game tab was live: score ≈ live value + 1000", saved_score >= sv_now + 1000 - 1 and saved_score <= sv_now + 1000 + 800, (sv_now, saved_score))
    # next auto-sync of the game tab must NOT clobber the admin edit
    t_sync2 = (mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0
    ok_s2 = wait_until(lambda: ((mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0) > t_sync2, 14, 0.4)
    after_sync = (mock_get(admin, "saves/uid-user") or {}).get("score") or 0
    C.check("admin score edit sticks after the game tab's next auto-sync (not clobbered)", ok_s2 and after_sync >= saved_score - 1, (saved_score, after_sync))
    C.check("game tab adopted the admin edit (state.score ≥ admin value)", game.evaluate("Clicker.state.score") >= saved_score - 5, game.evaluate("Clicker.state.score"))
    # per-user item add from the Explorer → live adoption → sticks after auto-sync
    admin.click('#groupTabs [data-group="custom"]'); admin.wait_for_timeout(250)
    admin.click('#subTabs [data-sub="explorer"]'); admin.wait_for_timeout(300)
    admin.select_option("#explorerUser", "uid-user"); admin.wait_for_timeout(300)
    stone_before = game.evaluate("Clicker.state.owned.stone")
    admin.click('[data-x-add="stone"][data-x-kind="regular"]'); admin.wait_for_timeout(600)
    C.check("grabbing the +1 button in the Explorer works on first click (no focusout/pointerdown race)", (mock_get(admin, "saves/uid-user/owned/stone") or 0) == stone_before + 1, mock_get(admin, "saves/uid-user/owned/stone"))
    ok_adopt = wait_until(lambda: game.evaluate("Clicker.state.owned.stone") == stone_before + 1, 6)
    C.check("game tab adopts the Explorer item add live", ok_adopt, game.evaluate("Clicker.state.owned.stone"))
    t_sync3 = (mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0
    wait_until(lambda: ((mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0) > t_sync3, 14, 0.4)
    C.check("Explorer item add sticks after the game tab's auto-sync", (mock_get(admin, "saves/uid-user/owned/stone") or 0) == stone_before + 1, mock_get(admin, "saves/uid-user/owned/stone"))
    # admin Offline Earnings config reaches the live game tab's economy cache
    admin.click('#groupTabs [data-group="economy"]'); admin.wait_for_timeout(250)
    admin.click('#subTabs [data-sub="offline"]'); admin.wait_for_timeout(250)
    admin.fill("#inpOfflineMult", "2"); admin.fill("#inpOfflineHours", "2")
    admin.click("#btnSaveOffline"); reauth_fill(admin, "adminpw123"); admin.wait_for_timeout(600)
    ok_off = wait_until(lambda: game.evaluate("Clicker.G.econ && Clicker.G.econ.offlineMult === 2 && Clicker.G.econ.offlineMaxSec === 7200"), 6)
    C.check("admin offline earnings config reaches the live game tab economy", ok_off, (game.evaluate("Clicker.G.econ.offlineMult"), game.evaluate("Clicker.G.econ.offlineMaxSec")))
    # Force-Save directive → game tab performs an immediate save
    admin.click('#groupTabs [data-group="users"]'); admin.wait_for_timeout(250)
    admin.click('#subTabs [data-sub="bulk"]'); admin.wait_for_timeout(250)
    admin.select_option("#dirUID", "uid-user")
    t_fs = (mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0
    admin.click("#btnForceSaveMsg"); admin.wait_for_timeout(300)
    ok_fs = wait_until(lambda: ((mock_get(admin, "saves/uid-user") or {}).get("lastSavedAt") or 0) > t_fs, 5)
    C.check("Force-Save button makes the live game tab save immediately", ok_fs)
    C.check("forcesave directive marked consumed", (mock_get(admin, "userDirectives/uid-user") or {}).get("consumed") is True)
    C.check("bridge raised 0 PERMISSION_DENIED (admin tab)", len(no_denied(admin, "admin bridge tab")) == 0)
    no_errors(e1, "game bridge tab")
    no_errors(e2, "admin bridge tab")
    ctx.close()


def scenario_autosave(browser, base):
    """Autosave without ever pressing 'Sync now': (1) localStorage autosave every 3 s survives a reload,
    (2) periodic RTDB sync fires automatically on settings/saveIntervalSec and writes the latest activity,
    (3) the status line reads 'Saved HH:MM:SS · auto'."""
    C.set_group("autosave")
    seed = build_seed()
    seed["settings"]["saveIntervalSec"] = 10
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    if page.is_visible("#modalOverlay"):
        page.click("#modalOverlay [data-close]")
    ls0 = page.evaluate("JSON.parse(localStorage.getItem('clicker_save_v1_uid-user')||'null')")
    t0 = mock_get(page, "saves/uid-user").get("lastSavedAt") or 0
    clicks0 = page.evaluate("Clicker.state.totalManualClicks")
    # click 4 times — NO Sync now button anywhere in this scenario
    for _ in range(4):
        page.click("#spacebar")
    C.check("clicks registered before autosave (baseline)", page.evaluate("Clicker.state.totalManualClicks") == clicks0 + 4)
    # localStorage autosave loop runs every 3 s in tick()
    page.wait_for_timeout(3600)
    ls1 = page.evaluate("JSON.parse(localStorage.getItem('clicker_save_v1_uid-user')||'null')") or {}
    C.check("localStorage autosave fires automatically (envelope 'at' advanced)", (ls1.get("at") or 0) > ((ls0 or {}).get("at") or 0), ((ls0 or {}).get("at"), ls1.get("at")))
    C.check("localStorage autosave holds the latest clicks without any sync", (ls1.get("state") or {}).get("totalManualClicks") == clicks0 + 4, (ls1.get("state") or {}).get("totalManualClicks"))
    # still before the 10 s server sync → reload: local copy (newer than the last server sync) must survive
    page.reload()
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(700)
    C.check("localStorage autosave survives page reload (clicks restored)", page.evaluate("Clicker.state.totalManualClicks") == clicks0 + 4, page.evaluate("Clicker.state.totalManualClicks"))
    t_reload = mock_get(page, "saves/uid-user").get("lastSavedAt") or 0
    # periodic RTDB sync fires automatically (10 s interval, scheduled at session start)
    ok = wait_until(lambda: (mock_get(page, "saves/uid-user").get("lastSavedAt") or 0) > t_reload, 15, 0.4)
    sv = mock_get(page, "saves/uid-user") or {}
    C.check("periodic RTDB sync fires automatically on settings/saveIntervalSec=10 (lastSavedAt advanced)", ok, (t_reload, sv.get("lastSavedAt")))
    C.check("auto-synced save carries the latest activity (totalManualClicks + lastActiveAt)", sv.get("totalManualClicks") == clicks0 + 4 and (sv.get("lastActiveAt") or 0) > t_reload, sv.get("totalManualClicks"))
    C.check("auto-synced save carries latest score and CPS bases", (sv.get("score") or 0) > 1234 and sv.get("autoCPSBase", 0) > 0)
    st = page.inner_text("#syncStatus")
    C.check("status line shows 'Saved HH:MM:SS · auto' without clicking Sync now", "Saved" in st and "auto" in st, st)
    C.check("sync hint shows the 10 s interval", "10" in page.inner_text("#syncHint"), page.inner_text("#syncHint"))
    no_denied(page, "autosave")
    no_errors(errs, "autosave")
    ctx.close()


def _read_offline_modal(page):
    if not page.is_visible("#modalOverlay"):
        return None
    if page.locator("#offlineAmt").count() == 0:
        return None
    return {"amt": page.inner_text("#offlineAmt"), "cfg": page.inner_text("#offlineCfg")}


def scenario_game_rules(browser, base):
    """Game-side behaviour: offline earnings (default / admin ×2.5 & 30 min / disabled), permanent global multipliers,
    buy buttons enabling as score grows, seasonal event UTC window."""
    C.set_group("game-rules")
    now = int(time.time() * 1000)
    # (1) default offline config (economy has no offline fields) → 50% rate, 8 h cap
    seed = build_seed()
    seed["saves"]["uid-user"]["lastSavedAt"] = now - 20 * 3600 * 1000
    seed["saves"]["uid-user"]["updatedAt"] = now - 20 * 3600 * 1000
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    autoCPS = page.evaluate("Clicker.derived.autoCPS")
    md = _read_offline_modal(page)
    C.check("offline earnings default: welcome modal appears after long absence", md is not None)
    C.check("offline earnings default: modal shows 50% rate and 8 h cap", md and "50%" in md["cfg"] and "8 h" in md["cfg"], md)
    C.check("offline earnings default gain = autoCPS × 8 h × 50%", md and abs((page.evaluate("Clicker.state.score") - 1234) - autoCPS * 28800 * 0.5) < autoCPS * 3600 * 0.05, page.evaluate("Clicker.state.score"))
    page.click("#modalOverlay [data-close]")
    # (2) admin config ×2.5 with 30 min cap
    ctx.close()
    seed = build_seed()
    seed["economy"]["offlineMult"] = 2.5
    seed["economy"]["offlineMaxSec"] = 1800
    seed["saves"]["uid-user"]["lastSavedAt"] = now - 20 * 3600 * 1000
    seed["saves"]["uid-user"]["updatedAt"] = now - 20 * 3600 * 1000
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    autoCPS = page.evaluate("Clicker.derived.autoCPS")
    md = _read_offline_modal(page)
    C.check("offline earnings ×2.5 / 30 min: modal shows live rate 125% and cap 30 min", md and "×2.5" in md["cfg"] and "125%" in md["cfg"] and "30 min" in md["cfg"], md)
    C.check("offline earnings ×2.5 / 30 min: gain = autoCPS × 1800 s × 50% × 2.5 (capped)", md and abs((page.evaluate("Clicker.state.score") - 1234) - autoCPS * 1800 * 0.5 * 2.5) < autoCPS * 200, page.evaluate("Clicker.state.score"))
    # (3) buy button enables automatically as score grows (no re-render / no purchase needed)
    page.click("#modalOverlay [data-close]")
    page.evaluate("Clicker.state.score = 0; Clicker.refresh(); 0")
    page.wait_for_timeout(300)
    dis0 = page.evaluate("(() => { const b = document.querySelector('#shopList [data-item=\"stone\"] .buyBtn'); return b ? b.disabled : null; })()")
    page.evaluate("Clicker.state.score = 500; 0")  # score grows without any re-render (like auto income)
    page.wait_for_timeout(450)
    dis1 = page.evaluate("(() => { const b = document.querySelector('#shopList [data-item=\"stone\"] .buyBtn'); return b ? b.disabled : null; })()")
    C.check("buy button disabled at score 0, then auto-enables when score grows (no render needed)", dis0 is True and dis1 is False, (dis0, dis1))
    page.click('#shopList [data-buy="stone"]')
    page.wait_for_timeout(250)
    C.check("clicking the auto-enabled buy button purchases the item", page.evaluate("Clicker.state.owned.stone") == 6, page.evaluate("Clicker.state.owned.stone"))
    # (4) seasonal event UTC window (economy/events.eventStartUtc..eventEndUtc) is enforced
    page.evaluate("window.__mockUpdate('economy/events', {candyComet: true, goldenHour: false, bossRush: false, giftDrop: false, eventStartUtc: '2099-01-01T00:00:00Z', eventEndUtc: '2099-01-02T00:00:00Z'}); 0")
    page.wait_for_timeout(1200)
    C.check("event flag candyComet outside its UTC window spawns no candy", page.locator("#eventLayer .floater.candy").count() == 0)
    past = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 3600))
    fut = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 3600))
    page.evaluate("([s, e]) => window.__mockUpdate('economy/events', {candyComet: true, goldenHour: false, bossRush: false, giftDrop: false, eventStartUtc: s, eventEndUtc: e})", [past, fut])
    okc = wait_until(lambda: page.locator("#eventLayer .floater.candy").count() >= 1, 4)
    C.check("event flag candyComet inside its UTC window spawns the candy", okc)
    no_denied(page, "game rules 1")
    no_errors(errs, "game rules 1")
    ctx.close()
    # (5) offlineMult 0 disables offline earnings (no modal, no gain)
    seed = build_seed()
    seed["economy"]["offlineMult"] = 0
    seed["economy"]["offlineMaxSec"] = 28800
    seed["saves"]["uid-user"]["lastSavedAt"] = now - 20 * 3600 * 1000
    seed["saves"]["uid-user"]["updatedAt"] = now - 20 * 3600 * 1000
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(700)
    C.check("offlineMult 0 disables offline earnings (no welcome modal)", not page.is_visible("#modalOverlay") and page.evaluate("Clicker.state.pendingOfflineScore") == 0)
    C.check("offlineMult 0: no offline gain added to score", page.evaluate("Clicker.state.score") < 1300, page.evaluate("Clicker.state.score"))
    no_errors(errs, "game rules 2")
    ctx.close()
    # (6) global multipliers with NO expiry (multiplierExpiresAt 0) are active (label: empty = permanent until changed)
    seed = build_seed()
    seed["economy"]["globalAutoMult"] = 3
    seed["economy"]["globalManualMult"] = 2
    seed["economy"]["multiplierExpiresAt"] = 0
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    C.check("permanent global multipliers (no expiry) are applied: gAuto=3, gMan=2", page.evaluate("Clicker.derived.gAuto") == 3 and page.evaluate("Clicker.derived.gMan") == 2, page.evaluate("Clicker.derived.gAuto"))
    ctx.close()
    seed = build_seed()
    seed["economy"]["globalAutoMult"] = 3
    seed["economy"]["multiplierExpiresAt"] = NOW - 1000  # expired
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    C.check("expired global multipliers fall back to ×1", page.evaluate("Clicker.derived.gAuto") == 1)
    ctx.close()


ADMIN_JS_SRC = open(os.path.join(REPO, "admin", "admin.js"), encoding="utf-8").read()


def _admin_ids_wired():
    import re
    ids = set(re.findall(r"\$\('([A-Za-z0-9_]+)'\)", ADMIN_JS_SRC)) | set(re.findall(r"getElementById\('([A-Za-z0-9_]+)'\)", ADMIN_JS_SRC)) | set(re.findall(r"case '([A-Za-z0-9_]+)'", ADMIN_JS_SRC)) | set(re.findall(r"id === '([A-Za-z0-9_]+)'", ADMIN_JS_SRC))
    dattrs = set(re.findall(r"data-[a-z-]+", ADMIN_JS_SRC))
    return ids, dattrs


def scenario_admin_extra(browser, base, shots):
    """Second admin pass: every sub-tab's controls are wired (0 dead controls), language modal + mouse click,
    offline earnings card, multipliers/fever/macros, shop balance, events, automation (macro CRUD, due job runs),
    custom draft switch, explorer for a save-less user, raw editor items/grants/init-save, moderation target switch,
    bulk actions, flag actions, auto-quarantine."""
    C.set_group("admin-extra")
    seed = build_seed()
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    page.wait_for_timeout(600)
    ids_wired, datts_wired = _admin_ids_wired()
    # select a user so per-user controls render, then scan every sub-tab for buttons/fields with no JS wiring
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(200)
    page.click('#accountsTable tr[data-uid="uid-user"]'); page.wait_for_timeout(200)
    dead = []
    sub_count = 0
    groups = page.eval_on_selector_all("#groupTabs [data-group]", "els => els.map(e => e.getAttribute('data-group'))")
    for g in groups:
        page.click('#groupTabs [data-group="%s"]' % g); page.wait_for_timeout(120)
        subs = page.eval_on_selector_all("#subTabs [data-sub]", "els => els.map(e => e.getAttribute('data-sub'))")
        for s in subs:
            sub_count += 1
            page.click('#subTabs [data-sub="%s"]' % s); page.wait_for_timeout(150)
            ctrl = page.evaluate("""() => Array.from(document.querySelectorAll('#tabContent button, #tabContent input, #tabContent select, #tabContent textarea')).map(e => ({id: e.id||'', tag: e.tagName, type: e.type||'', text: (e.textContent||'').trim().slice(0,30), attrs: Array.from(e.attributes).map(a=>a.name).filter(n=>n.startsWith('data-')), name: e.getAttribute('name')||''}))""")
            for c in ctrl:
                if c["tag"] == "BUTTON" or True:
                    ok = bool(c["id"] and c["id"] in ids_wired) or any(a in datts_wired for a in c["attrs"]) or (c["name"] == "ciMode")
                    if not ok:
                        dead.append(s + ":" + c["tag"] + "#" + c["id"] + "(" + c["text"] + ")")
    C.check("admin sub-tabs scanned for wiring (>= 23 sub-tabs)", sub_count >= 23, sub_count)
    C.check("0 dead / unwired controls across every /admin/ sub-tab", len(dead) == 0, dead[:8])

    # ── language select: real mouse click must not destroy the dropdown; modal survives background ticks ──
    C.set_group("admin-lang")
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(250)
    sel = page.locator('#accountsTable [data-user-lang="uid-user"]')
    handle = sel.element_handle()
    box = sel.bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(250)
    C.check("mouse click on the language <select> keeps it mounted (row-click re-render no longer destroys it)", handle.evaluate("el => el.isConnected"))
    page.select_option('#accountsTable [data-user-lang="uid-user"]', "ko")
    page.wait_for_timeout(150)
    C.check("choosing a language opens the Before → After modal", page.is_visible("#adminModal") and "BEFORE" in page.inner_text("#adminModalBody"))
    # background DB ticks while the modal is open (simulated periodic sync from other players)
    for _ in range(5):
        page.evaluate("window.__mockUpdate('saves/uid-other/lastActiveAt', Date.now()); window.__mockUpdate('saves/uid-other/score', 4000 + Math.floor(Math.random()*100)); 0")
        page.wait_for_timeout(400)
    C.check("language modal stays open through 2 s of background DB ticks", page.is_visible("#adminModal") and "langApplyBtn" in page.evaluate("document.getElementById('adminModalBody').innerHTML"))
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-language-modal.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-language-modal.png"))
    page.click("#langCancelBtn")
    page.wait_for_timeout(300)
    C.check("cancel closes the modal, writes nothing, and resets the table select", not page.is_visible("#adminModal") and page.input_value('#accountsTable [data-user-lang="uid-user"]') == "en" and (mock_get(page, "users/uid-user") or {}).get("lang") in (None, "en"))
    page.select_option('#accountsTable [data-user-lang="uid-user"]', "ko")
    page.wait_for_timeout(150)
    page.click("#langApplyBtn")
    page.wait_for_timeout(500)
    C.check("language modal Apply still saves after the background ticks (users/uid-user/lang = ko)", (mock_get(page, "users/uid-user") or {}).get("lang") == "ko")
    page.select_option('#accountsTable [data-user-lang="uid-user"]', "en")
    page.wait_for_timeout(150)
    page.click("#langApplyBtn")
    page.wait_for_timeout(400)
    C.check("language set back to en", (mock_get(page, "users/uid-user") or {}).get("lang") == "en")

    # ── Economy: Offline Earnings card ────────────────────────────────────────
    C.set_group("admin-offline")
    page.click('#groupTabs [data-group="economy"]'); page.wait_for_timeout(200)
    C.check("economy group has the Offline Earnings sub-tab", page.locator('#subTabs [data-sub="offline"]').count() == 1)
    page.click('#subTabs [data-sub="offline"]'); page.wait_for_timeout(250)
    C.check("offline card defaults: multiplier ×1 and 8 h", page.input_value("#inpOfflineMult") == "1" and page.input_value("#inpOfflineHours") == "8")
    C.check("offline card states defaults when economy has no offline fields", "defaults" in page.inner_text("#offlineCurrent"), page.inner_text("#offlineCurrent"))
    pv0 = page.inner_text("#offlinePreview")
    C.check("offline live preview: 100/s · 1 h away → +180K at ×1 (50%)", "180" in pv0 and "×1" in pv0 and "50%" in pv0, pv0)
    page.fill("#inpOfflineMult", "2")
    page.fill("#inpOfflineHours", "1")
    page.wait_for_timeout(200)
    pv1 = page.inner_text("#offlinePreview")
    C.check("offline live preview updates as inputs change (+360K at ×2 100%)", "360" in pv1 and "×2" in pv1 and "100%" in pv1, pv1)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-offline-earnings.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-offline-earnings.png"))
    page.fill("#inpOfflineMult", "150")
    page.click("#btnSaveOffline")
    page.wait_for_timeout(400)
    C.check("offline save rejects multiplier > 100 (no write, no reauth modal)", not page.is_visible("#adminModal") and mock_get(page, "economy/offlineMult") is None)
    page.fill("#inpOfflineMult", "2.5")
    page.fill("#inpOfflineHours", "0.5")
    page.click("#btnSaveOffline")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(600)
    C.check("offline save writes economy/offlineMult = 2.5", mock_get(page, "economy/offlineMult") == 2.5, mock_get(page, "economy/offlineMult"))
    C.check("offline save writes economy/offlineMaxSec = 1800", mock_get(page, "economy/offlineMaxSec") == 1800, mock_get(page, "economy/offlineMaxSec"))
    C.check("offline save logged to adminLogs (economy.offline)", any(l.get("action") == "economy.offline" for l in (mock_get(page, "adminLogs") or {}).values()))
    C.check("offline status pill shows ON · 125% rate", "125%" in page.inner_text("#offlineStatusPill"), page.inner_text("#offlineStatusPill"))
    page.click("#btnResetOffline")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(600)
    C.check("offline reset-to-defaults writes ×1 and 8 h", mock_get(page, "economy/offlineMult") == 1 and mock_get(page, "economy/offlineMaxSec") == 28800, (mock_get(page, "economy/offlineMult"), mock_get(page, "economy/offlineMaxSec")))
    # typed-but-unsaved value must survive a background DB tick while the field is focused / after blur
    page.fill("#inpOfflineMult", "3.5")
    page.evaluate("window.__mockUpdate('saves/uid-other/score', 4321); 0")
    page.wait_for_timeout(400)
    C.check("typed offline multiplier survives a background DB tick", page.input_value("#inpOfflineMult") == "3.5")
    page.locator("#inpOfflineMult").blur()
    page.evaluate("window.__mockUpdate('saves/uid-other/score', 4322); 0")
    page.wait_for_timeout(400)
    C.check("typed offline multiplier survives a re-render after blur (dirty-field restore)", page.input_value("#inpOfflineMult") == "3.5")
    page.fill("#inpOfflineMult", "1")
    page.fill("#inpOfflineHours", "8")

    # ── Economy: multipliers / fever / preset macros ─────────────────────────
    C.set_group("admin-economy")
    page.click('#subTabs [data-sub="multipliers"]'); page.wait_for_timeout(250)
    page.fill("#ecMan", "2"); page.fill("#ecAuto", "3"); page.fill("#ecStar", "1.5"); page.fill("#ecEvent", "2")
    page.click("#btnSaveMultipliers"); page.wait_for_timeout(500)
    ec = mock_get(page, "economy") or {}
    C.check("multipliers save: manual 2 / auto 3 / stardust 1.5 / event 2 with no expiry", ec.get("globalManualMult") == 2 and ec.get("globalAutoMult") == 3 and ec.get("globalStardustMult") == 1.5 and ec.get("globalEventMult") == 2 and ec.get("multiplierExpiresAt") == 0)
    C.check("multipliers card explains no-expiry = permanent", "No expiry set" in page.inner_text("#tabContent"))
    page.fill("#feverMultIn", "3"); page.fill("#feverMin", "5")
    page.click("#btnGlobalFever"); page.wait_for_timeout(500)
    C.check("Global Fever Time sets feverMult 3 and feverUntil in the future", (mock_get(page, "economy/feverMult") == 3) and (mock_get(page, "economy/feverUntil") or 0) > NOW)
    page.click('[data-macro="tournament"]'); page.wait_for_timeout(500)
    C.check("preset macro Tournament freezes leaderboards + notice", mock_get(page, "settings/freezeLeaderboards") is True and mock_get(page, "settings/noticeBannerEnabled") is True)
    page.click('[data-macro="weekend2x"]'); page.wait_for_timeout(500)
    C.check("preset macro Weekend ×2 sets ×2 multipliers with 48 h expiry", mock_get(page, "economy/globalAutoMult") == 2 and (mock_get(page, "economy/multiplierExpiresAt") or 0) > NOW + 47 * 3600000)
    page.click('[data-macro="normal"]'); page.wait_for_timeout(500)
    C.check("preset macro Normal resets multipliers, offline config and switches", mock_get(page, "economy/globalAutoMult") == 1 and mock_get(page, "settings/freezeLeaderboards") is False and mock_get(page, "economy/offlineMult") == 1)
    page.click("#btnResetMultipliers"); page.wait_for_timeout(400)
    C.check("Reset to ×1 writes all multipliers 1", mock_get(page, "economy/globalManualMult") == 1 and mock_get(page, "economy/globalEventMult") == 1)

    # ── Shop balance editor + tier locks ──────────────────────────────────────
    page.click('#subTabs [data-sub="shopBalance"]'); page.wait_for_timeout(300)
    page.fill('[data-bal-cost="stone"]', "7")
    page.fill('[data-bal-cps="stone"]', "0.5")
    page.check('[data-bal-hidden="knife"]')
    page.click("#btnSaveBalance"); page.wait_for_timeout(500)
    ov = mock_get(page, "economy/catalogOverrides") or {}
    C.check("shop balance save writes stone cost 7 / cps 0.5 and knife hidden", (ov.get("stone") or {}).get("cost") == 7 and (ov.get("stone") or {}).get("cps") == 0.5 and (ov.get("knife") or {}).get("hidden") is True, list(ov.keys()))
    page.check('[data-tier-lock="stone"]')
    page.click("#btnSaveTierLocks"); page.wait_for_timeout(450)
    C.check("tier locks save writes economy/tierLocks/stone = true", mock_get(page, "economy/tierLocks/stone") is True)
    page.click("#btnClearBalance"); page.wait_for_timeout(450)
    C.check("clear balance overrides empties catalogOverrides", (mock_get(page, "economy/catalogOverrides") or {}) == {})
    C.check("tier lock checkbox still checked after overrides cleared", page.is_checked('[data-tier-lock="stone"]'))
    page.uncheck('[data-tier-lock="stone"]')
    page.click("#btnSaveTierLocks"); page.wait_for_timeout(400)

    # ── Events / gift drop / theme bonus ──────────────────────────────────────
    page.click('#subTabs [data-sub="events"]'); page.wait_for_timeout(300)
    page.check('[data-ev="candyComet"]'); page.check('[data-ev="bossRush"]')
    page.fill("#evStart", "2026-12-01T00:00:00Z"); page.fill("#evEnd", "2027-01-10T00:00:00Z")
    page.click("#btnSaveEvents"); page.wait_for_timeout(450)
    ev = mock_get(page, "economy/events") or {}
    C.check("event flags save: candyComet + bossRush + UTC window", ev.get("candyComet") is True and ev.get("bossRush") is True and ev.get("eventStartUtc") == "2026-12-01T00:00:00Z" and ev.get("eventEndUtc") == "2027-01-10T00:00:00Z", ev)
    page.fill("#gdValue", "10"); page.fill("#gdEmoji", "🎁")
    page.click("#btnGiftDrop"); page.wait_for_timeout(450)
    C.check("gift drop writes economy/giftDrop with value 10", (mock_get(page, "economy/giftDrop") or {}).get("value") == 10 and bool((mock_get(page, "economy/giftDrop") or {}).get("id")))
    page.fill('[data-theme-bonus="midnight"]', "0.3")
    page.click("#btnSaveThemeBonus"); page.wait_for_timeout(450)
    C.check("theme bonus editor saves economy/themeBonus/midnight = 0.3", mock_get(page, "economy/themeBonus/midnight") == 0.3, mock_get(page, "economy/themeBonus/midnight"))

    # ── Automation: macros CRUD + scheduled job actually runs ────────────────
    C.set_group("admin-automation")
    page.click('#subTabs [data-sub="automation"]'); page.wait_for_timeout(300)
    page.fill("#macroName", "Exam ×1.5"); page.fill("#macroDesc", "Exam week")
    page.fill("#macroData", '{"economy":{"globalAutoMult":1.5,"globalManualMult":1.5}}')
    page.click("#btnSaveMacro"); page.wait_for_timeout(450)
    macros = mock_get(page, "macros") or {}
    mk = [k for k, m in macros.items() if m.get("name") == "Exam ×1.5"]
    C.check("save macro writes macros/<id> with payload", len(mk) == 1 and "globalAutoMult" in macros[mk[0]].get("data", ""))
    mid = mk[0] if mk else ""
    page.click('[data-apply-macro="%s"]' % mid); page.wait_for_timeout(450)
    C.check("apply macro writes economy multipliers 1.5", mock_get(page, "economy/globalAutoMult") == 1.5 and mock_get(page, "economy/globalManualMult") == 1.5)
    page.click('[data-del-macro="%s"]' % mid); page.wait_for_timeout(450)
    C.check("delete macro is a soft delete (deleted:true, no PERMISSION_DENIED from stray _id)", (mock_get(page, "macros/%s" % mid) or {}).get("deleted") is True and len(no_denied(page, "macro delete")) == 0)
    # schedule a saveInterval job due in ~1 second → the admin's job timer must run it automatically
    jobs_before = set((mock_get(page, "scheduledJobs") or {}).keys())
    due = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(time.time() + 2))
    page.select_option("#jobKind", "saveInterval")
    page.fill("#jobAt", due)
    page.fill("#jobPayload", '{"value": 25}')
    page.click("#btnScheduleJob"); page.wait_for_timeout(400)
    jobs = mock_get(page, "scheduledJobs") or {}
    new_jobs = [k for k in jobs if k not in jobs_before]
    C.check("schedule job writes scheduledJobs/<id> (saveInterval job)", len(new_jobs) == 1 and jobs[new_jobs[0]].get("kind") == "saveInterval", (new_jobs, {k: jobs[k].get("status") for k in new_jobs}))
    okj = wait_until(lambda: (mock_get(page, "scheduledJobs/%s" % new_jobs[0]) or {}).get("status") == "done" if new_jobs else False, 14, 0.5)
    C.check("due scheduled job runs automatically while the admin console is open (status → done)", okj)
    C.check("scheduled saveInterval job applied settings/saveIntervalSec = 25", mock_get(page, "settings/saveIntervalSec") == 25, mock_get(page, "settings/saveIntervalSec"))
    # cancel a far-future job
    jobs_before2 = set((mock_get(page, "scheduledJobs") or {}).keys())
    page.select_option("#jobKind", "fever")
    page.fill("#jobAt", time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(time.time() + 3600)))
    page.fill("#jobPayload", '{"minutes": 5, "mult": 2}')
    page.click("#btnScheduleJob"); page.wait_for_timeout(400)
    jobs = mock_get(page, "scheduledJobs") or {}
    new_jobs2 = [k for k in jobs if k not in jobs_before2]
    C.check("far-future job listed as pending", len(new_jobs2) == 1 and jobs[new_jobs2[0]].get("status") == "pending")
    page.click('[data-cancel-job="%s"]' % new_jobs2[0]); page.wait_for_timeout(450)
    C.check("cancel job soft-deletes it (status canceled, deleted true)", (mock_get(page, "scheduledJobs/%s" % new_jobs2[0]) or {}).get("status") == "canceled" and (mock_get(page, "scheduledJobs/%s" % new_jobs2[0]) or {}).get("deleted") is True)
    # simulator
    page.click('#subTabs [data-sub="simulator"]'); page.wait_for_timeout(250)
    page.click("#btnSimRun"); page.wait_for_timeout(250)
    sim_out = page.inner_text("#simOut").lower()
    C.check("impact simulator renders Before / After / Gain cards", "before" in sim_out and "after" in sim_out and "gain" in sim_out, sim_out[:120])

    # ── Custom items: → Draft switch (was rejected), explorer for a save-less user ──
    C.set_group("admin-custom2")
    page.click('#groupTabs [data-group="custom"]'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="creator"]'); page.wait_for_timeout(250)
    page.fill("#ciName", "Draft Flip"); page.fill("#ciEmoji", "🎯"); page.fill("#ciCost", "100")
    page.check('input[name="ciMode"][value="sale"]')
    page.click("#btnCreateCustomItem"); page.wait_for_timeout(500)
    items = mock_get(page, "customItems") or {}
    df = [c["id"] for c in items.values() if c.get("name") == "Draft Flip"]
    did = df[0] if df else ""
    C.check("sale custom item created + indexed", bool(did) and (mock_get(page, "customItemIndex/%s" % did) or {}).get("mode") == "sale")
    page.click('[data-ci-mode="draft"][data-ci-id="%s"]' % did); page.wait_for_timeout(450)
    C.check("sale → draft switch succeeds: item mode draft, index flag deleted:true", (mock_get(page, "customItems/%s" % did) or {}).get("mode") == "draft" and (mock_get(page, "customItemIndex/%s" % did) or {}).get("deleted") is True)
    C.check("sale → draft switch raised 0 PERMISSION_DENIED", len(no_denied(page, "draft switch")) == 0)
    # new user without any save yet
    new_uid = "uid-nosave"
    mock_update(page, "users/" + new_uid, {"email": "nosave@clicker.test", "displayName": "NoSave Kid", "status": "approved", "createdAt": T0, "updatedAt": T0})
    mock_update(page, "roles/" + new_uid, "user")
    page.click('#subTabs [data-sub="explorer"]'); page.wait_for_timeout(300)
    wait_until(lambda: page.locator('#explorerUser option[value="%s"]' % new_uid).count() == 1, 5)
    page.select_option("#explorerUser", new_uid); page.wait_for_timeout(350)
    C.check("explorer: buttons rendered for a user with no save + notice shown", page.locator('[data-x-add="stone"]').count() == 1 and page.locator("#explorerNoSave").count() == 1)
    page.click('[data-x-add="stone"][data-x-kind="regular"]')
    okns = wait_until(lambda: (mock_get(page, "saves/%s/owned/stone" % new_uid) or 0) == 1, 6)
    C.check("explorer +1 on a save-less user creates a default valid save with owned.stone = 1", okns and bool(mock_get(page, "saves/" + new_uid)), mock_get(page, "saves/%s/owned/stone" % new_uid))
    C.check("created save passes rule validation (no PERMISSION_DENIED)", len(no_denied(page, "explorer new save")) == 0)
    page.click('[data-x-add="c-sale"][data-x-kind="custom"]'); page.wait_for_timeout(450)
    C.check("explorer custom add grants c-sale to the new user and keeps it on sale", (mock_get(page, "userCustomItems/%s/c-sale" % new_uid) or {}).get("count") == 1 and (mock_get(page, "customItems/c-sale") or {}).get("mode") == "sale" and (mock_get(page, "customItemIndex/c-sale") or {}).get("mode") == "sale")
    page.click('[data-x-remove="c-sale"][data-x-kind="custom"]'); page.wait_for_timeout(450)
    C.check("explorer custom remove soft-deletes the grant", (mock_get(page, "userCustomItems/%s/c-sale" % new_uid) or {}).get("deleted") is True)
    page.click('[data-x-remove="stone"][data-x-kind="regular"]'); page.wait_for_timeout(450)
    C.check("explorer regular remove decrements the new user's stone to 0", (mock_get(page, "saves/%s/owned/stone" % new_uid) or 0) == 0 and (mock_get(page, "userItems/%s/stone" % new_uid) or {}).get("deleted") is True)
    C.check("explorer keeps going with 0 PERMISSION_DENIED", len(no_denied(page, "explorer flow")) == 0)

    # ── Raw editor: items, custom grants, sub/mult, init save, snapshot etc. ──
    C.set_group("admin-raw2")
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(250)
    page.click('#accountsTable tr[data-uid="uid-user"]'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(350)
    C.check("raw editor has the per-user items card (owned regular + custom grants)", page.locator("#rawItemsTable").count() == 1 and page.locator('[data-raw-field="owned.stone"]').count() == 1 and page.locator('[data-custom-grant="c-assigned"]').count() == 1)
    # subtract 500 from score
    sc_before = (mock_get(page, "saves/uid-user") or {}).get("score")
    page.fill('[data-raw-field="score"]', "500")
    page.select_option('[data-raw-op="score"]', "sub")
    page.wait_for_timeout(150)
    diff_txt = page.inner_text("#rawDiffPreview")
    C.check("raw editor diff preview shows score sub 500 (BEFORE → AFTER)", "BEFORE" in diff_txt and "AFTER" in diff_txt and str(round(sc_before - 500)) in diff_txt.replace(",", ""), diff_txt[:160])
    page.locator("#rawItemsCard").scroll_into_view_if_needed()
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-raw-editor-edit.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-raw-editor-edit.png"))
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    sc_after = (mock_get(page, "saves/uid-user") or {}).get("score")
    C.check("raw editor subtract applied (score − 500)", abs(sc_after - (sc_before - 500)) < 1, sc_after)
    # add 2 stone
    page.fill('[data-raw-field="owned.stone"]', "2")
    page.select_option('[data-raw-op="owned.stone"]', "add")
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    C.check("raw editor item add applied (owned.stone + 2)", mock_get(page, "saves/uid-user/owned/stone") == 7, mock_get(page, "saves/uid-user/owned/stone"))
    # multiply stardust ×2
    st_before = (mock_get(page, "saves/uid-user") or {}).get("stardust")
    page.fill('[data-raw-field="stardust"]', "2")
    page.select_option('[data-raw-op="stardust"]', "mult")
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    C.check("raw editor multiply applied (stardust ×2)", abs((mock_get(page, "saves/uid-user") or {}).get("stardust") - st_before * 2) < 0.01, mock_get(page, "saves/uid-user/stardust"))
    # custom grant count add 1 (c-assigned count 1 → 2), then subtract to 0 → soft removed
    page.fill('[data-custom-grant="c-assigned"]', "1")
    page.select_option('[data-custom-grant-op="c-assigned"]', "add")
    page.wait_for_timeout(120)
    C.check("raw editor diff lists the custom grant edit", "userCustomItems/c-assigned/count" in page.inner_text("#rawDiffPreview"))
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    C.check("raw editor custom grant add applied (count 2)", (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}).get("count") == 2, mock_get(page, "userCustomItems/uid-user/c-assigned"))
    page.fill('[data-custom-grant="c-assigned"]', "5")
    page.select_option('[data-custom-grant-op="c-assigned"]', "sub")
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    C.check("raw editor custom grant sub to 0 soft-removes the grant (deleted:true)", (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}).get("deleted") is True)
    C.check("raw editor flow raised 0 PERMISSION_DENIED", len(no_denied(page, "raw editor items")) == 0)
    # init save from the raw editor for the save-less user (after deleting their save in mock)
    page.evaluate("window.__mockUpdate('saves/uid-nosave', null); 0")
    page.wait_for_timeout(300)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(250)
    page.click('#accountsTable tr[data-uid="uid-nosave"]'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(300)
    C.check("raw editor shows the initialize-save button for a user without a save", page.locator("#btnInitUserSave").count() == 1)
    page.click("#btnInitUserSave"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(700)
    sv_ns = mock_get(page, "saves/uid-nosave") or {}
    C.check("initialize save creates a valid default save (score 0, owned {} etc.)", sv_ns.get("score") == 0 and isinstance(sv_ns.get("owned"), dict) and sv_ns.get("version") == 1 and sv_ns.get("updatedAt", 0) > 0)
    C.check("initialize save logged (user.save.init) and no PERMISSION_DENIED", any(l.get("action") == "user.save.init" for l in (mock_get(page, "adminLogs") or {}).values()) and len(no_denied(page, "init save")) == 0)
    wait_until(lambda: page.locator('[data-raw-field="score"]').count() == 1, 5)
    C.check("raw editor switches to the full editor after initialize save", page.locator('[data-raw-field="score"]').count() == 1)

    # ── Moderation: target select loads that user's state; anti-lockout guard; timeout ──
    C.set_group("admin-mod2")
    page.click('#groupTabs [data-group="mod"]'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="moderation"]'); page.wait_for_timeout(250)
    page.select_option("#modUID", "uid-banned"); page.wait_for_timeout(350)
    C.check("choosing a target in modUID loads that user's ban reason", page.input_value("#modBanReason") == "test ban", page.input_value("#modBanReason"))
    page.select_option("#modUID", "uid-admin"); page.wait_for_timeout(350)
    C.check("anti-lockout guard shows for an admin target and disables Ban/Timeout", "Anti-lockout guard" in page.inner_text("#tabContent") and page.is_disabled("#btnBanUID") and page.is_disabled("#btnTimeoutUID"))
    page.select_option("#modUID", "uid-user"); page.wait_for_timeout(350)
    page.fill("#modTimeoutMin", "30")
    page.click("#btnTimeoutUID"); page.wait_for_timeout(450)
    C.check("Timeout UID sets timeoutUntil in the future", (mock_get(page, "userModeration/uid-user") or {}).get("timeoutUntil", 0) > NOW)
    page.click("#btnClearTimeout"); page.wait_for_timeout(450)
    C.check("Clear timeout resets timeoutUntil to 0", (mock_get(page, "userModeration/uid-user") or {}).get("timeoutUntil") == 0)
    page.check("#chkTrusted"); page.click("#btnSaveModFlags"); page.wait_for_timeout(450)
    C.check("moderation flags save Trusted = true", (mock_get(page, "userModeration/uid-user") or {}).get("trusted") is True)
    page.uncheck("#chkTrusted"); page.click("#btnSaveModFlags"); page.wait_for_timeout(400)

    # ── Live: flag queue actions + auto-quarantine ────────────────────────────
    C.set_group("admin-flags2")
    page.click('#groupTabs [data-group="live"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="flags"]'); page.wait_for_timeout(300)
    C.check("flag queue detects uid-other", "uid-other" in page.inner_text("#flagQueue"))
    page.click('[data-flag-split="uid-other"]'); page.wait_for_timeout(450)
    C.check("Reset PB Split zeroes existing split values (soft, keys kept)", (mock_get(page, "saves/uid-other/splits/1K") in (0, None)) and mock_get(page, "saves/uid-other/pbScore") == 0)
    page.click('[data-flag-dq="uid-other"]'); page.wait_for_timeout(450)
    C.check("Exclude Leaderboard sets leaderboard/uid-other/dq = true", (mock_get(page, "leaderboard/uid-other") or {}).get("dq") is True)
    page.click('[data-flag-strip="uid-other"]'); page.wait_for_timeout(600)
    so = mock_get(page, "saves/uid-other") or {}
    C.check("Strip Flagged Score clears flags, zeroes peaks, archives a snapshot", (so.get("meta") or {}).get("flags") == "" and so.get("peakManualCPS") == 0 and so.get("best10sBurstCPS") == 0 and bool(mock_get(page, "saveSnapshots/uid-other")), (so.get("peakManualCPS"), (so.get("meta") or {}).get("flags")))
    # auto-quarantine: flag a healthy-looking user by raising peaks, enable the policy, wait for the 5 s policy tick
    mock_update(page, "saves/uid-user/peakManualCPS", 500)
    mock_update(page, "leaderboard/uid-user", {"uid": "uid-user", "name": "Jaeyun", "score": 5000, "lifetimeScore": 5000, "manualCPS": 12.5, "autoCPS": 40, "stardust": 42, "updatedAt": T0, "hidden": False, "dq": False, "pinned": False, "flagged": False})
    page.wait_for_timeout(300)
    page.check("#acAutoQuarantine"); page.click("#btnSaveAnticheat"); page.wait_for_timeout(450)
    okq = wait_until(lambda: (mock_get(page, "leaderboard/uid-user") or {}).get("dq") is True, 10, 0.5)
    C.check("auto-quarantine policy DQs a flagged player on the leaderboard automatically", okq)
    C.check("auto-quarantine action logged (anticheat.autoquarantine)", any(l.get("action") == "anticheat.autoquarantine" for l in (mock_get(page, "adminLogs") or {}).values()))
    page.uncheck("#acAutoQuarantine"); page.click("#btnSaveAnticheat"); page.wait_for_timeout(400)
    C.check("flags flow raised 0 PERMISSION_DENIED", len(no_denied(page, "flags flow")) == 0)

    # ── Bulk actions (all actions) + Force-Save directive + theme/gift/task buttons ──
    C.set_group("admin-bulk2")
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="bulk"]'); page.wait_for_timeout(250)
    page.select_option("#dirUID", "uid-user"); page.select_option("#dirType", "toast"); page.fill("#dirMsg", "hi")
    page.click("#btnSendDirective"); page.wait_for_timeout(400)
    mode_before = mock_get(page, "userModeration/uid-other") or {}
    page.select_option("#bulkAction", "grantScore"); page.uncheck("#bulkAll"); page.fill("#bulkUids", "uid-user"); page.fill("#bulkValue", "1000")
    page.click("#btnBulkApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    svu = mock_get(page, "saves/uid-user") or {}
    C.check("bulk grantScore adds 1000 to score and lifetimeScore", svu.get("score", 0) > 500 and svu.get("lifetimeScore", 0) >= svu.get("score", 0))
    C.check("bulk action wrote a per-target snapshot + adminLog", bool(mock_get(page, "saveSnapshots/uid-user")) and any(str(l.get("action", "")).startswith("bulk.grantScore.target") for l in (mock_get(page, "adminLogs") or {}).values()))
    page.select_option("#bulkAction", "setMult"); page.fill("#bulkValue", "2")
    page.click("#btnBulkApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(500)
    C.check("bulk setMult sets personalGlobalMult = 2 and bumps updatedAt", mock_get(page, "saves/uid-user/personalGlobalMult") == 2 and (mock_get(page, "saves/uid-user/updatedAt") or 0) > NOW)
    page.select_option("#bulkAction", "initSave"); page.fill("#bulkUids", "uid-nosave")
    page.evaluate("window.__mockUpdate('saves/uid-nosave', null); 0")
    page.wait_for_timeout(200)
    page.click("#btnBulkApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    C.check("bulk initSave creates a default save for a user without one", bool(mock_get(page, "saves/uid-nosave")))
    page.click("#btnForceSaveMsg"); page.wait_for_timeout(400)
    d = mock_get(page, "userDirectives/uid-user") or {}
    C.check("Force-Save button sends a real forcesave directive", d.get("directive") == "forcesave")
    # raw editor misc buttons: theme revoke (soft), clear gifts, ach revoke, task reset, theme bonus override
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(300)
    C.check("raw editor opens for uid-nosave (last selected)", page.locator("[data-raw-field]").count() > 5)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(200)
    page.click('#accountsTable tr[data-uid="uid-user"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(350)
    page.click("#btnRevokeThemes"); page.wait_for_timeout(450)
    owned = mock_get(page, "saves/uid-user/themes/owned") or {}
    C.check("Soft-revoke themes keeps keys as owned:false (default true), equipped default", owned.get("default") is True and owned.get("midnight") is False and mock_get(page, "saves/uid-user/themes/equipped") == "default", owned)
    page.click("#btnClearGifts"); page.wait_for_timeout(450)
    gifts = mock_get(page, "saves/uid-user/giftTree/gifts") or {}
    C.check("Soft-clear gifts marks all gifts opened", all(g.get("opened") is True for g in gifts.values()) and len(gifts) >= 1)
    page.click('[data-raw-task="reach-1m"][data-raw-task-op="reset"]'); page.wait_for_timeout(400)
    C.check("task Reset sets claimed 0", ((mock_get(page, "saves/uid-user/tasks/reach-1m") or {}).get("claimed") == 0))
    page.click('[data-raw-ach="first-click"]'); page.wait_for_timeout(400)
    C.check("achievement button toggles (grant → timestamp, then revoke → 0)", (mock_get(page, "saves/uid-user/achievements/first-click") or 0) > 0)
    page.click('[data-raw-ach="first-click"]'); page.wait_for_timeout(400)
    C.check("achievement revoke writes 0 (soft)", mock_get(page, "saves/uid-user/achievements/first-click") == 0)
    page.fill("#rawThemeBonusId", "midnight"); page.fill("#rawThemeBonusVal", "0.25")
    page.click("#btnApplyThemeBonus"); page.wait_for_timeout(450)
    C.check("theme bonus override applies economy/themeBonus/midnight = 0.25", mock_get(page, "economy/themeBonus/midnight") == 0.25)
    page.click("#btnSoftResetUser"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    after_reset = mock_get(page, "saves/uid-user") or {}
    C.check("Soft-Reset save resets score/owned and keeps epics/themes/settings", after_reset.get("score") == 0 and after_reset.get("owned") == {} and isinstance(after_reset.get("themes"), dict))

    C.set_group("admin-extra")
    C.check("admin extra flow raised 0 PERMISSION_DENIED", len(no_denied(page, "admin extra")) == 0)
    no_hard_delete(page, "admin extra")
    no_path_errors(page, "admin extra")
    no_errors(errs, "admin extra")
    ctx.close()


def _ensure_browser_libs():
    """The workspace ships the Chromium system libs under scratch/pwdeps — add them to LD_LIBRARY_PATH."""
    for cand in ("/workspace/scratch/pwdeps/root/usr/lib/x86_64-linux-gnu", os.path.join(WORKSPACE, "work", "bootstrap", "libs", "usr", "lib", "x86_64-linux-gnu")):
        if os.path.isdir(cand) and cand not in os.environ.get("LD_LIBRARY_PATH", ""):
            os.environ["LD_LIBRARY_PATH"] = cand + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")


def main():
    _ensure_browser_libs()
    srv, port = start_server()
    base = "http://127.0.0.1:%d" % port
    print("[ui_smoke] local server: " + base + "/")
    shots = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, fn in [("unauth", lambda: scenario_unauth(browser, base)),
                         ("signup", lambda: scenario_signup(browser, base)),
                         ("gate", lambda: scenario_pending_and_banned(browser, base)),
                         ("user", lambda: scenario_user(browser, base, shots)),
                         ("mobile", lambda: scenario_mobile(browser, base, shots)),
                         ("admin", lambda: scenario_admin(browser, base, shots)),
                         ("admin-extra", lambda: scenario_admin_extra(browser, base, shots)),
                         ("game-rules", lambda: scenario_game_rules(browser, base)),
                         ("autosave", lambda: scenario_autosave(browser, base)),
                         ("bridge", lambda: scenario_bridge(browser, base, shots))]:
            try:
                fn()
            except Exception as e:
                C.set_group(name)
                C.check("scenario '" + name + "' completed", False, repr(e) + "\n" + traceback.format_exc()[-900:])
        browser.close()
    print("──────────────────────────────────────────────────────────────")
    for g, r in C.groups.items():
        print("  %-14s pass %3d · fail %d" % (g, r["pass"], r["fail"]))
    print("──────────────────────────────────────────────────────────────")
    print("  TOTAL pass %d · fail %d" % (C.passed, C.failed))
    json_idx = sys.argv.index("--json-out") if "--json-out" in sys.argv else -1
    if json_idx > 0 and json_idx + 1 < len(sys.argv):
        with open(sys.argv[json_idx + 1], "w", encoding="utf-8") as f:
            json.dump({"passed": C.passed, "failed": C.failed, "groups": C.groups, "failures": C.failures, "screenshots": shots}, f, ensure_ascii=False, indent=2)
    sys.exit(1 if C.failed else 0)


if __name__ == "__main__":
    main()
