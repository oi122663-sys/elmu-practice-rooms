/* 엘뮤 뮤직 연습실 예약 · 저장소
 * 예약을 어디에 두고 어떻게 읽고 쓰는지만 다룬다. 화면 코드는 app.js.
 *
 * 데이터 모양 (Firebase Realtime Database)
 *   settings                      운영 시간과 스위치
 *   admins/{uid}: true            관리자 목록 (콘솔에서만 넣는다)
 *   slots/{날짜}/{방}/{HHMM}      30분 한 칸 = 노드 하나 { b, u, s, e }
 *   names/{날짜}/{방}/{HHMM}      예약 첫 칸에만 { u, name, note }
 * 30분 한 칸이 노드 하나라서, 이미 있는 칸에는 규칙이 쓰기를 막는다.
 * 여러 칸을 한 번에 쓰므로 한 칸이라도 겹치면 예약 전체가 들어가지 않는다.
 */
(function (root) {
  'use strict';

  var STEP = 30;
  var ROOM_IDS = ['g01', 'g02', 'g03', 'g04', 'g05', 'g06',
    'p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p09', 'p10', 'p11'];

  function pad(n) { return String(n).padStart(2, '0'); }
  function hhmm(m) { return pad(Math.floor(m / 60)) + pad(m % 60); }
  function toMin(k) { return Number(k.slice(0, 2)) * 60 + Number(k.slice(2)); }
  function slotKeys(s, e) {
    var out = [];
    for (var t = s; t < e; t += STEP) out.push(hhmm(t));
    return out;
  }
  function newId() {
    try {
      if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    } catch (e) { /* 아래로 */ }
    return Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  }
  function err(code) { var e = new Error(code); e.code = code; return e; }

  /* slots/{날짜} 한 덩어리를 방별 예약 목록으로 묶는다.
   * 칸에 적힌 s, e는 믿지 않고, 같은 예약 번호가 이어진 칸으로 길이를 센다. */
  function groupDay(tree) {
    var out = {};
    if (!tree || typeof tree !== 'object') return out;
    ROOM_IDS.forEach(function (room) {
      var cells = tree[room];
      if (!cells || typeof cells !== 'object') return;
      var keys = Object.keys(cells).filter(function (k) { return /^([01][0-9]|2[0-3])(00|30)$/.test(k) && cells[k]; }).sort();
      var list = [], cur = null;
      keys.forEach(function (k) {
        var c = cells[k], t = toMin(k);
        if (cur && cur.id === String(c.b || '') && cur.u === String(c.u || '') && cur.e === t) { cur.e = t + STEP; cur.keys.push(k); }
        else { cur = { id: String(c.b || ''), u: String(c.u || ''), s: t, e: t + STEP, keys: [k] }; list.push(cur); }
      });
      if (list.length) out[room] = list;
    });
    return out;
  }
  function overlaps(list, a, b) {
    return (list || []).some(function (x) { return x.s < b && a < x.e; });
  }

  /* ---------- Firebase 저장소 ----------
   * fb: Firebase 모듈 함수들 (app, database, auth를 합친 것)
   * config: Firebase 콘솔의 웹 앱 설정
   * hooks.onInit(db, auth): 시험할 때 에뮬레이터를 붙이는 자리 */
  function makeFirebaseStore(fb, config, hooks) {
    var app = fb.initializeApp(config);
    var db = fb.getDatabase(app);
    var auth = fb.getAuth(app);
    if (hooks && hooks.onInit) hooks.onInit(db, auth);

    var st = { kind: 'firebase', ready: false, live: false, uid: null, isAdmin: false, email: null, authError: null };
    var subs = [];
    var stopAdmin = null;
    function emit() { subs.slice().forEach(function (f) { f(Object.assign({}, st)); }); }

    fb.onValue(fb.ref(db, '.info/connected'), function (snap) { st.live = snap.val() === true; emit(); });

    fb.onAuthStateChanged(auth, function (user) {
      if (stopAdmin) { stopAdmin(); stopAdmin = null; }
      if (!user) {
        st.uid = null; st.isAdmin = false; st.email = null;
        emit();
        fb.signInAnonymously(auth).catch(function (e) {
          st.authError = (e && e.code) || 'auth'; st.ready = true; emit();
        });
        return;
      }
      st.uid = user.uid; st.authError = null;
      if (user.isAnonymous) { st.email = null; st.isAdmin = false; st.ready = true; emit(); return; }
      st.email = user.email || '';
      stopAdmin = fb.onValue(fb.ref(db, 'admins/' + user.uid), function (s) {
        st.isAdmin = s.val() === true; st.ready = true; emit();
      }, function () { st.isAdmin = false; st.ready = true; emit(); });
    });

    function withTimeout(p, ms) {
      return new Promise(function (resolve, reject) {
        var t = setTimeout(function () { reject(err('slow')); }, ms);
        p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
      });
    }
    function denied(e) {
      var c = String((e && (e.code || e.message)) || '').toLowerCase();
      return c.indexOf('permission') !== -1;
    }

    return {
      kind: 'firebase',
      subscribe: function (cb) {
        subs.push(cb); cb(Object.assign({}, st));
        return function () { subs = subs.filter(function (f) { return f !== cb; }); };
      },
      watchSettings: function (cb) {
        return fb.onValue(fb.ref(db, 'settings'), function (s) { cb(s.val() || null); }, function () { cb(null); });
      },
      watchDay: function (date, cb, onError) {
        return fb.onValue(fb.ref(db, 'slots/' + date), function (s) { cb(groupDay(s.val())); },
          function (e) { if (onError) onError(e); });
      },
      /* 이름은 관리자이거나 "이름 보이기"가 켜져 있을 때만 읽힌다. 막히면 빈 값을 준다. */
      watchNames: function (date, cb) {
        return fb.onValue(fb.ref(db, 'names/' + date), function (s) { cb(s.val() || {}); }, function () { cb({}); });
      },
      book: function (date, room, s, e, name, note) {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        var keys = slotKeys(s, e), id = newId(), upd = {};
        keys.forEach(function (k) { upd['slots/' + date + '/' + room + '/' + k] = { b: id, u: st.uid, s: s, e: e }; });
        upd['names/' + date + '/' + room + '/' + keys[0]] = { u: st.uid, name: name, note: note || '' };
        return withTimeout(fb.update(fb.ref(db), upd), 12000).then(function () { return id; }, function (e2) {
          if (!denied(e2)) throw (e2 && e2.code === 'slow') ? e2 : err('failed');
          /* 막힌 까닭을 가린다: 그 사이 누가 먼저 잡았는지, 아니면 권한이 없는지 */
          return fb.get(fb.ref(db, 'slots/' + date + '/' + room)).then(function (snap) {
            var tree = {}; tree[room] = snap.val();
            throw err(overlaps(groupDay(tree)[room], s, e) ? 'taken' : 'denied');
          }, function () { throw err('denied'); });
        });
      },
      cancel: function (date, room, booking) {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        var upd = {};
        booking.keys.forEach(function (k) { upd['slots/' + date + '/' + room + '/' + k] = null; });
        upd['names/' + date + '/' + room + '/' + booking.keys[0]] = null;
        return withTimeout(fb.update(fb.ref(db), upd), 12000).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      saveSettings: function (v) {
        if (!st.live) return Promise.reject(err('offline'));
        return withTimeout(fb.set(fb.ref(db, 'settings'), v), 12000).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      signIn: function (email, password) {
        return fb.signInWithEmailAndPassword(auth, email, password).catch(function () { throw err('badlogin'); });
      },
      signOut: function () { return fb.signOut(auth); }
    };
  }

  /* ---------- 미리 보기 저장소 ----------
   * 데이터베이스를 아직 연결하지 않았을 때 쓴다. 이 브라우저 안에서만 돌고 저장되지 않는다. */
  function makeDemoStore(todayDate, nowMin) {
    var st = { kind: 'demo', ready: true, live: true, uid: 'demo-me', isAdmin: false, email: null, authError: null };
    var subs = [], settings = null, days = {}, names = {};
    var setSubs = [], daySubs = [], nameSubs = [];
    function emit() { subs.slice().forEach(function (f) { f(Object.assign({}, st)); }); }
    function fire() {
      setSubs.forEach(function (f) { f(settings ? Object.assign({}, settings) : null); });
      daySubs.forEach(function (w) { w.cb(groupDay(days[w.date])); });
      nameSubs.forEach(function (w) { w.cb(JSON.parse(JSON.stringify(names[w.date] || {}))); });
    }
    function put(date, room, s, e, uid, name, note) {
      var id = newId(), keys = slotKeys(s, e);
      days[date] = days[date] || {}; days[date][room] = days[date][room] || {};
      keys.forEach(function (k) { days[date][room][k] = { b: id, u: uid, s: s, e: e }; });
      names[date] = names[date] || {}; names[date][room] = names[date][room] || {};
      names[date][room][keys[0]] = { u: uid, name: name, note: note || '' };
      return id;
    }
    /* 예시 예약: 지금 시각 언저리에 몇 개 */
    var base = Math.min(Math.max(Math.floor((nowMin || 780) / 60) * 60, 600), 1140);
    put(todayDate, 'g01', base - 60, base + 60, 'demo-other', '예시 학생 가', '예시 예약');
    put(todayDate, 'g03', base + 60, base + 120, 'demo-other', '예시 학생 나', '예시 예약');
    put(todayDate, 'p02', base, base + 90, 'demo-other', '예시 학생 다', '예시 예약');
    put(todayDate, 'p07', base - 30, base + 30, 'demo-other', '예시 학생 라', '예시 예약');
    put(todayDate, 'p10', base + 120, base + 180, 'demo-other', '예시 학생 마', '예시 예약');

    function later(fn) { return new Promise(function (resolve, reject) { setTimeout(function () { try { resolve(fn()); } catch (e) { reject(e); } }, 120); }); }
    return {
      kind: 'demo',
      setRole: function (role) { st.isAdmin = role === 'admin'; emit(); },
      subscribe: function (cb) { subs.push(cb); cb(Object.assign({}, st)); return function () { subs = subs.filter(function (f) { return f !== cb; }); }; },
      watchSettings: function (cb) { setSubs.push(cb); cb(settings); return function () { setSubs = setSubs.filter(function (f) { return f !== cb; }); }; },
      watchDay: function (date, cb) { var w = { date: date, cb: cb }; daySubs.push(w); cb(groupDay(days[date])); return function () { daySubs = daySubs.filter(function (x) { return x !== w; }); }; },
      watchNames: function (date, cb) { var w = { date: date, cb: cb }; nameSubs.push(w); cb(JSON.parse(JSON.stringify(names[date] || {}))); return function () { nameSubs = nameSubs.filter(function (x) { return x !== w; }); }; },
      book: function (date, room, s, e, name, note) {
        return later(function () {
          var tree = {}; tree[room] = (days[date] || {})[room];
          if (overlaps(groupDay(tree)[room], s, e)) throw err('taken');
          if (!st.isAdmin && settings && settings.studentBooking === false) throw err('denied');
          var id = put(date, room, s, e, st.uid, name, note); fire(); return id;
        });
      },
      cancel: function (date, room, booking) {
        return later(function () {
          if (!st.isAdmin && booking.u !== st.uid) throw err('denied');
          booking.keys.forEach(function (k) { if (days[date] && days[date][room]) delete days[date][room][k]; });
          if (names[date] && names[date][room]) delete names[date][room][booking.keys[0]];
          fire();
        });
      },
      saveSettings: function (v) { return later(function () { if (!st.isAdmin) throw err('denied'); settings = Object.assign({}, v); fire(); }); },
      signIn: function () { return Promise.reject(err('badlogin')); },
      signOut: function () { return Promise.resolve(); }
    };
  }

  var api = {
    STEP: STEP, ROOM_IDS: ROOM_IDS, hhmm: hhmm, toMin: toMin, slotKeys: slotKeys,
    groupDay: groupDay, overlaps: overlaps,
    makeFirebaseStore: makeFirebaseStore, makeDemoStore: makeDemoStore
  };
  root.ElmuStore = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
