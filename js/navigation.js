/* Keep a contextual return link for journeys between features in this tab. */
(() => {
  "use strict";
  const A = window.Roam;
  const root = new URL("../", document.currentScript.src);
  const handoffKey = "roam.navigation-handoff";
  const indexKey = "roamNavigationIndex";
  let entryIndex, indexCounter = 0, direction = 1;
  const titles = {
    home: "首页", entrance: "封面", discover: "探索动画", work: "作品专题",
    subject: "作品资料", library: "情报站", map: "活动地图", calendar: "活动日历",
    beijing: "北京六日行程", about: "关于我们", arcade: "游戏大厅", "my-topics": "我的专题", settings: "站点设置",
  };
  const toolTitles = Object.freeze({
    tools: "漫游助手", ai: "查活动公告", characters: "识别角色", geoai: "地点与路线",
    "land-cover": "场馆影像", images: "整理图片", events: "活动分布", news: "公告统计",
  });
  const outlet = document.querySelector("[data-route-context]");
  const back = outlet?.querySelector("a");

  function screen(value) {
    const url = new URL(value, root);
    if (url.origin !== root.origin || url.protocol !== root.protocol) return null;
    const hash = url.hash.slice(1);
    if (["insights/", "insights/index.html"].some((path) => url.pathname === new URL(path, root).pathname)) {
      if (hash && !Object.hasOwn(toolTitles, hash)) return null;
      return { url, family: "tools", title: toolTitles[hash || "tools"] };
    }
    if (![root.pathname, new URL("index.html", root).pathname].includes(url.pathname)) return null;
    const match = /^\/?([^/?]*)/.exec(hash);
    const name = match[1] || (hash || url.href.endsWith("#/") ? "home" : "entrance");
    if (!Object.hasOwn(titles, name)) return null;
    const params = new URLSearchParams(hash.split("?")[1]);
    const title = name === "about" && params.get("panel") === "sources" ? "公开资料来源" : name === "discover" ? {
      search: "搜索结果", popular: "动画热榜", topics: "作品专题", saved: "我的片单", characters: "角色搜索",
      season: "新番时间表",
    }[params.get("mode")] : "";
    const family = ["subject", "work"].includes(name) ? "work" : name;
    return { url, family, title: title || titles[name] };
  }

  function characterOrigin(own) {
    if (own?.family !== "tools" || own.url.hash !== "#characters") return null;
    const work = A.D.work(own.url.searchParams.get("work"));
    if (!work) return null;
    const person = own.url.searchParams.get("person") || "";
    const fromPerson = /^[a-z0-9-]{1,40}$/.test(person);
    const params = new URLSearchParams(fromPerson ? { panel: "cast", person } : { panel: "gallery" });
    return {
      url: new URL("index.html#/work/" + work.id + "?" + params, root),
      title: fromPerson ? "人物专题" : "作品剧照",
    };
  }

  function handoff(next) {
    try { sessionStorage.setItem(handoffKey, JSON.stringify(next)); } catch {}
  }

  function consumeHandoff() {
    try {
      const value = JSON.parse(sessionStorage.getItem(handoffKey));
      sessionStorage.removeItem(handoffKey);
      if (value?.target === location.href && Date.now() - value.time < 30000) return value.context;
    } catch {}
    return null;
  }

  function enter() {
    const context = consumeHandoff();
    if (context) history.replaceState({ ...history.state, roamReturn: context }, "");
    let next = history.state?.[indexKey];
    if (!Number.isSafeInteger(next) || next < 1) {
      next = ++indexCounter;
      history.replaceState({ ...history.state, [indexKey]: next }, "");
    }
    indexCounter = Math.max(indexCounter, next);
    const browserIndex = window.navigation?.currentEntry?.index;
    const current = Number.isInteger(browserIndex) && browserIndex >= 0 ? browserIndex : next;
    if (entryIndex !== undefined && entryIndex !== current) direction = Math.sign(current - entryIndex);
    entryIndex = current;
    if (!back) return;
    const own = screen(location.href);
    const from = own && (screen(history.state?.roamReturn?.from || "about:blank") || characterOrigin(own));
    const show = !!from || own?.family === "tools";
    outlet.hidden = !show;
    document.body.classList.toggle("has-route-return", show);
    if (!show) return;
    back.href = from?.url.href || new URL("#/", root).href;
    back.innerHTML = `${A.icon("left")}<span>返回${from?.title || "首页"}</span>`;
  }

  function positionScope(region, main) {
    if (region === "header") return document.querySelector(".site-header, .lab-masthead");
    if (region === "footer") return document.querySelector("footer");
    if (region === "context") return outlet;
    return main;
  }

  function matchingLinks(scope, href) {
    return [...(scope?.querySelectorAll("a[href]") || [])]
      .filter((element) => element.getAttribute("href") === href);
  }

  function rememberPosition(trigger, { keepScroll = false } = {}) {
    const region = trigger?.closest("footer") ? "footer"
      : trigger?.closest("[data-route-context]") ? "context"
      : trigger?.closest(".site-header, .lab-masthead") ? "header" : "content";
    const link = trigger?.getAttribute("href") || "";
    const scope = positionScope(region, document.querySelector("#content, main"));
    const occurrence = link ? matchingLinks(scope, link).indexOf(trigger) : -1;
    history.replaceState({ ...history.state, roamPosition: {
      address: location.href, scroll: window.scrollY, link, occurrence,
      control: trigger?.id || "", region,
      fallback: trigger?.closest("[data-return-focus]")?.dataset.returnFocus || "",
      offset: keepScroll ? undefined : trigger?.getBoundingClientRect().top,
    } }, "");
  }

  function position() {
    const saved = history.state?.roamPosition;
    return saved && (!saved.address || saved.address === location.href) ? saved : null;
  }

  function modified(event) {
    return event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
  }

  function prepare(target, link, contextual = true) {
    const origin = screen(location.href);
    if (!origin || !target || origin.url.href === target.url.href) return;
    rememberPosition(link);
    if (!contextual) return;
    const previous = history.state?.roamReturn;
    const within = origin.family === target.family;
    if (within && !previous) return;
    const context = within ? { ...previous, steps: previous.steps + 1 } : { from: origin.url.href, steps: 1 };
    handoff({ target: target.url.href, time: Date.now(), context });
  }

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || modified(event)) return;
    const link = event.target.closest?.("a[href]");
    if (!link || link.hasAttribute("download") || link.target && link.target !== "_self") return;
    const contextual = !link.hasAttribute("data-return-home") &&
      (link.hasAttribute("data-nav-context") ||
        !link.closest(".site-header, .site-footer, .lab-masthead, .hub-back, [data-route-context]"));
    prepare(screen(link.href), link, contextual);
  });

  function go(href, trigger) {
    const target = screen(new URL(href, document.baseURI));
    if (!target) return;
    prepare(target, trigger);
    location.assign(target.url.href);
  }

  function followReturn(event) {
    const link = event.currentTarget;
    const context = history.state?.roamReturn;
    if (!modified(event) && context && Number.isInteger(context.steps) &&
        context.steps > 0 && context.steps < history.length && link.href === context.from) {
      event.preventDefault();
      rememberPosition(link);
      history.go(-context.steps);
    }
  }
  back?.addEventListener("click", followReturn);

  function pushPanel(href) {
    const context = history.state?.roamReturn;
    history.pushState(context ? { roamReturn: { ...context, steps: context.steps + 1 } } : null, "", href);
  }

  function restore(main, saved = position(), onRestored) {
    if (!saved || !main) return;
    const region = saved.region || (saved.footer ? "footer" : "content");
    const scope = positionScope(region, main) || main;
    const resource = new AbortController();
    let timer, frame = 0;
    const size = new ResizeObserver(schedule);
    const children = new MutationObserver(schedule);
    function stop() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      size.disconnect();
      children.disconnect();
      resource.abort();
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; apply(); });
    }
    function apply(final = false) {
      const control = saved.control && document.getElementById(saved.control);
      const links = saved.link ? matchingLinks(scope, saved.link) : [];
      const preferred = links[saved.occurrence];
      const link = preferred?.getClientRects().length ? preferred : links.find((element) => element.getClientRects().length);
      let target = control && scope.contains(control) && !control.matches(":disabled") && control.getClientRects().length
        ? control : link;
      if (!target && saved.fallback) {
        const fallback = document.getElementById(saved.fallback);
        if (fallback && scope.contains(fallback) && fallback.getClientRects().length) target = fallback;
      }
      let top = Math.max(0, Number(saved.scroll) || 0);
      const room = document.scrollingElement.scrollHeight - innerHeight;
      const waitsForTarget = !target && (saved.control || saved.link);
      const waitsForRoom = !(target && Number.isFinite(saved.offset)) && room < top - 2;
      if (!final && (waitsForTarget || waitsForRoom)) return;
      if (target && region === "content" && Number.isFinite(saved.offset)) {
        const bounds = target.getBoundingClientRect();
        const strip = outlet?.hidden ? 0 : outlet?.clientHeight || 0;
        const desired = Math.max(strip + 8 - Math.max(0, bounds.height - 32), Math.min(saved.offset, innerHeight - 8));
        top = scrollY + bounds.top - desired;
      }
      stop();
      window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
      target?.focus({ preventScroll: true });
      onRestored?.();
    }
    for (const event of ["pointerdown", "wheel", "keydown", "hashchange", "pagehide"])
      addEventListener(event, stop, { once: true, signal: resource.signal });
    size.observe(main);
    children.observe(scope, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden", "open"] });
    timer = setTimeout(() => apply(true), 3200);
    apply();
  }

  window.addEventListener("pageshow", (event) => { if (event.persisted) enter(); });
  window.RoamNavigation = { enter, pushPanel, rememberPosition, position, restore, go, followReturn,
    toolTitles, direction: () => direction };
})();
