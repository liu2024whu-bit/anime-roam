/* 短期公开档期与已核对收录共用一套城市、场次和巡回项目。 */
(() => {
  "use strict";
  const calendar = window.RoamCalendarModel;
  const tourWords = /巡展|巡演|巡回|(?:[二三四五六七八九十多\d]+)城.{0,10}(?:快闪|联展|活动|开业|巡游)/iu;
  const excluded = /待定|取消|延期(?:未定)?|撤销|仅线上|直播专场|取消举办/;
  const cityName = name => name.trim().replace(/(?:市|特别行政区)$/, "");
  const words = title => title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const stopKey = (city, date, value) => [city, date, value].join("\n");
  function publicUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
    } catch { return ""; }
  }
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stableKey = (title, date) => {
    const year = /(?:19|20)\d{2}/.exec(title)?.[0] || date.slice(0, 4);
    return year + ":" + words(title);
  };

  // 只剥离明确的站名边界，保留作品、年份、场次性质与同名活动的区分词。
  function seriesTitle(title, city) {
    const name = escape(city) + "(?:市)?";
    return title.normalize("NFKC")
      .replace(new RegExp("^(?:【\\s*" + name + "\\s*】|" + name + "(?:站|场)?\\s*[·・丨|:：—-]+)\\s*"), "")
      .replace(new RegExp("\\s*(?:[（(【\\[]\\s*" + name + "(?:站|场)?\\s*[）)】\\]]|[·・丨|:：—-]\\s*" + name + "(?:站|场)?|" + name + "(?:站|场))$"), "")
      .trim();
  }

  const monthKey = (year, month) => year + "-" + String(month).padStart(2, "0");
  const monthToken = /(?:^|[\s,，、])(?:(19\d{2}|20\d{2})\s*[年/-]\s*(0?[1-9]|1[0-2])月?|(0?[1-9]|1[0-2])月|(本月|这个月|下月|下个月))(?=$|[\s,，、。!?！？])/u;

  function plan(value, { city = "", month = "", cities = [], today } = {}) {
    const isPublic = text => window.RoamMapState.safeQuery(text) && window.RoamMapLanguage.publicQuery(text);
    const original = value.trim();
    let subject = isPublic(original) || "";
    const area = city.trim();
    if (original && !subject || area && (!isPublic(area) || !/^[\p{L}][\p{L}\p{Z}'-]{1,24}$/u.test(area)))
      throw Error("请输入公开作品、活动或城市名。");
    const time = monthToken.exec(subject);
    if (time) {
      const [, year, full, short, relative] = time;
      let defaultYear = Number(today.slice(0, 4));
      let defaultMonth = Number(today.slice(5, 7));
      if (relative?.startsWith("下") && ++defaultMonth === 13) { defaultMonth = 1; defaultYear++; }
      month ||= monthKey(year || defaultYear, full || short || defaultMonth);
      subject = subject.slice(0, time.index) + " " + subject.slice(time.index + time[0].length);
    }
    if (month && !calendar.validDate(month + "-01")) throw Error("请选择有效的开幕月份。");

    const names = [...new Set(cities.map(cityName).filter(Boolean))];
    const last = /(?:^|[\s,，、])([\p{L}]+)[\s。!?！？]*$/u.exec(subject);
    const suffix = last && names.includes(cityName(last[1])) ? cityName(last[1]) : "";
    if (suffix) subject = subject.slice(0, last.index);
    const parsed = window.RoamMapSearch.prepare(subject, { cities: names });
    if (!parsed.valid) throw Error("请输入公开作品、活动或城市名。");
    const searchCity = cityName(area || suffix || parsed.requestedCity);
    const term = parsed.venueQuery;
    if (!term && !searchCity && !month) return null;
    const matcher = window.RoamMapSearch.prepare(term);
    return {
      term, area: searchCity, month,
      onlineTerm: term || searchCity,
      matches: row => Number.isFinite(matcher.rank(row)),
      includes: (name, date) => (!searchCity || cityName(name) === searchCity) && (!month || date.startsWith(month)),
    };
  }

  function merge(archive, catalog = [], query = [], matches) {
    const raw = structuredClone(archive);
    const ids = new Map(Object.entries(raw.cities).map(([id, city]) => [cityName(city.name), id]));
    const coordinates = new Map();
    const searched = new Set(query.map(row => row.id));
    const records = new Map([...catalog, ...query].map(row => [row.id, row]));
    const sourceIds = new Map(Object.entries(raw.coordinateSources).map(([id, source]) => [source.url, id]));
    const groups = new Map(), known = new Map();
    for (const project of raw.projects) {
      for (const stop of project.stops) {
        if (matches) stop.query = matches({ title: project.name, series: project.label, venue: stop.venue });
        const href = calendar.canonical(raw.sources[stop.source]?.url);
        known.set(stopKey(stop.city, stop.date, href), stop);
        known.set(stopKey(stop.city, stop.date, stableKey(project.name, stop.date)), stop);
        if (stop.eventId) known.set(stopKey(stop.city, stop.date, stop.eventId), stop);
      }
    }
    for (const item of records.values()) {
      if (!item.city || !item.sourceLocation || !publicUrl(item.source)) continue;
      const location = item.sourceLocation;
      if (window.RoamMobilityData.point(location.lng, location.lat, location.system))
        coordinates.set(cityName(item.city), item);
    }
    let unlocated = 0;
    const unlocatedMatches = [];
    for (const item of records.values()) {
      const requested = searched.has(item.id);
      if (!item.id || !item.city || !item.title || !item.venue || !calendar.validDate(item.start) ||
          excluded.test(item.title) || calendar.eventChange(item) ||
          !["public-ticket-directory", "official-announcement", "venue-schedule"].includes(item.sourceType) ||
          (!requested && !tourWords.test(item.title))) continue;
      const url = publicUrl(item.source);
      if (!url) continue;
      const isQuery = requested || Boolean(matches?.(item));
      const reference = calendar.canonical(url);
      const name = cityName(item.city);
      const end = calendar.validDate(item.end) && item.end >= item.start ? item.end : "";
      let city = ids.get(name);
      if (!city) {
        const geo = coordinates.get(name);
        if (!geo) {
          unlocated++;
          if (requested) unlocatedMatches.push({ city: name, date: item.start, end, title: item.title, eventId: item.id,
            venue: item.venue, source: { name: item.sourceName || "公开活动档期", url } });
          continue;
        }
        const location = geo.sourceLocation;
        let coordinateSource = sourceIds.get(geo.source);
        if (!coordinateSource) {
          coordinateSource = "position:" + geo.id;
          sourceIds.set(geo.source, coordinateSource);
          raw.coordinateSources[coordinateSource] = { name: (geo.sourceName || "公开活动档期") + " · 地点参考", url: geo.source };
        }
        city = "public:" + name;
        raw.cities[city] = { name, coordinates: [location.lng, location.lat],
          coordinateSystem: location.system, source: coordinateSource };
        ids.set(name, city);
      }
      const cleanTitle = seriesTitle(item.title, name);
      const key = stableKey(cleanTitle, item.start);
      const rawSchedule = item.sourceType === "venue-schedule";
      const existing = known.get(stopKey(city, item.start, item.id)) || known.get(stopKey(city, item.start, key)) ||
        (!rawSchedule && known.get(stopKey(city, item.start, reference)));
      if (existing) {
        existing.online = true;
        existing.query = existing.query || isQuery;
        existing.end ||= end;
        existing.eventId ||= item.id;
        continue;
      }
      // 可识别的同名巡回才使用跨城项目键。独立活动只参与城市及月份统计。
      const distinct = words(cleanTitle.replace(/全国|大型|官方|动漫|动画|漫展|音乐会|巡回|巡演|演唱会|活动|巡展|\d{4}/g, ""));
      const groupId = tourWords.test(cleanTitle) && distinct.length >= 4
        ? "series:" + key
        : "activity:" + item.id;
      let project = groups.get(groupId);
      if (!project) {
        project = { id: groupId, name: cleanTitle || item.title, stops: [] };
        groups.set(groupId, project);
      }
      const source = "event:" + item.id;
      raw.sources[source] = { name: item.sourceName || "公开活动档期", url };
      const stop = { city, date: item.start, end, title: item.title, venue: item.venue, source,
        eventId: item.id, online: true, query: isQuery };
      project.stops.push(stop);
      known.set(stopKey(city, item.start, key), stop);
      if (!rawSchedule) known.set(stopKey(city, item.start, reference), stop);
    }
    raw.projects.push(...groups.values());
    return { archive: raw, unlocated, unlocatedMatches };
  }

  window.RoamTourSources = { merge, plan, publicUrl };
})();
