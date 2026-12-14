/* Statistics occupy the existing sidebar. The calendar uses its own surface in the map workspace. */
(() => {
  "use strict";
  const motion = window.RoamPageMotion;
  const plainClick = event => !event.defaultPrevented && !event.button &&
    !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  const detailCalendar = "#event-detail:not([hidden]) .map-detail-date a[href^='#/calendar']";

  function mount(page, { statsLink, sidebar, stage, searchSlot, onAtlas, onAddress, onScene, onMap, onResume, locateVenue,
    calendarEvent, activityLookup, calendarLookup, getActivityRows, retryActivities, getTrip }) {
    const atlas = window.RoamMobilityMap;
    const navigation = window.RoamNavigation;
    const shell = document.createElement("section");
    shell.className = "map-inline-workspace";
    shell.hidden = true;
    shell.setAttribute("aria-label", "地图工作区");
    shell.innerHTML = `<section class="map-inline-calendar">
        <div class="map-inline-toolbar"><button type="button" class="text-link" data-return-map>
          ${window.Roam.icon("left")}返回活动地图</button></div>
        <div data-calendar-body></div>
      </section>`;
    page.after(shell);
    const calendar = shell.querySelector(".map-inline-calendar");
    const calendarBody = calendar.querySelector("[data-calendar-body]");
    const statsText = statsLink.querySelector("span");
    let active, trigger, statistics, statsKey, mainAddress, destroyCalendar, map, viewport;
    let activityStatus = "loading";
    const getEvents = () => ({ records: getActivityRows(), status: activityStatus });
    let mapCamera, statsCamera, openingAtlas, guideAtlas, atlasVisit, returningFromAtlas;
    let calendarVisit, calendarPreview, returningFromCalendar, waitingForTiles = false;
    const hasCalendarEntry = (state = history.state) => calendarVisit && state?.roamMapCalendar === calendarVisit.key;

    const position = () => viewport?.position() || null;

    function restore(camera) {
      if (camera) viewport?.focus(camera.center, camera.zoom);
    }

    function backFromCalendar(focus, after) {
      if (returningFromCalendar) return;
      returningFromCalendar = { focus, after };
      history.back();
    }

    function leaveAtlas(after) {
      if (returningFromAtlas) return;
      const marker = history.state?.roamMapAtlas;
      if (!guideAtlas && marker?.open && marker.key === atlasVisit?.key) {
        returningFromAtlas = { after };
        history.back();
        return;
      }
      closeSurface(!after, true, true);
      after?.();
    }

    function close(focus = true, restoreAddress = true) {
      if (active === "atlas" && focus && restoreAddress) {
        leaveAtlas();
        return true;
      }
      if (active === "calendar" && restoreAddress && hasCalendarEntry()) {
        backFromCalendar(focus);
        return true;
      }
      return closeSurface(focus, restoreAddress);
    }

    function closeSurface(focus = true, restoreAddress = true, applySelection = false) {
      if (!active) return cancelAtlasRequest();
      const previous = active;
      active = null;
      if (previous === "atlas") {
        // 点进明细或预览讲解时保留原列表，回到活动后才交接筛选。
        const selection = applySelection && !guideAtlas ? statistics.activitySelection() : null;
        statsCamera = position();
        statistics.pause();
        sidebar.hidden = true;
        searchSlot.hidden = true;
        if (restoreAddress) onAddress(mainAddress);
        if (onAtlas(false, selection)) statsKey = atlas.scopeKey(selection.scope);
        else restore(mapCamera);
        mapCamera = null;
      } else {
        calendarPreview = null;
        destroyCalendar?.();
        destroyCalendar = null;
        calendarBody.replaceChildren();
        shell.hidden = true;
        page.hidden = false;
        onResume();
        motion.reveal(page.querySelector(".map-command-bar"), { distance:7, duration:240 });
      }
      if (focus) trigger?.focus({ preventScroll:true });
      return true;
    }

    function openRecord(record, recordLink) {
      if (!record) return false;
      const address = location.hash, base = mainAddress, opener = trigger, controller = statistics, activityCamera = mapCamera;
      const visiblePanel = () => sidebar.querySelector(".mobility-panel:not([hidden]) .mobility-scroll");
      const scroll = visiblePanel()?.scrollTop || 0;
      const anchor = recordLink?.id;
      const resume = () => {
        openAtlas(new URLSearchParams(address.split("?")[1]), { address: base, opener, reuse: controller === statistics, activityCamera });
        const panel = visiblePanel();
        if (!panel) return;
        panel.scrollTop = scroll;
        const target = anchor && document.getElementById(anchor);
        const link = target && panel.contains(target) ? target : panel.querySelector(`[data-catalog-record="${CSS.escape(record.id)}"]`);
        link?.focus({ preventScroll: true });
      };
      return onMap(new URLSearchParams({ event:record.id }), show => {
        close(false);
        show();
      }, { atlasOrigin: { record, address, resume } });
    }

    function restoreGuideAtlas(saved, navigating) {
      if (guideAtlas !== saved) return;
      guideAtlas = null;
      sidebar.removeAttribute("data-guide-atlas-preview");
      if (active === "atlas") closeSurface(false, false);
      statistics?.destroy();
      statistics = saved.controller;
      statsKey = saved.key;
      statsCamera = saved.camera;
      if (saved.dataset) sidebar.dataset.dataset = saved.dataset;
      else delete sidebar.dataset.dataset;
      sidebar.replaceChildren(...saved.panel);
      searchSlot.replaceChildren(...saved.search);
      if (!navigating && saved.open && page.isConnected) openAtlas(saved.open.params, saved.open.options);
    }

    function prepareGuideAtlas({ cleanup }) {
      if (guideAtlas) return;
      const open = active === "atlas" ? {
        params: new URLSearchParams(location.hash.split("?")[1]),
        options: { address: mainAddress, opener: trigger, reuse: true, activityCamera: mapCamera },
      } : null;
      if (open) closeSurface(false, false);
      // Keep the visit's live chart, search draft and filters separate from the example.
      const saved = guideAtlas = {
        controller: statistics, key: statsKey, camera: statsCamera, open,
        panel: [...sidebar.childNodes], search: [...searchSlot.childNodes], dataset: sidebar.dataset.dataset,
      };
      statistics = statsKey = statsCamera = null;
      sidebar.setAttribute("data-guide-atlas-preview", "");
      cleanup.push(({ navigating }) => restoreGuideAtlas(saved, navigating));
    }

    function openAtlas(params, { address = location.hash, opener = statsLink, reuse = false, followLink = false, guide, activityCamera, remember = false } = {}) {
      if (guide?.signal.aborted) return;
      if (guide) {
        prepareGuideAtlas(guide);
        // 本次讲解用固定的公开样本，不改变用户正在浏览的目录。
        params.set("edition", "snapshot");
      }
      if (active === "atlas") return;
      if (remember && ["list", "map"].includes(page.dataset.mobileView)) {
        const key = window.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
        atlasVisit = { key, address };
        history.replaceState({ ...history.state, roamMapAtlas: { key, open: false } }, "");
        navigation.pushPanel(location.href);
        history.replaceState({ ...history.state, roamMapAtlas: { key, open: true } }, "");
        navigation.enter();
      }
      mainAddress = address;
      mapCamera = activityCamera === undefined ? position() : activityCamera;
      trigger = opener;
      active = "atlas";
      onAtlas(true);
      sidebar.hidden = false;
      searchSlot.hidden = false;
      const key = atlas.scopeKey(params);
      const resume = statistics && (reuse || (key === statsKey && (!followLink || statistics.sameScope(params))));
      const savedView = resume && statistics.resume(followLink ? params.get("atlas") : undefined);
      if (!resume) {
        statistics?.destroy();
        statsCamera = null;
        statistics = atlas.mount(sidebar, stage, searchSlot, params, {
          onClose:() => close(), onRecord:openRecord, onAddress, onScene, locateVenue, activityLookup, getEvents, retryActivities, getTrip,
        });
        statsKey = key;
      }
      statistics.useScene(map, viewport, { waiting: waitingForTiles });
      if (savedView) restore(statsCamera);
      sidebar.querySelector("[data-atlas-close]")?.focus({ preventScroll:true });
    }

    function cancelAtlasRequest() {
      if (!openingAtlas) return false;
      openingAtlas = null;
      statsLink.removeAttribute("aria-busy");
      statsText.textContent = "统计";
      return true;
    }

    async function requestAtlas(params, options) {
      const assets = window.RoamAssets;
      if (assets.routeReady("map-atlas")) {
        openAtlas(params, options);
        return;
      }
      const opening = openingAtlas = { hash:location.hash };
      statsLink.setAttribute("aria-busy", "true");
      statsText.textContent = "读取中";
      try {
        await assets.route("map-atlas");
      } catch {
        if (openingAtlas === opening) {
          cancelAtlasRequest();
          window.Roam.toast("统计暂时打不开，点一下统计重试。");
        }
        return;
      }
      if (openingAtlas !== opening) return;
      cancelAtlasRequest();
      if (!page.hidden && opening.hash === location.hash) openAtlas(params, options);
    }

    function showCalendar(visit) {
      const params = new URLSearchParams(visit.href.split("?")[1]);
      destroyCalendar?.();
      destroyCalendar = window.RoamCalendar.mount(calendarBody, {
        params, inline:true, linkedEvent:calendarEvent(params.get("event")),
        lookup:window.RoamActivityLookup.handoff(params.get("q")) || visit.lookup,
        onAddress:href => { visit.href = href; },
        onMapEvent: (link, record) => followMapLink(link, { calendarRecord: record }),
      });
      window.Roam.mountTitleArt(calendarBody);
      active = "calendar";
      trigger = visit.opener;
      shell.hidden = false;
      page.hidden = true;
      shell.scrollTop = 0;
      motion.reveal(calendar.querySelector(".map-inline-toolbar"), { distance:8, duration:260 });
      calendar.querySelector("[data-return-map]").focus({ preventScroll:true });
    }

    function openCalendar(link) {
      cancelAtlasRequest();
      if (active === "atlas") return leaveAtlas(() => openCalendar(link));
      if (active !== "calendar") {
        const key = window.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
        calendarVisit = { key, address:location.hash, opener:link,
          lookup: link.matches(".map-calendar-link") ? calendarLookup?.() : null };
        // Back leaves the calendar before moving out of the underlying map view.
        navigation.rememberPosition(link);
        navigation.pushPanel(location.href);
        history.replaceState({ ...history.state, roamMapCalendar:key }, "");
        navigation.enter();
      }
      calendarVisit.href = link.hash;
      showCalendar(calendarVisit);
    }

    function continueToMap(show, reuseActivity) {
      if (hasCalendarEntry()) {
        if (reuseActivity) {
          backFromCalendar(true, show);
          return;
        }
        const { roamMapCalendar, ...state } = history.state;
        history.replaceState(state, "");
      }
      closeSurface();
      show();
    }

    function followMapLink(link, context) {
      return link.getAttribute("href")?.startsWith("#/map") &&
        onMap(new URLSearchParams(link.hash.split("?")[1]), continueToMap, context);
    }

    const events = new AbortController();
    function abortCalendarPreview(event) {
      if (calendarPreview === event.target) closeSurface(false, false);
    }
    page.addEventListener("roam-guide-calendar", ({ detail: { view, signal } }) => {
      if (view === "event") {
        if (calendarPreview === signal) closeSurface(false, false);
        return;
      }
      if (view !== "calendar" || signal.aborted || active) return;
      const link = page.querySelector(detailCalendar);
      if (!link) return;
      calendarPreview = signal;
      showCalendar({ href: link.hash, opener: link });
      signal.addEventListener("abort", abortCalendarPreview, { once: true, signal: events.signal });
    }, { signal: events.signal });
    window.addEventListener("popstate", event => {
      const after = returningFromAtlas?.after;
      returningFromAtlas = null;
      const marker = event.state?.roamMapAtlas;
      if (marker && marker.key === atlasVisit?.key && !guideAtlas) {
        if (!marker.open && active === "atlas") {
          navigation.enter();
          mainAddress = location.hash;
          closeSurface(!after, true, true);
          atlasVisit.address = location.hash;
          after?.();
          return;
        }
        if (marker.open && !active && ["list", "map"].includes(page.dataset.mobileView)) {
          navigation.enter();
          openAtlas(new URLSearchParams(location.hash.split("?")[1]), { address: atlasVisit.address, reuse: true });
          return;
        }
      }
      const returning = returningFromCalendar;
      returningFromCalendar = null;
      if (calendarPreview) closeSurface(false, false);
      if (hasCalendarEntry(event.state)) {
        // The activity address may have changed when applying a date or an updated venue.
        if (location.hash !== calendarVisit.address) history.replaceState(history.state, "", calendarVisit.address);
        navigation.enter();
        showCalendar(calendarVisit);
      } else if (active === "calendar") {
        const sameView = location.hash === calendarVisit.address;
        if (sameView) navigation.enter();
        closeSurface(sameView && !returning?.after && (returning?.focus ?? true));
        if (sameView && returning?.after) {
          returning.after();
          calendarVisit.address = location.hash;
          calendarVisit.opener = page.querySelector(detailCalendar) || calendarVisit.opener;
          calendarVisit.opener.focus({ preventScroll:true });
        }
      }
    }, { signal:events.signal });
    page.addEventListener("click", event => {
      if (!plainClick(event)) return;
      const link = event.target.closest("a");
      if (link === statsLink) {
        event.preventDefault();
        if (active === "atlas" || openingAtlas) close();
        else requestAtlas(new URLSearchParams(link.hash.split("?")[1]), { remember: true });
      } else if (link?.matches(".map-calendar-link, .map-detail-date a[href^='#/calendar']")) {
        event.preventDefault();
        openCalendar(link);
      } else if ((active === "atlas" || openingAtlas) && event.target.closest(".map-command-links button")) {
        if (active === "atlas") {
          const command = event.target.closest("button");
          event.stopImmediatePropagation();
          leaveAtlas(() => command.click());
        } else cancelAtlasRequest();
      }
    }, { capture:true, signal:events.signal });
    calendar.addEventListener("click", event => {
      if (event.target.closest("[data-return-map]")) { close(); return; }
      if (!plainClick(event)) return;
      const link = event.target.closest("a");
      if (!link) return;
      if (link.hasAttribute("data-calendar-panel")) {
        event.preventDefault();
        openCalendar(link);
      } else if (followMapLink(link)) event.preventDefault();
    }, { signal:events.signal });
    return {
      close, openAtlas:requestAtlas,
      syncActivities(records, snapshot) {
        const cached = snapshot.error || snapshot.stale || ["cached", "unavailable", "idle"].includes(snapshot.status);
        const partial = snapshot.lastError || window.Roam.activityCoverageHint(snapshot);
        activityStatus = cached ? "cached" : partial ? "partial" : "ready";
        statistics?.syncActivities({ records, status: activityStatus });
      },
      openRecord: record => active === "atlas" && openRecord(record),
      atlasOpen: () => active === "atlas",
      fitAtlas() {
        if (active !== "atlas") return false;
        statistics.fit();
        return true;
      },
      useScene(provider, camera, { waiting = false } = {}) {
        map = provider;
        viewport = camera;
        waitingForTiles = waiting;
        if (active === "atlas") mapCamera ||= position();
        statistics?.useScene(map, viewport, { waiting });
      },
      destroy() {
        cancelAtlasRequest();
        events.abort();
        if (guideAtlas) restoreGuideAtlas(guideAtlas, true);
        statistics?.destroy();
        destroyCalendar?.();
        shell.remove();
      },
    };
  }

  window.RoamMapInlineTools = { mount };
})();
