const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = vm.createContext({ window: {} });
for (const file of ["tiles-layouts.js", "tiles-daily.js", "tiles-rules.js", "tiles-session.js", "survivor-rules.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
}
const tiles = context.window.RoamTilesRules;
const sessions = context.window.RoamTilesSession;
const daily = context.window.RoamTilesDaily;
const survival = context.window.RoamSurvivalRules;
const card = (id, type, x, z = 0) => ({ id, type, x, y: 0, z, removed: false });
const slot = (type) => ({ type });

test("leaving immediately grants no currency or record, and a played round earns its kills", () => {
  const run = { time: 0.1, kills: 0, level: 1 };
  const empty = survival.settleRun(run, "retired", "normal", "卡卡西", null);
  assert.equal(empty.earned, 0);
  assert.equal(empty.record, null);
  const played = survival.settleRun({ time: 65, kills: 15, level: 2 }, "retired", "normal", "卡卡西", null);
  assert.equal(played.earned, 2);
  assert.equal(played.best.score, 230);
});

test("defeat and victory keep their awards, while mode records preserve an older overall best", () => {
  const legacy = { score: 5000, time: 310, kills: 180, role: "罗小黑" };
  const run = { time: 125, kills: 70, level: 5 };
  const lost = survival.settleRun(run, "defeated", "frenzy", "带土", legacy);
  assert.equal(lost.earned, 25);
  assert.equal(lost.record.score, 5000);
  assert.equal(lost.record.modes.frenzy.score, 900);
  const won = survival.settleRun(run, "won", "normal", "炭治郎", lost.record);
  assert.equal(won.earned, 100);
  assert.equal(won.record.modes.normal.score, 2900);
  assert.equal(won.record.modes.frenzy.role, "带土");
  const lower = survival.settleRun(run, "defeated", "normal", "炭治郎", won.record);
  assert.equal(lower.record, won.record);
  assert.equal(lower.best.score, 2900);
});

test("a timed dodge charges once per dash, only in the opening window", () => {
  const state = { player: { dash: 0.15, dodgeReady: true }, energy: 91, dodges: 0 };
  assert.equal(survival.rewardTimedDodge(state), true);
  assert.equal(survival.rewardTimedDodge(state), false);
  assert.equal(state.energy, 100);
  assert.equal(state.dodges, 1);
  state.energy = 0;
  state.player = { dash: 0.04, dodgeReady: true };
  assert.equal(survival.rewardTimedDodge(state), false);
  state.player = { dash: 0.15, dodgeReady: false };
  assert.equal(survival.rewardTimedDodge(state), false);
  state.player.dodgeReady = true;
  assert.equal(survival.rewardTimedDodge(state), true);
  assert.equal(state.energy, 12);
});

test("fast shots and dashes intersect during a frame, including a stationary overlap", () => {
  assert.equal(survival.crossedHitbox(-19, 0, 19, 0, 16), true);
  assert.equal(survival.crossedHitbox(-19, 17, 19, 17, 16), false);
  assert.equal(survival.crossedHitbox(16, 0, 16, 0, 16), true);
  assert.equal(survival.crossedHitbox(17, 0, 28, 0, 16), false);
});

test("with one slot left, a hint only recommends an immediate triple", () => {
  const tray = ["leaf", "leaf", "fire", "water", "moon", "bell"].map(slot);
  const gamble = card(1, "scroll", 2);
  const match = card(2, "leaf", 3);
  assert.equal(tiles.chooseHint([gamble], tray), null);
  assert.equal(tiles.chooseHint([gamble, match], tray).tile, match);
  assert.equal(tiles.chooseHint([gamble, match], tray).held, 2);
});

test("with two slots left, a hint can unlock a third tile on the next move", () => {
  const tray = ["leaf", "leaf", "fire", "water", "moon"].map(slot);
  const blocked = card(1, "leaf", 0);
  const releasesMatch = card(2, "bell", 0, 1);
  const deadEnd = card(3, "scroll", 2);
  const hint = tiles.chooseHint([deadEnd, blocked, releasesMatch], tray);
  assert.equal(hint.tile, releasesMatch);
  assert.equal(hint.next, blocked);
  assert.equal(hint.releases, 1);
  assert.equal(tiles.chooseHint([deadEnd], tray), null);
});

test("five-slot hints account for seals and won't point to an immediate loss", () => {
  const tray = ["leaf", "leaf", "fire", "water"].map(slot);
  const lockedMatch = { ...card(0, "leaf", 0), seal: 2 };
  const other = card(1, "fire", 2);
  assert.equal(tiles.chooseHint([other, lockedMatch], tray, 5, 1), null);
  assert.equal(tiles.chooseHint([other, lockedMatch], tray, 5, 2).tile, lockedMatch);
  assert.equal(tiles.blocked(lockedMatch, [other, lockedMatch], 1), true);
  assert.equal(tiles.blocked(lockedMatch, [other, lockedMatch], 2), false);
});

test("all six layouts support legal seeded solves and hints never advise an immediate loss", () => {
  for (const level of tiles.levels) {
    for (const seed of Array.from({ length: 24 }, (_, i) => 114 + 2711 * i)) {
      const board = tiles.generate(level.id, seed);
      let tray = [];
      let clears = 0;
      let peak = 0;
      assert.equal(board.tiles.filter((tile) => tile.seal).length, level.seals);
      assert.equal(new Set(board.tiles.map((tile) => tile.type)).size, level.palette);
      for (const [move, id] of board.solution.entries()) {
        const tile = board.tiles[id];
        assert.equal(tiles.blocked(tile, board.tiles, clears), false);
        if (move % 13 === 0 || tray.length === level.slots - 1) {
          const hint = tiles.chooseHint(board.tiles, tray, level.slots, clears);
          assert.ok(hint, `Level ${level.id}, seed ${seed}, move ${move}`);
          assert.equal(tiles.blocked(hint.tile, board.tiles, clears), false);
          assert.ok(tray.length < level.slots - 1 || hint.held === 2);
        }
        tile.removed = true;
        tray.push(slot(tile.type));
        if (tray.filter((item) => item.type === tile.type).length === 3) {
          tray = tray.filter((item) => item.type !== tile.type);
          clears++;
        }
        peak = Math.max(peak, tray.length);
        assert.ok(tray.length < level.slots);
      }
      assert.equal(tray.length, 0);
      assert.ok(board.tiles.every((tile) => tile.removed));
      if (level.id > 1) assert.equal(peak, level.slots - 1);
    }
  }
});

test("a second-level shuffle fits six slots and preserves every remaining symbol", () => {
  const board = tiles.generate(2, 114);
  const tray = [];
  for (const id of board.solution.slice(0, 3)) {
    board.tiles[id].removed = true;
    tray.push({ id, type: board.tiles[id].type });
  }
  const reshuffled = tiles.reshuffle(board.tiles, tray, 18, 6);
  assert.ok(reshuffled);
  const histogram = (list) => JSON.stringify(list.filter((tile) => !tile.removed).map((tile) => tile.type).sort());
  assert.equal(histogram(reshuffled.tiles), histogram(board.tiles));
  let held = [...tray];
  for (const id of reshuffled.solution) {
    const tile = reshuffled.tiles[id];
    assert.equal(tiles.blocked(tile, reshuffled.tiles), false);
    tile.removed = true;
    held.push(tile);
    if (held.filter((item) => item.type === tile.type).length === 3)
      held = held.filter((item) => item.type !== tile.type);
    assert.ok(held.length < 6);
  }
  assert.equal(held.length, 0);
  assert.equal(tiles.reshuffle(board.tiles, ["leaf", "moon", "star", "fire", "water"].map(slot), 18, 6), null);
});

test("resuming round restores seal thresholds; prior saves retain the seven-slot rules", () => {
  const late = tiles.generate(6, 114);
  const saved = sessions.capture({ ...late, level: 6, seed: 114, tray: [], moves: 0, clears: 0,
    tools: { undo: 0, hint: 0, shuffle: 0 }, toolsUsed: 0, elapsed: 10,
  });
  const restored = sessions.restore(JSON.parse(JSON.stringify(saved)));
  assert.equal(restored.classic, false);
  assert.deepEqual(restored.tiles, late.tiles);
  const duplicateSeal = { ...saved, seals: [saved.seals[0], ...saved.seals.slice(0, -1)] };
  assert.equal(sessions.restore(duplicateSeal), null);
  const early = tiles.generate(2, 114);
  early.tiles[early.solution[0]].removed = true;
  const last = early.tiles[early.solution[0]];
  for (const version of [1, 2]) {
    const original = { version, level: 2, seed: 114, types: early.tiles.map((tile) => tile.type),
      tray: [last.id], removed: [last.id], moves: 1, clears: 0, elapsed: 1000,
      history: [], tools: { undo: 2, hint: 2, shuffle: 1 }, toolsUsed: 0 };
    const migrated = sessions.restore(original);
    assert.equal(migrated.classic, true);
    assert.equal(migrated.tray[0].id, last.id);
    assert.equal(sessions.settings(migrated.level, migrated.classic).slots, 7);
    assert.equal(sessions.capture(migrated).version, 2);
  }
});

test("seven daily layouts rotate with deterministic, legally solvable short deals", () => {
  const layouts = new Set();
  const counts = new Set();
  for (let index = 0; index < 28; index++) {
    const date = new Date(Date.UTC(2026, 10, 23 + index)).toISOString().slice(0, 10);
    const round = daily.forDate(date);
    assert.deepEqual(round, daily.forDate(date));
    const config = tiles.levelInfo(round.level);
    const board = tiles.generate(round.level, round.seed);
    layouts.add(round.level);
    counts.add(board.tiles.length);
    assert.ok(board.tiles.length >= 30 && board.tiles.length <= 66);
    assert.equal(board.tiles.length, config.count);
    assert.equal(board.tiles.filter((tile) => tile.seal).length, config.seals, date);
    assert.deepEqual(board, tiles.generate(round.level, round.seed));
    let tray = [], clears = 0;
    for (const id of board.solution) {
      const tile = board.tiles[id];
      assert.equal(tiles.blocked(tile, board.tiles, clears), false, date);
      tile.removed = true;
      tray.push(tile.type);
      if (tray.filter((type) => type === tile.type).length === 3) {
        clears++;
        tray = tray.filter((type) => type !== tile.type);
      }
      assert.ok(tray.length < config.slots, date);
    }
    assert.equal(clears, config.count / 3);
    assert.equal(tray.length, 0);
  }
  assert.equal(layouts.size, 7);
  assert.equal(counts.size, 7);
  assert.equal(daily.forDate("2026-02-30"), null);
});

test("daily saves restore their board and reject mismatched dates or seeds", () => {
  const round = daily.forDate("2026-11-29");
  const board = tiles.generate(round.level, round.seed);
  const first = board.tiles[board.solution[0]];
  first.removed = true;
  const saved = sessions.capture({
    ...round, ...board, tray: [first], moves: 1, clears: 0, toolsUsed: 0, elapsed: 150,
    tools: tiles.levelInfo(round.level).tools, history: [],
  });
  const restored = sessions.restore(JSON.parse(JSON.stringify(saved)));
  assert.equal(saved.version, 4);
  assert.equal(restored.day, round.day);
  assert.equal(restored.tray[0].id, first.id);
  assert.deepEqual(restored.tiles, board.tiles);
  assert.equal(sessions.restore({ ...saved, day: "2026-11-30" }), null);
  assert.equal(sessions.restore({ ...saved, seed: saved.seed + 1 }), null);
  assert.equal(sessions.restore({ ...saved, version: 3 }), null);
});

const option = (kind, id) => ({ kind, id });
const weapon = "lightning";
const talent = survival.specs[weapon].pair;
const state = (level, support) => ({
  weapons: { [weapon]: level }, passives: { [talent]: support }, evolved: new Set(),
});

test("weapon evolution is kept available and reroll adds a previously absent choice", () => {
  const evolve = option("evolve", weapon);
  const choices = [evolve, option("weapon", "water"), option("weapon", "orbit"),
    option("passive", "health"), option("weapon", "meteor")];
  const roll = survival.chooseUpgrades(choices, state(5, 2), [], () => 0);
  const replaced = survival.chooseUpgrades(choices, state(5, 2), roll, () => 0);
  assert.equal(roll.length, 3);
  assert.equal(replaced[0], evolve);
  assert.ok(replaced.some((item) => !roll.includes(item)));
  assert.equal(new Set(replaced).size, replaced.length);
  assert.equal(survival.chooseUpgrades(roll, state(5, 2), roll), roll);
});

test("upgrades show the next actual pairing and keep at least one path for the current build", () => {
  const upgrade = option("weapon", weapon);
  const passive = option("passive", talent);
  assert.equal(survival.evolutionProgress(state(4, 2), upgrade).level, 5);
  assert.equal(survival.evolutionProgress(state(5, 1), passive).talent, 2);
  assert.equal(survival.evolutionProgress(state(3, 0), option("heal", "heal")), null);
  const choices = [option("weapon", "water"), passive, upgrade, option("weapon", "orbit")];
  assert.equal(survival.chooseUpgrades(choices, state(4, 1), [], () => .5)[0], passive);
  const evolved = state(5, 2);
  evolved.evolved.add(weapon);
  assert.equal(survival.evolutionProgress(evolved, passive), null);
});

test("every starting character can refine its own weapon in the first upgrade", () => {
  for (const role of survival.roles) {
    const build = { weapons: { [role.weapon]: 1 }, passives: {}, evolved: new Set() };
    const own = option("weapon", role.weapon);
    const alternatives = Object.keys(survival.specs)
      .filter((id) => id !== role.weapon)
      .map((id) => option("weapon", id));
    const offered = survival.chooseUpgrades([...alternatives, own], build, [], () => .3);
    assert.equal(offered[0], own);
    assert.equal(survival.evolutionProgress(build, own).level, 2);
  }
});
