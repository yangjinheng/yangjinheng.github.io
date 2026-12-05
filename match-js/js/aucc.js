// aucc：集合竞价撮合（ruogu.util.aucc3 的 JS 移植）。
//
// 内部结构与原实现一致：按价格升序的双向链表，头结点价 0、尾哨兵 1e30，
// 初始化时插入昨收结点。每结点保存
//   bid = 价格 >= node.price 的买量累计
//   ask = 价格 <= node.price 的卖量累计
//   best = min(bid, ask)
// 撮合价取 best 最大的结点；并列比较 |bid-ask|，再并列按原实现的遍历/剪枝规则。
(function (global) {
  'use strict';

  var EPS = 1e-5;
  var TAIL_PRICE = 1e30;

  function Node(price) {
    this.price = price;
    this.bid = 0;
    this.ask = 0;
    this.best = 0;
    this.prev = null;
    this.next = null;
  }

  function Aucc(pr) {
    this.pr = pr; // [pclose, ztprice, dtprice]，单位元
    var head = new Node(0.0);
    var tail = new Node(TAIL_PRICE);
    head.next = tail;
    tail.prev = head;
    this.head = head;
    this.tail = tail;
    this._insertBefore(tail, pr[0]);
    this.bestNode = head;
    this.price = 0.0;
    this.vol = 0;
    this.askv2 = 0;
    this.bidv2 = 0;
  }

  Aucc.prototype._insertBefore = function (cur, price) {
    var node = new Node(price);
    var prev = cur.prev;
    node.prev = prev;
    node.next = cur;
    prev.next = node;
    cur.prev = node;
    return node;
  };

  Aucc.prototype._emit = function (best) {
    var price = best.price;
    if (price < 0.0001 || price > 1e9) price = this.pr[0];
    this.bestNode = best;
    this.price = price;
    this.vol = best.best;
    this.askv2 = best.ask - best.best;
    this.bidv2 = best.bid - best.best;
  };

  // ---- 选择撮合结点：对应原实现的四条遍历路径 ----
  Aucc.prototype._fwdMain = function (cur, newBest) {
    var pclose = this.pr[0];
    cur.best = Math.min(cur.bid, cur.ask);
    var cand = cur.next;
    while (cand) {
      cand.best = Math.min(cand.bid, cand.ask);
      if (cand.best > cur.best) {
        cur = cand;
        cand = cand.next;
        continue;
      }
      if (cand.best !== cur.best) {
        this._jump(cur, newBest);
        return;
      }
      var d = Math.abs(cand.bid - cand.ask);
      var db = Math.abs(cur.bid - cur.ask);
      if (d < db) {
        cur = cand;
      } else if (d === db) {
        var prv = cur.prev;
        if (!prv) {
          if (Math.abs(cur.price - pclose) > Math.abs(cand.price - pclose)) cur = cand;
        } else {
          var r8;
          if (cand.price > cur.price) r8 = Math.max(cand.bid, prv.ask);
          else r8 = Math.max(cand.ask, prv.bid);
          if (cur.best >= r8) {
            this._jump(cur, newBest);
            return;
          }
          cur = cand;
        }
      }
      cand = cand.next;
    }
    if (cur.best <= newBest) this._backAe48(cur);
    else this._emit(cur);
  };

  Aucc.prototype._jump = function (cur, newBest) {
    if (cur.best > newBest) this._emit(cur);
    else this._backAe48(cur);
  };

  Aucc.prototype._backAe48 = function (cur) {
    var pclose = this.pr[0];
    cur.best = Math.min(cur.bid, cur.ask);
    var cand = cur.prev;
    while (cand) {
      cand.best = Math.min(cand.bid, cand.ask);
      if (cand.best > cur.best) {
        cur = cand;
        cand = cand.prev;
        continue;
      }
      if (cand.best !== cur.best) {
        this._emit(cur);
        return;
      }
      var d = Math.abs(cand.bid - cand.ask);
      var db = Math.abs(cur.bid - cur.ask);
      if (d < db) {
        cur = cand;
      } else if (d === db) {
        var nxt = cur.next;
        if (!nxt) {
          if (Math.abs(cur.price - pclose) > Math.abs(cand.price - pclose)) cur = cand;
        } else {
          var r8;
          if (cand.price > cur.price) r8 = Math.max(cand.bid, nxt.ask);
          else r8 = Math.max(cand.ask, nxt.bid);
          if (cur.best >= r8) {
            this._emit(cur);
            return;
          }
          cur = cand;
        }
      }
      cand = cand.prev;
    }
    this._emit(cur);
  };

  Aucc.prototype._backMain = function (cur, newBest) {
    var pclose = this.pr[0];
    cur.best = Math.min(cur.bid, cur.ask);
    var cand = cur.prev;
    while (cand) {
      cand.best = Math.min(cand.bid, cand.ask);
      if (cand.best > cur.best) {
        cur = cand;
        cand = cand.prev;
        continue;
      }
      if (cand.best !== cur.best) {
        this._afterBack(cur, newBest);
        return;
      }
      var d = Math.abs(cand.bid - cand.ask);
      var db = Math.abs(cur.bid - cur.ask);
      if (d < db) {
        cur = cand;
      } else if (d === db) {
        var nxt = cur.next;
        if (!nxt) {
          if (Math.abs(cur.price - pclose) > Math.abs(cand.price - pclose)) cur = cand;
        } else {
          var r8;
          if (cand.price > cur.price) r8 = Math.max(cand.bid, nxt.ask);
          else r8 = Math.max(cand.ask, nxt.bid);
          if (cur.best >= r8) {
            this._afterBack(cur, newBest);
            return;
          }
          cur = cand;
        }
      }
      cand = cand.prev;
    }
    this._afterBack(cur, newBest);
  };

  Aucc.prototype._afterBack = function (cur, newBest) {
    this.bestNode = cur;
    if (cur.best > newBest) {
      this._emit(cur);
      return;
    }
    cur.best = Math.min(cur.bid, cur.ask);
    if (cur.next) this._fwdCached(cur);
    else this._emit(cur);
  };

  Aucc.prototype._fwdCached = function (cur) {
    var pclose = this.pr[0];
    cur.best = Math.min(cur.bid, cur.ask);
    var cand = cur.next;
    while (cand) {
      cand.best = Math.min(cand.bid, cand.ask);
      if (cand.best > cur.best) {
        cur = cand;
        cand = cand.next;
        continue;
      }
      if (cand.best !== cur.best) {
        this._emit(cur);
        return;
      }
      var d = Math.abs(cand.bid - cand.ask);
      var db = Math.abs(cur.bid - cur.ask);
      if (d < db) {
        cur = cand;
      } else if (d === db) {
        var prv = cur.prev;
        if (!prv) {
          if (Math.abs(cur.price - pclose) > Math.abs(cand.price - pclose)) cur = cand;
        } else {
          var r8;
          if (cand.price > cur.price) r8 = Math.max(cand.bid, prv.ask);
          else r8 = Math.max(cand.ask, prv.bid);
          if (cur.best >= r8) {
            this._emit(cur);
            return;
          }
          cur = cand;
        }
      }
      cand = cand.next;
    }
    this._emit(cur);
  };

  Aucc.prototype._backCached = function (cur) {
    var pclose = this.pr[0];
    cur.best = Math.min(cur.bid, cur.ask);
    var cand = cur.prev;
    while (cand) {
      cand.best = Math.min(cand.bid, cand.ask);
      if (cand.best > cur.best) {
        cur = cand;
        cand = cand.prev;
        continue;
      }
      if (cand.best !== cur.best) {
        this._emit(cur);
        return;
      }
      var d = Math.abs(cand.bid - cand.ask);
      var db = Math.abs(cur.bid - cur.ask);
      if (d < db) {
        cur = cand;
      } else if (d === db) {
        var nxt = cur.next;
        if (!nxt) {
          if (Math.abs(cur.price - pclose) > Math.abs(cand.price - pclose)) cur = cand;
        } else {
          var r8;
          if (cand.price > cur.price) r8 = Math.max(cand.bid, nxt.ask);
          else r8 = Math.max(cand.ask, nxt.bid);
          if (cur.best >= r8) {
            this._emit(cur);
            return;
          }
          cur = cand;
        }
      }
      cand = cand.prev;
    }
    this._emit(cur);
  };

  // typ: 1=买 2=卖 -1=撤买 -2=撤卖
  Aucc.prototype.calc = function (price, vol, typ) {
    if (price < this.head.price || price > this.tail.price) return this;
    var node, modified, cached, rax;
    if (typ === 1 || typ === -1) {
      var v = typ === 1 ? vol : -vol;
      node = this.head;
      for (;;) {
        if (Math.abs(node.price - price) < EPS) {
          node.bid += v;
          modified = node;
          break;
        }
        if (price <= node.price) {
          var n = this._insertBefore(node, price);
          n.bid = node.bid + v;
          n.ask = n.prev.ask;
          modified = n;
          break;
        }
        node.bid += v;
        node = node.next;
      }
      cached = this.bestNode;
      rax = Math.min(modified.bid, modified.ask);
      if (cached.price - EPS <= price) {
        this._backMain(modified, rax);
      } else if (cached.best > rax) {
        // 提前返回：最优结点不变
      } else {
        cached.best = Math.min(cached.bid, cached.ask);
        if (cached.prev) this._backCached(cached);
        else this._emit(cached);
      }
    } else {
      var w = typ === 2 ? vol : -vol;
      node = this.tail;
      for (;;) {
        if (Math.abs(node.price - price) < EPS) {
          node.ask += w;
          modified = node;
          break;
        }
        if (node.price <= price) {
          var m = this._insertBefore(node.next, price);
          m.ask = node.ask + w;
          m.bid = m.next.bid;
          modified = m;
          break;
        }
        node.ask += w;
        node = node.prev;
      }
      cached = this.bestNode;
      rax = Math.min(modified.bid, modified.ask);
      if (modified.price <= cached.price + EPS) {
        this._fwdMain(modified, rax);
      } else if (cached.best > rax) {
        // 提前返回
      } else {
        cached.best = Math.min(cached.bid, cached.ask);
        if (cached.next) this._fwdCached(cached);
        else this._emit(cached);
      }
    }
    return this;
  };

  // 当前盘口（价格升序），用于展示。
  Aucc.prototype.levels = function () {
    var out = [];
    var n = this.head;
    while (n) {
      out.push({ price: n.price, bid: n.bid, ask: n.ask });
      n = n.next;
    }
    return out;
  };

  global.Aucc = Aucc;
})(window);
