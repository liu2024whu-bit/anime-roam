/* ECharts rendering shared by the activity and announcement desks. */
(() => {
  "use strict";
  const instances = new WeakMap();

  function barValues(rows, selectedWeek) {
    return rows.map(({ key, count }) => selectedWeek && key === selectedWeek ? {
      value: count, itemStyle: { color: "#a8422d" },
      label: { show: true, position: "top", color: "#873725" },
    } : count);
  }

  function options(rows, horizontal, selectedKey, fontFamily, metric) {
    const labels = {
      type: "category",
      data: rows.map(({ label }) => label),
      inverse: horizontal,
      axisLine: { lineStyle: { color: "#cfd7d1" } },
      axisTick: { show: false },
      axisLabel: {
        color: "#565d59",
        interval: horizontal ? 0 : "auto",
        hideOverlap: !horizontal,
        overflow: "truncate",
        width: horizontal ? 92 : 36,
      },
    };
    const values = {
      type: "value",
      minInterval: 1,
      axisLabel: { color: "#565d59" },
      splitLine: { lineStyle: { color: "#eeece6" } },
    };
    return {
      animation: !matchMedia("(prefers-reduced-motion: reduce)").matches,
      animationDuration: 350,
      animationDurationUpdate: 210,
      animationEasing: "cubicOut",
      textStyle: { fontFamily },
      grid: { left: horizontal ? 102 : 32, right: horizontal ? 34 : 12, top: 24, bottom: 30 },
      tooltip: { trigger: "axis", confine: true, renderMode: "richText", axisPointer: { type: "shadow" }, valueFormatter: (count) => count + metric.unit },
      xAxis: horizontal ? values : labels,
      yAxis: horizontal ? labels : values,
      series: [{
        type: "bar",
        name: metric.name,
        data: barValues(rows, horizontal ? "" : selectedKey),
        barMaxWidth: horizontal ? 15 : 34,
        cursor: horizontal ? "default" : "pointer",
        itemStyle: { color: horizontal ? "#58736a" : "#456970", borderRadius: horizontal ? [0, 3, 3, 0] : [4, 4, 0, 0] },
        emphasis: { itemStyle: { color: horizontal ? "#35584d" : "#813727" } },
        label: { show: horizontal, position: "right", color: "#324842" },
      }],
    };
  }

  const notices = { name: "公告", unit: " 条", trend: "每周公告发布量", topics: "公告关键词排行" };
  const events = { name: "举办活动", unit: " 场", trend: "各月举办活动数" };
  function render(root, trend, topics, selectKey, selectedKey = "", metric = notices) {
    instances.get(root)?.();
    delete root.dataset.chartEngine;
    if (!trend.length && !topics.length) {
      instances.delete(root);
      return;
    }
    let active = true;
    let trendChart;
    const fontFamily = getComputedStyle(root).fontFamily;
    const cleanups = [];
    instances.set(root, () => {
      active = false;
      for (const clean of cleanups) clean();
    });
    window.RoamECharts.load().then((library) => {
      if (!active || !root.isConnected) return;
      for (const [key, rows, horizontal] of [["trend", trend, false], ["topics", topics, true]]) {
        if (!rows.length) continue;
        const mount = root.querySelector('[data-echart="' + key + '"]');
        mount.setAttribute("aria-label", (horizontal ? metric.topics : metric.trend)
          + "，" + rows.map(({ label, count }) => label + " " + count + metric.unit).join("，"));
        const fallback = mount.nextElementSibling;
        let chart, width = 0, height = 0;
        const resize = new ResizeObserver(() => {
          if (!active || !mount.parentElement.clientWidth) return;
          mount.hidden = false;
          const nextWidth = mount.clientWidth, nextHeight = mount.clientHeight;
          if (!nextWidth || !nextHeight || (width === nextWidth && height === nextHeight)) return;
          width = nextWidth;
          height = nextHeight;
          try {
            if (chart) {
              chart.resize();
              return;
            }
            chart = library.init(mount);
            chart.setOption(options(rows, horizontal, selectedKey, fontFamily, metric));
            if (!horizontal) {
              trendChart = chart;
              chart.on("click", ({ dataIndex }) => {
                const row = rows[dataIndex];
                if (row?.count) selectKey(row.key);
              });
            }
            fallback.hidden = true;
            root.dataset.chartEngine = "echarts";
          } catch {
            resize.disconnect();
            chart?.dispose();
            if (trendChart === chart) trendChart = null;
            chart = null;
            mount.hidden = true;
            fallback.hidden = false;
          }
        });
        resize.observe(mount.parentElement);
        cleanups.push(() => {
          resize.disconnect();
          chart?.dispose();
        });
      }
    }).catch(() => {});
    return (key) => {
      selectedKey = key;
      trendChart?.setOption({ series: [{ data: barValues(trend, selectedKey) }] });
    };
  }

  window.RoamAnnouncementCharts = {
    render,
    renderEventMonths(root, trend, selectMonth, month) {
      return render(root, trend, [], selectMonth, month, events);
    },
  };
})();
