/* The chart and the readable, saveable list share one public ranking snapshot. */
(() => {
  "use strict";
  const A = window.Roam;
  const { $, esc, icon } = A;
  const art = window.RoamCatalogArt;
  const regions = { cn: "国漫", intl: "国际" };
  const providers = {
    bangumi: {
      name: "Bangumi",
      sample: "收藏与评分",
      periods: [30, 90, 180],
      days: 90,
      boards: { heat: "热度榜", score: "口碑榜", films: "电影榜", series: "剧集榜", archive: "历年榜" },
      heatLabel: "收藏人数",
      notes: {
        heat: "按 Bangumi 累计收藏人数排序",
        score: "按 Bangumi 评分排序，至少 20 人参与评分",
        films: "取 Bangumi 的剧场版条目，按收藏人数排序",
        series: "从地区热度前 50 部中筛选 TV 和网络动画",
        archive: "展示 Bangumi 全部地区的动画收藏榜，按累计收藏人数排序",
      },
      coverage: "国漫按 Bangumi 的“中国”标签收录。国际榜汇总日本、欧美、韩国的条目，已有“中国”标签的合拍作品归入国漫。",
    },
    wikimedia: {
      name: "中文维基百科",
      sample: "条目阅读",
      periods: [7, 14, 30],
      days: 30,
      boards: { heat: "阅读榜", rising: "升温榜", films: "电影榜", series: "剧集榜" },
      heatLabel: "阅读次数",
      notes: {
        heat: "按本站精选动画条目的阅读次数排序",
        rising: "把最近 7 日和此前 7 日对比，按增加的阅读次数排序。两段都有完整统计的条目才参与。",
        films: "按本站精选动画电影条目的阅读次数排序",
        series: "按本站精选动画剧集条目的阅读次数排序",
      },
      coverage: "阅读数来自中文维基百科。统计截至最近数据较齐的一天，多季动画共用条目时合并计数。缺少完整日期的条目暂不上榜。",
      docs: "https://www.mediawiki.org/wiki/Extension:PageViewInfo#API",
      resultLink: /^https:\/\/zh\.wikipedia\.org\/wiki\/[^?#]+$/,
    },
    featured: {
      name: "精选片单",
      sample: "本站片单口碑",
      periods: [0, 365, 1095],
      days: 0,
      boards: { score: "口碑榜", films: "电影榜", series: "剧集榜" },
      notes: {
        score: "按精选片单中各部作品的 Bangumi 评分排序",
        films: "按精选动画电影的 Bangumi 评分排序",
        series: "按精选 TV 与网络动画的 Bangumi 评分排序",
      },
      coverage: "范围为次元漫游的精选片单，按首播或上映日期筛选。评分随作品资料更新。",
    },
    tvmaze: {
      name: "TVmaze",
      sample: "动画剧集评分",
      periods: [0],
      days: 0,
      boards: { score: "评分榜" },
      notes: { score: "按 TVmaze 社区评分排序，满分 10 分" },
      coverage: "从已核对的国漫与国际动画剧集中选取样本，未评分的作品暂不上榜。",
      docs: "https://www.tvmaze.com/api#licensing",
      resultLink: /^https:\/\/(?:www\.)?tvmaze\.com\/shows\/[1-9]\d*(?:\/[a-z0-9-]+)?\/?$/i,
    },
  };
  const singlePeriods = { archive: [0], rising: [7] };
  const refreshInterval = 600_000;
  const number = new Intl.NumberFormat("zh-CN");
  const compactNumber = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
  const time = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  const originalLinks = [
    ["B站国创", "https://www.bilibili.com/v/popular/rank/guochuang", "cn"],
    ["B站番剧", "https://www.bilibili.com/v/popular/rank/bangumi", "intl"],
    ["爱奇艺风云榜", "https://www.iqiyi.com/ranks1PCW/home"],
    ["猫眼电影票房", "https://piaofang.maoyan.com/"],
    ["Bangumi", "https://bgm.tv/anime/browser/?sort=rank"],
    ["MyAnimeList", "https://myanimelist.net/topanime.php"],
    ["AniList", "https://anilist.co/search/anime/top-100"],
  ];
  const articleSubjects = {
    "罗小黑战记": 13603, "时光代理人": 320224, "伍六七": 244008, "雾山五行": 305515,
    "中国奇谭": 358660, "有兽焉": 358741, "罗小黑战记（电影）": 159725, "罗小黑战记2": 442114,
    "哪吒之魔童降世": 231261, "哪吒之魔童闹海": 383308, "白蛇：缘起": 265554,
    "长安三万里": 397534, "大鱼海棠": 14830, "浪浪山小妖怪": 440095, "雄狮少年2": 422351,
    "火影忍者 疾风传": 2782, "鬼灭之刃": 245665, "葬送的芙莉莲": 400602, "间谍过家家": 329906,
    "鬼灭之刃 无限城篇 第一章": 501958, "排球少年！！垃圾场决战": 394621,
    "铃芽之旅": 362577, "你想活出怎样的人生": 228715, "蓦然回首": 480441,
  };

  function periodsFor(source, board) {
    return singlePeriods[board] || providers[source].periods;
  }

  function normalize({ days, region, board, source }) {
    source = Object.hasOwn(providers, source) ? source : "bangumi";
    const provider = providers[source];
    board = Object.hasOwn(provider.boards, board) ? board : Object.keys(provider.boards)[0];
    const periods = periodsFor(source, board);
    const requestedDays = days === null || days === "" ? NaN : Number(days);
    return {
      days: periods.includes(requestedDays) ? requestedDays : periods.includes(provider.days) ? provider.days : periods[0],
      region: board === "archive" ? "all" : Object.hasOwn(regions, region) ? region : "cn",
      board,
      source,
    };
  }

  function day(value, includeYear = false) {
    const [year, month, date] = String(value || "").split("-");
    return month && date ? `${includeYear ? year + " 年 " : ""}${Number(month)} 月 ${Number(date)} 日` : "";
  }

  function displayMetric(value, metric) {
    return metric === "score" ? value.toFixed(1) : number.format(value);
  }

  function metricName(metric, source, board) {
    if (board === "rising") return "阅读增量";
    return metric === "score" ? "评分" : providers[source].heatLabel;
  }

  function periodLabel(days) {
    return ({ 0: "全部年份", 365: "近 1 年", 1095: "近 3 年" })[days] || `近 ${days} 天`;
  }

  function featuredRanking(shelf, { days, region, board }) {
    const end = A.today();
    const start = days ? new Date(Date.parse(end + "T00:00:00Z") - (days - 1) * 86400000).toISOString().slice(0, 10) : "";
    const origin = region === "cn" ? "cn" : "other";
    const matchesFormat = ({ format }) => board === "score" || (board === "films"
      ? /^(?:剧场版|劇場版|动画电影|動畫電影|电影|MOVIE)$/i.test(format)
      : /^(?:TV|WEB|电视动画|電視動畫|网络动画|網絡動畫)$/i.test(format));
    const scope = shelf.items.filter((row) => row.origin === origin && matchesFormat(row) &&
      /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.date <= end && (!start || row.date >= start));
    const items = scope.filter((row) => Number.isFinite(row.score) && row.score > 0 && row.score <= 10)
      .sort((a, b) => b.score - a.score || b.date.localeCompare(a.date) || a.id - b.id);
    return { items, start, end: start ? end : "", days, region, board, metric: "score", source: providers.featured.name,
      fetchedAt: shelf.fetchedAt, stale: shelf.stale, total: scope.length };
  }

  function archiveRanking(catalogue, filters) {
    if (catalogue.source !== "Bangumi 公开资料" || !Array.isArray(catalogue.items)) throw new Error();
    const items = catalogue.items.filter(({ id, title, collected }) =>
      Number.isSafeInteger(id) && id > 0 && title && Number.isSafeInteger(collected) && collected > 0)
      .map((row) => ({ ...row, heat: row.collected }))
      .sort((a, b) => b.heat - a.heat || a.id - b.id);
    return { ...catalogue, ...filters, items, metric: "heat", source: providers.bangumi.name };
  }

  async function requestRanking(filters, signal, force) {
    async function read(params) {
      const query = new URLSearchParams(params);
      if (force && params.mode === "heat") query.set("refresh", "1");
      const response = await fetch("/api/catalog?" + query, { signal, cache: "no-store" });
      if (!response.ok) throw new Error();
      return response.json();
    }
    if (filters.source === "featured") return featuredRanking(await read({ mode: "featured", view: "all" }), filters);
    if (filters.board === "archive") return archiveRanking(await read({ mode: "popular" }), filters);
    return read({ mode: "heat", ...filters });
  }

  function subjectFor(item, source) {
    if (source === "wikimedia") return articleSubjects[item.title];
    return providers[source].resultLink ? null : item.id;
  }

  const outboundLink = 'target="_blank" rel="noopener noreferrer"';

  function titleLink(item, subject, link, className) {
    return `<a class="${className}" href="${esc(subject ? link(subject) : item.url)}" ${subject ? "" : outboundLink}>${esc(item.title)}${subject ? "" : " " + icon("external")}</a>`;
  }

  function leaderCover(item, subject) {
    if (!subject) return "";
    const local = A.featuredPoster(subject);
    if (!local && !art.imageURL(item.thumbnail) && !art.imageURL(item.image)) return "";
    return `<span class="heat-leader-cover" aria-hidden="true">${art.coverImage({ ...item, id: subject }, true, { compact: true })}</span>`;
  }

  function leader(item, metric, label, source, link) {
    const subject = subjectFor(item, source);
    return `<div class="heat-leader">
        <div class="heat-leader-copy">
          <span class="heat-leader-kicker">榜首</span>
          <h3>${titleLink(item, subject, link, "heat-leader-link")}</h3>
          <div class="heat-leader-metric"><strong>${displayMetric(item[metric], metric)}</strong><span>${label}</span></div>
        </div>
        ${leaderCover(item, subject)}
      </div>`;
  }

  function rows(items, saved, link, offset, { region, metric, source, board }) {
    const article = source === "wikimedia";
    const external = Boolean(providers[source].resultLink);
    return items.map((item, index) => {
      const rank = offset + index + 1;
      const on = saved.has(item.id);
      const tag = article ? item.format : window.RoamCatalogLabels.label(item) ||
        ({ TV: "TV 动画", WEB: "网络动画" }[String(item.format).toUpperCase()] || item.format || "");
      const details = [day(item.date, source === "featured" || source === "tvmaze" || board === "archive"), tag,
        region === "intl" ? (item.regions || []).join("／") : "",
        board === "rising" ? `${number.format(item.previousViews)} → ${number.format(item.currentViews)} 次阅读` : ""].filter(Boolean);
      const value = displayMetric(item[metric], metric);
      const voters = metric === "score" && item.ratingCount > 0 ? number.format(item.ratingCount) + " 人评分" : "";
      const subject = subjectFor(item, source);
      const articleLink = article && subject ? `<a class="heat-entry-source" href="${esc(item.url)}" ${outboundLink} aria-label="查看《${esc(item.title)}》维基条目" title="查看维基条目">${icon("external")}</a>` : "";
      return `<li class="heat-row" style="--rank-delay:${Math.min(index, 7) * 22}ms">
        <span class="heat-rank-number" aria-label="第 ${rank} 名">${rank}</span>
        <div class="heat-name"><div class="heat-name-line">${titleLink(item, subject, link, "heat-title-link")}${articleLink}</div>${details.length ? `<span>${esc(details.join(" · "))}</span>` : ""}</div>
        <span class="heat-value" aria-label="${metricName(metric, source, board)} ${value}${voters ? "，" + voters : ""}">${value}${voters ? `<small>${voters}</small>` : ""}</span>
        ${external ? "" : `<button type="button" class="heat-save hub-book" data-book="${item.id}" aria-label="${on ? "从片单移除" : "收藏"}${esc(item.title)}" aria-pressed="${on}">${icon("heart", on)}</button>`}
      </li>`;
    }).join("");
  }

  function chartOptions(top, metric, label, width, fontFamily) {
    const nameWidth = Math.max(48, Math.min(138, Math.round(width * .35)));
    return {
      animation: !A.motion.matches,
      animationDuration: 380,
      animationEasing: "cubicOut",
      textStyle: { fontFamily },
      grid: { left: nameWidth + 10, right: metric === "score" ? 32 : 60, top: 5, bottom: 22 },
      xAxis: { type: "value", min: 0, max: metric === "score" ? 10 : undefined, splitNumber: 3,
        axisLabel: { color: "#615e54", fontSize: 11, hideOverlap: true, formatter: (value) => compactNumber.format(value) },
        splitLine: { lineStyle: { color: "#d9d4c8", type: "dashed" } } },
      yAxis: { type: "category", data: top.map((item) => item.title), inverse: true, axisLine: { show: false }, axisTick: { show: false },
        axisLabel: { color: "#344a40", width: nameWidth, overflow: "truncate", interval: 0, fontSize: 12 } },
      tooltip: {
        trigger: "item", renderMode: "richText", confine: true,
        formatter: ({ dataIndex }) => `${top[dataIndex].title}\n${label} ${displayMetric(top[dataIndex][metric], metric)}`,
      },
      series: [{
        type: "bar", barMaxWidth: 11, cursor: "pointer", animationDelay: (index) => index * 22,
        showBackground: metric === "score", backgroundStyle: { color: "#e6dfd2", borderRadius: 3 },
        data: top.map((item, index) => ({ value: item[metric], itemStyle: { color: index === 0 ? "#a8422d" : "#627b71" } })),
        itemStyle: { borderRadius: [0, 4, 4, 0] },
        emphasis: { itemStyle: { color: "#a8422d" } },
        label: { show: true, position: "right", color: "#322e28", fontSize: 12, formatter: ({ value }) => displayMetric(value, metric) },
      }],
    };
  }

  function showRanking(root, data, link, source, returnSubject) {
    const { items, metric } = data;
    const boardData = { region: data.region, board: data.board, metric, source };
    const label = metricName(metric, source, data.board);
    const external = Boolean(providers[source].resultLink);
    const saved = new Set(window.RoamCollection.read().map(({ id }) => id));
    const top = items.slice(0, 6);
    const moreItems = items.slice(12);
    const moreOpen = $(".heat-more", root)?.open || (returnSubject &&
      moreItems.some(item => String(subjectFor(item, source)) === returnSubject));
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    const control = focused && [".heat-title-link", ".heat-leader-link", ".heat-entry-source", ".heat-save", ".heat-more > summary"]
      .find(selector => focused.matches(selector));
    const previousTop = control ? focused.getBoundingClientRect().top : undefined;
    root.innerHTML = items.length ? `<div class="heat-grid${external ? " heat-articles" : ""}">
        <div class="heat-reading">
          <div class="heat-columns"><span>名次</span><span>作品</span><span>${label}</span>${external ? "" : "<span></span>"}</div>
          <ol class="heat-list">${rows(items.slice(0, 12), saved, link, 0, boardData)}</ol>
          ${moreItems.length ? `<details class="heat-more"${moreOpen ? " open" : ""}><summary>查看第 13 到第 ${items.length} 名</summary><ol class="heat-list" start="13">${rows(moreItems, saved, link, 12, boardData)}</ol></details>` : ""}
        </div>
        <aside class="heat-side">
          ${leader(top[0], metric, label, source, link)}
          <div class="heat-comparison">
          <h3>前 ${top.length} 名的${label}</h3>
          <div class="heat-chart" role="img" aria-label="${esc(top.map((item, i) => `第 ${i + 1} 名，${item.title}，${label} ${displayMetric(item[metric], metric)}`).join("。"))}" hidden></div>
          <ol class="heat-chart-fallback" aria-label="前 ${top.length} 名${label}">
            ${top.map((item) => `<li><b>${esc(item.title)}</b><span style="--heat-width:${Math.round(100 * item[metric] / (metric === "score" ? 10 : top[0].heat))}%" aria-hidden="true"></span><strong>${displayMetric(item[metric], metric)}</strong></li>`).join("")}
          </ol>
          </div>
        </aside>
      </div>` : `<div class="hub-empty"><h3>${data.board === "rising" ? "这段时间暂无阅读上升的条目" : data.days ? "这段时间还没有上榜作品" : "暂无可展示的作品"}</h3><p>${data.board === "rising" ? "可以打开阅读榜查看条目的总阅读量" : source === "wikimedia" ? "可以换个榜单，或缩短阅读统计范围" : data.days ? "可以换个榜单，或把时间范围调长一些" : "可以切换作品地区或榜单来源"}</p></div>`;
    if (control) {
      const replacement = [...root.querySelectorAll(control)].find(element =>
        element.getAttribute("href") === focused.getAttribute("href") && element.dataset.book === focused.dataset.book);
      const fallback = $(".heat-more > summary", root) || $(".heat-title-link", root) || $(".hub-empty h3", root);
      const focus = replacement || fallback;
      const more = focus?.closest(".heat-more");
      if (more && !focus.matches("summary")) more.open = true;
      if (focus) {
        if (focus.matches("h3")) focus.tabIndex = -1;
        focus.focus({ preventScroll: true });
        if (previousTop >= 0 && previousTop < innerHeight) {
          scrollBy({ top: focus.getBoundingClientRect().top - previousTop, behavior: "instant" });
        }
      }
    }
    art.bindImages(root, ".heat-leader-cover img");
    const target = $(".heat-chart", root);
    let chart, resize, active = true;
    if (target) window.RoamECharts.load().then((library) => {
      if (!active || !target.isConnected) return;
      target.hidden = false;
      chart = library.init(target);
      const font = getComputedStyle(target).fontFamily;
      const paint = () => chart.setOption(chartOptions(top, metric, label, target.clientWidth, font));
      paint();
      const links = root.querySelectorAll(".heat-list .heat-title-link");
      chart.getZr().on("click", ({ offsetY }) => {
        const left = chart.convertToPixel({ xAxisIndex: 0 }, 0);
        if (!chart.containPixel({ gridIndex: 0 }, [left + 1, offsetY])) return;
        const dataIndex = Math.round(chart.convertFromPixel({ yAxisIndex: 0 }, offsetY));
        const title = links[dataIndex];
        title?.focus({ preventScroll: true });
        title?.scrollIntoView({ behavior: A.motion.matches ? "instant" : "smooth", block: "nearest" });
      });
      $(".heat-chart-fallback", root).hidden = true;
      target.dataset.chartEngine = "echarts";
      resize = new ResizeObserver(() => {
        if (!target.clientWidth || (target.clientWidth === chart.getWidth() && target.clientHeight === chart.getHeight())) return;
        chart.resize();
        paint();
      });
      resize.observe(target);
    }).catch(() => { target.hidden = true; });
    return () => { active = false; resize?.disconnect(); chart?.dispose(); };
  }

  function choiceButtons(options, name, active) {
    return Object.entries(options).map(([key, label]) =>
      `<button type="button" data-heat-${name}="${key}" aria-pressed="${key === active}">${label}</button>`,
    ).join("");
  }

  function mount(root, { days, region, board, source, onFilters, onItems, link, returnSubject }) {
    let filters = normalize({ days, region, board, source });
    root.innerHTML = `<section class="heat-board" aria-label="动画热榜">
      <header class="heat-head">
        <div class="heat-options">
          <details class="heat-origin" id="heat-source">
            <summary><span>来源</span><strong id="heat-origin-name"></strong></summary>
            <div class="heat-source-menu">
              <div role="group" aria-labelledby="heat-onsite-title">
                <p id="heat-onsite-title">站内榜</p>
                <div class="heat-source-grid heat-source-choices">${Object.entries(providers).map(([key, provider]) => `<button type="button" data-heat-source="${key}" aria-pressed="${key === filters.source}"><strong>${provider.name}</strong><small>${provider.sample}</small></button>`).join("")}</div>
              </div>
              <details class="heat-originals">
                <summary id="heat-original-title">平台原榜</summary>
                <nav class="heat-source-grid" id="heat-original-links" aria-labelledby="heat-original-title"></nav>
              </details>
            </div>
          </details>
          <div class="heat-regions" role="group" aria-label="作品地区">${choiceButtons(regions, "region", filters.region)}</div>
          <div class="heat-board-types" role="group" aria-label="榜单分类"></div>
        </div>
        <div class="heat-toolbar">
          <div class="heat-meta"><p id="heat-range"></p><p id="heat-status" role="status"></p></div>
          <div class="heat-controls">
            <select id="heat-period" aria-label="榜单时间范围"></select>
            <button id="heat-refresh" type="button">${icon("refresh")} 刷新</button>
            <details><summary>统计口径</summary>
              <div class="heat-method-panel">
                <p id="heat-method"></p>
                <p id="heat-coverage"></p>
                <a id="heat-source-doc" rel="noopener noreferrer" target="_blank" hidden>数据说明 ${icon("external")}</a>
              </div>
            </details>
          </div>
        </div>
      </header><div id="heat-results"></div>
    </section>`;
    const origin = $("#heat-source", root), originSummary = $("summary", origin);
    const period = $("#heat-period", root), refresh = $("#heat-refresh", root);
    const range = $("#heat-range", root), status = $("#heat-status", root), results = $("#heat-results", root);
    const options = $(".heat-options", root), regionOptions = $(".heat-regions", root);
    const boardTypes = $(".heat-board-types", root);
    const sourceButtons = origin.querySelectorAll("[data-heat-source]");
    const outbound = $("#heat-original-links", root), sourceDoc = $("#heat-source-doc", root);
    const remembered = new Map();
    const standardDays = new Map();
    let active = true, pending, timer, releaseChart, current;
    let displayedSource, displayedRegion, displayedPeriods;
    let previousRegion = filters.region === "all" ? "cn" : filters.region;

    function updateFilters() {
      const provider = providers[filters.source];
      if (filters.source !== displayedSource) {
        displayedSource = filters.source;
        $("#heat-origin-name", root).textContent = provider.name;
        originSummary.setAttribute("aria-label", `榜单来源，当前 ${provider.name}`);
        sourceButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.heatSource === displayedSource)));
        sourceDoc.hidden = !provider.docs;
        if (provider.docs) sourceDoc.href = provider.docs;
        else sourceDoc.removeAttribute("href");
        period.setAttribute("aria-label", displayedSource === "wikimedia" ? "条目阅读统计时间范围" : "作品首播或上映时间范围");
        boardTypes.innerHTML = choiceButtons(provider.boards, "board", filters.board);
      }
      if (filters.region !== displayedRegion) {
        displayedRegion = filters.region;
        // The matching Bilibili page comes first while both original charts stay accessible.
        const links = [...originalLinks].sort((a, b) =>
          Number(b[2] === displayedRegion) - Number(a[2] === displayedRegion));
        outbound.innerHTML = links.map(([label, href]) =>
          `<a href="${href}" rel="noopener noreferrer" target="_blank">${label} ${icon("external")}</a>`).join("");
      }
      const periods = periodsFor(filters.source, filters.board);
      const periodKey = periods.join(",");
      if (displayedPeriods !== periodKey) {
        displayedPeriods = periodKey;
        period.innerHTML = periods.map((days) => `<option value="${days}">${periodLabel(days)}</option>`).join("");
        period.hidden = periods.length < 2;
      }
      regionOptions.hidden = filters.region === "all";
      period.value = String(filters.days);
      root.querySelectorAll("[data-heat-region], [data-heat-board]").forEach((button) => {
        const selected = button.dataset.heatRegion === filters.region || button.dataset.heatBoard === filters.board;
        button.setAttribute("aria-pressed", String(selected));
      });
      $("#heat-method", root).textContent = provider.notes[filters.board];
      $("#heat-coverage", root).textContent = filters.board === "archive" ? "取榜单返回的前 12 部动画。" : provider.coverage;
    }

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => { if (document.hidden) schedule(); else load(); }, refreshInterval);
    }

    async function load(force = false) {
      clearTimeout(timer);
      pending?.abort();
      const controller = new AbortController(), selected = filters;
      const provider = providers[selected.source];
      const article = selected.source === "wikimedia", curated = selected.source === "featured", tv = selected.source === "tvmaze";
      pending = controller;
      refresh.disabled = true;
      refresh.classList.toggle("roam-is-updating", force);
      results.setAttribute("aria-busy", "true");
      if (current?.days !== selected.days || current?.region !== selected.region ||
          current?.board !== selected.board || current?.source !== provider.name) {
        current = null;
        releaseChart?.();
        range.textContent = "";
        results.innerHTML = '<div class="hub-loading"><span class="roam-searching" role="status">正在读取榜单…</span></div>';
        onItems([]);
      }
      status.textContent = current ? "正在检查更新…" : "";
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(26000)]);
        const data = await requestRanking(selected, signal, force);
        const metric = curated || selected.board === "score" ? "score" : "heat";
        if (!Array.isArray(data.items) || data.days !== selected.days ||
            data.region !== selected.region || data.board !== selected.board ||
            data.source !== provider.name || data.metric !== metric ||
            data.items.some((item) => !Number.isFinite(item[metric]) || item[metric] <= 0 ||
              (provider.resultLink && !provider.resultLink.test(item.url)) ||
              (selected.board === "rising" && (!Number.isSafeInteger(item.currentViews) ||
                !Number.isSafeInteger(item.previousViews) || item.previousViews < 0 ||
                item.currentViews - item.previousViews !== item.heat)))) throw new Error();
        if (!active || pending !== controller) return;
        if (!current || JSON.stringify(current.items) !== JSON.stringify(data.items)) {
          releaseChart?.();
          releaseChart = showRanking(results, data, link, selected.source, returnSubject);
          returnSubject = "";
          onItems(provider.resultLink ? [] : data.items);
        }
        current = data;
        const includeYear = String(data.start).slice(0, 4) !== String(data.end).slice(0, 4);
        const dateRange = `${day(data.start, includeYear)}至 ${day(data.end, includeYear)}`;
        range.textContent = selected.board === "archive" ? `全部年份与地区 · ${data.items.length} 部`
          : selected.board === "rising" ? `${dateRange} · 对比此前 7 日`
          : article ? `${dateRange} · 精选 ${data.total} 部`
          : tv ? `精选动画剧集 · ${data.items.length} 部有评分`
          : curated ? `${data.days ? dateRange : "全部年份"} · 精选 ${data.total} 部` : `${dateRange}首播或上映`;
        const stamp = new Date(data.fetchedAt);
        const fetched = data.fetchedAt && Number.isFinite(stamp.getTime()) ? time.format(stamp) : "";
        const missing = tv ? (data.incomplete ? `${data.incomplete} 部暂未读到资料` : "") : article
          ? (data.incomplete ? `${data.incomplete} 个条目缺少完整统计` : "")
          : (data.missingRegions?.length ? `暂未读到${data.missingRegions.join("、")}资料` : "");
        status.textContent = [
          fetched ? `${data.stale ? "含缓存" : "更新于"} ${fetched}` : "",
          curated ? "评分来自 Bangumi" : tv ? "TVmaze 社区评分 · CC BY-SA 4.0" : provider.name,
          missing,
        ].filter(Boolean).join(" · ");
      } catch {
        if (!active || pending !== controller) return;
        if (current) status.textContent = `${provider.name}暂时无法刷新，显示上次读取的榜单`;
        else {
          status.textContent = "";
          results.innerHTML = `<div class="hub-empty"><h3>暂时无法读取${provider.name}榜单</h3><p>可以刷新重试，也可以切换来源</p></div>`;
          onItems([]);
        }
      } finally {
        if (active && pending === controller) {
          results.removeAttribute("aria-busy");
          refresh.disabled = false;
          refresh.classList.remove("roam-is-updating");
          pending = null;
          schedule();
        }
      }
    }

    function change(next) {
      if (!singlePeriods[filters.board]) standardDays.set(filters.source, filters.days);
      const days = next.days ?? (singlePeriods[filters.board] ? standardDays.get(next.source || filters.source) : filters.days);
      returnSubject = "";
      filters = normalize({ ...filters, region: previousRegion, ...next, days });
      if (filters.region !== "all") previousRegion = filters.region;
      updateFilters();
      onFilters(filters);
      load();
    }
    options.addEventListener("click", (event) => {
      const button = event.target.closest("[data-heat-region], [data-heat-board]");
      if (!button || button.getAttribute("aria-pressed") === "true") return;
      if (button.dataset.heatRegion) change({ region: button.dataset.heatRegion });
      else change({ board: button.dataset.heatBoard });
    });
    sourceButtons.forEach((button) => {
      button.onclick = () => {
        const nextSource = button.dataset.heatSource;
        origin.open = false;
        originSummary.focus();
        if (nextSource === filters.source) return;
        remembered.set(filters.source, filters);
        const previous = remembered.get(nextSource);
        change({ source: nextSource, days: previous?.days ?? filters.days, board: previous?.board ?? filters.board });
      };
    });
    outbound.addEventListener("click", (event) => {
      if (event.target.closest("a")) origin.open = false;
    });
    origin.addEventListener("toggle", () => {
      if (!origin.open) $(".heat-originals", origin).open = false;
    });
    origin.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !origin.open) return;
      event.stopPropagation();
      origin.open = false;
      originSummary.focus();
    });
    origin.addEventListener("focusout", (event) => {
      if (event.relatedTarget && !origin.contains(event.relatedTarget)) origin.open = false;
    });
    function closeOriginOutside(event) {
      if (origin.open && !origin.contains(event.target) && !event.target.closest(".roam-guide[open]")) origin.open = false;
    }
    document.addEventListener("pointerdown", closeOriginOutside);
    period.onchange = () => change({ days: Number(period.value) });
    refresh.onclick = () => load(true);
    updateFilters();
    return {
      ready: load(),
      dispose() {
        active = false;
        pending?.abort();
        clearTimeout(timer);
        releaseChart?.();
        document.removeEventListener("pointerdown", closeOriginOutside);
      },
    };
  }
  window.RoamHeatRank = { mount, normalize };
})();
