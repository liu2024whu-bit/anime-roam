const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({ window: {} });
for (const name of ["tiles-layouts", "tiles-daily", "tiles-rules"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), context);
}
const rules = context.window.RoamTilesRules;
const tile = (id, type, x, z, seal = 0) => ({ id, type, x, y: 0, z, seal, removed: true });

test("a review offers a legal three-pick route through blockers without changing the lost board", () => {
  const tiles = [tile(0, "fan", 0, 0), tile(1, "fire", 0, 1), tile(2, "bolt", 0, 2)];
  const start = { removed: [false, false, false], tray: [{ type: "fan" }, { type: "fan" }], clears: 1 };
  assert.deepEqual(Array.from(rules.practiceLine(tiles, start, 5)), [2, 1, 0]);
  assert.deepEqual(Array.from(rules.practiceLine(tiles, start, 4)), []);
  assert.deepEqual(tiles.map((item) => item.removed), [true, true, true]);
  assert.deepEqual(start.removed, [false, false, false]);
});

test("a sealed or previously removed match is never offered for practice", () => {
  const tiles = [tile(0, "fan", 0, 0, 2), tile(1, "fan", 1, 0)];
  const start = { removed: [false, true], tray: [{ type: "fan" }, { type: "fan" }], clears: 1 };
  assert.deepEqual(Array.from(rules.practiceLine(tiles, start, 3)), []);
  assert.deepEqual(Array.from(rules.practiceLine(tiles, { ...start, clears: 2 }, 3)), [0]);
});
