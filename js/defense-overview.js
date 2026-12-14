/* 营地沙盘。投影和反查共用同一地图范围，来敌方向沿用实际的入场排班。 */
(() => {
  "use strict";
  const sides = ["东", "南", "西", "北"];
  const W = 192, H = 144;

  function forecast(state) {
    if (state.dayPhase === "night" && !state.toSpawn) return null;
    const index = state.dayPhase === "night" ? state.spawned || 0 : 0;
    const side = window.RoamDefenseEntry.sector(index, state.day);
    return { side, name: sides[side] };
  }

  function project(x, y, width, height) {
    return { x: x / width * W, y: y / height * H };
  }
  function locate(x, y, width, height) {
    return {
      x: Math.min(width - 250, Math.max(250, x * width)),
      y: Math.min(height - 200, Math.max(200, y * height)),
    };
  }

  function mount(host, width, height, step, move) {
    host.insertAdjacentHTML("beforeend", `<details id="defense-overview" open>
      <summary><span>营地全图</span><strong></strong></summary>
      <canvas width="384" height="288" tabindex="0"
        aria-label="营地全图。点击或按方向键移动视角，按回车回到核心。"
        title="点击查看，金色为矿脉，青色为设施，红色为来敌"></canvas>
    </details>`);
    const panel = host.querySelector("#defense-overview");
    const caption = panel.querySelector("strong");
    const canvas = panel.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let current;
    const point = (position) => project(position.x, position.y, width, height);

    function shift(event) {
      const rect = canvas.getBoundingClientRect();
      move(locate((event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height, width, height));
    }
    canvas.onpointerdown = (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      shift(event);
    };
    canvas.onpointermove = (event) => {
      if (canvas.hasPointerCapture(event.pointerId)) shift(event);
    };
    canvas.onkeydown = (event) => {
      if (!current) return;
      if (event.key === "Enter") return move(null);
      if (!event.key.startsWith("Arrow")) return;
      event.preventDefault();
      event.stopPropagation();
      const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
      const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
      move(locate((current.x + dx * 300) / width, (current.y + dy * 250) / height, width, height));
    };

    function spot(p, size, color) {
      const { x, y } = point(p);
      ctx.fillStyle = color;
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
    }

    // 跟随 HUD 的刷新节奏。折叠时只更新文字，避免每帧重复绘制。
    function draw(state, terrain, nodes, camera, zoom, viewWidth, viewHeight) {
      current = camera;
      if (!panel.getClientRects().length) return;
      const next = forecast(state);
      const label = next ? (state.dayPhase === "night" ? "下一批" : "首批") + "从" + next.name + "侧来" : "已全部入场";
      if (caption.textContent !== label) caption.textContent = label;
      if (!panel.open) return;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.fillStyle = "#203f37";
      ctx.fillRect(0, 0, W, H);
      const columns = width / step;
      ctx.fillStyle = state.world.id === "rivers" ? "#467475" : "#697054";
      for (const key of terrain) {
        ctx.fillRect(key % columns * W / columns, Math.floor(key / columns) * H * step / height,
          W / columns, H * step / height);
      }
      for (const node of nodes) spot(node, 3, "#edbd68");
      for (const tower of state.towers) {
        if (tower.hp > 0) spot(tower, 3, tower.offline ? "#a99789" : "#a0ead9");
      }
      const core = point(state.base);
      ctx.strokeStyle = "#ffc95b";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(core.x, core.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      spot(state.base, 5, "#fff4c6");
      for (const enemy of state.enemies) {
        if (enemy.hp > 0) spot(enemy, enemy.type === "boss" ? 6 : 3, "#ff8467");
      }
      const center = point(camera);
      const box = project(viewWidth / zoom, viewHeight / zoom, width, height);
      ctx.strokeStyle = "#fff7ccdb";
      ctx.strokeRect(center.x - box.x / 2, center.y - box.y / 2, box.x, box.y);
      if (!next) return;
      const pulse = reducedMotion.matches ? 0 : 2 * Math.sin(4 * state.time);
      const edge = (next.side % 2 ? H : W) / 2;
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate(next.side * Math.PI / 2);
      ctx.translate(edge - 6 + pulse, 0);
      ctx.fillStyle = "#ffb079";
      ctx.beginPath();
      ctx.moveTo(2, -8);
      ctx.lineTo(-5, 0);
      ctx.lineTo(2, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return { draw };
  }
  window.RoamDefenseOverview = { forecast, project, locate, mount };
})();
