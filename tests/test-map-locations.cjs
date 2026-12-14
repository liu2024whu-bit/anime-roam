const assert = require("node:assert/strict");
const test = require("node:test");

global.window = globalThis;
require("../js/calendar-model.js");
require("../js/map-state.js");
require("../js/event-catalog.js");
require("../js/map-venues.js");
require("../js/map-locations.js");
require("../js/mobility-data.js");

test("a museum with multiple branches does not silently choose an address", async () => {
  const branches = RoamEventCatalog.referenceVenues("上海市", "上海博物馆");
  assert.equal(branches.length, 2);
  assert.equal(RoamEventCatalog.referenceVenue("上海市", "上海博物馆"), undefined);
  assert.deepEqual(RoamEventCatalog.referenceVenues("上海", "上博东馆"), [branches[1]]);
  assert.deepEqual(RoamEventCatalog.referenceVenues("上海", "上海科技馆地铁站"), []);
  assert.equal(RoamEventCatalog.referenceVenues("广州", "南越王博物院").length, 2);
  assert.deepEqual(RoamEventCatalog.referenceVenues("北京市", "南越王博物院"), []);
  const lookups = [];
  const locations = RoamMapLocations.create({
    BMap: {}, isAlive: () => true, geocoder: {
      getPoint(address, done) {
        lookups.push(address);
        done({ lng: 121.5, lat: 31.2 });
      },
      getLocation(point, done) {
        done({ addressComponents: { city: "上海市", district: "黄浦区" } });
      },
    },
  });
  try {
    const stop = new AbortController();
    const records = await locations.locateReferences(branches, stop.signal);
    assert.deepEqual(records.map(r => r.venue), [branches[0].name]);
    assert.equal(records[0].source, branches[0].url);
    stop.abort();
    assert.deepEqual(await locations.locateReferences(branches, stop.signal), []);
    assert.deepEqual(lookups, branches.map(b => b.address));
  } finally { locations.dispose(); }
});

test("place searches take priority over background markers without reviving cancelled work", async () => {
  const locations = RoamMapLocations.create({ BMap: {}, isAlive: () => true, searchInterval: 15 });
  const order = [];
  let current = true;
  const queue = (name, interactive, valid = () => true) =>
    locations.reserveSearch(valid, interactive).then(ready => { if (ready) order.push(name); });
  const jobs = [queue("first", false), queue("background", false),
    queue("cancelled", true, () => current), queue("from", true), queue("to", true)];
  current = false;
  await Promise.all(jobs);
  const after = queue("late", false);
  locations.dispose();
  await after;
  assert.deepEqual(order, ["first", "from", "to", "background"]);
  assert.equal(await locations.reserveSearch(() => true), false);
});

const exhibition = (id, fields = {}) => ({
  id, title: "动画展", city: "上海市", country: "中国", venue: "示例展览馆", address: "黄浦区南京西路２–６８号 · 4楼",
  start: "2026-12-16", end: "2026-12-17", source: "https://example.org/" + id, verified: true, ...fields,
});

test("same verified address, including a street number range, works in the activity map and monthly statistics", () => {
  const sourceLocation = { system: "GCJ02", lng: 121.47, lat: 31.23 };
  const donor = exhibition("a", { address: "南京西路2-68号", sourceLocation });
  const guest = exhibition("b");
  const rows = RoamEventCatalog.merge([donor, guest]);
  assert.equal(rows[1].locationSource, donor.source);
  assert.equal(guest.sourceLocation, undefined);
  assert.equal(RoamMapVenues.group(rows.map(event => ({ event }))).length, 1);
  for (const timeline of [null, "hosting", "opening"]) {
    const data = RoamMobilityData.prepare(rows, { timeline });
    assert.equal(data.byId.size, 2);
    assert.equal(data.cities[0].venues.size, 1);
    assert.equal(data.byId.get("b").lng, data.byId.get("a").lng);
  }
  for (const patch of [{ detailStale: true }, { city: "南京市" }, { title: "动画展（已延期）" },
    { verified: false }, { address: "南京西路2号" }, { address: "静安区南京西路2–68号" }, { venue: "示例展览馆北馆" }]) {
    const next = RoamEventCatalog.merge([{ ...donor, ...patch }, rows[1]]);
    assert.ok(!next[1].sourceLocation);
    assert.ok(!next[1].locationSource);
  }
  const conflict = exhibition("c", { sourceLocation: { ...sourceLocation, lng: 121.48 } });
  assert.ok(!RoamEventCatalog.merge([donor, guest, conflict])[1].sourceLocation);
  assert.equal(RoamMapVenues.group([{ event: { ...donor, address: conflict.address } }, { event: conflict }]).length, 2);
  assert.equal(RoamMapState.isVerified({ ...guest, live: true, detailVerified: true, detailStale: true }), false);
});

test("the same mall's different floors are not mistaken for branches with their own addresses", () => {
  const event = exhibition("one", { city: "西安市", venue: "西安大悦城", address: "西安大悦城 B1 拾光中庭" });
  const second = { ...event, id: "two", address: "一层5号门连廊" };
  const groups = RoamMapVenues.group([{ event }, { event: second }]);
  assert.equal(groups.length, 1);
  assert.ok(!groups[0].ambiguous);
  assert.equal(RoamMapLocations.venueTarget(event).key, RoamMapLocations.venueTarget(second).key);
  assert.equal(RoamMapLocations.venueTarget(event, true), null);
  assert.equal(RoamMapLocations.venueTarget({ ...event, verified: false }), null);
  assert.equal(RoamMapLocations.venueTarget({ ...event, local: true }), null);
});

test("only a unique exact venue match may resolve without an address, with retries and request sharing", async () => {
  const event = exhibition("hall", { venue: "苏州开明大戏院", address: "大剧场", city: "苏州市" });
  const point = { lng: 120.6, lat: 31.3 };
  let calls = 0;
  const original = { title: event.venue, city: "苏州", point };
  const rows = [{ ...original, city: "南京市" }, { ...original, title: event.venue + "停车场" }];
  class LocalSearch {
    constructor(city, options) { this.done = options.onSearchComplete; }
    search() {
      calls++;
      this.done({ getCurrentNumPois: () => rows.length, getPoi: index => rows[index] });
    }
  }
  const locations = RoamMapLocations.create({ BMap: { LocalSearch }, isAlive: () => true });
  assert.equal(await locations.point(event), null);
  rows.push(original, { ...original, point: { ...point, lat: 31.4 } });
  assert.equal(await locations.point(event), null);
  rows.pop();
  const [first, second] = await Promise.all([locations.point(event), locations.point({ ...event, id: "two" })]);
  assert.equal(first, point);
  assert.equal(first, second);
  assert.equal(await locations.point(event), point);
  assert.equal(calls, 3);
  locations.dispose();
  assert.equal(await locations.point(event), null);
});

test("an address-checked public venue remains available after saving it to an itinerary", () => {
  const store = new Map();
  global.Roam = { read: (key, fallback) => store.get(key) ?? fallback, save: (key, value) => store.set(key, value) };
  require("../js/map-saved-places.js");
  const reference = RoamEventCatalog.referenceVenue("广州市", "琶洲保利世贸博览馆");
  const venue = { id: `place-catalog-${reference.id}`, city: reference.city, venue: reference.name, place: true,
    address: reference.address, lng: 113.372, lat: 23.099, source: "https://www.mice-gz.org/hz/a/11/index.html" };
  RoamMapSavedPlaces.rememberPlace(venue);
  assert.deepEqual(RoamMapSavedPlaces.findPin(venue.id), venue);
  RoamMapSavedPlaces.rememberPlace({ ...venue, city: "武汉市" });
  assert.equal(RoamMapSavedPlaces.findPin(venue.id), null);
});

test("a confirmed venue address is reused across schedules and checks the district", async () => {
  const url = "https://www.neccsh.com/cecsh/exhibitioninfo/exhibitionlist.jspx";
  const raw = {
    sourceId: "necc-shanghai", url, id: "venue-necc-0123456789abcdef12",
    title: "2026上海动漫文化博览会", eventStart: "2026-12-26", eventEnd: "2026-12-27", hall: "1.1H",
  };
  const [event, second] = RoamEventCatalog.merge([], [], [
    raw, { ...raw, id: "venue-necc-2222456789abcdef12", title: "另一场动漫展" },
  ]);
  const requested = [];
  class Point {
    constructor(lng, lat) { this.lng = lng; this.lat = lat; }
  }
  let district = "徐汇区";
  const locations = RoamMapLocations.create({
    BMap: { Point },
    isAlive: () => true,
    geocoder: {
      getPoint(name, done, city) { requested.push([name, city]); done(new Point(121.42, 31.25)); },
      getLocation(p, done) { done({ addressComponents: { city: "上海市", district } }); },
    },
  });
  try {
    assert.equal(await locations.point(event), null);
    district = "青浦区";
    const [first, next] = await Promise.all([locations.point(event), locations.point(second)]);
    assert.ok(first);
    assert.equal(first, next);
    assert.deepEqual(requested, Array(2).fill([RoamEventCatalog.knownVenue(event).address, "上海市"]));
    const confirmed = await locations.point({ ...event, sourceLocation: { ...first, system: "BD09" } });
    assert.deepEqual(confirmed, first);
    assert.equal(requested.length, 2);
  } finally { locations.dispose(); }
});

test("an exact venue POI takes precedence over gated buildings at the same street number", async () => {
  const [event] = RoamEventCatalog.merge([], [], [{
    sourceId: "wuhan-commerce", venueId: "wuhan-culture-expo", id: "venue-wuhan-da0123456789abcdef",
    url: "https://sw.wuhan.gov.cn/xwdt/gzdt/202612/t20261203_1234567.shtml",
    title: "动漫活动", eventStart: "2026-12-26", eventEnd: "2026-12-27",
  }]);
  const campus = { lng: 114.2896549, lat: 30.6756285 };
  let addressReads = 0;
  class LocalSearch {
    constructor(city, options) {
      assert.equal(city, "武汉市");
      this.respond = options.onSearchComplete;
    }
    search(name, options) {
      assert.equal(name, event.venue);
      assert.equal(options.forceLocal, true);
      const rows = [
        { title: "同地址公寓", point: { lng: 114.2845, lat: 30.6775 } },
        { title: "中国武汉文化博览中心", point: campus },
      ];
      this.respond({ getCurrentNumPois: () => rows.length, getPoi: index => rows[index] });
    }
  }
  const locations = RoamMapLocations.create({
    BMap: { LocalSearch }, isAlive: () => true,
    geocoder: {
      getPoint() { addressReads++; },
      getLocation(point, done) {
        assert.equal(point, campus);
        done({ addressComponents: { city: "武汉市", district: "东西湖区" } });
      },
    },
  });
  try {
    assert.equal(await locations.point(event), campus);
    assert.equal(addressReads, 0);
  } finally { locations.dispose(); }
});

test("a catalog venue can be located from its public address without a matching event", async () => {
  const reference = RoamEventCatalog.referenceVenue("广州市", "琶洲保利世贸博览馆");
  assert.equal(reference.name, "保利世贸博览馆");
  assert.equal(RoamEventCatalog.referenceVenue("武汉市", reference.name), undefined);
  assert.equal(RoamEventCatalog.referenceVenue("广州市", "保利世贸博览馆旁的小区"), undefined);
  assert.equal(RoamEventCatalog.referenceVenue("广州市", "广东博物馆").address, "广州市天河区珠江东路2号");
  assert.equal(RoamEventCatalog.referenceVenue("广州市", "南越王博物院"), undefined);
  const tomb = RoamEventCatalog.referenceVenue("广州市", "南越王博物院（王墓展区）");
  const palace = RoamEventCatalog.referenceVenue("广州市", "南越王博物院（王宫展区）");
  assert.notEqual(tomb.address, palace.address);
  const event = { city: reference.city, country: "中国" };
  const point = { lng: 113.372, lat: 23.099 };
  let district = "天河区", reads = 0;
  const locations = RoamMapLocations.create({
    BMap: { LocalSearch() { assert.fail("already tried a name lookup"); } },
    isAlive: () => true,
    geocoder: {
      getPoint(address, done, city) {
        assert.equal(address, reference.address);
        assert.equal(city, event.city);
        reads++;
        done(point);
      },
      getLocation(value, done) { done({ addressComponents: { city: "广州市", district } }); },
    },
  });
  try {
    assert.equal(await locations.point(event, true, reference), null);
    district = "海珠区";
    assert.equal(await locations.point(event, true, reference), point);
    assert.equal(await locations.point(event, true, reference), point);
    assert.equal(reads, 2);
  } finally { locations.dispose(); }
});

test("an activity from a public announcement resolves only to the named venue at its street number", async () => {
  const event = { venue: "艺术中心", city: "上海市", address: "浦东新区金桥路５３５号 · 入口在A区" };
  const confirmed = { lng: 121.6, lat: 31.26 };
  const entrance = { lng: 121.601, lat: 31.26 };
  const rows = [
    { title: event.venue, address: "上海市静安区金桥路535号", point: { lng: 121.42, lat: 31.12 } },
    { title: event.venue, address: "上海市浦东新区金桥路5350号", point: { lng: 121.4, lat: 31.1 } },
    { title: "艺术中心停车场", address: "金桥路535号", point: { lng: 121.5, lat: 31.2 } },
    { title: "上海市艺术中心-东南门", address: "上海市浦东新区金桥路535号", point: entrance },
    { title: "上海市艺术中心", address: "上海市浦东新区沪东新村街道金桥路535号", point: confirmed },
  ];
  class LocalSearch {
    constructor(city, options) {
      assert.equal(city, event.city);
      this.respond = options.onSearchComplete;
    }
    search() { this.respond({ getCurrentNumPois: () => rows.length, getPoi: index => rows[index] }); }
  }
  let reverseLookups = 0;
  const locations = RoamMapLocations.create({
    BMap: { LocalSearch }, isAlive: () => true,
    geocoder: { getLocation(point, done) {
      assert.equal(point, confirmed);
      reverseLookups++;
      done({ addressComponents: { city: event.city } });
    } },
  });
  try {
    const street = RoamMapLocations.numberedStreet(event.address);
    assert.equal(street, "金桥路535号");
    assert.equal(await locations.confirmedAddress(event, street), confirmed);
    assert.equal(reverseLookups, 0);
    rows.at(-1).address = street;
    assert.equal(await locations.confirmedAddress(event, street), confirmed);
    assert.equal(reverseLookups, 1);
    rows.pop();
    assert.equal(await locations.confirmedAddress(event, street), entrance);
    rows.pop();
    assert.equal(await locations.confirmedAddress(event, street), null);
    assert.equal(await locations.confirmedAddress(event, "金桥路999号"), null);
  } finally { locations.dispose(); }
});
