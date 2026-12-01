/* 海报渲染，以及从当前片单进入作品资料所需的短时预览。 */
(() => {
  "use strict";
  const { $, $$, esc } = window.Roam;
  const previews = new Map();
  const validId = /^[1-9]\d{0,8}$/;
  const previewFields = ["id", "title", "original", "image", "thumbnail", "score", "date", "year", "format", "episodes"];

  function imageURL(value) {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  }

  function coverImage(item, useFeatured = false) {
    const original = imageURL(item.image);
    const remote = imageURL(item.thumbnail) || original;
    const local = useFeatured ? window.RoamFeaturedPosters?.get(item.id) : null;
    const url = local || remote;
    const fallback = local ? remote : remote === original ? "" : original;
    const title = esc(item.title || item.name || "作品");
    return `<span class="hub-image-fallback" aria-hidden="true">${title}</span>${url
      ? `<img src="${esc(url)}"${fallback ? ` data-remote-cover="${esc(fallback)}"` : ""} referrerpolicy="no-referrer" alt="${title}" loading="lazy" decoding="async">`
      : ""}`;
  }

  function bindImages(root) {
    $$(".hub-poster img,.hub-cast-image img", root).forEach((img) => {
      img.classList.toggle("cover-pending", !img.complete);
      function finish() {
        img.parentElement?.classList.toggle("image-unavailable", !img.naturalWidth);
        img.classList.remove("cover-pending");
        img.removeEventListener("error", fail);
      }
      function fail() {
        const fallback = img.dataset.remoteCover;
        if (!fallback) return finish();
        delete img.dataset.remoteCover;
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
  }

  function remember(items) {
    for (const item of items) {
      const id = String(item.id);
      if (!validId.test(id)) continue;
      previews.delete(id);
      previews.set(id, Object.fromEntries(previewFields.map((key) => [key, item[key]])));
    }
    while (previews.size > 120) previews.delete(previews.keys().next().value);
  }

  function artwork(id, incoming) {
    if (!validId.test(String(id))) return null;
    const cover = $(`#content [data-visual-subject="${id}"]`);
    const image = cover && $("img", cover);
    if (!image || (!incoming && !image.naturalWidth)) return null;
    const bounds = cover.getBoundingClientRect();
    return bounds.width && bounds.bottom > 0 && bounds.top < innerHeight ? cover : null;
  }

  window.RoamCatalogArt = { imageURL, coverImage, bindImages, remember, seed: (id) => previews.get(String(id)), artwork };
})();
