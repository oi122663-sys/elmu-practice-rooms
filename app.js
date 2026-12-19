/* 엘뮤 뮤직 연습실 예약 · 화면
 * 저장은 store.js가 맡고, 여기는 그리기와 입력만 한다.
 */
(() => {
'use strict';

const Store = window.ElmuStore;
const FIREBASE_VERSION = '13.4.0';
const APP_VER = '23';
const TZ = 'Asia/Seoul';

/* ---------- 고정 자료: 배치도에서 옮긴 방 (단위 cm) ---------- */
const R = (id, name, kind, x, y, w, h) => ({ id, name, kind, x, y, w, h });
const ROOMS = [
  /* 이름은 학원에서 정한 호실 번호. 앞의 id는 저장에 쓰는 이름이라 바꾸지 않는다. */
  R('g06', '501호', 'grand', 1135.4, 727, 282, 323),
  R('p08', '502호', 'upright', 906.6, 660.5, 208.8, 259.5),
  R('p07', '503호', 'upright', 674.8, 660.5, 211.8, 259.5),
  R('p06', '504호', 'upright', 433, 660.5, 221.8, 259.5),
  R('p01', '505호', 'upright', 10, 950, 266.5, 180),
  R('p02', '506호', 'upright', 10, 753.5, 266.5, 180),
  R('p03', '507호', 'upright', 10, 557, 266.5, 180),
  R('p04', '508호', 'upright', 10, 360.5, 266.5, 180),
  R('p05', '509호', 'upright', 10, 10, 180, 334),
  R('g01', '510호', 'grand', 206.5, 10, 280, 230),
  R('g02', '511호', 'grand', 503, 10, 280, 230),
  R('g03', '512호', 'grand', 799.5, 10, 300, 230),
  R('g04', '513호', 'grand', 1116, 10, 301.5, 230),
  R('g05', '514호', 'grand', 1135.4, 383, 282, 324),
  R('p11', '515호', 'upright', 906.6, 383, 208.8, 257.5),
  R('p10', '516호', 'upright', 674.8, 383, 211.8, 257.5),
  R('p09', '517호', 'upright', 433, 383, 221.8, 257.5)
];
const ROOM_BY_ID = Object.fromEntries(ROOMS.map(r => [r.id, r]));
const KIND = { grand: '그랜드 피아노', upright: '업라이트 피아노' };
/* 기본값. 관리자가 "운영 설정"에서 바꾸면 그 값이 쓰인다. */
/* assign: 학생은 날짜만 신청하고 방과 시간은 관리자가 정한다. false 면 학생이 방과 시간을 골라 신청한다. */
const DEF = { open: 540, close: 1320, slot: 30, max: 120, studentBooking: true, showNames: false, assign: true };

/* ---------- 작은 도구 ---------- */
const $ = s => document.querySelector(s);
const SVG = 'http://www.w3.org/2000/svg';
function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    if (k === 'class') n.className = attrs[k];
    else if (k === 'text') n.textContent = attrs[k];
    else if (attrs[k] === true) n.setAttribute(k, '');
    else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
  }
  for (const c of kids) if (c != null) n.append(c);
  return n;
}
function s(tag, attrs, text) {
  const n = document.createElementNS(SVG, tag);
  if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
}
const pad = n => String(n).padStart(2, '0');
const hm = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const kstFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function kstNow() {
  const p = {};
  for (const x of kstFmt.formatToParts(new Date())) p[x.type] = x.value;
  return { date: p.year + '-' + p.month + '-' + p.day, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
function addDays(d, n) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
const dayFmt = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', month: 'long', day: 'numeric', weekday: 'short' });
const dateLabel = d => dayFmt.format(new Date(d + 'T00:00:00Z'));
function lenLabel(m) {
  const hh = Math.floor(m / 60), mm = m % 60;
  return (hh ? hh + '시간' : '') + (hh && mm ? ' ' : '') + (mm ? mm + '분' : '');
}
const overlaps = Store.overlaps;
function validCfg(v) {
  const c = { ...DEF };
  if (!v || typeof v !== 'object') return c;
  if (Number.isInteger(v.open) && v.open >= 0 && v.open < 1440 && v.open % 60 === 0) c.open = v.open;
  if (Number.isInteger(v.close) && v.close > c.open && v.close <= 1440 && v.close % 60 === 0) c.close = v.close;
  if (c.close <= c.open) { c.open = DEF.open; c.close = DEF.close; }
  if (v.slot === 30 || v.slot === 60) c.slot = v.slot;
  if (Number.isInteger(v.max) && v.max >= 0 && v.max <= 1440) c.max = v.max;
  if (typeof v.studentBooking === 'boolean') c.studentBooking = v.studentBooking;
  if (typeof v.showNames === 'boolean') c.showNames = v.showNames;
  if (typeof v.assign === 'boolean') c.assign = v.assign;
  return c;
}
/* ---------- 상태 ---------- */
const S = {
  date: kstNow().date,
  cfg: { ...DEF },
  items: {}, names: {}, dayLoaded: false,
  store: null,
  st: { kind: 'none', ready: false, live: false, uid: null, isAdmin: false, email: null,
    account: false, student: false, loginId: null, profile: null, joining: false },
  fail: false, waiting: false,
  sheetRoom: null, pending: false,
  backTo: null, wantStart: undefined, members: null, membersFail: false,
  upcoming: null, upFail: false, upNames: {},
  asks: null, asksFail: false, assign: null,
  lessons: {}, lessonDb: { w: {}, d: {} }, lesEd: { scope: 'w', key: '1' }
};
/* 관리자용 주소(admin.html)에서는 관리자 기능만, 학생용 주소에서는 학생 예약만 연다.
 * 미리 보기는 한 화면에서 둘 다 보여 준다. */
const ADMIN_PAGE = window.ELMU_PAGE === 'admin';
const isDemo = () => S.st.kind === 'demo';
const isAdmin = () => !!S.st.isAdmin && (ADMIN_PAGE || isDemo());
const profile = () => (ADMIN_PAGE && !isDemo()) ? null : (S.st.profile || null);
/* 관리자가 가입을 승인한 학생 */
const approved = () => { const p = profile(); return !!p && p.ok === true; };
/* 예약은 관리자이거나, 가입이 승인된 학생만 넣는다 */
const canBook = () => !!S.store && !!S.st.uid && S.st.ready && (isAdmin() || (S.cfg.studentBooking && !S.cfg.assign && approved()));
/* 방과 시간을 관리자가 정하는 방식에서는, 가입이 승인된 학생이 날짜만 신청한다 */
const canAsk = () => !!S.store && !!S.st.uid && S.st.ready && !isAdmin() && S.cfg.studentBooking && S.cfg.assign && approved();
/* 로그인만 하면 예약할 수 있는 방문자 */
const needsLogin = () => S.st.kind === 'firebase' && S.st.ready && !S.st.account && (ADMIN_PAGE || S.cfg.studentBooking);
/* 계정은 있는데 이름을 아직 적지 못한 학생 */
const needsProfile = () => !ADMIN_PAGE && S.st.kind === 'firebase' && S.st.ready && S.st.account && S.st.student && !S.st.isAdmin && !profile() && !S.st.joining;
/* 가입은 했고 관리자 승인을 기다리는 학생 */
const waitingOk = () => S.st.kind === 'firebase' && S.st.ready && !isAdmin() && !!profile() && !approved();
/* 이 주소와 맞지 않는 계정으로 들어와 있는 경우: 학생용 주소의 관리자, 관리자용 주소의 학생 */
const wrongPage = () => S.st.kind === 'firebase' && S.st.ready && !!S.st.account && (ADMIN_PAGE ? (!S.st.isAdmin && !!S.st.student) : !!S.st.isAdmin);
/* 첫 화면: 로그인하지 않았으면 배치도 대신 로그인 화면을 먼저 보여 준다 (학생용은 회원가입도 함께).
 * 'load' 는 로그인했는지 아직 모르는 잠깐 동안, 'login' 은 로그인하지 않은 동안이다. 미리 보기에는 없다. */
const REAL_SITE = !!(window.ELMU_FIREBASE_CONFIG && window.ELMU_FIREBASE_CONFIG.apiKey && window.ELMU_FIREBASE_CONFIG.databaseURL);
function gateMode() {
  if (!REAL_SITE || S.fail) return '';
  if (!S.store || S.st.kind !== 'firebase') return 'load';
  if (S.st.joining || S.vetting) return 'login';
  if (S.st.account) return '';
  return S.st.ready ? 'login' : 'load';
}
function rootFlag(name, on) {
  const el = document.documentElement;
  if (!el) return;
  const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
  if (on) set.add(name); else set.delete(name);
  el.className = [...set].join(' ');
}
/* 관리자 아이디 만들기: 관리자용 주소에서 관리자로 로그인했을 때만 */
const canAid = () => ADMIN_PAGE && !isDemo() && isAdmin() && !!S.store && !!S.store.createAdminId;
const seesNames = () => isAdmin() || (S.cfg.showNames && approved());
const isMine = b => !!S.st.uid && b.u === S.st.uid;
const canCancel = b => !b.L && !!S.store && !!S.st.uid && (isAdmin() || isMine(b));
/* ---------- 레슨 시간 ----------
 * 사이트의 lessons.json 에 적어 둔 레슨 시간. 그 시간은 예약 칸에 "레슨"으로 미리 막혀 나온다.
 * 모양: { "days": { "2026-12-16": { "509": [["18:00", "18:30"]] } } }  (호실 번호, 시작, 끝)
 * 학생 이름 같은 것은 넣지 않는다: 누구나 볼 수 있는 파일이다. */
const ROOM_BY_NO = Object.fromEntries(ROOMS.map(r => [String(parseInt(r.name, 10)), r]));
const toMin = v => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? '' : v).trim()); if (!m) return NaN; const t = Number(m[1]) * 60 + Number(m[2]); return Number(m[1]) <= 24 && Number(m[2]) < 60 && t <= 1440 ? t : NaN; };
function readLessons(raw) {
  const out = {}, days = raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object' ? raw.days : {};
  for (const date of Object.keys(days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !days[date] || typeof days[date] !== 'object') continue;
    for (const no of Object.keys(days[date])) {
      const r = ROOM_BY_NO[String(parseInt(no, 10))], list = days[date][no];
      if (!r || !Array.isArray(list)) continue;
      for (const pair of list) {
        if (!Array.isArray(pair)) continue;
        const s = toMin(pair[0]), e = toMin(pair[1]);
        if (!(s < e)) continue;
        ((out[date] = out[date] || {})[r.id] = out[date][r.id] || []).push([s, e]);
      }
    }
  }
  return out;
}
let lessonsAt = 0;
function loadLessons() {
  if (typeof fetch !== 'function') return Promise.resolve(false);
  lessonsAt = Date.now();
  return fetch('lessons.json', { cache: 'no-store' }).then(res => res && res.ok ? res.json() : null).then(raw => {
    if (!raw) return false;
    S.lessons = readLessons(raw);
    paint();
    return true;
  }).catch(() => false);
}
/* 관리자가 관리자용 주소의 "레슨 시간표"에서 넣은 것은 데이터베이스에 있다: 매주 반복(w)과 하루만(d). */
const dowOf = date => { const p = String(date).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); };
const cellRanges = list => (list || []).map(t => [t, t + 30]);
const fileRanges = (date, id) => ((S.lessons || {})[date] || {})[id] || [];
const weekRanges = (date, id) => cellRanges(((S.lessonDb.w || {})[dowOf(date)] || {})[id]);
const dayRanges = (date, id) => cellRanges(((S.lessonDb.d || {})[date] || {})[id]);
function joinRanges(ranges) {
  const out = [];
  for (const r of ranges.slice().sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push([r[0], r[1]]);
  }
  return out;
}
const lessonItems = id => joinRanges(fileRanges(S.date, id).concat(weekRanges(S.date, id), dayRanges(S.date, id)))
  .map(r => ({ L: true, id: 'L' + r[0], s: r[0], e: r[1] }));
/* 그 방의 그날 예약에 레슨 시간을 합친 목록. 레슨에는 L 표시가 붙는다. */
const roomItems = id => {
  const own = S.items[id] || [], les = lessonItems(id);
  return les.length ? own.concat(les).sort((a, b) => a.s - b.s) : own;
};
/* b.p 가 참이면 학생이 신청하고 관리자 승인을 기다리는 예약이다 */
function labelFor(roomId, b, names) {
  if (b.L) return { text: '레슨', note: '' };
  const d = (((names || S.names)[roomId] || {})[Store.hhmm(b.s)]) || null;
  if (seesNames() && d && d.name) return { text: (b.p ? '대기 · ' : '') + String(d.name), note: d.note ? String(d.note) : '' };
  if (isMine(b)) return { text: b.p ? '내 신청 · 승인 대기' : '내 예약', note: '' };
  return { text: b.p ? '승인 대기' : '예약됨', note: '' };
}
/* 취소 단추에 쓰는 말: 관리자가 대기 중인 신청을 지우면 거절이다 */
function cancelWords(b) {
  if (b.p && isAdmin()) return { idle: '거절', ask: '정말 거절할까요?', done: '신청을 거절했어요. 그 시간은 다시 비었어요.' };
  if (b.p) return { idle: '신청 취소', ask: '정말 취소할까요?', done: '신청을 취소했어요.' };
  return { idle: '예약 취소', ask: '정말 취소할까요?', done: '예약을 취소했어요.' };
}
/* 오늘부터의 목록: 관리자에게는 승인을 기다리는 신청, 학생에게는 자기 신청과 예약 */
function upcomingList() {
  const out = [], now = kstNow(), tree = S.upcoming || {}, admin = isAdmin();
  for (const date of Object.keys(tree).sort()) {
    if (date < now.date) continue;
    for (const r of ROOMS) for (const b of (tree[date][r.id] || [])) {
      if (date === now.date && b.e <= now.min) continue;
      if (admin ? !b.p : !isMine(b)) continue;
      out.push({ date, room: r, b });
    }
  }
  out.sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : x.b.s - y.b.s);
  return out;
}
/* 학생은 하루에 한 번만 신청한다: 보고 있는 날짜에 자기 신청이나 예약이 있으면 돌려준다 */
function myOnDay() {
  if (isAdmin() || !S.st.uid) return null;
  for (const r of ROOMS) for (const b of roomItems(r.id)) if (isMine(b)) return { room: r, b };
  return null;
}
const onceText = m => '하루에 한 번만 신청할 수 있어요. 이 날은 이미 ' + m.room.name + ' ' + hm(m.b.s) + ' – ' + hm(m.b.e)
  + (m.b.p ? ' 신청' : ' 예약') + '이 있어요. 바꾸려면 먼저 취소해 주세요.';
const hasList = () => !!S.store && !!S.st.uid && S.st.ready && (isAdmin() || approved());
/* 날짜만 신청한 것: 관리자에게는 모두, 학생에게는 자기 것만 온다. 지난 날짜는 뺀다. */
const askItems = () => { const t = kstNow().date; return (S.asks || []).filter(a => a.d >= t); };
const askKeys = list => { const t = kstNow().date, o = {}; for (const a of list || []) if (a.d >= t) o[a.u + '|' + a.d] = 1; return o; };
const myAsk = d => !isAdmin() && (S.asks || []).some(a => a.u === S.st.uid && a.d === d);
const askName = a => { const m = (S.members || []).find(x => x.uid === a.u); return m ? m.name + (m.id ? ' (' + m.id + ')' : '') : '이름 없음'; };
/* 그 학생이 그 날짜에 확정된 예약을 받았는지 */
function bookedOn(u, d) {
  const t = (S.upcoming || {})[d] || {};
  for (const r of ROOMS) for (const b of (t[r.id] || [])) if (b.u === u && !b.p) return { room: r, b };
  return null;
}

/* ---------- 배치도 그리기 ---------- */
const mapNodes = {};
/* 배치도 꾸밈: 바닥 무늬, 피아노 그림, 상태 알약 */
function mapDefs(svg, key) {
  const defs = s('defs');
  const dots = s('pattern', { id: 'dots-' + key, width: 26, height: 26, patternUnits: 'userSpaceOnUse' });
  dots.append(s('circle', { class: 'pd', cx: 13, cy: 13, r: 2.2 }));
  const hatch = s('pattern', { id: 'hatch-' + key, width: 16, height: 16, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
  hatch.append(s('rect', { class: 'ph', x: 0, y: 0, width: 5, height: 16 }));
  const sheen = s('linearGradient', { id: 'sheen-' + key, x1: 0, y1: 0, x2: 0, y2: 1 });
  sheen.append(s('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0.7 }), s('stop', { offset: 0.65, 'stop-color': '#fff', 'stop-opacity': 0 }));
  defs.append(dots, hatch, sheen);
  svg.append(defs);
}
function auxRect(key, x, y, w, hh, hatch) {
  const out = [];
  if (hatch) out.push(s('rect', { class: 'aux-fill', x, y, width: w, height: hh, rx: 12, fill: 'url(#hatch-' + key + ')' }));
  out.push(s('rect', { class: 'aux', x, y, width: w, height: hh, rx: 12 }));
  return out;
}
function keyboard(g, x, y, w, hh, n) {
  // 건반: 흰 건반 줄과 검은 건반 (위에서 본 모습)
  g.append(s('rect', { class: 'fl', x, y, width: w, height: hh, rx: 2.5 }));
  const kw = w / n;
  let d = '';
  for (let i = 1; i < n; i++) d += 'M' + (x + kw * i).toFixed(1) + ' ' + y + 'v' + hh;
  g.append(s('path', { class: 'ln thin', d }));
  for (let i = 1; i < n; i++) {
    if (i % 7 === 3 || i % 7 === 0) continue;
    g.append(s('rect', { class: 'bk', x: (x + kw * i - 1.7).toFixed(1), y, width: 3.4, height: hh * 0.58 }));
  }
}
function pianoIcon(kind, x, y, size) {
  const g = s('g', { class: 'ico', transform: 'translate(' + x + ' ' + y + ') scale(' + (size / 100) + ')', 'aria-hidden': 'true' });
  if (kind === 'grand') {
    g.append(
      s('path', { class: 'fl', d: 'M9 64V30C9 16 19 7 32 7c14 0 20 12 24 24 3 11 11 16 22 18 9 2 14 7 14 13v2Z' }),
      s('path', { class: 'ln thin', d: 'M17 56V31c0-9 6-16 15-16 9 0 13 9 16 19 4 12 12 18 24 21' }));
    keyboard(g, 9, 67, 83, 13, 14);
    g.append(s('rect', { class: 'fl', x: 38, y: 86, width: 25, height: 9, rx: 3 }));
  } else {
    g.append(
      s('rect', { class: 'fl', x: 8, y: 36, width: 84, height: 27, rx: 4 }),
      s('path', { class: 'ln thin', d: 'M14 43h72' }));
    keyboard(g, 12, 66, 76, 13, 14);
    g.append(s('rect', { class: 'fl', x: 38, y: 85, width: 24, height: 9, rx: 3 }));
  }
  return g;
}
function pillWidth(text) {
  let w = 0;
  for (const ch of text) w += ch === ' ' ? 7 : ch.charCodeAt(0) < 128 ? 13 : 21.5;
  return Math.round(w) + 50;
}
function setPill(node, text) {
  node.pill.setAttribute('width', pillWidth(text));
  node.st.textContent = text;
}

function buildMaps() {
  const m5 = $('#map-5');
  mapDefs(m5, 5);
  m5.append(
    s('path', { class: 'shell', d: 'M0 0H1427.5V1070H286.5V1140H0Z' }),
    s('path', { class: 'floor-dots', d: 'M0 0H1427.5V1070H286.5V1140H0Z', fill: 'url(#dots-5)' }),
    ...auxRect(5, 1230, 249, 187, 110, true),
    s('text', { class: 'aux-t', x: 1323, y: 312 }, '창고'),
    ...auxRect(5, 1250, 1076, 167, 224, true),
    s('text', { class: 'aux-t', x: 1333, y: 1196 }, '창고')
  );
  for (const r of ROOMS) {
    const g = s('g', { class: 'room pick free', tabindex: 0, role: 'button', 'data-room': r.id });
    const narrow = r.w < 200, lx = r.x + (narrow ? 14 : 22);
    const size = r.h < 200 ? 76 : r.h < 240 ? 92 : Math.max(96, Math.min(132, Math.round(Math.min(r.w, r.h) * 0.48)));
    const lbl = s('g', { class: narrow ? 'lbl sm' : 'lbl' });
    const pill = s('rect', { class: 'pill', x: lx - 2, y: r.y + 66, width: 120, height: 36, rx: 18 });
    const dot = s('circle', { class: 'dot', cx: lx + 18, cy: r.y + 84, r: 6 });
    const st = s('text', { class: 'st', x: lx + 32, y: r.y + 92 }, '');
    const dt = s('text', { class: 'dt', x: lx + 2, y: r.y + 132 }, '');
    lbl.append(s('text', { class: 'nm', x: lx, y: r.y + 52 }, r.name), pill, dot, st, dt);
    g.append(
      s('rect', { class: 'base', x: r.x, y: r.y, width: r.w, height: r.h, rx: 18 }),
      s('rect', { class: 'edge', x: r.x + 6, y: r.y + 6, width: r.w - 12, height: r.h - 12, rx: 13, fill: 'url(#sheen-5)' }),
      pianoIcon(r.kind, r.x + r.w - size - 12, r.y + r.h - size - 8, size),
      lbl);
    g.addEventListener('click', () => openRoom(r.id));
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRoom(r.id); } });
    mapNodes[r.id] = { g, st, dt, pill };
    m5.append(g);
  }
}

/* ---------- 시간표 뼈대 ---------- */
const trackNodes = {};
let cellW = 40, fitW = 0, tight = false;
/* 시간표가 들어갈 자리의 너비. 화면에 안 보일 때(로그인 화면)는 0 이다. */
function ttRoom() {
  const box = $('#tt').parentNode;
  return box && box.clientWidth > 0 ? box.clientWidth : 0;
}
function buildTable() {
  const tt = $('#tt'), c = S.cfg;
  tt.textContent = '';
  const n = Math.ceil((c.close - c.open) / c.slot);
  const base = c.slot === 60 ? 64 : 40, perHour = 60 / c.slot;
  /* 하루가 옆으로 넘기지 않고 한눈에 들어오게, 자리가 좁으면 칸을 줄인다 */
  fitW = ttRoom();
  const lw = fitW && fitW < 620 ? 58 : 104;
  cellW = fitW ? Math.max(Math.min(base, Math.floor((fitW - lw) / n * 100) / 100), 16 / perHour) : base;
  tight = cellW * perHour < 44;
  tt.className = tight ? 'tt tight' : 'tt';
  tt.style.setProperty('--cw', cellW + 'px');
  tt.style.setProperty('--lw', lw + 'px');
  tt.style.setProperty('--n', n);
  const ht = h('div', { class: 'tt-track' });
  for (let t = c.open; t < c.close; t += 60) {
    const cell = h('div', { class: 'tt-hour', text: tight ? String(t / 60) : hm(t) });
    cell.style.width = (cellW * Math.min(perHour, (c.close - t) / c.slot)) + 'px';
    ht.append(cell);
  }
  tt.append(h('div', { class: 'tt-row head' }, h('div', { class: 'tt-label' }, h('small', { text: '방 / 시간' })), ht));
  for (const r of ROOMS) {
    const track = h('div', { class: 'tt-track', 'data-room': r.id });
    trackNodes[r.id] = track;
    tt.append(h('div', { class: 'tt-row' },
      h('div', { class: 'tt-label' }, h('b', { text: r.name }), h('small', { text: r.kind === 'grand' ? '그랜드' : '업라이트' })),
      track));
  }
  tt.onclick = e => {
    const bar = e.target.closest('.tt-bar');
    if (bar) { openRoom(bar.dataset.room); return; }
    const cell = e.target.closest('button.tt-cell');
    if (cell) openRoom(cell.dataset.room, Number(cell.dataset.start));
  };
}

/* ---------- 화면 다시 칠하기 (읽기만 함) ---------- */
function liveState() {
  if (S.fail) return 'fail';
  if (S.st.kind === 'demo') return 'demo';
  if (!S.store || !S.dayLoaded) return S.waiting ? 'waiting' : 'loading';
  return S.st.live ? 'live' : 'off';
}
function paint() {
  const now = kstNow(), c = S.cfg;
  // 첫 화면 (로그인)
  const gate = gateMode(), wasGate = !!S.gate;
  S.gate = gate === 'login';
  rootFlag('boot', false); rootFlag('gate', gate === 'login'); rootFlag('gate-load', gate === 'load');
  $('#splash').hidden = gate !== 'load';
  if (S.gate && (!wasGate || $('#shade').hidden)) openGate();
  else if (!gate && wasGate && !$('#sheet-login').hidden && S.acctMode !== 'profile') closeSheets();
  /* 로그아웃한 뒤의 첫 화면은 다시 로그인 탭에서 시작한다 */
  if (!S.gate && wasGate && S.acctMode === 'join') S.acctMode = 'login';
  const isToday = S.date === now.date, isPast = S.date < now.date;
  const book = canBook(), admin = isAdmin(), demo = S.st.kind === 'demo';

  $('#d-label').textContent = dateLabel(S.date) + (isToday ? ' · 오늘' : '');
  $('#d-today').disabled = isToday;

  // 연결 상태와 역할
  const ls = liveState();
  $('#live').className = 'chip live-' + ls;
  $('#live-text').textContent = {
    loading: '예약 정보를 불러오는 중', live: '실시간 연결됨', demo: '미리 보기',
    waiting: '아직 불러오지 못했어요', off: '다시 연결하는 중', fail: '연결하지 못했어요'
  }[ls];
  const role = $('#role'), me = profile();
  role.hidden = !S.store || demo || !S.st.ready || !(admin || me);
  role.textContent = admin ? '관리자' : me ? me.name + ' 님' + (waitingOk() ? ' · 가입 승인 대기' : '') : '';
  $('#demo-role').hidden = !demo;
  $('#demo-student').setAttribute('aria-pressed', String(!admin));
  $('#demo-admin').setAttribute('aria-pressed', String(admin));
  $('#btn-settings').hidden = !admin;
  $('#btn-lessons').hidden = !admin;
  const memBtn = $('#btn-members'), joinN = admin && S.members ? S.members.filter(m => !m.ok).length : 0;
  memBtn.hidden = !admin;
  memBtn.textContent = joinN ? '학생 목록 · 가입 대기 ' + joinN + '명' : '학생 목록';
  memBtn.className = 'btn' + (joinN ? ' primary' : '');
  const reqBtn = $('#btn-requests');
  reqBtn.hidden = !hasList();
  if (admin) {
    const waitN = upcomingList().length + askItems().length;
    reqBtn.textContent = '승인 대기 ' + waitN + '건';
    reqBtn.className = 'btn' + (waitN ? ' primary' : '');
  } else { reqBtn.textContent = '내 신청·예약'; reqBtn.className = 'btn'; }
  const signedIn = S.st.kind === 'firebase' && !!S.st.account;
  $('#btn-login').hidden = !(S.st.kind === 'firebase' && S.st.ready && !signedIn);
  $('#btn-login').textContent = ADMIN_PAGE ? '관리자 로그인' : '로그인 · 회원가입';
  $('#btn-logout').hidden = !signedIn;

  // 알림 한 줄
  let note = '', code = '', link = null, aid = false;
  if (ls === 'fail') note = '데이터베이스에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 페이지를 새로 고쳐 주세요.';
  else if (demo) note = '미리 보기예요. 여기서 넣은 예약은 저장되지 않고 화면을 닫으면 사라져요. "예시 학생" 예약은 보기용으로 넣어 둔 것이에요.';
  else if (ls === 'waiting') note = '예약 정보를 아직 불러오지 못했어요. 연결되면 바로 보여 드려요.';
  else if (ls === 'off') note = '연결이 잠시 끊겼어요. 지금 보이는 예약은 최신이 아닐 수 있고, 다시 연결되면 바로 바뀌어요.';
  else if (needsProfile()) note = '가입이 아직 끝나지 않았어요. 이름을 등록하면 예약할 수 있어요.';
  else if (waitingOk()) note = '가입 신청을 보냈어요. 관리자가 가입을 승인하면 예약을 신청할 수 있어요.';
  else if (wrongPage() && !ADMIN_PAGE) { note = '관리자 계정으로 로그인되어 있어요. 승인과 설정은 관리자용 주소에서 해요.'; link = { href: 'admin.html', text: '관리자 화면 열기' }; }
  else if (wrongPage()) { note = '학생 계정으로 로그인되어 있어요. 예약 신청은 학생용 주소에서 해 주세요.'; link = { href: './', text: '학생 화면 열기' }; }
  else if (canAid() && !S.st.student && LS.get('elmu-aid') !== '1') { note = '이메일 대신 아이디로 로그인하려면 관리자 아이디를 만들어 주세요. 비밀번호는 직접 정해요.'; aid = true; }
  else if (signedIn && S.st.ready && !S.st.isAdmin && !S.st.student) {
    if (ADMIN_PAGE) { note = '이 계정은 아직 관리자로 등록되지 않았어요. Firebase 콘솔의 Realtime Database에서 admins 아래에 이 값을 이름으로, true를 값으로 추가해 주세요.'; code = S.st.uid || ''; }
    else note = '학생 계정이 아니에요. 로그아웃한 뒤 학생 아이디로 로그인해 주세요.';
  }
  $('#notice-act').hidden = !needsProfile();
  $('#notice-aid').hidden = !aid;
  const nl = $('#notice-link');
  nl.hidden = !link;
  nl.textContent = link ? link.text : '';
  if (link) nl.setAttribute('href', link.href);
  $('#notice').hidden = !note;
  $('#notice-text').textContent = note;
  $('#notice-code').hidden = !code;
  $('#notice-code').textContent = code;
  $('#notice-copy').hidden = !code;

  // 범례와 안내
  $('#lg-free').textContent = isToday ? '지금 비어 있음' : '예약 없음';
  $('#lg-busy-wrap').hidden = !isToday;
  $('#lg-some-wrap').hidden = isToday;
  if (!$('#map-5').hasAttribute('hidden')) {
    $('#map-hint').textContent = (isToday ? '배치도는 지금 비어 있는 방을 보여 줘요. ' : '') + '예약된 시간은 아래 방별 시간표에서 한눈에 볼 수 있어요. ' + (book
      ? (admin ? '방을 누르면 그 방의 예약을 보고 새 예약을 넣을 수 있어요.' : '방을 누르면 그 방의 예약을 보고 예약을 신청할 수 있어요.')
      : needsLogin() ? (ADMIN_PAGE ? '방을 누르면 그 방의 예약 시간을 볼 수 있어요. 예약을 넣거나 승인하려면 관리자로 로그인해 주세요.'
        : '방을 누르면 그 방의 예약 시간을 볼 수 있어요. 예약하려면 먼저 로그인해 주세요.')
      : waitingOk() ? '방을 누르면 그 방의 예약 시간을 볼 수 있어요. 가입이 승인되면 예약을 신청할 수 있어요.'
      : '방을 누르면 그 방의 예약 시간을 볼 수 있어요.');
  }
  const offer = book || needsLogin() || needsProfile() || waitingOk();
  $('#tt-hint').textContent = book
    ? (admin ? '빈 칸을 누르면 그 시간으로 예약을 넣어요. 예약된 칸을 누르면 그 방의 예약을 볼 수 있어요.'
      : '빈 칸을 누르면 그 시간으로 예약을 신청해요. 하루에 한 번' + (S.cfg.max > 0 ? ', 최대 ' + lenLabel(S.cfg.max) + '까지' : '') + ' 신청할 수 있고 관리자가 승인하면 확정돼요.')
    : canAsk() ? '색이 칠해진 칸은 예약된 시간이에요. 방과 시간은 관리자가 정하니, 위에서 날짜만 신청해 주세요.'
    : waitingOk() ? (S.cfg.assign ? '색이 칠해진 칸은 예약된 시간이에요. 관리자가 가입을 승인하면 날짜를 골라 신청할 수 있어요.' : '색이 칠해진 칸은 예약된 시간이에요. 관리자가 가입을 승인하면 빈 칸을 눌러 신청할 수 있어요.')
    : offer && ADMIN_PAGE ? '색이 칠해진 칸은 예약된 시간이에요. 관리자로 로그인하면 예약을 넣고 승인할 수 있어요.'
    : offer ? '색이 칠해진 칸은 예약된 시간이에요. 빈 칸을 눌러 예약하려면 로그인이 필요해요. 학생은 하루에 한 번 신청할 수 있어요.'
    : '색이 칠해진 칸은 예약된 시간이에요.';

  // 방 상태
  const free = { grand: 0, upright: 0 }, total = { grand: 0, upright: 0 };
  let count = 0;
  for (const r of ROOMS) {
    const list = roomItems(r.id), node = mapNodes[r.id];
    let cls = 'free', st = '', dt = '';
    total[r.kind]++;
    const booked = list.filter(b => !b.L).length;
    count += booked;
    /* 배치도는 지금 상태만 보여 준다. 뒤에 잡힌 시간은 아래 방별 시간표에서 본다. */
    if (isToday) {
      const cur = list.find(b => b.s <= now.min && now.min < b.e);
      if (cur && cur.L) { cls = 'busy'; st = '레슨 중'; dt = hm(cur.e) + '까지'; }
      else if (cur && cur.p) { cls = 'busy'; st = '승인 대기'; dt = hm(cur.e) + '까지'; }
      else if (cur) { cls = 'busy'; st = '사용 중'; dt = hm(cur.e) + '까지'; }
      else { st = '비어 있음'; free[r.kind]++; }
    } else if (booked) { cls = 'some'; st = '예약 ' + booked + '건'; }
    else if (list.length) { cls = 'some'; st = '레슨 있음'; }
    else { st = '예약 없음'; }
    node.g.setAttribute('class', 'room pick ' + cls);
    node.g.setAttribute('aria-label', r.name + ', ' + st + (dt ? ', ' + dt : ''));
    setPill(node, st);
    node.dt.textContent = dt;
  }

  // 요약
  const sum = $('#summary');
  sum.textContent = '';
  const stat = (label, a, b) => {
    const v = h('b', null, String(a));
    if (b != null) v.append(h('i', { text: ' / ' + b }));
    return h('div', { class: 'stat' }, h('span', { text: label }), v);
  };
  if (isToday) sum.append(stat('지금 빈 그랜드', free.grand, total.grand), stat('지금 빈 업라이트', free.upright, total.upright), stat('오늘 예약', count + '건'));
  else sum.append(stat(isPast ? '지난 예약' : '이 날 예약', count + '건'));

  // 시간표 (자리의 너비가 바뀌었으면 칸 크기부터 다시 맞춘다)
  const room = ttRoom();
  if (room && Math.abs(room - fitW) > 1) buildTable();
  const n = Math.ceil((c.close - c.open) / c.slot);
  for (const r of ROOMS) {
    const track = trackNodes[r.id], list = roomItems(r.id);
    track.textContent = '';
    for (let i = 0; i < n; i++) {
      const t = c.open + i * c.slot;
      const past = isPast || (isToday && t + c.slot <= now.min);
      const cls = 'tt-cell' + (t % 60 !== 0 ? ' half' : '') + (past ? ' past' : '');
      if (offer && !past && !overlaps(list, t, t + c.slot)) {
        track.append(h('button', { class: cls, type: 'button', tabindex: -1, 'data-room': r.id, 'data-start': t, 'aria-label': r.name + ' ' + hm(t) + ' 예약 넣기' }));
      } else track.append(h('div', { class: cls }));
    }
    for (const b of list) {
      const a = Math.max(b.s, c.open), z = Math.min(b.e, c.close);
      if (z <= a) continue;
      const lb = labelFor(r.id, b);
      const done = isPast || (isToday && b.e <= now.min);
      const bw = Math.max((z - a) / c.slot * cellW - (tight ? 2 : 3), tight ? 5 : 8);
      const bar = h('button', { class: 'tt-bar' + (bw < (tight ? 46 : 36) ? ' slim' : '') + (b.L ? ' lesson' : '') + (done ? ' done' : (isMine(b) ? ' mine' : '') + (b.p ? ' pend' : '')), type: 'button', tabindex: -1, 'data-room': r.id, title: hm(b.s) + '–' + hm(b.e) + ' ' + lb.text, 'aria-label': r.name + ' ' + hm(b.s) + '–' + hm(b.e) + ' ' + lb.text, text: lb.text });
      bar.style.left = ((a - c.open) / c.slot * cellW + (tight ? 1 : 2)) + 'px';
      bar.style.width = bw + 'px';
      track.append(bar);
    }
    if (isToday && now.min >= c.open && now.min <= c.close) {
      const line = h('div', { class: 'tt-now' });
      line.style.left = ((now.min - c.open) / c.slot * cellW) + 'px';
      track.append(line);
    }
  }

  paintAsk();
  if (S.sheetRoom) paintRoomSheet(false);
  if (!$('#sheet-members').hidden) paintMembers();
  if (!$('#sheet-requests').hidden) { if (hasList()) paintRequests(); else closeSheets(); }
  if (!$('#sheet-app').hidden) paintApp();
  if (!$('#sheet-lessons').hidden) { if (admin) paintLessons(); else closeSheets(); }
  if (!$('#sheet-aid').hidden && !canAid()) closeSheets();
  paintAppBar();
  notifyPoke();
}

/* ---------- 옆 패널 ---------- */
const SHEETS = ['sheet-room', 'sheet-set', 'sheet-login', 'sheet-members', 'sheet-requests', 'sheet-app', 'sheet-lessons', 'sheet-aid'];
function showSheet(id) {
  $('#shade').hidden = false;
  for (const k of SHEETS) $('#' + k).hidden = k !== id;
  if (id !== 'sheet-login') clearPasswords();
}
function clearPasswords() { for (const k of ['#l-pw', '#j-pw', '#j-pw2', '#aid-pw', '#aid-pw2']) $(k).value = ''; }
function closeSheets() {
  S.sheetRoom = null;
  if (gateMode() === 'login') {
    /* 첫 화면의 로그인 칸은 닫히지 않는다. 다른 패널을 닫으면 로그인 칸으로 돌아온다. */
    if ($('#sheet-login').hidden) openGate();
    return;
  }
  $('#shade').hidden = true;
  for (const k of SHEETS) $('#' + k).hidden = true;
  clearPasswords();
}
function setMsg(sel, text, kind) {
  const m = $(sel);
  m.textContent = text;
  m.className = 'msg' + (kind ? ' ' + kind : '');
}
function openRoom(id, start) {
  if (!ROOM_BY_ID[id]) return;
  S.sheetRoom = id;
  showSheet('sheet-room');
  setMsg('#f-msg', '');
  setMsg('#sr-msg', '');
  S.backTo = null;
  S.wantStart = start;
  paintRoomSheet(true, start);
  ($('#book-form').hidden ? ($('#sr-login').hidden ? $('#sheet-room [data-close]') : $('#sr-login'))
    : (isAdmin() && !$('#f-name').value ? $('#f-name') : $('#f-submit'))).focus();
}
function paintRoomSheet(fresh, preferStart) {
  const r = ROOM_BY_ID[S.sheetRoom], now = kstNow(), c = S.cfg;
  const list = roomItems(r.id), book = canBook();
  const isToday = S.date === now.date, isPast = S.date < now.date;
  $('#sr-title').textContent = r.name;
  $('#sr-sub').textContent = dateLabel(S.date) + ' · ' + KIND[r.kind];

  const ul = $('#sr-list');
  const armed = ul.querySelector('[data-armed]');
  const armedId = armed ? armed.dataset.id : null;
  ul.textContent = '';
  if (!list.length) ul.append(h('li', { class: 'empty', text: '아직 예약이 없어요.' }));
  for (const b of list) {
    const lb = labelFor(r.id, b);
    const who = h('div', { class: 'who' }, h('b', { class: 'num', text: hm(b.s) + ' – ' + hm(b.e) }), h('span', { text: lb.text }));
    if (lb.note) who.append(h('small', { text: lb.note }));
    if (b.L) who.append(h('small', { text: '레슨 시간이라 예약할 수 없어요.' }));
    if (isMine(b) && !isAdmin()) who.append(h('small', { text: b.p ? '관리자 승인을 기다리는 중이에요.' : '승인된 예약이에요.' }));
    const li = h('li', { class: (b.L ? 'lesson' : '') + (isMine(b) ? 'mine' : '') + (b.p ? ' pend' : '') }, who);
    const over = isPast || (isToday && b.e <= now.min);
    const acts = h('div', { class: 'acts' });
    if (isAdmin() && b.p && !over) {
      const yes = h('button', { class: 'btn primary', type: 'button', 'data-approve': b.id, text: '승인' });
      yes.addEventListener('click', () => onApprove(yes, S.date, r.id, b, '#sr-msg'));
      acts.append(yes);
    }
    if (canCancel(b) && (isAdmin() || !over)) {
      const w = cancelWords(b);
      const btn = h('button', { class: 'btn danger', type: 'button', 'data-id': b.id, text: w.idle });
      if (armedId === b.id) { btn.dataset.armed = '1'; btn.textContent = w.ask; }
      btn.addEventListener('click', () => onCancel(btn, S.date, r.id, b, '#sr-msg'));
      acts.append(btn);
    }
    if (acts.childNodes.length) li.append(acts);
    ul.append(li);
  }

  const form = $('#book-form'), ro = $('#sr-readonly'), gate = $('#sr-login');
  const wasHidden = form.hidden;
  const once = book && !isPast ? myOnDay() : null;
  form.hidden = !book || isPast || !!once;
  $('#sr-gate').hidden = !form.hidden;
  const login = !isPast && needsLogin(), nameFirst = !isPast && needsProfile();
  gate.hidden = !(login || nameFirst);
  gate.textContent = nameFirst ? '이름 등록' : ADMIN_PAGE ? '관리자 로그인' : '로그인 · 회원가입';
  ro.textContent = isPast ? '지난 날짜는 볼 수만 있어요.'
    : once ? onceText(once)
    : login ? (ADMIN_PAGE ? '관리자로 로그인하면 예약을 넣고 승인할 수 있어요.' : '예약하려면 로그인이 필요해요. 처음이면 회원가입부터 해 주세요.')
    : nameFirst ? '이름을 등록하면 예약할 수 있어요.'
    : waitingOk() ? '가입 신청을 보냈어요. 관리자가 가입을 승인하면 예약을 신청할 수 있어요.'
    : wrongPage() ? (ADMIN_PAGE ? '학생 계정으로는 여기서 예약할 수 없어요. 학생용 주소에서 신청해 주세요.' : '관리자 계정이에요. 예약을 넣거나 승인하려면 관리자용 주소에서 해 주세요.')
    : canAsk() ? '방과 시간은 관리자가 정해요. 날짜 아래의 「이 날짜로 신청하기」로 날짜만 신청해 주세요.'
    : (!S.cfg.studentBooking && !isAdmin()) ? '예약은 학원에 요청해 주세요. 이 화면에서는 예약된 시간만 볼 수 있어요.'
    : (S.st.kind === 'firebase' && !S.st.ready) ? '확인하는 중이에요.'
    : '지금은 예약을 넣을 수 없고, 예약된 시간만 볼 수 있어요.';
  if (form.hidden) return;
  /* 로그인하고 돌아왔으면 눌렀던 시간으로 맞춘다 */
  if (wasHidden && !fresh) { fresh = true; preferStart = S.wantStart; }

  const me = profile();
  $('#f-title').textContent = isAdmin() ? '새 예약 넣기' : '예약 신청하기';
  $('#f-submit').textContent = isAdmin() ? '예약하기' : '신청하기';
  $('#f-hint').hidden = isAdmin();
  $('#f-name-field').hidden = !isAdmin();
  $('#f-who').hidden = isAdmin() || !me;
  $('#f-who').textContent = me ? '예약자: ' + me.name : '';
  $('#f-name').placeholder = '예약하는 학생 이름';
  /* 날짜 신청을 배정하는 중이면, 그 학생 이름으로 넣는다 */
  const asg = isAdmin() && S.assign && S.assign.d === S.date ? S.assign : null;
  if (asg) { $('#f-title').textContent = asg.name + ' 학생 배정하기'; $('#f-submit').textContent = '배정하고 승인'; $('#f-name').value = asg.name; }
  $('#f-name').readOnly = !!asg;
  const selS = $('#f-start'), selL = $('#f-len');
  if (fresh || document.activeElement !== selS) {
    const keep = fresh ? preferStart : Number(selS.value);
    selS.textContent = '';
    let chosen = null, firstOk = null;
    for (let t = c.open; t + c.slot <= c.close; t += c.slot) {
      const past = isToday && t + c.slot <= now.min;
      const hit = list.find(x => x.s < t + c.slot && t < x.e), taken = !!hit;
      const o = h('option', { value: t, text: hm(t) + (taken ? (hit.L ? ' (레슨)' : hit.p ? ' (승인 대기)' : ' (예약됨)') : past ? ' (지남)' : '') });
      o.disabled = past || taken;
      if (!o.disabled) { if (firstOk == null) firstOk = t; if (t === keep) chosen = t; }
      selS.append(o);
    }
    if (chosen == null) chosen = firstOk;
    if (chosen != null) selS.value = String(chosen);
  }
  if (fresh || document.activeElement !== selL) fillLen(fresh ? null : Number(selL.value));
  const anyFree = [...selS.options].some(o => !o.disabled);
  $('#f-submit').disabled = S.pending || !anyFree || !selL.options.length;
  if (!anyFree && !S.pending) setMsg('#f-msg', '이 날은 남은 빈 시간이 없어요.');
}
function fillLen(keep) {
  const c = S.cfg, list = roomItems(S.sheetRoom), selS = $('#f-start'), selL = $('#f-len');
  selL.textContent = '';
  const opt = selS.options[selS.selectedIndex];
  if (!opt || opt.disabled) return;
  const start = Number(selS.value);
  const lens = [];
  for (let len = c.slot; start + len <= c.close && (c.max === 0 || len <= c.max); len += c.slot) {
    if (overlaps(list, start, start + len)) break;
    lens.push(len);
    selL.append(h('option', { value: len, text: lenLabel(len) + ' (' + hm(start + len) + '까지)' }));
  }
  if (!lens.length) return;
  selL.value = String(lens.includes(keep) ? keep : (lens.includes(60) ? 60 : lens[lens.length - 1]));
}

/* ---------- 예약 넣기와 취소 ---------- */
function errText(e) {
  const code = e && e.code;
  if (code === 'taken') return '방금 이 시간에 다른 예약이 먼저 들어왔어요. 시간을 다시 골라 주세요.';
  if (code === 'denied') return '이 예약은 지금 계정으로 바꿀 수 없어요.';
  if (code === 'daily') return '하루에 한 번만 신청할 수 있어요. 이 날은 이미 신청이나 예약이 있어요.';
  if (code === 'asked') return '이 날짜는 이미 신청했어요.';
  if (code === 'gone') return '그 사이 신청이 취소됐거나 바뀌었어요. 목록을 다시 확인해 주세요.';
  if (code === 'offline') return '연결이 끊겨 있어요. 다시 연결되면 눌러 주세요.';
  if (code === 'slow') return '연결이 느려서 저장됐는지 확인하지 못했어요. 잠시 뒤 시간표에 나타나는지 봐 주세요.';
  if (code === 'noauth') return '아직 준비 중이에요. 잠시 뒤 다시 눌러 주세요.';
  return '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.';
}
async function onSubmit(ev) {
  ev.preventDefault();
  if (S.pending || !canBook() || !S.sheetRoom) return;
  const roomId = S.sheetRoom, date = S.date, c = S.cfg, now = kstNow();
  const start = Number($('#f-start').value), len = Number($('#f-len').value);
  const admin = isAdmin(), me = profile();
  const name = (admin ? $('#f-name').value.trim() : me ? me.name : '').slice(0, 30), note = $('#f-note').value.trim().slice(0, 60);
  if (!name) { setMsg('#f-msg', '학생 이름을 적어 주세요.', 'err'); $('#f-name').focus(); return; }
  if (!Number.isFinite(start) || !Number.isFinite(len) || len <= 0) { setMsg('#f-msg', '시작 시간과 이용 시간을 골라 주세요.', 'err'); return; }
  const end = start + len;
  if (start < c.open || end > c.close || (c.max > 0 && len > c.max)) { setMsg('#f-msg', '운영 시간 안에서 골라 주세요.', 'err'); return; }
  if (date < now.date || (date === now.date && end <= now.min)) { setMsg('#f-msg', '이미 지난 시간이에요.', 'err'); return; }
  if (overlaps(lessonItems(roomId), start, end)) { setMsg('#f-msg', '이 시간에는 레슨이 있어요. 시간을 다시 골라 주세요.', 'err'); return; }
  if (overlaps(roomItems(roomId), start, end)) { setMsg('#f-msg', '이 시간에는 이미 예약이 있어요. 시간을 다시 골라 주세요.', 'err'); return; }
  const once = myOnDay();
  if (once) { setMsg('#f-msg', onceText(once), 'err'); return; }
  S.pending = true;
  $('#f-submit').disabled = true;
  setMsg('#sr-msg', '');
  setMsg('#f-msg', '저장하는 중이에요.');
  let done = '', failed = null;
  const asg = admin && S.assign && S.assign.d === date ? S.assign : null;
  try {
    if (asg) { muteAsk(asg.u, asg.d); await S.store.assign(asg.u, date, roomId, start, end, name); S.assign = null; }
    else await S.store.book(date, roomId, start, end, name, note);
    $('#f-name').value = '';
    $('#f-note').value = '';
    done = asg ? asg.name + ' 학생에게 ' + ROOM_BY_ID[roomId].name + ' ' + hm(start) + ' – ' + hm(end) + '를 배정했어요.'
      : hm(start) + ' – ' + hm(end) + (admin ? ' 예약했어요.' : ' 신청했어요. 관리자가 승인하면 확정돼요.');
  } catch (e) { failed = e; }
  S.pending = false;
  paint();
  if (S.sheetRoom === roomId) paintRoomSheet(true);
  /* 학생은 신청하고 나면 그 날 신청 칸이 닫히므로, 알림은 목록 아래에 적는다 */
  const at = $('#book-form').hidden ? '#sr-msg' : '#f-msg';
  if (failed) setMsg(at, errText(failed), 'err'); else setMsg(at, done, 'ok');
}
/* msgSel: 결과를 적을 자리. 방 패널이면 #sr-msg, 목록 패널이면 #rq-msg */
async function onCancel(btn, date, roomId, booking, msgSel) {
  if (S.pending || !canCancel(booking)) return;
  const w = cancelWords(booking);
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1';
    btn.textContent = w.ask;
    setTimeout(() => { if (btn.isConnected && btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = w.idle; } }, 4000);
    return;
  }
  S.pending = true;
  btn.disabled = true;
  let failed = null;
  muteKey(date, roomId, booking); /* 내가 한 취소는 나에게 알리지 않는다 */
  try { await S.store.cancel(date, roomId, booking); } catch (e) { failed = e; }
  S.pending = false;
  paint();
  if (S.sheetRoom === roomId) paintRoomSheet(true);
  if (failed) setMsg(msgSel, errText(failed), 'err'); else setMsg(msgSel, w.done, 'ok');
}
async function onApprove(btn, date, roomId, booking, msgSel) {
  if (S.pending || !isAdmin() || !S.store) return;
  S.pending = true;
  btn.disabled = true;
  let failed = null;
  try { await S.store.approve(date, roomId, booking); } catch (e) { failed = e; }
  S.pending = false;
  paint();
  if (S.sheetRoom === roomId) paintRoomSheet(true);
  if (failed) setMsg(msgSel, errText(failed), 'err');
  else setMsg(msgSel, hm(booking.s) + ' – ' + hm(booking.e) + ' 신청을 승인했어요.', 'ok');
}

/* ---------- 날짜만 신청 (방과 시간은 관리자가 정하는 방식) ---------- */
const muteAsk = (u, d) => { N.mute[N.key + '/ask|' + u + '|' + d] = Date.now(); };
function paintAsk() {
  const now = kstNow(), bar = $('#askbar'), ab = $('#assignbar');
  /* 관리자: 어느 신청을 배정하는 중인지 알려 주는 띠 */
  const as = isAdmin() ? S.assign : null;
  ab.hidden = !as;
  if (as) $('#assign-text').textContent = as.name + ' 학생의 ' + dateLabel(as.d) + ' 신청을 배정하는 중이에요. 시간표의 빈 칸이나 배치도의 방을 눌러 방과 시간을 정해 주세요.';
  /* 학생: 보고 있는 날짜로 신청 */
  const show = canAsk();
  bar.hidden = !show;
  if (!show) return;
  const over = S.date < now.date || (S.date === now.date && now.min >= S.cfg.close);
  const mine = myOnDay(), asked = myAsk(S.date), ready = !!S.asks && S.dayLoaded;
  $('#ask-text').textContent = over ? (S.date < now.date ? '지난 날짜는 신청할 수 없어요.' : '오늘은 운영 시간이 끝났어요. 다른 날짜를 골라 주세요.')
    : mine ? '이 날은 ' + mine.room.name + ' ' + hm(mine.b.s) + ' – ' + hm(mine.b.e) + (mine.b.p ? ' 신청이 있어요.' : '로 배정됐어요.')
    : asked ? dateLabel(S.date) + '로 신청했어요. 관리자가 방과 시간을 정하면 알려 드려요.'
    : dateLabel(S.date) + '에 연습실을 쓰려면 날짜만 신청해 주세요. 방과 시간은 관리자가 정해 알려 드려요.';
  $('#ask-do').hidden = over || !!mine || asked;
  $('#ask-do').disabled = S.pending || !ready;
  $('#ask-undo').hidden = over || !!mine || !asked;
}
async function onAsk() {
  if (S.pending || !canAsk()) return;
  const date = S.date, now = kstNow();
  if (date < now.date || (date === now.date && now.min >= S.cfg.close) || myOnDay() || myAsk(date)) return;
  S.pending = true;
  paintAsk();
  setMsg('#ask-msg', '신청하는 중이에요.');
  let failed = null;
  try { await S.store.ask(date); } catch (e) { failed = e; }
  S.pending = false;
  paint();
  setMsg('#ask-msg', failed ? errText(failed) : '신청을 보냈어요.', failed ? 'err' : 'ok');
}
async function onUnask(btn, date, msgSel) {
  if (S.pending || !S.store || isAdmin()) return;
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1';
    btn.textContent = '정말 취소할까요?';
    setTimeout(() => { if (btn.isConnected && btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = '신청 취소'; } }, 4000);
    return;
  }
  S.pending = true;
  btn.disabled = true;
  let failed = null;
  muteAsk(S.st.uid, date); /* 내가 거둔 신청은 나에게 알리지 않는다 */
  try { await S.store.unask(date); } catch (e) { failed = e; }
  S.pending = false;
  delete btn.dataset.armed; btn.textContent = '신청 취소'; btn.disabled = false;
  paint();
  setMsg(msgSel, failed ? errText(failed) : '신청을 취소했어요.', failed ? 'err' : 'ok');
}
async function onDeny(btn, a) {
  if (S.pending || !S.store || !isAdmin()) return;
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1';
    btn.textContent = '정말 거절할까요?';
    setTimeout(() => { if (btn.isConnected && btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = '거절'; } }, 4000);
    return;
  }
  S.pending = true;
  btn.disabled = true;
  let failed = null;
  muteAsk(a.u, a.d);
  try { await S.store.deny(a.u, a.d); } catch (e) { failed = e; }
  S.pending = false;
  if (S.assign && S.assign.u === a.u && S.assign.d === a.d) S.assign = null;
  paint();
  setMsg('#rq-msg', failed ? errText(failed) : '신청을 거절했어요.', failed ? 'err' : 'ok');
}
/* 관리자가 「배정하기」를 누르면 그 날짜로 가서, 시간표에서 방과 시간을 고르게 한다 */
function startAssign(a) {
  if (!isAdmin() || S.pending) return;
  const m = (S.members || []).find(x => x.uid === a.u);
  setDate(a.d);
  if (!$('#shade').hidden) closeSheets();
  S.assign = { u: a.u, d: a.d, name: m ? m.name : '학생' };
  paint();
  $('#assign-stop').focus();
}
function stopAssign() {
  S.assign = null;
  $('#f-name').value = '';
  paint();
}

/* ---------- 승인 대기 목록 (관리자) · 내 신청과 예약 (학생) ---------- */
function openRequests() {
  if (!hasList()) return;
  S.sheetRoom = null;
  showSheet('sheet-requests');
  setMsg('#rq-msg', '');
  paintRequests();
  $('#sheet-requests [data-close]').focus();
}
function paintRequests() {
  const admin = isAdmin(), ul = $('#rq-list'), loaded = !!S.upcoming;
  const list = loaded ? upcomingList() : [];
  const armed = ul.querySelector('[data-armed]');
  const armedKey = armed ? armed.dataset.key : null;
  ul.textContent = '';
  $('#rq-title').textContent = admin ? '승인 대기' : '내 신청·예약';
  const asks = loaded ? askItems() : [];
  $('#rq-sub').textContent = !loaded ? '불러오는 중이에요.' : S.upFail ? '목록을 불러오지 못했어요.'
    : admin ? '승인을 기다리는 신청 ' + (list.length + asks.length) + '건' : '오늘부터의 내 신청과 예약 ' + (list.length + asks.length) + '건';
  $('#rq-hint').textContent = S.cfg.assign
    ? (admin ? '「배정하기」를 누른 뒤 시간표에서 방과 시간을 정하면 예약이 확정돼요. 거절하면 신청이 지워져요.'
      : '관리자가 방과 시간을 정하면 예약으로 바뀌어요. 거절된 신청은 목록에서 사라져요.')
    : admin ? '승인하면 예약이 확정돼요. 거절하면 신청이 지워지고 그 시간이 다시 비어요.'
    : '관리자가 승인하면 "승인됨"으로 바뀌어요. 거절된 신청은 목록에서 사라지고 그 시간이 다시 비어요.';
  if (!loaded) return;
  for (const a of asks) {
    const key = 'ask|' + a.u + '|' + a.d;
    const who = h('div', { class: 'who' }, h('b', { text: dateLabel(a.d) }), h('span', { text: admin ? askName(a) : '방과 시간 배정 대기' }));
    if (admin) who.append(h('small', { text: '방과 시간을 정해 주세요.' }));
    const acts = h('div', { class: 'acts' });
    if (admin) {
      const yes = h('button', { class: 'btn primary', type: 'button', 'data-assign': key, text: '배정하기' });
      yes.addEventListener('click', () => startAssign(a));
      acts.append(yes);
    }
    const no = h('button', { class: 'btn danger', type: 'button', 'data-key': key, text: admin ? '거절' : '신청 취소' });
    if (armedKey === key) { no.dataset.armed = '1'; no.textContent = admin ? '정말 거절할까요?' : '정말 취소할까요?'; }
    no.addEventListener('click', () => admin ? onDeny(no, a) : onUnask(no, a.d, '#rq-msg'));
    acts.append(no);
    ul.append(h('li', { class: 'pend' }, who, acts));
  }
  if (!list.length && !asks.length) ul.append(h('li', { class: 'empty', text: S.upFail ? '잠시 뒤 다시 열어 주세요.' : admin ? '승인을 기다리는 신청이 없어요.' : '오늘부터 잡힌 신청이나 예약이 없어요.' }));
  for (const it of list) {
    const b = it.b, key = it.date + '|' + it.room.id + '|' + b.id;
    const who = h('div', { class: 'who' }, h('b', { text: dateLabel(it.date) + ' · ' + it.room.name }), h('span', { class: 'num', text: hm(b.s) + ' – ' + hm(b.e) }));
    if (admin) {
      const d = (((S.upNames[it.date] || {})[it.room.id] || {})[Store.hhmm(b.s)]) || null;
      who.append(h('span', { text: d && d.name ? String(d.name) : '이름 없음' }));
      if (d && d.note) who.append(h('small', { text: String(d.note) }));
    } else who.append(h('small', { text: b.p ? '승인 대기' : '승인됨' }));
    const acts = h('div', { class: 'acts' });
    if (admin) {
      const yes = h('button', { class: 'btn primary', type: 'button', text: '승인' });
      yes.addEventListener('click', () => onApprove(yes, it.date, it.room.id, b, '#rq-msg'));
      acts.append(yes);
    }
    const w = cancelWords(b);
    const no = h('button', { class: 'btn danger', type: 'button', 'data-key': key, text: w.idle });
    if (armedKey === key) { no.dataset.armed = '1'; no.textContent = w.ask; }
    no.addEventListener('click', () => onCancel(no, it.date, it.room.id, b, '#rq-msg'));
    acts.append(no);
    ul.append(h('li', { class: b.p ? 'pend' : 'mine' }, who, acts));
  }
}

/* ---------- 운영 설정 ---------- */
function openSettings() {
  const c = S.cfg, so = $('#s-open'), sc = $('#s-close');
  so.textContent = ''; sc.textContent = '';
  for (let t = 300; t <= 780; t += 60) so.append(h('option', { value: t, text: hm(t) }));
  for (let t = 900; t <= 1440; t += 60) sc.append(h('option', { value: t, text: t === 1440 ? '24:00' : hm(t) }));
  const pick = (sel, v, text) => { if (![...sel.options].some(o => Number(o.value) === v)) sel.append(h('option', { value: v, text })); sel.value = String(v); };
  pick(so, c.open, hm(c.open)); pick(sc, c.close, hm(c.close));
  $('#s-slot').value = String(c.slot);
  pick($('#s-max'), c.max, lenLabel(c.max));
  $('#s-student').checked = c.studentBooking;
  $('#s-assign').checked = c.assign;
  $('#s-names').checked = c.showNames;
  setMsg('#s-msg', '');
  $('#s-aid').hidden = !canAid();
  S.sheetRoom = null;
  showSheet('sheet-set');
  so.focus();
}
async function onSaveSettings(ev) {
  ev.preventDefault();
  if (S.pending || !S.store || !isAdmin()) return;
  const next = {
    open: Number($('#s-open').value), close: Number($('#s-close').value),
    slot: Number($('#s-slot').value), max: Number($('#s-max').value),
    studentBooking: $('#s-student').checked, showNames: $('#s-names').checked, assign: $('#s-assign').checked
  };
  if (!(next.close > next.open)) { setMsg('#s-msg', '닫는 시간이 여는 시간보다 늦어야 해요.', 'err'); return; }
  S.pending = true;
  $('#s-submit').disabled = true;
  try {
    await S.store.saveSettings(next);
    setMsg('#s-msg', '설정을 저장했어요.', 'ok');
  } catch (e) {
    setMsg('#s-msg', e && e.code === 'denied' ? '관리자 계정만 설정을 바꿀 수 있어요.' : errText(e), 'err');
  }
  S.pending = false;
  $('#s-submit').disabled = false;
  paint();
}

/* ---------- 레슨 시간표 (관리자) ----------
 * 방과 시간으로 된 표에서 레슨이 있는 칸을 누르면 그 시간이 예약 화면에 "레슨"으로 막힌다.
 * "매주 반복"은 고른 요일마다, "하루만"은 고른 날짜에만 들어간다. 누르는 대로 바로 저장한다. */
const DOWS = [['1', '월'], ['2', '화'], ['3', '수'], ['4', '목'], ['5', '금'], ['6', '토'], ['0', '일']];
const DOW_NAME = Object.fromEntries(DOWS);
function openLessons() {
  if (!isAdmin()) return;
  setMsg('#ls-msg', '');
  S.sheetRoom = null;
  showSheet('sheet-lessons');
  paintLessons();
  paintPhoto();
  $('#sheet-lessons [data-close]').focus();
}
function lessonScope(scope, key) {
  S.lesEd = { scope, key: String(key) };
  setMsg('#ls-msg', '');
  paintLessons();
}
function paintLessons() {
  const ed = S.lesEd, c = S.cfg, week = ed.scope === 'w';
  $('#ls-week').setAttribute('aria-pressed', String(week));
  $('#ls-day').setAttribute('aria-pressed', String(!week));
  const dows = $('#ls-dows');
  dows.hidden = !week;
  dows.textContent = '';
  for (const [k, name] of DOWS) dows.append(h('button', { type: 'button', 'data-dow': k, 'aria-pressed': String(week && ed.key === k), text: name }));
  $('#ls-date-field').hidden = week;
  if (!week && $('#ls-date').value !== ed.key) $('#ls-date').value = ed.key;
  const own = (week ? S.lessonDb.w : S.lessonDb.d) || {};
  const mine = own[ed.key] || {};
  $('#ls-hint').textContent = week
    ? '매주 ' + DOW_NAME[ed.key] + '요일의 레슨이에요. 레슨이 있는 칸을 누르면 색이 칠해지고, 다시 누르면 지워져요.'
    : dateLabel(ed.key) + ' 하루만의 레슨이에요. 빗금 칸은 매주 반복 시간표나 보내 주신 일정표로 이미 들어간 레슨이에요.';

  const grid = $('#ls-grid'), n = Math.ceil((c.close - c.open) / c.slot), cw = c.slot === 60 ? 64 : 40;
  grid.textContent = '';
  grid.style.setProperty('--cw', cw + 'px');
  grid.style.setProperty('--n', n);
  const ht = h('div', { class: 'tt-track' });
  for (let t = c.open; t < c.close; t += 60) {
    const cell = h('div', { class: 'tt-hour', text: hm(t) });
    cell.style.width = (cw * Math.min(60 / c.slot, (c.close - t) / c.slot)) + 'px';
    ht.append(cell);
  }
  grid.append(h('div', { class: 'tt-row head' }, h('div', { class: 'tt-label' }, h('small', { text: '방 / 시간' })), ht));
  const ul = $('#ls-list');
  ul.textContent = '';
  for (const r of ROOMS) {
    const set = new Set(mine[r.id] || []);
    const fixed = week ? [] : joinRanges(fileRanges(ed.key, r.id).concat(weekRanges(ed.key, r.id)));
    const track = h('div', { class: 'tt-track', 'data-room': r.id });
    for (let i = 0; i < n; i++) {
      const t = c.open + i * c.slot;
      let on = false;
      for (let x = t; x < t + c.slot; x += 30) if (set.has(x)) on = true;
      const fix = !on && fixed.some(f => f[0] < t + c.slot && t < f[1]);
      const cls = 'tt-cell ls-cell' + (t % 60 !== 0 ? ' half' : '') + (on ? ' on' : '') + (fix ? ' fixed' : '');
      if (fix) track.append(h('div', { class: cls, title: r.name + ' ' + hm(t) + ' 이미 들어간 레슨' }));
      else track.append(h('button', { class: cls, type: 'button', 'data-room': r.id, 'data-start': t, 'aria-pressed': String(on), 'aria-label': r.name + ' ' + hm(t) + (on ? ' 레슨 지우기' : ' 레슨 넣기') }));
    }
    grid.append(h('div', { class: 'tt-row' },
      h('div', { class: 'tt-label' }, h('b', { text: r.name }), h('small', { text: r.kind === 'grand' ? '그랜드' : '업라이트' })), track));
    for (const g of joinRanges(cellRanges(mine[r.id]))) {
      const btn = h('button', { class: 'btn danger', type: 'button', text: '지우기' });
      btn.addEventListener('click', () => saveLessons(r.id, g[0], g[1], false));
      ul.append(h('li', { class: 'lesson' }, h('div', { class: 'who' }, h('b', { class: 'num', text: hm(g[0]) + ' – ' + hm(g[1]) }), h('span', { text: r.name + ' 레슨' })), h('div', { class: 'acts' }, btn)));
    }
  }
  if (!ul.childNodes.length) ul.append(h('li', { class: 'empty', text: week ? '이 요일에는 넣은 레슨이 아직 없어요.' : '이 날짜에만 넣은 레슨은 아직 없어요.' }));
}
async function saveLessons(roomId, start, end, on) {
  if (!S.store || !S.store.setLessons || !isAdmin()) return;
  const ed = S.lesEd, starts = [];
  for (let t = start; t < end; t += 30) starts.push(t);
  try {
    await S.store.setLessons(ed.scope, ed.key, roomId, starts, on);
    setMsg('#ls-msg', on ? '레슨 시간을 넣었어요.' : '레슨 시간을 지웠어요.', 'ok');
  } catch (e) {
    setMsg('#ls-msg', e && e.code === 'denied' ? '관리자 계정만 레슨 시간표를 바꿀 수 있어요.' : errText(e), 'err');
  }
  paint();
}

/* ---------- 일정표 사진으로 레슨 넣기 (관리자) ----------
 * 일정표 사진을 고르면 lesson-photo.js 가 이 기기 안에서 사진을 읽어 5층 방의 레슨 시간을 찾아 준다.
 * 읽은 것을 먼저 보여 주고, 관리자가 "고른 레슨 넣기"를 눌러야 저장한다. 저장하는 것은 방과 날짜(요일), 시간뿐이다. */
const PH = { busy: false, raw: [], items: [], mode: 'd', dated: false, skipped: 0, unsure: 0, needDate: false, pickDate: '' };
const photoDebug = () => { try { return /[?&]photodebug=1/.test(location.search); } catch (e) { return false; } };
const PHOTO_WHY = {
  noboxes: '사진에서 색 테두리가 있는 레슨 칸을 찾지 못했어요.',
  notimes: '사진 왼쪽의 시간 눈금을 읽지 못했어요.',
  nodays: '사진 위쪽의 날짜나 요일을 읽지 못했어요.',
  norooms: '사진 위쪽의 방 번호를 읽지 못했어요.',
  manydates: '날짜를 읽지 못한 사진이 여러 장이에요. 그런 사진은 한 장씩 골라 주세요.',
  badimage: '사진 파일을 열지 못했어요.',
  notess: '글자 읽는 기능을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'
};
function photoLib() {
  if (window.ELMU_PHOTO) return Promise.resolve(window.ELMU_PHOTO);
  return new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = 'lesson-photo.js?v=' + APP_VER;
    el.onload = () => (window.ELMU_PHOTO ? res(window.ELMU_PHOTO) : rej(new Error('nolib')));
    el.onerror = () => rej(new Error('nolib'));
    document.head.appendChild(el);
  });
}
/* 고른 넣는 방법(날짜대로, 매주)에 맞춰 보여 줄 목록을 만든다. 같은 방, 같은 시간은 하나로 묶는다. */
function photoBuild() {
  const today = kstNow().date, seen = {}, out = [], c = S.cfg;
  for (const l of PH.raw) {
    const r = ROOM_BY_NO[l.room];
    const start = Math.max(l.start, c.open), end = Math.min(l.end, c.close);
    /* 하루 일정표에서 날짜를 못 읽었으면 관리자가 고른 날짜를 쓴다 */
    const date = l.date || (l.needDate && PH.pickDate) || null;
    const dow = l.dow != null ? l.dow : (date ? dowOf(date) : null);
    if (!r || !(start < end) || (PH.mode === 'd' && !date) || (PH.mode === 'w' && dow == null)) continue;
    const key = (PH.mode === 'w' ? dow : date) + '|' + r.id + '|' + start + '|' + end;
    if (seen[key]) continue;
    seen[key] = true;
    const past = PH.mode === 'd' && date < today;
    out.push({ roomId: r.id, room: r.name, start, end, dow, date, sure: !!l.sure, past, on: !!l.sure && !past });
  }
  PH.items = out;
}
function paintPhoto() {
  const has = PH.items.length > 0 || (PH.raw.length > 0 && (PH.mode === 'w' || PH.needDate));
  $('#lp-pick').disabled = PH.busy;
  $('#lp-result').hidden = !has;
  if (!has) return;
  $('#lp-datewrap').hidden = !PH.needDate;
  if (PH.needDate && $('#lp-date').value !== PH.pickDate) $('#lp-date').value = PH.pickDate;
  $('#lp-date').disabled = PH.busy;
  $('#lp-dated').hidden = !PH.dated;
  $('#lp-dated').setAttribute('aria-pressed', String(PH.mode === 'd'));
  $('#lp-weekly').setAttribute('aria-pressed', String(PH.mode === 'w'));
  const ul = $('#lp-list');
  ul.textContent = '';
  PH.items.forEach((x, i) => {
    const box = h('input', { type: 'checkbox', 'data-i': i });
    box.checked = x.on;
    box.disabled = PH.busy;
    const when = PH.mode === 'w' ? '매주 ' + DOW_NAME[String(x.dow)] + '요일' : dateLabel(x.date);
    const flags = (x.past ? ' · 지난 날짜' : '') + (x.sure ? '' : ' · 시간을 확인해 주세요');
    ul.append(h('li', { class: 'lesson' }, h('label', { class: 'check' }, box, h('span', null, when + ' · ' + x.room, h('small', { text: hm(x.start) + ' – ' + hm(x.end) + flags })))));
  });
  const noDate = PH.needDate && !PH.pickDate;
  if (!PH.items.length) ul.append(h('li', { class: 'empty', text: noDate ? '넣을 날짜를 위에서 골라 주세요.' : '예약을 받는 시간 안에 드는 레슨이 없어요.' }));
  $('#lp-note').textContent = (PH.mode === 'w' ? '고른 레슨이 매주 그 요일마다 들어가요.' : PH.needDate ? '고른 레슨이 위에서 고른 날짜에만 들어가요.' : '고른 레슨이 사진에 적힌 날짜에만 들어가요.')
    + (PH.skipped ? ' 5층 방 번호가 없는 레슨 ' + PH.skipped + '칸은 뺐어요.' : '')
    + (PH.unsure ? ' 방 번호를 읽지 못한 줄의 레슨 ' + PH.unsure + '칸은 넣지 못했어요. 그 방은 아래 표에서 직접 넣어 주세요.' : '');
  $('#lp-save').disabled = PH.busy;
  $('#lp-cancel').disabled = PH.busy;
}
async function photoPicked(files) {
  if (PH.busy || !isAdmin() || !files || !files.length) return;
  PH.busy = true; PH.raw = []; PH.items = []; PH.skipped = 0; PH.unsure = 0; PH.needDate = false; PH.pickDate = '';
  paintPhoto();
  setMsg('#lp-msg', '사진을 읽을 준비를 하고 있어요. 처음에는 조금 걸려요.');
  $('#lp-debug').hidden = true;
  let lib;
  try { lib = await photoLib(); } catch (e) {
    PH.busy = false;
    setMsg('#lp-msg', '사진 읽는 기능을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.', 'err');
    paintPhoto();
    return;
  }
  const rooms = ROOMS.map(r => String(parseInt(r.name, 10)));
  let read = 0, why = '', dated = true, dump = '';
  for (let i = 0; i < files.length; i++) {
    const head = files.length > 1 ? '사진 ' + (i + 1) + '/' + files.length + ': ' : '';
    const step = (what, p) => setMsg('#lp-msg', head + (/recogn|칸/.test(what) ? '글자를 읽는 중이에요… ' : '읽을 준비를 하는 중이에요… ') + Math.round(Math.max(0, Math.min(1, p)) * 100) + '%');
    try {
      const res = await lib.readFile(files[i], { rooms, today: kstNow().date, debug: photoDebug() }, step);
      if (photoDebug()) dump += JSON.stringify({ ok: res.ok, why: res.why, layout: res.layout, size: res.size, boxes: res.boxes, noRoom: res.noRoom, unsure: res.unsure, dated: res.dated, needDate: res.needDate, readDate: res.readDate, lessons: res.lessons, loose: res.loose }) + '\n'
        + (res.words || []).map(w => w.t + ' @' + [w.x0, w.y0, w.x1, w.y1].map(Math.round).join(',') + (w.again ? ' *' : '')).join('\n') + '\n';
      if (!res.ok) { why = why || res.why || 'fail'; continue; }
      if (res.needDate && res.lessons.length) {
        /* 날짜를 못 읽은 하루 일정표는 한 번에 한 장만: 고른 날짜 하나를 그 사진에 쓴다 */
        if (PH.needDate) { why = why || 'manydates'; continue; }
        PH.needDate = true; PH.pickDate = res.readDate || '';
      }
      read++;
      PH.skipped += res.noRoom || 0;
      PH.unsure += res.unsure || 0;
      if (!res.dated && !res.needDate) dated = false;
      for (const l of res.lessons) PH.raw.push(l);
    } catch (e) { why = why || (e && e.message) || 'fail'; if (photoDebug()) dump += 'error: ' + (e && (e.stack || e.message || e)) + '\n'; }
  }
  if (lib.done) lib.done();
  PH.busy = false;
  PH.dated = (dated && PH.raw.some(l => l.date)) || PH.needDate;
  PH.mode = PH.dated ? 'd' : 'w';
  photoBuild();
  if (photoDebug()) { $('#lp-debug').hidden = false; $('#lp-debug').textContent = dump; }
  const failed = files.length - read;
  const lost = PH.unsure ? ' 방 번호를 읽지 못한 줄의 레슨 ' + PH.unsure + '칸은 넣지 못했어요.' : '';
  if (!read) setMsg('#lp-msg', (PHOTO_WHY[why] || '사진을 읽지 못했어요.') + ' 표로 된 주간 일정표나 하루 일정표 사진인지 확인해 주세요. 아래 표에서 직접 넣을 수도 있어요.', 'err');
  else if (PH.needDate && !PH.pickDate) setMsg('#lp-msg', '사진에서 날짜를 읽지 못했어요. 아래에서 넣을 날짜를 골라 주세요.' + lost, failed || PH.unsure ? 'err' : '');
  else if (!PH.items.length && PH.unsure) setMsg('#lp-msg', '사진이 작거나 흐려서 방 번호를 읽지 못했어요. 레슨 ' + PH.unsure + '칸을 넣지 못했어요. 더 크고 또렷한 원본 사진으로 다시 골라 주세요. 아래 표에서 직접 넣을 수도 있어요.', 'err');
  else if (!PH.items.length) setMsg('#lp-msg', '사진은 읽었지만 5층 방(501호~517호) 레슨은 없었어요.' + (PH.skipped ? ' 5층 방 번호가 없는 레슨 ' + PH.skipped + '칸은 뺐어요.' : ''), failed ? 'err' : '');
  else setMsg('#lp-msg', '5층 방 레슨 ' + PH.items.length + '건을 읽었어요. 맞는지 보고 「고른 레슨 넣기」를 눌러 주세요.' + (PH.needDate ? ' 날짜를 확실히 읽지 못했으니 아래 날짜가 맞는지 봐 주세요.' : '') + lost + (failed ? ' 사진 ' + failed + '장은 읽지 못했어요.' : ''), failed || PH.unsure ? 'err' : 'ok');
  paintPhoto();
}
async function photoSave() {
  if (PH.busy || !isAdmin() || !S.store || !S.store.setLessons) return;
  const picked = PH.items.filter(x => x.on);
  if (!picked.length) { setMsg('#lp-msg', '넣을 레슨을 하나 이상 골라 주세요.', 'err'); return; }
  PH.busy = true;
  paintPhoto();
  let n = 0;
  try {
    for (const x of picked) {
      const starts = [];
      for (let t = x.start; t < x.end; t += 30) starts.push(t);
      await S.store.setLessons(PH.mode, PH.mode === 'w' ? String(x.dow) : x.date, x.roomId, starts, true);
      n++;
    }
  } catch (e) {
    PH.busy = false;
    setMsg('#lp-msg', (n ? n + '건까지 넣고 멈췄어요. ' : '') + (e && e.code === 'denied' ? '관리자 계정만 레슨 시간표를 바꿀 수 있어요.' : errText(e)), 'err');
    paintPhoto();
    return;
  }
  PH.busy = false;
  S.lesEd = PH.mode === 'w' ? { scope: 'w', key: String(picked[0].dow) } : { scope: 'd', key: picked[0].date };
  PH.raw = []; PH.items = []; PH.needDate = false; PH.pickDate = ''; PH.unsure = 0;
  setMsg('#lp-msg', '레슨 ' + n + '건을 넣었어요. 아래 표에서 확인하고 고칠 수 있어요.', 'ok');
  paintPhoto();
  paint();
  paintLessons();
}
function photoClear() {
  if (PH.busy) return;
  PH.raw = []; PH.items = []; PH.needDate = false; PH.pickDate = ''; PH.unsure = 0;
  setMsg('#lp-msg', '');
  paintPhoto();
}

/* ---------- 로그인, 회원가입, 이름 등록 ---------- */
function acctText(e) {
  const code = e && e.code;
  if (code === 'idtaken') return '이미 쓰고 있는 아이디예요. 다른 아이디를 적어 주세요.';
  if (code === 'badid') return '아이디는 영문 소문자와 숫자로 4~20자여야 해요.';
  if (code === 'weakpw') return '비밀번호는 6자 이상이어야 해요.';
  if (code === 'toomany') return '여러 번 틀려서 잠시 막혔어요. 조금 뒤에 다시 해 주세요.';
  if (code === 'offline') return '연결이 끊겨 있어요. 인터넷 연결을 확인하고 다시 눌러 주세요.';
  if (code === 'nosignup') return '지금은 가입을 받을 수 없어요. 학원에 알려 주세요.';
  if (code === 'slow') return '연결이 느려요. 잠시 뒤 다시 눌러 주세요.';
  return '';
}
function showAcct(mode, quiet) {
  if (ADMIN_PAGE) mode = 'login';
  S.acctMode = mode;
  const titles = { login: ADMIN_PAGE ? '관리자 로그인' : '로그인', join: '회원가입', profile: '이름 등록' };
  const subs = {
    login: ADMIN_PAGE ? '관리자 아이디와 비밀번호를 적어 주세요.' : '가입할 때 정한 아이디와 비밀번호를 적어 주세요.',
    join: '가입하면 관리자가 승인한 뒤부터 예약을 신청할 수 있어요.',
    profile: '가입은 됐고, 이름만 등록하면 끝나요.'
  };
  $('#sl-title').textContent = titles[mode];
  $('#sl-sub').textContent = subs[mode];
  $('#acct-tabs').hidden = ADMIN_PAGE || mode === 'profile';
  $('#tab-login').setAttribute('aria-selected', String(mode === 'login'));
  $('#tab-join').setAttribute('aria-selected', String(mode === 'join'));
  $('#login-form').hidden = mode !== 'login';
  $('#join-form').hidden = mode !== 'join';
  $('#profile-form').hidden = mode !== 'profile';
  for (const k of ['#l-msg', '#j-msg', '#p-msg']) setMsg(k, '');
  $('#l-hint').hidden = false;
  $('#l-hint').textContent = ADMIN_PAGE ? '관리자 아이디를 아직 만들지 않았다면 관리자 이메일로 로그인한 뒤 「관리자 아이디 만들기」를 눌러 주세요.'
    : '처음이면 위의 「회원가입」을 눌러 먼저 가입해 주세요.';
  if (!quiet) ({ login: $('#l-id'), join: $('#j-name'), profile: $('#p-name') })[mode].focus();
}
/* 첫 화면으로 쓰는 로그인 칸. 화면을 열자마자 글자판이 올라오지 않게 칸을 미리 고르지는 않는다. */
function openGate() {
  S.sheetRoom = null; S.backTo = null;
  showSheet('sheet-login');
  showAcct(S.acctMode === 'join' ? 'join' : 'login', true);
}
function openLogin(mode) {
  const back = S.sheetRoom;
  S.sheetRoom = null;
  showSheet('sheet-login');
  S.backTo = back;
  showAcct(mode || 'login');
}
/* 로그인이나 가입이 끝나면, 보던 방이 있으면 그 방으로 돌아간다 */
function acctDone() {
  const back = S.backTo, start = S.wantStart;
  closeSheets();
  if (back) openRoom(back, start);
}
function waitFor(cond, ms) {
  return new Promise(resolve => {
    const t0 = Date.now();
    (function tick() { if (cond() || Date.now() - t0 > ms) resolve(); else setTimeout(tick, 40); })();
  });
}
async function onLogin(ev) {
  ev.preventDefault();
  const who = $('#l-id').value.trim(), pw = $('#l-pw').value;
  if (!who || !pw) { setMsg('#l-msg', '아이디와 비밀번호를 적어 주세요.', 'err'); return; }
  /* 관리자용 주소는 관리자 아이디나 관리자 이메일을, 학생용 주소는 학생 아이디만 받는다 */
  const mail = who.indexOf('@') !== -1;
  if (!ADMIN_PAGE && mail) { setMsg('#l-msg', '학생 아이디를 적어 주세요. 관리자는 관리자용 주소에서 로그인해요.', 'err'); return; }
  $('#l-submit').disabled = true;
  setMsg('#l-msg', '로그인하는 중이에요.');
  try {
    /* 관리자용 주소에 아이디로 들어오면, 관리자 아이디가 맞는지 보고 나서 화면을 연다 */
    S.vetting = ADMIN_PAGE && !mail;
    await S.store.signIn(who, pw);
    if (S.vetting) {
      await waitFor(() => S.st.account && S.st.ready, 8000);
      if (S.st.account && S.st.ready && !S.st.isAdmin && S.st.student) {
        try { await S.store.signOut(); } catch (e2) { /* 아래에서 다시 본다 */ }
        await waitFor(() => !S.st.account, 3000);
        S.vetting = false;
        $('#l-pw').value = '';
        setMsg('#l-msg', '관리자 아이디가 아니에요. 학생은 학생용 주소에서 로그인해요.', 'err');
        $('#l-submit').disabled = false;
        paint();
        return;
      }
      S.vetting = false;
    }
    acctDone();
    paint();
  } catch (e) {
    S.vetting = false;
    setMsg('#l-msg', acctText(e) || '로그인하지 못했어요. 아이디와 비밀번호를 다시 확인해 주세요.', 'err');
  }
  $('#l-submit').disabled = false;
}
async function onJoin(ev) {
  ev.preventDefault();
  const name = $('#j-name').value.trim().slice(0, 30), id = Store.normId($('#j-id').value);
  const pw = $('#j-pw').value, pw2 = $('#j-pw2').value;
  if (!name) { setMsg('#j-msg', '이름을 적어 주세요.', 'err'); $('#j-name').focus(); return; }
  if (!Store.validId(id)) { setMsg('#j-msg', acctText({ code: 'badid' }), 'err'); $('#j-id').focus(); return; }
  if (pw.length < 6) { setMsg('#j-msg', acctText({ code: 'weakpw' }), 'err'); $('#j-pw').focus(); return; }
  if (pw !== pw2) { setMsg('#j-msg', '비밀번호 두 칸이 서로 달라요. 다시 적어 주세요.', 'err'); $('#j-pw2').focus(); return; }
  $('#j-submit').disabled = true;
  setMsg('#j-msg', '가입하는 중이에요.');
  try {
    await S.store.signUp(id, pw, name);
    $('#j-name').value = ''; $('#j-id').value = '';
    acctDone();
  } catch (e) {
    if (e && e.code === 'noprofile') {
      /* 계정은 만들어졌고 이름만 적히지 않았다 */
      clearPasswords();
      $('#p-name').value = name;
      if ($('#sheet-login').hidden) openLogin('profile'); else showAcct('profile');
      setMsg('#p-msg', '가입은 됐는데 이름을 저장하지 못했어요. 아래 단추를 한 번 더 눌러 주세요.', 'err');
    } else setMsg('#j-msg', acctText(e) || '가입하지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'err');
  }
  $('#j-submit').disabled = false;
}
async function onProfile(ev) {
  ev.preventDefault();
  const name = $('#p-name').value.trim().slice(0, 30);
  if (!name) { setMsg('#p-msg', '이름을 적어 주세요.', 'err'); $('#p-name').focus(); return; }
  $('#p-submit').disabled = true;
  setMsg('#p-msg', '저장하는 중이에요.');
  try {
    await S.store.saveProfile(name);
    $('#p-name').value = '';
    acctDone();
  } catch (e) {
    setMsg('#p-msg', acctText(e) || '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'err');
  }
  $('#p-submit').disabled = false;
}

/* ---------- 관리자 아이디 만들기 (관리자) ----------
 * 비밀번호는 관리자가 이 칸에 직접 적고, 로그인 서비스에만 넘어간다. */
function openAid() {
  if (!canAid()) return;
  S.sheetRoom = null;
  showSheet('sheet-aid');
  setMsg('#aid-msg', '');
  $('#aid-submit').disabled = false;
  $('#aid-pw').focus();
}
async function onAid(ev) {
  ev.preventDefault();
  if (!canAid() || S.aidBusy) return;
  const id = Store.normId($('#aid-id').value), pw = $('#aid-pw').value, pw2 = $('#aid-pw2').value;
  if (!Store.validId(id)) { setMsg('#aid-msg', acctText({ code: 'badid' }), 'err'); $('#aid-id').focus(); return; }
  if (pw.length < 6) { setMsg('#aid-msg', acctText({ code: 'weakpw' }), 'err'); $('#aid-pw').focus(); return; }
  if (pw !== pw2) { setMsg('#aid-msg', '비밀번호 두 칸이 서로 달라요. 다시 적어 주세요.', 'err'); $('#aid-pw2').focus(); return; }
  S.aidBusy = true;
  $('#aid-submit').disabled = true;
  setMsg('#aid-msg', '만드는 중이에요.');
  try {
    await S.store.createAdminId(id, pw);
    LS.set('elmu-aid', '1');
    $('#aid-pw').value = ''; $('#aid-pw2').value = '';
    setMsg('#aid-msg', '관리자 아이디 ' + id + ' 만들기가 끝났어요. 다음부터는 이 아이디와 방금 정한 비밀번호로 로그인해요.', 'ok');
  } catch (e) {
    const code = e && e.code;
    setMsg('#aid-msg', code === 'idtaken' ? '이미 있는 아이디예요. 전에 만든 관리자 아이디라면 그 아이디로 로그인해 주세요.'
      : code === 'norule' ? '아직 관리자 아이디를 만들 수 없게 되어 있어요. 잠시 뒤 다시 눌러 주세요.'
      : code === 'denied' ? '관리자로 로그인한 뒤에 만들 수 있어요.'
      : acctText(e) || '만들지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'err');
  }
  S.aidBusy = false;
  $('#aid-submit').disabled = false;
  paint();
}

/* ---------- 학생 목록 (관리자) ----------
 * 관리자로 들어와 있는 동안 계속 듣는다. 가입 승인을 기다리는 학생 수를 위쪽 단추에 보여 주기 위해서다. */
const joinFmt = new Intl.DateTimeFormat('ko-KR', { timeZone: TZ, year: 'numeric', month: 'long', day: 'numeric' });
let stopUsers = null, usersKey = '';
function watchUsers() {
  const key = isAdmin() ? String(S.st.uid) : '';
  if (key === usersKey) return;
  usersKey = key;
  if (stopUsers) { stopUsers(); stopUsers = null; }
  S.members = null; S.membersFail = false;
  if (!key) return;
  stopUsers = S.store.watchUsers(list => {
    if (key !== usersKey) return;
    S.members = list || []; S.membersFail = !list;
    paint();
    if (!$('#sheet-members').hidden) paintMembers();
  });
}
function openMembers() {
  if (!S.store || !isAdmin()) return;
  S.sheetRoom = null;
  showSheet('sheet-members');
  setMsg('#m-msg', '');
  paintMembers();
  $('#sheet-members [data-close]').focus();
}
function paintMembers() {
  const ul = $('#m-list'), all = S.members;
  const armed = ul.querySelector('[data-armed]');
  const armedId = armed ? armed.dataset.uid : null;
  ul.textContent = '';
  /* 가입 승인을 기다리는 학생을 위에 둔다 */
  const list = all ? all.filter(m => !m.ok).concat(all.filter(m => m.ok)) : null;
  const waitN = all ? all.filter(m => !m.ok).length : 0;
  $('#sm-sub').textContent = !list ? '불러오는 중이에요.' : S.membersFail ? '목록을 불러오지 못했어요.'
    : '승인된 학생 ' + (list.length - waitN) + '명 · 가입 승인 대기 ' + waitN + '명';
  if (!list) return;
  if (!list.length) ul.append(h('li', { class: 'empty', text: S.membersFail ? '관리자 계정으로 다시 로그인해 주세요.' : '아직 가입한 학생이 없어요.' }));
  for (const m of list) {
    const who = h('div', { class: 'who' }, h('b', { text: m.name }), h('span', { class: 'num', text: m.id }));
    if (m.at) who.append(h('small', { text: joinFmt.format(new Date(m.at)) + ' 가입' + (m.ok ? '' : ' 신청') }));
    if (!m.ok) who.append(h('small', { text: '가입 승인을 기다리는 중이에요.' }));
    const acts = h('div', { class: 'acts' });
    if (!m.ok) {
      const yes = h('button', { class: 'btn primary', type: 'button', 'data-approve': m.uid, text: '가입 승인' });
      yes.addEventListener('click', () => onApproveMember(yes, m));
      acts.append(yes);
    }
    const idle = m.ok ? '목록에서 지우기' : '거절';
    const btn = h('button', { class: 'btn danger', type: 'button', 'data-uid': m.uid, text: idle });
    if (armedId === m.uid) { btn.dataset.armed = '1'; btn.textContent = m.ok ? '정말 지울까요?' : '정말 거절할까요?'; }
    btn.addEventListener('click', () => onRemoveMember(btn, m));
    acts.append(btn);
    ul.append(h('li', { class: m.ok ? '' : 'pend' }, who, acts));
  }
}
async function onApproveMember(btn, m) {
  if (S.pending || !isAdmin()) return;
  S.pending = true;
  btn.disabled = true;
  let failed = null;
  try { await S.store.approveUser(m.uid); } catch (e) { failed = e; }
  S.pending = false;
  paintMembers();
  if (failed) setMsg('#m-msg', failed.code === 'gone' ? '그 사이 이 학생의 가입 신청이 없어졌어요. 목록을 다시 확인해 주세요.' : failed.code === 'denied' ? '관리자 계정만 승인할 수 있어요.' : errText(failed), 'err');
  else setMsg('#m-msg', m.name + ' 학생의 가입을 승인했어요. 이제 예약을 신청할 수 있어요.', 'ok');
}
async function onRemoveMember(btn, m) {
  if (S.pending || !isAdmin()) return;
  const idle = m.ok ? '목록에서 지우기' : '거절';
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1';
    btn.textContent = m.ok ? '정말 지울까요?' : '정말 거절할까요?';
    setTimeout(() => { if (btn.isConnected && btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = idle; } }, 4000);
    return;
  }
  S.pending = true;
  btn.disabled = true;
  let failed = null;
  try { await S.store.removeUser(m.uid); } catch (e) { failed = e; }
  S.pending = false;
  paintMembers();
  if (failed) setMsg('#m-msg', failed.code === 'denied' ? '관리자 계정만 지울 수 있어요.' : errText(failed), 'err');
  else setMsg('#m-msg', m.ok ? m.name + ' 학생을 목록에서 지웠어요.' : m.name + ' 학생의 가입 신청을 거절했어요.', 'ok');
}

/* ---------- 실시간 구독 ---------- */
let stopDay = null, stopNames = null, namesKey = '', loadTimer = null;
function watchDay() {
  if (stopDay) stopDay();
  S.items = {}; S.dayLoaded = false; S.waiting = false;
  clearTimeout(loadTimer);
  loadTimer = setTimeout(() => { if (!S.dayLoaded) { S.waiting = true; paint(); } }, 10000);
  const date = S.date;
  stopDay = S.store.watchDay(date, items => {
    if (date !== S.date) return;
    S.items = items; S.dayLoaded = true; S.waiting = false;
    clearTimeout(loadTimer);
    paint();
  }, () => { S.waiting = true; paint(); });
  namesKey = '';
  watchNames();
}
/* 이름은 볼 수 있는 사람이 바뀔 때마다 다시 듣는다: 날짜, 로그인한 사람, 관리자 여부, 이름 보이기 설정 */
function watchNames() {
  const key = [S.date, S.st.uid, isAdmin(), S.cfg.showNames, approved()].join('|');
  if (key === namesKey) return;
  namesKey = key;
  if (stopNames) { stopNames(); stopNames = null; }
  S.names = {};
  if (!S.st.uid || !seesNames()) return;
  const date = S.date;
  stopNames = S.store.watchNames(date, names => { if (date === S.date) { S.names = names || {}; paint(); } });
}
/* 오늘부터의 예약은 목록을 볼 수 있는 사람(관리자, 가입한 학생)만 듣는다. 날짜가 바뀌면 다시 듣는다. */
let stopUp = null, stopUpNames = null, stopAsks = null, upKey = '';
function watchUp() {
  const want = hasList();
  const key = want ? [kstNow().date, S.st.uid, isAdmin()].join('|') : '';
  if (key === upKey) return;
  upKey = key;
  if (stopUp) { stopUp(); stopUp = null; }
  if (stopUpNames) { stopUpNames(); stopUpNames = null; }
  if (stopAsks) { stopAsks(); stopAsks = null; }
  S.upcoming = null; S.upFail = false; S.upNames = {};
  S.asks = null; S.asksFail = false; S.assign = null;
  if (!want) return;
  if (S.store.watchAsks) stopAsks = S.store.watchAsks(list => {
    if (key !== upKey) return;
    S.asks = list || []; S.asksFail = !list;
    /* 배정하던 신청을 그 사이 학생이 거뒀으면 배정도 그만둔다 */
    if (S.assign && !S.asks.some(a => a.u === S.assign.u && a.d === S.assign.d)) S.assign = null;
    paint();
  });
  else S.asks = [];
  const today = kstNow().date;
  stopUp = S.store.watchFrom(today, tree => { if (key !== upKey) return; S.upcoming = tree || {}; S.upFail = !tree; paint(); });
  if (isAdmin()) stopUpNames = S.store.watchNamesFrom(today, n => { if (key !== upKey) return; S.upNames = n || {}; paint(); });
}
function setDate(d) {
  if (S.assign && S.assign.d !== d) S.assign = null;
  if (d !== S.date) { setMsg('#ask-msg', ''); const u = $('#ask-undo'); delete u.dataset.armed; u.textContent = '신청 취소'; }
  S.date = d;
  if (!$('#shade').hidden) closeSheets();
  if (S.store) watchDay();
  paint();
}
function useStore(store) {
  S.store = store;
  store.subscribe(st => { S.st = st; watchNames(); watchUp(); watchUsers(); paint(); });
  if (store.watchBeat) store.watchBeat(v => { N.beat = v; if (!$('#sheet-app').hidden) paintApp(); });
  store.watchSettings(v => {
    const next = validCfg(v);
    const rebuild = ['open', 'close', 'slot'].some(k => next[k] !== S.cfg[k]);
    S.cfg = next;
    if (rebuild) buildTable();
    watchNames();
    paint();
  });
  if (store.watchLessons) store.watchLessons(v => { S.lessonDb = v && v.w && v.d ? v : { w: {}, d: {} }; paint(); });
  watchDay();
}

/* ---------- 앱 · 알림 ----------
 * 알림은 화면에 뜨는 쪽지, 소리, (허용하면) 기기 알림, 앱 아이콘의 숫자로 알린다.
 * 무엇이 바뀌었는지는 실시간으로 받는 예약 목록을 마지막으로 본 모습과 견주어 찾는다.
 * 마지막 모습은 이 기기에 간단히 적어 두므로(이름은 적지 않는다), 앱을 다시 열면 그동안 바뀐 것도 알려 준다. */
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 저장이 막힌 브라우저에서는 이번 방문 동안만 기억한다 */ } }
};
const NAV = typeof navigator !== 'undefined' && navigator ? navigator : {};
const UA = String(NAV.userAgent || '');
const DEV = {
  ios: /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && NAV.maxTouchPoints > 1),
  android: /Android/.test(UA),
  samsung: /SamsungBrowser/.test(UA),
  inApp: /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|Line\/|DaumApps|everytimeApp/i.test(UA)
};
const standalone = () => { try { return (!!window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || NAV.standalone === true; } catch (e) { return false; } };
const canNotify = () => typeof Notification !== 'undefined';
const notifyPerm = () => canNotify() ? Notification.permission : 'none';
const pageShown = () => document.visibilityState !== 'hidden';
const soundOn = () => LS.get('elmu-sound') !== 'off';
const N = { key: '', base: null, names: {}, mute: {}, wait: {}, timer: null, log: [], mem: {}, sw: false, prompt: null, barHide: {},
  push: '', pushFor: '', beat: 0, labels: false };
/* ---------- 꺼 둔 앱 알림 ----------
 * 이 기기의 알림 주소를 내 계정 아래에 적어 두면, 알림을 보내는 프로그램이 새 소식을 휴대폰으로 보내 준다. 앱이 그 프로그램을 바로 부르고, 프로그램은 1분마다 스스로도 확인한다.
 * 그 프로그램이 다녀간 흔적(beat)이 최근일 때만 "앱을 닫아 두어도 온다"고 말한다. */
const VAPID_KEY = 'BLMZzlgAuwfEqJ25tPxk9Eve_Fzx3l86aF8vQw5QuqWSF_V_0fzYySWOFuNhbA70jLCPP3e7k2RtZJunuWW9HBY';
const BEAT_FRESH = 45 * 60000;
const pushLive = () => !!N.beat && Math.abs(Date.now() - N.beat) < BEAT_FRESH;
function devId() {
  let v = LS.get('elmu-dev');
  if (!v || !/^[a-z0-9]{16}$/.test(v)) {
    v = '';
    while (v.length < 16) v += Math.random().toString(36).slice(2);
    v = v.slice(0, 16);
    LS.set('elmu-dev', v);
  }
  return v;
}
async function loadMessaging() {
  /* 시험할 때는 가짜를 끼워 넣는다 */
  if (window.ELMU_FIREBASE_SDK) return window.ELMU_FIREBASE_SDK.messaging || null;
  return import('https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/firebase-messaging.js');
}
async function pushSync() {
  const store = S.store, uid = S.st && S.st.uid;
  try {
    if (isDemo() || !store || !store.savePush || !uid || !whoKey() || notifyPerm() !== 'granted' || !N.sw || !NAV.serviceWorker) return;
    const m = await loadMessaging();
    if (!m || (m.isSupported && !(await m.isSupported()))) return;
    const reg = await NAV.serviceWorker.ready;
    const token = await m.getToken(m.getMessaging(store.app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
    if (!token || !S.st || S.st.uid !== uid) return;
    await store.savePush(devId(), token, ADMIN_PAGE);
    N.push = uid;
  } catch (e) { N.push = ''; }
  if (!$('#sheet-app').hidden) paintApp();
}
function pushPoke(who) {
  if (!who) { N.pushFor = ''; N.push = ''; return; }
  const key = who + '|' + notifyPerm() + '|' + (N.sw ? 1 : 0);
  if (key === N.pushFor) return;
  N.pushFor = key;
  if (notifyPerm() === 'granted') pushSync();
}
async function farTest() {
  const s = S.store, btn = $('#nt-far');
  if (!s || !s.pushTest) return;
  btn.disabled = true;
  try { await s.pushTest(); setMsg('#nt-far-msg', '시험 알림을 보냈어요. 앱을 닫아 두었다면 곧 알림이 와요. 늦어도 1분 안에는 와요.', 'ok'); }
  catch (e) { setMsg('#nt-far-msg', '시험 알림을 보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.', 'err'); }
  btn.disabled = false;
}
function signOutNow() {
  const s = S.store;
  if (!s) return;
  const out = () => s.signOut();
  /* 로그아웃한 기기로는 알림이 가지 않게, 나가기 전에 이 기기의 알림 주소를 지운다 */
  if (N.push && s.dropPush) { N.push = ''; N.pushFor = ''; s.dropPush(devId()).then(out, out); }
  else out();
}
const bkey = (date, roomId, b) => date + '|' + roomId + '|' + b.s;
const whoKey = () => {
  const st = S.st;
  if (!S.store || !st.ready || !st.uid) return '';
  return isAdmin() ? 'a:' + st.uid : profile() ? 's:' + st.uid : '';
};
function loadBase(who) {
  if (isDemo()) return N.mem[who] ? JSON.parse(N.mem[who]) : null;
  try { const v = JSON.parse(LS.get('elmu-seen:' + who) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
}
function saveBase(who, base) {
  const text = JSON.stringify(base);
  if (isDemo()) N.mem[who] = text; else LS.set('elmu-seen:' + who, text);
}
/* 오늘부터 남아 있는 예약: 관리자는 전부, 학생은 자기 것만. 값은 [승인 대기 여부, 끝나는 시각] */
function snapNow(admin) {
  const b = {}, names = {}, now = kstNow(), tree = S.upcoming || {};
  for (const date of Object.keys(tree)) {
    if (date < now.date) continue;
    for (const r of ROOMS) for (const x of (tree[date][r.id] || [])) {
      if (date === now.date && x.e <= now.min) continue;
      if (!admin && !isMine(x)) continue;
      const k = bkey(date, r.id, x);
      b[k] = [x.p ? 1 : 0, x.e];
      if (admin) { const d = (((S.upNames || {})[date] || {})[r.id] || {})[Store.hhmm(x.s)]; if (d && d.name) names[k] = String(d.name); }
    }
  }
  return { b, names };
}
function whenText(k, e) {
  const [date, roomId, s0] = k.split('|'), r = ROOM_BY_ID[roomId];
  return (r ? r.name : roomId) + ' · ' + dateLabel(date) + ' ' + hm(Number(s0)) + '–' + hm(e);
}
function muteKey(date, roomId, b) { N.mute[N.key + '/' + bkey(date, roomId, b)] = Date.now(); }
function muted(k) {
  const id = N.key + '/' + k, at = N.mute[id];
  if (!at) return false;
  delete N.mute[id];
  return Date.now() - at < 20000;
}
function notifyPoke() { if (!N.timer) N.timer = setTimeout(notifyCheck, 350); }
function notifyCheck() {
  N.timer = null;
  const who = whoKey();
  if (who !== N.key) { N.key = who; N.base = who ? loadBase(who) : null; N.names = {}; N.wait = {}; }
  pushPoke(who);
  if (!who) { setBadge(0); return; }
  if (isAdmin() && !N.labels && S.store.syncLabels && !isDemo()) { N.labels = true; S.store.syncLabels(Object.fromEntries(ROOMS.map(r => [r.id, r.name]))); }
  const admin = isAdmin(), me = profile(), base = N.base || (N.base = {}), found = [], now = kstNow();
  const future = (k, e) => { const d = k.slice(0, 10); return d > now.date || (d === now.date && e > now.min); };
  let again = false;
  if (S.upcoming && !S.upFail) {
    const cur = snapNow(admin);
    /* 미리 보기에서는 학생 화면과 관리자 화면을 오가므로, 처음 볼 때 다른 쪽의 기준도 함께 잡아 둔다 */
    if (isDemo()) { const other = (admin ? 's:' : 'a:') + S.st.uid, peek = r => S.store.peekAsks ? askKeys(S.store.peekAsks(r)) : undefined; if (!N.mem[other]) N.mem[other] = JSON.stringify(admin ? { b: snapNow(false).b, ok: 1, a: peek(false) } : { b: snapNow(true).b, a: peek(true) }); }
    if (base.b) {
      for (const k of Object.keys(cur.b)) {
        const was = base.b[k];
        if (!was) {
          if (!admin || !cur.b[k][0]) continue;
          /* 이름은 예약보다 조금 늦게 올 수 있어 잠깐 기다린다 */
          if (!cur.names[k] && (N.wait[k] = (N.wait[k] || 0) + 1) <= 4) { delete cur.b[k]; again = true; continue; }
          delete N.wait[k];
          found.push({ tone: 'new', open: 'requests', tag: 'n' + k, title: '새 연습실 신청', body: (cur.names[k] ? cur.names[k] + ' · ' : '') + whenText(k, cur.b[k][1]) });
        } else if (!admin && was[0] && !cur.b[k][0]) {
          found.push({ tone: 'ok', open: 'requests', tag: 'o' + k, title: '신청이 승인됐어요', body: whenText(k, cur.b[k][1]) + ' 예약이 확정됐어요.' });
        }
      }
      for (const k of Object.keys(base.b)) {
        if (cur.b[k] || !future(k, base.b[k][1]) || muted(k)) continue;
        const pend = !!base.b[k][0], when = whenText(k, base.b[k][1]);
        if (admin) found.push({ tone: 'off', tag: 'c' + k, title: pend ? '신청이 취소됐어요' : '예약이 취소됐어요', body: (N.names[k] ? N.names[k] + ' · ' : '') + when });
        else found.push({ tone: 'off', open: 'requests', tag: 'c' + k, title: pend ? '신청이 승인되지 않았어요' : '예약이 취소됐어요',
          body: when + (pend ? ' 신청이 거절됐어요. 다른 시간으로 다시 신청할 수 있어요.' : ' 예약을 관리자가 취소했어요.') });
      }
    }
    for (const k of Object.keys(N.names)) if (cur.b[k] && !cur.names[k]) cur.names[k] = N.names[k];
    base.b = cur.b; N.names = cur.names;
  }
  /* 날짜만 신청한 것: 새 신청(관리자), 배정·거절(학생), 학생이 거둔 신청(관리자) */
  if (S.asks && !S.asksFail && S.upcoming && !S.upFail) {
    const curA = askKeys(S.asks);
    if (base.a) {
      if (admin) for (const k of Object.keys(curA)) {
        if (base.a[k]) continue;
        const [u, d] = k.split('|');
        found.push({ tone: 'new', open: 'requests', tag: 'a' + k, title: '새 연습실 신청', body: askName({ u }) + ' · ' + dateLabel(d) + ' · 방과 시간을 정해 주세요.' });
      }
      for (const k of Object.keys(base.a)) {
        const [u, d] = k.split('|');
        if (curA[k] || d < now.date || muted('ask|' + k)) continue;
        /* 배정됐으면 그 학생의 확정된 예약이 생긴다. 예약 소식은 신청이 지워진 소식보다 조금 늦게 올 수 있어 잠깐 기다린다. */
        const got = bookedOn(u, d);
        if (!got && (N.wait['a' + k] = (N.wait['a' + k] || 0) + 1) <= 3) { curA[k] = 1; again = true; continue; }
        delete N.wait['a' + k];
        if (admin) { if (!got) found.push({ tone: 'off', tag: 'u' + k, title: '신청이 취소됐어요', body: askName({ u }) + ' · ' + dateLabel(d) }); }
        else if (got) found.push({ tone: 'ok', open: 'requests', tag: 'o' + k, title: '신청이 승인됐어요', body: got.room.name + ' · ' + dateLabel(d) + ' ' + hm(got.b.s) + '–' + hm(got.b.e) + '로 배정됐어요.' });
        else found.push({ tone: 'off', open: 'requests', tag: 'd' + k, title: '신청이 승인되지 않았어요', body: dateLabel(d) + ' 신청이 거절됐어요. 다른 날짜로 다시 신청할 수 있어요.' });
      }
    }
    base.a = curA;
  }
  if (admin && S.members && !S.membersFail) {
    const curM = S.members.filter(m => !m.ok);
    if (base.m) for (const m of curM) if (!base.m.includes(m.uid)) found.push({ tone: 'new', open: 'members', tag: 'j' + m.uid, title: '새 가입 신청', body: m.name + (m.id ? ' (' + m.id + ')' : '') + ' 학생이 가입 승인을 기다려요.' });
    base.m = curM.map(m => m.uid);
  }
  if (!admin && me) {
    if (base.ok === 0 && me.ok === true) found.push({ tone: 'ok', tag: 'ok', title: '가입이 승인됐어요', body: '이제 연습실을 신청할 수 있어요.' });
    base.ok = me.ok === true ? 1 : 0;
  }
  saveBase(who, base);
  if (found.length) announce(found);
  setBadge(admin ? upcomingList().length + askItems().length + (S.members ? S.members.filter(m => !m.ok).length : 0) : 0);
  if (again) notifyPoke();
}
/* 한꺼번에 많이 바뀌었으면 앞의 둘만 보여 주고 나머지는 묶는다 */
function announce(found) {
  const list = found.length > 3 ? found.slice(0, 2).concat([{ tone: 'new', open: found[2].open, tag: 'more', title: '그 밖의 알림 ' + (found.length - 2) + '건', body: '앱 · 알림의 최근 알림에서 모두 볼 수 있어요.' }]) : found;
  const at = kstNow();
  for (const ev of found) N.log.unshift({ title: ev.title, body: ev.body, tone: ev.tone, at: hm(at.min) });
  N.log.length = Math.min(N.log.length, 20);
  for (const ev of list) { toast(ev); if (!pageShown()) sysNotify(ev); }
  chime();
  if (!$('#sheet-app').hidden) paintApp();
}
const toastTimers = [];
function toast(ev) {
  const box = $('#toasts');
  const x = h('button', { class: 'toast-x', type: 'button', 'aria-label': '알림 닫기', text: '×' });
  const t = h('div', { class: 'toast ' + (ev.tone || 'new') },
    h('span', { class: 'toast-ico', 'aria-hidden': 'true' }),
    h('div', { class: 'toast-body' }, h('b', { text: ev.title }), h('span', { text: ev.body })), x);
  const close = () => { if (t.parentNode) t.remove(); };
  x.addEventListener('click', e => { if (e.stopPropagation) e.stopPropagation(); close(); });
  if (ev.open) {
    t.className += ' act';
    t.addEventListener('click', () => { close(); if (ev.open === 'members') openMembers(); else if (ev.open === 'app') openApp(); else openRequests(); });
  }
  box.append(t);
  while (box.children.length > 4) box.children[0].remove();
  /* 화면을 보고 있지 않을 때 온 쪽지는 돌아와서 볼 수 있게 남겨 둔다 */
  const arm = () => setTimeout(close, 9000);
  if (pageShown()) arm(); else toastTimers.push(arm);
}
let actx = null;
function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!actx) actx = new AC();
    if (actx.state === 'suspended') actx.resume();
  } catch (e) { /* 소리가 막힌 기기에서는 화면 알림만 쓴다 */ }
}
function chime() {
  try {
    if (!soundOn() || !actx || actx.state !== 'running') return;
    const t0 = actx.currentTime;
    for (const [f, at] of [[659.25, 0], [987.77, .17]]) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.2, t0 + at + .02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + .6);
      o.connect(g); g.connect(actx.destination);
      o.start(t0 + at); o.stop(t0 + at + .65);
    }
  } catch (e) { /* 소리 없이 넘어간다 */ }
}
function sysNotify(ev) {
  try {
    if (notifyPerm() !== 'granted') return;
    const icon = ADMIN_PAGE ? 'icons/admin-icon-192.png' : 'icons/icon-192.png';
    const opt = { body: ev.body, icon, tag: 'elmu-' + (ev.tag || 'note'), lang: 'ko', data: { url: ADMIN_PAGE ? 'admin.html' : './' } };
    const plain = () => { try { new Notification(ev.title, opt); } catch (e) { /* 휴대폰 브라우저는 이 방법을 막기도 한다 */ } };
    if (N.sw && NAV.serviceWorker) NAV.serviceWorker.ready.then(reg => reg.showNotification(ev.title, opt)).catch(plain);
    else plain();
  } catch (e) { /* 기기 알림이 안 되면 화면 알림만 쓴다 */ }
}
let baseTitle = '';
function setBadge(n) {
  try {
    if (baseTitle) document.title = (n ? '(' + n + ') ' : '') + baseTitle;
    if (n && NAV.setAppBadge) NAV.setAppBadge(n).catch(() => {});
    else if (!n && NAV.clearAppBadge) NAV.clearAppBadge().catch(() => {});
  } catch (e) { /* 숫자 표시를 못 하는 기기 */ }
}
async function askNotify() {
  if (!canNotify()) { paintApp(); return; }
  try {
    const p = Notification.requestPermission();
    if (p && p.then) await p;
  } catch (e) { /* 아래에서 지금 상태를 다시 읽는다 */ }
  paintApp(); paintAppBar();
  if (notifyPerm() === 'granted') { const ev = { tone: 'ok', tag: 'on', title: '알림을 켰어요', body: '이제 이렇게 알려 드려요.' }; toast(ev); sysNotify(ev); chime(); pushPoke(whoKey()); }
}
function testNotify() {
  unlockAudio();
  const ev = { tone: 'new', tag: 'test', title: '시험 알림이에요', body: isAdmin() ? '학생이 신청하면 이렇게 알려 드려요.' : '승인 결과가 나오면 이렇게 알려 드려요.' };
  toast(ev); sysNotify(ev);
  setTimeout(chime, 80);
}
function pageUrl(admin) {
  try { const u = new URL(admin ? 'admin.html' : './', location.href); u.search = ''; u.hash = ''; return u.href; } catch (e) { return ''; }
}
function installSteps() {
  if (standalone()) return { state: '지금 앱으로 열려 있어요. 홈 화면의 엘뮤 아이콘으로 언제든 다시 열 수 있어요.', kind: 'ok', steps: [] };
  if (DEV.inApp) return { state: '지금은 카카오톡 같은 다른 앱 안에서 열린 화면이라, 여기서는 설치할 수 없어요.', kind: '', steps: [
    '화면 위나 아래의 점 세 개(⋮) 또는 공유 단추를 눌러요.',
    DEV.ios ? '"Safari로 열기"를 골라요.' : '"다른 브라우저로 열기"를 골라요.',
    '새로 열린 화면에서 "앱 · 알림"을 다시 눌러 설치해요.'] };
  if (DEV.ios) return { state: '아이폰과 아이패드는 Safari에서 홈 화면에 추가하면 앱이 돼요.', kind: '', steps: [
    'Safari로 이 주소를 열어요.',
    '화면 아래의 공유 단추(네모에서 화살표가 위로 나오는 모양)를 눌러요.',
    '목록을 내려 "홈 화면에 추가"를 누르고, 오른쪽 위 "추가"를 눌러요.',
    '홈 화면에 생긴 엘뮤 아이콘으로 열어요.'] };
  if (DEV.android) return { state: N.prompt ? '아래 단추를 누르면 바로 설치돼요.' : '안드로이드 휴대폰은 홈 화면에 추가하면 앱이 돼요.', kind: '', steps: DEV.samsung ? [
    '화면 아래 오른쪽의 줄 세 개(≡)를 눌러요.',
    '"현재 페이지 추가"를 누르고 "홈 화면"을 골라요.',
    '홈 화면에 생긴 엘뮤 아이콘으로 열어요.'] : [
    'Chrome으로 이 주소를 열어요.',
    '오른쪽 위의 점 세 개(⋮)를 눌러요.',
    '"홈 화면에 추가" 또는 "앱 설치"를 눌러요.',
    '홈 화면에 생긴 엘뮤 아이콘으로 열어요.'] };
  return { state: N.prompt ? '아래 단추를 누르면 이 컴퓨터에 앱으로 설치돼요.' : '휴대폰에서 아래 주소를 열면 홈 화면에 앱으로 둘 수 있어요.', kind: '', steps: [
    '휴대폰으로 아래 주소를 열어요. 주소 복사를 눌러 카카오톡으로 보내면 편해요.',
    '휴대폰에서 "앱 · 알림"을 누르면 그 휴대폰에 맞는 설치 방법이 나와요.',
    '컴퓨터에서는 Chrome이나 Edge 주소창 오른쪽의 설치 단추를 누르면 창 하나짜리 앱으로 쓸 수 있어요.'] };
}
function openApp() {
  S.sheetRoom = null;
  showSheet('sheet-app');
  setMsg('#ap-msg', '');
  paintApp();
  $('#sheet-app [data-close]').focus();
}
function paintApp() {
  const admin = isAdmin(), ins = installSteps(), demo = isDemo();
  setMsg('#ap-state', ins.state, ins.kind);
  $('#ap-install').hidden = !N.prompt || standalone();
  const ol = $('#ap-steps');
  ol.textContent = '';
  ol.hidden = !ins.steps.length;
  for (const t of ins.steps) ol.append(h('li', { text: t }));
  const links = $('#ap-links');
  links.textContent = '';
  const rows = ADMIN_PAGE || (demo && admin) ? [['학생용 주소', pageUrl(false)], ['관리자용 주소', pageUrl(true)]] : [['이 앱의 주소', pageUrl(false)]];
  for (const [label, url] of rows) {
    if (!url) continue;
    const copy = h('button', { class: 'btn', type: 'button', text: '주소 복사' });
    copy.addEventListener('click', () => {
      try { NAV.clipboard.writeText(url).then(() => { copy.textContent = '복사했어요'; }, () => { setMsg('#ap-msg', '복사하지 못했어요. 주소를 길게 눌러 복사해 주세요.', 'err'); }); }
      catch (e) { setMsg('#ap-msg', '복사하지 못했어요. 주소를 길게 눌러 복사해 주세요.', 'err'); }
    });
    const acts = h('div', { class: 'acts' }, copy);
    if (NAV.share) {
      const share = h('button', { class: 'btn', type: 'button', text: '보내기' });
      share.addEventListener('click', () => { try { NAV.share({ title: '엘뮤 뮤직 연습실 예약', url }).catch(() => {}); } catch (e) { /* 보내기 창을 닫은 경우 */ } });
      acts.append(share);
    }
    links.append(h('li', null, h('div', { class: 'who' }, h('span', { text: label }), h('small', { text: url })), acts));
  }
  // 알림
  const signed = !!whoKey(), perm = notifyPerm();
  $('#nt-what').textContent = admin ? '학생이 연습실이나 가입을 신청하면, 그리고 신청이나 예약을 취소하면 바로 알려 드려요.'
    : signed ? '신청이 승인되거나 거절되면, 가입이 승인되면 바로 알려 드려요.'
    : ADMIN_PAGE ? '관리자로 로그인하면 학생의 신청을 바로 알려 드려요.' : '로그인하면 신청 결과를 바로 알려 드려요.';
  const live = pushLive(), far = !!N.push && live && signed;
  const st = perm === 'granted' ? [far ? '기기 알림이 켜져 있어요. 앱을 닫아 두어도 알림이 와요.' : '기기 알림이 켜져 있어요. 다른 화면을 보고 있을 때도 알림이 떠요.', 'ok']
    : perm === 'denied' ? ['이 기기에서 알림이 막혀 있어요. 휴대폰이나 브라우저의 설정에서 이 사이트의 알림을 허용해 주세요. 그동안은 화면 안에서만 알려 드려요.', 'err']
    : perm === 'default' ? [live ? '기기 알림이 아직 꺼져 있어요. 켜 두면 앱을 닫아 두어도 알림이 와요.' : '기기 알림이 아직 꺼져 있어요. 켜 두면 다른 화면을 보고 있을 때도 알림이 떠요.', '']
    : DEV.ios && !standalone() ? ['아이폰은 홈 화면에 앱으로 설치한 뒤에 기기 알림을 켤 수 있어요. 지금은 이 화면을 보고 있는 동안 알려 드려요.', '']
    : ['이 브라우저는 기기 알림을 지원하지 않아요. 이 화면을 보고 있는 동안에는 알려 드려요.', ''];
  setMsg('#nt-state', st[0], st[1]);
  $('#nt-on').hidden = perm !== 'default';
  $('#nt-far').hidden = !far;
  if (!far) setMsg('#nt-far-msg', '');
  $('#nt-hint').textContent = far ? '앱이 켜져 있으면 바로, 닫혀 있어도 보통 몇 초 안에 알림이 와요. 로그아웃하면 이 기기로는 알림이 오지 않아요.'
    : live ? '로그인하고 기기 알림을 켜 두면 앱을 닫아 두어도 알림이 와요. 앱이 켜져 있는 동안에는 바로 알려 드려요.'
    : '알림은 앱이나 이 화면이 켜져 있는 동안 바로 와요. 꺼 두었다가 다시 열면 그동안 바뀐 것을 알려 드려요.';
  $('#nt-sound').checked = soundOn();
  const ul = $('#nt-list');
  ul.textContent = '';
  for (const ev of N.log) ul.append(h('li', { class: ev.tone === 'ok' ? 'mine' : ev.tone === 'off' ? '' : 'pend' },
    h('div', { class: 'who' }, h('span', { text: ev.title }), h('small', { text: ev.body })), h('small', { class: 'at', text: ev.at })));
  if (!N.log.length) ul.append(h('li', { class: 'empty', text: '아직 알림이 없어요. 새 알림이 오면 여기에 모여요.' }));
  $('#ap-ver').textContent = '앱 버전 ' + APP_VER + (demo ? ' · 미리 보기' : N.sw ? ' · 빠르게 열기 준비됨' : '');
}
/* 머리말 아래 한 줄: 휴대폰이면 설치를, 로그인했으면 알림 켜기를 한 번 권한다 */
function appBarKind() {
  if (isDemo()) return '';
  if (!standalone() && (DEV.ios || DEV.android || N.prompt) && !N.barHide.install && LS.get('elmu-bar-install') !== 'x') return 'install';
  if (whoKey() && notifyPerm() === 'default' && !N.barHide.notify && LS.get('elmu-bar-notify') !== 'x') return 'notify';
  return '';
}
function paintAppBar() {
  const kind = appBarKind(), bar = $('#appbar');
  bar.hidden = !kind;
  if (!kind) return;
  bar.dataset.kind = kind;
  $('#appbar-text').textContent = kind === 'install' ? '휴대폰 홈 화면에 앱으로 두면 더 편하게 쓸 수 있어요.'
    : isAdmin() ? '새 신청을 놓치지 않게 알림을 켜 둘까요?' : '승인 결과를 바로 알 수 있게 알림을 켜 둘까요?';
  $('#appbar-act').textContent = kind === 'install' ? '설치 방법 보기' : '알림 켜기';
}
function wireApp() {
  $('#btn-app').addEventListener('click', openApp);
  $('#appbar-act').addEventListener('click', () => { if ($('#appbar').dataset.kind === 'notify') askNotify(); else openApp(); });
  $('#appbar-x').addEventListener('click', () => { const k = $('#appbar').dataset.kind; if (k) { N.barHide[k] = true; LS.set('elmu-bar-' + k, 'x'); } paintAppBar(); });
  $('#nt-on').addEventListener('click', () => { unlockAudio(); askNotify(); });
  $('#nt-test').addEventListener('click', testNotify);
  $('#nt-far').addEventListener('click', farTest);
  $('#nt-sound').addEventListener('change', () => { LS.set('elmu-sound', $('#nt-sound').checked ? 'on' : 'off'); if ($('#nt-sound').checked) { unlockAudio(); setTimeout(chime, 80); } });
  $('#ap-install').addEventListener('click', async () => {
    const p = N.prompt;
    if (!p) return;
    N.prompt = null;
    try { p.prompt(); await p.userChoice; } catch (e) { /* 설치 창을 닫은 경우 */ }
    paintApp(); paintAppBar();
  });
  /* 소리는 한 번이라도 화면을 누른 뒤에만 낼 수 있다 */
  document.addEventListener('pointerdown', unlockAudio);
  document.addEventListener('keydown', unlockAudio);
  document.addEventListener('visibilitychange', () => {
    if (!pageShown()) return;
    if (Date.now() - lessonsAt > 60000) loadLessons();
    for (const arm of toastTimers.splice(0)) arm();
    notifyPoke();
  });
  if (window.addEventListener) {
    /* 화면 너비가 바뀌면 (휴대폰을 돌리거나 창을 줄이면) 시간표 칸을 다시 맞춘다 */
    let rz = 0;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const w = ttRoom(); if (w && Math.abs(w - fitW) > 1) paint(); }, 150); });
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); N.prompt = e; paintAppBar(); if (!$('#sheet-app').hidden) paintApp(); });
    window.addEventListener('appinstalled', () => { N.prompt = null; paintAppBar(); if (!$('#sheet-app').hidden) paintApp(); });
  }
}
/* 화면 파일을 보관하고 알림을 띄워 주는 서비스 워커. 미리 보기에서는 쓰지 않는다. */
function registerWorker() {
  try {
    if (!NAV.serviceWorker || !/^https:|^http:\/\/localhost/.test(location.href)) return;
    NAV.serviceWorker.register('sw.js').then(() => { N.sw = true; notifyPoke(); if (!$('#sheet-app').hidden) paintApp(); }).catch(() => {});
  } catch (e) { /* 서비스 워커가 없는 브라우저에서는 보통 사이트로 쓴다 */ }
}

/* ---------- 시작 ---------- */
function wire() {
  $('#d-prev').addEventListener('click', () => setDate(addDays(S.date, -1)));
  $('#d-next').addEventListener('click', () => setDate(addDays(S.date, 1)));
  $('#d-today').addEventListener('click', () => setDate(kstNow().date));
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-lessons').addEventListener('click', openLessons);
  $('#ls-week').addEventListener('click', () => lessonScope('w', S.lesEd.scope === 'w' ? S.lesEd.key : String(dowOf(S.date))));
  $('#ls-day').addEventListener('click', () => lessonScope('d', S.lesEd.scope === 'd' ? S.lesEd.key : S.date));
  $('#ls-dows').addEventListener('click', e => { const b = e.target.closest('[data-dow]'); if (b) lessonScope('w', b.dataset.dow); });
  $('#ls-date').addEventListener('change', () => { const v = $('#ls-date').value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) lessonScope('d', v); });
  $('#lp-pick').addEventListener('click', () => { if (!PH.busy) $('#lp-file').click(); });
  $('#lp-file').addEventListener('change', () => { const f = Array.from($('#lp-file').files || []); $('#lp-file').value = ''; photoPicked(f); });
  $('#lp-dated').addEventListener('click', () => { if (!PH.busy && PH.dated) { PH.mode = 'd'; photoBuild(); paintPhoto(); } });
  $('#lp-weekly').addEventListener('click', () => { if (!PH.busy) { PH.mode = 'w'; photoBuild(); paintPhoto(); } });
  $('#lp-date').addEventListener('change', () => {
    if (PH.busy || !PH.needDate) return;
    const v = String($('#lp-date').value || '');
    PH.pickDate = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
    photoBuild(); paintPhoto();
  });
  $('#lp-list').addEventListener('change', e => { const b = e.target, i = b && b.dataset ? Number(b.dataset.i) : NaN; if (PH.items[i]) PH.items[i].on = !!b.checked; });
  $('#lp-save').addEventListener('click', photoSave);
  $('#lp-cancel').addEventListener('click', photoClear);
  $('#ls-grid').addEventListener('click', e => {
    const b = e.target.closest('button.ls-cell');
    if (b) saveLessons(b.dataset.room, Number(b.dataset.start), Number(b.dataset.start) + S.cfg.slot, b.getAttribute('aria-pressed') !== 'true');
  });
  $('#btn-login').addEventListener('click', () => openLogin('login'));
  $('#btn-members').addEventListener('click', openMembers);
  $('#btn-requests').addEventListener('click', openRequests);
  $('#ask-do').addEventListener('click', onAsk);
  $('#ask-undo').addEventListener('click', () => onUnask($('#ask-undo'), S.date, '#ask-msg'));
  $('#assign-stop').addEventListener('click', stopAssign);
  $('#sr-login').addEventListener('click', () => openLogin(needsProfile() ? 'profile' : 'login'));
  $('#notice-act').addEventListener('click', () => openLogin('profile'));
  $('#tab-login').addEventListener('click', () => showAcct('login'));
  $('#tab-join').addEventListener('click', () => showAcct('join'));
  $('#join-form').addEventListener('submit', onJoin);
  $('#profile-form').addEventListener('submit', onProfile);
  $('#btn-logout').addEventListener('click', signOutNow);
  $('#demo-student').addEventListener('click', () => { if (S.store && S.store.setRole) S.store.setRole('student'); });
  $('#demo-admin').addEventListener('click', () => { if (S.store && S.store.setRole) S.store.setRole('admin'); });
  $('#notice-copy').addEventListener('click', () => {
    const text = $('#notice-code').textContent;
    try { navigator.clipboard.writeText(text).then(() => { $('#notice-copy').textContent = '복사했어요'; }, () => {}); } catch (e) { /* 복사가 막히면 직접 고를 수 있다 */ }
  });
  $('#book-form').addEventListener('submit', onSubmit);
  $('#set-form').addEventListener('submit', onSaveSettings);
  $('#login-form').addEventListener('submit', onLogin);
  $('#aid-form').addEventListener('submit', onAid);
  $('#notice-aid').addEventListener('click', openAid);
  $('#s-aid').addEventListener('click', openAid);
  $('#gate-app').addEventListener('click', openApp);
  $('#f-start').addEventListener('change', () => {
    fillLen(Number($('#f-len').value));
    $('#f-submit').disabled = S.pending || !$('#f-len').options.length;
    setMsg('#f-msg', '');
  });
  $('#shade').addEventListener('click', e => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) closeSheets(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#shade').hidden) closeSheets(); });
  wireApp();
}
async function loadFirebase(config) {
  /* 시험할 때는 가짜 Firebase를 끼워 넣는다 */
  if (window.ELMU_FIREBASE_SDK) return Store.makeFirebaseStore(window.ELMU_FIREBASE_SDK, config);
  const base = 'https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/';
  const [a, d, u] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-database.js'), import(base + 'firebase-auth.js')
  ]);
  return Store.makeFirebaseStore(Object.assign({}, a, d, u), config);
}
/* 관리자용 주소에서는 제목과 로그인 칸의 말을 바꾼다 */
function dressPage() {
  if (!ADMIN_PAGE) return;
  document.title = '엘뮤 뮤직 연습실 예약 · 관리자';
  $('#brand-tag').textContent = '관리자용';
  $('#l-id-label').textContent = '관리자 아이디';
  $('#gate-tag').textContent = '관리자용';
}
async function start() {
  buildMaps();
  buildTable();
  wire();
  dressPage();
  baseTitle = document.title || '';
  paint();
  setInterval(() => { if (S.store) watchUp(); if (Date.now() - lessonsAt > 5 * 60000) loadLessons(); paint(); }, 30000);
  loadLessons();
  const config = window.ELMU_FIREBASE_CONFIG;
  if (config && config.apiKey && config.databaseURL) {
    registerWorker();
    try { useStore(await loadFirebase(config)); }
    catch (e) { S.fail = true; paint(); }
  } else {
    const now = kstNow();
    useStore(Store.makeDemoStore(now.date, now.min));
  }
}
start();
})();
