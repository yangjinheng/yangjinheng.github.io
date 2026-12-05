// cucc：连续竞价逐笔回放撮合（ruogu.util.cucc 的 JS 移植）。
//
// 价格优先、时间优先、被动方价格成交；支持用逐笔成交按委托号精确重建订单簿。
// 价格内部统一用「分」。
(function (global) {
  'use strict';

  var BUY = 0;
  var SELL = 1;

  function cents(v) { return Math.floor(v * 100 + 0.5); }
  function yuan(c) { return c / 100; }

  function seek(prices, price) {
    var lo = 0, hi = prices.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (prices[mid] < price) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function Book() {
    this.bids = new Map(); // price -> [rest]
    this.asks = new Map();
    this.bidP = [];        // 升序
    this.askP = [];
    this.rests = new Map(); // id -> rest
  }

  Book.prototype._side = function (s) {
    return s === BUY ? [this.bids, this.bidP] : [this.asks, this.askP];
  };

  Book.prototype.add = function (id, s, price, vol) {
    var pair = this._side(s);
    var levels = pair[0], prices = pair[1];
    if (!levels.has(price)) {
      var i = seek(prices, price);
      prices.splice(i, 0, price);
      levels.set(price, []);
    }
    var r = { id: id, side: s, price: price, left: vol };
    levels.get(price).push(r);
    this.rests.set(id, r);
  };

  Book.prototype.cancel = function (id) {
    var r = this.rests.get(id);
    if (!r) return 0;
    var left = r.left;
    this._remove(r);
    return left;
  };

  Book.prototype.take = function (id, vol) {
    var r = this.rests.get(id);
    if (!r) return 0;
    var n = Math.min(vol, r.left);
    r.left -= n;
    if (r.left === 0) this._remove(r);
    return n;
  };

  Book.prototype._remove = function (r) {
    this.rests.delete(r.id);
    var pair = this._side(r.side);
    var levels = pair[0], prices = pair[1];
    var q = levels.get(r.price);
    if (!q) return;
    var i = q.indexOf(r);
    if (i >= 0) q.splice(i, 1);
    if (q.length > 0) {
      levels.set(r.price, q);
      return;
    }
    levels.delete(r.price);
    var j = seek(prices, r.price);
    if (j < prices.length && prices[j] === r.price) prices.splice(j, 1);
  };

  Book.prototype.best = function (s) {
    var prices = this._side(s)[1];
    if (prices.length === 0) return null;
    return s === BUY ? prices[prices.length - 1] : prices[0];
  };

  Book.prototype.top = function (s) {
    var p = this.best(s);
    if (p === null) return { price: 0, volume: 0 };
    var levels = this._side(s)[0];
    var vol = 0;
    var q = levels.get(p) || [];
    for (var i = 0; i < q.length; i++) vol += q[i].left;
    return { price: yuan(p), volume: vol };
  };

  // 价格档 -> 剩余量（分），供集合竞价定价使用。
  Book.prototype.levels = function (s) {
    var levels = this._side(s)[0];
    var out = new Map();
    levels.forEach(function (q, price) {
      var vol = 0;
      for (var i = 0; i < q.length; i++) vol += q[i].left;
      out.set(price, vol);
    });
    return out;
  };

  // 以 limit 为限价吃对手盘，成交价取被动方价格，返回成交量。
  Book.prototype.consume = function (taker, id, limit, vol, at, fills) {
    var opp = taker === SELL ? BUY : SELL;
    var pair = this._side(opp);
    var levels = pair[0], prices = pair[1];
    var left = vol;
    while (left > 0) {
      var price = this.best(opp);
      if (price === null) break;
      if (taker === BUY && price > limit) break;
      if (taker === SELL && price < limit) break;
      var q = levels.get(price);
      if (!q) { levels.delete(price); continue; }
      while (left > 0 && q.length > 0) {
        var maker = q[0];
        var n = Math.min(left, maker.left);
        maker.left -= n;
        left -= n;
        if (fills) {
          fills.push({
            at: at, taker: id, maker: maker.id, side: taker,
            price: yuan(price), priceCents: price, volume: n
          });
        }
        if (maker.left === 0) {
          q.shift();
          this.rests.delete(maker.id);
        }
      }
      if (q.length > 0) { levels.set(price, q); continue; }
      levels.delete(price);
      var i = seek(prices, price);
      if (i < prices.length && prices[i] === price) prices.splice(i, 1);
    }
    return vol - left;
  };

  // ---- 事件与重建 ----
  // kind: 0 委托、1 成交、2 撤单
  function px(e) {
    return e.priceCents != null ? e.priceCents : cents(e.price);
  }

  function applyTrade(b, e) {
    if (e.bidNo && e.askNo) {
      b.take(e.bidNo, e.volume);
      b.take(e.askNo, e.volume);
      return;
    }
    var p = px(e);
    b.consume(BUY, '', p, e.volume, e.at, null);
    b.consume(SELL, '', p, e.volume, e.at, null);
  }

  function sortEvents(events) {
    events.sort(function (a, b) {
      if (a.at !== b.at) return a.at - b.at;
      if (a.seq !== b.seq) return a.seq - b.seq;
      return a.kind - b.kind;
    });
  }

  function reconstruct(events, until) {
    var b = new Book();
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.at >= until) break;
      if (e.kind === 0) {
        if (e.market) continue;
        b.add(e.ordNo, e.side, px(e), e.volume);
      } else if (e.kind === 1) {
        applyTrade(b, e);
      } else if (e.kind === 2) {
        b.cancel(e.ordNo);
      }
    }
    return b;
  }

  // ---- 撮合 ----
  function collar(b, s, p, up, down) {
    var ref = s === SELL ? BUY : SELL;
    var base = b.best(ref);
    if (base === null) {
      base = b.best(s);
      if (base === null) return { ok: true, bound: 0, base: 0 };
    }
    if (s === BUY) {
      var bound = Math.max(Math.floor((base * 102 + 50) / 100), base + 10);
      if (up > 0) bound = Math.min(bound, up);
      return { ok: p <= bound, bound: bound, base: base };
    }
    var bound2 = Math.min(Math.floor((base * 98 + 50) / 100), base - 10);
    if (down > 0) bound2 = Math.max(bound2, down);
    return { ok: p >= bound2, bound: bound2, base: base };
  }

  function matchTrade(b, e, orders, seen, later, buffered, fills) {
    if (!e.askNo || seen.has(e.askNo)) return;
    if (later.has(e.askNo)) {
      buffered.set(e.askNo, (buffered.get(e.askNo) || 0) + e.volume);
      return;
    }
    var price = cents(e.price);
    for (var i = 0; i < orders.length; i++) {
      var od = orders[i];
      if (od.side !== BUY || cents(od.price) <= price) continue;
      var n = b.take(od.id, e.volume);
      if (n > 0) {
        fills.push({
          at: e.at, taker: e.askNo, maker: od.id, side: SELL,
          price: od.price, priceCents: cents(od.price), volume: n
        });
      }
    }
  }

  function mergeFills(fills) {
    var out = [];
    for (var i = 0; i < fills.length; i++) {
      var f = fills[i];
      var last = out.length ? out[out.length - 1] : null;
      if (last && last.at === f.at && last.taker === f.taker &&
          last.maker === f.maker && last.priceCents === f.priceCents) {
        last.volume += f.volume;
        continue;
      }
      out.push(f);
    }
    return out;
  }

  function match(b, events, orders, opt) {
    opt = opt || {};
    var reports = orders.map(function (od) {
      return {
        id: od.id, side: od.side, price: od.price, volume: od.volume,
        start: od.start, cancelAt: od.cancel,
        filled: 0, canceled: 0, valueCents: 0, value: 0, avg: 0, status: ''
      };
    });
    var byID = new Map();
    reports.forEach(function (r) { byID.set(r.id, r); });

    var start = Infinity;
    orders.forEach(function (od) {
      if (od.volume <= 0 || od.price <= 0 || od.cancel <= od.start) {
        throw new Error('委托 ' + od.id + ' 的价格、数量或时间不合法');
      }
      start = Math.min(start, od.start);
    });
    if (orders.length === 0) start = 0;

    var seen = new Set();
    var later = new Set();
    events.forEach(function (e) {
      if (e.kind !== 0) return;
      if (e.at < start) seen.add(e.ordNo);
      else later.add(e.ordNo);
    });

    var items = [];
    orders.forEach(function (od, i) { items.push({ at: od.start, seq: 0, virtual: true, index: i }); });
    events.forEach(function (e, i) {
      if (e.at < start) return;
      items.push({ at: e.at, seq: e.seq || 0, virtual: false, index: i });
    });
    items.sort(function (a, b) {
      if (a.at !== b.at) return a.at - b.at;
      if (a.virtual !== b.virtual) return a.virtual ? -1 : 1;
      return a.seq - b.seq;
    });

    var fills = [];
    var rejected = new Set();
    var resting = new Set();
    var buffered = new Map();

    items.forEach(function (it) {
      if (!it.virtual) {
        var e = events[it.index];
        if (e.kind === 2) {
          b.cancel(e.ordNo);
        } else if (e.kind === 1) {
          matchTrade(b, e, orders, seen, later, buffered, fills);
        } else {
          var total = e.volume;
          if (buffered.has(e.ordNo)) {
            total += buffered.get(e.ordNo);
            buffered.delete(e.ordNo);
          }
          seen.add(e.ordNo);
          var p = cents(e.price);
          var limit = p;
          if (e.market) limit = e.side === SELL ? 0 : Number.MAX_SAFE_INTEGER;
          var n = b.consume(e.side, e.ordNo, limit, total, e.at, fills);
          if (total > n && !e.market) b.add(e.ordNo, e.side, p, total - n);
        }
        return;
      }
      var od = orders[it.index];
      var pc = cents(od.price);
      if (opt.collar) {
        var c = collar(b, od.side, pc, opt.limitUp || 0, opt.limitDown || 0);
        if (!c.ok) {
          rejected.add(od.id);
          return;
        }
      }
      var got = b.consume(od.side, od.id, pc, od.volume, od.start, fills);
      if (od.volume > got) {
        resting.add(od.id);
        b.add(od.id, od.side, pc, od.volume - got);
      }
    });

    orders.forEach(function (od) {
      if (resting.has(od.id)) byID.get(od.id).canceled = b.cancel(od.id);
    });

    fills.forEach(function (f) {
      var r1 = byID.get(f.taker);
      if (r1) { r1.filled += f.volume; r1.valueCents += f.priceCents * f.volume; }
      var r2 = byID.get(f.maker);
      if (r2) { r2.filled += f.volume; r2.valueCents += f.priceCents * f.volume; }
    });

    reports.forEach(function (r) {
      r.value = yuan(r.valueCents);
      if (r.filled > 0) r.avg = r.value / r.filled;
      if (rejected.has(r.id)) r.status = 'rejected';
      else if (r.filled >= r.volume) r.status = 'filled';
      else if (r.filled > 0) r.status = 'partial';
      else r.status = 'unfilled';
    });

    return { reports: reports, fills: mergeFills(fills) };
  }

  global.Cucc = {
    BUY: BUY, SELL: SELL,
    cents: cents, yuan: yuan,
    Book: Book,
    applyTrade: applyTrade,
    sortEvents: sortEvents,
    reconstruct: reconstruct,
    collar: collar,
    match: match
  };
})(window);
