/* 目的：在本地对图片去重、缩放和重新编码。编写时间：2026-11-23。 */
(() => {
  "use strict";
  const input = document.querySelector("#image-input");
  const samples = document.querySelector("#image-samples");
  const clear = document.querySelector("#image-clear");
  const status = document.querySelector("#image-status");
  const preview = document.querySelector("#image-preview");
  const exampleShelf = document.querySelector("#image-examples");
  const results = document.querySelector("#image-results");
  const proofs = [];
  const showProof = window.RoamImageProof.mount(document.querySelector("#image-proof"), proofs);
  const intake = input.closest(".image-desk-import");
  const panel = input.closest(".lab-panel");
  const size = document.querySelector("#image-long-edge");
  const format = document.querySelector("#image-format");
  const sameOutput = document.querySelector("#image-same-output");
  const progress = document.querySelector("#image-progress");
  const progressRow = document.querySelector("#image-progress-row");
  const percent = document.querySelector("#image-percent");
  const meter = window.Roam.progressMeter(progress, percent);
  const downloads = document.querySelector("#image-downloads");
  const downloadBatch = document.querySelector("#image-download-batch");
  const downloadStatus = document.querySelector("#image-download-status");
  const encoded = [];
  const workerURL = new URL("image-export.js", document.currentScript.src);
  const limit = 16;
  const objectURLs = [];
  let revision = 0;
  let sampleRequest, progressHide;
  let batch, worker, job, processing = false, fallbackWorker = false;

  function newBatch() {
    return {
      items: [], sources: new Set(), outputs: new Set(), completed: 0, accepted: 0,
      skipped: 0, missing: 0, duplicates: 0, merged: 0, failed: 0, firstError: "",
    };
  }

  function run(action, ...args) {
    if (fallbackWorker || typeof Worker !== "function" || typeof OffscreenCanvas !== "function" ||
        typeof OffscreenCanvas.prototype.convertToBlob !== "function")
      return window.RoamImageExport[action](...args);
    if (!worker) {
      try {
        worker = new Worker(workerURL);
      } catch {
        fallbackWorker = true;
        return run(action, ...args);
      }
      const thread = worker;
      thread.onmessage = ({ data }) => {
        if (thread !== worker || !job) return;
        const request = job;
        job = null;
        if (data.error) request.reject(new Error("处理未完成"));
        else request.resolve(data.result);
      };
      thread.onerror = () => {
        if (thread !== worker) return;
        thread.terminate();
        worker = null;
        fallbackWorker = true;
        job?.fallback();
        job = null;
      };
    }
    return new Promise((resolve, reject) => {
      job = { resolve, reject, fallback: () => run(action, ...args).then(resolve, reject) };
      worker.postMessage({ action, args });
    });
  }

  const starterImages = [
    { path: "../assets/game/forest-arena-v1.png", name: "森林战场 · 场景画" },
    { path: "../assets/title-art/arcade.webp", name: "游戏大厅 · 透明题字" },
  ];
  const examples = [
    {
      path: "../assets/media/hei-sequel-luye.png",
      name: "鹿野 · 电影续作官方立绘",
      source: "https://luoxiaohei-movie.com/2nd/character/",
    },
    {
      path: "../assets/media/hei-sequel-xiaohei.png",
      name: "小黑 · 电影续作官方立绘",
      source: "https://luoxiaohei-movie.com/2nd/character/",
    },
    {
      path: "../assets/media/topic-naruto-kannabi-340.jpg",
      name: "卡卡西与琳 · 卡卡西外传后篇",
      source: "https://naruto-official.com/en/anime/naruto2/list/01_564",
    },
    {
      path: "../assets/media/obito-official-recap-01.png",
      name: "带土 · 生日专栏漫画配图",
      source: "https://naruto-official.com/en/news/01_1706",
    },
    {
      path: "../assets/media/giyu-episode02-04.jpg",
      name: "义勇与炭治郎 · 柱训练篇第 2 话",
      source: "https://kimetsu.com/anime/hashirageikohen/story/?id=ep02",
    },
    {
      path: "../assets/media/giyu-character-official.jpg",
      name: "富冈义勇 · 柱训练篇人物图",
      source: "https://kimetsu.com/anime/hashirageikohen/character/",
    },
  ];

  function exampleCard(example) {
    const { path, name, source } = example;
    const item = document.createElement("li");
    const pick = document.createElement("button");
    pick.type = "button";
    pick.setAttribute("aria-label", "整理示例：" + name);
    pick.onclick = () => loadExamples([example]);
    const image = document.createElement("img");
    image.src = path;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    const caption = document.createElement("span");
    caption.textContent = name;
    pick.append(image, caption);
    item.append(pick);
    image.onerror = () => {
      image.hidden = true;
      pick.disabled = true;
      caption.textContent = name + "（未收录图片）";
    };
    if (source) {
      const link = document.createElement("a");
      link.href = source;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "官方出处 ↗";
      item.append(link);
    }
    return item;
  }
  exampleShelf.ontoggle = () => {
    if (exampleShelf.open && !preview.childElementCount)
      preview.replaceChildren(...starterImages.concat(examples).map(exampleCard));
  };

  function reset() {
    revision++;
    sampleRequest?.abort();
    sampleRequest = null;
    worker?.terminate();
    worker = null;
    job?.reject(new Error("已取消"));
    job = null;
    objectURLs.splice(0).forEach((url) => URL.revokeObjectURL(url));
    encoded.length = 0;
    proofs.length = 0;
    results.replaceChildren();
    batch = null;
    processing = input.disabled = false;
    hideProgress();
    downloads.hidden = true;
    downloadBatch.disabled = false;
    downloadStatus.textContent = "";
    delete intake.dataset.drop;
    exampleShelf.hidden = false;
    status.hidden = clear.disabled = true;
    samples.disabled = size.disabled = format.disabled = sameOutput.disabled = false;
    input.value = "";
  }

  function feedback(text) {
    status.hidden = false;
    status.textContent = text;
  }

  function recoverFocus(control) {
    if (!panel.hidden && document.activeElement === document.body)
      control?.focus({ preventScroll: true });
  }

  function showProgress(done, total) {
    clearTimeout(progressHide);
    meter.set(100 * done / total);
    progressRow.hidden = false;
  }

  function hideProgress() {
    clearTimeout(progressHide);
    progressRow.hidden = true;
    meter.reset();
  }

  async function finishProgress(token, message) {
    if (!progressRow.hidden) await meter.set(100);
    if (token !== revision || processing || sampleRequest) return;
    feedback(message);
    if (!progressRow.hidden) progressHide = setTimeout(hideProgress, 400);
  }

  function sizeText(size) {
    return size >= 1048576
      ? (size / 1048576).toFixed(1) + " MB"
      : (size / 1024).toFixed(1) + " KB";
  }

  async function fingerprint(blob) {
    if (!globalThis.crypto?.subtle) return null;
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return new Uint8Array(digest).join(",");
  }

  function show(item, processed, longEdge, original) {
    const { file, name, source } = item;
    const { blob, width, height, originalWidth, originalHeight } = processed;
    const url = URL.createObjectURL(blob);
    objectURLs.push(url);
    const figure = document.createElement("figure");
    const open = document.createElement("button");
    open.className = "image-result-open";
    open.type = "button";
    open.setAttribute("aria-haspopup", "dialog");
    open.setAttribute("aria-label", "对照原图和导出图：" + name);
    const proofIndex = proofs.length;
    proofs.push({ name, original, url, inputSize: { width: originalWidth, height: originalHeight },
      outputSize: { width, height }, originalSize: sizeText(file.size), exportSize: sizeText(blob.size) });
    open.onclick = () => showProof(proofIndex);
    const img = document.createElement("img");
    img.src = url;
    img.alt = name;
    img.width = width;
    img.height = height;
    img.loading = "lazy";
    img.decoding = "async";
    const compare = document.createElement("span");
    compare.textContent = "看大图";
    open.append(img, compare);
    const caption = document.createElement("figcaption");
    const title = document.createElement("strong");
    title.textContent = name;
    const measurements = document.createElement("p");
    measurements.textContent = `${originalWidth} × ${originalHeight} → ${width} × ${height}`;
    const sizes = document.createElement("p");
    sizes.textContent = `原图 ${sizeText(file.size)} · 缩略图 ${sizeText(blob.size)}`;
    const download = document.createElement("a");
    download.href = url;
    const extension = blob.type === "image/webp" ? "webp" : "png";
    const stem = window.RoamFiles.safeName((file.name || "缩略图").replace(/\.[^.]+$/, "").slice(0, 72), "缩略图");
    const baseName = `${stem}-${longEdge}`;
    let filename = `${baseName}.${extension}`, suffix = 2;
    while (encoded.some((item) => item.name.toLowerCase() === filename.toLowerCase()))
      filename = `${baseName}-${suffix++}.${extension}`;
    encoded.push({ name: filename, blob });
    download.download = filename;
    download.className = "image-result-download";
    download.textContent = `下载 ${extension.toUpperCase()}`;
    download.onclick = (event) => {
      event.preventDefault();
      window.RoamFiles.save(blob, filename);
    };
    const analyze = document.createElement("details");
    analyze.className = "image-use";
    const label = document.createElement("summary");
    label.textContent = "分析原图";
    analyze.append(label);
    for (const [panel, text] of [["characters", "识别角色"], ["land-cover", "GeoAI 影像判读"]]) {
      const action = document.createElement("button");
      action.id = `image-analysis-${proofIndex}-${panel}`;
      action.type = "button";
      action.className = "lab-link";
      action.textContent = text;
      action.onclick = () => {
        window.RoamToolFlow.open(panel, action, (tool) => tool.openFile(file, name));
      };
      analyze.append(action);
    }
    const actions = document.createElement("div");
    actions.className = "image-result-actions";
    actions.append(download, analyze);
    caption.append(title, measurements, sizes, actions);
    if (source) {
      const origin = document.createElement("a");
      origin.href = source;
      origin.target = "_blank";
      origin.rel = "noopener noreferrer";
      origin.textContent = "官方出处 ↗";
      caption.append(origin);
    }
    figure.append(open, caption);
    results.append(figure);
    if (results.childElementCount <= 6 && !results.closest(".lab-panel").hidden)
      window.RoamPageMotion.reveal(figure, { distance: 7, duration: 250 });
  }

  async function process({ completed = 0, onComplete } = {}) {
    const current = batch;
    const previousCount = current.completed;
    const token = revision;
    const longEdge = Number(size.value);
    const mime = format.value;
    const mergeExports = sameOutput.checked;
    processing = true;
    samples.disabled = size.disabled = format.disabled = sameOutput.disabled = true;
    downloadBatch.disabled = true;
    downloadStatus.textContent = "";
    clear.disabled = false;
    exampleShelf.hidden = true;
    feedback("正在整理图片…");
    const updateProgress = () => showProgress(completed + current.completed - previousCount, completed + current.items.length - previousCount);
    if (current.completed < current.items.length) {
      if (!completed) meter.reset();
      updateProgress();
    }
    while (token === revision && current.completed < current.items.length) {
      if (current.accepted >= limit) {
        current.skipped += current.items.length - current.completed;
        current.items.length = current.completed;
        break;
      }
      const item = current.items[current.completed];
      const { file } = item;
      try {
        const { source } = await window.RoamImageInput.check(file, { maxMB: 12, maxPixels: 40_000_000 });
        if (token !== revision) return;
        const key = await fingerprint(file);
        if (token !== revision) return;
        if (key && current.sources.has(key)) {
          item.discard = true;
          current.duplicates++;
          continue;
        }
        const result = await run("thumbnail", source, longEdge, mime);
        if (token !== revision) return;
        const output = mergeExports ? await fingerprint(result.blob) : null;
        if (token !== revision) return;
        if (key) current.sources.add(key);
        current.accepted++;
        if (output && current.outputs.has(output)) {
          current.merged++;
          continue;
        }
        if (output) current.outputs.add(output);
        show(item, result, longEdge, source);
      } catch (error) {
        item.discard = true;
        current.failed++;
        current.firstError ||= error.message;
      } finally {
        current.completed++;
        if (token === revision) updateProgress();
      }
    }
    if (token !== revision) return;
    current.items = current.items.filter((item) => !item.discard);
    current.completed = current.items.length;
    const { skipped, missing, duplicates, merged, failed, firstError } = current;
    exampleShelf.hidden = false;
    const summary = [
      `已生成 ${encoded.length} 张`,
      duplicates ? `合并 ${duplicates} 张完全重复图` : "",
      merged ? `合并 ${merged} 张相同的导出结果` : "",
      failed ? `${failed} 张未能读取${failed === 1 && firstError ? " · " + firstError : ""}` : "",
      skipped ? `${skipped} 张超出 16 张上限` : "",
      missing ? `${missing} 张示例暂未读到` : "",
    ].filter(Boolean).join(" · ");
    processing = downloadBatch.disabled = samples.disabled = size.disabled = format.disabled = sameOutput.disabled = false;
    downloads.hidden = encoded.length < 2;
    finishProgress(token, summary);
    onComplete?.();
  }

  function addItems(items, { missing = 0, completed = 0, onComplete } = {}) {
    batch ||= newBatch();
    for (const item of items) batch.items.push(item);
    batch.missing += missing;
    if (!processing && !input.disabled) process({ completed, onComplete });
  }

  function organize(files) {
    if (!files.length || input.disabled) return;
    addItems(files.map((file) => ({ file, name: file.name })));
  }

  input.addEventListener("change", () => {
    const files = [...input.files];
    input.value = "";
    organize(files);
  });
  document.addEventListener("paste", (event) => {
    if (input.disabled || input.closest(".lab-panel").hidden || document.querySelector("#image-proof").open) return;
    const images = Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));
    if (images.length) {
      event.preventDefault();
      organize(images);
    }
  });
  intake.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    if (input.disabled) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
    intake.dataset.drop = "";
  });
  intake.addEventListener("dragleave", (event) => {
    if (!intake.contains(event.relatedTarget)) delete intake.dataset.drop;
  });
  intake.addEventListener("drop", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    delete intake.dataset.drop;
    organize([...event.dataTransfer.files]);
  });
  function reprocess({ currentTarget }) {
    if (!batch) return;
    const hadFocus = document.activeElement === currentTarget;
    const previous = batch;
    reset();
    batch = newBatch();
    Object.assign(batch, { items: previous.items, skipped: previous.skipped, missing: previous.missing });
    process({ onComplete: hadFocus ? () => recoverFocus(currentTarget) : undefined });
  }
  size.addEventListener("change", reprocess);
  format.addEventListener("change", reprocess);
  sameOutput.addEventListener("change", reprocess);
  downloadBatch.onclick = async () => {
    if (downloadBatch.disabled || encoded.length < 2) return;
    const token = revision;
    const entries = encoded.slice();
    const hadFocus = document.activeElement === downloadBatch;
    downloadBatch.disabled = input.disabled = samples.disabled = size.disabled = format.disabled = sameOutput.disabled = true;
    downloadStatus.textContent = "正在打包…";
    try {
      const blob = await run("archive", entries);
      if (token !== revision) return;
      window.RoamFiles.save(blob, "次元漫游-缩略图.zip");
      downloadStatus.textContent = `已开始下载 ZIP，共 ${entries.length} 张图片。`;
    } catch {
      if (token === revision) downloadStatus.textContent = "暂时未能打包，可以重试或单张下载。";
    } finally {
      if (token === revision) {
        downloadBatch.disabled = input.disabled = samples.disabled = size.disabled = format.disabled = sameOutput.disabled = false;
        if (hadFocus) recoverFocus(downloadBatch);
        if (batch.completed < batch.items.length) process();
      }
    }
  };
  clear.addEventListener("click", () => {
    reset();
    input.focus({ preventScroll: true });
  });
  samples.addEventListener("click", () => loadExamples(starterImages));
  panel.addEventListener("roam-guide-samples", ({ detail: { signal } }) => {
    if (batch || samples.disabled || signal.aborted) return;
    const startedAt = revision, wasOpen = exampleShelf.open;
    signal.addEventListener("abort", () => {
      if (revision !== startedAt) return;
      reset();
      exampleShelf.open = wasOpen;
    }, { once: true });
    loadExamples(starterImages);
  });
  async function loadExamples(chosen) {
    if (samples.disabled) return;
    if (batch?.items.length >= limit) {
      feedback("已达到 16 张上限，清空后可以试用示例。");
      return;
    }
    const active = document.activeElement;
    const returnControl = active === samples ? samples
      : exampleShelf.contains(active) ? exampleShelf.querySelector("summary") : null;
    const nextResult = results.childElementCount;
    exampleShelf.open = false;
    exampleShelf.hidden = true;
    const token = revision;
    const request = new AbortController();
    sampleRequest = request;
    input.disabled = downloadBatch.disabled = samples.disabled = size.disabled = format.disabled = sameOutput.disabled = true;
    clear.disabled = false;
    feedback("正在打开示例图片…");
    const total = chosen.length * 2;
    let received = 0;
    meter.reset();
    showProgress(0, total);
    const responses = await Promise.allSettled(
      chosen.map(async (example) => {
        try {
          const response = await fetch(example.path, { signal: request.signal });
          if (!response.ok) throw new Error();
          const image = await response.blob();
          return {
            ...example,
            file: new File([image], example.path.split("/").at(-1), {
              type: image.type,
            }),
          };
        } finally {
          if (token === revision) showProgress(++received, total);
        }
      }),
    );
    if (token !== revision) return;
    sampleRequest = null;
    input.disabled = false;
    const files = responses.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    if (!files.length) {
      exampleShelf.hidden = false;
      hideProgress();
      feedback("示例暂时打不开。可先添加本地图片。");
      downloadBatch.disabled = samples.disabled = size.disabled = format.disabled = sameOutput.disabled = false;
      recoverFocus(returnControl);
      if (batch && batch.completed < batch.items.length) process();
      return;
    }
    const missing = chosen.length - files.length;
    addItems(files, {
      missing,
      completed: received,
      onComplete: returnControl ? () => recoverFocus(
        results.children[nextResult]?.querySelector(".image-result-open") || returnControl,
      ) : undefined,
    });
  }
  input.disabled = samples.disabled = false;
  window.RoamImageDesk = {
    openFile(file, name = file.name, source) {
      addItems([{ file, name, source }]);
    },
  };
})();
