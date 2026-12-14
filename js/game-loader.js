/* 游戏引擎与专属样式按入口加载，样式保持原有层叠位置。 */
(() => {
  const entries = {
    play: {
      title: "忍术无双",
      global: "RoamGame",
      styles: ["survival.css", "survival-guide.css"],
      files: ["survivor-rules.js", "survivor-lanterns.js", "survivor-return.js", "survival-guide.js", "survivor.js"],
    },
    needle: {
      title: "清草工坊",
      global: "RoamNeedle",
      styles: ["factory.css"],
      files: ["game-pinch.js", "needle-factory.js"],
    },
    tiles: {
      titleLines: ["你来你也", "过不了第二关"],
      global: "RoamTiles",
      styles: ["tiles.css"],
      files: ["tiles-layouts.js", "tiles-daily.js", "tiles-rules.js", "tiles-session.js", "tiles.js"],
    },
    tower: {
      title: "守望远征",
      global: "RoamTower",
      styles: ["campaign.css"],
      files: ["campaign-rules.js", "campaign.js"],
    },
    defense: {
      title: "日夜守望",
      global: "RoamDefense",
      styles: ["campaign.css", "defense.css"],
      files: [
        "defense-rules.js",
        "defense-land.js",
        "defense-planning.js",
        "defense-terrain.js",
        "spatial-index.js",
        "flow-field.js",
        "defense-entry.js",
        "defense-overview.js",
        "game-pinch.js",
        "defense.js",
      ],
    },
  };
  const assets = window.RoamAssets;
  const pending = new Map();
  function style(file) {
    const template = document.querySelector(
      `template[data-game-style="${file}"]`,
    );
    return assets.stylesheet(template);
  }
  const has = (kind) => Object.hasOwn(entries, kind);
  const title = (kind) => entries[kind]?.titleLines?.join("") || entries[kind]?.title || "";
  const titleLines = (kind) => entries[kind]?.titleLines || [title(kind)];

  async function load(kind, onProgress) {
    if (!has(kind)) throw new Error("未知游戏入口");
    const entry = entries[kind];
    if (!pending.has(kind)) {
      const job = {
        complete: 0, total: entry.styles.length + entry.files.length + 1, listeners: new Set(),
      };
      const report = (count = 1) => {
        job.complete += count;
        for (const listener of job.listeners) listener(job.complete, job.total);
      };
      // 游戏内部仍按依赖顺序执行，下载共用路由的并行预载机制。
      const files = ["game-settings.js", ...entry.files].map(file => "js/" + file);
      job.promise = Promise.all([
        Promise.all(entry.styles.map(async (file) => {
          await style(file);
          report();
        })),
        assets.orderedScripts(files, report),
      ]).then(() => {
        if (!window[entry.global]?.mount) throw new Error("游戏未能准备好");
        return window[entry.global];
      }).finally(() => {
        pending.delete(kind);
        job.listeners.clear();
      });
      pending.set(kind, job);
    }
    const job = pending.get(kind);
    if (onProgress) {
      job.listeners.add(onProgress);
      onProgress(job.complete, job.total);
    }
    return job.promise;
  }
  window.RoamGames = { has, title, titleLines, load };
})();
