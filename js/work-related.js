/* 作品章节与关联活动、资讯。 */
(() => {
  const A = window.Roam,
    { D, $, $$, esc } = A;
  const motion = window.RoamPageMotion;

  function mount(container, work) {
    let alive = true;
    const loadedPanels = new Set();
    const find = (selector) => $(selector, container);
    const chapters = D.chapters[work.id] || [];
    const chapterCopy = find("#chapter-copy");
    const chapterTabs = find(".chapter-tabs");
    const chapterButtons = $$("[data-chapter]", chapterTabs);
    let currentChapter;

    function showChapter(index) {
      if (index === currentChapter || !chapters[index]) return;
      const direction = Math.sign(index - (currentChapter ?? index));
      currentChapter = index;
      chapterCopy.textContent = chapters[index][1];
      chapterButtons.forEach((button) =>
        button.setAttribute("aria-pressed", String(+button.dataset.chapter === index)),
      );
      if (direction) motion.text(chapterCopy, { direction });
    }

    chapterButtons.forEach((button) =>
      button.addEventListener("click", () => showChapter(+button.dataset.chapter)),
    );
    showChapter(0);
    const stopChapterRail = motion.followTabs(chapterTabs);
    const activityGrid = find(".related-event-grid");
    let activityMarkup = "";
    function renderActivities(snapshot = {}) {
      const events = window.RoamEventCatalog.featured(
        window.RoamEventCatalog.fromSnapshot(D.events, snapshot).filter(
          (event) => event.work === work.id,
        ),
        A.today(),
        4,
      );
      const markup = events.map((event) => A.eventCard(event, true)).join("") ||
        '<p class="agenda-empty">这部作品暂时没有收录的活动</p>';
      if (markup === activityMarkup) return;
      const focused = activityGrid.contains(document.activeElement)
        ? document.activeElement.closest(".event-card")?.getAttribute("href")
        : null;
      activityGrid.innerHTML = markup;
      activityMarkup = markup;
      A.naturalControls(activityGrid);
      if (focused) {
        const cards = $$(".event-card", activityGrid);
        (
          cards.find((card) => card.getAttribute("href") === focused) ||
          cards[0]
        )?.focus({ preventScroll: true });
      }
    }
    function open(panel) {
      if (!alive || loadedPanels.has(panel)) return;
      if (panel === "events") {
        loadedPanels.add(panel);
        renderActivities();
        A.loadActivities().then((snapshot) => {
          if (alive) renderActivities(snapshot);
        });
      }
      if (panel === "news") {
        loadedPanels.add(panel);
        A.loadFeed().then((feed) => {
          if (!alive) return;
          find("#work-news").innerHTML =
            feed.items
              .filter((n) => n.work === work.id)
              .slice(0, 5)
              .map(
                (n) =>
                  `<a href="${esc(A.safeURL(n.url))}" target="_blank" rel="noopener noreferrer"><time>${esc(n.published || "")}</time><strong>${esc(n.title)}</strong>${A.icon("external")}</a>`,
              )
              .join("") || `<p>这部作品暂时没有新消息。<a href="${esc(A.safeURL(work.site))}" target="_blank" rel="noopener noreferrer">去官网看看 ${A.icon("external")}</a></p>`;
        });
      }
    }
    return {
      open,
      destroy() {
        alive = false;
        stopChapterRail();
      },
    };
  }
  window.RoamWorkRelated = { mount };
})();
