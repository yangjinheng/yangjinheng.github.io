"""把 data/zb-<code>.csv（stock_base.zb 原始导出）转成 js/data/<code>.js 里的 JSON 逐笔。

CSV 由 ClickHouse 导出，列顺序：
  time_int, ctype, price, volume, side, type, ordno, bidno, askno, seqno
  例如：
  curl -sS -u default:****** --data-binary "
    SELECT time_int, ctype, price, volume, side, type, ordno, bidno, askno, seqno
    FROM stock_base.zb WHERE date='2026-12-04' AND code='600519'
    ORDER BY seqno FORMAT CSVWithNames" http://10.10.0.150:8123/ > data/zb-600519.csv

输出是纯 JSON（挂在 window.ZB 上，file:// 下也能用 <script> 加载），每笔一行：
  kind 0 委托: [at, 0, side, market, priceCents, volume, ordNo]
  kind 1 成交: [at, 1, priceCents, volume, bidNo, askNo]
  kind 2 撤单: [at, 2, ordNo, volume]
at 是毫秒时刻（time_int），priceCents 是价格 × 100。
"""
import csv
import json
import os

META = {
    "001259": {"name": "利仁科技", "pclose": 3526, "zt": 3879, "dt": 3173},
    "600519": {"name": "贵州茅台", "pclose": 148500, "zt": 163350, "dt": 133650},
}

COLUMNS = ["time_int", "ctype", "price", "volume", "side", "type",
           "ordno", "bidno", "askno", "seqno"]


def cents(v):
    return int(round(float(v) * 100))


def encode(code):
    """CSV -> 每笔一行的 JSON 数组。"""
    path = os.path.join("data", "zb-" + code + ".csv")
    rows = []
    with open(path, newline="", encoding="utf-8") as f:
        reader = csv.reader(f)
        head = next(reader)
        col = {name: head.index(name) for name in COLUMNS}
        for row in reader:
            if not row:
                continue
            t = int(row[col["time_int"]])
            ct = row[col["ctype"]]
            pr = row[col["price"]]
            vol = int(row[col["volume"]])
            sd = row[col["side"]]
            ty = row[col["type"]]
            ordno = int(row[col["ordno"]] or 0)
            bidno = int(row[col["bidno"]] or 0)
            askno = int(row[col["askno"]] or 0)

            if ct in ("1", "2", "3"):
                side = 1 if sd.strip("\x00") == "S" else 0
                market = 1 if (ty == "1" and float(pr) == 0) else 0
                rows.append([t, 0, side, market, cents(pr), vol, ordno])
            elif ct == "5":
                rows.append([t, 1, cents(pr), vol, bidno, askno])
            elif ct == "4":
                target = bidno or askno or ordno
                rows.append([t, 2, target, vol])
            else:
                continue
    return rows


def main():
    out_dir = os.path.join("js", "data")
    os.makedirs(out_dir, exist_ok=True)
    for code, meta in META.items():
        rows = encode(code)
        body = ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows)
        js = (
            "// 2026-12-04 %s(%s) 逐笔（JSON），由 stock_base.zb 导出。\n"
            "// rows: kind 0 委托 [at,0,side,market,priceCents,volume,ordNo]\n"
            "//       kind 1 成交 [at,1,priceCents,volume,bidNo,askNo]\n"
            "//       kind 2 撤单 [at,2,ordNo,volume]\n"
            "window.ZB = window.ZB || {};\n"
            "window.ZB['%s'] = {\n"
            '  "code": "%s", "name": "%s", "date": "2026-12-04",\n'
            '  "pclose": %d, "zt": %d, "dt": %d, "count": %d,\n'
            '  "rows": [\n'
            "%s\n"
            "  ]\n"
            "};\n"
        ) % (meta["name"], code, code, code, meta["name"],
             meta["pclose"], meta["zt"], meta["dt"], len(rows), body)
        path = os.path.join(out_dir, code + ".js")
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(js)
        print(f"{code}: {len(rows)} ticks, js {len(js)/1024/1024:.2f} MB")


if __name__ == "__main__":
    main()
