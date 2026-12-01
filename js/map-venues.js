/* 以公开场馆名或票务源坐标归并同址活动；保留每条活动的身份与日期。 */
(() => {
  "use strict";
  const normalize = (value) =>
    String(value || "")
      .normalize("NFKC")
      .replace(/\s+/g, "")
      .toLowerCase();
  function sourceKey(event) {
    const point =
      event.place &&
      /^https:\/\/map\.baidu\.com\/search\//.test(event.source || "")
        ? { system: "BD09", lng: event.lng, lat: event.lat }
        : event.sourceType === "public-ticket-directory" &&
            event.sourceLocation?.system === "GCJ02"
          ? event.sourceLocation
          : null;
    if (
      !point ||
      !Number.isFinite(point.lng) ||
      !Number.isFinite(point.lat) ||
      point.lng < 73 ||
      point.lng > 136 ||
      point.lat < 17 ||
      point.lat > 54
    )
      return "";
    return `${normalize(event.city)}|${point.system}|${point.lng},${point.lat}`;
  }
  function group(records) {
    const parents = records.map((_, index) => index);
    const root = (index) => {
      while (parents[index] !== index) {
        parents[index] = parents[parents[index]];
        index = parents[index];
      }
      return index;
    };
    const join = (indices) => {
      for (const index of indices.slice(1)) {
        const a = root(indices[0]),
          b = root(index);
        parents[Math.max(a, b)] = Math.min(a, b);
      }
    };
    const coordinates = new Map(),
      venues = new Map();
    const append = (map, key, index) => {
      if (!key) return;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(index);
    };
    records.forEach(({ event }, index) => {
      append(coordinates, sourceKey(event), index);
      if (normalize(event.city) && normalize(event.venue))
        append(
          venues,
          normalize(event.city) + "|" + normalize(event.venue),
          index,
        );
    });
    coordinates.forEach(join);
    venues.forEach((indices) => {
      const sources = new Set(
        indices.map((index) => sourceKey(records[index].event)).filter(Boolean),
      );
      if (sources.size <= 1) join(indices);
      else {
        // 同名但异址的分店不合并；明确相同的公开地址可消除坐标细差。
        const addresses = new Map();
        indices.forEach((index) => {
          const event = records[index].event,
            address = normalize(event.address);
          if (address.length >= 6 && address !== normalize(event.venue))
            append(addresses, address, index);
        });
        addresses.forEach(join);
      }
    });
    const grouped = new Map();
    records.forEach(({ event, point }, index) => {
      const key = root(index);
      if (!grouped.has(key))
        grouped.set(key, {
          id: records[key].event.id,
          venue: records[key].event.venue,
          events: [],
          point: null,
        });
      const entry = grouped.get(key);
      entry.events.push(event);
      if (!entry.point && point) entry.point = point;
    });
    return [...grouped.values()];
  }
  function dateLabel(event) {
    if (!event.start || !event.end) return "";
    const start = event.start.replaceAll("-", "."),
      end = event.end.replaceAll("-", ".");
    if (start === end) return start;
    return (
      start +
      " — " +
      (start.slice(0, 4) === end.slice(0, 4) ? end.slice(5) : end)
    );
  }
  window.RoamMapVenues = { group, dateLabel };
})();
