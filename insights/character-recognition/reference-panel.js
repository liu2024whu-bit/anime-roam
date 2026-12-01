/* Keep the trained model's scores and the reference-library results independently inspectable. */
(() => {
  "use strict";
  const A = window.Roam;
  const Library = window.RoamCharacterReference;
  const workIds = { naruto: 3425, hei: 159725, kimetsu: 245665, linkclick: 320224, btth: 153197 };

  function mount(root, { work, enabled, onScope, onCandidates }) {
    const controls = A.$("#character-reference-controls", root);
    const scope = A.$("#character-reference-work", root);
    const availability = A.$("#character-reference-availability", root);
    const retry = A.$("#character-reference-retry", root);
    const roster = A.$("#character-reference-roster", root);
    const search = A.$("#character-reference-search", root);
    const rosterList = A.$("#character-reference-roster-list", root);
    const rosterCaption = A.$("#character-reference-roster-caption", root);
    const more = A.$("#character-reference-more", root);
    const panel = A.$("#character-references", root);
    const note = A.$("#character-reference-result-note", root);
    const matches = A.$("#character-reference-matches", root);
    let index, query, frame, controller, shownCandidates;
    const pageSize = 18;
    let rosterLimit = pageSize;
    const selectedWork = () => Number(scope.value) || 0;
    const terms = (value) => value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

    function roleCard(entry) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = Library.source(entry);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const art = document.createElement("span");
      art.className = "character-reference-art";
      art.setAttribute("aria-hidden", "true");
      if (index.sprite) {
        const { columns, rows } = index.sprite;
        art.style.backgroundSize = `${columns * 100}% ${rows * 100}%`;
        art.style.backgroundPosition = `${(entry.row % columns) * 100 / Math.max(1, columns - 1)}% ${Math.floor(entry.row / columns) * 100 / Math.max(1, rows - 1)}%`;
      }
      const copy = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = entry.name;
      const title = document.createElement("small");
      title.textContent = entry.title;
      copy.append(name, title);
      link.append(art, copy);
      item.append(link);
      return item;
    }

    function showRoster() {
      if (!index || !roster.open) return;
      const work = selectedWork();
      const key = terms(search.value);
      const entries = index.entries.filter((entry) =>
        (!work || entry.work === work) && (!key ||
          [entry.name, entry.original, entry.title].some((value) => terms(value).includes(key))));
      const remaining = Math.max(0, entries.length - rosterLimit);
      rosterCaption.textContent = entries.length
        ? `${entries.length} 个角色${remaining ? `，已显示 ${rosterLimit} 个` : ""}`
        : "没找到匹配的角色。可以试试别名，或换一部作品。";
      rosterList.replaceChildren(...entries.slice(0, rosterLimit).map(roleCard));
      more.hidden = remaining === 0;
      more.textContent = remaining ? `再看 ${Math.min(remaining, pageSize)} 个角色` : "查看更多角色";
    }

    function render() {
      if (!index || !query) return;
      const work = selectedWork();
      const close = Library.candidates(index, query.features, query.profile, work, query.distances);
      const key = close.map(({ id }) => id).join(",");
      const entering = panel.hidden;
      if (key !== shownCandidates) {
        shownCandidates = key;
        matches.replaceChildren(...close.map(roleCard));
        if (!entering) window.RoamPageMotion.sequence(matches.children, { distance: 5 });
      }
      note.toggleAttribute("data-pending", Boolean(query.pending));
      note.textContent = query.pending ? (close.length ? "已显示本机候选，正在进一步比对…" : "正在进一步对照参考图…") : close.length
        ? work ? `《${index.titles.get(work)}》 · 点开候选核对角色资料` : "点开候选核对资料，也可选作品缩小范围。"
        : "暂未找到相近画面。可把选区缩到一位角色，或按名字查。";
      panel.hidden = false;
      A.$("#character-reference-title", panel).textContent = close.length ? "参考图候选" : "参考图对照";
      onCandidates(close.length, Boolean(query.pending));
      if (entering) window.RoamPageMotion.reveal(panel, { scope: "panel", distance: 5, duration: 195 });
    }

    function compare() {
      if (!index || !query) return;
      if (!frame) { render(); return; }
      const pixels = frame;
      frame = null;
      const current = query;
      controller = new AbortController();
      current.pending = true;
      render();
      Library.compare(pixels, controller.signal).then((distances) => {
        if (query !== current) return;
        current.pending = false;
        current.distances = distances;
        render();
      });
    }

    function load() {
      retry.hidden = true;
      availability.textContent = "正在读取角色参考库…";
      Library.load().then((data) => {
        index = data;
        if (data.sprite) root.style.setProperty("--character-reference-sprite", `url("${data.sprite.url}")`);
        scope.replaceChildren(new Option("全部参考作品", ""), ...[...index.titles].map(([id, name]) => new Option(name, id)));
        const requested = workIds[work] || Number(String(work || "").replace(/^bgm-/, ""));
        if (index.titles.has(requested)) scope.value = String(requested);
        scope.disabled = false;
        roster.hidden = false;
        availability.textContent = `参考库 · ${data.titles.size} 部作品、${data.entries.length} 个角色`;
        showRoster();
        onScope();
        compare();
      }).catch(() => {
        availability.textContent = "参考库暂时无法打开";
        retry.hidden = false;
      });
    }
    if (enabled) {
      controls.hidden = false;
      retry.onclick = load;
      roster.addEventListener("toggle", showRoster);
      search.oninput = (event) => {
        if (event.isComposing) return;
        rosterLimit = pageSize;
        showRoster();
      };
      search.addEventListener("compositionend", () => {
        rosterLimit = pageSize;
        showRoster();
      });
      more.onclick = () => {
        const previous = rosterLimit;
        rosterLimit += pageSize;
        showRoster();
        rosterList.children[previous]?.querySelector("a")?.focus();
      };
      scope.onchange = () => {
        onScope();
        rosterLimit = pageSize;
        showRoster();
        render();
      };
      load();
    }
    return {
      includes(role) {
        const work = selectedWork();
        return !work || workIds[role?.work] === work;
      },
      prepare(pixels) { if (enabled) frame = pixels.slice().buffer; },
      update(features, profile) {
        query = features && { features, profile };
        compare();
      },
      clear() {
        controller?.abort();
        controller = null;
        frame = null;
        query = null;
        panel.hidden = true;
      },
    };
  }

  window.RoamCharacterReferencePanel = { mount };
})();
