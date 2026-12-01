/* 路由、导航与页面生命周期。 */
(() => {
  const { D, $, $$, esc, naturalControls, progressMeter, routeParams } = window.Roam;
  const nav = window.RoamNavigation;
  const motion = window.RoamPageMotion;
  const { mountAbout } = window.RoamPages;
  const games = window.RoamGames;
  const arcade = window.RoamArcade;
  const detailRoutes = new Set(["work", "subject"]);
  const discoverPanels = new Set(["saved", "topics", "characters", "popular", "season"]);
  const navigation = $("#main-nav"), indicator = $(".site-nav-indicator", navigation);
  const menu = $(".menu-toggle");
  let cleanup, currentRoute, revision = 0;
  function closeMenu(restoreFocus = false) {
    if (menu.getAttribute("aria-expanded") !== "true") return;
    navigation.classList.remove("open");
    menu.setAttribute("aria-expanded", "false");
    menu.setAttribute("aria-label", "打开导航");
    if (restoreFocus) menu.focus({ preventScroll: true });
  }
  function alignIndicator() {
    const active = $("a.active", navigation);
    const visible = active && navigation.clientWidth > 0 && !menu.getClientRects().length;
    indicator.hidden = !visible;
    navigation.classList.toggle("has-indicator", Boolean(visible));
    if (!visible) return;
    const link = active.getBoundingClientRect();
    const center = link.left + link.width / 2 - navigation.getBoundingClientRect().left;
    indicator.style.transform = `translateX(${center}px) translateX(-50%)`;
  }
  const routePath = (hash) => hash.replace(/^#\/?/, "").split("?")[0].split("/");
  const discoverView = (mode) => {
    const panel = mode === "heat" ? "popular" : mode;
    return discoverPanels.has(panel) ? "discover:" + panel : "discover";
  };

  function destination() {
    let path = routePath(location.hash);
    let kind = path[0] || (location.hash ? "home" : "entrance");
    let redirect = "";
    const params = routeParams();
    const subject = kind === "subject" ? path[1] : kind === "work" ? params.get("subject") : "";
    if (kind === "visits" || kind === "sources") {
      if (kind === "visits") {
        kind = "calendar";
        params.set("panel", "upcoming");
        if (!params.has("period")) params.set("period", "weekend");
      } else {
        kind = "about";
        params.set("panel", "sources");
      }
      path[0] = kind;
      redirect = `#/${kind}?${params}`;
    }
    if (kind === "subject") {
      const topicRoute = window.RoamWorkView.subjectRoute(
        path[1],
        params.get("from"),
      );
      if (topicRoute) {
        redirect = topicRoute;
        path = routePath(topicRoute);
        kind = path[0];
      }
    }
    let view = path.join("/") || kind;
    const panel = params.get("panel"), mode = params.get("mode");
    if (kind === "discover") view = discoverView(mode);
    else if ((kind === "calendar" && ["upcoming", "birthdays"].includes(panel)) ||
               (kind === "settings" && ["shortcuts", "topics", "model", "recommendations", "services"].includes(panel))) {
      view += ":" + panel;
    }
    return { path, kind, redirect, view, subject, showSources: kind === "about" && panel === "sources" };
  }

  function render() {
    const route = destination();
    const previous = currentRoute;
    if (previous?.kind === "map" && route.kind === "map" && window.RoamMap.ownsRoute(location.hash)) return;
    const current = ++revision;
    const previousView = previous?.kind === "discover" ? discoverView($(".hub-discover")?.dataset.mode) : previous?.view;
    const changed = Boolean(previous && previousView !== route.view);
    const withinDiscover = previous?.kind === "discover" && route.kind === "discover";
    const position = nav.position();
    const restoring = position?.scroll > 0;
    const crossesCover = previous?.kind === "entrance" || route.kind === "entrance";
    const scope = crossesCover ? "cover"
      : detailRoutes.has(route.kind) || detailRoutes.has(previous?.kind) ? "detail"
        : previous?.kind === route.kind ? "panel" : "page";
    const sharedSubject = route.subject || previous?.subject;
    const artwork = sharedSubject ? (incoming) => window.RoamCatalogArt.artwork(sharedSubject, incoming) : undefined;
    closeMenu();
    return motion.change((native) => mountRoute(route, previous, current, changed, position, native, scope), {
      snapshot: changed && !restoring && !withinDiscover && !route.showSources &&
        motion.canCapture(previous.kind) && motion.canCapture(route.kind) && (crossesCover || Boolean(artwork?.(false))),
      scope,
      direction: nav.direction,
      artwork,
    });
  }

  async function mountRoute(route, previous, current, changed, position, native, scope) {
    const { path, kind, redirect, showSources } = route;
    const restoring = position?.scroll > 0;
    currentRoute = route;
    window.Roam.dismissToast();
    cleanup?.();
    cleanup = null;
    nav.enter();
    if (redirect) {
      history.replaceState(history.state, "", redirect);
      nav.enter();
    }
    document.body.classList.toggle(
      "game-mode",
      games.has(kind),
    );
    document.body.classList.toggle("cover-mode", kind === "entrance");
    $$("a", navigation).forEach((link) => {
      const active =
        link.dataset.nav === kind ||
        (["subject", "work"].includes(kind) && link.dataset.nav === "discover") ||
        (["calendar", "beijing"].includes(kind) && link.dataset.nav === "map");
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", link.dataset.nav === kind ? "page" : "location");
      else link.removeAttribute("aria-current");
    });
    alignIndicator();
    $(".header-saved").removeAttribute("aria-current");
    if (kind === "my-topics") $(".header-topics").setAttribute("aria-current", "page");
    else $(".header-topics").removeAttribute("aria-current");
    const main = $("#content");
    if (kind === "entrance")
      cleanup = window.RoamEntrance.mount(main, !native && !restoring);
    else if (kind === "home") cleanup = window.RoamHub.mountHome(main);
    else if (kind === "discover") cleanup = window.RoamHub.mountDiscover(main);
    else if (kind === "subject")
      cleanup = window.RoamHub.mountSubject(main, path[1]);
    else if (kind === "work" && D.work(path[1])) {
      cleanup = window.RoamWorkView.mount(main, D.work(path[1]));
    } else if (kind === "library") cleanup = window.RoamHub.mountNews(main);
    else if (kind === "map") cleanup = window.RoamMap.mount(main);
    else if (kind === "beijing") {
      cleanup = window.RoamBeijingTrip.mount(main);
    } else if (kind === "calendar") {
      cleanup = window.RoamCalendar.mount(main);
    } else if (kind === "my-topics") cleanup = window.RoamCustomTopics.mount(main);
    else if (kind === "settings") cleanup = window.RoamSiteSettings.mount(main);
    else if (kind === "arcade") cleanup = arcade.mount(main, games.has(previous?.kind) ? previous.kind : "");
    else if (games.has(kind)) {
      const back = arcade.returnHref(kind);
      main.innerHTML = `<section class="game-loading">
        <div class="game-loading-copy">
          <h1>正在准备${games.title(kind)}</h1>
          <div class="game-loading-progress"><progress value="0" aria-label="游戏文件加载进度"></progress><span aria-hidden="true">0%</span></div>
        </div>
        <a href="${esc(back)}">返回游戏大厅</a>
      </section>`;
      const meter = progressMeter($(".game-loading progress", main), $(".game-loading-progress span", main));
      const stopLoading = () => meter.reset();
      cleanup = stopLoading;
      try {
        const game = await games.load(kind, (loaded, total) => {
          if (current === revision) meter.set(loaded / total * 100);
        });
        if (current !== revision) return;
        stopLoading();
        cleanup = game.mount(main);
      } catch {
        if (current !== revision) return;
        stopLoading();
        cleanup = null;
        main.innerHTML = `<section class="game-loading"><h1>${games.title(kind)}暂时无法打开</h1>
          <button class="button solid" id="retry-game">重新加载</button><a href="${esc(back)}">返回游戏大厅</a></section>`;
        $("#retry-game").onclick = render;
      }
    } else if (kind === "about") cleanup = mountAbout(main, showSources);
    else
      main.innerHTML =
        '<section class="wrap section-pad"><h1>这页找不到了</h1><a class="button solid" href="#/">返回首页 →</a></section>';
    window.scrollTo({ top: 0, behavior: "instant" });
    document.title = kind === "entrance"
      ? "次元漫游"
      : `${kind === "work" ? D.work(path[1])?.title || "作品" : games.title(kind) || { home: "发现作品", discover: "探索动画", subject: "作品资料", library: "情报站", map: "活动地图", beijing: "北京六日巡游", calendar: "活动日历", "my-topics": "我的专题", settings: "站点设置", arcade: "游戏大厅", about: "关于次元漫游" }[kind] || "次元漫游"} · 次元漫游`;
    if (kind !== "play") naturalControls();
    window.Roam.mountTitleArt(main);
    const contentPanel = ["discover", "library"].includes(kind) && $("[data-motion-panel]", main);
    if (showSources) {
      const summary = $("#about-sources > summary", main);
      summary.focus({ preventScroll: true });
      summary.scrollIntoView({ block: "start", behavior: "instant" });
    } else if (!native && !restoring && !games.has(kind) && kind !== "entrance" && (changed || !previous)) {
      const target = contentPanel || (kind === "home" ? $(".home-spotlight-copy", main)
        : kind === "map" ? $(".map-command-bar", main)
          : kind === "beijing" ? $("h1", main) : main.firstElementChild);
      const toolbarOnly = ["map", "beijing"].includes(kind);
      const discoverHistory = kind === "discover" && previous?.kind === "discover";
      if (previous) motion.reveal(target, {
        direction: nav.direction(),
        scope: discoverHistory ? "section" : toolbarOnly ? "panel" : scope,
      });
      else motion.arrive(target);
      if (discoverHistory) motion.text($("#discover-title", main), { direction: nav.direction() });
    }
    const fadeRestored = changed && restoring && !showSources && motion.canCapture(kind);
    nav.restore(main, position, fadeRestored ? () => {
      if (current === revision) motion.reveal(contentPanel || main.firstElementChild, { distance: 0, duration: 230 });
    } : undefined);
  }

  function start() {
    $(".skip-link").addEventListener("click", (event) => {
      event.preventDefault();
      $("#content").focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    menu.addEventListener("click", () => {
      const open = menu.getAttribute("aria-expanded") !== "true";
      navigation.classList.toggle("open", open);
      menu.setAttribute("aria-expanded", String(open));
      menu.setAttribute("aria-label", open ? "关闭导航" : "打开导航");
      if (open) $("a", navigation)?.focus({ preventScroll: true });
    });
    document.addEventListener("pointerdown", (event) => {
      if (!event.target.closest(".main-nav,.menu-toggle")) closeMenu();
    });
    document.addEventListener("focusin", (event) => {
      if (!event.target.closest(".main-nav,.menu-toggle")) closeMenu();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMenu(true);
    });
    window.addEventListener("hashchange", render);
    new ResizeObserver(alignIndicator).observe(navigation);
    document.fonts?.ready.then(alignIndicator);
    matchMedia("(max-width: 1100px) and (orientation: landscape) and (max-height: 560px)").addEventListener("change", () => {
      if (!menu.getClientRects().length) closeMenu();
      alignIndicator();
    });
    render();
  }
  start();
})();
