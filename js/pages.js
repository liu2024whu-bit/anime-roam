/* 固定页面模板；动态栏目由各自模块负责。 */
(() => {
  const A = window.Roam;
  const { D, esc, icon } = A;
  function workTemplate(work) {
    const scenes = [...new Set([work.image, ...work.gallery])],
      chapters = D.chapters[work.id] || [];
    return `<div class="work-detail" style="--accent:${work.color}">
      <section class="wrap detail-stories">
        ${work.sections.map(([title, text]) => `<article><h2>${esc(title)}</h2><p>${esc(text)}</p></article>`).join("")}
        <div class="chapter-section"><h2>剧情回顾</h2>
          <div class="chapter-tabs">${chapters.map(([name], index) => `<button type="button" data-chapter="${index}" aria-pressed="${index === 0}">${esc(name)}</button>`).join("")}</div>
          <p id="chapter-copy" aria-live="polite"></p>
        </div>
      </section>
      <section class="wrap cast-section section-pad"></section>
      <section class="wrap section-pad hub-gallery" data-work-gallery>
        <div class="section-heading"><h2>剧照</h2><a class="text-link" href="${esc(work.source)}" target="_blank" rel="noopener noreferrer">图片来源 ↗</a></div>
        <div class="scene-grid${scenes.length === 1 ? " single" : ""}">${scenes.map((image, index) => `<figure><img src="assets/media/${esc(image)}" alt="${esc(work.title)}官方场景图${index + 1}" loading="lazy"><figcaption>${esc(work.title)} / 官方视觉资料 ${String(index + 1).padStart(2, "0")}</figcaption></figure>`).join("")}</div>
      </section>
      <section class="wrap hub-work-panel" data-work-events>
        <div class="section-heading"><h2>相关活动</h2><a class="text-link" href="#/map?work=${esc(work.id)}">在地图中查看</a></div>
        <div class="related-event-grid"></div>
      </section>
      <section class="wrap hub-work-panel" data-work-news>
        <div class="section-heading work-news-heading"><h2 data-title-art="work-news">作品动态</h2><a class="text-link" href="#/library?work=${esc(work.id)}">更多消息</a></div>
        <div id="work-news" class="news-list" role="status">正在加载作品动态…</div>
      </section>
    </div>`;
  }

  function aboutTemplate(showSources = false) {
    const email = "1597509079@qq.com";
    const project = "https://liu2024whu-bit.github.io/smallgame/";
    return `<article class="about-page wrap">
      <header class="about-cover">
        <div class="about-intro">
          <h1 class="editorial-title" data-title-art="about">关于<span class="title-accent">次元漫游</span></h1>
          <p>做 WebGIS 课程项目时，我们发现漫展、快闪和放映的消息常常散在各处。于是有了次元漫游。日期、场馆和原公告放在一起，想去的时候，打开地图就能查到。</p>
          <div class="about-actions">
            <a class="about-primary" href="#/map">打开活动地图 ${icon("right")}</a>
            ${showSources ? "" : `<a class="about-text-link" href="#/about?panel=sources">查看资料来源 ${icon("right")}</a>`}
          </div>
        </div>
        <figure class="about-cover-art">
          <img src="assets/media/hei-keyvisual-cover.webp" alt="《罗小黑战记》官方插画" fetchpriority="high" decoding="async">
          <figcaption><a href="#/work/hei?panel=gallery">罗小黑战记 ${icon("right")}</a></figcaption>
        </figure>
      </header>

      <section class="about-project" aria-labelledby="about-project-title">
        <a class="about-project-image" href="${project}" target="_blank" rel="noopener noreferrer" aria-label="打开第20圈以前">
          <img src="assets/media/little-room-project.jpg" alt="第20圈以前的小屋插画，阳光落在门口的小猫身上" width="500" height="500" loading="lazy">
        </a>
        <div class="about-project-copy">
          <p class="about-project-kicker">另一个作品</p>
          <h2 id="about-project-title">第20圈以前</h2>
          <p>一间可以慢慢解开的手绘小屋</p>
          <a class="about-text-link about-project-link" href="${project}" target="_blank" rel="noopener noreferrer">
            <span>走进小屋 ${icon("external")}</span>
            <span class="about-project-url">${project}</span>
          </a>
        </div>
      </section>

      <div class="about-notes">
        <section aria-labelledby="about-contact-title">
          <h2 id="about-contact-title">联系与反馈</h2>
          <p>欢迎推荐你所在城市的漫展、快闪和放映。活动有变动，或者网页哪里不好用，也可以给我们来信。</p>
          <a class="about-text-link about-email" href="mailto:${email}">${email} ${icon("external")}</a>
        </section>
        <section aria-labelledby="about-thanks-title">
          <h2 id="about-thanks-title">致谢</h2>
          <p>感谢老师在课程中的指导，也谢谢学长学姐分享往届作品。感谢为这些动画、数据和开源素材付出心力的人。</p>
        </section>
      </div>

      ${showSources ? `<details class="about-archive about-sources" id="about-sources" open>
        <summary>资料与素材来源 ${icon("right")}</summary>
        ${sourceDetails()}
      </details>` : ""}
      <details class="about-archive">
        <summary>站点档案 ${icon("right")}</summary>
        <div class="about-archive-links">
          <a href="insights/#tools">漫游助手 ${icon("right")}</a>
        </div>
      </details>
    </article>`;
  }

  function sourceDetails() {
    return `<div class="source-columns">
        <article><h2>作品、人物与榜单</h2>
          ${D.works.map((work) => `<a href="${work.source}" target="_blank" rel="noopener noreferrer">${work.title} · 官方资料 ↗</a>`).join("")}
          <a href="https://naruto-official.com/en/news/01_1903" target="_blank" rel="noopener noreferrer">卡卡西人物回顾 ↗</a>
          <a href="https://naruto-official.com/en/news/01_1706" target="_blank" rel="noopener noreferrer">带土人物回顾 ↗</a>
          <a href="https://bangumi.github.io/api/" target="_blank" rel="noopener noreferrer">Bangumi · 作品与角色资料</a>
          <a href="https://www.mediawiki.org/wiki/Extension:PageViewInfo#API" target="_blank" rel="noopener noreferrer">中文维基百科 · 阅读榜数据</a>
          <a href="https://www.tvmaze.com/api" target="_blank" rel="noopener noreferrer">TVmaze · 剧集资料与评分</a>
          <p>角色生日的出处可以在日历里查看。</p>
        </article>
        <article><h2>资讯与活动</h2>
          <details class="about-notice-sources">
            <summary data-source-heading>公告来源与状态</summary>
            <p data-source-status role="status"></p>
            <button class="about-source-retry" data-source-retry type="button" hidden>重新读取状态</button>
            <ul data-source-list></ul>
            <a href="#/library?scope=local">到情报站更新公告 ${icon("right")}</a>
          </details>
          <a href="https://news.google.com/" target="_blank" rel="noopener noreferrer">Google 新闻 · 在线搜索</a>
          <a href="https://show.bilibili.com/platform/home.html" target="_blank" rel="noopener noreferrer">哔哩哔哩会员购 · 公开票务信息</a>
          <p>票务活动按城市更新。场次和地址以主办方公告为准。</p>
        </article>
        <article><h2>原创游戏与开源素材</h2>
          <a href="https://pixel-boy.itch.io/ninja-adventure-asset-pack" target="_blank" rel="noopener noreferrer">Ninja Adventure · Pixel-Boy &amp; AAA ↗</a>
          <p>早期像素素材来自 CC0 素材包。四款游戏的玩法由本站编写，部分贴图、图标和场景借助生成式工具制作。</p>
          <p>正文采用 Noto Sans SC，标题采用霞鹜文楷，部分数字使用 Anton。字体遵循 SIL OFL。</p>
          <a href="https://github.com/lxgw/LxgwWenKai" target="_blank" rel="noopener noreferrer">霞鹜文楷 · 上游项目 ${icon("external")}</a>
          <a href="assets/fonts/OFL.txt" target="_blank" rel="noopener noreferrer">字体许可全文 ${icon("external")}</a>
          <p>活动地图使用百度地图 JavaScript API。</p>
        </article>
      </div>`;
  }

  function mountAbout(root, showSources) {
    root.innerHTML = aboutTemplate(showSources);
    const details = root.querySelector("#about-sources");
    if (!details) return;
    const notices = details.querySelector(".about-notice-sources");
    const heading = notices.querySelector("[data-source-heading]");
    const status = notices.querySelector("[data-source-status]");
    const retry = notices.querySelector("[data-source-retry]");
    const list = notices.querySelector("[data-source-list]");
    const controller = new AbortController();
    const { signal } = controller;
    const labels = { ok: "已读取", cached: "使用缓存", unavailable: "暂未连上", pending: "等待检查" };
    const displayTime = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
    let loading = false;
    async function loadSources() {
      if (!details.open || !notices.open || loading || signal.aborted) return;
      loading = true;
      retry.setAttribute("aria-disabled", "true");
      status.textContent = "正在读取来源状态…";
      try {
        const response = await fetch("/api/feed?view=sources", { signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const snapshot = await response.json();
        if (!Array.isArray(snapshot.sources)) throw new Error();
        if (signal.aborted) return;
        const sources = snapshot.sources.filter((source) => typeof source?.name === "string" && source.name.trim());
        heading.textContent = `公告来源与状态（${sources.length}）`;
        const checked = sources.filter(({ ok }) => ok).length;
        status.textContent = snapshot.refreshing ? "正在检查公告来源，以下是上次读取的状态。"
          : checked ? `最近一轮成功读取 ${checked} 个来源，共 ${sources.length} 个。`
            : snapshot.status === "cached" ? "本轮未能更新公告，保留了上次收录的资料。"
              : snapshot.status === "unavailable" ? "本轮未能读取公告。" : "还没有完成第一轮检查。";
        list.innerHTML = sources.map((source) => {
          const updated = Date.parse(source.updatedAt);
          const label = labels[source.status] || "等待检查";
          const url = A.safeURL(source.url);
          const name = esc(source.name);
          const link = url === "#/sources" ? `<span>${name}</span>`
            : `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${name} ${icon("external")}</a>`;
          return `<li>${link}
            <small>${label}${Number.isFinite(updated) ? " · 最近读取 " + displayTime.format(updated) : ""}</small></li>`;
        }).join("");
        if (document.activeElement === retry && details.open && notices.open) heading.focus({ preventScroll: true });
        retry.hidden = true;
      } catch {
        if (!signal.aborted) {
          status.textContent = list.childElementCount ? "暂未取得新状态，以下为上次读取的信息。" : "暂时无法读取公告来源状态。";
          retry.hidden = false;
        }
      } finally {
        retry.removeAttribute("aria-disabled");
        loading = false;
      }
    }
    details.addEventListener("toggle", loadSources, { signal });
    notices.addEventListener("toggle", loadSources, { signal });
    retry.addEventListener("click", loadSources, { signal });
    return () => controller.abort();
  }

  window.RoamPages = { workTemplate, mountAbout };
})();
