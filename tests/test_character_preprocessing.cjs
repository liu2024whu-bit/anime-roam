const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const file = path.join(__dirname, "..", "insights", "remote-sensing", "inference-worker.js");
const runtime = vm.createContext({ self: { addEventListener() {} } });
vm.runInContext(fs.readFileSync(file, "utf8"), runtime);

test("published grouped results match the weights, inference code, class order and thresholds", {
  skip: !fs.existsSync(path.resolve(__dirname, "../insights/character-recognition/data/web_characters.js")) && "需本地分类权重",
}, () => {
  const folder = path.resolve(__dirname, "../insights/character-recognition/data");
  const { classes, rejectId, thresholds, groupedReview } = require(path.join(folder, "manifest.json"));
  const digest = createHash("sha256");
  for (const source of [path.join(folder, "web_characters.js"), file])
    digest.update(fs.readFileSync(source, "utf8").replace(/\r\n/g, "\n"));
  digest.update(JSON.stringify([classes.map(row => row.id), rejectId, thresholds.score, thresholds.gap]));
  assert.equal(digest.digest("hex"), groupedReview.pipelineSha256, "模型或复核规则变动，请先用分组图集重新计分");
});

test("character review requires a confident match in both views and skips rejected first views", () => {
  const testRuntime = vm.createContext({ self: { addEventListener() {} } });
  vm.runInContext(fs.readFileSync(file, "utf8"), testRuntime);
  const seen = [];
  testRuntime.mobileFeatures = (_model, image) => {
    seen.push(Array.from(image.data));
    return [];
  };
  testRuntime.mobileScores = model => model.second;
  const frame = () => ({ size: 2, data: Float32Array.of(1, 2, 3, 4) });
  const gate = { rejectIndex: 2, score: .45, gap: .28 };
  const model = { second: [2, 0, -1] };
  assert.equal(testRuntime.reviewedCharacter(model, frame(), [.1, .1, .8], gate), -1);
  assert.equal(testRuntime.reviewedCharacter(model, frame(), [.48, .42, .1], gate), -1);
  assert.equal(seen.length, 0);
  assert.equal(testRuntime.reviewedCharacter(model, frame(), [.85, .05, .1], gate), 0);
  assert.deepEqual(seen[0], [2, 1, 4, 3]);
  assert.equal(testRuntime.reviewedCharacter({ second: [0, 2, -1] }, frame(), [.85, .05, .1], gate), -1);
});

test("the browser downsampler follows Pillow bilinear filtering and channel orientation", () => {
  const side = 12;
  const pixels = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      pixels.set([(x + y) % 2 * 255, x * 20, y * 20, 255], (y * side + x) * 4);
    }
  }
  // Reference produced by Pillow's RGB resize with Image.Resampling.BILINEAR.
  const checker = [
    128, 128, 128, 128,
    128, 126, 129, 128,
    128, 129, 126, 128,
    128, 128, 128, 128,
  ];
  const gradient = [25, 80, 140, 195];
  const result = runtime.resizeFrame(pixels, side, 4);
  assert.equal(result.length, 4 * 4 * 4);
  for (let index = 0; index < 16; index++) {
    const offset = index * 4;
    assert.ok(Math.abs(result[offset] - checker[index]) <= 1, "checkerboard rounding at pixel " + index);
    assert.equal(result[offset + 1], gradient[index % 4]);
    assert.equal(result[offset + 2], gradient[Math.floor(index / 4)]);
    assert.equal(result[offset + 3], 255);
  }
});

test("depthwise convolution applies each kernel only to its own image channel", () => {
  const model = { tensors: new Map([
    ["depthwise.weight", { shape: [2, 1, 1, 1], data: Float32Array.of(2, -1) }],
    ["depthwise.bias", { data: Float32Array.of(0, 3) }],
  ]) };
  const input = { channels: 2, size: 2, data: Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8) };
  const result = runtime.conv(model, "depthwise", input, 1, null, 2);
  assert.deepEqual(Array.from(result.data), [2, 4, 6, 8, -2, -3, -4, -5]);
});

test("pointwise projection retains per-channel Float32 rounding on even and odd feature grids", () => {
  const inputs = 9, outputs = 3;
  const weights = Float32Array.from({ length: inputs * outputs }, (_, i) => Math.sin(i + .7));
  const biases = Float32Array.of(-.25, .15, 2);
  const model = { tensors: new Map([
    ["project.weight", { shape: [outputs, inputs, 1, 1], data: weights }],
    ["project.bias", { data: biases }],
  ]) };
  for (const size of [2, 3, 4]) {
    const area = size * size;
    const pixels = Float32Array.from({ length: inputs * area }, (_, i) => Math.cos(i * 3.7));
    const expected = Float32Array.from({ length: outputs * area }, (_, i) => {
      const channel = Math.floor(i / area);
      let sum = biases[channel];
      for (let k = 0; k < inputs; k++)
        sum = Math.fround(sum + weights[channel * inputs + k] * pixels[k * area + i % area]);
      return sum;
    });
    const result = runtime.conv(model, "project", { channels: inputs, size, data: pixels });
    assert.deepEqual(Array.from(result.data), Array.from(expected));
  }
});

test("a character model pack can decode per-channel weights and exact biases", () => {
  const worker = fs.readFileSync(file, "utf8");
  const self = { addEventListener() {} };
  const runtime = vm.createContext({
    self, atob,
    importScripts() {
      self.landCoverPack = {
        version: 1, architecture: "mobilenet-v3", size: 128, structure: {},
        tensors: {
          "layer.weight": { shape: [2, 1, 1, 1], offset: 0, scale: [.25, .5] },
          "layer.bias": { shape: [2], floats: [0.125, -0.25] },
        },
        values: Buffer.from([8, 252]).toString("base64"),
      };
    },
  });
  vm.runInContext(worker, runtime);
  const { tensors } = runtime.load("characters");
  assert.deepEqual(Array.from(tensors.get("layer.weight").data), [2, -2]);
  assert.deepEqual(Array.from(tensors.get("layer.bias").data), [.125, -.25]);
});
