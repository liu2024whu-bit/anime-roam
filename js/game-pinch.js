/* 第二根手指落下后，本次手势只移动视角，松开时不触发点按。 */
(() => {
  function create(start) {
    const points = new Map();
    let initialSpan = 0, update = null;
    function measure() {
      const [a, b] = points.values();
      return {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        span: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)),
      };
    }
    function down(event) {
      if (event.pointerType !== "touch") return false;
      if (points.size === 2 || (!points.size && !event.isPrimary)) return true;
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      event.currentTarget.setPointerCapture(event.pointerId);
      if (points.size === 1) return false;
      const center = measure();
      initialSpan = center.span;
      update = start(center);
      return true;
    }
    function move(event) {
      const point = points.get(event.pointerId);
      if (!point) return false;
      point.x = event.clientX;
      point.y = event.clientY;
      if (points.size === 2) {
        const center = measure();
        update(center, center.span / initialSpan);
      }
      return !!update;
    }
    function release(event) {
      if (!points.delete(event.pointerId)) return false;
      const consumed = !!update;
      if (!points.size) update = null;
      return consumed;
    }
    function reset() {
      points.clear();
      update = null;
    }
    return { down, move, release, reset, get active() { return !!update; } };
  }
  window.RoamGamePinch = { create };
})();
