/* Summarize the selected public announcement with the local MaaS endpoint. */
(() => {
  "use strict";

  const panels = new WeakMap();
  const endpoint = "/api/announcement-ai";
  const recordId = /^[a-f0-9]{14}$/;
  const canRead = (id) => typeof id === "string" && recordId.test(id);
  const normalize = (value) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const originalLanguages = new Map([["en", "英文原文"], ["ja", "日文原文"]]);
  const clippedScheduleLine = /(?:\n\s*\p{Extended_Pictographic}?|\s+[📍📌])\uFE0F?\s*(?:地点|场馆|地址)[:：][^\r\n]*(?:展期|日期|时间)[:：][^\r\n]*(?:…|\.{2,})\s*$/u;

  async function serviceStatus(signal) {
    const deadline = AbortSignal.timeout(4000);
    const response = await fetch(endpoint, {
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    return response.ok ? response.json() : null;
  }

  async function read(id, signal, sourceOnly = false, sourceURL) {
    if (!canRead(id)) throw new Error("这条公告暂不可用");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sourceOnly ? { id, mode: "source" } : { id }),
      signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(18000)]),
    }).catch(() => { throw new Error("暂时连不上公告助手，可以再试一次"); });
    const data = await response.json().catch(() => null);
    const expectedKind = data?.kind === "source" || (!sourceOnly && data?.kind === "ai");
    if (!response.ok || !expectedKind || typeof data?.summary !== "string" ||
        !Array.isArray(data.events) || !Array.isArray(data.checks)) {
      throw new Error(typeof data?.error === "string" ? data.error : "这次没整理成功，可以再试一次");
    }
    const expectedSource = sourceURL && publicLink(sourceURL);
    if (sourceURL && (!expectedSource || publicLink(data.source?.url) !== expectedSource)) {
      throw new Error("回传的公告与所选来源不符，可以重试");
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

  function nextSchedule(item, today) {
    const { validDate } = window.RoamCalendarModel;
    let next;
    for (const row of publishedEvents(item)) {
      const end = row.end || row.start;
      if (!validDate(row.start) || !validDate(end) || end < today || end < row.start) continue;
      if (!next || row.start < next.start) next = row;
    }
    return next;
  }

  function catalogSchedules(events) {
    const { validDate, eventChange } = window.RoamCalendarModel;
    const bySource = new Map();
    for (const event of events) {
      const source = publicLink(event.source);
      if (!source || event.verified !== true || !event.city || !event.venue ||
          !window.RoamMapState.publicEventId(event.id) || eventChange(event) ||
          !validDate(event.start) || !validDate(event.end) || event.start > event.end) continue;
      const rows = bySource.get(source) || [];
      rows.push({ status: "ready", catalogId: event.id, title: event.title, city: event.city,
        venue: event.venue, start: event.start, end: event.end, closedDates: event.closedDates });
      bySource.set(source, rows);
    }
    const slot = (row) => [normalize(row.city).replace(/市$/, ""), normalize(row.venue),
      row.start, row.end || row.start].join("|");
    return (item) => {
      const confirmed = bySource.get(item.link);
      if (!confirmed) return item.eventCandidates;
      const slots = new Set(confirmed.map(slot));
      const extracted = Array.isArray(item.eventCandidates) ? item.eventCandidates : [];
      return [...confirmed, ...extracted.filter((row) => row && !slots.has(slot(row)))];
    };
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

  function publicationWindow(items, requestedWeek) {
    const { iso, weekStart } = window.RoamCalendarModel;
    const dated = groupNotices(items).map((records) => ({
      records, week: weekStart(records[0].published),
      keywords: new Set(records.flatMap((item) => Array.isArray(item.keywords) ? item.keywords : [])),
    })).filter((entry) => entry.week);
    const counts = new Map();
    for (const { week } of dated) counts.set(week, (counts.get(week) || 0) + 1);
    const weeks = [...counts.keys()].sort().reverse();
    const selected = requestedWeek && weekStart(requestedWeek) === requestedWeek ? requestedWeek : "";
    if (!weeks.length) return { weeks, counts, selected, visible: [], topicGroups: [] };
    function offset(key, days) {
      const date = new Date(key + "T12:00:00");
      date.setDate(date.getDate() + days);
      return iso(date);
    }
    const outsideRecent = selected && (selected < offset(weeks[0], -49) || selected > weeks[0]);
    const lastWeek = outsideRecent ? selected : weeks[0];
    const firstWeek = offset(lastWeek, -49);
    const visible = dated.filter(({ week }) => firstWeek <= week && week <= lastWeek);
    const trend = Array.from({ length: 8 }, (_, index) => {
      const key = offset(firstWeek, 7 * index);
      return { key, count: counts.get(key) || 0, label: key.slice(5).replace("-", "/") };
    });
    const topicGroups = selected ? visible.filter(({ week }) => week === selected) : visible;
    return { weeks, counts, selected, firstWeek, endDate: offset(lastWeek, 6), trend, visible, topicGroups };
  }

  // The same grouped notices back the ranking and the co-occurrences. A repost adds no extra count.
  function keywordStats(groups) {
    const counts = new Map();
    for (const { keywords } of groups) {
      for (const keyword of keywords) {
        if (typeof keyword === "string" && keyword.trim()) counts.set(keyword, (counts.get(keyword) || 0) + 1);
      }
    }
    const topics = [...counts].map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-CN")).slice(0, 8);
    const nodes = topics.slice(0, 6);
    const links = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const source = nodes[i].label, target = nodes[j].label;
        const count = groups.filter(({ keywords }) => keywords.has(source) && keywords.has(target)).length;
        if (count) links.push({ source, target, value: count });
      }
    }
    const connected = new Set(links.flatMap(link => [link.source, link.target]));
    return { topics, network: { nodes: nodes.filter(node => connected.has(node.label)), links } };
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
    const extra = document.createElement("ul");
    extra.className = "lab-reading-events";
    list.replaceChildren();
    for (const { city, venue, start, end, catalogId, closedDates } of events) {
      const address = [city, venue].filter(Boolean).join(" · ");
      const dates = window.RoamCalendarModel.rangeText(start, end || start, { year: true });
      const key = address + "\n" + dates;
      if (seen.has(key)) continue;
      seen.add(key);
      const event = document.createElement("li");
      const place = document.createElement("strong");
      place.textContent = address;
      const date = document.createElement("small");
      date.textContent = closedDates?.length ? dates + " · 展期内有闭馆日" : dates;
      event.append(place, date);
      const Language = window.RoamMapLanguage;
      const publicCity = Language.publicQuery(city), publicVenue = Language.publicQuery(venue);
      if (window.RoamMapState.publicEventId(catalogId)) {
        const map = document.createElement("a");
        map.href = "../index.html#/map?" + new URLSearchParams({ event: catalogId, city });
        map.className = "lab-link lab-reading-map-action";
        map.textContent = "在地图上看";
        event.append(map);
      } else if (publicCity && publicVenue) {
        const map = document.createElement("a");
        map.href = "../index.html#/map?" + new URLSearchParams({ city: publicCity, layer: "search", q: publicVenue });
        map.className = "lab-link lab-reading-map-action";
        map.textContent = "在地图核对场馆";
        map.onclick = (event) => {
          if (event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const destination = window.RoamGeoDraft.stageMap({ city: publicCity, targets: [publicVenue],
            date: start, mode: "walk", intent: "search" });
          if (!destination) return;
          event.preventDefault();
          window.RoamNavigation.go("../index.html" + destination, map);
        };
        event.append(map);
      }
      (seen.size <= 4 ? list : extra).append(event);
    }
    if (extra.childElementCount) {
      const row = document.createElement("li");
      row.className = "lab-reading-more-events";
      const disclosure = document.createElement("details");
      const toggle = document.createElement("summary");
      toggle.textContent = "其余 " + extra.childElementCount + " 场";
      disclosure.append(toggle, extra);
      row.append(disclosure);
      list.append(row);
    }
  }

  function create(panel) {
    const { D, esc, contentWork, motion, announcementCopy, today } = window.Roam;
    const { rangeText } = window.RoamCalendarModel;
    const schedulesFor = catalogSchedules(D.events);
    const currentYear = today().slice(0, 4);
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
    const originalNotes = panel.querySelector("[data-original-notes]");
    const availability = panel.querySelector("[data-availability]");
    const recheck = panel.querySelector("[data-recheck-ai]");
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
    const failureActions = panel.querySelector("[data-summary-actions]");
    const retry = panel.querySelector("[data-retry-explanation]");
    const readSource = panel.querySelector("[data-explain-source]");
    const summaryTitle = panel.querySelector("#announcement-summary-title");
    const provider = summary.querySelector(".ai-response-provider");
    input.disabled = false;
    let records = new Map(), groupFor = new Map(), selected = "", shown = pageSize, previousPreferred, onSelect, onSearch;
    let available = null;
    let request = null, probe = null;
    let retrySourceOnly = false;
    let model = "";

    function controls() {
      const sourcePrimary = available === false;
      const sourcePending = request?.sourceOnly === true;
      const primaryBusy = sourcePrimary ? sourcePending : request && !sourcePending;
      button.disabled = !selected || available === null;
      button.setAttribute("aria-disabled", String(button.disabled || Boolean(sourcePrimary ? sourcePending : request)));
      button.textContent = primaryBusy ? (sourcePending ? "正在整理原文…" : "正在解读…")
        : sourcePrimary ? "查看原文要点" : "用武大 AI 解读";
      originalNotes.disabled = !selected || sourcePending;
      originalNotes.hidden = sourcePrimary || (!failureActions.hidden && !readSource.hidden);
      originalNotes.textContent = sourcePending && !sourcePrimary ? "正在整理原文…" : "查看原文要点";
      availability.hidden = !sourcePrimary;
      recheck.setAttribute("aria-disabled", String(Boolean(probe)));
      recheck.textContent = probe ? "正在检查…" : "重新检查";
      retry.disabled = !retrySourceOnly && available !== true;
    }

    async function checkService() {
      if (probe) return;
      const checking = probe = new AbortController();
      controls();
      let info;
      try {
        info = await serviceStatus(checking.signal);
      } catch {
        info = null;
      }
      if (probe !== checking || !panel.isConnected) return;
      probe = null;
      available = info?.available === true;
      model = available && typeof info.model === "string" ? info.model : "";
      const restoreFocus = available && document.activeElement === recheck;
      controls();
      if (restoreFocus) button.focus({ preventScroll: true });
    }

    function markOffline() {
      probe?.abort();
      probe = null;
      available = false;
      controls();
    }

    function choose(item) {
      const id = item?.id || "";
      const changed = id !== selected;
      const changingNotice = Boolean(selected && changed);
      if (changed) {
        request?.controller.abort();
        request = null;
        delete status.dataset.pending;
        delete summary.dataset.state;
        result.replaceChildren();
        summary.hidden = true;
        failureActions.hidden = true;
        selected = id;
      }
      original.hidden = !item;
      readingEmpty.hidden = Boolean(item);
      pickerToggle.textContent = item ? "换一则公告" : "查找公告";
      controls();
      if (!item) return;
      const publication = rangeText(item.published, item.published, { year: true });
      const originalLabel = originalLanguages.get(item.language);
      meta.textContent = [publication, item.source, originalLabel].filter(Boolean).join(" · ");
      meta.hidden = !meta.textContent;
      for (const node of [title, excerpt]) {
        if (originalLabel) node.lang = item.language;
        else node.removeAttribute("lang");
      }
      title.textContent = item.copy.heading;
      const events = publishedEvents(item);
      const linked = item.titleKind === "excerpt" && events.some((event) => event.catalogId);
      excerpt.textContent = linked ? item.copy.excerpt.replace(clippedScheduleLine, "").trimEnd() : item.copy.excerpt;
      excerpt.hidden = !excerpt.textContent;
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
      if (changed) {
        const cached = history.state?.roamNoticeReading;
        if (cached?.id === id && cached.url === item.link) showReading(cached.data, cached.fallback);
      }
      if (changingNotice) window.RoamPageMotion.unfold(readingDocument);
    }

    function eventLine({city, venue, start, end = start}) {
      const dates = rangeText(start, end || start);
      const crossYear = dates && end && start.slice(0, 4) !== end.slice(0, 4);
      const interval = crossYear ? [start, end].map(day => day.replaceAll("-", ".")).join(" – ") : dates;
      return [city || venue, interval].filter(Boolean).join(" · ");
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
        results.sort((a,b) => Number(Boolean(b.upcoming)) - Number(Boolean(a.upcoming)));
        const current = results.findIndex((item) => item.id === selected);
        if (current >= pageSize) results.unshift(...results.splice(current, 1));
      }
      count.textContent = results.length ? `${results.length} 则公告` :
        records.size ? "没有匹配的公告" : "这个筛选下暂无公告";
      empty.hidden = results.length > 0;
      searchHelp.textContent = searching && records.size ? "可以换个关键词，或试试日期、场馆名。" : "";
      clear.hidden = input.value === "";
      more.hidden = results.length <= shown;
      list.innerHTML = results.slice(0, shown).map((item) => `<li>
        <button type="button" data-notice="${item.id}"${item.id === selected ? ' aria-current="true"' : ""}>
          <span class="lab-notice-meta" title="${esc(item.source)}">${esc([rangeText(item.published, item.published, {
            year: item.published?.slice(0, 4) !== currentYear,
          }), item.publisher].filter(Boolean).join(" · "))}</span>
          <strong${originalLanguages.has(item.language) ? ` lang="${item.language}"` : ""}>${esc(item.copy.heading)}</strong>
          ${item.upcoming ? `<span class="lab-notice-date">${esc(eventLine(item.upcoming))}</span>` : ""}
        </button></li>`).join("");
    }

    function showSummary(data) {
      provider.textContent = data.kind === "source" ? "原文核对" : "武大 AI";
      summaryTitle.textContent = data.kind === "source" ? "原文要点" : "解读结果";
      result.replaceChildren();
      const confirmedSchedule = publishedEvents(records.get(selected)).some(({ catalogId }) => catalogId);
      let lead = data.summary;
      if (data.kind === "source" && !data.events.length) {
        lead = confirmedSchedule
          ? "已核对这场活动的日期和场馆，见上方。" : "这则公告暂无已核对的线下场次。";
      }
      if (data.kind === "ai" && confirmedSchedule && !data.events.length)
        paragraph(result, "已核对的展期和场馆见上方。").className = "lab-reading-meta";
      paragraph(result, lead).className = "lab-summary-lead";
      if (data.published && data.published !== records.get(selected)?.published) {
        const publication = rangeText(data.published, data.published, { year: true });
        if (publication) paragraph(result, publication + "发布");
      }
      if (data.events.length && schedule.hidden) {
        const caption = document.createElement("h3");
        caption.className = "lab-summary-subhead";
        caption.textContent = "日期与场馆";
        result.append(caption);
        const list = document.createElement("ul");
        list.className = "lab-reading-events";
        renderEvents(list, data.events);
        result.append(list);
      }
      if (data.checks.length) {
        const check = paragraph(result, "可以打开原文核对" + data.checks.join("、") + "。");
        check.className = "lab-summary-checks";
      }
      const modelName = data.kind === "source" ? "" : data.model || model;
      if (modelName) paragraph(result, "模型 · " + modelName + " · 公告提取资料").className = "ai-response-meta";
    }

    function search() {
      onSearch?.(input.value);
      shown = pageSize;
      draw();
      list.scrollTop = 0;
    }
    input.addEventListener("input", (event) => { if (!event.isComposing) search(); });
    input.addEventListener("compositionend", search);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) list.querySelector("button")?.click();
    });
    panel.addEventListener("roam-guide-notice-example", ({ detail }) => {
      if (detail.signal.aborted || input.value || previousPreferred || shown > pageSize || !summary.hidden) return;
      const originalId = selected;
      if (!detail.fill()) return;
      const example = records.get(list.querySelector("[data-notice]")?.dataset.notice);
      if (!example || example.id === originalId) return;
      choose(example);
      draw();
      detail.cleanup.push(() => {
        if (selected !== example.id) return;
        choose(records.get(originalId) || records.values().next().value);
        draw();
      });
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

    function allowRetry(sourceOnly, showSourceShortcut) {
      retrySourceOnly = sourceOnly;
      retry.textContent = sourceOnly ? "重试原文要点" : "重新解读";
      readSource.hidden = !showSourceShortcut;
      failureActions.hidden = false;
    }

    function showReading(data, fallback) {
      showSummary(data);
      summary.hidden = false;
      summary.dataset.state = "ready";
      status.hidden = !fallback;
      if (fallback) {
        status.textContent = "武大 AI 暂未返回解读，已显示原文要点。";
        allowRetry(false, false);
      }
    }

    async function explain(sourceOnly) {
      const item = records.get(selected);
      if (!item || (!sourceOnly && available !== true) || (request && (!sourceOnly || request.sourceOnly))) return;
      request?.controller.abort();
      const pending = { controller: new AbortController(), sourceOnly };
      request = pending;
      result.replaceChildren();
      summary.hidden = false;
      failureActions.hidden = true;
      controls();
      summary.dataset.state = "pending";
      summaryTitle.textContent = sourceOnly ? "原文要点" : "解读结果";
      provider.textContent = sourceOnly ? "原文核对" : "武大 AI";
      status.hidden = false;
      status.dataset.pending = "";
      status.textContent = sourceOnly ? "正在整理原文要点…" : "正在解读公告…";
      const position = summaryTitle.getBoundingClientRect();
      summaryTitle.focus({ preventScroll: true });
      if (position.top < 0 || position.bottom > innerHeight)
        summaryTitle.scrollIntoView({ block: "nearest", behavior: motion.matches ? "instant" : "smooth" });
      try {
        const data = await read(item.id, pending.controller.signal, sourceOnly, item.link);
        if (request !== pending || !panel.isConnected) return;
        const fallback = !sourceOnly && data.kind === "source";
        showReading(data, fallback);
        if (location.hash === "#ai" && location.protocol !== "file:")
          history.replaceState({ ...history.state, roamNoticeReading: { id: item.id, url: item.link, data, fallback } }, "");
        window.RoamPageMotion.reveal(result, { scope: "panel", distance: 6, duration: 200 });
      } catch (error) {
        if (request === pending && panel.isConnected) {
          status.textContent = sourceOnly ? "暂时无法整理原文要点，可以查看本页摘录或打开原公告。"
            : error.message || "暂时无法解读这则公告。";
          summary.dataset.state = "error";
          allowRetry(sourceOnly, !sourceOnly);
        }
      } finally {
        if (request === pending) {
          request = null;
          delete status.dataset.pending;
          controls();
        }
      }
    }
    button.onclick = () => explain(available === false);
    originalNotes.onclick = () => explain(true);
    retry.onclick = () => explain(retrySourceOnly);
    readSource.onclick = () => explain(true);
    recheck.onclick = checkService;
    window.addEventListener("offline", () => { if (panel.isConnected) markOffline(); });
    window.addEventListener("online", () => { if (panel.isConnected && available !== true) checkService(); });
    if (navigator.onLine === false) markOffline();
    else void checkService();

    return (items, { preferredId, query, saveQuery, select }) => {
      onSelect = select;
      onSearch = saveQuery;
      if (input.value !== query) {
        input.value = query;
        shown = pageSize;
      }
      records = new Map();
      groupFor = new Map();
      const asOf = today();
      for (const group of groupNotices(items)) {
        for (const item of group) {
          const record = {
            ...item,
            eventCandidates: schedulesFor(item),
            copy: announcementCopy(item),
            publisher: typeof item.source === "string" ? item.source.split(" · ")[0] : "",
          };
          record.upcoming = nextSchedule(record, asOf);
          record.search = indexed(record, contentWork(item.work)?.title);
          records.set(item.id, record);
          groupFor.set(item.id, group);
        }
      }
      let choice = records.get(preferredId) || records.get(selected);
      if (!choice && records.size) {
        const latest = records.values().next().value;
        const recent = Date.parse(latest.published) - 7 * 86400000;
        const filtered = matches(records.values(), input.value);
        choice = (normalize(input.value) ? filtered[0] : filtered.find(item => item.upcoming)) ||
          [...records.values()].find((item) => item.language === "zh-CN" &&
          Date.parse(item.published) >= recent) || latest;
      }
      choose(choice);
      if (preferredId !== previousPreferred && records.has(preferredId)) {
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

  window.RoamAnnouncementAI = { mount, read, canRead, serviceStatus, groupNotices, verifiedOccurrences, publicationWindow, keywordStats, catalogSchedules, nextSchedule };
})();
