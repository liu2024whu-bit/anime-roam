/* 固定页面模板；动态栏目由各自模块负责。 */
(() => {
  const A = window.Roam;
  const { D, esc, icon } = A;
  function workTemplate(work) {
    const chapters = D.chapters[work.id] || [];
    return `<div class="work-detail" style="--accent:${work.color}">
      <section class="wrap detail-stories">
        ${work.sections.map(([title, text]) => `<article><h2>${esc(title)}</h2><p>${esc(text)}</p></article>`).join("")}
        <div class="chapter-section"><h2>剧情回顾</h2>
          <div class="chapter-tabs">${chapters.map(([name], index) => `<button type="button" data-chapter="${index}" aria-pressed="${index === 0}">${esc(name)}</button>`).join("")}</div>
          <p id="chapter-copy" aria-live="polite"></p>
        </div>
      </section>
      <section class="wrap cast-section section-pad"></section>
      <section class="wrap section-pad hub-gallery" data-work-gallery></section>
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

  function aboutTemplate() {
    const project = "https://liu2024whu-bit.github.io/smallgame/";
    const address = document.querySelector('meta[name="roam-contact"]')?.content.trim() || "";
    const contact = /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(address) ? `
      <address class="about-contact">
        <h2>联系作者</h2>
        <a href="mailto:${esc(address)}">${esc(address)}</a>
        <button type="button" data-copy-email>复制邮箱</button>
      </address>` : "";
    return `<article class="about-page wrap">
      <header class="about-heading">
        <h1 class="editorial-title" data-title-art="about">关于<span class="title-accent">次元漫游</span></h1>
        <a class="about-repository" href="https://github.com/liu2024whu-bit/anime-roam" target="_blank" rel="noopener noreferrer">
          GitHub 开源仓库 ${icon("external")}
        </a>
      </header>
      <section class="about-project" aria-labelledby="about-project-title">
        <div class="about-project-copy">
          <p class="about-project-kicker">另一个作品</p>
          <h2 id="about-project-title">第20圈以前</h2>
          <p>一间可以慢慢解开的手绘小屋</p>
          <a class="about-project-link" href="${project}" target="_blank" rel="noopener noreferrer">
            <span>走进小屋 ${icon("external")}</span>
            <span class="about-project-url">${project}</span>
          </a>
        </div>
        <figure class="about-project-image">
          <img src="assets/media/little-room-companion.webp" alt="小屋插画。午后阳光照在窗边的画本和半开的青色木门上" width="1320" height="880" fetchpriority="high" decoding="async">
        </figure>
      </section>
      <section class="about-credits" aria-labelledby="about-credits-title">
        <h2 id="about-credits-title">致谢</h2>
        <div>
          <p>感谢陈老师在 WebGIS 实习课上的指导。今天，大家可以在地图上找漫展、看巡展的下一站，也能用一张截图识别角色。这些功能都源自课堂上的练习。</p>
          <p>感谢助教帮我们把作品发布到课程网站，也谢谢每一位试用「次元漫游」、提出改进建议的同学。</p>
        </div>
        ${contact}
      </section>
    </article>`;
  }

  function sourceTemplate() {
    return `<article id="about-sources" class="about-page about-sources wrap">
      <header class="about-heading">
        <h1 class="editorial-title" tabindex="-1">公开资料来源</h1>
      </header>
      <div class="source-columns">
        <article><h2>作品、人物与榜单</h2>
          ${D.works.map((work) => `<a href="${esc(work.source)}" target="_blank" rel="noopener noreferrer">${esc(work.title)} · 官方资料 ↗</a>`).join("")}
          <a href="https://naruto-official.com/en/news/01_1903" target="_blank" rel="noopener noreferrer">卡卡西人物回顾 ↗</a>
          <a href="https://naruto-official.com/en/news/01_1706" target="_blank" rel="noopener noreferrer">带土人物回顾 ↗</a>
          <a href="https://bangumi.github.io/api/" target="_blank" rel="noopener noreferrer">Bangumi · 作品与角色资料</a>
          <a href="https://github.com/bangumi-data/bangumi-data" target="_blank" rel="noopener noreferrer">bangumi-data · 境内播出页索引（筛选整理，CC BY 4.0）</a>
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
            <a href="#/library">到情报站更新公告 ${icon("right")}</a>
          </details>
          <a href="https://www.chinanews.com.cn/" target="_blank" rel="noopener noreferrer">中国新闻网 · 媒体报道</a>
          <a href="https://www.bjnews.com.cn/" target="_blank" rel="noopener noreferrer">新京报 · 文娱报道</a>
          <a href="https://www.chinafilmnews.cn/" target="_blank" rel="noopener noreferrer">中国电影报 · 动画电影报道</a>
          <a href="https://news.google.com/" target="_blank" rel="noopener noreferrer">Google 新闻 · 补充报道</a>
          <a href="https://show.bilibili.com/platform/home.html" target="_blank" rel="noopener noreferrer">哔哩哔哩会员购 · 公开票务信息</a>
          <p>票务活动按城市更新。场次和地址以主办方公告为准。</p>
        </article>
        <article><h2>原创游戏与开源素材</h2>
          <a href="https://pixel-boy.itch.io/ninja-adventure-asset-pack" target="_blank" rel="noopener noreferrer">Ninja Adventure · Pixel-Boy &amp; AAA ↗</a>
          <p>早期像素素材来自 CC0 素材包。四款游戏的玩法由本站编写，部分贴图、图标和场景借助生成式工具制作。</p>
          <p>正文使用 Noto Sans SC。栏目标题使用霞鹜文楷和原创题字。</p>
          <a href="https://github.com/lxgw/LxgwWenKai" target="_blank" rel="noopener noreferrer">霞鹜文楷 · 上游项目 ${icon("external")}</a>
          <a href="assets/fonts/OFL.txt" target="_blank" rel="noopener noreferrer">字体许可全文 ${icon("external")}</a>
          <p>活动地图使用百度地图 JavaScript API。</p>
        </article>
      </div>
    </article>`;
  }

  function mountAbout(root, showSources) {
    root.innerHTML = showSources ? sourceTemplate() : aboutTemplate();
    if (!showSources) {
      const email = root.querySelector(".about-contact a");
      root.querySelector("[data-copy-email]")?.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(email.textContent);
          if (email.isConnected) A.toast("邮箱已复制");
        } catch {
          if (!email.isConnected) return;
          const range = document.createRange();
          range.selectNodeContents(email);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          A.toast("已选中邮箱，可手动复制");
        }
      });
      return;
    }
    const route = location.href;
    const notices = root.querySelector(".about-notice-sources");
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
      if (!notices.open || loading || signal.aborted) return;
      loading = true;
      retry.setAttribute("aria-disabled", "true");
      status.textContent = "正在读取来源状态…";
      try {
        const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
        const response = await fetch("/api/feed?view=sources", { signal: deadline, cache: "no-store" });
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
        if (document.activeElement === retry && notices.open) heading.focus({ preventScroll: true });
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
    notices.open = history.state?.aboutNoticesOpen === true;
    notices.addEventListener("toggle", () => {
      if (location.href !== route) return;
      history.replaceState({ ...history.state, aboutNoticesOpen: notices.open }, "");
      loadSources();
    }, { signal });
    retry.addEventListener("click", loadSources, { signal });
    if (notices.open) loadSources();
    return () => controller.abort();
  }

  window.RoamPages = { workTemplate, mountAbout };
})();
