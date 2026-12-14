const assert = require("node:assert/strict");
const test = require("node:test");
require("../js/catalog-search.js");

const { records } = globalThis.RoamCatalogSearch;
const params = { keyword: "罗小黑战记", page: 1, today: "2026-12-05" };

test("季数要完整匹配，第二季与第二十季、年份分开", () => {
  const items = ["第二季", "第二十季", "2023年纪念篇", "第二十三季"].map((suffix, i) =>
    ({ id: i+1, title: "测试动画 " + suffix }));
  for (const suffix of ["S02", "Season 2", "第二季", "2"]) {
    assert.deepEqual(records([{ items }], { ...params, keyword: "测试动画 " + suffix }).items, [items[0]]);
  }
  assert.deepEqual(records([{ items }], { ...params, keyword: "测试动画 S23" }).items, [items[3]]);
});

test("search and detail can finish while the platform index is still pending", { timeout: 2400 }, async () => {
  for (const detail of [false, true]) {
    const row = { id: 341311, title: "时光代理人 第二季" };
    const online = detail ? {item: row} : {items: [row]};
    let complete;
    const pending = new Promise(resolve => { complete = resolve; });
    const reader = globalThis.RoamCatalogSearch.createReader(path => {
      if (path.startsWith("/api/")) return pending;
      complete(online);
      return new Promise(() => {});
    }, () => params.today, () => true);
    const { signal } = new AbortController();
    const result = await (detail ? reader.subject(row.id, signal) :
      reader.readWorks(new URLSearchParams(), { ...params, mode: "search", keyword: row.title }, signal));
    assert.equal(result, online);
  }
});

test("a year is only a filter when separate from the title", () => {
  const rows = [{ id: 1, title: "示例2024", year: "2020" },
    { id: 2, title: "示例", date: "2024-04-01" }, { id: 3, title: "示例" }];
  for (const [keyword, id] of [["示例2024",1],["示例（2024）",2],["示例 2024年版",2]]) {
    assert.deepEqual(records([{ items: rows }], { ...params, keyword }).items.map(item => item.id), [id]);
  }
});

test("site search uses both shelves, keeps exact titles and sorts actual matches", () => {
  const older = { id: 1, title: "罗小黑战记", date: "2019-09-07", collected: 80, tags: ["奇幻"] };
  const recent = { id: 2, title: "罗小黑战记2", date: "2025-07-18", collected: 47, tags: ["冒险"] };
  const future = { id: 3, title: "罗小黑战记 学前篇", date: "2027-10-20", collected: 12 };
  const shelves = [{ items: [older, { id: 4, title: "无关动画" }] }, { items: [recent, older, future] }];
  assert.deepEqual(records(shelves, { ...params, searchOrder: "latest" }).items, [recent, older, future]);
  assert.deepEqual(records(shelves, { ...params, searchOrder: "heat" }).items, [older, recent, future]);
  assert.deepEqual(records(shelves, { ...params, tag: "奇幻" }).items, [older]);
  assert.equal(records(shelves, { ...params, keyword: "未收录的作品" }).total, 0);
});

test("site search recognizes title aliases and pages through distinct releases", () => {
  const fullShelf = [{ items: Array.from({ length: 14 }, (_, i) =>
    ({ id: i + 1, title: "系列动画 第" + (i + 1) + "季", aliases: ["Ｓｅｒｉｅｓ " + (i + 1)] })) }];
  assert.equal(records(fullShelf, { ...params, keyword: "Series 8" }).items[0].id, 8);
  const second = records(fullShelf, { ...params, keyword: "系列动画", page: 2 });
  assert.equal(second.localFallback, true);
  assert.equal(second.total, 14);
  assert.deepEqual(second.items.map((item) => item.id), [13, 14]);
  assert.equal(second.more, false);
});
