/* 场馆坐标解析：公开GCJ-02先用百度官方接口转为BD-09；无坐标时查地址。 */
(() => {
  "use strict";
  const cache = new Map();
  function create({ BMap, geocoder, isAlive }) {
    const waits = new Set(),
      pending = new Map(),
      failed = new Map();
    let disposed = false;
    const active = () => !disposed && isAlive();
    const sourceKey = (event) =>
      event.sourceLocation
        ? `GCJ02|${event.sourceLocation.lng}|${event.sourceLocation.lat}`
        : null;
    function waitFor(invoke) {
      return new Promise((resolve) => {
        let finished = false;
        const finish = (result) => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          waits.delete(finish);
          resolve(active() ? result : null);
        };
        const timeout = setTimeout(() => finish(null), 8000);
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
    async function point(event, addressOnly = false) {
      if (!active()) return null;
      if (event.place) return new BMap.Point(event.lng, event.lat);
      if (event.country && event.country !== "中国") return null;
      const source = sourceKey(event);
      if (source) {
        if (pending.has(source)) await pending.get(source);
        if (!cache.has(source)) await convert([event]);
        // 转换失败时保留来源，不拿可能同名的远处场馆替代。
        return cache.get(source) || null;
      }
      if (addressOnly && !window.RoamMapVenues.branchAddress(event)) return null;
      const key = [event.city, event.venue, event.address, Boolean(event.announcementId), addressOnly].join("|");
      if (cache.has(key)) return cache.get(key);
      if (pending.has(key)) return pending.get(key);
      const queries = addressOnly ? [event.address] : /路|街|大道|号/.test(event.address)
        ? [event.address, event.venue]
        : [event.venue];
      const result = (async () => {
        for (const query of [...new Set(queries)]) {
          if (!active()) return null;
          const located = await waitFor((done) =>
            geocoder.getPoint(query, done, event.city),
          );
          if (located) {
            if (event.announcementId) {
              const result = await waitFor((done) => geocoder.getLocation(located, done));
              const city = result?.addressComponents?.city;
              if (!city || city.replace(/市$/, "") !== event.city.replace(/市$/, "")) continue;
            }
            cache.set(key, located);
            return located;
          }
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
    function dispose() {
      disposed = true;
      for (const finish of [...waits]) finish(null);
      pending.clear();
    }
    return { point, prepare: convert, dispose };
  }
  window.RoamMapLocations = { create };
})();
