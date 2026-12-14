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
        : (event.sourceType === "public-ticket-directory" || event.verified) &&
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
  function branchAddress(event) {
    let address = normalize(event.address);
    const city = normalize(event.city);
    if (city && address.startsWith(city)) address = address.slice(city.length);
    const street = window.RoamEventCatalog?.numberedStreet(event.address);
    if (street) return window.RoamEventCatalog.addressDistrict(event.address) + street;
    // 同一家商场的展台楼层、中庭说明不能区分门店，也不能单独当地址查询。
    if (event.verified && /(?:负?[一二三四五六七八九十\d]+楼|[bl]\d层?|\df|中庭|展台|展位)/iu.test(address) &&
        !/[路街巷道区县]|分店|分馆/u.test(address)) return "";
    return address.length >= 4 && address !== normalize(event.venue) &&
      !/^(?:地址待|待定|详细地址见|详见|见公告|见活动)/u.test(address) ? address : "";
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
    const ambiguous = new Set();
    venues.forEach((indices) => {
      const sources = new Set(
        indices.map((index) => sourceKey(records[index].event)).filter(Boolean),
      );
      const addresses = new Map();
      for (const index of indices) append(addresses, branchAddress(records[index].event), index);
      if (sources.size <= 1 && addresses.size <= 1) join(indices);
      else {
        // A shared name alone cannot choose between different published branches.
        indices.forEach((index) => ambiguous.add(index));
        addresses.forEach(branch => {
          const points = new Set(branch.map(index => sourceKey(records[index].event)).filter(Boolean));
          if (points.size <= 1) join(branch);
        });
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
      if (ambiguous.has(index)) entry.ambiguous = true;
      entry.events.push(event);
      if (!entry.point && point) entry.point = point;
    });
    return [...grouped.values()];
  }
  // Baidu converts up to ten coordinates per call. Address lookups can proceed
  // independently, so a stalled conversion does not hold up the first marker.
  async function locate(groups, { prepare, point, active, onPoint }) {
    const batches = [], singles = [], retry = [];
    for (const group of groups) {
      const events = group.events.filter((event) => !event.country || event.country === "中国");
      if (!events.length) continue;
      const first = events.find((event) => event.sourceLocation) || events[0];
      const task = { group, first, events };
      if (!first.sourceLocation) singles.push(task);
      else {
        if (!batches.length || batches.at(-1).length === 10) batches.push([]);
        batches.at(-1).push(task);
      }
    }
    async function pool(items, limit, run) {
      let cursor = 0;
      await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (active() && cursor < items.length) await run(items[cursor++]);
      }));
    }
    async function resolve(task, event) {
      if (!active()) return false;
      let result;
      try { result = await point(event); } catch { return false; }
      if (!active() || !result) return false;
      await onPoint(task.group, result);
      return true;
    }
    async function primary(task) {
      if (!await resolve(task, task.first) && active() && task.events.length > 1) retry.push(task);
    }
    await Promise.all([
      pool(batches, 2, async (batch) => {
        try { await prepare(batch.map((task) => task.first)); }
        catch {
          if (active()) retry.push(...batch.filter((task) => task.events.length > 1));
          return;
        }
        await Promise.all(batch.map(primary));
      }),
      pool(singles, 4, primary),
    ]);
    // Another event at the same venue may supply a usable address or coordinate.
    await pool(retry, 4, async (task) => {
      const key = (event) => JSON.stringify([event.city, event.venue, event.address, event.sourceLocation, !!event.announcementId]);
      const tried = new Set([key(task.first)]);
      for (const event of task.events) {
        if (!active()) break;
        const id = key(event);
        if (tried.has(id)) continue;
        tried.add(id);
        if (await resolve(task, event)) break;
      }
    });
  }
  window.RoamMapVenues = { group, locate, branchAddress };
})();
