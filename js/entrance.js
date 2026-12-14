/* The full-screen entrance composes three pieces of artwork into one poster. */
(() => {
  "use strict";
  const { esc, icon, read, save, availableImage, featuredPoster } = window.Roam;
  const coverKey = "entrance.cover";
  const modes = ["curated", "recent"];
  const coverMode = () => read(coverKey, "curated") === "recent" ? "recent" : "curated";
  const recentCover = "/api/catalog?mode=heat&view=cover";
  const localDomesticCover = "assets/media/hei-keyvisual-cover.webp";
  const illustration = "assets/media/assistant-cel-1600.webp";
  const day = 24 * 60 * 60 * 1000;

  function setCoverMode(mode) {
    if (!modes.includes(mode)) return false;
    save(coverKey, mode);
    return coverMode() === mode;
  }

  function coverCandidates(snapshot) {
    const age = Date.now() - Date.parse(snapshot?.fetchedAt);
    if (snapshot?.source !== "Bangumi" || snapshot.stale || !Array.isArray(snapshot.items) ||
        !Number.isFinite(age) || age < -60000 || age > day) return [];
    const candidates = new Map();
    for (const item of snapshot.items) {
      if (typeof item?.image !== "string") continue;
      let url;
      try { url = new URL(item.image); } catch { continue; }
      if (url.origin !== "https://lain.bgm.tv" || !url.pathname.startsWith("/pic/cover/l/") ||
          url.username || url.password || url.search || url.hash) continue;
      if (!candidates.has(url.href) || item.domestic === true) {
        candidates.set(url.href, { url: url.href, domestic: item.domestic === true });
      }
    }
    return [...candidates.values()];
  }

  async function loadArtwork(url, signal) {
    if (signal.aborted) return null;
    const image = new Image();
    image.alt = "";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.fetchPriority = "low";
    const cancel = () => image.removeAttribute("src");
    signal.addEventListener("abort", cancel, { once: true });
    image.src = url;
    try {
      await image.decode();
      const suitable = url === localDomesticCover || (image.naturalWidth >= 300 && image.naturalHeight >= 360);
      return suitable ? image : null;
    } catch {
      return null;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  async function showRecent(poster, controller) {
    const { signal } = controller;
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(recentCover, { signal });
      if (!response.ok) return;
      const candidates = coverCandidates(await response.json());
      const domestic = candidates.find(item => item.domestic);
      const additional = candidates.filter(item => item !== domestic);
      const local = additional.find(item => item.domestic);
      const overseas = additional.find(item => !item.domestic);
      const ranked = [...new Set([local, overseas, ...additional].filter(Boolean))].slice(0, 4);
      if (ranked.length < 2) return;
      const [center, ...first] = await Promise.all([
        loadArtwork(domestic?.url || availableImage(localDomesticCover) || illustration, signal)
          .then(art => art || (domestic ? loadArtwork(availableImage(localDomesticCover) || illustration, signal) : null)),
        ...ranked.slice(0, 2).map(item => loadArtwork(item.url, signal)),
      ]);
      const images = first.filter(Boolean);
      if (images.length < 2) {
        const spare = await Promise.all(ranked.slice(2).map(item => loadArtwork(item.url, signal)));
        images.push(...spare.filter(Boolean));
      }
      if (!center || images.length < 2 || signal.aborted || !poster.isConnected || coverMode() !== "recent") return;
      const [left, right] = images;
      center.className = "entrance-art-center";
      if (center.getAttribute("src") === localDomesticCover) center.classList.add("entrance-art-local");
      left.className = "entrance-art-left";
      right.className = "entrance-art-right";
      const current = poster.querySelector(".entrance-art");
      const next = document.createElement("div");
      next.className = "entrance-art entrance-art-recent";
      next.setAttribute("aria-hidden", "true");
      next.append(left, right, center);
      current.after(next);
      await Promise.allSettled(next.getAnimations().map(animation => animation.finished));
      current.remove();
    } catch {
      // The local poster remains visible during a connection or decoding failure.
    } finally {
      clearTimeout(timeout);
    }
  }

  function mount(root, animate) {
    const neZhaPoster = featuredPoster(383308);
    const rightArtwork = neZhaPoster || availableImage("assets/media/giyu-episode02-03.jpg");
    const leftWide = availableImage("assets/media/naruto-002.jpg");
    const leftArtwork = availableImage("assets/media/topic-naruto-duel-01.jpg") || leftWide;
    const center = availableImage(localDomesticCover);
    root.innerHTML = `<section class="entrance" aria-labelledby="entrance-heading"${animate ? " data-arrive" : ""}>
      <div class="entrance-art" aria-hidden="true">
        ${center && leftArtwork ? `<picture class="entrance-art-left">
          ${leftWide ? `<source media="(min-width: 761px) and (pointer: fine) and (min-aspect-ratio: 11/10)" srcset="${esc(leftWide)}">` : ""}
          <img src="${esc(leftArtwork)}" alt="" decoding="async">
        </picture>` : ""}
        ${center && rightArtwork ? `<img class="entrance-art-right${neZhaPoster ? " entrance-art-ne-zha" : ""}" src="${esc(rightArtwork)}" alt="" decoding="async">` : ""}
        <img class="entrance-art-center ${center ? "entrance-art-local" : "entrance-art-illustration"}" src="${center || illustration}" alt="" decoding="async" fetchpriority="high">
      </div>
      <div class="entrance-copy">
        <h1 id="entrance-heading">
          <picture>
            <source type="image/webp" srcset="assets/media/roam-wordmark-ink.webp" width="1280" height="339">
            <img src="assets/media/roam-wordmark.svg?v=3" alt="次元漫游" width="688" height="202" fetchpriority="high">
          </picture>
        </h1>
        <a id="enter-site" class="entrance-primary" href="#/" data-return-home>进入首页 ${icon("right")}</a>
      </div>
    </section>`;
    const art = root.querySelector(".entrance-art");
    const cover = art.querySelector(".entrance-art-center");
    const sideArt = [...art.children].filter(element => element !== cover);
    const useIllustration = () => {
      sideArt.forEach(element => { element.hidden = true; });
      cover.className = "entrance-art-center entrance-art-illustration";
      cover.src = illustration;
    };
    for (const element of sideArt) {
      const image = element.matches("img") ? element : element.querySelector("img");
      if (image.complete && !image.naturalWidth) element.hidden = true;
      else image.addEventListener("error", () => { element.hidden = true; }, { once: true });
    }
    if (cover.complete && !cover.naturalWidth) useIllustration();
    else cover.addEventListener("error", useIllustration, { once: true });
    const wordmark = root.querySelector(".entrance-copy picture");
    wordmark.querySelector("img").addEventListener("error", () => {
      wordmark.querySelector("source")?.remove();
    }, { once: true });
    const controller = new AbortController();
    window.RoamPageMotion.followPointer(root.firstElementChild, controller.signal);
    if (coverMode() === "recent") {
      const request = new AbortController();
      controller.signal.addEventListener("abort", () => request.abort(), { once: true });
      showRecent(root.firstElementChild, request);
    }
    return () => controller.abort();
  }

  window.RoamEntrance = { mount, coverMode, setCoverMode };
})();
