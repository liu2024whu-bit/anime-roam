/* 次元漫游项目组，2026-12-02。巡展与巡演的图表、时间轴和出处共用同一视图。 */
(() => {
  "use strict";
  const A = window.Roam;
  const UI = window.RoamMobilityUI;
  const reader = window.RoamMobilityTours;
  const sources = window.RoamTourSources;
  const catalog = window.RoamEventCatalog, onlineLookup = window.RoamMapWorkResults;
  const sourceUrl = new URL("../data/anime-tours.json", document.currentScript.src);
  const modes = { static: "城市分布", dynamic: "按月看档期", flow: "巡回顺序" };
  const headings = { static: "举办城市", dynamic: "每月开场", flow: "巡回顺序" };
  const reading = {
    static: "每条已公布的城市档期计一站。",
    dynamic: "按各站开场的月份统计，空白月份计为零。",
    flow: "同一个巡回项目按各城开幕日期连线，同一天开幕的城市并列。",
  };
  const clock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const sourceLink = (source, label) => '<a class="mobility-record-source" href="' + A.esc(source.url) +
    '" target="_blank" rel="noopener noreferrer">' + A.esc(label || source.name) + " ↗</a>";
  const dates = row => window.RoamCalendarModel.rangeText(row.date, row.end || row.date, { year: true });

  function mount(host, { onView, onFocus, onRecord, params }) {
    host.innerHTML = `<div class="mobility-scroll mobility-tour">
      ${UI.search({ id:"tour-query", label:"查巡展巡演档期", scope:"巡展档期", placeholder:"作品名、展览名或演出名", filters:"tour-query-range", extra:`
        <div class="tour-query-range" id="tour-query-range" inert>
          <div class="mobility-filters">
            <label>城市<input type="text" name="area" autocomplete="off" maxlength="25" list="tour-cities" placeholder="不限城市"></label>
            <label>开始月份<input type="month" name="openingMonth"></label>
          </div>
        </div>
        <datalist id="tour-cities"></datalist>` })}
      <p class="mobility-search-error" data-lookup-error role="status" hidden></p>
      <div class="tour-outcome-drawer" data-lookup-result inert><div>
      <section class="tour-search-outcome" aria-label="查到的档期">
        <div class="tour-search-summary">
          <p data-lookup-summary role="status"></p>
          <button type="button" class="mobility-text" data-all-matches hidden></button>
          <p class="tour-search-scope" data-lookup-scope hidden></p>
          <button type="button" class="mobility-link" data-clear-lookup>清除</button>
        </div>
        <div class="tour-search-preview" data-lookup-preview hidden></div>
        <div class="tour-search-feedback">
          <p class="tour-search-message" data-lookup-message role="status" hidden></p>
          <button type="button" class="mobility-link" data-retry-lookup hidden>重试联网</button>
        </div>
      </section>
      </div></div>
      ${UI.tabs(modes)}
      <p data-status role="status"></p><button type="button" data-retry hidden>重新读取</button>
      <div data-content hidden>
        ${UI.figure("tour-period", {
          footer: '<label class="tour-route-select" data-route-select hidden>巡回线路<select data-route></select></label>',
        })}
        <details class="mobility-table">
          <summary data-summary>档期、出处和下载</summary>
          <section class="mobility-records" aria-label="公开档期">
            <p data-record-empty hidden>这个范围暂无档期。</p>
            <ol data-records></ol><button type="button" class="mobility-text" data-more hidden></button>
          </section>
          <details class="tour-lookup-notices" hidden><summary></summary><ul></ul></details>
          <div class="mobility-filters mobility-tour-filters">
            <label>活动或项目<select data-project aria-label="活动或项目"></select></label>
            <label>城市<select data-city aria-label="按城市查看档期"></select></label>
            <label>年份<select data-year aria-label="年份"></select></label>
            <label>档期来源<select data-coverage aria-label="档期来源">
              <option value="">全部档期</option><option value="online">最近联网收录</option>
            </select></label>
          </div>
          <div class="tour-data-line">
            <p class="mobility-source" data-context></p>
            <button type="button" data-refresh class="mobility-link tour-refresh" aria-label="更新档期">更新</button>
          </div>
          <div class="tour-refresh-result" data-refresh-result hidden>
            <p role="status"></p>
            <div class="map-journey-meter" hidden><progress aria-label="更新档期进度" max="100" value="0"></progress><span></span></div>
          </div>
          <div class="mobility-downloads">
            <button type="button" class="mobility-text" data-json>下载档期（JSON）</button>
            <button type="button" class="mobility-text" data-svg>下载图表（SVG）</button>
          </div>
          <p class="mobility-source" data-reading></p>
          <p class="mobility-source" data-source></p>
        </details>
      </div>
    </div>`;
    const get = s => host.querySelector(s);
    const motion = window.RoamPageMotion;
    const stopModeKeys = motion.bindChoiceKeys(get(".mobility-tabs"), { activate:true });
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const routeSelect = get("[data-route]");
    const project = get("[data-project]"), city = get("[data-city]"), year = get("[data-year]");
    const coverage = get("[data-coverage]"), lookup = get(".mobility-search");
    const slider = get("[data-slider]"), play = get("[data-play]"), status = get("[data-status]");
    const time = get("[data-time]"), total = get("[data-total]");
    const playback = UI.timelineMotion(time);
    const details = get(".mobility-table"), chartHost = get("[data-chart]");
    const chartMotion = UI.chartMotion(chartHost);
    const outcome = get("[data-lookup-result]"), range = lookup.querySelector("[data-range]");
    const preview = get("[data-lookup-preview]");
    const rangeFields = lookup.querySelector("#tour-query-range"), cityOptions = lookup.querySelector("#tour-cities");
    const abort = new AbortController();
    const savedMonth = params.get("tourMonth");
    const monthsByMode = new Map(savedMonth ? [[params.get("atlas"), savedMonth]] : []);
    const state = { mode: "static", selected: params.get("tourCity") || "", project: params.get("project") || "",
      year: params.get("tourYear") || "", month: undefined,
      coverage: params.get("tourSource") === "online" ? "online" : "", route: params.get("tourRoute") || "", playing: false };
    const defaultLimit = 5;
    let archive, snapshot, data, pending, current, chart, chartPending, timer = 0, rows = [], limit = defaultLimit;
    let online = [], queried = [], notices = [], unmapped = [], found = [], unlocated = 0;
    let lookupRequest, lookupReply, lookupStatus = "", recordsMode = "", eventsById = new Map();

    function resultFor(row) {
      return { ...row, located: true, city: data.cities.get(row.city).name, source: data.sources[row.source] };
    }

    function linkedEvent(row) {
      const record = eventsById.get(row.eventId);
      if (record?.start !== row.date || (row.end && !(record.end >= row.end)) ||
          record.city?.replace(/(?:市|特别行政区)$/, "") !== row.city || !row.venue ||
          window.RoamCalendarModel.eventChange(record)) return null;
      const venue = catalog.referenceVenue(row.city, row.venue) || { name: row.venue, city: row.city };
      return catalog.matchesVenueName(venue, record.venue) ? record : null;
    }

    function recordTitle(row, record = linkedEvent(row), label = row.title, anchor = "") {
      if (!record) return sourceLink(row.source, label);
      const address = new URLSearchParams({ event: record.id, city: record.city });
      return `<a${anchor ? ` id="${A.esc(anchor)}"` : ""} class="tour-record-detail" href="#/map?${A.esc(address.toString())}"
        data-catalog-record="${A.esc(record.id)}">${A.esc(label)}</a>`;
    }

    function flowLinks(row) {
      const key = [row.from.project, row.from.city, row.from.date, row.to.city, row.to.date].map(encodeURIComponent).join(":");
      return [[row.from, "前站", "from"], [row.to, "后站", "to"]].map(([stop, role, direction]) => {
        const display = resultFor(stop), record = linkedEvent(display);
        return (record ? recordTitle(display, record, display.city + "场次", `tour-stop:${key}:${direction}`) : "") +
          sourceLink(display.source, role + "出处");
      }).join("");
    }

    function openingRecord(row) {
      const record = linkedEvent(row);
      return `<li><span>${dates(row)} · ${A.esc(row.city)}${row.located ? "" : " · 位置待核对"}</span>
        ${recordTitle(row, record)}${row.venue ? `<small>${A.esc(row.venue)}</small>` : ""}
        ${record ? sourceLink(row.source) : ""}</li>`;
    }

    function syncLookupPreview() {
      preview.hidden = !found.length || (details.open && recordsMode === "lookup");
    }

    function renderLookup() {
      const query = state.lookup;
      const shown = !outcome.inert;
      outcome.inert = !query;
      if (!query) { found = []; return; }
      const today = A.today();
      const priority = row => row.end && row.date <= today && row.end >= today ? 0 : row.date >= today ? 1 : 2;
      found = [...current.matches.map(resultFor), ...unmapped].sort((a, b) => {
        const order = priority(a) - priority(b);
        return order || (priority(a) === 1 ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
      });
      const terms = [query.area, query.month && UI.month(query.month)].filter(Boolean);
      const summary = get("[data-lookup-summary]");
      const count = found.length ? found.length + " 条档期" : lookupStatus === "pending" ? "查询档期" : "未找到档期";
      if (summary.textContent !== count) summary.textContent = count;
      summary.classList.toggle("sr-only", Boolean(found.length || notices.length));
      const scope = get("[data-lookup-scope]");
      scope.hidden = !terms.length;
      const label = terms.join(" · ");
      if (scope.textContent !== label) { scope.textContent = label; scope.title = label; }
      const difficult = lookupStatus === "unavailable";
      const message = get("[data-lookup-message]");
      const suggestion = query.area || query.month ? "试试放宽城市或月份。" : "可以换个作品名或活动关键词。";
      const text = lookupStatus === "pending" ? "正在查公开档期…" : difficult ? "部分公开来源暂未连上。"
        : unmapped.length ? unmapped.length + " 条地点待核对，可查看原文。"
          : found.length ? "" : suggestion;
      message.hidden = !text;
      if (message.textContent !== text) message.textContent = text;
      get("[data-retry-lookup]").hidden = !difficult;
      const matchesButton = get("[data-all-matches]");
      matchesButton.hidden = !found.length && !notices.length;
      matchesButton.textContent = found.length ? count : notices.length + " 条公告线索";
      matchesButton.setAttribute("aria-label", "查看" + matchesButton.textContent);
      const row = found[0];
      syncLookupPreview();
      const html = row ? `<div>${recordTitle(row)}<small>${dates(row)} · ${A.esc(row.city)}
          ${row.venue ? " · " + A.esc(row.venue) : ""}</small></div>
        ${row.located ? `<button type="button" class="tour-locate" data-focus-city="${A.esc(row.city)}">看城市</button>` : ""}` : "";
      if (preview.dataset.markup !== html) {
        preview.innerHTML = html;
        preview.dataset.markup = html;
        if (row && shown) motion.reveal(preview, { distance: 7, duration: 270 });
      }
      const clues = get(".tour-lookup-notices");
      clues.hidden = !notices.length;
      clues.querySelector("summary").textContent = "相关公告线索 · " + notices.length + " 条";
      const noticeLinks = notices.map(row => `<li>${sourceLink(row, row.title)}</li>`).join("");
      if (clues.querySelector("ul").innerHTML !== noticeLinks) clues.querySelector("ul").innerHTML = noticeLinks;
    }

    function renderRecords() {
      const flow = current.mode === "flow";
      const today = A.today();
      const cityName = row => data.cities.get(row.city).name;
      const lookupList = recordsMode === "lookup" && state.lookup;
      const records = lookupList ? found : [...current.records].reverse();
      const openingNote = date => date > today ? " · 已公布" : "";
      const list = get("[data-records]");
      const markup = records.slice(0, limit).map(row => lookupList ? openingRecord(row) : flow
        ? `<li><span>${row.from.date} → ${row.to.date}</span>
          <strong>${A.esc(cityName(row.from))} → ${A.esc(cityName(row.to))}</strong>
          <small>${A.esc(data.projects.get(row.to.project).name)}${openingNote(row.to.date)}</small>
          <div class="mobility-tour-links">${flowLinks(row)}</div></li>`
        : openingRecord(resultFor(row))).join("");
      if (list.dataset.markup !== markup) {
        list.innerHTML = markup;
        list.dataset.markup = markup;
      }
      get("[data-record-empty]").hidden = Boolean(records.length);
      const remainder = records.length - limit;
      const more = get("[data-more]");
      more.hidden = remainder <= 0;
      more.textContent = remainder > 0 ? "再看 " + Math.min(8, remainder) + " 条" : "";
    }

    function updateChart() {
      if (!current || get("[data-chart-section]").hidden) return;
      if (chart) {
        chart.update({ view: current, rows });
        return;
      }
      if (chartPending) return;
      chartPending = window.RoamECharts.load().then(lib => {
        if (abort.signal.aborted || get("[data-chart-section]").hidden || !chartHost.clientWidth) return;
        chart = window.RoamMobilityChart.mount(lib, chartHost, (index, action) => {
          recordsMode = "";
          if (action?.route) changeScope("route", action.route);
          else if (action?.city) select(action.city);
          else if (current.mode === "dynamic") setPeriod(index);
          else if (rows[index]) select(rows[index].name);
        });
        get("[data-chart-error]").hidden = true;
        get("[data-svg]").disabled = false;
        updateChart();
      }).catch(() => {
        if (!abort.signal.aborted) get("[data-chart-error]").hidden = false;
      }).finally(() => { chartPending = null; });
    }

    function render(dataChanged = false) {
      const previous = current;
      const direction = UI.modeDirection(previous?.mode, state.mode);
      current = reader.view(data, state, A.today());
      if (dataChanged && state.playing && (current.periods.length < 2 || current.month !== previous?.month)) stop();
      const flow = current.mode === "flow", dynamic = current.mode === "dynamic";
      Object.assign(state, { selected: current.selected, month: current.month, year: current.year,
        project: current.project, route: current.route });
      get("[data-content]").hidden = false;
      status.textContent = "";
      const scopedProjects = new Set((state.lookup ? current.matches : data.stops)
        .filter(row => !current.coverage || row[current.coverage]).map(row => row.project));
      get(".mobility-figure").hidden = Boolean(state.lookup && !current.points.length);
      const hasSelectedScope = current.project || current.selected || current.year;
      get(".mobility-tour-filters").hidden = Boolean(state.lookup && !hasSelectedScope &&
        scopedProjects.size <= 1 && current.points.length <= 1);
      UI.choose(project, [["", "全部项目"], ...[...data.projects].filter(([id]) => scopedProjects.has(id))
        .map(([id, item]) => [id, item.label])], current.project);
      const cityNames = current.points.map(point => point.name);
      if (current.selected && !cityNames.includes(current.selected)) cityNames.unshift(current.selected);
      UI.choose(city, [["", "全部城市"], ...cityNames.map(name => [name, name])], current.selected);
      city.disabled = !cityNames.length;
      UI.choose(year, [["", "全部年份"], ...data.years.map(key => [key, key + " 年"])], current.year);
      coverage.value = current.coverage;
      coverage.closest("label").hidden = Boolean(state.lookup);
      if (dataChanged) renderLookup();
      else syncLookupPreview();
      time.hidden = current.periods.length < 2;
      slider.max = Math.max(0, current.periods.length - 1);
      slider.value = Math.max(0, current.periods.indexOf(current.month));
      if (dynamic && host.closest("[data-guide-atlas-preview]")) {
        UI.setExampleMonths(slider, current.periods, (_label, index) => current.trend[index] > 0);
      }
      get("[data-time-label]").textContent = flow ? "下一站开幕月" : "开幕月份";
      const period = playback.showMonth(current.month);
      get("[data-play-label]").textContent = state.playing ? "暂停" : "播放";
      play.setAttribute("aria-pressed", String(state.playing));

      total.textContent = current.headline;
      get("[data-unit]").textContent = current.unit;
      const cityCount = new Set(current.records.map(row => row.city)).size;
      const heading = get("[data-heading]");
      heading.textContent = current.route || current.selected || headings[current.mode];
      get("[data-reading]").textContent = reading[current.mode];
      rows = flow ? current.routes.slice(0, 7) : current.rank.slice(0, 6);
      const cityRow = !flow && current.rank.find(row => row.name === current.selected);
      const addedCity = cityRow && !rows.includes(cityRow);
      if (addedCity) rows[rows.length - 1] = cityRow;
      const note = get("[data-note]");
      const scope = current.lookup?.term || data.projects.get(current.project)?.name || "全部巡回";
      const detail = flow ? (current.route ? "相邻站次"
        : current.routes.length > rows.length ? `图示最常见的 ${rows.length} 段` : `${current.routes.length} 段巡回线路`)
        : dynamic ? [time.hidden && period, !current.headline && "当月没有开场"].filter(Boolean).join(" · ")
        : cityCount + " 座城市";
      note.textContent = [scope, detail].filter(Boolean).join(" · ");
      const chartSection = get("[data-chart-section]");
      chartSection.hidden = dynamic ? !current.timeLabels.length : !rows.length;
      chartSection.classList.toggle("tour-single-route", flow && rows.length === 1);
      get("[data-chart-caption]").hidden = flow;
      get("[data-chart-title]").textContent = dynamic ? "各月开幕站次" : "各城开幕站次";
      const chartUnit = get("[data-chart-unit]");
      const rankNote = !flow && !dynamic && current.rank.length > rows.length
        ? addedCity ? `前 ${rows.length - 1} 城及所选` : `前 ${rows.length} 城` : "";
      chartUnit.textContent = rankNote;
      chartUnit.hidden = !rankNote;
      get("[data-route-select]").hidden = !flow || !current.availableRoutes.length;
      if (flow) UI.choose(routeSelect, [["", "全部线路"], ...current.availableRoutes.map(({ name }) => [name, name])], current.route);
      const empty = get("[data-empty]");
      const hasChart = !chartSection.hidden;
      empty.hidden = hasChart || Boolean(state.lookup && !current.points.length);
      empty.textContent = flow ? "暂未收录跨城的连续档期。可到城市分布查看各站。"
        : "这个范围暂未收录档期。";
      chartHost.setAttribute("aria-label", [heading.textContent, note.textContent, rankNote,
        dynamic && !time.hidden && period, dynamic && current.headline + " 站次",
        flow && current.headline + " 次接续，从上一站到下一站"].filter(Boolean).join("，"));
      get("[data-json]").disabled = !current.points.length;
      get("[data-svg]").disabled = !chart || get("[data-chart-section]").hidden;
      if (details.open) renderRecords();
      describeSources();
      updateChart();
      onView(current);
      if (!dataChanged || !state.playing) drawProgress();
      if (!previous || document.hidden) return;
      if (direction) {
        if (chart && hasChart) chartMotion.show(direction);
        motion.text(heading, { direction });
        if (!hasChart) motion.reveal(empty, { direction, distance: 7, duration: 270 });
        if (!time.hidden) motion.reveal(time, {distance:5,duration:240});
      } else if (previous.selected !== current.selected || previous.route !== current.route || previous.lookup !== current.lookup) {
        motion.text(heading);
        if (!hasChart) motion.reveal(empty, { distance: 6, duration: 255 });
      }
      if (previous.headline !== current.headline)
        motion.text(total, { direction: current.headline < previous.headline ? -1 : 1 });
    }

    function describeSources() {
      const count = data?.stops.filter(row => row.online).length || 0;
      const cached = ["cached", "unavailable"].includes(snapshot?.status) || Boolean(snapshot?.error);
      const stamp = Date.parse(snapshot?.updatedAt || "");
      const context = cached ? (count ? "暂用上次查到的档期" : "目前显示本站收录") :
          Number.isFinite(stamp) ? clock.format(stamp) + " 更新" : "来自公开活动目录";
      if (get("[data-context]").textContent !== context) get("[data-context]").textContent = context;
      if (!data) return;
      const lines = ["本站档期更新于 " + data.verifiedThrough];
      if (snapshot?.status === "partial" || ["partial", "unavailable"].includes(snapshot?.venueStatus))
        lines.push("部分活动来源暂未连上");
      if (unlocated) lines.push(unlocated + " 条待确认城市位置");
      const keys = [...new Set(current?.points.filter(point => point.value > 0).map(point => point.source))];
      const caption = keys.length ? "。图上采用城市参考位置。" : "。";
      const links = keys.slice(0, 4).map(id => sourceLink(data.coordinateSources[id])).join(" ");
      const more = keys.length > 4 ? "完整点位来源见数据下载。" : "";
      const text = [A.esc(lines.join(" · ") + caption), links, more].filter(Boolean).join(" ");
      const source = get("[data-source]");
      if (source.dataset.markup !== text) {
        source.dataset.markup = text;
        source.innerHTML = text;
      }
    }

    function rebuild() {
      if (!archive || abort.signal.aborted) return false;
      const query = state.lookup;
      const rows = catalog.merge([...online, ...queried]);
      eventsById = new Map([...A.D.events, ...rows].map(row => [row.id, row]));
      const candidates = query ? rows.filter(row => query.includes(row.city, row.start) && query.matches(row)) : [];
      const merged = sources.merge(archive, rows, candidates, query?.matches);
      const next = reader.prepare(merged.archive);
      if (state.coverage && state.project && !next.stops.some(row => row.project === state.project && row[state.coverage]))
        state.project = "";
      unlocated = merged.unlocated;
      unmapped = merged.unlocatedMatches;
      data = next;
      const names = [...new Set([...next.cities.values()].map(city => city.name).concat(online.map(row => row.city)))].sort((a,b) => a.localeCompare(b, "zh-CN"));
      const list = cityOptions;
      const options = names.map(name => `<option value="${A.esc(name)}"></option>`).join("");
      if (list.dataset.choices !== options) { list.innerHTML = options; list.dataset.choices = options; }
      render(true);
      return true;
    }

    function acceptSnapshot(latest) {
      if (abort.signal.aborted) return false;
      snapshot = latest;
      if (!latest.error || !online.length)
        online = catalog.fromSnapshot([], latest);
      return rebuild();
    }

    const disposeRefresh = window.RoamMapActivityRefresh.mount(get("[data-refresh]"), get("[data-refresh-result]"), acceptSnapshot);
    describeSources();
    A.loadActivitiesWithSchedules().then(acceptSnapshot).catch(() => {
      if (abort.signal.aborted) return;
      snapshot = { status: "unavailable" };
      describeSources();
    });

    async function askOnline(query) {
      const request = new AbortController();
      lookupRequest?.abort();
      lookupRequest = request;
      if (lookupStatus !== "pending") {
        lookupStatus = "pending";
        if (current) renderLookup();
      }
      let payload;
      try { payload = await onlineLookup.readLookup(query.onlineTerm, request.signal); }
      catch { payload = { error: true }; }
      if (abort.signal.aborted || lookupRequest !== request) return;
      lookupRequest = null;
      lookupReply = onlineLookup.updateLookup(lookupReply, payload);
      lookupStatus = onlineLookup.lookupUnavailable(lookupReply) ? "unavailable" : "";
      queried = catalog.merge([], lookupReply.items, lookupReply.schedules);
      notices = onlineLookup.noticeRows(lookupReply.notices.filter(item => item?.title && query.matches(item) &&
        (!query.area || [item.title, item.excerpt].join(" ").includes(query.area))), 4);
      if (state.playing) stop();
      rebuild();
    }

    function setRange(expanded) {
      range.setAttribute("aria-expanded", String(expanded));
      if (!expanded && rangeFields.contains(document.activeElement)) range.focus({ preventScroll: true });
      rangeFields.inert = !expanded;
    }

    function resetLookup(query) {
      lookupRequest?.abort();
      lookupRequest = null;
      lookupReply = null;
      const onlineTerm = query?.onlineTerm || "";
      lookupStatus = onlineTerm.length >= 2 && onlineTerm.length <= 48 ? "pending" : "";
      queried = [];
      notices = [];
      get(".tour-lookup-notices").open = false;
      stop();
      recordsMode = "";
      limit = defaultLimit;
      details.open = false;
      monthsByMode.clear();
      Object.assign(state, { lookup: query, coverage: query ? "query" : "", selected: "", project: "", year: "",
        route: "", month: undefined });
      rebuild();
      if (lookupStatus === "pending") askOnline(query);
    }

    function findOnline(event) {
      event.preventDefault();
      const error = get("[data-lookup-error]");
      let query;
      try {
        query = sources.plan(lookup.elements.q.value, {
          city: lookup.elements.area.value, month: lookup.elements.openingMonth.value,
          cities: [...cityOptions.options].map(option => option.value), today: A.today(),
        });
        if (!query) throw Error("输入要查的作品、活动或城市，也可以只选月份。");
      } catch (failure) {
        error.textContent = failure.message;
        error.hidden = false;
        return;
      }
      error.hidden = true;
      setRange(false);
      resetLookup(query);
    }

    function frameDuration() {
      return current.headline ? 1220 : 680;
    }

    function drawProgress() {
      playback.draw(state.playing ? frameDuration() : 0);
    }

    function stop() {
      clearTimeout(timer);
      timer = 0;
      playback.stop();
      state.playing = false;
    }

    function setPeriod(index) {
      if (!current || !Object.hasOwn(current.periods, index)) return;
      stop();
      state.month = current.periods[index];
      state.route = "";
      limit = defaultLimit;
      render();
    }

    function togglePlayback() {
      if (state.playing) { stop(); render(); return; }
      if (!current || current.periods.length < 2) return;
      const first = current.mode === "flow" ? 1 : 0;
      if (!current.month || current.month === current.periods.at(-1)) state.month = current.periods[first];
      state.route = "";
      state.playing = true;
      render();
      advance();
    }

    function advance() {
      timer = setTimeout(() => {
        const next = current.periods.indexOf(state.month) + 1;
        if (next >= current.periods.length) { stop(); render(); return; }
        state.month = current.periods[next];
        limit = defaultLimit;
        render();
        advance();
      }, frameDuration());
    }

    function select(name) {
      if (!current || name === state.selected || (name && !current.points.some(point => point.name === name))) return;
      stop();
      state.selected = name;
      state.route = "";
      recordsMode = "";
      limit = defaultLimit;
      render();
    }

    function open(mode = state.mode) {
      stop();
      const next = Object.hasOwn(modes, mode) ? mode : "static";
      if (next !== state.mode) {
        if (current?.periods.length) monthsByMode.set(state.mode, state.month);
        state.month = monthsByMode.get(next);
        recordsMode = "";
        limit = defaultLimit;
      }
      state.mode = next;
      if (state.mode !== "flow") state.route = "";
      UI.setMode(host, state.mode);
      if (data) { render(); return; }
      onView({ mode: state.mode, dataset: "tours", loading: true, points: [] });
      get("[data-retry]").hidden = true;
      status.textContent = "正在读取巡回档期…";
      if (pending) return;
      pending = fetch(sourceUrl, { signal: abort.signal }).then(response => {
        if (!response.ok) throw Error("巡回档期读取失败");
        return response.json();
      }).then(raw => {
        if (abort.signal.aborted) return;
        archive = raw;
        rebuild();
      }).catch(() => {
        if (abort.signal.aborted) return;
        status.textContent = "巡回档期暂时没有读到。";
        get("[data-retry]").hidden = false;
      }).finally(() => { pending = null; });
    }

    function changeScope(field, value) {
      stop();
      state[field] = value;
      recordsMode = "";
      if (field !== "route") {
        monthsByMode.clear();
        state.month = undefined;
        state.route = "";
      }
      if (field === "coverage") { state.project = ""; state.selected = ""; state.year = ""; }
      limit = defaultLimit;
      render();
    }
    range.onclick = () => setRange(rangeFields.inert);
    host.onclick = event => {
      const record = event.target.closest("[data-catalog-record]");
      if (record && !event.defaultPrevented && !event.button && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !event.shiftKey && onRecord?.(eventsById.get(record.dataset.catalogRecord), record)) {
        event.preventDefault();
        return;
      }
      const button = event.target.closest("button");
      if (!button) return;
      if (button.dataset.mode && button.dataset.mode !== state.mode) open(button.dataset.mode);
      if (button.hasAttribute("data-retry")) {
        open();
        get(`[data-mode="${state.mode}"]`).focus({ preventScroll:true });
      }
      if (button.hasAttribute("data-play")) togglePlayback();
      if (button.hasAttribute("data-clear-lookup")) {
        lookup.reset();
        setRange(false);
        get("[data-lookup-error]").hidden = true;
        resetLookup(null);
        lookup.elements.q.focus({preventScroll:true});
      }
      if (button.hasAttribute("data-retry-lookup") && state.lookup) {
        askOnline(state.lookup);
        lookup.elements.q.focus({ preventScroll:true });
      }
      if (button.hasAttribute("data-all-matches")) {
        recordsMode = "lookup";
        limit = defaultLimit;
        details.open = true;
        syncLookupPreview();
        renderRecords();
        const clues = get(".tour-lookup-notices");
        if (!found.length && notices.length) clues.open = true;
        const summary = !found.length && notices.length ? clues.querySelector("summary") : get("[data-summary]");
        summary.focus({ preventScroll:true });
        summary.scrollIntoView({ block:"nearest", behavior:reduced.matches ? "instant" : "smooth" });
      }
      if (button.dataset.focusCity) {
        if (state.mode !== "static") open("static");
        select(button.dataset.focusCity);
        onFocus?.(button.dataset.focusCity);
      }
      if (button.hasAttribute("data-more")) {
        const first = limit;
        limit += 8;
        renderRecords();
        get("[data-records]").children[first]?.querySelector("a")?.focus({ preventScroll: true });
      }
      if (button.hasAttribute("data-svg")) window.RoamMobilityExport.saveSVG(chart);
      if (button.hasAttribute("data-json")) {
        const json = JSON.stringify(reader.exportView(data, current), null, 2);
        window.RoamFiles.save(new Blob([json], { type: "application/json;charset=utf-8" }), "次元漫游-" + modes[current.mode] + ".json");
      }
    };
    slider.oninput = () => setPeriod(Number(slider.value));
    routeSelect.onchange = () => changeScope("route", routeSelect.value);
    city.onchange = () => select(city.value);
    project.onchange = () => changeScope("project", project.value);
    year.onchange = () => changeScope("year", year.value);
    coverage.onchange = () => changeScope("coverage", coverage.value);
    lookup.onsubmit = findOnline;
    lookup.onkeydown = event => {
      if (event.key !== "Escape" || rangeFields.inert) return;
      event.preventDefault();
      setRange(false);
    };
    details.ontoggle = () => {
      syncLookupPreview();
      if (!details.open || !current) return;
      if (state.playing) { stop(); render(); }
      else renderRecords();
      motion.reveal(get(".mobility-records"), { distance: 8, duration: 260 });
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state.playing) { stop(); render(); }
    }, { signal: abort.signal });
    reduced.addEventListener("change", () => { if (reduced.matches) chartMotion.stop(); drawProgress(); }, { signal: abort.signal });
    const resize = new ResizeObserver(() => {
      if (!chartHost.clientWidth) return;
      if (chart) chart.resize();
      else updateChart();
    });
    resize.observe(chartHost);
    return { open, select, searchForm:lookup, pause() {
      stop();
      setRange(false);
      chartMotion.stop();
    }, destroy() {
      stopModeKeys();
      stop();
      chartMotion.stop();
      lookupRequest?.abort();
      abort.abort();
      disposeRefresh();
      for (const target of [get("[data-period]"), total, get("[data-chart-section]")])
        target.getAnimations?.().forEach(animation => animation.cancel());
      resize.disconnect();
      chart?.dispose();
      host.onclick = null;
      host.replaceChildren();
    } };
  }

  window.RoamTourAtlas = { mount };
})();
