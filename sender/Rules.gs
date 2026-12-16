/* 엘뮤 연습실 예약: 데이터베이스 규칙 올리기와 시험.
 * 손으로 실행할 때만 돈다. 시간 맞춰 저절로 도는 것은 없다.
 *  rulesPublish : 사이트에 올라간 규칙 파일을 받아, 지문이 맞을 때만 데이터베이스 규칙으로 올린다.
 *  rulesCompare : 지금 데이터베이스 규칙이 그 파일과 같은지 읽어서 견준다. 아무것도 바꾸지 않는다.
 *  rulesTest    : 가짜 학생 하나로 화면을 건너뛴 요청을 보내 보고, 끝나면 시험한 것을 모두 지운다.
 */
var RULES_URL = 'https://oi122663-sys.github.io/elmu-practice-rooms/database.rules.json';
var RULES_SHA = 'a2f767acc7c8de2576e943e1a9161932e208f52c55a3590d573ec8c5a4a6b1a1';
var T_UID = 'RULETEST1', T_OTHER = 'RULETEST2', T_NAME = '규칙 시험', T_DATE = '2027-11-30';

function rulesFile_() {
  var res = UrlFetchApp.fetch(RULES_URL + '?t=' + Date.now(), { muteHttpExceptions: true });
  var text = res.getContentText('UTF-8');
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var sha = bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  var good = res.getResponseCode() === 200 && sha === RULES_SHA;
  console.log('규칙 파일 받기: ' + res.getResponseCode() + ', ' + text.length + '자, 지문 ' + (sha === RULES_SHA ? '맞음' : '다름 ' + sha));
  return good ? text : null;
}
function rreq_(method, path, text, auth) {
  var opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
  if (text !== undefined && text !== null) { opt.contentType = 'application/json'; opt.payload = text; }
  var url = DB + path;
  if (auth) url += (path.indexOf('?') >= 0 ? '&' : '?') + 'auth_variable_override=' + encodeURIComponent(JSON.stringify(auth));
  var res = UrlFetchApp.fetch(url, opt), body = res.getContentText(), json = null;
  try { json = JSON.parse(body); } catch (e) { json = null; }
  return { code: res.getResponseCode(), text: body, json: json };
}
function same_(a, b) {
  try { return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b)); } catch (e) { return false; }
}
function rulesCompare() {
  var text = rulesFile_();
  if (!text) { console.log('멈춤: 규칙 파일이 기대한 것과 다름'); return false; }
  var now = rreq_('get', '/.settings/rules.json');
  var ok = now.code === 200 && same_(now.text, text);
  console.log('지금 규칙 읽기: ' + now.code + ', ' + now.text.length + '자, 파일과 ' + (ok ? '같음' : '다름'));
  return ok;
}
function rulesPublish() {
  var text = rulesFile_();
  if (!text) { console.log('멈춤: 규칙 파일이 기대한 것과 다름. 아무것도 바꾸지 않음'); return false; }
  var put = rreq_('put', '/.settings/rules.json', text);
  console.log('규칙 올리기: ' + put.code + ' ' + put.text.slice(0, 300));
  var now = rreq_('get', '/.settings/rules.json');
  var ok = put.code === 200 && now.code === 200 && same_(now.text, text);
  console.log('올린 뒤 다시 읽기: ' + now.code + ', 파일과 ' + (ok ? '같음' : '다름'));
  return ok;
}

function rulesTest() {
  var me = { uid: T_UID, token: { email: 'ruletest1@elmu-practice-rooms.firebaseapp.com', firebase: { sign_in_provider: 'password' } } };
  var D = T_DATE, pass = 0, fail = 0, lines = [];
  var num = function (v, d) { return typeof v === 'number' ? v : d; };
  var J = function (v) { return JSON.stringify(v); };
  var cells = function (room, s, e, b, plain) {
    var o = {};
    for (var m = s; m < e; m += 30) {
      var rec = { b: b, u: T_UID, s: s, e: e };
      if (!plain) rec.p = true;
      o['slots/' + D + '/' + room + '/' + hhmm_(m)] = rec;
    }
    return o;
  };
  var withDay = function (o, room, s, e, b) { o['day/' + D + '/' + T_UID] = { b: b, r: room, s: s, e: e }; return o; };
  var nulls = function (o) { var n = {}; Object.keys(o).forEach(function (k) { n[k] = null; }); return n; };
  var t = function (name, want, r) {
    var deny = r.code === 401 || r.code === 403, good = want === 'no' ? deny : r.code === 200;
    if (good) pass++; else fail++;
    lines.push((good ? '맞음  ' : '다름! ') + name + ': ' + (deny ? '막힘' : r.code === 200 ? '받아들여짐' : '응답 ' + r.code + ' ' + r.text.slice(0, 120)));
  };

  // 0. 가짜 사람으로 보내는 요청이 정말 규칙을 거치는지 먼저 확인한다. 아니면 아무것도 쓰지 않고 멈춘다.
  var probe = rreq_('get', '/users.json?shallow=true', null, { uid: 'RULETEST0' });
  if (probe.code !== 401 && probe.code !== 403) { console.log('멈춤: 가짜 사람으로 보낸 요청이 규칙을 거치지 않음 (' + probe.code + '). 아무것도 쓰지 않음'); return false; }
  // 1. 시험 자리가 비어 있는지 확인한다.
  var busy = ['/users/' + T_UID, '/slots/' + D, '/names/' + D, '/day/' + D].filter(function (p) { return rreq_('get', p + '.json').text !== 'null'; });
  if (busy.length) { console.log('멈춤: 시험할 자리에 이미 무언가 있음 ' + busy.join(', ') + '. 아무것도 쓰지 않음'); return false; }
  var st = rreq_('get', '/settings.json').json || {};
  var open = num(st.open, 540), close = num(st.close, 1320), lim = st.max === 0 ? 1440 : num(st.max, 120);
  console.log('운영 설정: ' + hm_(open) + '~' + hm_(close) + ', 한 번에 최대 ' + lim + '분, 학생 신청 ' + (st.studentBooking === false ? '꺼짐' : '켜짐'));
  if (st.studentBooking === false || lim < 60 || close - open < 240) { console.log('멈춤: 지금 설정으로는 이 시험을 돌릴 수 없음. 아무것도 쓰지 않음'); return false; }
  var s = open, k0 = hhmm_(s);

  try {
    // 2. 승인된 가짜 학생 하나와, 다른 학생의 신청 한 칸을 관리자 권한으로 만든다.
    rreq_('put', '/users/' + T_UID + '.json', J({ id: 'ruletest1', name: T_NAME, at: Date.now() - 1000, ok: true }));
    rreq_('put', '/slots/' + D + '/p03/' + k0 + '.json', J({ b: 'RTX', u: T_OTHER, s: s, e: s + 30, p: true }));

    // 3. 화면을 건너뛴 요청들.
    t('칸 하나만 몰래 넣기', 'no', rreq_('put', '/slots/' + D + '/p01/' + k0 + '.json', J({ b: 'RT0', u: T_UID, s: s, e: s + 30, p: true }), me));
    if (s + lim + 30 <= close) t('정해진 시간보다 30분 긴 신청', 'no', rreq_('patch', '/.json', J(withDay(cells('p01', s, s + lim + 30, 'RT0'), 'p01', s, s + lim + 30, 'RT0')), me));
    else lines.push('건너뜀 정해진 시간보다 긴 신청: 운영 시간이 짧아 만들 수 없음');
    t('승인된 것처럼 넣기', 'no', rreq_('patch', '/.json', J(withDay(cells('p01', s, s + 60, 'RT0', true), 'p01', s, s + 60, 'RT0')), me));
    if (open >= 60) t('운영 시간 전 신청', 'no', rreq_('patch', '/.json', J(withDay(cells('p01', open - 60, open, 'RT0'), 'p01', open - 60, open, 'RT0')), me));
    var first = cells('p01', s, s + 60, 'RT1');
    first['names/' + D + '/p01/' + k0] = { u: T_UID, name: T_NAME, note: '' };
    withDay(first, 'p01', s, s + 60, 'RT1');
    t('올바른 1시간 신청', 'yes', rreq_('patch', '/.json', J(first), me));
    t('같은 날 두 번째 신청', 'no', rreq_('patch', '/.json', J(withDay(cells('p02', s + 120, s + 180, 'RT2'), 'p02', s + 120, s + 180, 'RT2')), me));
    t('같은 날 두 번째 신청 (칸만 넣기)', 'no', rreq_('patch', '/.json', J(cells('p02', s + 120, s + 180, 'RT2')), me));
    t('받은 신청 뒤에 칸 덧붙이기', 'no', rreq_('put', '/slots/' + D + '/p01/' + hhmm_(s + 60) + '.json', J({ b: 'RT1', u: T_UID, s: s, e: s + 60, p: true }), me));
    t('스스로 승인하기', 'no', rreq_('put', '/slots/' + D + '/p01/' + k0 + '.json', J({ b: 'RT1', u: T_UID, s: s, e: s + 60 }), me));
    t('일부만 취소하기', 'no', rreq_('delete', '/slots/' + D + '/p01/' + k0 + '.json', null, me));
    t('신청 기록만 지우기', 'no', rreq_('delete', '/day/' + D + '/' + T_UID + '.json', null, me));
    t('신청 기록 바꿔치기', 'no', rreq_('put', '/day/' + D + '/' + T_UID + '.json', J({ b: 'RT9', r: 'p02', s: s + 120, e: s + 180 }), me));
    t('다른 학생 신청 지우기', 'no', rreq_('delete', '/slots/' + D + '/p03/' + k0 + '.json', null, me));
    t('다른 학생 신청 고치기', 'no', rreq_('put', '/slots/' + D + '/p03/' + k0 + '.json', J({ b: 'RTX', u: T_UID, s: s, e: s + 30, p: true }), me));
    t('다른 학생 이름으로 신청 기록 만들기', 'no', rreq_('put', '/day/' + D + '/' + T_OTHER + '.json', J({ b: 'RTX', r: 'p03', s: s, e: s + 30 }), me));
    t('관리자 되기', 'no', rreq_('put', '/admins/' + T_UID + '.json', 'true', me));
    var setTry = rreq_('put', '/settings/max.json', '0', me);
    t('운영 설정 바꾸기', 'no', setTry);
    if (setTry.code === 200) rreq_('put', '/settings/max.json', J(st.max === undefined ? null : st.max));
    t('레슨 시간표 바꾸기', 'no', rreq_('put', '/lessons/d/' + D + '/p01/' + k0 + '.json', 'true', me));
    t('승인 뒤 이름 바꾸기', 'no', rreq_('put', '/users/' + T_UID + '/name.json', J('다른 이름'), me));
    t('학생 목록 보기', 'no', rreq_('get', '/users.json?shallow=true', null, me));
    t('전체 취소', 'yes', rreq_('patch', '/.json', J(nulls(first)), me));
    var again = withDay(cells('p02', s + 120, s + 180, 'RT3'), 'p02', s + 120, s + 180, 'RT3');
    t('취소 뒤 다시 신청', 'yes', rreq_('patch', '/.json', J(again), me));
    t('다시 전체 취소', 'yes', rreq_('patch', '/.json', J(nulls(again)), me));
  } finally {
    // 4. 시험으로 만든 것만 골라 지운다.
    var gone = {};
    gone['users/' + T_UID] = null;
    gone['admins/' + T_UID] = null;
    gone['lessons/d/' + D + '/p01/' + k0] = null;
    var mine = function (u) { return u === T_UID || u === T_OTHER; };
    var sl = rreq_('get', '/slots/' + D + '.json').json || {};
    Object.keys(sl).forEach(function (room) { Object.keys(sl[room] || {}).forEach(function (k) { if (mine((sl[room][k] || {}).u)) gone['slots/' + D + '/' + room + '/' + k] = null; }); });
    var nm = rreq_('get', '/names/' + D + '.json').json || {};
    Object.keys(nm).forEach(function (room) { Object.keys(nm[room] || {}).forEach(function (k) { if (mine((nm[room][k] || {}).u)) gone['names/' + D + '/' + room + '/' + k] = null; }); });
    var dy = rreq_('get', '/day/' + D + '.json').json || {};
    Object.keys(dy).forEach(function (u) { if (mine(u)) gone['day/' + D + '/' + u] = null; });
    var clr = rreq_('patch', '/.json', J(gone));
    var left = ['/users/' + T_UID, '/slots/' + D, '/names/' + D, '/day/' + D, '/admins/' + T_UID].filter(function (p) { return rreq_('get', p + '.json').text !== 'null'; });
    console.log('시험한 것 지우기: ' + clr.code + ', ' + Object.keys(gone).length + '곳, 남은 것 ' + (left.length ? left.join(', ') : '없음'));
    lines.forEach(function (l) { console.log(l); });
  }
  console.log('시험 ' + (pass + fail) + '개 중 기대와 같은 것 ' + pass + '개, 다른 것 ' + fail + '개');
  return fail === 0;
}
