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
    const confirmed = rows.filter(row => row.status === "ready");
    const ready = confirmed.length;
    const single = ready === 1 && confirmed[0];
    const dates = window.RoamCalendarModel;
    const period = single && dates?.validDate(single.start) && dates.validDate(single.end || single.start)
      ? dates.rangeText(single.start, single.end || single.start) : "";
    const caption = period ? [single.city || single.venue, period].filter(Boolean).join(" · ")
      : ready ? `公告场次 · ${ready} 场` : "待核场次";
    return `<details class="ne-schedule"${item.id === options.notice ? " open" : ""}>
      <summary>${esc(caption)}${ready && ready !== rows.length ? ` · ${rows.length - ready} 场待核` : ""}</summary>
      <ul>${rows.map((row) => {
        const when = row.start ? `${row.start}${row.end && row.end !== row.start ? " – " + row.end : ""}` : "日期待核";
        const where = [row.city, row.venue].filter(Boolean).join(" · ") || "场馆待核";
        const evidence = (row.evidence || []).map((entry) => `<div><dt>${esc(entry.field)}</dt><dd>${esc(entry.text)}</dd></div>`).join("");
        return `<li><strong>${esc(row.title)}</strong><p>${esc(when)} · ${esc(where)}</p>${evidence ? `<dl>${evidence}</dl>` : ""}
          ${row.status === "ready" ? `<a href="#/map?${new URLSearchParams({ event: row.id })}">查看活动点位 ${window.Roam.icon("right")}</a>` : `<p>${esc(row.reason || "请核对原公告")}</p>`}</li>`;
      }).join("")}</ul>
    </details>`;
  }

  const readable = (id) => /^[a-f0-9]{14}$/.test(id || "");

  async function loadReader() {
    if (!window.RoamAnnouncementAI)
      await window.RoamAssets.script("insights/announcement-ai.js").catch(() => {});
    if (!window.RoamAnnouncementAI) throw new Error("暂时无法读取原文要点。");
    return window.RoamAnnouncementAI;
  }

  function openNotice(item, trigger, returnFocus) {
    const A = window.Roam;
    const url = publicURL(item.url, A.safeURL);
    const dialog = document.createElement("dialog");
    if (!url || !readable(item.id) || typeof dialog.showModal !== "function") return null;
    const sessions = schedule(item, { notice: item.id });
    const { heading: title, excerpt } = A.announcementCopy(item);
    const workbench = "insights/?" + new URLSearchParams({ notice: item.id }) + "#ai";
    const lifetime = new AbortController(), { signal } = lifetime;
    dialog.className = "news-reader";
    dialog.setAttribute("aria-labelledby", "news-reader-title");
    dialog.innerHTML = `<header class="news-reader-top"><p>${esc([date(item.published), item.source].filter(Boolean).join(" · "))}</p>
      <div class="news-reader-controls">
        <button class="page-guide-launch" type="button" data-page-guide aria-label="公告阅读使用指引" title="使用指引"><span aria-hidden="true">?</span></button>
        <button class="button outline" type="button" data-news-reader-close autofocus>关闭</button>
      </div></header>
      <div class="news-reader-body"><h2 id="news-reader-title">${esc(title || item.title)}</h2>
        <div class="news-reader-actions"><a class="ne-read-source" href="${esc(url)}" target="_blank" rel="noopener noreferrer">阅读原文 ${externalIcon}</a>
          <button class="button solid" type="button" data-news-reader-ai hidden>用武大 AI 解读</button>
          <button class="text-link" type="button" data-news-reader-source hidden>返回原文要点</button>
          <a class="text-link" data-news-reader-workbench href="${esc(workbench)}">在漫游助手打开 ${A.icon("right")}</a></div>
        <section class="ai-response" aria-labelledby="news-reader-heading">
          <h3 class="ai-response-title" id="news-reader-heading">${item.archived ? "公告要点" : "原文摘录"}</h3>
          <div data-news-reader-notes>${excerpt ? `<p>${esc(excerpt)}</p>` : ""}</div>
          <p class="ai-response-status" role="status" data-news-reader-status hidden></p>
          <button class="text-link" type="button" data-news-reader-retry hidden>重试</button>
        </section>${sessions}</div>`;
    const find = (selector) => dialog.querySelector(selector);
    const ai = find("[data-news-reader-ai]"), source = find("[data-news-reader-source]");
    const retry = find("[data-news-reader-retry]"), status = find("[data-news-reader-status]");
    const output = find("[data-news-reader-notes]");
    const response = find(".ai-response"), heading = find("#news-reader-heading");
    let original, busy = false, retryAI = false, checkedAI = false, probe;

    function updateVisibility() {
      heading.hidden = !output.childElementCount;
      response.hidden = heading.hidden && status.hidden;
    }

    function paint(data) {
      const generated = data.kind === "ai";
      source.hidden = !generated;
      heading.textContent = generated ? "武大 AI 解读" : "原文摘录";
      const events = !sessions && data.events.length ? `<ul class="news-reader-dates">${data.events.map((row) => {
        const when = row.start === row.end ? row.start : [row.start, row.end].filter(Boolean).join(" 至 ");
        return `<li>${esc([when, row.city, row.venue].filter(Boolean).join(" · "))}</li>`;
      }).join("")}</ul>` : "";
      const originalCopy = data.excerpt === item.title ? excerpt : data.excerpt || excerpt;
      const copy = generated ? data.summary : originalCopy;
      if (!generated && !copy && events) heading.textContent = "公告场次";
      output.innerHTML = `${copy ? `<p>${esc(copy)}</p>` : ""}${events}${generated && data.checks.length
        ? `<p class="ai-response-meta">回原文核对 · ${esc(data.checks.join("、"))}</p>` : ""}${generated && typeof data.model === "string" && data.model
        ? `<p class="ai-response-meta">模型 · ${esc(data.model)} · 公告提取资料</p>` : ""}`;
      updateVisibility();
      if (!heading.hidden) window.RoamPageMotion.reveal(output, { duration: 190, distance: 5 });
    }

    function showRetry(message, useAI) {
      retryAI = useAI;
      status.textContent = message;
      retry.hidden = false;
    }

    function checkAI(notices) {
      checkedAI = true;
      const checking = probe = notices.serviceStatus(signal);
      checking.then((data) => {
        if (!signal.aborted && probe === checking) ai.hidden = data?.available !== true;
      }).catch(() => {
        if (!signal.aborted && probe === checking) ai.hidden = true;
      });
    }

    async function read(useAI) {
      if (busy || signal.aborted) return;
      busy = true;
      ai.disabled = source.disabled = true;
      retry.hidden = true;
      status.hidden = false;
      status.dataset.pending = "";
      status.textContent = useAI ? "正在解读公告…" : "正在读取原文要点…";
      updateVisibility();
      try {
        const notices = await loadReader();
        if (signal.aborted) return;
        if (!checkedAI) checkAI(notices);
        const data = await notices.read(item.id, signal, !useAI, url);
        if (signal.aborted) return;
        if (data.kind === "source") original = data;
        if (useAI && data.kind !== "ai") showRetry("武大 AI 暂时没有返回解读，可以重试。", true);
        else status.hidden = true;
        paint(data);
      } catch (error) {
        if (signal.aborted) return;
        showRetry(error.message || "公告暂未读到，可以重试", useAI);
      } finally {
        busy = false;
        ai.disabled = source.disabled = false;
        delete status.dataset.pending;
      }
    }

    function dispose(restore = false) {
      if (signal.aborted) return;
      lifetime.abort();
      dialog.remove();
      if (restore) (trigger.isConnected ? trigger : returnFocus?.())?.focus({ preventScroll: true });
    }

    dialog.addEventListener("close", () => dispose(true), { once: true });
    window.addEventListener("offline", () => {
      probe = null;
      checkedAI = false;
      ai.hidden = true;
    }, { signal });
    window.addEventListener("online", () => {
      if (window.RoamAnnouncementAI) checkAI(window.RoamAnnouncementAI);
    }, { signal });
    find("[data-news-reader-close]").onclick = () => dialog.close();
    ai.onclick = () => read(true);
    source.onclick = () => {
      if (original) {
        retry.hidden = status.hidden = true;
        paint(original);
        (ai.hidden ? find("[data-news-reader-close]") : ai).focus({ preventScroll: true });
      } else read(false);
    };
    retry.onclick = () => read(retryAI);
    dialog.addEventListener("click", (event) => {
      const link = event.target.closest('a[data-news-reader-workbench], a[href^="#/map?"]');
      if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      window.RoamNavigation.go(link.getAttribute("href"), trigger.isConnected ? trigger : returnFocus?.());
      dispose();
    });
    document.body.append(dialog);
    dialog.showModal();
    window.RoamPageMotion.unfold(find(".news-reader-body"), { hinge: "top", duration: 350 });
    void read(false);
    return dispose;
  }

  function comparableTitle(title) {
    return typeof title === "string" ? title.normalize("NFKC").trim().replace(/\s+/g, " ").replace(/[!?.。]+$/, "") : "";
  }

  function groupHeadlines(items, combine) {
    const groupNotices = window.RoamAnnouncementAI?.groupNotices;
    if (!combine || !groupNotices) return items.map((item) => ({ item, related: [] }));
    const groups = groupNotices(items);
    const byId = new Map(groups.flatMap((group) => group.map(({ id }) => [id, group])));
    const shown = new Set();
    return items.flatMap((item) => {
      const group = byId.get(item.id);
      if (!group) return [{ item, related: [] }];
      if (shown.has(group)) return [];
      shown.add(group);
      const [primary, ...related] = group;
      return [{ item: primary, related }];
    });
  }

  function entry(item, options, related = []) {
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
    const copy = window.Roam.announcementCopy(item);
    const title = copy.heading || "查看官方消息";
    const relay = url && new URL(url).hostname === "news.google.com";
    const sourceName = (item.source || "官方网站").replace(" · 官方账号公开转载（新浪）", " · 新浪转载") +
      (relay ? " · 经 Google 新闻" : "");
    const noticeLink = url && readable(item.id)
      ? `<a class="ne-read-source" data-news-notice="${item.id}" href="insights/?${new URLSearchParams({ notice: item.id })}#ai">读公告 ${window.Roam.icon("right")}</a>` : "";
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
    const duplicate = [title, label].some(text => comparableTitle(copy.excerpt) === comparableTitle(text));
    const excerpt = duplicate ? "" : copy.excerpt;
    return `<li${candidate ? ' class="ne-entry-with-bookmark"' : ""}><article class="hub-news-item ne-item">
      ${thumbnail}<div class="ne-item-heading">${options.online ? `<span>${esc(sourceName)}</span>` : label ? `<span class="ne-item-work">${esc(label)}</span>` : ""}<span class="ne-item-kind">${esc(category)}</span></div>
      <h2>${headline}</h2>
      ${excerpt ? `<p class="ne-excerpt">${esc(excerpt)}</p>` : ""}
      ${keywords.length ? `<p class="ne-keywords">${keywords.map(esc).join(" · ")}</p>` : ""}
      ${isEvent ? `<p class="hub-news-event-date ne-event-date"><span>活动日期</span> <time datetime="${start}">${start}</time>${start !== end ? ` — <time datetime="${end}">${end}</time>` : ""}</p>` : ""}
      ${sourceLine}
      </article>${button}${schedule(item, options)}${related.length ? `<details class="ne-related" data-news-related="${esc(item.id)}">
        <summary>同题公告 <span>${related.length} 条</span></summary>
        <ol class="ne-entries">${related.map((alternate) => entry(alternate, options)).join("")}</ol>
      </details>` : ""}</li>`;
  }

  function render(editions, options = {}) {
    if (!editions.length) return ""; // The caller keeps its existing empty/error UI.
    const groups = [];
    for (const edition of editions) {
      const published = date(edition.item.published);
      let group = groups[groups.length - 1];
      if (!group || group.published !== published) {
        group = { published, items: [] };
        groups.push(group);
      }
      group.items.push(edition);
    }
    return `<div class="ne-editorial">${options.showGuide === false ? "" : guide(options.work || "all")}<div class="ne-stream" aria-label="当前页情报">${groups.map((group) => {
      const parts = group.published.split("-");
      const heading = group.published ? `<time datetime="${group.published}" aria-label="${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日"><strong class="ne-date-number">${Number(parts[2])}</strong><span class="ne-date-month">${Number(parts[1])}月 · ${parts[0]}</span></time>` : '<span class="ne-date-unknown">日期见原文</span>';
      return `<section class="ne-date-group"><h2 class="ne-date">${heading}</h2><ol class="ne-entries">${group.items.map(({ item, related }) => entry(item, options, related)).join("")}</ol></section>`;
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

  window.RoamNewsEditorial = Object.freeze({ render, groupHeadlines, bind, guide, loadReader, openNotice });
})();
