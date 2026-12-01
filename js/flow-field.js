/* 四邻域距离场。地形层与设施层分别计算，使封路后的敌人拆墙而不穿越河道。 */
(() => {
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function create(cols, rows, root, blocked) {
    const field = new Int32Array(cols * rows);
    field.fill(-1);
    const queue = new Int32Array(cols * rows);
    let head = 0,
      tail = 0;
    queue[tail++] = root;
    field[root] = 0;
    while (head < tail) {
      const cell = queue[head++],
        x = cell % cols,
        y = Math.floor(cell / cols);
      const distance = field[cell] + 1;
      for (const [dx, dy] of directions) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const next = ny * cols + nx;
        if (field[next] >= 0 || blocked.has(next)) continue;
        field[next] = distance;
        queue[tail++] = next;
      }
    }
    return field;
  }
  window.RoamFlowField = { create };
})();
