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
    const warning = $("#geo-route-warning", root);
    const choices = new Set();
    let draft, cities = initialCities, events = A.D.events;
    const bridge = window.RoamGeoDraft;
    mode.replaceChildren(...Object.entries(Trip.modes).map(([key, name]) => new Option(name, key)));
    days.replaceChildren(...Array.from({ length: 7 }, (_, index) => new Option((index + 1) + " 天", index + 1)));

    A.loadActivities().then((snapshot) => { events = window.RoamEventCatalog.fromSnapshot(A.D.events, snapshot); });
    window.RoamMapCitySearch.loadNames().then((directory) => {
      cities = [...new Set([...directory, ...initialCities])];
    }).catch(() => {});

    function say(value) {
      message.textContent = value;
      message.hidden = !value;
    }

    function reset() {
      draft = null;
      choices.clear();
      stops.replaceChildren();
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
      const invalidTime = draft.departure >= draft.targetEnd;
      days.disabled = order.disabled = choices.size < 2;
      handoff.disabled = choices.size === 0 || invalidTime;
      handoff.textContent = choices.size ? `在地图核对 ${choices.size} 处地点` : "在地图核对地点";
      warning.hidden = !invalidTime;
      for (const field of [departure, end]) field.setAttribute("aria-invalid", String(invalidTime));
      say(`找到 ${draft.targets.length} 处地点。`);
      syncSummary();
    }

    function syncSummary() {
      summary.textContent = [
        draft.city, draft.date, choices.size > 1 && draft.days > 1 ? `${draft.days} 天` : "", Trip.modes[draft.mode],
        draft.departure && (draft.departure + " 出发"), draft.targetEnd && ("约 " + draft.targetEnd + " 结束"),
      ].filter(Boolean).join(" · ");
    }

    function display(parsed, checked = parsed.targets) {
      draft = { ...parsed, departure: parsed.departure || Trip.dayDefaults.departure,
        targetEnd: parsed.targetEnd || Trip.dayDefaults.targetEnd };
      date.value = parsed.date || "";
      mode.value = parsed.mode;
      days.value = parsed.days || 1;
      departure.value = draft.departure;
      end.value = draft.targetEnd;
      order.value = (parsed.keepOrder ?? parsed.intent === "route") ? "keep" : "optimize";
      options.open = draft.departure >= draft.targetEnd;
      options.hidden = false;
      summary.hidden = false;
      empty.hidden = true;
      handoff.hidden = false;
      for (const [position, name] of draft.targets.entries()) {
        const row = document.createElement("li");
        const label = document.createElement("label");
        const marker = document.createElement("span");
        marker.className = "geo-stop-number";
        marker.setAttribute("aria-hidden", "true");
        marker.textContent = String(position + 1);
        const nameLabel = document.createElement("span");
        nameLabel.textContent = name;
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = checked.includes(name);
        if (checkbox.checked) choices.add(name);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) choices.add(name); else choices.delete(name);
          syncHandoff();
        });
        label.append(marker, nameLabel, checkbox);
        row.append(label);
        stops.append(row);
      }
      syncHandoff();
      window.RoamPageMotion.reveal($("#geo-draft", root), { scope: "panel", distance: 8, duration: 240 });
      window.RoamPageMotion.sequence(stops.children, { distance: 5, step: 26, limit: 5 });
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      reset();
      const parsed = Language.parse(input.value, { cities, events, today: A.today() });
      if (parsed.error) {
        say(parsed.error);
        input.focus({ preventScroll: true });
        return;
      }
      display(parsed);
      if (matchMedia("(max-width: 700px)").matches) {
        const heading = $("#geo-draft-heading", root);
        if (heading.getBoundingClientRect().bottom > innerHeight - 70) {
          heading.focus({ preventScroll: true });
          heading.scrollIntoView({ block: "start", behavior: A.motion.matches ? "instant" : "smooth" });
        }
      }
    });

    input.addEventListener("input", reset);
    function updateOptions() {
      if (!draft) return;
      draft.date = window.RoamCalendarModel.validDate(date.value) ? date.value : "";
      draft.mode = Trip.mode(mode.value);
      draft.days = Number(days.value) || 1;
      draft.departure = departure.value || Trip.dayDefaults.departure;
      draft.targetEnd = end.value || Trip.dayDefaults.targetEnd;
      departure.value = draft.departure;
      end.value = draft.targetEnd;
      draft.keepOrder = order.value === "keep";
      syncHandoff();
    }
    for (const field of [date, mode, days, departure, end, order]) field.onchange = updateOptions;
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
      if (!bridge.save(ready)) {
        say("当前浏览器无法传递地点，可在地图助手直接输入公开地名。");
        return;
      }
      history.replaceState({ ...history.state, roamGeoPreview: { draft: bridge.clean(draft), targets } }, "");
      const query = new URLSearchParams({ city: draft.city, trip: "1", assistant: "1", geo: "1" });
      window.RoamNavigation.go("../index.html#/map?" + query, handoff);
    };
    const saved = history.state?.roamGeoPreview;
    const previous = bridge.clean(saved?.draft);
    if (previous && Array.isArray(saved.targets)) {
      input.value = [previous.city, previous.date, previous.days > 1 ? `${previous.days} 天` : "",
        previous.targets.join("、"), Trip.modes[previous.mode]].filter(Boolean).join("，");
      display(previous, saved.targets);
    }
    return {
      openVenue({ city, venue, start }) {
        input.value = [city, start, "去" + venue].filter(Boolean).join("，");
        form.requestSubmit();
      },
    };
  }

  window.RoamGeoAI = { mount };
})();
