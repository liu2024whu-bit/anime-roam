/* 场馆坐标解析：公开GCJ-02先用百度官方接口转为BD-09；无坐标时查地址。 */
(() => {
  "use strict";
  const entranceSuffix = /(?:[\s·—－-]+|[（(])(?:(?:正|主|东南|东北|西南|西北|东|西|南|北)(?:门|入口|出入口)|入口|出入口)[）)]?$/u;
  const numberedStreet = address => window.RoamEventCatalog.numberedStreet(address);
  const sameCity = (a, b) => a?.replace(/市$/, "") === b?.replace(/市$/, "");
  const validPoint = p => Number.isFinite(p?.lng) && Number.isFinite(p?.lat) &&
    Math.abs(p.lng) <= 180 && Math.abs(p.lat) < 85 && Boolean(p.lng || p.lat);
  function venueTarget(event, addressOnly = false) {
    const catalog = window.RoamEventCatalog;
    if (!catalog || event.place || event.local || event.sourceLocation || !event.city || !event.venue ||
        (event.country && event.country !== "中国") || window.RoamCalendarModel.eventChange(event)) return null;
    const scheduled = catalog.knownVenue(event);
    if (scheduled) return { key: "venue|" + scheduled.id, venue: scheduled };
    if (event.detailStale || !(event.live ? event.detailVerified : event.verified) ||
        !/^https:\/\//.test(event.source) || event.city === event.venue ||
        /线上|線上|online|待定|详见|另行通知/i.test(event.venue)) return null;
    const street = numberedStreet(event.address);
    const district = window.RoamEventCatalog.addressDistrict(event.address);
    const reference = catalog.referenceVenue(event.city, event.venue);
    if (reference && (!district || reference.district === district) && (!street || street === numberedStreet(reference.address)))
      return { key: "venue|" + reference.id, venue: reference };
    if (!street && (addressOnly || event.venue.length < 4)) return null;
    return { key: JSON.stringify([event.city, event.venue, district, street]), street };
  }
  // SDK 按次检索场馆。让用户刚输入的地点排在尚未发出的活动标注前面。
  function searchQueue(interval) {
    const foreground = [], background = [];
    let next = 0, timer, closed = false;
    function dispatch() {
      if (closed || timer) return;
      while (foreground.length || background.length) {
        const delay = next - Date.now();
        if (delay > 0) {
          timer = setTimeout(() => { timer = null; dispatch(); }, delay);
          return;
        }
        const request = foreground.shift() || background.shift();
        const ready = request.current();
        request.resolve(ready);
        if (ready) next = Date.now() + interval;
      }
    }
    function reserve(current, interactive = true) {
      if (closed || !current()) return Promise.resolve(false);
      return new Promise(resolve => {
        (interactive ? foreground : background).push({ current, resolve });
        dispatch();
      });
    }
    function dispose() {
      closed = true;
      clearTimeout(timer);
      for (const request of [...foreground, ...background]) request.resolve(false);
      foreground.length = background.length = 0;
    }
    return { reserve, dispose };
  }
  function create({ BMap, geocoder, isAlive, searchInterval = 0 }) {
    const searches = searchQueue(searchInterval);
    const cache = new Map(),
      waits = new Set(),
      pending = new Map(),
      failed = new Map();
    let disposed = false;
    const active = () => !disposed && isAlive();
    const sourceKey = (event) =>
      event.sourceLocation?.system === "GCJ02"
        ? `GCJ02|${event.sourceLocation.lng}|${event.sourceLocation.lat}`
        : null;
    function waitFor(invoke, timeoutMs = 8000) {
      return new Promise((resolve) => {
        let finished = false;
        const finish = (result) => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          waits.delete(finish);
          resolve(active() ? result : null);
        };
        const timeout = setTimeout(() => finish(null), timeoutMs);
        waits.add(finish);
        if (!active()) finish(null);
        else {
          try {
            invoke(finish);
          } catch {
            finish(null);
          }
        }
      });
    }
    async function namedVenuePoint(venue, street) {
      if (!BMap.LocalSearch || !await searches.reserve(active, false) || !active()) return null;
      return waitFor((done) => {
        const search = new BMap.LocalSearch(venue.city, {
          pageCapacity: 6,
          onSearchComplete(result) {
            const count = Math.min(result?.getCurrentNumPois?.() ?? 0, 6);
            let entrance, match;
            for (let index = 0; index < count; index++) {
              const poi = result.getPoi?.(index);
              if (!validPoint(poi?.point) || (poi.city && !sameCity(poi.city, venue.city)) ||
                  (street && numberedStreet(poi.address) !== street)) continue;
              const district = window.RoamEventCatalog.addressDistrict(poi.address);
              if (venue.district && district && venue.district !== district) continue;
              if (window.RoamEventCatalog.matchesVenueName(venue, poi.title)) {
                if (match && (match.point.lng !== poi.point.lng || match.point.lat !== poi.point.lat)) return done(null);
                match = poi;
                continue;
              }
              const label = typeof poi.title === "string" && poi.title.replace(entranceSuffix, "");
              if (street && !entrance && label && label !== poi.title && window.RoamEventCatalog.matchesVenueName(venue, label)) entrance = poi;
            }
            done(match || entrance || null);
          },
        });
        search.search(venue.name, { forceLocal: true });
      }, 3200);
    }
    async function confirmedPoint(point, city, venue) {
      if (!validPoint(point)) return null;
      const result = await waitFor((done) => geocoder.getLocation(point, done));
      const parts = result?.addressComponents;
      return parts?.city && sameCity(parts.city, city) &&
        (!venue || parts.district === venue.district) ? point : null;
    }
    async function confirmedAddress(event, street) {
      const venue = { name: event.venue, city: event.city, district: window.RoamEventCatalog.addressDistrict(event.address) };
      const poi = await namedVenuePoint(venue, street);
      if (!poi) return null;
      if (poi.city || (/[市县]$/.test(event.city) && String(poi.address).startsWith(event.city))) return poi.point;
      return confirmedPoint(poi.point, event.city);
    }
    async function convert(events) {
      if (!BMap.Convertor || !active()) return;
      const entries = [
        ...new Map(
          events
            .filter((event) => sourceKey(event))
            .map((event) => [sourceKey(event), event]),
        ).entries(),
      ].filter(
        ([key]) =>
          !cache.has(key) &&
          !pending.has(key) &&
          (!failed.has(key) || Date.now() - failed.get(key) >= 60000),
      );
      const requests = [];
      for (let offset = 0; offset < entries.length && active(); offset += 10) {
        const batch = entries
          .slice(offset, offset + 10)
          .filter(([key]) => !cache.has(key) && !pending.has(key));
        if (!batch.length) continue;
        const result = waitFor((done) => {
          const points = batch.map(
            ([, event]) =>
              new BMap.Point(
                event.sourceLocation.lng,
                event.sourceLocation.lat,
              ),
          );
          new BMap.Convertor().translate(points, 3, 5, (value) =>
            done(value?.status === 0 ? value.points : null),
          );
        });
        for (const [key] of batch) pending.set(key, result);
        requests.push(
          result.then((points) =>
            batch.forEach(([key, event], index) => {
              const converted = points?.[index],
                original = event.sourceLocation;
              if (
                converted &&
                Number.isFinite(converted.lng) &&
                Number.isFinite(converted.lat) &&
                Math.abs(converted.lng - original.lng) < 0.1 &&
                Math.abs(converted.lat - original.lat) < 0.1
              )
                cache.set(key, converted);
              else if (active()) failed.set(key, Date.now());
              pending.delete(key);
            }),
          ),
        );
      }
      await Promise.all(requests);
    }
    async function point(event, addressOnly = false, reference) {
      if (!active()) return null;
      if (event.place) return new BMap.Point(event.lng, event.lat);
      if (event.country && event.country !== "中国") return null;
      const loc = event.sourceLocation;
      if (loc?.system === "BD09" && validPoint(loc)) return new BMap.Point(loc.lng, loc.lat);
      const source = sourceKey(event);
      if (source) {
        if (pending.has(source)) await pending.get(source);
        if (!cache.has(source)) await convert([event]);
        // 转换失败时保留来源，不拿可能同名的远处场馆替代。
        return cache.get(source) || null;
      }
      const target = reference ? { key: "venue|" + reference.id, venue: reference } : venueTarget(event, addressOnly);
      if (!target && (event.source || (addressOnly && !window.RoamMapVenues.branchAddress(event)))) return null;
      const venue = target?.venue;
      const key = target ? target.key
        : [event.city, event.venue, event.address, Boolean(event.announcementId), addressOnly].join("|");
      if (cache.has(key)) return cache.get(key);
      if (pending.has(key)) return pending.get(key);
      const queries = venue ? [venue.address] : addressOnly ? [event.address] : /路|街|大道|号/.test(event.address)
        ? [event.address, event.venue]
        : [event.venue];
      const result = (async () => {
        if (target && !venue) {
          const point = await confirmedAddress(event, target.street);
          if (point) cache.set(key, point);
          return point;
        }
        if (venue && !reference) {
          const candidate = await namedVenuePoint(venue);
          const named = await confirmedPoint(candidate?.point, event.city, venue);
          if (named) {
            cache.set(key, named);
            return named;
          }
        }
        for (const query of [...new Set(queries)]) {
          if (!active()) return null;
          const located = await waitFor((done) =>
            geocoder.getPoint(query, done, event.city),
          );
          if (!located || !Number.isFinite(located.lng) || !Number.isFinite(located.lat)) continue;
          const point = venue || event.announcementId ? await confirmedPoint(located, event.city, venue) : located;
          if (!point) continue;
          cache.set(key, point);
          return point;
        }
        return null;
      })();
      pending.set(key, result);
      try {
        return await result;
      } finally {
        pending.delete(key);
      }
    }
    async function locateReferences(venues, signal) {
      const records = await Promise.all(venues.map(async venue => {
        if (signal.aborted) return null;
        const resolved = await point({ city: venue.city, country: "中国" }, true, venue);
        if (!resolved || signal.aborted || !active()) return null;
        return {
          id: "place-catalog-" + venue.id, place: true, title: venue.name, venue: venue.name,
          address: venue.address, city: venue.city, country: "中国",
          category: venue.poiKind === "transport" ? "交通枢纽" : "活动场馆", poiKind: venue.poiKind || "destination",
          lng: resolved.lng, lat: resolved.lat, sourceName: venue.sourceName || "场馆公开地址",
          source: venue.url || "https://map.baidu.com/search/" + encodeURIComponent(venue.city + venue.name),
        };
      }));
      return signal.aborted ? [] : records.filter(Boolean);
    }
    function dispose() {
      disposed = true;
      searches.dispose();
      for (const finish of [...waits]) finish(null);
      pending.clear();
      cache.clear();
    }
    return { point, confirmedAddress, prepare: convert, locateReferences, reserveSearch: searches.reserve, dispose };
  }
  window.RoamMapLocations = { create, numberedStreet, venueTarget };
})();
