const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const runtime = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(path.join(root, "insights/image-input.js"), "utf8"), runtime);
const { check } = runtime.window.RoamImageInput;
const limits = { maxMB: 12, maxPixels: 40_000_000 };

test("identifies supported image formats from bytes and corrects an absent or incorrect MIME type", async () => {
  const images = [
    ["insights/remote-sensing/data/intersection.jpg", "image/jpeg"],
    ["assets/game/building-icons-v1.png", "image/png"],
    ["assets/title-art/arcade.webp", "image/webp"],
  ];
  for (const [file, type] of images) {
    const bytes = fs.readFileSync(path.join(root, file));
    const result = await check(new Blob([bytes], { type: "application/octet-stream" }), limits);
    assert.equal(result.source.type, type);
    assert.equal(result.source.size, bytes.length);
    assert.ok(result.width > 0 && result.height > 0);
  }
});

test("rejects an empty, mislabeled, or over-limit image before it can reach a decoder", async () => {
  await assert.rejects(check(new Blob(), limits), /图片为空/);
  await assert.rejects(check(new Blob(["plain text"], { type: "image/png" }), limits), /请选择 JPG/);
  const sample = new Blob([fs.readFileSync(path.join(root, "insights/remote-sensing/data/intersection.jpg"))]);
  await assert.rejects(check(sample, { ...limits, maxPixels: 100 }), /图片像素过大/);
  await assert.rejects(check(sample, { ...limits, maxMB: 0.0001 }), /图片文件超过/);
});
