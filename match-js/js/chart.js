// 分时 / 秒K / 分钟K 图表：数据来自逐笔成交，纯 canvas 绘制，无第三方依赖。
//
// 可见性口径与订单簿一致：只展示「时刻早于当前时间」的成交，
// 唯一例外是 09:25:00 的集合竞价收盘撮合，竞价结束那一刻就可见。
(function (global) {
  'use strict';

  var AM_OPEN = 34200000;   // 09:30
  var AM_CLOSE = 41400000;  // 11:30
  var PM_OPEN = 46800000;   // 13:00
  var PM_CLOSE = 54000000;  // 15:00
  var AUCTION_END = 33900000; // 09:25
  // 与 stock_base.m1 一致：241 根，右闭区间 (T-1分钟, T]，
  // 第 0 根是集合竞价，之后 09:31..11:30、13:01..15:00。
  var MINUTES = 241;
  var SEC_WINDOW = 180;

  var UP = '#f0524f';
  var DOWN = '#2ecc8f';
  var GRID = '#222a36';
  var MUTED = '#8b949e';
  var AVG = '#ffd166';
  var CROSS = '#3a4557';
  var AXIS_W = 92;

  function p2(n) { return n < 10 ? '0' + n : '' + n; }

  function hm(ms) {
    return p2(Math.floor(ms / 3600000)) + ':' + p2(Math.floor(ms / 60000) % 60);
  }

  function hms(ms) {
    return hm(ms) + ':' + p2(Math.floor(ms / 1000) % 60);
  }

  function money(cents) { return (cents / 100).toFixed(2); }

  function vol(v) {
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // 交易时刻 -> 分钟 bar 下标（0..240），与 stock_base.m1 完全对齐：
  //   第 0 根   = 09:25 集合竞价
  //   第 i 根   = [09:30+i-1分钟, 09:30+i分钟)   （13:00 之后同理）
  //   第 240 根 = 15:00 收盘集合竞价
  function minuteIndex(at) {
    if (at <= AUCTION_END) return 0;
    if (at >= PM_CLOSE) return MINUTES - 1;
    if (at < AM_OPEN) return 0;
    if (at < AM_CLOSE) return Math.floor((at - AM_OPEN) / 60000) + 1;
    if (at < PM_OPEN) return 120;
    var i = 120 + Math.floor((at - PM_OPEN) / 60000) + 1;
    return i > MINUTES - 1 ? MINUTES - 1 : i;
  }

  function minuteClock(i) {
    if (i <= 0) return AM_OPEN;
    if (i <= 120) return AM_OPEN + i * 60000;
    return PM_OPEN + (i - 120) * 60000;
  }

  function visible(at, time) {
    if (at < time) return true;
    if (time >= AUCTION_END && at === AUCTION_END) return true;
    if (time >= PM_CLOSE && at === PM_CLOSE) return true;
    return false;
  }

  // ---------------------------------------------------------------- 聚合
  function build(ticks, meta) {
    var tr = [];                 // 成交逐笔 {at, p, v}
    var min = new Array(MINUTES); // 分钟 bar（含累计量，供均价线用）
    var sec = [];
    var secAt = new Map();
    var cumV = 0;
    var cumA = 0;

    for (var i = 0; i < ticks.length; i++) {
      var e = ticks[i];
      if (e.kind !== 1) continue;
      var p = e.priceCents;
      var v = e.volume;
      var mi = minuteIndex(e.at);
      var mb = min[mi];
      if (!mb) {
        mb = {
          i: mi, s: tr.length, e: tr.length,
          o: p, h: p, l: p, c: p, v: 0, amt: 0,
          cv0: cumV, ca0: cumA, cv: 0, ca: 0,
          tFirst: e.at, tLast: e.at
        };
        min[mi] = mb;
      }
      tr.push({ at: e.at, p: p, v: v });
      mb.e = tr.length;
      mb.tLast = e.at;
      if (p > mb.h) mb.h = p;
      if (p < mb.l) mb.l = p;
      mb.c = p;
      mb.v += v;
      mb.amt += p * v;
      cumV += v;
      cumA += p * v;
      mb.cv = cumV;
      mb.ca = cumA;

      var sk = Math.floor(e.at / 1000);
      var sb = secAt.get(sk);
      if (!sb) {
        sb = { t: sk * 1000, o: p, h: p, l: p, c: p, v: 0 };
        secAt.set(sk, sb);
        sec.push(sb);
      }
      if (p > sb.h) sb.h = p;
      if (p < sb.l) sb.l = p;
      sb.c = p;
      sb.v += v;
    }

    // 补齐中间没有成交的分钟（开高低收取上一分钟收盘，量 0），与 stock_base.m1 一致。
    var first = -1;
    var last = -1;
    for (var k = 0; k < MINUTES; k++) {
      if (!min[k]) continue;
      if (first < 0) first = k;
      last = k;
    }
    for (var j = first + 1; j < last; j++) {
      if (min[j]) continue;
      var prev = min[j - 1];
      min[j] = {
        i: j, s: 0, e: 0,
        o: prev.c, h: prev.c, l: prev.c, c: prev.c,
        v: 0, amt: 0, cv: prev.cv, ca: prev.ca,
        tFirst: prev.tLast, tLast: prev.tLast, empty: true
      };
    }

    return { tr: tr, min: min, sec: sec, meta: meta };
  }

  // 取第 i 分钟的 bar；若该分钟还没走完，只统计已发生的成交。
  function minuteBar(data, i, time) {
    var mb = data.min[i];
    if (!mb) return null;
    if (mb.e === mb.s) {
      // 没有成交的分钟：上一笔成交发生后就一直有效
      return visible(mb.tLast, time) ? mb : null;
    }
    if (visible(data.tr[mb.e - 1].at, time)) return mb;

    var o = 0, h = 0, l = 0, c = 0, v = 0, amt = 0, n = 0, tFirst = 0, tLast = 0;
    for (var k = mb.s; k < mb.e; k++) {
      var t = data.tr[k];
      if (!visible(t.at, time)) break;
      if (!n) { o = t.p; h = t.p; l = t.p; tFirst = t.at; }
      if (t.p > h) h = t.p;
      if (t.p < l) l = t.p;
      c = t.p;
      tLast = t.at;
      v += t.v;
      amt += t.p * t.v;
      n++;
    }
    if (!n) return null;
    return {
      i: i, o: o, h: h, l: l, c: c, v: v, amt: amt,
      cv: mb.cv0 + v, ca: mb.ca0 + amt, tFirst: tFirst, tLast: tLast
    };
  }

  // ---------------------------------------------------------------- 模拟成交叠加
  // 用户下单产生的成交不在原始逐笔里，单独聚合并叠加到 bar 上。
  function simBuckets(trades) {
    var min = new Map();
    var sec = new Map();
    for (var i = 0; i < trades.length; i++) {
      var t = trades[i];
      var mi = minuteIndex(t.at);
      var m = min.get(mi);
      if (!m) {
        m = { o: t.p, h: t.p, l: t.p, c: t.p, v: 0, amt: 0, tFirst: t.at, tLast: t.at };
        min.set(mi, m);
      }
      if (t.p > m.h) m.h = t.p;
      if (t.p < m.l) m.l = t.p;
      m.c = t.p;
      m.tLast = t.at;
      m.v += t.v;
      m.amt += t.p * t.v;

      var sk = Math.floor(t.at / 1000);
      var s = sec.get(sk);
      if (!s) {
        s = { t: sk * 1000, o: t.p, h: t.p, l: t.p, c: t.p, v: 0 };
        sec.set(sk, s);
      }
      if (t.p > s.h) s.h = t.p;
      if (t.p < s.l) s.l = t.p;
      s.c = t.p;
      s.v += t.v;
    }

    var cumV = new Float64Array(MINUTES);
    var cumA = new Float64Array(MINUTES);
    var v = 0;
    var a = 0;
    for (var k = 0; k < MINUTES; k++) {
      var b = min.get(k);
      if (b) { v += b.v; a += b.amt; }
      cumV[k] = v;
      cumA[k] = a;
    }
    return { min: min, sec: sec, cumV: cumV, cumA: cumA };
  }

  // 把模拟成交合并进第 i 分钟的 bar，开收按实际先后顺序取。
  function mergeMinute(data, i, time, sim) {
    var real = minuteBar(data, i, time);
    var s = sim ? sim.min.get(i) : null;
    if (!s) return real;
    var cv = (real ? real.cv : 0) + sim.cumV[i];
    var ca = (real ? real.ca : 0) + sim.cumA[i];
    if (!real) return { i: i, o: s.o, h: s.h, l: s.l, c: s.c, v: s.v, cv: cv, ca: ca };
    return {
      i: i,
      o: s.tFirst < real.tFirst ? s.o : real.o,
      h: Math.max(real.h, s.h),
      l: Math.min(real.l, s.l),
      c: s.tLast > real.tLast ? s.c : real.c,
      v: real.v + s.v,
      cv: cv, ca: ca
    };
  }

  // ---------------------------------------------------------------- 图表对象
  function Chart(canvas, legend) {
    this.canvas = canvas;
    this.legend = legend;
    this.ctx = canvas.getContext('2d');
    this.mode = 'line';
    this.data = null;
    this.time = AM_OPEN;
    this.hover = -1;
    this.geom = null;
    this.lastBar = null;
    this.sim = null;

    var self = this;
    function setHover(clientX) {
      var r = canvas.getBoundingClientRect();
      self.hover = clientX - r.left;
      self.draw();
    }

    canvas.addEventListener('mousemove', function (ev) { setHover(ev.clientX); });
    canvas.addEventListener('mouseleave', function () {
      self.hover = -1;
      self.draw();
    });
    canvas.addEventListener('touchstart', function (ev) {
      if (ev.touches.length === 1) setHover(ev.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener('touchmove', function (ev) {
      if (ev.touches.length !== 1) return;
      setHover(ev.touches[0].clientX);
      ev.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchend', function () {
      self.hover = -1;
      self.draw();
    });

    if (global.ResizeObserver) {
      new global.ResizeObserver(function () { self.draw(); }).observe(canvas);
    } else {
      global.addEventListener('resize', function () { self.draw(); });
    }
  }

  Chart.prototype.setData = function (data) {
    this.data = data;
    this.hover = -1;
    this.draw();
  };

  Chart.prototype.setTime = function (t) {
    this.time = t;
    this.draw();
  };

  Chart.prototype.setMode = function (mode) {
    this.mode = mode;
    this.hover = -1;
    this.draw();
  };

  // 模拟成交（用户下单产生的成交），格式 [{at, p, v}]
  Chart.prototype.setSim = function (trades) {
    this.sim = trades && trades.length ? trades : null;
  };

  Chart.prototype.draw = function () {
    var cv = this.canvas;
    var w = cv.clientWidth;
    var h = cv.clientHeight;
    if (!w || !h) return;

    var dpr = global.devicePixelRatio || 1;
    var pw = Math.round(w * dpr);
    var ph = Math.round(h * dpr);
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw;
      cv.height = ph;
    }

    var ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.data) return;

    var g = {
      ctx: ctx, w: w, h: h,
      left: 8, right: w - (w < 520 ? 64 : AXIS_W),
      top: 10, bottom: h - 18
    };
    g.axisW = w - g.right;
    g.narrow = w < 520;
    g.plotW = g.right - g.left;
    g.volH = Math.max(44, Math.round((g.bottom - g.top) * 0.26));
    g.priceBottom = g.bottom - g.volH - 12;

    this.geom = null;
    this.lastBar = null;
    if (this.mode === 'line') this._line(g);
    else this._candles(g);
    this._crosshair(g);
  };

  // ---------------------------------------------------------------- 网格
  Chart.prototype._y = function (g, hi, lo, p) {
    return g.priceBottom - (p - lo) / (hi - lo) * (g.priceBottom - g.top);
  };

  Chart.prototype._grid = function (g, hi, lo, pclose) {
    var ctx = g.ctx;
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var k = 0; k <= 4; k++) {
      var y = Math.round(g.top + (g.priceBottom - g.top) * k / 4) + 0.5;
      ctx.moveTo(g.left, y);
      ctx.lineTo(g.right, y);
    }
    ctx.moveTo(g.left, g.priceBottom + 6.5);
    ctx.lineTo(g.right, g.priceBottom + 6.5);
    ctx.stroke();

    ctx.font = '10px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    var span = hi - lo;
    for (var j = 0; j <= 4; j++) {
      var p = hi - span * j / 4;
      var yy = g.top + (g.priceBottom - g.top) * j / 4;
      var pct = pclose ? (p - pclose) / pclose * 100 : 0;
      ctx.fillStyle = pclose && j !== 2 ? (p >= pclose ? UP : DOWN) : MUTED;
      ctx.fillText(money(p), g.right + 6, yy);
      if (!g.narrow) {
        ctx.fillStyle = MUTED;
        ctx.fillText((pct >= 0 ? '+' : '') + pct.toFixed(2) + '%', g.right + 50, yy);
      }
    }

    if (pclose > lo && pclose < hi) {
      var yp = Math.round(this._y(g, hi, lo, pclose)) + 0.5;
      ctx.strokeStyle = '#4a5468';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(g.left, yp);
      ctx.lineTo(g.right, yp);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };

  Chart.prototype._xLabel = function (g, x, text) {
    var ctx = g.ctx;
    ctx.fillStyle = MUTED;
    ctx.font = '10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    var tw = ctx.measureText(text).width;
    var tx = Math.min(Math.max(x, g.left + tw / 2), g.right - tw / 2);
    ctx.fillText(text, tx, g.bottom + 4);
  };

  Chart.prototype._timeAxis = function (g, slotW, slots) {
    var ctx = g.ctx;
    ctx.strokeStyle = GRID;
    ctx.beginPath();

    if (slots === MINUTES) {
      [60, 120, 180].forEach(function (m) {
        var x = Math.round(g.left + m * slotW) + 0.5;
        ctx.moveTo(x, g.top);
        ctx.lineTo(x, g.bottom);
      });
      ctx.stroke();
      var labels = g.narrow
        ? [[0, '09:30'], [60, '10:30'], [120, '11:30'], [180, '14:00'], [240, '15:00']]
        : [[0, '09:30'], [60, '10:30'], [120, '11:30/13:00'], [180, '14:00'], [240, '15:00']];
      for (var k = 0; k < labels.length; k++) {
        this._xLabel(g, g.left + labels[k][0] * slotW, labels[k][1]);
      }
      return;
    }

    // 盘中早段：横轴只铺到已经走完的部分，否则 K 线全挤在最左边。
    var step = Math.max(1, Math.round(slots / 5));
    for (var s = step; s < slots; s += step) {
      var x2 = Math.round(g.left + s * slotW) + 0.5;
      ctx.moveTo(x2, g.top);
      ctx.lineTo(x2, g.bottom);
    }
    ctx.stroke();
    for (var s2 = 0; s2 < slots; s2 += step) {
      this._xLabel(g, g.left + s2 * slotW, hm(minuteClock(s2)));
    }
  };

  // ---------------------------------------------------------------- 纵轴自适应
  // 一根异常 bar（比如模拟大单打到涨停）会把纵轴拉爆，其余 K 线被压成一条线。
  // 用「相邻值最大跳空」识别异常值：跳空很大、且被隔开的 bar 只占极少数，就按主体范围显示，
  // 超出的 bar 画到边界外并标个小三角。
  function robustRange(highs, lows) {
    var n = highs.length;
    if (n < 8) {
      var h0 = -Infinity;
      var l0 = Infinity;
      for (var i0 = 0; i0 < n; i0++) {
        if (highs[i0] > h0) h0 = highs[i0];
        if (lows[i0] < l0) l0 = lows[i0];
      }
      return { hi: h0, lo: l0, clipped: false };
    }

    var hs = highs.slice().sort(function (a, b) { return a - b; });
    var ls = lows.slice().sort(function (a, b) { return a - b; });
    var hi = hs[n - 1];
    var lo = ls[0];
    var span = hi - lo;
    var limit = Math.max(1, Math.floor(n * 0.1));
    var clipped = false;
    var i;
    var g;
    var idx;

    g = 0;
    idx = -1;
    for (i = 1; i < n; i++) {
      var d = hs[i] - hs[i - 1];
      if (d > g) { g = d; idx = i; }
    }
    if (span > 0 && idx > 0 && g > (span - g) * 3 && n - idx <= limit) {
      hi = hs[idx - 1];
      clipped = true;
    }

    g = 0;
    idx = -1;
    for (i = 1; i < n; i++) {
      var d2 = ls[i] - ls[i - 1];
      if (d2 > g) { g = d2; idx = i; }
    }
    if (span > 0 && idx > 0 && g > (span - g) * 3 && idx <= limit) {
      lo = ls[idx];
      clipped = true;
    }

    return { hi: hi, lo: lo, clipped: clipped };
  }

  function robustDev(devs) {
    var n = devs.length;
    var s = devs.slice().sort(function (a, b) { return a - b; });
    var full = s[n - 1];
    if (n < 8) return { dev: full, clipped: false };
    var span = full - s[0];
    var limit = Math.max(1, Math.floor(n * 0.1));
    var g = 0;
    var idx = -1;
    for (var i = 1; i < n; i++) {
      var d = s[i] - s[i - 1];
      if (d > g) { g = d; idx = i; }
    }
    if (span > 0 && idx > 0 && g > (span - g) * 3 && n - idx <= limit) {
      return { dev: s[idx - 1], clipped: true };
    }
    return { dev: full, clipped: false };
  }

  Chart.prototype._clipMark = function (g, x, y, up) {
    var ctx = g.ctx;
    ctx.fillStyle = AVG;
    ctx.beginPath();
    if (up) {
      ctx.moveTo(x, y - 1);
      ctx.lineTo(x - 4, y + 6);
      ctx.lineTo(x + 4, y + 6);
    } else {
      ctx.moveTo(x, y + 1);
      ctx.lineTo(x - 4, y - 6);
      ctx.lineTo(x + 4, y - 6);
    }
    ctx.closePath();
    ctx.fill();
  };

  // ---------------------------------------------------------------- 分时
  Chart.prototype._line = function (g) {
    var ctx = g.ctx;
    var meta = this.data.meta;
    var pclose = meta.pclose;
    var cur = minuteIndex(this.time);

    var bars = [];
    var upDevs = [];
    var dnDevs = [];
    var vols = [];
    var sim = this.sim ? simBuckets(this.sim) : null;
    for (var i = 0; i <= cur; i++) {
      var b = mergeMinute(this.data, i, this.time, sim);
      if (!b) continue;
      bars.push(b);
      upDevs.push(Math.max(0, b.h - pclose));
      dnDevs.push(Math.max(0, pclose - b.l));
      vols.push(b.v);
    }
    var ru = upDevs.length ? robustDev(upDevs) : { dev: 0, clipped: false };
    var rdn = dnDevs.length ? robustDev(dnDevs) : { dev: 0, clipped: false };
    var upDev = ru.dev;
    var dnDev = rdn.dev;
    if (!upDev && !dnDev) {
      upDev = dnDev = Math.max(1, Math.round(pclose * 0.005));
    }
    upDev = Math.ceil(upDev * 1.08);
    dnDev = Math.ceil(dnDev * 1.08);
    var hi = pclose + upDev;
    var lo = pclose - dnDev;
    var clipped = ru.clipped || rdn.clipped;

    var slots = Math.max(cur + 1, 30);
    if (slots > MINUTES) slots = MINUTES;
    var slotW = g.plotW / slots;
    var self = this;
    function X(i) { return g.left + (i + 0.5) * slotW; }
    function Y(p) { return self._y(g, hi, lo, p); }

    this._grid(g, hi, lo, pclose);
    this._timeAxis(g, slotW, slots);

    if (bars.length === 0) {
      this._legend(null);
      return;
    }

    var up = bars[bars.length - 1].c >= pclose;
    var color = up ? UP : DOWN;

    var grad = ctx.createLinearGradient(0, g.top, 0, g.priceBottom);
    grad.addColorStop(0, up ? 'rgba(240,82,79,0.22)' : 'rgba(46,204,143,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath();
    ctx.moveTo(X(bars[0].i), g.priceBottom);
    for (var a = 0; a < bars.length; a++) ctx.lineTo(X(bars[a].i), Y(bars[a].c));
    ctx.lineTo(X(bars[bars.length - 1].i), g.priceBottom);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    for (var c = 0; c < bars.length; c++) {
      if (c === 0) ctx.moveTo(X(bars[c].i), Y(bars[c].c));
      else ctx.lineTo(X(bars[c].i), Y(bars[c].c));
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    for (var e = 0; e < bars.length; e++) {
      var avg = bars[e].ca / bars[e].cv;
      if (e === 0) ctx.moveTo(X(bars[e].i), Y(avg));
      else ctx.lineTo(X(bars[e].i), Y(avg));
    }
    ctx.strokeStyle = AVG;
    ctx.lineWidth = 1;
    ctx.stroke();

    var volTop = g.priceBottom + 12;
    var vmax = 1;
    for (var v = 0; v < vols.length; v++) if (vols[v] > vmax) vmax = vols[v];
    var bw = Math.max(1, slotW * 0.62);
    for (var f = 0; f < bars.length; f++) {
      var bh = Math.max(1, Math.min(1, bars[f].v / vmax) * (g.bottom - volTop));
      ctx.fillStyle = bars[f].c >= bars[f].o ? UP : DOWN;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(X(bars[f].i) - bw / 2, g.bottom - bh, bw, bh);
      ctx.globalAlpha = 1;
    }

    if (clipped) {
      var tol = (hi - lo) * 0.02;
      for (var m = 0; m < bars.length; m++) {
        if (bars[m].h > hi + tol) this._clipMark(g, X(bars[m].i), g.top, true);
        if (bars[m].l < lo - tol) this._clipMark(g, X(bars[m].i), g.priceBottom, false);
      }
    }

    this.lastBar = bars[bars.length - 1];
    var byPos = new Map();
    for (var z = 0; z < bars.length; z++) byPos.set(bars[z].i, bars[z]);
    this.geom = {
      g: g, bars: bars, slotW: slotW, isSec: false,
      X: X, Y: Y, byPos: byPos, posOf: function (b) { return b.i; }
    };
  };

  // ---------------------------------------------------------------- 秒K / 分钟K
  Chart.prototype._candles = function (g) {
    var ctx = g.ctx;
    var meta = this.data.meta;
    var isSec = this.mode === 'sec';
    var bars = [];
    var slots;
    var slotW;
    var sim = this.sim ? simBuckets(this.sim) : null;

    if (isSec) {
      var src = this.data.sec;
      var n = 0;
      while (n < src.length && visible(src[n].t, this.time)) n++;
      bars = src.slice(Math.max(0, n - SEC_WINDOW), n);
      if (sim && sim.sec.size) {
        var byT = new Map();
        for (var bi = 0; bi < bars.length; bi++) byT.set(bars[bi].t, bars[bi]);
        var cut = this.time;
        sim.sec.forEach(function (s) {
          if (s.t > cut) return;
          var r = byT.get(s.t);
          if (!r) {
            byT.set(s.t, s);
            return;
          }
          // 模拟成交发生在整秒起点，所以开取模拟价、收取该秒真实成交的收盘
          byT.set(s.t, {
            t: s.t, o: s.o,
            h: Math.max(r.h, s.h),
            l: Math.min(r.l, s.l),
            c: r.c,
            v: r.v + s.v
          });
        });
        bars = [];
        byT.forEach(function (b) { bars.push(b); });
        bars.sort(function (a, b) { return a.t - b.t; });
      }
      bars = bars.slice(Math.max(0, bars.length - SEC_WINDOW));
      slots = SEC_WINDOW;
      slotW = g.plotW / slots;
    } else {
      var cur = minuteIndex(this.time);
      slots = Math.max(cur + 1, 30);
      if (slots > MINUTES) slots = MINUTES;
      slotW = g.plotW / slots;
      for (var i = 0; i <= cur; i++) {
        var mb = mergeMinute(this.data, i, this.time, sim);
        if (mb) bars.push(mb);
      }
    }

    var hi = -Infinity;
    var lo = Infinity;
    var vols = [];
    var highs = [];
    var lows = [];
    for (var k = 0; k < bars.length; k++) {
      highs.push(bars[k].h);
      lows.push(bars[k].l);
      vols.push(bars[k].v);
    }
    var vmax = 1;
    for (var v = 0; v < vols.length; v++) if (vols[v] > vmax) vmax = vols[v];
    var rr;
    if (!bars.length) {
      hi = meta.pclose * 1.01;
      lo = meta.pclose * 0.99;
      vmax = 1;
      rr = { clipped: false };
    } else {
      rr = robustRange(highs, lows);
      hi = rr.hi;
      lo = rr.lo;
    }
    var pad = Math.max(1, Math.round((hi - lo) * 0.08));
    hi += pad;
    lo -= pad;

    var self = this;
    function Y(p) { return self._y(g, hi, lo, p); }
    function X(pos) { return g.left + pos * slotW + slotW / 2; }

    this._grid(g, hi, lo, meta.pclose);

    if (isSec) {
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      var step = Math.max(1, Math.round(slots / 6));
      for (var s = 0; s < slots; s += step) {
        var x = Math.round(g.left + s * slotW) + 0.5;
        ctx.moveTo(x, g.top);
        ctx.lineTo(x, g.bottom);
      }
      ctx.stroke();
      for (var s2 = 0; s2 < bars.length; s2 += step) {
        this._xLabel(g, X(s2), hms(bars[s2].t));
      }
    } else {
      this._timeAxis(g, slotW, slots);
    }

    var byPos = new Map();
    var cw = Math.max(1, Math.floor(slotW * 0.68));
    var volTop = g.priceBottom + 12;

    for (var m = 0; m < bars.length; m++) {
      var b = bars[m];
      var pos = isSec ? m : b.i;
      var x = X(pos);
      byPos.set(pos, b);

      var up = b.c >= b.o;
      var col = up ? UP : DOWN;
      var yh = Y(b.h);
      var yl = Y(b.l);
      var yo = Y(b.o);
      var yc = Y(b.c);

      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yh);
      ctx.lineTo(Math.round(x) + 0.5, yl);
      ctx.stroke();

      var top = Math.min(yo, yc);
      var bh = Math.max(1, Math.abs(yc - yo));
      if (cw <= 2) {
        ctx.fillRect(Math.round(x), top, 1, bh);
      } else {
        ctx.fillRect(Math.round(x - cw / 2), top, cw, bh);
      }

      var vh = Math.max(1, Math.min(1, b.v / vmax) * (g.bottom - volTop));
      ctx.globalAlpha = 0.55;
      ctx.fillRect(Math.round(x - cw / 2), g.bottom - vh, cw, vh);
      ctx.globalAlpha = 1;
    }

    if (rr.clipped) {
      var tol2 = (hi - lo) * 0.02;
      for (var q = 0; q < bars.length; q++) {
        var bq = bars[q];
        var xq = X(isSec ? q : bq.i);
        if (bq.h > hi + tol2) this._clipMark(g, xq, g.top, true);
        if (bq.l < lo - tol2) this._clipMark(g, xq, g.priceBottom, false);
      }
    }

    if (bars.length) this.lastBar = bars[bars.length - 1];
    this.geom = {
      g: g, bars: bars, slotW: slotW, isSec: isSec,
      X: X, Y: Y, byPos: byPos,
      posOf: function (b, idx) { return isSec ? idx : b.i; }
    };
  };

  // ---------------------------------------------------------------- 十字光标
  Chart.prototype._crosshair = function (g) {
    var geo = this.geom;
    if (!geo) {
      this._legend(null);
      return;
    }

    var ctx = g.ctx;
    var bar = null;
    if (this.hover >= g.left && this.hover <= g.right) {
      var pos = Math.floor((this.hover - g.left) / geo.slotW);
      bar = geo.byPos.get(pos) || null;
      if (bar) {
        var x = geo.X(geo.posOf(bar, pos));
        var y = geo.Y(bar.c);
        ctx.strokeStyle = CROSS;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, g.top);
        ctx.lineTo(Math.round(x) + 0.5, g.bottom);
        ctx.moveTo(g.left, Math.round(y) + 0.5);
        ctx.lineTo(g.right, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#2a3240';
        ctx.fillRect(g.right, y - 8, g.axisW, 16);
        ctx.fillStyle = '#fff';
        ctx.font = '10px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(money(bar.c), g.right + 6, y);
      }
    }

    this._legend(bar || this.lastBar);
  };

  Chart.prototype._legend = function (bar) {
    if (!this.legend) return;
    if (!bar) {
      this.legend.innerHTML = '<span class="lg-muted">暂无成交</span>';
      return;
    }
    var pclose = this.data.meta.pclose;
    var pct = (bar.c - pclose) / pclose * 100;
    var cls = bar.c >= pclose ? 'up' : 'down';
    var time = this.mode === 'line' ? hm(minuteClock(bar.i)) : hms(bar.t || minuteClock(bar.i));
    var html = '<span class="lg-t">' + time + '</span>';
    if (this.mode === 'line') {
      html += '<span class="lg-k">价</span><span class="lg-v ' + cls + '">' + money(bar.c) + '</span>';
      html += '<span class="lg-k">均</span><span class="lg-v avg">' + money(bar.ca / bar.cv) + '</span>';
    } else {
      html += '<span class="lg-k">开</span><span class="lg-v ' + cls + '">' + money(bar.o) + '</span>';
      html += '<span class="lg-k">高</span><span class="lg-v ' + cls + '">' + money(bar.h) + '</span>';
      html += '<span class="lg-k">低</span><span class="lg-v ' + cls + '">' + money(bar.l) + '</span>';
      html += '<span class="lg-k">收</span><span class="lg-v ' + cls + '">' + money(bar.c) + '</span>';
    }
    html += '<span class="lg-k">涨跌</span><span class="lg-v ' + cls + '">' +
      (pct >= 0 ? '+' : '') + pct.toFixed(2) + '%</span>';
    html += '<span class="lg-k">量</span><span class="lg-v">' + vol(bar.v) + '</span>';
    this.legend.innerHTML = html;
  };

  Chart.build = build;
  Chart.minuteIndex = minuteIndex;
  Chart.AM_OPEN = AM_OPEN;
  Chart.PM_CLOSE = PM_CLOSE;

  global.Chart = Chart;
})(window);
