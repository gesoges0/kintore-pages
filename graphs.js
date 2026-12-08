// kintore-memo の「グラフ」画面を、data/kintore.json（公開用の集計）から描く。
// 描き方は kintore-memo の public/app.js のグラフをそのまま移したもの。違うのはデータの読み方だけ
(function () {
  'use strict';

  var OTHER_CATEGORY = 'その他';
  var WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
  var CARDIO_FIELDS = [['seconds', '時間', '分', '1'], ['km', '距離', 'km', '0.01'], ['kcal', 'カロリー', 'kcal', '1']];
  var PREF_PREFIX = 'kintore-pages:';

  // ---------- ユーティリティ ----------
  function pad(n) { return String(n).padStart(2, '0'); }

  function dateToStr(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function todayStr() { return dateToStr(new Date()); }

  function parseDate(s) {
    var p = s.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  function shiftDate(s, days) {
    var d = parseDate(s);
    d.setDate(d.getDate() + days);
    return dateToStr(d);
  }

  function formatDate(s) {
    var d = parseDate(s);
    return (d.getMonth() + 1) + '/' + d.getDate() + '（' + WEEKDAYS[d.getDay()] + '）';
  }

  function fmtNum(n) {
    return (Math.round(n * 10) / 10).toLocaleString('ja-JP');
  }

  function spanText(ms) {
    var m = Math.max(0, Math.round(ms / 60000));
    return m >= 60 ? Math.floor(m / 60) + '時間' + (m % 60 ? m % 60 + '分' : '') : m + '分';
  }

  // 「32分15秒」。秒が 0 なら「32分」、1 分未満なら「45秒」
  function durationText(sec) {
    var total = Math.round(sec);
    var m = Math.floor(total / 60);
    var r = total % 60;
    return m && r ? m + '分' + r + '秒' : m ? m + '分' : r + '秒';
  }

  // ---------- データ ----------
  // kintore.json を、グラフが使う形にする（ここで一度だけ形を確かめ、あとは信じる）。
  // state = { generatedAt, parts: [部位名], cardioExercises: [有酸素の種目名], workouts: { 'YYYY-MM-DD': { workoutMs, exercises: [記録], cardio: [有酸素] } } }
  // 記録 = { exercise: 表示名（アダプタ込み）, part: 部位名, bodyweight, sets: [{ weight, reps }] }。自重の記録は weight がいつも null
  function adapt(json) {
    if (!json || json.version !== 1 || !Array.isArray(json.days)) throw new Error('kintore.json の形式が違います');
    var num = function (v) { return typeof v === 'number' && isFinite(v) ? v : null; };
    var workouts = {};
    var cardioExercises = [];
    json.days.forEach(function (d) {
      var cardio = (d.cardio || []).map(function (c) {
        var name = String(c.exercise);
        if (cardioExercises.indexOf(name) < 0) cardioExercises.push(name);
        return { exercise: name, seconds: num(c.seconds), km: num(c.km), kcal: num(c.kcal) };
      });
      workouts[d.date] = {
        workoutMs: num(d.workoutSeconds) === null ? 0 : d.workoutSeconds * 1000,
        exercises: (d.records || []).map(function (r) {
          return {
            exercise: String(r.exercise),
            part: r.part ? String(r.part) : OTHER_CATEGORY,
            bodyweight: !!r.bodyweight,
            sets: (r.sets || []).map(function (s) { return { weight: r.bodyweight ? null : num(s.weight), reps: num(s.reps) }; })
          };
        }),
        cardio: cardio
      };
    });
    return {
      generatedAt: typeof json.generatedAt === 'string' ? json.generatedAt : null,
      parts: Array.isArray(json.parts) ? json.parts.map(String) : [],
      cardioExercises: cardioExercises,
      workouts: workouts
    };
  }

  // 重量×回数の合計。重量のないセット（自重の記録・未入力）は 0
  function calcVolume(rec) {
    return rec.sets.reduce(function (sum, s) {
      return sum + (s.weight || 0) * (s.reps || 0);
    }, 0);
  }

  // 月曜はじまりの週の初日
  function weekStart(date) {
    var d = parseDate(date);
    return shiftDate(date, -((d.getDay() + 6) % 7));
  }

  function graphRangeFor(weeks, today) {
    var end = weekStart(today || todayStr());
    return { weeks: weeks, start: shiftDate(end, -(weeks - 1) * 7), end: shiftDate(end, 6) };
  }

  function periodDates(state, range) {
    return Object.keys(state.workouts).filter(function (d) { return d >= range.start && d <= range.end; }).sort();
  }

  // 期間の要約。トレーニング日数には有酸素だけの日も数える
  function periodSummary(state, dates) {
    var volume = 0;
    var workMs = 0;
    dates.forEach(function (d) {
      workMs += state.workouts[d].workoutMs;
      state.workouts[d].exercises.forEach(function (r) { volume += calcVolume(r); });
    });
    return { days: dates.length, workMs: workMs, volume: volume };
  }

  // 部位ごとのセット数・総ボリューム・週ごとの総ボリューム（有酸素は入れない）
  function partTotals(state, dates, range) {
    var weekIndex = function (d) { return Math.round((parseDate(weekStart(d)) - parseDate(range.start)) / (7 * 864e5)); };
    var parts = Object.create(null);
    var list = [];
    dates.forEach(function (d) {
      state.workouts[d].exercises.forEach(function (r) {
        var part = parts[r.part];
        if (!part) {
          part = parts[r.part] = { name: r.part, sets: 0, volume: 0, weekly: [] };
          for (var i = 0; i < range.weeks; i++) part.weekly.push(0);
          list.push(part);
        }
        var v = calcVolume(r);
        part.sets += r.sets.length;
        part.volume += v;
        part.weekly[weekIndex(d)] += v;
      });
    });
    return list;
  }

  var api = {
    adapt: adapt,
    calcVolume: calcVolume,
    graphRangeFor: graphRangeFor,
    periodDates: periodDates,
    periodSummary: periodSummary,
    partTotals: partTotals
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }

  // ---------- 画面 ----------
  var $ = function (id) { return document.getElementById(id); };
  var state = null;

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // 端末ごとの表示設定。覚えられなくても動く
  function pref(key, fallback) {
    try { return localStorage.getItem(PREF_PREFIX + key) || fallback; } catch (_) { return fallback; }
  }

  function setPref(key, value) {
    try { localStorage.setItem(PREF_PREFIX + key, value); } catch (_) { /* 覚えられなくても動く */ }
  }

  var GRAPH_PERIODS = [['4', '1か月'], ['13', '3か月'], ['26', '半年'], ['52', '1年']];
  var GRAPH_METRICS = [['max', '最大重量'], ['e1rm', '推定1RM'], ['volume', '総重量']];
  // 部位の色は「部位」の並び順で決める（量の順位で塗り直さない）。9 番目以降の部位と部位なしは灰色の「その他」
  var PART_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
  var PART_OTHER_COLOR = '#9aa0ab';
  var CHART = { series: '#2a78d6', series2: '#eb6834', seriesHover: '#5b9be3', grid: '#e8eaee', axis: '#8a909c', ring: '#ffffff' };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var graphPeriod = pref('graph-period', '13');
  var graphMetric = pref('graph-metric', 'max');
  var graphEx = pref('graph-ex', '');
  var dailyTotal = pref('daily-sets-total', '1') === '1';
  var dailyPart = pref('daily-sets-part', '');
  var stackMetric = pref('stack-metric', 'sets');
  var weekMetric = pref('week-metric', 'volume');
  var volumeUnit = pref('volume-unit', 'week');
  var cardioMetric = pref('cardio-metric', 'km');
  var cardioEx = pref('cardio-ex', '');

  function svgEl(tag, attrs) {
    var e = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  // 総ボリュームのグラフの単位。上の期間とは別に、単位ごとに見やすい本数だけ直近をさかのぼる
  var VOLUME_UNITS = {
    day: { name: '毎日', count: 30, note: '直近30日' },
    week: { name: '週ごと', count: 12, note: '直近12週（月〜日）' },
    month: { name: '月ごと', count: 12, note: '直近12か月' }
  };

  // 単位ごとの区切り。古い順に [{ key: 初日, label, longLabel }]
  function volumeBuckets(unit) {
    var today = todayStr();
    var t = parseDate(today);
    var out = [];
    for (var i = VOLUME_UNITS[unit].count - 1; i >= 0; i--) {
      var key;
      var d;
      if (unit === 'day') {
        key = shiftDate(today, -i);
        d = parseDate(key);
        out.push({ key: key, label: (d.getMonth() + 1) + '/' + d.getDate(), longLabel: formatDate(key) });
      } else if (unit === 'week') {
        key = shiftDate(weekStart(today), -i * 7);
        d = parseDate(key);
        out.push({ key: key, label: (d.getMonth() + 1) + '/' + d.getDate(), longLabel: (d.getMonth() + 1) + '/' + d.getDate() + '〜' + shortMonthDay(shiftDate(key, 6)) });
      } else {
        d = new Date(t.getFullYear(), t.getMonth() - i, 1);
        key = dateToStr(d);
        out.push({ key: key, label: (d.getMonth() + 1) + '月', longLabel: d.getFullYear() + '年' + (d.getMonth() + 1) + '月' });
      }
    }
    return out;
  }

  // date が入る区切りの初日
  function volumeBucketKey(unit, date) {
    if (unit === 'day') return date;
    if (unit === 'week') return weekStart(date);
    return date.slice(0, 8) + '01';
  }

  function shortMonthDay(date) {
    var d = parseDate(date);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function graphRange() {
    return graphRangeFor(Number(graphPeriod) || 13);
  }

  // 軸の目盛り：きりのいい刻みで、lo〜hi を count 個前後に分ける
  function niceScale(lo, hi, count) {
    if (!(hi > lo)) { hi = lo + 1; }
    var raw = (hi - lo) / (count || 4);
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var step = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).filter(function (v) { return v >= raw; })[0];
    var min = Math.floor(lo / step) * step;
    var max = Math.ceil(hi / step) * step;
    var ticks = [];
    for (var v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
    return { min: min, max: max, ticks: ticks };
  }

  function axisLabel(v, top) {
    return top >= 10000 ? fmtNum(v / 1000) + 'K' : fmtNum(v);
  }

  // データ端だけ 4px 丸めた縦棒（根元は四角）
  function columnPath(x, y, w, h) {
    var r = Math.min(4, w / 2, h);
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y +
      'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }

  // ツールチップ：値を先に強く、ラベルを後に
  function chartTip(box) {
    var tip = box.querySelector('.chart-tip');
    if (!tip) {
      tip = el('div', 'chart-tip');
      tip.setAttribute('role', 'status');
      tip.hidden = true;
      box.appendChild(tip);
    }
    return {
      // rows: [{ color, text }]。積み上げのように 1 日に値がいくつもあるとき、色つきの行で並べる
      show: function (x, value, label, rows) {
        tip.replaceChildren(el('strong', '', value), el('span', '', label));
        (rows || []).forEach(function (r) {
          var row = el('span', 'tip-row');
          var sw = el('span', 'tip-swatch');
          sw.style.background = r.color;
          row.append(sw, document.createTextNode(r.text));
          tip.appendChild(row);
        });
        tip.hidden = false;
        var w = tip.offsetWidth;
        tip.style.left = Math.max(0, Math.min(box.clientWidth - w, x - w / 2)) + 'px';
      },
      hide: function () { tip.hidden = true; }
    };
  }

  function emptyChart(box, text) {
    box.replaceChildren(el('p', 'chart-empty', text));
  }

  function drawYAxis(svg, scale, y, left, right, top) {
    scale.ticks.forEach(function (t) {
      var ty = y(t);
      svg.appendChild(svgEl('line', { x1: left, x2: right, y1: ty, y2: ty, stroke: CHART.grid, 'stroke-width': 1 }));
      var label = svgEl('text', { x: left - 6, y: ty + 4, 'text-anchor': 'end', class: 'chart-axis' });
      label.textContent = axisLabel(t, top);
      svg.appendChild(label);
    });
  }

  // 縦棒（1 系列）。items: [{ xLabel, value, valueText, label }]。最後の棒だけ値を載せ、ほかはタップで出す
  // opts: { height, max: 目盛りの上限（複数のグラフでそろえるとき）, ticks: 目盛りの数, name: 読み上げ用の名前 }
  function renderColumns(box, items, opts) {
    opts = opts || {};
    box.replaceChildren();
    var W = Math.max(280, box.clientWidth);
    var H = opts.height || 190;
    var m = { l: 44, r: 8, t: 22, b: 24 };
    var scale = niceScale(0, opts.max || Math.max.apply(null, items.map(function (i) { return i.value; })), opts.ticks || 4);
    var y = function (v) { return m.t + (H - m.t - m.b) * (1 - (v - scale.min) / (scale.max - scale.min)); };
    var band = (W - m.l - m.r) / items.length;
    var barW = Math.min(24, Math.max(4, band - 2));
    var svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (opts.name || '週ごとの総ボリューム') + 'の縦棒グラフ' });
    drawYAxis(svg, scale, y, m.l, W - m.r, scale.max);
    var every = Math.ceil(items.length / 6);
    var tip = chartTip(box);
    var bars = [];
    items.forEach(function (it, i) {
      var cx = m.l + band * i + band / 2;
      var bar = null;
      if (it.value > 0) {
        bar = svgEl('path', { d: columnPath(cx - barW / 2, y(it.value), barW, y(0) - y(it.value)), fill: CHART.series });
        svg.appendChild(bar);
      }
      bars.push(bar);
      if (i % every === (items.length - 1) % every) {
        var atEdge = cx + 14 > W - m.r; // 右端の日付が欠けないよう、右寄せにする
        var xl = svgEl('text', { x: atEdge ? W - m.r : cx, y: H - 6, 'text-anchor': atEdge ? 'end' : 'middle', class: 'chart-axis' });
        xl.textContent = it.xLabel;
        svg.appendChild(xl);
      }
      // 当たり判定は帯いっぱい（棒より大きく）
      var hit = svgEl('rect', { x: m.l + band * i, y: m.t, width: band, height: H - m.t - m.b, fill: 'transparent', tabindex: 0 });
      var on = function () {
        bars.forEach(function (b) { if (b) b.setAttribute('fill', CHART.series); });
        if (bar) bar.setAttribute('fill', CHART.seriesHover);
        tip.show(cx, it.valueText, it.label);
      };
      hit.addEventListener('pointerenter', on);
      hit.addEventListener('pointerdown', on);
      hit.addEventListener('focus', on);
      svg.appendChild(hit);
    });
    var last = items[items.length - 1];
    if (last.value > 0) {
      var lx = m.l + band * (items.length - 1) + band / 2;
      var lt = svgEl('text', { x: Math.min(lx, W - m.r - 4), y: y(last.value) - 6, 'text-anchor': lx > W - 40 ? 'end' : 'middle', class: 'chart-value' });
      lt.textContent = axisLabel(last.value, last.value);
      svg.appendChild(lt);
    }
    svg.addEventListener('pointerleave', function () {
      bars.forEach(function (b) { if (b) b.setAttribute('fill', CHART.series); });
      tip.hide();
    });
    box.insertBefore(svg, box.firstChild);
  }

  // 積み上げ折れ線（面）。days = [{ t, date, values: [層ごとの値] }]、layers = [{ name, color }]（下から順）。
  // 層の間は地の色の 1.5px の線で区切る（日が 40 を超えると線が細かくなりすぎるので区切らない）。触れた日の合計と、層ごとの値（0 は省く）を上の層から出す
  function renderStacked(box, days, layers, t0, t1, fmt, name) {
    box.replaceChildren();
    var W = Math.max(280, box.clientWidth);
    var H = 220;
    var m = { l: 44, r: 16, t: 16, b: 24 };
    var tops = days.map(function (d) { var acc = 0; return d.values.map(function (v) { acc += v; return acc; }); });
    var totals = tops.map(function (tp) { return tp[tp.length - 1] || 0; });
    var scale = niceScale(0, Math.max.apply(null, totals), 4);
    var x = function (t) { return m.l + (W - m.l - m.r) * (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)); };
    var y = function (v) { return m.t + (H - m.t - m.b) * (1 - v / scale.max); };
    var svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': name + 'の積み上げ折れ線グラフ' });
    drawYAxis(svg, scale, y, m.l, W - m.r, scale.max);
    [t0, (t0 + t1) / 2, t1].forEach(function (t, i) {
      var xl = svgEl('text', { x: x(t), y: H - 6, 'text-anchor': ['start', 'middle', 'end'][i], class: 'chart-axis' });
      var d = new Date(t);
      xl.textContent = (d.getMonth() + 1) + '/' + d.getDate();
      svg.appendChild(xl);
    });
    // 1 日しかないときは幅 8px の帯にして見えるようにする
    var xs = days.length === 1 ? [x(days[0].t) - 4, x(days[0].t) + 4] : null;
    var px = function (i) { return xs ? xs : [x(days[i].t)]; };
    var gap = days.length > 40 ? {} : { stroke: CHART.ring, 'stroke-width': 1.5, 'stroke-linejoin': 'round' };
    layers.forEach(function (layer, li) {
      var upper = [];
      var lower = [];
      days.forEach(function (d, i) {
        px(i).forEach(function (xx) {
          upper.push(xx + ',' + y(tops[i][li]));
          lower.unshift(xx + ',' + y(li ? tops[i][li - 1] : 0));
        });
      });
      svg.appendChild(svgEl('polygon', Object.assign({ points: upper.concat(lower).join(' '), fill: layer.color }, gap)));
    });
    var cross = svgEl('line', { y1: m.t, y2: H - m.b, stroke: CHART.axis, 'stroke-width': 1, visibility: 'hidden' });
    svg.appendChild(cross);
    var tip = chartTip(box);
    var plot = svgEl('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent', tabindex: 0 });
    var focusIndex = days.length - 1;
    var showAt = function (i) {
      focusIndex = i;
      var d = days[i];
      cross.setAttribute('x1', x(d.t));
      cross.setAttribute('x2', x(d.t));
      cross.setAttribute('visibility', 'visible');
      var rows = [];
      for (var li = layers.length - 1; li >= 0; li--) {
        if (d.values[li]) rows.push({ color: layers[li].color, text: layers[li].name + ' ' + fmt(d.values[li]) });
      }
      tip.show(x(d.t), '合計 ' + fmt(totals[i]), formatDate(d.date), rows);
    };
    var nearest = function (evt) {
      var rect = svg.getBoundingClientRect();
      var pxl = (evt.clientX - rect.left) * (W / rect.width);
      var best = 0;
      days.forEach(function (d, i) { if (Math.abs(x(d.t) - pxl) < Math.abs(x(days[best].t) - pxl)) best = i; });
      showAt(best);
    };
    plot.addEventListener('pointermove', nearest);
    plot.addEventListener('pointerdown', nearest);
    plot.addEventListener('focus', function () { showAt(focusIndex); });
    plot.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') showAt(Math.max(0, focusIndex - 1));
      if (e.key === 'ArrowRight') showAt(Math.min(days.length - 1, focusIndex + 1));
    });
    svg.addEventListener('pointerleave', function () { cross.setAttribute('visibility', 'hidden'); tip.hide(); });
    svg.appendChild(plot);
    var legend = el('div', 'chart-legend');
    layers.forEach(function (layer) {
      var item = el('span', 'legend-item');
      var sw = el('span', 'legend-swatch legend-block');
      sw.style.background = layer.color;
      item.append(sw, document.createTextNode(layer.name));
      legend.appendChild(item);
    });
    box.append(legend, svg);
  }

  // 折れ線。series = [{ name, color, points: [{ t, date, value, valueText, label }] }]。
  // 線が 2 本以上なら凡例と線の端の名前を出し、ツールチップはその日の各線の値を並べる（series.tipText(date) があればそれを使う）。
  // opts.name: 読み上げ用の名前、opts.zero: 縦軸を 0 から始める（回数のような数え上げの値）
  function renderLine(box, series, t0, t1, unit, opts) {
    opts = opts || {};
    box.replaceChildren();
    var multi = series.length > 1;
    var W = Math.max(280, box.clientWidth);
    var H = 200;
    var m = { l: 44, r: 16, t: 24, b: 24 };
    var vals = [];
    series.forEach(function (sr) { sr.points.forEach(function (p) { vals.push(p.value); }); });
    var lo = Math.min.apply(null, vals);
    var hi = Math.max.apply(null, vals);
    var pad = (hi - lo) * 0.15 || Math.max(1, hi * 0.1);
    var scale = niceScale(opts.zero ? 0 : Math.max(0, lo - pad), hi + pad, 4);
    var x = function (t) { return m.l + (W - m.l - m.r) * (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)); };
    var y = function (v) { return m.t + (H - m.t - m.b) * (1 - (v - scale.min) / (scale.max - scale.min)); };
    var svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': (opts.name || '種目の推移') + 'の折れ線グラフ' });
    drawYAxis(svg, scale, y, m.l, W - m.r, scale.max);
    // 横軸：期間の始め・中ほど・終わりの日付
    [t0, (t0 + t1) / 2, t1].forEach(function (t, i) {
      var xl = svgEl('text', { x: x(t), y: H - 6, 'text-anchor': ['start', 'middle', 'end'][i], class: 'chart-axis' });
      var d = new Date(t);
      xl.textContent = (d.getMonth() + 1) + '/' + d.getDate();
      svg.appendChild(xl);
    });
    var cross = svgEl('line', { y1: m.t, y2: H - m.b, stroke: CHART.axis, 'stroke-width': 1, visibility: 'hidden' });
    svg.appendChild(cross);
    var ends = [];
    var drawn = series.map(function (sr) {
      var color = sr.color || CHART.series;
      if (sr.points.length > 1) {
        svg.appendChild(svgEl('polyline', {
          points: sr.points.map(function (p) { return x(p.t) + ',' + y(p.value); }).join(' '),
          fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
        }));
      }
      // 点が多い（半年・1年など）ときは点を描かず線だけにし、ホバー中の点だけ出す
      var dotR = sr.points.length > 40 ? 0 : 4;
      var dots = sr.points.map(function (p) {
        var c = svgEl('circle', { cx: x(p.t), cy: y(p.value), r: dotR, fill: color, stroke: CHART.ring, 'stroke-width': 2 });
        svg.appendChild(c);
        return c;
      });
      var lastP = sr.points[sr.points.length - 1];
      if (lastP) ends.push({ x: x(lastP.t), y: y(lastP.value) - 10, text: (multi ? sr.name + ' ' : '') + (lastP.valueText || fmtNum(lastP.value) + unit) });
      return { dots: dots, r: dotR };
    });
    // 線の端の値：近い 2 つは縦に 14px 離す
    ends.sort(function (a, b) { return a.y - b.y; });
    for (var k = 1; k < ends.length; k++) {
      if (Math.abs(ends[k].x - ends[k - 1].x) < 80 && ends[k].y - ends[k - 1].y < 14) ends[k].y = ends[k - 1].y + 14;
    }
    ends.forEach(function (e) {
      var right = e.x > W - 60;
      var end = svgEl('text', { x: right ? e.x - 8 : e.x + 8, y: Math.max(m.t - 6, e.y), 'text-anchor': right ? 'end' : 'start', class: 'chart-value',
        stroke: CHART.ring, 'stroke-width': 4, 'stroke-linejoin': 'round', 'paint-order': 'stroke' }); // 線と重なっても読めるよう、地の色で縁取る
      end.textContent = e.text;
      svg.appendChild(end);
    });

    // 縦線は、どれかの線に点がある日に吸い付き、その日の各線の値を出す
    var stops = [];
    series.forEach(function (sr) { sr.points.forEach(function (p) { if (stops.indexOf(p.t) < 0) stops.push(p.t); }); });
    stops.sort(function (a, b) { return a - b; });
    var tip = chartTip(box);
    var plot = svgEl('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent', tabindex: 0 });
    var focusIndex = stops.length - 1;
    var showAt = function (i) {
      focusIndex = i;
      var t = stops[i];
      var label = '';
      var texts = [];
      cross.setAttribute('x1', x(t));
      cross.setAttribute('x2', x(t));
      cross.setAttribute('visibility', 'visible');
      series.forEach(function (sr, si) {
        var pi = -1;
        sr.points.forEach(function (p, j) { if (p.t === t) pi = j; });
        drawn[si].dots.forEach(function (d, j) { d.setAttribute('r', j === pi ? 6 : drawn[si].r); });
        var p = sr.points[pi];
        if (p) label = p.label;
        var text = p ? p.valueText : sr.tipText ? sr.tipText(t) : null;
        if (text !== null) texts.push((multi ? sr.name + ' ' : '') + text);
      });
      tip.show(x(t), texts.join(' ・ '), label);
    };
    var nearest = function (evt) {
      var rect = svg.getBoundingClientRect();
      var px = (evt.clientX - rect.left) * (W / rect.width);
      var best = 0;
      stops.forEach(function (t, i) { if (Math.abs(x(t) - px) < Math.abs(x(stops[best]) - px)) best = i; });
      showAt(best);
    };
    plot.addEventListener('pointermove', nearest);
    plot.addEventListener('pointerdown', nearest);
    plot.addEventListener('focus', function () { showAt(focusIndex); });
    plot.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') showAt(Math.max(0, focusIndex - 1));
      if (e.key === 'ArrowRight') showAt(Math.min(stops.length - 1, focusIndex + 1));
    });
    svg.addEventListener('pointerleave', function () {
      cross.setAttribute('visibility', 'hidden');
      drawn.forEach(function (dr) { dr.dots.forEach(function (d) { d.setAttribute('r', dr.r); }); });
      tip.hide();
    });
    svg.appendChild(plot);
    box.insertBefore(svg, box.firstChild);
    if (multi) {
      var legend = el('div', 'chart-legend');
      series.forEach(function (sr) {
        var item = el('span', 'legend-item');
        var sw = el('span', 'legend-swatch');
        sw.style.background = sr.color;
        item.append(sw, document.createTextNode(sr.name));
        legend.appendChild(item);
      });
      box.insertBefore(legend, svg);
    }
  }

  // 多い順の横棒（1 色）。値が 0 の項目は出さない
  function renderHBars(box, items, valueOf, format) {
    var list = items.filter(function (it) { return valueOf(it) > 0; })
      .sort(function (a, b) { return valueOf(b) - valueOf(a); });
    if (!list.length) {
      emptyChart(box, 'この期間の記録はありません');
      return;
    }
    var max = valueOf(list[0]);
    var ul = el('ul', 'hbars');
    list.forEach(function (it) {
      var li = el('li', 'hbar');
      li.appendChild(el('span', 'hbar-label', it.name));
      var track = el('span', 'hbar-track');
      var fill = el('span', 'hbar-fill');
      fill.style.width = Math.max(2, valueOf(it) / max * 100) + '%';
      track.appendChild(fill);
      li.appendChild(track);
      li.appendChild(el('span', 'hbar-value', format(valueOf(it))));
      ul.appendChild(li);
    });
    box.replaceChildren(ul);
  }

  function renderTable(box, head, rows) {
    var table = el('table', 'data-table');
    var tr = el('tr');
    head.forEach(function (h) { tr.appendChild(el('th', '', h)); });
    var thead = el('thead');
    thead.appendChild(tr);
    table.appendChild(thead);
    var tbody = el('tbody');
    rows.forEach(function (r) {
      var row = el('tr');
      r.forEach(function (c) { row.appendChild(el('td', '', c)); });
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    box.replaceChildren(table);
  }

  function renderChips(box, options, current, onPick) {
    box.replaceChildren();
    options.forEach(function (o) {
      var on = o[0] === current;
      var b = el('button', 'chip-btn' + (on ? ' selected' : ''), o[1]);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(on));
      b.addEventListener('click', function () { onPick(o[0]); });
      box.appendChild(b);
    });
  }

  // その日の種目の指標。max: 最大重量、e1rm: 推定 1RM（Epley：重量 ×(1 + 回数/30)）、volume: 総重量
  function recordMetric(rec, metric) {
    if (metric === 'volume') return calcVolume(rec) || null;
    var best = null;
    rec.sets.forEach(function (s) {
      var load = s.weight;
      if (load === null) return;
      var v = metric === 'e1rm' ? (s.reps ? load * (1 + s.reps / 30) : null) : load;
      if (v !== null && (best === null || v > best)) best = v;
    });
    return best;
  }

  function renderGraphs() {
    var range = graphRange();
    var dates = periodDates(state, range);

    renderChips($('graph-periods'), GRAPH_PERIODS, graphPeriod, function (v) {
      graphPeriod = v;
      setPref('graph-period', v);
      renderGraphs();
    });

    // 期間の要約（数字 1 つで伝わるのでグラフにしない）
    var summary = periodSummary(state, dates);
    var kpis = $('graph-kpis');
    kpis.replaceChildren();
    [['トレーニング', summary.days + '日'], ['筋トレ時間', summary.workMs ? spanText(summary.workMs) : '-'], ['総ボリューム', fmtNum(summary.volume) + ' kg'], ['週あたり', fmtNum(summary.days / range.weeks) + '日']].forEach(function (k) {
      var tile = el('div', 'kpi');
      tile.appendChild(el('span', 'kpi-label', k[0]));
      tile.appendChild(el('span', 'kpi-value', k[1]));
      kpis.appendChild(tile);
    });

    // 部位ごとの推移で使う、上の期間の週（月曜はじまり）
    var weeks = [];
    for (var i = 0; i < range.weeks; i++) weeks.push({ start: shiftDate(range.start, i * 7) });
    var weekLabel = function (w) { var d = parseDate(w.start); return (d.getMonth() + 1) + '/' + d.getDate(); };
    // 総ボリュームと筋トレ時間、毎日・週ごと・月ごとを切り替える
    renderChips($('week-metrics'), [['volume', '総ボリューム'], ['time', '筋トレ時間']], weekMetric, function (v) {
      weekMetric = v;
      setPref('week-metric', v);
      renderGraphs();
    });
    if (!VOLUME_UNITS[volumeUnit]) volumeUnit = 'week';
    renderChips($('volume-units'), Object.keys(VOLUME_UNITS).map(function (k) { return [k, VOLUME_UNITS[k].name]; }), volumeUnit, function (v) {
      volumeUnit = v;
      setPref('volume-unit', v);
      renderGraphs();
    });
    var unit = VOLUME_UNITS[volumeUnit];
    var byTime = weekMetric === 'time';
    var buckets = volumeBuckets(volumeUnit).map(function (bk) { return { key: bk.key, label: bk.label, longLabel: bk.longLabel, volume: 0, sets: 0, days: 0, ms: 0 }; });
    var byKey = {};
    buckets.forEach(function (bk) { byKey[bk.key] = bk; });
    var unitDays = 0;
    Object.keys(state.workouts).forEach(function (d) {
      var bk = byKey[volumeBucketKey(volumeUnit, d)];
      if (!bk || d > todayStr()) return;
      unitDays++;
      bk.days++;
      bk.ms += state.workouts[d].workoutMs;
      state.workouts[d].exercises.forEach(function (r) { bk.volume += calcVolume(r); bk.sets += r.sets.length; });
    });
    var title = unit.name + 'の' + (byTime ? '筋トレ時間' : '総ボリューム');
    $('week-title').textContent = title;
    $('week-sub').textContent = (byTime ? '開始〜終了から一時停止を除いた時間の合計（分）' : '重量×回数の合計（kg）') + ' ・ ' + unit.note;
    var hasTime = buckets.some(function (bk) { return bk.ms > 0; });
    var detail = function (bk) { return bk.longLabel + (volumeUnit === 'day' ? '' : ' ・ ' + bk.days + '日') + ' ・ ' + bk.sets + 'セット'; };
    if (!unitDays || (byTime && !hasTime)) {
      emptyChart($('chart-volume'), byTime && unitDays ? 'この期間は筋トレ時間の記録がありません' : 'この期間の記録はありません');
    } else {
      renderColumns($('chart-volume'), buckets.map(function (bk) {
        return byTime
          ? { xLabel: bk.label, value: Math.round(bk.ms / 60000), valueText: bk.ms ? spanText(bk.ms) : '0分', label: detail(bk) }
          : { xLabel: bk.label, value: bk.volume, valueText: fmtNum(bk.volume) + ' kg', label: detail(bk) };
      }), { name: title });
    }
    var head = { day: '日', week: '週', month: '月' }[volumeUnit];
    var rows = buckets.slice().reverse().filter(function (bk) { return volumeUnit !== 'day' || bk.days; });
    renderTable($('table-volume'), volumeUnit === 'day' ? [head, 'セット', '総ボリューム', '筋トレ時間'] : [head, '日数', 'セット', '総ボリューム', '筋トレ時間'], rows.map(function (bk) {
      var cells = [bk.longLabel, bk.days + '日', String(bk.sets), fmtNum(bk.volume) + ' kg', bk.ms ? spanText(bk.ms) : '-'];
      if (volumeUnit === 'day') cells.splice(1, 1);
      return cells;
    }));

    // 毎日のセット数：トレーニングした日だけを点にして結ぶ（休みの日を 0 にするとギザギザになり傾向が読めない）。
    // 合計の線と、部位 1 つの線を出せる（部位は同時に 1 つだけ）。部位の線はその部位をやった日だけを結ぶ
    var daySets = dates.map(function (d) {
      var row = { date: d, t: parseDate(d).getTime(), total: 0, parts: Object.create(null) };
      state.workouts[d].exercises.forEach(function (r) {
        row.total += r.sets.length;
        row.parts[r.part] = (row.parts[r.part] || 0) + r.sets.length;
      });
      return row;
    }).filter(function (row) { return row.total > 0; });
    var partSets = Object.create(null);
    daySets.forEach(function (row) { Object.keys(row.parts).forEach(function (n) { partSets[n] = (partSets[n] || 0) + row.parts[n]; }); });
    var dailyParts = Object.keys(partSets).sort(function (a, b) { return partSets[b] - partSets[a]; });
    var part = dailyParts.indexOf(dailyPart) >= 0 ? dailyPart : '';
    var showTotal = dailyTotal || !part; // 何も選ばれていない状態にはしない
    var dailyChips = $('daily-sets-series');
    dailyChips.replaceChildren();
    var partColor = showTotal ? CHART.series2 : CHART.series;
    var toggleChip = function (text, on, onClick, color) {
      var b = el('button', 'chip-btn' + (on ? ' selected' : ''), text);
      b.type = 'button';
      if (on) {
        var dot = el('span', 'chip-dot');
        dot.style.background = color; // 選んだチップに線の色を付け、どの線かわかるようにする
        b.insertBefore(dot, b.firstChild);
      }
      b.setAttribute('aria-pressed', String(on));
      b.addEventListener('click', onClick);
      dailyChips.appendChild(b);
    };
    toggleChip('合計', showTotal, function () {
      if (showTotal && !part) return; // 最後の 1 本は消さない
      dailyTotal = !showTotal;
      setPref('daily-sets-total', dailyTotal ? '1' : '0');
      renderGraphs();
    }, CHART.series);
    dailyParts.forEach(function (n) {
      toggleChip(n, n === part, function () {
        dailyPart = n === part ? '' : n; // もう一度押すと外す。別の部位を押すと入れ替わる
        if (!dailyPart) dailyTotal = true;
        setPref('daily-sets-part', dailyPart);
        setPref('daily-sets-total', dailyTotal ? '1' : '0');
        renderGraphs();
      }, partColor);
    });
    var setsText = function (n) { return n + 'セット'; };
    var dailySeries = [];
    if (showTotal) {
      dailySeries.push({ name: '合計', color: CHART.series, points: daySets.map(function (row) {
        return { t: row.t, date: row.date, value: row.total, valueText: setsText(row.total), label: formatDate(row.date) };
      }) });
    }
    if (part) {
      var byT = {};
      daySets.forEach(function (row) { byT[row.t] = row; });
      dailySeries.push({ name: part, color: partColor,
        points: daySets.filter(function (row) { return row.parts[part]; }).map(function (row) {
          return { t: row.t, date: row.date, value: row.parts[part], valueText: setsText(row.parts[part]), label: formatDate(row.date) };
        }),
        tipText: function (t) { return setsText(byT[t] && byT[t].parts[part] || 0); } });
    }
    $('daily-sets-sub').textContent = part && !showTotal
      ? part + 'をやった日の、' + part + 'のセット数'
      : part ? 'トレーニングした日のセット数の合計と、' + part + 'をやった日の' + part + 'のセット数' : 'トレーニングした日のセット数の合計';
    if (!daySets.length) {
      emptyChart($('chart-daily-sets'), 'この期間の記録はありません');
    } else {
      renderLine($('chart-daily-sets'), dailySeries, parseDate(range.start).getTime(), parseDate(range.end).getTime(), 'セット', { name: '毎日のセット数', zero: true });
    }
    renderTable($('table-daily-sets'), ['日付'].concat(dailySeries.map(function (sr) { return sr.name; })), daySets.map(function (row) {
      var cells = [formatDate(row.date)];
      if (showTotal) cells.push(setsText(row.total));
      if (part) cells.push(setsText(row.parts[part] || 0));
      return cells;
    }));

    // 毎日の筋トレ時間：開始・終了を記録した日だけを点にして結ぶ
    var dayTimes = dates.map(function (d) {
      return { date: d, t: parseDate(d).getTime(), ms: state.workouts[d].workoutMs };
    }).filter(function (row) { return row.ms > 0; });
    if (!dayTimes.length) {
      emptyChart($('chart-daily-time'), dates.length ? 'この期間は筋トレ時間の記録がありません' : 'この期間の記録はありません');
    } else {
      renderLine($('chart-daily-time'), [{ name: '筋トレ時間', color: CHART.series, points: dayTimes.map(function (row) {
        return { t: row.t, date: row.date, value: Math.round(row.ms / 60000), valueText: spanText(row.ms), label: formatDate(row.date) };
      }) }], parseDate(range.start).getTime(), parseDate(range.end).getTime(), '分', { name: '毎日の筋トレ時間', zero: true });
    }
    var avgMs = dayTimes.length ? dayTimes.reduce(function (n, row) { return n + row.ms; }, 0) / dayTimes.length : 0;
    $('daily-time-sub').textContent = dayTimes.length
      ? '記録した ' + dayTimes.length + '日の筋トレ時間（1日平均 ' + spanText(avgMs) + '）'
      : '開始〜終了から一時停止を除いた時間';
    renderTable($('table-daily-time'), ['日付', '筋トレ時間'], dayTimes.map(function (row) { return [formatDate(row.date), spanText(row.ms)]; }));

    // 部位ごとの積み上げ：セット数か総ボリュームを、トレーニングした日ごとに部位で積む。
    // 層は「部位」の並び順で下から積み、色もその順で決める。期間内に出てこない部位は層にしない
    renderChips($('stack-metrics'), [['sets', 'セット数'], ['volume', '総ボリューム']], stackMetric, function (v) {
      stackMetric = v;
      setPref('stack-metric', v);
      renderGraphs();
    });
    var stackLayers = [];
    var layerIndex = Object.create(null);
    var addLayer = function (key, name, color) { layerIndex[key] = stackLayers.length; stackLayers.push({ key: key, name: name, color: color }); };
    state.parts.forEach(function (name, ci) {
      if (ci < PART_COLORS.length && name !== OTHER_CATEGORY) addLayer(name, name, PART_COLORS[ci]);
    });
    addLayer('', OTHER_CATEGORY, PART_OTHER_COLOR);
    var stackDays = dates.map(function (d) {
      var values = stackLayers.map(function () { return 0; });
      state.workouts[d].exercises.forEach(function (r) {
        var li = layerIndex[r.part] !== undefined ? layerIndex[r.part] : layerIndex[''];
        values[li] += stackMetric === 'volume' ? calcVolume(r) : r.sets.length;
      });
      return { t: parseDate(d).getTime(), date: d, values: values };
    }).filter(function (d) { return d.values.some(function (v) { return v > 0; }); });
    var used = stackLayers.map(function (l, li) { return stackDays.some(function (d) { return d.values[li] > 0; }); });
    var shownLayers = stackLayers.filter(function (l, li) { return used[li]; });
    stackDays.forEach(function (d) { d.values = d.values.filter(function (v, li) { return used[li]; }); });
    var stackFmt = stackMetric === 'volume' ? function (v) { return fmtNum(v) + ' kg'; } : function (v) { return v + 'セット'; };
    $('stack-sub').textContent = stackMetric === 'volume'
      ? 'トレーニングした日ごとの重量×回数の合計（kg）を部位で積み上げ'
      : 'トレーニングした日ごとのセット数を部位で積み上げ';
    if (!stackDays.length) {
      emptyChart($('chart-stack'), stackMetric === 'volume' && dates.length ? 'この期間に重量の記録はありません' : 'この期間の記録はありません');
    } else {
      renderStacked($('chart-stack'), stackDays, shownLayers, parseDate(range.start).getTime(), parseDate(range.end).getTime(), stackFmt,
        '部位ごとの毎日の' + (stackMetric === 'volume' ? '総ボリューム' : 'セット数'));
    }
    renderTable($('table-stack'), ['日付'].concat(shownLayers.map(function (l) { return l.name; }), ['合計']), stackDays.map(function (d) {
      var total = d.values.reduce(function (a, v) { return a + v; }, 0);
      return [formatDate(d.date)].concat(d.values.map(stackFmt), [stackFmt(total)]);
    }));

    // 部位ごとのセット数と総ボリューム（どちらも多い順の横棒。値は棒の先に）
    var partList = partTotals(state, dates, range);
    renderHBars($('chart-parts'), partList, function (pt) { return pt.sets; }, function (v) { return v + 'セット'; });
    renderHBars($('chart-part-volume'), partList, function (pt) { return pt.volume; }, function (v) { return fmtNum(Math.floor(v)) + ' kg'; }); // 端数は切り捨てて出す

    // 部位ごとの総ボリュームの推移：部位ごとの小さな縦棒を、総ボリュームの多い順に縦に並べる。目盛りは全部位で同じ
    var trendParts = partList.filter(function (pt) { return pt.volume > 0; }).sort(function (a, b) { return b.volume - a.volume; });
    var partTrendBox = $('chart-part-trend');
    partTrendBox.replaceChildren();
    if (!trendParts.length) {
      emptyChart(partTrendBox, 'この期間の記録はありません');
    } else {
      var sharedMax = Math.max.apply(null, trendParts.map(function (pt) { return Math.max.apply(null, pt.weekly); }));
      trendParts.forEach(function (pt) {
        var block = el('div', 'multiple');
        var head = el('div', 'multiple-head');
        head.appendChild(el('span', 'multiple-name', pt.name));
        head.appendChild(el('span', 'multiple-total', '計 ' + fmtNum(pt.volume) + ' kg'));
        block.appendChild(head);
        var chart = el('div', 'chart');
        block.appendChild(chart);
        partTrendBox.appendChild(block);
        renderColumns(chart, weeks.map(function (w, wi) {
          return { xLabel: weekLabel(w), value: pt.weekly[wi], valueText: fmtNum(pt.weekly[wi]) + ' kg', label: pt.name + ' ・ ' + weekLabel(w) + 'の週' };
        }), { height: 120, max: sharedMax, ticks: 2, name: pt.name + 'の週ごとの総ボリューム' });
      });
    }

    // 種目の推移。種目×アダプタの組み合わせごと（例：Lat Pulldown（MAG Grip）と Lat Pulldown（Wide Bar）は別）。
    // kintore.json の種目名はアダプタ込みの表示名なので、そのまま組み合わせの名前に使う
    var exDays = Object.create(null);
    dates.forEach(function (d) {
      state.workouts[d].exercises.forEach(function (r) {
        exDays[r.exercise] = (exDays[r.exercise] || 0) + 1;
      });
    });
    var exIds = Object.keys(exDays).sort(function (a, b) { return exDays[b] - exDays[a]; });
    var sel = $('graph-ex');
    sel.replaceChildren();
    exIds.forEach(function (id) {
      var opt = el('option', '', id + '（' + exDays[id] + '日）');
      opt.value = id;
      sel.appendChild(opt);
    });
    if (exIds.indexOf(graphEx) < 0) graphEx = exIds[0] || '';
    sel.value = graphEx;
    sel.disabled = !exIds.length;
    renderChips($('graph-metrics'), GRAPH_METRICS, graphMetric, function (v) {
      graphMetric = v;
      setPref('graph-metric', v);
      renderGraphs();
    });
    var trendBox = $('chart-trend');
    var metricName = GRAPH_METRICS.filter(function (g) { return g[0] === graphMetric; })[0][1];
    var points = [];
    dates.forEach(function (d) {
      var best = null;
      state.workouts[d].exercises.forEach(function (r) {
        if (r.exercise !== graphEx) return;
        var v = recordMetric(r, graphMetric);
        if (v !== null && (best === null || v > best)) best = v;
      });
      if (best !== null) points.push({ t: parseDate(d).getTime(), date: d, value: Math.round(best * 10) / 10, valueText: fmtNum(best) + ' kg', label: formatDate(d) });
    });
    $('trend-sub').textContent = graphMetric === 'e1rm'
      ? '推定1RM = 重量 ×（1 + 回数 ÷ 30）の、その日いちばん大きいセット'
      : graphMetric === 'volume' ? 'その日の重量×回数の合計（kg）' : 'その日のいちばん重いセット（kg）';
    if (!points.length) {
      emptyChart(trendBox, exIds.length ? 'この種目の' + metricName + 'の記録はありません' : 'この期間の記録はありません');
    } else {
      renderLine(trendBox, [{ name: metricName, points: points }], parseDate(range.start).getTime(), parseDate(range.end).getTime(), ' kg');
    }
    renderTable($('table-trend'), ['日付', metricName], points.map(function (pt) { return [formatDate(pt.date), pt.valueText]; }));

    renderCardioGraph(dates, range);
  }

  // 有酸素：種目（ふつうはジョギングだけ）ごとに、日ごとの距離・時間・カロリーの折れ線。筋トレの部位とは別に描く
  function renderCardioGraph(dates, range) {
    var cardioExs = state.cardioExercises;
    var counts = Object.create(null);
    dates.forEach(function (d) {
      state.workouts[d].cardio.forEach(function (c) { counts[c.exercise] = (counts[c.exercise] || 0) + 1; });
    });
    if (cardioExs.indexOf(cardioEx) < 0) {
      var most = cardioExs.slice().sort(function (a, b) { return (counts[b] || 0) - (counts[a] || 0); })[0];
      cardioEx = most || '';
    }
    var ex = cardioEx || null;
    $('cardio-title').textContent = ex || '有酸素';
    var sel = $('cardio-ex');
    sel.replaceChildren();
    cardioExs.forEach(function (name) {
      var opt = el('option', '', name + '（' + (counts[name] || 0) + '日）');
      opt.value = name;
      sel.appendChild(opt);
    });
    sel.value = cardioEx;
    sel.hidden = cardioExs.length < 2; // ジョギングだけなら選ぶものがない
    renderChips($('cardio-metrics'), CARDIO_FIELDS.map(function (f) { return [f[0], f[1]]; }), cardioMetric, function (v) {
      cardioMetric = v;
      setPref('cardio-metric', v);
      renderGraphs();
    });
    var field = CARDIO_FIELDS.filter(function (f) { return f[0] === cardioMetric; })[0] || CARDIO_FIELDS[1];
    var isTime = field[0] === 'seconds';
    var unit = isTime ? '分' : ' ' + field[2]; // 時間は縦軸を分にする
    $('cardio-sub').textContent = 'その日の合計' + field[1] + '（' + field[2] + '）';
    var points = [];
    dates.forEach(function (d) {
      var total = null;
      state.workouts[d].cardio.forEach(function (c) {
        if (c.exercise !== cardioEx || c[field[0]] === null) return;
        total = (total || 0) + c[field[0]];
      });
      if (total !== null) {
        var v = isTime ? total / 60 : total;
        points.push({ t: parseDate(d).getTime(), date: d, value: Math.round(v * 100) / 100, valueText: isTime ? durationText(total) : fmtNum(total) + unit, label: formatDate(d) });
      }
    });
    var box = $('chart-cardio');
    if (!points.length) {
      emptyChart(box, ex ? 'この期間の' + ex + 'の' + field[1] + 'の記録はありません' : '有酸素の種目がありません');
    } else {
      renderLine(box, [{ name: field[1], points: points }], parseDate(range.start).getTime(), parseDate(range.end).getTime(), unit,
        { name: (ex || '有酸素') + 'の毎日の' + field[1], zero: true });
    }
    renderTable($('table-cardio'), ['日付', field[1]], points.map(function (pt) { return [formatDate(pt.date), pt.valueText]; }));
  }

  // 「最終更新 12/9（水） 7:00」
  function renderUpdated() {
    var d = state.generatedAt ? new Date(state.generatedAt) : null;
    var out = $('updated');
    if (!d || isNaN(d.getTime())) {
      out.hidden = true;
      return;
    }
    out.textContent = '最終更新 ' + formatDate(dateToStr(d)) + ' ' + d.getHours() + ':' + pad(d.getMinutes());
    out.hidden = false;
  }

  function showEmpty() {
    $('graph-view').hidden = true;
    $('empty-data').hidden = false;
  }

  $('graph-ex').addEventListener('change', function (e) {
    graphEx = e.target.value;
    setPref('graph-ex', graphEx);
    renderGraphs();
  });
  $('cardio-ex').addEventListener('change', function (e) {
    cardioEx = e.target.value;
    setPref('cardio-ex', cardioEx);
    renderGraphs();
  });
  // 画面の幅が変わったら、グラフを描き直す（SVG の幅を入れ物に合わせているため）
  var graphResizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(graphResizeTimer);
    graphResizeTimer = setTimeout(function () {
      if (state) renderGraphs();
    }, 150);
  });

  fetch('data/kintore.json', { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(adapt)
    .then(function (s) {
      state = s;
      renderUpdated();
      $('graph-view').hidden = false;
      renderGraphs();
    }, function (err) {
      console.warn('kintore.json を読めませんでした', err);
      showEmpty();
    });
})();
