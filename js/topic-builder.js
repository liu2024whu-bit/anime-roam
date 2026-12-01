/* 从公开的作品和角色资料挑选专题内容。 */
(() => {
  "use strict";
  const A = window.Roam;
  const { D, $, $$, esc, icon } = A;
  const Model = window.RoamCalendarModel;
  const Materials = window.RoamTopicMaterials;
  const publicHosts = [
    "bgm.tv", "bangumi.tv", "chii.in", "naruto-official.com", "kimetsu.com",
    "www.ufotable.com", "luoxiaohei-movie.com",
  ];
  const moduleNames = {
    cover: "封面",
    summary: "简介",
    birthday: "生日日期",
    related: "登场动画",
    cast: "登场人物",
    gallery: "剧照",
    origin: "资料出处",
    activity: "相关活动",
  };
  const localPortraits = {
    kakashi: { file: "naruto-003.jpg" },
    obito: { file: "topic-naruto-kannabi-02.jpg" },
    giyu: { file: "giyu-character-official.jpg", source: "https://kimetsu.com/anime/hashirageikohen/character/" },
    hei: { file: "hei-sequel-xiaohei.png", source: "https://luoxiaohei-movie.com/2nd/character/" },
  };
  const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const numericId = (value) => /^[1-9]\d{0,8}$/.test(String(value ?? "")) ? String(value) : "";
  const searchKey = (value) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const workTitleKey = (key) => key.replace(/剧场版|劇場版|动画电影|動畫電影|电影版|電影版/gu, "") || key;
  const excluded = /家庭地址|收[货貨]地址|宿舍[号號]|[联聯]系[电電][话話]|[电電][话話][号號][码碼]|[学學][号號]|微信[号號]|[账帳賬][号號]|[邮郵]箱|[门門]牌[号號]|[访訪][问問]令牌|api\s*(?:密[钥鑰]|key)|\bwww\.|\.(?:com|net|org|cn|io|tv|edu|gov)\b|(?:大道|路|街|巷|弄)\s*\d+|\d+\s*(?:[栋棟]|幢|[单單]元|[号號]\s*(?:院|[楼樓]|室))/i;
  const filePath = /^\/|\/$|\/.*\/|(?:^|\s)[a-z]:\s*\/|(?:^|\/)\.\.?(?:\/|$)|\.(?:png|jpe?g|pdf|docx?|txt|zip)(?:\s|$)|(?:^|\/)(?:users|appdata|desktop|documents|downloads|home|mnt)(?:\/|$)/i;
  let builderCount = 0;

  function publicQuery(value) {
    const safe = window.RoamMapState.safeQuery(value);
    const query = safe.normalize("NFKC").replace(/^《(.+)》$/u, "$1").trim().replace(/\s+/gu, " ");
    return query.length <= 48 && /\p{L}/u.test(query) &&
      /^[\p{L}\p{M}\p{N} .。・·'’!?:、()「」『』【】\[\]\/+&~〜☆★×-]+$/u.test(query) &&
      !excluded.test(query) && !(query.includes("/") && filePath.test(query)) ? query : "";
  }
  function publicLink(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !url.port &&
        publicHosts.includes(url.hostname) && url.href.length <= 600 ? url.href : "";
    } catch {
      return "";
    }
  }
  function coverURL(value) {
    if (/^assets\/media\/(?:featured\/)?[a-z0-9._-]+\.(?:jpg|jpeg|png|webp)$/i.test(value || "")) return value;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.hostname === "lain.bgm.tv" && !url.username &&
        !url.password && !url.port && /^\/(?:r\/\d{1,4}\/)?pic\/(?:cover|crt)\/(?:[a-z0-9_-]+\/)+[a-z0-9_-]+\.(?:jpg|jpeg|png|webp|gif)$/i.test(url.pathname)
        ? url.origin + url.pathname : "";
    } catch {
      return "";
    }
  }
  function editionLink(value) {
    if (!value) return "";
    if (value.work && D.work(value.work)) return "#/work/" + value.work;
    const id = numericId(value.id);
    return id ? "#/subject/" + id : "";
  }
  function profileFrames(profile) {
    if (!profile || profile.gallery === false || (profile.type === "character" && !profile.person)) return [];
    return window.RoamCharacterTopics.galleryFrames(profile.work, profile.person);
  }
  function cleanProfile(value, legacyTitle = "") {
    if (!value || !["work", "character"].includes(value.type)) return null;
    const birthday = value.birthday, evidence = publicLink(birthday?.source);
    const confirmedDate = evidence && Model.birthdayDate(birthday, 2000)
      ? { month: birthday.month, day: birthday.day, source: evidence } : null;
    const related = [];
    const seen = new Set();
    for (const row of Array.isArray(value.related) ? value.related : []) {
      const title = text(row?.title, 150), href = editionLink(row);
      if (!title || !href || seen.has(href)) continue;
      seen.add(href);
      related.push({ title, ...(row.work && D.work(row.work) ? { work: row.work } : { id: numericId(row.id) }) });
      if (related.length === 4) break;
    }
    const work = D.work(value.work || value.activity)?.id || "";
    const legacyPerson = value.gallery == null && window.RoamCharacterTopics.galleryPerson(work, legacyTitle);
    const person = value.type === "character" && (value.person || legacyPerson);
    const profile = {
      type: value.type,
      subjectId: Materials.subjectId(value),
      work,
      person: person && /^[a-z][a-z0-9-]{0,39}$/.test(person) ? person : "",
      cover: coverURL(value.cover),
      summary: text(value.summary, 900),
      birthday: confirmedDate,
      related,
      cast: value.type === "work" && value.cast === true && D.cast.some((row) => row.work === work),
      origin: publicLink(value.origin),
      activity: D.work(value.activity) && D.events.some((event) => event.work === value.activity) ? value.activity : "",
    };
    profile.gallery = value.gallery !== false && profileFrames(profile).length > 0;
    return available(profile).length || profile.subjectId ? profile : null;
  }
  function family(item) {
    return window.RoamWorkView?.topicForSubject(item?.id)?.id ||
      D.works.find((work) => [item?.title, item?.original].some((title) =>
        searchKey(title) && searchKey(title) === searchKey(work.title),
      ))?.id || "";
  }
  function rankCandidates(items, query) {
    const term = searchKey(query);
    if (!term) return [];
    const workTerm = workTitleKey(term);
    return items.map((item) => {
      if (item.type === "character" && Number.isInteger(item.matchRank)) {
        return { item, rank: item.matchRank };
      }
      const names = [item.title, item.original, ...(item.aliases || [])].map(searchKey).filter(Boolean);
      const work = item.type === "work";
      const titles = work ? names.map(workTitleKey) : names;
      const matchedTerm = work ? workTerm : term;
      let rank = Infinity;
      if (names.includes(term)) rank = 0;
      else if (titles.includes(matchedTerm)) rank = 1;
      else if (term.length >= 2 && (names.some((name) => name.includes(term)) ||
        (matchedTerm.length >= 2 && titles.some((name) => name.includes(matchedTerm))))) rank = 2;
      return { item, rank };
    }).filter(({ rank }) => Number.isFinite(rank)).sort((a, b) =>
      a.rank - b.rank || Number(b.item.type === "work") - Number(a.item.type === "work") ||
      (b.item.collected ?? -1) - (a.item.collected ?? -1) ||
      Number(!a.item.key.startsWith("site-")) - Number(!b.item.key.startsWith("site-")),
    ).map(({ item }) => item);
  }
  function localCandidates() {
    const works = D.works.map((item) => ({
      key: "site-work-" + item.id, type: "work", title: item.title, original: item.english,
      meta: "站内作品", cover: "assets/media/" + item.image, summary: item.description,
      origin: item.site || item.source, activity: item.id, work: item.id, cast: true,
    }));
    const people = new Map((D.cast || []).map((row) => [row.id, row]));
    for (const person of D.birthdays) {
      const cast = people.get(person.id);
      people.set(person.id, { ...person, ...cast, birthday: person });
    }
    const roles = [...people.values()].map((person) => {
      const work = D.work(person.work);
      const portrait = localPortraits[person.id];
      return {
        key: "site-role-" + person.id, type: "character", title: person.name, original: "",
        meta: work?.title || "站内角色", summary: person.description,
        cover: portrait?.file ? "assets/media/" + portrait.file : "", origin: portrait?.source || person.source,
        birthday: person.birthday, activity: work?.id, work: work?.id, person: person.id,
        related: work ? [{ work: work.id, title: work.title }] : [],
      };
    });
    const collection = window.RoamCollection?.read() || [];
    const saved = collection.flatMap((row) => {
      const item = remoteCandidate("work", row);
      return item ? [{ ...item, meta: [item.meta, "我的片单"].filter(Boolean).join(" · ") }] : [];
    });
    return [...works, ...roles, ...saved];
  }
  function remoteCandidate(type, item) {
    const id = numericId(item?.id), title = text(type === "work" ? item?.title : item?.name, 150);
    if (!id || !title) return null;
    const related = Array.isArray(item.subjects) ? item.subjects : [];
    const year = text(String(item.year || item.date || ""), 20).slice(0, 4);
    const format = { TV: "电视动画", WEB: "网络动画", MOVIE: "电影" }[String(item.format).toUpperCase()] || text(item.format, 35);
    const meta = type === "work"
      ? [/^\d{4}$/.test(year) ? year : "", format].filter(Boolean).join(" · ") : text(related[0]?.title, 100);
    const collected = Number.isSafeInteger(item.collected) && item.collected >= 0 ? item.collected : -1;
    const matchRank = type === "character" && Number.isInteger(item.matchRank) && item.matchRank >= 0 && item.matchRank <= 3
      ? item.matchRank : null;
    const work = type === "work" ? family(item) : related.map(family).find(Boolean) || "";
    return {
      key: type + "-" + id, type, id, title, original: text(item.original, 150), meta, collected, matchRank,
      aliases: Array.isArray(item.aliases) ? item.aliases.filter((alias) => typeof alias === "string") : [],
      cover: (type === "work" && window.RoamFeaturedPosters?.get(id)) || item.image,
      summary: item.summary, birthday: item.birthday, related,
      origin: item.url, work, activity: work, cast: type === "work" && Boolean(work),
      person: type === "character" ? window.RoamCharacterTopics.galleryPerson(work, title) : "",
    };
  }
  function available(profile) {
    return Object.keys(moduleNames).filter((key) =>
      key === "related" ? profile.related.length : profile[key],
    );
  }
  function avatar(item, eager = false) {
    const cover = coverURL(item.cover);
    return cover ? `<img src="${esc(cover)}" alt="" loading="${eager ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer">` : "";
  }
  function fields() {
    const fieldId = "topics-create-title-" + ++builderCount;
    return `<div class="topics-builder">
      <label class="topics-field" for="${fieldId}" data-builder-title>作品或角色名</label>
      <div class="topics-builder-query">
        <input id="${fieldId}" name="title" type="text" maxlength="60" required autocomplete="off" enterkeyhint="search" placeholder="例如 卡卡西、罗小黑战记">
        <button class="topics-button" type="button" data-builder-search>查找资料 ${icon("search")}</button>
      </div>
      <section class="topics-builder-results" aria-label="资料搜索结果" hidden>
        <p class="topics-feedback" data-builder-status role="status"></p>
        <div class="topics-builder-candidates" data-builder-items></div>
        <button class="topics-text-link" type="button" data-builder-more hidden>查看更多 ${icon("right")}</button>
      </section>
      <div class="topics-progress" data-builder-progress hidden>
        <progress class="roam-progress" aria-label="整理专题资料进度"></progress><span aria-hidden="true"></span>
      </div>
      <fieldset class="topics-builder-modules" data-builder-modules hidden></fieldset>
    </div>`;
  }
  function relatedWorksView(profile) {
    const related = profile.related.map((row) =>
      `<li><a class="topics-text-link" data-topic-source href="${esc(editionLink(row))}">${esc(row.title)} ${icon("right")}</a></li>`,
    ).join("");
    return `<ul class="topics-related-works">${related}</ul>`;
  }
  function profileView(profile) {
    if (!profile) return "";
    return `<section class="topics-generated" aria-label="已选资料">
      ${profile.cover ? `<div class="topics-generated-cover">${avatar(profile, true)}</div>` : ""}
      <div class="topics-generated-copy">
        ${profile.summary ? `<p class="topics-generated-summary">${esc(profile.summary)}</p>` : ""}
        ${profile.birthday ? `<p class="topics-generated-birthday"><strong>生日 ${profile.birthday.month} 月 ${profile.birthday.day} 日</strong><a class="topics-text-link" href="${esc(profile.birthday.source)}" target="_blank" rel="noopener noreferrer">生日出处 ${icon("external")}</a></p>` : ""}
        ${profile.origin || profile.activity ? `<div class="topics-generated-links">
          ${profile.origin ? `<a class="topics-text-link" href="${esc(profile.origin)}" target="_blank" rel="noopener noreferrer">资料出处 ${icon("external")}</a>` : ""}
          ${profile.activity ? `<a class="topics-text-link" data-topic-source href="#/map?${new URLSearchParams({ city: "all", work: profile.activity })}">看相关活动 ${icon("right")}</a>` : ""}
        </div>` : ""}
      </div>
    </section>`;
  }
  async function request(path, signal) {
    const response = await fetch(path, { signal });
    if (!response.ok) throw new Error("资料暂时没能读取");
    return response.json();
  }
  function connect(form) {
    const title = form.elements.title, titleLabel = $("[data-builder-title]", form);
    const results = $(".topics-builder-results", form);
    const feedback = $("[data-builder-status]", form), items = $("[data-builder-items]", form);
    const modules = $("[data-builder-modules]", form), more = $("[data-builder-more]", form);
    const button = $("[data-builder-search]", form);
    const submit = $("button[type='submit']", form);
    const submitLabel = submit.textContent;
    const listeners = new AbortController();
    const { signal } = listeners;
    const omitted = new Set();
    const inspectedCovers = new Map();
    const progressHost = $("[data-builder-progress]", form);
    const progress = A.progressMeter($("progress", progressHost), $("span", progressHost));
    let candidates = [], selected = null, lastQuery = "", suggestedTitle = "", limit = 6, showChoices = true;
    let searching, lookingUp, profile, materials;

    function hideProgress() {
      progressHost.hidden = true;
      progress.reset();
    }

    function renderCandidates() {
      const focused = document.activeElement?.dataset.builderPick;
      const collapsed = selected && !showChoices;
      const shown = collapsed ? [selected] : candidates.slice(0, limit);
      items.innerHTML = shown.map((item) =>
        `<button class="topics-builder-result" type="button" data-builder-pick="${item.key}" aria-pressed="${item.key === selected?.key}">
          ${inspectedCovers.get(coverURL(item.cover)) === false ? "" : avatar(item)}<span><strong>${esc(item.title)}</strong><span>${item.type === "work" ? "动画" : "角色"}${item.meta ? ` · ${esc(item.meta)}` : ""}</span></span>${icon("right")}
        </button>`,
      ).join("");
      more.hidden = collapsed ? candidates.length < 2 : candidates.length <= limit;
      more.innerHTML = (collapsed ? "换条资料" : "看更多结果") + " " + icon("right");
      if (focused) $(`[data-builder-pick="${CSS.escape(focused)}"]`, items)?.focus({ preventScroll: true });
    }
    function renderModules() {
      const cover = coverURL(selected?.cover);
      profile = selected && cleanProfile({ ...selected, cover: inspectedCovers.get(cover) === false ? "" : cover });
      modules.hidden = !selected;
      const canSave = Boolean(lookingUp && profile?.subjectId);
      submit.disabled = Boolean(lookingUp && !canSave);
      submit.textContent = canSave ? "先保存专题" : submitLabel;
      if (!selected) return;
      const focused = document.activeElement?.dataset.profileModule;
      const publicDetail = profile?.subjectId ? Materials.view(materials, profile.subjectId) : null;
      const options = profile ? available(profile).map((key) => [key, key === "cover" && selected.type === "character" ? "头像" : moduleNames[key]]) : [];
      if (publicDetail) options.push(...Materials.available(materials, profile.subjectId).map(([key, label]) => ["material-" + key, label]));
      const lead = publicDetail?.lead || Materials.leadText(profile?.summary || publicDetail?.summary);
      modules.innerHTML = `
        <legend>要放进专题的内容</legend>
        ${options.length ? `<div class="topics-builder-options">${options.map(([key, label]) => `<label><input type="checkbox" data-profile-module="${key}" ${omitted.has(key) ? "" : "checked"}>${label}</label>`).join("")}</div>` : ""}
        <div class="topics-builder-preview">
          ${profile?.birthday ? `<span>${profile.birthday.month} 月 ${profile.birthday.day} 日</span>` : ""}
          ${profile?.birthday || profile?.origin ? `<a class="topics-text-link" href="${esc(profile.birthday?.source || profile.origin)}" target="_blank" rel="noopener noreferrer">查看出处 ${icon("external")}</a>` : ""}
          ${lead ? `<p>${esc(lead)}</p>` : ""}
          <p class="topics-feedback" data-lookup-status role="status">${canSave ? "可以先保存，资料会继续补齐。" : lookingUp ? "正在整理专题资料…" : options.length ? "" : "已找到名称，可以先建专题。"}</p>
        </div>`;
      if (focused) $(`[data-profile-module="${CSS.escape(focused)}"]`, modules)?.focus({ preventScroll: true });
    }
    async function lookup(key) {
      const candidate = candidates.find((item) => item.key === key);
      if (!candidate) return;
      showChoices = false;
      if (selected?.key === key) {
        renderCandidates();
        return;
      }
      lookingUp?.abort();
      hideProgress();
      lookingUp = undefined;
      selected = candidate;
      materials = null;
      feedback.textContent = "";
      feedback.classList.remove("roam-searching");
      omitted.clear();
      titleLabel.textContent = "专题名称";
      if ([lastQuery, suggestedTitle].includes(title.value.trim())) {
        suggestedTitle = candidate.title.slice(0, 60);
        title.value = suggestedTitle;
      }
      renderCandidates();
      modules.classList.add("roam-result-reveal");
      if (!candidate.id) {
        renderModules();
        return;
      }
      const run = lookingUp = new AbortController();
      progressHost.hidden = false;
      progress.reset({ pending: candidate.type !== "work" });
      renderModules();
      try {
        if (candidate.type === "work") {
          let completed = 0, settle;
          const result = await Materials.load(candidate.id, run.signal, () => {
            settle = progress.set(Math.round(++completed / 3 * 100));
          });
          await settle;
          if (!run.signal.aborted) materials = result;
        } else {
          const response = await request("/api/character/" + candidate.id, run.signal);
          if (run.signal.aborted || numericId(response.item?.id) !== candidate.id) return;
          selected = remoteCandidate("character", response.item) || candidate;
          renderCandidates();
        }
      } catch {
        // Search already returned the available basic entry.
      } finally {
        if (lookingUp === run) {
          lookingUp = undefined;
          hideProgress();
          renderModules();
        }
      }
    }
    async function search() {
      const raw = title.value.trim(), query = publicQuery(raw);
      searching?.abort();
      lookingUp?.abort();
      hideProgress();
      searching = lookingUp = undefined;
      lastQuery = raw;
      suggestedTitle = "";
      selected = null;
      materials = null;
      limit = 6;
      showChoices = true;
      omitted.clear();
      titleLabel.textContent = "作品或角色名";
      candidates = query ? rankCandidates(localCandidates(), query) : [];
      results.hidden = false;
      modules.classList.remove("roam-result-reveal");
      renderCandidates();
      renderModules();
      feedback.classList.toggle("roam-searching", Boolean(query));
      if (!query) {
        feedback.textContent = "请输入公开作品名或角色名，也可以保留这个名字直接保存";
        return;
      }
      feedback.textContent = "正在找公开资料…";
      const run = searching = new AbortController();
      const found = new Map(candidates.map((item) => [item.key, item]));
      let completed = 0, responded = 0;
      const requests = [
        { type: "work", path: "/api/catalog?" + new URLSearchParams({ mode: "search", q: query }) },
        { type: "character", path: "/api/characters?" + new URLSearchParams({ q: query }) },
      ];
      await Promise.all(requests.map(async ({ path, type }) => {
        const response = await request(path, run.signal).catch(() => null);
        if (run.signal.aborted) return;
        completed++;
        if (Array.isArray(response?.items)) {
          responded++;
          for (const row of response.items) {
            const item = remoteCandidate(type, row);
            if (item) found.set(item.key, item);
          }
          candidates = rankCandidates([...found.values()], query);
          renderCandidates();
        }
        if (selected) return;
        if (completed < requests.length) {
          feedback.textContent = candidates.length ? "可以先选，搜索会继续。" : "正在找公开资料…";
        } else {
          feedback.textContent = candidates.length ? "选一条资料，再挑想收录的内容。"
            : responded ? "没找到同名资料。可以试试原名、补上作品名，或先建专题。"
            : "资料来源暂时连不上，可以先建专题。";
        }
      }));
      if (searching === run) {
        searching = undefined;
        feedback.classList.remove("roam-searching");
      }
    }
    button.addEventListener("click", search, { signal });
    title.addEventListener("input", () => {
      if (selected || title.value.trim() === lastQuery) return;
      searching?.abort();
      searching = undefined;
      results.hidden = true;
      feedback.classList.remove("roam-searching");
    }, { signal });
    title.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing || selected) return;
      event.preventDefault();
      search();
    }, { signal });
    items.addEventListener("click", (event) => {
      const result = event.target.closest("[data-builder-pick]");
      if (result) lookup(result.dataset.builderPick);
    }, { signal });
    more.addEventListener("click", () => {
      if (selected && !showChoices) {
        showChoices = true;
        renderCandidates();
        $("[aria-pressed='true']", items)?.focus();
        return;
      }
      const next = limit;
      limit += 6;
      renderCandidates();
      $$("[data-builder-pick]", items)[next]?.focus();
    }, { signal });
    modules.addEventListener("change", (event) => {
      const key = event.target.dataset.profileModule;
      if (!key) return;
      if (event.target.checked) omitted.delete(key);
      else omitted.add(key);
    }, { signal });
    function inspectCover(event) {
      const image = event.target;
      if (!image.matches?.(".topics-builder-result img")) return;
      const cover = image.getAttribute("src");
      const density = Math.min(devicePixelRatio || 1, 2);
      const suitable = event.type === "load" && image.naturalWidth >= 64 * density && image.naturalHeight >= 41 * density;
      const previous = inspectedCovers.get(cover);
      inspectedCovers.set(cover, suitable);
      if (!suitable) image.remove();
      if (previous !== suitable && coverURL(selected?.cover) === cover) renderModules();
    }
    for (const name of ["load", "error"]) form.addEventListener(name, inspectCover, { signal, capture: true });
    return {
      profile() {
        if (!profile) return null;
        const chosen = Object.fromEntries(Object.entries(profile).filter(([key]) => !omitted.has(key)));
        return cleanProfile({ ...chosen, gallery: chosen.gallery === true });
      },
      materials() {
        const id = profile?.subjectId;
        if (!id) return null;
        const hidden = [...omitted].filter((key) => key.startsWith("material-")).map((key) => key.slice(9));
        if (omitted.has("summary")) hidden.push("summary");
        if (omitted.has("cover")) hidden.push("cover");
        return Materials.clean({ ...materials, id, hidden }, id);
      },
      destroy() {
        searching?.abort();
        lookingUp?.abort();
        hideProgress();
        searching = lookingUp = undefined;
        listeners.abort();
      },
    };
  }
  const workProfile = (record) => cleanProfile(remoteCandidate("work", record));
  window.RoamTopicBuilder = { fields, connect, cleanProfile, profileView, relatedWorksView, profileFrames, coverURL, publicQuery, workProfile };
})();
