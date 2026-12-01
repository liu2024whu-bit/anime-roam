const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({ window: {} });
for (const name of ["layouts", "daily", "rules", "session"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/tiles-" + name + ".js"), "utf8"), context);
}
const rules = context.window.RoamTilesRules;
const session = context.window.RoamTilesSession;

test("the last slot only grants a pick of a newly uncovered, playable third copy", () => {
  const tiles = [
    { type: "water", x: 0, y: 0, z: 1 },
    { type: "water", x: 0, y: 0, z: 0 },
    { type: "fire", x: 0, y: .5, z: 0, seal: 2 },
    { type: "fire", x: 3, y: 0, z: 0 },
    { type: "leaf", x: .5, y: 0, z: 0 },
    { type: "moon", x: 1, y: 0, z: 1 },
  ].map((t, id) => ({ ...t, id, removed: false }));
  const held = new Map([["water", 1], ["fire", 2], ["leaf", 2]]);
  assert.deepEqual(Array.from(rules.bridgeTargets(tiles, rules.coverGraph(tiles), tiles[0], held, 0)), [1]);
  held.set("water", 2);
  assert.deepEqual(Array.from(rules.bridgeTargets(tiles, rules.coverGraph(tiles), tiles[0], held, 0)), []);
  tiles[0].removed = true;
  assert.deepEqual(Array.from(rules.bridgeTargets(tiles, rules.coverGraph(tiles), tiles[0], held, 0)), [1]);
  assert.deepEqual(Array.from(rules.bridgeTargets(tiles, rules.coverGraph(tiles), tiles[0], held, 2)), [1, 2]);
});

test("a legal borrowed move round-trips in the current save format; older normal saves still resume", () => {
  const tiles = rules.generate(2, 1).tiles;
  const picks = [135, 126, 110, 136, 127, 128];
  for (const id of picks) tiles[id].removed = true;
  const round = {
    seed: 1, level: 2, classic: false, day: "", tiles, tray: picks.map((id) => tiles[id]),
    moves: 6, clears: 0, tools: session.settings(2, false).tools, toolsUsed: 0, elapsed: 1200,
    history: [], bridgeFrom: 128,
  };
  const saved = session.capture(round);
  assert.equal(session.restore(saved).bridgeFrom, 128);
  assert.equal(session.restore({ ...saved, bridgeFrom: null }), null);
  assert.equal(session.restore({ ...saved, bridgeFrom: 1 }), null);
  assert.equal(session.settings(2, true).bridge, false);
  const previous = { ...saved, removed: picks.slice(0,-1), tray: picks.slice(0,-1), moves: 5 };
  delete previous.bridgeFrom;
  assert.equal(session.restore(previous).bridgeFrom, null);
});
