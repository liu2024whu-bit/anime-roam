/* 缓存地形绘制：手绘材质与规则网格分离，战斗时无需重画整张地图。 */
(() => {
  const W = 3200,
    H = 2400,
    STEP = 50,
    COLS = W / STEP,
    TAU = Math.PI * 2;
  function create(images, id, cells, land = {}) {
    const layer = document.createElement("canvas");
    layer.width = W;
    layer.height = H;
    const g = layer.getContext("2d"),
      atlas = images.terrain;
    const cw = atlas?.width / 4,
      ch = atlas?.height / 4;
    function tile(index, x, y, w, h) {
      if (!atlas) return;
      g.drawImage(
        atlas,
        (index % 4) * cw + 1,
        Math.floor(index / 4) * ch + 1,
        cw - 2,
        ch - 2,
        x,
        y,
        w,
        h,
      );
    }
    function pattern(index, size = 144) {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const p = c.getContext("2d");
      p.drawImage(
        atlas,
        (index % 4) * cw + 1,
        Math.floor(index / 4) * ch + 1,
        cw - 2,
        ch - 2,
        0,
        0,
        size,
        size,
      );
      return g.createPattern(c, "repeat");
    }
    if (atlas) {
      g.globalAlpha = 0.88;
      g.fillStyle = pattern(id === "quarry" ? 8 : 0, 170);
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
      // Broad soft edge shadows retain a forest border without hiding usable cells.
      for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
        [0, 0, 310, 0, 0, 0, 310, H],
        [W, 0, W - 310, 0, W - 310, 0, 310, H],
        [0, 0, 0, 260, 0, 0, W, 260],
        [0, H, 0, H - 260, 0, H - 260, W, 260],
      ]) {
        const shade = g.createLinearGradient(x0, y0, x1, y1);
        shade.addColorStop(0, "#173b3380");
        shade.addColorStop(1, "#173b3300");
        g.fillStyle = shade;
        g.fillRect(rx, ry, rw, rh);
      }
    }
    if (id === "rivers") {
      for (let river = 0; river < 2; river++) {
        const center = (y) =>
          river === 0
            ? 1075 + Math.sin(y / 220) * 65
            : 2225 + Math.cos(y / 240) * 65;
        const path = new Path2D();
        for (let y = 0; y <= H; y += 25) {
          if (y === 0) path.moveTo(center(y), y);
          else path.lineTo(center(y), y);
        }
        g.lineJoin = "round";
        g.lineCap = "round";
        g.strokeStyle = "#355e46";
        g.lineWidth = 179;
        g.stroke(path);
        g.strokeStyle = atlas ? pattern(2, 170) : "#6d9990";
        g.lineWidth = 148;
        g.stroke(path);
        g.strokeStyle = atlas ? pattern(3, 175) : "#4f827f";
        g.lineWidth = 96;
        g.stroke(path);
        for (const y of [975, 1575]) {
          const x = center(y);
          g.fillStyle = "#304335";
          g.fillRect(x - 97, y - 79, 194, 158);
          if (atlas) tile(5, x - 94, y - 75, 188, 150);
          else {
            g.fillStyle = "#8a7e58";
            g.fillRect(x - 94, y - 75, 188, 150);
          }
          g.strokeStyle = "#c7bd8b80";
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(x - 92, y - 73);
          g.lineTo(x + 92, y - 73);
          g.moveTo(x - 92, y + 73);
          g.lineTo(x + 92, y + 73);
          g.stroke();
        }
      }
    } else {
      for (const cell of cells) {
        const x = (cell % COLS) * STEP,
          y = Math.floor(cell / COLS) * STEP;
        g.save();
        g.shadowColor = "#19352d80";
        g.shadowBlur = 6;
        g.fillStyle = "#465744";
        g.beginPath();
        g.ellipse(x + 25, y + 30, 31, 28, 0, 0, TAU);
        g.fill();
        g.shadowBlur = 0;
        g.beginPath();
        g.ellipse(x + 25, y + 24, 30, 25, ((cell * 17) % 9) / 20, 0, TAU);
        g.clip();
        if (atlas) tile(6, x - 7, y - 5, 64, 58);
        else {
          g.fillStyle = "#7d8968";
          g.fillRect(x - 6, y - 5, 63, 60);
        }
        g.restore();
      }
    }
    for (const [index, kind] of Object.entries(land)) {
      const spec = window.RoamDefenseLand.kinds[kind];
      if (!spec) continue;
      const x = (Number(index) % COLS) * STEP, y = Math.floor(Number(index) / COLS) * STEP;
      g.save();
      g.shadowColor = "#17342880";
      g.shadowBlur = 5;
      g.fillStyle = kind === "brush" ? "#476435" : "#888466";
      g.beginPath();
      g.roundRect(x + 3, y + 3, 44, 44, kind === "brush" ? 13 : 8);
      g.fill();
      g.shadowBlur = 0;
      g.clip();
      if (atlas) tile(spec.tile, x + 3, y + 3, 44, 44);
      g.restore();
      g.strokeStyle = "#e4d7a887";
      g.lineWidth = 1;
      g.strokeRect(x + 3, y + 3, 44, 44);
    }
    return layer;
  }
  window.RoamDefenseTerrain = { create };
})();
