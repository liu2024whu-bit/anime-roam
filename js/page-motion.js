/* Coordinate view transitions and the live fallback for navigation. */
(() => {
  "use strict";
  const root = document.documentElement;
  const base = new URL("../", document.currentScript.src);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const documentPaths = new Set([base.pathname, new URL("index.html", base).pathname]);
  const toolPaths = new Set(["insights/", "insights/index.html"].map((path) => new URL(path, base).pathname));
  const snapshotPages = new Set([
    "entrance", "home", "discover", "work", "subject", "library", "calendar", "about",
    "arcade", "my-topics", "settings", "tools", "visits", "sources",
  ]);
  const liveAnimations = new Map();
  const sharedCovers = new Set();
  let version = 0, currentTransition, pendingUpdate = false;

  function kindOf(address) {
    if (!address) return "";
    const url = new URL(address, base);
    if (url.origin !== base.origin || url.protocol !== base.protocol) return "";
    if (toolPaths.has(url.pathname)) return "tools";
    if (!documentPaths.has(url.pathname)) return "";
    return /^#\/?([^/?]*)/.exec(url.hash)?.[1] || (url.hash ? "home" : "entrance");
  }

  const canCapture = (kind) => snapshotPages.has(kind);

  function mark(scope, backward) {
    root.dataset.pageMotion = scope;
    root.toggleAttribute("data-page-backward", backward);
  }

  function clear() {
    delete root.dataset.pageMotion;
    root.removeAttribute("data-page-backward");
    for (const cover of sharedCovers) cover.removeAttribute("data-motion-cover");
    sharedCovers.clear();
  }

  function visiblePart(container, type) {
    return [...container.querySelectorAll(`[data-motion-${type}]`)]
      .find((element) => element.getClientRects().length);
  }

  function shareCover(cover) {
    if (!cover) return;
    cover.dataset.motionCover = "";
    sharedCovers.add(cover);
  }

  function stop() {
    pendingUpdate = false;
    for (const animation of liveAnimations.values()) animation.cancel();
    liveAnimations.clear();
    const transition = currentTransition;
    currentTransition = null;
    transition?.skipTransition();
    clear();
  }

  function track(transition) {
    currentTransition = transition;
    transition.ready.catch(() => {});
    function finish() {
      if (currentTransition !== transition) return;
      currentTransition = null;
      clear();
    }
    transition.finished.then(finish, finish);
  }

  function change(update, { snapshot = false, scope = "page", direction = () => 1, artwork } = {}) {
    const ticket = ++version;
    stop();
    let sourceCover;
    function apply(native) {
      if (ticket !== version) return;
      pendingUpdate = false;
      const capturing = native && currentTransition !== null;
      const result = update(capturing);
      if (capturing) mark(scope, direction() < 0);
      if (native && sourceCover) return Promise.resolve(result).then(() => {
        if (ticket !== version || !currentTransition || sourceCover.isConnected) return;
        shareCover(artwork(true));
      });
      return result;
    }
    if (!snapshot || reduced.matches || document.hidden || !document.startViewTransition) {
      return apply(false);
    }
    mark(scope, false);
    sourceCover = artwork?.(false);
    shareCover(sourceCover);
    pendingUpdate = true;
    let transition;
    try {
      transition = document.startViewTransition(() => apply(true));
    } catch {
      clear();
      return apply(false);
    }
    track(transition);
    transition.updateCallbackDone.catch((error) => console.error(error));
  }

  function play(target, frames, options, id) {
    if (reduced.matches || !target?.animate) return;
    liveAnimations.get(target)?.cancel();
    const animation = target.animate(frames, options);
    animation.id = id;
    liveAnimations.set(target, animation);
    const release = () => {
      if (liveAnimations.get(target) === animation) liveAnimations.delete(target);
    };
    animation.finished.then(release, release);
    return animation;
  }

  function reveal(target, {
    direction = 1, scope = "panel", distance = scope === "page" || scope === "cover" ? 28 : scope === "panel" ? 11 : 22,
    duration = scope === "cover" ? 405 : scope === "panel" ? 230 : 320,
  } = {}) {
    if (reduced.matches || !target?.animate) return;
    let horizontal = scope === "page" || scope === "section";
    if (horizontal && distance) {
      const bounds = target.getBoundingClientRect();
      const space = direction < 0 ? bounds.left : root.clientWidth - bounds.right;
      // Full-width surfaces still get a short entrance without creating side scroll.
      horizontal = space >= Math.min(8, distance);
      distance = horizontal ? Math.min(distance, space) : Math.min(distance, 10);
    }
    const displacement = direction * distance;
    const start = horizontal ? `translateX(${displacement}px)` : `translateY(${displacement}px)`;
    return play(target, [
      { opacity: scope === "section" ? .67 : .76, transform: start },
      { opacity: 1, transform: "none" },
    ], { duration, easing: "cubic-bezier(.22,.74,.32,1)" }, "roam-page-entry");
  }

  function text(target, { direction = 1, delay = 0 } = {}) {
    return play(target, [
      { opacity: .68, transform: `translateY(${direction * 12}px)` },
      { opacity: 1, transform: "none" },
    ], { duration: 285, delay, fill: "backwards", easing: "cubic-bezier(.16,1,.3,1)" }, "roam-title-entry");
  }

  function sequence(elements, { distance = 7, duration = 220, step = 24, limit = 6 } = {}) {
    if (reduced.matches) return;
    Array.from(elements).slice(0, limit).forEach((element, index) => {
      play(element, [
        { opacity: .64, transform: "translateY(" + distance + "px)" },
        { opacity: 1, transform: "none" },
      ], { duration, delay: index * step, fill: "backwards", easing: "cubic-bezier(.22,.74,.32,1)" }, "roam-item-entry");
    });
  }

  function section(container, update, direction = 1, rail) {
    if (!container.isConnected || pendingUpdate) return;
    const previousPanel = rail && visiblePart(container, "panel");
    const belowRail = previousPanel && previousPanel.getBoundingClientRect().top < rail.getBoundingClientRect().bottom - 2;
    const previousTitle = visiblePart(container, "title")?.textContent.trim();
    change(() => {
      update();
      const next = visiblePart(container, "panel");
      if (belowRail) {
        const distance = (next?.getBoundingClientRect().top ?? 0) - rail.getBoundingClientRect().bottom;
        if (next && distance < 0) window.scrollBy({ top: distance, behavior: "instant" });
      }
      if (!container.isConnected) return;
      reveal(next, { scope: "section", direction, duration: 295, distance: innerWidth <= 700 ? 14 : 25 });
      const title = visiblePart(container, "title");
      if (title && title.textContent.trim() !== previousTitle) text(title, { direction });
    });
  }

  const selectedTab = ':scope > :is([aria-pressed="true"],[aria-current="page"])';

  function followTabs(rail, { keyboard = false } = {}) {
    if (!rail) return () => {};
    const line = document.createElement("span");
    line.className = "roam-tab-line";
    line.setAttribute("aria-hidden", "true");
    rail.append(line);
    let selected, positioned = false, frame = 0;
    function place() {
      selected = rail.querySelector(selectedTab);
      const tab = selected?.getBoundingClientRect();
      const visible = Boolean(tab?.width);
      rail.classList.toggle("roam-tabs-motion", visible);
      line.hidden = !visible;
      line.classList.toggle("is-moving", positioned && visible);
      positioned = visible;
      if (!visible) return;
      const bounds = rail.getBoundingClientRect();
      const x = tab.left - bounds.left - rail.clientLeft + rail.scrollLeft;
      const y = tab.bottom - bounds.top - rail.clientTop + rail.scrollTop - 2;
      line.style.transform = `translate(${x}px, ${y}px) scaleX(${tab.width})`;
    }
    function queuePlace() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    }
    const changes = new MutationObserver(() => {
      if (rail.querySelector(selectedTab) !== selected) queuePlace();
    });
    changes.observe(rail, { subtree: true, attributes: true, attributeFilter: ["aria-pressed", "aria-current"] });
    const size = new ResizeObserver(queuePlace);
    size.observe(rail);
    for (const item of rail.querySelectorAll(":scope > :is(button,a)")) size.observe(item);
    function stepFocus(event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
          !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const items = [...rail.querySelectorAll(":scope > :is(button:not(:disabled), a[href]):not([hidden])")];
      const index = items.indexOf(event.target);
      if (index < 0) return;
      const step = event.key === "ArrowRight" ? 1 : -1;
      const next = event.key === "Home" ? items[0] : event.key === "End" ? items.at(-1)
        : items[(index + step + items.length) % items.length];
      event.preventDefault();
      next.focus({ preventScroll: true });
    }
    if (keyboard) rail.addEventListener("keydown", stepFocus);
    place();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      size.disconnect();
      if (keyboard) rail.removeEventListener("keydown", stepFocus);
      line.remove();
      rail.classList.remove("roam-tabs-motion");
    };
  }

  function arrive(target) {
    const activation = window.navigation?.activation;
    if (!kindOf(activation?.from?.url || document.referrer) && !history.state?.roamReturn) return;
    const returning = activation?.navigationType === "traverse" &&
      activation.entry.index < activation.from?.index;
    const ticket = version;
    requestAnimationFrame(() => {
      if (ticket === version && !currentTransition && target?.isConnected) {
        reveal(target, { scope: "page", direction: returning ? -1 : 1 });
      }
    });
  }

  function crossDocument(event, activation, arriving) {
    const transition = event.viewTransition;
    if (!transition) return;
    transition.ready.catch(() => {});
    transition.updateCallbackDone.catch(() => {});
    const from = kindOf(activation?.from?.url);
    const to = kindOf(activation?.entry?.url);
    const hasContent = to === "tools" ? document.querySelector(".lab-panel:not([hidden])") :
      document.querySelector("#content > :first-child");
    if (reduced.matches || !canCapture(from) || !canCapture(to) || arriving && !hasContent) {
      transition.skipTransition();
      return;
    }
    stop();
    const backward = activation.navigationType === "traverse" &&
      activation.entry.index < activation.from.index;
    mark("cross-document", backward);
    track(transition);
  }

  addEventListener("pageswap", (event) => crossDocument(event, event.activation, false));
  addEventListener("pagereveal", (event) => crossDocument(event, window.navigation?.activation, true));
  reduced.addEventListener("change", () => { if (reduced.matches) stop(); });
  window.RoamPageMotion = { canCapture, change, reveal, arrive, section, text, sequence, followTabs };
})();
