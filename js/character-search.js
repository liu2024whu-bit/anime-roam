/* Public character lookup shared by the catalogue and birthday calendar. */
(() => {
  "use strict";
  const { $, esc, icon, contentWorks } = window.Roam;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let mountCount = 0;

  function identifier(value) {
    const text = String(value ?? "");
    return /^[1-9]\d{0,8}$/.test(text) ? Number(text) : 0;
  }

  function lookupText(value) {
    const text = String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
    return text.length <= 48 && /^[\p{L}\p{N} .・·'’-]+$/u.test(text) &&
      /\p{L}/u.test(text) && window.RoamMapState.safeQuery(text) ? text : "";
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

  function portrait(item, local, eager = false) {
    const image = /^assets\/media\/[a-z0-9._-]+\.(?:png|jpe?g|webp)$/i.test(local || "")
      ? local
      : publicURL(item.image, ["lain.bgm.tv"]);
    return `<span class="role-portrait"><span aria-hidden="true">${esc(item.name.slice(0, 2))}</span>${image ? `<img src="${esc(image)}" alt="" loading="${eager ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer">` : ""}</span>`;
  }

  async function request(path, signal) {
    const response = await fetch(path, { signal }).catch(() => {
      throw new Error("暂时连不上角色资料，可以重试");
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.error) {
      throw new Error(typeof payload.error === "string" ? payload.error : "暂时无法读取角色资料，请重试");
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
      <input id="${fieldId}" type="search" placeholder="输入角色名或原名" maxlength="48" autocomplete="off">
      <button type="submit">${icon("search")} 搜索</button>
    </form>
    ${discovery ? `<a class="role-image-search" href="insights/#characters">用截图找角色 ${icon("right")}</a>` : ""}
    </div>
    <p class="role-search-status" role="status"></p>
    <div class="role-search-result"></div>
    ${discovery ? '<div class="role-discovery-host"></div>' : ""}`;
    const form = $("form", root), input = $("input", form);
    const feedback = $(".role-search-status", root), results = $(".role-search-result", root);
    const suggestions = $(".role-discovery-host", root);
    const stopDiscovery = discovery?.mount(suggestions);
    const details = new Map();
    let timer, inFlight, animation, items = [], selected = 0, query = "", profile;
    let resultQuery = "", resultStale = false;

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

    function show(markup) {
      animation?.cancel();
      results.innerHTML = markup;
      if (suggestions) suggestions.hidden = Boolean(markup);
      if (markup && !motion.matches) {
        animation = results.animate(
          [{ opacity: .65, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }],
          { duration: 180, easing: "cubic-bezier(.2,.7,.35,1)" },
        );
      }
    }

    function showList() {
      if (!items.length) {
        show("");
        say(query ? "没找到这位角色，试试全名或原名" : "");
        return;
      }
      show(`<div class="role-matches">${items.map((row) => `<button type="button" class="role-match" data-role-id="${row.id}">
        ${portrait(row, resolvePortrait?.(row))}<span><strong>${esc(row.name)}</strong>${row.original && row.original !== row.name ? `<span>${esc(row.original)}</span>` : ""}</span>${icon("right")}
      </button>`).join("")}</div>`);
      say(resultStale ? "当前显示上次读到的角色资料" : `找到 ${items.length} 个角色`, !resultStale);
    }

    function pickBirthday(item) {
      const birthday = resolveBirthday?.(item) ?? item.birthday;
      if (!Number.isInteger(birthday?.month) || !Number.isInteger(birthday?.day)) return null;
      const date = new Date(Date.UTC(2000, birthday.month - 1, birthday.day));
      return date.getUTCMonth() === birthday.month - 1 && date.getUTCDate() === birthday.day
        ? birthday : null;
    }

    function showProfile(item, stale, moveFocus) {
      const birthday = pickBirthday(item);
      const day = birthday ? `${birthday.month} 月 ${birthday.day} 日` : "";
      const source = publicURL(birthday?.source, [
        "bgm.tv", "bangumi.tv", "chii.in", "naruto-official.com", "kimetsu.com",
        "www.ufotable.com", "luoxiaohei-movie.com",
      ]);
      const origin = "https://bgm.tv/character/" + item.id;
      const subjects = Array.isArray(item.subjects) ? item.subjects.filter((row) => identifier(row.id)) : [];
      const primary = subjects.find(workKey) ||
        subjects.find((row) => row.title && subjects.some(
          (edition) => edition.id !== row.id && edition.title !== row.title && edition.title?.startsWith(row.title),
        )) ||
        subjects[0];
      if (discovery && moveFocus) window.RoamRecommendations.recordCharacter(item, primary, subjects);
      const map = primary ? mapHref(primary) : "";
      const saved = onAddBirthday && isBirthdaySaved?.(item);
      const dateAction = birthday && source
        ? onAddBirthday
          ? `<button type="button" class="role-add" data-role-add ${saved ? "disabled" : ""}>${saved ? "已在生日簿" : "添加到生日簿"}</button>`
          : `<a class="role-add" href="#/calendar?panel=birthdays&character=${item.id}">在生日簿添加 ${icon("right")}</a>`
        : "";
      const mapAction = map
        ? `<a class="role-map" href="${esc(map)}" title="查《${esc(primary.title)}》活动">${icon("map")} 地图查活动</a>`
        : "";
      const topicAction = birthday && window.RoamCustomTopics ? '<button class="role-map" type="button" data-role-topic>加入专题</button>' : "";
      const discoverRoute = location.hash.slice(1);
      const from = discoverRoute.startsWith("/discover?") && window.Roam.routeParams().get("mode") === "characters"
        ? "?" + new URLSearchParams({ from: discoverRoute })
        : "";
      show(`<article class="role-profile">
        <button type="button" class="role-back" data-role-back>${icon("left")} ${query ? "返回搜索结果" : "返回搜索"}</button>
        <header class="role-profile-head">
          ${portrait(item, resolvePortrait?.(item), true)}
          <div><h3 tabindex="-1">${esc(item.name)}</h3>
            ${item.original && item.original !== item.name ? `<p>${esc(item.original)}</p>` : ""}
            <p class="role-birthday">${day ? `<strong>${day}</strong>${source ? ` <a href="${esc(source)}" target="_blank" rel="noopener noreferrer" aria-label="查看生日出处">${esc(birthday.sourceName || "生日出处")} ${icon("external")}</a>` : ""}` : "还没找到这位角色的生日资料"}</p>
            ${dateAction || mapAction || topicAction ? `<div class="role-profile-actions">${dateAction}${topicAction}${mapAction}</div>` : ""}
          </div>
        </header>
        ${item.summary ? `<details class="role-summary" ${onAddBirthday || item.summary.length > 160 ? "" : "open"}><summary>角色介绍</summary><p>${esc(item.summary)}</p></details>` : ""}
        ${subjects.length ? `<details class="role-related" ${onAddBirthday ? "" : "open"}><summary>登场动画</summary><ul>${subjects.slice(0, 4).map((row) => `<li><a href="#/subject/${row.id}${esc(from)}">${esc(row.title)} ${icon("right")}</a></li>`).join("")}</ul></details>` : ""}
        ${source === origin ? "" : `<a class="role-origin" href="${origin}" target="_blank" rel="noopener noreferrer">Bangumi 角色资料 ${icon("external")}</a>`}
      </article>`);
      say(stale ? "当前显示上次读到的角色资料" : "已打开 " + item.name, !stale);
      if (moveFocus) $(".role-profile h3", root)?.focus({ preventScroll: true });
    }

    async function open(id, moveFocus = true) {
      cancel();
      selected = id;
      onChange?.({ query, id });
      const cached = details.get(id);
      if (cached) {
        profile = cached.item;
        showProfile(profile, cached.stale, moveFocus);
        return;
      }
      profile = null;
      show("");
      say("正在找这位角色的资料…");
      const run = beginRequest();
      try {
        const data = await request("/api/character/" + id, run.signal);
        if (run.signal.aborted) return;
        if (identifier(data.item?.id) !== id || !data.item?.name) throw new Error("暂未读到这位角色");
        details.set(id, data);
        profile = data.item;
        showProfile(profile, data.stale, moveFocus);
      } catch (error) {
        if (!run.signal.aborted) {
          show('<button type="button" class="role-back" data-role-back>返回搜索</button>');
          say(error.message);
        }
      } finally {
        finishRequest(run);
      }
    }

    async function searchNow() {
      cancel();
      if (!query) return;
      say("正在搜索角色…");
      const run = beginRequest();
      try {
        const data = await request("/api/characters?" + new URLSearchParams({ q: query }), run.signal);
        if (run.signal.aborted) return;
        items = Array.isArray(data.items) ? data.items.filter((row) => row?.name && identifier(row.id)) : [];
        resultQuery = query;
        resultStale = Boolean(data.stale);
        showList();
      } catch (error) {
        if (!run.signal.aborted) say(error.message);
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
      show("");
      onChange?.({ query, id: null });
      if (raw && !query) {
        say("请输入公开角色名，可用中文、日文或原文名");
      } else if (!raw || (!immediate && query.length < 2)) {
        say(raw ? "继续输入角色名，或按回车搜索" : "");
      } else if (immediate) {
        searchNow();
      } else {
        say("");
        timer = setTimeout(searchNow, 420);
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
        if (query && query !== resultQuery) searchNow();
        else showList();
        ($(`[data-role-id="${origin}"]`, root) || input).focus({ preventScroll: true });
      } else if (button.hasAttribute("data-role-add") && profile && pickBirthday(profile)) {
        if (onAddBirthday?.({ ...profile, birthday: pickBirthday(profile) })) {
          button.disabled = true;
          button.textContent = "已在生日簿";
          say(`已添加 ${profile.name} 的生日`, true);
        } else {
          say("暂时无法保存，可以稍后重试");
        }
      } else if (button.hasAttribute("data-role-topic") && profile) {
        window.RoamCustomTopics.openPicker("birthday", {
          ...pickBirthday(profile), id: "bgm-" + profile.id, name: profile.name,
          workTitle: profile.subjects?.[0]?.title,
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
    return () => {
      lifecycle.abort();
      cancel();
      animation?.cancel();
      stopDiscovery?.();
    };
  }

  window.RoamCharacterSearch = { mount, mapHref, workKey };
})();
