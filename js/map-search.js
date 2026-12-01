/* Match public activity data locally and prepare a separate public place query. */
(() => {
  "use strict";
  const searchLead = /^(?:(?:请(?:帮我)?|帮我|麻烦|(?:我)?想(?:要|看|找|查|搜)?|有没有|有沒有|能不能|可以|查找|查看|查询|查詢|查一下|搜一下|搜索|搜尋|搜|找一下|寻找|尋找|找|看看|关于|關於)\s*)+/u;
  const searchTail = /(?:\s*(?:(?:还有哪些|有哪些|有什么|有什麼)(?:活动|活動|场馆|場館)?|在哪里|在哪裡|在哪|怎么找|怎麼找|的信息|的資訊|的资料|的資料|吗|嗎|呢|吧|谢谢|謝謝))*$/u;
  const relatedTail = /(?:[的之]?\s*)?(?:相关|相關|有关|有關)\s*(?:(?:的)?\s*(?:公开活動|公开活动|线下活动|線下活動|活动|活動|作品|地点|地點|场馆|場館|内容|內容|资讯|資訊|信息|資料))?\s*$/u;
  const genericTail = /\s*(?:的(?:活动|活動|场馆|場館|地点|地點|作品))$/u;
  const edgePunctuation = /^[\s,，。;；:：、·!?！？]+|[\s,，。;；:：、·!?！？]+$/gu;
  const cityEnding = /(?:特别行政区|特別行政區|自治州|地区|地區|市|县|縣|州|都|府)$/u;
  const venueEnding = /(?:馆|館|中心|剧院|劇院|剧场|劇場|公园|公園|广场|廣場|影院|影城|书店|書店|博物院|会展|會展)(?:\([^)]+\))?$/u;
  const connectors = new Set(["的", "和", "与", "與", "及", "以及"]);
  const kinds = [
    "电影首映", "電影首映", "粉丝见面会", "粉絲見面會", "周年纪念展", "週年紀念展",
    "动漫展", "動漫展", "音乐剧", "音樂劇", "舞台剧", "舞台劇", "演唱会", "演唱會",
    "快闪店", "快閃店", "主题展", "主題展", "主题店", "主題店", "联名展", "聯名展",
    "音乐会", "音樂會", "漫展", "话剧", "話劇", "快闪", "快閃", "展览", "展覽", "展会", "展會", "演出",
  ];
  const clean = (value) => typeof value === "string" ? value.normalize("NFKC").trim() : "";
  const key = (value) => clean(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const trimmed = (value) => value.replace(edgePunctuation, "");
  const withoutTail = (value) => trimmed(value.replace(searchTail, "").replace(relatedTail, "").replace(genericTail, ""));
  const publicQuery = (value) => window.RoamMapState.safeQuery(value)
    ? window.RoamMapLanguage.publicQuery(value) : "";
  const namesOf = (work) => typeof work === "string" ? [work] : [
    work?.title, work?.original, ...(Array.isArray(work?.aliases) ? work.aliases : []),
  ];

  function candidateNames(works) {
    const names = new Set();
    const aliases = new Map();
    for (const work of [...(window.Roam?.contentWorks || []), ...works]) {
      if (work === "all" || work?.id === "general") continue;
      const given = namesOf(work).map(key).filter((name) => name.length >= 2);
      given.forEach((name) => names.add(name));
      if (work?.id && given.length)
        aliases.set(work.id, [...new Set([...(aliases.get(work.id) || []), ...given])]);
    }
    return { aliases, names };
  }

  function splitCity(value, city, cities, workNames) {
    if (workNames.has(key(value))) return { city: "", remainder: value, keepName: false };
    const entries = [city, ...cities].map((entry) => clean(typeof entry === "string" ? entry : entry?.name));
    const aliases = new Map();
    for (const name of entries) {
      if (!name || name === "all" || !/^[\p{L}]{2,18}$/u.test(name)) continue;
      const short = name.replace(cityEnding, "");
      aliases.set(name, name);
      if (short.length >= 2 && !aliases.has(short)) aliases.set(short, name);
    }
    const text = value.replace(/^在\s*/u, "");
    for (const [alias, name] of [...aliases].sort(([left], [right]) => right.length - left.length)) {
      if (!text.startsWith(alias)) continue;
      const rest = text.slice(alias.length);
      const separated = /^[\s\p{P}]|^(?:的|范围内|範圍內)/u.test(rest) ||
        searchLead.test(rest) || kinds.some((kind) => rest.startsWith(kind));
      const remainder = trimmed(rest.replace(/^(?:的|范围内|範圍內)?\s*/u, "").replace(searchLead, ""));
      const venue = venueEnding.test(rest);
      const explicit = !rest || value !== text || separated || venue || /[市县縣]$/.test(alias) ||
        [...workNames].some((work) => key(remainder).startsWith(work));
      if (explicit) return { city: name, remainder, keepName: venue && !separated };
    }
    return { city: "", remainder: value, keepName: false };
  }

  function splitKinds(fragment) {
    for (const kind of kinds) {
      if (fragment === kind) return [fragment];
      if (fragment.endsWith(kind) && fragment.length >= kind.length + 2)
        return [fragment.slice(0, -kind.length).replace(/(?:以及|[的和与與及])$/u, ""), kind];
      if (fragment.startsWith(kind) && fragment.length >= kind.length + 2)
        return [kind, fragment.slice(kind.length).replace(/^(?:以及|[的和与與及])/u, "")];
    }
    return [fragment];
  }

  function evidence(event, names) {
    return [
      [0, 10, [key(event.title)]],
      [20, 25, [
        ...[event.workTitle, event.series, event.subjectTitle, event.anime].map(key),
        ...(names.aliases.get(event.work) || []),
      ]],
      [30, 34, [key(event.venue)]],
      [40, 44, [event.type, event.category, ...(Array.isArray(event.keywords) ? event.keywords : [])].map(key)],
      [48, 52, [key(event.address)]],
      [56, 60, [key(event.description), key(event.excerpt)]],
    ];
  }

  function score(query, fields) {
    if (!query) return Infinity;
    for (const [equal, includes, values] of fields) {
      if (values.some((value) => value === query)) return equal;
      if (values.some((value) => value.includes(query))) return includes;
    }
    return Infinity;
  }

  function prepare(value, { city = "", cities = [], works = [] } = {}) {
    const input = typeof value === "string" ? value : "";
    const empty = !input.trim();
    const query = empty ? "" : publicQuery(input);
    const blocked = !empty && !query;
    const fallback = { rank: () => empty ? 0 : Infinity, suggestions: () => [],
      requestedCity: "", venueQuery: "", valid: !blocked, empty };
    if (!query) return fallback;

    const names = candidateNames(works);
    const visible = trimmed(query);
    const withoutLead = withoutTail(trimmed(visible.replace(searchLead, "")));
    const place = splitCity(withoutLead, city, cities, names.names);
    const requestedKey = key(place.city);
    function cityMatches(event) {
      const actual = key(event?.city);
      return !requestedKey || actual === requestedKey || actual.replace(cityEnding, "") === requestedKey ||
        requestedKey.replace(cityEnding, "") === actual;
    }
    const termText = trimmed(withoutTail(place.remainder).replace(/(?:相关|相關|有关|有關)\s*的?/gu, " "));
    const whole = key(termText), literal = key(visible);
    if (!whole) return { ...fallback, requestedCity: place.city,
      rank: (event) => !place.remainder && place.city && cityMatches(event) ? 0
        : key(event?.title) === literal && literal ? 0 : Infinity };
    const parts = termText.split(/[\s《》〈〉「」『』“”‘’"'、,，;；·：:|()（）]+/u).filter(Boolean);
    const terms = [...new Set((names.names.has(whole) ? [termText] : parts.flatMap(splitKinds))
      .map(key).filter((term) => term && !connectors.has(term)))];
    const cleanedVenue = place.keepName ? withoutLead.replace(/^在\s*/u, "") : termText;
    const venueQuery = publicQuery(trimmed(cleanedVenue).replace(/[《》〈〉「」『』“”‘’"']/gu, ""));
    const cache = new WeakMap();
    function compare(event) {
      if (!event || typeof event !== "object" || !cityMatches(event))
        return { relevance: Infinity, related: Infinity };
      if (cache.has(event)) return cache.get(event);
      const fields = evidence(event, names);
      const direct = Math.min(score(literal, fields), score(whole, fields));
      const parts = terms.map((term) => score(term, fields));
      const weakest = Math.max(...parts);
      const all = terms.length > 1 && Number.isFinite(weakest)
        ? 11 + weakest / 4 + parts.reduce((sum, rank) => sum + rank, 0) / (terms.length * 100)
        : Infinity;
      const result = { relevance: Math.min(direct, all),
        related: Math.min(...parts.filter((_, index) => terms[index].length >= 2)) };
      cache.set(event, result);
      return result;
    }

    function suggestions(events, limit = 4) {
      const suggestions = new Map();
      for (const event of events) {
        const { relevance, related } = compare(event);
        if (!Number.isFinite(relevance) && !Number.isFinite(related)) continue;
        for (const [index, value] of [event.title, event.venue].entries()) {
          const safe = publicQuery(value);
          const normalized = key(safe);
          if (!normalized || normalized === literal || normalized === whole) continue;
          const score = (Number.isFinite(relevance) ? relevance : related + 65) + index * 3;
          const previous = suggestions.get(normalized);
          if (!previous || score < previous.score) suggestions.set(normalized, { value: safe, score });
        }
      }
      return [...suggestions.values()].sort((a, b) => a.score - b.score)
        .slice(0, Number.isInteger(limit) ? Math.max(0, Math.min(limit, 8)) : 4).map(({ value }) => value);
    }

    return {
      ...fallback, requestedCity: place.city, venueQuery,
      rank: (event) => compare(event).relevance, suggestions,
    };
  }

  window.RoamMapSearch = { prepare };
})();
