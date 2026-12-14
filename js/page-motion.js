/* Coordinate view transitions and the live fallback for navigation. */
(() => {
  "use strict";
  const root = document.documentElement;
  const base = new URL("../", document.currentScript.src);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const desktopFrame = "(min-width: 980px) and (min-aspect-ratio: 11/10)";
  const wideMotion = matchMedia(desktopFrame);
  const depthPointer = matchMedia(desktopFrame + " and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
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
    root.removeAttribute("data-motion-shared-cover");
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

  function stopSnapshot() {
    const transition = currentTransition;
    currentTransition = null;
    transition?.skipTransition();
    clear();
  }

  function stop() {
    pendingUpdate = false;
    for (const animation of liveAnimations.values()) animation.cancel();
    liveAnimations.clear();
    stopSnapshot();
  }

  function prepareGuide() {
    const transition = currentTransition;
    if (!transition) return;
    // The browser's snapshot layer can cover the guide's modal dialog.
    const update = pendingUpdate ? transition.updateCallbackDone : null;
    stopSnapshot();
    return update?.catch(() => {});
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
        const targetCover = artwork(true);
        shareCover(targetCover);
        root.toggleAttribute("data-motion-shared-cover", Boolean(targetCover));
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

  function text(target, { direction = 1, delay = 0, flip = false } = {}) {
    const start = flip
      ? `perspective(260px) translateY(${direction * 8}px) rotateX(${direction * -30}deg)`
      : `translateY(${direction * 12}px)`;
    return play(target, [
      { opacity: .68, transform: start },
      { opacity: 1, transform: "none" },
    ], { duration: 285, delay, fill: "backwards", easing: "cubic-bezier(.16,1,.3,1)" }, "roam-title-entry");
  }

  function unfold(target, { hinge = "top", direction = 1, duration = 295 } = {}) {
    if (!target || reduced.matches || document.hidden || window.RoamPageGuide?.active()) return;
    if (!wideMotion.matches) return reveal(target, { direction, duration: 210, distance: 7 });
    const top = hinge === "top", side = Math.sign(direction) || 1;
    const transformOrigin = top ? "50% 0%" : hinge === "left" ? "0% 50%" : "100% 50%";
    const transform = top
      ? `perspective(920px) translate3d(0, ${side * 9}px, -25px) rotateX(${side * -10}deg)`
      : `perspective(1020px) translate3d(${side * 10}px, 0, -28px) rotateY(${hinge === "left" ? 11 : -11}deg)`;
    return play(target, [
      { opacity: .56, transform, transformOrigin },
      { opacity: .96, offset: .62 },
      { opacity: 1, transform: "none", transformOrigin },
    ], { duration, easing: "cubic-bezier(.18,.74,.28,1)" }, "roam-sheet-unfold");
  }

  function turnPicture(outgoing, direction, incoming) {
    if (!wideMotion.matches || !direction || reduced.matches || document.hidden || window.RoamPageGuide?.active()) return;
    const side = Math.sign(direction);
    const clip = (top, bottom) => side > 0
      ? `polygon(${top}% 0,100% 0,100% 100%,${bottom}% 100%)`
      : `polygon(0 0,${100 - top}% 0,${100 - bottom}% 100%,0 100%)`;
    const perspective = (x, z, angle, scale) =>
      `perspective(1320px) translate3d(${x * side}px, 0, ${z}px) rotateY(${angle * side}deg) scale(${scale})`;
    const stage = { duration: 500, easing: "cubic-bezier(.22,.73,.27,1)", fill: "both" };
    const exit = play(outgoing, [
      { opacity: 1, transform: perspective(0, 0, 0, 1) },
      { opacity: 1, offset: .4 },
      { opacity: .78, transform: perspective(-64, -50, 6.5, 1.08) },
    ], stage, "roam-picture-turn");
    const enter = play(incoming, [
      { clipPath: clip(100, 100), transform: perspective(63, -73, -9, 1.16) },
      { clipPath: clip(47, 34), offset: .33 },
      { clipPath: clip(0, 0), offset: .84 },
      { clipPath: clip(0, 0), transform: perspective(0, 0, 0, 1) },
    ], stage, "roam-picture-arrive");
    if (exit && enter) return {
      finished: Promise.all([exit.finished, enter.finished]),
      cancel() { exit.cancel(); enter.cancel(); },
    };
    exit?.cancel();
    enter?.cancel();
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

  function followPointer(surface, signal) {
    const position = { x: 0, y: 0 }, target = { x: 0, y: 0 };
    const events = { passive: true, signal };
    let pointer, resample = false, frame = 0, last = 0;
    function settle(now) {
      frame = 0;
      if (resample) {
        resample = false;
        const bounds = pointer && surface.getBoundingClientRect();
        if (bounds && pointer.x >= bounds.left && pointer.x < bounds.right &&
            pointer.y >= bounds.top && pointer.y < bounds.bottom) {
          target.x = 2 * (pointer.x - bounds.left) / bounds.width - 1;
          target.y = 2 * (pointer.y - bounds.top) / bounds.height - 1;
        } else {
          pointer = null;
          target.x = target.y = 0;
        }
      }
      const response = 1 - Math.exp(-(last ? Math.min(now - last, 50) : 16) / 85);
      last = now;
      for (const axis of ["x", "y"]) {
        const distance = target[axis] - position[axis];
        if (!distance) continue;
        const next = Math.abs(distance) < .004 ? target[axis] : position[axis] + distance * response;
        if (next) surface.style.setProperty(`--depth-${axis}`, next.toFixed(4));
        else surface.style.removeProperty(`--depth-${axis}`);
        position[axis] = next;
      }
      surface.toggleAttribute("data-depth-active", Boolean(position.x || position.y));
      frame = position.x === target.x && position.y === target.y ? 0 : requestAnimationFrame(settle);
      if (!frame) last = 0;
    }
    function schedule() {
      resample = true;
      if (!frame) frame = requestAnimationFrame(settle);
    }
    function remeasure() { if (pointer) schedule(); }
    function clearPointer() {
      pointer = null;
      resample = false;
      cancelAnimationFrame(frame);
      frame = last = 0;
      position.x = position.y = 0;
      target.x = target.y = 0;
      surface.removeAttribute("data-depth-active");
      for (const axis of ["x", "y"]) surface.style.removeProperty(`--depth-${axis}`);
    }
    function release() {
      if (!pointer) return;
      pointer = null;
      schedule();
    }
    surface.addEventListener("pointermove", event => {
      if (!depthPointer.matches || event.pointerType !== "mouse" || window.RoamPageGuide?.active()) return;
      pointer = { x: event.clientX, y: event.clientY };
      schedule();
    }, events);
    surface.addEventListener("pointerleave", release, events);
    surface.addEventListener("pointercancel", release, events);
    addEventListener("scroll", remeasure, { ...events, capture: true });
    addEventListener("resize", remeasure, events);
    document.addEventListener("roam-guide-open", clearPointer, { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) clearPointer(); }, { signal });
    depthPointer.addEventListener("change", clearPointer, { signal });
    signal.addEventListener("abort", clearPointer, { once: true });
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
      const sheet = next?.matches("[data-motion-sheet]") ? next : next?.querySelector("[data-motion-sheet]");
      if (sheet) unfold(sheet, { hinge: direction < 0 ? "right" : "left", direction });
      else reveal(next, { scope: "section", direction, duration: 295, distance: innerWidth <= 700 ? 14 : 25 });
      const title = visiblePart(container, "title");
      if (title && title.textContent.trim() !== previousTitle) text(title, {
        direction, flip: wideMotion.matches && title.hasAttribute("data-motion-title-turn"),
      });
    });
  }

  const selectedTab = ':scope > :is([aria-pressed="true"],[aria-current="page"])';

  function bindChoiceKeys(rail, { activate = false, verticalKeys = false } = {}) {
    const tabKeys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (verticalKeys) tabKeys.push("ArrowUp", "ArrowDown");
    function stepFocus(event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
          !tabKeys.includes(event.key)) return;
      const items = [...rail.querySelectorAll(":scope > :is(button:not(:disabled), a[href]):not([hidden])")];
      const index = items.indexOf(event.target);
      if (index < 0) return;
      const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
      const next = event.key === "Home" ? items[0] : event.key === "End" ? items.at(-1)
        : items[(index + step + items.length) % items.length];
      event.preventDefault();
      next.focus({ preventScroll: true });
      if (activate) next.click();
    }
    rail.addEventListener("keydown", stepFocus);
    return () => rail.removeEventListener("keydown", stepFocus);
  }

  function followTabs(rail, { keyboard = false, activate = false, verticalKeys = false } = {}) {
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
    const stopKeys = keyboard ? bindChoiceKeys(rail, { activate, verticalKeys }) : null;
    place();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      size.disconnect();
      stopKeys?.();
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
    let hasContent = document.querySelector("#content > :first-child");
    if (to === "tools") {
      const panel = document.querySelector(".lab-panel:not([hidden])");
      const name = location.hash.slice(1);
      const requested = name === "news" ? document.getElementById("ai") : document.getElementById(name);
      hasContent = panel && (!requested?.classList.contains("lab-panel") || requested === panel);
    }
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
  window.RoamPageMotion = { canCapture, change, reveal, arrive, section, text, unfold, turnPicture, sequence, bindChoiceKeys, followTabs, followPointer, prepareGuide };
})();
