/* 首页与专题共用图片规范。封面、排版、展示位置在保存时一并提交。 */
(() => {
  "use strict";
  const { $, $$, esc } = window.Roam;
  const Builder = window.RoamTopicBuilder;
  const moduleNames = {
    profile: "专题简介", work: "相关作品", related: "登场动画", series: "关联版本", cast: "登场人物",
    birthday: "角色生日", gallery: "剧照", media: "官方影像", event: "活动与地点", news: "作品情报", manual: "漫游笔记",
  };
  const coverLayouts = { side: "图文并排", wide: "通栏图片" };
  const focusLabels = { center: "居中", top: "靠上", left: "偏左", right: "偏右" };
  const tones = { forest: "松烟", lake: "黛蓝", rust: "赭红", paper: "素笺" };
  const maxHomeImageLength = 320000;
  const localCover = (value) => typeof value === "string" && value.length <= maxHomeImageLength &&
    /^data:image\/webp;base64,[a-z0-9+/]+=*$/i.test(value) ? value : "";
  const homeImage = (value) => typeof value === "string" && value.length <= maxHomeImageLength
    ? localCover(value) || Builder.coverURL(value) : "";
  const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";

  async function readLocalCover(file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
      throw new Error("请选择 12 MB 以内的 JPG、PNG 或 WebP 图片。");
    const bitmap = await createImageBitmap(file);
    try {
      if (bitmap.width < 56 || bitmap.height < 44) throw new Error("图片太小，请选一张更清晰的封面。");
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [.82, .68, .50]) {
        const data = canvas.toDataURL("image/webp", quality);
        if (localCover(data)) return data;
      }
      throw new Error("这张图压缩后仍然太大，请选一张尺寸更小的图。");
    } finally {
      bitmap.close();
    }
  }

  function appearanceOf(value) {
    const rows = new Map();
    for (const row of Array.isArray(value?.modules) ? value.modules : [])
      if (Object.hasOwn(moduleNames, row?.id) && !rows.has(row.id)) rows.set(row.id, text(row.title, 40));
    for (const key of Object.keys(moduleNames))
      if (!rows.has(key)) rows.set(key, "");
    const photo = localCover(value?.photo);
    return {
      photo,
      cover: value?.cover === "none" || (value?.cover === "local" && photo)
        ? value.cover : Builder.coverURL(value?.cover) || "auto",
      tone: Object.hasOwn(tones, value?.tone) ? value.tone : "forest",
      layout: Object.hasOwn(coverLayouts, value?.layout) ? value.layout : "side",
      focus: Object.hasOwn(focusLabels, value?.focus) ? value.focus : "center",
      firstFrame: typeof value?.firstFrame === "string" && /^(?:none|[a-z0-9._-]+\.(?:jpg|png|webp))$/i.test(value.firstFrame)
        ? value.firstFrame : "",
      modules: [...rows].map(([id, title]) => ({ id, title })),
    };
  }

  function applyEdits(target, initial, draft) {
    for (const [key, value] of Object.entries(draft)) {
      if (value !== initial[key]) target[key] = value;
    }
  }
  function applyAppearanceEdits(target, initial, draft) {
    const { modules, ...layout } = draft;
    applyEdits(target, initial, layout);
    const original = new Map(initial.modules.map(({ id, title }) => [id, title]));
    const edited = new Map(modules.map(({ id, title }) => [id, title]));
    if (modules.some(({ id }, index) => id !== initial.modules[index]?.id)) {
      const order = new Map(modules.map(({ id }, index) => [id, index]));
      target.modules.sort((left, right) => order.get(left.id) - order.get(right.id));
    }
    for (const row of target.modules) {
      if (edited.get(row.id) !== original.get(row.id)) row.title = edited.get(row.id);
    }
  }

  function placementOf(state, topic) {
    const slot = topic.id ? state.homeSlots.indexOf(topic.id) : -1;
    return { pinned: topic.pinned, slot, override: slot < 0 ? "" : state.homeImages[slot] };
  }
  // 保存前重新核对位置。其他标签页刚换过的图和专题不能被旧表单挤走。
  function place(state, topic, before, draft) {
    if (draft.slot !== before.slot) {
      const current = placementOf(state, topic);
      const i = draft.slot;
      if (current.slot !== before.slot || current.override !== before.override ||
          !Number.isInteger(i) || i < -1 || i >= state.homeSlots.length ||
          (i !== -1 && (state.homeSlots[i] || state.homeImages[i]))) return false;
      if (current.slot >= 0) {
        state.homeSlots[current.slot] = "";
        state.homeImages[current.slot] = "";
      }
      if (i >= 0) {
        state.homeSlots[i] = topic.id;
        state.homeImages[i] = current.override;
      }
      if (!state.homeSlots.some(Boolean) && !state.homeImages.some(Boolean)) state.homeEdition = "current";
    }
    if (before.pinned !== draft.pinned) topic.pinned = draft.pinned;
    return true;
  }

  function option(value, label, selection, disabled = false) {
    return `<option value="${esc(value)}"${value === selection ? " selected" : ""}${disabled ? " disabled" : ""}>${esc(label)}</option>`;
  }
  function coverFields(appearance, existing) {
    const choices = (options, current) => Object.entries(options).map(([id, label]) => option(id, label, current)).join("");
    return `<section class="topics-cover-desk" aria-label="封面与排版">
      <div class="topics-cover-heading"><h3>封面预览</h3>
        <button type="button" class="topics-text-link" data-remove-photo hidden>移除本机图</button>
        <button type="button" class="topics-text-link" data-choose-photo>选本机图片</button>
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-cover-file>
      </div>
      ${existing ? "" : Builder.starters()}
      <div class="topics-cover-preview" data-cover-preview aria-label="封面预览"></div>
      <div class="topics-photo-rail" role="group" aria-label="选择封面画面" hidden></div>
      <p class="topics-feedback" role="status" data-photo-status></p>
      <details class="topics-adjust"${existing ? " open" : ""}>
      <summary>调整封面<span>排版、焦点、配色</span></summary>
      <div class="topics-appearance-controls">
        <label class="topics-field"><span>封面</span><select name="cover" data-cover-setting></select></label>
        <label class="topics-field"><span>排版</span><select name="layout" data-cover-setting>${choices(coverLayouts, appearance.layout)}</select></label>
        <label class="topics-field"><span>图片焦点</span><select name="focus" data-cover-setting>${choices(focusLabels, appearance.focus)}</select></label>
      </div>
      <fieldset class="topics-inks"><legend>配色</legend>
        ${Object.entries(tones).map(([key, name]) => `<label data-tone="${key}">
          <input type="radio" name="tone" value="${key}" data-cover-setting ${appearance.tone === key ? "checked" : ""}>${name}
        </label>`).join("")}
      </fieldset>
      </details>
    </section>`;
  }
  function displayFields(state, topic, placement) {
    const defaults = state.homeEdition === "classic" ? window.Roam.D.classicSpotlights : window.Roam.D.spotlights;
    const slots = state.homeSlots.map((value, index) => {
      const busy = Boolean(value ? topic.id !== value : state.homeImages[index]);
      const name = state.topics.find((other) => other.id === value)?.title || defaults[index].tab;
      const label = index === 0 ? "首张" : `第 ${index + 1} 张`;
      return option(String(index), label + " · " + (value && !busy ? "当前专题" : name) + (busy ? "（已占用）" : ""),
        String(placement.slot), busy);
    });
    return `<div class="topics-placement">
      <label class="topics-field"><span>首页轮播</span><select name="homeSlot">
        ${option("-1", "不放在首页", String(placement.slot))}${slots.join("")}
      </select></label>
      <label class="topics-pin"><input type="checkbox" name="pinned" ${placement.pinned ? "checked" : ""}>收录到探索页</label>
      ${placement.override ? '<p class="topics-feedback">首页单独选过图片。移出轮播后，这张自选图也会移除。</p>' : ""}
    </div>`;
  }
  function orderFields(modules, gallery, appearance) {
    if (!modules.length) return "";
    return `<details class="topics-optional topics-structure">
      <summary>栏目名称与顺序</summary>
      <ol class="topics-module-order" data-module-order>${modules.map(({ id, title, label }, index) =>
        `<li data-module-key="${id}"><label class="topics-field"><span>${esc(label)}</span><input type="text" maxlength="40" data-module-title value="${esc(title)}" placeholder="${esc(label)}"></label>
          <button class="topics-button topics-icon-button" type="button" data-module-move="-1" aria-label="上移${esc(label)}"${index === 0 ? " disabled" : ""}>↑</button>
          <button class="topics-button topics-icon-button" type="button" data-module-move="1" aria-label="下移${esc(label)}"${index === modules.length - 1 ? " disabled" : ""}>↓</button></li>`,
      ).join("")}</ol>
      ${gallery.scenes.length ? `<label class="topics-field topics-gallery-setting"><span>打开剧照时</span><select name="firstFrame">
        ${option("", "显示第一幅", appearance.firstFrame)}${option("none", "隐藏剧照栏目", appearance.firstFrame)}
        ${gallery.scenes.map((scene) => option(scene.file, scene.title, appearance.firstFrame)).join("")}
      </select></label>` : ""}
    </details>`;
  }

  function connect(form, initialTopic, callbacks) {
    const { coverChoices, topicCover, coverArt, bindCover } = callbacks;
    const controls = form.elements, preview = $("[data-cover-preview]", form);
    const rail = $(".topics-photo-rail", form), file = $("[data-cover-file]", form);
    const starters = $(".topics-starters", form), heading = $(".topics-cover-heading h3", form);
    const message = $("[data-photo-status]", form), remove = $("[data-remove-photo]", form);
    const events = new AbortController(), listen = { signal: events.signal };
    let topic = initialTopic, photo = initialTopic.appearance.photo, artwork, pending, currentSrc, currentFocus;

    function values() {
      const modules = $$("[data-module-key]", form).map((row) => ({
        id: row.dataset.moduleKey, title: $("[data-module-title]", row).value,
      }));
      return {
        placement: { pinned: controls.pinned.checked, slot: Number(controls.homeSlot.value) },
        appearance: appearanceOf({ ...topic.appearance, photo, cover: controls.cover.value,
          layout: controls.layout.value, focus: controls.focus.value, tone: controls.tone.value,
          firstFrame: controls.firstFrame?.value ?? topic.appearance.firstFrame,
          modules: [...modules, ...topic.appearance.modules] }),
      };
    }
    function copy() {
      const title = text(controls.title.value, 60);
      const choose = Boolean(starters && !title && !currentSrc && controls.cover.value === "auto");
      if (starters) starters.hidden = !choose;
      heading.textContent = choose ? "选一部作品开始" : "封面预览";
      preview.hidden = choose;
      $(".topics-preview-title", preview).textContent = title || "未命名专题";
      const intro = $(".topics-description", preview);
      intro.textContent = text(controls.description.value, 600);
      intro.hidden = !intro.textContent;
    }
    function paint() {
      const { appearance } = values();
      const src = topicCover(topic, appearance, artwork);
      controls.layout.disabled = controls.focus.disabled = !src;
      if (src !== currentSrc || currentFocus !== appearance.focus) {
        currentSrc = src;
        currentFocus = appearance.focus;
        preview.innerHTML = `<div class="topics-hero">
          ${coverArt(src, appearance)}
          <div class="topics-hero-copy"><p class="topics-preview-title"></p><p class="topics-description"></p></div></div>`;
        bindCover(preview, topic);
      }
      preview.firstElementChild.dataset.layout = appearance.layout;
      preview.firstElementChild.dataset.tone = appearance.tone;
      copy();
      for (const button of $$("[data-pick-cover]", rail)) {
        const value = button.dataset.pickCover;
        button.setAttribute("aria-pressed", String(value === appearance.cover || (appearance.cover === "auto" && value === src)));
      }
    }
    function refresh(next, selected = controls.cover.value) {
      topic = next;
      artwork = coverChoices(topic);
      const options = [new Option("跟随专题资料", "auto"), new Option("纯文字封面", "none")];
      const pictures = [...artwork.choices];
      if (photo) pictures.unshift({ label: "本机图片", src: photo });
      remove.hidden = !photo;
      rail.hidden = pictures.length < 2;
      rail.innerHTML = pictures.map(({ src, label }) => {
        const key = src === photo ? "local" : src;
        options.push(new Option(label, key));
        return `<button type="button" title="${esc(label)}" aria-label="${esc(label)}" data-pick-cover="${esc(key)}">
          <img src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">
        </button>`;
      }).join("");
      controls.cover.replaceChildren(...options);
      controls.cover.value = options.some(({ value }) => value === selected) ? selected : "auto";
      paint();
    }
    form.addEventListener("input", ({ target }) => {
      if (target === controls.title || target === controls.description) copy();
    }, listen);
    form.addEventListener("change", ({ target }) => {
      if (!target.matches("[data-cover-setting]")) return;
      if (target === controls.cover) {
        pending = null;
        message.textContent = "";
      }
      paint();
    }, listen);
    rail.addEventListener("error", ({ target }) => {
      const button = target.closest("[data-pick-cover]");
      if (button) button.hidden = true;
      if (!rail.querySelector("button:not([hidden])")) rail.hidden = true;
    }, { ...listen, capture: true });
    rail.addEventListener("click", ({ target }) => {
      const button = target.closest("[data-pick-cover]");
      if (!button) return;
      controls.cover.value = button.dataset.pickCover;
      controls.cover.dispatchEvent(new Event("change", { bubbles: true }));
    }, listen);
    $("[data-choose-photo]", form).addEventListener("click", () => file.click(), listen);
    remove.addEventListener("click", () => {
      pending = null;
      photo = "";
      message.textContent = "";
      refresh(topic);
      $("[data-choose-photo]", form).focus({ preventScroll: true });
    }, listen);
    file.addEventListener("change", async () => {
      const image = file.files[0];
      if (!image) return;
      file.value = "";
      message.textContent = "正在读取图片…";
      const run = pending = readLocalCover(image);
      try {
        const data = await run;
        if (run !== pending) return;
        photo = data;
        refresh(topic, "local");
        message.textContent = "这张图只保存在当前浏览器里。";
      } catch (error) {
        if (run === pending) message.textContent = error instanceof DOMException ? "这张图片打不开，请换一张试试。" : error.message;
      } finally {
        if (run === pending) pending = null;
      }
    }, listen);
    refresh(topic, initialTopic.appearance.cover);
    return { values, refresh, busy: () => Boolean(pending), destroy() { pending = null; events.abort(); } };
  }

  window.RoamTopicDesign = { appearanceOf, applyAppearanceEdits, applyEdits, place, placementOf,
    maxHomeImageLength, readLocalCover, homeImage, moduleNames, coverFields, displayFields, orderFields, connect };
})();
