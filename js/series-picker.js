/* Each season/film keeps its source subject ID; the editorial shelf stays small. */
(() => {
  "use strict";
  const A = window.Roam,
    { esc } = A;

  function route(id) {
    const params = A.routeParams(),
      original = params.get("from"),
      from = /^\/discover(?:\?|$)/.test(original || "") ? original : "",
      workRoute = window.RoamWorkView?.subjectRoute(id, from, {
        panel: params.get("panel"),
        person: params.get("person"),
      });
    return (
      workRoute ||
      "#/subject/" + id + (from ? "?" + new URLSearchParams({ from }) : "")
    );
  }

  function mount(container, current, onSeries, localEditions = []) {
    const controller = new AbortController(),
      currentId = Number(current.id);
    let alive = true,
      timer,
      attempts = 0,
      result,
      pendingDraw;

    function draw(loading = false, failed = false) {
      const supplied = [...localEditions, ...(result?.items || [])].filter(
          (item) =>
            Number.isSafeInteger(item.id) &&
            item.id > 0 &&
            typeof item.title === "string" &&
            item.title.trim(),
        ),
        byId = new Map(supplied.map((item) => [item.id, item]));
      if (!byId.has(currentId)) byId.set(currentId, current);
      const items = [...byId.values()].sort(
          (a, b) =>
            String(a.date || a.year || "9999").localeCompare(String(b.date || b.year || "9999")) ||
            a.id - b.id,
        ),
        focused = container.contains(document.activeElement),
        note = failed && items.length > 1
          ? "已列出站内收录的版本。"
          : failed
          ? "暂未读到其他版本。"
          : loading
            ? "正在读取其他版本…"
            : result?.refreshing || result?.continuing || result?.partial || result?.stale
              ? "当前显示已收录的版本。"
              : "";
      const existing = container.querySelector("select");
      if (existing && document.activeElement === existing) {
        // Keep the native dropdown intact while it is being used. Newly
        // verified options can appear after the user leaves the control.
        pendingDraw = { loading, failed };
        return;
      }
      pendingDraw = null;
      container.className = "series-picker";
      const retry =
        failed || (!loading && (result?.refreshing || result?.continuing));
      const label = localEditions.length && !window.RoamWorkView?.topicForSubject(currentId) ? "同名与分季" : "作品版本";
      const choices = items.length > 1 ? `<label class="series-picker-label"><span>${label}</span><select aria-label="选择作品版本">${items
        .map((item) => {
          const kind =
              item.kind ||
              { TV: "TV动画", WEB: "网络动画", 剧场版: "电影" }[item.format] ||
              item.format ||
              "动画",
            title = `${item.year || "年份待定"} · ${kind} · ${item.title}`;
          return `<option value="${item.id}"${item.id === currentId ? " selected" : ""}>${esc(title)}</option>`;
        })
        .join("")}</select></label>` : "";
      container.hidden = !choices && !retry;
      container.innerHTML = choices + ((choices && note || retry) ? `<p class="series-picker-note"${loading ? ' role="status"' : ""}>${esc(note)}${retry ? `<button type="button" data-series-retry>${failed ? "重试" : "刷新版本"}</button>` : ""}</p>` : "");
      const select = container.querySelector("select");
      if (select) {
        select.onchange = () => {
          const id = Number(select.value);
          if (id !== currentId && byId.has(id)) window.RoamNavigation.go(route(id));
        };
        select.onblur = () => {
          if (!pendingDraw) return;
          queueMicrotask(() => {
            if (alive && pendingDraw) draw(pendingDraw.loading, pendingDraw.failed);
          });
        };
      }
      container
        .querySelector("[data-series-retry]")
        ?.addEventListener("click", () => {
          attempts = 0;
          load();
        });
      if (focused) (select || container.querySelector("[data-series-retry]"))?.focus({ preventScroll: true });
    }

    async function load() {
      if (!alive) return;
      attempts++;
      if (!result) draw(true);
      try {
        const response = await fetch(`/api/subject/${currentId}/series`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
          }),
          data = await response.json();
        if (!alive) return;
        if (!response.ok || data.error || data.currentId !== currentId)
          throw new Error("关联资料暂不可用");
        result = data;
        window.RoamWorkView?.registerSeries(currentId, data.items || []);
        if (Array.isArray(data.items)) onSeries?.(data);
        const loading =
          Boolean(data.refreshing || data.continuing) && attempts < 18;
        draw(loading);
        if (loading) timer = setTimeout(load, 1800);
      } catch (error) {
        if (alive && error.name !== "AbortError") draw(false, true);
      }
    }
    if (localEditions.length > 1) draw();
    else load();
    return () => {
      alive = false;
      clearTimeout(timer);
      controller.abort();
    };
  }

  window.RoamSeriesPicker = { mount };
})();
