/* 网络延迟时先查随站目录。输入片名只做本机提示，提交搜索后才查询在线资料。 */
(() => {
  "use strict";
  const digits = "零一二三四五六七八九十";
  const numerals = { ii: "2", iii: "3", iv: "4", 贰: "2", 貳: "2", 叁: "3" };
  function seasonNumber(match, n) {
    if (/^\d+$/.test(n)) return String(Number(n));
    if (n.length === 1) return String(digits.indexOf(n));
    if (!/^[一二三四五六七八九]?十[一二三四五六七八九]?$/u.test(n)) return match;
    const [tens, units] = n.split("十");
    return String((digits.indexOf(tens) || 1) * 10 + digits.indexOf(units));
  }
  const key = (value) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/^海[贼賊]王/u, "航海王")
    .replace(/第?([一二三四五六七八九十]{1,3}|[0-9]{1,2})季/gu, seasonNumber)
    .replace(/第([一二三四五六七八九十]{1,3}|[0-9]{1,2})部/gu, seasonNumber)
    .replace(/(?<=[一-鿿]{2})(?:season|s)0?([0-9]{1,2})$/u, "$1")
    .replace(/(?<=[一-鿿]{2})(iii|ii|iv|[贰貳叁])(?=$|[一-鿿])/gu, (_, n) => numerals[n]);
  const searchNames = new WeakMap();
  const filmLabel = /剧场版|劇場版|动画电影|動畫電影|大电影|大電影/u;

  // 只剥离明确的分季后缀，不以几个相同的字判定两部作品属于同一个系列。
  function seriesStem(title) {
    return key(title.normalize("NFKC").replace(/(?:第[一二三四五六七八九十\d]+季(?:\s*Part\s*\d+)?|[上下]半季|新?年番\d*|特别篇\d*)$/iu, ""));
  }

  async function firstWithin(task, ms) {
    let timer;
    try {
      return await Promise.race([task, new Promise(resolve => { timer = setTimeout(resolve, ms); })]);
    } finally {
      clearTimeout(timer);
    }
  }

  function relevance(item, query, parts) {
    let names = searchNames.get(item);
    if (!names) {
      const aliases = Array.isArray(item.aliases) ? item.aliases : [];
      names = [item.title, item.original, item.shelfTitle, ...aliases].filter(Boolean).map(key);
      searchNames.set(item, names);
    }
    if (names.includes(query)) return 0;
    const matches = (name, prefix = false) => {
      const start = name.indexOf(query);
      return start >= 0 && (!prefix || start === 0) &&
        !(/\d$/.test(query) && /\d/.test(name[start + query.length]));
    };
    if (names.some((name) => matches(name.replace(filmLabel, ""), true) ||
      (parts.length > 1 && parts.every((part) => name.includes(part))))) return 1;
    return names.some((name) => matches(name)) ? 2 : 3;
  }

  function premiere(left, right, today) {
    const stage = (date) => !/^\d{4}-\d{2}-\d{2}$/.test(date) ? 2 : date > today ? 1 : 0;
    const sortDate = row => row.date || (row.year ? row.year + "-01-01" : "");
    const before = sortDate(left), after = sortDate(right);
    const phase = stage(before);
    return phase - stage(after) || (phase === 0 ? after.localeCompare(before) : before.localeCompare(after));
  }

  function matchTerms(keyword) {
    const release = /^(.+?)(?:\s+|\s*\()((?:19|20)[0-9]{2})(?:年版|版|年)?\)?$/u.exec(keyword.normalize("NFKC").trim());
    if (release) keyword = release[1].trim();
    const query = key(keyword);
    const parts = keyword.split(/\s+/).map(key).filter(Boolean);
    if (/^\d+$/.test(parts.at(-1))) parts.length = 0;
    return { query, parts, year: release?.[2] };
  }

  const releasedIn = (item, year) => !year || String(item.year || item.date || "").slice(0, 4) === year;
  function titleRanker(keyword) {
    const { query, parts, year } = matchTerms(keyword);
    return item => query && releasedIn(item, year) ? relevance(item, query, parts) : 3;
  }
  function titleMatcher(keyword) {
    const rank = titleRanker(keyword);
    return item => rank(item) < 3;
  }

  function records(shelves, { keyword, tag, searchOrder, page, today }) {
    const { query, parts, year } = matchTerms(keyword);
    const matches = new Map();
    if (query) {
      for (const shelf of shelves) {
        for (const item of shelf.items) {
          if (!Number.isSafeInteger(item?.id) || item.id <= 0 || !item.title || !releasedIn(item, year) ||
            (tag && !item.tags?.includes(tag))) continue;
          const rank = relevance(item, query, parts);
          const previous = matches.get(item.id);
          if (rank < (previous?.rank ?? 3)) matches.set(item.id, { item, rank });
        }
      }
    }
    const ordered = [...matches.values()];
    const stronger = ordered.some(({ rank }) => rank < 2);
    const selected = stronger ? ordered.filter(({ rank }) => rank < 2) : ordered;
    selected.sort((a, b) => {
      const recency = premiere(a.item, b.item, today);
      const heat = (b.item.collected || 0) - (a.item.collected || 0);
      const match = a.rank - b.rank;
      if (searchOrder === "latest") return recency || match || heat;
      if (searchOrder === "heat") return heat || match || recency;
      if (searchOrder === "suggest") return match || a.item.title.length - b.item.title.length || heat || recency;
      const extra = row => /动态漫|Q版|小剧场/u.test(row.title) && !/动态漫|q版|小剧场/u.test(query);
      return match || extra(a.item) - extra(b.item) || recency || heat;
    });
    const total = selected.length;
    const sheet = Math.min(Math.max(1, page || 1), Math.max(1, Math.ceil(total / 12)));
    return {
      items: selected.slice((sheet - 1) * 12, sheet * 12).map(({ item }) => item),
      total, page: sheet, more: sheet * 12 < total, localFallback: true, incomplete: true,
    };
  }

  function createReader(request, today, connectedNow = () => navigator.onLine) {
    let offlineQuery;
    let library;
    async function shelves(signal) {
      if (library) return library;
      const sources = ["featured-shelf", "national-shelf", "animation-index"]
        .map(file => request("data/" + file + ".json", signal));
      const results = await Promise.allSettled([...sources, globalThis.RoamPlatforms?.titleIndex(request, signal)]);
      signal.throwIfAborted();
      const [featured, national, domestic, platforms] = results.map(result => result.value);
      const list = value => Array.isArray(value) ? value : [];
      const rows = new Map();
      for (const item of [...list(domestic?.works), ...list(platforms), ...list(domestic?.items),
                          ...list(national?.items), ...list(featured?.items)]) {
        if (!Number.isSafeInteger(item?.id) || item.id < 1 || typeof item.title !== "string" || !item.title) continue;
        const prior = rows.get(item.id);
        const aliases = [...list(prior?.aliases), prior?.title, ...list(item.aliases),
          ...list(domestic?.aliases?.[item.id])].filter(name => typeof name === "string" && name && name !== item.title);
        rows.set(item.id, {
          ...prior, ...item, aliases: [...new Set(aliases)], year: item.year || item.date?.slice(0, 4) || prior?.year,
          url: "https://bgm.tv/subject/" + item.id,
        });
      }
      const items = [...rows.values()];
      if ([featured?.items, national?.items, domestic?.items, platforms].every(value => list(value).length)) library = items;
      return items;
    }

    async function suggest(keyword, signal) {
      if (!key(keyword)) return [];
      const items = await shelves(signal);
      const result = records([{ items }], { keyword, page: 1, searchOrder: "suggest", today: today() });
      return [...new Set(result.items.map(item => item.title))].slice(0, 8);
    }

    async function editions(id, signal) {
      const topic = globalThis.RoamWorkView?.topicForSubject(id);
      const rows = await shelves(signal);
      if (topic) {
        const ids = new Set(topic.versions.map(row => row.id));
        return rows.filter(row => ids.has(row.id));
      }
      const item = rows.find(row => row.id === Number(id));
      if (!item) return [];
      const stem = seriesStem(item.title);
      if (stem.length < 2) return [];
      return rows.filter(row => seriesStem(row.title) === stem);
    }

    async function featured(signal) {
      try {
        return await request("/api/catalog?mode=featured&view=all", signal);
      } catch (error) {
        signal.throwIfAborted();
        const shelf = await request("data/featured-shelf.json", signal);
        if (!Array.isArray(shelf.items)) throw error;
        return { ...shelf, stale: true, localFallback: true };
      }
    }

    // 在线先到就直接展示，不让平台索引的下载挡住已经到达的结果。
    async function firstResponse(online, signal, retry) {
      if (!retry && library) return { rows: library };
      const fast = retry ? await online : await firstWithin(online, 180);
      signal.throwIfAborted();
      if (fast) return { live: fast };
      const site = shelves(signal).then(rows => ({ rows }));
      const result = await Promise.race([site, online.then(live => live ? { live } : site)]);
      signal.throwIfAborted();
      return result;
    }

    async function subject(id, signal, retry = false) {
      const path = "/api/subject/" + encodeURIComponent(id);
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
      let waiting = true;
      const online = request(path, deadline, retry)
        .then(data => !deadline.aborted && data?.item?.id === Number(id) ? data : null, () => null)
        .finally(() => { waiting = false; });
      const { live, rows } = await firstResponse(online, signal, retry);
      if (live) return live;
      const item = rows.find(row => row.id === Number(id));
      const result = item && waiting ? null : await online;
      signal.throwIfAborted();
      if (result) return result;
      if (item) return { item, stale: true, incomplete: true, localFallback: true,
        source: "站内片单", pending: waiting ? online : null };
      throw new Error("暂时读不到这部作品的资料，请稍后再试。");
    }

    async function readWorks(args, state, signal, retry) {
      const path = "/api/catalog?" + args;
      if (state.mode !== "search" || !state.keyword) return request(path, signal);
      const query = JSON.stringify([state.keyword, state.tag]);
      const deadline = AbortSignal.timeout(12_000);
      const connected = connectedNow();
      let waiting = connected && (retry || query !== offlineQuery);
      const online = waiting ? request(path, AbortSignal.any([signal, deadline]), retry)
        .then((data) => {
          if (!Array.isArray(data?.items)) return null;
          if (!signal.aborted) offlineQuery = data.localFallback ? query : undefined;
          return data;
        }, () => null).finally(() => { waiting = false; }) : Promise.resolve(null);
      const { live, rows: source } = await firstResponse(online, signal, retry);
      if (live) return live;
      const site = source.length ? records([{ items: source }], { ...state, page: +args.get("page"), today: today() }) : null;
      if (!retry && waiting && site && state.page <= Math.max(1, Math.ceil(site.total / 6)))
        return { ...site, pending: online };
      const found = await online;
      signal.throwIfAborted();
      if (found) return found;
      if (site) {
        offlineQuery = connected ? query : undefined;
        return site;
      }
      throw new Error("站内片单暂时读不到，可以稍后重试。");
    }

    return {
      readWorks, subject, featured, suggest, editions, shelves,
      useShelf: (state) => { offlineQuery = JSON.stringify([state.keyword, state.tag]); },
      isOffline: () => Boolean(offlineQuery),
    };
  }

  globalThis.RoamCatalogSearch = { records, createReader, titleMatcher, titleRanker };
})();
