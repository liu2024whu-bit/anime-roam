const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const runtime = vm.createContext({ window: {}, URL });
for (const file of ["js/calendar-model.js", "insights/announcement-ai.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), runtime);
}
const { groupNotices, verifiedOccurrences } = runtime.window.RoamAnnouncementAI;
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
