/* The homepage and settings share one allowlist of destinations. */
(() => {
  "use strict";
  const { read, esc, icon } = window.Roam;
  const key = "home-shortcuts";
  const defaults = ["calendar", "assistant", "tools"];
  const entries = [
    { id: "calendar", label: "活动日历", href: "#/calendar", icon: "calendar" },
    { id: "assistant", label: "地图助手", href: "#/map?trip=1&assistant=1", icon: "map" },
    { id: "tools", label: "漫游助手", href: "insights/#tools", icon: "grid" },
    { id: "watchlist", label: "我的片单", href: "#/discover?mode=saved", icon: "heart" },
    { id: "topics", label: "我的专题", href: "#/my-topics", icon: "grid" },
    { id: "notices", label: "情报收藏", href: "#/library?scope=saved", icon: "heart" },
    { id: "characters", label: "角色识图", href: "insights/#characters", icon: "search" },
    { id: "daily", label: "今日牌局", href: "#/tiles?mode=daily", icon: "grid" },
  ];
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const limit = defaults.length;

  function selection() {
    const stored = read(key, defaults);
    if (!Array.isArray(stored)) return defaults.slice();
    const picked = new Set();
    return Array.from({ length: limit }, (_, index) => {
      const id = stored[index];
      if (!byId.has(id) || picked.has(id)) return "";
      picked.add(id);
      return id;
    });
  }

  function save(slots) {
    if (!Array.isArray(slots) || slots.length !== limit || slots.some((id) => id !== "" && !byId.has(id))) return false;
    const used = slots.filter(Boolean);
    if (used.length !== new Set(used).size) return false;
    try {
      localStorage.setItem("roam." + key, JSON.stringify(slots));
      return true;
    } catch {
      return false;
    }
  }

  function render() {
    const links = selection().filter(Boolean).map((id) => {
      const entry = byId.get(id);
      return `<a href="${esc(entry.href)}">${icon(entry.icon)} <span>${esc(entry.label)}</span></a>`;
    });
    return `<nav class="home-shortcuts" aria-label="首页快捷入口"${links.length ? "" : " hidden"}>${links.join("")}</nav>`;
  }

  window.RoamHomeShortcuts = { entries, defaults, selection, save, render };
})();
