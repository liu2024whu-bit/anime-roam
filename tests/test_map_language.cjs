const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const calls = [];
const storage = new Map();
const runtime = vm.createContext({
  window: {},
  URLSearchParams,
  sessionStorage: {
    setItem: (key, value) => storage.set(key, value),
    getItem: (key) => storage.get(key) || null,
    removeItem: (key) => storage.delete(key),
  },
  fetch() { throw new Error("The language parser must not make a request"); },
});
for (const file of ["map-state.js", "calendar-model.js", "map-language.js", "map-trip-model.js", "geo-draft.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8"), runtime);
}
const safeQuery = runtime.window.RoamMapState.safeQuery;
runtime.window.RoamMapState.safeQuery = (name) => {
  calls.push(name);
  return safeQuery(name);
};
const parse = (value, options = {}) => JSON.parse(JSON.stringify(
  runtime.window.RoamMapLanguage.parse(value, {
    city: "上海市",
    cities: ["上海市", "北京市", "杭州市", "苏州市", "高安市"],
    today: "2026-11-26",
    ...options,
  }),
));

test("GeoAI transfers reviewed public stops once, without storing the original text", () => {
  const bridge = runtime.window.RoamGeoDraft;
  const draft = parse("周六想去上海世博展览馆和上海图书馆，步行");
  assert.equal(bridge.save({ ...draft, text: "raw input" }), true);
  assert.doesNotMatch(storage.get("roam.geo-draft"), /raw input/);
  const result = bridge.take("上海市");
  assert.deepEqual(Array.from(result.targets), ["上海世博展览馆", "上海图书馆"]);
  assert.equal(result.date, "2026-11-28");
  assert.equal(bridge.take("上海市"), null);
});

test("GeoAI rejects private and expired drafts without consuming another city's valid handoff", () => {
  const bridge = runtime.window.RoamGeoDraft;
  const draft = parse("周六想去上海世博展览馆和上海图书馆，步行");
  assert.equal(bridge.save({ ...draft, targets: ["我家"] }), false);
  assert.equal(bridge.save({ ...draft, city: "我家" }), false);
  const edited = { ...draft, days: 2, departure: "08:30", targetEnd: "17:30", keepOrder: false };
  assert.equal(bridge.save(edited), true);
  assert.equal(bridge.take("北京市"), null);
  const saved = bridge.take("上海市");
  assert.equal(saved.days, 2);
  assert.equal(saved.departure, "08:30");
  assert.equal(saved.targetEnd, "17:30");
  assert.equal(saved.keepOrder, false);
  storage.set("roam.geo-draft", JSON.stringify({ draft, expires: Date.now() - 1 }));
  assert.equal(bridge.take("上海市"), null);
});

test("GeoAI reads the venue and event date from labeled notices", () => {
  const notice = [
    "公开展览",
    "发布日：2026-11-25",
    "活动城市：上海市",
    "活动时间：12月5日至12月6日，09:00-17:00",
    "开票日：12月1日",
    "场馆：上海图书馆（东馆）、上海博物馆东馆",
    "出行方式：地铁",
  ].join("\n");
  assert.deepEqual(parse(notice, { city: "" }), {
    city: "上海市", date: "2026-12-05", mode: "transit", intent: "route",
    targets: ["上海图书馆(东馆)", "上海博物馆东馆"], days: 2, keepOrder: false,
  });
  assert.match(parse(notice + "\n住址：示例").error, /公开地点名/);
  const single = parse("城市：上海市\n展期：12月5日至12月6日\n地点：上海博物馆东馆", { city: "" });
  assert.equal(single.days, 2);
  assert.equal(single.intent, "search");
  assert.deepEqual(single.targets, ["上海博物馆东馆"]);
});

test("walk to two places on Saturday without including date, verb, or city as a stop", () => {
  assert.deepEqual(parse("周六想去上海世博展览馆和上海图书馆，步行"), {
    city: "上海市", date: "2026-11-28", mode: "walk", intent: "route",
    targets: ["上海世博展览馆", "上海图书馆"],
  });
});

test("keep public venue branches in the route, including a bracketed branch", () => {
  assert.deepEqual(parse("周六去上海博物馆东馆和上海图书馆（东馆），步行"), {
    city: "上海市", date: "2026-11-28", mode: "walk", intent: "route",
    targets: ["上海博物馆东馆", "上海图书馆(东馆)"],
  });
});

test("keep a full branch name when splitting a from-to route", () => {
  assert.deepEqual(parse("从上海博物馆（人民广场馆）到上海大世界，步行"), {
    city: "上海市", date: "", mode: "walk", intent: "route",
    targets: ["上海博物馆(人民广场馆)", "上海大世界"],
  });
  const answer = runtime.window.RoamMapLanguage.answer("上海博物馆（人民广场馆）需要预约吗？", {
    city: "上海市", today: "2026-11-26",
  });
  assert.equal(answer.searches[0].name, "上海博物馆(人民广场馆)");
});

test("rank a named place with a branch qualifier alongside its event venue", () => {
  const { orderPlaces } = runtime.window.RoamMapLanguage;
  const destination = { id: "place", venue: "上海大世界(西藏南路店)", poiKind: "destination" };
  const event = { id: "event", venue: "上海大世界" };
  assert.equal(orderPlaces([destination, event], "上海大世界", "route")[0].id, "place");
  assert.equal(orderPlaces([event, destination], "上海大世界（西藏南路店）", "route")[0].id, "place");
});

test("tomorrow's searches use the current city and accept list punctuation", () => {
  assert.deepEqual(parse("明天想找工人文化宫、瑞阳湖湿地公园这几个点位", { city: "高安市" }), {
    city: "高安市", date: "2026-11-27", mode: "walk", intent: "search",
    targets: ["工人文化宫", "瑞阳湖湿地公园"],
  });
});

test("explicit drive route and addresses with a separate city cue", () => {
  assert.deepEqual(parse("从上海博物馆到上海大世界，开车", { city: "高安市" }), {
    city: "上海市", date: "", mode: "drive", intent: "route",
    targets: ["上海博物馆", "上海大世界"],
  });
  assert.deepEqual(parse("周末在上海找书店和美术馆").targets, ["书店", "美术馆"]);
  assert.deepEqual(parse("我周六计划去上海图书馆逛逛").targets, ["上海图书馆"]);
});

test("nearby categories keep the place anchor inside a search query", () => {
  assert.deepEqual(parse("找上海书城附近的漫画书店"), {
    city: "上海市", date: "", mode: "walk", intent: "search",
    targets: ["上海书城附近的漫画书店"],
  });
});

test("place names from public records take precedence over generic word splitting", () => {
  const events = [
    { city: "杭州市", venue: "杭州和平国际会展中心", title: "周六·和光手作展" },
    { city: "上海市", venue: "工人文化宫", title: "甲动漫展" },
    { city: "高安市", venue: "工人文化宫", title: "乙动漫展" },
    { city: "高安市", venue: "瑞阳湖湿地公园", title: "瑞阳湖文创季" },
  ];
  assert.deepEqual(parse("找周六·和光手作展", { city: "all", events }), {
    city: "杭州市", date: "", mode: "walk", intent: "search", targets: ["周六·和光手作展"],
  });
  assert.equal(parse("想逛工人文化宫和瑞阳湖湿地公园", { city: "all", events }).city, "高安市");
  assert.deepEqual(parse("杭州和平国际会展中心", { events }).targets, ["杭州和平国际会展中心"]);
});

test("dates include next week, full-width ISO, and a named date without a year", () => {
  assert.equal(parse("下周一去上海图书馆").date, "2026-11-30");
  assert.equal(parse("２０２６－１２－０２去上海图书馆").date, "2026-12-02");
  assert.equal(parse("2026/12/2 去上海图书馆").date, "2026-12-02");
  assert.equal(parse("1月2号去上海图书馆").date, "2027-01-02");
  assert.match(parse("2026-02-30去上海图书馆").error, /日期/);
  assert.match(parse("明天和后天去上海图书馆").error, /连续日期/);
});

test("consecutive date ranges produce a multi-day request without adding stops", () => {
  const plan = parse("上海市，12月5日到12月6日，自驾，去上海图书馆东馆、上海博物馆东馆、世纪公园");
  assert.deepEqual([plan.city, plan.date, plan.days, plan.mode, plan.keepOrder],
    ["上海市", "2026-12-05", 2, "drive", false]);
  assert.deepEqual(plan.targets, ["上海图书馆东馆", "上海博物馆东馆", "世纪公园"]);
  assert.equal(parse("明天到后天去上海博物馆、上海图书馆").days, 2);
  assert.match(parse("12月5日到12月6日，安排三天，去上海博物馆、上海图书馆").error, /不一致/);
  assert.match(parse("12月5日至12月20日去上海博物馆、上海图书馆").error, /1 至 7 天/);
});

test("only recognized public targets reach map-state's safety validation", () => {
  calls.length = 0;
  assert.equal(parse("去上海图书馆").targets[0], "上海图书馆");
  assert.deepEqual(calls, ["上海图书馆"]);
  assert.match(parse("周六出去玩，想找几个有意思的地方").error, /公开地点/);
  assert.match(parse("找博物馆", { city: "all" }).error, /城市/);
  assert.match(parse("上海博物馆怎么走").error, /再说一个/);
  assert.match(parse("上海博物馆和苏州博物馆，开车").error, /不同城市/);
  assert.equal(parse("上海博物馆和上海大世界，坐地铁").mode, "transit");
});

test("deduplicates identical public names and bounds a multi-day request", () => {
  assert.deepEqual(parse("找上海博物馆、上海博物馆、上海图书馆").targets, ["上海博物馆", "上海图书馆"]);
  const targets = Array.from({ length: 13 }, (_, index) => `公开地点${index + 1}博物馆`);
  assert.match(parse("找" + targets.join("、")).error, /12 个/);
});

test("multi-day itinerary recognises a hotel name containing another city's short name", () => {
  const plan = parse("在北京玩六天，住北京东方花园饭店，去故宫、天坛、颐和园、奥林匹克公园、八达岭长城、明十三陵、北京环球度假区、雁栖湖、潭柘寺，每天早上8点半出发，晚上7点结束，坐地铁",
    { cities: ["北京市", "东方市"] });
  assert.deepEqual([plan.city, plan.days, plan.mode, plan.departure, plan.targetEnd, plan.lodging],
    ["北京市", 6, "transit", "08:30", "19:00", "北京东方花园饭店"]);
  assert.equal(plan.targets.length, 10);
});

test("a daily timeline uses verified travel and respects unknown legs and event cutoffs", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const base = { id: "hotel", title: "公开酒店", place: true };
  const exhibit = { id: "exhibit", title: "公开动画展览", startTime: "2026-11-27 10:00:00", endTime: "2026-11-27 11:00:00" };
  const settings = { lodging: "hotel", date: "2026-11-27", departure: "09:00", targetEnd: "12:00" };
  const good = Trip.timeline(settings, [base, exhibit, base], [{ minutes: 15 }, { minutes: 25 }]);
  assert.equal(Trip.clock(good.rows[1].time), "10:00");
  assert.match(good.rows[1].warning, /少于计划/);
  assert.equal(good.rows.at(-1).role, "返回住宿");
  assert.equal(Trip.clock(good.end), "12:25");
  assert.equal(good.over, 25);
  const missing = Trip.timeline(settings, [base, exhibit, base], [null, { minutes: 25 }]);
  assert.equal(missing.end, null);
});

test("lunch can fill a waiting window without postponing a timed stop", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const screening = { id: "film", title: "周末放映", startTime: "2026-11-27 14:00:00" };
  const day = { date: "2026-11-27", departure: "09:00", targetEnd: "19:00" };
  const times = (settings) => Array.from(Trip.timeline(settings, [screening], []).rows, ({ time }) => Trip.clock(time));
  assert.deepEqual(times(day), ["12:00", "14:00"]);
  assert.deepEqual(times({ ...day, departure: "13:50" }), ["14:00"]);
});

test("grouping favours nearby places while keeping exact event dates", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const stops = ["a", "b", "c", "d"].map((id) => ({ id, title: id, place: true }));
  stops[1] = { id: "b", title: "展览", start: "2026-11-28", end: "2026-11-28" };
  const distances = [[0, 10000, 250, 9800], [10000, 0, 9730, 210], [250, 9730, 0, 10000], [9800, 210, 10000, 0]];
  const [days] = Trip.proposeDays(stops, distances, { days: 2, date: "2026-11-27", mode: "drive" });
  assert.equal(days[0].date, "2026-11-27");
  assert.deepEqual(Array.from(days[0].stops, ({ id }) => id).sort(), ["a", "c"]);
  assert.deepEqual(Array.from(days[1].stops, ({ id }) => id).sort(), ["b", "d"]);
});

test("multi-day planning can skip free dates and keep an event on the last day", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const building = { id: "building", title: "城市美术馆", place: true };
  const screening = { id: "screening", title: "周日展映", start: "2026-12-06", end: "2026-12-06" };
  const [days] = Trip.proposeDays([building, screening], [[0, 1700], [1700, 0]], {
    date: "2026-12-03", days: 4, mode: "transit", keepOrder: true,
  });
  assert.deepEqual(Array.from(days, (day) => [day.date, day.stops[0].id]),
    [["2026-12-03", "building"], ["2026-12-06", "screening"]]);
});

test("date-anchored candidates can reverse incompatible activity order when allowed", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const late = { id: "late", start: "2026-12-06", end: "2026-12-06" };
  const early = { id: "early", start: "2026-12-03", end: "2026-12-03" };
  const middle = { id: "middle", start: "2026-12-05", end: "2026-12-05" };
  const stops = [late, early, middle];
  const distances = [[0, 300, 1000], [300, 0, 700], [1000, 700, 0]];
  const options = { date: "2026-12-03", days: 4, mode: "drive" };
  assert.equal(Trip.proposeDays(stops, distances, { ...options, keepOrder: true }).length, 0);
  const [days] = Trip.proposeDays(stops, distances, options);
  assert.deepEqual(Array.from(days, (day) => day.stops[0].id), ["early", "middle", "late"]);
});

test("time-sensitive route candidates prioritize reaching a timed activity", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const date = "2026-12-03";
  const stops = [
    { id: "shop", title: "书店", place: true },
    { id: "museum", title: "博物馆", place: true },
    { id: "screening", title: "展映", startTime: date + " 08:30", endTime: date + " 11:00" },
  ];
  const [, best] = Trip.candidates([[0, 110, 3700], [110, 0, 3500], [3700, 3500, 0]], stops, {
    date, mode: "walk", departure: "09:00", targetEnd: "19:00",
  });
  assert.equal(best[0], 2);
});

test("verified travel can choose a more balanced plan and includes the hotel in both directions", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const [hotel, a, b, c] = ["hotel", "a", "b", "c"].map(id => ({ id, title: id, place: true }));
  const date = "2026-11-27", next = "2026-11-28";
  const concentrated = [{ date, stops: [a, c] }, { date: next, stops: [b] }];
  const balanced = [{ date, stops: [a, b] }, { date: next, stops: [c] }];
  const options = { lodging: hotel, date, departure: "09:00", targetEnd: "19:00" };
  const trips = new Map([
    ["hotel/a", 75], ["a/c", 150], ["c/hotel", 90], ["hotel/b", 15], ["b/hotel", 15],
    ["a/b", 115], ["hotel/c", 60],
  ]);
  const read = (from, to) => trips.get(from.id + "/" + to.id);
  const preferred = Trip.confirmDays([concentrated, balanced], options, read);
  assert.equal(preferred.groups, balanced);
  assert.equal(preferred.checked, true);
  const replacements = Trip.balanceOptions(concentrated, options, read, () => 45);
  assert(replacements.some(plan => plan[0].stops.includes(c) && plan[1].stops.includes(a)));
  assert.equal(Trip.balanceOptions(concentrated, { ...options, keepOrder: true }, read, () => 45).length, 0);
  trips.delete("c/hotel");
  const fallback = Trip.confirmDays([concentrated, balanced], options, read);
  assert.equal(fallback.groups, concentrated);
  assert.equal(fallback.checked, false);
});

test("scans the complete sentence for private addresses, coordinates, contact details, and keys", () => {
  const neutral = "很想看看公开活动和展览".repeat(9);
  for (const privatePart of [
    "，家住红星路四十号",
    "，还有红星街 108 号",
    "，5单元的",
    "，输入 116.4,39.9",
    "，输入 116.4 / 39.9",
    "，联系方式",
    "，１３８ ００００ ００００",
    "，138，0000，0000",
    "，A\u200bPI_KEY=local-example",
    "，test@example.invalid",
  ]) {
    const result = parse("去上海博物馆、上海图书馆，" + neutral + privatePart);
    assert.deepEqual(Object.keys(result), ["error"]);
    assert.match(result.error, /私人地址/);
    assert(!result.error.includes(privatePart));
  }
});

test("manual edits use the same checks for street door numbers and unit numbers", () => {
  const { publicQuery } = runtime.window.RoamMapLanguage;
  assert.equal(publicQuery(" 上海书城附近的漫画书店 "), "上海书城附近的漫画书店");
  assert.equal(publicQuery("青藤路 123 号"), "");
  assert.equal(publicQuery("青藤街十七号"), "");
  assert.equal(publicQuery("6单元的花园"), "");
  assert.equal(publicQuery("公开场馆".repeat(24)), "");
});

test("colloquial ordered visit resolves a city, a university, a district and a street", () => {
  assert.deepEqual(parse("想先去武汉大学，然后去光谷，然后参观武汉其他地方比如江汉路啥的", {
    city: "all", cities: ["武汉市", "成都市"],
  }), { city: "武汉市", date: "", mode: "walk", intent: "route", targets: ["武汉大学", "光谷", "江汉路"] });
  assert.deepEqual(parse("先去成都博物馆，随后去春熙路，最后逛太古里", {
    cities: ["成都市"],
  }).targets, ["成都博物馆", "春熙路", "太古里"]);
});

test("walking street names survive transit and walking route requests", () => {
  const cities = ["武汉市", "上海市"];
  const transit = parse("想先去武汉大学，再去湖北省博物馆，最后去江汉路步行街，坐地铁", { city: "武汉市", cities });
  assert.equal(transit.mode, "transit");
  assert.deepEqual(transit.targets, ["武汉大学", "湖北省博物馆", "江汉路步行街"]);
  const walking = parse("先去南京路步行街，再去上海博物馆，步行", { city: "上海市", cities });
  assert.equal(walking.mode, "walk");
  assert.deepEqual(walking.targets, ["南京路步行街", "上海博物馆"]);
});

test("ordinary directions keep both stops and the requested transport mode", () => {
  const context = { city: "all", cities: ["武汉市", "上海市"] };
  for (const [prompt, mode] of [
    ["从武汉大学去江汉路怎么坐地铁", "transit"],
    ["武汉大学到江汉路步行多久", "walk"],
    ["从武汉大学至江汉路地铁怎么走", "transit"],
  ]) {
    const plan = parse(prompt, context);
    assert.deepEqual(plan, {
      city: "武汉市", date: "", mode, intent: "route", targets: ["武汉大学", "江汉路"],
    });
  }
  assert.match(parse("从武汉大学去上海图书馆怎么坐地铁", context).error, /不同城市/);
  const short = parse("在武汉从光谷到武大步行多久", context);
  assert.deepEqual(short.targets, ["光谷", "武大"]);
  assert.equal(short.mode, "walk");
});

test("appointment and nearby questions return a public lookup action", () => {
  const { answer } = runtime.window.RoamMapLanguage;
  const scope = { city: "all", cities: ["武汉市"], today: "2026-11-27" };
  for (const prompt of ["武汉大学要预约吗", "武汉大学今天开放吗"]) {
    const lookup = answer(prompt, scope).searches[0];
    assert.equal(lookup.name, "武汉大学");
    assert.equal(lookup.city, "武汉市");
    assert.equal(lookup.venueInfo, true);
  }
  const nearby = answer("武汉大学附近有哪些书店", scope).searches[0];
  assert.equal(nearby.name, "武汉大学附近的书店");
});

test("visits prefer public destinations and exact transport is selectable when requested", () => {
  const { orderPlaces, needsPlaceChoice } = runtime.window.RoamMapLanguage;
  const station = { id: "station", venue: "江汉路", poiKind: "transport" };
  const street = { id: "street", venue: "江汉路", poiKind: "street" };
  const walkingStreet = { id: "walking-street", venue: "江汉路步行街", poiKind: "destination" };
  const choices = [station, street, walkingStreet];
  assert.equal(orderPlaces(choices, "江汉路", "route")[0], walkingStreet);
  assert.equal(orderPlaces(choices, "江汉路地铁站", "route")[0], station);
  assert.equal(needsPlaceChoice(street, "江汉路", "route"), true);
  assert.equal(needsPlaceChoice(station, "江汉路地铁站", "route"), false);
  const residence = { id: "residence", venue: "光谷", poiKind: "residential" };
  const shopping = { id: "shopping", venue: "世界城光谷步行街", poiKind: "destination" };
  assert.equal(orderPlaces([residence, shopping], "光谷", "route")[0], shopping);
  const resort = { id: "resort", venue: "北京环球度假区", poiKind: "" };
  const tickets = { id: "tickets", venue: "北京环球度假区-售票处", poiKind: "destination" };
  assert.equal(orderPlaces([tickets, resort], "北京环球度假区", "route")[0], resort);
  assert.equal(needsPlaceChoice(tickets, "北京环球度假区", "route"), true);
  assert.equal(orderPlaces([resort, tickets], "北京环球度假区售票处", "route")[0], tickets);
  assert.equal(needsPlaceChoice(tickets, "北京环球度假区售票处", "route"), false);
});

test("matching venue names require a choice when their public addresses differ", () => {
  const { needsPlaceChoice } = runtime.window.RoamMapLanguage;
  const original = { id: "east", title: "示例图书馆", venue: "示例图书馆", address: "东馆路" };
  const second = { ...original, id: "west", address: "西馆路" };
  const duplicate = { ...original, id: "same-address", address: " 东馆路 " };
  assert.equal(needsPlaceChoice(original, original.title, "route", [original, second]), true);
  assert.equal(needsPlaceChoice(original, original.title, "route", [original, duplicate]), false);
  assert.equal(needsPlaceChoice(original, original.title, "search", [original, { ...second, address: "" }]), false);
  assert.equal(needsPlaceChoice(original, original.title, "search", [original, { ...second, address: "详细地址见百度地图" }]), false);
});

test("map questions use the requested date and work even without a pinned work", () => {
  const { answer } = runtime.window.RoamMapLanguage;
  const scope = { city: "all", cities: ["北京市"], today: "2026-11-27", events: [
    { id: "good", city: "北京市", title: "原神联动", start: "2026-11-20", end: "2026-11-29" },
    { id: "unrelated", city: "北京市", title: "动画展", start: "2026-11-21", end: "2026-11-29" },
    { id: "future", city: "北京市", title: "原神冬季活动", start: "2026-12-10", end: "2026-12-31" },
  ] };
  const events = answer("北京这周末有原神相关活动吗", scope);
  assert.deepEqual(Array.from(events.links, (link) => link.href), ["#/map?event=good"]);
  assert.equal(new URL(events.action.href, "http://example.invalid").hash.includes("q="), true);
  assert.match(answer("这周六几号", scope).title, /11月28日/);
  assert.match(answer("怎么收藏行程", scope).message, /加入行程/);
  assert.equal(answer("北京有哪些好玩的地方", scope).searches.length, 3);
  assert.equal(answer("我家地址是私人地址，最近有什么活动", scope), null);
});

test("answer dated event questions across a range, including days already in progress", () => {
  const { answer } = runtime.window.RoamMapLanguage;
  const scope = { city: "all", cities: ["武汉市", "成都市"], today: "2026-11-30", events: [
    { id: "overlap", city: "武汉市", title: "展映 A", start: "2026-12-04", end: "2026-12-05" },
    { id: "end", city: "武汉市", title: "展映 B", start: "2026-12-07", end: "2026-12-07" },
    { id: "outside", city: "武汉市", title: "展映 C", start: "2026-12-08", end: "2026-12-08" },
    { id: "different-city", city: "成都市", title: "展映 D", start: "2026-12-05", end: "2026-12-05" },
  ] };
  const result = answer("从12月5日到12月7日，武汉有哪些展映？", scope);
  assert.equal(result.title, "武汉市活动");
  assert.match(result.message, /2026-12-05 至 2026-12-07/);
  assert.deepEqual(Array.from(result.links, (link) => link.title), ["展映 A", "展映 B"]);
  assert.doesNotMatch(result.action.href, /[?&]date=/);
  assert.equal(answer("从12月7日到12月5日，武汉有哪些展映？", scope).title, "核对活动日期");
});
