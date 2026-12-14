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
    const activityGrid = find(".related-event-grid"), newsList = find("#work-news");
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

    async function readNews(retry) {
      const hadFocus = retry && document.activeElement === retry;
      if (retry) {
        retry.disabled = true;
        retry.textContent = "正在读取…";
      }
      newsList.setAttribute("aria-busy", "true");
      const feed = await A.loadFeed(Boolean(retry));
      if (!alive) return;
      const items = feed.items.filter((item) => item.work === work.id).slice(0, 5);
      newsList.innerHTML = items.map((item) =>
        `<a href="${esc(A.safeURL(item.url))}" target="_blank" rel="noopener noreferrer"><time>${esc(item.published || "")}</time><strong>${esc(item.title)}</strong>${A.icon("external")}</a>`,
      ).join("");
      if (feed.error) {
        newsList.insertAdjacentHTML("afterbegin", `<div class="work-news-recovery">
          <p>${items.length ? "这次没读到最新消息，下面的内容已收录。" : "这次没能读到作品动态。"}</p>
          <button type="button" class="text-link" data-work-news-retry>重试</button></div>`);
      } else if (!items.length) {
        newsList.innerHTML = `<p>近期暂无收录的消息。<a href="${esc(A.safeURL(work.site))}" target="_blank" rel="noopener noreferrer">去官网看看 ${A.icon("external")}</a></p>`;
      }
      newsList.removeAttribute("aria-busy");
      if (hadFocus && document.activeElement === document.body && !newsList.closest("[hidden]")) {
        (find("[data-work-news-retry]") || $("a", newsList))?.focus({ preventScroll: true });
      }
    }
    newsList.addEventListener("click", (event) => {
      const retry = event.target.closest("[data-work-news-retry]");
      if (retry && !retry.disabled) void readNews(retry);
    });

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
        void readNews();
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
