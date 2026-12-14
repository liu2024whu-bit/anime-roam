(() => {
  "use strict";
  const A = window.Roam;
  const { $, $$, esc } = A;
  const nav = window.RoamNavigation;
  const toolGroups = [
    { title: "角色与图片", entries: ["characters", "images"] },
    { title: "地图与活动", entries: ["geoai", "ai", "land-cover"] },
  ];
  const panelOrder = ["tools", ...toolGroups.flatMap(({ entries }) => entries)];
  const panels = Object.fromEntries(panelOrder.map(id => [id, nav.toolTitles[id]]));
  const paramsByPanel = { ai: ["work", "notice", "event", "week", "view", "keyword"],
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
    images: [["../js/file-download.js", "image-input.js", "image-export.js", "image-proof.js"], ["image-desk.js"]],
    geoai: [["../js/map-city-search.js", "../js/map-trip-model.js", "../js/map-language.js", "../js/geo-draft.js"], ["geoai.js"]],
    ai: [["../js/map-language.js", "../js/map-trip-model.js", "../js/geo-draft.js", "announcement-ai.js"]],
  };
  const workflows = {
    characters: () => window.RoamCharacterRecognition.start(),
    "land-cover": () => window.RoamLandCover.start(),
    geoai: (section) => window.RoamGeoAI.mount(section),
    images: () => window.RoamImageDesk,
  };
  const workflowReady = new Map();
  const main = $(".lab-main");
  const toolArtwork = $("source[data-optional-srcset]", main);
  const localArtwork = A.availableImage(toolArtwork?.dataset.optionalSrcset);
  if (localArtwork) toolArtwork.srcset = localArtwork;
  const flowStatus = $("#lab-flow-status");
  const title = $("#lab-title");
  const headingArt = { tools: title.dataset.titleArt, geoai: "tool-routes", characters: "tool-characters", ai: "tool-announcements" };
  const overviewLink = $("#lab-overview-link");
  const toolPicker = $("#lab-tool-picker");
  const directory = toolPicker.closest(".lab-tool-directory");
  const motion = window.RoamPageMotion;
  for (const { title, entries } of toolGroups) {
    const options = document.createElement("optgroup");
    options.label = title;
    for (const id of entries) options.append(new Option(panels[id], id));
    toolPicker.append(options);
  }
  const sourcePanels = {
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

  function writeAddress(panel, changes, trigger) {
    if (panel !== panelFromAddress() || location.protocol === "file:") return;
    const url = new URL(location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (trigger) {
      nav.rememberPosition(trigger, { keepScroll: true });
      nav.pushPanel(url.href);
      history.replaceState({ ...history.state, roamAnnouncementDrill: true }, "");
      nav.enter();
    } else history.replaceState(history.state, "", url);
    savedAddresses.set(panel, panelAddress(panel));
    addressKey = url.search + "#" + panel;
  }

  function showPanel({ focus = false, restore = false } = {}) {
    if (location.hash === "#events") {
      const address = new URLSearchParams(location.search);
      const scope = window.RoamMapState.parse(address, {
        works: A.contentWorks.map(work => work.id), cities: A.D.events.map(event => event.city),
      });
      location.replace(new URL("../index.html" + window.RoamMapState.statsHref(scope), assetBase));
      return;
    }
    if (location.hash === "#news" && location.protocol !== "file:") {
      const url = new URL(location.href);
      url.searchParams.set("view", "trend");
      url.hash = "ai";
      history.replaceState(history.state, "", url);
    }
    const panel = panelFromAddress();
    const key = location.search + "#" + panel;
    if (addressKey === key && currentPanel === panel) return;
    addressKey = key;
    savedAddresses.set(panel, panelAddress(panel));
    const position = restore ? nav.position() : null;
    const previous = currentPanel;
    const switching = Boolean(previous && panel !== previous);
    const direction = () => restore ? nav.direction() : Math.sign(panelOrder.indexOf(panel) - panelOrder.indexOf(previous)) || 1;
    motion.change(() => {
      openPanel(panel, focus, position);
      if (position) nav.restore(main, position);
      if (switching) revealPanel(panel, direction());
    });
  }

  function revealPanel(panel, direction) {
    motion.reveal($("#" + panel), { scope: "section", direction, distance: 20, duration: 295 });
    motion.text(title, { direction });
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
      title.textContent = panels[panel];
      if (headingArt[panel]) {
        title.dataset.titleArt = headingArt[panel];
        A.mountTitleArt(title.parentElement, "../assets/title-art/");
      } else delete title.dataset.titleArt;
      document.title = panels[panel] + " · 次元漫游";
      directory.hidden = overviewLink.hidden = panel === "tools";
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
      toolPicker.value = panel;
      if (previous && !position) window.scrollTo({ top: 0, behavior: "instant" });
      if (!previous) motion.arrive(active);
      if (focus) {
        const entry = panel === "tools" ? $("#open-tool-" + previous) : null;
        (entry || title).focus({ preventScroll: true });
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

  function periodDetails(rows, selected, open) {
    const items = rows.map(({ key, count, href }) => {
      const text = `<span>${esc(key)} 当周</span><b>${count} 条</b>`;
      const current = key === selected ? ' aria-current="date"' : "";
      if (href) return `<li><a href="${esc(href)}" data-stat-week="${esc(key)}"${current}>${text}</a></li>`;
      return `<li><span>${text}</span></li>`;
    });
    return `<details class="lab-drill-list lab-period-details"${open ? " open" : ""}><summary>按周查看公告</summary><ul>${items.join("")}</ul></details>`;
  }

  function keywordDetails(rows, open) {
    if (!rows.length) return '<p class="lab-small">这个范围暂无关键词</p>';
    return `<details class="lab-drill-list" data-stat-keywords${open ? " open" : ""}><summary>按关键词查公告</summary><ul>${rows.map(({ label, count }) =>
      `<li><button type="button" id="announcement-keyword-${encodeURIComponent(label)}" data-stat-keyword="${esc(label)}"><span>${esc(label)}</span><b>${count} 条</b></button></li>`
    ).join("")}</ul></details>`;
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
      writeAddress(panel, { work: selector.value, ...(panel === "ai" ? { notice: "", week: "", keyword: "" } : {}) });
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

  function drawAnnouncements(target, period, work, selectWeek, selectKeyword) {
    const notices = window.RoamAnnouncementAI;
    const charts = window.RoamAnnouncementCharts;
    const { counts, weeks, selected, firstWeek, endDate, visible, topicGroups } = period;
    if (!weeks.length) {
      charts?.render(target);
      target.innerHTML = '<p class="lab-small">这个范围暂无带发布日期的公告</p>';
      return;
    }

    if (!$("#announcement-week", target)) {
      target.innerHTML = `<div class="lab-week-toolbar">
        <label for="announcement-week">发布周<select id="announcement-week"></select></label>
        <a class="lab-link" data-news-library>在情报站查看 ↗</a>
      </div><div data-notice-totals></div>
      <div class="lab-chart-grid">
        <section class="lab-chart">
          <h2>每周发布量</h2>
          <p data-period-caption></p>
          <div class="lab-echart" data-echart="trend" role="img" hidden></div>
          <div data-week-list></div>
        </section>
        <section class="lab-chart">
          <header class="lab-keyword-heading">
            <h2 data-keyword-title>常见关键词</h2>
            <button class="lab-link" type="button" data-relations aria-pressed="false" hidden>看关联</button>
          </header>
          <p data-keyword-caption></p>
          <div class="lab-echart" data-echart="topics" role="img" hidden></div>
          <div data-keyword-list></div>
        </section>
      </div>`;
    }
    const library = new URLSearchParams();
    if (work) library.set("work", work);
    if (selected) library.set("week", selected);
    $("[data-news-library]", target).href = "../index.html#/library" + (library.size ? "?" + library : "");
    const today = A.today();
    const latestWeek = period.trend.at(-1).key;
    const currentWeek = latestWeek <= today && today < endDate;
    const trend = period.trend.map(row => {
      const params = new URLSearchParams({ view: "trend", week: row.key });
      if (work) params.set("work", work);
      return { ...row, partial: currentWeek && row.key === latestWeek, href: row.count ? "?" + params + "#ai" : "" };
    });
    const { topics, network } = notices.keywordStats(topicGroups);
    $("[data-period-caption]", target).textContent =
      firstWeek + " 至 " + (currentWeek ? today + " · 本周仍在更新" : endDate);
    const groups = selected ? topicGroups : visible;
    const originals = groups.flatMap(({ records }) => records);
    const sourceCount = new Set(originals.map(item => item.sourceId).filter(Boolean)).size;
    $("[data-notice-totals]", target).innerHTML = totals([
      ["不同公告", groups.length], ["公告来源", sourceCount], ["可核对场次", notices.verifiedOccurrences(originals).length],
    ]);
    $("[data-week-list]", target).innerHTML = periodDetails(trend, selected, $(".lab-period-details", target)?.open);
    $("[data-keyword-list]", target).innerHTML = keywordDetails(topics, $("[data-stat-keywords]", target)?.open);

    const weekSelect = $("#announcement-week", target);
    setOptions(weekSelect, [["不限发布周", ""], ...weeks.map(key => [`${key} 当周 · ${counts.get(key)} 条`, key])]);
    if (selected && !counts.has(selected)) weekSelect.add(new Option(selected + " 当周 · 0 条", selected));
    weekSelect.value = selected;
    weekSelect.onchange = () => selectWeek(weekSelect.value, false);
    $(".lab-period-details", target).onclick = (event) => {
      const link = event.target.closest("[data-stat-week]");
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      selectWeek(link.dataset.statWeek, true, link);
    };
    $("[data-keyword-list]", target).onclick = (event) => {
      const button = event.target.closest("[data-stat-keyword]");
      if (button) selectKeyword(button.dataset.statKeyword, button);
    };
    const toggle = $("[data-relations]", target);
    toggle.hidden = !network.links.length || !charts;
    const canShowGraph = !toggle.hidden;
    const updateCharts = () => {
      const related = canShowGraph && toggle.getAttribute("aria-pressed") === "true";
      toggle.textContent = related ? "看排行" : "看关联";
      $("[data-keyword-title]", target).textContent = related ? "关键词关联" : "常见关键词";
      const range = selected ? selected + " 当周" : "图中八周";
      $("[data-keyword-caption]", target).textContent =
        range + (related ? " · 线越粗，一起出现得越多" : " · 按公告数排序");
      charts?.render(target, { trend, topics, network, selected, related, selectWeek, selectTopic: selectKeyword });
    };
    toggle.onclick = () => {
      const next = toggle.getAttribute("aria-pressed") !== "true";
      toggle.setAttribute("aria-pressed", String(next));
      updateCharts();
    };
    updateCharts();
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
    const trendButton = $("#announcement-trend-return");
    const trendHeading = $("#announcement-trend-heading");
    const picker = $(".lab-notice-picker", target);
    const search = $("#announcement-query", target);
    const { rangeText, weekStart } = window.RoamCalendarModel;
    delete source.dataset.pending;
    const stamp = updatedAt(snapshot);
    const latest = stamp ? "收录更新于 " + stamp : "";
    let chartKey, chartPending, publishTrend;
    function saveQuery(query) {
      if (location.protocol === "file:" || currentPanel !== "ai" || panelFromAddress() !== "ai" || window.RoamPageGuide?.active()) return;
      if ((history.state?.roamNoticeQuery || "") !== query) {
        history.replaceState({ ...history.state, roamNoticeQuery: query }, "");
      }
    }
    function openFilteredNotices(changes, trigger) {
      if (trigger && panelAddress("ai").get("view") !== "trend") writeAddress("ai", { view: "trend" });
      writeAddress("ai", { notice: "", ...(trigger ? { view: "" } : {}), ...changes }, trigger);
      search.value = "";
      saveQuery("");
      draw();
      picker.open = true;
      const focusTarget = $("#announcement-matches button", target) || (trigger ? trendButton : weekButton);
      if (!focusTarget.hidden) focusTarget.focus({ preventScroll: true });
      const start = trigger ? trendButton : picker;
      start.scrollIntoView({ block: "start", behavior: A.motion.matches ? "instant" : "smooth" });
      motion.reveal(target, { scope: "panel", distance: 7, duration: 230 });
    }
    const selectWeek = (week, drill = true, trigger = trendHeading) => {
      if (drill) openFilteredNotices({ week, keyword: "" }, trigger);
      else {
        search.value = "";
        saveQuery("");
        writeAddress("ai", { week, keyword: "", notice: "" });
        draw();
      }
    };
    const selectKeyword = (keyword, trigger = trendHeading) => openFilteredNotices({ keyword }, trigger);
    weekButton.onclick = () => openFilteredNotices({ week: "", keyword: "" });
    trendButton.innerHTML = A.icon("left") + "返回发布趋势";
    trendButton.onclick = () => history.back();
    historyPanel.ontoggle = () => {
      if (currentPanel !== "ai" || historyPanel.hidden) return;
      if (!window.RoamPageGuide?.active()) writeAddress("ai", { view: historyPanel.open ? "trend" : "" });
      if (historyPanel.open) publishTrend?.();
    };
    function draw() {
      const address = panelAddress("ai");
      const drilling = history.state?.roamAnnouncementDrill === true;
      trendButton.hidden = !drilling;
      historyPanel.hidden = drilling;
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
        snapshot.selection ? "本站选录" :
        snapshot.stale || snapshot.status === "cached" ? ["显示上次收录的公告", latest].filter(Boolean).join(" · ") : snapshot.error || latest;
      source.hidden = !source.textContent;
      retry.hidden = !snapshot.error && !missingNotice;
      const work = selector.value;
      const workItems = work ? snapshot.items.filter((item) => item.work === work) : snapshot.items;
      let period;
      const getPeriod = () => period ??= notices.publicationWindow(workItems, week);
      const keyword = address.get("keyword") || "";
      const items = keyword ? getPeriod().topicGroups.filter((row) => row.keywords.has(keyword))
        .flatMap(({ records }) => records) : snapshot.items.filter((item) =>
        item.id === noticeId || ((!work || item.work === work) && (!week || weekStart(item.published) === week)));
      weekButton.hidden = !week && !keyword;
      weekButton.textContent = [week ? rangeText(week) + " 当周" : keyword ? "图中八周" : "", keyword].filter(Boolean).join(" · ") + " · 清除";
      notices.mount(target, items, {
        preferredId: noticeId,
        query: location.protocol === "file:" || panelFromAddress() !== "ai" ? search.value : history.state?.roamNoticeQuery || "",
        saveQuery,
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
        drawAnnouncements(chart, getPeriod(), work, selectWeek, selectKeyword);
        if (window.RoamAnnouncementCharts || chartPending) return;
        chartPending = Promise.all([loadScript("../js/echarts-loader.js"), loadScript("announcement-charts.js")])
          .then(() => {
            chartKey = null;
            publishTrend?.();
          }).catch(() => {}).finally(() => { chartPending = null; });
      };
      const showTrend = address.get("view") === "trend" && !drilling;
      if (showTrend !== historyPanel.open) {
        historyPanel.open = showTrend;
        if (showTrend && !keyword && !noticeId && !nav.position()) requestAnimationFrame(() => {
          if (currentPanel === "ai" && historyPanel.open) historyPanel.scrollIntoView({ block: "start", behavior: "instant" });
        });
      }
      if (historyPanel.open) publishTrend();
    }
    bindWork(selector, "ai", draw);
  }

  function visitPanel(panel, trigger) {
    if (!Object.hasOwn(panels, panel) || panel === panelFromAddress()) return;
    const noticeDraft = panel === "ai" && !window.RoamPageGuide?.active() ? $("#announcement-query").value : "";
    nav.rememberPosition(trigger, { keepScroll: directory.contains(trigger) });
    nav.pushPanel(panelHref(panel));
    if (noticeDraft) history.replaceState({ ...history.state, roamNoticeQuery: noticeDraft }, "");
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

  let guideVisit;
  function showGuidePanel(panel) {
    if (currentPanel === panel) return;
    const direction = Math.sign(panelOrder.indexOf(panel) - panelOrder.indexOf(currentPanel)) || 1;
    openPanel(panel, false);
    revealPanel(panel, direction);
  }
  main.addEventListener("roam-guide-view", ({ detail }) => {
    const { view, signal, cleanup } = detail;
    if (!Object.hasOwn(panels, view) || signal.aborted) return;
    if (guideVisit !== signal) {
      guideVisit = signal;
      const original = currentPanel;
      cleanup.push(({ navigating }) => {
        if (guideVisit === signal) guideVisit = null;
        if (!navigating) showGuidePanel(original);
      });
    }
    showGuidePanel(view);
  });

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
  // History traversal may reset focus while dispatching hashchange.
  const restorePanel = () => requestAnimationFrame(() => showPanel({ restore: true }));
  window.addEventListener("hashchange", restorePanel);
  window.addEventListener("popstate", restorePanel);
  showPanel({ restore: performance.getEntriesByType("navigation")[0]?.type === "back_forward" });
})();
