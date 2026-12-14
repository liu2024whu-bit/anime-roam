/* Compare day assignments against directed road legs. Only measured times reach the itinerary. */
(() => {
  "use strict";
  const Trip = window.RoamMapTripModel;
  const edge = (from, to) => JSON.stringify([from.id, to.id]);
  const anchorsFor = (plan, groups, index) => Trip.routeAnchors(plan, index === 0, index === groups.length - 1);

  async function schedule(stops, plan, { positions, distances, measure, summarize, progress, signal }) {
    signal.throwIfAborted();
    const proposals = Trip.proposeDays(stops, distances, plan).slice(0, 3);
    if (!proposals.length) return null;
    const pointById = new Map(positions.map(stop => [stop.record.id, stop]));
    const roads = new Map();
    const minutes = (from, to) => roads.get(edge(from, to))?.minutes;
    const roadSignal = AbortSignal.any([signal, AbortSignal.timeout(18000)]);

    async function check(plans, low, high, label) {
      const edges = new Map();
      for (const groups of plans) for (const [index, day] of groups.entries()) {
        const route = Trip.dayRouteStops(day.stops, plan.lodging, plan.roundTrip, anchorsFor(plan, groups, index));
        for (let i = 1; i < route.length; i++) {
          const from = route[i - 1], to = route[i], key = edge(from, to);
          const start = pointById.get(from.id), end = pointById.get(to.id);
          if (start?.point && end?.point && !roads.has(key)) edges.set(key, [start, end]);
        }
      }
      if (!edges.size) return;
      progress(low, label);
      const checked = await measure(edges, plan, roadSignal, (done, total) =>
        progress(low + done / total * (high - low), label));
      signal.throwIfAborted();
      for (const [key, leg] of checked) roads.set(key, leg);
    }

    if (measure) await check(proposals, 26, 76, "正在核对分日路线用时");
    const measured = [...roads.values()].some(leg => Number.isFinite(leg?.minutes));
    let preferred = measured ? Trip.confirmDays(proposals, plan, minutes) : { groups:proposals[0], checked:false };
    if (measure && preferred.checked && !roadSignal.aborted) {
      const indexes = new Map(positions.map(({ record }, i) => [record.id, i]));
      const estimate = (from, to) =>
        Trip.estimatedMinutes(distances[indexes.get(from.id)][indexes.get(to.id)], plan.mode);
      const alternatives = Trip.balanceOptions(preferred.groups, plan, minutes, estimate);
      if (alternatives.length) {
        await check(alternatives, 76, 95, "正在比较各天的交通用时");
        preferred = Trip.confirmDays([preferred.groups, ...alternatives], plan, minutes);
      }
    }
    await progress(100, "正在整理分日草案");
    signal.throwIfAborted();
    const allLegs = [];
    const groups = preferred.groups.map((group, index) => {
      const anchors = anchorsFor(plan, preferred.groups, index);
      const route = Trip.dayRouteStops(group.stops, plan.lodging, plan.roundTrip, anchors);
      const travel = route.slice(1).map((stop, i) => roads.get(edge(route[i], stop)));
      allLegs.push(...travel);
      const timeline = Trip.timeline({ ...plan, date: group.date, lodging: plan.lodging?.id,
        startId: anchors.start?.id, returnId: anchors.end?.id }, route, travel);
      const missingLegs = travel.filter(leg => !Number.isFinite(leg?.minutes)).length;
      return { ...group, timeline, ...summarize(travel), missingLegs, missingTravel: missingLegs > 0 };
    });
    return { ...summarize(allLegs), groups };
  }
  window.RoamTripRouting = { schedule };
})();
