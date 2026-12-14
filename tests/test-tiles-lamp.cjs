const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const context = vm.createContext({ window: {} });
for (const name of ["layouts", "daily", "rules", "session"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/tiles-" + name + ".js"), "utf8"), context);
}
const { RoamTilesRules: rules, RoamTilesSession: session } = context.window;

test("lamps last three picks, a last-pick triple keeps the chain and a miss retains the peak", () => {
  const pick = rules.advanceLamp;
  const first = pick(undefined, true);
  const lastChance = pick(pick(first, false), false);
  assert.equal(lastChance.left, 1);
  const two = pick(lastChance, true);
  assert.deepEqual({ ...two }, { left: 3, chain: 2, peak: 2 });
  const off = pick(pick(pick(two, false), false), false);
  assert.deepEqual({ ...off }, { left: 0, chain: 0, peak: 2 });
  assert.deepEqual({ ...pick(off, true) }, { left: 3, chain: 1, peak: 2 });
  assert.deepEqual({ ...first }, { left: 3, chain: 1, peak: 1 });
});

test("preview only shows the newly uncovered layer, never still sealed cards or a deeper layer", () => {
  const board = [
    [0, 3], [1, 3], [.45, 2], [0, 2, 2], [0, 1], [-.52, 2],
  ].map(([x, z, seal], id) => ({ x, y: 0, z, id, seal }));
  const graph = rules.coverGraph(board);
  assert.deepEqual(Array.from(rules.willUncover(board, graph, 0, 1)), [5]);
  assert.deepEqual(Array.from(rules.willUncover(board, graph, 0, 2)), [3, 5]);
  assert.equal(graph.counts[2], 2);
});

test("resume preserves combo and undo snapshots, ignoring unusable optional records", () => {
  const { tiles, solution } = rules.generate(1, 17);
  const ids = solution.slice(0, 6);
  ids.forEach((id) => { tiles[id].removed = true; });
  const lamp = { chain: 2, peak: 2, left: 3 };
  const before = {
    tray: ids.slice(3,5).map(id => tiles[id]), moves: 5, clears: 1,
    removed: tiles.map(t => t.removed && t.id !== ids[5]),
    lamp: { chain: 1, peak: 1, left: 1 },
  };
  const saved = session.capture({ level: 1, seed: 17, moves: 6, clears: 2, tray: [],
    tiles, lamp, history: [before], tools: rules.levelInfo(1).tools, toolsUsed: 0, elapsed: 900 });
  const resumed = session.restore(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual({ ...resumed.lamp }, lamp);
  assert.deepEqual({ ...resumed.history[0].lamp }, before.lamp);
  for (const invalid of [undefined, { ...lamp, left: 4 }, { ...lamp, peak: 5 }, { ...lamp, chain: 0 }]) {
    const legacy = session.restore({ ...saved, lamp: invalid });
    assert.equal(legacy.moves, 6);
    assert.equal(legacy.lamp, undefined);
  }
});
