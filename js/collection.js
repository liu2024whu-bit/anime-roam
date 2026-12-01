/* 收藏读写与本地筛选。沿用旧片单格式，观看进度仍由 watchlist.js 维护。 */
(() => {
  "use strict";
  const A = window.Roam;
  const orders = [
    ["recent", "最近收藏"],
    ["title", "按名称"],
    ["year", "年份从新到旧"],
  ];

  function read() {
    const stored = A.read("catalog-books", []),
      seen = new Set();
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) return [];
      const id =
        typeof row.id === "string" && /^\d+$/.test(row.id)
          ? Number(row.id)
          : row.id;
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return [];
      seen.add(id);
      return [{ ...row, id }];
    });
  }

  function toggle(item, { silent = false } = {}) {
    if (!Number.isSafeInteger(item?.id) || item.id <= 0) return null;
    const previous = read(),
      exists = previous.some((row) => row.id === item.id);
    const saved = exists
      ? previous.filter((row) => row.id !== item.id)
      : [
          {
            id: item.id,
            title: item.title,
            original: item.original,
            image: item.image,
            date: item.date,
            year: item.year,
            format: item.format,
            episodes: item.episodes,
          },
          ...previous,
        ];
    A.save("catalog-books", saved);
    if (read().some((row) => row.id === item.id) === exists) {
      A.toast("片单未能保存，请检查浏览器的本地存储");
      return null;
    }
    if (!silent) A.toast(exists ? "已从片单移除" : "已加入我的片单");
    return !exists;
  }

  function refresh(item) {
    const previous = read(), index = previous.findIndex((row) => row.id === item.id);
    if (index < 0) return;
    const saved = previous[index];
    const metadata = Object.fromEntries(
      ["title", "original", "image", "date", "year", "format", "episodes"]
        .filter((key) => item[key] && saved[key] !== item[key])
        .map((key) => [key, item[key]]),
    );
    if (!Object.keys(metadata).length) return;
    previous[index] = { ...saved, ...metadata };
    A.save("catalog-books", previous);
  }

  function normalized(value) {
    return String(value ?? "")
      .normalize("NFKC")
      .toLocaleLowerCase("zh-CN");
  }
  function filter(items, query = "") {
    const terms = normalized(query).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return items.slice();
    return items.filter((item) => {
      const text = normalized(
        [item.title, item.original, item.year, item.format]
          .filter(Boolean)
          .join(" "),
      );
      return terms.every((term) => text.includes(term));
    });
  }
  function sort(items, order = "recent") {
    const result = items.slice();
    if (order === "title")
      result.sort((a, b) =>
        String(a.title || "").localeCompare(String(b.title || ""), "zh-CN"),
      );
    else if (order === "year") {
      const year = (item) => Number(/^\d{4}/.exec(String(item.year || item.date || ""))?.[0]) || 0;
      result.sort((a, b) => year(b) - year(a));
    }
    return result;
  }
  window.RoamCollection = { read, toggle, refresh, filter, sort, orders };
})();
