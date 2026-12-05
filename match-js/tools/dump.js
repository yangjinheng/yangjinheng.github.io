// 输出 match-js 的 aucc / cucc 结果快照，与 match-go 的 cmd/verify 逐行比对。
//
//	node tools/dump.js > js.txt
//	cd ../../match-go && go run ./cmd/verify > go.txt
//	diff go.txt js.txt
global.window = global;
require('../js/aucc.js');
require('../js/cucc.js');
require('../js/zb.js');
require('../js/data/600519.js');
require('../js/data/001259.js');

const zbCsv = require('./zb_csv');

const AUCTION_END = 33900000;
const CODES = ['600519', '001259'];
const TIMES = [
  34200000, 34800000, 35400000, 36000000, 36600000, 37200000,
  37800000, 38400000, 39000000, 39600000, 40200000, 40800000,
  41400000,
  46800000, 47400000, 48000000, 48600000, 49200000, 49800000,
  50400000, 51000000, 51600000, 52200000, 52800000, 53400000,
  54000000
];

const out = [];
const notes = [];

function dumpLevels(tag, map) {
  const ps = [...map.keys()].sort((a, b) => a - b);
  for (const p of ps) out.push(`${tag} ${p} ${map.get(p)}`);
}

// 集合竞价：把逐笔委托喂给 aucc3 的移植实现
function auctionPrice(meta) {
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
  return { price: Math.round(a.price * 100), volume: a.vol };
}

// 与 match-go aucc.Price 等价的朴素实现，用来区分「算法差异」还是「数据差异」
function naivePrice(bids, asks, ref) {
  const cand = new Set([...bids.keys(), ...asks.keys()]);
  let bestVol = 0, bestDiff = 0, bestDist = 0, price = 0, volume = 0, ok = false;
  for (const p of cand) {
    let bv = 0, av = 0;
    bids.forEach((q, bp) => { if (bp >= p) bv += q; });
    asks.forEach((q, ap) => { if (ap <= p) av += q; });
    const vol = Math.min(bv, av);
    if (vol === 0) continue;
    const diff = Math.abs(bv - av);
    const dist = Math.abs(p - ref);
    if (vol > bestVol || (vol === bestVol && (diff < bestDiff || (diff === bestDiff && dist < bestDist)))) {
      price = p; volume = vol; ok = true;
      bestVol = vol; bestDiff = diff; bestDist = dist;
    }
  }
  return ok ? { price, volume } : null;
}

for (const code of CODES) {
  const meta = Object.assign({}, global.loadZB(code), { ticks: zbCsv.load(code).ticks });
  out.push(`# code=${code} events=${meta.ticks.length} pclose=${meta.pclose}`);

  const pre = global.Cucc.reconstruct(meta.ticks, AUCTION_END);
  const bids = pre.levels(global.Cucc.BUY);
  const asks = pre.levels(global.Cucc.SELL);

  const mine = auctionPrice(meta);
  out.push(`auction-price ${mine.price} ${mine.volume}`);

  const naive = naivePrice(bids, asks, meta.pclose);
  notes.push(`${code} aucc3=${mine.price}/${mine.volume} naive=${naive ? naive.price + '/' + naive.volume : 'none'}`);

  dumpLevels('auction-bid', bids);
  dumpLevels('auction-ask', asks);

  for (const t of TIMES) {
    const b = global.Cucc.reconstruct(meta.ticks, t);
    out.push(`## at=${t}`);
    dumpLevels('bid', b.levels(global.Cucc.BUY));
    dumpLevels('ask', b.levels(global.Cucc.SELL));
  }
}

process.stdout.write(out.join('\n') + '\n');
process.stderr.write('aucc 两种算法对比：\n' + notes.join('\n') + '\n');
