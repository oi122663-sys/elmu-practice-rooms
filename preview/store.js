/* 엘뮤 뮤직 연습실 예약 · 저장소
 * 예약을 어디에 두고 어떻게 읽고 쓰는지만 다룬다. 화면 코드는 app.js.
 *
 * 데이터 모양 (Firebase Realtime Database)
 *   settings                      운영 시간과 스위치
 *   admins/{uid}: true            관리자 목록 (콘솔에서 넣거나, 이미 관리자인 사람이 관리자 아이디를 만들 때 넣는다)
 *   users/{uid}                   가입한 학생 { id, name, at }
 *   slots/{날짜}/{방}/{HHMM}      30분 한 칸 = 노드 하나 { b, u, s, e, p }
 *                                 p: true 는 학생이 신청하고 관리자 승인을 기다리는 칸.
 *                                 관리자가 승인하면 p가 빠진다. p가 없는 칸은 확정된 예약.
 *   names/{날짜}/{방}/{HHMM}      예약 첫 칸에만 { u, name, note }
 *   day/{날짜}/{uid}             그 학생이 그 날짜에 넣은 신청 하나 { b: 예약 번호, r: 방, s, e }.
 *                                하루 한 번과 최대 시간은 화면뿐 아니라 데이터베이스 규칙이 이 기록으로 지킨다.
 *   asks/{uid}/{날짜}            학생이 날짜만 신청한 것 { at }. 운영자가 방과 시간을 정하는 방식(settings.assign)에서 쓴다.
 *                                관리자가 방과 시간을 정하면 그 학생 이름으로 확정된 예약이 slots 에 들어가고 이 기록은 지워진다.
 *   lessons/w/{요일}/{방}/{HHMM}  매주 그 요일의 레슨 시간 (true). 요일은 0(일)~6(토)
 *   lessons/d/{날짜}/{방}/{HHMM}  그 날만의 레슨 시간 (true). 방과 시간만 적고 이름은 넣지 않는다.
 * 30분 한 칸이 노드 하나라서, 이미 있는 칸에는 규칙이 쓰기를 막는다.
 * 여러 칸을 한 번에 쓰므로 한 칸이라도 겹치면 예약 전체가 들어가지 않는다.
 *
 * 학생 계정
 *   학생은 아이디와 비밀번호로 가입한다. Firebase 로그인은 이메일 꼴만 받으므로
 *   아이디 뒤에 "@프로젝트 주소"를 붙여서 넘긴다. 실제로 메일이 오가는 주소가 아니다.
 *   비밀번호는 Firebase 로그인이 맡고, 데이터베이스에는 넣지 않는다.
 *
 * 관리자 아이디
 *   관리자도 같은 방식의 아이디로 로그인할 수 있다. 이미 관리자인 사람이 관리자 화면에서
 *   아이디와 비밀번호를 직접 정하면, 그 계정을 만들고 admins 에 올린다 (createAdminId).
 *   비밀번호는 여기서도 Firebase 로그인에만 넘기고, 파일이나 데이터베이스에는 남기지 않는다.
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
  var WAKE_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/;

  var ID_RE = /^[a-z0-9]{4,20}$/;
  function normId(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
  function validId(v) { return ID_RE.test(v); }
  /* 관리자용으로 남겨 둔 아이디. 학생은 이 아이디로 가입할 수 없다. */
  var RESERVED_IDS = ['elmuelmu'];
  function reservedId(v) { return RESERVED_IDS.indexOf(normId(v)) !== -1; }
  function studentDomain(config) { return String((config && config.authDomain) || 'students.invalid').toLowerCase(); }
  /* Firebase 로그인 오류를 화면에서 쓰는 짧은 이름으로 바꾼다 */
  function authCode(e, fallback) {
    var c = String((e && e.code) || '');
    if (c.indexOf('email-already-in-use') !== -1) return 'idtaken';
    if (c.indexOf('weak-password') !== -1 || c.indexOf('password-does-not-meet') !== -1) return 'weakpw';
    if (c.indexOf('invalid-email') !== -1) return 'badid';
    if (c.indexOf('network-request-failed') !== -1) return 'offline';
    if (c.indexOf('too-many-requests') !== -1) return 'toomany';
    if (c.indexOf('operation-not-allowed') !== -1 || c.indexOf('admin-restricted') !== -1) return 'nosignup';
    return fallback;
  }
  function userList(tree) {
    var out = [];
    if (!tree || typeof tree !== 'object') return out;
    Object.keys(tree).forEach(function (uid) {
      var v = tree[uid];
      if (!v || typeof v !== 'object' || !v.name) return;
      out.push({ uid: uid, id: String(v.id || ''), name: String(v.name), at: typeof v.at === 'number' ? v.at : 0, ok: v.ok === true });
    });
    out.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : (a.id < b.id ? -1 : 1); });
    return out;
  }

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
        var pend = c.p === true;
        if (cur && cur.id === String(c.b || '') && cur.u === String(c.u || '') && cur.p === pend && cur.e === t) { cur.e = t + STEP; cur.keys.push(k); }
        else { cur = { id: String(c.b || ''), u: String(c.u || ''), s: t, e: t + STEP, keys: [k], p: pend }; list.push(cur); }
      });
      if (list.length) out[room] = list;
    });
    return out;
  }
  function overlaps(list, a, b) {
    return (list || []).some(function (x) { return x.s < b && a < x.e; });
  }
  /* 그 날짜에 이 사람이 넣은 신청이나 예약 하나를 찾는다. 학생은 하루에 한 번만 신청한다. */
  function ownOnDay(dayTree, uid) {
    if (!uid) return null;
    var g = groupDay(dayTree), found = null;
    ROOM_IDS.forEach(function (room) {
      (g[room] || []).forEach(function (b) { if (!found && b.u === uid) found = { room: room, s: b.s, e: b.e, p: b.p }; });
    });
    return found;
  }
  /* asks 를 [{ u, d, at }] 로 편다. uid 를 주면 그 학생 것만 담긴 덩어리({ 날짜: { at } })로 본다. */
  function askList(tree, uid) {
    var out = [];
    if (!tree || typeof tree !== 'object') return out;
    var add = function (u, days) {
      if (!days || typeof days !== 'object') return;
      Object.keys(days).forEach(function (d) {
        if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d) && days[d]) out.push({ u: u, d: d, at: Number(days[d].at) || 0 });
      });
    };
    if (uid) add(uid, tree); else Object.keys(tree).forEach(function (u) { add(u, tree[u]); });
    out.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.at - b.at; });
    return out;
  }
  /* slots 를 날짜째로 받은 덩어리를 { 날짜: { 방: [예약] } } 로 묶는다 */
  /* 레슨 시간표를 { w: { 요일: { 방: [시작 분, ...] } }, d: { 날짜: { 방: [...] } } } 로 고른다. 모양이 다른 것은 버린다. */
  function lessonPlace(scope, key, room) {
    if (ROOM_IDS.indexOf(room) === -1) return false;
    if (scope === 'w') return /^[0-6]$/.test(String(key));
    if (scope === 'd') return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(key));
    return false;
  }
  function lessonTree(tree) {
    var out = { w: {}, d: {} };
    if (!tree || typeof tree !== 'object') return out;
    ['w', 'd'].forEach(function (scope) {
      var part = tree[scope];
      if (!part || typeof part !== 'object') return;
      Object.keys(part).forEach(function (key) {
        var rooms = part[key];
        if (!rooms || typeof rooms !== 'object') return;
        Object.keys(rooms).forEach(function (room) {
          var cells = rooms[room];
          if (!lessonPlace(scope, key, room) || !cells || typeof cells !== 'object') return;
          var list = Object.keys(cells).filter(function (k) { return /^([01][0-9]|2[0-3])(00|30)$/.test(k) && cells[k] === true; }).map(toMin).sort(function (x, y) { return x - y; });
          if (list.length) (out[scope][key] = out[scope][key] || {})[room] = list;
        });
      });
    });
    return out;
  }
  function groupDays(tree) {
    var out = {};
    if (!tree || typeof tree !== 'object') return out;
    Object.keys(tree).forEach(function (d) {
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d)) return;
      var g = groupDay(tree[d]);
      if (Object.keys(g).length) out[d] = g;
    });
    return out;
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

    var domain = studentDomain(config);
    var st = { kind: 'firebase', ready: false, live: false, uid: null, isAdmin: false, email: null,
      account: false, student: false, loginId: null, profile: null, joining: false };
    var subs = [];
    var stopAdmin = null, stopProfile = null;
    function emit() { subs.slice().forEach(function (f) { f(Object.assign({}, st)); }); }

    fb.onValue(fb.ref(db, '.info/connected'), function (snap) { st.live = snap.val() === true; emit(); });

    fb.onAuthStateChanged(auth, function (user) {
      if (stopAdmin) { stopAdmin(); stopAdmin = null; }
      if (stopProfile) { stopProfile(); stopProfile = null; }
      st.uid = null; st.isAdmin = false; st.email = null;
      st.account = false; st.student = false; st.loginId = null; st.profile = null;
      if (user && user.isAnonymous) {
        /* 예전 버전이 남긴 이름 없는 방문자 로그인은 이제 쓰지 않는다 */
        fb.signOut(auth).catch(function () { st.ready = true; emit(); });
        return;
      }
      if (!user) { st.ready = true; emit(); return; }
      var mail = String(user.email || '').toLowerCase(), cut = mail.lastIndexOf('@');
      st.uid = user.uid; st.email = mail; st.account = true;
      st.student = cut > 0 && mail.slice(cut + 1) === domain && validId(mail.slice(0, cut));
      st.loginId = st.student ? mail.slice(0, cut) : null;
      st.ready = false;
      var got = { admin: false, profile: false };
      function settle() { st.ready = got.admin && got.profile; emit(); }
      emit();
      stopAdmin = fb.onValue(fb.ref(db, 'admins/' + user.uid), function (s) {
        st.isAdmin = s.val() === true; got.admin = true; settle();
      }, function () { st.isAdmin = false; got.admin = true; settle(); });
      stopProfile = fb.onValue(fb.ref(db, 'users/' + user.uid), function (s) {
        var v = s.val();
        /* ok 는 관리자가 가입을 승인했다는 표시다. 관리자만 적을 수 있다. */
        st.profile = (v && typeof v === 'object' && v.name) ? { id: String(v.id || ''), name: String(v.name), ok: v.ok === true } : null;
        got.profile = true; settle();
      }, function () { st.profile = null; got.profile = true; settle(); });
    });

    function withTimeout(p, ms) {
      return new Promise(function (resolve, reject) {
        var t = setTimeout(function () { reject(err('slow')); }, ms);
        p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
      });
    }
    /* 알림을 보내는 프로그램을 바로 부른다. 줄에 세운 일이 다음 1분을 기다리지 않고 곧 나가게 하려는 것이다.
     * 부르는 주소는 config.js 의 ELMU_WAKE_URL 이고, 구글 Apps Script 웹 앱 주소 꼴일 때만 쓴다.
     * 아무 내용도 보내지 않는다: 프로그램은 불리면 자기 줄을 한 번 확인할 뿐이다.
     * 부르지 못해도 괜찮다. 프로그램이 1분마다 스스로도 확인한다. */
    function wake() {
      try {
        var url = root.ELMU_WAKE_URL;
        if (typeof url !== 'string' || !WAKE_RE.test(url) || typeof root.fetch !== 'function') return;
        var p = root.fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', body: '1' });
        if (p && p.catch) p.catch(function () {});
      } catch (e) { /* 알림은 덤이다 */ }
    }
    /* 꺼 둔 앱에도 알림이 가게, 알릴 일을 줄(events)에 세워 둔다. 알림 프로그램이 읽어 휴대폰으로 보내고 지운다.
     * 줄에 세운 뒤 프로그램을 바로 부르고, 프로그램은 1분마다 스스로도 확인한다.
     * 줄에 세우지 못해도 하던 일은 그대로 끝낸다: 알림은 덤이다. */
    function ping(ev, uid) {
      try {
        var who = uid || st.uid;
        if (!who) return;
        var rec = { u: who, at: fb.serverTimestamp() };
        Object.keys(ev).forEach(function (k) { if (ev[k] !== undefined && ev[k] !== null && ev[k] !== false) rec[k] = ev[k]; });
        var p = fb.set(fb.ref(db, 'events/' + newId()), rec);
        if (p && p.then) p.then(wake, function () {});
      } catch (e) { /* 알림 줄이 막혀 있어도 그냥 넘어간다 */ }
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
        /* 학생이 넣으면 승인 대기로 들어가고, 관리자가 넣으면 바로 확정이다 */
        var pend = !st.isAdmin;
        keys.forEach(function (k) {
          var rec = { b: id, u: st.uid, s: s, e: e };
          if (pend) rec.p = true;
          upd['slots/' + date + '/' + room + '/' + k] = rec;
        });
        upd['names/' + date + '/' + room + '/' + keys[0]] = { u: st.uid, name: name, note: note || '' };
        /* 학생 신청은 "그 날짜의 내 신청" 기록과 한 묶음으로 들어간다. 규칙이 이 기록으로 하루 한 번과 최대 시간을 지켜서,
         * 화면을 거치지 않고 넣어도 두 번째 신청이나 더 긴 신청은 데이터베이스가 받지 않는다. */
        if (pend) upd['day/' + date + '/' + st.uid] = { b: id, r: room, s: s, e: e };
        /* 학생은 하루에 한 번만: 넣기 전에 그 날짜를 한 번 읽어 자기 신청이 있는지 본다 (까닭을 바로 알려 주려는 것) */
        var first = pend
          ? withTimeout(fb.get(fb.ref(db, 'slots/' + date)), 12000).then(function (snap) {
              if (ownOnDay(snap.val(), st.uid)) throw err('daily');
            }, function (e0) { throw (e0 && e0.code === 'slow') ? e0 : err('failed'); })
          : Promise.resolve();
        return first.then(function () { return withTimeout(fb.update(fb.ref(db), upd), 12000); }).then(function () {
          if (pend) ping({ k: 'req', to: 'admin', d: date, r: room, s: s, e: e });
          return id;
        }, function (e2) {
          if (e2 && e2.code === 'daily') throw e2;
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
        /* 그 날짜의 신청 기록도 같이 지운다. 학생은 자기 것, 관리자는 그 예약을 넣은 학생 것 */
        var owner = st.isAdmin ? booking.u : st.uid;
        if (owner) upd['day/' + date + '/' + owner] = null;
        return withTimeout(fb.update(fb.ref(db), upd), 12000).then(function () {
          if (!st.isAdmin) ping({ k: 'cancel', to: 'admin', d: date, r: room, s: booking.s, e: booking.e, p: !!booking.p });
          else if (booking.u && booking.u !== st.uid) ping({ k: booking.p ? 'no' : 'off', to: booking.u, d: date, r: room, s: booking.s, e: booking.e });
        }).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      /* 관리자 승인: 같은 예약 번호와 같은 학생인 칸에서 p만 뺀다.
       * 그 사이 신청이 취소됐거나 다른 신청으로 바뀌었으면 규칙이 막고, 'gone'으로 알린다. */
      approve: function (date, room, booking) {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        var upd = {};
        booking.keys.forEach(function (k) {
          upd['slots/' + date + '/' + room + '/' + k] = { b: booking.id, u: booking.u, s: booking.s, e: booking.e };
        });
        return withTimeout(fb.update(fb.ref(db), upd), 12000).then(function () {
          if (booking.u && booking.u !== st.uid) ping({ k: 'ok', to: booking.u, d: date, r: room, s: booking.s, e: booking.e });
        }).catch(function (e2) {
          if (denied(e2)) throw err(st.isAdmin ? 'gone' : 'denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      /* ---- 날짜만 신청하고, 방과 시간은 관리자가 정하는 방식 ---- */
      /* 관리자는 모든 신청을, 학생은 자기 신청만 듣는다. 막히면 null 을 준다. */
      watchAsks: function (cb) {
        if (!st.uid) { cb([]); return function () {}; }
        var mine = !st.isAdmin, uid = st.uid;
        return fb.onValue(fb.ref(db, mine ? 'asks/' + uid : 'asks'), function (s) { cb(askList(s.val(), mine ? uid : null)); }, function () { cb(null); });
      },
      /* 학생: 그 날짜에 연습실을 쓰고 싶다고 신청한다. 날짜마다 하나뿐이고, 이미 배정된 날에는 넣지 못한다 (규칙도 막는다). */
      ask: function (date) {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        var uid = st.uid;
        return withTimeout(fb.get(fb.ref(db, 'day/' + date + '/' + uid)), 12000).then(function (snap) {
          if (snap.val()) throw err('daily');
        }, function (e0) { throw (e0 && e0.code === 'slow') ? e0 : err('failed'); }).then(function () {
          return withTimeout(fb.set(fb.ref(db, 'asks/' + uid + '/' + date), { at: fb.serverTimestamp() }), 12000);
        }).then(function () { ping({ k: 'ask', to: 'admin', d: date }); }, function (e2) {
          if (e2 && (e2.code === 'daily' || e2.code === 'slow' || e2.code === 'failed')) throw e2;
          if (!denied(e2)) throw err('failed');
          return fb.get(fb.ref(db, 'asks/' + uid + '/' + date)).then(function (snap) { throw err(snap.val() ? 'asked' : 'denied'); },
            function () { throw err('denied'); });
        });
      },
      /* 학생: 아직 배정되지 않은 자기 신청을 거둔다 */
      unask: function (date) {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        return withTimeout(fb.set(fb.ref(db, 'asks/' + st.uid + '/' + date), null), 12000).then(function () {
          ping({ k: 'unask', to: 'admin', d: date });
        }, function (e2) { if (denied(e2)) throw err('denied'); throw (e2 && e2.code === 'slow') ? e2 : err('failed'); });
      },
      /* 관리자: 날짜 신청을 거절한다 */
      deny: function (uid, date) {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        return withTimeout(fb.set(fb.ref(db, 'asks/' + uid + '/' + date), null), 12000).then(function () {
          ping({ k: 'deny', to: uid, d: date });
        }, function (e2) { if (denied(e2)) throw err('denied'); throw (e2 && e2.code === 'slow') ? e2 : err('failed'); });
      },
      /* 관리자: 날짜 신청에 방과 시간을 정해 준다. 그 학생의 확정된 예약, 이름, 그 날짜의 기록을 넣고 신청을 지운다.
       * 한 묶음으로 들어가므로 한 칸이라도 겹치면 아무것도 들어가지 않는다. 그 사이 학생이 신청을 거뒀으면 'gone'. */
      assign: function (uid, date, room, s, e, name) {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        var keys = slotKeys(s, e), id = newId(), upd = {};
        keys.forEach(function (k) { upd['slots/' + date + '/' + room + '/' + k] = { b: id, u: uid, s: s, e: e }; });
        upd['names/' + date + '/' + room + '/' + keys[0]] = { u: uid, name: name, note: '' };
        upd['day/' + date + '/' + uid] = { b: id, r: room, s: s, e: e };
        upd['asks/' + uid + '/' + date] = null;
        return withTimeout(fb.get(fb.ref(db, 'asks/' + uid + '/' + date)), 12000).then(function (snap) {
          if (!snap.val()) throw err('gone');
        }, function (e0) { throw (e0 && e0.code === 'slow') ? e0 : err('failed'); }).then(function () {
          return withTimeout(fb.update(fb.ref(db), upd), 12000);
        }).then(function () { ping({ k: 'ok', to: uid, d: date, r: room, s: s, e: e }); return id; }, function (e2) {
          if (e2 && (e2.code === 'gone' || e2.code === 'slow' || e2.code === 'failed')) throw e2;
          if (!denied(e2)) throw err('failed');
          return fb.get(fb.ref(db, 'slots/' + date + '/' + room)).then(function (snap) {
            var tree = {}; tree[room] = snap.val();
            throw err(overlaps(groupDay(tree)[room], s, e) ? 'taken' : 'denied');
          }, function () { throw err('denied'); });
        });
      },
      /* 오늘부터의 예약을 날짜째로 듣는다. 관리자와 가입한 학생만 읽힌다. 막히면 null을 준다. */
      watchFrom: function (fromDate, cb) {
        var q = fb.query(fb.ref(db, 'slots'), fb.orderByKey(), fb.startAt(fromDate));
        return fb.onValue(q, function (s) { cb(groupDays(s.val())); }, function () { cb(null); });
      },
      /* 관리자만 읽힌다. 막히면 빈 값을 준다. */
      watchNamesFrom: function (fromDate, cb) {
        var q = fb.query(fb.ref(db, 'names'), fb.orderByKey(), fb.startAt(fromDate));
        return fb.onValue(q, function (s) { cb(s.val() || {}); }, function () { cb({}); });
      },
      saveSettings: function (v) {
        if (!st.live) return Promise.reject(err('offline'));
        return withTimeout(fb.set(fb.ref(db, 'settings'), v), 12000).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      /* 관리자만 읽힌다. 막히면 null을 준다. */
      watchUsers: function (cb) {
        return fb.onValue(fb.ref(db, 'users'), function (s) { cb(userList(s.val())); }, function () { cb(null); });
      },
      removeUser: function (uid) {
        if (!st.live) return Promise.reject(err('offline'));
        return withTimeout(fb.set(fb.ref(db, 'users/' + uid), null), 12000).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      /* 가입 승인: 그 학생 기록에 ok 만 적는다. 그 사이 기록이 지워졌으면 규칙이 막고, 'gone'으로 알린다. */
      approveUser: function (uid) {
        if (!st.live) return Promise.reject(err('offline'));
        return withTimeout(fb.set(fb.ref(db, 'users/' + uid + '/ok'), true), 12000).then(function () {
          ping({ k: 'joinok', to: uid });
        }).catch(function (e2) {
          if (denied(e2)) throw err(st.isAdmin ? 'gone' : 'denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      /* 학생 가입: 계정을 만들고 바로 이름을 적어 둔다.
       * 계정은 만들어졌는데 이름을 적지 못하면 'noprofile'로 알리고, 화면이 이름만 다시 받는다. */
      signUp: function (id, password, name) {
        id = normId(id);
        if (!validId(id)) return Promise.reject(err('badid'));
        if (reservedId(id)) return Promise.reject(err('idtaken'));
        st.joining = true; emit();
        function end() { st.joining = false; emit(); }
        return fb.createUserWithEmailAndPassword(auth, id + '@' + domain, password).then(function (cred) {
          var rec = { id: id, name: name, at: fb.serverTimestamp() };
          return withTimeout(fb.set(fb.ref(db, 'users/' + cred.user.uid), rec), 12000).then(function () {
            ping({ k: 'join', to: 'admin' }, cred.user.uid);
            end();
          }, function () {
            end(); throw err('noprofile');
          });
        }, function (e) { end(); throw err(authCode(e, 'failed')); });
      },
      saveProfile: function (name) {
        if (!st.uid || !st.loginId) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        var rec = { id: st.loginId, name: name, at: fb.serverTimestamp() };
        var fresh = !st.profile;
        return withTimeout(fb.set(fb.ref(db, 'users/' + st.uid), rec), 12000).then(function () {
          if (fresh) ping({ k: 'join', to: 'admin' });
        }).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      /* 관리자 아이디 만들기: 지금 로그인한 관리자가 아이디와 비밀번호를 정한다.
       * 지금 로그인을 그대로 두려고 계정은 따로 연 임시 연결에서 만들고, 만든 계정을 admins 에 올린다.
       * admins 에 올리지 못하면 만든 계정을 다시 지워서 같은 아이디로 또 해 볼 수 있게 한다. */
      createAdminId: function (id, password) {
        id = normId(id);
        if (!validId(id)) return Promise.reject(err('badid'));
        if (!st.uid || !st.isAdmin) return Promise.reject(err('denied'));
        if (!st.live) return Promise.reject(err('offline'));
        var app2, auth2;
        try {
          app2 = fb.initializeApp(config, 'elmu-setup-' + newId());
          auth2 = (fb.initializeAuth && fb.inMemoryPersistence) ? fb.initializeAuth(app2, { persistence: fb.inMemoryPersistence }) : fb.getAuth(app2);
        } catch (e0) { return Promise.reject(err('failed')); }
        function close() {
          var p;
          try { p = fb.signOut(auth2); } catch (e1) { p = null; }
          return Promise.resolve(p).catch(function () {}).then(function () {
            if (!fb.deleteApp) return null;
            try { return Promise.resolve(fb.deleteApp(app2)).catch(function () {}); } catch (e2) { return null; }
          });
        }
        return fb.createUserWithEmailAndPassword(auth2, id + '@' + domain, password).then(function (cred) {
          return withTimeout(fb.set(fb.ref(db, 'admins/' + cred.user.uid), true), 12000).then(function () {
            return close().then(function () { return id; });
          }, function (e3) {
            var undo;
            try { undo = fb.deleteUser ? fb.deleteUser(cred.user) : null; } catch (e4) { undo = null; }
            return Promise.resolve(undo).catch(function () {}).then(close).then(function () {
              throw (e3 && e3.code === 'slow') ? e3 : err(denied(e3) ? 'norule' : 'failed');
            });
          });
        }, function (e) { return close().then(function () { throw err(authCode(e, 'failed')); }); });
      },
      /* 학생은 아이디로, 관리자는 관리자 아이디나 이메일 주소로 로그인한다 */
      signIn: function (who, password) {
        var v = String(who == null ? '' : who).trim(), email;
        if (v.indexOf('@') !== -1) email = v;
        else { v = normId(v); if (!validId(v)) return Promise.reject(err('badlogin')); email = v + '@' + domain; }
        return fb.signInWithEmailAndPassword(auth, email, password).catch(function (e) { throw err(authCode(e, 'badlogin')); });
      },
      /* ----- 꺼 둔 앱 알림 ----- */
      app: app,
      /* 이 기기의 알림 주소를 내 계정 아래에 적어 둔다. 로그아웃할 때 지운다. */
      savePush: function (dev, token, adminPage) {
        if (!st.uid) return Promise.reject(err('noauth'));
        var rec = { t: String(token), at: fb.serverTimestamp() };
        if (adminPage) rec.a = true;
        return withTimeout(fb.set(fb.ref(db, 'push/' + st.uid + '/' + dev), rec), 12000);
      },
      dropPush: function (dev) {
        if (!st.uid) return Promise.resolve();
        return withTimeout(fb.set(fb.ref(db, 'push/' + st.uid + '/' + dev), null), 4000).catch(function () {});
      },
      /* 나에게 시험 알림 하나를 줄에 세운다 */
      pushTest: function () {
        if (!st.uid) return Promise.reject(err('noauth'));
        if (!st.live) return Promise.reject(err('offline'));
        return withTimeout(fb.set(fb.ref(db, 'events/' + newId()), { k: 'test', to: st.uid, u: st.uid, at: fb.serverTimestamp() }), 12000).then(wake).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      /* 알림을 보내는 프로그램이 마지막으로 다녀간 때. 오래됐으면 쉬고 있다는 뜻이다. */
      watchBeat: function (cb) {
        return fb.onValue(fb.ref(db, 'status/beat'), function (s) { cb(Number(s.val()) || 0); }, function () { cb(0); });
      },
      /* 방 이름을 알림 글에 쓸 수 있게 적어 둔다. 관리자만 적을 수 있다. */
      syncLabels: function (map) {
        if (!st.uid || !st.isAdmin) return Promise.resolve(false);
        return fb.get(fb.ref(db, 'labels')).then(function (snap) {
          var cur = snap.val() || {};
          var same = Object.keys(map).length === Object.keys(cur).length && Object.keys(map).every(function (k) { return cur[k] === map[k]; });
          if (same) return false;
          return fb.set(fb.ref(db, 'labels'), map).then(function () { return true; });
        }).catch(function () { return false; });
      },
      /* 레슨 시간표. 누구나 읽고 관리자만 적는다.
       * lessons/w/{요일 0(일)~6(토)}/{방}/{HHMM}: true 는 매주 그 요일, lessons/d/{날짜}/{방}/{HHMM}: true 는 그 날만.
       * 방과 시간만 적는다. 학생이나 선생님 이름은 넣지 않는다. */
      watchLessons: function (cb) {
        return fb.onValue(fb.ref(db, 'lessons'), function (s) { cb(lessonTree(s.val())); }, function () { cb(null); });
      },
      setLessons: function (scope, key, room, starts, on) {
        if (!st.live) return Promise.reject(err('offline'));
        if (!lessonPlace(scope, key, room)) return Promise.reject(err('failed'));
        var map = {};
        starts.forEach(function (t) { map[hhmm(t)] = on ? true : null; });
        return withTimeout(fb.update(fb.ref(db, 'lessons/' + scope + '/' + key + '/' + room), map), 12000).catch(function (e2) {
          if (denied(e2)) throw err('denied');
          throw (e2 && e2.code === 'slow') ? e2 : err('failed');
        });
      },
      signOut: function () { return fb.signOut(auth); }
    };
  }

  /* ---------- 미리 보기 저장소 ----------
   * 데이터베이스를 아직 연결하지 않았을 때 쓴다. 이 브라우저 안에서만 돌고 저장되지 않는다. */
  function makeDemoStore(todayDate, nowMin) {
    var st = { kind: 'demo', ready: true, live: true, uid: 'demo-me', isAdmin: false, email: null,
      account: true, student: true, loginId: 'preview', profile: { id: 'preview', name: '미리 보기 학생', ok: true }, joining: false };
    var people = { 'demo-me': { id: 'preview', name: '미리 보기 학생', at: 0, ok: true }, 'demo-other': { id: 'sample01', name: '예시 학생 가', at: 0, ok: true },
      'demo-wait': { id: 'sample02', name: '예시 학생 바', at: 0 } };
    var userSubs = [];
    /* 시험에서는 처음 설정을 미리 정해 둘 수 있다 (ELMU_DEMO_SETTINGS) */
    var seed = root.ELMU_DEMO_SETTINGS && typeof root.ELMU_DEMO_SETTINGS === 'object' ? root.ELMU_DEMO_SETTINGS : null;
    var subs = [], settings = seed ? Object.assign({}, seed) : null, days = {}, names = {};
    var asks = {}, askSubs = [];
    function askOut(w) { return w.admin ? askList(asks, null) : askList(asks[st.uid] || {}, st.uid); }
    var setSubs = [], daySubs = [], nameSubs = [], fromSubs = [], nameFromSubs = [];
    var lessons = {}, lessonSubs = [];
    function fromTree(src, fromDate) {
      var out = {};
      Object.keys(src).forEach(function (d) { if (d >= fromDate) out[d] = src[d]; });
      return JSON.parse(JSON.stringify(out));
    }
    function emit() { subs.slice().forEach(function (f) { f(Object.assign({}, st)); }); }
    function fire() {
      setSubs.forEach(function (f) { f(settings ? Object.assign({}, settings) : null); });
      daySubs.forEach(function (w) { w.cb(groupDay(days[w.date])); });
      nameSubs.forEach(function (w) { w.cb(JSON.parse(JSON.stringify(names[w.date] || {}))); });
      userSubs.forEach(function (f) { f(userList(people)); });
      lessonSubs.forEach(function (f) { f(lessonTree(lessons)); });
      fromSubs.forEach(function (w) { w.cb(groupDays(fromTree(days, w.date))); });
      nameFromSubs.forEach(function (w) { w.cb(fromTree(names, w.date)); });
      askSubs.forEach(function (w) { w.cb(askOut(w)); });
    }
    function put(date, room, s, e, uid, name, note, pend) {
      var id = newId(), keys = slotKeys(s, e);
      days[date] = days[date] || {}; days[date][room] = days[date][room] || {};
      keys.forEach(function (k) {
        var rec = { b: id, u: uid, s: s, e: e };
        if (pend) rec.p = true;
        days[date][room][k] = rec;
      });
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
    /* 방과 시간을 관리자가 정하는 방식에서는 날짜만 신청한 예시를, 학생이 고르는 방식에서는 시간까지 고른 예시를 둔다 */
    if (seed && seed.assign === false) put(todayDate, 'p10', base + 120, base + 180, 'demo-other', '예시 학생 마', '예시 신청', true);
    else asks['demo-other'] = (function () { var o = {}; o[todayDate] = { at: 1 }; return o; })();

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
          if (!st.isAdmin && !(settings && settings.assign === false)) throw err('denied');
          if (!st.isAdmin && ownOnDay(days[date], st.uid)) throw err('daily');
          /* 미리 보기에서 관리자가 넣은 예약은 학생 본인의 것이 아니다 */
          var id = put(date, room, s, e, st.isAdmin ? 'demo-admin' : st.uid, name, note, !st.isAdmin); fire(); return id;
        });
      },
      watchAsks: function (cb) {
        var w = { cb: cb, admin: st.isAdmin }; askSubs.push(w); cb(askOut(w));
        return function () { askSubs = askSubs.filter(function (x) { return x !== w; }); };
      },
      ask: function (date) {
        return later(function () {
          if (st.isAdmin || (settings && (settings.studentBooking === false || settings.assign === false))) throw err('denied');
          if (ownOnDay(days[date], st.uid)) throw err('daily');
          asks[st.uid] = asks[st.uid] || {};
          if (asks[st.uid][date]) throw err('asked');
          asks[st.uid][date] = { at: Date.now() }; fire();
        });
      },
      peekAsks: function (admin) { return askOut({ admin: !!admin }); },
      unask: function (date) { return later(function () { if (asks[st.uid]) delete asks[st.uid][date]; fire(); }); },
      deny: function (uid, date) { return later(function () { if (!st.isAdmin) throw err('denied'); if (asks[uid]) delete asks[uid][date]; fire(); }); },
      assign: function (uid, date, room, s, e, name) {
        return later(function () {
          if (!st.isAdmin) throw err('denied');
          if (!asks[uid] || !asks[uid][date]) throw err('gone');
          var tree = {}; tree[room] = (days[date] || {})[room];
          if (overlaps(groupDay(tree)[room], s, e)) throw err('taken');
          var id = put(date, room, s, e, uid, name, '', false); delete asks[uid][date]; fire(); return id;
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
      approve: function (date, room, booking) {
        return later(function () {
          if (!st.isAdmin) throw err('denied');
          var cells = (days[date] || {})[room] || {};
          var same = booking.keys.every(function (k) { return cells[k] && cells[k].b === booking.id && cells[k].u === booking.u; });
          if (!same) throw err('gone');
          booking.keys.forEach(function (k) { delete cells[k].p; });
          fire();
        });
      },
      watchFrom: function (fromDate, cb) { var w = { date: fromDate, cb: cb }; fromSubs.push(w); cb(groupDays(fromTree(days, fromDate))); return function () { fromSubs = fromSubs.filter(function (x) { return x !== w; }); }; },
      watchNamesFrom: function (fromDate, cb) { var w = { date: fromDate, cb: cb }; nameFromSubs.push(w); cb(fromTree(names, fromDate)); return function () { nameFromSubs = nameFromSubs.filter(function (x) { return x !== w; }); }; },
      saveSettings: function (v) { return later(function () { if (!st.isAdmin) throw err('denied'); settings = Object.assign({}, v); fire(); }); },
      watchUsers: function (cb) { userSubs.push(cb); cb(userList(people)); return function () { userSubs = userSubs.filter(function (f) { return f !== cb; }); }; },
      removeUser: function (uid) { return later(function () { if (!st.isAdmin) throw err('denied'); delete people[uid]; fire(); }); },
      approveUser: function (uid) { return later(function () { if (!st.isAdmin) throw err('denied'); if (!people[uid]) throw err('gone'); people[uid].ok = true; fire(); }); },
      watchLessons: function (cb) { lessonSubs.push(cb); cb(lessonTree(lessons)); return function () { lessonSubs = lessonSubs.filter(function (f) { return f !== cb; }); }; },
      setLessons: function (scope, key, room, starts, on) {
        return later(function () {
          if (!st.isAdmin) throw err('denied');
          if (!lessonPlace(scope, key, room)) throw err('failed');
          var cells = ((lessons[scope] = lessons[scope] || {})[key] = lessons[scope][key] || {})[room] = lessons[scope][key][room] || {};
          starts.forEach(function (t) { if (on) cells[hhmm(t)] = true; else delete cells[hhmm(t)]; });
          fire();
        });
      },
      signUp: function () { return Promise.reject(err('nosignup')); },
      saveProfile: function () { return Promise.reject(err('denied')); },
      signIn: function () { return Promise.reject(err('badlogin')); },
      signOut: function () { return Promise.resolve(); }
    };
  }

  var api = {
    STEP: STEP, ROOM_IDS: ROOM_IDS, hhmm: hhmm, toMin: toMin, slotKeys: slotKeys,
    groupDay: groupDay, groupDays: groupDays, lessonTree: lessonTree, overlaps: overlaps, ownOnDay: ownOnDay, askList: askList, normId: normId, validId: validId, userList: userList,
    makeFirebaseStore: makeFirebaseStore, makeDemoStore: makeDemoStore
  };
  root.ElmuStore = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
