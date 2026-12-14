/* Keep the trained model's scores and the reference-library results independently inspectable. */
(() => {
  "use strict";
  const A = window.Roam;
  const Library = window.RoamCharacterReference;
  function mount(root, { work, workTitle, enabled, onScope, onCandidates }) {
    const localComparison = enabled && Library.localComparison;
    const enhance = A.$("#character-enhance", root);
    const preview = enhance.querySelector("canvas").getContext("2d");
    const submit = enhance.querySelector("button");
    const feedback = enhance.querySelector("[role=status]");
    let cloudEnabled = false;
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
    function referenceWork(id, title) {
      const numeric = /^(?:bgm-)?([1-9]\d*)$/.exec(id || "");
      if (numeric) return Number(numeric[1]);
      const name = title || window.RoamData?.work(id)?.title;
      if (!name || !index) return null;
      const matches = [...index.titles].filter(([, value]) => terms(value) === terms(name));
      return matches.length === 1 ? matches[0][0] : null;
    }

    function roleCard(entry) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = Library.source(entry);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const art = document.createElement("span");
      art.className = "character-reference-art";
      art.setAttribute("aria-hidden", "true");
      const url = A.availableImage(entry.portrait?.sprite.url);
      if (url) {
        const { sprite: { columns, rows }, row } = entry.portrait;
        art.style.backgroundImage = `url("${url}")`;
        art.style.backgroundSize = `${columns * 100}% ${rows * 100}%`;
        art.style.backgroundPosition = `${(row % columns) * 100 / Math.max(1, columns - 1)}% ${Math.floor(row / columns) * 100 / Math.max(1, rows - 1)}%`;
      } else {
        art.textContent = Array.from(entry.name).slice(0, 2).join("");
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

    function render({ matches: close, nearDuplicate, game }, work) {
      const trainedRole = query.comparison?.trainedRole;
      const comparison = nearDuplicate ? null : query.comparisonState;
      const confirmed = onCandidates(close, { comparison, game, trainedRole, nearDuplicate,
        cropCandidate: query.comparison?.cropCandidate,
        trainedCoverage: query.comparison?.trainedCoverage });
      if (!close.length || (confirmed && trainedRole)) {
        panel.hidden = true;
        return;
      }
      const key = close.map(({ id }) => id).join(",");
      const entering = panel.hidden;
      if (key !== shownCandidates) {
        shownCandidates = key;
        matches.replaceChildren(...close.map(roleCard));
        if (!entering) window.RoamPageMotion.sequence(matches.children, { distance: 5 });
      }
      note.textContent = work ? index.titles.get(work) || "" : "";
      panel.hidden = false;
      A.$("#character-reference-title", panel).textContent = game ? "游戏造型" : "参考图候选";
      if (entering) window.RoamPageMotion.reveal(panel, { scope: "panel", distance: 5, duration: 195 });
    }

    function updateOffer() {
      enhance.hidden = !cloudEnabled || !index || !query?.frame || !query.canCompare;
      if (enhance.hidden) {
        enhance.open = false;
        preview.clearRect(0, 0, 320, 320);
        return;
      }
      submit.disabled = query.comparisonState === "pending";
      feedback.textContent = query.comparisonState === "unavailable"
        ? "这次没能完成比对。可以稍后重试，或先看浏览器给出的候选。" : "";
    }

    function requestComparison(current, retry = false, consent = false) {
      if (!current.frame || current.comparisonState === "pending") return;
      const { pixels, submitted } = current.frame;
      controller = new AbortController();
      current.comparisonState = "pending";
      Library.compare(pixels, controller.signal, retry, { submitted, consent }).then((comparison) => {
        if (query !== current) return;
        current.comparison = comparison;
        current.comparisonState = comparison ? "ready" : "unavailable";
        if (comparison) current.frame = null;
        compare();
      });
    }

    function compare() {
      if (!index || !query) return;
      const current = query;
      const work = selectedWork();
      const game = Library.gameMatch(index, current.features, current.profile, work);
      if (game) {
        current.canCompare = false;
        updateOffer();
        render({ matches: [game], nearDuplicate: true, game: true }, work);
        return;
      }
      current.ranking ??= Library.match(index, current.features, current.profile, 0, index.entries.length);
      const result = Library.candidates(index, current.ranking, work, current.comparison?.distances);
      current.canCompare = !result.nearDuplicate;
      if (localComparison && current.canCompare && current.comparisonState === "idle") requestComparison(current);
      updateOffer();
      render(result, work);
    }

    function showCoverage() {
      const id = selectedWork();
      if (!id) {
        availability.textContent = `参考库收录 ${index.titles.size} 部作品、${index.entries.length} 位角色`;
        return;
      }
      const entries = index.entries.filter(entry => entry.work === id).length;
      availability.textContent = `这部作品有 ${entries} 位角色可比对`;
    }

    function load() {
      retry.hidden = true;
      availability.textContent = "正在读取角色参考库…";
      Library.load().then((data) => {
        index = data;
        scope.replaceChildren(new Option("全部参考作品", ""), ...[...index.titles].map(([id, name]) => new Option(name, id)));
        const requested = referenceWork(work, workTitle);
        if (index.titles.has(requested)) scope.value = String(requested);
        scope.disabled = false;
        roster.hidden = false;
        showCoverage();
        showRoster();
        // Loading the full library may finish after a candidate has been selected.
        if (selectedWork()) onScope();
        compare();
      }).catch(() => {
        availability.textContent = "参考库暂时无法打开";
        retry.hidden = false;
      });
    }
    if (enabled) {
      if (Library.cloudComparison) {
        Library.cloudAvailable().then(available => {
          cloudEnabled = available;
          updateOffer();
        });
        enhance.ontoggle = () => {
          if (enhance.open && query?.frame) {
            const pixels = new Uint8ClampedArray(query.frame.pixels);
            preview.putImageData(new ImageData(pixels, 320, 320), 0, 0);
          }
        };
        submit.onclick = event => {
          if (!event.isTrusted || !enhance.open || enhance.hidden || !query?.frame || !query.canCompare) return;
          const heading = A.$("#character-result-heading", root);
          heading.focus({ preventScroll: true });
          if (heading.getBoundingClientRect().top < 72) heading.scrollIntoView({ block: "center" });
          requestComparison(query, query.comparisonState === "unavailable", true);
          compare();
        };
      }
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
        showCoverage();
        onScope();
        rosterLimit = pageSize;
        showRoster();
        compare();
      };
      load();
    }
    return {
      roleForModel(modelId) {
        const match = /^bgm-([1-9]\d{0,8})$/.exec(modelId);
        const entry = match && index?.entries.find((role) => role.id === Number(match[1]));
        return entry ? {
          id: modelId,
          name: entry.name,
          title: entry.title,
          work: "bgm-" + entry.work,
          person: modelId,
          source: Library.source(entry),
        } : null;
      },
      includes(role) {
        const work = selectedWork();
        return !work || referenceWork(role?.work, role?.title) === work;
      },
      agrees(entry, role) {
        return Boolean(entry && role && entry.work === referenceWork(role.work, role.title) && entry.name === role.name);
      },
      prepare(pixels, submitted) {
        if (localComparison || (enabled && Library.cloudComparison)) frame = { pixels: pixels.slice().buffer, submitted };
      },
      update(features, profile) {
        query = features && { features, profile, frame, comparisonState: "idle" };
        frame = null;
        compare();
      },
      retryComparison() {
        if (!localComparison || query?.comparisonState !== "unavailable") return;
        requestComparison(query, true);
        compare();
      },
      clear() {
        controller?.abort();
        controller = null;
        frame = null;
        query = null;
        updateOffer();
        panel.hidden = true;
      },
    };
  }

  window.RoamCharacterReferencePanel = { mount };
})();
