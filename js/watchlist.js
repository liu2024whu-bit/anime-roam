/* 当前版本的私人观看记录，仅保存在本机；不发送给资料源。 */
(() => {
  "use strict";
  const A = window.Roam;
  const key = "roam.catalog-progress-v1";
  const statuses = [
    ["planned", "想看"],
    ["watching", "在看"],
    ["completed", "看过"],
    ["paused", "搁置"],
  ];
  const validStatus = (value) => statuses.some(([id]) => id === value);
  const validId = (value) =>
    Number.isSafeInteger(Number(value)) && Number(value) > 0;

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

  function get(item) {
    const row = validId(item.id) ? records()[String(item.id)] : null;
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

  function label(status) {
    return statuses.find(([id]) => id === status)?.[1] || "想看";
  }

  function summary(item) {
    const state = get(item),
      count = total(item);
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
    items[String(item.id)] = { status, seen };
    try {
      localStorage.setItem(key, JSON.stringify({ version: 1, items }));
    } catch {
      throw new Error("暂时无法保存，请检查浏览器是否允许本地存储。");
    }
    return get(item);
  }

  function card(item, link) {
    return `<div class="watchlist-card"><span>${A.esc(summary(item))}</span><a href="${A.esc(link)}" aria-label="记录${A.esc(item.title)}的观看进度">记进度 ${A.icon("right")}</a></div>`;
  }

  function filters(items, current) {
    const counts = Object.fromEntries(statuses.map(([id]) => [id, 0]));
    for (const item of items) counts[get(item).status]++;
    return [["all", "全部"], ...statuses]
      .map(
        ([id, name]) =>
          `<button type="button" data-watch-status="${id}" aria-pressed="${current === id}">${name}<span>${id === "all" ? items.length : counts[id]}</span></button>`,
      )
      .join("");
  }

  function mount(host, item, { isSaved, ensureSaved, onSaved }) {
    const count = total(item),
      state = get(item);
    let alive = true;
    host.innerHTML = `<details class="watchlist-editor"${state.recorded || isSaved() ? " open" : ""}><summary><strong>观看记录</strong><span data-watch-summary>${A.esc(summary(item))}</span>${A.icon("right")}</summary><form class="watchlist-form"><label>状态<select name="status" aria-label="观看状态">${statuses.map(([id, name]) => `<option value="${id}"${id === state.status ? " selected" : ""}>${name}</option>`).join("")}</select></label><label${count === 1 ? " hidden" : ""}>已看集数<span class="watchlist-count"><input name="seen" type="number" min="0" max="${count || 10000}" step="1" value="${state.seen}" required aria-label="已看集数">${count ? `<span>/ ${count} 集</span>` : "<span>集</span>"}</span></label><div class="watchlist-actions"><button type="submit" class="button solid" data-watch-save>保存进度</button><button type="button" class="button outline" data-watch-next>${count === 1 ? "看完了" : "+ 看一集"}</button></div><p class="watchlist-help">按当前版本记录，进度仅保存在此浏览器</p><p class="watchlist-status" role="status" aria-live="polite"></p></form></details>`;
    const form = host.querySelector("form"),
      select = form.elements.status,
      input = form.elements.seen;
    const message = host.querySelector(".watchlist-status"),
      next = host.querySelector("[data-watch-next]");
    function syncNext() {
      next.disabled =
        select.value === "completed" ||
        (!!count && Number(input.value) >= count);
    }
    function refreshSaved() {
      host.querySelector("[data-watch-save]").textContent = isSaved()
        ? "保存进度"
        : "保存并加入片单";
    }
    function update() {
      const saved = get(item);
      select.value = saved.status;
      input.value = saved.seen;
      host.querySelector("[data-watch-summary]").textContent = summary(item);
      syncNext();
      refreshSaved();
    }
    function commit(status, seen) {
      if (!alive) return;
      try {
        set(item, status, seen);
        const saved = ensureSaved();
        onSaved(saved);
        update();
        message.textContent = saved
          ? `已记下：${summary(item)}`
          : "进度已保存，片单暂时未能写入。";
      } catch (error) {
        message.textContent = error.message;
      }
    }
    select.onchange = () => {
      if (select.value === "completed" && count) input.value = count;
      if (select.value === "planned") input.value = 0;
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
        commit("watching", Math.min(Number(input.value) + 1, count || 10000));
    };
    update();
    return {
      refresh: refreshSaved,
      destroy: () => {
        alive = false;
      },
    };
  }

  window.RoamWatchlist = {
    recommendationExclusions,
    statuses,
    validStatus,
    get,
    total,
    label,
    summary,
    set,
    card,
    filters,
    mount,
  };
})();
