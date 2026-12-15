/**
 * 엘뮤 알림 보내기
 * 연습실 예약 앱(엘뮤 뮤직)이 남긴 "알릴 일"을 1분마다 확인해서,
 * 앱을 닫아 둔 휴대폰에도 알림을 보내는 프로그램입니다.
 *
 * - 이 프로그램은 학원 구글 계정 안에서만 돌아가며, 비용이 들지 않습니다.
 * - 하는 일: 예약 데이터베이스(Firebase)를 읽고, 알림(Firebase Cloud Messaging)을 보냅니다.
 * - 비밀번호나 열쇠 파일은 들어 있지 않습니다. 구글 계정의 허용으로만 움직입니다.
 * - 멈추려면: 왼쪽 "트리거"에서 tick 트리거를 지우거나, stop 함수를 한 번 실행하세요.
 */
var PROJECT = 'elmu-practice-rooms';
var DB = 'https://elmu-practice-rooms-default-rtdb.asia-southeast1.firebasedatabase.app';
var FCM = 'https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send';
var MAX_AGE_MS = 20 * 60000;   // 이보다 오래된 알릴 일은 보내지 않고 지운다
var BEAT_EVERY_S = 9 * 60;     // 살아 있다는 표시를 남기는 간격
var PER_SENDER = 6;            // 한 번 확인할 때 한 사람이 보낼 수 있는 알림 수

var ROOM_NAMES = {
  g01: '그랜드 01', g02: '그랜드 02', g03: '그랜드 03', g04: '그랜드 04', g05: '그랜드 05', g06: '그랜드 06',
  p01: '연습 01', p02: '연습 02', p03: '연습 03', p04: '연습 04', p05: '연습 05', p06: '연습 06',
  p07: '연습 07', p08: '연습 08', p09: '연습 09', p10: '연습 10', p11: '연습 11'
};
var RE_UID = /^[A-Za-z0-9]{6,128}$/;
var RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
var RE_ROOM = /^[gp]\d{2}$/;
var RE_ID = /^[A-Za-z0-9_-]{8,40}$/;

/* ───────── 설치: 처음 한 번만 실행 ───────── */
function setup() {
  stop();
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
  var out = check();
  Logger.log('1분마다 확인하는 트리거를 만들었습니다.');
  return out;
}

/* 멈추기: 트리거를 모두 지운다 */
function stop() {
  var list = ScriptApp.getProjectTriggers();
  for (var i = 0; i < list.length; i++) ScriptApp.deleteTrigger(list[i]);
  Logger.log('트리거 ' + list.length + '개를 지웠습니다.');
}

/* 점검: 데이터베이스와 알림 보내기가 되는지 확인한다. 실제 알림은 보내지 않는다. */
function check() {
  var out = { db: false, beat: false, fcm: false };
  var r = db_('get', '/admins.json?shallow=true');
  out.db = r.code === 200;
  Logger.log('데이터베이스 읽기: ' + (out.db ? '됨' : '안 됨 (' + r.code + ') ' + r.text.slice(0, 200)));
  var b = db_('put', '/status/beat.json', { '.sv': 'timestamp' });
  out.beat = b.code === 200;
  Logger.log('데이터베이스 쓰기: ' + (out.beat ? '됨' : '안 됨 (' + b.code + ') ' + b.text.slice(0, 200)));
  var f = UrlFetchApp.fetch(FCM, fcmReq_({ validate_only: true, message: { token: 'x', data: { title: 't' } } }));
  var code = f.getResponseCode(), text = f.getContentText();
  // 가짜 주소로 시험하므로 "주소가 올바르지 않음"(400 또는 404)이 나오면 보낼 권한은 있는 것이다.
  out.fcm = code === 200 || ((code === 400 || code === 404) && !/PERMISSION_DENIED|SERVICE_DISABLED|UNAUTHENTICATED/.test(text));
  Logger.log('알림 보내기 권한: ' + (out.fcm ? '됨' : '안 됨') + ' (' + code + ') ' + text.replace(/\s+/g, ' ').slice(0, 300));
  Logger.log('결과: ' + JSON.stringify(out));
  return out;
}

/* ───────── 1분마다 도는 부분 ───────── */
function tick() {
  var now = new Date();
  // 한밤(오전 1시~6시)에는 5분에 한 번만 확인해서 하루 사용량을 아낀다.
  var hour = Number(Utilities.formatDate(now, 'Asia/Seoul', 'H'));
  if (hour >= 1 && hour < 6 && now.getMinutes() % 5 !== 0) return;

  var cache = CacheService.getScriptCache();
  var r = db_('get', '/events.json?orderBy=%22%24key%22&limitToFirst=30');
  if (r.code !== 200) { console.warn('events ' + r.code + ' ' + r.text.slice(0, 200)); return; }
  if (!cache.get('beat')) {
    if (db_('put', '/status/beat.json', { '.sv': 'timestamp' }).code === 200) cache.put('beat', '1', BEAT_EVERY_S);
  }
  var events = r.json;
  if (!events || typeof events !== 'object') return;
  var ids = Object.keys(events);
  if (!ids.length) return;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try { handle_(events, ids, now.getTime()); } finally { lock.releaseLock(); }
}

function handle_(events, ids, nowMs) {
  var ctx = { admins: null, labels: null, push: {}, names: {}, sent: {} };
  var gone = {}, sends = [];
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i], ev = events[id];
    gone[id] = null;
    if (!RE_ID.test(id) || !ev || typeof ev !== 'object') continue;
    if (typeof ev.at !== 'number' || nowMs - ev.at > MAX_AGE_MS) continue;
    if (!RE_UID.test(String(ev.u))) continue;
    ctx.sent[ev.u] = (ctx.sent[ev.u] || 0) + 1;
    if (ctx.sent[ev.u] > PER_SENDER) continue;
    var note = null;
    try { note = build_(ev, ctx); } catch (e) { console.warn('build ' + id + ' ' + e); }
    if (!note) continue;
    var uids = note.to === 'admin' ? adminUids_(ctx) : [note.to];
    for (var j = 0; j < uids.length; j++) {
      var devs = pushOf_(ctx, uids[j]);
      for (var dev in devs) {
        var rec = devs[dev];
        if (!rec || typeof rec.t !== 'string') continue;
        sends.push({ ev: id, uid: uids[j], dev: dev, body: { message: {
          token: rec.t,
          data: { title: note.title, body: note.body, tag: note.tag, url: rec.a === true ? 'admin.html' : './' },
          webpush: { headers: { Urgency: 'high', TTL: '1800' } }
        } } });
      }
    }
  }
  if (sends.length) {
    var res = UrlFetchApp.fetchAll(sends.map(function (s) { var q = fcmReq_(s.body); q.url = FCM; return q; }));
    var okBy = {}, busyBy = {};
    for (var k = 0; k < res.length; k++) {
      var code = res[k].getResponseCode(), s = sends[k];
      if (code === 200) { okBy[s.ev] = true; continue; }
      var text = res[k].getContentText();
      if (code === 404 || /UNREGISTERED/.test(text)) {
        // 앱을 지웠거나 알림을 끈 기기: 등록을 지운다
        if (RE_UID.test(s.uid) && RE_ID.test(s.dev)) db_('delete', '/push/' + s.uid + '/' + s.dev + '.json');
      } else if (code === 429 || code >= 500) {
        busyBy[s.ev] = true;
      } else {
        console.warn('fcm ' + code + ' ' + text.replace(/\s+/g, ' ').slice(0, 200));
      }
    }
    // 구글 쪽이 잠깐 바빠서 하나도 못 보낸 알림은 남겨 두었다가 다음 분에 다시 보낸다.
    for (var evId in busyBy) if (!okBy[evId]) delete gone[evId];
  }
  if (Object.keys(gone).length) db_('patch', '/events.json', gone);
}

/* 알릴 일 하나를 확인하고, 알림 글을 만든다. 맞지 않으면 null. */
function build_(ev, ctx) {
  var k = String(ev.k), fromAdmin = isAdmin_(ctx, ev.u);
  if (k === 'test') {
    if (ev.to !== ev.u) return null;
    return { to: ev.u, tag: 'elmu-test', title: '닫아 둔 앱 알림 시험', body: '앱을 닫아 두어도 이렇게 알림이 와요.' };
  }
  if (k === 'join') {
    if (ev.to !== 'admin' || fromAdmin) return null;
    var u = userOf_(ctx, ev.u);
    if (!u || u.ok === true) return null;
    return { to: 'admin', tag: 'elmu-j' + ev.u, title: '새 가입 신청',
      body: clean_(u.name) + (u.id ? ' (' + clean_(u.id) + ')' : '') + ' 학생이 가입 승인을 기다려요.' };
  }
  if (k === 'joinok') {
    if (!fromAdmin || !RE_UID.test(String(ev.to))) return null;
    return { to: ev.to, tag: 'elmu-ok', title: '가입이 승인됐어요', body: '이제 연습실을 신청할 수 있어요.' };
  }
  // 아래는 모두 연습실 시간에 대한 알림
  if (!RE_DATE.test(String(ev.d)) || !RE_ROOM.test(String(ev.r))) return null;
  var s = Number(ev.s), e = Number(ev.e);
  if (!(s >= 0 && s < 1440 && e > s && e <= 1440)) return null;
  var key = ev.d + '|' + ev.r + '|' + s;
  var when = roomName_(ctx, ev.r) + ' · ' + dateLabel_(ev.d) + ' ' + hm_(s) + '–' + hm_(e);
  if (k === 'req' || k === 'cancel') {
    if (ev.to !== 'admin' || fromAdmin) return null;
    var slot = db_('get', '/slots/' + ev.d + '/' + ev.r + '/' + hhmm_(s) + '.json').json;
    var mine = !!slot && slot.u === ev.u;
    if (k === 'req' && !(mine && slot.p === true)) return null;   // 실제로 기다리는 신청이 있어야 한다
    if (k === 'cancel' && mine) return null;                       // 실제로 취소되어 있어야 한다
    var who = userOf_(ctx, ev.u), name = who && who.name ? clean_(who.name) + ' · ' : '';
    if (k === 'req') return { to: 'admin', tag: 'elmu-n' + key, title: '새 연습실 신청', body: name + when };
    return { to: 'admin', tag: 'elmu-c' + key, title: ev.p === true ? '신청이 취소됐어요' : '예약이 취소됐어요', body: name + when };
  }
  if (!fromAdmin || !RE_UID.test(String(ev.to))) return null;
  if (k === 'ok') return { to: ev.to, tag: 'elmu-o' + key, title: '신청이 승인됐어요', body: when + ' 예약이 확정됐어요.' };
  if (k === 'no') return { to: ev.to, tag: 'elmu-c' + key, title: '신청이 승인되지 않았어요', body: when + ' 신청이 거절됐어요. 다른 시간으로 다시 신청할 수 있어요.' };
  if (k === 'off') return { to: ev.to, tag: 'elmu-c' + key, title: '예약이 취소됐어요', body: when + ' 예약을 관리자가 취소했어요.' };
  return null;
}

/* ───────── 작은 도구들 ───────── */
function adminUids_(ctx) {
  if (!ctx.admins) {
    var a = db_('get', '/admins.json').json || {};
    ctx.admins = Object.keys(a).filter(function (u) { return a[u] === true && RE_UID.test(u); });
  }
  return ctx.admins;
}
function isAdmin_(ctx, uid) { return adminUids_(ctx).indexOf(uid) >= 0; }
function userOf_(ctx, uid) {
  if (!(uid in ctx.names)) ctx.names[uid] = db_('get', '/users/' + uid + '.json').json || null;
  return ctx.names[uid];
}
function pushOf_(ctx, uid) {
  if (!RE_UID.test(String(uid))) return {};
  if (!(uid in ctx.push)) ctx.push[uid] = db_('get', '/push/' + uid + '.json').json || {};
  return ctx.push[uid];
}
function roomName_(ctx, room) {
  if (!ctx.labels) ctx.labels = db_('get', '/labels.json').json || {};
  var n = ctx.labels[room];
  return typeof n === 'string' && n ? clean_(n) : (ROOM_NAMES[room] || room);
}
function clean_(v) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').slice(0, 40); }
function pad_(n) { return (n < 10 ? '0' : '') + n; }
function hm_(m) { return pad_(Math.floor(m / 60)) + ':' + pad_(m % 60); }
function hhmm_(m) { return pad_(Math.floor(m / 60)) + pad_(m % 60); }
function dateLabel_(d) {
  var t = new Date(d + 'T00:00:00Z');
  return (t.getUTCMonth() + 1) + '월 ' + t.getUTCDate() + '일 (' + '일월화수목금토'.charAt(t.getUTCDay()) + ')';
}
function db_(method, path, body) {
  var opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
  if (body !== undefined) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch(DB + path, opt), text = res.getContentText(), json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  return { code: res.getResponseCode(), text: text, json: json };
}
function fcmReq_(body) {
  return { method: 'post', muteHttpExceptions: true, contentType: 'application/json', payload: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT } };
}
