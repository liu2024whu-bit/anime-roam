/* 回风。每次冲刺只留一个落点，折返、减速和余韵共用战场时钟。 */
(() => {
  "use strict";
  const { dashDuration, crossedHitbox } = window.RoamSurvivalRules;
  const windowSeconds = 1.2, travel = 0.18, cost = 1, tau = Math.PI * 2;
  const create = () => ({ anchor: null, flight: null, ripple: null, trips: 0, slowed: 0 });

  function mark(s) {
    s.wind.ripple = null;
    s.wind.anchor = {
      x: s.player.x, y: s.player.y, until: s.time + dashDuration + windowSeconds,
      dodges: s.dodges,
    };
  }

  function cancel(wind) {
    wind.anchor = wind.flight = wind.ripple = null;
  }

  function ready(s) {
    const { anchor } = s.wind, p = s.player;
    return !!anchor && p.dash <= 0 && p.dashCD > 0 && s.time < anchor.until &&
      (p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2 >= 32 ** 2;
  }

  function begin(s) {
    if (!ready(s)) return false;
    const { wind, player: p } = s, end = wind.anchor;
    wind.anchor = null;
    wind.flight = { x: p.x, y: p.y, end, at: s.time, seen: new Set() };
    if (s.dodges === end.dodges) p.dashCD += cost;
    p.iframes = Math.max(p.iframes, travel + 0.12);
    p.dir = Math.atan2(end.y - p.y, end.x - p.x);
    return true;
  }

  // Keep the second press until the dash lands. The usual distance and cost rules still apply.
  function request(s) {
    if (s.player.dash > 0 && s.wind.anchor) {
      s.wind.anchor.queued = true;
      return false;
    }
    return begin(s);
  }

  function land(s) {
    if (s.player.dash > 0 || !s.wind.anchor?.queued) return false;
    s.wind.anchor.queued = false;
    return begin(s);
  }

  function advance(s) {
    const { wind, player: p, time } = s;
    if (wind.anchor && (time >= wind.anchor.until || p.dashCD <= 0)) wind.anchor = null;
    if (wind.ripple && time - wind.ripple.at >= 0.4) wind.ripple = null;
    const f = wind.flight;
    if (!f) return false;
    const startX = p.x, startY = p.y;
    const progress = Math.min(1, (time - f.at) / travel);
    const remaining = (1 - progress) ** 2;
    p.x = f.end.x + (f.x - f.end.x) * remaining;
    p.y = f.end.y + (f.y - f.end.y) * remaining;
    p.walk = true;
    // 逐段判定，低帧率下也能命中两个采样位置之间的目标。
    for (const e of s.enemies) {
      if (e.hp > 0 && !f.seen.has(e) &&
          crossedHitbox(startX - e.x, startY - e.y, p.x - e.x, p.y - e.y, e.r + 34)) {
        e.slowUntil = Math.max(e.slowUntil || 0, time + 1.6);
        f.seen.add(e);
      }
    }
    for (const g of s.gems) {
      if (!g.pull && g.value > 0 && !g.chest &&
          crossedHitbox(startX - g.x, startY - g.y, p.x - g.x, p.y - g.y, 160)) g.pull = true;
    }
    if (progress === 1) {
      wind.ripple = { x: p.x, y: p.y, at: time, slowed: f.seen.size };
      wind.trips++;
      wind.slowed += f.seen.size;
      wind.flight = null;
    }
    return true;
  }

  function ring(ctx, radius, color, width, length = 1) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -tau / 4, tau * (length - 0.25));
    ctx.stroke();
  }

  function draw(ctx, s, reduced) {
    const { anchor, flight, ripple } = s.wind;
    const active = ready(s);
    if (!active && !flight && !ripple) return;
    ctx.save();
    if (ripple) {
      const t = (s.time - ripple.at) / 0.4;
      ctx.translate(ripple.x, ripple.y);
      ctx.scale(1, 0.62);
      ctx.globalAlpha = 1 - t;
      ring(ctx, reduced ? 42 : 30 + t * 56, "#ccffe3", 2);
      if (!reduced) ring(ctx, 24 + t * 42, "#ffd98c", 1.5);
    } else {
      const origin = anchor || flight.end, dx = s.player.x - origin.x, dy = s.player.y - origin.y;
      const free = s.dodges > origin.dodges;
      const silk = free ? "#a3ffe1" : "#ffdc90";
      const length = Math.hypot(dx, dy);
      ctx.translate(origin.x, origin.y);
      ctx.lineCap = "round";
      // 两笔飘带共用真实移动轨迹，主线给出落点，细线提示折返方向。
      ctx.save();
      ctx.rotate(Math.atan2(dy, dx));
      const sway = reduced ? 8 : 11 + 4 * Math.sin(s.time * 7);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(length * 0.38, -sway, length * 0.68, sway, length, 0);
      ctx.strokeStyle = "#17372caa";
      ctx.lineWidth = flight ? 12 : 5;
      ctx.stroke();
      ctx.strokeStyle = silk;
      ctx.lineWidth = flight ? 5 : 1.8;
      ctx.stroke();
      if (!reduced) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(length * 0.38, sway * 2, length * 0.72, -sway, length, 0);
        ctx.setLineDash([2, 12]);
        ctx.lineDashOffset = s.time * 52;
        ctx.strokeStyle = "#d8ffe8";
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, tau);
      ctx.fillStyle = "#17372ce8";
      ctx.fill();
      ring(ctx, 20, "#17372c", 5);
      ring(ctx, 20, silk, 2.5, active ? (origin.until - s.time) / windowSeconds : 1);
      ctx.rotate(reduced ? 0 : -s.time * 1.3);
      ctx.fillStyle = silk;
      for (let i = 0; i < 4; i++) {
        ctx.rotate(tau / 4);
        ctx.beginPath();
        ctx.moveTo(1, -2);
        ctx.bezierCurveTo(5, -13, 14, -11, 15, -2);
        ctx.quadraticCurveTo(11, -8, 1, -2);
        ctx.fill();
      }
      ring(ctx, 2, "#fff9e6", 2);
    }
    ctx.restore();
  }

  window.RoamReturn = { create, mark, cancel, ready, begin, request, land, advance, draw };
})();
