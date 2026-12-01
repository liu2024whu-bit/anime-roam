/* 从公开条目的题材和系列学习浏览偏好，记录及排序均在浏览器内完成。 */
(() => {
  "use strict";
  const storageKey = "roam.recommendations.v1";
  const linksKey = "roam.recommendations.catalog.v1";
  const day = 86_400_000;
  const keepDays = 60;
  const maxSignals = 48;
  const filmPrefix = /^(?:剧场版|劇場版|themovie)/u;
  const editionSuffix = /^(?:第[一二三四五六七八九十百零〇两\d]+[季期部章]|season\d+|part\d+|剧场版|劇場版|年番|特别篇|特別編|总集篇|総集編|ova)/u;
  const supplementaryTags = new Set(["总集篇", "总集编", "総集編", "特典", "动态漫画", "番外", "短片", "OVA", "OAD"]);
  const broadGenres = new Set(["奇幻", "冒险", "日常", "战斗", "热血", "青春", "搞笑"]);
  const genres = new Set([
    "冒险", "奇幻", "科幻", "治愈", "日常", "战斗", "热血", "运动", "音乐",
    "恋爱", "校园", "青春", "悬疑", "推理", "搞笑", "玄幻", "仙侠", "武侠",
    "美食", "机战", "穿越", "历史", "家庭", "公路片", "魔法少女",
  ]);
  const catalogKey = (type, id) => /^[1-9]\d{0,8}$/.test(String(id)) ? type + ":" + id : "";
  const workId = (value) => catalogKey("work", value) ? String(value) : "";
  const topicKey = (topic) => /^[a-z][a-z0-9-]{0,29}$/.test(topic || "") ? "topic:" + topic : "";
  const workTopic = (item) => globalThis.RoamCharacterSearch?.workKey?.(item);
  const identity = (name) => String(name ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

  function exactMatch(query, items) {
    const name = identity(query);
    if (!name || !Array.isArray(items)) return null;
    const matches = items.filter((item) => [item.title || item.name, item.original,
      ...(Array.isArray(item.aliases) ? item.aliases : []),
    ].some((value) => identity(value) === name));
    return matches.length === 1 ? matches[0] : null;
  }

  function genreKeys(item) {
    const tags = Array.isArray(item.tags) ? item.tags : [];
    return [...new Set(tags.filter((tag) => genres.has(tag)))].map((tag) => "genre:" + tag);
  }

  function validFeature(feature) {
    if (typeof feature !== "string") return false;
    return feature.startsWith("genre:") ? genres.has(feature.slice(6)) :
      /^(?:topic:[a-z][a-z0-9-]{0,29}|(?:credit|edition):[1-9]\d{0,8})$/.test(feature);
  }

  function recordGroup(entry) {
    const key = entry?.key;
    if (typeof key !== "string") return "";
    if (/^work:[1-9]\d{0,8}$/.test(key)) return "work";
    return /^(?:character:[1-9]\d{0,8}|person:[a-z0-9-]{1,30}:[a-z0-9-]{1,40})$/.test(key)
      ? "character" : "";
  }

  function stored() {
    let state;
    try { state = JSON.parse(localStorage.getItem(storageKey)); } catch {}
    return {
      enabled: state?.enabled !== false,
      entries: Array.isArray(state?.entries) ? state.entries : [],
    };
  }

  function read(now = Date.now(), state = stored()) {
    const { enabled } = state;
    const entries = enabled ? state.entries : [];
    const signals = entries.filter((entry) => recordGroup(entry) &&
      Number.isFinite(entry.updated) && entry.updated > now - keepDays * day &&
      entry.updated <= now && Number.isFinite(entry.hits) && entry.hits >= 1 &&
      Array.isArray(entry.features))
      .slice(-maxSignals)
      .map(({ key, updated, hits, features }) => ({
        key, updated, hits: Math.min(hits, 8),
        features: [...new Set(features.filter(validFeature))].slice(0, 12),
      }));
    return { enabled, entries: signals };
  }

  function write(state) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  function linkedCatalog(entries) {
    const ids = new Set(entries.flatMap(({ features }) => features)
      .filter((key) => key.startsWith("credit:") || key.startsWith("edition:"))
      .map((key) => key.slice(key.indexOf(":") + 1)));
    let rows;
    try { rows = JSON.parse(localStorage.getItem(linksKey)); } catch {}
    const catalog = new Map();
    for (const row of Array.isArray(rows) ? rows.slice(-maxSignals) : []) {
      const id = workId(row?.id);
      if (ids.has(id) && typeof row.title === "string" && row.title && row.title.length <= 180) {
        catalog.set(id, { id: Number(id), title: row.title });
      }
    }
    return catalog;
  }

  function storeCatalog(catalog) {
    try { localStorage.setItem(linksKey, JSON.stringify([...catalog.values()].slice(-maxSignals))); } catch {}
  }

  function observe(key, features, related = []) {
    if (!key) return;
    const now = Date.now();
    const state = read(now);
    if (!state.enabled) return;
    const previous = state.entries.find((entry) => entry.key === key);
    const memory = previous ? previous.hits * Math.pow(0.5, (now - previous.updated) / (21 * day)) : 0;
    const signal = {
      key, updated: now, hits: Math.min(8, memory + 1),
      features: [...new Set([...features, ...(previous?.features || [])].filter(validFeature))].slice(0, 12),
    };
    state.entries = [...state.entries.filter((entry) => entry.key !== key), signal].slice(-maxSignals);
    if (!write(state)) return;
    const catalog = linkedCatalog(state.entries);
    for (const { id, title } of related) {
      const identifier = workId(id);
      if (!identifier || typeof title !== "string" || !title.trim() || title.length > 180) continue;
      catalog.delete(identifier);
      catalog.set(identifier, { id: Number(identifier), title: title.trim() });
    }
    storeCatalog(catalog);
  }

  function isEditionOf(row, base) {
    if (workId(row.id) === workId(base.id)) return false;
    const title = identity(base.title);
    const name = identity(row.title);
    if (title.length < 4 || name === title) return false;
    const stripped = name.replace(filmPrefix, "");
    const original = identity(base.original);
    const sameOriginal = original.length >= 4 && original !== title &&
      identity(row.original).replace(filmPrefix, "").startsWith(original);
    return stripped.startsWith(title) && (stripped === title ||
      editionSuffix.test(stripped.slice(title.length)) ||
      sameOriginal ||
      Array.isArray(row.tags) && row.tags.some((tag) => identity(tag) === title));
  }

  function sameSeries(item, results) {
    const base = results.find((row) => isEditionOf(item, row)) || item;
    const editions = new Map();
    const current = workId(item.id), origin = workId(base.id);
    for (const row of [base, ...results]) {
      const id = workId(row.id);
      if (id && id !== current && (id === origin || isEditionOf(row, base))) editions.set(id, row);
    }
    const supplement = (row) => Number(workId(row.id) !== origin && (supplementaryTags.has(row.format) ||
      Array.isArray(row.tags) && row.tags.some((tag) => supplementaryTags.has(tag))));
    return [...editions.values()].sort((a, b) => supplement(a) - supplement(b));
  }

  function sharedEditionGenres(editions) {
    const counts = new Map();
    for (const edition of editions) {
      for (const tag of genreKeys(edition)) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    return [...counts].filter(([, count]) => count >= 2).map(([tag]) => tag);
  }

  function recordWork(item, editions = []) {
    const series = sameSeries(item, editions);
    const related = series.slice(0, 4);
    observe(catalogKey("work", item.id), [
      topicKey(workTopic(item)), ...related.map((edition) => catalogKey("edition", edition.id)),
      ...genreKeys(item), ...sharedEditionGenres(series),
    ], related);
  }

  function recordCharacter(item, subject, subjects = []) {
    if (!subject) return;
    const credits = [...new Map([subject, ...subjects].filter((row) => workId(row.id))
      .map((row) => [workId(row.id), row])).values()].slice(0, 4);
    observe(catalogKey("character", item.id), [
      topicKey(workTopic(subject)), ...credits.map((row) => catalogKey("credit", row.id)),
    ], credits);
  }

  function recordPerson(topic, person) {
    if (topicKey(topic) && /^[a-z0-9-]{1,40}$/.test(person)) {
      observe("person:" + topic + ":" + person, [topicKey(topic)]);
    }
  }

  function profile(now = Date.now()) {
    const entries = read(now).entries;
    const weights = new Map();
    for (const { features, hits, updated } of entries) {
      const weight = Math.sqrt(hits) * Math.pow(0.5, (now - updated) / (21 * day));
      for (const feature of features) weights.set(feature, (weights.get(feature) || 0) + weight);
    }
    return { weights, seen: new Set(entries.map(({ key }) => key)) };
  }

  function rankWorks(items, limit = 4, excluded = new Set()) {
    const { weights, seen } = profile();
    const themeWeights = [...weights].filter(([feature]) => feature.startsWith("genre:"));
    const strongest = Math.max(0, ...themeWeights.map(([, weight]) => weight));
    const specific = themeWeights.some(([tag, weight]) => weight >= strongest * .65 && !broadGenres.has(tag.slice(6)));
    const frequencies = new Map();
    const candidates = [];
    const included = new Set();
    for (const item of items) {
      const id = workId(item?.id);
      if (!id || included.has(id) || excluded.has(id) || seen.has(catalogKey("work", id))) continue;
      included.add(id);
      candidates.push({ item, tags: genreKeys(item) });
    }
    for (const { tags } of candidates) {
      for (const tag of tags) frequencies.set(tag, (frequencies.get(tag) || 0) + 1);
    }
    const genreWeight = (tag) => (weights.get(tag) || 0) *
      (1 + Math.log((candidates.length + 1) / ((frequencies.get(tag) || 0) + 1)));
    const ranked = [];
    for (const { item, tags } of candidates) {
      const topic = topicKey(workTopic(item)), credited = catalogKey("credit", item.id);
      const edition = catalogKey("edition", item.id);
      const series = Math.max(weights.get(topic) || 0, weights.get(edition) || 0), credit = weights.get(credited) || 0;
      const matching = tags.map((tag) => ({ tag, weight: genreWeight(tag) }))
        .filter(({ weight }) => weight > 0).sort((a, b) => b.weight - a.weight);
      // Repeated broad interests still count alongside specific genres.
      if (specific && !credit && !series && !matching.some(({ tag }) =>
        !broadGenres.has(tag.slice(6)) || weights.get(tag) > 1)) continue;
      const theme = matching.reduce((sum, match) => sum + match.weight, 0) / Math.sqrt(tags.length || 1);
      const score = 6 * credit + 5 * series + theme;
      if (score <= 0) continue;
      const reason = credit ? "你看过的角色作品" : series ? "同系列作品" :
        "同题材 · " + matching[0].tag.slice(6);
      const evidence = credit ? credited : series ? (weights.has(topic) ? topic : edition) : matching[0].tag;
      ranked.push({ item, score, reason, evidence });
    }
    const selected = [], groups = new Map();
    const varietyScore = ({ score, evidence }) => score / (1 + 0.6 * (groups.get(evidence) || 0));
    while (ranked.length && selected.length < limit) {
      ranked.sort((a, b) => varietyScore(b) - varietyScore(a));
      const next = ranked.shift();
      selected.push(next);
      groups.set(next.evidence, (groups.get(next.evidence) || 0) + 1);
    }
    return selected;
  }

  function preferredTopic(topics) {
    const { weights } = profile();
    return topics.reduce((best, topic) =>
      (weights.get(topicKey(topic)) || 0) > (weights.get(topicKey(best)) || 0) ? topic : best, "");
  }

  function relatedWorks(featured, excluded) {
    const catalog = linkedCatalog(read().entries);
    if (!catalog.size) return [];
    const local = new Set(featured.map(({ id }) => workId(id)));
    return rankWorks([...catalog.values()].filter(({ id }) => !local.has(workId(id))), 2, excluded);
  }

  function preferredGenre(items, supported) {
    const { weights } = profile();
    const counts = new Map();
    for (const item of items) {
      for (const tag of genreKeys(item)) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    let best = "", score = 0;
    for (const genre of supported) {
      const key = "genre:" + genre;
      const specificity = broadGenres.has(genre) ? .75 : 1;
      const relevance = specificity * (weights.get(key) || 0) / Math.sqrt(1 + (counts.get(key) || 0));
      if (relevance > score) {
        best = genre;
        score = relevance;
      }
    }
    return best;
  }

  function watchStorage(callback) {
    let pending;
    const sync = (event) => {
      if (event.key !== storageKey && event.key !== linksKey && event.key !== null) return;
      clearTimeout(pending);
      pending = setTimeout(callback, 0);
    };
    addEventListener("storage", sync);
    return () => {
      clearTimeout(pending);
      removeEventListener("storage", sync);
    };
  }

  function reset(enabled) {
    if (!write({ enabled, entries: [] })) return false;
    storeCatalog(new Map());
    return true;
  }

  function clear(groups) {
    const state = stored();
    if (groups === undefined) return reset(state.enabled);
    if (!Array.isArray(groups) || !groups.length || groups.some((group) => group !== "work" && group !== "character"))
      return false;
    const selected = new Set(groups);
    if (selected.size === 2) return reset(state.enabled);
    const next = { ...state, entries: state.entries.filter((entry) => !selected.has(recordGroup(entry))) };
    if (!write(next)) return false;
    storeCatalog(linkedCatalog(read(Date.now(), next).entries));
    return true;
  }

  globalThis.RoamRecommendations = {
    exactMatch, recordWork, recordCharacter, recordPerson, rankWorks, relatedWorks, preferredGenre, preferredTopic, watchStorage,
    status() {
      const state = stored();
      const records = { work: 0, character: 0 };
      for (const entry of state.entries) {
        const group = recordGroup(entry);
        if (group) records[group]++;
      }
      return { enabled: state.enabled, count: read(Date.now(), state).entries.length, records };
    },
    setEnabled(enabled) { return enabled ? write({ enabled, entries: read().entries }) : reset(false); },
    clear,
  };
})();
