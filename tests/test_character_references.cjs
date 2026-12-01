const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const directory = path.join(__dirname, "../insights/character-recognition");
const fixture = JSON.parse(fs.readFileSync(path.join(directory, "data/references.json"), "utf8"));
const code = fs.readFileSync(path.join(directory, "reference-library.js"), "utf8");

function library(data) {
  const env = { window: {}, document: { currentScript: { src: "http://localhost/insights/character-recognition/reference-library.js" } },
    URL, AbortSignal, atob, fetch: async () => ({ ok: true, json: () => data() }) };
  vm.runInNewContext(code, env);
  return env.window.RoamCharacterReference;
}

test("the offline reference library includes multiple Chinese and Japanese works and a compatible sprite", async () => {
  const ref = library(() => fixture);
  const data = await ref.load();
  assert.ok(data.entries.length >= 230);
  assert.ok(data.titles.size >= 28);
  for (const work of [153197, 223147, 401777, 975, 400602, 329906]) assert.ok(data.titles.has(work));
  assert.ok(fs.existsSync(path.join(directory, "data", data.sprite.file)));
  for (const id of [153197, 329906, 400602]) {
    const target = data.entries.find(({ work }) => work === id);
    const scores = ref.match(data, target.vector, data.profile, id);
    assert.equal(scores[0].entry.id, target.id);
    assert.ok(scores.every(({ entry }) => entry.work === id));
    assert.ok(scores[0].similarity >= .999);
    assert.equal(ref.source(target), "https://bgm.tv/character/" + target.id);
  }
  assert.equal(ref.match(data, new Float32Array(data.dimensions), data.profile).length, 0);
  assert.equal(ref.match(data, data.entries[0].vector, "old-model").length, 0);
});

test("a corrupt index does not poison a subsequent reference reload", async () => {
  let response = { ...fixture, vectors: fixture.vectors.slice(0, -4) };
  const ref = library(() => response);
  await assert.rejects(() => ref.load(), /Invalid role reference index/);
  response = fixture;
  assert.equal((await ref.load()).entries.length, fixture.roles.length);
});

test("close reference distances alone do not return candidates for unrelated pictures", () => {
  const ref = library(() => fixture);
  const entries = [
    { id: 101, work: 1, vector: [.34, Math.sqrt(1 - .34 ** 2)], length: 1 },
    { id: 102, work: 2, vector: [.16, Math.sqrt(1 - .16 ** 2)], length: 1 },
  ];
  const data = { profile: "sample", dimensions: 2, entries };
  const features = [1, 0];
  const close = new Map([[101, .14], [102, .145]]);
  assert.equal(ref.candidates(data, features, data.profile, 0, close).length, 0);
  assert.equal(ref.candidates(data, features, data.profile, 1, close).length, 0);
  const separate = new Map([[101, .10], [102, .23]]);
  assert.deepEqual(Array.from(ref.candidates(data, features, data.profile, 0, separate), ({ id }) => id), [101]);
});

test("similarity support preserves plausible alternatives when distances are close", () => {
  const ref = library(() => fixture);
  const entries = [.60, .52, .32].map((cosine, index) => ({
    id: index + 1, work: 1, vector: [cosine, Math.sqrt(1 - cosine ** 2)], length: 1,
  }));
  const data = { profile: "sample", dimensions: 2, entries };
  const distances = new Map([[1, .154], [2, .16], [3, .162]]);
  const found = ref.candidates(data, [1, 0], data.profile, 0, distances);
  assert.deepEqual(Array.from(found, ({ id }) => id), [1, 2]);
});
