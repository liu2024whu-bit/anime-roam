/* Connect public work information to confirmed activity dates and places. */
(() => {
  "use strict";

  const A = window.Roam;
  const calendar = window.RoamCalendarModel;
  const normalize = (name) => String(name || "").normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

  function confirmedWork(id, events) {
    if (!/^[1-9]\d{0,8}$/.test(String(id))) return null;
    const event = events.find(row => row.verified === true && row.work === `bgm-${id}` &&
      typeof row.workTitle === "string" && row.workTitle.trim());
    return event ? { id: Number(id), title: event.workTitle } : null;
  }

  function select(item, events, today) {
    const work = window.RoamCharacterSearch.workKey(item);
    const names = new Set([item.title, item.original].map(normalize).filter(name => name.length >= 2));
    const rows = events.filter((event) => window.RoamMapState.publicEventId(event?.id) && typeof event.title === "string" && event.title.trim() &&
      !calendar.eventChange(event) && calendar.validDate(event.start) && calendar.validDate(event.end) &&
      event.start <= event.end && (event.work === `bgm-${item.id}` || (work && event.work === work) ||
        [event.workTitle, ...(event.keywords || [])].some(name => names.has(normalize(name)))));
    const next = rows.map(event => ({ event, day: calendar.firstOpenDay(event, today, event.end) }))
      .filter(({ day }) => day)
      .sort((a, b) => a.day.localeCompare(b.day) || b.event.start.localeCompare(a.event.start));
    if (next.length) return { heading: "线下活动", events: next.slice(0, 2).map(({ event }) => event) };
    const previous = rows.filter(event => event.end < today).sort((a, b) => b.end.localeCompare(a.end));
    return { heading: previous.length ? "往期活动" : "线下活动", events: previous.slice(0, 2) };
  }

  function mount(host, signal) {
    const { esc, icon } = A;
    const today = A.today();
    let item, mapHref, rendered;
    let events = A.D.events, requested = false;
    function draw() {
      const { heading, events: picks } = select(item, events, today);
      const markup = `<header class="subject-outing-heading"><h2>${heading}</h2><a class="subject-activity-link" href="${esc(mapHref)}">${icon("map")} 在地图查活动 ${icon("right")}</a></header>
        ${picks.length ? `<ul class="subject-outing-list">${picks.map(event => {
          const date = calendar.rangeText(event.start, event.end, { year: event.start.slice(0, 4) !== today.slice(0, 4) });
          const info = [event.city, event.venue].filter(Boolean).join(" · ");
          const href = "#/map?" + new URLSearchParams({ city: event.city, event: event.id });
          return `<li><a href="${esc(href)}"><span class="subject-outing-date">${icon("calendar")} ${esc(date)}</span>
            <strong>${esc(event.title)}</strong><span class="subject-outing-place">${esc(info)}</span>${icon("right")}</a></li>`;
        }).join("")}</ul>` : ""}`;
      if (markup === rendered) return;
      const active = host.contains(document.activeElement) && document.activeElement.getAttribute("href");
      host.innerHTML = rendered = markup;
      host.hidden = false;
      if (active) {
        const replacement = [...host.querySelectorAll("a")].find(link => link.getAttribute("href") === active);
        (replacement || host.querySelector("a")).focus({ preventScroll: true });
      }
    }

    return function update(work, href) {
      if (!href || signal.aborted) return;
      item = work;
      mapHref = href;
      draw();
      if (requested) return;
      requested = true;
      A.loadActivitiesWithSchedules().then(snapshot => {
        if (signal.aborted || !host.isConnected) return;
        events = window.RoamEventCatalog.fromSnapshot(A.D.events, snapshot);
        draw();
      });
    };
  }

  window.RoamSubjectOutings = { mount, select, confirmedWork };
})();
