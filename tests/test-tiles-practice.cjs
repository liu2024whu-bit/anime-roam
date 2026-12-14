const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({ window: {} });
for (const name of ["tiles-layouts", "tiles-daily", "tiles-rules", "tiles-session"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), context);
}
const rules = context.window.RoamTilesRules;
const session = context.window.RoamTilesSession;
const tile = (id, type, x, z, seal = 0) => ({ id, type, x, y: 0, z, seal, removed: true });

test("requesting a specific triple ignores a nearer unrelated match, blocked targets and full slots", () => {
  const tiles = [tile(0, "cat", 0, 0), tile(1, "fan", 2, 0), tile(2, "fire", 2, 1), tile(3, "fan", 4, 0)];
  const state = { removed: tiles.map(() => false), tray: [{ type: "cat" }, { type: "cat" }, { type: "fan" }], clears: 0 };
  const first = rules.practiceLine(tiles, state, 6, "fan");
  assert.deepEqual(Array.from(first), [2, 1, 3]);
  assert.deepEqual(Array.from(rules.practiceLine(tiles, state, 5, "fan")), []);
  assert.deepEqual(Array.from(rules.practiceLine(tiles, state, 5, "cat")), [0]);
  assert.deepEqual(Array.from(rules.practiceLine(tiles, state, 6, "leaf")), []);
  tiles[2].seal = 1;
  assert.deepEqual(Array.from(rules.practiceLine(tiles, state, 6, "fan")), []);
});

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

function tracePicks(level, seed, day = "") {
  const { tiles, solution } = rules.generate(level, seed);
  const { slots, tools } = session.settings(level, false);
  const recent = [];
  let tray = [], clears = 0, moves = 0;
  for (const id of solution.slice(0, 9)) {
    const { type } = tiles[id];
    const before = { removed: tiles.map(tile => tile.removed), tray: [...tray], moves, clears, bridgeFrom: null };
    assert.equal(rules.blocked(tiles[id], tiles, clears), false);
    tiles[id].removed = true;
    moves++;
    tray.push({ id, type });
    const cleared = tray.filter(tile => tile.type === type).length === 3;
    if (cleared) {
      clears++;
      tray = tray.filter(tile => tile.type !== type);
    }
    recent.push({ before, type, cleared, free: slots - tray.length });
  }
  return { day, level, seed, tiles, tray, clears, moves, tools, recent, toolsUsed: 0, elapsed: 2345,
    history: tools.undo ? recent.slice(-tools.undo).map(({ before }) => before) : [] };
}

test("a no-undo daily round carries its latest six picks through save and resume", () => {
  const { level, seed, day } = context.window.RoamTilesDaily.forDate("2026-12-06");
  const round = tracePicks(level, seed, day);
  assert.equal(round.tools.undo, 0);
  const save = session.capture(round);
  assert.equal(save.history.length, 0);
  assert.equal(save.review.length, 6);
  const resumed = session.restore(save);
  assert.deepEqual(JSON.parse(JSON.stringify(resumed.recent)), JSON.parse(JSON.stringify(round.recent.slice(-6))));
  assert.equal(resumed.elapsed, 2345);

  save.review.at(-1).clears = 99;
  const withoutReview = session.restore(save);
  assert.equal(withoutReview.recent.length, 0);
  assert.equal(withoutReview.moves, resumed.moves);
  assert.deepEqual(withoutReview.tray, resumed.tray);
});

test("an older save can reuse its undo positions to recover a partial review", () => {
  const round = tracePicks(2, 1);
  const save = session.capture(round);
  delete save.review;
  const resumed = session.restore(save);
  assert.equal(resumed.history.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(resumed.recent)), JSON.parse(JSON.stringify(round.recent.slice(-2))));
});
