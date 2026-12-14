/* 地图公开筛选与活动深链；临时点、周边圆心和坐标不参与序列化。 */
(() => {
  "use strict";
  const layers = new Set(["谷子店", "书店", "展览馆", "电影院", "search", "directory"]);
  const statuses = new Set(["all", "upcoming", "ongoing", "past", "cancelled", "postponed"]);
  const origins = Object.freeze({ "official-announcement": "官方公告", "public-ticket-directory": "票务平台", "venue-schedule": "公开排期" });
  const statusNames = { past: "已结束", upcoming: "即将开始", ongoing: "进行中", cancelled: "已取消", postponed: "已延期" };
  const privacy = [
    /我家|家住|家门口|住址|收件地址|收货地址|家庭地址|家庭住处|私人地址|门牌号|宿舍号|身份证|联系方式|手机号|电话号码|邮箱|精确位置|实时位置|定位信息|经纬度|坐标|经度|纬度|北纬|南纬|东经|西经|GPS/i,
    /密码|密钥|验证码|访问令牌|授权令牌|(?:api[ _-]*key|access[ _-]*token|authorization|cookie|bearer)\b|\bsk-[a-z0-9-]{8,}|\b(?:token|secret|ak)\s*[:=]/i,
    /@|https?:|\d{6,}|[a-z0-9_-]{24,}|\b1[3-9]\d(?:[\s,、.-]*\d){8}(?!\d)|\b(?:lat|lng|lon|latitude|longitude)\s*[:=]/i,
    /(?:^|[^\d.])[-+]?\d{1,3}(?:\.\d+)?\s*[,、;]\s*[-+]?\d{1,3}(?:\.\d+)?(?:[^\d.]|$)|(?:^|[^\d.])[-+]?\d{1,3}\.\d+\s*(?:\/|\s)\s*[-+]?\d{1,3}\.\d+(?:[^\d.]|$)/,
    /(?:路|街|弄|巷|胡同|道|村|小区|公寓|宿舍|大厦|花园)\s*[0-9零〇一二三四五六七八九十百千两]+(?:\s*-\s*\d+)?\s*(?:号(?!馆)|栋|幢|单元|室)|[0-9零〇一二三四五六七八九十百千两]+\s*(?:号楼|栋|幢|单元|室)/u,
  ];
  const publicEventId = (value) =>
    typeof value === "string" &&
    !value.startsWith("place-") &&
    /^[A-Za-z0-9][A-Za-z0-9-]{0,95}$/.test(value);

  function safeQuery(value) {
    if (typeof value !== "string") return "";
    const query = value.trim();
    const checked = query.normalize("NFKC");
    if (
      query.length > 80 ||
      /收件地址|门牌号|联系方式|手机号|邮箱|北纬|南纬|东经|西经|\b(?:cookie|bearer)\b|\bsk-[a-z0-9-]{8,}|(?:^|[^0-9])1[3-9][0-9][\s.-]*[0-9]{4}[\s.-]*[0-9]{4}(?![0-9])/i.test(checked) ||
      /[\u0000-\u001f\u007f]|@|https?:|\d{6,}|[A-Za-z0-9_-]{24,}|我家|住址|家住|身份证|实时位置|精确位置|GPS|坐标|经度|纬度|(?:lat|lng|lon|latitude|longitude)\s*[:=]/i.test(
        checked,
      ) ||
      /(?:^|[^\d.])[-+]?\d{1,3}(?:\.\d+)?\s*[,，;；]\s*[-+]?\d{1,3}(?:\.\d+)?(?:[^\d.]|$)/.test(
        checked,
      ) ||
      /(?:^|[^\d.])[-+]?\d{1,3}\.\d+\s+[-+]?\d{1,3}\.\d+(?:[^\d.]|$)/.test(
        checked,
      ) ||
      /^[-+]?\d{1,3}\s+[-+]?\d{1,3}$/.test(checked)
    )
      return "";
    return query;
  }

  function containsPrivate(value) {
    return /[\u0000-\u001f\u007f\uE000\uE001]/.test(value) || privacy.some((check) => check.test(value));
  }

  function publicQuery(value) {
    if (typeof value !== "string") return "";
    const query = value.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
    return query && !containsPrivate(query) ? window.RoamMapState.safeQuery(query) : "";
  }

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
    const date = new Date(value + "T00:00:00Z");
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }

  function dateRange(start, end) {
    const date = validDate(start) ? start : "";
    return { date, endDate: date && validDate(end) && end > date ? end : "" };
  }

  function setDates(params, start, end) {
    const { date, endDate } = dateRange(start, end);
    for (const key of ["date", "fromDate", "toDate"]) params.delete(key);
    if (endDate) {
      params.set("fromDate", date);
      params.set("toDate", endDate);
    } else if (date) params.set("date", date);
  }

  function parse(params, { works = [], cities = [] } = {}) {
    const rawCity = params.get("city"),
      rawWork = params.get("work"),
      rawType = safeQuery(params.get("type")),
      layer = layers.has(params.get("layer")) ? params.get("layer") : null,
      page = Number(params.get("page"));
    const day = validDate(params.get("date")) ? params.get("date") : "";
    const from = params.get("fromDate"), to = params.get("toDate");
    const period = !day && validDate(from) && validDate(to) && from <= to;
    const month = validDate(params.get("month") + "-01") ? params.get("month") : "";
    return {
      city:
        rawCity === "all" ||
        cities.includes(rawCity) ||
        /^[\u4e00-\u9fff]{2,12}[市县]$/.test(rawCity || "")
          ? rawCity
          : null,
      work: rawWork === "all" || works.includes(rawWork) ? rawWork : null,
      status: statuses.has(params.get("status")) ? params.get("status") : "all",
      type: rawType && rawType.length <= 40 ? rawType : "all",
      month,
      monthBy: month && ["opening", "hosting"].includes(params.get("monthBy")) ? params.get("monthBy") : "",
      origin: Object.hasOwn(origins, params.get("origin")) ? params.get("origin") : "",
      date: day || (period ? from : ""),
      endDate: period && to > from ? to : "",
      verified: params.get("verified") === "1",
      trip: params.get("trip") === "1",
      view: params.get("view") === "satellite" ? "satellite" : null,
      q: safeQuery(params.get("q")),
      layer,
      page:
        layer && Number.isSafeInteger(page) && page >= 1 && page <= 100
          ? page - 1
          : 0,
      event:
        !layer && publicEventId(params.get("event"))
          ? params.get("event")
          : null,
    };
  }

  function format(state, catalog) {
    const raw = new URLSearchParams();
    for (const key of [
      "city",
      "work",
      "status",
      "type",
      "month",
      "monthBy",
      "origin",
      "q",
      "layer",
      "event",
      "view",
    ])
      if (state[key]) raw.set(key, state[key]);
    setDates(raw, state.date, state.endDate);
    raw.set("page", String((state.page || 0) + 1));
    if (state.verified) raw.set("verified", "1");
    if (state.trip) raw.set("trip", "1");
    const clean = parse(raw, catalog),
      params = new URLSearchParams();
    params.set("city", clean.city || "上海市");
    params.set("work", clean.work || "all");
    for (const key of ["status", "type"])
      if (clean[key] !== "all") params.set(key, clean[key]);
    for (const key of ["month", "monthBy", "origin", "q", "layer", "event", "view"])
      if (clean[key]) params.set(key, clean[key]);
    setDates(params, clean.date, clean.endDate);
    if (clean.layer && clean.page) params.set("page", String(clean.page + 1));
    if (clean.verified) params.set("verified", "1");
    if (clean.trip) params.set("trip", "1");
    return "#/map?" + params.toString();
  }

  function calendarLink(event, date, today) {
    if (
      !event || event.place || !publicEventId(event.id) ||
      !validDate(event.start) || !validDate(event.end) || event.start > event.end
    ) return "";
    const day = window.RoamCalendarModel.eventDay(event, date, today);
    if (!day) return "";
    const params = new URLSearchParams({
      date: day, kind: "event", view: "agenda", event: event.id,
    });
    if (event.city) params.set("city", event.city);
    return "#/calendar?" + params;
  }

  // Keep map results and statistics on the same public filters. No local pins or itinerary parameters enter this link.
  function statsHref(filters = {}) {
    const params = new URLSearchParams({ atlas: "static" });
    for (const key of ["city", "work", "type", "status", "month", "origin"]) {
      if (filters[key] && filters[key] !== "all") params.set(key, filters[key]);
    }
    if (filters.month && filters.monthBy) params.set("monthBy", filters.monthBy);
    setDates(params, filters.date, filters.endDate);
    if (filters.verified) params.set("verified", "1");
    const query = safeQuery(filters.q);
    if (query) params.set("q", query);
    return "#/map?" + params;
  }

  function matchesMonth(event, month, monthBy) {
    const calendar = window.RoamCalendarModel;
    // 月度统计只计入实际举办的线下活动。普通月份检索仍可找到延期和取消公告。
    if (monthBy && (calendar.eventChange(event) || /线上|線上|online/i.test(event.venue || ""))) return false;
    return monthBy === "opening" ? calendar.firstOpenDay(event).slice(0, 7) === month : calendar.overlapsMonth(event, month);
  }

  function isVerified(event) {
    return event.live ? event.detailVerified && !event.detailStale : event.verified;
  }
  function matches(event, state, matchesWork, query) {
    const calendar = window.RoamCalendarModel;
    return (
      (!state.city || state.city === "all" || event.city === state.city) &&
      matchesWork(event) &&
      (state.type === "all" || event.type === state.type) &&
      (!state.month || matchesMonth(event, state.month, state.monthBy)) &&
      (!state.origin || event.sourceType === state.origin || (state.origin === "official-announcement" && event.announcementId) ||
        (state.origin === "venue-schedule" && event.venueSchedule)) &&
      (!state.verified || isVerified(event)) &&
      (!state.date || calendar.overlapsDates(event, state.date, state.endDate || state.date)) &&
      (!query || Number.isFinite(query.rank(event))) &&
      (state.status === "all" || (calendar.eventChange(event) || window.Roam.status(event)) === statusNames[state.status])
    );
  }

  window.RoamMapState = { parse, format, dateRange, setDates, safeQuery, publicQuery, containsPrivate, publicEventId,
    calendarLink, statsHref, matches, matchesMonth, isVerified, origins, statusNames };
})();
