/* The GeoAI text desk previews public place extraction before geographic lookup. */
(() => {
  "use strict";
  const A = window.Roam;
  const { $, $$ } = A;
  const Language = window.RoamMapLanguage;
  const Trip = window.RoamMapTripModel;
  const examples = [
    "武汉市先去湖北省博物馆，再到江汉路步行街，公交地铁",
    "上海市安排两天，去上海图书馆、上海博物馆、上海自然博物馆，公交地铁",
    "杭州这周有什么活动？",
  ];
  const initialCities = ["北京市", "上海市", "武汉市", "杭州市", "成都市", "广州市", "深圳市", "南京市", "重庆市", "西安市", "长沙市", "苏州市"];

  function mount(root) {
    const form = $("#geo-text-form", root), input = $("#geo-text", root);
    const message = $("#geo-text-status", root), summary = $("#geo-draft-meta", root);
    const stops = $("#geo-draft-stops", root), empty = $("#geo-draft-empty", root);
    const handoff = $("#geo-open-map", root);
    const options = $("#geo-route-options", root);
    const date = $("#geo-route-date", root), mode = $("#geo-route-mode", root);
    const days = $("#geo-route-days", root), departure = $("#geo-route-departure", root);
    const end = $("#geo-route-end", root), order = $("#geo-route-order", root);
    const overnight = $("#geo-route-overnight", root);
    const warning = $("#geo-route-warning", root);
    const draftHeading = $("#geo-draft-heading", root);
    const draftPanel = $("#geo-draft", root);
    const replyBody = document.createElement("div");
    replyBody.className = "geo-reply";
    replyBody.hidden = true;
    $(".geo-draft-header", draftPanel).after(replyBody);
    const choices = new Set();
    let draft, activityRead, cities = initialCities, events = A.D.events, submission = 0;
    const bridge = window.RoamGeoDraft;
    mode.replaceChildren(...Object.entries(Trip.modes).map(([key, name]) => new Option(name, key)));
    days.replaceChildren(...Array.from({ length: 7 }, (_, index) => new Option((index + 1) + " 天", index + 1)));

    window.RoamMapCitySearch.loadNames().then((directory) => {
      cities = [...new Set([...directory, ...initialCities])];
    }).catch(() => {});

    function say(value, pending = false) {
      message.toggleAttribute("data-pending", pending);
      message.textContent = value;
      message.hidden = !value;
    }

    function reset() {
      submission++;
      activityRead?.abort();
      activityRead = null;
      draft = null;
      choices.clear();
      stops.replaceChildren();
      replyBody.replaceChildren();
      replyBody.hidden = true;
      draftHeading.textContent = "试试这样问";
      summary.hidden = true;
      handoff.hidden = true;
      options.hidden = true;
      warning.hidden = true;
      empty.hidden = false;
      say("");
      if (history.state?.roamGeoPreview) {
        const { roamGeoPreview, ...state } = history.state;
        history.replaceState(state, "");
      }
    }

    function syncHandoff() {
      const invalidTime = !Trip.validHours(draft.departure, draft.targetEnd, draft.overnight);
      const start = draft.returnToStart ? draft.targets[0] : "";
      days.disabled = order.disabled = choices.size < 2;
      const selected = draft.targets.filter(name => choices.has(name));
      for (const row of stops.children) {
        const index = selected.indexOf(row.dataset.stop);
        const move = row.querySelector(".geo-stop-order");
        move.hidden = index < 0 || selected.length < 2;
        move.firstElementChild.disabled = index <= 0 || selected[index - 1] === start;
        move.lastElementChild.disabled = index < 0 || index === selected.length - 1 || row.dataset.stop === start;
      }
      const routeWarning = invalidTime
        ? "请核对出发和结束时间。如果跨过零点，勾选「次日结束」。"
        : start && !choices.has(start) ? `请勾回「${start}」，它是这趟往返的起点。`
        : start && selected.length < 2 ? "请再选一处要去的地点，才能查往返路线。" : "";
      handoff.disabled = choices.size === 0 || Boolean(routeWarning);
      handoff.textContent = choices.size ? `在地图核对 ${choices.size} 处地点` : "在地图核对地点";
      warning.textContent = routeWarning;
      warning.hidden = !routeWarning;
      for (const field of [departure, end]) field.setAttribute("aria-invalid", String(invalidTime));
      say("");
      syncSummary();
    }

    function syncSummary() {
      const date = window.RoamCalendarModel.rangeText(draft.date, draft.date, { year: true });
      const returnLabel = draft.returnToStart === "daily" && draft.days > 1 ? "每天回到起点" : draft.returnToStart ? "往返" : "";
      summary.textContent = [draft.city, date, choices.size > 1 && draft.days > 1 ? `${draft.days} 天` : "",
        Trip.modes[draft.mode], returnLabel].filter(Boolean).join(" · ");
    }

    function display(parsed, checked = parsed.targets) {
      draftHeading.textContent = "地点清单";
      draft = { ...parsed, ...Trip.requestHours(parsed) };
      date.value = parsed.date || "";
      mode.value = parsed.mode;
      days.value = parsed.days || 1;
      departure.value = draft.departure;
      end.value = draft.targetEnd;
      overnight.checked = draft.overnight === true;
      order.value = (parsed.keepOrder ?? parsed.intent === "route") ? "keep" : "optimize";
      draft.keepOrder = order.value === "keep";
      options.open = draft.overnight || !Trip.validHours(draft.departure, draft.targetEnd, draft.overnight);
      options.hidden = false;
      summary.hidden = false;
      empty.hidden = true;
      handoff.hidden = false;
      for (const [position, name] of draft.targets.entries()) {
        const row = document.createElement("li");
        row.dataset.stop = name;
        const label = document.createElement("label");
        const marker = document.createElement("span");
        marker.className = "geo-stop-number";
        marker.setAttribute("aria-hidden", "true");
        marker.textContent = String(position + 1);
        const nameLabel = document.createElement("span");
        nameLabel.textContent = parsed.returnToStart && position === 0 ? name + "（起点）" : name;
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = checked.includes(name);
        if (checkbox.checked) choices.add(name);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) choices.add(name); else choices.delete(name);
          syncHandoff();
        });
        label.append(marker, nameLabel, checkbox);
        const move = document.createElement("div");
        move.className = "geo-stop-order";
        for (const step of [-1, 1]) {
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.move = String(step);
          button.textContent = step < 0 ? "↑" : "↓";
          button.setAttribute("aria-label", name + (step < 0 ? "提前一站" : "推后一站"));
          move.append(button);
        }
        row.append(label, move);
        stops.append(row);
      }
      syncHandoff();
      window.RoamPageMotion.reveal(draftPanel, { scope: "panel", distance: 8, duration: 240 });
      window.RoamPageMotion.sequence(stops.children, { distance: 5, step: 26, limit: 5 });
    }

    stops.addEventListener("click", event => {
      const button = event.target.closest("button[data-move]");
      if (!button || button.disabled || !draft) return;
      const name = button.closest("li").dataset.stop;
      const selected = draft.targets.filter(stop => choices.has(stop));
      const next = selected[selected.indexOf(name) + Number(button.dataset.move)];
      if (!next) return;
      const from = draft.targets.indexOf(name), to = draft.targets.indexOf(next);
      if (draft.returnToStart && (from === 0 || to === 0)) return;
      [draft.targets[from], draft.targets[to]] = [draft.targets[to], draft.targets[from]];
      const rows = new Map(Array.from(stops.children, row => [row.dataset.stop, row]));
      for (const [index, stop] of draft.targets.entries()) {
        const row = rows.get(stop);
        row.querySelector(".geo-stop-number").textContent = String(index + 1);
        stops.append(row);
      }
      draft.keepOrder = true;
      order.value = "keep";
      syncHandoff();
      (button.disabled ? rows.get(name).querySelector("button:not(:disabled)") : button)?.focus({ preventScroll: true });
      say(name + "已移到所选地点的第 " + (selected.indexOf(next) + 1) + " 站");
    });

    function rememberPreview(preview) {
      const text = !preview.reply?.localMatch && input.value.length <= 80 && Language.publicQuery(input.value) ? input.value : "";
      history.replaceState({ ...history.state, roamGeoPreview: { ...preview, text } }, "");
    }

    function presentReply(reply, status = "") {
      draftHeading.textContent = reply.title;
      empty.hidden = true;
      replyBody.hidden = false;
      const body = document.createElement("p");
      body.textContent = reply.message;
      replyBody.append(body);
      for (const link of [...(reply.links || []), ...(reply.action ? [reply.action] : [])]) {
        if (!/^#\/(?:calendar|map|discover)(?:\?|$)/.test(link.href)) continue;
        const anchor = document.createElement("a");
        anchor.href = "../index.html" + link.href;
        anchor.setAttribute("data-nav-context", "");
        anchor.onclick = (event) => {
          if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          rememberPreview({ reply, status });
        };
        anchor.textContent = link.title;
        if (link.detail) {
          const detail = document.createElement("small");
          detail.textContent = link.detail;
          anchor.append(detail);
        }
        replyBody.append(anchor);
      }
      for (const place of reply.searches || []) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "查找" + (place.label || place.name);
        button.onclick = () => {
          reset();
          display({ city: place.city, targets: [place.name], date: place.date, mode: "walk",
            venueInfo: place.venueInfo, intent: "search" });
          draftHeading.focus({ preventScroll: true });
        };
        replyBody.append(button);
      }
      say(status);
      window.RoamPageMotion.reveal(replyBody, { scope: "panel", distance: 7, duration: 220 });
    }

    const context = () => ({ cities, events, today: A.today(), publicWorks: A.contentWorks });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      reset();
      const current = submission;
      const value = input.value;
      let result = Language.interpret(value, context());
      let status = "";
      if (Language.needsActivityRead(value, result)) {
        const controller = new AbortController();
        activityRead = controller;
        result = await Language.resolveActivities(value, result, {
          context, signal: controller.signal, onLoad: () => say("正在读取活动目录…", true),
          async load() {
            const snapshot = await A.loadActivitiesWithSchedules();
            if (!controller.signal.aborted) events = window.RoamEventCatalog.fromSnapshot(A.D.events, snapshot);
            return snapshot;
          },
        });
        if (current !== submission) return;
        activityRead = null;
        status = result.snapshot ? A.activityCoverageHint(result.snapshot) : "";
      }
      const { reply, request } = result;
      if (reply) presentReply(reply, status);
      else if (request.error) {
        say(request.error);
        input.focus({ preventScroll: true });
        return;
      } else display(request);
      draftHeading.focus({ preventScroll: true });
      if (matchMedia("(max-width: 700px)").matches && draftHeading.getBoundingClientRect().bottom > innerHeight - 70)
        draftHeading.scrollIntoView({ block: "start", behavior: A.motion.matches ? "instant" : "smooth" });
    });

    input.addEventListener("input", reset);
    function updateOptions() {
      if (!draft) return;
      draft.date = window.RoamCalendarModel.validDate(date.value) ? date.value : "";
      draft.mode = Trip.mode(mode.value);
      draft.days = Number(days.value) || 1;
      draft.departure = departure.value || Trip.dayDefaults.departure;
      draft.targetEnd = end.value || Trip.dayDefaults.targetEnd;
      draft.overnight = overnight.checked;
      departure.value = draft.departure;
      end.value = draft.targetEnd;
      draft.keepOrder = order.value === "keep";
      syncHandoff();
    }
    for (const field of [date, mode, days, departure, end, overnight, order]) field.onchange = updateOptions;
    $("button[type=submit]", form).disabled = false;
    for (const button of $$("[data-geo-example]", root)) {
      button.disabled = false;
      button.onclick = () => {
        input.value = examples[Number(button.dataset.geoExample)];
        form.requestSubmit();
      };
    }
    handoff.onclick = () => {
      if (!draft || handoff.disabled) return;
      const targets = draft.targets.filter((name) => choices.has(name));
      const ready = { ...draft, targets };
      if (targets.length === 1) ready.days = 1;
      const destination = bridge.stageMap(ready);
      if (!destination) {
        say("当前浏览器无法传递地点，可在地图助手直接输入公开地名。");
        return;
      }
      rememberPreview({ draft: bridge.clean(draft), targets, optionsOpen: options.open });
      window.RoamNavigation.go("../index.html" + destination, handoff);
    };
    const saved = history.state?.roamGeoPreview;
    const previous = bridge.clean(saved?.draft);
    const text = Language.publicQuery(saved?.text) ? saved.text : "";
    if (previous && Array.isArray(saved.targets)) {
      input.value = text || [previous.city, previous.date, previous.days > 1 ? `${previous.days} 天` : "",
        previous.targets.join("、"), Trip.modes[previous.mode],
        previous.returnToStart === "daily" ? "每天回到起点" : previous.returnToStart === "final" ? "最后回到起点" : ""].filter(Boolean).join("，");
      display(previous, saved.targets);
      if (saved.optionsOpen) options.open = true;
    } else if (saved?.reply) {
      input.value = text;
      presentReply(saved.reply, saved.status);
    }
    return true;
  }

  window.RoamGeoAI = { mount };
})();
