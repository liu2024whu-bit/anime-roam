const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const base = path.join(__dirname, "../insights/remote-sensing");
const script = fs.readFileSync(path.join(base, "inference-worker.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(base, "data/manifest.json"), "utf8"));
const packedFrame = (offset) => Uint8ClampedArray.from(
  { length: manifest.size ** 2 * 4 },
  (_, i) => i % 4 === 3 ? 255 : (i * (11 + offset) + offset) % 256,
).buffer;

function worker({ missingSecond = false } = {}) {
  let receive;
  let messages;
  const scripts = [];
  const self = {
    addEventListener(type, fn) { receive = fn; },
    postMessage(message) { messages.push(message); },
  };
  const runtime = vm.createContext({
    self, atob,
    importScripts(file) {
      scripts.push(file);
      if (missingSecond && file.endsWith("web_transformer.js")) throw new Error("Model unavailable");
      vm.runInContext(fs.readFileSync(path.join(base, file), "utf8"), runtime);
    },
  });
  vm.runInContext(script, runtime);
  return {
    scripts,
    run(architecture, frameId, pixels, review) {
      messages = [];
      receive({ data: { id: 1, architecture, frameId, pixels, review } });
      return messages;
    },
  };
}

test("a second model is loaded on demand and score mixing is consistent", () => {
  const thread = worker();
  const pixels = packedFrame(0);
  const cnn = thread.run("cnn", 1, pixels).at(-1);
  const bypass = thread.run("review", 1, pixels, { cnnWeight: .45, secondPassBelow: .0001 });
  assert.deepEqual(bypass.at(-1).scores, cnn.scores);
  assert.equal(bypass.at(-1).method, "cnn");
  assert.equal(thread.scripts.length, 1);
  const reviewed = thread.run("review", 1, pixels, { cnnWeight: .45, secondPassBelow: 1 });
  assert.equal(reviewed[0].phase, "review");
  assert.equal(reviewed.at(-1).method, "review");
  const transformer = thread.run("transformer", 1, pixels).at(-1);
  for (const [index, value] of reviewed.at(-1).scores.entries()) {
    assert.equal(value, cnn.scores[index] * .45 + transformer.scores[index] * .55);
  }
  assert.equal(thread.scripts.length, 2);
  assert.notDeepEqual(thread.run("cnn", 2, packedFrame(7)).at(-1).scores, cnn.scores);
});

test("a failed second pass preserves the available CNN result", () => {
  const thread = worker({ missingSecond: true });
  const pixels = packedFrame(0);
  const cnn = thread.run("cnn", 1, pixels).at(-1);
  const reviewed = thread.run("review", 1, pixels, { cnnWeight: .45, secondPassBelow: 1 }).at(-1);
  assert.equal(reviewed.method, "fallback");
  assert.deepEqual(reviewed.scores, cnn.scores);
});
