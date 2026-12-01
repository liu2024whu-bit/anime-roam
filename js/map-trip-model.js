/* Travel times come from the route provider. Visit lengths and breaks are editable estimates. */
(() => {
  "use strict";
  const modes = { walk: "步行", transit: "公交地铁", drive: "驾车" };
  const dayDefaults = Object.freeze({ departure: "09:00", targetEnd: "19:00" });
  const lengths = [15, 20, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600];
  const mode = (value) => Object.hasOwn(modes, value) ? value : "walk";
  const time = (value) => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const dateAfter = (date, offset) => new Date(Date.parse(date + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
  function clock(value) {
    if (value === null) return "待确认";
    const day = Math.floor(value / 1440), rest = value % 1440;
    const hh = String(Math.floor(rest / 60)).padStart(2, "0");
    const mm = String(rest % 60).padStart(2, "0");
    return (day ? (day === 1 ? "次日 " : `+${day} 天 `) : "") + hh + ":" + mm;
  }

  function visitLength(record) {
    const labels = [record.category, record.type, record.title, record.venue].filter(Boolean).join(" ");
    if (/主题乐园|主题公园|度假区/.test(labels)) return 480;
    if (/长城|宫博物院|国家博物馆|皇家园林|郊野公园|野生动物园|大熊猫基地/.test(labels)) return 180;
    if (/博物馆|景区|古城|寺庙|植物园|动物园|艺术馆|展览|漫展|博览|同人展/.test(labels)) return 120;
    if (/观影|放映|影院|电影|音乐剧/.test(labels)) return 120;
    if (/公园|步行街|大学|校区|美术馆|古镇|湿地/.test(labels)) return 90;
    if (/谷子|快闪|联名|书店|咖啡|周边/.test(labels)) return 45;
    return 60;
  }

  function eventTime(record, key, date) {
    const value = record.place ? "" : record[key];
    if (typeof value !== "string" || value.slice(0, 11) !== date + " ") return null;
    const hour = value.slice(11, 16);
    return hour !== "00:00" && time(hour) ? minutes(hour) : null;
  }

  function timeline(day, stops, legs) {
    const departure = time(day.departure) ? day.departure : dayDefaults.departure;
    const target = time(day.targetEnd) ? day.targetEnd : dayDefaults.targetEnd;
    let cursor = minutes(departure), hadBreak = false;
    const rows = [];
    for (const [index, record] of stops.entries()) {
      let travel = index ? legs[index - 1] : { minutes: 0 };
      if (index && cursor !== null)
        cursor = Number.isFinite(travel?.minutes) ? cursor + travel.minutes : null;
      if (record.id === day.lodging) {
        rows.push({ record, time: cursor, end: cursor, role: index ? "返回住宿" : "出发", travel });
        continue;
      }
      const start = eventTime(record, "startTime", day.date), limit = eventTime(record, "endTime", day.date);
      const lunchStart = cursor === null ? null : Math.max(cursor, 12 * 60);
      const lunchBeforeOpening = lunchStart !== null && lunchStart < 15 * 60 &&
        start !== null && lunchStart + 45 <= start;
      if (cursor !== null && start !== null) cursor = Math.max(cursor, start);
      const stay = lengths.includes(day.stays?.[record.id]) ? day.stays[record.id] : visitLength(record);
      const lunchOnArrival = cursor !== null && cursor >= 12 * 60 && cursor < 15 * 60 &&
        cursor !== start && (limit === null || cursor + 45 + stay <= limit);
      if (!hadBreak && (lunchBeforeOpening || lunchOnArrival)) {
        const lunch = lunchBeforeOpening ? lunchStart : cursor;
        rows.push({ time: lunch, end: lunch + 45, role: "午餐和休息", travel });
        cursor = Math.max(cursor, lunch + 45);
        travel = null;
        hadBreak = true;
      }
      const arrival = cursor;
      const end = arrival === null ? null : arrival + stay;
      const warning = limit !== null && arrival !== null && end > limit
        ? arrival >= limit ? "预计到达时活动已结束" : "可停留时间少于计划时长" : "";
      rows.push({ record, time: arrival, end, stay, warning, travel });
      cursor = end;
    }
    return { rows, end: cursor, over: cursor === null ? null : Math.max(0, cursor - minutes(target)), target };
  }

  const dayRouteStops = (stops, lodging) => lodging ? [lodging, ...stops, lodging] : stops;
  const emptyDayCost = 120;
  const estimatedMinutes = (distance, travelMode) => {
    if (!Number.isFinite(distance)) return 30;
    const metersPerMinute = { walk: 70, transit: 330, drive: 550 }[mode(travelMode)];
    return distance < 20 ? 0 : Math.ceil(distance / metersPerMinute * 1.3);
  };
  const fitsDay = (stop, date) => stop.place || stop.start <= date && date <= stop.end;

  function dayCost(day, options, travelMinutes) {
    const route = dayRouteStops(day.stops, options.lodging);
    const legs = route.slice(1).map((stop, index) => ({ minutes: travelMinutes(route[index], stop) }));
    if (legs.some((leg) => !Number.isFinite(leg.minutes))) return Infinity;
    const schedule = timeline({ ...options, date: day.date, lodging: options.lodging?.id }, route, legs);
    const travel = legs.reduce((sum, leg) => sum + leg.minutes, 0);
    const start = time(options.departure) ? minutes(options.departure) : 9 * 60;
    const travelAllowance = Math.min(180, Math.max(0, minutes(schedule.target) - start) / 3);
    const extraTravel = Math.max(0, travel - travelAllowance);
    const conflicts = schedule.rows.filter((row) => row.warning).length;
    return travel + extraTravel ** 2 / 90 + schedule.over * 6 + conflicts * 720;
  }

  function balanceOptions(groups, options, checkedMinutes, estimate) {
    if (options.keepOrder || groups.length < 2) return [];
    const traffic = options.mode === "walk" ? 105 : 180;
    const burdens = groups.map((day, index) => {
      const route = dayRouteStops(day.stops, options.lodging);
      const travel = route.slice(1).reduce((sum, stop, i) => sum + checkedMinutes(route[i], stop), 0);
      return { index, travel };
    });
    const busiest = burdens.filter(({ index, travel }) => groups[index].stops.length > 1 && travel > traffic)
      .sort((a, b) => b.travel - a.travel)[0];
    if (!busiest) return [];
    const { index: source } = busiest;
    const day = groups[source], choices = [];
    const minutesBetween = (from, to) => checkedMinutes(from, to) ?? estimate(from, to);
    for (const stop of day.stops) {
      const remaining = { ...day, stops: day.stops.filter(({ id }) => id !== stop.id) };
      const shortenedCost = dayCost(remaining, options, minutesBetween);
      for (const [index, other] of groups.entries()) {
        if (index === source || !fitsDay(stop, other.date)) continue;
        const originalCost = dayCost(other, options, checkedMinutes);
        let best = null;
        for (let at = 0; at <= other.stops.length; at++) {
          const reordered = { ...other, stops: [...other.stops.slice(0, at), stop, ...other.stops.slice(at)] };
          const score = shortenedCost + dayCost(reordered, options, minutesBetween) - originalCost;
          if (!best || score < best.score) best = { score, reordered };
        }
        const changed = groups.slice();
        changed[source] = remaining;
        changed[index] = best.reordered;
        choices.push({ score: best.score, groups: changed });
      }
    }
    return choices.sort((a, b) => a.score - b.score).slice(0, 3).map(({ groups }) => groups);
  }

  function proposeDays(stops, distances, options) {
    const { date, lodging } = options;
    const count = options.days;
    if (!stops.length || !Number.isInteger(count) || count < 1 || count > 7) return [];
    const dates = Array.from({ length: count }, (_, day) => dateAfter(date, day));
    const eligible = stops.map((stop) => dates.flatMap((day, index) => fitsDay(stop, day) ? [index] : []));
    if (eligible.some((days) => !days.length)) return [];
    const indexes = new Map(stops.map((stop, index) => [stop.id, index]));
    if (lodging) indexes.set(lodging.id, stops.length);
    const estimate = (from, to) => estimatedMinutes(distances[indexes.get(from.id)][indexes.get(to.id)], options.mode);
    const input = stops.map((_, index) => index);
    const orders = [input];
    if (!options.keepOrder) {
      for (const first of input) {
        const route = [first], remaining = input.filter((index) => index !== first);
        while (remaining.length) {
          const previous = route.at(-1);
          remaining.sort((a, b) => (distances[previous][a] ?? Infinity) - (distances[previous][b] ?? Infinity));
          route.push(remaining.shift());
        }
        orders.push(route);
      }
      // Anchor a candidate to actual available dates even when nearby-first
      // grouping would place a late exhibit before an early screening.
      for (const edge of [0, -1]) {
        const preference = (index) => stops[index].place
          ? Math.floor(index * count / stops.length) : eligible[index].at(edge);
        orders.push(input.slice().sort((a, b) => preference(a) - preference(b)));
      }
    }
    function partition(order) {
      const memo = new Map();
      function pick(day, offset) {
        if (offset === order.length) return { score: (count - day) * emptyDayCost, groups: [] };
        if (day === count) return null;
        const key = day + ":" + offset;
        if (memo.has(key)) return memo.get(key);
        const dayDate = dates[day];
        let best = null;
        for (let last = offset; last < order.length; last++) {
          if (!eligible[order[last]].includes(day)) break;
          const next = pick(day + 1, last + 1);
          if (!next) continue;
          const group = { date: dayDate, stops: order.slice(offset, last + 1).map((index) => stops[index]) };
          const score = next.score + dayCost(group, options, estimate);
          if (!best || score < best.score) best = { score, groups: [group, ...next.groups] };
        }
        const later = pick(day + 1, offset);
        if (later && (!best || later.score + emptyDayCost < best.score)) {
          best = { score: later.score + emptyDayCost, groups: later.groups };
        }
        memo.set(key, best);
        return best;
      }
      return pick(0, 0);
    }
    const distinctOrders = new Map(orders.map((order) => [order.join(","), order]));
    const ranked = [...distinctOrders.values()].map(partition).filter(Boolean).sort((a, b) => a.score - b.score);
    const signatures = new Set(), unique = [], variations = [];
    for (const { groups } of ranked) {
      // Give different day assignments priority over a reverse visit order.
      const routes = groups.map(({ date, stops }) => JSON.stringify([
        stops.some((stop) => !stop.place) ? date : "", ...stops.map(({ id }) => id).sort(),
      ])).sort();
      const key = JSON.stringify(routes);
      if (signatures.has(key)) variations.push(groups);
      else {
        signatures.add(key);
        unique.push(groups);
      }
    }
    return [...unique, ...variations];
  }

  function confirmDays(proposals, options, travelMinutes) {
    let best = proposals[0], bestCost = Infinity;
    for (const groups of proposals) {
      const freeDays = Math.max(0, (options.days ?? groups.length) - groups.length);
      const cost = groups.reduce((sum, day) => sum + dayCost(day, options, travelMinutes), freeDays * emptyDayCost);
      if (cost < bestCost) {
        best = groups;
        bestCost = cost;
      }
    }
    return { groups: best, checked: Number.isFinite(bestCost) };
  }

  function candidates(distances, stops, options) {
    const input = distances.map((_, index) => index);
    if (input.length > 6) return [input];
    const all = [];
    const index = new Map(stops?.map((stop, index) => [stop.id, index]));
    const estimate = (from, to) => estimatedMinutes(distances[index.get(from.id)][index.get(to.id)], options.mode);
    const visit = (order, left, length) => {
      if (!left.length) {
        const cost = options && stops
          ? dayCost({ date: options.date, stops: order.map((index) => stops[index]) }, options, estimate)
          : length;
        all.push({ order, cost });
        return;
      }
      for (const next of left) visit([...order, next], left.filter((index) => index !== next),
        length + (distances[order.at(-1)]?.[next] || 0));
    };
    visit([], input, 0);
    all.sort((a, b) => a.cost - b.cost);
    return [input, ...all.filter(({ order }) => order.some((value, index) => value !== input[index]))
      .slice(0, 2).map(({ order }) => order)];
  }
  window.RoamMapTripModel = {
    modes, mode, dayDefaults, lengths, time, clock, visitLength, timeline, dateAfter,
    dayRouteStops, estimatedMinutes, proposeDays, confirmDays, balanceOptions, candidates,
  };
})();
