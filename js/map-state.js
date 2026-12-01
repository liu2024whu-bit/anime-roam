/* 地图公开筛选与活动深链；临时点、周边圆心和坐标不参与序列化。 */
(() => {
  "use strict";
  const layers = new Set(["谷子店", "书店", "展览馆", "电影院", "search", "directory"]);
  const statuses = new Set(["all", "upcoming", "ongoing", "past", "cancelled", "postponed"]);
  const origins = Object.freeze({ "official-announcement": "官方公告", "public-ticket-directory": "票务平台" });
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

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
    const date = new Date(value + "T00:00:00Z");
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }

  function parse(params, { works = [], cities = [] } = {}) {
    const rawCity = params.get("city"),
      rawWork = params.get("work"),
      rawType = safeQuery(params.get("type")),
      layer = layers.has(params.get("layer")) ? params.get("layer") : null,
      page = Number(params.get("page"));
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
      month: validDate(params.get("month") + "-01") ? params.get("month") : "",
      origin: Object.hasOwn(origins, params.get("origin")) ? params.get("origin") : "",
      date: validDate(params.get("date")) ? params.get("date") : "",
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
      "origin",
      "date",
      "q",
      "layer",
      "event",
      "view",
    ])
      if (state[key]) raw.set(key, state[key]);
    raw.set("page", String((state.page || 0) + 1));
    if (state.verified) raw.set("verified", "1");
    if (state.trip) raw.set("trip", "1");
    const clean = parse(raw, catalog),
      params = new URLSearchParams();
    params.set("city", clean.city || "上海市");
    params.set("work", clean.work || "all");
    for (const key of ["status", "type"])
      if (clean[key] !== "all") params.set(key, clean[key]);
    for (const key of ["month", "origin", "date", "q", "layer", "event", "view"])
      if (clean[key]) params.set(key, clean[key]);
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
    const during = (value) =>
      validDate(value) && event.start <= value && value <= event.end;
    const day = during(date) ? date : during(today) ? today : event.start;
    const params = new URLSearchParams({
      date: day, kind: "event", view: "agenda", event: event.id,
    });
    if (event.city) params.set("city", event.city);
    return "#/calendar?" + params;
  }

  window.RoamMapState = { parse, format, safeQuery, publicEventId, calendarLink, origins };
})();
