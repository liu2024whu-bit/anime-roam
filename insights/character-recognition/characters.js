/* Run the separately trained character classifier in the shared image worker. */
(() => {
  "use strict";
  const base = new URL("./", document.currentScript.src);
  const asset = (filename) => new URL("data/" + filename, base).href;
  const $ = (id) => document.getElementById(id);
  const formats = new Set(["image/jpeg", "image/png", "image/webp"]);
  const scoreText = (score) => (score * 100).toFixed(1) + "%";
  const aiEndpoint = "/api/character-ai";

  function initialSquare(image) {
    const { naturalWidth: width, naturalHeight: height } = image;
    const side = Math.min(width, height);
    const top = height >= width * 1.4 ? .1 : .5;
    return { x: (width - side) / 2, y: (height - side) * top, side };
  }

  function nearlySolid(pixels) {
    const [red, green, blue] = pixels;
    for (let index = 4; index < pixels.length; index += 4) {
      const delta = Math.abs(pixels[index] - red) + Math.abs(pixels[index + 1] - green) + Math.abs(pixels[index + 2] - blue);
      if (delta > 24) return false;
    }
    return true;
  }

  function framingControls(frame, preview, recognize) {
    const box = $("character-framing");
    const toggle = $("character-edit");
    const editor = $("character-editor");
    const size = $("character-size");
    let image, square, drag;

    function displayScale() {
      return Math.min(preview.clientWidth / image.naturalWidth, preview.clientHeight / image.naturalHeight);
    }

    function draw() {
      if (!image || box.hidden || !preview.clientWidth) return;
      const scale = displayScale();
      const left = (preview.clientWidth - image.naturalWidth * scale) / 2;
      const top = (preview.clientHeight - image.naturalHeight * scale) / 2;
      box.style.left = left + square.x * scale + "px";
      box.style.top = top + square.y * scale + "px";
      box.style.width = box.style.height = square.side * scale + "px";
    }

    function move(x, y, side = square.side) {
      square = {
        x: Math.max(0, Math.min(x, image.naturalWidth - side)),
        y: Math.max(0, Math.min(y, image.naturalHeight - side)),
        side,
      };
      draw();
    }

    function setEditing(editing) {
      box.hidden = editor.hidden = !editing;
      toggle.setAttribute("aria-expanded", String(editing));
      toggle.textContent = editing ? "识别选区" : "调整取景";
      drag = null;
      draw();
    }

    toggle.onclick = () => {
      if (box.hidden) {
        setEditing(true);
        box.focus({ preventScroll: true });
      } else {
        setEditing(false);
        recognize(image, square);
      }
    };
    size.oninput = () => {
      const side = Math.min(image.naturalWidth, image.naturalHeight) * Number(size.value) / 100;
      const offset = (square.side - side) / 2;
      move(square.x + offset, square.y + offset, side);
    };
    box.onpointerdown = (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: square };
      box.setPointerCapture(event.pointerId);
    };
    box.onpointermove = (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      const scale = displayScale();
      move(drag.origin.x + (event.clientX - drag.x) / scale,
        drag.origin.y + (event.clientY - drag.y) / scale);
    };
    box.onlostpointercapture = () => { drag = null; };
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    box.onkeydown = (event) => {
      if (!Object.hasOwn(directions, event.key)) return;
      event.preventDefault();
      const [dx, dy] = directions[event.key];
      const step = square.side * (event.shiftKey ? .1 : .025);
      move(square.x + dx * step, square.y + dy * step);
    };
    new ResizeObserver(draw).observe(frame);

    return (nextImage, adjustable = false) => {
      image = nextImage;
      square = image ? initialSquare(image) : null;
      size.value = 100;
      toggle.hidden = !adjustable;
      setEditing(false);
      return square;
    };
  }

  function topicFor(role) {
    const { cast, work } = window.RoamData;
    const series = work(role.work);
    if (!series) return null;
    const match = cast?.find((person) => person.work === role.work &&
      (person.name === role.name || person.id === role.person));
    // 富冈义勇 has a curated profile in the site character topics.
    const person = match?.id || (role.work === "kimetsu" && role.id === "giyu" ? "giyu" : "");
    const query = new URLSearchParams({ panel: "cast" });
    if (person) query.set("person", person);
    return {
      href: "../index.html#/work/" + role.work + "?" + query,
      person,
      text: person ? "打开" + role.name + "专题 ↗" : "查看《" + series.title + "》人物 ↗",
    };
  }

  function drawCurve(canvas, history, fields, bestEpoch, accuracy) {
    const context = canvas.getContext("2d");
    const { width, height } = canvas;
    const left = 42, right = width - 12, top = 14, bottom = height - 29;
    const first = history[0].epoch, last = history.at(-1).epoch;
    const high = accuracy ? 1 : Math.max(1, Math.ceil(Math.max(...history.flatMap((row) => fields.map((field) => row[field])))));
    const x = (epoch) => left + (right - left) * (epoch - first) / Math.max(1, last - first);
    const y = (value) => bottom - (bottom - top) * value / high;

    context.font = `14px ${getComputedStyle(canvas).fontFamily}`;
    context.fillStyle = "#5f6764";
    context.strokeStyle = "#e6e1dc";
    context.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const value = (high * i) / 4;
      const line = y(value);
      context.beginPath();
      context.moveTo(left, line);
      context.lineTo(right, line);
      context.stroke();
      context.fillText(accuracy ? Math.round(value * 100) + "%" : String(value), 0, line + 4);
    }
    context.fillText("第 " + first + " 轮", left, height - 6);
    if (last !== first) {
      context.textAlign = "right";
      context.fillText("第 " + last + " 轮", right, height - 6);
      context.textAlign = "left";
    }

    if (history.some(({ epoch }) => epoch === bestEpoch)) {
      context.strokeStyle = "#b7b6aa";
      context.setLineDash([4, 4]);
      context.beginPath();
      context.moveTo(x(bestEpoch), top);
      context.lineTo(x(bestEpoch), bottom);
      context.stroke();
      context.setLineDash([]);
    }

    for (const [index, field] of fields.entries()) {
      context.strokeStyle = index === 0 ? "#a8422d" : "#345c61";
      context.lineWidth = 2.3;
      context.beginPath();
      context.moveTo(x(first), y(history[0][field]));
      for (const row of history.slice(1)) context.lineTo(x(row.epoch), y(row[field]));
      context.stroke();
      if (history.length === 1) {
        context.fillStyle = context.strokeStyle;
        context.beginPath();
        context.arc(x(first), y(history[0][field]), 3, 0, 2 * Math.PI);
        context.fill();
      }
    }
  }

  function showTraining(data) {
    const { counts, bestEpoch, validationAccuracy } = data;
    const evaluation = data.browserEvaluation || data.evaluation;
    const metrics = [];
    const train = counts.train + (data.unfamiliarCounts?.train || 0);
    if (Number.isInteger(train) && train > 0) metrics.push(["训练用图", train + " 张"]);
    function addScore(label, value, total) {
      if (Number.isInteger(value) && Number.isInteger(total) && total > 0)
        metrics.push([label, `${value} / ${total}`]);
    }
    if (evaluation) {
      const { known, top1, confirmed, unfamiliar, rejected } = evaluation;
      addScore("首选命中", top1, known);
      addScore("通过确认阈值", confirmed, known);
      addScore("陌生图拒识", rejected, unfamiliar);
    } else addScore("独立测试命中", data.testCorrect, counts.test);
    $("character-metrics").replaceChildren(...metrics.map(([label, value]) => {
      const stat = document.createElement("div");
      const name = document.createElement("dt"), number = document.createElement("dd");
      name.textContent = label;
      number.textContent = value;
      stat.append(name, number);
      return stat;
    }));
    const history = Array.isArray(data.history) ? data.history.filter((row) =>
      row && ["epoch", "trainAccuracy", "validationAccuracy", "trainLoss", "validationLoss"].every(
        (key) => Number.isFinite(row[key]),
      ),
    ) : [];
    const summary = [data.architecture === "mobilenet-v3" ? "MobileNet V3" : "CNN"];
    if (data.browserEvaluation) summary.push("浏览器模型测试");
    if (Number.isInteger(counts.validation)) summary.push(`验证图 ${counts.validation} 张`);
    if (Number.isInteger(data.runs) && data.runs > 1) summary.push("比较了 " + data.runs + " 种训练方案");
    if (Number.isInteger(data.folds)) summary.push("用 " + data.folds + " 折验证选择特征和阈值");
    if (Number.isInteger(bestEpoch)) summary.push("选用第 " + bestEpoch + " 轮权重");
    if (Number.isFinite(validationAccuracy)) summary.push("验证准确率 " + scoreText(validationAccuracy));
    $("character-selection").textContent = summary.join(" · ");
    $("character-selection").hidden = false;
    if (!history.length) return;
    drawCurve($("character-accuracy"), history, ["trainAccuracy", "validationAccuracy"], bestEpoch, true);
    drawCurve($("character-loss"), history, ["trainLoss", "validationLoss"], bestEpoch, false);
    $("character-curves").hidden = false;
  }

  async function start() {
    const input = $("character-image");
    const frame = $("character-frame");
    const preview = $("character-preview");
    const placeholder = $("character-placeholder");
    const caption = $("character-caption");
    const result = $("character-prediction");
    const ranking = $("character-ranking");
    const candidates = $("character-candidates") || ranking;
    const sampleVerdict = $("character-sample-verdict");
    const sampleLabel = $("character-sample-label");
    const sampleMatch = $("character-sample-match");
    const samples = $("character-samples");
    const workFilter = $("character-work");
    const topic = $("character-topic");
    const lookup = $("character-lookup");
    const lookupHref = lookup.getAttribute("href");
    const source = $("character-source");
    const predictedWork = $("character-predicted-work");
    const feedback = $("character-file-feedback");
    const origin = $("character-model-origin");
    const hint = $("character-result-hint");
    const ai = $("character-ai"), aiButton = $("character-ai-read");
    const aiHeading = $("character-ai-heading"), aiContext = $("character-ai-context");
    const aiStatus = $("character-ai-status"), aiAnswer = $("character-ai-answer");
    const bundle = window.RoamCharacterPackage.read();
    let data;
    try {
      if (bundle) data = { ...bundle.metrics, classes: bundle.classes, samples: [] };
      else {
        const response = await fetch(asset("manifest.json"), { cache: "no-store" });
        if (!response.ok) throw new Error();
        data = await response.json();
        if (!data.classes?.length || !Array.isArray(data.samples)) throw new Error();
      }
    } catch {
      result.textContent = "暂未读到角色模型";
      placeholder.textContent = "重新打开本地预览后可重试";
      origin.textContent = "本机模型暂未加载";
      return;
    }

    origin.textContent = bundle ? "你导入的自训模型 · 本机运行" :
      data.architecture === "mobilenet-v3" ? "本站角色模型 · 本机运行" : "本站自训模型 · 本机运行";
    const knownRoles = data.classes.filter((role) => role.id !== data.rejectId);
    const roles = new Map(knownRoles.map((role) => [role.id, role]));
    const classes = data.classes.some(({ id }) => id === data.rejectId) || !data.rejectId
      ? data.classes : [...data.classes, { id: data.rejectId }];
    const works = new Set(knownRoles.map((role) => role.work || role.title).filter(Boolean));
    const entry = new URLSearchParams(location.search);
    const requestedWork = entry.get("work");
    const requestedPerson = entry.get("person");
    const originRole = knownRoles.find((role) =>
      role.work === requestedWork && role.person === requestedPerson);
    const originTopic = originRole && topicFor(originRole);
    if (originTopic) {
      const returnLink = $("character-return");
      returnLink.href = originTopic.href;
      returnLink.textContent = originTopic.person
        ? "返回" + originRole.name + "专题 ↗"
        : "返回作品人物 ↗";
      returnLink.hidden = false;
    }
    const coverage = $("character-coverage");
    coverage.textContent = "分类模型 · " + roles.size + " 个角色" + (works.size ? " · " + works.size + " 部作品" : "");
    coverage.hidden = false;

    const canvas = document.createElement("canvas");
    // Match the intermediate portrait size in train_characters.py.
    canvas.width = canvas.height = 320;
    const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    let request = 0, objectURL, engine, bundleSent = false, running, queued;
    let aiInfo, aiRole, pending, selected, activeSample;
    let lastScores, unconfirmed;
    const referenceEnabled = !bundle && data.architecture === "mobilenet-v3";
    const references = window.RoamCharacterReferencePanel.mount($("characters"), {
      work: requestedWork,
      enabled: referenceEnabled,
      onScope() { if (lastScores) showScores(lastScores); },
      onCandidates(count, comparing) {
        if (!lastScores || selected) return;
        result.toggleAttribute("data-pending", comparing);
        const next = comparing ? "正在对照参考图…" : count ? "找到相近参考图" : unconfirmed;
        if (!comparing && result.textContent !== next) window.RoamPageMotion.text(result);
        result.textContent = next;
        hint.hidden = comparing || count > 0 || ranking.childElementCount === 0;
      },
    });
    const setFraming = framingControls(frame, preview, (image, square) => classify(image, square, ++request));

    function clearIntroduction() {
      pending?.abort();
      pending = null;
      aiRole = null;
      ai.hidden = true;
      delete ai.dataset.state;
      delete aiStatus.dataset.pending;
      aiStatus.textContent = "";
      aiAnswer.replaceChildren();
    }

    function status(message, running = false) {
      lastScores = null;
      references.clear();
      selected = null;
      clearIntroduction();
      result.textContent = message;
      result.toggleAttribute("data-pending", running);
      hint.hidden = true;
      candidates.hidden = true;
      sampleVerdict.hidden = true;
      ranking.replaceChildren();
      topic.hidden = true;
      predictedWork.hidden = true;
      lookup.href = lookupHref;
    }

    function offerIntroduction(role, recognized) {
      const id = request;
      aiInfo ||= fetch(aiEndpoint, { cache: "no-store", signal: AbortSignal.timeout(6000) })
        .then((response) => response.ok ? response.json() : null).catch(() => null);
      aiInfo.then((info) => {
        if (!info) aiInfo = null;
        if (id !== request || selected !== role || (info && info.roles?.[role.id] !== role.name)) return;
        aiRole = role;
        aiContext.textContent = "根据" + role.name + "的公开设定整理";
        aiButton.textContent = recognized ? "解读角色" : "解读候选";
        aiButton.removeAttribute("aria-disabled");
        aiButton.hidden = !info?.available;
        aiStatus.textContent = info?.available ? "" : "武大 AI 暂时不可用，可打开人物专题。";
        ai.hidden = false;
      });
    }

    aiButton.onclick = async () => {
      if (!aiRole || pending) return;
      const controller = new AbortController();
      pending = controller;
      aiButton.setAttribute("aria-disabled", "true");
      aiButton.hidden = true;
      ai.dataset.state = "pending";
      aiStatus.dataset.pending = "";
      aiStatus.textContent = "正在整理角色介绍…";
      aiHeading.focus({ preventScroll: true });
      aiAnswer.replaceChildren();
      try {
        const response = await fetch(aiEndpoint, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: aiRole.id }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]) });
        const data = await response.json().catch(() => null);
        if (!response.ok || typeof data?.summary !== "string") throw new Error(data?.error || "暂时无法读取解读结果");
        if (pending !== controller) return;
        const introduction = document.createElement("p");
        introduction.textContent = data.summary;
        aiStatus.textContent = "";
        aiAnswer.append(introduction);
        if (typeof data.model === "string" && data.model) {
          const source = document.createElement("p");
          source.className = "ai-response-meta";
          source.textContent = "模型 · " + data.model;
          aiAnswer.append(source);
        }
        ai.dataset.state = "ready";
        window.RoamPageMotion.reveal(aiAnswer, { scope: "panel", distance: 6, duration: 200 });
      } catch (error) {
        if (pending === controller) {
          ai.dataset.state = "error";
          aiStatus.textContent = error.name === "TimeoutError" ? "等待回复超时，可以再试一次。" : error.message;
          aiButton.textContent = "重新解读";
          aiButton.hidden = false;
        }
      } finally {
        if (pending === controller) {
          pending = null;
          delete aiStatus.dataset.pending;
          aiButton.removeAttribute("aria-disabled");
        }
      }
    };

    function selectCandidate(role, recognized, button) {
      if (selected === role) return;
      selected = role;
      clearIntroduction();
      ranking.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      const qualifier = recognized ? "最相近 · " : "候选 · ";
      result.textContent = qualifier + role.name;
      predictedWork.hidden = !role.title;
      predictedWork.textContent = role.title;
      if (!bundle) lookup.href = lookupHref + "&" + new URLSearchParams({ q: role.name });
      const destination = topicFor(role);
      topic.hidden = !destination;
      if (destination) {
        topic.href = destination.href;
        topic.textContent = recognized ? destination.text : "查看候选角色资料 ↗";
      }
      if (!bundle) offerIntroduction(role, recognized);
    }

    function showScores(scores) {
      if (!Array.isArray(scores) || scores.length !== classes.length ||
          scores.some((score) => !Number.isFinite(score))) {
        status("模型结果暂时无法读取，可以重新选图");
        return;
      }
      lastScores = scores;
      selected = null;
      clearIntroduction();
      hint.hidden = true;
      topic.hidden = true;
      predictedWork.hidden = true;
      lookup.href = lookupHref;
      const top = classes
        .map((role, index) => ({ ...role, score: scores[index] }))
        .sort((a, b) => b.score - a.score);
      const best = top[0];
      const hit = activeSample?.id === best.id;
      const gap = best.score - (top[1]?.score || 0);
      const thresholds = data.thresholds || { score: .58, gap: .10 };
      const recognized = best.id !== data.rejectId && references.includes(best) &&
        best.score >= thresholds.score && gap >= thresholds.gap &&
        (!referenceEnabled || !objectURL) &&
        (!activeSample || hit);
      const visible = top.filter((role) => roles.has(role.id) && references.includes(role)).slice(0, 5);
      result.removeAttribute("data-pending");
      ranking.replaceChildren(...visible.map((role) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "character-candidate";
        button.setAttribute("aria-pressed", "false");
        button.onclick = () => selectCandidate(role, role === best && recognized, button);
        const row = document.createElement("span");
        row.className = "land-rank-label";
        const name = document.createElement("span");
        name.textContent = role.name;
        const score = document.createElement("span");
        score.textContent = scoreText(role.score);
        row.append(name, score);
        const rail = document.createElement("span");
        rail.className = "land-score-rail";
        rail.setAttribute("aria-hidden", "true");
        const fill = document.createElement("span");
        fill.style.width = score.textContent;
        rail.append(fill);
        button.append(row, rail);
        item.append(button);
        return item;
      }));
      candidates.open = recognized;
      if (recognized) {
        selectCandidate(best, true, ranking.querySelector("button"));
      } else {
        unconfirmed = best.id === data.rejectId || !visible.length ? "暂未认出角色" :
          gap < thresholds.gap ? "候选得分接近，暂未确认" : "暂未确认角色";
        result.textContent = unconfirmed;
        hint.textContent = activeSample ? "可对照下方样本标注和相近候选。" :
          "试试调整取景，只保留一位人物。";
        hint.hidden = !visible.length;
      }
      if (activeSample) {
        sampleLabel.textContent = activeSample.name;
        sampleMatch.textContent = hit ? "首选命中" : "首选未命中";
        sampleVerdict.dataset.hit = String(hit);
        sampleVerdict.hidden = false;
      }
      candidates.hidden = !visible.length;
      window.RoamPageMotion.reveal(candidates, { scope: "panel", distance: 5, duration: 185 });
    }

    function worker() {
      if (engine) return engine;
      const thread = new Worker(new URL("../remote-sensing/inference-worker.js", base));
      engine = thread;
      thread.onmessage = ({ data: message }) => {
        if (engine !== thread || message.id !== running) return;
        running = null;
        if (message.error) bundleSent = false;
        if (message.id === request) {
          if (message.error) status("模型暂未加载成功，可以重新选图");
          else {
            showScores(message.scores);
            references.update(message.features, message.profile);
          }
        }
        dispatchFrame();
      };
      thread.onerror = () => {
        if (engine !== thread) return;
        const failed = running;
        thread.terminate();
        engine = null;
        running = null;
        bundleSent = false;
        if (failed === request) status("本次识别没有完成，可以重新选图");
        dispatchFrame();
      };
      return thread;
    }

    function dispatchFrame() {
      if (running != null || !queued) return;
      const { id, pixels } = queued;
      queued = null;
      if (id !== request) return;
      try {
        references.prepare(pixels);
        worker().postMessage({
          id, architecture: bundle ? "custom-characters" : "characters",
          pixels: pixels.buffer, sourceSize: canvas.width, includeFeatures: !bundle,
          ...(bundle && !bundleSent ? { bundle } : {}),
        }, [pixels.buffer]);
        running = id;
        bundleSent = Boolean(bundle);
      } catch {
        status("本次识别没有完成，可以重新选图");
      }
    }

    function classify(image, { x, y, side }, id) {
      queued = null;
      status("正在识别…", true);
      try {
        context.fillStyle = "#e9e7e2";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, x, y, side, side, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        if (objectURL && nearlySolid(pixels)) {
          status("选区几乎是纯色，试试框住人物");
          return;
        }
        queued = { id, pixels };
        dispatchFrame();
      } catch {
        status("本次识别没有完成，可以重新选图");
      }
    }

    let imageRead = 0;
    async function open(url, title, sample, fromFile = false) {
      imageRead++;
      const id = ++request;
      queued = null;
      if (objectURL) URL.revokeObjectURL(objectURL);
      objectURL = fromFile ? url : null;
      activeSample = roles.get(sample?.class);
      setFraming(null);
      feedback.hidden = true;
      caption.textContent = title;
      const original = window.Roam.safeURL(sample?.source);
      source.hidden = original === "#/sources";
      if (!source.hidden) source.href = original;
      for (const button of samples.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button.dataset.sample === sample?.file));
      }
      placeholder.textContent = "正在打开角色画面…";
      placeholder.hidden = false;
      preview.hidden = true;
      status("正在识别…", true);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        if (id !== request) return;
        preview.src = url;
        preview.alt = title;
        preview.hidden = false;
        window.RoamPageMotion.reveal(preview, { distance: 4, duration: 210 });
        placeholder.hidden = true;
        classify(image, setFraming(image, fromFile), id);
      } catch {
        if (id !== request) return;
        placeholder.textContent = "无法读取图片";
        status("请试试另一张画面");
      }
    }

    const examples = data.samples.filter((sample) => roles.has(sample.class) && sample.file);
    const trySample = $("character-try-sample");
    trySample.hidden = !examples.length;
    trySample.disabled = !examples.length;
    const chooser = $("character-examples"), report = $("character-training");
    report.hidden = !data.counts;
    let trainingReady = false;
    report.ontoggle = () => {
      if (report.open && !trainingReady) {
        trainingReady = true;
        showTraining(data);
      }
    };
    function showChooser(visible) {
      chooser.hidden = !visible;
      trySample.setAttribute("aria-expanded", String(visible));
      if (visible) window.RoamPageMotion.reveal(chooser, { distance: 6, duration: 195 });
    }
    const totals = new Map();
    const indices = new Map();
    const exampleWorks = new Map();
    for (const sample of examples) {
      totals.set(sample.class, (totals.get(sample.class) || 0) + 1);
      const role = roles.get(sample.class);
      exampleWorks.set(role.work, role.title);
    }
    function showResult() {
      const heading = $("character-result-heading");
      const top = heading.getBoundingClientRect().top;
      if (top < 0 || top > innerHeight - 100) {
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: "start", behavior: window.Roam.motion.matches ? "instant" : "smooth" });
      }
    }
    const sampleButtons = examples.map((sample) => {
      const role = roles.get(sample.class);
      const index = (indices.get(sample.class) || 0) + 1;
      indices.set(sample.class, index);
      const label = role.name + (totals.get(sample.class) > 1 ? " · 图 " + index : "");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "land-sample";
      button.dataset.character = sample.class;
      button.dataset.sample = sample.file;
      button.dataset.work = role.work;
      button.dataset.variant = String(index);
      button.dataset.search = (role.name + " " + role.title).normalize("NFKC").toLowerCase();
      button.setAttribute("aria-pressed", "false");
      const image = document.createElement("img");
      image.src = asset(sample.file);
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      const text = document.createElement("span");
      text.textContent = label;
      button.append(image, text);
      button.onclick = (event) => {
        open(asset(sample.file), "识图示例 · " + label, sample);
        if (event.isTrusted) {
          showChooser(false);
          $("character-result-heading").focus({ preventScroll: true });
          showResult();
        }
      };
      return button;
    }).sort((first, second) => Number(first.dataset.variant) - Number(second.dataset.variant));
    samples.replaceChildren(...sampleButtons);
    const sampleQuery = $("character-example-query"), moreSamples = $("character-samples-more");
    const batchSize = 8;
    let sampleLimit = batchSize;
    function showSamples() {
      const query = sampleQuery.value.trim().normalize("NFKC").toLowerCase();
      let count = 0;
      for (const button of sampleButtons) {
        const match = (!workFilter.value || button.dataset.work === workFilter.value) && button.dataset.search.includes(query);
        if (match) count++;
        button.hidden = !match || count > sampleLimit;
      }
      $("character-example-empty").hidden = count > 0;
      moreSamples.hidden = sampleLimit >= count;
    }
    sampleQuery.oninput = workFilter.onchange = () => {
      sampleLimit = batchSize;
      showSamples();
    };
    moreSamples.onclick = () => {
      const previous = new Set(sampleButtons.filter((button) => !button.hidden));
      sampleLimit += batchSize;
      showSamples();
      sampleButtons.find((button) => !button.hidden && !previous.has(button))?.focus({ preventScroll: true });
    };
    if (exampleWorks.size > 1) {
      workFilter.replaceChildren(new Option("全部作品", ""), ...Array.from(
        exampleWorks, ([id, title]) => new Option(title, id),
      ));
      if (exampleWorks.has(requestedWork)) workFilter.value = requestedWork;
      $("character-work-filter").hidden = false;
    }
    if (examples.length) showSamples();
    trySample.onclick = () => {
      showChooser(chooser.hidden);
      if (!chooser.hidden) samples.querySelector("button:not([hidden])")?.focus({ preventScroll: true });
    };
    async function openFile(file, title = file.name) {
      const attempt = ++imageRead;
      try {
        const { source } = await window.RoamImageInput.check(file, { maxMB: 25, maxPixels: 32_000_000 });
        if (attempt === imageRead) open(URL.createObjectURL(source), title, null, true);
      } catch (error) {
        if (attempt !== imageRead) return;
        feedback.textContent = error.message || "无法读取图片";
        feedback.hidden = false;
      }
    }
    input.onchange = () => {
      const file = input.files[0];
      input.value = "";
      if (file) openFile(file);
    };
    document.addEventListener("paste", (event) => {
      if ($("characters").hidden) return;
      const picture = Array.from(event.clipboardData?.files || []).find((item) => formats.has(item.type));
      if (!picture) return;
      event.preventDefault();
      openFile(picture, "粘贴的角色截图");
    });
    frame.ondragover = (event) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      frame.dataset.dragging = "true";
    };
    frame.ondragleave = (event) => {
      if (!frame.contains(event.relatedTarget)) delete frame.dataset.dragging;
    };
    frame.ondrop = (event) => {
      delete frame.dataset.dragging;
      const file = event.dataTransfer.files[0];
      if (!file) return;
      event.preventDefault();
      openFile(file);
    };
    input.disabled = false;
    const first = requestedWork && requestedPerson && sampleButtons.find((button) => {
      const role = roles.get(button.dataset.character);
      return role.work === requestedWork && role.person === requestedPerson;
    });
    if (first) first.click();
    else {
      placeholder.textContent = "角色截图会显示在这里";
      status("选一张截图开始");
    }
    return { openFile };
  }

  window.RoamCharacterRecognition = { start };
})();
