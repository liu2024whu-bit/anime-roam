/* 地图从详情页恢复时，等容器尺寸稳定后再设置视野；单点不放大到无底图级别。 */
(() => {
  // Mobile browsers can keep the layout viewport tall when the keyboard covers the map.
  function watchInputViewport(root) {
    const view = window.visualViewport;
    if (!view) return () => {};
    let frame = 0;
    const sync = () => {
      frame = 0;
      const field = document.activeElement;
      const editing = root.contains(field) && field.matches("textarea, input:not([type]), input:is([type=text], [type=search], [type=number], [type=time])");
      const covered = editing && view.scale === 1 && window.innerHeight - view.height > 100;
      root.toggleAttribute("data-keyboard-open", covered);
      if (covered) document.body.style.setProperty("--map-input-viewport", Math.round(view.height) + "px");
      else document.body.style.removeProperty("--map-input-viewport");
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    root.addEventListener("focusin", schedule);
    root.addEventListener("focusout", schedule);
    view.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener("resize", schedule);
      root.removeEventListener("focusin", schedule);
      root.removeEventListener("focusout", schedule);
      document.body.style.removeProperty("--map-input-viewport");
      root.removeAttribute("data-keyboard-open");
    };
  }

  function routeFrame(map, extent, roads, stops) {
    const frame = document.createElement("span");
    frame.className = "map-guide-route-frame";
    frame.hidden = true;
    frame.setAttribute("aria-hidden", "true");
    const namespace = "http://www.w3.org/2000/svg";
    const motion = window.Roam.motion;
    const trace = document.createElementNS(namespace, "svg");
    trace.classList.add("map-road-trace");
    const eventScope = new AbortController();
    const stage = map.getContainer().parentElement;
    const preview = stage?.querySelector("#map-venue-preview");
    const picture = new MutationObserver(syncPicture);
    let marker, timer, started = false, size, placement, diagram;

    function finishTrace() {
      window.clearTimeout(timer);
      started = true;
      for (const animation of trace.getAnimations({ subtree: true })) animation.cancel();
      trace.remove();
      eventScope.abort();
    }

    function syncPicture() {
      const waiting = stage?.hasAttribute("data-map-scene-change");
      const schematic = preview?.hidden === false && placement && roads.length;
      if (schematic && !diagram) {
        const [left, top, width, height] = placement;
        const project = position => {
          const pixel = map.pointToOverlayPixel(position);
          return [Math.round(pixel.x - left), Math.round(pixel.y - top)];
        };
        diagram = document.createElement("figure");
        diagram.className = "map-route-schematic";
        const svg = document.createElementNS(namespace, "svg");
        svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
        svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", "百度返回的道路和停靠顺序");
        for (const { line } of roads) {
          const path = document.createElementNS(namespace, "polyline");
          path.setAttribute("points", line.getPath().map(project).join(" "));
          path.setAttribute("stroke", line.getStrokeColor());
          svg.append(path);
        }
        for (const [index, stop] of stops.entries()) {
          const [x, y] = project(stop);
          const label = document.createElementNS(namespace, "text");
          label.setAttribute("x", x);
          label.setAttribute("y", y - 10);
          label.textContent = String(index + 1);
          svg.append(label);
        }
        const caption = document.createElement("figcaption");
        caption.textContent = "底图还在加载 · 百度已查路线";
        diagram.append(svg, caption);
        stage.append(diagram);
      } else if (!schematic && diagram) {
        diagram.remove();
        diagram = null;
      }
      window.clearTimeout(timer);
      if (started || !placement || !roads.length || waiting || preview?.hidden === false) return;
      timer = window.setTimeout(() => startTrace(...placement), 135);
    }

    function startTrace(left, top, width, height) {
      if (!frame.isConnected || document.hidden || motion.matches) return finishTrace();
      const lines = [];
      for (const { line: road } of roads) {
        const points = road.getPath().map(point => map.pointToOverlayPixel(point));
        let length = 0;
        for (let index = 1; index < points.length; index++) {
          length += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
        }
        if (!Number.isFinite(length) || length < 1) continue;
        const line = document.createElementNS(namespace, "polyline");
        line.setAttribute("points", points.map(point => `${Math.round(point.x - left)},${Math.round(point.y - top)}`).join(" "));
        line.setAttribute("pathLength", "1");
        lines.push({ line, length });
      }
      if (!lines.length) return finishTrace();
      started = true;
      size = [width, height];
      trace.setAttribute("viewBox", `0 0 ${width} ${height}`);
      trace.append(...lines.map(({ line }) => line));
      frame.append(trace);
      const length = lines.reduce((sum, item) => sum + item.length, 0);
      const duration = Math.max(740, Math.min(1160, 515 + length * .9));
      let delay = 0;
      const drawings = [];
      for (const { line, length: section } of lines) {
        const travel = duration * section / length;
        const drawing = line.animate([
          { strokeDashoffset: 1 }, { strokeDashoffset: 0 },
        ], { delay, duration: Math.max(24, travel), fill: "both", easing: "linear" });
        drawings.push(drawing.finished);
        delay += travel;
      }
      Promise.all(drawings).then(() => {
        if (!trace.isConnected) return;
        const settle = trace.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: "ease-out" });
        return settle.finished;
      }).then(finishTrace, finishTrace);
    }

    const { signal } = eventScope;
    if (stage) picture.observe(stage, { attributeFilter: ["data-map-scene-change"] });
    if (preview) picture.observe(preview, { attributeFilter: ["hidden"] });
    motion.addEventListener("change", () => { if (motion.matches) finishTrace(); }, { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) finishTrace(); }, { signal });
    class RouteFrame extends window.BMap.Overlay {
      initialize() { return map.getPanes().labelPane.appendChild(frame); }
      draw() {
        const [a, b] = extent.map(point => map.pointToOverlayPixel(point));
        const left = Math.min(a.x, b.x) - 25, top = Math.min(a.y, b.y) - 40;
        const width = Math.abs(a.x - b.x) + 50, height = Math.abs(a.y - b.y) + 65;
        frame.style.left = `${left}px`;
        frame.style.top = `${top}px`;
        frame.style.width = `${width}px`;
        frame.style.height = `${height}px`;
        frame.hidden = false;
        frame.dispatchEvent(new Event("roam-guide-layout", { bubbles: true }));
        if (size && (size[0] !== width || size[1] !== height)) finishTrace();
        placement = [left, top, width, height];
        syncPicture();
      }
    }
    marker = new RouteFrame();
    map.addOverlay(marker);
    return () => {
      finishTrace();
      picture.disconnect();
      diagram?.remove();
      map.removeOverlay(marker);
      frame.remove();
    };
  }

  function create({ map, element, isAlive, scale, onViewChange, canKeepScene, onSlowScene, maxZoom = 18 }) {
    let firstFrame = 0,
      secondFrame = 0,
      pending,
      sizedWidth,
      sizedHeight,
      venueFocus,
      scene,
      sidebarView,
      disposed = false;
    const paintedViews = new Set();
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
    function tileView(center, level) {
      return [center.lng.toFixed(5), center.lat.toFixed(5), level.toFixed(4), element.clientWidth, element.clientHeight].join("/");
    }
    function rememberPaintedView() {
      const center = map.getCenter();
      if (!center || !active() || !visible()) return;
      const key = tileView(center, map.getZoom());
      paintedViews.delete(key);
      paintedViews.add(key);
      if (paintedViews.size > 6) paintedViews.delete(paintedViews.values().next().value);
    }
    const forgetPaintedViews = () => paintedViews.clear();
    map.addEventListener("tilesloaded", rememberPaintedView);
    map.addEventListener("maptypechange", forgetPaintedViews);
    function setView({ center, level, markVenue: pin, venueName, resize }) {
      if (!sameView(map.getCenter(), center, level)) {
        const point = new window.BMap.Point(center.lng, center.lat);
        if ((pin || resize) && map.isLoaded()) {
          // Resolve the location immediately even if the user's last drag is still coasting.
          if (pin || Math.abs(map.getZoom() - level) >= 1e-4) map.setZoom(level, { noAnimation: true });
          map.setCenter(point, { noAnimation: true });
        } else map.centerAndZoom(point, level);
      }
      if (pin) markVenue(center, venueName);
      updateScale();
      onViewChange?.();
    }
    function sameView(current, center, level) {
      return current && map.isLoaded() && Math.abs(map.getZoom() - level) < 1e-4 &&
        Math.abs(center.lng - current.lng) < 1e-7 && Math.abs(center.lat - current.lat) < 1e-7;
    }
    function largeMove(center, level) {
      // 同一缩放级内的小幅移位可复用底图，SDK 有时没有新的瓦片事件。
      if (Math.floor(level) !== Math.floor(map.getZoom())) return true;
      const pixel = map.pointToPixel(center);
      const { clientWidth: width, clientHeight: height } = element;
      return pixel && (Math.abs(pixel.x - width / 2) > width / 3 ||
        Math.abs(pixel.y - height / 2) > height / 3);
    }
    function keepScene(scope, target) {
      let release, paintTimer, deadline, settled = false, slow = false;
      const change = { follow, cancel, target: () => !release && !settled ? target : null };
      scene = change;
      scope.dataset.mapSceneChange = "";

      function clean() {
        clearTimeout(paintTimer);
        clearTimeout(deadline);
        map.removeEventListener("tilesloaded", painted);
        if (slow) {
          slow = false;
          onSlowScene?.(false);
        }
      }
      function forget() {
        if (scene !== change) return;
        scene = null;
        delete scope.dataset.mapSceneChange;
      }
      function finish() {
        settled = true;
        release?.();
      }
      function waitForPaint(delay) {
        clearTimeout(paintTimer);
        paintTimer = setTimeout(() => {
          const wasSlow = slow;
          clean();
          finish();
          if (wasSlow) forget();
        }, delay);
      }
      function painted() { waitForPaint(120); }
      function follow(next) {
        if (settled && !slow) return false;
        const moved = next.level !== target.level || next.center.lng !== target.center.lng || next.center.lat !== target.center.lat;
        target = next;
        if (release && moved) draw();
        else if (release && target.markVenue) markVenue(target.center, target.venueName);
        return true;
      }
      function draw() {
        clearTimeout(paintTimer);
        if (sameView(map.getCenter(), target.center, target.level)) painted();
        // Returning to tiles already shown can reuse the render without a new tilesloaded event.
        else if (paintedViews.has(tileView(target.center, target.level))) waitForPaint(660);
        setView(target);
      }
      function cancel() {
        clean();
        finish();
        transition.skipTransition();
        forget();
      }

      const transition = scope.startViewTransition(() => {
        if (settled || !active() || !visible()) return;
        return new Promise(resolve => {
          release = resolve;
          map.addEventListener("tilesloaded", painted);
          deadline = setTimeout(() => {
            slow = true;
            onSlowScene?.(true);
            finish();
          }, 1900);
          draw();
        });
      });
      transition.ready.catch(() => {});
      const stop = () => {
        if (!slow) { clean(); forget(); }
        else if (scene === change) delete scope.dataset.mapSceneChange;
      };
      transition.finished.then(stop, stop);
    }
    function applyView(center, level, target = {}) {
      const next = { ...target, center, level };
      if (scene?.follow(next)) return;
      scene?.cancel();
      const scope = element.parentElement;
      if (!target.resize && !document.hidden && map.isLoaded() && canKeepScene?.() && scope?.startViewTransition && largeMove(center, level)) {
        keepScene(scope, next);
      } else setView(next);
    }
    function clearVenueFocus() {
      if (pending) pending.markVenue = false;
      if (!venueFocus) return;
      map.removeOverlay(venueFocus.overlay);
      venueFocus.marker.remove();
      venueFocus = null;
    }
    function markVenue(point, name) {
      if (venueFocus?.point.lng === point.lng && venueFocus.point.lat === point.lat) {
        if (name && venueFocus.name.textContent !== name) venueFocus.name.textContent = name;
        return;
      }
      clearVenueFocus();
      const marker = document.createElement("div");
      marker.className = "map-venue-focus";
      marker.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.className = "map-venue-name";
      label.textContent = name || "";
      marker.append(label);
      if (!document.hidden && !window.Roam.motion.matches && !window.RoamPageGuide?.active()) {
        marker.dataset.entering = "";
        const settle = (event) => {
          if (event.animationName === "map-venue-impression") marker.removeAttribute("data-entering");
        };
        marker.addEventListener("animationend", settle);
        marker.addEventListener("animationcancel", settle);
      }
      class VenueFocus extends window.BMap.Overlay {
        initialize(provider) {
          return provider.getPanes().labelPane.appendChild(marker);
        }
        draw() {
          const pixel = map.pointToOverlayPixel(point);
          marker.style.left = pixel.x + "px";
          marker.style.top = pixel.y + "px";
        }
      }
      const overlay = new VenueFocus();
      venueFocus = { point, marker, name: label, overlay };
      map.addOverlay(overlay);
    }
    function currentResizeView() {
      const center = map.getCenter();
      return { center: new BMap.Point(center.lng, center.lat), zoom: map.getZoom(), resize: true };
    }
    function startSidebarResize() {
      if (!map.isLoaded()) return;
      sidebarView = currentResizeView();
      if (pending?.resize) pending = sidebarView;
    }
    function finishSidebarResize() {
      pending ||= sidebarView;
      sidebarView = null;
      resize();
    }
    function fittedView({ points, margins }) {
      const inset = margins.map((space, side) =>
        Math.min(space, Math.round((side % 2 ? element.clientWidth : element.clientHeight) * .24)));
      return map.getViewport(points, { margins: inset });
    }
    // A panel can close before its two resize frames or the scene transition have run.
    function position() {
      if (!map.isLoaded()) return null;
      const target = pending?.points && visible() ? fittedView(pending) : pending || scene?.target();
      const center = target?.center || map.getCenter();
      return { center: new BMap.Point(center.lng, center.lat), zoom: zoom(target?.zoom ?? target?.level ?? map.getZoom()) };
    }
    function resize() {
      if (firstFrame || secondFrame || !active() || !visible()) return;
      if (!pending && sizedWidth === element.clientWidth && sizedHeight === element.clientHeight) return;
      if (!pending && !scene && map.isLoaded()) pending = sidebarView || currentResizeView();
      firstFrame = requestAnimationFrame(() => {
        firstFrame = 0;
        if (!active() || !visible()) return;
        const width = element.clientWidth, height = element.clientHeight;
        if (width !== sizedWidth || height !== sizedHeight) {
          sizedWidth = width;
          sizedHeight = height;
          map.checkResize?.();
        }
        // 百度地图会在调整尺寸的这一帧移动中心，随后还原视角。
        // 连续拖动时先走完这两帧，再处理期间收到的新尺寸。
        secondFrame = requestAnimationFrame(() => {
          secondFrame = 0;
          if (!active() || !visible()) return;
          const target = pending;
          pending = null;
          if (target?.points) {
            const view = fittedView(target);
            if (view?.center) applyView(view.center, zoom(view.zoom));
          } else if (target || !scene) {
            const center = target?.center || map.getCenter();
            if (center) applyView(center, zoom(target?.zoom ?? map.getZoom()), target ?? undefined);
          }
          resize();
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
    function focus(center, level, { markVenue = false, venueName } = {}) {
      pending = {
        center,
        zoom: level ?? Math.max(13, Math.min(17, map.getZoom())),
        markVenue,
        venueName,
      };
      resize();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    function cancelPending({ interruptScene = false } = {}) {
      pending = null;
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      firstFrame = secondFrame = 0;
      if (interruptScene) scene?.cancel();
    }
    function dispose() {
      disposed = true;
      observer.disconnect();
      cancelPending({ interruptScene: true });
      clearVenueFocus();
      if (scale) scaleEvents.forEach((name) => map.removeEventListener(name, updateScale));
      map.removeEventListener("tilesloaded", rememberPaintedView);
      map.removeEventListener("maptypechange", forgetPaintedViews);
    }
    return { fit, focus, position, resize, startSidebarResize, finishSidebarResize, cancelPending, clearVenueFocus, dispose };
  }
  // One local width preference follows the list, detail, itinerary and statistics panels.
  function split(layout, controls, settled, starting) {
    const A = window.Roam;
    const key = "map-sidebar-width";
    const grip = document.createElement("div");
    grip.className = "map-panel-grip";
    grip.tabIndex = 0;
    grip.title = "拖动或按左右键调宽度，双击或回车恢复";
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-label", "地图侧栏宽度");
    grip.setAttribute("aria-orientation", "vertical");
    grip.setAttribute("aria-controls", controls);
    layout.append(grip);
    const media = matchMedia("(min-width: 761px)");
    const width = () => parseFloat(getComputedStyle(layout).gridTemplateColumns) || 0;
    const min = 272;
    let layoutWidth = layout.clientWidth;
    const max = () => Math.max(min, Math.min(700, Math.round(layoutWidth * .62), layoutWidth - 340));
    const canvas = layout.querySelector("#map-workspace-canvas");
    let preferred = A.read(key, null), drag, frame = 0;
    grip.setAttribute("aria-valuemin", String(min));

    function reportWidth(measured = Math.round(width())) {
      const limit = String(max());
      if (grip.getAttribute("aria-valuemax") !== limit) grip.setAttribute("aria-valuemax", limit);
      if (measured > 0) {
        const value = String(measured);
        if (grip.getAttribute("aria-valuenow") !== value) grip.setAttribute("aria-valuenow", value);
      } else grip.removeAttribute("aria-valuenow");
    }
    function apply(value) {
      const next = media.matches && Number.isFinite(value)
        ? Math.min(max(), Math.max(min, Math.round(value))) : null;
      const cssWidth = next === null ? "" : `${next}px`;
      if (layout.style.getPropertyValue("--map-split-width") !== cssWidth) {
        if (next === null) layout.style.removeProperty("--map-split-width");
        else layout.style.setProperty("--map-split-width", cssWidth);
      }
      reportWidth(drag && next !== null ? next : undefined);
      return next;
    }
    function commit(value) {
      preferred = apply(value);
      A.save(key, preferred);
      settle();
    }
    function settle() {
      settled?.();
      layout.dispatchEvent(new Event("roam-map-sidebar-settled"));
    }
    function finish(commitWidth) {
      if (!drag) return;
      cancelAnimationFrame(frame);
      frame = 0;
      const result = drag.target;
      drag = null;
      layout.classList.remove("map-split-dragging");
      if (commitWidth) commit(result);
      else { apply(preferred); settle(); }
    }
    grip.onpointerdown = (event) => {
      if (drag || event.button !== 0 || !media.matches) return;
      const start = width();
      drag = { id: event.pointerId, x: event.clientX, start, target: start };
      starting?.();
      grip.focus({ preventScroll: true });
      grip.setPointerCapture(event.pointerId);
      layout.classList.add("map-split-dragging");
      event.preventDefault();
    };
    grip.onpointermove = (event) => {
      if (event.pointerId !== drag?.id) return;
      drag.target = drag.start + event.clientX - drag.x;
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        if (drag) apply(drag.target);
      });
    };
    grip.onpointerup = (event) => { if (event.pointerId === drag?.id) finish(true); };
    grip.onpointercancel = grip.onlostpointercapture = () => finish(false);
    grip.ondblclick = () => commit(null);
    grip.onkeydown = (event) => {
      const step = event.shiftKey ? 56 : 18;
      const actions = { ArrowLeft: () => width() - step, ArrowRight: () => width() + step,
        Home: () => min, End: max, Enter: () => null };
      if (!Object.hasOwn(actions, event.key)) return;
      event.preventDefault();
      commit(actions[event.key]());
    };
    const sync = () => {
      if (drag && !media.matches) finish(false);
      else if (!drag) apply(preferred);
    };
    const observer = new ResizeObserver(entries => {
      const resized = entries.find(entry => entry.target === layout);
      if (resized) {
        layoutWidth = Math.round(resized.contentRect.width);
        apply(drag?.target ?? preferred);
      } else if (!drag) reportWidth();
    });
    observer.observe(layout);
    if (canvas) observer.observe(canvas);
    media.addEventListener("change", sync);
    apply(preferred);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      media.removeEventListener("change", sync);
      grip.remove();
    };
  }
  window.RoamMapViewport = { create, watchInputViewport, split, routeFrame };
})();
