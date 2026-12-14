/* Resolve public places, then let the visitor confirm or fine-tune the itinerary. */
(() => {
  "use strict";
  const A = window.Roam;
  const { $, esc, icon } = A;
  const Trip = window.RoamMapTripModel;
  const Language = window.RoamMapLanguage;
  const validDate = (value) => window.RoamCalendarModel.validDate(value);
  const skip = "@skip";
  const titleOf = (place) => place.title || place.name || place.venue;
  const examples = [
    ["calendar", "上海最近有什么动漫活动？"],
    ["map", "在武汉先去武汉大学，再到光谷广场，最后去江汉路步行街，坐地铁怎么走？"],
  ];

  function mount(root, { context, loadActivities, find, locate, clearLocation, add, preview, prepareDays, previewDays, addDays, arrange, openMapLink }) {
    root.innerHTML = `
      <form class="map-language-input">
        <label for="map-language-text">这次想去哪儿？</label>
        <div class="map-language-compose">
          <textarea id="map-language-text" rows="3" maxlength="640" required placeholder="写下想去的地方，或问问近期活动。"></textarea>
          <button type="submit" class="button small solid">问一下 ${icon("right")}</button>
        </div>
        <div class="map-language-examples" role="group" aria-label="可以这样问">
          ${examples.map(([symbol, query]) => `
            <button type="button">${icon(symbol)}<span>${esc(query)}</span>${icon("right")}</button>`).join("")}
        </div>
      </form>
      <button type="button" class="map-language-question" hidden>
        <span class="map-language-question-text"></span><span class="map-language-question-action"></span>
      </button>
      <form class="map-language-review" hidden></form>
      <section class="map-language-answer" hidden></section>
      <section class="map-language-results" hidden></section>
      <section class="map-language-schedule" hidden></section>
      <div class="map-language-feedback">
        <p class="map-language-status" role="status" hidden></p>
        <div class="map-journey-meter" hidden>
          <progress class="roam-progress" aria-label="助手进度" value="0"></progress><span aria-hidden="true"></span>
        </div>
      </div>`;
    const form = $(".map-language-input", root), input = $("textarea", form);
    const sampleList = $(".map-language-examples", form);
    const queryButton = $(".map-language-question", root);
    const queryText = $(".map-language-question-text", queryButton);
    const queryAction = $(".map-language-question-action", queryButton);
    const review = $(".map-language-review", root), answerView = $(".map-language-answer", root);
    const results = $(".map-language-results", root), schedule = $(".map-language-schedule", root);
    const feedback = $(".map-language-feedback", root);
    const status = $("p", feedback), meter = $(".map-journey-meter", feedback);
    const progress = A.progressMeter($("progress", meter), $("span", meter));
    let stage = form, stageMotion, pending, locating, routePreview;
    let plan, keywordPlan, answer, groups = [];
    const retries = new Map();
    form.insertBefore(feedback, sampleList);

    function show(element, focus = "", contentsChanged = false) {
      const changedStage = stage !== element;
      if (changedStage && stage === schedule) previewDays?.(null);
      stage = element;
      for (const section of [form, review, results, answerView, schedule]) section.hidden = section !== stage;
      queryButton.hidden = stage === form;
      if (!queryButton.hidden) {
        queryText.textContent = input.value.trim();
        queryAction.textContent = stage === answerView ? "继续问" : "改问题";
      }
      const actions = element === results && $("[data-language-confirm]", results);
      if (actions) actions.prepend(feedback);
      else if (element === form) form.insertBefore(feedback, sampleList);
      else element.append(feedback);
      const scroller = root.closest(".map-trip-content");
      if (scroller) scroller.scrollTop = 0;
      if (focus) $(focus, element)?.focus({ preventScroll: true });
      if (changedStage || contentsChanged) {
        stageMotion?.cancel();
        const motion = window.RoamPageMotion;
        stageMotion = changedStage ? motion.unfold(element, { direction: element === form ? -1 : 1, duration: 265 })
          : motion.reveal(element, { distance: 4, duration: 185 });
      }
    }

    function say(message, busy = false) {
      status.textContent = message;
      status.hidden = !message;
      status.toggleAttribute("data-searching", busy);
    }

    function syncExamples() { sampleList.hidden = Boolean(input.value.trim()); }

    function stopRetries() {
      for (const controller of retries.values()) controller.abort();
      retries.clear();
    }

    function stopLocating() {
      locating?.abort();
      locating = null;
      clearLocation();
      $("[data-language-locate][aria-pressed=true]", results)?.setAttribute("aria-pressed", "false");
    }

    async function markLocation(record, options) {
      locating?.abort();
      const controller = new AbortController();
      locating = controller;
      const found = await locate(record, controller.signal, options).catch(() => false);
      if (locating !== controller) return;
      locating = null;
      return found;
    }

    function stopSearch() {
      pending?.abort();
      clearRoutePreview();
      stopLocating();
      stopRetries();
      pending = null;
      meter.hidden = true;
      progress.reset();
      say("");
      setBusy(false);
    }

    function clearRoutePreview() {
      routePreview?.abort();
      routePreview = null;
    }

    function editDescription() {
      stopSearch();
      syncExamples();
      show(form, "textarea");
    }

    function setBusy(busy, message = "") {
      if (busy) stage.setAttribute("aria-busy", "true");
      else stage.removeAttribute("aria-busy");
      for (const submit of stage.querySelectorAll('button[type="submit"], [data-language-search]')) submit.disabled = busy;
      if (stage === results) {
        for (const field of results.querySelectorAll("input, select, [data-language-skip], [data-language-retry], [data-language-edit], [data-language-nearby-back], [data-language-change-center]"))
          field.disabled = busy;
        for (const button of results.querySelectorAll("[data-language-locate], [data-language-search-nearby]")) {
          const choice = $("[data-language-choice]", button.closest("[data-language-result]")).value;
          button.disabled = busy || !choice || choice === skip;
        }
        syncActions();
      }
      if (!busy) return;
      progress.reset({ pending: true });
      meter.hidden = false;
      say(message, true);
    }

    form.addEventListener("input", () => {
      if (pending) stopSearch();
      syncExamples();
    });
    [...sampleList.children].forEach((button, index) => {
      button.onclick = () => {
        input.value = examples[index][1];
        input.focus({ preventScroll: true });
        syncExamples();
        form.requestSubmit();
      };
    });
    queryButton.onclick = () => {
      const replace = stage === answerView;
      editDescription();
      if (replace) input.select();
    };

    function begin(parsed, scope) {
      if (!parsed.city || parsed.city === "all") return say("请写明城市名，或先在地图筛选中选一座城市");
      const sameDay = scope.activeDay?.city === parsed.city && (!parsed.date || parsed.date === scope.activeDay.date)
        ? scope.activeDay : null;
      const { departure, targetEnd, overnight } = Trip.requestHours(parsed, sameDay);
      if (!Trip.validHours(departure, targetEnd, overnight))
        return say("请核对出发和结束时间。如果跨过零点，可以写「次日凌晨一点结束」。");
      groups = [];
      lookup({
        ...parsed,
        date: parsed.date || sameDay?.date || scope.today,
        days: parsed.days || 1,
        departure,
        targetEnd,
        overnight,
        keepOrder: parsed.keepOrder ?? parsed.intent === "route",
      });
    }

    function showAnswer(value) {
      answer = value;
      answerView.innerHTML = `
        <header class="map-assist-heading"><h3 tabindex="-1">${esc(answer.title)}</h3></header>
        ${answer.message ? `<p>${esc(answer.message)}</p>` : ""}
        ${answer.links?.length ? `<ul>${answer.links.map(({ title, href, detail }) => `<li>
          <a href="${esc(href)}">${esc(title)}</a>${detail ? `<small>${esc(detail)}</small>` : ""}</li>`).join("")}</ul>` : ""}
        <div class="map-language-answer-actions">
          ${(answer.searches || []).map(({ name, label }, index) => `<button type="button" class="button small outline"
            data-language-search="${index}">查找${esc(label || name)} ${icon("right")}</button>`).join("")}
          ${answer.action ? `<a class="text-link" href="${esc(answer.action.href)}">${esc(answer.action.title)} ${icon("right")}</a>` : ""}
        </div>`;
      show(answerView, "h3");
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (pending) return;
      stopSearch();
      const scope = context();
      const value = input.value;
      let result = Language.interpret(value, scope);
      if (Language.needsActivityRead(value, result)) {
        const controller = new AbortController();
        pending = controller;
        form.setAttribute("aria-busy", "true");
        $("button[type=submit]", form).disabled = true;
        result = await Language.resolveActivities(value, result, {
          context, load: loadActivities, signal: controller.signal, onLoad: () => say("正在读取活动目录…", true),
        });
        if (pending !== controller) return;
        pending = null;
        setBusy(false);
        say(result.snapshot ? A.activityCoverageHint(result.snapshot) : "");
      }
      const { reply, request } = result;
      if (reply) return showAnswer(reply);
      if (request.error) return say(request.error);
      begin(request, context());
    });
    answerView.addEventListener("click", (event) => {
      const link = event.target.closest('a[href^="#/map?"]');
      if (link && !event.defaultPrevented && !event.button && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        const filters = new URLSearchParams(link.hash.split("?")[1]);
        if (openMapLink?.(filters, link)) {
          event.preventDefault();
          return;
        }
      }
      const selected = event.target.closest("[data-language-search]");
      const search = selected && answer.searches?.[Number(selected.dataset.languageSearch)];
      if (search && !pending) begin({
        city: search.city, mode: "walk", date: search.date, venueInfo: search.venueInfo, targets: [search.name],
        ...(search.nearby ? { intent: "route", nearby: { category: search.nearby } } : {}),
      }, context());
    });

    const chosen = (group) => group.records.find(({ id }) => String(id) === group.choice);
    const choosingRowCenter = (group) => Boolean(group.nearby && !group.nearby.origin);
    const unresolved = (group) => !group.choice || group.choice !== skip && choosingRowCenter(group);
    const chosenStops = () => [...new Map(groups.filter(group => !choosingRowCenter(group))
      .map(chosen).filter(Boolean).map((record) => [record.id, record])).values()];
    const choosingCenter = (draft) => draft.nearby && !draft.nearby.origin;

    function initialChoice(group, draft, previous) {
      if (previous === skip || group.records.some(({ id }) => String(id) === previous)) return previous;
      if (draft.nearby?.origin || group.nearby || group.chooseBranch) return "";
      const first = group.records[0];
      return first && previous === undefined && !Language.needsPlaceChoice(first, group.name, draft.intent, group.records)
        ? String(first.id) : "";
    }

    function nearbyDraft(draft, center) {
      const category = draft.nearby.category;
      return {
        ...draft, intent: "search", keepOrder: false, targets: [category],
        nearby: { category, center, origin: chosen(center) },
      };
    }

    async function findGroup(name, draft, signal, options) {
      try {
        return { name, ...(await find(name, draft, signal, options)) };
      } catch (error) {
        return { name, records: [], failed: true, offline: error?.code === "map-offline" };
      }
    }

    async function lookup(draft, keepChoices = false, activityChanged = false) {
      if (pending) return;
      stopLocating();
      const previous = new Map(keepChoices ? groups.map((group) => [group.name, group]) : []);
      const sameSearchScope = !activityChanged && plan?.city === draft.city && !datesChanged(draft);
      const controller = new AbortController();
      pending = controller;
      const findingCenter = choosingCenter(draft);
      const searchingNearby = draft.nearby?.origin ? `正在查找附近${draft.nearby.category}` : "正在查找地点";
      setBusy(true, activityChanged ? "活动信息有变动，正在重新核对停靠点" : searchingNearby);
      let complete = 0;
      try {
        const matches = [];
        for (let i = 0; i < draft.targets.length && !controller.signal.aborted; i += 4) {
          const batch = await Promise.all(draft.targets.slice(i, i + 4).map(async (name) => {
            try {
              const earlier = previous.get(name);
              if (sameSearchScope && earlier &&
                (earlier.choice === skip || earlier.nearby?.origin || chosen(earlier)?.place)) return earlier;
              return await findGroup(name, draft, controller.signal);
            } finally {
              if (pending === controller && !controller.signal.aborted)
                progress.set(++complete / draft.targets.length * (findingCenter ? 52 : 94));
            }
          }));
          matches.push(...batch);
        }
        if (pending !== controller) return;
        if (findingCenter && !keepChoices) {
          const center = matches[0];
          center.choice = initialChoice(center, draft);
          if (chosen(center)) {
            draft = nearbyDraft(draft, center);
            say(`正在查找附近${draft.nearby.category}`, true);
            matches[0] = await findGroup(draft.targets[0], draft, controller.signal);
            if (pending !== controller) return;
            progress.set(94);
          }
        }
        await progress.set(100);
        if (pending !== controller) return;
        say("");
        pending = null;
        setBusy(false);
        plan = draft;
        groups = matches.map((group) => ({ ...group, choice: initialChoice(group, draft, previous.get(group.name)?.choice) }));
        renderChoices();
        if (draft.nearby?.origin) void markLocation(draft.nearby.origin, { nearby: true });
        if (activityChanged) say("已按最新活动信息核对停靠点，请重新预览。");
      } finally {
        if (pending === controller) {
          pending = null;
          setBusy(false);
        }
        if (!pending) meter.hidden = true;
      }
    }

    function settingsFields() {
      const planning = !plan.routePreview;
      const modes = Object.entries(Trip.modes).map(([key, label]) =>
        `<option value="${key}"${plan.mode === key ? " selected" : ""}>${label}</option>`).join("");
      const days = Array.from({ length: 7 }, (_, index) => {
        const count = index + 1;
        return `<option value="${count}"${plan.days === count ? " selected" : ""}>${count} 天</option>`;
      }).join("");
      return `<details class="map-language-options" data-language-settings>
        <summary>${planning ? "微调行程" : "出行选项"} ${icon("right")}</summary>
        <div class="map-language-meta">
          <label>日期<input type="date" id="map-language-date" value="${esc(plan.date)}" required></label>
          <label>出行<select id="map-language-mode">${modes}</select></label>
          ${planning && groups.length > 1 ? `<label>天数<select id="map-language-days">${days}</select></label>` : ""}
        </div>
        ${planning ? `<div class="map-language-meta">
          <label>出发<input type="time" id="map-language-departure" value="${esc(plan.departure)}" required></label>
          <label>希望结束<input type="time" id="map-language-end" value="${esc(plan.targetEnd)}" required></label>
        </div>
        <label class="map-language-order"><input type="checkbox" id="map-language-overnight"${plan.overnight ? " checked" : ""}>次日结束</label>` : ""}
        ${planning && groups.length > 1 ? `<label class="map-language-lodging">住宿<select id="map-language-lodging"></select></label>
          <label class="map-language-order" hidden><input type="checkbox" id="map-language-keep-order"${plan.keepOrder ? " checked" : ""}>按输入顺序分天</label>` : ""}
        <div class="map-language-adjust-actions">
          <button type="button" class="text-link" data-language-edit>修改地点关键词</button>
          <button type="button" class="text-link" data-language-arrange hidden>比较顺路方案 ${icon("right")}</button>
        </div>
      </details>`;
    }

    function settings() {
      if (choosingCenter(plan)) return plan;
      const lodging = $("#map-language-lodging", results);
      return {
        ...plan,
        date: $("#map-language-date", results).value,
        mode: $("#map-language-mode", results).value,
        days: Number($("#map-language-days", results)?.value || plan.days),
        departure: $("#map-language-departure", results)?.value ?? plan.departure,
        targetEnd: $("#map-language-end", results)?.value ?? plan.targetEnd,
        overnight: $("#map-language-overnight", results)?.checked ?? plan.overnight,
        keepOrder: $("#map-language-keep-order", results)?.checked ?? plan.keepOrder,
        lodgingId: lodging?.hasAttribute("data-manual") ? lodging.value : plan.lodgingId,
      };
    }
    const datesChanged = (draft) => draft.date !== plan.date || draft.days !== plan.days;

    function validateSettings(draft) {
      if (!validDate(draft.date) || !Trip.validHours(draft.departure, draft.targetEnd, draft.overnight)) {
        $("[data-language-settings]", results).open = true;
        const field = !validDate(draft.date) ? "#map-language-date"
          : !Trip.time(draft.departure) ? "#map-language-departure" : "#map-language-end";
        $(field, results).focus();
        say(field === "#map-language-date" ? "请选择有效日期" : "请核对出发和结束时间。如果跨过零点，勾选「次日结束」。");
        return false;
      }
      return true;
    }

    function syncLodging() {
      const field = $("#map-language-lodging", results);
      if (!field) return;
      const value = field.hasAttribute("data-manual") ? field.value : plan.lodgingId ??
        groups.find(({ name }) => name === plan.lodging)?.choice;
      const originId = routeOrigin()?.id;
      field.replaceChildren(new Option("不另设住宿", ""),
        ...chosenStops().filter((record) => record.id !== originId)
          .map((record) => new Option(titleOf(record), String(record.id))));
      field.value = [...field.options].some((option) => option.value === value) ? value : "";
    }

    function routeOrigin() {
      const first = groups[0];
      return plan.returnToStart && first?.name === plan.targets[0] ? chosen(first) : undefined;
    }

    function decidedStops() {
      const stops = chosenStops();
      const origin = routeOrigin();
      const lodgingId = $("#map-language-lodging", results)?.value;
      const lodging = stops.find(({ id }) => String(id) === lodgingId);
      const visits = stops.filter((stop) => stop !== lodging && stop !== origin);
      return { stops: visits, lodging, origin, routeStops: origin ? [origin, ...visits] : visits };
    }

    const roadPreview = (draft, routeStops, lodging) => draft.routePreview ||
      draft.returnToStart && draft.days === 1 && !lodging && routeStops.length === 2;

    function syncActions() {
      const footer = $("[data-language-confirm]", results);
      if (!footer) return;
      const draft = settings(), refresh = datesChanged(draft), busy = Boolean(pending) || retries.size > 0;
      const remaining = groups.filter(unresolved).length;
      const { stops, lodging, origin, routeStops } = decidedStops();
      const previewRoute = roadPreview(draft, routeStops, lodging);
      results.toggleAttribute("data-language-route-question", Boolean(previewRoute));
      const addButton = $("[data-language-add]", footer);
      const allMissing = groups.every(({ records }) => !records.length);
      const summary = $("output", footer);
      const emptyMessage = groups.some(({ failed }) => failed) ? "暂时查不到" : "没有找到地点";
      if (choosingCenter(draft)) {
        summary.textContent = !allMissing && !stops.length ? "请选择地图上的地点" : "";
        addButton.textContent = "查附近" + draft.nearby.category;
        addButton.hidden = allMissing;
        addButton.disabled = busy || !stops.length;
        return;
      }
      $("[data-language-scope]", results).textContent =
        draft.nearby?.origin ? `${titleOf(draft.nearby.origin)}周边 ${Language.nearbyRadius / 1000} 公里 · 百度地图`
          : [plan.city, draft.date || "日期待确认", Trip.modes[draft.mode], draft.days > 1 ? draft.days + " 天" : ""].filter(Boolean).join(" · ");
      if (draft.nearby) $("[data-language-settings]", results).hidden = !stops.length;
      $(".map-language-order", results)?.toggleAttribute("hidden", draft.days <= 1);
      const compare = $("[data-language-arrange]", results);
      const missingOrigin = draft.returnToStart && !origin;
      compare.hidden = previewRoute || refresh || remaining > 0 || missingOrigin || draft.days > 1 ||
        (lodging && (lodging.local || lodging.country !== "中国")) || stops.length < 2 || stops.length > 6 ||
        routeStops.some((stop) => stop.country !== "中国" || stop.local);
      compare.disabled = busy;
      const previewState = $("[data-language-preview]", results)?.dataset.state;
      const previewReady = previewRoute && previewState === "ready";
      summary.textContent = refresh ? "日期或天数有变动" : previewReady ? "" : draft.nearby ? (allMissing ? "" : `${groups[0]?.records.length || 0} 个地点`)
        : allMissing ? emptyMessage
        : missingOrigin ? "请先确认出发点" : remaining ? `${remaining} 处待确认`
          : previewRoute && routeStops.length !== 2 ? "选好起点和终点再查路线"
            : !stops.length ? origin ? "至少再选一站" : "请选择至少一站"
              : origin ? `已核对 ${routeStops.length} 处${draft.returnToStart === "daily" ? " · 每天回起点" : " · 回到起点"}`
                : `已选 ${stops.length} 站${lodging ? " · 含住宿往返" : ""}`;
      const retry = previewState === "unavailable" || previewState === "partial";
      addButton.textContent = refresh ? "更新地点" : previewRoute ? "查看路线"
        : draft.days > 1 ? "预览分日安排"
        : stops.length + remaining > 1 || lodging ? "生成路线" : "加入行程";
      addButton.hidden = !refresh && (allMissing || previewReady || retry);
      addButton.disabled = busy || (!refresh && (missingOrigin || remaining > 0 || !stops.length || previewRoute && routeStops.length !== 2));
      $(".map-language-adjust-actions [data-language-edit]", results).hidden = allMissing && !refresh;
    }

    function stopLabel(record) {
      if (record.stationKind === "subway") return "地铁站";
      if (record.stationKind === "bus") return "公交站";
      return record.poiKind === "transport" ? "交通站点" : "";
    }

    function routeChoices(group) {
      if (plan.intent !== "route" || plan.nearby || group.nearby || (group.records.length < 2 && !group.chooseBranch) ||
          !group.records.every(record => record.place)) return "";
      const choices = group.records.slice(0, 3).map(record => {
        const details = [stopLabel(record), record.address].filter(Boolean).join(" · ");
        return `<button type="button" data-route-place="${esc(record.id)}">
          <span>${esc(titleOf(record))}<small>${esc(details)}</small></span>${icon("right")}
        </button>`;
      });
      return `<div class="map-route-options" role="group" aria-label="选择${esc(group.name)}的具体位置">${choices.join("")}</div>`;
    }

    function choiceRow(group, index) {
      const { name, records, failed, choice, nearby } = group;
      const center = choosingRowCenter(group);
      const number = plan.nearby ? "" : `<span class="map-assist-number" aria-hidden="true">${index + 1}</span>`;
      const scope = nearby?.origin ? `${esc(titleOf(nearby.origin))}周边 ${Language.nearbyRadius / 1000} 公里` : "";
      const changeCenter = scope && nearby.centers.length > 1
        ? '<button type="button" class="text-link" data-language-change-center>换个地方查</button>' : "";
      if (!records.length) return number + `<div class="map-language-unmatched"><strong>${esc(name)}</strong>
        <span>${choice === skip ? "已跳过" : group.offline ? "暂时连不上百度地图，联网后可重试" : failed ? "暂时查不到，可以重试"
          : center ? `没有找到「${esc(nearby.from)}」` : "暂时没查到，试试场馆全名或街道门牌号"}${scope ? `<small>${scope}</small>` : ""}</span>
        <div class="map-language-unmatched-actions">
          ${choice !== skip ? `<button type="button" class="text-link" data-language-retry aria-label="重试查询${esc(name)}">重试</button>` : ""}
          ${changeCenter}
          <button type="button" class="text-link" data-language-edit aria-label="修改${esc(name)}的名称">${plan.nearby?.origin ? "换关键词" : "改名称"}</button>
          ${plan.nearby ? "" : `<button type="button" class="text-link" data-language-skip aria-label="${choice === skip ? "恢复" : "跳过"}${esc(name)}">${choice === skip ? "恢复" : "跳过"}</button>`}
        </div></div>`;
      if (plan.nearby?.origin) return `<fieldset class="map-nearby-places">
        <legend class="sr-only">${esc(name)}</legend>
        ${records.map((record) => `<label>
          <input type="radio" name="map-nearby-place" value="${esc(record.id)}" data-language-choice${String(record.id) === choice ? " checked" : ""}>
          <span><strong>${esc(titleOf(record))}</strong><small>${esc(record.address)}</small></span>${icon("map")}
        </label>`).join("")}
      </fieldset>`;
      const titles = records.map(titleOf);
      const shortcuts = routeChoices(group);
      return number + `<details class="map-language-match"${unresolved(group) || choosingCenter(plan) ? " open" : ""}>
        <summary><span><strong data-language-place-title></strong><small data-language-evidence></small></span>
          ${icon("right")}</summary>
        ${scope ? `<div class="map-language-nearby-scope"><small>${scope}</small>${changeCenter}</div>` : ""}
        ${shortcuts}
        <label class="sr-only" for="language-choice-${index}">${center ? `选择${esc(nearby.from)}的具体位置` : `为${esc(name)}选地点`}</label>
        <select id="language-choice-${index}" data-language-choice>
          <option value="">${center ? "选择校区、分馆或地点" : shortcuts ? "全部地点或跳过" : "请选择地点"}</option>
          ${records.map((record, i) => {
            const label = titles[i];
            const sameName = titles.indexOf(label) !== titles.lastIndexOf(label);
            const detail = [label, stopLabel(record), sameName && record.address].filter(Boolean);
            return `<option value="${esc(record.id)}"${String(record.id) === choice ? " selected" : ""}>${esc(detail.join(" · "))}</option>`;
          }).join("")}
          ${plan.nearby ? "" : `<option value="${skip}"${choice === skip ? " selected" : ""}>跳过这一处</option>`}
        </select></details>
        ${center ? `<button type="button" class="text-link" data-language-search-nearby aria-label="查附近${esc(nearby.category)}">查周边</button>`
          : `<button type="button" class="text-link" data-language-locate aria-pressed="false" aria-label="在地图定位 ${esc(name)}">${icon("map")}<span>定位</span></button>`}
        ${plan.venueInfo ? `<a class="text-link map-language-source-link" data-language-source target="_blank" rel="noopener noreferrer" hidden>查看地点信息 ${icon("external")}</a>` : ""}`;
    }

    function syncRow(row, group) {
      const record = chosen(group), name = $("[data-language-place-title]", row);
      row.toggleAttribute("data-language-unresolved", unresolved(group));
      const options = $(".map-route-options", row);
      if (options) options.hidden = !unresolved(group);
      if (!name) return;
      name.textContent = record ? titleOf(record) : group.name;
      const source = record?.sourceName && name.textContent.includes(record.sourceName)
        ? "" : record?.sourceName || (record?.place ? "百度地图" : "活动目录");
      const origin = plan.returnToStart && group.name === plan.targets[0] ? "出发点" : "";
      $("[data-language-evidence]", row).textContent = record ?
        [...new Set([origin, record.place ? record.address : record.venue, source].filter(Boolean))].join(" · ")
        : group.choice === skip ? "已跳过" : choosingRowCenter(group) || choosingCenter(plan) ? "先选是哪一处，再查周边"
          : group.chooseBranch && group.records.length === 1 ? "只查到一处，请确认馆区"
          : options ? "想去的是哪一处？" : "请选择一个地点";
      const button = $("[data-language-locate], [data-language-search-nearby]", row);
      button.disabled = !record;
      if (button.hasAttribute("data-language-locate")) button.setAttribute("aria-pressed", "false");
      const link = $("[data-language-source]", row);
      if (link) {
        const href = record && A.safeURL(record.source);
        link.hidden = !href;
        if (href) link.href = href;
        else link.removeAttribute("href");
      }
    }

    function redrawChoice(row, index) {
      clearRoutePreview();
      const group = groups[index];
      row.innerHTML = choiceRow(group, index);
      syncRow(row, group);
      syncLodging();
      syncActions();
    }

    function renderChoices() {
      const center = choosingCenter(plan);
      const heading = center ? "从哪里找起？" : plan.nearby ? `附近${plan.nearby.category}`
        : groups.length > 1 ? "核对地点" : "查找地点";
      const options = center ? "" : settingsFields();
      results.innerHTML = `
        <header class="map-assist-heading"><div><h3 tabindex="-1">${esc(heading)}</h3>
          <p data-language-scope>${center ? esc(plan.city) : ""}</p></div>
          ${plan.nearby?.origin ? '<button type="button" class="text-link" data-language-nearby-back>换个地方查</button>' : ""}
        </header>
        <section class="map-language-preview" data-language-preview hidden></section>
        ${plan.routePreview ? options : ""}
        <ol class="map-language-choices"${plan.nearby ? " data-language-nearby" : ""}>${groups.map((group, index) => `<li class="map-language-result" data-language-result="${index}">${choiceRow(group, index)}</li>`).join("")}</ol>
        ${plan.routePreview ? "" : options}
        <footer class="map-language-confirm" data-language-confirm>
          <output></output>
          <button type="button" class="button small solid" data-language-add>生成路线</button>
        </footer>`;
      [...results.querySelectorAll("[data-language-result]")].forEach((row, index) => syncRow(row, groups[index]));
      syncLodging();
      syncActions();
      show(results, "h3", true);
    }

    async function readRoute(stops, options, signal, live = false) {
      const card = $("[data-language-preview]", results);
      card.dataset.state = "loading";
      card.innerHTML = `<h4>正在查${esc(Trip.modes[options.mode])}路线</h4>`;
      card.hidden = false;
      let motion = window.RoamPageMotion?.reveal(card, { scope: "panel", distance: 7, duration: 200 });
      signal.addEventListener("abort", () => {
        motion?.cancel();
        card.hidden = true;
        delete card.dataset.state;
        card.replaceChildren();
      }, { once: true });
      const route = await preview(stops, options, signal, live ? (value, message) => {
        if (!signal.aborted) {
          say(message, true);
          progress.set(value);
        }
      } : undefined).catch(() => null);
      if (live && !signal.aborted) await progress.set(100);
      if (signal.aborted) return;
      const saveLabel = options.returnToStart && (!route || route.partial) ? "先保存地点" : "加入行程";
      const save = live ? `<button type="button" class="text-link" data-language-save-route>${saveLabel}</button>` : "";
      const retry = live && (!route || route.partial)
        ? '<button type="button" class="text-link" data-language-retry-route>重试路线</button>' : "";
      if (!route) {
        card.dataset.state = "unavailable";
        card.innerHTML = `<h4 tabindex="-1">${options.returnToStart ? "往返路线暂时查不到" : "这段路暂时查不到"}</h4><p>${live ? "地点已核对，可以重试，或换一种交通方式。" : "两处地点已查到，可以稍后再试。"}</p>
          ${live ? `<div class="map-language-route-actions">${retry}${save}</div>` : ""}`;
      } else {
        const stats = ({ distance, duration }) => [distance, duration && `约 ${duration}`].filter(Boolean)
          .map((value) => `<span class="map-language-metric">${esc(value)}</span>`).join(" · ");
        const lineList = (lines) => lines.length ? `<ol>${lines.map(line => `<li>${esc(line)}</li>`).join("")}</ol>` : "";
        const direction = (part, label) => live && part.direction && part.found && !route.samePlace
          ? `<a class="text-link" href="${esc(part.direction)}" target="_blank" rel="noopener noreferrer">${label} ${icon("external")}</a>` : "";
        const access = (part) => part.access ? `<p class="map-road-access-distance">${esc(part.access)}</p>` : "";
        const accessLegend = route.parts.some(({ access }) => access)
          ? '<p class="map-road-access-note"><i class="map-road-access-ring" aria-hidden="true"></i>空心圆标出百度路线的起止位置</p>' : "";
        const [outbound] = route.parts;
        const partList = route.roundTrip && !route.samePlace ? `<ul class="map-language-route-parts">${route.parts.map((part) => {
          const label = part.kind === "return" ? "返程" : "去程";
          const legend = route.emphasize
            ? `<button type="button" aria-label="在地图上突出${label}" aria-pressed="false" data-route-emphasis="${part.kind}">${label}</button>`
            : `<span>${label}</span>`;
          return `<li data-route-part="${part.kind}">${legend}<div>${part.found ? stats(part) || "已在地图标出" : "道路待核对"}${lineList(part.lines)}${access(part)}${direction(part, "在百度地图看" + label)}</div></li>`;
        }).join("")}</ul>` : lineList(outbound.lines) + access(outbound);
        const totalLabel = route.partial ? "已查到的路段" : route.roundTrip && !route.samePlace ? "往返合计" : "";
        const total = route.samePlace ? "两个地点在同一处" : stats(route) || "已在地图标出路线";
        card.dataset.state = route.partial ? "partial" : "ready";
        card.innerHTML = `<header><h4 tabindex="-1">${esc(Trip.modes[options.mode])}${route.roundTrip ? "往返" : ""}</h4><span>百度地图</span></header>
          <strong>${[totalLabel, total].filter(Boolean).join(" · ")}</strong>${accessLegend}${partList}
          ${live ? `<div class="map-language-route-actions">${retry}${route.roundTrip ? "" : direction(outbound, "用百度地图走这段")}${save}</div>` : ""}`;
        if (route.emphasize) card.addEventListener("click", (event) => {
          const selected = event.target.closest("[data-route-emphasis]");
          if (!selected) return;
          const kind = selected.getAttribute("aria-pressed") === "true" ? "" : selected.dataset.routeEmphasis;
          for (const button of card.querySelectorAll("[data-route-emphasis]"))
            button.setAttribute("aria-pressed", String(button.dataset.routeEmphasis === kind));
          route.emphasize(kind);
        }, { signal });
      }
      motion?.cancel();
      motion = window.RoamPageMotion?.reveal(card, { scope: "panel", distance: 5, duration: 175 });
      if (live) $("h4", card).focus();
    }

    root.addEventListener("roam-guide-route-preview", ({ detail: { signal } }) => {
      if (signal.aborted || pending || stage !== results || plan?.intent !== "route" || groups.some(unresolved)) return;
      const { routeStops, lodging, origin } = decidedStops(), options = settings();
      if (routeStops.length !== 2 || lodging || options.days !== 1 || options.returnToStart && !origin ||
          routeStops.some(record => record.local) ||
          !$("[data-language-preview]", results)?.hidden) return;
      void readRoute(routeStops, { ...options, origin }, signal);
    });

    function editKeywords(index) {
      keywordPlan = settings();
      if (!choosingCenter(keywordPlan) && !validateSettings(keywordPlan)) return;
      stopSearch();
      review.innerHTML = `<header class="map-assist-heading"><div><h3 tabindex="-1">修改地点关键词</h3><p>${esc(plan.city)}</p></div>
        <button type="button" class="text-link" data-language-review-back>回到停靠点</button></header>
        <ol class="map-language-targets">${plan.targets.map((name, index) => `<li class="map-language-target">
          <span>${index + 1}</span><input type="text" value="${esc(name)}" maxlength="80" aria-label="地点 ${index + 1}" required></li>`).join("")}</ol>
        <button type="submit" class="button small solid">重新查找 ${icon("right")}</button>`;
      show(review, index === undefined ? "h3" : "");
      const field = review.querySelectorAll(".map-language-target input")[index];
      field?.focus();
      field?.select();
    }
    review.addEventListener("click", (event) => {
      if (event.target.closest("[data-language-review-back]")) {
        stopSearch();
        show(results, "h3");
      }
    });
    review.addEventListener("input", () => { if (pending) stopSearch(); });
    review.addEventListener("submit", (event) => {
      event.preventDefault();
      if (pending) return;
      const fields = [...review.querySelectorAll(".map-language-target input")];
      const names = fields.map((field) => Language.publicQuery(field.value));
      if (names.some((name) => !name)) {
        fields[names.indexOf("")]?.focus();
        return say("请填写公开活动或场馆名称");
      }
      const lodgingIndex = plan.targets.indexOf(plan.lodging);
      const nearby = keywordPlan.nearby?.origin ? { ...keywordPlan.nearby, category: names[0] } : keywordPlan.nearby;
      lookup({ ...keywordPlan, nearby, lodging: names[lodgingIndex], targets: [...new Set(names)] }, true);
    });

    async function refreshPlace(row, index, button, { origin: center, refresh = true } = {}) {
      if (retries.has(index)) return;
      const controller = new AbortController(), before = groups[index];
      const origin = center || before.nearby?.origin;
      const choice = $("[data-language-choice]", row);
      retries.set(index, controller);
      button.disabled = true;
      if (choice) choice.disabled = true;
      say(origin ? `正在查${titleOf(origin)}附近的${before.nearby.category}` : "正在重新查找" + before.name, true);
      syncActions();
      try {
        const scope = origin ? { ...plan, nearby: { origin } } : plan;
        const group = await findGroup(origin ? before.nearby.category : before.name, scope, controller.signal, { refresh });
        if (controller.signal.aborted || groups[index] !== before) return;
        if (origin) {
          group.name = before.name;
          group.nearby = { ...before.nearby, origin };
        }
        retries.delete(index);
        group.choice = initialChoice(group, plan);
        groups[index] = group;
        const focus = document.activeElement === button || document.activeElement === document.body;
        redrawChoice(row, index);
        say("");
        if (center && focus && group.records.length) void markLocation(center, { nearby: true });
        if (focus) ($("summary, .map-nearby-places input", row) || $("[data-language-retry]", row))?.focus({ preventScroll: true });
      } finally {
        if (retries.get(index) === controller) retries.delete(index);
        if (groups[index] === before && !pending) {
          button.disabled = false;
          if (choice) choice.disabled = false;
          syncActions();
        }
      }
    }

    results.addEventListener("change", (event) => {
      const field = event.target, row = field.closest("[data-language-result]");
      if (pending) return;
      if (row && field.hasAttribute("data-language-choice")) {
        stopLocating();
        const group = groups[Number(row.dataset.languageResult)];
        group.choice = field.value;
        syncRow(row, group);
        syncLodging();
        if (plan.nearby?.origin || group.nearby?.origin) void markLocation(chosen(group));
      } else if (!field.closest("[data-language-settings]")) return;
      clearRoutePreview();
      if (field.id === "map-language-lodging") field.setAttribute("data-manual", "");
      say("");
      syncActions();
    });

    function showSchedule(outline, options) {
      const dayLabel = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short", timeZone: "UTC" });
      const dateRange = options.days === 1 ? options.date : options.date + " 至 " + Trip.dateAfter(options.date, options.days - 1);
      const missing = outline.groups.reduce((sum, group) => sum + group.missingLegs, 0);
      const partial = missing > 0;
      const roadStats = ({ distance, duration }) => [distance, duration && `约 ${duration}`].filter(Boolean).join(" · ");
      const total = roadStats(outline);
      const days = outline.groups.map(({ date, timeline, stops }) => ({
        date, label: dayLabel.format(new Date(date + "T00:00:00Z")),
        names: stops.map(titleOf),
        ending: timeline.end === null ? "" : Trip.clock(timeline.end) + " 结束",
        warning: timeline.over > 0 || timeline.rows.some(row => row.warning),
      }));
      schedule.innerHTML = `
        <header class="map-assist-heading"><div><h3 tabindex="-1">${options.days === 1 ? "当天路线" : "分日草案"}</h3>
          <p>${esc(options.city)} · ${esc(Trip.modes[options.mode])}<br>${esc(dateRange)}</p></div>
          <button type="button" class="text-link" data-language-schedule-back>回到停靠点</button>
        </header>
        ${total ? `<p class="map-language-schedule-total"><span>${partial ? "已查到的路段" : "全程交通"}</span><strong>${esc(total)}</strong></p>` : ""}
        ${partial ? `<p class="map-language-schedule-note">有 ${missing} 段路的用时待确认。可以重试，或先保存日期和地点。</p>` : ""}
        <div class="map-language-day-list">${outline.groups.map((group, index) => {
          const { date, stops, timeline } = group;
          const stats = [roadStats(group), group.missingTravel && `${group.missingLegs} 段用时待确认`].filter(Boolean).join(" · ");
          return `
          <details class="map-language-day"${index === 0 || days[index].warning ? " open" : ""}>
            <summary><time datetime="${esc(date)}">${esc(days[index].label)}</time>
              <span>${days[index].warning ? "核对时间 · " : days[index].ending ? esc(days[index].ending) + " · " : ""}${stops.length} 站</span>${icon("right")}</summary>
            <ol>${timeline.rows.map((row) => `<li${row.role === "返回起点" ? ' data-route-role="return"' : ""}>
              <small>${esc(Trip.clock(row.time))}</small>
              <span>${esc(row.record ? titleOf(row.record) : row.role)}
                ${row.stay ? `<small>停留 ${row.stay} 分钟</small>` : row.record && row.role ? `<small>${esc(row.role)}</small>` : ""}
                ${row.appointment || row.visitNote ? `<small>${esc(row.appointment || row.visitNote)}</small>` : ""}
                ${row.warning ? `<small class="map-language-row-warning">${esc(row.warning)}</small>` : ""}
              </span></li>`).join("")}</ol>
            ${options.days > 1 && stats ? `<p class="map-language-day-travel">${esc(stats)}</p>` : ""}
            ${options.overnight ? `<p>希望 ${esc(Trip.clock(timeline.target))} 结束</p>` : ""}
            ${timeline.over > 0 ? `<p>超过希望结束时间约 ${timeline.over} 分钟</p>` : ""}
          </details>`;
        }).join("")}</div>
        <footer class="map-language-confirm">
          ${partial ? '<button type="button" class="text-link" data-language-schedule-retry>重试路线</button>' : ""}
          <button type="button" class="button small solid" data-language-adopt>${options.days === 1 ? "加入行程" : "保存到分日行程"} ${icon("right")}</button>
        </footer>`;
      $("[data-language-schedule-back]", schedule).onclick = () => {
        say("");
        show(results, "h3");
      };
      const retryRoute = $("[data-language-schedule-retry]", schedule);
      if (retryRoute) retryRoute.onclick = () => {
        show(results, "h3");
        void finishRoute({ compare: false, save: false });
      };
      $("[data-language-adopt]", schedule).onclick = () => {
        if (addDays(outline.groups, options).added) {
          show(results);
        } else {
          stopSearch();
          show(results, "h3");
          lookup(settings(), true, true);
        }
      };
      show(schedule, "h3");
      const panels = Array.from(schedule.querySelectorAll("details"));
      previewDays?.({ city: options.city, days, select(index) {
        const panel = panels[index];
        panel.open = true;
        panel.querySelector("summary").focus({ preventScroll: true });
        panel.scrollIntoView({ block: "nearest" });
      } });
    }

    async function finishRoute({ compare, save }) {
      const draft = settings();
      if (choosingCenter(draft)) {
        if (!chosen(groups[0])) return;
        stopSearch();
        return lookup(nearbyDraft(draft, groups[0]));
      }
      if (!validateSettings(draft)) return;
      stopSearch();
      if (datesChanged(draft)) return lookup(draft, true);
      if (groups.some(unresolved)) return;
      const { stops, lodging, origin, routeStops } = decidedStops();
      if (!stops.length || draft.returnToStart && !origin) return;
      const options = { ...draft, lodging, origin };
      if (compare) return arrange(stops, options);
      if (roadPreview(options, routeStops, lodging) && !save) {
        if (routeStops.length !== 2) return;
        const controller = routePreview = pending = new AbortController();
        setBusy(true, "正在查路线");
        try {
          await readRoute(routeStops, options, controller.signal, true);
        } finally {
          if (pending === controller) {
            pending = null;
            meter.hidden = true;
            say("");
            setBusy(false);
          }
        }
        return;
      }
      if (options.days <= 1 && (!options.returnToStart || save)) {
        if (!add(stops, options).added) say("地点已收藏，可调整日期后加入行程");
        return;
      }
      const controller = new AbortController();
      pending = controller;
      setBusy(true, "正在比较分日安排");
      try {
        const outline = await prepareDays(stops, options, controller.signal, (value, message) => {
          if (pending !== controller) return;
          say(message, true);
          return progress.set(value);
        });
        if (pending !== controller) return;
        if (!outline) {
          say(options.keepOrder ? "选中的顺序与活动日期有冲突，可在微调行程里关闭按输入顺序。"
            : "这些地点暂时无法排进所选日期，可调整日期或天数。");
          return;
        }
        pending = null;
        meter.hidden = true;
        say("");
        setBusy(false);
        showSchedule(outline, options);
      } catch (error) {
        if (pending === controller) say(error.message || "分日路线暂未排好，可以重试");
      } finally {
        if (pending === controller) {
          pending = null;
          meter.hidden = true;
          setBusy(false);
        }
      }
    }

    results.addEventListener("click", async (event) => {
      const button = event.target.closest("button");
      if (!button || !plan) return;
      if (pending) return;
      const row = button.closest("[data-language-result]");
      const index = row ? Number(row.dataset.languageResult) : undefined;
      if (button.hasAttribute("data-language-nearby-back")) {
        stopSearch();
        const { category, center } = plan.nearby;
        plan = { ...settings(), intent: "route", targets: [center.name], nearby: { category } };
        groups = [center];
        return renderChoices();
      }
      if (button.hasAttribute("data-language-edit")) return editKeywords(index);
      if (button.matches("[data-language-add], [data-language-arrange], [data-language-save-route], [data-language-retry-route]"))
        return finishRoute({ compare: button.hasAttribute("data-language-arrange"), save: button.hasAttribute("data-language-save-route") });
      if (!row) return;
      const group = groups[index];
      if (button.hasAttribute("data-route-place")) {
        const choice = $("select[data-language-choice]", row);
        if (!choice || choice.disabled) return;
        choice.value = button.dataset.routePlace;
        choice.dispatchEvent(new Event("change", { bubbles: true }));
        const details = button.closest("details");
        details.open = false;
        $("summary", details).focus({ preventScroll: true });
        return;
      }
      if (button.hasAttribute("data-language-retry")) return refreshPlace(row, index, button);
      if (button.hasAttribute("data-language-search-nearby")) {
        const origin = chosen(group);
        if (origin) return refreshPlace(row, index, button, { origin, refresh: false });
        return;
      }
      if (button.hasAttribute("data-language-change-center")) {
        retries.get(index)?.abort();
        retries.delete(index);
        stopLocating();
        const { from, category, centers } = group.nearby;
        groups[index] = { name: group.name, records: centers, nearby: { from, category, centers }, choice: "" };
        redrawChoice(row, index);
        say("");
        $("[data-language-choice]", row).focus({ preventScroll: true });
        return;
      }
      if (button.hasAttribute("data-language-skip")) {
        retries.get(index)?.abort();
        retries.delete(index);
        say("");
        group.choice = group.choice === skip ? "" : skip;
        redrawChoice(row, index);
        $("[data-language-skip]", row).focus({ preventScroll: true });
        return;
      }
      if (!button.hasAttribute("data-language-locate")) return;
      const record = chosen(group);
      if (!record) return;
      say("正在定位…", true);
      const found = await markLocation(record);
      if (found === undefined) return;
      say(found ? "地图上已标出这处地点" : "这个地点暂时无法定位");
      if (found) for (const item of results.querySelectorAll("[data-language-locate]"))
        item.setAttribute("aria-pressed", String(item === button));
    });

    return {
      focus() { (stage === form ? input : $("h3", stage))?.focus({ preventScroll: true }); },
      useDraft(draft) {
        stopSearch();
        const details = [draft.city, draft.date, draft.days > 1 ? `${draft.days} 天` : "", draft.targets.join("、"), Trip.modes[draft.mode]];
        input.value = details.filter(Boolean).join("，");
        syncExamples();
        begin(draft, context());
      },
      useSearch(text) {
        if (!text) { this.focus(); return; }
        editDescription();
        input.value = text;
        syncExamples();
      },
      editDescription,
      cancel: stopSearch,
      dispose() {
        stageMotion?.cancel();
        stopSearch();
      },
    };
  }

  window.RoamMapLanguagePanel = { mount };
})();
