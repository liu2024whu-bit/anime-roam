/* Read the official notice attached to the active map event. */
(() => {
  "use strict";
  const { esc, icon } = window.Roam;
  const Notices = window.RoamAnnouncementAI;

  function markup(id) {
    if (!Notices.canRead(id)) return "";
    return `<section class="map-notice-ai" data-map-notice="${id}">
      <button type="button" class="text-link" data-map-read-notice aria-expanded="false" aria-controls="map-notice-result">武大 AI 读公告</button>
      <div class="map-notice-result ai-response" id="map-notice-result" role="region" aria-label="武大 AI 公告解读" aria-live="polite" hidden></div>
    </section>`;
  }

  function bind(panel, { events, choose }) {
    let activeId, open = false, pending, data, error;
    const host = () => panel.querySelector("[data-map-notice]");

    function render() {
      const section = host();
      if (!section || section.dataset.mapNotice !== activeId) return;
      const output = section.querySelector("#map-notice-result");
      const button = section.querySelector("[data-map-read-notice]");
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "收起 AI 解读" : "武大 AI 读公告";
      output.hidden = !open;
      if (!open) return;
      const heading = '<header class="ai-response-heading"><strong class="ai-response-title">公告要点</strong><span class="ai-response-provider">武大 AI</span></header>';
      if (pending) {
        output.dataset.state = "pending";
        output.innerHTML = heading + '<p class="ai-response-status" role="status" data-pending>正在整理公告要点…</p>';
        return;
      }
      if (error) {
        output.dataset.state = "error";
        output.innerHTML = heading + `<p class="ai-response-status" role="status">${esc(error)}</p><button type="button" class="text-link" data-map-notice-retry>重新解读</button>`;
        return;
      }
      if (!data) return;
      const records = events().filter((record) => record.announcementId === activeId);
      const sessions = data.events.map((row) => {
        const mapped = records.find((event) => event.city === row.city && event.venue === row.venue &&
          event.start === row.start && event.end === row.end);
        const date = row.start === row.end ? row.start : `${row.start} — ${row.end}`;
        const place = [row.city, row.venue].filter(Boolean).join(" · ");
        return `<li><span>${esc(place)} <time>${esc(date)}</time></span>
          ${mapped ? `<button type="button" class="text-link" data-map-notice-event="${esc(mapped.id)}">定位 ${icon("right")}</button>` : ""}</li>`;
      });
      output.dataset.state = "ready";
      output.innerHTML = heading + `<p>${esc(data.summary)}</p>
        ${sessions.length ? `<ul>${sessions.join("")}</ul>` : ""}
        ${data.checks.length ? `<p class="ai-response-meta">回原文核对 · ${esc(data.checks.join("、"))}</p>` : ""}`;
    }

    function refresh() {
      const id = host()?.dataset.mapNotice;
      if (id !== activeId) {
        pending?.abort();
        activeId = id;
        pending = data = error = null;
        open = false;
      }
      render();
    }

    async function request() {
      if (pending || !activeId) return;
      open = true;
      error = null;
      const controller = new AbortController();
      pending = controller;
      render();
      try {
        const result = await Notices.read(activeId, controller.signal);
        if (pending === controller) data = result;
      } catch {
        if (pending === controller) error = "暂时无法整理，可以重试或查看原公告";
      } finally {
        if (pending === controller) {
          pending = null;
          render();
        }
      }
    }

    function activate(event) {
      const button = event.target.closest("[data-map-read-notice], [data-map-notice-retry], [data-map-notice-event]");
      if (!button) return;
      const id = button.dataset.mapNoticeEvent;
      if (id) {
        const record = events().find((item) => item.id === id && item.announcementId === activeId);
        if (record) choose(record);
      } else if (button.hasAttribute("data-map-read-notice") && open) {
        open = false;
        render();
      } else if (data) {
        open = true;
        render();
      } else if (pending) {
        open = true;
        render();
      } else request();
    }

    panel.addEventListener("click", activate);
    return { refresh, dispose() { pending?.abort(); pending = null; panel.removeEventListener("click", activate); } };
  }

  window.RoamMapNoticeAI = { markup, bind };
})();
