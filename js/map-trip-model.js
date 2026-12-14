/* Travel times come from the route provider. Visit lengths and breaks are editable estimates. */
(() => {
  "use strict";
  const modes = { walk: "步行", transit: "公交地铁", drive: "驾车" };
  const dayDefaults = Object.freeze({ departure: "09:00", targetEnd: "19:00" });
  const lengths = [15, 20, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600];
  const performance = /放映|展映|音乐会|演唱会|演奏会|见面会|舞台剧|音乐剧/;
  const isPerformance = (record) => !record.place && (performance.test([record.category, record.type, record.title].join(" ")) ||
    window.RoamCalendarModel.sessionTimes(record).length > 0);
  const mode = (value) => Object.hasOwn(modes, value) ? value : "walk";
  const time = (value) => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const validHours = (start, end, overnight = false) => time(start) && time(end) && (overnight || start < end);
  const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const dateAfter = (date, offset) => new Date(Date.parse(date + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
  function clock(value) {
    if (value === null) return "待确认";
    const day = Math.floor(value / 1440), rest = value % 1440;
    const hh = String(Math.floor(rest / 60)).padStart(2, "0");
    const mm = String(rest % 60).padStart(2, "0");
    return (day ? (day === 1 ? "次日 " : `+${day} 天 `) : "") + hh + ":" + mm;
  }

  function requestHours(request, saved) {
    const departure = request.departure || saved?.departure || dayDefaults.departure;
    const targetEnd = request.targetEnd || saved?.targetEnd || dayDefaults.targetEnd;
    const overnight = request.overnight ?? (!request.targetEnd && saved?.overnight === true);
    if (time(request.departure) && !request.targetEnd && !validHours(departure, targetEnd, overnight)) {
      const end = minutes(departure) + 180;
      return { departure, targetEnd: clock(end % 1440), overnight: end >= 1440 };
    }
    return { departure, targetEnd, overnight };
  }

  function visitLength(record) {
    const labels = [record.category, record.type, record.title, record.venue].filter(Boolean).join(" ");
    if (/主题乐园|主题公园|度假区/.test(labels)) return 480;
    if (/长城|宫博物院|国家博物馆|皇家园林|郊野公园|野生动物园|大熊猫基地/.test(labels)) return 180;
    if (/博物馆|景区|古城|寺庙|植物园|动物园|艺术馆|展览|漫展|博览|同人展/.test(labels)) return 120;
    if (/观影|影院|电影/.test(labels) || performance.test(labels)) return 120;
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
    const targetEnd = time(day.targetEnd) ? day.targetEnd : dayDefaults.targetEnd;
    const target = minutes(targetEnd) + (day.overnight ? 1440 : 0);
    let cursor = minutes(departure), hadBreak = false;
    const rows = [];
    if (day.startId && stops[0]?.id !== day.startId) {
      rows.push({ time: cursor, end: cursor, role: "出发地点待核对" });
      cursor = null;
    }
    for (const [index, record] of stops.entries()) {
      let travel = index ? legs[index - 1] : { minutes: 0 };
      if (index && cursor !== null)
        cursor = Number.isFinite(travel?.minutes) ? cursor + travel.minutes : null;
      const role = routeRole(day, stops, index);
      if (role) {
        rows.push({ record, time: cursor, end: cursor, role, travel });
        continue;
      }
      const show = isPerformance(record);
      const sessions = window.RoamCalendarModel.sessionTimes(record, day.date).map((stamp) => minutes(stamp.slice(11)));
      const flexible = !show || !record.end || record.end === day.date && record.start === record.end;
      const published = sessions.find((opening) => opening >= (cursor ?? 0)) ?? sessions.at(-1);
      const start = published ?? (flexible ? eventTime(record, "startTime", day.date) : null);
      const limit = eventTime(record, "endTime", day.date);
      const timedSession = start !== null && (published !== undefined || show);
      const lunchStart = cursor === null ? null : Math.max(cursor, 12 * 60);
      const lunchBeforeOpening = lunchStart !== null && lunchStart < 15 * 60 &&
        start !== null && lunchStart + 45 <= start;
      if (cursor !== null && start !== null) cursor = Math.max(cursor, start);
      const stay = lengths.includes(day.stays?.[record.id]) ? day.stays[record.id] : visitLength(record);
      const lunchOnArrival = !timedSession && cursor !== null && cursor >= 12 * 60 && cursor < 15 * 60 &&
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
      let warning = "";
      if (arrival !== null && limit !== null && arrival >= limit) warning = "预计到达时活动已结束";
      else if (arrival !== null && timedSession && arrival > start)
        warning = "预计晚于开场 " + (arrival - start) + " 分钟";
      else if (end !== null && limit !== null && end > limit) warning = "可停留时间少于计划时长";
      else if (show && start === null) warning = "开场时间待核对";
      const appointment = timedSession ? "开场 " + clock(start) : "";
      const visitNote = !record.place && !show && start === null ? "预计到访，开放时间待核对" : "";
      rows.push({ record, time: arrival, end, stay, warning, travel, appointment, visitNote,
        unconfirmedOpening: show && start === null });
      cursor = end;
    }
    if (day.returnId && stops.at(-1)?.id !== day.returnId) {
      rows.push({ time: null, end: null, role: "返程地点待核对" });
      cursor = null;
    }
    return { rows, end: cursor, over: cursor === null ? null : Math.max(0, cursor - target), target };
  }

  function routeRole(day, stops, index) {
    const { id } = stops[index];
    if (index === 0 && id === day.startId) return "出发";
    if (index === stops.length - 1 && id === day.returnId) return "返回起点";
    return id === day.lodging ? (index ? "返回住宿" : "出发") : "";
  }

  function routeAnchors(plan, first = true, last = true) {
    if (!plan.origin) return { start: plan.routeStart, end: plan.routeEnd };
    const daily = plan.returnToStart === "daily";
    const final = plan.returnToStart === "final";
    return {
      start: daily || final && first ? plan.origin : undefined,
      end: daily || final && last ? plan.origin : undefined,
    };
  }

  function routeRecords(stops, plan) {
    const { start, end } = routeAnchors(plan);
    return [...new Map([...stops, plan.lodging, start, end].filter(Boolean).map((stop) => [stop.id, stop])).values()];
  }

  function dayRouteStops(stops, lodging, roundTrip = true, anchors = {}) {
    const { start = lodging, end = roundTrip ? lodging : null } = anchors;
    const route = start ? [start, ...stops.filter(({ id }) => id !== start.id)] : stops;
    return end && route.length && route.at(-1).id !== end.id ? [...route, end] : route;
  }
  const emptyDayCost = 120;
  const estimatedMinutes = (distance, travelMode) => {
    if (!Number.isFinite(distance)) return 30;
    const metersPerMinute = { walk: 70, transit: 330, drive: 550 }[mode(travelMode)];
    return distance < 20 ? 0 : Math.ceil(distance / metersPerMinute * 1.3);
  };
  const fitsDay = (stop, date) => stop.place || (!window.RoamCalendarModel.eventChange(stop) &&
    window.RoamCalendarModel.overlapsDates(stop, date));

  function reviewVisit(previous, current, date) {
    if (previous.place) return previous;
    if (!current || !fitsDay(current, date)) return null;
    const fields = ["city", "venue", "address", "startTime", "endTime"];
    if (fields.some(key => previous[key] !== current[key])) return null;
    const signature = item => JSON.stringify([item.sourceLocation?.system, item.sourceLocation?.lng,
      item.sourceLocation?.lat, window.RoamCalendarModel.sessionTimes(item, date)]);
    return signature(current) === signature(previous) ? current : null;
  }

  function dayCost(day, options, travelMinutes, first = true, last = true) {
    const anchors = routeAnchors(options, first, last);
    const route = dayRouteStops(day.stops, options.lodging, options.roundTrip, anchors);
    const legs = route.slice(1).map((stop, index) => ({ minutes: travelMinutes(route[index], stop) }));
    if (legs.some((leg) => !Number.isFinite(leg.minutes))) return Infinity;
    const schedule = timeline({
      ...options, date: day.date, lodging: options.lodging?.id, startId: anchors.start?.id, returnId: anchors.end?.id,
    }, route, legs);
    const travel = legs.reduce((sum, leg) => sum + leg.minutes, 0);
    const start = time(options.departure) ? minutes(options.departure) : 9 * 60;
    const travelAllowance = Math.min(180, Math.max(0, schedule.target - start) / 3);
    const extraTravel = Math.max(0, travel - travelAllowance);
    const conflicts = schedule.rows.reduce((total, row) => {
      if (!row.warning) return total;
      return total + (row.unconfirmedOpening ? 90 : 720);
    }, 0);
    // When similar routes fit, spread visits across the available days.
    const visit = schedule.rows.reduce((total, row) => total + (row.stay || 0), 0);
    const workload = options.days > 1 ? visit ** 2 / 1440 : 0;
    return travel + extraTravel ** 2 / 90 + schedule.over * 6 + conflicts + workload;
  }

  function balanceOptions(groups, options, checkedMinutes, estimate) {
    if (options.keepOrder || groups.length < 2) return [];
    const traffic = options.mode === "walk" ? 105 : 180;
    const burdens = groups.map((day, index) => {
      const route = dayRouteStops(day.stops, options.lodging, options.roundTrip, routeAnchors(options, index === 0, index === groups.length - 1));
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
      const shortenedCost = dayCost(remaining, options, minutesBetween, source === 0, source === groups.length - 1);
      for (const [index, other] of groups.entries()) {
        if (index === source || !fitsDay(stop, other.date)) continue;
        const originalCost = dayCost(other, options, checkedMinutes, index === 0, index === groups.length - 1);
        let best = null;
        for (let at = 0; at <= other.stops.length; at++) {
          const reordered = { ...other, stops: [...other.stops.slice(0, at), stop, ...other.stops.slice(at)] };
          const score = shortenedCost + dayCost(reordered, options, minutesBetween, index === 0, index === groups.length - 1) - originalCost;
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
    const { date } = options;
    const count = options.days;
    if (!stops.length || !Number.isInteger(count) || count < 1 || count > 7) return [];
    const dates = Array.from({ length: count }, (_, day) => dateAfter(date, day));
    const eligible = stops.map((stop) => dates.flatMap((day, index) => fitsDay(stop, day) ? [index] : []));
    if (eligible.some((days) => !days.length)) return [];
    const indexes = new Map(routeRecords(stops, options).map((stop, index) => [stop.id, index]));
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
      // A nearby venue can have a much later show. Include date and session
      // orders even if none of the nearest-neighbour routes is feasible.
      for (const edge of [0, -1]) {
        const preferredDays = stops.map((stop, index) => stop.place
          ? Math.floor(index * count / stops.length) : eligible[index].at(edge));
        const slots = stops.map((stop, index) => {
          const day = preferredDays[index];
          const sessions = window.RoamCalendarModel.sessionTimes(stop)
            .filter(stamp => eligible[index].includes(dates.indexOf(stamp.slice(0, 10))));
          const session = sessions.at(edge);
          if (session) return dates.indexOf(session.slice(0, 10)) * 1440 + minutes(session.slice(11));
          return day * 1440 + (eventTime(stop, "startTime", dates[day]) ?? 1439);
        });
        orders.push(input.slice().sort((a, b) => slots[a] - slots[b]));
        orders.push(input.slice().sort((a, b) => preferredDays[a] - preferredDays[b]));
      }
    }
    const scores = new Map();
    function estimateGroup(group, indexes, first, last) {
      // A day made up entirely of places has the same cost on every date.
      const date = group.stops.every(stop => stop.place) ? "" : group.date;
      const key = [date, first, last, ...indexes].join("/");
      if (!scores.has(key)) scores.set(key, dayCost(group, options, estimate, first, last));
      return scores.get(key);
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
          const indexes = order.slice(offset, last + 1);
          const group = { date: dayDate, stops: indexes.map((index) => stops[index]) };
          const score = next.score + estimateGroup(group, indexes, offset === 0, last === order.length - 1);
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
    let best = proposals[0], bestCost = Infinity, fewestMissing = Infinity;
    for (const groups of proposals) {
      const freeDays = Math.max(0, (options.days ?? groups.length) - groups.length);
      let missing = 0;
      function measured(from, to) {
        const minutes = travelMinutes(from, to);
        if (!Number.isFinite(minutes)) missing++;
        return minutes;
      }
      const cost = groups.reduce((sum, day, index) =>
        sum + dayCost(day, options, measured, index === 0, index === groups.length - 1), freeDays * emptyDayCost);
      // Keep the initial ranking for ties when no proposal has complete travel times.
      if (missing < fewestMissing || cost < bestCost) {
        best = groups;
        bestCost = cost;
        fewestMissing = missing;
      }
    }
    return { groups: best, checked: Number.isFinite(bestCost) };
  }

  function candidates(distances, stops, options) {
    const input = (stops || distances).map((_, index) => index);
    if (input.length > 6) return [input];
    const all = [];
    const index = new Map(stops && options ? routeRecords(stops, options).map((stop, index) => [stop.id, index]) : []);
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
    modes, mode, dayDefaults, lengths, time, validHours, requestHours, clock, visitLength, isPerformance, timeline, dateAfter,
    dayRouteStops, routeRole, routeAnchors, routeRecords, reviewVisit, estimatedMinutes, proposeDays, confirmDays, balanceOptions, candidates,
  };
})();
