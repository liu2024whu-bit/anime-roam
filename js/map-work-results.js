/* Related records are useful even when the selected work has no scheduled activity. */
(() => {
  "use strict";
  const A = window.Roam;
  const Works = window.RoamWorkPins;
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

  function lookupTerm(state, keyword) {
    const work = selectedWork(state);
    return window.RoamMapLanguage.publicQuery(keyword || work?.title || "");
  }

  function updateLookup(previous, reply) {
    const merge = (field, key, ready) => {
      const current = Array.isArray(reply[field]) ? reply[field] : [];
      if (ready || !previous?.[field]?.length) return current;
      return [...new Map([...previous[field], ...current].map((item) => [item[key], item])).values()];
    };
    return {
      ...reply,
      items: merge("items", "id", ["ok", "cached"].includes(reply.sources?.tickets)),
      notices: merge("notices", "url", reply.sources?.notices === "ok"),
    };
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
    const venues = window.RoamMapVenues.group(local.filter(isVenue).map((event) => ({ event })));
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
      const hasOngoing = local.some(active);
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
        ${notices ? `<button type="button" class="text-link" data-map-work-path="notices" aria-controls="map-activity-notices" aria-expanded="false">联网查活动 ${A.icon("right")}</button>` : ""}
        ${added.slice(0, notices ? 2 : 3).join("")}</div>
      ${notices ? `<section class="map-activity-notices" id="map-activity-notices" data-notice-term="${A.esc(term)}" hidden></section>` : ""}
    </section>`;
  }

  window.RoamMapWorkResults = { guidance, isVenue, venueRecord, lookupTerm, selectedWork, updateLookup };
})();
