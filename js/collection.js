/* 收藏读写与本地筛选。沿用旧片单格式，观看进度仍由 watchlist.js 维护。 */
(() => {
  "use strict";
  const A = window.Roam;
  const orders = [
    ["recent", "最近收藏"],
    ["title", "按名称"],
    ["year", "年份从新到旧"],
  ];
  const metadataKeys = ["title", "original", "image", "thumbnail", "date", "year", "format", "episodes"];
  const streamHosts = {
    bilibili: new Set(["bilibili.com", "www.bilibili.com"]),
    tencent: new Set(["v.qq.com"]),
    iqiyi: new Set(["www.iqiyi.com", "www.iq.com"]),
    youku: new Set(["list.youku.com", "v.youku.com", "www.youku.com"]),
  };

  function itemId(value) {
    if (typeof value === "string") {
      if (/^(?:tvmaze|bili)-[1-9]\d{0,8}$/.test(value)) return value;
      if (!/^\d+$/.test(value)) return null;
      value = Number(value);
    }
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function scheduleURL(value) {
    const id = itemId(value);
    if (typeof id === "string" && id.startsWith("bili-")) return "https://www.bilibili.com/bangumi/play/ss" + id.slice(5);
    return typeof id === "string" ? "https://www.tvmaze.com/shows/" + id.slice("tvmaze-".length) : "";
  }

  function streaming(item) {
    const id = itemId(item?.id);
    const release = item?.broadcast || item?.streaming;
    if (typeof id !== "string" || !Object.hasOwn(streamHosts, release?.platform)) return null;
    const fallback = scheduleURL(id);
    if (id.startsWith("bili-")) return { platform: "bilibili", url: fallback };
    let url;
    try { url = new URL(release.url); } catch { return { platform: release.platform, url: fallback }; }
    const official = url.protocol === "https:" && !url.username && !url.password &&
      streamHosts[release.platform].has(url.host) && url.pathname !== "/";
    return { platform: release.platform, url: official ? url.origin + url.pathname : fallback };
  }

  function entry(item) {
    const id = itemId(item?.id);
    if (!id) return null;
    const stream = streaming(item);
    if (typeof id === "string" && !stream) return null;
    const metadata = Object.fromEntries(metadataKeys.map((key) => [key, item[key]]));
    for (const field of ["aliases", "tags"]) {
      if (Array.isArray(item[field])) metadata[field] = item[field]
        .filter(name => typeof name === "string" && name.length <= 160).slice(0, 32);
    }
    return stream ? { id, ...metadata, streaming: stream } : { id, ...metadata };
  }

  function read() {
    const stored = A.read("catalog-books", []),
      seen = new Set();
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) return [];
      const item = entry(row);
      if (!item || seen.has(item.id)) return [];
      seen.add(item.id);
      return [{ ...row, ...item }];
    });
  }

  function toggle(item, { silent = false } = {}) {
    const itemToSave = entry(item);
    if (!itemToSave) return null;
    const id = itemToSave.id;
    const previous = read(),
      exists = previous.some((row) => row.id === id);
    const saved = exists
      ? previous.filter((row) => row.id !== id)
      : [itemToSave, ...previous];
    A.save("catalog-books", saved);
    if (read().some((row) => row.id === id) === exists) {
      A.toast("片单未能保存，请检查浏览器的本地存储");
      return null;
    }
    if (!silent) A.toast(exists ? "已从片单移除" : "已加入我的片单");
    if (!exists) window.RoamRecommendations?.recordWork(itemToSave, [], { interest: "saved" });
    return !exists;
  }

  function refresh(item) {
    const previous = read(), index = previous.findIndex((row) => row.id === item.id);
    if (index < 0) return;
    const saved = previous[index];
    const metadata = Object.fromEntries(
      metadataKeys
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
  function filter(items, query = "", catalog) {
    const terms = normalized(query).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return items.slice();
    const matches = window.RoamCatalogSearch?.titleMatcher(query);
    return items.filter((item) => {
      const indexed = catalog?.get(item.id);
      if (matches && (matches(item) || (indexed && matches(indexed)))) return true;
      const text = normalized(
        [item.title, item.original, item.year, item.format, item.aliases, item.tags]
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
  window.RoamCollection = { read, toggle, refresh, filter, sort, orders, itemId, streaming, scheduleURL };
})();
