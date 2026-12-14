/* 展示北京行程并调用百度地图。提取规则和分日安排见 beijing-itinerary.js。 */
(() => {
  const A = window.Roam;
  const Data = window.RoamBeijingItinerary;

  function mount(root) {
    const { $, $$, esc, icon } = A;
    const find = (selector) => $(selector, root);
    const params = A.routeParams();
    const autoExtract = params.get("extract") === "whu";
    let alive = true;
    let generation = 0;
    let selected = Number(params.get("day")) || 0;
    let matches = [];
    let days = [];
    let sdk, map, viewport, geocoder;
    let locating = false;
    let message = "正在读取行程…";
    let showRetry = false;
    let points = new Map();
    let roads = new Map();
    const pending = new Set();
    let drawn = [];
    let markers = [];

    root.innerHTML = `<section class="bj-page wrap" aria-labelledby="bj-title">
      <header class="bj-heading">
        <div><h1 id="bj-title" data-title-art="beijing">北京六日巡游</h1></div>
        <a href="#/map">活动地图 ${icon("right")}</a>
      </header>
      <details class="bj-source">
        <summary><strong>行程原文与地点</strong><span id="bj-extracted" role="status">读取中</span></summary>
        <form class="bj-text" id="bj-text-form">
          <label for="bj-input">行程原文</label>
          <textarea id="bj-input" maxlength="2000" rows="4"></textarea>
          <div class="bj-text-actions">
            <button class="button small solid" type="submit">规则提取</button>
            <button class="button small outline" id="bj-ai" type="button" disabled title="需要本机武大 MaaS 凭据">武大 AI 提取地点</button>
            <button class="text-button" id="bj-reset" type="button">恢复原文</button>
            <span id="bj-extract-method" role="status"></span>
          </div>
        </form>
        <div id="bj-coordinates" class="bj-coordinates"></div>
      </details>
      <div class="bj-layout">
        <section class="bj-map-card" aria-label="北京分日路线地图">
          <nav id="bj-days" class="bj-days" aria-label="选择每日路线"></nav>
          <div class="bj-map-frame">
            <div id="bj-map" class="bj-map" role="region" aria-label="百度地图"></div>
            <button type="button" id="bj-plan-jump" class="button outline small" hidden>查看分日行程</button>
          </div>
          <div class="bj-map-foot"><p id="bj-status" role="status">正在读取行程…</p><button type="button" id="bj-retry" class="text-button" hidden>重试地图</button></div>
        </section>
        <aside class="bj-side" aria-label="游玩时段与住宿">
          <div class="bj-stay">
            <div><h2>住宿 · 连住 5 晚</h2><button type="button" class="text-button" id="bj-lodging" disabled>在地图上查看</button></div>
            <p><strong>${esc(Data.lodging.name)}</strong><br>${esc(Data.lodging.address)}</p>
            <p>周二入住，周日退房。六天均从这一地点往返</p>
          </div>
          <div id="bj-plan"></div>
        </aside>
      </div>
    </section>`;

    const mapElement = find("#bj-map");
    const input = find("#bj-input");
    const extractMethod = find("#bj-extract-method");
    if (params.get("tool") === "places") {
      const source = find(".bj-source");
      source.open = true;
      source.querySelector("summary").focus({ preventScroll: true });
    }
    const lodgingButton = find("#bj-lodging");
    const planJump = find("#bj-plan-jump");
    let problem = "";
    let extractRequest = 0;

    const currentDay = () => days.find((day) => day.id === selected);
    function legs(day) {
      const trip = [
        Data.lodging,
        ...day.stops.map(({ place }) => place),
        Data.lodging,
      ];
      return trip.slice(1).map((place, i) => [trip[i], place]);
    }
    const there = (point) =>
      point && Number.isFinite(point.lng) && Number.isFinite(point.lat);

    function distanceLabel(result) {
      return `驾车约 ${(result.distance / 1000).toFixed(1)} 公里 · ${Math.ceil(result.duration / 60)} 分钟`;
    }

    function drawPlan() {
      const view = find("#bj-plan");
      const day = currentDay();
      if (!days.length) {
        view.innerHTML =
          '<p class="bj-empty">还未识别到题中景点，可以恢复原题或修改游览描述</p>';
        return;
      }
      if (!day) {
        view.innerHTML = `<h2>分日安排</h2><ol class="bj-overview">${days
          .map(
            (item) => `<li>
          <button type="button" data-bj-day="${item.id}" style="--day-color:${item.color}">
            <span class="bj-day-name">${item.weekday} <strong>${item.title}</strong></span>
            <span>${item.stops.map(({ place }) => esc(place.name)).join(" · ")}</span>
          </button></li>`,
          )
          .join("")}</ol>`;
        return;
      }
      const result = roads.get(day.id)?.result;
      const metric = result?.complete
        ? distanceLabel(result)
        : result
          ? "部分道路暂未返回，地图保留顺序连线"
          : !map && showRetry
            ? "道路与车程暂不可用"
            : "正在获取百度道路与车程…";
      const segmentList = result?.segments.some(Boolean)
        ? `<details class="bj-segments"><summary>各段车程</summary><ol>${legs(
            day,
          )
            .map(([from, to], index) => {
              const segment = result.segments[index];
              return `<li>${esc(from.name)} → ${esc(to.name)}<br>${segment ? distanceLabel(segment) : "等待道路结果"}</li>`;
            })
            .join("")}</ol></details>`
        : "";
      view.innerHTML = `<div class="bj-day-detail" style="--day-color:${day.color}">
        <h2>${day.weekday} · ${day.title}</h2>
        <p class="bj-route-metric" data-bj-complete="${result?.complete || false}">${esc(metric)}</p>
        <ol class="bj-schedule">
          <li><time>${day.departure}</time><strong>从住宿点出发</strong></li>
          ${day.stops.map(({ place, time, description }) => `<li><time>${time}</time><div><strong>${esc(place.name)}</strong><p>${esc(description)}</p></div></li>`).join("")}
          <li><time>${day.back}</time><strong>${day.id === 6 ? "回住宿点取行李" : "返回住宿点"}</strong></li>
        </ol>
        <p class="bj-day-note">${esc(day.note)}${day.source ? ` <a href="${day.source[1]}" target="_blank" rel="noreferrer">${day.source[0]} ${icon("external")}</a>` : ""}</p>
        ${segmentList}
      </div>`;
    }

    function drawCoordinates() {
      find("#bj-extracted").textContent = `已识别 ${matches.length} 处景点`;
      find("#bj-coordinates").innerHTML = matches.length
        ? `<table>
        <thead><tr><th scope="col">识别词</th><th scope="col">景点</th><th scope="col">百度坐标（BD-09）</th></tr></thead>
        <tbody>${matches
          .map(({ place, alias }) => {
            const point = points.get(place.id);
            const position = point
              ? `${point.lng.toFixed(5)}, ${point.lat.toFixed(5)}`
              : locating
                ? "定位中"
                : "待定位";
            return `<tr><td>${esc(alias)}</td><td>${esc(place.name)}</td><td>${position}</td></tr>`;
          })
          .join("")}</tbody></table>`
        : "";
    }

    function controls() {
      const tabs = [
        { id: 0, label: "全程" },
        ...days.map((day) => ({
          id: day.id,
          label: `第 ${day.id} 天`,
          color: day.color,
        })),
      ];
      find("#bj-days").innerHTML = tabs
        .map(
          (tab) =>
            `<button type="button" data-bj-day="${tab.id}" aria-pressed="${selected === tab.id}"${tab.color ? ` style="--day-color:${tab.color}"` : ""}>${tab.label}</button>`,
        )
        .join("");
    }

    function updateStatus() {
      const complete = days.filter(
        (day) => roads.get(day.id)?.result?.complete,
      ).length;
      const partial = days.some(
        (day) => roads.get(day.id)?.result?.complete === false,
      );
      mapElement.dataset.daysPlanned = String(complete);
      mapElement.dataset.sightsLocated = String(
        matches.filter(({ place }) => points.has(place.id)).length,
      );
      lodgingButton.disabled = !points.has(Data.lodging.id);
      const offline = showRetry && !map;
      mapElement.parentElement.classList.toggle("is-unavailable", offline);
      planJump.hidden = !offline;
      find("#bj-status").textContent =
        message ||
        `道路路线 ${complete}/${days.length} 天 · ${complete === days.length ? "驾车估算" : "虚线表示顺序"}`;
      find("#bj-retry").hidden = !(showRetry || partial);
    }

    function drawRoutes() {
      for (const overlay of drawn) map.removeOverlay(overlay);
      drawn = [];
      const day = currentDay();
      for (const item of day ? [day] : days) {
        const result = roads.get(item.id)?.result;
        legs(item).forEach(([first, last], index) => {
          const from = points.get(first.id),
            to = points.get(last.id);
          if (!from || !to) return;
          const path = result?.segments[index]?.path;
          const line = new sdk.Polyline(path || [from, to], {
            strokeColor: item.color,
            strokeOpacity: day ? 0.91 : 0.78,
            strokeWeight: day ? 5 : 4,
            strokeStyle: path ? "solid" : "dashed",
          });
          map.addOverlay(line);
          drawn.push(line);
        });
      }
    }

    function openPlace(place, point) {
      const detail = place.address
        ? `<p>${esc(place.address)}</p><p><a href="${esc(place.source)}" target="_blank" rel="noreferrer">酒店资料</a></p>`
        : "";
      map.openInfoWindow(
        new sdk.InfoWindow(`${detail}<p>BD-09 ${point.lng.toFixed(5)}, ${point.lat.toFixed(5)}</p>`, {
          title: esc(place.name),
          width: 250,
        }),
        point,
      );
    }

    function drawStops() {
      if (!map || !viewport) return;
      for (const marker of markers) map.removeOverlay(marker);
      markers = [];
      const day = currentDay();
      const places = [
        Data.lodging,
        ...(day
          ? day.stops.map(({ place }) => place)
          : matches.map(({ place }) => place)),
      ];
      const visible = [];
      for (const place of places) {
        const point = points.get(place.id);
        if (!point) continue;
        const isLodging = place.id === Data.lodging.id;
        const labelText = isLodging ? `住宿 · ${place.name}` : place.name;
        const marker = new sdk.Marker(point, { title: labelText });
        const label = new sdk.Label(esc(labelText), {
          offset: new sdk.Size(16, -12),
        });
        label.setStyle({
          border: isLodging ? "1px solid #315c53" : "1px solid #e1dcd4",
          color: isLodging ? "#fff" : "#272822",
          backgroundColor: isLodging ? "#315c53" : "#fff",
          fontWeight: isLodging ? "700" : "400",
          borderRadius: "3px",
          padding: "3px 6px",
          fontSize: "12px",
        });
        marker.setLabel(label);
        marker.addEventListener("click", () => openPlace(place, point));
        map.addOverlay(marker);
        markers.push(marker);
        visible.push(point);
      }
      drawRoutes();
      if (visible.length) viewport.fit(visible, [52, 42, 54, 86]);
    }

    function serviceResult(invoke, waitMs = 7000) {
      return new Promise((resolve) => {
        const finish = (value = null) => {
          if (!pending.delete(finish)) return;
          clearTimeout(timer);
          resolve(alive ? value : null);
        };
        pending.add(finish);
        const timer = setTimeout(finish, waitMs);
        try {
          invoke(finish);
        } catch {
          finish();
        }
      });
    }

    async function locate(place, token) {
      for (const name of place.queries) {
        if (!alive || token !== generation) return null;
        const point = await serviceResult((done) =>
          geocoder.getPoint(name, done, "北京市"),
        );
        if (!there(point)) continue;
        const address = await serviceResult((done) =>
          geocoder.getLocation(point, done),
        );
        if (address?.addressComponents?.district === place.district)
          return point;
      }
      return null;
    }

    function road(from, to) {
      return serviceResult((done) => {
        const service = new sdk.DrivingRoute("北京市", {
          onSearchComplete(results) {
            try {
              const plan = service.getStatus() === 0 && results?.getPlan(0);
              if (!plan) {
                done();
                return;
              }
              const path = Array.from({ length: plan.getNumRoutes() }, (_, i) =>
                plan.getRoute(i).getPath(),
              )
                .flat()
                .filter(there);
              if (path.length < 2) {
                done();
                return;
              }
              done({
                path,
                distance: plan.getDistance(false),
                duration: plan.getDuration(false),
              });
            } catch {
              done();
            }
          },
        });
        service.search(from, to);
      }, 11500);
    }

    function planDay(day, token) {
      if (!days.includes(day) || !map || locating || roads.has(day.id))
        return roads.get(day.id)?.job;
      const record = {};
      roads.set(day.id, record);
      record.job = (async () => {
        const segments = [];
        for (const [first, last] of legs(day)) {
          if (!alive || token !== generation) return;
          const from = points.get(first.id),
            to = points.get(last.id);
          segments.push(from && to ? await road(from, to) : null);
        }
        if (!alive || token !== generation) return;
        const complete = segments.every(
          (segment) =>
            segment &&
            Number.isFinite(segment.distance) &&
            Number.isFinite(segment.duration),
        );
        record.result = {
          segments,
          complete,
          distance: segments.reduce(
            (total, leg) => total + (leg?.distance || 0),
            0,
          ),
          duration: segments.reduce(
            (total, leg) => total + (leg?.duration || 0),
            0,
          ),
        };
        drawRoutes();
        if (selected === day.id) drawPlan();
        updateStatus();
      })();
      return record.job;
    }

    async function loadMap(token) {
      if (!matches.length) return;
      locating = true;
      message = "正在定位景点与住宿点…";
      showRetry = false;
      drawPlan();
      drawCoordinates();
      updateStatus();
      try {
        await window.RoamBaiduMap.load();
        if (!alive || token !== generation) return;
        if (!map) {
          sdk = window.BMap;
          map = new sdk.Map(mapElement);
          map.centerAndZoom(new sdk.Point(116.41, 39.92), 10);
          map.addControl(new sdk.NavigationControl());
          map.addControl(new sdk.ScaleControl());
          viewport = window.RoamMapViewport.create({
            map,
            element: mapElement,
            isAlive: () => alive,
            maxZoom: 15,
          });
          geocoder = new sdk.Geocoder();
        }
        const places = [Data.lodging, ...matches.map(({ place }) => place)];
        for (let i = 0; i < places.length; i += 5) {
          const found = await Promise.all(
            places
              .slice(i, i + 5)
              .map(async (place) => [
                place.id,
                points.get(place.id) || (await locate(place, token)),
              ]),
          );
          if (!alive || token !== generation) return;
          for (const [id, point] of found) if (point) points.set(id, point);
        }
        locating = false;
        message = places.every((place) => points.has(place.id))
          ? ""
          : "部分地点待定位，可重试地图";
        showRetry = Boolean(message);
        drawCoordinates();
        drawStops();
        updateStatus();
        const queue = currentDay()
          ? [currentDay(), ...days.filter((day) => day.id !== selected)]
          : [...days];
        const worker = async () => {
          while (alive && token === generation && queue.length)
            await planDay(queue.shift(), token);
        };
        await Promise.all([worker(), worker()]);
      } catch {
        if (!alive || token !== generation) return;
        locating = false;
        message = "百度地图暂未连上";
        showRetry = true;
        drawPlan();
        drawCoordinates();
        updateStatus();
      }
    }

    function applyMatches(found, method) {
      const token = ++generation;
      for (const finish of [...pending]) finish();
      matches = found;
      days = Data.daysFor(matches);
      if (!currentDay()) selected = 0;
      roads = new Map();
      points = new Map();
      locating = false;
      message = matches.length ? "" : "输入题中景点名称后即可规划路线";
      showRetry = false;
      extractMethod.textContent = method;
      controls();
      drawCoordinates();
      drawPlan();
      drawStops();
      updateStatus();
      loadMap(token);
    }

    function selectDay(id, clicked) {
      if (id !== 0 && !days.some((day) => day.id === id)) return;
      const moveFocus = clicked?.closest("#bj-plan");
      selected = id;
      for (const button of $$("#bj-days [data-bj-day]", root)) {
        button.setAttribute(
          "aria-pressed",
          String(Number(button.dataset.bjDay) === id),
        );
      }
      if (clicked) history.replaceState(
        history.state,
        "",
        id ? `#/beijing?day=${id}` : "#/beijing",
      );
      drawPlan();
      drawStops();
      if (moveFocus)
        find(`#bj-days [data-bj-day="${id}"]`)?.focus({ preventScroll: true });
      if (id) planDay(currentDay(), generation);
    }

    const page = find(".bj-page");
    const ai = find("#bj-ai");
    const reset = find("#bj-reset");
    reset.disabled = true;
    if (autoExtract) find(".bj-source").open = true;
    lodgingButton.onclick = () => {
      const point = points.get(Data.lodging.id);
      if (!point) return;
      mapElement.scrollIntoView({ block: "nearest" });
      openPlace(Data.lodging, point);
    };
    page.onclick = (event) => {
      const target = event.target.closest("[data-bj-day]");
      if (target) selectDay(Number(target.dataset.bjDay), target);
    };
    page.addEventListener("roam-guide-preview", ({ detail }) => {
      if (detail.view !== "beijing-day" || selected || !days.length) return;
      const center = map?.getCenter(), zoom = map?.getZoom();
      selectDay(days[0].id);
      detail.restore = () => {
        if (!alive) return;
        selectDay(0);
        if (center) viewport?.focus(center, zoom);
      };
    });
    find("#bj-text-form").onsubmit = (event) => {
      event.preventDefault();
      extractRequest++;
      applyMatches(Data.identify(input.value), "北京景点词表提取");
    };
    reset.onclick = () => {
      extractRequest++;
      input.value = problem;
      applyMatches(Data.identify(problem), "北京景点词表提取");
    };
    planJump.onclick = () => {
      const plan = find("#bj-plan h2");
      if (!plan) return;
      plan.tabIndex = -1;
      plan.focus({ preventScroll: true });
      plan.scrollIntoView({ block: "start" });
    };
    find("#bj-retry").onclick = () => {
      if (locating) return;
      for (const finish of [...pending]) finish();
      roads.clear();
      loadMap(++generation);
    };
    ai.onclick = async () => {
      const token = ++extractRequest;
      ai.disabled = true;
      extractMethod.textContent = "正在提取地名…";
      try {
        const response = await fetch("/api/beijing-ai", { method: "POST" });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!alive || token !== extractRequest) return;
        const matches = Data.identify(result.places.join("、"));
        if (!matches.length) throw new Error();
        input.value = problem;
        applyMatches(matches, `武大 AI 地名提取 · ${result.model}`);
      } catch {
        if (alive && token === extractRequest)
          extractMethod.textContent = "模型暂不可用，可进行规则提取";
      } finally {
        if (alive) ai.disabled = false;
      }
    };
    const aiConfig = fetch("/api/beijing-ai")
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    fetch(Data.textPath)
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.text();
      })
      .then(async (text) => {
        if (!alive) return;
        problem = text.trim();
        reset.disabled = false;
        if (!input.value) input.value = problem;
        if (!extractRequest)
          applyMatches(Data.identify(input.value), "北京景点词表提取");
        const config = await aiConfig;
        if (!alive || !config?.available) return;
        ai.disabled = false;
        ai.title = `使用 ${config.model} 提取原题`;
        if (autoExtract && !extractRequest) ai.click();
      })
      .catch(() => {
        if (!alive || extractRequest) return;
        message = "行程暂未载入，可以输入想去的景点";
        drawCoordinates();
        drawPlan();
        updateStatus();
      });
    return () => {
      alive = false;
      for (const finish of [...pending]) finish();
      viewport?.dispose();
      map?.clearOverlays();
    };
  }

  window.RoamBeijingTrip = { mount };
})();
