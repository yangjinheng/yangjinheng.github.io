(() => {
  const root = document.documentElement;
  const toggle = document.getElementById("theme-toggle");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const THEME_KEY = "site-nav-theme";

  function applyTheme(theme) {
    root.dataset.theme = theme;
    if (themeColor) {
      themeColor.setAttribute("content", theme === "dark" ? "#0b0d10" : "#f7f8fa");
    }
    if (toggle) {
      toggle.setAttribute(
        "aria-label",
        theme === "dark" ? "切换到浅色模式" : "切换到深色模式",
      );
      toggle.setAttribute("aria-pressed", String(theme === "dark"));
    }
  }

  applyTheme(root.dataset.theme === "dark" ? "dark" : "light");

  toggle?.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* 忽略隐私模式下的存储失败 */
    }
  });
})();
