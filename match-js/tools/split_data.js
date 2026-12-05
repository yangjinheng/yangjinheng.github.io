// 把 js/data/600519.js 拆成 4 块（首块带元信息），供弱网/低内存手机分批加载。
// 用法：node tools/split_data.js
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'js', 'data');
const src = path.join(dir, '600519.js');
const N = 4;

let code = fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, '');
const sandbox = {};
new Function('window', code)(sandbox);
const meta = sandbox.ZB['600519'];
if (!meta || !Array.isArray(meta.rows)) throw new Error('无法解析 600519.js');

const rows = meta.rows;
const per = Math.ceil(rows.length / N);
console.log('总笔数:', rows.length, '每块:', per);

for (let i = 0; i < N; i++) {
  const chunk = rows.slice(i * per, (i + 1) * per);
  if (i === 0) {
    const out =
      '// 2026-12-04 贵州茅台(600519) 逐笔（JSON），由 stock_base.zb 导出。\n' +
      '// 数据量大，拆成 ' + N + ' 块按需加载：本文件为元信息 + 第 1 块（' + chunk.length + ' 笔），\n' +
      '// 其余分块见 600519-1.js ~ 600519-' + (N - 1) + '.js。\n' +
      'window.ZB = window.ZB || {};\n' +
      "window.ZB['600519'] = " + JSON.stringify({
        name: meta.name, pclose: meta.pclose, zt: meta.zt, dt: meta.dt
      }) + ';\n' +
      "window.ZB['600519'].rows = " + JSON.stringify(chunk) + ';\n';
    fs.writeFileSync(src, out);
    console.log('写入 600519.js（元信息 + 首块）:', chunk.length, '笔');
  } else {
    const out =
      '// 600519 逐笔第 ' + (i + 1) + ' 块（' + chunk.length + ' 笔）\n' +
      'window.ZB_CHUNKS = window.ZB_CHUNKS || {};\n' +
      "window.ZB_CHUNKS['600519-" + i + "'] = " + JSON.stringify(chunk) + ';\n';
    fs.writeFileSync(path.join(dir, '600519-' + i + '.js'), out);
    console.log('写入 600519-' + i + '.js:', chunk.length, '笔');
  }
}
