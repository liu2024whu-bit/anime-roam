/* 精选首页与按需联网资料。公共作品查询与个人片单分开，片单仅保存在本机。 */
(() => {
  "use strict";
  const A = window.Roam,
    { D, $, $$, esc } = A;
  const motion = window.RoamPageMotion;
  const art = window.RoamCatalogArt;
  const recommendations = window.RoamRecommendations;
  const { imageURL, coverImage, bindImages } = art;
  const memo = new Map();
  const seasonPath = "/api/catalog?mode=season";
  const broadcastPlatforms = { bilibili: "B 站", tencent: "腾讯视频", iqiyi: "爱奇艺", youku: "优酷" };
  const weekdayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const searchOrders = [["recommended", "推荐"], ["latest", "最近首播"], ["heat", "收藏热度"]];
  const discoverTitles = {
    featured: ["探索", "动画", "discover"],
    topics: ["作品", "专题", "topics"],
    characters: ["角色", "搜索", "characters"],
    season: ["新番", "时间表", "season"],
    popular: ["动画", "热榜", "popular"],
    saved: ["我的", "片单", "watchlist"],
  };
  const catalogGenres = ["治愈", "奇幻", "冒险", "日常", "科幻", "运动", "音乐", "玄幻", "仙侠", "武侠", "悬疑", "推理"];
  const counts = new Intl.NumberFormat("zh-CN");
  let homeSearchIntent = "";

  function broadcastWeek() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const noon = new Date(today + "T12:00:00");
    const weekday = noon.getDay() || 7;
    const dates = weekdayNames.map((name, index) => {
      const date = new Date(noon);
      date.setDate(noon.getDate() - weekday + index + 1);
      return { name, iso: window.RoamCalendarModel.iso(date), short: `${date.getMonth() + 1}/${date.getDate()}` };
    });
    return { weekday, dates };
  }
  async function request(path, signal, force = false) {
    const cached = memo.get(path);
    if (!force && cached && Date.now() - cached.at < 900000) return cached.data;
    const response = await fetch(path, { signal, cache: "no-store" });
    const data = await response.json();
    if (!response.ok || data.error)
      throw new Error(data.error || "暂时未能读取资料。");
    if (!data.incomplete) memo.set(path, { data, at: Date.now() });
    if (memo.size > 80) memo.delete(memo.keys().next().value);
    return data;
  }
  const { read: readBooks, toggle: saveBook } = window.RoamCollection;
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
  function cardMeta(item, order) {
    const year = item.year || String(item.date || "").match(/^\d{4}/)?.[0];
    const format = window.RoamCatalogLabels.label(item);
    const date = order === "latest" && item.date ? item.date : year || "年份待定";
    const detail = order === "heat" && item.collected ? counts.format(item.collected) + " 人收藏"
      : order === "latest" && /^\d{4}-\d{2}-\d{2}$/.test(date) && date > A.today() ? "待播" : format;
    return [date, detail].filter(Boolean).join(" · ");
  }
  function cards(items, { progress = false, order, reasons } = {}) {
    art.remember(items);
    const saved = readBooks();
    return items
      .map((item) => {
        const canSave = Number.isSafeInteger(item.id) && item.id > 0;
        const broadcast = item.broadcast;
        const broadcasts = item.broadcasts || (broadcast ? [broadcast] : []);
        const watch = broadcast ? A.safeURL(broadcast.url) : "";
        const on = canSave && saved.some((v) => v.id === item.id);
        const link = canSave ? subjectLink(item.id) : watch;
        const external = canSave ? "" : ' target="_blank" rel="noopener noreferrer"';
        const air = broadcast && [broadcast.delayed ? "延期" : broadcast.time, broadcast.episode].filter(Boolean).join(" · ");
        const airLinks = broadcasts.map((release) => {
          const url = A.safeURL(release.url);
          if (!url) return "";
          const platform = broadcastPlatforms[release.platform] || "B 站";
          const label = release.url === release.source ? platform + "排期" : platform;
          return `<a class="hub-air-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(label + " · " + item.title)}">${esc(label)} ${A.icon("external")}</a>`;
        }).join("");
        const reason = reasons?.get(item.id);
        const cover = reason ? { ...item, image: "", thumbnail: "" } : item;
        const hasCover = window.RoamFeaturedPosters?.get(item.id) || imageURL(cover.image);
        const score = Number(item.score);
        const rating = score > 0 && score <= 10 ? `<span class="hub-score"><span>评分</span><b>${score.toFixed(1)}</b></span>` : "";
        return `<article class="hub-anime"${broadcast ? ` data-broadcast="${esc(broadcast.platform || "bilibili")}"` : ""}>
          <a href="${esc(link)}"${external} data-visual-subject="${esc(item.id)}" class="hub-poster${hasCover ? "" : " image-unavailable"}">
            ${coverImage(cover, true)}
          </a>
          <div class="hub-card-title">
            <a href="${esc(link)}"${external} title="${esc(item.title)}"><h3>${esc(item.title)}</h3></a>
            ${canSave ? `<button data-book="${item.id}" class="hub-book" aria-label="${on ? "从片单移除" : "收藏"}${esc(item.title)}" aria-pressed="${on}">${A.icon("heart", on)}</button>` : ""}
          </div>
          <p class="hub-card-meta">${broadcast ? `${air ? `<span>${esc(air)}</span>` : ""}<span class="hub-air-links">${airLinks}</span>` : `<span title="${esc(item.date || "日期见作品资料")}">${esc(cardMeta(item, order))}</span>${rating}`}</p>
          ${reason ? `<p class="home-recommendation-reason">${esc(reason)}</p>` : ""}
          ${progress && canSave ? window.RoamWatchlist.card(item, link) : ""}
        </article>`;
      })
      .join("");
  }
  function bindBooks(items, root = document, onChange) {
    bindImages(root);
    $$("[data-book]", root).forEach(
      (b) =>
        (b.onclick = () => {
          const item = items.find((i) => i.id === +b.dataset.book);
          if (!item) return;
          const saved = saveBook(item);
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
  function sourceLine(data) {
    if (data.localFallback) {
      return '<span>站内精选片单 · 在线资料暂未连上</span><button class="text-link" type="button" data-retry-live>重新联网</button>';
    }
    const source = (data.source || "Bangumi 公开资料").split(" · ")[0];
    const note = data.incomplete ? "部分结果暂未读到" : data.scanLimit ? `已排序来源前 ${data.scanLimit} 条` : "";
    const status = [source, data.stale && "缓存资料", note].filter(Boolean).join(" · ");
    return `<span>${esc(status)}</span><a href="https://bgm.tv" target="_blank" rel="noopener noreferrer">查看来源 ${A.icon("external")}</a>`;
  }
  function errorHTML(error) {
    return `<div class="hub-empty"><h3>暂时无法加载资料</h3><p>${esc(error.message)}</p><button class="button outline" data-retry>重试</button></div>`;
  }
  function mountHome(container) {
    const editorial = window.RoamHomeEditorial;
    const controller = new AbortController();
    let stopCollection, shelf, fullShelf = false, revision = 0;
    container.innerHTML = `<section class="hub-home wrap">
      <div id="home-spotlight"></div>
      <div class="home-quick-access">
        <form class="home-anime-search" role="search" aria-label="搜索动画作品">
          <input id="home-animation-query" type="search" maxlength="60" placeholder="搜片名或原名" aria-label="动画片名" required>
          <button type="submit">搜索 ${A.icon("search")}</button>
        </form>
        ${window.RoamHomeShortcuts.render()}
      </div>
      <div id="home-reading"></div>
      <div id="hub-home-body"></div>
      <div id="home-updates"></div>
    </section>`;
    const stopSpotlight = editorial.mountSpotlight($("#home-spotlight", container));
    const stopUpdates = editorial.mountUpdates($("#home-updates", container));
    const reading = $("#home-reading", container);
    const body = $("#hub-home-body", container);
    const search = $(".home-anime-search", container);
    const query = $("#home-animation-query", search);
    if (typeof history.state?.roamHomeQuery === "string") query.value = history.state.roamHomeQuery;
    search.onsubmit = (event) => {
      event.preventDefault();
      const title = query.value.trim();
      if (!title) {
        query.value = "";
        query.reportValidity();
        return;
      }
      history.replaceState({ ...history.state, roamHomeQuery: title }, "");
      homeSearchIntent = title;
      window.RoamNavigation.go("#/discover?" + new URLSearchParams({ q: title }), query);
    };

    function renderReading() {
      const items = readBooks()
        .filter((item) => window.RoamWatchlist.get(item).status === "watching")
        .slice(0, 3);
      editorial.renderReading(reading, items, {
        cover: coverImage,
        link: (id) => "#/subject/" + id + "?" + new URLSearchParams({
          from: "/discover?mode=saved&status=watching&focus=" + id,
        }),
        summary: window.RoamWatchlist.summary,
      });
      bindImages(reading);
    }

    function showCollection() {
      const available = shelf.items.filter((item) => window.RoamFeaturedPosters?.get(item.id));
      const excluded = window.RoamWatchlist.recommendationExclusions();
      const focus = body.contains(document.activeElement);
      const activeTab = document.activeElement?.dataset.homeCollection;
      stopCollection?.();
      stopCollection = editorial.mountCollection(body, shelf, {
        renderCards: cards,
        bindCards: (shown, target) => bindBooks(shown, target, renderReading),
        sourceHTML: sourceLine(shelf),
        suggested: recommendations.rankWorks(available, 4, excluded),
        related: recommendations.relatedWorks(available, excluded),
        genre: recommendations.preferredGenre(available, catalogGenres),
      });
      if (focus) {
        const tabs = $$("[data-home-collection]", body);
        (tabs.find((tab) => tab.dataset.homeCollection === activeTab) ||
          tabs.find((tab) => tab.getAttribute("aria-pressed") === "true"))?.focus({ preventScroll: true });
      }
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
        const data = await (expand
          ? request("/api/catalog?mode=featured&view=all&fields=cards", signal).catch((error) => {
            if (signal.aborted || token !== revision) throw error;
            expand = false;
            return shelf || request("/api/catalog?mode=featured&view=home", signal);
          })
          : request("/api/catalog?mode=featured&view=home", signal));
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
    renderReading();
    draw();
    return () => {
      controller.abort();
      stopPreferences();
      stopCollection?.();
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

  function mountDiscover(container) {
    const navigation = window.RoamNavigation;
    const params = A.routeParams(),
      controller = new AbortController(),
      previousSelection = history.state?.roamDiscover,
      returnHint =
        params.get("focus") ||
        (previousSelection?.route === location.hash
          ? previousSelection.subject
          : ""),
      returnSubject = /^[1-9]\d{0,9}$/.test(returnHint || "")
        ? String(returnHint)
        : "";
    const find = (selector) => $(selector, container);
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
      featuredTitles = [],
      stopCharacters,
      stopHeat,
      stopTopics,
      focusRevision = 0,
      observedSearchId = null,
      resultRequest,
      displayedGroup;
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
      if (
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const link = event.target.closest('a[href^="#/subject/"]'),
        id = link
          ?.getAttribute("href")
          .match(/^#\/subject\/(\d+)(?:\?|$)/)?.[1];
      if (!id) return;
      rememberSelection(id);
      const item = items.find((row) => String(row.id) === id);
      if (item && (mode !== "search" || observedSearchId !== item.id)) {
        recommendations.recordWork(item, items);
        if (mode === "search") observedSearchId = item.id;
      }
    };
    container.addEventListener("click", onOpenSubject, true);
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
      if (keyword) mode = "search";
      if (tag) mode = "curated";
    }
    const learnHomeSearch = mode === "search" && keyword === homeSearchIntent;
    homeSearchIntent = "";
    const tabMode = () => ["curated", "search"].includes(mode) ? "featured" : mode;
    const genres = [...catalogGenres];
    if (tag && !genres.includes(tag)) genres.push(tag);
    container.innerHTML = `<section class="hub-discover wrap" aria-labelledby="discover-title">
      <header class="hub-discover-title">
        <h1 id="discover-title" class="editorial-title" data-motion-title></h1>
      </header>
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
      <div data-motion-panel>
      <div class="discover-toolbar">
        <form class="hub-search" id="hub-search" role="search" aria-label="动画作品">
          <input id="hub-query" value="${esc(keyword)}" type="search" list="hub-work-suggestions" autocomplete="off" enterkeyhint="search" placeholder="搜片名或原名" aria-label="搜索动画">
          <datalist id="hub-work-suggestions"></datalist>
          <button type="button" class="hub-clear-search" id="hub-clear-search" aria-label="清除搜索" title="清除搜索" hidden><span aria-hidden="true">×</span></button>
          <button type="submit">搜索 ${A.icon("search")}</button>
        </form>
        <div class="discover-actions">
          <fieldset class="discover-order" hidden>
            <legend class="sr-only">搜索结果排序</legend>
            ${searchOrders.map(([id, label]) => `<label><input class="sr-only" type="radio" name="discover-order" value="${id}"><span>${label}</span></label>`).join("")}
          </fieldset>
          <label class="discover-genre"><span>题材</span><select id="hub-genre" aria-label="按题材筛选"><option value="featured">精选</option><option value="">全部题材</option>${genres.map((genre) => `<option value="${esc(genre)}">${esc(genre)}</option>`).join("")}</select></label>
          <button type="button" class="hub-shuffle" id="hub-shuffle" aria-label="从当前作品中随机选一部">随机一部 ${A.icon("refresh")}</button>
        </div>
      </div>
      <div id="hub-subfilters" class="hub-subfilters"></div>
      <div class="discover-results-head">
        <p class="hub-discover-meta" id="hub-discover-meta" role="status"></p>
        <div class="discover-reading-line" aria-hidden="true" hidden><span class="roam-loading-line"></span></div>
      </div>
      <div id="hub-discover-body"></div>
      <div class="hub-pagination">
        <button id="hub-prev">${A.icon("left")} 上一页</button>
        <span id="hub-page-number"></span>
        <button id="hub-next">下一页 ${A.icon("right")}</button>
      </div>
      <div id="hub-catalog-source" class="hub-source"></div>
      </div>
    </section>`;
    const discover = find(".hub-discover");
    const queryField = find("#hub-query");
    const clearQuery = find("#hub-clear-search");
    const readingLine = find(".discover-reading-line");
    const resultHead = find(".discover-results-head");
    const resultMeta = find("#hub-discover-meta");
    function syncQueryClear() {
      clearQuery.hidden = !queryField.value && !keyword;
    }
    find(".hub-tabs").setAttribute("aria-label", "探索栏目");
    const stopTabRail = motion.followTabs(find(".hub-tabs"), { keyboard: true });
    function remember(push = false) {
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
    function localBooks(query = keyword) {
      return window.RoamCollection.filter(readBooks(), query);
    }
    function suggestWorks() {
      const saved = readBooks().map((item) => item.title);
      const titles = mode === "saved" ? saved : [...featuredTitles, ...saved];
      find("#hub-work-suggestions").replaceChildren(
        ...Array.from(new Set(titles.filter(Boolean)), (title) => new Option(title)),
      );
    }
    function seasonFilters() {
      const week = broadcastWeek(), model = window.RoamCalendarModel;
      const range = model.rangeText(week.dates[0].iso, week.dates.at(-1).iso);
      return `<div class="season-week">
        <div class="season-tools">
          <span class="season-range">${esc(range)}</span>
          <div class="season-actions">
            <button type="button" id="season-follow" aria-pressed="${seasonFollow}">只看已收藏</button>
            <button type="button" id="season-refresh" aria-label="更新新番时间表">${A.icon("refresh")} 更新</button>
          </div>
        </div>
        <div class="season-days" role="group" aria-label="选择播出日">${week.dates.map(({ name, iso, short }, index) => `
          <button type="button" data-weekday="${index + 1}" aria-pressed="${weekday === index + 1}"
            ${week.weekday === index + 1 ? 'aria-current="date"' : ""} aria-label="${name}，${model.rangeText(iso)}${week.weekday === index + 1 ? "，今天" : ""}">
            <strong>${week.weekday === index + 1 ? "今天" : name}</strong><time datetime="${iso}">${short}</time><small hidden></small>
          </button>`).join("")}</div>
        <p class="season-source-status" id="season-source-status" role="status"></p>
      </div>`;
    }
    function readSeason(refresh) {
      if (seasonRead) return seasonRead;
      const weekPath = seasonPath + "&week=" + broadcastWeek().dates[0].iso;
      const path = refresh ? weekPath + "&refresh=1" : weekPath;
      seasonRead = request(path, controller.signal, refresh)
        .then((data) => {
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
    function changeSeasonFollow(value) {
      seasonFollow = value;
      page = 1;
      draw();
    }
    function filters() {
      const focusedFilter = find("#hub-subfilters").contains(
        document.activeElement,
      )
        ? document.activeElement
        : null;
      discover.dataset.mode = mode;
      const heading = find("#discover-title");
      const [title, accent, art] = discoverTitles[tabMode()];
      if (heading.textContent !== title + accent) {
        heading.dataset.titleArt = art;
        heading.innerHTML = `${esc(title)}<span class="title-accent">${esc(accent)}</span>`;
        A.mountTitleArt(heading.parentElement);
      }
      find(".hub-section-bar").hidden = mode === "saved";
      const showSearch = !["characters", "season", "topics"].includes(mode);
      find("#hub-search").hidden = !showSearch;
      if (showSearch) suggestWorks();
      $$("[data-discover-mode]", container).forEach((b) =>
        b.setAttribute("aria-pressed", String(tabMode() === b.dataset.discoverMode)),
      );
      find(".discover-genre").hidden = !["featured", "curated"].includes(mode);
      find(".discover-order").hidden = mode !== "search" || !keyword;
      find(`[name="discover-order"][value="${searchOrder}"]`).checked = true;
      syncQueryClear();
      find("#hub-shuffle").hidden = ["search", "season"].includes(mode);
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
      $$("[data-weekday]", container).forEach(
        (b) =>
          (b.onclick = () => {
            weekday = +b.dataset.weekday;
            page = 1;
            draw();
          }),
      );
      if (mode === "season") {
        find("#season-follow").onclick = () => changeSeasonFollow(!seasonFollow);
        find("#season-refresh").onclick = () => {
          if (!seasonRead) draw({ refreshSeason: true });
        };
      }
      $$("[data-watch-status]", container).forEach((button) => {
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
    async function draw({ refreshSeason = false, learnSearch = false, paging = false, pushTab = false } = {}) {
      const token = ++sequence,
        state = { mode, keyword, tag, page, weekday, watchStatus, bookOrder, seasonFollow, searchOrder },
        body = find("#hub-discover-body"),
        focusedPager = document.activeElement?.matches("#hub-prev,#hub-next")
          ? document.activeElement.id
          : null;
      const characterMode = state.mode === "characters";
      const heatMode = state.mode === "popular";
      const standalone = state.mode === "topics" || heatMode || characterMode;
      const group = JSON.stringify([state.mode, state.keyword, state.tag, state.weekday, state.watchStatus, state.seasonFollow]);
      const grid = $(".hub-anime-grid:not(.discover-skeleton)", body);
      const retain = Boolean(!standalone && grid && displayedGroup === group);
      resultRequest?.abort();
      const reading = resultRequest = new AbortController();
      let rendered = false;
      find(".hub-pagination").hidden = standalone || mode === "season";
      resultHead.hidden = standalone;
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
      resultMeta.textContent = paging ? `正在读取第 ${state.page} 页…` : state.mode === "search"
        ? `正在搜索“${state.keyword}”…` : retain ? "正在更新作品…" : "正在读取作品…";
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
            onFilters: (filters) => { heatFilters = filters; A.save(heatPreferenceKey, filters); remember(); },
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
          data = await request("/api/catalog?mode=featured&view=all", reading.signal);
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
          data =
            state.mode === "saved"
              ? {
                  items: window.RoamCollection.sort(
                    localBooks(state.keyword),
                    state.bookOrder,
                  ),
                  source: "我的本地片单",
                }
              : await readSeason(refreshSeason);
          if (state.mode === "season") {
            const saved = readBooks();
            const follows = new Set(saved.map((item) => item.id));
            seasonDays = (data.days || []).map(({ day, items: rows }) => ({ day, items: rows
              .map((row) => {
                if (!row.broadcast || Number.isSafeInteger(row.id)) return row;
                const book = recommendations.exactMatch(row.title, saved);
                return book ? { ...row, id: book.id } : row;
              })
              .filter((row) => !state.seasonFollow || follows.has(row.id)) }));
          }
          const all =
            state.mode === "saved"
              ? data.items.filter(
                  (item) =>
                    state.watchStatus === "all" ||
                    window.RoamWatchlist.get(item).status === state.watchStatus,
                )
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
          data = await request("/api/catalog?" + args, reading.signal);
          total = data.total;
          if (state.mode === "search") state.page = Math.min(state.page, Math.max(1, Math.ceil(total / 6)));
          const start = state.page % 2 === 1 ? 0 : 6;
          nextItems = data.items.slice(start, start + 6);
          more = start + 6 < data.items.length || data.more;
        }
        if (!alive || token !== sequence) return;
        if (state.mode === "search" && learnSearch && !data.incomplete) {
          const matched = recommendations.exactMatch(state.keyword, data.items);
          if (matched) {
            recommendations.recordWork(matched, data.items);
            observedSearchId = matched.id;
          }
        }
        page = state.page;
        items = nextItems;
        if (mode === "season") {
          const stamp = Date.parse(data.fetchedAt);
          const checked = Number.isFinite(stamp) ? new Intl.DateTimeFormat("zh-CN", {
            timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
          }).format(stamp) : "";
          find("#season-source-status").textContent = [
            data.sources?.bangumi === "unavailable" ? "暂未读到 Bangumi 放送表" : "",
            data.sources?.tvmaze === "unavailable" ? "暂未读到其他平台排期" :
              data.sources?.tvmaze === "partial" ? "部分平台日期暂未读到" : "",
            data.stale ? "部分内容来自上次读取" : "", checked ? "最近读取 " + checked : "",
          ].filter(Boolean).join(" · ");
          if (seasonFollow) for (const { day, items: rows } of seasonDays) {
            const button = find(`[data-weekday="${day}"]`), count = $("small", button);
            count.textContent = rows.length ? `${rows.length} 部` : "";
            count.hidden = !rows.length;
            if (rows.length) button.setAttribute("aria-label", `${button.getAttribute("aria-label")}，${rows.length} 部`);
          }
        }
        if (state.mode === "featured") {
          featuredTitles = data.items.map((item) => item.title);
          suggestWorks();
        }
        remember();
        displayedGroup = group;
        rendered = true;
        find("#hub-discover-meta").textContent =
          mode === "saved"
            ? `${keyword ? `“${keyword}” · ` : ""}${watchStatus === "all" ? `共 ${total} 部作品` : `${window.RoamWatchlist.label(watchStatus)} · ${total} 部`}`
            : mode === "search"
              ? `“${keyword}” · ${total} 部${data.approximate ? "近似匹配" : "作品"}${data.localFallback ? " · 站内匹配" : ""}`
              : mode === "season"
                ? `${weekdayNames[weekday - 1]} · ${total} 部${seasonFollow ? "已收藏作品" : "作品"}`
                : mode === "featured"
                  ? `${total} 部精选作品`
                  : tag
                    ? `${tag} · ${total} 部作品`
                    : `共 ${total} 部作品`;
        const topicQuery = mode === "search" && window.RoamTopicBuilder.publicQuery(keyword);
        const nextDays = seasonDays.filter(({ items: rows }) => rows.length);
        const nextDay = nextDays.find(({ day }) => day > weekday) || nextDays[0];
        const createTopic = topicQuery
          ? `<a class="button outline" href="#/my-topics?${new URLSearchParams({ new: "1", q: topicQuery })}">用这个名称新建专题 ${A.icon("right")}</a>`
          : "";
        body.innerHTML = items.length
          ? `<div class="hub-anime-grid">${cards(items, {
            progress: mode === "saved" || mode === "season" && seasonFollow,
            order: mode === "search" ? state.searchOrder : undefined,
          })}</div>`
          : mode === "season"
            ? `<div class="hub-empty"><h3>${seasonFollow ? "这一天没有已收藏的新番" : "这一天暂未收录播出安排"}</h3>
                ${nextDay ? `<button type="button" class="button outline" data-season-day="${nextDay.day}">看${weekdayNames[nextDay.day - 1]}的安排 ${A.icon("right")}</button>` : ""}
                ${seasonFollow ? '<button type="button" class="button outline" data-show-season>查看当天新番</button>' : ""}</div>`
          : `<div class="hub-empty"><h3>${mode === "saved" ? (keyword ? "片单里没有匹配的作品" : watchStatus === "all" ? "还没有加入片单的作品" : `暂时没有${window.RoamWatchlist.label(watchStatus)}的作品`) : "暂时没有找到作品"}</h3><p>${mode === "saved" ? (keyword ? "换个关键词，或清除条件看看其他收藏" : "在作品页记下观看进度，下次接着看") : mode === "search" ? "可以试试作品的简称或原名" : "可以换个题材看看"}</p>${mode === "saved" ? (keyword || watchStatus !== "all" ? '<button type="button" class="button outline" data-clear-collection>清除条件</button>' : '<a class="button outline" href="#/discover?mode=featured">去发现动画</a>') : createTopic}</div>`;
        if (paging) {
          motion.reveal(body.firstElementChild, { scope: "section", direction: paging, distance: 14, duration: 230 });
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
        bindBooks(items, body, async () => {
          if (mode !== "saved" && !(mode === "season" && seasonFollow)) {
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
        find("#hub-prev").disabled = page <= 1;
        find("#hub-next").disabled = !more;
        find("#hub-shuffle").disabled = !items.length;
        find("#hub-page-number").textContent = "第" + page + "页";
        find("#hub-catalog-source").innerHTML =
          mode === "saved"
            ? "<span>片单保存在当前浏览器</span>"
            : mode === "season"
              ? `<span><a href="https://www.bilibili.com/guochuang/timeline/" target="_blank" rel="noopener noreferrer">B 站国创 ${A.icon("external")}</a> · <a href="https://bangumi.tv/calendar" target="_blank" rel="noopener noreferrer">Bangumi ${A.icon("external")}</a> · <a href="https://www.tvmaze.com/api#licensing" target="_blank" rel="noopener noreferrer">TVmaze 排期 ${A.icon("external")}</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a></span>`
              : sourceLine(data);
        const retryLive = find("[data-retry-live]");
        if (retryLive) retryLive.onclick = () => draw();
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
            if (!target.textContent.trim())
              target = find(".hub-empty h3") || find("[data-retry]");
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
    const discoverTabs = $$("[data-discover-mode]", container);
    discoverTabs.forEach((button, index) => {
      button.id = "discover-tab-" + button.dataset.discoverMode;
      button.onclick = () => {
        const next = button.dataset.discoverMode;
        const previousMode = tabMode();
        if (next === previousMode) return;
        const previous = discoverTabs.findIndex((tab) => tab.dataset.discoverMode === previousMode);
        motion.section(discover, () => {
          navigation.rememberPosition(discoverTabs[previous], { keepScroll: true });
          tabViews.set(previousMode, { mode, keyword, tag, character, page, draft: queryField.value });
          const saved = tabViews.get(next);
          ({ mode, keyword, tag, character, page } = saved || { mode: next, keyword: "", tag: "", character: null, page: 1 });
          queryField.value = saved?.draft ?? keyword;
          draw({ pushTab: true });
        }, Math.sign(index - previous) || 1, find(".hub-section-bar"));
      };
    });
    find("#hub-search").onsubmit = (e) => {
      e.preventDefault();
      const submitted = find("#hub-query").value.trim();
      if (mode !== "saved") {
        if (!submitted && mode !== "search") return;
        mode = submitted ? "search" : "featured";
      }
      keyword = submitted;
      tag = "";
      page = 1;
      observedSearchId = null;
      draw({ learnSearch: mode === "search" });
    };
    queryField.oninput = syncQueryClear;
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
        const item = items[Math.floor(Math.random() * items.length)];
        rememberSelection(item.id);
        window.RoamNavigation.go(subjectLink(item.id), find("#hub-shuffle"));
      }
    };
    draw({ learnSearch: learnHomeSearch });
    return () => {
      alive = false;
      sequence++;
      stopCharacters?.();
      stopHeat?.();
      stopTopics?.();
      stopTabRail();
      controller.abort();
      resultRequest?.abort();
      container.removeEventListener("click", onOpenSubject, true);
      for (const event of intentEvents)
        document.removeEventListener(event, onFocusIntent, true);
    };
  }
  // Match the catalog's exact release IDs to the rights holder's or creator's viewing page.
  const officialViewing = new Map([
    [513977, ["哔哩哔哩", "https://www.bilibili.com/video/BV1Xs4meLEWL"]],
    [13603, ["哔哩哔哩", "https://www.bilibili.com/bangumi/play/ss1733"]],
    [159725, ["哔哩哔哩", "https://www.bilibili.com/bangumi/play/ep287966"]],
    [442114, ["哔哩哔哩", "https://www.bilibili.com/bangumi/media/md25417049"]],
    [320224, ["哔哩哔哩", "https://www.bilibili.com/bangumi/media/md28230742/"]],
    [245665, ["哔哩哔哩", "https://www.bilibili.com/bangumi/play/ss26801"]],
    [305515, ["哔哩哔哩", "https://www.bilibili.com/bangumi/play/ss33323"]],
    [358660, ["哔哩哔哩", "https://www.bilibili.com/bangumi/play/ep706666"]],
    [400602, ["哔哩哔哩", "https://www.bilibili.com/bangumi/media/md21087073/"]],
    [3425, ["Crunchyroll", "https://www.crunchyroll.com/series/GY9PJ5KWR/naruto"]],
    [2782, ["Crunchyroll", "https://www.crunchyroll.com/series/GYQ4MW246/naruto-shippuden"]],
  ]);

  function mountSubject(container, id, { embedded = false, scene = "" } = {}) {
    const controller = new AbortController(),
      from = A.routeParams().get("from") || "",
      find = (selector) => $(selector, container);
    const back = /^\/discover(?:\?|$)/.test(from)
      ? "#" + from
      : "#/discover?mode=featured";
    const backLink = embedded
      ? ""
      : `<a class="hub-back" href="${esc(back)}">${A.icon("left")} 返回发现</a>`;
    const subjectTabs = embedded ? "" : `<div class="hub-section-bar">${tabsMarkup(
      [["story", "作品介绍"], ["cast", "登场人物"], ["more", "继续发现"]],
      "story", "data-subject-tab",
    )}</div>`;
    container.innerHTML = `<section class="hub-subject wrap">
      ${backLink}
      <div class="hub-subject-hero">
        ${scene ? `<img class="hub-subject-scene" src="assets/media/${esc(scene)}" alt="" decoding="async">` : ""}
        <div class="hub-subject-identity"></div>
        <div class="hub-poster hub-subject-poster image-unavailable" data-visual-subject="${esc(id)}" hidden></div>
        <div class="hub-subject-actions" hidden></div>
      </div>
      <div class="hub-subject-tools" hidden><div data-subject-series></div><div data-subject-watch></div></div>
      <div class="hub-subject-edition" hidden></div>
      ${subjectTabs}
      <div id="hub-subject-body" class="hub-subject-body"${embedded ? "" : " data-motion-panel"}></div>
      <div class="hub-source" data-subject-source></div>
    </section>`;
    const identity = find(".hub-subject-identity");
    const artFrame = find(".hub-subject-poster");
    const actions = find(".hub-subject-actions");
    const tools = find(".hub-subject-tools");
    const body = find("#hub-subject-body");
    const seed = art.seed(id);
    let alive = true,
      data,
      stopSeries,
      stopSubjectTabs,
      watchlist,
      tab = "story",
      castPage = 1,
      sequence = 0;
    function paintIdentity(item) {
      const label = window.RoamCatalogLabels.label(item);
      identity.innerHTML = `<h1>${esc(item.title)}</h1>
        ${item.original && item.original !== item.title ? `<p class="hub-original-title">${esc(item.original)}</p>` : ""}
        <div class="hub-subject-facts">
          ${item.score ? `<strong>${esc(item.score)} <span>Bangumi</span></strong>` : ""}
          <span>${esc(item.date || item.year || "年份待定")}</span>
          ${label ? `<span>${esc(label)}</span>` : ""}
        </div>`;
    }
    function paintPoster(item) {
      const previous = $("img", artFrame);
      if (previous && (!previous.complete || previous.naturalWidth)) return;
      artFrame.innerHTML = coverImage(item, true);
      const poster = $("img", artFrame);
      if (poster) {
        artFrame.hidden = false;
        artFrame.classList.remove("image-unavailable");
        poster.loading = "eager";
        poster.fetchPriority = "high";
        bindImages(artFrame);
      }
    }
    if (seed) {
      paintIdentity(seed);
      paintPoster(seed);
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
    const summaryObserver =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(measureSummary)
        : null;
    summaryObserver?.observe(container);
    async function load() {
      body.setAttribute("aria-busy", "true");
      body.innerHTML = '<div class="hub-loading" role="status">正在读取作品资料…<span class="roam-loading-line" aria-hidden="true"></span></div>';
      try {
        const response = await request(
          "/api/subject/" + encodeURIComponent(id),
          controller.signal,
        );
        if (!alive) return;
        data = response.item;
        if (!response.stale) window.RoamCollection.refresh(data);
        paintIdentity(data);
        paintPoster(data);
        const edition = window.RoamCatalogLabels.edition(data),
          editionNote = edition
            ? `<aside class="hub-edition-note"><p>${esc(edition.note)}</p>${edition.sources.map((url, index) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${edition.sources.length > 1 ? "版本出处 " + (index + 1) : "版本出处"} ${A.icon("external")}</a>`).join("")}</aside>`
            : "";
        const saved = readBooks().some((b) => b.id === data.id);
        const viewing = officialViewing.get(data.id);
        const watchLabel = viewing?.[0] === "Crunchyroll" ? "在 Crunchyroll 观看" : "去哔哩哔哩观看";
        const watchAction = viewing
          ? `<a class="button solid" href="${esc(viewing[1])}" target="_blank" rel="noopener noreferrer">${watchLabel} ${A.icon("external")}</a>`
          : "";
        const bookStyle = viewing ? "outline" : "solid";
        const eventHref = window.RoamCharacterSearch?.mapHref?.({
          id: data.id,
          title: data.title,
          original: data.original,
        });
        const eventAction = eventHref
          ? `<a class="subject-activity-link" href="${esc(eventHref)}">查相关活动 ${A.icon("map")}</a>`
          : "";
        const tags = (data.tags || []).slice(0, 6).map((tag) =>
          `<a href="#/discover?${new URLSearchParams({ mode: "curated", tag })}">${esc(tag)}</a>`,
        ).join("");
        actions.innerHTML = `${watchAction}
          <button id="hub-subject-save" type="button" class="button ${bookStyle}" aria-pressed="${saved}">${saved ? "已在片单" : "加入片单"} ${A.icon("heart", saved)}</button>
          ${eventAction}
          <details class="subject-more">
            <summary>更多 ${A.icon("right")}</summary>
            <div class="subject-more-content">
              <button type="button" id="hub-subject-topic">加入专题</button>
              <a href="${esc(A.safeURL(data.url))}" target="_blank" rel="noopener noreferrer">Bangumi 资料 ${A.icon("external")}</a>
              ${tags ? `<div class="hub-tags" aria-label="作品标签">${tags}</div>` : ""}
            </div>
          </details>`;
        actions.hidden = false;
        find("#hub-subject-topic").onclick = () => window.RoamCustomTopics.openPicker("work", data);
        const editionHost = find(".hub-subject-edition");
        editionHost.innerHTML = editionNote;
        editionHost.hidden = !editionNote;
        find("[data-subject-source]").innerHTML = sourceLine(response);
        const retryLive = find("[data-retry-live]");
        if (retryLive) retryLive.onclick = async () => {
          retryLive.disabled = true;
          await load();
          if (retryLive.isConnected) retryLive.disabled = false;
        };
        tools.hidden = false;
        const seriesHost = find("[data-subject-series]");
        stopSeries?.();
        stopSeries = window.RoamSeriesPicker?.mount(seriesHost, data);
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
        const controls = $$("[data-subject-tab]", container);
        if (controls.length) {
          stopSubjectTabs?.();
          stopSubjectTabs = motion.followTabs(controls[0].parentElement);
          controls.forEach((button, index) => {
            button.onclick = () => {
              if (button.dataset.subjectTab === tab) return;
              const direction = Math.sign(index - controls.findIndex((control) => control.dataset.subjectTab === tab));
              motion.section(container, () => {
                tab = button.dataset.subjectTab;
                draw();
              }, direction);
            };
          });
        }
        body.removeAttribute("aria-busy");
        draw();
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
        body.innerHTML = `<div class="hub-story-copy"><p id="hub-story-summary">${esc(data.summary || "这部作品还没有简介").replaceAll("\n", "<br>")}</p><button class="hub-summary-toggle" id="hub-summary-toggle">展开完整介绍</button></div><dl class="hub-facts-grid">${(
          data.facts || []
        )
          .filter((f) => f.name !== "官方网站")
          .slice(0, 6)
          .map(
            (f) => `<div><dt>${esc(f.name)}</dt><dd>${esc(f.value)}</dd></div>`,
          )
          .join("")}</dl>`;
        const summary = find("#hub-story-summary"),
          toggle = find("#hub-summary-toggle");
        measureSummary();
        toggle.onclick = (e) => {
          const expanded = summary.classList.toggle("expanded");
          e.currentTarget.textContent = expanded ? "收起介绍" : "展开完整介绍";
        };
        return;
      }
      body.innerHTML =
        '<div class="hub-loading">正在读取' +
        (tab === "cast" ? "登场人物" : "相关作品") +
        "…</div>";
      try {
        if (tab === "cast") {
          const result = await request(
            "/api/subject/" + encodeURIComponent(id) + "/characters",
            controller.signal,
          );
          if (!alive || token !== sequence) return;
          const cast = (result.characters || [])
              .filter((person) => /^[1-9]\d{0,8}$/.test(String(person?.id))),
            pages = Math.max(1, Math.ceil(cast.length / 6));
          castPage = Math.min(castPage, pages);
          body.innerHTML = cast.length
            ? `<div class="hub-cast-grid">${cast
                .slice((castPage - 1) * 6, castPage * 6)
                .map(
                  (p) =>
                    `<a href="#/discover?${new URLSearchParams({ mode: "characters", character: p.id })}"><div class="hub-cast-image${imageURL(p.image) ? "" : " image-unavailable"}">${coverImage(p)}</div><div><h3>${esc(p.name)}</h3><p>${esc(p.role)}</p></div></a>`,
                )
                .join(
                  "",
                )}</div>${pages > 1 ? `<div class="hub-pagination"><button data-cast-prev ${castPage === 1 ? "disabled" : ""}>${A.icon("left")} 上一页</button><span>人物 ${castPage}/${pages}</span><button data-cast-next ${castPage === pages ? "disabled" : ""}>下一页 ${A.icon("right")}</button></div>` : ""}`
            : '<div class="hub-empty"><p>资料源暂未整理人物表。</p></div>';
          bindImages(body);
          if (pages > 1) {
            find("[data-cast-prev]").onclick = () => {
              castPage--;
              draw();
            };
            find("[data-cast-next]").onclick = () => {
              castPage++;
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
    mountHome,
    mountDiscover,
    mountSubject,
    mountNews,
  };
})();
