/* Work shortcuts are independent for each page and stored on this browser. */
(() => {
  "use strict";
  const A = window.Roam;
  const { esc } = A;
  const storageKey = "roam.work-pins-v1";
  const scopes = { news: "情报站", map: "活动地图", calendar: "日历" };
  const knownSubjects = { naruto: 3425, hei: 159725, kimetsu: 245665, linkclick: 320224, btth: 153197 };
  const pinPosters = { 153197: "assets/media/featured/153197-a378de26d94c.jpg" };
  const defaults = A.contentWorks.filter((item) => item.id !== "general").map((item) => item.id);
  const validSubject = /^[1-9]\d{0,9}$/;
  const clean = (value) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  const normalized = (value) => clean(value).normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const privateText = /[\u0000-\u001f\u007f]|https?:|@|\d{6,}|[A-Za-z0-9_-]{24,}|住址|家住|身份证|手机号|电话号码|API\s*密钥|访问令牌|\b(?:password|cookie|bearer)\b|\bsk-[a-z0-9-]{8,}|api[_ -]?key|access[_ -]?token|\d+[号弄栋幢室]|\d+\.\d+\s*[,，]\s*\d+\.\d+/i;
  let closeActive;

  function cover(item) {
    const subject = item.subject || knownSubjects[item.id];
    const local = A.featuredPoster(subject) || A.availableImage(pinPosters[subject]);
    if (local) return local;
    try {
      const url = new URL(item.image);
      if (url.protocol === "https:" && !url.username && !url.password &&
          /^(?:[a-z0-9-]+\.)*bgm\.tv$/i.test(url.hostname)) return url.href;
    } catch {}
    return "";
  }

  function poster(item) {
    const image = cover(item);
    const reference = validSubject.test(String(item.subject))
      ? `https://api.bgm.tv/v0/subjects/${item.subject}/image?type=medium` : "";
    if (!image && !reference) return "";
    return `<img src="${esc(image || reference)}" data-pin-poster${image && reference && image !== reference ? ` data-pin-cover-fallback="${esc(reference)}"` : ""} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  }

  function retryPoster(event) {
    const img = event.target;
    if (!img.matches?.("img[data-pin-poster]")) return;
    const fallback = img.dataset.pinCoverFallback;
    if (!fallback) return img.remove();
    delete img.dataset.pinCoverFallback;
    img.src = fallback;
  }

  function record(row) {
    const title = clean(row?.title);
    if (!title || title.length > 100 || !normalized(title) ||
        !/^(?:bgm-[1-9]\d{0,9}|custom-[a-f0-9-]{36})$/.test(row.id)) return null;
    const subject = row.id.startsWith("bgm-") ? Number(row.id.slice(4)) : 0;
    const aliases = Array.isArray(row.aliases) ? row.aliases.map(clean).filter((name) => name && name.length <= 48).slice(0, 6) : [];
    return { id: row.id, title, subject, original: clean(row.original).slice(0, 100), aliases, image: cover({ ...row, subject }) };
  }

  function read() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
    const records = Object.fromEntries((Array.isArray(saved?.records) ? saved.records : [])
      .map(record).filter(Boolean).map((item) => [item.id, item]));
    const pages = Object.fromEntries(Object.keys(scopes).map((scope) => {
      const ids = saved?.pages?.[scope];
      return [scope, Array.isArray(ids)
        ? [...new Set(ids)].filter((id) => typeof id === "string" && (defaults.includes(id) || Object.hasOwn(records, id)))
        : [...defaults]];
    }));
    return { records, pages };
  }

  function find(id, data) {
    const known = A.contentWork(id);
    if (known) return { ...known, subject: knownSubjects[id], image: cover(known) };
    const { records } = data || read();
    return Object.hasOwn(records, id) ? records[id] : undefined;
  }

  function options(scope, selected, catalogueTitle) {
    const data = read();
    const ids = [...new Set([...(data.pages[scope] || []), selected, "general"])];
    return ids.map((id) => {
      const saved = find(id, data);
      if (saved) return saved;
      const title = id && id === selected && catalogueTitle?.(id);
      return title ? { id, title } : null;
    }).filter(Boolean);
  }

  function optionMarkup(scope, selected = "all", catalogueTitle) {
    return '<option value="all">全部作品</option>' + options(scope, selected, catalogueTitle).map((item) =>
      `<option value="${esc(item.id)}"${item.id === selected ? " selected" : ""}>${esc(item.title)}</option>`).join("");
  }

  function matcher(id) {
    if (id === "all") return () => true;
    if (A.contentWork(id)) return (item) => item.work === id;
    const work = find(id);
    const names = [...new Set(workNames(work).map(normalized).filter(Boolean))];
    return (item) => {
      if (item.work === id) return true;
      const fields = [item.title, item.series, item.workTitle, item.subjectTitle,
        ...(Array.isArray(item.keywords) ? item.keywords : [])].map(normalized);
      return names.some((name) => fields.some((field) => field === name ||
        (name.length >= (/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(name) ? 2 : 4) && field.includes(name))) ||
        (name.length >= 3 && normalized(item.excerpt).includes(name)));
    };
  }

  function workNames(item) {
    return item ? [item.title, item.original, ...(item.aliases || [])] : [];
  }

  function catalogRecord(row) {
    const title = clean(row?.title || row?.original);
    if (!title || !validSubject.test(String(row?.id))) return null;
    const base = defaults.find((id) => knownSubjects[id] === Number(row.id) ||
      normalized(A.contentWork(id).title) === normalized(title));
    const item = base ? find(base) : record({ ...row, id: `bgm-${row.id}`, title });
    return item && { ...item, collected: Number.isSafeInteger(row.collected) ? row.collected : 0 };
  }

  function store(scope, item, pinned) {
    const data = read();
    const id = item.id;
    if (!A.contentWork(id)) data.records[id] = item;
    if (typeof pinned === "boolean") {
      const current = data.pages[scope];
      data.pages[scope] = pinned ? [...new Set([...current, id])] : current.filter((value) => value !== id);
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...data, records: Object.values(data.records) }));
      return true;
    } catch { return false; }
  }

  function open(scope, { onChange, onSelect, returnFocus } = {}) {
    if (!Object.hasOwn(scopes, scope)) return () => {};
    closeActive?.();
    const trigger = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "work-pins-dialog";
    dialog.dataset.guideModal = "work-pins-dialog";
    dialog.setAttribute("aria-labelledby", "work-pins-title");
    dialog.innerHTML = `<header><div><p>${scopes[scope]}</p><h2 id="work-pins-title">固定作品</h2></div><div class="page-guide-tools">
      <button class="page-guide-launch" type="button" data-page-guide aria-label="固定作品使用指引" title="使用指引"><span aria-hidden="true">?</span></button>
      <button type="button" class="work-pins-close" aria-label="关闭" data-work-pins-close>×</button></div></header>
      <div class="work-pins-current" aria-label="已固定的作品"></div>
      <form class="work-pins-search" role="search">
        <input type="search" maxlength="48" placeholder="输入作品名" aria-label="作品名" autofocus>
        <button type="submit">查找 ${A.icon("search")}</button>
      </form>
      <p class="work-pins-status" role="status"></p>
      <div class="work-pins-results"></div>`;
    const input = dialog.querySelector("input");
    const current = dialog.querySelector(".work-pins-current");
    const status = dialog.querySelector(".work-pins-status");
    const results = dialog.querySelector(".work-pins-results");
    let request, rows = [];

    function drawCurrent() {
      const data = read();
      current.innerHTML = data.pages[scope].map((id) => {
        const item = find(id, data);
        return `<button type="button" class="work-pins-chip" data-work-unpin="${esc(id)}" aria-label="取消固定${esc(item.title)}"><span>${esc(item.title)}</span><span aria-hidden="true">×</span></button>`;
      }).join("");
      current.hidden = !current.childElementCount;
    }

    function drawResults() {
      const pinned = new Set(read().pages[scope]);
      results.innerHTML = rows.map((item, index) => {
        const exists = pinned.has(item.id);
        return `<div class="work-pins-result">
          ${poster(item)}
          <div class="work-pins-result-title"><strong>${esc(item.title)}</strong>${item.original && item.original !== item.title ? `<small>${esc(item.original)}</small>` : item.id.startsWith("custom-") ? "<small>按名称添加</small>" : ""}</div>
          ${onSelect ? `<button type="button" class="work-pins-once" data-work-select="${index}">本次筛选</button>` : ""}
          <button type="button" class="work-pins-add" data-work-pin="${index}"${exists ? " disabled" : ""}>${exists ? "已固定" : "固定"}</button>
        </div>`;
      }).join("");
    }

    function merge(candidates) {
      const items = new Map();
      for (const item of candidates) {
        const key = item.subject ? `bgm-${item.subject}` : normalized(item.title);
        const previous = items.get(key);
        if (!previous || (item.collected || 0) > (previous.collected || 0)) items.set(key, item);
      }
      return [...items.values()];
    }

    function showName(value, candidates) {
      const name = normalized(value);
      function relevance(item) {
        const titles = workNames(item).map(normalized);
        if (titles.includes(name)) return 0;
        if (titles.some((title) => title.startsWith(name))) return 1;
        if (titles.some((title) => title.includes(name))) return 2;
        return 3;
      }
      rows = merge(candidates).sort((a, b) => relevance(a) - relevance(b) ||
        (b.collected || 0) - (a.collected || 0)).slice(0, 8);
      if (!rows.some((item) => workNames(item).some((title) => normalized(title) === name)))
        rows.push({ id: "custom-" + crypto.randomUUID(), title: value });
      drawResults();
    }

    dialog.querySelector("form").onsubmit = async (event) => {
      event.preventDefault();
      request?.abort();
      results.removeAttribute("aria-busy");
      const value = clean(input.value);
      const term = normalized(value);
      if (!term || value.length > 48 || privateText.test(value.normalize("NFKC"))) {
        status.textContent = "请输入公开的作品名";
        return;
      }
      const data = read();
      const local = [...defaults.map((id) => find(id, data)), ...Object.values(data.records),
        ...(window.RoamCollection?.read() || []).map(catalogRecord).filter(Boolean)]
        .filter((item) => workNames(item).some((title) => normalized(title).includes(term)));
      if (value.length < 2 || location.protocol === "file:") {
        showName(value, local);
        status.textContent = "可以按作品名固定";
        return;
      }
      const currentRequest = new AbortController();
      request = currentRequest;
      rows = merge(local).slice(0, 8);
      drawResults();
      results.setAttribute("aria-busy", "true");
      status.textContent = "正在查找作品…";
      const timer = setTimeout(() => currentRequest.abort(), 10000);
      try {
        const response = await fetch("/api/catalog?" + new URLSearchParams({ mode: "search", q: value }), { signal: currentRequest.signal });
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload.items)) throw new Error();
        if (request !== currentRequest || !dialog.open) return;
        showName(value, [...local, ...payload.items.map(catalogRecord).filter(Boolean)]);
        status.textContent = payload.items.length || local.length ? "" : "可以按输入的名称固定";
      } catch {
        if (request === currentRequest && dialog.open) {
          showName(value, local);
          status.textContent = "暂时无法查找，仍可按名称固定";
        }
      } finally {
        clearTimeout(timer);
        if (request === currentRequest) results.removeAttribute("aria-busy");
      }
    };

    input.addEventListener("input", () => {
      request?.abort();
      request = null;
      results.removeAttribute("aria-busy");
      rows = [];
      results.replaceChildren();
      status.textContent = "";
    });

    dialog.addEventListener("error", retryPoster, true);
    dialog.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.hasAttribute("data-work-pins-close")) return dialog.close();
      const { workUnpin, workPin, workSelect } = button.dataset;
      const item = workUnpin ? find(workUnpin) : rows[Number(workPin ?? workSelect)];
      if (!item) return;
      const once = workSelect !== undefined;
      if (!store(scope, item, once ? undefined : !workUnpin)) {
        status.textContent = "无法保存，请检查浏览器存储";
        return;
      }
      if (once) {
        dialog.close();
        onSelect?.(item);
      } else {
        onChange?.({ id: item.id, pinned: !workUnpin });
        drawCurrent();
        drawResults();
        status.textContent = workUnpin ? `已取消固定${item.title}` : `已固定${item.title}`;
        (current.querySelector(`[data-work-unpin="${item.id}"]`) || input).focus({ preventScroll: true });
      }
    });

    function close() { if (dialog.open) dialog.close(); }
    closeActive = close;
    dialog.addEventListener("close", () => {
      request?.abort();
      window.removeEventListener("hashchange", close);
      dialog.remove();
      if (closeActive === close) closeActive = null;
      (trigger?.isConnected ? trigger : returnFocus?.())?.focus({ preventScroll: true });
    }, { once: true });
    window.addEventListener("hashchange", close);
    document.body.append(dialog);
    drawCurrent();
    dialog.showModal();
    return close;
  }

  function bindFilter(select, scope, initial, onSelect, catalogueTitle) {
    let value = initial, markup, close;
    function set(id = value) {
      value = id;
      const next = optionMarkup(scope, value, catalogueTitle) + '<option value="__manage">固定作品…</option>';
      if (next !== markup) select.innerHTML = markup = next;
      select.value = value;
      if (!select.value) select.value = value = "all";
    }
    function apply(id) {
      set(id);
      onSelect(value);
    }
    function change() {
      if (select.value !== "__manage") return apply(select.value);
      set();
      close = open(scope, {
        onSelect: (item) => apply(item.id),
        onChange: ({ id, pinned }) => {
          if (!pinned && id === value) apply("all");
          else set();
        },
      });
    }
    function storage(event) {
      if (event.key !== storageKey && event.key !== null) return;
      if (value !== "all" && !find(value) && !catalogueTitle?.(value)) apply("all");
      else set();
    }
    set();
    select.addEventListener("change", change);
    window.addEventListener("storage", storage);
    return { set, dispose() {
      close?.();
      select.removeEventListener("change", change);
      window.removeEventListener("storage", storage);
    } };
  }

  window.RoamWorkPins = Object.freeze({ storageKey, find, options, optionMarkup, matcher,
    matches: (id, item) => matcher(id)(item), open, bindFilter, poster, retryPoster });
})();
