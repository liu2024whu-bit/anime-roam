(() => {
  "use strict";
  const A = window.Roam;
  const { $, $$, esc } = A;
  const topics = window.RoamCustomTopics;
  const models = window.RoamCharacterPackage;
  const tabs = { home: "首页展示", shortcuts: "快捷入口", topics: "探索专题", model: "角色模型", recommendations: "本机推荐" };
  const createTopic = '<a class="button outline" href="#/my-topics?new=1">新建专题</a>';

  const readSpotlightImage = window.RoamTopicDesign.readLocalCover;

  function mountHome(root, signal) {
    const editorial = window.RoamHomeEditorial;
    const { slots, options, images, defaults: initialDefaults } = topics.homeSettings({ withPreviews: true });
    const labels = slots.map((_, index) => index === 0 ? "首张" : `第 ${index + 1} 张`);
    let defaults = initialDefaults;
    let byId = new Map(options.map(topic => [topic.id, topic]));
    let saved = slots.map(topic => topic?.id || ""), savedImages = images;
    let draft = saved.slice(), draftImages = savedImages.slice();
    const uploads = new Map();
    const entrance = window.RoamEntrance;
    const recentCover = entrance.coverMode() === "recent";
    const defaultOption = (index) => defaults[index].tab + "（默认）";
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
          <a class="settings-view" href="#/entrance">预览封面 ${A.icon("right")}</a></header>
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
      editorial.spotlightEntries(draft.map(id => byId.get(id)), draftImages, defaults).forEach((entry, index) => {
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
    const edited = (index) => draft[index] !== saved[index] || draftImages[index] !== savedImages[index];
    const dirty = () => draft.some((_, index) => edited(index));

    function updateArtOptions() {
      artFields.forEach((field, index) => {
        const current = draftImages[index];
        const choices = editorial.spotlightChoices(defaults[index], byId.get(draft[index]));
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
      const keep = draft.map((_, index) => edited(index) || uploads.has(index));
      defaults = current.defaults;
      byId = new Map(current.options.map(topic => [topic.id, topic]));
      saved = current.slots.map(topic => topic?.id || "");
      savedImages = current.images;
      const reserved = new Set(draft.filter((id, index) => keep[index] && byId.has(id)));
      draft = draft.map((id, index) => {
        if (keep[index] && (!id || byId.has(id))) return id;
        uploads.delete(index);
        const replacement = reserved.has(saved[index]) ? "" : saved[index];
        draftImages[index] = replacement === saved[index] ? savedImages[index] : "";
        return replacement;
      });
      updateSelects(current.options);
      paintDraft(dirty() ? "已同步其他展示，保存后更新你的选择。" : "已同步首页展示。");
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
      refreshChoices();
      if (!dirty()) return;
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

  function mountTopics(root, signal) {
    root.innerHTML = `<header class="settings-panel-head"><div><h2>探索专题</h2>
      <p>勾选后，专题立即出现在探索动画的「专题」栏。</p></div>
      <a class="settings-view" href="#/discover?mode=topics">查看专题页 ${A.icon("right")}</a></header>
      <div data-topic-display></div><p class="settings-feedback" role="status"></p>`;
    const display = $("[data-topic-display]", root);
    const feedback = $("[role=status]", root);
    let shown;

    function refresh() {
      const latest = topics.topicSummaries();
      const sameRows = latest.length === shown?.length && latest.every(({ id, title }, index) =>
        id === shown[index].id && title === shown[index].title);
      const changed = !sameRows || latest.some(({ pinned }, index) => pinned !== shown[index].pinned);
      if (sameRows) {
        $$("input", display).forEach((input, index) => {
          if (input.checked !== latest[index].pinned) input.checked = latest[index].pinned;
        });
      } else {
        const active = document.activeElement;
        const row = display.contains(active) && active.closest("[data-topic-id]");
        const previousIndex = row ? shown.findIndex(topic => topic.id === row.dataset.topicId) : -1;
        display.innerHTML = latest.length ? `<ul class="settings-topic-list">${latest.map(topic => `<li data-topic-id="${esc(topic.id)}">
          <label><input type="checkbox" value="${esc(topic.id)}"${topic.pinned ? " checked" : ""}><span>${esc(topic.title)}</span></label>
          <a class="settings-view" href="${esc(topic.href)}" aria-label="打开「${esc(topic.title)}」">打开 ${A.icon("right")}</a></li>`).join("")}</ul>`
          : `<div class="settings-empty"><p>还没有自建专题。</p>${createTopic}</div>`;
        if (row) {
          const control = active.matches("a") ? "a" : "input";
          const matching = $(`[data-topic-id="${CSS.escape(row.dataset.topicId)}"] ${control}`, display);
          const remaining = $$(`.settings-topic-list ${control}`, display);
          (matching || remaining[Math.min(previousIndex, remaining.length - 1)] || $(".settings-empty a", display))?.focus({ preventScroll: true });
        }
      }
      shown = latest;
      return changed;
    }

    display.onchange = (event) => {
      const input = event.target;
      const title = shown.find(topic => topic.id === input.value)?.title;
      const saved = topics.setPinned(input.value, input.checked);
      refresh();
      feedback.textContent = saved ? `「${title}」已${input.checked ? "显示在探索页" : "从探索页收起"}。` : "暂时没能保存，请再试一次。";
    };
    refresh();
    addEventListener("storage", (event) => {
      if ((event.key === "roam.custom-topics-v1" || event.key === null) && refresh())
        feedback.textContent = "已同步另一标签页的专题展示。";
    }, { signal });
  }

  function mountModel(root, signal) {
    root.innerHTML = `<header class="settings-panel-head"><div><h2>角色模型</h2>
      <p>有自己的角色模型，可以导入 JSON 模型包，在这个浏览器里使用。</p></div>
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
      const needsImport = window.RoamOptionalMedia?.importCharacterModel;
      $("[data-current-model]", root).textContent = model ? "你导入的角色模型" : needsImport ? "尚未导入" : "本站角色模型";
      if (needsImport) useDefault.textContent = "移除模型";
      const counts = model?.metrics?.counts;
      $("[data-model-detail]", root).textContent = model
        ? model.classes.length + " 个角色" + (counts ? ` · 模型包记录的测试命中 ${model.metrics.testCorrect}/${counts.test}` : "")
        : needsImport ? "选择训练脚本导出的 JSON 文件。模型只保存在当前浏览器中。"
          : "浏览器会找相近角色。本机识图服务可用时，也会用本站训练的模型识别。";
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
        status.textContent = window.RoamOptionalMedia?.importCharacterModel ? "已从这个浏览器移除模型。" : "已切回本站模型。";
        show(null);
        input.focus();
      } catch {
        status.textContent = "切换失败，请稍后再试。";
      }
    };
  }

  function mountPreferenceTransfer(panel, signal, onChange) {
    const model = window.RoamRecommendations;
    const save = $("[data-export]", panel), open = $("[data-import]", panel);
    const file = $("input", panel), message = $("[role=status]", panel);
    const actions = $("[data-preview]", panel), confirm = $("[data-confirm]", panel);
    let preview, revision = 0;
    function reset(text = "") {
      revision++;
      preview = null;
      actions.hidden = true;
      file.value = "";
      message.textContent = text;
    }
    panel.ontoggle = () => { if (!panel.open) reset(); };
    save.onclick = () => {
      reset();
      const data = model.exportPreferences();
      if (!data.entries.length) return reset("暂时没有可导出的推荐记录。");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
      link.download = "次元漫游-推荐偏好.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      message.textContent = `已准备好 ${data.entries.length} 条记录。在另一台设备的“本机推荐”里选择这个文件即可。`;
    };
    open.onclick = () => { reset(); file.click(); };
    file.onchange = async () => {
      const selected = file.files[0], ticket = revision;
      if (!selected) return;
      if (selected.size > 65536) return reset("文件过大，请选择从本网站导出的推荐偏好文件。");
      let data;
      try { data = JSON.parse(await selected.text()); } catch {}
      if (signal.aborted || ticket !== revision) return;
      try { preview = model.previewPreferences(data); }
      catch (error) { reset(error.message); return; }
      const { work, character, duplicates, expired, overflow } = preview;
      message.textContent = [
        work + character ? `将添加 ${work} 部作品、${character} 位角色。` : "没有可添加的记录。",
        duplicates && `${duplicates} 条重复，保留本机记录。`,
        expired && `${expired} 条已过期。`,
        overflow && `剩余空间有限，跳过较早的 ${overflow} 条。`,
      ].filter(Boolean).join("");
      actions.hidden = !work && !character;
    };
    $("[data-cancel]", panel).onclick = () => { reset("已取消，本机记录没有变化。"); open.focus(); };
    confirm.onclick = () => {
      if (!preview) return;
      const count = preview.work + preview.character;
      try { preview.confirm(); }
      catch (error) { reset(error.message); open.focus(); return; }
      onChange();
      message.textContent = `已添加 ${count} 条推荐记录。`;
      open.focus();
    };
    return ({ enabled, count }) => {
      reset(preview ? "推荐记录已变化，请重新选择文件。" : "");
      save.disabled = !enabled || !count;
      open.disabled = !enabled;
      panel.hidden = !enabled;
    };
  }

  function mountRecommendations(root, signal) {
    const model = window.RoamRecommendations;
    const groups = [
      { id: "work", title: "作品搜索与浏览", detail: "与你的搜索准确匹配的作品，以及你点开过的动画" },
      { id: "character", title: "角色浏览", detail: "打开过的角色资料和人物专题" },
    ];
    root.innerHTML = `<header class="settings-panel-head"><div><h2>本机推荐</h2>
      <p>首页会参考你浏览过的作品和角色，更看重收藏和追番。偏好记录保存在当前浏览器，60 天没有更新就不再用于推荐。</p></div></header>
      <div class="settings-model settings-recommendations">
        <label><input type="checkbox" id="settings-recommendation-enabled" aria-describedby="settings-recommendation-note">启用本机推荐</label>
        <span data-active-preferences></span>
      </div>
      <p class="settings-recommendation-note" id="settings-recommendation-note"></p>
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
      <p class="settings-feedback" role="status"></p>
      <details class="settings-transfer">
        <summary>换设备，带上推荐偏好 ${A.icon("right")}</summary>
        <div>
          <p>导出文件只包含作品和角色编号、题材、偏好权重和日期。请妥善保管，文件会反映你的喜好。</p>
          <button class="button outline" type="button" data-export>导出偏好</button>
          <button class="button outline" type="button" data-import>选择文件</button>
          <input type="file" hidden accept=".json,application/json" aria-label="推荐偏好文件">
          <p role="status"></p>
          <div data-preview hidden>
            <button class="button" type="button" data-confirm>确认合并</button>
            <button class="button outline" type="button" data-cancel>取消</button>
          </div>
        </div>
      </details>`;
    const input = $("#settings-recommendation-enabled", root);
    const note = $("#settings-recommendation-note", root);
    const recordsSummary = $(".settings-recommendation-data > summary", root);
    const status = $("[role=status]", root), form = $("form", root), clear = $("button", form);
    const choices = $$("input[name=record]", form);
    const syncTransfer = mountPreferenceTransfer($(".settings-transfer", root), signal, sync);
    const selected = () => choices.filter((choice) => choice.checked && !choice.disabled).map((choice) => choice.value);
    function sync() {
      const focused = document.activeElement;
      const { enabled, count, records } = model.status();
      syncTransfer({ enabled, count });
      input.checked = enabled;
      $("[data-active-preferences]", root).textContent = enabled ? `${count} 条用于推荐` : "已关闭";
      note.textContent = enabled ? "关闭会清空推荐记录。收藏、观看进度和专题照常使用。"
        : "关闭期间，查作品或看角色都不会新增推荐记录。";
      for (const choice of choices) {
        const total = records[choice.value];
        choice.disabled = total === 0;
        if (choice.disabled) choice.checked = false;
        $(".settings-recommendation-count", choice.parentElement).textContent = `${total} 条`;
      }
      clear.disabled = selected().length === 0;
      if (form.contains(focused) && focused.disabled) {
        (choices.find((choice) => !choice.disabled) || recordsSummary).focus({ preventScroll: true });
      }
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
      if (cleared) recordsSummary.focus({ preventScroll: true });
      sync();
    };
    signal.addEventListener("abort", model.watchStorage(sync), { once: true });
    sync();
  }

  function mount(container) {
    const chosen = A.routeParams().get("panel");
    const sections = location.protocol === "https:" ? { ...tabs, services: "在线服务" } : tabs;
    const panel = Object.hasOwn(sections, chosen) ? chosen : "home";
    const panelHref = (key) => "#/settings" + (key === "home" ? "" : "?panel=" + key);
    const lifecycle = new AbortController();
    container.innerHTML = `<section class="wrap site-settings">
      <header class="settings-heading"><h1 data-title-art="settings">站点设置</h1>
        ${panel === "services" ? "" : "<p>设置保存在当前浏览器。</p>"}</header>
      <div class="settings-layout"><nav class="settings-nav" aria-label="站点设置栏目">
        ${Object.entries(sections).map(([key, title]) => `<a href="${panelHref(key)}"
          ${panel === key ? 'aria-current="page"' : ""}>${title}</a>`).join("")}
      </nav><select id="settings-panel-picker" class="settings-picker" aria-label="设置栏目">
        ${Object.entries(sections).map(([key, title]) =>
          `<option value="${key}"${panel === key ? " selected" : ""}>${title}</option>`).join("")}
      </select><section class="settings-panel" data-settings-panel="${panel}" aria-label="${sections[panel]}"></section></div>
    </section>`;
    const root = $(".settings-panel", container);
    const picker = $("#settings-panel-picker", container);
    picker.onchange = () => window.RoamNavigation.go(panelHref(picker.value), picker);
    ({ home: mountHome, shortcuts: mountShortcuts, topics: mountTopics, model: mountModel,
      recommendations: mountRecommendations, services: mountOnlineServices })[panel](root, lifecycle.signal);
    return () => lifecycle.abort();
  }

  function mountOnlineServices(root, signal) {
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
        <button class="button outline" type="button" data-retry-services hidden>重试读取</button>
      </form>`;
    const form = $("form", root), fields = $("fieldset", form), status = $("[role=status]", form);
    const clear = $("[data-clear-services]", form);
    const retry = $("[data-retry-services]", form);
    let personalMap = false;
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
      personalMap = data.map;
      fields.disabled = false;
      for (const key of ["map", "ai"])
        $("[data-service-" + key + "]", form).textContent = data[key] ? "已配置" : "";
      if (!data.map && data.managedMap) $("[data-service-map]", form).textContent = "使用演示地图";
      if (!data.ai && data.managedAi) $("[data-service-ai]", form).textContent = "使用演示 AI";
      clear.hidden = !data.map && !data.ai;
    }
    async function readStatus(restoreFocus = false) {
      retry.disabled = true;
      status.textContent = "正在检查配置…";
      try {
        const data = await request();
        if (signal.aborted) return;
        show(data);
        status.textContent = "";
        retry.hidden = true;
        if (restoreFocus) form.elements.map.focus({ preventScroll: true });
      } catch {
        if (signal.aborted) return;
        status.textContent = "暂时读不到在线配置。";
        retry.hidden = false;
      } finally {
        retry.disabled = false;
      }
    }
    retry.onclick = () => readStatus(true);
    readStatus();
    async function update(payload) {
      const mapChanged = payload.clear ? personalMap : Boolean(payload.map?.trim());
      fields.disabled = true;
      status.textContent = "正在保存…";
      try {
        const data = await request(payload);
        if (signal.aborted) return;
        form.reset();
        show(data);
        status.textContent = payload.clear ? "在线配置已清除。" : "在线配置已更新。";
        // The SDK keeps its connection for the lifetime of this document.
        if (mapChanged && document.querySelector("script[data-roam-baidu-sdk]")) location.reload();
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
