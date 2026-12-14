/* 次元漫游项目组，2026-12-02。将巡回档期汇成城市、月份与城际接续三类数据。 */
(() => {
  "use strict";
  const calendar = window.RoamCalendarModel;
  const cityNames = (a, b) => a.localeCompare(b, "zh-CN");
  const monthOf = stop => stop.date.slice(0, 7);
  const rank = (a, b) => b.value - a.value || cityNames(a.name, b.name);
  const count = (rows, key) => {
    const totals = new Map();
    for (const row of rows) {
      const id = key(row);
      totals.set(id, (totals.get(id) || 0) + 1);
    }
    return totals;
  };

  // 国内城市中心先近似转 GCJ-02，再沿用活动地图的 BD-09 转换。境外保留全球地图坐标。
  function mapPoint(lng, lat, mainland) {
    if (!mainland) return { lng, lat };
    const pi = Math.PI, x = lng - 105, y = lat - 35;
    const wave = (a, b, c, d) => (a * Math.sin(b * pi) + c * Math.sin(d * pi)) * 2 / 3;
    const shared = wave(20, 6 * x, 20, 2 * x);
    const dy = -100 + 2 * x + 3 * y + .2 * y * y + .1 * x * y + .2 * Math.sqrt(Math.abs(x)) + shared +
      wave(20, y, 40, y / 3) + wave(160, y / 12, 320, y / 30);
    const dx = 300 + x + 2 * y + .1 * x * x + .1 * x * y + .1 * Math.sqrt(Math.abs(x)) + shared +
      wave(20, x, 40, x / 3) + wave(150, x / 12, 300, x / 30);
    const a = 6378245, e = .006693421622965943;
    const rad = lat * pi / 180, m = 1 - e * Math.sin(rad) ** 2;
    return window.RoamMobilityData.point(
      lng + dx * 180 * Math.sqrt(m) / (a * Math.cos(rad) * pi),
      lat + dy * 180 * m * Math.sqrt(m) / (a * (1 - e) * pi),
      "GCJ02",
    );
  }

  function link(source) {
    return source?.name && typeof source.url === "string" && new URL(source.url).protocol === "https:";
  }

  // 一次开幕计一站。先得到整条项目档期，再按后站月份筛选城际接续。
  function prepare(raw) {
    if (raw.coordinateSystem !== "WGS84" || !calendar.validDate(raw.verifiedThrough))
      throw Error("巡展档期的时间或坐标口径缺失");
    const cities = new Map(), projects = new Map(), stops = [], connections = [];
    for (const [id, city] of Object.entries(raw.cities)) {
      const [lng, lat] = city.coordinates;
      const source = city.source || "natural-earth";
      if (!city.name || ![lng, lat].every(Number.isFinite) || Math.abs(lng) > 180 || Math.abs(lat) >= 85 ||
          (!lng && !lat) || !link(raw.coordinateSources[source])) throw Error("巡展城市定位资料不完整");
      const coordinateSystem = city.coordinateSystem || raw.coordinateSystem;
      const point = coordinateSystem === "WGS84" ? mapPoint(lng, lat, city.mainland) : window.RoamMobilityData.point(lng, lat, coordinateSystem);
      if (!point) throw Error("无法转换巡展城市定位");
      cities.set(id, { id, name: city.name, coordinates: [lng, lat], coordinateSystem, source, ...point });
    }
    if (new Set([...cities.values()].map(city => city.name)).size !== cities.size)
      throw Error("巡展城市名称重复");

    for (const project of raw.projects) {
      if (!project.id || !project.name || projects.has(project.id)) throw Error("巡展项目资料不完整");
      projects.set(project.id, { name: project.name, label: project.label || project.name });
      const dates = new Map(), unique = new Set();
      for (const entry of project.stops) {
        const { city, date, end, title, source, venue } = entry;
        const key = city + "/" + date;
        if (!cities.has(city) || !calendar.validDate(date) || end && (!calendar.validDate(end) || end < date) ||
            !link(raw.sources[source]) || unique.has(key))
          throw Error("巡展站点缺少可信档期、来源或城市");
        unique.add(key);
        const stop = { city, date, end: end || "", title: title || project.name, source, venue: venue || "", project: project.id,
          eventId: typeof entry.eventId === "string" ? entry.eventId : "",
          online: entry.online === true, query: entry.query === true };
        stops.push(stop);
        if (!dates.has(date)) dates.set(date, []);
        dates.get(date).push(stop);
      }
      let previous = [];
      for (const date of [...dates.keys()].sort()) {
        const current = dates.get(date);
        // 同日站点并列。相邻开幕日若一侧只有一站，可连出分支或汇入。
        if (previous.length === 1 || current.length === 1) {
          for (const from of previous) for (const to of current) {
            if (from.city !== to.city) connections.push({ from, to, month: monthOf(to) });
          }
        }
        previous = current;
      }
    }
    stops.sort((a, b) => a.date.localeCompare(b.date));
    connections.sort((a, b) => a.to.date.localeCompare(b.to.date));
    if (!stops.length) throw Error("巡展档期为空");
    const years = [...new Set(stops.map(stop => stop.date.slice(0, 4)))].reverse();
    return { cities, projects, stops, connections, years, sources: raw.sources,
      coordinateSources: raw.coordinateSources, verifiedThrough: raw.verifiedThrough };
  }

  function monthsFor(stops, year) {
    if (!stops.length) return [];
    const start = year ? year + "-01" : monthOf(stops[0]);
    const end = year ? year + "-12" : monthOf(stops.at(-1));
    const labels = [];
    let month = Number(start.slice(5)), currentYear = Number(start.slice(0, 4));
    while (true) {
      const key = String(currentYear).padStart(4, "0") + "-" + String(month).padStart(2, "0");
      labels.push(key);
      if (key === end) return labels;
      if (++month === 13) { currentYear++; month = 1; }
    }
  }

  function aggregateRoutes(data, connections) {
    const routes = new Map();
    for (const item of connections) {
      const from = data.cities.get(item.from.city).name, to = data.cities.get(item.to.city).name;
      const name = from + " → " + to;
      if (!routes.has(name)) routes.set(name, { name, from, to, value: 0 });
      routes.get(name).value++;
    }
    return [...routes.values()].sort(rank);
  }

  function view(data, state, today) {
    const mode = state.mode, flow = mode === "flow", dynamic = mode === "dynamic";
    const project = data.projects.has(state.project) ? state.project : "";
    const year = data.years.includes(state.year) ? state.year : "";
    const coverage = ["online", "query"].includes(state.coverage) ? state.coverage : "";
    const lookup = state.lookup || null;
    const nameFor = id => data.cities.get(id).name;
    const matchesMonth = stop => !lookup?.month || monthOf(stop) === lookup.month;
    const matchesCity = stop => !lookup?.area || nameFor(stop.city) === lookup.area;
    const inScope = stop => (!project || stop.project === project) && (!coverage || stop[coverage]);
    const applies = stop => inScope(stop) && (!year || stop.date.startsWith(year)) && matchesMonth(stop);
    const stops = data.stops.filter(stop => applies(stop) && matchesCity(stop));
    const matches = lookup ? data.stops.filter(stop => stop.query && matchesMonth(stop) && matchesCity(stop)) : [];
    const connections = flow ? data.connections.filter(row => applies(row.to) && inScope(row.from) &&
      (matchesCity(row.from) || matchesCity(row.to))) : [];
    const ids = new Set(stops.map(stop => stop.city));
    for (const row of connections) { ids.add(row.from.city); ids.add(row.to.city); }
    const cities = [...ids].map(id => data.cities.get(id)).sort((a, b) => cityNames(a.name, b.name));
    const selected = [...data.cities.values()].some(city => city.name === state.selected) ? state.selected : "";
    const selectedStop = stop => !selected || nameFor(stop.city) === selected;
    const timeLabels = dynamic ? lookup?.month && stops.length ? [lookup.month] : monthsFor(stops, year) : [];
    const periods = flow ? lookup?.month ? [lookup.month] : ["", ...new Set(connections.map(row => row.month))] : timeLabels;
    const actual = stops.find(stop => monthOf(stop) === today.slice(0, 7)) || stops.findLast(stop => stop.date <= today) || stops[0];
    const month = periods.includes(state.month) ? state.month : lookup?.month && (flow || dynamic) ? lookup.month
      : dynamic && actual ? monthOf(actual) : "";
    const inFrame = stop => !dynamic || monthOf(stop) === month;
    const scopeStops = stops.filter(selectedStop);
    const records = scopeStops.filter(inFrame);
    const scopedConnections = connections.filter(row => (!month || row.month === month) &&
      (selectedStop(row.from) || selectedStop(row.to)));
    const availableRoutes = aggregateRoutes(data, scopedConnections);
    const selectedRoute = availableRoutes.find(item => item.name === state.route);
    const activeConnections = selectedRoute ? scopedConnections.filter(row =>
      nameFor(row.from.city) === selectedRoute.from && nameFor(row.to.city) === selectedRoute.to) : scopedConnections;
    const routes = selectedRoute ? [selectedRoute] : availableRoutes;
    const departures = count(activeConnections, row => row.from.city);
    const arrivals = count(activeConnections, row => row.to.city);
    const totals = count(records, stop => stop.city);
    const trendTotals = count(scopeStops, monthOf);
    const monthCity = count(scopeStops, stop => monthOf(stop) + "/" + stop.city);
    const maximum = flow ? 0 : Math.max(0, ...(dynamic ? monthCity.values() : totals.values()));
    const points = cities.map(city => ({ ...city, value: flow ? (departures.get(city.id) || 0) + (arrivals.get(city.id) || 0)
      : totals.get(city.id) || 0 }));
    return {
      dataset: "tours", mode, month, project, year, selected, coverage, lookup, matches, points, routes, periods, timeLabels,
      availableRoutes, route: selectedRoute?.name || "",
      maxValue: maximum, rank: points.filter(point => point.value > 0).sort(rank),
      extentKey: ["tours", project, year, lookup?.area || "", lookup?.month || "", [...ids].sort().join(",")].join("/"),
      playing: Boolean(state.playing),
      trend: timeLabels.map(period => trendTotals.get(period) || 0),
      headline: flow ? activeConnections.length : records.length,
      metricLabel: flow ? "接续次数" : "开幕站次", unit: flow ? "次" : "站次",
      records: flow ? activeConnections : records,
      scopeStops, monthCity,
    };
  }

  // 导出与地图使用同一批档期，保留原始地理坐标及逐条出处。
  function exportView(data, view) {
    const { mode, project, year, selected, month, coverage } = view;
    const points = view.points.filter(city => mode === "flow" ? city.value > 0 : !selected || selected === city.name);
    const result = {
      mode, verifiedThrough: data.verifiedThrough,
      coordinateSystem: new Set(points.map(city => city.coordinateSystem)).size > 1 ? "mixed" : points[0]?.coordinateSystem || "WGS84",
      scope: { project: data.projects.get(project)?.name || "全部项目", year, city: selected, month, coverage,
        ...(mode === "flow" ? { route: view.route } : {}),
        ...(view.lookup ? { searchCity: view.lookup.area, openingMonth: view.lookup.month } : {}) },
      unit: view.unit, coordinateSources: data.coordinateSources,
      cities: points.map(({ id, name, coordinates, coordinateSystem, source, value }) => ({
        id, name, coordinates, coordinateSystem, source, ...(mode === "static" ? { value } : {}),
      })),
    };
    const record = row => ({ city: row.city, opened: row.date, ...(row.end ? { ended: row.end } : {}),
      title: row.title, venue: row.venue,
      project: data.projects.get(row.project).name, source: data.sources[row.source], online: row.online });
    if (mode === "flow") {
      result.periods = [...new Set(view.records.map(row => row.month))];
      result.routes = view.routes;
      result.connections = view.records.map(row => ({ month: row.month, from: record(row.from), to: record(row.to) }));
      result.measure = "按同一项目相邻开幕日连线，后站开幕月计入接续；同日站点并列";
    } else {
      result.records = (mode === "dynamic" ? view.scopeStops : view.records).map(record);
      if (mode === "dynamic") {
        result.timeLabels = view.timeLabels;
        result.values = view.timeLabels.map(period => points.map(city => view.monthCity.get(period + "/" + city.id) || 0));
        result.totals = view.trend;
      }
    }
    return result;
  }

  window.RoamMobilityTours = { prepare, view, exportView };
})();
