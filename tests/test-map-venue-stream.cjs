const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const runtime = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/map-venues.js"), "utf8"), runtime);
const { group, locate } = runtime.window.RoamMapVenues;
const venue = (id, fields = {}) => ({ event: { id, venue: id, city: "上海市", ...fields } });
const tick = () => new Promise(setImmediate);

test("a past public venue remains findable without turning an old activity into a new one", () => {
  const ctx = vm.createContext({ window: { RoamMapVenues: runtime.window.RoamMapVenues } });
  for (const file of ["map-state.js", "activity-lookup.js", "map-work-results.js"])
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), ctx);
  const event = (id, address, start, extra = {}) => ({ id, city: "上海市", venue: "示例美术馆", address, start, source: "https://example.org/show", ...extra });
  const matches = ctx.window.RoamMapWorkResults.namedVenues([
    event("old-east", "青竹路东馆", "2020-01-01"), event("recent-east", "青竹路东馆", "2024-01-01"),
    event("old-west", "白鹭路西馆", "2022-05-01"), event("other-city", "同名路", "2024-01-01", { city: "杭州市" }),
    event("no-source", "其他地址", "2024-01-01", { source: "" }),
  ], "上海市", "示例 美术馆");
  assert.deepEqual(Array.from(matches, place => place.eventId), ["recent-east", "old-west"]);
  assert.ok(matches.every(place => place.place && place.directory && !place.start && !place.sourceLocation));
  assert.equal(matches[0].eventIds.length, 2);
});

test("a venue name shared by different published addresses keeps each branch and leaves the unnamed one unresolved", async () => {
  const records = ["青竹路测试馆", "白鹭路测试馆", "上海市青竹路测试馆", "地址待定"].map((address, i) =>
    venue(String(i), { venue: "示例展馆", address }));
  const groups = group(records);
  assert.equal(groups.length, 3);
  assert.ok(groups.every(item => item.ambiguous));
  assert.deepEqual(Array.from(groups[0].events, event => event.id), ["0", "2"]);
  const ctx = vm.createContext({window: {RoamMapVenues: runtime.window.RoamMapVenues}, setTimeout, clearTimeout});
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/map-locations.js"), "utf8"), ctx);
  const queries = [];
  const geocoder = {getPoint(query, done) { queries.push(query); done(null); }};
  const locations = ctx.window.RoamMapLocations.create({BMap:{}, geocoder, isAlive:()=>true});
  assert.equal(await locations.point(records[3].event, true), null);
  assert.equal(await locations.point(records[0].event, true), null);
  assert.deepEqual(queries, ["青竹路测试馆"]);
  locations.dispose();
});

test("one slow coordinate conversion cannot hold up address results or duplicate a shared venue", async () => {
  const records = [venue("slow", { sourceLocation: { lng: 121, lat: 31 } }), venue("A"), venue("B", { venue: "A" }), venue("foreign", { country: "日本" })];
  let unblock;
  const result = [], requests = [];
  const pending = locate(group(records), {
    prepare: () => new Promise(resolve => { unblock = resolve; }),
    point: async event => { requests.push(event.id); return {}; },
    active: () => true,
    onPoint: place => result.push(place.id),
  });
  await tick();
  assert.deepEqual(result, ["A"]);
  unblock();
  await pending;
  assert.deepEqual(result, ["A", "slow"]);
  assert.deepEqual(requests, result);
});

test("obsolete work cannot publish delayed points or start queued lookups", async () => {
  let active = true, release;
  const gate = new Promise(resolve => { release = resolve; });
  const queries = [], painted = [];
  const pending = locate(group(Array.from({ length: 12 }, (_, i) => venue(String(i)))), {
    prepare: async () => {},
    point: async event => { queries.push(event.id); await gate; return {}; },
    active: () => active,
    onPoint: item => painted.push(item.id),
  });
  await tick();
  assert.equal(queries.length, 4);
  active = false;
  release();
  await pending;
  assert.equal(queries.length, 4);
  assert.deepEqual(painted, []);
});

test("a failed batch can recover from another public address at the same venue", async () => {
  const records = [venue("coordinate", { sourceLocation: { lng: 120, lat: 30 } }),
    venue("text", { venue: "coordinate", address: "会展中心" }), venue("unlocated")];
  const painted = [];
  await locate(group(records), {
    prepare: async () => { throw new Error("offline"); },
    point: async event => { if (event.id !== "text") throw new Error("missing"); return { lng: 120, lat: 30 }; },
    active: () => true, onPoint: item => painted.push(item.id),
  });
  assert.deepEqual(painted, ["coordinate"]);
});

test("conversion issues no more than two batches of ten, even for a nationwide catalog", async () => {
  const records = Array.from({ length: 41 }, (_, i) =>
    venue(String(i), { sourceLocation: { lng: 120 + i / 1000, lat: 30 } }));
  const release = [], sizes = [];
  let inFlight = 0, peak = 0, painted = 0;
  const pending = locate(group(records), {
    prepare: async (batch) => {
      sizes.push(batch.length);
      peak = Math.max(peak, ++inFlight);
      await new Promise(resolve => release.push(resolve));
      inFlight--;
    },
    point: async () => ({}), active: () => true, onPoint: () => { painted++; },
  });
  for (let step = 0; step < 3; step++) {
    assert.ok(release.length);
    release.splice(0).forEach(done => done());
    await tick();
  }
  await pending;
  assert.equal(peak, 2);
  assert.deepEqual(sizes, [10, 10, 10, 10, 1]);
  assert.equal(painted, 41);
});
