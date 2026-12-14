/* Read the official notice attached to the active map event. */
(() => {
  "use strict";
  const { esc, icon } = window.Roam;
  const Notices = window.RoamAnnouncementAI;

  function markup(id, eventId = "") {
    if (!Notices.canRead(id)) return "";
    return `<section class="map-notice-ai" data-map-notice="${id}" data-map-notice-for="${esc(eventId)}">
      <button type="button" class="text-link" data-map-read-notice data-map-notice-focus="toggle"
        aria-expanded="false" aria-controls="map-notice-result">读公告要点</button>
      <div class="map-notice-result ai-response" id="map-notice-result" role="region" aria-labelledby="map-notice-title"
        data-map-notice-focus="result" tabindex="-1" hidden>
        <header class="ai-response-heading">
          <strong class="ai-response-title" id="map-notice-title">原文要点</strong>
          <span class="ai-response-provider" data-map-notice-provider hidden></span>
        </header>
        <p class="ai-response-status" data-map-notice-status role="status" hidden></p>
        <div data-map-notice-content aria-live="polite"></div>
        <div class="map-notice-actions" data-map-notice-actions hidden>
          <button type="button" class="text-link" data-map-notice-retry data-map-notice-focus="retry" hidden>重试原文要点</button>
          <button type="button" class="text-link" data-map-notice-ai data-map-notice-focus="ai" hidden>用武大 AI 解读</button>
          <button type="button" class="text-link" data-map-notice-source data-map-notice-focus="source" hidden>查看原文要点</button>
        </div>
      </div>
    </section>`;
  }

  function bind(panel, { events, choose }) {
    let key = "", id = "", open = false, mode = "source", failure = "";
    let source, generated, pending, checking, aiAvailable;
    const painted = new WeakMap();
    const host = () => panel.querySelector("[data-map-notice]");
    const keyFor = (section) => section ? section.dataset.mapNotice + "|" + section.dataset.mapNoticeFor : "";
    const focusHint = () => {
      const active = document.activeElement;
      return host()?.contains(active) ? active.dataset.mapNoticeFocus || "" : "";
    };

    function notes(data) {
      const records = events().filter((record) => record.announcementId === id);
      const sessions = data.events.filter((row) => row?.venue && row.start && row.end).map((row) => {
        const mapped = records.find((event) => event.city === row.city && event.venue === row.venue &&
          event.start === row.start && event.end === row.end);
        const date = row.start === row.end ? row.start : `${row.start} — ${row.end}`;
        const place = [row.city, row.venue].filter(Boolean).join(" · ");
        return `<li><span>${esc(place)} <time>${esc(date)}</time></span>
          ${mapped ? `<button type="button" class="text-link" data-map-notice-event="${esc(mapped.id)}"
            data-map-notice-focus="${esc("event-" + mapped.id)}">定位 ${icon("right")}</button>` : ""}</li>`;
      });
      const article = data.kind === "source" && typeof data.excerpt === "string" ? data.excerpt.trim() : "";
      const excerpt = article.length > 220 ? article.slice(0, 220).trimEnd() + "…" : article;
      return `<p>${esc(data.summary)}</p>
        ${excerpt && excerpt !== data.summary ? `<p class="map-notice-excerpt">${esc(excerpt)}</p>` : ""}
        ${sessions.length ? `<ul>${sessions.join("")}</ul>` : ""}
        ${data.kind === "ai" ? '<p class="ai-response-meta">基于公告提取资料</p>' : ""}
        ${data.checks.length ? `<p class="ai-response-meta">回原文核对 · ${esc(data.checks.join("、"))}</p>` : ""}`;
    }

    function render(hint = focusHint()) {
      const section = host();
      if (!section || keyFor(section) !== key) return;
      const output = section.querySelector("#map-notice-result");
      const toggle = section.querySelector("[data-map-read-notice]");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "收起公告要点" : "读公告要点";
      output.hidden = !open;
      if (!open) return;
      const data = mode === "ai" && generated ? generated : source;
      const content = output.querySelector("[data-map-notice-content]");
      const provider = output.querySelector("[data-map-notice-provider]");
      const status = output.querySelector("[data-map-notice-status]");
      const retry = output.querySelector("[data-map-notice-retry]");
      const requestAI = output.querySelector("[data-map-notice-ai]");
      const original = output.querySelector("[data-map-notice-source]");
      const generatedShown = data?.kind === "ai";
      output.querySelector("#map-notice-title").textContent = generatedShown ? "公告解读" : "原文要点";
      provider.hidden = !data;
      provider.textContent = generatedShown ? "武大 AI" : "原文核对";
      if (painted.get(content) !== data) {
        content.innerHTML = data ? notes(data) : "";
        painted.set(content, data);
      }
      status.textContent = pending ? (pending.mode === "ai" ? "正在解读公告…" : "正在读取原文要点…")
        : failure === "ai" ? "AI 暂时无法解读，可以继续阅读原文要点。"
          : failure === "source" ? "暂时读不到原文要点，可以重试。" : "";
      status.hidden = !status.textContent;
      status.toggleAttribute("data-pending", Boolean(pending));
      output.dataset.state = pending ? "pending" : failure ? "error" : "ready";
      retry.hidden = failure !== "source";
      requestAI.hidden = !source || Boolean(pending) || generatedShown || !(aiAvailable || generated);
      requestAI.textContent = generated ? "查看 AI 解读" : failure === "ai" ? "重试 AI 解读" : "用武大 AI 解读";
      original.hidden = !(generatedShown || pending?.mode === "ai");
      original.textContent = pending?.mode === "ai" ? "继续读原文" : "查看原文要点";
      output.querySelector("[data-map-notice-actions]").hidden = retry.hidden && requestAI.hidden && original.hidden;
      if (hint && !panel.hidden) {
        const target = section.querySelector(`[data-map-notice-focus="${CSS.escape(hint)}"]`);
        if (target && !target.closest("[hidden]")) {
          if (target !== document.activeElement) target.focus({ preventScroll: true });
        } else output.focus({ preventScroll: true });
      }
    }

    function suspend() {
      pending?.controller.abort();
      checking?.abort();
      pending = checking = null;
      open = false;
      mode = "source";
      failure = "";
      render("");
    }

    function refresh(hint) {
      const section = host();
      const next = keyFor(section);
      if (next !== key) {
        suspend();
        key = next;
        id = section?.dataset.mapNotice || "";
        source = generated = undefined;
        aiAvailable = false;
      }
      render(hint);
    }

    async function checkService() {
      if (checking || aiAvailable || generated) return;
      const check = new AbortController();
      checking = check;
      try {
        const status = await Notices.serviceStatus(check.signal);
        if (checking === check) aiAvailable = status?.available === true;
      } catch {
        if (checking === check) aiAvailable = false;
      } finally {
        if (checking === check) {
          checking = null;
          render();
        }
      }
    }

    async function request(kind) {
      if (pending || !open || !id) return;
      mode = kind;
      failure = "";
      const operation = { controller: new AbortController(), mode: kind };
      pending = operation;
      render();
      try {
        const result = await Notices.read(id, operation.controller.signal, kind === "source");
        if (pending !== operation) return;
        if (result.kind === "ai") generated = result;
        else {
          source = result;
          mode = "source";
          if (kind === "ai") failure = "ai";
        }
      } catch {
        if (pending === operation) {
          failure = kind;
          mode = "source";
        }
      } finally {
        if (pending === operation) {
          pending = null;
          render();
        }
      }
    }

    function activate(event) {
      const button = event.target.closest("button[data-map-notice-focus]");
      if (!button || !host()?.contains(button) || button.hidden) return;
      const stop = button.dataset.mapNoticeEvent;
      if (stop) {
        const record = events().find((item) => item.id === stop && item.announcementId === id);
        if (record) choose(record);
      } else if (button.hasAttribute("data-map-read-notice")) {
        if (open) return suspend();
        open = true;
        if (source) render();
        else request("source");
        checkService();
      } else if (button.hasAttribute("data-map-notice-retry")) request("source");
      else if (button.hasAttribute("data-map-notice-ai")) {
        if (generated) {
          mode = "ai";
          render();
        } else if (aiAvailable) request("ai");
      } else if (button.hasAttribute("data-map-notice-source")) {
        pending?.controller.abort();
        pending = null;
        mode = "source";
        failure = "";
        render();
      }
    }

    panel.addEventListener("click", activate);
    return {
      refresh, suspend, focusHint,
      dispose() {
        suspend();
        panel.removeEventListener("click", activate);
      },
    };
  }

  window.RoamMapNoticeAI = { markup, bind };
})();
