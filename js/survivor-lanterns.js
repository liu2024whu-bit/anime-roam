/* 一场可绕开的逐灯挑战。倒计时只走游戏时钟，暂停和选招都不扣时间。 */
(() => {
  "use strict";
  const period = 60, duration = 12, radius = 42, tau = 2 * Math.PI;
  const create = () => ({ next: 10, until: 0, points: [], completed: 0 });

  // 贴边时把弧线放到场内，三盏灯保持间距，角色不必越过地图边界。
  function place(player, width, height) {
    const dx = player.x < 330 ? 1 : player.x > width - 330 ? -1 : 0;
    const dy = player.y < 330 ? 1 : player.y > height - 330 ? -1 : 0;
    const angle = dx || dy ? Math.atan2(dy, dx) : player.dir;
    return [-0.71, 0, 0.71].map((offset, i) => {
      const r = i === 1 ? 288 : 198;
      return { x: player.x + Math.cos(angle + offset) * r,
        y: player.y + Math.sin(angle + offset) * r, lit: false };
    });
  }

  function step(state, width, height) {
    const { lanterns, player, time } = state;
    if (time >= lanterns.next) {
      lanterns.points = place(player, width, height);
      lanterns.until = time + duration;
      lanterns.next = time + period;
      return "start";
    }
    if (!lanterns.points.length) return;
    if (time >= lanterns.until) {
      lanterns.points = [];
      return "timeout";
    }
    const light = lanterns.points.find((p) =>
      !p.lit && (p.x - player.x) ** 2 + (p.y - player.y) ** 2 <= radius ** 2);
    if (!light) return;
    light.lit = true;
    if (lanterns.points.some((p) => !p.lit)) return "lit";
    lanterns.completed++;
    lanterns.points = [];
    player.dashCD = 0;
    for (const gem of state.gems) gem.pull = true;
    return "complete";
  }

  // 纸灯的朱漆、灯骨和穗线只画一次，战斗中复用透明画布。
  function paintLamp() {
    const stamp = document.createElement("canvas");
    stamp.width = stamp.height = 192;
    const c = stamp.getContext("2d");
    c.translate(96, 96);
    c.scale(2, 2);
    const glow = c.createRadialGradient(0, 0, 8, 0, 0, 46);
    glow.addColorStop(0, "#ffd86798");
    glow.addColorStop(1, "#ffbe4a00");
    c.fillStyle = glow;
    c.fillRect(-46, -46, 92, 92);
    const lacquer = c.createRadialGradient(-3, -3, 0, 0, 0, 19);
    lacquer.addColorStop(0, "#fff6ba");
    lacquer.addColorStop(0.55, "#ffa545");
    lacquer.addColorStop(1, "#b93624");
    c.fillStyle = lacquer;
    c.strokeStyle = "#ffe186";
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(0, 0, 18, 15, 0, 0, tau);
    c.fill();
    c.stroke();
    c.strokeStyle = "#9e371d99";
    c.lineWidth = 1;
    for (const r of [6, 12]) {
      c.beginPath();
      c.ellipse(0, 0, r, 15, 0, 0, tau);
      c.stroke();
    }
    for (const y of [-17, 13]) {
      c.fillStyle = "#70312a";
      c.fillRect(-8, y, 16, 4);
      c.fillStyle = "#ffe79f";
      c.fillRect(-7, y + 1, 14, 1.5);
    }
    c.fillRect(-1, 17, 2, 5);
    c.fillStyle = "#ff8454";
    c.fillRect(-2, 21, 4, 8);
    return stamp;
  }

  function renderer() {
    const lamp = paintLamp();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    return function draw(ctx, { lanterns, time }) {
      if (!lanterns.points.length) return;
      const remaining = (lanterns.until - time) / duration;
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffd37d9e";
      ctx.beginPath();
      for (const point of lanterns.points) ctx.lineTo(point.x, point.y);
      ctx.setLineDash([4, 8]);
      ctx.lineDashOffset = reduced.matches ? 0 : -time * 18;
      ctx.stroke();
      ctx.setLineDash([]);
      for (const { x, y, lit } of lanterns.points) {
        ctx.beginPath();
        ctx.arc(x, y, lit ? 6 : radius, 0, tau);
        ctx.fillStyle = lit ? "#ffdf89" : "#49331665";
        ctx.fill();
        if (lit) continue;
        ctx.strokeStyle = "#192f2c";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, radius, -tau / 4, tau * (remaining - 0.25));
        ctx.strokeStyle = remaining < 0.25 ? "#ff9560" : "#ffe49c";
        ctx.stroke();
        const bob = reduced.matches ? 0 : 3 * Math.sin(time * 3 + x);
        ctx.drawImage(lamp, x - 48, y - 50 + bob, 96, 96);
      }
      ctx.restore();
    };
  }

  window.RoamLanterns = { create, step, renderer };
})();
