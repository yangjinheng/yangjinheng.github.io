// match-js 界面：逐笔回放 + 下单模拟。
(function () {
  'use strict';

  var AUCTION_START = 33300000;    // 09:15:00
  var AUCTION_END = 33900000;      // 09:25:00
  var CONTINUOUS_START = 34200000; // 09:30:00
  var DAY_END = 54000000;          // 15:00:00
  var LEVELS = 8;
  var NARROW = window.matchMedia ? window.matchMedia('(max-width: 860px)') : null;

  var STOCKS = [
    { code: '600519', name: '贵州茅台' },
    { code: '001259', name: '利仁科技' }
  ];

  var state = {
    code: null, meta: null, ticks: [],
    time: AUCTION_START,
    book: null, bookIdx: 0, bookTime: 0,
    auction: null, auctionIdx: 0, auctionTime: 0,
    auctionLevels: null, auctionOrders: null,
    lastTrade: 0, simLast: false,
    userOrders: [], simTrades: [], eaten: null,
    seq: 0,
    playing: false, speed: 60, lastFrame: 0
  };

  var chart = null;

  function $(id) { return document.getElementById(id); }

  function fmtPrice(cents) { return (cents / 100).toFixed(2); }

  function fmtVol(v) {
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function fmtMoney(v) {
    var s = v.toFixed(2);
    var dot = s.indexOf('.');
    return s.slice(0, dot).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + s.slice(dot);
  }

  // 委托金额 = 价格 × 数量
  function updateAmount() {
    var el = $('amount');
    if (!el) return;
    var price = parseFloat($('price').value);
    var vol = parseInt($('volume').value, 10);
    if (!(price > 0) || !(vol > 0)) {
      el.innerHTML = '--';
      return;
    }
    var v = price * vol;
    var html = fmtMoney(v) + '<span class="unit">元</span>';
    if (v >= 1e8) html += '<span class="big">≈ ' + (v / 1e8).toFixed(2) + ' 亿</span>';
    else if (v >= 1e4) html += '<span class="big">≈ ' + (v / 1e4).toFixed(2) + ' 万</span>';
    el.innerHTML = html;
  }

  // 窄屏省掉标的名称，只留昨收
  function metaText() {
    var m = state.meta;
    if (!m) return '';
    var head = (NARROW && NARROW.matches) ? '昨收 ' : m.name + ' ' + m.code + ' · 昨收 ';
    return head + fmtPrice(m.pclose);
  }

  function fmtTime(ms) {
    var h = Math.floor(ms / 3600000);
    var m = Math.floor(ms / 60000) % 60;
    var s = Math.floor(ms / 1000) % 60;
    var msec = ms % 1000;
    var base = pad(h) + ':' + pad(m) + ':' + pad(s);
    // 手机顶栏放不下毫秒
    if (NARROW && NARROW.matches) return base;
    return base + '.' + ('00' + msec).slice(-3);
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  // ------------------------------------------------------------------
  // 数据加载与回放
  // ------------------------------------------------------------------
  // 优先用 data/zb-<code>.csv 的原始逐笔（需要 http 服务）；
  // file:// 下 fetch 会被浏览器拦住，自动退回 js/data/*.js 里的内联数据。
  var loadToken = 0;

  // 切换股票的轻量反馈：手机上点按是否生效一目了然
  var toastTimer = 0;
  function toast(msg) {
    var el = $('switchToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1600);
  }

  function stockName(code) {
    for (var i = 0; i < STOCKS.length; i++) {
      if (STOCKS[i].code === code) return STOCKS[i].name;
    }
    return code;
  }

  // 600519 逐笔约 4.6MB，部分手机无法一次加载：拆成 4 块（每块约 1.1MB，见 tools/split_data.js），
  // 首块到达即可回放，其余分块在后台按序续传、追加进回放数据。
  var DATA_V = '23';
  var DATA_CHUNKS = { '600519': [1, 2, 3] };  // 首块在 600519.js 内
  var dataLoading = {};

  function loadScript(src) {
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(true); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }

  function loadStockData(code) {
    if (window.loadZB(code)) return Promise.resolve(true);
    if (dataLoading[code]) return dataLoading[code];
    dataLoading[code] = loadScript('js/data/' + code + '.js?v=' + DATA_V).then(function (ok) {
      if (!ok || !window.loadZB(code)) { delete dataLoading[code]; return false; }
      loadRemainingChunks(code);
      return true;
    });
    return dataLoading[code];
  }

  // 后台按序续传分块；失败重试一次，仍失败则停止（已加载部分可正常回放）
  function loadRemainingChunks(code) {
    var rest = DATA_CHUNKS[code];
    if (!rest || !rest.length) return;
    var idx = rest[0];
    var src = 'js/data/' + code + '-' + idx + '.js?v=' + DATA_V;
    loadScript(src).then(function (ok) {
      if (!ok) {
        return loadScript(src).then(function (ok2) {
          if (!ok2) return;
          rest.shift();
          appendChunk(code, idx);
          loadRemainingChunks(code);
        });
      }
      rest.shift();
      appendChunk(code, idx);
      loadRemainingChunks(code);
    });
  }

  function appendChunk(code, idx) {
    var chunk = window.ZB_CHUNKS && window.ZB_CHUNKS[code + '-' + idx];
    if (!chunk || !chunk.length) return;
    var meta = window.ZB[code];
    if (!meta) return;
    meta.rows = meta.rows.concat(chunk);
    meta.ticks = null;  // 失效缓存，重建逐笔
    window.loadZB(code);
    if (state.code === code) {
      state.meta = meta;
      state.ticks = meta.ticks;
      if (chart) chart.setData(window.Chart.build(state.ticks, state.meta));
    }
  }

  function selectStock(code) {
    var meta = window.loadZB(code);
    if (!meta) {
      var loadTok = ++loadToken;
      toast('v23 · ' + stockName(code) + ' 数据加载中…');
      loadStockData(code).then(function (ok) {
        if (loadTok !== loadToken) return;
        if (ok) { selectStock(code); return; }
        if (!state.code) {
          // 首屏默认股票加载失败：回退到已就绪的股票
          var fallback = null;
          for (var i = 0; i < STOCKS.length; i++) {
            if (STOCKS[i].code !== code && window.loadZB(STOCKS[i].code)) { fallback = STOCKS[i]; break; }
          }
          if (fallback) {
            selectStock(fallback.code);
            toast(stockName(code) + ' 数据加载失败，已切换到' + fallback.name);
            return;
          }
        }
        toast(stockName(code) + ' 数据加载失败（v23），请检查网络后重试');
      });
      return;
    }
    var token = ++loadToken;
    document.querySelectorAll('#stocks button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.code === code);
    });
    // 先用内联数据立即切换，不等网络；CSV 到货后再无感升级。
    applyStock(code, meta);
    toast(meta.name + ' · 回放已重置');
    var ready = window.loadZBCsv ? window.loadZBCsv(code) : Promise.resolve(null);
    ready.then(function (ticks) {
      if (token !== loadToken || !ticks || !ticks.length) return;
      meta.ticks = ticks;
      console.info('[match-js] ' + code + ' 逐笔来自 data/zb-' + code + '.csv（原始 CSV，' + ticks.length + ' 笔）');
      applyStock(code, meta);
    });
  }

  function applyStock(code, meta) {
    state.code = code;
    state.meta = meta;
    state.ticks = meta.ticks;
    state.time = AUCTION_START;
    state.book = null;
    state.bookIdx = 0;
    state.bookTime = 0;
    state.auction = null;
    state.auctionIdx = 0;
    state.auctionTime = 0;
    state.lastTrade = 0;
    state.simLast = false;
    state.userOrders = [];
    state.simTrades = [];
    state.eaten = new Set();
    state.seq = 0;

    document.querySelectorAll('#stocks button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.code === code);
    });
    $('slider').min = AUCTION_START;
    $('slider').max = DAY_END;
    $('slider').step = 1000;

    if (chart) chart.setData(window.Chart.build(state.ticks, state.meta));
    setTime(AUCTION_START);
    syncPriceInput(true);
    updateAmount();
    showResult('');
  }

  function auctionUntil(t) { return Math.min(t, AUCTION_END); }

  function ensureAuction(t) {
    var until = auctionUntil(t);
    if (!state.auction || until < state.auctionTime) {
      state.auction = new window.Aucc([
        state.meta.pclose / 100, state.meta.zt / 100, state.meta.dt / 100
      ]);
      state.auctionLevels = new Map();
      state.auctionOrders = new Map();
      state.auctionIdx = 0;
      state.auctionTime = 0;
      state.userOrders = [];
      state.simTrades = [];
      state.eaten = new Set();
    }
    var ticks = state.ticks;
    while (state.auctionIdx < ticks.length && ticks[state.auctionIdx].at < until) {
      applyAuctionTick(ticks[state.auctionIdx]);
      state.auctionIdx++;
    }
    state.auctionTime = until;
  }

  function applyAuctionTick(e) {
    var meta = state.meta;
    if (e.kind === 0) {
      var price = e.market ? (e.side === 0 ? meta.zt : meta.dt) : e.priceCents;
      state.auction.calc(price / 100, e.volume, e.side === 0 ? 1 : 2);
      state.auctionOrders.set(e.ordNo, { price: price, side: e.side });
      addAuctionLevel(price, e.side, e.volume);
    } else if (e.kind === 2) {
      var od = state.auctionOrders.get(e.ordNo);
      if (!od) return;
      state.auction.calc(od.price / 100, e.volume, od.side === 0 ? -1 : -2);
      addAuctionLevel(od.price, od.side, -e.volume);
    }
  }

  function addAuctionLevel(priceCents, side, delta) {
    var lv = state.auctionLevels.get(priceCents);
    if (!lv) {
      lv = { bid: 0, ask: 0 };
      state.auctionLevels.set(priceCents, lv);
    }
    if (side === 0) lv.bid += delta;
    else lv.ask += delta;
  }

  function ensureBook(t) {
    if (!state.book || t < state.bookTime) {
      state.book = new window.Cucc.Book();
      state.bookIdx = 0;
      state.bookTime = 0;
      state.lastTrade = 0;
      state.simLast = false;
      state.userOrders = [];
      state.simTrades = [];
      state.eaten = new Set();
    }
    // 严格早于 t 的事件才回放（与 Go 版 cucc 重建口径一致），
    // 但 09:25:00 的集合竞价收盘撮合、15:00:00 的收盘集合竞价撮合
    // 在那一瞬间就已完成，需要算进来，否则盘口会短暂交叉。
    var ticks = state.ticks;
    while (state.bookIdx < ticks.length) {
      var at = ticks[state.bookIdx].at;
      if (at >= t && at !== AUCTION_END && at !== DAY_END) break;
      applyBookTick(ticks[state.bookIdx]);
      state.bookIdx++;
    }
    state.bookTime = t;
  }

  function applyBookTick(e) {
    var book = state.book;
    if (e.kind === 0) {
      if (e.market) return;
      // 后到的真实委托先跟用户的模拟挂单撮合，避免出现交叉盘口。
      var left = crossUserOrders(e);
      if (left > 0) book.add(e.ordNo, e.side, e.priceCents, left);
    } else if (e.kind === 1) {
      // 对手方已被模拟单吃掉的那笔成交不会发生，整笔跳过。
      if (state.eaten.has(e.bidNo) || state.eaten.has(e.askNo)) return;
      window.Cucc.applyTrade(book, e);
      state.lastTrade = e.priceCents;
      state.simLast = false;
    } else if (e.kind === 2) {
      book.cancel(e.ordNo);
    }
  }

  // 模拟挂单是被动方，成交价取模拟单价；返回真实委托剩余未成交的量。
  function crossUserOrders(e) {
    var book = state.book;
    var vol = e.volume;
    var list = state.userOrders;
    for (var i = 0; i < list.length && vol > 0; i++) {
      var o = list[i];
      if (o.phase !== 'cont' || !o.id) continue;
      var rest = book.rests.get(o.id);
      if (!rest || rest.left <= 0) continue;
      if ((o.side === 'B' && e.side === 0) || (o.side === 'S' && e.side === 1)) continue;
      if (o.side === 'B' ? e.priceCents > o.price : e.priceCents < o.price) continue;

      var n = Math.min(vol, rest.left);
      book.take(o.id, n);
      vol -= n;
      o.filled += n;
      o.rest = rest.left;
      state.simTrades.push({ at: e.at, p: o.price, v: n });
      state.lastTrade = o.price;
      state.simLast = true;
    }
    if (vol === 0) state.eaten.add(e.ordNo);
    return vol;
  }

  function setTime(t) {
    t = Math.max(AUCTION_START, Math.min(DAY_END, t));
    state.time = t;
    $('slider').value = t;
    $('clock').textContent = fmtTime(t);

    var phase = t < AUCTION_END ? 'auction' : (t < CONTINUOUS_START ? 'frozen' : 'continuous');
    var phaseEl = $('phase');
    phaseEl.className = 'phase ' + (phase === 'frozen' ? '' : phase);
    phaseEl.textContent = phase === 'auction' ? '集合竞价'
      : phase === 'frozen' ? '竞价结束' : '连续竞价';

    if (t < AUCTION_END) {
      ensureAuction(t);
    } else {
      ensureAuction(AUCTION_END);
      ensureBook(t);
    }
    render();
  }

  // ------------------------------------------------------------------
  // 渲染
  // ------------------------------------------------------------------
  function render() {
    var t = state.time;
    var bookEl = $('book');
    bookEl.innerHTML = '';
    var lastEl = $('lastPrice');
    var noteEl = $('quoteNote');

    if (t < AUCTION_END) {
      renderAuction(bookEl);
      var p = state.auction.price;
      lastEl.textContent = p ? fmtPrice(p * 100) : '--';
      lastEl.className = '';
      noteEl.textContent = '虚拟撮合价 ' + fmtPrice(p * 100) + ' × ' + fmtVol(state.auction.vol);
    } else {
      renderLob(bookEl);
      var last = state.lastTrade;
      lastEl.textContent = last ? fmtPrice(last) : '--';
      lastEl.className = !last ? '' : (last >= state.meta.pclose ? 'up' : 'down');
      noteEl.textContent = last ? (state.simLast ? '模拟成交' : '最新成交') : '暂无成交';
    }
    $('timeMeta').textContent = metaText();
    $('limitHint').textContent = state.meta
      ? '涨停 ' + fmtPrice(state.meta.zt) + ' · 跌停 ' + fmtPrice(state.meta.dt)
      : '';
    renderMyOrders();
    syncPriceInput(false);
    updateAmount();
    if (chart) {
      chart.setSim(state.simTrades);
      chart.setTime(state.time);
    }
  }

  function renderMyOrders() {
    var el = $('myOrders');
    var list = state.userOrders;
    if (list.length === 0) {
      el.innerHTML = '<div class="empty">暂无模拟委托</div>';
      return;
    }
    var html = '';
    for (var i = list.length - 1; i >= 0; i--) {
      var o = list[i];
      var cls = o.side === 'B' ? 'buy' : 'sell';
      var html2;
      if (o.phase === 'auction') {
        html2 = '<span class="tag">竞价</span>挂单中';
      } else if (o.filled >= o.volume) {
        html2 = '<span class="tag ok">全部成交</span>';
      } else if (o.filled > 0) {
        html2 = '<span class="tag ok">成交 ' + fmtVol(o.filled) + '</span>剩 ' + fmtVol(o.rest);
      } else {
        html2 = '<span class="tag">挂单</span>剩 ' + fmtVol(o.rest);
      }
      html += '<div class="order-item ' + cls + '">' +
        '<span class="dir">' + (o.side === 'B' ? '买' : '卖') + '</span>' +
        '<span class="px">' + fmtPrice(o.price) + '</span>' +
        '<span class="qt">' + fmtVol(o.volume) + '</span>' +
        '<span class="st">' + html2 + '</span>' +
        '</div>';
    }
    el.innerHTML = html;
  }

  function row(cls, cells) {
    var div = document.createElement('div');
    div.className = 'book-row ' + cls;
    div.innerHTML = '<span class="price">' + cells[0] + '</span>' +
      '<span class="vol">' + cells[1] + '</span>' +
      '<span class="cum">' + cells[2] + '</span>';
    return div;
  }

  function headRow() {
    var div = document.createElement('div');
    div.className = 'book-row head';
    div.innerHTML = '<span class="price">价格</span><span class="vol">数量</span><span class="cum">累计</span>';
    return div;
  }

  function renderAuction(el) {
    var levels = state.auctionLevels;
    var bids = [];
    var asks = [];
    levels.forEach(function (lv, price) {
      if (lv.bid > 0) bids.push({ price: price, vol: lv.bid });
      if (lv.ask > 0) asks.push({ price: price, vol: lv.ask });
    });
    bids.sort(function (a, b) { return b.price - a.price; });
    asks.sort(function (a, b) { return a.price - b.price; });

    el.appendChild(headRow());

    var shownAsks = asks.slice(0, LEVELS).reverse();
    var cum = 0;
    shownAsks.forEach(function (a) { cum += a.vol; });
    shownAsks.forEach(function (a) {
      el.appendChild(row('ask' + (isMineAuction(a.price, 1) ? ' mine' : ''),
        [fmtPrice(a.price), fmtVol(a.vol), fmtVol(cum)]));
      cum -= a.vol;
    });

    var mid = document.createElement('div');
    mid.className = 'book-row spread';
    mid.textContent = '虚拟撮合价 ' + fmtPrice(state.auction.price * 100) +
      ' · 撮合量 ' + fmtVol(state.auction.vol);
    el.appendChild(mid);

    cum = 0;
    bids.slice(0, LEVELS).forEach(function (b) {
      cum += b.vol;
      el.appendChild(row('bid' + (isMineAuction(b.price, 0) ? ' mine' : ''),
        [fmtPrice(b.price), fmtVol(b.vol), fmtVol(cum)]));
    });
  }

  function isMineAuction(priceCents, sideNum) {
    for (var i = 0; i < state.userOrders.length; i++) {
      var o = state.userOrders[i];
      if (o.phase !== 'auction') continue;
      if (o.price === priceCents && (o.side === 'B' ? 0 : 1) === sideNum) return true;
    }
    return false;
  }

  function renderLob(el) {
    var book = state.book;
    var asks = book.askP.slice(0, LEVELS);
    var bids = book.bidP.slice(-LEVELS).reverse();

    el.appendChild(headRow());

    var cum = 0;
    var askRows = asks.slice().reverse();
    askRows.forEach(function (p) { cum += levelVol(book.asks, p); });
    askRows.forEach(function (p) {
      var v = levelVol(book.asks, p);
      el.appendChild(row('ask' + (isMine(book.asks, p) ? ' mine' : ''),
        [fmtPrice(p), fmtVol(v), fmtVol(cum)]));
      cum -= v;
    });

    var mid = document.createElement('div');
    mid.className = 'book-row spread';
    var bid1 = book.best(window.Cucc.BUY);
    var ask1 = book.best(window.Cucc.SELL);
    mid.textContent = '买一 ' + (bid1 === null ? '--' : fmtPrice(bid1)) +
      '  /  卖一 ' + (ask1 === null ? '--' : fmtPrice(ask1));
    el.appendChild(mid);

    cum = 0;
    bids.forEach(function (p) {
      var v = levelVol(book.bids, p);
      cum += v;
      el.appendChild(row('bid' + (isMine(book.bids, p) ? ' mine' : ''),
        [fmtPrice(p), fmtVol(v), fmtVol(cum)]));
    });
  }

  function levelVol(levels, price) {
    var q = levels.get(price) || [];
    var v = 0;
    for (var i = 0; i < q.length; i++) v += q[i].left;
    return v;
  }

  function isMine(levels, price) {
    var q = levels.get(price) || [];
    for (var i = 0; i < q.length; i++) {
      if (String(q[i].id).charAt(0) === 'U') return true;
    }
    return false;
  }

  // ------------------------------------------------------------------
  // 下单
  // ------------------------------------------------------------------
  function currentSide() {
    var active = document.querySelector('#sideSeg button.active');
    return active ? active.dataset.side : 'B';
  }

  function fillPrice(kind) {
    var meta = state.meta;
    var p = null;
    if (kind === 'zt') {
      p = meta.zt;
    } else if (kind === 'dt') {
      p = meta.dt;
    } else if (state.time < AUCTION_END) {
      p = Math.round(state.auction.price * 100) || meta.pclose;
    } else {
      p = kind === 'bid'
        ? state.book.best(window.Cucc.BUY)
        : state.book.best(window.Cucc.SELL);
    }
    if (p === null) p = meta.pclose;
    var input = $('price');
    input.value = (p / 100).toFixed(2);
    input.dataset.touched = '1';
  }

  function syncPriceInput(force) {    var input = $('price');
    if (!force && input.dataset.touched === '1') return;
    if (force) input.dataset.touched = '';
    var side = currentSide();
    var price = 0;
    if (state.time < AUCTION_END) {
      price = Math.round(state.auction.price * 100) || state.meta.pclose;
    } else {
      var book = state.book;
      var p = side === 'B' ? book.best(window.Cucc.SELL) : book.best(window.Cucc.BUY);
      if (p === null) p = state.meta.pclose;
      price = p;
    }
    input.value = (price / 100).toFixed(2);
  }

  function placeOrder(ev) {
    ev.preventDefault();
    var side = currentSide();
    var price = parseFloat($('price').value);
    var volume = parseInt($('volume').value, 10);
    if (!(price > 0) || !(volume > 0)) {
      showResult('<span class="warn">价格和数量必须大于 0</span>');
      return;
    }
    var cents = Math.round(price * 100);
    var meta = state.meta;
    if (cents < meta.dt || cents > meta.zt) {
      showResult('<span class="warn">委托价 ' + fmtPrice(cents) + ' 超出涨跌停 [' +
        fmtPrice(meta.dt) + ', ' + fmtPrice(meta.zt) + ']</span>');
      return;
    }

    if (state.time < AUCTION_END) {
      placeAuctionOrder(side, cents, volume);
    } else {
      placeContinuousOrder(side, cents, volume);
    }
    if (state.playing) togglePlay();
    render();
  }

  function placeAuctionOrder(side, cents, volume) {
    var s = side === 'B' ? 1 : 2;
    state.auction.calc(cents / 100, volume, s);
    addAuctionLevel(cents, side === 'B' ? 0 : 1, volume);
    state.userOrders.push({ phase: 'auction', side: side, price: cents, volume: volume });
    showResult('<span class="ok">已加入集合竞价</span>\n' +
      '方向 ' + (side === 'B' ? '买入' : '卖出') + ' · ' + fmtPrice(cents) + ' × ' + fmtVol(volume) + '\n' +
      '新的虚拟撮合价 ' + fmtPrice(state.auction.price * 100) +
      ' · 撮合量 ' + fmtVol(state.auction.vol) + '\n' +
      '（回退时间轴会重置模拟委托）');
  }

  function placeContinuousOrder(side, cents, volume) {
    var book = state.book;
    var id = 'U' + (++state.seq);
    var fills = [];
    var got = book.consume(side === 'B' ? window.Cucc.BUY : window.Cucc.SELL,
      id, cents, volume, state.time, fills);
    var rest = volume - got;
    if (rest > 0) {
      book.add(id, side === 'B' ? window.Cucc.BUY : window.Cucc.SELL, cents, rest);
    }
    state.userOrders.push({
      phase: 'cont', side: side, price: cents, volume: volume,
      filled: got, rest: rest, id: id
    });

    var lines = [];
    if (got > 0) {
      var value = 0;
      fills.forEach(function (f) {
        value += f.priceCents * f.volume;
        state.simTrades.push({ at: f.at, p: f.priceCents, v: f.volume });
      });
      state.lastTrade = fills[fills.length - 1].priceCents;
      state.simLast = true;

      lines.push('<span class="ok">成交 ' + fmtVol(got) + ' 股，均价 ' +
        fmtPrice(Math.round(value / got)) + '</span>');
      var byPrice = new Map();
      fills.forEach(function (f) {
        byPrice.set(f.priceCents, (byPrice.get(f.priceCents) || 0) + f.volume);
      });
      var parts = [];
      var n = 0;
      byPrice.forEach(function (v, p) {
        if (n < 6) parts.push(fmtPrice(p) + '×' + fmtVol(v));
        n++;
      });
      if (n > 6) parts.push('…共 ' + n + ' 档');
      lines.push('成交明细：' + parts.join('，'));
    } else {
      lines.push('<span class="warn">未成交</span>');
    }
    if (rest > 0) {
      lines.push('剩余 ' + fmtVol(rest) + ' 股挂单在 ' + fmtPrice(cents) + '（盘口中高亮）');
    }
    lines.push('（回退时间轴会重置模拟委托）');
    showResult(lines.join('\n'));
  }

  function showResult(html) {
    $('result').innerHTML = html;
  }

  function resetOrders() {
    state.userOrders = [];
    state.simTrades = [];
    state.eaten = new Set();
    state.simLast = false;
    state.book = null;
    state.bookIdx = 0;
    state.bookTime = 0;
    state.auction = null;
    state.auctionIdx = 0;
    state.auctionTime = 0;
    setTime(state.time);
    showResult('已重置模拟委托');
  }

  // ------------------------------------------------------------------
  // 播放
  // ------------------------------------------------------------------
  function togglePlay() {
    state.playing = !state.playing;
    $('play').textContent = state.playing ? '⏸ 暂停' : '▶ 播放';
    $('play').classList.toggle('on', state.playing);
    if (state.playing) {
      state.lastFrame = performance.now();
      requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    if (!state.playing) return;
    var dt = now - state.lastFrame;
    state.lastFrame = now;
    var next = state.time + dt * state.speed;
    if (next >= DAY_END) {
      next = DAY_END;
      setTime(next);
      togglePlay();
      return;
    }
    setTime(Math.floor(next / 1000) * 1000);
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------------
  // 初始化
  // ------------------------------------------------------------------
  function init() {
    // iOS 上 :active 按压反馈需要页面存在 touchstart 监听才生效
    document.addEventListener('touchstart', function () {}, { passive: true });
    var nav = $('stocks');
    STOCKS.forEach(function (s) {
      var b = document.createElement('button');
      b.dataset.code = s.code;
      var nm = document.createElement('span');
      nm.className = 's-name';
      nm.textContent = s.name + ' ';
      b.appendChild(nm);
      var cd = document.createElement('span');
      cd.className = 's-code';
      cd.textContent = s.code;
      b.appendChild(cd);
      b.addEventListener('click', function () { selectStock(s.code); });
      nav.appendChild(b);
    });

    document.querySelectorAll('#sideSeg button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#sideSeg button').forEach(function (x) {
          x.classList.toggle('active', x === b);
        });
        syncPriceInput(true);
      });
    });

    $('price').addEventListener('input', function () { this.dataset.touched = '1'; updateAmount(); });
    $('volume').addEventListener('input', updateAmount);
    document.querySelectorAll('#quickPrice button').forEach(function (b) {
      b.addEventListener('click', function () { fillPrice(b.dataset.p); updateAmount(); });
    });
    $('orderForm').addEventListener('submit', placeOrder);
    $('reset').addEventListener('click', resetOrders);
    $('play').addEventListener('click', togglePlay);
    $('speed').addEventListener('change', function () { state.speed = Number(this.value); });
    $('slider').addEventListener('input', function () {
      setTime(Number(this.value));
    });
    // 时钟格式随视口宽度变化（手机不显示毫秒）
    window.addEventListener('resize', function () {
      $('clock').textContent = fmtTime(state.time);
      $('timeMeta').textContent = metaText();
    });

    chart = new window.Chart($('chart'), $('chartLegend'));
    document.querySelectorAll('#chartTabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#chartTabs button').forEach(function (x) {
          x.classList.toggle('active', x === b);
        });
        chart.setMode(b.dataset.mode);
      });
    });

    // 默认茅台；其数据按需异步加载，失败自动回退到已就绪的股票
    selectStock(STOCKS[0].code);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
