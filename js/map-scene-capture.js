/* Transfer a local satellite view from the public venue map to the classifier. */
(() => {
  "use strict";

  function link(event) {
    const context = new URLSearchParams({
      event: event.id,
      city: event.city,
      venue: event.venue,
      country: event.country || "中国",
    });
    return "insights/?" + context + "#land-cover";
  }

  async function transfer(map, event) {
    const source = await map.getMapScreenshot();
    if (typeof source !== "string" || !source.startsWith("data:image/")) {
      throw new Error("卫星影像暂未准备好");
    }
    const image = new Image();
    image.src = source;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (side < 64) throw new Error("卫星影像暂未准备好");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(side, 512);
    const context = canvas.getContext("2d", { alpha: false });
    context.drawImage(
      image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height,
    );
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set();
    for (let i = 0; i < pixels.length && colors.size < 24; i += 196) {
      colors.add(pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2]);
    }
    if (colors.size < 24) throw new Error("卫星影像仍在加载");
    const url = canvas.toDataURL("image/jpeg", 0.84);
    sessionStorage.setItem("roam.land-cover.capture", JSON.stringify({ event: event.id, url }));
  }

  window.RoamMapSceneCapture = { link, transfer };
})();
