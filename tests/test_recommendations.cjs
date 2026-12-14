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
    RoamData: { works: [{ id: "hei" }, { id: "kimetsu" }] },
    RoamCharacterTopics: { castFor: id => id === "hei" ? [{ id: "wuxian" }] : [{ id: "giyu" }] },
  });
  vm.runInContext(source, runtime);
  return { model: runtime.RoamRecommendations, storage, advance: (elapsed) => { now += elapsed * day; } };
}

test("跳过只在本机生效，30 天后恢复，撤销保留新增兴趣并尊重清除", () => {
  const {model,storage,advance} = browser();
  const choices = [work(10,"旧都",["音乐"]),work(20,"远行",["音乐"])];
  model.recordWork(work(1,"歌曲",["音乐"]));
  const previous = JSON.stringify(model.exportPreferences());
  const restore = model.skipWork(10);
  assert.equal(JSON.stringify(model.exportPreferences()),previous);
  assert.equal(model.skipWork("10"),null);
  assert.equal(browser(storage).model.rankWorks(choices)[0].item.id,20);
  model.recordWork(work(3,"弦乐",["音乐"]));
  assert.equal(restore(),true);
  assert.equal(model.status().count,2);
  assert.equal(model.rankWorks(choices).length,2);
  model.skipWork("20");
  advance(30);
  assert.equal(model.rankWorks(choices).length,2);
  const undo = model.skipWork(10);
  model.clear(["work"]);
  assert.equal(undo(),false);
  model.recordWork(work(3,"弦乐",["音乐"]));
  assert.equal(model.rankWorks(choices).length,2);
  model.setEnabled(false);
  assert.equal(model.skipWork(10),null);
});

test("追番比单次浏览权重高，补录集数不会反复加权，清除后不会读取片单重建偏好", () => {
  const {model,storage} = browser();
  const series=work(10,"少年乐团",["音乐"]);
  model.recordWork(work(20,"城市奇案",["推理"]));
  model.recordWork(series, [], {interest:"saved"});
  const weight = () => JSON.parse(storage.get(storageKey)).entries.at(-1).hits;
  assert.equal(weight(),2);
  for(let i=0;i<20;i++)model.recordWork(series, [], {interest:"watching"});
  assert.equal(weight(),4);
  const choices=[work(21,"案件现场",["推理"]),work(11,"街头音乐",["音乐"])];
  assert.equal(model.rankWorks(choices)[0].item.id,11);
  model.clear(["work"]);
  assert.equal(model.rankWorks(choices).length,0);
  model.setEnabled(false);
  assert.equal(model.recordWork(series, [], {interest:"saved"}),false);
});

test("同等匹配时，首页给不同系列留位置，后续季仍可出现", () => {
  const {model} = browser();
  model.recordWork(work(1,"吹奏乐",["音乐"]));
  const picks=["小乐队","小乐队 第二季","小乐队 第三季","夏日小调"]
    .map((name,i)=>work(i+10,name,["音乐"]));
  assert.deepEqual(Array.from(model.rankWorks(picks), row=>row.item.id),[10,13,11,12]);
});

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
  assert.deepEqual(Array.from(model.rankWorks([first, other], 2, new Set([other.id])), ({ item }) => item.id), [first.id]);
});

test("late series details can enrich a recorded visit without adding views or reviving cleared records", () => {
  const { model, storage, advance } = browser();
  const first = work(328609, "孤独摇滚！", ["音乐"]);
  const sequel = work(537409, "孤独摇滚！第二季", ["校园"]);
  model.recordWork(first);
  const read = () => JSON.parse(storage.get(storageKey)).entries[0];
  const seen = read();
  advance(3);
  model.recordWork(first, [first, sequel], { countVisit: false });
  assert.equal(read().hits, 1);
  assert.equal(read().updated, seen.updated);
  assert.equal(model.relatedWorks([])[0].item.id, sequel.id);
  model.clear(["work"]);
  model.recordWork(first, [first, sequel], { countVisit: false });
  assert.equal(model.status().count, 0);
  assert.equal(model.relatedWorks([]).length, 0);
});

test("work and character responses need the preference version captured when opened", () => {
  const { model, storage } = browser();
  const first = work(328609, "孤独摇滚！", ["音乐"]);
  const sequel = work(537409, "孤独摇滚！第二季", ["校园"]);
  const previous = model.preferenceVersion();
  assert.equal(model.setEnabled(false), true);
  const disabled = model.preferenceVersion();
  assert.equal(disabled, null);
  assert.equal(model.setEnabled(true), true);
  assert.equal(model.recordWork(first, [sequel], { version: previous }), false);
  assert.equal(model.recordWork(first, [sequel], { version: disabled }), false);
  assert.equal(model.recordCharacter({ id: 39944 }, first, [sequel], { version: disabled }), false);
  assert.equal(storage.get("roam.recommendations.catalog.v1"), "[]");
  const current = model.preferenceVersion();
  assert.equal(model.recordWork(first, [sequel], { version: current }), true);
  assert.equal(model.recordCharacter({ id: 39944 }, sequel, [], { version: current }), true);
  assert.equal(model.clear(["work"]), true);
  assert.equal(model.recordWork(first, [sequel], { version: current }), false);
  assert.deepEqual({ ...model.status().records }, { work: 0, character: 1 });
  assert.equal(model.recordWork(first, [sequel], { version: model.preferenceVersion() }), true);
});

test("one character's credits leave a place for another equally strong interest", () => {
  const { model } = browser();
  const season = work(11, "山海纪行"), film = work(12, "山海纪行剧场版"), side = work(13, "山海纪行外传");
  const unrelated = work(21, "城市小队");
  model.recordCharacter({ id: 101 }, season, [film, side]);
  model.recordCharacter({ id: 202 }, unrelated);
  const ranked = model.rankWorks([season, film, side, unrelated]);
  assert.deepEqual(Array.from(ranked, ({ item }) => item.id), [11, 21, 12, 13]);
});

test("the suggested genre must be represented on the current shelf", () => {
  const { model } = browser();
  model.recordWork(work(1, "山中食堂", ["美食", "日常"]));
  assert.equal(model.preferredGenre([work(2, "小镇周末", ["日常"])], ["美食", "日常"]), "日常");
  assert.equal(model.preferredGenre([], ["美食"]), "");
});

test("catalogue synonyms use a single genre for scoring and preference", () => {
  const { model } = browser();
  model.recordWork(work(1424, "轻音少女", ["校园", "轻音", "音楽", "音乐"]));
  const music = work(115908, "吹响吧！上低音号", ["音乐", "校园"]);
  const ranked = model.rankWorks([music]);
  assert.equal(ranked[0].item, music);
  assert.equal(model.preferredGenre([music], ["音乐"]), "音乐");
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

test("public edges join differently named installments and supersede heuristic matches", () => {
  const { model, storage } = browser();
  const first = work(41, "夜海来信", ["奇幻"]);
  const next = { ...work(42, "岸上的灯"), date: "2024-03-16" };
  const film = { ...work(43, "未落的潮"), date: "2028-01-23" };
  const adaptation = work(44, "夜海来信 第二季", ["奇幻"]);
  const related = [first, next, film, adaptation];
  const series = {
    currentId: first.id, items: related, partial: false, relations: [
      { fromId: 42, toId: 41, relation: "前传" },
      { fromId: 42, toId: 43, relation: "续集" },
      { fromId: 41, toId: 44, relation: "不同演绎" },
      { fromId: 44, toId: 126, relation: "续集" },
    ],
  };
  model.recordWork(first, related);
  assert.equal(model.relatedWorks([])[0].item.id, adaptation.id);
  model.recordWork(first, related, { countVisit: false, series });
  const reopened = browser(storage).model;
  reopened.recordWork(first, [adaptation]);
  assert.deepEqual(Array.from(reopened.relatedWorks([]), ({ item }) => item.id), [42, 43]);
  const around = browser().model;
  around.recordWork(next, [], { series: { ...series, currentId: next.id } });
  assert.deepEqual(Array.from(around.relatedWorks([]), ({ item }) => item.id), [43, 41]);
  assert.doesNotMatch(storage.get(storageKey), /夜海来信|岸上的灯/);
});

test("direct recommendations follow the dated series around the work the reader opened", () => {
  const first = { ...work(20, "都市留声机"), date: "2021-04-30" };
  const second = { ...work(21, "都市留声机第二季"), date: "2023-07-14" };
  const third = { ...work(22, "都市留声机第三季 Part 1"), date: "2026-08-14" };
  const fourth = { ...work(23, "都市留声机第三季 Part 2"), year: "2027" };
  const special = { ...work(24, "都市留声机特别篇", ["总集篇"]), date: "2022-02-01" };
  const extra = { ...work(25, "都市留声机Q版小剧场", ["都市留声机"]), date: "2021-07-01" };
  const catalogue = [third, fourth, special, extra, first, second];
  const start = browser();
  start.model.recordWork(first, catalogue);
  const next = browser(start.storage).model.relatedWorks([]);
  assert.deepEqual(Array.from(next, ({ item }) => item.id), [21, 22]);
  assert.equal(next[0].item.year, "2023");
  const later = browser().model;
  later.recordWork(third, catalogue);
  assert.deepEqual(Array.from(later.relatedWorks([]), ({ item }) => item.id), [23, 21]);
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

test("two recent works surface a shared new genre while leaving room for earlier interests", () => {
  const { items } = require("../data/featured-shelf.json");
  const findWork = (id) => items.find((item) => item.id === id);
  const history = [442114, 501958, 400602, 395378, 159725, 245665, 383308, 311];
  const genres = ["奇幻", "音乐", "悬疑", "玄幻"];
  const music = browser(), mystery = browser(), fantasy = browser();
  for (const profile of [music, mystery, fantasy]) {
    for (const id of history) {
      for (let i = 0; i < 3; i++) profile.model.recordWork(findWork(id));
    }
    profile.advance(11);
  }
  music.model.recordWork(findWork(328609));
  mystery.model.recordWork(findWork(320224));
  fantasy.model.recordWork(findWork(305515));
  for (const profile of [music, mystery, fantasy]) profile.advance(1);
  music.model.recordWork(findWork(115908));
  mystery.model.recordWork(findWork(326895));
  fantasy.model.recordWork(findWork(286339));

  for (const [profile, genre, first] of [[music, "音乐", 1424], [mystery, "悬疑", 325285], [fantasy, "玄幻", 345810]]) {
    assert.equal(profile.model.preferredGenre(items, genres), genre);
    const ranked = profile.model.rankWorks(items);
    assert.equal(ranked[0].item.id, first);
    assert.equal(ranked[0].reason, "近期关注 · " + genre);
    assert.ok(ranked.some(({ reason }) => reason.startsWith("同题材")));
  }
  assert.ok(fantasy.model.rankWorks(items).some(({ item, reason }) => item.id === 223147 && reason === "近期关注 · 玄幻"));
  assert.equal(Array.from(mystery.model.rankWorks(items)).filter(({ reason }) => reason === "近期关注 · 悬疑").length, 2);

  music.model.recordPerson("kimetsu", "giyu");
  music.model.clear(["work"]);
  assert.equal(music.model.preferredGenre(items, genres), "");
  assert.equal(music.model.preferredTopic(["hei", "kimetsu"]), "kimetsu");
  assert.equal(mystery.model.preferredGenre(items, genres), "悬疑");
  mystery.advance(8);
  assert.ok(mystery.model.rankWorks(items).every(({ reason }) => !reason.startsWith("近期关注")));
});

test("repeated visits to one work and unrelated recent genres do not create a shared new interest", () => {
  const { model, advance } = browser();
  const original = work(12, "山海故事", ["奇幻", "仙侠"]);
  const rehearsal = work(20, "小镇剧场", ["音乐"]);
  const shelf = [work(13, "白鹿传", ["仙侠"]), work(21, "邻班乐队", ["音乐"]), work(31, "昨日来信", ["悬疑"])];
  model.recordWork(original);
  advance(8);
  for (let i = 0; i < 8; i++) model.recordWork(rehearsal);
  model.recordWork(work(30, "林中暗号", ["悬疑"]));
  assert.ok(model.rankWorks(shelf).every(({ reason }) => !reason.startsWith("近期关注")));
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

test("portable preferences contain only public identifiers, fixed tags, days and weights", () => {
  const { model, storage, advance } = browser();
  advance(0.55);
  const subject = work(159725, "罗小黑战记", ["奇幻", "自填内容"], "hei");
  model.recordWork(subject);
  model.recordCharacter({ id: 688, name: "测试角色" }, subject);
  model.recordPerson("hei", "wuxian");
  model.recordPerson("hei", "unknown-private-slug");
  model.recordWork(work(110, "非内置专题", [], "unknown-topic"));
  storage.set("other", "https://example.invalid/");
  assert.match(storage.get("roam.recommendations.catalog.v1"), /罗小黑/);
  const state = JSON.parse(storage.get(storageKey));
  state.entries[0].query = "测试词";
  state.entries[0].features.push("topic:unknown-topic", "https://example.invalid/");
  storage.set(storageKey, JSON.stringify(state));
  const data = JSON.parse(JSON.stringify(model.exportPreferences()));
  assert.deepEqual(data.entries.map(row => row.key), ["work:159725", "character:688", "person:hei:wuxian", "work:110"]);
  assert.deepEqual(data.entries[0], { key: "work:159725", seenDay: Date.UTC(2026, 5, 1) / day, hits: 1,
    features: ["topic:hei", "genre:奇幻"] });
  assert.doesNotMatch(JSON.stringify(data), /罗小黑|unknown|自填|测试|https|非内置|query|updated|enabled/);
  const target = browser();
  const plan = target.model.previewPreferences(data);
  assert.equal(plan.work, 2);
  assert.equal(plan.character, 2);
  assert.equal(target.storage.size, 0);
  data.entries[0].features.push("topic:foreign");
  assert.equal(plan.confirm(), true);
  assert.equal(target.model.preferredTopic(["kimetsu", "hei"]), "hei");
  assert.equal(target.model.rankWorks([subject, work(11, "续作", [], "hei")])[0].item.id, 11);
  assert.doesNotMatch(target.storage.get(storageKey), /foreign/);
  assert.equal(target.storage.size, 1);
});

test("preview preserves local duplicates, excludes expired entries and never displaces current preferences", () => {
  const source = browser(), target = browser();
  for (let id = 1; id <= 47; id++) target.model.recordWork(work(id, "本机", ["推理"]));
  for (const id of [1, 88, 89]) {
    source.model.recordWork(work(id, "新设备", ["治愈"]));
    source.advance(1);
  }
  target.advance(3);
  const payload = source.model.exportPreferences();
  payload.entries.push({ ...payload.entries[0], key: "work:99", seenDay: payload.entries[0].seenDay - 60 });
  const plan = target.model.previewPreferences(payload);
  assert.deepEqual([plan.work, plan.character, plan.duplicates, plan.expired, plan.overflow], [1, 0, 1, 1, 1]);
  assert.equal(plan.confirm(), true);
  const records = JSON.parse(target.storage.get(storageKey)).entries;
  assert.equal(records.length, 48);
  assert.deepEqual(records[0].features, ["genre:推理"]);
  assert.equal(records.at(-1).key, "work:89");
  assert.equal(target.model.previewPreferences(payload).confirm(), false);
});

test("invalid files, changed records and disabled recommendations cannot write through a preview", () => {
  const source = browser(), target = browser();
  source.model.recordWork(work(10, "作品", ["音乐"]));
  const payload = source.model.exportPreferences(), row = payload.entries[0];
  for (const bad of [null, {}, { ...payload, extra: 1 }, { ...payload, entries: Array(49).fill(row) },
    ...[null, { ...row, note: "文本" }, { ...row, key: "person:hei:unknown" }, { ...row, hits: 100 },
      { ...row, features: ["topic:free-text"] }, { ...row, seenDay: row.seenDay + 1 }]
      .map(item => ({ ...payload, entries: [item] }))]) {
    assert.throws(() => target.model.previewPreferences(bad), /文件/);
  }
  assert.equal(target.storage.size, 0);
  const plan = target.model.previewPreferences(payload);
  target.model.recordPerson("kimetsu", "giyu");
  assert.throws(() => plan.confirm(), /变化/);
  const latest = target.model.previewPreferences(payload);
  target.model.setEnabled(false);
  assert.throws(() => latest.confirm(), /变化/);
  assert.throws(() => target.model.previewPreferences(payload), /关闭/);
  assert.equal(target.model.status().enabled, false);
  assert.equal(target.model.status().count, 0);
});
