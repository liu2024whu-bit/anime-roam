/* 每张海报只有一段短动效。尺寸以画面宽度为准，离开大厅后不留计时器。 */
(() => {
  "use strict";
  const drift = (x, y, angle, roll = 0) =>
    `translate3d(${x}px, ${y}px, 0) rotate(${angle}deg) rotateX(${roll}deg)`;

  function play(scene) {
    if (!scene || scene.querySelector(".arcade-air") || !scene.dataset.sceneSource) return;
    const game = scene.dataset.game;
    const width = scene.clientWidth, height = scene.clientHeight;
    if (width < 550 || height < 300) return;
    const field = document.createElement("div");
    field.className = "arcade-air";
    field.setAttribute("aria-hidden", "true");
    scene.append(field);
    const tracks = [];
    function cue(className, x, y, size, frames, duration, delay) {
      const part = document.createElement("i");
      part.className = className;
      part.style.left = x + "%";
      part.style.top = y + "%";
      part.style.fontSize = size + "px";
      field.append(part);
      tracks.push(part.animate(frames, { duration, delay, easing: "linear" }).finished);
    }
    if (game === "tower") {
      // 远近两层山脊之间，后排的鸟稍慢一些。
      const flock = [[0,0,1], [-4,2,.72], [-7,4,.85], [-9,-1,.64], [-13,2,.57]];
      for (const [dx, dy, scale] of flock) {
        const span = width * (.32 + .12 * scale);
        cue("arcade-swift", 39 + dx, 14 + dy, 16 * scale, [
          { opacity: 0, transform: drift(0, 0, -12) },
          { opacity: .85, offset: .16 },
          { transform: drift(span * .58, -height * .065, -4), offset: .58 },
          { opacity: .72, offset: .82 },
          { opacity: 0, transform: drift(span, -height * .07, 6) },
        ], 4200, 125 + 30 * Math.abs(dx));
      }
    } else if (game === "tiles") {
      for (let i = 0; i < 4; i++) {
        const d = width * (.08 + .025 * i);
        cue("arcade-leaf", 48 + i * 15, 1, 10 + i * 2, [
          { transform: drift(0, 0, 30, 25), opacity: 0 },
          { transform: drift(-d, height * .19, 123, 205), opacity: .87, offset: .32 },
          { transform: drift(-d * .65, height * .4, 230, 300), opacity: .83, offset: .7 },
          { transform: drift(-d * 1.4, height * .61, 340, 467), opacity: 0 },
        ], 3150 + 110 * i, i * 320);
      }
    } else {
      const fire = game === "play";
      for (let i = 0; i < 15; i++) {
        const depth = (i * 7 % 15) / 15;
        const x = fire ? 72 + i % 5 * 4 : 14 + i * 4;
        const y = fire ? 63 - i % 3 * 8 : 17 + (i * 11 % 38);
        const d = (fire ? .12 : .06) * (1 + depth) * width;
        cue(fire ? "arcade-ember" : "arcade-pollen", x, y, 2 + depth * 2, [
          { opacity: 0, transform: drift(0, 0, -18) },
          { opacity: .92, offset: .21 },
          { transform: drift(d * .56, (fire ? -.5 : .1) * d, -52), offset: .52 },
          { opacity: .66, offset: .74 },
          { opacity: 0, transform: drift(d, (fire ? -1.36 : .45) * d, -65) },
        ], (fire ? 1280 : 2150) + depth * 760, 135 * i);
      }
    }
    Promise.allSettled(tracks).then(() => field.remove());
  }
  window.RoamArcadeAir = { play };
})();
