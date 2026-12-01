const assert = require("node:assert/strict");
const test = require("node:test");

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
