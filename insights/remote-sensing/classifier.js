/* Remote-sensing scene classification in the browser. */
(() => {
  "use strict";

  const base = new URL("./", document.currentScript.src);
  const $ = (id) => document.getElementById(id);
  const types = new Set(["image/jpeg", "image/png", "image/webp"]);
  const frameSize = 256;
  const modelNames = { cnn: "CNN", resnet: "ResNet", transformer: "Transformer" };
  const scenes = {
    agricultural: "农田",
    airplane: "飞机停放区",
    baseballdiamond: "棒球场",
    beach: "海滩",
    buildings: "建筑群",
    chaparral: "灌木丛",
    denseresidential: "高密度住宅",
    forest: "森林",
    freeway: "高速公路",
    golfcourse: "高尔夫球场",
    harbor: "港口",
    intersection: "道路交叉口",
    mediumresidential: "中密度住宅",
    mobilehomepark: "活动房屋社区",
    overpass: "立交桥",
    parkinglot: "停车场",
    river: "河流",
    runway: "跑道",
    sparseresidential: "低密度住宅",
    storagetanks: "储罐区",
    tenniscourt: "网球场",
  };

  const percent = (value) => (value * 100).toFixed(1) + "%";
  const asset = (name) => new URL("data/" + name, base).href;

  function chart(canvas, rows, accuracy, model) {
    const context = canvas.getContext("2d");
    const { width, height } = canvas;
    const start = 46, top = 12, end = width - 14, bottom = height - 24;
    const training = accuracy ? "trainAccuracy" : "trainLoss";
    const validation = accuracy ? "validationAccuracy" : "validationLoss";
    const high = accuracy ? 1 : Math.ceil(Math.max(...rows.flatMap((row) => [row[training], row[validation]])));
    const x = (i) => start + (end - start) * i / Math.max(1, rows.length - 1);
    const y = (value) => bottom - (bottom - top) * value / high;
    context.clearRect(0, 0, width, height);
    context.font = `13px ${getComputedStyle(canvas).fontFamily}`;
    context.fillStyle = "#5f6764";
    context.strokeStyle = "#e6e1dc";
    context.lineWidth = 1;
    for (let level = 0; level <= 4; level++) {
      const value = level * high / 4;
      const line = y(value);
      context.beginPath();
      context.moveTo(start, line);
      context.lineTo(end, line);
      context.stroke();
      context.fillText(accuracy ? Math.round(value * 100) + "%" : String(value), 0, line + 4);
    }
    context.fillText("第 1 轮", start, height - 4);
    context.textAlign = "right";
    context.fillText("第 " + rows.at(-1).epoch + " 轮", end, height - 4);
    context.textAlign = "left";
    for (const [field, color] of [[training, "#a8422d"], [validation, "#345c61"]]) {
      context.strokeStyle = color;
      context.lineWidth = 2.3;
      context.beginPath();
      rows.forEach((row, index) => {
        if (index === 0) context.moveTo(x(index), y(row[field]));
        else context.lineTo(x(index), y(row[field]));
      });
      context.stroke();
    }
    canvas.setAttribute("aria-label", model + (accuracy ? " 训练和验证准确率曲线" : " 训练和验证损失曲线"));
  }

  async function start() {
    const file = $("land-input");
    const selector = $("land-model");
    const preview = $("land-preview");
    const placeholder = $("land-placeholder");
    const caption = $("land-caption");
    const result = $("land-prediction");
    const methodNote = $("land-method");
    const sampleVerdict = $("land-sample-verdict");
    const ranking = $("land-ranking");
    const samples = $("land-samples");
    const compare = $("land-compare");
    const retry = $("land-retry");
    const feedback = $("land-file-status");
    const comparison = $("land-comparison");
    const compareBody = $("land-compare-results");
    const compareSummary = $("land-compare-summary");
    const meter = $("land-progress");
    const progress = window.Roam.progressMeter(meter.querySelector("progress"), meter.querySelector("span"));
    const drop = $("land-drop");
    const motion = window.RoamPageMotion;
    const params = new URLSearchParams(location.search);
    const event = params.get("event");
    const venue = params.get("venue")?.trim().slice(0, 100);
    const city = params.get("city")?.trim().slice(0, 32);
    if (window.RoamMapState.publicEventId(event) && venue) {
      $("land-context").textContent = [city, venue].filter(Boolean).join(" · ");
      $("land-map").href = "../index.html#/map?" + new URLSearchParams({ event });
      $("land-map").textContent = "返回本场活动 ↗";
      const satellite = $("land-satellite");
      satellite.href = "../index.html#/map?" + new URLSearchParams({ event, view: "satellite" });
      satellite.hidden = !["", "中国"].includes(params.get("country") || "");
    }

    let manifest;
    try {
      const response = await fetch(asset("manifest.json"));
      if (!response.ok) throw new Error();
      manifest = await response.json();
    } catch {
      result.textContent = "暂未读取到模型";
      placeholder.textContent = "重新打开本地预览后可重试";
      return;
    }
    const canvas = document.createElement("canvas");
    const review = manifest.review;
    if (review) selector.add(new Option("增强判读", "review", true, true), 0);
    canvas.width = canvas.height = frameSize;
    const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    let engine, frame, sentFrame, objectURL, job, sampleLabel, displayed, selection = 0, request = 0, imageRead = 0;
    const calculated = new Map();
    const comparisonRows = new Map();
    const requestedModels = () => comparison.hidden ? [selector.value] : [...new Set([selector.value, ...Object.keys(modelNames)])];
    retry.onclick = () => {
      predict();
      result.focus({ preventScroll: true });
    };

    function cancelRun(terminate = false) {
      clearTimeout(job?.meterTimer);
      if (terminate || (job && !job.done)) {
        engine?.terminate();
        engine = null;
      }
      job = null;
      progress.reset();
      meter.hidden = true;
    }

    function status(message) {
      displayed = null;
      result.textContent = message;
      methodNote.hidden = true;
      sampleVerdict.hidden = true;
      ranking.replaceChildren();
    }

    function confidence(scores) {
      const sorted = [...scores].sort((a, b) => b - a);
      return sorted[0] >= .55 && sorted[0] - sorted[1] >= .12;
    }

    function renderScores(prediction) {
      if (displayed === prediction) return;
      displayed = prediction;
      const { scores, method, disagreement } = prediction;
      const top = scores
        .map((score, index) => ({ score, label: scenes[manifest.classes[index]] }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
      result.textContent = (confidence(scores) && !disagreement ? "" : "候选 · ") + top[0].label;
      methodNote.hidden = !method;
      if (method) methodNote.textContent = {
        cnn: "CNN 快速判读",
        review: "CNN 与 Transformer 综合判读",
        fallback: "当前显示 CNN 结果。Transformer 暂未完成，可重试。",
      }[method];
      if (disagreement) {
        const [cnn, transformer] = disagreement.map((index) => scenes[manifest.classes[index]]);
        methodNote.textContent += " · CNN 倾向" + cnn + "，Transformer 倾向" + transformer;
      }
      sampleVerdict.hidden = !sampleLabel;
      if (sampleLabel) sampleVerdict.textContent = `样本标注 · ${sampleLabel} · ${sampleLabel === top[0].label ? "首选命中" : "与首选不同"}`;
      ranking.replaceChildren(...top.map(({ label, score }) => {
        const item = document.createElement("li");
        const row = document.createElement("div");
        row.className = "land-rank-label";
        const name = document.createElement("span");
        name.textContent = label;
        const number = document.createElement("span");
        number.textContent = percent(score);
        row.append(name, number);
        const rail = document.createElement("div");
        rail.className = "land-score-rail";
        rail.setAttribute("aria-hidden", "true");
        const fill = document.createElement("span");
        fill.style.width = percent(score);
        rail.append(fill);
        item.append(row, rail);
        return item;
      }));
      motion.text(result);
      motion.sequence(ranking.children, { distance: 6 });
    }

    function getWorker() {
      if (engine) return engine;
      const worker = new Worker(new URL("inference-worker.js", base));
      engine = worker;
      sentFrame = null;
      worker.onmessage = ({ data }) => {
        const run = job;
        if (engine !== worker || !run || data.id !== run.id || !run.pending.has(data.architecture)) return;
        if (data.phase === "review") {
          progress.set(18 + 80 * (run.count - run.pending.size + .5) / run.count);
          return;
        }
        run.pending.delete(data.architecture);
        const valid = Array.isArray(data.scores) && data.scores.length === manifest.classes.length && data.scores.every(Number.isFinite);
        const scores = valid ? data.scores : null;
        const prediction = scores && { scores, method: data.method, disagreement: data.disagreement };
        if (prediction && data.method !== "fallback") calculated.set(data.architecture, prediction);
        if (data.architecture === selector.value) {
          if (prediction) renderScores(prediction);
          else status("这个模型暂未加载成功");
        }
        fillRow(data.architecture, scores);
        if (run.pending.size) progress.set(18 + 80 * (run.count - run.pending.size) / run.count);
        else finish(run);
      };
      worker.onerror = () => {
        if (engine !== worker) return;
        for (const architecture of job?.pending || []) fillRow(architecture, null);
        cancelRun(true);
        summarizeComparison();
        retry.hidden = false;
        if (!calculated.has(selector.value)) status("判读暂未完成，可以用这张影像重试");
      };
      return worker;
    }

    function fillRow(architecture, scores) {
      const row = comparisonRows.get(architecture);
      if (!row) return;
      const score = scores && Math.max(...scores);
      row.cells[1].textContent = scores
        ? (confidence(scores) ? "" : "候选 · ") + scenes[manifest.classes[scores.indexOf(score)]]
        : "暂不可用";
      row.cells[2].textContent = scores ? percent(score) : "—";
    }

    function summarizeComparison() {
      if (comparison.hidden) return;
      const available = Object.keys(modelNames).flatMap((name) => calculated.has(name) ? [calculated.get(name).scores] : []);
      const labels = new Set(available.map((scores) => scenes[manifest.classes[scores.indexOf(Math.max(...scores))]]));
      if (available.length < Object.keys(modelNames).length)
        compareSummary.textContent = "部分模型暂未完成，可以重试。";
      else if (labels.size === 1) compareSummary.textContent = available.every(confidence)
        ? `三个模型都将「${[...labels][0]}」排在首位。`
        : "首选场景相同，部分模型的候选得分较接近，请结合原图核对。";
      else compareSummary.textContent = "首选场景有分歧，放大原图核对右侧候选。";
    }

    async function finish(run) {
      run.done = true;
      clearTimeout(run.meterTimer);
      summarizeComparison();
      retry.hidden = requestedModels().every((model) => calculated.has(model));
      if (meter.hidden) {
        progress.reset();
        return;
      }
      await progress.set(100);
      if (job === run) meter.hidden = true;
    }

    function predict() {
      if (!frame) return;
      retry.hidden = true;
      clearComparison();
      const inFlight = job && !job.done;
      const ids = requestedModels();
      if (!comparison.hidden) for (const architecture of Object.keys(modelNames)) {
        const row = compareBody.insertRow();
        row.insertCell().textContent = modelNames[architecture];
        row.insertCell().textContent = "判读中";
        row.insertCell().textContent = "—";
        comparisonRows.set(architecture, row);
        if (calculated.has(architecture)) fillRow(architecture, calculated.get(architecture).scores);
      }
      const pending = ids.filter((architecture) => !calculated.has(architecture) && !(inFlight && job.pending.has(architecture)));
      if (calculated.has(selector.value)) renderScores(calculated.get(selector.value));
      else status("正在判读…");
      if (!pending.length) {
        if (!inFlight) summarizeComparison();
        return;
      }
      try {
        if (!inFlight) {
          const run = { id: ++request, pending: new Set(), count: 0, done: false };
          job = run;
          meter.hidden = true;
          run.meterTimer = setTimeout(() => {
            if (job === run && !run.done) meter.hidden = false;
          }, 150);
          progress.reset({ pending: true });
          progress.set(18);
        }
        job.count += pending.length;
        const worker = getWorker();
        for (const architecture of pending) {
          job.pending.add(architecture);
          worker.postMessage({
            id: job.id, architecture, frameId: selection,
            ...(sentFrame === selection ? {} : { pixels: frame.buffer, sourceSize: frameSize }),
            ...(architecture === "review" ? { review } : {}),
          });
          sentFrame = selection;
        }
      } catch {
        cancelRun();
        for (const architecture of pending) fillRow(architecture, null);
        summarizeComparison();
        retry.hidden = false;
        if (!calculated.has(selector.value)) status("判读暂未完成，可以用这张影像重试");
      }
    }

    function clearComparison() {
      comparisonRows.clear();
      compareBody.replaceChildren();
      compareSummary.textContent = "";
    }

    function prepareFrame(image) {
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      if (side < 48) return null;
      context.fillStyle = "#e9e7e2";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
        side, side, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set();
      for (let index = 0; index < pixels.length && colors.size < 16; index += 28)
        colors.add((pixels[index] >> 3) << 10 | (pixels[index + 1] >> 3) << 5 | (pixels[index + 2] >> 3));
      return colors.size >= 16 ? pixels : null;
    }

    async function openImage(url, description, category, local = false) {
      imageRead++;
      const token = ++selection;
      cancelRun();
      retry.hidden = true;
      feedback.textContent = "";
      sampleLabel = scenes[category];
      calculated.clear();
      frame = null;
      compare.disabled = true;
      clearComparison();
      if (objectURL) URL.revokeObjectURL(objectURL);
      objectURL = local ? url : null;
      for (const button of samples.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button.dataset.category === category));
      }
      status("正在读取影像…");
      preview.hidden = true;
      caption.textContent = description;
      placeholder.hidden = false;
      placeholder.textContent = "正在打开影像…";
      const candidate = new Image();
      candidate.src = url;
      try {
        await candidate.decode();
        if (token !== selection) return;
        if (candidate.naturalWidth * candidate.naturalHeight > 32_000_000) throw new Error("Image too big");
        preview.src = url;
        preview.alt = description;
        preview.hidden = false;
        motion.reveal(preview, { distance: 4, duration: 210 });
        placeholder.hidden = true;
        frame = prepareFrame(candidate);
        if (!frame) {
          status("影像尺寸或细节不足，请换一张清晰的俯视影像");
          return;
        }
        compare.disabled = false;
        predict();
      } catch {
        if (token !== selection) return;
        placeholder.textContent = "无法打开这张影像";
        status("请选择另一张图片");
      }
    }

    function showSample(sample) {
      openImage(asset(sample.file), "示例影像 · " + scenes[sample.class], sample.class);
    }

    samples.replaceChildren(...manifest.samples.map((sample) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "land-sample";
      button.dataset.category = sample.class;
      button.setAttribute("aria-pressed", "false");
      const thumb = document.createElement("img");
      thumb.src = asset(sample.file);
      thumb.alt = "";
      thumb.loading = "lazy";
      const name = document.createElement("span");
      name.textContent = scenes[sample.class];
      button.append(thumb, name);
      button.onclick = () => showSample(sample);
      return button;
    }));
    async function openLocal(selected, caption = selected.name) {
      const attempt = ++imageRead;
      try {
        const { source } = await window.RoamImageInput.check(selected, { maxMB: 25, maxPixels: 32_000_000 });
        if (attempt !== imageRead) return;
        feedback.textContent = "";
        openImage(URL.createObjectURL(source), caption, null, true);
      } catch (error) {
        if (attempt === imageRead) feedback.textContent = error.message || "无法读取图片";
      }
    }
    file.onchange = () => {
      const selected = file.files[0];
      file.value = "";
      if (selected) openLocal(selected);
    };
    document.addEventListener("paste", (event) => {
      if ($("land-cover").hidden) return;
      const picture = Array.from(event.clipboardData?.files || []).find((item) => types.has(item.type));
      if (!picture) return;
      event.preventDefault();
      openLocal(picture, "粘贴的截图");
    });
    drop.ondragover = (event) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      drop.dataset.dragging = "true";
    };
    drop.ondragleave = (event) => {
      if (!drop.contains(event.relatedTarget)) delete drop.dataset.dragging;
    };
    drop.ondrop = (event) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      delete drop.dataset.dragging;
      openLocal(event.dataTransfer.files[0]);
    };
    compare.onclick = () => {
      comparison.hidden = !comparison.hidden;
      compare.setAttribute("aria-pressed", String(!comparison.hidden));
      compare.textContent = comparison.hidden ? "对比三模型" : "收起模型对照";
      predict();
    };
    const example = manifest.samples.find((sample) => sample.class === "parkinglot") || manifest.samples[0];
    if (example) {
      $("land-try-sample").disabled = false;
      $("land-try-sample").onclick = () => showSample(example);
    }

    const counts = manifest.counts;
    const training = $("land-split").closest("details");
    const plots = training.querySelector(".land-charts");
    const legend = training.querySelector(".land-legend");
    $("land-split").textContent = manifest.classes.length + " 类 · 训练 " + counts.train +
      " 张 · 验证 " + counts.validation + " 张 · 独立测试 " + counts.test +
      " 张。划分前移除 " + manifest.duplicatesRemoved + " 张像素完全相同的影像。";
    function drawTraining() {
      const model = selector.value;
      plots.hidden = legend.hidden = model === "review";
      if (model === "review") {
        $("land-metrics").textContent = "按训练时的方式缩小影像，先用 CNN 判读，再由 Transformer 复核得分偏低的画面。" +
          "同一批 " + counts.test + " 张独立测试影像中，原网页命中 " + review.legacyTestCorrect +
          " 张，修正缩放后的 CNN 命中 " + review.baseTestCorrect + " 张，增强判读命中 " + review.testCorrect + " 张。";
        return;
      }
      const entry = manifest.models[model];
      $("land-metrics").textContent = modelNames[model] + " 的 PyTorch 权重独立测试准确率 " + percent(entry.testAccuracy) +
        "（" + entry.testCorrect + "/" + counts.test + "），使用第 " + entry.bestEpoch + " 轮的验证最优权重";
      if (training.open) {
        chart($("land-accuracy"), entry.history, true, modelNames[model]);
        chart($("land-loss"), entry.history, false, modelNames[model]);
      }
    }
    training.ontoggle = () => { if (training.open) drawTraining(); };
    selector.onchange = () => {
      drawTraining();
      predict();
    };
    selector.disabled = file.disabled = false;
    drawTraining();
    try {
      const key = "roam.land-cover.capture";
      const stored = sessionStorage.getItem(key);
      if (stored) {
        sessionStorage.removeItem(key);
        const capture = JSON.parse(stored);
        if (capture.event === event && typeof capture.url === "string" &&
            capture.url.length <= 400000 && capture.url.startsWith("data:image/jpeg;base64,")) {
          openImage(capture.url, "百度地图卫星影像 · " + venue, null);
          return { openFile: openLocal };
        }
      }
    } catch {}
    placeholder.textContent = "俯视影像会显示在这里";
    result.textContent = "选一张影像开始";
    return { openFile: openLocal };
  }

  window.RoamLandCover = { start };
})();
