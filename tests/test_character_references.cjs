const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test: run } = require("node:test");
const vm = require("node:vm");

const directory = path.join(__dirname, "../insights/character-recognition");
const referencePath = path.join(directory, "data/references.json");
const fixture = fs.existsSync(referencePath) ? JSON.parse(fs.readFileSync(referencePath, "utf8")) : null;
const test = (name, check) => run(name, { skip: !fixture && "需本地角色特征库" }, check);
const code = fs.readFileSync(path.join(directory, "reference-library.js"), "utf8");

function library(data, { origin = "http://localhost", fetch = async () => ({ ok: true, json: data }) } = {}) {
  const env = { window: { location: { origin } }, document: { currentScript: { src: origin + "/insights/character-recognition/reference-library.js" } },
    URL, AbortSignal, atob, fetch };
  vm.runInNewContext(code, env);
  return env.window.RoamCharacterReference;
}

test("the offline reference library includes multiple Chinese and Japanese works and a compatible sprite", async () => {
  const ref = library(() => fixture);
  const data = await ref.load();
  assert.ok(data.entries.length >= 230);
  assert.ok(data.titles.size >= 28);
  for (const work of [153197, 223147, 401777, 975, 400602, 329906, 286339, 1424, 446288, 115908]) {
    assert.ok(data.titles.has(work));
  }
  let previousSheet;
  for (const { portrait } of data.entries) {
    if (portrait.sprite !== previousSheet) {
      assert.equal(portrait.row, 0);
      assert.ok(fs.existsSync(path.join(directory, "data", portrait.sprite.file)));
      previousSheet = portrait.sprite;
    }
  }
  for (const id of [153197, 329906, 400602, 1424, 446288]) {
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

test("a missing portrait tile leaves text and similarity matches available", async () => {
  const reference = library(() => ({ ...fixture, portraits: [] }));
  const index = await reference.load();
  const target = index.entries[0];
  assert.equal(target.portrait, undefined);
  assert.equal(reference.match(index, target.vector, index.profile, target.work)[0].entry.id, target.id);
});

test("a corrupt index does not poison a subsequent reference reload", async () => {
  let response = { ...fixture, vectors: fixture.vectors.slice(0, -4) };
  const ref = library(() => response);
  await assert.rejects(() => ref.load(), /Invalid role reference index/);
  response = fixture;
  assert.equal((await ref.load()).entries.length, fixture.roles.length);
});

test("retry immediately checks a restored local service even after an unavailable probe", async () => {
  let available = false;
  const methods = [];
  const ref = library(null, { fetch: async (url, options) => {
    assert.equal(url.pathname, "/api/character-similarity");
    methods.push(options.method || "GET");
    const data = options.method === "POST" ? { distances: [[15, .12]], trainedRole: null,
      trainedCoverage: { roleCount: 12, cropCount: 85 } } : { available };
    return { ok: true, json: () => data };
  } });
  const pixels = new Uint8Array(4).buffer;
  const { signal } = new AbortController();
  assert.equal(await ref.compare(pixels, signal), null);
  available = true;
  assert.equal(await ref.compare(pixels, signal), null);
  const result = await ref.compare(pixels, signal, true);
  assert.equal(result.trainedRole, null);
  assert.equal(result.distances.get(15), .12);
  assert.equal(result.trainedCoverage.roleCount, 12);
  assert.equal(result.trainedCoverage.cropCount, 85);
  assert.deepEqual(methods, ["GET", "GET", "POST"]);
});

test("supplementary matches are limited to a submitted crop after the main model abstains", async () => {
  const frame = new Uint8Array(4).buffer;
  const { signal } = new AbortController();
  const response = { distances: [[15, .12]], trainedRole: null, cropCandidate: "bgm-99637" };
  const ref = library(null, { fetch: async (url, options) => ({
    ok: true, json: () => options.method === "POST" ? response : { available: true },
  }) });
  const compare = submitted => ref.compare(frame, signal, false, { submitted });
  assert.equal((await compare(false)).cropCandidate, undefined);
  assert.equal((await compare(true)).cropCandidate, "bgm-99637");
  response.trainedRole = "wuxian";
  assert.equal((await compare(true)).cropCandidate, undefined);
  response.trainedRole = null;
  response.cropCandidate = "unknown role";
  assert.equal((await compare(true)).cropCandidate, undefined);
});

test("local comparison never sends an image from a shared site", async () => {
  const ref = library(null, { origin: "https://example.test", fetch() { assert.fail("Unexpected comparison request"); } });
  assert.equal(ref.localComparison, false);
  assert.equal(await ref.compare(new Uint8Array(4).buffer, new AbortController().signal, true), null);
});

test("a hosted comparison requires a fresh opt-in and sends a crop only to its HTTPS origin", async () => {
  const frame = new Uint8Array(320 * 320 * 4).buffer;
  const calls = [];
  const origin = "https://example.test";
  const api = library(null, { origin, fetch: async (url, options) => {
    assert.equal(url.origin, origin);
    assert.equal(options.mode, "same-origin");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    calls.push([url.pathname, options.method || "GET"]);
    if (options.method === "POST") {
      assert.equal(options.body, frame);
      return { ok: true, json: () => ({ distances: [[14, .1]] }) };
    }
    return { ok: true, json: () => ({ recognitionAvailable: true, available: true }) };
  } });
  const { signal } = new AbortController();
  assert.equal(await api.cloudAvailable(), true);
  assert.equal(await api.compare(frame, signal), null);
  assert.equal(await api.compare(new Uint8Array(1).buffer, signal, false, { consent: true }), null);
  assert.equal((await api.compare(frame, signal, false, { consent: true })).distances.get(14), .1);
  assert.equal(await api.compare(frame, signal, true), null);
  assert.deepEqual(calls, [["/api/online-services", "GET"], ["/api/character-similarity", "GET"], ["/api/character-similarity", "POST"]]);
  const http = library(null, { origin: "http://example.test", fetch() { assert.fail("Unexpected upload"); } });
  assert.equal(await http.compare(frame, signal, false, { consent: true }), null);
});

test("an explicitly chosen crop keeps the same binary request and marks only the local POST", async () => {
  const pixels = new Uint8Array(4).buffer;
  const calls = [];
  const ref = library(null, { fetch: async (url, options) => {
    calls.push([options.method || "GET", url.search]);
    if (options.method === "POST") assert.equal(options.body, pixels);
    return { ok: true, json: () => options.method === "POST"
      ? { distances: [[15, .12]], trainedRole: null } : { available: true } };
  } });
  const { signal } = new AbortController();
  await ref.compare(pixels, signal);
  await ref.compare(pixels, signal, false, { submitted: true });
  await ref.compare(pixels, signal, true, { submitted: true });
  assert.deepEqual(calls, [["GET", ""], ["POST", ""], ["POST", "?crop=selected"], ["GET", ""], ["POST", "?crop=selected"]]);
});

test("local alternate artwork matches across poses and respects the chosen work", async () => {
  const ref = library(() => fixture);
  const data = await ref.load();
  assert.equal(new Set(data.gameVariants.map(row => row.id)).size, 7);
  assert.equal(data.gameVariants.length, 21);
  const sample = data.gameVariants.find(row => row.id === 6536);
  assert.equal(ref.gameMatch(data, sample.vector, data.profile, sample.work)?.id, sample.id);
  assert.equal(ref.gameMatch(data, sample.vector, data.profile, 159725), null);
  assert.equal(ref.gameMatch(data, sample.vector, "different-model", sample.work), null);
  const invalid = library(() => ({ ...fixture, gameVariants: { ...fixture.gameVariants, ids: [999999] } }));
  const old = await invalid.load();
  assert.equal(old.gameVariants.length, 0);
  assert.equal(old.entries.length, data.entries.length);
});

test("close reference distances alone do not return candidates for unrelated pictures", () => {
  const ref = library(() => fixture);
  const entries = [
    { id: 101, work: 1, vector: [.34, Math.sqrt(1 - .34 ** 2)], length: 1 },
    { id: 102, work: 2, vector: [.16, Math.sqrt(1 - .16 ** 2)], length: 1 },
  ];
  const data = { profile: "sample", dimensions: 2, entries };
  const features = [1, 0];
  const ranked = ref.match(data, features, data.profile);
  const close = new Map([[101, .14], [102, .145]]);
  assert.equal(ref.candidates(data, ranked, 0, close).matches.length, 0);
  assert.equal(ref.candidates(data, ranked, 1, close).matches.length, 0);
  const separate = new Map([[101, .10], [102, .23]]);
  assert.deepEqual(Array.from(ref.candidates(data, ranked, 0, separate).matches, ({ id }) => id), [101]);
});

test("similarity support preserves plausible alternatives when distances are close", () => {
  const ref = library(() => fixture);
  const entries = [.60, .52, .32].map((cosine, index) => ({
    id: index + 1, work: 1, vector: [cosine, Math.sqrt(1 - cosine ** 2)], length: 1,
  }));
  const data = { profile: "sample", dimensions: 2, entries };
  const distances = new Map([[1, .154], [2, .16], [3, .162]]);
  const ranked = ref.match(data, [1, 0], data.profile);
  const found = ref.candidates(data, ranked, 0, distances);
  assert.deepEqual(Array.from(found.matches, ({ id }) => id), [1, 2]);
  assert.equal(found.nearDuplicate, false);
});

test("intermediate scores stay close to the best reference without discarding plausible alternatives", () => {
  const ref = library(() => fixture);
  const entries = [.56, .55, .67].map((cosine, index) => ({
    id: index + 1, work: 1, vector: [cosine, Math.sqrt(1 - cosine ** 2)], length: 1,
  }));
  const data = { profile: "sample", dimensions: 2, entries };
  const distances = new Map([[1, .105], [2, .121], [3, .142]]);
  const ranked = ref.match(data, [1, 0], data.profile);
  assert.deepEqual(Array.from(ref.candidates(data, ranked, 0, distances).matches, ({ id }) => id), [1, 2]);
  assert.deepEqual(Array.from(ref.candidates(data, ranked, 1, distances).matches, ({ id }) => id), [1, 2, 3]);
});

test("a near duplicate can finish locally and a different work can reuse the ranking", () => {
  const ref = library(() => fixture);
  const entries = [
    { id: 1, work: 1, vector: [1, 0], length: 1 },
    { id: 2, work: 2, vector: [.75, Math.sqrt(1 - .75 ** 2)], length: 1 },
  ];
  const data = { profile: "sample", dimensions: 2, entries };
  const ranked = ref.match(data, [1, 0], data.profile);
  const exact = ref.candidates(data, ranked, 0);
  assert.equal(exact.nearDuplicate, true);
  assert.deepEqual(Array.from(exact.matches, ({ id }) => id), [1]);
  const scoped = ref.candidates(data, ranked, 2);
  assert.equal(scoped.nearDuplicate, false);
  assert.deepEqual(Array.from(scoped.matches, ({ id }) => id), [2]);
});
