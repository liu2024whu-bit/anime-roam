/* 地图从详情页恢复时，等容器尺寸稳定后再设置视野；单点不放大到无底图级别。 */
(() => {
  function create({ map, element, isAlive, scale, maxZoom = 18 }) {
    let firstFrame,
      secondFrame,
      pending,
      disposed = false;
    const active = () => !disposed && isAlive() && element.isConnected;
    const visible = () => element.clientWidth > 0 && element.clientHeight > 0;
    const zoom = (value) =>
      Math.max(
        map.getMinZoom?.() || 3,
        Math.min(maxZoom, Number.isFinite(value) ? value : 13),
      );
    const scaleEvents = ["moveend", "zoomend", "tilesloaded", "maptypechange"];
    function updateScale() {
      if (!scale || !active() || !visible() || !map.isLoaded()) return;
      const { Pixel } = window.BMap;
      const length = Math.min(96, element.clientWidth - 24);
      if (length < 24) return;
      // Measure at the latitude where the scale is drawn.
      const y = element.clientHeight - 25;
      const start = map.pixelToPoint(new Pixel(12, y));
      const end = map.pixelToPoint(new Pixel(12 + length, y));
      const distance = start && end ? map.getDistance(start, end) : 0;
      if (!Number.isFinite(distance) || distance <= 0) {
        scale.hidden = true;
        return;
      }
      const magnitude = 10 ** Math.floor(Math.log10(distance));
      const fraction = distance / magnitude;
      const meters = (fraction >= 5 ? 5 : fraction >= 2 ? 2 : 1) * magnitude;
      const label = meters >= 1000 ? `${meters / 1000} 公里` : `${meters} 米`;
      const width = `${Math.round(length * meters / distance)}px`;
      if (scale.textContent !== label) scale.textContent = label;
      if (scale.style.width !== width) scale.style.width = width;
      scale.hidden = false;
    }
    if (scale) scaleEvents.forEach((name) => map.addEventListener(name, updateScale));
    function resize() {
      if (!pending && map.isLoaded()) {
        const center = map.getCenter();
        pending = {
          center: new window.BMap.Point(center.lng, center.lat),
          zoom: map.getZoom(),
        };
      }
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      firstFrame = requestAnimationFrame(() => {
        if (!active() || !visible()) return;
        map.checkResize?.();
        // SDK会在checkResize这一帧继续修正中心，下一帧设置才不会被覆盖。
        secondFrame = requestAnimationFrame(() => {
          if (!active() || !visible()) return;
          const target = pending;
          pending = null;
          if (target?.points) {
            const margins = target.margins.map((space, side) =>
              Math.min(space, Math.round((side % 2 ? element.clientWidth : element.clientHeight) * .24)));
            const view = map.getViewport(target.points, {
              margins,
            });
            if (view?.center) map.centerAndZoom(view.center, zoom(view.zoom));
          } else
            map.centerAndZoom(
              target?.center || map.getCenter(),
              zoom(target?.zoom ?? map.getZoom()),
            );
          updateScale();
        });
      });
    }
    function fit(points, margins = [65, 50, 65, 50]) {
      if (!points.length) return;
      if (points.length === 1) {
        focus(points[0], 14);
        return;
      }
      pending = { points, margins };
      resize();
    }
    function focus(center, level) {
      pending = {
        center,
        zoom: level ?? Math.max(13, Math.min(17, map.getZoom())),
      };
      resize();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    function cancelPending() {
      pending = null;
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    }
    function dispose() {
      disposed = true;
      observer.disconnect();
      cancelPending();
      if (scale) scaleEvents.forEach((name) => map.removeEventListener(name, updateScale));
    }
    return { fit, focus, resize, cancelPending, dispose };
  }
  window.RoamMapViewport = { create };
})();
