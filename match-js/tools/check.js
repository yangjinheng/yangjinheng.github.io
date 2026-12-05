// 用 data/zb-*.csv 的原始逐笔跑一遍 aucc / cucc / 图表聚合，
// 并与 Python aucc3、Go cucc 的参考结果、以及内联的 js/data/*.js 比对。
// 用法：node tools/check.js
global.window = global;
require('../js/aucc.js');
require('../js/cucc.js');
require('../js/chart.js');
require('../js/zb.js');
require('../js/data/001259.js');
require('../js/data/600519.js');
require('../js/data/600519-1.js');
require('../js/data/600519-2.js');
require('../js/data/600519-3.js');

// 600519 数据分块存储：合并回完整 rows 再校验
(function () {
  const zb = global.window.ZB['600519'];
  const chunks = global.window.ZB_CHUNKS || {};
  ['1', '2', '3'].forEach(function (i) {
    const c = chunks['600519-' + i];
    if (c) zb.rows = zb.rows.concat(c);
  });
  zb.ticks = null;
})();

const zbCsv = require('./zb_csv');

const AUCTION_END = 33900000; // 09:25:00
const DAY_END = 54000000;     // 15:00:00

let failed = 0;

function eq(label, got, want) {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) {
    console.log('ok   ' + label);
  } else {
    failed++;
    console.log('FAIL ' + label + '\n  got  ' + a + '\n  want ' + b);
  }
}

// 元信息（昨收/涨跌停）来自内联文件，逐笔来自 CSV —— CSV 才是源数据。
function metaOf(code) {
  const meta = global.loadZB(code);
  return Object.assign({}, meta, { ticks: zbCsv.load(code).ticks });
}

// ---- 0. CSV 与内联 js/data/*.js 必须逐条一致 ----
function sameTicks(code) {
  const csv = zbCsv.load(code).ticks;
  const inline = global.loadZB(code).ticks;
  if (csv.length !== inline.length) return `条数 ${csv.length}≠${inline.length}`;
  for (let i = 0; i < csv.length; i++) {
    const a = JSON.stringify(csv[i]);
    const b = JSON.stringify(inline[i]);
    if (a !== b) return `第 ${i} 条 ${a} ≠ ${b}`;
  }
  return '';
}

for (const code of ['001259', '600519']) {
  eq(code + ' CSV 逐笔 = 内联数据', sameTicks(code), '');
}

// ---- aucc：集合竞价虚拟撮合价 ----
function auction(code) {
  const meta = metaOf(code);
  const a = new global.Aucc([meta.pclose / 100, meta.zt / 100, meta.dt / 100]);
  const orders = new Map();
  for (const e of meta.ticks) {
    if (e.at >= AUCTION_END) break;
    if (e.kind === 0) {
      const price = e.market ? (e.side === 0 ? meta.zt : meta.dt) : e.priceCents;
      a.calc(price / 100, e.volume, e.side === 0 ? 1 : 2);
      orders.set(e.ordNo, { price: price, side: e.side });
    } else if (e.kind === 2) {
      const o = orders.get(e.ordNo);
      if (o) a.calc(o.price / 100, e.volume, o.side === 0 ? -1 : -2);
    }
  }
  return [a.price, a.vol, a.askv2, a.bidv2];
}

eq('aucc 001259 @09:25', auction('001259'), [35.17, 1200, 0, 600]);
eq('aucc 600519 @09:25', auction('600519'), [1489.88, 72600, 203, 0]);

// ---- cucc：连续竞价盘口 ----
function book(code, t) {
  const meta = metaOf(code);
  const b = new global.Cucc.Book();
  for (const e of meta.ticks) {
    if (e.at >= t && e.at !== AUCTION_END && e.at !== DAY_END) break;
    if (e.kind === 0) {
      if (!e.market) b.add(e.ordNo, e.side, e.priceCents, e.volume);
    } else if (e.kind === 1) {
      global.Cucc.applyTrade(b, e);
    } else {
      b.cancel(e.ordNo);
    }
  }
  const top = (levels, prices, n) => prices.slice(0, n).map((p) => {
    const q = levels.get(p) || [];
    return [p / 100, q.reduce((s, r) => s + r.left, 0)];
  });
  return {
    asks: top(b.asks, b.askP, 8),
    bids: top(b.bids, b.bidP.slice().reverse(), 8)
  };
}

eq('cucc 001259 @09:35', book('001259', 34500000), {
  asks: [[34.96, 3200], [35.01, 100], [35.02, 400], [35.06, 500],
    [35.08, 800], [35.09, 200], [35.11, 1100], [35.13, 400]],
  bids: [[34.93, 100], [34.92, 600], [34.9, 400], [34.84, 400],
    [34.83, 800], [34.82, 1200], [34.81, 300], [34.8, 100]]
});

eq('cucc 600519 @09:35', book('600519', 34500000), {
  asks: [[1480.79, 600], [1480.8, 100], [1480.9, 700], [1480.91, 600],
    [1481, 100], [1481.8, 100], [1481.9, 300], [1482, 300]],
  bids: [[1480, 200], [1479.03, 200], [1479.02, 1000], [1479.01, 100],
    [1479, 800], [1478.88, 100], [1478.66, 400], [1478.51, 100]]
});

eq('cucc 600519 @13:00', book('600519', 46800000), {
  asks: [[1508.88, 200], [1508.89, 100], [1508.99, 200], [1509, 700],
    [1509.25, 200], [1509.9, 100], [1509.98, 100], [1510, 5000]],
  bids: [[1506.4, 100], [1506.39, 200], [1506.38, 200], [1506.37, 100],
    [1506.36, 600], [1506.35, 600], [1506.34, 300], [1506.33, 200]]
});

// ---- 图表聚合：分钟 bar 必须与逐笔成交总量、最高最低价吻合 ----
function bars(code) {
  const meta = metaOf(code);
  const model = global.Chart.build(meta.ticks, meta);
  let vol = 0, amt = 0, hi = -Infinity, lo = Infinity, n = 0;
  for (const e of meta.ticks) {
    if (e.kind !== 1) continue;
    n++;
    vol += e.volume;
    amt += e.priceCents * e.volume;
    if (e.priceCents > hi) hi = e.priceCents;
    if (e.priceCents < lo) lo = e.priceCents;
  }
  let bvol = 0, bhi = -Infinity, blo = Infinity, bn = 0, last = null;
  for (const b of model.min) {
    if (!b) continue;
    bn++;
    last = b;
    bvol += b.v;
    if (b.h > bhi) bhi = b.h;
    if (b.l < blo) blo = b.l;
  }
  return {
    trades: n, barCount: bn,
    vol: vol, barVol: bvol,
    hi: hi, barHi: bhi, lo: lo, barLo: blo,
    avg: Math.round(amt / vol), barAvg: Math.round(last.ca / last.cv),
    lastClose: last.c, secCount: model.sec.length
  };
}

for (const code of ['001259', '600519']) {
  const b = bars(code);
  eq(code + ' 分钟bar 成交量合计', b.barVol, b.vol);
  eq(code + ' 分钟bar 最高价', b.barHi, b.hi);
  eq(code + ' 分钟bar 最低价', b.barLo, b.lo);
  eq(code + ' 收盘均价', b.barAvg, b.avg);
  console.log('     ' + code + ' 成交 ' + b.trades + ' 笔 / ' +
    b.barCount + ' 根分钟bar / ' + b.secCount + ' 根秒bar / 收盘 ' + b.lastClose);
}

if (failed) {
  console.log('\n' + failed + ' 项不一致');
  process.exit(1);
}
console.log('\n全部一致');
