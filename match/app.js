(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fmt = (cents) => (cents / 100).toFixed(2);
  const isTouch = () => window.matchMedia("(hover: none)").matches;

  // “原文”角标的提示文本，与正文分开，避免把长文本塞进 HTML 属性。
  const TIPS = {
    "sse-auction":
      "集合竞价时，成交价格的确定原则为：（一）可实现最大成交量的价格；（二）高于该价格的买入申报与低于该价格的卖出申报全部成交的价格；（三）与该价格相同的买方或卖方至少有一方全部成交的价格。两个以上申报价格符合上述条件的，使未成交量最小的申报价格为成交价格；仍有两个以上使未成交量最小的申报价格符合上述条件的，其中间价为成交价格。集合竞价的所有交易以同一价格成交。",
    "szse-auction":
      "集合竞价时，成交价的确定原则为：（一）可实现最大成交量；（二）高于该价格的买入申报与低于该价格的卖出申报全部成交；（三）与该价格相同的买方或卖方至少有一方全部成交。两个以上价格符合上述条件的，取在该价格以上的买入申报累计数量与在该价格以下的卖出申报累计数量之差最小的价格为成交价；买卖申报累计数量之差仍存在相等情况的，开盘集合竞价时取最接近即时行情显示的前收盘价的价格为成交价，盘中、收盘集合竞价时取最接近最近成交价的价格为成交价。集合竞价的所有交易以同一价格成交。",
    "sse-mo-1":
      "（一）最优5档即时成交剩余撤销申报，即该申报在对手方实时最优5个价位内以对手方价格为成交价逐次成交，剩余未成交部分自动撤销；",
    "sse-mo-2":
      "（二）最优5档即时成交剩余转限价申报，即该申报在对手方实时 5 个最优价位内以对手方价格为成交价逐次成交，剩余未成交部分按本方申报最新成交价转为限价申报；如该申报无成交的，按本方最优报价转为限价申报；如无本方申报的，该申报撤销；",
    "sse-mo-3":
      "（三）本方最优价格申报，即该申报以其进入交易主机时，集中申报簿中本方最优报价为其申报价格。本方最优价格申报进入交易主机时，集中申报簿中本方无申报的，申报自动撤销；",
    "sse-mo-4":
      "（四）对手方最优价格申报，即该申报以其进入交易主机时，集中申报簿中对手方最优报价为其申报价格。对手方最优价格申报进入交易主机时，集中申报簿中对手方无申报的，申报自动撤销；",
    "szse-mo-1": "对手方最优价格申报，以申报进入交易主机时集中申报簿中对手方队列的最优价格为其申报价格。",
    "szse-mo-2": "本方最优价格申报，以申报进入交易主机时集中申报簿中本方队列的最优价格为其申报价格。",
    "szse-mo-3":
      "最优五档即时成交剩余撤销申报，以对手方价格为成交价，与申报进入交易主机时集中申报簿中对手方最优五个价位的申报队列依次成交，未成交部分自动撤销。",
    "szse-mo-4":
      "即时成交剩余撤销申报，以对手方价格为成交价，与申报进入交易主机时集中申报簿中对手方所有申报队列依次成交，未成交部分自动撤销。",
    "szse-mo-5":
      "全额成交或撤销申报，以对手方价格为成交价，如与申报进入交易主机时集中申报簿中对手方所有申报队列依次成交能够使其完全成交的，则依次成交，否则申报全部自动撤销。",
  };

  // ---------- 订单簿演示 ----------
  let nextId = 1;

  function makeOrders(list) {
    return list.map((item) => ({
      id: nextId++,
      side: item.side,
      priceCents: Math.round(item.price * 100),
      qty: item.qty,
    }));
  }

  function collectPreset() {
    return makeOrders([
      { side: "sell", price: 10.0, qty: 400 },
      { side: "sell", price: 10.01, qty: 500 },
      { side: "sell", price: 10.02, qty: 600 },
      { side: "sell", price: 10.03, qty: 300 },
      { side: "buy", price: 10.05, qty: 300 },
      { side: "buy", price: 10.04, qty: 500 },
      { side: "buy", price: 10.03, qty: 400 },
      { side: "buy", price: 10.02, qty: 600 },
    ]);
  }

  function continuousPreset() {
    return makeOrders([
      { side: "sell", price: 10.03, qty: 500 },
      { side: "sell", price: 10.04, qty: 600 },
      { side: "sell", price: 10.05, qty: 300 },
      { side: "buy", price: 10.02, qty: 400 },
      { side: "buy", price: 10.01, qty: 700 },
      { side: "buy", price: 10.0, qty: 900 },
    ]);
  }

  const state = {
    mode: "collect",
    side: "buy",
    collectOrders: collectPreset(),
    continuousOrders: continuousPreset(),
    collectHistory: [],
    continuousHistory: [],
    lastContinuous: "",
    flash: null,
    hover: null,
  };
  let flashTimer = null;

  function activeOrders() {
    return state.mode === "collect" ? state.collectOrders : state.continuousOrders;
  }

  function levels(target) {
    const map = new Map();
    for (const order of activeOrders()) {
      if (order.side !== target || order.qty <= 0) continue;
      map.set(order.priceCents, (map.get(order.priceCents) || 0) + order.qty);
    }
    return [...map.entries()]
      .map(([priceCents, qty]) => ({ priceCents, qty }))
      .sort((a, b) => (target === "buy" ? b.priceCents - a.priceCents : a.priceCents - b.priceCents));
  }

  function maxQty() {
    const all = [...levels("buy"), ...levels("sell")].map((level) => level.qty);
    return Math.max(1, ...all);
  }

  function barWidth(qty, max) {
    return `${Math.max(5, (qty / max) * 100).toFixed(1)}%`;
  }

  function candidates() {
    if (state.mode !== "collect") return [];
    const prices = [...new Set(state.collectOrders.map((order) => order.priceCents))].sort((a, b) => a - b);
    return prices.map((priceCents) => {
      let buy = 0;
      let sell = 0;
      for (const order of state.collectOrders) {
        if (order.side === "buy" && order.priceCents >= priceCents) buy += order.qty;
        if (order.side === "sell" && order.priceCents <= priceCents) sell += order.qty;
      }
      return { priceCents, buy, sell, volume: Math.min(buy, sell), unfilled: Math.abs(buy - sell) };
    });
  }

  function clearing() {
    const list = candidates();
    if (!list.length) return null;
    const topVolume = Math.max(...list.map((item) => item.volume));
    if (topVolume <= 0) return null;
    const top = list.filter((item) => item.volume === topVolume);
    const minUnfilled = Math.min(...top.map((item) => item.unfilled));
    const tied = top.filter((item) => item.unfilled === minUnfilled);
    return tied[Math.floor((tied.length - 1) / 2)];
  }

  function maxVolume() {
    if (state.mode !== "collect") return 0;
    return Math.max(0, ...candidates().map((item) => item.volume));
  }

  function hoverCandidate() {
    if (state.mode !== "collect" || !state.hover) return null;
    return candidates().find((item) => item.priceCents === state.hover.priceCents) || null;
  }

  function hoverIsMax() {
    const item = hoverCandidate();
    return !!item && maxVolume() > 0 && item.volume === maxVolume();
  }

  function history() {
    return state.mode === "collect" ? state.collectHistory : state.continuousHistory;
  }

  function lastPrice() {
    if (state.mode === "collect") {
      const result = clearing();
      return result ? result.priceCents : null;
    }
    const list = history();
    return list.length ? list[list.length - 1] : null;
  }

  function deltaCents() {
    const list = history();
    if (list.length < 2) return 0;
    return list[list.length - 1] - list[list.length - 2];
  }

  function priceTone() {
    const delta = deltaCents();
    return delta > 0 ? "up" : delta < 0 ? "down" : "";
  }

  function priceSub() {
    if (state.mode === "collect") {
      const result = clearing();
      return result ? `可成交量 ${result.volume} 股` : "暂无可成交量";
    }
    const bid = levels("buy")[0] || null;
    const ask = levels("sell")[0] || null;
    const parts = [];
    if (bid) parts.push(`买一 ${fmt(bid.priceCents)}`);
    if (ask) parts.push(`卖一 ${fmt(ask.priceCents)}`);
    if (bid && ask) parts.push(`价差 ${fmt(ask.priceCents - bid.priceCents)}`);
    return parts.length ? parts.join(" · ") : "暂无报价";
  }

  function spark() {
    const list = history();
    if (list.length < 2) return null;
    const min = Math.min(...list);
    const max = Math.max(...list);
    const span = max - min || 1;
    const width = 132;
    const height = 36;
    const pad = 4;
    const step = (width - pad * 2) / (list.length - 1);
    const points = list.map((price, index) => {
      const x = pad + index * step;
      const y = height - pad - ((price - min) / span) * (height - pad * 2);
      return [x, y];
    });
    const last = points[points.length - 1];
    return {
      points: points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      lastX: last[0],
      lastY: last[1],
      min,
      max,
    };
  }

  function collectSummary() {
    const result = clearing();
    if (!result) return "当前最高买价低于最低卖价，暂无可成交量；继续加入申报后再看。";
    const buyUnfilled = result.buy - result.volume;
    const sellUnfilled = result.sell - result.volume;
    return `参考成交价 ${fmt(result.priceCents)} 元，可成交量 ${result.volume} 股；买入未成交 ${buyUnfilled} 股，卖出未成交 ${sellUnfilled} 股。`;
  }

  // ---------- 渲染 ----------
  function renderHint() {
    $("demo-hint").textContent =
      state.mode === "collect"
        ? "所有申报先累计、不立即成交，系统按“最大成交量”原则实时计算参考成交价。条形长度表示该价位的申报量，加入新订单后观察参考价与订单簿的变化。"
        : "新申报进入后立即与对手方最优价逐笔成交，未成交部分留在订单簿。加入高于卖一价的买单或低于买一价的卖单，观察成交价与订单簿的移动。";
  }

  function renderPriceBoard() {
    const board = $("priceboard");
    const price = lastPrice();
    $("price-label").textContent = state.mode === "collect" ? "参考成交价" : "最新成交价";
    $("price-value").textContent = price !== null ? fmt(price) : "—";

    const delta = deltaCents();
    const deltaEl = $("price-delta");
    if (delta) {
      deltaEl.hidden = false;
      deltaEl.textContent = `${delta > 0 ? "▲" : "▼"} ${fmt(Math.abs(delta))}`;
      deltaEl.className = `price-delta ${delta > 0 ? "up" : "down"}`;
    } else {
      deltaEl.hidden = true;
    }

    $("price-sub").textContent = priceSub();
    const tone = priceTone();
    board.classList.toggle("up", tone === "up");
    board.classList.toggle("down", tone === "down");

    const line = spark();
    if (line) {
      $("spark-wrap").hidden = false;
      $("spark-empty").hidden = true;
      $("spark-line").setAttribute("points", line.points);
      $("spark-dot").setAttribute("cx", line.lastX);
      $("spark-dot").setAttribute("cy", line.lastY);
      $("spark-range").textContent = `${fmt(line.min)} – ${fmt(line.max)} 元`;
    } else {
      $("spark-wrap").hidden = true;
      $("spark-empty").hidden = false;
    }
  }

  function bookRow(side, level, isBest, max) {
    const priceCls = side === "buy" ? "bid" : "ask";
    const barCls = side === "buy" ? "buy" : "sell";
    const best = isBest ? `<span class="book-best">${side === "buy" ? "买一" : "卖一"}</span>` : "";
    const flashCls = isFlashing(side, level.priceCents) ? " is-flash" : "";
    return `<tr data-side="${side}" data-price="${level.priceCents}" class="book-row${flashCls}">
      <td class="book-price ${priceCls}">${fmt(level.priceCents)}${best}</td>
      <td class="book-qty"><span class="qty-bar ${barCls}" style="width:${barWidth(level.qty, max)}"></span><span class="qty-num">${level.qty}</span></td>
    </tr>`;
  }

  function bindBookEvents(tbody, side) {
    tbody.querySelectorAll("tr[data-price]").forEach((tr) => {
      const price = Number(tr.dataset.price);
      tr.addEventListener("mouseenter", () => {
        if (!isTouch()) setHover(side, price);
      });
      tr.addEventListener("mouseleave", () => {
        if (!isTouch()) clearHover();
      });
      tr.addEventListener("click", (event) => {
        if (!isTouch()) return;
        event.stopPropagation();
        toggleHover(side, price);
      });
    });
  }

  function renderBooks() {
    const max = maxQty();
    const buys = levels("buy");
    const sells = levels("sell");
    $("buy-body").innerHTML = buys.length
      ? buys.map((level, index) => bookRow("buy", level, index === 0, max)).join("")
      : '<tr><td colspan="2" class="match-empty">暂无买盘申报</td></tr>';
    $("sell-body").innerHTML = sells.length
      ? sells.map((level, index) => bookRow("sell", level, index === 0, max)).join("")
      : '<tr><td colspan="2" class="match-empty">暂无卖盘申报</td></tr>';
    bindBookEvents($("buy-body"), "buy");
    bindBookEvents($("sell-body"), "sell");
    applyHoverClasses();
  }

  function renderCandidates() {
    const calc = $("calc");
    if (state.mode !== "collect") {
      calc.hidden = true;
      return;
    }
    calc.hidden = false;
    const list = candidates();
    const result = clearing();
    $("calc-body").innerHTML = list
      .map((item) => {
        const isMax = result && item.priceCents === result.priceCents;
        return `<tr data-price="${item.priceCents}" class="${isMax ? "is-max" : ""}">
          <td>${fmt(item.priceCents)}</td>
          <td>${item.buy}</td>
          <td>${item.sell}</td>
          <td>${isMax ? `<strong>${item.volume}</strong>` : item.volume}</td>
        </tr>`;
      })
      .join("");
    $("calc-body")
      .querySelectorAll("tr[data-price]")
      .forEach((tr) => {
        const price = Number(tr.dataset.price);
        tr.addEventListener("mouseenter", () => {
          if (!isTouch()) setHover(null, price);
        });
        tr.addEventListener("mouseleave", () => {
          if (!isTouch()) clearHover();
        });
        tr.addEventListener("click", (event) => {
          if (!isTouch()) return;
          event.stopPropagation();
          toggleHover(null, price);
        });
      });
    applyHoverClasses();
  }

  function renderHoverNote() {
    const note = $("hover-note");
    if (state.mode !== "collect") {
      note.hidden = true;
      return;
    }
    note.hidden = false;
    const item = hoverCandidate();
    if (!item) {
      note.classList.remove("is-max");
      const idle = isTouch()
        ? "点按订单簿或候选价格：蓝色标出该价位可参与撮合的申报，琥珀色表示能促成最大成交量。"
        : "将鼠标移到订单簿或候选价格上：蓝色标出该价位可参与撮合的申报，琥珀色表示能促成最大成交量。";
      note.innerHTML = `<span class="hover-idle">${idle}</span>`;
      return;
    }
    const isMax = hoverIsMax();
    note.classList.toggle("is-max", isMax);
    const badge = isMax
      ? '<span class="hover-badge max">最大成交量价位</span>'
      : `<span class="hover-badge">最大可成交量 ${maxVolume()} 股</span>`;
    note.innerHTML = `<span class="hover-price">${fmt(item.priceCents)} 元</span>
      <span>买入累计 ${item.buy} 股 · 卖出累计 ${item.sell} 股 · 可成交 <strong>${item.volume}</strong> 股</span>
      ${badge}`;
  }

  function renderResult() {
    const el = $("demo-result");
    if (state.mode === "collect") {
      el.innerHTML = `<strong>集合竞价参考结果：</strong>${collectSummary()}`;
    } else {
      el.innerHTML = `<strong>最近一笔申报：</strong>${
        state.lastContinuous || "尚未加入新订单。加入一笔订单，这里会显示逐笔成交结果。"
      }`;
    }
  }

  function renderAll() {
    renderHint();
    renderPriceBoard();
    renderBooks();
    renderCandidates();
    renderResult();
    renderHoverNote();
  }

  // ---------- 悬浮/点按高亮 ----------
  function isCounterparty(target, priceCents) {
    const current = state.hover;
    if (state.mode !== "collect" || !current) return false;
    if (current.side === target) return false;
    return target === "buy" ? priceCents >= current.priceCents : priceCents <= current.priceCents;
  }

  function applyHoverClasses() {
    const isMax = hoverIsMax();
    document.querySelectorAll("#sell-body tr[data-price], #buy-body tr[data-price]").forEach((tr) => {
      const side = tr.dataset.side;
      const price = Number(tr.dataset.price);
      const hovered = !!state.hover && state.hover.side === side && state.hover.priceCents === price;
      const counterparty = isCounterparty(side, price);
      tr.classList.toggle("is-hover", hovered);
      tr.classList.toggle("is-counterparty", counterparty);
      tr.classList.toggle("is-max-hover", isMax && (hovered || counterparty));
    });
    document.querySelectorAll("#calc-body tr[data-price]").forEach((tr) => {
      const price = Number(tr.dataset.price);
      const hovered = !!state.hover && state.hover.priceCents === price;
      tr.classList.toggle("is-hover", hovered);
      tr.classList.toggle("is-max-hover", hovered && isMax);
    });
  }

  function setHover(side, priceCents) {
    if (state.mode !== "collect") return;
    state.hover = { side, priceCents };
    applyHoverClasses();
    renderHoverNote();
  }

  function clearHover() {
    if (!state.hover) return;
    state.hover = null;
    applyHoverClasses();
    renderHoverNote();
  }

  function toggleHover(side, priceCents) {
    if (state.hover && state.hover.side === side && state.hover.priceCents === priceCents) {
      clearHover();
    } else {
      setHover(side, priceCents);
    }
  }

  // ---------- 变化闪烁 ----------
  function isFlashing(side, priceCents) {
    return !!state.flash && state.flash.keys.includes(`${side}-${priceCents}`);
  }

  function flashLevels(keys) {
    state.flash = { keys, token: Date.now() };
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      state.flash = null;
      document.querySelectorAll(".match-book tbody tr.is-flash").forEach((tr) => tr.classList.remove("is-flash"));
    }, 750);
  }

  // ---------- 加入订单 ----------
  function addOrder() {
    const price = Number($("demo-price").value);
    const qty = Number($("demo-qty").value);
    const errorEl = $("demo-error");
    const showError = (message) => {
      errorEl.textContent = message;
      errorEl.hidden = false;
    };

    if (!Number.isFinite(price) || price <= 0) return showError("请输入有效的价格");
    if (!Number.isInteger(qty) || qty <= 0) return showError("数量需为正整数");
    if (qty > 1000000) return showError("单笔数量过大（上限 100 万股）");
    const priceCents = Math.round(price * 100);
    if (priceCents < 1) return showError("价格需大于 0");

    errorEl.hidden = true;
    state.hover = null;
    const side = state.side;

    if (state.mode === "collect") {
      state.collectOrders.push({ id: nextId++, side, priceCents, qty });
      const result = clearing();
      if (result) state.collectHistory.push(result.priceCents);
      flashLevels([`${side}-${priceCents}`]);
      renderAll();
      return;
    }

    // 连续竞价：先与对手方最优价逐笔成交，剩余部分留在订单簿。
    const trades = [];
    let remaining = qty;
    const opposite = side === "buy" ? "sell" : "buy";
    const matchable = state.continuousOrders
      .filter((order) => order.side === opposite && order.qty > 0)
      .sort((a, b) =>
        side === "buy"
          ? a.priceCents - b.priceCents || a.id - b.id
          : b.priceCents - a.priceCents || a.id - b.id,
      );

    for (const resting of matchable) {
      if (remaining <= 0) break;
      if (side === "buy" && resting.priceCents > priceCents) break;
      if (side === "sell" && resting.priceCents < priceCents) break;
      const take = Math.min(remaining, resting.qty);
      resting.qty -= take;
      remaining -= take;
      trades.push({ priceCents: resting.priceCents, qty: take });
    }

    state.continuousOrders = state.continuousOrders.filter((order) => order.qty > 0);
    if (remaining > 0) {
      state.continuousOrders.push({ id: nextId++, side, priceCents, qty: remaining });
    }

    const flashKeys = trades.map((trade) => `${opposite}-${trade.priceCents}`);
    if (remaining > 0) flashKeys.push(`${side}-${priceCents}`);
    flashLevels(flashKeys);
    if (trades.length) state.continuousHistory.push(trades[trades.length - 1].priceCents);

    const label = side === "buy" ? "买入" : "卖出";
    const tradeText = trades.length
      ? `成交 ${trades.map((trade) => `${fmt(trade.priceCents)} 元 × ${trade.qty} 股`).join("、")}`
      : "未成交";
    const restText =
      remaining > 0 ? `；剩余 ${remaining} 股进入${side === "buy" ? "买盘" : "卖盘"}` : "；全部成交";
    state.lastContinuous = `${label} ${fmt(priceCents)} 元 × ${qty} 股：${tradeText}${restText}。`;
    renderAll();
  }

  // ---------- 模式切换与重置 ----------
  function switchMode(next) {
    state.mode = next;
    state.side = "buy";
    state.flash = null;
    state.hover = null;
    if (flashTimer) {
      clearTimeout(flashTimer);
      flashTimer = null;
    }
    $("demo-side").value = "buy";
    $("demo-price").value = next === "collect" ? "10.06" : "10.05";
    $("demo-qty").value = next === "collect" ? "500" : "800";
    $("demo-error").hidden = true;
    document.querySelectorAll("[data-demo-mode]").forEach((btn) => {
      const active = btn.dataset.demoMode === next;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    renderAll();
  }

  function reset() {
    state.flash = null;
    state.hover = null;
    if (flashTimer) {
      clearTimeout(flashTimer);
      flashTimer = null;
    }
    if (state.mode === "collect") {
      state.collectOrders = collectPreset();
      const result = clearing();
      state.collectHistory = result ? [result.priceCents] : [];
    } else {
      state.continuousOrders = continuousPreset();
      state.continuousHistory = [];
      state.lastContinuous = "";
    }
    state.side = "buy";
    $("demo-side").value = "buy";
    $("demo-price").value = state.mode === "collect" ? "10.06" : "10.05";
    $("demo-qty").value = state.mode === "collect" ? "500" : "800";
    $("demo-error").hidden = true;
    renderAll();
  }

  // ---------- “原文”提示 ----------
  const tipEl = $("tip");
  let tipPinned = false;
  let tipAnchor = null;
  let tipText = "";

  function positionTip(anchorEl, text) {
    tipText = text;
    const rect = anchorEl.getBoundingClientRect();
    const margin = 12;
    const width = Math.min(400, window.innerWidth - margin * 2);
    if (window.innerWidth <= 640) {
      tipEl.classList.add("is-sheet");
      tipEl.classList.remove("is-top", "is-bottom");
      tipEl.style.left = "";
      tipEl.style.top = "";
      tipEl.style.width = "";
    } else {
      tipEl.classList.remove("is-sheet");
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
      const placement = window.innerHeight - rect.bottom < 170 ? "top" : "bottom";
      tipEl.style.left = `${left}px`;
      tipEl.style.top = placement === "bottom" ? `${rect.bottom + 8}px` : `${rect.top - 8}px`;
      tipEl.style.width = `${width}px`;
      tipEl.classList.toggle("is-top", placement === "top");
      tipEl.classList.toggle("is-bottom", placement === "bottom");
    }
    tipEl.textContent = text;
    tipEl.hidden = false;
  }

  function hideTip() {
    if (!tipPinned) tipEl.hidden = true;
  }

  function closeTip() {
    tipPinned = false;
    tipAnchor = null;
    tipEl.hidden = true;
  }

  document.querySelectorAll(".match-order-mark").forEach((mark) => {
    const text = TIPS[mark.dataset.tipKey] || "";
    mark.addEventListener("mouseenter", () => {
      if (!tipPinned) positionTip(mark, text);
    });
    mark.addEventListener("mouseleave", hideTip);
    mark.addEventListener("focus", () => {
      if (!tipPinned) positionTip(mark, text);
    });
    mark.addEventListener("blur", hideTip);
    mark.addEventListener("click", (event) => {
      event.stopPropagation();
      if (tipPinned && tipAnchor === mark) {
        closeTip();
        return;
      }
      tipPinned = true;
      tipAnchor = mark;
      positionTip(mark, text);
    });
  });

  function onViewportChange() {
    if (tipPinned && tipAnchor) {
      positionTip(tipAnchor, tipText);
      return;
    }
    tipEl.hidden = true;
  }

  window.addEventListener("scroll", onViewportChange, true);
  window.addEventListener("resize", onViewportChange);
  document.addEventListener("click", (event) => {
    if (!event.target.closest("tr[data-price]")) clearHover();
    closeTip();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeTip();
      clearHover();
    }
  });

  // ---------- 03 节算法切换 ----------
  document.querySelectorAll("[data-algo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const algo = btn.dataset.algo;
      document.querySelectorAll("[data-algo]").forEach((item) => {
        const active = item === btn;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", String(active));
      });
      document.querySelectorAll("[data-algo-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.algoPanel !== algo;
      });
    });
  });

  // ---------- 演示事件 ----------
  document.querySelectorAll("[data-demo-mode]").forEach((btn) => {
    btn.addEventListener("click", () => switchMode(btn.dataset.demoMode));
  });
  $("demo-reset").addEventListener("click", reset);
  $("demo-form").addEventListener("submit", (event) => {
    event.preventDefault();
    addOrder();
  });
  $("demo-side").addEventListener("change", () => {
    state.side = $("demo-side").value;
  });

  // ---------- 章节导航与阅读进度 ----------
  const progressEl = $("read-progress");
  const chips = Array.from(document.querySelectorAll(".section-chip"));
  const sections = chips
    .map((chip) => document.querySelector(chip.getAttribute("href")))
    .filter(Boolean);
  let readingQueued = false;

  function updateReading() {
    readingQueued = false;
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    progressEl.style.transform = `scaleX(${ratio})`;

    const line = window.scrollY + 140;
    let current = sections[0];
    sections.forEach((section) => {
      if (section.offsetTop <= line) current = section;
    });
    chips.forEach((chip) => {
      chip.classList.toggle(
        "is-active",
        chip.getAttribute("href") === `#${current.id}`,
      );
    });
  }

  function requestReading() {
    if (readingQueued) return;
    readingQueued = true;
    requestAnimationFrame(updateReading);
  }

  window.addEventListener("scroll", requestReading, { passive: true });
  window.addEventListener("resize", requestReading);
  updateReading();

  // ---------- 初始化 ----------
  state.collectHistory = clearing() ? [clearing().priceCents] : [];
  renderAll();
})();
