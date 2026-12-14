/* Read and edit the route days independently of the saved places collection. */
(() => {
  "use strict";
  const A = window.Roam;
  const Trip = window.RoamMapTripModel;
  const calendar = window.RoamCalendarModel;
  const { $, esc, icon } = A;
  const { validDate } = calendar;
  const placeId = (id) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(id);
  const cityName = (value) => typeof value === "string" && value !== "all" && value.length <= 40 ? value : "";
  const routeMode = Trip.mode;
  const title = (record) => record.title || record.venue;
  const visitMinutes = (value) => Trip.lengths.includes(value);
  const overviewValue = "@overview";
  const routeColors = ["#a3402c", "#126d60", "#625193", "#285e85", "#866016", "#9b4268"];
  const outsideSchedule = "这一天不在活动档期内";
  const shortDate = (date) => date.slice(5).replace("-", "/");
  const byDate = (left, right) => left.date.localeCompare(right.date);
  const nextDate = (date) => {
    const day = new Date(date + "T12:00:00Z");
    day.setUTCDate(day.getUTCDate() + 1);
    const iso = day.toISOString().slice(0, 10);
    return validDate(iso) ? iso : date;
  };

  function restore(raw) {
    const days = Array.isArray(raw?.days) ? raw.days : [];
    const known = new Set();
    const restored = [];
    for (const day of days) {
      if (!placeId(day?.id) || known.has(day.id) || !validDate(day.date)) continue;
      const stops = [...new Set(Array.isArray(day.stops) ? day.stops.filter(placeId) : [])];
      restored.push({
        id: day.id, date: day.date, city: cityName(day.city), mode: routeMode(day.mode),
        stops,
        stays: Object.fromEntries(stops.filter((id) => visitMinutes(day.stays?.[id])).map((id) => [id, day.stays[id]])),
        lodging: placeId(day.lodging) ? day.lodging : "",
        ...(placeId(day.startId) ? { startId: day.startId } : {}),
        ...(placeId(day.returnId) ? { returnId: day.returnId } : {}),
        roundTrip: Boolean(day.roundTrip),
        departure: Trip.time(day.departure) ? day.departure : "09:00",
        targetEnd: Trip.time(day.targetEnd) ? day.targetEnd : "19:00",
        overnight: day.overnight === true,
      });
      known.add(day.id);
    }
    restored.sort(byDate);
    return { active: known.has(raw?.active) ? raw.active : restored[0]?.id || "", days: restored };
  }

  function issue(record, day) {
    if (!record) return "资料暂不可用";
    const change = !record.place && calendar.eventChange(record);
    if (change) return change;
    if (record.city && day.city && record.city !== day.city) return "与当天城市不同";
    if (record.place) return "";
    if (!validDate(record.start) || !validDate(record.end) || record.start > record.end)
      return "活动日期待核对";
    if (day.date < record.start || day.date > record.end) return outsideSchedule;
    return calendar.overlapsDates(record, day.date) ? "" : "活动当天闭馆";
  }

  function anchorIssue(record, day) {
    if (!record) return "地点资料待核对";
    return record.city && day.city && record.city !== day.city ? "与当天城市不同" : "";
  }

  function mount(root, { scope, initialDay, lookup, saved, filters, draw, pick, assist, locate, onChange }) {
    const key = scope ? "map-trip-days." + scope : "map-trip-days";
    const plan = restore(A.read(key, null));
    const { samePublicPlace, addressKey } = window.RoamMapLanguage;
    const planIds = (day) => [...new Set([day.startId, day.lodging, ...day.stops, day.returnId].filter(Boolean))];
    function matchingId(day, record) {
      if (!day || !record) return "";
      const ids = planIds(day);
      if (ids.includes(record.id)) return record.id;
      const matches = ids.filter((id) => samePublicPlace(record, lookup(id)));
      return matches.length === 1 ? matches[0] : "";
    }
    function mergeVisits(day) {
      const anchors = [day.startId, day.lodging, day.returnId].filter(Boolean);
      const endpointPlaces = anchors.map(lookup);
      const visits = [];
      for (const id of day.stops) {
        const record = lookup(id);
        if (anchors.includes(id) || endpointPlaces.some((endpoint) => samePublicPlace(record, endpoint))) continue;
        const stay = day.stays[id];
        const matches = visits.filter((visit) => samePublicPlace(record, visit.record));
        if (matches.length !== 1) {
          visits.push({ id, record, stay });
          continue;
        }
        const [prior] = matches;
        if (!prior.stay) prior.stay = stay;
        // Retain the address with more detail so a short alias cannot hide a different branch later.
        if (addressKey(record.address).length > addressKey(prior.record.address).length) Object.assign(prior, { id, record });
      }
      day.stops = visits.map(({ id }) => id);
      day.stays = Object.fromEntries(visits.filter(({ stay }) => visitMinutes(stay)).map(({ id, stay }) => [id, stay]));
    }
    plan.days.forEach(mergeVisits);
    const restoredDay = plan.days.find((day) => day.id === initialDay?.id);
    if (restoredDay) plan.active = restoredDay.id;
    else if (validDate(initialDay?.date)) {
      const candidates = plan.days.filter((day) => day.date === initialDay.date &&
        (!cityName(initialDay.city) || day.city === initialDay.city));
      if (candidates.length === 1) plan.active = candidates[0].id;
    }
    let removed = null, notice = "";
    let overview = initialDay?.overview === true;
    let tool = "";
    let focusedStop = "";
    const current = () => plan.days.find(({ id }) => id === plan.active);
    const getIndex = (day) => plan.days.indexOf(day) + 1;
    const has = (id) => Boolean(matchingId(current(), lookup(id) || { id }));
    const contains = (id) => plan.days.some((day) => planIds(day).includes(id));
    const isOverview = () => overview && plan.days.length > 1;
    const daySelect = "#trip-day-select";
    function route(day) {
      const valid = new Map(), issues = [];
      for (const id of planIds(day)) {
        const record = lookup(id);
        const reason = id === day.startId || id === day.returnId ? anchorIssue(record, day) : issue(record, day);
        if (reason) issues.push({ id, record, reason });
        else valid.set(id, record);
      }
      const visits = day.stops.map((id) => valid.get(id)).filter(Boolean);
      const stops = Trip.dayRouteStops(visits, valid.get(day.lodging), day.roundTrip, {
        start: day.startId ? valid.get(day.startId) ?? null : undefined,
        end: day.returnId ? valid.get(day.returnId) ?? null : undefined,
      });
      const index = getIndex(day);
      return { day, stops, issues, index, color: routeColors[(index - 1) % routeColors.length] };
    }
    const preview = (force = false) => {
      const all = isOverview(), day = current();
      const routes = all ? plan.days.map(route) : day ? [route(day)] : [];
      return draw(routes, { overview: all, force });
    };

    function daySettings(day, savedRecords) {
      if (!day || tool !== "settings") return '<div id="trip-day-settings" hidden></div>';
      const choices = [...new Set([
        day.city, filters().city, ...savedRecords.map(({ city }) => city),
        ...day.stops.map((id) => lookup(id)?.city),
      ].map(cityName).filter(Boolean))];
      const hotels = [...savedRecords, ...planIds(day).map(lookup)]
        .filter((record, index, all) =>
          record?.place && !issue(record, day) &&
          (record.id === day.lodging || record.id !== day.startId && record.id !== day.returnId) &&
          all.findIndex((item) => item?.id === record.id) === index);
      return `<div id="trip-day-settings" class="trip-day-options trip-day-settings">
          <div class="trip-day-fields">
            <label>日期<input id="trip-day-date" type="date" value="${day.date}" required></label>
            <label>城市<select id="trip-day-city"><option value="">从地点确定</option>${choices.map((city) => `<option${city === day.city ? " selected" : ""}>${esc(city)}</option>`).join("")}</select></label>
            <label>出行<select id="trip-day-mode">${Object.entries(Trip.modes).map(([key, label]) => `<option value="${key}"${day.mode === key ? " selected" : ""}>${label}</option>`).join("")}</select></label>
          </div>
          <div class="trip-day-fields trip-day-times">
            <label>开始时间<input type="time" id="trip-day-departure" value="${day.departure}" required></label>
            <label>希望结束<input type="time" id="trip-day-target-end" value="${day.targetEnd}" required></label>
            <label class="trip-day-overnight"><input type="checkbox" id="trip-day-overnight"${day.overnight ? " checked" : ""}>次日结束</label>
          </div>
          <div class="trip-day-lodging">
            <label>住宿（可选）<select id="trip-day-lodging"><option value="">不设住宿</option>${hotels.map((hotel) => `<option value="${esc(hotel.id)}"${hotel.id === day.lodging ? " selected" : ""}>${esc(title(hotel))}</option>`).join("")}${day.lodging && !hotels.some(({ id }) => id === day.lodging) ? `<option value="${esc(day.lodging)}" selected>当前住宿待核对</option>` : ""}</select></label>
            ${day.lodging && !day.returnId ? `<label class="trip-day-return"><input id="trip-day-return" type="checkbox"${day.roundTrip ? " checked" : ""}>当天返回住宿</label>` : ""}
          </div>
          <div class="trip-day-setting-actions">
            ${planIds(day).length ? '<button type="button" class="text-link" id="trip-day-draw">刷新路线</button>' : ""}
            <button type="button" class="text-link" id="trip-day-delete">删除这一天</button>
          </div>
      </div>`;
    }

    function dayStops(day) {
      if (!day) return "";
      const showLodging = day.lodging && !day.stops.includes(day.lodging);
      const lodging = showLodging && lookup(day.lodging);
      const routeAnchor = (id, role) => {
        if (!id) return "";
        const record = lookup(id);
        const reason = anchorIssue(record, day);
        return `<button type="button" class="trip-day-hotel" id="trip-day-${id === day.startId ? "start" : "return-point"}" data-route-anchor="${esc(id)}" aria-pressed="${id === focusedStop}"${record ? "" : " disabled"}><span>${role}</span><strong>${esc(reason || title(record))}</strong></button>`;
      };
      const departure = routeAnchor(day.startId, day.startId === day.returnId && day.stops.length ? "出发 · 返回起点" : "出发");
      const returnPoint = day.returnId !== day.startId ? routeAnchor(day.returnId, "返回起点") : "";
      const accommodation = showLodging
        ? `<button type="button" class="trip-day-hotel" id="trip-day-hotel" aria-pressed="${day.lodging === focusedStop}"${lodging ? "" : " disabled"}><span>${esc(lodging ? issue(lodging, day) || "住宿" : "住宿")}</span><strong>${esc(lodging ? title(lodging) : "地点资料待核对")}</strong></button>` : "";
      const editing = tool === "edit";
      if (!showLodging && !departure && !returnPoint && !day.stops.length) return '<p class="trip-day-empty">还没有停靠点</p>';
      return departure + accommodation + (day.stops.length ? `<ol class="trip-day-stops${editing ? " is-editing" : ""}">${day.stops.map((id, index) => {
          const record = lookup(id);
          const stop = record ? title(record) : "地点资料待加载";
          const warning = issue(record, day);
          const stay = record ? day.stays[id] || Trip.visitLength(record) : 0;
          const adjustable = editing && record && id !== day.lodging;
          const otherDays = adjustable
            ? destinations(record, Boolean(warning)).filter((choice) => choice.id !== day.id && !choice.included) : [];
          const note = warning === outsideSchedule
            ? "档期为 " + calendar.rangeText(record.start, record.end, { year: record.start.slice(0, 4) !== day.date.slice(0, 4) })
            : warning || (id === day.lodging ? "住宿" : stay ? `停留 ${stay} 分钟` : "");
          return `<li data-day-stop="${esc(id)}">
            <span class="trip-day-number">${index + 1}</span>
            <button type="button" data-day-locate class="trip-day-stop-title" aria-pressed="${id === focusedStop}"${record ? "" : " disabled"}><span><strong>${esc(stop)}</strong>${note ? `<small${warning ? ' class="trip-day-warning"' : ""}>${esc(note)}</small>` : ""}</span>${editing ? "" : icon("right")}</button>
            ${editing ? `<button type="button" data-day-move="-1" aria-label="前移 ${esc(stop)}"${index === 0 ? " disabled" : ""}>↑</button>
            <button type="button" data-day-move="1" aria-label="后移 ${esc(stop)}"${index === day.stops.length - 1 ? " disabled" : ""}>↓</button>
            <button type="button" data-day-remove aria-label="移除 ${esc(stop)}">×</button>` : ""}
            ${adjustable ? `<label class="trip-day-stay">停留<select data-day-stay aria-label="${esc(stop)}停留时间">
              ${Trip.lengths.map((length) => `<option value="${length}"${length === stay ? " selected" : ""}>${length} 分钟</option>`).join("")}</select></label>` : ""}
            ${otherDays.length ? `<label class="trip-day-stay">换一天<select data-day-transfer aria-label="为${esc(stop)}换一天">
              <option value="">选日期</option>${otherDays.map(({ id, label }) => `<option value="${esc(id)}">${esc(label)}</option>`).join("")}</select></label>` : ""}
          </li>`;
        }).join("")}</ol>` : "") + returnPoint;
    }

    function render(focus = "") {
      const day = current(), savedRecords = tool === "add" || tool === "settings" ? saved() : [];
      const all = isOverview();
      root.toggleAttribute("data-editing-day", Boolean(day && !all && tool === "edit"));
      root.toggleAttribute("data-trip-overview", all);
      if (!has(focusedStop)) focusedStop = "";
      const available = tool === "add" && day
        ? savedRecords.filter((record) => !has(record.id) && !issue(record, day))
        : savedRecords;
      const active = document.activeElement;
      if (!focus && root.contains(active)) {
        const row = active.closest("[data-day-stop]");
        if (active.id) focus = "#" + CSS.escape(active.id);
        else if (row) focus = `[data-day-stop="${CSS.escape(row.dataset.dayStop)}"] [data-day-locate]`;
      }
      const position = getIndex(day);
      const summary = day ? `${day.city || "城市待定"} · ${Trip.modes[day.mode]}` : "";
      const mixedCities = new Set(plan.days.map(({ city }) => city)).size > 1;
      const dayOptions = plan.days.map((entry, index) => {
        const date = entry.date.slice(0, 4) === day.date.slice(0, 4) ? shortDate(entry.date) : entry.date;
        const city = mixedCities && entry.city ? " · " + esc(entry.city) : "";
        return `<option value="${esc(entry.id)}"${!all && entry.id === plan.active ? " selected" : ""}>${date} · 第${index + 1}天${city}</option>`;
      }).join("");
      root.innerHTML = `<div class="trip-day-rail">
        ${day ? `<div class="trip-day-nav" role="group" aria-label="行程日期"${plan.days.length === 1 ? " data-single-day" : ""}>
          <button type="button" class="trip-day-step" id="trip-day-prev" data-day-step="-1" aria-label="${position === 1 && !all && plan.days.length > 1 ? "查看全程" : "前一天"}"${all || plan.days.length === 1 ? " disabled" : ""}>${icon("left")}</button>
          <select id="trip-day-select" aria-label="切换行程日期" title="${all ? "全程总览" : `${day.date} · 第${position}天`}">${plan.days.length > 1 ? `<option value="${overviewValue}"${all ? " selected" : ""}>全程总览</option>` : ""}${dayOptions}</select>
          <button type="button" class="trip-day-step" id="trip-day-next" data-day-step="1" aria-label="${all ? "查看第一天" : "后一天"}"${!all && position === plan.days.length ? " disabled" : ""}>${icon("right")}</button>
        </div>` : '<p class="trip-day-empty">还没有安排日期</p>'}
        <button type="button" id="trip-day-new" class="trip-day-new"><span aria-hidden="true">＋</span> ${day ? "加一天" : "新建一天"}</button>
      </div>
      ${all ? "" : `<div class="trip-day-toolbar">
        ${day ? `<button type="button" id="trip-day-settings-toggle" aria-label="当天设置，${esc(summary)}" aria-expanded="${tool === "settings"}" aria-controls="trip-day-settings" title="当天设置"><span>${esc(summary)}</span>${icon("right")}</button>` : '<span class="trip-day-empty">从想去的地点开始</span>'}
        ${day?.stops.length ? `<button type="button" id="trip-day-edit" class="text-link" aria-label="调整停靠点" aria-pressed="${tool === "edit"}">${tool === "edit" ? "完成" : "调整"}</button>` : ""}
        <button type="button" id="trip-day-add-toggle" class="button small solid" aria-expanded="${tool === "add"}" aria-controls="trip-day-add">添加地点</button>
      </div>
      ${daySettings(day, savedRecords)}
      <div id="trip-day-add" class="trip-day-options trip-day-add-options"${tool === "add" ? "" : " hidden"}>
        ${tool === "add" && available.length ? `<label class="sr-only" for="trip-day-from-saved">从收藏中添加地点</label><select id="trip-day-from-saved"><option value="">从收藏添加</option>${available.map((record) => `<option value="${esc(record.id)}">${esc(title(record))}</option>`).join("")}</select>` : ""}
        <button id="trip-day-pick" class="text-link" type="button">${icon("map")} 从地图选</button>
        <button id="trip-day-assistant" class="text-link" type="button">${icon("search")} 地图助手</button>
      </div>
      ${dayStops(day)}`}
      <div class="trip-day-feedback"${removed ? "" : " hidden"}>${removed ? '<span>已删除一天</span><button type="button" id="trip-day-undo" class="text-link">撤销删除</button>' : ""}</div>
      <p class="sr-only" role="status">${esc(notice)}</p>`;
      if (focus) {
        const target = $(focus, root);
        (target && !target.disabled ? target : $(daySelect, root) || $("#trip-day-add-toggle", root)).focus({ preventScroll: true });
      }
    }

    function commit(nextNotice = "", focus = "", redraw = true) {
      notice = nextNotice;
      A.save(key, { version: 1, ...plan });
      render(focus);
      onChange();
      if (redraw) preview(true);
    }

    function selectDay(id, focus = daySelect, movedStop = "") {
      if (id === overviewValue) {
        if (isOverview() || plan.days.length < 2) return;
        overview = true;
        tool = "";
        render(focus);
        onChange();
        preview(true);
        return;
      }
      const next = plan.days.find((day) => day.id === id);
      if (!next || (id === plan.active && !isOverview())) return;
      const direction = getIndex(next) < getIndex(current()) ? -1 : 1;
      overview = false;
      plan.active = id;
      tool = movedStop ? "edit" : "";
      if (movedStop) focusedStop = movedStop;
      commit("", focus);
      if (movedStop) highlightStop(movedStop, true);
      window.RoamPageMotion?.reveal($(".trip-day-stops", root), { scope: "section", direction, distance: 12, duration: 220 });
    }

    function setMode(value, focus = "") {
      const day = current(), mode = routeMode(value);
      if (!day || day.mode === mode) return;
      day.mode = mode;
      commit("已调整出行方式", focus);
    }

    function toggleTool(next, focus, contents) {
      tool = tool === next ? "" : next;
      render(focus);
      if (tool) window.RoamPageMotion?.reveal($(contents, root), { scope: "panel", distance: 6, duration: 180 });
    }

    function create({ city = "", date = "", mode = "" } = {}, select = true) {
      const day = {
        id: "day-" + crypto.randomUUID(),
        city: cityName(city), date: validDate(date) ? date : A.today(),
        mode: routeMode(mode), stops: [], stays: {}, lodging: "", roundTrip: false, ...Trip.dayDefaults,
      };
      plan.days.push(day);
      plan.days.sort(byDate);
      if (select) {
        overview = false;
        plan.active = day.id;
      }
      return day;
    }

    function suggestedSlot(record) {
      const state = filters(), today = A.today();
      const active = current();
      const itineraryDate = active && active.city === record.city ? active.date : "";
      const preferred = validDate(state.date) ? state.date : itineraryDate;
      const date = (record.place ? preferred : calendar.eventDay(record, preferred, today)) || today;
      return { city: cityName(record.city) || cityName(state.city), date, mode: "walk" };
    }

    function destinations(record, includeNew = true) {
      const days = plan.days.filter((day) => !issue(record, day));
      const year = A.today().slice(0, 4);
      const dateText = (date) => (date.startsWith(year) ? "" : date.slice(0, 4) + "年") +
        calendar.rangeText(date);
      const choices = days.map((day) => ({
        id: day.id,
        label: `第 ${getIndex(day)} 天 · ${dateText(day.date)} · ${day.city || record.city || "待定城市"}`,
        included: Boolean(matchingId(day, record)),
      }));
      if (!includeNew) return choices;
      const slot = suggestedSlot(record);
      if (!issue(record, slot) && !days.some((day) => day.date === slot.date && (!day.city || day.city === slot.city))) {
        choices.push({ id: "@new", label: `新建${dateText(slot.date)}的行程${slot.city ? " · " + slot.city : ""}` });
      }
      return choices;
    }

    function addOne(record, destination = "") {
      let day = destination ? plan.days.find(({ id }) => id === destination) : current();
      if (destination === "@new" || !destination && !day) {
        const request = suggestedSlot(record);
        const reason = issue(record, request);
        if (reason) return { added: false, reason };
        day = create(request);
      }
      if (!day) return { added: false, reason: "这一天已移除，可以重新选择" };
      const reason = issue(record, day);
      if (reason) return { added: false, reason };
      if (matchingId(day, record)) return { added: false, reason: "这一天已经有这个地点" };
      if (!day.city) day.city = cityName(record.city);
      overview = false;
      if (plan.active !== day.id) tool = "";
      plan.active = day.id;
      day.stops.push(record.id);
      const label = "已加入第 " + getIndex(day) + " 天";
      commit(label, "#trip-day-add-toggle");
      return { added: true, label };
    }

    function importStops(records, settings, orderFirst = false, deferred = false) {
      const anchors = settings?.anchors ?? Trip.routeAnchors(settings || {});
      const city = cityName(settings?.city) || cityName(records[0]?.city) || cityName(anchors.start?.city || anchors.end?.city);
      const active = current();
      const date = validDate(settings?.date) ? settings.date : active?.city === city ? active.date : A.today();
      const existing = active?.date === date && active?.city === city ? active :
        plan.days.find((d) => d.date === date && d.city === city);
      const explicit = Boolean(anchors.start || anchors.end);
      const valid = records.filter((record) => !issue(record, { city, date }) && record.id !== anchors.start?.id).map(({ id }) => id);
      if ((!valid.length && !anchors.start) || [anchors.start, anchors.end].some((anchor) =>
        anchor && (!placeId(anchor.id) || anchorIssue(anchor, { city })))) return { added: 0, omitted: records.length };
      const blank = plan.days.find((entry) => entry.date === date && !entry.city && !planIds(entry).length);
      const day = existing || blank || create({ city, date, mode: settings?.mode });
      overview = false;
      day.city = city;
      plan.active = day.id;
      if (settings?.mode) day.mode = routeMode(settings.mode);
      const { departure = day.departure, targetEnd = day.targetEnd, overnight = day.overnight } = settings || {};
      if (Trip.validHours(departure, targetEnd, overnight)) Object.assign(day, { departure, targetEnd, overnight });
      if (settings?.lodging && !issue(settings.lodging, day)) {
        day.lodging = settings.lodging.id;
        day.roundTrip = settings.roundTrip !== false;
        day.stops = day.stops.filter((id) => id !== day.lodging);
      }
      if (settings?.origin) {
        if (anchors.start) day.startId = anchors.start.id;
        else delete day.startId;
        if (anchors.end) day.returnId = anchors.end.id;
        else delete day.returnId;
      } else if (explicit) {
        if (anchors.start) day.startId = anchors.start.id;
        if (anchors.end) day.returnId = anchors.end.id;
      }
      day.stops = [...new Set(orderFirst ? [...valid, ...day.stops] : [...day.stops, ...valid])].filter((id) => id !== day.startId);
      for (const stay of Array.isArray(settings?.stays) ? settings.stays : []) {
        if (valid.includes(stay?.id) && visitMinutes(stay.minutes)) day.stays[stay.id] = stay.minutes;
      }
      mergeVisits(day);
      tool = "";
      const label = "已加入第 " + getIndex(day) + " 天";
      if (!deferred) commit(label, daySelect);
      return { added: valid.length, omitted: records.length - valid.length, label };
    }

    function importDays(groups, settings) {
      if (!groups?.length) return { added: 0 };
      const dates = new Set(), selected = new Set();
      if (settings.origin && (!placeId(settings.origin.id) || anchorIssue(settings.origin, settings))) return { added: 0 };
      for (const { date, stops } of groups) {
        if (!validDate(date) || dates.has(date) || !stops?.length) return { added: 0 };
        dates.add(date);
        for (const record of stops) {
          if (issue(record, { date, city: settings.city }) || !placeId(record.id) || selected.has(record.id)) return { added: 0 };
          selected.add(record.id);
        }
      }
      const slots = [];
      for (const [index, { date, stops }] of groups.slice().sort(byDate).entries()) {
        const anchors = Trip.routeAnchors(settings, index === 0, index === groups.length - 1);
        importStops(stops, { ...settings, date, anchors }, true, true);
        const assignedDay = current();
        slots.push({ day: assignedDay, assigned: new Set(stops.map((record) => matchingId(assignedDay, record) || record.id)) });
      }
      const movedStays = new Map();
      for (const { day, assigned } of slots) {
        day.stops = day.stops.filter((id) => {
          if (!selected.has(id) || assigned.has(id)) return true;
          if (visitMinutes(day.stays[id])) movedStays.set(id, day.stays[id]);
          delete day.stays[id];
          return false;
        });
      }
      for (const { day, assigned } of slots) {
        for (const id of assigned) {
          if (!visitMinutes(day.stays[id]) && movedStays.has(id)) day.stays[id] = movedStays.get(id);
        }
      }
      plan.active = slots[0].day.id;
      overview = slots.length > 1;
      const label = "已安排 " + groups.length + " 天";
      commit(label, daySelect);
      return { added: selected.size, label };
    }

    function moveStopToDay(day, id, targetId) {
      const record = lookup(id);
      const index = day.stops.indexOf(id);
      if (!record || index < 0 || day.lodging === id) return false;
      let target = plan.days.find((entry) => entry.id === targetId);
      if (targetId === "@new" && destinations(record).some(({ id }) => id === "@new")) {
        target = create({ ...suggestedSlot(record), mode: day.mode }, false);
      }
      if (!target || issue(record, target) || matchingId(target, record)) return false;
      if (!target.city) target.city = cityName(record.city) || day.city;
      if (visitMinutes(day.stays[id])) target.stays[id] = day.stays[id];
      delete day.stays[id];
      day.stops.splice(index, 1);
      target.stops.push(id);
      selectDay(target.id, `[data-day-stop="${CSS.escape(id)}"] [data-day-locate]`, id);
      A.toast(`已移到第 ${getIndex(target)} 天 · ${calendar.rangeText(target.date)}`);
      return true;
    }
    function removeStop(requested, focus = "") {
      const day = current();
      if (!day) return;
      const id = matchingId(day, lookup(requested)) || requested;
      day.stops = day.stops.filter((stop) => stop !== id);
      delete day.stays[id];
      if (day.lodging === id) day.lodging = "";
      if (day.startId === id) delete day.startId;
      if (day.returnId === id) delete day.returnId;
      if (!day.stops.length && tool === "edit") tool = "";
      commit("已从当天移除", focus);
    }

    function highlightStop(id, reveal = false) {
      if (!has(id)) return;
      focusedStop = id;
      for (const button of root.querySelectorAll("[data-day-locate], [data-route-anchor], #trip-day-hotel")) {
        const stopId = button.dataset.routeAnchor || button.closest("[data-day-stop]")?.dataset.dayStop || current()?.lodging;
        button.setAttribute("aria-pressed", String(stopId === id));
        if (stopId === id && reveal) button.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }

    root.addEventListener("change", (event) => {
      const field = event.target;
      if (field.id === "trip-day-select") {
        selectDay(field.value);
        return;
      }
      if (field.id === "trip-day-from-saved") {
        const record = lookup(field.value);
        if (record) {
          tool = "";
          const result = addOne(record);
          if (!result.added) {
            tool = "add";
            notice = result.reason;
            render("#trip-day-from-saved");
            A.toast(result.reason);
          }
        }
        return;
      }
      const day = current();
      if (!day) return;
      if (field.hasAttribute("data-day-transfer")) {
        if (!field.value) return;
        const id = field.closest("[data-day-stop]").dataset.dayStop;
        if (!moveStopToDay(day, id, field.value)) {
          field.value = "";
          A.toast("这一天暂时不能安排这个地点");
        }
        return;
      }
      if (field.hasAttribute("data-day-stay")) {
        const id = field.closest("[data-day-stop]")?.dataset.dayStop;
        if (day.stops.includes(id) && visitMinutes(Number(field.value))) {
          day.stays[id] = Number(field.value);
          const selector = `[data-day-stop="${CSS.escape(id)}"] [data-day-stay]`;
          commit("已调整停留时间", selector);
        }
        return;
      }
      switch (field.id) {
        case "trip-day-date":
          if (validDate(field.value)) {
            day.date = field.value;
            plan.days.sort(byDate);
          }
          break;
        case "trip-day-city": day.city = cityName(field.value); break;
        case "trip-day-mode": return setMode(field.value, "#trip-day-mode");
        case "trip-day-departure":
        case "trip-day-target-end": {
          const key = field.id === "trip-day-departure" ? "departure" : "targetEnd";
          const start = key === "departure" ? field.value : day.departure;
          const end = key === "targetEnd" ? field.value : day.targetEnd;
          if (!Trip.validHours(start, end, day.overnight)) {
            field.value = day[key];
            A.toast("如果行程跨过零点，先勾选「次日结束」");
            return;
          }
          day[key] = field.value;
          break;
        }
        case "trip-day-overnight":
          if (!field.checked && !Trip.validHours(day.departure, day.targetEnd)) {
            field.checked = true;
            A.toast("先把结束时间改到出发之后");
            return;
          }
          day.overnight = field.checked;
          break;
        case "trip-day-lodging":
          day.lodging = field.value;
          day.roundTrip = Boolean(day.lodging);
          break;
        case "trip-day-return": day.roundTrip = field.checked; break;
        default: return;
      }
      commit("已保存", "#" + field.id);
    });

    root.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      const day = current();
      if (button.dataset.dayStep && day) {
        const axis = Number(button.dataset.dayStep);
        const next = (isOverview() ? plan.days[0] : plan.days[getIndex(day) - 1 + axis])?.id;
        selectDay(next || (axis < 0 ? overviewValue : ""), "#" + button.id);
        return;
      }
      if (button.id === "trip-day-new") {
        const state = filters();
        const previous = plan.days.at(-1);
        create({ city: day?.city || state.city || previous?.city,
          date: previous ? nextDate(previous.date) : state.date, mode: day?.mode });
        tool = "";
        commit("已新建一天", daySelect);
      } else if (button.id === "trip-day-settings-toggle" && day) {
        toggleTool("settings", "#trip-day-settings-toggle", "#trip-day-settings");
      } else if (button.id === "trip-day-edit" && day) {
        toggleTool("edit", "#trip-day-edit", ".trip-day-stops");
      } else if (button.id === "trip-day-add-toggle") {
        toggleTool("add", "#trip-day-add-toggle", "#trip-day-add");
      } else if (button.id === "trip-day-delete" && day) {
        const index = plan.days.indexOf(day);
        removed = { day, index };
        plan.days.splice(index, 1);
        plan.active = (plan.days[index] || plan.days[index - 1])?.id || "";
        tool = "";
        commit("已删除一天", "#trip-day-undo");
      } else if (button.id === "trip-day-undo" && removed) {
        plan.days.splice(removed.index, 0, removed.day);
        plan.days.sort(byDate);
        plan.active = removed.day.id;
        removed = null;
        commit("已恢复", daySelect);
      } else if (button.id === "trip-day-pick" || button.id === "trip-day-assistant") {
        tool = "";
        render("#trip-day-add-toggle");
        if (button.id === "trip-day-pick") pick();
        else assist();
      } else if (button.id === "trip-day-draw") preview(true);
      else if (button.id === "trip-day-hotel" && day) {
        highlightStop(day.lodging);
        locate(lookup(day.lodging));
      }
      else if (button.dataset.routeAnchor && day) {
        const id = button.dataset.routeAnchor;
        const record = lookup(id);
        highlightStop(id);
        if (record) locate(record, Boolean(anchorIssue(record, day)));
      }
      else if (day) {
        const row = button.closest("[data-day-stop]");
        const id = row?.dataset.dayStop;
        if (!id) return;
        if (button.hasAttribute("data-day-remove")) removeStop(id, "#trip-day-edit");
        else if (button.hasAttribute("data-day-locate")) {
          highlightStop(id);
          const record = lookup(id);
          locate(record, Boolean(issue(record, day)));
        }
        else if (button.dataset.dayMove) {
          const index = day.stops.indexOf(id), move = Number(button.dataset.dayMove), next = index + move;
          if (index >= 0 && next >= 0 && next < day.stops.length) {
            [day.stops[index], day.stops[next]] = [day.stops[next], day.stops[index]];
            commit("已调整顺序", `[data-day-stop="${CSS.escape(id)}"] [data-day-locate]`);
          }
        }
      }
    });
    render();
    return { current, isOverview, selectDay, has, contains, addOne, destinations, setMode, conflict: (record) => current() ? issue(record, current()) : "",
      importStops, importDays, removeStop, preview, highlightStop, refresh: render,
      plannedRoutes: () => plan.days.map(route).filter(({ stops, issues }) => stops.length || issues.length) };
  }

  window.RoamMapTripDays = { mount };
})();
