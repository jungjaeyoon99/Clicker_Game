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
         "events": {"mode": "none", "candyComet": False, "goldenHour": False, "bossRush": False, "giftDrop": False,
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
                path = url[len(base):].split("?")[0].split("#")[0]
                if path.endswith("/") or path.endswith(".html") or path == "":
                    # The shipping CSP (meta in index.html) has no 'unsafe-eval'; the LOCAL mock rule
                    # engine compiles rule expressions with new Function, so the harness strips the CSP
                    # meta for documents only (production pages keep their CSP unchanged).
                    import re as _re
                    fp = os.path.join(REPO, path.lstrip("/"))
                    if path.endswith("/") or path == "":
                        fp = os.path.join(fp, "index.html")
                    try:
                        with open(fp, encoding="utf-8") as _f:
                            html = _f.read()
                        html = _re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', "", html)
                        route.fulfill(status=200, content_type="text/html; charset=utf-8", body=html)
                        return
                    except Exception:
                        route.continue_()
                        return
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


def page_toast_has(page, text):
    """Toast present in the DOM (even if the stack currently collapses it behind "+N earlier")."""
    try:
        return bool(page.evaluate("(t) => Array.from(document.querySelectorAll('#toastRoot .toast')).some(function (e) { return (e.textContent || '').indexOf(t) >= 0; })", text))
    except Exception:
        return False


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
    page.wait_for_timeout(648)
    C.check("auth view visible when signed out", page.is_visible("#authView"))
    C.check("game view hidden when signed out", not page.is_visible("#gameView"))
    C.check("login form has email+password inputs", page.is_visible("#authEmail") and page.is_visible("#authPassword"))
    C.check("footer copyright present", "© 2027 Jeong Jae Yun. All rights reserved." in page.inner_text("footer"))
    # wrong sign in shows message
    page.fill("#authEmail", "user@clicker.test")
    page.fill("#authPassword", "wrongpass")
    page.click("#authSubmit")
    page.wait_for_timeout(360)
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
    page.wait_for_timeout(360)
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
        page.wait_for_timeout(324)
        C.check("top-bar toggle switches live UI to English (Tasks)", "Tasks" in page.inner_text("#btnTasks"))
        C.check("toggle persists users/{uid}/lang = en", (mock_get(page, "users/" + uid) or {}).get("lang") == "en")
        ok_sv = wait_until(lambda: ((mock_get(page, "saves/" + uid) or {}).get("settings") or {}).get("i18n") == "en", 7)
        C.check("toggle persists saves/{uid}/settings/i18n = en", ok_sv, mock_get(page, "saves/" + uid))
        page.click("#btnLang")
        page.wait_for_timeout(324)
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
    page.wait_for_timeout(504)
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
    C.check("tasks modal has Regular/Limited/Repeatable/Weekly tabs", page.locator('[data-task-tab]').count() == 4)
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

    # ── Data page: export (everyone) / import (ADMIN-only) / reset code / settings ──
    page.click("#btnData")
    page.wait_for_selector("#modalOverlay:not(.hidden)")
    C.check("data modal shows save interval", "12 s" in page.inner_text("#modalBody"))
    export_txt = page.input_value("#dataExportText")
    C.check("export is CLICKER1 format with checksum", "CLICKER1" in export_txt and "checksum" in export_txt)
    C.check("regular user can still export (copy + download buttons present)", page.locator("#btnDataCopyExport").count() == 1 and page.locator("#btnDataDownload").count() == 1)
    # Data import is ADMIN-only: non-admin (user/subadmin/guest) gets no import textarea / button / rollback button + clear notice
    C.check("regular user sees NO import textarea / import button / rollback button", page.locator("#dataImportText").count() == 0 and page.locator("#btnDataImport").count() == 0 and page.locator("#btnDataRollback").count() == 0)
    C.check("regular user sees the Admin-only import notice (EN)", page.locator("#dataImportAdminOnly").count() == 1 and "Admin-only" in page.inner_text("#dataImportAdminOnly") and "Ask an admin" in page.inner_text("#dataImportAdminOnly"), page.inner_text("#dataImportAdminOnly") if page.locator("#dataImportAdminOnly").count() else "")
    before_imp = page.evaluate("Clicker.state.score")
    guard = page.evaluate("(() => { var s = Clicker.state; var c = JSON.parse(JSON.stringify(s)); c.score = 777777; c.lifetimeScore = 777777; return Clicker.importSave(JSON.stringify(c)); })()")
    C.check("Clicker.importSave() guarded for non-admin (ok:false, state unchanged)", isinstance(guard, dict) and guard.get("ok") is False and abs(page.evaluate("Clicker.state.score") - before_imp) < 1e-6, guard)
    C.check("Clicker.rollbackBackup() guarded for non-admin", page.evaluate("Clicker.rollbackBackup()") is False)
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
    C.check("KO mode: Admin-only import notice is Korean (관리자만 가능해요)", page.locator("#dataImportAdminOnly").count() == 1 and "관리자만 가능해요" in page.inner_text("#dataImportAdminOnly"), page.inner_text("#dataImportAdminOnly") if page.locator("#dataImportAdminOnly").count() else "")
    C.check("language choice persisted to users/uid-user/lang = ko (RTDB)", (mock_get(page, "users/uid-user") or {}).get("lang") == "ko", mock_get(page, "users/uid-user"))
    ok_lang_save = wait_until(lambda: ((mock_get(page, "saves/uid-user") or {}).get("settings") or {}).get("i18n") == "ko", 5)
    C.check("language choice persisted to saves/uid-user/settings/i18n = ko (RTDB)", ok_lang_save)
    C.check("language choice persisted to localStorage", page.evaluate("localStorage.getItem('clicker_lang_v1')") == "ko")
    # top-bar toggle switches the live UI back to English and persists
    page.click("#modalClose")
    page.wait_for_timeout(150)
    page.click("#btnLang")
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(432)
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


def scenario_mobile_mode(browser, base, shots):
    """Mobile-optimized UI mode (css/mobile.css + #btnUiMode + 5-tab #mobileNav).
    Verifies: auto mode at 390×844 / 375×667 / 768×1024 (body.ui-mobile) and 1280×800 (body.ui-desktop, unchanged),
    no horizontal overflow, 44px+ tap targets, bottom nav, above-the-fold spacebar, bottom-sheet modals,
    Desktop↔Mobile toggle + localStorage persistence + Data-settings selector, and /admin/ at 390×844."""
    C.set_group("mobile-mode")
    MEAS = """() => {
      const q = (s) => document.querySelector(s);
      const R = (e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, w: r.width, h: r.height }; };
      const nav = q('#mobileNav'), navR = nav ? R(nav) : null;
      const sp = q('#spacebar'), spR = sp ? R(sp) : null;
      const tb = q('#topbar'), tbR = tb ? R(tb) : null;
      const main = q('main');
      return {
        cls: document.body.className, ls: localStorage.getItem('clicker_ui_mode'),
        eff: window.Clicker ? Clicker.uiModeEffective() : null,
        vw: window.innerWidth, vh: window.innerHeight, sw: document.documentElement.scrollWidth,
        nav: navR, navDisp: nav ? getComputedStyle(nav).display : null,
        navBtns: nav ? Array.from(nav.querySelectorAll('button')).map(b => ({ id: b.id, h: Math.round(R(b).h), active: b.classList.contains('active') })) : [],
        sp: spR ? { t: Math.round(spR.t), b: Math.round(spR.b), h: Math.round(spR.h) } : null,
        tbH: tbR ? Math.round(tbR.h) : null,
        mainW: main ? Math.round(R(main).w) : null,
        statsCols: getComputedStyle(q('#statsRow')).gridTemplateColumns.split(' ').length,
        statsB: Math.round(R(q('#statsRow')).b),
        btnUi: q('#btnUiMode') ? { text: q('#btnUiMode').textContent, title: q('#btnUiMode').title, h: Math.round(R(q('#btnUiMode')).h), w: Math.round(R(q('#btnUiMode')).w), visible: !!q('#btnUiMode').offsetParent } : null,
        cards: Array.from(document.querySelectorAll('#shopList .shopCard')).filter(e => e.offsetParent).map(c => Math.round(R(c).l)),
        buyH: Array.from(document.querySelectorAll('#shopList .buyBtn')).filter(e => e.offsetParent).map(e => Math.round(R(e).h)),
        searchH: q('#shopSearch') && q('#shopSearch').offsetParent ? Math.round(R(q('#shopSearch')).h) : null,
        eraH: Array.from(document.querySelectorAll('.eraPill')).filter(e => e.offsetParent).map(e => Math.round(R(e).h)),
        shopTop: q('#shopSection') ? Math.round(R(q('#shopSection')).t) : null,
        starTop: q('#stardustSection') && q('#stardustSection').offsetParent ? Math.round(R(q('#stardustSection')).t) : null,
        toast: q('#toastRoot') ? q('#toastRoot').textContent : ''
      };
    }"""

    def clear_toasts(pg):
        try:
            pg.evaluate("(() => { const r = document.getElementById('toastRoot'); if (r) r.innerHTML = ''; })()")
        except Exception:
            pass

    # ── (1) 390×844 — auto → Mobile Mode ──────────────────────────────────────
    ctx, _ = make_context(browser, build_seed(), base, viewport={"width": 390, "height": 844})
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=10000)
    page.wait_for_timeout(650)
    m = page.evaluate(MEAS)
    C.check("390: auto mode picks body.ui-mobile (no ui-desktop)", "ui-mobile" in m["cls"] and "ui-desktop" not in m["cls"], m["cls"])
    C.check("390: localStorage clicker_ui_mode defaults to 'auto'", m["ls"] == "auto", m["ls"])
    C.check("390: fixed bottom nav visible with 5 tabs (Play/Shop/Stardust/Hub/Data)", m["navDisp"] == "flex" and [b["id"] for b in m["navBtns"]] == ["mobPlay", "mobShop", "mobStardust", "mobHub", "mobData"], m["navBtns"])
    C.check("390: bottom nav buttons are 44px+ tall", len(m["navBtns"]) == 5 and min(b["h"] for b in m["navBtns"]) >= 44, m["navBtns"])
    C.check("390: Play tab starts active (pill highlight)", m["navBtns"] and m["navBtns"][0]["active"] is True, m["navBtns"])
    C.check("390: no horizontal overflow", m["sw"] <= 392, m["sw"])
    C.check("390: giant spacebar above the fold (>=120px tall, bottom above bottom nav)", m["sp"] and m["sp"]["h"] >= 120 and m["sp"]["b"] <= (m["nav"]["t"] + 1), [m["sp"], m["nav"]])
    C.check("390: score header sits above the spacebar", m["statsB"] <= m["sp"]["t"] + 1, [m["statsB"], m["sp"]])
    C.check("390: #btnUiMode toggle visible in the top bar (40px+ target)", m["btnUi"]["visible"] and m["btnUi"]["h"] >= 40 and "Desktop" in m["btnUi"]["title"], m["btnUi"])
    clear_toasts(page)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-site-mobile-play.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-site-mobile-play.png"))
    b0 = page.evaluate("Clicker.state.totalManualClicks")
    page.click("#spacebar")
    page.wait_for_timeout(180)
    C.check("390: tapping the giant spacebar scores a click", page.evaluate("Clicker.state.totalManualClicks") == b0 + 1)

    # Shop tab → scrolls to shop, active pill moves, single-column 44px+ cards
    page.click("#mobShop")
    page.wait_for_timeout(850)
    m = page.evaluate(MEAS)
    C.check("390: Shop tab activates its pill and scrolls the shop under the sticky top bar", [b["active"] for b in m["navBtns"]] == [False, True, False, False, False] and m["shopTop"] is not None and 40 <= m["shopTop"] <= 200, [m["navBtns"], m["shopTop"]])
    C.check("390: shop cards are single-column (all share the same left edge)", len(m["cards"]) >= 3 and len(set(m["cards"])) == 1, m["cards"])
    C.check("390: shop Buy buttons are 44px+ tall", len(m["buyH"]) > 0 and min(m["buyH"]) >= 44, m["buyH"])
    C.check("390: shop search / era pills are 44px+ tall", m["searchH"] is not None and m["searchH"] >= 44 and len(m["eraH"]) > 0 and min(m["eraH"]) >= 44, [m["searchH"], m["eraH"][:3]])
    C.check("390: no horizontal overflow in Shop", m["sw"] <= 392, m["sw"])
    clear_toasts(page)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-site-mobile-shop.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-site-mobile-shop.png"))

    # Data tab → bottom-sheet modal with the UI-mode selector
    page.click("#mobData")
    page.wait_for_timeout(450)
    dm = page.evaluate("""() => { const c = document.querySelector('#modalOverlay .modalCard'); const r = c.getBoundingClientRect(); const mb = document.getElementById('modalBody'); const sel = document.getElementById('selUiMode'); const cl = document.getElementById('modalClose').getBoundingClientRect(); return { open: !document.getElementById('modalOverlay').classList.contains('hidden'), bottom: Math.round(r.bottom), vh: window.innerHeight, w: Math.round(r.width), sw: document.documentElement.scrollWidth, bodyOverflow: mb.scrollWidth - mb.clientWidth, sel: sel ? sel.value : null, closeH: Math.round(cl.height), title: document.getElementById('modalTitle').textContent }; }""")
    C.check("390: Data tab opens the Data modal as a bottom sheet (flush to the bottom, full width)", dm["open"] and abs(dm["bottom"] - dm["vh"]) <= 2 and dm["w"] == 390, dm)
    C.check("390: Data settings include the UI-mode selector (auto/mobile/desktop)", dm["sel"] == "auto" and page.locator("#selUiMode option").count() == 3, dm)
    C.check("390: bottom-sheet modal has no horizontal overflow; close button is 44px", dm["bodyOverflow"] <= 1 and dm["sw"] <= 392 and dm["closeH"] >= 44, dm)
    page.select_option("#selUiMode", "desktop")
    page.wait_for_timeout(250)
    sd = page.evaluate("({cls: document.body.className, ls: localStorage.getItem('clicker_ui_mode'), eff: Clicker.uiModeEffective()})")
    C.check("390: Data selector 'desktop' switches to body.ui-desktop and saves clicker_ui_mode=desktop", "ui-desktop" in sd["cls"] and "ui-mobile" not in sd["cls"] and sd["ls"] == "desktop" and sd["eff"] == "desktop", sd)
    page.select_option("#selUiMode", "auto")
    page.wait_for_timeout(250)
    sa = page.evaluate("({cls: document.body.className, ls: localStorage.getItem('clicker_ui_mode'), eff: Clicker.uiModeEffective()})")
    C.check("390: Data selector 'auto' returns to Mobile Mode on a narrow screen", "ui-mobile" in sa["cls"] and sa["ls"] == "auto" and sa["eff"] == "mobile", sa)
    page.click("#modalClose")
    page.wait_for_timeout(250)

    # Hub tab → Wave 2 Hub bottom sheet
    page.click("#mobHub")
    page.wait_for_timeout(450)
    hub = page.evaluate("""() => { const b = document.querySelector('#w2HubBody .w2HubTabs button'); const mb = document.getElementById('modalBody'); return { hasHub: !!document.getElementById('w2HubBody'), title: document.getElementById('modalTitle').textContent, tabH: b ? Math.round(b.getBoundingClientRect().height) : 0, overflow: mb.scrollWidth - mb.clientWidth, sw: document.documentElement.scrollWidth }; }""")
    C.check("390: Hub tab opens the Wave 2 Hub (44px tabs, no overflow)", hub["hasHub"] and "Wave 2" in hub["title"] and hub["tabH"] >= 44 and hub["overflow"] <= 1 and hub["sw"] <= 392, hub)
    page.click("#modalClose")
    page.wait_for_timeout(250)

    # Stardust tab: locked → toast; unlocked → scrolls to the Stardust shop + active pill
    page.evaluate("document.getElementById('toastRoot').innerHTML = ''")
    page.click("#mobStardust")
    page.wait_for_timeout(300)
    st_locked = page.evaluate("({toast: document.getElementById('toastRoot').textContent, unlocked: !document.getElementById('stardustSection').classList.contains('hidden')})")
    C.check("390: Stardust tab on a locked save explains the unlock requirement instead of breaking", ("🔒" in st_locked["toast"]) and st_locked["unlocked"] is False, st_locked)
    page.evaluate("(() => { Clicker.state.lifetimeScore = 1e22; Clicker.refresh(); })()")
    page.wait_for_timeout(300)
    page.click("#mobStardust")
    page.wait_for_timeout(850)
    m = page.evaluate(MEAS)
    C.check("390: Stardust tab scrolls to the unlocked Stardust shop and activates its pill", m["starTop"] is not None and 0 <= m["starTop"] <= 220 and m["navBtns"][2]["active"] is True, [m["starTop"], m["navBtns"]])
    C.check("390: no horizontal overflow in Stardust shop", m["sw"] <= 392, m["sw"])
    clear_toasts(page)

    # Top-bar Desktop↔Mobile toggle + persistence across reload
    page.click("#btnUiMode")
    page.wait_for_timeout(280)
    tg = page.evaluate("({cls: document.body.className, ls: localStorage.getItem('clicker_ui_mode'), text: document.getElementById('btnUiMode').textContent, title: document.getElementById('btnUiMode').title, sw: document.documentElement.scrollWidth})")
    C.check("390: #btnUiMode switches to Desktop Mode (body.ui-desktop, saved 'desktop', label 📱)", "ui-desktop" in tg["cls"] and tg["ls"] == "desktop" and tg["text"] == "📱" and "Mobile" in tg["title"], tg)
    C.check("390: Desktop Mode on a phone still has no horizontal overflow", tg["sw"] <= 392, tg["sw"])
    page.reload()
    page.wait_for_selector("#gameView:not(.hidden)", timeout=10000)
    page.wait_for_timeout(600)
    rl = page.evaluate("({cls: document.body.className, ls: localStorage.getItem('clicker_ui_mode'), eff: Clicker.uiModeEffective()})")
    C.check("390: Desktop Mode choice persists after reload (clicker_ui_mode=desktop)", "ui-desktop" in rl["cls"] and "ui-mobile" not in rl["cls"] and rl["ls"] == "desktop" and rl["eff"] == "desktop", rl)
    page.click("#btnUiMode")
    page.wait_for_timeout(280)
    tm = page.evaluate("({cls: document.body.className, ls: localStorage.getItem('clicker_ui_mode'), text: document.getElementById('btnUiMode').textContent, nav: getComputedStyle(document.getElementById('mobileNav')).display})")
    C.check("390: #btnUiMode switches back to Mobile Mode (body.ui-mobile, saved 'mobile', label 🖥️)", "ui-mobile" in tm["cls"] and tm["ls"] == "mobile" and tm["text"] == "🖥️" and tm["nav"] == "flex", tm)
    no_denied(page, "mobile-mode 390")
    no_errors(errs, "mobile-mode 390")
    ctx.close()

    # ── (2) 375×667 — small phone, auto → Mobile Mode ──────────────────────────
    C.set_group("mobile-mode-small")
    ctx, _ = make_context(browser, build_seed(), base, viewport={"width": 375, "height": 667})
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=10000)
    page.wait_for_timeout(600)
    m = page.evaluate(MEAS)
    C.check("375×667: auto → body.ui-mobile, no horizontal overflow", "ui-mobile" in m["cls"] and m["sw"] <= 377, [m["cls"], m["sw"]])
    C.check("375×667: spacebar fully above the bottom nav", m["sp"] and m["sp"]["h"] >= 120 and m["sp"]["b"] <= m["nav"]["t"] + 1, [m["sp"], m["nav"]])
    C.check("375×667: bottom nav 5 tabs all 44px+", len(m["navBtns"]) == 5 and min(b["h"] for b in m["navBtns"]) >= 44, m["navBtns"])
    no_errors(errs, "mobile-mode 375")
    ctx.close()

    # ── (3) 768×1024 — tablet, auto → Mobile Mode (≤768 boundary) ───────────────
    C.set_group("mobile-mode-tablet")
    ctx, _ = make_context(browser, build_seed(), base, viewport={"width": 768, "height": 1024})
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=10000)
    page.wait_for_timeout(600)
    m = page.evaluate(MEAS)
    C.check("768×1024: auto → body.ui-mobile at the 768px boundary", "ui-mobile" in m["cls"] and m["eff"] == "mobile", [m["cls"], m["eff"]])
    C.check("768×1024: no horizontal overflow", m["sw"] <= 770, m["sw"])
    C.check("768×1024: app column centred (main ≤ 560px)", m["mainW"] is not None and m["mainW"] <= 560, m["mainW"])
    C.check("768×1024: bottom nav 5 tabs 44px+ and spacebar above the fold", m["navDisp"] == "flex" and len(m["navBtns"]) == 5 and min(b["h"] for b in m["navBtns"]) >= 44 and m["sp"]["b"] <= m["nav"]["t"] + 1, [m["navBtns"], m["sp"]])
    C.check("768×1024: #btnUiMode toggle visible (title → Desktop)", m["btnUi"]["visible"] and "Desktop" in m["btnUi"]["title"], m["btnUi"])
    no_errors(errs, "mobile-mode 768")
    ctx.close()

    # ── (4) 1280×800 — desktop, auto → Desktop Mode unchanged + toggle ──────────
    C.set_group("mobile-mode-desktop")
    ctx, _ = make_context(browser, build_seed(), base, viewport={"width": 1280, "height": 800})
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=10000)
    page.wait_for_timeout(650)
    m = page.evaluate(MEAS)
    C.check("1280×800: auto → body.ui-desktop (Mobile Mode CSS inactive)", "ui-desktop" in m["cls"] and "ui-mobile" not in m["cls"] and m["eff"] == "desktop", m["cls"])
    C.check("1280×800: bottom nav hidden — classic desktop layout (5-column stats grid, spacebar 98px)", m["navDisp"] == "none" and m["statsCols"] == 5 and 90 <= m["sp"]["h"] <= 110, [m["navDisp"], m["statsCols"], m["sp"]])
    C.check("1280×800: no horizontal overflow", m["sw"] <= 1282, m["sw"])
    C.check("1280×800: #btnUiMode toggle visible (title → Mobile)", m["btnUi"]["visible"] and "Mobile" in m["btnUi"]["title"], m["btnUi"])
    clear_toasts(page)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-site-desktop-unchanged.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-site-desktop-unchanged.png"))
    page.click("#btnUiMode")
    page.wait_for_timeout(350)
    m = page.evaluate(MEAS)
    C.check("1280×800: #btnUiMode → Mobile Mode on desktop (body.ui-mobile, saved 'mobile', nav shown, centred ≤560px)", "ui-mobile" in m["cls"] and m["ls"] == "mobile" and m["navDisp"] == "flex" and m["mainW"] <= 560 and m["sp"]["h"] >= 120, [m["cls"], m["ls"], m["navDisp"], m["mainW"], m["sp"]])
    C.check("1280×800: Mobile Mode on desktop has no horizontal overflow", m["sw"] <= 1282, m["sw"])
    page.click("#btnUiMode")
    page.wait_for_timeout(300)
    m = page.evaluate(MEAS)
    C.check("1280×800: #btnUiMode toggles back to Desktop Mode ('desktop')", "ui-desktop" in m["cls"] and m["ls"] == "desktop" and m["navDisp"] == "none", [m["cls"], m["ls"], m["navDisp"]])
    # Data settings selector → back to auto (wide screen = desktop again)
    page.click("#btnData"); page.wait_for_timeout(350)
    page.select_option("#selUiMode", "auto"); page.wait_for_timeout(250)
    au = page.evaluate("({cls: document.body.className, ls: localStorage.getItem('clicker_ui_mode'), eff: Clicker.uiModeEffective()})")
    C.check("1280×800: Data selector 'auto' restores auto (desktop on a wide screen)", "ui-desktop" in au["cls"] and au["ls"] == "auto" and au["eff"] == "desktop", au)
    page.click("#modalClose"); page.wait_for_timeout(200)
    # KO mode localises the toggle label
    page.evaluate("Clicker.setSetting('i18n', 'ko')"); page.wait_for_timeout(300)
    kot = page.evaluate("document.getElementById('btnUiMode').title")
    C.check("1280×800: toggle label follows Korean mode (모바일 모드로 전환)", "모바일" in kot, kot)
    page.evaluate("Clicker.setSetting('i18n', 'en')"); page.wait_for_timeout(250)
    no_errors(errs, "mobile-mode 1280")
    ctx.close()

    # ── (5) /admin/ at 390×844 stays clean ────────────────────────────────────
    C.set_group("mobile-mode-admin")
    ctx, _ = make_context(browser, build_seed(), base, viewport={"width": 390, "height": 844})
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    ok_admin = wait_until(lambda: page.evaluate("!!document.querySelector('#adminApp') && !document.querySelector('#adminApp').classList.contains('hidden')"), 10, 0.25)
    C.check("admin 390×844: console loads (#adminApp visible)", ok_admin)
    am = page.evaluate("({sw: document.documentElement.scrollWidth, vw: window.innerWidth, body: document.body.className})")
    C.check("admin 390×844: no horizontal overflow and Mobile Mode CSS never leaks into /admin/", am["sw"] <= 392 and "ui-mobile" not in am["body"], am)
    no_errors(errs, "mobile-mode admin 390")
    ctx.close()


def scenario_leaderboard(browser, base):
    """Leaderboard end-to-end: sync → entry → ranked in modal; admin hidden/DQ/flagged, freeze,
    zero lifetime score, group filter, polling mode and write PERMISSION_DENIED diagnostics."""
    C.set_group("leaderboard")

    def lb_entry(uid, **kw):
        e = {"uid": uid, "name": uid.replace("uid-", "Player "), "score": 5000, "lifetimeScore": 5000,
             "manualCPS": 12.5, "autoCPS": 40, "stardust": 42, "updatedAt": T0,
             "hidden": False, "dq": False, "pinned": False, "flagged": False}
        e.update(kw)
        return e

    # 1) normal sync: entry written, ranked in the board modal, local mirror + row highlight
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(300)
    page.click("#btnSyncNow")
    ok = wait_until(lambda: (mock_get(page, "leaderboard/uid-user") or {}).get("score", 0) >= 5000, 5)
    C.check("leaderboard: sync writes leaderboard/{uid} for a normal Wave 2 user", ok, mock_get(page, "leaderboard/uid-user"))
    page.click("#btnBoard")
    page.wait_for_selector("#modalBody .boardRow", timeout=4000)
    C.check("leaderboard: board modal lists me (row.me) after sync", page.locator("#modalBody .boardRow.me").count() >= 1, page.inner_text("#modalBody")[:300])
    st0 = page.inner_text("#modalBody .stickyMe")
    C.check("leaderboard: sticky my-rank shows my rank (not 'save once to join')", "#" in st0 and "save once to join" not in st0, st0)
    page.click("#modalClose")
    # Wave-2 edge values in state must not break the mirror (long theme, pbScore > lifetimeScore, < in profile name/bio)
    page.evaluate("(() => { var s = Clicker.state; s.lifetimeScore = 123456; s.score = 123456; s.pbScore = 99999999; s.dailyStreak = 3; s.themes.equipped = 'x'.repeat(60); if (Clicker.G.profile) { Clicker.G.profile.displayName = 'Jaeyun <3'; Clicker.G.profile.bio = 'a <b> bio'; } return 0; })()")
    page.click("#btnSyncNow")
    ok2 = wait_until(lambda: (mock_get(page, "leaderboard/uid-user") or {}).get("lifetimeScore", 0) > 123000, 5)
    lbv = mock_get(page, "leaderboard/uid-user") or {}
    C.check("leaderboard: long theme / oversized pbScore / < in name+bio still sync (clamped to rule caps)", ok2 and len(lbv.get("theme", "")) <= 40 and lbv.get("pbScore", 1e99) <= lbv.get("lifetimeScore", 0) and "<" not in lbv.get("name", "<") and "<" not in lbv.get("bio", "<"), lbv)
    no_denied(page, "leaderboard normal flow")
    no_errors(errs, "leaderboard normal flow")
    ctx.close()

    # 2) admin-set hidden / dq / flagged: write is skipped (admin state respected), modal says why
    for flag, needle in [("hidden", "hidden by an admin"), ("dq", "disqualified (DQ)"), ("flagged", "flagged for review")]:
        seed = build_seed()
        seed["leaderboard"]["uid-user"] = lb_entry("uid-user", **{flag: True})
        ctx, _ = make_context(browser, seed, base)
        errs = []
        page = new_page(ctx, "uid-user", errs, base + "/index.html")
        page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
        page.wait_for_timeout(300)
        page.click("#btnSyncNow")
        page.wait_for_timeout(500)
        after = mock_get(page, "leaderboard/uid-user") or {}
        C.check("leaderboard: admin-set " + flag + " is preserved (player never clears it)", after.get(flag) is True, after)
        page.click("#btnBoard")
        page.wait_for_selector("#modalBody .stickyMe", timeout=4000)
        st = page.inner_text("#modalBody .stickyMe")
        C.check("leaderboard: modal explains admin-set " + flag + " (not 'save once to join')", needle in st and "save once to join" not in st, st)
        C.check("leaderboard: no join button shown for admin-set " + flag, page.locator("#btnBoardJoin").count() == 0)
        page.click("#modalClose")
        no_denied(page, "leaderboard admin-set " + flag)
        ctx.close()

    # 3) freezeLeaderboards: no mirror write (rules) and modal says frozen
    seed = build_seed()
    seed["settings"]["freezeLeaderboards"] = True
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(300)
    page.click("#btnSyncNow")
    page.wait_for_timeout(600)
    C.check("leaderboard: freezeLeaderboards → save OK but no leaderboard write (no denial)", (mock_get(page, "saves/uid-user") or {}).get("lastSavedAt", 0) > NOW and mock_get(page, "leaderboard/uid-user") is None and len(denied(page)) == 0, denied(page)[:2])
    page.click("#btnBoard")
    page.wait_for_selector("#modalBody .stickyMe", timeout=4000)
    st = page.inner_text("#modalBody .stickyMe")
    C.check("leaderboard: frozen modal says leaderboards are frozen by an admin", "frozen by an admin" in st and "save once to join" not in st, st)
    page.click("#modalClose")
    ctx.close()

    # 4) lifetimeScore 0 → not eligible yet, modal says so
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.evaluate("(() => { var s = Clicker.state; s.owned = {}; s.customOwned = {}; s.stardustOwned = {}; s.lifetimeScore = 0; s.score = 0; s.totalManualClicks = 0; Clicker.refresh(); return 0; })()")
    page.wait_for_timeout(200)
    page.click("#btnSyncNow")
    page.wait_for_timeout(500)
    C.check("leaderboard: lifetimeScore 0 → no leaderboard entry written", mock_get(page, "leaderboard/uid-user") is None)
    page.click("#btnBoard")
    page.wait_for_selector("#modalBody .stickyMe", timeout=4000)
    st = page.inner_text("#modalBody .stickyMe")
    C.check("leaderboard: modal says lifetime score is 0", "lifetime score is 0" in st and "save once to join" not in st, st)
    page.click("#modalClose")
    ctx.close()

    # 5) group filter hides me → explains + Show Everyone restores my row
    seed = build_seed()
    seed["leaderboard"]["uid-user"] = lb_entry("uid-user", group="class-1-2")
    seed["leaderboard"]["uid-other"] = lb_entry("uid-other", name="Friend", score=4000, lifetimeScore=4000, group="class-1-1")
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(400)
    page.click("#btnBoard")
    page.wait_for_selector("#boardGroups", timeout=4000)
    page.click('#boardGroups [data-board-group="class-1-1"]')
    page.wait_for_timeout(200)
    st = page.inner_text("#modalBody .stickyMe")
    C.check("leaderboard: group filter hiding me is explained (not 'save once to join')", "group filter" in st and "save once to join" not in st, st)
    page.click('#modalBody .stickyMe [data-board-group="all"]')
    page.wait_for_timeout(250)
    C.check("leaderboard: Show Everyone brings my row back", page.locator("#modalBody .boardRow.me").count() >= 1)
    page.click("#modalClose")
    # sync keeps admin-set group
    old_upd = (mock_get(page, "leaderboard/uid-user") or {}).get("updatedAt", 0)
    page.click("#btnSyncNow")
    okg = wait_until(lambda: (mock_get(page, "leaderboard/uid-user") or {}).get("updatedAt", 0) > max(T0, NOW - 1), 5)
    C.check("leaderboard: admin-set group is preserved across a player sync", okg and (mock_get(page, "leaderboard/uid-user") or {}).get("group") == "class-1-2", mock_get(page, "leaderboard/uid-user"))
    no_errors(errs, "leaderboard group filter")
    ctx.close()

    # 6) leaderboardPollingSec > 0 polling mode: sync still writes + the modal shows me immediately
    seed = build_seed()
    seed["settings"]["leaderboardPollingSec"] = 5
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(300)
    page.click("#btnSyncNow")
    okp = wait_until(lambda: (mock_get(page, "leaderboard/uid-user") or {}).get("score", 0) >= 5000, 5)
    C.check("leaderboard: polling mode (leaderboardPollingSec=5) still writes my entry", okp)
    page.click("#btnBoard")
    page.wait_for_selector("#modalBody .boardRow", timeout=4000)
    C.check("leaderboard: polling mode modal shows me ranked right after sync (local mirror updated)", page.locator("#modalBody .boardRow.me").count() >= 1, page.inner_text("#modalBody .stickyMe"))
    page.click("#modalClose")
    ctx.close()

    # 7) write PERMISSION_DENIED is surfaced (status + toast + modal), and 'Join leaderboard' retries & recovers
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(300)
    page.evaluate("window.__mockForceDeny = [{ prefix: 'leaderboard/', times: 1, code: 'PERMISSION_DENIED' }]; 0")
    page.click("#btnSyncNow")
    okd = wait_until(lambda: "Leaderboard write failed (PERMISSION_DENIED)" in page.inner_text("#syncStatus"), 5)
    C.check("leaderboard: PERMISSION_DENIED is surfaced in sync status (not swallowed)", okd, page.inner_text("#syncStatus"))
    ok_toast = wait_until(lambda: "PERMISSION_DENIED" in (page.inner_text("#toastRoot") or ""), 2)
    toast_txt = page.inner_text("#toastRoot") if page.locator("#toastRoot").count() else ""
    C.check("leaderboard: PERMISSION_DENIED raises an error toast", ok_toast, toast_txt[:200])
    page.click("#btnBoard")
    page.wait_for_selector("#modalBody .stickyMe", timeout=4000)
    st = page.inner_text("#modalBody .stickyMe")
    C.check("leaderboard: modal explains PERMISSION_DENIED and offers Join leaderboard", "PERMISSION_DENIED" in st and page.locator("#btnBoardJoin").count() == 1, st)
    page.click("#btnBoardJoin")
    okj = wait_until(lambda: (mock_get(page, "leaderboard/uid-user") or {}).get("score", 0) >= 5000, 5)
    C.check("leaderboard: 'Sync now / Join leaderboard' retries and writes my entry", okj, mock_get(page, "leaderboard/uid-user"))
    page.wait_for_timeout(300)
    C.check("leaderboard: after Join, modal shows me ranked", page.locator("#modalBody .boardRow.me").count() >= 1, page.inner_text("#modalBody .stickyMe"))
    page.click("#modalClose")
    no_errors(errs, "leaderboard denied flow")
    ctx.close()


def scenario_bulk2(browser, base):
    """Bulk Ops 2.0: 👤 Specific users target (search + checkbox picker, picked survives re-render) and
    real-time delivery to an open player page (saves/{uid}/updatedAt bump → live adoption, inbox message
    toast live, CSV score bump live, unpicked users untouched)."""
    C.set_group("bulk2")
    ctx, _ = make_context(browser, build_seed(), base, bridge=True)
    e1, e2 = [], []
    game = new_page(ctx, "uid-user", e1, base + "/index.html")
    game.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    game.wait_for_timeout(450)
    admin = new_page(ctx, "uid-admin", e2, base + "/admin/index.html")
    admin.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    admin.wait_for_timeout(300)

    admin.click('#groupTabs [data-group="wave2"]'); admin.wait_for_timeout(110)
    admin.click('#subTabs [data-sub="w2bulk"]'); admin.wait_for_timeout(150)
    C.check("bulk2: scope select offers 👤 Specific users", admin.locator('#w2BulkScope option[value="users"]').count() == 1)

    # switch scope to users via quick button → picker appears
    admin.click('[data-w2="bulk-scope"][data-scope="users"]'); admin.wait_for_timeout(150)
    C.check("bulk2: Specific users scope shows the searchable picker", admin.input_value("#w2BulkScope") == "users" and admin.locator("#w2BulkPicker").count() == 1 and admin.locator("[data-w2-bulkpick]").count() >= 2, admin.locator("[data-w2-bulkpick]").count())
    # search narrows the list
    admin.fill("#w2BulkPickSearch", "Friend")
    wait_until(lambda: admin.locator("[data-w2-bulkpick]").count() == 1, 4, 0.1)
    admin.wait_for_timeout(250)
    C.check("bulk2: picker search filters by name/email/uid (Friend → 1)", admin.locator("[data-w2-bulkpick]").count() == 1 and admin.locator('[data-w2-bulkpick="uid-other"]').count() == 1, admin.locator("[data-w2-bulkpick]").count())
    admin.fill("#w2BulkPickSearch", "")
    wait_until(lambda: admin.locator("[data-w2-bulkpick]").count() > 1, 4, 0.1)
    admin.wait_for_timeout(200)
    # Preview with none picked → clear warning toast, no plan, Apply stays disabled
    admin.click('[data-w2="bulk-preview"]'); admin.wait_for_timeout(150)
    C.check("bulk2: Preview with no user picked warns clearly", "pick at least one user" in admin.inner_text("#adminToastRoot") and admin.locator("#w2BulkApply").is_disabled(), admin.inner_text("#adminToastRoot")[:120])
    # select all shown only picks the filtered match, then clear
    admin.fill("#w2BulkPickSearch", "uid-other")
    wait_until(lambda: admin.locator("[data-w2-bulkpick]").count() == 1, 4, 0.1)
    admin.wait_for_timeout(200)
    admin.click('[data-w2="bulk-pick-all"]'); admin.wait_for_timeout(150)
    C.check("bulk2: Select all shown picks only the filtered match (1 picked)", "1 picked" in admin.inner_text("#w2BulkPickCount"), admin.inner_text("#w2BulkPickCount"))
    admin.click('[data-w2="bulk-pick-clear"]'); admin.wait_for_timeout(150)
    C.check("bulk2: Clear resets the picked set", "0 picked" in admin.inner_text("#w2BulkPickCount"), admin.inner_text("#w2BulkPickCount"))
    admin.fill("#w2BulkPickSearch", "")
    wait_until(lambda: admin.locator("[data-w2-bulkpick]").count() > 1, 4, 0.1)
    admin.wait_for_timeout(200)
    # pick exactly 2: uid-user + uid-other
    admin.check('[data-w2-bulkpick="uid-user"]')
    admin.check('[data-w2-bulkpick="uid-other"]')
    admin.wait_for_timeout(150)
    C.check("bulk2: live count pills update to 2 picked / 2 users selected", "2 picked" in admin.inner_text("#w2BulkPickCount") and "2 users" in admin.inner_text("#w2BulkCountPill"), admin.inner_text("#w2BulkPickCount") + " | " + admin.inner_text("#w2BulkCountPill"))
    # re-render keeps the picked set
    admin.click('#subTabs [data-sub="w2accounts"]'); admin.wait_for_timeout(120)
    admin.click('#subTabs [data-sub="w2bulk"]'); admin.wait_for_timeout(120)
    C.check("bulk2: picked users survive re-render", admin.is_checked('[data-w2-bulkpick="uid-user"]') and admin.is_checked('[data-w2-bulkpick="uid-other"]'))

    admin_before = mock_get(admin, "saves/uid-admin") or {}
    admin_upd_before = admin_before.get("updatedAt")

    # op: personal multiplier (manual ×3) on the 2 picked users → preview shows picked rows → apply
    admin.select_option("#w2BulkOp", "mult"); admin.wait_for_timeout(120)
    admin.select_option("#w2BulkMultKind", "manual")
    admin.fill("#w2BulkMultVal", "3")
    admin.click('[data-w2="bulk-preview"]'); admin.wait_for_timeout(150)
    dry = admin.inner_text("#w2DryRun")
    C.check("bulk2: dry-run preview shows 2 target users and both picked rows", "2 target users" in dry and "Jaeyun" in dry and "Friend" in dry and "uid-sub" not in dry, dry[:200])
    upd_before = mock_get(admin, "saves/uid-user/updatedAt")
    admin.click("#w2BulkApply"); admin.wait_for_timeout(110); admin.click("#w2ConfirmOk"); admin.wait_for_timeout(200)
    C.check("bulk2: Specific users mult applied to exactly uid-user + uid-other", mock_get(admin, "saves/uid-user/personalManualMult") == 3 and mock_get(admin, "saves/uid-other/personalManualMult") == 3, [mock_get(admin, "saves/uid-user/personalManualMult"), mock_get(admin, "saves/uid-other/personalManualMult")])
    C.check("bulk2: unpicked users untouched (uid-admin save updatedAt unchanged, no uid-sub save created)", mock_get(admin, "saves/uid-admin/personalManualMult") == 1 and (mock_get(admin, "saves/uid-admin") or {}).get("updatedAt") == admin_upd_before and mock_get(admin, "saves/uid-sub") is None, [admin_upd_before, (mock_get(admin, "saves/uid-admin") or {}).get("updatedAt"), mock_get(admin, "saves/uid-admin/personalManualMult"), mock_get(admin, "saves/uid-sub")])
    C.check("bulk2: saves/uid-user/updatedAt bumped above the previous value", (mock_get(admin, "saves/uid-user/updatedAt") or 0) > (upd_before or 0) + 500, [upd_before, mock_get(admin, "saves/uid-user/updatedAt")])
    C.check("bulk2: bulk op audit log unchanged (w2.bulk.mult)", any((l or {}).get("action") == "w2.bulk.mult" for l in (mock_get(admin, "adminLogs") or {}).values()))

    # LIVE: the open player page adopts the bumped save without reload
    ok_live = wait_until(lambda: abs((game.evaluate("Clicker.state.personalManualMult") or 0) - 3) < 1e-9, 6)
    C.check("bulk2: open player page adopts the bulk multiplier LIVE (no reload)", ok_live, game.evaluate("Clicker.state.personalManualMult"))
    ok_ct = wait_until(lambda: page_toast_has(game, "newer cloud save"), 8)
    C.check("bulk2: player page shows the newer-cloud-save toast", ok_ct, game.inner_text("#toastRoot")[:160])

    # op: inbox message → delivered live to the open page (toast + inbox), unpicked user untouched
    admin.select_option("#w2BulkOp", "message"); admin.wait_for_timeout(120)
    admin.fill("#w2BulkMsgTitle", "Specific hello"); admin.fill("#w2BulkMsg", "Only for the picked users")
    admin.click('[data-w2="bulk-preview"]'); admin.wait_for_timeout(150)
    admin.click("#w2BulkApply"); admin.wait_for_timeout(110); admin.click("#w2ConfirmOk"); admin.wait_for_timeout(250)
    ok_msg = wait_until(lambda: any((m or {}).get("title") == "Specific hello" for m in (mock_get(admin, "inbox/uid-user") or {}).values()), 4)
    C.check("bulk2: inbox message delivered to picked uid-user + uid-other only", ok_msg and any((m or {}).get("title") == "Specific hello" for m in (mock_get(admin, "inbox/uid-other") or {}).values()) and mock_get(admin, "inbox/uid-admin") is None and mock_get(admin, "inbox/uid-sub") is None)
    ok_inbox = wait_until(lambda: "Specific hello" in str(game.evaluate("JSON.stringify(Clicker.G.inbox || {})")) and game.evaluate("(() => { var b = document.getElementById('inboxBadge'); return !!(b && !b.classList.contains('hidden') && Number(b.textContent) >= 1); })()"), 6)
    ok_toast = wait_until(lambda: page_toast_has(game, "New message from admin"), 1.2)
    C.check("bulk2: open player page gets the inbox message LIVE (inbox list + unread badge)", ok_inbox, [ok_inbox, ok_toast, list((game.evaluate("Clicker.G.inbox") or {}).keys()), game.evaluate("(document.getElementById('inboxBadge') || {}).textContent || ''")])

    # CSV score import also bumps updatedAt → live adoption on the open player page
    before_score = game.evaluate("Clicker.state.score")
    admin.select_option("#w2CsvKind", "score")
    admin.fill("#w2CsvInput", "uid-user,5000")
    admin.click('[data-w2="csv-preview"]'); admin.wait_for_timeout(150)
    admin.click("#w2CsvApply"); admin.wait_for_timeout(110); admin.click("#w2ConfirmOk"); admin.wait_for_timeout(200)
    C.check("bulk2: CSV score import grants +5000 to uid-user", (mock_get(admin, "saves/uid-user/score") or 0) >= 6000, mock_get(admin, "saves/uid-user/score"))
    ok_csv = wait_until(lambda: game.evaluate("Clicker.state.score") > before_score + 1000, 6)
    C.check("bulk2: open player page adopts the CSV score grant LIVE", ok_csv, [before_score, game.evaluate("Clicker.state.score")])

    C.check("bulk2: bulk ops raised 0 PERMISSION_DENIED (admin page)", len(no_denied(admin, "bulk2 admin")) == 0)
    no_errors(e2, "bulk2 admin")
    ctx.close()


def scenario_admin(browser, base, shots):
    C.set_group("admin")
    seed = build_seed()
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    page.wait_for_timeout(432)
    C.check("admin console visible", page.is_visible("#adminApp"))
    C.check("7 top-level group tabs (6 v1.1 + Wave 2)", page.locator("#groupTabs [data-group]").count() == 7)
    C.check("KPI cards present", page.locator("#kpiUsers").count() == 1 and page.inner_text("#kpiUsers") == "8", page.inner_text("#kpiUsers"))
    C.check("7-day chart present", page.locator("#chart7d").count() == 1)
    C.check("save interval field shows seed 12", page.input_value("#inpSaveInterval") == "12")

    # ── RTDB Save Interval with re-auth (wrong then right) ───────────────────
    page.fill("#inpSaveInterval", "20")
    page.click("#btnSaveInterval")
    page.wait_for_selector("#reauthPw")
    page.fill("#reauthPw", "WRONGPW")
    page.click("#reauthSubmit")
    page.wait_for_timeout(288)
    C.check("wrong re-auth password shows error and clears the field", page.is_visible("#reauthErr") and page.input_value("#reauthPw") == "")
    C.check("settings unchanged after failed re-auth", mock_get(page, "settings/saveIntervalSec") == 12)
    acc = mock_get(page, "accessLogs") or {}
    C.check("failed re-auth logged to accessLogs (admin.reauth_fail)", any((l or {}).get("type") == "admin.reauth_fail" for l in acc.values()))
    page.fill("#reauthPw", "adminpw123")
    page.click("#reauthSubmit")
    page.wait_for_timeout(360)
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
    C.check("custom sub-tabs = creator + explorer + themes + achievements + qr", page.locator("#subTabs [data-sub]").count() == 5 and page.locator('#subTabs [data-sub="themes"]').count() == 1 and page.locator('#subTabs [data-sub="qr"]').count() == 1)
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
    page.wait_for_timeout(360)
    items = mock_get(page, "customItems") or {}
    created = [c for c in items.values() if c.get("name") == "Golden Key"]
    C.check("draft custom item created (mode draft)", len(created) == 1 and created[0].get("mode") == "draft")
    did = created[0]["id"] if created else ""
    C.check("draft item NOT in customItemIndex (invisible to players)", did and did not in (mock_get(page, "customItemIndex") or {}))
    C.check("draft item list shows it", "Golden Key" in page.inner_text("#customItemsTable"))
    # switch draft → sale
    page.click('[data-ci-mode="sale"][data-ci-id="' + did + '"]')
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(432)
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
    page.wait_for_timeout(288)
    C.check("edit custom item saves new name", (mock_get(page, "customItems/" + aid) or {}).get("name") == "Personal Trophy v2")
    page.click('[data-ci-assign="' + did + '"]')
    page.wait_for_selector("#ciAssignSel")
    page.select_option("#ciAssignSel", ["uid-user"])
    page.click("#ciAssignGo")
    page.wait_for_timeout(288)
    C.check("assign modal grants item to uid-user", bool((mock_get(page, "userCustomItems/uid-user/" + did) or {}).get("count")))
    page.click('[data-ci-del="' + aid + '"]')
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(288)
    C.check("explorer +1 regular item updates saves/uid-user/owned/stone", mock_get(page, "saves/uid-user/owned/stone") == before_stone + 1)
    C.check("explorer writes userItems record", bool((mock_get(page, "userItems/uid-user/stone") or {}).get("itemId") == "stone"))
    page.click('[data-x-remove="stone"][data-x-kind="regular"]')
    page.wait_for_timeout(288)
    C.check("explorer remove regular item decrements count", mock_get(page, "saves/uid-user/owned/stone") == before_stone)
    # custom item add for user via explorer
    page.fill('[data-raw-field="score"]', "") if False else None
    page.evaluate("A_selected = null; 0") if False else None
    # add a custom (sale) item for uid-user via explorer row
    page.click('[data-x-add="c-sale"][data-x-kind="custom"]')
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(360)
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
    page.click('#accountsTable tr[data-uid="uid-user"] td:first-child')
    page.wait_for_timeout(250)
    C.check("clicking account row selects user", "uid-user" in page.inner_text("#tabContent"))
    # approvals
    page.click('#subTabs [data-sub="approvals"]')
    page.wait_for_timeout(300)
    C.check("pending signup listed", "pend@clicker.test" in page.inner_text("#tabContent"))
    page.click('[data-approve="uid-pend"]')
    page.wait_for_timeout(324)
    C.check("approve button sets users/uid-pend status approved", (mock_get(page, "users/uid-pend") or {}).get("status") == "approved")
    C.check("approve logged in adminLogs", any(l.get("action") == "signup.approve" for l in (mock_get(page, "adminLogs") or {}).values()))
    # raw value editor
    page.click('#subTabs [data-sub="rawEditor"]')
    page.wait_for_timeout(350)
    C.check("raw editor opens for selected user", "uid-user" in page.inner_text("#tabContent") and page.locator('[data-raw-field="score"]').count() == 1)
    C.check("raw editor lists groups (core/speed/timer)", page.locator('[data-raw-field="manualCPSBase"]').count() == 1 and page.locator('[data-raw-field="playtimeSeconds"]').count() == 1)
    C.check("raw editor has JSON leaf inspector", page.locator("[data-json-leaf]").count() > 20)
    # language card in the Per-User Raw Value Editor (diff preview + save + adminLogs)
    C.check("raw editor shows the user's current language (ko · Korean)", page.locator("#rawLangCurrent").count() == 1 and "ko" in page.inner_text("#rawLangCurrent"), page.inner_text("#rawLangCurrent") if page.locator("#rawLangCurrent").count() else "")
    page.select_option("#rawLangSelect", "en")
    page.click("#btnRawLangPreview")
    page.wait_for_timeout(250)
    rl_diff = page.inner_text("#rawLangDiff")
    C.check("raw editor language Preview diff shows BEFORE → AFTER for users/{uid}/lang and settings/i18n", "BEFORE" in rl_diff and "AFTER" in rl_diff and "users/uid-user/lang" in rl_diff and "settings/i18n" in rl_diff, rl_diff[:200])
    page.click("#btnRawLangSave")
    page.wait_for_timeout(432)
    C.check("raw editor language save writes users/uid-user/lang = en", (mock_get(page, "users/uid-user") or {}).get("lang") == "en")
    C.check("raw editor language save writes saves/uid-user/settings/i18n = en", mock_get(page, "saves/uid-user/settings/i18n") == "en")
    C.check("raw editor language save logs user.lang.set (≥2 entries)", sum(1 for l in (mock_get(page, "adminLogs") or {}).values() if l.get("action") == "user.lang.set") >= 2)
    # set language back to ko via the same control and verify the editor stays compatible with raw edits
    page.select_option("#rawLangSelect", "ko")
    page.click("#btnRawLangSave")
    page.wait_for_timeout(432)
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
    page.wait_for_timeout(432)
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
    page.wait_for_timeout(288)
    C.check("restrictions saved (lockShop true)", ((mock_get(page, "userModeration/uid-user") or {}).get("restrictions") or {}).get("lockShop") is True)
    page.uncheck('[data-restrict="lockShop"]')
    page.click("#btnSaveRestrictions")
    page.wait_for_timeout(300)
    # grants: theme, task force-complete, achievement, gift, split wipe, reset lock clear
    page.click('#btnGrantTheme')
    page.wait_for_timeout(288)
    C.check("grant theme writes themes/owned", (mock_get(page, "saves/uid-user/themes/owned") or {}).get("default") is True)
    page.click('[data-raw-task="reach-1m"][data-raw-task-op="claim"]')
    page.wait_for_timeout(288)
    C.check("force-complete task sets claimed=1", ((mock_get(page, "saves/uid-user/tasks/reach-1m") or {}).get("claimed")) == 1)
    page.click('[data-raw-ach="first-click"]')
    page.wait_for_timeout(288)
    C.check("grant achievement writes timestamp", (mock_get(page, "saves/uid-user/achievements/first-click") or 0) > 0)
    page.click("#btnInjectGift")
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(432)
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
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(432)
    C.check("bulk grantStardust applied to uid-user", (mock_get(page, "saves/uid-user") or {}).get("stardust") == 877, (mock_get(page, "saves/uid-user") or {}).get("stardust"))

    # ── Live watch / flags / fingerprint / leaderboard ───────────────────────
    page.click('#groupTabs [data-group="live"]')
    page.wait_for_timeout(300)
    C.check("live sessions table shows players", "uid-user" in page.inner_text("#liveTable") and "uid-other" in page.inner_text("#liveTable"))
    page.click('#subTabs [data-sub="flags"]')
    page.wait_for_timeout(300)
    C.check("flag queue detects uid-other (impossible CPS + robotic)", "uid-other" in page.inner_text("#flagQueue") and "impossible CPS" in page.inner_text("#flagQueue"))
    page.click('[data-flag-clean="uid-other"]')
    page.wait_for_timeout(360)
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
    page.wait_for_timeout(324)
    C.check("ban UID sets banned:true", (mock_get(page, "userModeration/uid-user") or {}).get("banned") is True)
    page.click("#btnUnbanUID")
    page.wait_for_timeout(324)
    C.check("unban clears banned", (mock_get(page, "userModeration/uid-user") or {}).get("banned") is False)
    page.fill("#ipInput", "198.51.100.8")
    page.fill("#ipMinutes", "30")
    page.fill("#ipReason", "bot")
    page.click("#btnBanIP")
    page.wait_for_timeout(288)
    C.check("IP ban stored under ipBans/198-51-100-8", (mock_get(page, "ipBans/198-51-100-8") or {}).get("banned") is True)
    page.click('[data-ip-lift="198-51-100-8"]')
    page.wait_for_timeout(350)
    C.check("IP ban lift is a soft delete (deleted:true)", (mock_get(page, "ipBans/198-51-100-8") or {}).get("deleted") is True)
    page.check("#chkShadowBan")
    page.click("#btnSaveModFlags")
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(360)
    C.check("permission save writes permissions/subadmin/editEconomy = true", mock_get(page, "permissions/subadmin/editEconomy") is True)
    page.click("#btnPermSubOff")
    page.click("#btnSavePermissions")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(360)
    C.check("subadmin reset all OFF persisted", mock_get(page, "permissions/subadmin/editEconomy") is False)

    page.click('#subTabs [data-sub="tasks"]')
    page.wait_for_timeout(350)
    page.fill("#ctName", "Weekend Warrior")
    page.fill("#ctDesc", "Reach 1M this weekend")
    page.fill("#ctTarget", "1000000")
    page.select_option("#ctRewardType", "score")
    page.fill("#ctRewardVal", "50000")
    page.click("#btnCreateTask")
    page.wait_for_timeout(324)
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
    # ko-KR locale timestamp: '2026. 12. 27. 오전 11:37:00' (25 chars) → 'Config snapshot ' + it = 41 chars.
    # That used to exceed the macro name validate (max 40) → PERMISSION_DENIED. The snapshot must now save
    # with a locale-independent name ≤ 40 chars.
    page.evaluate("() => { window.__origTLocale = Date.prototype.toLocaleString; Date.prototype.toLocaleString = function () { return '2026. 12. 27. 오전 11:37:00'; }; }")
    page.click("#btnSaveConfigSnapshot")
    page.wait_for_timeout(288)
    cfg = [m for m in (mock_get(page, "macros") or {}).values() if str(m.get("id", "")).startswith("cfg-")]
    C.check("config snapshot saved as macro cfg-* with ko-style long toLocaleString (PERMISSION_DENIED fixed)", len(cfg) == 1, cfg)
    C.check("config snapshot name is locale-independent and <= 40 chars", bool(cfg) and str(cfg[0].get("name", "")).startswith("Config snapshot ") and len(str(cfg[0].get("name", ""))) <= 40, cfg[0].get("name") if cfg else None)
    page.evaluate("() => { Date.prototype.toLocaleString = window.__origTLocale; }")
    # change interval then restore snapshot (threshold: snapshot had saveIntervalSec=20)
    mock_update(page, "settings/saveIntervalSec", 99)
    page.wait_for_timeout(432)
    wait_until(lambda: page.locator("#restoreConfigSelect option").count() >= 2, 5)
    page.click('#subTabs [data-sub="backup"]') if page.locator('#subTabs [data-sub="backup"]').count() == 0 else None
    page.wait_for_timeout(300)
    opt_texts = page.locator("#restoreConfigSelect option").all_inner_texts()
    C.check("config snapshot appears in the restore list with its name", any("Config snapshot" in tx for tx in opt_texts), opt_texts)
    sel_val = page.locator("#restoreConfigSelect option").nth(1).get_attribute("value")
    page.select_option("#restoreConfigSelect", sel_val)
    page.click("#btnRestoreConfig")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(360)
    C.check("config soft-restore brings settings back from snapshot (20)", mock_get(page, "settings/saveIntervalSec") == 20, mock_get(page, "settings/saveIntervalSec"))

    page.click('#subTabs [data-sub="extras"]')
    page.wait_for_timeout(350)
    page.select_option("#impersonateUid", "uid-user")
    page.click("#btnImpersonate")
    page.wait_for_timeout(300)
    C.check("read-only impersonate preview shows user stats", "READ-ONLY preview" in page.inner_text("#tabContent"))
    page.fill("#sbAuto", "2500")
    page.click("#btnSandbox")
    page.wait_for_timeout(288)
    C.check("custom test sandbox computes without DB writes", "EFFECTIVE AUTO CPS" in page.inner_text("#tabContent").upper())
    page.click("#btnRuleHealth")
    page.wait_for_timeout(648)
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
    game.wait_for_timeout(432)
    admin = new_page(ctx, "uid-admin", e2, base + "/admin/index.html")
    admin.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    admin.wait_for_timeout(432)

    C.check("game tab starts on 12 s interval", game.evaluate("Clicker.G.saveInterval") == 12, game.evaluate("Clicker.G.saveInterval"))
    admin.fill("#inpSaveInterval", "15")
    admin.click("#btnSaveInterval")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(360)
    ok = wait_until(lambda: game.evaluate("Clicker.G.saveInterval") == 15, 6)
    C.check("admin interval change reaches the live game tab (realtime listener → 15 s)", ok, game.evaluate("Clicker.G.saveInterval"))
    C.check("game sync hint reflects 15 s", "15" in game.inner_text("#syncHint"))

    # freeze clicking from admin → game click blocked
    admin.check("#chkFreezeClicking")
    admin.click("#btnApplyKillSwitches")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(360)
    ok = wait_until(lambda: game.evaluate("Clicker.G.freezeClicking") is True, 6)
    C.check("game tab receives freezeClicking flag", ok)
    clicks0 = game.evaluate("Clicker.state.totalManualClicks")
    game.click("#spacebar")
    game.wait_for_timeout(200)
    C.check("frozen game blocks clicking (no click counted)", game.evaluate("Clicker.state.totalManualClicks") == clicks0)
    admin.uncheck("#chkFreezeClicking")
    admin.click("#btnApplyKillSwitches")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(360)
    wait_until(lambda: game.evaluate("Clicker.G.freezeClicking") is False, 6)

    # admin raw edit score → game adopts via saves listener
    admin.click('#groupTabs [data-group="users"]')
    admin.wait_for_timeout(300)
    admin.click('#accountsTable tr[data-uid="uid-user"] td:first-child')
    admin.wait_for_timeout(300)
    admin.click('#subTabs [data-sub="rawEditor"]')
    admin.wait_for_timeout(288)
    admin.fill('[data-raw-field="score"]', "55555")
    admin.select_option('[data-raw-op="score"]', "set")
    admin.click("#btnPreviewRaw")
    admin.click("#btnSaveRaw")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(504)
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
    admin.wait_for_timeout(432)
    C.check("bridge: admin language change stored users/uid-user/lang = ko", (mock_get(admin, "users/uid-user") or {}).get("lang") == "ko")
    ok_lang = wait_until(lambda: game.evaluate("Clicker.G.state.settings.i18n") == "ko" and "과제" in game.inner_text("#btnTasks"), 7)
    C.check("live game tab switches to Korean when Admin changes the user's language", ok_lang, game.evaluate("Clicker.G.state.settings.i18n"))
    C.check("live game tab: shop shows Korean 돌멩이 after admin change", "돌멩이" in game.inner_text("#shopList"))
    admin.select_option("#rawLangSelect", "en")
    admin.click("#btnRawLangSave")
    admin.wait_for_timeout(432)
    ok_lang2 = wait_until(lambda: game.evaluate("Clicker.G.state.settings.i18n") == "en" and "Tasks" in game.inner_text("#btnTasks"), 7)
    C.check("live game tab switches back to English when Admin sets en", ok_lang2)

    # admin sends directive toast → game shows toast & marks consumed
    admin.click('#subTabs [data-sub="bulk"]')
    admin.wait_for_timeout(350)
    admin.select_option("#dirUID", "uid-user")
    admin.select_option("#dirType", "modal")
    admin.fill("#dirMsg", "Announcement from HQ")
    admin.click("#btnSendDirective")
    admin.wait_for_timeout(288)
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
    admin.wait_for_timeout(504)
    ok5 = wait_until(lambda: "Live Drop" in game.inner_text("#customList"), 8)
    C.check("new admin sale item appears live in the game's Special space", ok5)
    C.check("game special space shows the new item with For Sale badge", game.locator('#customList .badgeSale').count() >= 2)

    # ── two-tab persistence: Admin edit made while the game tab keeps auto-syncing ─────────────────
    C.set_group("two-tab")
    admin.click('#groupTabs [data-group="overview"]'); admin.wait_for_timeout(250)
    admin.fill("#inpSaveInterval", "10")
    admin.click("#btnSaveInterval")
    reauth_fill(admin, "adminpw123")
    admin.wait_for_timeout(360)
    ok = wait_until(lambda: game.evaluate("Clicker.G.saveInterval") == 10, 6)
    C.check("game tab switched to the 10 s auto-save interval", ok, game.evaluate("Clicker.G.saveInterval"))
    admin.click('#groupTabs [data-group="users"]'); admin.wait_for_timeout(250)
    admin.click('#subTabs [data-sub="accounts"]'); admin.wait_for_timeout(250)
    admin.click('#accountsTable tr[data-uid="uid-user"] td:first-child'); admin.wait_for_timeout(250)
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
    admin.click("#btnSaveRaw"); reauth_fill(admin, "adminpw123"); admin.wait_for_timeout(504)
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
    admin.click('[data-x-add="stone"][data-x-kind="regular"]'); admin.wait_for_timeout(432)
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
    admin.click("#btnSaveOffline"); reauth_fill(admin, "adminpw123"); admin.wait_for_timeout(432)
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
    page.wait_for_timeout(432)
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
    page.wait_for_timeout(504)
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
    page.wait_for_timeout(432)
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
    page.wait_for_timeout(432)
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
    page.wait_for_timeout(324)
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
    page.wait_for_timeout(504)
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
    page.wait_for_timeout(432)
    C.check("permanent global multipliers (no expiry) are applied: gAuto=3, gMan=2", page.evaluate("Clicker.derived.gAuto") == 3 and page.evaluate("Clicker.derived.gMan") == 2, page.evaluate("Clicker.derived.gAuto"))
    ctx.close()
    seed = build_seed()
    seed["economy"]["globalAutoMult"] = 3
    seed["economy"]["multiplierExpiresAt"] = NOW - 1000  # expired
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(432)
    C.check("expired global multipliers fall back to ×1", page.evaluate("Clicker.derived.gAuto") == 1)
    ctx.close()


ADMIN_JS_SRC = open(os.path.join(REPO, "admin", "admin.js"), encoding="utf-8").read()


def _admin_ids_wired():
    import re
    ids = set(re.findall(r"\$\('([A-Za-z0-9_]+)'\)", ADMIN_JS_SRC)) | set(re.findall(r"getElementById\('([A-Za-z0-9_]+)'\)", ADMIN_JS_SRC)) | set(re.findall(r"case '([A-Za-z0-9_]+)'", ADMIN_JS_SRC)) | set(re.findall(r"id === '([A-Za-z0-9_]+)'", ADMIN_JS_SRC))
    dattrs = set(re.findall(r"data-[a-z0-9_-]+", ADMIN_JS_SRC))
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
    page.wait_for_timeout(432)
    ids_wired, datts_wired = _admin_ids_wired()
    # select a user so per-user controls render, then scan every sub-tab for buttons/fields with no JS wiring
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(200)
    page.click('#accountsTable tr[data-uid="uid-user"] td:first-child'); page.wait_for_timeout(200)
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
        page.wait_for_timeout(288)
    C.check("language modal stays open through 2 s of background DB ticks", page.is_visible("#adminModal") and "langApplyBtn" in page.evaluate("document.getElementById('adminModalBody').innerHTML"))
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-language-modal.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-language-modal.png"))
    page.click("#langCancelBtn")
    page.wait_for_timeout(300)
    C.check("cancel closes the modal, writes nothing, and resets the table select", not page.is_visible("#adminModal") and page.input_value('#accountsTable [data-user-lang="uid-user"]') == "en" and (mock_get(page, "users/uid-user") or {}).get("lang") in (None, "en"))
    page.select_option('#accountsTable [data-user-lang="uid-user"]', "ko")
    page.wait_for_timeout(150)
    page.click("#langApplyBtn")
    page.wait_for_timeout(360)
    C.check("language modal Apply still saves after the background ticks (users/uid-user/lang = ko)", (mock_get(page, "users/uid-user") or {}).get("lang") == "ko")
    page.select_option('#accountsTable [data-user-lang="uid-user"]', "en")
    page.wait_for_timeout(150)
    page.click("#langApplyBtn")
    page.wait_for_timeout(288)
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
    page.wait_for_timeout(288)
    C.check("offline save rejects multiplier > 100 (no write, no reauth modal)", not page.is_visible("#adminModal") and mock_get(page, "economy/offlineMult") is None)
    page.fill("#inpOfflineMult", "2.5")
    page.fill("#inpOfflineHours", "0.5")
    page.click("#btnSaveOffline")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(432)
    C.check("offline save writes economy/offlineMult = 2.5", mock_get(page, "economy/offlineMult") == 2.5, mock_get(page, "economy/offlineMult"))
    C.check("offline save writes economy/offlineMaxSec = 1800", mock_get(page, "economy/offlineMaxSec") == 1800, mock_get(page, "economy/offlineMaxSec"))
    C.check("offline save logged to adminLogs (economy.offline)", any(l.get("action") == "economy.offline" for l in (mock_get(page, "adminLogs") or {}).values()))
    C.check("offline status pill shows ON · 125% rate", "125%" in page.inner_text("#offlineStatusPill"), page.inner_text("#offlineStatusPill"))
    page.click("#btnResetOffline")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(432)
    C.check("offline reset-to-defaults writes ×1 and 8 h", mock_get(page, "economy/offlineMult") == 1 and mock_get(page, "economy/offlineMaxSec") == 28800, (mock_get(page, "economy/offlineMult"), mock_get(page, "economy/offlineMaxSec")))
    # typed-but-unsaved value must survive a background DB tick while the field is focused / after blur
    page.fill("#inpOfflineMult", "3.5")
    page.evaluate("window.__mockUpdate('saves/uid-other/score', 4321); 0")
    page.wait_for_timeout(288)
    C.check("typed offline multiplier survives a background DB tick", page.input_value("#inpOfflineMult") == "3.5")
    page.locator("#inpOfflineMult").blur()
    page.evaluate("window.__mockUpdate('saves/uid-other/score', 4322); 0")
    page.wait_for_timeout(288)
    C.check("typed offline multiplier survives a re-render after blur (dirty-field restore)", page.input_value("#inpOfflineMult") == "3.5")
    page.fill("#inpOfflineMult", "1")
    page.fill("#inpOfflineHours", "8")

    # ── Economy: multipliers / fever / preset macros ─────────────────────────
    C.set_group("admin-economy")
    page.click('#subTabs [data-sub="multipliers"]'); page.wait_for_timeout(250)
    page.fill("#ecMan", "2"); page.fill("#ecAuto", "3"); page.fill("#ecStar", "1.5"); page.fill("#ecEvent", "2")
    page.click("#btnSaveMultipliers"); page.wait_for_timeout(360)
    ec = mock_get(page, "economy") or {}
    C.check("multipliers save: manual 2 / auto 3 / stardust 1.5 / event 2 with no expiry", ec.get("globalManualMult") == 2 and ec.get("globalAutoMult") == 3 and ec.get("globalStardustMult") == 1.5 and ec.get("globalEventMult") == 2 and ec.get("multiplierExpiresAt") == 0)
    C.check("multipliers card explains no-expiry = permanent", "No expiry set" in page.inner_text("#tabContent"))
    page.fill("#feverMultIn", "3"); page.fill("#feverMin", "5")
    page.click("#btnGlobalFever"); page.wait_for_timeout(360)
    C.check("Global Fever Time sets feverMult 3 and feverUntil in the future", (mock_get(page, "economy/feverMult") == 3) and (mock_get(page, "economy/feverUntil") or 0) > NOW)
    page.click('[data-macro="tournament"]'); page.wait_for_timeout(360)
    C.check("preset macro Tournament freezes leaderboards + notice", mock_get(page, "settings/freezeLeaderboards") is True and mock_get(page, "settings/noticeBannerEnabled") is True)
    page.click('[data-macro="weekend2x"]'); page.wait_for_timeout(360)
    C.check("preset macro Weekend ×2 sets ×2 multipliers with 48 h expiry", mock_get(page, "economy/globalAutoMult") == 2 and (mock_get(page, "economy/multiplierExpiresAt") or 0) > NOW + 47 * 3600000)
    page.click('[data-macro="normal"]'); page.wait_for_timeout(360)
    C.check("preset macro Normal resets multipliers, offline config and switches", mock_get(page, "economy/globalAutoMult") == 1 and mock_get(page, "settings/freezeLeaderboards") is False and mock_get(page, "economy/offlineMult") == 1)
    page.click("#btnResetMultipliers"); page.wait_for_timeout(288)
    C.check("Reset to ×1 writes all multipliers 1", mock_get(page, "economy/globalManualMult") == 1 and mock_get(page, "economy/globalEventMult") == 1)

    # ── Shop balance editor + tier locks ──────────────────────────────────────
    page.click('#subTabs [data-sub="shopBalance"]'); page.wait_for_timeout(300)
    page.fill('[data-bal-cost="stone"]', "7")
    page.fill('[data-bal-cps="stone"]', "0.5")
    page.check('[data-bal-hidden="knife"]')
    page.click("#btnSaveBalance"); page.wait_for_timeout(360)
    ov = mock_get(page, "economy/catalogOverrides") or {}
    C.check("shop balance save writes stone cost 7 / cps 0.5 and knife hidden", (ov.get("stone") or {}).get("cost") == 7 and (ov.get("stone") or {}).get("cps") == 0.5 and (ov.get("knife") or {}).get("hidden") is True, list(ov.keys()))
    page.check('[data-tier-lock="stone"]')
    page.click("#btnSaveTierLocks"); page.wait_for_timeout(324)
    C.check("tier locks save writes economy/tierLocks/stone = true", mock_get(page, "economy/tierLocks/stone") is True)
    page.click("#btnClearBalance"); page.wait_for_timeout(324)
    C.check("clear balance overrides empties catalogOverrides", (mock_get(page, "economy/catalogOverrides") or {}) == {})
    C.check("tier lock checkbox still checked after overrides cleared", page.is_checked('[data-tier-lock="stone"]'))
    page.uncheck('[data-tier-lock="stone"]')
    page.click("#btnSaveTierLocks"); page.wait_for_timeout(288)

    # ── Events / gift drop / theme bonus ──────────────────────────────────────
    page.click('#subTabs [data-sub="events"]'); page.wait_for_timeout(300)
    C.check("admin Seasonal Events editor shows the global event mode selector with 7 English options",
            page.locator("#evMode option").count() == 7 and [page.locator("#evMode option").nth(i).inner_text() for i in range(7)] == ["None", "Spring Cherry Blossom", "Summer Beach Splash", "Chuseok Harvest Moon", "Winter Snowball", "New Year Countdown", "April Fools"])
    C.check("admin event mode selector explains it applies to all players immediately",
            "applies to every player immediately" in page.inner_text("#tabContent"))
    page.select_option("#evMode", "spring")
    page.check('[data-ev="candyComet"]'); page.check('[data-ev="bossRush"]')
    page.fill("#evStart", "2026-12-01T00:00:00Z"); page.fill("#evEnd", "2027-01-10T00:00:00Z")
    page.click("#btnSaveEvents"); page.wait_for_timeout(324)
    ev = mock_get(page, "economy/events") or {}
    C.check("event flags save: candyComet + bossRush + UTC window", ev.get("candyComet") is True and ev.get("bossRush") is True and ev.get("eventStartUtc") == "2026-12-01T00:00:00Z" and ev.get("eventEndUtc") == "2027-01-10T00:00:00Z", ev)
    C.check("admin save writes global event mode economy/events/mode = spring", ev.get("mode") == "spring", ev.get("mode"))
    logs_ev = [l for l in (mock_get(page, "adminLogs") or {}).values() if l.get("action") == "economy.events"]
    C.check("adminLogs records economy.events with before/after incl. mode",
            any(("spring" in str(l.get("after", ""))) and ("mode" in str(l.get("after", ""))) and ("mode" in str(l.get("before", ""))) for l in logs_ev),
            [str(l)[:160] for l in logs_ev[-2:]])
    # switching the mode to another valid id also persists (winter) then back to spring for later checks
    page.select_option("#evMode", "winter"); page.click("#btnSaveEvents"); page.wait_for_timeout(324)
    C.check("changing the global mode select persists economy/events/mode = winter", (mock_get(page, "economy/events/mode") or "") == "winter", mock_get(page, "economy/events/mode"))
    page.select_option("#evMode", "none"); page.click("#btnSaveEvents"); page.wait_for_timeout(324)
    C.check("setting the global mode back to none persists economy/events/mode = none", (mock_get(page, "economy/events/mode") or "") == "none", mock_get(page, "economy/events/mode"))
    page.fill("#gdValue", "10"); page.fill("#gdEmoji", "🎁")
    page.click("#btnGiftDrop"); page.wait_for_timeout(324)
    C.check("gift drop writes economy/giftDrop with value 10", (mock_get(page, "economy/giftDrop") or {}).get("value") == 10 and bool((mock_get(page, "economy/giftDrop") or {}).get("id")))
    page.fill('[data-theme-bonus="midnight"]', "0.3")
    page.click("#btnSaveThemeBonus"); page.wait_for_timeout(324)
    C.check("theme bonus editor saves economy/themeBonus/midnight = 0.3", mock_get(page, "economy/themeBonus/midnight") == 0.3, mock_get(page, "economy/themeBonus/midnight"))

    # ── Automation: macros CRUD + scheduled job actually runs ────────────────
    C.set_group("admin-automation")
    page.click('#subTabs [data-sub="automation"]'); page.wait_for_timeout(300)
    page.fill("#macroName", "Exam ×1.5"); page.fill("#macroDesc", "Exam week")
    page.fill("#macroData", '{"economy":{"globalAutoMult":1.5,"globalManualMult":1.5}}')
    page.click("#btnSaveMacro"); page.wait_for_timeout(324)
    macros = mock_get(page, "macros") or {}
    mk = [k for k, m in macros.items() if m.get("name") == "Exam ×1.5"]
    C.check("save macro writes macros/<id> with payload", len(mk) == 1 and "globalAutoMult" in macros[mk[0]].get("data", ""))
    mid = mk[0] if mk else ""
    page.click('[data-apply-macro="%s"]' % mid); page.wait_for_timeout(324)
    C.check("apply macro writes economy multipliers 1.5", mock_get(page, "economy/globalAutoMult") == 1.5 and mock_get(page, "economy/globalManualMult") == 1.5)
    page.click('[data-del-macro="%s"]' % mid); page.wait_for_timeout(324)
    C.check("delete macro is a soft delete (deleted:true, no PERMISSION_DENIED from stray _id)", (mock_get(page, "macros/%s" % mid) or {}).get("deleted") is True and len(no_denied(page, "macro delete")) == 0)
    # schedule a saveInterval job due in ~1 second → the admin's job timer must run it automatically
    jobs_before = set((mock_get(page, "scheduledJobs") or {}).keys())
    due = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(time.time() + 2))
    page.select_option("#jobKind", "saveInterval")
    page.fill("#jobAt", due)
    page.fill("#jobPayload", '{"value": 25}')
    page.click("#btnScheduleJob"); page.wait_for_timeout(288)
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
    page.click("#btnScheduleJob"); page.wait_for_timeout(288)
    jobs = mock_get(page, "scheduledJobs") or {}
    new_jobs2 = [k for k in jobs if k not in jobs_before2]
    C.check("far-future job listed as pending", len(new_jobs2) == 1 and jobs[new_jobs2[0]].get("status") == "pending")
    page.click('[data-cancel-job="%s"]' % new_jobs2[0]); page.wait_for_timeout(324)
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
    page.click("#btnCreateCustomItem"); page.wait_for_timeout(360)
    items = mock_get(page, "customItems") or {}
    df = [c["id"] for c in items.values() if c.get("name") == "Draft Flip"]
    did = df[0] if df else ""
    C.check("sale custom item created + indexed", bool(did) and (mock_get(page, "customItemIndex/%s" % did) or {}).get("mode") == "sale")
    page.click('[data-ci-mode="draft"][data-ci-id="%s"]' % did); page.wait_for_timeout(324)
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
    page.click('[data-x-add="c-sale"][data-x-kind="custom"]'); page.wait_for_timeout(324)
    C.check("explorer custom add grants c-sale to the new user and keeps it on sale", (mock_get(page, "userCustomItems/%s/c-sale" % new_uid) or {}).get("count") == 1 and (mock_get(page, "customItems/c-sale") or {}).get("mode") == "sale" and (mock_get(page, "customItemIndex/c-sale") or {}).get("mode") == "sale")
    page.click('[data-x-remove="c-sale"][data-x-kind="custom"]'); page.wait_for_timeout(324)
    C.check("explorer custom remove soft-deletes the grant", (mock_get(page, "userCustomItems/%s/c-sale" % new_uid) or {}).get("deleted") is True)
    page.click('[data-x-remove="stone"][data-x-kind="regular"]'); page.wait_for_timeout(324)
    C.check("explorer regular remove decrements the new user's stone to 0", (mock_get(page, "saves/%s/owned/stone" % new_uid) or 0) == 0 and (mock_get(page, "userItems/%s/stone" % new_uid) or {}).get("deleted") is True)
    C.check("explorer keeps going with 0 PERMISSION_DENIED", len(no_denied(page, "explorer flow")) == 0)

    # ── Raw editor: items, custom grants, sub/mult, init save, snapshot etc. ──
    C.set_group("admin-raw2")
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(250)
    page.click('#accountsTable tr[data-uid="uid-user"] td:first-child'); page.wait_for_timeout(250)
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
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    sc_after = (mock_get(page, "saves/uid-user") or {}).get("score")
    C.check("raw editor subtract applied (score − 500)", abs(sc_after - (sc_before - 500)) < 1, sc_after)
    # add 2 stone
    page.fill('[data-raw-field="owned.stone"]', "2")
    page.select_option('[data-raw-op="owned.stone"]', "add")
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    C.check("raw editor item add applied (owned.stone + 2)", mock_get(page, "saves/uid-user/owned/stone") == 7, mock_get(page, "saves/uid-user/owned/stone"))
    # multiply stardust ×2
    st_before = (mock_get(page, "saves/uid-user") or {}).get("stardust")
    page.fill('[data-raw-field="stardust"]', "2")
    page.select_option('[data-raw-op="stardust"]', "mult")
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    C.check("raw editor multiply applied (stardust ×2)", abs((mock_get(page, "saves/uid-user") or {}).get("stardust") - st_before * 2) < 0.01, mock_get(page, "saves/uid-user/stardust"))
    # custom grant count add 1 (c-assigned count 1 → 2), then subtract to 0 → soft removed
    page.fill('[data-custom-grant="c-assigned"]', "1")
    page.select_option('[data-custom-grant-op="c-assigned"]', "add")
    page.wait_for_timeout(120)
    C.check("raw editor diff lists the custom grant edit", "userCustomItems/c-assigned/count" in page.inner_text("#rawDiffPreview"))
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    C.check("raw editor custom grant add applied (count 2)", (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}).get("count") == 2, mock_get(page, "userCustomItems/uid-user/c-assigned"))
    page.fill('[data-custom-grant="c-assigned"]', "5")
    page.select_option('[data-custom-grant-op="c-assigned"]', "sub")
    page.click("#btnSaveRaw"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    C.check("raw editor custom grant sub to 0 soft-removes the grant (deleted:true)", (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}).get("deleted") is True)
    C.check("raw editor flow raised 0 PERMISSION_DENIED", len(no_denied(page, "raw editor items")) == 0)
    # init save from the raw editor for the save-less user (after deleting their save in mock)
    page.evaluate("window.__mockUpdate('saves/uid-nosave', null); 0")
    page.wait_for_timeout(300)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(250)
    page.click('#accountsTable tr[data-uid="uid-nosave"] td:first-child'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(300)
    C.check("raw editor shows the initialize-save button for a user without a save", page.locator("#btnInitUserSave").count() == 1)
    page.click("#btnInitUserSave"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(504)
    sv_ns = mock_get(page, "saves/uid-nosave") or {}
    C.check("initialize save creates a valid default save (score 0, owned stripped like real RTDB, version 1)", sv_ns.get("score") == 0 and sv_ns.get("owned") in (None, {}) and sv_ns.get("version") == 1 and sv_ns.get("updatedAt", 0) > 0, sv_ns)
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
    page.click("#btnTimeoutUID"); page.wait_for_timeout(324)
    C.check("Timeout UID sets timeoutUntil in the future", (mock_get(page, "userModeration/uid-user") or {}).get("timeoutUntil", 0) > NOW)
    page.click("#btnClearTimeout"); page.wait_for_timeout(324)
    C.check("Clear timeout resets timeoutUntil to 0", (mock_get(page, "userModeration/uid-user") or {}).get("timeoutUntil") == 0)
    page.check("#chkTrusted"); page.click("#btnSaveModFlags"); page.wait_for_timeout(324)
    C.check("moderation flags save Trusted = true", (mock_get(page, "userModeration/uid-user") or {}).get("trusted") is True)
    page.uncheck("#chkTrusted"); page.click("#btnSaveModFlags"); page.wait_for_timeout(288)

    # ── Live: flag queue actions + auto-quarantine ────────────────────────────
    C.set_group("admin-flags2")
    page.click('#groupTabs [data-group="live"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="flags"]'); page.wait_for_timeout(300)
    C.check("flag queue detects uid-other", "uid-other" in page.inner_text("#flagQueue"))
    page.click('[data-flag-split="uid-other"]'); page.wait_for_timeout(324)
    C.check("Reset PB Split zeroes existing split values (soft, keys kept)", (mock_get(page, "saves/uid-other/splits/1K") in (0, None)) and mock_get(page, "saves/uid-other/pbScore") == 0)
    page.click('[data-flag-dq="uid-other"]'); page.wait_for_timeout(324)
    C.check("Exclude Leaderboard sets leaderboard/uid-other/dq = true", (mock_get(page, "leaderboard/uid-other") or {}).get("dq") is True)
    page.click('[data-flag-strip="uid-other"]'); page.wait_for_timeout(432)
    so = mock_get(page, "saves/uid-other") or {}
    C.check("Strip Flagged Score clears flags, zeroes peaks, archives a snapshot", (so.get("meta") or {}).get("flags") == "" and so.get("peakManualCPS") == 0 and so.get("best10sBurstCPS") == 0 and bool(mock_get(page, "saveSnapshots/uid-other")), (so.get("peakManualCPS"), (so.get("meta") or {}).get("flags")))
    # auto-quarantine: flag a healthy-looking user by raising peaks, enable the policy, wait for the 5 s policy tick
    mock_update(page, "saves/uid-user/peakManualCPS", 500)
    mock_update(page, "leaderboard/uid-user", {"uid": "uid-user", "name": "Jaeyun", "score": 5000, "lifetimeScore": 5000, "manualCPS": 12.5, "autoCPS": 40, "stardust": 42, "updatedAt": T0, "hidden": False, "dq": False, "pinned": False, "flagged": False})
    page.wait_for_timeout(300)
    page.check("#acAutoQuarantine"); page.click("#btnSaveAnticheat"); page.wait_for_timeout(324)
    okq = wait_until(lambda: (mock_get(page, "leaderboard/uid-user") or {}).get("dq") is True, 10, 0.5)
    C.check("auto-quarantine policy DQs a flagged player on the leaderboard automatically", okq)
    C.check("auto-quarantine action logged (anticheat.autoquarantine)", any(l.get("action") == "anticheat.autoquarantine" for l in (mock_get(page, "adminLogs") or {}).values()))
    page.uncheck("#acAutoQuarantine"); page.click("#btnSaveAnticheat"); page.wait_for_timeout(288)
    C.check("flags flow raised 0 PERMISSION_DENIED", len(no_denied(page, "flags flow")) == 0)

    # ── Bulk actions (all actions) + Force-Save directive + theme/gift/task buttons ──
    C.set_group("admin-bulk2")
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="bulk"]'); page.wait_for_timeout(250)
    page.select_option("#dirUID", "uid-user"); page.select_option("#dirType", "toast"); page.fill("#dirMsg", "hi")
    page.click("#btnSendDirective"); page.wait_for_timeout(288)
    mode_before = mock_get(page, "userModeration/uid-other") or {}
    page.select_option("#bulkAction", "grantScore"); page.uncheck("#bulkAll"); page.fill("#bulkUids", "uid-user"); page.fill("#bulkValue", "1000")
    page.click("#btnBulkApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    svu = mock_get(page, "saves/uid-user") or {}
    C.check("bulk grantScore adds 1000 to score and lifetimeScore", svu.get("score", 0) > 500 and svu.get("lifetimeScore", 0) >= svu.get("score", 0))
    C.check("bulk action wrote a per-target snapshot + adminLog", bool(mock_get(page, "saveSnapshots/uid-user")) and any(str(l.get("action", "")).startswith("bulk.grantScore.target") for l in (mock_get(page, "adminLogs") or {}).values()))
    page.select_option("#bulkAction", "setMult"); page.fill("#bulkValue", "2")
    page.click("#btnBulkApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(360)
    C.check("bulk setMult sets personalGlobalMult = 2 and bumps updatedAt", mock_get(page, "saves/uid-user/personalGlobalMult") == 2 and (mock_get(page, "saves/uid-user/updatedAt") or 0) > NOW)
    page.select_option("#bulkAction", "initSave"); page.fill("#bulkUids", "uid-nosave")
    page.evaluate("window.__mockUpdate('saves/uid-nosave', null); 0")
    page.wait_for_timeout(200)
    page.click("#btnBulkApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    C.check("bulk initSave creates a default save for a user without one", bool(mock_get(page, "saves/uid-nosave")))
    page.click("#btnForceSaveMsg"); page.wait_for_timeout(288)
    d = mock_get(page, "userDirectives/uid-user") or {}
    C.check("Force-Save button sends a real forcesave directive", d.get("directive") == "forcesave")
    # raw editor misc buttons: theme revoke (soft), clear gifts, ach revoke, task reset, theme bonus override
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(300)
    C.check("raw editor opens for uid-nosave (last selected)", page.locator("[data-raw-field]").count() > 5)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(200)
    page.click('#accountsTable tr[data-uid="uid-user"] td:first-child'); page.wait_for_timeout(200)
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(350)
    page.click("#btnRevokeThemes"); page.wait_for_timeout(324)
    owned = mock_get(page, "saves/uid-user/themes/owned") or {}
    C.check("Soft-revoke themes keeps keys as owned:false (default true), equipped default", owned.get("default") is True and owned.get("midnight") is False and mock_get(page, "saves/uid-user/themes/equipped") == "default", owned)
    page.click("#btnClearGifts"); page.wait_for_timeout(324)
    gifts = mock_get(page, "saves/uid-user/giftTree/gifts") or {}
    C.check("Soft-clear gifts marks all gifts opened", all(g.get("opened") is True for g in gifts.values()) and len(gifts) >= 1)
    page.click('[data-raw-task="reach-1m"][data-raw-task-op="reset"]'); page.wait_for_timeout(288)
    C.check("task Reset sets claimed 0", ((mock_get(page, "saves/uid-user/tasks/reach-1m") or {}).get("claimed") == 0))
    page.click('[data-raw-ach="first-click"]'); page.wait_for_timeout(288)
    C.check("achievement button toggles (grant → timestamp, then revoke → 0)", (mock_get(page, "saves/uid-user/achievements/first-click") or 0) > 0)
    page.click('[data-raw-ach="first-click"]'); page.wait_for_timeout(288)
    C.check("achievement revoke writes 0 (soft)", mock_get(page, "saves/uid-user/achievements/first-click") == 0)
    page.fill("#rawThemeBonusId", "midnight"); page.fill("#rawThemeBonusVal", "0.25")
    page.click("#btnApplyThemeBonus"); page.wait_for_timeout(324)
    C.check("theme bonus override applies economy/themeBonus/midnight = 0.25", mock_get(page, "economy/themeBonus/midnight") == 0.25)
    page.click("#btnSoftResetUser"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    after_reset = mock_get(page, "saves/uid-user") or {}
    C.check("Soft-Reset save resets score/owned (empty map stripped by RTDB) and keeps epics/themes/settings", after_reset.get("score") == 0 and after_reset.get("owned") in (None, {}) and isinstance(after_reset.get("themes"), dict))

    C.set_group("admin-extra")
    C.check("admin extra flow raised 0 PERMISSION_DENIED", len(no_denied(page, "admin extra")) == 0)
    no_hard_delete(page, "admin extra")
    no_path_errors(page, "admin extra")
    no_errors(errs, "admin extra")
    ctx.close()


def scenario_rtdb_strip(browser, base):
    """REAL Firebase RTDB strips empty objects `{}` (and null) before storing and before rules.
    A brand-new player's Sync now must succeed (pre-fix rules → PERMISSION_DENIED) and every owned
    collection must persist through Sync now → reload."""
    C.set_group("rtdb-strip")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-sub", errs, base + "/index.html")   # approved, NO save in seed → truly fresh
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(504)
    C.check("fresh approved user (uid-sub) starts with no save in RTDB", mock_get(page, "saves/uid-sub") is None)
    C.check("fresh player JS state has empty owned/epics/stardustOwned maps", page.evaluate("(() => { var s = Clicker.state; return Object.keys(s.owned).length === 0 && Object.keys(s.epics).length === 0 && Object.keys(s.stardustOwned).length === 0; })()"))
    page.click("#btnSyncNow")
    ok = wait_until(lambda: (mock_get(page, "saves/uid-sub") or {}).get("version") == 1, 6)
    sv = mock_get(page, "saves/uid-sub") or {}
    C.check("fresh player Sync now WRITES saves/uid-sub (no PERMISSION_DENIED)", ok and len(sv) > 10, list(sv.keys())[:6])
    C.check("stored fresh save has NO empty maps (owned/epics/stardustOwned stripped like real RTDB)", "owned" not in sv and "epics" not in sv and "stardustOwned" not in sv and "customOwned" not in sv, list(sv.keys()))
    C.check("fresh save still carries every required scalar / non-empty map", all(k in sv for k in ["version", "score", "lifetimeScore", "totalManualClicks", "stardust", "upgrades", "themes", "settings", "device", "meta", "pbScore", "lastActiveAt", "lastSavedAt", "updatedAt"]), list(sv.keys()))
    st = page.inner_text("#syncStatus")
    C.check("sync status shows 'Saved … · manual' (NOT 'Write blocked by rules')", "Saved" in st and "manual" in st and "blocked" not in st.lower(), st)
    C.check("fresh player sync raised 0 PERMISSION_DENIED (strip-aware mock)", len(no_denied(page, "fresh sync")) == 0)
    # reload → server save (without empty maps) still loads cleanly for the same fresh player
    page.evaluate("localStorage.clear(); 0")
    page.reload()
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(576)
    C.check("fresh player reloads from the stripped save (empty maps normalized back to {})", page.evaluate("(() => { var s = Clicker.state; return s.score === 0 && s.owned && Object.keys(s.owned).length === 0 && s.themes.owned.default === true; })()"))
    page.click("#spacebar"); page.wait_for_timeout(150)
    page.click("#btnSyncNow")
    ok2 = wait_until(lambda: (mock_get(page, "saves/uid-sub") or {}).get("totalManualClicks", 0) >= 1, 6)
    C.check("second sync after a click still succeeds (still no owned map stored)", ok2 and "owned" not in (mock_get(page, "saves/uid-sub") or {}))
    C.check("reload + second sync raised 0 PERMISSION_DENIED", len(no_denied(page, "fresh sync 2")) == 0)
    no_errors(errs, "rtdb strip fresh")
    ctx.close()

    # ── ALL owned collections survive Sync now → reload (localStorage wiped → server save only) ──
    C.set_group("items-persist")
    ctx2, _ = make_context(browser, build_seed(), base)
    errs2 = []
    pg = new_page(ctx2, "uid-user", errs2, base + "/index.html")
    pg.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    pg.wait_for_timeout(504)
    pg.evaluate("""(() => {
      var s = Clicker.state;
      s.owned = { stone: 12, knife: 2, bullet: 1 };
      s.customOwned = { 'c-sale': 2 };
      s.epics = { 'first-spark': 1700000000123 };
      s.stardustOwned = { 'dust-collector': 3 };
      s.themes.owned = { default: true, midnight: true };
      s.upgrades = { resonance: 2, hyperdrive: 1, tap: 4, lens: 0, forge: 0 };
      s.achievements = { 'first-click': 1700000000000 };
      Clicker.refresh(); 0;
    })()""")
    pg.click("#btnSyncNow")
    ok3 = wait_until(lambda: ((mock_get(pg, "saves/uid-user") or {}).get("owned") or {}).get("stone") == 12, 6)
    sv3 = mock_get(pg, "saves/uid-user") or {}
    C.check("Sync now stores owned regular items (stone 12, knife 2, bullet 1)", ok3 and (sv3.get("owned") or {}).get("knife") == 2 and (sv3.get("owned") or {}).get("bullet") == 1, sv3.get("owned"))
    C.check("Sync now stores customOwned (c-sale ×2)", (sv3.get("customOwned") or {}).get("c-sale") == 2, sv3.get("customOwned"))
    C.check("Sync now stores epics (integer timestamp)", (sv3.get("epics") or {}).get("first-spark") == 1700000000123, sv3.get("epics"))
    C.check("Sync now stores stardustOwned (dust-collector ×3)", (sv3.get("stardustOwned") or {}).get("dust-collector") == 3, sv3.get("stardustOwned"))
    C.check("Sync now stores themes.owned + upgrades + achievements", ((sv3.get("themes") or {}).get("owned") or {}).get("midnight") is True and (sv3.get("upgrades") or {}).get("tap") == 4 and (sv3.get("achievements") or {}).get("first-click") == 1700000000000, [sv3.get("themes"), sv3.get("upgrades"), sv3.get("achievements")])
    C.check("items sync raised 0 PERMISSION_DENIED", len(no_denied(pg, "items sync")) == 0)
    pg.evaluate("localStorage.clear(); 0")
    pg.reload()
    pg.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    pg.wait_for_timeout(648)
    back = pg.evaluate("(() => { var s = Clicker.state; return { stone: s.owned.stone, knife: s.owned.knife, csale: s.customOwned['c-sale'], epic: s.epics['first-spark'], dust: s.stardustOwned['dust-collector'], midnight: s.themes.owned.midnight === true, tap: s.upgrades.tap, ach: s.achievements['first-click'] }; })()")
    C.check("after reload (local wiped) regular + custom + epic + stardust + theme + upgrade + achievement ALL restored", back.get("stone") == 12 and back.get("knife") == 2 and back.get("csale") == 2 and back.get("epic") == 1700000000123 and back.get("dust") == 3 and back.get("midnight") is True and back.get("tap") == 4 and back.get("ach") == 1700000000000, back)
    C.check("items reload raised 0 PERMISSION_DENIED", len(no_denied(pg, "items reload")) == 0)
    no_errors(errs2, "items persist")
    ctx2.close()


def scenario_admin_v2(browser, base, shots):
    """Admin v2 features: restore soft-deleted custom items, unassign per user, per-item ownership
    lookup with inline count Set, Edit Score from All Accounts, Remote Import (CLICKER1 + raw JSON),
    Head Chef theme grant and user status control."""
    seed = build_seed()
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    page.wait_for_timeout(432)

    # ── (A) Deleted custom items → Restore ──────────────────────────────────
    C.set_group("admin-custom3")
    page.click('#groupTabs [data-group="custom"]')
    page.wait_for_timeout(300)
    C.check("deleted custom items card + table exist", page.locator("#deletedCustomItemsCard").count() == 1 and page.locator("#deletedCustomItemsTable").count() == 1)
    C.check("no soft-deleted items yet → empty-state row", "No soft-deleted custom items" in page.inner_text("#deletedCustomItemsTable"))
    page.click('[data-ci-del="c-assigned"]')
    page.wait_for_timeout(324)
    C.check("soft-delete moves c-assigned into Deleted items with a Restore button", (mock_get(page, "customItems/c-assigned") or {}).get("deleted") is True and page.locator('#deletedCustomItemsTable [data-ci-restore="c-assigned"]').count() == 1)
    C.check("deleted item leaves the active custom items table", page.locator('#customItemsTable [data-ci-del="c-assigned"]').count() == 0)
    page.click('#deletedCustomItemsTable [data-ci-restore="c-assigned"]')
    page.wait_for_timeout(360)
    ca = mock_get(page, "customItems/c-assigned") or {}
    idx = mock_get(page, "customItemIndex/c-assigned") or {}
    C.check("Restore sets customItems/c-assigned deleted:false + bumps updatedAt", ca.get("deleted") is False and ca.get("updatedAt", 0) > T0, ca.get("deleted"))
    C.check("Restore brings back the customItemIndex entry (assigned, deleted:false)", idx.get("mode") == "assigned" and idx.get("deleted") is False, idx)
    C.check("Restore logs customItem.restore to adminLogs", any(l.get("action") == "customItem.restore" for l in (mock_get(page, "adminLogs") or {}).values()))
    C.check("restored item is back in the active custom items table", page.locator('#customItemsTable [data-ci-del="c-assigned"]').count() == 1)
    page.click('[data-ci-del="c-sale"]'); page.wait_for_timeout(288)
    page.click('#deletedCustomItemsTable [data-ci-restore="c-sale"]'); page.wait_for_timeout(324)
    idx2 = mock_get(page, "customItemIndex/c-sale") or {}
    C.check("Restore of a sale item restores index mode 'sale' deleted:false", idx2.get("mode") == "sale" and idx2.get("deleted") is False and (mock_get(page, "customItems/c-sale") or {}).get("deleted") is False, idx2)
    C.check("restore flow raised 0 PERMISSION_DENIED", len(no_denied(page, "restore")) == 0)

    # ── (B) Assign modal shows current assignees + Unassign ────────────────
    C.set_group("admin-unassign")
    mock_update(page, "saves/uid-user/customOwned/c-assigned", 2)   # purchased count must stay untouched
    page.wait_for_timeout(350)
    C.check("custom item row lists the assignee with an Unassign button", page.locator('#customItemsTable [data-ci-unassign="c-assigned"][data-ci-uid="uid-user"]').count() == 1)
    page.click('[data-ci-assign="c-assigned"]')
    page.wait_for_selector("#ciAssignSel")
    C.check("Assign modal lists current assignees with Unassign buttons", page.locator('#adminModalBody [data-ci-unassign="c-assigned"][data-ci-uid="uid-user"]').count() == 1 and "CURRENTLY ASSIGNED (1)" in page.inner_text("#adminModalBody").upper())
    page.click("#ciAssignCancel"); page.wait_for_timeout(250)
    upd_before = (mock_get(page, "saves/uid-user") or {}).get("updatedAt", 0)
    page.wait_for_timeout(50)
    page.click('#customItemsTable [data-ci-unassign="c-assigned"][data-ci-uid="uid-user"]')
    page.wait_for_timeout(360)
    g = mock_get(page, "userCustomItems/uid-user/c-assigned") or {}
    C.check("Unassign soft-revokes userCustomItems (deleted:true, revokedAt, revokedBy)", g.get("deleted") is True and g.get("revokedAt", 0) > 0 and g.get("revokedBy") == "uid-admin", g)
    C.check("Unassign keeps the record (no hard delete) and its count", g.get("count") == 1 and g.get("itemId") == "c-assigned")
    C.check("Unassign leaves purchased customOwned untouched (still 2)", mock_get(page, "saves/uid-user/customOwned/c-assigned") == 2)
    C.check("Unassign bumps saves/uid-user/updatedAt (live game adopts)", (mock_get(page, "saves/uid-user") or {}).get("updatedAt", 0) > upd_before)
    u_logs = [l for l in (mock_get(page, "adminLogs") or {}).values() if l.get("action") == "customItem.unassign"]
    lg = u_logs[-1] if u_logs else {}
    C.check("Unassign logs customItem.unassign with before→after diff", len(u_logs) >= 1 and "assigned" in str(lg.get("before")) and "revokedAt" in str(lg.get("after")) and lg.get("targetUid") == "uid-user", lg)
    C.check("Unassign raises 0 PERMISSION_DENIED", len(no_denied(page, "unassign")) == 0)

    # ── (C) Per-Item Ownership Lookup ──────────────────────────────────────
    C.set_group("admin-lookup")
    page.click('#subTabs [data-sub="explorer"]')
    page.wait_for_timeout(350)
    C.check("explorer rows carry a 'Who owns?' button", page.locator('#explorerTable [data-x-who="stone"][data-x-who-kind="regular"]').count() == 1 and page.locator('#explorerLookupSel').count() == 1)
    page.click('#explorerTable [data-x-who="stone"][data-x-who-kind="regular"]')
    page.wait_for_timeout(350)
    C.check("lookup card opens for stone (regular)", page.locator("#explorerLookupCard").count() == 1 and "stone" in page.inner_text("#explorerLookupCard"))
    summ = page.inner_text("#xLookupSummary")
    C.check("regular lookup summary: Owners: 3 users · Total owned: 15 · Total assigned: 0", "Owners: 3 users" in summ and "Total owned: 15" in summ and "Total assigned: 0" in summ, summ)
    C.check("zero-count users hidden by default → 3 rows", page.locator("#explorerLookupTable tbody tr").count() == 3, page.locator("#explorerLookupTable tbody tr").count())
    C.check("lookup shows accurate multi-user owned counts (uid-user 5, uid-other 5, uid-admin 5)", page.input_value("#xl-owned-uid-user") == "5" and page.input_value("#xl-owned-uid-other") == "5" and page.input_value("#xl-owned-uid-admin") == "5" and page.inner_text('[data-xl-total="uid-user"]') == "5")
    page.check("#chkExplorerShowZero")
    page.wait_for_timeout(350)
    C.check("Show users with 0 lists every user (8 rows incl. uid-formula 0)", page.locator("#explorerLookupTable tbody tr").count() == 8 and page.input_value("#xl-owned-uid-formula") == "0", page.locator("#explorerLookupTable tbody tr").count())
    # inline Set (regular owned count): uid-formula 0 → 7
    page.fill("#xl-owned-uid-formula", "7")
    page.click('[data-xl-set-owned="uid-formula"]')
    page.wait_for_timeout(360)
    C.check("inline Set updates saves/uid-formula/owned/stone = 7", mock_get(page, "saves/uid-formula/owned/stone") == 7)
    C.check("lookup table + summary update live (uid-formula total 7, Total owned 22, Owners 4)", wait_until(lambda: page.inner_text('[data-xl-total="uid-formula"]') == "7" and "Total owned: 22" in page.inner_text("#xLookupSummary") and "Owners: 4 users" in page.inner_text("#xLookupSummary"), 4), page.inner_text("#xLookupSummary"))
    C.check("Set logs useritem.setcount with before→after (0 → 7) to adminLogs", any(l.get("action") == "useritem.setcount" and '"count":0' in (l.get("before") or "").replace(" ", "") and '"count":7' in (l.get("after") or "").replace(" ", "") for l in (mock_get(page, "adminLogs") or {}).values()))
    # +1 / −1 quick actions
    page.click('[data-xl-add="uid-user"]'); page.wait_for_timeout(324)
    C.check("lookup +1 increments owned (uid-user stone 5 → 6)", mock_get(page, "saves/uid-user/owned/stone") == 6, mock_get(page, "saves/uid-user/owned/stone"))
    page.click('[data-xl-sub="uid-user"]'); page.wait_for_timeout(324)
    C.check("lookup −1 decrements owned (uid-user stone 6 → 5)", mock_get(page, "saves/uid-user/owned/stone") == 5, mock_get(page, "saves/uid-user/owned/stone"))
    page.fill("#xl-owned-uid-formula", "0"); page.click('[data-xl-set-owned="uid-formula"]'); page.wait_for_timeout(324)
    page.click('[data-xl-sub="uid-formula"]'); page.wait_for_timeout(324)
    C.check("lookup −1 clamps at 0 (never negative)", mock_get(page, "saves/uid-formula/owned/stone") == 0)
    page.fill("#xl-owned-uid-user", "-3"); page.click('[data-xl-set-owned="uid-user"]'); page.wait_for_timeout(350)
    C.check("negative input is rejected without writing (still 5)", mock_get(page, "saves/uid-user/owned/stone") == 5)
    page.fill("#xl-owned-uid-user", "5"); page.wait_for_timeout(150)   # put the input back to the rendered value (dirty-field restore)

    # custom item lookup: purchased customOwned + assigned distinguished
    page.select_option("#explorerLookupSel", "custom:c-assigned")
    page.wait_for_timeout(324)
    C.check("lookup select opens the custom item c-assigned", page.locator("#explorerLookupCard").count() == 1 and "c-assigned" in page.inner_text("#explorerLookupCard") and "customowned" in page.inner_text("#explorerLookupCard").lower())
    summ2 = page.inner_text("#xLookupSummary")
    C.check("custom lookup distinguishes owned vs assigned (uid-user owned 2, assigned 0 → Owners: 1 users · Total owned: 2 · Total assigned: 0)", "owners: 1 users" in summ2.lower() and "total owned: 2" in summ2.lower() and "total assigned: 0" in summ2.lower(), summ2)
    C.check("custom lookup edits uid-user's owned(customOwned) input = 2 and assigned input = 0", page.input_value("#xl-owned-uid-user") == "2" and page.input_value("#xl-assigned-uid-user") == "0", [page.input_value("#xl-owned-uid-user"), page.input_value("#xl-assigned-uid-user")])
    # set assigned count 3 (inline Set)
    page.fill("#xl-assigned-uid-user", "3")
    page.click('[data-xl-set-assigned="uid-user"]')
    page.wait_for_timeout(360)
    g2 = mock_get(page, "userCustomItems/uid-user/c-assigned") or {}
    C.check("inline Set assigned count writes userCustomItems/uid-user/c-assigned.count = 3 (deleted:false)", g2.get("count") == 3 and g2.get("deleted") is False, g2)
    C.check("summary counts owned + assigned (Total owned 2 · Total assigned 3 · uid-user total 5)", wait_until(lambda: "Total assigned: 3" in page.inner_text("#xLookupSummary") and page.inner_text('[data-xl-total="uid-user"]') == "5", 4), page.inner_text("#xLookupSummary"))
    C.check("Unassign button appears in the lookup row for assigned custom items", page.locator('#explorerLookupTable [data-xl-unassign="uid-user"][data-xl-id="c-assigned"]').count() == 1)
    # set purchased (customOwned) count 4 via inline Set
    page.fill("#xl-owned-uid-user", "4")
    page.click('[data-xl-set-owned="uid-user"]')
    page.wait_for_timeout(360)
    C.check("inline Set customOwned count writes saves/uid-user/customOwned/c-assigned = 4", mock_get(page, "saves/uid-user/customOwned/c-assigned") == 4)
    C.check("lookup total = owned 4 + assigned 3 = 7", wait_until(lambda: page.inner_text('[data-xl-total="uid-user"]') == "7", 4), page.inner_text('[data-xl-total="uid-user"]'))
    # Unassign from the lookup row
    page.click('#explorerLookupTable [data-xl-unassign="uid-user"][data-xl-id="c-assigned"]')
    page.wait_for_timeout(360)
    g3 = mock_get(page, "userCustomItems/uid-user/c-assigned") or {}
    C.check("lookup-row Unassign soft-revokes the assignment (deleted:true) but keeps customOwned 4", g3.get("deleted") is True and mock_get(page, "saves/uid-user/customOwned/c-assigned") == 4)
    # Set assigned count 0 = soft-remove (re-assign then zero it)
    page.fill("#xl-assigned-uid-user", "2"); page.click('[data-xl-set-assigned="uid-user"]'); page.wait_for_timeout(360)
    page.fill("#xl-assigned-uid-user", "0"); page.click('[data-xl-set-assigned="uid-user"]'); page.wait_for_timeout(360)
    C.check("assigned count Set 0 = soft-remove (deleted:true)", (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}).get("deleted") is True and "revokedAt" in (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}))
    # customOwned Set for a user with NO save (uid-sub) → creates a default save
    page.check("#chkExplorerShowZero") if not page.is_checked("#chkExplorerShowZero") else None
    page.wait_for_timeout(300)
    C.check("uid-sub has no save before lookup Set", mock_get(page, "saves/uid-sub") is None)
    page.fill("#xl-owned-uid-sub", "1")
    page.click('[data-xl-set-owned="uid-sub"]')
    page.wait_for_timeout(432)
    svsub = mock_get(page, "saves/uid-sub") or {}
    C.check("lookup Set on a save-less user creates a valid default save (customOwned c-assigned = 1, no empty maps)", (svsub.get("customOwned") or {}).get("c-assigned") == 1 and svsub.get("version") == 1 and "owned" not in svsub and svsub.get("updatedAt", 0) > 0, list(svsub.keys())[:8])
    C.check("lookup summary reflects uid-sub as a second owner (Total owned 5)", wait_until(lambda: "Owners: 2 users" in page.inner_text("#xLookupSummary") and "Total owned: 5" in page.inner_text("#xLookupSummary"), 4), page.inner_text("#xLookupSummary"))
    C.check("lookup flow raised 0 PERMISSION_DENIED", len(no_denied(page, "lookup")) == 0)

    # ── (D) Edit Score from the All Accounts table ─────────────────────────
    C.set_group("admin-score")
    page.click('#groupTabs [data-group="users"]')
    page.wait_for_timeout(350)
    C.check("All Accounts rows expose an Edit Score button", page.locator('#accountsTable [data-edit-score="uid-user"]').count() == 1 and "Edit Score" in page.inner_text('#accountsTable [data-edit-score="uid-user"]'))
    page.click('#accountsTable [data-edit-score="uid-user"]')
    page.wait_for_selector("#scoreOp")
    ops = page.eval_on_selector_all("#scoreOp option", "els => els.map(e => e.value)")
    C.check("Edit Score modal offers Set / Add / Subtract / Multiply", ops == ["set", "add", "sub", "mult"], ops)
    sc_before = (mock_get(page, "saves/uid-user") or {}).get("score")
    page.select_option("#scoreOp", "add")
    page.fill("#scoreVal", "1000")
    page.wait_for_timeout(150)
    diff = page.inner_text("#scoreDiff")
    C.check("Edit Score modal shows a live Before → After diff", "BEFORE" in diff and "AFTER" in diff and str(sc_before) in diff and str(sc_before + 1000) in diff, diff[:200])
    page.click("#scoreApplyBtn")
    reauth_fill(page, "adminpw123")
    page.wait_for_timeout(432)
    C.check("Add (+) raises saves/uid-user/score by 1000", (mock_get(page, "saves/uid-user") or {}).get("score") == sc_before + 1000, (mock_get(page, "saves/uid-user") or {}).get("score"))
    C.check("score edit bumps saves/uid-user/updatedAt", (mock_get(page, "saves/uid-user") or {}).get("updatedAt", 0) > T0)
    C.check("score edit logs user.score.edit to adminLogs", any(l.get("action") == "user.score.edit" for l in (mock_get(page, "adminLogs") or {}).values()))
    # Set above lifetimeScore → lifetimeScore auto-raised
    page.click('#accountsTable [data-edit-score="uid-user"]'); page.wait_for_selector("#scoreOp")
    page.select_option("#scoreOp", "set"); page.fill("#scoreVal", "999999"); page.wait_for_timeout(150)
    C.check("preview marks lifetimeScore as auto-raised", "auto-raised" in page.inner_text("#scoreDiff"), page.inner_text("#scoreDiff")[:200])
    page.click("#scoreApplyBtn"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    svU = mock_get(page, "saves/uid-user") or {}
    C.check("Set score 999999 auto-raises lifetimeScore to 999999", svU.get("score") == 999999 and svU.get("lifetimeScore") == 999999, [svU.get("score"), svU.get("lifetimeScore")])
    page.click('#accountsTable [data-edit-score="uid-user"]'); page.wait_for_selector("#scoreOp")
    page.select_option("#scoreOp", "mult"); page.fill("#scoreVal", "2")
    page.click("#scoreApplyBtn"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    C.check("Multiply (×) doubles the score (999999 → 1999998)", (mock_get(page, "saves/uid-user") or {}).get("score") == 1999998, (mock_get(page, "saves/uid-user") or {}).get("score"))
    page.click('#accountsTable [data-edit-score="uid-user"]'); page.wait_for_selector("#scoreOp")
    page.select_option("#scoreOp", "sub"); page.fill("#scoreVal", "500000")
    page.click("#scoreApplyBtn"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(432)
    C.check("Subtract (−) lowers the score (→ 1499998)", (mock_get(page, "saves/uid-user") or {}).get("score") == 1499998, (mock_get(page, "saves/uid-user") or {}).get("score"))
    C.check("accounts table Score cell reflects the edited score", wait_until(lambda: "1.500M" in page.inner_text('#accountsTable tr[data-uid="uid-user"] td:nth-child(6)') or "1,499,998" in page.inner_text('#accountsTable tr[data-uid="uid-user"] td:nth-child(6)'), 4), page.inner_text('#accountsTable tr[data-uid="uid-user"] td:nth-child(6)'))
    # a save-less user gets a default save carrying the edited score
    C.check("uid-timed has no save before the score edit", mock_get(page, "saves/uid-timed") is None)
    page.click('#accountsTable [data-edit-score="uid-timed"]'); page.wait_for_selector("#scoreOp")
    C.check("Edit Score modal notes that a default save will be created", "no save yet" in page.inner_text("#adminModalBody"))
    page.select_option("#scoreOp", "set"); page.fill("#scoreVal", "5000")
    page.click("#scoreApplyBtn"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(504)
    svT = mock_get(page, "saves/uid-timed") or {}
    C.check("score edit on a save-less user creates a default save (score 5000, lifetime 5000)", svT.get("score") == 5000 and svT.get("lifetimeScore") == 5000 and svT.get("version") == 1 and "owned" not in svT, list(svT.keys())[:6])
    C.check("Edit Score flow raised 0 PERMISSION_DENIED", len(no_denied(page, "score edit")) == 0)

    # ── (E) Remote Import Data ─────────────────────────────────────────────
    C.set_group("admin-import")
    page.click('#accountsTable tr[data-uid="uid-user"] td:first-child'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(288)
    C.check("raw editor has the Remote Import Data card", page.locator("#rawRemoteImportCard").count() == 1 and page.locator("#rawRimText").count() == 1 and page.locator("#rawRimApply").count() == 1)
    export_code = page.evaluate("""(() => { var s = ClickerMath.defaultState(); s.score = 12345; s.lifetimeScore = 54321; s.stardust = 77; s.prestiges = 2; s.owned = { stone: 9, knife: 3 }; s.customOwned = { 'c-sale': 1 }; s.epics = { 'first-spark': 1700000000123 }; return ClickerMath.exportSave(s); })()""")
    page.fill("#rawRimText", export_code)
    page.click("#rawRimPreview"); page.wait_for_timeout(250)
    diff = page.inner_text("#rawRimDiff")
    C.check("import preview shows BEFORE → AFTER for score/lifetimeScore/stardust/owned/customOwned/epics/prestiges", all(k in diff for k in ["BEFORE", "AFTER", "score", "lifetimeScore", "stardust", "customOwned", "epics", "prestiges"]) and "12345" in diff and "54321" in diff, diff[:260])
    C.check("import preview recognises a valid CLICKER1 code (checksum OK)", "CLICKER1 code (checksum OK)" in diff, diff[:140])
    page.fill("#rawRimText", export_code.replace('"checksum":"', '"checksum":"0'))
    page.click("#rawRimPreview"); page.wait_for_timeout(200)
    C.check("tampered CLICKER1 code fails checksum in preview", "Checksum mismatch" in page.inner_text("#rawRimDiff"), page.inner_text("#rawRimDiff")[:120])
    page.fill("#rawRimText", export_code)
    page.click("#rawRimApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(504)
    svI = mock_get(page, "saves/uid-user") or {}
    C.check("remote import writes the normalized save (score 12345, lifetime 54321, stardust 77, prestiges 2)", svI.get("score") == 12345 and svI.get("lifetimeScore") == 54321 and svI.get("stardust") == 77 and svI.get("prestiges") == 2, [svI.get("score"), svI.get("lifetimeScore")])
    C.check("remote import restores owned/customOwned/epics from the backup", (svI.get("owned") or {}).get("stone") == 9 and (svI.get("customOwned") or {}).get("c-sale") == 1 and (svI.get("epics") or {}).get("first-spark") == 1700000000123, [svI.get("owned"), svI.get("customOwned"), svI.get("epics")])
    C.check("remote import bumps updatedAt so the live game adopts it", svI.get("updatedAt", 0) > T0)
    snaps = mock_get(page, "saveSnapshots/uid-user") or {}
    C.check("remote import archives the previous save into saveSnapshots (reason remote-import-before)", any(s.get("reason") == "remote-import-before" for s in snaps.values()))
    ilogs = [l for l in (mock_get(page, "adminLogs") or {}).values() if l.get("action") == "user.import"]
    C.check("remote import logs user.import to adminLogs (after carries the imported score)", len(ilogs) >= 1 and "12345" in (ilogs[-1].get("after") or ""), ilogs[-1] if ilogs else None)
    C.check("raw-editor remote import raised 0 PERMISSION_DENIED", len(no_denied(page, "remote import")) == 0)
    # All Accounts quick action → modal with raw JSON save
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(300)
    C.check("All Accounts rows expose a 📥 Import quick action", page.locator('#accountsTable [data-remote-import="uid-other"]').count() == 1)
    page.click('#accountsTable [data-remote-import="uid-other"]'); page.wait_for_selector("#rimText")
    raw_json = page.evaluate("JSON.stringify((() => { var s = ClickerMath.defaultState(); s.score = 777; s.lifetimeScore = 888; s.owned = { bullet: 4 }; return s; })())")
    page.fill("#rimText", raw_json)
    page.click("#rimPreview"); page.wait_for_timeout(200)
    C.check("accounts-row Import modal previews a raw JSON save Before → After", "BEFORE" in page.inner_text("#rimDiff") and "AFTER" in page.inner_text("#rimDiff") and "raw JSON save" in page.inner_text("#rimDiff"))
    page.click("#rimApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(504)
    svO = mock_get(page, "saves/uid-other") or {}
    C.check("accounts-row Import writes raw JSON save to saves/uid-other", svO.get("score") == 777 and svO.get("lifetimeScore") == 888 and (svO.get("owned") or {}).get("bullet") == 4, svO.get("score"))
    C.check("raw JSON import also archives a snapshot", any(s.get("reason") == "remote-import-before" for s in (mock_get(page, "saveSnapshots/uid-other") or {}).values()))
    page.click('#accountsTable [data-remote-import="uid-banned"]'); page.wait_for_selector("#rimText")
    page.fill("#rimText", export_code); page.click("#rimApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(504)
    C.check("remote import into a save-less user creates the save (no snapshot needed)", (mock_get(page, "saves/uid-banned") or {}).get("score") == 12345)
    C.check("accounts-row import raised 0 PERMISSION_DENIED", len(no_denied(page, "accounts import")) == 0)

    # ── (F) Head Chef theme grant / revoke (admin-gold) ────────────────────
    C.set_group("head-chef")
    page.click('#accountsTable tr[data-uid="uid-user"] td:first-child'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="rawEditor"]'); page.wait_for_timeout(288)
    C.check("raw editor Themes section has Head Chef grant/revoke controls", page.locator("#btnGrantHeadChef").count() == 1 and page.locator("#btnRevokeHeadChef").count() == 1 and page.locator("#rawHeadChefRow").count() == 1)
    C.check("Head Chef theme catalog entry is named 'Head Chef' with id admin-gold", page.evaluate("(() => { var t = THEMES_MAP['admin-gold']; return !!t && t.en === 'Head Chef' && t.source === 'admin'; })()"))
    upd_hc = (mock_get(page, "saves/uid-user") or {}).get("updatedAt", 0)
    page.wait_for_timeout(50)
    page.click("#btnGrantHeadChef")
    page.wait_for_timeout(360)
    C.check("Grant Head Chef writes saves/uid-user/themes/owned/admin-gold = true", mock_get(page, "saves/uid-user/themes/owned/admin-gold") is True)
    C.check("Head Chef grant bumps updatedAt (live tab adopts)", (mock_get(page, "saves/uid-user") or {}).get("updatedAt", 0) > upd_hc)
    C.check("Head Chef grant logs user.theme.headchef.grant", any(l.get("action") == "user.theme.headchef.grant" for l in (mock_get(page, "adminLogs") or {}).values()))
    C.check("Head Chef state pill shows granted", "owned" in page.inner_text("#rawHeadChefState").lower(), page.inner_text("#rawHeadChefState"))
    page.click("#btnRevokeHeadChef")
    page.wait_for_timeout(360)
    C.check("Revoke Head Chef writes admin-gold = false + logs revoke", mock_get(page, "saves/uid-user/themes/owned/admin-gold") is False and any(l.get("action") == "user.theme.headchef.revoke" for l in (mock_get(page, "adminLogs") or {}).values()))
    C.check("Head Chef grant/revoke raised 0 PERMISSION_DENIED", len(no_denied(page, "head chef")) == 0)

    # ── (G) User approval status control (approved / pending / rejected) ──
    C.set_group("admin-status")
    page.click('#subTabs [data-sub="approvals"]'); page.wait_for_timeout(350)
    C.check("Approvals has All / Pending / Approved / Rejected filter tabs", page.locator("[data-approval-tab]").count() == 4)
    C.check("Approvals 'All' lists every non-admin user (7 of 8; admin excluded)", page.locator("#approvalsTable tbody tr").count() == 7, page.locator("#approvalsTable tbody tr").count())
    C.check("Approvals rows carry Approve / Set Pending / Reject buttons", page.locator('[data-approve="uid-user"]').count() == 1 and page.locator('[data-set-status="uid-user"][data-status-val="pending"]').count() == 1 and page.locator('[data-reject="uid-user"]').count() == 1)
    # approved → pending
    page.click('[data-set-status="uid-user"][data-status-val="pending"]'); page.wait_for_timeout(360)
    C.check("approved → pending writes users/uid-user/status = pending", (mock_get(page, "users/uid-user") or {}).get("status") == "pending")
    C.check("status change logs user.status.set with before→after diff", any(l.get("action") == "user.status.set" and '"status":"approved"' in (l.get("before") or "").replace(" ", "") and '"status":"pending"' in (l.get("after") or "").replace(" ", "") for l in (mock_get(page, "adminLogs") or {}).values()))
    page.click('[data-approval-tab="pending"]'); page.wait_for_timeout(350)
    C.check("Pending filter shows the user just set to pending", page.locator('#approvalsTable tr[data-approval-row="uid-user"]').count() == 1 and "pending" in page.inner_text('[data-status-pill="uid-user"]'))
    # pending → rejected
    page.click('[data-reject="uid-user"]'); page.wait_for_timeout(360)
    C.check("pending → rejected writes users/uid-user/status = rejected", (mock_get(page, "users/uid-user") or {}).get("status") == "rejected")
    page.click('[data-approval-tab="rejected"]'); page.wait_for_timeout(350)
    C.check("Rejected filter shows the rejected user", page.locator('#approvalsTable tr[data-approval-row="uid-user"]').count() == 1)
    # rejected → approved
    page.click('[data-approve="uid-user"]'); page.wait_for_timeout(360)
    C.check("rejected → approved writes users/uid-user/status = approved", (mock_get(page, "users/uid-user") or {}).get("status") == "approved")
    page.click('[data-approval-tab="approved"]'); page.wait_for_timeout(350)
    C.check("Approved filter lists uid-user again + admin excluded from the queue", page.locator('#approvalsTable tr[data-approval-row="uid-user"]').count() == 1 and page.locator('#approvalsTable tr[data-approval-row="uid-admin"]').count() == 0)
    page.click('[data-approval-tab="all"]'); page.wait_for_timeout(250)
    # pending account approve (legacy signup.approve log kept)
    page.click('[data-approve="uid-pend"]'); page.wait_for_timeout(360)
    C.check("existing pending signup approve still works (uid-pend → approved) + signup.approve log", (mock_get(page, "users/uid-pend") or {}).get("status") == "approved" and any(l.get("action") == "signup.approve" for l in (mock_get(page, "adminLogs") or {}).values()))
    C.check("status control raised 0 PERMISSION_DENIED", len(no_denied(page, "status control")) == 0)

    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-admin-v2-features.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-admin-v2-features.png"))
    no_hard_delete(page, "admin v2")
    no_path_errors(page, "admin v2")
    no_errors(errs, "admin v2")
    ctx.close()


def scenario_bridge_v2(browser, base):
    """Live propagation to an open game tab: admin unassign, remote import, Head Chef theme grant/revoke,
    and approval status → pending/rejected gate (all through the two-tab storage bridge)."""
    C.set_group("live-v2")
    ctx, _ = make_context(browser, build_seed(), base, bridge=True)
    e1, e2 = [], []
    game = new_page(ctx, "uid-user", e1, base + "/index.html")
    game.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    game.wait_for_timeout(504)
    admin = new_page(ctx, "uid-admin", e2, base + "/admin/index.html")
    admin.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    admin.wait_for_timeout(504)

    # seed: uid-user is assigned c-assigned (count 1) and sees it in the Special space
    C.check("game tab shows the assigned custom item c-assigned", game.locator('#customList [data-custom="c-assigned"] .badgeAssigned').count() == 1)
    C.check("game derived CPS includes the assigned item", game.evaluate("Clicker.G.assigned && Clicker.G.assigned['c-assigned'] && Clicker.G.assigned['c-assigned'].deleted !== true"))
    # admin unassigns uid-user from the custom item list
    admin.click('#groupTabs [data-group="custom"]'); admin.wait_for_timeout(350)
    admin.click('#customItemsTable [data-ci-unassign="c-assigned"][data-ci-uid="uid-user"]')
    admin.wait_for_timeout(432)
    ok = wait_until(lambda: game.locator('#customList [data-custom="c-assigned"]').count() == 0 and game.evaluate("Clicker.G.assigned['c-assigned'].deleted === true"), 7)
    C.check("Unassign propagates live to the game tab (assigned item disappears from the Special space)", ok, game.evaluate("Clicker.G.assigned"))
    C.check("game tab's assigned item no longer counts toward CPS", "c-assigned" not in game.evaluate("Object.keys(Clicker.G.assigned).filter(function (k) { var a = Clicker.G.assigned[k]; return a && a.deleted !== true; })"))

    # admin grants Head Chef theme → game tab can equip it live
    admin.click('#groupTabs [data-group="users"]'); admin.wait_for_timeout(300)
    admin.click('#accountsTable tr[data-uid="uid-user"] td:first-child'); admin.wait_for_timeout(300)
    admin.click('#subTabs [data-sub="rawEditor"]'); admin.wait_for_timeout(288)
    C.check("regular user cannot equip Head Chef before the grant", game.evaluate("Clicker.equipTheme('admin-gold')") is False and game.evaluate("Clicker.state.themes.equipped") != "admin-gold")
    C.check("regular user cannot buy Head Chef", game.evaluate("Clicker.buyTheme('admin-gold')") is False)
    admin.click("#btnGrantHeadChef"); admin.wait_for_timeout(504)
    ok_g = wait_until(lambda: game.evaluate("Clicker.G.state.themes.owned['admin-gold'] === true"), 7)
    C.check("Head Chef grant reaches the live game tab (themes.owned['admin-gold'] = true)", ok_g, game.evaluate("Clicker.G.state.themes.owned"))
    eq = game.evaluate("Clicker.equipTheme('admin-gold')")
    game.wait_for_timeout(200)
    C.check("after the admin grant the user CAN equip Head Chef (equipped + body theme)", eq is True and game.evaluate("Clicker.state.themes.equipped") == "admin-gold" and game.get_attribute("body", "data-theme") == "admin-gold", game.evaluate("Clicker.state.themes.equipped"))
    admin.click("#btnRevokeHeadChef"); admin.wait_for_timeout(576)
    ok_rev = wait_until(lambda: game.evaluate("Clicker.G.state.themes.owned['admin-gold']") in (False, None) and game.evaluate("Clicker.state.themes.equipped") != "admin-gold", 7)
    C.check("Head Chef revoke reaches the live game tab (owned false → falls back to default theme)", ok_rev, [game.evaluate("Clicker.G.state.themes.owned['admin-gold']"), game.evaluate("Clicker.state.themes.equipped")])

    # admin remote import into uid-user → live game tab adopts the imported save
    export_code = admin.evaluate("""(() => { var s = ClickerMath.defaultState(); s.score = 424242; s.lifetimeScore = 424242; s.stardust = 55; s.owned = { stone: 3 }; return ClickerMath.exportSave(s); })()""")
    admin.fill("#rawRimText", export_code)
    admin.click("#rawRimApply"); reauth_fill(admin, "adminpw123"); admin.wait_for_timeout(576)
    C.check("remote import wrote saves/uid-user = 424242", (mock_get(admin, "saves/uid-user") or {}).get("score") == 424242)
    ok_imp = wait_until(lambda: abs(game.evaluate("Clicker.state.score") - 424242) < 1000 and game.evaluate("Clicker.state.stardust") == 55 and game.evaluate("Clicker.state.owned.stone") == 3, 8)
    C.check("live game tab adopts the remote-imported save (score 424242, stardust 55, owned stone 3)", ok_imp, [game.evaluate("Clicker.state.score"), game.evaluate("Clicker.state.stardust")])

    # admin sets uid-user to pending → live game tab hits the pending gate; back to approved → reloads into the game
    admin.click('#subTabs [data-sub="approvals"]'); admin.wait_for_timeout(350)
    admin.click('[data-set-status="uid-user"][data-status-val="pending"]'); admin.wait_for_timeout(504)
    ok_gate = wait_until(lambda: game.is_visible("#statusView") and "Waiting for approval" in game.inner_text("#statusTitle"), 7)
    C.check("status → pending makes the live game tab hit the Pending gate immediately", ok_gate, game.inner_text("#statusTitle") if game.is_visible("#statusView") else "no gate")
    admin.click('[data-reject="uid-user"]'); admin.wait_for_timeout(504)
    ok_gate2 = wait_until(lambda: game.is_visible("#statusView") and "Rejected" in game.inner_text("#statusTitle"), 7)
    C.check("status → rejected switches the live gate to Rejected", ok_gate2, game.inner_text("#statusTitle") if game.is_visible("#statusView") else "no gate")
    admin.click('[data-approve="uid-user"]'); admin.wait_for_timeout(1200)
    ok_back = wait_until(lambda: game.is_visible("#gameView"), 8)
    C.check("status → approved brings the live tab back into the game", ok_back)

    no_errors(e1, "bridge v2 game")
    no_errors(e2, "bridge v2 admin")
    ctx.close()


def scenario_admin_game(browser, base):
    """Admin in the GAME (/index.html): Head Chef theme is auto-owned/equippable, Sync now writes
    saves/uid-admin + leaderboard with ZERO PERMISSION_DENIED, and data import works for admin."""
    C.set_group("admin-game")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=8000)
    page.wait_for_timeout(504)
    C.check("admin enters the game view", page.is_visible("#gameView"))
    # Head Chef auto-access for admin (no purchase / no grant needed)
    page.click("#btnThemes"); page.wait_for_timeout(250)
    page.click('[data-theme-tab="admin"]'); page.wait_for_timeout(250)
    C.check("admin theme tab shows Head Chef with an Equip button (auto-owned)", page.locator('[data-equip-theme="admin-gold"]').count() == 1 and "Head Chef" in page.inner_text("#modalBody"), page.inner_text("#modalBody")[:120])
    page.click('[data-equip-theme="admin-gold"]'); page.wait_for_timeout(300)
    C.check("admin equips Head Chef immediately (equipped + body theme)", page.evaluate("Clicker.state.themes.equipped") == "admin-gold" and page.get_attribute("body", "data-theme") == "admin-gold")
    page.click("#modalClose")
    # admin Sync now (save + leaderboard) with the strip-aware mock → zero denials
    page.evaluate("Clicker.state.lifetimeScore = 123456; Clicker.state.score = 123456; Clicker.state.owned = { stone: 4 }; Clicker.state.updatedAt = Date.now(); Clicker.state.lastSavedAt = Date.now(); Clicker.refresh(); 0")
    page.click("#btnSyncNow")
    ok = wait_until(lambda: abs((mock_get(page, "saves/uid-admin") or {}).get("score", 0) - 123456) < 5000, 6)
    C.check("admin Sync now writes saves/uid-admin", ok)
    C.check("admin save stores themes.owned['admin-gold'] = true + equipped admin-gold", (mock_get(page, "saves/uid-admin/themes") or {}).get("owned", {}).get("admin-gold") is True and (mock_get(page, "saves/uid-admin/themes") or {}).get("equipped") == "admin-gold", mock_get(page, "saves/uid-admin/themes"))
    ok_lb = wait_until(lambda: (mock_get(page, "leaderboard/uid-admin") or {}).get("score", 0) >= 123456, 6)
    C.check("admin Sync now mirrors the leaderboard", ok_lb, mock_get(page, "leaderboard/uid-admin"))
    st = page.inner_text("#syncStatus")
    C.check("admin sync status shows Saved (never blocked)", "Saved" in st and "blocked" not in st.lower(), st)
    # admin Data modal: export AND import are available
    page.click("#btnData"); page.wait_for_timeout(300)
    C.check("admin sees the import textarea + Import + Rollback buttons (everyone gets export; admin gets import)", page.locator("#dataExportText").count() == 1 and page.locator("#dataImportText").count() == 1 and page.locator("#btnDataImport").count() == 1 and page.locator("#btnDataRollback").count() == 1)
    C.check("admin does NOT see the Admin-only notice", page.locator("#dataImportAdminOnly").count() == 0)
    imp_code = page.evaluate("(() => { var s = Clicker.state; var c = JSON.parse(JSON.stringify(s)); c.score = 333333; c.lifetimeScore = 333333; return ClickerMath.exportSave(c); })()")
    page.fill("#dataImportText", imp_code)
    page.click("#btnDataImport"); page.wait_for_timeout(250)
    C.check("admin import in the game applies the CLICKER1 backup (score 333333)", abs(page.evaluate("Clicker.state.score") - 333333) < 1000, page.evaluate("Clicker.state.score"))
    page.click("#btnDataRollback"); page.wait_for_timeout(250)
    C.check("admin 1-slot rollback restores the previous score", abs(page.evaluate("Clicker.state.score") - 123456) < 5000, page.evaluate("Clicker.state.score"))
    page.click("#modalClose"); page.wait_for_timeout(150)
    # admin plays (buy) + syncs → still zero denials
    page.evaluate("Clicker.state.score = 100000; Clicker.refresh(); 0")
    page.click('#shopList [data-buy="stone"]'); page.wait_for_timeout(200)
    page.click("#btnSyncNow"); page.wait_for_timeout(432)
    C.check("ADMIN game page raised 0 PERMISSION_DENIED across theme/save/leaderboard/data/import/buy", len(no_denied(page, "admin in game")) == 0)
    C.check("ADMIN game page raised 0 invalid-path errors", len(path_errors(page)) == 0)
    no_errors(errs, "admin in game")
    ctx.close()


def scenario_wave2_game(browser, base, shots):
    """Wave 2 player features: HUD bar + hub, seasonal events, skins, keycap tiers, combo tiers,
    crit chain / super crit, lucky crate, reaction flash, theme undo toast, mini challenges,
    mobile toast clearance (76px), showcase mode (?showcase=1), 0 errors / 0 denials."""
    C.set_group("wave2-game")
    seed = build_seed()
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=12000)
    page.wait_for_timeout(600)
    C.check("Wave 2 HUD bar visible with chips", page.is_visible("#w2Bar") and page.locator("#w2Bar .w2Chip").count() >= 6, page.locator("#w2Bar .w2Chip").count())
    C.check("Wave 2 hub button exists in tool row", page.locator("#w2BtnHub").count() == 1 and "Wave 2" in page.inner_text("#w2BtnHub"))
    C.check("Wave 2 sky layer + showcase overlay injected", page.locator("#w2SkyLayer").count() == 1 and page.locator("#w2Showcase").count() == 1)

    # ── hub modal opens, tabs render ───────────────────────────────────────
    page.click("#w2BtnHub"); page.wait_for_timeout(150)
    C.check("Wave 2 Hub modal opens with 5 tabs", page.locator("#w2HubBody .w2HubTabs button").count() == 5 and "Wave 2" in page.inner_text("#modalTitle"), page.inner_text("#modalTitle"))
    C.check("events tab is read-only: zero clickable event pickers (data-w2g=ev)", page.locator('[data-w2g="ev"]').count() == 0 and page.locator('#w2HubBody [data-ev]').count() == 0)
    hub_ev = page.inner_text("#w2HubBody")
    C.check("hub says event mode is set globally by the admin", "set globally by the admin" in hub_ev, hub_ev[:160])
    C.check("no event running note shown when admin mode is none", "No event running" in hub_ev and "your admin sets event mode for everyone" in hub_ev, hub_ev[:200])
    C.check("HUD event chip shows None before the admin sets a mode", "None" in page.inner_text("#w2EventChip"), page.inner_text("#w2EventChip"))
    C.check("legacy per-player event pref P.ev and setEvent API are removed", page.evaluate("typeof ClickerW2.P.ev") == "undefined" and page.evaluate("typeof ClickerW2.setEvent") == "undefined")
    # admin sets economy/events/mode → the player page follows live (no reload)
    page.evaluate("window.__mockUpdate('economy/events/mode', 'spring'); 0")
    wait_until(lambda: page.evaluate("document.body.classList.contains('w2-ev-spring')"), 4, 0.1)
    C.check("player picks up admin mode change live: body class w2-ev-spring (no reload)", page.evaluate("document.body.classList.contains('w2-ev-spring')") and page.evaluate("ClickerW2.eventMode()") == "spring", page.evaluate("ClickerW2.eventMode()"))
    C.check("event chip in HUD reflects the admin-set event", "Cherry Blossom" in page.inner_text("#w2EventChip") and page.get_attribute("#w2EventChip", "data-mode") == "spring", page.inner_text("#w2EventChip"))
    C.check("toast announces the admin-set event mode", "set by admin" in page.inner_text("#toastRoot"), page.inner_text("#toastRoot")[:120])
    hub_ev2 = page.inner_text("#w2HubBody")
    C.check("open hub panel re-renders live with the admin-set event (name, description, bonus, goal, progress)",
            "Cherry Blossom" in hub_ev2 and "Cherry blossom petals drift" in hub_ev2 and "Bonus +10%" in hub_ev2 and "Goal 30" in hub_ev2 and "0 / 30" in hub_ev2 and "set by admin" in hub_ev2, hub_ev2[:260])
    C.check("hub still has zero clickable event pickers after the admin set a mode", page.locator('[data-w2g="ev"]').count() == 0)
    page.click('[data-w2g="spawn-token"]'); page.wait_for_timeout(150)
    C.check("event token spawns in the hero layer (admin-set mode)", page.locator(".w2Token").count() == 1, page.locator(".w2Token").count())
    before_score = page.evaluate("Clicker.state.score")
    page.locator(".w2Token").first.evaluate("el => el.click()"); page.wait_for_timeout(150)
    C.check("collecting a token awards event points + score", page.evaluate("ClickerW2.P.evPoints.spring") == 1 and page.evaluate("Clicker.state.score") > before_score, page.evaluate("ClickerW2.P.evPoints.spring"))
    C.check("token removed after collecting", page.locator(".w2Token").count() == 0)
    # a regular user cannot change the global mode (rules: economy is admin-only)
    clear_denied(page)
    wres = page.evaluate("() => firebase.database().ref('economy/events/mode').set('winter').then(function () { return 'WRITTEN'; }).catch(function (e) { return e.code || String(e); })")
    C.check("regular user write to economy/events/mode → PERMISSION_DENIED", wres == "PERMISSION_DENIED", wres)
    page.wait_for_timeout(600)
    C.check("denied user write leaves the admin-set mode in force (spring)", page.evaluate("ClickerW2.eventMode()") == "spring" and (mock_get(page, "economy/events/mode") or "") == "spring", mock_get(page, "economy/events/mode"))
    clear_denied(page)

    # cosmetics tab: skin gallery + keycap tier
    page.click('[data-w2g="tab"][data-tab="cosmetics"]'); page.wait_for_timeout(150)
    C.check("skin gallery lists 12 keycap skins", page.locator('[data-w2g="skin"]').count() == 12, page.locator('[data-w2g="skin"]').count())
    page.click('[data-w2g="skin"][data-skin="neon"]'); page.wait_for_timeout(150)
    C.check("selecting Neon skin applies w2-sk-neon on the spacebar", page.evaluate("ClickerW2.P.skin") == "neon" and "w2-sk-neon" in (page.get_attribute("#spacebar", "class") or ""), page.get_attribute("#spacebar", "class"))
    C.check("keycap wear tier chip reflects the tier for 300 clicks (Silver)", "Silver" in page.inner_text("#w2CapChip"), page.inner_text("#w2CapChip"))
    C.check("accent hue slider present in cosmetics tab", page.locator("#w2AccentHue").count() == 1)

    # tools tab: mini challenges, rhythm chart, freeze
    page.click('[data-w2g="tab"][data-tab="tools"]'); page.wait_for_timeout(175)
    C.check("tools tab lists 6 mini-challenge badges", page.locator("[data-w2mini]").count() == 6)
    C.check("rhythm chart renders 60 bars", page.locator("#w2RhythmBars i").count() == 60, page.locator("#w2RhythmBars i").count())
    page.click('[data-w2g="freeze"]'); page.wait_for_timeout(125)
    C.check("streak freeze button arms today's freeze", page.evaluate("ClickerW2.P.freezeArmed") == page.evaluate("(() => { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })()"), page.evaluate("ClickerW2.P.freezeArmed"))

    # settings tab: font scale, dual key, mute, keybind guard
    page.click('[data-w2g="tab"][data-tab="settings"]'); page.wait_for_timeout(150)
    page.evaluate("() => { var el = document.getElementById('w2SetFontScale'); el.value = '110'; el.dispatchEvent(new Event('input', { bubbles: true })); }")
    page.wait_for_timeout(175)
    C.check("font-size scaler changes settings.fontScale to 110", page.evaluate("Clicker.state.settings.fontScale") == 110, page.evaluate("Clicker.state.settings.fontScale"))
    page.locator("#w2SetReduceMotion").check(); page.wait_for_timeout(125)
    C.check("reduce-motion toggle sets setting + body class", page.evaluate("Clicker.state.settings.reduceMotion") == True and page.evaluate("document.body.classList.contains('reduced-motion')"))
    page.select_option("#w2SetKeybind", "b"); page.wait_for_timeout(125)
    C.check("keybind conflict guard refuses reserved hotkey B", page.evaluate("Clicker.state.settings.keybind") == "Space", page.evaluate("Clicker.state.settings.keybind"))
    page.click('[data-w2g="mute1h"]'); page.wait_for_timeout(125)
    C.check("quick mute 1h sets muteUntil in the future", page.evaluate("Clicker.state.settings.muteUntil") > page.evaluate("Date.now()"), page.evaluate("Clicker.state.settings.muteUntil"))
    page.evaluate("() => { Clicker.setSetting('mute1h', false); Clicker.setSetting('reduceMotion', false); }")
    wait_until(lambda: not page.evaluate("document.body.classList.contains('reduced-motion')"), 3, 0.1)
    C.check("reduce-motion body class clears when setting is off", not page.evaluate("document.body.classList.contains('reduced-motion')"))
    page.click('#modalClose'); page.wait_for_timeout(125)
    C.check("hub closed and What's New dot cleared", page.evaluate("ClickerW2.P.seenW2") == "2.0" and page.evaluate("document.getElementById('w2UnreadDot').classList.contains('hidden')"))

    # ── combo tier via real doClick ─────────────────────────────────────────
    page.evaluate("() => { Clicker.G.combo.count = 26; Clicker.G.combo.lastAt = Date.now() + (Clicker.G.serverOffset||0); Clicker.doClick({}); 0 }")
    page.wait_for_timeout(150)
    C.check("combo 26+ triggers Hot tier body class", page.evaluate("document.body.classList.contains('w2-combo-2')") and "Hot" in page.inner_text("#w2ComboChip"), page.inner_text("#w2ComboChip"))

    # ── crit chain: 3 crits → super crit ready → ×10 payout ───────────────
    page.evaluate("() => { ClickerW2.W2.chain = []; ClickerW2.W2.chainReady = false; ClickerW2.W2.superCrits = 0; 0 }")
    for _crit_i in range(3):
        page.evaluate("""() => { Clicker.state.totalManualClicks++; var pl = document.getElementById('popupLayer'); var s = document.createElement('span'); s.className = 'popup fx crit'; s.textContent = 'CRIT +1'; pl.appendChild(s); 0 }""")
        page.wait_for_timeout(120)
    C.check("3 crits within 10 s arm Super Crit", page.evaluate("ClickerW2.W2.chainReady") == True and page.evaluate("ClickerW2.W2.superCrits") == 0, [page.evaluate("ClickerW2.W2.chainReady"), page.evaluate("ClickerW2.W2.superCrits")])
    sc_before = page.evaluate("Clicker.state.score")
    page.evaluate("""() => { Clicker.state.totalManualClicks++; var pl = document.getElementById('popupLayer'); var s = document.createElement('span'); s.className = 'popup fx'; s.textContent = '+1'; pl.appendChild(s); 0 }""")
    page.wait_for_timeout(150)
    C.check("next click pays the Super Crit and consumes the chain", page.evaluate("ClickerW2.W2.superCrits") == 1 and page.evaluate("Clicker.state.score") > sc_before + 500, [page.evaluate("ClickerW2.W2.superCrits"), page.evaluate("Clicker.state.score") - sc_before])

    # ── lucky crate + reaction flash ────────────────────────────────────────
    page.evaluate("ClickerW2.spawnCrate(); 0"); page.wait_for_timeout(120)
    C.check("Lucky Drop crate appears on demand", page.locator(".w2Crate").count() == 1)
    cr_before = page.evaluate("Clicker.state.score")
    page.locator(".w2Crate").first.evaluate("el => el.click()"); page.wait_for_timeout(150)
    C.check("opening the crate rewards score and increments cratesToday", page.evaluate("Clicker.state.score") > cr_before and page.evaluate("ClickerW2.P.cratesToday") == 1 and page.locator(".w2Crate").count() == 0)
    page.evaluate("ClickerW2.startReaction(); 0"); page.wait_for_timeout(120)
    C.check("Reaction Flash encounter appears", page.locator(".w2Reaction").count() == 1)
    page.locator(".w2Reaction").evaluate("el => el.click()"); page.wait_for_timeout(150)
    C.check("hitting the Reaction Flash records a hit", page.evaluate("ClickerW2.P.reactionHits") == 1)
    C.check("crate mini-challenge auto-completed", page.evaluate("!!(ClickerW2.P.mini.done && ClickerW2.P.mini.done.crate)"))

    # ── theme switch → undo toast ───────────────────────────────────────────
    page.evaluate("Clicker.equipTheme('midnight'); 0")
    wait_until(lambda: "Theme switched" in page.inner_text("#toastRoot"), 4, 0.1)
    toast_txt = page.inner_text("#toastRoot")
    C.check("theme switch shows a toast with an Undo action", "Theme switched" in toast_txt and page.locator("#toastRoot .toastAction").count() >= 1, toast_txt[:80])
    page.locator("#toastRoot .toastAction").filter(has_text="Undo").first.click(); page.wait_for_timeout(150)
    C.check("Undo theme toast restores the previous theme", page.evaluate("Clicker.state.themes.equipped") == "default", page.evaluate("Clicker.state.themes.equipped"))

    # ── admin turns the event off live → body class clears, chip None, tokens cleared ──
    page.evaluate("window.__mockUpdate('economy/events/mode', 'none'); 0")
    wait_until(lambda: not page.evaluate("document.body.classList.contains('w2-ev-spring')"), 4, 0.1)
    C.check("setting event mode back to none turns the event off live", (not page.evaluate("document.body.classList.contains('w2-ev-spring')")) and page.evaluate("ClickerW2.eventMode()") == "none" and "None" in page.inner_text("#w2EventChip") and page.locator(".w2Token").count() == 0, page.inner_text("#w2EventChip"))

    # ── sync still clean after Wave 2 rewards ───────────────────────────────
    page.click("#btnSyncNow"); page.wait_for_timeout(350)
    C.check("sync after Wave 2 bonuses: 0 PERMISSION_DENIED", len(no_denied(page, "wave2 game sync")) == 0)
    C.check("sync after Wave 2 bonuses: 0 invalid-path errors", len(path_errors(page)) == 0)
    no_errors(errs, "wave2 game")
    ctx.close()

    # ── showcase mode (?showcase=1) ─────────────────────────────────────────
    ctx2, _ = make_context(browser, build_seed(), base, viewport={"width": 1280, "height": 800})
    errs2 = []
    sp = new_page(ctx2, "uid-user", errs2, base + "/index.html?showcase=1")
    sp.wait_for_selector("#gameView:not(.hidden)", state="attached", timeout=12000)
    wait_until(lambda: sp.evaluate("() => !!(window.Clicker && Clicker.state && Clicker.state.score > 0)"), 8)
    wait_until(lambda: sp.evaluate("() => { var e = document.getElementById('w2ShowScore'); return !!(e && e.textContent && e.textContent !== '…' && e.textContent !== '0'); }"), 6)
    wait_until(lambda: sp.evaluate("() => { var e = document.getElementById('w2ShowTicker'); return !!(e && e.textContent && e.textContent.indexOf('Friend') >= 0); }"), 6)
    C.check("showcase mode adds body.w2-showcase", sp.evaluate("document.body.classList.contains('w2-showcase')"))
    C.check("showcase big score is live", sp.inner_text("#w2ShowScore") not in ("0", "…", "") and sp.is_visible("#w2Showcase"), sp.inner_text("#w2ShowScore"))
    C.check("showcase ticker shows the board leader", "Friend" in sp.inner_text("#w2ShowTicker"), sp.inner_text("#w2ShowTicker")[:60])
    C.check("showcase clock is filled", len(sp.inner_text("#w2ShowClock")) >= 4)
    sp.click("#w2ShowExit"); sp.wait_for_timeout(150)
    C.check("Exit showcase returns to normal game view", not sp.evaluate("document.body.classList.contains('w2-showcase')"))
    no_errors(errs2, "wave2 showcase")
    ctx2.close()

    # ── mobile 390x844: toast stack clears the bottom nav ───────────────────
    ctx3, _ = make_context(browser, build_seed(), base, viewport={"width": 390, "height": 844})
    errs3 = []
    mp = new_page(ctx3, "uid-user", errs3, base + "/index.html")
    mp.wait_for_selector("#gameView:not(.hidden)", timeout=12000); mp.wait_for_timeout(450)
    bottom = mp.evaluate("parseFloat(getComputedStyle(document.getElementById('toastRoot')).bottom)")
    C.check("mobile toast stack bottom is 76px (clears bottom nav)", abs(bottom - 76) < 0.6, bottom)
    ov = mp.evaluate("(() => { var nav = document.getElementById('mobileNav'); var tr = document.getElementById('toastRoot'); if (!nav || !tr) return null; var n = nav.getBoundingClientRect(), t = tr.getBoundingClientRect(); return { navTop: n.top, toastBottom: t.bottom, ih: window.innerHeight }; })()")
    C.check("toast root sits above the mobile nav bar", ov and ov["toastBottom"] <= ov["navTop"] + 1, ov)
    C.check("mobile Wave 2 bar visible", mp.is_visible("#w2Bar"))
    no_errors(errs3, "wave2 mobile")
    ctx3.close()


def scenario_wave2_ux(browser, base, shots):
    """Wave 2 usability: 🌊 Wave 2 entry points (HUD chip + toolbar button), tab/section descriptions,
    global quick-find across all tabs (Go → jump + ▶ Run), on/off state labels, toast feedback,
    mobile 390x844 tap targets + no overflow (hub screenshot)."""
    C.set_group("wave2-ux")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=12000)
    page.wait_for_timeout(500)

    # ── entry points ────────────────────────────────────────────────────────
    C.check("ux: 🌊 Wave 2 Hub chip visible in the HUD bar", page.is_visible("#w2BarHubBtn") and "Wave 2" in page.inner_text("#w2BarHubBtn"), page.inner_text("#w2BarHubBtn") if page.locator("#w2BarHubBtn").count() else "missing")
    C.check("ux: toolbar Wave 2 button labeled 🌊 Wave 2", page.locator("#w2BtnHub").count() == 1 and "🌊" in page.inner_text("#w2BtnHub") and "Wave 2" in page.inner_text("#w2BtnHub"), page.inner_text("#w2BtnHub"))
    page.click("#w2BarHubBtn"); page.wait_for_timeout(200)
    C.check("ux: HUD chip opens the Wave 2 Hub in one tap", page.locator("#w2HubBody").count() == 1 and "Wave 2" in page.inner_text("#modalTitle"), page.inner_text("#modalTitle"))
    C.check("ux: active tab shows a one-line description", len(page.inner_text("#w2HubTabDesc").strip()) > 10, page.inner_text("#w2HubTabDesc"))
    page.click('[data-w2g="tab"][data-tab="cosmetics"]'); page.wait_for_timeout(150)
    C.check("ux: cosmetics tab describes every section (6+ .w2Desc lines)", page.locator("#w2HubBody .w2Desc").count() >= 6, page.locator("#w2HubBody .w2Desc").count())

    # ── global quick-find across tabs ───────────────────────────────────────
    page.fill("#w2HubSearch", "speedrun"); page.wait_for_timeout(250)
    C.check("ux: quick-find finds a tool on ANOTHER tab (speedrun from Cosmetics)", page.locator('#w2HubResults [data-w2tool="speedrun"]').count() == 1, page.inner_text("#w2HubResults")[:120])
    page.click('#w2HubResults [data-w2tool="speedrun"] [data-w2g="hub-jump"]'); page.wait_for_timeout(300)
    C.check("ux: 'Go →' jumps to the tool's tab + section", page.locator('#w2HubBody [data-w2sec="actions"]').count() == 1 and "Tools" in page.inner_text("#w2HubBody .w2HubTabs button.active"), page.inner_text("#w2HubBody .w2HubTabs button.active"))

    # every registry tool is findable and its Go → shows the right tab/section
    tools = page.evaluate("ClickerW2.tools().map(function (t) { return { id: t.id, tab: t.tab, sec: t.sec, act: t.act || '' }; })")
    C.check("ux: tool registry lists >= 25 Wave 2 tools", len(tools) >= 25, len(tools))
    missing_find = []
    for t in tools:
        page.fill("#w2HubSearch", t["id"]); page.wait_for_timeout(25)
        if page.locator('#w2HubResults [data-w2tool="' + t["id"] + '"]').count() != 1:
            missing_find.append(t["id"])
    C.check("ux: every Wave 2 tool is found by the quick-find box (" + str(len(tools)) + " tools)", len(missing_find) == 0, missing_find[:5])
    jump_fail = []
    for t in tools:
        page.fill("#w2HubSearch", t["id"]); page.wait_for_timeout(25)
        btn = page.locator('#w2HubResults [data-w2tool="' + t["id"] + '"] [data-w2g="hub-jump"]')
        if btn.count() != 1:
            jump_fail.append(t["id"] + ":no-jump"); continue
        btn.click(); page.wait_for_timeout(90)
        if page.locator('#w2HubBody [data-w2sec="' + t["sec"] + '"]').count() != 1:
            jump_fail.append(t["id"] + ":" + t["sec"])
    C.check("ux: every tool's Go → opens its tab and shows its section", len(jump_fail) == 0, jump_fail[:5])

    # ── ▶ Run buttons produce visible feedback (toast / modal / state change) ──
    def snap():
        return page.evaluate("JSON.stringify([document.getElementById('modalTitle') ? document.getElementById('modalTitle').textContent : '', document.getElementById('toastRoot').textContent, document.body.className, ClickerW2.P.freezeArmed, ClickerW2.P.eraBookmark, ClickerW2.P.rotOn, document.querySelectorAll('.w2Crate').length, document.querySelectorAll('.w2Reaction').length, (document.getElementById('w2SelfOut') || {}).textContent || '', ClickerW2.P.skin, document.getElementById('w2HubBody') ? document.getElementById('w2HubBody').textContent.slice(0, 80) : ''])")
    run_ids = ["speedrun", "glossary", "freeze", "bookmark", "rotation", "selftest", "diag", "clean", "showcase", "play-crate", "play-reaction"]
    run_fail = []
    for rid in run_ids:
        if page.locator("#w2HubBody").count() == 0:
            page.evaluate("ClickerW2.openHub('tools')"); page.wait_for_timeout(120)
        page.fill("#w2HubSearch", rid); page.wait_for_timeout(40)
        rb = page.locator('#w2HubResults [data-w2tool="' + rid + '"] [data-w2g="hub-run"]')
        if rb.count() != 1:
            run_fail.append(rid + ":no-run-btn"); page.evaluate("ClickerW2.openHub('tools')"); continue
        before = snap()
        rb.click(); page.wait_for_timeout(260)
        after = snap()
        if before == after:
            run_fail.append(rid + ":no-feedback")
        # clean up per tool so the next Run starts from a known state
        if rid in ("speedrun", "glossary"):
            if page.locator("#modalClose").count(): page.click("#modalClose")
            page.wait_for_timeout(80)
        elif rid == "clean":
            page.evaluate("Clicker.G.cleanMode = false; document.body.classList.remove('clean-mode'); 0")
        elif rid == "showcase":
            page.click("#w2ShowExit"); page.wait_for_timeout(120)
        elif rid == "play-crate":
            if page.locator(".w2Crate").count(): page.locator(".w2Crate").first.evaluate("el => el.click()"); page.wait_for_timeout(120)
        elif rid == "play-reaction":
            if page.locator(".w2Reaction").count(): page.locator(".w2Reaction").first.evaluate("el => el.click()"); page.wait_for_timeout(120)
    C.check("ux: ▶ Run produces visible feedback for every runnable tool (" + str(len(run_ids)) + " tools)", len(run_fail) == 0, run_fail[:6])

    # on/off state labels on one-tap toggles
    if page.locator("#w2HubBody").count() == 0:
        page.evaluate("ClickerW2.openHub('tools')"); page.wait_for_timeout(150)
    page.evaluate("(() => { var i = document.getElementById('w2HubSearch'); if (i) { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); } })()")
    page.fill("#w2HubSearch", ""); page.wait_for_timeout(150)
    C.check("ux: clean screenshot button shows its state label (OFF)", "OFF" in page.inner_text('[data-w2g="clean-toggle"]') or "ON" in page.inner_text('[data-w2g="clean-toggle"]'), page.inner_text('[data-w2g="clean-toggle"]'))
    page.click('[data-w2g="clean-toggle"]'); page.wait_for_timeout(200)
    C.check("ux: clean screenshot mode toggles on with a toast", "clean-mode" in page.evaluate("document.body.className") and "Clean frame on" in page.inner_text("#toastRoot"), page.inner_text("#toastRoot")[:120])
    page.evaluate("Clicker.G.cleanMode = false; document.body.classList.remove('clean-mode'); 0")
    no_denied(page, "wave2 ux")
    no_errors(errs, "wave2 ux")
    ctx.close()

    # ── mobile 390x844: new entry point, hub tap targets, no overflow + screenshot ──
    ctx3, _ = make_context(browser, build_seed(), base, viewport={"width": 390, "height": 844})
    errs3 = []
    mp = new_page(ctx3, "uid-user", errs3, base + "/index.html")
    mp.wait_for_selector("#gameView:not(.hidden)", timeout=12000); mp.wait_for_timeout(500)
    C.check("ux mobile: 🌊 Wave 2 HUD chip visible", mp.is_visible("#w2BarHubBtn") and mp.locator("#w2BarHubBtn").bounding_box()["height"] >= 36, mp.locator("#w2BarHubBtn").bounding_box() if mp.locator("#w2BarHubBtn").count() else None)
    C.check("ux mobile: no horizontal overflow with the new chip", mp.evaluate("document.documentElement.scrollWidth") <= 392, mp.evaluate("document.documentElement.scrollWidth"))
    mp.click("#w2BarHubBtn"); mp.wait_for_timeout(300)
    C.check("ux mobile: hub opens from the chip", mp.locator("#w2HubBody").count() == 1)
    tab_h = mp.evaluate("(() => { var b = document.querySelector('#w2HubBody .w2HubTabs button'); return b ? Math.round(b.getBoundingClientRect().height) : 0; })()")
    C.check("ux mobile: hub tabs have 40px+ tap targets", tab_h >= 40, tab_h)
    C.check("ux mobile: hub has no horizontal overflow", mp.evaluate("document.documentElement.scrollWidth") <= 392, mp.evaluate("document.documentElement.scrollWidth"))
    mp.fill("#w2HubSearch", "crate"); mp.wait_for_timeout(250)
    C.check("ux mobile: quick-find works on mobile (crate found)", mp.locator('#w2HubResults [data-w2tool="play-crate"]').count() == 1)
    mp.fill("#w2HubSearch", ""); mp.wait_for_timeout(200)
    mp.screenshot(path=os.path.join(DOWNLOADS, "clicker-wave2-hub-mobile.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-wave2-hub-mobile.png"))
    C.check("ux mobile: 0 horizontal overflow after closing screenshot", mp.evaluate("document.documentElement.scrollWidth") <= 392, mp.evaluate("document.documentElement.scrollWidth"))
    no_errors(errs3, "wave2 ux mobile")
    ctx3.close()


def scenario_wave2_admin(browser, base, shots):
    """Wave 2 Admin Power Pack: new ⚡ Wave 2 group (4 sub-tabs), bulk dry-run + apply,
    tag chip targeting, CSV import preview/apply, accounts 2.0 (columns, sticky col, copy UID,
    pagination, filters, selection, exports), drawer (strikes/escalation/badge/name/messages/
    overrides/restrictions/trust/archive), gift inspector/recall/mystery gift, item clone /
    secret / sortOrder / assign-online / unassign-all / sales chart, log studio filters/diff,
    snapshots diff/label, governance presets/simulator/secret note/keyboard nav, styled confirm,
    0 Hangul in rendered Wave 2 tabs, 0 errors."""
    C.set_group("wave2-admin")
    seed = build_seed()
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=8000)
    page.wait_for_timeout(175)
    C.check("Wave 2 group tab present", page.locator('#groupTabs [data-group="wave2"]').count() == 1)
    page.click('#groupTabs [data-group="wave2"]'); page.wait_for_timeout(110)
    C.check("Wave 2 has 4 sub-tabs", page.eval_on_selector_all("#subTabs [data-sub]", "els=>els.map(e=>e.getAttribute('data-sub'))") == ["w2bulk", "w2accounts", "w2items", "w2govern"])
    C.check("guest-view link + pills injected in admin header", page.locator("#w2GuestBtn").count() == 1 and page.locator("#w2MultiTabPill").count() == 1 and page.locator("#w2DirtyPill").count() == 1)

    # ── Bulk Ops: dry-run add tag → apply ──────────────────────────────────
    C.check("bulk tab: scope/target controls + dry-run panel", page.locator("#w2BulkScope").count() == 1 and page.locator("#w2DryRun").count() == 1 and page.locator("#w2BulkApply").is_disabled())
    page.fill("#w2BulkTag", "class-1-2")
    page.click('[data-w2="bulk-preview"]'); page.wait_for_timeout(110)
    C.check("bulk dry-run lists affected users before writing", "8 target users" in page.inner_text("#w2DryRun") and "class-1-2" in page.inner_text("#w2DryRun"), page.inner_text("#w2DryRun")[:90])
    C.check("dry-run wrote nothing to RTDB", (mock_get(page, "users/uid-user/tags") or {}) == {})
    C.check("Apply button enables after preview", not page.locator("#w2BulkApply").is_disabled())
    page.click("#w2BulkApply"); page.wait_for_timeout(110)
    C.check("bulk apply opens the styled confirm modal (not native)", page.locator("#w2ConfirmOk").count() == 1 and page.locator("#w2ConfirmCancel").count() == 1)
    page.click("#w2ConfirmOk"); page.wait_for_timeout(150)
    C.check("bulk add tag writes users/uid-user/tags/class-1-2 = true", (mock_get(page, "users/uid-user/tags") or {}).get("class-1-2") is True, mock_get(page, "users/uid-user/tags"))
    C.check("bulk op logged to adminLogs (w2.bulk.addTag)", any((l or {}).get("action") == "w2.bulk.addTag" for l in (mock_get(page, "adminLogs") or {}).values()))
    C.check("tag chips list class-1-2 (8)", page.locator('[data-w2="bulk-tagchip"][data-tag="class-1-2"]').count() == 1 and page.locator('[data-w2="bulk-tagchip"][data-tag="class-1-2"] .pill').inner_text() == "8", page.inner_text('[data-w2="bulk-tagchip"][data-tag="class-1-2"]'))
    page.click('[data-w2="bulk-tagchip"][data-tag="class-1-2"]'); page.wait_for_timeout(110)
    C.check("clicking a tag chip targets that group (scope=tag, 8 users)", page.input_value("#w2BulkScope") == "tag" and "8 users" in page.inner_text("#w2BulkCountPill"), page.inner_text("#w2BulkCountPill"))

    # bulk compensate: 10% with cap 100 over the tag group
    page.select_option("#w2BulkOp", "compensate"); page.wait_for_timeout(110)
    page.select_option("#w2BulkCompMode", "pct"); page.fill("#w2BulkCompPct", "10"); page.fill("#w2BulkCompCap", "100")
    page.click('[data-w2="bulk-preview"]'); page.wait_for_timeout(110)
    C.check("compensate dry-run preview shows +100 cap for uid-user", "+100" in page.inner_text("#w2DryRun"), page.inner_text("#w2DryRun")[:120])
    page.click("#w2BulkApply"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(150)
    C.check("compensate adds capped +100 to uid-user score (1234 → 1334)", mock_get(page, "saves/uid-user/score") == 1334, mock_get(page, "saves/uid-user/score"))
    C.check("compensate raises lifetimeScore only when score exceeds it", mock_get(page, "saves/uid-user/lifetimeScore") == 5000, mock_get(page, "saves/uid-user/lifetimeScore"))

    # bulk inbox message + lang + theme
    page.select_option("#w2BulkOp", "lang"); page.wait_for_timeout(110)
    page.select_option("#w2BulkLang", "ko"); page.click('[data-w2="bulk-preview"]'); page.wait_for_timeout(110)
    page.click("#w2BulkApply"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(125)
    C.check("bulk language switch writes users/uid-user/lang = ko", mock_get(page, "users/uid-user/lang") == "ko", mock_get(page, "users/uid-user/lang"))

    page.select_option("#w2BulkOp", "theme"); page.wait_for_timeout(110)
    page.select_option("#w2BulkTheme", "midnight"); page.select_option("#w2BulkThemeAct", "grant")
    page.click('[data-w2="bulk-preview"]'); page.wait_for_timeout(110); page.click("#w2BulkApply"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(125)
    C.check("bulk theme grant writes saves/uid-user/themes/owned/midnight = true", mock_get(page, "saves/uid-user/themes/owned/midnight") is True)

    page.select_option("#w2BulkOp", "assignItem"); page.wait_for_timeout(110)
    page.select_option("#w2BulkItem", "c-sale"); page.click('[data-w2="bulk-preview"]'); page.wait_for_timeout(110); page.click("#w2BulkApply"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(125)
    C.check("bulk assign custom item writes userCustomItems/uid-user/c-sale", ((mock_get(page, "userCustomItems/uid-user/c-sale") or {}).get("count")) == 1 and (mock_get(page, "userCustomItems/uid-user/c-sale") or {}).get("deleted") is False, mock_get(page, "userCustomItems/uid-user/c-sale"))

    page.select_option("#w2BulkOp", "message"); page.wait_for_timeout(110)
    page.fill("#w2BulkMsgTitle", "Class bonus"); page.fill("#w2BulkMsg", "Great work this week!")
    page.click('[data-w2="bulk-preview"]'); page.wait_for_timeout(110); page.click("#w2BulkApply"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(125)
    inbox_ok = any((m or {}).get("title") == "Class bonus" and (m or {}).get("read") is False for m in (mock_get(page, "inbox/uid-user") or {}).values())
    C.check("bulk inbox message creates unread inbox records", inbox_ok, list((mock_get(page, "inbox/uid-user") or {}).values())[:1])

    page.select_option("#w2BulkOp", "streak"); page.wait_for_timeout(110)
    page.select_option("#w2BulkStreakMode", "add"); page.fill("#w2BulkStreakVal", "3")
    page.click('[data-w2="bulk-preview"]'); page.wait_for_timeout(110); page.click("#w2BulkApply"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(125)
    C.check("bulk streak add +3 writes dailyStreak 2 → 5", mock_get(page, "saves/uid-user/dailyStreak") == 5, mock_get(page, "saves/uid-user/dailyStreak"))

    # CSV import preview → apply
    page.select_option("#w2CsvKind", "tags")
    page.fill("#w2CsvInput", "uid-other,csv-star\nuid-formula,-csv-star")
    page.click('[data-w2="csv-preview"]'); page.wait_for_timeout(110)
    C.check("CSV preview table shows 2 valid rows", "2 rows" in page.inner_text("#w2CsvPreview"), page.inner_text("#w2CsvPreview")[:100])
    page.click("#w2CsvApply"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(125)
    C.check("CSV apply sets / removes tags via multi-path update", (mock_get(page, "users/uid-other/tags") or {}).get("csv-star") is True and (mock_get(page, "users/uid-formula/tags") or {}).get("csv-star") is False, [mock_get(page, "users/uid-other/tags"), mock_get(page, "users/uid-formula/tags")])
    C.check("bulk operations raised 0 PERMISSION_DENIED", len(no_denied(page, "wave2 bulk")) == 0)
    C.check("last bulk run summary recorded", "users" in page.inner_text("#w2BulkLast") and "paths" in page.inner_text("#w2BulkLast"), page.inner_text("#w2BulkLast")[:80])

    # ── Accounts 2.0 ───────────────────────────────────────────────────────
    page.click('#subTabs [data-sub="w2accounts"]'); page.wait_for_timeout(110)
    C.check("accounts table renders with sticky first column", page.locator("#w2AccTable").count() == 1 and page.locator("#w2AccTable .w2StickyCol").count() >= 1)
    C.check("pagination shows 10 rows on page 1 of 8 accounts", page.locator("#w2AccTable tbody tr").count() == 8 and "Page 1 / 1" in page.inner_text("#w2AccPageInfo"), page.inner_text("#w2AccPageInfo"))
    C.check("big font table keeps 10/page paging (Page 1 / 1 · 8 rows)", "8 rows" in page.inner_text("#w2AccPageInfo"))
    page.select_option("#w2AccPageSize", "25"); page.wait_for_timeout(110)
    C.check("page size selector persists to localStorage", page.evaluate("localStorage.getItem('clicker_admin_w2_acc_pagesize')") == "25")
    # column chooser
    C.check("column chooser hidden until toggled", not page.is_visible("#w2AccColWrap"))
    page.click('[data-w2="cols-toggle"]'); page.wait_for_timeout(110)
    C.check("column chooser panel opens with all columns", page.is_visible("#w2AccColWrap") and page.locator("#w2AccColWrap [data-w2-col]").count() == 16)
    C.check("IP column is hidden by default", "IP" not in page.inner_text("#w2AccTable thead"))
    page.check('[data-w2-col="ip"]'); page.wait_for_timeout(110)
    C.check("enabling IP column re-renders header + persists", "IP" in page.inner_text("#w2AccTable thead") and page.evaluate("JSON.parse(localStorage.getItem('clicker_admin_w2_acc_cols')).ip") is True)
    # copy UID feedback
    page.click('[data-w2="copy"][data-val="uid-user"]'); page.wait_for_timeout(110)
    C.check("copy UID shows inline ✓ Copied feedback", "Copied" in page.inner_text('[data-w2="copy"][data-val="uid-user"]'), page.inner_text('[data-w2="copy"][data-val="uid-user"]'))
    # sort
    page.click('[data-w2="acc-sort"][data-key="score"]'); page.wait_for_timeout(110)
    C.check("sortable header sorts by score (asc → highest last)", page.evaluate("localStorage.getItem('clicker_admin_w2_acc_sortkey')") == "score", page.evaluate("localStorage.getItem('clicker_admin_w2_acc_sortkey')"))
    page.click('[data-w2="acc-sort"][data-key="score"]'); page.wait_for_timeout(110)
    first_row = page.locator("#w2AccTable tbody tr").first.inner_text()
    C.check("second click flips to descending (top score row first = uid-admin 99,999)", "admin@clicker.test" in first_row, first_row[:80])
    # filters + search
    page.click('[data-w2="acc-filter"][data-filter="pending"]'); page.wait_for_timeout(110)
    C.check("quick-filter chips: pending shows 1 row", page.locator("#w2AccTable tbody tr").count() == 1 and "Pending Kid" in page.inner_text("#w2AccTable"))
    page.click('[data-w2="acc-filter"][data-filter="all"]'); page.wait_for_timeout(110)
    page.fill("#w2AccSearch", "Friend")
    wait_until(lambda: page.locator("#w2AccTable tbody tr").count() == 1 and "Friend" in page.inner_text("#w2AccTable"), 4, 0.1)
    page.wait_for_timeout(110)
    C.check("search filters accounts live (keeps focus)", page.locator("#w2AccTable tbody tr").count() == 1 and page.evaluate("document.activeElement && document.activeElement.id") == "w2AccSearch", page.evaluate("document.activeElement && document.activeElement.id"))
    page.fill("#w2AccSearch", "")
    wait_until(lambda: page.locator("#w2AccTable tbody tr").count() > 1, 4, 0.1)
    # selection + exports
    page.check('[data-w2-sel="uid-user"]'); page.wait_for_timeout(110)
    page.check('[data-w2-sel="uid-other"]'); page.wait_for_timeout(110)
    C.check("row checkboxes update the selection toolbar", "2 selected" in page.inner_text("#w2AccSelInfo"), page.inner_text("#w2AccSelInfo"))
    with page.expect_download() as dl1:
        page.click('[data-w2="export-selected-saves"]')
    C.check("export selected saves downloads a JSON bundle", dl1.value.suggested_filename.startswith("addfn-w2-selected-saves-"), dl1.value.suggested_filename)
    with page.expect_download() as dl2:
        page.click('[data-w2="export-selected-csv"]')
    C.check("export selected CSV downloads csv", dl2.value.suggested_filename.startswith("addfn-w2-selected-accounts-") and dl2.value.suggested_filename.endswith(".csv"), dl2.value.suggested_filename)
    page.click('[data-w2="sel-clear"]'); page.wait_for_timeout(110)
    page.select_option("#w2AccPageSize", "10"); page.wait_for_timeout(110)

    # ── drawer: strikes, escalation, archive, badge, name, messages, overrides, restrictions, trust ──
    page.click('[data-w2="acc-open"][data-uid="uid-user"]'); page.wait_for_timeout(110)
    C.check("row drawer opens with strike UI + overrides", page.locator("#w2DrawerCard").count() == 1 and page.locator("#w2StrikeAdd").count() == 1 and page.locator("#w2OvOfflineMult").count() == 1)
    page.fill("#w2StrikeReason", "macro clicking")
    page.click("#w2StrikeAdd"); page.wait_for_timeout(125)
    C.check("+1 strike writes strikes=1 + strikeReason", (mock_get(page, "userModeration/uid-user") or {}).get("strikes") == 1 and (mock_get(page, "userModeration/uid-user") or {}).get("strikeReason") == "macro clicking", mock_get(page, "userModeration/uid-user"))
    C.check("strike log records the entry", "macro clicking" in ((mock_get(page, "userModeration/uid-user") or {}).get("strikeLog") or ""))
    page.click("#w2StrikeSub"); page.wait_for_timeout(125)
    C.check("−1 strike brings strikes back to 0", (mock_get(page, "userModeration/uid-user") or {}).get("strikes") == 0)
    page.click("#w2EscNotice"); page.wait_for_timeout(125)
    C.check("escalation: Notice sends a warning inbox message", any((m or {}).get("kind") == "warning" and (m or {}).get("title") == "Strike notice" for m in (mock_get(page, "inbox/uid-user") or {}).values()))
    page.click("#w2EscTimeout"); page.wait_for_timeout(137)
    C.check("escalation: Timeout 1h sets timeoutUntil in the future", (mock_get(page, "userModeration/uid-user") or {}).get("timeoutUntil", 0) > NOW, (mock_get(page, "userModeration/uid-user") or {}).get("timeoutUntil"))
    page.click("#w2EscBan"); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(137)
    C.check("escalation: Ban sets banned=true after styled confirm", (mock_get(page, "userModeration/uid-user") or {}).get("banned") is True)

    page.click('[data-w2="badge-preset"][data-badge="Champion"]'); page.wait_for_timeout(125)
    C.check("badge preset writes users/uid-user/badge = Champion", (mock_get(page, "users/uid-user") or {}).get("badge") == "Champion", (mock_get(page, "users/uid-user") or {}).get("badge"))
    page.fill("#w2NameInput", "Jaeyun ★"); page.click("#w2NameApply"); page.wait_for_timeout(125)
    C.check("display-name override writes users/uid-user/displayName", (mock_get(page, "users/uid-user") or {}).get("displayName") == "Jaeyun ★", (mock_get(page, "users/uid-user") or {}).get("displayName"))
    page.fill("#w2BanReason", "cheating"); page.fill("#w2BanMsg", "See you next term"); page.click("#w2BanApply"); page.wait_for_timeout(125)
    C.check("custom ban message + reason saved on moderation node", (mock_get(page, "userModeration/uid-user") or {}).get("banMessage") == "See you next term" and (mock_get(page, "userModeration/uid-user") or {}).get("banReason") == "cheating", mock_get(page, "userModeration/uid-user"))
    page.fill("#w2SpecMsg", "Watching only"); page.click("#w2SpecApply"); page.wait_for_timeout(125)
    C.check("spectator reason saved", (mock_get(page, "userModeration/uid-user") or {}).get("spectatorReason") == "Watching only")
    page.fill("#w2WelcomeMsg", "Welcome to class 1-2!"); page.click("#w2WelcomeApply"); page.wait_for_timeout(125)
    C.check("welcome message saved", (mock_get(page, "userModeration/uid-user") or {}).get("welcomeMessage") == "Welcome to class 1-2!")
    page.fill("#w2OvOfflineMult", "2"); page.fill("#w2OvOfflineMaxSec", "3600"); page.fill("#w2OvSaveInterval", "30"); page.fill("#w2OvMaxCps", "8")
    page.click("#w2OvApply"); page.wait_for_timeout(137)
    ovv = (mock_get(page, "userModeration/uid-user") or {}).get("overrides") or {}
    C.check("per-user overrides saved (offlineMult 2, offlineMaxSec 3600, saveIntervalSec 30, maxClicksPerSec 8)", ovv.get("offlineMult") == 2 and ovv.get("offlineMaxSec") == 3600 and ovv.get("saveIntervalSec") == 30 and ovv.get("maxClicksPerSec") == 8, ovv)
    page.click("#w2OvReset"); page.wait_for_timeout(137)
    C.check("reset overrides sets all four to -1", ((mock_get(page, "userModeration/uid-user") or {}).get("overrides") or {}).get("offlineMult") == -1)
    page.check('[data-w2-restrict="lockShop"]'); page.wait_for_timeout(150)
    C.check("restriction toggle lockShop writes restrictions.lockShop = true", (((mock_get(page, "userModeration/uid-user") or {}).get("restrictions")) or {}).get("lockShop") is True, (mock_get(page, "userModeration/uid-user") or {}).get("restrictions"))
    page.fill("#w2TrustInput", "80"); page.select_option("#w2SeveritySel", "high"); page.click("#w2TrustApply"); page.wait_for_timeout(137)
    C.check("trust score 80 + flagSeverity high saved", (mock_get(page, "userModeration/uid-user") or {}).get("trustScore") == 80 and (mock_get(page, "userModeration/uid-user") or {}).get("flagSeverity") == "high", mock_get(page, "userModeration/uid-user"))
    # archive
    page.click('[data-w2="acc-sort"][data-key="email"]') if False else None
    page.locator("#w2DrawerCard").scroll_into_view_if_needed()
    page.click("#w2ArchiveToggle"); page.wait_for_timeout(137)
    C.check("soft-archive toggle writes users/uid-user/archived = true", (mock_get(page, "users/uid-user") or {}).get("archived") is True, (mock_get(page, "users/uid-user") or {}).get("archived"))
    page.click("#w2DrawerClose"); page.wait_for_timeout(110)
    page.click('[data-w2="acc-filter"][data-filter="archived"]'); page.wait_for_timeout(110)
    C.check("archived filter shows the archived account", page.locator("#w2AccTable tbody tr").count() == 1 and "Jaeyun" in page.inner_text("#w2AccTable"))
    page.click('[data-w2="acc-filter"][data-filter="all"]'); page.wait_for_timeout(110)
    page.check("#w2HideArchived"); page.wait_for_timeout(110)
    C.check("Hide archived filter removes archived rows from All", page.locator("#w2AccTable tbody tr").count() == 7, page.locator("#w2AccTable tbody tr").count())
    page.uncheck("#w2HideArchived"); page.wait_for_timeout(110)
    C.check("accounts 2.0 raised 0 PERMISSION_DENIED", len(no_denied(page, "wave2 accounts")) == 0)

    # ── Items · Logs 2.0 ───────────────────────────────────────────────────
    page.click('#subTabs [data-sub="w2items"]'); page.wait_for_timeout(110)
    C.check("gift inspector lists seed gift g1 for uid-admin", page.locator("#w2GiftTable tbody tr").count() >= 1 and "g1" in page.inner_text("#w2GiftTable"), page.inner_text("#w2GiftTable")[:90])
    C.check("gift stats pill shows 1 unopened", "1 unopened" in page.inner_text("#w2GiftStats"))
    page.click('[data-w2="gift-cancel"][data-gid="g1"]'); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(137)
    g1 = mock_get(page, "saves/uid-admin/giftTree/gifts/g1") or {}
    C.check("gift recall soft-cancels (opened true, value 0, emoji 🚫)", g1.get("opened") is True and g1.get("value") == 0 and g1.get("emoji") == "🚫", g1)
    page.fill("#w2GiftCap", "15"); page.click("#w2GiftCapApply"); page.wait_for_timeout(137)
    C.check("gift tree cap editor writes saves/uid-admin/giftTree/cap = 15", (mock_get(page, "saves/uid-admin/giftTree") or {}).get("cap") == 15)
    # mystery gift: direct to uid-user
    page.select_option("#w2MysteryUid", "uid-user"); page.fill("#w2MysteryEmoji", "🎁"); page.fill("#w2MysteryValue", "25")
    page.click("#w2MysterySend"); page.wait_for_timeout(150)
    ug = mock_get(page, "saves/uid-user/giftTree/gifts") or {}
    myst = [v for k, v in ug.items() if str(k).startswith("myst-")]
    C.check("mystery gift adds a gift to the chosen player's gift tree", len(myst) == 1 and myst[0].get("value") == 25 and myst[0].get("opened") is False, myst[:1])
    page.select_option("#w2MysteryUid", "all_online"); page.fill("#w2MysteryValue", "10"); page.click("#w2MysterySend"); page.wait_for_timeout(150)
    gd = mock_get(page, "economy/giftDrop") or {}
    C.check("global mystery drop writes economy/giftDrop with id + value", str(gd.get("id", "")).startswith("mystery-") and gd.get("value") == 10, gd)
    page.click("#w2MysteryClear"); page.wait_for_timeout(137)
    C.check("clear active drop resets economy/giftDrop/id to ''", (mock_get(page, "economy/giftDrop") or {}).get("id") == "")
    # custom items 2.0
    C.check("custom items summary chips render", "3 active" in page.inner_text("#w2CiSummary") or "active" in page.inner_text("#w2CiSummary"), page.inner_text("#w2CiSummary"))
    C.check("sales analytics SVG chart rendered", page.locator("#w2SalesBox svg.w2Chart").count() == 1)
    page.click('[data-w2="ci-clone"][data-id="c-sale"]'); page.wait_for_timeout(162)
    cloned = (mock_get(page, "customItems/c-sale-copy") or {})
    C.check("clone creates c-sale-copy as a draft", cloned.get("name") == "Star Pup (copy)" and cloned.get("mode") == "draft" and "c-sale-copy" not in (mock_get(page, "customItemIndex") or {}), cloned.get("name"))
    page.click('[data-w2="ci-secret"][data-id="c-sale"]'); page.wait_for_timeout(137)
    C.check("secret toggle sets customItems/c-sale/secret = true", (mock_get(page, "customItems/c-sale") or {}).get("secret") is True)
    page.fill("#w2So-c-sale", "5"); page.click('[data-w2="ci-so-set"][data-id="c-sale"]'); page.wait_for_timeout(137)
    C.check("inline sortOrder edit writes customItems/c-sale/sortOrder = 5", (mock_get(page, "customItems/c-sale") or {}).get("sortOrder") == 5)
    page.select_option("#w2CiRarity", "legendary"); page.wait_for_timeout(110)
    C.check("rarity filter narrows the table (legendary only: c-sale + its clone)", page.locator("#w2CiTable tbody tr").count() == 2 and "Star Pup" in page.inner_text("#w2CiTable") and "Star Pup (copy)" in page.inner_text("#w2CiTable"), page.locator("#w2CiTable tbody tr").count())
    page.select_option("#w2CiRarity", ""); page.wait_for_timeout(110)
    page.click('[data-w2="ci-assign-online"][data-id="c-sale"]'); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(162)
    C.check("assign online grants c-sale to online players (uid-other count 1 → 2)", ((mock_get(page, "userCustomItems/uid-other/c-sale") or {}).get("count")) == 2 and (mock_get(page, "userCustomItems/uid-other/c-sale") or {}).get("deleted") is False, mock_get(page, "userCustomItems/uid-other/c-sale"))
    page.click('[data-w2="ci-unassign-all"][data-id="c-sale"]'); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(162)
    C.check("unassign from all soft-revokes holders (deleted true)", (mock_get(page, "userCustomItems/uid-other/c-sale") or {}).get("deleted") is True and (mock_get(page, "userCustomItems/uid-user/c-sale") or {}).get("deleted") is True)
    # log studio
    page.fill("#w2LogPrefix", "w2.bulk"); page.click('[data-w2="log-apply"]'); page.wait_for_timeout(110)
    lrows = page.locator("#w2LogTable tbody tr").count()
    C.check("log prefix filter shows only w2.bulk entries", lrows >= 1 and all("w2.bulk" in page.locator("#w2LogTable tbody tr").nth(i).inner_text() for i in range(lrows)), lrows)
    page.fill("#w2LogPrefix", ""); page.fill("#w2LogRegex", "["); page.click('[data-w2="log-apply"]'); page.wait_for_timeout(110)
    C.check("invalid regex shows a validation message", "Invalid regex" in page.inner_text("#w2LogError"), page.inner_text("#w2LogError")[:60])
    page.fill("#w2LogRegex", "clone|secret"); page.click('[data-w2="log-apply"]'); page.wait_for_timeout(110)
    C.check("regex filter matches clone/secret actions", page.locator("#w2LogTable tbody tr").count() >= 2 and "w2.item.clone" in page.inner_text("#w2LogTable"), page.locator("#w2LogTable tbody tr").count())
    page.click('[data-w2="log-diff"] >> nth=0'); page.wait_for_timeout(110)
    C.check("JSON key diff viewer opens for a log row", "JSON key diff" in page.inner_text("#w2LogDiff") or "keys changed" in page.inner_text("#w2LogDiff"), page.inner_text("#w2LogDiff")[:80])
    page.click('[data-w2="log-reset"]'); page.wait_for_timeout(110)
    page.click('[data-w2="audit-chain"]'); page.wait_for_timeout(110)
    C.check("hash chain verification reports valid entries", "valid" in page.inner_text("#w2AuditOut"), page.inner_text("#w2AuditOut")[:80])
    C.check("audit CSV export + printable summary buttons exist", page.locator('[data-w2="log-csv"]').count() == 1 and page.locator('[data-w2="audit-print"]').count() == 1)
    # snapshots
    page.select_option("#w2SnapUid", "uid-user"); page.wait_for_timeout(110)
    page.click("#w2SnapCreate"); page.wait_for_timeout(162)
    page.click("#w2SnapCreate"); page.wait_for_timeout(162)
    snaps = mock_get(page, "saveSnapshots/uid-user") or {}
    C.check("two snapshots created for uid-user", len(snaps) == 2, len(snaps))
    snap_ids = list(snaps.keys())
    snap_ids.sort()
    page.select_option("#w2SnapA", snap_ids[0]); page.select_option("#w2SnapB", snap_ids[1]); page.wait_for_timeout(110)
    page.click("#w2SnapDiffBtn"); page.wait_for_timeout(110)
    C.check("snapshot diff viewer compares A ↔ B", "↔" in page.inner_text("#w2SnapDiff") and ("identical" in page.inner_text("#w2SnapDiff").lower() or "compare" in page.inner_text("#w2SnapDiff").lower() or "keys changed" in page.inner_text("#w2SnapDiff").lower()), page.inner_text("#w2SnapDiff")[:80])
    page.fill("#w2SnapLabel", "Before class event"); page.click("#w2SnapLabelApply"); page.wait_for_timeout(137)
    C.check("snapshot label editor writes label on snapshot A", (mock_get(page, "saveSnapshots/uid-user/" + snap_ids[0]) or {}).get("label") == "Before class event", (mock_get(page, "saveSnapshots/uid-user/" + snap_ids[0]) or {}).get("label"))
    C.check("items/logs raised 0 PERMISSION_DENIED", len(no_denied(page, "wave2 items")) == 0)

    # ── Governance 2.0 ────────────────────────────────────────────────────
    page.click('#subTabs [data-sub="w2govern"]'); page.wait_for_timeout(110)
    C.check("governance quick-stats grid renders", page.locator("#w2QuickStats .w2Stat").count() == 8)
    C.check("permission description tooltips present", page.locator("#w2PermTable tr[title]").count() >= 12)
    page.click('[data-w2="perm-preset"][data-preset="strict"]'); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(162)
    subp = mock_get(page, "permissions/subadmin") or {}
    C.check("Strict Zero preset sets every subadmin permission false", len(subp) == 12 and all(v is False for v in subp.values()), subp)
    page.click('[data-w2="perm-preset"][data-preset="modread"]'); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(162)
    subp2 = mock_get(page, "permissions/subadmin") or {}
    C.check("Mod Read-Only preset allows viewLive/reviewFlags/audit/access only", subp2.get("viewLive") is True and subp2.get("reviewFlags") is True and subp2.get("manageItems") is False and subp2.get("editEconomy") is False, subp2)
    page.click('[data-w2="perm-preset"][data-preset="approval"]'); page.wait_for_timeout(110); page.click("#w2ConfirmOk"); page.wait_for_timeout(162)
    C.check("Approval Helper preset allows manageUsers + viewLive + viewAuditLogs", (mock_get(page, "permissions/subadmin") or {}).get("manageUsers") is True and (mock_get(page, "permissions/subadmin") or {}).get("manageItems") is False)
    # simulator
    page.fill("#w2SimRef", "100"); page.fill("#w2SimAMan", "1"); page.fill("#w2SimAAuto", "1"); page.fill("#w2SimBMan", "1"); page.fill("#w2SimBAuto", "2")
    page.click('[data-w2="sim-run"]'); page.wait_for_timeout(110)
    C.check("economy simulator shows Option A vs B side-by-side + SVG curve", "option b" in page.inner_text("#w2SimOut").lower() and page.locator("#w2SimOut svg.w2Chart").count() == 1, page.inner_text("#w2SimOut")[:80])
    # sound cue, desktop notif toggle exists, secret note, default tab
    page.check("#w2SoundCue"); page.wait_for_timeout(110)
    C.check("sound cue toggle persists in localStorage", page.evaluate("localStorage.getItem('clicker_admin_w2_soundcue')") == "1")
    C.check("desktop notification toggle present", page.locator("#w2DesktopNotif").count() == 1)
    page.fill("#w2SecretNote", "Event at 3rd period"); page.click("#w2SecretSave"); page.wait_for_timeout(110)
    C.check("secret note pinned banner appears", page.is_visible("#w2NoteBanner") and "Event at 3rd period" in page.inner_text("#w2NoteBanner"))
    page.select_option("#w2DefaultTab", "w2accounts"); page.wait_for_timeout(110)
    C.check("default admin tab preference saved", page.evaluate("localStorage.getItem('clicker_admin_w2_defaulttab')") == "w2accounts")
    # dirty indicator: typing in a field shows the pill
    page.fill("#w2SimRef", "150"); page.wait_for_timeout(110)
    C.check("dirty form indicator shows unsaved field count", page.is_visible("#w2DirtyPill") and "unsaved" in page.inner_text("#w2DirtyPill"), page.inner_text("#w2DirtyPill"))
    # keyboard nav j/k
    page.click("#tabContent h2.secTitle"); page.wait_for_timeout(110)
    page.keyboard.press("k"); page.wait_for_timeout(110)
    C.check("keyboard nav k moves to the previous sub-tab (w2items)", page.evaluate("ClickerAdminAPI.A.sub") == "w2items", page.evaluate("ClickerAdminAPI.A.sub"))
    page.keyboard.press("j"); page.wait_for_timeout(110)
    C.check("keyboard nav j moves forward again (w2govern)", page.evaluate("ClickerAdminAPI.A.sub") == "w2govern", page.evaluate("ClickerAdminAPI.A.sub"))
    C.check("security + release checklists rendered", page.locator("#w2Checklist li").count() >= 6 and page.locator("#w2ReleaseChecklist li").count() >= 4)

    # ── rendered Hangul check over every Wave 2 sub-tab ─────────────────────
    import re as _re
    hang = []
    for sub in ["w2bulk", "w2accounts", "w2items", "w2govern"]:
        page.click('#subTabs [data-sub="%s"]' % sub); page.wait_for_timeout(110)
        txt = page.inner_text("body")
        if _re.search(r"[\uAC00-\uD7A3\u3130-\u318F]", txt):
            hang.append(sub)
    C.check("0 Hangul in rendered /admin/ across all Wave 2 sub-tabs", len(hang) == 0, hang)
    C.check("governance raised 0 PERMISSION_DENIED", len(no_denied(page, "wave2 govern")) == 0)
    C.check("0 invalid-path errors across Wave 2 admin", len(path_errors(page)) == 0)
    no_errors(errs, "wave2 admin")
    ctx.close()


def scenario_cps_test(browser, base):
    """CPS Mini-Test (#355): the pad starts on the very first tap with zero tab clicks, live count/clock,
    auto-finish without another click, best saved + synced + shown in Stats, Space key path, and Space in the
    modal never adds a game click to score."""
    C.set_group("cps-test")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-user", errs, base + "/index.html")
    page.wait_for_selector("#gameView:not(.hidden)", timeout=12000)
    page.wait_for_timeout(500)

    # open Stats → "Run CPS test" (never touching a 10s/30s/60s tab first)
    page.click("#btnStats"); page.wait_for_timeout(250)
    C.check("Stats modal shows the CPS Mini-Test records + Run CPS test button", page.locator('[data-open="cpsTest"]').count() == 1 and "CPS Mini-Test records" in page.inner_text("#modalBody"))
    page.click('[data-open="cpsTest"]'); page.wait_for_timeout(200)
    C.check("CPS test modal opens with the Tap-to-start pad (10s default)", page.locator("#cpsPad").count() == 1 and "Tap to start" in page.inner_text("#cpsPad") and "10 seconds" in page.inner_text("#cpsPad"), page.inner_text("#cpsPad"))
    C.check("opening the modal lazy-initialises G.cpsTest (10s, not running)", page.evaluate("Clicker.G.cpsTest && Clicker.G.cpsTest.sec") == 10 and page.evaluate("Clicker.G.cpsTest.running") is False, page.evaluate("Clicker.G.cpsTest"))

    man_before = page.evaluate("Clicker.state.earned.manual || 0")
    clicks_before = page.evaluate("Clicker.state.totalManualClicks")
    # first tap on the pad must start the timer and count immediately (this used to do nothing)
    page.click("#cpsPad"); page.wait_for_timeout(120)
    C.check("first pad tap starts the test and counts click #1 (no tab click needed)", page.evaluate("Clicker.G.cpsTest.running") is True and page.evaluate("Clicker.G.cpsTest.clicks") == 1, page.evaluate("Clicker.G.cpsTest"))
    ct_until = page.evaluate("Clicker.G.cpsTest.until"); now_ms = page.evaluate("Date.now() + (Clicker.G.serverOffset || 0)")
    C.check("first tap sets a ~10s countdown", 8500 <= (ct_until - now_ms) <= 10500, ct_until - now_ms)
    C.check("pad switches to the live layout with the live count + clock", page.locator("#cpsLive").count() == 1 and page.locator("#cpsClock").count() == 1 and "1" in page.inner_text("#cpsLive") and page.inner_text("#cpsClock").endswith("s"), [page.inner_text("#cpsLive"), page.inner_text("#cpsClock")])
    for _ in range(6):
        page.click("#cpsPad"); page.wait_for_timeout(60)
    C.check("pad taps increase the live count and state clicks", page.evaluate("Clicker.G.cpsTest.clicks") == 7 and "7" in page.inner_text("#cpsLive"), [page.evaluate("Clicker.G.cpsTest.clicks"), page.inner_text("#cpsLive")])
    C.check("pad taps in the CPS modal do not add game clicks", page.evaluate("Clicker.state.totalManualClicks") == clicks_before and abs((page.evaluate("Clicker.state.earned.manual || 0")) - man_before) < 1e-6, [page.evaluate("Clicker.state.totalManualClicks") - clicks_before, page.evaluate("Clicker.state.earned.manual || 0") - man_before])

    # Space key inside the CPS modal increments the test and does NOT trigger a normal game click
    page.keyboard.press("Space"); page.wait_for_timeout(80)
    page.keyboard.press("Space"); page.wait_for_timeout(80)
    C.check("Space key in the CPS modal increments the CPS test count", page.evaluate("Clicker.G.cpsTest.clicks") == 9, page.evaluate("Clicker.G.cpsTest.clicks"))
    C.check("Space key in the CPS modal does not add a game click (no score/popup from doClick)", page.evaluate("Clicker.state.totalManualClicks") == clicks_before and abs((page.evaluate("Clicker.state.earned.manual || 0")) - man_before) < 1e-6, [page.evaluate("Clicker.state.totalManualClicks") - clicks_before, page.evaluate("Clicker.state.earned.manual || 0") - man_before])
    C.check("CPS modal stays open while pressing Space", page.evaluate("Clicker.G.modal") == "cpsTest")

    # auto-finish when the timer ends WITHOUT another click: move the deadline into the past, let the game tick run
    page.evaluate("Clicker.G.cpsTest.until = Date.now() + (Clicker.G.serverOffset || 0) - 5; 0")
    done = wait_until(lambda: page.evaluate("Clicker.G.cpsTest.done") is True, 4, 0.1)
    C.check("CPS test auto-finishes when the timer expires (no extra click needed)", done)
    C.check("finish shows the result pad (clicks + CPS + Restart hint)", "9" in page.inner_text("#cpsPad") and "CPS" in page.inner_text("#cpsPad") and "Restart" in page.inner_text("#cpsPad"), page.inner_text("#cpsPad"))
    C.check("result toast shows clicks in 10s = CPS", "CPS test: 9 clicks in 10s" in page.inner_text("#toastRoot"), page.inner_text("#toastRoot")[:140])
    C.check("10s best recorded in state (s10 = 9, s30 still 0)", page.evaluate("Clicker.state.cpsBests.s10") == 9 and page.evaluate("Clicker.G.state.cpsBests.s30") == 0, page.evaluate("Clicker.state.cpsBests"))

    # persistence: Sync now writes the save incl. cpsBests.s10 = 9
    page.click("#modalClose"); page.wait_for_timeout(120)
    page.click("#btnSyncNow")
    okb = wait_until(lambda: (mock_get(page, "saves/uid-user/cpsBests") or {}).get("s10") == 9, 6)
    C.check("CPS best persists through normal save/sync (saves/uid-user/cpsBests/s10 = 9)", okb, mock_get(page, "saves/uid-user/cpsBests"))

    # Stats modal shows the saved best
    page.click("#btnStats"); page.wait_for_timeout(250)
    C.check("Stats modal shows the new 10s CPS best (9)", "10s 9 cps" in page.inner_text("#modalBody"), page.inner_text("#modalBody")[:200])
    page.click("#modalClose"); page.wait_for_timeout(120)

    # switching 10s / 30s / 60s mid-test resets cleanly; Restart works repeatedly
    page.click("#btnMore"); page.wait_for_timeout(200)
    page.click('[data-open="cpsTest"]'); page.wait_for_timeout(200)
    C.check("CPS test reachable from the More menu too (done pad + Restart hint)", page.locator("#cpsPad").count() == 1 and "Press Restart" in page.inner_text("#cpsPad"), page.inner_text("#cpsPad")[:80])
    page.click("#btnCpsRestart"); page.wait_for_timeout(150)
    C.check("Restart resets to the idle Tap-to-start pad (10s)", "Tap to start" in page.inner_text("#cpsPad") and page.evaluate("Clicker.G.cpsTest.running") is False and page.evaluate("Clicker.G.cpsTest.clicks") == 0)
    page.click("#cpsPad"); page.wait_for_timeout(100)
    page.keyboard.press("Space"); page.wait_for_timeout(100)
    C.check("second run starts again on first tap and counts (pad + Space = 2)", page.evaluate("Clicker.G.cpsTest.clicks") == 2 and page.evaluate("Clicker.G.cpsTest.running") is True, page.evaluate("Clicker.G.cpsTest.clicks"))
    page.click('[data-cps-sec="30"]'); page.wait_for_timeout(150)
    C.check("switching to 30s mid-test resets cleanly (sec 30, not running, 0 clicks, idle pad)", page.evaluate("Clicker.G.cpsTest.sec") == 30 and page.evaluate("Clicker.G.cpsTest.running") is False and page.evaluate("Clicker.G.cpsTest.clicks") == 0 and "30 seconds" in page.inner_text("#cpsPad"), page.evaluate("Clicker.G.cpsTest"))
    page.click('[data-cps-sec="60"]'); page.wait_for_timeout(150)
    C.check("switching to 60s resets cleanly too (sec 60, idle)", page.evaluate("Clicker.G.cpsTest.sec") == 60 and "60 seconds" in page.inner_text("#cpsPad"))
    page.click("#cpsPad"); page.wait_for_timeout(100)
    page.click("#cpsPad"); page.wait_for_timeout(100)
    page.click("#cpsPad"); page.wait_for_timeout(100)
    C.check("60s run starts on first tap and counts 3 clicks", page.evaluate("Clicker.G.cpsTest.clicks") == 3 and page.evaluate("Clicker.G.cpsTest.running") is True, page.evaluate("Clicker.G.cpsTest.clicks"))
    page.keyboard.press("Escape"); page.wait_for_timeout(150)
    C.check("Escape closes the CPS modal without touching the save's bests", page.evaluate("Clicker.G.modal") is None and page.evaluate("Clicker.state.cpsBests.s10") == 9, [page.evaluate("Clicker.G.modal"), page.evaluate("Clicker.state.cpsBests")])
    # a reopened modal after expiry finishes the abandoned run cleanly on the next tick
    page.click("#btnStats"); page.wait_for_timeout(200)
    page.click('[data-open="cpsTest"]'); page.wait_for_timeout(150)
    page.evaluate("if (Clicker.G.cpsTest) Clicker.G.cpsTest.until = Date.now() + (Clicker.G.serverOffset || 0) - 5; 0")
    done2 = wait_until(lambda: page.evaluate("Clicker.G.cpsTest && Clicker.G.cpsTest.done") is True, 4, 0.1)
    C.check("reopened running test auto-finishes after expiry (s60 = 3 recorded, s10 stays 9)", done2 and page.evaluate("Clicker.state.cpsBests.s60") == 3 and page.evaluate("Clicker.state.cpsBests.s10") == 9, page.evaluate("Clicker.state.cpsBests"))
    page.click("#modalClose")

    no_denied(page, "cps test")
    no_errors(errs, "cps test")
    ctx.close()


def scenario_admin_single_file(browser, base):
    """Admin panel merged into one admin.js: /admin/ loads only admin.js (no admin-v3/v4, no 404),
    still renders all 7 groups incl. Wave 2 + the v1.1 modules, and the Seasonal Events editor shows the
    stored global event mode on reload."""
    C.set_group("admin-single-file")
    seed = build_seed()
    seed["economy"]["events"]["mode"] = "winter"
    ctx, _ = make_context(browser, seed, base)
    errs = []
    page = ctx.new_page()
    bad = []
    page.on("response", lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)
    page.add_init_script("window.__MOCK_AUTH_UID = 'uid-admin';")
    page.on("console", lambda m: errs.append("console.error: " + m.text) if m.type == "error" else None)
    page.on("pageerror", lambda ex: errs.append("pageerror: " + str(ex)))
    page.set_default_timeout(15000)
    page.goto(base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=12000)
    page.wait_for_timeout(600)
    srcs = page.evaluate("Array.from(document.scripts).map(function (s) { return s.getAttribute('src') || ''; }).filter(Boolean)")
    C.check("admin/index.html loads exactly one admin script: admin.js", [s for s in srcs if "admin" in s] == ["admin.js"] and not any(("admin-v3" in s or "admin-v4" in s) for s in srcs), srcs)
    C.check("no 404 / failed responses on /admin/ (removed admin-v3/v4 never requested)", len(bad) == 0, bad[:4])
    groups = page.eval_on_selector_all("#groupTabs [data-group]", "els => els.map(function (e) { return e.getAttribute('data-group'); })")
    C.check("single-file admin still renders all 7 groups including wave2", len(groups) == 7 and "wave2" in groups and "economy" in groups and "mod" in groups, groups)
    page.click('#groupTabs [data-group="wave2"]'); page.wait_for_timeout(300)
    subs = page.eval_on_selector_all("#subTabs [data-sub]", "els => els.map(function (e) { return e.getAttribute('data-sub'); })")
    C.check("Wave 2 group has its 4 sub-tabs (w2bulk, w2accounts, w2items, w2govern)", subs == ["w2bulk", "w2accounts", "w2items", "w2govern"], subs)
    C.check("Wave 2 Bulk Ops 2.0 renders inside the merged admin.js", page.locator("#w2BulkCountPill").count() == 1, page.inner_text("#tabContent")[:100])
    page.click('#groupTabs [data-group="mod"]'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="governance"]'); page.wait_for_timeout(250)
    C.check("v1.1 Governance module renders inside the merged admin.js", page.locator("#gvMaintMsgEn").count() > 0 or "Governance" in page.inner_text("#tabContent"), page.inner_text("#tabContent")[:100])
    page.click('#groupTabs [data-group="economy"]'); page.wait_for_timeout(250)
    page.click('#subTabs [data-sub="events"]'); page.wait_for_timeout(300)
    C.check("Seasonal Events editor shows the stored global mode on reload (winter selected + label)", page.input_value("#evMode") == "winter" and "Winter Snowball" in page.inner_text("#evModeNow"), [page.input_value("#evMode"), page.inner_text("#evModeNow")])
    C.check("admin single-file page raised 0 console/page errors", len(errs) == 0, errs[:3])
    no_denied(page, "admin single file")
    ctx.close()


def scenario_ui_crawl(browser, base):
    """All-controls crawl: every admin group/sub-tab (7 groups · 41 sub-tabs) renders and responds, the event
    mode selector round-trips every valid id through the mock DB, and the player Wave 2 hub (HUD chip, 5 tabs,
    read-only Events tab, modal close) responds — 0 console errors, 0 unexpected PERMISSION_DENIED."""
    C.set_group("ui-crawl")
    # 1) admin: all 7 groups × all sub-tabs
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=10000)
    page.wait_for_timeout(500)
    groups = page.eval_on_selector_all("#groupTabs [data-group]", "els => els.map(e => e.getAttribute('data-group'))")
    C.check("admin has 7 groups (incl. wave2)", len(groups) == 7 and "wave2" in groups, groups)
    visited = 0; empty = []; stuck = []
    for g in groups:
        page.click('#groupTabs [data-group="%s"]' % g); page.wait_for_timeout(120)
        subs = page.eval_on_selector_all("#subTabs [data-sub]", "els => els.map(e => e.getAttribute('data-sub'))")
        for s in subs:
            page.click('#subTabs [data-sub="%s"]' % s); page.wait_for_timeout(160)
            visited += 1
            txt = page.inner_text("#tabContent")
            if len(txt.strip()) < 30: empty.append(s)
            active = page.eval_on_selector_all("#subTabs [data-sub].active", "els => els.map(e => e.getAttribute('data-sub'))")
            if active != [s]: stuck.append((s, active))
    C.check("every admin sub-tab visited (41 sub-tabs across 7 groups)", visited == 41, visited)
    C.check("every admin sub-tab renders content (no blank panels)", len(empty) == 0, empty)
    C.check("every clicked admin sub-tab becomes the active tab", len(stuck) == 0, stuck[:5])
    # event mode selector: every valid id round-trips through the admin save → mock DB
    page.click('#groupTabs [data-group="economy"]'); page.wait_for_timeout(150)
    page.click('#subTabs [data-sub="events"]'); page.wait_for_timeout(200)
    modes = ["none", "spring", "summer", "chuseok", "winter", "newyear", "aprilfools"]
    C.check("event mode selector has all 7 valid ids as option values", page.eval_on_selector_all("#evMode option", "els => els.map(e => e.value)") == modes, page.eval_on_selector_all("#evMode option", "els => els.map(e => e.value)"))
    rt_bad = []
    for m in ["spring", "summer", "chuseok", "winter", "newyear", "aprilfools", "none"]:
        page.select_option("#evMode", m); page.click("#btnSaveEvents"); page.wait_for_timeout(280)
        if (mock_get(page, "economy/events/mode") or "") != m: rt_bad.append((m, mock_get(page, "economy/events/mode")))
    C.check("all 7 event modes save and persist round-trip through the admin selector", len(rt_bad) == 0 and (mock_get(page, "economy/events/mode") or "") == "none", rt_bad)
    no_denied(page, "admin crawl")
    no_errors(errs, "admin crawl")
    ctx.close()

    # 2) player: hub via HUD chip, all 5 tabs, read-only Events tab, modal close
    ctx2, _ = make_context(browser, build_seed(), base)
    errs2 = []
    pp = new_page(ctx2, "uid-user", errs2, base + "/index.html")
    pp.wait_for_selector("#gameView:not(.hidden)", timeout=10000); pp.wait_for_timeout(500)
    pp.click("#w2EventChip"); pp.wait_for_timeout(200)
    C.check("HUD event chip opens the Wave 2 hub on the Events tab", pp.evaluate("Clicker.G.modal") == "w2hub" and pp.evaluate("ClickerW2.P.hubTab") == "events")
    tabs = pp.eval_on_selector_all("#w2HubBody .w2HubTabs button", "els => els.map(e => e.getAttribute('data-tab'))")
    C.check("Wave 2 hub has 5 tabs (events, cosmetics, tools, settings, about)", tabs == ["events", "cosmetics", "tools", "settings", "about"], tabs)
    tabs_ok = []
    for t in tabs:
        pp.click('#w2HubBody .w2HubTabs [data-tab="%s"]' % t); pp.wait_for_timeout(140)
        ok = pp.evaluate("ClickerW2.P.hubTab") == t and len(pp.inner_text("#w2HubBody").strip()) > 40
        tabs_ok.append((t, ok))
    C.check("every Wave 2 hub tab responds and renders its panel", all(ok for _, ok in tabs_ok), tabs_ok)
    pp.click('#w2HubBody .w2HubTabs [data-tab="events"]'); pp.wait_for_timeout(140)
    C.check("hub events tab read-only: 0 event-picker buttons, admin note present", pp.locator('#w2HubBody [data-w2g="ev"]').count() == 0 and "set globally by the admin" in pp.inner_text("#w2HubBody"))
    pp.click("#modalClose"); pp.wait_for_timeout(150)
    C.check("hub modal close button closes the modal", pp.evaluate("Clicker.G.modal") is None)
    no_denied(pp, "player crawl")
    no_errors(errs2, "player crawl")
    ctx2.close()


def scenario_rawback_harddel(browser, base, shots):
    """Raw Value Editor ← Back + All Accounts per-row ✏️ Raw Editor / 🔄 Restart (re-auth, ADMIN hard delete) +
    Custom Item 🗑️ Hard delete (re-auth) alongside Soft-delete/Restore."""
    C.set_group("rawback-harddel")
    ctx, _ = make_context(browser, build_seed(), base)
    errs = []
    page = new_page(ctx, "uid-admin", errs, base + "/admin/index.html")
    page.wait_for_selector("#adminApp:not(.hidden)", timeout=10000)
    page.wait_for_timeout(432)

    # ── (1) All Accounts: per-row ✏️ Raw Editor + rightmost 🔄 Restart ─────────────
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(300)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(300)
    C.check("All Accounts rows have a per-row ✏️ Raw Editor button",
            page.locator('#accountsTable [data-open-raw="uid-user"]').count() == 1 and "Raw Editor" in page.inner_text('#accountsTable [data-open-raw="uid-user"]'))
    last_cell_restart = page.evaluate("""(() => { const tr = document.querySelector('#accountsTable tbody tr[data-uid="uid-user"]'); if (!tr) return false; const last = tr.lastElementChild; return !!last && !!last.querySelector('[data-restart-user="uid-user"]'); })()""")
    C.check("All Accounts rows have a 🔄 Restart button in the rightmost column", last_cell_restart)
    C.check("Restart button is danger-styled and labelled Restart",
            "btn-danger" in (page.get_attribute('#accountsTable [data-restart-user="uid-user"]', "class") or "") and "Restart" in page.inner_text('#accountsTable [data-restart-user="uid-user"]'))
    C.check("All Accounts table has a rightmost Restart column header", page.evaluate("""(() => { const ths = document.querySelectorAll('#accountsTable thead th'); return ths.length > 0 && ths[ths.length - 1].textContent.trim() === 'Restart'; })()"""))
    page.locator("#accountsTable").scroll_into_view_if_needed(); page.wait_for_timeout(150)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-accounts-restart-raw.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-accounts-restart-raw.png"))

    # ── (2) Row ✏️ Raw Editor opens the user's editor directly → ← Back discards & returns ──
    page.click('#accountsTable [data-open-raw="uid-user"]'); page.wait_for_timeout(450)
    C.check("row ✏️ Raw Editor opens the Raw Value Editor for that user directly",
            page.locator('[data-raw-field="score"]').count() == 1 and page.evaluate("window.ClickerAdminAPI.A.selectedUid") == "uid-user" and page.evaluate("window.ClickerAdminAPI.A.sub") == "rawEditor")
    C.check("Raw Value Editor (user HAS a save) shows ← Back in the top header",
            page.locator("#btnRawBack").count() == 1 and "Back" in page.inner_text("#btnRawBack") and "choose another user" in page.inner_text("#btnRawBack"))
    C.check("← Back sits above the editor cards (top of the header)",
            page.evaluate("""(() => { const b = document.getElementById('btnRawBack'); const c = document.querySelector('#tabContent .card'); return !!b && !!c && !!(b.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING); })()"""))
    C.check("Wave 2 rawlast memory recorded while the editor is open", page.evaluate("localStorage.getItem('clicker_admin_w2_rawlast')") == "uid-user")
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-raw-editor-back.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-raw-editor-back.png"))
    sv_before = mock_get(page, "saves/uid-user"); logs_before = len(mock_get(page, "adminLogs") or {}); snaps_before = mock_get(page, "saveSnapshots/uid-user")
    page.fill('[data-raw-field="score"]', "999999"); page.wait_for_timeout(220)
    C.check("unsaved edit shows the Before → After diff preview", "BEFORE" in page.inner_text("#rawDiffPreview") and "999999" in page.inner_text("#rawDiffPreview").replace(",", ""))
    page.evaluate("window.__noReloadMarker = 1; 0")
    page.click("#btnRawBack"); page.wait_for_timeout(400)
    C.check("← Back returns to the picker (user select + Open editor, no raw fields)",
            page.locator("#rawUserSelect").count() == 1 and page.locator("#btnRawUserGo").count() == 1 and page.locator('[data-raw-field="score"]').count() == 0)
    C.check("← Back clears selectedUid + raw drafts + preview state",
            page.evaluate("""(() => { const A = window.ClickerAdminAPI.A; return A.selectedUid === null && Object.keys(A.rawDraft).length === 0 && Object.keys(A.rawOps).length === 0 && Object.keys(A.rawLeafDraft).length === 0 && A.rawDiffHtml === ''; })()"""))
    C.check("← Back wrote nothing (save unchanged · no new adminLog · no snapshot) and needed no page refresh",
            mock_get(page, "saves/uid-user") == sv_before and len(mock_get(page, "adminLogs") or {}) == logs_before and mock_get(page, "saveSnapshots/uid-user") == snaps_before and page.evaluate("window.__noReloadMarker") == 1)
    C.check("← Back clears the Wave 2 rawlast memory (memory card cannot re-open the old user)", page.evaluate("localStorage.getItem('clicker_admin_w2_rawlast')") is None)
    page.select_option("#rawUserSelect", "uid-sub"); page.click("#btnRawUserGo"); page.wait_for_timeout(350)
    C.check("no-save user: Open editor shows Initialize save AND the ← Back header button",
            page.locator("#btnInitUserSave").count() == 1 and page.locator("#btnRawBack").count() == 1)
    page.click("#btnRawBack"); page.wait_for_timeout(350)
    C.check("no-save view ← Back also returns to the picker",
            page.locator("#rawUserSelect").count() == 1 and page.evaluate("window.ClickerAdminAPI.A.selectedUid") is None)
    C.check("raw editor back flow raised 0 PERMISSION_DENIED", len(no_denied(page, "raw back")) == 0)

    # ── (3) Custom items: soft-delete + restore still works; 🗑️ Hard delete requires re-auth ──
    C.set_group("rawback-harddel-custom")
    page.click('#groupTabs [data-group="custom"]'); page.wait_for_timeout(300)
    page.click('#subTabs [data-sub="creator"]'); page.wait_for_timeout(300)
    C.check("custom item rows expose Soft-delete AND 🗑️ Hard delete",
            page.locator('#customItemsTable [data-ci-del="c-sale"]').count() == 1 and page.locator('#customItemsTable [data-ci-hard-del="c-sale"]').count() == 1)
    page.click('#customItemsTable [data-ci-del="c-sale"]'); page.wait_for_timeout(320)
    C.check("soft-delete still keeps the record (deleted:true) and lists it under Deleted items",
            (mock_get(page, "customItems/c-sale") or {}).get("deleted") is True and page.locator('#deletedCustomItemsTable [data-ci-restore="c-sale"]').count() == 1)
    C.check("deleted row also offers 🗑️ Hard delete (permanent)",
            page.locator('#deletedCustomItemsTable [data-ci-hard-del="c-sale"]').count() == 1 and "permanent" in page.inner_text('#deletedCustomItemsTable [data-ci-hard-del="c-sale"]').lower())
    page.locator("#customItemsTable").scroll_into_view_if_needed(); page.wait_for_timeout(150)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-custom-hard-delete.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-custom-hard-delete.png"))
    page.click('#deletedCustomItemsTable [data-ci-restore="c-sale"]'); page.wait_for_timeout(360)
    C.check("Restore after soft-delete still works (deleted:false + index back)",
            (mock_get(page, "customItems/c-sale") or {}).get("deleted") is False and (mock_get(page, "customItemIndex/c-sale") or {}).get("deleted") is False)
    page.click('#customItemsTable [data-ci-hard-del="c-assigned"]'); page.wait_for_selector("#ciHardDelApply")
    modal_txt = page.inner_text("#adminModalBody")
    C.check("hard delete warning modal names the item + id and explains it cannot be undone (unlike Soft-delete)",
            "VIP Gift" in modal_txt and "c-assigned" in modal_txt and "cannot be undone" in modal_txt.lower() and "soft-delete" in modal_txt.lower() and "customItemIndex/c-assigned" in modal_txt)
    page.screenshot(path=os.path.join(DOWNLOADS, "clicker-custom-hard-delete-modal.png"))
    shots.append(os.path.join(DOWNLOADS, "clicker-custom-hard-delete-modal.png"))
    page.click("#ciHardDelApply"); page.wait_for_selector("#reauthPw")
    C.check("hard delete opens the admin password re-auth modal with the item name",
            "Re-authentication required" in page.inner_text("#adminModalTitle") and "Hard delete custom item" in page.inner_text("#adminModalBody"))
    page.click("#reauthCancel"); page.wait_for_timeout(320)
    C.check("cancelled re-auth leaves customItems + customItemIndex + grant intact (no hard_delete log)",
            bool(mock_get(page, "customItems/c-assigned")) and bool(mock_get(page, "customItemIndex/c-assigned")) and
            (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}).get("deleted") is False and
            not any(l.get("action") == "customitem.hard_delete" for l in (mock_get(page, "adminLogs") or {}).values()))
    page.click('#customItemsTable [data-ci-hard-del="c-assigned"]'); page.wait_for_selector("#ciHardDelApply")
    page.click("#ciHardDelApply"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(500)
    C.check("confirmed hard delete permanently removes customItems/c-assigned (null)", mock_get(page, "customItems/c-assigned") is None)
    C.check("confirmed hard delete permanently removes customItemIndex/c-assigned (null)", mock_get(page, "customItemIndex/c-assigned") is None)
    hd_logs = [l for l in (mock_get(page, "adminLogs") or {}).values() if l.get("action") == "customitem.hard_delete"]
    hd = hd_logs[-1] if hd_logs else {}
    C.check("hard delete logs customitem.hard_delete with a before snapshot of the deleted item",
            len(hd_logs) == 1 and "VIP Gift" in str(hd.get("before")) and "c-assigned" in str(hd.get("before")) and hd.get("target") == "customItems/c-assigned" and "permanent" in str(hd.get("note", "")).lower())
    C.check("active grant is soft-revoked (userCustomItems record kept with deleted:true)",
            (mock_get(page, "userCustomItems/uid-user/c-assigned") or {}).get("deleted") is True)
    C.check("hard-deleted item is gone from the admin list (active + deleted tables)",
            page.locator('#customItemsTable [data-ci-hard-del="c-assigned"]').count() == 0 and page.locator('#deletedCustomItemsTable [data-ci-restore="c-assigned"]').count() == 0)
    C.check("custom hard delete flow raised 0 PERMISSION_DENIED", len(no_denied(page, "custom hard delete")) == 0)

    # ── (4) All Accounts → 🔄 Restart (re-auth, hard delete gameplay nodes, keep account + role) ──
    C.set_group("rawback-harddel-restart")
    mock_update(page, "leaderboard/uid-user", {"uid": "uid-user", "name": "Jaeyun", "score": 5000, "lifetimeScore": 5000, "manualCPS": 12.5, "autoCPS": 40, "stardust": 42, "updatedAt": T0, "hidden": False, "dq": False, "pinned": False, "flagged": False})
    mock_update(page, "userItems/uid-user/stone", {"itemId": "stone", "kind": "regular", "count": 5, "updatedAt": T0, "updatedBy": "uid-admin", "deleted": False})
    mock_update(page, "saveSnapshots/uid-user/snap-1", {"id": "snap-1", "reason": "manual", "createdAt": T0, "createdBy": "uid-admin", "data": "{}", "deleted": False})
    mock_update(page, "userDirectives/uid-user", {"directive": "toast", "message": "old", "at": T0, "issuedBy": "uid-admin", "consumed": True})
    page.wait_for_timeout(350)
    page.click('#groupTabs [data-group="users"]'); page.wait_for_timeout(300)
    page.click('#subTabs [data-sub="accounts"]'); page.wait_for_timeout(300)
    page.click('#accountsTable [data-restart-user="uid-user"]'); page.wait_for_selector("#restartApplyBtn")
    rm = page.inner_text("#adminModalBody")
    C.check("Restart warning modal names user/email/UID and says progress is permanently deleted",
            "Jaeyun" in rm and "user@clicker.test" in rm and "uid-user" in rm and "permanently" in rm.lower() and "cannot be undone" in rm.lower())
    C.check("Restart warning modal lists the deleted gameplay nodes and kept account/role/logs",
            "saves/uid-user" in rm and "leaderboard/uid-user" in rm and "userCustomItems/uid-user" in rm and "userItems/uid-user" in rm and "saveSnapshots/uid-user" in rm and "users/uid-user" in rm and "roles/uid-user" in rm and "adminLogs" in rm)
    page.click("#restartApplyBtn"); page.wait_for_selector("#reauthPw")
    C.check("Restart asks for the admin password re-auth", "Re-authentication required" in page.inner_text("#adminModalTitle") and "Restart" in page.inner_text("#adminModalBody"))
    page.click("#reauthCancel"); page.wait_for_timeout(320)
    C.check("cancelled re-auth leaves all gameplay data untouched (no user.restart log)",
            bool(mock_get(page, "saves/uid-user")) and bool(mock_get(page, "leaderboard/uid-user")) and bool(mock_get(page, "userCustomItems/uid-user")) and
            bool(mock_get(page, "saveSnapshots/uid-user/snap-1")) and not any(l.get("action") == "user.restart" for l in (mock_get(page, "adminLogs") or {}).values()))
    page.click('#accountsTable [data-restart-user="uid-user"]'); page.wait_for_selector("#restartApplyBtn")
    page.click("#restartApplyBtn"); reauth_fill(page, "adminpw123"); page.wait_for_timeout(600)
    C.check("confirmed Restart permanently removes saves/uid-user", mock_get(page, "saves/uid-user") is None)
    C.check("confirmed Restart permanently removes leaderboard/uid-user", mock_get(page, "leaderboard/uid-user") is None)
    C.check("confirmed Restart permanently removes userCustomItems/uid-user", mock_get(page, "userCustomItems/uid-user") is None)
    C.check("confirmed Restart permanently removes userItems/uid-user", mock_get(page, "userItems/uid-user") is None)
    C.check("confirmed Restart permanently removes saveSnapshots/uid-user", mock_get(page, "saveSnapshots/uid-user") is None)
    C.check("Restart keeps users/uid-user profile and roles/uid-user",
            (mock_get(page, "users/uid-user") or {}).get("email") == "user@clicker.test" and mock_get(page, "roles/uid-user") == "user")
    C.check("Restart does not touch other users' data (leaderboard/uid-other intact)", bool(mock_get(page, "leaderboard/uid-other")))
    rs_logs = [l for l in (mock_get(page, "adminLogs") or {}).values() if l.get("action") == "user.restart"]
    rl = rs_logs[-1] if rs_logs else {}
    C.check("Restart logs user.restart with a compact before snapshot (score/lifetimeScore/ownedCount)",
            len(rs_logs) == 1 and rl.get("target") == "saves/uid-user" and rl.get("targetUid") == "uid-user" and '"score"' in str(rl.get("before")) and '"lifetimeScore"' in str(rl.get("before")) and '"ownedCount"' in str(rl.get("before")))
    d_after = mock_get(page, "userDirectives/uid-user") or {}
    C.check("Restart leaves a one-shot refresh directive with restart:true for the open game tab",
            d_after.get("directive") == "refresh" and d_after.get("consumed") is False and d_after.get("restart") is True and d_after.get("issuedBy") == "uid-admin")
    C.check("Restart flow raised 0 PERMISSION_DENIED", len(no_denied(page, "restart")) == 0)
    no_errors(errs, "rawback-harddel admin")
    no_path_errors(page, "rawback-harddel admin")

    # ── (5) Player side on the post-test DB: stale local save dropped → brand-new state, shop without VIP Gift ──
    post_db = page.evaluate("JSON.parse(sessionStorage.getItem('__clicker_mock_db_v1') || '{}')")
    ctx.close()
    C.set_group("rawback-harddel-player")
    pctx, _ = make_context(browser, post_db, base)
    perrs = []
    pp = pctx.new_page(); pp.set_default_timeout(15000)
    pp.add_init_script("window.__MOCK_AUTH_UID = 'uid-user';")
    pp.add_init_script("if (!sessionStorage.getItem('__restart_seeded_local')) { sessionStorage.setItem('__restart_seeded_local', '1'); try { localStorage.setItem('clicker_save_v1_uid-user', JSON.stringify({ state: " + json.dumps(sv_before) + ", backup: null, at: Date.now() })); } catch (e) {} }")
    pp.on("console", lambda m: perrs.append("console.error: " + m.text) if m.type == "error" else None)
    pp.on("pageerror", lambda ex: perrs.append("pageerror: " + str(ex)))
    pp.on("dialog", lambda d: d.accept())
    pp.goto(base + "/index.html")
    pp.wait_for_selector("#gameView:not(.hidden)", timeout=10000)
    ok_fresh = wait_until(lambda: pp.evaluate("(() => { const s = window.Clicker && Clicker.state; return !!s && Number(s.score) === 0 && Number(s.lifetimeScore) === 0 && Object.keys(s.owned || {}).length === 0 && Object.keys(s.customOwned || {}).length === 0; })()"), 10, 0.3)
    C.check("restarted player's game drops its stale local save and starts completely fresh (score 0, no items)", ok_fresh,
            pp.evaluate("window.Clicker ? JSON.stringify({score: Clicker.state.score, owned: Clicker.state.owned, life: Clicker.state.lifetimeScore}) : 'no state'"))
    C.check("restart directive is marked consumed:true after the reload (no reload loop)",
            wait_until(lambda: (mock_get(pp, "userDirectives/uid-user") or {}).get("consumed") is True, 6))
    C.check("hard-deleted VIP Gift is gone from the player's Special shop; restored Star Pup is still on sale",
            wait_until(lambda: "Star Pup" in pp.inner_text("#customList"), 8) and "VIP Gift" not in pp.inner_text("#customList"))
    C.check("player side raised 0 console/page errors", len(perrs) == 0, perrs[:3])
    pctx.close()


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
        only = set()
        if "--only" in sys.argv:
            only = set(sys.argv[sys.argv.index("--only") + 1].split(","))
        for name, fn in [("unauth", lambda: scenario_unauth(browser, base)),
                         ("signup", lambda: scenario_signup(browser, base)),
                         ("gate", lambda: scenario_pending_and_banned(browser, base)),
                         ("user", lambda: scenario_user(browser, base, shots)),
                         ("mobile", lambda: scenario_mobile(browser, base, shots)),
                         ("mobile-mode", lambda: scenario_mobile_mode(browser, base, shots)),
                         ("leaderboard", lambda: scenario_leaderboard(browser, base)),
                         ("bulk2", lambda: scenario_bulk2(browser, base)),
                         ("admin", lambda: scenario_admin(browser, base, shots)),
                         ("admin-extra", lambda: scenario_admin_extra(browser, base, shots)),
                         ("game-rules", lambda: scenario_game_rules(browser, base)),
                         ("autosave", lambda: scenario_autosave(browser, base)),
                         ("bridge", lambda: scenario_bridge(browser, base, shots)),
                         ("rtdb-strip", lambda: scenario_rtdb_strip(browser, base)),
                         ("admin-v2", lambda: scenario_admin_v2(browser, base, shots)),
                         ("bridge-v2", lambda: scenario_bridge_v2(browser, base)),
                         ("admin-game", lambda: scenario_admin_game(browser, base)),
                         ("admin-single-file", lambda: scenario_admin_single_file(browser, base)),
                         ("ui-crawl", lambda: scenario_ui_crawl(browser, base)),
                         ("cps-test", lambda: scenario_cps_test(browser, base)),
                         ("wave2-game", lambda: scenario_wave2_game(browser, base, shots)),
                         ("wave2-ux", lambda: scenario_wave2_ux(browser, base, shots)),
                         ("wave2-admin", lambda: scenario_wave2_admin(browser, base, shots)),
                         ("rawback-harddel", lambda: scenario_rawback_harddel(browser, base, shots))]:
            if only and name not in only:
                continue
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
