/* 엘뮤 연습실 예약: 레슨 일정표 사진 읽기.
 * 관리자가 "레슨 시간표"에서 일정표 사진을 고르면, 이 파일이 사진 속 5층 방의 레슨 시간을 찾아 준다.
 * 사진은 이 기기 안에서만 읽는다. 어디에도 올리지 않고, 읽어 낸 것 중 방 번호와 날짜, 시간만 화면에 넘긴다.
 * 읽는 방법: (1) 색 테두리가 있는 레슨 칸을 그림에서 찾고, (2) 글자 읽기(Tesseract)로 왼쪽 시간 눈금,
 *            위쪽 날짜, 칸 안의 방 번호를 읽어서, (3) 칸의 위치를 날짜와 시간으로 바꾼다. */
(function (root) {
  'use strict';
  var TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  var DOW_CHARS = '일월화수목금토';

  /* ---------- 그림에서 레슨 칸 찾기 ---------- */
  /* 색이 진한 점(칸 테두리, 머리글 바탕)만 남긴 뒤, 이어진 덩어리마다 속이 빈 네모인지 본다. */
  function colorMask(img) {
    var W = img.width, H = img.height, d = img.data, n = W * H;
    var mask = new Uint8Array(n);
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var r = d[p], g = d[p + 1], b = d[p + 2];
      var mx = r > g ? (r > b ? r : b) : (g > b ? g : b), mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      if (mx - mn >= 42 && (mx - mn) >= 0.2 * mx) mask[i] = 1;
    }
    return mask;
  }
  /* 어림용: 이어진 덩어리 가운데 속이 빈 네모를 찾는다. 날짜가 하나만 읽혔을 때 한 칸의 너비를 어림하는 데 쓴다. */
  function findBoxes(img, mask) {
    var W = img.width, H = img.height, n = W * H;
    mask = mask || colorMask(img);
    var label = new Int32Array(n), stack = new Int32Array(n), boxes = [], next = 0;
    var minW = Math.max(30, Math.round(W * 0.05)), minIn = Math.max(6, Math.round(H * 0.007));
    for (var s = 0; s < n; s++) {
      if (!mask[s] || label[s]) continue;
      next++;
      var top = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
      stack[top++] = s; label[s] = next;
      while (top) {
        var q = stack[--top], qx = q % W, qy = (q - qx) / W;
        if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
        if (qx > 0 && mask[q - 1] && !label[q - 1]) { label[q - 1] = next; stack[top++] = q - 1; }
        if (qx < W - 1 && mask[q + 1] && !label[q + 1]) { label[q + 1] = next; stack[top++] = q + 1; }
        if (qy > 0 && mask[q - W] && !label[q - W]) { label[q - W] = next; stack[top++] = q - W; }
        if (qy < H - 1 && mask[q + W] && !label[q + W]) { label[q + W] = next; stack[top++] = q + W; }
        /* 사진을 줄이거나 압축하면 테두리가 한 점 굵기로 얇아진다: 대각선으로 닿은 점도 잇는다 */
        if (qx > 0 && qy > 0 && mask[q - W - 1] && !label[q - W - 1]) { label[q - W - 1] = next; stack[top++] = q - W - 1; }
        if (qx < W - 1 && qy > 0 && mask[q - W + 1] && !label[q - W + 1]) { label[q - W + 1] = next; stack[top++] = q - W + 1; }
        if (qx > 0 && qy < H - 1 && mask[q + W - 1] && !label[q + W - 1]) { label[q + W - 1] = next; stack[top++] = q + W - 1; }
        if (qx < W - 1 && qy < H - 1 && mask[q + W + 1] && !label[q + W + 1]) { label[q + W + 1] = next; stack[top++] = q + W + 1; }
      }
      var w = x1 - x0 + 1, h = y1 - y0 + 1;
      if (w < minW || h < minIn + 2 || w > W * 0.6) continue;
      /* 가로로 길게 칠해진 줄(테두리의 윗변, 아랫변)을 찾는다 */
      var bands = [], cur = null, rows = new Int32Array(h);
      for (var y = y0; y <= y1; y++) {
        var c = 0;
        for (var x = x0, k = y * W + x0; x <= x1; x++, k++) if (label[k] === next) c++;
        rows[y - y0] = c;
        if (c >= 0.6 * w) { if (cur && y - cur[1] <= 2) cur[1] = y; else { cur = [y, y]; bands.push(cur); } }
      }
      for (var bi = 0; bi + 1 < bands.length; bi++) {
        var a = bands[bi], z = bands[bi + 1], inTop = a[1] + 1, inBot = z[0] - 1, inH = inBot - inTop + 1;
        if (inH < minIn) continue;
        var fill = 0, sides = 0;
        for (var yy = inTop; yy <= inBot; yy++) {
          fill += rows[yy - y0];
          var l = false, rr = false;
          for (var e = 0; e < 5; e++) { if (label[yy * W + x0 + e] === next) l = true; if (label[yy * W + x1 - e] === next) rr = true; }
          if (l && rr) sides++;
        }
        if (fill > 0.5 * w * inH || sides < 0.7 * inH) continue;
        boxes.push({ x0: x0, y0: a[0], x1: x1, y1: z[1] });
      }
    }
    return boxes;
  }

  /* 요일 칸 하나씩 위에서 아래로 훑는다: 칸 너비만큼 가로로 길게 칠해진 줄이 레슨 칸의 윗변과 아랫변이다.
   * 사진을 줄이거나 압축해 테두리가 흐려져도, 옆 칸과 붙어 보여도 이 방법은 흔들리지 않는다. */
  function scanColumns(img, mask, colX, pitch, yTop, slotPx) {
    var W = img.width, H = img.height, boxes = [];
    var first = Math.ceil((0 - colX) / pitch - 0.5), last = Math.floor((W - colX) / pitch + 0.5);
    for (var k = first; k <= last; k++) {
      var xa = Math.max(0, Math.round(colX + (k - 0.5) * pitch)), xb = Math.min(W - 1, Math.round(colX + (k + 0.5) * pitch) - 1), w = xb - xa + 1;
      if (w < pitch * 0.7) continue;
      var edge = Math.max(3, Math.round(w * 0.14)), bands = [], cur = null, cover = new Float32Array(H);
      for (var y = Math.max(0, Math.floor(yTop)); y < H; y++) {
        var c = 0;
        for (var x = xa, i = y * W + xa; x <= xb; x++, i++) c += mask[i];
        cover[y] = c / w;
        if (cover[y] >= 0.6) { if (cur && y - cur[1] <= 2) cur[1] = y; else { cur = [y, y]; bands.push(cur); } }
      }
      /* 굵게 칠해진 띠는 테두리가 아니라 바탕이다 */
      bands = bands.filter(function (b) { return b[1] - b[0] + 1 <= Math.max(5, slotPx * 0.3); });
      for (var bi = 0; bi + 1 < bands.length; bi++) {
        var a = bands[bi], z = bands[bi + 1], inTop = a[1] + 1, inBot = z[0] - 1, inH = inBot - inTop + 1;
        if (inH < slotPx * 0.55) continue;
        var fill = 0, sides = 0;
        for (var yy = inTop; yy <= inBot; yy++) {
          fill += cover[yy];
          var l = false, r = false;
          for (var e = 0; e < edge; e++) { if (mask[yy * W + xa + e]) l = true; if (mask[yy * W + xb - e]) r = true; }
          if (l && r) sides++;
        }
        if (fill > 0.4 * inH || sides < 0.7 * inH) continue;
        boxes.push({ x0: xa, y0: a[0], x1: xb, y1: z[1], col: k });
      }
    }
    return boxes;
  }

  /* ---------- 글자 읽기 결과 다듬기 ---------- */
  function parseTsv(tsv) {
    var out = [];
    String(tsv || '').split('\n').forEach(function (line) {
      var c = line.split('\t');
      if (c.length < 12 || c[0] !== '5') return;
      var t = c.slice(11).join(' ').trim(), x = Number(c[6]), y = Number(c[7]), w = Number(c[8]), hh = Number(c[9]);
      if (!t || !(w > 0) || !(hh > 0)) return;
      out.push({ t: t, x0: x, y0: y, x1: x + w, y1: y + hh });
    });
    return out;
  }
  function fromWords(list) {
    return (list || []).map(function (w) { return w && w.bbox && w.text ? { t: String(w.text).trim(), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 } : null; })
      .filter(function (w) { return w && w.t; });
  }
  var mod = function (a, m) { return ((a % m) + m) % m; };
  var median = function (list) { var s = list.slice().sort(function (a, b) { return a - b; }); return s.length ? s[(s.length - 1) >> 1] : NaN; };
  var cx = function (w) { return (w.x0 + w.x1) / 2; }, cy = function (w) { return (w.y0 + w.y1) / 2; };

  /* 왼쪽 시간 눈금(9:00, 9:30 …)으로 "세로 위치 → 시각"을 구한다. 오전·오후가 안 적힌 12시간 표기도 받는다. */
  function timeAxis(words, W) {
    var marks = [];
    words.forEach(function (w) {
      var m = /^(\d{1,2})[:;.](\d{2})$/.exec(w.t);
      if (!m || Number(m[1]) > 24 || Number(m[2]) > 59) return;
      marks.push({ x: cx(w), y: cy(w), m: mod(Number(m[1]) * 60 + Number(m[2]), 720), h24: Number(m[1]) > 12 });
    });
    if (marks.length < 3) return null;
    var xmin = Math.min.apply(null, marks.map(function (k) { return k.x; }));
    marks = marks.filter(function (k) { return k.x < xmin + W * 0.05; }).sort(function (a, b) { return a.y - b.y; });
    if (marks.length < 3) return null;
    var slopes = [];
    for (var i = 0; i < marks.length; i++) for (var j = i + 1; j < marks.length; j++) {
      var dt = mod(marks[j].m - marks[i].m, 720), dy = marks[j].y - marks[i].y;
      if (dt > 0 && dy > 2) slopes.push(dy / dt);
    }
    var px = median(slopes); /* 1분에 몇 점인지 */
    if (!(px > 0)) return null;
    /* 눈금마다 "맨 위 눈금 자리의 시각"을 따져서, 가장 많이 맞는 값을 고른다 */
    var ref = marks[0].y, votes = {};
    marks.forEach(function (k) { k.base = mod(k.m - (k.y - ref) / px, 720); var key = Math.round(k.base / 6) % 120; votes[key] = (votes[key] || 0) + 1; });
    var best = Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; })[0] * 6;
    var good = marks.filter(function (k) { var df = Math.abs(mod(k.base - best + 360, 720) - 360); return df <= 9; });
    if (good.length < 3) return null;
    var base = 0;
    good.forEach(function (k) { base += mod(k.base - best + 360, 720) - 360; });
    base = mod(best + base / good.length, 720);
    /* 오전인지 오후인지: 맨 위 눈금이 6시보다 이르면 오후로 본다 (1:00 으로 시작하면 13:00) */
    var t0 = base < 360 ? base + 720 : base;
    if (good.some(function (k) { return k.h24; }) && base < 360) t0 = base + 720;
    return { px: px, slot: 30 * px, top: ref, at: function (y) { return t0 + (y - ref) / px; }, count: good.length };
  }

  /* 위쪽의 날짜(12/14)와 요일 글자로 "가로 위치 → 날짜"를 구한다. */
  function dayAxis(words, boxes, W, firstY, today) {
    var dates = [], dows = [];
    words.forEach(function (w) {
      if (cy(w) > firstY) return;
      var m = /^(\d{1,2})[\/.](\d{1,2})$/.exec(w.t);
      if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31) dates.push({ x: cx(w), mo: Number(m[1]), d: Number(m[2]) });
      var k = w.t.replace(/[()요일\s]/g, '');
      if (k.length === 1 && DOW_CHARS.indexOf(k) >= 0) dows.push({ x: cx(w), dow: DOW_CHARS.indexOf(k) });
    });
    var widths = boxes.map(function (b) { return b.x1 - b.x0; }), pitch = null;
    /* 날짜 두 개 사이의 간격으로 한 칸의 너비를 구한다. 날짜가 하나뿐이면 레슨 칸의 너비로 어림한다. */
    var ty = today.split('-').map(Number);
    var day0 = function (mo, d) {
      var bestT = null;
      [ty[0] - 1, ty[0], ty[0] + 1].forEach(function (y) {
        var t = Date.UTC(y, mo - 1, d), now = Date.UTC(ty[0], ty[1] - 1, ty[2]);
        if (new Date(t).getUTCMonth() !== mo - 1) return;
        if (bestT === null || Math.abs(t - now) < Math.abs(bestT - now)) bestT = t;
      });
      return bestT === null ? null : Math.round(bestT / 86400000);
    };
    dates.forEach(function (k) { k.n = day0(k.mo, k.d); });
    dates = dates.filter(function (k) { return k.n !== null; }).sort(function (a, b) { return a.x - b.x; });
    var ps = [];
    for (var i = 0; i < dates.length; i++) for (var j = i + 1; j < dates.length; j++) {
      var dn = dates[j].n - dates[i].n;
      if (dn > 0 && dn < 14) ps.push((dates[j].x - dates[i].x) / dn);
    }
    dows.sort(function (a, b) { return a.x - b.x; });
    if (!ps.length) for (var a = 0; a < dows.length; a++) for (var b = a + 1; b < dows.length; b++) {
      var dd = mod(dows[b].dow - dows[a].dow, 7);
      if (dd > 0) ps.push((dows[b].x - dows[a].x) / dd);
    }
    pitch = ps.length ? median(ps) : (widths.length ? median(widths) * 1.05 : null);
    if (!(pitch > 8)) return null;
    var out = { pitch: pitch, dated: false, weekly: false };
    if (dates.length) {
      /* 날짜마다 "그 날짜가 가리키는 기준 자리"를 따져 가장 많이 맞는 것을 쓴다 */
      var cand = dates.map(function (k) { return { x: k.x, n: k.n }; }), bestC = null, bestN = 0;
      cand.forEach(function (c) {
        var hit = cand.filter(function (o) { return Math.round((o.x - c.x) / pitch) === o.n - c.n; }).length;
        if (hit > bestN) { bestN = hit; bestC = c; }
      });
      out.dated = true; out.weekly = true; out.sure = bestN >= 2 || dates.length === 1; out.x = bestC.x;
      out.dayAt = function (x) { return bestC.n + Math.round((x - bestC.x) / pitch); };
      out.dowAt = function (x) { return mod(new Date(out.dayAt(x) * 86400000).getUTCDay(), 7); };
      return out;
    }
    if (dows.length) {
      var bestD = null, bestM = 0;
      dows.forEach(function (c) {
        var hit = dows.filter(function (o) { return mod(Math.round((o.x - c.x) / pitch), 7) === mod(o.dow - c.dow, 7); }).length;
        if (hit > bestM) { bestM = hit; bestD = c; }
      });
      out.weekly = true; out.sure = bestM >= 2; out.x = bestD.x;
      out.dowAt = function (x) { return mod(bestD.dow + Math.round((x - bestD.x) / pitch), 7); };
      return out;
    }
    return null;
  }

  /* 칸 안의 글자에서 5층 방 번호를 찾는다. */
  function roomIn(text, rooms) {
    var found = null;
    var look = function (s) {
      var re = /(^|[^0-9])(5[0-9]{2})(?![0-9])/g, m;
      while ((m = re.exec(s))) if (rooms.indexOf(m[2]) >= 0) found = found || m[2];
    };
    look(text);
    if (!found) look(text.replace(/[OoQD]/g, '0').replace(/[lI|!]/g, '1').replace(/[Ss]/g, '5'));
    return found;
  }
  var ymd = function (n) { return new Date(n * 86400000).toISOString().slice(0, 10); };

  /* 그림과 읽은 글자를 받아 레슨 목록을 낸다. 그림 좌표와 글자 좌표는 같은 크기 기준이어야 한다. */
  function analyze(img, words, opts) {
    opts = opts || {};
    var rooms = opts.rooms || [], W = img.width, H = img.height;
    var today = opts.today || new Date().toISOString().slice(0, 10);
    var out = { ok: false, why: '', lessons: [], noRoom: 0, boxes: 0, dated: false, weekly: false, loose: [] };
    var axis = timeAxis(words, W);
    if (!axis) { out.why = 'notimes'; return out; }
    var mask = colorMask(img), firstY = axis.top - axis.slot * 0.4;
    var days = dayAxis(words, findBoxes(img, mask), W, firstY, today);
    if (!days) { out.why = 'nodays'; return out; }
    /* 첫 시간 줄의 칸도 잡히게, 눈금 글자보다 반 칸 남짓 위에서부터 훑는다 */
    var boxes = scanColumns(img, mask, days.x, days.pitch, axis.top - axis.slot * 0.62, axis.slot);
    out.boxes = boxes.length;
    if (!boxes.length) { out.why = 'noboxes'; return out; }
    out.dated = days.dated; out.weekly = days.weekly; out.daysSure = !!days.sure;
    /* 눈금 글자는 제 칸 안에 적혀 있다: 칸의 윗선은 눈금 글자보다 조금 위다. 칸 테두리들이 30분 선에 맞도록 그만큼 민다. */
    var ph = [];
    boxes.forEach(function (b) { ph.push(mod(-axis.at(b.y0), 30), mod(-axis.at(b.y1), 30)); });
    var sx = 0, sy = 0;
    ph.forEach(function (v) { sx += Math.cos(v / 30 * 2 * Math.PI); sy += Math.sin(v / 30 * 2 * Math.PI); });
    var shift = mod(Math.atan2(sy, sx) / (2 * Math.PI) * 30, 30);
    if (shift > 24) shift -= 30;
    var snap = function (t) { return Math.round(t / 30) * 30; };
    var seen = {};
    boxes.sort(function (a, b) { return a.x0 - b.x0 || a.y0 - b.y0; }).forEach(function (b) {
      var inside = words.filter(function (w) { var x = cx(w), y = cy(w); return x >= b.x0 - 2 && x <= b.x1 + 2 && y >= b.y0 - 2 && y <= b.y1 + 2; })
        .sort(function (p, q) { return (Math.abs(cy(p) - cy(q)) > (p.y1 - p.y0) * 0.6 ? cy(p) - cy(q) : p.x0 - q.x0); });
      var text = inside.map(function (w) { return w.t; }).join(' ');
      var room = roomIn(text, rooms);
      var t0 = axis.at(b.y0) + shift, t1 = axis.at(b.y1) + shift, s = snap(t0), e = snap(t1);
      if (e <= s) e = s + 30;
      var sure = Math.abs(t0 - s) <= 9 && Math.abs(t1 - e) <= 9;
      var mid = (b.x0 + b.x1) / 2;
      var item = { room: room, start: s, end: e, sure: sure, dow: days.dowAt(mid), date: days.dated ? ymd(days.dayAt(mid)) : null, box: [b.x0, b.y0, b.x1, b.y1], read: !!inside.length };
      if (!room) { out.noRoom++; out.loose.push(item); return; }
      if (s < 0 || e > 1440) return;
      var key = (item.date || item.dow) + '|' + room + '|' + s + '|' + e;
      if (seen[key]) return;
      seen[key] = true;
      out.lessons.push(item);
    });
    out.lessons.sort(function (a, b) { return (a.date || '').localeCompare(b.date || '') || mod(a.dow + 6, 7) - mod(b.dow + 6, 7) || a.start - b.start || a.room.localeCompare(b.room); });
    out.ok = true;
    return out;
  }

  /* ---------- 브라우저에서: 사진 파일 한 장을 읽는다 ---------- */
  var tessLoading = null;
  function loadTess() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (!tessLoading) tessLoading = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = TESS_URL; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = function () { if (root.Tesseract) res(root.Tesseract); else rej(new Error('notess')); };
      s.onerror = function () { tessLoading = null; rej(new Error('notess')); };
      document.head.appendChild(s);
    });
    return tessLoading;
  }
  function toBitmap(file) {
    if (typeof createImageBitmap === 'function') return createImageBitmap(file).catch(function () { return viaImg(file); });
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); res(im); };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('badimage')); };
      im.src = url;
    });
  }
  function canvasOf(src, w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w, h);
    return c;
  }
  var worker = null;
  function getWorker(onStep) {
    if (worker) return Promise.resolve(worker);
    return loadTess().then(function (T) {
      return T.createWorker(['kor', 'eng'], 1, { logger: function (m) { if (onStep && m && typeof m.progress === 'number') onStep(m.status || '', m.progress); } });
    }).then(function (w) {
      worker = w;
      return w.setParameters({ tessedit_pageseg_mode: '11' }).then(function () { return w; });
    });
  }
  function ocr(w, canvas, scale) {
    return w.recognize(canvas, {}, { text: true, tsv: true }).then(function (r) {
      var data = (r && r.data) || {}, words = parseTsv(data.tsv);
      if (!words.length) words = fromWords(data.words);
      words.forEach(function (k) { k.x0 /= scale; k.y0 /= scale; k.x1 /= scale; k.y1 /= scale; });
      return words;
    });
  }
  /* opts: { rooms: ['501', …], today: 'YYYY-MM-DD' }  onStep(글, 0~1) */
  function readFile(file, opts, onStep) {
    var base, baseScale, img, words;
    return toBitmap(file).then(function (bm) {
      var w0 = bm.width, h0 = bm.height;
      if (!(w0 > 50 && h0 > 50)) throw new Error('badimage');
      baseScale = Math.min(1, 2200 / Math.max(w0, h0));
      var bw = Math.round(w0 * baseScale), bh = Math.round(h0 * baseScale);
      base = canvasOf(bm, bw, bh);
      img = base.getContext('2d').getImageData(0, 0, bw, bh);
      /* 작은 글자가 잘 읽히게 키운 그림으로 글자를 읽는다 */
      var up = Math.max(1, Math.min(3, 2400 / bw));
      var big = up > 1.05 ? canvasOf(bm, Math.round(bw * up), Math.round(bh * up)) : base;
      var s = big.width / bw;
      return getWorker(onStep).then(function (w) { return ocr(w, big, s).then(function (ws) { words = ws; return w; }); });
    }).then(function (w) {
      var res = analyze(img, words, opts);
      /* 방 번호를 못 찾은 칸은 그 칸만 크게 잘라 한 번 더 읽는다 */
      var todo = res.ok ? res.loose.slice(0, 60) : [], i = 0, extra = [];
      var step = function () {
        if (i >= todo.length) return Promise.resolve();
        var b = todo[i++].box, bw = b[2] - b[0] + 1, bh = b[3] - b[1] + 1, k = Math.max(2, Math.min(4, 420 / bw));
        var c = document.createElement('canvas');
        c.width = Math.round(bw * k); c.height = Math.round(bh * k);
        var g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.drawImage(base, b[0] + 3, b[1] + 3, bw - 6, bh - 6, 0, 0, c.width, c.height);
        if (onStep) onStep('칸 다시 읽기', i / todo.length);
        return w.recognize(c, {}, { text: true, tsv: true }).then(function (r) {
          var ws = parseTsv(r && r.data && r.data.tsv);
          ws.forEach(function (q) { q.x0 = b[0] + 3 + q.x0 / k; q.x1 = b[0] + 3 + q.x1 / k; q.y0 = b[1] + 3 + q.y0 / k; q.y1 = b[1] + 3 + q.y1 / k; q.again = true; });
          extra = extra.concat(ws);
        }).catch(function () {}).then(step);
      };
      if (!todo.length || opts.once) return { res: res, words: words };
      return step().then(function () {
        if (!extra.length) return { res: res, words: words };
        var all = words.concat(extra);
        return { res: analyze(img, all, opts), words: all };
      });
    }).then(function (o) {
      o.res.size = [img.width, img.height];
      if (opts.debug) o.res.words = o.words;
      return o.res;
    });
  }
  function done() { var w = worker; worker = null; if (w && w.terminate) return w.terminate().catch(function () {}); return Promise.resolve(); }

  var api = { analyze: analyze, findBoxes: findBoxes, parseTsv: parseTsv, readFile: readFile, done: done, TESS_URL: TESS_URL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ELMU_PHOTO = api;
})(typeof window !== 'undefined' ? window : globalThis);
