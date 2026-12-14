/* 城市观察 · 活动地图专题面板。 */
(function installMobilityAtlas() {
  "use strict";
  const model = window.RoamMobilityData, UI = window.RoamMobilityUI, escape = window.Roam.esc;
  const modes = {static:"活动分布",dynamic:"按月看活动",flow:"逛展路线"};
  const kilometers = new Intl.NumberFormat("zh-CN",{maximumFractionDigits:2}).format;
  const snapshotUrl = new URL("../data/activity-candidates.json",document.currentScript.src);
  const A = window.Roam, mapState = window.RoamMapState, works = window.RoamWorkPins;
  const lookupSources = window.RoamMapWorkResults, catalog = window.RoamEventCatalog;
  const labels = mapState.statusNames;
  const calendar = window.RoamCalendarModel;
  const defaultScope = { work:"all", origin:"", type:"all", status:"all", month:"", monthBy:"", date:"", endDate:"", verified:false, q:"", basis:"opening" };
  const searchable = term => term.length >= 2 && term.length <= 48;
  const monthDuration = 1450;
  const chartRankLimit = 5;

  function mount(host,{onView,onFocus,onRecord,getEvents,retryActivities,getTrip,locateVenue,activityLookup,edition:initialEdition,onEdition,initialMonth,params}) {
    host.innerHTML = `<div class="mobility-scroll mobility-catalog">
      ${UI.search({ id:"catalog-query", label:"查线下活动、作品或场馆", scope:"活动统计", placeholder:"活动或场馆", filters:"catalog-details" })}
      <p class="mobility-search-error" data-query-error role="status" hidden></p>
      <div class="mobility-query-summary" data-query-summary hidden><p data-active-query role="status"></p>
        <div class="mobility-query-actions">
          <button type="button" class="mobility-link mobility-query-results" data-open-query-records aria-controls="catalog-record-list" hidden>查看活动</button>
          <button type="button" class="mobility-link" data-clear-query>清除</button>
        </div></div>
      <button type="button" class="mobility-text" data-retry-activity-lookup hidden>重试联网</button>
      <details class="map-activity-notices mobility-query-notices" data-activity-notices hidden>
        <summary></summary><div></div></details>
      ${UI.tabs(modes)}
      <p data-status role="status"></p>
      <button type="button" class="mobility-link" data-open-archive hidden>查看本站存档</button>
      <div data-content hidden>
        <div class="mobility-filters mobility-route-controls" data-route-controls hidden>
          <label>路线来源<select data-origin>${UI.options([["editorial","本站散步路线"],["personal","我的分日行程"]])}</select></label>
          <label data-day-label><span data-route-label>选择路线</span><select data-day></select></label>
        </div>
        ${UI.figure("atlas-month-range", {
          summary: `<div class="mobility-coverage" data-coverage-summary hidden>
            <div class="mobility-coverage-labels"><span data-located-count></span><span data-unlocated-count></span></div>
            <div class="mobility-coverage-track" aria-hidden="true"><i></i></div>
          </div>`,
          footer: '<p class="mobility-road-note" data-road-note hidden></p><button type="button" class="mobility-text" data-retry-venue hidden>重试定位</button>',
        })}
      <details class="mobility-table" id="catalog-details">
        <summary><span data-table-title>明细与来源</span><small data-scope-count hidden></small></summary>
        <ol class="mobility-stops" data-stops hidden></ol>
        <section class="mobility-records" data-records hidden>
          <div class="mobility-filters" data-venue-filter hidden><label>场馆<select data-venue></select></label></div>
          <p data-coverage></p>
          <ol id="catalog-record-list" data-record-list></ol><button type="button" data-more-records class="mobility-text" hidden></button>
        </section>
        <table data-values><thead><tr><th data-col scope="col"></th><th data-value-col scope="col"></th></tr></thead><tbody></tbody></table>
        <table data-station-flow hidden><caption>到达与出发（次）</caption><thead><tr><th scope="col">站点</th><th scope="col">到达</th><th scope="col">出发</th></tr></thead><tbody></tbody></table>
        <div class="mobility-filters" data-view-filters>
          <label><span data-city-label>城市</span><select data-city aria-label="观察地点"></select></label>
          <label data-metric-label>指标<select data-metric>${UI.options(Object.entries(model.metrics).map(([key,[name]])=>[key,name]))}</select></label>
          <label data-direction-label>经过这站的路段<select data-direction>${UI.options([["all","全部方向"],["outbound","由此出发"],["inbound","到达这里"]])}</select></label>
        </div>
        <div class="mobility-filters" data-event-filters>
          <label>作品<select data-filter="work"></select></label>
          <label>来源<select data-filter="origin">${UI.options([["","全部来源"],...Object.entries(mapState.origins)])}</select></label>
          <label>活动类别<select data-filter="type"></select></label>
          <label>活动状态<select data-filter="status">${UI.options([["all","全部状态"],...Object.entries(labels)])}</select></label>
          <label data-timeline-filter>月份口径<select data-filter="basis">
            <option value="opening">当月开始的活动</option><option value="hosting">当月举办的活动</option>
          </select></label>
          <label data-calendar-filter class="mobility-month-filter"><span data-month-label>举办月份</span><input type="month" data-filter="month"></label>
          <label data-calendar-filter>起始日期<input type="date" data-filter="date"></label>
          <label data-calendar-filter>结束日期（可选）<input type="date" data-filter="endDate" disabled></label>
          <label class="mobility-check"><input type="checkbox" data-filter="verified">只看已核对活动</label>
          <button type="button" class="mobility-text" data-reset-scope hidden>清除筛选</button>
        </div>
        <label class="mobility-edition">活动资料<select data-edition>${UI.options([["current","最新目录"],["snapshot","本站存档"]])}</select></label>
        <p class="mobility-source" data-source></p>
        <button type="button" class="mobility-text" data-retry-catalog hidden>重试更新</button>
        <div class="mobility-downloads" data-downloads>
          <button type="button" class="mobility-text" data-export="xml">下载明细（XML）</button>
          <button type="button" class="mobility-text" data-export="svg">下载图表（SVG）</button>
        </div>
      </details></div></div>`;
    const q = s => host.querySelector(s), city=q("[data-city]"), venue=q("[data-venue]"), day=q("[data-day]"), chartHost=q("[data-chart]");
    const uiMotion = UI.chartMotion(chartHost), form = q(".mobility-search"), rangeButton = q("[data-range]");
    const details = q(".mobility-table"), play = q("[data-play]"), slider = q("[data-slider]"), time = q("[data-time]");
    const backToOverview = document.createElement("button");
    backToOverview.type = "button";
    backToOverview.className = "mobility-overview-link";
    q("[data-heading]").before(backToOverview);
    const playback = UI.timelineMotion(time);
    const motion = window.RoamPageMotion, reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const stopModeKeys = motion.bindChoiceKeys(q(".mobility-tabs"), { activate:true });
    const state = {mode:"static",metric:"events",selected:"",month:0,day:0,direction:"all",origin:"editorial"};
    const abort = new AbortController();
    const requested = new URLSearchParams(params);
    const scopeFields = [...host.querySelectorAll("[data-filter]")];
    const queryStatus = q("[data-active-query]"), queryNotices = q("[data-activity-notices]");
    const lookupRetry = q("[data-retry-activity-lookup]"), openQueryRecords = q("[data-open-query-records]");
    let active=false,disposed=false,ticket=0,content,days=[],view,timer=0,chart=null,chartRequest,baseline;
    let scoped, records, editorialData, eventCity = "", venueName = "", monthKey = initialMonth, detailLimit = 4;
    let matchingRecords = [], activeRecords = [], detailRecords = [], chartRows = [], categoryChart = false;
    let privateRead=0, editorialChoice;
    let edition=initialEdition==="snapshot"?"snapshot":"current", currentRows, remoteStatus="loading";
    let roads=null;
    let lookup, lookupRequest, submittedQuery;
    const venueChecks = new Map(), venueTargets = new WeakMap();
    let venueTimer = 0, pendingVenues = 0;
    function locationTarget(event) {
      if (!venueTargets.has(event)) venueTargets.set(event, window.RoamMapLocations.venueTarget(event));
      return venueTargets.get(event);
    }
    q("[data-edition]").value=edition;
    form.elements.q.value = mapState.safeQuery(requested.get("q")) || "";

    function syncScopeControls() {
      const flow = state.mode === "flow", dynamic = state.mode === "dynamic";
      form.hidden = flow;
      q("[data-query-error]").hidden = flow || !q("[data-query-error]").textContent;
      q("[data-query-summary]").hidden = flow || !scoped.q;
      q("[data-event-filters]").hidden = flow;
      q("[data-edition]").closest("label").hidden = flow && state.origin === "personal";
      if (flow) {
        q("[data-scope-count]").hidden = true;
        queryNotices.hidden = lookupRetry.hidden = true;
        return;
      }
      for (const field of scopeFields) {
        const key = field.dataset.filter;
        if (key === "endDate") {
          field.min = scoped.date;
          field.disabled = !scoped.date;
        }
        if (field.type === "checkbox") field.checked = scoped[key];
        else if (field.value !== scoped[key]) field.value = scoped[key];
        if (field.parentElement.hasAttribute("data-calendar-filter")) field.parentElement.hidden = dynamic;
        if (field.parentElement.hasAttribute("data-timeline-filter")) field.parentElement.hidden = !dynamic;
      }
      q("[data-month-label]").textContent = scoped.monthBy === "opening" ? "开始月份" : "举办月份";
      const count = scopeFields.filter(field => field.dataset.filter !== "endDate" && !field.parentElement.hidden &&
        scoped[field.dataset.filter] !== defaultScope[field.dataset.filter]).length;
      const range = !dynamic && scoped.date ? calendar.rangeText(scoped.date, scoped.endDate || scoped.date) : "";
      const rest = count - Number(Boolean(range));
      const summary = [range, rest ? rest + " 项筛选" : ""].filter(Boolean).join(" · ");
      q("[data-scope-count]").textContent = summary;
      q("[data-scope-count]").hidden = !summary;
      q("[data-reset-scope]").hidden = count === 0;
      syncLookup();
    }
    function syncLookup() {
      const online = edition === "current" && lookup;
      const reply = online?.reply;
      const incomplete = lookupSources.lookupUnavailable(reply);
      const count = activeRecords.length;
      const date = state.mode === "static" && scoped?.date &&
        window.RoamCalendarModel.rangeText(scoped.date, scoped.endDate || scoped.date);
      const total = count ? `找到 ${count} 场活动` : "当前范围暂无活动";
      const headline = date ? date + " · " + total : total;
      const caption = online?.loading ? (count ? `${headline}，正在联网补查…` : "正在查公开活动…")
        : incomplete ? `${headline} · 部分来源暂未连上` : headline;
      if (queryStatus.textContent !== caption) queryStatus.textContent = caption;
      openQueryRecords.hidden = !count;
      lookupRetry.hidden = !incomplete || Boolean(online?.loading);
      const rows = lookupSources.noticeRows(reply?.notices || []);
      queryNotices.hidden = !rows.length;
      if (!rows.length) return;
      q("[data-activity-notices] summary").textContent = `公告线索 · ${rows.length} 条`;
      const output = q("[data-activity-notices] div");
      const markup = lookupSources.noticeList(rows);
      if (output.innerHTML !== markup) output.innerHTML = markup;
    }
    function selectEditorialRoute() {
      days = model.editorial(editorialData);
      const remembered = editorialChoice?.city === eventCity ? days.findIndex(item => item.id === editorialChoice.id) : -1;
      const local = days.findIndex(item => item.city === eventCity);
      state.day = remembered >= 0 ? remembered : Math.max(0, local);
      if (remembered < 0) state.selected = "";
    }
    function rebuildScope(keepDetails = false) {
      if (!records) return;
      const dynamic = state.mode === "dynamic";
      if (state.mode === "flow") {
        editorialData ||= model.prepare(records);
        if (state.origin === "editorial") selectEditorialRoute();
        content = editorialData;
      } else {
        const filter = { ...scoped, city: "all", ...(dynamic ? { month: "", date: "", endDate: "" } : {}) };
        const query = prepareQuery(filter.q);
        const matchWork = works.matcher(filter.work);
        const incoming = edition === "current" && lookup?.reply;
        const available = incoming?.items?.length || incoming?.schedules?.length
          ? catalog.merge(records, incoming.items, incoming.schedules) : records;
        matchingRecords = available.filter(event => mapState.matches(event, filter, matchWork, query)).map(event => {
          const check = edition === "current" && venueChecks.get(locationTarget(event)?.key);
          return check?.point && !event.sourceLocation ? { ...event, sourceLocation: check.point } : event;
        });
        content = model.prepare(matchingRecords, { timeline: dynamic ? scoped.basis : null });
        if (dynamic) {
          const desired = monthKey || A.today().slice(0, 7);
          const index = content.months.indexOf(desired);
          state.month = index >= 0 ? index : Math.max(0, content.months.length - 1);
          if (edition === "snapshot" || remoteStatus !== "loading")
            monthKey = content.months[state.month] || monthKey;
        }
      }
      if (!keepDetails) detailLimit = 4;
      render();
    }
    function canLocate() {
      return active && !disposed && records && edition === "current" && state.mode !== "flow";
    }
    function refreshVenueResults() {
      venueTimer = 0;
      if (!canLocate()) return;
      const changed = activeRecords.some(event => !content.byId.has(event.id) &&
        venueChecks.get(locationTarget(event)?.key)?.updated);
      for (const check of venueChecks.values()) check.updated = false;
      if (changed) rebuildScope(true);
      else resolveLocations();
    }
    function resolveLocations() {
      if (!canLocate()) return;
      // 城市内逐批核对。全国视图优先查近期活动，展开更多明细时再继续。
      const limit = Math.max(detailLimit, eventCity ? 32 : 8);
      for (const [index, event] of activeRecords.entries()) {
        if (pendingVenues >= 3) break;
        if (content.byId.has(event.id)) continue;
        const target = locationTarget(event);
        if (!target || venueChecks.has(target.key) || (!target.venue && index >= limit)) continue;
        const pending = locateVenue?.(event);
        if (!pending) break;
        pendingVenues++;
        venueChecks.set(target.key, { pending: true });
        Promise.resolve(pending).catch(() => null).then(location => {
          pendingVenues--;
          if (disposed) return;
          const point = location && model.point(location.lng, location.lat, "BD09");
          const result = point ? { point: { ...point, system: "BD09" } } : { failed: true };
          venueChecks.set(target.key, { ...result, updated: true });
          if (!venueTimer && canLocate()) venueTimer = setTimeout(refreshVenueResults, 120);
        });
      }
    }

    function stop() {
      clearInterval(timer);
      timer = 0;
      playback.stop();
      play.querySelector("[data-play-label]").textContent = "播放";
      play.setAttribute("aria-pressed", "false");
    }
    function select(name="", focus = true) {
      if (!view || !active || ![...city.options].some(option => option.value === name)) return;
      if (state.selected === name) return;
      stop();
      state.selected=name;
      if (state.mode !== "flow") eventCity = name;
      venueName = "";
      detailLimit = 4;
      render();
      if (focus && name && state.mode !== "flow") onFocus(name);
    }
    backToOverview.onclick = () => {
      select("");
      q('[data-mode="' + state.mode + '"]').focus({ preventScroll:true });
    };
    function selectVenue(name, reveal = false) {
      if (!active || state.mode === "flow" || (name && !view?.venuePoints?.some(point => point.name === name && point.value))) return;
      stop();
      venueName = name;
      detailLimit = 4;
      if (reveal) details.open = true;
      render();
      if (reveal) {
        venue.focus({ preventScroll:true });
        venue.scrollIntoView({ block:"nearest", behavior:reduced.matches ? "instant" : "smooth" });
      }
    }
    function updateMonth(index) {
      if (!view?.timeLabels[index] || state.month === index) return;
      state.month=index;
      monthKey = view.timeLabels[index];
      detailLimit = 4;
      render();
    }
    function roadSummary() {
      if(view?.mode!=="flow")return null;
      const current=roads?.key===view.extentKey?roads:null;
      const legs=new Map((current?.legs||[]).filter(l=>Number.isFinite(l.meters) && l.meters>=0).map(l=>[l.order,l]));
      const measured=view.routes.filter(r=>legs.has(r.order));
      const total=measured.reduce((sum,r)=>sum+legs.get(r.order).meters,0);
      const seconds=measured.map(r=>legs.get(r.order).seconds);
      const minutes=seconds.length && seconds.every(s=>Number.isFinite(s) && s>0)
        ? "，约 "+Math.ceil(seconds.reduce((sum,s)=>sum+s,0)/60)+" 分钟" : "";
      const travel=window.RoamMapTripModel?.modes[view.travelMode] || "步行";
      const distance=travel+"共 "+kilometers(total/1000)+" 公里"+minutes+"。";
      const note = !view.routes.length ? (view.selected ? "这个方向没有相连的路段。" : "")
        : current?.status === "loading" ? "正在查询步行道路，暂时显示直线距离。"
        : !measured.length ? travel+"道路待核对，直线距离仅供参考。"
        : measured.length === view.routes.length ? distance
        : "已查到 "+measured.length+" 段"+travel+"路线，其余路段显示直线距离。";
      return {legs,travel,measured:measured.length,title:measured.length?travel+"距离":"站间直线参考",note};
    }
    function renderRecords() {
      const list = q("[data-record-list]");
      const applicable = detailRecords.slice(0, detailLimit);
      const text = applicable.map(item => {
        const hasPin = content.byId.has(item.id);
        const address = new URLSearchParams({ event: item.id, city: item.city || "all", work: "all" });
        const title = escape(item.title);
        const timing = escape(calendar.rangeText(item.start, item.end));
        const source = A.safeURL(item.source);
        const original = source.startsWith("http")
          ? `<a class="mobility-record-source" href="${escape(source)}" target="_blank" rel="noopener noreferrer">${escape(item.sourceName || "活动来源")} ↗</a>`
          : "";
        return `<li><span>${timing} · ${escape(item.city || "城市待核")} · ${escape(calendar.eventChange(item) || A.status(item))}</span>
          <a href="#/map?${escape(address.toString())}" data-catalog-record="${escape(item.id)}">${title}</a>
          <small>${escape(item.venue || "场馆待核")}${item.venueSchedule?.hall ? ` · ${escape(item.venueSchedule.hall)}` : ""}${hasPin ? "" : " · 点位待核"}</small>${original}</li>`;
      }).join("");
      if (list.dataset.markup !== text) {
        const focused = document.activeElement;
        const row = list.contains(focused) && focused.closest("li");
        const id = row && row.querySelector("[data-catalog-record]")?.dataset.catalogRecord;
        const source = focused?.matches(".mobility-record-source");
        list.innerHTML = text;
        list.dataset.markup = text;
        if (id) {
          const record = list.querySelector(`[data-catalog-record="${CSS.escape(id)}"]`);
          const target = (source && record?.closest("li").querySelector(".mobility-record-source")) || record;
          (target || details.querySelector("summary")).focus({ preventScroll:true });
        }
      }
      const verified = detailRecords.filter(mapState.isVerified).length;
      q("[data-coverage]").textContent = detailRecords.length
        ? detailRecords.length + " 场 · " + verified + " 场已核对 · " +
          detailRecords.filter(event => content.byId.has(event.id)).length + " 场有地图点位"
        : "这个范围还没有收录活动。";
      const more = q("[data-more-records]");
      more.hidden = detailLimit >= detailRecords.length;
      more.textContent = "再看 " + Math.min(8, Math.max(0, detailRecords.length - detailLimit)) + " 场";
    }

    function table() {
      if (!view) return;
      const dynamic=view.mode==="dynamic", flow=view.mode==="flow";
      q("[data-station-flow]").hidden=!flow;
      q("[data-values]").hidden = dynamic ? !view.timeLabels.length
        : flow ? !view.routes.length : categoryChart ? !chartRows.length : !view.points.length;
      q("[data-col]").textContent=dynamic?"月份":flow?"路段":categoryChart?"类别":"城市";
      q("[data-value-col]").textContent=flow?"路程（公里）":categoryChart?"活动数（场）":view.metricLabel+"（"+view.unit+"）";
      if(flow){
        const road=roadSummary();
        q("[data-station-flow] tbody").innerHTML=view.points.filter(p=>p.arrivals || p.departures).map(p=>
          `<tr><th scope="row">${escape(p.name)}</th><td>${p.arrivals}</td><td>${p.departures}</td></tr>`).join("");
        q("tbody").innerHTML=view.routes.map(r=>{
          const leg=road.legs.get(r.order);
          const value=leg?kilometers(leg.meters/1000)+" · "+road.travel:
            "直线约 "+kilometers(r.dist);
          return `<tr><th scope="row">${escape(r.from)} → ${escape(r.to)}</th><td>${value}</td></tr>`;
        }).join("");
        return;
      }
      const rows=dynamic?view.trend.map((value,i)=>({name:view.timeLabels[i],value})):categoryChart?chartRows:view.ranking;
      const rowsMarkup = rows.map(({ name, value })=>`<tr><th scope="row">${escape(name)}</th><td>${model.format(value)}</td></tr>`).join("");
      if (q("tbody").innerHTML !== rowsMarkup) q("tbody").innerHTML = rowsMarkup;
      renderRecords();
    }
    function renderChart() {
      if (!active || !view || q("[data-chart-section]").hidden) return;
      if (chart) chart.update({ view: { ...view, category: categoryChart }, rows: chartRows.slice(0, chartRankLimit), road: roadSummary() });
      else loadChart();
    }
    function chartHeading() {
      const road=roadSummary();
      q("[data-road-note]").hidden=!road?.note;
      q("[data-road-note]").textContent=road?.note||"";
      const title = road ? (road.measured ? "各段"+road.title : "站间直线距离")
        : categoryChart ? "各类活动场次" : view.mode === "dynamic" ? (view.hosted ? "各月举办场次" : "各月开始场次")
        : state.metric === "venues" ? "城市排行 · 已定位场馆" : "城市排行 · 已定位场次";
      q("[data-chart-title]").textContent = title;
      const chartUnit = q("[data-chart-unit]");
      const rankNote = view.mode === "static" && chartRows.length > chartRankLimit
        ? `前 ${chartRankLimit} ${categoryChart ? "类" : "城"}` : "";
      chartUnit.textContent = road ? "公里" : rankNote;
      chartUnit.hidden = !chartUnit.textContent;
      const accessibleTitle = road ? road.title + "（公里）" : [title, rankNote].filter(Boolean).join("，");
      const monthTitle = view.mode === "dynamic" && view.month
        ? [eventCity, title, UI.month(view.month), model.format(view.headline) + " 场"].filter(Boolean).join("，") : accessibleTitle;
      chartHost.setAttribute("aria-label", monthTitle);
    }
    function setRoads(result) {
      if(!active || view?.mode!=="flow" || result?.key!==view.extentKey || (view.private && !result.localOnly)) return;
      roads=result;
      chartHeading();
      if(q(".mobility-table").open) table();
      renderChart();
    }
    function render() {
      if (!active || !content) return;
      const flow=state.mode==="flow", dynamic=state.mode==="dynamic", route=days[state.day];
      const direction = UI.modeDirection(view?.mode, state.mode);
      view=flow?model.flowView(route,state):model.eventView(content,state);
      const names = flow ? view.points.map(p=>p.name) : [...new Set(matchingRecords.map(p=>p.city).filter(Boolean))];
      if (flow && state.selected && !names.includes(state.selected)) {
        state.selected="";
        view=model.flowView(route,state);
      }
      if (flow) {
        if (!view.private && route) editorialChoice = { city:eventCity, id:route.id, selected:state.selected };
        categoryChart = false;
        chartRows = [];
      } else {
        if (eventCity && !names.includes(eventCity)) names.push(eventCity);
        names.sort((a, b) => a.localeCompare(b, "zh-CN"));
        const today = A.today();
        activeRecords = matchingRecords.filter(item => (!eventCity || item.city === eventCity) &&
          (!dynamic || mapState.matchesMonth(item, view.month, scoped.basis)));
        activeRecords.sort((a, b) => {
          const aPast = a.end < today, bPast = b.end < today;
          return (aPast - bPast) || (aPast ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start));
        });
        categoryChart = !dynamic && Boolean(eventCity) && state.metric === "events";
        const categoryCounts = new Map();
        if (categoryChart) for (const item of activeRecords) {
          const name = item.type || "未分类";
          categoryCounts.set(name, (categoryCounts.get(name) || 0) + 1);
        }
        chartRows = categoryChart ? [...categoryCounts].map(([name, value]) => ({ name, value }))
          .sort((a,b) => b.value-a.value || a.name.localeCompare(b.name, "zh-CN")) : view.ranking;
      }
      resolveLocations();
      const waitingFor = !flow && edition === "current" ? activeRecords.flatMap(event => {
        const check = !content.byId.has(event.id) && venueChecks.get(locationTarget(event)?.key);
        return check ? [check] : [];
      }) : [];
      q("[data-retry-venue]").hidden = !waitingFor.some(check => check.failed);
      q("[data-content]").hidden=false;
      q("[data-status]").textContent="";
      const archiveAvailable = edition === "current" && ["failed", "cached"].includes(remoteStatus) &&
        !view.private && !view.points.length;
      q("[data-open-archive]").hidden = !archiveAvailable;
      if (archiveAvailable) q("[data-status]").textContent = "暂时连不上活动目录。";
      syncScopeControls();
      q("[data-route-controls]").hidden=!flow;
      q("[data-day-label]").hidden=!flow || days.length<2;
      q("[data-route-label]").textContent=state.origin==="personal"?"分日行程":"选择路线";
      if(flow && days.length){
        UI.choose(day, days.map((d,i)=>[i,d.label]), state.day);
      }
      q("[data-direction-label]").hidden=!flow || !state.selected;
      q("[data-metric-label]").hidden=state.mode!=="static";
      q("[data-city-label]").textContent=flow?"站点":"城市";
      UI.choose(city, [["",flow?"全部站点":"全部城市"],...names.map(name=>[name,name])], state.selected);
      city.disabled=!names.length;
      const venueChoices = (view.venuePoints || []).filter(point => point.value);
      if (!venueChoices.some(point => point.name === venueName)) venueName = "";
      const venueKey = model.venueKey(venueName);
      detailRecords = flow ? [] : venueKey
        ? activeRecords.filter(event => model.venueKey(event.venue || "") === venueKey)
        : activeRecords;
      q("[data-venue-filter]").hidden = !venueChoices.length;
      UI.choose(venue, [["", "全部场馆"], ...venueChoices.map(point => [point.name, point.name])], venueName);
      time.hidden = !dynamic || !view.timeLabels.length;
      if (!time.hidden) {
        slider.max = view.timeLabels.length - 1;
        slider.value = state.month;
        slider.disabled = view.timeLabels.length < 2;
        if (host.closest("[data-guide-atlas-preview]")) {
          const hasPoints = label => content.cities.some(city => (!eventCity || city.name === eventCity) && city.months.has(label));
          UI.setExampleMonths(slider, view.timeLabels, hasPoints);
        }
        q("[data-time-label]").textContent = view.hosted ? "举办月份" : "开始月份";
        playback.showMonth(view.month);
        play.disabled = slider.disabled;
        if (timer && state.month >= Number(slider.max)) stop();
        playback.draw(timer ? monthDuration : 0);
      } else if (timer) {
        stop();
      }
      const heading = q("[data-heading]");
      backToOverview.hidden = !state.selected;
      backToOverview.textContent = flow ? "全部路段" : "全部城市";
      const countRecords = !flow && !dynamic && state.metric === "events";
      const located = countRecords || dynamic ? activeRecords.filter(event => content.byId.has(event.id)).length : 0;
      const unlocated = activeRecords.length - located;
      const coverage = q("[data-coverage-summary]");
      coverage.hidden = !(countRecords || dynamic) || !activeRecords.length;
      if (!coverage.hidden) {
        q("[data-located-count]").textContent = "已定位 " + model.format(located) + " 场";
        q("[data-unlocated-count]").textContent = unlocated ? "待定位 " + model.format(unlocated) + " 场" : "";
        coverage.style.setProperty("--located-share", located / activeRecords.length);
      }
      heading.textContent = countRecords ? (eventCity || "全部城市") + " · 收录活动" : view.headlineLabel;
      const total = q("[data-total]");
      const number = model.format(countRecords ? activeRecords.length : view.headline);
      const hadTotal = total.textContent;
      total.textContent = number;
      if (hadTotal && hadTotal !== number) motion.text(total);
      if (direction) motion.text(heading, { direction });
      q("[data-unit]").textContent=view.unit;
      const note = q("[data-note]");
      if (dynamic && !activeRecords.length) {
        note.textContent = "本月暂无收录";
      } else if (waitingFor.some(check => check.pending) && !located) {
        note.textContent = "正在核对场馆点位…";
      } else if (countRecords) note.textContent = "";
      else if (!flow && !dynamic && view.points.length)
        note.textContent = eventCity ? "已定位的活动场馆" : view.points.length + " 座城市";
      else note.textContent = dynamic && view.change !== null && view.timeLabels.length
        ? view.change === 0 ? "与上月持平" : "比上月" + (view.change > 0 ? "多 " : "少 ") + model.format(Math.abs(view.change)) + " 场"
        : view.note;
      if (edition === "snapshot" && !(flow && view.private))
        note.textContent = ["本站存档", note.textContent].filter(Boolean).join(" · ");
      else if (remoteStatus === "loading" && !flow)
        note.textContent = "正在更新活动…";
      else if (countRecords && scoped.status === "all" && activeRecords.some(event => event.end && event.end < A.today()))
        note.textContent = ["含往期", note.textContent].filter(Boolean).join(" · ");
      note.hidden = !note.textContent;
      q("[data-stops]").hidden=!flow || !route?.stops.length;
      if(flow && route?.stops.length) q("[data-stops]").innerHTML=view.ordered.map((p,i)=>{
        const href=state.origin==="editorial" && /^https:\/\/show\.bilibili\.com\//.test(p?.source) ? p.source : "";
        return `<li><span aria-hidden="true">${i+1}</span>${p?`<button type="button" data-stop="${escape(p.name)}" aria-pressed="${p.name===state.selected}">${escape(p.name)}</button>`:"位置待补"}${href?`<a href="${escape(href)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(p.name)}的收录来源">来源 ↗</a>`:""}</li>`;
      }).join("");
      const chartHidden = flow ? !view.routes.length : dynamic ? !view.timeLabels.length : !chartRows.length;
      const chartSection = q("[data-chart-section]");
      chartSection.hidden = chartHidden;
      chartSection.classList.toggle("is-single-category", categoryChart && chartRows.length === 1);
      chartHost.style.removeProperty("--road-chart-height");
      if (flow) chartHost.style.setProperty("--road-chart-height", Math.max(82, view.routes.length * 29 + 12) + "px");
      const empty = q("[data-empty]");
      empty.hidden = !chartHidden || flow || (countRecords && activeRecords.length > 0);
      empty.textContent = activeRecords.length ? "暂未核对场馆位置，展期和出处可在明细中查看。" : "暂未查到活动，可以换个城市或日期。";
      chartHeading();
      q("[data-table-title]").textContent=flow?"站点与路段":"明细与来源";
      q("[data-records]").hidden=flow;
      q("[data-downloads]").hidden=flow && view.private;
      q('[data-export="xml"]').hidden=!detailRecords.length;
      q('[data-export="svg"]').hidden=chartHidden || !chart;
      const sources = {
        ready: "活动地图当前目录",
        partial: "部分来源暂未更新，显示可查的记录",
        cached: "公开来源暂未更新，显示已有记录",
        failed: "暂时无法更新，保留已收录的活动",
      };
      const source=edition==="snapshot"?"本站存档":sources[remoteStatus] || "正在读取公开来源";
      const counting = dynamic ? (view.hosted ? "跨月活动计入实际举办的每个月。" : "每场活动计入开始的月份。") +
        " 图表按展期统计，地图显示当月已定位的活动。" :
          "收录总数含地点待核对的场次。选一座城市可在地图上查看场馆。";
      q("[data-source]").textContent=flow?(state.origin==="editorial"?source+"。按已收录场馆编排行走顺序，开放时间见场馆公告。":"来自此设备的分日行程。"):
        source+" · "+content.cities.length+" 座城市有点位。"+counting;
      q("[data-retry-catalog]").hidden = edition !== "current" || !["failed", "cached", "partial"].includes(remoteStatus);
      if(details.open) table();
      renderChart();
      if (chart && !chartHidden) uiMotion.show(direction);
      const monthScope = dynamic ? { month: view.month, monthBy: scoped.basis, date: "", endDate: "" } : {};
      onView({ ...view, venueName }, flow ? null : { ...scoped, city: eventCity || "all", ...monthScope });
    }
    async function loadChart() {
      if (chartRequest) return;
      chartRequest = window.RoamECharts.load().catch(() => null);
      const ec = await chartRequest;
      chartRequest = null;
      if(!active || disposed || q("[data-chart-section]").hidden || !chartHost.parentElement.clientWidth) return;
      q("[data-chart-error]").hidden = Boolean(ec);
      if(!ec){chartHost.hidden=true;return;}
      chartHost.hidden=false;
      if(!chart) {
        chart=window.RoamMobilityChart.mount(ec, chartHost, index => {
          if(!view) return;
          if(state.mode==="dynamic"){stop();updateMonth(index);return;}
          if(state.mode==="flow"){if(view.routes[index]) select(view.routes[index].to);return;}
          const row = chartRows[index];
          if (!row) return;
          if (!categoryChart) select(row.name);
          else if (row.name !== "未分类") {
            scoped.type = row.name;
            rebuildScope();
          }
        });
      }
      chart.resize();
      q('[data-export="svg"]').hidden = false;
      renderChart();
    }
    function acceptEvents(incoming, keepDetails = false) {
      records=model.publicRecords(incoming);
      if (!scoped) {
        const fields = new URLSearchParams(requested);
        if (requested.get("atlas")==="dynamic") fields.delete("month");
        scoped = mapState.parse(fields, {
          cities: records.map(item => item.city),
          works: works.options("map", fields.get("work")).map(item => item.id),
        });
        scoped.work ||= "all";
        scoped.basis = fields.get("basis") === "hosting" || scoped.monthBy === "hosting" ? "hosting" : "opening";
        eventCity = scoped.city === "all" ? "" : (scoped.city || "");
        if (state.mode !== "flow") state.selected = eventCity;
      }
      UI.choose(q('[data-filter="work"]'), [
        ["all","全部作品"], ...works.options("map",scoped.work).map(item=>[item.id,item.title]),
      ]);
      const types = [...new Set([...records.map(item=>item.type),scoped.type].filter(type=>type && type!=="all"))];
      UI.choose(q('[data-filter="type"]'), [["all","全部类别"],...types.sort((a,b)=>a.localeCompare(b,"zh-CN")).map(type=>[type,type])]);
      // 静态与月份视图不需要预先计算各城市的散步路线。
      editorialData = null;
      applySubmission(keepDetails);
    }
    function getBaseline() {
      if(!baseline) baseline=fetch(snapshotUrl,{signal:abort.signal}).then(r=>{
        if(!r.ok) throw Error("活动目录尚未载入");
        return r.json();
      }).then(raw=>window.RoamEventCatalog.fromSnapshot(window.Roam.D.events,raw)).catch(error=>{baseline=null;throw error;});
      return baseline;
    }
    function syncActivities({records: rows, status}, keepDetails = true) {
      if (!active || disposed || edition !== "current") return;
      remoteStatus = status;
      if (currentRows === rows) return applySubmission(keepDetails);
      currentRows = rows;
      acceptEvents(rows, keepDetails);
    }
    async function retryCatalog(button) {
      if (button.disabled || edition !== "current") return;
      button.disabled = true;
      button.textContent = "更新中…";
      try { await retryActivities(); }
      catch {
        if (active && edition === "current") {
          remoteStatus = "failed";
          render();
        }
      } finally {
        button.disabled = false;
        button.textContent = "重试更新";
      }
    }
    async function open(mode=state.mode) {
      if(disposed) return;
      const id=++ticket, oldMode=state.mode;
      const resuming = !active && mode === oldMode;
      active=true;
      state.mode=Object.hasOwn(modes,mode)?mode:"static";
      if (oldMode !== state.mode) {
        if (state.mode === "dynamic" && !monthKey && scoped)
          monthKey = scoped.month || scoped.date.slice(0, 7);
        const previousStop = editorialChoice?.city === eventCity ? editorialChoice.selected : "";
        state.selected=state.mode==="flow"?previousStop:eventCity;
        if (oldMode==="flow" && state.origin === "personal") resetPrivate();
        details.open = false;
      }
      stop();
      UI.setMode(host, state.mode);
      form.hidden = state.mode === "flow";
      if (edition === "current") return syncActivities(getEvents(), resuming);
      if (content) return applySubmission(resuming);
      q("[data-open-archive]").hidden = true;
      q("[data-status]").textContent = "正在读取本站存档…";
      onView({mode:state.mode,loading:true,points:[],routes:[],selected:"",metricLabel:"",unit:""});
      let archive;
      try { archive = await getBaseline(); }
      catch {
        if (!active || id !== ticket) return;
        edition = q("[data-edition]").value = "current";
        onEdition?.(edition);
        syncActivities(getEvents());
        q("[data-status]").textContent = "本站存档暂时打不开，已返回最新目录。";
        return;
      }
      if (active && id === ticket) acceptEvents(archive);
    }
    function resetPrivate() {
      privateRead++;
      state.origin="editorial";
      state.day=0;
      q("[data-origin]").value="editorial";
      days=[];
      day.replaceChildren();
      delete day.dataset.choices;
    }
    async function changeOrigin(value) {
      const id=++privateRead;
      state.origin=value;
      state.selected="";
      state.day=0;
      days=[];
      if(value==="personal"){
        let local=[];
        try{local=await getTrip?.();}catch{ /* Keep empty itineraries usable. */ }
        if(id!==privateRead || !active || state.mode!=="flow") return;
        days=model.personal(local);
        state.day = Math.max(0, days.findIndex(item => item.active));
      } else selectEditorialRoute();
      render();
    }
    function pause() {
      ++ticket;
      active=false;
      stop();
      uiMotion.stop();
      if (state.origin === "personal") {
        resetPrivate();
        state.selected = "";
        view=null;
        roads=null;
        q("[data-stops]").replaceChildren();
        city.replaceChildren();
        delete city.dataset.choices;
        for (const tbody of details.querySelectorAll("tbody")) tbody.replaceChildren();
        chart?.dispose();
        chart = null;
      }
    }
    function prepareQuery(value) {
      return window.RoamMapSearch.prepare(value, {
        city: eventCity || "all",
        cities: records.map(row => row.city),
        works: works.options("map", scoped.work),
      });
    }
    function clearLookup() {
      lookupRequest?.abort();
      lookupRequest = lookup = null;
      queryNotices.open = false;
    }
    async function searchOnline(term, pending) {
      if (lookup?.loading && lookup.term === term) return;
      const previous = lookup?.term === term ? lookup.reply : undefined;
      const controller = new AbortController();
      lookupRequest?.abort();
      lookupRequest = controller;
      lookup = { term, reply: previous, loading: true };
      syncLookup();
      let reply;
      try { reply = await (pending || lookupSources.readLookup(term, controller.signal)); }
      catch { reply = { error: true }; }
      if (lookupRequest !== controller) return;
      lookupRequest = null;
      lookup = { term, reply: lookupSources.updateLookup(previous, reply) };
      const shared = pending ? null : activityLookup?.accept(term, lookup.reply);
      if (!active || state.mode === "flow" || edition !== "current") return shared;
      if ([lookup.reply, previous].some(result => result?.items?.length || result?.schedules?.length)) rebuildScope(true);
      else syncLookup();
      return shared;
    }
    function useScopeLookup(keepDetails) {
      let term = "", carried;
      if (edition === "current" && state.mode !== "flow") {
        term = lookupSources.lookupTerm(scoped, prepareQuery(scoped.q).venueQuery);
        if (lookup && lookup.term !== term) clearLookup();
        if (!lookup && searchable(term)) {
          carried = activityLookup?.find(term);
          if (carried?.response) lookup = { term, reply: carried.response };
        }
      }
      rebuildScope(keepDetails);
      if (carried?.pending || (!lookup && scoped.q && searchable(term))) searchOnline(term, carried?.pending);
    }
    function changeQuery() {
      const field = form.elements.q;
      const raw = field.value.trim();
      const publicName = raw && mapState.safeQuery(raw) && window.RoamMapLanguage.publicQuery(raw);
      const error = q("[data-query-error]");
      error.textContent = raw && !publicName ? "请输入公开作品、活动或城市名。" : "";
      error.hidden = !error.textContent;
      if (!error.hidden) return;
      submittedQuery = publicName || "";
      if (!records && submittedQuery) {
        q("[data-status]").textContent = "正在读取目录，随后查找「" + submittedQuery + "」…";
        return;
      }
      applySubmission();
    }

    function applySubmission(keepDetails = false) {
      if (!scoped || !records) return;
      if (state.mode === "flow" || submittedQuery === undefined) return useScopeLookup(keepDetails);
      const oldCity = scoped.q ? prepareQuery(scoped.q).requestedCity : "";
      scoped.q = submittedQuery;
      submittedQuery = undefined;
      const query = prepareQuery(scoped.q), requestedCity = query.requestedCity;
      if (requestedCity || oldCity === eventCity) state.selected = eventCity = requestedCity;
      const term = scoped.q && edition === "current" ? lookupSources.lookupTerm(scoped, query.venueQuery) : "";
      if (lookup?.term !== term) clearLookup();
      stop();
      rebuildScope();
      if (requestedCity) onFocus(requestedCity);
      if (searchable(term)) searchOnline(term);
    }

    rangeButton.onclick = () => {
      if (!content) return;
      details.open = !details.open;
      if (details.open) {
        city.focus({ preventScroll:true });
        q("[data-view-filters]").scrollIntoView({ block:"start", behavior:reduced.matches ? "instant" : "smooth" });
      }
    };
    host.onclick=e=>{
      const record = e.target.closest("[data-catalog-record]");
      if (record && !e.defaultPrevented && !e.button && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
          onRecord?.(catalog.find(detailRecords, record.dataset.catalogRecord))) {
        e.preventDefault();
        return;
      }
      const b=e.target.closest("button");
      if(!b)return;
      if (b.hasAttribute("data-open-archive")) { changeEdition("snapshot"); return; }
      if(b.hasAttribute("data-retry-catalog")){retryCatalog(b);return;}
      if (b.hasAttribute("data-retry-venue")) {
        for (const event of activeRecords) {
          const id = locationTarget(event)?.key;
          if (venueChecks.get(id)?.failed) venueChecks.delete(id);
        }
        render();
        return;
      }
      if(b === lookupRetry && lookup?.term){searchOnline(lookup.term);return;}
      if (b === openQueryRecords) {
        stop();
        details.open = true;
        selectVenue("");
        const first = q("[data-record-list] a[data-catalog-record]");
        first?.focus({ preventScroll:true });
        first?.scrollIntoView({ block:"nearest", behavior:reduced.matches ? "instant" : "smooth" });
        return;
      }
      if(b.dataset.mode && b.dataset.mode!==state.mode){open(b.dataset.mode);return;}
      if(b.hasAttribute("data-stop")){select(b.dataset.stop);return;}
      if(b.hasAttribute("data-clear-query")){
        form.elements.q.value = "";
        changeQuery();
        form.elements.q.focus({ preventScroll:true });
        return;
      }
      if(b.hasAttribute("data-reset-scope")){
        stop();
        Object.assign(scoped, defaultScope);
        clearLookup();
        form.elements.q.value = "";
        state.selected = eventCity = "";
        rebuildScope();
        q('[data-filter="work"]').focus({ preventScroll: true });
        return;
      }
      if(b.hasAttribute("data-more-records")){
        stop();
        const first = detailLimit;
        detailLimit += 8;
        renderRecords();
        resolveLocations();
        q("[data-record-list]").children[first]?.querySelector("a").focus({ preventScroll: true });
        return;
      }
      if (b.dataset.export) {
        const files = window.RoamMobilityExport;
        if (b.dataset.export === "xml" && detailRecords.length) files.saveXML(detailRecords, content.byId);
        else if (b.dataset.export === "svg" && !view?.private) files.saveSVG(chart);
        return;
      }
      if(!b.hasAttribute("data-play") || (view?.timeLabels.length||0)<2)return;
      if(timer){stop();return;}
      if (state.month >= view.timeLabels.length - 1) updateMonth(0);
      b.querySelector("[data-play-label]").textContent="暂停";
      b.setAttribute("aria-pressed","true");
      timer = setInterval(() => updateMonth(state.month + 1), monthDuration);
      playback.draw(monthDuration);
    };
    form.onsubmit = event => { event.preventDefault(); changeQuery(); };
    city.onchange=()=>select(city.value);
    venue.onchange=()=>selectVenue(venue.value);
    for (const field of scopeFields) field.onchange = () => {
      stop();
      const key = field.dataset.filter;
      if (key === "date") Object.assign(scoped, mapState.dateRange(field.value));
      else if (key === "endDate") Object.assign(scoped, mapState.dateRange(scoped.date, field.value));
      else scoped[key] = field.type === "checkbox" ? field.checked : field.value;
      if (key === "month" && !field.value) scoped.monthBy = "";
      if (key === "month" || key === "date") monthKey = field.value.slice(0, 7) || monthKey;
      useScopeLookup(false);
    };
    q("[data-metric]").onchange=e=>{state.metric=e.target.value;render();};
    q("[data-direction]").onchange=e=>{state.direction=e.target.value;render();};
    slider.oninput=e=>{stop();updateMonth(Number(e.target.value));};
    q("[data-origin]").onchange=e=>changeOrigin(e.target.value);
    function changeEdition(next) {
      stop();
      edition = q("[data-edition]").value = next === "snapshot" ? "snapshot" : "current";
      onEdition?.(edition);
      currentRows = records = content = null;
      q("[data-content]").hidden = true;
      open();
    }
    q("[data-edition]").onchange = e => changeEdition(e.target.value);
    day.onchange=()=>{state.selected="";state.day=Number(day.value);render();};
    details.ontoggle=()=>{
      rangeButton.setAttribute("aria-expanded", String(details.open));
      if (!details.open || !active) return;
      stop();
      table();
      motion.reveal(q(state.mode === "flow" ? "[data-stops]" : "[data-records]"), { distance:7, duration:240 });
    };
    const resize=new ResizeObserver(()=>{if(active && chartHost.clientWidth)chart?.resize();});
    resize.observe(chartHost);
    document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();},{signal:abort.signal});
    reduced.addEventListener("change",()=>{if(reduced.matches){uiMotion.stop();playback.stop();}},{signal:abort.signal});
    return {open,select,selectVenue,pause,setRoads,syncActivities,searchForm:form,
      currentLookup: () => lookup,
      refreshLocations(){ if (active && view && edition === "current" && state.mode !== "flow") render(); },
      destroy(){
      clearTimeout(venueTimer);
      pause();clearLookup();disposed=true;stopModeKeys();abort.abort();resize.disconnect();chart?.dispose();host.onclick=null;host.replaceChildren();
    }};
  }
  window.RoamMobilityAtlas={mount};
})();
