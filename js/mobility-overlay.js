/* 地点分布与行程流向的 ECharts 图层，次元漫游，2026-12-02。 */
(() => {
  "use strict";

  const earth = Math.PI / 180;
  const palette = window.RoamMobilityUI.chartPalette();
  const ink = palette?.dark || "#184e4d";
  const copper = palette?.highlight || "#ac482e";
  const paper = palette?.paper || "#fbfaf4";
  const tourLine = palette?.series || "#466b7a", tourCurve = .21, highlight = palette?.highlight || "#bc6744";
  const monthColor = palette?.month || "#9b4936", arrivalColor = palette?.arrival || "#926741";
  const rankColor = palette?.rank || "#376b60";
  const typeface = '12px "Microsoft YaHei", sans-serif';
  const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
  const finite = Number.isFinite;
  const projections = new WeakMap(), coordinateSystem = "roamBaidu";
  const projectAction = "roamAtlasProjection";
  const dimensions = ["lng", "lat"];
  // 地图取景时，给图例、控件及站点名称留出空间。
  const sceneMargins = [65, 72, 116, 52];
  let registered;
  const prominent = (view, index) => view.routes.length <= 7 || Boolean(view.selected || view.route) || index < 7;

  function registerBaidu(engine) {
    if (registered === engine) return;
    engine.registerCoordinateSystem(coordinateSystem, {
      dimensions,
      create(model, api) {
        const coordinates = {
          type: coordinateSystem, dimensions,
          dataToPoint([lng, lat]) {
            const pixel = projections.get(api.getDom())?.(lng, lat);
            return pixel ? [pixel.x, pixel.y] : [NaN, NaN];
          },
        };
        model.eachSeries(series => {
          if (series.get("coordinateSystem") === coordinateSystem) series.coordinateSystem = coordinates;
        });
        return [coordinates];
      },
    });
    engine.registerAction({ type: projectAction, update: "updateTransform" }, () => {});
    registered = engine;
  }

  // 图表复用现有散点，底图平移时只更新投影。
  function locationSeries(view, points) {
    const tours = view.dataset === "tours";
    const numbered = !tours && view.mode === "flow";
    const series = [];
    if (tours && view.mode === "flow") {
      const byName = new Map(points.map(point => [point.name, point]));
      const peak = Math.max(1, ...view.routes.map(route => route.value));
      const coords = name => {
        const p = byName.get(name);
        return [p.lng, p.lat];
      };
      series.push({
        id: "tour-connections", name: "巡回接续", type: "lines", coordinateSystem, zlevel: 1, silent: true,
        lineStyle: { color: tourLine, curveness: tourCurve, opacity: .69 },
        data: view.routes.filter(route => byName.has(route.from) && byName.has(route.to)).map((route,index) => ({
          id: route.name, name: route.name, value: route.value, coords: [coords(route.from), coords(route.to)],
          lineStyle: { width: .9 + (prominent(view,index) ? 2.35 : 1.1) * Math.sqrt(route.value / peak),
            opacity: prominent(view,index) ? .76 : .34, ...((view.selected || view.route) ? { color: copper } : {}) },
        })).reverse(),
      });
    }
    const color = view.mode === "dynamic" ? monthColor : view.mode === "flow" ? tourLine : rankColor;
    const arrival = tours && view.mode === "flow" && view.routes.length === 1 ? view.routes[0].to : null;
    series.push({
      id: tours ? "tour-cities" : "activity-locations", name: view.metricLabel,
      type: "scatter", symbol: "circle", coordinateSystem, silent: true, zlevel: tours ? 2 : 0, z: 3,
      data: points.slice().sort((a, b) =>
        Number(a.name === view.selected) - Number(b.name === view.selected) || b.radius - a.radius).map(p => {
        const selected = p.name === view.selected;
        const filled = p.value > 0 || selected;
        const pointColor = p.name === arrival ? arrivalColor : color;
        return {
          id: p.name, name: p.name, value: [p.lng, p.lat, p.value], symbolSize: p.radius * 2,
          itemStyle: { color: selected ? copper : p.value > 0 ? pointColor : "#fffdf2",
            opacity: filled ? (tours ? .94 : .92) : (tours ? .47 : .7),
            borderWidth: 1.7, borderColor: filled ? "#fffdf2" : "#617b72" },
          label: { show: numbered || (tours && p.value > 0 && view.mode !== "flow"), position: "inside",
            formatter: String(numbered ? p.order : p.value), color: filled ? paper : ink, fontSize: 10, fontWeight: 700 },
        };
      }),
    });
    return series;
  }

  // 次元漫游项目组，2026-12-02：在当地平均纬度展开经纬网，适配全国或同城多站。
  function localProjection(points, width, height) {
    const lngs = points.map(point => point.lng);
    const lats = points.map(point => point.lat);
    const west = Math.min(...lngs), east = Math.max(...lngs);
    const south = Math.min(...lats), north = Math.max(...lats);
    const centerLng = (west + east) / 2, centerLat = (north + south) / 2;
    const parallel = Math.max(0.01, Math.cos(centerLat * earth));
    // Keep points out of the bottom controls even on a shallow landscape viewport.
    const [top, right, bottom, left] = sceneMargins.map((distance, side) =>
      Math.min(distance, side % 2 ? width * .24 : height * (side === 2 ? .35 : .29)));
    const frameWidth = width - left - right, frameHeight = height - top - bottom;
    const scale = Math.min(
      frameWidth / Math.max((east - west) * parallel, 0.001),
      frameHeight / Math.max(north - south, 0.001),
    );
    return (lng, lat) => ({
      x: left + frameWidth / 2 + (lng - centerLng) * parallel * scale,
      y: top + frameHeight / 2 - (lat - centerLat) * scale,
    });
  }

  // 次元漫游项目组，2026-12-02：按经纬度范围求等间距刻度。
  function gridTicks(numbers) {
    const lo = Math.min(...numbers), hi = Math.max(...numbers);
    if (lo === hi) return [lo];
    const raw = (hi - lo) / 4, magnitude = 10 ** Math.floor(Math.log10(raw));
    const step = ([1, 2, 5, 10].find(v => v >= raw / magnitude) || 10) * magnitude;
    const ticks = [];
    for (let i = Math.ceil(lo / step); i <= Math.floor(hi / step); i++) ticks.push(i * step);
    return ticks;
  }

  // 次元漫游项目组，2026-12-02：绘制经纬网及刻度标签。
  function addGrid(add, g, points, project, width, height) {
    const first = points[0];
    if (!first) return;
    const tick = value => Number(value.toFixed(4)) + "°";
    const style = { stroke: "#d5dcd3", lineWidth: 1, lineDash: [3, 5] };
    let labelEnd = 0;
    for (const lng of gridTicks(points.map(p => p.lng))) {
      const {x} = project(lng, first.lat);
      add(new g.Line({shape: {x1:x, y1:0, x2:x, y2:height}, style}));
      if (x < labelEnd || x + 66 > width) continue;
      add(new g.Text({style: {x:x + 4, y:5, text:tick(lng), font:"10px sans-serif", fill:"#626f6b"}}));
      labelEnd = x + 66;
    }
    labelEnd = height;
    for (const lat of gridTicks(points.map(p => p.lat))) {
      const {y} = project(first.lng, lat);
      add(new g.Line({shape: {x1:0, y1:y, x2:width, y2:y}, style}));
      if (y + 16 > labelEnd || y < 16) continue;
      add(new g.Text({style: {x:4, y:y + 3, text:tick(lat), font:"10px sans-serif", fill:"#626f6b"}}));
      labelEnd = y;
    }
  }

  function curveAt({ x1, y1, x2, y2, cpx1, cpy1 }, t) {
    const u = 1 - t;
    const x = u*u*x1 + 2*u*t*cpx1 + t*t*x2;
    const y = u*u*y1 + 2*u*t*cpy1 + t*t*y2;
    const dx = u*(cpx1-x1) + t*(x2-cpx1);
    const dy = u*(cpy1-y1) + t*(y2-cpy1);
    const length = Math.hypot(dx,dy) || 1;
    return { x, y, c: dx/length, s: dy/length };
  }

  function curveArrow(g, { x, y, c, s }, size, style) {
    return new g.Polygon({ shape: { points: [
      [x+c*size, y+s*size],
      [x-c*size-s*size*.67, y-s*size+c*size*.67],
      [x-c*size+s*size*.67, y-s*size-c*size*.67],
    ]}, style });
  }

  function tourShape(a, b) {
    return { x1:a.x, y1:a.y, x2:b.x, y2:b.y,
      cpx1:(a.x+b.x)/2 + (b.y-a.y)*tourCurve, cpy1:(a.y+b.y)/2 - (b.x-a.x)*tourCurve };
  }

  // 与原生 lines 的曲率一致，在中段显示方向，避开两端城市点。
  function addTourArrows(add, g, view, projected, width, height) {
    const paths = [];
    for (const [index,route] of view.routes.entries()) {
      const a = projected.get(route.from), b = projected.get(route.to);
      if (!a || !b) continue;
      const dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx,dy);
      if (length < 18) continue;
      const shape = tourShape(a, b);
      const mid = curveAt(shape, .58);
      if (mid.x < 0 || mid.x > width || mid.y < 0 || mid.y > height) continue;
      const featured = prominent(view,index);
      const singleRoute = view.routes.length === 1;
      const size = length < 35 || !featured ? 3.9 : singleRoute ? 8 : 5.8;
      add(curveArrow(g, mid, size,
        { fill:view.selected || view.route ? copper : arrivalColor, stroke:paper,
          lineWidth:singleRoute ? 1.2 : .85, opacity:featured ? 1 : .65 }));
      paths.push(shape);
    }
    return paths;
  }

  function pulse(g, layer, point, delay = 0) {
    const ring = new g.Circle({
      zlevel:3, shape:{cx:point.x,cy:point.y,r:point.radius+1},
      style:{stroke:highlight,fill:null,lineWidth:2.2,opacity:0},
    });
    layer.add(ring);
    ring.animate("shape").when(550,{ r:point.radius+16 }).delay(delay).start("cubicOut");
    ring.animate("style").when(85,{ opacity:.84 }).when(550,{ opacity:0 }).delay(delay)
      .done(() => layer.remove(ring)).start("quadraticOut");
  }

  // 每个档期推进一次。亮线沿已公布的接续方向走完，再把光点收回终点。
  function traceTours(g, layer, paths) {
    paths.slice(0, 5).forEach((shape, index) => {
      const trace = new g.BezierCurve({
        zlevel:3, shape:{...shape,percent:0},
        style:{stroke:highlight,fill:null,lineWidth:3.1,lineCap:"round",opacity:.96},
      });
      const head = new g.Circle({
        zlevel:3, shape:{cx:shape.x1,cy:shape.y1,r:3.5},
        style:{fill:"#ffce70",stroke:paper,lineWidth:1.6,opacity:0},
      });
      layer.add(trace);
      layer.add(head);
      const distance = Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1);
      const duration = Math.max(490, Math.min(830, 380 + distance * 1.55));
      trace.animateTo({ shape:{percent:1} }, { duration, delay:index*39, easing:"cubicInOut",
        during() {
          const {x,y} = curveAt(shape, trace.shape.percent);
          head.setShape({cx:x,cy:y});
          head.setStyle({opacity:Math.min(1,trace.shape.percent*9)});
        },
        done() {
          trace.animateTo({ style:{opacity:0} }, {duration:250,done:() => layer.remove(trace)});
          head.animateTo({ shape:{r:7}, style:{opacity:0} }, {duration:220,done:() => layer.remove(head)});
        },
      });
    });
  }

  // 次元漫游项目组，2026-12-02：按曲线切线绘制示意箭头，分开往返方向。
  function addRoute(add, g, start, end, ratio, highlighted) {
    const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
    if (length < 4) return;
    const bend = Math.min(length * 0.22, 48);
    const cx = (start.x + end.x) / 2 - dy * bend / length;
    const cy = (start.y + end.y) / 2 + dx * bend / length;
    const color = highlighted ? copper : (palette?.series || "#377b80");
    const shape = {x1:start.x, y1:start.y, x2:end.x, y2:end.y, cpx1:cx, cpy1:cy};
    add(new g.BezierCurve({
      shape,
      style: {stroke:color, lineDash:[6,5], lineWidth:1.2 + ratio * 1.6, opacity:highlighted ? 0.94 : 0.70, fill:null},
    }));
    add(curveArrow(g, curveAt(shape,.63), Math.min(5 + ratio*4, length/5), {fill:color, stroke:paper, lineWidth:1}));
  }

  // 次元漫游项目组，2026-12-02：投影百度返回的道路折线，沿道路切线放置箭头。
  function addRoad(add, g, leg, project, active, measure) {
    const color = active ? copper : (palette?.dark || "#16625c");
    for (const path of leg.paths) {
      const vertices = path.map(p => project(p.lng,p.lat)).filter(p => p && finite(p.x) && finite(p.y));
      if (vertices.length < 2) continue;
      if (measure) vertices.forEach(measure);
      const points = vertices.map(p=>[p.x,p.y]);
      for (const [stroke,lineWidth] of [["#fff9e9",6],[color,3.6]]) {
        add(new g.Polyline({shape:{points},style:{stroke,lineWidth,lineJoin:"round",lineCap:"round",fill:null}}));
      }
      const lengths = vertices.slice(1).map((p,i)=>Math.hypot(p.x-vertices[i].x,p.y-vertices[i].y));
      let remaining = lengths.reduce((a,b)=>a+b,0)*.57;
      for (let i=0;i<lengths.length;i++) {
        const len = lengths[i];
        if (!len || remaining > len) {remaining -= len;continue;}
        const a=vertices[i], b=vertices[i+1], dx=(b.x-a.x)/len, dy=(b.y-a.y)/len;
        const x=a.x+dx*remaining, y=a.y+dy*remaining;
        add(new g.Polygon({shape:{points:[[x+dx*7,y+dy*7],[x-dx*5-dy*5,y-dy*5+dx*5],[x-dx*5+dy*5,y-dy*5-dx*5]]},
          style:{fill:color,stroke:"#fff9e9",lineWidth:1}}));
        break;
      }
    }
  }

  // 次元漫游项目组，2026-12-02：调整标签位置，优先显示选中的地点。
  function drawLabels(layer, g, visible, selected, width, height, zlevel, measure, focus = []) {
    const occupied = [];
    const priorityOf = p => focus.includes(p.name) ? 2 : p.name === selected ? 1 : 0;
    const priority = [...visible].sort((a,b) =>
      priorityOf(b) - priorityOf(a) || b.value - a.value);
    const limit = width < 480 ? 4 : 9;
    // Bound collision tests even when the whole country is on screen.
    for (const p of priority.slice(0, limit * 5)) {
      if (occupied.length >= limit) break;
      const maxChars = width < 480 ? 9 : width < 760 ? 14 : 22;
      const text = p.name.length > maxChars ? p.name.slice(0,maxChars-1).replace(/[\s（(]+$/, "") + "…" : p.name;
      const w = 10 + text.length * 12, h = 20, offset = p.radius + 4;
      const candidates = [[p.x+offset,p.y-h/2], [p.x-w-offset,p.y-h/2], [p.x-w/2,p.y-offset-h], [p.x-w/2,p.y+offset]];
      const fits = ([x,y]) =>
        x >= 1 && y >= 1 && x+w <= width-1 && y+h <= height-1 &&
        occupied.every(b => x+w < b.x || b.x+b.w < x || y+h < b.y || b.y+b.h < y);
      const pos = candidates.find(([x,y]) => fits([x,y]) && visible.every(q =>
        q === p || q.x + q.radius < x || q.x - q.radius > x+w ||
        q.y + q.radius < y || q.y - q.radius > y+h)) || (priorityOf(p) && candidates.find(fits));
      if (!pos) continue;
      const [x,y] = pos;
      let label = layer.childAt(occupied.length);
      if (!label) {
        label = new g.Text({z: 8, style: {font:typeface, padding:[3,5], borderRadius:3, backgroundColor:paper}});
        layer.add(label);
      }
      occupied.push({x,y,w,h});
      label.attr({zlevel, ignore:false});
      label.setStyle({x, y, text, fill:priorityOf(p) ? copper : ink});
      if (measure) {
        measure({x, y});
        measure({x:x+w, y:y+h});
      }
    }
    for (let index = occupied.length; index < layer.childCount(); index++) layer.childAt(index).hide();
  }

  // 次元漫游项目组，2026-12-02：连接空间图层与地图事件并管理组件生命周期。
  function mount(host, {map = null, onSelect} = {}) {
    const layout = host.closest(".map-layout");
    const plot = document.createElement("div");
    plot.style.cssText = "position:absolute;inset:0;pointer-events:none;";
    plot.setAttribute("aria-hidden", "true");
    const notice = document.createElement("span");
    notice.className = "mobility-hover";
    const previousPointer = host.style.pointerEvents;
    const previousBackground = host.style.backgroundColor;
    const cursor = document.createElement("span");
    cursor.className = "mobility-route-cursor";
    cursor.setAttribute("aria-hidden","true");
    cursor.hidden = true;
    const guideFrame = document.createElement("span");
    guideFrame.className = "mobility-guide-route";
    guideFrame.setAttribute("aria-hidden", "true");
    guideFrame.hidden = true;
    host.append(plot, cursor, notice, guideFrame);
    let engine, chart, group, labels, ring, effects, focusLayer, view, points = [], picks = [], frame = 0, destroyed = false, loading = false;
    let hovered = "", drawnView = null, seriesDrawn = false, lastMotion, lastProjection;
    let effectTimer = 0, pendingTourCue = false, monthGains = null;
    let baseMap;
    let project, cursorPoint = null;
    let lastWidth, lastHeight;
    function showDrawing(show) {
      const local = show && !baseMap;
      if (plot.hidden === !show && host.hasAttribute("data-local-drawing") === local) return;
      plot.hidden = !show;
      host.style.pointerEvents = local ? "auto" : previousPointer;
      host.style.backgroundColor = local ? "#f3f4eb" : previousBackground;
      host.toggleAttribute("data-local-drawing", local);
    }
    function setCursor(point) {
      cursorPoint = point;
      const pixel = point && project?.(point.lng,point.lat);
      cursor.hidden = !pixel || !finite(pixel.x) || !finite(pixel.y);
      if (!cursor.hidden) cursor.style.transform = `translate3d(${pixel.x}px,${pixel.y}px,0)`;
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const touchPointer = window.matchMedia("(pointer: coarse)");
    const mapEvents = ["moving", "moveend", "zooming", "zoomend", "resize", "tilesloaded", "maptypechange"];
    function clearPreview() {
      focusLayer?.eachChild(child => child.stopAnimation());
      focusLayer?.removeAll();
    }
    function labelPoints(focus = [], measure = null) {
      const tours = view.dataset === "tours";
      const visible = tours ? picks.filter(point => point.value || point.name === view.selected) : picks;
      drawLabels(labels, engine.graphic, visible, view.selected, lastWidth, lastHeight, tours ? 4 : 0, measure, focus);
    }
    function previewRow({ detail }) {
      if (!view || !focusLayer || !picks.length || view.guidePreview ||
          detail.mode !== view.mode || detail.tours !== (view.dataset === "tours")) return;
      clearPreview();
      const { names, tours, order } = detail;
      labelPoints(names);
      if (!names.length) return;
      const g = engine.graphic;
      const stops = names.map(name => picks.find(point => point.name === name));
      const add = item => { item.zlevel = tours ? 4 : 0; item.z = item.z || 2; focusLayer.add(item); };
      const [a, b] = stops;
      if (tours && a && b) {
        const shape = tourShape(a, b);
        add(new g.BezierCurve({ shape, style: { stroke:copper, lineWidth:3.5, fill:null } }));
        add(curveArrow(g, curveAt(shape,.58), 7, { fill:copper, stroke:paper, lineWidth:1 }));
      } else if (!tours && order) {
        const leg = view.road?.legs.find(item => item.order === order);
        if (leg?.paths?.length) addRoad(add, g, leg, project, true);
        else if (a && b) addRoute(add, g, a, b, 1, true);
      }
      for (const point of stops) {
        if (!point) continue;
        const radius = point.radius + 4;
        const halo = new g.Circle({ z:6, shape:{cx:point.x, cy:point.y, r:radius},
          style:{stroke:copper, lineWidth:2.5, fill:null} });
        add(halo);
        if (!document.hidden && !reducedMotion.matches) {
          halo.animateFrom({ shape:{r:radius+7}, style:{opacity:0} }, {duration:190, easing:"cubicOut"});
        }
      }
    }
    function clearEffects() {
      clearTimeout(effectTimer);
      effects?.eachChild(child => child.stopAnimation());
      effects?.removeAll();
    }

    function queueCue(paint) {
      clearTimeout(effectTimer);
      // 地图取景结束后再强调本期数据，平移和缩放过程中只更新位置。
      effectTimer = setTimeout(() => {
        if (destroyed || reducedMotion.matches || document.hidden) return;
        paint();
      }, baseMap ? 150 : 25);
    }

    function pulseVisible(graphic, value) {
      const featured = picks.filter(point => value(point) > 0).sort((a,b) => value(b) - value(a)).slice(0, 5);
      featured.forEach((point, index) => pulse(graphic, effects, point, index * 37));
    }

    // 次元漫游项目组，2026-12-02：根据当前投影绘制点、方向、标签及选中状态。
    function draw() {
      frame = 0;
      if (destroyed || !view || !engine || (!points.length && !chart)) return;
      const width = host.clientWidth, height = host.clientHeight;
      if (width <= 0 || height <= 0) return;
      if (points.length) showDrawing(true);
      if (!chart) {
        chart = engine.init(plot, null, {renderer:"canvas", width, height});
        group = new engine.graphic.Group({silent:true});
        labels = new engine.graphic.Group({silent:true});
        ring = new engine.graphic.Circle({silent:true, ignore:true, z:6,
          style:{stroke:copper, fill:null, lineWidth:1.4}});
        effects = new engine.graphic.Group({silent:true,name:"atlas-cues"});
        focusLayer = new engine.graphic.Group({silent:true,name:"atlas-preview"});
        chart.getZr().add(group);
        chart.getZr().add(labels);
        chart.getZr().add(ring);
        chart.getZr().add(effects);
        chart.getZr().add(focusLayer);
      }
      const chartWidth = chart.getWidth(), chartHeight = chart.getHeight();
      const resizingSidebar = layout?.classList.contains("map-split-dragging");
      // The map clips the drawing. Reuse the canvas during a drag and grow it only when needed.
      let canvasWidth = width;
      if (resizingSidebar) {
        canvasWidth = chartWidth;
        if (width > chartWidth) canvasWidth = Math.ceil(width / 128) * 128;
      }
      const sizeChanged = chartWidth !== canvasWidth || chartHeight !== height;
      const boundsChanged = width !== lastWidth || height !== lastHeight;
      const tours = view.dataset === "tours";
      if (!points.length || tours !== (drawnView?.dataset === "tours")) {
        clearEffects();
        pendingTourCue = false;
        monthGains = null;
      }
      if (!points.length) {
        if (seriesDrawn) chart.setOption({ series: [] }, { replaceMerge: "series", silent: true });
        projections.delete(plot);
        seriesDrawn = false;
        group.removeAll();
        labels.eachChild(label => label.hide());
        ring.hide();
        picks = [];
        drawnView = view;
        project=null;
        setCursor(null);
        notice.hidden = true;
        guideFrame.hidden = true;
        return;
      }
      // Keep every month in the same geographic frame even without map tiles.
      const framePoints = view.mode === "dynamic" && view.venuePoints?.length ? view.venuePoints : points;
      if (baseMap) {
        const mapRect = baseMap.getContainer().getBoundingClientRect();
        const rect = host.getBoundingClientRect();
        project = (lng,lat) => {
          const pixel = baseMap.pointToPixel(new window.BMap.Point(lng,lat));
          return pixel && {x:pixel.x + mapRect.left - rect.left, y:pixel.y + mapRect.top - rect.top};
        };
      } else project = localProjection(framePoints, width, height);
      const add = el => group.add(el), g = engine.graphic;
      const projected = new Map();
      const geographicPixels = new Map();
      const pointMax = Math.max(1, view.maxValue || 0, ...points.map(p => Number(p.value) || 0));
      const symbols = points.map(point => ({
        ...point, radius: !tours && view.mode === "flow" ? 10 : 4 + 9 * Math.sqrt(Math.max(0, Number(point.value) || 0) / pointMax),
      }));
      for (const point of symbols) {
        const pixel = project(point.lng, point.lat);
        if (!pixel || !finite(pixel.x) || !finite(pixel.y)) continue;
        projected.set(point.name, {...point, ...pixel});
        geographicPixels.set(`${point.lng}/${point.lat}`, pixel);
      }
      const motion = !reducedMotion.matches && !document.hidden;
      const position = [...projected.values()].map(p => Math.round(p.x*4) + "," + Math.round(p.y*4)).join(";");
      const moved = position !== lastProjection;
      const updateSeries = !seriesDrawn || view !== drawnView || motion !== lastMotion;
      if (!moved && !sizeChanged && !boundsChanged && !updateSeries) return;
      lastProjection = position;
      lastWidth = width;
      lastHeight = height;
      const nextProjection = project;
      projections.set(plot, (lng, lat) => geographicPixels.get(`${lng}/${lat}`) || nextProjection(lng, lat));
      if (sizeChanged) chart.resize({ width: canvasWidth, height, silent: true });
      if (updateSeries) {
        registerBaidu(engine);
        chart.setOption({ animation: motion && (tours || view.mode === "dynamic"),
          animationDuration: tours ? 330 : 0, animationDurationUpdate: tours ? 370 : 240,
          animationEasing: "cubicOut", animationEasingUpdate: "cubicOut",
          series: locationSeries(view, symbols) },
        { replaceMerge: "series", silent: true });
        lastMotion = motion;
        seriesDrawn = true;
      } else if (moved && !sizeChanged) {
        chart.dispatchAction({ type: projectAction }, { silent: true });
      }
      group.removeAll();
      clearPreview();
      hovered = "";
      notice.textContent = baseMap ? "" : "经纬度位置示意";
      notice.hidden = Boolean(baseMap);
      notice.toggleAttribute("data-local-view", !baseMap);
      setCursor(cursorPoint);
      if (!baseMap) addGrid(add, g, framePoints, project, width, height);
      let left = width, top = height, right = 0, bottom = 0;
      const measure = view.guidePreview && view.mode === "flow" ? ({ x, y }) => {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      } : null;
      function showGuideRoute() {
        const x = Math.max(0, Math.round(left) - 17), y = Math.max(0, Math.round(top) - 17);
        const w = Math.min(width, Math.round(right) + 17) - x;
        const h = Math.min(height, Math.round(bottom) + 17) - y;
        guideFrame.hidden = !measure || w <= 0 || h <= 0;
        if (guideFrame.hidden) return;
        const position = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
        if (guideFrame.getAttribute("style") === position) return;
        guideFrame.setAttribute("style", position);
        guideFrame.dispatchEvent(new Event("roam-guide-layout", { bubbles:true }));
      }
      if (!tours && view.mode === "flow") {
        const routes = view.routes || [];
        const peak = Math.max(1, ...routes.map(r => Number(r.value) || 0));
        for (const r of routes) {
          const a = projected.get(r.from), b = projected.get(r.to);
          const active = !!view.selected && (view.selected === r.from || view.selected === r.to);
          const leg = view.road?.legs.find(leg => leg.order === r.order);
          if (leg?.paths?.length) addRoad(add,g,leg,project,active,measure);
          else if (a && b) addRoute(add, g, a, b, Math.sqrt(Math.max(0, Number(r.value) || 0) / peak), active);
        }
      }
      picks = [...projected.values()].filter(p => p.x >= -p.radius && p.y >= -p.radius &&
        p.x <= width + p.radius && p.y <= height + p.radius);
      // 命中检测优先考虑可见区域内的点。
      picks.sort((a,b) => b.radius - a.radius);
      const choice = projected.get(view.selected);
      if (choice && (!tours || choice.value)) {
        ring.attr({zlevel: tours ? 4 : 0, ignore:false});
        ring.setShape({cx:choice.x, cy:choice.y, r:choice.radius+3});
      } else ring.hide();
      if (tours) {
        const paths = view.mode === "flow" ? addTourArrows(add,g,view,projected,width,height) : [];
        if (measure && view.route) for (const path of paths) {
          measure({ x:path.x1, y:path.y1 });
          measure({ x:path.x2, y:path.y2 });
          measure(curveAt(path, .5));
        }
        labelPoints([], view.route ? measure : null);
        showGuideRoute();
        group.eachChild(child => { child.zlevel = 4; });
        const changedStep = view.mode !== drawnView?.mode || view.month !== drawnView?.month ||
          view.extentKey !== drawnView?.extentKey || view.selected !== drawnView?.selected || view.route !== drawnView?.route;
        const paused = drawnView?.playing && !view.playing && !changedStep;
        if (moved || changedStep || paused || !motion) clearEffects();
        if (changedStep || view.playing && !drawnView?.playing)
          pendingTourCue = motion && (view.mode !== "static" || Boolean(view.selected));
        if (paused || !motion) pendingTourCue = false;
        if (pendingTourCue && (view.mode !== "flow" || paths.length)) queueCue(() => {
          pendingTourCue = false;
          if (view.mode === "flow") traceTours(g, effects, paths);
          else pulseVisible(g, point => view.selected && point.name !== view.selected ? 0 : point.value);
        });
        drawnView = view;
        return;
      }
      if (measure && !view.road?.legs?.length) picks.forEach(measure);
      labelPoints([], measure);
      showGuideRoute();
      if (moved || view !== drawnView || !motion) clearEffects();
      if (!motion || view.mode !== "dynamic") monthGains = null;
      else if (drawnView?.mode === "dynamic" && drawnView.month !== view.month) {
        const counts = new Map((drawnView.points || []).map(point => [point.name, point.value]));
        monthGains = new Map(points.map(point => [point.name, point.value - (counts.get(point.name) || 0)]));
      }
      if (monthGains) queueCue(() => {
        pulseVisible(g, point => monthGains.get(point.name) || 0);
        monthGains = null;
      });
      drawnView = view;
    }

    // 次元漫游项目组，2026-12-02：将同帧内的移动和尺寸变化合并为一次绘制。
    function schedule() {
      if (!destroyed && !frame) frame = requestAnimationFrame(draw);
    }
    // 次元漫游项目组，2026-12-02：按需加载本地 ECharts，并保留失败后的重试能力。
    function load() {
      if (engine || loading) return;
      loading = true;
      Promise.resolve().then(() => window.RoamECharts.load()).then(result => {
        if (destroyed) return;
        engine = result;
        schedule();
      }).catch(() => {
        if (!destroyed && points.length) {
          notice.hidden = false;
          notice.textContent = "位置图暂时无法加载";
        }
      }).finally(() => {loading = false;});
    }
    // 次元漫游项目组，2026-12-02：把鼠标或触摸位置映射到最近的可选点。
    function hit(event) {
      let x, y;
      const rect = host.getBoundingClientRect();
      if (baseMap) {
        const pixel = event.pixel || (event.point && baseMap.pointToPixel(event.point));
        if (!pixel) return;
        const mapRect = baseMap.getContainer().getBoundingClientRect();
        x = pixel.x + mapRect.left - rect.left;
        y = pixel.y + mapRect.top - rect.top;
      } else {
        x = event.clientX - rect.left;
        y = event.clientY - rect.top;
      }
      let nearest, distance = Infinity;
      const minimumRadius = touchPointer.matches ? 19 : 12;
      for (const p of picks) {
        const squared = (x - p.x) ** 2 + (y - p.y) ** 2;
        if (squared <= Math.max(minimumRadius, p.radius + 4) ** 2 && squared < distance) {
          nearest = p;
          distance = squared;
        }
      }
      return nearest;
    }
    // 次元漫游项目组，2026-12-02：通知侧栏切换到点击的地点。
    function click(event) {
      const point = hit(event);
      if (point) onSelect?.(point.name);
    }
    // 次元漫游项目组，2026-12-02：显示指向地点的实际指标与单位。
    function hover(event) {
      const point = hit(event);
      if ((point?.name || "") === hovered) return;
      hovered = point?.name || "";
      notice.hidden = !point && Boolean(baseMap);
      notice.textContent = point ? point.name + " · " + (view.metricLabel || "") + " " +
        number.format(Number(point.value) || 0) + (view.unit || "") : (baseMap ? "" : "经纬度位置示意");
    }
    // 次元漫游项目组，2026-12-02：离开图层时收起悬停值。
    function leave() {
      hovered = "";
      notice.hidden = Boolean(baseMap);
      notice.textContent = baseMap ? "" : "经纬度位置示意";
    }
    // 次元漫游项目组，2026-12-02：根据公开或本机模式切换事件接收方。
    function bindEvents(targetMap, subscribe) {
      if (targetMap === undefined) return;
      const target = targetMap || host;
      const bind = subscribe ? "addEventListener" : "removeEventListener";
      target[bind]("click", click);
      target[bind]("mousemove", hover);
      target[bind](targetMap ? "mouseout" : "mouseleave", leave);
      if (targetMap) for (const name of mapEvents) targetMap[bind](name, schedule);
    }
    const observer = window.ResizeObserver ? new ResizeObserver(schedule) : null;
    observer?.observe(host);
    layout?.addEventListener("roam-map-sidebar-settled", schedule);
    layout?.addEventListener("roam-atlas-preview", previewRow);
    window.addEventListener("resize", schedule);
    reducedMotion.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);
    notice.hidden = true;
    return {
      setCursor,
      setMap(provider) { map = provider || null; },
      pause() {
        cancelAnimationFrame(frame);
        frame = 0;
        bindEvents(baseMap, false);
        baseMap = undefined;
        view = drawnView = null;
        project = cursorPoint = null;
        points = picks = [];
        pendingTourCue = false;
        monthGains = null;
        clearEffects();
        clearPreview();
        showDrawing(false);
        notice.hidden = cursor.hidden = guideFrame.hidden = true;
      },
      // 次元漫游项目组，2026-12-02：切换视图；私人行程始终使用本机投影。
      render(next) {
        const allowedMap = next.private ? null : map;
        const mapChanged = baseMap !== allowedMap;
        if (mapChanged) {
          bindEvents(baseMap, false);
          baseMap = allowedMap;
          bindEvents(baseMap, true);
          picks = [];
        }
        view = next;
        points = (view.points || []).filter(point => point.name && finite(point.lng) && finite(point.lat) &&
          (view.dataset !== "tours" || view.mode !== "flow" || point.value > 0));
        hovered = "";
        clearPreview();
        if (!points.length) {
          picks = [];
          notice.hidden = guideFrame.hidden = cursor.hidden = true;
        }
        if (!points.length || mapChanged) showDrawing(false);
        if (points.length) load();
        schedule();
      },
      // 次元漫游项目组，2026-12-02：清理监听、绘制任务及 ECharts 实例。
      destroy() {
        destroyed = true;
        cancelAnimationFrame(frame);
        observer?.disconnect();
        layout?.removeEventListener("roam-map-sidebar-settled", schedule);
        layout?.removeEventListener("roam-atlas-preview", previewRow);
        window.removeEventListener("resize", schedule);
        reducedMotion.removeEventListener("change", schedule);
        document.removeEventListener("visibilitychange", schedule);
        bindEvents(baseMap, false);
        clearEffects();
        showDrawing(false);
        chart?.dispose();
        projections.delete(plot);
        plot.remove(); cursor.remove(); notice.remove(); guideFrame.remove();
        points = picks = [];
      },
    };
  }

  window.RoamMobilityOverlay = {mount, sceneMargins};
})();
