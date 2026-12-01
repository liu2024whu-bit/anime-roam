/* 草垛与藏针位置的纯规则；旧档使用原布局，新草垛按种子分散藏针。 */
export function seededRandom(seed) {
  let n = seed;
  return () => {
    n ^= n << 13;
    n ^= n >>> 17;
    n ^= n << 5;
    return (n >>> 0) / 4294967296;
  };
}

function needlePositions(cells, count, seed, layout) {
  const eligible = cells.filter(
    (cell) =>
      cell.y < 1.4 &&
      Math.hypot(cell.x, cell.z) > 3 &&
      Math.hypot(cell.x, cell.z) < 7,
  );
  if (layout !== 1)
    return Array.from(
      { length: count },
      (_, i) => eligible[Math.floor(((i + 0.3) * eligible.length) / count)].id,
    );

  const top = new Map();
  for (const cell of cells) {
    const key = `${cell.x},${cell.z}`;
    top.set(key, Math.max(top.get(key) || 0, cell.y));
  }
  const buried = eligible.filter(
    (cell) => cell.y < 0.74 && top.get(`${cell.x},${cell.z}`) - cell.y >= 0.95,
  );
  const random = seededRandom(seed ^ 0x5ce903b || 1),
    start = random() * Math.PI * 2,
    selected = [];
  for (let i = 0; i < count; i++) {
    const angle = start + (i * Math.PI * 2) / count + (random() - 0.5) * 0.4,
      radius = 3.6 + random() * 2.6,
      target = {
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        y: random() < 0.5 ? 0.24 : 0.72,
      };
    let best = null,
      score = Infinity;
    for (const cell of buried) {
      if (
        selected.some(
          (other) => Math.hypot(other.x - cell.x, other.z - cell.z) < 2.3,
        )
      )
        continue;
      const distance =
        (cell.x - target.x) ** 2 +
        (cell.z - target.z) ** 2 +
        (cell.y - target.y) ** 2 * 1.5;
      if (distance < score) {
        best = cell;
        score = distance;
      }
    }
    if (best) selected.push(best);
  }
  return selected.map((cell) => cell.id);
}

export function createPile(data, { radius, height }) {
  const random = seededRandom(data.seed),
    positions = [],
    extent = Math.ceil(radius);
  for (let z = -extent; z <= extent; z++)
    for (let x = -extent; x <= extent; x++) {
      const distance = Math.sqrt(x * x + z * z);
      if (distance > radius) continue;
      const layers = Math.max(
        1,
        Math.ceil(height * (1 - distance / (radius + 2.2))),
      );
      for (let y = 0; y < layers; y++)
        positions.push({
          x: x * 0.78,
          y: y * 0.48 + 0.24,
          z: z * 0.78,
          max: Math.floor((28 + data.stage * 12) * (1 + random() * 0.25)),
        });
    }
  const restore = data.remaining?.length === positions.length;
  const cells = positions.map((position, id) => ({
    ...position,
    id,
    qty: restore ? data.remaining[id] : position.max,
  }));
  return {
    cells,
    random,
    total: cells.reduce((sum, cell) => sum + cell.max, 0),
    golden: goldenTufts(cells, data.seed, radius),
    needles: needlePositions(
      cells,
      Math.min(6, 2 + data.stage),
      data.seed,
      data.needleLayout,
    ),
  };
}

// Choose the original surface before considering the player's harvest. Cleared
// tufts therefore stay cleared when an older save is opened.
function goldenTufts(cells, seed, radius) {
  const surface = new Map();
  for (const cell of cells) surface.set(cell.x + "," + cell.z, cell);
  const random = seededRandom(seed ^ 0x12e8afd || 1);
  const offset = random() * Math.PI * 2;
  const spots = [];
  for (let i = 0; i < 7; i++) {
    const angle = offset + (i + random() * .35) * Math.PI * 2 / 7;
    const distance = radius * (.34 + random() * .28);
    const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
    let best, score = Infinity;
    for (const cell of surface.values()) {
      const gap = (cell.x - x) ** 2 + (cell.z - z) ** 2;
      if (gap < score) { best = cell; score = gap; }
    }
    if (best && !spots.includes(best.id)) spots.push(best.id);
  }
  return spots;
}
