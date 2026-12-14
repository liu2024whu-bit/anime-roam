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
  history: { state: null, replaceState(value) { this.state = value; } },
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

test("both assistants distinguish an event question, an ordered route and a venue-information handoff", () => {
  const scope = { city: "", cities: ["杭州市", "武汉市", "上海市"], today: "2026-12-01", events: [] };
  const { interpret } = runtime.window.RoamMapLanguage;
  assert.match(interpret("杭州这周有什么活动？", scope).reply.action.href, /#\/map\?/);
  assert.deepEqual(Array.from(interpret("武汉市先去湖北省博物馆，再到江汉路步行街，公交地铁", scope).request.targets), ["湖北省博物馆", "江汉路步行街"]);
  const [info] = interpret("上海市刘海粟美术馆需要预约吗？", scope).reply.searches;
  const bridge = runtime.window.RoamGeoDraft;
  assert.equal(bridge.save({ city: info.city, targets: [info.name], mode: "walk", intent: "search", venueInfo: info.venueInfo }), true);
  assert.equal(bridge.take(info.city).venueInfo, true);
});

test("an event question keeps its exact date in the map link even with an empty catalog", () => {
  const { interpret } = runtime.window.RoamMapLanguage;
  const { reply } = interpret("上海12月26日有没有动漫活动？", {
    cities: ["上海市"], events: [], today: "2026-12-03",
  });
  assert.equal(reply.kind, "activities");
  const params = new URLSearchParams(reply.action.href.split("?")[1]);
  assert.equal(params.get("city"), "上海市");
  assert.equal(params.get("date"), "2026-12-26");
});

test("questions about map statistics explain the views and link to the relevant one", () => {
  const { interpret } = runtime.window.RoamMapLanguage;
  const scope = { cities: ["上海市"], today: "2026-12-03" };
  const overview = interpret("地图统计里有哪几种图？", scope).reply;
  assert.match(overview.message, /活动分布.*按月看活动.*逛展路线.*城市分布.*按月看档期.*巡回顺序/);
  assert.equal(overview.action.href, "#/map?atlas=static");
  const route = interpret("巡回顺序里的箭头是什么意思？", scope).reply;
  assert.match(route.message, /下一站/);
  assert.equal(route.action.href, "#/map?atlas=flow&dataset=tours");
  const monthly = interpret("怎么按月看活动？", scope).reply;
  assert.equal(monthly.action.href, "#/map?atlas=dynamic");
  assert.match(monthly.message, /折线和地图会一起换月/);
  const tourMonth = interpret("上海的巡展按月看档期怎么打开？", scope).reply;
  const filters = new URLSearchParams(tourMonth.action.href.split("?")[1]);
  assert.equal(filters.get("atlas"), "dynamic");
  assert.equal(filters.get("tourCity"), "上海");
  const evidence = interpret("地图统计的数据从哪里来？", scope).reply;
  assert.match(evidence.message, /公开票务、场馆排期和活动公告/);
});

test("map operation questions describe the control or download that they ask for", () => {
  const { interpret } = runtime.window.RoamMapLanguage;
  const scope = { cities: ["上海市", "成都市"], today: "2026-12-06" };
  const explain = (question) => interpret(question, scope).reply;
  assert.match(explain("怎么调整地图侧栏宽度？").message, /分隔线.*左右方向键/);
  const trip = explain("排好的行程怎么下载？");
  assert.equal(trip.action.href, "#/map?trip=1");
  assert.match(trip.message, /下载行程.*时间表/);
  assert.match(explain("活动怎么收藏？").message, /只收藏.*想去的地方/);

  for (const [question, mode, dataset, label] of [
    ["成都的地图统计能导出吗？", "static", null, "明细与来源"],
    ["下载成都按月看的活动统计图表", "dynamic", null, "明细与来源"],
    ["成都的逛展路线图怎么导出？", "flow", null, "站点与路段"],
    ["成都巡回顺序的档期怎么下载？", "flow", "tours", "档期、出处和下载"],
  ]) {
    const reply = explain(question);
    const params = new URLSearchParams(reply.action.href.split("?")[1]);
    assert.deepEqual([params.get("atlas"), params.get("dataset"), params.get("city")], [mode, dataset, "成都市"]);
    assert.ok(reply.message.includes(label));
  }
});

test("map operation help requires an operation on this site", () => {
  const { interpret } = runtime.window.RoamMapLanguage;
  const scope = { city: "上海市", cities: ["上海市"], today: "2026-12-06" };
  for (const question of ["怎么更新手机系统？", "怎么返回手机桌面？", "番茄炒蛋怎么做？"]) {
    const result = interpret(question, scope);
    assert.equal(result.reply, undefined);
    assert.match(result.request.error, /地图助手可以查活动、找公开场馆/);
  }
  assert.equal(interpret("怎么更新活动列表？", scope).reply.title, "更新活动");
  assert.equal(interpret("如何从活动详情返回列表？", scope).reply.title, "返回活动列表");
});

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

test("the receiving map entry restores a cleaned itinerary after Back and Forward", () => {
  const bridge = runtime.window.RoamGeoDraft;
  const draft = parse("周六想去上海世博展览馆和上海图书馆，步行");
  const source = { from: "#/tools", steps: 1 };
  runtime.history.state = { roamReturn: source };
  try {
    assert.equal(bridge.save({ ...draft, departure: "10:15", targetEnd: "17:20", text: "private text" }), true);
    assert.equal(bridge.resumeMap("上海市", true).departure, "10:15");
    assert.equal(storage.has("roam.geo-draft"), false);
    assert.equal(runtime.history.state.roamReturn, source);
    assert.doesNotMatch(JSON.stringify(runtime.history.state), /private text/);
    assert.deepEqual(Array.from(bridge.resumeMap("上海市", false).targets), ["上海世博展览馆", "上海图书馆"]);
    assert.equal(bridge.resumeMap("北京市", false), null);
    bridge.clearMapDraft();
    assert.equal(bridge.resumeMap("上海市", false), null);
    assert.equal(runtime.history.state.roamReturn, source);
  } finally {
    runtime.history.state = null;
  }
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

test("routes keep each public place when followed by a reason for visiting", () => {
  const events = [{ city: "重庆市", venue: "重百·造梦场", title: "罗小黑战记「晚安喵」门店开售" }];
  assert.deepEqual(parse("12月5日在重庆，先去重百·造梦场看看晚安喵，再步行去北仓文创街区。", { events }), {
    city: "重庆市", date: "2026-12-05", mode: "walk", intent: "route",
    targets: ["重百·造梦场", "北仓文创街区"],
  });
  assert.deepEqual(parse("在苏州，先去吴文化博物馆看看青铜器，再去盘门景区拍照，怎么走？"), {
    city: "苏州市", date: "", mode: "walk", intent: "route",
    targets: ["吴文化博物馆", "盘门景区"],
  });
});

test("routes retain an activity's published short name after a visit verb", () => {
  const event = { city: "广州市", workTitle: "时光代理人", venue: "北京路天河城B区", type: "原画展",
    title: "《时光代理人》五周年 · 时序回响原画展（广州站）", keywords: ["时序回响", "五周年", "时光代理人", "文化巡游"] };
  const result = parse("广州，2026年12月17日至12月18日，公交地铁。先参观广东省博物馆，再去广州图书馆，接着看时序回响，最后去南越王博物院（王宫展区）。", { events: [event] });
  assert.deepEqual(result, {
    city: "广州市", date: "2026-12-17", mode: "transit", intent: "route", days: 2, keepOrder: true,
    targets: ["广东省博物馆", "广州图书馆", "时序回响", "南越王博物院(王宫展区)"],
  });
  const { explicitActivityStop } = runtime.window.RoamMapLanguage;
  assert.equal(explicitActivityStop("时序回响", event), true);
  for (const query of ["五周年", "时光代理人", "文化巡游", "北京路天河城B区"])
    assert.ok(!explicitActivityStop(query, event));
});

test("nearby categories keep the place anchor inside a search query", () => {
  assert.deepEqual(parse("找上海书城附近的漫画书店"), {
    city: "上海市", date: "", mode: "walk", intent: "search",
    targets: ["上海书城附近的漫画书店"],
  });
});

test("nearby searches keep distinct campuses for a generic name and use a named branch when it matches exactly", () => {
  const { nearbyCenters, needsPlaceChoice } = runtime.window.RoamMapLanguage;
  const place = (id, title, lng, address, poiKind = "destination") => ({ id, title, address, poiKind, lng, lat: 30 });
  const main = place("main", "山海大学(东校区)", 110.1, "校区东侧");
  const west = place("west", "山海大学(西校区)", 110.13, "校区西侧");
  const gate = place("gate", "山海大学(东校区)-西门", 110.11, "西门");
  const classroom = place("building", "山海大学(东校区)-教学楼", 110.11, "教学楼");
  const results = [gate, classroom, main, west];
  const general = nearbyCenters(results, "山海大学");
  assert.ok(general.some(item => item.id === main.id) && general.some(item => item.id === west.id));
  assert.equal(needsPlaceChoice(main, "山海大学", "route", general), true);
  const named = nearbyCenters(results, "山海大学东校区");
  assert.deepEqual(Array.from(named, item => item.id), ["main"]);

  const sameName = place("duplicate", main.title, 110.18, "另一处公开地址");
  const duplicates = nearbyCenters([...results, sameName], "山海大学东校区");
  assert.equal(duplicates.length, 2);
  assert.equal(needsPlaceChoice(main, "山海大学东校区", "route", duplicates), true);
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

test("spoken daily hours and clock ranges carry through to the itinerary handoff", () => {
  const scope = { cities: ["武汉市", "杭州市"], city: "all", today: "2026-12-01" };
  for (const [hours, expected] of [
    ["上午九点半出发，下午五点前结束", ["09:30", "17:00"]],
    ["早上八点一刻到中午十二点", ["08:15", "12:00"]],
    ["13:05–18:45", ["13:05", "18:45"]],
    ["下午两点二十分开始，傍晚六点三刻返回", ["14:20", "18:45"]],
  ]) {
    const result = parse("武汉市，明天" + hours + "，先去武汉大学，再去江汉路步行街", scope);
    const draft = runtime.window.RoamGeoDraft.clean(result);
    assert.deepEqual(Array.from(draft.targets), ["武汉大学", "江汉路步行街"]);
    assert.deepEqual([draft.date, draft.departure, draft.targetEnd], ["2026-12-02", ...expected]);
  }
  assert.match(parse("武汉市25点出发，去武汉大学、江汉路步行街", scope).error, /时间/);
  assert.match(parse("武汉市17:00–09:30，去武汉大学、江汉路步行街", scope).error, /时间/);
});

test("abbreviated end dates are resolved relative to the trip and never enter a place query", () => {
  const scope = { city: "杭州市", today: "2026-12-01" };
  for (const [range, date, count] of [
    ["12月5日至7日", "2026-12-05", 3],
    ["12月30日到2号", "2026-12-30", 4],
    ["下周五至周日", "2026-12-11", 3],
  ]) {
    const plan = parse("杭州，" + range + "去浙江省博物馆、西湖博物馆", scope);
    assert.deepEqual([plan.date, plan.days, plan.targets], [date, count, ["浙江省博物馆", "西湖博物馆"]]);
  }
  assert.match(parse("杭州，12月5日至32日去西湖博物馆", scope).error, /日期/);
  const reply = runtime.window.RoamMapLanguage.answer("杭州市12月5日至7日有哪些活动？", scope);
  assert.match(reply.message, /12月5日至7日/);
});

test("night-time travel wording keeps the start date and sends the next-day deadline to the map", () => {
  const scope = { cities: ["南京市"], city: "南京市", today: "2026-12-06" };
  for (const hours of [
    "晚上八点出发，次日凌晨一点结束",
    "20:00到第二天 01:00",
    "晚上八点出发，凌晨一点返回",
  ]) {
    const parsed = parse("12月31日南京市先去南京国际博览中心，再看动画视听音乐会，步行，" + hours, scope);
    const draft = runtime.window.RoamGeoDraft.clean(parsed);
    assert.deepEqual(Array.from(draft.targets), ["南京国际博览中心", "动画视听音乐会"]);
    assert.deepEqual([draft.date, draft.days, draft.departure, draft.targetEnd, draft.overnight],
      ["2026-12-31", 1, "20:00", "01:00", true]);
  }
});

test("a cached venue in another city cannot steer a same-name lookup out of the requested city", () => {
  const events = [{ city: "上海市", venue: "上海工人文化宫" }];
  const scope = { city: "杭州市", events };
  for (const text of ["去工人文化宫", "去杭州市的工人文化宫"]) {
    const plan = parse(text, scope);
    assert.deepEqual([plan.city, plan.targets], ["杭州市", ["工人文化宫"]]);
  }
  assert.equal(parse("去上海工人文化宫", scope).city, "上海市");
  assert.match(parse("先去上海工人文化宫，再去杭州西湖博物馆", scope).error, /不同城市/);
});

test("only recognized public targets reach map-state's safety validation", () => {
  calls.length = 0;
  assert.equal(parse("去上海图书馆").targets[0], "上海图书馆");
  assert.deepEqual(calls, ["上海图书馆"]);
  assert.match(parse("周六出去玩，想找几个有意思的地方").error, /活动名、场馆名/);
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

test("a short landmark and a named performance form separate route stops", () => {
  const plan = parse("12月6日在北京市，住北京饭店，去正阳门和动画视听音乐会，步行，上午十点出发，晚上七点结束。",
    { cities: ["北京市"], today: "2026-12-03" });
  assert.deepEqual(plan.targets, ["北京饭店", "正阳门", "动画视听音乐会"]);
  assert.deepEqual([plan.intent, plan.date, plan.lodging, plan.departure], ["route", "2026-12-06", "北京饭店", "10:00"]);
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

test("a missed screening warns even without a known closing time, while a gallery stays flexible", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const day = { date: "2026-12-05", departure: "13:00", targetEnd: "18:00" };
  const film = { id: "film", title: "动画短片展映", startTime: "2026-12-05 12:40" };
  const gallery = { ...film, title: "绘本展览" };
  const shop = { id: "shop", place: true, title: "书店" };
  const rows = Trip.timeline(day, [film], []).rows;
  assert.equal(rows.length, 1);
  assert.match(rows[0].warning, /晚于开场 20 分钟/);
  assert.equal(Trip.timeline(day, [gallery], []).rows.at(-1).warning, "");
  const missing = Trip.timeline(day, [shop, film], [null]).rows.at(-1);
  assert.equal(missing.time, null);
  assert.equal(missing.appointment, "开场 12:40");
  const routes = [[shop, film], [film, shop]].map((stops) => [{ date: day.date, stops }]);
  const { groups } = Trip.confirmDays(routes, { ...day, mode: "walk", departure: "12:10" }, () => 10);
  assert.equal(groups[0].stops[0].id, "film");
});

test("only the chosen day's opening times constrain the road itinerary", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const event = {
    id: "performance", title: "动画音乐会", start: "2026-12-05", end: "2026-12-06",
    venueSchedule: { sessionTimes: ["2026-12-05 19:30:00", "2026-12-06 14:00:00", "2026-12-06 16:00:00"] },
  };
  const row = (date, departure) => Trip.timeline({ date, departure }, [event], []).rows.at(-1);
  assert.equal(Trip.clock(row("2026-12-05", "11:00").time), "19:30");
  assert.equal(row("2026-12-06", "13:00").appointment, "开场 14:00");
  assert.equal(row("2026-12-06", "14:10").appointment, "开场 16:00");
  assert.match(row("2026-12-06", "16:05").warning, /晚于开场 5 分钟/);
  const pending = Trip.timeline({ date: "2026-12-06" }, [{ ...event, venueSchedule: null }], []).rows[0];
  assert.equal(pending.warning, "开场时间待核对");
});

test("an exhibit date range without hours labels its visit time as an estimate", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const exhibition = { id: "exhibition", type: "原画展", start: "2026-12-18", end: "2027-02-21" };
  const day = { date: "2026-12-18", departure: "09:00" };
  const row = (record) => Trip.timeline(day, [record], []).rows[0];
  const estimated = row(exhibition);
  assert.equal(Trip.clock(estimated.time), "09:00");
  assert.equal(estimated.visitNote, "预计到访，开放时间待核对");
  assert.equal(estimated.appointment, "");
  assert.equal(estimated.warning, "");
  const withHours = row({ ...exhibition, startTime: "2026-12-18 11:00:00" });
  assert.equal(Trip.clock(withHours.time), "11:00");
  assert.equal(withHours.visitNote, "");
  assert.equal(row({ id: "library", place: true }).visitNote, "");
});

test("a night-time opening can run into the new year and stays within a next-day deadline", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const event = { id: "film", title: "跨年短片展映", start: "2026-12-31", end: "2026-12-31",
    venueSchedule: { sessionTimes: ["2026-12-31 22:20:00"] } };
  const settings = { date: "2026-12-31", departure: "20:00", targetEnd: "01:00", overnight: true };
  assert.equal(Trip.validHours(settings.departure, settings.targetEnd), false);
  assert.equal(Trip.validHours(settings.departure, settings.targetEnd, true), true);
  const result = Trip.timeline(settings, [event], []);
  assert.equal(result.rows[0].appointment, "开场 22:20");
  assert.equal(Trip.clock(result.end), "次日 00:20");
  assert.equal(Trip.clock(result.target), "次日 01:00");
  assert.equal(result.over, 0);
  assert.equal(Trip.timeline({ ...settings, targetEnd: "00:10" }, [event], []).over, 10);
});

test("comparing orders keeps a distinct accommodation origin and an optional return", () => {
  const Trip = runtime.window.RoamMapTripModel;
  const stops = ["theatre", "museum", "shop"].map((id) => ({ id, place: true, title: id }));
  const lodging = { id: "hotel", place: true, title: "住宿" };
  const distances = [[0, 350, 1000, 80], [350, 0, 200, 360], [1000, 200, 0, 1200], [80, 360, 1200, 0]];
  const [original, best] = Trip.candidates(distances, stops, {
    date: "2026-12-05", mode: "walk", lodging, roundTrip: false, stays: { museum: 120 },
  });
  assert.deepEqual(Array.from(original), [0, 1, 2]);
  assert.equal(best.length, stops.length);
  assert.deepEqual(Array.from(Trip.dayRouteStops(stops, lodging, false), ({ id }) => id), ["hotel", "theatre", "museum", "shop"]);
  assert.equal(Trip.dayRouteStops(stops, lodging).at(-1), lodging);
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

test("travel-time questions preview the requested mode and keep the two public destinations", () => {
  const { interpret } = runtime.window.RoamMapLanguage;
  const scope = { city: "all", cities: ["武汉市", "南京市", "上海市"], today: "2026-12-06" };
  for (const [text, mode, targets] of [
    ["南京南站到南京保利大剧院打车要多久啊", "drive", ["南京南站", "南京保利大剧院"]],
    ["武汉大学到江汉路地铁大概多久？", "transit", ["武汉大学", "江汉路"]],
    ["如何从江汉路地铁站到武汉大学坐地铁？", "transit", ["江汉路地铁站", "武汉大学"]],
    ["上海自然博物馆步行到上海博物馆人民广场馆要多久呀？", "walk", ["上海自然博物馆", "上海博物馆人民广场馆"]],
  ]) {
    const { request } = interpret(text, scope);
    assert.equal(request.intent, "route");
    assert.equal(request.routePreview, true);
    assert.equal(request.mode, mode);
    assert.deepEqual(Array.from(request.targets), targets);
  }
  const { request } = interpret("12月31号晚上九点半从南京南站打车到南京保利大剧院要多久", scope);
  assert.equal(request.departure, "21:30");
  assert.equal(runtime.window.RoamGeoDraft.clean(request).routePreview, true);
  assert.equal(interpret("帮我安排南京南站到南京保利大剧院的路线，打车要多久？", scope).request.routePreview, undefined);
  assert.equal(interpret("打车大概多久？", scope).reply.title, "选择出行方式");
});

test("round trips keep one public query per stop and distinguish a two-stop time preview", () => {
  const scope = { city: "all", cities: ["南京市", "武汉市", "杭州市", "上海市"], today: "2026-12-06" };
  for (const [text, city, targets, mode, preview] of [
    ["南京南站到南京保利大剧院打车来回要多久？", "南京市", ["南京南站", "南京保利大剧院"], "drive", true],
    ["从南京南站往返南京保利大剧院，公交地铁", "南京市", ["南京南站", "南京保利大剧院"], "transit"],
    ["往返南京南站和南京保利大剧院，开车", "南京市", ["南京南站", "南京保利大剧院"], "drive"],
    ["南京南站出发到南京保利大剧院，再折返，打车", "南京市", ["南京南站", "南京保利大剧院"], "drive"],
    ["从武汉大学出发，去湖北省博物馆和江汉路步行街，最后原路返回，公交地铁",
      "武汉市", ["武汉大学", "湖北省博物馆", "江汉路步行街"], "transit"],
    ["从武汉大学到江汉路步行街到起点就行。", "武汉市", ["武汉大学", "江汉路步行街"], "walk"],
    ["从杭州东站到西湖文化广场并返回杭州东站。", "杭州市", ["杭州东站", "西湖文化广场"], "walk"],
    ["上海从上海图书馆东馆走到上海博物馆东馆，最后回到原来的出发地点",
      "上海市", ["上海图书馆东馆", "上海博物馆东馆"], "walk"],
  ]) {
    const { request } = runtime.window.RoamMapLanguage.interpret(text, scope);
    assert.deepEqual(Array.from(request.targets || []), targets, text);
    assert.equal(request.city, city, text);
    assert.equal(request.mode, mode, text);
    assert.equal(request.intent, "route", text);
    assert.equal(request.returnToStart, "final", text);
    assert.equal(request.routePreview, preview, text);
  }
  const late = parse("12月31号晚上九点半从南京南站去南京保利大剧院，看完回南京南站", scope);
  assert.deepEqual([late.date, late.departure, late.returnToStart], ["2026-12-31", "21:30", "final"]);
  assert.deepEqual(late.targets, ["南京南站", "南京保利大剧院"]);
  const deadline = parse("上海从上海图书馆到上海博物馆，晚上九点要回到起点", scope);
  assert.equal(deadline.targetEnd, "21:00");
  assert.equal(deadline.returnToStart, "final");
});

test("multi-day routes distinguish a daily return, the final return and an ordinary last stop", () => {
  const scope = { city: "all", cities: ["广州市", "杭州市", "上海市", "武汉市"], today: "2026-12-06" };
  const daily = parse("12月10日到12月11日，在广州每天从广州塔出发，先去广东省博物馆，再去南越王博物院，每晚七点回广州塔", scope);
  assert.deepEqual([daily.date, daily.days, daily.targetEnd, daily.returnToStart], ["2026-12-10", 2, "19:00", "daily"]);
  assert.deepEqual(daily.targets, ["广州塔", "广东省博物馆", "南越王博物院"]);
  const finish = parse("杭州玩两天，从杭州东站出发，住杭州西湖国宾馆，先去浙江省博物馆，最后一天回杭州东站", scope);
  assert.equal(finish.days, 2);
  assert.equal(finish.returnToStart, "final");
  assert.deepEqual(finish.targets, ["杭州东站", "杭州西湖国宾馆", "浙江省博物馆"]);
  assert.equal(finish.lodging, undefined);
  const informal = parse("广州玩两天从广州塔到广东省博物馆和南越王博物院，最后回广州塔", scope);
  assert.deepEqual([informal.days, informal.returnToStart], [2, "final"]);
  assert.deepEqual(informal.targets, ["广州塔", "广东省博物馆", "南越王博物院"]);
  const repeated = parse("广州玩两天从广州塔到广东省博物馆和南越王博物院，每晚七点返回", scope);
  assert.deepEqual([repeated.days, repeated.targetEnd, repeated.returnToStart], [2, "19:00", "daily"]);
  assert.deepEqual(repeated.targets, informal.targets);
  const elsewhere = parse("杭州，从西湖文化广场到浙江图书馆，最后返回杭州东站", scope);
  assert.deepEqual(elsewhere.targets, ["西湖文化广场", "浙江图书馆", "杭州东站"]);
  assert.equal(elsewhere.returnToStart, undefined);
  const otherBranch = parse("上海从上海图书馆东馆到上海自然博物馆，最后回到上海图书馆", scope);
  assert.deepEqual(otherBranch.targets, ["上海图书馆东馆", "上海自然博物馆", "上海图书馆"]);
  assert.equal(otherBranch.returnToStart, undefined);
  assert.match(parse("从杭州东站到浙江图书馆，再回到武汉大学", scope).error, /不同城市/);
  assert.match(parse("从武汉大学去江汉路步行街，最后回广州塔", scope).error, /不同城市/);
});

test("an end time, a refusal to return and site help are not requests to loop", () => {
  const scope = { city: "all", cities: ["武汉市", "上海市"], today: "2026-12-06" };
  const { interpret } = runtime.window.RoamMapLanguage;
  for (const text of [
    "从武汉大学到江汉路步行街，不必每天回起点",
    "从武汉大学到江汉路步行街，不回到出发点",
    "从武汉大学到江汉路步行街，最后不要回到广州塔",
    "从武汉大学到江汉路步行街，晚上六点返回",
  ]) {
    const request = interpret(text, { ...scope, cities: [...scope.cities, "广州市"] }).request;
    assert.deepEqual(Array.from(request.targets), ["武汉大学", "江汉路步行街"], text);
    assert.equal(request.returnToStart, undefined, text);
  }
  assert.equal(interpret("如何从活动详情返回列表？", scope).reply.title, "返回活动列表");
  assert.equal(interpret("这周上海有没有《回到未来》的展映活动？", scope).reply.kind, "activities");
  assert.equal(interpret("上海图书馆东馆附近有没有咖啡馆？", scope).reply.searches[0].nearby, "咖啡馆");
});

test("the independent tool's draft preserves the return intent and the original first stop through history", () => {
  const bridge = runtime.window.RoamGeoDraft;
  const scope = { city: "all", cities: ["南京市", "广州市"], today: "2026-12-06" };
  const { request } = runtime.window.RoamMapLanguage.interpret("南京南站到南京保利大剧院打车往返多久？", scope);
  const previousState = runtime.history.state;
  try {
    runtime.history.state = null;
    assert.match(bridge.stageMap(request), /assistant=1.*geo=1/);
    assert.equal(bridge.resumeMap("南京市", true).returnToStart, "final");
    assert.equal(bridge.resumeMap("南京市", false).routePreview, true);
    assert.equal(bridge.resumeMap("南京市", false).targets[0], "南京南站");
    const daily = parse("广州两天，从广州塔到广东省博物馆，每天回到起点", scope);
    assert.equal(bridge.clean(daily).returnToStart, "daily");
    assert.equal(bridge.clean({ ...daily, returnToStart: "anywhere" }).returnToStart, undefined);
    assert.equal(bridge.clean({ ...daily, targets: [daily.targets[0]] }).returnToStart, undefined);
  } finally { runtime.history.state = previousState; }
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
  for (const [prompt, name, nearby, city] of [
    ["武汉大学附近有哪些书店", "武汉大学", "书店", "武汉市"],
    ["上海图书馆东馆周边找咖啡馆？", "上海图书馆东馆", "咖啡馆", "上海市"],
    ["武汉大学文理学部附近的便利店", "武汉大学文理学部", "便利店", "武汉市"],
  ]) {
    const lookup = answer(prompt, { ...scope, cities: [...scope.cities, "上海市"] }).searches[0];
    assert.deepEqual([lookup.name, lookup.nearby, lookup.city], [name, nearby, city]);
  }
  assert.equal(answer("武汉大学附近有哪些书店？我的手机号12345678901", scope), null);
});

test("a route can include a shop near an explicitly named campus or venue", () => {
  const campus = parse("在武汉先去湖北省博物馆，再去武汉大学文理学部附近的书店，步行怎么走？", { city: "武汉市" });
  assert.deepEqual(campus.targets, ["湖北省博物馆", "武汉大学文理学部附近的书店"]);
  assert.equal(campus.mode, "walk");
  const library = parse("在上海先去上海博物馆，再去上海图书馆东馆周边的咖啡馆，坐地铁", { city: "上海市" });
  assert.deepEqual(library.targets, ["上海博物馆", "上海图书馆东馆周边的咖啡馆"]);
  assert.equal(library.mode, "transit");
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

test("a full administrative address does not duplicate the same nearby venue", () => {
  const { orderPlaces, needsPlaceChoice } = runtime.window.RoamMapLanguage;
  const title = "示例艺术馆";
  const short = { id: "short", city: "武汉市", title, venue: title, address: "文化路619号", lng: 114.22, lat: 30.51 };
  const full = { ...short, id: "full", address: "湖北省武汉市汉阳区文化路619号", lng: 114.2201 };
  assert.deepEqual(Array.from(orderPlaces([short, full], title, "route")), [full]);
  assert.equal(needsPlaceChoice(short, title, "route", [short, full]), false);
  const branch = { ...full, id: "branch", lng: 114.252 };
  const otherStreet = { ...full, id: "street", address: "武汉市青山区新文化路619号" };
  assert.equal(needsPlaceChoice(short, title, "route", [short, branch]), true);
  assert.equal(needsPlaceChoice(short, title, "route", [short, otherStreet]), true);
});

test("a request for the exhibition center keeps its numbered halls as alternatives", () => {
  const { orderPlaces, needsPlaceChoice } = runtime.window.RoamMapLanguage;
  const title = "示例国际博览中心";
  const venue = { id: "center", title, venue: title, poiKind: "destination", lng: 114.25, lat: 30.51 };
  const hallName = title + "-A馆";
  const hall = { ...venue, id: "hall", title: hallName, venue: hallName, lng: 114.264 };
  assert.equal(orderPlaces([hall, venue], title, "route")[0], venue);
  assert.equal(needsPlaceChoice(venue, title, "route", [venue, hall]), false);
  assert.equal(needsPlaceChoice(hall, title, "route"), true);
  assert.equal(orderPlaces([venue, hall], hallName, "route")[0], hall);
  assert.equal(needsPlaceChoice(hall, hallName, "route", [venue, hall]), false);
});

test("relevance keeps public names and short campus names without accepting loosely related results", () => {
  const { matchesPlace } = runtime.window.RoamMapLanguage;
  assert.equal(matchesPlace({ title: "T9电研社(武汉分社)" }, "火星茶翅研究馆"), false);
  assert.equal(matchesPlace({ title: "武汉大学(文理学部)" }, " 武汉大学（文理学部）"), true);
  assert.equal(matchesPlace({ title: "武汉大学(工学部)" }, "武大"), true);
  assert.equal(matchesPlace({ title: "武汉科技大学" }, "武大"), false);
  assert.equal(matchesPlace({ title: "福州路上海书城" }, "书城"), true);
  assert.equal(matchesPlace({ title: "江汉路步行街" }, "江汉路"), true);
  assert.equal(matchesPlace({ title: "江汉路", poiKind: "transport" }, "江汉路地铁站"), true);
  assert.equal(matchesPlace({ title: "江汉路步行街", poiKind: "destination" }, "江汉路地铁站"), false);
});

test("a short station name can match the provider's explicit transit name or exit", () => {
  const { matchesPlace } = runtime.window.RoamMapLanguage;
  assert.equal(matchesPlace({ title: "江汉路", poiKind: "transport" }, "江汉路站"), true);
  assert.equal(matchesPlace({ title: "江汉路地铁站-J口", poiKind: "transport" }, "江汉路站"), true);
  assert.equal(matchesPlace({ title: "光谷广场地铁站", poiKind: "transport" }, "光谷广场站"), true);
  assert.equal(matchesPlace({ title: "江汉路", poiKind: "street" }, "江汉路站"), false);
  assert.equal(matchesPlace({ title: "北京西站", poiKind: "transport" }, "北京站"), false);
});

test("subway lookup tries one public name variant without rewriting rail and bus destinations", () => {
  const { subwayLookupAlias } = runtime.window.RoamMapLanguage;
  assert.equal(subwayLookupAlias("光谷广场站"), "光谷广场地铁站");
  assert.equal(subwayLookupAlias("江汉路地铁站"), "江汉路站");
  assert.equal(subwayLookupAlias("人民广场轻轨站"), "人民广场站");
  assert.equal(subwayLookupAlias("北京西站地铁站"), "北京西站");
  for (const name of ["武汉站", "北京西站", "上海虹桥站", "客运中心站", "光谷广场公交站", "黄鹤楼", "我家附近地铁站"])
    assert.equal(subwayLookupAlias(name), "");
});

test("a station variant needs the same provider city, name, and verified stop type", () => {
  const { matchesStation } = runtime.window.RoamMapLanguage;
  const station = { title: "光谷广场", stationKind: "subway", providerCity: "武汉市" };
  const accepts = (place, name = "光谷广场站", options) => matchesStation(place, name, "武汉", options);
  assert.equal(accepts(station), true);
  assert.equal(accepts({ ...station, title: "光谷广场地铁站" }, "光谷广场地铁站"), true);
  assert.equal(accepts({ ...station, title: "光谷广场地铁站-C口" }), false);
  assert.equal(accepts({ ...station, title: "民族大道光谷广场" }), false);
  assert.equal(accepts({ ...station, providerCity: "上海市" }), false);
  assert.equal(accepts({ ...station, providerCity: "" }), false);
  assert.equal(accepts({ ...station, stationKind: "" }), false);
  assert.equal(accepts({ ...station, title: "光谷广场站", stationKind: "bus" }), true);
  assert.equal(accepts({ ...station, title: "光谷广场站", stationKind: "bus" }, "光谷广场站", { subwayOnly: true }), false);
  assert.equal(accepts({ ...station, title: "光谷广场地铁站", stationKind: "bus" }, "光谷广场地铁站"), false);
  assert.equal(matchesStation({ title: "北京西站", stationKind: "subway", providerCity: "北京市" },
    "北京西站地铁站", "北京市", { subwayOnly: true }), true);
});

test("场馆和同名地铁站优先识别场馆，同名异址的分馆仍需选择", () => {
  const { needsPlaceChoice } = runtime.window.RoamMapLanguage;
  const venue = { id: "main", title: "城市科技馆", venue: "城市科技馆", address: "展览路1号", poiKind: "destination" };
  const station = { ...venue, id: "station", address: "地铁3号线", poiKind: "transport" };
  const branch = { ...venue, id: "branch", address: "长江路9号" };
  assert.equal(needsPlaceChoice(venue, venue.title, "route", [venue, station]), false);
  assert.equal(needsPlaceChoice(venue, venue.title, "route", [venue, station, branch]), true);
  assert.equal(needsPlaceChoice(station, venue.title, "route", [station, venue]), true);
});

test("separate campuses and nearby aliases behave differently when choosing a route stop", () => {
  const { needsPlaceChoice, orderPlaces } = runtime.window.RoamMapLanguage;
  const destination = (id, title, lng) => ({ id, venue: title, title, poiKind: "destination", lng, lat: 25 });
  const central = destination("central", "山海大学(中心校区)", 100);
  const west = destination("west", "山海大学(西校区)", 100.02);
  const gate = destination("gate", "山海大学(中心校区)东门", 100.03);
  assert.equal(needsPlaceChoice(central, "山海大学", "route", [central, west, gate]), true);
  assert.equal(needsPlaceChoice(central, "山海大学(中心校区)", "route", [central, west, gate]), false);
  const market = destination("market", "新城步行街", 100);
  const alias = destination("alias", "新城步行商业街", 100.001);
  assert.equal(needsPlaceChoice(market, "新城街", "route", [market, alias]), false);
  assert.equal(needsPlaceChoice(market, "新城", "route", [market, alias]), false);
  const plaza = destination("plaza", "新城广场", 100.03);
  assert.equal(needsPlaceChoice(market, "新城", "route", [market, alias, plaza]), true);
  assert.equal(needsPlaceChoice(market, "新城", "search", [market, plaza]), false);
  const station = { ...plaza, id: "station", poiKind: "transport" };
  const choices = orderPlaces([station, market], "新城", "route");
  assert.equal(choices[0], market);
  assert.equal(needsPlaceChoice(market, "新城", "route", choices), false);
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
  assert.match(result.message, /12月5日至7日/);
  assert.deepEqual(Array.from(result.links, (link) => link.title), ["展映 A", "展映 B"]);
  assert.doesNotMatch(result.action.href, /[?&]date=/);
  const map = runtime.window.RoamMapState;
  const params = new URLSearchParams(result.action.href.split("?")[1]);
  const filters = map.parse(params, scope);
  assert.equal(filters.date, "2026-12-05");
  assert.equal(filters.endDate, "2026-12-07");
  assert.deepEqual(scope.events.filter(event => map.matches(event, filters, () => true)).map(event => event.id), ["overlap", "end"]);
  for (const href of [map.format(filters, scope), map.statsHref(filters)]) {
    const restored = map.parse(new URLSearchParams(href.split("?")[1]), scope);
    assert.equal(restored.date, filters.date);
    assert.equal(restored.endDate, filters.endDate);
  }
  const reversed = map.parse(new URLSearchParams("fromDate=2026-12-07&toDate=2026-12-05"), scope);
  assert.equal(reversed.date, "");
  assert.equal(reversed.endDate, "");
  assert.equal(answer("从12月7日到12月5日，武汉有哪些展映？", scope).title, "核对活动日期");
});

test("activity previews rank new, documented openings ahead of older events on the first day", () => {
  const { answer } = runtime.window.RoamMapLanguage;
  const record = { city: "上海市", start: "2026-12-26", end: "2026-12-27" };
  const older = { ...record, id: "older", title: "持续展览", start: "2026-11-01" };
  const current = { ...record, id: "confirmed", title: "场馆已确认的展会", venueSchedule: { hall: "1 号馆" } };
  const reply = answer("上海12月26日到27日有哪些活动？", { today: "2026-12-03", events: [
    older, { ...record, id: "same-day", title: "同日活动" }, current,
    { ...record, id: "next-day", title: "第二天开场的活动", start: "2026-12-27" },
  ] });
  assert.deepEqual(Array.from(reply.links, row => row.title), [current.title, "同日活动", older.title]);
  assert.match(reply.message, /4 场/);
});
