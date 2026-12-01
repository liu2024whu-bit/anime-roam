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

function editor(days, initialDay) {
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
  for (const file of ["calendar-model.js", "map-trip-model.js", "map-trip-days.js"]) {
    const script = fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8");
    vm.runInContext(script, runtime);
  }
  const places = [museum, library, park, café, foreign];
  const root = { contains: () => false, toggleAttribute() {}, addEventListener() {} };
  const plan = runtime.window.RoamMapTripDays.mount(root, {
    initialDay, lookup: (id) => places.find((place) => place.id === id), saved: () => places,
    filters: () => ({ city: shanghai, date: june12 }),
    draw: (routes, options) => drawings.push(structuredClone({ routes, options })),
    onChange() {},
  });
  return { plan, writes, drawings };
}

test("replanning moves selected stops once and keeps other stops and custom visit times", () => {
  const { plan, writes } = editor([
    day("first", june12, ["museum", "library", "cafe"], { library: 120, cafe: 45 }),
    day("second", june13, ["park"]),
    day("later", june14, ["library"]),
    day("other", june12, ["theatre"], {}, guangzhou),
  ]);
  const proposal = [{ date: june12, stops: [museum] }, { date: june13, stops: [park, library] }];
  assert.equal(plan.importDays(proposal, { city: shanghai }).added, 3);
  assert.deepEqual(writes[0].days.map(({ stops, stays }) => [stops, stays]), [
    [["museum", "cafe"], { cafe: 45 }],
    [["park", "library"], { library: 120 }],
    [["library"], {}],
    [["theatre"], {}],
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

test("the trip overview keeps each date, city and accommodation scoped to its own route", () => {
  const { plan, drawings, writes } = editor([
    { ...day("first", june12, ["library", "theatre"]), lodging: "museum", roundTrip: true },
    day("second", june13, ["theatre"], {}, guangzhou),
  ]);
  plan.selectDay("@overview");
  const { routes, options } = drawings[0];
  assert.equal(options.overview, true);
  assert.equal(writes.length, 0);
  assert.deepEqual(routes.map(({ day, stops, omitted }) => [day.date, day.city, stops.map(({ id }) => id), omitted]), [
    [june12, shanghai, ["museum", "library", "museum"], 1],
    [june13, guangzhou, ["theatre"], 0],
  ]);
  assert.notEqual(routes[0].color, routes[1].color);
  plan.selectDay("first");
  assert.equal(drawings[1].options.overview, false);
  assert.equal(drawings[1].routes.length, 1);
  assert.equal(drawings[1].routes[0].color, routes[0].color);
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
