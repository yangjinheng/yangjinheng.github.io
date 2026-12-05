/* AI Home · 交互逻辑（无依赖） */
(() => {
  "use strict";

  const data = window.AI_HOME_DATA;
  if (!data || !Array.isArray(data.sites)) {
    console.error("AI_HOME_DATA 未加载：请确认 data.js 在 app.js 之前引入。");
    return;
  }

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;

  const els = {
    grid: $("grid"),
    filters: $("filters"),
    search: $("search"),
    searchClear: $("search-clear"),
    resultsMeta: $("results-count"),
    empty: $("empty"),
    resetFilters: $("reset-filters"),
    updated: $("updated"),
    themeToggle: $("theme-toggle"),
  };

  const categories = new Map(data.categories.map((category) => [category.id, category]));
  const state = { query: "", category: "all" };

  /* ---------- 主题 ---------- */
  const THEME_KEY = "ai-home-theme";
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");

  function readSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === "light" || saved === "dark" ? saved : null;
    } catch {
      return null;
    }
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    if (themeColorMeta) {
      themeColorMeta.setAttribute("content", theme === "dark" ? "#0a0a0a" : "#ffffff");
    }
    els.themeToggle.setAttribute(
      "aria-label",
      theme === "dark" ? "切换到浅色模式" : "切换到深色模式",
    );
    els.themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
  }

  function initTheme() {
    const saved = readSavedTheme();
    applyTheme(saved || (darkMedia.matches ? "dark" : "light"));
  }

  els.themeToggle.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* 忽略隐私模式下的存储异常 */
    }
    applyTheme(next);
  });

  darkMedia.addEventListener("change", (event) => {
    if (!readSavedTheme()) {
      applyTheme(event.matches ? "dark" : "light");
    }
  });

  /* ---------- 工具 ---------- */
  const escapeHtml = (value) =>
    String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);

  function getCategory(site) {
    return categories.get(site.category) || { id: "other", name: "其他" };
  }

  function getDomain(site) {
    if (site.domain) return site.domain;
    try {
      return new URL(site.url).hostname.replace(/^www\./, "");
    } catch {
      return site.url;
    }
  }

  // 返回带 <mark> 高亮的 DocumentFragment，避免直接拼接 HTML
  function highlight(text, query) {
    const fragment = document.createDocumentFragment();
    const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
    if (!terms.length) {
      fragment.append(text);
      return fragment;
    }

    const lower = text.toLowerCase();
    let cursor = 0;

    while (cursor < text.length) {
      let bestIndex = -1;
      let bestLength = 0;

      for (const term of terms) {
        const index = lower.indexOf(term, cursor);
        if (index === -1) continue;
        if (
          bestIndex === -1 ||
          index < bestIndex ||
          (index === bestIndex && term.length > bestLength)
        ) {
          bestIndex = index;
          bestLength = term.length;
        }
      }

      if (bestIndex === -1) break;
      if (bestIndex > cursor) fragment.append(text.slice(cursor, bestIndex));

      const mark = document.createElement("mark");
      mark.textContent = text.slice(bestIndex, bestIndex + bestLength);
      fragment.append(mark);
      cursor = bestIndex + bestLength;
    }

    if (cursor < text.length) fragment.append(text.slice(cursor));
    return fragment;
  }

  /* ---------- 筛选 ---------- */
  function matches(site) {
    if (state.category !== "all" && site.category !== state.category) return false;

    const query = state.query.trim().toLowerCase();
    if (!query) return true;

    const category = getCategory(site);
    const haystack = [
      site.name,
      site.description,
      getDomain(site),
      category.name,
      ...(site.tags || []),
    ]
      .join(" ")
      .toLowerCase();

    return query.split(/\s+/).every((term) => haystack.includes(term));
  }

  function updateFilterButtons() {
    els.filters.querySelectorAll("[data-category]").forEach((button) => {
      const active = button.dataset.category === state.category;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function updateMeta(count) {
    const category = state.category === "all" ? null : categories.get(state.category);
    const parts = [];

    if (category) parts.push(category.name);
    if (state.query) parts.push(`“${state.query}”`);
    parts.push(count ? `${count} 个站点` : "没有匹配的站点");

    els.resultsMeta.textContent = parts.join(" · ");
  }

  /* ---------- 渲染 ---------- */
  function createSite(site) {
    const article = document.createElement("article");
    article.className = "site";

    const mark = document.createElement("span");
    mark.className = "site__mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = site.name.trim().charAt(0).toUpperCase();

    const title = document.createElement("h3");
    title.className = "site__title";

    const titleLink = document.createElement("a");
    titleLink.href = site.url;
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.append(highlight(site.name, state.query));

    const arrow = document.createElement("span");
    arrow.className = "site__arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "\u2197\uFE0E";
    title.append(titleLink, arrow);

    const description = document.createElement("p");
    description.className = "site__desc";
    description.append(highlight(site.description, state.query));

    const meta = document.createElement("p");
    meta.className = "site__meta";

    const domain = document.createElement("span");
    domain.textContent = getDomain(site);
    meta.append(domain);

    (site.links || []).forEach((link) => {
      const separator = document.createElement("span");
      separator.className = "site__sep";
      separator.setAttribute("aria-hidden", "true");
      separator.textContent = "·";

      const anchor = document.createElement("a");
      anchor.href = link.url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = link.label;
      anchor.setAttribute("aria-label", `${link.label}：${site.name}（新窗口）`);

      meta.append(separator, anchor);
    });

    article.append(mark, title, description, meta);
    return article;
  }

  function render() {
    const results = data.sites.filter(matches);

    // 按分类分组：每个分类先渲染一行标题，条目再按每行两项排布；
    // 窄屏下 .site-row 退化为普通块级容器
    const groups = new Map();
    for (const site of results) {
      if (!groups.has(site.category)) groups.set(site.category, []);
      groups.get(site.category).push(site);
    }

    const order = data.categories.map((category) => category.id);
    for (const id of groups.keys()) {
      if (!categories.has(id)) order.push(id);
    }

    const nodes = [];
    for (const id of order) {
      const sites = groups.get(id);
      if (!sites || !sites.length) continue;

      const category = categories.get(id) || { id: "other", name: "其他" };
      const heading = document.createElement("h2");
      heading.className = "category-row";
      heading.textContent = category.name;
      nodes.push(heading);

      for (let index = 0; index < sites.length; index += 2) {
        const row = document.createElement("div");
        row.className = "site-row";
        row.append(...sites.slice(index, index + 2).map(createSite));
        nodes.push(row);
      }
    }

    els.grid.replaceChildren(...nodes);
    els.grid.hidden = results.length === 0;
    els.empty.hidden = results.length > 0;
    els.searchClear.hidden = els.search.value.length === 0;

    updateFilterButtons();
    updateMeta(results.length);
  }

  /* ---------- 事件 ---------- */
  els.search.addEventListener("input", () => {
    state.query = els.search.value.trim();
    render();
  });

  els.searchClear.addEventListener("click", () => {
    els.search.value = "";
    state.query = "";
    els.search.focus();
    render();
  });

  els.filters.addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    state.category = button.dataset.category;
    render();
  });

  els.resetFilters.addEventListener("click", () => {
    state.query = "";
    state.category = "all";
    els.search.value = "";
    render();
    els.search.focus();
  });

  document.addEventListener("keydown", (event) => {
    const active = document.activeElement;
    const typing =
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.isContentEditable);

    if (event.key === "/" && !typing) {
      event.preventDefault();
      els.search.focus();
      els.search.select();
    }

    if (event.key === "Escape" && active === els.search) {
      if (els.search.value) {
        els.search.value = "";
        state.query = "";
        render();
      } else {
        els.search.blur();
      }
    }
  });

  /* ---------- 初始化 ---------- */
  function init() {
    initTheme();
    els.updated.textContent = data.updated || "—";

    const chips = [{ id: "all", name: "全部" }, ...data.categories];

    els.filters.innerHTML = chips
      .map(
        (chip) => `
          <button
            type="button"
            class="chip${chip.id === "all" ? " is-active" : ""}"
            data-category="${escapeHtml(chip.id)}"
            aria-pressed="${chip.id === "all"}"
          >${escapeHtml(chip.name)}</button>
        `,
      )
      .join("");

    render();
  }

  init();
})();
