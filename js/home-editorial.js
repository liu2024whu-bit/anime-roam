/* 首页片单按观看理由编排；海报、收藏与元数据沿用原书架。 */
(() => {
  "use strict";
  const A = window.Roam,
    { $, $$, esc } = A;
  function mountSuggestions(input, localShelf, signal) {
    const form = input.form;
    const list = document.createElement("div");
    list.id = "home-matches";
    list.hidden = true;
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "相关作品");
    form.append(list);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", list.id);
    const listen = { signal };
    let timer, active = -1, matches = [], version = 0;
    function close() {
      version++;
      clearTimeout(timer);
      active = -1;
      matches = [];
      list.hidden = true;
      list.replaceChildren();
      input.removeAttribute("aria-activedescendant");
      input.setAttribute("aria-expanded", "false");
    }
    function open(index) {
      const item = matches[index];
      if (!item) return;
      window.RoamCatalogArt.remember([item]);
      close();
      window.RoamNavigation.go("#/subject/" + item.id + "?from=%2F", input);
    }
    async function lookup(keyword, token, preview = false) {
      const items = await localShelf(signal);
      if (signal.aborted || version !== token || (!preview && document.activeElement !== input)) return;
      matches = window.RoamCatalogSearch.records([{items}], {
        keyword, searchOrder: "suggest", today: A.today(),
      }).items.slice(0, 4);
      if (!matches.length) return;
      list.innerHTML = matches.map((item, index) => {
        const poster = A.featuredPoster(item.id);
        const facts = [item.year, window.RoamCatalogLabels.label(item)].filter(Boolean);
        return `<div id="home-match-${index}" role="option" aria-selected="false" data-index="${index}">
          <span aria-hidden="true">${poster ? `<img alt="" src="${esc(poster)}">` : esc(String(index + 1).padStart(2, "0"))}</span>
          <strong>${esc(item.title)}</strong><small>${esc(facts.join(" · "))}</small>${A.icon("right")}</div>`;
      }).join("");
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    function suggest(event, preview = false) {
      close();
      const q = input.value.trim(), token = version;
      if (!q || event.isComposing || !window.RoamPublicSearch.catalog(q) || (!preview && window.RoamPageGuide?.active())) return;
      timer = setTimeout(() => lookup(q, token, preview).catch(() => {
        if (version === token) close();
      }), 130);
    }
    close();
    input.addEventListener("roam-guide-preview", event => {
      if (event.detail.view !== "suggest") return;
      event.detail.signal.addEventListener("abort", close, { once: true });
      suggest(event, true);
    }, listen);
    input.addEventListener("input", suggest, listen);
    input.addEventListener("compositionend", suggest, listen);
    input.addEventListener("keydown", event => {
      if (event.isComposing || !matches.length) return;
      const key = event.key;
      if (key === "Escape") { event.preventDefault(); close(); return; }
      if (key === "Enter" && active >= 0) { event.preventDefault(); open(active); return; }
      if (key !== "ArrowDown" && key !== "ArrowUp") return;
      event.preventDefault();
      const n = matches.length;
      active = key === "ArrowDown" ? (active + 1) % n : active <= 0 ? n - 1 : active - 1;
      Array.from(list.children).forEach((el, i) => el.setAttribute("aria-selected", String(i === active)));
      input.setAttribute("aria-activedescendant", list.children[active].id);
    }, listen);
    list.addEventListener("mousedown", event => event.preventDefault(), listen);
    list.addEventListener("click", event => open(event.target.closest("[data-index]")?.dataset.index), listen);
    input.addEventListener("blur", close, listen);
    document.addEventListener("roam-guide-open", close, listen);
    signal.addEventListener("abort", close, { once:true });
  }

  function spotlightChoices(entry, topic) {
    if (topic) return topic.covers || [];
    return entry.artwork.map(({ file, label }) => ({ src: A.availableImage("assets/media/" + file), label })).filter(({ src }) => src);
  }

  function spotlightEntries(slots, images = [], defaults = A.D.spotlights) {
    return defaults.map((entry, index) => {
      const topic = slots[index], image = images[index];
      const hasCustomImage = image && image !== entry.image;
      if (!topic) return { ...entry, key: entry.work, image: image || entry.image, imageFallback: hasCustomImage ? "" : entry.imageFallback,
        foreground: entry.foreground && !hasCustomImage,
        focus: hasCustomImage ? "center" : entry.focus || "center",
        thumb: hasCustomImage ? "" : entry.thumb };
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
          <div class="home-spotlight-title">
            <p class="home-spotlight-work"></p>
            <h1></h1>
            <p class="home-spotlight-deck" hidden></p>
          </div>
          <div class="home-spotlight-actions"><a data-spotlight-open href="#/">看人物专题 ${A.icon("right")}</a><a data-spotlight-events href="#/map">找相关活动 ${A.icon("right")}</a></div>
        </div>
        <p class="home-spotlight-art-note" hidden>栏目插画</p>
      </div>
      <div class="home-spotlight-rail">
        <div class="home-spotlight-picks" role="group" aria-label="选择首页专题"></div>
        <button class="home-spotlight-rotate" type="button" data-spotlight-rotate>暂停轮播</button>
      </div>
    </section>`;
    const main = $(".home-spotlight", root);
    main.style.setProperty("--spotlight-interval", interval + "ms");
    const stage = $(".home-spotlight-stage", main);
    const copy = $(".home-spotlight-copy", main);
    const titleBlock = $(".home-spotlight-title", copy);
    const eyebrow = $(".home-spotlight-work", copy);
    const heading = $("h1", copy);
    const deck = $(".home-spotlight-deck", copy);
    const artNote = $(".home-spotlight-art-note", stage);
    const actions = $(".home-spotlight-actions", copy);
    const action = $("[data-spotlight-open]", copy);
    const events = $("[data-spotlight-events]", copy);
    const rotation = $("[data-spotlight-rotate]", main);
    const art = $(".home-spotlight-art", stage);
    const rail = $(".home-spotlight-picks", main);
    const topicStore = window.RoamCustomTopics;
    let spotlights = [], slides = [], picks = [], signature;
    let selected = 0, requested = 0, timer, imageRevision = 0, pendingCover, settingsPicture, touch;
    let titleAnimation, coverTurn, refreshAfterChoice = false;
    let rotating = !motion.matches && !history.state?.roamSpotlight, hovering = false, visible = true;
    const canRotate = () => rotating && !motion.matches && !hovering && visible &&
      !document.hidden && !window.RoamPageGuide?.active();

    function paintCover() {
      const artwork = slides[selected];
      stage.dataset.cover = artwork?.dataset.shape || "none";
      artNote.hidden = !artwork?.hasAttribute("data-illustration") || !artwork?.hasAttribute("data-loaded");
    }

    function stopCoverTurn() {
      if (!coverTurn) return;
      const { previous, current, animation } = coverTurn;
      coverTurn = null;
      previous.removeAttribute("data-cover-turn");
      current.removeAttribute("data-cover-turn");
      stage.removeAttribute("data-reel-direction");
      animation.cancel();
    }

    function draw(index, direction = 0) {
      stopCoverTurn();
      const previous = slides[selected];
      selected = (index + spotlights.length) % spotlights.length;
      const current = slides[selected];
      const pageMotion = window.RoamPageMotion;
      if (previous !== current && previous?.hasAttribute("data-loaded") && current.hasAttribute("data-loaded")) {
        const outgoing = previous.parentElement, incoming = current.parentElement;
        const animation = pageMotion.turnPicture(outgoing, direction, incoming);
        if (animation) {
          outgoing.dataset.coverTurn = "out";
          incoming.dataset.coverTurn = "in";
          stage.dataset.reelDirection = direction < 0 ? "back" : "forward";
          coverTurn = { previous: outgoing, current: incoming, animation };
          const finish = () => { if (coverTurn?.animation === animation) stopCoverTurn(); };
          animation.finished.then(finish, finish);
        }
      }
      requested = selected;
      const entry = spotlights[selected];
      stage.dataset.work = entry.work || "custom";
      eyebrow.hidden = entry.custom === true;
      eyebrow.textContent = entry.custom ? "" : entry.label || A.D.work(entry.work)?.title || "";
      heading.toggleAttribute("data-long-title", entry.custom === true && entry.tab.length > 20);
      heading.replaceChildren(...entry.title.map((line, position) => {
        const phrase = document.createElement("span");
        phrase.textContent = line;
        if (position === 0 && entry.titleArt) phrase.dataset.titleArt = entry.titleArt;
        return phrase;
      }));
      A.mountTitleArt(heading);
      deck.textContent = entry.description || "";
      deck.hidden = !entry.description;
      action.href = entry.href;
      action.innerHTML = (entry.custom ? "打开专题" : entry.openLabel || "看人物专题") + " " + A.icon("right");
      events.hidden = Boolean(entry.custom);
      if (!entry.custom) events.href = "#/map?" + new URLSearchParams(entry.mapQuery ? { q: entry.mapQuery, city: "all" } : { work: entry.work });
      slides.forEach((slide, i) => {
        slide.dataset.current = String(i === selected);
        if (i === selected && slide.dataset.src && !slide.hasAttribute("src")) slide.src = slide.dataset.src;
      });
      paintCover();
      picks.forEach((button, i) => button.setAttribute("aria-pressed", String(i === selected)));
      titleAnimation?.cancel();
      if (direction && !motion.matches && !window.RoamPageGuide?.active()) {
        titleAnimation = pageMotion.text(titleBlock, { direction, flip: Boolean(coverTurn), delay: coverTurn ? 85 : 0 });
      }
    }

    const sameArtwork = (left, right) => left && left.key === right.key &&
      left.image === right.image && left.imageFallback === right.imageFallback;
    const selectionKey = () => spotlights[selected]?.key || history.state?.roamSpotlight;
    const nextIndex = (entries) => Math.max(0, entries.findIndex((entry) => entry.key === selectionKey()));

    function makeArtwork(entry) {
      const scene = document.createElement("div"), image = new Image();
      scene.className = "home-spotlight-scene";
      image.alt = "";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      const primary = A.availableImage(entry.image), backup = A.availableImage(entry.imageFallback);
      const illustration = A.availableImage(entry.illustration);
      image.dataset.src = primary || backup || illustration;
      image.dataset.scene = entry.work || "custom";
      image.dataset.shape = image.dataset.src ? (entry.custom ? "poster" : "wide") : "none";
      if (entry.foreground && primary) image.dataset.foreground = entry.work;
      if (primary && backup) image.dataset.imageFallback = backup;
      if (illustration && illustration === image.dataset.src) image.dataset.illustration = "";
      else if (illustration) image.dataset.illustrationSrc = illustration;
      scene.append(image);
      return image;
    }

    function showSlides(next, current, prepared) {
      const index = nextIndex(next);
      const focusedKey = spotlights[picks.indexOf(document.activeElement)]?.key;
      const previous = new Map(spotlights.map((entry, at) => [entry.key, { entry, image: slides[at] }]));
      const oldPicture = slides[selected];
      signature = current;
      ++imageRevision;
      pendingCover = null;
      spotlights = next;
      slides = next.map((entry, at) => {
        const old = previous.get(entry.key);
        const image = at === index && prepared ? prepared
          : sameArtwork(old?.entry, entry) ? old.image : makeArtwork(entry);
        image.parentElement.style.setProperty("--spotlight-focus", entry.focus);
        return image;
      });
      const retiring = prepared?.hasAttribute("data-loaded") && oldPicture && !slides.includes(oldPicture) &&
        !motion.matches && !document.hidden ? oldPicture.parentElement : null;
      art.replaceChildren(...slides.map(image => image.parentElement), ...(retiring ? [retiring] : []));
      if (retiring) {
        oldPicture.removeAttribute("data-current");
        const fade = retiring.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease-out" });
        fade.finished.then(() => retiring.remove(), () => retiring.remove());
      }
      rail.innerHTML = next.map((entry, index) => {
        const pictures = [entry.thumb, entry.image, entry.imageFallback].map(A.availableImage).filter(Boolean);
        const illustration = A.availableImage(entry.illustration);
        const [preview = illustration, alternate] = [...new Set(pictures)];
        return `<button type="button" data-spotlight-pick="${index}" aria-pressed="false" title="${esc(entry.tab)}">
          ${preview ? `<img alt="" src="${esc(preview)}"${alternate ? ` data-image-fallback="${esc(alternate)}"` : ""}${illustration && preview !== illustration ? ` data-illustration-src="${esc(illustration)}"` : ""} loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}<span>${esc(entry.tab)}</span></button>`;
      }).join("");
      picks = $$("[data-spotlight-pick]", rail);
      draw(index);
      if (focusedKey) {
        const focusedIndex = next.findIndex((entry) => entry.key === focusedKey);
        (picks[focusedIndex] || picks[index]).focus({ preventScroll: true });
      }
      schedule();
    }

    function markArtwork(image) {
      image.dataset.shape = image.hasAttribute("data-illustration") || image.naturalWidth / image.naturalHeight >= .9 ? "wide" : "poster";
      image.dataset.loaded = "";
      if (image.dataset.foreground && image.dataset.shape === "wide" && image.getAttribute("src") === image.dataset.src) {
        const scene = image.parentElement;
        scene.dataset.foreground = image.dataset.foreground;
        scene.style.setProperty("--spotlight-foreground", `url(${JSON.stringify(image.currentSrc)})`);
      }
    }

    async function refreshSlides() {
      if (pendingCover?.mode === "manual") {
        refreshAfterChoice = true;
        return;
      }
      refreshAfterChoice = false;
      const { slots, images, defaults } = topicStore.homeSettings();
      const next = spotlightEntries(slots, images, defaults);
      const current = JSON.stringify(next);
      if (settingsPicture?.signature === current) return;
      settingsPicture?.image.removeAttribute("src");
      settingsPicture = null;
      if (current === signature) return schedule();
      const entry = next[nextIndex(next)];
      const old = spotlights.find((item) => item.key === entry.key);
      if (!slides[selected]?.hasAttribute("data-loaded") || !entry.image || sameArtwork(old, entry))
        return showSlides(next, current);
      const image = makeArtwork(entry);
      const update = settingsPicture = { image, signature: current };
      schedule();
      image.src = image.dataset.src;
      while (settingsPicture === update && !lifecycle.signal.aborted) {
        try {
          await image.decode();
          break;
        } catch {
          if (settingsPicture !== update || lifecycle.signal.aborted || !tryNextArtwork(image)) break;
        }
      }
      if (settingsPicture !== update || lifecycle.signal.aborted) return;
      settingsPicture = null;
      if (entry !== next[nextIndex(next)] || pendingCover?.mode === "manual") {
        void refreshSlides();
        return;
      }
      if (image.naturalWidth) markArtwork(image);
      else image.dataset.shape = "none";
      showSlides(next, current, image);
    }

    art.addEventListener("load", (event) => {
      const image = event.target;
      if (!image.dataset.scene) return;
      markArtwork(image);
      if (image.dataset.current === "true") paintCover();
      if (pendingCover?.image === image) {
        const { show } = pendingCover;
        if (image.decode) image.decode().then(show, show);
        else show();
      }
    }, { ...listen, capture: true });
    function tryNextArtwork(image) {
      if (image.dataset.imageFallback) {
        image.src = image.dataset.imageFallback;
        delete image.dataset.imageFallback;
      } else if (image.dataset.illustrationSrc) {
        image.dataset.illustration = "";
        image.src = image.dataset.illustrationSrc;
        delete image.dataset.illustrationSrc;
      } else return false;
      return true;
    }
    art.addEventListener("error", (event) => {
      const image = event.target;
      delete image.dataset.loaded;
      if (tryNextArtwork(image)) return;
      image.dataset.shape = "none";
      if (image.dataset.current === "true") paintCover();
      if (pendingCover?.image === image) pendingCover.show();
    }, { ...listen, capture: true });
    rail.addEventListener("error", (event) => {
      if (event.target instanceof HTMLImageElement && !tryNextArtwork(event.target)) event.target.remove();
    }, { ...listen, capture: true });

    function schedule() {
      rotation.textContent = rotating ? "暂停" : "播放";
      rotation.setAttribute("aria-label", rotating ? "暂停专题轮播" : "播放专题轮播");
      rotation.hidden = motion.matches;
      copy.setAttribute("aria-live", rotating ? "off" : "polite");
      const playing = canRotate() && !pendingCover && !settingsPicture;
      main.dataset.playing = String(playing);
      if (!playing) {
        clearTimeout(timer);
        timer = 0;
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = 0;
          advance(selected + 1, 1, "rotation");
        }, interval);
      }
    }

    function advance(index, direction = Math.sign(index - selected), mode = "manual") {
      pendingCover = null;
      rail.querySelector('[aria-busy="true"]')?.removeAttribute("aria-busy");
      const revision = ++imageRevision;
      const next = (index + spotlights.length) % spotlights.length;
      requested = next;
      if (mode === "manual") rememberSpotlight(next);
      function show() {
        if (revision !== imageRevision || lifecycle.signal.aborted) return;
        ++imageRevision;
        pendingCover = null;
        picks[next].removeAttribute("aria-busy");
        if (mode === "rotation" && !canRotate()) requested = selected;
        else if (next !== selected) draw(next, direction);
        if (refreshAfterChoice) void refreshSlides();
        schedule();
      }
      const slide = slides[next];
      if (next === selected || !slide?.dataset.src || slide.dataset.shape === "none" ||
          slide.hasAttribute("data-loaded")) return show();
      picks[next].setAttribute("aria-busy", "true");
      pendingCover = { image: slide, show, mode };
      if (!slide.hasAttribute("src")) slide.src = slide.dataset.src;
      schedule();
    }

    function select(index, direction) {
      rotating = false;
      advance(index, direction);
    }

    function rememberSpotlight(index) {
      history.replaceState({ ...history.state, roamSpotlight: spotlights[index].key }, "");
    }
    actions.addEventListener("click", (event) => {
      if (event.target.closest("a")) rememberSpotlight(selected);
    }, listen);
    rail.addEventListener("click", (event) => {
      const pick = event.target.closest("[data-spotlight-pick]");
      if (pick) select(Number(pick.dataset.spotlightPick));
    }, listen);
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
      const pick = event.target.closest("[data-spotlight-pick]");
      const start = pick ? Number(pick.dataset.spotlightPick) : requested;
      select(start + direction, direction);
      if (pick) picks[requested]?.focus({ preventScroll: true });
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
    main.addEventListener("roam-guide-preview", ({ detail: { view, cleanup } }) => {
      if (view !== "cover" || pendingCover?.mode === "manual" || settingsPicture || !slides[selected]?.hasAttribute("data-loaded")) return;
      const prior = spotlights[selected].key;
      const next = spotlights.findIndex((entry, index) => index !== selected && !entry.custom && entry.image?.startsWith("assets/media/"));
      if (next < 0) return;
      cleanup.push(({ navigating }) => {
        if (navigating || lifecycle.signal.aborted) return;
        const original = spotlights.findIndex(entry => entry.key === prior);
        advance(original < 0 ? selected : original, 0, "preview");
      });
      advance(next, Math.sign(next - selected), "preview");
    }, listen);
    motion.addEventListener("change", () => {
      if (motion.matches) { rotating = false; titleAnimation?.cancel(); stopCoverTurn(); }
      schedule();
    }, listen);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopCoverTurn();
      schedule();
    }, listen);
    document.addEventListener("roam-guide-open", () => { stopCoverTurn(); schedule(); }, listen);
    document.addEventListener("roam-guide-close", schedule, listen);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .3;
      schedule();
    }, { threshold: .3 });
    observer.observe(main);
    window.RoamPageMotion.followPointer(stage, lifecycle.signal);
    addEventListener("roam-custom-topics-change", refreshSlides, listen);
    addEventListener("storage", (event) => {
      if (event.key === "roam.custom-topics-v1" || event.key === null) refreshSlides();
    }, listen);
    refreshSlides();
    return () => {
      lifecycle.abort();
      settingsPicture?.image.removeAttribute("src");
      observer.disconnect();
      clearTimeout(timer);
      titleAnimation?.cancel();
      stopCoverTurn();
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
    const pageSize = 4;
    const picks = { id: "for-you", name: "为你推荐", ids: [...reasons.keys()] };
    if (suggested.length || related.length || genre) {
      collections.unshift(picks);
    }
    const priorChoice = history.state?.roamHomeCollection || rememberedCollection;
    let selected = collections.find((group) => group.id === priorChoice)?.id || collections[0].id;
    root.innerHTML = `<section class="home-collection" aria-labelledby="home-collection-title" data-return-focus="home-collection-title">
      <div class="home-collection-heading"><h2 id="home-collection-title" class="editorial-title" data-title-art="featured" tabindex="-1">精选<span class="title-accent">片单</span></h2>
        ${collections.length > 1 ? `<div class="home-collection-choices" role="group" aria-label="片单分类">${collections.map((group) => `<button type="button" data-home-collection="${esc(group.id)}" aria-pressed="${group.id === selected}">${esc(group.name)}</button>`).join("")}</div>` : ""}
      </div>
      <nav class="home-related-links" aria-label="推荐作品与题材" hidden></nav>
      <div class="hub-anime-grid home-collection-grid" id="home-collection-cards"></div>
      <div class="home-pick-feedback" hidden><span role="status"></span><button type="button" class="text-link">撤销</button></div>
      <div class="home-collection-bottom"><div class="hub-source">${sourceHTML}</div>
        <nav aria-label="发现更多动画">
          ${genre ? `<a class="home-more-genre" hidden href="#/discover?${new URLSearchParams({tag:genre})}">更多${esc(genre)}作品 ${A.icon("right")}</a>` : ""}
          <button type="button" data-next-picks hidden class="text-link" aria-controls="home-collection-cards">${A.icon("refresh")} 换一组</button>
          <span class="sr-only" role="status" data-picks-status></span>
          <a href="#/discover?mode=featured">全部片单 ${A.icon("right")}</a><a href="#/discover?mode=popular">动画热榜 ${A.icon("right")}</a>
        </nav>
      </div>
    </section>`;
    A.mountTitleArt(root);
    const relatedNav = $(".home-related-links", root);
    const moreGenre = $(".home-more-genre", root);
    const nextPicks = $("[data-next-picks]", root);
    const picksStatus = $("[data-picks-status]", root);
    const feedback = $(".home-pick-feedback", root);
    const undoButton = $("button", feedback);
    let lastSkip = null;
    relatedNav.innerHTML = related.map(({ item, reason }) => {
      const external = window.RoamCollection.streaming(item)?.url || window.RoamCollection.scheduleURL(item.id);
      const target = external ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a href="${esc(external || "#/subject/" + item.id)}"${target}>
        <span class="home-related-reason">${esc(reason === "同系列作品" ? "同系列" : reason === "你看过的角色作品" ? "角色登场" : reason)}</span>
        <span class="home-related-title"><strong>${esc(item.title)}</strong>${/^\d{4}$/.test(item.year || "") ? ` <time datetime="${esc(item.year)}">${esc(item.year)}</time>` : ""}</span>${A.icon(external ? "external" : "right")}
      </a>`;
    }).join("");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let animations = [];
    function stopAnimations() {
      animations.forEach((animation) => animation.cancel());
      animations = [];
    }
    function draw(animate = false, rotating = false) {
      stopAnimations();
      const group = collections.find((item) => item.id === selected);
      $$("[data-home-collection]", root).forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.homeCollection === selected),
        ),
      );
      const personalized = selected === "for-you";
      feedback.hidden = !personalized || !lastSkip;
      if (moreGenre) moreGenre.hidden = !personalized;
      relatedNav.hidden = !personalized || !related.length;
      nextPicks.hidden = !personalized || group.ids.length <= pageSize;
      const ids = group.ids.slice(0, pageSize);
      const shown = ids.map(id => library.get(id)).filter(Boolean);
      const target = $("#home-collection-cards", root);
      picksStatus.textContent = rotating ? "本组推荐 " + shown.map(item => item.title).join("、") : "";
      target.hidden = personalized && !shown.length;
      target.innerHTML = shown.length
        ? renderCards(shown, { reasons: personalized ? reasons : undefined })
        : personalized ? "" : '<p class="home-updates-empty">暂时无法打开片单</p>';
      bindCards(shown, target);
      if (animate && !motion.matches) {
        const rows = rotating || relatedNav.hidden ? [] : [...relatedNav.children];
        animations = [...rows, ...target.children].map((card, index) =>
          card.animate(
            [{ opacity: .48, transform: rotating ? "translateX(14px)" : "translateY(8px)" }, { opacity: 1, transform: "none" }],
            { duration: 230, delay: index * 32, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" },
          ),
        );
      }
    }
    function replacePick(id, undo = false) {
      const saved = new Set(window.RoamCollection.read().map(item => String(item.id)));
      const index = undo ? lastSkip.index : picks.ids.indexOf(id);
      if (index < 0) return;
      if (undo) {
        if (lastSkip.restore()) picks.ids = lastSkip.order;
        else A.toast("推荐记录已变化，请刷新查看。");
        lastSkip = null;
      } else {
        const restore = window.RoamRecommendations.skipWork(id);
        if (!restore) return A.toast("没能保存这次选择，请刷新后再试。");
        lastSkip = { id, index, restore, order: [...picks.ids] };
        const next = picks.ids.splice(pageSize).filter(value => !saved.has(String(value)));
        if (next.length) picks.ids[index] = next.shift();
        else picks.ids.splice(index, 1);
        picks.ids.push(...next);
        $("span", feedback).textContent = "30 天内不再推荐《" + library.get(id).title + "》";
      }
      picks.ids = picks.ids.filter(value => !saved.has(String(value)));
      draw();
      const buttons = $$("[data-skip-pick]", root);
      const focus = buttons[index] || buttons.at(-1) || (lastSkip ? undoButton : $('[data-home-collection="for-you"]', root));
      focus?.focus({ preventScroll:true });
      if (buttons[index] && !motion.matches) {
        animations.push(buttons[index].closest("article").animate(
          [{ opacity:.35, transform:"translateY(9px) rotate(-1deg)" }, { opacity:1, transform:"none" }],
          { duration:280, easing:"cubic-bezier(.16,1,.3,1)" }));
      }
    }
    const click = (event) => {
      const skip = event.target.closest("[data-skip-pick]");
      if (skip) return replacePick(picks.ids.find(id => String(id) === skip.dataset.skipPick));
      if (lastSkip && undoButton.contains(event.target)) return replacePick(lastSkip.id, true);
      if (!nextPicks.hidden && nextPicks.contains(event.target)) {
        const saved = new Set(window.RoamCollection.read().map(item => item.id));
        const rotated = picks.ids.slice(pageSize).concat(picks.ids.slice(0, pageSize));
        picks.ids = rotated.filter(id => !saved.has(id));
        draw(true, true);
        if (nextPicks.hidden) $('[data-home-collection="for-you"]', root)?.focus({ preventScroll: true });
        return;
      }
      const button = event.target.closest("[data-home-collection]");
      const choice = button?.dataset.homeCollection;
      if (root.contains(button) && collections.some((item) => item.id === choice)) {
        rememberedCollection = choice;
        if (selected !== choice) {
          selected = choice;
          draw(true);
        }
      } else if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
                 !event.target.closest('a[href^="#/subject/"]')) return;
      if (history.state?.roamHomeCollection !== selected) {
        history.replaceState({ ...history.state, roamHomeCollection: selected }, "");
      }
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
        .filter((item) => Model.overlapsDates(item, today, end) && !Model.eventChange(item));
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
  function renderReading(root, items, { cover, link }) {
    const watch = window.RoamWatchlist;
    root.hidden = !items.length;
    root.innerHTML = items.length
      ? `<section class="home-reading" aria-labelledby="home-reading-title">
        <div class="home-reading-heading"><h2 id="home-reading-title" data-title-art="watching">在看的故事</h2><a href="#/discover?mode=saved&status=watching">我的片单 ${A.icon("right")}</a></div>
        <div class="home-reading-items">${items.map((item) => {
          const action = watch.total(item) === 1 ? "看完了" : "+1 集";
          return `<article class="home-reading-item">
            <a class="home-reading-link" href="${esc(link(item))}"${window.RoamCollection.streaming(item) ? ' target="_blank" rel="noopener noreferrer"' : ""}>
              <span class="hub-poster home-reading-poster">${cover(item)}</span>
              <span class="home-reading-copy"><strong>${esc(item.title)}</strong><span data-reading-progress>${esc(watch.summary(item))}</span></span>
            </a>
            <button class="home-reading-action" type="button" data-home-advance="${esc(item.id)}" aria-label="${esc(item.title + "，" + action)}">${action}</button>
          </article>`;
        }).join("")}</div></section>`
      : "";
    if (items.length) A.mountTitleArt(root);
  }
  window.RoamHomeEditorial = {
    spotlightEntries, spotlightChoices, mountSpotlight, mountCollection, mountUpdates, renderReading, mountSuggestions,
  };
})();
