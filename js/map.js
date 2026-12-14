/* 百度地图课程功能：控件/覆盖物、点击事件、场馆搜索与路线规划。编写时间：2026-11-14。 */
(() => {
  "use strict";
  const A = window.Roam,
    { D, $, $$, esc } = A;
  const eventContent = ({ fetchedAt, detailVerifiedAt, venueSchedule, ...record }) => {
    if (venueSchedule) {
      const { checkedAt, ...schedule } = venueSchedule;
      record.venueSchedule = schedule;
    }
    return JSON.stringify(record);
  };
  const verificationClock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai",
    month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  function eventVerification(event) {
    const schedule = event.venueSchedule;
    const sessions = schedule?.sessionTimes?.length;
    const rescheduled = schedule?.previous?.length;
    const status = sessions ? "开场时间见演出排期"
      : rescheduled ? "场馆和日期见新预告"
      : event.sourceType === "venue-schedule" ? (schedule?.hall ? "日期和展厅见场馆排期" : "日期见场馆排期")
      : event.announcementId ? "日期和场馆见活动公告"
      : event.detailVerified ? (event.detailStale ? "详情待复查" : "已核对活动详情")
      : event.verified ? "已核对日期和场馆" : "详情待确认";
    const stamp = Date.parse((sessions || rescheduled) && schedule.checkedAt || event.detailVerifiedAt || "");
    return status + (Number.isFinite(stamp) ? " · " + verificationClock.format(stamp) : "");
  }
  const glyph = (name) => `<span class="map-glyph" style="--map-glyph:var(--icon-${name})" aria-hidden="true"></span>`;
  const roadStyle = [
    { featureType: "land", elementType: "geometry", stylers: { color: "#eeeae0ff" } },
    { featureType: "water", elementType: "geometry", stylers: { color: "#d1e2e4ff" } },
    { featureType: "road", elementType: "geometry.fill", stylers: { color: "#fcfaf4ff" } },
    { featureType: "poilabel", elementType: "labels.icon", stylers: { visibility: "off" } },
  ];
  const { load: loadSDK } = window.RoamBaiduMap;
  let mountedHash;

  function workInfo(id) {
    return A.contentWork(id) || { title: "动漫活动", color: "#355d68" };
  }

  function eventStatus(event) {
    return window.RoamCalendarModel.eventChange(event) || A.status(event);
  }
  const activeStatus = (status) => status === "进行中" || status === "即将开始";

  function mount(container) {
    const atlas = window.RoamMobilityMap;
    const requested = A.routeParams();
    let startingAtlas = atlas.supports(requested.get("atlas")) ? requested : null;
    const params = startingAtlas ? atlas.activityParams(requested) : requested;
    const urlState = window.RoamMapState;
    const matchesFilters = urlState.matches;
    const venueRules = window.RoamMapVenues;
    const workPins = window.RoamWorkPins;
    const search = window.RoamMapSearch;
    const workResults = window.RoamMapWorkResults;
    let alive = true,
      map,
      locations,
      viewport,
      citySearch,
      generation = 0,
      routeGeneration = 0;
    let events = [],
      selected = null,
      pointMode = false,
      lastClick = null,
      nearPoint = null,
      circle = null,
      boundsOnly = false;
    let coordinateMode = false, basemap = "road", traffic = false, venueIcon;
    let stopBasemapNotice = () => {}, mapReady;
    let mapNeedsConfiguration = false;
    const tripOverlays = [];
    const Trip = window.RoamMapTripModel;
    const { samePublicPlace } = window.RoamMapLanguage;
    const returnRouteColor = "#126d60";
    const Calendar = window.RoamCalendarModel;
    const roadCache = new Map();
    const reviewedItineraries = new Map();
    let itinerarySignature = "";
    let routeFromTools = false;
    let routeRequest;
    let dayRoutePoints = [];
    let placeCategory = null,
      placeResults = [],
      placeSearch,
      placeGeneration = 0,
      placePage = 0,
      placePages = 0,
      placeOrigin = null;
    const placeCache = new Map();
    let placeTimer = null;
    const markers = new Map();
    const venueSignatures = new WeakMap();
    const mountedMarkers = new WeakSet();
    const hiddenActivityOverlays = new Set();
    let redrawAfterAtlas = false;
    const eventGroups = new Map();
    let venueGroups = [];
    const custom = [];
    const savedPlaces = window.RoamMapSavedPlaces;
    const topic = window.RoamCustomTopics.tripContext(params.get("topic"));
    const topicId = topic ? params.get("topic") : "";
    const previousTrip = history.state?.roamTopicTrip;
    let topicTrip = topic && (previousTrip?.topic === topicId && Array.isArray(previousTrip.ids) ? previousTrip.ids : topic.events);
    let activePin = savedPlaces.findPin(params.get("pin")), pinMarker, editingPin = false;
    let catalogBase = savedPlaces.eventRecords();
    let catalogEvents = catalogBase;
    let branchCatalog, ambiguousVenues;
    let activityNotices, activityNoticeRequest, guideVisit;
    let mapHash = location.hash;
    const routeHash = () => mapHash;
    mountedHash = routeHash;
    const catalogueWorkTitle = (id) => catalogEvents.find((event) => event.work === id && event.workTitle)?.workTitle;
    const stateCatalog = (work = $("#map-work", container)?.value) => ({
      works: [...A.contentWorks.map((item) => item.id),
        workPins.find(work)?.id || (catalogueWorkTitle(work) && work)].filter(Boolean),
      cities: [
        ...catalogEvents.map((event) => event.city),
        "高安市",
        ...(window.RoamMapCitySearch?.knownNames() || []),
      ],
    });
    const incoming = urlState.parse(params, stateCatalog(params.get("work")));
    let scopeMonth = incoming.month, monthBy = incoming.monthBy, scopeOrigin = incoming.origin;
    const satellite = incoming.view === "satellite";
    let sceneCamera = satellite ? history.state?.roamSceneCamera : null;
    const desktop = matchMedia("(min-width: 1000px)");
    const mobileWorkspace = matchMedia("(max-width: 760px) and (orientation: portrait)");
    const desktopDrawer = matchMedia("(min-width: 761px) and (hover: hover) and (pointer: fine)");
    const sceneCapture = window.RoamMapSceneCapture;
    let searchQuery = incoming.q;
    const previousQueries = new Map();
    placeCategory = incoming.layer;
    placePage = incoming.page;
    let initial = window.RoamEventCatalog.find(catalogEvents, incoming.event);
    let pendingInitialId = initial ? null : incoming.event,
      activitySignature;
    let initialSelectionPending = Boolean(initial),
      interactionRevision = 0,
      eventFitRevision;
    const firstStop = topicTrip?.map((id) => window.RoamEventCatalog.find(catalogEvents, id) || savedPlaces.findPin(id)).find(Boolean);
    let city = incoming.city || initial?.city || activePin?.city || firstStop?.city || "上海市";
    const work = incoming.work || (initial?.work === "general" ? "all" : initial?.work) || "all";
    const eventCities = [...new Set(catalogEvents.map((event) => event.city))];
    const cities = [...new Set([...eventCities, "高安市"])];
    if (
      !cities.includes(city) &&
      (/^[\u4e00-\u9fff]{2,12}[市县]$/.test(city) ||
        window.RoamMapCitySearch?.knownNames().includes(city))
    )
      cities.push(city);
    if (!cities.includes(city) && city !== "all") city = "上海市";
    container.innerHTML = `
      <section class="map-page map-refined map-focus hub-map-page" data-mobile-view="map">
        <div class="map-command-bar">
          <div class="map-command-title">
            <h1 data-title-art="map">活动地图</h1>
            <button id="map-city-launch" type="button" aria-expanded="false" aria-controls="map-filter-panel">${glyph("map-pin")}<span id="map-current-city"></span>${glyph("chevron-down")}</button>
          </div>
          <form class="filter-bar" id="map-filter-form" role="search" aria-label="地图搜索">
            <div class="map-search-box">
              <div id="map-search-kind" role="group" aria-label="搜索范围" ${satellite ? "hidden" : ""}>
                <button type="button" data-map-search-mode="events" aria-pressed="true">活动</button>
                <button type="button" data-map-search-mode="venues" aria-pressed="false">地点</button>
              </div>
              <label class="search-field" for="map-query"><span class="sr-only">搜索关键词</span>
                <input type="search" id="map-query" placeholder="活动或作品" autocomplete="off" enterkeyhint="search" maxlength="80">
              </label>
              <button id="map-reset-query" type="button" aria-label="清空搜索" hidden>${glyph("x")}</button>
              <button id="map-submit-search" type="submit" aria-label="搜索">${A.icon("search")}</button>
            </div>
            <button id="map-toggle-filters" type="button" aria-label="筛选" aria-expanded="false" aria-controls="map-filter-panel">${glyph("sliders-horizontal")}<span>筛选</span><span id="map-filter-count" aria-hidden="true" hidden></span></button>
          </form>
          <div id="map-atlas-query" class="map-atlas-query" hidden></div>
          <div class="map-command-links">
            <a class="map-calendar-link" href="#/calendar?kind=event" aria-label="活动日历" title="活动日历">${A.icon("calendar")}<span>日历</span></a>
            <button class="hub-trip-launch" id="hub-trip-launch" type="button" aria-label="安排行程" aria-expanded="false" aria-controls="map-trip-panel">${A.icon("map")}<span class="map-trip-label">行程</span><span id="trip-count" hidden></span></button>
            <button class="map-assistant-button" id="map-assistant-launch" type="button" aria-label="地图助手" aria-expanded="false" aria-controls="map-trip-panel">${glyph("info")}<span>助手</span></button>
          </div>
        </div>
        <div class="map-filter-summary" id="map-filter-summary" hidden>
          <div class="map-filter-chips" id="map-filter-chips" role="group" aria-label="已应用的筛选"></div>
          <button type="button" id="map-clear-filters">清除全部</button>
        </div>
        ${satellite ? `<div class="map-scene-tools"><a id="map-return-from-scene" class="text-link" href="#/map">${A.icon("left")} 返回活动地图</a><button type="button" class="button small solid" id="map-scene-capture" disabled>分析场馆周边</button><p id="map-scene-status" role="status">正在定位场馆…</p><a id="map-scene-import" class="text-link" href="insights/#land-cover" hidden>导入已有影像 ${A.icon("right")}</a></div>` : ""}
        <div class="map-layout">
          <aside class="map-event-list map-drawer" id="map-list-panel" aria-label="活动列表" hidden>
            <header class="map-list-head">
              <h2><span id="map-list-title">活动</span> <span id="map-event-count" aria-live="polite">0</span></h2>
              <div class="map-list-actions">
                <button type="button" id="map-refresh-activities" title="更新活动" aria-label="更新活动">${A.icon("refresh")} 更新</button>
                <button type="button" id="map-citywide" hidden>回到全城</button>
              </div>
            </header>
            <div id="map-events">
            <details id="map-date-explorer" class="map-date-explorer" hidden>
              <summary>${A.icon("calendar")} 按日期找活动 <small></small></summary>
            </details>
            <div class="map-venue-categories" role="group" aria-label="场馆分类" hidden>${[
              ["directory", "已收录"], ["谷子店", "谷子店"], ["书店", "书店"], ["展览馆", "展馆"], ["电影院", "影院"],
            ].map(([id, label]) => `<button type="button" data-map-layer="${id}" aria-pressed="false">${label}</button>`).join("")}</div>
            <div class="map-refresh-status" id="map-refresh-status" hidden><p role="status"></p>
              <div class="map-journey-meter" hidden><progress class="roam-progress" aria-label="活动更新进度"></progress><span aria-hidden="true"></span></div>
            </div>
            <div id="map-result-items"></div>
            </div>
            <div id="map-place-pagination" hidden><button type="button" id="map-place-prev">上一页</button><span id="map-place-page"></span><button type="button" id="map-place-next">下一页</button></div>
          </aside>
          <aside class="map-detail map-drawer" id="event-detail" aria-live="polite" aria-label="地点详情" hidden>
            <h2>活动详情</h2>
            <p class="detail-description">从列表或地图选择活动</p>
          </aside>
          <aside id="map-trip-panel" class="map-trip-drawer map-drawer" aria-labelledby="map-trip-heading" hidden>
            <header class="map-trip-head">
              <h2 id="map-trip-heading">${topic ? "专题行程" : "安排行程"}</h2>
              <button class="text-link" id="trip-route-return" type="button" hidden>返回行程</button>
              <button type="button" id="map-trip-close" aria-label="收起行程">${glyph("x")}</button>
            </header>
            <div class="map-trip-content">
              <div id="map-itinerary-content">
              ${topic ? `<p class="map-topic-trip-title">${esc(topic.title)}</p>` : ""}
              <section id="trip-days" aria-label="分日行程"></section>
              <div class="trip-route-readout">
                <p id="trip-summary" role="status"></p>
                <button type="button" class="text-link" id="trip-export" hidden>${A.icon("download")} 下载行程</button>
                <div class="map-journey-meter" id="trip-route-progress" hidden>
                  <progress class="roam-progress" value="0" aria-label="路线绘制进度"></progress><span aria-hidden="true"></span>
                </div>
                <button class="text-link" id="trip-route-retry" type="button" hidden>重试定位与路线</button>
              </div>
              <section id="trip-overview" class="trip-overview" aria-label="全程路线" hidden>
                <p class="trip-overview-lodging" hidden></p><ol></ol></section>
              <details class="trip-route-timeline" id="trip-route-timeline" hidden><summary>当天时间表</summary>
                <ol></ol><p class="trip-timeline-note"></p></details>
              <details class="trip-route-segments" id="trip-route-segments" hidden><summary>分段路线</summary><ol></ol></details>
              <div id="trip-guidance" class="map-route-guidance" hidden></div>
              <details class="map-trip-library">
                <summary>收藏与临时路线</summary>
                <section class="map-trip-saved">
                  <h3>想去的地方</h3><div class="itinerary-items" id="itinerary-items"></div>
                  <div class="trip-quick-actions">
                    <button type="button" class="text-link" id="trip-plan" hidden>按收藏顺序看路线 ${A.icon("right")}</button>
                    <button type="button" class="text-link" id="trip-nearest" hidden>比较顺路方案 ${A.icon("right")}</button>
                  </div>
                </section>
                <section class="map-trip-manual">
                  <div class="map-trip-manual-head">
                    <h3>查两站路线</h3>
                    <label class="trip-mode-label">出行方式<select id="route-mode">${Object.entries(Trip.modes).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select></label>
                  </div>
                  <form id="map-route-form" class="route-controls">
                    <label>起点<select id="route-from" required></select></label>
                    <label>终点<select id="route-to" required></select></label>
                    <button type="submit" class="button small solid">查路线 ${A.icon("right")}</button>
                  </form>
                  <p class="route-summary" id="route-summary" role="status"></p>
                </section>
              </details>
              </div>
              <div id="map-assistant-content" hidden>
                <section class="map-language" id="map-language" aria-label="查找路线地点"></section>
                <section id="trip-ai" aria-label="路线安排选项" hidden></section>
                <nav class="map-assistant-links" aria-label="地图助手的其他操作">
                  <button type="button" class="text-link map-drawer-shortcut" id="map-assistant-to-ai" hidden>用已有地点排路线</button>
                </nav>
              </div>
            </div>
          </aside>
          <section class="map-popup" id="map-filter-panel" aria-labelledby="map-filter-heading" hidden>
            <header class="map-popup-header">
              <h2 id="map-filter-heading">筛选结果</h2>
              <button type="button" data-map-dismiss="filters" aria-label="关闭筛选">${glyph("x")}</button>
            </header>
            <div class="map-popup-body">
              <div class="map-primary-filters">
                <label class="sr-only" for="map-city">城市</label>
                <select id="map-city">${cities.map((item) => `<option>${esc(item)}</option>`).join("")}</select>
                <label class="sr-only" for="map-work">作品</label>
                <select id="map-work"></select>
                <label class="sr-only" for="map-status-filter">活动状态</label>
                <select id="map-status-filter">
                  <option value="all">全部状态</option><option value="upcoming">即将开始</option>
                  <option value="ongoing">进行中</option><option value="past">已结束</option><option value="postponed">已延期</option><option value="cancelled">已取消</option>
                </select>
              </div>
              <div class="map-extra-filters">
                <label>活动类型<select id="map-type"><option value="all">全部类型</option>${[...new Set(catalogEvents.map((e) => e.type))].map((t) => `<option>${esc(t)}</option>`).join("")}</select></label>
                <label class="map-verified-filter"><input id="map-verified-only" type="checkbox">只看已核对的活动</label>
                <div class="map-date-range" role="group" aria-label="活动日期">
                  <label>起始日期<input id="map-date" type="date"></label>
                  <label>结束日期（可选）<input id="map-date-end" type="date"></label>
                </div>
                <button class="text-button" type="button" id="map-reset">重置筛选</button>
              </div>
              <details class="map-filter-favorites" id="map-filter-favorites"></details>
              <details class="map-source-status">
                <summary>活动来源与更新</summary>
                <p id="map-catalog-count">${catalogEvents.length} 条活动 · ${eventCities.length} 座城市</p>
                <p id="map-verification-summary" role="status"></p>
              </details>
            </div>
            <footer class="map-filter-footer"><button type="button" class="button small solid" id="map-filter-done">查看结果 ${A.icon("right")}</button></footer>
          </section>
          <section class="map-popup map-tool-panel" id="map-tool-panel" aria-labelledby="map-tool-heading" hidden>
            <header class="map-popup-header">
              <h2 id="map-tool-heading">图层与工具</h2>
              <button type="button" data-map-dismiss="tools" aria-label="关闭图层与工具">${glyph("x")}</button>
            </header>
            <div class="map-popup-body">
              ${satellite ? "" : `<section class="map-native-layers" aria-label="百度地图图层">
                <h3>底图</h3>
                <div class="map-type-buttons" role="group" aria-label="地图类型">
                  <button type="button" data-map-basemap="road" aria-pressed="true" disabled>标准</button>
                  <button type="button" data-map-basemap="satellite" aria-pressed="false" disabled>卫星</button>
                  <button type="button" data-map-basemap="hybrid" aria-pressed="false" disabled>卫星＋路网</button>
                </div>
                <button type="button" id="map-traffic" aria-pressed="false" disabled><span>实时路况</span><span class="map-switch" aria-hidden="true"></span></button>
              </section>`}
              <details class="map-extra-tools" id="map-extra-tools">
                <summary>浏览与标注</summary>
                <div id="map-tool-actions">
                  <button type="button" id="map-bounds" aria-pressed="false">只看当前范围</button>
                  <button type="button" id="map-pick-point" aria-pressed="false">添加标注</button>
                  <button type="button" id="map-read-coordinate" aria-pressed="false">点击读坐标</button>
                  <button type="button" id="map-clear-points">清除临时标注</button>
                </div>
                <label class="map-radius-control">选点周边<select id="map-radius"><option value="0">不限距离</option><option value="1000">1 公里</option><option value="3000">3 公里</option><option value="5000">5 公里</option></select></label>
              </details>
              <details class="map-saved-pins"><summary>我的地点</summary><div id="map-pin-list"></div></details>
              <nav class="map-workshop-links" id="map-workshop-links" aria-label="推荐行程" hidden>
              </nav>
            </div>
          </section>
          <aside class="atlas-controls mobility-atlas" id="atlas-controls" aria-labelledby="atlas-title" hidden></aside>
          <div class="map-canvas" id="map-workspace-canvas">
            <div class="real-map" id="event-map" role="region" aria-label="百度活动地图" tabindex="-1"></div>
            <div id="map-venue-preview" hidden></div>
            ${satellite ? '<div class="map-scene-frame" id="map-scene-frame" aria-hidden="true" hidden><span>取景范围</span></div>' : ""}
            <p id="map-message" class="coordinate-readout" role="status"></p>
            <div class="map-scale" id="map-scale" hidden></div>
            <div class="map-toolbar" role="group" aria-label="地图操作">
              <button type="button" id="map-toggle-list" aria-expanded="false" aria-controls="map-list-panel" ${satellite ? "hidden" : ""}>${glyph("panel-left")}<span>活动列表</span></button>
              <button type="button" id="map-fit">${glyph("maximize-2")}<span>全部点位</span></button>
              <button type="button" id="trip-map-view" aria-controls="map-trip-panel" aria-pressed="false" hidden>${A.icon("map")}<span>放大地图</span></button>
              <a id="map-area-stats" href="#/map?atlas=static" aria-label="活动统计" aria-controls="atlas-controls" aria-expanded="false"${satellite ? " hidden" : ""}>${A.icon("chart")}<span>统计</span></a>
              <button type="button" id="map-atlas-retry">${A.icon("refresh")}<span>重连地图</span></button>
              <button type="button" id="map-toggle-tools" aria-label="图层与工具" aria-expanded="false" aria-controls="map-tool-panel">${glyph("layers")}<span>图层</span></button>
            </div>
          </div>
        </div>
        <div class="map-mobile-switch" role="group" aria-label="切换地图与结果" ${satellite ? "hidden" : ""}>
          <button type="button" id="map-mobile-map" aria-pressed="true" aria-controls="map-workspace-canvas">${A.icon("map")} 地图</button>
          <button type="button" id="map-mobile-results" aria-pressed="false" aria-controls="map-list-panel">${glyph("panel-left")}<span id="map-mobile-result-label">活动</span><span id="map-mobile-result-count" class="map-result-count" hidden></span></button>
        </div>
        <dialog class="map-day-dialog" id="map-day-dialog" aria-labelledby="map-day-dialog-title" aria-describedby="map-day-dialog-reason">
          <form>
            <header class="map-day-dialog-heading">
              <h2 id="map-day-dialog-title">选择行程日期</h2>
              <button class="page-guide-launch" type="button" data-page-guide aria-label="选择行程日期使用指引" title="使用指引"><span aria-hidden="true">?</span></button>
            </header>
            <p class="map-day-dialog-stop"></p>
            <p id="map-day-dialog-reason"></p>
            <label class="sr-only" for="map-day-destination">加入哪一天</label>
            <select id="map-day-destination" required></select>
            <p class="map-day-dialog-status" role="status"></p>
            <div class="map-day-dialog-actions">
              <button class="button small solid" type="submit">加入行程</button>
              <button class="button small outline" type="button" id="map-day-keep">只收藏</button>
              <button class="text-button" type="button" id="map-day-cancel">取消</button>
            </div>
          </form>
        </dialog>
      </section>`;
    $("#map-city").insertAdjacentHTML(
      "afterbegin",
      '<option value="all">全国与海外</option>',
    );
    $("#map-city").value = city;
    function syncCityLabel() {
      const name = $("#map-city").selectedOptions[0]?.textContent || "";
      $("#map-current-city").textContent = name;
      $("#map-city-launch").setAttribute("aria-label", "切换城市，当前" + name);
    }
    syncCityLabel();
    const workFilter = workPins.bindFilter($("#map-work"), "map", work, () => {
      applyFilters();
      if (!placeCategory) loadActivityNotices(activityLookupTerm());
    }, catalogueWorkTitle);
    $("#map-query").value = incoming.q;
    $("#map-status-filter").value = incoming.status;
    if (![...$("#map-type").options].some((option) => option.value === incoming.type))
      $("#map-type").add(new Option(incoming.type, incoming.type));
    $("#map-type").value = incoming.type;
    const startDate = $("#map-date"), endDate = $("#map-date-end");
    function setFilterDates(start = "", end = "") {
      startDate.value = start;
      endDate.min = start;
      endDate.disabled = !start;
      endDate.value = start && end > start ? end : "";
    }
    setFilterDates(incoming.date, incoming.endDate);
    $("#map-verified-only").checked = incoming.verified;
    const pageRoot = $(".map-page", container);
    const stopInputViewport = window.RoamMapViewport.watchInputViewport(pageRoot);
    const dayDialog = $("#map-day-dialog", pageRoot);
    const dayDestination = $("#map-day-destination", dayDialog);
    const dayDialogStatus = $(".map-day-dialog-status", dayDialog);
    let promptedStop = null, dayDialogTrigger;
    const assistantSearch = $("#map-language", pageRoot);
    const assistantPlanner = $("#trip-ai", pageRoot);
    const tripContent = $("#map-itinerary-content", pageRoot);
    const tripTimeline = $("#trip-route-timeline", pageRoot);
    const routeSegments = $("#trip-route-segments", pageRoot);
    const tripGuidance = $("#trip-guidance", pageRoot);
    const quickStatus = $("#route-summary", pageRoot);
    const quickFrom = $("#route-from", pageRoot), quickTo = $("#route-to", pageRoot);
    const quickMode = $("#route-mode", pageRoot);
    const quickSubmit = $('#map-route-form button[type="submit"]', pageRoot);
    const quickSaved = $("#trip-plan", pageRoot), quickCompare = $("#trip-nearest", pageRoot);
    let quickPlaces = [], quickPreview;
    const overviewPanel = $("#trip-overview", pageRoot);
    const assistantUseSaved = $("#map-assistant-to-ai", pageRoot);
    let assistantFromDay = false;
    const resultBatchSize = 24;
    let drawerMotion, movingTitle, timelineLocate, visibleResultKey = "", resultEntries = [], shownResults = 0;
    let resultSource, spatialIds = null;
    const syncDrawerMotion = () => { if (A.motion.matches) stopDrawerMotion(); };
    A.motion.addEventListener("change", syncDrawerMotion);
    const routeMeter = $("#trip-route-progress", pageRoot);
    const routeProgress = A.progressMeter($("progress", routeMeter), $("span", routeMeter));
    const dayPlan = window.RoamMapTripDays.mount($("#trip-days", pageRoot), {
      scope: topicId, lookup: lookupTrip, saved: savedTrip, filters: currentFilters,
      initialDay: incoming.trip ? { id: history.state?.roamTripDay, date: incoming.date, city: incoming.city,
        overview: history.state?.roamTripOverview } : null,
      draw: drawItinerary, pick: pickTripStops, assist: () => openDrawer("assistant", true, true),
      locate: async (record, review) => {
        if (record && (!map || review)) {
          selectResult(record);
          return;
        }
        if (!record || !(await locateLanguagePlace(record, new AbortController().signal)))
          A.toast("暂时不能定位这个地点");
      },
      onChange() {
        syncTripSaveControls();
        syncCalendarLink();
        syncTripExport();
      },
    });
    const tripAI = window.RoamMapTripAI.mount(assistantPlanner, {
      savedTrip, compareRoutes, locate: locateLanguagePlace,
      currentFilters: () => {
        const filters = currentFilters(), day = dayPlan.current();
        return day ? { ...filters, city: day.city || filters.city, date: day.date } : filters;
      },
      showRoute: addLanguageStops,
      back: () => showAssistantSearch(true),
    });
    function showAssistantSearch(focus = false) {
      tripAI.cancel();
      assistantSearch.hidden = false;
      assistantPlanner.hidden = true;
      assistantUseSaved.hidden = savedTrip().filter(publicRouteStop).length < 2;
      if (focus) {
        $(".map-trip-content", pageRoot).scrollTop = 0;
        language.focus();
      }
    }
    function arrangeAssistantStops(stops, plan) {
      assistantSearch.hidden = true;
      assistantPlanner.hidden = false;
      assistantUseSaved.hidden = true;
      $(".map-trip-content", pageRoot).scrollTop = 0;
      if (stops) tripAI.openDraft(stops, plan);
      else tripAI.openSaved(dayPlan.current());
    }
    let languageMarker, languageRoute;
    const language = window.RoamMapLanguagePanel.mount(assistantSearch, {
      context() {
        const activeDay = dayPlan.current(), mapCity = currentFilters().city;
        const city = (assistantFromDay || mapCity === "all") && activeDay?.city ? activeDay.city : mapCity;
        return { ...stateCatalog(), city, events: catalogEvents, today: A.today(), activeDay,
          publicWorks: workPins.options("map", currentFilters().work) };
      },
      async loadActivities() {
        const snapshot = await A.loadActivitiesWithSchedules();
        await refreshActivities(false, snapshot);
        return snapshot;
      },
      find: findLanguagePlaces,
      locate: locateLanguagePlace,
      clearLocation: clearLanguageMarker,
      add: addLanguageStops,
      preview: previewLanguageRoute,
      prepareDays: prepareLanguageDays,
      previewDays: draft => venueGuide.showDays(draft),
      addDays: addLanguageDays,
      arrange: arrangeAssistantStops,
      openMapLink(filters, opener) {
        if (filters.has("atlas") && !satellite) {
          inlineTools.openAtlas(filters, { opener, followLink: true });
          return true;
        }
        if (filters.get("trip") === "1" && (!filters.has("city") || filters.get("city") === currentFilters().city)) {
          openDrawer("itinerary");
          return true;
        }
        return false;
      },
    });
    const captureButton = $("#map-scene-capture", pageRoot);
    const captureStatus = $("#map-scene-status", pageRoot);
    const captureImport = $("#map-scene-import", pageRoot);
    const captureFrame = $("#map-scene-frame", pageRoot);
    let takingScene = false, sceneRevision = 0;
    function scenePoint() {
      if (pendingInitialId || (initialSelectionPending && selected?.id !== initial?.id)) return null;
      return eventGroups.get(selected?.id)?.point;
    }
    function focusSatellite(point, id) {
      const saved = sceneCamera;
      if (saved && saved.event === id && [saved.lngOffset, saved.latOffset, saved.zoom].every(Number.isFinite))
        viewport.focus(new BMap.Point(point.lng + saved.lngOffset, point.lat + saved.latOffset), saved.zoom);
      else viewport.focus(point, 17);
    }
    function syncSceneFrame() {
      if (!captureFrame) return;
      const point = scenePoint();
      const region = map && point && map.getZoom() >= 16 && sceneCapture.frame(map, point);
      captureFrame.hidden = !region;
      if (!region) return;
      captureFrame.style.left = region.left + "px";
      captureFrame.style.top = region.top + "px";
      captureFrame.style.width = region.side + "px";
    }
    function syncSceneButton() {
      if (!captureButton) return;
      const point = scenePoint();
      captureButton.disabled = takingScene || !map || !point;
      syncSceneFrame();
      const context = pendingInitialId ? window.RoamEventCatalog.find(catalogEvents, pendingInitialId) : selected;
      captureImport.href = context && !context.place ? sceneCapture.link(context) : "insights/#land-cover";
      $("#map-return-from-scene").href = urlState.format(
        { ...currentFilters(), event: pendingInitialId || (selected?.place ? null : selected?.id) },
        stateCatalog(),
      );
      if (!takingScene) captureStatus.textContent = point ? "" : "正在定位场馆…";
    }
    if (captureButton) {
      captureButton.onclick = async () => {
        const event = selected;
        const point = scenePoint();
        if (takingScene || !map || !point) return;
        const type = window.BMAP_SATELLITE_MAP;
        if (type === undefined || typeof map.getMapScreenshot !== "function") {
          captureStatus.textContent = "此地图暂时无法截图";
          captureImport.hidden = false;
          return;
        }
        const { width, height } = map.getSize();
        const pixel = map.pointToPixel(point);
        const cropMargin = Math.min(width, height) * 0.4;
        if (map.getZoom() < 16 || Math.abs(pixel.x - width / 2) > cropMargin ||
            Math.abs(pixel.y - height / 2) > cropMargin) {
          viewport.focus(point, 17);
          captureStatus.textContent = "已回到场馆附近，待卫星图加载后再试";
          return;
        }
        takingScene = true;
        captureImport.hidden = true;
        syncSceneButton();
        captureStatus.textContent = "正在读取当前卫星影像…";
        const captureMap = map;
        const revision = sceneRevision;
        const sameVenue = () => alive && map === captureMap && selected?.id === event.id;
        const current = () => sameVenue() && sceneRevision === revision;
        try {
          if (await sceneCapture.transfer(captureMap, event, point, current) && current()) {
            const center = captureMap.getCenter();
            const camera = { event: event.id, zoom: captureMap.getZoom(),
              lngOffset: center.lng - point.lng, latOffset: center.lat - point.lat };
            history.replaceState({ ...history.state, roamSceneCamera: camera }, "");
            window.RoamNavigation.go(sceneCapture.link(event), captureButton);
          }
        } catch {
          if (current()) {
            captureStatus.textContent = "卫星图尚未取到，可再试一次";
            captureImport.hidden = false;
          }
        } finally {
          takingScene = false;
          if (alive) captureButton.disabled = !map || !scenePoint();
          if (sameVenue() && !current()) captureStatus.textContent = "视野已改变，确认取景后再试。";
        }
      };
    }
    const cancelPendingSelection = () => {
      pendingInitialId = null;
      initialSelectionPending = false;
      sceneCamera = null;
      interactionRevision++;
    };
    for (const type of ["pointerdown", "input", "change"])
      pageRoot.addEventListener(type, cancelPendingSelection, true);

    const listPanel = $("#map-list-panel", pageRoot);
    const detailPanel = $("#event-detail", pageRoot);
    detailPanel.addEventListener("click", (event) => {
      const button = event.target.closest("[data-venue-copy]");
      if (button) window.RoamMapVenueGuide.copyAddress(selected, button);
    });
    const tripPanel = $("#map-trip-panel", pageRoot);
    const tripButton = $("#hub-trip-launch", pageRoot);
    const assistantButton = $("#map-assistant-launch", pageRoot);
    const cityButton = $("#map-city-launch", pageRoot);
    const listToggle = $("#map-toggle-list", pageRoot);
    const mobileSwitch = $(".map-mobile-switch", pageRoot);
    const mobileMap = $("#map-mobile-map", pageRoot);
    const mobileResults = $("#map-mobile-results", pageRoot);
    const tripMapView = $("#trip-map-view", pageRoot);
    const mapCanvas = $("#map-workspace-canvas", pageRoot);
    const mapSurface = $("#event-map", pageRoot);
    const venuePreview = $("#map-venue-preview", pageRoot);
    const mapFit = $("#map-fit", pageRoot);
    const retryMap = $("#map-atlas-retry", pageRoot);
    const atlasShortcut = $("#map-area-stats", pageRoot);
    const atlasToolbar = atlasShortcut.parentElement;
    const atlasPanel = $("#atlas-controls", pageRoot);
    const listActions = $(".map-list-actions", listPanel);
    const inlineTools = window.RoamMapInlineTools.mount(pageRoot, {
      getActivityRows: () => catalogBase,
      getTrip: () => dayPlan.plannedRoutes().map(route => {
        const review = reviewedItineraries.get(route.day.id);
        const day = window.RoamMobilityRoads.itineraryDay(route,
          review?.key === itineraryRoadKey(route) ? review : null);
        return { ...day, active: route.day.id === dayPlan.current()?.id && !dayPlan.isOverview() };
      }),
      retryActivities: async () => refreshActivities(false, await A.loadActivitiesWithSchedules(true)),
      statsLink:atlasShortcut, sidebar:atlasPanel, stage:mapCanvas, searchSlot:$("#map-atlas-query", pageRoot),
      activityLookup: {
        find: term => activityNotices?.term === term ? activityNotices : undefined,
        accept: (term, reply) => {
          if (!activityNoticeRequest && !satellite && !placeCategory) return acceptActivityLookup(term, reply);
        },
      },
      calendarLookup: () => placeCategory ? null : activityNotices,
      locateVenue: record => locations?.point(record, branchIndex().has(record.id)),
      calendarEvent: id => window.RoamEventCatalog.find(catalogEvents, id),
      onResume:() => viewport?.resize(),
      onAtlas:showAtlas,
      onAddress(hash) {
        if (guideVisit) return;
        if (location.hash !== hash) history.replaceState(history.state, "", hash);
        mapHash = location.hash;
        document.title = (inlineTools.atlasOpen() ? "地图统计" : "活动地图") + " · 次元漫游";
      },
      onScene({ local, canFit }) {
        if (local && !pageRoot.hasAttribute("data-atlas-local")) viewport?.cancelPending({ interruptScene: true });
        pageRoot.toggleAttribute("data-atlas-local", local);
        mapSurface.inert = local;
        mapFit.disabled = !canFit;
      },
      onMap(params, leaveSurface, { atlasOrigin, calendarRecord } = {}) {
        if (satellite || [...params.keys()].some(key => !["event","city","work","date","trip","q"].includes(key))) return false;
        const id = params.get("event");
        const catalogRecord = id && window.RoamEventCatalog.find(catalogEvents, id);
        const record = calendarRecord || atlasOrigin?.record || catalogRecord;
        if (id && !record) return false;
        const reuseActivity = !atlasOrigin && record && selected && pageRoot.dataset.mobileView === "detail" &&
          Boolean(window.RoamEventCatalog.find([record], selected.id));
        leaveSurface(() => {
          if (calendarRecord && !reuseActivity) {
            const scope = new URLSearchParams(params);
            if (calendarRecord.city) scope.set("city", calendarRecord.city);
            applyFilterAddress(scope, calendarRecord);
            rememberDetailOrigin("list", undefined, true);
            detailOrigin.row = record.id;
            choose(record);
            window.RoamNavigation.rememberPosition($("#map-event-title", detailPanel));
            return;
          }
          if (record && (!catalogRecord || calendarRecord)) retainLinkedRecord(record);
          if (calendarRecord) {
            if (calendarRecord.city) ensureCityOption(calendarRecord.city);
            if (params.has("date")) setFilterDates(params.get("date"));
            applyFilters();
          } else if (["city","work","date","q"].some(key => params.has(key))) applyFilterAddress(params);
          if (record) selectResult(record, atlasOrigin);
          else if (params.get("trip") === "1") {
            const route = dayPlan.plannedRoutes().map(item => item.day).find(day =>
              day.date === params.get("date") && (!params.has("city") || params.get("city") === day.city));
            if (route) dayPlan.selectDay(route.id, null);
            openDrawer("itinerary");
          } else if (params.size) setMobileView("list", true);
        }, reuseActivity);
        return true;
      },
    });
    const venueGuide = window.RoamMapVenueGuide.mount(venuePreview, {
      satellite, retry: retryBasemap,
      openVenue: record => { if (!inlineTools.openRecord(record)) selectResult(record); },
      openList() {
        inlineTools.close(false);
        if (placeCategory && !isPlaceDirectory()) switchLayer(null);
        else setMobileView("list", true);
      },
      openDirectory() {
        inlineTools.close(false);
        switchLayer("directory");
      },
    });
    const disposeSplit = window.RoamMapViewport.split($(".map-layout", pageRoot),
      "map-list-panel event-detail map-trip-panel atlas-controls", () => viewport?.finishSidebarResize(),
      () => viewport?.startSidebarResize());
    mapCanvas.addEventListener("wheel", event => {
      cancelPendingSelection();
      viewport?.cancelPending({ interruptScene: mapSurface.contains(event.target) });
    }, { passive: true });
    mapCanvas.addEventListener("pointerdown", event => {
      viewport?.cancelPending({ interruptScene: mapSurface.contains(event.target) });
    }, { capture: true });
    const mapStatus = $("#map-message", pageRoot);
    const resultList = $("#map-events", pageRoot);
    const resultItems = $("#map-result-items", resultList);
    const dateExplorer = window.RoamMapDateExplorer.mount($("#map-date-explorer", pageRoot), (date) => {
      setFilterDates(date);
      applyFilters();
    });
    const basemapButtons = $$("[data-map-basemap]", pageRoot);
    const trafficButton = $("#map-traffic", pageRoot);
    const basemapTypes = { road: "BMAP_NORMAL_MAP", satellite: "BMAP_SATELLITE_MAP", hybrid: "BMAP_HYBRID_MAP" };
    const detailBack = document.createElement("button");
    detailBack.type = "button";
    detailBack.id = "map-detail-back";
    detailBack.className = "text-link map-detail-back";
    const artViewer = new AbortController();
    window.RoamCatalogArt.bindViewer(detailPanel, artViewer.signal);
    let detailOrigin = null, drawerOrigin = "map", drawerDetail = null, drawerMode = "itinerary", pickingStops = false;
    let detailHistory, pendingDetailReturn;
    let venueBrowseOrigin;
    let listPosition = 0;
    const noticeAI = window.RoamMapNoticeAI.bind(detailPanel, {
      events: () => catalogEvents,
      choose,
    });
    const popup = {
      filters: { panel: $("#map-filter-panel", pageRoot), button: $("#map-toggle-filters", pageRoot) },
      tools: { panel: $("#map-tool-panel", pageRoot), button: $("#map-toggle-tools", pageRoot) },
    };

    function setPopup(name, open, restoreFocus = false, trigger = popup[name].button) {
      const state = popup[name];
      const { panel, button } = state;
      if (open) setPopup(name === "filters" ? "tools" : "filters", false);
      if (open && name === "tools") {
        $("#map-workshop-links").hidden = currentFilters().city !== "北京市";
        renderPinList();
      }
      const cityOnly = name === "filters" && open && trigger === cityButton;
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open && !cityOnly));
      pageRoot.classList.toggle(`map-${name}-open`, open && !cityOnly);
      if (name === "filters") {
        cityButton.setAttribute("aria-expanded", String(cityOnly));
        if (open) {
          panel.dataset.mode = cityOnly ? "city" : "filters";
          $("#map-filter-heading", panel).textContent = cityOnly ? "选择城市" : placeCategory ? "筛选地点" : "筛选活动";
          $('[data-map-dismiss="filters"]', panel).setAttribute("aria-label", cityOnly ? "关闭城市选择" : "关闭筛选");
        }
      }
      for (const drawer of [listPanel, detailPanel, tripPanel, atlasPanel])
        drawer.inert = !popup.filters.panel.hidden || !popup.tools.panel.hidden;
      if (open) {
        state.trigger = trigger;
        focusPanel($("h2", panel));
      } else if (restoreFocus) (state.trigger || button).focus({ preventScroll: true });
    }
    for (const [name, { panel, button }] of Object.entries(popup)) {
      button.onclick = () => setPopup(name, panel.hidden || popup[name].trigger !== button);
      $(`[data-map-dismiss="${name}"]`, panel).onclick = () => setPopup(name, false, true);
    }

    cityButton.onclick = (event) => {
      const alreadyOpen = !popup.filters.panel.hidden && popup.filters.trigger === cityButton;
      setPopup("filters", !alreadyOpen, alreadyOpen, cityButton);
      if (alreadyOpen) return;
      const touch = event.pointerType === "touch" || (event.detail > 0 && matchMedia("(pointer: coarse)").matches);
      if (touch && citySearch) citySearch.open();
      else ($("#map-city-input") || $("#map-city")).focus({ preventScroll: true });
    };
    pageRoot.addEventListener("pointerdown", (event) => {
      for (const [name, { panel, button, trigger }] of Object.entries(popup)) {
        if (!panel.hidden && !panel.contains(event.target) && !button.contains(event.target) &&
            !trigger?.contains(event.target) && !(name === "filters" && cityButton.contains(event.target)))
          setPopup(name, false);
      }
    });
    function syncBasemapControls() {
      if (!inlineTools.atlasOpen()) mapFit.disabled = !map;
      for (const node of $$("#map-bounds, #map-radius, #map-read-coordinate, #map-pick-point, #map-clear-points", pageRoot))
        node.disabled = !map;
      for (const button of basemapButtons) {
        button.disabled = !map || window[basemapTypes[button.dataset.mapBasemap]] === undefined;
        button.setAttribute("aria-pressed", String(button.dataset.mapBasemap === basemap));
      }
      if (trafficButton) {
        trafficButton.disabled = basemap === "satellite" || typeof map?.setTrafficOn !== "function" || typeof map?.setTrafficOff !== "function";
        trafficButton.setAttribute("aria-pressed", String(traffic));
        trafficButton.title = basemap === "satellite" ? "切换到标准底图或卫星＋路网后查看路况" : "";
      }
    }
    function setTraffic(show) {
      if (show) map.setTrafficOn();
      else map.setTrafficOff();
      traffic = show;
      syncBasemapControls();
    }
    for (const button of basemapButtons) button.onclick = () => {
      const choice = button.dataset.mapBasemap;
      if (choice === basemap || !map) return;
      if (choice === "satellite" && traffic) setTraffic(false);
      map.setMapType(window[basemapTypes[choice]]);
      basemap = choice;
      syncBasemapControls();
    };
    if (trafficButton) trafficButton.onclick = () => setTraffic(!traffic);
    $("#map-filter-done", pageRoot).onclick = () => setMobileView("list", true);
    function focusPanel(target) {
      if (!target) return;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
    function rememberDetailOrigin(fallback, atlasOrigin, freshScope = false) {
      const previous = pageRoot.dataset.mobileView;
      if (!freshScope && !atlasOrigin && (previous === "detail" || detailOrigin)) return;
      const active = document.activeElement;
      const camera = freshScope ? null : viewport?.position();
      const previousDetail = atlasOrigin && previous === "detail" && selected && !editingPin
        ? { record:selected, origin:detailOrigin, scroll:$(".map-detail-content", detailPanel)?.scrollTop || 0 }
        : null;
      detailOrigin = {
        view: fallback || (previous === "detail" ? detailOrigin?.view || "list" : previous),
        point: camera?.center,
        zoom: camera?.zoom,
        scroll: $("#map-events").scrollTop,
        trip: previous === "trip" && tripPanel.contains(active) ? {
          scroll: $(".map-trip-content", tripPanel).scrollTop,
          timelineStop: active.dataset.timelineStop,
          trigger: active,
        } : null,
        row: active?.closest("[data-map-result]")?.dataset.mapResult,
        activity: freshScope ? null : A.routeParams().get("event"),
        atlas: atlasOrigin,
        previousDetail,
      };
    }
    function placeDetailBack() {
      const view = detailOrigin?.view || "list";
      const title = detailOrigin?.atlas ? "返回统计" : view === "trip" ? (drawerMode === "assistant" ? "返回地图助手" : "返回行程")
        : view === "map" ? "返回地图" : placeCategory ? "返回场馆列表" : "返回活动列表";
      detailBack.innerHTML = A.icon("left") + title;
      detailPanel.prepend(detailBack);
    }
    function closeDetail(origin, { targetView, retainCamera = false } = {}, preserveURL = false) {
      const view = targetView || origin?.view || "list";
      if (editingPin) {
        const marker = custom.pop();
        if (marker) map?.removeOverlay(marker);
      }
      const resumeAtlas = !targetView && origin?.atlas?.resume;
      const previousDetail = resumeAtlas && origin.previousDetail;
      if (previousDetail) {
        detailOrigin = previousDetail.origin;
        detail(window.RoamEventCatalog.find(catalogEvents, previousDetail.record.id) || previousDetail.record);
        setMobileView("detail");
        const content = $(".map-detail-content", detailPanel);
        if (content) content.scrollTop = previousDetail.scroll;
      } else setMobileView(view);
      if (!preserveURL) writeURL(origin?.activity);
      if (resumeAtlas) {
        resumeAtlas();
        return;
      }
      if (!retainCamera && origin?.point) viewport?.focus(origin.point, origin.zoom);
      if (view === "list") {
        resultList.scrollTop = origin?.view === "list" ? origin.scroll : listPosition;
        const row = origin?.row && $(`[data-map-result="${CSS.escape(origin.row)}"]`, resultList);
        const group = row?.closest(".map-announcement-group");
        if (group) group.open = true;
        const button = row?.querySelector(".map-event-button");
        if (button) button.focus({ preventScroll: true });
        else focusPanel($("h2", listPanel));
      } else if (view === "trip") {
        const context = origin?.trip;
        const timelineStop = context?.timelineStop &&
          $(`[data-timeline-stop="${CSS.escape(context.timelineStop)}"]`, tripTimeline);
        const trigger = timelineStop || context?.trigger;
        const fallback = drawerMode === "assistant" ? assistantButton : tripButton;
        if (context) $(".map-trip-content", tripPanel).scrollTop = context.scroll;
        (trigger?.isConnected && trigger.getClientRects().length ? trigger : fallback).focus({ preventScroll:true });
      }
    }
    function returnFromDetail(options = {}) {
      const marker = history.state?.roamMapDetail;
      if (marker?.open && marker.key === detailHistory?.key && location.hash === detailHistory.detailHash) {
        if (!pendingDetailReturn) {
          pendingDetailReturn = options;
          history.back();
        }
        return;
      }
      closeDetail(detailOrigin, options);
    }
    function selectResult(record, atlasOrigin) {
      rememberDetailOrigin(undefined, atlasOrigin);
      if (detailOrigin?.view === "list") detailOrigin.row = record.id;
      const view = pageRoot.dataset.mobileView;
      if ((atlasOrigin || view === "list" || view === "map" || view === "trip" && !record.local) && mapHash === location.hash) {
        // The entry keeps only an opaque key. The viewport and selection stay in memory.
        const key = window.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
        const sourceHash = atlasOrigin?.address || mapHash;
        detailHistory = { key, sourceHash, origin: detailOrigin };
        history.replaceState({ ...history.state, roamMapDetail: { key, open: false } }, "", sourceHash);
        const destination = atlasOrigin ? "#/map?" + new URLSearchParams({ event:record.id, city:record.city || "all" }) : location.href;
        window.RoamNavigation.pushPanel(destination);
        mapHash = location.hash;
        history.replaceState({ ...history.state, roamMapDetail: { key, open: true } }, "");
        if (topic) setTripIds(topicTrip);
        window.RoamNavigation.enter();
      }
      if (record.place) choosePlace(record);
      else if (atlasOrigin) {
        cancelPendingSelection();
        choose(record, true, false);
        rememberOpenedResult(record);
      } else choose(record);
    }
    function rememberOpenedResult(record) {
      const marker = history.state?.roamMapDetail;
      if (!marker?.open || marker.key !== detailHistory?.key) return;
      Object.assign(detailHistory, { detailHash: mapHash, id: record.id, place: record.place });
    }
    function restoreResultHistory(event) {
      const marker = event.state?.roamMapDetail;
      const pair = detailHistory, requested = pendingDetailReturn;
      pendingDetailReturn = undefined;
      if (!marker || marker.key !== pair?.key) return;
      const from = marker.open ? pair.sourceHash : pair.detailHash;
      const to = marker.open ? pair.detailHash : pair.sourceHash;
      if (mapHash !== from || location.hash !== to) return;
      mapHash = to;
      if (topic) setTripIds(topicTrip);
      window.RoamNavigation.enter();
      if (!marker.open) return closeDetail(pair.origin, requested, true);
      if (pair.origin?.atlas) inlineTools.close(false, false);
      detailOrigin = pair.origin;
      const record = pair.origin?.view === "trip" && !pair.origin.atlas ? lookupTrip(pair.id) :
        pair.place ? placeResults.find(item => item.id === pair.id) :
        window.RoamEventCatalog.find(pair.origin?.atlas ? catalogEvents : events, pair.id) || pair.origin?.atlas?.record;
      if (record?.place) choosePlace(record);
      else if (record) choose(record, true, !pair.origin?.atlas);
      else {
        emptyDetail("这条结果已更新", "返回列表查看可用活动和场馆。");
        setMobileView("detail", true);
      }
    }
    window.addEventListener("popstate", restoreResultHistory);
    detailBack.onclick = () => returnFromDetail();
    function labelTripButton() {
      const title = pickingStops ? "返回行程" : "安排行程";
      const count = $("#trip-count", tripButton);
      $(".map-trip-label", tripButton).textContent = pickingStops ? "回行程" : "行程";
      tripButton.setAttribute("aria-label", count.hidden ? title : `${title}，已加入 ${count.textContent} 站`);
    }
    function hideActivityOverlay(overlay) {
      if (hiddenActivityOverlays.has(overlay) || overlay.isVisible?.() === false) return;
      if (typeof overlay.hide !== "function" || typeof overlay.show !== "function") return;
      overlay.hide();
      hiddenActivityOverlays.add(overlay);
    }
    function hideActivityOverlays() {
      if (!inlineTools.atlasOpen()) return;
      for (const overlay of map?.getOverlays() || []) hideActivityOverlay(overlay);
    }
    function addActivityOverlay(overlay) {
      map.addOverlay(overlay);
      if (inlineTools.atlasOpen()) hideActivityOverlay(overlay);
    }
    function showAtlas(open, selection) {
      let applied = false;
      pageRoot.toggleAttribute("data-inline-atlas", open);
      atlasShortcut.setAttribute("aria-expanded", String(open));
      atlasShortcut.setAttribute("aria-label", open ? "返回活动地图" : "活动统计");
      $("span", atlasShortcut).textContent = open ? "返回活动" : "统计";
      setPopup("tools", false);
      if (open) {
        setPopup("filters", false);
        if (desktopDrawer.matches) {
          stopDrawerMotion();
          resultItems.classList.remove("map-results-arrive");
        }
        viewport?.cancelPending();
        cancelPendingSelection();
        generation++;
        redrawAfterAtlas = true;
        map?.closeInfoWindow();
        hideActivityOverlays();
        mapFit.disabled = true;
        $("span:last-child", mapFit).textContent = "全部点位";
        mapFit.setAttribute("aria-label", "全部统计点位");
        mapFit.title = "全部统计点位";
      } else {
        const overlays = new Set(map?.getOverlays() || []);
        for (const overlay of hiddenActivityOverlays) if (overlays.has(overlay)) overlay.show();
        hiddenActivityOverlays.clear();
        pageRoot.removeAttribute("data-atlas-local");
        mapSurface.inert = false;
        mapFit.disabled = !map;
        syncFitLabel();
        const redraw = redrawAfterAtlas;
        redrawAfterAtlas = false;
        if (selection && !guideVisit && !placeCategory && !activePin &&
            ["list", "map"].includes(pageRoot.dataset.mobileView)) {
          const { scope, lookup } = selection;
          const current = new URLSearchParams(atlasShortcut.hash.split("?")[1]);
          applied = atlas.scopeKey(current) !== atlas.scopeKey(scope);
          if (applied) applyFilterAddress(scope, null, lookup);
          else if (lookup?.reply && lookup.term !== activityNotices?.term) acceptActivityLookup(lookup.term, lookup.reply);
        }
        if (redraw && !applied) drawEvents(true).catch(() => {});
        const drawer = [listPanel, detailPanel, tripPanel].find(panel => !panel.hidden);
        revealDrawer(drawer, { backward:true });
      }
      syncVenueGuide();
      syncListButton();
      viewport?.resize();
      return applied;
    }
    function syncListButton() {
      const view = pageRoot.dataset.mobileView;
      const statistics = inlineTools.atlasOpen();
      if (!statistics && view === "list" && mobileWorkspace.matches) {
        if (atlasShortcut.parentElement !== listActions) listActions.prepend(atlasShortcut);
      } else if (atlasShortcut.parentElement !== atlasToolbar) {
        atlasToolbar.insertBefore(atlasShortcut, $("#map-toggle-tools", atlasToolbar));
      }
      if (view !== "detail" || !mobileWorkspace.matches) pageRoot.removeAttribute("data-detail-map-only");
      const locating = pageRoot.hasAttribute("data-detail-map-only");
      const title = placeCategory ? "场馆列表" : "活动列表";
      listToggle.setAttribute("aria-expanded", String(view === "list"));
      const label = view === "list" ? "收起列表" : title;
      $("span:last-child", listToggle).textContent = label;
      listToggle.setAttribute("aria-label", label);
      $("#map-mobile-result-label").textContent = locating ? "返回详情" : placeCategory ? "地点" : "活动";
      const results = view === "list" || view === "detail";
      mobileSwitch.hidden = satellite || view === "trip" || statistics;
      mobileMap.setAttribute("aria-pressed", String(view === "map" || locating));
      mobileResults.setAttribute("aria-pressed", String(results && !locating));
      mobileResults.setAttribute("aria-controls", locating ? "event-detail" : "map-list-panel");
      detailPanel.inert = locating;
      mapCanvas.inert = !statistics && mobileWorkspace.matches && results && !locating;
      if (!mobileWorkspace.matches) setTripMapOnly(false);
      syncTripMapView();
    }
    mobileWorkspace.addEventListener("change", syncListButton);
    function setDetailMapOnly(full) {
      pageRoot.toggleAttribute("data-detail-map-only", full);
      syncListButton();
      viewport?.resize();
      const button = full ? mobileResults : $("#map-detail-locate", detailPanel);
      if (button) button.focus({ preventScroll: true });
      else focusPanel($("h2", detailPanel));
    }
    function pickTripStops() {
      pickingStops = true;
      labelTripButton();
      setMobileView("list", true);
    }
    function stopDrawerMotion() {
      drawerMotion?.cancel();
      drawerMotion = null;
      if (!movingTitle) return;
      const { title, animation } = movingTitle;
      movingTitle = null;
      animation.cancel();
      title.removeAttribute("data-map-title-in-flight");
    }
    function titlePosition(title) {
      const viewport = title?.closest("#map-events, .map-detail-content")?.getBoundingClientRect();
      const box = title?.getBoundingClientRect();
      if (!viewport || !box?.width || !title.offsetWidth || box.top < viewport.top - 2 || box.bottom > viewport.bottom + 2) return null;
      const size = parseFloat(getComputedStyle(title).fontSize) * box.width / title.offsetWidth;
      return { box, size };
    }
    function carryTitle(from, title) {
      if (!from || !title?.animate) return false;
      const to = titlePosition(title);
      if (!to) return false;
      const x = from.box.left - to.box.left, y = from.box.top - to.box.top;
      const start = `translate(${x}px, ${y}px) scale(${from.size / to.size})`;
      title.setAttribute("data-map-title-in-flight", "");
      const animation = title.animate([
        { transform: start, transformOrigin: "top left", opacity: .85 },
        { transform: "none", transformOrigin: "top left", opacity: 1 },
      ], { duration: 310, easing: "cubic-bezier(.22,.74,.32,1)" });
      animation.id = "roam-map-title";
      const running = movingTitle = { title, animation };
      const clear = () => {
        if (movingTitle !== running) return;
        movingTitle = null;
        title.removeAttribute("data-map-title-in-flight");
      };
      animation.finished.then(clear, clear);
      return true;
    }
    function revealDrawer(panel, { horizontal = false, backward = false, handoff } = {}) {
      stopDrawerMotion();
      if (handoff && carryTitle(handoff.from, handoff.to)) return;
      const slide = horizontal && !mobileWorkspace.matches;
      drawerMotion = window.RoamPageMotion.reveal(panel, {
        scope: slide ? "section" : "panel", direction: backward ? -1 : 1,
        distance: slide ? 18 : 9, duration: 290,
      });
    }
    function openDrawer(mode, focus = true, fromDay = false) {
      pickingStops = false;
      labelTripButton();
      const previous = pageRoot.dataset.mobileView;
      if (previous !== "trip") {
        drawerOrigin = previous === "list" || detailOrigin?.view === "list" ? "list" : "map";
        drawerDetail = previous === "detail" && detailOrigin && selected && !editingPin
          ? { id: selected.id, origin: detailOrigin, scroll: $(".map-detail-content", detailPanel)?.scrollTop || 0 }
          : null;
      }
      const assistant = mode === "assistant";
      const changedMode = drawerMode !== mode;
      if (changedMode) setTripMapOnly(false);
      drawerMode = mode;
      $("#map-itinerary-content").hidden = assistant;
      $("#map-assistant-content").hidden = !assistant;
      if (assistant) {
        if (changedMode) clearRoutes();
        assistantFromDay = fromDay;
        showAssistantSearch();
        if (fromDay) language.editDescription();
      } else {
        tripAI.cancel();
        language.cancel();
      }
      $("#map-trip-heading").textContent = assistant ? "地图助手" : topic ? "专题行程" : "安排行程";
      $("#map-trip-close").setAttribute("aria-label", assistant ? "收起地图助手" : "收起行程");
      setMobileView("trip", focus);
      $(".map-trip-content", tripPanel).scrollTop = 0;
      if (previous === "trip") {
        if (changedMode) revealDrawer($(assistant ? "#map-assistant-content" : "#map-itinerary-content", tripPanel), { backward: !assistant });
        if (changedMode && !assistant) dayPlan.preview();
        writeURL(A.routeParams().get("event"));
      }
    }
    function closeDrawer() {
      const detail = drawerDetail;
      drawerDetail = null;
      if (detail && selected?.id === detail.id) {
        detailOrigin = detail.origin;
        setMobileView("detail", true);
        const content = $(".map-detail-content", detailPanel);
        if (content) content.scrollTop = detail.scroll;
      } else setMobileView(drawerOrigin, true);
    }
    function setTripMapOnly(full, focus = false) {
      if (full === pageRoot.hasAttribute("data-trip-map-only")) return;
      pageRoot.toggleAttribute("data-trip-map-only", full);
      tripPanel.inert = full;
      tripMapView.setAttribute("aria-pressed", String(full));
      $("span", tripMapView).textContent = full ? (drawerMode === "assistant" ? "返回地点清单" : "返回行程") : "放大地图";
      syncTripMapView();
      if (focus) {
        const target = full ? tripMapView : drawerMode === "assistant"
          ? $('[data-language-locate][aria-pressed="true"]', tripPanel) || assistantButton
          : $("#trip-day-select", tripPanel) || tripButton;
        target.focus({ preventScroll: true });
      }
      viewport?.resize();
    }
    function setMobileView(view, focus = false) {
      pageRoot.removeAttribute("data-detail-map-only");
      const active = document.activeElement;
      const previous = pageRoot.dataset.mobileView;
      const listScroll = previous === "detail" && detailOrigin?.view === "list" ? detailOrigin.scroll : listPosition;
      let handoff;
      if (desktopDrawer.matches && !A.motion.matches && !document.hidden && detailOrigin?.row &&
          ((previous === "list" && view === "detail") || (previous === "detail" && view === "list"))) {
        const rowTitle = $(`[data-map-result="${CSS.escape(detailOrigin.row)}"] .map-event-button h3`, resultList);
        const detailTitle = $("h2", detailPanel);
        if (rowTitle && detailTitle && rowTitle.textContent === detailTitle.textContent) {
          handoff = view === "detail" ? { from: titlePosition(rowTitle), to: detailTitle }
            : { from: titlePosition(detailTitle), to: rowTitle };
        }
      }
      if (previous === "list" && view !== "list") {
        listPosition = resultList.scrollTop;
        if (desktopDrawer.matches) resultItems.classList.remove("map-results-arrive");
      }
      if (view !== "trip" && previous === "trip" && drawerMode === "assistant") {
        tripAI.cancel();
        language.cancel();
      }
      if (view !== "trip" && previous === "trip") {
        setTripMapOnly(false);
        if (drawerMode === "itinerary") clearRoutes();
      }
      if (view === "detail") {
        rememberDetailOrigin();
        placeDetailBack();
      } else {
        editingPin = false;
        detailOrigin = null;
        if (previous === "detail") {
          noticeAI.suspend();
          cancelPendingSelection();
          viewport?.clearVenueFocus();
          map?.closeInfoWindow();
        }
      }
      const leavingList = view !== "list" && listPanel.contains(active);
      const leavingDetail = view !== "detail" && detailPanel.contains(active);
      const leavingTrip = view !== "trip" && tripPanel.contains(active);
      pageRoot.dataset.mobileView = view;
      syncFitLabel();
      syncCalendarLink();
      listPanel.hidden = view !== "list";
      detailPanel.hidden = view !== "detail";
      tripPanel.hidden = view !== "trip";
      if (view === "list" && previous !== view) resultList.scrollTop = listScroll;
      if (previous !== view) {
        const panel = view === "trip" ? $(".map-trip-content", tripPanel)
          : view === "detail" ? $(".map-detail-content", detailPanel)
            : view === "list" ? $("#map-events") : null;
        revealDrawer(panel, { horizontal: view !== "trip", backward: view === "list" && previous === "detail", handoff });
      }
      tripButton.setAttribute("aria-expanded", String(view === "trip" && drawerMode === "itinerary"));
      assistantButton.setAttribute("aria-expanded", String(view === "trip" && drawerMode === "assistant"));
      syncListButton();
      setPopup("filters", false);
      setPopup("tools", false);
      if ((leavingList || leavingTrip || focus) && view === "detail") focusPanel($("h2", detailPanel));
      if (focus && view === "list") focusPanel($("h2", listPanel));
      if (focus && view === "trip") focusPanel($("#map-trip-heading", tripPanel));
      if (leavingTrip && (view === "map" || view === "list" && !focus))
        (drawerMode === "assistant" ? assistantButton : tripButton).focus({ preventScroll: true });
      else if (view === "map" && (leavingList || leavingDetail))
        (mobileWorkspace.matches && !mobileSwitch.hidden ? mobileMap : listToggle).focus({ preventScroll: true });
      if ((previous === "trip") !== (view === "trip")) writeURL(A.routeParams().get("event"));
      if (view === "trip" && previous !== "trip" && drawerMode === "itinerary") dayPlan.preview();
    }
    listToggle.onclick = () => {
      if (detailOrigin?.view === "list") returnFromDetail();
      else if (pageRoot.dataset.mobileView === "list") setMobileView("map", true);
      else setMobileView("list", true);
    };
    mobileMap.onclick = () => {
      if (pageRoot.hasAttribute("data-detail-map-only")) return;
      if (!detailPanel.hidden) setDetailMapOnly(true);
      else setMobileView("map");
    };
    mobileResults.onclick = () => {
      if (pageRoot.hasAttribute("data-detail-map-only")) return setDetailMapOnly(false);
      if (!detailPanel.hidden) returnFromDetail({ targetView: "list" });
      else setMobileView("list");
    };
    tripButton.onclick = () => {
      if (pageRoot.hasAttribute("data-trip-map-only")) setTripMapOnly(false, true);
      else if (!tripPanel.hidden && drawerMode === "itinerary") closeDrawer();
      else if (detailOrigin?.view === "trip") returnFromDetail();
      else openDrawer("itinerary");
    };
    tripMapView.onclick = () => setTripMapOnly(!pageRoot.hasAttribute("data-trip-map-only"), true);
    assistantButton.onclick = () => {
      if (!tripPanel.hidden && drawerMode === "assistant") closeDrawer();
      else openDrawer("assistant");
    };
    $("#map-trip-close", tripPanel).onclick = closeDrawer;
    assistantUseSaved.onclick = () => arrangeAssistantStops();

    pageRoot.addEventListener("roam-guide-view", ({ detail }) => {
      const { view, signal, cleanup } = detail;
      if (signal.aborted) return;
      if (guideVisit?.signal !== signal) {
        const original = guideVisit = {
          signal, view: pageRoot.dataset.mobileView, scroll: resultList.scrollTop,
        };
        cleanup.push(({ navigating }) => {
          if (guideVisit !== original) return;
          if (alive) {
            inlineTools.close(false, !navigating);
            if (!navigating) {
              if (pageRoot.dataset.mobileView !== original.view) setMobileView(original.view);
              resultList.scrollTop = original.scroll;
            }
          }
          guideVisit = null;
        });
      }
      if (view === "statistics") {
        const city = currentFilters().city;
        inlineTools.openAtlas(new URLSearchParams({ atlas: "static", city }), { reuse: true, guide: { signal, cleanup } });
        return;
      }
      inlineTools.close(false);
      if (view === "assistant") {
        if (tripPanel.hidden || drawerMode !== "assistant") openDrawer("assistant", false);
      } else if (pageRoot.dataset.mobileView !== "list") setMobileView("list");
    });

    pageRoot.addEventListener("roam-guide-activity-example", ({ detail }) => {
      const { term, signal } = detail || {};
      if (!signal || guideVisit?.signal !== signal || signal.aborted || placeCategory || listPanel.hidden) return;
      const query = prepareSearch({ city: "all", work: "all", q: term });
      if (!query.valid || query.empty) return;
      const records = A.D.events.map(record => ({ record, rank: query.rank(record) }))
        .filter(({ record, rank }) => record.source && Number.isFinite(rank))
        .sort((a, b) => a.rank - b.rank || b.record.start.localeCompare(a.record.start))
        .map(({ record }) => record);
      const demo = document.createElement("section");
      demo.className = "map-guide-example";
      demo.setAttribute("aria-label", "活动查找示范");
      demo.innerHTML = records.length
        ? `<p class="map-guide-example-label">示范 · 本站收录 · ${records.length} 场</p>${records.slice(0, 3).map(record => resultRow(record, false, "all")).join("")}`
        : '<p class="map-guide-example-label">本站目录暂未收录这部作品的活动。</p>';
      for (const [index, row] of [...demo.querySelectorAll(".map-result-row")].entries()) {
        const original = $(".map-event-button", row);
        const link = document.createElement("a");
        link.className = "map-event-button";
        link.href = "#/map?" + new URLSearchParams({ event: records[index].id });
        link.innerHTML = original.innerHTML;
        original.replaceWith(link);
        $("[data-map-save]", row)?.remove();
      }
      const hidden = resultItems.hidden, top = resultList.scrollTop;
      resultItems.hidden = true;
      resultItems.before(demo);
      resultList.scrollTop = 0;
      detail.restore = () => {
        demo.remove();
        resultItems.hidden = hidden;
        resultList.scrollTop = top;
      };
    });

    function onMapEscape(event) {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || event.defaultPrevented || event.target.closest?.("dialog[open]")) return;
      if (!popup.filters.panel.hidden) setPopup("filters", false, true);
      else if (!popup.tools.panel.hidden) setPopup("tools", false, true);
      else if (inlineTools.close()) { event.preventDefault(); return; }
      else if (pageRoot.hasAttribute("data-detail-map-only")) setDetailMapOnly(false);
      else if (!detailPanel.hidden) returnFromDetail();
      else if (pageRoot.hasAttribute("data-trip-map-only")) setTripMapOnly(false, true);
      else if (!tripPanel.hidden) closeDrawer();
      else if (pageRoot.dataset.mobileView !== "map") setMobileView("map");
    }
    document.addEventListener("keydown", onMapEscape);
    function currentFilters() {
      return {
        city: $("#map-city").value,
        work: $("#map-work").value,
        q: searchQuery,
        status: $("#map-status-filter").value,
        month: scopeMonth, monthBy, origin: scopeOrigin,
        type: $("#map-type").value,
        date: startDate.value, endDate: endDate.value,
        verified: $("#map-verified-only").checked,
        trip: pageRoot.dataset.mobileView === "trip",
      };
    }
    function prepareSearch(state, query = state.q) {
      return search.prepare(query, { city: state.city, cities: stateCatalog().cities, works: workPins.options("map", state.work) });
    }
    function writeURL(eventId = null, page = placePage) {
      if (
        !alive || guideVisit ||
        pageRoot.hidden || startingAtlas || inlineTools.atlasOpen() ||
        !container.isConnected ||
        location.hash !== mapHash
      )
        return;
      const filters = currentFilters();
      const event =
        !placeCategory &&
        catalogEvents.find(
          (item) => item.id === eventId && matchesFilters(item, filters,
            workPins.matcher(filters.work), prepareSearch(filters)),
        );
      let hash = urlState.format(
        {
          ...filters,
          layer: placeCategory,
          page,
          view: incoming.view,
          event: event?.id,
        },
        stateCatalog(),
      );
      if (topicId) hash += "&" + new URLSearchParams({ topic: topicId });
      if (activePin) hash += "&" + new URLSearchParams({ pin: activePin.id });
      if (filters.trip && drawerMode === "assistant") hash += "&assistant=1";
      if (mapHash !== hash) {
        history.replaceState(
          history.state,
          "",
          location.pathname + location.search + hash,
        );
        mapHash = location.hash;
      }
    }
    function applyFilters() {
      cancelPendingSelection();
      clearPreviousActivityLookup();
      writeURL(A.routeParams().get("event"), 0);
      return filter();
    }

    function syncFilterSummary(state) {
      const summary = $("#map-filter-summary");
      const chips = $("#map-filter-chips");
      const parts = [];
      $("#map-reset-query").hidden = !$("#map-query").value;
      if (!placeCategory || isPlaceDirectory()) {
        if (state.month) {
          const [year, month] = state.month.split("-");
          const when = state.monthBy === "opening" ? "开始" : state.monthBy === "hosting" ? "举办" : "";
          parts.push(["month", `${year}年${Number(month)}月${when}`, "月份筛选"]);
        }
        if (state.origin) parts.push(["origin", urlState.origins[state.origin], "活动来源"]);
        if (state.date) parts.push(["date", window.RoamCalendarModel.rangeText(state.date, state.endDate || state.date), "日期"]);
        if (state.type !== "all") parts.push(["type", state.type, "活动类型"]);
        if (state.status !== "all") parts.push(["status", $("#map-status-filter").selectedOptions[0]?.textContent, "活动状态"]);
        if (state.verified) parts.push(["verified", "仅已核对", "来源筛选"]);
      }
      if (!$("#map-work").disabled && state.work !== "all")
        parts.push(["work", $("#map-work").selectedOptions[0]?.textContent, "作品"]);
      summary.hidden = !parts.length;
      const count = $("#map-filter-count");
      count.hidden = !parts.length;
      count.textContent = parts.length;
      popup.filters.button.setAttribute("aria-label", parts.length ? `筛选，已应用 ${parts.length} 项` : "筛选");
      const signature = JSON.stringify(parts);
      if (chips.dataset.filters === signature) return;
      chips.dataset.filters = signature;
      chips.innerHTML = parts.map(([key, text, label]) => `
        <button type="button" data-map-clear="${key}" title="${esc(text)}" aria-label="移除${label} ${esc(text)}"><span>${esc(text)}</span><span aria-hidden="true">×</span></button>`).join("");
    }

    function syncCalendarLink(state = currentFilters()) {
      const itinerary = pageRoot.dataset.mobileView === "trip" && drawerMode === "itinerary";
      const overview = itinerary && dayPlan.isOverview();
      const dayId = itinerary ? dayPlan.current()?.id || null : null;
      const day = itinerary && !overview ? dayPlan.current() : null;
      if (itinerary && alive && location.hash === mapHash &&
          (history.state?.roamTripDay !== dayId || Boolean(history.state?.roamTripOverview) !== overview))
        history.replaceState({ ...history.state, roamTripDay: dayId, roamTripOverview: overview }, "");
      const calendar = new URLSearchParams({ city: day?.city || state.city, kind: "event" });
      if (state.work !== "all") calendar.set("work", state.work);
      const query = !itinerary && !placeCategory && window.RoamMapLanguage.publicQuery(state.q);
      if (query) calendar.set("q", query);
      const date = day?.date || state.date;
      if (date) calendar.set("date", date);
      if (day) calendar.set("view", "agenda");
      const link = $(".map-calendar-link", pageRoot);
      link.href = "#/calendar?" + calendar;
      link.setAttribute("aria-label", day ? "查看行程当天的活动日历" : "活动日历");
    }

    function syncListHeader() {
      const state = currentFilters();
      syncFilterSummary(state);
      const placeLabel = isPlaceDirectory() ? "已收录场馆" : "场馆";
      const work = state.work !== "all" && workPins.find(state.work);
      const title = placeOrigin
        ? "附近 3 公里"
        : placeCategory
          ? state.city === "all" ? placeLabel : state.city + " · " + placeLabel
          : work ? work.title + "相关活动"
            : searchQuery ? "活动搜索结果"
              : state.city === "all" ? "全部活动" : state.city + "活动";
      const heading = $("#map-list-title");
      if (title !== heading.textContent) {
        heading.textContent = title;
        if (!listPanel.hidden) window.RoamPageMotion.text(heading);
      }
      listPanel.setAttribute("aria-label", placeCategory ? "场馆列表" : "活动列表");
      atlasShortcut.href = urlState.statsHref(state);
      atlasShortcut.hidden = !!placeCategory || satellite;
      $("#map-refresh-activities").hidden = Boolean(placeCategory && !isPlaceDirectory());
      $("#map-citywide").hidden = !placeOrigin;
      syncCalendarLink(state);
    }
    function showDetailTools() {
      const record = selected, panel = $("#event-detail");
      const venue = $(".detail-venue", panel);
      venue?.insertAdjacentHTML("afterend", window.RoamMapVenueGuide.addressTools(record));
      if (record && (!record.country || record.country === "中国")) {
        const button = document.createElement("button");
        button.type = "button";
        button.id = "map-detail-locate";
        button.className = "map-detail-locate";
        button.innerHTML = "在地图定位 " + A.icon("right");
        button.onclick = async () => {
          if (!map) return A.toast("地图连接后即可定位场馆");
          const intent = interactionRevision;
          button.disabled = true;
          const point = await displayedPoint(record).catch(() => null);
          button.disabled = false;
          if (!alive || selected?.id !== record.id || intent !== interactionRevision || detailPanel.hidden || pageRoot.hidden)
            return;
          if (!point) return A.toast("场馆暂未定位，可查看活动原文中的场馆资料");
          if (mobileWorkspace.matches && !detailPanel.hidden) {
            if (satellite) returnFromDetail({ targetView: "map", retainCamera: true });
            else setDetailMapOnly(true);
          }
          viewport?.focus(point, 17, { markVenue: !satellite && desktopDrawer.matches, venueName: record.venue || record.title });
        };
        panel.append(button);
        const nearby = document.createElement("section");
        nearby.className = "map-nearby";
        nearby.innerHTML =
          "<h3>附近场馆</h3><div>" +
          [
            ["谷子店", "谷子与周边"],
            ["书店", "书店"],
            ["展览馆", "展馆"],
            ["电影院", "影院"],
          ]
            .map(
              ([id, label]) =>
                `<button type="button" data-nearby-category="${id}">${label}</button>`,
            )
            .join("") +
          '</div><p class="map-nearby-status" role="status"></p>';
        nearby
          .querySelectorAll("button")
          .forEach(
            (b) =>
              (b.onclick = () => startNearby(record, b.dataset.nearbyCategory)),
          );
        panel.append(nearby);
      } else if (record?.venueAccess) {
        const link = document.createElement("a");
        link.className = "map-detail-locate";
        link.href = A.safeURL(record.venueAccess);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.innerHTML = "场馆交通 " + A.icon("external");
        panel.append(link);
      }
      const save = $("#save-event", panel),
        source = $(":scope > .map-detail-source", panel),
        body = document.createElement("div"),
        actions = document.createElement("div");
      body.className = "map-detail-content";
      actions.className = "map-detail-actions";
      if (save) actions.append(save);
      for (const node of [...panel.children]) {
        if (node.matches(".map-detail-locate")) actions.append(node);
        else body.append(node);
      }
      const description = $(".detail-description", body);
      if (source && description) description.before(source);
      const meta = document.createElement("div");
      meta.className = "map-detail-meta";
      for (const node of [...body.children]) {
        if (node.matches(".work-chip,.event-status")) meta.append(node);
      }
      body.prepend(meta);
      panel.replaceChildren(body, actions);
    }
    async function startNearby(record, category) {
      if (record.local) return;
      const guidance = $(".map-nearby-status", detailPanel);
      if (!map) {
        guidance.textContent = "地图连接后即可查找附近地点";
        return;
      }
      cancelPendingSelection();
      const token = ++placeGeneration;
      guidance.textContent = "正在定位场馆并查找周边…";
      const point = await resolvePoint(record).catch(() => null);
      if (!alive || token !== placeGeneration || detailPanel.hidden || selected?.id !== record.id) return;
      if (!point) {
        guidance.textContent = "暂时无法定位，可直接搜索场馆名称";
        return;
      }
      resetSpatial();
      placeOrigin = null;
      ensureCityOption(record.city);
      city = record.city;
      searchQuery = "";
      $("#map-query").value = "";
      layerState(category);
      writeURL(null, 0);
      placeOrigin = { name: record.venue, point, radius: 3000 };
      nearPoint = point;
      $("#map-radius").value = "3000";
      browsePlaces(category);
      setMobileView("list");
    }
    function routeGuidance(mode, distance, duration, replan) {
      const panel = tripGuidance;
      panel.hidden = true;
      panel.replaceChildren();
      if (mode !== "walk" || (distance <= 5000 && duration <= 5400)) return;
      panel.hidden = false;
      const copy = document.createElement("p");
      copy.textContent = "这条行程步行较远，可以换交通方式重新计算。";
      const drive = document.createElement("button");
      drive.type = "button";
      drive.textContent = "改驾车重算";
      drive.onclick = () => replan("drive");
      const transit = document.createElement("button");
      transit.type = "button";
      transit.textContent = "查公交地铁";
      transit.onclick = () => replan("transit");
      panel.append(copy, transit, drive);
    }
    function setDetailRecord(record) {
      if (!record || record.local || selected?.city !== record.city || selected?.venue !== record.venue || selected?.address !== record.address)
        viewport?.clearVenueFocus();
      selected = record;
    }
    function emptyDetail(title, description) {
      setDetailRecord(null);
      syncSceneButton();
      map?.closeInfoWindow();
      $("#event-detail").innerHTML =
        `<h2>${esc(title)}</h2><p class="detail-description">${esc(description)}</p>`;
      if (!detailPanel.hidden) placeDetailBack();
      noticeAI.refresh();
    }
    function resetSpatial() {
      clearSpatialScope();
      pointMode = false;
      $("#map-pick-point").setAttribute("aria-pressed", "false");
      custom.forEach((marker) => map?.removeOverlay(marker));
      custom.length = 0;
      clearPin();
    }
    function clearSpatialScope() {
      nearPoint = null;
      lastClick = null;
      boundsOnly = false;
      if (circle) map?.removeOverlay(circle);
      circle = null;
      $("#map-radius").value = "0";
      $("#map-bounds").setAttribute("aria-pressed", "false");
      spatialIds = null;
      pageRoot.removeAttribute("data-map-spatial");
      syncDateExplorerVisibility();
    }
    function mountVenueMarker(marker, visible) {
      if (visible && !mountedMarkers.has(marker)) {
        mountedMarkers.add(marker);
        addActivityOverlay(marker);
      } else if (!visible && mountedMarkers.delete(marker)) {
        map.removeOverlay(marker);
      }
    }
    function clearMarkers() {
      markers.forEach((marker) => mountVenueMarker(marker, false));
      markers.clear();
      map?.closeInfoWindow();
    }
    function addVenueMarker(id, point, label, select) {
      const marker = new BMap.Marker(point, venueIcon ? { icon: venueIcon } : {});
      marker.setLabel(label);
      mountVenueMarker(marker, !viewingDay());
      markers.set(id, marker);
      label.hide?.();
      marker.addEventListener("click", select);
      label.addEventListener("click", select);
      marker.addEventListener("mouseover", () => {
        if (!onDayRoute()) label.show?.();
      });
      marker.addEventListener("mouseout", syncMarkerLabels);
      return marker;
    }
    function isPlaceDirectory(category = placeCategory) {
      return category === "directory" || (category === "search" && !searchQuery);
    }
    function searchMode() {
      return placeCategory ? "venues" : "events";
    }
    function layerState(category) {
      placeCategory = category;
      syncDateExplorerVisibility();
      const directory = isPlaceDirectory();
      pageRoot.classList.toggle("map-places-mode", !!category);
      pageRoot.classList.toggle("map-place-directory", directory);
      $(".map-venue-categories").hidden = !category;
      $$("[data-map-layer]", listPanel).forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset.mapLayer === (directory ? "directory" : category)));
      });
      for (const id of [
        "map-status-filter",
        "map-type",
        "map-date",
        "map-verified-only",
      ])
        $("#" + id).disabled = Boolean(category && !directory);
      $("#map-work").disabled = Boolean(category && !directory);
      syncListButton();
      for (const button of $$("[data-map-search-mode]", pageRoot))
        button.setAttribute("aria-pressed", String(button.dataset.mapSearchMode === searchMode()));
      $("#map-query").placeholder = category ? "场馆或店铺" : "活动或作品";
    }
    function ensureCityOption(name) {
      if (
        ![...$("#map-city").options].some((option) => option.value === name)
      ) {
        const option = new Option(name, name);
        $("#map-city").append(option);
      }
      $("#map-city").value = name;
      syncCityLabel();
      citySearch?.keepSelection();
    }
    function addToTopic(record) {
      if (record.place) savedPlaces.rememberPlace(record);
      else savedPlaces.rememberEvent(record);
      if (!window.RoamCustomTopics.openPicker("event", record)) A.toast("这个地点暂时无法加入专题");
    }
    function clearPin() {
      activePin = null;
      if (pinMarker) map?.removeOverlay(pinMarker);
      pinMarker = null;
    }
    function renderPinList() {
      const pins = savedPlaces.localPlaces();
      const list = $("#map-pin-list");
      list.innerHTML = pins.length ? pins.map((pin) => `<button type="button" data-local-pin="${pin.id}">${esc(pin.venue)} ${A.icon("right")}</button>`).join("") : '<p>还没有保存地点</p>';
      list.onclick = (event) => {
        const id = event.target.closest("[data-local-pin]")?.dataset.localPin;
        if (id) openPin(savedPlaces.findPin(id));
      };
    }
    function openPin(record) {
      if (!record) return;
      rememberDetailOrigin();
      editingPin = false;
      if (activePin?.id !== record.id) clearPin();
      activePin = record;
      if (!record.local) {
        choosePlace(record);
        return;
      }
      setDetailRecord(record);
      writeURL();
      const panel = $("#event-detail");
      panel.innerHTML = `<h2>${esc(record.venue)}</h2><p class="detail-description">此地点保存在当前浏览器</p><div class="map-topic-actions"><button id="save-event" class="button small solid" type="button">加入行程</button><button id="map-add-topic" class="button small outline" type="button">加入专题</button><button id="map-remove-pin" class="button small outline" type="button">删除地点</button></div>`;
      noticeAI.refresh();
      $("#save-event", panel).onclick = () => pickDayStop(record);
      syncTripSaveControls();
      $("#map-add-topic", panel).onclick = () => addToTopic(record);
      $("#map-remove-pin", panel).onclick = () => {
        if (!savedPlaces.removeLocal(record.id)) return A.toast("暂时无法删除地点");
        clearPin();
        writeURL();
        emptyDetail("已删除地点", "可以在地图工具中重新添加");
        renderPinList();
        toggleTripSave(record, false);
      };
      setMobileView("detail", true);
      if (!map) return;
      if (pinMarker) map.removeOverlay(pinMarker);
      pinMarker = new BMap.Marker(placePoint(record));
      const label = new BMap.Label(esc(record.venue), { offset: new BMap.Size(18, -8) });
      pinMarker.setLabel(label);
      pinMarker.addEventListener("click", () => setMobileView("detail", true));
      addActivityOverlay(pinMarker);
      // The precise marker is rendered locally. The viewport uses the surrounding area.
      viewport.focus(new BMap.Point(Math.round(record.lng * 100) / 100, Math.round(record.lat * 100) / 100), 14);
    }
    function editPin(point) {
      rememberDetailOrigin();
      editingPin = true;
      const panel = $("#event-detail");
      panel.innerHTML = `<h2>添加我的地点</h2><form class="map-pin-form"><label for="map-pin-name">地点名称</label><input id="map-pin-name" type="text" maxlength="40" required autocomplete="off"><div class="map-topic-actions"><button type="submit" class="button small solid">保存地点</button><button type="button" class="button small outline" id="map-pin-cancel">取消</button></div></form>`;
      noticeAI.refresh();
      $("form", panel).onsubmit = (event) => {
        event.preventDefault();
        const name = $("#map-pin-name", panel).value.trim();
        if (!name) return $("#map-pin-name", panel).focus();
        const record = savedPlaces.addLocal(name, point, currentFilters().city);
        if (!record) return A.toast("暂时无法保存地点");
        const preview = custom.pop();
        if (preview) map?.removeOverlay(preview);
        openPin(record);
        renderPinList();
      };
      $("#map-pin-cancel", panel).onclick = () => returnFromDetail();
      setMobileView("detail");
      $("#map-pin-name", panel).focus({ preventScroll: true });
    }
    const isDomestic = (city) =>
      city !== "all" &&
      !catalogEvents.some(
        (e) => e.city === city && e.country && e.country !== "中国",
      );
    function placePoint(p) {
      return new BMap.Point(p.lng, p.lat);
    }
    function tripStop(record) {
      const scheduleId = record.venueSchedule?.id;
      if (scheduleId && scheduleId !== record.id && !dayPlan.has(record.id) &&
          (dayPlan.contains(scheduleId) || tripIds().includes(scheduleId)))
        record = { ...record, id: scheduleId };
      if (record.place || activeStatus(eventStatus(record))) return record;
      return workResults.isVenue(record) ? workResults.venueRecord(record) : null;
    }
    function setResultCount(count) {
      $("#map-event-count").textContent = String(count);
      const compact = $("#map-mobile-result-count");
      compact.textContent = String(count);
      compact.hidden = count === 0;
    }
    function resultDate(record) {
      const isoDay = /^\d{4}-\d{2}-\d{2}$/;
      if (record.place || !isoDay.test(record.start) || !isoDay.test(record.end)) return "";
      const [year, month, day] = record.start.split("-");
      const [endYear, endMonth, endDay] = record.end.split("-");
      const endLabel = year === endYear ? "至 " : `至${endYear}年<br>`;
      const until = record.start === record.end ? "" : `<small>${endLabel}${endMonth}.${endDay}</small>`;
      return `<span class="map-result-date" aria-hidden="true"><span>${year}</span><strong>${month}.${day}</strong>${until}</span>
        <span class="sr-only">${esc(A.dateLabel(record, { year: true }))}</span>`;
    }
    function resultRow(record, venueOnly = false, scopeCity = city) {
      const work = workInfo(record.work);
      const status = record.directory ? `收录 ${record.activityCount || 1} 场` : record.place ? "常设地点" : eventStatus(record);
      const title = record.place ? record.venue : record.title;
      const id = esc(record.id);
      const stop = tripStop(record);
      const date = venueOnly ? "" : resultDate(record);
      const location = venueOnly ? record.address : record.place ? record.address || record.city : record.venue;
      const label = !venueOnly && scopeCity === "all" && record.city && !location?.includes(record.city)
        ? [record.city, location].filter(Boolean).join(" · ") : location;
      return `<article class="map-result-row" data-map-result="${id}">
          <button type="button" class="map-event-button${date ? " is-dated" : ""}${record.id === selected?.id ? " selected" : ""}" data-select-${record.place ? "place" : "event"}="${id}">
            ${date}
            ${venueOnly ? `<h3>${esc(record.city)} · ${esc(record.venue)}</h3>`
              : record.directory ? `<div class="map-venue-row-head"><h3>${esc(title)}</h3><span class="event-status">${esc(status)}</span></div>` : `<div class="event-top">
              <span class="work-chip"${record.place ? "" : ` style="--work:${work.color}"`}>${esc(record.place ? record.category : record.workTitle || work.title)}</span>
              <span class="event-status ${record.place ? "" : activeStatus(status) ? "active" : "ended"}">${esc(status)}</span>
            </div><h3>${esc(title)}</h3>`}
            <div class="map-result-meta">
              ${label ? `<p>${glyph("map-pin")}${esc(label)}</p>` : ""}
              ${record.directory ? `<small>${esc(record.sourceName)}</small>` : record.place || date || venueOnly ? "" : `<small>${esc(A.dateLabel(record))}</small>`}
            </div>
          </button>
          ${stop ? `<button type="button" class="map-result-save" data-map-save="${esc(stop.id)}" data-map-save-title="${esc(stop.venue && stop.place ? stop.venue : title)}"${stop.place && !record.place ? " data-map-save-venue" : ""}>加入行程</button>` : ""}
        </article>`;
    }

    function entryRow(entry, open = false) {
      if (!entry.events) return resultRow(entry);
      const [event] = entry.events;
      const status = eventStatus(event);
      return `<details class="map-result-row map-announcement-group" data-map-group="${esc(event.id)}"${open ? " open" : ""}>
        <summary class="map-event-button is-dated">${resultDate(event)}
          <div class="event-top"><span class="work-chip">${esc(event.workTitle || workInfo(event.work).title)}</span>
            <span class="event-status ${activeStatus(status) ? "active" : "ended"}">${esc(status)}</span></div>
          <h3>${esc(event.title)}</h3>
          <div class="map-result-meta"><p>${entry.cities.size} 座城市 · 查看场馆 ${glyph("chevron-down")}</p></div>
        </summary>
        <div class="map-announcement-members">${entry.events.map(event => resultRow(event, true)).join("")}</div>
      </details>`;
    }

    function moreResults() {
      const remaining = resultEntries.length - shownResults;
      return remaining > 0 ? `<div class="map-list-more"><span>已显示 ${shownResults} / ${resultEntries.length}</span>
        <button class="text-link" type="button" data-map-more>再看 ${Math.min(remaining, resultBatchSize)} 条 ${glyph("chevron-down")}</button></div>` : "";
    }

    function renderResults(records, empty, options = {}) {
      resultSource = { records, empty, ...options };
      paintResults(options.preserveCount);
    }
    function paintResults(preserveCount = false) {
      if (!resultSource) return;
      const { records: all, empty, suggestions = [], searchOtherCities, chooseCity, guidance = "", loading, total = all.length } = resultSource;
      const scoped = spatialIds !== null && !loading && all.length > 0;
      const records = scoped ? all.filter(record => spatialIds.has(record.id)) : all;
      setResultCount(scoped ? records.length : total);
      const list = resultItems;
      const active = list.contains(document.activeElement) ? document.activeElement : null;
      const focusedAction = preserveCount ? active?.dataset.mapWorkPath : "";
      const focusedGroup = preserveCount && active?.matches(".map-announcement-group > summary") ? active.parentElement.dataset.mapGroup : "";
      const openGroups = new Set($$(".map-announcement-group[open]", list).map(group => group.dataset.mapGroup));
      const previousNotices = $("#map-activity-notices", list);
      resultEntries = city === "all" && !placeCategory && (searchQuery || currentFilters().work !== "all")
        ? workResults.groupAnnouncements(records, eventStatus) : records;
      const key = resultEntries.slice(0, 6).map(entry => entry.events?.[0].id || entry.id).join("|");
      const visible = !desktopDrawer.matches || (!listPanel.hidden && !inlineTools.atlasOpen());
      list.classList.toggle("map-results-arrive", visible && Boolean(key) && key !== visibleResultKey);
      visibleResultKey = key;
      shownResults = Math.min(resultEntries.length, preserveCount ? Math.max(shownResults, resultBatchSize) : resultBatchSize);
      const relatedPlaces = placeCategory === "directory" && (searchQuery || currentFilters().work !== "all");
      const back = relatedPlaces ? `<div class="map-work-return"><button type="button" class="text-link" data-map-work-path="activities">${A.icon("left")} ${searchQuery ? "返回活动搜索" : "返回作品活动"}</button></div>` : "";
      const scope = scoped ? `<div class="map-scope-summary"><span>${placeCategory && placePages > 1 ? "本页 · " : ""}${records.length ? "地图范围内" : "当前范围没有地点"}</span><button id="map-spatial-reset" type="button">清除范围</button></div>` : "";
      list.innerHTML = back + scope + (scoped || records.length ? resultEntries.slice(0, shownResults)
        .map(entry => entryRow(entry, openGroups.has(entry.events?.[0].id))).join("") + moreResults() + (scoped ? "" : guidance) : guidance + `<div class="map-search-empty">
        ${guidance ? "" : `<p class="agenda-empty"${loading ? ' role="status"' : ""}>${esc(empty)}${loading ? '<span class="roam-loading-line" aria-hidden="true"></span>' : ""}</p>`}
        ${chooseCity || (!guidance && searchOtherCities) || suggestions.length ? `<div class="map-search-retry">
          ${chooseCity ? '<button type="button" class="text-link" data-map-choose-city>选择城市</button>' : ""}
          ${!guidance && searchOtherCities ? '<button type="button" class="text-link" data-map-search-everywhere>看看其他城市</button>' : ""}
          ${suggestions.map((name) => `<button type="button" class="text-link" data-map-search-suggestion="${esc(name)}">${esc(name)}</button>`).join("")}
        </div>` : ""}</div>`);
      syncTripSaveControls();
      renderActivityNotices(previousNotices, active);
      if (focusedAction) $(`[data-map-work-path="${CSS.escape(focusedAction)}"]`, list)?.focus({ preventScroll: true });
      if (focusedGroup) $(`[data-map-group="${CSS.escape(focusedGroup)}"] > summary`, list)?.focus({ preventScroll: true });
    }
    function renderActivityNotices(previous, previousFocus = document.activeElement) {
      const panel = $("#map-activity-notices");
      if (!panel || panel.dataset.noticeTerm !== activityNotices?.term) return;
      const previousPanel = previous?.dataset.noticeTerm === panel.dataset.noticeTerm ? previous : panel;
      const { loading, response } = activityNotices;
      const button = $("[data-map-work-path='notices']", panel.parentElement);
      button.setAttribute("aria-expanded", "true");
      button.setAttribute("aria-disabled", String(Boolean(loading)));
      panel.hidden = false;
      panel.setAttribute("aria-busy", String(Boolean(loading)));
      const guidanceLabel = panel.parentElement.querySelector(":scope > p");
      if (guidanceLabel) guidanceLabel.hidden = Boolean(loading);
      const state = currentFilters();
      const query = prepareSearch(state, panel.dataset.noticeTerm);
      const matchWork = workPins.matcher(state.work);
      const known = catalogEvents.filter((event) => event.verified && matchWork(event) &&
        (!state.q || Number.isFinite(query.rank(event))) && (state.city === "all" || event.city === state.city))
        .sort((a, b) => b.start.localeCompare(a.start)).map((event) => ({
          title: event.title, url: event.source, source: event.sourceName,
          published: event.end < A.today() ? "往期活动原文" : "活动原文",
        }));
      const rows = workResults.noticeRows([...known, ...(response?.notices || [])]);
      const incomplete = workResults.lookupUnavailable(response);
      $("span", button).textContent = loading ? "联网查找中" : incomplete ? "重新查找" : "再次查找";
      const fresh = (response?.items?.length || 0) + (response?.schedules?.length || 0);
      const status = loading ? "正在联网查活动…" : incomplete
        ? fresh || rows.length ? "部分来源暂未连上，已显示可用结果" : "部分来源暂未连上，可以稍后再试"
        : fresh || rows.length ? "已查询公开活动来源" : "在线来源暂未找到相关活动";
      const more = $("details", previousPanel)?.open;
      const active = previousPanel.contains(previousFocus) ? previousFocus : null;
      panel.innerHTML = `<p role="status">${status}${loading ? '<span class="roam-loading-line" aria-hidden="true"></span>' : ""}</p>
        ${rows.length ? workResults.noticeList(rows.slice(0, 2)) : ""}
        ${rows.length > 2 ? `<details${more ? " open" : ""}><summary>更多来源</summary>${workResults.noticeList(rows.slice(2))}</details>` : ""}`;
      if (active) {
        const replacement = active.matches("summary") ? $("summary", panel)
          : $$("a", panel).find(link => link.href === active.href);
        (replacement || button).focus({ preventScroll: true });
      }
    }
    function activityLookupTerm() {
      const state = currentFilters();
      return workResults.lookupTerm(state, prepareSearch(state).venueQuery);
    }
    function clearPreviousActivityLookup() {
      if (!activityNotices || activityNotices.term === activityLookupTerm()) return;
      activityNoticeRequest?.abort();
      activityNoticeRequest = activityNotices = null;
      const find = window.RoamEventCatalog.find;
      const retained = new Map(catalogBase.map(record => [record.id, record]));
      const planned = dayPlan.plannedRoutes().flatMap(({ stops, issues }) => [...stops, ...issues].map(({ id }) => id));
      for (const id of new Set([...tripIds(), ...planned])) {
        const current = find(catalogEvents, id);
        if (!current) continue;
        const original = find(catalogBase, id);
        if (original && original.id !== current.id) retained.delete(original.id);
        retained.set(current.id, current);
      }
      applyActivityCatalog([...retained.values()]);
    }
    async function acceptActivityLookup(term, result, { refreshView = true } = {}) {
      if (!alive || activityLookupTerm() !== term) return;
      const previous = activityNotices?.term === term ? activityNotices.response : undefined;
      const response = workResults.updateLookup(previous, result);
      activityNotices = { term, response };
      if (["items", "schedules"].some(key => JSON.stringify(response[key]) !== JSON.stringify(previous?.[key] || []))) {
        applyActivityCatalog(window.RoamEventCatalog.merge(catalogBase, response.items, response.schedules));
        if (!refreshView) return;
        if (!placeCategory) {
          if (!await restoreLinkedActivity()) await filter({ preserveView: true });
          return;
        }
        if (isPlaceDirectory()) directoryPlaces(placePage, true);
      }
      renderActivityNotices();
    }
    async function loadActivityNotices(term) {
      clearPreviousActivityLookup();
      if (term.length < 2 || term.length > 48 || activityNoticeRequest && activityNotices?.term === term) return;
      activityNoticeRequest?.abort();
      const controller = new AbortController();
      activityNoticeRequest = controller;
      const previous = activityNotices?.response;
      const pending = workResults.readLookup(term, controller.signal);
      activityNotices = { term, loading: true, response: previous, pending };
      renderActivityNotices();
      const reply = await pending.catch(() => ({ error: true }));
      if (!alive || activityNoticeRequest !== controller) return;
      activityNoticeRequest = null;
      await acceptActivityLookup(term, reply);
    }
    function workGuidance(visible, directory = false, query) {
      const state = currentFilters();
      const keyword = (query || prepareSearch(state)).venueQuery;
      return workResults.guidance({ state, records: catalogEvents, visible, directory, keyword,
        looseQuery: keyword ? search.prepare(keyword, { works: workPins.options("map", state.work) }) : null,
        localSearch: !satellite && isDomestic(state.city),
        active: (event) => activeStatus(eventStatus(event)),
      });
    }
    function renderPlaces(places, pageIndex, numPages, total = places.length, preserveView = false) {
      preserveView ||= inlineTools.atlasOpen();
      const list = $("#map-events"), scrollTop = list.scrollTop;
      placeResults = places;
      syncVenueGuide();
      placePage = pageIndex;
      placePages = numPages;
      clearMarkers();
      const directory = isPlaceDirectory();
      renderResults(places, directory ? "这里暂时没有收录地点。可以在上方搜场馆或店铺。" : "没找到这个地点。试试店名、商场名，或换座城市。",
        { guidance: directory ? workGuidance(places, true) : "", total });
      if (preserveView) list.scrollTop = scrollTop;
      else listPosition = list.scrollTop = 0;
      function addPlaceMarker(p, point) {
        if (!point) return;
        const label = new BMap.Label(
            esc(p.venue.length > 17 ? p.venue.slice(0, 17) + "…" : p.venue),
            { offset: new BMap.Size(9, -8) },
          );
        label.setStyle({
          fontSize: "12px",
          padding: "4px 6px",
          color: "#285862",
          borderColor: "#8eafb3",
          backgroundColor: "#fffefa",
        });
        addVenueMarker(p.id, point, label, () => selectResult(p));
      }
      if (map && (directory || places.some((place) => place.directory))) {
        const token = placeGeneration, intent = interactionRevision;
        Promise.all(places.map(async (place) => ({ place, point: await resolvePoint(place) }))).then((located) => {
          if (!alive || token !== placeGeneration) return;
          for (const { place, point } of located) addPlaceMarker(place, point);
          if (boundsOnly || nearPoint) applySpatial();
          syncMarkerLabels();
          if (markers.size && intent === interactionRevision && !preserveView && !currentFilters().trip)
            viewport.fit([...markers.values()].map((marker) => marker.getPosition()));
        });
      } else if (map) {
        for (const place of places) if (!place.local) addPlaceMarker(place, placePoint(place));
      }
      if (places.length) {
        if (markers.size && !preserveView && !currentFilters().trip)
          viewport.fit([...markers.values()].map((marker) => marker.getPosition()));
        syncMarkerLabels();
        if (!preserveView) placeDetails(places[0]);
      } else if (!preserveView || detailPanel.hidden)
        emptyDetail(
          "没有找到场馆",
          "可换部作品、城市或场馆名称继续查找",
        );
      routes();
      applySpatial();
      message("");
      $("#map-place-pagination").hidden = numPages <= 1;
      $("#map-place-page").textContent = numPages ? `${pageIndex + 1} / ${numPages} 页` : "";
      $("#map-place-prev").disabled = pageIndex === 0;
      $("#map-place-next").disabled = pageIndex + 1 >= numPages;
    }
    function lookupTrip(id) {
      const event = window.RoamEventCatalog.find(catalogEvents, id);
      // Keep the plan's stored key even when a second source becomes the public record.
      if (event) return event.id === id ? event : { ...event, id };
      return placeResults.find((place) => place.id === id) || savedPlaces.findPin(id);
    }
    function tripIds() {
      const ids = topicTrip ?? A.read("events", []);
      return Array.isArray(ids) ? ids : [];
    }
    function setTripIds(ids) {
      if (!topic) A.save("events", ids);
      else {
        topicTrip = ids;
        history.replaceState({ ...history.state, roamTopicTrip: { topic: topicId, ids } }, "");
      }
    }
    function syncTripSaveControls() {
      const day = dayPlan.current();
      const results = new Map((placeCategory ? placeResults : events).map((record) => [record.id, record]));
      for (const button of $$("[data-map-save]", $("#map-events"))) {
        const added = Boolean(dayPlan.has(button.dataset.mapSave));
        const record = results.get(button.closest("[data-map-result]")?.dataset.mapResult);
        const chooseDay = Boolean(day && record && dayPlan.conflict(tripStop(record)));
        button.textContent = added ? "已加当天" : chooseDay ? "安排行程" : button.hasAttribute("data-map-save-venue") ? "加场馆" : day ? "加入当天" : "加入行程";
        button.setAttribute("aria-pressed", String(added));
        button.setAttribute("aria-label", added
          ? `从当天移除${button.dataset.mapSaveTitle}`
          : chooseDay ? `为${button.dataset.mapSaveTitle}安排行程`
            : `将${button.dataset.mapSaveTitle}加入${day ? "当天" : "行程"}`);
        button.title = added ? "从当天移除" : button.textContent;
      }
      const detailSave = $("#save-event");
      if (!detailSave || !selected) return;
      const stop = tripStop(selected);
      if (!stop) return;
      const added = Boolean(dayPlan.has(stop.id));
      const venueOnly = stop.place && !selected.place;
      detailSave.textContent = added ? (venueOnly ? "场馆已加入" : "已加入当天") :
        dayPlan.conflict(stop) ? "选择行程日期" : venueOnly ? "将场馆加入行程" : day ? "加入当天" : "加入行程";
      detailSave.toggleAttribute("data-map-save-venue", Boolean(venueOnly));
      detailSave.classList.toggle("outline", added);
      detailSave.classList.toggle("solid", !added);
      detailSave.setAttribute("aria-pressed", String(added));
    }
    function toggleTripSave(record, requested, announce = true) {
      if (!record) return;
      const ids = tripIds();
      const exists = ids.includes(record.id);
      const add = requested ?? !exists;
      if (add === exists) return;
      if (add && record.place) {
        savedPlaces.rememberPlace(record);
      } else if (add && topic) {
        savedPlaces.rememberEvent(record);
      } else if (record.live && (add || !dayPlan.contains(record.id))) {
        const stored = A.read("map-event-records", []);
        const records = Array.isArray(stored) ? stored.filter(item => item?.id && item.id !== record.id) : [];
        if (add) records.unshift(record);
        A.save("map-event-records", records.slice(0, 100));
      }
      setTripIds(add ? [...ids, record.id] : ids.filter((id) => id !== record.id));
      if (announce) {
        renderItinerary();
        A.toast(add ? "已加入行程" : "已从行程移除");
      }
    }
    function pickDayStop(record) {
      if (dayPlan.has(record.id)) {
        dayPlan.removeStop(record.id);
        A.toast("已从当天移除");
        return;
      }
      const conflict = dayPlan.conflict(record);
      if (conflict) {
        const choices = dayPlan.destinations(record);
        const available = choices.find((choice) => !choice.included);
        if (available) {
          promptedStop = record;
          dayDialogTrigger = document.activeElement;
          $(".map-day-dialog-stop", dayDialog).textContent = record.title || record.venue;
          $("#map-day-dialog-reason", dayDialog).textContent = conflict;
          dayDestination.replaceChildren(...choices.map(({ id, label, included }) => {
            const option = new Option(included ? label + "（已加入）" : label, id);
            option.disabled = Boolean(included);
            return option;
          }));
          dayDestination.value = available.id;
          dayDialogStatus.textContent = "";
          dayDialog.showModal();
          dayDestination.focus();
          return;
        }
        if (choices.some(({ included }) => included)) {
          A.toast("这个地点已安排在其他日期");
          return;
        }
      }
      toggleTripSave(record, true, false);
      const result = dayPlan.addOne(record);
      renderItinerary();
      A.toast(result.added ? result.label : `${result.reason}，已保留在想去的地方`);
    }
    $("form", dayDialog).onsubmit = (event) => {
      event.preventDefault();
      if (!promptedStop || !dayDestination.value) return;
      toggleTripSave(promptedStop, true, false);
      const result = dayPlan.addOne(promptedStop, dayDestination.value);
      renderItinerary();
      if (!result.added) {
        dayDialogStatus.textContent = result.reason;
        return;
      }
      dayDialog.close();
      A.toast(result.label);
    };
    $("#map-day-keep", dayDialog).onclick = () => {
      if (!promptedStop) return;
      toggleTripSave(promptedStop, true, false);
      renderItinerary();
      dayDialog.close();
      A.toast("已存到「想去的地方」");
    };
    $("#map-day-cancel", dayDialog).onclick = () => dayDialog.close();
    dayDialog.onclose = () => {
      const id = promptedStop?.id;
      const fromDetail = pageRoot.dataset.mobileView === "detail";
      const trigger = dayDialogTrigger?.isConnected ? dayDialogTrigger
        : fromDetail ? $("#save-event", detailPanel) : id && $(`[data-map-save="${CSS.escape(id)}"]`, listPanel);
      trigger?.focus({ preventScroll: true });
      promptedStop = dayDialogTrigger = null;
    };
    function addLanguageStops(records, plan) {
      Trip.routeRecords(records, plan).forEach((record) => toggleTripSave(record, true, false));
      const result = dayPlan.importStops(records, plan, true);
      renderItinerary();
      if (result.added) openDrawer("itinerary");
      A.toast(result.added
        ? `${result.label} · ${result.added} 站${result.omitted ? `，其余 ${result.omitted} 站已收藏` : ""}`
        : "地点已收藏，可调整日期后加入分日行程");
      return result;
    }
    async function previewLanguageRoute(records, { city, mode, returnToStart }, signal, progress) {
      const intent = interactionRevision;
      progress?.(5, "正在连接百度地图");
      if (!map) await mapReady;
      signal.throwIfAborted();
      if (!map || !alive) return null;
      const provider = map;
      const { points } = await tripPoints(records, { signal, limit: 2,
        progress: (done, total) => progress?.(16 + done / total * 34, "正在定位起点和终点") });
      const [from, to] = records.map((record, index) => ({ record, point: points[index] }));
      progress?.(57, "正在查询道路和用时");
      const edges = new Map([["outbound", [from, to]]]);
      if (returnToStart) edges.set("return", [to, from]);
      const legs = await measureLegs(edges, { city, mode }, signal, (done, total) =>
        progress?.(57 + done / total * 38, "正在查询道路和用时"));
      signal.throwIfAborted();
      if (map !== provider || !alive) return null;
      const paths = [...legs.values()].filter((leg) => leg?.paths.length);
      const parts = [...edges].map(([kind, [start, end]]) => {
        const leg = legs.get(kind);
        const found = Boolean(leg?.paths.length) || leg?.meters === 0;
        return { kind, found, ...routeSummary(found ? [leg] : []), lines: found ? leg.lines : [],
          access: window.RoamMobilityRoads.accessNote(leg?.access),
          direction: window.RoamMobilityRoads.directionLink(start, end, mode) };
      });
      if (!parts.some(({ found }) => found)) return null;
      const result = { ...routeSummary([...legs.values()].filter((leg) => leg?.paths.length || leg?.meters === 0)),
        roundTrip: Boolean(returnToStart), partial: parts.some(({ found }) => !found),
        samePlace: parts.every(({ kind }) => legs.get(kind)?.meters === 0), parts };
      if (!paths.length) return result;

      const center = provider.getCenter(), zoom = provider.getZoom();
      const color = "#a7452f";
      const roadOverlays = [...edges.keys()].flatMap((kind) => {
        const returning = kind === "return";
        const weight = returning && paths.length > 1 ? 3 : 7;
        return (legs.get(kind)?.paths || []).map((path) => ({
          kind, weight, line: new BMap.Polyline(path, {
            strokeColor: returning ? returnRouteColor : color, strokeWeight: weight, strokeOpacity: .96,
          }),
        }));
      });
      const accessMarkers = routeAccessMarkers(legs);
      if (progress && paths.length === 2) result.emphasize = (kind) => {
        if (signal.aborted || !alive || map !== provider) return;
        for (const { kind: segment, weight, line } of roadOverlays) {
          const selected = kind === segment;
          line.setStrokeOpacity(!kind || selected ? .96 : .26);
          line.setStrokeWeight(selected ? 7 : weight);
        }
        for (const { label, point, routes } of accessMarkers) {
          const focused = routes.get(kind);
          label.setPosition(focused || point);
          label.setStyle({ opacity: !kind || focused ? "1" : ".35" });
        }
      };
      const overlays = [...roadOverlays.map(({ line }) => line),
        ...accessMarkers.map(({ label }) => label),
        ...points.map((point, index) => routeLabel(point, String(index + 1), color))];
      overlays.forEach(addActivityOverlay);

      const extent = roadBounds([...paths, { paths: [points] }]);
      const routePoints = [...points, ...extent];
      const view = { points: routePoints, partial: result.partial };
      if (progress) {
        languageRoute = view;
        syncFitLabel();
      }
      const removeFrame = window.RoamMapViewport.routeFrame(provider, extent, roadOverlays, points);
      signal.addEventListener("abort", () => {
        removeFrame();
        for (const overlay of overlays) {
          provider.removeOverlay(overlay);
          hiddenActivityOverlays.delete(overlay);
        }
        if (languageRoute === view) {
          languageRoute = null;
          if (alive) syncFitLabel();
        }
        if (map === provider && alive && (!progress || intent === interactionRevision)) viewport.focus(center, zoom);
      }, { once: true });
      if (!progress || intent === interactionRevision) viewport.fit(routePoints, [74, 65, 78, 65]);
      return result;
    }
    async function prepareLanguageDays(records, plan, signal, progress) {
      const viewIntent = interactionRevision;
      if (!map) await mapReady;
      signal.throwIfAborted();
      const selected = Trip.routeRecords(records, plan);
      const { points } = await tripPoints(selected, {
        signal, limit: 14, minimum: 1, allowMissing: true, includeLocal: true,
        progress: (done, total) => progress(done / total * 24, "正在定位停靠点"),
      });
      const outline = await window.RoamTripRouting.schedule(records, plan, {
        positions: selected.map((record, index) => ({ record, point: points[index] })),
        distances: pointDistances(points), measure: map ? measureLegs : null,
        summarize: routeSummary, progress, signal,
      });
      if (!outline) return null;
      if (map && alive && viewIntent === interactionRevision) {
        const previewPoints = selected.flatMap((record, index) => {
          const point = points[index];
          if (!point) return [];
          return [record.local ? new BMap.Point(Math.round(point.lng * 100) / 100, Math.round(point.lat * 100) / 100) : point];
        });
        if (previewPoints.length) viewport.fit(previewPoints, [35, 40, 38, 40]);
      }
      return outline;
    }
    function addLanguageDays(groups, plan) {
      const current = new Map(catalogEvents.map((event) => [event.id, event]));
      const latest = groups.map(({ date, stops }) => ({
        date,
        stops: stops.map(stop => Trip.reviewVisit(stop, current.get(stop.id), date)),
      }));
      if (latest.some(({ stops }) => stops.includes(null))) return { added: 0 };
      Trip.routeRecords(latest.flatMap(({ stops }) => stops), plan).forEach((record) => toggleTripSave(record, true, false));
      const result = dayPlan.importDays(latest, plan);
      renderItinerary();
      if (result.added) {
        openDrawer("itinerary");
        A.toast(result.label);
      }
      return result;
    }
    function clearLanguageMarker() {
      if (!languageMarker) return;
      map?.removeOverlay(languageMarker);
      hiddenActivityOverlays.delete(languageMarker);
      languageMarker = null;
    }
    async function locateLanguagePlace(record, signal, { nearby = false } = {}) {
      if (!map) return false;
      const point = await resolvePoint(record);
      if (!alive || signal.aborted || !point) return false;
      clearLanguageMarker();
      languageMarker = new BMap.Marker(point);
      const label = new BMap.Label(esc(record.venue || record.title), { offset: new BMap.Size(18, -8) });
      languageMarker.setLabel(label);
      addActivityOverlay(languageMarker);
      viewport.focus(record.local ? new BMap.Point(Math.round(point.lng * 100) / 100, Math.round(point.lat * 100) / 100) : point, record.local || nearby ? 14 : 16);
      if (!nearby && mobileWorkspace.matches && pageRoot.dataset.mobileView === "trip" && drawerMode === "assistant")
        setTripMapOnly(true, true);
      return true;
    }
    function placeKind(poi) {
      const tags = Array.isArray(poi.tags) ? poi.tags.join(" ") : "";
      const transit = Number.isFinite(poi.type) && [window.BMAP_POI_TYPE_BUSSTOP, window.BMAP_POI_TYPE_SUBSTOP,
        window.BMAP_POI_TYPE_BUSLINE, window.BMAP_POI_TYPE_SUBLINE].includes(poi.type);
      if (transit || /交通设施|公交车站|地铁站/.test(tags)) return "transport";
      if (/步行街|商业街|购物中心|商场|景区|公园|大学|校园|博物馆|剧院|酒店|图书馆|书店|咖啡馆/.test(poi.title) ||
          /旅游景点|风景名胜|综合商场|购物中心|高等教育/.test(tags)) return "destination";
      if (/小区|住宅|居民区/.test(tags + " " + (poi.address || ""))) return "residential";
      if (/道路/.test(tags) || /(?:路|街|大道)$/.test(poi.title)) return "street";
      return "";
    }
    function placeRecords(result, city, category) {
      const places = [];
      for (let i = 0; i < result.getCurrentNumPois(); i++) {
        const poi = result.getPoi(i);
        if (!Number.isFinite(poi?.point?.lng) || !Number.isFinite(poi?.point?.lat) || !poi.title) continue;
        if (category === "谷子店" && /餐厅|盖浇饭|快餐|现炒|饭店|小吃|面馆/.test(poi.title) &&
            !/动漫|二次元|主题|联名|谷子咖啡|谷子手作/.test(poi.title)) continue;
        const stationKind = !Number.isFinite(poi.type) ? "" : poi.type === window.BMAP_POI_TYPE_SUBSTOP ? "subway"
          : poi.type === window.BMAP_POI_TYPE_BUSSTOP ? "bus" : "";
        places.push({
          id: "place-" + (/^[a-z0-9][a-z0-9._-]{0,94}$/i.test(poi.uid || "")
            ? poi.uid : `${poi.point.lng}-${poi.point.lat}`),
          place: true, title: poi.title, venue: poi.title,
          address: poi.address || "详细地址见百度地图",
          city, country: "中国", category: category === "search" ? "地点检索" : category,
          poiKind: placeKind(poi),
          stationKind, providerCity: poi.city || result.city || "",
          lng: poi.point.lng, lat: poi.point.lat,
          source: "https://map.baidu.com/search/" + encodeURIComponent(city + poi.title),
        });
      }
      return places;
    }
    function mapOfflineError() {
      return Object.assign(new Error("百度地图暂未连接"), { code: "map-offline" });
    }
    const placeSearchMiss = (code) => code === (window.BMAP_STATUS_UNKNOWN_LOCATION ?? 2) ||
      code === (window.BMAP_STATUS_CITY_LIST ?? 1);

    async function findLanguagePlaces(name, plan, signal, { refresh = false } = {}) {
      const places = window.RoamMapLanguage;
      const calendar = window.RoamCalendarModel;
      const key = (value) => String(value || "").normalize("NFKC").replace(/[\p{P}\p{Z}]/gu, "").toLowerCase();
      const query = prepareSearch({ ...currentFilters(), city: plan.city }, name);
      const nameKey = key(name);
      if (!query.valid || nameKey.length < 2) return { records: [] };
      const day = plan.date || A.today();
      const lastDay = Trip.dateAfter(day, Math.max(0, (plan.days || 1) - 1));
      const found = plan.nearby ? [] : catalogEvents.filter((item) => item.city === plan.city &&
        !calendar.eventChange(item) &&
        calendar.firstOpenDay(item, day, plan.date ? lastDay : item.end) &&
        (plan.intent !== "route" || places.explicitActivityStop(name, item)) &&
        Number.isFinite(query.rank(item)))
        .sort((a, b) => query.rank(a) - query.rank(b) || a.start.localeCompare(b.start)).slice(0, 6);
      const preferVenue = found.some((item) => key(item.venue) === nameKey) &&
        !found.some((item) => key(item.title) === nameKey);
      if (found.length && !preferVenue) return { records: found };
      const known = plan.nearby ? [] : workResults.namedVenues(catalogEvents, plan.city, name);
      const fallback = known.length ? known : found;
      if (!isDomestic(plan.city)) return { records: fallback };
      if (!map && navigator.onLine !== false) {
        init();
        await mapReady;
      }
      if (!alive || signal.aborted) return { records: [] };
      if (!map && fallback.length) return { records: fallback };
      if (!map) throw mapOfflineError();
      const catalog = window.RoamEventCatalog;
      const references = plan.nearby ? [] : catalog.referenceVenues(plan.city, name);
      const reference = references.length === 1 && references[0];
      // 总馆名不能默认指向某个分馆。只展示经地址和行政区双重核对的结果。
      if (references.length > 1 && locations) {
        const records = await locations.locateReferences(references, signal);
        if (records.length || signal.aborted) return { records, chooseBranch: true };
      }
      let ranked = [], lookupError;
      try {
        const anchor = plan.nearby?.origin;
        if (anchor) return { records: await searchLanguagePlaces(name, plan.city, signal, { anchor, refresh }) };
        const relative = !plan.nearby && /^(.+?)(?:附近|周边)(?:的)?(.+)$/.exec(name);
        if (relative) {
          const [, from, category] = relative;
          const candidates = await searchNamedLanguagePlaces(from, plan.city, signal, refresh);
          const centers = places.nearbyCenters(candidates, from);
          const [origin] = centers;
          const nearby = { from, category, centers };
          if (!origin || places.needsPlaceChoice(origin, from, "route", centers)) return { records: centers, nearby };
          nearby.origin = origin;
          try {
            return { records: await searchLanguagePlaces(category, plan.city, signal, { anchor: origin, refresh }), nearby };
          } catch (error) {
            return { records: [], nearby, failed: true, offline: error?.code === "map-offline" };
          }
        }
        if (!query.venueQuery) return { records: fallback };
        const matches = await searchNamedLanguagePlaces(query.venueQuery, plan.city, signal, refresh);
        if (plan.nearby) return { records: places.nearbyCenters(matches, name).slice(0, 6) };
        ranked = places.orderPlaces(matches, name, plan.intent).slice(0, 6);
        const named = reference && ranked.some(place => catalog.matchesVenueName(reference, place.title) &&
          !place.stationKind && (reference.poiKind === "transport" || place.poiKind !== "transport"));
        if (ranked.length && (!reference || named))
          return { records: ranked, chooseBranch: references.length > 1 };
      } catch (error) { lookupError = error; }
      if (signal.aborted) return { records: [] };
      if (fallback.length) return { records: fallback };
      if (reference && locations) {
        const records = await locations.locateReferences(references, signal);
        if (records.length) return { records };
      }
      if (signal.aborted) return { records: [] };
      if (lookupError) throw lookupError;
      return { records: ranked };
    }
    async function searchNamedLanguagePlaces(name, city, signal, refresh) {
      const language = window.RoamMapLanguage;
      const choices = await searchLanguagePlaces(name, city, signal, { refresh });
      const alias = language.subwayLookupAlias(name);
      if (!alias) {
        const matches = choices.filter((place) => language.matchesPlace(place, name));
        if (matches.length || signal.aborted) return matches;
        const retry = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
        const region = city.replace(/市$/u, "");
        const term = name.startsWith(region) ? name : city + name;
        if (term === name) return [];
        const qualified = await searchLanguagePlaces(term, city, retry, { refresh });
        return qualified.filter((place) => String(place.providerCity).trim().replace(/市$/u, "") === region && language.matchesPlace(place, name));
      }
      const matches = choices.filter((place) => language.matchesStation(place, name, city));
      if (matches.length || signal.aborted) return matches;
      const alternatives = await searchLanguagePlaces(alias, city, signal, { refresh });
      return alternatives.filter((place) => language.matchesStation(place, name, city, { subwayOnly: true }));
    }
    async function searchLanguagePlaces(name, cityName, signal, { anchor, refresh = false } = {}) {
      const query = window.RoamMapLanguage.publicQuery(name);
      if (!query || signal.aborted) return [];
      const cacheKey = [cityName, "search", query, anchor ? `near:${anchor.id}` : "city", 0].join("|");
      const cached = placeCache.get(cacheKey);
      if (!refresh && cached && Date.now() - cached.time < 600000) return cached.places;
      if (navigator.onLine === false) throw mapOfflineError();
      if (!locations || !await locations.reserveSearch(() => alive && !signal.aborted)) return [];
      if (navigator.onLine === false) throw mapOfflineError();
      return new Promise((resolve, reject) => {
        let done = false, service;
        const timeout = setTimeout(() => finish(null, new Error("场馆查询超时")), 15000);
        function cancel() { finish(null, new Error("查询已取消")); }
        function offline() { finish(null, mapOfflineError()); }
        function finish(places, error) {
          if (done) return;
          done = true;
          clearTimeout(timeout);
          signal.removeEventListener("abort", cancel);
          window.removeEventListener("offline", offline);
          if (error) reject(error);
          else resolve(places);
        }
        if (signal.aborted) return cancel();
        try {
          signal.addEventListener("abort", cancel, { once: true });
          window.addEventListener("offline", offline, { once: true });
          service = new BMap.LocalSearch(cityName, { pageCapacity: 6, onSearchComplete(result) {
            if (signal.aborted || done) return;
            try {
              if (navigator.onLine === false) return offline();
              const code = service.getStatus();
              if (placeSearchMiss(code)) return finish([]);
              if (code !== 0 || !result) return finish(null, new Error("百度地图暂未完成地点查询"));
              const places = placeRecords(result, cityName, "search");
              if (places.length) placeCache.set(cacheKey, { places, pages: result.getNumPages(), time: Date.now() });
              finish(places);
            } catch (error) { finish(null, error); }
          } });
          if (anchor) service.searchNearby(query, placePoint(anchor), window.RoamMapLanguage.nearbyRadius);
          else service.search(query, { forceLocal: true });
        } catch (error) { finish(null, error); }
      });
    }
    function placeDetails(place) {
      const focusedSave = $("#save-event") === document.activeElement;
      const panel = $("#event-detail");
      const scheduleOpen = selected?.id === place.id && $("#map-venue-schedule", panel)?.open;
      setDetailRecord(place);
      syncSceneButton();
      const saved = Boolean(dayPlan.has(place.id));
      const sourceCaption = place.directory ? "查看活动场馆原文" : "在百度地图查看";
      const type = place.directory ? "活动目录收录" : "常设地点";
      const guide = place.directory
        ? "场馆来自「" + place.sourceName + "」收录的活动，可查看原文核对实际开放情况"
        : "营业时间和店内活动以场馆消息为准";
      const venueEvents = (place.eventIds || []).map((id) => window.RoamEventCatalog.find(catalogEvents, id)).filter(Boolean);
      const schedule = venueEvents.length ? `<details class="map-venue-schedule" id="map-venue-schedule"${scheduleOpen ? " open" : ""}>
        <summary><span>同场馆活动</span><small>${venueEvents.length} 场</small>${A.icon("right")}</summary>
        <ul>${venueEvents.map((event) => `<li><a href="${esc(A.safeURL(event.source))}" target="_blank" rel="noopener noreferrer"><strong>${esc(event.title)} ${A.icon("external")}</strong><span>${esc(window.RoamCalendarModel.rangeText(event.start, event.end))} · ${eventStatus(event)}</span></a></li>`).join("")}</ul>
      </details>` : "";
      panel.innerHTML =
        `<span class="work-chip">${esc(type)}</span><h2>${esc(place.venue)}</h2><p class="detail-venue">${esc(place.city)}<br>${esc(place.address)}</p><p class="detail-description">${esc(guide)}</p><div class="map-topic-actions"><button type="button" id="save-event" class="button small ${saved ? "outline" : "solid"}">${saved ? "已加入行程" : "加入行程"}</button><button type="button" class="button small outline" id="map-add-topic">加入专题</button></div>${schedule}<a class="text-link map-detail-source" href="${esc(place.source)}" target="_blank" rel="noopener noreferrer">${esc(sourceCaption)} ${A.icon("external")}</a>`;
      $("#save-event").setAttribute("aria-pressed", String(saved));
      $("#save-event").onclick = () => pickDayStop(place);
      syncTripSaveControls();
      $("#map-add-topic").onclick = () => addToTopic(place);
      $$("[data-select-place]").forEach((b) =>
        b.classList.toggle("selected", b.dataset.selectPlace === place.id),
      );
      showDetailTools();
      if (!detailPanel.hidden) placeDetailBack();
      noticeAI.refresh();
      if (focusedSave) $("#save-event")?.focus({ preventScroll: true });
    }
    async function choosePlace(place) {
      if (!place) return;
      if (place.local) return openPin(place);
      rememberDetailOrigin();
      if (activePin?.id !== place.id) clearPin();
      cancelPendingSelection();
      const revision = interactionRevision;
      writeURL();
      placeDetails(place);
      setMobileView("detail", true);
      rememberOpenedResult(place);
      if (!map) return;
      const point = await displayedPoint(place);
      if (!alive || revision !== interactionRevision || selected?.id !== place.id) return;
      if (!point) return message("这座场馆暂未定位，可查看活动场馆原文");
      viewport.focus(point, undefined, { markVenue: !satellite && desktopDrawer.matches, venueName: place.venue || place.title });
      map.closeInfoWindow();
      markers.forEach((marker, id) => marker.setTop?.(id === place.id));
    }
    function directoryPlaces(pageIndex, preserveView = false) {
      const state = currentFilters();
      const matchesWork = workPins.matcher(state.work);
      const query = prepareSearch(state);
      const known = catalogEvents.filter((event) => workResults.isVenue(event) &&
        matchesFilters(event, state, matchesWork, query));
      const evidenceRank = (event) => event.verified || event.detailVerified ? 1 : 0;
      const timing = (event) => ({ 进行中: 3, 即将开始: 2, 已结束: 1 })[eventStatus(event)] || 0;
      known.sort((a, b) => evidenceRank(b) - evidenceRank(a) || timing(b) - timing(a) || b.end.localeCompare(a.end));
      const priority = (group) => {
        const event = group.events[0];
        return evidenceRank(event) * 4 + timing(event);
      };
      const groups = venueRules.group(known.map((event) => ({ event })));
      groups.sort((a, b) => priority(b) - priority(a) || b.events.length - a.events.length);
      const directory = groups.map(({ events: records }) => ({
        ...workResults.venueRecord(records[0], records.length), eventIds: records.map(({ id }) => id),
      }));
      const pageSize = 12, pages = Math.ceil(directory.length / pageSize);
      const page = Math.max(0, Math.min(pageIndex, pages - 1));
      renderPlaces(directory.slice(page * pageSize, (page + 1) * pageSize), page, pages, directory.length, preserveView);
    }
    async function browsePlaces(category, pageIndex = 0) {
      const requestedCity = $("#map-city").value;
      if (requestedCity !== city) {
        resetSpatial();
        placeOrigin = null;
      }
      city = requestedCity;
      layerState(category);
      placePage = pageIndex;
      placeResults = [];
      syncVenueGuide();
      generation++;
      const token = ++placeGeneration;
      clearTimeout(placeTimer);
      placeSearch?.clearResults();
      $("#map-place-pagination").hidden = true;
      routes();
      syncListHeader();
      setResultCount(0);
      if (!currentFilters().trip) clearRoutes();
      clearMarkers();
      if (isPlaceDirectory()) {
        directoryPlaces(pageIndex);
        return;
      }
      const query = searchQuery ? prepareSearch(currentFilters()).venueQuery : category;
      if (!query) {
        renderResults([], "请输入具体的公开场馆名称");
        return;
      }
      if (!isDomestic(city)) {
        renderResults([], "先选一座国内城市，再搜场馆或店铺。", { chooseCity: true });
        emptyDetail("先选城市", "海外活动可以查看原文中的场馆资料");
        message("");
        return;
      }
      const showCatalogMatch = () => {
        if (category !== "search" || placeOrigin) return false;
        const known = workResults.namedVenues(catalogEvents, city, query);
        if (!known.length) return false;
        clearTimeout(placeTimer);
        renderPlaces(known, 0, 1, known.length);
        return true;
      };
      if (!map) {
        if (showCatalogMatch()) return;
        renderResults([], "地图连上后可以搜场馆，也可以先搜活动");
        emptyDetail("场馆搜索暂不可用", "切到地图即可重新连接");
        return;
      }
      renderResults([], "正在查找场馆…", { loading: true });
      emptyDetail("正在查找场馆", "找到后可以直接加入行程");
      const origin = placeOrigin,
        scopeKey = origin
          ? [origin.point.lng, origin.point.lat, origin.radius].join(",")
          : "city",
        cacheKey = [city, category, query, scopeKey, pageIndex].join("|"),
        cached = placeCache.get(cacheKey);
      if (cached && Date.now() - cached.time < 600000) {
        renderPlaces(cached.places, pageIndex, cached.pages, cached.total);
        return;
      }
      message("正在查找" + city + "的" + query + "…");
      const current = () => alive && token === placeGeneration;
      if (!await locations.reserveSearch(current) || !current()) return;
      let pendingPage = pageIndex,
        service;
      const failed = () => {
        if (!alive || token !== placeGeneration) return;
        clearTimeout(placeTimer);
        if (showCatalogMatch()) return;
        renderResults([], "暂时未能读取地点");
        $(".map-search-empty", $("#map-events")).insertAdjacentHTML("beforeend",
          '<div class="map-search-retry"><button id="map-place-retry" type="button">重新查找</button></div>');
        emptyDetail("暂时无法查询场馆", "请重试，或换个城市和分类再查。");
        $("#map-place-retry").onclick = () => browsePlaces(category, pageIndex);
        message("地点检索暂未完成，可以重试。");
      };
      placeTimer = setTimeout(failed, 16000);
      service = new BMap.LocalSearch(city, {
        pageCapacity: 6,
        onSearchComplete(result) {
          if (!alive || token !== placeGeneration) return;
          const code = service.getStatus();
          if (placeSearchMiss(code)) {
            clearTimeout(placeTimer);
            if (!showCatalogMatch()) renderPlaces([], 0, 0);
            return;
          }
          if (code !== 0 || !result) return failed();
          const pages = result.getNumPages();
          if (pendingPage && result.getPageIndex() === 0) {
            const page = Math.min(pendingPage, Math.max(0, pages - 1));
            pendingPage = 0;
            if (page) {
              locations.reserveSearch(current).then(ready => {
                if (ready && current()) service.gotoPage(page);
              }).catch(failed);
              return;
            }
          }
          clearTimeout(placeTimer);
          const places = placeRecords(result, city, category);
          if (!places.length && showCatalogMatch()) return;
          const total = result.getNumPois?.() ?? places.length;
          if (places.length) placeCache.set(
            [city, category, query, scopeKey, result.getPageIndex()].join("|"),
            { places, pages, total, time: Date.now() },
          );
          renderPlaces(places, result.getPageIndex(), pages, total);
        },
      });
      placeSearch = service;
      if (origin) service.searchNearby(query, origin.point, origin.radius);
      else service.search(query, { forceLocal: true });
    }
    function switchLayer(category, focus = true) {
      if (category !== "directory") venueBrowseOrigin = null;
      resetSpatial();
      placeOrigin = null;
      placeGeneration++;
      clearTimeout(placeTimer);
      placeSearch?.clearResults();
      if (category && category !== "search" && category !== "directory") {
        searchQuery = "";
        $("#map-query").value = "";
      }
      layerState(category);
      if (!category) $("#map-place-pagination").hidden = true;
      applyFilters();
      setMobileView("list", focus);
    }
    $$("[data-map-layer]", listPanel).forEach((button) => {
      button.onclick = () => {
        if (button.getAttribute("aria-pressed") === "true") return;
        if (button.dataset.mapLayer === "directory") {
          searchQuery = "";
          $("#map-query").value = "";
        }
        switchLayer(button.dataset.mapLayer);
        button.focus({ preventScroll: true });
      };
    });
    function changePlacePage(page) {
      cancelPendingSelection();
      writeURL(null, page);
      browsePlaces(placeCategory, page);
    }
    $("#map-place-prev").onclick = () =>
      changePlacePage(Math.max(0, placePage - 1));
    $("#map-place-next").onclick = () =>
      changePlacePage(Math.min(placePages - 1, placePage + 1));
    $("#map-citywide").onclick = () => {
      cancelPendingSelection();
      placeOrigin = null;
      resetSpatial();
      writeURL(null, 0);
      browsePlaces(placeCategory);
    };
    $("#map-events").onclick = (event) => {
      if (event.target.closest("#map-spatial-reset")) {
        clearSpatialScope();
        applySpatial();
        paintResults();
        focusPanel($("h2", listPanel));
        return;
      }
      if (event.target.closest("[data-map-choose-city]")) {
        cityButton.click();
        return;
      }
      const more = event.target.closest("[data-map-more]");
      if (more) {
        const next = resultEntries.slice(shownResults, shownResults + resultBatchSize);
        shownResults += next.length;
        const footer = more.parentElement;
        footer.insertAdjacentHTML("beforebegin", next.map(entry => entryRow(entry)).join("") + moreResults());
        footer.remove();
        syncTripSaveControls();
        if (event.detail === 0 && next.length) {
          const first = next[0];
          const selector = first.events ? `[data-map-group="${CSS.escape(first.events[0].id)}"] > summary`
            : `[data-map-result="${CSS.escape(first.id)}"] .map-event-button`;
          $(selector, resultList)?.focus();
        }
        return;
      }
      const path = event.target.closest("[data-map-work-path]")?.dataset.mapWorkPath;
      if (path) {
        const state = currentFilters();
        const work = workResults.selectedWork(state);
        const keyword = prepareSearch(state).venueQuery;
        const term = workResults.lookupTerm(state, keyword);
        if (path === "notices") return void loadActivityNotices(term);
        setPopup("filters", false);
        if (path === "activities") {
          const origin = venueBrowseOrigin;
          const restore = origin && origin.city === state.city && origin.work === state.work && origin.venueQuery === searchQuery;
          if (restore) {
            searchQuery = origin.q;
            $("#map-query").value = origin.q;
            $("#map-status-filter").value = origin.status;
            $("#map-type").value = origin.type;
            setFilterDates(origin.date, origin.endDate);
            $("#map-verified-only").checked = origin.verified;
            scopeMonth = origin.month;
            monthBy = origin.monthBy;
            scopeOrigin = origin.origin;
          }
          switchLayer(null);
          if (restore) resultList.scrollTop = origin.scroll;
          focusPanel($("h2", listPanel));
          return;
        }
        if (path === "all-works") {
          workFilter.set("all");
          applyFilters();
          focusPanel($("h2", listPanel));
          return;
        }
        if (path === "poi" && !term) return;
        const nextQuery = path === "poi" ? term : path === "venues" ? state.q : work ? "" : keyword;
        if (path === "venues") venueBrowseOrigin = { ...state, venueQuery: nextQuery, scroll: resultList.scrollTop };
        searchQuery = nextQuery;
        $("#map-query").value = searchQuery;
        if (path !== "poi") {
          scopeMonth = monthBy = "";
          scopeOrigin = "";
          $("#map-status-filter").value = "all";
          $("#map-type").value = "all";
          setFilterDates();
          $("#map-verified-only").checked = false;
        }
        if (path === "cities") ensureCityOption("all");
        if (path === "venues") switchLayer("directory");
        else if (path === "poi") switchLayer("search");
        else applyFilters();
        focusPanel($("h2", listPanel));
        return;
      }
      const retry = event.target.closest("[data-map-search-everywhere], [data-map-search-suggestion]");
      if (retry) {
        if (retry.hasAttribute("data-map-search-everywhere")) {
          $("#map-city").value = "all";
          syncCityLabel();
          applyFilters();
          focusPanel($("h2", listPanel));
        } else {
          runSearch("events", retry.dataset.mapSearchSuggestion);
          $("#map-query").focus({ preventScroll: true });
        }
        return;
      }
      const action = event.target.closest("[data-map-save], [data-select-event], [data-select-place]");
      if (!action) return;
      const id = action.closest("[data-map-result]").dataset.mapResult;
      const record = (placeCategory ? placeResults : events).find((item) => item.id === id);
      if (!record) return;
      if (action.hasAttribute("data-map-save")) {
        const stop = tripStop(record);
        if (stop) pickDayStop(stop);
        return;
      }
      selectResult(record);
    };
    function message(text, source = "") {
      if (!alive) return;
      mapStatus.textContent = text;
      mapStatus.dataset.source = source;
      mapStatus.hidden = source === "venues" && viewingDay();
    }
    function clearRoutes(fromTools = false) {
      routeGeneration++;
      routeRequest?.abort();
      routeRequest = null;
      const keepReadout = routeFromTools === fromTools;
      routeFromTools = fromTools;
      if (!fromTools) quickPreview = null;
      timelineLocate?.abort();
      timelineLocate = null;
      itinerarySignature = "";
      dayRoutePoints = [];
      syncFitLabel();
      tripOverlays.forEach((overlay) => {
        map?.removeOverlay(overlay);
        hiddenActivityOverlays.delete(overlay);
      });
      tripOverlays.length = 0;
      const summary = $("#trip-summary");
      if (summary.textContent && $("#map-message").textContent === summary.textContent) message("");
      summary.textContent = "";
      routeMeter.hidden = true;
      routeProgress.reset();
      $("#trip-route-retry").hidden = true;
      $("#trip-route-return").hidden = !routeFromTools;
      routeSegments.hidden = true;
      routeSegments.open = false;
      tripTimeline.hidden = true;
      overviewPanel.hidden = true;
      venueGuide.showDays(null, true);
      delete tripContent.dataset.timeline;
      quickStatus.textContent = "";
      quickSaved.disabled = false;
      quickSubmit.disabled = !quickTo.value;
      tripGuidance.hidden = true;
      if (keepReadout) return;
      if (fromTools) quickStatus.after(routeMeter, routeSegments, tripGuidance);
      else {
        $("#trip-export").after(routeMeter);
        tripTimeline.after(routeSegments, tripGuidance);
      }
    }
    function detail(event) {
      if (!event) return;
      if (event.place) {
        placeDetails(event);
        return;
      }
      const panel = $("#event-detail");
      const sameEvent = Boolean(window.RoamEventCatalog.find([event], selected?.id));
      const group = eventGroups.get(event.id);
      const noticeFocus = sameEvent && noticeAI.focusHint();
      const scrollTop = sameEvent ? $(".map-detail-content", panel)?.scrollTop || 0 : 0;
      const evidenceOpen = sameEvent && $(".map-notice-evidence:not(.map-earlier-schedules)", panel)?.open;
      const previousOpen = sameEvent && $(".map-earlier-schedules", panel)?.open;
      const active = sameEvent && panel.contains(document.activeElement) ? document.activeElement : null;
      setDetailRecord(event);
      syncSceneButton();
      const item = {
        ...workInfo(event.work),
        title: event.workTitle || workInfo(event.work).title,
      };
      const stop = tripStop(event);
      const saved = Boolean(stop && dayPlan.has(stop.id));
      const calendarLink = urlState.calendarLink(event, startDate.value, A.today());
      const change = window.RoamCalendarModel.eventChange(event);
      const status = change || A.status(event);
      const date = (change ? "原定 " : "") + A.dateLabel(event, { year: true });
      const scene = !satellite && (!event.country || event.country === "中国") &&
        event.venue && event.venue !== event.city && urlState.publicEventId(event.id)
        ? urlState.format({ city: event.city, work: event.work, event: event.id, view: "satellite" }, stateCatalog())
        : "";
      const schedule = event.venueSchedule;
      const sessions = change ? [] : window.RoamCalendarModel.sessionTimes(event);
      const previous = schedule?.previous || [];
      const original = A.safeURL(event.source);
      const description = event.description ? `<p class="detail-description">${esc(event.description)}</p>` : "";
      const closedDays = Boolean(event.closedDates?.length);
      panel.innerHTML = `
        <span class="work-chip" style="--work:${item.color}">${esc(item.title)} / ${esc(event.type)}</span>
        <h2 id="map-event-title" tabindex="-1">${esc(event.title)}</h2>
        <span class="event-status ${activeStatus(status) ? "active" : "ended"}">${status}</span>
        <div class="map-detail-date"><p class="detail-date">${esc(date)}</p>${calendarLink ? `<a id="map-detail-calendar" href="${esc(calendarLink)}">在日历查看 ${A.icon("right")}</a>` : ""}</div>
        ${sessions.length ? `<p class="map-detail-sessions">${sessions.map(stamp => `<time datetime="${esc(stamp.replace(" ", "T") + "+08:00")}">${esc(window.RoamCalendarModel.rangeText(stamp.slice(0, 10)) + " " + stamp.slice(11, 16))}</time>`).join(" · ")}</p>` : ""}
        ${closedDays ? description : ""}
        <div class="map-venue-context"><p class="detail-venue">${esc(event.city)} · ${esc(event.venue)}<br><small>${esc(event.address)}</small>${schedule?.hall ? `<br><small>展厅 ${esc(schedule.hall)}</small>` : ""}</p>
          ${scene ? `<a class="map-scene-link" href="${esc(scene)}">看场馆卫星图 ${A.icon("right")}</a>` : ""}
        </div>
        ${closedDays ? "" : description}
        <div class="map-detail-evidence">
          <p class="map-detail-verification">${esc(eventVerification(event))}</p>
          ${original.startsWith("http") ? `<nav class="map-detail-links" aria-label="活动出处">
            <a class="text-link map-detail-source" href="${esc(original)}" target="_blank" rel="noopener noreferrer">${esc(event.sourceName || "活动原文")}${A.icon("external")}</a>
            ${schedule?.source && schedule.source !== event.source ? `<a class="text-link map-detail-source" href="${esc(schedule.source)}" target="_blank" rel="noopener noreferrer">${esc(schedule.sourceName || "公开排期")}${A.icon("external")}</a>` : ""}
          </nav>` : ""}
          ${previous.length ? `<details class="map-notice-evidence map-earlier-schedules"${previousOpen ? " open" : ""}>
            <summary id="map-earlier-summary">早期预告</summary>
            <dl>${previous.map(row => `<dt>${esc(A.dateLabel({ start: row.eventStart, end: row.eventEnd }, { year: true }))}</dt>
              <dd>${esc(row.venue)} · <a href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">原公告 ${A.icon("external")}</a></dd>`).join("")}</dl>
          </details>` : ""}
        </div>
        <div class="map-topic-actions">${stop ? `<button class="button small ${saved ? "outline" : "solid"}" type="button" id="save-event">${saved ? "已加入行程" : "加入行程"}</button>` : ""}<button type="button" class="button small outline" id="map-add-topic">加入专题</button></div>`;
      const cover = window.RoamEventCatalog.cover(event);
      if (cover) {
        $(".map-venue-context", panel).insertAdjacentHTML("afterend", `
          <figure class="map-event-cover">
            <a href="${esc(cover)}" target="_blank" rel="noopener" data-art-view aria-label="查看活动海报">
              <img src="${esc(cover)}" alt="${esc(event.title)}" loading="lazy" decoding="async">
            </a>
          </figure>`);
        const image = $("#event-detail .map-event-cover img");
        image.addEventListener("error", () => image.closest("figure")?.remove(), { once: true });
      }
      if (/^[a-f0-9]{14}$/.test(event.announcementId || "")) {
        const notice = new URLSearchParams({ notice: event.announcementId, event: event.id });
        $(".map-detail-evidence", panel).insertAdjacentHTML("afterend", `
          <nav class="map-notice-links" aria-label="本场活动的公告">
            <a href="insights/?${esc(notice)}#ai">查看公告详情 ${A.icon("right")}</a>
          </nav>
          ${window.RoamMapNoticeAI.markup(event.announcementId, event.id)}
          ${event.evidence?.length ? `<details class="map-notice-evidence"${evidenceOpen ? " open" : ""}>
            <summary>查看公告摘录</summary>
            <dl>${event.evidence.map((item) => `<div><dt>${esc(item.field)}</dt><dd>${esc(item.text)}</dd></div>`).join("")}</dl>
          </details>` : ""}`);
      }
      $$("[data-select-event]").forEach((button) =>
        button.classList.toggle(
          "selected",
          button.dataset.selectEvent === event.id,
        ),
      );
      if (stop) $("#save-event").onclick = () => pickDayStop(stop);
      syncTripSaveControls();
      $("#map-add-topic").onclick = () => addToTopic(event);
      markers.forEach((marker, id) =>
        marker.setTop(id === (group?.id || event.id)),
      );
      if (group?.events.length > 1) venueSwitch(event, group);
      A.naturalControls($("#event-detail"));
      showDetailTools();
      if (!detailPanel.hidden) placeDetailBack();
      noticeAI.refresh(noticeFocus);
      $(".map-detail-content", panel).scrollTop = scrollTop;
      const replacement = active?.id ? $("#" + CSS.escape(active.id), panel)
        : active?.matches(".map-detail-source") ? $$(".map-detail-source", panel).find(link => link.href === active.href) : null;
      replacement?.focus({ preventScroll: true });
    }
    function venueSwitch(event, group) {
      const index = group.events.findIndex((item) => item.id === event.id);
      const section = document.createElement("section");
      section.className = "map-venue-switch";
      section.innerHTML = `<label for="map-venue-select">同场馆活动 <span>${group.events.length}场</span></label><div><button type="button" id="map-venue-prev" aria-label="同场馆的上一场活动" ${index === 0 ? "disabled" : ""}>‹</button><select id="map-venue-select" aria-label="查看同场馆的其他活动">${group.events.map((item) => `<option value="${esc(item.id)}" ${item.id === event.id ? "selected" : ""}>${esc(A.dateLabel(item, { year: true }))} · ${esc(item.title)}</option>`).join("")}</select><button type="button" id="map-venue-next" aria-label="同场馆的下一场活动" ${index === group.events.length - 1 ? "disabled" : ""}>›</button></div>`;
      $("#event-detail h2").before(section);
      const select = (id, control) => {
        const item = group.events.find((candidate) => candidate.id === id);
        if (!item) return;
        choose(item);
        requestAnimationFrame(() => {
          if (!alive || selected?.id !== item.id) return;
          const target = $("#" + control);
          (target && !target.disabled ? target : $("#map-venue-select"))?.focus(
            { preventScroll: true },
          );
        });
      };
      $("#map-venue-select").onchange = (event) =>
        select(event.target.value, "map-venue-select");
      $("#map-venue-prev").onclick = () =>
        select(group.events[index - 1]?.id, "map-venue-prev");
      $("#map-venue-next").onclick = () =>
        select(group.events[index + 1]?.id, "map-venue-next");
    }
    function rebuildVenueGroups(records) {
      venueGroups = venueRules.group(records);
      eventGroups.clear();
      venueGroups.forEach((group) =>
        group.events.forEach((event) => eventGroups.set(event.id, group)),
      );
    }
    function focusEventPoint(point, event, level) {
      eventFitRevision = undefined;
      if (satellite) focusSatellite(point, event.id);
      else viewport.focus(point, level, {
        markVenue: desktopDrawer.matches && !detailPanel.hidden && !inlineTools.atlasOpen(),
        venueName: event.venue,
      });
    }
    function choose(event, open = true, share = true) {
      if (!event) return;
      if (open || share) rememberDetailOrigin(!share && !map ? "list" : undefined);
      editingPin = false;
      if (event.place) {
        choosePlace(event);
        return;
      }
      clearPin();
      if (share) {
        cancelPendingSelection();
        writeURL(event.id);
      }
      detail(event);
      if (open || share) setMobileView("detail", true);
      if (share) rememberOpenedResult(event);
      const intent = interactionRevision;
      const current = () => alive && map && intent === interactionRevision && selected?.id === event.id;
      const pointReady = map ? displayedPoint(event) : mapReady?.then(() => current() ? displayedPoint(event) : null);
      pointReady?.then((point) => {
        if (point && current()) focusEventPoint(point, event);
      });
    }
    function savedStopDetails(event) {
      if (event.place) return `${esc(event.venue)}<span>${esc(event.city)}</span>`;
      const change = Calendar.eventChange(event);
      const date = change || A.dateLabel(event, { year: true });
      const venue = esc(event.city + " · " + event.venue);
      return `<strong class="trip-activity-title">${esc(event.title)}</strong>
        <span class="trip-activity-meta"><span class="trip-activity-date"${change ? " data-changed" : ""}>${esc(date)}</span>
        <span class="trip-activity-venue" title="${venue}">${venue}</span></span>`;
    }
    function renderItinerary(saved = savedTrip()) {
      const list = $("#itinerary-items"),
        active = document.activeElement,
        focusedStop = list.contains(active)
          ? active.closest(".trip-stop")
          : null,
        focused = focusedStop
          ? {
              id: focusedStop.querySelector("[data-trip-select]").dataset
                .tripSelect,
              index: [...list.children].indexOf(focusedStop),
              move: active.dataset.delta,
              remove: active.hasAttribute("data-remove-event"),
            }
          : null;
      if (!dayPlan.current() && !routeFromTools) clearRoutes();
      const canCompare = saved.filter(publicRouteStop).length >= 2;
      quickSaved.hidden = saved.filter(quickRouteStop).length < 2;
      quickCompare.hidden = !canCompare;
      syncTripExport(saved);
      syncTripSaveControls();
      const count = $("#trip-count");
      count.textContent = saved.length;
      count.hidden = !saved.length;
      labelTripButton();
      $("#itinerary-items").innerHTML = saved.length
        ? saved
            .map(
              (event, index) =>
                `<div class="trip-stop"><b>${index + 1}</b><button class="trip-select" data-trip-select="${event.id}">${savedStopDetails(event)}</button><button data-trip-move="${index}" data-delta="-1" aria-label="上移${esc(event.title)}" ${index === 0 ? "disabled" : ""}>↑</button><button data-trip-move="${index}" data-delta="1" aria-label="下移${esc(event.title)}" ${index === saved.length - 1 ? "disabled" : ""}>↓</button><button type="button" data-remove-event="${event.id}" aria-label="移除${esc(event.title)}">×</button></div>`,
            )
            .join("")
        : '<div class="trip-empty"><p>在搜索结果或详情中加入想去的活动和场馆</p><button class="text-link" type="button" id="trip-pick-event">看看活动</button></div>';
      const pick = $("#trip-pick-event");
      if (pick) pick.onclick = pickTripStops;
      dayPlan.refresh();
      assistantUseSaved.hidden = assistantSearch.hidden || !canCompare;
      tripAI.refresh();
      $$("[data-remove-event]").forEach((button) =>
        button.addEventListener("click", () => toggleTripSave(lookupTrip(button.dataset.removeEvent), false)),
      );
      $$("[data-trip-move]").forEach((b) =>
        b.addEventListener("click", () => {
          const list = tripIds().slice();
          const index = +b.dataset.tripMove;
          const i = list.indexOf(saved[index]?.id), j = list.indexOf(saved[index + +b.dataset.delta]?.id);
          if (i < 0 || j < 0) return;
          [list[i], list[j]] = [list[j], list[i]];
          setTripIds(list);
          renderItinerary();
        }),
      );
      $$("[data-trip-select]").forEach((b) =>
        b.addEventListener("click", () => {
          const e = lookupTrip(b.dataset.tripSelect);
          if (!e) return;
          if (e.place) choosePlace(e);
          else choose(e);
        }),
      );
      if (focused) {
        const sameStop = list
            .querySelector(`[data-trip-select="${CSS.escape(focused.id)}"]`)
            ?.closest(".trip-stop"),
          stop =
            sameStop ||
            list.children[Math.min(focused.index, list.children.length - 1)];
        let target =
          focused.move && sameStop
            ? sameStop.querySelector(`[data-delta="${focused.move}"]`)
            : stop?.querySelector(
                focused.remove ? "[data-remove-event]" : "[data-trip-select]",
              );
        if (!target || target.disabled)
          target =
            stop?.querySelector("[data-trip-select]") ||
            list.querySelector(".trip-empty");
        if (target?.classList.contains("trip-empty")) target.tabIndex = -1;
        target?.focus({ preventScroll: true });
      }
    }
    function publicRouteStop(record) {
      return record && !record.local && record.city && (!record.country || record.country === "中国") &&
        (record.place || !Calendar.eventChange(record));
    }
    const quickRouteStop = record => record?.local ? Boolean(record.city) : publicRouteStop(record);
    function routeOptions(select, records, prompt, selected) {
      const showCity = new Set(records.map(({ city }) => city)).size > 1;
      const options = records.map(record => {
        const location = record.venue || record.title;
        const address = record.routeBranch ? record.address : "";
        return new Option([showCity && record.city, location, address].filter(Boolean).join(" · "), record.id);
      });
      select.replaceChildren(...(options.length ? options : [new Option(prompt, "")]));
      if (records.some(({ id }) => id === selected)) select.value = selected;
      select.disabled = !options.length;
    }
    function quickDestinations(previous = quickTo.value) {
      const start = quickPlaces.find(record => record.id === quickFrom.value);
      const stops = start ? quickPlaces.filter(record => record.city === start.city && record.id !== start.id) : [];
      routeOptions(quickTo, stops, "同城还缺一个地点", previous);
      quickSubmit.disabled = !quickTo.value || Boolean(routeRequest && routeFromTools);
    }
    function routes(preserveSelection = false) {
      if (!$(".map-trip-library", pageRoot).open) return;
      const previousFrom = preserveSelection ? quickFrom.value : "";
      const previousTo = preserveSelection ? quickTo.value : "";
      const candidates = [...savedTrip(), ...(placeCategory ? placeResults : events)].filter(publicRouteStop);
      const places = [...new Map(candidates.map(record => [record.id, record])).values()];
      quickPlaces = venueRules.group(places.map(event => ({ event }))).map(({ events, ambiguous }) => ({
        ...(events.find(({ id }) => id === previousFrom || id === previousTo) || events[0]),
        routeBranch: ambiguous,
      }));
      const cities = new Map();
      for (const { city } of quickPlaces) cities.set(city, (cities.get(city) || 0) + 1);
      const start = quickPlaces.some(record => record.id === previousFrom)
        ? previousFrom : quickPlaces.find(record => cities.get(record.city) >= 2)?.id;
      routeOptions(quickFrom, quickPlaces, "还没有可用的地点", start);
      quickDestinations(previousTo);
    }
    $(".map-trip-library", pageRoot).addEventListener("toggle", () => routes(true));
    function refreshOpenEvent(record) {
      const hint = $("[data-map-detail-stale]", detailPanel);
      if (!record) {
        if (hint) return;
        const note = document.createElement("p");
        note.className = "detail-description";
        note.dataset.mapDetailStale = "";
        note.setAttribute("role", "status");
        note.textContent = "本次更新后，这条活动已不在当前结果中，可查看原文核对。";
        $(".map-detail-content", detailPanel)?.prepend(note);
        return;
      }
      hint?.remove();
      if (eventContent(record) === eventContent(selected)) {
        setDetailRecord(record);
        const verification = $(".map-detail-verification", detailPanel);
        const label = eventVerification(record);
        if (verification && verification.textContent !== label) verification.textContent = label;
        return;
      }
      detail(record);
    }
    function filter(options) {
      const requestedCity = $("#map-city").value;
      if (requestedCity !== city) resetSpatial();
      if (placeCategory) {
        browsePlaces(placeCategory, options?.placePage || 0);
        return;
      }
      city = requestedCity;
      const state = currentFilters();
      const matchesWork = workPins.matcher(state.work);
      const query = prepareSearch(state);
      syncListHeader();
      const dateScope = { ...state, date: "", endDate: "" };
      dateExplorer.update(() => catalogEvents.filter((event) => matchesFilters(event, dateScope, matchesWork, query)),
        state, JSON.stringify({ ...dateScope, trip: false }));
      const scoped = catalogEvents.filter((event) => matchesFilters(event, state, matchesWork));
      const dayOrder = { 进行中: 0, 即将开始: 1, 已结束: 2, 已延期: 3, 已取消: 4 };
      events = scoped.map((event) => ({ event, rank: query.rank(event), status: dayOrder[eventStatus(event)] }))
        .filter(({ rank }) => Number.isFinite(rank))
        .sort((a, b) => a.rank - b.rank || a.status - b.status ||
          (a.status === 2 ? b.event.start.localeCompare(a.event.start) : a.event.start.localeCompare(b.event.start)))
        .map(({ event }) => event);
      rebuildVenueGroups(events.map((event) => ({ event })));
      syncVenueGuide();
      const list = $("#map-events");
      const active = document.activeElement;
      const focusAttribute = active?.hasAttribute("data-map-save") ? "data-map-save" : "data-select-event";
      const focusedId = list.contains(active) ? active.getAttribute(focusAttribute) : null;
      const scrollTop = list.scrollTop;
      const noMatch = !events.length && Boolean(state.q);
      const suggestions = noMatch ? query.suggestions(scoped, 3) : [];
      const elsewhere = noMatch && state.city !== "all" && catalogEvents.some((event) =>
        event.city !== state.city && matchesFilters(event, { ...state, city: "all" }, matchesWork, query));
      renderResults(events, searchQuery
        ? "没有找到相关活动"
        : "暂无符合条件的活动", { suggestions, searchOtherCities: elsewhere,
          guidance: workGuidance(events, false, query), preserveCount: options?.preserveView });
      if (options?.preserveView) {
        list.scrollTop = scrollTop;
        if (focusedId) list.querySelector(`[${focusAttribute}="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll: true });
      } else listPosition = list.scrollTop = 0;
      routes(options?.preserveView === true);
      const requested = window.RoamEventCatalog.find(events, options?.requestedEvent);
      if (requested) choose(requested, !satellite, false);
      else if (!editingPin && !activePin) {
        const matching = window.RoamEventCatalog.find(events, selected?.id);
        if (options?.preserveView && selected && !detailPanel.hidden) refreshOpenEvent(matching);
        else if (events.length) detail(matching || events[0]);
        else emptyDetail("这次没找到活动", "试试换一天、换部作品，或看看这座城市的店铺和场馆。");
      }
      if (map) return drawEvents(options?.preserveView === true || Boolean(state.trip && dayPlan.current()));
    }
    function branchIndex() {
      if (branchCatalog !== catalogEvents) {
        ambiguousVenues = new Set();
        for (const group of venueRules.group(catalogEvents.map((item) => ({ event: item })))) {
          if (group.ambiguous) for (const item of group.events) ambiguousVenues.add(item.id);
        }
        branchCatalog = catalogEvents;
      }
      return ambiguousVenues;
    }
    function pointSource(event) {
      return event.directory
        ? window.RoamEventCatalog.find(catalogEvents, event.eventId) || { ...event, place: false }
        : event;
    }
    function resolvePoint(event) {
      if (!locations) return Promise.resolve(null);
      const source = pointSource(event);
      return locations.point(source, branchIndex().has(source.id));
    }
    async function displayedPoint(record) {
      const id = record.place ? record.id : eventGroups.get(record.id)?.id || record.id;
      return markers.get(id)?.getPosition() || resolvePoint(record);
    }
    async function drawEvents(preserveView = false) {
      if (inlineTools.atlasOpen()) {
        redrawAfterAtlas = true;
        return;
      }
      if (placeCategory) {
        browsePlaces(placeCategory, placePage);
        return;
      }
      const token = ++generation;
      if (!preserveView) {
        eventFitRevision = interactionRevision;
        clearRoutes();
        clearMarkers();
      }
      if (!markers.size) message("正在定位活动场馆…", "venues");
      if (
        events.length &&
        events.every((event) => event.country && event.country !== "中国")
      ) {
        clearMarkers();
        if (!preserveView) viewport.focus(new BMap.Point(137, 36), 5);
        message("海外活动保留官方场馆资料；未核定坐标，不生成活动标注。", "venues");
        return;
      }
      const active = () => alive && token === generation;
      const signatures = new Map(), unresolved = [];
      const requestedGroup = (satellite || initialSelectionPending) && eventGroups.get(initial?.id);
      const branchIds = branchIndex();
      for (const group of venueGroups) {
        const signature = JSON.stringify([group.events.some((item) => branchIds.has(item.id)), group.venue, group.events[0].work, group.events.map((item) =>
          [item.city, item.country, item.venue, item.address, item.sourceLocation, !!item.announcementId])]);
        signatures.set(group.id, signature);
        const old = markers.get(group.id);
        if (old && venueSignatures.get(old) === signature) group.point = old.getPosition();
        else if (group === requestedGroup) unresolved.unshift(group);
        else unresolved.push(group);
      }
      for (const [id, marker] of markers) {
        if (venueSignatures.get(marker) !== signatures.get(id) || !signatures.has(id)) {
          mountVenueMarker(marker, false);
          markers.delete(id);
        }
      }
      // Yield between batches of SDK overlays, including when coordinates are cached.
      let waitForPaint, painted = 0, updateTimer;
      function progress() {
        updateTimer = undefined;
        if (!active()) return;
        message(`已标出 ${markers.size} 个场馆，正在定位其余场馆…`, "venues");
        if (boundsOnly || nearPoint) applySpatial();
        syncSceneButton();
      }
      const reveal = (group, point) => {
        group.point = point;
        const event = group.events[0];
        const color = workInfo(event.work).color;
        const label = new BMap.Label(
          esc(
            group.venue +
              (group.events.length > 1 ? ` · ${group.events.length}场` : ""),
          ),
          {
            offset: new BMap.Size(9, -8),
          },
        );
        label.setStyle({
          color,
          borderColor: color,
          fontSize: "12px",
          padding: "4px 7px",
          backgroundColor: "#fffefa",
        });
        // A refresh may replace the group's events while retaining this marker.
        const select = () => {
          const current = eventGroups.get(group.id);
          if (current) selectResult(current.events.find((item) => item.id === selected?.id) || current.events[0]);
        };
        const marker = addVenueMarker(group.id, point, label, select);
        venueSignatures.set(marker, signatures.get(group.id));
        if (group === requestedGroup && eventFitRevision === interactionRevision && selected?.id === initial.id) {
          initialSelectionPending = false;
          focusEventPoint(point, initial, 14);
        }
        if (markers.size === 1) {
          progress();
          if (!requestedGroup && !satellite && city !== "all" && eventFitRevision === interactionRevision)
            viewport.focus(point, 12);
        } else if (!updateTimer) updateTimer = setTimeout(progress, 180);
        if (++painted >= 12 && !waitForPaint) {
          waitForPaint = new Promise((resume) => setTimeout(resume, 16)).then(() => {
            painted = 0;
            waitForPaint = null;
          });
        }
        return waitForPaint;
      };
      try {
        await venueRules.locate(unresolved, { prepare: locations.prepare, point: resolvePoint, active, onPoint: reveal });
      } finally {
        clearTimeout(updateTimer);
      }
      if (!active()) return;
      syncMarkerLabels();
      syncSceneButton();
      const nearbyScene = satellite && eventGroups.get(selected?.id)?.point;
      const fitPending = eventFitRevision === interactionRevision;
      if (fitPending && markers.size) {
        eventFitRevision = undefined;
        if (nearbyScene) focusSatellite(nearbyScene, selected.id);
        else viewport.fit([...markers.values()].map((marker) => marker.getPosition()), [65, 60, 55, 70]);
      } else if (fitPending && !preserveView) {
        const viewIntent = eventFitRevision;
        const point = isDomestic(city)
          ? await resolvePoint({ city, venue: city, country: "中国" })
          : new BMap.Point(108.9, 34.3);
        if (!alive || token !== generation) return;
        if (point && viewIntent === interactionRevision)
          viewport.focus(point, city === "all" ? 5 : 13);
      }
      message(
        markers.size
          ? `${markers.size} 个场馆已标在地图上`
          : events.length ? "活动场馆暂未定位" : "",
        "venues",
      );
      if (captureButton && !scenePoint()) {
        captureStatus.textContent = "场馆暂未定位";
        captureImport.hidden = false;
      }
      applySpatial();
    }
    function syncVenueGuide() {
      if (venuePreview.hidden) return;
      venueGuide.update(city, placeCategory ? placeResults : events, isPlaceDirectory(), inlineTools.atlasOpen());
      if (map) return;
      const toggle = $("#map-toggle-tools", pageRoot);
      toggle.hidden = !savedPlaces.localPlaces().length;
      toggle.setAttribute("aria-label", "我的地点");
      toggle.lastElementChild.textContent = "我的地点";
      $("#map-tool-heading", pageRoot).textContent = "我的地点";
    }
    async function drawInitialEvents() {
      try {
        await drawEvents(Boolean(activePin));
      } catch {
        if (alive) message("部分场馆暂未定位，仍可查看活动详情。");
      }
      if (!alive) return;
      if (pageRoot.dataset.mobileView === "trip") {
        if (drawerMode === "itinerary") dayPlan.preview();
      } else if (activePin) openPin(activePin);
      else if (initialSelectionPending && initial && events.some((event) => event.id === initial.id)) {
        initialSelectionPending = false;
        choose(initial, false, false);
      }
    }
    function init() {
      if (map || retryMap.disabled) return;
      retryMap.disabled = true;
      stopBasemapNotice();
      pageRoot.dataset.basemap = "connecting";
      venuePreview.hidden = false;
      venueGuide.setStatus("正在连接百度地图…", { pending: true });
      syncVenueGuide();
      mapReady = connectMap();
    }
    function showSlowBasemap(message) {
      pageRoot.dataset.basemap = "delayed";
      retryMap.disabled = false;
      venueGuide.setStatus(message);
    }
    function waitForBasemap(provider, restoreFocus = false) {
      stopBasemapNotice();
      const deadline = setTimeout(() => {
        showSlowBasemap("底图加载较慢，可以先核对场馆。");
      }, 8000);
      function stop() {
        clearTimeout(deadline);
        provider.removeEventListener("firsttileload", ready);
        provider.removeEventListener("tilesloaded", ready);
      }
      function ready() {
        if (!alive || provider !== map) return;
        stop();
        venuePreview.hidden = true;
        venueGuide.setStatus("");
        retryMap.disabled = false;
        delete pageRoot.dataset.basemap;
        if (viewport) inlineTools.useScene(provider, viewport);
        if (restoreFocus && document.activeElement === document.body) mapSurface.focus({ preventScroll: true });
      }
      stopBasemapNotice = stop;
      provider.addEventListener("firsttileload", ready);
      provider.addEventListener("tilesloaded", ready);
    }
    function retryBasemap() {
      if (mapNeedsConfiguration) {
        window.RoamNavigation.go("#/settings?panel=services", retryMap);
        return;
      }
      if (!map) return init();
      if (retryMap.disabled || pageRoot.dataset.basemap !== "delayed") return;
      const provider = map;
      const center = provider.getCenter(), level = provider.getZoom();
      const type = provider.getMapType();
      const alternate = type === window.BMAP_HYBRID_MAP ? window.BMAP_NORMAL_MAP : window.BMAP_HYBRID_MAP;
      const restoreFocus = document.activeElement === retryMap || venuePreview.contains(document.activeElement);
      viewport?.cancelPending({ interruptScene: true });
      stopBasemapNotice();
      retryMap.disabled = true;
      pageRoot.dataset.basemap = "connecting";
      venuePreview.hidden = false;
      venueGuide.setStatus("正在重新加载百度底图…", { pending: true });
      inlineTools.useScene(provider, viewport, { waiting: true });
      // Switching away and back requests fresh tiles after a failed first paint.
      // The venue index stays in view until the selected map type has painted.
      if (alternate !== undefined && alternate !== type) provider.setMapType(alternate);
      requestAnimationFrame(() => {
        if (!alive || provider !== map) return;
        waitForBasemap(provider, restoreFocus);
        provider.setMapType(type);
        const current = provider.getCenter();
        if (current.lng !== center.lng || current.lat !== center.lat || provider.getZoom() !== level)
          provider.centerAndZoom(center, level);
      });
    }
    async function connectMap() {
      try {
        await loadSDK();
        if (!alive) return;
        const toolsButton = $("#map-toggle-tools", pageRoot);
        toolsButton.hidden = false;
        toolsButton.setAttribute("aria-label", "图层与工具");
        toolsButton.lastElementChild.textContent = "图层";
        $("#map-tool-heading", pageRoot).textContent = "图层与工具";
        mapSurface.replaceChildren();
        map = new BMap.Map("event-map", {
          maxZoom: 18,
          enableAutoResize: false,
          ...(satellite ? { mapType: window.BMAP_SATELLITE_MAP, preserveDrawingBuffer: true } : {}),
        });
        const provider = map;
        venueGuide.setStatus("正在加载底图…", { pending: true });
        waitForBasemap(provider);
        map.centerAndZoom(new BMap.Point(108.9, 34.3), 5);
        if (!satellite) {
          try { map.setMapStyle?.({ styleJson:roadStyle }); } catch { /* 兼容使用标准底图的 SDK。 */ }
        }
        if (satellite && window.BMAP_SATELLITE_MAP !== undefined)
          map.setMapType(window.BMAP_SATELLITE_MAP);
        map.enableScrollWheelZoom(true);
        if (typeof BMap.ZoomControl === "function")
          map.addControl(new BMap.ZoomControl({ anchor: window.BMAP_ANCHOR_TOP_LEFT, offset: new BMap.Size(14, 14) }));
        else map.addControl(new BMap.NavigationControl({ type: window.BMAP_NAVIGATION_CONTROL_ZOOM }));
        if (typeof BMap.Symbol === "function") {
          venueIcon = new BMap.Symbol("M0,-6C3.3,-6 6,-3.3 6,0C6,3.3 3.3,6 0,6C-3.3,6 -6,3.3 -6,0C-6,-3.3 -3.3,-6 0,-6Z", {
            scale: 1.14, fillColor: "#a83f2b", fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 2.2, strokeOpacity: 1,
          });
        }
        syncBasemapControls();
        locations?.dispose();
        viewport?.dispose();
        locations = window.RoamMapLocations.create({
          BMap,
          geocoder: new BMap.Geocoder(),
          searchInterval: 520,
          isAlive: () => alive,
        });
        viewport = window.RoamMapViewport.create({
          map,
          element: mapSurface,
          isAlive: () => alive,
          scale: $("#map-scale"),
          onViewChange: satellite ? syncSceneFrame : undefined,
          canKeepScene: () => !satellite && venuePreview.hidden && !pageRoot.hasAttribute("data-atlas-local"),
          onSlowScene(pending) {
            if (!alive || map !== provider) return;
            venuePreview.hidden = !pending;
            if (pending) {
              showSlowBasemap("这片底图还在加载，可以先看场馆。");
              syncVenueGuide();
            } else {
              delete pageRoot.dataset.basemap;
              venueGuide.setStatus("");
            }
            inlineTools.useScene(provider, viewport, { waiting: pending });
          },
        });
        // 瓦片未到时也能保留视角，统计图层暂用经纬度示意。
        inlineTools.useScene(map, viewport, { waiting: !venuePreview.hidden });
        syncListHeader();
        map.addEventListener("click", (event) => {
          if (inlineTools.atlasOpen()) return;
          lastClick = event.point;
          if (coordinateMode)
            message(`经度 ${event.point.lng.toFixed(6)} · 纬度 ${event.point.lat.toFixed(6)}`);
          if (+$("#map-radius").value) {
            nearPoint = event.point;
            applySpatial();
          }
          if (pointMode) {
            const marker = new BMap.Marker(event.point);
            const label = new BMap.Label("我的临时点位", {
              offset: new BMap.Size(18, -8),
            });
            label.setStyle({ fontSize: "12px", padding: "3px 6px" });
            marker.setLabel(label);
            addActivityOverlay(marker);
            custom.push(marker);
            pointMode = false;
            $("#map-pick-point").setAttribute("aria-pressed", "false");
            editPin(event.point);
          }
        });
        map.addEventListener("moveend", () => {
          if (inlineTools.atlasOpen()) return;
          if (boundsOnly) applySpatial();
          syncMarkerLabels();
          syncSceneFrame();
        });
        map.addEventListener("zoomend", () => {
          if (inlineTools.atlasOpen()) return;
          if (boundsOnly) applySpatial();
          syncMarkerLabels();
          syncSceneFrame();
        });
        if (captureFrame) {
          for (const name of ["movestart", "zoomstart"]) map.addEventListener(name, () => {
            sceneRevision++;
            captureFrame.hidden = true;
          });
          map.addEventListener("resize", () => {
            sceneRevision++;
            syncSceneFrame();
          });
        }
        // Place search and routing can start while activity pins are still being located.
        drawInitialEvents().catch(() => {
          if (alive) message("部分场馆暂未定位，仍可查看活动详情。");
        });
      } catch (error) {
        if (!alive) return;
        stopBasemapNotice();
        if (captureStatus) {
          captureStatus.textContent = "卫星图暂时无法打开";
          captureImport.hidden = false;
          captureFrame.hidden = true;
        }
        if (placeCategory && !isPlaceDirectory() && !placeResults.length)
          renderResults([], "暂时连不上地图，可重试或返回活动列表");
        const reason = error.name === "TimeoutError" ? "底图连接超时，可以稍后重试。" :
          error instanceof TypeError ? "暂时连不上百度地图。" : error.message;
        const setup = error.code === "map-credentials";
        mapNeedsConfiguration = setup;
        retryMap.lastElementChild.textContent = setup ? "配置地图" : "重连地图";
        viewport?.dispose();
        locations?.dispose();
        map = viewport = locations = null;
        mapSurface.replaceChildren();
        inlineTools.useScene(null, null);
        syncBasemapControls();
        pageRoot.dataset.basemap = "unavailable";
        venuePreview.hidden = false;
        venueGuide.setStatus(reason, { setup });
        setPopup("tools", false);
        syncVenueGuide();
      } finally {
        retryMap.disabled = false;
      }
    }
    $("#map-city").addEventListener("change", () => {
      syncCityLabel();
      resetSpatial();
      applyFilters();
      if (!popup.filters.panel.hidden && popup.filters.trigger === cityButton)
        setPopup("filters", false, true);
    });
    $("#map-status-filter").addEventListener("change", applyFilters);
    $("#map-query").addEventListener("input", () => {
      $("#map-reset-query").hidden = !$("#map-query").value;
      if ($("#map-query").value || !searchQuery) return;
      searchQuery = "";
      if (placeCategory === "search") layerState("directory");
      applyFilters();
    });
    $("#map-type").addEventListener("change", applyFilters);
    for (const field of [startDate, endDate]) field.addEventListener("change", () => {
      setFilterDates(startDate.value, field === startDate ? "" : endDate.value);
      applyFilters();
    });
    $("#map-verified-only").addEventListener("change", applyFilters);
    $("#map-filter-chips").onclick = (event) => {
      const button = event.target.closest("[data-map-clear]");
      if (!button) return;
      const index = [...event.currentTarget.children].indexOf(button);
      const { mapClear } = button.dataset;
      if (mapClear === "work") workFilter.set("all");
      else if (mapClear === "month") scopeMonth = monthBy = "";
      else if (mapClear === "origin") scopeOrigin = "";
      else if (mapClear === "verified") $("#map-verified-only").checked = false;
      else if (mapClear === "date") setFilterDates();
      else $(mapClear === "type" ? "#map-type" : "#map-status-filter").value = "all";
      applyFilters();
      const next = event.currentTarget.children;
      (next[Math.min(index, next.length - 1)] || popup.filters.button).focus({ preventScroll: true });
    };
    function resetFilters() {
      $("#map-query").value = "";
      searchQuery = "";
      if (!placeCategory || isPlaceDirectory()) workFilter.set("all");
      if (!placeCategory || isPlaceDirectory()) {
        scopeMonth = monthBy = "";
        scopeOrigin = "";
        $("#map-type").value = "all";
        setFilterDates();
        $("#map-status-filter").value = "all";
        $("#map-verified-only").checked = false;
      }
      resetSpatial();
      placeOrigin = null;
      applyFilters();
    }
    function retainLinkedRecord(record) {
      const previous = window.RoamEventCatalog.find(catalogEvents, record.id);
      if (previous !== record) catalogEvents = previous
        ? catalogEvents.map(item => item === previous ? record : item) : [...catalogEvents, record];
    }
    function applyFilterAddress(params, calendarRecord, lookup) {
      const catalog = stateCatalog();
      if (calendarRecord?.city) catalog.cities.push(calendarRecord.city);
      const pinnedWork = workPins.find(params.get("work"));
      if (pinnedWork) catalog.works.push(pinnedWork.id);
      const state = urlState.parse(params, catalog);
      scopeMonth = state.month;
      monthBy = state.monthBy;
      scopeOrigin = state.origin;
      ensureCityOption(state.city || "all");
      workFilter.set(state.work || "all");
      $("#map-status-filter").value = state.status;
      const type = $("#map-type");
      if (![...type.options].some((option) => option.value === state.type)) type.add(new Option(state.type));
      type.value = state.type;
      setFilterDates(state.date, state.endDate);
      $("#map-verified-only").checked = state.verified;
      $("#map-query").value = searchQuery = state.q;
      if (lookup?.reply && lookup.term === activityLookupTerm()) {
        clearPreviousActivityLookup();
        if (!activityNoticeRequest) acceptActivityLookup(lookup.term, lookup.reply, { refreshView: false });
      }
      if (calendarRecord) {
        clearPreviousActivityLookup();
        const carried = window.RoamActivityLookup.handoff(state.q);
        if (carried && !activityNoticeRequest) acceptActivityLookup(activityLookupTerm(), carried.response, { refreshView: false });
        retainLinkedRecord(calendarRecord);
      }
      const layer = satellite ? null : state.layer;
      if (layer !== placeCategory) switchLayer(layer, !calendarRecord);
      else {
        resetSpatial();
        placeOrigin = null;
        applyFilters();
      }
    }
    const stopFavoriteFilters = window.RoamMapFilterFavorites.mount($("#map-filter-favorites"), {
      snapshot() {
        const hash = urlState.format({ ...currentFilters(), layer: placeCategory, trip: false }, stateCatalog());
        return hash.split("?")[1] || "";
      },
      apply:applyFilterAddress,
    });
    $("#map-reset").addEventListener("click", resetFilters);
    $("#map-clear-filters").onclick = () => {
      resetFilters();
      popup.filters.button.focus({ preventScroll: true });
    };
    function updateCatalogOptions() {
      const citySelect = $("#map-city"),
        typeSelect = $("#map-type");
      const cityNames = new Set(
        [...citySelect.options].map((option) => option.value),
      );
      const types = new Set(
        [...typeSelect.options].map((option) => option.value),
      );
      for (const event of catalogEvents) {
        if (!cityNames.has(event.city)) {
          citySelect.add(new Option(event.city, event.city));
          cityNames.add(event.city);
        }
        if (!types.has(event.type)) {
          typeSelect.add(new Option(event.type, event.type));
          types.add(event.type);
        }
      }
      $("#map-catalog-count").textContent =
        `${catalogEvents.length} 条活动 · ${new Set(catalogEvents.map((event) => event.city)).size} 座城市`;
      citySearch?.sync();
    }
    function syncSavedActivitySnapshots(updated) {
      if (topic) return;
      const ids = A.read("events", []),
        raw = A.read("map-event-records", []),
        stored = Array.isArray(raw) ? raw : [],
        favorites = new Set(Array.isArray(ids) ? ids : []);
      const inPlan = (id) => favorites.has(id) || dayPlan.contains(id);
      const previous = new Set(window.RoamEventCatalog.restore([], stored)
        .flatMap(event => [event.id, event.venueSchedule?.id]));
      const current = new Map();
      for (const event of updated) {
        if (!event.live) continue;
        current.set(event.id, event);
        if (event.venueSchedule?.id) current.set(event.venueSchedule.id, event);
      }
      // 内容未变时保留原对象，抓取时间变化不触发重复写入。
      const next = stored
        .filter(record => record && inPlan(record.id) && previous.has(record.id))
        .map((record) => {
          const latest = current.get(record.id);
          if (!latest) return record;
          const snapshot = latest.id === record.id ? latest : { ...latest, id: record.id };
          return eventContent(snapshot) === eventContent(record) ? record : snapshot;
        });
      const present = new Set(next.map((event) => event.id));
      favorites.forEach((id) => {
        if (present.has(id)) return;
        const latest = current.get(id);
        if (latest) next.push(latest.id === id ? latest : { ...latest, id });
      });
      const snapshots = next.slice(0, 100);
      if (JSON.stringify(snapshots) !== JSON.stringify(stored))
        A.save("map-event-records", snapshots);
    }
    async function restoreLinkedActivity() {
      if (!pendingInitialId) return false;
      const requested = window.RoamEventCatalog.find(catalogEvents, pendingInitialId);
      if (!requested) return false;
      initial = requested;
      initialSelectionPending = !map;
      pendingInitialId = null;
      if (!incoming.city) ensureCityOption(requested.city);
      if (!incoming.work) workFilter.set(requested.work);
      await filter({ requestedEvent: requested.id });
      return true;
    }
    function applyActivityCatalog(updated) {
      syncSavedActivitySnapshots(updated);
      // Timestamps can change without changing any route or label.
      const signature = updated.map(eventContent).join("\n");
      if (signature === activitySignature) {
        catalogEvents = updated;
        return false;
      }
      activitySignature = signature;
      const previousTrip = savedTrip().map(eventContent).join("\n");
      catalogEvents = updated;
      const saved = savedTrip();
      if (saved.map(eventContent).join("\n") !== previousTrip) renderItinerary(saved);
      else if (currentFilters().trip) {
        dayPlan.refresh();
        syncTripExport(saved);
      }
      if (routeFromTools && quickPreview) refreshQuickPreview();
      else if (currentFilters().trip) dayPlan.preview();
      updateCatalogOptions();
      return true;
    }
    async function refreshActivities(force = false, supplied) {
      const snapshot = supplied || await A.loadActivities(force);
      if (!alive) return;
      citySearch?.observe(snapshot);
      renderVerificationStatus(snapshot);
      catalogBase = window.RoamEventCatalog.fromSnapshot(
        savedPlaces.eventRecords(),
        snapshot,
      );
      inlineTools.syncActivities(catalogBase, snapshot);
      const updated = window.RoamEventCatalog.merge(catalogBase, activityNotices?.response?.items, activityNotices?.response?.schedules);
      pageRoot.dataset.activityStatus = snapshot.error ? "cached" : "ready";
      $("#map-catalog-count").title =
        snapshot.error || "近期票务活动与核实的历史活动；场馆信息见各条来源。";
      if (!applyActivityCatalog(updated)) {
        if (selected && !selected.place && !detailPanel.hidden) {
          const active = window.RoamEventCatalog.find(updated, selected.id);
          if (active) refreshOpenEvent(active);
        }
        return snapshot;
      }
      if (!await restoreLinkedActivity() && !placeCategory) {
        const focused = pageRoot.contains(document.activeElement)
          ? document.activeElement.id
          : null;
        await filter({ preserveView: true });
        if (alive && focused && document.activeElement === document.body)
          pageRoot
            .querySelector("#" + CSS.escape(focused))
            ?.focus({ preventScroll: true });
      }
      if (!alive) return;
      if (isPlaceDirectory()) {
        placeGeneration++;
        directoryPlaces(placePage, true);
      }
      return snapshot;
    }
    function renderVerificationStatus(snapshot) {
      const data = snapshot.verification;
      const target = $("#map-verification-summary");
      if (!Number.isFinite(data?.total) || !Number.isFinite(data.verified)) {
        target.textContent = snapshot.error ? "暂时连不上票务服务，可稍后点「更新」重试。" : "正在读取票务…";
        target.removeAttribute("title");
        return;
      }
      const checked = Math.max(0, data.verified - (data.stale || 0));
      const stamp = Date.parse(data.latestListAt);
      const status = snapshot.error ? "暂时连不上，显示上次结果"
        : snapshot.refreshing ? "正在更新"
        : snapshot.lastError || snapshot.status === "unavailable" ? "部分票务暂时无法更新" : "";
      const verification = checked ? `近 24 小时已核对 ${checked} 场` : data.stale ? "详情待复查" : "详情待核对";
      const message = [data.total ? `会员购票务 ${data.total} 场` : "暂无近期票务", data.total && verification,
        Number.isFinite(stamp) && `上次查询 ${verificationClock.format(stamp)}`, status].filter(Boolean).join(" · ");
      if (target.textContent !== message) target.textContent = message;
      target.title = "票务按城市分批查询，时间为最近一次成功读取列表的时间。";
    }
    function syncDateExplorerVisibility() {
      dateExplorer.visible(!satellite && !placeCategory && !boundsOnly && !(nearPoint && +$("#map-radius").value));
    }
    function applySpatial() {
      syncDateExplorerVisibility();
      if (!map) return;
      const radius = +$("#map-radius").value,
        spatial = Boolean(boundsOnly || (radius && nearPoint));
      pageRoot.toggleAttribute("data-map-spatial", spatial);
      if (circle && (!radius || !nearPoint || circle.getRadius() !== radius || !circle.getCenter().equals(nearPoint))) {
        map.removeOverlay(circle);
        circle = null;
      }
      if (!circle && nearPoint && radius) {
        circle = new BMap.Circle(nearPoint, radius, {
          strokeColor: "#c94527",
          strokeWeight: 2,
          fillColor: "#c94527",
          fillOpacity: 0.07,
        });
        addActivityOverlay(circle);
      }
      const shown = new Set();
      const bounds = boundsOnly ? map.getBounds() : null;
      markers.forEach((marker, id) => {
        const p = marker.getPosition(),
          show =
            (!bounds || bounds.containsPoint(p)) &&
            (!radius || !nearPoint || map.getDistance(nearPoint, p) <= radius);
        marker[show ? "show" : "hide"]();
        if (show) {
          const group = !placeCategory && eventGroups.get(id);
          if (group) group.events.forEach((event) => shown.add(event.id));
          else shown.add(id);
        }
      });
      if (spatial
        ? spatialIds && shown.size === spatialIds.size && [...shown].every(id => spatialIds.has(id))
        : spatialIds === null) return;
      spatialIds = spatial ? shown : null;
      paintResults(true);
    }
    $("#map-bounds").addEventListener("click", (e) => {
      boundsOnly = !boundsOnly;
      e.currentTarget.setAttribute("aria-pressed", String(boundsOnly));
      applySpatial();
    });
    $("#map-radius").addEventListener("change", () => {
      if (!nearPoint) message("点击地图选择周边查询的中心点。");
      applySpatial();
    });
    function savedTrip() {
      return tripIds().map(lookupTrip).filter(Boolean);
    }
    async function tripPoints(trip, { signal, progress, limit = 6, minimum = 2, allowMissing = false, includeLocal = false } = {}) {
      if (trip.length < minimum || trip.length > limit)
        throw new Error(`请选择 ${minimum} 至 ${limit} 个地点`);
      const cities = new Set(trip.map(({ city }) => city).filter(Boolean));
      if (
        cities.size > 1 ||
        trip.some((stop) => stop.local ? !includeLocal : !publicRouteStop(stop))
      )
        throw new Error("请选同一座国内城市的地点");
      let complete = 0;
      const points = await Promise.all(trip.map(async (stop) => {
        try { return eventGroups.get(stop.id)?.point || await resolvePoint(stop); }
        catch (error) { if (!allowMissing) throw error; return null; }
        finally { if (!signal?.aborted) progress?.(++complete, trip.length); }
      }));
      signal?.throwIfAborted();
      if (!allowMissing && points.some((p) => !p))
        throw new Error("部分场馆暂未定位，请稍后重试。");
      return { trip, points };
    }
    function pointDistances(points) {
      const distances = points.map(() => points.map(() => 0));
      for (let i = 1; i < points.length; i++) {
        for (let j = 0; j < i; j++) {
          distances[i][j] = distances[j][i] = map && points[i] && points[j] ? map.getDistance(points[i], points[j]) : null;
        }
      }
      return distances;
    }
    async function measureLegs(edges, plan, signal, progress) {
      const pending = [...edges], legs = new Map();
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(3, edges.size) }, async () => {
        while (alive && !signal.aborted && next < pending.length) {
          const [key, [from, to]] = pending[next++];
          legs.set(key, await roadLeg(plan.mode, from, to, plan.city, signal));
          if (!signal.aborted) progress(legs.size, edges.size);
        }
      }));
      return legs;
    }
    async function compareRoutes(stops, plan, { signal, progress }) {
      if (!map) await mapReady;
      signal.throwIfAborted();
      if (!map) throw new Error("地图暂未连上，可以按所选顺序保存");
      const anchors = Trip.routeAnchors(plan);
      if (plan.startId && !anchors.start || plan.returnId && !anchors.end)
        throw new Error("出发点或返回地点待核对，可以保留原顺序");
      const records = Trip.routeRecords(stops, plan);
      const { points } = await tripPoints(records, { signal, limit: 9 });
      const distances = pointDistances(points), orders = Trip.candidates(distances, stops, plan);
      const positioned = records.map((record, index) => ({ record, point: points[index] }));
      const edges = new Map();
      const recordIndex = new Map(records.map(({ id }, index) => [id, index]));
      const indexes = orders.map((order) => Trip.dayRouteStops(order.map((index) => stops[index]), plan.lodging,
        plan.roundTrip, anchors).map(({ id }) => recordIndex.get(id)));
      for (const route of indexes) for (let i = 1; i < route.length; i++) {
        edges.set(`${route[i - 1]}:${route[i]}`, [positioned[route[i - 1]], positioned[route[i]]]);
      }
      const legs = await measureLegs(edges, plan, signal, progress);
      signal.throwIfAborted();
      const options = orders.map((order, offset) => {
        const route = indexes[offset];
        const parts = route.slice(1).map((index, i) => legs.get(`${route[i]}:${index}`));
        if (parts.some((leg) => !Number.isFinite(leg?.minutes))) return null;
        const schedule = Trip.timeline({ ...plan, lodging: plan.lodging?.id,
          startId: anchors.start?.id, returnId: anchors.end?.id }, route.map((index) => records[index]), parts);
        return { order, parts, ...routeSummary(parts), warnings: schedule.rows.filter((row) => row.warning).length,
          over: schedule.over, seconds: parts.reduce((total, leg) => total + leg.seconds, 0) };
      });
      const complete = options.filter(Boolean);
      complete.sort((a, b) => a.warnings - b.warnings || a.over - b.over || a.seconds - b.seconds);
      return { best: complete[0] || null, original: options[0], compared: complete.length, distances };
    }
    function findRoute(mode, start, end, city, signal) {
      return new Promise((resolve, reject) => {
        let service,
          finished = false;
        const finish = (error, plan = null) => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          signal?.removeEventListener("abort", cancel);
          if (error) reject(error);
          else resolve(plan);
        };
        const timeout = setTimeout(
          () => finish(new Error("路线连接超时，请重试。")),
          15000,
        );
        const cancel = () => finish(signal.reason || new Error("路线已取消"));
        if (signal?.aborted) return cancel();
        signal?.addEventListener("abort", cancel, { once: true });
        const options = {
          onSearchComplete(results) {
            if (finished) return;
            if (!alive) return finish(null);
            let plan;
            try {
              if (service.getStatus() === 0 && results?.getNumPlans?.() > 0) plan = results.getPlan?.(0);
            } catch (error) {
              return finish(error);
            }
            if (!plan) return finish(new Error("未找到可用路线，可切换出行方式重试。"));
            finish(null, plan);
          },
        };
        try {
          const Route = mode === "transit" ? BMap.TransitRoute : mode === "walk" ? BMap.WalkingRoute : BMap.DrivingRoute;
          service = new Route(city || map, options);
          service.search(start, end);
        } catch (error) {
          finish(error);
        }
      });
    }
    async function roadLeg(mode, start, end, city, signal) {
      if (!start.point || !end.point) return null;
      if (start.record.local || end.record.local) return null;
      if (map.getDistance(start.point, end.point) < 20) return { meters: 0, seconds: 0, minutes: 0, paths: [], lines: [] };
      const key = [city, mode, start.point.lng, start.point.lat, end.point.lng, end.point.lat].join("/");
      const cached = roadCache.get(key);
      if (cached && Date.now() - cached.at < 180000) return cached.leg;
      try {
        const plan = await findRoute(mode, start.point, end.point, city, signal);
        if (!plan) return null;
        const {paths, meters, seconds} = window.RoamMobilityRoads.geometry(plan, mode === "transit");
        const lines = [];
        if (mode === "transit") for (let i = 0; i < (plan.getNumLines?.() || 0); i++) {
          const line = plan.getLine(i);
          const board = line?.getGetOnStop?.()?.title, exit = line?.getGetOffStop?.()?.title;
          const name = line?.title;
          if (name) lines.push([name, board && exit ? board + " → " + exit : ""].filter(Boolean).join(" · "));
        }
        const access = window.RoamMobilityRoads.routeAccess(paths, start.point, end.point, (a, b) => map.getDistance(a, b));
        const leg = { paths, lines, meters, seconds, access, minutes: Number.isFinite(seconds) ? Math.ceil(seconds / 60) : null };
        if (roadCache.size >= 64) roadCache.delete(roadCache.keys().next().value);
        roadCache.set(key, { at: Date.now(), leg });
        return leg;
      } catch {
        return null;
      }
    }
    async function previewQuickRoute(stops) {
      if (!map) {
        quickStatus.textContent = "地图连上后就可以查路线";
        return;
      }
      clearRoutes(true);
      quickPreview = stops;
      const request = routeRequest = new AbortController();
      const { signal } = request, viewIntent = interactionRevision;
      const active = () => alive && routeRequest === request && !signal.aborted;
      const mode = Trip.mode(quickMode.value);
      const city = stops.find(stop => stop.city)?.city;
      quickSaved.disabled = quickSubmit.disabled = true;
      try {
        showItineraryProgress("正在定位这几站", 0);
        const { points } = await tripPoints(stops, { signal, allowMissing: true, includeLocal: true, limit: 6,
          progress(done, total) { if (active()) showItineraryProgress("正在定位这几站", done / total * 35); } });
        if (!active()) return;
        const ordered = stops.map((record, index) => ({ record, point: points[index] }));
        const located = ordered.filter(({ point }) => point);
        if (!located.length) {
          quickStatus.textContent = "这些地点暂时还没定位，可以换一站查";
          return;
        }
        const color = "#a3402c";
        const positions = new Map(stops.map(({ id }, index) => [id, index + 1]));
        for (const group of venueRules.group(located.map(({ record: event, point }) => ({ event, point })))) {
          addItineraryOverlay(routeLabel(group.point, group.events.map(({ id }) => positions.get(id)).join(" / "), color));
        }
        dayRoutePoints = located.map(fitRoutePoint);
        syncFitLabel();
        const fit = () => {
          if (!inlineTools.atlasOpen() && viewIntent === interactionRevision) viewport.fit(dayRoutePoints, [45, 50, 52, 48]);
        };
        fit();
        const edges = new Map(ordered.slice(1).map((to, index) => [index, [ordered[index], to]]));
        showItineraryProgress("正在核对道路和用时", 35);
        const roadSignal = AbortSignal.any([signal, AbortSignal.timeout(24000)]);
        const measured = await measureLegs(edges, { mode, city }, roadSignal, (done, total) => {
          if (active()) showItineraryProgress("正在核对道路和用时", 35 + 63 * done / total);
        });
        if (!active()) return;
        const segments = ordered.slice(1).map((_, index) => measured.get(index));
        const result = paintItinerarySegments({ day: { mode }, color, ordered, segments }, false);
        dayRoutePoints.push(...roadBounds(segments));
        fit();
        renderRouteSegments(result.descriptions, true);
        await routeProgress.set(100);
        if (!active()) return;
        const notices = [result.roadLegs ? `${result.dashedLegs || located.length < stops.length ? "已查到的" : ""}${Trip.modes[mode]}约 ${(result.distance / 1000).toFixed(1)} 公里 · ${routeDuration(result.duration)}`
          : result.descriptions.every(({ caption }) => caption === "同一地点") ? "这些停靠点在同一处" : "已在地图标出停靠点"];
        if (result.dashedLegs) notices.push("虚线表示停靠顺序");
        if (located.length < stops.length) notices.push(`${stops.length - located.length} 站待定位`);
        quickStatus.textContent = notices.join(" · ");
        const again = (next) => { quickMode.value = next; void previewQuickRoute(stops); };
        routeGuidance(mode, result.distance, result.duration, again);
      } catch (e) {
        if (active()) quickStatus.textContent = e.message || "路线暂时没查到，请重试";
      } finally {
        if (active()) {
          routeMeter.hidden = true;
          routeRequest = null;
          quickSaved.disabled = false;
          quickSubmit.disabled = !quickTo.value;
        }
      }
    }
    function refreshQuickPreview() {
      const latest = quickPreview.map(stop => stop.place ? stop : lookupTrip(stop.id));
      const missing = latest.findIndex(stop => !quickRouteStop(stop));
      if (missing !== -1) {
        const changed = latest[missing] && Calendar.eventChange(latest[missing]);
        dayPlan.preview(true);
        quickStatus.textContent = changed
          ? `临时路线中有场次${changed}，请重新选地点`
          : "有一站的资料暂不可用，请重新选地点";
      } else if (latest.some((stop, index) => eventContent(stop) !== eventContent(quickPreview[index]))) {
        void previewQuickRoute(latest);
      }
    }
    function showItineraryProgress(caption, percent) {
      const summary = routeFromTools ? quickStatus : $("#trip-summary");
      if (summary.textContent !== caption) summary.textContent = caption;
      routeMeter.hidden = false;
      routeProgress.set(percent);
    }
    function routeDuration(seconds) {
      const minutes = Math.ceil(seconds / 60);
      const hours = Math.floor(minutes / 60);
      const remainder = minutes % 60;
      return hours ? `${hours} 小时${remainder ? ` ${remainder} 分钟` : ""}` : `${minutes} 分钟`;
    }
    function routeSummary(legs) {
      const meters = legs.map((leg) => leg?.meters).filter(Number.isFinite);
      const seconds = legs.map((leg) => leg?.seconds).filter(Number.isFinite);
      return {
        distance: meters.length ? `${(meters.reduce((sum, value) => sum + value, 0) / 1000).toFixed(1)} 公里` : "",
        duration: seconds.length ? routeDuration(seconds.reduce((sum, value) => sum + value, 0)) : "",
      };
    }
    function renderDayTimeline(day, stops, segments) {
      const schedule = Trip.timeline(day, stops, segments);
      const focusedStop = document.activeElement?.closest("[data-day-stop]")?.dataset.dayStop;
      $("summary", tripTimeline).textContent = schedule.end === null ? "当天时间表 · 待核对"
        : `当天时间表 · 预计 ${Trip.clock(schedule.end)} 结束`;
      $("ol", tripTimeline).innerHTML = schedule.rows.map(({ record, time, end, role, stay, warning, travel, appointment, visitNote }) => `<li>
        <span class="trip-timeline-time"><span>${Trip.clock(time)}</span>${end !== null && time !== end ? `–<span>${Trip.clock(end)}</span>` : ""}</span>
        <div>${record ? `<button class="trip-timeline-stop" type="button" data-timeline-stop="${esc(record.id)}" aria-pressed="false"
          aria-label="${map ? "定位" : "查看"} ${esc(record.title || record.venue)}"><strong>${esc([role, record.title || record.venue].filter(Boolean).join(" · "))}</strong>${A.icon(map ? "map" : "right")}</button>`
          : `<strong>${esc(role)}</strong>`}
          ${appointment || visitNote ? `<small>${esc(appointment || visitNote)}</small>` : ""}
          ${travel?.seconds > 0 ? `<small class="trip-timeline-transfer">上段${Trip.modes[day.mode]} ${routeDuration(travel.seconds)}</small>` : ""}
          ${warning ? `<small class="trip-day-warning">${esc(warning)}</small>` : stay ? `<small>停留 ${routeDuration(stay * 60)}</small>` : ""}</div>
      </li>`).join("");
      const note = schedule.over ? `比希望结束时间晚 ${routeDuration(schedule.over * 60)}，可调整停留、出行方式或日期。`
        : schedule.end === null ? "有路段尚未取得用时，后续时段暂待核对。"
          : stops.length < 2 ? "可在当天设置中调整出发时间，在停靠点中调整停留时长。" : "交通用时由百度地图估算，停留可调整。";
      $(".trip-timeline-note", tripTimeline).textContent =
        (day.overnight ? `希望 ${Trip.clock(schedule.target)} 结束。` : "") + note;
      tripTimeline.hidden = false;
      if (tripTimeline.dataset.day !== day.id) tripTimeline.open = true;
      tripTimeline.dataset.day = day.id;
      tripContent.dataset.timeline = "ready";
      if (focusedStop && !$("#trip-days").hasAttribute("data-editing-day")) {
        const target = tripTimeline.open && $(`[data-timeline-stop="${CSS.escape(focusedStop)}"]`, tripTimeline);
        (target || $("summary", tripTimeline)).focus({ preventScroll: true });
      }
    }
    tripTimeline.onclick = async (event) => {
      const button = event.target.closest("[data-timeline-stop]");
      if (!button) return;
      const record = lookupTrip(button.dataset.timelineStop);
      if (!record) return;
      if (!map) return selectResult(record);
      timelineLocate?.abort();
      const controller = new AbortController();
      timelineLocate = controller;
      const located = await locateLanguagePlace(record, controller.signal).catch(() => false);
      if (timelineLocate !== controller) return;
      timelineLocate = null;
      if (!located) return A.toast("暂时无法定位这站，可核对场馆原页");
      dayPlan.highlightStop(record.id);
      for (const stop of tripTimeline.querySelectorAll("[data-timeline-stop]"))
        stop.setAttribute("aria-pressed", String(stop === button));
    };

    function openOverviewDay(id) {
      setTripMapOnly(false);
      dayPlan.selectDay(id);
      $(".map-trip-content", tripPanel).scrollTop = 0;
    }
    overviewPanel.onclick = (event) => {
      const button = event.target.closest("[data-overview-day]");
      if (button) openOverviewDay(button.dataset.overviewDay);
    };
    function renderOverview(routes) {
      const possibleLodging = routes[0].stops.find(({ id }) => id === routes[0].day.lodging);
      const sharedLodging = possibleLodging && routes.every(({ day, stops }) =>
        day.lodging === possibleLodging.id && stops.some(({ id }) => id === day.lodging));
      const shared = $(".trip-overview-lodging", overviewPanel);
      shared.hidden = !sharedLodging;
      shared.textContent = sharedLodging ? "全程住宿 · " + (possibleLodging.title || possibleLodging.venue) : "";
      const showYear = new Set(routes.map(({ day }) => day.date.slice(0, 4))).size > 1;
      $("ol", overviewPanel).innerHTML = routes.map(({ day, stops, index, color, issues }) => {
        const lodging = stops.find(({ id }) => id === day.lodging);
        const date = day.date.slice(showYear ? 0 : 5).replaceAll("-", "/");
        const places = stops.filter((_, index) => !Trip.routeRole(day, stops, index)).map((stop) => stop.title || stop.venue);
        const names = places.slice(0, 3).join(" → ") + (places.length > 3 ? ` 等 ${places.length} 站` : "");
        const departure = stops.find(({ id }) => id === day.startId);
        const returnPoint = stops.find(({ id }) => id === day.returnId);
        return `<li style="--day-arrival:${Math.min(index - 1, 5) * 36}ms"><button type="button" class="trip-overview-day" data-overview-day="${esc(day.id)}" style="--day-color:${color}">
          <span class="trip-overview-index" aria-hidden="true">${index}</span>
          <span class="trip-overview-copy">
            <strong><span class="sr-only">第 ${index} 天 · </span>${esc(date)}${day.city ? " · " + esc(day.city) : ""}</strong>
            ${departure ? `<small>从${esc(departure.venue || departure.title)}出发</small>` : ""}
            <span class="trip-overview-stops">${esc(names || (issues.length ? "停靠点待调整" : "还没有停靠点"))}</span>
            ${returnPoint && stops.length > 1 ? `<small>返回${esc(returnPoint.venue || returnPoint.title)}</small>` : ""}
            ${lodging && !sharedLodging ? `<span class="trip-overview-hotel">住宿 · ${esc(lodging.title || lodging.venue)}</span>` : ""}
            <small data-overview-distance hidden></small>
          </span>${A.icon("right")}
        </button></li>`;
      }).join("");
      overviewPanel.hidden = false;
    }

    function showOverviewTime(day, { roadLegs, distance, duration, dashedLegs, returnPending }) {
      const stats = $("[data-overview-day='" + CSS.escape(day.id) + "'] [data-overview-distance]", overviewPanel);
      stats.textContent = [
        roadLegs ? `${Trip.modes[day.mode]}约 ${(distance / 1000).toFixed(1)} 公里 · ${routeDuration(duration)}` : "",
        returnPending ? "返程道路待核对" : dashedLegs ? "部分道路待核对" : "",
      ].filter(Boolean).join(" · ");
      stats.hidden = !stats.textContent;
      if (!stats.hidden) window.RoamPageMotion?.text(stats);
    }

    function addItineraryOverlay(overlay) {
      addActivityOverlay(overlay);
      tripOverlays.push(overlay);
    }
    function routeLabel(point, text, color) {
      const label = new BMap.Label(text, { position: point, offset: new BMap.Size(-12, -32) });
      label.setStyle({ background: color, color: "#fff", border: "2px solid #fff", borderRadius: "12px", padding: "2px 6px", fontSize: "14px" });
      return label;
    }
    function routeAccessMarkers(legs) {
      const markers = [];
      for (const [key, leg] of legs) for (const { point } of leg?.access || []) {
        const nearby = markers.find(({ point: shown }) => map.getDistance(point, shown) <= 15);
        if (nearby) {
          if (!nearby.routes.has(key)) nearby.routes.set(key, point);
          continue;
        }
        const label = new BMap.Label('<span class="map-road-access-ring" aria-hidden="true"></span>', {
          position: point, offset: new BMap.Size(-5, -5),
        });
        label.setStyle({ background: "transparent", border: "none", padding: "0", lineHeight: "0", pointerEvents: "none" });
        markers.push({ label, point, routes: new Map([[key, point]]) });
      }
      return markers;
    }
    function addRouteLabel(point, text, color, choose) {
      const label = routeLabel(point, text, color);
      label.setStyle({ cursor: "pointer" });
      label.addEventListener("click", choose);
      addItineraryOverlay(label);
    }
    function showItineraryPoints(routes, located, points, overview) {
      if (!overview) {
        const { day, color } = routes[0];
        const groups = venueRules.group(located.map((event) => ({ event, point: points.get(event.id) })));
        for (const group of groups) {
          const names = group.events.map(({ id }) => id === day.startId ? "起点" : id === day.returnId ? "返程" :
            id === day.lodging ? "住宿" : day.stops.indexOf(id) + 1);
          addRouteLabel(group.point, names.join(" / "), color, () => {
            if (drawerMode !== "itinerary" || pageRoot.dataset.mobileView !== "trip") return;
            const id = group.events[0].id;
            dayPlan.highlightStop(id, !tripContent.dataset.timeline);
            const button = $("[data-timeline-stop='" + CSS.escape(id) + "']", tripTimeline);
            if (button && !tripTimeline.hidden) {
              tripTimeline.open = true;
              for (const row of $$("[data-timeline-stop]", tripTimeline))
                row.setAttribute("aria-pressed", String(row === button));
              button.scrollIntoView({ block: "nearest", inline: "nearest" });
            }
          });
        }
        return;
      }
      const anchors = new Map();
      for (const route of routes) {
        const stop = route.stops.find((item, index) => !Trip.routeRole(route.day, route.stops, index) && points.get(item.id))
          || route.stops.find((item) => points.get(item.id));
        if (!stop) continue;
        if (!anchors.has(stop.id)) anchors.set(stop.id, { event: stop, point: points.get(stop.id), routes: [] });
        anchors.get(stop.id).routes.push(route);
      }
      for (const group of venueRules.group([...anchors.values()])) {
        const days = group.events.flatMap(({ id }) => anchors.get(id).routes);
        const first = days[0];
        const number = days.length > 2 ? `${days.length} 天` : `第 ${days.map(({ index }) => index).join(" / ")} 天`;
        addRouteLabel(group.point, number, first.color, () => openOverviewDay(first.day.id));
      }
    }

    function paintItinerarySegments(route, overview) {
      const { day, color, ordered, segments } = route;
      let distance = 0, duration = 0, roadLegs = 0, dashedLegs = 0, failed = 0;
      let returnPending = false;
      const descriptions = segments.map((leg, index) => {
        const start = ordered[index], end = ordered[index + 1];
        const returning = index === segments.length - 1 && end.record.id === day.returnId;
        if (returning && !leg?.paths.length && leg?.meters !== 0) returnPending = true;
        let caption = "待定位", direction = "";
        if (start.point && end.point) {
          const crossCity = start.record.city && end.record.city && start.record.city !== end.record.city;
          if (crossCity) caption = "跨城路段待核对";
          else if (leg?.seconds === 0 && leg.meters === 0) caption = "同一地点";
          else {
            const verified = leg?.paths.length;
            const paths = verified ? leg.paths : returning ? [] : [[start.point, end.point]];
            for (const path of paths) {
              const line = new BMap.Polyline(path, { strokeColor: returning ? returnRouteColor : color,
                strokeWeight: verified ? returning || overview ? 4 : 6 : 3,
                strokeOpacity: verified ? .9 : .63, strokeStyle: verified ? "solid" : "dashed" });
              if (overview) line.addEventListener("click", () => openOverviewDay(day.id));
              addItineraryOverlay(line);
            }
            if (verified) {
              caption = "已绘制道路";
              direction = window.RoamMobilityRoads.directionLink(start, end, day.mode);
            } else {
              caption = start.record.local || end.record.local ? "本机标记 · 顺序连线" : "道路待核对";
            }
            if (!verified) {
              if (!returning) dashedLegs++;
              if (!start.record.local && !end.record.local) failed++;
            }
          }
          if (Number.isFinite(leg?.meters) && Number.isFinite(leg?.seconds) && leg.meters > 0) {
            distance += leg.meters;
            duration += leg.seconds;
            roadLegs++;
            caption = `${(leg.meters / 1000).toFixed(1)} 公里 · ${routeDuration(leg.seconds)}${leg.paths.length ? "" : " · 道路待核对"}`;
          }
        }
        return { from: start.record.venue || start.record.title, to: end.record.venue || end.record.title,
          caption: returning ? "返程 · " + caption : caption, lines: leg?.lines || [], direction,
          access: window.RoamMobilityRoads.accessNote(leg?.access) };
      });
      if (!overview) for (const { label } of routeAccessMarkers(segments.entries())) addItineraryOverlay(label);
      return { descriptions, distance, duration, roadLegs, dashedLegs, returnPending, failed };
    }

    function renderRouteSegments(descriptions, expanded = false) {
      if (!descriptions.length) return;
      $("ol", routeSegments).innerHTML = descriptions.map(({ from, to, caption, lines, direction, access }) =>
        `<li><span>${esc(from)} → ${esc(to)}${lines.length ? `<small class="trip-transit-lines">${esc(lines.join(" / "))}</small>` : ""}</span>
          ${access ? `<small class="map-road-access-note"><i class="map-road-access-ring" aria-hidden="true"></i>${esc(access)}</small>` : ""}
          <div class="trip-segment-actions"><small>${esc(caption)}</small>
            ${direction ? `<a href="${esc(direction)}" target="_blank" rel="noopener noreferrer" aria-label="在百度地图查看从${esc(from)}到${esc(to)}的路线">用百度地图走这段 ${A.icon("external")}</a>` : ""}</div></li>`).join("");
      routeSegments.hidden = false;
      routeSegments.open = expanded;
    }

    function fitRoutePoint({ record, point }) {
      return record.local ? new BMap.Point(Math.round(point.lng * 100) / 100, Math.round(point.lat * 100) / 100) : point;
    }

    function roadBounds(segments) {
      let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
      for (const leg of segments) for (const path of leg?.paths || []) {
        for (const { lng, lat } of path) {
          west = Math.min(west, lng);
          east = Math.max(east, lng);
          south = Math.min(south, lat);
          north = Math.max(north, lat);
        }
      }
      return Number.isFinite(west) ? [new BMap.Point(west, south), new BMap.Point(east, north)] : [];
    }

    const routeInputs = ({ day, stops, issues, color }) => [day, issues.length, color, stops.map(({
      id, title, type, category, venue, address, sourceLocation, start, end, startTime, endTime, venueSchedule,
    }) => [id, title, type, category, venue, address, sourceLocation, start, end, startTime, endTime, venueSchedule?.sessionTimes])];

    function itineraryRoadKey({ day, stops }) {
      const branches = branchIndex();
      const ordered = stops.map((stop) => {
        const source = pointSource(stop);
        return [stop.id, stop.city, stop.local, source.id, source.city, source.country, source.venue,
          source.address, source.place, source.lng, source.lat, source.sourceLocation,
          Boolean(source.announcementId), branches.has(source.id)];
      });
      return JSON.stringify([day.city, day.mode, ordered]);
    }

    async function drawItinerary(routes, { overview, force }) {
      if (!alive || pageRoot.dataset.mobileView !== "trip" || drawerMode !== "itinerary") return;
      if (routeFromTools && !force) return;
      const roadKeys = map ? new Map(routes.map((route) => [route.day.id, itineraryRoadKey(route)])) : null;
      const signature = roadKeys?.size
        ? JSON.stringify([overview, routes.map((route) => [routeInputs(route), roadKeys.get(route.day.id)])]) : "";
      if (signature && signature === itinerarySignature && !force) return;
      clearRoutes();
      itinerarySignature = signature;
      if (!routes.length) return;
      if (overview) renderOverview(routes);
      const status = $("#trip-summary"), first = routes[0];
      const distinct = [...new Map(routes.flatMap(({ stops }) => stops.map((record) => [record.id, record]))).values()];
      if (!distinct.length) {
        status.textContent = routes.some(({ issues }) => issues.length) ? "请核对需要调整的停靠点" : "";
        return;
      }
      if (!map) {
        routes.forEach(({ day }) => reviewedItineraries.delete(day.id));
        status.textContent = "已保留停靠顺序，连上地图后可核对路段用时。";
        const cities = new Set(routes.map(({ day }) => day.city).filter(Boolean));
        venueGuide.showDays({
          city: cities.size === 1 ? [...cities][0] : "我的行程",
          days: routes.map(({ day, stops, issues }) => ({
            date: day.date, label: day.date.replaceAll("-", "/"),
            names: stops.map(stop => stop.title || stop.venue),
            ending: issues.length ? "待调整" : !stops.length ? "待安排" :
              stops.length > 1 ? "交通用时待核对" : "",
          })),
          select: overview ? index => openOverviewDay(routes[index].day.id) : null,
        }, true);
        if (!overview) renderDayTimeline(first.day, first.stops, []);
        return;
      }
      clearLanguageMarker();
      const token = routeGeneration;
      const intent = interactionRevision;
      const request = new AbortController();
      routeRequest = request;
      const stillHere = () => alive && routeGeneration === token && !request.signal.aborted;
      async function run(items, task, active = stillHere) {
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(3, items.length) }, async () => {
          while (active() && next < items.length) await task(items[next++]);
        }));
      }
      let locatedCount = 0;
      const points = new Map();
      showItineraryProgress("正在定位停靠点", 0);
      await run(distinct, async (record) => {
        const point = await resolvePoint(record).catch(() => null);
        if (!stillHere()) return;
        points.set(record.id, point);
        showItineraryProgress("正在定位停靠点", ++locatedCount / distinct.length * 40);
      });
      if (!stillHere()) return;
      const located = distinct.filter(({ id }) => points.get(id));
      const retry = $("#trip-route-retry");
      const missed = distinct.filter(({ id }) => !points.get(id));
      const retryPoint = missed.some((stop) => stop.place || !stop.country || stop.country === "中国");
      if (!located.length) {
        routes.forEach(({ day }) => reviewedItineraries.delete(day.id));
        routeRequest = null;
        routeMeter.hidden = true;
        retry.hidden = !retryPoint;
        status.textContent = "地点暂未定位，可核对活动或场馆原页";
        if (!overview) renderDayTimeline(first.day, first.stops, []);
        return;
      }
      showItineraryPoints(routes, located, points, overview);
      dayRoutePoints = located.map(record => fitRoutePoint({ record, point: points.get(record.id) }));
      syncFitLabel();
      if (intent === interactionRevision) viewport.fit(dayRoutePoints, [35, 40, 38, 40]);
      const prepared = routes.map((route) => ({
        ...route, ordered: route.stops.map((record) => ({ record, point: points.get(record.id) })),
        segments: Array(Math.max(0, route.stops.length - 1)).fill(null),
        pending: Math.max(0, route.stops.length - 1),
      }));
      const painted = new Map();
      const paint = (route) => {
        const summary = paintItinerarySegments(route, overview);
        const { distance, duration, roadLegs, dashedLegs, returnPending } = summary;
        const legs = route.segments.map((leg) => leg && {
          minutes: leg.minutes, seconds: leg.seconds, access: window.RoamMobilityRoads.accessNote(leg.access),
        });
        reviewedItineraries.set(route.day.id, {
          key: roadKeys.get(route.day.id), legs, distance, duration, roadLegs, dashedLegs, returnPending,
          at: Date.now(), points: route.ordered.map(stop => stop.point), segments: route.segments,
        });
        if (overview) showOverviewTime(route.day, summary);
        painted.set(route.day.id, summary);
        return summary;
      };
      const tasks = prepared.flatMap((route) => route.segments.map((_, index) => ({ route, index })));
      const roadSignal = AbortSignal.any([request.signal, AbortSignal.timeout(24000)]);
      const caption = overview ? "正在绘制全程路线" : "正在绘制当天路线";
      if (tasks.length) showItineraryProgress(caption, 40);
      let done = 0;
      await run(tasks, async ({ route, index }) => {
        const from = route.ordered[index], to = route.ordered[index + 1];
        const crossCity = from.record.city && to.record.city && from.record.city !== to.record.city;
        if (!crossCity) route.segments[index] = await roadLeg(route.day.mode, from, to, route.day.city, roadSignal);
        if (!stillHere()) return;
        if (--route.pending === 0 && overview) paint(route);
        showItineraryProgress(caption, 40 + 58 * ++done / tasks.length);
      }, () => stillHere() && !roadSignal.aborted);
      if (!stillHere()) return;
      const summaries = prepared.map((route) => painted.get(route.day.id) || paint(route));
      const bounds = roadBounds(prepared.flatMap(({ segments }) => segments));
      if (bounds.length) {
        dayRoutePoints.push(...bounds);
        if (intent === interactionRevision) viewport.fit(dayRoutePoints, [45, 50, 52, 48]);
      }
      await routeProgress.set(100);
      if (!stillHere()) return;
      routeMeter.hidden = true;
      retry.hidden = !(retryPoint || summaries.some(({ failed }) => failed));
      routeRequest = null;
      const notices = [];
      if (overview) {
        notices.push(`全程 ${routes.length} 天 · ${located.length} 处已定位`);
      } else {
        const { day, stops } = first;
        const { distance, duration, roadLegs, dashedLegs, returnPending, descriptions } = summaries[0];
        if (roadLegs) {
          const mode = Trip.modes[day.mode], scope = dashedLegs || returnPending || missed.length ? `已查到的${mode}路段`
            : day.returnId ? `${mode}（含返程）` : mode;
          notices.push(`${scope}约 ${(distance / 1000).toFixed(1)} 公里，预计 ${routeDuration(duration)}`);
        } else notices.push(`已标出 ${located.length} 处地点`);
        const replan = (mode) => dayPlan.setMode(mode, "#trip-day-settings-toggle");
        routeGuidance(day.mode, distance, duration, replan);
        renderDayTimeline(day, stops, prepared[0].segments);
        renderRouteSegments(descriptions);
      }
      if (summaries.some(({ dashedLegs }) => dashedLegs)) notices.push("虚线仅表示先后顺序");
      if (summaries.some(({ returnPending }) => returnPending)) notices.push("返程道路待核对");
      if (missed.length) notices.push(`${missed.length} 处暂未定位`);
      const adjustments = routes.reduce((sum, route) => sum + route.issues.length, 0);
      if (adjustments) notices.push(`${adjustments} 站待调整`);
      status.textContent = notices.join(" · ");
    }
    $("#trip-route-retry").onclick = () => dayPlan.preview(true);
    $("#trip-route-return").onclick = () => {
      $(".map-trip-library", tripContent).open = false;
      dayPlan.preview(true);
      $(".map-trip-content", tripPanel).scrollTop = 0;
      ($("#trip-day-select") || $("#trip-day-new"))?.focus({ preventScroll: true });
    };
    quickSaved.onclick = () => {
      void previewQuickRoute(savedTrip().filter(quickRouteStop));
      quickStatus.scrollIntoView({ block: "nearest", behavior: A.motion.matches ? "instant" : "smooth" });
    };
    quickCompare.onclick = () => {
      openDrawer("assistant");
      arrangeAssistantStops();
    };
    quickMode.onchange = () => { if (quickPreview) void previewQuickRoute(quickPreview); };
    function endQuickPreview() {
      if (routeFromTools) dayPlan.preview(true);
    }
    quickFrom.onchange = () => { quickDestinations(); endQuickPreview(); };
    quickTo.onchange = endQuickPreview;
    function syncTripExport(saved = savedTrip()) {
      const routes = dayPlan.plannedRoutes();
      const days = new Set(routes.filter(({ stops }) => stops.length).map(({ day }) => day.id));
      for (const id of reviewedItineraries.keys()) if (!days.has(id)) reviewedItineraries.delete(id);
      $("#trip-export").hidden = !saved.length && !routes.length;
    }
    function exportDaySchedule(route) {
      const { day, stops } = route;
      const checked = reviewedItineraries.get(day.id);
      const review = checked?.key === itineraryRoadKey(route) ? checked : null;
      const schedule = Trip.timeline(day, stops, review?.legs || []);
      const title = schedule.end === null ? "时间表（路段用时待核对）" : "时间表（预计 " + Trip.clock(schedule.end) + " 结束）";
      const rows = schedule.rows.map(({ record, time, end, role, appointment, visitNote, travel, warning }) => {
        const span = Trip.clock(time) + (end !== null && time !== end ? "–" + Trip.clock(end) : "");
        const stop = [role, record?.title || record?.venue].filter(Boolean).join(" · ");
        const details = [appointment || visitNote, travel?.seconds > 0 ? "上段" + Trip.modes[day.mode] + " " + routeDuration(travel.seconds) : "",
          travel?.access ? "上段" + travel.access : "", warning];
        return [span, stop, ...details].filter(Boolean).join(" · ");
      });
      const totals = [];
      if (review?.roadLegs) {
        const routeLabel = review.dashedLegs || review.returnPending ? `已查到的${Trip.modes[day.mode]}路段` :
          day.returnId ? "含返程 · " + Trip.modes[day.mode] : Trip.modes[day.mode];
        totals.push(`${routeLabel}约 ${(review.distance / 1000).toFixed(1)} 公里 · ${routeDuration(review.duration)}`);
      }
      if (review?.dashedLegs) totals.push("部分路段用时待核对");
      if (review?.returnPending) totals.push("返程道路待核对");
      const timing = [
        day.overnight ? `希望 ${Trip.clock(schedule.target)} 结束` : "",
        schedule.over ? `比希望结束时间晚 ${routeDuration(schedule.over * 60)}` : "",
      ].filter(Boolean);
      return [title, ...timing, ...rows, ...totals];
    }
    $("#trip-export").addEventListener("click", () => {
      const planned = new Set();
      const plannedPlaces = new Map();
      const row = (record, index, day, reason = "") => {
        if (!record) return [`${index + 1}. 地点资料待核对`];
        const date = !record.place && Calendar.validDate(record.start) && Calendar.validDate(record.end)
          ? A.dateLabel(record, { year: true }) : "";
        const label = date && reason ? (Calendar.eventChange(record) ? "原定 " : "档期 ") + date : date;
        const venue = [...new Set([record.city, record.venue, record.address].filter(Boolean))].join(" · ");
        const openings = reason ? [] : Calendar.sessionTimes(record, day).map(stamp => "开场 " + stamp.slice(0, 16));
        const sources = [...new Set([record.source, record.venueSchedule?.source])];
        return [`${index + 1}. ${record.title || record.venue}`,
          ...[reason, venue, label, ...openings, ...sources].filter(Boolean).map(line => "   " + line)];
      };
      const sections = dayPlan.plannedRoutes().map((route) => {
        const { day, stops, issues, index } = route;
        for (const { id } of [...stops, ...issues]) planned.add(id);
        for (const stop of stops) if (stop.place && !stop.local) plannedPlaces.set(stop.id, stop);
        const lines = [[`第 ${index} 天`, day.date, day.city, Trip.modes[day.mode]].filter(Boolean).join(" · ")];
        const places = [...new Map(stops.map((record) => [record.id, record])).values()];
        if (places.length) lines.push(...exportDaySchedule(route), "", "地点与出处",
          ...places.flatMap((record, position) => row(record, position,
            record.id === day.startId || record.id === day.returnId ? "" : day.date)));
        if (issues.length) lines.push("", "待调整的停靠点",
          ...issues.flatMap(({ record, reason }, position) => row(record, position, day.date, reason)));
        return lines;
      });
      const unscheduled = [], changes = [];
      for (const record of savedTrip()) {
        if (planned.has(record.id) || [...plannedPlaces.values()].filter((place) => samePublicPlace(place, record)).length === 1) continue;
        const change = !record.place && Calendar.eventChange(record);
        if (change) changes.push({ record, change });
        else unscheduled.push(record);
      }
      if (unscheduled.length) sections.push(["想去的地方", ...unscheduled.flatMap((record, index) => row(record, index))]);
      if (changes.length) sections.push(["收藏的档期变更", ...changes.flatMap(({ record, change }, index) => row(record, index, undefined, change))]);
      if (!sections.length) return;
      const text = [["动漫巡礼行程"], ...sections].map((lines) => lines.join("\r\n")).join("\r\n\r\n");
      window.RoamFiles.save(new Blob(["\uFEFF", text, "\r\n"], { type: "text/plain;charset=utf-8" }),
        `动漫巡礼行程-${A.today()}.txt`);
      A.toast("已开始下载行程。");
    });
    const searchForm = $("#map-filter-form");
    const searchInput = $("#map-query");
    $("#map-search-kind").addEventListener("click", (event) => {
      const mode = event.target.closest("[data-map-search-mode]")?.dataset.mapSearchMode;
      if (!mode || mode === searchMode()) return;
      const draft = searchInput.value.trim();
      const remembered = previousQueries.get(mode);
      const pending = draft !== searchQuery;
      runSearch(mode, pending ? draft : remembered?.query || "", false, pending ? null : remembered?.layer);
    });
    $("#map-reset-query").onclick = () => {
      searchInput.value = "";
      searchInput.dispatchEvent(new Event("input"));
      searchInput.focus({ preventScroll: true });
    };
    searchInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      searchForm.requestSubmit();
    });
    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      runSearch(searchMode(), searchInput.value);
    });
    function runSearch(mode, value, focus = true, rememberedLayer = null) {
      const query = urlState.safeQuery(value);
      const parsed = prepareSearch(currentFilters(), query);
      if (value.trim() && (!query || !parsed.valid)) {
        A.toast("可以输入作品名、活动名或公开地点");
        searchInput.focus();
        return;
      }
      if (parsed.requestedCity) {
        ensureCityOption(parsed.requestedCity);
        syncCityLabel();
      }
      const venues = !satellite && mode === "venues";
      const layer = venues ? (query ? rememberedLayer || "search" : rememberedLayer || "directory") : null;
      if (mode !== searchMode()) previousQueries.set(searchMode(), { query: searchQuery, layer: placeCategory });
      searchQuery = query;
      searchInput.value = query;
      if (layer !== placeCategory) switchLayer(layer, focus);
      else {
        applyFilters();
        setMobileView("list", focus);
      }
      if (!venues) loadActivityNotices(activityLookupTerm());
    }
    $("#map-pick-point").addEventListener("click", (event) => {
      pointMode = !pointMode;
      event.currentTarget.setAttribute("aria-pressed", String(pointMode));
      message(
        pointMode
          ? "在地图上点一下，再给要保存的地点起个名字。"
          : "取点模式已关闭，点击地图仍可查看坐标。",
      );
      if (pointMode) {
        setPopup("tools", false, true);
      }
    });
    $("#map-clear-points").addEventListener("click", () => {
      custom.forEach((marker) => map?.removeOverlay(marker));
      custom.length = 0;
      message("临时标注已清除。");
    });
    $("#map-read-coordinate").onclick = (event) => {
      coordinateMode = !coordinateMode;
      event.currentTarget.setAttribute("aria-pressed", String(coordinateMode));
      setPopup("tools", false, true);
      message(coordinateMode ? "在地图上点一下查看坐标" : "");
    };
    function viewingDay() {
      const day = dayPlan.current();
      return pageRoot.dataset.mobileView === "trip" && drawerMode === "itinerary" &&
        (routeFromTools ? dayRoutePoints.length > 0 : dayPlan.isOverview() || Boolean(day?.stops.length || day?.lodging));
    }
    function onDayRoute() {
      return viewingDay() && dayRoutePoints.length > 0;
    }
    function onAssistantRoute() {
      return pageRoot.dataset.mobileView === "trip" && drawerMode === "assistant" && Boolean(languageRoute);
    }
    function syncFitLabel() {
      if (inlineTools.atlasOpen()) return;
      const previewing = onAssistantRoute();
      const caption = previewing ? (languageRoute.partial ? "已查路段" : "完整路线") : onDayRoute()
        ? (routeFromTools ? "临时路线" : dayPlan.isOverview() ? "全程路线" : "当天路线") : "全部点位";
      const fit = $("#map-fit");
      $("span:last-child", fit).textContent = caption;
      fit.setAttribute("aria-label", caption);
      fit.title = caption;
      mapStatus.hidden = mapStatus.dataset.source === "venues" && (previewing || viewingDay());
      syncTripMapView();
      syncMarkerLabels();
    }
    function syncTripMapView() {
      tripMapView.hidden = !mobileWorkspace.matches || (!onDayRoute() && !pageRoot.hasAttribute("data-trip-map-only"));
    }
    function syncMarkerLabels() {
      if (!map || !markers.size || inlineTools.atlasOpen()) return;
      const route = viewingDay() || onAssistantRoute();
      const bounds = !route && map.getZoom() >= 14 ? map.getBounds?.() : null;
      const visible = new Set(bounds
        ? [...markers].filter(([, marker]) => bounds.containsPoint(marker.getPosition())).map(([id]) => id)
        : []);
      const showNames = visible.size <= 8;
      const active = pageRoot.dataset.mobileView === "detail" && (eventGroups.get(selected?.id)?.id || selected?.id);
      for (const [id, marker] of markers) {
        mountVenueMarker(marker, !route);
        if (route) continue;
        const label = marker.getLabel?.();
        if (id === active || showNames && visible.has(id)) label?.show?.();
        else label?.hide?.();
      }
    }
    mapFit.addEventListener("click", () => {
      if (inlineTools.fitAtlas()) return;
      const points = onAssistantRoute() ? languageRoute.points : onDayRoute() ? dayRoutePoints
        : [...markers.values()].map((marker) => marker.getPosition());
      if (map && points.length) viewport.fit(points, [54, 52, 54, 52]);
      else message("当前没有可定位的点位，可以调整筛选后再试");
    });
    $("#map-route-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const start = quickPlaces.find(({ id }) => id === quickFrom.value);
      const end = quickPlaces.find(({ id }) => id === quickTo.value);
      if (start && end && start !== end) void previewQuickRoute([start, end]);
    });
    citySearch = window.RoamMapCitySearch?.mount($("#map-city"), {
      initialCity: params.get("city"),
      statusHost: $(".map-source-status"),
      onRefresh: () => refreshActivities(true),
      onRestore: () => {
        syncCityLabel();
        filter();
      },
    });
    syncBasemapControls();
    layerState(placeCategory);
    renderItinerary();
    filter({ placePage: incoming.page });
    if (activePin) openPin(activePin);
    else if (initial && events.some((event) => event.id === initial.id))
      choose(initial, !satellite, false);
    else if (!satellite && (desktop.matches || startingAtlas || incoming.q || incoming.date || scopeMonth || scopeOrigin || placeCategory || incoming.work && incoming.work !== "all"))
      setMobileView("list");
    if (incoming.trip) openDrawer(params.get("assistant") === "1" ? "assistant" : "itinerary", false);
    if (startingAtlas) {
      const statistics = startingAtlas;
      startingAtlas = null;
      inlineTools.openAtlas(statistics, { address: atlas.address(params) });
    } else if (!satellite && !placeCategory && (incoming.q || !incoming.event && incoming.work && incoming.work !== "all")) {
      const carried = incoming.event && window.RoamActivityLookup.handoff(incoming.q);
      const term = activityLookupTerm();
      if (carried) acceptActivityLookup(term, carried.response);
      else loadActivityNotices(term);
    }
    retryMap.addEventListener("click", retryBasemap);
    init();
    const initialActivities = refreshActivities();
    if (!satellite || pendingInitialId) Promise.all([initialActivities, A.loadActivitiesWithSchedules()]).then(async ([, snapshot]) => {
      if (!alive || $("#map-refresh-activities").hasAttribute("aria-busy")) return;
      await refreshActivities(false, snapshot);
      if (alive && satellite && pendingInitialId && incoming.q && !placeCategory)
        await loadActivityNotices(activityLookupTerm());
    });
    if (incoming.trip && !topicId && !satellite && drawerMode === "assistant") {
      const bridge = window.RoamGeoDraft;
      const draft = bridge.resumeMap(incoming.city, params.get("geo") === "1");
      if (draft) {
        const input = $("#map-language-text", assistantSearch);
        let changed = false;
        function replaceDraft() {
          changed = true;
          bridge.clearMapDraft();
        }
        input.addEventListener("input", (event) => { if (event.isTrusted) replaceDraft(); });
        input.form.addEventListener("submit", () => {
          if (!window.RoamPageGuide?.active()) replaceDraft();
        });
        Promise.race([initialActivities, mapReady]).then(() => {
          if (alive && !changed && input.value === "" && drawerMode === "assistant" &&
              pageRoot.dataset.mobileView === "trip" && city === draft.city) language.useDraft(draft);
        });
      }
    }
    const stopRefreshControl = window.RoamMapActivityRefresh.mount($("#map-refresh-activities"), $("#map-refresh-status"),
      (snapshot) => refreshActivities(false, snapshot));
    const activityPoll = setInterval(() => {
      if (!document.hidden && !pageRoot.hidden && !$("#map-refresh-activities").hasAttribute("aria-busy")) refreshActivities(true);
    }, 60000);
    return () => {
      alive = false;
      artViewer.abort();
      inlineTools.destroy();
      stopBasemapNotice();
      stopInputViewport();
      disposeSplit();
      if (mountedHash === routeHash) mountedHash = null;
      window.removeEventListener("popstate", restoreResultHistory);
      stopDrawerMotion();
      timelineLocate?.abort();
      routeRequest?.abort();
      A.motion.removeEventListener("change", syncDrawerMotion);
      mobileWorkspace.removeEventListener("change", syncListButton);
      activityNoticeRequest?.abort();
      if (traffic) map?.setTrafficOff?.();
      tripAI.dispose();
      language.dispose();
      routeProgress.reset();
      noticeAI.dispose();
      stopRefreshControl();
      dateExplorer.dispose();
      workFilter.dispose();
      stopFavoriteFilters();
      document.removeEventListener("keydown", onMapEscape);
      citySearch?.dispose();
      clearInterval(activityPoll);
      locations?.dispose();
      viewport?.dispose();
      generation++;
      placeGeneration++;
      placeSearch?.clearResults();
      clearTimeout(placeTimer);
      map?.clearOverlays();
    };
  }
  window.RoamMap = { mount, loadSDK, ownsRoute: (hash) => mountedHash?.() === hash };
})();
