/* 从公开条目的题材和系列学习浏览偏好，记录及排序均在浏览器内完成。 */
(() => {
  "use strict";
  const storageKey = "roam.recommendations.v1";
  const linksKey = "roam.recommendations.catalog.v1";
  const day = 86_400_000;
  const keepDays = 60;
  const skipDays = 30;
  const recentDays = 7;
  const maxSignals = 48;
  const filmPrefix = /^(?:剧场版|劇場版|themovie)/u;
  const editionSuffix = /^(?:第[一二三四五六七八九十百零〇两\d]+[季期部章]|season\d+|part\d+|剧场版|劇場版|年番|特别篇|特別編|总集篇|総集編|ova|\d{1,2}$)/u;
  const supplementaryTitle = /^(?:q版|小剧场|宣传片|预告片|总集篇|総集編)/u;
  const supplementaryTags = new Set(["总集篇", "总集编", "総集編", "特典", "动态漫画", "番外", "短片", "OVA", "OAD"]);
  const broadGenres = new Set(["奇幻", "冒险", "日常", "战斗", "热血", "青春", "搞笑"]);
  const genreAliases = new Map([["轻音", "音乐"], ["軽音", "音乐"], ["吹奏乐", "音乐"], ["修仙", "仙侠"]]);
  const genres = new Set([
    "冒险", "奇幻", "科幻", "治愈", "日常", "战斗", "热血", "运动", "音乐",
    "恋爱", "校园", "青春", "悬疑", "推理", "搞笑", "玄幻", "仙侠", "武侠",
    "美食", "机战", "穿越", "历史", "家庭", "公路片", "魔法少女",
  ]);
  const numericId = (value) => (typeof value === "number" || typeof value === "string") && /^[1-9]\d{0,8}$/.test(value);
  const workId = (value) => numericId(value) || globalThis.RoamCollection?.scheduleURL(value) ? String(value) : "";
  const catalogKey = (type, id) => (type === "character" ? numericId(id) : workId(id)) ? type + ":" + id : "";
  const topicKey = (topic) => /^[a-z][a-z0-9-]{0,29}$/.test(topic || "") ? "topic:" + topic : "";
  const workTopic = (item) => globalThis.RoamCharacterSearch?.workKey?.(item);
  const identity = (name) => String(name ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const specificGenre = (feature) => feature.startsWith("genre:") && !broadGenres.has(feature.slice(6));
  const isEdition = (feature) => feature.startsWith("edition:");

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
    return [...new Set(tags.map(tag => genreAliases.get(tag) || tag).filter(tag => genres.has(tag)))]
      .map(tag => "genre:" + tag);
  }

  function validFeature(feature) {
    if (typeof feature !== "string") return false;
    if (feature.startsWith("genre:")) return genres.has(feature.slice(6));
    if (feature.startsWith("topic:")) return topicKey(feature.slice(6)) === feature;
    return /^(?:credit|edition):/.test(feature) && Boolean(workId(feature.slice(feature.indexOf(":") + 1)));
  }

  function recordGroup(entry) {
    const key = entry?.key;
    if (typeof key !== "string") return "";
    if (key.startsWith("work:") && workId(key.slice(5))) return "work";
    return /^(?:character:[1-9]\d{0,8}|person:[a-z0-9-]{1,30}:[a-z0-9-]{1,40})$/.test(key)
      ? "character" : "";
  }

  function stored() {
    let state;
    try { state = JSON.parse(localStorage.getItem(storageKey)); } catch {}
    return {
      enabled: state?.enabled !== false,
      version: Number.isSafeInteger(state?.version) && state.version >= 0 ? state.version : 0,
      entries: Array.isArray(state?.entries) ? state.entries : [],
      skipped: Array.isArray(state?.skipped) ? state.skipped : [],
    };
  }

  function read(now = Date.now(), state = stored()) {
    const { enabled, version } = state;
    const entries = enabled ? state.entries : [];
    const signals = entries.filter((entry) => recordGroup(entry) &&
      Number.isFinite(entry.updated) && entry.updated > now - keepDays * day &&
      entry.updated <= now && Number.isFinite(entry.hits) && entry.hits >= 1 &&
      Array.isArray(entry.features))
      .slice(-maxSignals)
      .map(({ key, updated, hits, features, seriesConfirmed }) => ({
        key, updated, hits: Math.min(hits, 8),
        features: [...new Set(features.filter(validFeature))].slice(0, 12),
        ...(seriesConfirmed === true ? { seriesConfirmed } : {}),
      }));
    const skipped = enabled ? state.skipped.filter(row => row && workId(row.id) &&
      Number.isFinite(row.at) && row.at <= now && row.at > now - skipDays * day)
      .slice(-maxSignals).map(row => ({ id: workId(row.id), at: row.at })) : [];
    return { enabled, version, entries: signals, skipped };
  }

  // 跳过只影响本机推荐，不改收藏、题材权重和导出的偏好。
  function skipWork(value) {
    const id = workId(value);
    const at = Date.now(), state = read(at);
    if (!id || !state.enabled || state.skipped.some(row => row.id === id)) return null;
    state.skipped = [...state.skipped, { id, at }].slice(-maxSignals);
    if (!write(state)) return null;
    return () => {
      const current = read();
      if (current.version !== state.version || !current.skipped.some(row => row.id === id && row.at === at)) return false;
      current.skipped = current.skipped.filter(row => row.id !== id);
      return write(current);
    };
  }

  function write(state) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  const transferFormat = "anime-roam-preferences-v1";
  function transferRules() {
    // 只认站内固定的专题和人物编号，不能用任意字符串充当标识。
    const works = globalThis.RoamData?.works || [];
    const topics = new Set((globalThis.Roam?.contentWorks || works).map(({ id }) => topicKey(id)));
    const people = new Set(works.flatMap(({ id }) =>
      (globalThis.RoamCharacterTopics?.castFor(id) || []).map(person => "person:" + id + ":" + person.id)));
    return {
      accepts: entry => recordGroup(entry) && (!entry.key.startsWith("person:") || people.has(entry.key)),
      feature: key => validFeature(key) && (!key.startsWith("topic:") || topics.has(key)),
    };
  }

  function exportPreferences() {
    const rules = transferRules();
    // 只传推荐信号。资料缓存另有片名等字段，不能随记录导出。
    const entries = read().entries.filter(rules.accepts).map(({ key, updated, hits, features, seriesConfirmed }) => ({
      key, seenDay: Math.floor(updated / day), hits: Math.round(hits * 10) / 10,
      features: features.filter(rules.feature), ...(seriesConfirmed ? { seriesConfirmed } : {}),
    }));
    return { format: transferFormat, entries };
  }

  function previewPreferences(payload) {
    const now = Date.now(), state = read(now);
    if (!state.enabled) throw Error("本机推荐已关闭，无法导入。");
    const invalid = () => Error("文件内容不完整或格式不符，请选择从本网站导出的推荐偏好文件。");
    if (payload?.format !== transferFormat || Object.keys(payload).length !== 2 ||
        !Array.isArray(payload.entries) || payload.entries.length > maxSignals) throw invalid();
    const rules = transferRules();
    const keys = new Set(state.entries.map(entry => entry.key));
    const incoming = [];
    let expired = 0, duplicates = 0;
    for (const row of payload.entries) {
      if (!rules.accepts(row) || !Number.isInteger(row.seenDay) || row.seenDay < 0 || row.seenDay > Math.floor(now / day) ||
          !Number.isFinite(row.hits) || row.hits < 1 || row.hits > 8 ||
          !Array.isArray(row.features) || row.features.length > 12 || !row.features.every(rules.feature) ||
          ("seriesConfirmed" in row && row.seriesConfirmed !== true) ||
          Object.keys(row).length !== (row.seriesConfirmed ? 5 : 4)) throw invalid();
      const updated = row.seenDay * day;
      if (updated <= now - keepDays * day) { expired++; continue; }
      if (keys.has(row.key)) { duplicates++; continue; }
      keys.add(row.key);
      incoming.push({
        key: row.key, updated, hits: row.hits, features: [...new Set(row.features)],
        ...(row.seriesConfirmed ? { seriesConfirmed: true } : {}),
      });
    }
    incoming.sort((a, b) => b.updated - a.updated);
    const additions = incoming.slice(0, maxSignals - state.entries.length);
    const work = additions.filter(entry => recordGroup(entry) === "work").length;
    const baseline = JSON.stringify(state);
    return {
      work, character: additions.length - work, duplicates, expired, overflow: incoming.length - additions.length,
      confirm() {
        if (!additions.length) return false;
        const current = read();
        if (!current.enabled || JSON.stringify(current) !== baseline ||
            additions.some(entry => entry.updated <= Date.now() - keepDays * day)) {
          throw Error("推荐记录已变化，请重新选择文件。");
        }
        current.entries = current.entries.concat(additions).sort((a, b) => a.updated - b.updated);
        current.version++;
        if (!write(current)) throw Error("本机没有保存成功，请检查浏览器存储空间后重试。");
        return true;
      },
    };
  }

  function linkedWork(row) {
    const id = workId(row?.id);
    if (!id || typeof row.title !== "string" || !row.title.trim() || row.title.length > 180) return null;
    const title = row.title.trim(), year = String(premiereKey(row) || "").slice(0, 4);
    if (numericId(id)) return { id: Number(id), title, year };
    return { id, title, year, streaming: globalThis.RoamCollection.streaming(row) };
  }

  function linkedCatalog(entries) {
    const ids = new Set(entries.flatMap(({ features }) => features)
      .filter((key) => key.startsWith("credit:") || key.startsWith("edition:"))
      .map((key) => key.slice(key.indexOf(":") + 1)));
    let rows;
    try { rows = JSON.parse(localStorage.getItem(linksKey)); } catch {}
    const catalog = new Map();
    for (const row of Array.isArray(rows) ? rows.slice(-maxSignals) : []) {
      const item = linkedWork(row);
      if (item && ids.has(String(item.id))) catalog.set(String(item.id), item);
    }
    return catalog;
  }

  function storeCatalog(catalog) {
    try { localStorage.setItem(linksKey, JSON.stringify([...catalog.values()].slice(-maxSignals))); } catch {}
  }

  function observe(key, features, related = [], { countVisit = true, version, confirmedSeries = false, interest } = {}) {
    if (!key) return false;
    const now = Date.now();
    const state = read(now);
    if (!state.enabled || (version !== undefined && version !== state.version)) return false;
    const previous = state.entries.find((entry) => entry.key === key);
    if (!countVisit && !previous) return false;
    const memory = previous ? previous.hits * Math.pow(0.5, (now - previous.updated) / (21 * day)) : 0;
    const prior = previous?.features || [];
    const keepConfirmed = previous?.seriesConfirmed && !confirmedSeries;
    const next = keepConfirmed ? [...prior.filter(isEdition), ...features.filter(feature => !isEdition(feature))] : features;
    const combined = [...new Set([...next, ...prior.filter(feature => !confirmedSeries || !isEdition(feature))].filter(validFeature))].slice(0, 12);
    const seriesConfirmed = Boolean(confirmedSeries || previous?.seriesConfirmed);
    if (!countVisit && seriesConfirmed === Boolean(previous.seriesConfirmed) &&
        combined.length === prior.length && combined.every((feature, index) =>
          confirmedSeries ? feature === prior[index] : prior.includes(feature))) return false;
    // 同一部作品反复点收藏或补记十集都只算一次明确意向。
    const strength = interest === "watching" ? Math.max(memory, 4)
      : interest === "saved" ? Math.max(memory, 2) : memory + 1;
    const signal = {
      key, updated: countVisit ? now : previous.updated, hits: countVisit ? Math.min(8, strength) : previous.hits,
      features: combined,
      ...(seriesConfirmed ? { seriesConfirmed } : {}),
    };
    state.entries = countVisit ? [...state.entries.filter((entry) => entry.key !== key), signal].slice(-maxSignals)
      : state.entries.map((entry) => entry.key === key ? signal : entry);
    if (!write(state)) return false;
    const catalog = linkedCatalog(state.entries);
    for (const item of keepConfirmed ? [] : related) {
      const work = linkedWork(item);
      if (!work) continue;
      catalog.delete(String(work.id));
      catalog.set(String(work.id), work);
    }
    storeCatalog(catalog);
    return true;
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

  function premiereKey(row) {
    const date = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.exec(row.date || "")?.[0];
    const year = /^\d{4}$/.exec(row.year || "")?.[0];
    return Number((date || year || "").replaceAll("-", "").padEnd(8, "0"));
  }

  function sameSeries(item, results) {
    const base = results.reduce((primary, row) => isEditionOf(primary, row) ? row : primary, item);
    const editions = new Map();
    const current = workId(item.id), origin = workId(base.id);
    for (const row of [base, ...results]) {
      const id = workId(row.id);
      if (id && id !== current && (id === origin || isEditionOf(row, base))) editions.set(id, row);
    }
    const baseTitle = identity(base.title);
    const supplement = (row) => Number(workId(row.id) !== origin && (supplementaryTags.has(row.format) ||
      supplementaryTitle.test(identity(row.title).slice(baseTitle.length)) ||
      Array.isArray(row.tags) && row.tags.some((tag) => supplementaryTags.has(tag))));
    const currentPremiere = premiereKey(item);
    return [...editions.values()].map((row) => {
      const premiere = premiereKey(row);
      const earlier = premiere && premiere < currentPremiere;
      return { row, supplement: supplement(row), position: !premiere ? 2 : earlier ? 1 : 0,
        premiere: earlier ? -premiere : premiere };
    }).sort((a, b) => a.supplement - b.supplement || a.position - b.position || a.premiere - b.premiere)
      .map(({ row }) => row);
  }

  function verifiedSeries(item, details) {
    const current = workId(item.id);
    if (!current || workId(details?.currentId) !== current ||
        !Array.isArray(details.items) || !Array.isArray(details.relations)) return null;
    const titles = new Map(details.items.filter(row => workId(row?.id) && typeof row.title === "string" && row.title.trim())
      .map(row => [workId(row.id), row]));
    titles.set(current, item);
    const earlier = new Map(), later = new Map(), main = new Set();
    let known = false;
    function connect(graph, from, to) {
      if (!graph.has(from)) graph.set(from, new Set());
      graph.get(from).add(to);
    }
    for (const edge of details.relations) {
      const from = workId(edge?.fromId), to = workId(edge?.toId);
      if (!titles.has(from) || !titles.has(to) || from === to) continue;
      known ||= from === current || to === current;
      if (edge.relation === "续集") {
        connect(later, from, to);
        connect(earlier, to, from);
      } else if (edge.relation === "前传") {
        connect(later, to, from);
        connect(earlier, from, to);
      } else if (from === current && (edge.relation === "本篇" || edge.relation === "主线故事")) {
        main.add(to);
      }
    }
    if (!known) return null;
    const added = new Set([current]);
    const related = [];
    function walk(graph, starts, compare) {
      const queue = [...starts];
      for (const id of queue) {
        const next = [...(graph.get(id) || [])].filter(value => !added.has(value))
          .sort((left, right) => compare(titles.get(left), titles.get(right)));
        for (const value of next) {
          added.add(value);
          queue.push(value);
          related.push(titles.get(value));
        }
      }
    }
    const nextPremiere = (landmark) => premiereKey(landmark) || Infinity;
    walk(later, [current], (left, right) => nextPremiere(left) - nextPremiere(right));
    for (const id of main) {
      if (added.has(id)) continue;
      added.add(id);
      related.push(titles.get(id));
    }
    walk(earlier, [current], (left, right) => premiereKey(right) - premiereKey(left));
    return related;
  }

  function sharedEditionGenres(editions) {
    const counts = new Map();
    for (const edition of editions) {
      for (const tag of genreKeys(edition)) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    return [...counts].filter(([, count]) => count >= 2).map(([tag]) => tag);
  }

  function recordWork(item, editions = [], { series: details, ...options } = {}) {
    const verified = verifiedSeries(item, details);
    // Partial side relations cannot displace a known continuation while metadata is arriving.
    if (verified && !verified.length && details.partial) return false;
    const series = verified || sameSeries(item, editions);
    const related = series.slice(0, 4);
    return observe(catalogKey("work", item.id), [
      topicKey(workTopic(item)), ...related.map((edition) => catalogKey("edition", edition.id)),
      ...genreKeys(item), ...sharedEditionGenres(series),
    ], related, { ...options, confirmedSeries: verified !== null });
  }

  function recordCharacter(item, subject, subjects = [], options) {
    if (!subject) return false;
    const credits = [...new Map([subject, ...subjects].filter((row) => workId(row.id))
      .map((row) => [workId(row.id), row])).values()].slice(0, 4);
    return observe(catalogKey("character", item.id), [
      topicKey(workTopic(subject)), ...credits.map((row) => catalogKey("credit", row.id)),
    ], credits, options);
  }

  function recordPerson(topic, person) {
    if (topicKey(topic) && /^[a-z0-9-]{1,40}$/.test(person)) {
      observe("person:" + topic + ":" + person, [topicKey(topic)]);
    }
  }

  function profile(now = Date.now()) {
    const { entries, skipped } = read(now);
    const weights = new Map();
    const origins = new Map();
    const recent = new Map();
    let recentMass = 0, workMass = 0, olderWork = false;
    for (const { key, features, hits, updated } of entries) {
      const age = (now - updated) / day;
      const weight = Math.sqrt(hits) * Math.pow(0.5, age / 21);
      for (const feature of features) {
        weights.set(feature, (weights.get(feature) || 0) + weight);
        if ((feature.startsWith("edition:") || feature.startsWith("credit:")) &&
            weight >= (origins.get(feature)?.weight || 0)) origins.set(feature, { key, weight });
      }
      if (!key.startsWith("work:") || !features.some((feature) => feature.startsWith("genre:"))) continue;
      workMass += weight;
      if (age > recentDays) {
        olderWork = true;
        continue;
      }
      const vote = Math.pow(0.5, age / 4);
      recentMass += vote;
      for (const feature of features.filter(specificGenre)) {
        const tally = recent.get(feature) || { mass: 0, works: 0 };
        tally.mass += vote;
        tally.works++;
        recent.set(feature, tally);
      }
    }
    const focus = new Map(olderWork ? [...recent].filter(([, tally]) =>
      tally.works >= 2 && tally.mass >= recentMass * .5) : []);
    if (focus.size) {
      // Give a shared recent interest a vote separate from accumulated rereads.
      const strongest = Math.max(...Array.from(focus.values(), ({ mass }) => mass));
      const recentShare = Math.min(.62, strongest / (1 + strongest));
      for (const [feature, weight] of weights) {
        if (!feature.startsWith("genre:")) continue;
        const current = (focus.get(feature)?.mass || 0) / recentMass * workMass;
        weights.set(feature, weight * (1 - recentShare) + current * recentShare);
      }
    }
    const seen = new Set(entries.map(({ key }) => key));
    for (const row of skipped) seen.add(catalogKey("work", row.id));
    return { weights, origins, focus, seen };
  }

  function seriesGroup(item) {
    const name = identity(item.title).replace(filmPrefix, "");
    const stem = name.replace(/(?:第[一二三四五六七八九十零〇两\d]+[季期部章]|season\d+|年番\d*|特别篇|特別編)(?:part\d+)?$/u, "");
    return stem.length >= 3 ? stem : catalogKey("work", item.id);
  }

  function rankWorks(items, limit = 4, excluded = new Set(), { diversify = true } = {}) {
    const { weights, origins, focus, seen } = profile();
    const excludedIds = new Set(Array.from(excluded, workId));
    const themeWeights = [...weights].filter(([feature]) => feature.startsWith("genre:"));
    const strongest = Math.max(0, ...themeWeights.map(([, weight]) => weight));
    const specific = themeWeights.some(([tag, weight]) => weight >= strongest * .65 && specificGenre(tag));
    const frequencies = new Map();
    const candidates = [];
    const included = new Set();
    for (const item of items) {
      const id = workId(item?.id);
      if (!id || included.has(id) || excludedIds.has(id) || seen.has(catalogKey("work", id))) continue;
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
        specificGenre(tag) || weights.get(tag) > 1)) continue;
      const theme = matching.reduce((sum, match) => sum + match.weight, 0) / Math.sqrt(tags.length || 1);
      const score = 6 * credit + 5 * series + theme;
      if (score <= 0) continue;
      const reason = credit ? "你看过的角色作品" : series ? "同系列作品" :
        (focus.has(matching[0].tag) ? "近期关注 · " : "同题材 · ") + matching[0].tag.slice(6);
      const signal = credit ? credited : series ? (weights.has(topic) ? topic : edition) : matching[0].tag;
      const evidence = origins.get(signal)?.key || signal;
      ranked.push({ item, score, reason, evidence });
    }
    const selected = [], groups = new Map(), series = new Map();
    // 片单推荐打散同系列，续作入口依旧按观看顺序排列。
    const families = new Map(ranked.map(row => [row, diversify ? seriesGroup(row.item) : row.item.id]));
    const varietyScore = row => row.score /
      ((1 + .6 * (groups.get(row.evidence) || 0)) * (1 + 2 * (series.get(families.get(row)) || 0)));
    while (ranked.length && selected.length < limit) {
      ranked.sort((a, b) => varietyScore(b) - varietyScore(a));
      const next = ranked.shift();
      selected.push(next);
      groups.set(next.evidence, (groups.get(next.evidence) || 0) + 1);
      const family = families.get(next);
      series.set(family, (series.get(family) || 0) + 1);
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
    return rankWorks([...catalog.values()].filter(({ id }) => !local.has(workId(id))), 2, excluded, { diversify: false });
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
      if (!counts.has(key)) continue;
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

  function reset(state, enabled = state.enabled) {
    if (!write({ enabled, version: state.version + 1, entries: [] })) return false;
    storeCatalog(new Map());
    return true;
  }

  function clear(groups) {
    const state = stored();
    if (groups === undefined) return reset(state);
    if (!Array.isArray(groups) || !groups.length || groups.some((group) => group !== "work" && group !== "character"))
      return false;
    const selected = new Set(groups);
    if (selected.size === 2) return reset(state);
    const next = {
      ...state, version: state.version + 1,
      skipped: selected.has("work") ? [] : state.skipped,
      entries: state.entries.filter((entry) => !selected.has(recordGroup(entry))),
    };
    if (!write(next)) return false;
    storeCatalog(linkedCatalog(read(Date.now(), next).entries));
    return true;
  }

  globalThis.RoamRecommendations = {
    exactMatch, recordWork, recordCharacter, recordPerson, rankWorks, relatedWorks, preferredGenre, preferredTopic, watchStorage,
    exportPreferences, previewPreferences, skipWork,
    status() {
      const state = stored();
      const records = { work: 0, character: 0 };
      for (const entry of state.entries) {
        const group = recordGroup(entry);
        if (group) records[group]++;
      }
      return { enabled: state.enabled, count: read(Date.now(), state).entries.length, records };
    },
    preferenceVersion() {
      const { enabled, version } = stored();
      return enabled ? version : null;
    },
    setEnabled(enabled) {
      const state = stored();
      if (!enabled) return reset(state, false);
      return write({ ...read(Date.now(), state), enabled: true, version: state.version + 1 });
    },
    clear,
  };
})();
