/* The chart and the day buttons share the map's date filter. */
(() => {
  "use strict";
  const { iso, weekStart, validDate, rangeText } = window.RoamCalendarModel;
  const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
  const later = (a, b) => a > b ? a : b;
  const earlier = (a, b) => a < b ? a : b;

  function shift(value, days) {
    const date = new Date(value + "T12:00:00");
    date.setDate(date.getDate() + days);
    return iso(date);
  }

  function rangesFor(records, month) {
    const first = month && validDate(month + "-01") ? month + "-01" : "";
    const last = first && iso(new Date(+month.slice(0, 4), +month.slice(5), 0, 12));
    const ranges = [];
    for (const record of records) {
      if (!validDate(record.start) || !validDate(record.end)) continue;
      const start = first ? later(record.start, first) : record.start;
      const end = last ? earlier(record.end, last) : record.end;
      if (start <= end) ranges.push({ start, end });
    }
    return ranges;
  }

  // Jump over weeks without a single matching activity.
  function nearest(ranges, day, forward) {
    let result = "";
    for (const { start, end } of ranges) {
      if (forward ? end < day : start > day) continue;
      const candidate = forward ? later(start, day) : earlier(end, day);
      result = !result ? candidate : forward ? earlier(candidate, result) : later(candidate, result);
    }
    return result;
  }

  function daysOfWeek(ranges, week) {
    return weekdays.map((name, index) => {
      const date = shift(week, index);
      return { date, name, count: ranges.reduce((n, r) => n + (r.start <= date && date <= r.end), 0) };
    });
  }

  function mount(root, selectDay) {
    const summary = root.querySelector("summary");
    root.insertAdjacentHTML("beforeend", `<div class="map-date-body">
      <div class="map-date-week">
        <strong role="status"></strong>
        <small>每日场数</small>
        <button type="button" data-action="previous" aria-label="上一个有活动的星期">‹</button>
        <button type="button" data-action="next" aria-label="下一个有活动的星期">›</button>
      </div>
      <div class="map-date-strip">
        <div class="map-date-plot" aria-hidden="true"></div>
        <div class="map-date-days" role="group" aria-label="选择活动日期"></div>
      </div>
    </div>`);
    const status = root.querySelector("[role=status]");
    const unit = root.querySelector(".map-date-week small");
    const previous = root.querySelector("[data-action=previous]");
    const next = root.querySelector("[data-action=next]");
    const strip = root.querySelector(".map-date-strip");
    const plot = root.querySelector(".map-date-plot");
    const buttons = root.querySelector(".map-date-days");
    const dayButtons = weekdays.map(() => {
      const button = document.createElement("button");
      button.type = "button";
      button.innerHTML = "<b></b><span></span>";
      button.onclick = (event) => {
        const date = !endDate && button.dataset.date === selected ? "" : button.dataset.date;
        selectDay(date);
        if (date && event.detail && matchMedia("(pointer: coarse) and (max-height: 740px)").matches) {
          root.open = false;
          summary.focus({ preventScroll: true });
        }
      };
      buttons.append(button);
      return button;
    });

    let readRecords, month, scopeKey, selected, endDate, ranges, week, days;
    let chart, library, loading, paintedDays, paintedSelection, dead = false;
    const inSelection = (date) => Boolean(selected && date >= selected && date <= (endDate || selected));
    function draw() {
      if (dead || !root.open || root.hidden || strip.hidden || !days || !plot.clientWidth) return;
      if (!library) {
        if (!loading) {
          loading = window.RoamECharts.load().then((loaded) => {
            library = loaded;
            draw();
          }).catch(() => {}); // The same buttons and proportional bars work offline.
        }
        return;
      }
      if (!chart) chart = library.init(plot, null, { renderer: "canvas" });
      else if (chart.getWidth() !== plot.clientWidth || chart.getHeight() !== plot.clientHeight) chart.resize();
      const selection = selected + "/" + endDate;
      if (paintedDays === days && paintedSelection === selection) return;
      paintedDays = days;
      paintedSelection = selection;
      chart.setOption({
        animation: !window.Roam.motion.matches,
        animationDuration: 180, animationDurationUpdate: 160, animationEasingUpdate: "cubicOut",
        grid: { left: 0, right: 0, top: 1, bottom: 0 },
        xAxis: { type: "category", show: false, data: days.map((day) => day.date) },
        yAxis: { type: "value", show: false, max: Math.max(1, ...days.map((day) => day.count)) },
        series: [{ type: "bar", silent: true, barWidth: "46%", itemStyle: { borderRadius: [3, 3, 0, 0], color: "#527e6f" },
          data: days.map(({ date, count }) => ({ name: date, value: count,
            ...(inSelection(date) ? { itemStyle: { color: "#a44d32" } } : {}) })) }],
      });
      strip.classList.add("has-chart");
    }
    const sizeObserver = new ResizeObserver(draw);
    sizeObserver.observe(plot);

    function render() {
      if (dead || !root.open || root.hidden || !readRecords) return;
      ranges ??= rangesFor(readRecords(), month);
      strip.hidden = unit.hidden = previous.hidden = next.hidden = !ranges.length;
      if (!ranges.length) {
        status.textContent = "当前条件下没有已知活动日期";
        return;
      }
      const today = window.Roam.today();
      if (!week) week = weekStart(selected || nearest(ranges, today, true) || nearest(ranges, today, false));
      days = daysOfWeek(ranges, week);
      previous.dataset.jump = nearest(ranges, shift(week, -1), false);
      next.dataset.jump = nearest(ranges, shift(week, 7), true);
      previous.disabled = !previous.dataset.jump;
      next.disabled = !next.dataset.jump;
      status.textContent = rangeText(week, days[6].date);
      const maximum = Math.max(1, ...days.map((day) => day.count));
      days.forEach(({ name, date, count }, index) => {
        const button = dayButtons[index];
        const picked = inSelection(date);
        button.dataset.date = date;
        button.disabled = !count && !picked;
        button.setAttribute("aria-pressed", String(picked));
        const detail = picked ? (endDate ? "，在所选日期内" : "，再次选择可清除") : "";
        button.setAttribute("aria-label", `${date} 星期${name}，${count}场活动${detail}`);
        button.style.setProperty("--bar-ratio", count / maximum);
        button.firstElementChild.textContent = count;
        button.lastElementChild.textContent = date === today ? "今天" : `${+date.slice(-2)}日`;
      });
      draw();
    }
    for (const button of [previous, next]) button.onclick = () => {
      week = weekStart(button.dataset.jump);
      render();
      if (button.disabled) (button === next ? previous : next).focus();
    };
    root.ontoggle = () => { if (root.open) render(); else if (!library) loading = null; };
    return {
      update(read, state, key) {
        readRecords = read;
        ranges = null;
        if (scopeKey !== key || (state.date && state.date !== selected &&
            (state.date < week || !week || state.date > shift(week, 6)))) week = "";
        scopeKey = key;
        month = state.month;
        selected = state.date;
        endDate = state.endDate;
        summary.querySelector("small").textContent = selected ? rangeText(selected, endDate || selected) : "";
        render();
      },
      visible(show) {
        root.hidden = !show;
        if (!show) root.open = false;
      },
      dispose() { dead = true; sizeObserver.disconnect(); chart?.dispose(); },
    };
  }
  window.RoamMapDateExplorer = { mount, rangesFor, nearest, daysOfWeek };
})();
