const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const runtime = vm.createContext({ window: {}, URL });
for (const file of ["js/calendar-model.js", "js/map-state.js", "insights/announcement-ai.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), runtime);
}
const { groupNotices, verifiedOccurrences, publicationWindow, keywordStats, catalogSchedules } = runtime.window.RoamAnnouncementAI;
const headline = "周末主题展览将开放新一轮预约";
const article = (number, fields = {}) => ({
  id: String(number).padStart(14, "0"),
  published: "2026-11-30",
  title: headline,
  work: "hei",
  url: "https://example.org/notices/" + number,
  ...fields,
});
const ids = (groups) => Array.from(groups, (group) => Array.from(group, (item) => Number(item.id)));

test("公告按有效展期推荐，跳过已结束、待确认或缺少地址的场次", () => {
  const { nextSchedule } = runtime.window.RoamAnnouncementAI;
  const base = { city:"广州", status:"ready", start:"2026-12-18", end:"2027-02-21" };
  const notice = {eventCandidates:[
    {...base, start:"2026-11-01", end:"2026-12-10"}, {...base, start:"2026-12-16", status:"pending"},
    {...base, start:"2026-12-17",city:""}, {...base, start:"2027-01-02"}, base,
  ]};
  assert.equal(nextSchedule(notice, "2026-12-14"), base);
  assert.equal(nextSchedule(notice, "2027-02-21"), base);
  assert.equal(nextSchedule(notice, "2027-02-22"), undefined);
});

test("the independent news route keeps original entries while notice tools are unavailable", () => {
  const editor = vm.createContext({ window: {}, URL });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/news-editorial.js"), "utf8"), editor);
  const originals = [article(1), article(2)];
  const editions = editor.window.RoamNewsEditorial.groupHeadlines(originals, true);
  assert.deepEqual(Array.from(editions, ({ item }) => item.url), originals.map(({ url }) => url));
  assert.ok(editions.every(({ related }) => related.length === 0));
});

test("groups the same dated headline, keeping the specific work and both original links", () => {
  const release = article(1);
  const repost = article(2, { work: "general", title: "  " + headline, url: "https://publisher.example/reposts/2" });
  const yesterday = article(3, { published: "2026-11-29" });
  const groups = groupNotices([yesterday, repost, release, article(4, { url: "javascript:void(0)" }), release]);
  assert.deepEqual(ids(groups), [[1, 2], [3]]);
  assert.equal(groups[0][0].link, release.url);
  assert.equal(groups[0][1].link, repost.url);
});

test("retains independently published announcements when work, dates or specificity differ", () => {
  const groups = groupNotices([
    article(1), article(2, { work: "kimetsu" }), article(3, { work: "other" }),
    article(4, { title: "开票通知" }), article(5, { title: "开票通知" }),
    article(6, { published: null }), article(7, { published: null }),
  ]);
  assert.deepEqual(ids(groups), [[1], [2], [4], [5], [3], [6], [7]]);
});

test("counting checked occurrences ignores repost IDs and keeps different dates at the same venue", () => {
  const first = { title: "主题展览", status: "ready", start: "2026-12-05", end: "2026-12-05", city: "上海市", venue: "上海图书馆" };
  const checked = verifiedOccurrences([
    article(1, { eventCandidates: [first] }),
    article(2, { eventCandidates: [{ ...first, id: "repost" }, { ...first, start: "2026-12-06", end: "2026-12-06" }] }),
    article(3, { eventCandidates: [{ ...first, status: "pending" }, { ...first, end: "2026-12-04" }] }),
  ]);
  assert.deepEqual(Array.from(checked, (row) => row.start), ["2026-12-05", "2026-12-06"]);
});

test("the notice reader links checked schedules from the same published source", () => {
  const link = article(1).url;
  const published = { id: "winter-gallery", verified: true, source: link, title: headline,
    city: "杭州市", venue: "中国动漫博物馆", start: "2026-12-19", end: "2027-01-13", closedDates: ["2027-01-12"] };
  const duplicate = { city: "杭州", venue: published.venue, start: published.start, end: published.end, status: "ready" };
  const secondVenue = { ...duplicate, venue: "浙江美术馆" };
  const lookup = catalogSchedules([
    published,
    { ...published, id: "invalid-period", start: "2026-02-30" },
    { ...published, id: "unverified", verified: false },
    { ...published, id: "cancelled", title: headline + "（已取消）" },
  ]);
  const rows = lookup({ link, eventCandidates: [duplicate, secondVenue] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].catalogId, published.id);
  assert.equal(rows[0].closedDates[0], "2027-01-12");
  assert.equal(rows[1], secondVenue);
  const other = { link: article(2).url, eventCandidates: [secondVenue] };
  assert.equal(lookup(other), other.eventCandidates);
});

test("keyword totals open the same dated groups, counting a repost once across a year boundary", () => {
  const rows = [
    article(1, { published: "2027-01-03", keywords: ["展览"] }),
    article(2, { published: "2027-01-03", work: "general", keywords: ["展览", "开票"] }),
    article(3, { published: "2027-01-04", keywords: ["展览"] }),
    article(4, { published: "2026-10-01", keywords: ["展览"] }),
    article(5, { published: "", keywords: ["展览"] }),
  ];
  const latest = publicationWindow(rows, "");
  assert.equal(latest.trend.length, 8);
  assert.equal(latest.topicGroups.filter((row) => row.keywords.has("展览")).length, 2);
  const single = publicationWindow(rows, "2026-12-28");
  assert.equal(single.topicGroups.length, 1);
  assert.deepEqual(ids(single.topicGroups.map((row) => row.records)), [[1, 2]]);
  assert(single.topicGroups[0].keywords.has("开票"));
  const archived = publicationWindow(rows, "2026-09-28");
  assert.equal(archived.endDate, "2026-10-04");
  assert.equal(archived.visible.length, 1);
  assert.equal(publicationWindow(rows, "2026-05-11").topicGroups.length, 0);
  assert.deepEqual(Array.from(publicationWindow([], "").weeks), []);
});

test("keyword links use the active deduplicated publication period", () => {
  const rows = [
    article(1, { keywords: ["展览", "联名", "联名"] }),
    article(2, { work: "general", keywords: ["展览", "联名"] }),
    article(3, { title: "活动首映", keywords: ["展览", "联名"] }),
    article(4, { title: "资料公开", keywords: ["资料"] }),
    article(5, { published: "2026-11-21", keywords: ["展览", "联名"] }),
  ];
  const { topics, network } = keywordStats(publicationWindow(rows, "2026-11-30").topicGroups);
  assert.equal(topics.find(row => row.label === "展览").count, 2);
  assert.equal(topics.find(row => row.label === "资料").count, 1);
  assert.equal(network.nodes.length, 2);
  assert.equal(network.links.length, 1);
  assert.equal(network.links[0].value, 2);
});
