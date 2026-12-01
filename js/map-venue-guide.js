/* Published venue information also works when the basemap service is unavailable. */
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

  function mount(root, { reason, setup, satellite, retry, openList, openVenue, openDirectory }) {
    root.innerHTML = `<section class="map-venue-guide" aria-labelledby="map-guide-title">
      <div class="map-guide-sheet">
        <header><span class="map-guide-location"></span><h2 id="map-guide-title">${satellite ? "场馆卫星图" : "场馆索引"}</h2></header>
        <div class="map-guide-venues"></div>
        <div class="map-guide-actions">${satellite ? "" : '<button type="button" id="map-offline-list">查看活动列表</button>'}
          <button type="button" data-guide-directory>按场馆浏览</button></div>
        <footer><p role="status">${esc(reason)}</p>${setup
          ? '<a href="#/settings?panel=services">配置地图服务</a>'
          : '<button id="map-retry" type="button">重新连接</button>'}</footer>
      </div></section>`;
    const sheet = root.firstElementChild;
    const venues = sheet.querySelector(".map-guide-venues");
    const location = sheet.querySelector(".map-guide-location");
    const directory = sheet.querySelector("[data-guide-directory]");
    const list = sheet.querySelector("#map-offline-list");
    let records = [], lastMarkup;
    sheet.onclick = (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.id === "map-retry") {
        button.disabled = true;
        button.textContent = "正在连接…";
        retry();
      } else if (button === list) openList();
      else if (button === directory) openDirectory();
      else {
        const record = records.find((item) => item.id === button.dataset.guideVenue);
        if (record) openVenue(record);
      }
    };
    return {
      update(city, rows, isDirectory) {
        location.textContent = city === "all" ? "全国与海外" : city;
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
      },
    };
  }

  window.RoamMapVenueGuide = { mount, addressTools, copyAddress };
})();
