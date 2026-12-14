/* Shared, opt-in walkthrough. Examples use the current page's controls. */
(() => {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const easeOut = "cubic-bezier(.19,1,.34,1)";
  const cutoutSupport = CSS.supports("clip-path", 'path(evenodd, "M0 0H2V2H0Z")');
  const bubbleApproach = { left: [5, 0], right: [-5, 0], above: [0, 5], below: [0, -5], floating: [0, 4] };
  const bubbleGap = 22, screenInset = 14;
  let dialog, parts, session, waitingToOpen = false, frame = 0;

  function visible(selector) {
    if (!selector) return null;
    for (const candidate of [].concat(selector)) {
      const node = [...document.querySelectorAll(candidate)].find(element =>
        !element.closest("[hidden]") && element.getClientRects().length && getComputedStyle(element).visibility === "visible");
      if (node) return node;
    }
    return null;
  }

  function build() {
    dialog = document.createElement("dialog");
    dialog.className = "roam-guide";
    dialog.setAttribute("aria-labelledby", "roam-guide-title");
    dialog.setAttribute("aria-describedby", "roam-guide-note");
    dialog.innerHTML = `<div class="roam-guide-shade" aria-hidden="true" hidden></div>
      <div class="roam-guide-spot" aria-hidden="true" hidden><i></i></div>
      <div class="roam-guide-secondary" aria-hidden="true" hidden></div>
      <div class="roam-guide-panel" data-guide-panel>
        <div class="roam-guide-top"><div class="roam-guide-progress">
          <span data-guide-count aria-live="polite"></span><span class="roam-guide-track" aria-hidden="true"></span></div>
          <button type="button" data-guide-skip>跳过</button>
          <div class="roam-guide-chapter" data-guide-section hidden>
            <div class="roam-guide-chapter-name" aria-live="polite">
              <span data-guide-chapter-position></span><span data-guide-chapter></span></div>
            <button type="button" data-guide-outline-toggle aria-expanded="false" aria-controls="roam-guide-outline" hidden>讲解目录</button>
          </div></div>
        <div class="roam-guide-copy" data-guide-copy><h2 id="roam-guide-title" tabindex="-1"></h2>
          <p id="roam-guide-note"></p></div>
        <div class="roam-guide-actions" data-guide-actions><button type="button" data-guide-back>上一步</button>
          <button type="button" data-guide-onward hidden></button>
          <button type="button" data-guide-next><span data-guide-next-label>下一步</span><span class="roam-guide-chevron" aria-hidden="true"></span></button></div>
        <ol id="roam-guide-outline" class="roam-guide-outline" aria-label="讲解目录" hidden></ol>
      </div>`;
    const one = selector => dialog.querySelector(selector);
    parts = { shade: one(".roam-guide-shade"), spot: one(".roam-guide-spot"), edge: one(".roam-guide-spot i"),
      secondary: one(".roam-guide-secondary"), panel: one("[data-guide-panel]"), count: one("[data-guide-count]"),
      section: one("[data-guide-section]"), chapterPosition: one("[data-guide-chapter-position]"),
      chapter: one("[data-guide-chapter]"), title: one("h2"), note: one("#roam-guide-note"),
      skip: one("[data-guide-skip]"), back: one("[data-guide-back]"), next: one("[data-guide-next]"), nextLabel: one("[data-guide-next-label]"),
      track: one(".roam-guide-track"), copy: one("[data-guide-copy]"), actions: one("[data-guide-actions]"),
      onward: one("[data-guide-onward]"),
      outline: one("#roam-guide-outline"), outlineToggle: one("[data-guide-outline-toggle]") };
    parts.skip.onclick = () => finish();
    parts.back.onclick = () => enter(session.index - 1);
    parts.next.onclick = () => session.index + 1 === session.steps.length ? finish() : enter(session.index + 1);
    parts.onward.onclick = continueGuide;
    parts.outlineToggle.onclick = () => showOutline(parts.outline.hidden);
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      if (parts.outline.hidden) finish();
      else showOutline(false);
    });
    dialog.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Tab") {
        const last = parts.outline.hidden ? parts.next : session.chapterButtons.at(-1);
        if (document.activeElement === (event.shiftKey ? parts.skip : last)) {
          event.preventDefault();
          (event.shiftKey ? last : parts.skip).focus();
        }
        return;
      }
      if (!parts.outline.hidden) {
        const buttons = session.chapterButtons;
        const current = buttons.indexOf(document.activeElement);
        const target = { ArrowDown: (current + 1) % buttons.length,
          ArrowUp: (current < 0 ? buttons.length - 1 : (current + buttons.length - 1) % buttons.length),
          Home: 0, End: buttons.length - 1 }[event.key];
        if (target !== undefined) {
          event.preventDefault();
          buttons[target].focus();
        }
        return;
      }
      const step = { ArrowLeft: -1, ArrowRight: 1, PageUp: -1, PageDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      if (!event.repeat) enter(session.index + step);
    });
    dialog.addEventListener("keyup", event => event.stopPropagation());
    dialog.addEventListener("paste", event => event.stopPropagation());
    document.body.append(dialog);
  }

  function showOutline(open, focus) {
    parts.outline.hidden = !open;
    parts.copy.hidden = parts.actions.hidden = open;
    parts.outlineToggle.setAttribute("aria-expanded", String(open));
    if (open) parts.outline.querySelector('[aria-current="step"]')?.focus();
    else (focus || parts.outlineToggle).focus({ preventScroll: true });
    schedule();
  }

  function renderOutline() {
    const { chapters, steps } = session;
    parts.outlineToggle.hidden = chapters.length < 2;
    parts.outlineToggle.setAttribute("aria-expanded", "false");
    parts.outline.hidden = true;
    parts.copy.hidden = parts.actions.hidden = false;
    session.chapterButtons = [];
    parts.outline.replaceChildren();
    if (chapters.length < 2) return;
    for (const [index, chapter] of chapters.entries()) {
      const first = steps.findIndex(item => item.chapter === chapter);
      const item = document.createElement("li");
      const button = document.createElement("button");
      const number = document.createElement("span");
      const title = document.createElement("span");
      button.type = "button";
      number.className = "roam-guide-outline-number";
      number.textContent = String(index + 1);
      title.textContent = chapter.title || `第 ${index + 1} 章`;
      button.append(number, title);
      button.onclick = () => {
        showOutline(false, parts.title);
        enter(first);
      };
      item.append(button);
      parts.outline.append(item);
      session.chapterButtons.push(button);
    }
  }

  function setValue(field, value, notify) {
    if (field.value === value) return;
    field.value = value;
    if (notify) field.dispatchEvent(new Event(notify, { bubbles: true }));
  }

  function fill(selector, value, notify) {
    const field = visible(selector);
    if (!field || field.disabled || field.readOnly || !field.matches("input, textarea, select") || field.type === "file") return null;
    if (field.tagName === "SELECT" && ![...field.options].some(option => option.value === value)) return null;
    if (!session.fields.has(field)) session.fields.set(field, { value: field.value, notify });
    setValue(field, value, notify);
    return field;
  }

  function reveal(selector) {
    const element = document.querySelector(selector);
    if (!element || element.tagName !== "DETAILS" || element.open) return false;
    session.disclosures.add(element);
    element.open = true;
    return true;
  }

  function rememberScroll(target) {
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const horizontal = parent.scrollWidth > parent.clientWidth && /auto|scroll|hidden/.test(style.overflowX);
      const vertical = parent.scrollHeight > parent.clientHeight && /auto|scroll|hidden/.test(style.overflowY);
      if (!horizontal && !vertical) continue;
      if (!session.scrollers.has(parent)) session.scrollers.set(parent, [parent.scrollLeft, parent.scrollTop]);
    }
  }

  function enter(index) {
    if (!session || index < 0 || index >= session.steps.length || index === session.index) return;
    const direction = Math.sign(index - session.index);
    const { step, chapter, part, size } = session.steps[index];
    const previous = session.steps[session.index];
    const chapterChanged = previous?.chapter !== chapter;
    session.demo?.stop?.();
    if (chapterChanged) {
      chapter.activate?.(controls());
      dialog.dataset.tone = document.body.classList.contains("game-mode") ? "game" :
        visible(".hub-map-page") ? "map" : "paper";
      const total = session.chapters.length;
      const number = session.chapters.indexOf(chapter);
      parts.section.hidden = !chapter.title && total < 2;
      parts.chapterPosition.textContent = total > 1 ? `第 ${number + 1}/${total} 章` : "";
      parts.chapter.textContent = chapter.title || "";
      session.chapterButtons.forEach((button, position) => {
        if (position === number) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
      });
    }
    session.index = index;
    session.anchor = null;
    if (step.reveal) reveal(step.reveal);
    const last = index + 1 === session.steps.length;
    parts.count.textContent = `第 ${part} 步，共 ${size} 步`;
    parts.track.style.setProperty("--guide-progress", String((index + 1) / session.steps.length));
    parts.title.textContent = step.title;
    setNote(step);
    showOnward(step);
    parts.copy.scrollTop = 0;
    parts.back.hidden = index === 0;
    parts.back.textContent = part === 1 && index > 0 ? "上一章" : "上一步";
    parts.nextLabel.textContent = last ? "完成" : part === size ? "下一章" : "下一步";
    parts.next.toggleAttribute("data-last", last);
    parts.title.focus({ preventScroll: true });
    for (const animation of session.copyMotion) animation.cancel();
    if (reduce.matches) session.copyMotion = [];
    else if (previous && chapterChanged) {
      const transformOrigin = direction > 0 ? "left center" : "right center";
      session.copyMotion = [parts.copy.animate([
        { opacity: .78, transformOrigin,
          transform: `perspective(640px) translate3d(${12 * direction}px, 2px, -18px) rotateY(${-18 * direction}deg)` },
        { opacity: 1, transformOrigin, transform: "perspective(580px) translate3d(0, 0, 0) rotateY(0deg)" },
      ], { duration: 320, easing: easeOut })];
    } else {
      const timing = { duration: 185, easing: easeOut, fill: "backwards" };
      session.copyMotion = [
        parts.title.animate([
          { opacity: .78, transform: `translateY(${6 * direction}px)` },
          { opacity: 1, transform: "none" },
        ], { ...timing, delay: 22 }),
        parts.note.animate([
          { opacity: .78, transform: `translateY(${4 * direction}px)` },
          { opacity: 1, transform: "none" },
        ], { ...timing, delay: 48 }),
      ];
    }
    session.demo = { fill: step.fill, run: step.run };
    // Present the new note, example and cutout in the same frame.
    cancelAnimationFrame(frame);
    measure();
  }

  function setNote(step) {
    const text = typeof step.body === "function" ? step.body() : step.body;
    if (parts.note.textContent !== text) parts.note.textContent = text;
  }

  function onwardLink(step) {
    const onward = step.onward;
    const link = onward && visible(onward.link);
    if (!link?.matches("a[href]:not([download])") || link.target && link.target !== "_self") return null;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname ||
        url.search !== location.search || !url.hash || url.hash === location.hash) return null;
    return { ...onward, link, url };
  }

  function showOnward(step) {
    const onward = onwardLink(step);
    parts.onward.hidden = !onward;
    if (onward && parts.onward.textContent !== onward.label) parts.onward.textContent = onward.label;
  }

  function continueGuide() {
    if (!session) return;
    const { step } = session.steps[session.index];
    const onward = onwardLink(step);
    if (!onward) return;
    const { link, url, ready } = onward;
    const trigger = session.trigger;
    finish();
    const abort = new AbortController();
    let timer, frame = 0;
    const observer = new MutationObserver(waitForView);
    function stop() {
      abort.abort();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
    }
    function waitForView() {
      if (!frame) frame = requestAnimationFrame(resume);
    }
    function resume() {
      frame = 0;
      if (session) return stop();
      if (!visible(typeof ready === "function" ? ready(url) : ready)) return;
      const nextTrigger = visible("button[data-page-guide]");
      if (!nextTrigger) return;
      stop();
      open(nextTrigger);
    }
    observer.observe(document.querySelector("main") || document.body, { childList: true, subtree: true,
      attributes: true, attributeFilter: ["hidden", "class"] });
    addEventListener("hashchange", waitForView, { signal: abort.signal });
    for (const event of ["pointerdown", "keydown", "pagehide"])
      addEventListener(event, stop, { once: true, capture: true, signal: abort.signal });
    timer = setTimeout(stop, 12000);
    if (link.isConnected) link.click();
    else window.RoamNavigation.go(url.href, trigger);
  }

  function controls() {
    return { visible, reveal, fill, fields: session.fields, once: session.performed,
      cleanup: session.cleanup, signal: session.abort.signal };
  }

  function playDemo() {
    const demo = session.demo;
    if (demo.fill) {
      const { target, value, notify } = demo.fill;
      const field = fill(target, value, notify);
      if (field) demo.fill = null;
    }
    if (!demo.run) return;
    const stop = demo.run(controls());
    if (stop === false) return;
    demo.run = null;
    if (typeof stop === "function") demo.stop = stop;
  }

  function anchorMoving(anchor) {
    const { arrivals } = session;
    for (let node = anchor; node && node !== document.body; node = node.parentElement) {
      for (const arrival of node.getAnimations()) {
        if (arrival.playState !== "running" || !Number.isFinite(arrival.effect?.getComputedTiming().endTime)) continue;
        if (!arrivals.has(arrival)) arrivals.set(arrival, arrival.effect.getKeyframes().some(frame =>
          Object.keys(frame).some(key => /^(transform|translate|rotate|scale|width|height|top|left|right|bottom|inset|gridTemplate|padding|margin)/.test(key))));
        if (arrivals.get(arrival)) return true;
      }
    }
    return false;
  }

  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(value, maximum));
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const bounds = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });

  function clearCompanionEdge(box, occupied) {
    if (!box || !overlap(box, occupied)) return box;
    const { left, top, right, bottom } = box, width = right - left, height = bottom - top;
    const portions = [
      bounds(left, top, occupied.left - left, height),
      bounds(occupied.right, top, right - occupied.right, height),
      bounds(left, top, width, occupied.top - top),
      bounds(left, occupied.bottom, width, bottom - occupied.bottom),
    ];
    const area = part => overlap(part, part);
    portions.sort((a, b) => area(b) - area(a));
    return area(portions[0]) >= width * height * .9 ? portions[0] : null;
  }

  function clippingParents(anchor, explicit) {
    const parents = [];
    for (let node = anchor.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      const x = node === explicit || /^(auto|scroll|hidden|clip)$/.test(style.overflowX);
      const y = node === explicit || /^(auto|scroll|hidden|clip)$/.test(style.overflowY);
      if (x || y) parents.push({ node, x, y });
    }
    return parents;
  }

  function clippedViewport(viewport, parents) {
    const clip = { ...viewport };
    for (const { node, x, y } of parents) {
      const box = node.getBoundingClientRect();
      if (x) {
        clip.left = Math.max(clip.left, box.left);
        clip.right = Math.min(clip.right, box.right);
      }
      if (y) {
        clip.top = Math.max(clip.top, box.top);
        clip.bottom = Math.min(clip.bottom, box.bottom);
      }
    }
    return clip;
  }

  function highlightBounds(rect, clip, edge, pad = 6) {
    if (!rect) return null;
    const left = Math.max(clip.left, rect.left), top = Math.max(clip.top, rect.top);
    const right = Math.min(clip.right, rect.right), bottom = Math.min(clip.bottom, rect.bottom);
    if (right - left < 1 || bottom - top < 1) return null;
    return { left: Math.max(edge.left, left - pad), top: Math.max(edge.top, top - pad),
      right: Math.min(edge.right, right + pad), bottom: Math.min(edge.bottom, bottom + pad) };
  }

  function paintFocus(focus, secondary, background) {
    const move = (element, box) => {
      element.hidden = !box;
      if (!box) return;
      const { left, top, right, bottom } = box;
      element.style.width = `${right - left}px`;
      element.style.height = `${bottom - top}px`;
      element.style.transform = `translate3d(${left}px,${top}px,0)`;
    };
    move(parts.spot, focus);
    move(parts.secondary, secondary);
    if (!cutoutSupport || !focus) {
      parts.shade.hidden = true;
      dialog.removeAttribute("data-cutouts");
      return;
    }
    const hole = ({ left, top, right, bottom }) => {
      const radius = Math.min(12, (right - left) / 2, (bottom - top) / 2);
      return [
        `M${left + radius} ${top}H${right - radius}`,
        `Q${right} ${top} ${right} ${top + radius}V${bottom - radius}`,
        `Q${right} ${bottom} ${right - radius} ${bottom}H${left + radius}`,
        `Q${left} ${bottom} ${left} ${bottom - radius}V${top + radius}`,
        `Q${left} ${top} ${left + radius} ${top}Z`,
      ].join("");
    };
    const cuts = hole(focus) + (secondary ? hole(secondary) : "") + (background ? hole(background) : "");
    const shape = `path(evenodd,"M0 0H${dialog.clientWidth}V${dialog.clientHeight}H0Z${cuts}")`;
    if (session.focusPath !== shape) {
      parts.shade.style.clipPath = shape;
      session.focusPath = shape;
    }
    parts.shade.hidden = false;
    dialog.setAttribute("data-cutouts", "");
  }

  function place(spot, obstacles, viewport, panelWidth, panelHeight) {
    const minX = viewport.left + screenInset, minY = viewport.top + screenInset;
    const maxX = viewport.right - screenInset - panelWidth, maxY = viewport.bottom - screenInset - panelHeight;
    const centerX = (spot.left + spot.right - panelWidth) / 2;
    const centerY = (spot.top + spot.bottom - panelHeight) / 2;
    const oldSide = session.position?.side;
    let best;
    function consider(x, y, side, displacement = 0) {
      if (x < minX || x > maxX || y < minY || y > maxY) return;
      const rect = bounds(x, y, panelWidth, panelHeight);
      const cover = obstacles.reduce((total, rectToAvoid) => total + overlap(rect, rectToAvoid), 0);
      const highlight = overlap(rect, spot);
      const clear = !highlight && !cover;
      const score = highlight * 16 + cover * 4 + displacement + (oldSide && side !== oldSide ? 18 : 0);
      if (!best || (clear && !best.clear) || (clear === best.clear && score < best.score)) best = { x, y, side, score, clear };
    }
    function along(fixed, side, horizontal) {
      const size = horizontal ? panelHeight : panelWidth;
      const limit = horizontal ? maxY : maxX;
      const axis = horizontal ? centerY : centerX;
      const positions = [axis, ...obstacles.flatMap(rect => horizontal
        ? [rect.top - bubbleGap - size, rect.bottom + bubbleGap]
        : [rect.left - bubbleGap - size, rect.right + bubbleGap])];
      for (const position of positions) {
        const start = clamp(position, horizontal ? minY : minX, limit);
        consider(horizontal ? fixed : start, horizontal ? start : fixed, side, Math.abs(start - axis));
      }
    }
    along(spot.right + bubbleGap, "right", true);
    along(spot.left - bubbleGap - panelWidth, "left", true);
    along(spot.bottom + bubbleGap, "below", false);
    along(spot.top - bubbleGap - panelHeight, "above", false);
    if (best?.clear) return best;
    // A clear corner or the space past a control can be better than an attached bubble.
    const edges = [spot, ...obstacles];
    const xs = [minX, maxX, ...edges.flatMap(rect => [rect.left - panelWidth - 8, rect.right + 8])];
    const ys = [minY, maxY, ...edges.flatMap(rect => [rect.top - panelHeight - 8, rect.bottom + 8])];
    for (const horizontal of xs) {
      const x = clamp(horizontal, minX, maxX);
      for (const vertical of ys) {
        const y = clamp(vertical, minY, maxY);
        consider(x, y, "floating", bubbleGap + Math.abs(centerX - x) + Math.abs(centerY - y));
      }
    }
    return best || { x: minX, y: minY, side: "floating" };
  }

  function placeBubble(next, avoid, focus, following, width, height) {
    const { panel } = parts;
    const { side } = next;
    const x = Math.round(next.x), y = Math.round(next.y);
    const previous = session.position;
    const samePosition = previous?.x === x && previous.y === y && previous.side === side;
    const running = session.bubbleMotion?.playState === "running";
    if (samePosition && !running) return;
    const blockers = focus ? [focus, ...avoid] : avoid;
    const current = panel.getBoundingClientRect();
    const swept = { left: Math.min(current.left, x), top: Math.min(current.top, y),
      right: Math.max(current.right, x + width), bottom: Math.max(current.bottom, y + height) };
    const clear = !blockers.some(rect => overlap(swept, rect));
    if (samePosition && clear && !following) return;
    const animate = !following && !reduce.matches;
    const glide = animate && focus && previous?.side === side && clear;
    const from = glide ? getComputedStyle(panel).transform : null;
    const to = `translate3d(${x}px,${y}px,0)`;
    session.bubbleMotion?.cancel();
    panel.dataset.side = side;
    panel.style.transform = to;
    if (glide) session.bubbleMotion = panel.animate([{ transform: from }, { transform: to }], { duration: 240, easing: easeOut });
    else if (animate) {
      const [dx, dy] = bubbleApproach[side];
      const entry = bounds(x + dx, y + dy, width, height);
      const approach = blockers.some(rect => overlap(entry, rect)) ? to : `translate3d(${entry.left}px,${entry.top}px,0)`;
      session.bubbleMotion = panel.animate([{ opacity: .88, transform: `${approach} scale(.982)` },
        { opacity: 1, transform: to }], { duration: 225, easing: easeOut });
    }
    session.position = { x, y, side };
  }

  function measure() {
    frame = 0;
    if (!session) return;
    playDemo();
    const { panel, edge: focusEdge } = parts;
    const { clientWidth, clientHeight } = document.documentElement;
    const visual = window.visualViewport;
    const width = Math.min(clientWidth, visual?.width ?? clientWidth);
    const height = Math.min(clientHeight, visual?.height ?? clientHeight);
    const viewport = bounds(visual?.offsetLeft || 0, visual?.offsetTop || 0, width, height);
    const size = `${width}/${height}`;
    const resized = session.size !== size;
    if (resized) {
      panel.style.setProperty("--guide-width", `${width - 2 * screenInset}px`);
      panel.style.setProperty("--guide-height", `${height - 2 * screenInset}px`);
      session.size = size;
    }
    const { step } = session.steps[session.index];
    if (typeof step.body === "function") setNote(step);
    if (step.onward) showOnward(step);
    const anchor = visible(step.target);
    const explicit = step.clipTo && anchor?.closest(step.clipTo);
    const companion = cutoutSupport && visible(step.also);
    const scene = visible(step.keepVisible);
    if (resized || anchor !== session.anchor) panel.style.removeProperty("--guide-card-width");
    if (resized || anchor !== session.measuredAnchor || explicit !== session.explicitClip ||
        companion !== session.measuredCompanion || scene !== session.measuredScene) {
      session.measuredAnchor = anchor;
      session.explicitClip = explicit;
      session.parents = anchor ? clippingParents(anchor, explicit) : [];
      session.measuredCompanion = companion;
      session.companionParents = companion ? clippingParents(companion) : [];
      session.measuredScene = scene;
      session.sceneParents = scene ? clippingParents(scene) : [];
      session.sizeObserver.disconnect();
      session.sizeObserver.observe(panel);
      if (anchor) session.sizeObserver.observe(anchor);
      if (anchor?.parentElement) session.sizeObserver.observe(anchor.parentElement);
      if (companion) session.sizeObserver.observe(companion);
      if (scene) session.sizeObserver.observe(scene);
      for (const { node } of session.parents) session.sizeObserver.observe(node);
    }
    const following = !reduce.matches && (anchorMoving(anchor) || anchorMoving(companion));
    dialog.toggleAttribute("data-following", following);
    if (following) schedule();
    const insetViewport = bounds(viewport.left + 3, viewport.top + 3, width - 6, height - 6);
    let clip = clippedViewport(insetViewport, session.parents || []);
    let rect = anchor?.getBoundingClientRect();
    if (!explicit && rect && anchor !== session.anchor &&
        (rect.bottom <= clip.top || rect.top >= clip.bottom || rect.right <= clip.left || rect.left >= clip.right ||
         rect.height < height - 16 && (rect.top < clip.top || rect.bottom > clip.bottom))) {
      rememberScroll(anchor);
      anchor.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      rect = anchor.getBoundingClientRect();
      clip = clippedViewport(insetViewport, session.parents);
    }
    session.anchor = anchor;
    let { offsetWidth: panelWidth, offsetHeight: panelHeight } = panel;
    const focus = highlightBounds(rect, clip, explicit ? clip : insetViewport);
    if (!focus) {
      paintFocus(null, null);
      dialog.dataset.anchor = "none";
      placeBubble({ x: viewport.left + (width - panelWidth) / 2, y: viewport.top + (height - panelHeight) / 2,
        side: "floating" }, [], null, following, panelWidth, panelHeight);
      return;
    }
    const { left: x, top: y, right, bottom } = focus;
    const avoid = (step.avoid || []).map(selector => visible(selector)?.getBoundingClientRect()).filter(Boolean);
    const sceneBounds = scene && highlightBounds(scene.getBoundingClientRect(),
      clippedViewport(insetViewport, session.sceneParents), insetViewport, 0);
    if (sceneBounds) avoid.push(sceneBounds);
    let secondary = companion && highlightBounds(companion.getBoundingClientRect(),
      clippedViewport(insetViewport, session.companionParents), insetViewport, 5);
    secondary = clearCompanionEdge(secondary, focus);
    if (secondary) avoid.push(secondary);
    let next = place(focus, avoid, viewport, panelWidth, panelHeight);
    if (!next.clear && !following) {
      const originalWidth = panel.style.getPropertyValue("--guide-card-width");
      const sideWidths = new Set([focus, ...avoid].map(box => Math.floor(
        Math.max(box.left - viewport.left, viewport.right - box.right) - bubbleGap - screenInset)));
      for (const sideWidth of sideWidths) {
        if (sideWidth < 248 || sideWidth >= panelWidth) continue;
        panel.style.setProperty("--guide-card-width", `${sideWidth}px`);
        const compact = place(focus, avoid, viewport, panel.offsetWidth, panel.offsetHeight);
        if (!compact.clear) continue;
        next = compact;
        ({ offsetWidth: panelWidth, offsetHeight: panelHeight } = panel);
        break;
      }
      if (!next.clear) panel.style.setProperty("--guide-card-width", originalWidth);
    }
    secondary = clearCompanionEdge(secondary, bounds(next.x, next.y, panelWidth, panelHeight));
    let background = clearCompanionEdge(sceneBounds, focus);
    if (secondary) background = clearCompanionEdge(background, secondary);
    const { side } = next;
    const horizontal = side === "right" || side === "left";
    const crossStart = horizontal ? y : x, crossEnd = horizontal ? bottom : right;
    const bubbleEdge = horizontal ? next.y : next.x;
    const tip = clamp((crossStart + crossEnd) / 2 - bubbleEdge, 23, (horizontal ? panelHeight : panelWidth) - 23);
    const tipPosition = bubbleEdge + tip;
    panel.toggleAttribute("data-detached-tip", side !== "floating" && (tipPosition < crossStart || tipPosition > crossEnd));
    dialog.dataset.anchor = "target";
    panel.style.setProperty("--guide-tip", `${Math.round(tip)}px`);
    paintFocus(focus, secondary, background);
    placeBubble(next, avoid, focus, following, panelWidth, panelHeight);
    if (session.accentStep !== session.index && !following) {
      session.accentStep = session.index;
      session.focusMotion?.cancel();
      if (!reduce.matches) session.focusMotion = focusEdge.animate([
        { opacity: .15, scale: .965 },
        { opacity: 1, scale: 1, offset: .46 },
        { opacity: .4, scale: 1 },
      ], { duration: 370, easing: easeOut });
    }
  }

  function schedule() {
    if (session && !frame) frame = requestAnimationFrame(measure);
  }

  function finish({ navigating = false } = {}) {
    const active = session;
    if (!active) return;
    session = null;
    active.demo?.stop?.();
    active.abort.abort();
    active.observer.disconnect();
    active.sizeObserver.disconnect();
    for (const animation of active.copyMotion) animation.cancel();
    active.bubbleMotion?.cancel();
    active.focusMotion?.cancel();
    cancelAnimationFrame(frame);
    frame = 0;
    dialog.removeAttribute("data-following");
    dialog.close();
    document.dispatchEvent(new Event("roam-guide-close"));
    for (const [field, original] of active.fields) {
      if (field.isConnected) setValue(field, original.value, navigating ? undefined : original.notify);
    }
    for (const callback of active.cleanup) callback({ navigating });
    for (const element of active.disclosures) if (element.isConnected) element.open = false;
    if (!navigating) {
      for (const [scroller, [left, top]] of active.scrollers) scroller.scrollTo({ left, top, behavior: "instant" });
      active.trigger.focus({ preventScroll: true });
    }
  }

  function open(trigger) {
    if (session || waitingToOpen) return;
    const update = window.RoamPageMotion?.prepareGuide?.();
    if (update) {
      const currentEntry = () => window.navigation?.currentEntry?.key ?? location.pathname + location.hash.split("?")[0];
      const entry = currentEntry();
      waitingToOpen = true;
      update.then(() => {
        waitingToOpen = false;
        if (trigger.isConnected && currentEntry() === entry) open(trigger);
      });
      return;
    }
    const content = window.RoamGuideContent;
    const source = trigger.closest("dialog[open]");
    const chapters = content.chapters?.(source) || [{ steps: content.current(source) }];
    const steps = chapters.flatMap(chapter => {
      const available = chapter.steps.filter(step =>
        (!step.onlyWhen || step.onlyWhen()) && (!step.optional || chapter.activate || visible(step.target)));
      return available.map((step, index) => ({ step, chapter, part: index + 1, size: available.length }));
    });
    if (!steps.length) return;
    const availableChapters = [...new Set(steps.map(({ chapter }) => chapter))];
    if (!dialog) build();
    const abort = new AbortController();
    const observer = new MutationObserver(schedule), sizeObserver = new ResizeObserver(schedule);
    const main = document.querySelector("main");
    const changes = { subtree: true, childList: true, attributes: true,
      attributeFilter: ["hidden", "open", "disabled", "aria-expanded", "aria-busy", "class", "data-state", "data-pending", "data-map-scene-change", "data-guide-month"] };
    if (main) observer.observe(main, changes);
    if (source && !main?.contains(source)) observer.observe(source, changes);
    session = { trigger, steps, chapters: availableChapters, index: -1, abort, observer, sizeObserver,
      fields: new Map(), copyMotion: [], disclosures: new Set(), performed: new Set(), arrivals: new WeakMap(),
      cleanup: [], scrollers: new Map([[window, [scrollX, scrollY]]]) };
    const listen = { signal: abort.signal };
    source?.addEventListener("close", () => finish({ navigating: true }), listen);
    document.addEventListener("roam-guide-layout", schedule, listen);
    addEventListener("resize", schedule, listen);
    addEventListener("scroll", schedule, { ...listen, capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", schedule, listen);
    window.visualViewport?.addEventListener("scroll", schedule, { ...listen, passive: true });
    reduce.addEventListener("change", () => {
      if (reduce.matches) {
        for (const animation of session.copyMotion) animation.cancel();
        session.bubbleMotion?.cancel();
        session.focusMotion?.cancel();
      }
      schedule();
    }, listen);
    addEventListener("hashchange", () => finish({ navigating: true }), listen);
    addEventListener("popstate", () => finish({ navigating: true }), listen);
    dialog.toggleAttribute("data-connected", availableChapters.length > 1);
    parts.track.style.setProperty("--guide-step-count", String(steps.length));
    dialog.dataset.anchor = "none";
    paintFocus(null, null);
    renderOutline();
    dialog.showModal();
    document.dispatchEvent(new Event("roam-guide-open"));
    enter(Math.max(0, steps.findIndex(({ chapter }) => chapter.startsHere)));
  }

  document.addEventListener("click", event => {
    const trigger = event.target.closest("[data-page-guide]");
    if (trigger) open(trigger);
  });

  function connectPreviews(container, isCurrent, mount) {
    const live = container.firstElementChild;
    let views, shown;

    function restore({ navigating } = {}) {
      if (!views) return;
      if (!navigating && !live.isConnected && container.isConnected) container.replaceChildren(live);
      for (const { dispose } of views.values()) dispose();
      views = null;
      shown = null;
    }

    function show(page) {
      if (page.isConnected) return;
      container.replaceChildren(page);
      if (reduce.matches || innerWidth < 1000) return;
      page.querySelector(".editorial-title")?.animate([
        { opacity: .7, transform: "perspective(640px) translateY(6px) rotateX(-7deg)" },
        { opacity: 1, transform: "none" },
      ], { duration: 235, easing: easeOut });
    }

    live.addEventListener("roam-guide-preview", ({ detail: { view, signal, cleanup, demo } }) => {
      if (signal.aborted) return;
      if (!demo && isCurrent(view) && shown !== view) {
        show(live);
        shown = null;
        return;
      }
      if (!views) {
        views = new Map();
        cleanup.push(restore);
      }
      if (!views.has(view)) {
        // A separate panel keeps the live draft and pending results intact.
        const host = document.createElement("div");
        const dispose = mount(host, view);
        const page = host.firstElementChild;
        page.setAttribute("data-guide-preview", "");
        window.Roam.mountTitleArt(page);
        views.set(view, { page, dispose });
      }
      show(views.get(view).page);
      shown = view;
    });

    return () => restore({ navigating: true });
  }

  window.RoamPageGuide = { active: () => Boolean(session), connectPreviews };
})();
