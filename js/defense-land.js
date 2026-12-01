/* 地块与拖线的纯规则；坐标、费用和稀疏状态不依赖画布或存储。 */
(() => {
  const COLS = 64, ROWS = 48, STEP = 50;
  const kinds = {
    brush: { name: "灌木", cost: 6, tile: 12 },
    rubble: { name: "碎石", cost: 10, tile: 7 },
  };
  const key = ({ gx, gy }) => gy * COLS + gx;
  const cell = (index) => ({ gx: index % COLS, gy: Math.floor(index / COLS) });
  const center = ({ gx, gy }) => ({ x: gx * STEP + 25, y: gy * STEP + 25 });
  function line(a, b) {
    let gx = a.gx, gy = a.gy;
    const dx = Math.abs(b.gx - gx), dy = Math.abs(b.gy - gy),
      sx = Math.sign(b.gx - gx), sy = Math.sign(b.gy - gy);
    let error = dx - dy;
    const result = [{ gx, gy }];
    // Four-neighbour steps keep diagonal walls connected as well as fast drags.
    while (gx !== b.gx || gy !== b.gy) {
      if ((error > 0 && gx !== b.gx) || gy === b.gy) {
        gx += sx;
        error -= dy;
      } else {
        gy += sy;
        error += dx;
      }
      result.push({ gx, gy });
    }
    return result;
  }
  function normalize(value) {
    const result = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return result;
    for (const [index, kind] of Object.entries(value)) {
      const n = Number(index), p = cell(n);
      if (Number.isInteger(n) && p.gx >= 4 && p.gx < COLS - 4 &&
          p.gy >= 4 && p.gy < ROWS - 4 && Object.hasOwn(kinds, kind)) result[n] = kind;
    }
    return result;
  }
  function generate(seed, fixed, nodes, base = { x: 1625, y: 1225 }) {
    const result = {}, shift = ((seed || 1) % 13) / 31;
    for (let patch = 0; patch < 10; patch++) {
      const angle = patch * Math.PI / 5 + shift,
        radius = 350 + (patch % 3) * 115,
        gx = Math.floor((base.x + Math.cos(angle) * radius) / STEP),
        gy = Math.floor((base.y + Math.sin(angle) * radius) / STEP);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) {
        const p = { gx: gx + dx, gy: gy + dy }, c = center(p), index = key(p);
        if (p.gx < 5 || p.gx >= COLS - 5 || p.gy < 5 || p.gy >= ROWS - 5 ||
            fixed.has(index) || Math.hypot(c.x - base.x, c.y - base.y) < 300 ||
            nodes.some((n) => Math.hypot(c.x - n.x, c.y - n.y) < 110)) continue;
        result[index] = patch % 3 === 2 ? "rubble" : "brush";
      }
    }
    return result;
  }
  function assess(cells, tool, land, types, valid, gold) {
    const entries = cells.map((p) => {
      const kind = land[key(p)], cost = tool === "clear" ? kinds[kind]?.cost || 0 : types[tool]?.cost || 0;
      return { ...p, kind, cost, valid: Boolean(valid(p, tool)) };
    });
    const accepted = entries.filter((p) => p.valid),
      cost = accepted.reduce((n, p) => n + p.cost, 0);
    return { entries, accepted, invalid: entries.length - accepted.length, cost,
      affordable: cost <= gold + 1e-6 };
  }
  function route(field, start) {
    let index = key(start);
    if (field[index] < 0) return [];
    const result = [center(start)];
    for (let steps = 0; field[index] > 0 && steps < COLS * ROWS; steps++) {
      const p = cell(index);
      let next = index;
      for (const [gx, gy] of [[p.gx + 1, p.gy], [p.gx - 1, p.gy], [p.gx, p.gy + 1], [p.gx, p.gy - 1]]) {
        if (gx < 0 || gx >= COLS || gy < 0 || gy >= ROWS) continue;
        const n = gy * COLS + gx;
        if (field[n] >= 0 && field[n] < field[next]) next = n;
      }
      if (next === index) break;
      index = next;
      result.push(center(cell(index)));
    }
    return result;
  }
  window.RoamDefenseLand = { kinds, key, cell, center, line, normalize, generate, assess, route };
})();
