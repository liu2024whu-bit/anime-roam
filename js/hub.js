/* 精选首页与按需联网资料。公共作品查询与个人片单分开，片单仅保存在本机。 */
(() => {
  "use strict";
  const A = window.Roam,
    { D, $, $$, esc } = A;
  const motion = window.RoamPageMotion;
  const art = window.RoamCatalogArt;
  const platforms = window.RoamPlatforms;
  const collection = window.RoamCollection;
  const recommendations = window.RoamRecommendations;
  const { imageURL, coverImage, bindImages } = art;
  const memo = new Map();
  const seasonPath = "/api/catalog?mode=season";
  const broadcastPlatforms = { bilibili: "B 站", tencent: "腾讯视频", iqiyi: "爱奇艺", youku: "优酷" };
  const weekdayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const searchOrders = [["recommended", "推荐"], ["latest", "最近首播"], ["heat", "收藏热度"]];
  const discoverTitles = {
    featured: { title: "探索动画", art: "discover", scene: "hei-keyvisual-cover.webp", focus: "center 12%", name: "罗小黑战记", href: "#/work/hei?panel=story" },
    topics: { title: "作品专题", art: "topics", scene: "hei-scene-3.jpg", focus: "center 32%", name: "罗小黑战记", href: "#/work/hei?panel=cast&person=hei" },
    characters: { title: "角色搜索", art: "characters", scene: "topic-wuxian-2.jpg", focus: "center 37%", name: "无限", href: "#/work/hei?panel=cast&person=wuxian" },
    season: { title: "新番时间表", art: "season", scene: "featured/593863-24ede1324074.webp", focus: "center 55%", name: "罗小黑战记 学前篇", href: "#/subject/593863" },
    popular: { title: "动画热榜", art: "popular" },
    saved: { title: "我的片单", art: "watchlist", scene: "hei-scene-2.jpg", focus: "center 41%", name: "罗小黑战记", href: "#/work/hei?panel=gallery" },
  };
  const catalogGenres = ["治愈", "奇幻", "冒险", "日常", "科幻", "运动", "音乐", "玄幻", "仙侠", "武侠", "悬疑", "推理"];
  const counts = new Intl.NumberFormat("zh-CN");
  let homeSearchIntent, homeQueryDraft = "", pendingWorkVisit;

  function broadcastWeek() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const noon = new Date(today + "T12:00:00");
    const weekday = noon.getDay() || 7;
    const dates = weekdayNames.map((name, index) => {
      const date = new Date(noon);
      date.setDate(noon.getDate() - weekday + index + 1);
      return { name, iso: window.RoamCalendarModel.iso(date) };
    });
    return { weekday, dates };
  }
  async function request(path, signal, force = false) {
    const cached = memo.get(path);
    if (!force && cached && Date.now() - cached.at < (cached.data.incomplete ? 30000 : 900000)) return cached.data;
    const response = await fetch(path, { signal, cache: "no-store" });
    if (response.headers.get("content-type")?.includes("text/html")) {
      throw new Error("当前网址还没有接上资料服务。");
    }
    const data = await response.json().catch((error) => {
      if (error.name === "AbortError") throw error;
      throw new Error("暂时未能读取资料。");
    });
    if (!response.ok || !data || data.error)
      throw new Error(data?.error || "暂时未能读取资料。");
    if (!data.incomplete) memo.set(path, { data, at: Date.now() });
    if (memo.size > 80) memo.delete(memo.keys().next().value);
    return data;
  }
  const { read: readBooks, toggle: saveBook } = collection;
  const localShelf = window.RoamCatalogSearch.createReader(request, A.today).shelves;
  function subjectLink(id) {
    const current = location.hash.slice(1);
    let from = A.routeParams().get("from");
    if (/^\/discover(?:\?|$)/.test(current)) {
      const query = new URLSearchParams(current.split("?")[1] || "");
      query.set("focus", String(id));
      from = "/discover?" + query;
    }
    return (
      "#/subject/" +
      id +
      (from && /^\/discover(?:\?|$)/.test(from)
        ? "?" + new URLSearchParams({ from })
        : "")
    );
  }
  function activatedSubject(event) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return "";
    const link = event.target.closest?.('a[href^="#/subject/"]');
    return link?.getAttribute("href").match(/^#\/subject\/(\d+)(?:\?|$)/)?.[1] || "";
  }
  function rememberWorkVisit(item, editions, observedSearch) {
    const version = recommendations.preferenceVersion();
    pendingWorkVisit = item ? {
      id: String(item.id), editions, version,
      counted: observedSearch?.id === item.id && observedSearch?.version === version,
    } : null;
  }
  function cardMeta(item, order) {
    const year = item.year || String(item.date || "").match(/^\d{4}/)?.[0];
    const format = window.RoamCatalogLabels.label(item);
    const date = order === "latest" && item.date ? item.date : year || "年份待定";
    const detail = order === "heat" && item.collected ? counts.format(item.collected) + " 人收藏"
      : order === "latest" && /^\d{4}-\d{2}-\d{2}$/.test(date) && date > A.today() ? "待播" : format;
    return [date, detail].filter(Boolean).join(" · ");
  }
  function broadcastLink(release, title) {
    const url = A.safeURL(release.url);
    if (!/^https?:\/\//.test(url)) return "";
    const platform = broadcastPlatforms[release.platform] || "播出平台";
    const schedule = release.url === release.source || url.startsWith("https://www.tvmaze.com/shows/");
    const label = schedule ? platform + "排期" : platform;
    return `<a class="hub-air-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(label + " · " + title)}">${esc(label)} ${A.icon("external")}</a>`;
  }
  function platformLink(link, caption, css = "") {
    return `<a class="${css}" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">${esc(caption)} ${A.icon("external")}</a>`;
  }
  function platformSearch(title) {
    const series = platforms.collection(title);
    const matches = platforms.lookup(title).filter(link => link.platform !== series?.platform);
    const direct = series ? platformLink(series, "腾讯视频 · 系列页", "platform-series") : "";
    if (!matches.length) return direct;
    return `${direct}<details>
      <summary>${series ? "其他平台" : "去平台搜"} ${A.icon("right")}</summary>
      <div>${matches.map(link => platformLink(link, link.name)).join("")}</div>
    </details>`;
  }
  function cards(items, { progress = false, showPlatforms = false, order, reasons, broadcastDay, startNumber } = {}) {
    art.remember(items);
    const saved = readBooks();
    return items
      .map((item, index) => {
        const number = startNumber ? ` data-number="${String(startNumber + index).padStart(2, "0")}"` : "";
        const catalogId = Number.isSafeInteger(item.id) && item.id > 0;
        const stream = collection.streaming(item);
        const canSave = catalogId || stream;
        const broadcast = item.broadcast;
        const broadcasts = item.broadcasts || (broadcast ? [broadcast] : []);
        const on = canSave && saved.some((v) => v.id === item.id || item.alternateIds?.includes(v.id));
        const link = catalogId ? subjectLink(item.id) : stream?.url || A.safeURL(broadcast?.url);
        const external = catalogId ? "" : ' target="_blank" rel="noopener noreferrer"';
        const airTime = broadcast?.delayed ? "" : broadcast?.time;
        const airDateTime = broadcastDay && airTime ? broadcastDay + "T" + airTime + "+08:00" : airTime;
        const air = broadcast && (broadcast.delayed || airTime || broadcast.episode)
          ? `<span class="hub-air-cue">${airTime ? `<time datetime="${esc(airDateTime)}">${esc(airTime)}</time>` : ""}
            ${broadcast.delayed ? '<span>延期</span>' : ""}${broadcast.episode ? `<span>${esc(broadcast.episode)}</span>` : ""}</span>`
          : "";
        const airLinks = broadcasts.map((release) => broadcastLink(release, item.title)).join("");
        const platform = showPlatforms && catalogId && !broadcast && !stream && platforms.direct(item.id)[0];
        const reason = reasons?.get(item.id);
        const cover = reason ? { ...item, image: "", thumbnail: "" } : item;
        const sources = art.coverSources(cover, true, { compact: true, lookup: Boolean(startNumber && !reason && catalogId) });
        const score = Number(item.score);
        const rating = score > 0 && score <= 10 ? `<span class="hub-score"><span>评分</span><b>${score.toFixed(1)}</b></span>` : "";
        const cardDetails = broadcast
          ? `${air}<span class="hub-air-links">${airLinks}</span>`
          : stream ? broadcastLink(stream, item.title)
            : `<span title="${esc(broadcastDay ? "来自 Bangumi 周放送表" : item.date || "日期见作品资料")}">${broadcastDay ? "每周放送" : esc(cardMeta(item, order))}</span>${rating}`;
        return `<article class="hub-anime"${broadcast ? ` data-broadcast="${esc(broadcast.platform || "bilibili")}"` : ""}>
          <a href="${esc(link)}"${external}${number} aria-label="${esc(item.title)}" data-visual-subject="${esc(item.id)}" class="hub-poster${sources.length ? "" : " image-unavailable"}">
            ${coverImage(cover, true, { sources })}
          </a>
          <div class="hub-card-title">
            <a href="${esc(link)}"${external} title="${esc(item.title)}"><h3>${esc(item.title)}${external ? " " + A.icon("external") : ""}</h3></a>
            ${canSave ? `<button data-book="${item.id}" class="hub-book" aria-label="${on ? "从片单移除" : "收藏"}${esc(item.title)}" aria-pressed="${on}">${A.icon("heart", on)}</button>` : ""}
          </div>
          <p class="hub-card-meta">${cardDetails}</p>
          ${platform ? platformLink(platform, platform.name, "edition-platform") : ""}
          ${reason ? `<div class="home-recommendation-reason"><span>${esc(reason)}</span>
            <button type="button" data-skip-pick="${esc(item.id)}" aria-label="暂时不推荐《${esc(item.title)}》" title="30 天内不再推荐这部">跳过</button></div>` : ""}
          ${progress && canSave ? window.RoamWatchlist.card(item, link) : ""}
        </article>`;
      })
      .join("");
  }
  function bindBooks(items, root = document, onChange) {
    bindImages(root);
    for (const button of $$('[data-book^="tvmaze-"],[data-book^="bili-"]', root)) {
      const item = items.find(row => row.id === button.dataset.book);
      const card = button.closest(".hub-anime");
      if (!card || !collection.streaming(item)) continue;
      card.onclick = event => {
        if (event.target.closest("a[href]")) recommendations.recordWork(item);
      };
    }
    $$("[data-book]", root).forEach(
      (b) =>
        (b.onclick = () => {
          const id = collection.itemId(b.dataset.book);
          const item = items.find((i) => i.id === id);
          if (!item) return;
          const previous = item.alternateIds?.length && readBooks().find((v) => item.alternateIds.includes(v.id));
          const saved = saveBook(previous || item);
          if (saved === null) return;
          b.setAttribute("aria-pressed", String(saved));
          b.setAttribute(
            "aria-label",
            (saved ? "从片单移除" : "收藏") + item.title,
          );
          b.innerHTML = A.icon("heart", saved);
          if (saved && !A.motion.matches) $(".ui-icon", b)?.animate(
            [{ transform: "scale(.85)" }, { transform: "scale(1.16)", offset: .56 }, { transform: "scale(1)" }],
            { duration: 225, easing: "cubic-bezier(.2, .7, .35, 1)" },
          );
          onChange?.(saved, item);
        }),
    );
  }
  function tabsMarkup(tabs, active, attribute) {
    return `<div class="hub-tabs" role="group">${tabs.map(([id, name]) =>
      `<button type="button" ${attribute}="${id}" aria-pressed="${active === id}">${name}</button>`,
    ).join("")}</div>`;
  }
  function sourceLine(data, retryLabel = "重试在线读取") {
    if (data.localFallback) {
      if (data.pending) return '<span role="status">已显示站内结果，正在补充在线资料…</span>';
      return `<span>已显示站内资料</span><button class="text-link" type="button" data-retry-live>${esc(retryLabel)}</button>`;
    }
    const source = data.indexed ? "Bangumi 与站内收录" : (data.source || "Bangumi 公开资料").split(" · ")[0];
    const note = data.incomplete ? "部分结果暂未读到" : data.scanLimit ? `已排序来源前 ${data.scanLimit} 条` : "";
    const status = [source, data.stale && "缓存资料", note].filter(Boolean).join(" · ");
    return `<span>${esc(status)}</span><a href="https://bgm.tv" target="_blank" rel="noopener noreferrer">查看来源 ${A.icon("external")}</a>`;
  }
  function errorHTML(error) {
    return `<div class="hub-empty"><h3>暂时无法加载资料</h3><p>${esc(error.message)}</p><button class="button outline" data-retry>重试</button></div>`;
  }
  function mountHome(container) {
    const editorial = window.RoamHomeEditorial;
    const watch = window.RoamWatchlist;
    const controller = new AbortController();
    let stopCollection, shelf, fullShelf = false, revision = 0, readingItems = [], refreshTimer;
    container.innerHTML = `<section class="hub-home wrap">
      <div class="home-feature">
        <div id="home-spotlight"></div>
        <div class="home-quick-access">
          <form class="home-anime-search" role="search" aria-label="搜索动画作品">
            <input id="home-animation-query" type="search" maxlength="60" placeholder="搜片名或原名" aria-label="动画片名" autocomplete="off" required>
            <button type="submit">搜索 ${A.icon("search")}</button>
          </form>
          ${window.RoamHomeShortcuts.render()}
        </div>
      </div>
      <div id="home-reading"></div>
      <p class="sr-only" id="home-reading-status" role="status"></p>
      <div id="hub-home-body"></div>
      <div id="home-updates"></div>
    </section>`;
    const stopSpotlight = editorial.mountSpotlight($("#home-spotlight", container));
    const stopUpdates = editorial.mountUpdates($("#home-updates", container));
    const reading = $("#home-reading", container);
    const readingStatus = $("#home-reading-status", container);
    const body = $("#hub-home-body", container);
    const search = $(".home-anime-search", container);
    const query = $("#home-animation-query", search);
    editorial.mountSuggestions(query, localShelf, controller.signal);
    query.value = typeof history.state?.roamHomeQuery === "string" ? history.state.roamHomeQuery : homeQueryDraft;
    function rememberHomeQuery() {
      homeQueryDraft = window.RoamPublicSearch.catalog(query.value) ? query.value : "";
      if (history.state?.roamHomeQuery !== homeQueryDraft)
        history.replaceState({ ...history.state, roamHomeQuery: homeQueryDraft }, "");
    }
    rememberHomeQuery();
    query.addEventListener("change", rememberHomeQuery, { signal: controller.signal });
    search.onsubmit = (event) => {
      event.preventDefault();
      const title = query.value.trim();
      if (!title) {
        query.value = "";
        query.reportValidity();
        return;
      }
      if (!window.RoamPublicSearch.catalog(title)) return A.toast("请输入公开片名，不要填写个人资料。");
      rememberHomeQuery();
      homeSearchIntent = { query: title, version: recommendations.preferenceVersion() };
      window.RoamNavigation.go("#/discover?" + new URLSearchParams({ q: title }), query);
    };

    function keepFocus(root, update, fallback) {
      const active = document.activeElement;
      if (!root.contains(active)) return update();
      const marker = ["data-home-collection", "data-book", "data-home-advance", "data-visual-subject"]
        .find(name => active.hasAttribute(name));
      const selector = marker ? "[" + marker + "]" : active.matches(".hub-card-title a")
        ? ".hub-card-title a" : active.id ? "[id]" : "a[href]";
      const key = marker || (active.id ? "id" : "href");
      const identity = active.getAttribute(key);
      const visible = () => $$(selector, root).filter(node => !node.disabled && !node.closest("[hidden]"));
      const index = visible().indexOf(active);
      update();
      const next = visible();
      const match = identity && next.find(node => node.getAttribute(key) === identity);
      const nearby = identity && index >= 0 && selector !== "[id]" && next[Math.min(index, next.length - 1)];
      (match || nearby || fallback())?.focus({ preventScroll: true });
    }

    function renderReading() {
      readingItems = watch.continueWatching(readBooks());
      keepFocus(reading, () => editorial.renderReading(reading, readingItems, {
        cover: (item) => coverImage(item, true, { compact: true }),
        link: (item) => collection.streaming(item)?.url || "#/subject/" + item.id + "?" + new URLSearchParams({
          from: "/discover?mode=saved&status=watching&focus=" + item.id,
        }),
      }), () => query);
      bindImages(reading);
    }

    reading.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-home-advance]");
      if (!button) return;
      const index = readingItems.findIndex(item => String(item.id) === button.dataset.homeAdvance);
      if (index === -1) return;
      const item = readingItems[index];
      try {
        const state = await watch.writeProgress(() => watch.advance(item), controller.signal);
        if (controller.signal.aborted || !button.isConnected) return;
        const summary = watch.summary(item, state);
        readingStatus.textContent = item.title + "，" + summary;
        if (state.status === "completed") {
          renderReading();
          A.toast(item.title + " 已记为看过");
        } else {
          const label = $("[data-reading-progress]", button.closest(".home-reading-item"));
          label.textContent = summary;
          motion.text(label);
        }
      } catch (error) { if (!controller.signal.aborted) A.toast(error.message); }
    }, { signal: controller.signal });

    function showCollection() {
      const hasLocalPoster = (item) => Boolean(A.featuredPoster(item.id));
      const available = shelf.items.filter(hasLocalPoster);
      const excluded = window.RoamWatchlist.recommendationExclusions();
      for (const item of readBooks()) excluded.add(String(item.id));
      const suggested = recommendations.rankWorks(available, 12, excluded);
      const related = recommendations.relatedWorks(shelf.items, excluded);
      if (suggested.length < 2) {
        const used = new Set([...excluded, ...related.map(({ item }) => item.id)]);
        const textPicks = recommendations.rankWorks(shelf.items.filter(item => !hasLocalPoster(item)), 3 - related.length, used);
        related.push(...textPicks);
      }
      stopCollection?.();
      keepFocus(body, () => {
        stopCollection = editorial.mountCollection(body, shelf, {
          renderCards: cards,
          bindCards: (shown, target) => bindBooks(shown, target, renderReading),
          sourceHTML: sourceLine(shelf),
          suggested,
          related,
          genre: recommendations.preferredGenre(shelf.items, catalogGenres),
        });
      }, () => $('[data-home-collection][aria-pressed="true"]', body) || $("#home-collection-title", body));
      body.onclick = (event) => {
        const id = activatedSubject(event);
        if (!id) return;
        const item = shelf.items.find((row) => String(row.id) === id)
          || related.find(({ item: row }) => String(row.id) === id)?.item;
        rememberWorkVisit(item, shelf.items);
      };
    }

    async function draw() {
      const token = ++revision;
      let expand = recommendations.status().count > 0 && !fullShelf;
      if (shelf && !expand) {
        showCollection();
        return;
      }
      if (!shelf) body.innerHTML = '<div class="hub-loading">正在打开片单…</div>';
      const signal = controller.signal;
      try {
        const path = "/api/catalog?mode=featured&view=" + (expand ? "all&fields=cards" : "home");
        const data = await request(path, signal).catch(async (error) => {
          if (signal.aborted || token !== revision) throw error;
          if (shelf) {
            expand = false;
            return shelf;
          }
          const local = await request("data/featured-shelf.json", signal);
          if (!Array.isArray(local.items)) throw error;
          expand = true;
          return { ...local, stale: true };
        });
        if (signal.aborted || token !== revision) return;
        shelf = data;
        fullShelf = expand;
        showCollection();
      } catch (error) {
        if (signal.aborted || token !== revision || shelf) return;
        body.innerHTML = errorHTML(error);
        $("[data-retry]", body).onclick = draw;
      }
    }

    const stopPreferences = recommendations.watchStorage(draw);
    watch.watchStorage(() => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        renderReading();
        draw();
      }, 0);
    }, controller.signal);
    renderReading();
    draw();
    return () => {
      controller.abort();
      clearTimeout(refreshTimer);
      stopPreferences();
      stopCollection?.();
      body.onclick = null;
      stopUpdates();
      stopSpotlight();
    };
  }
  function mountDiscoverTopics(root) {
    const topics = window.RoamCustomTopics;
    root.innerHTML = `<section class="discover-topic-tools" aria-label="我的专题">
      <div class="discover-topic-bar">
        <a class="discover-topic-library" href="#/my-topics">我的专题 ${A.icon("right")}</a>
        <a class="button solid" href="#/my-topics?new=1&amp;pin=1">新建专题</a>
      </div>
    </section><div class="discover-topic-deck"></div>`;
    const deck = $(".discover-topic-deck", root);
    const art = new AbortController();
    window.RoamWorkView.fitTopicArt(deck, art.signal);
    let visibleCards;

    function draw() {
      const cards = window.RoamWorkView.topicCards("/discover?mode=topics", topics.pinnedTopics());
      if (cards !== visibleCards) {
        deck.innerHTML = cards;
        visibleCards = cards;
      }
    }

    const onStorage = (event) => {
      if (event.key === "roam.custom-topics-v1" || event.key === null) draw();
    };
    addEventListener("storage", onStorage);
    addEventListener("roam-custom-topics-change", draw);
    draw();
    return () => {
      removeEventListener("storage", onStorage);
      removeEventListener("roam-custom-topics-change", draw);
      art.abort();
    };
  }

  function mountDiscover(container, previewMode) {
    const navigation = window.RoamNavigation;
    const preview = Boolean(previewMode);
    const params = preview ? new URLSearchParams({ mode: previewMode }) : A.routeParams(),
      controller = new AbortController(),
      previousSelection = preview ? null : history.state?.roamDiscover,
      returnHint =
        params.get("focus") ||
        (previousSelection?.route === location.hash
          ? previousSelection.subject
          : ""),
      returnSubject = /^[1-9]\d{0,9}$/.test(returnHint || "")
        ? String(returnHint)
        : "";
    const find = (selector) => $(selector, discover);
    const restoreCardOnly = returnSubject && !navigation.position();
    const tabViews = new Map();
    let alive = true,
      mode = params.get("mode") || "featured",
      keyword = params.get("q") || "",
      tag = params.get("tag") || "",
      character = /^[1-9]\d{0,8}$/.test(params.get("character") || "")
        ? Number(params.get("character"))
        : null,
      watchStatus = window.RoamWatchlist.validStatus(params.get("status"))
        ? params.get("status")
        : "all",
      bookOrder = window.RoamCollection.orders.some(
        ([id]) => id === params.get("order"),
      )
        ? params.get("order")
        : "recent";
    let page = Math.max(1, Math.min(999, Math.trunc(Number(params.get("page"))) || 1));
    let searchOrder = searchOrders.find(([id]) => id === params.get("sort"))?.[0] || "recommended";
    const heatPreferenceKey = "animation-heat-filters";
    const heatKeys = ["days", "region", "board", "source"];
    let heatFilters = window.RoamHeatRank.normalize(heatKeys.some((key) => params.has(key))
      ? Object.fromEntries(heatKeys.map((key) => [key, params.get(key)]))
      : A.read(heatPreferenceKey, {}));
    const requestedDay = Number(params.get("day"));
    let weekday = Number.isInteger(requestedDay) && requestedDay >= 1 && requestedDay <= 7
        ? requestedDay : broadcastWeek().weekday,
      seasonFollow = params.get("follow") === "1",
      seasonRead,
      sequence = 0,
      items = [],
      searchMatches = [],
      featuredTitles = [],
      stopCharacters,
      stopHeat,
      stopTopics,
      focusRevision = 0,
      observedSearch = null,
      resultRequest,
      displayedGroup,
      activeGuide;
    const reader = window.RoamCatalogSearch.createReader(request, A.today);
    const onFocusIntent = () => focusRevision++,
      intentEvents = ["pointerdown", "keydown", "focusin", "wheel"];
    for (const event of intentEvents)
      document.addEventListener(event, onFocusIntent, true);
    function rememberSelection(id) {
      history.replaceState(
        {
          ...history.state,
          roamDiscover: { route: location.hash, subject: String(id) },
        },
        "",
      );
    }
    const onOpenSubject = (event) => {
      const id = activatedSubject(event);
      if (!id) return;
      rememberSelection(id);
      const item = items.find((row) => String(row.id) === id);
      const searchList = mode === "search" && searchMatches.length ? searchMatches : items;
      rememberWorkVisit(item, searchList, mode === "search" ? observedSearch : null);
    };
    if (mode === "national") mode = "featured";
    if (mode === "heat") mode = "popular";
    if (
      ![
        "season",
        "popular",
        "curated",
        "featured",
        "saved",
        "search",
        "topics",
        "characters",
      ].includes(mode)
    )
      mode = "featured";
    if (mode !== "saved" && mode !== "characters") {
      if (keyword && !window.RoamPublicSearch.catalog(keyword)) {
        keyword = "";
        mode = "featured";
      }
      if (keyword) mode = "search";
      if (tag) mode = "curated";
    }
    const learnHomeSearch = !preview && mode === "search" && keyword === homeSearchIntent?.query;
    const homeSearchVersion = learnHomeSearch ? homeSearchIntent.version : undefined;
    if (!preview) homeSearchIntent = null;
    const tabMode = () => ["curated", "search"].includes(mode) ? "featured" : mode;
    const genres = [...catalogGenres];
    if (tag && !genres.includes(tag)) genres.push(tag);
    container.innerHTML = `<section class="hub-discover wrap" aria-labelledby="discover-title">
      <header class="hub-discover-title">
        <h1 id="discover-title" class="editorial-title" data-motion-title data-motion-title-turn></h1>
        <a class="discover-scene" hidden><span class="discover-scene-label"><span></span>${A.icon("right")}</span></a>
      </header>
      <div class="discover-navigation">
        <div class="hub-section-bar">${tabsMarkup(
        [
          ["featured", "片单"],
          ["topics", "专题"],
          ["characters", "角色"],
          ["season", "新番"],
          ["popular", "热榜"],
        ],
        tabMode(),
        "data-discover-mode",
      )}</div>
        <form class="hub-search" id="hub-search" role="search" aria-label="动画作品">
          <input id="hub-query" maxlength="60" value="${esc(keyword)}" type="search" list="hub-work-suggestions" autocomplete="off" enterkeyhint="search" placeholder="搜片名或原名" aria-label="搜索动画">
          <datalist id="hub-work-suggestions"></datalist>
          <button type="button" class="hub-clear-search" id="hub-clear-search" aria-label="清除搜索" title="清除搜索" hidden><span aria-hidden="true">×</span></button>
          <button type="submit">搜索 ${A.icon("search")}</button>
        </form>
      </div>
      <div data-motion-panel>
      <div id="hub-subfilters" class="hub-subfilters"></div>
      <div class="discover-results-head">
        <p class="hub-discover-meta" id="hub-discover-meta" role="status"></p>
        <nav class="platform-search" aria-label="在视频平台搜索此片名" hidden></nav>
        <div class="discover-actions">
          <label class="discover-genre"><span>题材</span><select id="hub-genre" aria-label="按题材筛选"><option value="featured">精选</option><option value="">全部题材</option>${genres.map((genre) => `<option value="${esc(genre)}">${esc(genre)}</option>`).join("")}</select></label>
          <button type="button" class="hub-shuffle" id="hub-shuffle" aria-label="从当前作品中随机选一部">随机一部 ${A.icon("refresh")}</button>
        </div>
        <fieldset class="discover-order" hidden>
          <legend class="sr-only">搜索结果排序</legend>
          ${searchOrders.map(([id, label]) => `<label><input class="sr-only" type="radio" name="discover-order" value="${id}"><span>${label}</span></label>`).join("")}
        </fieldset>
        <div class="discover-reading-line" aria-hidden="true" hidden><span class="roam-loading-line"></span></div>
      </div>
      <div id="hub-discover-body" data-motion-sheet></div>
      <div class="hub-pagination">
        <button id="hub-prev">${A.icon("left")} 上一页</button>
        <span id="hub-page-number"></span>
        <button id="hub-next">下一页 ${A.icon("right")}</button>
      </div>
      <div id="hub-catalog-source" class="hub-source"></div>
      </div>
    </section>`;
    const discover = $(".hub-discover", container);
    if (!preview) discover.addEventListener("click", onOpenSubject, true);
    const heading = find("#discover-title");
    const scene = find(".discover-scene");
    const sceneLabel = find(".discover-scene-label");
    const queryField = find("#hub-query");
    const clearQuery = find("#hub-clear-search");
    const readingLine = find(".discover-reading-line");
    const resultHead = find(".discover-results-head");
    const resultMeta = find("#hub-discover-meta");
    const links = find(".platform-search");
    function dismissPlatforms(event) {
      const menu = links.querySelector("details[open]");
      if (!menu) return;
      const followedLink = event.type === "click" && event.target.closest("a");
      if (followedLink || !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener("click", dismissPlatforms, { signal: controller.signal });
    document.addEventListener("focusin", dismissPlatforms, { signal: controller.signal });
    links.addEventListener("keydown", event => {
      const menu = links.querySelector("details[open]");
      if (!menu || event.key !== "Escape") return;
      menu.open = false;
      menu.querySelector("summary").focus();
    });
    function drawTitle() {
      const key = tabMode();
      const entry = discoverTitles[key];
      const artwork = `illustrated-${entry.art}`;
      if (heading.dataset.titleArt === artwork) return;
      const earlier = scene.querySelector("img");
      scene.removeAttribute("href");
      heading.dataset.titleArt = artwork;
      heading.textContent = entry.title;
      A.mountTitleArt(heading.parentElement);

      const photograph = entry.scene && A.availableImage("assets/media/" + entry.scene);
      if (!photograph) {
        scene.hidden = true;
        return;
      }
      const image = new Image();
      image.alt = "";
      image.decoding = "async";
      image.style.objectPosition = entry.focus;
      image.src = photograph;
      image.decode().then(() => {
        if (!alive || heading.dataset.titleArt !== artwork) return;
        scene.href = entry.href + (entry.href.includes("?") ? "&" : "?") + new URLSearchParams({ from: "/discover?mode=" + key });
        scene.setAttribute("aria-label", "查看" + entry.name);
        sceneLabel.firstElementChild.textContent = entry.name;
        scene.replaceChildren(image, sceneLabel);
        scene.hidden = false;
        if (earlier) motion.unfold(image, { hinge: "right", direction: -1, duration: 340 });
        else motion.reveal(image, { scope: "panel", duration: 260, distance: 0 });
      }).catch(() => {
        if (heading.dataset.titleArt === artwork) scene.hidden = true;
      });
    }
    function syncQueryClear() {
      clearQuery.hidden = !queryField.value && !keyword;
      links.hidden = !links.childElementCount || queryField.value.trim() !== keyword;
    }
    find(".hub-tabs").setAttribute("aria-label", "探索栏目");
    const stopTabRail = motion.followTabs(find(".hub-tabs"), { keyboard: true });
    function remember(push = false) {
      if (preview || activeGuide) return;
      const query = new URLSearchParams({ mode });
      if (keyword) query.set("q", keyword);
      if (mode === "characters") {
        if (character) query.set("character", String(character));
      } else {
        if (tag) query.set("tag", tag);
        if (page > 1 && mode !== "season") query.set("page", page);
      }
      if (mode === "season") {
        query.set("day", weekday);
        if (seasonFollow) query.set("follow", "1");
      }
      if (mode === "popular") {
        query.set("region", heatFilters.region);
        query.set("board", heatFilters.board);
        if (heatFilters.source !== "bangumi") query.set("source", heatFilters.source);
        if (heatFilters.days !== 90) query.set("days", heatFilters.days);
      }
      if (mode === "saved" && watchStatus !== "all")
        query.set("status", watchStatus);
      if (mode === "saved" && bookOrder !== "recent")
        query.set("order", bookOrder);
      if (mode === "search" && searchOrder !== "recommended")
        query.set("sort", searchOrder);
      const route = "#/discover?" + query;
      if (push) {
        navigation.pushPanel(route);
        navigation.enter();
      }
      const entry = { ...history.state };
      if (sequence === 1 && returnSubject)
        entry.roamDiscover = { route, subject: returnSubject };
      else delete entry.roamDiscover;
      history.replaceState(entry, "", route);
      const shortcut = $(".header-saved");
      if (mode === "saved") shortcut.setAttribute("aria-current", "page");
      else shortcut.removeAttribute("aria-current");
    }
    let titleIndex;
    function localBooks(query = keyword) {
      return collection.filter(readBooks(), query, titleIndex);
    }
    async function refreshSavedList() {
      const body = find("#hub-discover-body");
      const active = document.activeElement;
      const previous = body.contains(active) && active.closest(".hub-anime");
      const item = previous && $("[data-book]", previous)?.dataset.book;
      const index = previous ? $$(".hub-anime", body).indexOf(previous) : -1;
      const controls = ["[data-watch-advance]", "[data-watch-record]", "[data-book]", ".hub-poster", ".hub-card-title a"];
      const control = previous && controls.find(selector => active.matches(selector));
      const revision = sequence + 1;
      await draw();
      if (!previous || !alive || sequence !== revision || document.activeElement !== document.body) return;
      const cards = $$(".hub-anime", body);
      const match = item && find(`[data-book="${CSS.escape(item)}"]`)?.closest(".hub-anime");
      const card = match || cards[Math.min(index, cards.length - 1)];
      const target = (card && ((control && $(control, card)) || $("[data-watch-record]", card))) ||
        find("[data-clear-collection]") || find('[data-watch-status][aria-pressed="true"]');
      target?.focus({ preventScroll: true });
    }
    let suggestionTimer;
    function suggestWorks() {
      const saved = readBooks().map((item) => item.title);
      const titles = mode === "saved" ? saved : [...featuredTitles, ...saved];
      find("#hub-work-suggestions").replaceChildren(
        ...Array.from(new Set(titles.filter(Boolean)), (title) => new Option(title)),
      );
    }
    function seasonFilters() {
      const week = broadcastWeek(), model = window.RoamCalendarModel;
      return `<div class="season-week">
        <div class="season-tools">
          <strong id="season-range" class="season-range">${esc(model.rangeText(week.dates[0].iso, week.dates.at(-1).iso))}</strong>
          <div class="season-actions">
            ${weekday !== week.weekday ? '<button type="button" id="season-today">回到今天</button>' : ""}
            <button type="button" id="season-follow" aria-pressed="${seasonFollow}">${A.icon("heart", seasonFollow)} 只看收藏</button>
            <button type="button" id="season-refresh" aria-label="更新新番时间表">${A.icon("refresh")} 更新</button>
          </div>
        </div>
        <div class="season-days" role="group" aria-label="选择播出日">${week.dates.map(({ name, iso }, index) => `
          <button type="button" data-weekday="${index + 1}" aria-pressed="${weekday === index + 1}"
            ${week.weekday === index + 1 ? 'aria-current="date"' : ""} aria-label="${name}，${model.rangeText(iso)}${week.weekday === index + 1 ? "，今天" : ""}">
            <strong>${week.weekday === index + 1 ? "今天" : name}</strong><time datetime="${iso}">${iso.slice(-2)}</time><small hidden></small>
          </button>`).join("")}</div>
        <p class="season-source-status" id="season-source-status" role="status"></p>
      </div>`;
    }
    function readSeason(refresh, check = false) {
      if (seasonRead) return seasonRead;
      const weekPath = seasonPath + "&week=" + broadcastWeek().dates[0].iso;
      const path = refresh ? weekPath + "&refresh=1" : weekPath;
      seasonRead = request(path, controller.signal, refresh || check)
        .then((data) => {
          if (data.weekOf && data.weekOf !== broadcastWeek().dates[0].iso) throw new Error("本周排期已变化，请重新读取。");
          memo.set(weekPath, { data, at: Date.now() });
          return data;
        })
        .catch((error) => {
          const cached = memo.get(weekPath);
          if (!cached) throw error;
          const fallback = { ...cached.data, stale: true };
          memo.set(weekPath, { data: fallback, at: Date.now() });
          return fallback;
        })
        .finally(() => { seasonRead = undefined; });
      return seasonRead;
    }
    function completeSeason(data, token, intentAtLoad, signal) {
      // 补齐其他平台时保持当前日期和滚动位置，用户已开始操作就不挪动卡片。
      const delays = [2200, 4000, 7000, 10000];
      let timer;
      async function check() {
        if (signal.aborted) return;
        const next = await readSeason(false, true).catch(() => null);
        if (!alive || token !== sequence || signal.aborted) return;
        if (next?.loadingMore && delays.length) {
          timer = setTimeout(check, delays.shift());
          return;
        }
        const status = find("#season-source-status");
        if (!next || next.loadingMore) {
          status.textContent = "还有部分排期没读到，稍后可以再更新。";
          const empty = find("#hub-discover-body .hub-empty h3");
          if (empty) empty.textContent = "当天的排期还没确认";
        } else if (intentAtLoad === focusRevision || !items.length) {
          draw({ seasonData: next });
        } else {
          status.textContent = next.items.length > data.items.length ? "更多排期已到，点「更新」查看。" : "已显示当前可读的排期。";
        }
      }
      timer = setTimeout(check, delays.shift());
      signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    }
    function changeSeasonFollow(value) {
      seasonFollow = value;
      page = 1;
      draw();
    }
    function selectSeasonDay(day) {
      const direction = Math.sign(day - weekday);
      if (!direction) return;
      weekday = day;
      page = 1;
      draw({ seasonDirection: direction });
    }
    function filters() {
      const focusedFilter = find("#hub-subfilters").contains(
        document.activeElement,
      )
        ? document.activeElement
        : null;
      discover.dataset.mode = mode;
      drawTitle();
      find(".hub-section-bar").hidden = mode === "saved";
      const showSearch = ["featured", "curated", "search", "saved"].includes(mode);
      find("#hub-search").hidden = !showSearch;
      if (showSearch) suggestWorks();
      $$("[data-discover-mode]", discover).forEach((b) =>
        b.setAttribute("aria-pressed", String(tabMode() === b.dataset.discoverMode)),
      );
      find(".discover-genre").hidden = !["featured", "curated"].includes(mode);
      find(".discover-actions").hidden = !showSearch || mode === "search";
      find(".discover-order").hidden = mode !== "search" || !keyword;
      find(`[name="discover-order"][value="${searchOrder}"]`).checked = true;
      syncQueryClear();
      find("#hub-genre").value = mode === "featured" ? "featured" : tag;
      find("#hub-query").placeholder =
        mode === "saved" ? "在片单里找作品" : "搜片名或原名";
      find("#hub-query").setAttribute(
        "aria-label",
        mode === "saved" ? "搜索我的片单" : "搜索动画",
      );
      find("#hub-subfilters").innerHTML =
        mode === "season"
          ? seasonFilters()
          : mode === "saved"
              ? window.RoamWatchlist.filters(localBooks(), watchStatus) +
                `<label class="collection-sort">排序<select id="collection-order" aria-label="片单排序">${window.RoamCollection.orders.map(([id, label]) => `<option value="${id}"${bookOrder === id ? " selected" : ""}>${label}</option>`).join("")}</select></label>`
              : "";
      if (mode === "season") {
        const days = find(".season-days");
        for (const button of $$("[data-weekday]", days)) {
          button.onclick = () => selectSeasonDay(Number(button.dataset.weekday));
        }
        motion.bindChoiceKeys(days, { activate: true });
        const today = find("#season-today");
        if (today) today.onclick = () => {
          selectSeasonDay(broadcastWeek().weekday);
          find('[data-weekday][aria-current="date"]')?.focus({ preventScroll: true });
        };
        find("#season-follow").onclick = () => changeSeasonFollow(!seasonFollow);
        find("#season-refresh").onclick = () => {
          if (!seasonRead) draw({ refreshSeason: true });
        };
      }
      $$("[data-watch-status]", discover).forEach((button) => {
        button.onclick = () => {
          watchStatus = button.dataset.watchStatus;
          page = 1;
          draw();
        };
      });
      if (find("#collection-order"))
        find("#collection-order").onchange = (event) => {
          bookOrder = event.target.value;
          page = 1;
          draw();
        };
      if (focusedFilter) {
        if (focusedFilter.id) {
          find("#" + CSS.escape(focusedFilter.id))?.focus({ preventScroll: true });
          return;
        }
        const attribute = ["data-weekday", "data-watch-status"].find((name) => focusedFilter.hasAttribute(name));
        if (!attribute) return;
        find(
          `[${attribute}="${CSS.escape(focusedFilter.getAttribute(attribute))}"]`,
        )?.focus({ preventScroll: true });
      }
    }
    async function draw({ refreshSeason = false, learnSearch = false, paging = false, pushTab = false,
      seasonDirection = 0, seasonData, retrySearch = false, onlineResults,
      preferenceVersion = learnSearch ? recommendations.preferenceVersion() : undefined } = {}) {
      const token = ++sequence,
        state = { mode, keyword, tag, page, weekday, watchStatus, bookOrder, seasonFollow, searchOrder },
        body = find("#hub-discover-body"),
        pager = find(".hub-pagination"),
        focusedPager = document.activeElement?.matches("#hub-prev,#hub-next")
          ? document.activeElement.id
          : null;
      const characterMode = state.mode === "characters";
      const heatMode = state.mode === "popular";
      const standalone = state.mode === "topics" || heatMode || characterMode;
      const group = JSON.stringify([state.mode, state.keyword, state.tag, state.weekday, state.watchStatus, state.seasonFollow]);
      const grid = $(".hub-anime-grid:not(.discover-skeleton)", body);
      const retain = Boolean(!standalone && grid && (displayedGroup === group || seasonDirection));
      resultRequest?.abort();
      const reading = resultRequest = new AbortController();
      let rendered = false;
      pager.hidden = standalone || mode === "season" || mode === "saved";
      resultHead.hidden = standalone;
      clearTimeout(suggestionTimer);
      links.innerHTML = state.mode === "search" && state.keyword ? platformSearch(state.keyword) : "";
      links.hidden = !links.innerHTML;
      const showPlatforms = ["search", "featured", "saved"].includes(state.mode);
      const platformData = showPlatforms && platforms.ready();
      find(".discover-actions").hidden = standalone || mode === "season";
      readingLine.hidden = standalone;
      filters();
      remember(pushTab);
      items = [];
      stopCharacters?.();
      stopCharacters = null;
      stopHeat?.();
      stopHeat = null;
      stopTopics?.();
      stopTopics = null;
      find("#hub-catalog-source").innerHTML = "";
      if (characterMode) {
        body.removeAttribute("aria-busy");
        body.classList.remove("is-reading-results");
        const search = window.RoamCharacterSearch;
        if (!search) {
          body.innerHTML = '<div class="hub-empty"><h3>暂时无法加载角色资料</h3></div>';
          return;
        }
        const panel = document.createElement("div");
        body.replaceChildren(panel);
        stopCharacters = search.mount(panel, {
          initialQuery: keyword,
          initialId: character,
          discovery: window.RoamCharacterDiscovery,
          onChange: ({ query, id }) => {
            if (!alive || token !== sequence) return;
            keyword = query || "";
            character = id || null;
            remember();
          },
        });
        return;
      }
      body.setAttribute("aria-busy", "true");
      body.classList.toggle("is-reading-results", retain);
      resultMeta.textContent = paging ? "正在翻页…" : state.mode === "search"
        ? "正在搜索…" : retain ? "正在更新作品…" : "正在读取作品…";
      if (state.mode === "season") {
        find("#season-source-status").textContent = refreshSeason ? "正在重新读取放送表…" : "正在读取放送表…";
        find("#season-refresh").setAttribute("aria-disabled", "true");
        find("#season-refresh").classList.toggle("roam-is-updating", refreshSeason);
      }
      if (retain) grid.inert = true;
      else if (!standalone) {
        body.innerHTML = `<div class="hub-anime-grid discover-skeleton" aria-hidden="true">${'<div><span></span><i></i></div>'.repeat(6)}</div>`;
      }
      find("#hub-prev").disabled =
        find("#hub-next").disabled =
        find("#hub-shuffle").disabled =
          true;
      const intentAtLoad = focusRevision;
      try {
        if (state.mode === "topics") {
          find("#hub-page-number").textContent = "";
          stopTopics = mountDiscoverTopics(body);
          return;
        }
        if (heatMode) {
          const heat = window.RoamHeatRank.mount(body, {
            ...heatFilters, link: subjectLink,
            returnSubject: token === 1 ? returnSubject : "",
            onFilters: (filters) => {
              heatFilters = filters;
              if (!preview) A.save(heatPreferenceKey, filters);
              remember();
            },
            onItems: (rows) => { items = rows; bindBooks(items, body, suggestWorks); },
          });
          stopHeat = heat.dispose;
          await heat.ready;
          return;
        }
        let data,
          nextItems = [],
          total = 0,
          more = false,
          seasonDays = [];
        if (state.mode === "featured") {
          data = await reader.featured(reading.signal);
          total = data.items.length;
          state.page = Math.min(state.page, Math.max(1, Math.ceil(total / 12)));
          if (token === 1 && returnSubject) {
            const index = data.items.findIndex(
              (item) => String(item.id) === returnSubject,
            );
            if (index >= 0) state.page = Math.floor(index / 12) + 1;
          }
          nextItems = data.items.slice((state.page - 1) * 12, state.page * 12);
          more = state.page * 12 < total;
        } else if (state.mode === "saved" || state.mode === "season") {
          if (state.mode === "saved" && state.keyword && !titleIndex) {
            const rows = await localShelf(reading.signal);
            if (!alive || token !== sequence) return;
            if (rows.length) {
              titleIndex = new Map(rows.map(row => [row.id, row]));
              filters();
            }
          }
          data =
            state.mode === "saved"
              ? {
                  items: window.RoamCollection.sort(
                    localBooks(state.keyword),
                    state.bookOrder,
                  ),
                  source: "我的本地片单",
                }
              : seasonData || await readSeason(refreshSeason);
          if (state.mode === "season") {
            const follows = new Set(readBooks().map((item) => item.id));
            seasonDays = (data.days || []).map(({ day, items: rows }) => ({ day, items: rows
              .filter((row) => !state.seasonFollow || follows.has(row.id) || row.alternateIds?.some(id => follows.has(id))) }));
          }
          const all =
            state.mode === "saved"
              ? window.RoamWatchlist.byStatus(data.items, state.watchStatus)
              : seasonDays.find((d) => d.day === state.weekday)?.items || [];
          total = all.length;
          if (state.mode === "season") {
            nextItems = all;
          } else {
            state.page = Math.min(state.page, Math.max(1, Math.ceil(total / 6)));
            nextItems = all.slice((state.page - 1) * 6, state.page * 6);
            more = state.page * 6 < total;
          }
        } else {
          const args = new URLSearchParams({
            mode: state.mode,
            page: Math.ceil(state.page / 2),
            q: state.keyword,
            tag: state.tag,
          });
          if (state.mode === "search") args.set("sort", state.searchOrder);
          data = onlineResults || await reader.readWorks(args, state, reading.signal, retrySearch);
          total = data.total;
          if (state.mode === "search") state.page = Math.min(state.page, Math.max(1, Math.ceil(total / 6)));
          const start = state.page % 2 === 1 ? 0 : 6;
          nextItems = data.items.slice(start, start + 6);
          more = start + 6 < data.items.length || data.more;
        }
        if (showPlatforms && state.mode !== "search") await platformData;
        if (!alive || token !== sequence) return;
        searchMatches = state.mode === "search" ? data.matchingWorks || data.items : [];
        if (state.mode === "search" && learnSearch && !data.incomplete) {
          const matched = recommendations.exactMatch(state.keyword, searchMatches);
          if (matched) {
            const counted = observedSearch?.id === matched.id && observedSearch?.version === preferenceVersion;
            if (recommendations.recordWork(matched, searchMatches, { countVisit: !counted, version: preferenceVersion }))
              observedSearch = { id: matched.id, version: preferenceVersion };
          }
        }
        page = state.page;
        items = nextItems;
        if (mode === "season") {
          const stamp = Date.parse(data.fetchedAt);
          const checked = Number.isFinite(stamp) ? new Intl.DateTimeFormat("zh-CN", {
            timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
          }).format(stamp) : "";
          find("#season-source-status").textContent = data.loadingMore
            ? (data.items?.length ? "其他平台的排期还在更新…" : "正在读取本周排期…")
            : [
            data.sources?.bangumi === "outdated" ? "本周放送表还没更新，只列出已确认播出日期的作品" :
              data.incomplete && !data.stale ? "部分平台的排期还没读到" : "",
            data.stale ? "部分内容来自上次读取" : "", checked ? "最近读取 " + checked : "",
          ].filter(Boolean).join(" · ");
          if (data.loadingMore) completeSeason(data, token, intentAtLoad, reading.signal);
          for (const { day, items: rows } of seasonDays) {
            const button = find(`[data-weekday="${day}"]`), count = $("small", button);
            count.textContent = `${rows.length} 部`;
            count.hidden = false;
            button.setAttribute("aria-label", `${button.getAttribute("aria-label")}，${rows.length} 部`);
          }
        }
        if (state.mode === "featured") {
          featuredTitles = data.items.map((item) => item.title);
          if (!queryField.value.trim()) suggestWorks();
        }
        remember();
        displayedGroup = group;
        rendered = true;
        const broadcastDay = mode === "season" ? broadcastWeek().dates[weekday - 1].iso : undefined;
        find("#hub-discover-meta").textContent =
          mode === "saved"
            ? `${keyword ? `“${keyword}” · ` : ""}${watchStatus === "all" ? `共 ${total} 部作品` : `${window.RoamWatchlist.label(watchStatus)} · ${total} 部`}`
            : mode === "search"
              ? `${total} 部${data.approximate ? "近似匹配" : "作品"}`
              : mode === "season"
                ? `${window.RoamCalendarModel.rangeText(broadcastDay)} ${weekdayNames[weekday - 1]}`
                : mode === "featured"
                  ? `${total} 部精选作品`
                  : tag
                    ? `${tag} · ${total} 部作品`
                    : `共 ${total} 部作品`;
        const topicQuery = mode === "search" && window.RoamPublicSearch.title(keyword);
        const nextDays = seasonDays.filter(({ items: rows }) => rows.length);
        const nextDay = nextDays.find(({ day }) => day > weekday) || nextDays[0];
        const createTopic = topicQuery
          ? `<a class="button outline" href="#/my-topics?${new URLSearchParams({ new: "1", q: topicQuery })}">用这个名称新建专题 ${A.icon("right")}</a>`
          : "";
        const collectionFilter = keyword || watchStatus !== "all";
        const emptyCollection = keyword ? "片单里没有匹配的作品" : watchStatus === "all"
          ? "还没有加入片单的作品" : `暂时没有${window.RoamWatchlist.label(watchStatus)}的作品`;
        body.innerHTML = items.length
          ? `<div class="hub-anime-grid${mode === "search" ? " search-editions" : ""}">${cards(items, {
            showPlatforms,
            startNumber: mode === "search" ? (page - 1) * 6 + 1 : undefined,
            progress: mode === "saved" || mode === "season" && seasonFollow,
            order: mode === "search" ? state.searchOrder : undefined,
            broadcastDay,
          })}</div>`
          : mode === "season"
            ? `<div class="hub-empty"><div class="hub-empty-options"><h3>${data.loadingMore ? "正在核对当天的排期…" : seasonFollow ? "这一天没有已收藏的新番" : data.sources?.bangumi === "outdated" ? "当天的播出安排还没确认" : "这一天暂未收录播出安排"}</h3>
                ${nextDay ? `<button type="button" class="button outline" data-season-day="${nextDay.day}">看${weekdayNames[nextDay.day - 1]}的安排 ${A.icon("right")}</button>` : ""}
                ${seasonFollow ? '<button type="button" class="button outline" data-show-season>查看当天新番</button>' : ""}</div></div>`
          : mode === "saved"
            ? `<div class="hub-empty"><div class="hub-empty-options"><h3>${emptyCollection}</h3>${collectionFilter
              ? '<button type="button" class="button outline" data-clear-collection>清除条件</button>'
              : '<a class="button outline" href="#/discover?mode=featured">去发现动画</a>'}</div></div>`
              : `<div class="hub-empty"><h3>${data.pending ? "正在查找作品…" : data.localFallback ? "站内没找到相关作品" : "暂时没有找到作品"}</h3>
                <p>${mode === "search" ? "可以试试作品的简称或原名" : "可以换个题材看看"}</p>${createTopic}</div>`;
        if (paging || seasonDirection) {
          motion.reveal(body.firstElementChild, { scope: "section", direction: paging || seasonDirection, distance: 14, duration: 230 });
          if (seasonDirection) motion.text(resultMeta, { direction: seasonDirection });
        } else if (["search", "season", "featured"].includes(mode) && document.documentElement.dataset.pageMotion !== "section") {
          body.firstElementChild.classList.add("roam-result-reveal");
          if (mode === "search") motion.text(find("#hub-discover-meta"));
        }
        if (find("[data-show-season]"))
          find("[data-show-season]").onclick = () => {
            changeSeasonFollow(false);
            find("#season-follow").focus({ preventScroll: true });
          };
        const nextBroadcast = find("[data-season-day]");
        if (nextBroadcast) nextBroadcast.onclick = () => {
          const day = find(`[data-weekday="${nextBroadcast.dataset.seasonDay}"]`);
          day?.focus({ preventScroll: true });
          day?.click();
        };
        if (find("[data-clear-collection]"))
          find("[data-clear-collection]").onclick = () => {
            keyword = "";
            watchStatus = "all";
            page = 1;
            find("#hub-query").value = "";
            draw();
            find("#hub-query").focus({ preventScroll: true });
          };
        if (state.mode === "search" && items.length) platformData.then(() => {
          if (!alive || token !== sequence || reading.signal.aborted) return;
          const posters = [];
          for (const frame of $$(".search-editions .hub-poster[data-visual-subject]", body)) {
            const platform = platforms.direct(frame.dataset.visualSubject)[0];
            if (!platform) continue;
            const card = frame.closest(".hub-anime");
            if (!card.querySelector(".edition-platform")) {
              card.insertAdjacentHTML("beforeend", platformLink(platform, platform.name, "edition-platform"));
            }
            if (platform.platform === "bilibili") posters.push(frame);
          }
          art.recoverSearch(posters, request, reading.signal);
        });
        bindBooks(items, body, async () => {
          if (mode === "saved") return refreshSavedList();
          if (!(mode === "season" && seasonFollow)) {
            suggestWorks();
            return;
          }
          const nextDraw = sequence + 1;
          await draw();
          if (!alive || nextDraw !== sequence) return;
          const target = $("[data-book]", body) || $(".hub-empty h3", body);
          if (target?.tagName === "H3") target.tabIndex = -1;
          target?.focus({ preventScroll: true });
        });
        for (const button of $$("button[data-watch-record]", body)) {
          button.onclick = () => {
            const id = collection.itemId(button.dataset.watchRecord);
            const item = readBooks().find((row) => row.id === id);
            if (!item) return;
            window.RoamWatchlist.openEditor(item, {
              signal: controller.signal,
              onClose: async (changed) => {
                if (changed) await draw();
                if (!alive || document.activeElement !== document.body && document.activeElement !== button) return;
                const target = find(`[data-watch-record="${id}"]`) || find("[data-clear-collection]") ||
                  find('[data-watch-status][aria-pressed="true"]') || find("#hub-query");
                target.focus({ preventScroll: true });
              },
            });
          };
        }
        for (const button of $$("[data-watch-advance]", body)) {
          button.onclick = async () => {
            const id = collection.itemId(button.dataset.watchAdvance);
            const item = readBooks().find((row) => row.id === id);
            if (!item) { await draw(); return; }
            const watch = window.RoamWatchlist;
            const startMode = mode;
            let progress;
            try {
              progress = await watch.writeProgress(() => mode === startMode && watch.advance(item), controller.signal);
            } catch (error) { if (!controller.signal.aborted) A.toast(error.message); return; }
            if (!alive || !progress || mode !== startMode) return;
            A.toast(watch.summary(item, progress));
            if (mode === "saved") return refreshSavedList();
            const revision = sequence + 1;
            await draw();
            if (!alive || revision !== sequence) return;
            const target = find(`[data-watch-advance="${id}"]`) || find(`[data-watch-record="${id}"]`) || find('[data-watch-status][aria-pressed="true"]');
            target?.focus({ preventScroll: true });
          };
        }
        pager.hidden = mode === "season" || (page <= 1 && !more);
        find("#hub-prev").disabled = page <= 1;
        find("#hub-next").disabled = !more;
        find("#hub-shuffle").disabled = !items.length;
        find("#hub-page-number").textContent = "第" + page + "页";
        const catalogSource = find("#hub-catalog-source");
        catalogSource.innerHTML =
          mode === "saved"
            ? "<span>片单保存在当前浏览器</span>"
            : mode === "season"
              ? `<span><a href="https://www.bilibili.com/guochuang/timeline/" target="_blank" rel="noopener noreferrer">B 站国创 ${A.icon("external")}</a> · <a href="https://bangumi.tv/calendar" target="_blank" rel="noopener noreferrer">Bangumi ${A.icon("external")}</a> · <a href="https://www.tvmaze.com/api#licensing" target="_blank" rel="noopener noreferrer">TVmaze 排期 ${A.icon("external")}</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a></span>`
              : sourceLine(data, mode === "search" ? "重试在线搜索" : undefined);
        function bindOnlineAction(results) {
          const button = $("[data-retry-live]", catalogSource);
          if (!button) return;
          button.onclick = async () => {
            const next = sequence + 1;
            await draw({ retrySearch: !results, onlineResults: results });
            if (!alive || next !== sequence || document.activeElement !== document.body) return;
            const control = $("[data-retry-live]", catalogSource) || find("#hub-discover-meta");
            control.tabIndex = control.tagName === "BUTTON" ? 0 : -1;
            control.focus({ preventScroll: true });
          };
        }
        bindOnlineAction();
        data.pending?.then((online) => {
          if (!alive || token !== sequence) return;
          if (!online || online.localFallback) {
            reader.useShelf(state);
            if (!items.length) {
              draw({ onlineResults: { ...data, pending: null } });
              return;
            }
            catalogSource.innerHTML = sourceLine({ ...data, pending: null }, "重试在线搜索");
            bindOnlineAction();
          } else if (focusRevision === intentAtLoad) {
            draw({ onlineResults: online, learnSearch, preferenceVersion });
          } else {
            catalogSource.innerHTML = '<span>在线搜索已完成</span><button class="text-link" type="button" data-retry-live>查看在线结果</button>';
            bindOnlineAction(online);
          }
        });
      } catch (error) {
        if (!alive || token !== sequence) return;
        find("#hub-discover-meta").textContent = "";
        if (mode === "season") find("#season-source-status").textContent = "";
        body.innerHTML = errorHTML(error);
        find("[data-retry]").onclick = draw;
        find("#hub-page-number").textContent = "";
      } finally {
        if (alive && token === sequence) {
          body.removeAttribute("aria-busy");
          body.classList.remove("is-reading-results");
          readingLine.hidden = true;
          if (mode === "season") {
            find("#season-refresh").removeAttribute("aria-disabled");
            find("#season-refresh").classList.remove("roam-is-updating");
          }
          if (paging && rendered && focusRevision === intentAtLoad) {
            resultMeta.tabIndex = -1;
            resultMeta.focus({ preventScroll: true });
            resultHead.scrollIntoView({ block: "start", behavior: "instant" });
          } else if (
            focusedPager &&
            focusRevision === intentAtLoad &&
            (document.activeElement === document.body ||
              (document.activeElement === find("#" + focusedPager) &&
                document.activeElement.disabled))
          ) {
            let target = find("#" + focusedPager);
            if (target.disabled) target = find("#hub-page-number");
            if (pager.hidden || !target.textContent.trim())
              target = find(".hub-empty h3") || find("[data-retry]") || resultMeta;
            if (target && !target.matches("button,a")) target.tabIndex = -1;
            target?.focus({ preventScroll: true });
          }
          if (token === 1 && restoreCardOnly) {
            const card = find(`[data-book="${returnSubject}"]`)?.closest(".hub-anime, .heat-row"),
              link = card?.querySelector("div > a");
            if (card?.closest(".heat-more")) card.closest(".heat-more").open = true;
            if (link)
              requestAnimationFrame(() => {
                if (
                  alive &&
                  sequence === token &&
                  focusRevision === intentAtLoad &&
                  link.isConnected
                ) {
                  link.focus({ preventScroll: true });
                  card.scrollIntoView({
                    block: "center",
                    inline: "nearest",
                    behavior: "instant",
                  });
                }
              });
          }
        }
      }
    }
    const discoverTabs = $$("[data-discover-mode]", discover);
    function selectTab(next) {
      const previousMode = tabMode();
      if (next === previousMode) return;
      const index = discoverTabs.findIndex((tab) => tab.dataset.discoverMode === next);
      const previous = discoverTabs.findIndex((tab) => tab.dataset.discoverMode === previousMode);
      function switchView() {
        if (!preview) navigation.rememberPosition(discoverTabs[previous], { keepScroll: true });
        tabViews.set(previousMode, { mode, keyword, tag, character, page, draft: queryField.value });
        const saved = tabViews.get(next);
        ({ mode, keyword, tag, character, page } = saved || { mode: next, keyword: "", tag: "", character: null, page: 1 });
        queryField.value = saved?.draft ?? keyword;
        draw({ pushTab: !preview });
      }
      if (preview) switchView();
      else motion.section(discover, switchView, Math.sign(index - previous) || 1, find(".hub-section-bar"));
    }
    discoverTabs.forEach((button) => {
      button.id = "discover-tab-" + button.dataset.discoverMode;
      button.onclick = () => selectTab(button.dataset.discoverMode);
    });

    function endGuide(guide) {
      if (activeGuide !== guide) return;
      activeGuide = undefined;
      if (alive && location.href === guide.address && guide.node?.isConnected) guide.node.replaceWith(discover);
      guide.dispose?.();
    }
    discover.addEventListener("roam-guide-view", event => {
      const { view, signal, cleanup, sample } = event.detail || {};
      if (!signal || signal.aborted || !discoverTabs.some(tab => tab.dataset.discoverMode === view)) return;
      if (preview) {
        selectTab(view);
        if (!sample) return;
        const field = view === "characters" ? find(".role-search-form input") : queryField;
        if (field && !field.value.trim()) {
          field.value = sample;
          field.form.requestSubmit();
        }
        return;
      }
      if (activeGuide?.signal !== signal) {
        if (!Array.isArray(cleanup)) return;
        const guide = { signal, address: location.href, origin: tabMode() };
        activeGuide = guide;
        cleanup.push(() => endGuide(guide));
      }
      const guide = activeGuide;
      if (view === guide.origin && !sample) {
        if (guide.node?.isConnected) guide.node.replaceWith(discover);
        return;
      }
      // Keep the original controls and any pending results intact while the guide changes tabs.
      if (!guide.node) {
        const staging = document.createElement("div");
        guide.dispose = mountDiscover(staging, view);
        guide.node = staging.firstElementChild;
      }
      if (!guide.node.isConnected) discover.replaceWith(guide.node);
      guide.node.dispatchEvent(new CustomEvent("roam-guide-view", { detail: event.detail }));
    });
    find("#hub-search").onsubmit = (e) => {
      e.preventDefault();
      const submitted = find("#hub-query").value.trim();
      if (mode !== "saved") {
        if (!submitted && mode !== "search") return;
        if (submitted && !window.RoamPublicSearch.catalog(submitted)) return A.toast("请输入公开片名，不要填写个人资料。");
        mode = submitted ? "search" : "featured";
      }
      const retrySearch = mode === "search" && submitted === keyword && reader.isOffline();
      keyword = submitted;
      tag = "";
      page = 1;
      observedSearch = null;
      draw({ learnSearch: !preview && mode === "search", retrySearch });
    };
    queryField.oninput = (event) => {
      syncQueryClear();
      clearTimeout(suggestionTimer);
      if (mode === "saved" || event.isComposing) return;
      const draft = queryField.value.trim();
      if (!draft) return suggestWorks();
      suggestionTimer = setTimeout(async () => {
        const titles = await reader.suggest(draft, controller.signal).catch(() => []);
        if (!alive || queryField.value.trim() !== draft || mode === "saved") return;
        find("#hub-work-suggestions").replaceChildren(...titles.map(title => new Option(title, title)));
      }, 125);
    };
    clearQuery.onclick = () => {
      queryField.value = "";
      if (keyword || mode === "search") find("#hub-search").requestSubmit();
      else syncQueryClear();
      queryField.focus({ preventScroll: true });
    };
    find(".discover-order").onchange = (event) => {
      searchOrder = event.target.value;
      page = 1;
      draw();
    };
    find("#hub-genre").onchange = (event) => {
      const genre = event.target.value;
      mode = genre === "featured" ? "featured" : "curated";
      tag = mode === "curated" ? genre : "";
      keyword = "";
      find("#hub-query").value = "";
      page = 1;
      draw();
    };
    find("#hub-prev").onclick = () => {
      page--;
      draw({ paging: -1 });
    };
    find("#hub-next").onclick = () => {
      page++;
      draw({ paging: 1 });
    };
    find("#hub-shuffle").onclick = () => {
      if (items.length) {
        const index = Math.floor(Math.random() * items.length);
        const item = items[index];
        if (collection.streaming(item)) {
          $$(".hub-anime > .hub-poster", discover)[index]?.click();
          return;
        }
        rememberSelection(item.id);
        window.RoamNavigation.go(subjectLink(item.id), find("#hub-shuffle"));
      }
    };
    if (!preview) addEventListener("storage", ({ key }) => {
      if (mode === "saved" && (key === "roam.catalog-books" || key === "roam.catalog-progress-v1" || key === null))
        void refreshSavedList();
    }, { signal: controller.signal });
    draw({ learnSearch: learnHomeSearch, preferenceVersion: homeSearchVersion });
    return () => {
      alive = false;
      if (activeGuide) endGuide(activeGuide);
      sequence++;
      stopCharacters?.();
      stopHeat?.();
      stopTopics?.();
      stopTabRail();
      clearTimeout(suggestionTimer);
      controller.abort();
      resultRequest?.abort();
      discover.removeEventListener("click", onOpenSubject, true);
      for (const event of intentEvents)
        document.removeEventListener(event, onFocusIntent, true);
    };
  }
  function mountSubject(container, id, { embedded = false, scene = "", posterPreview } = {}) {
    const controller = new AbortController(),
      from = A.routeParams().get("from") || "",
      find = (selector) => $(selector, container);
    const backdrop = scene ? A.availableImage("assets/media/" + scene) : "";
    const back = /^\/discover(?:\?|$)/.test(from)
      ? "#" + from
      : from === "/" ? "#/" : "#/discover?mode=featured";
    const backLink = embedded
      ? ""
      : `<a class="hub-back" href="${esc(back)}">${A.icon("left")} ${from === "/" ? "返回首页" : "返回探索"}</a>`;
    const previousReader = history.state?.roamSubjectReader;
    const reading = !embedded && previousReader?.id === String(id) ? previousReader : null;
    const readingAddress = location.href;
    const workPath = location.hash.split("?")[0];
    const currentSubject = () => embedded ? location.hash.split("?")[0] === workPath &&
      A.routeParams().get("subject") === String(id) : location.href === readingAddress;
    const visit = pendingWorkVisit?.id === String(id) ? pendingWorkVisit : null;
    pendingWorkVisit = null;
    const preferenceVersion = visit ? visit.version : recommendations.preferenceVersion();
    let countedVisit = history.state?.roamWorkRead === String(id);
    let tab = ["story", "cast", "more"].includes(reading?.tab) ? reading.tab : "story";
    let castPage = Number.isSafeInteger(reading?.castPage) && reading.castPage > 0 ? reading.castPage : 1;
    const subjectTabs = embedded ? "" : `<div class="hub-section-bar">${tabsMarkup(
      [["story", "作品资料"], ["cast", "登场人物"], ["more", "相关作品"]],
      tab, "data-subject-tab",
    )}</div>`;
    container.innerHTML = `<section class="hub-subject wrap${embedded ? "" : " hub-subject-standalone"}">
      ${backLink}
      <div class="hub-subject-hero">
        ${backdrop ? `<img class="hub-subject-scene" src="${esc(backdrop)}" alt="" decoding="async">` : ""}
        <div class="hub-subject-identity"></div>
        <button type="button" class="hub-poster hub-subject-poster image-unavailable" data-art-view data-visual-subject="${esc(id)}" hidden></button>
        <div class="hub-subject-actions" hidden></div>
      </div>
      ${embedded ? "" : '<section class="subject-outings" aria-label="作品与线下活动" hidden></section>'}
      <div class="hub-subject-tools" hidden><div data-subject-watch></div><div data-subject-series></div></div>
      <div class="hub-subject-edition" hidden></div>
      ${subjectTabs}
      <div id="hub-subject-body" class="hub-subject-body"${embedded ? "" : " data-motion-panel"}></div>
      <div class="hub-source" data-subject-source></div>
    </section>`;
    const identity = find(".hub-subject-identity");
    const artFrame = find(".hub-subject-poster");
    art.bindViewer(container, controller.signal);
    const actions = find(".hub-subject-actions");
    const tools = find(".hub-subject-tools");
    const body = find("#hub-subject-body");
    const outings = find(".subject-outings");
    const updateOutings = outings && window.RoamSubjectOutings.mount(outings, controller.signal);
    const confirmed = outings && window.RoamSubjectOutings.confirmedWork(id, D.events);
    const seed = art.seed(id);
    let alive = true,
      data,
      stopSeries,
      localDetails = false,
      stopSubjectTabs,
      watchlist,
      sequence = 0;
    function rememberReader() {
      if (!embedded) history.replaceState({ ...history.state, roamSubjectReader: { id: String(id), tab, castPage } }, "");
    }
    function synopsis(item) {
      return item.summary ? `<div class="hub-story-copy"><p id="hub-story-summary">${esc(item.summary).replaceAll("\n", "<br>")}</p>
        <button class="hub-summary-toggle" id="hub-summary-toggle" type="button" aria-controls="hub-story-summary" aria-expanded="false" hidden>展开完整介绍</button></div>` : "";
    }
    function paintIdentity(item) {
      const label = window.RoamCatalogLabels.label(item);
      identity.innerHTML = `<h1>${esc(item.title)}</h1>
        ${item.original && item.original !== item.title ? `<p class="hub-original-title">${esc(item.original)}</p>` : ""}
        <div class="hub-subject-facts">
          ${item.score ? `<strong>${esc(item.score)} <span>Bangumi</span></strong>` : ""}
          <span>${esc(item.date || item.year || "年份待定")}</span>
          ${label ? `<span>${esc(label)}</span>` : ""}
        </div>${embedded ? "" : synopsis(item)}`;
      if (!embedded) bindSynopsis();
    }
    let posterMarkup;
    function paintPoster(item) {
      const markup = coverImage({ ...item, image: item.image || seed?.image, thumbnail: item.thumbnail || seed?.thumbnail },
        true, { detail: true, lookup: true });
      if (markup === posterMarkup) return;
      posterMarkup = markup;
      artFrame.setAttribute("aria-label", item.title + " · 作品海报");
      if (posterPreview && artFrame.contains(posterPreview)) {
        const staging = document.createElement("div");
        staging.className = "hub-poster";
        staging.innerHTML = markup;
        const poster = $("img", staging);
        const previewSrc = posterPreview.currentSrc || posterPreview.src;
        if (!poster) return;
        if (poster.src === previewSrc) {
          posterPreview.alt = poster.alt;
          return;
        }
        bindImages(staging);
        const upgrade = () => {
          if (!alive || posterMarkup !== markup || !staging.contains(poster) || !poster.naturalWidth) return;
          if ((poster.currentSrc || poster.src) === previewSrc) return;
          artFrame.replaceChildren(...staging.childNodes);
          artFrame.classList.toggle("cover-letterbox", staging.classList.contains("cover-letterbox"));
        };
        poster.addEventListener("load", upgrade, { once: true, signal: controller.signal });
        upgrade();
        return;
      }
      artFrame.innerHTML = markup;
      const poster = $("img", artFrame);
      artFrame.hidden = !poster;
      if (poster) {
        artFrame.classList.remove("image-unavailable");
        bindImages(artFrame);
      }
    }
    if (seed) {
      paintIdentity(seed);
      if (posterPreview?.naturalWidth) {
        artFrame.append(posterPreview);
        artFrame.hidden = false;
        artFrame.classList.remove("image-unavailable");
      }
      paintPoster(seed);
    } else if (confirmed) {
      identity.innerHTML = `<h1>${esc(confirmed.title)}</h1>`;
    }
    if (confirmed) {
      updateOutings(confirmed, window.RoamCharacterSearch.mapHref(confirmed));
    }
    function measureSummary() {
      const summary = find("#hub-story-summary"),
        toggle = find("#hub-summary-toggle");
      if (!alive || !summary || !toggle || !summary.getClientRects().length)
        return;
      toggle.hidden =
        !summary.classList.contains("expanded") &&
        summary.scrollHeight <= summary.clientHeight + 2;
    }
    function bindSynopsis() {
      const summary = find("#hub-story-summary"), toggle = find("#hub-summary-toggle");
      if (!summary || !toggle) return;
      measureSummary();
      toggle.onclick = () => {
        const expanded = summary.classList.toggle("expanded");
        toggle.textContent = expanded ? "收起介绍" : "展开完整介绍";
        toggle.setAttribute("aria-expanded", String(expanded));
      };
    }
    const summaryObserver =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(measureSummary)
        : null;
    summaryObserver?.observe(container);
    // 页面一出现就接受切换。资料稍后到达时按用户最后选择的标签绘制。
    const controls = $$("[data-subject-tab]", container);
    if (controls.length) {
      stopSubjectTabs = motion.followTabs(controls[0].parentElement, { keyboard: true, activate: true });
      controls.forEach((button, index) => {
        button.onclick = () => {
          if (button.dataset.subjectTab === tab) return;
          const direction = Math.sign(index - controls.findIndex(control => control.dataset.subjectTab === tab));
          tab = button.dataset.subjectTab;
          rememberReader();
          controls.forEach(control => control.setAttribute("aria-pressed", String(control === button)));
          if (!data || body.hasAttribute("aria-busy")) return;
          motion.section(container, draw, direction);
        };
      });
    }
    function showSource(response) {
      const source = find("[data-subject-source]");
      source.innerHTML = sourceLine(response);
      const retryLive = $("[data-retry-live]", source);
      if (retryLive) retryLive.onclick = async () => {
        retryLive.disabled = true;
        await load(true);
        if (retryLive.isConnected) retryLive.disabled = false;
      };
    }

    async function load(retry = false) {
      body.setAttribute("aria-busy", "true");
      body.innerHTML = '<div class="hub-loading" role="status">正在读取作品资料…<span class="roam-loading-line" aria-hidden="true"></span></div>';
      try {
        const reader = window.RoamCatalogSearch.createReader(request, A.today);
        const [response] = await Promise.all([reader.subject(id, controller.signal, retry === true), platforms.ready()]);
        const localEditions = response.localFallback ? await reader.editions(id, controller.signal) : [];
        if (!alive) return;
        localDetails = Boolean(response.localFallback);
        data = response.item;
        if (!response.stale) window.RoamCollection.refresh(data);
        paintIdentity(data);
        paintPoster(data);
        if (currentSubject() && String(data.id) === String(id)) {
          recommendations.recordWork(data, visit?.editions, { countVisit: !countedVisit && !visit?.counted, version: preferenceVersion });
          if (!countedVisit) history.replaceState({ ...history.state, roamWorkRead: String(id) }, "");
          countedVisit = true;
        }
        const edition = window.RoamCatalogLabels.edition(data),
          editionNote = edition
            ? `<aside class="hub-edition-note"><p>${esc(edition.note)}</p>${edition.sources.map((url, index) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${edition.sources.length > 1 ? "版本出处 " + (index + 1) : "版本出处"} ${A.icon("external")}</a>`).join("")}</aside>`
            : "";
        const saved = readBooks().some((b) => b.id === data.id);
        const direct = platforms.direct(data.id);
        const extra = platforms.international(data.id);
        const series = direct.length ? null : platforms.collection(data.title);
        const watchAction = direct.length
          ? platformLink(direct[0], direct[0].name + " · 作品页", "button solid")
          : series ? platformLink(series, "腾讯视频 · 系列页", "button solid") : "";
        const otherPlatforms = direct.slice(1).map(link => platformLink(link, link.name + " · 作品页")).join("");
        const searches = platforms.lookup(data.title).filter(link =>
          link.platform !== series?.platform && !direct.some(other => link.platform === other.platform));
        const bookStyle = watchAction ? "outline" : "solid";
        const eventHref = window.RoamCharacterSearch?.mapHref?.({
          id: data.id,
          title: data.title,
          original: data.original,
        });
        const eventAction = embedded && eventHref
          ? `<a class="subject-activity-link" href="${esc(eventHref)}">查相关活动 ${A.icon("map")}</a>`
          : "";
        const tags = (data.tags || []).slice(0, 6).map((tag) =>
          `<a href="#/discover?${new URLSearchParams({ mode: "curated", tag })}">${esc(tag)}</a>`,
        ).join("");
        actions.innerHTML = `${watchAction}
          <button id="hub-subject-save" type="button" class="button ${bookStyle}" aria-pressed="${saved}">${saved ? "已在片单" : "加入片单"} ${A.icon("heart", saved)}</button>
          ${eventAction}
          ${searches.length || otherPlatforms || extra ? `<details class="subject-more">
            <summary>${watchAction ? "其他平台" : "去平台搜"} ${A.icon("right")}</summary>
            <div class="subject-more-content">
              ${otherPlatforms}
              ${searches.map(link => platformLink(link, "在" + link.name + "搜")).join("")}
              ${extra ? platformLink(extra, extra.name) : ""}
            </div>
          </details>` : ""}
          <details class="subject-more">
            <summary>更多 ${A.icon("right")}</summary>
            <div class="subject-more-content">
              <button type="button" id="hub-subject-topic">加入专题</button>
              ${window.RoamPublicSearch.news(data.title) ? `<a href="#/library?${new URLSearchParams({ scope: "online", q: data.title })}">查相关新闻</a>` : ""}
              <a href="${esc(A.safeURL(data.url))}" target="_blank" rel="noopener noreferrer">Bangumi 资料 ${A.icon("external")}</a>
              ${tags ? `<div class="hub-tags" aria-label="作品标签">${tags}</div>` : ""}
            </div>
          </details>`;
        for (const menu of actions.querySelectorAll("details")) {
          menu.ontoggle = () => {
            if (menu.open) for (const sibling of actions.querySelectorAll("details[open]"))
              if (sibling !== menu) sibling.open = false;
          };
        }
        actions.hidden = false;
        updateOutings?.(data, eventHref);
        find("#hub-subject-topic").onclick = () => window.RoamCustomTopics.openPicker("work", data);
        const editionHost = find(".hub-subject-edition");
        editionHost.innerHTML = editionNote;
        editionHost.hidden = !editionNote;
        showSource(response);
        tools.hidden = false;
        const seriesHost = find("[data-subject-series]");
        stopSeries?.();
        const opened = data;
        stopSeries = window.RoamSeriesPicker?.mount(seriesHost, opened, (series) => {
          if (currentSubject() && String(opened.id) === String(id))
            recommendations.recordWork(opened, [...(visit?.editions || []), ...series.items],
              { countVisit: false, version: preferenceVersion, series });
        }, localEditions);
        const watchHost = find("[data-subject-watch]");
        watchlist?.destroy();
        watchlist = window.RoamWatchlist.mount(watchHost, data, {
          isSaved: () => readBooks().some((book) => book.id === data.id),
          ensureSaved: () =>
            readBooks().some((book) => book.id === data.id) ||
            saveBook(data, { silent: true }) === true,
          onSaved: (saved) => {
            const button = find("#hub-subject-save");
            button.setAttribute("aria-pressed", String(saved));
            button.innerHTML =
              (saved ? "已在片单" : "加入片单") + " " + A.icon("heart", saved);
          },
        });
        find("#hub-subject-save").onclick = (e) => {
          const on = saveBook(data);
          if (on === null) return;
          e.currentTarget.setAttribute("aria-pressed", String(on));
          e.currentTarget.innerHTML =
            (on ? "已在片单" : "加入片单") + " " + A.icon("heart", on);
          watchlist.refresh();
        };
        body.removeAttribute("aria-busy");
        draw();
        if (response.pending) {
          const online = await response.pending;
          if (!alive || data !== opened || !currentSubject()) return;
          showSource(online || { ...response, pending: null });
          if (!online) return;
          // 只替换作品资料，保留用户正在编辑的观看进度与已展开的菜单。
          data = { ...opened, ...online.item };
          localDetails = Boolean(online.localFallback);
          if (!online.stale) collection.refresh(data);
          const expanded = find("#hub-summary-toggle")?.getAttribute("aria-expanded") === "true";
          paintIdentity(data);
          if (expanded) find("#hub-summary-toggle")?.click();
          paintPoster(data);
          updateOutings?.(data, eventHref);
          if (tab === "story") draw();
        }
      } catch (error) {
        if (alive) {
          body.removeAttribute("aria-busy");
          body.innerHTML = errorHTML(error);
          find("[data-retry]").onclick = load;
        }
      }
    }
    async function draw() {
      const token = ++sequence,
        body = find("#hub-subject-body");
      $$("[data-subject-tab]", container).forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.subjectTab === tab)),
      );
      if (tab === "story") {
        const repeated = new Map([["中文名", data.title], ["话数", String(data.episodes || "")], ["放送开始", data.date]]);
        const normalizedDate = (value) => {
          const text = String(value);
          return /^\d{4}年\d{1,2}月\d{1,2}日$/.test(text)
            ? text.match(/\d+/g).map(part => part.padStart(2, "0")).join("-") : text;
        };
        const facts = (data.facts || []).filter(({ name, value }) => name !== "官方网站" && value &&
          (embedded || !repeated.has(name) || repeated.get(name) !== normalizedDate(value)));
        if (!facts.length && !data.summary) {
          if (data.aliases?.length) facts.push({ name: "其他片名", value: data.aliases.join(" · ") });
          if (data.format) facts.push({ name: "作品类型", value: data.format });
          if (data.tags?.length) facts.push({ name: "题材", value: data.tags.join(" · ") });
        }
        const shown = embedded ? facts.slice(0, 6) : facts;
        body.innerHTML = `${embedded ? synopsis(data) : ""}${shown.length ? `<dl class="hub-facts-grid">${shown
          .map(({ name, value }) => `<div${String(value).length > 90 ? ' class="subject-fact-long"' : ""}><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`)
          .join("")}</dl>` : ""}`;
        if (embedded) bindSynopsis();
        return;
      }
      body.innerHTML =
        '<div class="hub-loading">正在读取' +
        (tab === "cast" ? "登场人物" : "相关作品") +
        "…</div>";
      try {
        if (tab === "cast") {
          const path = "/api/subject/" + encodeURIComponent(id) + "/characters";
          const local = localDetails && await request(path + "?scope=local", controller.signal);
          const result = local?.characters?.length ? local : await request(path, controller.signal);
          if (!alive || token !== sequence) return;
          const cast = (result.characters || [])
              .filter((person) => /^[1-9]\d{0,8}$/.test(String(person?.id))),
            pages = Math.max(1, Math.ceil(cast.length / 6));
          castPage = Math.min(castPage, pages);
          body.innerHTML = cast.length
            ? `<div class="hub-cast-grid">${cast
                .slice((castPage - 1) * 6, castPage * 6)
                .map((p) => {
                  const tile = window.RoamCharacterSearch?.portraitTile?.(p.portraitTile);
                  const portrait = tile || (imageURL(p.image) ? `<div class="hub-cast-image">${coverImage(p)}</div>` : "");
                  return `<a href="#/discover?${new URLSearchParams({ mode: "characters", character: p.id })}">${portrait}<div><h3>${esc(p.name)}</h3>${p.role ? `<p>${esc(p.role)}</p>` : ""}</div></a>`;
                })
                .join(
                  "",
                )}</div>${pages > 1 ? `<div class="hub-pagination"><button data-cast-prev ${castPage === 1 ? "disabled" : ""}>${A.icon("left")} 上一页</button><span>人物 ${castPage}/${pages}</span><button data-cast-next ${castPage === pages ? "disabled" : ""}>下一页 ${A.icon("right")}</button></div>` : ""}`
            : '<div class="hub-empty"><p>资料源暂未整理人物表。</p></div>';
          bindImages(body);
          if (pages > 1) {
            find("[data-cast-prev]").onclick = () => {
              castPage--;
              rememberReader();
              draw();
            };
            find("[data-cast-next]").onclick = () => {
              castPage++;
              rememberReader();
              draw();
            };
          }
        } else {
          const tag =
            (data.tags || []).find((t) =>
              ["治愈", "奇幻", "冒险", "日常", "科幻", "运动", "音乐"].includes(
                t,
              ),
            ) || "";
          const result = await request(
            "/api/catalog?" +
              new URLSearchParams({
                mode: tag ? "curated" : "popular",
                page: 1,
                q: "",
                tag,
              }),
            controller.signal,
          );
          if (!alive || token !== sequence) return;
          const related = result.items
            .filter((item) => item.id !== data.id)
            .slice(0, 6);
          body.innerHTML = `<div class="hub-related-heading"><h2>${tag ? esc(tag) + "题材" : "相关作品"}</h2><a href="#/discover?${new URLSearchParams({ mode: tag ? "curated" : "popular", tag })}" class="text-link">更多作品 ${A.icon("right")}</a></div><div class="hub-anime-grid">${cards(related)}</div>`;
          bindBooks(related, body);
        }
      } catch (error) {
        if (alive && token === sequence) {
          body.innerHTML = errorHTML(error);
          find("[data-retry]").onclick = draw;
        }
      }
    }
    load();
    return () => {
      alive = false;
      sequence++;
      summaryObserver?.disconnect();
      stopSeries?.();
      stopSubjectTabs?.();
      watchlist?.destroy();
      controller.abort();
    };
  }
  function mountNews(container) {
    return window.RoamNewsPage.mount(container);
  }
  window.RoamHub = {
    localShelf,
    mountHome,
    mountDiscover,
    mountSubject,
    mountNews,
  };
})();
