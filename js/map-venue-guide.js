/* Published venue information stays usable while the basemap is connecting or unavailable. */
(() => {
  "use strict";
  const { esc, icon } = window.Roam;

  function publicVenue(record) {
    return record && !record.local && record.city && record.venue && record.venue !== record.city &&
      /^https:\/\//.test(record.source || "");
  }

  function addressTools(record) {
    if (!publicVenue(record)) return "";
    const knownAddress = record.address && !/^(?:地址待|详细地址见)/u.test(record.address);
    const label = knownAddress ? "复制地址" : "复制场馆名";
    const lookup = (!record.country || record.country === "中国") && (!record.place || record.directory);
    const href = "https://map.baidu.com/search/" + encodeURIComponent(record.city + " " + record.venue);
    return `<div class="map-venue-shortcuts">${lookup
      ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">百度地图打开 ${icon("external")}</a>` : ""}
      <button type="button" data-venue-copy>${label}</button></div>`;
  }

  async function copyAddress(record, button) {
    if (!publicVenue(record)) return;
    const text = [...new Set([record.city, record.venue, record.address].filter((part) =>
      part && !/^(?:地址待|详细地址见)/u.test(part)))].join(" · ");
    try {
      await navigator.clipboard.writeText(text);
      window.Roam.toast("已复制场馆信息");
    } catch {
      if (!button.isConnected) return;
      let field = button.parentElement.querySelector("textarea");
      if (!field) {
        field = document.createElement("textarea");
        field.readOnly = true;
        field.setAttribute("aria-label", "选中后复制场馆信息");
        button.parentElement.append(field);
      }
      field.value = text;
      field.focus();
      field.select();
      window.Roam.toast("已选中，可直接复制");
    }
  }

  function mount(root, { satellite, retry, openList, openVenue, openDirectory }) {
    root.innerHTML = `<section class="map-venue-guide" data-guide-view="${satellite ? "satellite" : "venues"}" aria-label="地点与行程">
      <div class="map-guide-sheet">
        <div class="map-guide-trip" data-plan="draft"></div>
        <div class="map-guide-trip" data-plan="saved"></div>
        <header><span class="map-guide-location"></span><h2 id="map-guide-title">${satellite ? "场馆卫星图" : "场馆索引"}</h2></header>
        <div class="map-guide-venues"></div>
        <p class="map-guide-empty" hidden>当前没有可核对的场馆。</p>
        <div class="map-guide-actions">${satellite ? "" : '<button type="button" id="map-offline-list">查看活动列表</button>'}
          <button type="button" data-guide-directory>按场馆浏览</button></div>
        <footer><p id="map-basemap-status" role="status"></p>
          <a href="#/settings?panel=services" hidden>配置地图服务</a>
          <button id="map-retry" type="button" hidden>重新连接</button>
        </footer>
      </div></section>`;
    const sheet = root.firstElementChild;
    const status = sheet.querySelector("[role=status]");
    const settings = sheet.querySelector("footer a");
    const retryButton = sheet.querySelector("#map-retry");
    const venues = sheet.querySelector(".map-guide-venues");
    const empty = sheet.querySelector(".map-guide-empty");
    const location = sheet.querySelector(".map-guide-location");
    const directory = sheet.querySelector("[data-guide-directory]");
    const list = sheet.querySelector("#map-offline-list");
    let records = [], lastMarkup;
    sheet.onclick = (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button === retryButton) retry();
      else if (button === list) openList();
      else if (button === directory) openDirectory();
      else {
        const record = records.find((item) => item.id === button.dataset.guideVenue);
        if (record) openVenue(record);
      }
    };
    return {
      showDays(draft, saved = false) {
        const trip = sheet.querySelector(saved ? '[data-plan="saved"]' : '[data-plan="draft"]');
        trip.replaceChildren();
        trip.onclick = null;
        if (!draft || satellite) return;
        const { city, days, select } = draft;
        const tag = select ? "button" : "div";
        trip.innerHTML = `<header><span class="map-guide-location">${esc(city)} · ${days.length} 天</span>
          <h2>${days.length === 1 ? "当天安排" : "行程一览"}</h2></header>
          ${days.map(({ date, label, names, warning, ending }, i) => `
            <${tag} class="map-guide-day" ${select ? `type="button" data-preview-day="${i}" aria-label="查看${esc(label)}安排"` : ""}>
              <span><time datetime="${esc(date)}">${esc(label)}</time>
                <small>${warning ? "请核对时间" : esc(ending) || names.length + " 站"}</small></span>
              <span class="map-guide-stops">${names.map(name => `<strong>${esc(name)}</strong>`).join("")}</span>
              ${select ? icon("right") : ""}
            </${tag}>`).join("")}`;
        if (select) trip.onclick = event => {
          const button = event.target.closest("[data-preview-day]");
          if (button) select(Number(button.dataset.previewDay));
        };
        sheet.scrollTop = 0;
      },
      setStatus(message, { pending = false, setup = false } = {}) {
        status.textContent = message;
        settings.hidden = !setup;
        retryButton.hidden = !message || pending || setup;
      },
      update(city, rows, isDirectory, statistics = false) {
        const area = city === "all" ? "全国与海外" : city;
        location.textContent = statistics ? "活动地图 · " + area : area;
        directory.hidden = satellite || isDirectory;
        if (list) list.textContent = isDirectory ? "查看场馆列表" : "查看活动列表";
        const names = new Set();
        records = [];
        if (!satellite) for (const record of rows) {
          if (!publicVenue(record)) continue;
          const key = [record.city, record.venue].join("|").normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
          if (names.has(key)) continue;
          names.add(key);
          records.push(record);
          if (records.length === 3) break;
        }
        const markup = records.map((record) => `<button type="button" data-guide-venue="${esc(record.id)}">
          <span><strong>${esc(record.venue)}</strong><small>${esc(record.place ? record.address || record.city :
            (window.RoamCalendarModel.eventChange(record) || window.Roam.status(record)) + " · " + record.title)}</small></span>
          ${icon("right")}</button>`).join("");
        if (markup !== lastMarkup) {
          const focusId = venues.contains(document.activeElement) ? document.activeElement.dataset.guideVenue : "";
          venues.innerHTML = markup;
          lastMarkup = markup;
          if (focusId) venues.querySelector(`[data-guide-venue="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
        }
        venues.hidden = !records.length;
        empty.hidden = satellite || records.length > 0;
      },
    };
  }

  window.RoamMapVenueGuide = { mount, addressTools, copyAddress };
})();
