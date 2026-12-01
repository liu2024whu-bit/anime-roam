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

  function mount(root, { context, find, locate, add, prepareDays, addDays, arrange }) {
    root.innerHTML = `
      <form class="map-language-input">
        <label for="map-language-text">想去哪儿，或想问点什么？</label>
        <textarea id="map-language-text" rows="4" maxlength="640" required placeholder="可以查近期活动，也可以写下城市、地点和想玩几天"></textarea>
        <div class="map-language-actions">
          <button type="submit" class="button small solid">问地图助手 ${icon("right")}</button>
          <div class="map-language-prompts" role="group" aria-label="输入快捷提示">
            <button type="button" data-language-prompt="events">查活动</button>
            <button type="button" data-language-prompt="trip">排行程</button>
          </div>
        </div>
      </form>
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
    const prompts = $(".map-language-prompts", form);
    const review = $(".map-language-review", root), answerView = $(".map-language-answer", root);
    const results = $(".map-language-results", root), schedule = $(".map-language-schedule", root);
    const feedback = $(".map-language-feedback", root);
    const status = $("p", feedback), meter = $(".map-journey-meter", feedback);
    const progress = A.progressMeter($("progress", meter), $("span", meter));
    let stage = form, stageMotion, pending, locating;
    let plan, keywordPlan, answer, groups = [];
    const retries = new Map();
    form.append(feedback);

    function show(element, focus = "") {
      const changed = stage !== element;
      stage = element;
      for (const section of [form, review, results, answerView, schedule]) section.hidden = section !== stage;
      const actions = element === results && $("[data-language-confirm]", results);
      if (actions) actions.prepend(feedback);
      else element.append(feedback);
      const scroller = root.closest(".map-trip-content");
      if (scroller) scroller.scrollTop = 0;
      if (focus) $(focus, element)?.focus({ preventScroll: true });
      if (changed) {
        stageMotion?.cancel();
        stageMotion = window.RoamPageMotion?.reveal(element, { scope: "panel", distance: 8, duration: 235 });
      }
    }

    function say(message, busy = false) {
      status.textContent = message;
      status.hidden = !message;
      status.toggleAttribute("data-searching", busy);
    }

    function syncPrompts() { prompts.hidden = Boolean(input.value.trim()); }

    function stopRetries() {
      for (const controller of retries.values()) controller.abort();
      retries.clear();
    }

    function stopSearch() {
      pending?.abort();
      locating?.abort();
      stopRetries();
      pending = locating = null;
      meter.hidden = true;
      progress.reset();
      say("");
      setBusy(false);
    }

    function editDescription() {
      stopSearch();
      syncPrompts();
      show(form, "textarea");
    }

    function setBusy(busy, message = "") {
      if (busy) stage.setAttribute("aria-busy", "true");
      else stage.removeAttribute("aria-busy");
      for (const submit of stage.querySelectorAll('button[type="submit"], [data-language-search]')) submit.disabled = busy;
      if (stage === results) {
        for (const field of results.querySelectorAll("input, select, [data-language-skip], [data-language-retry]"))
          field.disabled = busy;
        for (const button of results.querySelectorAll("[data-language-locate]")) {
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
      syncPrompts();
    });
    form.addEventListener("click", (event) => {
      const prompt = event.target.closest("[data-language-prompt]")?.dataset.languagePrompt;
      if (!prompt || input.value.trim()) return;
      const { city } = context();
      const currentCity = city && city !== "all" ? city : "";
      input.value = prompt === "events" ? (currentCity || "上海市") + "近期有什么活动？"
        : (currentCity ? currentCity + "，" : "") + "安排两天，想去";
      input.focus();
      syncPrompts();
    });

    function begin(parsed, scope) {
      if (!parsed.city || parsed.city === "all") return say("请写明城市名，或先在地图筛选中选一座城市");
      const sameDay = scope.activeDay?.city === parsed.city && (!parsed.date || parsed.date === scope.activeDay.date)
        ? scope.activeDay : null;
      const departure = parsed.departure || sameDay?.departure || Trip.dayDefaults.departure;
      const targetEnd = parsed.targetEnd || sameDay?.targetEnd || Trip.dayDefaults.targetEnd;
      if (departure >= targetEnd) return say("每天结束时间要晚于出发时间，请补充或调整时间。");
      groups = [];
      lookup({
        ...parsed,
        date: parsed.date || sameDay?.date || scope.today,
        days: parsed.days || 1,
        departure,
        targetEnd,
        keepOrder: parsed.keepOrder ?? parsed.intent === "route",
      });
    }

    function showAnswer(value) {
      answer = value;
      answerView.innerHTML = `
        <header class="map-assist-heading"><div><h3 tabindex="-1">${esc(answer.title)}</h3></div>
          <button type="button" class="text-link" data-language-description>继续提问</button></header>
        <p>${esc(answer.message)}</p>
        ${answer.links?.length ? `<ul>${answer.links.map(({ title, href, detail }) => `<li>
          <a href="${esc(href)}">${esc(title)}</a>${detail ? `<small>${esc(detail)}</small>` : ""}</li>`).join("")}</ul>` : ""}
        <div class="map-language-answer-actions">
          ${(answer.searches || []).map(({ name, label }, index) => `<button type="button" class="button small outline"
            data-language-search="${index}">查找${esc(label || name)} ${icon("right")}</button>`).join("")}
          ${answer.action ? `<a class="text-link" href="${esc(answer.action.href)}">${esc(answer.action.title)} ${icon("right")}</a>` : ""}
        </div>`;
      show(answerView, "h3");
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (pending) return;
      stopSearch();
      const scope = context();
      const parsed = Language.parse(input.value, scope);
      if (parsed.intent === "route") return begin(parsed, scope);
      const response = Language.answer(input.value, scope);
      if (response) return showAnswer(response);
      if (parsed.error) return say(parsed.error);
      begin(parsed, scope);
    });
    answerView.addEventListener("click", (event) => {
      if (event.target.closest("[data-language-description]")) return editDescription();
      const selected = event.target.closest("[data-language-search]");
      const search = selected && answer.searches?.[Number(selected.dataset.languageSearch)];
      if (search && !pending)
        begin({ city: search.city, mode: "walk", date: search.date, venueInfo: search.venueInfo, targets: [search.name] }, context());
    });

    const chosen = (group) => group.records.find(({ id }) => String(id) === group.choice);
    const chosenStops = () => [...new Map(groups.map(chosen).filter(Boolean).map((record) => [record.id, record])).values()];
    function initialChoice(group, draft, previous) {
      if (previous === skip || group.records.some(({ id }) => String(id) === previous)) return previous;
      const first = group.records[0];
      return first && previous === undefined && !Language.needsPlaceChoice(first, group.name, draft.intent, group.records)
        ? String(first.id) : "";
    }

    async function lookup(draft, keepChoices = false, activityChanged = false) {
      if (pending) return;
      const previous = new Map(keepChoices ? groups.map(({ name, choice }) => [name, choice]) : []);
      const controller = new AbortController();
      pending = controller;
      setBusy(true, activityChanged ? "活动信息有变动，正在重新核对停靠点" : "正在查找地点");
      let complete = 0;
      try {
        const matches = [];
        for (let i = 0; i < draft.targets.length && !controller.signal.aborted; i += 4) {
          const batch = await Promise.all(draft.targets.slice(i, i + 4).map(async (name) => {
            try { return { name, records: await find(name, draft, controller.signal) }; }
            catch { return { name, records: [], failed: true }; }
            finally {
              if (pending === controller && !controller.signal.aborted)
                progress.set(++complete / draft.targets.length * 94);
            }
          }));
          matches.push(...batch);
        }
        if (pending !== controller) return;
        await progress.set(100);
        if (pending !== controller) return;
        plan = draft;
        groups = matches.map((group) => ({ ...group, choice: initialChoice(group, draft, previous.get(group.name)) }));
        say("");
        pending = null;
        setBusy(false);
        renderChoices();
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
      const modes = Object.entries(Trip.modes).map(([key, label]) =>
        `<option value="${key}"${plan.mode === key ? " selected" : ""}>${label}</option>`).join("");
      const days = Array.from({ length: 7 }, (_, index) => {
        const count = index + 1;
        return `<option value="${count}"${plan.days === count ? " selected" : ""}>${count} 天</option>`;
      }).join("");
      return `<details class="map-language-options" data-language-settings>
        <summary>微调行程 ${icon("right")}</summary>
        <div class="map-language-meta">
          <label>日期<input type="date" id="map-language-date" value="${esc(plan.date)}" required></label>
          <label>出行<select id="map-language-mode">${modes}</select></label>
          ${groups.length > 1 ? `<label>天数<select id="map-language-days">${days}</select></label>` : ""}
        </div>
        <div class="map-language-meta">
          <label>出发<input type="time" id="map-language-departure" value="${esc(plan.departure)}" required></label>
          <label>希望结束<input type="time" id="map-language-end" value="${esc(plan.targetEnd)}" required></label>
        </div>
        ${groups.length > 1 ? `<label class="map-language-lodging">住宿<select id="map-language-lodging"></select></label>
          <label class="map-language-order" hidden><input type="checkbox" id="map-language-keep-order"${plan.keepOrder ? " checked" : ""}>按输入顺序分天</label>` : ""}
        <div class="map-language-adjust-actions">
          <button type="button" class="text-link" data-language-edit>修改地点关键词</button>
          <button type="button" class="text-link" data-language-arrange hidden>比较顺路方案 ${icon("right")}</button>
        </div>
      </details>`;
    }

    function settings() {
      const lodging = $("#map-language-lodging", results);
      return {
        ...plan,
        date: $("#map-language-date", results).value,
        mode: $("#map-language-mode", results).value,
        days: Number($("#map-language-days", results)?.value || plan.days),
        departure: $("#map-language-departure", results).value,
        targetEnd: $("#map-language-end", results).value,
        keepOrder: $("#map-language-keep-order", results)?.checked ?? plan.keepOrder,
        lodgingId: lodging?.hasAttribute("data-manual") ? lodging.value : plan.lodgingId,
      };
    }
    const datesChanged = (draft) => draft.date !== plan.date || draft.days !== plan.days;

    function validateSettings(draft) {
      if (!validDate(draft.date) || !Trip.time(draft.departure) || !Trip.time(draft.targetEnd) || draft.targetEnd <= draft.departure) {
        $("[data-language-settings]", results).open = true;
        const field = !validDate(draft.date) ? "#map-language-date"
          : !Trip.time(draft.departure) ? "#map-language-departure" : "#map-language-end";
        $(field, results).focus();
        say(field === "#map-language-date" ? "请选择有效日期" : "请核对出发时间和结束时间");
        return false;
      }
      return true;
    }

    function syncLodging() {
      const field = $("#map-language-lodging", results);
      if (!field) return;
      const value = field.hasAttribute("data-manual") ? field.value : plan.lodgingId ??
        groups.find(({ name }) => name === plan.lodging)?.choice;
      field.replaceChildren(new Option("不另设住宿", ""),
        ...chosenStops().map((record) => new Option(titleOf(record), String(record.id))));
      field.value = [...field.options].some((option) => option.value === value) ? value : "";
    }

    function decidedStops() {
      const stops = chosenStops();
      const lodgingId = $("#map-language-lodging", results)?.value;
      const lodging = stops.find(({ id }) => String(id) === lodgingId);
      return { stops: stops.filter((stop) => stop !== lodging), lodging };
    }

    function syncActions() {
      const footer = $("[data-language-confirm]", results);
      if (!footer) return;
      const draft = settings(), refresh = datesChanged(draft), busy = Boolean(pending);
      const remaining = groups.filter(({ choice }) => !choice).length;
      const { stops, lodging } = decidedStops();
      const addButton = $("[data-language-add]", footer);
      const allMissing = groups.every(({ records }) => !records.length);
      $("[data-language-scope]", results).textContent =
        [plan.city, draft.date || "日期待确认", Trip.modes[draft.mode], draft.days > 1 ? draft.days + " 天" : ""].filter(Boolean).join(" · ");
      $(".map-language-order", results)?.toggleAttribute("hidden", draft.days <= 1);
      const compare = $("[data-language-arrange]", results);
      compare.hidden = refresh || remaining > 0 || draft.days > 1 || Boolean(lodging) ||
        stops.length < 2 || stops.length > 6 || stops.some((stop) => stop.country !== "中国" || stop.local);
      compare.disabled = busy;
      const emptyMessage = groups.some(({ failed }) => failed) ? "地点查询暂未完成" : "暂未找到地点";
      $("output", footer).textContent = refresh ? "日期或天数有变动" : allMissing ? emptyMessage
        : remaining ? `${remaining} 处待确认` : !stops.length ? "请选择至少一站"
          : `已选 ${stops.length} 站${lodging ? " · 含住宿往返" : ""}`;
      addButton.textContent = refresh ? "更新地点" : draft.days > 1 ? "预览分日安排"
        : stops.length > 1 || lodging ? "生成路线" : "加入行程";
      addButton.hidden = allMissing && !refresh;
      addButton.disabled = busy || (!refresh && (remaining > 0 || !stops.length));
      const correct = $("[data-language-edit]", footer);
      correct.hidden = !addButton.hidden;
      correct.disabled = busy;
      $(".map-language-adjust-actions [data-language-edit]", results).hidden = addButton.hidden;
    }

    function choiceRow(group, index) {
      const { name, records, failed, choice } = group;
      const number = `<span class="map-assist-number" aria-hidden="true">${index + 1}</span>`;
      if (!records.length) return number + `<div class="map-language-unmatched"><strong>${esc(name)}</strong>
        <span>${choice === skip ? "已跳过" : failed ? "地点查询暂未完成" : "暂未匹配到公开地点"}</span>
        <div class="map-language-unmatched-actions">
          ${failed && choice !== skip ? `<button type="button" class="text-link" data-language-retry aria-label="重试查询${esc(name)}">重试</button>` : ""}
          <button type="button" class="text-link" data-language-skip aria-label="${choice === skip ? "恢复" : "跳过"}${esc(name)}">${choice === skip ? "恢复" : "跳过"}</button>
        </div></div>`;
      const titles = records.map(titleOf);
      return number + `<details class="map-language-match"${choice ? "" : " open"}>
        <summary><span><strong data-language-place-title></strong><small data-language-evidence></small></span>
          ${icon("right")}</summary>
        <label class="sr-only" for="language-choice-${index}">为${esc(name)}选地点</label>
        <select id="language-choice-${index}" data-language-choice>
          <option value="">请选择地点</option>
          ${records.map((record, i) => {
            const label = titles[i];
            const sameName = titles.indexOf(label) !== titles.lastIndexOf(label);
            return `<option value="${esc(record.id)}"${String(record.id) === choice ? " selected" : ""}>${esc(sameName && record.address ? label + " · " + record.address : label)}</option>`;
          }).join("")}
          <option value="${skip}"${choice === skip ? " selected" : ""}>跳过这一处</option>
        </select></details>
        <button type="button" class="text-link" data-language-locate aria-pressed="false" aria-label="在地图定位 ${esc(name)}">${icon("map")}<span>定位</span></button>
        ${plan.venueInfo ? `<a class="text-link map-language-source-link" data-language-source target="_blank" rel="noopener noreferrer" hidden>查看地点信息 ${icon("external")}</a>` : ""}`;
    }

    function syncRow(row, group) {
      const record = chosen(group), name = $("[data-language-place-title]", row);
      row.toggleAttribute("data-language-unresolved", !group.choice);
      if (!name) return;
      name.textContent = record ? titleOf(record) : group.name;
      const source = record?.sourceName || (record?.place ? "百度地图" : "活动目录");
      $("[data-language-evidence]", row).textContent = record ?
        [...new Set([record.place ? record.address : record.venue, source].filter(Boolean))].join(" · ")
        : group.choice === skip ? "已跳过" : "请选择要去的位置";
      const button = $("[data-language-locate]", row);
      button.disabled = !record;
      button.setAttribute("aria-pressed", "false");
      const link = $("[data-language-source]", row);
      if (link) {
        const href = record && A.safeURL(record.source);
        link.hidden = !href;
        if (href) link.href = href;
        else link.removeAttribute("href");
      }
    }

    function renderChoices() {
      results.innerHTML = `
        <header class="map-assist-heading"><div><h3 tabindex="-1">${groups.length > 1 ? "确认停靠点" : "地点搜索结果"}</h3>
          <p data-language-scope></p></div>
          <button type="button" class="text-link" data-language-description>修改描述</button>
        </header>
        <ol class="map-language-choices">${groups.map((group, index) => `<li class="map-language-result" data-language-result="${index}">${choiceRow(group, index)}</li>`).join("")}</ol>
        ${settingsFields()}
        <footer class="map-language-confirm" data-language-confirm>
          <output></output>
          <button type="button" class="button small solid" data-language-add>生成路线</button>
          <button type="button" class="button small outline" data-language-edit hidden>修改地点关键词</button>
        </footer>`;
      [...results.querySelectorAll("[data-language-result]")].forEach((row, index) => syncRow(row, groups[index]));
      syncLodging();
      syncActions();
      if (groups.length === 1 && !groups[0].failed && !groups[0].records.length) say("换个名称或补充场馆分店，再试一次");
      show(results, "h3");
    }

    function editKeywords() {
      keywordPlan = settings();
      if (!validateSettings(keywordPlan)) return;
      stopSearch();
      review.innerHTML = `<header class="map-assist-heading"><div><h3 tabindex="-1">修改地点关键词</h3><p>${esc(plan.city)}</p></div>
        <button type="button" class="text-link" data-language-review-back>回到停靠点</button></header>
        <ol class="map-language-targets">${plan.targets.map((name, index) => `<li class="map-language-target">
          <span>${index + 1}</span><input type="text" value="${esc(name)}" maxlength="80" aria-label="地点 ${index + 1}" required></li>`).join("")}</ol>
        <button type="submit" class="button small solid">重新查找 ${icon("right")}</button>`;
      show(review, "h3");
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
      lookup({ ...keywordPlan, lodging: names[lodgingIndex], targets: [...new Set(names)] }, true);
    });

    async function retryPlace(row, index, button) {
      if (retries.has(index)) return;
      const controller = new AbortController(), before = groups[index];
      retries.set(index, controller);
      button.disabled = true;
      say("正在重新查找" + before.name, true);
      try {
        const group = { name: before.name, records: await find(before.name, plan, controller.signal) };
        if (controller.signal.aborted || groups[index] !== before) return;
        group.choice = initialChoice(group, plan);
        groups[index] = group;
        const focus = document.activeElement === button || document.activeElement === document.body;
        row.innerHTML = choiceRow(group, index);
        syncRow(row, group);
        syncLodging();
        syncActions();
        say(group.records.length ? "" : "这个关键词暂未查到，可换个名称");
        if (focus) ($("summary", row) || $("[data-language-skip]", row))?.focus({ preventScroll: true });
      } catch {
        if (!controller.signal.aborted) say("查找暂未完成，可以重试");
      } finally {
        if (retries.get(index) === controller) retries.delete(index);
        button.disabled = false;
      }
    }

    results.addEventListener("change", (event) => {
      const field = event.target, row = field.closest("[data-language-result]");
      if (pending) return;
      if (row && field.hasAttribute("data-language-choice")) {
        locating?.abort();
        const group = groups[Number(row.dataset.languageResult)];
        group.choice = field.value;
        syncRow(row, group);
        syncLodging();
      } else if (!field.closest("[data-language-settings]")) return;
      if (field.id === "map-language-lodging") field.setAttribute("data-manual", "");
      say("");
      syncActions();
    });

    function showSchedule(outline, options) {
      const dayLabel = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short", timeZone: "UTC" });
      const dateRange = options.date + " 至 " + Trip.dateAfter(options.date, options.days - 1);
      const partial = outline.groups.some(({ missingTravel }) => missingTravel);
      schedule.innerHTML = `
        <header class="map-assist-heading"><div><h3 tabindex="-1">分日草案</h3>
          <p>${esc(options.city)} · ${esc(Trip.modes[options.mode])}<br>${esc(dateRange)}</p></div>
          <button type="button" class="text-link" data-language-schedule-back>回到停靠点</button>
        </header>
        ${partial ? '<p class="map-language-schedule-note">部分路段暂未取得交通用时。标为待确认的时间可在保存后重试。</p>' : ""}
        <div class="map-language-day-list">${outline.groups.map(({ date, stops, timeline }, index) => `
          <details class="map-language-day"${index === 0 ? " open" : ""}>
            <summary><time datetime="${esc(date)}">${esc(dayLabel.format(new Date(date + "T00:00:00Z")))}</time>
              <span>${stops.length} 站</span>${icon("right")}</summary>
            <ol>${timeline.rows.map((row) => `<li>
              <small>${esc(Trip.clock(row.time))}</small>
              <span>${esc(row.record ? titleOf(row.record) : row.role)}
                ${row.record && row.role ? `<small>${esc(row.role)}</small>` : ""}
                ${row.warning ? `<small class="map-language-row-warning">${esc(row.warning)}</small>` : ""}
              </span></li>`).join("")}</ol>
            ${timeline.over > 0 ? `<p>超过希望结束时间约 ${timeline.over} 分钟</p>` : ""}
          </details>`).join("")}</div>
        <footer class="map-language-confirm">
          <span>${outline.groups.length} 天有安排</span>
          <button type="button" class="button small solid" data-language-adopt>保存到分日行程 ${icon("right")}</button>
        </footer>`;
      $("[data-language-schedule-back]", schedule).onclick = () => {
        say("");
        show(results, "h3");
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
    }

    async function finishRoute(compare) {
      const draft = settings();
      if (!validateSettings(draft)) return;
      stopSearch();
      if (datesChanged(draft)) return lookup(draft, true);
      if (groups.some(({ choice }) => !choice)) return;
      const { stops, lodging } = decidedStops();
      if (!stops.length) return;
      const options = { ...draft, lodging };
      if (compare) return arrange(stops, options);
      if (options.days <= 1) {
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
      if (button.hasAttribute("data-language-description")) return editDescription();
      if (pending) return;
      if (button.hasAttribute("data-language-edit")) return editKeywords();
      if (button.hasAttribute("data-language-add") || button.hasAttribute("data-language-arrange"))
        return finishRoute(button.hasAttribute("data-language-arrange"));
      const row = button.closest("[data-language-result]");
      if (!row) return;
      const index = Number(row.dataset.languageResult), group = groups[index];
      if (button.hasAttribute("data-language-retry")) return retryPlace(row, index, button);
      if (button.hasAttribute("data-language-skip")) {
        retries.get(index)?.abort();
        retries.delete(index);
        say("");
        group.choice = group.choice === skip ? "" : skip;
        row.innerHTML = choiceRow(group, index);
        syncRow(row, group);
        syncActions();
        $("[data-language-skip]", row).focus({ preventScroll: true });
        return;
      }
      if (!button.hasAttribute("data-language-locate")) return;
      const record = chosen(group);
      if (!record) return;
      locating?.abort();
      const controller = new AbortController();
      locating = controller;
      say("正在定位…", true);
      const found = await locate(record, controller.signal).catch(() => false);
      if (locating !== controller || controller.signal.aborted) return;
      locating = null;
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
        syncPrompts();
        begin(draft, context());
      },
      useSearch(text) {
        if (!text) { this.focus(); return; }
        editDescription();
        input.value = text;
        syncPrompts();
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
