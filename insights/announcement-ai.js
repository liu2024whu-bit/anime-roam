/* Summarize the selected public announcement with the local MaaS endpoint. */
(() => {
  "use strict";

  const panels = new WeakMap();
  const endpoint = "/api/announcement-ai";
  const recordId = /^[a-f0-9]{14}$/;
  const canRead = (id) => typeof id === "string" && recordId.test(id);
  const normalize = (value) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

  async function read(id, signal, sourceOnly = false) {
    if (!canRead(id)) throw new Error("这条公告暂不可用");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sourceOnly ? { id, mode: "source" } : { id }),
      signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(18000)]),
    }).catch(() => { throw new Error("暂时连不上公告助手，可以再试一次"); });
    const data = await response.json().catch(() => null);
    if (!response.ok || typeof data?.summary !== "string" ||
        !Array.isArray(data.events) || !Array.isArray(data.checks)) {
      throw new Error(typeof data?.error === "string" ? data.error : "这次没整理成功，可以再试一次");
    }
    return data;
  }

  function publicLink(value) {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
    } catch {
      return "";
    }
  }

  function paragraph(parent, value) {
    const element = document.createElement("p");
    element.textContent = value;
    parent.append(element);
    return element;
  }

  function dateTerms(value) {
    const match = String(value || "").match(/^(\d{4})-(\d\d)-(\d\d)$/);
    if (!match) return [value];
    const [, year, month, day] = match;
    const shortDate = Number(month) + "月" + Number(day) + "日";
    return [value, shortDate, year + "年" + shortDate, Number(month) + "/" + Number(day)];
  }

  const datePattern = /(?<!\d)(?:(\d{4})年\s*)?(\d{1,2})月\s*(\d{1,2})(?:日|号)?(?!\d)|(?<![\d/-])(?:(\d{4})[-/](\d{1,2})[-/](\d{1,2})|(\d{1,2})\/(\d{1,2}))(?![\d/-])/gu;

  function readDates(text) {
    const dates = [];
    const rest = String(text || "").normalize("NFKC").replace(datePattern,
      (_, year, month, day, isoYear, isoMonth, isoDay, shortMonth, shortDay) => {
        const suffix = "-" + (month || isoMonth || shortMonth).padStart(2, "0") +
          "-" + (day || isoDay || shortDay).padStart(2, "0");
        const explicit = year || isoYear;
        dates.push(window.RoamCalendarModel.validDate((explicit || "2000") + suffix)
          ? { year: explicit, suffix } : null);
        return " ";
      });
    return { dates, rest };
  }

  function includesDate({ year, suffix }, [start, end]) {
    if (year) return start <= year + suffix && year + suffix <= end;
    const first = Number(start.slice(0, 4));
    const last = Math.min(Number(end.slice(0, 4)), first + 8);
    for (let current = first; current <= last; current++) {
      const date = String(current).padStart(4, "0") + suffix;
      if (start <= date && date <= end && window.RoamCalendarModel.validDate(date)) return true;
    }
    return false;
  }

  function publishedEvents(item) {
    if (!Array.isArray(item.eventCandidates)) return [];
    return item.eventCandidates.filter((row) => row?.status === "ready" && row.start && (row.venue || row.city));
  }

  function verifiedOccurrences(items) {
    const dates = window.RoamCalendarModel;
    const events = new Map();
    for (const row of items.flatMap(publishedEvents)) {
      if (!dates.validDate(row.start) || !dates.validDate(row.end) || row.start > row.end) continue;
      const identity = [normalize(row.title), normalize(row.city), normalize(row.venue), row.start, row.end].join("|");
      if (!events.has(identity)) events.set(identity, row);
    }
    return [...events.values()];
  }

  function groupNotices(items) {
    const buckets = new Map(), seen = new Set(), groups = [];
    const hasWork = (item) => Boolean(item.work && !["general", "other"].includes(item.work));
    const eligible = [];
    for (const item of items) {
      if (typeof item?.title !== "string" || !item.title.trim() || !canRead(item.id) || seen.has(item.id)) continue;
      const link = publicLink(item.url);
      if (!link) continue;
      seen.add(item.id);
      eligible.push({ ...item, link });
    }
    eligible.sort((a, b) => String(b.published || "").localeCompare(String(a.published || "")) ||
      Number(hasWork(b)) - Number(hasWork(a)));
    for (const item of eligible) {
      const headline = item.title.normalize("NFKC").replace(/\s+/gu, " ").trim();
      // Short recurring titles and undated records are kept as separate announcements.
      const key = window.RoamCalendarModel.validDate(item.published) && headline.length >= 12
        ? item.published + "\n" + headline : item.id;
      const bucket = buckets.get(key) || [];
      const compatible = bucket.filter(([first]) => !hasWork(first) || !hasWork(item) || first.work === item.work);
      if (compatible.length === 1) compatible[0].push(item);
      else {
        const group = [item];
        groups.push(group);
        bucket.push(group);
        buckets.set(key, bucket);
      }
    }
    return groups;
  }

  function indexed(item, title) {
    const events = Array.isArray(item.eventCandidates) ? item.eventCandidates : [];
    const context = [title, item.series, item.category, item.source, item.city, item.venue,
      ...(Array.isArray(item.keywords) ? item.keywords : []),
      ...dateTerms(item.published), ...dateTerms(item.eventStart), ...dateTerms(item.eventEnd),
      ...events.flatMap((row) => [row?.title, row?.city, row?.venue, ...dateTerms(row?.start), ...dateTerms(row?.end)]),
    ].map(normalize).filter(Boolean);
    const validDate = window.RoamCalendarModel.validDate;
    const ranges = [[item.published, item.published], [item.eventStart, item.eventEnd || item.eventStart],
      ...publishedEvents(item).map(({ start, end }) => [start, end || start]),
    ].filter(([start, end]) => validDate(start) && validDate(end) && start <= end);
    const mentioned = readDates([item.title, item.excerpt].filter(Boolean).join("\n")).dates.filter(Boolean);
    return { title: normalize(item.title), context, excerpt: normalize(item.excerpt), ranges, mentioned };
  }

  function matches(records, query) {
    const phrase = normalize(query);
    if (!phrase) return [...records];
    const { dates, rest } = readDates(query);
    const words = rest.trim().split(/\s+/).map(normalize).filter(Boolean);
    return [...records].flatMap((item) => {
      const { title, context, excerpt, ranges, mentioned } = item.search;
      if (!dates.every((date) => date && (ranges.some((span) => includesDate(date, span)) ||
          mentioned.some((value) => value.suffix === date.suffix && (!date.year || value.year === date.year))))) return [];
      const fields = [title, ...context];
      if (!words.every((word) => fields.some((field) => field.includes(word)) || excerpt.includes(word))) return [];
      const rank = title === phrase ? 5
        : title.includes(phrase) ? 4
        : words.length && words.every((word) => title.includes(word)) ? 3
        : context.some((field) => field.includes(phrase)) ? 2
        : words.every((word) => fields.some((field) => field.includes(word))) ? 1
        : 0;
      return [{ item, rank }];
    }).sort((a, b) => b.rank - a.rank).map(({ item }) => item);
  }

  function renderEvents(list, events) {
    const seen = new Set();
    list.replaceChildren();
    for (const { city, venue, start, end } of events) {
      const address = [city, venue].filter(Boolean).join(" · ");
      const dates = end && start !== end ? start + " 至 " + end : start;
      const key = address + "\n" + dates;
      if (seen.has(key)) continue;
      seen.add(key);
      const event = document.createElement("li");
      const place = document.createElement("strong");
      place.textContent = address;
      const date = document.createElement("small");
      date.textContent = dates;
      event.append(place, date);
      const Language = window.RoamMapLanguage;
      if (city && Language.publicQuery(city) && Language.publicQuery(venue)) {
        const map = document.createElement("button");
        map.type = "button";
        map.className = "lab-link lab-reading-map-action";
        map.textContent = "把场馆带到地图";
        map.onclick = () => window.RoamToolFlow.open("geoai", map, (tool) => tool.openVenue({ city, venue, start }));
        event.append(map);
      }
      list.append(event);
    }
  }

  function create(panel) {
    const { esc, contentWork, motion } = window.Roam;
    const narrow = matchMedia("(max-width: 760px)");
    const pageSize = 6;
    const picker = panel.querySelector(".lab-notice-picker");
    const pickerToggle = picker.querySelector("summary");
    const input = panel.querySelector("#announcement-query");
    const list = panel.querySelector("#announcement-matches");
    const count = panel.querySelector("[data-match-count]");
    const more = panel.querySelector("[data-more]");
    const empty = panel.querySelector("[data-no-matches]");
    const searchHelp = panel.querySelector("[data-search-help]");
    const clear = panel.querySelector("[data-clear]");
    const button = panel.querySelector("[data-explain]");
    const availability = panel.querySelector("[data-availability]");
    const summary = panel.querySelector("#announcement-summary");
    const source = panel.querySelector("[data-source]");
    const related = panel.querySelector("[data-related-sources]");
    const sourceList = related.querySelector("ul");
    const original = panel.querySelector("#announcement-original");
    const readingDocument = original.querySelector(".lab-reading-document");
    const readingEmpty = panel.querySelector("[data-reading-empty]");
    const meta = panel.querySelector("[data-reading-meta]");
    const title = panel.querySelector("#announcement-ai-title");
    const excerpt = panel.querySelector("[data-excerpt]");
    const schedule = panel.querySelector("[data-schedule]");
    const scheduleEvents = panel.querySelector("[data-schedule-events]");
    const status = panel.querySelector("[data-status]");
    const result = panel.querySelector("[data-result]");
    const retry = panel.querySelector("[data-retry-explanation]");
    const summaryTitle = panel.querySelector("#announcement-summary-title");
    const provider = summary.querySelector(".ai-response-provider");
    input.disabled = false;
    let records = new Map(), groupFor = new Map(), selected = "", shown = pageSize, previousPreferred, onSelect;
    let available = null;
    let request = null;
    let model = "";

    function controls() {
      button.disabled = !selected || available === null;
      button.setAttribute("aria-disabled", String(request !== null || button.disabled));
      button.textContent = request ? "正在整理…" : available === false ? "查看原文要点" : "用武大 AI 解读";
      availability.hidden = available !== false;
    }

    function choose(item) {
      const id = item?.id || "";
      const changingNotice = selected && id !== selected;
      if (id !== selected) {
        request?.abort();
        request = null;
        delete status.dataset.pending;
        delete summary.dataset.state;
        result.replaceChildren();
        summary.hidden = true;
        retry.hidden = true;
        selected = id;
      }
      original.hidden = !item;
      readingEmpty.hidden = Boolean(item);
      pickerToggle.textContent = item ? "换一则公告" : "查找公告";
      controls();
      if (!item) return;
      meta.textContent = [item.published && "发布于 " + item.published, item.source].filter(Boolean).join(" · ");
      meta.hidden = !meta.textContent;
      title.textContent = item.title;
      const extract = typeof item.excerpt === "string" ? item.excerpt.trim() : "";
      excerpt.textContent = extract === item.title ? "" : extract;
      excerpt.hidden = !excerpt.textContent;
      const events = publishedEvents(item);
      schedule.hidden = events.length === 0;
      renderEvents(scheduleEvents, events);
      source.href = item.link;
      source.title = item.title;
      if (changingNotice) related.open = false;
      const links = new Map();
      for (const entry of groupFor.get(id) || []) {
        if (entry.link !== item.link) links.set(entry.link, entry.source || new URL(entry.link).hostname);
      }
      sourceList.replaceChildren(...Array.from(links, ([href, label]) => {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = label;
        li.append(link);
        return li;
      }));
      related.hidden = links.size === 0;
      if (changingNotice) window.RoamPageMotion.reveal(readingDocument, { scope: "panel", distance: 10, duration: 240 });
    }

    function draw() {
      const searching = Boolean(normalize(input.value));
      const rows = new Map();
      for (const item of matches(records.values(), input.value)) {
        const key = groupFor.get(item.id);
        if (!rows.has(key) || item.id === selected) rows.set(key, item);
      }
      const results = [...rows.values()];
      if (!searching) {
        const current = results.findIndex((item) => item.id === selected);
        if (current >= pageSize) results.unshift(...results.splice(current, 1));
      }
      count.textContent = results.length ? `${results.length} 则公告` :
        records.size ? "没有匹配的公告" : "这个筛选下暂无公告";
      empty.hidden = results.length > 0;
      searchHelp.textContent = searching && records.size ? "试试更短的作品名、日期或地点。" : "";
      clear.hidden = input.value === "";
      more.hidden = results.length <= shown;
      list.innerHTML = results.slice(0, shown).map((item) => `<li>
        <button type="button" data-notice="${item.id}"${item.id === selected ? ' aria-current="true"' : ""}>
          <span class="lab-notice-meta">${esc([item.published, item.source].filter(Boolean).join(" · "))}</span>
          <strong>${esc(item.title)}</strong>
        </button></li>`).join("");
    }

    function showSummary(data) {
      provider.textContent = data.kind === "source" ? "原文核对" : "武大 AI";
      summaryTitle.textContent = data.kind === "source" ? "原文要点" : "解读结果";
      result.replaceChildren();
      paragraph(result, data.summary).className = "lab-summary-lead";
      if (data.published && data.published !== records.get(selected)?.published) {
        paragraph(result, "发布于 " + data.published);
      }
      if (data.events.length && schedule.hidden) {
        const caption = document.createElement("h3");
        caption.className = "lab-summary-subhead";
        caption.textContent = "原文场次";
        result.append(caption);
        const list = document.createElement("ul");
        list.className = "lab-reading-events";
        renderEvents(list, data.events);
        result.append(list);
      }
      if (data.checks.length) {
        const check = paragraph(result, "回原文核对 · " + data.checks.join("、"));
        check.className = "lab-summary-checks";
      }
      const modelName = data.kind === "source" ? "" : data.model || model;
      if (modelName) paragraph(result, "模型 · " + modelName).className = "ai-response-meta";
    }

    function search() {
      shown = pageSize;
      draw();
      list.scrollTop = 0;
    }
    input.addEventListener("input", (event) => { if (!event.isComposing) search(); });
    input.addEventListener("compositionend", search);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) list.querySelector("button")?.click();
    });
    clear.onclick = () => {
      input.value = "";
      search();
      input.focus();
    };
    more.onclick = () => {
      const previous = shown;
      shown += pageSize;
      draw();
      list.children[previous]?.querySelector("button")?.focus();
    };
    list.onclick = (event) => {
      const row = event.target.closest("[data-notice]");
      const item = row && records.get(row.dataset.notice);
      if (!item) return;
      choose(item);
      list.querySelector("[aria-current]")?.removeAttribute("aria-current");
      row.setAttribute("aria-current", "true");
      onSelect?.(item.id);
      previousPreferred = item.id;
      if (narrow.matches) {
        picker.open = false;
        title.focus({ preventScroll: true });
      }
      const heading = title.getBoundingClientRect();
      if (heading.top < 0 || heading.bottom > innerHeight) {
        title.scrollIntoView({ block: "nearest", behavior: motion.matches ? "instant" : "smooth" });
      }
    };
    narrow.addEventListener("change", () => { if (!narrow.matches) picker.open = true; });

    async function explain() {
      const item = records.get(selected);
      if (!item || available === null || request) return;
      const pending = new AbortController();
      request = pending;
      controls();
      result.replaceChildren();
      summary.hidden = false;
      retry.hidden = true;
      summary.dataset.state = "pending";
      summaryTitle.textContent = available ? "解读结果" : "原文要点";
      provider.textContent = available ? "武大 AI" : "原文核对";
      status.hidden = false;
      status.dataset.pending = "";
      status.textContent = "正在整理公告要点…";
      const position = summaryTitle.getBoundingClientRect();
      summaryTitle.focus({ preventScroll: true });
      if (position.top < 0 || position.bottom > innerHeight)
        summaryTitle.scrollIntoView({ block: "nearest", behavior: motion.matches ? "instant" : "smooth" });
      try {
        const data = await read(item.id, pending.signal, available === false);
        if (request !== pending || !panel.isConnected) return;
        showSummary(data);
        summary.dataset.state = "ready";
        status.hidden = true;
        window.RoamPageMotion.reveal(result, { scope: "panel", distance: 6, duration: 200 });
      } catch (error) {
        if (request === pending && panel.isConnected) {
          status.textContent = error.message || "这次没整理成功，可以再试一次";
          summary.dataset.state = "error";
          retry.hidden = false;
        }
      } finally {
        if (request === pending) {
          request = null;
          delete status.dataset.pending;
          controls();
        }
      }
    }
    button.onclick = retry.onclick = explain;

    fetch(endpoint, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        available = data?.available === true;
        if (typeof data?.model === "string") model = data.model;
      })
      .catch(() => { available = false; })
      .finally(() => {
        if (!panel.isConnected) return;
        controls();
      });

    return (items, { preferredId, select }) => {
      onSelect = select;
      records = new Map();
      groupFor = new Map();
      for (const group of groupNotices(items)) {
        for (const item of group) {
          records.set(item.id, { ...item, search: indexed(item, contentWork(item.work)?.title) });
          groupFor.set(item.id, group);
        }
      }
      choose(records.get(preferredId) || records.get(selected) || records.values().next().value);
      if (preferredId !== previousPreferred && records.has(preferredId)) {
        input.value = "";
        shown = pageSize;
        if (narrow.matches) picker.open = false;
      }
      if (!selected) picker.open = true;
      previousPreferred = preferredId;
      draw();
    };
  }

  function mount(container, items, options) {
    if (!container) return;
    if (!panels.has(container)) panels.set(container, create(container));
    panels.get(container)(items, options);
  }

  window.RoamAnnouncementAI = { mount, read, canRead, groupNotices, verifiedOccurrences };
})();
