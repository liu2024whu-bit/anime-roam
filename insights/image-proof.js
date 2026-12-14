/* Original files and export previews stay in this tab. */
(() => {
  "use strict";
  function mount(dialog, images) {
    const stage = dialog.querySelector(".image-proof-stage");
    const image = stage.querySelector("img");
    const caption = dialog.querySelector(".image-proof-meta");
    const choices = dialog.querySelector(".image-proof-switch");
    const tabs = choices.querySelectorAll("[data-proof-mode]");
    const motion = window.RoamPageMotion;
    const reduced = window.Roam.motion;
    const zoom = dialog.querySelector("[data-proof-zoom]");
    const previous = dialog.querySelector("[data-proof-back]");
    const next = dialog.querySelector("[data-proof-next]");
    let index, originalURL, mode, fullSize, photoTurn;
    let photoChange = 0;

    function render() {
      const entry = images[index];
      const original = mode === "original";
      if (original && !originalURL) originalURL = URL.createObjectURL(entry.original);
      const { width, height } = original ? entry.inputSize : entry.outputSize;
      image.src = original ? originalURL : entry.url;
      image.width = width;
      image.height = height;
      stage.style.setProperty("--image-width", width + "px");
      stage.style.setProperty("--proof-ratio", height / width);
      dialog.querySelector("h2").textContent = image.alt = entry.name;
      stage.toggleAttribute("data-full", fullSize);
      previous.parentElement.hidden = images.length < 2;
      previous.disabled = index === 0;
      next.disabled = index >= images.length - 1;
      for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab.dataset.proofMode === mode));
      zoom.setAttribute("aria-pressed", String(fullSize));
      caption.textContent = (original ? "原图" : "导出图") + " · " + width + " × " + height + " · " +
        (original ? entry.originalSize : entry.exportSize);
    }

    function change(action) {
      // Keep the same detail in view when switching resolution or zoom.
      const centerX = (stage.scrollLeft + stage.clientWidth / 2) / Math.max(1, stage.scrollWidth);
      const centerY = (stage.scrollTop + stage.clientHeight / 2) / Math.max(1, stage.scrollHeight);
      action();
      render();
      stage.scrollLeft = stage.scrollWidth * centerX - stage.clientWidth / 2;
      stage.scrollTop = stage.scrollHeight * centerY - stage.clientHeight / 2;
    }

    function stopTurn() {
      photoChange++;
      photoTurn?.cancel();
    }

    function turnPhoto(direction) {
      stopTurn();
      const token = photoChange;
      if (fullSize || reduced.matches) return;
      image.decode().then(() => {
        if (token !== photoChange || !dialog.open || fullSize || reduced.matches) return;
        photoTurn = image.animate([
          { opacity: .62, transform: `perspective(1100px) rotateY(${direction * 3.5}deg) translateZ(-18px)` },
          { opacity: 1, transform: "none" },
        ], { duration: 245, easing: "cubic-bezier(.22,.74,.32,1)" });
      }, () => {});
    }
    reduced.addEventListener("change", () => { if (reduced.matches) stopTurn(); });
    motion.bindChoiceKeys(choices, { activate: true });
    for (const tab of tabs) tab.onclick = () => {
      if (mode === tab.dataset.proofMode) return;
      change(() => { mode = tab.dataset.proofMode; });
      turnPhoto(mode === "original" ? 1 : -1);
    };
    zoom.onclick = () => {
      stopTurn();
      change(() => { fullSize = !fullSize; });
    };
    dialog.addEventListener("roam-guide-proof-pixels", ({ detail }) => {
      if (!dialog.open) return;
      const saved = { index, mode, fullSize, left: stage.scrollLeft, top: stage.scrollTop };
      stopTurn();
      change(() => { mode = "original"; fullSize = true; });
      detail.restore = () => {
        if (!dialog.open || saved.index !== index) return;
        mode = saved.mode;
        fullSize = saved.fullSize;
        render();
        stage.scrollTo({ left: saved.left, top: saved.top, behavior: "instant" });
      };
    });
    function releaseOriginal() {
      if (originalURL) URL.revokeObjectURL(originalURL);
      originalURL = undefined;
    }
    function step(delta) {
      const target = index + delta;
      if (target < 0 || target >= images.length) return;
      releaseOriginal();
      index = target;
      render();
      stage.scrollTo(0, 0);
      turnPhoto(delta);
      if (document.activeElement === document.body || document.activeElement.disabled)
        (delta === 1 ? previous : next).focus();
    }
    previous.onclick = () => step(-1);
    next.onclick = () => step(1);
    dialog.onkeydown = (event) => {
      if (event.defaultPrevented || fullSize || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        step(event.key === "ArrowLeft" ? -1 : 1);
      }
    };
    dialog.querySelector("[data-proof-close]").onclick = () => dialog.close();
    dialog.onclick = (event) => { if (event.target === dialog) dialog.close(); };
    window.addEventListener("hashchange", () => {
      if (dialog.open && location.hash !== "#images") dialog.close();
    });
    dialog.onclose = () => {
      if (dialog.open) return;
      stopTurn();
      image.removeAttribute("src");
      releaseOriginal();
    };
    return (at) => {
      releaseOriginal();
      index = at;
      mode = "export";
      fullSize = false;
      render();
      dialog.showModal();
    };
  }
  window.RoamImageProof = { mount };
})();
