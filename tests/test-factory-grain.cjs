const assert = require("node:assert/strict");
const test = require("node:test");

test("upgrade sales take only whole grass units needed, across processing levels and fractional coins", async () => {
  const { grassForUpgrade, saleValue } = await import("../js/factory-economy.js");
  assert.equal(grassForUpgrade(18, 10.2, 0), 65);
  assert.equal(grassForUpgrade(18, 18, 0), 0);
  for (let level = 0; level <= 6; level++) {
    for (const balance of [0, 3.15, 9.99, 17.99]) {
      const quantity = grassForUpgrade(18, balance, level);
      assert.ok(balance + saleValue(quantity, level) >= 18 - 1e-8);
      assert.ok(balance + saleValue(quantity - 1, level) < 18 - 1e-8);
    }
  }
});

test("a detector ignores exposed, collected and delivered needles while the squirrel can work on another column", async () => {
  const { detectorTarget, pileColumns } = await import("../js/factory-pile.js");
  const cells = [0, 1, 2, 3].map(id => ({ id, x: id, z: 0, y: .24, qty: 1 }));
  cells.push({ id: 4, x: 0, z: 0, y: .72, qty: 1 });
  const columns = pileColumns(cells);
  const target = () => detectorTarget(cells, columns, [0, 1, 2, 3], [1], [2]);
  assert.equal(target(), 0);
  cells[0].qty = 0;
  columns.clear(cells[0]);
  assert.equal(target(), 0);
  cells[4].qty = 0;
  columns.clear(cells[4]);
  assert.equal(target(), 3);
  cells[3].qty = 0;
  columns.clear(cells[3]);
  assert.equal(target(), null);
});

test("seven heads yield exactly two trades across reloads and old saves", async () => {
  const { grainTrade } = await import("../js/factory-economy.js");
  assert.deepEqual(grainTrade(1, 0), { spent: 0, available: 0, count: 0, price: 90 });
  assert.equal(grainTrade(1, 2).available, 0);
  assert.equal(grainTrade(1, 3).available, 1);
  assert.equal(grainTrade(1, 5, 1).available, 0);
  assert.deepEqual(grainTrade(1, 7, 1), { spent: 1, available: 1, count: 4, price: 90 });
  assert.deepEqual(grainTrade(1, 7, 2), { spent: 2, available: 0, count: 1, price: 90 });
  assert.equal(grainTrade(1, 7, -1).available, 2);
  assert.equal(grainTrade(12, 7, 17).available, 0);
});

test("a squirrel clears only the chosen column and stops on uncovering the needle", async () => {
  const { createPile, pileColumns, diggingLayer, deepestNeedle } = await import("../js/factory-pile.js");
  for (const stage of [1, 5, 11]) {
    const seed = stage * 631;
    const data = { stage, seed, needleLayout: 1 };
    const size = { radius: 10.8, height: 6.8 };
    const { cells, needles } = createPile(data, size);
    const columns = pileColumns(cells);
    const visited = new Set();
    while (visited.size < needles.length) {
      const id = deepestNeedle(cells, columns, needles, [], []);
      const needle = cells[id];
      assert.ok(needle && !visited.has(id));
      const touched = [];
      for (let layer; (layer = diggingLayer(columns, needle));) {
        assert.ok(layer.qty > 0 && layer.y >= needle.y);
        assert.equal(layer.x, needle.x);
        assert.equal(layer.z, needle.z);
        if (touched.length) assert.ok(layer.y < touched.at(-1).y);
        layer.qty = 0;
        touched.push(layer);
        columns.clear(layer);
      }
      assert.equal(touched.at(-1), needle);
      visited.add(id);
      const restored = createPile({ ...data, remaining: cells.map(c => c.qty) }, size);
      assert.equal(diggingLayer(pileColumns(restored.cells), restored.cells[id]), null);
    }
    assert.equal(deepestNeedle(cells, columns, needles, [], []), null);
  }
});

test("a saved or already collected needle cannot be targeted for a second trade", async () => {
  const { createPile, pileColumns, deepestNeedle } = await import("../js/factory-pile.js");
  for (const needleLayout of [undefined, 1]) {
    const { cells, needles } = createPile({ stage: 1, seed: 503, needleLayout }, { radius: 10.8, height: 6.8 });
    const columns = pileColumns(cells);
    assert.equal(deepestNeedle(cells, columns, needles, [1], [0]), needles[2]);
    assert.equal(deepestNeedle(cells, columns, needles, [1, 2], [0]), null);
  }
});

test("golden tufts stay on distinct original surface cells after a harvest and reload", async () => {
  const { createPile } = await import("../js/factory-pile.js");
  for (const stage of [1, 4, 10]) {
    const data = { stage, seed: 1917 + stage };
    const size = { radius: 10.8, height: 6.8 };
    const pile = createPile(data, size);
    assert.equal(pile.golden.length, 7);
    assert.equal(new Set(pile.golden).size, 7);
    for (const id of pile.golden) {
      const tuft = pile.cells[id];
      assert.ok(!pile.cells.some(c => c.x === tuft.x && c.z === tuft.z && c.y > tuft.y));
    }
    const remaining = pile.cells.map(cell => cell.qty);
    remaining[pile.golden[0]] = 0;
    const restored = createPile({ ...data, remaining }, size);
    assert.deepEqual(restored.golden, pile.golden);
    assert.deepEqual(restored.needles, pile.needles);
    assert.equal(restored.cells[restored.golden[0]].qty, 0);
  }
});

test("nearby grass and automated surface matches stay equivalent as columns are cleared", async () => {
  const { createPile, pileColumns } = await import("../js/factory-pile.js");
  const { cells } = createPile({ stage: 8, seed: 231 }, { radius: 13.25, height: 8.8 });
  const columns = pileColumns(cells);
  const center = columns.top({ x: 0, z: 0 });
  const previous = (center, radius, onlySurface) => cells
    .filter(c => c.qty > 0 && Math.hypot(c.x - center.x, c.z - center.z) < radius + .4 &&
      Math.abs(c.y - center.y) < .8 &&
      (!onlySurface || !cells.some(v => v.qty > 0 && v.x === c.x && v.z === c.z && v.y > c.y)))
    .sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z))
    .map(c => c.id);
  for (const radius of [.4, 1.4, 4.2]) for (const onlySurface of [true, false])
    assert.deepEqual(columns.near(center, radius, onlySurface).map(c => c.id), previous(center, radius, onlySurface));
  center.qty = 0;
  columns.clear(center);
  const newTop = columns.top(center);
  assert.ok(newTop.y < center.y);
  assert.deepEqual(columns.near(newTop, 1.4, true).map(c => c.id), previous(newTop, 1.4, true));
  for (const c of cells.filter(c => c.x === center.x && c.z === center.z).reverse()) {
    c.qty = 0;
    columns.clear(c);
  }
  assert.equal(columns.top(center), undefined);
});
