/* A local visual guide and date-grouped view of the caller's current news page.
   Filtering, pagination, loading and retries belong to news-page.js. */
(() => {
  "use strict";
  const Works = window.RoamWorkPins;
  const bindings = new WeakMap();
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const externalIcon = '<svg class="ui-icon ne-external" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg>';

  function date(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : "";
  }

  function publicURL(value, resolve) {
    let candidate = value;
    if (typeof resolve === "function") candidate = resolve(value);
    try {
      const url = new URL(candidate);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  }

  function guide(selected = "all") {
    const works = Works.options("news").filter((work) => work.id !== "general");
    return `<nav class="ne-guide" aria-label="从固定作品筛选资讯">
      <div class="ne-guide-heading">
        <h2>固定作品</h2>
        <div class="ne-guide-actions">
          <button type="button" class="ne-guide-all" data-news-work="all"${selected === "all" ? " hidden" : ""}>清除作品筛选</button>
          <button type="button" class="ne-guide-settings" data-news-work-settings aria-label="管理固定作品">管理</button>
        </div>
      </div>
      ${works.length ? `<div class="ne-guide-works">${works.map((work) => `<button type="button" class="ne-guide-work" data-news-work="${esc(work.id)}" aria-pressed="${selected === work.id}" aria-label="筛选${esc(work.title)}的情报">
        <span class="ne-guide-art" aria-hidden="true"><span>${esc(Array.from(work.title)[0])}</span>${Works.poster(work)}</span>
        <strong>${esc(work.title)}</strong>
      </button>`).join("")}</div>` : ""}
    </nav>`;
  }

  function titleFor(item, options) {
    const known = window.Roam.contentWork(item.work);
    const supplied = typeof options.workTitle === "function" ? options.workTitle(item.work) : "";
    return supplied || item.series || (known?.id !== "general" && known?.title) || item.source || "官方消息";
  }

  function schedule(item, options) {
    const rows = Array.isArray(item.eventCandidates) ? item.eventCandidates.slice(0, 12) : [];
    if (!rows.length) return "";
    const ready = rows.filter((row) => row.status === "ready").length;
    return `<details class="ne-schedule"${item.id === options.notice ? " open" : ""}>
      <summary>${ready ? `公告场次 · ${ready} 场` : "待核场次"}${ready && ready !== rows.length ? ` · ${rows.length - ready} 场待核` : ""}</summary>
      <ul>${rows.map((row) => {
        const when = row.start ? `${row.start}${row.end !== row.start ? " – " + row.end : ""}` : "日期待核";
        const where = [row.city, row.venue].filter(Boolean).join(" · ") || "场馆待核";
        const evidence = (row.evidence || []).map((entry) => `<div><dt>${esc(entry.field)}</dt><dd>${esc(entry.text)}</dd></div>`).join("");
        return `<li><strong>${esc(row.title)}</strong><p>${esc(when)} · ${esc(where)}</p>${evidence ? `<dl>${evidence}</dl>` : ""}
          ${row.status === "ready" ? `<a href="#/map?${new URLSearchParams({ event: row.id })}">查看活动点位 ${window.Roam.icon("right")}</a>` : `<p>${esc(row.reason || "请核对原公告")}</p>`}</li>`;
      }).join("")}</ul>
    </details>`;
  }

  function entry(item, options) {
    const start = date(item.eventStart), end = date(item.eventEnd);
    const isEvent = Boolean(item.isEvent && start && end && start <= end &&
      (typeof options.datedEvent !== "function" || options.datedEvent(item)));
    const url = publicURL(item.url, options.safeURL);
    const label = item.kind === "network-news" ? "" : titleFor(item, options);
    const sourceLabel = { official: "官方消息", press: "媒体报道", platform: "平台资讯" }[item.sourceTier];
    const category = sourceLabel || (item.titleKind === "excerpt" ? "动态摘录" : item.category || "作品资讯");
    const image = publicURL(item.image);
    const thumbnail = image && url && new URL(image).origin === new URL(url).origin
      ? `<img class="ne-thumbnail" src="${esc(image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="136" height="84">` : "";
    const keywords = Array.isArray(item.keywords)
      ? [...new Set(item.keywords)].filter((word) => word && word !== label && word !== category).slice(0, 4)
      : [];
    const title = item.title || "查看官方消息";
    const sourceName = item.source || "官方网站";
    const noticeLink = url && /^[a-f0-9]{14}$/.test(item.id || "")
      ? `<a class="ne-read-source" href="insights/?${new URLSearchParams({ notice: item.id })}#ai">读公告 ${window.Roam.icon("right")}</a>` : "";
    const originalLink = !options.online && url
      ? `<a class="ne-read-source" href="${esc(url)}" target="_blank" rel="noopener noreferrer">阅读原文 ${externalIcon}</a>` : "";
    const sourceLine = !options.online || noticeLink
      ? `<p class="ne-item-source">${options.online ? "" : `<span>${esc(sourceName)}</span>`}<span class="ne-source-actions">${noticeLink}${originalLink}</span></p>` : "";
    const headline = options.online && url
      ? `<a class="ne-title-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)} ${externalIcon}</a>`
      : esc(title);
    const candidate = url && options.bookmarks && item.id;
    const saved = candidate && options.bookmarks.has(item.id);
    const button = candidate ? `<button class="ne-bookmark" type="button" data-news-bookmark="${esc(item.id)}" aria-pressed="${saved}" aria-label="${saved ? "取消收藏" : "收藏"}${esc(title)}" title="${saved ? "取消收藏" : "收藏资讯"}">${window.Roam.icon("heart", saved)}</button>` : "";
    return `<li${candidate ? ' class="ne-entry-with-bookmark"' : ""}><article class="hub-news-item ne-item">
      ${thumbnail}<div class="ne-item-heading">${options.online ? `<span>${esc(sourceName)}</span>` : label ? `<span class="ne-item-work">${esc(label)}</span>` : ""}<span class="ne-item-kind">${esc(category)}</span></div>
      <h2>${headline}</h2>
      ${item.excerpt ? `<p class="ne-excerpt">${esc(item.excerpt)}</p>` : ""}
      ${keywords.length ? `<p class="ne-keywords">${keywords.map(esc).join(" · ")}</p>` : ""}
      ${isEvent ? `<p class="hub-news-event-date ne-event-date"><span>活动日期</span> <time datetime="${start}">${start}</time>${start !== end ? ` — <time datetime="${end}">${end}</time>` : ""}</p>` : ""}
      ${sourceLine}
      </article>${button}${schedule(item, options)}</li>`;
  }

  function render(items, options = {}) {
    const rows = Array.isArray(items) ? items.filter((item) => item && typeof item === "object") : [];
    if (!rows.length) return ""; // The caller keeps its existing empty/error UI.
    const groups = [];
    for (const item of rows) {
      const published = date(item.published);
      let group = groups[groups.length - 1];
      if (!group || group.published !== published) {
        group = { published, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    }
    return `<div class="ne-editorial">${options.showGuide === false ? "" : guide(options.work || "all")}<div class="ne-stream" aria-label="当前页情报">${groups.map((group) => {
      const parts = group.published.split("-");
      const heading = group.published ? `<time datetime="${group.published}" aria-label="${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日"><strong class="ne-date-number">${Number(parts[2])}</strong><span class="ne-date-month">${Number(parts[1])}月 · ${parts[0]}</span></time>` : '<span class="ne-date-unknown">日期见原文</span>';
      return `<section class="ne-date-group"><h2 class="ne-date">${heading}</h2><ol class="ne-entries">${group.items.map((item) => entry(item, options)).join("")}</ol></section>`;
    }).join("")}</div></div>`;
  }

  function bind(container, onWork) {
    if (!container?.addEventListener || typeof onWork !== "function") return () => {};
    bindings.get(container)?.();
    const click = (event) => {
      const button = event.target.closest?.("button[data-news-work]");
      if (!button || !container.contains(button) || button.disabled ||
          (button.dataset.newsWork !== "all" && !Works.find(button.dataset.newsWork))) return;
      const id = button.dataset.newsWork;
      const restoreFocus = button === document.activeElement || button.contains(document.activeElement);
      const previousScroll = button.closest(".ne-guide")?.querySelector(".ne-guide-works")?.scrollLeft || 0;
      onWork(id);
      if (restoreFocus) {
        const replacement = id === "all" ? container.querySelector("#hub-news-work")
          : container.querySelector(`button[data-news-work="${CSS.escape(id)}"]`);
        const rail = replacement?.closest(".ne-guide")?.querySelector(".ne-guide-works");
        if (rail) rail.scrollLeft = previousScroll;
        (replacement || container.querySelector("[data-news-clear]"))?.focus({ preventScroll: true });
        if (rail && replacement && rail.contains(replacement)) {
          const bounds = rail.getBoundingClientRect(), item = replacement.getBoundingClientRect();
          if (item.left < bounds.left) rail.scrollLeft -= bounds.left - item.left;
          else if (item.right > bounds.right) rail.scrollLeft += item.right - bounds.right;
        }
      }
    };
    container.addEventListener("click", click);
    container.addEventListener("error", Works.retryPoster, true);
    const cleanup = () => {
      container.removeEventListener("click", click);
      container.removeEventListener("error", Works.retryPoster, true);
      if (bindings.get(container) === cleanup) bindings.delete(container);
    };
    bindings.set(container, cleanup);
    return cleanup;
  }

  window.RoamNewsEditorial = Object.freeze({ render, bind, guide });
})();
