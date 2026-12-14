/* Copy, anchors and public examples for the shared walkthrough. */
(() => {
  "use strict";
  const step = (target, title, body, options = {}) => ({ target, title, body, ...options });
  const fill = (target, value, notify = undefined) => ({ fill: { target, value, notify } });
  const travel = "在武汉，从湖北省博物馆到武汉国际会展中心，坐地铁怎么走？";
  const expoRoute = "在武汉，从中国光谷科技会展中心到武汉国际博览中心，公共交通怎么走？";
  const tourName = "时光代理人";
  const tourExample = `${tourName} 广州 2026年12月`;
  const visible = selector => [...document.querySelectorAll(selector)].some(node =>
    !node.closest("[hidden]") && node.getClientRects().length);
  const optional = { optional: true };
  const nearbyRouteStop = ".map-language-result:has([data-language-search-nearby], .map-language-nearby-scope)";
  const characterFollowUp = ["#character-predicted-work", ".character-result-links", "#character-reference-title",
    "#character-candidates > summary", "#character-ai-read", "#character-retry-comparison"];
  const characterCropTools = ["#character-editor", "#character-edit", "#character-cancel-edit",
    "#character-organize-crop", "#character-restore-crop"];
  const onlineHeadline = "#hub-news-list .ne-title-link";
  const recommendationRecord = '.settings-recommendation-data input[name="record"]:enabled';
  const recommendationEnabled = () => Boolean(document.querySelector("#settings-recommendation-enabled:checked"));
  const hasRecommendationRecords = () => Boolean(document.querySelector(recommendationRecord));
  const activeCalendarTab = '.hub-calendar-page .calendar-views [data-calendar-panel][aria-current="page"]';
  const linkedCalendarEvent = ".hub-calendar-page .agenda-entry.is-linked h3";
  const calendarEventMap = [
    ".agenda-entry.is-linked a[href^='#/map?event=']", "#agenda-items a[href^='#/map?event=']",
  ];
  const mapActivityExampleLink = ".map-guide-example a[href^='#/map?event=']";
  const mapEventCalendarLink = "#event-detail .map-detail-date a[href^='#/calendar']";
  const mapGuideArrival = url => new URLSearchParams(url.hash.split("?")[1]).has("event")
    ? "main .map-page #event-detail h2" : "main .map-page .map-command-bar";
  const venueLocate = "button#map-detail-locate";
  const mapVenueLocate = step(venueLocate, "从这里回到场馆点位", () =>
    visible(".map-venue-focus")
      ? "拖远了就点「在地图定位」。地图会回到这座场馆，图上带场馆名的朱红点就是它。"
      : "连上百度地图后，点「在地图定位」就能回到这座场馆。可以对照详情里的地址核对位置。",
    { onlyWhen: () => visible(venueLocate), also: [".map-venue-name:not(:empty)", ".map-venue-focus"], avoid: ["#save-event", ".map-venue-focus"] });
  const discoverResult = [".hub-anime .hub-poster", ".hub-empty h3", "#hub-discover-meta"];
  const roleLookup = ".role-search-form input";
  const proofDetails = ["#image-proof-title", "#image-proof .image-proof-actions", "#image-proof .image-proof-stage img"];
  const discoverCard = step(discoverResult, "点开作品，再看这一版的资料", () => visible(discoverResult[0])
    ? "点海报可以核对这一版的简介、集数和播放出处。打算以后看，可以点爱心留在「我的片单」。想接着翻人物和剧照，可以去下一章看专题。"
    : "有匹配结果时，可以点海报查看作品资料。暂时没找到的话，可以换成全名、简称或原名再搜。还可以从下一章的专题里挑一部。",
    { section: "从作品继续看", avoid: [".discover-order", ".hub-pagination"] });
  function discoverExample(view, selector, sample) {
    return ({ visible, signal, cleanup }) => {
      const field = visible(selector);
      if (!field) return false;
      const panel = field.closest(".hub-discover");
      if (field.value.trim() || panel.dataset.mode === "search") return;
      if (!matchMedia("(min-width: 1000px)").matches) return;
      panel.dispatchEvent(new CustomEvent("roam-guide-view", { detail: { view, signal, cleanup, sample } }));
    };
  }
  const calendarMapReturn = step("[data-return-map]", "回去接着看场馆",
    "如果是从某场活动进来的，点「返回活动地图」就能回到刚才那场活动，地图会留在原处。想看另一场，就用它自己卡片上的地图链接。",
    { section: "回到活动地图", avoid: [".hub-calendar-tabs", ".calendar-day[aria-pressed='true']"] });
  const statisticsScope = step(".mobility-datasets", "想看一城的活动，还是一趟巡演",
    "「线下活动」可以看城市、场馆和日期。「巡展巡演」按同一项目公布的档期把各站串起来。切过去后，还是这张地图。",
    { section: "认识地图和图例", avoid: ["#atlas-title", "[data-atlas-close]", ".mobility-panel:not([hidden]) .mobility-tabs"] });

  function routeLookupNote() {
    if (visible(".map-language-choices")) {
      if (visible("[data-language-search-nearby]"))
        return "同个名字可能对应几个地方。先按地址选好校区或分馆，再点「查周边」。最后从附近找到的店里选一家，排进路线。";
      if (visible(".map-language-nearby-scope")) return visible("[data-language-change-center]")
        ? "这里列出了附近的店，按店名和地址选一家。想看看别的校区或分馆附近有什么，点「换个地方查」。"
        : "这里列出了附近的店。按店名和地址选一家，再接着排路线。";
      const ready = visible("[data-language-add]:enabled");
      return ready
        ? "看看每一站的名称和门牌。像博物馆有分馆、学校有校区时，可以展开那一站，按地址挑你真正要去的地方。\n\n认准两站以后，再让百度地图按所选的交通方式查路。公交地铁会列出要乘的线路，步行和驾车会沿道路画线。"
        : "有同名地点时，可以按地址选。暂时找不到，也能改名称、重试或先跳过这一站。";
    }
    if (visible(".map-language-status[data-searching]")) return "正在核对起点和终点。地名对上地址后，这里会列出两站。下一步才查怎么坐车。";
    if (visible(".map-language-status")) return "这次没能核对地点。讲完可以补上城市、分馆或街道名，再查一次。";
    return "提交后先核对地点和地址。一个名字对应多处时，展开那一站再选。";
  }

  function runRouteExample(selector, end, example = travel) {
    return ({ visible, fields, once, cleanup }) => {
      if (once.has(selector)) return;
      const field = visible(selector);
      const original = fields.get(field);
      if (!field || !original) return false;
      if (original.value.trim() || field.value !== example || !field.form?.checkValidity()) return;
      once.add(selector);
      field.form.requestSubmit();
      cleanup.push(({ navigating }) => { if (!navigating) end(field, visible); });
    };
  }

  function runRoutePreview({ visible, once }) {
    if (!once.has("#map-language-text")) return;
    if (visible(".map-language-status[data-searching]")) return false;
    const ready = visible("[data-language-add]:enabled");
    if (!ready) return;
    const demo = new AbortController();
    ready.closest("#map-language").dispatchEvent(new CustomEvent("roam-guide-route-preview", { detail: { signal: demo.signal } }));
    return () => demo.abort();
  }

  const readyMapScene = "#map-workspace-canvas:not([data-map-scene-change])";
  const roadSchematic = `${readyMapScene} .map-route-schematic svg`;
  const roadGuideFrame = `${readyMapScene}:has(#map-venue-preview[hidden]) .map-guide-route-frame, ${roadSchematic}`;

  function routePreviewNote() {
    const preview = document.querySelector("[data-language-preview]:not([hidden])");
    const stops = "图上的数字对应刚才核对的地点。";
    const access = preview?.querySelector(".map-road-access-note")
      ? stops + "空心圆标出百度路线的起止位置。" : "";
    if (preview?.dataset.state === "ready") {
      if (visible(roadSchematic)) return "图上画的是百度已经查到的道路，数字对应核对过的地点。底图到齐后，就能看见沿途的街道。";
      if (!visible(roadGuideFrame) && visible("#map-workspace-canvas[data-map-scene-change], #map-venue-preview:not([hidden])"))
        return `已查到走法。${preview.querySelector("strong").textContent}。地图正在移到这段路线，可以先看左边的出行步骤。`;
      if (preview.querySelector("[data-route-emphasis]"))
        return `朱红是去程，绿色是返程。点左侧的「去程」或「返程」，就能在地图上看清这一段。再点一次，就能一起看两条线。${access}\n\n里程和用时由百度地图提供。想下次继续看，点「加入行程」。`;
      const estimate = preview.querySelector("strong").textContent;
      const transit = preview.querySelector("ol");
      const after = preview.querySelector("[data-language-save-route]")
        ? "要留着下次看，可以点「加入行程」。" : "讲解完会收起这段示例。";
      return `这条线是百度地图查到的走法。${estimate}。${transit ? "左边列了坐哪条线、在哪站上车和下车。" : ""}${access || stops}\n\n${after}`;
    }
    if (preview?.dataset.state === "partial") return `地图已经画出了查到的那一段。${access}\n\n另一段可以点「重试路线」，也可以先把地点和日期存下来。`;
    if (preview?.dataset.state === "unavailable") return preview.querySelector("[data-language-save-route]")
      ? "两站的地址已核对。路线暂时查不到，可以点「重试路线」，也可以换一种交通方式。"
      : "两站的地址已核对，百度地图这次没能返回走法。可以回到自己的行程重试，或者换一种交通方式。";
    if (preview || visible(".map-language-status[data-searching]")) return "这段路线还在查询。拿到结果后，可以对照地图、路上用时和上下车站。想接着讲，可以先看下一步。";
    return "等起点和终点都对上地址，就可以查走法。遇到同名场馆，先按地址选对那一处。";
  }

  function showReturnInGuide({ visible }) {
    const button = visible('[data-route-emphasis="return"]');
    if (!button || visible('[data-route-emphasis][aria-pressed="true"]')) return;
    button.click();
    return () => {
      if (button.isConnected && button.getAttribute("aria-pressed") === "true") button.click();
    };
  }

  const routeOptionsStep = step([".map-language-options", "[data-language-add]", "#map-language-text"], "把走法放进自己的安排", () => {
    const settings = document.querySelector(".map-language-results:not([hidden]) .map-language-options");
    if (!settings) return "地点查完后，可以打开行程选项，按自己的安排选日期和交通方式。";
    if (visible('[data-language-preview][data-state="ready"] [data-route-part="return"]')) return "想比较步行、公交和驾车，可以在这里换一种方式，再查一下来回怎么走。\n\n先确认日期，点「加入行程」就能把这趟往返留到那一天。";
    if (!settings.querySelector("#map-language-departure")) return "想比较公交、步行和驾车，可以在「出行选项」里换一种，再点「查看路线」。想把这两站留到某一天，先选日期，再从路线结果点「加入行程」。";
    return "看完走法，再按自己的时间来。这里能改日期、几点出门、几点结束，也能换交通方式。要赶车或还想顺路去别处，可以先比较一下站序。\n\n点「生成路线」可以把这些站加入行程。选了多天，会先看到按天排好的草案，确认后再保存。";
  }, { run: ({ visible, reveal }) => visible(".map-language-options") ? void reveal(".map-language-options") : false,
    avoid: [".map-language-choices", "[data-language-add]"] });

  function runCharacterExample({ visible, once, signal }) {
    if (once.has("portrait")) return;
    const panel = document.getElementById("characters");
    if (!panel?.hasAttribute("data-awaiting-image")) return;
    const chooser = visible("#character-try-sample");
    if (!chooser || chooser.disabled) return false;
    const sample = panel.querySelector('#character-samples [data-person="wuxian"]') ||
      panel.querySelector('#character-samples [data-person="giyu"]') ||
      panel.querySelector("#character-samples [data-sample]");
    if (!sample) return false;
    once.add("portrait");
    panel.dispatchEvent(new CustomEvent("roam-guide-sample", { detail: { button: sample, signal } }));
  }

  function runImageExample({ visible, once, signal }) {
    if (once.has("image-batch")) return;
    const samples = visible("#image-samples");
    if (!samples || samples.disabled) return false;
    once.add("image-batch");
    samples.closest(".lab-panel").dispatchEvent(new CustomEvent("roam-guide-samples", { detail: { signal } }));
  }

  function runLandExample({ visible, once, signal }) {
    if (once.has("land-example")) return;
    const sample = visible("#land-try-sample:enabled");
    if (!sample) return false;
    once.add("land-example");
    sample.closest(".lab-panel").dispatchEvent(new CustomEvent("roam-guide-sample", { detail: { signal } }));
  }

  function showMonthExample(container) {
    return ({ visible, fill, once }) => {
      if (once.has(container)) return;
      const slider = visible(`${container} [data-slider]`);
      const play = visible(`${container} [data-play]`);
      if (!slider || slider.disabled || !play || Number(slider.max) <= Number(slider.min)) return false;
      if (play.getAttribute("aria-pressed") === "true") return;
      if (slider.dataset.guideMonth === undefined) return false;
      if (slider.dataset.guideMonth === "") return;
      fill(`${container} [data-slider]`, slider.dataset.guideMonth, "input");
      once.add(container);
    };
  }

  function playMonthExample(container) {
    return ({ visible, fill }) => {
      if (!visible(`[data-guide-atlas-preview] ${container}`)) return;
      if (visible("#map-workspace-canvas[data-map-scene-change]")) return false;
      const play = visible(`${container} [data-play]:enabled`);
      const slider = visible(`${container} [data-slider]:enabled`);
      if (!play || !slider) return false;
      if (play.getAttribute("aria-pressed") === "true") return;
      const { guideMonth, guideEndMonth } = slider.dataset;
      if (guideMonth === undefined || guideEndMonth === undefined) return false;
      const end = Number(guideEndMonth);
      if (!guideMonth || end <= Number(guideMonth)) return;
      if (slider.value !== guideMonth) fill(`${container} [data-slider]`, guideMonth, "input");
      play.click();
      const observer = new MutationObserver(() => {
        if (Number(slider.value) >= end) stop();
      });
      function stop() {
        observer.disconnect();
        if (play.isConnected && play.getAttribute("aria-pressed") === "true") play.click();
      }
      observer.observe(slider, { attributes: true, attributeFilter: ["aria-valuetext"] });
      return stop;
    };
  }

  function fillStatisticsQuery(selector, query = tourName) {
    return ({ visible, fill, once }) => {
      const field = visible(selector);
      if (!field) return false;
      if (!visible("[data-guide-atlas-preview]")) {
        if (!field.value.trim()) fill(selector, query);
        return;
      }
      if (field.value === query && once.has(field)) return;
      fill(selector, query);
      field.form?.requestSubmit();
      once.add(field);
    };
  }

  function clearActivityExample({ visible, once }) {
    const search = visible("#catalog-query");
    if (search?.value !== tourName || !once.has(search)) return;
    visible("[data-guide-atlas-preview]")?.querySelector("#atlas-activities [data-clear-query]")?.click();
  }

  const atlasActivityLink = "#catalog-details [data-record-list] [data-catalog-record]";
  const atlasActivityRecords = [
    step([atlasActivityLink, "#catalog-details [data-coverage]", "#catalog-details > summary"], "从这里打开一场活动",
      () => visible(atlasActivityLink)
        ? "点活动标题先到地图看场馆，再从那张活动卡进日历选日子。还在展期内的话，回到活动卡就能把它排进当天的行程。想继续看图时，点「返回统计」。"
        : "这个范围还没有场次。可以换月份或城市，再打开明细。查到的活动即使点位待核，也能看公开日期和出处。",
      { section: "从明细找到一场活动", reveal: "#catalog-details", avoid: ["#catalog-details [data-venue]", "#catalog-details .mobility-record-source"] }),
    step(["#catalog-details [data-export='xml']", "#catalog-details [data-downloads]", "#catalog-details > summary"], "带走当前这份明细",
      "选了一处场馆，XML 就只收它的场次。日期、公开来源和已定位的坐标也会一同保存。想把看到的图带走，可以下载 SVG，用浏览器打开。"),
  ];

  function showStatisticsView(dataset, mode, demonstrate) {
    return (controls) => {
      const choice = controls.visible(`.mobility-datasets [data-dataset-choice="${dataset}"]`);
      if (!choice) return false;
      const preview = choice.closest("[data-guide-atlas-preview]");
      if (!preview) return;
      if (choice.getAttribute("aria-pressed") !== "true") choice.click();
      if (dataset === "tours" && mode !== "static" && controls.visible("#tour-query")?.value === tourExample) {
        preview.querySelector("#atlas-tours [data-clear-lookup]")?.click();
      }
      const tab = controls.visible(`#atlas-${dataset} .mobility-tabs [data-mode="${mode}"]`);
      if (!tab) return false;
      if (tab.getAttribute("aria-pressed") !== "true") tab.click();
      if (dataset === "activities" && mode === "dynamic") clearActivityExample(controls);
      return demonstrate?.(controls);
    };
  }

  function statisticsSelection(dataset, selector, preferred) {
    return ({ visible }) => {
      const panel = visible(`[data-guide-atlas-preview] #atlas-${dataset}`);
      if (!panel) return;
      const field = panel.querySelector(selector);
      if (!field || field.disabled || field.options.length < 2) return false;
      if (field.value) return;
      const example = [...field.options].find(option => option.value === preferred) || field.options[1];
      field.value = example.value;
      field.dispatchEvent(new Event("change", { bubbles:true }));
    };
  }

  const selectActivityCity = statisticsSelection("activities", "[data-city]", "上海市");
  function showActivityCity(controls) {
    clearActivityExample(controls);
    return selectActivityCity(controls);
  }
  const selectTourRoute = statisticsSelection("tours", "[data-route]", "上海 → 杭州");
  const statisticsRoute = `${readyMapScene} .mobility-layer:not([hidden]) .mobility-guide-route`;

  function playWalkingExample({ visible }) {
    if (!visible('[data-guide-atlas-preview] #atlas-activities[data-mode="flow"]')) return;
    const play = visible(".mobility-replay button");
    if (!play) return false;
    if (play.textContent === "暂停") return;
    play.click();
    return () => {
      if (play.isConnected && play.textContent === "暂停") play.click();
    };
  }

  const topicTitleField = '[data-topics-form="create"] input[name="title"]';
  const topicEntryForm = '[data-topics-form="entry"]';
  const topicNoteForm = '[data-topics-form="manual"]';
  const topicMove = '.topics-items button[data-topics-action="move-down"]:enabled';
  const topicItemCopy = ".topics-items .topics-item-copy";
  const topicItemTools = ".topics-items .topics-item-tools";
  const topicLayoutReturn = '.topics-source-head [data-topics-action="edit-topic"]';
  const topicExample = "罗小黑战记";
  function fillTopicExample({ visible, fill }) {
    const field = visible(topicTitleField);
    if (!field) return false;
    if (!field.value && !visible(".topics-builder-results")) fill(topicTitleField, topicExample, "input");
  }
  function findTopicExample({ visible, fields, once }) {
    const field = visible(topicTitleField);
    const search = visible("[data-builder-search]");
    if (!field || !search) return false;
    if (once.has(search) || fields.get(field)?.value !== "" || field.value !== topicExample) return;
    once.add(search);
    search.click();
  }
  function fillTopicNote({ visible, fill }) {
    const form = visible(topicNoteForm);
    if (!form || ["title", "note", "link"].some(name => form.elements[name].value.trim())) return;
    fill(`${topicNoteForm} [name="title"]`, "散场时的河边", "input");
    fill(`${topicNoteForm} [name="note"]`, "画面转进夜色时，河对岸的灯亮了两次。下次重看，留意这段的音乐。", "input");
  }

  function showCalendarSearch({ visible, fill }) {
    const field = visible("#calendar-event-query");
    if (!field) return false;
    if (field.value.trim()) return;
    field.closest(".hub-calendar-page").dispatchEvent(new CustomEvent("roam-guide-calendar-search", { detail: { fill } }));
    if (!field.value) return false;
  }

  function showCalendarDay({ visible, fields }) {
    const field = visible("[data-guide-preview] #calendar-event-query");
    if (!fields.has(field)) return;
    visible("#calendar-search-list [data-calendar-search-hit]")?.click();
  }

  function previewPanel(panel, view, { signal, cleanup }) {
    if (!panel.hasAttribute("data-guide-preview")) panel.dispatchEvent(
      new CustomEvent("roam-guide-preview", { detail: { view, signal, cleanup, demo: true } }),
    );
  }

  function showVisitDay(controls) {
    const { visible } = controls;
    const current = visible("#visits-chart");
    if (!current) return false;
    if (current.querySelector('[aria-pressed="true"]')) return;
    previewPanel(current.closest(".hub-calendar-page"), "upcoming", controls);
    const chart = visible("[data-guide-preview] #visits-chart");
    if (!chart) return;
    const day = [...chart.querySelectorAll("[data-visit-date]")].find((entry) =>
      Number(entry.querySelector("strong")?.firstChild?.textContent) > 0);
    if (!day) return false;
    day.click();
  }

  function showCalendarBirthday(controls) {
    const { visible, fill } = controls;
    const selector = "#birthday-character-search .role-search-form input";
    const field = visible(selector);
    if (!field) return false;
    if (field.value.trim() || visible("#birthday-manual[open]")) return;
    previewPanel(field.closest(".hub-calendar-page"), "birthdays", controls);
    const example = fill(selector, "乔苓");
    if (example?.closest("[data-guide-preview]")) example.form.requestSubmit();
  }

  function newsExample(view) {
    return (controls) => {
      const { visible, fill } = controls;
      const field = visible("#hub-news-query");
      if (!field) return false;
      if (field.value.trim()) return;
      const sample = view === "saved" ? visible("#hub-news-list .ne-item h2")?.textContent.trim().slice(0, field.maxLength) : "罗小黑战记";
      if (!sample) return;
      previewPanel(field.closest(".hub-news"), view, controls);
      const example = fill("[data-guide-preview] #hub-news-query", sample, view === "online" ? undefined : "input");
      if (view === "online") example?.form.requestSubmit();
    };
  }

  const calendarDayGuide = [
    step([".calendar-day[aria-pressed='true']", "#agenda-date"], "从日期看当天安排", "亮起的格子是选中的日期，旁边列着当天的活动和角色生日。想换一天，点日期格。找别的月份，用月历上方的箭头，随时可以点「今天」回来。", {
      section: "先看这一天", startWhen: () => visible(linkedCalendarEvent), run: showCalendarDay,
      also: [linkedCalendarEvent, "#agenda-date"], avoid: [".agenda-entry.is-linked", ".month-controls"],
    }),
    step([".agenda-entry.is-linked .agenda-event-dates", "#agenda-items .agenda-event-dates", "#agenda-summary"], "核对开场和档期", "展览开好几天时，记得看选中那天是否闭馆。演出和放映可以核对开场时间。看到「变更」，就从卡片打开原公告。", { avoid: [".agenda-entry.is-linked .agenda-actions", "#agenda-date"] }),
    step([".agenda-entry.is-linked .agenda-actions", "#agenda-items .agenda-actions", ".calendar-map-link"], "把想去的场次留下来", () =>
      visible(calendarEventMap.join(","))
        ? "点爱心可以收藏这一场。想接着核对地址和交通，点气泡里的「到地图接着讲」，就会打开这场活动。"
        : "看到想去的场次，可以点爱心收藏，下次用「只看收藏」找回来。有地图链接时，也能顺着它核对地址和交通。",
      { avoid: ["#agenda-date", ".agenda-entry.is-linked h3"],
        onward: { link: calendarEventMap, label: "到地图接着讲", ready: mapGuideArrival } }),
    step("#export-calendar", "带走这个月的安排", "选好月份和筛选，再点「导出日历」。下载的 .ics 文件可以用系统日历打开。文件会按已公布的安排略过闭馆日和取消的场次。"),
  ];

  const newsReaderAvoid = [".news-reader-top", ".news-reader-body h2", ".news-reader-actions",
    ".news-reader .ai-response", ".news-reader .ne-schedule > summary"];

  const guides = {
    entrance: [
      step("#enter-site", "欢迎来次元漫游", "这里可以查动画和角色、找线下展览，也可以玩一局小游戏。点「进入首页」，先看看今天想逛哪儿。", { avoid: ["#entrance-heading"] }),
    ],
    home: [
      step(".home-spotlight-picks", "先从一张封面逛起", "这排小图可以换封面。用键盘时，在任意一张小图上按左右键也能切换。下一步看看封面上的入口。", { section: "从首页出发", avoid: [".home-spotlight-copy", ".home-anime-search"] }),
      step(".home-spotlight-actions", "从封面打开下一页", "封面左下角能打开作品、角色或专题。有「找相关活动」时，点它就能接着看这部作品的线下场次。讲完会回到你刚才看的封面。", {
        run: (controls) => {
          const scene = controls.visible(".home-spotlight");
          if (!scene || controls.once.has(scene)) return;
          controls.once.add(scene);
          previewPanel(scene, "cover", controls);
        }, avoid: [".home-spotlight-picks", ".home-spotlight-copy h1"],
      }),
      step(".home-anime-search", "搜一部想看的动画", () => document.querySelector("#home-animation-query")?.value === "罗小黑战记"
        ? "搜「罗小黑战记」，电影和剧集就能一起找。看年份选一部，点片名就能看详情。想看全部结果，直接按回车。"
        : "这次保留了你已经输入的片名。按回车或点「搜索」就能看结果，系列作品可以用年份和副标题区分。",
        { run: (controls) => {
          const field = controls.visible("#home-animation-query");
          if (!field) return false;
          if (field.value && !controls.fields.has(field)) return;
          controls.fill("#home-animation-query", "罗小黑战记");
          const demo = new AbortController();
          previewPanel(field, "suggest", demo);
          return () => demo.abort();
        }, also: "#home-matches", avoid: [".home-shortcuts", ".home-spotlight-copy"] }),
      step(".home-shortcuts", "查活动、排路线", "想找有空那天的漫展，先翻活动日历。已经挑好场馆，就去规划路线，把想去的几站一起写下来。手里有角色截图或一批要整理的图，从「漫游助手」进去就能处理。", { avoid: [".home-anime-search"] }),
      step(['[data-home-collection="for-you"]', ".home-collection-choices", "#home-collection-title"], "从片单里接着找",
        () => visible('[data-home-collection="for-you"]')
          ? "想接着看续作，或是看看同一角色还在哪部动画里出现？「为你推荐」会按你最近看过的作品和角色来选片。点「跳过」，这部动画在这个浏览器里就会暂停推荐 30 天。"
          : "「近年作品」等是站内精选。开启本机推荐并浏览一些作品或角色后，有相关片单可看时，这里会出现「为你推荐」。",
        { section: "片单与推荐" }),
      step(['.home-related-links a[href^="#/subject/"]', '#home-collection-cards a[href^="#/subject/"]', "#home-collection-title"],
        "从片单打开一部作品", () => visible('[data-home-collection="for-you"][aria-pressed="true"]')
          ? "卡片旁的理由能帮你判断它和哪些作品、人物或题材有关。点片名或海报看详情，读完用「返回首页」接着挑。"
          : "点片名或海报看作品详情。想留着以后看，可以点爱心加入「我的片单」，再回首页接着挑。",
        { avoid: ['[data-home-collection="for-you"]'] }),
    ],
    discover: [
      step(["#discover-tab-featured", ".hub-discover h1"], "想找一部动画，从片单开始",
        "有片名就直接搜。还没决定看什么，可以先选「奇幻」「日常」之类的题材，或者从当前作品里随机抽一部。下方的作品卡能接着看首播、集数和资料。",
        { section: "找作品", avoid: ["#hub-search", "#hub-genre"] }),
      step("#hub-search", "用片名查一遍", () => document.querySelector("#hub-query")?.value.trim() === "罗小黑战记"
        ? "这里搜的是《罗小黑战记》。先看年份和类型，分清电影和连载。海报下有平台名的，点一下就能打开这一版的作品页。"
        : "中文名、简称和作品原名都能搜。系列里的短片、电影和新作可能会排在一起，先看副标题和年份，再打开想找的版本。",
        { run: discoverExample("featured", "#hub-query", "罗小黑战记"), avoid: ["#hub-discover-meta", ".discover-order"] }),
      step([".discover-order", "#hub-genre", "#hub-search"], "先挑版本，再看下一页", () => visible(".discover-order")
        ? "搜出好几季时，想找新的一部就按「最近首播」，想看收藏人数就选「收藏热度」。换页会接着用同一个片名和排序。"
        : "还没提交搜索时，可以从这儿挑题材。搜出好几季或电影后，也能按首播日期或收藏人数排。"),
      discoverCard,
    ],
    search: [
      step("#hub-search", "接着看手头这次搜索",
        "可以搜片名、简称或原名。点海报看作品资料。想在视频平台接着找，点「去平台搜」旁的平台名，片名会一起带过去。",
        { section: "查片名与版本", avoid: [".discover-order", "#hub-discover-meta"] }),
      step([".discover-order", "#hub-search"], "按想找的版本排序",
        "「推荐」先放与片名贴得近的结果。找新一季可以按首播日期排，想看收藏人数则选「收藏热度」。翻页会沿用这个片名和排序。"),
      discoverCard,
    ],
    topics: [
      step([".hub-topic-card[data-work='hei']", ".hub-topic-card", "#discover-tab-topics"], "一部作品可以从好几个角度看",
        "想看《罗小黑战记》里的人物，就从它的专题进去。作品介绍、人物、剧照和线下活动都放在同一个专题里，读完一段故事能接着去翻对应的画面。",
        { avoid: [".discover-topic-bar"] }),
      step(".discover-topic-bar .button", "把自己想留的内容放在一起",
        "点「新建专题」，选张封面，就能把作品、人物、活动和路线收在一起。要接着整理，回到「我的专题」打开它。",
        { also: ".discover-topic-library" }),
    ],
    characters: [
      step([".role-work-tabs", ".role-profile h3", ".role-search-form", "#discover-tab-characters"], "从作品和人物互相找", () => visible(".role-work-tabs")
        ? "知道是《罗小黑战记》里的角色，可以先选这部作品。下方是本站收录的人物，点击就能看他的故事和出场画面。"
        : "人物资料会列出角色的名字和登场作品。想比较同一部作品里还有谁，可以清掉角色名，再从作品名单里挑人。",
        { section: "从作品和名字找人", avoid: [".role-search-toolbar"] }),
      step(".role-search-form", "只记得名字，也能查",
        "可以用全名、常用的称呼或原文名搜索。比如查「罗小黑」时，先认一下名字和作品出处，再点开人物资料。同名的人要看他在哪部作品里登场。",
        { run: discoverExample("characters", roleLookup, "罗小黑"), avoid: [".role-search-status", ".role-match:first-child"] }),
      step([".role-match", ".role-profile h3", ".role-search-status:not(.sr-only):not(:empty)", ".role-search-form"], "认准角色，再看他在哪儿出场",
        () => visible(".role-match, .role-profile")
          ? "点名字可以查看人物资料。资料里有公开出处时，还能顺着他登场的作品去看。只认得一张脸，下一步看怎么用截图继续找。"
          : "搜索结束后会列出找得到的角色。结果少时，可以试全名或原文名。只认得一张脸，下一步看怎么用截图继续找。",
        { avoid: [".role-search-form", ".role-image-search"] }),
      step(".role-image-search", "手上只有截图，就从画面找",
        "点「用截图找角色」会打开漫游助手。选人物清楚的一帧，看看本站模型和参考图库找到了谁，再进人物资料核对。想知道最近什么时候能看到新作，下一章可以查播出安排。",
        { section: "从画面找人", avoid: [".role-search-form"] }),
    ],
    season: [
      step([".season-days [aria-pressed='true']", "#season-range"], "这周哪一天有更新",
        "这排日期是本周的播出安排。比如周五有空，就选周五看那天的动画和续作。要找当天节目，选标着「今天」的那一格。卡片上有公开排期时会列出集数和播出时间。",
        { section: "看这周的播出安排", avoid: [".season-actions", "#season-source-status"] }),
      step("#season-follow", "只看自己在追的作品",
        "「只看收藏」会从当天的放送表里找出你收藏的动画，再点一次就能看全。想核对最新排期，可以点旁边的「更新」。",
        { section: "接着追收藏里的动画", avoid: [".season-days"] }),
      step([".hub-empty-options:has([data-show-season], [data-season-day])", "[data-retry]", ".hub-air-link", ...discoverResult], "看当天还有什么可追",
        () => {
          if (visible("[data-show-season]")) return "这一天没有排到你收藏的动画。点「查看当天新番」，可以留在这一天，看看有哪些别的作品在播。";
          if (visible("[data-season-day]")) return "这一天暂未收录播出安排。点这里看有更新的日期，也可以用上面那排日期自己选。";
          if (visible("[data-retry]")) return "这次没有读到放送表。点「重试」可以重新读取，选好的日期和收藏筛选会保留。";
          if (visible(".hub-air-link")) return "点卡片上的平台名，可以查看那里的播放页或排期。想核对片名、是哪一季和有哪些集，点海报看作品资料。";
          if (visible(".hub-anime .hub-poster")) return "点海报可以找到作品的资料。标着「每周放送」的条目来自放送表，具体时间可以到作品的播放出处核对。";
          return "当天的作品会列在这里。想核对这次有没有读到各平台的排期，可以看日期下方的更新状态。";
        },
        { avoid: ["#season-follow", ".season-days"] }),
    ],
    popular: [
      step(["#heat-source[open] .heat-source-menu", "#heat-source > summary"], "从哪份榜开始看？",
        "「精选片单」从本站收录的作品里按 Bangumi 评分排名。还可以直接看 Bangumi 的收藏与评分、中文维基的条目阅读量，或 TVmaze 的剧集评分。\n\nB 站、爱奇艺等网站发布的榜单，可以从下面的「平台原榜」打开。",
        { section: "选榜单与时间范围", avoid: ["#heat-source > summary", ".heat-board-types"],
          run: ({ visible }) => {
            const menu = visible("#heat-source");
            if (!menu) return false;
            if (menu.open) return;
            menu.open = true;
            return () => { menu.open = false; };
          } }),
      step(["#heat-period:not([hidden])", ".heat-board-types [aria-pressed='true']"], "挑一个范围，再看排名",
        () => {
          if (visible('[data-heat-board="archive"][aria-pressed="true"]'))
            return "历年榜把全部年份和地区的动画放在一起，按累计收藏人数排。想单看国漫或某段时间，可以换到「热度榜」或「口碑榜」。";
          if (visible('[data-heat-board="rising"][aria-pressed="true"]'))
            return "升温榜比较最近 7 天和此前 7 天的阅读次数。想自己选统计时段，可以换到「阅读榜」。";
          if (!visible("#heat-period")) return "这份榜可以切换地区。想知道哪些剧集会纳入排名，打开「统计口径」。";
          const range = visible('#heat-period[aria-label="条目阅读统计时间范围"]') ? "哪段时间的条目阅读量" : "哪段时间首播或上映的作品";
          return `选好地区和榜单，再选${range}。想知道这一榜怎么算，打开「统计口径」。`;
        }),
      step([".heat-leader-link", "#heat-results .hub-empty h3", "#heat-results .hub-loading [role='status']", "#heat-status"], "从名次点进作品",
        () => {
          if (visible("#heat-results .hub-loading")) return "这份榜正在读取。读完后会列出当前范围内排在前面的作品。";
          if (!visible(".heat-leader-link")) return "当前没列出作品。可以换个范围或来源，也可以点「刷新」再试。";
          const link = visible(".heat-leader-link[target='_blank']")
            ? "带外链标记的片名会打开公开条目。" : "点片名可以打开本站的作品资料，核对是哪一季或哪一部电影。";
          return visible(".heat-chart[data-chart-engine='echarts']")
            ? `${link}想知道哪一根柱子对应哪部作品，点一下会定位到榜单的那一行。`
            : `${link}右边列了前几名，可以对照它们的分数或热度。`;
        },
        { section: "从榜单找到作品" }),
    ],
    saved: [
      step("[data-watch-status][aria-pressed='true']", "从想看或在看的作品里找",
        () => visible(".hub-empty a[href^='#/discover']")
          ? "第一次用，可以先去探索动画，点喜欢的作品旁的爱心。收藏后就能在这里按想看、在看、看过或搁置来找。"
          : "这排按钮按进度分组。找追到一半的，从「在看」打开。找暂时放下的，可以选「搁置」。旁边的数字会跟着当前搜索一起变。",
        { section: "从片单找作品", avoid: ["#hub-search", "#collection-order"] }),
      step([".hub-empty-options:has([data-clear-collection])", "#hub-search"], "按片名找，或者换个顺序",
        () => visible("[data-clear-collection]")
          ? "当前条件没有找到作品。点「清除条件」，会清掉关键词并回到全部进度。收藏和观看记录都还在。"
          : "收藏多了，可以用片名或原名找，也可以改按名称或年份排序。想看整份片单，清掉搜索词，再把进度切回「全部」。",
        { avoid: ["#hub-subfilters"] }),
      step("[data-watch-advance]", "刚看完一集，从这里记下",
        "动画卡片上的「+1 集」会更新当前版本的进度。电影通常显示「看完了」。记完后，作品会出现在对应的进度分组。",
        { section: "更新观看记录", optional: true, avoid: ["#hub-subfilters"] }),
      step("[data-watch-record]", "从进度打开观看记录",
        () => visible("[data-watch-advance]")
          ? "点卡片上的进度，可以换状态或直接写已看集数。点爱心会把它从片单收起，之后重新加入还能接着原来的进度。"
          : "看完的作品也能改记录。点卡片上的「看过」可以换状态，剧集也能改已看集数。观看记录只保存在当前浏览器里。",
        { optional: true, avoid: ["[data-watch-advance]"] }),
    ],
    "art-viewer": [
      step(".art-viewer-tools > span", "先把这张图看完整",
        "打开大图时会先看到整张画面。有「打开原图」时，可以在新标签页单独看这张图。",
        { avoid: [".art-viewer-tools [data-original]", ".art-viewer-tools [data-close]"] }),
      step([".art-viewer [data-original]", ".art-viewer-tools > span"], "再看原来大小的细节",
        () => visible(".art-viewer [data-original]")
          ? "现在按原尺寸显示。图比窗口大时，可以滚动看边角。普通查看时，再点一次「原尺寸」就能看回整张。"
          : "这张图在当前窗口能完整显示。遇到更大的图片，上方会出现「原尺寸」，可以按原来的像素查看。", {
        avoid: [".art-viewer-tools [data-close]"],
        run({ visible }) {
          const zoom = visible(".art-viewer [data-original]");
          if (!zoom) return false;
          if (zoom.getAttribute("aria-pressed") === "true") return;
          const sheet = zoom.closest(".art-viewer").querySelector(".art-viewer-sheet");
          const { scrollLeft, scrollTop } = sheet;
          zoom.click();
          return () => {
            if (!zoom.isConnected || zoom.getAttribute("aria-pressed") !== "true") return;
            zoom.click();
            sheet.scrollTo(scrollLeft, scrollTop);
          };
        },
      }),
      step(".art-viewer [data-close]", "看完回到刚才那张图", "关掉大图或按 Esc，会回到原来的封面或剧照。可以从那里接着翻看。"),
    ],
    "watchlist-dialog": [
      step('.watchlist-dialog select[name="status"]', "给这一版记个进度",
        "想留到以后看，选「想看」。已经开始追，就选「在看」。暂停一阵可以放进「搁置」，以后接着记。",
        { reveal: ".watchlist-dialog .watchlist-editor", avoid: [".watchlist-dialog .watchlist-actions"] }),
      step(['.watchlist-dialog input[name="seen"]', ".watchlist-dialog [data-watch-next]"], "接着上次看到的地方",
        () => visible('.watchlist-dialog input[name="seen"]')
          ? "记下已经看完的集数。刚追完一集，也可以用「+ 看一集」。讲解里的试填会在退出时恢复。"
          : "看完这部电影，可以点「看完了」。以后想改状态，重新打开这条记录即可。", {
        avoid: [".watchlist-dialog [data-watch-save]"],
        run({ visible, fill }) {
          const statusField = '.watchlist-dialog select[name="status"]';
          const countField = '.watchlist-dialog input[name="seen"]';
          const count = visible(countField);
          if (visible(statusField)?.value !== "planned" || count?.value !== "0" || Number(count.max) < 2) return;
          fill(statusField, "watching");
          fill(countField, "1", "input");
        },
      }),
      step(".watchlist-dialog [data-watch-save]", "确认后再保存",
        () => `改好后点「${document.querySelector(".watchlist-dialog [data-watch-save]")?.textContent.trim() || "保存进度"}」。观看记录只留在这个浏览器，每个版本都可以分别记。`),
    ],
    "work-pins-dialog": [
      step([".work-pins-current", "#work-pins-title"], "把常查的作品留在手边",
        "固定以后，这一栏会记住它。以后查活动或消息，在作品选项里就能直接选。"),
      step(".work-pins-search", "用片名找一部作品", "可以写中文片名、简称或原名，再点「查找」。同名作品可以看海报和原名来区分。", {
        run({ visible, fill }) {
          const selector = ".work-pins-search input";
          const field = visible(selector);
          if (field && !field.value.trim()) fill(selector, "斗破苍穹");
        }, avoid: [".work-pins-current"],
      }),
      step([".work-pins-result", ".work-pins-search"], "这次用，还是以后也常用",
        "看到「本次筛选」时，可以只在这次选用。经常查的就点「固定」。想移走某部作品，可以点上方片名旁的小叉。"),
    ],
    subject: [
      step([".hub-subject-poster", ".hub-subject h1", "#content h1"], "先看作品资料", "海报、简介和首播资料在这里。点海报可以放大，长简介可以按需要展开。"),
      step([".series-picker select", "#hub-subject-save"], "切版本或加入片单", "有其他版本时可以直接切到对应一季或电影。加入片单后，既能留着待看，也能记下进度。"),
      step([".subject-outings", "#hub-subject-topic", ".hub-subject .hub-source"], "沿着作品继续逛", "把这部作品加入自己的专题。出现相关活动时，可直接跳到对应日期或场馆。"),
    ],
    work: [
      step(".hub-work-tabs", "这里是一部动画的专题", "想知道一部动画讲什么，可以先在「作品」看简介。记得某个人或一幕画面，去「人物」或「剧照」找。想看展演或新消息，后两栏也围绕当前这部动画。\n\n这份讲解会沿着上面这一排走。讲到哪一栏，页面就会跟到哪一栏。"),
      step([".work-view-notes > summary", ".work-view-metadata"], "先读这部作品的简介", "概要适合还没看过的人。从这里展开，可以沿作品里几个重要段落往下读。有 TV 版、电影或续作的，也能从作品资料切到自己正看的那一部。", { reveal: ".work-view-notes" }),
      step('[data-work-panel="cast"]', "从故事里认识人物", "在作品简介里遇到一个想认识的名字，可以接着去「人物」查。下一章会带你看这里的人物是怎样分组的，也会接到对应的故事和剧照。"),
    ],
    "work:cast": [
      step([".ct-groups", ".ct-people"], "这里是这部动画的人物册", "角色多时，可以先选一组，再点人名。当前选中的角色会出现在下方。"),
      step([".ct-detail-tabs", "#ct-person-content", "#cast-detail h2"], "沿着角色的经历往下读", "初次认识这个人，可以先读介绍。想回看一段剧情，再切到故事，展开相应的小节看画面和出处。还在追番的话，可以把涉及后面情节的段落留到看完再读。"),
      step(["[data-open-person-gallery]", '[data-work-panel="gallery"]'], "把这个人的剧照找出来", "想找图时，从人物资料点「查看剧照」，下一页会先列出这个人出现的画面。进了剧照页还可以切回全部，也能改选别的人物。"),
    ],
    "work:gallery": [
      step([".ct-scene-filters", ".ct-gallery-header h2", '[data-work-panel="gallery"]'], "想看谁，就从这里选", "可以翻全部剧照，也可以只看某个人物。下面的缩略图会和画面一起换。", { avoid: [".ct-scene-viewport"] }),
      step(['#work-panel-gallery .ct-scene-frame[aria-hidden="false"]', ".ct-scenes[data-source-only] [data-scene-source]", ".ct-scene-viewport"],
        "看全图和出处", () => visible(".ct-scenes[data-source-only]")
          ? "点「查看原剧照」可以打开出处。用左右箭头换一幅，题注和出处会一起更新。"
          : "点剧照，或选中后按回车，可以放大看细节。按 Esc 回来时，刚选的人物和剧照都在。",
        { avoid: [".ct-scene-thumbs", ".ct-scenes:not([data-source-only]) .ct-scene-links"] }),
      step([".ct-scene-links", ".ct-scene-thumbs"], "沿着画面接着看", "点缩略图或按左右方向键换图。可以顺着出处找原画面，也可以点「识别这张图」，把当前剧照直接带到识图页。\n\n如果想看看有没有这部作品的展览或演出，下一章会接到活动栏。"),
    ],
    "work:events": [
      step('[data-work-panel="events"]', "想找这部动画的线下活动", "这里只看和这部作品有关的公开档期。能不能去，先看地点、活动日期和闭馆安排。"),
      step(["#work-panel-events a[href^='#/map?event=']", "#work-panel-events a[href^='#/map']", "#work-panel-events a", '[data-work-panel="events"]'],
        "从这页去现场", () => visible("#work-panel-events a[href^='#/map?event=']")
          ? "同一场巡展可能去过好几座城，先对照活动下面的日期和场馆。点「到地图接着讲」，会打开眼前这一场，接着核对地址和日历。"
          : "还没选定场次时，可以带着这部作品到活动地图再查。下一章的情报栏也能找新公告和改期消息。",
        { onward: { link: ["#work-panel-events a[href^='#/map?event=']", "#work-panel-events a[href^='#/map']"],
          label: "到地图接着讲", ready: mapGuideArrival } }),
    ],
    "work:news": [
      step(["#work-news > a", "#work-news", '[data-work-panel="news"]'], "只看这部作品的消息", () =>
        visible("#work-news [data-work-news-retry]") ? "这次没能读到最新消息，点「重试」可以再读一次。也可以点上方的「更多消息」继续查。"
          : "这里收了这部作品的公开动态，适合找新档期、活动变更和发布消息。"),
      step(["#work-panel-news .section-heading a", "#work-panel-news a", '[data-work-panel="news"]'], "到情报站接着查", "点消息标题可读原文。要查更多，点「更多消息」就会带着这部作品去情报站。"),
    ],
    "news-reader": [
      step(".news-reader .news-reader-actions .ne-read-source", "先认准发布方",
        "上方是发布方和发布时间。展期、场馆和入场安排，可以到「阅读原文」核对。",
        { also: ".news-reader-top > p", avoid: newsReaderAvoid }),
      step([".news-reader [data-news-reader-ai]:not([hidden])", ".news-reader [data-news-reader-notes]", ".news-reader h2"], "公告太长时可以先理要点", () =>
        visible(".news-reader [data-news-reader-ai]:not([hidden])")
          ? "点「用武大 AI 解读」，可以先看公告要点。预约、改期等细节，临行前再到发布方核对。"
          : "先读这里的原文摘录。想对照日期和场馆，还可以到漫游助手查看原文要点。",
        { avoid: newsReaderAvoid }),
      step(".news-reader [data-news-reader-workbench]", "在漫游助手接着看",
        "从这里打开同一则公告，接着核对日期和场馆。到地图看过之后，返回还能接着读。",
        { avoid: newsReaderAvoid }),
    ],
    library: [
      step(".news-scope-tabs", "先决定从哪儿找消息", "动画有新活动时，可以先翻本站收录的公开公告。想查刚发布的消息，可以在线搜。已经收藏过的公告，去「我的收藏」就能找回来。", { section: "找到一则公告", avoid: ["#hub-news-search", "#hub-news-refresh"] }),
      step("#hub-news-search", "按作品或活动名查", "想集中看一部作品，可以直接搜片名，再按类型和语言缩小范围。下方的固定作品也能直接点，常看的片子可以从「管理」里选。", { run: newsExample("local"), avoid: ["#hub-news-work", "#news-work-guide"] }),
      step(["#hub-news-list .ne-read-source", "#hub-news-list .ne-item h2", "#hub-news-refresh"], "先核对发布方和日期", "「阅读原文」会打开发布页。点「读公告」可以先看摘录，再用「在漫游助手打开」接着查场次和要点。", { section: "核对并留存", avoid: ["#hub-news-list .ne-item h2", "#hub-news-list .ne-item .ne-bookmark"] }),
      step(["[data-news-bookmark]", "button[data-news-scope='saved']"], "遇到有用的公告，先留着", "点公告旁的爱心，就能把它留在收藏里。读到有明确档期和场馆的活动，可以打开「公告场次」，从已核对的场次跳到地图。", { avoid: ["#hub-news-search"] }),
      step(["#hub-news-refresh", ".news-masthead"], "更新之后再核对档期", "「更新资讯」旁会显示进度。想看看哪段时间公告最集中，可以打开「公告统计」，在图上点一周，再回头找当时发了什么。", { avoid: [".news-data-link"] }),
    ],
    "library:online": [
      step("#hub-news-search", "看看作品最近有什么消息", "片名、角色名和活动名都可以搜。想找某一站的消息，可以再加上城市、活动全名或年份。", { run: newsExample("online"), avoid: ["#news-query-context", "#hub-news-list .ne-item"] }),
      step([onlineHeadline, '[data-news-find-events]', '#hub-news-search [type="submit"]'], "找到消息，先看出处",
        () => visible(onlineHeadline)
          ? "标题上方写着消息来自哪里，左边是发布日期。点标题就能读原文。查展览或演出时，记得看看主办方后来有没有改期。"
          : visible("#hub-news-list [data-retry]")
            ? "这次公开来源没能响应，可以在结果区点「重试」。站内收录的公告也还可以按名称查。"
            : visible("#hub-news-list [data-news-find-events]")
              ? "这次没有找到相关资讯。想查同名展览和演出，可以带着刚才的关键词去活动地图。"
              : "搜到消息后，点标题就能读原文。结果太宽，可以再加城市或完整活动名，确认是不是想去的那一站。",
        { avoid: ["#hub-news-query", "[data-news-bookmark]"] }),
      step(["#hub-news-list [data-news-bookmark]", "button[data-news-scope='saved']"], "把想回看的消息留起来", "有用的公告可以先收藏，之后从「我的收藏」打开。想确认有没有改期，可以顺着链接看主办方原文。", { avoid: ["#hub-news-search"] }),
    ],
    "library:saved": [
      step("button[data-news-scope='saved']", "打开收藏过的消息", "点公告旁的爱心，它就会出现在这里。之后想核对日期或改期，打开同一条再看原文。", { avoid: ["#hub-news-search", "#hub-news-list"] }),
      step("#hub-news-search", "在收藏里再搜一次", "收藏一多，可以用片名或关键词找回那一条。想从列表移除一条，点它旁边已经亮起的爱心。", { run: newsExample("saved"), avoid: ["#hub-news-list .ne-item"] }),
    ],
    map: [
      step(["#map-city-launch", "#map-filter-form"], "先从这张地图找活动", "周末想去原画展，可以先把范围缩到你在的城市，然后用「活动」搜展名或作品。已经知道展馆叫什么，就切到「地点」，直接查百度地图上的门牌和分馆。\n\n这一章找活动，接下来用同一张地图核对去处、看各地的档期。"),
      step("#map-filter-form", "试搜《时光代理人》", "搜索框里已经填了《时光代理人》。实际查找时，点右边的放大镜，可以按城市和日期筛选。下一步先用本站的公开目录，演示怎么读结果。", { ...fill("#map-query", tourName), avoid: ["#map-city-launch", "#map-assistant-launch"] }),
      step([mapActivityExampleLink, "#map-events .map-announcement-group > summary", "#map-events [data-map-result]", "#map-events", "#map-refresh-activities"],
        "从活动卡打开场馆", () => visible(mapActivityExampleLink)
          ? "这是本站已收录的跨城场次。先对照卡片上的日期、城市和场馆。想继续讲这场活动，点「到地图接着讲」，就能核对门牌、开场时间和原公告。"
          : visible(".map-guide-example") ? "公开目录里暂时没有这个示例的档期。讲完后，可以换部作品，或把范围扩大到其他城市。"
            : "打开一条活动，可以看场馆和举办日期。跨几天的展先看闭馆安排，演出和放映可以核对开场时间。",
        { onward: { link: mapActivityExampleLink, label: "到地图接着讲", ready: mapGuideArrival },
          run({ visible, signal }) {
            if (!matchMedia("(min-width: 1000px)").matches) return;
            const map = visible(".map-page");
            if (!map) return false;
            const detail = { term: tourName, signal };
            map.dispatchEvent(new CustomEvent("roam-guide-activity-example", { detail }));
            return detail.restore;
          } }),
      step("#map-toggle-filters", "只找这几天能去的展", "「筛选」里可以选作品、类型、档期，也可以只看核对过的活动。经常查的一组条件，可以存进「常用筛选」。"),
      step(["#map-assistant-launch", "#hub-trip-launch"], "想连着去几站", "除了活动场馆，还想去附近的书店或博物馆，可以在「助手」里一起写下。它会先把地点列出来，等你认准地址再排路线。「行程」用来回看已经排好的日期、站序和出发时间。"),
      step([".map-toolbar", "#map-area-stats"], "地图上的几个常用操作", "「全部点位」能找回当前结果。想比较各地活动或巡展就点「统计」，想看卫星图、路况或记下地点就打开「图层」。"),
      step(".map-panel-grip", "给地图或列表腾点地方", "鼠标拖动边缘就能改宽度。键盘聚焦后也能用左右键。双击或按回车，可以恢复原宽度。", optional),
    ],
    "map:city": [
      step(["#map-city-input", ".map-primary-filters", "#map-filter-heading"], "先选要逛的城市", "输入城市名就能从列表挑。还没想好去哪儿，可以选「全国与海外」，一起看各地档期。"),
    ],
    "map:filters": [
      step(".map-primary-filters", "先定城市、作品和活动状态", "想找某部动画现在还有哪些展，就选作品和「进行中」。也可以找即将开始或已经结束的场次。"),
      step([".map-date-range", "#map-verified-only"], "按能出门的时间找", "选一天，或填一段日期。再按活动类型挑一遍，想优先看有明确出处的场次，就勾「只看已核对的活动」。"),
      step("#map-filter-favorites form", "把常查的条件存下来", "给这组条件起个名字，再点「固定当前筛选」。下次点名字就能重新用。想重新挑，可以点「重置筛选」。",
        { reveal: "#map-filter-favorites", avoid: ["#map-filter-done"] }),
      step(".map-source-status > summary", "看看档期有没有核对过", "这里有收录和核对的情况。点「查看结果」回列表，活动卡上还可以打开原公告。", { avoid: ["#map-filter-done"] }),
    ],
    "map:venue-filters": [
      step(".map-primary-filters", "先定城市，再找场馆", "切到地点搜索时，先选城市。同名的展馆、电影院或书店，可以回列表按地址分清。"),
      step(["#map-filter-favorites form", "#map-filter-favorites > summary"], "下次直接用这一组条件", "给筛选起个名字，常查的城市和关键词就能留下来。下次从「常用筛选」直接打开。", { ...optional, reveal: "#map-filter-favorites" }),
    ],
    "map:tools": [
      step(".map-native-layers", "按需要换一种看法", "标准底图适合找路。卫星图能看建筑和街区，选「卫星＋路网」还能看到道路。出发前也可以打开实时路况。", optional),
      step(["#map-tool-actions", "#map-extra-tools > summary"], "想看附近，还是在地图上记个点", "只关心眼前这片时，打开「只看当前范围」。也可以先选周边距离，再点地图定中心。想记地点或查坐标，用旁边两个按钮。",
        { ...optional, reveal: "#map-extra-tools", avoid: ["#map-radius"] }),
      step(".map-saved-pins > summary", "找回上次标的地点", () =>
        visible("#map-extra-tools > summary")
          ? "点「添加标注」后，在地图上选位置，再给它起个名字。保存的地点能在「我的地点」里找回，没保存的标记可以用「清除临时标注」清掉。"
          : "已经保存过的地点会留在「我的地点」。地图连上以后，还可以继续添加标注。", optional),
      step("#map-tool-heading", "底图准备好后，还有这些用法", "连上百度地图后可以切换底图、查附近或在图上标地点。地图如果暂时没连上，可以先回到活动列表查场馆和档期。", { onlyWhen: () => !visible(".map-native-layers, #map-extra-tools > summary, .map-saved-pins > summary") }),
    ],
    "map:venue": [
      step("#map-filter-form", "直接找一个场馆", "选「地点」后可以搜公共场馆。先选城市，同名地点更容易分清。", fill("#map-query", "湖北省博物馆")),
      step(["#map-events", "#event-detail"], "确认你要去的那一家", "对着地点名称和地址核对，同一家场馆的活动会集中显示。选定后可在百度地图定位或加入行程。"),
    ],
    "map:detail": [
      step(["#event-detail .map-detail-date", "#event-detail h2"], "核对日期和开放安排", "先看活动的日期和闭馆安排。点「在日历查看」可以回到对应日期。"),
      step(["#event-detail .map-venue-context", "#event-detail .detail-venue"], "核对场馆与地址", "遇到同名场馆，先看城市、分馆和楼层。需要确认进哪个门，可以打开活动原文。"),
      mapVenueLocate,
      step("#event-detail .map-event-cover a", "点海报看大图", "想看清海报上的场次和入场说明，点一下就能放大。关掉大图，还是这条活动。", optional),
      step(["#save-event", "#map-add-topic"], "接着安排行程，或留作资料", () => {
        if (visible("#save-event[data-map-save-venue]"))
          return "如果还想去看看这处场馆，可以单独把地点排进行程。想留着这条活动消息，可以加到专题。";
        return visible("#save-event") ? "选个合适的日期加入行程，也可以把活动放进自己的专题。当天闭馆或不在展期时，会提醒换个日期。"
          : "想留着这条消息，可以加到专题。遇到改期或取消，点原公告核对新的安排。";
      }),
      step(["#event-detail [data-map-read-notice]", "#event-detail .map-detail-evidence", "#event-detail .map-detail-source"], "有变化时看出处", () =>
        visible("#event-detail [data-map-read-notice]")
          ? "点「读公告要点」会先列出原文中的场次和出处。出现「用武大 AI 解读」时，可以请它整理较长的公告。临近出门时，顺着来源核对有没有改期或变更入场要求。"
          : "活动详情保留来源链接，用它核对改期、票务和入场。", optional),
    ],
    "map:place-detail": [
      step(["#event-detail .detail-venue", "#event-detail h2"], "这是一处场馆的地址", "先核对城市、场馆名和街道。遇到同名分馆，可以沿着下面的来源去看看是哪一处。"),
      mapVenueLocate,
      step(["#map-venue-schedule > summary", "#event-detail .map-detail-source"], "想知道这儿最近有没有展", "同一场馆收录过的活动会列在这里。要出门时，点开原文看开放时间和入场安排。"),
      step("#save-event", "下一趟想去，先把地点留着", "可以直接加入某天的行程，也可以收到自己的专题。换个日期或交通方式，到行程里再改。", { avoid: ["#map-add-topic"] }),
    ],
    "map:pin": [
      step("#event-detail h2", "这是你在地图上记下的位置", "手动记的地点保存在这个浏览器，可以和活动、场馆一起安排行程。"),
      step("#save-event", "把这一站排到一天里", "可以加入行程或专题。以后整理地图时，也能从地点卡移除这个标记。", { avoid: ["#map-add-topic", "#map-remove-pin"] }),
    ],
    "map:pin-edit": [
      step("#map-pin-name", "给图上的位置起个名字", "这是刚才点到的位置。起个容易认的名字，之后可以在「图层」的「我的地点」里找回。", fill("#map-pin-name", "展馆入口")),
      step(".map-pin-form [type='submit']", "满意了再保存", "保存后能加入行程或专题。刚才点偏了，可以取消，再回地图换个位置。"),
    ],
    "map:assistant": [
      step(".map-language-compose", "想去的地方，可以一起说", "想知道最近有什么展，可以问活动。已经想好几个去处，就把它们一起写出来，顺便说想步行还是坐地铁。助手会拆出想去的地点，再用百度地图查公共场馆、周边和交通。\n\n接下来拿武汉两处办过展的场馆走一遍。", { section: "说清想去哪儿" }),
      step(["#map-language-text", ".map-language-question"], "先说清武汉的两站", "这句示例写清了城市、起点、终点和出行方式。写自己的路线时，可以补上校区、分馆或入口。点「下一步」就用这句话核对两个地点。", fill("#map-language-text", expoRoute)),
      step([".map-language-choices", ".map-language-status", "#map-language-text"],
        "查完地点，先看看地址", routeLookupNote,
        { section: "认准地址再排路线", avoid: [".map-language-feedback", "[data-language-confirm] button"], run: runRouteExample("#map-language-text", field => {
          field.dispatchEvent(new Event("input", { bubbles: true }));
          const question = field.closest("#map-language")?.querySelector(".map-language-question");
          if (question && !question.hidden) question.click();
        }, expoRoute) }),
      step([roadGuideFrame, "[data-language-preview]", ".map-language-status", ".map-language-choices", "#map-language-text"],
        "沿着地图走一遍", routePreviewNote,
        { clipTo: "#event-map", also: "[data-language-preview][data-state=ready] strong",
          avoid: ["[data-language-preview]", "#map-fit"], run: runRoutePreview }),
      routeOptionsStep,
    ],
    "map:assistant-draft": [
      step("#map-language-text", "接着问你刚才写的事", "可以问最近哪里有活动，也可以用一句话写下计划。查路线时，最好把城市、地点和走法一起写清。"),
      step(".map-language-compose button[type='submit']", "先查地点，再决定怎么走", "点「问一下」提交。助手会先给出答案或查到的地点，路线要等你认准地址后再生成。"),
    ],
    "map:assistant-choices": [
      step([nearbyRouteStop, ".map-language-choices"], "核对想去的每一站", routeLookupNote, { avoid: ["[data-language-confirm] button"] }),
      step([".map-language-options .map-language-meta", ".map-language-options > summary"], "什么时候走，要不要分几天", "可以改日期、出发时间、天数和交通方式。看完夜场才回去的话，勾上「次日结束」，再填凌晨的时间。", { reveal: ".map-language-options", avoid: [".map-language-choices", "[data-language-confirm] button"] }),
      step(["[data-language-add]", ".map-language-confirm"], "地点都认对了，再排路线", "按当前选项生成当天路线，或先预览分日安排。想知道换个顺序能省多少时间，可以从「微调行程」比较顺路方案。"),
    ],
    "map:assistant-route": [
      step(".map-language-choices", "先核对起点和终点", () => visible("[data-language-preview][data-state='ready']")
        ? "地图上的 1 和 2 对应这里的两处地点。校园、火车站和展馆有不同入口，出发前可以再看一眼地址。"
        : routeLookupNote(), { section: "看懂这段路线", avoid: ["[data-language-add]"] }),
      step([roadGuideFrame, "[data-language-preview]", "[data-language-add]"], "沿着地图走一遍", () =>
        visible("[data-language-preview]") ? routePreviewNote() : "地点选好后，点「查看路线」。百度地图会画出走法，也会列出估计用时。坐公交地铁时，可以接着看在哪站上车、在哪站下。",
        { also: "[data-language-preview][data-state=ready] strong",
          avoid: ["[data-language-preview]", "#map-fit"], clipTo: "#event-map", run: showReturnInGuide }),
      { ...routeOptionsStep, section: "调整走法和保存" },
    ],
    "map:assistant-nearby": [
      step([".map-nearby-places label", "[data-language-nearby]"], "先看看地图上的地点", () =>
        visible("[data-language-retry]") ? "这里还没查到地点。可以重试，也可以换个名称再找。"
          : visible("[data-language-nearby-back]") ? "这里是百度地图查到的附近地点。点店名，地图就会移到那里。选中的地点也可以加入行程。"
            : "同一个名字可能对应几个校区或分馆。从这里选定一个，再查它周边。", { avoid: ["[data-language-confirm] button"] }),
      step(["[data-language-nearby-back]", "[data-language-add]", "[data-language-retry]"], "按这个位置继续", () =>
        visible("[data-language-nearby-back]") ? "想看看别的校区或分馆附近有什么，点「换个地方查」。选中了想去的店，也可以加入行程。"
          : visible("[data-language-retry]") ? "用原来的名称再查一次。知道分馆或校区名的话，也可以补上再找。"
            : "确认后，助手会查这一处周边 3 公里的地点。"),
    ],
    "map:assistant-answer": [
      step([".map-language-answer h3", ".map-language-answer"], "先看助手怎么回答", "这里会回答和本站有关的问题，也会找公开活动。出现地点或活动入口时，可以接着在地图里查。"),
      step(".map-language-question", "想接着问，可以直接改", "点问题就回到输入框。查路线时，可以带上城市、地点和你打算怎么走。"),
    ],
    "map:assistant-review": [
      step(".map-language-targets", "改写没找准的地点", "每一行对应一站。补上分馆、商场或街道名，再点「重新查找」。想保留原来的选法，就点「回到停靠点」。"),
    ],
    "map:assistant-schedule": [
      step([".map-language-schedule h3", ".map-language-schedule"], "先核对每天去哪儿", "按天看看地点、交通和顺序。碰到展期或开放时间冲突，可以回停靠点再改。"),
      step("[data-language-adopt]", "这套安排合适了，就留下", "点「保存到分日行程」。之后仍能改每一天的出发时间、停留和先后。"),
    ],
    "map:assistant-order": [
      step([".trip-ai-form", ".trip-ai-route-note", ".trip-ai-status", "#trip-ai h3"], "比较这些地点怎么走更顺", () => {
        if (visible(".trip-ai-form")) return "确认城市、日期和出行方式，再比较不同站序。路上要花多久，由百度地图查询。";
        return visible(".trip-ai-route-note")
          ? "这里显示百度地图查到的预计交通用时。下方是排好的站序和时间，点一站可以定位。"
          : "百度地图会按所选走法比较站序。查不到个别路段时，也可以按原顺序继续。";
      }, { avoid: [".trip-ai-stops", "[data-trip-ai-adopt]"] }),
      step(["[data-trip-ai-refine]", "[data-trip-ai-order]", ".trip-ai-form button[type='submit']", "[data-trip-ai-back]"], "用顺手的安排继续", () =>
        visible("[data-trip-ai-refine]")
          ? "想细化每一站，可以请武大 AI 给停留建议。确认时间和顺序后，再采用这一条路线。"
          : "方案出来后可以直接采用。需要换地点或换走法时，回到停靠点再试。"),
      step("[data-trip-ai-adopt]", "把这条路线放进行程", "采用后会回到分日行程，可以从时间表继续看，也能单独调整到站顺序和停留。", optional),
    ],
    "map:trip": [
      step(["#trip-day-select", "#trip-day-new", "#hub-trip-launch"], "从一天开始排", "先选出门的日期，再把想去的场馆和其他地点加到这一天。如果周六看展、周日逛书店，可以建两天，各排各的路线。排完从全程总览对照两天的顺序。", { section: "选日期与站序" }),
      step(["#trip-day-settings-toggle", "#trip-day-add-toggle", ".trip-day-stops"], "调整先后和停留", "有固定开场时间的演出，可以先把这一站排好，再安排附近的地方。「当天设置」里能改出发时间、交通方式和住宿地。几站都可随时去时，再比较哪种顺序更顺路。"),
      step(".trip-day-stop-title:has(.trip-day-warning):not(:disabled)", "有改期，先看这一站", "点这一站可以打开活动详情和原公告。确认新的档期后，从「调整」里的「换一天」安排过去。已经取消的场次可以从当天移除。", { ...optional, avoid: ["#trip-day-edit", "#trip-day-add-toggle"] }),
      step(["#trip-route-segments > summary", ".map-trip-library > summary"], "看看这一程怎么走", () =>
        "展开「分段路线」，可以看每一段要走多久、从哪儿换乘。查到的公开路段还能打开百度地图，接着看走法。" +
        (document.querySelector("#trip-route-segments:not([hidden]) .map-road-access-note")
          ? "地图上的空心圆是百度路线的起止点，离所选地点多远也在这一段里。" : ""), { section: "看路段与下载" }),
      step(["#map-route-form", ".map-trip-library > summary"], "临时查两站怎么走", "在「收藏与临时路线」选起点，终点会列出同城地点。刚查到的和以前收藏的场馆都能用。只想看看要走多久，查完直接回行程。", { reveal: ".map-trip-library", avoid: [".map-trip-manual-head", "#trip-route-return"] }),
      step(["#trip-export", "#trip-route-timeline > summary"], "把时间表带着走", "出门前可以下载行程，随时核对出发时间、停留多久和活动出处。如果某一站有变动，文件里会单独列出来，点开原公告就能核对。", optional),
    ],
    "map:trip-settings": [
      step(".trip-day-fields", "定下这天的日期和走法", "日期会用来核对活动是否开放。步行、公交或驾车的路线会按你选的方式重新查。"),
      step(".trip-day-times", "给路上和每一站留够时间", "填预计出发和希望结束的时间。散场在零点以后，可以先勾选「次日结束」，再填凌晨几点回来。时间表会把路上用时和停留一起算进去。"),
      step(".trip-day-lodging", "想从住宿地出发时", "可先把住宿位置加到收藏，再从这里选。需要当天回去时，就勾选往返。"),
      step(["#trip-day-draw", "#trip-day-delete"], "调整完，回到当天路线", "有地点时，可以刷新路线。行程不需要了可以删除当天，删错后也能立即撤销。"),
    ],
    "map:trip-date": [
      step("#map-day-destination", "给这一站选个日期", "刚才那天安排不了这站。下拉里会列出合适的日期，有新的日期可选时，也能另开一天。", {
        avoid: [".map-day-dialog-stop", ".map-day-dialog-actions"],
      }),
      step("#map-day-dialog button[type='submit']", "定好了就加入这一天", () => {
        const selected = document.querySelector("#map-day-destination")?.selectedOptions[0];
        return selected
          ? `现在选中「${selected.textContent}」。讲完后点「加入行程」，这站就会安排到选中的日期。接着从右上角的行程看当天路线。`
          : "讲完后选好日期，再点「加入行程」。接着从右上角的行程看当天路线。";
      }, { avoid: [".map-day-dialog-stop", "#map-day-destination", "#map-day-keep"], run({ visible, fill }) {
        const field = visible("#map-day-destination");
        if (!field) return false;
        const example = [...field.options].find(option => !option.disabled && option.value !== field.value);
        if (example) fill("#map-day-destination", example.value);
      } }),
      step("#map-day-keep", "日期还没定，先收藏", "点「只收藏」会把这站留在行程的「想去的地方」。下次定好日期，再从那里把它加进当天。", { avoid: [".map-day-dialog-stop", "#map-day-destination"] }),
    ],
    "map:trip-edit": [
      step([".trip-day-stops [data-day-move]:enabled", ".trip-day-stops [data-day-remove]"], "想先去哪儿，就把它往前挪", "用上下箭头换先后，点叉把这一站移出当天。原来收藏过的地点还可以加回来。"),
      step("[data-day-transfer]", "想换一天去", "下拉里会列出这站可以去的其他日期。选好后会打开那天，你原先定好的停留时间也会一起带过去。", { ...optional, avoid: [".trip-day-stops [data-day-locate]"] }),
      step([".trip-day-stay", "#trip-day-edit"], "给每一站留点时间", "改停留分钟数，时间表会跟着变。排完后点「完成」，就能回看当天路线。"),
    ],
    "map:trip-add": [
      step(["#trip-day-from-saved", "#trip-day-pick"], "挑一个地方放到今天", "收藏里有合适的地点时可以直接选。「从地图选」适合边看地图边加，「地图助手」适合把想去的几站一次写出来。"),
    ],
    "map:satellite": [
      step(["#map-scene-capture", ".map-scene-tools"], "把场馆放到卫星图里", "从已核对的场馆进入，会定位到百度卫星图。缩到想看的范围后，点「分析场馆周边」。"),
      step(["#map-scene-import", "#map-return-from-scene"], "把影像送去分析", "可在场馆影像工具中比较建筑、植被等地表类型。也可以导入已有影像继续做。"),
    ],
    "atlas:static": [
      step(["#catalog-query", "#atlas-title"], "先筛出自己想看的活动", () => visible("#atlas-activities [data-query-summary]")
        ? "图里是关键词筛出的场次。想看具体哪天、在哪办，可以点「查看活动」。"
        : visible("[data-guide-atlas-preview]")
          ? "先用《时光代理人》试一次。图表会换成这个作品的活动，讲完就能回到刚才的统计。"
          : "可以搜作品、活动或场馆。比如搜《时光代理人》，就能看各地的场次。联网补到的公开档期也会一起显示。",
        { run: fillStatisticsQuery("#catalog-query"), avoid: ["#atlas-activities [data-query-summary]"] }),
      step(["#atlas-activities .mobility-figure", ".mobility-legend"], "点一座城，看当地活动",
        "换到一座城，柱形按活动类别分开，右边是已定位的场馆。点位待核的场次也收在明细里，可以查日期和出处。",
        { run:showActivityCity, keepVisible: "#map-workspace-canvas" }),
      step(["#catalog-details [data-metric]", "#catalog-details > summary"], "数活动，还是数场馆", "想看哪里办的活动多，选「活动数」。换成「场馆数」，同一个场馆办过几场也只算一处。选一座城市后，可以再筛其中一个场馆。", { reveal: "#catalog-details" }),
      ...atlasActivityRecords,
    ],
    "atlas:dynamic": [
      step(["#atlas-activities [data-time]:not([hidden])", "#atlas-activities [data-chart-section]", "#atlas-activities .mobility-tabs"], "看看哪几个月活动多", () =>
        visible("#atlas-activities [data-slider]:enabled")
          ? "拖动图上方的刻度，折线和地图就会一起换月。折线数公开的活动档期，地图标出已经定位的场馆。"
          : "有多个月份时，可以拖动刻度对照变化。想扩大范围，可以到明细里放宽作品、城市和日期。",
        { run: showMonthExample("#atlas-activities"), also: "#atlas-activities [data-chart-section]",
          keepVisible: "#map-workspace-canvas" }),
      step(["#atlas-activities [data-time]:not([hidden])", "#atlas-activities [data-chart-section]"], "跟着刻度看月份变化", () =>
        visible("#atlas-activities [data-play]:enabled")
          ? "示范会从有场馆点位的月份开始。留意折线和地图上的变化。平时遇到想细看的月份，可以暂停，再翻活动明细。"
          : "有多个月份时就能播放。想看更长一段，可以在明细里放宽筛选。",
        { run: playMonthExample("#atlas-activities"), also: "#atlas-activities [data-chart-section]", keepVisible: "#map-workspace-canvas" }),
      step(["#catalog-details [data-filter='basis']", "#catalog-details > summary"], "跨月的展，想怎么算", "选「当月开始」就按开幕月数。选「当月举办」，跨两个月的展在两个月里都能查到。", { reveal: "#catalog-details" }),
      ...atlasActivityRecords,
    ],
    "atlas:flow": [
      step(["#atlas-activities [data-origin]", "#atlas-activities .mobility-tabs"], "选一条散步路线", "默认可以看本站整理的路线。在来源里换成「我的分日行程」，可看当前浏览器保存的站序。"),
      step([".mobility-replay", "#atlas-activities [data-chart-section]", ".mobility-legend"], "沿着箭头走一遍", () => visible(".mobility-replay")
        ? "地图用数字标出站序，箭头沿百度查到的步行路线。看光点经过每一站，也可以拖动进度或暂停。侧栏有各段距离，方便判断哪段走起来更久。"
        : "连上百度地图并查到步行路线后，这里就能沿道路播放。现在可以先对照数字顺序看站点，再到明细里核对场馆。",
        { run:playWalkingExample, also:statisticsRoute, avoid:["#atlas-activities [data-chart]", ".mobility-legend"] }),
      step("#catalog-details > summary", "去原活动或场馆", "展开明细，点站点可定位或看到场馆出处。观光顺序和出发时间可回到行程调整。"),
    ],
    "tour:static": [
      step(["#tour-query", "#atlas-title"], "查作品的巡展巡演", "作品、城市和月份可以一起搜。这里用《时光代理人》在广州的 12 月档期试一次。看到场次后还能打开原公告。",
        { run: fillStatisticsQuery("#tour-query", tourExample) }),
      step(["#atlas-tours [data-chart]", ".mobility-legend"], "选城市，看这一站", "点图表或地图上的城市，核对开幕日期与举办场馆。",
        { keepVisible: "#map-workspace-canvas" }),
      step(["#atlas-tours [data-coverage]", "#atlas-tours .mobility-table > summary"], "看哪些是最近补进来的档期", "可以只看「最近联网收录」，也可以一起看本站整理的档期。每一站都留了出处，当前范围还能下载。",
        { reveal: "#atlas-tours .mobility-table" }),
    ],
    "tour:dynamic": [
      step(["#atlas-tours [data-time]:not([hidden])", "#atlas-tours [data-chart-section]", "#atlas-tours .mobility-tabs"], "一个月一个月看开幕档期", "拨动图上方的刻度，就能对照各月的开幕站次。地图上的圆点标出当月有新站开幕的城市。",
        { run: showMonthExample("#atlas-tours"), also: "#atlas-tours [data-chart-section]", keepVisible: "#map-workspace-canvas" }),
      step(["#atlas-tours [data-time]:not([hidden])", "#atlas-tours [data-chart-section]"], "看新一站在哪个月开幕", () =>
        visible("#atlas-tours [data-play]:enabled")
          ? "示范会从有开幕档期的月份开始。地图会亮出有新站开幕的城市。想细看哪一站，可以停在那个月，再打开档期明细。"
          : "当前范围的开幕月份较少。想连起来看，可以在明细里选更多巡展或放宽年份。",
        { run: playMonthExample("#atlas-tours"), also: "#atlas-tours [data-chart-section]", keepVisible: "#map-workspace-canvas" }),
      step(["#atlas-tours [data-records] .tour-record-detail", "#atlas-tours [data-records] .mobility-record-source", "#atlas-tours .mobility-table > summary"], "翻具体展期", "这份明细保留了原公告和场馆。点能打开的活动标题，可以接着看场馆和月历。只公布了档期的站点，可以从出处核对。",
        { section: "从开幕月找到具体档期", reveal: "#atlas-tours .mobility-table" }),
    ],
    "tour:flow": [
      step(["#atlas-tours [data-chart]", "#atlas-tours .mobility-tabs"], "看巡展从哪一站到哪一站", "ECharts 按开幕日期把同一个巡展的各站连起来。左边是上一站，右边是下一站。这段顺序出现得越多，连线就越宽。"),
      step(["#atlas-tours [data-route-select]", "#atlas-tours [data-slider]", ".mobility-legend"], "挑出一段巡回线路",
        "地图把选中的一段单独画了出来。顺着箭头，就能看到巡展的下一站。月份按下一站的开幕日筛选，下一步可以看两站的档期。",
        { run:selectTourRoute, also:statisticsRoute, avoid:["#atlas-tours [data-chart]", ".mobility-legend"] }),
      step("#atlas-tours .mobility-table > summary", "核对两端场馆",
        "明细里能看每一段的起止城市、日期和出处，也能把这些资料下载成 JSON。",
        { reveal:"#atlas-tours .mobility-table" }),
    ],
    calendar: [
      step(["#calendar-city-field > summary", "#calendar-work"], "哪天有展，先来翻日历", "想看本地的展和放映，先挑城市，再按作品缩小范围。月历也收录了角色生日，可以用上方的类型按钮单独看生日或活动。", { section: "从城市和活动找日期", avoid: [".calendar-kind-buttons", "#calendar-event-search"] }),
      step(["#calendar-event-search", ".calendar-kind-buttons"], "用活动名找档期", () => visible("#calendar-event-search")
        ? "展名、片名和场馆都能搜。先看日历里已有的结果，想再查一遍公开档期，可以点「联网找活动」。同一个展办了几站时，记得对一下城市。"
        : "切到「全部」或「线下活动」，就能输入展名、片名或场馆，找已经收录的活动。想专门找某位角色的生日，可以去生日簿。", { run: showCalendarSearch, avoid: ["#calendar-event-results"] }),
      step(["#calendar-search-list [data-calendar-search-hit]", "#calendar-event-search", ".calendar-kind-buttons"], "点一场就跳到它的日期", () => visible("#calendar-search-list [data-calendar-search-hit]")
        ? "点场次标题，月历会选中对应的那一天。当天安排里会标出场馆和日期。需要临时改到其他月份时，从这里搜会比一页页翻快。"
        : "相符的场次会列在搜索框下面，点标题就能去它所在的日期。当前范围里找不到时，可以补上完整展名，或放宽城市和作品条件再查。", { avoid: ["#calendar-event-search", "#calendar-lookup-online"] }),
      ...calendarDayGuide,
      step(["#refresh-feed", ".calendar-kind-buttons"], "出发前，看看档期有没有变", "看线下活动时，可以用「更新日程」重查档期。「日程来源」通往情报站，活动卡上也有原公告链接，方便核对开场时间和入场安排。"),
    ],
    "calendar:upcoming": [
      step(".visits-filters", "选城市和出门时间", "这周末想去哪儿逛，可以先挑所在城市。时间还没定，就看未来两周，再按作品缩小范围。档期和活动地图用的是同一份公开活动目录。", { section: "找这两周能去的活动" }),
      step("#visits-chart", "挑一天再看活动", "每根柱子数的是当天能去的场次，一连办几天的展会出现在每个开放日。点一天，旁边就只列那天的安排。想一起看两周，选「未来两周」和「全部日期」。", {
        run: showVisitDay, avoid: [".visits-filters", ".visits-list", "#visits-reset-day"],
      }),
      step(["#visits-rows .visits-event-links a", "#visits-rows", ".visits-stats"], "从一场活动接着看场馆", () => visible("#visits-rows .visits-event-links a")
        ? "看上某场活动时，先对日期和城市，再点「地图详情」核对场馆。从卡片上的活动来源，还能确认当天的入场安排。"
        : "有收录的场次会列在这里。眼下没有合适的活动，可以放宽日期或换城市。查到后，点活动的地图详情就能看场馆。", { section: "选场次与看场馆", avoid: ["#visits-chart"] }),
      step(".visits-stats", "去地图上对照城市和档期", "想知道哪些城市的活动多、哪几个月最热闹，可以打开「活动统计」。在那里还可以按城市、作品或活动类型缩小范围。"),
    ],
    "calendar:birthdays": [
      step([".role-search-form", "#birthday-manual > summary"], "查自己喜欢的角色", "生日簿把已核对的生日按最近的日期排在一起。记得作品可以先筛作品，只记得角色名也可以直接搜。角色卡上还能顺着出处核对日期。", { section: "找角色与查出处" }),
      step([".role-search-form", "#birthday-manual > summary"], "从名字查到角色卡", "同名角色看所属作品，认准人物后再核对生日。搜到没有收录生日的角色时，也可以自己把日期记下来。", { run: showCalendarBirthday }),
      step([".role-search-result .role-profile h3", ".role-search-result .role-matches", ".birthday-open", "#birthday-directory"], "认准作品，再看是哪一天", "生日簿里的角色可以点开对应的日期。想核对原始资料，从卡片上的「出处」打开。站里没标明的生日，也可以查到后自己补。", { avoid: [".role-search-form", "#birthday-manual > summary"] }),
      step(["#birthday-manual > summary", ".birthday-open"], "补一个自己想记的生日", "展开「手动添加」，写下角色名和日期，保存后每年都能在日历里看到。以后查到更准的日期，可以移除旧记录再补上。", { section: "添进日历或专题" }),
      step(["[data-topic-kind='birthday']", ".birthday-open"], "把生日放进专题", "如果正在做一份人物专题，可以把角色资料和生日放在同一处。以后在读专题时，也能直接打开那一天的日历。"),
    ],
    "my-topics": [
      step('[data-topics-action="create"]', "从一个想记下的主题开始", "可以把一部动画的人物和剧照放在一起，也可以写一份原画展出行笔记。点「新建专题」，先给它起个名字。"),
      step(["#topics-index button", ".topics-empty h2", "#topics-index"], "以后还能接着整理", "创建好的专题会留在这个浏览器。下次打开，可以继续加资料、换封面或调整条目顺序。"),
    ],
    "my-topics:picker": [
      step(".topics-dialog .topics-picker-preview", "看看要收哪份资料", () => visible(".topics-dialog [name='topic']")
        ? "这是你刚才选的资料。接下来可以放进已有的专题，也可以新建一份。"
        : "这是你刚才选的资料。新建专题后，它会成为专题里的第一条内容。",
        { avoid: [".topics-dialog .topics-dialog-heading", ".topics-dialog .topics-form-actions"] }),
      step([".topics-dialog [name='title']", ".topics-dialog [name='topic']"], "先定好专题", () => visible(".topics-dialog [name='topic']")
        ? "可以直接选一份已有的专题。这里先演示新建，填好名字就能继续。退出讲解后会回到你原来的选择。"
        : "给第一份专题起个名字。这里先用刚才那条资料的标题，讲完后可以换一个。", {
        avoid: [".topics-dialog .topics-picker-preview", ".topics-dialog .topics-form-actions"],
        run({ visible, fill, cleanup }) {
          const field = visible(".topics-dialog [name='topic']");
          if (!field?.value) return;
          const status = field.form.querySelector(".topics-feedback");
          const previous = status.textContent;
          fill(".topics-dialog [name='topic']", "", "change");
          cleanup.push(() => { if (status.isConnected) status.textContent = previous; });
        },
      }),
      step(".topics-dialog button[type='submit']", "确认后收进专题", "定好后，点这里把资料收进去。以后从页头的「我的专题」就能找到它，再加剧照、活动或自己的笔记。", {
        avoid: [".topics-dialog .topics-picker-preview", ".topics-dialog [name='title']", ".topics-dialog [name='topic']"],
      }),
    ],
    "my-topics:create": [
      step(topicTitleField, "用作品名或角色名找素材",
        "想从一部动画开始，可以先查《罗小黑战记》这样的公开资料。已经有自己的标题也可以继续写，先建专题，等想好了再添内容。",
        { section: "找现成资料", run: fillTopicExample, avoid: ["[data-builder-search]", "[data-builder-items]"] }),
      step(["[data-builder-pick][aria-pressed='true']", "[data-builder-pick]", "[data-builder-search]"], "核对找出来的是哪一部",
        "搜到同名作品或角色时，先看是哪个版本、哪部作品里的。点一条资料后，就能勾选它的介绍、人物、封面和剧照。",
        { run: findTopicExample, avoid: [".topics-builder-query", ".topics-form-actions"] }),
      step(["[data-builder-modules]:not([hidden]) label", ".topics-optional > summary"], "把想留的内容挑出来",
        "勾上想收进专题的资料。想写几句自己的感受，或附上参考链接，可以展开「可选设置」。",
        { section: "定下专题", avoid: [".topics-form-actions"] }),
      step(".topics-cover-heading", "换一张自己喜欢的封面",
        "挑一张剧照，或点「选本机图片」。调整排版、图片焦点和配色时，预览会跟着变。"),
      step(".topics-placement", "想把它摆在哪儿？",
        "可以选首页轮播的位置，也可以勾选「收录到探索页」。两项都留空，就只在「我的专题」里看。", { optional: true }),
      step('[data-topics-form="create"] button[type="submit"]', "创建后可以慢慢补",
        "点「创建并查看」就能读到自己的专题。以后想换封面、添图或加一段笔记，回到这份专题继续编辑就行。"),
    ],
    "my-topics:edit": [
      step('[data-topics-form="topic"] input[name="title"]', "先定新标题",
        "改完标题，先看一眼封面预览。简介和参考链接可以在「可选设置」里补上。",
        { section: "改标题和封面", avoid: [".topics-optional > summary"] }),
      step('.topics-appearance-controls select[name="cover"]', "选一张想放在封面上的图",
        "挑好图片后，可以选图文并排或通栏，也能调图片焦点，留住想露出来的部位。只想留标题时，可以选「纯文字封面」。",
        { avoid: [".topics-appearance-controls select[name='layout']", ".topics-cover-preview"] }),
      step(".topics-inks", "试试哪种颜色和画面更搭",
        "点选配色，预览里就能看到变化。换成自己的图片后，也可以随时移除，重新选一张剧照。",
        { section: "看完再保存", avoid: [".topics-appearance-controls"] }),
      step(".topics-structure summary", "安排阅读顺序",
        "展开后可以改栏目名、调顺序。想让大家一打开专题就先看剧照，可以把剧照移到最前面。", { optional: true }),
      step(".topics-placement", "调整展示位置",
        "可以选一个空闲的轮播位置，或者只收录到探索页。这些设置只影响你正在用的浏览器。", { optional: true }),
      step('[data-topics-form="topic"] button[type="submit"]', "保存这次修改",
        "点「保存并查看」就回到阅读页。只想改一条已经收进来的笔记，可以打开「管理条目」单独编辑。",
        { avoid: ['[data-topics-action="items"]'] }),
    ],
    "my-topics:read": [
      step([".topics-reading [data-topic-panel][aria-pressed='true']", ".topics-hero h2"], "按收进来的内容慢慢读",
        "图片、人物和活动按这份专题收录的内容分栏。想读详细资料，可以顺着条目上的作品、日期或地图链接继续看。",
        { section: "读这份专题", avoid: [".topics-current-actions"] }),
      step("#topics-mobile-index", "要看另一份专题，就在这里换",
        "切换后会打开另一份专题。刚才那份专题的条目仍可从这里找到。",
        optional),
      step(['[data-topics-action="sources"]', '[data-topics-action="edit-topic"]'], "想起什么，就往里补",
        "点「添加内容」可以从片单、巡礼清单和生日簿里挑，也能写一条笔记。封面、简介和排版可以到「编辑专题」里改。",
        { section: "继续整理", avoid: ['[data-topics-action="edit-topic"]'] }),
      step('.topics-page-head [data-topics-action="create"]', "另一件想记的事，可以单开一份",
        "点「新建专题」开始整理另一部动画或一次出行。回头想读这一份，可以从专题选择框里切回来。",
        optional),
      step(['[data-topics-action="materials"]', '.topics-pane:not([hidden]) a'], "顺着来源查下去", "关联过作品时，可以用「补全资料」补齐公开资料。活动和路线也能从各自的链接回到地图。", optional),
    ],
    "my-topics:sources": [
      step(".topics-source-tabs [aria-pressed='true']", "先挑资料从哪儿来",
        "动画从片单找，收藏过的活动和地点从巡礼清单找，角色生日在生日簿里。想写自己的笔记，可以用「手动添加」。",
        { section: "找要收的资料", avoid: ["#topics-source-query"] }),
      step("#topics-source-query", "在这份清单里按名字查",
        "这里搜的是上面选中的那种资料。记不得全名时可以输一部分，比如在片单里搜「时光」，就能找到已经收藏的《时光代理人》。",
        { avoid: [".topics-source-tabs"] }),
      step(['.topics-source-content [data-topics-action="import"]:not(:disabled)', ".topics-source-content [data-topic-source]", ".topics-source-head"], "选中一条，就能收进来",
        () => visible('.topics-source-content [data-topics-action="import"]')
          ? "点「加入」会收进正在整理的专题。已经加过的会标成「已加入」。想找下一条，可以接着换关键词或切其他来源。"
          : "当前没有对应的资料时，可以先试试清掉关键词，或从下面的链接去原页面收藏一条。",
        { section: "收进当前专题", avoid: ["#topics-source-query"] }),
      step('.topics-source-head [data-topics-action="close"]', "回专题看看刚才加的东西",
        "选好后点「完成」，就会回到同一份专题。想重新排顺序或补备注，回阅读页后可以到「编辑专题」管理条目。"),
    ],
    "my-topics:items": [
      step([topicMove, ".topics-items .topics-item h3", ".topics-source-head h2"], "把重要的条目排在前面",
        () => visible(topicMove)
          ? "用每条右侧的箭头上移或下移，顺序会随手保存。讲一部动画时，可以先放作品介绍，再接剧照和自己的笔记。"
          : "多添几条内容后，每条右侧会出现上移和下移箭头。到时可以按自己想讲的顺序重新排。",
        { section: "排好条目", avoid: [topicItemCopy, topicItemTools, topicLayoutReturn] }),
      step('.topics-items + [data-topics-action="sources"]', "想起一条，接着往里收",
        "点「添加内容」能从片单找作品，从巡礼清单找活动，也可以手写一条观影笔记。"),
      step('.topics-items [data-topics-action="edit-entry"]', "给一条资料补份说明",
        "可以改标题、写备注或添个公开出处。保存或取消后，键盘会回到刚才那条资料的「编辑」按钮。",
        { section: "改好后接着排版", optional: true, avoid: [topicItemCopy, topicItemTools] }),
      step('.topics-items [data-topics-action="remove"]', "移除已经用不上的条目",
        "点「移除」，选中的条目就会从这份专题里删掉。作品资料和活动原文仍可从它们各自的页面找到。",
        { ...optional, avoid: [topicItemCopy, topicItemTools] }),
      step(topicLayoutReturn, "回到刚才的排版",
        "点「返回排版」，可以接着改标题、简介和封面。进入管理前还没保存的排版也在这里。",
        { avoid: [".topics-source-head h2", topicItemCopy, topicItemTools] }),
    ],
    "my-topics:entry": [
      step(`${topicEntryForm} [name="note"]`, "给这条内容补一段备注",
        "标题可以改成自己容易认出的名字。下面记下想留的片段，或写写它和这份专题有什么关系。",
        { avoid: [`${topicEntryForm} [name="title"]`] }),
      step(`${topicEntryForm} [name="link"]`, "把出处顺手留好",
        "有公开的节目页、场馆公告或原文时，可以把网址贴在这里。以后读到这条，点「参考链接」就能打开。",
        { avoid: [`${topicEntryForm} [name="note"]`, `${topicEntryForm} .topics-form-actions`] }),
      step(`${topicEntryForm} button[type="submit"]`, "改完后回到这一条",
        "点「保存条目」就能看到改好的内容。想保留上次写的版本，点旁边的「取消」。",
        { avoid: [`${topicEntryForm} [data-topics-action="items"]`] }),
    ],
    "my-topics:manual": [
      step(`${topicNoteForm} [name="title"]`, "给想留的片段起个名字",
        "这里可以记一幕动画，也可以写出行时想留意的事。表单空着时，会先演示一则观影笔记。关掉指引就回到原表单。",
        { run: fillTopicNote, avoid: [`${topicNoteForm} [name="note"]`] }),
      step(`${topicNoteForm} [name="note"]`, "记下以后还想翻看的内容",
        "可以写一段自己的看法。顺手找到公开出处的话，也可以在下面贴个链接。",
        { avoid: [`${topicNoteForm} [name="link"]`] }),
      step(`${topicNoteForm} button[type="submit"]`, "放进正在整理的专题",
        "点「加入专题」就能看到这一条。后来想到要改的句子，可以从「管理条目」回来补。",
        { avoid: [`${topicNoteForm} [data-topics-action="sources"]`] }),
    ],
    settings: [
      step(".settings-spotlight-fields", "先挑首页第一张", "打开首页时，轮播先显示「首张专题」。可以选自己建的专题、换一张剧照，也可以用本机图片。每张旁边都有预览。",
        { section: "首页轮播", avoid: [".settings-spotlight-art"] }),
      step('.settings-actions button[type="submit"]', "满意了，再回首页看看", "点「保存展示」，再从上方的「查看首页」看看第一张。后面的画面也会按你排好的顺序切换。",
        { avoid: ['.settings-panel-head a[href="#/"]'] }),
      step("#settings-cover-mode", "选进站时看到的海报", "这张海报在进入首页前出现。可以保留本站精选，也可以从近期热榜自动选图。",
        { section: "入口封面", avoid: [".settings-cover .settings-view"] }),
      step(".settings-cover .settings-view", "先看封面的实际效果", "点「预览封面」看看开场。返回设置后，仍然是你刚选的封面来源。",
        { avoid: ["#settings-cover-mode"] }),
    ],
    "settings:shortcuts": [
      step(".settings-slots", "把常用入口放在手边", "比如每周都看活动日历，就把它放在首页搜索旁最顺手的位置。常拿截图认角色，也可以留一个位置给识图。这里按首页上的顺序排，选好就能知道下一次从哪儿打开。"),
      step(".settings-actions", "保存后回首页检查", "想确认摆放顺不顺手，点保存再回首页，从搜索框旁点开一个试试。以后常用的任务变了，可以回来换，也能恢复默认排列。"),
    ],
    "settings:topics": [
      step([".settings-topic-list li:has(input:checked) label", ".settings-topic-list label", ".settings-empty .button"], "选哪些专题放到探索页",
        () => visible(".settings-empty")
          ? "可以先新建一份专题。以后想把它放到探索动画的「专题」栏，回来勾选就行。"
          : "勾选后立即显示在探索动画的「专题」栏。取消勾选会从探索页收起，日后仍可以到「我的专题」接着编辑。",
        { avoid: [".settings-panel-head .settings-view"] }),
      step(".settings-panel-head .settings-view", "回探索看展示效果",
        "点「查看专题页」，就能看见放在探索动画里的自建专题。另一标签页如果已经打开这栏，也会跟着更新。",
        { avoid: [".settings-topic-list", ".settings-empty"] }),
      step([".settings-topic-list li:has(input:checked) .settings-view", ".settings-topic-list .settings-view"], "想改内容，打开这一份专题",
        "点专题旁的「打开」，再进「编辑专题」换标题和封面。想调整专题里的条目顺序，去「管理条目」。想彻底删除，也在「编辑专题」里确认。",
        { optional: true, avoid: [".settings-topic-list label"] }),
    ],
    "settings:model": [
      step(".settings-model", "看看现在用哪套模型", "平时用本站模型识图，可以到识图页挑张样图看看结果。导入后，下次打开识图时就会用你选的模型。"),
      step(".settings-file", "导入自己的模型包", "有自己训练的模型，可以选符合本站格式的 JSON 文件。需要时再切回本站模型。"),
    ],
    "settings:recommendations": [
      step("[data-active-preferences]", "哪些浏览会影响推荐", () => recommendationEnabled()
        ? "首页的「为你推荐」会参考近 60 天看过的作品和角色。记录在这个浏览器里，同一部只占一条，常打开的作品会影响选片。"
        : "现在已关闭本机推荐。查作品、看角色都不会新增推荐记录，首页的站内精选仍然可以看。",
        { section: "推荐从哪来", avoid: [".settings-recommendations label", ".settings-recommendation-data > summary"] }),
      step(".settings-recommendations label", "决定是否开启本机推荐", () => recommendationEnabled()
        ? "关闭后，这个浏览器会清空作品和角色的推荐记录。收藏、观看进度和专题照常使用。"
        : "随时可以在这里开启。开启后，推荐会从你接下来搜索和浏览的内容开始积累。",
        { avoid: ["[data-active-preferences]"] }),
      step(".settings-recommendation-data fieldset", "按需要挑一类清理",
        () => hasRecommendationRecords()
          ? "想清哪一类，就勾对应的一行。之前留下的记录也能清理。这里先示范怎么选，退出指引后会恢复原来的勾选。"
          : recommendationEnabled()
            ? "目前还没有可以清理的记录。以后想整理偏好，可以在这儿分别清理作品和角色。"
            : "关闭推荐时已清空记录。以后重新开启并积累了新偏好，可以回这里按类清理。", {
        section: "按类清理", reveal: ".settings-recommendation-data",
        avoid: ['.settings-recommendation-data button[type="submit"]'],
        run({ visible, once, cleanup }) {
          const field = visible(recommendationRecord);
          const form = field?.form;
          if (!form || once.has(form) || form.querySelector('input[name="record"]:checked')) return;
          once.add(form);
          field.checked = true;
          field.dispatchEvent(new Event("change", { bubbles: true }));
          cleanup.push(() => {
            if (!field.isConnected) return;
            field.checked = false;
            field.dispatchEvent(new Event("change", { bubbles: true }));
          });
        },
      }),
      step(['.settings-recommendation-data button[type="submit"]:enabled', ".settings-recommendation-data fieldset"],
        "清理刚才勾选的记录", () => hasRecommendationRecords()
          ? "选好后点「清理所选」。首页会根据剩下的记录重新挑选，片单、专题和封面照常保留。"
          : "目前可以清理的记录已用完。之后如果继续浏览并积累了新记录，仍可回这里清理。",
        { onlyWhen: hasRecommendationRecords, avoid: [".settings-recommendation-data fieldset"] }),
    ],
    "settings:services": [
      step([".settings-service-form fieldset", ".settings-nav"], "给需要的功能接上服务",
        "百度地图的 AK 用来查地点和路线。想用武大 AI 解读公开公告，再填对应的密钥。百度地图还需要允许这里显示的域名。",
        { avoid: [".settings-actions"] }),
      step(["[data-clear-services]", "[data-retry-services]", ".settings-actions button[type='submit']"], "什么时候启用或清除",
        () => visible("[data-clear-services]")
          ? "在线配置最长保留一小时。用完可以点「清除配置」，下次需要时再启用。"
          : visible("[data-retry-services]")
            ? "这次读不到当前配置。点「重试读取」，确认连接后再继续。"
            : "填好后点「启用」。回到活动地图或公告页，就能用刚才配置的服务。",
        { avoid: [".settings-service-form input"] }),
    ],
    about: [
      step(".about-repository", "在自己的电脑上运行", "打开 GitHub 仓库，点 Code → Download ZIP 下载源码。用 Windows 的话，先安装 Python 3.12，再解压文件，双击「启动预览.cmd」。"),
      step(".about-project-link", "看看《第20圈以前》", "点「走进小屋」或下方完整网址，就能打开这个作品。"),
      step(".about-contact", "给作者写信", "有建议或发现了问题，可以点邮箱地址写信，也可以复制地址，在常用的邮箱里发信。", optional),
      step('.site-footer a[href="#/about?panel=sources"]', "需要核对出处时", "页脚的「公开资料来源」可以查作品资料、公告来源和素材许可。"),
    ],
    "about:sources": [
      step("#about-sources .source-columns > article:first-child > h2", "按类别查出处", "点条目查看作品资料、原公告或素材许可。",
        { avoid: ["#about-sources h1", "#about-sources .source-columns"] }),
      step("[data-source-heading]", "看看公告来源近况", "点「公告来源与状态」，可以看到最近读取成功的来源，也能打开各家的公告页。"),
    ],
    beijing: [
      step("#bj-days", "先挑一天看怎么走", () => visible('#bj-days [data-bj-day]:not([data-bj-day="0"])')
        ? "「全程」可以对照各天去哪些景点。点某一天，图上会只留下那天的路线，右侧也会换成当天的安排。"
        : "还没有排出分日行程。可以展开「行程原文与地点」，从原题里的北京景点开始。",
      { avoid: [".bj-source > summary", ".bj-stay", "#bj-plan h2"] }),
      step([".bj-route-metric", "#bj-plan h2"], "核对站序和车程", () => {
        if (visible(".bj-route-metric[data-bj-complete='true']"))
          return "右侧列出从住宿地出发、到各站停留、再返回的时刻。上方的时间和距离由百度地图估算，实线跟着道路走。展开「各段车程」还可以逐段核对。";
        if (visible("#bj-plan-jump")) return "地图暂时连不上，右侧仍能看出发、停留和住宿安排。点「重试地图」，可以再查道路和车程。";
        return "先看右侧的到访时段。查到道路后，地图会画出实线。还没查到的路段用虚线连起各站，车程要等百度地图返回。";
      }, {
        onlyWhen: () => visible('#bj-days [data-bj-day]:not([data-bj-day="0"])'),
        avoid: ["#bj-days", ".bj-stay", ".bj-schedule", ".bj-segments > summary"],
        run({ visible }) {
          const page = visible(".bj-page");
          if (!page) return false;
          const detail = { view: "beijing-day" };
          page.dispatchEvent(new CustomEvent("roam-guide-preview", { detail }));
          return detail.restore;
        },
      }),
      step("#bj-input", "看看景点怎么从原文里读出来",
        "这里可以看原题，也可以改写要去的地点。点「规则提取」，会从文字里找出词表收录的北京景点。想回到原题，可以点「恢复原文」。",
        { reveal: ".bj-source", avoid: [".bj-source > summary", ".bj-text-actions"] }),
      step("#bj-ai", "需要时用武大 AI 读原题", () => {
        if (visible("#bj-ai:enabled")) return "这个按钮会用武大 AI 从原题提取地名。核对地图时，可以看下方地点表里的景点名称和百度坐标。";
        if (document.querySelector("#bj-extract-method")?.textContent.startsWith("正在提取"))
          return "武大 AI 正在从原题提取地名。结果出来后，可以到下方地点表核对景点和百度坐标。";
        return "武大 AI 接通后可以从原题提取地名。现在仍可以点「规则提取」，下方的地点表也能查看已取得的百度坐标。";
      }, { reveal: ".bj-source", avoid: ["#bj-input", "#bj-text-form button[type='submit']", "#bj-reset"] }),
      step([".route-context a", ".bj-heading a"], "接着按自己的地点排", () => visible(".route-context a")
        ? "看完示例，可以用这个链接回到「地点与路线」，把自己要去的城市和几站写进去。"
        : "想换成自己的地点，点「活动地图」，再打开地图助手。写下城市和想去的几站，就能按自己的日期核对。",
      { avoid: [".bj-heading h1", ".bj-source > summary"] }),
    ],
    arcade: [
      step(".arcade-choice", "今天想玩哪一款？", "想布阵守城，选守望塔防。想练走位，试试忍术无双。清草工坊适合慢慢经营，只有几分钟也能来一局叠牌。选中游戏，海报就会换成它的画面和玩法。"),
      step(["#arcade-stage .arcade-launches", "#arcade-stage"], "接着上次玩，或从头学",
        "上次守到第几夜、牌局走了几步，都能在大厅看到。有存档时，点海报上的「继续」就能接着玩。点「进游戏接着讲」，先看怎么选关和操作。",
        { onward: { link: "#arcade-stage [data-arcade-launch]:not([data-arcade-resume]):not([href*='daily'])", label: "进游戏接着讲",
          ready: "body.game-mode main > :not(.game-loading)" } }),
    ],
  };

  const tools = {
    tools: [
      step(["#open-tool-ai", ".lab-tool-geo-links"], "从一则公告走到场馆", "比如看到了《时光代理人》的展讯，可以先读公告，找对日期和场馆，再把想逛的地方交给路线工具。需要看场馆周边时，同一处地点还可以带到「场馆影像」。\n\n接下来的几章会带你走一遍。"),
      step("#open-tool-characters", "拿角色截图来认人", "看到眼熟的角色却想不起名字，可以来这里贴图、拖图或选文件。「识别角色」一章会读入一张站内示例图，接着看识别结果和可对照的人物。"),
      step("#open-tool-images", "把想留下的几张图收在一起", "想把展览照片、截图或海报放到同一份资料里，可以批量改尺寸、对照原图，再把需要的版本打包。讲到后面，会用两张站内样图走一遍。"),
    ],
    geoai: [
      step("#geo-text-form", "想去几站，先把地点写下来", "读完公告，知道展馆名还想顺路逛一处，可以把两个地方一起写在左边。也能贴进一段公开公告中的场馆和日期，先把出行线索收进清单。实际地址和交通会在下一段去百度地图核对。", { section: "把安排写清楚", avoid: ["#geo-draft"] }),
      step("#geo-text", "先写出发地和目的地", () => document.querySelector("#geo-text")?.value === travel
        ? "这句示例从湖北省博物馆出发，想坐地铁去武汉国际会展中心。城市、地名和走法都写清楚了。点下一步，右侧会把这两站按先后列出来。"
        : "这一栏可以接着写你原来的计划。要去几站，就按想去的先后说清楚。遇到同名场馆，写上城市、分馆或者所在街道，后面选地址会容易些。", {
        avoid: ["#geo-draft"], run({ visible, fill }) {
          const field = visible("#geo-text");
          if (!field) return false;
          if (!field.value.trim()) fill("#geo-text", travel);
        },
      }),
      step(["#geo-draft-stops:has(li)", "#geo-draft-heading"], "看看这一路要去几站", () => visible("#geo-draft-stops li")
        ? "这份清单把地名拆开了。只想查后半程就取消前面的勾，想换顺序可以用每一站旁的调整按钮。最上面还能核对出行方式，看看刚才写的地铁有没有带过来。"
        : "整理出的地点会列在这里。手上的描述还没提交时，可以在讲解结束后点「查一下」，再从结果里选要去的几站。",
        { section: "核对清单再出发", avoid: ["#geo-draft-meta", "#geo-open-map"], run: runRouteExample("#geo-text", field => field.dispatchEvent(new Event("input", { bubbles: true }))) }),
      step(["#geo-open-map", "#geo-route-options > summary", "#geo-draft"], "接着去地图核对", "点「在地图核对地点」，勾选的各站和设好的时间会一起带过去。遇到同名地点，先按地址选准，再查具体怎么走。\n\n回到这里还能调整清单。想提前看看场馆周围的环境，下一章会用一张俯视图示范。", { avoid: ["#geo-draft-stops", "#geo-draft-meta"] }),
    ],
    ai: [
      step(".lab-notice-picker", "先找一则公告", "左边是已经收录的公开公告。知道是哪部作品，可以先选作品。只记得场馆、某个日期或标题的一部分，也能直接搜。\n\n刚发布的临时改期，可以再到情报站在线查主办方的消息。", { section: "从目录找原公告" }),
      step("#announcement-query", "顺着关键词找公告", () => {
        const input = document.querySelector("#announcement-query");
        if (input?.value === "时序回响" && visible("#announcement-matches [aria-current=true]"))
          return "以「时序回响」为例，左边搜到了相关的原画展公告，右边已打开其中一则。下一步可以接着核对展期、场馆和原文。";
        if (input?.value.trim()) return "下方会按你输入的词筛选。先对照标题和发布方，点中一则后，就能继续看日期、场馆和原文。";
        return "标题、场馆或日期都能搜。只记得「时序回响」这样的几个字，也能从目录里找展览公告。";
      }, {
        avoid: ["#announcement-matches", "#announcement-ai-title"],
        run({ visible, fill, signal, cleanup }) {
          const search = visible("#announcement-query:enabled");
          if (!search) return false;
          if (visible("#announcement-week-clear") || document.querySelector("#ai-announcement-work")?.value) return;
          search.closest("#announcement-ai").dispatchEvent(new CustomEvent("roam-guide-notice-example", { detail: {
            fill: () => fill("#announcement-query", "时序回响", "input"), signal, cleanup,
          } }));
        },
      }),
      step(["[data-schedule]:not([hidden])", "[data-source]"], "查原文，或打开这场活动", () => visible("[data-schedule]:not([hidden])")
        ? "看准展期和场馆，再点「在地图上看」。如果显示「在地图核对场馆」，可以先选对地点。回到这里，接着读刚才的公告。"
        : "从「查看原公告」可以回到发布方。如果这篇还没公布日期和场馆，可以在情报站关注后续的档期消息。",
        { also: "[data-source]", avoid: ["#announcement-ai-title"] }),
      step(["#announcement-summary[data-state='ready'] h3", "[data-original-notes]:not([hidden])", "[data-explain]", "[data-source]"], "公告太长时，先理出入场要点", () => {
        if (visible("#announcement-summary[data-state='ready']"))
          return "刚才整理的要点还在这里。准备出门时，可以打开原公告核对日期、场馆和预约安排。";
        if (visible("[data-availability]:not([hidden])"))
          return "点「查看原文要点」，可以先读公告里已有的场馆、日期和出处。需要预约时，再从原公告确认入场办法。";
        return "「查看原文要点」会整理公开公告里的日期、场馆和出处。旁边的武大 AI 可以归纳已提取的公告资料。";
      }, { section: "读正文与看趋势", avoid: ["[data-source]", "#announcement-summary"] }),
      step(["#announcement-viz [data-echart='trend']:not([hidden])", "#announcement-history > summary"], "按周回看发布趋势", "ECharts 把每周发布的公告数连成一条线。想知道哪一周消息最多，可以看折线的高点。点那一周就能回到对应的公告列表，再挑一条读原文。", {
        avoid: ["#announcement-week", "[data-echart='topics']"], run({ visible, reveal }) {
          if (!visible("#ai-announcement-work:enabled, #announcement-trend-return:not([hidden])")) return false;
          if (visible("#announcement-history > summary")) reveal("#announcement-history");
        },
      }),
      step(["#announcement-viz [data-echart='topics']:not([hidden])", "#announcement-history > summary"], "按关键词找回公告", () =>
        visible("[data-relations]:not([hidden])")
          ? "点图里的「观影」「联名」等关键词，可以找回提到它们的公告。也能点「看关联」，查哪些词常出现在同一则消息里。\n\n确认展期和场馆之后，下一章把想去的地方列成清单。"
          : "从关键词或下方的明细中，可以按主题找回相关公告。核对好展期和场馆以后，下一章接着把想去的地方列出来。",
        { avoid: ["[data-relations]", "[data-echart='trend']"] }),
    ],
    characters: [
      step(['.character-intake .image-desk-input', "#character-try-sample"], "看到眼熟的角色，拿截图来找", "暂停在人物比较清楚的画面，可以选截图、把图拖进来，或直接粘贴。多人同框时，可以先框出想认的人。\n\n手边没有图，点下一步就能用站内示例试一次。", { section: "用截图找角色", avoid: [".land-result", "#character-preview"] }),
      step(["#character-preview:not([hidden])", "#character-result-heading", "#character-try-sample"], "从截图里看看是谁",
        () => {
          if (visible("#character-preview[data-illustration]")) return "这张是本站插画。左边的细框选出了人物所在的范围，右边会给出可以对照的角色。手边有动画截图时，可以用同样的方法试。";
          if (visible("#character-pick-hint")) return "左边的细框是这次识别的范围。右边可以核对名字，也能看看相近的角色。";
          if (document.querySelector("#character-result-heading")?.textContent === "本机识别")
            return "本机模型已经认出了图里的人。左边是用来识别的截图，下一步看名字和出处。";
          if (visible("#character-preview")) return "左边是截图。右边会给出角色名，拿不准时也会列出可以对照的人物。";
          return "先用一张站内示例试试。等截图出现后，到右边看识别结果。";
        },
        { run: runCharacterExample, also: ".character-verdict", avoid: ["#character-retry-comparison"] }),
      step(".character-verdict", "看看这次认得怎么样", () => {
        if (visible("#character-prediction[data-pending]")) return "这张图还在识别。结果会出现在这里。如果只列出相近角色，可以打开人物资料对照。";
        if (visible("#character-enhance")) return "浏览器已经看过这张图。想再核对一次，展开「用本站模型再认一次」，确认选区里没有个人信息，再点发送。每次只比对你选中的这一块。";
        if (document.querySelector("#character-result-heading")?.textContent === "本站识别") return "本站模型给出了角色名和作品。可以打开人物资料核对，或在地图上找这部作品的相关活动。";
        if (visible("#character-preview[data-illustration]"))
          return "这幅插画里的人物没有收进参考库。右边的候选可以对照发型、衣服和画风。换成动画截图后，也可以先按作品缩小范围。";
        return document.querySelector("#character-result-heading")?.textContent === "本机识别"
          ? "先看右边给出的角色名和所属作品。点进人物资料，可以用人名、造型和其他剧照核对。知道是哪部作品后，还可以去地图找它的展览或演出。"
          : visible("#character-retry-comparison") ? "本机比对暂时没完成。可以先看浏览器候选，等连接恢复后点「重试本机比对」，会继续用这张图和刚才的取景。"
            : "还拿不准时，可以翻翻下方相近的角色。也可以换个框法，把一位人物的发型、脸和肩膀都留下。";
      }, { also: "#character-preview:not([hidden])", avoid: characterFollowUp }),
      step(["#character-editor", "#character-framing[data-editing]", "#character-edit", "#character-reference-work", "#character-result-heading"], "框出想认的人",
        "点图移动方框，拖四角或用图下的滑杆调大小，再点「识别选区」。想对照结果，可以回到上一处取景。想存下这块画面，就点「整理这处取景」。", {
        section: "核对结果与继续阅读", also: "#character-framing[data-editing]",
        avoid: ["#character-result-heading", "#character-prediction", ...characterCropTools],
        run({ visible, once }) {
          const edit = visible("#character-edit");
          if (!edit) return;
          const alreadyEditing = edit.getAttribute("aria-expanded") === "true";
          if (!alreadyEditing) {
            edit.click();
            const size = visible("#character-size");
            if (size && once.has("portrait")) {
              size.value = "62";
              size.dispatchEvent(new Event("input", { bubbles: true }));
            }
          }
          edit.closest(".land-image")?.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
          if (alreadyEditing) return;
          return () => { if (edit.isConnected && edit.getAttribute("aria-expanded") === "true") visible("#character-cancel-edit")?.click(); };
        },
      }),
      step(["#character-ai-read", "#character-result-heading"], "接着读这个角色的故事", () => visible("#character-ai-read")
        ? "想了解角色设定，可以打开人物资料，也可以点「用武大 AI 解读」。解读根据公开资料生成，旁边会标出模型和出处。"
        : "认出角色后可以接着打开人物资料。只出现候选时，先对照人名、所属作品和其他剧照，再判断是不是同一个人。",
        { avoid: ["#character-preview", "#character-prediction", ...characterCropTools] }),
      step(["#character-training > summary", "#character-reference-work"], "看看模型学过什么", () => {
        if (visible("#character-reference-work"))
          return "展开「模型与测试」可以查看浏览器模型的训练范围和测试成绩。用过本机比对后，同一处会显示本机模型覆盖的角色数和训练取景数。想找具体的人，可以展开上面的参考图库。";
        return "展开测试记录，可以看当前模型训练的范围和它在留出图片上的成绩。";
      }, { avoid: characterCropTools }),
    ],
    images: [
      step(["#image-samples", 'label[for="image-input"]', "#images h2"], "把想整理的图片放进来", "选文件、把图拖进来或粘贴截图都可以。下一步会接着看处理结果，手头还没放图时会用站内的两张样图。", { section: "准备原图和预览" }),
      step([".image-result-open", "#image-status:not([hidden])", "#image-samples"], "先看整理前后有什么变化", () =>
        visible(".image-result-open") ? "点「看大图」，可以在原图和导出图之间切换。大图右上角也有问号，可以跟着试一次原图放大。卡片上写了整理前后的尺寸和大小。"
          : visible("#image-progress-row") ? "正在处理样图。完成后会列出尺寸和大小，点图还能和原图对照。"
          : "每张图处理好以后，都能打开大图对照原图。示例暂时打不开时，可以换成自己的图片。",
        { run: runImageExample, avoid: ["#image-samples", "#image-download-batch", "#image-results figure:nth-child(2) .image-result-open", "#lab-title .title-art-image"] }),
      step("#image-long-edge", "按用途决定尺寸和格式", "长边设得小一点，更适合列表预览。想保留透明背景，可以选 PNG 或 WebP。原图完全重复时会合并，也可以让导出后相同的图只留一张。", { section: "决定尺寸和保存方式", reveal: ".image-desk-settings", avoid: ["#image-format", "#image-same-output"] }),
      step(["#image-download-batch", ".image-result-download", "#image-format"], "满意了再把图片带走", "只留一张，就用这张卡上的下载。要交一组资料，可以把已处理的图一次打成 ZIP，解压后每张都能单独打开。临时又想认一下某个角色，可以从这张卡点「分析原图」。"),
    ],
    "image-proof": [
      step("#image-proof .image-proof-switch", "对照原图和导出图", "预览默认打开导出图。可以切到原图看看细节，下面也会告诉你这张图的尺寸和大小。", { avoid: [...proofDetails, "#image-proof [data-proof-zoom]"] }),
      step("#image-proof [data-proof-zoom]", "看看原图的细节", "现在按原始像素显示。图太大时，滚动看看边角。再点一次这个按钮，就能看整张。", {
        avoid: [...proofDetails, "#image-proof .image-proof-switch"],
        run({ visible }) {
          const proof = visible("#image-proof[open]");
          if (!proof) return false;
          const detail = {};
          proof.dispatchEvent(new CustomEvent("roam-guide-proof-pixels", { detail }));
          return detail.restore;
        },
      }),
      step(["#image-proof nav:not([hidden])", "#image-proof [data-proof-close]"], "接着翻图，或回去下载", () =>
        visible("#image-proof nav:not([hidden])")
          ? "这次整理了多张图，用左右箭头逐张检查。看好了，关掉预览就能下载单张，也可以把整批打包带走。"
          : "看好了就关掉预览。回到这张图的卡片上，点下载就能保存整理好的文件。", { avoid: ["#image-proof-title", "#image-proof .image-proof-stage img", "#image-proof .image-proof-meta"] }),
    ],
    "land-cover": [
      step(["#land-satellite", "#land-map"], "从场馆出发，看看四周", "在活动地图打开场馆，切到卫星图，框住想看的范围，再送到这里查看周围的环境。已有俯视图也可以从本机导入。", { avoid: [".land-import"] }),
      step(["#land-preview:not([hidden])", "#land-try-sample", ".land-import"], "先看一张俯视图",
        () => visible("#land-preview")
          ? "左边是这次用的图。页面取画面中央的方形区域来判读。想专看场馆门口或另一侧，可以回地图重新取景。"
          : "手边没有图时，这一步会打开站内的停车场样图。也可以把自己的 JPG、PNG 或 WebP 拖进来，或直接粘贴。",
        { run: runLandExample, avoid: [".land-import", "#land-prediction", "#land-ranking li:first-child"] }),
      step(["#land-prediction", "#land-result-heading"], "这片地方更像哪类场景",
        () => visible("#land-ranking li")
          ? "这里是模型排在第一位的场景，下面还有其他候选。分数越高，模型越倾向这个判断。样图会显示原来的标注，方便对照。"
          : "本机模型会把最像的场景排在前面。看到「重试判读」时，可以继续用刚才那张图再试。",
        { run: runLandExample, avoid: ["#land-preview", "#land-sample-verdict", "#land-ranking li:first-child"] }),
      step(["#land-compare:enabled", "#land-model"], "同一张图，换个模型再看", "可以在上方换模型，也可以点「对照模型」，同时看它们怎样判断同一个取景。如果首选不同，可以缩小取景，把想看的那一块单独拿出来再试。", { avoid: ["#land-prediction", "#land-preview"] }),
      step(".land-samples > summary", "换张图再试试", "想做对照，可以展开再选一张建筑群、路口或河流。训练与测试记录也能查到每套模型认过哪些地表场景。\n\n刚才看的都是俯视图。下一章换成动画截图，看看怎样找出里面的角色。", { avoid: [".land-training:not(.land-samples) > summary"] }),
    ],
  };

  function current(source) {
    const [path, query] = location.hash.slice(1).split("?");
    const params = new URLSearchParams(query);
    const lab = document.querySelector(".lab-main");
    if (source?.matches(".news-reader")) return guides["news-reader"];
    if (Object.hasOwn(guides, source?.dataset.guideModal)) return guides[source.dataset.guideModal];
    if (visible("#image-proof[open]")) return tools["image-proof"];
    if (visible(".topics-dialog[open]")) return guides["my-topics:picker"];
    if (visible("#map-day-dialog[open]")) return guides["map:trip-date"];
    if (lab) return tools[lab.dataset.activeTool] || tools[path] || tools.tools;
    if (visible(activeCalendarTab)) {
      const tab = document.querySelector(activeCalendarTab);
      const steps = guides["calendar:" + tab.dataset.calendarPanel] || guides.calendar;
      return tab.closest(".map-inline-calendar") ? [...steps, calendarMapReturn] : steps;
    }
    const kind = path.replace(/^\//, "").split("/")[0] || (location.hash ? "home" : "entrance");
    const gameGuide = window.RoamGameGuide?.current(kind);
    if (gameGuide) return gameGuide;
    if (kind === "map") {
      if (visible("#map-tool-heading")) return guides["map:tools"];
      if (visible('#map-filter-panel[data-mode="city"] h2')) return guides["map:city"];
      if (visible("#map-filter-heading")) return guides[visible("#map-status-filter") ? "map:filters" : "map:venue-filters"];
      if (visible("#event-detail h2")) {
        if (visible("#map-pin-name")) return guides["map:pin-edit"];
        if (visible("#map-remove-pin")) return guides["map:pin"];
        return guides[visible("#event-detail .map-detail-date") ? "map:detail" : "map:place-detail"];
      }
      const atlas = params.get("atlas");
      if (atlas) {
        const mode = (params.get("dataset") === "tours" ? "tour:" : "atlas:") + atlas;
        return [statisticsScope, ...(guides[mode] || guides["atlas:static"])];
      }
      if (params.get("view") === "satellite") return guides["map:satellite"];
      if (visible("#trip-ai h3")) return guides["map:assistant-order"];
      if (visible("[data-language-nearby]")) return guides["map:assistant-nearby"];
      if (visible("[data-language-route-question]")) return guides["map:assistant-route"];
      if (visible(".map-language-choices")) return guides["map:assistant-choices"];
      if (visible(".map-language-answer")) return guides["map:assistant-answer"];
      if (visible(".map-language-review")) return guides["map:assistant-review"];
      if (visible(".map-language-schedule")) return guides["map:assistant-schedule"];
      if (visible(".map-language-input")) return guides[document.querySelector("#map-language-text").value.trim() ? "map:assistant-draft" : "map:assistant"];
      if (visible("#map-trip-panel")) {
        if (visible("#trip-day-settings")) return guides["map:trip-settings"];
        if (visible("#trip-day-add")) return guides["map:trip-add"];
        if (visible(".trip-day-stops.is-editing")) return guides["map:trip-edit"];
        return guides["map:trip"];
      }
      if (visible('[data-map-search-mode="venues"][aria-pressed="true"]')) return guides["map:venue"];
    }
    if (kind === "discover") return guides[params.get("mode") === "heat" ? "popular" : params.get("mode")] || guides.discover;
    if (kind === "settings") return guides["settings:" + document.querySelector("[data-settings-panel]")?.dataset.settingsPanel] || guides.settings;
    if (kind === "about" && params.get("panel") === "sources") return guides["about:sources"];
    if (kind === "calendar") return guides["calendar:" + params.get("panel")] || guides.calendar;
    if (kind === "library") return guides["library:" + params.get("scope")] || guides.library;
    if (kind === "work") return guides["work:" + params.get("panel")] || guides.work;
    if (kind === "my-topics") {
      if (visible('[data-topics-form="create"]')) return guides["my-topics:create"];
      if (visible('[data-topics-form="topic"]')) return guides["my-topics:edit"];
      if (visible(".topics-source-tabs")) return guides["my-topics:sources"];
      if (visible(topicEntryForm)) return guides["my-topics:entry"];
      if (visible(topicNoteForm)) return guides["my-topics:manual"];
      if (visible(topicLayoutReturn)) return guides["my-topics:items"];
      if (visible(".topics-reading")) return guides["my-topics:read"];
    }
    return guides[kind] || [step("#content h1", "从导航找回常用页面", "可以用页头回到首页、探索动画、活动地图或游戏大厅。")];
  }
  function connectedChapter(title, steps, target, view, event = "roam-guide-view") {
    return { title, steps, activate: ({ signal, cleanup }) => target.dispatchEvent(
      new CustomEvent(event, { detail: { view, signal, cleanup } }),
    ) };
  }

  function statisticsChapters(page, active) {
    const versions = [
      ["activities", "static", "先看活动分布", [statisticsScope, ...guides["atlas:static"]]],
      ["activities", "dynamic", "逐月看活动", guides["atlas:dynamic"]],
      ["activities", "flow", "沿着路线逛展", guides["atlas:flow"]],
      ["tours", "static", "查巡展各站", guides["tour:static"]],
      ["tours", "dynamic", "逐月看开幕档期", guides["tour:dynamic"]],
      ["tours", "flow", "看巡展的下一站", guides["tour:flow"]],
    ];
    return versions.map(([dataset, mode, title, items]) => ({
      ...connectedChapter(title, items.map(item => ({ ...item, run: showStatisticsView(dataset, mode, item.run) })), page, "statistics"),
      startsHere: active.id === "atlas-" + dataset && active.dataset.mode === mode,
    }));
  }

  function chapters(source) {
    if (!matchMedia("(min-width: 800px)").matches || visible("#image-proof[open], .topics-dialog[open]")) return null;
    if (source?.matches(".news-reader, [data-guide-modal]")) return null;
    const steps = current(source);
    const calendarTab = visible(activeCalendarTab) && document.querySelector(activeCalendarTab);
    if (calendarTab) {
      const calendar = calendarTab.closest(".hub-calendar-page");
      const panel = calendarTab.dataset.calendarPanel;
      const linked = visible(linkedCalendarEvent);
      const dateStart = guides.calendar.indexOf(calendarDayGuide[0]);
      const calendarChapters = [
        ["calendar", "从城市和活动找日期", guides.calendar.slice(0, dateStart), panel === "calendar" && !linked],
        ["calendar", "先看这一天", guides.calendar.slice(dateStart), panel === "calendar" && linked],
        ["upcoming", "找这两周能去的活动", guides["calendar:upcoming"], panel === "upcoming"],
        ["birthdays", "从角色找到生日", guides["calendar:birthdays"], panel === "birthdays"],
      ];
      if (calendar.closest(".map-inline-calendar")) calendarChapters.push([panel, "回到活动地图", [calendarMapReturn]]);
      return calendarChapters.map(([view, title, items, startsHere]) => ({
        ...connectedChapter(title, items, calendar, view, "roam-guide-preview"), startsHere,
      }));
    }
    const news = document.querySelector("main .hub-news[data-news-scope]");
    if (news) {
      const review = guides.library.findIndex((item) => item.section === "核对并留存");
      const scope = news.dataset.newsScope;
      return [
        ["local", "找到一则公告", guides.library.slice(0, review), scope === "local"],
        ["local", "核对并留存", guides.library.slice(review)],
        ["online", "查刚发布的消息", guides["library:online"], scope === "online"],
        ["saved", "回看收藏的资讯", guides["library:saved"], scope === "saved"],
      ].map(([view, title, items, startsHere]) => ({
        ...connectedChapter(title, items, news, view, "roam-guide-preview"), startsHere,
      }));
    }
    const discover = document.querySelector("main .hub-discover[data-mode]:not([data-mode='saved'])");
    if (discover) {
      const mode = discover.dataset.mode;
      return [
        ["featured", "到片单找作品", mode === "search" ? guides.search : guides.discover],
        ["topics", "翻一部作品的专题", guides.topics],
        ["characters", "按作品、名字和画面找人", guides.characters],
        ["season", "查一周的播出安排", guides.season],
        ["popular", "看看动画热榜", guides.popular],
      ].map(([view, title, items]) => ({
        ...connectedChapter(title, items, discover, view),
        startsHere: view === (["curated", "search"].includes(mode) ? "featured" : mode),
      }));
    }
    const lab = document.querySelector(".lab-main[data-active-tool]");
    if (lab) return [
      ["tools", "先认识漫游助手"], ["ai", "核对展期和场馆"],
      ["geoai", "把想去的地方排成清单"], ["land-cover", "看看场馆周围"],
      ["characters", "用截图找到角色"], ["images", "把图片整理好再带走"],
    ].map(([view, title]) => ({
      ...connectedChapter(title, tools[view], lab, view), startsHere: lab.dataset.activeTool === view,
    }));

    const work = document.querySelector("main .work-detail[data-work-view]");
    if (work) return [
      ["story", "从作品认识这个故事", guides.work],
      ["cast", "翻开人物册", guides["work:cast"]],
      ["gallery", "按人物找剧照", guides["work:gallery"]],
      ["events", "看这部作品的线下活动", guides["work:events"]],
      ["news", "接着看作品动态", guides["work:news"]],
    ].map(([view, title, items]) => ({
      ...connectedChapter(title, items, work, view), startsHere: work.dataset.workView === view,
    }));

    const openAtlas = document.querySelector("main .map-page #atlas-controls:not([hidden]) .mobility-panel:not([hidden])");
    if (openAtlas) return statisticsChapters(openAtlas.closest(".map-page"), openAtlas);

    const eventMap = document.querySelector("main .map-page[data-mobile-view='detail']");
    if (eventMap && steps === guides["map:detail"] && visible(mapEventCalendarLink)) {
      const detailSteps = steps.filter(item => !item.optional || [].concat(item.target).some(visible));
      if (eventMap.querySelector("#map-detail-back")?.textContent.trim() === "返回统计")
        detailSteps.push(step("#map-detail-back", "看完继续读刚才那张图", "从图表明细打开的场次，可以点「返回统计」回到原先的月份、筛选和场次位置。", { avoid: [mapEventCalendarLink] }));
      detailSteps.push(step(mapEventCalendarLink, "接着看它所在的那一天",
        "知道场馆和展期之后，可以在月历里看看准备出门的那一天。点「下一章」，这里会直接打开这场活动对应的日期。",
        { avoid: ["#event-detail .map-venue-context"] }));
      return [
        connectedChapter("看懂这场活动", detailSteps, eventMap, "event", "roam-guide-calendar"),
        connectedChapter("到月历核对日期", [...calendarDayGuide, step("[data-return-map]", "这场活动还在原处",
          "讲完会回到原来那张活动卡。平时从地图进月历，也能点这里回到同一处场馆，再接着定位或排路线。")], eventMap, "calendar", "roam-guide-calendar"),
      ];
    }

    const map = document.querySelector("main .map-page[data-mobile-view='list'], main .map-page[data-mobile-view='map']");
    if (map && steps === guides.map) {
      const hasDraft = map.querySelector("#map-language-text")?.value.trim() || !map.querySelector("#trip-ai")?.hidden;
      const route = hasDraft ? [
        step("#map-assistant-launch", "从现有提问继续", "你已经有一份提问或路线。讲完后可点「助手」接着改。想看新的一程，可以写城市、地点和打算怎么走。"),
        step("#hub-trip-launch", "把查到的地点排进一天", "核对百度地图给出的地址后，可以安排日期和站序。若要在同一天去活动，记得同时看展期和开场时间。"),
      ] : guides["map:assistant"];
      const data = [
        step([".mobility-datasets", "#map-area-stats"], statisticsScope.title, statisticsScope.body,
          { run: showStatisticsView("activities", "static"), avoid: statisticsScope.avoid }),
        step(['#atlas-activities[data-mode="static"] .mobility-figure', '#atlas-activities [data-mode="static"]',
          '[data-dataset-choice="activities"]', "#map-area-stats"], "先看哪里活动多",
          "「活动分布」里，圆越大，这座城已定位的场次越多。图表上方分开列出已定位和待定位的数量。点一城，就能看当地的活动类别和场馆。",
          { run: showStatisticsView("activities", "static"), keepVisible: "#map-workspace-canvas",
            avoid: [".mobility-datasets", "[data-atlas-close]"] }),
        step(['#atlas-activities[data-mode="dynamic"] [data-time]:not([hidden])', '#atlas-activities [data-mode="dynamic"]',
          '[data-dataset-choice="activities"]', "#map-area-stats"], "再看看各个月份",
          "用图上方的刻度换月。折线数公开的档期，地图标出核到位置的场馆。在「明细与来源」里还能切换开幕月份和举办月份。",
          { run: showStatisticsView("activities", "dynamic", showMonthExample("#atlas-activities")),
            also: "#atlas-activities [data-chart-section]", keepVisible: "#map-workspace-canvas" }),
        step(['#atlas-tours[data-mode="flow"] [data-chart]', '#atlas-tours [data-mode="flow"]',
          '[data-dataset-choice="tours"]', "#map-area-stats"], "巡展下一站到了哪里",
          "箭头指向同一项目的下一站。用「巡回线路」可以只看一段，图表、地图和档期明细会一起更新。已收录的站次可以打开活动详情。",
          { run: showStatisticsView("tours", "flow"), avoid: [".mobility-datasets", ".mobility-legend", "#map-fit"] }),
        step(['#atlas-tours[data-mode="flow"] [data-route-select]', '#atlas-tours [data-mode="flow"]'], "把这一段单独拿出来看",
          "现在选中一段巡回线路。看箭头连着哪两座城，再去下面核对上一站开幕在哪天、下一站什么时候接上。",
          { run:showStatisticsView("tours", "flow", selectTourRoute), also:statisticsRoute, avoid:["#atlas-tours [data-chart]", ".mobility-legend"] }),
        step(["#catalog-details > summary", "#atlas-tours .mobility-table > summary", "#map-area-stats"], "把数据和出处一起留好",
          "这一页会展开巡展明细，可以按站核对场馆、日期和原文。选好范围，再下载 JSON 或图表 SVG。线下活动的明细则可下载 XML。",
          { run: ({ reveal, visible }) => {
            if (!visible("#atlas-tours .mobility-table > summary")) return false;
            reveal("#atlas-tours .mobility-table");
          } }),
      ];
      return [
        connectedChapter("找一场想去的活动", steps, map, "activities"),
        connectedChapter("从地点排起", route, map, hasDraft ? "activities" : "assistant"),
        connectedChapter("看懂地图统计", data, map, "statistics"),
      ];
    }

    if (!steps.some(step => step.section)) return null;
    const sections = [];
    for (const step of steps) {
      if (!sections.length || step.section) sections.push({ title: step.section, steps: [], startsHere: step.startWhen?.() });
      sections.at(-1).steps.push(step);
    }
    return sections;
  }

  window.RoamGuideContent = { current, chapters };
})();
