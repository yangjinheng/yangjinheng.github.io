// 读取 data/zb-<code>.csv（stock_base.zb 的原始导出），转成与 js/zb.js 解码后完全一致的 tick 结构。
//
// CSV 列：time_int, ctype, price, volume, side, type, ordno, bidno, askno, seqno
// ctype 1/2/3 = 委托，4 = 撤单，5 = 成交（与 encode_zb.py 的映射一致）。
const fs = require('fs');
const path = require('path');

const COLUMNS = ['time_int', 'ctype', 'price', 'volume', 'side', 'type', 'ordno', 'bidno', 'askno', 'seqno'];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function cents(v) {
  return Math.round(Number(v) * 100);
}

function load(code) {
  const file = path.join(__dirname, '..', 'data', 'zb-' + code + '.csv');
  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  const head = rows.shift();
  const col = {};
  COLUMNS.forEach((name) => {
    const i = head.indexOf(name);
    if (i < 0) throw new Error(file + ' 缺少列 ' + name);
    col[name] = i;
  });

  const ticks = [];
  for (const r of rows) {
    if (!r.length || r.length === 1) continue;
    const at = Number(r[col.time_int]);
    const ctype = r[col.ctype];
    const price = r[col.price];
    const volume = Number(r[col.volume]);
    if (ctype === '1' || ctype === '2' || ctype === '3') {
      const p = cents(price);
      ticks.push({
        at: at, kind: 0,
        side: r[col.side] === 'S' ? 1 : 0,
        market: r[col.type] === '1' && Number(price) === 0 ? 1 : 0,
        priceCents: p, price: p / 100, volume: volume,
        ordNo: Number(r[col.ordno])
      });
    } else if (ctype === '5') {
      const p = cents(price);
      ticks.push({
        at: at, kind: 1,
        priceCents: p, price: p / 100, volume: volume,
        bidNo: Number(r[col.bidno] || 0),
        askNo: Number(r[col.askno] || 0)
      });
    } else if (ctype === '4') {
      const target = Number(r[col.bidno] || 0) || Number(r[col.askno] || 0) || Number(r[col.ordno] || 0);
      ticks.push({ at: at, kind: 2, ordNo: target, volume: volume });
    }
  }
  return { code: code, file: file, ticks: ticks };
}

module.exports = { load: load, parseCsv: parseCsv };
