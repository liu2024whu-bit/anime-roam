/* Compare real road times. The optional AI only receives a coarse stop graph. */
(() => {
  "use strict";
  const { $, esc, icon, today } = window.Roam;
  const Trip = window.RoamMapTripModel;
  const endpoint = "/api/trip-ai";
  const maxStops = 6;
  const minutesAllowed = [20, 30, 45, 60, 90, 120];

  function kind(stop) {
    const label = stop.category || stop.type || "";
    if (/放映|电影|影院/.test(label)) return "film";
    if (Trip.isPerformance(stop)) return "performance";
    if (/快闪|联名|周边|谷子/.test(label)) return "pop-up";
    if (/漫展|同人|ACG/.test(label)) return "fair";
    if (/展览|博物|美术/.test(label)) return "exhibit";
    if (/书店|漫画/.test(label)) return "books";
    return "venue";
  }

  function graph(stops, distances, { mode, date }, visits) {
    const [near, medium] = mode === "walk" ? [1200, 3500] : [4500, 12000];
    const order = visits.map(({ index }) => index);
    return {
      mode,
      stops: order.map((index) => {
        const stop = stops[index];
        return [kind(stop), Boolean(!stop.place && window.RoamCalendarModel.overlapsDates(stop, date))];
      }),
      legs: order.map((from) => order.map((to) => {
        const distance = distances[from][to];
        return distance < 20 ? 0 : distance <= near ? 1 : distance <= medium ? 2 : 3;
      })),
    };
  }

  function mount(root, { savedTrip, currentFilters, compareRoutes, showRoute, locate, back }) {
    root.innerHTML = `
      <header class="map-assist-heading"><h3 tabindex="-1">排当天路线</h3>
        <button type="button" class="text-link" data-trip-ai-back>返回找地点</button>
      </header>
      <p class="trip-ai-context" hidden></p>
      <form class="trip-ai-form">
        <label>城市<select id="trip-ai-city"></select></label>
        <label>日期<input id="trip-ai-date" type="date" required></label>
        <label>出行<select id="trip-mode">${Object.entries(Trip.modes).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select></label>
        <p id="trip-ai-selection"></p>
        <button class="button small solid" type="submit" disabled>比较顺路方案 ${icon("right")}</button>
        <button type="button" class="text-link" data-trip-ai-all hidden>从整个清单选</button>
      </form>
      <div class="trip-ai-feedback">
        <p class="trip-ai-status" role="status" hidden></p>
        <div class="map-journey-meter" hidden>
          <progress class="roam-progress" aria-label="比较路线进度" value="0"></progress><span aria-hidden="true"></span>
        </div>
        <div class="trip-ai-fallback" hidden>
          <button type="button" class="button small outline" data-trip-ai-order>按所选顺序</button>
          <button type="button" class="text-link" data-trip-ai-retry hidden>重试比较</button>
        </div>
      </div>
      <section class="trip-ai-result" aria-label="行程建议" hidden></section>`;

    const form = $("form", root), city = $("#trip-ai-city", root);
    const date = $("#trip-ai-date", root), mode = $("#trip-mode", root);
    const selected = $("#trip-ai-selection", root), submit = $("[type=submit]", form);
    const status = $(".trip-ai-status", root), meter = $(".map-journey-meter", root);
    const meterProgress = window.Roam.progressMeter($("progress", meter), $("span", meter));
    const fallback = $(".trip-ai-fallback", root), retry = $("[data-trip-ai-retry]", fallback);
    const result = $(".trip-ai-result", root), all = $("[data-trip-ai-all]", form);
    const brief = $(".trip-ai-context", root);
    const heading = $("h3", root), backButton = $("[data-trip-ai-back]", root);
    let records = [], eligible = [], pending, locating, advice, draft, request, ordered = [], preferredIds = null, savedDay;

    const publicStop = (stop) => stop.country === "中国" && !stop.local &&
      (stop.place || !window.RoamCalendarModel.eventChange(stop));
    const availableOn = (stop, day) => stop.place || window.RoamCalendarModel.overlapsDates(stop, day);
    const forCity = () => records.filter((stop) => stop.city === city.value);
    const matchesSavedDay = (day) => savedDay?.city === city.value && savedDay.date === day;
    const forDay = (day) => forCity().filter((stop) =>
      availableOn(stop, day) && !(matchesSavedDay(day) && [savedDay.lodging, savedDay.startId, savedDay.returnId].includes(stop.id)));
    const transport = (value) => Trip.modes[Trip.mode(value)];

    function feedback(text, busy = false) {
      status.textContent = text;
      status.hidden = !text;
      status.toggleAttribute("data-searching", busy);
    }
    function cancel() {
      pending?.abort();
      locating?.abort();
      advice?.abort();
      pending = locating = advice = null;
      meterProgress.reset();
      meter.hidden = true;
    }
    function clearResult() {
      cancel();
      request = null;
      ordered = [];
      result.hidden = true;
      result.replaceChildren();
      fallback.hidden = retry.hidden = true;
      feedback("");
    }

    function syncSavedCount() {
      eligible = date.validity.valid && date.value ? forDay(date.value) : [];
      const count = eligible.length;
      submit.disabled = count < 2;
      selected.textContent = count < 2 ? "这天不足两站，可换日期或添加地点"
        : count > maxStops ? `当天有 ${count} 站，先排前 ${maxStops} 站` : `当天 ${count} 站`;
    }
    function chooseDate(preferred) {
      const first = today();
      date.min = first;
      if (preferred && preferred >= first) {
        date.value = preferred;
      } else {
        const next = forCity().map((stop) => stop.start).filter((start) => start > first).sort();
        date.value = [first, ...next].find((day) => forDay(day).length >= 2) || first;
      }
    }
    function readSaved(preferred = currentFilters()) {
      const available = savedTrip().filter(publicStop);
      const index = new Map(available.map((stop) => [stop.id, stop]));
      records = preferredIds ? preferredIds.map((id) => index.get(id)).filter(Boolean) : available;
      all.hidden = !preferredIds || records.length === available.length;
      const cities = [...new Set(records.map((stop) => stop.city))];
      city.replaceChildren(...(cities.length ? cities.map((name) => new Option(name, name)) : [new Option("还没有场馆", "")]));
      city.value = cities.includes(preferred.city) ? preferred.city : cities[0] || "";
      city.disabled = date.disabled = !cities.length;
      chooseDate(preferred.date);
      syncSavedCount();
    }
    function openSaved(day) {
      clearResult();
      draft = null;
      savedDay = day;
      form.hidden = false;
      brief.hidden = true;
      heading.textContent = "从清单排路线";
      backButton.textContent = "返回找地点";
      const current = currentFilters();
      const preferences = day || current;
      preferredIds = day?.stops.length >= 2 ? [...day.stops] : null;
      mode.value = Trip.mode(day?.mode);
      readSaved(preferences);
      heading.focus({ preventScroll: true });
    }
    function openDraft(stops, plan) {
      clearResult();
      draft = { stops, plan };
      savedDay = null;
      form.hidden = true;
      brief.hidden = false;
      heading.textContent = "排当天路线";
      backButton.textContent = "回到停靠点";
      brief.textContent = `${plan.city} · ${plan.date} · ${transport(plan.mode)} · ${stops.length} 站`;
      heading.focus({ preventScroll: true });
      run(draft);
    }

    function showResult(stops, plan, visits, comparison, defaults = null) {
      ordered = visits.map(({ index }) => stops[index]);
      const stays = Object.fromEntries(visits.map(({ index, minutes }) => [stops[index].id, minutes]));
      const anchors = Trip.routeAnchors(plan);
      const route = Trip.dayRouteStops(ordered, plan.lodging, plan.roundTrip, anchors);
      const preview = Trip.timeline({ ...plan, stays, lodging: plan.lodging?.id,
        startId: anchors.start?.id, returnId: anchors.end?.id }, route, comparison.best.parts);
      const adjustable = ({ index, minutes }) => minutes <= 120 && !Trip.isPerformance(stops[index]);
      const delta = comparison.original ? Math.round((comparison.original.seconds - comparison.best.seconds) / 60) : 0;
      let visitIndex = 0;
      result.innerHTML = `
        <p class="trip-ai-context">${esc(plan.date)} · ${esc(plan.city)} · ${transport(plan.mode)}</p>
        <p class="trip-ai-route-note">百度地图已核对 ${comparison.compared} 个方案${comparison.best.distance ? ` · ${esc(comparison.best.distance)}` : ""} · 交通约 ${Math.ceil(comparison.best.seconds / 60)} 分钟${delta > 0 ? ` · 较原顺序少 ${delta} 分钟` : ""}</p>
        <ol class="trip-ai-stops">${preview.rows.map(({ record, role, time, end, stay, warning, appointment }) => record && !role ? `
          <li><span class="map-assist-number" aria-hidden="true">${visitIndex + 1}</span>
            <button type="button" data-trip-ai-locate="${visitIndex++}" aria-pressed="false">
              <span><strong>${esc(record.title || record.venue)}</strong>
                <small>${Trip.clock(time)}–${Trip.clock(end)}${defaults && Number.isFinite(stay) ? " · 停留 " + stay + " 分钟" : ""}${appointment ? " · " + appointment : ""}${warning ? " · " + warning : ""}</small></span>${icon("map")}
            </button></li>` : `<li class="trip-ai-break"><span></span><span>${esc(role)}${record ? " · " + esc(record.title || record.venue) : ""} · ${Trip.clock(time)}${end !== time ? "–" + Trip.clock(end) : ""}</span></li>`).join("")}</ol>
        ${visits.some(adjustable) ? `<section class="trip-ai-advice ai-response" aria-labelledby="trip-ai-advice-title">
          <header class="ai-response-heading">
            <h4 class="ai-response-title" id="trip-ai-advice-title" tabindex="-1">停留建议</h4>
            <span class="ai-response-provider">武大 AI</span>
          </header>
          ${defaults ? '<p class="trip-ai-advice-note">上方时间表已更新停留时间。</p>' : ""}
          <p class="ai-response-status" data-trip-advice-status role="status" hidden></p>
          <div class="trip-ai-advice-actions">
            <button type="button" class="text-link" data-trip-ai-refine>${defaults ? "恢复原停留时间" : "获取停留建议"}</button>
            <a class="text-link" data-trip-ai-setup href="#/settings?panel=services" target="_blank" rel="noopener noreferrer" hidden>在线服务设置 ${icon("external")}</a>
          </div>
        </section>` : ""}
        <footer class="trip-ai-adopt">
          <button type="button" class="button small solid" data-trip-ai-adopt>
          采用路线 ${icon("right")}</button></footer>`;
      $("[data-trip-ai-adopt]", result).onclick = () => {
        locating?.abort();
        const adopted = visits.map(({ index, minutes }) => ({ id: stops[index].id, minutes }));
        if (showRoute(ordered, { ...plan, stays: adopted }).added) {
          advice?.abort();
          advice = null;
        } else feedback("这天的档期已变更，可返回调整地点");
      };
      const refine = $("[data-trip-ai-refine]", result);
      const adviceCard = $(".trip-ai-advice", result);
      const adviceStatus = adviceCard?.querySelector("[data-trip-advice-status]");
      const adviceHeading = adviceCard?.querySelector("#trip-ai-advice-title");
      const setup = adviceCard?.querySelector("[data-trip-ai-setup]");
      if (refine) refine.onclick = async () => {
        if (defaults) return showResult(stops, plan, defaults, comparison);
        if (advice) return;
        const controller = new AbortController();
        advice = controller;
        adviceCard.dataset.state = "pending";
        setup.hidden = true;
        adviceStatus.hidden = false;
        adviceStatus.dataset.pending = "";
        adviceStatus.textContent = "正在整理停留建议…";
        refine.setAttribute("aria-disabled", "true");
        refine.textContent = "获取中…";
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
          const response = await fetch(endpoint, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(graph(stops, comparison.distances, plan, visits)), signal,
          });
          const payload = await response.json().catch(() => null);
          if (advice !== controller) return;
          if (payload?.code === "maas_not_configured") {
            delete adviceCard.dataset.state;
            setup.hidden = location.protocol !== "https:";
            adviceStatus.textContent = setup.hidden ? "本机尚未配置武大 MaaS。可以直接采用当前路线。"
              : "可在在线服务配置武大 MaaS。当前路线已可采用。";
            refine.textContent = "再试一次";
            return;
          }
          if (!response.ok) throw new Error();
          const estimates = payload?.visits;
          if (!Array.isArray(estimates) || estimates.length !== stops.length) throw new Error();
          const refined = visits.map(({ index, minutes }, position) => {
            const estimate = estimates.find((item) => item?.index === position)?.minutes;
            return { index, minutes: adjustable({ index, minutes }) && minutesAllowed.includes(estimate) ? estimate : minutes };
          });
          if (refined.every((visit, index) => visit.minutes === visits[index].minutes)) {
            delete adviceCard.dataset.state;
            adviceStatus.textContent = "已核对，当前停留安排无需调整。";
            refine.textContent = "再试一次";
            return;
          }
          showResult(stops, plan, refined, comparison, visits);
        } catch {
          if (advice === controller) {
            adviceCard.dataset.state = "error";
            adviceStatus.textContent = "暂时无法获取停留建议，可以重试。";
            refine.textContent = "重试停留建议";
          }
        } finally {
          if (advice === controller) advice = null;
          delete adviceStatus.dataset.pending;
          refine.removeAttribute("aria-disabled");
        }
      };
      fallback.hidden = true;
      brief.hidden = true;
      feedback("");
      form.hidden = true;
      heading.textContent = "顺路方案";
      result.hidden = false;
      if (defaults) {
        adviceHeading.focus({ preventScroll: true });
        if (window.RoamPageMotion) window.RoamPageMotion.reveal(adviceCard, { scope: "panel", distance: 4, duration: 180 });
      } else heading.focus();
    }

    async function run(candidate) {
      if (pending || !candidate || candidate.stops.length < 2) return;
      const { stops, plan } = candidate;
      const controller = new AbortController();
      pending = controller;
      request = candidate;
      submit.disabled = true;
      result.hidden = true;
      fallback.hidden = !draft;
      retry.hidden = true;
      feedback("正在向百度地图核对路线…", true);
      meterProgress.reset({ pending: true });
      meter.hidden = false;
      const timeout = setTimeout(() => controller.abort(), 65000);
      try {
        const comparison = await compareRoutes(stops, plan, {
          signal: controller.signal,
          progress(done, total) {
            if (pending === controller) meterProgress.set(done / total * 96);
          },
        });
        if (pending !== controller) return;
        if (!comparison.best) throw new Error("可核对的路段还不够，可以按所选顺序尝试绘制");
        await meterProgress.set(100);
        if (pending !== controller) return;
        const visits = comparison.best.order.map((index) => {
          const prior = plan.stays?.[stops[index].id];
          return { index, minutes: Trip.lengths.includes(prior) ? prior : Trip.visitLength(stops[index]) };
        });
        showResult(stops, plan, visits, comparison);
      } catch (error) {
        if (pending !== controller) return;
        feedback(controller.signal.aborted ? "路线查询超时，可以重试或按所选顺序绘制"
          : error instanceof TypeError ? "地图暂未连上，可按所选顺序绘制" : error.message);
        fallback.hidden = retry.hidden = false;
      } finally {
        clearTimeout(timeout);
        if (pending === controller) {
          pending = null;
          meter.hidden = true;
          submit.disabled = eligible.length < 2;
        }
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const plan = { city: city.value, date: date.value, mode: mode.value };
      if (matchesSavedDay(plan.date)) {
        const { departure, targetEnd, overnight, stays, roundTrip, startId, returnId } = savedDay;
        const available = savedTrip().filter(publicStop);
        const resolve = (id) => available.find((record) => record.id === id);
        Object.assign(plan, { departure, targetEnd, overnight, stays, lodging: resolve(savedDay.lodging), roundTrip,
          startId, returnId, routeStart: startId ? resolve(startId) ?? null : undefined,
          routeEnd: returnId ? resolve(returnId) ?? null : undefined });
      }
      run({ stops: eligible.slice(0, maxStops), plan });
    });
    city.addEventListener("change", () => { clearResult(); chooseDate(); syncSavedCount(); });
    date.addEventListener("input", () => { clearResult(); syncSavedCount(); });
    mode.addEventListener("change", () => { clearResult(); syncSavedCount(); });
    all.onclick = () => { clearResult(); preferredIds = null; readSaved({ city: city.value, date: date.value }); };
    backButton.onclick = () => { clearResult(); back(); };
    $("[data-trip-ai-order]", fallback).onclick = () => {
      const choice = request;
      if (!choice) return;
      cancel();
      if (!showRoute(choice.stops, choice.plan).added) feedback("地点与当天安排不符，请返回调整");
    };
    retry.onclick = () => run(request);
    result.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-trip-ai-locate]");
      if (!button) return;
      const stop = ordered[Number(button.dataset.tripAiLocate)];
      if (!stop) return;
      locating?.abort();
      const controller = new AbortController();
      locating = controller;
      feedback("正在定位…", true);
      const found = await locate(stop, controller.signal).catch(() => false);
      if (locating !== controller || controller.signal.aborted) return;
      locating = null;
      feedback(found ? "" : "这个地点暂时无法定位");
      if (found) for (const item of result.querySelectorAll("[data-trip-ai-locate]"))
        item.setAttribute("aria-pressed", String(item === button));
    });

    return {
      openSaved, openDraft, cancel,
      refresh() {
        if (!root.hidden && !draft && !pending && result.hidden && !request)
          readSaved({ city: city.value, date: date.value });
      },
      dispose: cancel,
    };
  }
  window.RoamMapTripAI = { mount };
})();
