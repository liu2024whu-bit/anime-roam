/* 站点共享工具：存储、日期、公告与界面控件。 */
(() => {
  "use strict";
  const D = window.RoamData;
  const optionalMedia = window.RoamOptionalMedia;
  const installedMedia = new Set(optionalMedia?.available);
  const missingMedia = new Set((optionalMedia?.files || []).filter(path => !installedMedia.has(path)));
  const siteDirectory = missingMedia.size ? new URL("../", document.currentScript.src) : null;

  function availableImage(source) {
    if (!siteDirectory || !source) return source || "";
    try {
      const url = new URL(source, document.baseURI);
      if (url.origin === siteDirectory.origin && url.protocol === siteDirectory.protocol &&
          url.pathname.startsWith(siteDirectory.pathname)) {
        const file = decodeURIComponent(url.pathname.slice(siteDirectory.pathname.length));
        if (missingMedia.has(file)) return "";
      }
    } catch {}
    return source;
  }

  const featuredPoster = id => availableImage(window.RoamFeaturedPosters?.get(id));
  const contentWorks = [
    ...D.works.map(({ id, title, color }) => ({ id, title, color })),
    { id: "linkclick", title: "时光代理人", color: "#557b7b" },
    { id: "btth", title: "斗破苍穹", color: "#8c623e" },
    { id: "general", title: "其他作品", color: "#89724f" },
  ];
  const contentWork = (id) => contentWorks.find((work) => work.id === id);

  function announcementCopy(item) {
    const original = typeof item.title === "string" ? item.title.trim() : "";
    let excerpt = typeof item.excerpt === "string" ? item.excerpt.trim() : "";
    if (item.titleKind !== "excerpt") return { heading: original, excerpt: excerpt === original ? "" : excerpt };

    const fragments = original.split(/[\r\n。！？!?…]|\p{Extended_Pictographic}\uFE0F?|(?=\s+(?:地点|地址|场馆|展期|时间|票务)[：:])/u)
      .map((line) => line.trim()).filter(Boolean);
    const lead = fragments.find((line) => line.replace(/[^\p{L}\p{N}]/gu, "").length >= 8) || fragments[0] || original;
    const glyphs = [...lead];
    const cut = glyphs.length > 46;
    const heading = (cut ? glyphs.slice(0, 45).join("").trimEnd() + "…" : lead)
      .replace(/(?<=\p{Script=Han}),(?=\p{Script=Han})/gu, "，");
    excerpt ||= original;
    if (lead && !cut && excerpt.startsWith(lead)) {
      excerpt = excerpt.slice(lead.length).replace(/^[\s。！？!?…]+/u, "").trim();
    }
    return { heading, excerpt };
  }

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [
    ...scope.querySelectorAll(selector),
  ];
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (ch) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[ch],
    );
  const arrow = '<span aria-hidden="true">↗</span>';
  const iconPaths = {
    external:
      '<path d="M14 4h6v6M20 4l-9 9M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    heart:
      '<path d="M20.8 5.6a5.2 5.2 0 0 0-7.3 0L12 7.1l-1.5-1.5a5.2 5.2 0 0 0-7.3 7.3L12 22l8.8-9.1a5.2 5.2 0 0 0 0-7.3Z"/>',
    left: '<path d="m15 5-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>',
    calendar: '<path d="M8 2v4m8-4v4M3 10h18"/><rect x="3" y="4" width="18" height="18" rx="2"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 16v4h16v-4"/>',
    refresh: '<path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/>',
    chart: '<path d="M4 4v16h16M9 15v-4m5 4V7m5 8V4"/>',
    // Lucide paths from the pinned local UI kit; license in assets/vendor/lucide.
    grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
  };
  const icon = (name, filled = false) =>
    `<svg class="ui-icon ${filled ? "filled" : ""}" viewBox="0 0 24 24" aria-hidden="true">${iconPaths[name] || iconPaths.external}</svg>`;
  const snapshots = new Map(),
    pendingSnapshots = new Map();
  let toastTimer;
  const motion = matchMedia("(prefers-reduced-motion:reduce)");

  function read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`roam.${key}`)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(`roam.${key}`, JSON.stringify(value));
    } catch {}
  }
  function toast(text) {
    clearTimeout(toastTimer);
    $("#toast").textContent = text;
    $("#toast").classList.add("show");
    toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 3000);
  }
  function dismissToast() {
    clearTimeout(toastTimer);
    $("#toast").classList.remove("show");
  }
  function today() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }
  function status(item) {
    const now = today();
    return item.end < now ? "已结束" : item.start > now ? "即将开始" : "进行中";
  }
  function dateLabel(item, options) {
    return window.RoamCalendarModel.rangeText(item.start, item.end, options);
  }
  function routeParams() {
    return new URLSearchParams(location.hash.split("?")[1] || "");
  }
  function safeURL(value) {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol)
        ? url.href
        : "#/sources";
    } catch {
      return "#/sources";
    }
  }

  function naturalControls(scope = document) {
    if (document.body.classList.contains("game-mode")) return;
    $$(
      ".section-heading .section-label, .page-title .section-label, .agenda-panel>.section-label",
      scope,
    ).forEach((node) => node.remove());
    $$("a[href]", scope).forEach((link) => {
      const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode()))
        node.nodeValue = node.nodeValue.replace(/\s*[↗→]/g, "");
      $$('span[aria-hidden="true"]', link)
        .filter(
          (span) =>
            !span.className &&
            !span.getAttribute("style") &&
            !span.textContent.trim() &&
            !span.children.length,
        )
        .forEach((span) => span.remove());
      if (
        /^https?:/.test(link.getAttribute("href")) &&
        !link.querySelector(".ui-icon") &&
        !link.querySelector("img")
      )
        link.insertAdjacentHTML("beforeend", icon("external"));
    });
    $$(".search-field>span[aria-hidden]", scope).forEach((span) => {
      span.innerHTML = icon("search");
    });
  }

  function loadSnapshot(path, force, message) {
    const cached = snapshots.get(path);
    if (cached && !force && Date.now() - cached.at < 60000)
      return Promise.resolve(cached.data);
    if (pendingSnapshots.has(path)) return pendingSnapshots.get(path);
    const promise = fetch(path, { cache: "no-store", signal: AbortSignal.timeout(10000) })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then((data) => {
        if (
          !data ||
          !Array.isArray(data.items) ||
          (data.sources !== undefined && !Array.isArray(data.sources))
        )
          throw new Error();
        snapshots.set(path, { data, at: Date.now() });
        return data;
      })
      .catch(() =>
        cached
          ? { ...cached.data, stale: true, error: message }
          : { items: [], sources: [], updatedAt: null, error: message },
      )
      .finally(() => pendingSnapshots.delete(path));
    pendingSnapshots.set(path, promise);
    return promise;
  }
  const loadFeed = (force = false) =>
    loadSnapshot("/api/feed", force, "公告暂未连上，稍后可以重试。");
  const loadActivities = (force = false) =>
    loadSnapshot("/api/activities", force, "活动暂未连上，保留已有记录。");
  async function loadActivitiesWithSchedules(force = false) {
    const [snapshot, schedules] = await Promise.all([
      loadActivities(force),
      loadSnapshot("/api/activity-schedules", force, "公开排期暂未连上。"),
    ]);
    return {
      ...snapshot,
      venueSchedules: schedules.error && !snapshot.error ? snapshot.venueSchedules : schedules.items,
      venueStatus: schedules.error ? "unavailable" : schedules.status,
      venueSources: schedules.bySource,
    };
  }

  function activityCoverageHint(snapshot) {
    if (snapshot.error || snapshot.stale) return "活动目录暂未连上，正在显示已有记录。";
    if (snapshot.status === "partial" || ["partial", "unavailable"].includes(snapshot.venueStatus))
      return "部分活动来源暂未连上，正在显示可用记录。";
    return "";
  }

  function progressMeter(bar, label) {
    let frame, timer, finishAnimation, settled, value = 0, target = 0;
    bar.max = 100;
    bar.classList.add("roam-smooth-progress");

    function paint(next) {
      value = Math.max(value, next);
      bar.value = value;
      const text = Math.floor(value) + "%";
      if (label.textContent !== text) label.textContent = text;
    }
    function stop() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      finishAnimation?.();
      finishAnimation = null;
    }
    return {
      set(next) {
        if (next <= target) return settled;
        stop();
        target = Math.min(100, next);
        if (motion.matches || document.hidden) {
          paint(target);
          return settled = Promise.resolve();
        }
        const from = value, started = performance.now();
        const duration = Math.min(920, 180 + (target - from) * 9);
        paint(from);
        settled = new Promise((resolve) => { finishAnimation = resolve; });
        const finish = () => { paint(target); stop(); };
        const tick = (now) => {
          const fraction = Math.max(0, Math.min(1, (now - started) / duration));
          if (fraction === 1) return finish();
          paint(from + (target - from) * (1 - (1 - fraction) ** 2));
          frame = requestAnimationFrame(tick);
        };
        timer = setTimeout(finish, duration + 120);
        frame = requestAnimationFrame(tick);
        return settled;
      },
      reset({ pending = false } = {}) {
        stop();
        value = target = 0;
        settled = undefined;
        if (pending) bar.removeAttribute("value");
        else bar.value = 0;
        label.textContent = pending ? "" : "0%";
      },
    };
  }

  function mountTitleArt(scope, directory = "assets/title-art/") {
    for (const heading of $$("[data-title-art]", scope)) {
      if (heading.firstElementChild?.classList.contains("title-art-text")) continue;
      const text = document.createElement("span");
      text.className = "title-art-text";
      text.append(...heading.childNodes);
      const image = new Image();
      image.className = "title-art-image";
      image.alt = "";
      image.decoding = "async";
      image.hidden = true;
      heading.replaceChildren(text, image);
      image.src = directory + heading.dataset.titleArt + ".webp";
      image.decode().then(() => {
        if (image.parentNode !== heading) return;
        image.hidden = false;
        text.classList.add("is-lettered");
      }).catch(() => image.remove());
    }
  }

  function eventCard(event, compact = false) {
    const info = contentWork(event.work) || {
      title: "动漫活动",
      color: "#355d68",
    };
    const work = { ...info, title: event.workTitle || info.title };
    const sourceLabel = event.sourceType === "venue-schedule" ? "公开排期" : event.live ? "票务来源" : "来源";
    return `<a class="event-card ${compact ? "compact" : ""}" href="#/map?event=${esc(event.id)}"><div class="event-top"><span class="work-chip" style="--work:${work.color}">${work.title}</span><span class="event-status ${status(event) === "已结束" ? "ended" : "active"}">${status(event)}</span></div><h3>${esc(event.title)}</h3><p>${esc(event.city)} · ${esc(event.venue)}</p><div class="hub-source">${sourceLabel} · ${esc(event.sourceName || "活动原文")}</div><div class="event-bottom"><time datetime="${esc(event.start)}">${esc(dateLabel(event))}</time><span aria-hidden="true">↗</span></div></a>`;
  }

  window.Roam = {
    D,
    contentWorks,
    contentWork,
    availableImage,
    featuredPoster,
    $,
    $$,
    esc,
    read,
    save,
    toast,
    dismissToast,
    today,
    status,
    dateLabel,
    routeParams,
    loadFeed,
    announcementCopy,
    loadActivities,
    loadActivitiesWithSchedules,
    activityCoverageHint,
    progressMeter,
    mountTitleArt,
    eventCard,
    safeURL,
    motion,
    naturalControls,
    icon,
  };
})();
