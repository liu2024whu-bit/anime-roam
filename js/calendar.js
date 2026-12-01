/* 活动日期、官方公告与逐年角色生日分开维护；支持日历导出。 */
(() => {
  "use strict";
  const A = window.Roam,
    { D, $, $$, esc } = A;
  const Model = window.RoamCalendarModel,
    { iso } = Model;
  const eventCatalog = window.RoamEventCatalog;
  const eventDateLabel = window.RoamMapVenues.dateLabel;
  const Works = window.RoamWorkPins;
  const motion = window.RoamPageMotion;
  const workInfo = (id) => A.contentWork(id) || Works.find(id);
  const agendaPageSize = 4;
  const birthdayStorage = "birthday-book-v1";
  const manualBirthdayStorage = "birthday-custom-v1";
  const originalNames = {
    kakashi: ["はたけカカシ"],
    obito: ["うちはオビト", "宇智波帶土"],
    naruto: ["うずまきナルト", "漩渦鳴人"],
    hei: ["羅小黒", "羅小黑"],
    tanjiro: ["竈門炭治郎"],
    nezuko: ["竈門禰豆子", "灶門禰豆子"],
    muichiro: ["時透無一郎"],
    uzui: ["宇髄天元"],
    sanemi: ["不死川実弥", "不死川實彌"],
    giyu: ["冨岡義勇", "富岡義勇"],
    obanai: ["伊黒小芭内", "伊黑小芭內"],
  };
  // Official stills, framed for square birthday portraits.
  const portraits = {
    kakashi: ["naruto-003.jpg", "50% 42%"],
    obito: ["topic-naruto-kannabi-02.jpg", "50% 42%"],
    naruto: ["naruto-001.jpg", "50% 45%"],
    hei: ["hei-scene-3.jpg", "55% 50%"],
    tanjiro: ["kimetsu-04.jpg", "68% 40%"],
    nezuko: ["kimetsu-nezuko-official.jpg", "42% 50%"],
    muichiro: ["kimetsu-muichiro-official.jpg", "72% 50%"],
    uzui: ["kimetsu-uzui-official.jpg", "78% 50%"],
    giyu: ["giyu-character-official.jpg", "72% 45%"],
    sanemi: ["hashira-sanemi-official.jpg", "84% 46%"],
    obanai: ["hashira-obanai-official.jpg", "30% 46%"],
  };
  function portrait(person) {
    const image = portraits[person.id],
      src = image ? "assets/media/" + image[0] : person.image;
    return `<span class="calendar-portrait" style="--portrait-position:${image?.[1] || "center"}"><span class="calendar-portrait-fallback" aria-hidden="true">${esc(person.name.slice(0, 2))}</span>${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" width="160" height="160" referrerpolicy="no-referrer">` : ""}</span>`;
  }
  function mapTarget(subject) {
    const href = window.RoamCharacterSearch?.mapHref?.(subject) || "";
    if (!href.startsWith("#/map?")) return null;
    const work = new URLSearchParams(href.slice(6)).get("work");
    return work && work !== "general" && workInfo(work) ? { href, work } : null;
  }
  function officialBirthday(item) {
    if (!item) return undefined;
    const normalize = (name) => String(name ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
    const names = [normalize(item.name), normalize(item.original)].filter(Boolean);
    const families = new Set(
      (Array.isArray(item.subjects) ? item.subjects : [])
        .map((subject) => mapTarget(subject)?.work)
        .filter(Boolean),
    );
    return D.birthdays.find((person) =>
      families.has(person.work) &&
      [person.name, ...(originalNames[person.id] || [])]
        .some((name) => names.includes(normalize(name))),
    );
  }
  function birthdayRecord(item) {
    const known = item.subjects.find((subject) => mapTarget(subject)),
      selected = known || item.subjects[0],
      target = known && mapTarget(known);
    return {
      id: "bgm-" + item.id,
      characterId: item.id,
      name: item.name,
      image: item.image,
      work: target?.work || "general",
      workTitle: selected?.title || selected?.original || "",
      mapHref: target?.href || "",
      ...item.birthday,
    };
  }
  function readBirthdayItems() {
    const stored = A.read(birthdayStorage, []), unique = new Map();
    for (const row of Array.isArray(stored) ? stored : []) {
      const item = Model.birthdayItem(row);
      if (item && !officialBirthday(item)) unique.set(item.id, item);
    }
    return [...unique.values()];
  }
  function manualBirthdays() {
    const rows = A.read(manualBirthdayStorage, []);
    return (Array.isArray(rows) ? rows : []).flatMap((row) => {
      if (!row || !/^manual-[a-f0-9-]{36}$/.test(row.id) || typeof row.name !== "string" ||
          !row.name.trim() || !Model.birthdayDate(row, 2000)) return [];
      return [{ id: row.id, name: row.name.slice(0, 40), work: "general",
        workTitle: typeof row.workTitle === "string" ? row.workTitle.slice(0, 60) : "",
        month: row.month, day: row.day, manual: true }];
    });
  }

  function mapLink(event, day) {
    return "#/map?" + new URLSearchParams({ event: event.id, date: day });
  }
  function calendarHeader(panel) {
    const tabs = [["calendar", "月历"], ["upcoming", "近期活动"], ["birthdays", "生日簿"]];
    return `<header class="page-title calendar-heading">
      <h1 class="editorial-title" data-title-art="calendar">活动<span class="title-accent">日历</span></h1>
      <a class="calendar-map-link" href="#/map"><span>活动地图</span> ${A.icon("right")}</a>
    </header>
    <nav class="hub-calendar-tabs" aria-label="日历栏目">
      <div class="calendar-views">
        ${tabs.map(([id, label]) => `<a data-calendar-panel="${id}" href="#/calendar${id === "calendar" ? "" : `?panel=${id}`}"${id === panel ? ' aria-current="page"' : ""}>${label}</a>`).join("")}
      </div>
      ${panel === "upcoming" ? "" : `<button class="text-button calendar-export-action" id="export-calendar" type="button" aria-label="导出本月日历"${panel === "birthdays" ? " hidden" : ""}><span>导出日历</span>${A.icon("download")}</button>`}
    </nav>`;
  }
  function syncCalendarLinks(container, panel, { city, work, date, scope, kind, period }) {
    const filters = new URLSearchParams();
    if (city && city !== "all") filters.set("city", city);
    if (work && work !== "all") filters.set("work", work);
    const map = new URLSearchParams(filters);
    map.set("city", city || "all");
    const onDay = panel !== "birthdays" && kind !== "birthday" && Model.validDate(date);
    if (onDay) map.set("date", date);
    const mapLink = $(".calendar-map-link", container);
    mapLink.href = "#/map?" + map;
    $("span", mapLink).textContent = onDay ? "在地图上看当天活动" : "活动地图";
    if (scope === "saved") filters.set("scope", scope);
    for (const link of $$("[data-calendar-panel]", container)) {
      const view = link.dataset.calendarPanel;
      const query = new URLSearchParams(filters);
      if (view !== "calendar") query.set("panel", view);
      if (date && (view !== "upcoming" || panel === "upcoming")) query.set("date", date);
      if (view === "upcoming" && period === "weekend") query.set("period", period);
      if (view !== "upcoming" && kind && kind !== "all") query.set("kind", kind);
      link.href = "#/calendar" + (query.size ? "?" + query : "");
      if (panel === view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }
  function mount(container) {
    const params = A.routeParams();
    if (params.get("panel") === "upcoming") {
      container.innerHTML = `<section class="calendar-page wrap hub-calendar-page">${calendarHeader("upcoming")}<div id="calendar-visit-guide"></div></section>`;
      const stopTabRail = motion.followTabs($(".calendar-views", container));
      const dispose = window.RoamVisitGuide.mount($("#calendar-visit-guide", container), params,
        (filters) => syncCalendarLinks(container, "upcoming", filters));
      return () => {
        stopTabRail();
        dispose?.();
      };
    }
    const mapState = window.RoamMapState;
    const requestedCity = mapState.parse(params, { cities: D.events.map((event) => event.city) }).city;
    let cityScope = requestedCity && requestedCity !== "all" ? requestedCity : "";
    const requestedEvent = params.get("event");
    let agendaTarget = Model.validDate(params.get("date")) &&
      mapState.publicEventId(requestedEvent) ? requestedEvent : null;
    let revealTarget = Boolean(agendaTarget);
    const now = new Date();
    let year = now.getFullYear(),
      month = now.getMonth(),
      day = iso(now),
      work = workInfo(params.get("work"))
        ? params.get("work")
        : "all",
      kind = ["event", "birthday"].includes(params.get("kind"))
        ? params.get("kind")
        : "all",
      panel = params.get("panel") === "birthdays" ? "birthdays" : "calendar",
      compactView = params.get("view") === "agenda" ? "agenda" : "month",
      scope = params.get("scope") === "saved" ? "saved" : "all",
      data = { items: [], sources: [], updatedAt: null },
      activityData = { items: [], sources: [], updatedAt: null };
    let alive = true,
      pollTimer = null,
      requestId = 0,
      agendaPage = 0,
      searchId = params.get("character"),
      stopSearch;
    let eventSearchLimit = 5, activityRead = false;
    let savedBirthdays = readBirthdayItems(), manual = manualBirthdays(),
      birthdays = [...D.birthdays, ...savedBirthdays.map(birthdayRecord), ...manual];
    const targetBirthday = birthdays.find(
      (person) => person.id === params.get("birthday"),
    );
    const renderedMarkup = new WeakMap();
    function updateHTML(selector, html) {
      const target = $(selector, container);
      if (renderedMarkup.get(target) === html) return false;
      target.innerHTML = html;
      renderedMarkup.set(target, html);
      return true;
    }
    if (Model.validDate(params.get("date"))) {
      const date = new Date(`${params.get("date")}T12:00:00`);
      year = date.getFullYear();
      month = date.getMonth();
      day = iso(date);
    } else if (targetBirthday) {
      day = Model.nextBirthday(targetBirthday, iso(now));
      year = Number(day.slice(0, 4));
      month = targetBirthday.month - 1;
    }
    container.innerHTML = `
      <section class="calendar-page wrap hub-calendar-page">
        ${calendarHeader(panel)}
        <div class="filter-bar">
          <label class="calendar-city-field" id="calendar-city-field"><span class="sr-only">按城市筛选活动</span><select id="calendar-city"><option value="">全部城市</option></select></label>
          <label class="sr-only" for="calendar-work">按作品筛选</label>
          <select id="calendar-work"></select>
          <div class="calendar-kind-buttons" role="group" aria-label="显示类型">
            <button class="text-button" type="button" data-calendar-kind="all" aria-pressed="true">全部</button>
            <button class="text-button" type="button" data-calendar-kind="event" aria-pressed="false">线下活动</button>
            <button class="text-button" type="button" data-calendar-kind="birthday" aria-pressed="false">角色生日</button>
          </div>
          <label class="calendar-kind-field" id="calendar-kind-field"><span class="sr-only">显示类型</span><select id="calendar-kind"><option value="all">全部类型</option><option value="event">线下活动</option><option value="birthday">角色生日</option></select></label>
          <div class="calendar-search-tools">
            <form class="calendar-event-search" id="calendar-event-search" role="search" aria-label="查找活动">
              ${A.icon("search")}<label class="sr-only" for="calendar-event-query">按名称、场馆或城市查找活动</label>
              <input id="calendar-event-query" type="search" placeholder="搜活动、场馆或城市" autocomplete="off" enterkeyhint="search" maxlength="60" aria-controls="calendar-event-results">
              <button type="button" id="calendar-clear-query" aria-label="清空活动搜索" hidden>清空</button>
            </form>
            <button class="calendar-scope-toggle" id="calendar-scope" type="button" aria-label="只看已收藏的活动" aria-pressed="${scope === "saved"}" title="只看已收藏的活动">${A.icon("heart")}<span>只看收藏</span></button>
          </div>
        </div>
        <section class="calendar-event-results" id="calendar-event-results" aria-label="活动搜索结果" hidden>
          <button type="button" class="calendar-search-city" id="calendar-search-city" hidden>${A.icon("map")}<span></span>${A.icon("right")}</button>
          <p class="calendar-search-count" id="calendar-search-count" role="status"></p>
          <ul id="calendar-search-list"></ul>
          <button type="button" class="text-button calendar-search-more" id="calendar-search-more" hidden>再看一些 ${A.icon("right")}</button>
        </section>
        <div class="calendar-layout" data-mobile-view="${compactView}" data-motion-panel>
          <div class="calendar-card">
            <div class="month-header"><h2 id="month-label" data-motion-title></h2><div class="month-controls">
              <button type="button" id="calendar-prev" aria-label="上个月">${A.icon("left")}</button>
              <button type="button" id="calendar-today">今天</button>
              <button type="button" id="calendar-next" aria-label="下个月">${A.icon("right")}</button>
            </div></div>
            <button class="calendar-open-day" id="calendar-open-day" type="button">
              <span><time></time><small></small></span><span>看日程 ${A.icon("right")}</span>
            </button>
            <div class="calendar-weekdays" aria-hidden="true">${["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((text, index) => `<span${index > 4 ? ' class="weekend"' : ""}>${text}</span>`).join("")}</div>
            <div class="calendar-grid" id="calendar-grid" role="group" aria-label="选择日期"></div>
            <div class="calendar-legend"><span><i></i>线下活动</span><span><i></i>角色生日</span></div>
            <section id="calendar-month-birthdays" class="calendar-month-birthdays" aria-label="本月生日"></section>
          </div>
          <aside class="agenda-panel" aria-labelledby="agenda-date">
            <header class="agenda-heading">
              <div><h2 id="agenda-date" tabindex="-1"></h2><p class="agenda-summary" id="agenda-summary"></p></div>
              <div class="agenda-mobile-actions" role="group" aria-label="浏览日程日期">
                <button class="calendar-mobile-switch" type="button" data-calendar-mobile="month" aria-label="返回月历">${A.icon("calendar")} <span>月历</span></button>
                <button type="button" class="calendar-day-step" data-agenda-day="-1" aria-label="前一天">${A.icon("left")}</button>
                <button type="button" class="calendar-day-step" data-agenda-day="1" aria-label="后一天">${A.icon("right")}</button>
              </div>
            </header>
            <a class="calendar-trip-link" id="calendar-trip-link" href="#/map?trip=1" hidden>${A.icon("map")} 看巡礼清单 ${A.icon("right")}</a>
            <div id="agenda-items" class="agenda-items" aria-live="polite"></div>
          </aside>
        </div>
        <section class="birthday-directory" data-motion-panel hidden>
          <div class="section-heading"><h2 data-motion-title>角色生日</h2><span id="birthday-catalog-count"></span></div>
          <div class="calendar-character-search" id="birthday-character-search"></div>
          <details class="birthday-manual" id="birthday-manual">
            <summary>手动添加生日</summary>
            <form id="birthday-manual-form">
              <label>角色名<input name="person" type="text" maxlength="40" required></label>
              <label>作品名<input name="work" type="text" maxlength="60" placeholder="选填"></label>
              <label>月<input name="month" type="number" min="1" max="12" required></label>
              <label>日<input name="day" type="number" min="1" max="31" required></label>
              <button type="submit" class="button small solid">添加到生日簿</button>
            </form>
          </details>
          <p id="birthday-status" class="birthday-status" role="status"></p>
          <div class="birthday-directory-grid" id="birthday-directory"></div>
        </section>
        <footer class="calendar-data-status">
          <div class="feed-actions">
            <div class="calendar-refresh-status" id="calendar-refresh-status">
              <p class="feed-state" id="feed-state" role="status">正在读取日程…</p>
              <div class="map-journey-meter" hidden><progress class="roam-progress" aria-label="日程更新进度"></progress><span aria-hidden="true"></span></div>
            </div>
            <button class="button small outline" id="refresh-feed" type="button">更新日程 ${A.icon("refresh")}</button>
          </div>
          <details class="source-health"><summary>日程来源</summary><p class="source-note">收录公开公告中日期明确的活动 <a id="calendar-intel-link" class="text-link" href="#/library">查看官方消息 ${A.icon("right")}</a></p><div id="source-health" class="health-items"></div></details>
        </footer>
      </section>`;

    function portraitError(event) {
      if (event.target.matches?.(".calendar-portrait img")) event.target.remove();
    }
    container.addEventListener("error", portraitError, true);

    const calendarLayout = $(".calendar-layout", container);
    const birthdayPane = $(".birthday-directory", container);
    const calendarGrid = $("#calendar-grid", container);
    const agendaHeading = $("#agenda-date", container);
    const monthHeading = $("#month-label", container);
    const stopTabRail = motion.followTabs($(".calendar-views", container));
    const agendaItems = $("#agenda-items", container);
    const eventSearch = $("#calendar-event-search", container);
    const searchTools = $(".calendar-search-tools", container);
    const cityField = $("#calendar-city", container);
    const scopeButton = $("#calendar-scope", container);
    const dayShortcut = $("#calendar-open-day", container);
    const eventQuery = $("#calendar-event-query", container);
    const eventResults = $("#calendar-event-results", container);
    const cityShortcut = $("#calendar-search-city", container);
    const clearQuery = $("#calendar-clear-query", container);
    const compactCalendar = matchMedia("(max-width:700px)");
    let calendarMotion = null;
    function stopCalendarMotion() {
      calendarMotion?.cancel();
      calendarMotion = null;
    }
    function slideCalendar(target, direction) {
      stopCalendarMotion();
      if (direction) calendarMotion = motion.reveal(target, {
        scope: "section", direction: Math.sign(direction), distance: 12, duration: 235,
      });
    }
    A.motion.addEventListener("change", stopCalendarMotion);
    compactCalendar.addEventListener("change", stopCalendarMotion);
    function mobileView(value, scroll = false) {
      if (compactView !== value) {
        compactView = value;
        calendarLayout.dataset.mobileView = value;
        if (compactCalendar.matches) slideCalendar(value === "agenda" ? $(".agenda-panel", calendarLayout) : calendarGrid,
          value === "agenda" ? 1 : -1);
        else stopCalendarMotion();
      }
      if (scroll && compactCalendar.matches)
        calendarLayout.scrollIntoView({ block: "start", behavior: "instant" });
    }
    $("[data-calendar-mobile]", container).addEventListener("click", () => {
      mobileView("month", true);
      syncAddress();
      $(`[data-day="${day}"]`, calendarGrid)?.focus({ preventScroll: true });
    });
    dayShortcut.addEventListener("click", () => {
      mobileView("agenda", true);
      agendaHeading.focus({ preventScroll: true });
      syncAddress();
    });
    for (const button of $$("[data-agenda-day]", container)) {
      button.onclick = () => {
        const direction = Number(button.dataset.agendaDay);
        const date = new Date(`${day}T12:00:00`);
        date.setDate(date.getDate() + direction);
        chooseDate(iso(date));
      };
    }
    let savedIds = [], savedRecords = [], savedSignature = null,
      sourceCache = null, viewCache = null;
    function readSaved() {
      const ids = A.read("events", []), records = A.read("map-event-records", []);
      const nextIds = [...new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [])].sort();
      const nextRecords = Array.isArray(records) ? records : [];
      const signature = JSON.stringify([nextIds, nextRecords]);
      if (signature === savedSignature) return false;
      savedSignature = signature;
      savedIds = nextIds;
      savedRecords = nextRecords;
      sourceCache = null;
      viewCache = null;
      return true;
    }
    function allEvents() {
      if (sourceCache?.activities === activityData)
        return sourceCache.events;
      const saved = new Set(savedIds);
      const records = savedRecords.filter((record) => record && saved.has(record.id));
      const catalog = records.length ? eventCatalog.restore(D.events, records) : D.events;
      const events = eventCatalog.fromSnapshot(catalog, activityData);
      sourceCache = { activities: activityData, events };
      return events;
    }
    function renderCities() {
      const cities = new Set(allEvents().map((event) => event.city).filter(Boolean));
      if (cityScope) cities.add(cityScope);
      const options = [...cities].sort((a, b) => a.localeCompare(b, "zh-Hans-CN"))
        .map((city) => `<option value="${esc(city)}">${esc(city)}</option>`).join("");
      updateHTML("#calendar-city", '<option value="">全部城市</option>' + options);
      cityField.value = cityScope;
    }
    function calendarView() {
      const events = allEvents();
      if (viewCache?.events === events && viewCache.work === work && viewCache.kind === kind && viewCache.scope === scope && viewCache.city === cityScope)
        return viewCache.view;
      const matchesWork = Works.matcher(work);
      const localEvents = events.filter((event) => (!cityScope || event.city === cityScope) && matchesWork(event));
      const view = Model.project({ events: localEvents, birthdays: birthdays.filter(matchesWork),
        kind, savedIds: scope === "saved" ? savedIds : null });
      viewCache = { events, work, kind, scope, city: cityScope, view };
      return view;
    }
    function saveEventButton(event) {
      if (!mapState.publicEventId(event.id)) return "";
      const saved = savedIds.includes(event.id);
      return `<button type="button" class="calendar-save-event" data-calendar-save="${esc(event.id)}" aria-pressed="${saved}" aria-label="收藏活动 ${esc(event.title)}">${A.icon("heart", saved)} ${saved ? "已收藏" : "收藏"}</button>`;
    }
    function toggleSavedEvent(event) {
      const stored = A.read("events", []);
      const ids = Array.isArray(stored) ? stored : [];
      const saved = ids.includes(event.id);
      const next = saved ? ids.filter((id) => id !== event.id) : [...ids, event.id];
      const recordsKey = "roam.map-event-records";
      let previous = null, changedRecords = false;
      try {
        if (event.live && !saved) {
          previous = localStorage.getItem(recordsKey);
          const records = eventCatalog.restore([], A.read("map-event-records", []))
            .filter((row) => row.id !== event.id);
          records.unshift(event);
          localStorage.setItem(recordsKey, JSON.stringify(records.slice(0, 100)));
          changedRecords = true;
        }
        localStorage.setItem("roam.events", JSON.stringify(next));
      } catch {
        if (changedRecords) {
          try {
            if (previous === null) localStorage.removeItem(recordsKey);
            else localStorage.setItem(recordsKey, previous);
          } catch {
            // The itinerary still uses the previously saved IDs.
          }
        }
        A.toast("暂时无法更新收藏，请稍后再试");
        return;
      }
      readSaved();
      renderMonth();
      renderEventSearch();
      A.toast(saved ? "已取消收藏" : "已收藏活动");
    }
    function saveFrom(target) {
      if (!target) return;
      const event = eventCatalog.find(allEvents(), target.dataset.calendarSave);
      if (event) toggleSavedEvent(event);
    }
    function addCalendarTopic(control) {
      if (!control) return;
      const id = control.dataset.calendarTopic;
      const birthday = control.dataset.topicKind === "birthday";
      const record = birthday ? birthdays.find((person) => person.id === id) : eventCatalog.find(allEvents(), id);
      if (!record) return;
      if (!birthday) window.RoamMapSavedPlaces.rememberEvent(record);
      window.RoamCustomTopics.openPicker(birthday ? "birthday" : "event", record);
    }
    agendaItems.addEventListener("click", (event) => {
      const link = event.target.closest("a.agenda-map");
      const id = link?.closest(".agenda-entry")?.dataset.agendaId;
      if (id?.startsWith("event:") && !event.button && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        agendaTarget = id.slice("event:".length);
        syncAddress();
      }
      saveFrom(event.target.closest("[data-calendar-save]"));
      addCalendarTopic(event.target.closest("[data-calendar-topic]"));
    });
    function renderEventSearch() {
      const query = eventQuery.value.trim();
      clearQuery.hidden = !eventQuery.value;
      eventResults.hidden = !query || searchTools.hidden;
      if (eventResults.hidden) return;
      const { total, rows } = Model.searchEvents(calendarView().events, query, {
        day, today: A.today(), limit: eventSearchLimit,
      });
      const cityName = (name) => name.normalize("NFKC").trim().toLowerCase().replace(/[市县]$/, "");
      const normalized = cityName(query);
      const cities = [...cityField.options].filter(({ value }) => value && cityName(value) === normalized);
      const cityMatch = cities.length === 1 ? cities[0].value : "";
      cityShortcut.hidden = !cityMatch || cityMatch === cityScope;
      cityShortcut.dataset.city = cityMatch;
      $("span", cityShortcut).textContent = cityMatch ? `查看${cityMatch}日程` : "";
      const count = $("#calendar-search-count", eventResults);
      count.hidden = !total && !cityShortcut.hidden;
      const state = total ? `找到 ${total} 场活动` : activityRead
        ? "当前筛选下暂无匹配，可调整城市、作品或关键词"
        : "正在加载活动日程…";
      if (count.textContent !== state) count.textContent = state;
      const more = $("#calendar-search-more", eventResults);
      more.hidden = total <= rows.length;
      const active = document.activeElement;
      const control = ["calendarSearchHit", "calendarSave"].find((key) =>
        eventResults.contains(active) && active.dataset[key],
      );
      const changed = updateHTML("#calendar-search-list", rows.map(({ event, date }) => {
        const place = event.venue === event.city ? event.city : `${event.city} · ${event.venue}`;
        const changedSchedule = Model.eventChange(event);
        return `<li class="calendar-search-row">
          <button type="button" class="calendar-search-hit" data-calendar-search-hit="${esc(event.id)}" data-date="${date}">
            <strong>${esc(event.title)}</strong><span class="calendar-result-meta"><span>${esc(place)}</span><span class="calendar-result-date">${esc(eventDateLabel(event))}${changedSchedule ? " · " + changedSchedule : ""} ${A.icon("right")}</span></span>
          </button>${saveEventButton(event)}</li>`;
      }).join(""));
      if (changed && control) {
          const selector = control === "calendarSearchHit" ? "[data-calendar-search-hit]" : "[data-calendar-save]";
        const replacement = $$(selector, eventResults).find((button) => button.dataset[control] === active.dataset[control]);
        (replacement || eventQuery).focus({ preventScroll: true });
      }
      if (more === active && more.hidden) $$(".calendar-search-hit", eventResults).at(-1)?.focus({ preventScroll: true });
    }
    function clearEventSearch() {
      eventQuery.value = "";
      eventSearchLimit = 5;
      renderEventSearch();
    }
    cityShortcut.addEventListener("click", () => {
      const city = cityShortcut.dataset.city;
      if (!city) return;
      clearEventSearch();
      applyCity(city);
      cityField.focus({ preventScroll: true });
    });
    eventSearch.addEventListener("submit", (event) => {
      event.preventDefault();
      renderEventSearch();
      $(".calendar-search-hit", eventResults)?.focus();
    });
    function queryChanged(event) {
      if (event.isComposing) return;
      eventSearchLimit = 5;
      renderEventSearch();
    }
    eventQuery.addEventListener("input", queryChanged);
    eventQuery.addEventListener("compositionend", queryChanged);
    clearQuery.addEventListener("click", () => {
      clearEventSearch();
      eventQuery.focus();
    });
    for (const control of [eventSearch, eventResults]) {
      control.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || event.isComposing || eventResults.hidden) return;
        event.preventDefault();
        clearEventSearch();
        eventQuery.focus();
      });
    }
    eventResults.addEventListener("click", (event) => {
      const hit = event.target.closest("[data-calendar-search-hit]");
      if (hit) {
        const item = eventCatalog.find(allEvents(), hit.dataset.calendarSearchHit);
        if (item) openEvent(item, Model.eventDay(item, day, A.today()));
      } else saveFrom(event.target.closest("[data-calendar-save]"));
    });
    $("#calendar-search-more", eventResults).addEventListener("click", () => {
      const count = $$(".calendar-search-hit", eventResults).length;
      eventSearchLimit += 5;
      renderEventSearch();
      $$(".calendar-search-hit", eventResults)[count]?.focus({ preventScroll: true });
    });
    const birthdaySearch = $("#birthday-character-search", container),
      birthdayStatus = $("#birthday-status", container),
      directory = $("#birthday-directory", container);
    function updatePeople() {
      birthdays = [...D.birthdays, ...savedBirthdays.map(birthdayRecord), ...manual];
      viewCache = null;
    }
    function setBirthdayItems(items) {
      if (JSON.stringify(items) === JSON.stringify(savedBirthdays)) return false;
      savedBirthdays = items;
      updatePeople();
      return true;
    }
    function saveManual(items) {
      try { localStorage.setItem("roam." + manualBirthdayStorage, JSON.stringify(items)); }
      catch { birthdayStatus.textContent = "暂时无法保存生日簿"; return false; }
      manual = manualBirthdays();
      updatePeople();
      return true;
    }
    $("#birthday-manual-form", container).onsubmit = (event) => {
      event.preventDefault();
      const form = event.currentTarget, fields = new FormData(form);
      const name = String(fields.get("person")).trim(), workTitle = String(fields.get("work")).trim();
      const month = Number(fields.get("month")), day = Number(fields.get("day"));
      if (!name || !Model.birthdayDate({ month, day }, 2000)) {
        birthdayStatus.textContent = "请填写角色名和有效的生日日期";
        return;
      }
      const id = "manual-" + crypto.randomUUID();
      if (!saveManual([...manualBirthdays(), { id, name, workTitle, month, day }])) return;
      form.reset();
      $("#birthday-manual").open = false;
      work = "all";
      workFilter.set(work);
      birthdayStatus.textContent = `已把${name}加入生日簿`;
      renderAll();
      syncAddress();
      $(`[data-person="${id}"]`, directory)?.focus({ preventScroll: true });
    };
    function saveBirthdayItems(items) {
      try {
        localStorage.setItem("roam." + birthdayStorage, JSON.stringify(items));
      } catch {
        birthdayStatus.textContent = "浏览器暂时无法保存生日簿，请重试";
        return false;
      }
      if (setBirthdayItems(items)) {
        renderMonth();
        renderBirthdays();
      }
      return true;
    }
    function addBirthday(row) {
      const official = officialBirthday(row);
      if (official) {
        birthdayStatus.textContent = `${official.name}已经在生日簿里，日期来自作品官方`;
        return true;
      }
      const item = Model.birthdayItem(row);
      if (!item) {
        birthdayStatus.textContent = "还没有找到有出处的生日";
        return false;
      }
      const items = readBirthdayItems();
      if (items.some((entry) => entry.id === item.id)) {
        if (setBirthdayItems(items)) {
          renderMonth();
          renderBirthdays();
        }
        birthdayStatus.textContent = `${item.name}已在生日簿`;
        return true;
      }
      if (!saveBirthdayItems([...items, item])) return false;
      const hidden = !Works.matches(work, birthdayRecord(item));
      birthdayStatus.textContent = `已把${item.name}加入生日簿${hidden ? "，切回全部作品即可查看" : ""}`;
      return true;
    }
    function mountBirthdaySearch() {
      if (stopSearch) return;
      if (!window.RoamCharacterSearch?.mount) {
        birthdaySearch.textContent = "暂时无法打开角色搜索，请刷新后重试";
        return;
      }
      stopSearch = window.RoamCharacterSearch.mount(birthdaySearch, {
        initialId: searchId,
        onChange({ id }) {
          searchId = id ? String(id) : "";
          if (panel === "birthdays") syncAddress();
        },
        onAddBirthday: addBirthday,
        isBirthdaySaved: (item) =>
          Boolean(officialBirthday(item)) || savedBirthdays.some((row) => row.id === item?.id),
        resolveBirthday(item) {
          const official = officialBirthday(item);
          return official
            ? { month: official.month, day: official.day, source: official.source, sourceName: "作品官方" }
            : item?.birthday || null;
        },
        resolvePortrait(item) {
          const image = portraits[officialBirthday(item)?.id]?.[0];
          return image ? "assets/media/" + image : "";
        },
      });
    }
    function birthdayMapHref(person) {
      const known = person.work !== "general" ? workInfo(person.work)
        : Works.options("calendar", work).find((item) => item.id !== "general" && Works.matches(item.id, person));
      if (!known || !allEvents().some(Works.matcher(known.id))) return "";
      return person.mapHref || "#/map?" + new URLSearchParams({ work: known.id });
    }
    readSaved();
    function updateCalendarControls() {
      const activityView = panel === "calendar" && kind !== "birthday";
      $("#calendar-city-field").hidden = !activityView;
      cityField.disabled = kind === "birthday";
      scopeButton.setAttribute("aria-pressed", String(scope === "saved"));
      searchTools.hidden = !activityView;
      $(".calendar-data-status", container).hidden = !activityView;
      eventQuery.placeholder = cityScope ? `在${cityScope}搜活动或场馆` : "搜活动、场馆或城市";
      syncCalendarLinks(container, panel, { city: cityScope, work, date: day, scope, kind });
    }
    function syncAddress() {
      const query = new URLSearchParams();
      query.set("date", day);
      if (cityScope) query.set("city", cityScope);
      if (work !== "all") query.set("work", work);
      if (kind !== "all") query.set("kind", kind);
      if (scope !== "all") query.set("scope", scope);
      if (panel === "birthdays") {
        query.set("panel", panel);
        if (searchId) query.set("character", searchId);
      }
      if (compactView === "agenda") query.set("view", compactView);
      if (agendaTarget) query.set("event", agendaTarget);
      history.replaceState(history.state, "", `#/calendar?${query}`);
      updateCalendarControls();
    }
    function showPanel(value, sync = true) {
      panel = value === "birthdays" ? "birthdays" : "calendar";
      calendarLayout.hidden = panel !== "calendar";
      birthdayPane.hidden = panel !== "birthdays";
      $(".calendar-kind-buttons").hidden = panel !== "calendar";
      $("#calendar-kind-field").hidden = panel !== "calendar";
      $("#export-calendar").hidden = panel !== "calendar";
      updateCalendarControls();
      renderEventSearch();
      if (panel === "birthdays") mountBirthdaySearch();
      if (sync) syncAddress();
    }
    for (const link of $$('[data-calendar-panel]:not([data-calendar-panel="upcoming"])', container)) {
      link.addEventListener("click", (event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const next = link.dataset.calendarPanel;
        if (next !== panel) motion.section(container, () => showPanel(next), next === "birthdays" ? 1 : -1);
      });
    }
    showPanel(panel, false);
    function chooseDate(value, { focus = false, details = false, birthdayId = "", eventId = "" } = {}) {
      if (!Model.validDate(value)) return;
      const previous = day;
      const openedAgenda = compactView === "agenda";
      const date = new Date(`${value}T12:00:00`);
      const direction = (date.getFullYear() - year) * 12 + date.getMonth() - month;
      if (eventId) {
        agendaTarget = eventId;
        revealTarget = true;
      } else if (day !== value) agendaTarget = null;
      day = value;
      if (!agendaTarget) {
        const position = birthdayId
          ? forDate(value).findIndex((item) => item.calendarType === "birthday" && item.id === birthdayId)
          : 0;
        agendaPage = Math.floor(Math.max(0, position) / agendaPageSize);
      }
      year = date.getFullYear();
      month = date.getMonth();
      renderMonth();
      if (details && compactCalendar.matches) {
        mobileView("agenda", true);
        if (!eventId) agendaHeading.focus({ preventScroll: true });
      } else {
        if (direction && (!compactCalendar.matches || compactView === "month")) slideCalendar(calendarGrid, direction);
        if (focus) $(`[data-day="${day}"]`, calendarGrid)?.focus({ preventScroll: true });
      }
      if (previous !== day && (!compactCalendar.matches && !direction || compactCalendar.matches && openedAgenda))
        slideCalendar(agendaItems, day < previous ? -1 : 1);
      syncAddress();
    }
    function openEvent(event, value) {
      if (!mapState.publicEventId(event.id)) return;
      clearEventSearch();
      chooseDate(value, { details: true, eventId: event.id });
      const row = $(`[data-agenda-id="${CSS.escape("event:" + event.id)}"]`, agendaItems);
      const target = row || agendaHeading;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", behavior: A.motion.matches ? "instant" : "smooth" });
    }
    function selectKind(value) {
      if (kind !== value) agendaTarget = null;
      kind = value;
      agendaPage = 0;
      $("#calendar-kind").value = kind;
      $$("[data-calendar-kind]", container).forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.calendarKind === kind),
        ),
      );
    }
    function intelHref() {
      return work === "all" ? "#/library" : "#/library?work=" + encodeURIComponent(work);
    }
    function forDate(value) {
      return calendarView().forDate(value);
    }
    function renderMonth() {
      const focusedDay = document.activeElement?.dataset.day;
      const focusedPerson = document.activeElement?.dataset.monthPerson;
      const monthLabel = `<span class="calendar-year">${year}年</span><span class="calendar-month"><b>${month + 1}</b><span>月</span></span>`;
      const previousMonth = monthHeading.dataset.displayMonth;
      const currentMonth = year * 12 + month;
      if (updateHTML("#month-label", monthLabel)) {
        monthHeading.setAttribute("aria-label", `${year}年${month + 1}月`);
        monthHeading.dataset.displayMonth = currentMonth;
        if (previousMonth) motion.text(monthHeading, { direction: Math.sign(currentMonth - Number(previousMonth)) });
      }
      const first = new Date(year, month, 1);
      const offset = (first.getDay() + 6) % 7;
      const start = new Date(year, month, 1 - offset);
      const today = A.today();
      const view = calendarView();
      const cells = [];
      const cellsInMonth = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7;
      for (let index = 0; index < cellsInMonth; index++) {
        const date = new Date(start);
        date.setDate(start.getDate() + index);
        const value = iso(date),
          items = view.forDate(value);
        const events = items.filter((item) => item.calendarType === "event");
        const people = items.filter((item) => item.calendarType === "birthday");
        const birthdayNames = people.map((person) => person.name).join("、");
        const description = [events.length ? `${events.length}场活动` : "", people.length ? `${birthdayNames}生日` : ""].filter(Boolean).join("，") || "无日程";
        cells.push(
          `<button type="button" class="calendar-day ${date.getMonth() !== month ? "outside" : ""} ${date.getDay() === 0 || date.getDay() === 6 ? "weekend" : ""} ${value === today ? "is-today" : ""}" data-day="${value}" tabindex="-1" ${value === today ? 'aria-current="date"' : ""} aria-label="${value}，${esc(description)}" aria-pressed="false"><span class="calendar-day-number">${date.getDate()}</span><span class="day-marks" aria-hidden="true">${events.length ? `<small class="day-event-count" title="${esc(events.slice(0, 3).map((event) => event.title).join("\n"))}">${events.length}<span>场</span></small>` : ""}${people.length ? `<small class="birthday-mark" title="${esc(birthdayNames)}的生日"><span class="birthday-mark-name">${esc(people.length === 1 ? people[0].name : `${people.length} 位角色`)}</span><span class="birthday-mark-short">生日</span></small>` : ""}</span></button>`,
        );
      }
      const monthRebuilt = updateHTML("#calendar-grid", cells.join(""));
      const previous = $(".calendar-day.selected", calendarGrid);
      const selected = $(`[data-day="${day}"]`, calendarGrid);
      if (previous !== selected) {
        if (previous) {
          previous.classList.remove("selected");
          previous.setAttribute("aria-pressed", "false");
          previous.tabIndex = -1;
        }
        if (selected) {
          selected.classList.add("selected");
          selected.setAttribute("aria-pressed", "true");
          selected.tabIndex = 0;
        }
      }
      renderAgenda();
      renderMonthBirthdays();
      if (focusedDay && monthRebuilt)
        $(`[data-day="${focusedDay}"]`, calendarGrid)?.focus({ preventScroll: true });
      else if (focusedPerson && !document.activeElement?.dataset.monthPerson)
        $(`[data-month-person="${focusedPerson}"]`)?.focus({ preventScroll: true });
    }
    function renderMonthBirthdays() {
      const matchesWork = Works.matcher(work);
      const people = kind === "event" ? [] : birthdays
        .filter((person) => person.month === month + 1 && matchesWork(person))
        .map((person) => ({ ...person, date: Model.birthdayDate(person, year) }))
        .filter((person) => person.date)
        .sort((a, b) => a.day - b.day);
      $("#calendar-month-birthdays").hidden = !people.length;
      const html = people.length ? `<h3>本月生日</h3><div class="calendar-birthday-shortcuts">${people.map(({ date, ...person }) =>
        `<button type="button" data-month-person="${person.id}" data-month-date="${date}" aria-label="${esc(person.name)}的生日，${date}" aria-pressed="${date === day}">${portrait(person)}<span><strong>${esc(person.name)}</strong><time datetime="${date}">${person.month}月${person.day}日</time></span></button>`,
      ).join("")}</div>` : "";
      if (!updateHTML("#calendar-month-birthdays", html)) return;
      $$("[data-month-date]", container).forEach((button) =>
        button.addEventListener("click", () =>
          chooseDate(button.dataset.monthDate, { focus: true, details: true, birthdayId: button.dataset.monthPerson })),
      );
    }
    function renderAgenda() {
      const active = document.activeElement,
        entry = active?.closest(".agenda-entry"),
        focusedLink = entry && active.tagName === "A"
          ? active.getAttribute("href")
          : null;
      const focusedEntry = entry && (active === entry || focusedLink || active.hasAttribute("data-calendar-save"));
      const focusedPage = ["agenda-prev", "agenda-next"].includes(
        document.activeElement?.id,
      )
        ? document.activeElement.id
        : null;
      const value = new Date(day + "T12:00:00");
      const weekday = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][value.getDay()];
      const heading = `<span class="agenda-date-number">${value.getDate()}</span><span class="agenda-date-context">${value.getMonth() + 1}月 <small>${weekday}</small></span>`;
      const previousDay = agendaHeading.dataset.agendaDate;
      updateHTML("#agenda-date", heading);
      if (previousDay !== day) {
        agendaHeading.setAttribute("aria-label", `${value.getFullYear()}年${value.getMonth() + 1}月${value.getDate()}日，${weekday}`);
        agendaHeading.dataset.agendaDate = day;
        if (previousDay) motion.text(agendaHeading, { direction: day < previousDay ? -1 : 1 });
      }
      const items = forDate(day);
      const eventCount = items.filter((item) => item.calendarType === "event").length;
      const birthdayCount = items.length - eventCount;
      const summary = [eventCount ? `${eventCount} 场活动` : "", birthdayCount ? `${birthdayCount} 位角色生日` : ""].filter(Boolean).join(" · ") || "暂无安排";
      $("#agenda-summary", container).textContent = cityScope && (eventCount || kind === "event") ? `${cityScope} · ${summary}` : summary;
      const previewDate = $("time", dayShortcut);
      previewDate.dateTime = day;
      previewDate.textContent = Model.rangeText(day);
      $("small", dayShortcut).textContent = summary;
      const savedToday = items.filter((item) =>
        item.calendarType === "event" && savedIds.includes(item.id),
      );
      const trip = $("#calendar-trip-link", container);
      trip.hidden = !savedToday.length;
      if (!trip.hidden) {
        const cities = new Set(savedToday.map((event) => event.city));
        const city = cityScope || (cities.size === 1 ? savedToday[0].city : "all");
        trip.href = "#/map?" + new URLSearchParams({ trip: "1", city, date: day });
      }
      if (agendaTarget && revealTarget) {
        const index = items.findIndex((item) =>
          item.calendarType === "event" && (item.id === agendaTarget || item.noticeId === agendaTarget));
        if (index >= 0) {
          agendaTarget = items[index].id;
          agendaPage = Math.floor(index / agendaPageSize);
          revealTarget = false;
        }
      }
      const pages = Math.max(1, Math.ceil(items.length / agendaPageSize));
      agendaPage = Math.min(agendaPage, pages - 1);
      let html = items.length
          ? items
            .slice(agendaPage * agendaPageSize, (agendaPage + 1) * agendaPageSize)
            .map((item, index) => {
              const birthday = item.calendarType === "birthday";
              const status = birthday ? "" : Model.eventChange(item) || A.status(item);
              const category = birthday ? "角色生日" : item.crawled ? "官方公告" : item.type;
              const poster = birthday ? "" : eventCatalog.cover(item);
              const heading = `<div class="agenda-entry-labels"><span class="agenda-kind">${esc(category)}</span>${birthday ? '<span class="agenda-status is-birthday">每年</span>' : `<span class="agenda-status ${status === "进行中" ? "is-ongoing" : status === "即将开始" ? "is-upcoming" : "is-past"}">${esc(status)}</span>`}</div><h3>${esc(item.title)}</h3>`;
              const map = birthday ? birthdayMapHref(item) : item.crawled ? "" : mapLink(item, day);
              const sourceLabel = birthday
                ? item.sourceName || "生日出处"
                : item.live ? "看票务页" : "看原文";
              const place = item.venue === item.city ? item.city : `${item.city} · ${item.venue}`;
              const workTitle = item.workTitle || workInfo(item.work)?.title;
              const metadata = birthday
                ? `<p>${[workTitle, item.note].filter(Boolean).map(esc).join("<br>")}</p>`
                : `<div class="agenda-metadata">${item.work !== "general" && workTitle && !item.title.includes(workTitle) ? `<p class="agenda-work">${esc(workTitle)}</p>` : ""}<p class="agenda-place">${esc(place)}</p><p class="agenda-event-dates">${esc(eventDateLabel(item))}</p></div>`;
              const intro = `${heading}${metadata}`;
              return `<article class="agenda-entry${birthday ? " agenda-birthday" : ""}${poster && index === 0 ? " agenda-lead" : ""}${!birthday && item.id === agendaTarget ? " is-linked" : ""}" data-agenda-id="${esc(item.calendarType + ":" + item.id)}" tabindex="-1">
                ${birthday ? `<div class="agenda-birthday-heading">${portrait(item)}<div>${intro}</div></div>`
                    : poster ? `<div class="agenda-poster-heading"><img src="${esc(poster)}" alt="" width="105" height="70" loading="${index < 3 ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer"><div>${intro}</div></div>` : intro}
                <div class="agenda-actions">
                  ${map ? `<a class="text-link agenda-map" href="${esc(map)}">${birthday ? "看作品活动" : "看地图"} ${A.icon("right")}</a>` : ""}
                  ${birthday ? "" : saveEventButton(item)}
                  <button type="button" class="text-link calendar-topic-action" data-calendar-topic="${esc(item.id)}" data-topic-kind="${birthday ? "birthday" : "event"}">加入专题</button>
                  ${item.source ? `<a class="text-link agenda-source" href="${esc(A.safeURL(item.source))}" target="_blank" rel="noopener noreferrer"${item.sourceName ? ` title="${esc(item.sourceName)}"` : ""}>${esc(sourceLabel)} ${A.icon("external")}</a>` : ""}
                </div></article>`;
            })
            .join("")
        : scope === "saved" && kind !== "birthday"
          ? `<p class="agenda-empty">这一天还没有收藏的活动<br><a class="text-link" href="#/map">去活动地图看看 ${A.icon("right")}</a></p>`
          : `<p class="agenda-empty">这一天还没有已确认的安排<br><a class="text-link" href="${esc(intelHref())}">查看官方消息 ${A.icon("right")}</a></p>`;
      if (pages > 1) {
        html += `<nav class="agenda-pages" aria-label="当日安排分页"><button type="button" id="agenda-prev" ${agendaPage === 0 ? "disabled" : ""}>${A.icon("left")} 上一页</button><span aria-label="第${agendaPage + 1}页，共${pages}页">${agendaPage + 1} / ${pages}</span><button type="button" id="agenda-next" ${agendaPage >= pages - 1 ? "disabled" : ""}>下一页 ${A.icon("right")}</button></nav>`;
      }
      if (!updateHTML("#agenda-items", html)) return;
      for (const image of $$(".agenda-poster-heading > img", agendaItems)) {
        if (image.complete && !image.naturalWidth) image.remove();
        else image.addEventListener("error", () => image.remove(), { once: true });
      }
      if (pages > 1) {
        $("#agenda-prev").onclick = () => moveAgendaPage(-1);
        $("#agenda-next").onclick = () => moveAgendaPage(1);
      }
      A.naturalControls($("#agenda-items"));
      if (focusedEntry) {
        const record = $(`[data-agenda-id="${CSS.escape(entry.dataset.agendaId)}"]`, agendaItems);
        const target = focusedLink
          ? record && $$("a", record).find((node) => node.getAttribute("href") === focusedLink)
          : active === entry ? record : record && $("[data-calendar-save]", record);
        (target || agendaHeading).focus({ preventScroll: true });
      } else if (focusedPage) {
        const target =
          $(`#${focusedPage}:not(:disabled)`) ||
          $("#agenda-next:not(:disabled),#agenda-prev:not(:disabled)") ||
          agendaHeading;
        target.focus({ preventScroll: true });
      }
    }
    function moveAgendaPage(direction) {
      agendaPage += direction;
      renderAgenda();
      slideCalendar($("#agenda-items", container), direction);
      if (compactCalendar.matches) {
        mobileView("agenda", true);
        agendaHeading.focus({ preventScroll: true });
      }
    }
    function renderBirthdays() {
      const people = Model.upcomingBirthdays(
        birthdays.filter(Works.matcher(work)),
        A.today(),
      );
      const count = `${people.length} 位角色`;
      if ($("#birthday-catalog-count").textContent !== count) $("#birthday-catalog-count").textContent = count;
      const html = people
        .map(({ date, ...person }) => {
          const workTitle = person.workTitle || (person.characterId || person.manual ? "" : workInfo(person.work)?.title),
            map = birthdayMapHref(person);
          return `<article class="birthday-person">
            <button type="button" class="birthday-open" data-person="${person.id}" aria-label="在月历查看${esc(person.name)}的生日，${person.month}月${person.day}日">
              ${portrait(person)}
              <span class="birthday-copy"><strong class="birthday-name">${esc(person.name)}</strong>${workTitle ? `<span class="birthday-work">${esc(workTitle)}</span>` : ""}</span>
              <time class="birthday-date" datetime="${date}">${date.slice(5).replace("-", ".")}</time>
            </button>
            <div class="birthday-actions">
              ${person.source ? `<a class="birthday-source" href="${esc(A.safeURL(person.source))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(person.name)}的生日出处${person.sourceName ? ` · ${esc(person.sourceName)}` : ""}">出处 ${A.icon("external")}</a>` : '<span class="birthday-manual-label">手动添加</span>'}
              <button type="button" data-calendar-topic="${esc(person.id)}" data-topic-kind="birthday">加入专题</button>
              ${map ? `<a class="birthday-map" href="${esc(map)}" aria-label="在地图查看${esc(workTitle)}的活动">看活动 ${A.icon("right")}</a>` : ""}
              ${person.characterId ? `<button type="button" data-remove-birthday="${person.characterId}" aria-label="从生日簿移除${esc(person.name)}">移除</button>` : ""}
              ${person.manual ? `<button type="button" data-remove-manual="${person.id}" aria-label="从生日簿移除${esc(person.name)}">移除</button>` : ""}
            </div>
          </article>`;
        })
        .join("") || '<p class="empty-state">这部作品暂无角色生日记录</p>';
      if (!updateHTML("#birthday-directory", html)) return;
      A.naturalControls(directory);
    }
    directory.addEventListener("click", (event) => {
      const topic = event.target.closest("[data-calendar-topic]");
      if (topic) return addCalendarTopic(topic);
      const manualId = event.target.closest("[data-remove-manual]")?.dataset.removeManual;
      if (manualId) {
        const person = manual.find((row) => row.id === manualId);
        if (!person || !saveManual(manualBirthdays().filter((row) => row.id !== manualId))) return;
        birthdayStatus.textContent = `已从生日簿移除${person.name}`;
        renderAll();
        $("#birthday-manual > summary").focus({ preventScroll: true });
        return;
      }
      const remove = event.target.closest("[data-remove-birthday]");
      if (remove) {
        const id = Number(remove.dataset.removeBirthday),
          card = remove.closest(".birthday-person"),
          index = [...directory.children].indexOf(card),
          person = birthdays.find((entry) => entry.characterId === id);
        if (!person || !saveBirthdayItems(readBirthdayItems().filter((item) => item.id !== id))) return;
        birthdayStatus.textContent = `已从生日簿移除${person.name}`;
        const buttons = $$("[data-person]", directory);
        (buttons[Math.max(0, Math.min(index, buttons.length - 1))] ||
          $("input", birthdaySearch))?.focus({ preventScroll: true });
        birthdaySearch.dispatchEvent(new Event("birthdayschange"));
        return;
      }
      const open = event.target.closest("[data-person]");
      const person = birthdays.find((entry) => entry.id === open?.dataset.person);
      if (!person) return;
      selectKind("birthday");
      showPanel("calendar", false);
      chooseDate(Model.nextBirthday(person, A.today()), { focus: true, details: true, birthdayId: person.id });
      $(".calendar-layout").scrollIntoView({
        behavior: A.motion.matches ? "instant" : "smooth",
      });
    });
    function renderSources() {
      const refreshing = data.refreshing || activityData.refreshing;
      const updatedAt = [data.updatedAt, activityData.updatedAt]
        .filter(Boolean)
        .sort()
        .at(-1);
      const hasFallback = [data, activityData].some((snapshot) => snapshot.error || snapshot.stale ||
        ["partial", "cached", "unavailable"].includes(snapshot.status));
      const stateText = refreshing
        ? "正在更新日程…"
        : hasFallback
          ? "部分来源暂未更新，保留已收录的日程"
          : updatedAt
            ? `最近成功读取 ${new Date(updatedAt).toLocaleString("zh-CN")}`
            : "正在等待日程更新";
      const feedState = $("#feed-state");
      if (!$("#refresh-feed").hasAttribute("aria-busy") && feedState.textContent !== stateText)
        feedState.textContent = stateText;
      const sourcesChanged = updateHTML(
        "#source-health",
        [
          ...data.sources.map((source) => ({ ...source, kind: "作品资讯" })),
          ...activityData.sources.map((source) => ({
            ...source,
            kind: "票务活动",
          })),
        ]
          .map(
            (source) =>
              `<div><strong>${source.ok ? "●" : "○"} ${source.kind} · ${esc(source.name)}</strong><p>${esc(source.message)} · ${source.count}条</p><a href="${esc(A.safeURL(source.url))}" target="_blank" rel="noopener noreferrer">查看公开来源 ${A.icon("external")}</a></div>`,
          )
          .join(""),
      );
      $("#calendar-intel-link").href = intelHref();
      $("#calendar-intel-link").setAttribute(
        "aria-label",
        "在情报站查看" +
          (work === "all" ? "全部作品" : workInfo(work).title) +
          "官方消息",
      );
      if (sourcesChanged) A.naturalControls($("#source-health", container));
    }
    function renderAll() {
      renderCities();
      renderMonth();
      renderBirthdays();
      renderSources();
      renderEventSearch();
    }
    function keepSnapshot(previous, result) {
      if (result.status === "rejected")
        return { ...previous, refreshing: false, error: "来源暂不可用" };
      const snapshot = result.value;
      if (!snapshot || !Array.isArray(snapshot.items))
        return { ...previous, refreshing: false, error: "来源暂不可用" };
      const unavailable = snapshot.error || snapshot.lastError;
      return {
        ...snapshot,
        error: unavailable || null,
        items:
          unavailable && !snapshot.items.length
            ? previous.items
            : snapshot.items,
        sources:
          Array.isArray(snapshot.sources) && snapshot.sources.length
            ? snapshot.sources
            : previous.sources,
        updatedAt: snapshot.updatedAt || previous.updatedAt,
      };
    }
    async function getFeed(force = true, supplied) {
      clearTimeout(pollTimer);
      if (!supplied && $("#refresh-feed").hasAttribute("aria-busy")) {
        pollTimer = setTimeout(() => getFeed(true), 60000);
        return;
      }
      const currentRequest = ++requestId;
      const [feed, activities] = await Promise.allSettled([
        A.loadFeed(force),
        supplied || A.loadActivities(force),
      ]);
      if (!alive || currentRequest !== requestId) return;
      data = keepSnapshot(data, feed);
      activityData = keepSnapshot(activityData, activities);
      activityRead = true;
      renderAll();
      pollTimer = setTimeout(() => getFeed(true), 60000);
      return !data.error || !activityData.error;
    }
    function moveMonth(delta) {
      month += delta;
      if (month < 0) {
        month = 11;
        year--;
      }
      if (month > 11) {
        month = 0;
        year++;
      }
      day = iso(new Date(year, month, 1));
      agendaTarget = null;
      agendaPage = 0;
      renderMonth();
      slideCalendar(calendarGrid, delta);
      syncAddress();
    }
    calendarGrid.addEventListener("click", (event) => {
      const selected = event.target.closest("[data-day]");
      if (selected) chooseDate(selected.dataset.day, { focus: true, details: true });
    });
    calendarGrid.addEventListener("keydown", (event) => {
      const selected = event.target.closest("[data-day]");
      if (!selected || event.altKey || event.ctrlKey || event.metaKey) return;
      const date = new Date(`${selected.dataset.day}T12:00:00`);
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
        event.key
      ];
      if (delta) date.setDate(date.getDate() + delta);
      else if (event.key === "Home")
        date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      else if (event.key === "End")
        date.setDate(date.getDate() + 6 - ((date.getDay() + 6) % 7));
      else if (["PageUp", "PageDown"].includes(event.key)) {
        const targetMonth = date.getMonth() + (event.key === "PageUp" ? -1 : 1);
        const desiredDay = date.getDate();
        date.setDate(1);
        date.setMonth(targetMonth);
        date.setDate(
          Math.min(
            desiredDay,
            new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate(),
          ),
        );
      } else return;
      event.preventDefault();
      chooseDate(iso(date), { focus: true });
    });
    $("#calendar-prev").addEventListener("click", () => moveMonth(-1));
    $("#calendar-next").addEventListener("click", () => moveMonth(1));
    $("#calendar-today").addEventListener("click", () => {
      const date = new Date();
      const direction = (date.getFullYear() - year) * 12 + date.getMonth() - month;
      year = date.getFullYear();
      month = date.getMonth();
      day = iso(date);
      agendaTarget = null;
      agendaPage = 0;
      renderMonth();
      if (direction) slideCalendar(calendarGrid, direction);
      syncAddress();
    });
    const workFilter = Works.bindFilter($("#calendar-work"), "calendar", work, (id) => {
      work = id;
      agendaTarget = null;
      agendaPage = 0;
      renderAll();
      syncAddress();
    });
    scopeButton.addEventListener("click", () => {
      scope = scope === "saved" ? "all" : "saved";
      agendaTarget = null;
      agendaPage = 0;
      eventSearchLimit = 5;
      renderMonth();
      syncAddress();
      renderEventSearch();
    });
    function applyCity(city) {
      cityScope = city;
      cityField.value = city;
      agendaTarget = null;
      agendaPage = 0;
      eventSearchLimit = 5;
      renderMonth();
      syncAddress();
      renderEventSearch();
    }
    cityField.addEventListener("change", () => applyCity(cityField.value));
    function syncSaved() {
      if (!alive) return;
      const activityChanged = readSaved(), birthdaysChanged = setBirthdayItems(readBirthdayItems());
      const latest = manualBirthdays();
      const manualChanged = JSON.stringify(latest) !== JSON.stringify(manual);
      if (manualChanged) {
        manual = latest;
        updatePeople();
      }
      if (!activityChanged && !birthdaysChanged && !manualChanged) return;
      renderAll();
      if (birthdaysChanged) birthdaySearch.dispatchEvent(new Event("birthdayschange"));
    }
    function storageChanged(event) {
      if (event.key === null || ["roam.events", "roam.map-event-records", "roam." + birthdayStorage, "roam." + manualBirthdayStorage].includes(event.key)) syncSaved();
    }
    addEventListener("storage", storageChanged);
    addEventListener("focus", syncSaved);
    selectKind(kind);
    function applyKind(value) {
      selectKind(value);
      renderMonth();
      syncAddress();
      renderEventSearch();
    }
    $$("[data-calendar-kind]").forEach((button) =>
      button.addEventListener("click", () => applyKind(button.dataset.calendarKind)),
    );
    $("#calendar-kind").addEventListener("change", (event) => applyKind(event.target.value));
    const stopRefresh = window.RoamMapActivityRefresh.mount($("#refresh-feed"), $("#calendar-refresh-status"),
      (snapshot) => getFeed(true, snapshot));
    $("#export-calendar").addEventListener("click", () => {
      const records = Model.monthRecords({
        year,
        month,
        work: "all",
        kind,
        events: calendarView().events,
        birthdays: birthdays.filter(Works.matcher(work)),
      });
      if (!records.length) {
        A.toast("这个月份没有可导出的日程，可换个月或调整筛选。");
        return;
      }
      const blob = new Blob([Model.calendarFile(records)], {
        type: "text/calendar;charset=utf-8",
      });
      window.RoamFiles.save(blob, `次元漫游-${year}-${String(month + 1).padStart(2, "0")}.ics`);
      A.toast(`已下载 ${records.length} 条日程，可用日历应用导入。`);
    });
    renderAll();
    getFeed();
    return () => {
      alive = false;
      clearTimeout(pollTimer);
      stopRefresh();
      stopCalendarMotion();
      stopTabRail();
      A.motion.removeEventListener("change", stopCalendarMotion);
      compactCalendar.removeEventListener("change", stopCalendarMotion);
      workFilter.dispose();
      stopSearch?.();
      container.removeEventListener("error", portraitError, true);
      removeEventListener("storage", storageChanged);
      removeEventListener("focus", syncSaved);
    };
  }
  window.RoamCalendar = { mount, manualBirthdays };
})();
