const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const june12 = "2027-06-12";
const june13 = "2027-06-13";
const june14 = "2027-06-14";
const shanghai = "上海市";
const guangzhou = "广州市";
const venue = (id, city = shanghai) => ({ id, title: id, city, place: true });
const [museum, library, park, café] = ["museum", "library", "park", "cafe"].map(id => venue(id));
const foreign = venue("theatre", guangzhou);
const day = (id, date, stops = [], stays = {}, city = shanghai) => ({
  id, date, city, mode: "transit", stops, stays,
});

function editor(days, initialDay, filterDate = june12, activities = []) {
  const writes = [], drawings = [];
  const focus = { focus() {} };
  const runtime = vm.createContext({
    window: { Roam: {
      read: () => ({ active: days[0].id, days }),
      save: (_, value) => writes.push(structuredClone(value)),
      $: () => focus, esc: String, icon: () => "", today: () => june12,
    } },
    document: { activeElement: null },
    crypto,
  });
  for (const file of ["map-state.js", "calendar-model.js", "map-language.js", "map-trip-model.js", "map-trip-days.js"]) {
    const script = fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8");
    vm.runInContext(script, runtime);
  }
  const places = [museum, library, park, café, foreign, ...activities];
  const root = { contains: () => false, toggleAttribute() {}, addEventListener() {} };
  const plan = runtime.window.RoamMapTripDays.mount(root, {
    initialDay, lookup: (id) => places.find((place) => place.id === id), saved: () => places,
    filters: () => ({ city: shanghai, date: filterDate }),
    draw: (routes, options) => drawings.push(structuredClone({ routes, options })),
    onChange() {},
  });
  return { plan, writes, drawings, Trip: runtime.window.RoamMapTripModel };
}

test("closed exhibitions suggest the next open day near the itinerary date", () => {
  const { plan } = editor([day("closed", june13)], null, "");
  const exhibit = { id: "summer-show", title: "原画展", city: shanghai,
    start: june12, end: june14, closedDates: [june13] };
  assert.equal(plan.conflict(exhibit), "活动当天闭馆");
  assert.equal(plan.conflict({ ...exhibit, end: june12 }), "这一天不在活动档期内");
  assert.equal(plan.conflict({ ...exhibit, city: guangzhou }), "与当天城市不同");
  assert.match(plan.destinations(exhibit)[0].label, /6月14日/);
  assert.equal(plan.addOne(exhibit, "@new").added, true);
  assert.equal(plan.current().date, june14);
});

test("replanning moves selected stops once and keeps other stops and custom visit times", () => {
  const { plan, writes } = editor([
    day("first", june12, ["museum", "library", "cafe"], { library: 120, cafe: 45 }),
    day("second", june13, ["park"]),
    day("later", june14, ["library"]),
    day("other", june12, ["theatre"], {}, guangzhou),
  ]);
  const proposal = [{ date: june12, stops: [museum] }, { date: june13, stops: [park, library] }];
  assert.equal(plan.importDays(proposal, { city: shanghai }).added, 3);
  assert.deepEqual(writes[0].days.map(({ id, stops, stays }) => [id, stops, stays]), [
    ["first", ["museum", "cafe"], { cafe: 45 }],
    ["other", ["theatre"], {}],
    ["second", ["park", "library"], { library: 120 }],
    ["later", ["library"], {}],
  ]);
  plan.importDays(proposal, { city: shanghai });
  assert.deepEqual(writes[1], writes[0]);
});

test("an inconsistent plan leaves the visible day and previous version untouched", () => {
  const { plan, writes } = editor([day("first", june12, ["museum"])]);
  const duplicated = [{ date: june12, stops: [museum] }, { date: june13, stops: [museum] }];
  assert.equal(plan.importDays(duplicated, { city: shanghai }).added, 0);
  assert.equal(writes.length, 0);
  assert.equal(plan.current().id, "first");
});

test("opening from the calendar selects by date and city, and going back resumes the chosen day", () => {
  const existing = [
    day("first", june12, ["museum"]),
    day("second", june13, ["library"]),
    day("other", june13, ["theatre"], {}, guangzhou),
  ];
  assert.equal(editor(existing, { date: june13, city: guangzhou }).plan.current().id, "other");
  assert.equal(editor(existing, { id: "second", date: june12, city: shanghai }).plan.current().id, "second");
  const { plan, writes } = editor([day("blank", june12, [], {}, "")]);
  plan.importDays([{ date: june12, stops: [museum] }], { city: shanghai, mode: "transit" });
  assert.equal(writes[0].days.length, 1);
  assert.equal(writes[0].days[0].id, "blank");
  assert.equal(writes[0].days[0].city, shanghai);
});

test("a day added before a stored date takes its chronological position without losing the selected day", () => {
  const { plan, writes } = editor([day("late", june14, ["library"]), day("other", june13, ["museum"])]);
  assert.equal(plan.current().id, "late");
  assert.equal(plan.addOne(park, "@new").label, "已加入第 1 天");
  assert.equal(plan.current().date, june12);
  assert.deepEqual(writes[0].days.map(({ date }) => date), [june12, june13, june14]);
  assert.equal(writes[0].active, plan.current().id);
});

test("the trip overview keeps each date, city and accommodation scoped to its own route", () => {
  const { plan, drawings, writes } = editor([
    { ...day("first", june12, ["library", "theatre"]), lodging: "museum", roundTrip: true },
    day("second", june13, ["theatre"], {}, guangzhou),
  ]);
  plan.selectDay("@overview");
  const { routes, options } = drawings[0];
  assert.equal(options.overview, true);
  assert.equal(writes.length, 0);
  assert.deepEqual(routes.map(({ day, stops, issues }) => [day.date, day.city, stops.map(({ id }) => id), issues.length]), [
    [june12, shanghai, ["museum", "library", "museum"], 1],
    [june13, guangzhou, ["theatre"], 0],
  ]);
  assert.notEqual(routes[0].color, routes[1].color);
  plan.selectDay("first");
  assert.equal(drawings[1].options.overview, false);
  assert.equal(drawings[1].routes.length, 1);
  assert.equal(drawings[1].routes[0].color, routes[0].color);
});

test("an itinerary day with a cancelled or rescheduled activity still has an exportable record", () => {
  const moved = { id: "moved-show", title: "主创见面会", city: shanghai, start: june13, end: june13 };
  const cancelled = { ...moved, id: "cancelled-show", title: "动画展映（已取消）", start: june12, end: june12 };
  const { plan, writes } = editor([
    day("first", june12, [moved.id, cancelled.id, "unknown-stop"]),
    day("second", june13, ["library"]),
  ], null, june12, [moved, cancelled]);
  const [first, second] = structuredClone(plan.plannedRoutes());
  assert.deepEqual(first.stops, []);
  assert.deepEqual(first.issues.map(({ id, reason }) => [id, reason]), [
    [moved.id, "这一天不在活动档期内"],
    [cancelled.id, "已取消"],
    ["unknown-stop", "资料暂不可用"],
  ]);
  assert.deepEqual(second.stops.map(({ id }) => id), ["library"]);
  assert.equal(writes.length, 0);
});

test("accepting a multi-day plan opens the overview using the proposed dates and stays", () => {
  const { plan, drawings } = editor([day("first", june12)]);
  plan.importDays([{ date: june12, stops: [library] }, { date: june13, stops: [park] }], {
    city: shanghai, mode: "drive", lodging: museum, departure: "08:30", targetEnd: "17:00",
  });
  assert.equal(drawings[0].options.overview, true);
  assert.deepEqual(drawings[0].routes.map(({ day, stops }) => [day.date, day.mode, day.departure, stops.map(({ id }) => id)]), [
    [june12, "drive", "08:30", ["museum", "library", "museum"]],
    [june13, "drive", "08:30", ["museum", "park", "museum"]],
  ]);
});

test("a route adopted from the assistant keeps a saved next-day deadline", () => {
  const { plan, writes } = editor([day("first", june12, [library.id])]);
  plan.importStops([library], { city: shanghai, date: june12, departure: "20:00", targetEnd: "01:00", overnight: true }, true);
  const saved = writes[0].days[0];
  assert.deepEqual([saved.departure, saved.targetEnd, saved.overnight], ["20:00", "01:00", true]);
  const restored = editor([saved]).plan.current();
  assert.deepEqual([restored.departure, restored.targetEnd, restored.overnight], ["20:00", "01:00", true]);
});

test("a late departure without an end gets an overnight window and an explicit end stays intact", () => {
  const { Trip } = editor([day("first", june12)]);
  assert.deepEqual(structuredClone(Trip.requestHours({ departure: "21:30" })),
    { departure: "21:30", targetEnd: "00:30", overnight: true });
  assert.deepEqual(structuredClone(Trip.requestHours({ departure: "19:15" })),
    { departure: "19:15", targetEnd: "22:15", overnight: false });
  assert.deepEqual(structuredClone(Trip.requestHours({ departure: "21:30", targetEnd: "01:15", overnight: true })),
    { departure: "21:30", targetEnd: "01:15", overnight: true });
  assert.deepEqual(structuredClone(Trip.requestHours({ departure: "21:30" }, { targetEnd: "22:15" })),
    { departure: "21:30", targetEnd: "22:15", overnight: false });
});

test("an explicit final return survives reload and covers only the first and last occupied dates", () => {
  const station = venue("station"), { plan, writes, Trip } = editor([day("first", june12)], null, june12, [station]);
  const groups = [{ date: june14, stops: [park] }, { date: june12, stops: [museum, library] }];
  const settings = { city: shanghai, mode: "transit", returnToStart: "final", origin: station,
    departure: "08:50", targetEnd: "18:00", days: 3 };
  assert.equal(plan.importDays(groups, settings).added, 3);
  const saved = writes[0].days;
  assert.deepEqual(saved.map(({ startId, returnId, lodging, stops }) => [startId, returnId, lodging, stops]), [
    ["station", undefined, "", ["museum", "library"]],
    [undefined, "station", "", ["park"]],
  ]);
  const restored = editor(saved, null, june12, [station]).plan;
  const routes = structuredClone(restored.plannedRoutes());
  assert.deepEqual(routes.map(({ stops }) => stops.map(({ id }) => id)), [["station", "museum", "library"], ["park", "station"]]);
  const last = routes[1];
  const timeline = Trip.timeline(last.day, last.stops, [{ minutes: 32 }]);
  assert.equal(timeline.rows[0].time, 8 * 60 + 50);
  assert.equal(timeline.rows[1].role, "返回起点");
  assert.equal(timeline.rows[1].stay, undefined);
  assert.equal(timeline.end, timeline.rows[0].end + 32);
});

test("each explicit daily return is measured in both directions with no extra visit at the start", () => {
  // A published event can also identify a physical departure point on later dates.
  const venueEvent = { id: "the-start", title: "动画原画展", city: shanghai, start: june12, end: june12 };
  const { plan, writes, Trip } = editor([day("first", june12)], null, june12, [venueEvent]);
  const groups = [{ date: june12, stops: [library] }, { date: june13, stops: [park] }];
  const settings = { city: shanghai, returnToStart: "daily", origin: venueEvent, days: 2 };
  const travel = [];
  const checked = Trip.confirmDays([groups], settings, (from, to) => {
    travel.push(`${from.id}:${to.id}`);
    return 25;
  });
  assert.equal(checked.checked, true);
  assert.deepEqual(travel, ["the-start:library", "library:the-start", "the-start:park", "park:the-start"]);
  assert.equal(plan.importDays(groups, settings).added, 2);
  assert.deepEqual(writes[0].days.map(({ startId, returnId, stops }) => [startId, returnId, stops]), [
    ["the-start", "the-start", ["library"]],
    ["the-start", "the-start", ["park"]],
  ]);
  const last = plan.plannedRoutes()[1];
  const schedule = Trip.timeline(last.day, last.stops, [{ minutes: 25 }, { minutes: 35 }]);
  assert.deepEqual(structuredClone(schedule.rows.map((row) => row.role || row.record.id)), ["出发", "park", "返回起点"]);
  assert.equal(schedule.rows[0].end, schedule.rows[0].time);
  assert.equal(schedule.rows[2].end, schedule.rows[1].end + 35);
  assert.equal(last.issues.length, 0);
});

test("a day with only a departure and a broken saved anchor cannot create a fake return leg", () => {
  const station = venue("station");
  const { plan, writes, Trip } = editor([{ ...day("first", june12, [library.id]), startId: "station", returnId: "station" }],
    null, june12, [station]);
  plan.removeStop(library.id);
  const onlyStart = plan.plannedRoutes()[0];
  assert.deepEqual(structuredClone(onlyStart.stops.map(({ id }) => id)), ["station"]);
  assert.deepEqual(structuredClone(Trip.timeline(onlyStart.day, onlyStart.stops, []).rows.map(({ role }) => role)), ["出发"]);
  assert.equal(writes[0].days[0].returnId, "station");

  const broken = editor([{ ...day("first", june12, [library.id]), startId: "unknown", returnId: "unknown" }]).plan.plannedRoutes()[0];
  assert.deepEqual(structuredClone(broken.stops.map(({ id }) => id)), ["library"]);
  assert.equal(broken.issues[0].id, "unknown");
  const unknown = Trip.timeline(broken.day, broken.stops, []);
  assert.equal(unknown.end, null);
  assert.equal(unknown.rows.at(-1).role, "返程地点待核对");
});

test("two public sources for a venue share one visit and preserve its custom stay", () => {
  const first = { ...venue("listing"), title: "城市艺术中心", address: "浦东新区临展路12号 · 二楼展厅" };
  const other = { ...first, id: "map-place", address: "临展路12号(近音乐广场)", lng: 121.55, lat: 31.2 };
  const branch = { ...first, id: "branch", address: "闵行区临展路12号", lng: 121.38, lat: 31.1 };
  const pin = { ...first, id: "local-pin", local: true };
  const showing = { ...first, id: "screening", place: false, start: june12, end: june13 };
  const extras = [first, other, branch, pin, showing];
  const source = day("first", june12, [first.id, other.id, branch.id, pin.id, showing.id], { [other.id]: 45 });
  const { plan, writes } = editor([source], null, june12, extras);
  const restored = structuredClone(plan.plannedRoutes()[0]);
  assert.deepEqual(restored.stops.map(({ id }) => id), [first.id, branch.id, pin.id, showing.id]);
  assert.deepEqual(restored.day.stays, { [first.id]: 45 });
  assert.equal(plan.addOne(other).added, false);
  assert.equal(writes.length, 0);
  plan.importStops([other], { city: shanghai, date: june12 }, true);
  assert.deepEqual(writes[0].days[0].stops, [first.id, branch.id, pin.id, showing.id]);
  assert.deepEqual(writes[0].days[0].stays, { [first.id]: 45 });
});
