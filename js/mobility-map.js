/* 城市观察在活动地图上绘制统计图层，底图由活动地图管理。 */
(() => {
  "use strict";
  const A = window.Roam, motion = window.RoamPageMotion;
  const supports = mode => ["static", "dynamic", "flow"].includes(mode);
  const tourKeys = { project: "project", year: "tourYear", selected: "tourCity", month: "tourMonth",
    coverage: "tourSource", route: "tourRoute" };
  const scopeKeys = ["city", "work", "month", "monthBy", "date", "fromDate", "toDate", "type", "status", "origin", "verified", "q"];

  function activityParams(params) {
    const result = new URLSearchParams(params);
    for (const key of ["atlas", "dataset", "edition", "basis", ...Object.values(tourKeys)]) result.delete(key);
    return result;
  }

  const scopeKey = params => JSON.stringify([...scopeKeys, "topic"].map(key => params.get(key) || ""));
  const address = params => "#/map" + (params.size ? "?" + params : "");

  function mount(sidebar, stage, searchSlot, params, { onClose, onRecord, onAddress, onScene, locateVenue, activityLookup, getTrip, getEvents, retryActivities }) {
    const Overlay = window.RoamMobilityOverlay;
    sidebar.innerHTML = `
      <header class="mobility-head"><h2 id="atlas-title">地图统计</h2>
        <button type="button" data-atlas-close aria-label="关闭统计">×</button>
        <nav class="mobility-datasets" aria-label="统计内容">
          <button type="button" data-dataset-choice="activities" aria-controls="atlas-activities" aria-pressed="false">线下活动</button>
          <button type="button" data-dataset-choice="tours" aria-controls="atlas-tours" aria-pressed="false">巡展巡演</button>
        </nav>
      </header>
      <div class="mobility-panel" id="atlas-activities" hidden></div>
      <div class="mobility-panel" id="atlas-tours" hidden></div>`;
    const hud = document.createElement("div");
    hud.className = "mobility-layer";
    hud.innerHTML = `<div class="mobility-drawing"></div>
      <p class="mobility-empty-scene" hidden></p>
      <p class="mobility-map-status" role="status" hidden>个人行程 · 仅在本机显示</p>
      <section class="mobility-replay" aria-label="沿已查道路演示路线" hidden></section>
      <div class="mobility-legend" hidden></div>`;
    stage.append(hud);

    const find = s => sidebar.querySelector(s);
    const datasets = find(".mobility-datasets"), closeButton = find("[data-atlas-close]");
    const stopDatasetKeys = motion.bindChoiceKeys(datasets, { activate:true });
    const drawing = hud.querySelector(".mobility-drawing"), legend = hud.querySelector(".mobility-legend");
    const localNotice = hud.querySelector(".mobility-map-status");
    const emptyScene = hud.querySelector(".mobility-empty-scene");
    const instances = new Map(), cameras = new Map();
    let dataset, panel, map, viewport, view, roadResult, directoryCamera, overviewCamera, reportDataset;
    let visible = true, waitingForTiles = false;
    let fittedTour;
    let firstActivityView = true;
    const scenePoints = () => {
      const points = view?.venuePoints ?? view?.points ?? [];
      return view?.venuePoints || (view?.dataset === "tours" && (view.mode === "flow" || view.selected))
        ? points.filter(point => point.value > 0) : points;
    };
    const overlay = Overlay.mount(drawing, { onSelect(name) {
      if (view?.venuePoints) panel?.selectVenue(name, true);
      else panel?.select(name, dataset === "activities" && view?.mode !== "flow");
    } });
    const replay = window.RoamMobilityReplay.mount(hud.querySelector(".mobility-replay"), overlay.setCursor);
    const roads = window.RoamMobilityRoads.create(result => {
      if (!visible || dataset !== "activities" || view?.mode !== "flow" || result.key !== view.extentKey) return;
      roadResult = result;
      panel?.setRoads(result);
      draw();
    });

    function draw() {
      if (!visible || !view) return;
      const isTour = view.dataset === "tours";
      const flow = view.mode === "flow";
      const road = !isTour && flow && roadResult?.key === view.extentKey ? roadResult : null;
      if (!isTour && flow && view.points?.length) {
        const drawn = new Set(road?.legs?.filter(leg => leg.paths?.length).map(leg => leg.order));
        const measured = view.routes.filter(route => drawn.has(route.order)).length;
        legend.hidden = !view.routes.length;
        legend.textContent = !measured ? "虚线箭头表示停靠顺序" :
          measured < view.routes.length ? "实线为已查道路，虚线为站序" :
          view.private ? "箭头表示行进方向" : "箭头表示步行方向";
      }
      const layer = view.venuePoints ? { ...view, points:scenePoints(), selected:view.venueName,
        maxValue:view.venuePeak, metricLabel:"活动", unit:"场" } :
        isTour && !flow && view.selected ? { ...view, points:scenePoints() } : view;
      overlay.render({ ...layer, road, guidePreview: sidebar.hasAttribute("data-guide-atlas-preview") });
      replay.update(view, road);
    }

    function fit(rows = scenePoints()) {
      if (!viewport || !view || view.private) return false;
      const points = rows.filter(point => Number.isFinite(point.lng) && Number.isFinite(point.lat))
        .map(point => new BMap.Point(point.lng, point.lat));
      if (!points.length) return false;
      if (points.length === 1) viewport.focus(points[0], view.venuePoints ? 14 : 10);
      else viewport.fit(points, view.mode === "flow" ? Overlay.sceneMargins : [65, 50, 60, 50]);
      return true;
    }

    const cameraPosition = () => viewport?.position() || null;

    function focusInitialActivities() {
      if (!firstActivityView || !viewport || !view || view.dataset === "tours") return;
      const points = (view.mode === "dynamic" ? view.venuePoints : null) ?? scenePoints();
      if (!points.length) return;
      firstActivityView = false;
      if (view.selected || view.mode === "flow") fit(points);
    }

    function cameraScope(report) {
      if (report.dataset !== "tours") return report.mode === "flow" ? report.extentKey : report.selected || "all";
      const query = report.lookup;
      return JSON.stringify([report.mode === "flow", report.project, report.year, report.coverage,
        report.selected, report.route, query?.term, query?.area, query?.month]);
    }

    function focusTour() {
      if (view?.dataset !== "tours" || view.loading) return;
      const scope = cameraScope(view);
      if (scope !== fittedTour && fit()) fittedTour = scope;
    }

    function focusCity(name) {
      if (view?.private) return;
      const point = view?.points?.find(city => city.name === name);
      if (!point) return;
      const area = view.mode === "dynamic" ? view.venuePoints : undefined;
      if (viewport && (!view.venuePoints || !fit(area))) viewport.focus(new BMap.Point(point.lng, point.lat), 10);
      if (matchMedia("(max-width: 760px) and (orientation: portrait)").matches)
        stage.scrollIntoView({ block:"nearest", behavior:A.motion.matches ? "instant" : "smooth" });
    }

    function syncScene() {
      const local = Boolean(view?.private);
      const points = scenePoints();
      const blank = view && !view.loading && !points.length && (!map || local);
      emptyScene.hidden = !blank;
      if (blank) {
        const routes = view.mode === "flow";
        if (local) emptyScene.textContent = "先把两个地点加入同一天的行程，再来看路线。";
        else if (view.dataset === "tours") emptyScene.textContent = routes
          ? "没有相连的巡回站点，试试换个项目或年份。" : "这段时间没有可标出的巡回站点。";
        else if (routes) emptyScene.textContent = "暂无散步路线。也可以选「我的分日行程」，看自己安排的路线。";
        else emptyScene.textContent = "这里还没有可标出的场馆。换个日期或城市试试。";
      }
      localNotice.hidden = !local || blank;
      onScene({ local, canFit:Boolean(points.length && viewport && !local) });
      overlay.setMap(visible && !local && !waitingForTiles ? map : null);
    }

    function writeAddress(next, filters) {
      params.set("atlas", next.mode);
      if (next.dataset === "tours") {
        params.set("dataset", "tours");
        if (!next.loading) for (const [field, key] of Object.entries(tourKeys)) {
          if (!next.lookup && next[field] && (field !== "coverage" || next[field] === "online")) params.set(key, next[field]);
          else params.delete(key);
        }
      } else {
        params.delete("dataset");
        for (const key of Object.values(tourKeys)) params.delete(key);
        if (filters) {
          const scope = new URLSearchParams(window.RoamMapState.statsHref(filters).split("?")[1]);
          for (const key of scopeKeys) {
            if (scope.has(key)) params.set(key, scope.get(key));
            else params.delete(key);
          }
        }
        if (next.hosted) params.set("basis", "hosting");
        else params.delete("basis");
      }
      onAddress(address(params));
    }

    function update(next, filters) {
      if (!visible) return;
      const previous = view;
      view = next;
      const flow = next.mode === "flow", tours = next.dataset === "tours";
      const tourFlowCaption = next.selected ? "箭头指向下一站，显示与" + next.selected + "相连的巡回段" :
        "箭头指向下一站，线越粗，接续越多";
      const caption = tours ? (flow ? tourFlowCaption :
        next.mode === "dynamic" ? "圆内是当月开场的站数" : "圆内是各城的巡回站数") :
        flow ? "箭头表示行程顺序" : next.venuePoints ? "圆越大，场次越多" :
          next.mode === "dynamic" ? next.hosted ? "圆越大，当月举办越多" : "圆越大，当月开始的活动越多" :
          next.unit === "处" ? "圆越大，场馆越多" : "圆越大，活动越多";
      legend.hidden = !scenePoints().length || (tours && flow && !next.routes?.length);
      hud.dataset.mode = next.mode;
      legend.classList.toggle("is-route", flow);
      if (legend.textContent !== caption) legend.textContent = caption;
      writeAddress(next, filters);
      syncScene();

      const sameDataset = previous && (previous.dataset === "tours") === tours;
      const chosenRoute = !tours && flow && next.extentKey && previous?.extentKey !== next.extentKey;
      const leftRoute = sameDataset && !tours && !flow && previous.mode === "flow";
      const stayedInActivities = sameDataset && !tours && !flow && previous.mode !== "flow";
      const openedCityTimeline = stayedInActivities && next.mode === "dynamic" && previous.mode !== "dynamic" && next.venuePoints?.length;
      if (chosenRoute && sameDataset && previous.mode !== "flow") directoryCamera = cameraPosition();
      if (stayedInActivities && next.selected && !previous.selected) overviewCamera = cameraPosition();
      const saved = cameras.get(dataset);
      if (saved && !next.loading) cameras.delete(dataset);
      if (!next.loading && saved && viewport && saved.scope === cameraScope(next)) {
        viewport.focus(saved.center, saved.zoom);
        if (tours) fittedTour = saved.scope;
      } else if (stayedInActivities && !next.selected && previous.selected) {
        if (overviewCamera && viewport) viewport.focus(overviewCamera.center, overviewCamera.zoom);
        else fit();
        overviewCamera = null;
      } else if (leftRoute && directoryCamera && viewport)
        viewport.focus(directoryCamera.center, directoryCamera.zoom);
      // Give the months a common frame so a later venue cannot fall outside the first month's extent.
      else if (openedCityTimeline) fit(next.venuePoints);
      else if (chosenRoute) fit();
      else if (tours) focusTour();
      else if (previous?.dataset === "tours" && !next.loading && viewport) {
        if (fit(next.venuePoints || scenePoints())) firstActivityView = false;
      }
      else focusInitialActivities();

      if (!tours) roads.update(next, map);
      draw();
      if (Number.isFinite(next.headline) && reportDataset !== dataset) {
        const initial = !reportDataset;
        reportDataset = dataset;
        motion.unfold(find("#atlas-" + dataset + " .mobility-figure"), {
          hinge: initial ? "right" : "top", direction: initial || tours ? 1 : -1, duration: 310,
        });
      }
      if (scenePoints().length && (!previous?.points?.length || !sameDataset || Boolean(next.venuePoints) !== Boolean(previous.venuePoints)))
        motion.reveal(drawing, { distance:0, duration:225 });
    }

    const activityOptions = {
      onFocus:focusCity, onRecord, locateVenue, activityLookup, params,
      edition:params.get("edition"), initialMonth:params.get("month"),
      onEdition(value) {
        if (value === "snapshot") params.set("edition", value);
        else params.delete("edition");
        onAddress(address(params));
      },
      getEvents, retryActivities, getTrip,
    };

    function switchDataset(next) {
      if (dataset === next) return;
      const previous = dataset;
      const camera = previous && view && !view.loading && !view.private && cameraPosition();
      if (camera) cameras.set(previous, { ...camera, scope:cameraScope(view) });
      panel?.pause();
      if (previous) find("#atlas-" + previous).hidden = true;
      roads.reset();
      roadResult = null;
      fittedTour = undefined;
      dataset = next;
      sidebar.dataset.dataset = next;
      hud.dataset.dataset = next;
      for (const button of datasets.querySelectorAll("button"))
        button.setAttribute("aria-pressed", String(button.dataset.datasetChoice === next));
      const host = find("#atlas-" + next);
      host.hidden = false;
      panel = instances.get(next);
      if (panel) panel.open();
      else {
        const onView = (report, filters) => { if (dataset === next) update(report, filters); };
        panel = next === "tours" ? window.RoamTourAtlas.mount(host, { onView, onFocus:focusCity, onRecord, params })
          : window.RoamMobilityAtlas.mount(host, { ...activityOptions, onView });
        instances.set(next, panel);
        panel.open(params.get("atlas"));
      }
      searchSlot.replaceChildren(panel.searchForm);
    }

    datasets.addEventListener("click", event => {
      const next = event.target.closest("[data-dataset-choice]")?.dataset.datasetChoice;
      if (next) switchDataset(next);
    });
    closeButton.addEventListener("click", () => onClose());
    switchDataset(params.get("dataset") === "tours" ? "tours" : "activities");
    return {
      fit,
      activitySelection() {
        if (dataset !== "activities" || !view || view.mode === "flow" || params.get("edition") === "snapshot") return null;
        const scope = new URLSearchParams();
        for (const key of scopeKeys) if (params.has(key)) scope.set(key, params.get(key));
        return { scope, lookup: panel.currentLookup() };
      },
      syncActivities(catalog) { instances.get("activities")?.syncActivities(catalog); },
      useScene(nextMap, nextViewport, { waiting = false } = {}) {
        const changed = waitingForTiles !== waiting;
        waitingForTiles = waiting;
        if (map === nextMap && viewport === nextViewport) {
          if (visible && changed) { syncScene(); draw(); }
          return;
        }
        map = nextMap;
        viewport = nextViewport;
        cameras.clear();
        directoryCamera = overviewCamera = null;
        fittedTour = undefined;
        if (!visible) return;
        syncScene();
        focusTour();
        if (view?.mode !== "flow" || view.dataset === "tours") focusInitialActivities();
        else fit();
        instances.get("activities")?.refreshLocations();
        if (view?.dataset !== "tours") roads.update(view, map);
        draw();
      },
      pause() {
        visible = false;
        view = null;
        fittedTour = undefined;
        reportDataset = null;
        hud.hidden = true;
        panel.pause();
        replay.pause();
        overlay.pause();
        viewport?.cancelPending();
        roads.reset();
      },
      sameScope(request) {
        const next = request.get("dataset") === "tours" ? "tours" : "activities";
        const fields = next === "tours" ? Object.values(tourKeys) : ["edition", "basis"];
        return next === dataset && fields.every(key => (params.get(key) || "") === (request.get(key) || ""));
      },
      resume(mode) {
        visible = true;
        hud.hidden = false;
        const keepCamera = !mode || params.get("atlas") === mode;
        if (!keepCamera) firstActivityView = true;
        panel.open(mode);
        return keepCamera;
      },
      destroy() {
        visible = false;
        stopDatasetKeys();
        for (const instance of instances.values()) instance.destroy();
        replay.destroy();
        roads.reset();
        overlay.destroy();
        hud.remove();
        searchSlot.replaceChildren();
        sidebar.replaceChildren();
      },
    };
  }

  window.RoamMobilityMap = { supports, mount, activityParams, scopeKey, address };
})();
