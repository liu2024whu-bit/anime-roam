/* 作品资料按已选公开条目编号读取。编辑者的文字和私人条目不参与查询。 */
(() => {
  "use strict";
  const { esc, icon } = window.Roam;
  const exactFilm = "160209";
  const filmSite = "https://www.kiminona.com/";
  const studio = "https://www.cwfilms.jp/products/article/kiminona.html";
  const reissue = "https://gkids.com/2026/07/29/tickets-on-sale-and-trailer-released-for-your-name/";
  const editorial = {
    [exactFilm]: {
      lead: "彗星来临前，住在山间小镇的三叶与身在东京的泷，频频在梦中交换生活。两人靠手机里留下的记录慢慢熟悉彼此，直到某一天，那场梦忽然中断。",
      facts: [
        { name: "日本公映", value: "2016 年 8 月 26 日" },
        { name: "导演", value: "新海诚" },
        { name: "片长", value: "约 107 分钟" },
        { name: "动画制作", value: "CoMix Wave Films" },
      ],
      site: studio,
      portraits: {
        "37241": { name: "立花泷", voice: "神木隆之介", bio: "住在东京的高中生，对建筑和绘画有兴趣。" },
        "37242": { name: "宫水三叶", voice: "上白石萌音", bio: "和外婆、妹妹住在山间小镇，向往东京的日常。" },
        "42332": { name: "奥寺美纪", voice: "长泽雅美", bio: "泷打工的意大利餐厅里的前辈。" },
        "42333": { name: "宫水一叶", voice: "市原悦子", bio: "三叶和四叶的外婆，带她们学习神社的传统。" },
      },
      media: [
        { title: "东宝正式预告", image: "https://i.ytimg.com/vi/k4xGqY5IDBE/maxresdefault.jpg", href: "https://www.youtube.com/watch?v=k4xGqY5IDBE", source: "东宝 MOVIE", evidence: filmSite },
        { title: "十周年 4K 重映预告", href: reissue, source: "北美发行方 GKIDS" },
        { title: "制作方剧照与幕后资料", href: studio, source: "CoMix Wave Films" },
      ],
      events: [
        { title: "川崎年末音响放映季", place: "日本川崎 · CINECITTA", date: "2026.12.25–2027.01.03", end: "2027-01-03",
          summary: "影片列入首批片单，日期为影展举办区间。查订票前请看影院发布的放映场次。", href: "https://cinecitta.co.jp/event/551", source: "CINECITTA 影院" },
        { title: "飞驒市十周年纪念书签", place: "日本飞驒 · 市图书馆与古川观光案内所", date: "2026.08.26 起", summary: "飞驒市推出四款取景地纪念书签，发完即止。出发前可向场馆确认。",
          href: "https://www.city.hida.gifu.jp/soshiki/15/86505.html", source: "飞驒市政府" },
      ],
      news: [
        { title: "北美十周年 4K 重映", date: "2026.07.29", summary: "北美发行方公布全新 4K 修复预告，首轮自 8 月 14 日起。", href: reissue, source: "GKIDS" },
        { title: "电影创作档案", summary: "原作、主创、配音与制作方发布的电影剧照。", href: studio, source: "CoMix Wave Films" },
      ],
    },
  };
  const acceptedFacts = {
    "导演": "导演", "片长": "片长", "动画制作": "动画制作", "原作": "原作", "话数": "集数",
    "上映年度": "首映", "放送开始": "首播",
  };
  const controls = { cast: "主要人物", series: "关联版本", media: "官方影像", events: "放映与活动", news: "作品情报" };
  const formats = new Map([["TV", "电视动画"], ["WEB", "网络动画"], ["MOVIE", "动画电影"], ["剧场版", "动画电影"]]);
  const stages = ["detail", "cast", "series"];
  const stageNames = { detail: "作品档案", cast: "人物表", series: "关联版本" };
  const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const numericId = (value) => /^[1-9]\d{0,8}$/.test(String(value ?? "")) ? String(value) : "";
  const known = (id) => Object.hasOwn(editorial, id) ? editorial[id] : null;
  const portraitOrder = { "主角": 0, "配角": 1, "客串": 2 };

  function subjectId(profile) {
    if (profile?.type !== "work") return "";
    const selected = numericId(profile.subjectId || profile.id);
    if (selected) return selected;
    try {
      const url = new URL(profile.origin);
      const route = /^\/subject\/([1-9]\d{0,8})\/?$/.exec(url.pathname);
      return ["bgm.tv", "bangumi.tv", "chii.in"].includes(url.hostname) && route ? route[1] : "";
    } catch {
      return "";
    }
  }

  function imageURL(value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && url.hostname === "lain.bgm.tv" && !url.username && !url.password && !url.port &&
        /^\/(?:r\/\d{1,4}\/)?pic\/(?:cover|crt)\/(?:[a-z0-9_-]+\/)+[a-z0-9_!-]+\.(?:jpe?g|png|webp|gif)$/i.test(url.pathname))
        return url.origin + url.pathname;
    } catch {}
    return "";
  }

  function clean(row, expected) {
    if (!row || !expected || numericId(row.id) !== expected) return null;
    const type = text(row.format, 20);
    const score = typeof row.score === "number" && row.score > 0 && row.score <= 10 ? row.score : null;
    return {
      id: expected,
      title: text(row.title, 165),
      original: text(row.original, 180),
      date: /^\d{4}(?:-\d\d-\d\d)?$/.test(row.date || "") ? row.date : "",
      format: formats.get(type) || type,
      score,
      cover: imageURL(row.cover || row.image),
      summary: text(row.summary, 1400).replace(/\r\n/g, "\n"),
      facts: (Array.isArray(row.facts) ? row.facts : []).filter((fact) => Object.hasOwn(acceptedFacts, fact?.name) && text(fact.value, 90))
        .slice(0, 6).map((fact) => ({ name: fact.name, value: text(fact.value, 90) })),
      cast: (Array.isArray(row.cast) ? row.cast : [])
        .filter((person) => numericId(person?.id) && text(person.name, 80) && Object.hasOwn(portraitOrder, person.role))
        .sort((a, b) => portraitOrder[a.role] - portraitOrder[b.role]).slice(0, 8)
        .map((person) => ({ id: numericId(person.id), name: text(person.name, 80), role: person.role, image: imageURL(person.image) })),
      series: (Array.isArray(row.series) ? row.series : []).filter((work) => numericId(work?.id) && numericId(work.id) !== expected && text(work.title, 140))
        .slice(0, 8).map((work) => ({ id: numericId(work.id), title: text(work.title, 140), format: text(work.format, 20),
          year: /^\d{4}/.exec(work.date || work.year || "")?.[0] || "", relation: text(work.relation, 30) })),
      checked: stages.filter((key) => Array.isArray(row.checked) && row.checked.includes(key)),
      hidden: ["summary", "cover", ...Object.keys(controls)].filter((key) => Array.isArray(row.hidden) && row.hidden.includes(key)),
    };
  }

  function view(row, id) {
    const reference = known(id), data = row || { id, cast: [], series: [], facts: [], checked: [], hidden: [] };
    const allowed = (key) => !data.hidden.includes(key);
    return {
      ...data,
      summary: allowed("summary") ? data.summary || "" : "",
      lead: allowed("summary") ? reference?.lead || "" : "",
      facts: reference?.facts || data.facts.map((fact) => ({ ...fact, name: acceptedFacts[fact.name] })),
      site: reference?.site || "",
      cast: allowed("cast") ? data.cast.map((person) => ({
        ...person, ...(reference?.portraits[person.id] || {}),
      })) : [],
      series: allowed("series") ? data.series : [],
      media: allowed("media") ? reference?.media || [] : [],
      events: allowed("events") ? reference?.events || [] : [],
      news: allowed("news") ? reference?.news || [] : [],
    };
  }

  function leadText(value) {
    const source = text(value, 1200).replace(/\s+/gu, " ");
    if (source.length <= 104) return source;
    const sample = source.slice(0, 122);
    const ends = [...sample.matchAll(/[。！？!?]/gu)].map((match) => match.index + 1);
    const end = ends.find((length) => length >= 60);
    if (end) return source.slice(0, end);
    const pause = Math.max(sample.lastIndexOf("，"), sample.lastIndexOf("、"), sample.lastIndexOf(" "));
    return (pause > 58 ? sample.slice(0, pause) : sample).trimEnd() + "…";
  }

  async function request(url, signal) {
    const result = await fetch(url, { signal });
    if (!result.ok) throw new Error("资料暂未读到");
    return result.json();
  }

  async function load(id, signal, progress = () => {}, previous = null) {
    id = numericId(id);
    if (!id || signal.aborted) return null;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 6800);
    const base = "/api/subject/" + id;
    const checked = new Set(previous?.checked || []);
    const pieces = {};
    const paths = { detail: "", cast: "/characters", series: "/series" };
    try {
      await Promise.all(stages.map(async (key) => {
        let received = false;
        try {
          const row = await request(base + paths[key], controller.signal);
          if (key === "detail" && numericId(row.item?.id) === id) {
            pieces.detail = row.item;
            checked.add(key);
            received = true;
          }
          if (key === "cast" && Array.isArray(row.characters)) {
            pieces.cast = row.characters;
            checked.add(key);
            received = true;
          }
          if (key === "series" && numericId(row.currentId) === id && Array.isArray(row.items)) {
            pieces.series = row.items;
            if (!row.partial && !row.refreshing && !row.continuing) checked.add(key);
            received = true;
          }
        } catch {
          /* Preserve existing sections when an upstream lookup is unavailable. */
        } finally {
          if (!signal.aborted) progress(stageNames[key], received);
        }
      }));
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
    if (signal.aborted || (!pieces.detail && !previous?.checked.includes("detail") && !known(id))) return null;
    const series = pieces.series?.filter((work) => numericId(work?.id) !== id);
    return clean({
      ...previous,
      ...pieces.detail,
      id, cast: pieces.cast || previous?.cast,
      series: checked.has("series") ? series || previous?.series : [...(series || []), ...(previous?.series || [])].filter((work, index, rows) => rows.findIndex((item) => item.id === work.id) === index),
      checked: [...checked],
    }, id);
  }

  function available(data, id) {
    const current = view(data, id);
    return Object.entries(controls).filter(([key]) => current[key].length);
  }

  function external(href, label) {
    return href ? '<a class="topics-text-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' +
      esc(label) + ' ' + icon("external") + '</a>' : "";
  }
  function online(title) {
    return title ? "#/library?" + new URLSearchParams({ scope: "online", q: title }) : "";
  }
  function originLabel(profile, fallback) {
    if (profile?.type !== "work" || !profile.id) return fallback;
    const schedule = window.RoamCollection.scheduleURL(profile.id);
    if (!schedule) return fallback;
    return profile.origin === schedule ? "查看排期" : "前往播放平台";
  }
  function story(data, profile) {
    const summary = data?.hidden.includes("summary") ? "" : data?.summary || profile?.summary || data?.lead;
    const facts = data?.facts || [];
    const hasDate = facts.some((row) => /首映|首播|公映/.test(row.name));
    const items = [...(data?.date && !hasDate ? [{ name: "发行日期", value: data.date }] : []), ...facts];
    const subject = data?.id ? "https://bgm.tv/subject/" + data.id : profile?.origin;
    const news = online(data?.title);
    const publicTitle = window.RoamMapState.safeQuery(data?.title);
    const map = publicTitle ? "#/map?" + new URLSearchParams({ city: "all", q: publicTitle }) : "";
    return `<div class="topics-film-archive">
      ${items.length || data?.score ? `<dl class="topics-film-facts">
        ${items.map((item) => `<div><dt>${esc(item.name)}</dt><dd>${esc(item.value)}</dd></div>`).join("")}
        ${data?.score ? `<div><dt>Bangumi 评分</dt><dd>${esc(data.score)}<span> / 10</span></dd></div>` : ""}
      </dl>` : ""}
      ${summary ? `<details class="topics-film-full"${summary.length <= 180 ? " open" : ""}><summary>作品简介</summary><p>${esc(summary)}</p></details>` : ""}
      <div class="topics-module-actions">
        ${external(data?.site, "制作方档案")}
        ${external(subject, originLabel(profile, "作品资料出处"))}
        ${news ? `<a class="topics-text-link" data-topic-source href="${esc(news)}">搜索作品情报 ${icon("right")}</a>` : ""}
        ${map ? `<a class="topics-text-link" data-topic-source href="${esc(map)}">查找放映与活动 ${icon("map")}</a>` : ""}
      </div>
    </div>`;
  }
  function cast(data, work) {
    const remote = Boolean(data?.cast.length);
    const people = remote ? data.cast : window.RoamCharacterTopics.castFor(work).map(row =>
      ({ id: row.id, name: row.name, image: row.cover, role: row.subtitle, bio: row.description }));
    return `<ul class="topics-film-cast">${people.map((person) => {
      const href = remote ? "#/discover?" + new URLSearchParams({ mode: "characters", character: person.id })
        : "#/work/" + work + "?" + new URLSearchParams({ panel: "cast", person: person.id });
      return `<li><a class="topics-film-person" data-topic-source href="${esc(href)}">
        ${person.image ? `<span class="topics-film-portrait"><img data-topic-media-img src="${esc(person.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>` : ""}
        <div class="topics-film-person-copy"><h4>${esc(person.name)}</h4><p>${esc(person.voice ? "配音 · " + person.voice : person.role)}</p>
          ${person.bio ? `<p class="topics-film-person-note">${esc(person.bio)}</p>` : ""}</div>${icon("right")}</a></li>`;
    }).join("")}</ul>
    ${remote ? external("https://bgm.tv/subject/" + data.id + "/characters", "人物资料出处") : ""}`;
  }
  function series(data) {
    return `<ul class="topics-film-versions">${data.series.map((work) => `<li>
      <a class="topics-text-link" data-topic-source href="#/subject/${work.id}">${esc(work.title)} ${icon("right")}</a>
      <span>${esc([work.year, work.format, work.relation].filter(Boolean).join(" · "))}</span>
      </li>`).join("")}</ul>`;
  }
  function media(data) {
    const [first, ...rest] = data.media;
    if (!first) return "";
    return `<div class="topics-film-media">
      <a class="topics-film-feature" href="${esc(first.href)}" target="_blank" rel="noopener noreferrer">
        ${first.image ? `<img data-topic-media-img src="${esc(first.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}
        <span><strong>${esc(first.title)} ${icon("external")}</strong><span>${esc(first.source)}</span></span>
      </a>
      <div class="topics-film-media-links">${rest.map((item) => external(item.href, item.title)).join("")}
        ${external(first.evidence, "影像出处")}</div>
    </div>`;
  }
  function list(items) {
    return `<ol class="topics-film-timeline">${items.map((item) => `<li>
      ${item.date ? `<span class="topics-film-time">${esc(item.date)}${item.end && item.end < window.Roam.today() ? " · 已结束" : ""}</span>` : ""}
      <div><h4>${esc(item.title)}</h4>${item.place ? `<p class="topics-film-place">${esc(item.place)}</p>` : ""}
        <p>${esc(item.summary)}</p>${external(item.href, item.source)}</div>
    </li>`).join("")}</ol>`;
  }
  function news(data) {
    const href = online(data.title);
    return list(data.news) + (href ? `<a class="topics-text-link" data-topic-source href="${esc(href)}">在情报站继续找 ${icon("right")}</a>` : "");
  }

  window.RoamTopicMaterials = { subjectId, clean, view, load, available, leadText, imageURL, originLabel, story, cast, series, media, list, news };
})();
