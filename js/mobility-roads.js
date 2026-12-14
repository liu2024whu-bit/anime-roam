/* 百度规划结果的几何、距离与时长。次元漫游项目组，2026-12-02。 */
(() => {
  "use strict";
  // 站序和有效性由行程编辑器决定。只在当前地图会话内复用同一份道路结果。
  function itineraryDay({day, stops, index, issues}, review) {
    const points = stops.map((item, i) => {
      const name = item.venue || item.title;
      const pin = review?.points[i] || item;
      if (Number.isFinite(pin.lng) && Number.isFinite(pin.lat))
        return {name, lng: pin.lng, lat: pin.lat, system: "BD09"};
      const pos = item.sourceLocation;
      return pos ? {name, lng: pos.lng, lat: pos.lat, system: pos.system} : null;
    });
    return {
      label: [day.date, day.city].filter(Boolean).join(" · ") || "第 " + index + " 天",
      travelMode: day.mode, stops: points, excluded: issues.length,
      segments: review?.segments, reviewedAt: review?.at,
    };
  }
  function geometry(plan, transit = false) {
    const paths = [];
    const count = transit ? plan.getNumTotal?.() : plan.getNumRoutes();
    for (let i = 0; i < (count || 0); i++) {
      const part = transit ? plan.getTotal(i) : plan.getRoute(i);
      const path = (part?.getPath?.() || part?.getPoints?.() || []).filter(p =>
        Number.isFinite(p?.lng) && Number.isFinite(p?.lat));
      if (path.length > 1) paths.push(path);
    }
    const quantity = value => Number.isFinite(value) && value >= 0 ? value : null;
    return { paths, meters:quantity(plan.getDistance(false)), seconds:quantity(plan.getDuration(false)) };
  }

  function routeAccess(paths, from, to, distance) {
    const candidates = [
      { side: "start", point: paths[0]?.[0], selected: from },
      { side: "end", point: paths.at(-1)?.at(-1), selected: to },
    ];
    return candidates.flatMap(({ side, point, selected }) => {
      if (!point || !selected) return [];
      const meters = distance(selected, point);
      return Number.isFinite(meters) && meters >= 80 ? [{ side, point, meters }] : [];
    });
  }

  function accessNote(access = []) {
    return access.map(({ side, meters }) =>
      `道路${side === "start" ? "起点" : "终点"}距所选地点约 ${Math.round(meters / 10) * 10} 米`).join("，");
  }

  function directionLink(start, end, mode) {
    const transport = { walk: "walking", transit: "transit", drive: "driving" };
    const publicPoint = ({ record, point }) => record && !record.local &&
      (!record.country || record.country === "中国") &&
      Number.isFinite(point?.lat) && Number.isFinite(point?.lng);
    if (!Object.hasOwn(transport, mode) || !publicPoint(start) || !publicPoint(end) ||
        !start.record.city || start.record.city !== end.record.city) return "";
    const endpoint = ({ record, point }) => {
      const venue = (record.venue || record.title || "").replace(/[|\r\n]/g, " ");
      return `latlng:${point.lat.toFixed(6)},${point.lng.toFixed(6)}|name:${venue}`;
    };
    return "https://api.map.baidu.com/direction?" + new URLSearchParams({
      origin: endpoint(start), destination: endpoint(end),
      mode: transport[mode], region: start.record.city, coord_type: "bd09ll",
      output: "html", src: "webapp.anime-roam.directions",
    });
  }

  // 仅接收公共场馆。服务超时、无路可走与取消都能退出，不会画出虚构的道路。
  function walk(map, from, to, signal) {
    return new Promise(resolve => {
      if (signal.aborted) { resolve(null); return; }
      let service, timer, done = false;
      const finish = result => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        service?.clearResults?.();
        resolve(result);
      };
      const cancel = () => finish(null);
      timer = setTimeout(cancel, 12500);
      signal.addEventListener("abort", cancel, {once:true});
      try {
        service = new BMap.WalkingRoute(map, {onSearchComplete(results) {
          try {
            const plan = service.getStatus() === 0 && results?.getNumPlans?.() ? results.getPlan(0) : null;
            const leg = plan && geometry(plan);
            finish(leg?.paths.length && Number.isFinite(leg.meters) && leg.meters > 0 ? leg : null);
          } catch { finish(null); }
        }});
        service.search(new BMap.Point(from.lng, from.lat), new BMap.Point(to.lng, to.lat));
      } catch { finish(null); }
    });
  }
  function create(onChange) {
    let controller, activeKey = null;
    const cache = new Map();
    const legId = (a,b) => [a.lng,a.lat,b.lng,b.lat].join("|");
    function cachedLeg(id) {
      const entry=cache.get(id);
      return entry && Date.now()-entry.at<180000 ? entry.leg : null;
    }
    const status = (legs,total) => legs.length===total ? "ready" : legs.length ? "partial" : "unavailable";
    function reset() { controller?.abort(); controller = null; activeKey = null; }
    async function update(view, map) {
      if (view?.mode !== "flow" || !view.segments?.length || (!view.private && !map)) { reset(); return; }
      const key = view.extentKey || JSON.stringify(view.ordered.map(p => p && [p.lng,p.lat]));
      const scope=(view.private?"on-device:":"public:")+key;
      if (scope === activeKey) return;
      reset(); activeKey = scope;
      const points = new Map(view.points.map(p => [p.name,p]));
      const legs = [];
      if (view.private) {
        // 未查到公交或驾车路线时不能用步行里程替代。
        for (const seg of view.segments) {
          const a=points.get(seg.from), b=points.get(seg.to);
          const hit=view.reviewedSegments?.[seg.order-1] ||
            ((!view.travelMode || view.travelMode === "walk") && a && b && cachedLeg(legId(a,b)));
          if(hit) legs.push({...hit,order:seg.order});
        }
        onChange({key,localOnly:true,status:status(legs,view.segments.length),legs});
        return;
      }
      const {signal} = controller = new AbortController();
      onChange({key,status:"loading",legs:[]});
      // 限制同时在途的请求，切换路线后取消余下路段。
      let index = 0;
      async function worker() {
        while (!signal.aborted && index < view.segments.length) {
          const seg = view.segments[index++], a = points.get(seg.from), b = points.get(seg.to);
          if (!a || !b) continue;
          const id = legId(a,b), hit=cachedLeg(id);
          const leg = hit || await walk(map,a,b,signal);
          if (signal.aborted || !leg) continue;
          if (!hit) {
            if (cache.size >= 80) cache.delete(cache.keys().next().value);
            cache.set(id, {leg,at:Date.now()});
          }
          legs.push({...leg,order:seg.order});
        }
      }
      await Promise.all([worker(),worker()]);
      if (!signal.aborted) onChange({key,legs,status:status(legs,view.segments.length)});
    }
    return {update,reset};
  }
  window.RoamMobilityRoads = {create, geometry, directionLink, routeAccess, accessNote, itineraryDay};
})();
