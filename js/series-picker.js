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

  function mount(container, current) {
    const controller = new AbortController(),
      currentId = Number(current.id);
    let alive = true,
      timer,
      attempts = 0,
      result,
      pendingDraw;

    function draw(loading = false, failed = false) {
      const supplied = (result?.items || []).filter(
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
            String(a.date || "9999").localeCompare(String(b.date || "9999")) ||
            a.id - b.id,
        ),
        focused = container.contains(document.activeElement),
        note = failed
          ? "暂时未能更新关联动画，当前作品资料仍可查看。"
          : loading
            ? "正在整理关联动画…当前作品资料可继续查看。"
            : result?.refreshing || result?.continuing
              ? "已有版本可先查看，更多关联仍在整理。"
              : result?.partial || result?.stale
                ? "按公开关联整理，可能尚有未收录版本。集数仅对应当前条目。"
                : "按年份排列，集数仅对应当前条目。";
      const existing = container.querySelector("select");
      if (existing && document.activeElement === existing) {
        // Keep the native dropdown intact while it is being used. Newly
        // verified options can appear after the user leaves the control.
        pendingDraw = { loading, failed };
        container.querySelector(".series-picker-note").textContent = note;
        return;
      }
      pendingDraw = null;
      container.className = "series-picker";
      const retry =
        failed || (!loading && (result?.refreshing || result?.continuing));
      container.innerHTML = `<label class="series-picker-label"><span>季 · 特别篇 · 剧场版</span><select aria-label="选择季、特别篇或剧场版"${items.length < 2 ? " disabled" : ""}>${items
        .map((item) => {
          const kind =
              item.kind ||
              { TV: "TV动画", WEB: "网络动画", 剧场版: "电影" }[item.format] ||
              item.format ||
              "动画",
            title = `${item.year || "年份待定"} · ${kind} · ${item.title}`;
          return `<option value="${item.id}"${item.id === currentId ? " selected" : ""}>${esc(title)}</option>`;
        })
        .join(
          "",
        )}</select></label><p class="series-picker-note"${loading ? ' role="status"' : ""}>${esc(note)}${!loading && !retry && items.length === 1 ? " 暂未收录其它关联动画。" : ""}${retry ? `<button type="button" data-series-retry>${failed ? "重试" : "刷新关联"}</button>` : ""}</p>`;
      const select = container.querySelector("select");
      select.onchange = () => {
        const id = Number(select.value);
        if (id !== currentId && byId.has(id)) window.RoamNavigation.go(route(id));
      };
      select.onblur = () => {
        if (!pendingDraw) return;
        queueMicrotask(() => {
          if (alive && pendingDraw)
            draw(pendingDraw.loading, pendingDraw.failed);
        });
      };
      container
        .querySelector("[data-series-retry]")
        ?.addEventListener("click", () => {
          attempts = 0;
          load();
        });
      if (focused && !select.disabled) select.focus({ preventScroll: true });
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
        const loading =
          Boolean(data.refreshing || data.continuing) && attempts < 18;
        draw(loading);
        if (loading) timer = setTimeout(load, 1800);
      } catch (error) {
        if (alive && error.name !== "AbortError") draw(false, true);
      }
    }
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
      controller.abort();
    };
  }

  window.RoamSeriesPicker = { mount };
})();
