/* ECharts for the announcement desk. The same instances update when the filter changes. */
(() => {
  "use strict";
  const instances = new WeakMap();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const gradient = (start, end) => ({
    type: "linear", x: 0, y: 0, x2: 0, y2: 1,
    colorStops: [{ offset: 0, color: start }, { offset: 1, color: end }],
  });
  const total = count => count + " 条";
  function base(fontFamily) {
    return {
      animation: !motion.matches && !document.hidden,
      animationDuration: 370, animationDurationUpdate: 240,
      animationEasing: "cubicOut", animationEasingUpdate: "cubicOut",
      textStyle: { fontFamily, color: "#253d33" },
      tooltip: { confine: true, renderMode: "richText", backgroundColor: "#fffaf0",
        borderColor: "#d4c6aa", textStyle: { color: "#27382f", fontFamily } },
    };
  }

  function trendOption(rows, selected, font) {
    const peak = Math.max(...rows.map(row => row.count));
    const marked = rows.some(row => row.key === selected) ? selected
      : rows.find(row => row.count === peak && peak > 0)?.key;
    const highlight = "#ffe4ae";
    const data = rows.map(({ key, count, partial }) => ({
      id: key, value: count, symbolSize: key === marked || partial ? 11 : 6,
      itemStyle: { color: partial ? "#233b33" : key === marked ? highlight : "#efc98b",
        borderColor: partial ? highlight : "#243c35", borderWidth: partial ? 2.5 : 1.5 },
      label: { show: key === marked, position: "top", distance: 6, color: "#fff3d9",
        fontSize: 13, fontWeight: 700, formatter: p => total(p.value) },
    }));
    const option = base(font);
    return {
      ...option, grid: { left: 36, right: 20, top: 34, bottom: 32 },
      tooltip: { ...option.tooltip, trigger: "axis", valueFormatter: total,
        axisPointer: { type: "line", lineStyle: { color: "#d5c29b", type: "dashed" } } },
      xAxis: { type: "category", data: rows.map(row => row.label), axisTick: { show: false },
        axisLabel: { color: "#d7e4da", hideOverlap: true }, axisLine: { lineStyle: { color: "#789288" } } },
      yAxis: { type: "value", minInterval: 1, min: 0, splitNumber: 4, axisLabel: { color: "#c4d6ca" },
        splitLine: { lineStyle: { color: "rgba(220,236,224,.18)", type: "dashed" } } },
      series: [{ id: "published-per-week", name: "公告", type: "line", data, symbol: "circle", showAllSymbol: true,
        lineStyle: { color: "#efc98b", width: 2.5 },
        areaStyle: { color: gradient("rgba(239,201,139,.33)", "rgba(239,201,139,.01)") } }],
    };
  }

  function rankingOption(rows, font) {
    const option = base(font);
    return {
      ...option, grid: { left: 90, right: 38, top: 8, bottom: 8 },
      tooltip: { ...option.tooltip, trigger: "axis", valueFormatter: total,
        axisPointer: { type: "shadow", shadowStyle: { color: "#2a52451a" } } },
      xAxis: { type: "value", show: false, max: ({ max }) => Math.max(1, Math.ceil(max * 1.13)) },
      yAxis: { type: "category", inverse: true, data: rows.map(row => row.label), axisTick: { show: false }, axisLine: { show: false },
        axisLabel: { color: "#30423b", overflow: "truncate", width: 82, interval: 0 } },
      series: [{ id: "keyword-rank", name: "公告", type: "bar", barMaxWidth: 11,
        data: rows.map(({ label, count }, i) => ({ id: label, value: count,
          itemStyle: { color: i === 0 ? "#a14c34" : "#538571" } })),
        showBackground: true, backgroundStyle: { color: "#e8e9de", borderRadius: 4 },
        itemStyle: { borderRadius: 4 }, cursor: "pointer",
        label: { show: true, position: "right", color: "#324842", fontWeight: 650 } }],
    };
  }

  function relationOption({ nodes, links }, font) {
    const option = base(font);
    const peak = Math.max(...links.map(link => link.value), 1);
    const top = nodes[0].count;
    const remaining = new Map(nodes.map(node => [node.label, node]));
    const ordered = [];
    // Keep separate clusters next to each other around the circle.
    function orderCluster(label) {
      const node = remaining.get(label);
      if (!node) return;
      remaining.delete(label);
      ordered.push(node);
      for (const { source, target } of links) {
        if (source === label) orderCluster(target);
        else if (target === label) orderCluster(source);
      }
    }
    for (const node of nodes) orderCluster(node.label);
    return {
      ...option,
      tooltip: { ...option.tooltip, trigger: "item", formatter: ({ dataType, data, name, value }) =>
        dataType === "edge" ? data.source + " · " + data.target + "\n" + total(data.value) + "公告同时提到"
          : name + "\n" + total(value) + "公告" },
      series: [{ id: "keyword-relations", type: "graph", layout: "circular", circular: { rotateLabel: false },
        left: "19%", right: "19%", top: "15%", bottom: "15%", roam: false, cursor: "pointer",
        data: ordered.map(({ label, count }, i) => ({ id: label, name: label, value: count,
          symbolSize: 17 + 16 * Math.sqrt(count / top),
          itemStyle: { color: i === 0 ? "#ad5237" : "#52816d", borderColor: "#fffdf6", borderWidth: 2 } })),
        links: links.map(link => ({ ...link, lineStyle: { width: 1 + 3 * link.value / peak } })),
        lineStyle: { color: "#6c8c7c", opacity: .7, curveness: .11 },
        label: { show: true, position: "bottom", distance: 7, color: "#243d32", fontSize: 12, fontWeight: 600 },
        emphasis: { focus: "adjacency", scale: 1.1 } }],
    };
  }

  function create(library, root) {
    const font = getComputedStyle(root).fontFamily;
    const charts = [];
    let data;
    for (const key of ["trend", "topics"]) {
      const mount = root.querySelector('[data-echart="' + key + '"]');
      const topics = key === "topics";
      let chart, kind;
      function update() {
        if (!data || !mount.parentElement.clientWidth) return;
        const graph = topics && data.related, rows = topics ? data.topics : data.trend;
        mount.hidden = !rows.length;
        if (mount.hidden || !mount.clientWidth) return;
        if (!chart) {
          chart = library.init(mount);
          chart.on("click", (event) => {
            if (topics && data.related && event.dataType === "node") data.selectTopic(event.name);
          });
          chart.getZr().on("click", ({ offsetX, offsetY }) => {
            if ((topics && data.related) || !chart.containPixel({ gridIndex: 0 }, [offsetX, offsetY])) return;
            const i = Math.round(chart.convertFromPixel(topics ? { yAxisIndex: 0 } : { xAxisIndex: 0 }, topics ? offsetY : offsetX));
            const row = (topics ? data.topics : data.trend)[i];
            if (row?.count) topics ? data.selectTopic(row.label) : data.selectWeek(row.key);
          });
        }
        mount.setAttribute("aria-label", graph
          ? "关键词关联 · " + data.network.links.map(link => link.source + "与" + link.target + " " + total(link.value)).join("，")
          : (topics ? "关键词排行" : "每周公告发布量") + " · " + rows.map(row => row.label + " " + total(row.count)).join("，"));
        const next = graph ? "network" : key;
        const options = graph ? relationOption(data.network, font) : topics ? rankingOption(rows, font) : trendOption(rows, data.selected, font);
        chart.setOption(options, { notMerge: kind !== next });
        kind = next;
        root.dataset.chartEngine = "echarts";
      }
      const observer = new ResizeObserver(() => {
        if (!chart || mount.hidden) update();
        else if (mount.clientWidth) chart.resize({ silent: true });
      });
      observer.observe(mount.parentElement);
      charts.push({ update, dispose() { observer.disconnect(); chart?.dispose(); } });
    }
    function redraw() { charts.forEach(chart => chart.update()); }
    motion.addEventListener("change", redraw);
    return {
      update(next) { data = next; redraw(); },
      dispose() { motion.removeEventListener("change", redraw); charts.forEach(chart => chart.dispose()); },
    };
  }

  function render(root, data) {
    const previous = instances.get(root);
    if (!data) {
      previous?.controller?.dispose();
      instances.delete(root);
      delete root.dataset.chartEngine;
      return;
    }
    if (previous) {
      previous.data = data;
      previous.controller?.update(data);
      return;
    }
    const state = { data };
    instances.set(root, state);
    window.RoamECharts.load().then(library => {
      if (instances.get(root) !== state || !root.isConnected) return;
      state.controller = create(library, root);
      state.controller.update(state.data);
    }).catch(() => {
      if (instances.get(root) !== state) return;
      instances.delete(root);
      root.querySelectorAll(".lab-drill-list").forEach(list => { list.open = true; });
      root.querySelector("[data-relations]").hidden = true;
    });
  }

  window.RoamAnnouncementCharts = { render };
})();
