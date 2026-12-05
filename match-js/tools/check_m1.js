// 把 match-js 的分钟 bar 与 stock_base.m1 的 CSV 逐根比对。
//
//	node tools/check_m1.js                  # 校验内置的两只股票
//	node tools/check_m1.js 600519           # 只校验一只
//	node tools/check_m1.js 600519 other.csv # 指定 CSV
//
// 内置 CSV 是 stock_base.m1 的导出，由 match-go 生成：
//
//	cd ../match-go && go run ./cmd/mock -dump-real 600519 2026-12-04 > ../match-js/data/m1-600519.csv
const fs = require('fs');
const path = require('path');

global.window = global;
require('../js/chart.js');
require('../js/zb.js');
require('../js/data/600519.js');
require('../js/data/001259.js');

const AM_OPEN = 34200000;
const PM_OPEN = 46800000;

function clock(i) {
  if (i <= 0) return AM_OPEN;
  if (i <= 120) return AM_OPEN + i * 60000;
  return PM_OPEN + (i - 120) * 60000;
}

function loadCsv(file) {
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

function check(code, csv) {
  const meta = global.loadZB(code);
  const model = global.Chart.build(meta.ticks, meta);
  const db = loadCsv(csv);

  let bad = 0;
  let checked = 0;
  const missing = [];

  for (let i = 0; i <= 240; i++) {
    const t = clock(i);
    const mine = model.min[i];
    const want = db.get(t);
    if (!want) {
      if (mine) missing.push(t);
      continue;
    }
    if (!mine) {
      bad++;
      console.log(`  缺   ${t}  DB=${want.o}/${want.c}/${want.h}/${want.l} v${want.v}`);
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
      console.log(`  差异 ${t}  ${diff.join('  ')}`);
    }
  }

  const ok = !bad && !missing.length;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${code} 比对 ${checked} 根，差异 ${bad} 根，DB 多出 ${missing.length} 根`);
  if (missing.length) console.log('  DB 有而 match-js 没有：' + missing.join(', '));
  return ok;
}

const only = process.argv[2];
const csvArg = process.argv[3];
const codes = only ? [only] : ['600519', '001259'];

let allOk = true;
for (const code of codes) {
  const csv = csvArg || path.join(__dirname, '..', 'data', `m1-${code}.csv`);
  if (!fs.existsSync(csv)) {
    console.error(`找不到 ${csv}`);
    allOk = false;
    continue;
  }
  if (!check(code, csv)) allOk = false;
}

console.log(allOk ? '\n全部一致' : '\n存在差异');
process.exit(allOk ? 0 : 1);
