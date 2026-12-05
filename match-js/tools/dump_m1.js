// 把 match-js 的分钟 bar 导出成与 stock_base.m1 相同的 CSV，供逐行比对。
//
//	node tools/dump_m1.js 600519 > js_m1.csv
//	cd ../../match-go && go run ./cmd/mock -dump-real 600519 2026-12-04 > go_m1.csv
//	diff go_m1.csv js_m1.csv
global.window = global;
require('../js/chart.js');
require('../js/zb.js');
require('../js/data/600519.js');
require('../js/data/001259.js');

const code = process.argv[2] || '600519';
const zbCsv = require('./zb_csv');
const meta = Object.assign({}, global.loadZB(code), { ticks: zbCsv.load(code).ticks });
const model = global.Chart.build(meta.ticks, meta);

const lines = ['time_int,open,close,high,low,volume,amount'];
for (let i = 0; i <= 240; i++) {
  const b = model.min[i];
  if (!b) continue;
  lines.push([
    minuteClock(i),
    (b.o / 100).toFixed(2),
    (b.c / 100).toFixed(2),
    (b.h / 100).toFixed(2),
    (b.l / 100).toFixed(2),
    b.v,
    (b.amt / 100).toFixed(2)
  ].join(','));
}

function minuteClock(i) {
  const AM_OPEN = 34200000;
  const PM_OPEN = 46800000;
  if (i <= 120) return AM_OPEN + i * 60000;
  return PM_OPEN + (i - 120) * 60000;
}

process.stdout.write(lines.join('\n') + '\n');
process.stderr.write(`${code}: ${lines.length - 1} 根分钟 bar\n`);
