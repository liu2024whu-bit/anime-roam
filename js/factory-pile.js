/* 草垛与藏针位置的纯规则；旧档使用原布局，新草垛按种子分散藏针。 */
const gridStep = .78;
const columnKey = (x, z) => x + "," + z;
const cellColumn = ({ x, z }) => columnKey(Math.round(x / gridStep), Math.round(z / gridStep));

export function pileColumns(cells) {
  const layers = new Map(), surface = new Map();
  for (const cell of cells) {
    const key = cellColumn(cell);
    const column = layers.get(key);
    if (column) column.push(cell);
    else layers.set(key, [cell]);
    if (cell.qty > 0) surface.set(key, cell);
  }
  function clear(cell) {
    const key = cellColumn(cell);
    if (surface.get(key) !== cell) return;
    const next = layers.get(key).findLast(({ qty }) => qty > 0);
    if (next) surface.set(key, next);
    else surface.delete(key);
  }
  function near(center, radius, surfaceOnly) {
    if (!radius) return !surfaceOnly || surface.get(cellColumn(center)) === center ? [center] : [];
    const cx = Math.round(center.x / gridStep), cz = Math.round(center.z / gridStep);
    const reach = radius + .4;
    const limit = Math.ceil(reach / gridStep);
    const entries = [];
    for (let z = cz - limit; z <= cz + limit; z++) for (let x = cx - limit; x <= cx + limit; x++) {
      const distance = Math.hypot(x * gridStep - center.x, z * gridStep - center.z);
      if (distance >= reach) continue;
      const column = columnKey(x, z);
      const top = surface.get(column);
      if (!top) continue;
      for (const cell of surfaceOnly ? [top] : layers.get(column)) {
        if (cell.qty > 0 && Math.abs(cell.y - center.y) < .8) entries.push({ cell, distance });
      }
    }
    return entries.sort((a, b) => a.distance - b.distance).map(({ cell }) => cell);
  }
  return { surface, clear, near, top: (cell) => surface.get(cellColumn(cell)) };
}

// 松鼠也必须从表层往下挖。只剩已露出的银针时，不再扣除金穗。
export function diggingLayer(columns, target) {
  if (!target) return null;
  const top = columns.top(target);
  return top && top.y >= target.y ? top : null;
}

// 探测按固定顺序找针，同一根针露出前不会因清理了邻近草料而跳到别处。
export function detectorTarget(cells, columns, needles, delivered, taken) {
  return needles.find((id, index) => !delivered.includes(index) && !taken.includes(index) &&
    diggingLayer(columns, cells[id])) ?? null;
}

export function deepestNeedle(cells, columns, needles, delivered, taken) {
  let target = null;
  let depth = -1;
  for (const [index, id] of needles.entries()) {
    if (delivered.includes(index) || taken.includes(index)) continue;
    const cell = cells[id], top = diggingLayer(columns, cell);
    if (top && top.y - cell.y > depth) {
      target = id;
      depth = top.y - cell.y;
    }
  }
  return target;
}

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
          x: x * gridStep,
          y: y * 0.48 + 0.24,
          z: z * gridStep,
          max: Math.floor((28 + data.stage * 12) * (1 + random() * 0.25)),
        });
    }
  const restore = data.remaining?.length === positions.length;
  const cells = positions.map((position, id) => {
    const qty = restore ? data.remaining[id] : position.max;
    return { ...position, id, qty: Number.isFinite(qty) ? Math.max(0, Math.min(qty, position.max)) : position.max };
  });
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
