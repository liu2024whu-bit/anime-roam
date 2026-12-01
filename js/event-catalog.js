/* 把公开活动快照归并为地图和月历共用的数据；不把高德坐标当百度坐标。 */
(() => {
  const Model = window.RoamCalendarModel;
  const text = (value, max = 200) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";
  function sourceLocation(value) {
    if (value?.type !== "GD" || typeof value.coor !== "string") return null;
    const coordinates = value.coor.split(",").map(Number);
    if (coordinates.length !== 2) return null;
    const [lng, lat] = coordinates;
    if (
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lng < 73 ||
      lng > 136 ||
      lat < 17 ||
      lat > 54
    )
      return null;
    return { system: "GCJ02", lng, lat };
  }
  function normalize(raw, cities) {
    const projectId = raw.projectId;
    if (
      raw.sourceId !== "bilibili-show" ||
      !Number.isSafeInteger(projectId) ||
      projectId <= 0
    )
      return null;
    let url;
    try {
      url = new URL(raw.url);
    } catch {
      return null;
    }
    if (
      url.protocol !== "https:" ||
      url.hostname !== "show.bilibili.com" ||
      url.pathname !== "/platform/detail.html" ||
      url.searchParams.get("id") !== String(projectId)
    )
      return null;
    const start = raw.eventStart,
      end = raw.eventEnd;
    if (!Model.validDate(start) || !Model.validDate(end) || start > end)
      return null;
    const title = text(raw.title, 180),
      originalCity = text(raw.city, 50),
      venue = text(raw.venue, 160);
    if (!title || !originalCity || !venue || /线上|線上|online/i.test(venue))
      return null;
    const cityInfo = cities.get(originalCity.replace(/[市县]$/, ""));
    const inferred = /火影|NARUTO/i.test(title)
      ? "naruto"
      : /鬼灭|鬼滅/i.test(title)
        ? "kimetsu"
        : /罗小黑|羅小黑/.test(title)
          ? "hei"
          : /时光代理人|時光代理人/.test(title)
            ? "linkclick"
            : /斗破苍穹|鬥破蒼穹|双帝之战|雙帝之戰/.test(title) ? "btth" : "general";
    const work = ["naruto", "kimetsu", "hei", "linkclick", "btth"].includes(raw.work) ? raw.work : inferred;
    return {
      id: `bilibili-show-${projectId}`,
      work,
      workTitle:
        work === "general"
          ? raw.category === "联名主题店"
            ? "动漫联名"
            : "动漫活动"
          : null,
      title,
      type: text(raw.category, 50) || "动漫活动",
      city: cityInfo?.city || originalCity,
      country: cityInfo?.country || "",
      venue,
      address: text(raw.address || raw.venueAddressText, 240) || venue,
      start,
      end,
      source: url.href,
      sourceName: "哔哩哔哩会员购",
      sourceType: "public-ticket-directory",
      description: "参与时间、预约及票务信息请查看活动原页。",
      live: true,
      detailVerified: Boolean(raw.detailVerified),
      detailVerifiedAt: text(raw.detailVerifiedAt, 80),
      detailStale: Boolean(raw.detailStale),
      startTime: text(raw.sourceStartTime, 19),
      endTime: text(raw.sourceEndTime, 19),
      fetchedAt: text(raw.fetchedAt, 80),
      sourceLocation: sourceLocation(raw.sourceCoordinate),
    };
  }
  function merge(seed, items = []) {
    const cities = new Map(
      seed.map((item) => [
        item.city?.replace(/[市县]$/, ""),
        { city: item.city, country: item.country },
      ]),
    );
    const events = new Map(seed.map((item) => [item.id, item]));
    for (const raw of Array.isArray(items) ? items : []) {
      if (!raw || typeof raw !== "object") continue;
      const item = normalize(raw, cities);
      if (item) events.set(item.id, item);
    }
    return [...events.values()];
  }
  function announcement(raw) {
    if (!raw || raw.status !== "ready" || !/^notice-[a-f0-9]{18}$/.test(raw.id) ||
        !/^[a-f0-9]{14}$/.test(raw.announcementId) || !Model.validDate(raw.start) ||
        !Model.validDate(raw.end) || raw.start > raw.end) return null;
    const city = text(raw.city, 50), venue = text(raw.venue, 120), title = text(raw.title, 160);
    let origin;
    try {
      origin = new URL(raw.source);
    } catch {
      return null;
    }
    if (!title || !city || !venue || origin.protocol !== "https:") return null;
    const evidence = (Array.isArray(raw.evidence) ? raw.evidence : []).slice(0, 5)
      .map((item) => ({ field: text(item?.field, 20), text: text(item?.text, 150) }))
      .filter((item) => item.field && item.text);
    if (!evidence.length) return null;
    return {
      id: raw.id,
      noticeId: raw.id,
      announcementId: raw.announcementId,
      work: text(raw.work, 30) || "general",
      title,
      city,
      country: text(raw.country, 25),
      venue,
      address: venue,
      start: raw.start,
      end: raw.end,
      type: /快闪|pop[ -]?up/i.test(title) ? "主题快闪" : "官方公告活动",
      source: origin.href,
      sourceName: text(raw.sourceName, 90) || "公开公告",
      sourceType: "official-announcement",
      evidence,
      verified: true,
      description: "日期和场馆摘自活动原文",
    };
  }
  function fromSnapshot(seed, snapshot = {}) {
    const events = merge(seed, snapshot.items);
    const rows = Array.isArray(snapshot.announcementEvents) ? snapshot.announcementEvents : [];
    for (const raw of rows) {
      const event = announcement(raw);
      if (!event) continue;
      const index = events.findIndex((item) => item.id === event.id ||
        (item.city === event.city && item.start === event.start && item.end === event.end &&
          item.venue === event.venue && Model.canonical(item.source) === Model.canonical(event.source)));
      if (index < 0) events.push(event);
      else events[index] = { ...event, ...events[index], noticeId: event.id,
        announcementId: event.announcementId, evidence: event.evidence };
    }
    return events;
  }
  function find(events, id) {
    return id ? events.find((event) => event.id === id || event.noticeId === id) : undefined;
  }
  function restore(seed, records) {
    const raw = (Array.isArray(records) ? records : [])
      .slice(0, 100)
      .flatMap((record) => {
        if (!record || typeof record !== "object") return [];
        const match = /^bilibili-show-(\d+)$/.exec(record.id);
        if (!match) return [];
        return [
          {
            sourceId: "bilibili-show",
            projectId: Number(match[1]),
            url: record.source,
            title: record.title,
            city: record.city,
            venue: record.venue,
            address: record.address,
            category: record.type,
            eventStart: record.start,
            eventEnd: record.end,
            detailVerified: record.detailVerified,
            detailVerifiedAt: record.detailVerifiedAt,
            detailStale: record.detailStale,
            fetchedAt: record.fetchedAt,
            sourceCoordinate:
              record.sourceLocation?.system === "GCJ02"
                ? {
                    type: "GD",
                    coor: `${record.sourceLocation.lng},${record.sourceLocation.lat}`,
                  }
                : null,
          },
        ];
      });
    return merge(seed, raw);
  }
  function featured(events, today, limit = 3) {
    if (!Model.validDate(today)) return [];
    const selected = [],
      seen = new Set(),
      cities = new Set(),
      count = Math.max(0, Math.min(6, Math.floor(limit)));
    const valid = events.filter(
      (event) =>
        event.id &&
        Model.validDate(event.start) &&
        Model.validDate(event.end) &&
        event.start <= event.end,
    );
    const domestic = (event) => !event.country || event.country === "中国";
    const current = (local) =>
      valid
        .filter(
          (event) =>
            domestic(event) === local &&
            event.start <= today &&
            event.end >= today,
        )
        .sort((a, b) => a.end.localeCompare(b.end));
    const upcoming = (local) =>
      valid
        .filter((event) => domestic(event) === local && event.start > today)
        .sort((a, b) => a.start.localeCompare(b.start));
    const add = (event) => {
      if (!event || selected.length >= count || seen.has(event.id)) return;
      selected.push(event);
      seen.add(event.id);
      cities.add(event.city?.replace(/[市县]$/, ""));
    };
    function addUpcoming(pool) {
      pool = pool.filter((event) => !seen.has(event.id));
      while (pool.length && selected.length < count) {
        // 相邻一周内优先换一座城市，不为凑城市跳过最近的活动。
        const week = Date.parse(pool[0].start) + 7 * 86400000;
        const index = pool.findIndex(
          (event) =>
            Date.parse(event.start) <= week &&
            !cities.has(event.city?.replace(/[市县]$/, "")),
        );
        add(pool.splice(index < 0 ? 0 : index, 1)[0]);
      }
    }
    const ongoing = current(true);
    // 保留一场仍可前往的活动，余下位置留给近期新日程。
    add(ongoing[0]);
    addUpcoming(upcoming(true));
    ongoing.forEach(add);
    current(false).forEach(add);
    addUpcoming(upcoming(false));
    valid
      .filter((event) => event.end < today)
      .sort((a, b) => b.end.localeCompare(a.end))
      .forEach(add);
    return selected;
  }
  function cover(event) {
    const name = typeof event?.cover === "string" ? event.cover : "";
    return /^[a-z0-9][a-z0-9_.-]*\.(?:jpe?g|png|webp)$/i.test(name) ? `assets/media/${name}` : "";
  }
  window.RoamEventCatalog = { merge, fromSnapshot, find, restore, featured, cover };
})();
