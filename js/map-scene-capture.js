/* Transfer a local satellite view from the public venue map to the classifier. */
(() => {
  "use strict";
  const frameSize = 512;

  function link(event) {
    const context = new URLSearchParams({
      event: event.id,
      city: event.city,
      venue: event.venue,
      country: event.country || "中国",
    });
    return "insights/?" + context + "#land-cover";
  }

  function frame(map, point) {
    const { width, height } = map.getSize();
    const side = Math.min(width, height, frameSize);
    const { x, y } = map.pointToPixel(point);
    if (![side, x, y].every(Number.isFinite) || side < 64 || x < 0 || x > width || y < 0 || y > height) return null;
    const offset = (value, length) => Math.max(0, Math.min(length - side, value - side / 2));
    return { width, height, left: offset(x, width), top: offset(y, height), side };
  }

  async function satelliteImage(map, point) {
    const region = frame(map, point);
    if (!region) throw new Error("场馆未进入卫星视图");
    const source = await map.getMapScreenshot();
    if (typeof source !== "string" || !source.startsWith("data:image/")) {
      throw new Error("卫星影像暂未准备好");
    }
    const image = new Image();
    image.src = source;
    await image.decode();
    const scaleX = image.naturalWidth / region.width;
    const scaleY = image.naturalHeight / region.height;
    const size = Math.round(Math.min(region.side * scaleX, region.side * scaleY, frameSize));
    if (size < 64) throw new Error("卫星影像暂未准备好");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d", { alpha: false });
    context.imageSmoothingQuality = "high";
    context.drawImage(
      image, region.left * scaleX, region.top * scaleY, region.side * scaleX, region.side * scaleY,
      0, 0, size, size,
    );
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set();
    for (let i = 0; i < pixels.length && colors.size < 24; i += 196) {
      colors.add(pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2]);
    }
    if (colors.size < 24) throw new Error("卫星影像仍在加载");
    return canvas.toDataURL("image/jpeg", 0.84);
  }

  async function transfer(map, event, point, current) {
    let failure;
    for (const pause of [0, 900, 1800]) {
      if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
      if (!current()) return false;
      let url;
      try { url = await satelliteImage(map, point); }
      catch (error) { failure = error; continue; }
      if (!current()) return false;
      sessionStorage.setItem("roam.land-cover.capture", JSON.stringify({ event: event.id, url }));
      return true;
    }
    throw failure;
  }

  window.RoamMapSceneCapture = { link, frame, transfer };
})();
