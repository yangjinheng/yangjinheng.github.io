# match-js

纯静态的逐笔回放 + 下单模拟页面，内置 2026-12-04 贵州茅台（600519）与利仁科技（001259）的逐笔数据。
没有后端、没有构建步骤，直接用浏览器打开 `index.html` 即可。桌面和手机都能用。

## 用法

```
双击 index.html          # 用 js/data/*.js 里的内联逐笔（file:// 下浏览器不让读本地文件）
python -m http.server 8000   # 起静态服务后打开 http://localhost:8000/
                             # 会自动改读 data/zb-*.csv 的原始逐笔
```

控制台会打印当前用的是哪一份：

```
[match-js] 600519 逐笔来自 data/zb-600519.csv（原始 CSV，130295 笔）
[match-js] 600519 逐笔来自 js/data/600519.js（内联数据，130295 笔）
```

两份数据完全等价（`node tools/check.js` 会逐条校验），换数据时只要替换 `data/zb-*.csv`，
起服务刷新即可，不用再跑 `encode_zb.py`。

页面从上到下依次是：**顶栏（播放 + 进度 + 股票）→ K 线图 → 盘口 + 下单**。

- 图表可切「分时 / 秒K / 分钟K」，鼠标悬停或手指按住可看该点数值。
- 顶栏切换股票，拖动进度条或点「播放」回放全天。
- 右侧下单：
  - **集合竞价（09:15–09:25）**：委托进入虚拟撮合，实时给出撮合价与撮合量。
  - **连续竞价（09:30–15:00）**：限价单先吃对手盘（被动方价格成交），剩余挂单进入盘口并高亮。
  - 价格可以手填，也可以点「买一 / 卖一 / 涨停 / 跌停」快速填入。**限价单只能吃到委托价为止**，
    想把盘口打到涨停，价格必须填涨停价（或点「涨停」），填买一价只会挂在那里。

「重置模拟委托」会清空模拟委托并从头重建当前时刻的盘口。

## 目录

```
index.html          页面
css/app.css         样式（含手机端适配）
js/aucc.js          集合竞价撮合（ruogu.util.aucc3 的移植）
js/cucc.js          连续竞价订单簿重建与撮合（ruogu.util.cucc 的移植）
js/chart.js         分时 / 秒K / 分钟K 图表（canvas 绘制）
js/zb.js            逐笔数据加载（JSON 内联 / 原始 CSV 解析）
js/app.js           界面逻辑
js/data/*.js        内联逐笔数据（JSON，由 data/zb-*.csv 生成）
data/zb-*.csv       stock_base.zb 原始逐笔（源数据）
data/m1-*.csv       stock_base.m1 分钟线（校验基准）
tools/encode_zb.py  data/zb-*.csv → js/data/*.js（JSON）
tools/zb_csv.js     读 data/zb-*.csv，转成与 js/zb.js 一致的 tick
tools/check.js      撮合 / 图表聚合校验（以 CSV 为准）
tools/check_m1.js   分钟 bar 与 stock_base.m1 逐根比对
tools/check_match_m1.js  用撮合引擎重放逐笔，再与 stock_base.m1 比对
tools/dump.js       导出全盘口快照，配合 match-go 做逐行 diff
```

## 数据

`data/zb-<code>.csv` 是 ClickHouse `stock_base.zb` 的原始导出，列顺序：

```
time_int, ctype, price, volume, side, type, ordno, bidno, askno, seqno
```

`ctype` 1/2/3 是委托、4 是撤单、5 是成交。导出语句：

```
curl -sS -u default:****** --data-binary "
  SELECT time_int, ctype, price, volume, side, type, ordno, bidno, askno, seqno
  FROM stock_base.zb WHERE date='2026-12-04' AND code='600519'
  ORDER BY seqno FORMAT CSVWithNames" http://10.10.0.150:8123/ > data/zb-600519.csv
```

`data/m1-<code>.csv` 是同一只股票的分钟线基准，由 match-go 导出：

```
cd ../match-go && go run ./cmd/mock -dump-real 600519 2026-12-04 > ../match-js/data/m1-600519.csv
```

浏览器里用的是 `js/data/*.js`，内容是 **JSON**（挂在 `window.ZB` 上，`file://` 下也能用 `<script>` 加载）：

```javascript
window.ZB['600519'] = {
  "code": "600519", "name": "贵州茅台", "date": "2026-12-04",
  "pclose": 148500, "zt": 163350, "dt": 133650, "count": 130295,
  "rows": [
    [33300070,0,0,0,148500,200,1112],
    ...
  ]
};
```

`rows` 每笔一行，`at` 是毫秒时刻、`priceCents` 是价格 × 100：

| kind | 含义 | 字段 |
| --- | --- | --- |
| 0 | 委托 | `[at, 0, side, market, priceCents, volume, ordNo]` |
| 1 | 成交 | `[at, 1, priceCents, volume, bidNo, askNo]` |
| 2 | 撤单 | `[at, 2, ordNo, volume]` |

`side` 0 买 / 1 卖，`market` 1 表示市价单。`js/zb.js` 的 `toTicks()` 把它转成 tick 对象。

页面加载时会先试 `fetch('data/zb-<code>.csv')`：成功就用原始 CSV（`js/zb.js` 里的
`parseZBCsv` 直接解析），失败才退回 `js/data/*.js` 的 JSON。所以：

- 起 http 服务 → 用原始 CSV，改完 CSV 刷新即可。
- 双击 `index.html` → 用 JSON 内联数据。

CSV 仍是源数据，`node tools/check.js` 会逐条校验「CSV ≡ JSON」。

重新生成 JSON：

```
python tools/encode_zb.py
```

## 校验

```
node tools/check.js
```

以 `data/zb-*.csv` 的原始逐笔为准跑一遍撮合，先校验「CSV ≡ 内联 js/data/*.js」，
再比对 Python `aucc3` 与 Go `cucc` 的参考结果：集合竞价撮合价、连续竞价 09:35 / 13:00 的
买卖各 8 档；另外校验图表分钟 bar 的成交量合计、最高最低价、收盘均价与逐笔成交一致。

更强的交叉验证（逐行 diff 全部盘口档位）：

```
node tools/dump.js > /tmp/js-dump.txt
cd ../match-go && go run ./cmd/verify > /tmp/go-dump.txt
diff /tmp/go-dump.txt /tmp/js-dump.txt
```

或直接 `cd ../match-go && make verify-js`。会比对两只股票集合竞价的撮合价与盘口、
以及 26 个时点（09:30–15:00 每 10 分钟）的全部买卖档位，共 3.3 万行。

K 线（分钟 bar）与平台 `stock_base.m1` 逐根比对：

```
node tools/check_m1.js          # 两只股票都用内置 data/m1-*.csv
node tools/check_m1.js 600519   # 只校验一只
```

两只股票各 241 根，开高低收、成交量、成交额全部一致（成交额按元取整比较）。

用撮合引擎重放一遍再比一次（`aucc` 集合竞价 + `cucc` 连续竞价）：

```
node tools/check_match_m1.js
```

- **逐笔来源**：CSV 与 JSON 两份逐条比对，必须完全相同。
- **集合竞价**：`aucc` 用 09:15–09:25 的委托/撤单撮合出的价、量、额，必须等于 m1 第 0 根。
- **连续竞价**：`cucc` 逐笔重放（委托入簿、撤单出簿、成交按委托号扣减），边重放边把成交按分钟聚合成 bar。
- **分钟 bar**：241 根与 m1 逐根比对，CSV 和 JSON 各跑一遍，两份 bar 还要互相一致。

两只股票全绿。同时会打印盘口可执行率：001259（深市）成交引用的委托号 100% 能在委托流里找到，
600519（沪市）只有 54.7% —— `stock_base.zb` 里沪市的逐笔委托流不全（42,899 笔成交引用了
60,874 个委托号，其中 27,597 个在委托流里根本没有），所以沪市盘口只能部分还原。
这不影响 bar 校验：bar 来自成交本身，不依赖盘口是否完整。

## 口径说明

- 盘口按「严格早于当前时刻」的事件重建，与 Go 版 `cucc` 一致；例外是 09:25:00 的集合竞价
  收盘撮合和 15:00:00 的收盘集合竞价撮合，在那一瞬间就已成交，否则盘口会短暂交叉。
- 图表同样只画已经发生的成交，因此拖动时间轴时 K 线是「一根一根长出来」的。
- **模拟委托会参与后续撮合**：下单后盘口、最新成交价、K 线立刻反映你的成交；往后拖时间轴时，
  你的挂单继续留在盘口里，后到的真实委托如果和它交叉，就按你的挂单价成交（模拟单是被动方），
  对手方已被吃掉的那笔真实成交整笔跳过，所以不会出现买卖交叉。回退时间轴才重建并清空模拟委托。
- 这套做法对小单是准的（偏差就是你的成交量）；单子大到吃掉整档真实委托之后，盘口会和真实数据
  逐渐分叉——逐笔记录的是「已实现路径」而不是市场模型，这部分没法还原。
- 集合竞价用 `aucc` 的链表算法，撮合价取累计可成交量最大的价位，并列时比买卖差额，
  再并列按原实现的遍历/剪枝规则。
- 连续竞价重建时，市价委托不挂盘口，成交按 bidno / askno 精确扣减对应委托。
- 分时图的横轴是 241 个交易分钟，与 `stock_base.m1` 完全一致：第 0 根是 09:25 集合竞价，
  第 i 根是 `[09:30+i-1分钟, 09:30+i分钟)`，最后一根是 15:00 收盘集合竞价；
  没有成交的分钟补一根开高低收都等于上一分钟收盘、量为 0 的平 bar。
  秒K 显示最近 180 根有成交的秒 bar。
- 纵轴自适应：一根打到涨停的模拟成交会把价格区间拉爆、其余 K 线被压成一条线，所以纵轴用
  「相邻值最大跳空」识别异常值，按主体范围显示，超出的 bar 画到边界外并标一个黄色小三角。
- 横轴自适应：盘中早段（不足 240 分钟）横轴只铺到已经走完的部分，否则 K 线全挤在最左边一窄条；
  走满全天后再切回 09:30 / 10:30 / 11:30-13:00 / 14:00 / 15:00 的固定刻度。
