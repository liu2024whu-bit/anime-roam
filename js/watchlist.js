/* 当前版本的私人观看记录，仅保存在本机；不发送给资料源。 */
(() => {
  "use strict";
  const A = window.Roam;
  const key = "roam.catalog-progress-v1";
  const collectionKey = "roam.catalog-books";
  const statuses = [
    ["planned", "想看"],
    ["watching", "在看"],
    ["completed", "看过"],
    ["paused", "搁置"],
  ];
  const validStatus = (value) => statuses.some(([id]) => id === value);
  const validId = (value) => window.RoamCollection.itemId(value) !== null;

  function records() {
    try {
      const raw = JSON.parse(localStorage.getItem(key));
      return raw?.version === 1 &&
        raw.items &&
        typeof raw.items === "object" &&
        !Array.isArray(raw.items)
        ? raw.items
        : {};
    } catch {
      return {};
    }
  }

  function total(item) {
    const count = Number(item.episodes);
    if (Number.isSafeInteger(count) && count > 0 && count <= 10000)
      return count;
    return ["电影", "剧场版", "短片", "动画短片"].includes(item.format) ? 1 : 0;
  }

  function get(item, entries = records()) {
    const row = validId(item.id) ? entries[String(item.id)] : null;
    const count = Number(row?.seen);
    const episodes = total(item);
    const seen =
      Number.isSafeInteger(count) && count >= 0
        ? Math.min(count, episodes || 10000)
        : 0;
    let status = validStatus(row?.status) ? row.status : "planned";
    if (status === "completed" && seen > 0 && seen < episodes) status = "watching";
    return {
      status,
      seen,
      recorded: !!row && validStatus(row.status),
    };
  }

  function recommendationExclusions() {
    return new Set(Object.entries(records()).filter(([id, row]) =>
      validId(id) && validStatus(row?.status) && row.status !== "planned").map(([id]) => id));
  }

  function watchStorage(onChange, signal) {
    addEventListener("storage", ({ key: changed }) => {
      const progress = changed === key || changed === null;
      const saved = changed === collectionKey || changed === null;
      if (progress || saved) onChange({ progress, saved });
    }, { signal });
  }

  function label(status) {
    return statuses.find(([id]) => id === status)?.[1] || "想看";
  }

  function summary(item, state = get(item)) {
    const count = total(item);
    const progress =
      count === 1
        ? ""
        : count
          ? `${state.seen} / ${count} 集`
          : state.seen
            ? `已看 ${state.seen} 集`
            : "";
    return label(state.status) + (progress ? " · " + progress : "");
  }

  function set(item, status, value) {
    if (!validId(item.id) || !validStatus(status))
      throw new Error("观看记录无效，请重新选择。");
    let seen = Number(value);
    const count = total(item);
    if (!Number.isSafeInteger(seen) || seen < 0 || seen > (count || 10000))
      throw new Error(
        count ? `请输入 0 到 ${count} 之间的集数。` : "请输入有效的已看集数。",
      );
    if (status === "completed" && count) seen = count;
    if (count && seen === count) status = "completed";
    else if (seen > 0 && status === "planned") status = "watching";
    const items = records();
    items[String(item.id)] = { status, seen, updatedAt: Date.now() };
    try {
      localStorage.setItem(key, JSON.stringify({ version: 1, items }));
    } catch {
      throw new Error("暂时无法保存，请检查浏览器是否允许本地存储。");
    }
    if (seen > 0 && (status === "watching" || status === "completed"))
      window.RoamRecommendations?.recordWork(item, [], { interest: "watching" });
    return get(item);
  }

  function card(item, link) {
    const state = get(item), action = total(item) === 1 ? "看完了" : "+1 集";
    const id = A.esc(item.id), text = A.esc(summary(item, state)) + " " + A.icon("right");
    const label = A.esc(item.title + "，" + summary(item, state) + "，修改观看记录");
    const record = window.RoamCollection.streaming(item)
      ? `<button type="button" data-watch-record="${id}" aria-label="${label}">${text}</button>`
      : `<a data-watch-record="${id}" href="${A.esc(link)}" aria-label="${label}">${text}</a>`;
    return `<div class="watchlist-card">${record}${state.status === "completed" ? "" : `<button data-watch-advance="${id}" type="button" aria-label="${A.esc(item.title)}，${action}">${action}</button>`}</div>`;
  }

  function advance(item) {
    const current = get(item);
    return current.status === "completed" ? current :
      set(item, "watching", Math.min(current.seen + 1, total(item) || 10000));
  }

  function writeProgress(write, signal) {
    if (signal.aborted) return;
    const locks = window.navigator?.locks;
    // Both the read and the write belong inside the same cross-tab lock.
    return locks ? locks.request(key, { signal }, write) : write();
  }

  function filters(items, current) {
    const counts = Object.fromEntries(statuses.map(([id]) => [id, 0]));
    const entries = records();
    for (const item of items) counts[get(item, entries).status]++;
    return [["all", "全部"], ...statuses]
      .map(
        ([id, name]) =>
          `<button type="button" data-watch-status="${id}" aria-pressed="${current === id}">${name}<span>${id === "all" ? items.length : counts[id]}</span></button>`,
      )
      .join("");
  }
  function byStatus(items, status) {
    if (status === "all") return items;
    const entries = records();
    return items.filter((item) => get(item, entries).status === status);
  }

  function continueWatching(items, limit = 3) {
    const entries = records();
    const stamp = item => {
      const time = entries[item.id]?.updatedAt;
      return Number.isSafeInteger(time) && time > 0 ? time : 0;
    };
    return items.filter(item => get(item, entries).status === "watching")
      .sort((a, b) => stamp(b) - stamp(a)).slice(0, limit);
  }

  function mount(host, item, { isSaved, ensureSaved, onSaved }) {
    const count = total(item),
      state = get(item);
    const lifetime = new AbortController();
    let stored = state, inCollection = isSaved(), joinOnSave = !inCollection;
    host.innerHTML = `<details class="watchlist-editor"${state.recorded || isSaved() ? " open" : ""}><summary><strong>观看记录</strong><span data-watch-summary>${A.esc(summary(item))}</span>${A.icon("right")}</summary><form class="watchlist-form"><label>状态<select name="status" aria-label="观看状态">${statuses.map(([id, name]) => `<option value="${id}"${id === state.status ? " selected" : ""}>${name}</option>`).join("")}</select></label><label${count === 1 ? " hidden" : ""}>已看集数<span class="watchlist-count"><input name="seen" type="number" min="0" max="${count || 10000}" step="1" value="${state.seen}" required aria-label="已看集数">${count ? `<span>/ ${count} 集</span>` : "<span>集</span>"}</span></label><div class="watchlist-actions"><button type="submit" class="button solid" data-watch-save>保存进度</button><button type="button" class="button outline" data-watch-next>${count === 1 ? "看完了" : "+ 看一集"}</button></div><p class="watchlist-help">按当前版本记录，进度仅保存在此浏览器</p><p class="watchlist-status" role="status" aria-live="polite"></p></form></details>`;
    const form = host.querySelector("form"),
      select = form.elements.status,
      input = form.elements.seen;
    const message = host.querySelector(".watchlist-status"),
      next = host.querySelector("[data-watch-next]"),
      save = host.querySelector("[data-watch-save]");
    const hasDraft = () => select.value !== stored.status || input.value !== String(stored.seen);
    function syncNext() {
      next.disabled =
        select.value === "completed" ||
        (!!count && Number(input.value) >= count);
    }
    function refreshSaved(explicit = false) {
      inCollection = isSaved();
      if (inCollection || explicit) joinOnSave = !inCollection;
      save.textContent = joinOnSave ? "保存并加入片单" : "保存进度";
    }
    function update(preserveDraft = false) {
      stored = get(item);
      if (!preserveDraft) {
        select.value = stored.status;
        input.value = stored.seen;
      }
      host.querySelector("[data-watch-summary]").textContent = summary(item, stored);
      syncNext();
    }
    async function commit(status, seen, increment = false) {
      if (lifetime.signal.aborted) return;
      const selectAtSubmit = select.value, inputAtSubmit = input.value;
      const draft = hasDraft();
      const join = joinOnSave;
      try {
        const result = await writeProgress(() => {
          const progress = increment && !draft ? advance(item) : set(item, status, seen);
          return { progress, saved: isSaved() || (join && ensureSaved()) };
        }, lifetime.signal);
        if (lifetime.signal.aborted) return;
        const { progress, saved } = result;
        onSaved(saved);
        update(select.value !== selectAtSubmit || input.value !== inputAtSubmit);
        refreshSaved();
        const note = `已记下：${summary(item, progress)}`;
        message.textContent = saved ? note : join ? "进度已保存，片单暂时未能写入。" : `${note}。这部作品仍在片单外。`;
      } catch (error) {
        if (!lifetime.signal.aborted) message.textContent = error.message;
      }
    }
    select.onchange = () => {
      if (select.value === "completed" && count) input.value = count;
      else if (select.value === "planned" || count === 1) input.value = 0;
      syncNext();
    };
    input.oninput = () => {
      if (count && Number(input.value) === count) select.value = "completed";
      else if (
        select.value === "completed" ||
        (select.value === "planned" && Number(input.value) > 0)
      )
        select.value = "watching";
      syncNext();
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (form.reportValidity()) commit(select.value, input.value);
    };
    next.onclick = () => {
      if (form.reportValidity() && select.value !== "completed")
        commit("watching", Math.min(Number(input.value) + 1, count || 10000), true);
    };
    watchStorage(({ progress, saved }) => {
      if (progress) update(hasDraft());
      if (!saved) return;
      const previous = inCollection;
      refreshSaved();
      if (previous === inCollection) return;
      onSaved(inCollection);
      message.textContent = inCollection ? "" : "这部作品已在另一标签页移出片单，保存只会更新观看进度。";
    }, lifetime.signal);
    update();
    refreshSaved();
    return {
      refresh: () => refreshSaved(true),
      destroy: () => lifetime.abort(),
    };
  }

  function openEditor(item, { signal, onClose }) {
    if (signal.aborted) return;
    const dialog = document.createElement("dialog");
    dialog.className = "watchlist-dialog";
    dialog.dataset.guideModal = "watchlist-dialog";
    dialog.setAttribute("aria-labelledby", "watchlist-dialog-title");
    dialog.innerHTML = `<header><h2 id="watchlist-dialog-title">${A.esc(item.title)}</h2><div class="page-guide-tools">
      <button class="page-guide-launch" type="button" data-page-guide aria-label="观看进度使用指引" title="使用指引"><span aria-hidden="true">?</span></button>
      <button class="text-link" type="button" data-watch-close>关闭</button>
    </div></header><div data-watch-form></div>`;
    let changed = false;
    const isSaved = () => window.RoamCollection.read().some((row) => row.id === item.id);
    const editor = mount(dialog.querySelector("[data-watch-form]"), item, {
      isSaved, ensureSaved: () => isSaved() || window.RoamCollection.toggle(item, { silent: true }),
      onSaved: () => { changed = true; },
    });
    const close = () => dialog.close();
    dialog.querySelector("[data-watch-close]").onclick = close;
    signal.addEventListener("abort", close, { once: true });
    dialog.addEventListener("close", () => {
      signal.removeEventListener("abort", close);
      editor.destroy();
      dialog.remove();
      if (!signal.aborted) onClose(changed);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector("select").focus();
  }

  window.RoamWatchlist = {
    recommendationExclusions,
    watchStorage,
    statuses,
    validStatus,
    get,
    total,
    label,
    summary,
    set,
    advance,
    writeProgress,
    card,
    filters,
    byStatus,
    continueWatching,
    mount,
    openEditor,
  };
})();
