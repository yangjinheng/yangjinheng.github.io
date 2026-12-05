// 用 stock_base.m1 校验「逐笔 + 代码撮合」的结果。
//
//	node tools/check_match_m1.js            # 两只股票
//	node tools/check_match_m1.js 600519     # 单只
//
// 三段校验：
//   1. 集合竞价：aucc 用 09:15–09:25 的委托/撤单撮合，价、量、额必须等于 m1 第 0 根。
//   2. 连续竞价：cucc 逐笔重放（委托入簿、撤单出簿、成交按委托号扣减），
//      重放过程中把成交按分钟聚合成 bar。
//   3. 分钟 bar：241 根与 m1 逐根比对开高低收、成交量、成交额。
global.window = global;
require('../js/aucc.js');
require('../js/cucc.js');
require('../js/zb.js');
require('../js/data/600519.js');
require('../js/data/001259.js');

const fs = require('fs');
const path = require('path');
const zbCsv = require('./zb_csv');

const AUCTION_END = 33900000; // 09:25
const AM_OPEN = 34200000;     // 09:30
const AM_CLOSE = 41400000;    // 11:30
const PM_OPEN = 46800000;     // 13:00
const PM_CLOSE = 54000000;    // 15:00
const MINUTES = 241;

// 与 js/chart.js 相同口径：第 0 根集合竞价，第 i 根 = (T-1分钟, T]，第 240 根收盘集合竞价。
function minuteIndex(at) {
  if (at <= AUCTION_END) return 0;
  if (at >= PM_CLOSE) return MINUTES - 1;
  if (at < AM_OPEN) return 0;
  if (at < AM_CLOSE) return Math.floor((at - AM_OPEN) / 60000) + 1;
  if (at < PM_OPEN) return 120;
  const i = 120 + Math.floor((at - PM_OPEN) / 60000) + 1;
  return i > MINUTES - 1 ? MINUTES - 1 : i;
}

function minuteClock(i) {
  if (i <= 0) return AM_OPEN;
  if (i <= 120) return AM_OPEN + i * 60000;
  return PM_OPEN + (i - 120) * 60000;
}

function loadM1(file) {
  const db = new Map();
  const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).slice(1);
  for (const line of rows) {
    const f = line.split(',');
    db.set(Number(f[0]), {
      o: Math.round(Number(f[1]) * 100),
      c: Math.round(Number(f[2]) * 100),
      h: Math.round(Number(f[3]) * 100),
      l: Math.round(Number(f[4]) * 100),
      v: Number(f[5]),
      amt: Math.round(Number(f[6]))
    });
  }
  return db;
}

// ---- 1. 集合竞价：aucc 撮合 ----
function auctionMatch(meta) {
  const a = new global.Aucc([meta.pclose / 100, meta.zt / 100, meta.dt / 100]);
  const orders = new Map();
  for (const e of meta.ticks) {
    if (e.at > AUCTION_END) break;
    if (e.kind === 0) {
      const price = e.market ? (e.side === 0 ? meta.zt : meta.dt) : e.priceCents;
      a.calc(price / 100, e.volume, e.side === 0 ? 1 : 2);
      orders.set(e.ordNo, { price: price, side: e.side });
    } else if (e.kind === 2) {
      const o = orders.get(e.ordNo);
      if (o) a.calc(o.price / 100, e.volume, o.side === 0 ? -1 : -2);
    }
  }
  return { priceCents: Math.round(a.price * 100), volume: a.vol };
}

// ---- 2. 连续竞价：cucc 逐笔重放，边重放边聚合分钟 bar ----
function replay(meta) {
  const book = new global.Cucc.Book();
  const bars = new Array(MINUTES);
  const orderIds = new Set();
  const refs = new Set();
  const st = { events: 0, orders: 0, cancels: 0, trades: 0, executable: 0, auctionTrades: 0 };

  function push(at, priceCents, volume) {
    const mi = minuteIndex(at);
    let b = bars[mi];
    if (!b) {
      b = { i: mi, o: priceCents, h: priceCents, l: priceCents, c: priceCents, v: 0, amt: 0 };
      bars[mi] = b;
    }
    if (priceCents > b.h) b.h = priceCents;
    if (priceCents < b.l) b.l = priceCents;
    b.c = priceCents;
    b.v += volume;
    b.amt += priceCents * volume;
  }

  for (const e of meta.ticks) {
    st.events++;
    if (e.kind === 0) {
      st.orders++;
      orderIds.add(e.ordNo);
      if (!e.market) book.add(e.ordNo, e.side, e.priceCents, e.volume);
      continue;
    }
    if (e.kind === 2) {
      st.cancels++;
      book.cancel(e.ordNo);
      continue;
    }

    st.trades++;
    if (e.at <= AUCTION_END || e.at >= PM_CLOSE) st.auctionTrades++;
    if (e.bidNo) refs.add(e.bidNo);
    if (e.askNo) refs.add(e.askNo);

    // 盘口能不能完整扣减这笔成交（数据完整性问题，见报告）
    const nb = book.take(e.bidNo, e.volume);
    const na = book.take(e.askNo, e.volume);
    if (nb === e.volume && na === e.volume) st.executable++;

    // bar 来自逐笔成交本身，不依赖盘口是否完整
    push(e.at, e.priceCents, e.volume);
  }

  let hit = 0;
  for (const r of refs) if (orderIds.has(r)) hit++;
  st.refTotal = refs.size;
  st.refHit = hit;
  return { bars: bars, stat: st };
}

// ---- 3. 补齐空分钟（开高低收取上一分钟收盘、量 0），与 m1 一致 ----
function fill(bars) {
  let first = -1;
  let last = -1;
  for (let k = 0; k < MINUTES; k++) {
    if (!bars[k]) continue;
    if (first < 0) first = k;
    last = k;
  }
  for (let j = first + 1; j < last; j++) {
    if (bars[j]) continue;
    const prev = bars[j - 1];
    bars[j] = { i: j, o: prev.c, h: prev.c, l: prev.c, c: prev.c, v: 0, amt: 0, empty: true };
  }
  return bars;
}

function compare(bars, m1) {
  let bad = 0;
  let checked = 0;
  const missing = [];
  const details = [];

  for (let i = 0; i < MINUTES; i++) {
    const t = minuteClock(i);
    const mine = bars[i];
    const want = m1.get(t);
    if (!want) {
      if (mine) missing.push(t);
      continue;
    }
    if (!mine) {
      bad++;
      details.push(`缺   ${t}  m1=${want.o}/${want.c}/${want.h}/${want.l} v${want.v}`);
      continue;
    }
    checked++;
    const diff = [];
    if (mine.o !== want.o) diff.push(`open ${mine.o}≠${want.o}`);
    if (mine.c !== want.c) diff.push(`close ${mine.c}≠${want.c}`);
    if (mine.h !== want.h) diff.push(`high ${mine.h}≠${want.h}`);
    if (mine.l !== want.l) diff.push(`low ${mine.l}≠${want.l}`);
    if (mine.v !== want.v) diff.push(`volume ${mine.v}≠${want.v}`);
    if (Math.abs(mine.amt / 100 - want.amt) >= 1) diff.push(`amount ${(mine.amt / 100).toFixed(2)}≠${want.amt}`);
    if (diff.length) {
      bad++;
      details.push(`差异 ${t}  ${diff.join('  ')}`);
    }
  }
  return { checked: checked, bad: bad, missing: missing, details: details };
}

// 两份逐笔（CSV 与 JSON）必须逐条相同
function sameTicks(a, b) {
  if (a.length !== b.length) return `条数 ${a.length}≠${b.length}`;
  for (let i = 0; i < a.length; i++) {
    const x = JSON.stringify(a[i]);
    const y = JSON.stringify(b[i]);
    if (x !== y) return `第 ${i} 条 ${x} ≠ ${y}`;
  }
  return '';
}

// 用一份逐笔跑完整链路：aucc 集合竞价 -> cucc 重放 -> 分钟 bar
function pipeline(meta, ticks) {
  const m = Object.assign({}, meta, { ticks: ticks });
  const auc = auctionMatch(m);
  const run = replay(m);
  const bars = fill(run.bars);
  return { auc: auc, bars: bars, stat: run.stat };
}

function check(code) {
  const meta = global.loadZB(code);
  const m1 = loadM1(path.join(__dirname, '..', 'data', `m1-${code}.csv`));

  const sources = [
    { name: 'CSV ', ticks: zbCsv.load(code).ticks },
    { name: 'JSON', ticks: meta.ticks }
  ];

  console.log(`\n${code}  ${meta.name}`);
  const diff = sameTicks(sources[0].ticks, sources[1].ticks);
  console.log(`  逐笔来源        CSV ${sources[0].ticks.length} 笔 / JSON ${sources[1].ticks.length} 笔，` +
    (diff ? '不一致：' + diff : '逐条相同  ok'));
  if (diff) return false;

  const bar0 = m1.get(AM_OPEN);
  let ok = true;
  const barsBy = {};

  for (const s of sources) {
    const r = pipeline(meta, s.ticks);
    barsBy[s.name] = r.bars;

    const aucOk = bar0 && r.auc.priceCents === bar0.o && r.auc.volume === bar0.v &&
      Math.abs((r.auc.priceCents * r.auc.volume) / 100 - bar0.amt) < 1;
    console.log(`  集合竞价 aucc   ${s.name} 撮合 ${(r.auc.priceCents / 100).toFixed(2)} × ${r.auc.volume} 股，` +
      `m1 第 0 根 ${(bar0.o / 100).toFixed(2)} × ${bar0.v} 股  ${aucOk ? 'ok' : 'FAIL'}`);

    const st = r.stat;
    const pct = st.refTotal ? (st.refHit / st.refTotal * 100).toFixed(1) : '100.0';
    console.log(`  cucc 重放       ${s.name} ${st.events} 笔事件（委托 ${st.orders} / 撤单 ${st.cancels} / 成交 ${st.trades}）` +
      `，成交引用的委托号命中 ${st.refHit}/${st.refTotal}（${pct}%）`);

    const cmp = compare(r.bars, m1);
    for (const d of cmp.details.slice(0, 8)) console.log('  ' + d);
    const barOk = !cmp.bad && !cmp.missing.length;
    console.log(`  分钟 bar        ${s.name} ${cmp.checked} 根，差异 ${cmp.bad} 根，m1 多出 ${cmp.missing.length} 根  ${barOk ? 'ok' : 'FAIL'}`);

    if (!aucOk || !barOk) ok = false;
  }

  const cross = sameBars(barsBy['CSV '], barsBy['JSON']);
  console.log(`  两份 bar         ${cross ? '不一致：' + cross : '一致  ok'}`);
  return ok && !cross;
}

function sameBars(a, b) {
  for (let i = 0; i < MINUTES; i++) {
    const x = a[i] ? [a[i].o, a[i].h, a[i].l, a[i].c, a[i].v, a[i].amt] : null;
    const y = b[i] ? [b[i].o, b[i].h, b[i].l, b[i].c, b[i].v, b[i].amt] : null;
    if (JSON.stringify(x) !== JSON.stringify(y)) return `第 ${i} 根 ${JSON.stringify(x)} ≠ ${JSON.stringify(y)}`;
  }
  return '';
}

const only = process.argv[2];
const codes = only ? [only] : ['600519', '001259'];
let allOk = true;
for (const code of codes) {
  if (!check(code)) allOk = false;
}
console.log(allOk ? '\n全部一致' : '\n存在差异');
process.exit(allOk ? 0 : 1);
