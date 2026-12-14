const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const runtime = vm.createContext({
  window: {
    Roam: { contentWorks: [{ id: "linkclick", title: "时光代理人" }] },
  },
  fetch() { throw new Error("Search matching must stay local"); },
});
for (const file of ["map-state.js", "activity-lookup.js", "map-language.js", "map-search.js", "map-work-results.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "js", file), "utf8"), runtime);
}
const source = JSON.parse(fs.readFileSync(path.join(root, "data/activity-candidates.json"), "utf8"));
const musical = source.items.find((item) => item.id === "bilibili-show-1006203");
const guangzhouMusical = {
  id: musical.id, title: musical.title, city: musical.city, work: musical.work,
  venue: musical.venue, address: musical.address, type: musical.category,
};
const shanghaiPopUp = {
  id: "fixture-shanghai", title: "时光代理人主题快闪", city: "上海市",
  work: "linkclick", type: "主题快闪", venue: "上海大世界",
};
const unrelated = {
  id: "fixture-unrelated", title: "海底世界音乐剧", city: "广州市",
  type: "音乐剧", venue: "海洋馆",
};
const corpus = [unrelated, shanghaiPopUp, guangzhouMusical];
const search = (query, overrides = {}) =>
  runtime.window.RoamMapSearch.prepare(query, {
    city: "上海市", cities: ["广州市", "北京市"], works: ["linkclick"], ...overrides,
  });
const hits = (query, events = corpus) => {
  const { rank } = search(query);
  return events.filter((event) => Number.isFinite(rank(event))).sort((a, b) => rank(a) - rank(b));
};

test("find the cached Guangzhou musical from the screenshot's full wording", () => {
  for (const phrase of ["时光代理人相关", "想找《时光代理人》相关的活动", "时光代理人的相关活动有哪些？", "有没有时光代理人的活动"]) {
    assert(hits(phrase).includes(guangzhouMusical), phrase);
    assert(!hits(phrase).includes(unrelated), phrase);
    assert.equal(search(phrase).venueQuery, "时光代理人", phrase);
  }
  assert.equal(search(musical.title).rank(guangzhouMusical), 0);
});

test("combine meaningful keywords in different order, punctuation, and joined Chinese words", () => {
  for (const phrase of ["时光代理人 音乐剧", "《时光代理人》·音乐剧", "时光代理人音乐剧", "音乐剧　时光代理人", "时光代理人相关的音乐剧", "想看时光代理人的音乐剧", "时光代理人 的 音乐剧"]) {
    assert.deepEqual(hits(phrase), [guangzhouMusical], phrase);
  }
  assert.deepEqual(hits("时光代理人，海洋馆"), []);
});

test("recognize city phrases without splitting lookalike titles or proper venue names", () => {
  const query = search("帮我找广州市的《时光代理人》");
  assert.equal(query.requestedCity, "广州市");
  assert(Number.isFinite(query.rank(guangzhouMusical)));
  assert(Number.isFinite(query.rank({ ...guangzhouMusical, city: "广州" })));
  assert.equal(query.rank(shanghaiPopUp), Infinity);
  assert.equal(search("广州时光代理人").requestedCity, "广州市");
  assert.deepEqual(hits("广州市"), [unrelated, guangzhouMusical]);
  assert.equal(search("北京爱情故事").requestedCity, "");
  assert.equal(search("找上海图书馆（东馆）").venueQuery, "上海图书馆(东馆)");
  assert.equal(search("找上海图书馆相关").requestedCity, "上海市");
  assert.equal(search("广州 音乐剧《时光代理人》").venueQuery, "音乐剧时光代理人");
  assert.equal(search("想找广州的珠影壹号新空间").venueQuery, musical.venue);
  assert(Number.isFinite(search(musical.venue).rank(guangzhouMusical)));
});

test("order exact title, title mention, work, and public venue matches", () => {
  const query = search("时光代理人");
  const exact = { title: "时光代理人" };
  const byWork = { title: "主题沉浸体验", work: "linkclick" };
  const byVenue = { title: "摄影讲座", venue: "时光代理人" };
  assert(query.rank(exact) < query.rank(guangzhouMusical));
  assert(query.rank(guangzhouMusical) < query.rank(byWork));
  assert(query.rank(byWork) < query.rank(byVenue));
  const english = search("ＬＩＮＫ　ＣＬＩＣＫ", {
    works: [{ id: "linkclick", title: "时光代理人", aliases: ["LINK CLICK"] }],
  });
  assert(Number.isFinite(english.rank(guangzhouMusical)));
});

test("offer deduplicated, source record titles and venues for related misses only", () => {
  const query = search("时光代理人，科学体验馆");
  assert.equal(query.rank(guangzhouMusical), Infinity);
  const suggestions = Array.from(query.suggestions([...corpus, guangzhouMusical], 4));
  assert(suggestions.includes(guangzhouMusical.title));
  assert(suggestions.every((value) => corpus.some(({ title, venue }) => value === title || value === venue)));
  assert.equal(new Set(suggestions).size, suggestions.length);
  assert.equal(search("不存在的星尘角").suggestions(corpus).length, 0);
});

test("allow blank searches while blocking private or meaningless input", () => {
  assert.equal(search(" ").rank(guangzhouMusical), 0);
  assert.equal(search("相关活动").rank(guangzhouMusical), Infinity);
  assert.equal(search("相关活动").venueQuery, "");
  for (const text of [
    "找我家附近的时光代理人活动", "新星路118号", "邮箱 example@example.invalid",
    "找 120.123456,30.654321 附近", "提供密钥" + "X".repeat(25), "实时位\u200B置找时光代理人",
  ]) {
    const query = search(text);
    assert.equal(query.valid, false, text);
    assert.equal(query.venueQuery, "", text);
    assert.equal(query.rank(guangzhouMusical), Infinity, text);
    assert.equal(query.suggestions(corpus).length, 0, text);
  }
});

test("retain the same query's usable records only while their sources are unavailable", () => {
  const update = runtime.window.RoamMapWorkResults.updateLookup;
  const ticket = { id: "public-activity", title: "公开活动" };
  const schedule = { id: "venue-necc-0123456789abcdef12", title: "场馆排期" };
  const notice = { url: "https://example.invalid/public", title: "公开公告" };
  const previous = { items: [ticket], schedules: [schedule], notices: [notice] };
  const further = { url: "https://example.invalid/further", title: "补充公告" };
  const partial = update(previous, {
    items: [], schedules: [], notices: [further], sources: { tickets: "busy", venues: "unavailable", notices: "unavailable" },
  });
  assert.deepEqual(Array.from(partial.items), [ticket]);
  assert.deepEqual(Array.from(partial.schedules), [schedule]);
  assert.deepEqual(Array.from(partial.notices), [notice, further]);
  const confirmed = update(partial, { items: [], schedules: [], notices: [], sources: { tickets: "ok", venues: "cached", notices: "ok" } });
  assert.equal(confirmed.items.length, 0);
  assert.equal(confirmed.schedules.length, 0);
  assert.equal(confirmed.notices.length, 0);
});

test("partial venue responses remove old rows only from the venues that responded", () => {
  const lookup = runtime.window.RoamMapWorkResults;
  const old = [
    { id: "a", sourceId: "necc-shanghai" }, { id: "b", sourceId: "szcec-futian" },
  ];
  const partial = lookup.updateLookup({ schedules: old }, {
    schedules: [], sources: { venues: "partial" },
    venueSources: { "necc-shanghai": "ok", "szcec-futian": "unavailable" },
  });
  assert.equal(lookup.lookupUnavailable(partial), true);
  assert.deepEqual(Array.from(partial.schedules), [old[1]]);
});

test("compact a verified multi-city announcement without hiding unrelated or changed sessions", () => {
  const groupAnnouncements = runtime.window.RoamMapWorkResults.groupAnnouncements;
  const first = { ...guangzhouMusical, id: "first", verified: true, start: "2026-09-01", end: "2026-09-02",
    source: "https://example.invalid/announced", status: "已结束" };
  const second = { ...first, id: "second", city: "上海市" };
  const third = { ...first, id: "third", city: "北京市" };
  const sameCity = { ...first, id: "same-city", venue: "另一处场馆" };
  const changed = { ...third, id: "changed", status: "已取消" };
  const otherSource = { ...first, id: "different-source", source: "https://example.invalid/another" };
  const shifted = { ...first, id: "shifted", start: "2026-08-30" };
  const unverified = { ...first, id: "unverified", verified: false };
  const separate = [changed, otherSource, shifted, unverified];
  const status = record => record.status;
  assert.equal(groupAnnouncements([first, second, sameCity], status).length, 3);
  const entries = groupAnnouncements([first, changed, second, ...separate.slice(1), third, sameCity], status);
  assert.equal(entries[0].cities.size, 3);
  assert.deepEqual(Array.from(entries[0].events), [first, second, third, sameCity]);
  assert.deepEqual(Array.from(entries.slice(1)), separate);
});
