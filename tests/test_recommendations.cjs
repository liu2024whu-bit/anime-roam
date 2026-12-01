const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/recommendations.js"), "utf8");
const day = 86_400_000;
const storageKey = "roam.recommendations.v1";
const work = (id, title, tags = [], topic) => ({ id, title, tags, topic });

function browser(storage = new Map()) {
  let now = Date.UTC(2026, 5, 1);
  const runtime = vm.createContext({
    Date: { now: () => now },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    RoamCharacterSearch: { workKey: (item) => item.topic },
  });
  vm.runInContext(source, runtime);
  return { model: runtime.RoamRecommendations, storage, advance: (elapsed) => { now += elapsed * day; } };
}

test("public sequel names survive reload while preference records stay bounded and clearable", () => {
  const { model, storage } = browser();
  const first = work(328609, "孤独摇滚！", ["音乐"]);
  const sequel = work("537409", "孤独摇滚！第二季", ["音乐"]);
  model.recordWork(first, [first, sequel]);
  const reopened = browser(storage).model;
  assert.equal(reopened.relatedWorks([])[0].item.title, sequel.title);
  assert.equal(reopened.relatedWorks([work(537409, sequel.title)]).length, 0);
  assert.doesNotMatch(storage.get(storageKey), /孤独/);
  assert.equal(reopened.clear(["work"]), true);
  assert.equal(browser(storage).model.relatedWorks([]).length, 0);
  assert.equal(storage.get("roam.recommendations.catalog.v1"), "[]");
});

test("recommendations suppress tracked works and deduplicate numeric and string catalog IDs", () => {
  const { model } = browser();
  model.recordWork(work(328609, "孤独摇滚！", ["音乐"]));
  const first = work(13012, "轻音少女", ["音乐"]);
  const other = work(499784, "音乐题材样本", ["音乐"]);
  const matches = model.rankWorks([first, { ...first, id: String(first.id) }, other], 4, new Set([String(other.id)]));
  assert.deepEqual(Array.from(matches, ({ item }) => item.id), [first.id]);
});

test("only a unique public title or alias becomes an automatic search signal", () => {
  const { model } = browser();
  const movie = { ...work(160209, "你的名字。"), aliases: ["Your Name"] };
  const match = (name, items = [movie]) => model.exactMatch(name, items);
  assert.equal(match("你的名字"), movie);
  assert.equal(match("Ｙｏｕｒ Name"), movie);
  assert.equal(match("名字"), null);
  assert.equal(match("你的名字", [movie, work(840013, "你的名字")]), null);
});

test("a known series and an opened character credit outrank unrelated editorial picks", () => {
  const { model } = browser();
  const first = work(245665, "鬼灭之刃", ["战斗"], "kimetsu");
  const continuation = work(501958, "鬼灭之刃 无限城篇", ["战斗"], "kimetsu");
  const credit = work(311, "千与千寻", ["奇幻"]);
  const editorial = [work(328609, "孤独摇滚", ["音乐"]), continuation, credit, first];
  assert.equal(model.rankWorks(editorial).length, 0);
  model.recordWork(first);
  assert.equal(model.rankWorks(editorial)[0].item, continuation);
  assert.equal(model.rankWorks(editorial)[0].reason, "同系列作品");
  assert.equal(model.preferredTopic(["hei", "kimetsu"]), "kimetsu");
  model.recordCharacter({ id: 39944 }, credit);
  assert.ok(model.rankWorks(editorial).some(({ item, reason }) => item === credit && reason === "你看过的角色作品"));
  assert.ok(model.rankWorks(editorial).every(({ item }) => item !== first));
});

test("repeated public editions can supply missing genres and favor specific matches", () => {
  const { model } = browser();
  model.recordWork(work(153197, "斗破苍穹", ["战斗"], "btth"), [
    work(345781, "斗破苍穹 年番", ["斗破苍穹", "战斗", "玄幻"]),
    work(576968, "斗破苍穹剧场版 双帝之战", ["斗破苍穹", "玄幻"]),
    work(812345, "斗破苍穹相关解说", ["科幻"]),
  ]);
  const wide = work(3425, "火影忍者", ["战斗"]);
  const specific = work(223147, "凡人修仙传之凡人风起天南", ["战斗", "仙侠", "玄幻"]);
  const other = work(822222, "科幻样本", ["科幻"]);
  assert.equal(model.rankWorks([wide, other, specific])[0].item, specific);
  assert.equal(model.rankWorks([wide, other, specific])[0].reason, "同题材 · 玄幻");
  assert.ok(model.rankWorks([wide, other, specific]).every(({ item }) => item !== other));
});

test("a confirmed series can recommend a sequel beyond the featured shelf without storing titles", () => {
  const { model, storage } = browser();
  const first = work(328609, "孤独摇滚！", ["音乐", "日常"]);
  const sequel = work(537409, "孤独摇滚！第二季", ["音乐"]);
  const lookalike = work(812345, "孤独摇滚乐团的故事", ["日常"]);
  model.recordWork(first, [first, sequel, lookalike]);
  assert.equal(model.relatedWorks([])[0].item.id, sequel.id);
  assert.equal(model.relatedWorks([])[0].reason, "同系列作品");
  assert.equal(model.relatedWorks([sequel]).length, 0);
  assert.equal(model.rankWorks([lookalike, sequel])[0].item.id, sequel.id);
  assert.equal(model.rankWorks([lookalike]).length, 0);
  assert.equal(model.preferredGenre([first, lookalike], ["日常", "音乐"]), "音乐");
  assert.doesNotMatch(storage.get(storageKey), /孤独|乐团/);
  model.clear();
  assert.equal(model.relatedWorks([]).length, 0);
});

test("a public series title in both languages ranks a full season ahead of a recap", () => {
  const { model } = browser();
  const first = { ...work(84171, "排球少年", ["运动", "热血"]), original: "ハイキュー!!" };
  const season = { ...work(269918, "排球少年 TO THE TOP", ["运动", "排球"]), original: "ハイキュー!! TO THE TOP" };
  const recap = work(211523, "排球少年 观念之战", ["运动", "总集篇", "排球少年"]);
  model.recordWork(first, [first, recap, season]);
  assert.equal(model.relatedWorks([])[0].item.id, season.id);
});

test("linked animated credits can be used directly when the character's main work is already known", () => {
  const { model } = browser();
  const first = work(328609, "孤独摇滚！", ["音乐"]);
  const sequel = work(537409, "孤独摇滚！第二季", ["音乐"]);
  model.recordWork(first);
  model.recordCharacter({ id: 76453 }, first, [first, sequel]);
  assert.equal(model.relatedWorks([])[0].item.id, sequel.id);
  assert.equal(model.relatedWorks([])[0].reason, "你看过的角色作品");
  model.setEnabled(false);
  assert.equal(model.relatedWorks([]).length, 0);
});

test("frequency and decay adjust ranking using bounded catalog features", () => {
  const { model, storage, advance } = browser();
  const fantasy = work(400602, "葬送的芙莉莲", ["奇幻", "治愈"]);
  const music = work(328609, "孤独摇滚", ["音乐"]);
  const candidates = [work(395378, "迷宫饭", ["奇幻"]), work(13012, "轻音少女", ["音乐"])];
  for (let i = 0; i < 10; i++) model.recordWork(fantasy);
  model.recordWork(music);
  assert.equal(model.rankWorks(candidates)[0].item, candidates[0]);
  const saved = storage.get(storageKey);
  assert.doesNotMatch(saved, /芙莉莲|摇滚/);
  assert.equal(JSON.parse(saved).entries.find(({ key }) => key === "work:400602").hits, 8);
  advance(42);
  model.recordWork(music);
  assert.equal(model.rankWorks(candidates)[0].item, candidates[1]);
  advance(60);
  assert.equal(model.status().count, 0);
});

test("clearing the profile preserves settings and disabling stops new signals", () => {
  const { model, storage } = browser();
  storage.set("roam.example-preference", "keep");
  const item = work(159725, "罗小黑战记", ["奇幻"], "hei");
  for (let i = 1; i <= 60; i++) model.recordWork({ ...item, id: i });
  assert.equal(model.status().count, 48);
  assert.equal(model.clear(), true);
  assert.equal(model.status().enabled, true);
  assert.equal(model.status().count, 0);
  model.recordWork(item);
  assert.equal(model.setEnabled(false), true);
  model.recordWork(item);
  assert.equal(model.status().count, 0);
  assert.equal(model.preferredTopic(["hei"]), "");
  assert.equal(storage.get("roam.example-preference"), "keep");
  assert.equal(model.setEnabled(true), true);
  assert.equal(model.status().count, 0);
});

test("clear works while keeping character preferences and any shared public credits", () => {
  const { model, storage } = browser();
  const first = work(328609, "孤独摇滚！", ["音乐"]);
  const sequel = work(537409, "孤独摇滚！第二季", ["音乐"]);
  const credit = work(311, "千与千寻", ["奇幻"]);
  model.recordWork(first, [sequel]);
  model.recordCharacter({ id: 39944 }, credit, [sequel]);
  model.recordPerson("kimetsu", "giyu");
  assert.deepEqual({ ...model.status().records }, { work: 1, character: 2 });
  assert.equal(model.clear(["work"]), true);
  assert.equal(model.status().enabled, true);
  assert.deepEqual({ ...model.status().records }, { work: 0, character: 2 });
  assert.equal(model.preferredTopic(["hei", "kimetsu"]), "kimetsu");
  assert.equal(model.rankWorks([work(13012, "轻音少女", ["音乐"])]).length, 0);
  assert.ok(model.relatedWorks([]).some(({ item, reason }) => item.id === sequel.id && reason === "你看过的角色作品"));
  assert.ok(JSON.parse(storage.get(storageKey)).entries.every(({ key }) => !key.startsWith("work:")));
});

test("expired records are selectable and invalid selections preserve the other group", () => {
  const { model, storage, advance } = browser();
  model.recordWork(work(159725, "罗小黑战记", ["奇幻"], "hei"));
  model.recordPerson("kimetsu", "giyu");
  advance(61);
  assert.equal(model.status().count, 0);
  assert.deepEqual({ ...model.status().records }, { work: 1, character: 1 });
  const before = JSON.parse(storage.get(storageKey));
  assert.equal(model.clear([]), false);
  assert.equal(model.clear(["work", "all"]), false);
  assert.deepEqual(JSON.parse(storage.get(storageKey)), before);
  assert.equal(model.clear(["character"]), true);
  assert.deepEqual(JSON.parse(storage.get(storageKey)).entries, [before.entries[0]]);
  assert.equal(model.clear(["work", "character"]), true);
  assert.deepEqual({ ...model.status().records }, { work: 0, character: 0 });
});
