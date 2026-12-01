/* 首页片单按观看理由编排；海报、收藏与元数据沿用原书架。 */
(() => {
  "use strict";
  const A = window.Roam,
    { $, $$, esc } = A;
  const defaultSpotlights = A.D.spotlights;
  const defaultFocus = { naruto: "center 12%", hei: "center 43%", kimetsu: "center 42%" };

  function spotlightChoices(index, topic) {
    if (topic) return topic.covers || [];
    return defaultSpotlights[index].artwork.map(({ file, label }) => ({ src: "assets/media/" + file, label }));
  }

  function spotlightEntries(slots, images = []) {
    return defaultSpotlights.map((entry, index) => {
      const topic = slots[index], image = images[index];
      if (!topic) return { ...entry, key: entry.work, image: image || entry.image,
        focus: image ? "center" : defaultFocus[entry.work] };
      return {
        key: topic.id,
        title: [topic.title],
        tab: topic.title,
        description: topic.description,
        image: image || topic.cover,
        custom: true,
        href: topic.href,
        focus: image ? "center" : window.RoamWorkView.coverFocus[topic.focus] || "center",
      };
    });
  }

  function mountSpotlight(root) {
    const interval = 9000;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const lifecycle = new AbortController();
    const listen = { signal: lifecycle.signal };
    root.innerHTML = `<section class="home-spotlight" aria-label="首页专题" aria-roledescription="轮播">
      <div class="home-spotlight-stage">
        <div class="home-spotlight-art" aria-hidden="true"></div>
        <div class="home-spotlight-copy" aria-live="off">
          <p class="home-spotlight-work"></p>
          <h1></h1>
          <p class="home-spotlight-deck" hidden></p>
          <div class="home-spotlight-actions"><a data-spotlight-open href="#/">看人物专题 ${A.icon("right")}</a><a data-spotlight-events href="#/map">找相关活动 ${A.icon("right")}</a></div>
        </div>
      </div>
      <div class="home-spotlight-rail">
        <div class="home-spotlight-picks" role="group" aria-label="选择首页专题"></div>
        <div class="home-spotlight-controls" role="group" aria-label="轮播控制">
          <button type="button" data-spotlight-prev aria-label="上一个专题">${A.icon("left")}</button>
          <button type="button" data-spotlight-next aria-label="下一个专题">${A.icon("right")}</button>
          <button type="button" data-spotlight-rotate>暂停轮播</button>
        </div>
      </div>
    </section>`;
    const main = $(".home-spotlight", root);
    main.style.setProperty("--spotlight-interval", interval + "ms");
    const stage = $(".home-spotlight-stage", main);
    const copy = $(".home-spotlight-copy", main);
    const eyebrow = $(".home-spotlight-work", copy);
    const heading = $("h1", copy);
    const deck = $(".home-spotlight-deck", copy);
    const actions = $(".home-spotlight-actions", copy);
    const action = $("[data-spotlight-open]", copy);
    const events = $("[data-spotlight-events]", copy);
    const rotation = $("[data-spotlight-rotate]", main);
    const art = $(".home-spotlight-art", stage);
    const rail = $(".home-spotlight-picks", main);
    const topicStore = window.RoamCustomTopics;
    let spotlights = [], slides = [], picks = [], signature;
    let selected = 0, requested = 0, timer, imageDeadline, imageRevision = 0, touch;
    let copyAnimation;
    let rotating = !motion.matches && !history.state?.roamSpotlight, hovering = false, visible = true;

    function paintCover() {
      stage.dataset.cover = slides[selected]?.dataset.shape || "none";
    }

    function draw(index, direction = 0) {
      selected = (index + spotlights.length) % spotlights.length;
      requested = selected;
      const entry = spotlights[selected];
      stage.dataset.work = entry.work || "custom";
      eyebrow.hidden = entry.custom === true;
      eyebrow.textContent = entry.custom ? "" : A.D.work(entry.work).title;
      heading.replaceChildren(...entry.title.map((line, position) => {
        const phrase = document.createElement("span");
        phrase.textContent = line;
        if (position || !entry.titleArt) return phrase;
        const image = document.createElement("img");
        image.className = "home-spotlight-title-art";
        image.alt = line;
        image.width = 900;
        image.height = 300;
        image.decoding = "async";
        image.addEventListener("error", () => image.replaceWith(phrase), { once: true, ...listen });
        image.src = entry.titleArt;
        return image;
      }));
      deck.textContent = entry.description || "";
      deck.hidden = !entry.description;
      action.href = entry.href;
      action.innerHTML = (entry.custom ? "打开专题 " : "看人物专题 ") + A.icon("right");
      events.hidden = Boolean(entry.custom);
      if (!entry.custom) events.href = "#/map?" + new URLSearchParams({ work: entry.work });
      slides.forEach((slide, i) => {
        slide.dataset.current = String(i === selected);
        if (i === selected && slide.dataset.src && !slide.hasAttribute("src")) slide.src = slide.dataset.src;
      });
      paintCover();
      picks.forEach((button, i) => button.setAttribute("aria-pressed", String(i === selected)));
      copyAnimation?.cancel();
      if (direction && !motion.matches) {
        copyAnimation = window.RoamPageMotion.reveal(copy, { scope: "section", direction, distance: 16, duration: 345 });
      }
    }

    function refreshSlides() {
      const { slots, images } = topicStore.homeSettings();
      const next = spotlightEntries(slots, images);
      const current = JSON.stringify(next);
      if (current === signature) return;
      signature = current;
      ++imageRevision;
      clearTimeout(imageDeadline);
      imageDeadline = 0;
      const selectedKey = spotlights[selected]?.key || history.state?.roamSpotlight;
      spotlights = next;
      art.innerHTML = next.map((entry) => `<img alt="" data-src="${esc(entry.image || "")}" data-scene="${entry.work || "custom"}"
        data-shape="${entry.image ? entry.custom ? "poster" : "wide" : "none"}" decoding="async" referrerpolicy="no-referrer"
        style="--spotlight-focus:${esc(entry.focus)}">`).join("");
      slides = $$("[data-scene]", art);
      rail.innerHTML = next.map((entry, index) => `<button type="button" data-spotlight-pick="${index}" aria-pressed="false" title="${esc(entry.tab)}">
          ${entry.image ? `<img alt="" src="${esc(entry.image)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}<span>${esc(entry.tab)}</span></button>`).join("");
      picks = $$("[data-spotlight-pick]", rail);
      draw(Math.max(0, next.findIndex((entry) => entry.key === selectedKey)));
      schedule();
    }

    art.addEventListener("load", (event) => {
      const image = event.target;
      if (!image.dataset.scene) return;
      image.dataset.shape = image.naturalWidth / image.naturalHeight >= .9 ? "wide" : "poster";
      if (image.dataset.current === "true") paintCover();
    }, { ...listen, capture: true });
    art.addEventListener("error", (event) => {
      const image = event.target;
      image.dataset.shape = "none";
      if (image.dataset.current === "true") paintCover();
    }, { ...listen, capture: true });
    rail.addEventListener("error", (event) => {
      if (event.target instanceof HTMLImageElement) event.target.remove();
    }, { ...listen, capture: true });

    function schedule() {
      rotation.textContent = rotating ? "暂停" : "播放";
      rotation.setAttribute("aria-label", rotating ? "暂停专题轮播" : "播放专题轮播");
      rotation.hidden = motion.matches;
      copy.setAttribute("aria-live", rotating ? "off" : "polite");
      const playing = rotating && !motion.matches && !hovering && visible && !document.hidden && !imageDeadline;
      main.dataset.playing = String(playing);
      if (!playing) {
        clearTimeout(timer);
        timer = 0;
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = 0;
          advance(selected + 1, 1);
        }, interval);
      }
    }

    function advance(index, direction = Math.sign(index - selected)) {
      clearTimeout(imageDeadline);
      imageDeadline = 0;
      rail.querySelector('[aria-busy="true"]')?.removeAttribute("aria-busy");
      const revision = ++imageRevision;
      const next = (index + spotlights.length) % spotlights.length;
      requested = next;
      function show() {
        if (revision !== imageRevision || lifecycle.signal.aborted) return;
        ++imageRevision;
        clearTimeout(imageDeadline);
        imageDeadline = 0;
        picks[next].removeAttribute("aria-busy");
        if (next !== selected) draw(next, direction);
        schedule();
      }
      const slide = slides[next];
      if (next === selected || !slide?.dataset.src) return show();
      if (!slide.hasAttribute("src")) slide.src = slide.dataset.src;
      if (slide.complete || !slide.decode) return show();
      picks[next].setAttribute("aria-busy", "true");
      imageDeadline = setTimeout(show, 580);
      schedule();
      slide.decode().then(show, show);
    }

    function select(index, direction) {
      rotating = false;
      advance(index, direction);
    }

    actions.addEventListener("click", (event) => {
      if (event.target.closest("a")) {
        history.replaceState({ ...history.state, roamSpotlight: spotlights[selected].key }, "");
      }
    }, listen);
    rail.addEventListener("click", (event) => {
      const pick = event.target.closest("[data-spotlight-pick]");
      if (pick) select(Number(pick.dataset.spotlightPick));
    }, listen);
    $("[data-spotlight-prev]", main).addEventListener("click", () => select(requested - 1, -1), listen);
    $("[data-spotlight-next]", main).addEventListener("click", () => select(requested + 1, 1), listen);
    rotation.addEventListener("click", () => { rotating = !rotating; schedule(); }, listen);
    main.addEventListener("focusin", (event) => {
      if (event.target !== rotation && rotating) { rotating = false; schedule(); }
    }, listen);
    main.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") { hovering = true; schedule(); }
    }, listen);
    main.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") { hovering = false; schedule(); }
    }, listen);
    main.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      select(requested + direction, direction);
    }, listen);
    stage.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "mouse" && event.isPrimary && !event.target.closest("a,button")) {
        touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    }, listen);
    stage.addEventListener("pointerup", (event) => {
      if (touch?.id !== event.pointerId) return;
      const dx = event.clientX - touch.x;
      if (Math.abs(dx) > 48 && Math.abs(dx) > 1.4 * Math.abs(event.clientY - touch.y)) {
        const direction = dx < 0 ? 1 : -1;
        select(requested + direction, direction);
      }
      touch = null;
    }, listen);
    stage.addEventListener("pointercancel", () => { touch = null; }, listen);
    motion.addEventListener("change", () => {
      if (motion.matches) { rotating = false; copyAnimation?.cancel(); }
      schedule();
    }, listen);
    document.addEventListener("visibilitychange", schedule, listen);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .3;
      schedule();
    }, { threshold: .3 });
    observer.observe(main);
    addEventListener("roam-custom-topics-change", refreshSlides, listen);
    addEventListener("storage", (event) => {
      if (event.key === "roam.custom-topics-v1" || event.key === null) refreshSlides();
    }, listen);
    refreshSlides();
    return () => {
      lifecycle.abort();
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(imageDeadline);
      copyAnimation?.cancel();
    };
  }

  let rememberedCollection;
  function collectionGroups(shelf) {
    const known = new Set(shelf.items.map((item) => item.id));
    const groups = (
      Array.isArray(shelf.homeCollections) ? shelf.homeCollections : []
    )
      .slice(0, 6)
      .filter(
        (group) =>
          group &&
          /^[a-z][a-z0-9-]{0,24}$/.test(group.id) &&
          typeof group.name === "string" &&
          group.name.length <= 100 &&
          Array.isArray(group.ids) &&
          group.ids.length === 4 &&
          new Set(group.ids).size === 4 &&
          group.ids.every((id) => known.has(id)),
      );
    return groups.length
      ? groups
      : [
          {
            id: "featured",
            name: "编辑精选",
            ids: shelf.items.slice(0, 4).map((item) => item.id),
          },
        ];
  }

  function mountCollection(
    root,
    shelf,
    { renderCards, bindCards, sourceHTML = "", suggested = [], related = [], genre = "" },
  ) {
    const library = new Map(shelf.items.map((item) => [item.id, item]));
    const collections = collectionGroups(shelf);
    const reasons = new Map(suggested.map(({ item, reason }) => [item.id, reason]));
    if (suggested.length || related.length || genre) {
      collections.unshift({ id: "for-you", name: "为你推荐", ids: [...reasons.keys()] });
    }
    let selected = collections.some(
      (group) => group.id === rememberedCollection,
    )
      ? rememberedCollection
      : collections[0].id;
    root.innerHTML = `<section class="home-collection" aria-labelledby="home-collection-title">
      <div class="home-collection-heading"><h2 id="home-collection-title" class="editorial-title" data-title-art="featured">精选<span class="title-accent">片单</span></h2>
        ${collections.length > 1 ? `<div class="home-collection-choices" role="group" aria-label="片单分类">${collections.map((group) => `<button type="button" data-home-collection="${esc(group.id)}" aria-pressed="${group.id === selected}">${esc(group.name)}</button>`).join("")}</div>` : ""}
      </div>
      <nav class="home-related-links" aria-label="延伸阅读" hidden></nav>
      <div class="hub-anime-grid home-collection-grid" id="home-collection-cards"></div>
      <div class="home-collection-bottom"><div class="hub-source">${sourceHTML}</div>
        <nav aria-label="发现更多动画">
          <a href="#/discover?mode=featured">全部片单 ${A.icon("right")}</a><a href="#/discover?mode=popular">动画热榜 ${A.icon("right")}</a>
        </nav>
      </div>
    </section>`;
    A.mountTitleArt(root);
    const relatedNav = $(".home-related-links", root);
    relatedNav.innerHTML = related.map(({ item, reason }) => `<a href="#/subject/${esc(item.id)}">
      <span class="home-related-reason">${esc(reason === "同系列作品" ? "同系列" : "角色登场")}</span>
      <span>${esc(item.title)}</span>${A.icon("right")}
    </a>`).join("") + (genre ? `<a class="home-more-genre" href="#/discover?${new URLSearchParams({ tag: genre })}">
      <span class="home-related-reason">题材</span><span>浏览${esc(genre)}作品</span>${A.icon("right")}
    </a>` : "");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let animations = [];
    function stopAnimations() {
      animations.forEach((animation) => animation.cancel());
      animations = [];
    }
    function draw(animate = false) {
      stopAnimations();
      const group = collections.find((item) => item.id === selected);
      $$("[data-home-collection]", root).forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.homeCollection === selected),
        ),
      );
      const personalized = selected === "for-you";
      relatedNav.hidden = !personalized || (!related.length && !genre);
      const shown = group.ids.map((id) => library.get(id)).filter(Boolean),
        target = $("#home-collection-cards", root);
      target.hidden = personalized && !shown.length;
      target.innerHTML = shown.length
        ? renderCards(shown, { reasons: personalized ? reasons : undefined })
        : personalized ? "" : '<p class="home-updates-empty">暂时无法打开片单</p>';
      bindCards(shown, target);
      if (animate && !motion.matches) {
        const rows = relatedNav.hidden ? [] : [...relatedNav.children];
        animations = [...rows, ...target.children].slice(0, 4).map((card, index) =>
          card.animate(
            [{ opacity: .48, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
            { duration: 230, delay: index * 32, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" },
          ),
        );
      }
    }
    const click = (event) => {
      const button = event.target.closest("[data-home-collection]");
      if (
        !button ||
        !root.contains(button) ||
        !collections.some((item) => item.id === button.dataset.homeCollection)
      )
        return;
      rememberedCollection = button.dataset.homeCollection;
      if (selected === rememberedCollection) return;
      selected = rememberedCollection;
      draw(true);
    };
    root.addEventListener("click", click);
    motion.addEventListener("change", stopAnimations);
    draw();
    return () => {
      root.removeEventListener("click", click);
      motion.removeEventListener("change", stopAnimations);
      stopAnimations();
    };
  }

  function mountUpdates(root) {
    let alive = true;
    let eventMarkup;
    root.innerHTML = `<section class="home-updates" aria-label="近期活动与作品消息">
      <div class="home-update-column home-events-column">
        <div class="home-update-heading"><h2 class="editorial-title" data-title-art="upcoming">近期<span class="title-accent">活动</span></h2><a href="#/calendar?panel=upcoming">看未来两周 ${A.icon("right")}</a></div>
        <div id="home-events-preview"></div>
      </div>
      <div class="home-update-column">
        <div class="home-update-heading"><h2 class="editorial-title" data-title-art="work-news"><span class="title-accent title-prefix">作品</span>动态</h2><a href="#/library?lang=zh-CN">更多中文资讯 ${A.icon("right")}</a></div>
        <div id="home-news-preview"><p class="home-updates-empty">正在读取作品消息…</p></div>
      </div>
    </section>`;
    A.mountTitleArt(root);
    function renderEvents(snapshot = {}) {
      const today = A.today();
      const Catalog = window.RoamEventCatalog;
      const Model = window.RoamCalendarModel;
      const end = window.RoamVisitGuide.periodDays(today, "fortnight").at(-1);
      const candidates = Catalog.fromSnapshot(A.D.events, snapshot)
        .filter((item) => item.end >= today && item.start <= end && !Model.eventChange(item));
      const pictured = Catalog.featured(candidates.filter((item) => Catalog.cover(item)), today, 1);
      const events = pictured.concat(Catalog.featured(candidates.filter((item) => item !== pictured[0]), today, 3 - pictured.length));
      const preview = $("#home-events-preview", root);
      const cards = events.length
        ? events
            .map((item) => {
              const date = item.start < today ? today : item.start;
              const calendar = new URLSearchParams({ date, city: item.city, kind: "event", view: "agenda", event: item.id });
              const map = new URLSearchParams({ city: item.city, event: item.id });
              const cover = Catalog.cover(item);
              const dates = Model.rangeText(item.start, item.end);
              const ongoing = item.start <= today;
              return `<article class="home-meet">
                ${cover ? `<img class="home-meet-poster" src="${esc(cover)}" alt="" width="102" height="68" loading="lazy" decoding="async">` : ""}
                <div><a class="home-meet-title" href="#/map?${esc(map)}"><h3>${esc(item.title)}</h3></a>
                  <p>${esc(item.city)} · ${esc(item.venue)}</p>
                  <p class="home-meet-dates"><span>${ongoing ? "进行中" : "即将开始"}</span><time datetime="${esc(item.start)}">${esc(dates)}</time></p>
                </div>
                <a class="home-meet-calendar" href="#/calendar?${esc(calendar)}" aria-label="在日历查看${esc(item.title)}">${A.icon("calendar")}<span>看日历</span></a>
              </article>`;
            })
            .join("")
        : '<p class="home-updates-empty">暂无近期活动</p>';
      if (cards === eventMarkup) return;
      eventMarkup = cards;
      const active = document.activeElement;
      const focusedLink = preview.contains(active) ? active.getAttribute("href") : null;
      preview.innerHTML = cards;
      for (const image of $$(".home-meet-poster", preview)) {
        image.addEventListener("error", () => image.remove(), { once: true });
      }
      if (focusedLink)
        $$("a", preview).find((link) => link.getAttribute("href") === focusedLink)?.focus({ preventScroll: true });
    }
    renderEvents();
    A.loadActivities()
      .then((snapshot) => {
        if (alive) renderEvents(snapshot);
      })
      .catch(() => {});
    A.loadFeed()
      .then((snapshot) => {
        if (!alive) return;
        const items = (Array.isArray(snapshot.items) ? snapshot.items : [])
          .filter((item) => item.language === "zh-CN")
          .slice(0, 3);
        $("#home-news-preview", root).innerHTML = items.length
          ? items
              .map(
                (item) =>
                  `<a class="home-update-item" href="${esc(A.safeURL(item.url))}" target="_blank" rel="noopener noreferrer"><span>${esc(A.contentWork(item.work)?.title || item.series || "作品消息")}<time${item.published ? ` datetime="${esc(item.published)}"` : ""}>${esc(item.published || "日期见原文")}</time></span><h3>${esc(item.title)}</h3><p>${esc(item.source || "消息原文")} ${A.icon("external")}</p></a>`,
              )
              .join("")
          : '<p class="home-updates-empty">暂无中文公告</p>';
      })
      .catch(() => {
        if (alive)
          $("#home-news-preview", root).innerHTML =
            '<p class="home-updates-empty">暂时无法加载消息</p>';
      });
    return () => {
      alive = false;
    };
  }
  function renderReading(root, items, { cover, link, summary }) {
    root.hidden = !items.length;
    root.innerHTML = items.length
      ? `<section class="home-reading" aria-labelledby="home-reading-title"><div class="home-reading-heading"><h2 id="home-reading-title" data-title-art="watching">在看的故事</h2><a href="#/discover?mode=saved&status=watching">我的片单 ${A.icon("right")}</a></div><div class="home-reading-items">${items.map((item) => `<a class="home-reading-item" href="${esc(link(item.id))}"><span class="hub-poster home-reading-poster">${cover(item, true)}</span><span><strong>${esc(item.title)}</strong><span>${esc(summary(item))}</span></span><span class="home-reading-action">记进度 ${A.icon("right")}</span></a>`).join("")}</div></section>`
      : "";
    if (items.length) A.mountTitleArt(root);
  }
  window.RoamHomeEditorial = {
    spotlightEntries, spotlightChoices, mountSpotlight, mountCollection, mountUpdates, renderReading,
    defaultSpotlightNames: defaultSpotlights.map(({ tab }) => tab),
  };
})();
