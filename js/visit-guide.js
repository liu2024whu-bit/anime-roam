/* 从地图共用的活动目录按城市、档期整理巡礼计划。 */
(() => {
  "use strict";
  const A = window.Roam;
  const Model = window.RoamCalendarModel;
  const Catalog = window.RoamEventCatalog;
  const periodNames = { weekend: "本周末", fortnight: "未来两周" };
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const pageSize = 6;

  const byName = (a, b) => a.localeCompare(b, "zh-CN");
  const dateOf = (day) => new Date(`${day}T12:00:00`);
  const shortDate = (day) =>
    `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`;
  const overlaps = Model.overlapsDates;
  const hash = (page, params) => `#/${page}?${new URLSearchParams(params)}`;

  function periodDays(today, period) {
    const now = dateOf(today);
    const weekday = now.getDay();
    const weekend = period === "weekend";
    const first = weekend && weekday !== 0 ? 6 - weekday : 0;
    const length = weekend ? (weekday === 0 ? 1 : 2) : 14;
    return Array.from({ length }, (_, index) => {
      const date = new Date(now);
      date.setDate(now.getDate() + first + index);
      return Model.iso(date);
    });
  }

  function row(event, day, today, allCities, query) {
    const { esc, icon } = A;
    const when =
      shortDate(event.start) +
      (event.start === event.end ? "" : `–${shortDate(event.end)}`);
    const map = hash("map", {
      city: event.city,
      event: event.id,
      ...(query && { q: query }),
      ...(day && { date: day }),
    });
    const cover = Catalog.cover(event);
    const status = event.start === today ? "今天" :
      event.start < today && event.end >= today ? "进行中" : "";
    return `<li class="visits-event">
      <div class="visits-event-date">${cover ? `<img src="${esc(cover)}" alt="" width="104" height="68" loading="lazy" decoding="async">` : ""}<time datetime="${esc(event.start)}">${when}</time>${status ? `<span class="visits-event-status">${status}</span>` : `<span>${esc(event.type)}</span>`}</div>
      <div class="visits-event-main">
        <h3>${esc(event.title)}</h3>
        <p>${esc([allCities && event.city, event.venue, status && event.type].filter(Boolean).join(" · "))}</p>
        <div class="visits-event-links">
          <a href="${esc(map)}" aria-label="在地图查看${esc(event.title)}">地图详情 ${icon("right")}</a>
          ${event.source ? `<a href="${esc(A.safeURL(event.source))}" target="_blank" rel="noreferrer">${esc(event.sourceName || "活动原页")} ${icon("external")}</a>` : ""}
        </div>
      </div>
    </li>`;
  }

  function mount(root, params, onScopeChange, { inline = false, lookup } = {}) {
    const { $, esc, icon } = A;
    const Works = window.RoamWorkPins;
    const today = A.today();
    const requestedWork = Works.find(params.get("work"));
    let alive = true;
    let city = "all";
    let query = window.RoamMapState.publicQuery(params.get("q"));
    let online = lookup?.response, snapshot = {};
    let work = requestedWork?.id || "all";
    let scope = params.get("scope") === "saved" ? "saved" : "all";
    const requestedMonth = params.get("monthDate");
    const monthDate = Model.validDate(requestedMonth) ? requestedMonth : "";
    const kind = ["event", "birthday"].includes(params.get("kind")) ? params.get("kind") : "all";
    const saved = A.read("events", []);
    const savedIds = new Set(Array.isArray(saved) ? saved : []);
    const records = A.read("map-event-records", []);
    const seed = Catalog.restore(A.D.events, Array.isArray(records) ? records.filter((record) => savedIds.has(record?.id)) : []);
    let catalog = seed;
    let day = params.get("date") || "";
    let renderedRows;
    let period =
      params.get("period") !== "weekend" ||
      (periodDays(today, "fortnight").includes(day) &&
        !periodDays(today, "weekend").includes(day))
        ? "fortnight"
        : "weekend";
    let limit = pageSize;

    root.innerHTML = `<section class="visits-page" aria-label="近期活动">
      <div class="visits-filters">
        <label for="visits-city">城市 <select id="visits-city"></select></label>
        <label for="visits-work">作品 <select id="visits-work"></select></label>
        <div class="visits-period" role="group" aria-label="活动时段">
          ${Object.entries(periodNames)
            .map(
              ([value, label]) =>
                `<button type="button" data-visit-period="${value}" aria-pressed="${period === value}">${label}</button>`,
            )
            .join("")}
        </div>
      </div>
      <div class="visits-context" hidden></div>
      <div class="visits-layout">
        <section class="visits-schedule" aria-labelledby="visits-schedule-title">
          <div class="visits-schedule-heading"><div><h2 id="visits-schedule-title">活动日期</h2><p id="visits-range" class="visits-range"></p></div><button type="button" id="visits-reset-day" aria-pressed="true">全部日期</button></div>
          <div class="visits-chart" id="visits-chart" role="group" aria-label="按日期筛选，跨日活动计入每个举办日"></div>
        </section>
        <section class="visits-list" aria-labelledby="visits-list-title">
          <header><h2 id="visits-list-title"></h2><p id="visits-count" role="status"></p></header>
          <p id="visits-empty" hidden></p>
          <ul id="visits-rows"></ul>
          <button type="button" class="visits-more" id="visits-more" hidden>显示更多</button>
          <div class="visits-source">
            <p id="visits-source" role="status">正在加载活动…</p>
            <button type="button" id="visits-retry" hidden>重试</button>
            <a class="visits-stats" href="#/map?atlas=static">活动统计 ${icon("right")}</a>
          </div>
        </section>
      </div>
    </section>`;

    const find = (selector) => $(selector, root);
    const cityField = find("#visits-city");
    const chart = find("#visits-chart");
    const rows = find("#visits-rows");
    const more = find("#visits-more");
    const retry = find("#visits-retry");
    const source = find("#visits-source");
    const context = find(".visits-context");

    function setCities(preferred) {
      const available = [
        ...new Set(catalog.map((event) => event.city).filter(Boolean)),
      ];
      city =
        window.RoamMapState.parse(
          new URLSearchParams({ city: preferred || "all" }),
          {
            cities: [
              ...available,
              ...(window.RoamMapCitySearch?.knownNames() || []),
            ],
          },
        ).city || "all";
      if (city !== "all" && !available.includes(city)) available.push(city);
      cityField.replaceChildren(
        new Option("所有城市", "all"),
        ...available.sort(byName).map((name) => new Option(name, name)),
      );
      cityField.value = city;
    }

    function render() {
      const dates = periodDays(today, period);
      find("#visits-range").textContent = Model.rangeText(dates[0], dates.at(-1));
      if (!dates.includes(day)) day = "";
      const matchesWork = Works.matcher(work);
      const scoped = catalog.filter(
        (event) =>
          (city === "all" || city === event.city) &&
          matchesWork(event) &&
          (scope === "all" || savedIds.has(event.id)) &&
          Model.validDate(event.start) &&
          Model.validDate(event.end) &&
          event.start <= event.end &&
          overlaps(event, dates[0], dates.at(-1)) &&
          !Model.eventChange(event),
      );
      const pool = query ? Model.searchEvents(scoped, query, { today, limit: scoped.length })
        .rows.map(({ event }) => event) : scoped;
      const counts = dates.map(
        (date) => pool.filter((event) => overlaps(event, date)).length,
      );
      const peak = Math.max(1, ...counts);
      const focused = chart.contains(document.activeElement) ? document.activeElement.dataset.visitDate : "";
      const stripScroll = chart.dataset.period === period ? chart.scrollLeft : 0;

      find("#visits-reset-day").setAttribute("aria-pressed", String(!day));
      chart.dataset.period = period;
      chart.innerHTML = dates
        .map((date, index) => {
          const count = counts[index];
          const weekday = weekdays[dateOf(date).getDay()];
          const isToday = date === today;
          return `<button type="button" aria-label="${shortDate(date)} ${weekday}${isToday ? "，今天" : ""}，${count}场" aria-pressed="${day === date}" data-visit-date="${date}" data-today="${isToday}">
          <time datetime="${date}">${shortDate(date)}</time><span class="visits-weekday">${isToday ? "今天" : weekday}</span>
          <strong>${count}<small>场</small></strong><span class="visits-bar" aria-hidden="true" style="--visit-fill:${Math.round((100 * count) / peak)}%"></span>
        </button>`;
        })
        .join("");
      chart.scrollLeft = stripScroll;
      const visibleDay = (focused || day) && find(`[data-visit-date="${focused || day}"]`);
      if (visibleDay && chart.scrollWidth > chart.clientWidth) {
        const item = visibleDay.getBoundingClientRect();
        const strip = chart.getBoundingClientRect();
        if (item.left < strip.left) chart.scrollLeft += item.left - strip.left;
        else if (item.right > strip.right) chart.scrollLeft += item.right - strip.right;
      }
      if (focused) visibleDay?.focus({ preventScroll: true });

      find(".visits-stats").href = window.RoamMapState.statsHref({ city, work, date:day, q:query });
      const activeFilters = [
        ...(work === "all" ? [] : [["work", Works.find(work)?.title || "作品"]]),
        ...(scope === "all" ? [] : [["scope", "巡礼清单"]]),
        ...(query ? [["query", query]] : []),
      ];
      context.hidden = !activeFilters.length;
      const chips = activeFilters.map(([key, label]) => `<button type="button" data-visits-clear="${key}" aria-label="取消${esc(label)}筛选">${esc(label)} <span aria-hidden="true">×</span></button>`).join("");
      if (context.innerHTML !== chips) context.innerHTML = chips;
      onScopeChange({ city, work, date: day, scope, kind, period, monthDate, query });

      const start = day || dates[0];
      const shown = (
        day ? pool.filter((event) => overlaps(event, day)) : pool
      ).sort((a, b) => {
        const ongoingA = a.start < start;
        const ongoingB = b.start < start;
        return Number(ongoingA) - Number(ongoingB) ||
          (ongoingA ? a.end.localeCompare(b.end) : a.start.localeCompare(b.start)) ||
          byName(a.city, b.city) ||
          byName(a.title, b.title);
      });
      find("#visits-list-title").textContent = day
        ? `${shortDate(day)} ${weekdays[dateOf(day).getDay()]}`
        : periodNames[period];
      find("#visits-count").textContent = `共 ${shown.length} 场`;
      const empty = find("#visits-empty");
      empty.hidden = shown.length > 0;
      empty.textContent =
        scope === "saved"
          ? "这段时间还没有收藏的活动"
          : city === "all"
          ? "暂未收录这段时间的活动，可以换个日期看看"
          : `暂未收录${city}这段时间的活动，可以换个日期或城市`;
      const focusedLink = rows.contains(document.activeElement) && document.activeElement.getAttribute("href");
      const contents = shown
        .slice(0, limit)
        .map((event) => row(event, day, today, city === "all", event.live ? query : ""))
        .join("");
      if (renderedRows !== contents) {
        rows.innerHTML = renderedRows = contents;
        if (focusedLink) ([...rows.querySelectorAll("a")].find(link => link.getAttribute("href") === focusedLink) || cityField)
          .focus({ preventScroll: true });
      }
      for (const image of rows.querySelectorAll(".visits-event-date img")) {
        image.addEventListener("error", () => image.remove(), { once: true });
      }
      more.hidden = shown.length <= limit;
      more.textContent = `显示更多（还有 ${Math.max(0, shown.length - limit)} 场）`;
    }

    function apply() {
      limit = pageSize;
      render();
      const address = new URLSearchParams({ panel: "upcoming" });
      if (city !== "all") address.set("city", city);
      if (work !== "all") address.set("work", work);
      if (scope !== "all") address.set("scope", scope);
      if (period === "weekend") address.set("period", period);
      if (day) address.set("date", day);
      if (monthDate) address.set("monthDate", monthDate);
      if (kind !== "all") address.set("kind", kind);
      if (query) address.set("q", query);
      if (!inline) history.replaceState(
        history.state,
        "",
        "#/calendar?" + address,
      );
    }

    async function load(force = false) {
      source.textContent = "正在加载活动…";
      retry.hidden = true;
      const next = await A.loadActivitiesWithSchedules(force);
      if (!alive) return;
      snapshot = next;
      catalog = Catalog.fromSnapshot(seed, snapshot, online);
      setCities(city);
      render();
      source.textContent = snapshot.error
        ? "暂时无法更新，正在显示已有的活动记录"
        : "出发前请到活动原页确认时间和场馆";
      retry.hidden = !snapshot.error;
    }

    const workFilter = Works.bindFilter(find("#visits-work"), "calendar", work, (id) => {
      work = id;
      apply();
    });
    setCities(params.get("city"));
    render();
    load();
    if (lookup?.pending) window.RoamActivityLookup.settled(lookup).then(response => {
      if (!alive) return;
      online = response;
      catalog = Catalog.fromSnapshot(seed, snapshot, online);
      setCities(city);
      render();
    });
    retry.onclick = () => load(true);
    cityField.onchange = () => {
      city = cityField.value;
      apply();
    };
    context.onclick = (event) => {
      const filter = event.target.closest("[data-visits-clear]")?.dataset.visitsClear;
      if (!filter) return;
      if (filter === "work") workFilter.set(work = "all");
      else if (filter === "query") query = "";
      else scope = "all";
      apply();
      cityField.focus({ preventScroll: true });
    };
    const periods = A.$$("[data-visit-period]", root);
    for (const button of periods)
      button.onclick = () => {
        period = button.dataset.visitPeriod;
        for (const control of periods)
          control.setAttribute("aria-pressed", String(control === button));
        apply();
      };
    find("#visits-reset-day").onclick = () => {
      day = "";
      apply();
    };
    chart.onclick = (event) => {
      const button = event.target.closest("[data-visit-date]");
      if (!button) return;
      day = button.dataset.visitDate;
      apply();
    };
    more.onclick = () => {
      const firstNewRow = limit;
      limit += pageSize;
      render();
      rows.children[firstNewRow]?.querySelector("a")?.focus();
    };
    return () => {
      alive = false;
      workFilter.dispose();
    };
  }

  window.RoamVisitGuide = { mount, periodDays };
})();
