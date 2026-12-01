const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const file = path.join(__dirname, "..", "insights", "remote-sensing", "inference-worker.js");
const runtime = vm.createContext({ self: { addEventListener() {} } });
vm.runInContext(fs.readFileSync(file, "utf8"), runtime);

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
