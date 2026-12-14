/* Run the separately trained character classifier in the shared image worker. */
(() => {
  "use strict";
  const base = new URL("./", document.currentScript.src);
  const asset = (filename) => new URL("data/" + filename, base).href;
  const $ = (id) => document.getElementById(id);
  const formats = new Set(["image/jpeg", "image/png", "image/webp"]);
  const scoreText = (score) => (score * 100).toFixed(1) + "%";
  const aiEndpoint = "/api/character-ai";
  const modelTimeout = 30000;

  function initialSquare(image) {
    const { naturalWidth: width, naturalHeight: height } = image;
    const side = Math.min(width, height);
    const top = height >= width * 1.4 ? .1 : .5;
    return { x: (width - side) / 2, y: (height - side) * top, side };
  }
  const sameSquare = (a, b) => a.x === b.x && a.y === b.y && a.side === b.side;

  function nearlySolid(pixels) {
    // A stray pixel (including the top-left one) must not turn a blank crop into a portrait.
    const count = pixels.length / 4;
    let red = 0, green = 0, blue = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      red += pixels[i];
      green += pixels[i + 1];
      blue += pixels[i + 2];
    }
    red /= count;
    green /= count;
    blue /= count;
    let distinct = 0;
    const noiseLimit = Math.floor(count / 1000);
    for (let i = 0; i < pixels.length; i += 4) {
      const delta = Math.abs(pixels[i] - red) + Math.abs(pixels[i + 1] - green) + Math.abs(pixels[i + 2] - blue);
      if (delta > 24 && ++distinct > noiseLimit) return false;
    }
    return true;
  }

  function framingControls(frame, preview, { recognize, organize }) {
    const box = $("character-framing");
    const toggle = $("character-edit");
    const cancel = $("character-cancel-edit");
    const exportCrop = $("character-organize-crop");
    const editor = $("character-editor");
    const size = $("character-size");
    const sizeLabel = $("character-size-value");
    const reset = $("character-reset-framing");
    const pickHint = $("character-pick-hint");
    const previousCrop = $("character-previous-crop");
    const restore = $("character-restore-crop");
    let image, applied, draft, drag, lastCrop, adjustable, quickPick, confirmed, reviewingPrevious;
    const corners = { nw: [-1, -1], ne: [1, -1], sw: [-1, 1], se: [1, 1] };

    function imagePlacement() {
      const { naturalWidth, naturalHeight } = image;
      const scale = Math.min(preview.clientWidth / naturalWidth, preview.clientHeight / naturalHeight);
      return {
        scale,
        left: (preview.clientWidth - naturalWidth * scale) / 2,
        top: (preview.clientHeight - naturalHeight * scale) / 2,
      };
    }
    const shortSide = () => Math.min(image.naturalWidth, image.naturalHeight);

    function reflectSize() {
      if (!draft) return;
      const percent = Math.round(draft.side / shortSide() * 100);
      size.value = String(percent);
      if (sizeLabel.textContent !== `${percent}%`) {
        sizeLabel.textContent = `${percent}%`;
        size.setAttribute("aria-valuetext", sizeLabel.textContent);
      }
      reset.disabled = sameSquare(initialSquare(image), draft);
    }

    function draw() {
      if (!image || box.hidden || !preview.clientWidth) return;
      const square = draft || applied;
      const { scale, left, top } = imagePlacement();
      box.style.left = left + square.x * scale + "px";
      box.style.top = top + square.y * scale + "px";
      box.style.width = box.style.height = square.side * scale + "px";
    }

    function move(x, y, side = draft.side) {
      draft = {
        x: Math.max(0, Math.min(x, image.naturalWidth - side)),
        y: Math.max(0, Math.min(y, image.naturalHeight - side)),
        side,
      };
      reflectSize();
      draw();
    }

    function render() {
      const editing = Boolean(draft);
      const showsCrop = adjustable && applied.side < Math.max(image.naturalWidth, image.naturalHeight) * .86;
      box.hidden = !(editing || showsCrop);
      box.tabIndex = editing ? 0 : -1;
      if (editing) box.removeAttribute("aria-hidden");
      else box.setAttribute("aria-hidden", "true");
      box.toggleAttribute("data-editing", editing);
      frame.toggleAttribute("data-pick-character", quickPick || editing);
      editor.hidden = cancel.hidden = !editing;
      exportCrop.hidden = editing || !confirmed;
      pickHint.hidden = !quickPick || editing;
      previousCrop.hidden = !editing;
      restore.hidden = editing || !lastCrop;
      restore.textContent = reviewingPrevious ? "回到刚才的取景" : "回到上一处取景";
      toggle.setAttribute("aria-expanded", String(editing));
      toggle.textContent = editing ? "识别选区" : "调整取景";
      draw();
    }

    function beginEdit() {
      draft = applied;
      reflectSize();
      render();
      box.focus({ preventScroll: true });
    }

    function endEdit() {
      draft = drag = null;
      render();
    }

    function apply(square, reviewing = false) {
      const changed = !sameSquare(square, applied);
      if (changed) {
        lastCrop = applied;
        applied = reviewing ? square : { ...square, submitted: !sameSquare(square, initialSquare(image)) };
        reviewingPrevious = reviewing && !reviewingPrevious;
      }
      confirmed = true;
      endEdit();
      if (changed) recognize(image, applied);
    }

    toggle.onclick = () => draft ? apply(draft) : beginEdit();
    restore.onclick = () => {
      if (lastCrop && !draft) apply(lastCrop, true);
    };
    cancel.onclick = () => {
      endEdit();
      toggle.focus({ preventScroll: true });
    };
    reset.onclick = () => {
      if (!draft) return;
      const { x, y, side } = initialSquare(image);
      move(x, y, side);
      box.focus({ preventScroll: true });
    };
    exportCrop.onclick = () => {
      const photo = image, square = applied;
      organize(photo, square, exportCrop, () => image === photo && applied === square && !draft);
    };
    frame.parentElement.addEventListener("keydown", (event) => {
      if (!draft || event.key !== "Escape") return;
      event.preventDefault();
      cancel.click();
    });
    preview.addEventListener("click", (event) => {
      if (!quickPick && !draft) return;
      const { scale, left, top } = imagePlacement();
      const rect = preview.getBoundingClientRect();
      const x = (event.clientX - rect.left - left) / scale;
      const y = (event.clientY - rect.top - top) / scale;
      if (x < 0 || x > image.naturalWidth || y < 0 || y > image.naturalHeight) return;
      const starting = !draft;
      if (starting) beginEdit();
      const side = starting && applied.side === shortSide() ? shortSide() / 2 : draft.side;
      move(x - side / 2, y - side / 2, side);
    });
    size.oninput = () => {
      const side = shortSide() * Number(size.value) / 100;
      const offset = (draft.side - side) / 2;
      move(draft.x + offset, draft.y + offset, side);
    };
    box.onpointerdown = (event) => {
      if (!draft || !event.isPrimary || event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: draft,
        scale: imagePlacement().scale, corner: corners[event.target.dataset.cropCorner] };
      event.preventDefault();
      box.setPointerCapture(event.pointerId);
      box.focus({ preventScroll: true });
    };
    box.onpointermove = (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      const { origin, scale, corner } = drag;
      const x = (event.clientX - drag.x) / scale;
      const y = (event.clientY - drag.y) / scale;
      if (!corner) return move(origin.x + x, origin.y + y);
      const [horizontal, vertical] = corner;
      const anchorX = origin.x + (horizontal < 0 ? origin.side : 0);
      const anchorY = origin.y + (vertical < 0 ? origin.side : 0);
      const available = Math.min(horizontal < 0 ? anchorX : image.naturalWidth - anchorX,
        vertical < 0 ? anchorY : image.naturalHeight - anchorY);
      const change = Math.abs(x) >= Math.abs(y) ? x * horizontal : y * vertical;
      const smallest = shortSide() * Number(size.min) / 100;
      const side = Math.min(available, Math.max(smallest, origin.side + change));
      move(anchorX - (horizontal < 0 ? side : 0), anchorY - (vertical < 0 ? side : 0), side);
    };
    box.onlostpointercapture = () => { drag = null; };
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    box.onkeydown = (event) => {
      if (!draft || !Object.hasOwn(directions, event.key)) return;
      event.preventDefault();
      const [dx, dy] = directions[event.key];
      const step = draft.side * (event.shiftKey ? .1 : .025);
      move(draft.x + dx * step, draft.y + dy * step);
    };
    new ResizeObserver(draw).observe(frame);

    return (nextImage, canAdjust = false) => {
      image = nextImage;
      applied = image ? initialSquare(image) : null;
      lastCrop = null;
      confirmed = reviewingPrevious = false;
      adjustable = Boolean(image && canAdjust);
      quickPick = adjustable && image.naturalWidth >= 1.35 * image.naturalHeight;
      toggle.hidden = !adjustable;
      if (adjustable) size.min = String(Math.min(30, Math.max(12, Math.ceil(9600 / shortSide()))));
      endEdit();
      return applied;
    };
  }

  function topicFor(role) {
    const { cast, work } = window.RoamData;
    const topic = work(role.work);
    const series = topic || window.Roam.contentWork(role.work);
    if (!series) return null;
    const map = "../index.html#/map?" + new URLSearchParams({ city: "all", work: role.work });
    if (!topic) return {
      href: "../index.html#/discover?" + new URLSearchParams({ mode: "characters", q: role.name }),
      map,
      text: "查看" + role.name + "的人物资料 ↗",
    };
    const match = cast?.find((person) => person.work === role.work &&
      (person.name === role.name || person.id === role.person));
    const spotlight = window.RoamData.spotlights?.find((item) => item.work === role.work && item.person === role.person);
    const person = match?.id || spotlight?.person || "";
    const query = new URLSearchParams({ panel: "cast" });
    if (person) query.set("person", person);
    return {
      href: "../index.html#/work/" + role.work + "?" + query,
      map,
      person,
      text: person ? "打开" + role.name + "专题 ↗" : "查看《" + series.title + "》人物 ↗",
    };
  }

  function catalogueRole(id) {
    const { cast, birthdays } = window.RoamData;
    const person = cast?.find((entry) => entry.id === id) || birthdays.find((entry) => entry.id === id);
    const work = person && window.Roam.contentWork(person.work);
    return work ? { id, name: person.name, title: work.title, work: person.work, person: id, source: person.source } : null;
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
    const review = data.groupedReview;
    const metrics = [];
    const train = counts.train + (data.unfamiliarCounts?.train || 0);
    if (Number.isInteger(train) && train > 0) metrics.push(["训练用图", train + " 张"]);
    function addScore(label, value, total) {
      if (Number.isInteger(value) && Number.isInteger(total) && total > 0)
        metrics.push([label, `${value} / ${total}`]);
    }
    if (review) {
      const { known, top1, confirmed, unfamiliar, rejected } = review;
      addScore("首选命中", top1, known);
      addScore("复核后认对", confirmed, known);
      addScore("陌生图拒识", rejected, unfamiliar);
    } else addScore("测试集命中", data.testCorrect, counts.test);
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
    if (review) summary.push("浏览器模型复测");
    if (Number.isInteger(counts.validation)) summary.push(`验证图 ${counts.validation} 张`);
    if (Number.isInteger(data.runs) && data.runs > 1) summary.push("比较了 " + data.runs + " 种训练方案");
    if (Number.isInteger(data.folds)) summary.push("用 " + data.folds + " 折验证选择特征和阈值");
    if (Number.isInteger(bestEpoch)) summary.push("选用第 " + bestEpoch + " 轮权重");
    if (Number.isFinite(validationAccuracy)) summary.push("验证准确率 " + scoreText(validationAccuracy));
    $("character-selection").textContent = summary.join(" · ");
    $("character-selection").hidden = false;
    if (review) {
      const { groups, images, known, top3, confirmed, wrong, unfamiliar, rejected } = review;
      const note = document.createElement("p");
      note.className = "character-test-scope";
      note.textContent = `训练用图包括 ${counts.train} 张角色图和 ${data.unfamiliarCounts.train} 张陌生图。` +
        `复测从 ${images} 张原图中截取了 ${known + unfamiliar} 个画面，按来源分为 ${groups} 组。`;
      const results = document.createElement("p");
      results.className = "character-test-scope";
      results.textContent = `有 ${known} 个画面包含模型学过的角色，正确角色有 ${top3} 次进入前三。` +
        `用左右翻转的画面复核后，模型认对 ${confirmed} 次，认错 ${wrong} 次，另有 ${known - confirmed - wrong} 次未确认。` +
        `${unfamiliar} 个陌生画面中有 ${unfamiliar - rejected} 个被误认。`;
      $("character-selection").before(note, results);
    }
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
    const resultHeading = $("character-result-heading");
    const ranking = $("character-ranking");
    const candidates = $("character-candidates") || ranking;
    const samples = $("character-samples");
    const workFilter = $("character-work");
    const topic = $("character-topic");
    const lookup = $("character-lookup");
    const lookupHref = lookup.getAttribute("href");
    const source = $("character-source");
    const predictedWork = $("character-predicted-work");
    const workMap = $("character-work-map");
    const feedback = $("character-file-feedback");
    const retry = $("character-retry-image");
    const comparisonNotice = $("character-comparison-notice");
    const comparisonStatus = $("character-comparison-status");
    const comparisonRetry = $("character-retry-comparison");
    const origin = $("character-model-origin");
    const hint = $("character-result-hint");
    const candidateTitle = $("character-candidate-title");
    const scoreNote = document.createElement("p");
    scoreNote.className = "character-result-hint";
    const restoreResult = document.createElement("button");
    restoreResult.type = "button";
    restoreResult.className = "lab-link";
    restoreResult.hidden = true;
    const ai = $("character-ai"), aiButton = $("character-ai-read");
    const aiHeading = $("character-ai-heading"), aiContext = $("character-ai-context");
    const aiStatus = $("character-ai-status"), aiAnswer = $("character-ai-answer");
    const bundle = window.RoamCharacterPackage.read();
    if (!bundle && window.RoamOptionalMedia?.importCharacterModel) {
      const panel = $("characters");
      delete panel.dataset.awaitingImage;
      panel.querySelector(".character-intake").hidden = true;
      panel.querySelector(".land-workbench").hidden = true;
      const options = document.createElement("div");
      options.className = "character-intake";
      options.innerHTML = '<a class="lab-button" href="../#/settings?panel=model">导入角色模型</a>' +
        '<a class="lab-link" href="../#/discover?mode=characters">按名字找角色</a>';
      origin.before(options);
      origin.textContent = "导入你训练的模型后，就能在这个浏览器里识别截图。";
      return;
    }
    const entry = new URLSearchParams(location.search);
    const requestedWork = entry.get("work");
    const requestedPerson = entry.get("person");
    const requestedTopic = window.RoamData.work(requestedWork);
    const requestedFrame = entry.get("frame") || "";
    const galleryFrame = !bundle && requestedTopic && /^[a-z\d][a-z\d_-]{0,100}\.(?:jpe?g|png|webp)$/i.test(requestedFrame)
      ? new URL("../../assets/media/" + requestedFrame, base).href : "";
    let data;
    try {
      if (bundle) data = { ...bundle.metrics, classes: bundle.classes, samples: [] };
      else {
        const response = await fetch(asset("manifest.json"), { cache: "no-store", signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error();
        data = await response.json();
        if (!Array.isArray(data.classes) || !data.classes.length || !Array.isArray(data.samples)) throw new Error();
      }
    } catch {
      delete $("characters").dataset.awaitingImage;
      result.textContent = "暂未读到角色模型";
      placeholder.textContent = "可点上方「重试」重新读取";
      origin.textContent = "浏览器模型暂未加载";
      return;
    }

    ranking.before(scoreNote);
    hint.after(restoreResult);
    const modelSource = bundle ? "导入模型 · 浏览器内推理" : "浏览器初筛";
    const resultLabel = bundle ? "导入模型结果" : "识别结果";
    origin.textContent = modelSource;
    const knownRoles = data.classes.filter((role) => role.id !== data.rejectId);
    const roles = new Map(knownRoles.map((role) => [role.id, role]));
    const classes = data.classes.some(({ id }) => id === data.rejectId) || !data.rejectId
      ? data.classes : [...data.classes, { id: data.rejectId }];
    const works = new Set(knownRoles.map((role) => role.work || role.title).filter(Boolean));
    const coverage = $("character-coverage");
    const localCoverage = $("character-local-coverage");
    coverage.textContent = (bundle ? "导入模型" : "浏览器模型") + "训练涵盖 " +
      (works.size ? `${works.size} 部作品、` : "") + `${roles.size} 位角色。`;
    if (data.groupedReview) coverage.textContent += "下方成绩只统计浏览器模型。";
    coverage.hidden = false;

    const canvas = document.createElement("canvas");
    // Match the intermediate portrait size in train_characters.py.
    canvas.width = canvas.height = 320;
    const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    let request = 0, objectURL, engine, bundleSent = false, running, queued, workerTimer;
    let aiInfo, aiRole, pending, selected, selectedKind, activeSample;
    let lastScores, lastReviewedIndex, modelCandidate, unconfirmed, primaryResult, summary;
    const referenceEnabled = !bundle && data.architecture === "mobilenet-v3";
    const modelLocation = window.RoamCharacterReference.localComparison ? "本机" : "本站";
    const references = window.RoamCharacterReferencePanel.mount($("characters"), {
      work: requestedWork,
      workTitle: requestedTopic?.title || knownRoles.find((role) => role.work === requestedWork)?.title,
      enabled: referenceEnabled,
      onScope() { if (lastScores) showScores(lastScores, lastReviewedIndex); },
      onCandidates(matches, { comparison, game, trainedRole, cropCandidate, nearDuplicate, trainedCoverage }) {
        if (!lastScores) return false;
        if (comparison === "ready") {
          localCoverage.hidden = !trainedCoverage;
          if (trainedCoverage)
            localCoverage.textContent = `${modelLocation}模型覆盖 ${trainedCoverage.roleCount} 位角色，使用 ${trainedCoverage.cropCount} 个训练取景。`;
        }
        const comparing = comparison === "pending";
        showComparison(comparison, matches.length || ranking.childElementCount);
        result.toggleAttribute("data-pending", comparing);
        if (!game && !comparing) {
          const findRole = id => id && (roles.get(id) || catalogueRole(id) || references.roleForModel(id));
          const trained = findRole(trainedRole);
          if (trained && references.includes(trained)) {
            setPrimaryResult(trained, "trained");
            return true;
          }
          if (nearDuplicate && modelCandidate && references.agrees(matches[0], modelCandidate)) {
            setPrimaryResult(modelCandidate, "reference");
            return true;
          }
          const possible = !nearDuplicate && findRole(cropCandidate);
          if (possible && references.includes(possible)) {
            setPrimaryResult(possible, "crop");
            return false;
          }
        }
        if (game) candidates.open = false;
        const next = game ? "游戏造型 · " + matches[0].name : comparing ? "正在比对角色…"
          : nearDuplicate ? "参考图吻合 · " + matches[0].name
          : comparison === "unavailable" || trainedRole !== undefined || matches.length ? "暂未确认角色" : unconfirmed.text;
        let guidance = comparing || matches.length || !ranking.childElementCount ? "" : unconfirmed.guidance;
        if (!activeSample && !game && !nearDuplicate && comparison === "ready" && !$("character-edit").hidden) {
          guidance = "试试把发型、脸和肩膀框全。多人同框时，可以分开认。";
        }
        showSummary(next, nearDuplicate || game ? "match" : comparing ? "working" : "review", guidance);
        return false;
      },
    });
    comparisonRetry.onclick = () => references.retryComparison();
    const setFraming = framingControls(frame, preview, {
      recognize: (image, square) => classify(image, square, ++request),
      organize: organizeCrop,
    });

    async function organizeCrop(image, { x, y, side }, trigger, isCurrent) {
      const attempt = imageRead;
      trigger.disabled = true;
      try {
        const crop = document.createElement("canvas");
        crop.width = crop.height = Math.min(1920, Math.max(1, Math.round(side)));
        crop.getContext("2d").drawImage(image, x, y, side, side, 0, 0, crop.width, crop.height);
        const blob = await new Promise((resolve) => crop.toBlob(resolve, "image/png"));
        if (attempt !== imageRead || panel.hidden || !isCurrent()) return;
        if (!blob) throw new Error("无法生成取景图片");
        const stem = caption.textContent.replace(/\.(jpe?g|png|webp)$/i, "");
        const name = `${stem} · 选区`;
        const file = new File([blob], name + ".png", { type: blob.type });
        const origin = source.hidden ? undefined : source.href;
        window.RoamToolFlow.open("images", trigger, (tool) => tool.openFile(file, name, origin));
      } catch {
        if (attempt === imageRead && isCurrent()) reportImageError("没能带出这处取景，请再试一次。");
      } finally {
        trigger.disabled = false;
      }
    }

    function showComparison(state, hasCandidates) {
      const stage = state === "pending" ? modelLocation + "模型比对中" : state === "ready" ? "已用" + modelLocation + "模型比对" : "";
      origin.textContent = stage ? `${modelSource} · ${stage}` : modelSource;
      if (!window.RoamCharacterReference.localComparison) return;
      const retrying = state === "pending" && !comparisonNotice.hidden;
      if (state !== "unavailable" && !retrying) {
        if (document.activeElement === comparisonRetry) resultHeading.focus({ preventScroll: true });
        comparisonNotice.hidden = true;
        return;
      }
      const message = retrying ? "正在重新比对这张图…" : hasCandidates
        ? "本机比对暂不可用，可以先看下方候选。" : "本机比对暂不可用，可以用这张图重试。";
      if (comparisonStatus.textContent !== message) comparisonStatus.textContent = message;
      comparisonRetry.setAttribute("aria-disabled", String(retrying));
      comparisonNotice.hidden = false;
    }

    function clearIntroduction() {
      const focused = ai.contains(document.activeElement);
      pending?.abort();
      pending = null;
      aiRole = null;
      ai.hidden = true;
      aiButton.removeAttribute("aria-disabled");
      delete ai.dataset.state;
      delete aiStatus.dataset.pending;
      aiStatus.textContent = "";
      aiAnswer.replaceChildren();
      if (focused) resultHeading.focus({ preventScroll: true });
    }

    function writeVerdict(text, kind) {
      result.dataset.kind = kind;
      if (result.textContent === text) return;
      result.textContent = text;
      window.RoamPageMotion.text(result, { flip: kind === "confirmed" });
    }

    function status(message, running = false) {
      lastScores = null;
      modelCandidate = null;
      references.clear();
      resetSelection();
      origin.textContent = modelSource;
      writeVerdict(message, "working");
      result.toggleAttribute("data-pending", running);
      retry.hidden = true;
      comparisonNotice.hidden = true;
      candidates.hidden = true;
      ranking.replaceChildren();
    }

    function offerIntroduction(role) {
      const imageRequest = request;
      const probe = aiInfo ||= fetch(aiEndpoint, { cache: "no-store", signal: AbortSignal.timeout(6000) })
        .then((response) => response.ok ? response.json() : null).catch(() => null);
      probe.then((info) => {
        if (aiInfo === probe && info?.available !== true) aiInfo = null;
        if (imageRequest !== request || selected?.id !== role.id ||
            info?.available !== true || info.roles?.[role.id] !== role.name) return;
        if (aiRole?.id !== role.id) {
          aiRole = role;
          aiContext.textContent = role.name + " · 介绍使用公开角色资料";
          aiButton.hidden = false;
          ai.hidden = false;
        }
        if (!ai.dataset.state) {
          aiButton.textContent = selectedKind === "candidate" || selectedKind === "crop"
            ? "用武大 AI 解读候选" : "用武大 AI 解读角色";
        }
      });
    }

    aiButton.onclick = async () => {
      if (!aiRole || pending) return;
      const roleId = aiRole.id;
      const controller = new AbortController();
      const deadline = AbortSignal.timeout(18000);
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
          body: JSON.stringify({ id: roleId }), signal: AbortSignal.any([controller.signal, deadline]) });
        const data = await response.json();
        if (!response.ok || typeof data?.summary !== "string" || !data.summary.trim()) {
          throw new Error("Character introduction unavailable");
        }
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
      } catch {
        if (pending === controller) {
          ai.dataset.state = "error";
          aiStatus.textContent = deadline.aborted ? "等待武大 AI 回复超时，可以重试。" : "暂时没能取得武大 AI 说明，可以重试。";
          aiButton.textContent = "重试武大 AI 解读";
          aiButton.hidden = false;
        }
      } finally {
        if (pending === controller) {
          pending = null;
          delete aiStatus.dataset.pending;
          aiButton.removeAttribute("aria-disabled");
          if (ai.dataset.state === "error" && document.activeElement === aiHeading) {
            aiButton.focus({ preventScroll: true });
          }
        }
      }
    };

    function resetSelection() {
      selected = selectedKind = primaryResult = null;
      restoreResult.hidden = true;
      clearIntroduction();
      resultHeading.textContent = resultLabel;
      hint.hidden = true;
      topic.hidden = true;
      workMap.hidden = true;
      predictedWork.hidden = true;
      lookup.hidden = false;
      lookup.href = lookupHref;
    }

    function showSummary(text, kind, guidance) {
      // Keep the latest verdict available even if a comparison ends with no match.
      summary = { text, kind, guidance };
      if (selected) return;
      writeVerdict(text, kind);
      hint.textContent = guidance;
      hint.hidden = !guidance;
    }

    function setPrimaryResult(role, kind) {
      primaryResult = { role, kind };
      const source = kind === "reference" ? "参考图" : kind === "crop" ? "选区候选"
        : kind === "closest" ? resultLabel : modelLocation + "识别结果";
      restoreResult.textContent = `查看${source} · ${role.name}`;
      // A delayed comparison must not replace a candidate the reader is exploring.
      if (selectedKind === "candidate" && selected.id !== role.id) {
        restoreResult.hidden = false;
        return;
      }
      selectCandidate(role, kind);
    }

    restoreResult.onclick = () => {
      if (primaryResult) selectCandidate(primaryResult.role, primaryResult.kind);
      else if (summary) {
        resetSelection();
        for (const button of ranking.querySelectorAll("button")) button.setAttribute("aria-pressed", "false");
        showSummary(summary.text, summary.kind, summary.guidance);
      }
      resultHeading.focus({ preventScroll: true });
    };

    function selectCandidate(role, kind) {
      if (kind === "candidate" && primaryResult?.role.id === role.id) kind = primaryResult.kind;
      const sameRole = selected?.id === role.id;
      if (sameRole && (selectedKind === kind || kind === "candidate")) return;
      selected = role;
      selectedKind = kind;
      if (!primaryResult) restoreResult.textContent = "返回识别结果";
      restoreResult.hidden = primaryResult ? primaryResult.role.id === role.id : kind !== "candidate";
      hint.hidden = kind !== "crop";
      if (kind === "crop") hint.textContent = "选区与这个角色相似，模型尚未确认。可对照人物资料，或调整取景再试。";
      if (!sameRole) clearIntroduction();
      for (const button of ranking.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button.dataset.role === role.id));
      }
      const label = { reference: "参考图吻合", closest: "最相近", candidate: "候选", crop: "待核对" }[kind];
      const recognized = kind !== "candidate" && kind !== "crop";
      resultHeading.textContent = kind === "trained" ? modelLocation + "识别" : kind === "crop" ? "选区比对"
        : kind === "candidate" ? "查看候选" : resultLabel;
      writeVerdict(label ? `${label} · ${role.name}` : role.name,
        kind === "trained" ? "confirmed" : recognized ? "match" : "review");
      predictedWork.hidden = !role.title;
      predictedWork.firstElementChild.textContent = role.title || "";
      if (!bundle) lookup.href = lookupHref + "&" + new URLSearchParams({ q: role.name });
      const destination = topicFor(role);
      lookup.hidden = kind === "trained" && Boolean(destination);
      workMap.hidden = !destination;
      topic.hidden = !destination || Boolean(requestedPerson && role.work === requestedWork && destination.person === requestedPerson);
      if (destination) {
        workMap.href = destination.map;
        topic.href = destination.href;
        topic.textContent = recognized ? destination.text : "查看候选角色资料 ↗";
      }
      if (!bundle) offerIntroduction(role);
    }

    function showScores(scores, reviewedIndex) {
      if (!Array.isArray(scores) || scores.length !== classes.length ||
          scores.some((score) => !Number.isFinite(score) || score < 0 || score > 1)) {
        inferenceFailed("模型结果暂时无法读取");
        return;
      }
      lastScores = scores;
      lastReviewedIndex = reviewedIndex;
      resetSelection();
      const top = classes
        .map((role, index) => ({ ...role, score: scores[index] }))
        .sort((a, b) => b.score - a.score);
      const best = top[0];
      const gap = best.score - (top[1]?.score || 0);
      const thresholds = data.thresholds || { score: .58, gap: .10 };
      const recognized = best.id !== data.rejectId && references.includes(best) &&
        best.score >= thresholds.score && gap >= thresholds.gap &&
        (!referenceEnabled || classes[reviewedIndex]?.id === best.id);
      modelCandidate = referenceEnabled && recognized ? best : null;
      const visible = top.filter((role) => roles.has(role.id) && references.includes(role)).slice(0, 5);
      candidateTitle.textContent = bundle ? "导入模型候选" : "浏览器初筛 · 查看候选";
      scoreNote.textContent = best.id === data.rejectId
        ? `初筛得分最高的是「模型未收录」（${scoreText(best.score)}）。以下角色仅供对照。`
        : !references.includes(best) ? "初筛得分最高的角色来自其他作品。这里只列出当前作品的候选。"
        : gap < thresholds.gap ? "前两名得分接近，初筛无法区分。可点名字对照角色资料。"
        : best.score < thresholds.score ? "首位候选得分偏低，初筛未能确认角色。"
        : !recognized ? "左右翻转后未能复核首位候选。以下分数来自原图初筛。"
        : "分数表示模型对各候选的倾向，不能直接当作识别准确率。";
      result.removeAttribute("data-pending");
      ranking.replaceChildren(...visible.map((role) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.role = role.id;
        button.className = "character-candidate";
        button.setAttribute("aria-pressed", "false");
        const kind = !referenceEnabled && role === best && recognized ? "closest" : "candidate";
        button.onclick = () => selectCandidate(role, kind);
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
      candidates.open = recognized && !referenceEnabled;
      if (recognized && !referenceEnabled) {
        setPrimaryResult(best, "closest");
      } else {
        const referenceOnly = !knownRoles.some(role => references.includes(role));
        const text = modelCandidate ? "有相近的角色" : referenceOnly ? "没找到相近的角色" :
          best.id === data.rejectId || !visible.length ? "暂未认出角色" :
          gap < thresholds.gap ? "候选得分接近，暂未确认" : "暂未确认角色";
        const guidance = !visible.length ? "" : modelCandidate ? "点候选人名，可以对照造型和所属作品。" :
          activeSample?.role ? "可以对照图下的人名，再看看有哪些相近角色。" :
          "试试框住一位人物，带上发型、脸和肩膀。";
        unconfirmed = { text, guidance };
        showSummary(text, "review", guidance);
      }
      candidates.hidden = !visible.length;
      window.RoamPageMotion.reveal(candidates, { scope: "panel", distance: 5, duration: 185 });
    }

    function stopWorker(thread, message) {
      if (engine !== thread) return;
      clearTimeout(workerTimer);
      const failed = running;
      thread.terminate();
      engine = null;
      running = null;
      bundleSent = false;
      if (failed === request) inferenceFailed(message);
      dispatchFrame();
    }

    function worker() {
      if (engine) return engine;
      const thread = new Worker(new URL("../remote-sensing/inference-worker.js", base));
      engine = thread;
      thread.onmessage = ({ data: message }) => {
        if (engine !== thread || message?.id !== running) return;
        if (message.error) return stopWorker(thread, "角色模型暂时无法读取");
        clearTimeout(workerTimer);
        running = null;
        if (message.id === request) {
          showScores(message.scores, message.reviewedIndex);
          if (lastScores) references.update(message.features, message.profile);
        }
        dispatchFrame();
      };
      thread.onerror = thread.onmessageerror = () => stopWorker(thread);
      return thread;
    }

    function dispatchFrame() {
      if (running != null || !queued) return;
      const { id, pixels, submitted } = queued;
      queued = null;
      if (id !== request) return;
      try {
        references.prepare(pixels, submitted);
        const thread = worker();
        thread.postMessage({
          id, architecture: bundle ? "custom-characters" : "characters",
          pixels: pixels.buffer, sourceSize: canvas.width, includeFeatures: !bundle,
          ...(referenceEnabled ? { characterReview: { ...data.thresholds,
            rejectIndex: classes.findIndex((role) => role.id === data.rejectId) } } : {}),
          ...(bundle && !bundleSent ? { bundle } : {}),
        }, [pixels.buffer]);
        running = id;
        // A stalled importScripts must not block every subsequent image.
        workerTimer = setTimeout(() => stopWorker(thread, "浏览器识别超时"), modelTimeout);
        bundleSent = Boolean(bundle);
      } catch {
        inferenceFailed();
      }
    }

    function inferenceFailed(message = "这次识别中断了") {
      status(message);
      retry.hidden = false;
    }
    function classify(image, square, id) {
      const { x, y, side, submitted = false } = square;
      queued = null;
      retry.onclick = () => classify(image, square, ++request);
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
        queued = { id, pixels, submitted };
        dispatchFrame();
      } catch {
        inferenceFailed();
      }
    }

    let imageRead = 0;
    function resetImage(message = "") {
      ++request;
      queued = null;
      activeSample = null;
      status(message ? "等待下一张角色截图" : "选一张截图开始");
      setFraming(null);
      preview.hidden = true;
      preview.removeAttribute("src");
      delete preview.dataset.illustration;
      if (objectURL) URL.revokeObjectURL(objectURL);
      objectURL = null;
      caption.textContent = "";
      source.hidden = true;
      placeholder.textContent = message ? "重新选择或拖入角色截图" : "角色截图会显示在这里";
      placeholder.hidden = false;
      panel.setAttribute("data-awaiting-image", "");
      for (const button of samples.querySelectorAll('[aria-pressed="true"]')) button.setAttribute("aria-pressed", "false");
      showChooser(false);
      feedback.textContent = message;
      feedback.hidden = !message;
    }

    function reportImageError(message) {
      if (preview.hidden) resetImage(message);
      else {
        feedback.textContent = message;
        feedback.hidden = false;
      }
    }
    async function open(url, title, sample, { fromFile = false, showSelection = fromFile, quietError = false } = {}) {
      const attempt = ++imageRead;
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } catch {
        if (fromFile) URL.revokeObjectURL(url);
        if (attempt !== imageRead) return;
        if (!quietError) reportImageError("这张图没能打开，请换一张完整的图片。");
        return;
      }
      if (attempt !== imageRead) {
        if (fromFile) URL.revokeObjectURL(url);
        return;
      }
      const id = ++request;
      queued = null;
      if (objectURL) URL.revokeObjectURL(objectURL);
      objectURL = fromFile ? url : null;
      activeSample = sample;
      setFraming(null);
      feedback.hidden = true;
      caption.textContent = title;
      const original = window.Roam.safeURL(sample?.source);
      source.hidden = original === "#/sources";
      if (!source.hidden) source.href = original;
      for (const button of samples.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button.dataset.sample === sample?.file));
      }
      preview.src = url;
      preview.alt = title;
      preview.toggleAttribute("data-illustration", Boolean(sample?.illustration));
      preview.hidden = false;
      delete panel.dataset.awaitingImage;
      showChooser(false);
      window.RoamPageMotion.reveal(preview, { distance: 4, duration: 210 });
      placeholder.hidden = true;
      classify(image, setFraming(image, showSelection), id);
      return true;
    }

    const examples = data.samples.flatMap((sample) => {
      const role = roles.get(sample.class);
      const url = sample.file ? window.Roam.availableImage(asset(sample.file)) : "";
      return role && url ? [{ ...sample, role, url }] : [];
    });
    if (!bundle) {
      for (const sample of window.RoamData.characterExamples || []) {
        const role = catalogueRole(sample.person);
        const url = window.Roam.availableImage(new URL("../../assets/media/" + sample.file, base).href);
        if (role && url) examples.push({ ...sample, role, source: sample.source || role.source, url });
      }
    }
    const singleIllustration = !bundle && !examples.length;
    const illustration = bundle ? null : {
      file: "roam-illustration",
      url: new URL(`../../assets/media/assistant-cel-${singleIllustration ? 1600 : 800}.webp`, base).href,
      illustration: true,
    };
    const trySample = $("character-try-sample");
    trySample.hidden = trySample.disabled = !examples.length && !illustration;
    const chooser = $("character-examples"), report = $("character-training");
    if (singleIllustration) {
      chooser.dataset.singleIllustration = "";
      chooser.querySelector(".character-shelf-title").textContent = "试试框选人物";
      trySample.removeAttribute("aria-controls");
      trySample.removeAttribute("aria-expanded");
    }
    const panel = $("characters");
    panel.setAttribute("data-awaiting-image", "");
    let browsingSamples = false;
    report.hidden = !data.counts;
    if (bundle) report.querySelector("summary").textContent = "导入模型训练与测试";
    let trainingReady = false;
    report.ontoggle = () => {
      if (report.open && !trainingReady) {
        trainingReady = true;
        showTraining(data);
      }
    };
    function showChooser(visible) {
      browsingSamples = visible;
      const showShelf = !visible && Boolean(examples.length || illustration) && panel.hasAttribute("data-awaiting-image");
      chooser.toggleAttribute("data-preview", showShelf);
      chooser.hidden = !visible && !showShelf;
      trySample.textContent = singleIllustration ? "用插画试试" : visible ? "收起示例" : showShelf ? "全部示例" : "选示例图";
      if (!singleIllustration) trySample.setAttribute("aria-expanded", String(visible));
      showSamples();
      if (visible) window.RoamPageMotion.reveal(chooser, { distance: 6, duration: 195 });
    }
    const totals = new Map();
    const indices = new Map();
    const exampleWorks = new Map();
    for (const sample of examples) {
      const { role } = sample;
      totals.set(role.id, (totals.get(role.id) || 0) + 1);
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
    const selectionHandlers = new Map(), missingExamples = new Set();
    function bindSample(button, sample, title) {
      const load = options => open(sample.url, title, sample, { showSelection: true, ...options });
      selectionHandlers.set(button, load);
      button.onclick = async (event) => {
        const loaded = await load();
        if (loaded && event.isTrusted && !panel.hidden) {
          $("character-result-heading").focus({ preventScroll: true });
          showResult();
        }
      };
    }
    const sampleButtons = examples.map((sample) => {
      const { role } = sample;
      const index = (indices.get(role.id) || 0) + 1;
      indices.set(role.id, index);
      const variantLabel = sample.caption || (totals.get(role.id) > 1 ? "图 " + index : "");
      const label = variantLabel ? `${role.name} · ${variantLabel}` : role.name;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "land-sample";
      if (role.person) button.dataset.person = role.person;
      button.dataset.sample = sample.file;
      button.dataset.work = role.work;
      button.dataset.variant = String(index);
      button.dataset.search = [role.name, role.title, sample.caption].join(" ").normalize("NFKC").toLowerCase();
      button.setAttribute("aria-pressed", "false");
      const image = document.createElement("img");
      image.src = sample.url;
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("error", () => {
        missingExamples.add(button);
        showSamples();
      }, { once: true });
      const text = document.createElement("span");
      text.textContent = role.name;
      if (variantLabel) {
        const variant = document.createElement("i");
        variant.textContent = " · " + variantLabel;
        text.append(variant);
      }
      const work = document.createElement("small");
      work.textContent = role.title;
      button.append(image, text, work);
      bindSample(button, sample, "识图示例 · " + label);
      return button;
    }).sort((first, second) => Number(first.dataset.variant) - Number(second.dataset.variant));
    const illustrationButton = illustration && document.createElement("button");
    if (illustrationButton) {
      illustrationButton.className = "land-sample";
      illustrationButton.type = "button";
      illustrationButton.dataset.sample = illustration.file;
      illustrationButton.setAttribute("aria-pressed", "false");
      const thumbnail = new Image();
      thumbnail.alt = "";
      thumbnail.src = illustration.url;
      const label = document.createElement("span");
      label.textContent = "本站插画";
      illustrationButton.append(thumbnail, label);
      if (singleIllustration) {
        const hint = document.createElement("small");
        hint.textContent = "画中人物不在模型的训练名单里";
        illustrationButton.append(hint);
      }
      bindSample(illustrationButton, illustration, "识图示例 · 本站插画");
    }
    samples.replaceChildren(...sampleButtons, ...(illustrationButton ? [illustrationButton] : []));
    panel.addEventListener("roam-guide-sample", async ({ detail: { button, signal } }) => {
      if (!panel.hasAttribute("data-awaiting-image") || !selectionHandlers.has(button) || signal.aborted) return;
      let attempt;
      const chooserWasOpen = browsingSamples;
      const canRetry = illustrationButton && button !== illustrationButton;
      const load = (choice, quietError = false) => {
        attempt = imageRead + 1;
        return selectionHandlers.get(choice)({ quietError });
      };
      signal.addEventListener("abort", () => {
        if (imageRead !== attempt) return;
        ++imageRead;
        resetImage();
        if (chooserWasOpen) showChooser(true);
      }, { once: true });
      const initial = canRetry && missingExamples.has(button) ? illustrationButton : button;
      const retryWithIllustration = canRetry && initial === button;
      const loaded = await load(initial, Boolean(retryWithIllustration));
      if (!loaded && retryWithIllustration && !signal.aborted && imageRead === attempt) await load(illustrationButton);
    });
    const sampleQuery = $("character-example-query"), moreSamples = $("character-samples-more");
    const batchSize = 8;
    let sampleLimit = batchSize;
    const featured = new Set();
    const featuredWorks = new Set();
    for (const button of sampleButtons) {
      if (!featuredWorks.has(button.dataset.work)) {
        featured.add(button);
        featuredWorks.add(button.dataset.work);
      }
      if (featured.size === 3) break;
    }
    for (const button of sampleButtons) {
      if (featured.size === 3) break;
      featured.add(button);
    }
    function showSamples() {
      if (chooser.hasAttribute("data-preview")) {
        for (const button of sampleButtons) button.hidden = !featured.has(button) || missingExamples.has(button);
        if (illustrationButton) illustrationButton.hidden = [...featured].some(button => !missingExamples.has(button));
        $("character-example-empty").hidden = moreSamples.hidden = true;
        return;
      }
      const query = sampleQuery.value.trim().normalize("NFKC").toLowerCase();
      let count = 0;
      for (const button of sampleButtons) {
        const match = !missingExamples.has(button) && (!workFilter.value || button.dataset.work === workFilter.value) && button.dataset.search.includes(query);
        if (match) count++;
        button.hidden = !match || count > sampleLimit;
      }
      if (illustrationButton) illustrationButton.hidden = Boolean(workFilter.value || query);
      $("character-example-empty").hidden = count > 0 || Boolean(illustrationButton && !illustrationButton.hidden);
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
    showChooser(false);
    trySample.onclick = singleIllustration ? illustrationButton.onclick : () => {
      showChooser(!browsingSamples);
      if (browsingSamples) sampleQuery.focus({ preventScroll: true });
    };
    async function openFile(file, title = file.name) {
      const attempt = ++imageRead;
      try {
        const { source } = await window.RoamImageInput.check(file, { maxMB: 25, maxPixels: 32_000_000 });
        if (attempt !== imageRead) return;
        const loaded = await open(URL.createObjectURL(source), title, null, { fromFile: true });
        if (loaded && !panel.hidden) showResult();
      } catch (error) {
        if (attempt !== imageRead) return;
        reportImageError(error.message || "无法读取图片");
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
    panel.ondragover = (event) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      panel.dataset.dragging = "true";
    };
    panel.ondragleave = (event) => {
      if (!panel.contains(event.relatedTarget)) delete panel.dataset.dragging;
    };
    panel.ondrop = (event) => {
      delete panel.dataset.dragging;
      const file = event.dataTransfer.files[0];
      if (!file) return;
      event.preventDefault();
      openFile(file);
    };
    input.disabled = false;
    const first = requestedWork && requestedPerson && sampleButtons.find((button) =>
      button.dataset.work === requestedWork && button.dataset.person === requestedPerson);
    if (galleryFrame) {
      delete panel.dataset.awaitingImage;
      showChooser(false);
      status("正在读取专题剧照…");
      void open(galleryFrame, `${requestedTopic.title} · 专题剧照`, null, { showSelection: true });
    } else if (first) first.click();
    else {
      placeholder.textContent = "角色截图会显示在这里";
      status("选一张截图开始");
    }
    return { openFile };
  }

  window.RoamCharacterRecognition = { start };
})();
