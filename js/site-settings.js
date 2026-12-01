(() => {
  "use strict";
  const A = window.Roam;
  const { $, $$, esc } = A;
  const topics = window.RoamCustomTopics;
  const models = window.RoamCharacterPackage;
  const tabs = { home: "首页展示", shortcuts: "快捷入口", topics: "探索专题", model: "角色模型", recommendations: "本机推荐" };
  const createTopic = '<a class="button outline" href="#/my-topics?new=1">新建专题</a>';

  async function readSpotlightImage(file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
      throw new Error("请选择 12 MB 以内的 JPG、PNG 或 WebP 图片。");
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [.82, .68, .50]) {
        const data = canvas.toDataURL("image/webp", quality);
        if (data.startsWith("data:image/webp;") && data.length <= topics.maxHomeImageLength) return data;
      }
      throw new Error("这张图压缩后仍然太大，请选一张尺寸更小的图。");
    } finally {
      bitmap.close();
    }
  }

  function mountHome(root, signal) {
    const editorial = window.RoamHomeEditorial;
    const labels = ["首张", "第二张", "第三张"];
    const { slots, options, images } = topics.homeSettings({ withPreviews: true });
    const defaults = editorial.defaultSpotlightNames;
    let byId = new Map(options.map(topic => [topic.id, topic]));
    let saved = slots.map(topic => topic?.id || ""), savedImages = images;
    let draft = saved.slice(), draftImages = savedImages.slice();
    const uploads = new Map();
    const entrance = window.RoamEntrance;
    const recentCover = entrance.coverMode() === "recent";
    const defaultOption = (index) => defaults[index] + "（默认）";
    const slotList = `<ol class="settings-spotlight-list">${slots.map((_, index) => `<li>
      <div class="settings-spotlight-art" aria-hidden="true"></div>
      <div class="settings-spotlight-fields">
        <label><span>${labels[index]}专题</span><select name="slot"></select></label>
        <label><span>${labels[index]}画面</span><select name="artwork"></select></label>
        <label class="settings-image-upload">本机图片<input type="file"
          aria-label="为${labels[index]}选择本机图片" accept="image/jpeg,image/png,image/webp"></label>
      </div>
      </li>`).join("")}</ol>`;
    root.innerHTML = `<header class="settings-panel-head"><div><h2>首页轮播</h2>
      <p>每张可单独换图，首张会在打开首页时显示。</p></div>
      <a class="settings-view" href="#/">查看首页 ${A.icon("right")}</a></header>
      <form>${slotList}
        <div class="settings-actions"><button class="button solid" type="submit" disabled>保存展示</button>
          <p class="settings-feedback" role="status"></p></div>
      </form>
      ${options.length ? "" : '<div class="settings-topic-note"><span>也可以将自己创建的专题放到首页。</span>' + createTopic + '</div>'}
      <section class="settings-cover" aria-labelledby="settings-cover-heading">
        <header class="settings-panel-head"><div><h2 id="settings-cover-heading">入口封面</h2>
          <p id="settings-cover-hint">热榜封面从近期首播动画中选图，主画面留给国漫。缺少合适的国漫海报时会用《罗小黑战记》。</p></div>
          <a class="settings-view" href="./">预览封面 ${A.icon("right")}</a></header>
        <div class="settings-slots"><label><span>画面来源</span>
          <select id="settings-cover-mode" aria-describedby="settings-cover-hint">
            <option value="curated">精选海报（默认）</option>
            <option value="recent"${recentCover ? " selected" : ""}>近期热榜 · 自动选图</option>
          </select></label>
          <p class="settings-feedback" role="status"></p>
        </div>
      </section>`;
    const coverField = $("#settings-cover-mode", root);
    const coverStatus = $(".settings-cover [role=status]", root);
    coverField.onchange = () => {
      const stored = entrance.setCoverMode(coverField.value);
      if (!stored) coverField.value = entrance.coverMode();
      coverStatus.textContent = stored ? "封面设置已保存。" : "保存失败，请刷新后再试。";
    };
    const frames = $$(".settings-spotlight-art", root);
    function paintPreviews() {
      editorial.spotlightEntries(draft.map(id => byId.get(id)), draftImages).forEach((entry, index) => {
        const frame = frames[index];
        frame.style.setProperty("--spotlight-preview-focus", entry.focus);
        if (frame.dataset.image === (entry.image || "")) return;
        frame.dataset.image = entry.image || "";
        delete frame.dataset.portrait;
        frame.replaceChildren();
        if (!entry.image) {
          frame.textContent = "未设封面";
          return;
        }
        const image = document.createElement("img");
        image.alt = "";
        image.decoding = "async";
        image.referrerPolicy = "no-referrer";
        image.addEventListener("load", () => {
          if (image.parentNode === frame) frame.dataset.portrait = String(image.naturalWidth < image.naturalHeight);
        }, { once: true, signal });
        image.addEventListener("error", () => {
          if (image.parentNode === frame) frame.textContent = "封面暂未读取";
        }, { once: true, signal });
        image.src = entry.image;
        frame.append(image);
      });
    }
    const form = $("form", root);
    const fields = $$('select[name="slot"]', form);
    const artFields = $$('select[name="artwork"]', form);
    const fileFields = $$('input[type="file"]', form);
    const saveButton = $('button[type="submit"]', form);
    const status = $("[role=status]", form);
    const dirty = () => draft.some((id, index) => id !== saved[index] || draftImages[index] !== savedImages[index]);

    function updateArtOptions() {
      artFields.forEach((field, index) => {
        const current = draftImages[index];
        const choices = editorial.spotlightChoices(index, byId.get(draft[index]));
        const isCustom = current && !choices.some(({ src }) => src === current);
        field.replaceChildren(new Option("跟随专题画面", ""),
          ...choices.map(({ label, src }) => new Option(label, src)));
        if (isCustom) field.add(new Option(current.startsWith("data:") ? "已选本机图片" : "当前自选画面", "custom"));
        field.value = isCustom ? "custom" : current;
      });
    }

    function paintDraft(message = "") {
      updateArtOptions();
      paintPreviews();
      saveButton.disabled = uploads.size > 0 || !dirty();
      status.textContent = message || (dirty() ? "保存后更新首页。" : "");
    }

    function updateSelects(list) {
      fields.forEach((field, index) => {
        field.replaceChildren(new Option(defaultOption(index), ""),
          ...list.map(({ id, title }) => new Option(title, id)));
        field.value = draft[index];
        field.disabled = !list.length;
      });
    }
    updateSelects(options);
    paintDraft();

    function refreshChoices() {
      const current = topics.homeSettings({ withPreviews: true });
      const keepDraft = dirty();
      byId = new Map(current.options.map(topic => [topic.id, topic]));
      saved = current.slots.map(topic => topic?.id || "");
      savedImages = current.images;
      if (keepDraft) {
        draft = draft.map((id, index) => {
          if (!id || byId.has(id)) return id;
          uploads.delete(index);
          draftImages[index] = "";
          return "";
        });
      } else {
        uploads.clear();
        draft = saved.slice();
        draftImages = savedImages.slice();
      }
      updateSelects(current.options);
      paintDraft(keepDraft ? "专题列表已更新，请核对后保存。" : "已同步首页展示。");
    }

    form.onchange = async (event) => {
      const index = fields.indexOf(event.target);
      if (index >= 0) {
        const id = fields[index].value, previous = draft[index];
        if (id === previous) return;
        const other = id ? draft.indexOf(id) : -1;
        const selectedImage = other >= 0 ? draftImages[other] : "";
        if (other >= 0) {
          draft[other] = previous;
          draftImages[other] = previous ? draftImages[index] : "";
          fields[other].value = previous;
          uploads.delete(other);
        }
        draft[index] = id;
        draftImages[index] = selectedImage;
        uploads.delete(index);
        paintDraft();
        return;
      }
      const artIndex = artFields.indexOf(event.target);
      if (artIndex >= 0) {
        if (event.target.value !== "custom") draftImages[artIndex] = event.target.value;
        uploads.delete(artIndex);
        paintDraft();
        return;
      }
      const fileIndex = fileFields.indexOf(event.target), file = event.target.files?.[0];
      if (fileIndex < 0 || !file) return;
      event.target.value = "";
      const upload = readSpotlightImage(file);
      uploads.set(fileIndex, upload);
      paintDraft("正在预览本机图片…");
      let message;
      try {
        const image = await upload;
        if (signal.aborted || uploads.get(fileIndex) !== upload) return;
        draftImages[fileIndex] = image;
        message = "图片已加入预览。";
      } catch (error) {
        if (signal.aborted || uploads.get(fileIndex) !== upload) return;
        message = error instanceof DOMException ? "图片暂时无法读取，请换一张试试。" : error.message;
      }
      uploads.delete(fileIndex);
      paintDraft(message);
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (uploads.size || !dirty()) return;
      if (topics.setHomeSlots(draft, draftImages)) {
        saved = draft.slice();
        savedImages = draftImages.slice();
        saveButton.disabled = true;
        status.textContent = "首页展示已保存。";
      } else {
        refreshChoices();
        status.textContent = "暂时无法保存，请核对专题后重试。";
      }
    };
    addEventListener("storage", (event) => {
      if (event.key === "roam.custom-topics-v1" || event.key === null) refreshChoices();
    }, { signal });
  }

  function mountShortcuts(root) {
    const shortcuts = window.RoamHomeShortcuts;
    root.innerHTML = `<header class="settings-panel-head"><div><h2>首页快捷入口</h2>
      <p>选最多三个常用功能，按顺序放在首页搜索旁。</p></div>
      <a class="settings-view" href="#/">查看首页 ${A.icon("right")}</a></header>
      <form><div class="settings-slots">
        ${shortcuts.selection().map((id, index) => `<label><span>第 ${index + 1} 位</span>
          <select name="shortcut"><option value="">隐藏此位置</option>
            ${shortcuts.entries.map((entry) => `<option value="${entry.id}"${entry.id === id ? " selected" : ""}>${esc(entry.label)}</option>`).join("")}
          </select></label>`).join("")}
      </div><div class="settings-actions">
        <button class="button solid" type="submit">保存快捷入口</button>
        <button class="button outline" type="button" data-shortcuts-reset>恢复默认</button>
        <p class="settings-feedback" role="status"></p>
      </div></form>`;
    const form = $("form", root);
    const fields = $$("select", form);
    const status = $("[role=status]", form);
    form.onchange = () => { status.textContent = ""; };
    form.onsubmit = (event) => {
      event.preventDefault();
      const values = fields.map((field) => field.value);
      const used = values.filter(Boolean);
      status.textContent = used.length !== new Set(used).size ? "每个功能只能出现一次。"
        : shortcuts.save(values) ? "快捷入口已保存。" : "保存失败，请稍后重试。";
    };
    $("[data-shortcuts-reset]", form).onclick = () => {
      const saved = shortcuts.save(shortcuts.defaults);
      if (saved) fields.forEach((field, index) => { field.value = shortcuts.defaults[index]; });
      status.textContent = saved ? "默认入口已恢复。" : "保存失败，请稍后重试。";
    };
  }

  function mountTopics(root) {
    const list = topics.topicSummaries();
    root.innerHTML = `<header class="settings-panel-head"><div><h2>探索专题</h2>
      <p>勾选想展示在「探索动画 → 专题」的自建专题。</p></div>
      <a class="settings-view" href="#/discover?mode=topics">查看专题页 ${A.icon("right")}</a></header>
      ${list.length ? `<ul class="settings-topic-list">${list.map((topic) => `<li>
        <label><input type="checkbox" value="${esc(topic.id)}"${topic.pinned ? " checked" : ""}><span>${esc(topic.title)}</span></label>
        <a class="settings-view" href="${esc(topic.href)}">打开 ${A.icon("right")}</a></li>`).join("")}</ul>
        <p class="settings-feedback" role="status"></p>` :
        `<div class="settings-empty"><p>还没有可展示的自建专题。</p>${createTopic}</div>`}`;
    const field = $("ul", root);
    if (!field) return;
    field.onchange = (event) => {
      const input = event.target;
      const saved = topics.setPinned(input.value, input.checked);
      if (!saved) input.checked = !input.checked;
      $("[role=status]", root).textContent = saved ? "专题展示已更新。" : "保存失败，请刷新后再试。";
    };
  }

  function mountModel(root, signal) {
    root.innerHTML = `<header class="settings-panel-head"><div><h2>角色模型</h2>
      <p>导入自训角色 CNN 的 JSON 模型包，应用到当前浏览器的角色识图。</p></div>
      <a class="settings-view" href="insights/#characters" data-nav-context>打开角色识图 ${A.icon("right")}</a></header>
      <div class="settings-model">
        <div><span>当前模型</span><strong data-current-model></strong><p data-model-detail></p></div>
        <button class="button outline" type="button" data-use-default hidden>使用本站模型</button>
      </div>
      <div class="settings-actions">
        <label class="settings-file"><span>导入模型包</span><input type="file" accept=".json,application/json" aria-label="导入模型包"></label>
        <p class="settings-feedback" role="status"></p>
      </div>`;
    const input = $("input", root);
    const status = $("[role=status]", root);
    const useDefault = $("[data-use-default]", root);
    function show(model) {
      $("[data-current-model]", root).textContent = model ? "已导入的自训模型" : "本站自训模型";
      const counts = model?.metrics?.counts;
      $("[data-model-detail]", root).textContent = model
        ? model.classes.length + " 个角色" + (counts ? ` · 独立测试 ${model.metrics.testCorrect}/${counts.test}` : "")
        : "内置角色样图可用于试用";
      useDefault.hidden = !model;
    }
    show(models.read());
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      input.value = "";
      input.disabled = useDefault.disabled = true;
      status.textContent = "正在检查模型包…";
      try {
        if (!file.size || file.size > models.limit) throw new Error("请选择不超过 256 KB 的模型包");
        const model = models.validate(JSON.parse(await file.text()));
        if (signal.aborted) return;
        try {
          localStorage.setItem(models.key, JSON.stringify(model));
        } catch {
          throw new Error("浏览器暂时无法保存模型包");
        }
        show(model);
        status.textContent = "已启用，重新打开角色识图即可使用。";
      } catch (error) {
        if (!signal.aborted) status.textContent = error instanceof SyntaxError ? "请选择有效的 JSON 模型包" : error.message;
      } finally {
        input.disabled = useDefault.disabled = false;
      }
    };
    useDefault.onclick = () => {
      try {
        localStorage.removeItem(models.key);
        status.textContent = "已切回本站模型。";
        show(null);
        input.focus();
      } catch {
        status.textContent = "切换失败，请稍后再试。";
      }
    };
  }

  function mountRecommendations(root, signal) {
    const model = window.RoamRecommendations;
    const groups = [
      { id: "work", title: "作品搜索与浏览", detail: "匹配到的作品搜索和主动打开的片单作品" },
      { id: "character", title: "角色浏览", detail: "打开过的角色资料和人物专题" },
    ];
    root.innerHTML = `<header class="settings-panel-head"><div><h2>本机推荐</h2>
      <p>首页和角色专题会优先展示与你看过的内容相关的作品。偏好在当前浏览器计算，60 天未更新的记录退出推荐。</p></div></header>
      <div class="settings-model settings-recommendations">
        <label><input type="checkbox" id="settings-recommendation-enabled" aria-describedby="settings-recommendation-note">启用本机推荐</label>
        <span data-active-preferences></span>
      </div>
      <p class="settings-recommendation-note" id="settings-recommendation-note">关闭推荐会清空已有推荐记录。</p>
      <details class="settings-recommendation-data">
        <summary>管理推荐记录 ${A.icon("right")}</summary>
        <form>
          <fieldset><legend class="sr-only">选择要清理的推荐记录</legend>
            ${groups.map(({ id, title, detail }) => `<label>
              <input type="checkbox" name="record" value="${id}" aria-labelledby="settings-record-${id}-title"
                aria-describedby="settings-record-${id}-detail settings-record-${id}-count">
              <span><strong id="settings-record-${id}-title">${title}</strong><small id="settings-record-${id}-detail">${detail}</small></span>
              <span class="settings-recommendation-count" id="settings-record-${id}-count"></span>
            </label>`).join("")}
          </fieldset>
          <button class="button outline" type="submit" disabled>清理所选</button>
        </form>
      </details>
      <p class="settings-feedback" role="status"></p>`;
    const input = $("#settings-recommendation-enabled", root);
    const status = $("[role=status]", root), form = $("form", root), clear = $("button", form);
    const choices = $$("input[name=record]", form);
    const selected = () => choices.filter((choice) => choice.checked && !choice.disabled).map((choice) => choice.value);
    function sync() {
      const { enabled, count, records } = model.status();
      input.checked = enabled;
      $("[data-active-preferences]", root).textContent = enabled ? `${count} 条有效偏好` : "已关闭";
      for (const choice of choices) {
        const total = records[choice.value];
        choice.disabled = total === 0;
        if (choice.disabled) choice.checked = false;
        $(".settings-recommendation-count", choice.parentElement).textContent = `${total} 条`;
      }
      clear.disabled = selected().length === 0;
    }
    input.onchange = () => {
      const enabled = input.checked;
      const saved = model.setEnabled(enabled);
      sync();
      status.textContent = saved ? (enabled ? "已启用本机推荐。" : "已关闭本机推荐并清除记录。") : "保存失败，请稍后重试。";
    };
    form.onchange = () => { clear.disabled = selected().length === 0; };
    form.onsubmit = (event) => {
      event.preventDefault();
      const groups = selected();
      if (!groups.length) return;
      const cleared = model.clear(groups);
      status.textContent = cleared ? "已清理所选记录，推荐已更新。" : "清理失败，请稍后重试。";
      sync();
      if (cleared) $("summary", root).focus({ preventScroll: true });
    };
    signal.addEventListener("abort", model.watchStorage(sync), { once: true });
    sync();
  }

  function mount(container) {
    const chosen = A.routeParams().get("panel");
    const sections = location.protocol === "https:" ? { ...tabs, services: "在线服务" } : tabs;
    const panel = Object.hasOwn(sections, chosen) ? chosen : "home";
    const lifecycle = new AbortController();
    container.innerHTML = `<section class="wrap site-settings">
      <header class="settings-heading"><h1 data-title-art="settings">站点设置</h1>
        ${panel === "services" ? "" : "<p>设置保存在当前浏览器。</p>"}</header>
      <div class="settings-layout"><nav class="settings-nav" aria-label="站点设置栏目">
        ${Object.entries(sections).map(([key, title]) => `<a href="#/settings${key === "home" ? "" : "?panel=" + key}"
          ${panel === key ? 'aria-current="page"' : ""}>${title}</a>`).join("")}
      </nav><section class="settings-panel" aria-label="${sections[panel]}"></section></div>
    </section>`;
    const root = $(".settings-panel", container);
    ({ home: mountHome, shortcuts: mountShortcuts, topics: mountTopics, model: mountModel,
      recommendations: mountRecommendations, services: mountOnlineServices })[panel](root, lifecycle.signal);
    return () => lifecycle.abort();
  }

  function mountOnlineServices(root, signal) {
    if (document.querySelector('script[src^="https://api.map.baidu.com/"]')) {
      location.reload();
      return;
    }
    root.innerHTML = `<header class="settings-panel-head"><div><h2>在线服务</h2>
      <p>按需填写自己的密钥。在线配置最长保留一小时，可随时清除。</p></div></header>
      <form class="settings-service-form" method="post" autocomplete="off">
        <fieldset disabled>
          <label>百度地图浏览器 AK <small data-service-map></small>
            <input name="map" type="password" maxlength="64" spellcheck="false" autocomplete="off">
          </label>
          <p>百度地图 AK 需允许当前域名 <strong data-service-host></strong></p>
          <label>武大 AI 密钥 <small data-service-ai></small>
            <input name="ai" type="password" maxlength="256" spellcheck="false" autocomplete="off">
          </label>
          <div class="settings-actions">
            <button class="button solid" type="submit">启用</button>
            <button class="button outline" type="button" data-clear-services hidden>清除配置</button>
          </div>
        </fieldset>
        <p class="settings-feedback" role="status">正在检查配置…</p>
      </form>`;
    const form = $("form", root), fields = $("fieldset", form), status = $("[role=status]", form);
    const clear = $("[data-clear-services]", form);
    $("[data-service-host]", form).textContent = location.hostname;
    const request = (payload) => fetch("/api/online-services", {
      cache: "no-store", signal,
      ...(payload ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {}),
    }).then(async (response) => {
      const data = await response.json();
      if (!response.ok || !data.sharing) throw new Error(data.error || "此网址暂未开启在线配置。");
      return data;
    });
    function show(data) {
      fields.disabled = false;
      for (const key of ["map", "ai"])
        $("[data-service-" + key + "]", form).textContent = data[key] ? "已配置" : "";
      clear.hidden = !data.map && !data.ai;
    }
    request().then((data) => {
      show(data);
      status.textContent = "";
    }).catch(() => {
      if (!signal.aborted) status.textContent = "暂时读不到在线配置，请刷新后再试。";
    });
    async function update(payload) {
      fields.disabled = true;
      status.textContent = "正在保存…";
      try {
        const data = await request(payload);
        if (signal.aborted) return;
        form.reset();
        show(data);
        status.textContent = payload.clear ? "在线配置已清除。" : "在线配置已更新。";
      } catch (error) {
        if (signal.aborted) return;
        fields.disabled = false;
        status.textContent = error instanceof SyntaxError ? "暂时无法保存，请重试。" : error.message;
      }
    }
    clear.onclick = () => update({ clear: true });
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!fields.disabled) update({ map: form.elements.map.value, ai: form.elements.ai.value });
    };
  }

  window.RoamSiteSettings = { mount };
})();
