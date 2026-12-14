/* 地图按需读取目录及全国概览。选中城市后才补查该城市的票务。 */
(() => {
  "use strict";
  const directoryTtl = 2 * 60 * 60 * 1000;
  let directory = new Map(), provinces = new Map(), directoryPromise, directoryExpiresAt = 0,
    directoryIncomplete = false, directoryRefreshing = false;
  const directoryDelays = [1000, 2000, 4000, 8000, 8000, 8000];
  const pendingStates = new Set(["queued", "refreshing", "pending", "running"]);
  const fold = (value) => String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f\s._'·-]/g, "").toLowerCase();

  function loadDirectory() {
    if (directoryPromise) return directoryPromise;
    if (Date.now() < directoryExpiresAt) return Promise.resolve(directory);
    directoryPromise = fetch("/api/activity-cities?q=", { cache: "no-store", signal: AbortSignal.timeout(8000) })
      .then(async (response) => {
        if (!response.ok) throw new Error("directory unavailable");
        const data = await response.json();
        if (!Array.isArray(data.cities)) throw new Error("invalid directory");
        const next = new Map(), nextProvinces = new Map();
        for (const province of Array.isArray(data.provinces) ? data.provinces : []) {
          if (Number.isSafeInteger(province?.id) && province.id > 0 && typeof province.name === "string" && province.name.trim())
            nextProvinces.set(province.id, { id: province.id, name: province.name.trim() });
        }
        for (const city of data.cities) {
          const name = typeof city?.name === "string" ? city.name.trim() : "";
          if (!Number.isSafeInteger(city?.id) || city.id <= 0 || !name || name.length > 40 || next.has(name)) continue;
          const aliases = Array.isArray(city.aliases) ? city.aliases.filter((item) => typeof item === "string") : [];
          const provinceId = Number.isSafeInteger(city.provinceId) ? city.provinceId : Number.isSafeInteger(city.parent_id) ? city.parent_id : null;
          if (provinceId && !nextProvinces.has(provinceId) && typeof city.provinceName === "string" && city.provinceName.trim())
            nextProvinces.set(provinceId, { id: provinceId, name: city.provinceName.trim() });
          next.set(name, { ...city, name, provinceId, tokens: [name, city.sourceName, city.pinyin, city.short, city.initials, city.firstLetter, city.first_letter, ...aliases].filter((item) => typeof item === "string").map(fold) });
        }
        directory = next;
        provinces = nextProvinces;
        directoryIncomplete = data.directoryReady === false || data.complete === false;
        directoryRefreshing = Boolean(data.refreshing);
        // Keep partial data usable. A queued city must not look busy on the next visit.
        const busy = data.cities.some((city) => city?.queued || city?.refreshing);
        directoryExpiresAt = directoryIncomplete || busy ? 0 : Date.now() + directoryTtl;
        return next;
      }).finally(() => { directoryPromise = null; });
    return directoryPromise;
  }

  function mount(select, { statusHost, onRefresh, initialCity, onRestore } = {}) {
    let alive = true, expanded = false, dirty = false, touched = false,
      loading = true, directoryError = false, activeIndex = -1,
      activeId = null, watchTimer, directoryTimer, directoryAttempts = 0,
      directoryRequest = 0, suppressFocus = false;
    const requests = new Map(), abort = new AbortController();
    const previousHidden = select.hidden;
    const root = document.createElement("div");
    root.className = "map-city-search";
    root.innerHTML = `<div class="map-province-field"><label class="sr-only" for="map-province">省份</label><select id="map-province" disabled><option value="all">全部省份</option></select></div><label class="sr-only" for="map-city-input">城市，可输入名称或首字母</label><div class="map-city-field"><input id="map-city-input" type="text" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="map-city-options" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="搜索城市"><button type="button" class="map-city-toggle" aria-label="选择城市" tabindex="-1">⌄</button></div><div class="map-city-popup" hidden><p class="map-city-help">输入城市名称或首字母，选择后获取近期活动</p><div id="map-city-options" role="listbox" aria-label="城市搜索结果"></div><p class="map-city-result-note" aria-live="polite"></p><button class="map-city-directory-retry" type="button" hidden>重新读取城市目录</button></div>`;
    select.before(root);
    select.hidden = true;
    const input = root.querySelector("input"), provinceSelect = root.querySelector("#map-province"), popup = root.querySelector(".map-city-popup"),
      list = root.querySelector("[role=listbox]"), note = root.querySelector(".map-city-result-note"),
      retryDirectory = root.querySelector(".map-city-directory-retry");
    const status = document.createElement("div");
    status.className = "map-city-fetch-status";
    status.hidden = true;
    status.innerHTML = '<span role="status"></span><button type="button" hidden>重试补充</button>';
    (statusHost || root).append(status);
    const statusText = status.querySelector("span"), retryCity = status.querySelector("button");
    let matches = [];

    function selectedLabel() {
      return select.selectedOptions[0]?.textContent || select.value;
    }
    function syncProvince() {
      provinceSelect.title = provinceSelect.selectedOptions[0]?.textContent || "全部省份";
      input.placeholder = provinceSelect.value === "all" ? "搜索城市" : "搜索该省城市";
    }
    function renderProvinces() {
      const previous = provinceSelect.value;
      provinceSelect.replaceChildren(new Option("全部省份", "all"));
      for (const province of provinces.values()) provinceSelect.add(new Option(province.name, String(province.id)));
      provinceSelect.disabled = !provinces.size;
      if ([...provinceSelect.options].some((option) => option.value === previous))
        provinceSelect.value = previous;
      syncProvince();
    }
    function candidates() {
      const rows = new Map();
      for (const option of select.options) {
        rows.set(option.value, { name: option.textContent, value: option.value,
          tokens: [fold(option.textContent), option.value === "all" ? "全国海外all" : ""] });
      }
      for (const city of directory.values()) rows.set(city.name, { ...city, value: city.name });
      return [...rows.values()].filter((row) => provinceSelect.value === "all" || String(row.provinceId) === provinceSelect.value);
    }
    function highlight(index, scroll = false) {
      activeIndex = matches.length ? (index + matches.length) % matches.length : -1;
      [...list.children].forEach((row, position) => row.setAttribute("aria-selected", String(position === activeIndex)));
      const row = list.children[activeIndex];
      if (row) {
        input.setAttribute("aria-activedescendant", row.id);
        if (scroll) row.scrollIntoView({ block: "nearest" });
      } else input.removeAttribute("aria-activedescendant");
    }
    function renderMatches() {
      const query = dirty ? fold(input.value.trim()) : "";
      const previous = matches[activeIndex]?.value;
      const all = candidates().filter((row) => !query || row.tokens.some((token) => token.includes(query)));
      all.sort((a, b) => {
        const rank = (row) => query ? row.tokens.some((token) => token === query) ? 0 : row.tokens.some((token) => token.startsWith(query)) ? 1 : 2 : row.value === select.value ? 0 : row.value === "all" ? 1 : row.id ? 3 : 2;
        return rank(a) - rank(b);
      });
      matches = provinceSelect.value === "all" ? all.slice(0, 12) : all;
      list.replaceChildren();
      matches.forEach((city, index) => {
        const row = document.createElement("button");
        row.type = "button";
        row.role = "option";
        row.id = `map-city-option-${index}`;
        row.tabIndex = -1;
        const name = document.createElement("span"), hint = document.createElement("small");
        name.textContent = city.name;
        const letters = city.firstLetter || city.first_letter || city.pinyin;
        hint.textContent = city.id ? letters ? `${letters} · 可补充活动` : "可补充近期活动" : city.value === "all" ? "查看全部活动记录" : "已有城市 · 可探索地点";
        row.append(name, hint);
        row.addEventListener("pointerdown", (event) => {
          if (event.pointerType !== "touch") event.preventDefault();
        });
        row.addEventListener("click", () => commit(city));
        list.append(row);
      });
      note.textContent = directoryIncomplete ? loading ? "正在准备完整省市目录，现有城市仍可选择…" : "完整省市目录暂未齐备，可重新读取。" : !all.length ? loading ? "正在读取更多城市…" : directoryError ? "城市目录暂未连上，可重试或选择已有城市。" : provinceSelect.value !== "all" ? "该省暂无匹配城市，可切换省份或调整名称。" : "没有匹配的城市，试试城市名称或首字母。" : all.length > matches.length ? `还有${all.length - matches.length}座城市，可继续输入缩小范围。` : "";
      retryDirectory.hidden = !directoryError;
      list.setAttribute("aria-busy", String(loading));
      const previousIndex = matches.findIndex((city) => city.value === previous);
      highlight(previousIndex < 0 ? 0 : previousIndex);
    }
    function open() {
      expanded = true;
      popup.hidden = false;
      input.setAttribute("aria-expanded", "true");
      renderMatches();
    }
    function close() {
      expanded = false;
      popup.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      input.value = selectedLabel();
      dirty = false;
    }
    function sync(force = false) {
      if (force || !dirty || (!expanded && document.activeElement !== input)) {
        input.value = selectedLabel();
        dirty = false;
      }
      if (expanded) renderMatches();
    }
    function commit(city) {
      touched = true;
      if (![...select.options].some((option) => option.value === city.value)) select.add(new Option(city.name, city.value));
      select.value = city.value;
      close();
      select.dispatchEvent(new Event("change", { bubbles: true }));
      suppressFocus = true;
      input.focus({ preventScroll: true });
      suppressFocus = false;
    }
    function stopWatch() {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
    function renderStatus() {
      const memo = requests.get(activeId);
      status.hidden = !memo && !loading && !directoryError;
      if (!memo) {
        const text = loading ? directoryIncomplete ? "正在准备完整省市目录…" : "正在读取省市目录…" : "省市目录暂未齐备，现有城市仍可选。";
        if (statusText.textContent !== text) statusText.textContent = text;
        retryCity.textContent = "重新读取目录";
        retryCity.hidden = !directoryError;
        return;
      }
      const name = memo.city.name;
      const text = memo.state === "ready" ? `${name} · ${memo.count ? `${memo.count}条近期活动` : "暂无近期票务活动"}` : memo.state === "error" ? `${name} · 补充暂不可用` : memo.state === "background" ? `${name} · 后台补充中，将自动更新` : memo.state === "checking" ? `${name} · 读取活动中…` : `${name} · 正在获取近期活动…`;
      if (statusText.textContent !== text) statusText.textContent = text;
      retryCity.textContent = "重试补充";
      retryCity.hidden = memo.state !== "error";
    }
    function observe(snapshot) {
      if (!alive || !snapshot) return;
      for (const memo of requests.values()) {
        if (memo.postPending) continue;
        const progress = Array.isArray(snapshot.cityRefreshes) ? snapshot.cityRefreshes.find((item) => item.id === memo.city.id) : snapshot.cityRefreshes?.[String(memo.city.id)];
        if (progress) {
          const busy = progress.refreshing || pendingStates.has(progress.status);
          memo.state = busy ? progress.status === "queued" ? "queued" : "refreshing" : progress.lastError || progress.status === "error" ? "error" : "ready";
          memo.count = Number.isFinite(progress.count) ? progress.count : snapshot.items?.filter((item) => item.city === memo.city.name).length || 0;
        } else if (memo.postReady && memo.attempts && !snapshot.error) {
          memo.state = "ready";
          memo.count = snapshot.items?.filter((item) => item.city === memo.city.name).length || 0;
        }
      }
      const active = requests.get(activeId);
      if (active && ["ready", "error"].includes(active.state)) stopWatch();
      renderStatus();
    }
    function arm(memo, delay) {
      stopWatch();
      if (!alive || memo.city.id !== activeId) return;
      watchTimer = setTimeout(async () => {
        watchTimer = null;
        if (!alive || memo.city.id !== activeId) return;
        memo.attempts++;
        try { observe(await onRefresh?.()); } catch {}
        if (!alive || memo.city.id !== activeId || ["ready", "error"].includes(memo.state)) return;
        const delays = [1500, 2500, 4000, 6000, 8000, 8000];
        if (memo.attempts <= delays.length) arm(memo, delays[memo.attempts - 1]);
        else { memo.state = "background"; renderStatus(); }
      }, delay);
    }
    async function activate(city, retry = false) {
      stopWatch();
      activeId = city?.id || null;
      if (!activeId) { renderStatus(); return; }
      let memo = requests.get(activeId);
      if (memo && !retry) {
        renderStatus();
        if (!memo.postPending && (pendingStates.has(memo.state) || memo.state === "checking")) arm(memo, 600);
        return;
      }
      memo = { city, state: "queued", attempts: 0, count: 0, postPending: true, postReady: false };
      requests.set(city.id, memo);
      if (!retry && (city.queued || city.refreshing)) {
        memo.postPending = false;
        memo.state = city.refreshing ? "refreshing" : "queued";
        renderStatus();
        arm(memo, 600);
        return;
      }
      renderStatus();
      try {
        // Only normalized numeric IDs from the directory reach this endpoint.
        const response = await fetch("/api/activity-city", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: city.id }), signal: abort.signal });
        if (!response.ok) throw new Error("city unavailable");
        const result = await response.json();
        if (result.status === "error" || result.error) throw new Error("city unavailable");
        memo.postReady = result.status === "ready" || !(result.queued || result.refreshing || result.alreadyQueued || pendingStates.has(result.status));
        memo.state = memo.postReady ? "checking" : result.refreshing ? "refreshing" : "queued";
      } catch {
        memo.state = "error";
      } finally {
        memo.postPending = false;
      }
      if (!alive || activeId !== city.id) return;
      renderStatus();
      if (memo.state !== "error") arm(memo, 600);
    }
    function changed() {
      touched = true;
      sync(true);
      activate(directory.get(select.value));
    }
    async function readDirectory(reset = true) {
      clearTimeout(directoryTimer);
      directoryTimer = null;
      if (reset) directoryAttempts = 0;
      const request = ++directoryRequest;
      loading = true;
      directoryError = false;
      renderStatus();
      if (expanded) renderMatches();
      try {
        await loadDirectory();
        if (!alive || request !== directoryRequest) return;
        directoryAttempts++;
        loading = directoryIncomplete && directoryRefreshing && directoryAttempts <= directoryDelays.length;
        directoryError = directoryIncomplete && !loading;
        if (loading) directoryTimer = setTimeout(() => readDirectory(false), directoryDelays[directoryAttempts - 1]);
        renderProvinces();
        if (!touched && typeof initialCity === "string" && directory.has(initialCity) && initialCity !== select.value) {
          const city = directory.get(initialCity);
          if (![...select.options].some((option) => option.value === city.name)) select.add(new Option(city.name, city.name));
          select.value = city.name;
          if (onRestore) {
            onRestore(city);
            activate(city);
          } else select.dispatchEvent(new Event("change", { bubbles: true }));
        } else if (!(!touched && initialCity && initialCity !== select.value && directoryIncomplete)) activate(directory.get(select.value));
        sync();
      } catch {
        if (!alive || request !== directoryRequest) return;
        loading = false;
        directoryError = true;
      }
      if (alive) {
        renderStatus();
        if (expanded) renderMatches();
      }
    }
    function outside(event) { if (!root.contains(event.target)) close(); }
    function blur(event) { if (!root.contains(event.relatedTarget)) close(); }
    input.addEventListener("focus", () => { if (!suppressFocus) { open(); input.select(); } });
    input.addEventListener("click", () => { if (!expanded) open(); });
    input.addEventListener("input", () => { dirty = true; touched = true; open(); });
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!expanded) open(); else highlight(activeIndex + (event.key === "ArrowDown" ? 1 : -1), true);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (expanded && matches[activeIndex]) commit(matches[activeIndex]);
      } else if (event.key === "Escape" && expanded) {
        event.preventDefault();
        close();
      }
    });
    root.querySelector(".map-city-toggle").addEventListener("click", () => {
      if (expanded) close(); else { input.focus({ preventScroll: true }); open(); input.select(); }
    });
    provinceSelect.addEventListener("change", () => {
      touched = true;
      dirty = true;
      input.value = "";
      syncProvince();
      open();
    });
    provinceSelect.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close();
    });
    retryDirectory.addEventListener("click", () => {
      input.focus({ preventScroll: true });
      readDirectory();
    });
    retryCity.addEventListener("click", () => {
      const city = requests.get(activeId)?.city;
      if (city) activate(city, true);
      else { input.focus({ preventScroll: true }); readDirectory(); }
    });
    root.addEventListener("focusout", blur);
    document.addEventListener("pointerdown", outside);
    select.addEventListener("change", changed);
    sync(true);
    readDirectory();
    return { open, sync, observe, keepSelection() {
      touched = true;
      sync();
    }, dispose() {
      alive = false;
      stopWatch();
      clearTimeout(directoryTimer);
      directoryRequest++;
      abort.abort();
      document.removeEventListener("pointerdown", outside);
      select.removeEventListener("change", changed);
      root.removeEventListener("focusout", blur);
      root.remove();
      status.remove();
      select.hidden = previousHidden;
    } };
  }
  const knownNames = () => [...directory.keys()];
  window.RoamMapCitySearch = { mount, knownNames, loadNames: () => loadDirectory().then(knownNames) };
})();
