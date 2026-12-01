/* 世界外沿入口；设施封路交给原拆墙逻辑，地形不可达时绝不内圈兜底。 */
(() => {
  const sector = (index, day) => (Math.floor(index / 8) + day) % 4;
  function cells(side, cols = 64, rows = 48) {
    if (side === 0 || side === 2)
      return Array.from({ length: rows }, (_, gy) => ({
        gx: side === 0 ? cols - 1 : 0,
        gy,
      }));
    return Array.from({ length: cols }, (_, gx) => ({
      gx,
      gy: side === 1 ? rows - 1 : 0,
    }));
  }
  function choose({
    index = 0,
    day = 0,
    side = sector(index, day),
    terrainFlow,
    occupied = new Set(),
    flying = false,
    random = Math.random,
    cols = 64,
    rows = 48,
    step = 50,
  }) {
    const intendedSide = side;
    for (let offset = 0; offset < 4; offset++) {
      const edge = (side + offset) % 4,
        candidates = cells(edge, cols, rows).filter(
          (cell) => flying || terrainFlow?.[cell.gy * cols + cell.gx] >= 0,
        );
      if (!candidates.length) continue;
      const open = flying
          ? candidates
          : candidates.filter(
              (cell) => !occupied.has(cell.gy * cols + cell.gx),
            ),
        pool = open.length ? open : candidates,
        roll = Math.max(0, Math.min(1 - Number.EPSILON, Number(random()) || 0)),
        cell = pool[Math.floor(roll * pool.length)];
      return {
        ...cell,
        side: edge,
        intendedSide,
        x: edge === 0 ? cols * step : edge === 2 ? 0 : (cell.gx + 0.5) * step,
        y: edge === 1 ? rows * step : edge === 3 ? 0 : (cell.gy + 0.5) * step,
      };
    }
    return null;
  }
  window.RoamDefenseEntry = { sector, cells, choose };
})();
