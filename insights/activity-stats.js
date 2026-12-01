(() => {
  "use strict";
  const A = window.Roam;
  const { $, $$, esc } = A;
  const toolGroups = [
    { title: "公告资料", art: "notice-tools", entries: [["ai", "公告"]] },
    { title: "地图与活动", art: "geo-tools", entries: [["geoai", "地点与路线"], ["land-cover", "场馆影像"], ["events", "活动分布"]] },
    { title: "角色与图片", art: "visual-tools", entries: [["characters", "识别角色"], ["images", "整理图片"]] },
  ];
  const panels = { tools: "漫游助手", ...Object.fromEntries(toolGroups.flatMap(({ entries }) => entries)) };
  const groupByPanel = new Map(toolGroups.flatMap((group) => group.entries.map(([id]) => [id, group])));
  const panelOrder = Object.keys(panels);
  const paramsByPanel = { events: ["work", "city", "month", "origin"], ai: ["work", "notice", "event", "week", "view"],
    characters: ["work", "person"], "land-cover": ["event", "venue", "city", "country"] };
  const savedAddresses = new Map();
  const restoreFilters = new Map();
  const assetBase = new URL(".", document.currentScript.src);
  const scripts = new Map();
  const panelScripts = {
    characters: [
      ["../js/character-model-package.js", "image-input.js", "character-recognition/reference-library.js"],
      ["character-recognition/reference-panel.js", "character-recognition/characters.js"],
    ],
    "land-cover": [["image-input.js", "remote-sensing/classifier.js"]],
    images: [["../js/file-download.js", "image-input.js", "image-export.js"], ["image-desk.js"]],
    geoai: [["../js/map-city-search.js", "../js/map-trip-model.js", "../js/map-language.js", "../js/geo-draft.js"], ["geoai.js"]],
    ai: [["../js/map-language.js", "announcement-ai.js"]],
  };
  const workflows = {
    characters: () => window.RoamCharacterRecognition.start(),
    "land-cover": () => window.RoamLandCover.start(),
    geoai: (section) => window.RoamGeoAI.mount(section),
    images: () => !$("#image-input").disabled,
  };
  const workflowReady = new Map();
  const main = $(".lab-main");
  const flowStatus = $("#lab-flow-status");
  const title = $("#lab-title");
  const overviewTitle = title.innerHTML;
  const switcher = $(".lab-switcher");
  const toolPicker = $("#lab-tool-picker");
  const nav = window.RoamNavigation;
  const motion = window.RoamPageMotion;
  for (const { title, entries } of toolGroups) {
    const options = document.createElement("optgroup");
    options.label = title;
    for (const [id, label] of entries) options.append(new Option(label, id));
    toolPicker.append(options);
  }
  const sourcePanels = {
    events: { load: A.loadActivities, draw: drawEvents },
    ai: { load: A.loadFeed, draw: drawAnnouncementDesk },
  };
  const sourceDate = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  for (const [panel, source] of Object.entries(sourcePanels)) {
    source.retry = $("#" + panel + " [data-source-retry]");
    source.retry.onclick = () => readSourcePanel(panel, true);
  }
  let currentPanel, addressKey, transfer;

  function loadScript(path) {
    if (!scripts.has(path)) {
      const script = document.createElement("script");
      script.src = new URL(path, assetBase);
      const task = new Promise((resolve, reject) => {
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          scripts.delete(path);
          reject(new Error("Unable to load " + path));
        };
        document.head.append(script);
      });
      scripts.set(path, task);
    }
    return scripts.get(path);
  }

  async function loadPanelScripts(panel) {
    for (const group of panelScripts[panel] || []) await Promise.all(group.map(loadScript));
  }

  function showLoadError(panel) {
    if (currentPanel !== panel) return;
    $("span", flowStatus).textContent = panels[panel] + "暂时没有打开，可以重试。";
    flowStatus.hidden = false;
    motion.reveal(flowStatus, { distance: 6, duration: 185 });
  }

  function readSourcePanel(panel, force = false) {
    const source = sourcePanels[panel];
    if (!source || source.pending) return;
    source.retry.disabled = true;
    source.pending = Promise.all([source.load(force), loadPanelScripts(panel)]).then(([snapshot]) => {
      if (snapshot === source.snapshot) return;
      source.draw(snapshot);
      source.snapshot = snapshot;
    }).catch(() => showLoadError(panel)).finally(() => {
      source.pending = null;
      source.retry.disabled = false;
    });
  }

  function updatedAt(snapshot) {
    const date = new Date(snapshot.updatedAt);
    return snapshot.updatedAt && Number.isFinite(date.getTime()) ? sourceDate.format(date) : "";
  }

  function deliver(panel) {
    const item = transfer, ready = workflowReady.get(panel);
    if (item?.panel !== panel || !ready) return;
    ready.then((tool) => {
      if (!tool || transfer !== item || currentPanel !== panel) return;
      transfer = null;
      item.use(tool);
    });
  }

  function startWorkflow(panel, active) {
    if (!Object.hasOwn(workflows, panel)) return;
    if (!workflowReady.has(panel)) {
      active.setAttribute("aria-busy", "true");
      const ready = loadPanelScripts(panel).then(() => workflows[panel](active)).catch(() => null).then((tool) => {
        active.removeAttribute("aria-busy");
        if (!tool) {
          workflowReady.delete(panel);
          showLoadError(panel);
        }
        return tool;
      });
      workflowReady.set(panel, ready);
    }
    deliver(panel);
  }

  $("#lab-flow-retry").onclick = () => {
    flowStatus.hidden = true;
    if (sourcePanels[currentPanel]) readSourcePanel(currentPanel, true);
    else startWorkflow(currentPanel, $("#" + currentPanel));
    title.focus({ preventScroll: true });
  };

  function panelFromAddress() {
    const hash = location.hash.slice(1);
    if (hash === "news") return "ai";
    return Object.hasOwn(panels, hash) ? hash : "tools";
  }

  function panelAddress(panel) {
    const source = panel === panelFromAddress() ? new URLSearchParams(location.search) : savedAddresses.get(panel);
    const params = new URLSearchParams();
    for (const key of paramsByPanel[panel] || []) if (source?.get(key)) params.set(key, source.get(key));
    return params;
  }

  function panelHref(panel) {
    const params = panelAddress(panel);
    return (params.size ? "?" + params : location.pathname) + "#" + panel;
  }

  function writeAddress(panel, changes) {
    if (panel !== panelFromAddress() || location.protocol === "file:") return;
    const url = new URL(location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(history.state, "", url);
    savedAddresses.set(panel, panelAddress(panel));
    addressKey = url.search + "#" + panel;
  }

  function showPanel({ focus = false, restore = false } = {}) {
    if (location.hash === "#news" && location.protocol !== "file:") {
      const url = new URL(location.href);
      url.searchParams.set("view", "trend");
      url.hash = "ai";
      history.replaceState(history.state, "", url);
    }
    const panel = panelFromAddress();
    const key = location.search + "#" + panel;
    if (addressKey === key) return;
    addressKey = key;
    savedAddresses.set(panel, panelAddress(panel));
    const position = restore ? nav.position() : null;
    const previous = currentPanel;
    const switching = Boolean(previous && panel !== previous);
    const direction = () => restore ? nav.direction() : Math.sign(panelOrder.indexOf(panel) - panelOrder.indexOf(previous)) || 1;
    motion.change(() => {
      openPanel(panel, focus, position);
      if (position) nav.restore(main, position);
      if (switching) {
        const step = direction();
        motion.reveal($("#" + panel), { scope: "section", direction: step, distance: 20, duration: 295 });
        if (groupByPanel.get(previous) !== groupByPanel.get(panel)) motion.text(title, { direction: step });
      }
    });
  }

  function openPanel(panel, focus, position) {
    nav.enter();
    const active = $("#" + panel);
    if (currentPanel !== panel) {
      const previous = currentPanel;
      currentPanel = panel;
      flowStatus.hidden = true;
      if (transfer && transfer.panel !== panel) transfer = null;
      main.dataset.activeTool = panel;
      const group = groupByPanel.get(panel);
      const art = group?.art || "tools";
      if (title.dataset.titleArt !== art || !title.querySelector(".title-art-text")) {
        title.dataset.titleArt = art;
        if (group) title.textContent = group.title;
        else title.innerHTML = overviewTitle;
        A.mountTitleArt(title.parentElement, "../assets/title-art/");
      }
      document.title = panels[panel] + " · 次元漫游";
      switcher.hidden = !group;
      for (const id of panelOrder) {
        const section = $("#" + id);
        section.hidden = id !== panel;
        section.dataset.motionPanel = "";
      }
      for (const link of $$("[data-panel]", main)) {
        const selected = link.dataset.panel === panel;
        link.href = panelHref(link.dataset.panel);
        if (selected && link.closest("nav")) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      }
      toolPicker.value = group ? panel : "";
      if (previous && !position) window.scrollTo({ top: 0, behavior: "instant" });
      if (!previous) motion.arrive(active);
      if (focus) {
        const entry = panel === "tools" ? $("#open-tool-" + previous) : null;
        const target = [entry, toolPicker, title].find((control) => control?.getClientRects().length);
        target?.focus({ preventScroll: true });
      }
      readSourcePanel(panel);
    }
    restoreFilters.get(panel)?.();
    startWorkflow(panel, active);
  }

  function totals(rows) {
    return (
      '<dl class="lab-totals">' +
      rows
        .map(
          ([label, value]) =>
            `<div><dt>${esc(label)}</dt><dd>${value.toLocaleString("zh-CN")}</dd></div>`,
        )
        .join("") +
      "</dl>"
    );
  }

  function columns(rows, label, interval = 1, monthMode = false) {
    const max = Math.max(1, ...rows.map((row) => row.count));
    return `<ol class="lab-columns" aria-label="${esc(label)}" style="--columns:${rows.length}">${rows
      .map((row, i) => {
        const description = `${row.key}，${row.count}${monthMode ? "场" : "条"}`;
        const height = row.count ? Math.max(2, (row.count / max) * 100) : 0;
        const bar = `<div class="lab-column-track" aria-hidden="true"><i class="lab-column-bar" style="--bar:${height}%"></i></div><span class="lab-column-label" aria-hidden="true">${i % interval === 0 ? esc(row.label) : ""}</span>`;
        const control = monthMode && row.count
          ? `<button type="button" class="lab-column-link" data-stat-month="${row.key}" aria-label="${esc(description + "，筛选该月")}"><strong aria-hidden="true">${row.count}</strong>${bar}</button>`
          : row.href
            ? `<a class="lab-column-link" href="${esc(row.href)}" data-stat-week="${esc(row.key)}" aria-label="${esc(description + "，查看该周公告")}"><strong aria-hidden="true">${row.count}</strong>${bar}</a>`
            : bar;
        return `<li class="${row.latest || (row.latest === undefined && row.count === max) ? "peak" : ""}" title="${esc(description)}"${control === bar ? ` aria-label="${esc(description)}"` : ""}>${control}</li>`;
      })
      .join("")}</ol>`;
  }

  function ranking(rows, empty = "这个范围还没有活动") {
    if (!rows.length) return `<p class="lab-small">${esc(empty)}</p>`;
    const max = Math.max(1, ...rows.map((row) => row.count));
    return `<ol class="lab-rank">${rows.map((row) => `<li>${row.href ? `<a class="lab-city-link" href="${esc(row.href)}">${esc(row.label)}</a>` : `<span>${esc(row.label)}</span>`}<span class="lab-rank-track" aria-hidden="true"><i class="lab-rank-fill" style="--bar:${(row.count / max) * 100}%"></i></span><b>${row.count}</b></li>`).join("")}</ol>`;
  }

  function group(items, value) {
    const counts = new Map();
    for (const item of items) {
      const label = value(item);
      if (label) counts.set(label, (counts.get(label) || 0) + 1);
    }
    return [...counts].map(([label, count]) => ({ label, count }));
  }

  function best(items, field, limit = 8) {
    return group(items, field)
      .sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-CN"),
      )
      .slice(0, limit);
  }

  function setOptions(select, rows) {
    select.replaceChildren(
      ...rows.map(([label, value]) => new Option(label, value)),
    );
  }

  function bindWork(selector, panel, draw, restoreContext) {
    setOptions(selector, [["全部作品", ""], ...A.contentWorks.map((work) => [work.title, work.id])]);
    const address = panelAddress(panel);
    selector.value = A.contentWork(address.get("work"))?.id || "";
    restoreContext?.(address);
    selector.disabled = false;
    selector.onchange = () => {
      writeAddress(panel, { work: selector.value, ...(panel === "ai" ? { notice: "", week: "" } : {}) });
      draw();
    };
    restoreFilters.set(panel, () => {
      if (location.protocol === "file:" || selector.disabled) return;
      const params = panelAddress(panel);
      const work = A.contentWork(params.get("work"))?.id || "";
      const contextChanged = restoreContext?.(params);
      if (selector.value === work && !contextChanged && panel !== "ai") return;
      selector.value = work;
      draw();
    });
    draw();
  }

  function monthSeries(items, anchor) {
    const serial = (value) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
    let first = Infinity, last = -Infinity;
    for (const event of items) {
      first = Math.min(first, serial(event.start));
      last = Math.max(last, serial(event.end));
    }
    const start = Math.max(first, Math.min(last - 11, serial(anchor) - 5));
    const rows = [];
    for (let index = start; index <= Math.min(start + 11, last); index++) {
      const monthNumber = index % 12 + 1;
      const key = Math.floor(index / 12) + "-" + String(monthNumber).padStart(2, "0");
      const count = items.filter((event) => window.RoamCalendarModel.overlapsMonth(event, key)).length;
      rows.push({ key, label: monthNumber + "月", count });
    }
    return rows;
  }

  function mapHref(filters) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) if (value) params.set(name, value);
    return "../index.html#/map?" + params;
  }

  function eventRanking(rows) {
    if (!rows.length) return '<p class="lab-small">暂无分类记录</p>';
    const max = rows[0].count;
    return `<ol class="lab-map-rank">${rows.map(({ label, count, href }) =>
      `<li><a href="${esc(href)}" aria-label="${esc(label)}，${count} 场，在地图上查看">
        <span>${esc(label)}</span><i aria-hidden="true" style="--bar:${100 * count / max}%"></i><b>${count}</b><span aria-hidden="true">↗</span>
      </a></li>`).join("")}</ol>`;
  }

  function eventLink(event) {
    return mapHref({ city: event.city, work: "all", event: event.id });
  }

  function eventHighlights(items) {
    const model = window.RoamCalendarModel;
    const today = A.today();
    const dated = items.filter((event) => !model.eventChange(event));
    const upcoming = dated.filter((event) => event.end >= today);
    const rows = window.RoamEventCatalog.featured(upcoming.length ? upcoming : dated, today, 3);
    if (!rows.length) return "";
    return `<section class="lab-feature"><h3>${upcoming.length ? "近期活动" : "往期活动"}</h3><ol>${rows
      .map((event) => {
        const place = [...new Set([event.city, event.venue].filter(Boolean))].join(" · ");
        return `<li>
          <time datetime="${esc(event.start)}">${esc(model.rangeText(event.start, event.end))}</time>
          <span class="lab-event-state">${esc(A.status(event))}</span>
          <strong><a href="${esc(eventLink(event))}">${esc(event.title)}</a></strong>
          <p>${esc(place)}</p>
          <a class="lab-source-link" href="${esc(A.safeURL(event.source))}" target="_blank" rel="noopener noreferrer">${esc(event.sourceName || "活动来源")} ↗</a>
        </li>`;
      })
      .join("")}</ol></section>`;
  }

  function drawEvents(snapshot) {
    const city = $("#event-city"),
      month = $("#event-month"),
      work = $("#event-work"),
      origin = $("#event-origin"),
      target = $("#event-viz");
    const source = $("#event-source"), retry = $("#events [data-source-retry]"), reset = $("#event-reset");
    const model = window.RoamCalendarModel;
    const items = window.RoamEventCatalog.fromSnapshot(
      A.D.events,
      snapshot,
    ).filter(
      (event) =>
        model.validDate(event.start) &&
        model.validDate(event.end) &&
        event.start <= event.end,
    );
    const cities = [
      ...new Set(items.map((event) => event.city).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b, "zh-CN"));
    const months = model.monthsSpanned(items);
    setOptions(city, [["全部城市", ""], ...cities.map((name) => [name, name])]);
    setOptions(month, [["全部月份", ""], ...months.map((key) => [key, key])]);
    const filters = [["city", city], ["month", month], ["origin", origin]];
    function restoreEventFilters(params) {
      const cityName = window.RoamMapState.parse(params, { cities }).city;
      const desiredCity = cityName === "all" ? "" : cityName;
      if (desiredCity && ![...city.options].some((option) => option.value === desiredCity))
        city.add(new Option(desiredCity, desiredCity));
      let changed = false;
      for (const [key, field] of filters) {
        const desired = key === "city" ? desiredCity : params.get(key);
        const value = [...field.options].some((option) => option.value === desired) ? desired : "";
        if (field.value !== value) {
          field.value = value;
          changed = true;
        }
      }
      return changed;
    }
    const stamp = updatedAt(snapshot);
    const cached = snapshot.stale || snapshot.status === "cached";
    const description = cached ? "显示上次收录的活动" :
      snapshot.error || snapshot.status === "unavailable" ? "暂无新的票务数据，先显示站内活动" :
      "汇总公开票务、官方公告和站内活动";
    source.textContent = [description, stamp && "票务更新于 " + stamp].filter(Boolean).join(" · ");
    retry.hidden = !snapshot.error;
    delete source.dataset.pending;
    target.removeAttribute("aria-busy");
    function draw() {
      window.RoamAnnouncementCharts?.renderEventMonths(target, []);
      const cityItems = items.filter((event) => (!city.value || event.city === city.value) &&
        (!work.value || event.work === work.value) &&
        (!origin.value || (origin.value === "official-announcement" ? event.announcementId : event.sourceType === origin.value)));
      const shown = month.value
        ? cityItems.filter((event) => model.overlapsMonth(event, month.value))
        : cityItems;
      const mapFilters = { city: city.value || "all", work: work.value || "all", month: month.value, origin: origin.value };
      $("#event-map-link").href = mapHref(mapFilters);
      $("#event-match-count").textContent = [city.value, month.value, "共 " + shown.length + " 场活动"].filter(Boolean).join("，");
      reset.hidden = ![work, city, month, origin].some((field) => field.value);
      if (!shown.length) {
        target.innerHTML = `<div class="lab-stats-empty lab-event-empty">
          <h3>${reset.hidden ? "暂无可统计的活动" : "这组筛选没有匹配活动"}</h3>
          ${reset.hidden ? "" : "<p>试试换个举办月份、城市或数据来源。</p>"}</div>`;
        return;
      }
      const trend = monthSeries(cityItems, month.value || A.today());
      const dimension = city.value ? "type" : "city";
      const list = best(shown, (event) => event[dimension]).map((row) => ({
        ...row, href: mapHref({ ...mapFilters, [dimension]: row.label }),
      }));
      target.innerHTML =
        totals([
          [month.value ? "当月举办活动" : "收录活动", shown.length],
          [
            "涉及城市",
            new Set(shown.map((event) => event.city).filter(Boolean)).size,
          ],
          [
            "已核对详情",
            shown.filter((event) =>
              event.live ? event.detailVerified : event.verified,
            ).length,
          ],
        ]) +
        `<div class="lab-chart-grid">
        <section class="lab-chart"><h3>各月活动</h3>
          <p>${esc(trend[0].key)} 至 ${esc(trend.at(-1).key)} · 跨月活动按月计入</p>
          <div class="lab-echart" data-echart="trend" role="img" hidden></div>
          <div>${columns(trend, "各月活动数", trend.length > 8 ? 2 : 1, true)}</div>
        </section>
        <section class="lab-chart"><h3>${city.value ? "活动类别" : "城市活动数"}</h3><p>${city.value ? esc(city.value) + " · 按场次排序" : "按收录场次排序"}</p>${eventRanking(list)}</section>
      </div>` + eventHighlights(shown);
      const selectMonth = (key) => {
        if (month.value === key) return;
        month.value = key;
        month.onchange();
      };
      const mount = $('[data-echart="trend"]', target);
      mount.nextElementSibling.onclick = (event) => {
        const button = event.target.closest("[data-stat-month]");
        if (!button) return;
        selectMonth(button.dataset.statMonth);
        month.focus({ preventScroll: true });
      };
      Promise.all([loadScript("../js/echarts-loader.js"), loadScript("announcement-charts.js")])
        .then(() => {
          if (mount.isConnected)
            window.RoamAnnouncementCharts.renderEventMonths(target, trend, selectMonth, month.value);
        }).catch(() => {});
      if (currentPanel === "events") motion.sequence($$(".lab-feature li", target), { limit: 3 });
    }
    for (const [key, field] of filters) {
      field.disabled = false;
      field.onchange = () => {
        writeAddress("events", { [key]: field.value });
        draw();
      };
    }
    reset.onclick = () => {
      for (const field of [city, month, work, origin]) field.value = "";
      writeAddress("events", { city: "", month: "", work: "", origin: "" });
      draw();
      city.focus();
    };
    bindWork(work, "events", draw, restoreEventFilters);
  }

  function drawAnnouncements(target, items, requestedWeek, work, selectWeek) {
    const { iso, weekStart } = window.RoamCalendarModel;
    const notices = window.RoamAnnouncementAI;
    const charts = window.RoamAnnouncementCharts;
    const dated = notices.groupNotices(items).flatMap((records) => {
      const week = weekStart(records[0].published);
      return week ? [{ records, week }] : [];
    });
    const counts = new Map(group(dated, (item) => item.week).map((row) => [row.label, row.count]));
    const weeks = [...counts.keys()].sort().reverse();
    const selected = counts.has(requestedWeek) ? requestedWeek : "";
    if (!weeks.length) {
      charts?.render(target, [], []);
      target.innerHTML = '<p class="lab-small">这个范围暂无带发布日期的公告</p>';
      return;
    }
    function offset(key, amount) {
      const date = new Date(key + "T12:00:00");
      date.setDate(date.getDate() + amount);
      return iso(date);
    }
    const newest = weeks[0];
    const lastWeek = selected && selected < offset(newest, -49) ? selected : newest;
    const firstWeek = offset(lastWeek, -49);
    const library = new URLSearchParams();
    if (work) library.set("work", work);
    if (selected) library.set("week", selected);
    const trend = Array.from({ length: 8 }, (_, index) => {
      const key = offset(firstWeek, index * 7), count = counts.get(key) || 0;
      const params = new URLSearchParams({ view: "trend", week: key });
      if (work) params.set("work", work);
      return { key, count, label: key.slice(5).replace("-", "/"), latest: key === selected,
        href: count ? "?" + params + "#ai" : "" };
    });
    const visible = dated.filter((item) => item.week >= firstWeek && item.week <= lastWeek);
    const topics = best(visible.flatMap(({ records }) => [...new Set(records.flatMap((item) => item.keywords || []))]), (keyword) => keyword);
    const originals = visible.flatMap(({ records }) => records);
    const sourceCount = new Set(originals.map((item) => item.sourceId).filter(Boolean)).size;
    const ready = notices.verifiedOccurrences(originals).length;
    target.innerHTML = `<div class="lab-week-toolbar">
        <label for="announcement-week">发布周<select id="announcement-week"></select></label>
        <a class="lab-link" href="${esc("../index.html#/library" + (library.size ? "?" + library : ""))}">在情报站查看 <span aria-hidden="true">↗</span></a>
      </div>` + totals([["不同公告", visible.length], ["公告来源", sourceCount], ["可核对场次", ready]]) +
      `<div class="lab-chart-grid">
        <section class="lab-chart">
          <h2>每周发布量</h2>
          <p>${firstWeek} 至 ${offset(lastWeek, 6)}</p>
          <div class="lab-echart" data-echart="trend" role="img" aria-label="每周公告发布量" hidden></div>
          <div>${columns(trend, "每周公告发布量")}</div>
        </section>
        <section class="lab-chart">
          <h2>常见关键词</h2>
          <div class="lab-echart" data-echart="topics" role="img" aria-label="公告关键词排行" hidden></div>
          <div>${ranking(topics, "这个范围暂无关键词")}</div>
        </section>
      </div>`;
    const weekSelect = $("#announcement-week", target);
    setOptions(weekSelect, [["全部日期", ""], ...weeks.map((key) => [`${key} 当周 · ${counts.get(key)} 条`, key])]);
    weekSelect.value = selected;
    weekSelect.onchange = () => selectWeek(weekSelect.value);
    $(".lab-columns", target).onclick = (event) => {
      const link = event.target.closest("[data-stat-week]");
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      selectWeek(link.dataset.statWeek);
    };
    charts?.render(target, trend, topics, selectWeek, selected);
  }

  function drawAnnouncementDesk(snapshot) {
    const selector = $("#ai-announcement-work");
    const retry = $("#ai-announcement-retry");
    const source = $("#ai-announcement-source");
    const target = $("#announcement-ai");
    const notices = window.RoamAnnouncementAI;
    const mapLink = $("#ai-event-map-link");
    const historyPanel = $("#announcement-history"), chart = $("#announcement-viz");
    const weekButton = $("#announcement-week-clear");
    const picker = $(".lab-notice-picker", target);
    const search = $("#announcement-query", target);
    const { rangeText, weekStart } = window.RoamCalendarModel;
    delete source.dataset.pending;
    const stamp = updatedAt(snapshot);
    const latest = stamp ? "收录更新于 " + stamp : "";
    let chartKey, chartPending, publishTrend;
    function selectWeek(week) {
      writeAddress("ai", { notice: "", week });
      draw();
      picker.open = true;
      search.focus({ preventScroll: true });
      picker.scrollIntoView({ block: "start", behavior: A.motion.matches ? "instant" : "smooth" });
    }
    weekButton.onclick = () => selectWeek("");
    historyPanel.ontoggle = () => {
      if (currentPanel !== "ai") return;
      writeAddress("ai", { view: historyPanel.open ? "trend" : "" });
      if (historyPanel.open) publishTrend?.();
    };
    function draw() {
      const address = panelAddress("ai");
      const noticeId = notices.canRead(address.get("notice")) ? address.get("notice") : "";
      const eventId = address.get("event");
      const requestedWeek = address.get("week");
      const week = requestedWeek && weekStart(requestedWeek) === requestedWeek ? requestedWeek : "";
      const sourcePage = new URL(history.state?.roamReturn?.from || "about:blank", location.href);
      mapLink.hidden = !window.RoamMapState.publicEventId(eventId) || /^#\/map(?:\?|$)/.test(sourcePage.hash);
      if (!mapLink.hidden)
        mapLink.href = "../index.html#/map?" + new URLSearchParams({ event: eventId });
      const missingNotice = !!noticeId && !snapshot.items.some((item) => item.id === noticeId);
      source.textContent = missingNotice ? "暂时找不到这则公告，可以选择其他公告" :
        snapshot.stale || snapshot.status === "cached" ? ["显示上次收录的公告", latest].filter(Boolean).join(" · ") : snapshot.error || latest;
      source.hidden = !source.textContent;
      retry.hidden = !snapshot.error && !missingNotice;
      const work = selector.value;
      const workItems = work ? snapshot.items.filter((item) => item.work === work) : snapshot.items;
      const items = snapshot.items.filter((item) =>
        item.id === noticeId || ((!work || item.work === work) && (!week || weekStart(item.published) === week)));
      weekButton.hidden = !week;
      weekButton.textContent = week ? rangeText(week) + " 当周 · 清除" : "";
      notices.mount(target, items, {
        preferredId: noticeId,
        select(id) {
          writeAddress("ai", { notice: id });
          if (missingNotice && !snapshot.error) {
            source.textContent = latest;
            source.hidden = !latest;
            retry.hidden = true;
          }
        },
      });
      publishTrend = () => {
        const key = work + "|" + week;
        if (!historyPanel.open || chartKey === key) return;
        chartKey = key;
        drawAnnouncements(chart, workItems, week, work, selectWeek);
        if (window.RoamAnnouncementCharts || chartPending) return;
        chartPending = Promise.all([loadScript("../js/echarts-loader.js"), loadScript("announcement-charts.js")])
          .then(() => {
            chartKey = null;
            publishTrend?.();
          }).catch(() => {}).finally(() => { chartPending = null; });
      };
      if (address.get("view") === "trend" && !historyPanel.open) {
        historyPanel.open = true;
        requestAnimationFrame(() => {
          if (currentPanel === "ai" && historyPanel.open)
            historyPanel.scrollIntoView({ block: "start", behavior: "instant" });
        });
      }
      if (historyPanel.open) publishTrend();
    }
    bindWork(selector, "ai", draw);
  }

  function visitPanel(panel, trigger) {
    if (!Object.hasOwn(panels, panel) || panel === panelFromAddress()) return;
    nav.rememberPosition(trigger, { keepScroll: !!trigger.closest(".lab-switcher") });
    nav.pushPanel(panelHref(panel));
    showPanel({ focus: true });
  }

  window.RoamToolFlow = {
    open(panel, trigger, use) {
      if (!Object.hasOwn(workflows, panel)) return;
      transfer = { panel, use };
      if (currentPanel === panel) deliver(panel);
      else visitPanel(panel, trigger);
    },
  };

  main.addEventListener("click", (event) => {
    const link = event.target.closest("[data-panel]");
    if (
      !link ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    visitPanel(link.dataset.panel, link);
  });
  toolPicker.addEventListener("change", () => {
    visitPanel(toolPicker.value, toolPicker);
  });
  const restorePanel = () => showPanel({ restore: true });
  window.addEventListener("hashchange", restorePanel);
  window.addEventListener("popstate", restorePanel);
  showPanel({ restore: performance.getEntriesByType("navigation")[0]?.type === "back_forward" });
})();
