/* 重点作品共用一个外壳：版本资料、人物、画面、活动与情报。 */
(() => {
  "use strict";
  const A = window.Roam,
    { D, $, $$, esc } = A;
  const motion = window.RoamPageMotion;
  const topics = [
    {
      id: "hei",
      person: "hei",
      title: "小黑和他的伙伴",
      images: ["hei-keyvisual.jpg"],
      versions: [159725, 13603, 442114, 294880, 593863, 398151].map((id) => ({ id })),
    },
    {
      id: "naruto",
      person: "kakashi",
      title: "卡卡西与带土",
      images: ["topic-naruto-kannabi-03.jpg"],
      versions: [
        3425, 2782, 22107, 22109, 22108, 234552, 234731, 235203, 16605, 16528,
        4668, 20359, 22444, 33514, 38081, 109053, 39091, 16608, 467814,
      ].map((id) => ({ id })),
    },
    {
      id: "kimetsu",
      person: "giyu",
      title: "富冈义勇",
      images: ["giyu-episode02-03.jpg"],
      versions: [
        245665, 350764, 291494, 328195, 369768, 441939, 501958, 294137, 349032,
        349033, 317002, 322102, 422759, 410499, 484412, 469668, 569579,
      ].map((id) => ({ id })),
    },
  ];
  const folktales = D.spotlights.find(({ work }) => work === "folktales");
  const learnedVersions = new Map();

  function topicForSubject(id) {
    if (!/^[1-9]\d{0,9}$/.test(String(id))) return null;
    return (
      learnedVersions.get(Number(id)) ||
      topics.find((topic) =>
        topic.versions.some((version) => version.id === Number(id)),
      ) ||
      null
    );
  }

  function registerSeries(currentId, items) {
    const topic = topicForSubject(currentId);
    if (!topic) return;
    for (const item of items.slice(0, 36)) {
      if (!Number.isSafeInteger(item.id) || item.id < 1) continue;
      const existing = topicForSubject(item.id);
      if (!existing || existing.id === topic.id)
        learnedVersions.set(item.id, topic);
    }
  }

  function sourcePath(value) {
    return /^\/discover(?:\?|$)/.test(value || "") ? value : "";
  }

  function subjectRoute(id, from, { panel = "story", person } = {}) {
    const topic = topicForSubject(id);
    if (!topic) return null;
    if (!["story", "cast", "gallery", "events", "news"].includes(panel))
      panel = "story";
    const query = new URLSearchParams({ panel, subject: String(id) });
    if (/^[a-z][a-z0-9-]{0,39}$/.test(person || ""))
      query.set("person", person);
    if (sourcePath(from)) query.set("from", from);
    return "#/work/" + topic.id + "?" + query;
  }

  const coverFocus = {
    center: "50% 50%", top: "50% 20%", left: "25% 50%", right: "75% 50%",
  };
  function topicArt(images, className, { focus = "center", lazy = true, viewLabel = "", illustration = "" } = {}) {
    const artwork = images.map(A.availableImage).filter(Boolean);
    illustration = A.availableImage(illustration);
    const illustrated = !artwork.length && Boolean(illustration);
    if (illustrated) artwork.push(illustration);
    if (!artwork.length) return "";
    const position = Object.hasOwn(coverFocus, focus) ? coverFocus[focus] : coverFocus.center;
    const tag = viewLabel ? "button" : "div";
    const attributes = viewLabel ? `type="button" data-art-view aria-label="${esc(viewLabel)}"` : 'aria-hidden="true"';
    return `<${tag} class="topic-art ${className}" style="--topic-art-focus:${position}" ${attributes}>
      ${artwork.map((src, index) => `<span class="topic-art-cell" data-topic-art${illustrated ? " data-illustrated" : ""}><img class="topic-art-image"
        src="${esc(src)}" alt=""${index === 0 && illustration && !illustrated ? ` data-illustration-src="${esc(illustration)}"` : ""}
        ${lazy ? 'loading="lazy"' : ""} decoding="async" referrerpolicy="no-referrer"></span>`).join("")}
      ${illustration ? `<span class="topic-art-credit"${illustrated ? "" : " hidden"}>栏目插画</span>` : ""}
    </${tag}>`;
  }
  function topicCard({ id, title, label, href, images, focus, description, illustration }, index) {
    const headingId = esc("topic-" + id + "-title");
    return `<a class="hub-topic-card${description?.length > 180 ? " has-long-description" : ""}" data-work="${esc(id)}" href="${esc(href)}" aria-labelledby="${headingId}">
      ${topicArt(images, "hub-topic-image", { focus, lazy: index >= 2, illustration })}
      <div class="hub-topic-copy">
        ${label ? `<p class="hub-topic-work">${esc(label)}</p>` : ""}
        <h2 id="${headingId}">${esc(title)} ${A.icon("right")}</h2>
        ${description ? `<p class="hub-topic-description">${esc(description)}</p>` : ""}
      </div>
    </a>`;
  }
  function topicCards(from = "/discover?mode=topics", personal = []) {
    const [lead, ...curated] = topics.map((topic) => ({
      id: topic.id, title: topic.title, label: D.work(topic.id).title,
      href: "#/work/" + topic.id + "?" + new URLSearchParams({ panel: "cast", person: topic.person, from }),
      images: topic.images.map((image) => "assets/media/" + image),
      illustration: D.spotlights.find(entry => entry.work === topic.id)?.illustration,
    }));
    const illustrated = {
      id: folktales.work,
      title: folktales.title.join(""),
      label: folktales.label,
      href: folktales.href + "?" + new URLSearchParams({ from }),
      images: [folktales.image],
      illustration: folktales.illustration,
    };
    const pinned = personal.map((topic) => ({
      id: "user-" + topic.id, title: topic.title, label: "我的专题", href: topic.href,
      images: topic.cover ? [topic.cover] : [], focus: topic.focus,
      description: topic.description,
    }));
    return `<div class="hub-topic-grid">${[...pinned, lead, illustrated, ...curated].map(topicCard).join("")}</div>`;
  }
  function fitTopicArt(root, signal) {
    function inspect(image) {
      if (!image.classList?.contains("topic-art-image")) return;
      const frame = image.closest("[data-topic-art]");
      if (!frame) return;
      const { naturalWidth: width, naturalHeight: height } = image;
      if ((width < 56 || height < 44) && image.dataset.illustrationSrc) {
        image.src = image.dataset.illustrationSrc;
        delete image.dataset.illustrationSrc;
        frame.dataset.illustrated = "";
        return;
      }
      frame.hidden = width < 56 || height < 44;
      frame.dataset.artShape = width / height < .9 ? "portrait" : "landscape";
      const art = frame.parentElement;
      const visible = [...art.querySelectorAll(":scope > [data-topic-art]:not([hidden])")];
      art.hidden = !visible.length;
      const credit = art.querySelector(".topic-art-credit");
      if (credit) credit.hidden = !visible.some(cell => cell.hasAttribute("data-illustrated"));
      art.dataset.artShape = visible.length === 1 ? visible[0].dataset.artShape || "" : "";
      const cover = visible.length === 1 ? visible[0].firstElementChild : null;
      const layout = art.parentElement.style;
      if (cover?.naturalWidth && cover.naturalHeight)
        layout.setProperty("--topic-art-ratio", cover.naturalWidth / cover.naturalHeight);
      else layout.removeProperty("--topic-art-ratio");
    }
    for (const name of ["load", "error"]) {
      root.addEventListener(name, (event) => inspect(event.target), { capture: true, signal });
    }
    for (const image of root.querySelectorAll(".topic-art-image")) if (image.complete) inspect(image);
  }

  function sectionTabs(tabs, { attribute, prefix, label }) {
    return `<div class="hub-tabs" role="group" aria-label="${esc(label)}">${tabs.map(([id, title]) =>
      `<button type="button" ${attribute}="${id}" aria-controls="${prefix + id}" aria-pressed="false">${esc(title)}</button>`,
    ).join("")}</div>`;
  }

  function mount(root, work) {
    const requested = A.routeParams().get("subject"),
      requestedTopic = topicForSubject(requested);
    if (requestedTopic && requestedTopic.id !== work.id) {
      const params = A.routeParams();
      history.replaceState(
        history.state,
        "",
        subjectRoute(requested, params.get("from"), {
          panel: params.get("panel"),
          person: params.get("person"),
        }),
      );
      return mount(root, D.work(requestedTopic.id));
    }
    if (/^[1-9]\d{0,8}$/.test(requested || "") && !topicForSubject(requested)) {
      // An unverified future ID keeps its own details on a fresh/deep link;
      // it must never silently become the first season of this local topic.
      const from = sourcePath(A.routeParams().get("from")),
        query = from ? "?" + new URLSearchParams({ from }) : "";
      history.replaceState(history.state, "", "#/subject/" + requested + query);
      return window.RoamHub.mountSubject(root, requested);
    }
    root.innerHTML = window.RoamPages.workTemplate(work);
    let params = A.routeParams();
    const livePanels = window.RoamWorkRelated.mount(root, work),
      topic = topics.find((item) => item.id === work.id),
      version =
        topicForSubject(params.get("subject"))?.id === topic.id
          ? { id: Number(params.get("subject")) }
          : topic.versions[0],
      from = sourcePath(params.get("from")),
      detail = $(".work-detail", root),
      story = $(".detail-stories", root),
      cast = $(".cast-section", root),
      gallery = $("[data-work-gallery]", root),
      activities = $("[data-work-events]", root),
      news = $("[data-work-news]", root);
    let stopSubject, guide;
    params.set("subject", String(version.id));

    const header = document.createElement("header");
    header.className = "wrap work-view-header";
    header.innerHTML = `<a class="hub-back" aria-label="${from ? "返回原片单" : "查看全部专题"}" href="${esc(from ? "#" + from : "#/discover?mode=topics")}">${A.icon("left")}<span class="work-view-back-label">${from ? "返回片单" : "全部专题"}</span></a><nav class="hub-work-switcher" aria-label="切换作品专题">${topics.map((item) => `<a data-work-switch="${item.id}" href="#/work/${item.id}"${item.id === work.id ? ' aria-current="page"' : ""}>${esc(D.work(item.id).title)}</a>`).join("")}</nav><h1 class="sr-only" id="work-view-title">${esc(work.title)}专题</h1>`;
    const nav = document.createElement("nav");
    nav.className = "wrap hub-work-tabs";
    nav.setAttribute("aria-label", "作品内容");
    nav.innerHTML = sectionTabs([
      ["story", "作品"],
      ["cast", "人物"],
      ["gallery", "剧照"],
      ["events", "活动"],
      ["news", "情报"],
    ], { attribute: "data-work-panel", prefix: "work-panel-", label: "选择作品内容" });

    const overview = document.createElement("section"),
      metadata = document.createElement("div"),
      notes = document.createElement("details");
    overview.className = "hub-work-overview";
    metadata.className = "work-view-metadata";
    notes.className = "wrap work-view-notes";
    notes.innerHTML = `<summary>故事简介 ${A.icon("right")}</summary><p>${esc(work.description)}</p>`;
    notes.append(story);
    overview.append(metadata, notes);

    detail.replaceChildren(
      header,
      nav,
      overview,
      cast,
      gallery,
      activities,
      news,
    );
    const panels = { story: overview, cast, gallery, events: activities, news };
    for (const [id, panel] of Object.entries(panels)) {
      panel.id = "work-panel-" + id;
      panel.dataset.motionPanel = "";
      if (id === "cast" || id === "gallery") panel.dataset.motionSheet = "";
    }
    const stopTabRail = motion.followTabs($(".hub-tabs", nav));
    const tabKeys = Object.keys(panels);
    const galleryViewer = new AbortController();
    window.RoamCatalogArt.bindViewer(gallery, galleryViewer.signal);

    function updateRoute() {
      history.replaceState(history.state, "", "#/work/" + work.id + "?" + params);
    }

    const castPanel = window.RoamCharacterTopics.enhance(root, work.id, (person) => {
      params.set("person", person);
      params.set("galleryPerson", person);
      selectPanel("gallery", () => galleryPanel.focusHeading());
    });
    const storedFrame = history.state?.roamWorkScene;
    const galleryPanel = window.RoamCharacterTopics.enhanceGallery(gallery, work, {
      firstFrame: storedFrame?.work === work.id ? storedFrame.file : "",
      changeFrame(file) {
        if (guide) return;
        const current = history.state?.roamWorkScene;
        if (current?.work !== work.id || current.file !== file) {
          history.replaceState({ ...history.state, roamWorkScene: { work: work.id, file } }, "");
        }
      },
      changeFilter(person) {
        if (person) params.set("galleryPerson", person);
        else params.delete("galleryPerson");
        updateRoute();
      },
      openPerson(person) {
        castPanel.select(person);
        params.set("person", person);
        selectPanel("cast", () => castPanel.focusHeading());
      },
    });

    function show(id, remember = true) {
      id = Object.hasOwn(panels, id) ? id : "story";
      detail.dataset.workView = id;
      for (const [key, panel] of Object.entries(panels))
        panel.hidden = key !== id;
      $$("[data-work-panel]", nav).forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.workPanel === id),
        ),
      );
      if (remember && id === "story" && !stopSubject)
        stopSubject = window.RoamHub.mountSubject(
          metadata,
          String(version.id),
          { embedded: true, scene: work.image },
        );
      $("#work-view-title", header).hidden = id === "story" && Boolean(stopSubject);
      if (id === "gallery") galleryPanel.open(params.get("galleryPerson"));
      livePanels.open(id);
      const heading = $("h2:not(.sr-only)", panels[id]);
      if (heading) heading.dataset.motionTitle = "";
      if (remember) {
        params.set("panel", id);
        updateRoute();
      }
      $$("[data-work-switch]", header).forEach((link) => {
        const next = topics.find((item) => item.id === link.dataset.workSwitch),
          query = new URLSearchParams({ panel: id });
        if (from) query.set("from", from);
        if (id === "cast") query.set("person", next.person);
        link.href = "#/work/" + next.id + "?" + query;
      });
    }

    function selectPanel(id, focus, remember = true) {
      const current = detail.dataset.workView;
      if (id === current) return focus?.();
      motion.section(detail, () => {
        show(id, remember);
        focus?.();
      }, Math.sign(tabKeys.indexOf(id) - tabKeys.indexOf(current)), nav);
    }

    const selectedPerson = () => $("[data-cast][aria-pressed='true']", cast)?.dataset.cast;
    function gallerySelection() {
      const frame = $("[data-scene][aria-pressed='true']", gallery)?.dataset.scene;
      const filter = $("[data-scene-filter][aria-pressed='true']", gallery)?.dataset.sceneFilter;
      return { frame, filter: frame === undefined ? params.get("galleryPerson") || "" : filter || "" };
    }
    function guideView(event) {
      const { view, signal, cleanup } = event.detail || {};
      if (!signal || signal.aborted || !Array.isArray(cleanup) || !Object.hasOwn(panels, view)) return;
      if (guide?.signal !== signal) {
        const original = {
          signal, address: location.href, path: location.hash.split("?")[0],
          params: A.routeParams(), view: detail.dataset.workView, person: selectedPerson(), scene: gallerySelection(),
        };
        guide = original;
        cleanup.push(({ navigating }) => {
          if (guide !== original) return;
          guide = null;
          if (navigating || !detail.isConnected || location.hash.split("?")[0] !== original.path) return;
          params = original.params;
          if (original.person && selectedPerson() !== original.person) castPanel.select(original.person);
          const scene = gallerySelection(), frame = original.scene.frame ?? "0";
          if (scene.frame !== undefined && (scene.filter !== original.scene.filter || scene.frame !== frame)) {
            galleryPanel.open(original.scene.filter);
            $(`[data-scene="${CSS.escape(frame)}"]`, gallery)?.click();
          }
          show(original.view, false);
          if (location.href !== original.address) history.replaceState(history.state, "", original.address);
        });
      }
      selectPanel(view, undefined, false);
    }
    detail.addEventListener("roam-guide-view", guideView);

    $$("[data-work-panel]", nav).forEach((button) => {
      button.onclick = () => {
        // Person selection may have updated the public query since mount.
        const currentPerson = A.routeParams().get("person");
        if (currentPerson) params.set("person", currentPerson);
        selectPanel(button.dataset.workPanel);
      };
    });
    show(params.get("panel"));
    return () => {
      detail.removeEventListener("roam-guide-view", guideView);
      galleryViewer.abort();
      guide = null;
      stopTabRail();
      stopSubject?.();
      galleryPanel.destroy();
      livePanels.destroy();
    };
  }

  window.RoamWorkView = {
    mount,
    topicForSubject,
    subjectRoute,
    topicCards,
    topicArt,
    sectionTabs,
    fitTopicArt,
    coverFocus,
    registerSeries,
  };
})();
