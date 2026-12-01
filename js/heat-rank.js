/* The chart and the readable, saveable list share one public ranking snapshot. */
(() => {
  "use strict";
  const A = window.Roam;
  const { $, esc, icon } = A;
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
  const articlePosters = {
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

  function compareReadingWeeks(last, fortnight, region) {
    const duration = 86400000;
    const end = Date.parse(last.end + "T00:00:00Z");
    const valid = (snapshot, days) => snapshot.source === providers.wikimedia.name && snapshot.region === region &&
      snapshot.board === "heat" && snapshot.metric === "heat" && snapshot.days === days &&
      Array.isArray(snapshot.items) && snapshot.items.every(({ id, heat, url }) => Number.isSafeInteger(id) && id > 0 &&
        Number.isSafeInteger(heat) && heat > 0 && providers.wikimedia.resultLink.test(url));
    if (!valid(last, 7) || !valid(fortnight, 14) || !Number.isFinite(end) || last.end !== fortnight.end ||
        !last.fetchedAt || last.fetchedAt !== fortnight.fetchedAt ||
        Date.parse(last.start + "T00:00:00Z") !== end - 6 * duration ||
        Date.parse(fortnight.start + "T00:00:00Z") !== end - 13 * duration) throw new Error();
    const totals = new Map(fortnight.items.map((item) => [item.id, item.heat]));
    const items = [];
    for (const item of last.items) {
      const total = totals.get(item.id);
      if (total === undefined) continue;
      const previousViews = total - item.heat;
      if (previousViews < 0) throw new Error();
      const increase = item.heat - previousViews;
      if (increase > 0) items.push({ ...item, currentViews: item.heat, previousViews, heat: increase });
    }
    items.sort((a, b) => b.heat - a.heat || b.currentViews - a.currentViews || a.id - b.id);
    return { ...last, board: "rising", items, incomplete: fortnight.incomplete, stale: last.stale || fortnight.stale };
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
    if (filters.board === "rising") {
      const query = { mode: "heat", ...filters, board: "heat" };
      const [last, fortnight] = await Promise.all([read(query), read({ ...query, days: 14 })]);
      return compareReadingWeeks(last, fortnight, filters.region);
    }
    return read({ mode: "heat", ...filters });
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
      const href = external ? item.url : link(item.id);
      const target = external ? 'target="_blank" rel="noopener noreferrer"' : "";
      const poster = source === "tvmaze" ? "" : window.RoamFeaturedPosters?.get(article ? articlePosters[item.title] : item.id);
      return `<li class="heat-row" style="--rank-delay:${Math.min(index, 7) * 22}ms">
        <span class="heat-rank-number" aria-label="第 ${rank} 名">${rank}</span>
        <div class="heat-entry">
          ${poster ? `<img alt="" width="38" height="54" loading="lazy" decoding="async" src="${esc(poster)}">` : ""}
          <div class="heat-name"><a href="${esc(href)}" ${target}>${esc(item.title)}${external ? " " + icon("external") : ""}</a>${details.length ? `<span>${esc(details.join(" · "))}</span>` : ""}</div>
        </div>
        <span class="heat-value" aria-label="${metricName(metric, source, board)} ${value}${voters ? "，" + voters : ""}">${value}${voters ? `<small>${voters}</small>` : ""}</span>
        ${external ? "" : `<button type="button" class="heat-save hub-book" data-book="${item.id}" aria-label="${on ? "从片单移除" : "收藏"}${esc(item.title)}" aria-pressed="${on}">${icon("heart", on)}</button>`}
      </li>`;
    }).join("");
  }

  function chartOptions(top, metric, label) {
    return {
      animation: !A.motion.matches,
      animationDuration: 460,
      animationEasing: "cubicOut",
      grid: { left: 26, right: 55, top: 8, bottom: 22 },
      xAxis: { type: "value", max: metric === "score" ? 10 : undefined, axisLabel: { color: "#625c55", fontSize: 11, hideOverlap: true }, splitLine: { lineStyle: { color: "#ded6c9" } } },
      yAxis: { type: "category", data: top.map((_, index) => String(index + 1)), inverse: true, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: "#625c55", fontSize: 13 } },
      tooltip: {
        trigger: "item", renderMode: "richText", confine: true,
        formatter: ({ dataIndex }) => `${top[dataIndex].title}\n${label} ${displayMetric(top[dataIndex][metric], metric)}`,
      },
      series: [{
        type: "bar", barMaxWidth: 17,
        data: top.map((item, index) => ({ value: item[metric], itemStyle: { color: index === 0 ? "#a8422d" : "#627b71" } })),
        itemStyle: { borderRadius: [0, 4, 4, 0] },
        label: { show: true, position: "right", color: "#322e28", fontSize: 12, formatter: ({ value }) => displayMetric(value, metric) },
      }],
    };
  }

  function showRanking(root, data, link, source) {
    const { items, metric } = data;
    const boardData = { region: data.region, board: data.board, metric, source };
    const label = metricName(metric, source, data.board);
    const external = Boolean(providers[source].resultLink);
    const saved = new Set(window.RoamCollection.read().map(({ id }) => id));
    const top = items.slice(0, 6);
    root.innerHTML = items.length ? `<div class="heat-grid${external ? " heat-articles" : ""}">
        <div class="heat-reading">
          <div class="heat-columns"><span>名次</span><span>作品</span><span>${label}</span>${external ? "" : "<span></span>"}</div>
          <ol class="heat-list">${rows(items.slice(0, 12), saved, link, 0, boardData)}</ol>
          ${items.length > 12 ? `<details class="heat-more"><summary>查看第 13 到第 ${items.length} 名</summary><ol class="heat-list" start="13">${rows(items.slice(12), saved, link, 12, boardData)}</ol></details>` : ""}
        </div>
        <aside class="heat-side">
          <h3>前 ${top.length} 名 · ${label}对比</h3>
          <div class="heat-chart" role="img" aria-label="${esc(top.map((item, i) => `第 ${i + 1} 名，${item.title}，${label} ${displayMetric(item[metric], metric)}`).join("。"))}" hidden></div>
          <ol class="heat-chart-fallback" aria-label="前 ${top.length} 名${label}">
            ${top.map((item, index) => `<li><b>${index + 1}</b><span style="--heat-width:${Math.round(100 * item[metric] / (metric === "score" ? 10 : top[0].heat))}%" aria-hidden="true"></span><strong>${displayMetric(item[metric], metric)}</strong></li>`).join("")}
          </ol>
        </aside>
      </div>` : `<div class="hub-empty"><h3>${data.board === "rising" ? "这段时间暂无阅读上升的条目" : data.days ? "这段时间还没有上榜作品" : "暂无可展示的作品"}</h3><p>${data.board === "rising" ? "可以打开阅读榜查看条目的总阅读量" : source === "wikimedia" ? "可以换个榜单，或缩短阅读统计范围" : data.days ? "可以换个榜单，或把时间范围调长一些" : "可以切换作品地区或榜单来源"}</p></div>`;
    root.querySelectorAll(".heat-entry img").forEach((poster) => {
      poster.addEventListener("error", () => poster.remove(), { once: true });
    });
    const target = $(".heat-chart", root);
    let chart, resize, active = true;
    if (target) window.RoamECharts.load().then((library) => {
      if (!active || !target.isConnected) return;
      target.hidden = false;
      chart = library.init(target);
      chart.setOption(chartOptions(top, metric, label));
      const links = root.querySelectorAll(".heat-list .heat-name a");
      chart.on("click", ({ dataIndex }) => {
        const title = links[dataIndex];
        title?.focus({ preventScroll: true });
        title?.scrollIntoView({ behavior: A.motion.matches ? "instant" : "smooth", block: "nearest" });
      });
      $(".heat-chart-fallback", root).hidden = true;
      target.dataset.chartEngine = "echarts";
      resize = new ResizeObserver(() => chart.resize());
      resize.observe(target);
    }).catch(() => { target.hidden = true; });
    return () => { active = false; resize?.disconnect(); chart?.dispose(); };
  }

  function choiceButtons(options, name, active) {
    return Object.entries(options).map(([key, label]) =>
      `<button type="button" data-heat-${name}="${key}" aria-pressed="${key === active}">${label}</button>`,
    ).join("");
  }

  function mount(root, { days, region, board, source, onFilters, onItems, link }) {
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
        results.innerHTML = '<div class="hub-loading" role="status">正在读取榜单…</div>';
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
              (provider.resultLink && !provider.resultLink.test(item.url)))) throw new Error();
        if (!active || pending !== controller) return;
        if (!current || JSON.stringify(current.items) !== JSON.stringify(data.items)) {
          releaseChart?.();
          releaseChart = showRanking(results, data, link, selected.source);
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
      if (origin.open && !origin.contains(event.target)) origin.open = false;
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
