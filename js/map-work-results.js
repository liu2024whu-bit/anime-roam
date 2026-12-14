/* Related records are useful even when the selected work has no scheduled activity. */
(() => {
  "use strict";
  const A = window.Roam;
  const Works = window.RoamWorkPins;
  const { update: updateLookup, read: readLookup, incomplete: lookupUnavailable } = window.RoamActivityLookup;
  const isVenue = (event) => Boolean(event.venue && event.venue !== event.city &&
    /^https:\/\//.test(event.source) && window.RoamMapState.publicEventId(event.id));

  function venueRecord(event, activityCount = 1) {
    return {
      id: "place-catalog-" + event.id, eventId: event.id, directory: true, place: true,
      title: event.venue, venue: event.venue, address: event.address, city: event.city,
      country: event.country, category: "活动场馆", source: event.source,
      sourceName: event.sourceName || "活动原页", activityCount,
    };
  }

  function selectedWork(state) {
    const work = Works.find(state.work);
    return work?.id === "general" ? null : work;
  }

  function namedVenues(records, city, name) {
    const key = (value) => value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
    const wanted = key(name);
    const matches = records.filter((item) => item.city === city && isVenue(item) && key(item.venue) === wanted);
    return window.RoamMapVenues.group(matches.map((event) => ({ event }))).map(({ events }) => {
      const latest = events.reduce((a, b) => a.start >= b.start ? a : b);
      return { ...venueRecord(latest, events.length), eventIds: events.map((item) => item.id) };
    });
  }

  function lookupTerm(state, keyword) {
    const work = selectedWork(state);
    return window.RoamMapLanguage.publicQuery(keyword || work?.title || "");
  }

  function noticeRows(items, limit = 5) {
    const rows = [], seen = new Set();
    for (const item of items) {
      const href = A.safeURL(item?.url);
      if (!item?.title || !href.startsWith("https://")) continue;
      const url = new URL(href);
      if (url.username || url.password) continue;
      url.hash = "";
      const key = url.hostname.replace(/^www\./, "") + url.pathname + url.search;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ ...item, url: url.href });
      if (rows.length === limit) break;
    }
    return rows;
  }

  function noticeList(items) {
    return `<ul>${items.map((item) => `<li>
      <a href="${A.esc(item.url)}" target="_blank" rel="noopener noreferrer">${A.esc(item.title)} ${A.icon("external")}</a>
      <small>${A.esc([item.source, item.published && (/^\d{4}-/.test(item.published) ? "发布于 " + item.published : item.published)].filter(Boolean).join(" · "))}</small>
    </li>`).join("")}</ul>`;
  }

  function groupAnnouncements(records, statusOf) {
    const announcements = new Map(), membership = new Map();
    for (const record of records) {
      if (!record.verified || record.place || !record.city || !record.start || !record.end || !/^https:\/\//.test(record.source)) continue;
      const key = JSON.stringify([record.source, record.work, record.title, record.type, record.start, record.end, statusOf(record)]);
      if (!announcements.has(key)) announcements.set(key, { cities: new Set(), events: [] });
      const group = announcements.get(key);
      group.events.push(record);
      group.cities.add(record.city);
      membership.set(record.id, group);
    }
    return records.flatMap((record) => {
      const group = membership.get(record.id);
      if (!group || group.cities.size < 3) return [record];
      return group.events[0] === record ? [group] : [];
    });
  }

  function guidance({ state, records, visible, keyword, looseQuery, directory = false,
    localSearch = false, active }) {
    const work = selectedWork(state);
    if ((!work && !keyword) || (directory && visible.length)) return "";
    const hasCurrent = !directory && visible.length && (visible.some(active) || state.status !== "all" || state.date);

    const matches = Works.matcher(state.work);
    const related = records.filter((record) => matches(record) &&
      (work || Number.isFinite(looseQuery?.rank(record))));
    const local = related.filter((record) => state.city === "all" || record.city === state.city);
    const scoped = Boolean(state.date || state.month || state.origin || state.verified || (work && state.q) || state.status !== "all" || state.type !== "all");
    const venueEvents = local.filter(event => isVenue(event) && (!keyword || Number.isFinite(looseQuery?.rank(event))));
    const venues = window.RoamMapVenues.group(venueEvents.map((event) => ({ event })));
    const otherCities = new Set(related.filter((row) => row.city && row.city !== state.city &&
      (!directory || isVenue(row))).map((row) => row.city));
    const added = [];
    function action(id, label) {
      added.push(`<button type="button" class="text-link" data-map-work-path="${id}">${label}</button>`);
    }
    if (!visible.length && work && keyword && records.some((record) => !matches(record) &&
      Number.isFinite(looseQuery?.rank(record)))) action("all-works", "搜索全部作品");
    if (!visible.length && scoped && (directory ? venues.length : local.length)) action("relax", "放宽筛选");
    if (!directory && venues.length && !hasCurrent) {
      const hasOngoing = venueEvents.some(active);
      action("venues", hasOngoing ? `查看相关场馆 ${venues.length} 处` : `查看历史举办地 ${venues.length} 处`);
    }
    if (state.city !== "all" && otherCities.size) action("cities", "查看其他城市");

    const term = lookupTerm(state, keyword);
    if (term && localSearch && !venues.length) action("poi", work && !keyword ? "搜同名地点" : "在地图上搜地点");
    if (term && term.length >= 2 && term.length <= 48) {
      const news = new URLSearchParams({ scope: "online" });
      news.set(work?.subject && !keyword ? "q" : "draft", term);
      added.push(`<a class="text-link" href="#/library?${A.esc(news)}">查公开资讯 ${A.icon("right")}</a>`);
    }
    const title = directory ? "暂无符合条件的场馆记录" : hasCurrent ? ""
      : visible.length ? "暂时只查到往期活动" : "暂无符合条件的活动";
    const notices = !directory && term.length >= 2 && term.length <= 48;
    if (!added.length && !notices) return "";
    return `<section class="map-work-guidance" aria-label="搜索建议">
      ${title ? `<p>${title}</p>` : ""}<div>
        ${notices ? `<button type="button" class="text-link" data-map-work-path="notices" aria-controls="map-activity-notices" aria-expanded="false"><span>联网查活动</span>${A.icon("right")}</button>` : ""}
        ${added.slice(0, notices ? 2 : 3).join("")}</div>
      ${notices ? `<section class="map-activity-notices" id="map-activity-notices" data-notice-term="${A.esc(term)}" hidden></section>` : ""}
    </section>`;
  }

  window.RoamMapWorkResults = { guidance, isVenue, venueRecord, namedVenues, lookupTerm, selectedWork,
    updateLookup, readLookup, lookupUnavailable, noticeRows, noticeList, groupAnnouncements };
})();
