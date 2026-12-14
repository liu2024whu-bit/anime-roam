/* 海报渲染，以及从当前片单进入作品资料所需的短时预览。 */
(() => {
  "use strict";
  const { $, $$, esc, featuredPoster } = window.Roam;
  const previews = new Map();
  const validId = /^[1-9]\d{0,8}$/;
  const previewFields = ["id", "title", "original", "image", "thumbnail", "score", "date", "year", "format", "episodes"];

  function imageURL(value) {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  }

  function coverSources(item, useFeatured, { compact, detail, lookup }) {
    const byId = lookup && validId.test(String(item.id)) && navigator.onLine !== false;
    const previous = byId ? previews.get(String(item.id)) : null;
    const original = imageURL(item.image) || imageURL(previous?.image);
    const thumbnail = imageURL(item.thumbnail) || imageURL(previous?.thumbnail);
    const local = useFeatured ? featuredPoster(item.id) : null;
    const small = !detail && (navigator.connection?.saveData || (compact && (window.devicePixelRatio || 1) < 1.5));
    const candidates = [local, ...(small ? [thumbnail, original] : [original, thumbnail])];
    if (byId) {
      candidates.push(imageURL(window.RoamFeaturedPosters?.source?.(item.id)));
      if (!candidates.some(Boolean) || (!local && !navigator.connection?.saveData)) {
        const size = small ? "common" : "large";
        candidates.push(`https://api.bgm.tv/v0/subjects/${item.id}/image?type=${size}`);
      }
    }
    return [...new Set(candidates.filter(Boolean))];
  }

  function coverImage(item, useFeatured = false, options = {}) {
    const { detail = false, sources = coverSources(item, useFeatured, options) } = options;
    const [url, ...alternatives] = sources;
    const title = esc(item.title || item.name || "作品");
    return `<span class="hub-image-fallback" aria-hidden="true">${title}</span>${url
      ? `<img src="${esc(url)}"${alternatives.length ? ` data-cover-backups="${esc(JSON.stringify(alternatives))}"` : ""} referrerpolicy="no-referrer" alt="${title}" loading="${detail ? "eager" : "lazy"}"${detail ? ' fetchpriority="high"' : ""} decoding="async">`
      : ""}`;
  }

  const bound = new WeakSet();
  function bindImages(root, selector = ".hub-poster img,.hub-cast-image img") {
    $$(selector, root).forEach((img) => {
      if (bound.has(img)) return;
      bound.add(img);
      const frame = img.parentElement;
      const backups = JSON.parse(img.dataset.coverBackups || "[]");
      img.classList.toggle("cover-pending", !img.complete);
      if (frame.hasAttribute("data-art-view")) frame.disabled = !img.naturalWidth;
      function finish() {
        if (img.parentElement !== frame) return;
        frame.classList.toggle("image-unavailable", !img.naturalWidth);
        const grid = frame.closest(".search-editions");
        if (grid) updateDirectory(grid);
        if (frame.hasAttribute("data-art-view")) frame.disabled = frame.hidden = !img.naturalWidth;
        if (img.naturalWidth && img.naturalHeight) {
          const ratio = img.naturalWidth / img.naturalHeight;
          frame.classList.toggle("cover-letterbox", ratio < 0.59 || ratio > 1.1);
        }
        img.classList.remove("cover-pending");
        img.removeEventListener("error", fail);
        img.removeEventListener("load", finish);
      }
      function fail() {
        if (img.parentElement !== frame || !img.complete || img.naturalWidth) return;
        const fallback = backups.shift();
        if (!fallback) return finish();
        img.classList.add("cover-pending");
        img.src = fallback;
      }
      img.addEventListener("error", fail);
      img.addEventListener("load", finish, { once: true });
      if (img.complete) {
        if (img.naturalWidth) finish();
        else fail();
      }
    });
    for (const grid of $$(".search-editions", root)) updateDirectory(grid);
  }

  function updateDirectory(grid) {
    const missing = grid.querySelectorAll(".hub-poster.image-unavailable").length;
    grid.classList.toggle("is-directory", missing > 0 && missing * 2 >= grid.childElementCount);
  }

  // 仅在作品查询中补图。已加载的海报保持原样，换页即停止，最多同时补两张。
  function recoverSearch(frames, request, signal) {
    if (!frames.length || signal.aborted || navigator.onLine === false || navigator.connection?.saveData) return;
    const todo = frames.values();
    async function worker() {
      for (const frame of todo) {
        if (signal.aborted) return;
        const id = frame.dataset.visualSubject;
        const current = frame.querySelector("img");
        if (!frame.isConnected || !validId.test(id) || !current || current.naturalWidth) continue;
        try {
          const data = await request("/api/catalog?mode=poster&id=" + id,
            AbortSignal.any([signal, AbortSignal.timeout(3500)]));
          if (!/^https:\/\/i[012]\.hdslb\.com\/bfs\/bangumi\//.test(data?.image) ||
              data.thumbnail !== data.image + "@400w.webp" || signal.aborted || current.naturalWidth) continue;
          const img = new Image();
          img.referrerPolicy = "no-referrer";
          img.alt = current.alt;
          img.src = data.thumbnail;
          await img.decode();
          if (signal.aborted || !current.isConnected || current.naturalWidth) continue;
          current.replaceWith(img);
          bindImages(frame, "img");
          remember([{ ...previews.get(id), id: Number(id), image: data.image, thumbnail: data.thumbnail }]);
        } catch { /* 保留原图和片名，补图失败不打断检索。 */ }
      }
    }
    const timer = setTimeout(() => { worker(); worker(); }, 850);
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  }

  function viewerPose(source, opener, image) {
    const from = source.getBoundingClientRect(), to = image.getBoundingClientRect();
    const frame = opener.getBoundingClientRect();
    if (!from.width || !from.height || !to.width || !to.height) return null;
    const { objectFit, objectPosition } = getComputedStyle(source);
    const widthRatio = from.width / source.naturalWidth, heightRatio = from.height / source.naturalHeight;
    const factor = objectFit === "cover" ? Math.max(widthRatio, heightRatio) :
      Math.min(objectFit === "scale-down" ? 1 : Infinity, widthRatio, heightRatio);
    const width = source.naturalWidth * factor, height = source.naturalHeight * factor;
    const [horizontal, vertical] = objectPosition.split(" ");
    const offset = (value, free) => value?.endsWith("%") ? parseFloat(value) * free / 100 : free / 2;
    const left = from.left + offset(horizontal, from.width - width);
    const top = from.top + offset(vertical, from.height - height);
    const visible = {
      left: Math.max(left, from.left, frame.left, 0),
      right: Math.min(left + width, from.right, frame.right, innerWidth),
      top: Math.max(top, from.top, frame.top, 0),
      bottom: Math.min(top + height, from.bottom, frame.bottom, innerHeight),
    };
    if (visible.right - visible.left < 24 || visible.bottom - visible.top < 24) return null;
    const crop = [visible.top - top, left + width - visible.right, top + height - visible.bottom, visible.left - left];
    const inset = crop.map((value, index) => (value / (index % 2 ? width : height) * 100).toFixed(3) + "%");
    return {
      transform: `translate(${left - to.left}px, ${top - to.top}px) scale(${width / to.width})`,
      clipPath: `inset(${inset.join(" ")} round 5px)`,
    };
  }

  function bindViewer(root, signal) {
    root.addEventListener("click", (event) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const opener = event.target.closest("[data-art-view]");
      if (!opener || !root.contains(opener)) return;
      const source = opener.querySelector("img");
      if (!source?.naturalWidth) return;
      event.preventDefault();
      const dialog = document.createElement("dialog");
      dialog.className = "art-viewer";
      dialog.dataset.guideModal = "art-viewer";
      const title = opener.getAttribute("aria-label") || "查看封面";
      const desktop = matchMedia("(min-width: 761px) and (min-height: 480px)");
      const reduced = matchMedia("(prefers-reduced-motion: reduce)");
      dialog.setAttribute("aria-label", title);
      dialog.style.setProperty("--art-ratio", source.naturalWidth / source.naturalHeight);
      dialog.innerHTML = `<div class="art-viewer-tools"><span></span>
        <button type="button" data-original aria-pressed="false" hidden>原尺寸</button>
        <button class="page-guide-launch" type="button" data-page-guide aria-label="大图使用指引" title="使用指引"><span aria-hidden="true">?</span></button>
        <button type="button" data-close autofocus>关闭</button></div><div class="art-viewer-sheet" tabindex="0" aria-label="图片预览"></div>`;
      dialog.querySelector(".art-viewer-tools span").textContent = source.alt || title;
      const sheet = dialog.querySelector(".art-viewer-sheet"), zoom = dialog.querySelector("[data-original]");
      const closeButton = dialog.querySelector("[data-close]");
      const image = new Image();
      image.alt = source.alt || title;
      image.referrerPolicy = "no-referrer";
      image.src = source.currentSrc || source.src;
      if (opener.href === image.src) {
        const original = document.createElement("a");
        original.href = image.src;
        original.target = "_blank";
        original.rel = "noopener noreferrer";
        original.textContent = "打开原图";
        closeButton.before(original);
      }
      let animation, closing = false, pressedBackdrop = false;
      const rest = { transform: "none", clipPath: "inset(0% 0% 0% 0% round 0px)" };
      function canMove() {
        return image.animate && opener.isConnected && desktop.matches && !reduced.matches && !document.hidden &&
          image.naturalWidth && !dialog.classList.contains("actual-size");
      }
      function move(leaving) {
        const current = animation && getComputedStyle(image);
        const start = current && { transform: current.transform, clipPath: current.clipPath };
        animation?.cancel();
        const origin = canMove() && viewerPose(source, opener, image);
        if (!origin) return false;
        opener.setAttribute("data-art-previewing", "");
        dialog.dataset.artMotion = leaving ? "closing" : "opening";
        const duration = leaving ? 255 : 380;
        const flight = animation = image.animate(leaving ? [start || rest, origin] : [origin, rest], {
          duration,
          easing: leaving ? "cubic-bezier(.38,.08,.38,1)" : "cubic-bezier(.2,.72,.22,1)",
          fill: "both",
        });
        const settle = () => {
          if (animation !== flight || !dialog.open) return;
          animation = null;
          flight.cancel();
          delete dialog.dataset.artMotion;
          if (leaving) dialog.close();
        };
        flight.finished.then(settle, settle);
        return true;
      }
      function requestClose() {
        if (closing) return;
        closing = true;
        if (!move(true)) dialog.close();
      }
      function sizeControls() {
        if (!image.naturalWidth) return;
        const fits = image.naturalWidth <= sheet.clientWidth && image.naturalHeight <= sheet.clientHeight;
        if (fits) {
          dialog.classList.remove("actual-size");
          zoom.setAttribute("aria-pressed", "false");
          if (document.activeElement === zoom) closeButton.focus();
        }
        zoom.hidden = fits;
      }
      const sizeObserver = new ResizeObserver(sizeControls);
      closeButton.onclick = requestClose;
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        requestClose();
      });
      const onBackdrop = (event) => {
        const box = dialog.getBoundingClientRect();
        return event.target === dialog && (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom);
      };
      dialog.addEventListener("pointerdown", (event) => { pressedBackdrop = onBackdrop(event); });
      dialog.addEventListener("click", (event) => {
        if (pressedBackdrop && onBackdrop(event)) requestClose();
        pressedBackdrop = false;
      });
      const finishMotion = () => animation?.cancel();
      zoom.onclick = () => {
        if (closing) return;
        finishMotion();
        const actual = dialog.classList.toggle("actual-size");
        zoom.setAttribute("aria-pressed", String(actual));
        const left = actual ? (sheet.scrollWidth - sheet.clientWidth) / 2 : 0;
        const top = actual ? (sheet.scrollHeight - sheet.clientHeight) / 2 : 0;
        sheet.scrollTo(left, top);
      };
      image.onerror = () => {
        sizeObserver.disconnect();
        zoom.hidden = true;
        sheet.textContent = "这张图片暂时打不开";
      };
      image.onload = sizeControls;
      sheet.append(image);
      const close = () => dialog.close();
      dialog.addEventListener("close", () => {
        const previous = animation;
        animation = null;
        previous?.cancel();
        opener.removeAttribute("data-art-previewing");
        reduced.removeEventListener("change", finishMotion);
        desktop.removeEventListener("change", finishMotion);
        sizeObserver.disconnect();
        signal.removeEventListener("abort", close);
        dialog.remove();
        if (opener.isConnected && !signal.aborted) opener.focus({ preventScroll: true });
      }, { once: true });
      signal.addEventListener("abort", close, { once: true });
      reduced.addEventListener("change", finishMotion);
      desktop.addEventListener("change", finishMotion);
      document.body.append(dialog);
      dialog.showModal();
      sizeObserver.observe(sheet);
      move(false);
    }, { signal });
  }

  function remember(items) {
    for (const item of items) {
      const id = String(item.id);
      if (!validId.test(id)) continue;
      const saved = previews.get(id);
      const preview = Object.fromEntries(previewFields.map((key) => [key, item[key]]));
      for (const field of ["image", "thumbnail"]) preview[field] ||= saved?.[field];
      previews.delete(id);
      previews.set(id, preview);
    }
    while (previews.size > 120) previews.delete(previews.keys().next().value);
  }

  function artwork(id, incoming) {
    if (!validId.test(String(id))) return null;
    const focused = document.activeElement?.closest("[data-visual-subject], .hub-anime");
    const visible = $$(`#content [data-visual-subject="${id}"]`).filter((cover) => {
      const photo = $("img", cover);
      if (!photo || (!incoming && !photo.naturalWidth)) return false;
      const bounds = cover.getBoundingClientRect();
      return bounds.width && bounds.bottom > 0 && bounds.top < innerHeight;
    });
    return visible.find((cover) => cover === focused || focused?.contains(cover)) || visible[0] || null;
  }

  window.RoamCatalogArt = { imageURL, coverSources, coverImage, bindImages, recoverSearch, bindViewer, remember, seed: (id) => previews.get(String(id)), artwork };
})();
