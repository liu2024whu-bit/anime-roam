/* Common controls for the activity catalogue and the tour atlas. */
(() => {
  "use strict";
  const { esc, icon } = window.Roam;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const modes = ["static", "dynamic", "flow"];
  const options = items => items.map(([value, label]) =>
    `<option value="${esc(String(value))}">${esc(label)}</option>`).join("");

  function choose(select, items, value) {
    const html = options(items);
    if (select.dataset.choices !== html) {
      select.innerHTML = html;
      select.dataset.choices = html;
    }
    if (value !== undefined) select.value = value;
  }

  const month = label => label ? label.slice(0, 4) + "年" + Number(label.slice(5)) + "月" : "全部月份";
  function setExampleMonths(slider, periods, hasPoints) {
    const current = Number(slider.value);
    let start = -1, length = 0, run = 0;
    for (let index = periods.length - 1; index >= 0; index--) {
      run = hasPoints(periods[index], index) ? Math.min(3, run + 1) : 0;
      if (run && (run > length || (run === length && Math.abs(index - current) <= Math.abs(start - current)))) {
        start = index;
        length = run;
      }
    }
    slider.dataset.guideMonth = length ? String(start) : "";
    slider.dataset.guideEndMonth = length ? String(start + length - 1) : "";
  }
  const tabs = labels => `<nav class="mobility-tabs" aria-label="统计方式">${modes.map(mode =>
    `<button type="button" data-mode="${mode}" aria-pressed="false">${esc(labels[mode])}</button>`).join("")}</nav>`;

  function setMode(host, mode) {
    host.dataset.mode = mode;
    for (const button of host.querySelectorAll("[data-mode]"))
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }

  function search({ id, label, scope = label, placeholder = label, filters, extra = "" }) {
    return `<form class="mobility-search" role="search" aria-label="${esc(label)}">
      <div class="mobility-search-row">
        <div class="mobility-search-field">
          <span class="mobility-search-scope" aria-hidden="true">${esc(scope)}</span>
          <label class="sr-only" for="${id}">${esc(label)}</label>
          <input id="${id}" type="search" name="q" autocomplete="off" maxlength="80" placeholder="${esc(placeholder)}">
          <button type="submit" class="mobility-search-submit" aria-label="搜索"><span>搜索</span>${icon("search")}</button>
        </div>
        <button type="button" class="mobility-link mobility-range-button" data-range aria-expanded="false" aria-controls="${filters}">筛选</button>
      </div>${extra}
    </form>`;
  }

  function timeline(id) {
    return `<div class="mobility-time" data-time hidden>
      <button type="button" data-play aria-pressed="false">
        <i class="mobility-play-mark" aria-hidden="true"></i><span data-play-label>播放</span>
      </button>
      <div class="mobility-slider">
        <label class="sr-only" for="${id}" data-time-label>月份</label>
        <span class="mobility-track" aria-hidden="true"><i data-progress></i></span>
        <input id="${id}" data-slider type="range" min="0" step="1">
      </div>
      <span class="mobility-period"><strong data-period></strong></span>
    </div>`;
  }

  function figure(timelineId, { summary = "", footer = "" } = {}) {
    return `<section class="mobility-figure">
      <header class="mobility-figure-head">
        <div><h3 data-heading></h3><p data-note></p></div>
        <p class="mobility-total"><b data-total></b><span data-unit></span></p>
      </header>
      ${summary}
      ${timeline(timelineId)}
      <div data-chart-section>
        <div class="mobility-chart-caption" data-chart-caption>
          <h4 data-chart-title></h4><span data-chart-unit hidden></span>
        </div>
        <div class="mobility-chart-frame"><div class="mobility-chart" data-chart role="img"></div></div>
        <p class="mobility-source" data-chart-error hidden>图表暂时无法读取，仍可查看明细。</p>
      </div>
      <p class="mobility-empty" data-empty hidden></p>
      ${footer}
    </section>`;
  }

  function timelineMotion(timeline) {
    const slider = timeline.querySelector("[data-slider]");
    const period = timeline.querySelector("[data-period]");
    const track = timeline.querySelector("[data-progress]");
    let railAnimation, activeFrame;
    function stop() {
      railAnimation?.cancel();
      railAnimation = null;
      activeFrame = null;
    }
    return {
      showMonth(value = "") {
        const previous = period.dataset.month;
        const label = month(value);
        if (value !== previous) {
          period.dataset.month = value;
          period.textContent = label;
          slider.setAttribute("aria-valuetext", label);
          if (previous !== undefined && !timeline.hidden && !document.hidden)
            window.RoamPageMotion.text(period, { direction: value < previous ? -1 : 1, flip: true });
        }
        return label;
      },
      draw(duration = 0) {
        const selected = Number(slider.value), last = Math.max(1, Number(slider.max));
        const scale = index => `scaleX(${index / last})`;
        const frame = duration && selected < last && !reduced.matches && !document.hidden && track.animate
          ? `${selected}/${last}/${duration}` : null;
        if (frame && activeFrame === frame) return;
        stop();
        track.style.transform = scale(selected);
        if (frame) {
          activeFrame = frame;
          railAnimation = track.animate([{ transform: scale(selected) }, { transform: scale(selected + 1) }],
            { duration, fill: "forwards" });
        }
      },
      stop,
    };
  }

  function chartMotion(host) {
    let entrance;
    return {
      show(direction) {
        if (!direction || reduced.matches || document.hidden) return;
        entrance = window.RoamPageMotion.reveal(host, { scope: "section", direction, distance: 11, duration: 305 });
      },
      stop() { entrance?.cancel(); entrance = null; },
    };
  }

  const modeDirection = (previous, next) => previous ? Math.sign(modes.indexOf(next) - modes.indexOf(previous)) : 0;

  function chartPalette() {
    const style = getComputedStyle(document.documentElement);
    const color = (name) => style.getPropertyValue(name).trim();
    const series = color("--chart-series");
    if (!series) return null;
    return { series, dark: color("--workbench-ink"),
      highlight: color("--red"), paper: color("--white"), text: color("--ink-2"), grid: color("--line"),
      month: color("--atlas-month-mark"), arrival: color("--atlas-arrival-mark"), rank: color("--atlas-rank-mark") };
  }

  window.RoamMobilityUI = { options, choose, month, setExampleMonths, tabs, setMode, search, figure, timelineMotion, chartMotion, modeDirection, chartPalette };
})();
