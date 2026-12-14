/* 已收录公告与按需在线资讯共用阅读界面；输入时不发送外部搜索。 */
(() => {
  "use strict";
  const A = window.Roam,
    { D, $, esc } = A;
  const Dates = window.RoamCalendarModel;
  const Works = window.RoamWorkPins;
  const motion = window.RoamPageMotion;
  const bookmarkKey = "news-bookmarks";
  const recentSearches = new Map();
  const workAliases = {
    naruto: "Naruto", hei: "羅小黑戰記 The Legend of Hei", kimetsu: "鬼滅の刃 鬼滅之刃 Demon Slayer",
    linkclick: "時光代理人 Link Click", btth: "鬥破蒼穹 Battle Through the Heavens",
  };
  const characterNames = { 卡卡西: "kakashi", 带土: "obito", 鸣人: "naruto", 义勇: "giyu", 富冈义勇: "giyu", 小黑: "xiaohei" };

  function searchKey(text) {
    return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  }

  function newsMatcher(query) {
    const terms = query.normalize("NFKC").split(/[\s,，、]+/u).map(searchKey).filter(Boolean);
    if (!terms.length) return () => true;
    const matches = (text) => terms.every(term => text.includes(term) ||
      (Object.hasOwn(characterNames, term) && text.includes(characterNames[term])));
    return item => {
      const work = A.contentWork(item.work);
      const names = work && work.id !== "general" ? [work.title, workAliases[work.id]] : [];
      const general = [item.title, item.series, item.source, item.category, item.published, ...names];
      if (Array.isArray(item.keywords)) general.push(...item.keywords);
      const text = searchKey(general.join(" "));
      if (matches(text + searchKey(item.excerpt || ""))) return true;
      return Array.isArray(item.eventCandidates) && item.eventCandidates.some(row => row.status === "ready" &&
        matches(text + searchKey([row.title, row.city, row.venue, row.start, row.end].join(" "))));
    };
  }

  const categories = [
    "活动",
    "未结束活动",
    "生日",
    "影像",
    "作品资讯",
    "官方游戏资讯",
  ];
  function bookmarkRecord(item) {
    if (!/^(?:[a-f0-9]{14}|web-news-[a-f0-9]{20})$/.test(item?.id || "") || typeof item.title !== "string") return null;
    try {
      const url = new URL(item.url);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
      const { id, title, published, source, sourceTier, work, kind, category } = item;
      return { id, title, url: url.href, published, source, sourceTier, work, kind, category };
    } catch { return null; }
  }
  function readBookmarks() {
    const data = A.read(bookmarkKey, []);
    return Array.isArray(data) ? data.map(bookmarkRecord).filter(Boolean) : [];
  }
  function mount(container) {
    const dispose = mountView(container, A.routeParams());
    const live = container.firstElementChild;
    const stopGuide = window.RoamPageGuide.connectPreviews(container,
      (view) => live.dataset.newsScope === view,
      (host, view) => mountView(host, new URLSearchParams({ scope: view }), true));
    return () => {
      stopGuide();
      dispose();
    };
  }

  function mountView(host, initial, guided = false) {
    let container;
    const find = (selector) => $(selector, container);
    let scope = ["online", "saved"].includes(initial.get("scope")) ? initial.get("scope") : "local";
    const preset = initial.get("draft") || "";
    let query = (initial.get("q") || "").trim(),
      draft = query || (scope === "online" && window.RoamPublicSearch.news(preset) ? preset : "");
    let work = Works.find(initial.get("work")) ? initial.get("work") : "all";
    let category = categories.includes(initial.get("category"))
      ? initial.get("category")
      : "all";
    let language = initial.get("lang") === "zh-CN" ? "zh-CN" : "all";
    let week = Dates.weekStart(initial.get("week"));
    let notice = /^[a-f0-9]{14}$/.test(initial.get("notice") || "") ? initial.get("notice") : "";
    let page = Math.max(1, Math.min(1000, Number(initial.get("page")) || 1));
    let alive = true,
      sequence = 0,
      items = [],
      snapshot = {},
      loadState = "loading",
      error = "",
      lastMarkup = null,
      lastGuide = "",
      lastOptions = "",
      closeWorkPins, closeNotice;
    let poll = null,
      controller = null,
      requestTimeout = null,
      lastCheck = 0,
      lastScope = "",
      lastQuery = "";
    let noticeRun, noticeTimer, meterTimer;
    const scopeViews = new Map();
    const pageSize = 12;
    host.innerHTML = `<section class="hub-news wrap">
      <header class="news-masthead">
        <h1 class="editorial-title" data-title-art="library">情报<span class="title-accent">站</span></h1>
        <div class="news-refresh-control">
          <button type="button" class="button outline" id="hub-news-refresh">
            <span data-refresh-label>更新资讯</span>
            <span class="news-refresh-icon" aria-hidden="true">${A.icon("refresh")}</span>
            <span class="news-refresh-value" aria-hidden="true" hidden>0%</span>
          </button>
          <progress class="roam-progress news-refresh-progress" value="0" aria-label="资讯更新进度" hidden></progress>
        </div>
      </header>
      <div class="news-scope-tabs" role="group" aria-label="资讯范围">
        <button type="button" data-news-scope="local">站内资讯</button>
        <button type="button" data-news-scope="online">在线搜索</button>
        <button type="button" data-news-scope="saved">我的收藏</button>
      </div>
      <div data-motion-panel>
      <div class="hub-news-tools">
        <form id="hub-news-search" class="news-query-form" role="search" aria-label="搜索资讯">
          <input id="hub-news-query" type="search" value="${esc(draft)}" placeholder="搜索作品或关键词" aria-label="搜索资讯" maxlength="48">
          <button type="submit"><span data-motion-title>查找</span> ${A.icon("search")}</button>
        </form>
        <select id="hub-news-work" aria-label="筛选作品">${Works.optionMarkup("news", work)}</select>
        <select id="hub-news-type" aria-label="资讯类型">
          <option value="all">全部类型</option>
          ${categories.map((name) => `<option ${category === name ? "selected" : ""}>${name}</option>`).join("")}
        </select>
        <select id="hub-news-language" aria-label="资讯语言">
          <option value="all">全部语言</option>
          <option value="zh-CN" ${language === "zh-CN" ? "selected" : ""}>中文</option>
        </select>
      </div>
      <div class="news-status">
        <span id="hub-news-status" role="status"></span>
        <div class="news-status-links">
          <a class="news-data-link" href="insights/index.html?view=trend#ai"><span>公告统计</span> ${A.icon("chart")}</a>
          <a href="#/about?panel=sources">资料来源 ${A.icon("right")}</a>
        </div>
      </div>
      <div class="news-query-context" id="news-query-context" hidden></div>
      <div id="news-work-guide"></div>
      <div id="hub-news-list" class="hub-news-grid" role="region" aria-label="资讯结果" tabindex="-1"></div>
      <div class="hub-pagination">
        <button id="hub-news-prev" disabled>${A.icon("left")} 上一页</button>
        <span id="hub-news-page" aria-live="polite" tabindex="-1"></span>
        <button id="hub-news-next" disabled>下一页 ${A.icon("right")}</button>
      </div>
      </div>
    </section>`;
    container = host.firstElementChild;
    const refresh = find("#hub-news-refresh");
    const refreshLabel = find("[data-refresh-label]");
    const refreshIcon = find(".news-refresh-icon");
    const refreshValue = find(".news-refresh-value");
    const refreshBar = find(".news-refresh-progress");
    const refreshProgress = A.progressMeter(refreshBar, refreshValue);
    const scopeRail = find(".news-scope-tabs");
    const newsTabs = [...scopeRail.querySelectorAll("button[data-news-scope]")];
    const stopTabRail = motion.followTabs(scopeRail);
    function selectWork(id) {
      work = id;
      page = 1;
      draw();
    }
    const stopEditorial = window.RoamNewsEditorial.bind(container, selectWork);
    find("#news-work-guide").addEventListener("click", (event) => {
      if (!event.target.closest("[data-news-work-settings]")) return;
      closeWorkPins = Works.open("news", {
        onSelect: (item) => selectWork(item.id),
        onChange: ({ id, pinned }) => {
          if (!pinned && work === id) selectWork("all");
          else draw();
        },
        returnFocus: () => find("[data-news-work-settings]"),
      });
    });
    function datedEvent(item) {
      const valid = window.RoamCalendarModel.validDate;
      return (
        item.isEvent &&
        valid(item.eventStart) &&
        valid(item.eventEnd) &&
        item.eventStart <= item.eventEnd
      );
    }
    function syncAddress() {
      if (guided || !container.isConnected) return;
      const params = new URLSearchParams();
      if (scope !== "local") params.set("scope", scope);
      if (query && window.RoamPublicSearch.catalog(query)) params.set("q", query);
      else if (scope === "online" && preset && draft === preset && window.RoamPublicSearch.news(preset)) params.set("draft", draft);
      if (scope === "local") {
        if (work !== "all") params.set("work", work);
        if (category !== "all") params.set("category", category);
        if (language !== "all") params.set("lang", language);
        if (week) params.set("week", week);
        if (notice) params.set("notice", notice);
      }
      if (page > 1) params.set("page", String(page));
      history.replaceState(
        history.state,
        "",
        "#/library" + (params.size ? "?" + params : ""),
      );
    }
    function dateTime(value) {
      const date = new Date(value);
      return value && Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat("zh-CN", {
            timeZone: "Asia/Shanghai",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }).format(date)
        : "";
    }
    function noticeFocus(id) {
      const link = find(`[data-news-notice="${CSS.escape(id)}"]`);
      const group = link?.closest("details[data-news-related]");
      if (group) group.open = true;
      return link || find("#hub-news-list");
    }
    function setMarkup(markup) {
      if (lastMarkup === markup) return;
      const list = find("#hub-news-list");
      const focused = document.activeElement;
      const reading = list.contains(focused) && focused.dataset.newsNotice;
      const expanded = new Set([...list.querySelectorAll("details[data-news-related][open]")].map(({ dataset }) => dataset.newsRelated));
      list.innerHTML = markup;
      for (const detail of list.querySelectorAll("details[data-news-related]")) detail.open = expanded.has(detail.dataset.newsRelated);
      lastMarkup = markup;
      if (reading) noticeFocus(reading).focus({ preventScroll: true });
    }
    function searchHeading() {
      const subject = snapshot.subject;
      const selected = Number.isSafeInteger(subject?.id) && subject.id > 0 && subject.title;
      const title = selected ? `《${subject.title}》` : `“${query}”`;
      const facts = selected && subject.original && subject.original !== subject.title ? [subject.original] : [];
      const subjectLabel = selected && subject.year && subject.format
        ? [subject.year, subject.format].join(" · ") : "作品资料";
      const subjectLink = selected ? `#/subject/${subject.id}` : "#/discover?" + new URLSearchParams({ mode: "search", q: query });
      const website = selected && /^https:\/\//.test(subject.url || "") ? A.safeURL(subject.url) : "";
      if (loadState === "ready" && items.length) facts.push(`共 ${items.length} 条`);
      const externalQuery = !items.length && ["ready", "error"].includes(loadState) && window.RoamPublicSearch.title(query);
      const publisherSearch = externalQuery ? `<a href="https://sou.chinanews.com.cn/search/news?q=${encodeURIComponent(externalQuery)}" target="_blank" rel="noopener noreferrer">去中新网搜 ${A.icon("external")}</a>` : "";
      return `<div class="news-match-heading"><h2>${esc(title)}</h2>${facts.length ? `<p class="news-match-meta">${facts.map((fact) => `<span>${esc(fact)}</span>`).join("")}</p>` : ""}</div>
        <div class="news-query-actions">${publisherSearch}<a href="${esc(subjectLink)}">${esc(subjectLabel)} ${A.icon("right")}</a>
          ${website ? `<a href="${esc(website)}" target="_blank" rel="noopener noreferrer">官网 ${A.icon("external")}</a>` : ""}
          <button type="button" class="text-button" data-clear-search>清除搜索</button></div>`;
    }
    function draw() {
      const online = scope === "online";
      const saved = scope === "saved";
      const bookmarks = new Set(readBookmarks().map(({ id }) => id));
      const pagination = find(".hub-pagination");
      pagination.hidden = true;
      const workQuery = query.toLowerCase();
      const statsWork = scope === "local" && A.contentWork(work)
        ? work
        : A.contentWorks.find(({ id, title }) => id === workQuery || title.toLowerCase() === workQuery)?.id;
      const statsLink = find(".news-data-link");
      statsLink.hidden = loadState === "loading" || saved || (online && !statsWork);
      const statsParams = new URLSearchParams({ view: "trend" });
      if (statsWork) statsParams.set("work", statsWork);
      if (week) statsParams.set("week", week);
      statsLink.href = "insights/index.html?" + statsParams + "#ai";
      statsLink.firstElementChild.textContent = !online && week ? "返回公告统计" : "公告统计";
      container.classList.toggle("news-online", online || saved);
      container.dataset.newsScope = scope;
      find(".news-query-form [data-motion-title]").textContent = saved ? "搜收藏" : online ? "联网搜索" : "查找";
      find("#hub-news-query").placeholder = saved ? "在收藏里找资讯" : online ? "搜动画、漫画或角色" : "筛选站内资讯";
      for (const button of newsTabs)
        button.setAttribute("aria-pressed", String(button.dataset.newsScope === scope));
      for (const id of ["hub-news-work", "hub-news-type", "hub-news-language"])
        find("#" + id).hidden = online || saved;
      const guide = find("#news-work-guide");
      guide.hidden = online || saved;
      if (!guide.hidden) {
        const nextGuide = window.RoamNewsEditorial.guide(work);
        if (nextGuide !== lastGuide) {
          guide.innerHTML = nextGuide;
          lastGuide = nextGuide;
        }
        const options = Works.optionMarkup("news", work);
        if (options !== lastOptions) {
          find("#hub-news-work").innerHTML = options;
          lastOptions = options;
        }
      }
      const context = find("#news-query-context");
      context.hidden = saved || (online ? !window.RoamPublicSearch.news(query) : !week && !notice);
      context.innerHTML = online ? !context.hidden
        ? searchHeading()
        : ""
        : `<p>${notice ? "查看指定公告" : esc(week) + " 起一周发布的公告"}</p><button type="button" class="text-button" data-clear-slice>${notice ? "查看全部公告" : "查看全部日期"} ${A.icon("right")}</button>`;
      const clearSlice = find("[data-clear-slice]");
      if (clearSlice) clearSlice.onclick = () => {
        week = notice = "";
        page = 1;
        draw();
        find("#hub-news-query").focus({ preventScroll: true });
      };
      const clearSearch = find("[data-clear-search]");
      if (clearSearch) clearSearch.onclick = () => {
        clearOnlineSearch();
        find("#hub-news-query").focus({ preventScroll: true });
      };
      refreshLabel.textContent = online ? "重新搜索" : "更新资讯";
      const refreshing = scope === "local" && Boolean(noticeRun);
      refresh.disabled = saved || loadState === "loading" || refreshing || (online && (!query || controller));
      refresh.classList.toggle("roam-is-updating", online && Boolean(controller));
      refresh.setAttribute("aria-busy", String(refreshing || (online && Boolean(controller))));
      if (loadState !== "ready") {
        setMarkup(
          loadState === "error"
            ? `<div class="hub-empty"><h3>${online ? "暂时无法搜索资讯" : "暂时无法加载消息"}</h3><p>${esc(error)}</p><button class="button outline" data-retry>重试</button></div>`
            : loadState === "idle"
              ? `<div class="news-suggestions"><h3>想看哪部作品的消息？</h3>
                  <div>${["罗小黑战记", "大鱼海棠", "时光代理人", "航海王"].map(title =>
                    `<button type="button" data-news-example="${title}">${title} ${A.icon("search")}</button>`).join("")}</div></div>`
              : '<div class="hub-loading' + (online ? ' news-online-loading' : '') + '" role="status">' +
                (online ? "正在搜索公开资讯…" : "正在加载站内资讯…") +
                (online ? '<span class="roam-loading-line" aria-hidden="true"></span>' : '') +
                "</div>",
        );
        for (const example of container.querySelectorAll("[data-news-example]"))
          example.onclick = () => searchOnline(example.dataset.newsExample);
        if (find("[data-retry]"))
          find("[data-retry]").onclick = async () => {
            await load(true);
            if (alive) find("#hub-news-query").focus({ preventScroll: true });
          };
        find("#hub-news-prev").disabled = find("#hub-news-next").disabled =
          true;
        find("#hub-news-page").textContent =
          loadState === "loading" ? "读取中" : "";
      } else {
        const matchesQuery = newsMatcher(query),
          matchesWork = Works.matcher(work),
          workTitle = Works.find(work)?.title;
        const onlineQuery = query ? (window.RoamPublicSearch.news(query) ? query : "")
          : work !== "general" && workTitle;
        const filtered = online ? items
          : saved ? items.filter(matchesQuery)
          : items.filter((item) => {
              const itemLanguage = item.language || (item.sourceId?.startsWith("cn-") ? "zh-CN" : "");
              return (
                (!week || Dates.weekStart(item.published) === week) &&
                (!notice || item.id === notice) &&
                matchesWork(item) &&
                (category === "all" ||
                  (category === "未结束活动"
                    ? (Array.isArray(item.eventCandidates)
                        ? item.eventCandidates.some((row) => row.status === "ready" && row.end >= A.today())
                        : datedEvent(item) && item.eventEnd >= A.today())
                    : item.category === category)) &&
                (language === "all" || itemLanguage === language) &&
                matchesQuery(item)
              );
            });
        const editions = window.RoamNewsEditorial.groupHeadlines(filtered, scope === "local");
        const pages = Math.max(1, Math.ceil(editions.length / pageSize));
        pagination.hidden = pages <= 1;
        page = Math.min(page, pages);
        setMarkup(
          filtered.length
            ? window.RoamNewsEditorial.render(
                editions.slice((page - 1) * pageSize, page * pageSize),
                {
                  work,
                  notice,
                  datedEvent,
                  workTitle: (id) => D.work(id)?.title,
                  safeURL: A.safeURL,
                  showGuide: false,
                  online,
                  bookmarks,
                },
              )
            : saved
            ? `<div class="hub-empty"><h3>${query ? "收藏里暂无匹配的资讯" : "还没有收藏的资讯"}</h3>${query ? "" : '<button type="button" class="button outline" data-news-browse>浏览资讯</button>'}</div>`
              : online
              ? `<div class="hub-empty"><h3>没找到相关资讯</h3><p>${snapshot.subject ? "可以先看作品资料，或用原文片名再搜一次。" : "如果是找展览或演出，可以带着关键词去活动地图查场次。"}</p>
                  ${snapshot.subject ? "" : `<a class="button outline" data-news-find-events href="#/map?${esc(new URLSearchParams({ city: "all", q: query }))}">去地图找活动 ${A.icon("right")}</a>`}</div>`
              : `<div class="hub-empty"><h3>站内没有匹配的消息</h3><div class="news-empty-actions">
                  ${onlineQuery ? `<button type="button" class="button solid" data-news-online-work>${query ? "在线搜这个关键词" : "在线查这部作品"}</button>` : ""}
                  <button type="button" class="button outline" data-news-clear>清除筛选</button></div></div>`,
        );
        if (find("[data-news-clear]"))
          find("[data-news-clear]").onclick = clearLocalFilters;
        if (find("[data-news-online-work]"))
          find("[data-news-online-work]").onclick = () => {
            searchOnline(onlineQuery);
            find("#hub-news-query").focus({ preventScroll: true });
          };
        if (find("[data-news-browse]")) find("[data-news-browse]").onclick = () => selectScope("local");
        find("#hub-news-page").textContent =
          `第${page}/${pages}页 · ${editions.length}${online ? "条搜索结果" : saved ? "条收藏" : "则资讯"}`;
        find("#hub-news-prev").disabled = page <= 1;
        find("#hub-news-next").disabled = page >= pages;
      }
      const timestamp = dateTime(online ? snapshot.fetchedAt : snapshot.updatedAt);
      const status = saved ? `${bookmarks.size} 条收藏` : loadState === "loading" ? ""
        : online ? [
            snapshot.error,
            snapshot.stale ? "保留上次结果" : "",
            timestamp ? "查询于 " + timestamp : "",
          ].filter(Boolean).join(" · ")
        : [
            refreshing ? "正在更新资讯…"
              : snapshot.selection ? "本站选录"
              : snapshot.stale || snapshot.status === "cached" ? "显示上次收录的公告"
              : snapshot.status === "partial" ? "部分来源暂未更新"
              : snapshot.status === "unavailable" ? "暂时未能读取公告来源"
              : snapshot.error,
            timestamp ? "更新于 " + timestamp : "",
          ].filter(Boolean).join(" · ");
      const statusText = find("#hub-news-status");
      if (statusText.textContent !== status) statusText.textContent = status;
      syncAddress();
    }
    function loadNoticeTools() {
      if (window.RoamAnnouncementAI) return;
      window.RoamNewsEditorial.loadReader().then(() => {
        if (alive && scope === "local" && loadState === "ready") draw();
      }).catch(() => {});
    }
    function scheduleFeedCheck() {
      clearTimeout(poll);
      poll = setTimeout(() => {
        if (!document.hidden && scope === "local" && !noticeRun) load();
      }, 60000);
    }
    function showNoticeMeter(visible) {
      refreshIcon.hidden = visible;
      refreshValue.hidden = refreshBar.hidden = !visible;
    }
    function stopNoticeUpdate() {
      noticeRun?.abort();
      noticeRun = null;
      clearTimeout(noticeTimer);
      clearTimeout(meterTimer);
      refreshProgress.reset();
      showNoticeMeter(false);
    }
    function finishNoticeUpdate(message = "") {
      noticeRun = null;
      if (message) {
        refreshProgress.reset();
        showNoticeMeter(false);
        A.toast(message);
      } else meterTimer = setTimeout(() => showNoticeMeter(false), 750);
      draw();
      scheduleFeedCheck();
    }
    async function checkNoticeUpdate(run, failures = 0) {
      let job;
      try {
        const signal = AbortSignal.any([run.signal, AbortSignal.timeout(6000)]);
        const response = await fetch("/api/activity-refresh-status", { signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        job = (await response.json()).notices;
        if (typeof job?.refreshing !== "boolean") throw new Error();
      } catch {
        if (noticeRun !== run) return;
        if (failures < 2) noticeTimer = setTimeout(() => checkNoticeUpdate(run, failures + 1), 1400);
        else finishNoticeUpdate("暂时无法读取更新进度，可以稍后再试。");
        return;
      }
      if (noticeRun !== run) return;
      if (job.refreshing) {
        if (Number.isFinite(job.progress)) refreshProgress.set(Math.min(96, job.progress * 100));
        noticeTimer = setTimeout(() => checkNoticeUpdate(run), 1100);
        return;
      }
      refreshProgress.set(97);
      await load(true);
      if (noticeRun !== run) return;
      if (snapshot.error) return finishNoticeUpdate("公告暂时无法同步，可以再试一次。");
      if (snapshot.refreshing) {
        noticeTimer = setTimeout(() => checkNoticeUpdate(run), 1100);
        return;
      }
      await refreshProgress.set(100);
      if (noticeRun === run) finishNoticeUpdate();
    }
    async function startNoticeUpdate(requestRefresh) {
      if (noticeRun || scope !== "local") return;
      const run = noticeRun = new AbortController();
      clearTimeout(poll);
      clearTimeout(meterTimer);
      refreshProgress.reset();
      showNoticeMeter(true);
      draw();
      if (requestRefresh) {
        try {
          const signal = AbortSignal.any([run.signal, AbortSignal.timeout(12000)]);
          const response = await fetch("/api/refresh", { method: "POST", signal });
          if (!response.ok) throw new Error();
        } catch {
          if (noticeRun === run) finishNoticeUpdate("暂时未能更新，可以再试一次。");
          return;
        }
      }
      if (noticeRun === run) checkNoticeUpdate(run);
    }
    async function readOnline(params, signal) {
      for (let attempt = 0; ; attempt++) {
        const response = await fetch("/api/news-search?" + params, { signal, cache: "no-store" });
        const data = await response.json().catch(() => {
          signal.throwIfAborted();
          throw new Error("暂时连不上资讯服务，可以先查站内公告。");
        });
        // A short retry gives the request ahead of this one time to finish.
        const wait = data.retryAfter;
        if (Array.isArray(data.items) && data.items.length) return data;
        if (response.ok && !data.error && Array.isArray(data.items)) return data;
        if (!response.ok || !Number.isFinite(wait) || wait < 1 || wait > 3 || attempt >= 2)
          throw new Error(data.error || "暂时查不到资讯，请稍后再试。");
        signal.throwIfAborted();
        await new Promise((resolve) => {
          const timer = setTimeout(done, wait * 1000);
          function done() {
            clearTimeout(timer);
            signal.removeEventListener("abort", done);
            resolve();
          }
          signal.addEventListener("abort", done, { once: true });
        });
        signal.throwIfAborted();
      }
    }

    async function load(force = false, restore = false) {
      const token = ++sequence,
        online = scope === "online",
        requestedQuery = query;
      loadNoticeTools();
      clearTimeout(poll);
      clearTimeout(requestTimeout);
      controller?.abort();
      controller = null;
      if (scope !== "local") stopNoticeUpdate();
      if (scope === "saved") {
        lastScope = scope;
        snapshot = {};
        items = readBookmarks();
        loadState = "ready";
        draw();
        return;
      }
      if (online && !window.RoamPublicSearch.news(requestedQuery)) {
        query = "";
        loadState = "idle";
        items = [];
        snapshot = {};
        draw();
        return;
      }
      const keep =
        loadState === "ready" && lastScope === scope && (!online || lastQuery === query);
      error = "";
      if (!keep) {
        loadState = "loading";
        items = [];
        snapshot = {};
        draw();
      } else {
        refresh.disabled = true;
        if (online) {
          refresh.classList.add("roam-is-updating");
          refresh.setAttribute("aria-busy", "true");
          find("#hub-news-status").textContent = "正在重新查询公开资讯…";
        }
      }
      let current;
      try {
        const previous = online && restore && !force && recentSearches.get(requestedQuery);
        if (previous) {
          snapshot = previous;
        } else if (online) {
          current = new AbortController();
          controller = current;
          requestTimeout = setTimeout(() => current.abort(), 15000);
          const params = new URLSearchParams({ q: requestedQuery });
          if (force) params.set("refresh", "1");
          const data = await readOnline(params, current.signal);
          if (!alive || token !== sequence) return;
          snapshot = data;
          if (!guided && Array.isArray(data.items) && (data.items.length || !data.error)) {
            recentSearches.delete(requestedQuery);
            recentSearches.set(requestedQuery, data);
            if (recentSearches.size > 12) recentSearches.delete(recentSearches.keys().next().value);
          }
        } else {
          const data = await A.loadFeed(force);
          if (!alive || token !== sequence) return;
          snapshot = data;
          lastCheck = Date.now();
        }
        items = Array.isArray(snapshot.items) ? snapshot.items : [];
        if (!items.length && snapshot.error) {
          loadState = "error";
          error = snapshot.error;
        } else {
          loadState = "ready";
          lastScope = scope;
          lastQuery = query;
        }
      } catch (caught) {
        if (!alive || token !== sequence) return;
        error = caught.name === "AbortError" ? "读取超时，请重试。"
          : caught instanceof TypeError ? "暂时连不上资讯服务，请检查网络后重试。"
          : caught.message || "暂时未能读取资讯。";
        if (keep) {
          loadState = "ready";
          snapshot = { ...snapshot, stale: true, error };
        } else loadState = "error";
      } finally {
        if (current && controller === current) {
          clearTimeout(requestTimeout);
          controller = null;
        }
      }
      if (!alive || token !== sequence) return;
      draw();
      if (!guided && scope === "local" && !noticeRun) {
        if (snapshot.refreshing && !snapshot.error) startNoticeUpdate(false);
        else scheduleFeedCheck();
      }
    }
    function rememberScope() {
      scopeViews.set(scope, { query, draft, page });
    }
    function selectScope(next) {
      if (next === scope) return;
      const prefill = next === "online" && scope === "local" ? draft : "";
      rememberScope();
      scope = next;
      ({ query, draft, page } = scopeViews.get(next) || { query: "", draft: prefill, page: 1 });
      find("#hub-news-query").value = draft;
      load(next === "local", true);
    }
    function searchOnline(value = draft.trim()) {
      if (!window.RoamPublicSearch.news(value)) {
        A.toast(
          "请输入公开作品名或主题词（2—48字），不要填写联系方式、地址或密钥。",
        );
        return;
      }
      if (scope !== "online") rememberScope();
      scope = "online";
      query = draft = value;
      find("#hub-news-query").value = draft;
      page = 1;
      load();
    }
    function clearOnlineSearch() {
      query = draft = "";
      page = 1;
      find("#hub-news-query").value = "";
      load();
    }
    function clearLocalFilters() {
      query = draft = "";
      week = notice = "";
      work = category = language = "all";
      page = 1;
      find("#hub-news-query").value = "";
      for (const id of ["hub-news-work", "hub-news-type", "hub-news-language"])
        find("#" + id).value = "all";
      load();
      find("#hub-news-query").focus({ preventScroll: true });
    }
    find("#hub-news-search").onsubmit = (event) => {
      event.preventDefault();
      draft = find("#hub-news-query").value;
      if (scope === "online") searchOnline();
      else {
        query = draft.trim();
        page = 1;
        draw();
      }
    };
    function updateQuery(event) {
      if (event.isComposing) return;
      draft = event.target.value;
      if (scope !== "online") {
        query = draft.trim();
        page = 1;
        draw();
      } else if (query && !draft.trim()) clearOnlineSearch();
    }
    const queryInput = find("#hub-news-query");
    queryInput.addEventListener("input", updateQuery);
    queryInput.addEventListener("compositionend", updateQuery);
    newsTabs.forEach((button, index) => {
      button.onclick = () => {
        const next = button.dataset.newsScope;
        if (next === scope) return;
        motion.section(container, () => selectScope(next), Math.sign(index - newsTabs.findIndex(tab => tab.dataset.newsScope === scope)),
          scopeRail);
      };
    });
    find("#hub-news-list").addEventListener("click", (event) => {
      const noticeLink = event.target.closest("[data-news-notice]");
      if (noticeLink && !event.button && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        const id = noticeLink.dataset.newsNotice;
        const row = items.find((item) => item.id === id);
        if (!row) return;
        closeNotice?.();
        closeNotice = window.RoamNewsEditorial.openNotice(row, noticeLink, () => noticeFocus(id));
        if (closeNotice) event.preventDefault();
        return;
      }
      const control = event.target.closest("[data-news-bookmark]");
      if (!control) return;
      const id = control.dataset.newsBookmark;
      const item = bookmarkRecord(items.find((row) => row.id === id));
      if (!item) return;
      const previous = readBookmarks();
      const exists = previous.some((row) => row.id === id);
      A.save(bookmarkKey, exists ? previous.filter((row) => row.id !== id) : [item, ...previous].slice(0, 150));
      const current = readBookmarks();
      if (current.some((row) => row.id === id) === exists) {
        A.toast("暂时无法保存收藏");
        return;
      }
      if (scope === "saved") items = current;
      draw();
      const updated = find(`[data-news-bookmark="${CSS.escape(id)}"]`);
      (updated || find("[data-news-bookmark]") || find("button[data-news-scope=saved]")).focus({ preventScroll: true });
      if (!exists && !A.motion.matches) updated?.querySelector(".ui-icon")?.animate(
        [{ transform: "scale(.85)" }, { transform: "scale(1.16)", offset: .55 }, { transform: "scale(1)" }],
        { duration: 220, easing: "ease-out" },
      );
      A.toast(exists ? "已取消收藏" : "已收藏资讯");
    });
    find("#hub-news-work").onchange = (event) => selectWork(event.target.value);
    find("#hub-news-type").onchange = (event) => {
      category = event.target.value;
      page = 1;
      draw();
    };
    find("#hub-news-language").onchange = (event) => {
      language = event.target.value;
      page = 1;
      draw();
    };
    function goPage(step) {
      page += step;
      draw();
      const results = find("#hub-news-list");
      results.focus({ preventScroll: true });
      results.scrollIntoView({ block: "start", behavior: "instant" });
      motion.reveal(results, { scope: "section", direction: step, distance: 12, duration: 225 });
    }
    find("#hub-news-prev").onclick = () => goPage(-1);
    find("#hub-news-next").onclick = () => goPage(1);
    refresh.onclick = () => {
      if (scope !== "online") return startNoticeUpdate(true);
      if (draft.trim() !== query) return searchOnline();
      return load(true);
    };
    const visible = () => {
      if (
        !guided && !document.hidden &&
        scope === "local" &&
        !noticeRun &&
        Date.now() - lastCheck >= 60000
      )
        load();
    };
    document.addEventListener("visibilitychange", visible);
    const savedPinsChanged = (event) => {
      if (event.key === Works.storageKey || event.key === null) {
        if (work !== "all" && !Works.find(work)) work = "all";
        draw();
      }
    };
    window.addEventListener("storage", savedPinsChanged);
    // Returning from an article's map point restores the results from this tab.
    load(!guided && scope === "local", !guided);
    return () => {
      alive = false;
      sequence++;
      clearTimeout(poll);
      clearTimeout(requestTimeout);
      controller?.abort();
      stopNoticeUpdate();
      closeWorkPins?.();
      closeNotice?.();
      stopEditorial();
      stopTabRail();
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("storage", savedPinsChanged);
    };
  }
  window.RoamNewsPage = { mount };
})();
