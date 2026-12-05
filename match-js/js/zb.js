// 加载逐笔数据：内联的是 tools/encode_zb.py 生成的 JSON，也可以直接解析 stock_base.zb 的 CSV。
(function (global) {
  'use strict';

  // rows 每笔一行，见 tools/encode_zb.py：
  //   kind 0 委托 [at,0,side,market,priceCents,volume,ordNo]
  //   kind 1 成交 [at,1,priceCents,volume,bidNo,askNo]
  //   kind 2 撤单 [at,2,ordNo,volume]
  function toTicks(rows) {
    var ticks = new Array(rows.length);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var at = r[0];
      var kind = r[1];
      if (kind === 0) {
        ticks[i] = {
          at: at, kind: 0, side: r[2], market: r[3],
          priceCents: r[4], price: r[4] / 100, volume: r[5], ordNo: r[6]
        };
      } else if (kind === 1) {
        ticks[i] = {
          at: at, kind: 1, priceCents: r[2], price: r[2] / 100,
          volume: r[3], bidNo: r[4], askNo: r[5]
        };
      } else {
        ticks[i] = { at: at, kind: 2, ordNo: r[2], volume: r[3] };
      }
    }
    return ticks;
  }

  global.ZB = global.ZB || {};
  global.loadZB = function (code) {
    var raw = global.ZB[code];
    if (!raw) return null;
    if (!raw.ticks) raw.ticks = toTicks(raw.rows);
    return raw;
  };

  // ---- 原始 CSV（stock_base.zb 直出）----
  // 列：time_int, ctype, price, volume, side, type, ordno, bidno, askno, seqno
  function unquote(s) {
    return s.charCodeAt(0) === 34 ? s.slice(1, s.length - 1) : s;
  }

  function parseCsv(text) {
    var nl = text.indexOf('\n');
    if (nl < 0) return [];
    var head = text.slice(0, nl).split(',');
    var col = {};
    for (var i = 0; i < head.length; i++) col[unquote(head[i]).trim()] = i;
    var iT = col.time_int, iC = col.ctype, iP = col.price, iV = col.volume;
    var iS = col.side, iY = col.type, iO = col.ordno, iB = col.bidno, iA = col.askno;

    var ticks = [];
    var pos = nl + 1;
    var n = text.length;
    while (pos < n) {
      var end = text.indexOf('\n', pos);
      if (end < 0) end = n;
      var line = text.slice(pos, end);
      pos = end + 1;
      if (line.length < 5) continue;
      var f = line.split(',');
      var at = +unquote(f[iT]);
      var ct = unquote(f[iC]);
      var vol = +unquote(f[iV]);
      if (ct === '1' || ct === '2' || ct === '3') {
        var p = Math.round(+unquote(f[iP]) * 100);
        ticks.push({
          at: at, kind: 0,
          side: unquote(f[iS]) === 'S' ? 1 : 0,
          market: unquote(f[iY]) === '1' && +unquote(f[iP]) === 0 ? 1 : 0,
          priceCents: p, price: p / 100, volume: vol, ordNo: +unquote(f[iO])
        });
      } else if (ct === '5') {
        var p2 = Math.round(+unquote(f[iP]) * 100);
        ticks.push({
          at: at, kind: 1, priceCents: p2, price: p2 / 100, volume: vol,
          bidNo: +unquote(f[iB]) || 0, askNo: +unquote(f[iA]) || 0
        });
      } else if (ct === '4') {
        var target = +unquote(f[iB]) || 0;
        if (!target) target = +unquote(f[iA]) || 0;
        if (!target) target = +unquote(f[iO]) || 0;
        ticks.push({ at: at, kind: 2, ordNo: target, volume: vol });
      }
    }
    return ticks;
  }

  global.parseZBCsv = parseCsv;

  // 读取 data/zb-<code>.csv。file:// 下浏览器会直接拒绝，返回 null 由调用方退回内联数据。
  global.loadZBCsv = function (code) {
    if (!global.fetch) return Promise.resolve(null);
    return global.fetch('data/zb-' + code + '.csv')
      .then(function (r) { return r.ok ? r.text() : null; })
      .then(function (text) { return text ? parseCsv(text) : null; })
      .catch(function () { return null; });
  };
})(window);
