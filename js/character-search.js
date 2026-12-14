/* Public character lookup shared by the catalogue and birthday calendar. */
(() => {
  "use strict";
  const { D, $, esc, icon, contentWork, contentWorks, availableImage } = window.Roam;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let mountCount = 0, articles;

  function topicCast() {
    return articles ??= D.works.flatMap(work => window.RoamCharacterTopics.castFor(work.id));
  }

  function identifier(value) {
    const text = String(value ?? "");
    return /^[1-9]\d{0,8}$/.test(text) ? Number(text) : 0;
  }

  function lookupText(value) {
    const text = String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").replace(" / ", " ");
    return text.length <= 48 && /^[\p{L}\p{N} .・·'’《》!:。-]+$/u.test(text) &&
      /\p{L}/u.test(text) && window.RoamPublicSearch.catalog(text) && window.RoamMapState.safeQuery(text) ? text : "";
  }

  function workKey(subject) {
    const topic = window.RoamWorkView?.topicForSubject(subject?.id);
    if (topic) return topic.id;
    const normalize = (name) => String(name ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const names = [normalize(subject?.title), normalize(subject?.original)];
    return contentWorks.find((work) => work.id !== "general" && names.includes(normalize(work.title)))?.id || "";
  }

  function mapHref(subject) {
    const work = workKey(subject), title = window.RoamMapState.safeQuery(subject?.title);
    if (!work && !title) return "";
    return "#/map?" + new URLSearchParams(work ? { city: "all", work } : { city: "all", q: title });
  }

  function publicURL(value, hosts) {
    try {
      const url = new URL(value);
      if ((url.protocol === "https:" || url.protocol === "http:") &&
          !url.username && !url.password && hosts.includes(url.hostname)) {
        url.protocol = "https:";
        return url.href;
      }
    } catch {}
    return "";
  }

  function portraitTile(tile) {
    if (!tile || !/^reference-portraits-[0-9a-f]{12}\.webp$/.test(tile.file)) return "";
    const { columns, rows, index } = tile;
    if (![columns, rows, index].every(Number.isInteger) || columns < 1 || columns > 16 ||
        rows < 1 || rows > 2000 || index < 0 || index >= columns * rows) return "";
    const url = availableImage("insights/character-recognition/data/" + tile.file);
    if (!url) return "";
    const x = 100 * (index % columns) / Math.max(1, columns - 1);
    const y = 100 * Math.floor(index / columns) / Math.max(1, rows - 1);
    return `<span class="role-portrait role-portrait-tile" aria-hidden="true" style="background-image:url('${url}');background-size:${columns * 100}% ${rows * 100}%;background-position:${x}% ${y}%"></span>`;
  }

  function portrait(item, local, { eager = false, online = true } = {}) {
    const original = /^assets\/media\/[a-z0-9._-]+\.(?:png|jpe?g|webp)$/i.test(local || "") && availableImage(local);
    const tile = !original && portraitTile(item.portraitTile);
    if (tile) return tile;
    const image = original || (online && publicURL(item.image, ["lain.bgm.tv"]));
    const initials = Array.from(item.name).slice(0, 2).join("");
    return `<span class="role-portrait"><span aria-hidden="true">${esc(initials)}</span>${image ? `<img src="${esc(image)}" alt="" loading="${eager ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer">` : ""}</span>`;
  }

  function catalogueMatches(query) {
    const key = value => value.normalize("NFKC").toLowerCase().replace(/[ .·・]/g, "");
    const term = key(query);
    if (!term) return [];
    const people = new Map([...topicCast(), ...D.birthdays].map(person => [person.id, person]));
    return [...people.values()].flatMap(person => {
      const name = key(person.name);
      if (!name.includes(term)) return [];
      const work = contentWork(person.work);
      if (!work) return [];
      const topic = window.RoamCharacterTopics.galleryPerson(work.id, person.name);
      const query = new URLSearchParams(topic ? { panel: "cast", person: person.id }
        : { panel: "birthdays", birthday: person.id });
      if (!topic && !person.month) return [];
      return [{ person, title: work.title, exact: name === term, label: topic ? "人物专题" : "生日簿",
        href: (topic ? "#/work/" + work.id : "#/calendar") + "?" + query }];
    }).sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, 8);
  }

  async function request(path, signal) {
    const response = await fetch(path, { signal }).catch(() => {
      throw new Error("暂时连不上角色资料，可以重试");
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.error || (!payload?.item && !Array.isArray(payload?.items))) {
      throw new Error(typeof payload?.error === "string" ? payload.error : "暂时无法读取角色资料，请重试");
    }
    return payload;
  }

  function mount(root, {
    initialQuery = "", initialId, onChange, onAddBirthday, isBirthdaySaved,
    resolveBirthday, resolvePortrait, discovery,
  } = {}) {
    const fieldId = "role-query-" + ++mountCount;
    const lifecycle = new AbortController(), listener = { signal: lifecycle.signal };
    root.classList.add("role-lookup");
    root.innerHTML = `<div class="role-search-toolbar"><form class="role-search-form" role="search" aria-label="搜索公开动漫角色">
      <label class="sr-only" for="${fieldId}">搜索动漫角色</label>
      <input id="${fieldId}" type="search" placeholder="搜角色名，可加片名" maxlength="48" autocomplete="off">
      <button type="submit">${icon("search")} 搜索</button>
    </form>
    ${discovery ? `<a class="role-image-search" href="insights/#characters">用截图找角色 ${icon("right")}</a>` : ""}
    </div>
    <p class="role-search-status" role="status"></p>
    <div class="role-search-result"></div>
    ${discovery ? '<div class="role-discovery-host" hidden></div>' : ""}`;
    const form = $("form", root), input = $("input", form);
    const feedback = $(".role-search-status", root), results = $(".role-search-result", root);
    const suggestions = $(".role-discovery-host", root);
    const details = new Map();
    let timer, inFlight, animation, items = [], selected = 0, query = "", profile;
    let resultQuery = "", resultStale = false, localOnly = false, stopDiscovery;

    function finishRequest(run) {
      if (inFlight !== run) return;
      inFlight = null;
      delete root.dataset.searchLoading;
      results.removeAttribute("aria-busy");
    }

    function cancel() {
      clearTimeout(timer);
      inFlight?.abort();
      finishRequest(inFlight);
    }

    function beginRequest() {
      root.dataset.searchLoading = "true";
      results.setAttribute("aria-busy", "true");
      return (inFlight = new AbortController());
    }

    function say(message, announceOnly = false) {
      feedback.classList.toggle("sr-only", announceOnly);
      feedback.textContent = message;
    }

    function toggleDiscovery(visible) {
      if (!suggestions) return;
      suggestions.hidden = !visible;
      if (visible && !stopDiscovery) stopDiscovery = discovery.mount(suggestions);
    }

    function show(markup, showDiscovery = !markup, animate = true) {
      animation?.cancel();
      results.innerHTML = markup;
      toggleDiscovery(showDiscovery);
      if (markup && animate && !motion.matches) {
        animation = results.animate(
          [{ opacity: .65, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }],
          { duration: 180, easing: "cubic-bezier(.2,.7,.35,1)" },
        );
      }
    }

    function backButton() {
      return `<button type="button" class="role-back" data-role-back>${icon("left")} ${query ? "返回搜索结果" : "返回搜索"}</button>`;
    }

    function retryButton(type, label) {
      return `<button type="button" class="role-retry" data-role-retry="${type}">${label}</button>`;
    }

    function focusMatch(id) {
      ($(`[data-role-id="${id}"]`, root) || input).focus({ preventScroll: true });
    }

    function showCatalogueMatches(retry = false) {
      const matches = discovery ? catalogueMatches(query) : [];
      if (!matches.length) return false;
      show(`<div class="role-matches">${matches.map(({ person, title, label, href }) =>
        `<a class="role-match" href="${esc(href)}">
          ${portrait(person, person.portrait && "assets/media/" + person.portrait)}
          <span><strong>${esc(person.name)}</strong><span>${esc(title)} · ${label}</span></span>
          ${icon("right")}
        </a>`).join("")}</div>
        ${retry ? `<div class="role-recovery">${retryButton("search", "再查公开资料")}</div>` : ""}`);
      say("本站收录");
      return true;
    }

    function showList(preview = false) {
      if (!items.length) {
        if (showCatalogueMatches()) return;
        show("");
        say(query ? "没找到这位角色，试试全名或原名" : "");
        return;
      }
      const cards = items.map(row => {
        const label = row.subjects?.[0]?.title || (row.original !== row.name && row.original);
        return `<button type="button" class="role-match" data-role-id="${row.id}">
          ${portrait(row, resolvePortrait?.(row), { online: !preview })}<span><strong>${esc(row.name)}</strong>${label ? `<span>${esc(label)}</span>` : ""}</span>${icon("right")}
        </button>`;
      });
      show(`<div class="role-matches">${cards.join("")}</div>`, false, !$(".role-matches", results));
      const count = `找到 ${items.length} 位角色`;
      say(localOnly ? `站内${count}` : resultStale ? "当前显示上次读到的角色资料" : count, !resultStale);
    }

    function pickBirthday(item) {
      const known = D.birthdays.find(person => person.name === item.name &&
        item.subjects?.some(subject => workKey(subject) === person.work));
      const birthday = resolveBirthday?.(item) ?? known ?? item.birthday;
      if (!Number.isInteger(birthday?.month) || !Number.isInteger(birthday?.day)) return null;
      const date = new Date(Date.UTC(2000, birthday.month - 1, birthday.day));
      return date.getUTCMonth() === birthday.month - 1 && date.getUTCDate() === birthday.day
        ? birthday : null;
    }

    function showProfile(item, { stale, incomplete, localOnly }, moveFocus, preferenceVersion) {
      const birthday = pickBirthday(item);
      const day = birthday ? `${birthday.month} 月 ${birthday.day} 日` : "";
      const source = publicURL(birthday?.source, [
        "bgm.tv", "bangumi.tv", "chii.in", "naruto-official.com", "kimetsu.com",
        "www.ufotable.com", "luoxiaohei-movie.com", "www.bilibili.com",
      ]);
      const origin = "https://bgm.tv/character/" + item.id;
      const subjects = Array.isArray(item.subjects) ? item.subjects.filter((row) => identifier(row.id)) : [];
      const primary = subjects.find(workKey) ||
        subjects.find((row) => row.title && subjects.some(
          (edition) => edition.id !== row.id && edition.title !== row.title && edition.title?.startsWith(row.title),
        )) ||
        subjects[0];
      if (discovery && moveFocus)
        window.RoamRecommendations.recordCharacter(item, primary, subjects, { version: preferenceVersion });
      const map = primary ? mapHref(primary) : "";
      const work = primary && workKey(primary);
      const person = discovery && work && topicCast().find(entry => entry.work === work && entry.name === item.name);
      const topic = person && "#/work/" + work + "?" + new URLSearchParams({ panel: "cast", person: person.id });
      const summary = item.summary || person?.description;
      const photo = resolvePortrait?.(item) || (birthday?.portrait && "assets/media/" + birthday.portrait);
      const saved = onAddBirthday && isBirthdaySaved?.(item);
      const dateAction = birthday && source
        ? onAddBirthday
          ? `<button type="button" class="role-add" data-role-add ${saved ? "disabled" : ""}>${saved ? "已在生日簿" : "添加到生日簿"}</button>`
          : birthday.id
            ? `<a class="role-map" href="#/calendar?panel=birthdays&birthday=${esc(birthday.id)}">查看生日簿 ${icon("right")}</a>`
            : `<a class="role-add" href="#/calendar?panel=birthdays&character=${item.id}">在生日簿添加 ${icon("right")}</a>`
        : "";
      const mapAction = map
        ? `<a class="role-map" href="${esc(map)}" title="查《${esc(primary.title)}》活动">${icon("map")} 地图查活动</a>`
        : "";
      const topicAction = birthday && window.RoamCustomTopics ? '<button class="role-map" type="button" data-role-topic>把生日加到专题</button>' : "";
      const actions = (topic ? `<a class="role-add" href="${esc(topic)}">读人物专题 ${icon("right")}</a>` : "") +
        dateAction + topicAction + mapAction;
      const birthdayText = day ? `<strong>${day}</strong>${source ? ` <a href="${esc(source)}" target="_blank" rel="noopener noreferrer" aria-label="查看生日出处">${esc(birthday.sourceName || "生日出处")} ${icon("external")}</a>` : ""}`
        : onAddBirthday ? "暂无可核实的生日资料" : "";
      const discoverRoute = location.hash.slice(1);
      const from = discoverRoute.startsWith("/discover?") && window.Roam.routeParams().get("mode") === "characters"
        ? "?" + new URLSearchParams({ from: discoverRoute })
        : "";
      show(`<article class="role-profile">
        ${backButton()}
        <header class="role-profile-head">
          ${portrait(item, photo, { eager: true })}
          <div><h3 tabindex="-1">${esc(item.name)}</h3>
            ${item.original && item.original !== item.name ? `<p>${esc(item.original)}</p>` : ""}
            ${birthdayText ? `<p class="role-birthday">${birthdayText}</p>` : ""}
            ${actions ? `<div class="role-profile-actions">${actions}</div>` : ""}
          </div>
        </header>
        ${summary ? `<details class="role-summary" ${onAddBirthday || summary.length > 160 ? "" : "open"}><summary>角色介绍</summary><p>${esc(summary)}</p></details>` : ""}
        ${subjects.length ? `<details class="role-related" ${onAddBirthday ? "" : "open"}><summary>登场动画</summary><ul>${subjects.slice(0, 4).map((row) => `<li><a href="#/subject/${row.id}${esc(from)}">${esc(row.title)} ${icon("right")}</a></li>`).join("")}</ul></details>` : ""}
        ${incomplete || localOnly ? `<div class="role-related role-recovery"><p>${localOnly ? "当前展示站内收录的资料" : "登场动画暂时无法读取"}</p>${retryButton("profile", "更新资料")}</div>` : ""}
        ${source === origin ? "" : `<a class="role-origin" href="${origin}" target="_blank" rel="noopener noreferrer">Bangumi 角色资料 ${icon("external")}</a>`}
      </article>`, false, !$(".role-profile", results));
      say(stale && !localOnly ? "当前显示上次读到的角色资料" : "已打开 " + item.name, !stale || localOnly);
      if (moveFocus) $(".role-profile h3", root)?.focus({ preventScroll: true });
    }

    async function open(id, moveFocus = true) {
      cancel();
      const preferenceVersion = discovery && moveFocus ? window.RoamRecommendations.preferenceVersion() : undefined;
      selected = id;
      onChange?.({ query, id });
      const cached = details.get(id);
      if (cached) {
        profile = cached.item;
        showProfile(profile, cached, moveFocus, preferenceVersion);
        return;
      }
      const preview = resultQuery === query && items.find(row => row.id === id && row.subjects?.length);
      const previous = identifier(profile?.id) === id ? profile : preview || null;
      profile = previous;
      if (previous) showProfile(previous, {}, moveFocus, preferenceVersion);
      else if (!$(".role-matches", results)) show("", false);
      say("正在找这位角色的资料…", Boolean(previous));
      const run = beginRequest();
      function update(data) {
        const focused = previous && results.contains(document.activeElement);
        const focus = focused && document.activeElement;
        const target = focus?.getAttribute?.("href");
        profile = data.item;
        showProfile(profile, data, moveFocus && !previous, preferenceVersion);
        if (focused) {
          const link = target && Array.from(results.querySelectorAll("a")).find(a => a.getAttribute("href") === target);
          (link || $(".role-profile h3", results))?.focus({ preventScroll: true });
        }
      }
      try {
        const data = await request("/api/character/" + id, run.signal);
        if (run.signal.aborted) return;
        if (identifier(data.item?.id) !== id || !data.item?.name) throw new Error("暂未读到这位角色");
        if (preview && !data.item.subjects?.length) data.item.subjects = preview.subjects;
        if (!data.incomplete && !data.localOnly) details.set(id, data);
        update(data);
      } catch (error) {
        if (!run.signal.aborted) {
          if (previous) update({ item: previous, localOnly: true });
          else {
            const focusRetry = moveFocus && (results.contains(document.activeElement) || document.activeElement === document.body);
            show(`<div class="role-recovery">${backButton()}${retryButton("profile", "重试")}</div>`);
            if (focusRetry) $("[data-role-retry]", results).focus({ preventScroll: true });
            say(error.message);
          }
        }
      } finally {
        finishRequest(run);
      }
    }

    async function searchNow(restoreId = 0, previewOnly = false) {
      cancel();
      if (!query) return;
      toggleDiscovery(false);
      say("正在搜索角色…", true);
      const run = beginRequest();
      const path = "/api/characters?" + new URLSearchParams({ q: query });
      function display(data) {
        const focused = identifier(document.activeElement?.dataset?.roleId);
        items = data.items.filter((row) => row?.name && identifier(row.id));
        resultQuery = query;
        resultStale = Boolean(data.stale);
        localOnly = Boolean(data.localOnly);
        showList(previewOnly);
        if (focused || (restoreId && document.activeElement === input)) focusMatch(focused || restoreId);
      }
      try {
        // 输入过程中只查站内。提交时先展示匹配项，联网查询不阻塞点选。
        const local = await request(path + "&scope=local", run.signal).catch(() => null);
        if (run.signal.aborted) return;
        if (local?.items?.length) {
          display(local);
          if (previewOnly || local.items.some(row => row.matchRank === 4)) return;
        } else if (previewOnly) {
          if (!showCatalogueMatches()) {
            show("");
            say("按回车或点搜索，查找更多角色");
          }
          return;
        } else say("正在搜索角色…");
        const data = await request(path, run.signal);
        if (run.signal.aborted) return;
        if (local?.items?.length && (data.localOnly || !data.items?.length)) {
          say("当前展示站内收录的角色");
          return;
        }
        display(data);
      } catch (error) {
        if (run.signal.aborted) return;
        if (query === resultQuery && items.length) say("当前展示站内收录的角色");
        else if (!showCatalogueMatches(true)) {
          show(`<div class="role-recovery">${retryButton("search", "重试搜索")}</div>`);
          say(error.message);
        }
      } finally {
        finishRequest(run);
      }
    }

    function readInput(immediate = false) {
      cancel();
      const raw = input.value.trim();
      query = lookupText(raw);
      selected = 0;
      profile = null;
      show("", !query || (!immediate && query.length < 2));
      onChange?.({ query, id: null });
      if (raw && !query) {
        say("请输入公开角色名，可用中文、日文或原文名");
      } else if (!raw || (!immediate && query.length < 2)) {
        say(raw ? "继续输入角色名，或按回车搜索" : "");
      } else if (immediate) {
        searchNow();
      } else {
        say("");
        timer = setTimeout(() => searchNow(0, true), 180);
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      readInput(true);
    }, listener);
    input.addEventListener("input", (event) => {
      if (!event.isComposing) readInput();
    }, listener);
    input.addEventListener("compositionend", () => readInput(), listener);
    root.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || !root.contains(button)) return;
      if (button.hasAttribute("data-role-back")) {
        cancel();
        const origin = selected;
        profile = null;
        selected = 0;
        onChange?.({ query, id: null });
        if (query && query !== resultQuery) {
          input.focus({ preventScroll: true });
          searchNow(origin);
        } else {
          showList();
          focusMatch(origin);
        }
      } else if (button.dataset.roleRetry === "profile" && selected) {
        open(selected);
      } else if (button.dataset.roleRetry === "search") {
        input.focus({ preventScroll: true });
        searchNow();
      } else if (button.hasAttribute("data-role-add") && profile && pickBirthday(profile)) {
        if (onAddBirthday?.({ ...profile, birthday: pickBirthday(profile) })) {
          button.disabled = true;
          button.textContent = "已在生日簿";
          say(`已添加 ${profile.name} 的生日`, true);
        } else {
          say("暂时无法保存，可以稍后重试");
        }
      } else if (button.hasAttribute("data-role-topic") && profile) {
        const birthday = pickBirthday(profile);
        window.RoamCustomTopics.openPicker("birthday", {
          ...birthday, id: birthday.id || "bgm-" + profile.id, name: profile.name,
          workTitle: birthday.workTitle || profile.subjects?.[0]?.title,
        });
      } else if (identifier(button.dataset.roleId)) {
        open(identifier(button.dataset.roleId));
      }
    }, listener);
    root.addEventListener("birthdayschange", () => {
      const add = $("[data-role-add]", root);
      if (!add || !profile) return;
      add.disabled = Boolean(isBirthdaySaved?.(profile));
      add.textContent = add.disabled ? "已在生日簿" : "添加到生日簿";
    }, listener);
    root.addEventListener("error", (event) => {
      if (event.target instanceof HTMLImageElement && event.target.closest(".role-portrait")) {
        event.target.remove();
      }
    }, { ...listener, capture: true });
    motion.addEventListener("change", () => { if (motion.matches) animation?.cancel(); }, listener);

    input.value = query = lookupText(initialQuery);
    const startId = identifier(initialId);
    if (startId) open(startId, false);
    else if (query) searchNow();
    else toggleDiscovery(true);
    return () => {
      lifecycle.abort();
      cancel();
      animation?.cancel();
      stopDiscovery?.();
    };
  }

  window.RoamCharacterSearch = { mount, mapHref, workKey, portraitTile };
})();
