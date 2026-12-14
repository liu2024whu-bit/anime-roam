/* 私人的专题和条目统一保存在浏览器，来源用本站已有的条目编号关联。 */
(() => {
  "use strict";
  const A = window.Roam;
  const { D, $, $$, esc, icon } = A;
  const Model = window.RoamCalendarModel;
  const Builder = window.RoamTopicBuilder;
  const Materials = window.RoamTopicMaterials;
  const motion = window.RoamPageMotion;
  const storageKey = "roam.custom-topics-v1";
  const changedEvent = "roam-custom-topics-change";
  const Design = window.RoamTopicDesign;
  const { maxHomeImageLength, homeImage, moduleNames, appearanceOf, applyEdits } = Design;
  // 只在当前网页里保留离开编辑器时的修改，显式取消或保存即清除。
  const drafts = new Map(), creationDrafts = new Map();
  // 搜索带入的片名各自独立。普通入口优先续写原来的空白草稿。
  const nextCreation = () => creationDrafts.has("") ? "" : [...creationDrafts.keys()].at(-1) || "";
  function pruneDrafts(state) {
    for (const key of drafts.keys()) {
      const [topicId, entryId] = key.split(":");
      const topic = topicById(state, topicId);
      if (!topic || (entryId && !topic.entries.some(entry => entry.id === entryId))) drafts.delete(key);
    }
  }
  const types = {
    work: { source: "我的片单", icon: "grid", href: "#/discover", browse: "去探索动画" },
    event: { source: "巡礼清单", icon: "map", href: "#/map", browse: "去地图找活动" },
    birthday: { source: "生日簿", icon: "calendar", href: "#/calendar?panel=birthdays", browse: "去生日簿找角色" },
    manual: { source: "手动添加", icon: "external" },
  };
  const panelNames = { story: "作品", cast: "人物", gallery: "剧照", events: "活动", news: "情报", notes: "笔记" };
  const modulePanels = { work: "story", related: "story", series: "story", cast: "cast", birthday: "cast",
    gallery: "gallery", media: "gallery", event: "events", news: "news", manual: "notes" };
  const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const id = (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,95}$/.test(value) ? value : "";
  const placeRef = (value) => Boolean(window.RoamMapSavedPlaces?.pinId(value));
  const localPlace = (value) => value.startsWith("place-local-");
  const publicEvent = (value) => window.RoamMapState.publicEventId(value);
  function safeLink(value) {
    if (typeof value !== "string" || value.length > 1000) return "";
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
    } catch {
      return "";
    }
  }
  function refId(type, value) {
    const key = String(value ?? "");
    if (type === "work") return String(window.RoamCollection.itemId(value) || "");
    if (!id(key)) return "";
    if (type === "event") return publicEvent(key) || placeRef(key) ? key : "";
    if (type === "birthday") {
      if (/^\d+$/.test(key)) return /^[1-9]\d{0,14}$/.test(key) ? "bgm-" + key : "";
      if (key.startsWith("bgm-") && !/^bgm-[1-9]\d{0,14}$/.test(key)) return "";
      return key;
    }
    return "";
  }
  const date = (value) => Model.validDate(value) ? value : "";
  function newId() {
    return crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }
  function workMedia(ref, row) {
    const cover = Builder.coverURL(row.cover) || Builder.coverURL(row.image) || Builder.coverURL(row.thumbnail);
    const streaming = window.RoamCollection.streaming({ id: ref, broadcast: row.broadcast, streaming: row.streaming });
    return { ...(cover ? { cover } : {}), ...(streaming ? { streaming } : {}) };
  }
  function normalizedEntry(entry) {
    const key = id(entry?.id), title = text(entry?.title, 140), type = entry?.type;
    if (!key || !title || !Object.hasOwn(types, type)) return null;
    const ref = refId(type, entry.ref);
    if (type !== "manual" && !ref) return null;
    return { id: key, type, ref, title, meta: localPlace(ref) ? "本地地点" : text(entry.meta, 220),
      date: type === "event" && !placeRef(ref) ? date(entry.date) : "", note: text(entry.note, 1000),
      link: safeLink(entry.link), ...(type === "work" ? workMedia(ref, entry) : {}) };
  }
  function linkedSubject({ profile, entries }) {
    const primary = Materials.subjectId(profile);
    if (primary || profile?.type === "character" || window.RoamCollection.scheduleURL(profile?.id)) return primary;
    const work = [...new Set(entries.filter((entry) => entry.type === "work").map((entry) => entry.ref))];
    return work.length === 1 && !window.RoamCollection.scheduleURL(work[0]) ? work[0] : "";
  }
  function materialView(topic) {
    const subject = linkedSubject(topic);
    return subject ? Materials.view(topic.materials, subject) : null;
  }
  function readState() {
    const state = A.read("custom-topics-v1", {});
    const keys = new Set();
    const topics = (Array.isArray(state?.topics) ? state.topics : []).flatMap((topic) => {
      const key = id(topic?.id), title = text(topic?.title, 60);
      if (!key || !title || keys.has(key)) return [];
      keys.add(key);
      const entries = (Array.isArray(topic.entries) ? topic.entries : []).map(normalizedEntry).filter(Boolean);
      const profile = Builder.cleanProfile(topic.profile, title);
      return [{
        id: key, title, description: text(topic.description, 600), link: safeLink(topic.link), entries,
        pinned: topic.pinned === true, profile, appearance: appearanceOf(topic.appearance),
        poster: Builder.coverURL(topic.poster),
        materials: Materials.clean(topic.materials, linkedSubject({ profile, entries })),
      }];
    });
    const used = new Set();
    const homeSlots = D.spotlights.map((_, index) => {
      const key = state?.homeSlots?.[index];
      if (!keys.has(key) || used.has(key)) return "";
      used.add(key);
      return key;
    });
    const homeImages = homeSlots.map((key, index) =>
      key === (state?.homeSlots?.[index] || "") ? homeImage(state?.homeImages?.[index]) : "");
    // Original settings associate an alternate image with a specific default slot.
    const homeEdition = state?.homeEdition === "classic" || !state?.homeEdition && (homeSlots.some(Boolean) || homeImages.some(Boolean))
      ? "classic" : "current";
    return { selected: keys.has(state?.selected) ? state.selected : topics[0]?.id || "", topics, homeSlots, homeImages, homeEdition };
  }
  function writeState(state) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }
  const topicById = (state, key) => state.topics.find((topic) => topic.id === key);
  const newTopic = (fields) => ({ id: newId(), ...fields, entries: [], pinned: false, appearance: appearanceOf() });
  const contentCount = (topic) => topic.entries.length + Number(Boolean(topic.profile));
  function alreadyHas(topic, item) {
    if (!topic || !item.ref) return false;
    return (item.type === "work" && (Materials.subjectId(topic.profile) || topic.profile?.id) === item.ref) ||
      topic.entries.some((entry) => entry.type === item.type && entry.ref === item.ref);
  }
  function reference(type, row) {
    if (!row || !Object.hasOwn(types, type) || type === "manual") return null;
    const referenceId = refId(type, row.id);
    const place = type === "event" && (row.place || placeRef(referenceId));
    const ref = !place || (placeRef(referenceId) && (!row.local || localPlace(referenceId))) ? referenceId : "";
    const title = text(type === "birthday" ? row.name : row.title || row.venue, 140);
    if (!title) return null;
    let meta, day = "";
    if (type === "work") {
      meta = [text(String(row.year || row.date || ""), 10).slice(0, 4), text(row.format, 30)].filter(Boolean).join(" · ");
    } else if (type === "birthday") {
      if (!Model.birthdayDate(row, 2000)) return null;
      meta = [`${row.month} 月 ${row.day} 日`, text(row.workTitle || A.contentWork(row.work)?.title, 110)].filter(Boolean).join(" · ");
    } else if (place) {
      // 旧场馆可能以经纬度作 ID，只取标题供本地整理。
      if (!ref || localPlace(ref)) meta = "本地地点";
      else meta = [text(row.city, 40), text(row.category, 50)].filter(Boolean).join(" · ");
    } else {
      const today = A.today();
      day = date(row.start) && date(row.end) && row.start <= row.end ? Model.eventDay(row, "", today) : "";
      const duration = day ? A.dateLabel(row, { year: true }) : "";
      meta = [text(row.city, 40), row.venue !== row.city && text(row.venue, 100), duration].filter(Boolean).join(" · ");
    }
    if (!ref) {
      if (!place) return null;
      return { type: "manual", ref: "", title, meta, date: "" };
    }
    return { type, ref, title, meta, date: day, ...(type === "work" ? workMedia(ref, row) : {}) };
  }
  function birthdayRows() {
    const stored = A.read("birthday-book-v1", []);
    const extra = Array.isArray(stored) ? stored.map(Model.birthdayItem).filter(Boolean) : [];
    return [...D.birthdays, ...(window.RoamCalendar?.manualBirthdays?.() || []), ...extra.map((item) => ({
      id: "bgm-" + item.id, name: item.name, workTitle: item.subjects[0]?.title || item.subjects[0]?.original, ...item.birthday,
    }))];
  }
  function collectSources(type, snapshot, savedOnly = true) {
    if (type === "work") return window.RoamCollection.read().map((row) => reference(type, row)).filter(Boolean);
    if (type === "birthday") return birthdayRows().map((row) => reference(type, row)).filter(Boolean);
    if (type !== "event") return [];
    const catalog = window.RoamEventCatalog;
    const stored = A.read("events", []), places = A.read("map-places", []);
    const local = window.RoamMapSavedPlaces.localPlaces();
    const events = catalog.fromSnapshot(window.RoamMapSavedPlaces.eventRecords(), snapshot);
    const rows = new Map([...events, ...(Array.isArray(places) ? places : []), ...local]
      .filter((row) => row?.id)
      .map((row) => [row.id, row]));
    const keys = new Set([...(Array.isArray(stored) ? stored : []), ...local.map((row) => row.id)]);
    const source = savedOnly ? [...keys].map((key) => rows.get(key)) : [...rows.values()];
    return source.map((row) => reference(type, row)).filter(Boolean);
  }
  const hash = (page, fields) => "#/" + page + "?" + new URLSearchParams(fields);
  function addHref(type, key, topicId) {
    const ref = refId(type, key), target = id(topicId);
    return ref ? hash("my-topics", { ...(target ? { topic: target } : {}), add: type, item: ref }) : "";
  }
  function topicSummary(topic, { withPreviews = false, descriptionLimit = 180 } = {}) {
    const artwork = coverChoices(topic);
    return {
      id: topic.id,
      title: topic.title,
      description: text(topic.description, descriptionLimit),
      count: contentCount(topic),
      href: hash("my-topics", { topic: topic.id }),
      pinned: topic.pinned === true,
      cover: topicCover(topic, topic.appearance, artwork),
      focus: topic.appearance.focus,
      ...(withPreviews ? { covers: artwork.choices } : {}),
    };
  }
  function topicSummaries() {
    return readState().topics.map((topic) => topicSummary(topic));
  }
  function pinnedTopics() {
    return readState().topics.filter((topic) => topic.pinned).map((topic) => {
      const { pinned, ...summary } = topicSummary(topic, { descriptionLimit: 600 });
      return summary;
    });
  }
  function homeSettings({ withPreviews = false } = {}) {
    const { topics, homeSlots, homeImages, homeEdition } = readState();
    const byId = new Map(topics.map((topic) => [topic.id, topic]));
    const defaults = homeEdition === "classic" ? D.classicSpotlights : D.spotlights;
    return { options: topics.map((topic) => withPreviews ? topicSummary(topic, { withPreviews: true }) : { id: topic.id, title: topic.title }),
      slots: homeSlots.map((id) => id ? topicSummary(byId.get(id)) : null), images: homeImages, defaults };
  }
  function setHomeSlots(values, images) {
    const state = readState();
    if (!Array.isArray(values) || values.length !== state.homeSlots.length) return false;
    const selected = values.filter(Boolean);
    if (new Set(selected).size !== selected.length || selected.some((id) => !topicById(state, id))) return false;
    if (images && (!Array.isArray(images) || images.length !== values.length)) return false;
    const nextImages = values.map((id, index) => {
      if (images) return homeImage(images[index]);
      const previousIndex = id ? state.homeSlots.indexOf(id) : index;
      return state.homeSlots[previousIndex] === id ? state.homeImages[previousIndex] : "";
    });
    if (images?.some((src, index) => src && !nextImages[index])) return false;
    state.homeSlots = values.slice();
    state.homeImages = nextImages;
    if (!selected.length && !nextImages.some(Boolean)) state.homeEdition = "current";
    if (!writeState(state)) return false;
    dispatchEvent(new Event(changedEvent));
    return true;
  }
  function setPinned(topicId, pinned) {
    const latest = readState(), topic = topicById(latest, id(topicId));
    if (!topic || typeof pinned !== "boolean") return false;
    if (topic.pinned === pinned) return true;
    topic.pinned = pinned;
    if (!writeState(latest)) return false;
    dispatchEvent(new Event(changedEvent));
    return true;
  }
  function sourceHref(entry) {
    if (entry.type === "work")
      return entry.streaming?.url || window.RoamCollection.scheduleURL(entry.ref) || "#/subject/" + entry.ref;
    if (entry.type === "birthday") {
      const profile = /^bgm-([1-9]\d{0,14})$/.exec(entry.ref);
      if (profile && !birthdayRows().some((person) => person.id === entry.ref))
        return hash("calendar", { panel: "birthdays", character: profile[1] });
      return hash("calendar", { birthday: entry.ref, view: "agenda" });
    }
    if (entry.type !== "event") return "";
    if (placeRef(entry.ref)) return hash("map", { pin: entry.ref });
    return hash("map", { event: entry.ref, ...(entry.date ? { date: entry.date } : {}) });
  }
  function topicGallery(topic) {
    const gallery = window.RoamCharacterTopics;
    const works = new Set(), frames = new Map();
    function include(work, scenes) {
      if (!scenes.length) return;
      works.add(work);
      for (const scene of scenes) frames.set(scene.file, scene);
    }
    include(topic.profile?.work, Builder.profileFrames(topic.profile));
    for (const entry of topic.entries) {
      if (entry.type === "work") {
        const work = window.RoamWorkView.topicForSubject(entry.ref)?.id;
        if (work) include(work, gallery.galleryFrames(work));
      } else if (entry.type === "birthday") {
        const person = D.birthdays.find((row) => row.id === entry.ref);
        if (person) include(person.work, gallery.galleryFrames(person.work, person.id));
      }
    }
    return { scenes: [...frames.values()], workId: works.size === 1 ? [...works][0] : "" };
  }
  function coverChoices(topic, gallery = topicGallery(topic)) {
    const imported = topic.entries.filter((entry) => entry.type === "work").map((entry) => ({
      src: A.featuredPoster(entry.ref) || entry.cover, label: entry.title,
    }));
    const materials = topic.materials;
    const verifiedCover = topic.profile?.cover || (materials && !materials.hidden.includes("cover") ? materials.cover : "");
    const sources = [{ src: verifiedCover || topic.poster, label: "资料封面" }, ...imported];
    const seen = new Set();
    const choices = [...sources, ...gallery.scenes.map((scene) => ({
      src: "assets/media/" + scene.file, label: scene.title,
    }))].filter((row) => {
      if (!A.availableImage(row.src) || seen.has(row.src)) return false;
      seen.add(row.src);
      return true;
    });
    return { choices, suggested: choices[0]?.src || "" };
  }
  function topicCover(topic, appearance = topic.appearance, artwork) {
    if (appearance.cover === "none") return "";
    if (appearance.cover === "local") return appearance.photo;
    const { choices, suggested } = artwork || coverChoices(topic);
    return choices.find((row) => row.src === appearance.cover)?.src || suggested;
  }
  function articleDetails(topic, cover) {
    const profile = topic.profile;
    return Builder.cleanProfile(profile && {
      ...profile, activity: "", related: [], cast: false, gallery: false,
      cover: profile.cover === cover ? "" : profile.cover,
    });
  }
  function articleModules(topic, cover, gallery, materials = materialView(topic)) {
    const included = new Set(topic.entries.map((entry) => entry.type));
    if (topic.link || articleDetails(topic, cover) || materials?.id) included.add("profile");
    if (topic.profile?.related.length) included.add("related");
    if (materials?.series.length) included.add("series");
    if (topic.profile?.cast || materials?.cast.length) included.add("cast");
    if (gallery.scenes.length) included.add("gallery");
    if (materials?.media.length) included.add("media");
    if (topic.profile?.activity || materials?.events.length) included.add("event");
    if (materials?.news.length) included.add("news");
    return topic.appearance.modules.filter((row) => included.has(row.id));
  }
  function readerPanels(topic, cover, gallery, materials) {
    const groups = new Map();
    for (const row of articleModules(topic, cover, gallery, materials)) {
      if (row.id === "gallery" && topic.appearance.firstFrame === "none") continue;
      const panel = row.id === "profile"
        ? (topic.profile?.type === "work" || materials ? "story" : topic.profile?.type === "character" ? "cast" : "notes")
        : modulePanels[row.id];
      if (!groups.has(panel)) groups.set(panel, []);
      groups.get(panel).push(row);
    }
    return groups;
  }
  function moduleTitle(topic, key) {
    if (key === "profile") {
      if (topic.profile?.type === "character") return "人物资料";
      if (topic.profile?.type === "work" || linkedSubject(topic)) return "作品档案";
    }
    return moduleNames[key];
  }
  function coverArt(src, appearance, viewLabel) {
    return src ? window.RoamWorkView.topicArt([src], "topics-cover-art", { focus: appearance.focus, lazy: false, viewLabel }) : "";
  }
  function bindCover(host, topic, gallery) {
    const art = $(".topics-cover-art", host);
    if (!art) return;
    const image = $(".topic-art-image", art), primary = image.getAttribute("src");
    const backups = coverChoices(topic, gallery).choices.map(({ src }) => src).filter((src) => src !== primary).slice(0, 2);
    if (backups.length) image.dataset.coverBackups = JSON.stringify(backups);
    window.RoamCatalogArt.bindImages(art, ".topic-art-image");
  }
  function editValues(form, editor = null) {
    const names = ["title", "link", form.elements.note ? "note" : "description"];
    return {
      fields: Object.fromEntries(names.map((name) => [name, form.elements[name].value])),
      ...editor?.values(),
    };
  }
  const usableStop = (entry) => entry.type === "event" && !localPlace(entry.ref) &&
    (publicEvent(entry.ref) || placeRef(entry.ref));
  function tripContext(topicId) {
    const topic = topicById(readState(), id(topicId));
    if (!topic) return null;
    return {
      title: topic.title,
      events: [...new Set(topic.entries.filter(usableStop).map((entry) => entry.ref))],
    };
  }
  function entryIcon(entry) {
    const poster = entry.type === "work" && (A.featuredPoster(entry.ref) || entry.cover);
    return `<span class="topics-entry-icon" data-kind="${entry.type}" aria-hidden="true">${poster ? `<img src="${esc(poster)}" alt="" loading="lazy" decoding="async">` : icon(types[entry.type].icon)}</span>`;
  }
  function externalLink(link, label) {
    return link ? `<a class="topics-text-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${label} ${icon("external")}</a>` : "";
  }
  // 播出平台只按公开的条目编号匹配，专题名、笔记和本机图片均不参与。
  async function addPlatforms(host) {
    const platforms = window.RoamPlatforms;
    const targets = $$("[data-topic-platforms]", host);
    if (!targets.length || !platforms) return;
    try { await platforms.ready(); } catch { return; }
    for (const target of targets) {
      if (!target.isConnected) continue;
      const links = platforms.direct(target.dataset.topicPlatforms);
      target.innerHTML = links.map(({ name, url }) => externalLink(safeLink(url), esc(name))).join("");
    }
  }
  function field(label, name, value, { limit, rows = 0, required = false, url = false } = {}) {
    return `<label class="topics-field"><span>${label}</span>${rows
      ? `<textarea name="${name}" maxlength="${limit}" rows="${rows}">${esc(value)}</textarea>`
      : `<input name="${name}" type="${url ? "url" : "text"}" maxlength="${limit}" value="${esc(value)}"${required ? " required" : ""}${url ? ' placeholder="https://..."' : ""}>`}</label>`;
  }
  function formLink(form) {
    const input = form.elements.link, value = input.value.trim(), link = safeLink(value);
    if (value && !link) {
      const settings = input.closest("details");
      if (settings) settings.open = true;
      input.setCustomValidity("请输入 http 或 https 开头的网址");
      input.reportValidity();
      return null;
    }
    return link;
  }
  function titleOf(form, limit) {
    const input = form.elements.title, title = text(input.value, limit);
    if (!title) {
      input.setCustomValidity("请填写标题");
      input.reportValidity();
    }
    return title;
  }
  function topicForm(topic, state, placement, resumed) {
    const existing = Boolean(topic.id), gallery = topicGallery(topic);
    const rows = existing ? articleModules(topic, topicCover(topic), gallery)
      .map(row => ({ ...row, label: moduleTitle(topic, row.id) })) : [];
    return `<form class="topics-form topics-studio" data-topics-form="${existing ? "topic" : "create"}" novalidate>
      ${Design.coverFields(topic.appearance, existing)}
      <div class="topics-compose">
        <h2 tabindex="-1">${existing ? "编辑专题" : "新建专题"}</h2>
        ${resumed ? '<p class="topics-feedback">上次没保存的改动还在这里。</p>' : ""}
        ${existing ? field("专题名称", "title", topic.title, { limit: 60, required: true }) : Builder.fields()}
        <details class="topics-optional"${topic.description || topic.link ? " open" : ""}><summary>可选设置<span>简介、参考链接</span></summary><div>
          ${field("专题简介", "description", topic.description || "", { limit: 600, rows: 3 })}
          ${field("参考链接", "link", topic.link || "", { limit: 1000, url: true })}
        </div></details>
        ${Design.orderFields(rows, gallery, topic.appearance)}
        ${Design.displayFields(state, topic, placement)}
        <div class="topics-form-actions">
          <button class="topics-button is-primary" type="submit">${existing ? "保存并查看" : "创建并查看"}</button>
          <button class="topics-button" data-topics-action="close" type="button">取消</button>
          ${topic.entries.length ? '<button class="topics-button" data-topics-action="items" type="button">管理条目</button>' : ""}
          ${existing ? '<button class="topics-button topics-danger" data-topics-action="confirm-delete" type="button">删除专题</button>' : ""}
        </div>
      </div>
    </form>`;
  }
  function topicFields(form) {
    const title = titleOf(form, 60), link = formLink(form);
    return title && link !== null ? { title, link, description: text(form.elements.description.value, 600) } : null;
  }
  function appendTopic(state, fields, builder, pinned = false) {
    const topic = newTopic({ ...fields, profile: builder?.profile() || null, materials: builder?.materials() || null,
      poster: builder?.poster() || "" });
    topic.pinned = pinned;
    state.topics.unshift(topic);
    state.selected = topic.id;
    return topic;
  }
  function filterImage(event) {
    const image = event.target;
    if (event.type === "error" && image.matches?.(".topics-entry-icon img")) {
      image.parentElement.innerHTML = icon(types.work.icon);
      return;
    }
    if (image.matches?.("[data-topic-media-img]")) {
      const portrait = image.closest(".topics-film-portrait");
      const density = Math.min(2, devicePixelRatio || 1);
      if (event.type === "error" || image.naturalWidth < (portrait ? 48 : 300) * density || image.naturalHeight < 48 * density)
        (portrait || image).remove();
      else if (portrait) {
        portrait.style.setProperty("--topic-portrait-width", Math.floor(image.naturalWidth / density) + "px");
        portrait.classList.toggle("is-tall", image.naturalHeight > image.naturalWidth * 1.35);
      }
      return;
    }
    if (!image.matches?.(".topics-generated img")) return;
    const profile = image.closest(".topics-generated");
    const density = Math.min(devicePixelRatio || 1, 2);
    const width = Math.floor(image.naturalWidth / density), height = Math.floor(image.naturalHeight / density);
    if (event.type === "error" || width < 64 || height < 41) {
      image.remove();
      if (!$(".topics-generated-copy", profile)?.children.length) profile.remove();
    } else profile.style.setProperty("--topics-cover-inline", width + "px");
  }
  function watchImages(root, signal) {
    for (const name of ["load", "error"]) root.addEventListener(name, filterImage, { signal, capture: true });
  }
  let picker = null;
  function openPicker(type, record) {
    const item = reference(type, record);
    if (!item || picker?.open) return false;
    const origin = document.activeElement, state = readState();
    const createLabel = type === "work" ? "创建并查看" : "创建并加入";
    const dialog = document.createElement("dialog");
    dialog.className = "custom-topics topics-dialog";
    dialog.setAttribute("aria-labelledby", "topics-picker-title");
    dialog.innerHTML = `
      <form class="topics-form">
        <div class="topics-dialog-heading">
          <h2 id="topics-picker-title">加入专题</h2>
          <div class="topics-dialog-controls">
            <button class="page-guide-launch" type="button" data-page-guide aria-label="加入专题使用指引" title="使用指引"><span aria-hidden="true">?</span></button>
            <button class="topics-button topics-icon-button" type="button" data-close aria-label="关闭">×</button>
          </div>
        </div>
        <div class="topics-picker-preview">${entryIcon(item)}<div><strong>${esc(item.title)}</strong>${item.meta ? `<p>${esc(item.meta)}</p>` : ""}</div></div>
        <label class="topics-field" ${state.topics.length ? "" : "hidden"}><span>选择专题</span><select name="topic">
          ${state.topics.map((topic) => `<option value="${topic.id}"${topic.id === state.selected ? " selected" : ""}>${esc(topic.title)}</option>`).join("")}
          <option value="">新建专题</option>
        </select></label>
        <div data-new-title ${state.topics.length ? "hidden" : ""}>${field("专题名称", "title", item.title.slice(0, 60), { limit: 60, required: !state.topics.length })}</div>
        <p class="topics-feedback" role="status"></p>
        <div class="topics-form-actions"><button class="topics-button is-primary" type="submit">${state.topics.length ? "加入已有专题" : createLabel}</button><button class="topics-button" type="button" data-close>取消</button></div>
      </form>`;
    const form = $("form", dialog), status = $(".topics-feedback", dialog);
    const select = form.elements.topic, title = form.elements.title, submit = $("button[type='submit']", form);
    const controller = new AbortController(), { signal } = controller;
    form.addEventListener("input", (event) => event.target.setCustomValidity?.(""), { signal });
    select.addEventListener("change", () => {
      $("[data-new-title]", dialog).hidden = Boolean(select.value);
      title.required = !select.value;
      submit.textContent = select.value ? "加入已有专题" : createLabel;
      status.textContent = "";
    }, { signal });
    dialog.addEventListener("click", (event) => {
      if (event.target.closest("[data-close]")) dialog.close();
    }, { signal });
    dialog.addEventListener("close", () => {
      controller.abort();
      dialog.remove();
      if (picker === dialog) picker = null;
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
    }, { once: true });
    addEventListener("hashchange", () => dialog.close(), { signal, once: true });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const fresh = readState();
      let topic = topicById(fresh, select.value);
      let created = false;
      if (!topic) {
        if (select.value) {
          select.querySelector("option:checked")?.remove();
          select.value = "";
          select.dispatchEvent(new Event("change"));
          status.textContent = "这个专题已移除，可以新建或选另一个";
          return;
        }
        const name = titleOf(form, 60);
        if (!name) return;
        const profile = type === "work" ? Builder.workProfile(record) : null;
        const subject = Materials.subjectId(profile);
        const materials = subject ? Materials.clean({ ...record, id: subject, checked: ["detail"] }, subject) : null;
        topic = newTopic({ title: name, description: "", link: "", profile, materials });
        fresh.topics.unshift(topic);
        created = true;
      }
      if (!created && alreadyHas(topic, item)) {
        status.textContent = "已经收在这个专题里了";
        return;
      }
      if (!created || !topic.profile) topic.entries.push({ id: newId(), ...item, note: "", link: "" });
      fresh.selected = topic.id;
      if (!writeState(fresh)) {
        status.textContent = "浏览器暂时没能保存，请重试";
        return;
      }
      dialog.close();
      dispatchEvent(new Event(changedEvent));
      if (created && type === "work") window.RoamNavigation.go(hash("my-topics", { topic: topic.id }), origin);
      else A.toast("已加入「" + topic.title + "」");
    }, { signal });
    document.body.append(dialog);
    picker = dialog;
    dialog.showModal();
    (state.topics.length ? select : title).focus();
    return true;
  }
  function mount(container) {
    const params = A.routeParams();
    const startNew = params.get("new") === "1";
    let pinNew = startNew && params.get("pin") === "1";
    let initialTitle = startNew ? text(params.get("q"), 60) : "";
    const requestType = params.get("add"), requestRef = refId(requestType, params.get("item"));
    let pending = requestRef ? { type: requestType, ref: requestRef } : null;
    let state = readState();
    pruneDrafts(state);
    let selected = topicById(state, params.get("topic"))?.id || state.selected;
    let section = startNew ? "create" : pending ? (selected ? "sources" : "create") : "read";
    let editing = "", source = pending?.type || "work", search = "", options = [];
    let alive = true, activitySnapshot = null, activityRequest;
    let builder, editor, editOrigin, galleryPanel, galleryContent, materialRequest, stopTabRail;
    const attemptedMaterials = new Set();
    let activePanel = params.get("panel") || "";
    const sourceCache = new Map();
    const controller = new AbortController(), { signal } = controller;

    container.innerHTML = `
      <section class="custom-topics wrap">
        <header class="topics-page-head"><h1 class="editorial-title" data-title-art="my-topics">我的<span class="title-accent">专题</span></h1><button class="topics-button is-primary" type="button" data-topics-action="create">新建专题</button></header>
        <div class="topics-layout">
          <aside class="topics-index">
            <nav aria-label="我的专题列表"><ul id="topics-index"></ul></nav>
            <label class="topics-mobile-index"><span>切换专题</span><select id="topics-mobile-index"></select></label>
          </aside>
          <section class="topics-detail" id="topics-detail" aria-label="专题内容"></section>
        </div>
        <p class="sr-only" id="topics-status" role="status"></p>
      </section>`;
    const root = $(".custom-topics", container), detail = $("#topics-detail", root);
    const index = $("#topics-index", root), selector = $("#topics-mobile-index", root);
    const indexPanel = $(".topics-index", root), switcher = $(".topics-mobile-index", indexPanel);
    const status = $("#topics-status", root);
    function announce(message) {
      status.textContent = message;
      A.toast(message);
    }
    function syncRoute() {
      const query = new URLSearchParams();
      if (selected) query.set("topic", selected);
      if (activePanel && !pending) query.set("panel", activePanel);
      if (pending) {
        query.set("add", pending.type);
        query.set("item", pending.ref);
      }
      history.replaceState(history.state, "", "#/my-topics" + (query.size ? "?" + query : ""));
    }
    function commit(apply) {
      const latest = readState();
      const applied = apply(latest);
      if (applied === "slot-conflict") {
        announce("首页轮播已在别处调整。请重新选择位置，或先保留原来的设置。");
        const home = $("select[name='homeSlot']", detail);
        if (home) {
          const topic = section === "create" ? { id: "", pinned: pinNew } : topicById(latest, selected);
          const placement = Design.placementOf(latest, topic);
          editOrigin.placement = { ...placement };
          placement.pinned = home.form.elements.pinned.checked;
          home.closest(".topics-placement").outerHTML = Design.displayFields(latest, topic, placement);
          $("select[name='homeSlot']", detail).focus();
        }
        return false;
      }
      if (!applied) {
        state = latest;
        selected = topicById(latest, selected)?.id || latest.selected;
        section = "read";
        render(true);
        announce("条目已在另一处更新，请重新选择");
        return false;
      }
      if (!writeState(latest)) {
        announce("浏览器暂时没能保存，请重试");
        return false;
      }
      state = latest;
      return true;
    }
    function renderIndex() {
      indexPanel.hidden = !state.topics.length || (section === "read" && Boolean(selected));
      $(".topics-layout", root).classList.toggle("without-index", !state.topics.length);
      index.innerHTML = state.topics.map((topic) =>
        `<li><button type="button" data-topics-action="select" data-id="${topic.id}" aria-pressed="${topic.id === selected}"><span>${esc(topic.title)}</span><span>${contentCount(topic)} 条</span></button></li>`,
      ).join("");
      selector.replaceChildren(...state.topics.map((topic) => new Option(topic.title, topic.id)));
      selector.value = selected;
      switcher.hidden = state.topics.length < 2;
      const create = $("[data-topics-action='create']", root);
      create.hidden = section === "create";
      create.textContent = creationDrafts.size && !pending ? "继续新建" : "新建专题";
    }
    function entryForm(entry, draft) {
      const values = draft?.fields || entry;
      return `<form class="topics-form" data-topics-form="${entry ? "entry" : "manual"}">
        <h2 tabindex="-1">${entry ? "编辑条目" : "手动添加"}</h2>
        ${draft ? '<p class="topics-feedback">上次没保存的改动还在这里。</p>' : ""}
        ${field("标题", "title", values?.title || "", { limit: 140, required: true })}
        ${field("备注", "note", values?.note || "", { limit: 1000, rows: 3 })}
        ${field("参考链接", "link", values?.link || "", { limit: 1000, url: true })}
        <div class="topics-form-actions"><button class="topics-button is-primary" type="submit">${entry ? "保存条目" : "加入专题"}</button>
          <button class="topics-button" data-topics-action="${entry ? "items" : "sources"}" type="button">取消</button></div>
      </form>`;
    }
    function entryRow(entry, position, length, editing = false) {
      const link = sourceHref(entry), name = esc(entry.title);
      const sourceLabel = entry.type === "work" ? "作品资料" : entry.type === "birthday" ? "看生日" : "看地图";
      const schedule = entry.type === "work" && window.RoamCollection.scheduleURL(entry.ref);
      const source = schedule ? externalLink(link, link === schedule ? "查看排期" : "前往播放平台")
        : link ? `<a class="topics-text-link" data-topic-source href="${esc(link)}">${sourceLabel} ${icon("right")}</a>` : "";
      const headingTag = editing ? "h3" : "h4";
      return `<li class="topics-item" data-entry-id="${entry.id}">
        ${entryIcon(entry)}
        <div class="topics-item-copy">
          <${headingTag}>${name}</${headingTag}>
          ${entry.meta ? `<p class="topics-item-meta">${esc(entry.meta)}</p>` : ""}
          ${entry.note ? `<p class="topics-item-note">${esc(entry.note)}</p>` : ""}
          ${source || entry.link ? `<div class="topics-item-links">${source}${externalLink(entry.link, "参考链接")}
          ${!editing && entry.type === "work" && !schedule ? `<span class="topics-item-links" data-topic-platforms="${entry.ref}"></span>` : ""}</div>` : ""}
        </div>
        ${editing ? `<div class="topics-item-tools" role="group" aria-label="${name}的条目操作">
          ${length > 1 ? `<button class="topics-button topics-icon-button" type="button" data-topics-action="move-up" aria-label="上移${name}" ${position === 0 ? "disabled" : ""}>↑</button>
          <button class="topics-button topics-icon-button" type="button" data-topics-action="move-down" aria-label="下移${name}" ${position === length - 1 ? "disabled" : ""}>↓</button>` : ""}
          <button class="topics-button" type="button" data-topics-action="edit-entry" aria-label="编辑${name}">编辑</button>
          <button class="topics-button" type="button" data-topics-action="remove" aria-label="移除${name}">移除</button>
        </div>` : ""}
      </li>`;
    }
    function showPanel(key, remember = true) {
      const panes = $$("[data-topic-pane]", detail);
      activePanel = panes.find((pane) => pane.dataset.topicPane === key)?.dataset.topicPane || panes[0]?.dataset.topicPane || "";
      const reader = $(".topics-reading", detail);
      reader.toggleAttribute("data-cover-collapsed", panes.length > 1 &&
        (activePanel === "gallery" || activePanel !== reader.dataset.topicPrimary));
      for (const pane of panes) pane.hidden = pane.dataset.topicPane !== activePanel;
      for (const tab of $$("[data-topic-panel]", detail))
        tab.setAttribute("aria-pressed", String(tab.dataset.topicPanel === activePanel));
      const frameGallery = activePanel === "gallery" && $("[data-topic-gallery]", detail);
      if (frameGallery && !galleryPanel) {
        const topic = topicById(state, selected);
        const { scenes, workId } = galleryContent;
        const title = topic.appearance.modules.find((row) => row.id === "gallery")?.title;
        galleryPanel = window.RoamCharacterTopics.mountGallery(frameGallery, scenes, {
          title: topic.title, heading: title || "剧照", workId, firstFrame: topic.appearance.firstFrame,
          allowFilters: !topic.profile?.person,
        });
        galleryPanel.open();
      }
      const heading = panes.find((pane) => !pane.hidden)?.querySelector("h2:not(.sr-only)");
      if (heading) heading.dataset.motionTitle = "";
      if (remember) syncRoute();
    }
    function moduleView(topic, row, cover, trip, materials) {
      if (row.id === "gallery") return '<section class="topics-gallery" id="topic-gallery" data-topic-gallery></section>';
      const entries = topic.entries.filter((entry) => entry.type === row.id);
      const heading = esc(row.title || moduleTitle(topic, row.id));
      const profile = topic.profile;
      let content = "";
      if (row.id === "profile") {
        const profileView = materials || profile?.type === "work"
          ? Materials.story(materials, profile) : Builder.profileView(articleDetails(topic, cover));
        content = profileView + externalLink(topic.link, "专题参考链接");
        if (materials?.id && !topic.entries.some(item => item.type === "work" && item.ref === materials.id))
          content += `<div class="topics-item-links" data-topic-platforms="${materials.id}"></div>`;
      }
      if (row.id === "related") content = Builder.relatedWorksView(profile);
      if (row.id === "series") content = Materials.series(materials);
      if (row.id === "media") content = Materials.media(materials);
      if (row.id === "news") content = Materials.news(materials);
      if (row.id === "cast") content = Materials.cast(materials, profile?.work);
      if (row.id === "event") {
        const work = profile?.activity;
        const activity = work && hash("map", { city: "all", work });
        const today = A.today();
        if (activity) {
          const saved = new Set(entries.map((entry) => entry.ref));
          const verified = D.events.filter((event) => event.work === work && event.verified && !saved.has(event.id));
          const listed = verified.filter((event) => event.end >= today).sort((a, b) => a.start.localeCompare(b.start));
          if (!listed.length) listed.push(...verified.sort((a, b) => b.end.localeCompare(a.end)));
          for (const event of listed.slice(0, 4)) {
            const item = reference("event", event);
            if (item) entries.push({ ...item, id: event.id, link: safeLink(event.source) });
          }
        }
        if (trip || activity) content = `<div class="topics-module-actions">
          ${activity ? `<a class="topics-trip-link" data-topic-source href="${activity}">${icon("map")} 看相关活动 ${icon("right")}</a>` : ""}
          ${trip ? `<a class="topics-trip-link" data-topic-source href="${esc(trip)}">${icon("map")} 在地图上安排行程 ${icon("right")}</a>` : ""}
        </div>`;
        if (materials?.events.length) content += Materials.list(materials.events);
      }
      return `<section class="topics-module" data-article-module="${row.id}" aria-labelledby="topic-module-${row.id}">
        <h3 id="topic-module-${row.id}" tabindex="-1">${heading}</h3>${content}
        ${entries.length ? `<ul class="topics-items">${entries.map((entry) => entryRow(entry)).join("")}</ul>` : ""}
      </section>`;
    }
    function topicView(topic, gallery) {
      const trip = topic.entries.some(usableStop) ? hash("map", { trip: "1", topic: topic.id }) : "";
      const appearance = topic.appearance, cover = topicCover(topic, appearance, coverChoices(topic, gallery));
      const materials = materialView(topic);
      const panels = readerPanels(topic, cover, gallery, materials);
      const tabs = [...panels.keys()].map((key) => [key, key === "gallery" && materials?.media.length ? "影像" : panelNames[key]]);
      const work = materials || topic.profile?.type === "work";
      const reading = materials && materialRequest?.topic === topic.id;
      const ready = materials?.checked.includes("detail") && materials?.checked.includes("cast");
      const facts = [materials?.format, materials?.date?.slice(0, 4)].filter(Boolean);
      const original = materials?.original && materials.original !== topic.title ? materials.original : "";
      return `<article class="topics-reading" data-topic-kind="${work ? "work" : "collection"}" data-topic-primary="${tabs[0]?.[0] || ""}">
        <header class="topics-reader-tools">
          <a class="topics-text-link" href="#/discover?mode=topics">${icon("left")} 浏览专题</a>
          <div class="topics-current-actions">
            <button class="topics-button" type="button" data-topics-action="sources">添加内容</button>
            <button class="topics-button is-primary" type="button" data-topics-action="edit-topic">${drafts.has(topic.id) ? "继续编辑" : "编辑专题"}</button>
          </div>
        </header>
        <div class="topics-hero" data-layout="${appearance.layout}" data-tone="${appearance.tone}">${coverArt(cover, appearance, topic.title + " · 专题封面")}
          <div class="topics-hero-copy"><h2 tabindex="-1">${esc(topic.title)}</h2>
          ${original ? `<p class="topics-film-original">${esc(original)}</p>` : ""}
          ${facts.length ? `<ul class="topics-film-meta">${facts.map((fact) => `<li>${esc(fact)}</li>`).join("")}</ul>` : ""}
          ${topic.description ? `<p class="topics-description">${esc(topic.description)}</p>` : ""}
          ${materials ? `<div class="topics-fill-line"><button type="button" class="topics-text-link" data-topics-action="materials"${reading ? " disabled" : ""}>${reading ? "正在更新资料…" : ready ? "更新作品资料" : "补全资料"} ${icon("right")}</button>
            <p class="topics-feedback" data-material-status role="status"></p>
            <div class="topics-progress" data-material-meter${reading ? "" : " hidden"}>
              <progress class="roam-progress" aria-label="更新专题资料进度"></progress><span aria-hidden="true"></span>
            </div></div>` : ""}</div>
        </div>
        ${tabs.length > 1 ? `<nav class="hub-work-tabs" aria-label="专题内容">${window.RoamWorkView.sectionTabs(tabs, {
          attribute: "data-topic-panel", prefix: "topic-pane-", label: "选择专题内容",
        })}</nav>` : ""}
        ${[...panels].map(([key, rows]) => `<div class="topics-pane" data-topic-pane="${key}" id="topic-pane-${key}" data-motion-panel hidden>
          ${rows.map((row) => moduleView(topic, row, cover, trip, materials)).join("")}</div>`).join("")}
        ${!cover && !topic.description && !tabs.length ? '<div class="topics-empty"><h3>这个专题还没有内容</h3><p>可以从片单、巡礼清单和生日簿选，也可以写一条自己的笔记</p></div>' : ""}
      </article>`;
    }

    async function fillMaterials(automatic = false) {
      const topic = topicById(state, selected), subject = topic && linkedSubject(topic);
      if (!subject || (materialRequest?.topic === topic.id)) return;
      materialRequest?.control.abort();
      const run = materialRequest = { topic: topic.id, control: new AbortController() };
      attemptedMaterials.add(topic.id);
      const action = $("[data-topics-action='materials']", detail);
      const meterHost = $("[data-material-meter]", detail);
      const progress = meterHost && A.progressMeter($("progress", meterHost), $("span", meterHost));
      if (action) {
        action.disabled = true;
        action.textContent = "正在更新资料…";
      }
      const notify = (message) => {
        const line = $("[data-material-status]", detail);
        if (selected === topic.id && line) line.textContent = message;
      };
      let completed = 0, received = 0, settle;
      notify("");
      if (meterHost) {
        meterHost.hidden = false;
        progress.reset();
        run.control.signal.addEventListener("abort", () => progress.reset(), { once: true });
      }
      let result;
      try {
        result = await Materials.load(subject, run.control.signal, (_, available) => {
          if (available) received++;
          completed++;
          if (meterHost?.isConnected) settle = progress.set(Math.round(completed / 3 * 100));
        }, topic.materials);
        await settle;
      } catch {
        result = null;
      } finally {
        if (materialRequest === run) materialRequest = null;
      }
      if (run.control.signal.aborted || !alive) return;
      const latest = readState(), current = topicById(latest, topic.id);
      if (!current || linkedSubject(current) !== subject) return;
      if (received && result?.checked.length) {
        current.materials = Materials.clean({ ...result, hidden: current.materials?.hidden || result.hidden }, subject);
        if (writeState(latest)) {
          state = latest;
          if (selected === topic.id && section === "read") refreshReader();
          if (!automatic) announce("作品资料已更新");
          return;
        }
      }
      if (action?.isConnected) {
        action.textContent = "补全资料";
        action.disabled = false;
      }
      if (meterHost) meterHost.hidden = true;
      notify("资料暂未连上，可以稍后再试");
    }
    function sourceView() {
      return `
        <header class="topics-source-head"><h2 tabindex="-1">添加内容</h2><button class="topics-button" type="button" data-topics-action="close">完成</button></header>
        <div class="topics-source-tabs" role="group" aria-label="内容来源">
          ${Object.entries(types).map(([key, type]) =>
            `<button class="topics-button" type="button" data-topics-action="source" data-type="${key}" aria-pressed="${source === key}">${type.source}</button>`,
          ).join("")}
        </div>
        <div class="topics-source-content">
          <label class="topics-source-search">${icon("search")}<span class="sr-only">搜索${types[source].source}</span><input type="search" id="topics-source-query" value="${esc(search)}" placeholder="搜索${types[source].source}" autocomplete="off" maxlength="60"></label>
          <p class="topics-feedback" id="topics-source-status" role="status"></p>
          <ul class="topics-source-items" id="topics-source-items"></ul>
          <a class="topics-text-link topics-source-browse" data-topic-source href="${esc(types[source].href)}">${types[source].browse} ${icon("right")}</a>
        </div>`;
    }
    function loadActivities() {
      if (activitySnapshot || activityRequest) return;
      activityRequest = A.loadActivities().then((snapshot) => {
        activitySnapshot = snapshot || {};
      }).catch(() => {
        activitySnapshot = {};
      }).finally(() => {
        activityRequest = null;
        sourceCache.delete("event");
        sourceCache.delete("event-all");
        if (alive && section === "sources" && source === "event") renderSources();
      });
    }
    function sourceRows(type, savedOnly = true) {
      const key = savedOnly ? type : type + "-all";
      if (!sourceCache.has(key)) sourceCache.set(key, collectSources(type, activitySnapshot || {}, savedOnly));
      return sourceCache.get(key);
    }
    function renderSources() {
      const list = $("#topics-source-items", detail);
      if (!list) return;
      const topic = topicById(state, selected);
      const active = document.activeElement;
      const focus = list.contains(active) ? options[Number(active.dataset.index)] : null;
      const all = sourceRows(source);
      const incoming = pending?.type === source;
      const target = incoming
        ? sourceRows(source, false).find((item) => item.ref === pending.ref)
        : null;
      const candidates = target ? [target, ...all.filter((item) => item.ref !== target.ref)] : all;
      const words = search.normalize("NFKC").toLowerCase().split(/\s+/u).filter(Boolean);
      options = candidates.filter((item) => {
        const label = (item.title + " " + item.meta).normalize("NFKC").toLowerCase();
        return words.every((word) => label.includes(word));
      });
      $("#topics-source-status", detail).textContent = options.length && (!incoming || target) ? "" :
        source === "event" && !activitySnapshot ? "正在读取巡礼清单…" :
        incoming && !target ? "这里暂时找不到这条内容，可以回原页面点「加入专题」" :
        search ? "没找到匹配的内容，试试换个关键词" :
        source === "work" ? "片单里还没有动画" :
        source === "event" ? "巡礼清单里还没有活动或地点" : "生日簿里还没有符合条件的角色";
      list.innerHTML = options.map((item, position) => {
        const saved = alreadyHas(topic, item);
        return `<li>${entryIcon(item)}<div><strong>${esc(item.title)}</strong>${item.meta ? `<p>${esc(item.meta)}</p>` : ""}</div>
          <button class="topics-button" type="button" data-topics-action="import" data-index="${position}" aria-pressed="${Boolean(saved)}" ${saved ? "disabled" : ""}>${saved ? "已加入" : "加入"}</button></li>`;
      }).join("");
      if (focus) {
        const replacement = options.findIndex((item) => item.ref === focus.ref && item.title === focus.title);
        const button = $(`[data-index="${replacement}"]:not(:disabled)`, list) || $("[data-index]:not(:disabled)", list);
        (button || $("#topics-source-query", detail))?.focus({ preventScroll: true });
      }
      if (source === "event") loadActivities();
    }
    const entryDraftKey = () => selected + ":" + (section === "entry" ? editing : "");
    function rememberDraft() {
      if (!editOrigin || (section === "create" && pending)) return;
      const draft = editValues($("form", detail), editor);
      if (!editor) {
        const key = entryDraftKey();
        const changed = Object.keys(draft.fields).some(name => draft.fields[name] !== editOrigin.fields[name]);
        if (changed) drafts.set(key, { ...draft, origin: editOrigin });
        else drafts.delete(key);
        return;
      }
      const { fields, appearance, placement } = editOrigin;
      const original = { fields, placement: { pinned: placement.pinned, slot: placement.slot }, appearance };
      const changed = JSON.stringify(original) !== JSON.stringify(draft);
      if (section === "create") {
        const selection = builder.snapshot();
        creationDrafts.delete(initialTitle);
        if (selection || changed) creationDrafts.set(initialTitle, { ...draft, selection, origin: editOrigin,
          profile: builder.profile(), materials: builder.materials() });
      } else if (section === "topic") {
        if (changed) drafts.set(selected, { ...draft, origin: editOrigin });
        else drafts.delete(selected);
      }
    }
    function render(focus = false, entryFocus = "") {
      const topic = topicById(state, selected);
      const reading = section === "read" && Boolean(topic);
      editOrigin = null;
      editor?.destroy();
      editor = null;
      builder?.destroy();
      builder = null;
      galleryPanel?.destroy();
      galleryPanel = null;
      stopTabRail?.();
      stopTabRail = null;
      renderIndex();
      const creationDraft = !pending && creationDrafts.get(initialTitle || nextCreation());
      root.classList.toggle("has-reader", reading);
      $(".topics-layout", root).classList.toggle("is-reading", reading);
      if (section === "create" || section === "topic") {
        const creating = section === "create";
        if (creating && creationDraft) initialTitle ||= nextCreation();
        const draft = creating ? creationDraft : drafts.get(selected);
        const base = creating ? { id: "", title: initialTitle, pinned: pinNew, entries: [], appearance: appearanceOf(),
          profile: draft?.profile, materials: draft?.materials } : topic;
        const editable = draft ? { ...base, ...draft.fields, appearance: draft.appearance } : base;
        const position = Design.placementOf(state, base);
        detail.innerHTML = topicForm(editable, state, draft?.placement || position, Boolean(draft));
        const form = $("form", detail);
        form.elements.title.value = editable.title;
        editor = Design.connect(form, editable, { coverChoices, topicCover, coverArt, bindCover });
        editOrigin = draft?.origin || { ...editValues(form, editor), placement: position };
        if (creating) {
          builder = Builder.connect(form, () => {
            editor.refresh({ ...editable, profile: builder.profile(), materials: builder.materials(), poster: builder.poster() });
          });
          builder.resume(draft?.selection);
        }
      }
      else if (!topic && creationDraft) detail.innerHTML = `<div class="topics-empty is-first"><h2 tabindex="-1">${esc(creationDraft.fields.title || "新专题")}</h2>
        <p>草稿还在这个标签页里。点「继续新建」接着写，刷新或关闭网页后草稿会消失。</p></div>`;
      else if (!topic) detail.innerHTML = `<div class="topics-empty is-first"><h2 tabindex="-1">从一部喜欢的动画开始</h2>
        <p>选好作品，再添几张剧照、几句笔记，或把想去的活动收进来。专题保存在当前浏览器里。</p>${Builder.starters()}</div>`;
      else if (section === "delete") detail.innerHTML = `<div class="topics-delete"><h2 tabindex="-1">删除「${esc(topic.title)}」？</h2><p>会一并删除专题内的笔记和条目</p><div class="topics-form-actions"><button class="topics-button is-danger" type="button" data-topics-action="delete">删除专题</button><button class="topics-button" type="button" data-topics-action="edit-topic">取消</button></div></div>`;
      else if (section === "entry" || section === "manual") {
        const item = section === "entry" ? topic.entries.find((entry) => entry.id === editing) : null;
        const draft = drafts.get(entryDraftKey());
        detail.innerHTML = entryForm(item, draft);
        editOrigin = draft?.origin || editValues($("form", detail));
      }
      else if (section === "items") detail.innerHTML = `<header class="topics-source-head"><h2 tabindex="-1">管理条目</h2><button class="topics-button" type="button" data-topics-action="edit-topic">返回排版</button></header>
        <ul class="topics-items">${topic.entries.map((entry, index) => entryRow(entry, index, topic.entries.length, true)).join("")}</ul>
        <button class="topics-button" type="button" data-topics-action="sources">添加内容</button>`;
      else if (section === "sources") {
        detail.innerHTML = sourceView();
        renderSources();
      } else {
        galleryContent = topicGallery(topic);
        detail.innerHTML = topicView(topic, galleryContent);
        bindCover(detail, topic, galleryContent);
        void addPlatforms(detail);
        showPanel(activePanel, false);
        stopTabRail = motion.followTabs($(".hub-work-tabs .hub-tabs", detail));
      }
      if (reading) $(".topics-current-actions", detail).before(switcher);
      else indexPanel.append(switcher);
      if (focus) {
        if (editor && detail.getBoundingClientRect().top < 0) detail.scrollIntoView({ block: "start", behavior: "instant" });
        const entryEditor = entryFocus && $(`[data-entry-id="${CSS.escape(entryFocus)}"] [data-topics-action="edit-entry"]`, detail);
        if (entryEditor) entryEditor.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        (entryEditor || $('input[name="title"]', detail) || $("h2", detail))?.focus({ preventScroll: true });
      }
      if (reading && linkedSubject(topic) && !attemptedMaterials.has(topic.id) &&
          (!topic.materials || !["cast", "series"].some((key) => topic.materials.checked.includes(key))))
        void fillMaterials(true);
    }
    function refreshReader() {
      const focused = document.activeElement;
      const inside = detail.contains(focused);
      const key = inside && ["id", "data-topics-action", "data-topic-panel", "data-art-view", "href"]
        .find((attribute) => focused.hasAttribute(attribute));
      const selector = key && `${focused.localName}[${key}="${CSS.escape(focused.getAttribute(key))}"]`;
      render();
      if (!inside) return;
      const control = selector && $$(selector, detail).find((node) => !node.disabled && node.getClientRects().length);
      (control || $(".topics-hero h2", detail))?.focus({ preventScroll: true });
    }
    function addItem(item) {
      const topic = topicById(state, selected);
      if (!topic || !item || alreadyHas(topic, item)) return;
      const key = newId();
      if (!commit((latest) => {
        const current = topicById(latest, selected);
        if (!current || alreadyHas(current, item)) return false;
        current.entries.push({ id: key, note: "", link: "", ...item });
        latest.selected = selected;
        return true;
      })) return;
      if (pending && item.ref === pending.ref && item.type === pending.type) {
        pending = null;
        syncRoute();
      }
      if (section === "manual") drafts.delete(entryDraftKey());
      if (section === "sources") {
        renderIndex();
        renderSources();
      } else {
        section = "read";
        render();
        showPanel(modulePanels[item.type]);
        const heading = $(`[data-entry-id="${key}"] h4`, detail);
        if (heading) {
          heading.tabIndex = -1;
          heading.scrollIntoView({ block: "nearest" });
          heading.focus({ preventScroll: true });
        }
      }
      announce("已加入「" + topic.title + "」");
    }
    function selectTopic(key) {
      rememberDraft();
      state = readState();
      if (!topicById(state, key)) return;
      selected = key;
      initialTitle = "";
      activePanel = "";
      state.selected = key;
      writeState(state);
      section = pending ? "sources" : "read";
      syncRoute();
      render(true);
      motion.text($(".topics-hero-copy h2", detail));
    }
    function editEntry(key, action) {
      let next = "";
      if (!commit((latest) => {
        const topic = topicById(latest, selected);
        const index = topic?.entries.findIndex((entry) => entry.id === key) ?? -1;
        if (index < 0) return false;
        if (action === "remove") {
          topic.entries.splice(index, 1);
          next = topic.entries[Math.min(index, topic.entries.length - 1)]?.id || "";
        } else {
          const position = index + (action === "move-up" ? -1 : 1);
          if (position < 0 || position >= topic.entries.length) return false;
          const [entry] = topic.entries.splice(index, 1);
          topic.entries.splice(position, 0, entry);
          next = key;
        }
        return true;
      })) return;
      render();
      const item = next ? $(`[data-entry-id="${next}"]`, detail) : null;
      const restore = action === "remove" ? "edit-entry" : action;
      ($(`[data-topics-action="${restore}"]:not(:disabled)`, item || detail) ||
        (item && $("[data-topics-action='edit-entry']", item)) ||
        $("[data-topics-action='sources']", detail))?.focus({ preventScroll: true });
      if (action === "remove") {
        drafts.delete(selected + ":" + key);
        announce("已从这个专题移除");
      }
    }

    function moveModule(button) {
      const item = button.closest("[data-module-key]"), list = item.parentElement;
      const up = button.dataset.moduleMove === "-1";
      const other = up ? item.previousElementSibling : item.nextElementSibling;
      if (!other) return;
      if (up) other.before(item);
      else other.after(item);
      const rows = [...list.children];
      rows.forEach((row, index) => {
        $("[data-module-move='-1']", row).disabled = index === 0;
        $("[data-module-move='1']", row).disabled = index === rows.length - 1;
      });
      (button.disabled ? $("[data-module-move]:not(:disabled)", item) : button)?.focus({ preventScroll: true });
    }
    root.addEventListener("click", (event) => {
      const start = event.target.closest("[data-starter]");
      if (start) {
        if (section !== "create") {
          section = "create";
          render(true);
        }
        builder.startWith(start.dataset.starter);
        $("input[name='title']", detail).focus({ preventScroll: true });
        return;
      }
      const mover = event.target.closest("[data-module-move]");
      if (mover) return moveModule(mover);
      const tab = event.target.closest("[data-topic-panel]");
      if (tab) {
        if (tab.dataset.topicPanel === activePanel) return;
        const tabs = $$("[data-topic-panel]", detail);
        const direction = Math.sign(tabs.indexOf(tab) - tabs.findIndex(button => button.dataset.topicPanel === activePanel));
        return motion.section(detail, () => showPanel(tab.dataset.topicPanel), direction, $(".hub-work-tabs", detail));
      }
      const button = event.target.closest("button[data-topics-action]");
      if (!button) return;
      const action = button.dataset.topicsAction, key = button.closest("[data-entry-id]")?.dataset.entryId;
      const entryFocus = action === "items" && section === "entry" ? editing : "";
      if (entryFocus || (action === "sources" && section === "manual")) drafts.delete(entryDraftKey());
      else if (["create", "items", "confirm-delete"].includes(action)) rememberDraft();
      if (action === "select") return selectTopic(button.dataset.id);
      if (action === "materials") return void fillMaterials();
      if (action === "import") return addItem(options[Number(button.dataset.index)]);
      if (["move-up", "move-down", "remove"].includes(action)) return editEntry(key, action);
      if (action === "delete") {
        if (!commit((latest) => {
          const index = latest.topics.findIndex((topic) => topic.id === selected);
          if (index < 0) return false;
          latest.topics.splice(index, 1);
          latest.selected = latest.topics[Math.min(index, latest.topics.length - 1)]?.id || "";
          return true;
        })) return;
        pruneDrafts(state);
        selected = state.selected;
        activePanel = "";
        pending = null;
        section = "read";
        syncRoute();
        render(true);
        announce("专题已删除");
        return;
      }
      if (action === "close") {
        if (section === "topic") drafts.delete(selected);
        if (section === "create" && !pending) creationDrafts.delete(initialTitle);
        pinNew = false;
        initialTitle = "";
        pending = null;
        syncRoute();
        section = "read";
      } else if (action === "source") {
        const type = button.dataset.type;
        if (type === "manual") section = "manual";
        else {
          source = type;
          search = "";
          section = "sources";
        }
      } else if (action === "edit-entry") {
        editing = key;
        section = "entry";
      } else {
        section = { create: "create", "edit-topic": "topic", "confirm-delete": "delete", sources: "sources", items: "items" }[action] || "read";
      }
      render(true, entryFocus);
      if (action === "source" && section === "sources") $("#topics-source-query", detail)?.focus();
    }, { signal });
    selector.addEventListener("change", () => selectTopic(selector.value), { signal });
    root.addEventListener("input", (event) => {
      event.target.setCustomValidity?.("");
      if (event.target.id === "topics-source-query" && !event.isComposing) {
        search = event.target.value;
        renderSources();
      }
    }, { signal });
    root.addEventListener("compositionend", (event) => {
      if (event.target.id !== "topics-source-query") return;
      search = event.target.value;
      renderSources();
    }, { signal });
    root.addEventListener("submit", (event) => {
      const form = event.target, mode = form.dataset.topicsForm;
      if (!mode || !detail.contains(form)) return;
      event.preventDefault();
      const entry = mode === "entry" || mode === "manual";
      let fields;
      if (entry) {
        const title = titleOf(form, 140), link = formLink(form);
        if (!title || link === null) return;
        fields = { title, link, note: text(form.elements.note.value, 1000) };
      } else fields = topicFields(form);
      if (!fields) return;
      if (mode === "manual") return addItem({ type: "manual", ref: "", meta: "", date: "", ...fields });
      if (editor?.busy()) return announce("正在读取封面，等预览出现后再保存。");
      const draft = editor?.values();
      let target = selected;
      if (!commit((latest) => {
        if (mode === "create") {
          const created = appendTopic(latest, fields, builder, draft.placement.pinned);
          target = created.id;
          created.appearance = draft.appearance;
          if (!Design.place(latest, created, editOrigin.placement, draft.placement)) return "slot-conflict";
        } else {
          const topic = topicById(latest, selected);
          const item = entry ? topic?.entries.find((item) => item.id === editing) : topic;
          if (!item) return false;
          applyEdits(item, editOrigin.fields, fields);
          if (mode === "topic") {
            if (!Design.place(latest, topic, editOrigin.placement, draft.placement)) return "slot-conflict";
            Design.applyAppearanceEdits(topic.appearance, editOrigin.appearance, draft.appearance);
          }
        }
        latest.selected = target;
        return true;
      })) return;
      if (mode === "create") {
        pinNew = false;
        if (!pending) creationDrafts.delete(initialTitle);
      }
      if (mode === "entry") drafts.delete(entryDraftKey());
      selected = target;
      initialTitle = "";
      if (mode === "create") activePanel = "";
      if (mode === "topic") {
        drafts.delete(selected);
        if (draft.appearance.modules[0].id !== editOrigin.appearance.modules[0].id) activePanel = "";
      }
      section = pending ? "sources" : mode === "entry" ? "items" : "read";
      render(true, mode === "entry" && section === "items" ? editing : "");
      syncRoute();
      if (mode === "topic" || mode === "create") window.scrollTo({ top: 0, behavior: "instant" });
      announce(entry ? "条目已保存" : "专题已保存");
    }, { signal });
    function storageChanged(event) {
      if (event.type === "storage" && event.key !== null &&
        ![storageKey, "roam.catalog-books", "roam.events", "roam.map-event-records", "roam.map-places",
          "roam.map-local-places", "roam.topic-map-events", "roam.birthday-book-v1", "roam.birthday-custom-v1"].includes(event.key)) return;
      sourceCache.clear();
      state = readState();
      pruneDrafts(state);
      if (selected && !topicById(state, selected)) {
        selected = state.selected;
        activePanel = "";
        section = pending && selected ? "sources" : pending ? "create" : "read";
        syncRoute();
      } else if (!selected && section !== "create") selected = state.selected;
      if (section === "sources") {
        renderIndex();
        renderSources();
      } else if (["create", "topic", "manual", "entry"].includes(section))
        renderIndex();
      else render();
    }
    addEventListener("storage", storageChanged, { signal });
    addEventListener(changedEvent, storageChanged, { signal });
    watchImages(root, signal);
    window.RoamCatalogArt.bindViewer(root, signal);
    window.RoamWorkView.fitTopicArt(root, signal);
    render(startNew);
    return () => {
      rememberDraft();
      alive = false;
      editor?.destroy();
      controller.abort();
      builder?.destroy();
      materialRequest?.control.abort();
      galleryPanel?.destroy();
      stopTabRail?.();
    };
  }
  window.RoamCustomTopics = { mount, openPicker, addHref, tripContext, topicSummaries, pinnedTopics, setPinned,
    homeSettings, setHomeSlots, maxHomeImageLength };
})();
