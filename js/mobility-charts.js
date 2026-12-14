/* Charts and vector export for the activity atlas. */
(() => {
  "use strict";
  const palette = window.RoamMobilityUI.chartPalette();
  const seriesColor = palette?.series || "#327567", seriesDark = palette?.dark || "#244c44";
  const selectedColor = palette?.highlight || "#bc5334";
  const monthColor = palette?.month || "#9b4936", arrivalColor = palette?.arrival || "#926741";
  const rankColor = palette?.rank || "#376b60";
  const ink = palette?.text || "#495c53", gridLine = palette?.grid || "#dce2d9", paper = palette?.paper || "#fffdf7";
  const number = window.RoamMobilityData.format;
  const distance = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const month = window.RoamMobilityUI.month;
  function monthAxis(labels, width) {
    const last = labels.length - 1;
    return {
      color: ink, hideOverlap: true, margin: 10, formatter: key => key.replace("-", "."),
      interval(index) {
        if (last <= 1 || index === 0 || index === last) return true;
        const gaps = Math.max(1, Math.min(last, Math.floor((width() - 65) / 67)));
        const near = Math.round(index * gaps / last);
        return index === Math.round(near * last / gaps);
      },
    };
  }

  function tourDistribution(rows, view) {
    const accent = row => row.name === view.selected ? selectedColor : rankColor;
    return {
      grid: { left: 63, right: 28, top: 9, bottom: 8 },
      xAxis: { type: "value", min: 0, minInterval: 1, max: ({max}) => Math.max(2,Math.ceil(max*1.18)),
        axisLabel: { show: false }, axisTick: { show: false },
        splitLine: { show: true, lineStyle: { color: "#dfdfd3", type: "dotted" } } },
      yAxis: { type: "category", inverse: true, data: rows.map(row => row.name),
        axisTick: { show: false }, axisLine: { show: false },
        axisLabel: { color: "#2c463d", width: 58, overflow: "truncate", fontWeight: 650, interval: 0 } },
      series: [
        { id: "tour-city-stems", type: "bar", name: "开幕站次", barMaxWidth: 5, silent: true,
          data: rows.map(row => ({ id: row.name, value: row.value,
            itemStyle: { color: accent(row), borderRadius: 4, opacity: .62 } })) },
        { id: "tour-city-points", type: "scatter", name: "开幕站次", z: 4, symbolSize: 12,
          itemStyle: { borderColor: "#fdfbf5", borderWidth: 1.6, opacity: 1 },
          label: { show: true, position: "right", color: "#203f37", fontWeight: 700, formatter: p => number(p.value[0]) },
          data: rows.map(row => ({ id: row.name, value: [row.value,row.name], itemStyle: { color: accent(row) } })) },
      ],
    };
  }

  function tourMonths(view, width) {
    return {
      grid: { left: 35, right: 22, top: 28, bottom: 28 },
      xAxis: { type: "category", data: view.timeLabels, axisTick: { show: false },
        axisLine: { lineStyle: { color: "#e0ddd0" } },
        axisLabel: monthAxis(view.timeLabels, width) },
      yAxis: { type: "value", min: 0, minInterval: 1, splitNumber: 3,
        axisLabel: { color: ink }, splitLine: { lineStyle: { type: "dashed", color: "#e0ddd0" } } },
      series: [
        { id: "tour-month-columns", type: "bar", name: view.metricLabel, barMaxWidth: 17,
          data: view.trend.map((value, index) => ({ id: view.timeLabels[index], value,
            itemStyle: { borderRadius: [3,3,0,0], color: monthColor, opacity:.48 } })) },
      ],
    };
  }

  function singleTourLink(row, view) {
    const stops = [row.from, row.to].map((name, index) => ({
      id: index ? "arrival" : "departure", name, city: name, value: [index, .5],
      itemStyle: { color: name === view.selected ? selectedColor : index ? arrivalColor : seriesColor },
      label: { formatter: `${name}\n{role|${index ? "下一站" : "上一站"}}` },
    }));
    return {
      grid: { left: 47, right: 47, top: 15, bottom: 43 },
      xAxis: { show: false, min: 0, max: 1, type: "value" },
      yAxis: { show: false, min: 0, max: 1, type: "value" },
      series: [{
        id: "tour-route-links", type: "graph", layout: "none", coordinateSystem: "cartesian2d", clip: false,
        roam: false, draggable: false, data: stops,
        symbolSize: 18, itemStyle: { borderColor: paper, borderWidth: 2 },
        label: { show: true, position: "bottom", distance: 6, color: seriesDark, fontSize: 13, fontWeight: 650,
          width: 90, overflow: "truncate", lineHeight: 17, rich: { role: { color: ink, fontSize: 11, fontWeight: 500 } } },
        links: [{ source: stops[0].id, target: stops[1].id, route: row.name, value: row.value }],
        edgeSymbol: ["none", "arrow"], edgeSymbolSize: [0, 10],
        lineStyle: { color: view.route ? selectedColor : seriesColor, width: 3, opacity: .76, curveness: .08 },
        emphasis: { focus: "adjacency", lineStyle: { opacity: 1, width: 4 } },
      }],
    };
  }

  // 同一城市可同时有前站、后站两种角色，双列图避免把有向网络画成循环。
  function tourLinks(rows, view, fontFamily) {
    if (rows.length === 1) return singleTourLink(rows[0], view);
    const nodes = new Map();
    function city(tag, name, right) {
      const id = tag + "/" + name;
      if (!nodes.has(id)) nodes.set(id, { name: id, city: name, depth: right ? 1 : 0,
        label: { position: right ? "right" : "left", formatter: name },
        itemStyle: { color: name === view.selected ? selectedColor : right ? arrivalColor : seriesColor } });
      return id;
    }
    const links = rows.map(row => ({ source: city("from",row.from,false), target: city("to",row.to,true),
      route: row.name, value: row.value, ...(row.name === view.route ? { lineStyle: { color: selectedColor, opacity:.86 } } : {}) }));
    const top = Math.max(35, 61 - 4 * rows.length);
    const roles = [{ left:10, text:"上一站", color:seriesDark }, { right:10, text:"下一站", color:arrivalColor }].map(({ text, color, ...position }) => ({
      ...position, type:"text", top:11, silent:true, style:{ text, fill:color, fontFamily, fontSize:12, fontWeight:650 },
    }));
    return { graphic:roles, series: [{ id: "tour-route-links", type: "sankey", left: 49, right: 49, top, bottom: Math.max(9, top - 22),
      nodeWidth: 7, nodeGap: 11, draggable: false, layoutIterations: 12, animation: false,
      data: [...nodes.values()], links,
      label: { fontWeight: 650, fontSize: 12, color: "#293e47", distance: 6 },
      lineStyle: { color: "gradient", opacity: .68, curveness: .53 },
      emphasis: { focus: "adjacency", lineStyle: { opacity: .92 } },
    }] };
  }

  function monthChart(view, width) {
    return {
      grid: { left: 35, right: 27, top: 29, bottom: 29 },
      xAxis: { type: "category", boundaryGap: false, data: view.timeLabels,
        axisTick: { show: false }, axisLine: { lineStyle: { color: gridLine } },
        axisLabel: monthAxis(view.timeLabels, width) },
      yAxis: { type: "value", min: 0, minInterval: 1, splitNumber: 3,
        axisLabel: { color: ink }, splitLine: { lineStyle: { color: gridLine, type: "dashed" } } },
      series: [
        { id: "activity-months", name: view.metricLabel, type: "line", smooth: .23, smoothMonotone: "x",
          showAllSymbol: true, symbol: "circle", symbolSize: view.trend.length > 16 ? 3 : 5,
          lineStyle: { color: monthColor, width: 2 }, itemStyle: { color: monthColor },
          areaStyle: { color: monthColor, opacity: .11 }, data: view.trend },
      ],
    };
  }

  function cityChart(rows, view) {
    return {
      grid: { left: 83, right: 30, top: 6, bottom: 6 },
      xAxis: { type: "value", min: 0, minInterval: 1, splitNumber: 4,
        max: ({ max }) => Math.max(1, Math.ceil(max * 1.13)), axisLabel: { show: false },
        splitLine: { lineStyle: { color: gridLine, type: "dashed" } } },
      yAxis: { type: "category", inverse: true, data: rows.map(row => row.name),
        axisTick: { show: false }, axisLine: { show: false },
        axisLabel: { color: ink, width: 75, overflow: "truncate", interval: 0 } },
      series: [{ id: "activity-ranking", type: "bar", name: view.category ? "活动场次" : view.metricLabel, barMaxWidth: 12,
        itemStyle: { borderRadius: [1, 4, 4, 1] },
        emphasis: { itemStyle: { color: selectedColor, opacity: 1 } },
        label: { color: seriesDark, show: true, position: "right", fontWeight: 700, formatter: p => number(p.value) },
        data: rows.map((row, index) => ({ id: row.name, value: row.value,
          itemStyle: { color: row.name === view.selected ? selectedColor : rankColor, opacity: !index || row.name === view.selected ? 1 : .77 } })),
      }],
    };
  }

  function roadChart(view, road, tint) {
    const rows = view.routes;
    const mixed = road.measured > 0 && road.measured < rows.length;
    return {
      grid: { left: 57, right: mixed ? 68 : 41, top: 3, bottom: 3 },
      xAxis: { type: "value", min: 0, splitNumber: 3, axisLabel: { show: false },
        max: ({ max }) => Math.max(.1, max * 1.13),
        splitLine: { lineStyle: { color: gridLine, type: "dotted" } } },
      yAxis: { type: "category", inverse: true, data: rows.map(row => "第 " + row.order + " 段"),
        axisTick: { show: false }, axisLabel: { color: ink, interval: 0 }, axisLine: { show: false } },
      series: [{ id: "trail-distance", type: "bar", name: road.title, barMaxWidth: 12,
        itemStyle: { color: seriesColor, borderRadius: [1, 4, 4, 1] },
        label: { show: true, position: "right", color: seriesDark, fontWeight: 700,
          formatter: p => (mixed && !p.data.measured ? "直线 " : "") + distance(p.value) },
        data: rows.map(row => {
          const leg = road.legs.get(row.order);
          const active = row.from === view.selected || row.to === view.selected;
          const color = active ? selectedColor : seriesColor;
          return {
            id: String(row.order), value: leg ? leg.meters / 1000 : row.dist, measured: Boolean(leg),
            itemStyle: leg ? { color } :
              { color: tint(color), borderColor: color, borderType: "dashed", borderWidth: 1 },
          };
        }),
      }],
    };
  }

  function routeTooltip(view, road, index) {
    const segment = view.routes[index];
    if (!segment) return "";
    const leg = road.legs.get(segment.order);
    const duration = leg && Number.isFinite(leg.seconds) && leg.seconds > 0
      ? `，约 ${Math.ceil(leg.seconds / 60)} 分钟` : "";
    const length = leg ? leg.meters / 1000 : segment.dist;
    return segment.from + " → " + segment.to + "\n" + (leg ? road.title : "直线参考") +
      " " + distance(length) + " 公里" + duration;
  }

  function monthTooltip(view, row) {
    if (!row) return "";
    const text = month(row.axisValue) + "\n" + view.metricLabel + " " + number(row.value) + " " + view.unit;
    const previous = view.trend[row.dataIndex - 1];
    if (!Number.isFinite(previous)) return text;
    const change = row.value - previous;
    if (!change) return text + "\n与上月持平";
    return text + "\n比上月" + (change > 0 ? "多 " : "少 ") + number(Math.abs(change)) + " " + view.unit;
  }

  function mount(library, host, select) {
    const chart = library.init(host, null, { renderer: "svg" });
    const fontFamily = getComputedStyle(host).fontFamily;
    const renderer = chart.getZr();
    const layout = host.closest(".map-layout");
    const tint = color => library.color.lerp(.13, [paper, color]);
    let model, movement, monthMark, monthStem, monthDot, monthLabel, previewed;
    const chartWidth = () => chart.getWidth();
    function placeMonth(view, animate = false) {
      const index = view.timeLabels.indexOf(view.month), value = view.trend[index];
      const [x, y] = index >= 0 ? chart.convertToPixel({ gridIndex: 0 }, [view.month, value]) || [] : [];
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        monthMark?.hide();
        return;
      }
      if (!monthMark) {
        monthMark = new library.graphic.Group({ name: "selected-month", silent: true });
        monthStem = new library.graphic.Line({ z: 4, style: { stroke: monthColor + "88", lineWidth: 1, lineDash: [2, 3] } });
        monthDot = new library.graphic.Circle({ z: 5, style: { fill: monthColor, stroke: paper, lineWidth: 1.7 } });
        monthLabel = new library.graphic.Text({ z: 6, style: { font: "700 11px " + fontFamily,
          fill: paper, backgroundColor: monthColor, padding:[1,5], lineHeight:14, borderRadius:3,
          align: "center", verticalAlign: "bottom" } });
        monthMark.add(monthStem);
        monthMark.add(monthDot);
        monthMark.add(monthLabel);
        renderer.add(monthMark);
      }
      const radius = view.dataset === "tours" ? 3.5 : 5.5;
      monthDot.setShape("r", radius);
      const dense = view.timeLabels.length > 6;
      const label = dense ? Number(view.month.slice(5)) + "月 · " + number(value) : number(value);
      const inset = dense ? 39 : 16;
      monthLabel.setStyle({ x: Math.max(inset - x, Math.min(0, chart.getWidth() - inset - x)),
        y: -radius - 5, text: label });
      monthMark.stopAnimation();
      monthStem.stopAnimation();
      monthMark.show();
      const y2 = chart.convertToPixel({ yAxisIndex: 0 }, 0) - y;
      if (animate) {
        const timing = { duration: 230, easing: "cubicOut" };
        monthMark.animateTo({ x, y }, timing);
        monthStem.animateTo({ shape: { y2 } }, timing);
      } else {
        monthMark.attr({ x, y });
        monthStem.setShape("y2", y2);
      }
    }
    chart.on("click", { seriesId: "tour-route-links" }, ({ dataType, data }) => {
      const key = dataType === "edge" ? "route" : "city";
      if (data?.[key]) select(null, { [key]: data[key] });
    });
    function rowIndex({ offsetX, offsetY }) {
      if (!model || (model.view.dataset === "tours" && model.view.mode === "flow")) return;
      const horizontal = model.view.mode !== "dynamic";
      // The row label and value at the ends are as useful a target as the bar.
      const pixel = [horizontal ? chart.getWidth() / 2 : offsetX, offsetY];
      if (!chart.containPixel({ gridIndex: 0 }, pixel)) return;
      return Math.round(chart.convertFromPixel(horizontal ? { yAxisIndex: 0 } : { xAxisIndex: 0 },
        horizontal ? offsetY : offsetX));
    }
    function preview(row) {
      if (!layout || row === previewed) return;
      previewed = row;
      const names = row?.from ? [row.from, row.to] : row ? [row.city || row.name] : [];
      layout.dispatchEvent(new CustomEvent("roam-atlas-preview", {
        detail: { names, order: row?.order, mode: model.view.mode, tours: model.view.dataset === "tours" },
      }));
    }
    chart.on("mouseover", { seriesId: "tour-route-links" }, ({ data }) => {
      preview(data?.route ? model.rows.find(row => row.name === data.route) : data);
    });
    chart.on("mouseout", { seriesId: "tour-route-links" }, () => preview());
    renderer.on("globalout", () => preview());
    renderer.on("mousemove", event => {
      if (!model || model.view.category || model.view.mode === "dynamic") return;
      if (model.view.mode === "flow" && model.view.dataset === "tours") return;
      const rows = model.view.mode === "flow" ? model.view.routes : model.rows;
      preview(rows[rowIndex(event)]);
    });
    renderer.on("click", event => {
      const index = rowIndex(event);
      if (Number.isInteger(index)) select(index);
    });
    function update(next) {
      const previous = model?.view;
      const wasSingleLink = model?.rows.length === 1;
      model = next;
      const { view, rows, road } = model;
      const horizontal = view.mode === "static", dynamic = view.mode === "dynamic";
      const tours = view.dataset === "tours", connection = tours && view.mode === "flow";
      const animate = !reduced.matches && !document.hidden;
      const sameMonthSeries = dynamic && previous?.mode === view.mode && previous.dataset === view.dataset &&
        previous.metricLabel === view.metricLabel && movement === animate &&
        previous.timeLabels.length === view.timeLabels.length &&
        view.timeLabels.every((label, index) => label === previous.timeLabels[index] && view.trend[index] === previous.trend[index]);
      // 换月保留坐标轴和全部数据，只移动当前选点。
      if (sameMonthSeries) {
        if (view.month !== previous.month) {
          const adjacent = Math.abs(view.timeLabels.indexOf(view.month) - view.timeLabels.indexOf(previous.month)) === 1;
          placeMonth(view, animate && adjacent && monthMark && !monthMark.ignore);
        }
        return;
      }
      preview();
      monthMark?.stopAnimation();
      monthStem?.stopAnimation();
      monthMark?.hide();
      const option = tours ? (dynamic ? tourMonths(view, chartWidth) : horizontal ? tourDistribution(rows, view) : tourLinks(rows, view, fontFamily))
        : dynamic ? monthChart(view, chartWidth) : horizontal ? cityChart(rows, view) : roadChart(view, road, tint);
      chart.setOption({
        animation: animate, animationDuration: 320,
        animationDurationUpdate: view.dataset === "tours" ? 405 : 260,
        animationEasing: "cubicOut", animationEasingUpdate: "cubicOut", textStyle: { fontFamily, fontSize: 11, color: ink },
        tooltip: { trigger: connection ? "item" : "axis", confine: true, renderMode: "richText", backgroundColor: paper, borderColor: gridLine,
          textStyle: { color: seriesDark, fontFamily },
          axisPointer: { type: dynamic ? "line" : "shadow", lineStyle: { color: seriesColor, type: "dashed" },
            shadowStyle: { color: seriesColor + "12" } },
          formatter: connection ? params => params.dataType === "edge" ? params.data.route + "\n" + number(params.data.value) + " 次" : params.data.city
            : dynamic ? params => monthTooltip(view, params.find(item => item.seriesId === (tours ? "tour-month-columns" : "activity-months")))
            : view.mode === "flow" ? params => routeTooltip(view, road, params[0]?.dataIndex)
            : tours ? params => {
            const row = params.find(item => item.seriesId === "tour-city-stems");
            return row ? row.axisValue + "\n" + number(row.value) + " 站次" : "";
          } : undefined,
          valueFormatter: value => number(value) + " " + (view.category ? "场" : view.unit),
        },
        ...option,
      }, { notMerge: previous?.mode !== view.mode || previous?.dataset !== view.dataset ||
        (connection && wasSingleLink !== (rows.length === 1)) });
      movement = animate;
      if (dynamic) placeMonth(view);
    }
    const stopMotion = () => { if (model) update(model); };
    reduced.addEventListener("change", stopMotion);
    function svg() {
      if (model?.view.mode === "dynamic") placeMonth(model.view);
      renderer.flush();
      const vector = host.querySelector("svg")?.cloneNode(true);
      if (!vector) return "";
      vector.removeAttribute("style");
      vector.setAttribute("viewBox", "0 0 " + chart.getWidth() + " " + chart.getHeight());
      const title = document.createElementNS(vector.namespaceURI, "title");
      title.textContent = host.getAttribute("aria-label") || "活动统计";
      vector.prepend(title);
      return new XMLSerializer().serializeToString(vector);
    }
    function resize() {
      let width = host.clientWidth, height = host.clientHeight;
      if (layout?.classList.contains("map-split-dragging")) {
        // Keep the current axes readable between updates as the sidebar moves.
        width -= width % 24;
        height -= height % 8;
      }
      if (width && height && (width !== chart.getWidth() || height !== chart.getHeight())) {
        chart.resize({ width, height, silent: true });
        if (model?.view.mode === "dynamic") placeMonth(model.view);
      }
    }
    layout?.addEventListener("roam-map-sidebar-settled", resize);
    return {
      update, svg, resize,
      dispose() {
        preview();
        layout?.removeEventListener("roam-map-sidebar-settled", resize);
        reduced.removeEventListener("change", stopMotion);
        chart.dispose();
      },
    };
  }

  window.RoamMobilityChart = { mount };
})();
