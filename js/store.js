/* ============================================================================
   Clicker_Game — js/store.js
   Thin wrapper around the Firebase compat SDK (auth + realtime database).
   All realtime paths used by the game go through here so the local
   ui_smoke mock (scripts/mock_firebase.js) can enforce database.rules.json.
   ========================================================================== */
(function (global) {
  'use strict';
  var app = null, auth = null, db = null, ready = false;
  var listeners = [];

  function cfg() { return global.CLICKER_FIREBASE_CONFIG || null; }

  function init() {
    if (ready) return true;
    var c = cfg();
    if (!c || !c.apiKey || String(c.apiKey).indexOf('YOUR_') === 0) return false;
    if (typeof firebase === 'undefined') return false;
    try {
      app = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(c);
      auth = firebase.auth();
      db = firebase.database();
      ready = true;
      auth.onAuthStateChanged(function (u) { listeners.forEach(function (cb) { try { cb(u); } catch (e) { console.error(e); } }); });
      return true;
    } catch (e) { console.warn('Firebase init failed', e); return false; }
  }
  function onAuth(cb) { listeners.push(cb); if (ready && auth) { var u = auth.currentUser; setTimeout(function () { cb(u); }, 0); } }
  function user() { return ready && auth ? auth.currentUser : null; }

  function signIn(email, pw) { return auth.signInWithEmailAndPassword(email, pw); }
  function signUp(email, pw) { return auth.createUserWithEmailAndPassword(email, pw); }
  function signOut() { return auth.signOut(); }
  function reauth(pw) {
    var u = auth.currentUser; if (!u) return Promise.reject(new Error('not signed in'));
    var cred = firebase.auth.EmailAuthProvider.credential(u.email, pw);
    return u.reauthenticateWithCredential(cred);
  }

  function ref(path) { return db.ref(path); }
  function get(path) { return ref(path).once('value').then(function (s) { return s.val(); }); }
  function set(path, val) { return ref(path).set(val); }
  function update(obj) { return db.ref().update(obj); }
  function remove(path) { return ref(path).remove(); }
  function pushKey(path) { return ref(path).push().key; }
  function push(path, val) { var k = pushKey(path); var v = Object.assign({}, val, { id: k }); return ref(path + '/' + k).set(v).then(function () { return k; }); }
  function onValue(path, cb, errCb) {
    var r = ref(path), h = function (snap) { cb(snap.val()); };
    r.on('value', h, function (e) { if (errCb) errCb(e); });
    return function () { r.off('value', h); };
  }
  /** last N entries by key (admin logs) — orderByKey().limitToLast(n) */
  function onValueLast(path, n, cb, errCb) {
    var q = ref(path).orderByKey().limitToLast(n), h = function (snap) { cb(snap.val()); };
    q.on('value', h, function (e) { if (errCb) errCb(e); });
    return function () { q.off('value', h); };
  }

  /** write access log (append-only; failures are swallowed — logging must never block play) */
  function logAccess(uid, email, role, type, detail, ip, device) {
    if (!ready || !uid) return Promise.resolve();
    var k = pushKey('accessLogs');
    var rec = { id: k, at: Date.now(), type: String(type || 'client').slice(0, 40), actorUid: uid, actorEmail: String(email || '').slice(0, 120),
      actorRole: String(role || 'user').slice(0, 16), detail: String(detail || '').slice(0, 400), ip: String(ip || '').slice(0, 64), deleted: false };
    if (device) rec.device = String(device).slice(0, 200);
    return ref('accessLogs/' + k).set(rec).catch(function () { return null; });
  }
  function logAdmin(action, target, before, after, note, targetUid) {
    if (!ready || !auth.currentUser) return Promise.resolve();
    var k = pushKey('adminLogs'), u = auth.currentUser;
    var rec = { id: k, at: Date.now(), action: String(action).slice(0, 80), actorUid: u.uid, actorEmail: u.email || '',
      actorRole: 'admin', target: String(target || '').slice(0, 200), targetUid: targetUid ? String(targetUid).slice(0, 64) : '',
      before: String(before === undefined ? '' : (typeof before === 'string' ? before : JSON.stringify(before))).slice(0, 6000),
      after: String(after === undefined ? '' : (typeof after === 'string' ? after : JSON.stringify(after))).slice(0, 6000),
      note: String(note || '').slice(0, 300), deleted: false };
    if (!rec.targetUid) delete rec.targetUid;
    if (!rec.note) delete rec.note;
    return ref('adminLogs/' + k).set(rec).then(function () { return k; });
  }

  global.ClickerStore = { init: init, onAuth: onAuth, user: user, signIn: signIn, signUp: signUp, signOut: signOut, reauth: reauth,
    ref: ref, get: get, set: set, update: update, remove: remove, push: push, pushKey: pushKey, onValue: onValue, onValueLast: onValueLast,
    logAccess: logAccess, logAdmin: logAdmin, isReady: function () { return ready; } };
})(window);
