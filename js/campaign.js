/* 关卡塔防：路线布防、士兵拦截、清障、英雄与局内祝福。 */
(() => {
  "use strict";
  const A = window.Roam,
    { $, $$, esc } = A,
    W = 1280,
    H = 720,
    TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const rules = window.RoamCampaignRules;
  const { types, enemies, levels, relics } = rules;
  let assetsPromise, active;

  /* 目的：只加载一次共享手绘图集，图片失败时仍保留可玩的后备画面；编写时间：2026-11-14。 */
  function assets() {
    return (
      assetsPromise ||
      (assetsPromise = Promise.all(
        [
          ["terrain", "campaign-terrain-v1.png"],
          ["units", "campaign-units-v2.png"],
          ["buildings", "building-icons-v1.webp"],
          ["skills", "weapon-icons-v2.png"],
        ].map(
          ([id, file]) =>
            new Promise((resolve) => {
              const im = new Image();
              const end = () =>
                resolve([id, im.complete && im.naturalWidth ? im : null]);
              im.onload = end;
              im.onerror = end;
              im.src = "assets/game/" + file;
              setTimeout(end, 7000);
            }),
        ),
      ).then(Object.fromEntries))
    );
  }
  const atlas = (c, img, index, x, y, size, alpha = 1) => {
    if (!img) return;
    const cw = img.width / 4,
      ch = img.height / 4;
    c.save();
    c.globalAlpha *= alpha;
    c.drawImage(
      img,
      (index % 4) * cw,
      Math.floor(index / 4) * ch,
      cw,
      ch,
      x - size / 2,
      y - size * 0.78,
      size,
      size,
    );
    c.restore();
  };
  const icon = (i, cls = "ct-building") =>
    `<span class="${cls}" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%" aria-hidden="true"></span>`;

  /* 目的：预计算道路分段和长度，供移动与集合点共用；编写时间：2026-11-14。 */
  function pathInfo(points) {
    let total = 0;
    const segments = [];
    for (let i = 1; i < points.length; i++) {
      const a = { x: points[i - 1][0], y: points[i - 1][1] },
        b = { x: points[i][0], y: points[i][1] },
        len = dist(a, b);
      segments.push({ a, b, len, start: total });
      total += len;
    }
    return { segments, total };
  }

  /* 目的：按行进距离取得敌人在既定道路上的位置；编写时间：2026-11-14。 */
  function position(route, d) {
    const seg =
        route.segments.find((s) => d <= s.start + s.len) ||
        route.segments.at(-1),
      t = clamp((d - seg.start) / seg.len, 0, 1);
    return {
      x: seg.a.x + (seg.b.x - seg.a.x) * t,
      y: seg.a.y + (seg.b.y - seg.a.y) * t,
      angle: Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x),
    };
  }

  /* 目的：把援军与兵营集合点落在最近的道路上；编写时间：2026-11-14。 */
  function closestPoint(routes, p) {
    let result = { x: p.x, y: p.y },
      best = Infinity;
    for (const route of routes)
      for (const seg of route.segments) {
        const dx = seg.b.x - seg.a.x,
          dy = seg.b.y - seg.a.y,
          t = clamp(
            ((p.x - seg.a.x) * dx + (p.y - seg.a.y) * dy) / seg.len ** 2,
            0,
            1,
          ),
          q = { x: seg.a.x + dx * t, y: seg.a.y + dy * t },
          d = dist(q, p);
        if (d < best) {
          best = d;
          result = q;
        }
      }
    return result;
  }

  /* 目的：为当前关卡预绘地表与道路，避免每帧重复绘制静态细节；编写时间：2026-11-14。 */
  function background(img, level) {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext("2d");
    if (img.terrain) {
      const tw = img.terrain.width / 2,
        th = img.terrain.height / 2;
      c.drawImage(
        img.terrain,
        (level.biome % 2) * tw,
        Math.floor(level.biome / 2) * th,
        tw,
        th,
        0,
        0,
        W,
        H,
      );
    } else {
      c.fillStyle = "#63864c";
      c.fillRect(0, 0, W, H);
    }
    c.lineCap = "round";
    c.lineJoin = "round";
    // 道路汇合时先合并描边，再画碎石和路边草丛，避免岔口被另一条路的边线切开。
    const snow = level.biome === 2;
    const road = new Path2D();
    for (const points of level.paths)
      points.forEach(([x, y], i) => (i ? road.lineTo(x, y) : road.moveTo(x, y)));
    for (const [width, color] of [
      [68, "#3b432f55"], [58, snow ? "#829eaf" : "#877043"],
      [48, snow ? "#c1d1d8" : "#c7ae75"], [34, snow ? "#d9e4e7" : "#d4bd88"],
    ]) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke(road);
    }
    c.lineWidth = 49;
    const leaf = ["#a0c44c", "#e4a248", "#ecfafa", "#af9646"][level.biome];
    for (const route of level.paths.map(pathInfo)) {
      for (let d = 4; d < route.total; d += 9) {
        const p = position(route, d), side = Math.sin(d * 6) > 0 ? 1 : -1;
        const offset = 29 + Math.cos(d) * 4;
        const x = p.x + Math.sin(p.angle) * offset * side;
        const y = p.y - Math.cos(p.angle) * offset * side;
        c.fillStyle = snow ? "#6d8e9f42" : "#876b443b";
        c.beginPath();
        c.ellipse(p.x + Math.sin(d) * 16, p.y + Math.cos(d) * 16, 3 + Math.sin(d), 1.5, d, 0, TAU);
        c.fill();
        if (c.isPointInStroke(road, x, y)) continue;
        c.fillStyle = "#483a2d70";
        c.beginPath();
        c.ellipse(x, y + 1, 5, 2.5, p.angle, 0, TAU);
        c.fill();
        c.fillStyle = snow ? "#b7d1db" : "#c2b287";
        c.beginPath();
        c.ellipse(x, y - 1, 4.5, 2.8, p.angle, 0, TAU);
        c.fill();
        if (Math.sin(d) > 0) {
          c.fillStyle = leaf;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x - 7, y - 7);
          c.lineTo(x - 2, y - 4);
          c.lineTo(x + 3, y - 10);
          c.fill();
        }
      }
    }
    return canvas;
  }

  /* 目的：挂载关卡塔防的进度、输入、战斗和画布生命周期；编写时间：2026-11-14。 */
  function mount(container) {
    let alive = true,
      raf,
      images = {},
      phase = "loading",
      s = null,
      ground = null,
      selected = null,
      focusObstacle = null,
      markedEnemy = null,
      castMode = null,
      pauseReturnFocus = null,
      aimPoint = null,
      last = 0,
      clock = 0,
      speed = A.read("campaign-speed", 1),
      automatic = A.read("campaign-assist", true),
      muted = true,
      audio,
      view = { x: 0, y: 0, scale: 1 },
      width = innerWidth,
      height = innerHeight;
    let progress = A.read("campaign-v1", {
        stars: {},
        upgrades: {},
        hero: 0,
        mode: "normal",
      }),
      selectedLevel = 0,
      selectedChallenge = false;
    container.innerHTML = `<section class="ct-shell"><canvas id="ct-canvas" aria-label="守望远征塔防战场" tabindex="0" inert></canvas><header class="ct-top"><a href="#/arcade">游戏大厅</a><strong>守望远征</strong><div id="ct-stats"></div><button id="ct-speed">${speed}×</button><button id="ct-pause">暂停</button><button id="ct-sound">声音关</button></header><div class="ct-bottom" id="ct-bottom" hidden inert><button id="ct-reinforce">援军 <kbd>Q</kbd></button><button id="ct-meteor">陨星 <kbd>E</kbd></button><button id="ct-hero">英雄自动</button><button id="ct-assist">自动援助</button>
      <details id="ct-wave-info"><summary><span>来敌情报</span>${A.icon("right")}</summary><div class="ct-wave-preview"></div></details>
      <button id="ct-next-wave" class="ct-primary">开始下一波</button></div><div class="ct-tip" id="ct-tip" role="status"></div><div id="ct-context" class="ct-context" hidden></div><div id="ct-overlay" class="ct-overlay"><p>正在展开远征地图…</p></div></section>`;
    const canvas = $("#ct-canvas"),
      ctx = canvas.getContext("2d"),
      overlay = $("#ct-overlay"),
      context = $("#ct-context"),
      battleTools = $("#ct-bottom");
    canvas.setAttribute("aria-keyshortcuts", "F");
    canvas.setAttribute("aria-description", "点敌人集火，或按 F 标记最靠近终点的敌人。再按一次取消。");
    const fontFamily = getComputedStyle(canvas).fontFamily;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const shell = $(".ct-shell");
    const forecast = $("#ct-wave-info");
    const kiteButton = document.createElement("button");
    kiteButton.id = "ct-kite";
    kiteButton.setAttribute("aria-keyshortcuts", "R");
    kiteButton.title = "点战场放纸鸢，风圈内敌人减速。提前收线，每个圈内敌人换 3 金币，最多 18 金币。";
    $("#ct-meteor").after(kiteButton);
    const forecastCaption = $("summary span", forecast);
    const forecastPreview = $(".ct-wave-preview", forecast);
    forecast.addEventListener("toggle", () => {
      if (!forecast.open) return;
      context.hidden = true;
      selected = null;
      cancelAim();
    });
    shell.addEventListener("pointerdown", (event) => {
      if (forecast.open && !forecast.contains(event.target)) forecast.open = false;
    }, true);
    shell.insertAdjacentHTML(
      "beforeend",
      '<div id="ct-aim" class="ct-aim" role="status" hidden><strong id="ct-aim-label"></strong><button id="ct-cancel-aim">取消</button></div>',
    );
    $("#ct-cancel-aim").onclick = () => {
      cancelAim();
      say("已取消，技能仍可使用。");
    };
    let dpr = 1;
    /* 目的：为手机留下独立布防面板区域，选塔时仍能看见完整战场；编写时间：2026-11-14。 */
    let paintNeeded = true, paintedPhase = "";
    function resize(hideMenu = true) {
      paintNeeded = true;
      width = innerWidth;
      height = innerHeight;
      dpr = Math.min(devicePixelRatio || 1, 2);
      if (
        canvas.width !== Math.round(width * dpr) ||
        canvas.height !== Math.round(height * dpr)
      ) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      const headerBottom = $(".ct-top").getBoundingClientRect().bottom;
      const bottom = $("#ct-bottom");
      const footerTop = bottom.hidden
        ? height - 80
        : bottom.getBoundingClientRect().top;
      const top = headerBottom + 10;
      const available = Math.max(1, footerTop - 10 - top);
      view.panelSpace =
        width <= 650 && height > width
          ? Math.min(270, Math.max(150, available - (H * width) / W - 16))
          : 0;
      const fieldHeight = Math.max(1, available - view.panelSpace);
      view.scale = Math.min(width / W, fieldHeight / H);
      view.x = (width - W * view.scale) / 2;
      view.y = top + (fieldHeight - H * view.scale) / 2;
      shell.style.setProperty("--ct-header-bottom", `${headerBottom}px`);
      shell.style.setProperty(
        "--ct-controls-height",
        `${bottom.hidden ? 80 : bottom.getBoundingClientRect().height}px`,
      );
      aimPoint = null;
      if (hideMenu) context.hidden = true;
    }
    resize();
    const chromeObserver = new ResizeObserver(() => {
      const visible = !context.hidden;
      resize(false);
      if (visible && s && selected !== null) positionContext(s.pads[selected]);
    });
    chromeObserver.observe($(".ct-top"));
    chromeObserver.observe($("#ct-bottom"));

    /* 目的：持续显示待释放技能，并为触屏提供直接取消入口；编写时间：2026-11-14。 */
    function updateAim() {
      $("#ct-aim").hidden = !castMode;
      $("#ct-aim-label").textContent = castMode
        ? {
            meteor: "选择陨星落点",
            reinforce: "选择援军位置",
            kite: "点战场放纸鸢",
            rally: "选择兵营集合点",
          }[castMode.kind]
        : "";
      shell.classList.toggle("is-aiming", !!castMode);
      kiteButton.setAttribute("aria-pressed", String(castMode?.kind === "kite"));
      $("#ct-meteor").setAttribute(
        "aria-pressed",
        String(castMode?.kind === "meteor"),
      );
      $("#ct-reinforce").setAttribute(
        "aria-pressed",
        String(castMode?.kind === "reinforce"),
      );
    }

    /* 目的：清除瞄准意图而不消耗技能，防止暂停和重试后误放；编写时间：2026-11-14。 */
    function cancelAim() {
      castMode = null;
      aimPoint = null;
      updateAim();
    }

    /* 目的：再次点击同一技能即可收起，新的瞄准操作统一替换旧意图；编写时间：2026-11-14。 */
    function armAim(mode) {
      if (castMode?.kind === mode.kind && castMode?.tower === mode.tower) {
        cancelAim();
        return false;
      }
      castMode = mode;
      aimPoint = null;
      context.hidden = true;
      updateAim();
      return true;
    }

    /* 目的：只保存已赢得的星章、营地强化及个人游戏选项；编写时间：2026-11-14。 */
    function save() {
      A.save("campaign-v1", progress);
    }

    /* 目的：短暂提示实际操作结果与当前可执行的行动；编写时间：2026-11-14。 */
    function say(text) {
      $("#ct-tip").textContent = text;
      $("#ct-tip").classList.add("show");
      say.until = performance.now() + 3300;
    }

    /* 目的：在玩家开启声音后播放轻量操作反馈；编写时间：2026-11-14。 */
    function tone(freq = 480) {
      if (muted) return;
      try {
        audio ||= new AudioContext();
        const o = audio.createOscillator(),
          g = audio.createGain();
        o.type = "triangle";
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.025, audio.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.1);
        o.connect(g);
        g.connect(audio.destination);
        o.start();
        o.stop(audio.currentTime + 0.1);
      } catch {}
    }
    const starTotal = () =>
        Object.values(progress.stars).reduce((a, b) => a + b, 0),
      spent = () =>
        Object.values(progress.upgrades).reduce((a, b) => a + b, 0) * 2;

    function showOverlay(open) {
      overlay.hidden = !open;
      canvas.inert = open;
      battleTools.inert = open;
      $("#ct-pause").disabled = open && phase !== "paused";
    }

    /* 目的：显示八关进度、难度与守护者选择，并退出未结束的战斗；编写时间：2026-11-14。 */
    function mapScreen(returnFocus) {
      markedEnemy = null;
      cancelAim();
      forecast.open = false;
      phase = "map";
      s = null;
      context.hidden = true;
      battleTools.hidden = true;
      showOverlay(true);
      hudMarkup.delete($("#ct-stats"));
      $("#ct-stats").textContent = "远征星章 " + starTotal();
      $("#ct-pause").hidden = true;
      overlay.innerHTML = `<div class="ct-campaign"><div class="ct-campaign-heading"><div><h1 data-title-art="tower-campaign">守望远征</h1><p>八场远征，选好阵容再出发。</p></div><div class="ct-campaign-tools"><a class="ct-free-link" href="#/defense">自由守城</a><button id="ct-camp">营地强化 · ${starTotal() - spent()}星</button></div></div><div class="ct-level-grid">${levels
        .map((l, i) => {
          const open = i === 0 || progress.stars[i - 1] > 0,
            stars = progress.stars[i] || 0;
          return `<button data-stage="${i}" class="ct-stage biome-${l.biome}" ${open ? "" : "disabled"}><span class="ct-stage-number">${String(i + 1).padStart(2, "0")}</span><strong>${l.title}</strong><span>${open ? `${l.waves}波 · ${l.paths.length}条路线` : "完成前一关解锁"}</span><b>${"★".repeat(stars)}${"☆".repeat(3 - stars)}</b></button>`;
        })
        .join(
          "",
        )}</div><div class="ct-map-options"><div class="ct-mode"><span>难度</span>${[
        ["relaxed", "轻松"],
        ["normal", "标准"],
        ["hard", "精英"],
      ]
        .map(
          ([id, name]) =>
            `<button data-ct-mode="${id}" aria-pressed="${progress.mode === id}">${name}</button>`,
        )
        .join(
          "",
        )}</div><div class="ct-heroes"><span>守护者</span>${["银影游侠", "御灵黑猫", "青岚剑士"].map((name, i) => `<button data-ct-hero="${i}" aria-pressed="${progress.hero === i}">${icon(8 + i, "ct-unit")}<span>${name}</span></button>`).join("")}</div></div></div>`;
      A.mountTitleArt(overlay);
      $$("[data-stage]").forEach(
        (b) => (b.onclick = () => brief(+b.dataset.stage)),
      );
      $(".ct-map-options", overlay).onclick = (event) => {
        const button = event.target.closest("[data-ct-mode], [data-ct-hero]");
        if (!button || button.getAttribute("aria-pressed") === "true") return;
        if (button.dataset.ctMode) progress.mode = button.dataset.ctMode;
        else progress.hero = Number(button.dataset.ctHero);
        $("[aria-pressed='true']", button.parentElement)?.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        save();
      };
      $("#ct-camp").onclick = camp;
      if (returnFocus) $(returnFocus, overlay)?.focus({ preventScroll: true });
    }

    /* 目的：用已赢得的星章购买永久强化并显示剩余星章；编写时间：2026-11-14。 */
    function camp() {
      phase = "camp";
      overlay.innerHTML = `<div class="ct-dialog"><h1>营地强化</h1><p>可用 ${starTotal() - spent()}星 · 每项2星，最高3级</p><div class="ct-camp-grid">${[
        ["power", "协同火力", "全部防御伤害 +6%", 0],
        ["economy", "远征补给", "每关开局金币 +25", 15],
        ["guard", "坚守意志", "士兵生命 +12%，英雄伤害 +6%", 13],
        ["spell", "法术研修", "援军与陨星冷却 -7%", 5],
      ]
        .map(
          ([id, name, text, i]) =>
            `<button data-camp="${id}" ${starTotal() - spent() < 2 || progress.upgrades[id] >= 3 ? "disabled" : ""}>${icon(i, "ct-skill")}<strong>${name} ${progress.upgrades[id] || 0}/3</strong><span>${text}</span></button>`,
        )
        .join(
          "",
        )}</div><button class="ct-primary" id="ct-map-back">返回地图</button></div>`;
      $$("[data-camp]").forEach(
        (b) =>
          (b.onclick = () => {
            const key = b.dataset.camp;
            if (starTotal() - spent() < 2 || (progress.upgrades[key] || 0) >= 3)
              return;
            progress.upgrades[key] = (progress.upgrades[key] || 0) + 1;
            save();
            camp();
          }),
      );
      const back = $("#ct-map-back");
      back.onclick = () => mapScreen("#ct-camp");
      ($("[data-camp]:enabled", overlay) || back).focus({ preventScroll: true });
    }

    /* 目的：介绍所选关卡的路线威胁与重玩挑战选项；编写时间：2026-11-14。 */
    function brief(i) {
      cancelAim();
      selectedLevel = i;
      selectedChallenge = false;
      phase = "brief";
      const l = levels[i];
      ground = background(images, l);
      overlay.innerHTML = `<div class="ct-dialog ct-brief"><span class="ct-chapter">第${i + 1}关 / ${levels.length}</span><h1>${l.title}</h1><p>${l.brief}</p><div class="ct-threats">${l.pool.map((id) => `<span>${icon(enemies[id].icon, "ct-unit")}<b>${enemies[id].name}</b></span>`).join("")}</div>${progress.stars[i] ? '<button id="ct-challenge" aria-pressed="false">挑战模式：更少金币，敌人更强</button>' : ""}<div class="ct-dialog-actions"><button id="ct-brief-back">返回地图</button><button class="ct-primary" id="ct-start">开始布防</button></div></div>`;
      const begin = $("#ct-start");
      begin.onclick = start;
      $("#ct-brief-back").onclick = () => mapScreen(`[data-stage="${i}"]`);
      if ($("#ct-challenge"))
        $("#ct-challenge").onclick = (e) => {
          selectedChallenge = !selectedChallenge;
          e.currentTarget.setAttribute(
            "aria-pressed",
            String(selectedChallenge),
          );
        };
      begin.focus({ preventScroll: true });
    }

    /* 目的：创建一场干净的新战斗，清空旧的选中和瞄准状态；编写时间：2026-11-14。 */
    function start() {
      cancelAim();
      forecast.open = false;
      delete forecastPreview.dataset.wave;
      const level = levels[selectedLevel],
        paths = level.paths.map(pathInfo);
      ground = background(images, level);
      const heroSpot = position(paths[0], paths[0].total * 0.74);
      s = {
        level: selectedLevel,
        levelData: level,
        paths,
        time: 0,
        gold:
          level.gold +
          (progress.upgrades.economy || 0) * 25 -
          (selectedChallenge ? 70 : 0),
        lives: 20,
        wave: 0,
        kills: 0,
        queue: [],
        spawnTimer: 0,
        countdown: null,
        waveElapsed: 0,
        casts: { meteor: 0, reinforce: 0 },
        kite: rules.newKite(),
        perks: [],
        nextRelic: 3,
        upcoming: rules.planWave(selectedLevel, 1),
        forecastPaths: [],
        fx: [],
        shots: [],
        numbers: [],
        enemies: [],
        soldiers: [],
        towers: [],
        cleared: 0,
        pads: level.pads.map(([x, y], i) => ({
          id: i,
          x,
          y,
          obstacle: level.blocked.includes(i)
            ? {
                hp: 150 + selectedLevel * 30,
                max: 150 + selectedLevel * 30,
                reward: 65 + selectedLevel * 8,
              }
            : null,
        })),
        hero: {
          x: heroSpot.x,
          y: heroSpot.y,
          tx: heroSpot.x,
          ty: heroSpot.y,
          hp: 220,
          max: 220,
          timer: 0,
          skill: 0,
          dead: 0,
          auto: true,
        },
        nextId: 1,
        relicChoices: [],
      };
      phase = "playing";
      selected = null;
      focusObstacle = null;
      markedEnemy = null;
      context.hidden = true;
      showOverlay(false);
      battleTools.hidden = false;
      $("#ct-pause").hidden = false;
      $("#ct-pause").textContent = "暂停";
      canvas.focus();
      hud();
      resize(false);
      say("点空塔位布防。第一座塔落成后，敌人将在 12 秒后进场。");
    }

    /* 目的：按既有难度和关卡曲线产生一个实际敌人；编写时间：2026-11-14。 */
    function spawn(type, pathIndex, at = 0, wave = s.wave) {
      at = Math.max(0, at);
      const spec = enemies[type],
        route = s.paths[pathIndex % s.paths.length],
        p = position(route, at),
        mode =
          progress.mode === "hard"
            ? 1.32
            : progress.mode === "relaxed"
              ? 0.78
              : 1,
        mult =
          (1 + selectedLevel * 0.18 + wave * 0.14) *
          (selectedLevel >= 4 ? 1.25 : 1) *
          mode *
          (selectedChallenge ? 1.2 : 1),
        hp = spec.hp * mult;
      s.enemies.push({
        id: s.nextId++,
        wave,
        type,
        spec,
        path: pathIndex % s.paths.length,
        travel: spec.flying
          ? dist(route.segments[0].a, route.segments.at(-1).b)
          : route.total,
        d: at,
        ...p,
        hp,
        max: hp,
        attack: 0,
        heal: 0,
        slow: 0,
        freeze: 0,
        poison: 0,
        burn: 0,
        flash: 0,
        summon: 8,
      });
    }

    /* 目的：在合法时机开波并结算提前迎敌奖励；编写时间：2026-11-14。 */
    function nextWave() {
      if (phase !== "playing" || s.queue.length || s.wave >= s.levelData.waves)
        return;
      const bonus = rules.earlyBonus(s);
      s.gold += bonus;
      if (forecast.open) {
        forecast.open = false;
        if (forecast.contains(document.activeElement)) canvas.focus({ preventScroll: true });
      }
      s.wave++;
      s.queue = s.upcoming;
      s.upcoming = rules.planWave(selectedLevel, s.wave + 1);
      s.spawnTimer = 0;
      s.countdown = -1;
      s.waveElapsed = 0;
      s.gold += 25 + selectedLevel * 2;
      s.hero.hp = Math.min(s.hero.max, s.hero.hp + 35);
      const call = s.wave === 1 ? "第一波来袭，点敌人集火" :
        `第${s.wave}波来袭${s.wave === s.levelData.waves ? " · 最后一波" : ""}`;
      say(bonus ? `${call} · 提前迎敌 +${bonus} 金币` : call);
      hud();
    }

    /* 目的：登记短暂战场特效，不改变战斗数值；编写时间：2026-11-14。 */
    function fx(x, y, r, color, kind = "circle", tx = 0, ty = 0) {
      s.fx.push({ x, y, r, color, kind, tx, ty, t: 0.45, max: 0.45 });
    }

    /* 目的：登记浮动的伤害、金币或生命反馈；编写时间：2026-11-14。 */
    function number(x, y, value, color = "#fff6c7") {
      s.numbers.push({ x, y, text: value, color, t: 0.9 });
      if (s.numbers.length > 40) s.numbers.shift();
    }

    /* 目的：按护甲与魔抗结算伤害，并处理持续效果和击杀奖励；编写时间：2026-11-14。 */
    function damage(enemy, raw, kind = "physical", extra = {}) {
      if (enemy.hp <= 0) return;
      const spec = enemy.spec,
        armor =
          kind === "magic" ? spec.magic : kind === "pure" ? 0 : spec.armor,
        amount = raw * (1 - armor * (extra.pierce ? 0.25 : 1));
      enemy.hp -= amount;
      enemy.flash = 0.09;
      if (extra.slow) enemy.slow = Math.max(enemy.slow, 2);
      if (extra.poison) enemy.poison = Math.max(enemy.poison, 4);
      if (extra.burn) enemy.burn = Math.max(enemy.burn, 3);
      if (extra.knock) enemy.d = Math.max(0, enemy.d - extra.knock);
      if (amount > 10 && Math.random() < 0.24)
        number(enemy.x, enemy.y - 28, Math.ceil(amount));
      if (enemy.hp <= 0) {
        s.kills++;
        if (s.kite.charge < rules.kite.cost) s.kite.charge++;
        s.gold += Math.round(
          spec.gold *
            (s.perks.includes("bounty") ? 1.25 : 1) *
            (selectedLevel >= 3 ? 0.75 : 1),
        );
        fx(enemy.x, enemy.y, 25, "#f5cc75");
        tone(540);
        if (spec.split) {
          spawn("skeleton", enemy.path, enemy.d - 12, enemy.wave);
          spawn("skeleton", enemy.path, enemy.d - 25, enemy.wave);
        }
        if (spec.boss) s.gold += 150;
      }
    }

    /* 目的：让真实攻击消耗障碍生命，清完后发放补给并开放塔位；编写时间：2026-11-14。 */
    function obstacleHit(pad, raw) {
      const o = pad.obstacle;
      if (!o) return;
      o.hp -= raw * (s.perks.includes("burn") ? 1.4 : 1);
      fx(pad.x, pad.y, 15, "#d7b879");
      if (o.hp <= 0) {
        s.gold += Math.round(
          o.reward * (s.perks.includes("bounty") ? 1.25 : 1),
        );
        s.cleared++;
        pad.obstacle = null;
        number(pad.x, pad.y - 40, "+" + o.reward);
        say("清障完成 · 新塔位与金币到手");
        if (focusObstacle === pad.id) focusObstacle = null;
        context.hidden = true;
      }
    }

    /* 目的：让选敌与弹丸命中共用炮塔只对地的限制；编写时间：2026-11-14。 */
    function canHitFlying(tower) {
      return tower.type !== "cannon";
    }
    function inFiringRange(tower, enemy, range) {
      return enemy.hp > 0 && (!enemy.spec.flying || canHitFlying(tower)) && dist(tower, enemy) < range;
    }
    function markEnemy(enemy) {
      markedEnemy = enemy === markedEnemy ? null : enemy;
      if (markedEnemy) focusObstacle = null;
      context.hidden = true;
      selected = null;
      if (!markedEnemy) return say("已取消集火。");
      const supported = s.towers.some(t => t.type !== "barracks" && inFiringRange(t, enemy, effectiveRange(t)));
      say(`已标记${enemy.spec.name}${supported ? "，附近火力优先攻击。" : "，进入射程后优先攻击。"}`);
    }

    /* 目的：产生会追踪目标的飞行物，并携带发射塔的空中命中规则；编写时间：2026-11-14。 */
    function shoot(t, target, raw, kind, extra = {}) {
      if (target.obstacle) {
        obstacleHit(target, raw);
        fx(t.x, t.y, 0, types[t.type].color, "line", target.x, target.y);
        return;
      }
      s.shots.push({
        x: t.x,
        y: t.y - 25,
        target,
        damage: raw,
        kind,
        hitsFlying: canHitFlying(t),
        extra,
        t: 1.5,
        speed: t.type === "cannon" ? 340 : 600,
        color: types[t.type]?.color || "#a4e5ff",
        r: t.type === "cannon" ? 7 : 3,
      });
    }

    /* 目的：将画面中的范围圈和实际射程连接到同一套规则；编写时间：2026-11-14。 */
    function effectiveRange(t) {
      return rules.towerStats(t, progress.upgrades, s.perks).range;
    }

    /* 校验塔位和金币，桌面建造后让出战场，便于接着布防。 */
    function build(type) {
      if (phase !== "playing" || selected === null) return;
      const pad = s.pads[selected],
        spec = types[type];
      if (pad.obstacle || s.towers.some((t) => t.pad === pad.id)) return;
      if (s.gold < spec.cost) {
        say("金币还不够，击败敌人或清障可以获得金币。");
        return;
      }
      s.gold -= spec.cost;
      const rally = closestPoint(s.paths, pad),
        t = {
          id: s.nextId++,
          pad: pad.id,
          type,
          x: pad.x,
          y: pad.y,
          level: 1,
          timer: 0,
          branch: null,
          rally,
          target: "front",
          spent: spec.cost,
          soldierTimers: [],
        };
      s.towers.push(t);
      const first = s.wave === 0 && s.countdown === null;
      if (first) s.countdown = 12;
      fx(pad.x, pad.y, 65, "#f6df9c");
      tone(720);
      if (width >= 1000 && height > 500 && matchMedia("(pointer: fine)").matches) {
        closeContext();
        if (first) say(`${spec.name}已建成。点塔可升级，点空位可继续布防。`);
      } else showContext(pad);
      hud();
    }
    function closeContext() {
      const restoreFocus = context.contains(document.activeElement);
      context.hidden = true;
      selected = null;
      if (restoreFocus) canvas.focus({ preventScroll: true });
    }
    function sellValue(tower) {
      return s.wave === 0 && !tower.hasFired ? tower.spent : Math.floor(tower.spent * 0.7);
    }
    function sellCaption(tower) {
      return (s.wave === 0 && !tower.hasFired ? "撤回 +" : "出售 +") + sellValue(tower);
    }

    /* 目的：使用统一规则刷新升阶收益，现存士兵保持原有血量比例；编写时间：2026-11-14。 */
    function upgradeTower(branch) {
      if (phase !== "playing") return;
      const t = s.towers.find((t) => t.pad === selected);
      if (!t) return;
      const cost = rules.upgradeCost(t.level);
      if (s.gold < cost) {
        say("再攒一些金币就能升级。");
        return;
      }
      if (t.level >= 4) return;
      s.gold -= cost;
      t.spent += cost;
      t.level++;
      if (branch) t.branch = branch;
      const soldier = rules.soldierStats(t, progress.upgrades, s.perks);
      for (const unit of s.soldiers.filter(
        (u) => u.tower === t.id && u.hp > 0,
      )) {
        const health = clamp(unit.hp / unit.max, 0, 1);
        unit.max = soldier.hp;
        unit.hp = unit.max * health;
        unit.damage = soldier.damage;
      }
      fx(t.x, t.y, 80, "#b5f1d8");
      say(
        branch
          ? types[t.type].branches.find((b) => b[0] === branch)[1] +
              " · 专精就绪"
          : "防御塔提升至" + t.level + "级",
      );
      tone(900);
      showContext(s.pads[selected]);
      hud();
    }
    /* 目的：在扣费前展示现有与升级后的真实能力，兵营使用同一套单兵规则；编写时间：2026-11-14。 */
    function towerStatsMarkup(tower) {
      const next =
        tower.level < 3 ? { ...tower, level: tower.level + 1 } : null;
      const current =
        tower.type === "barracks"
          ? rules.soldierStats(tower, progress.upgrades, s.perks)
          : rules.towerStats(tower, progress.upgrades, s.perks);
      const future = next
        ? tower.type === "barracks"
          ? rules.soldierStats(next, progress.upgrades, s.perks)
          : rules.towerStats(next, progress.upgrades, s.perks)
        : null;
      const rows =
        tower.type === "barracks"
          ? [
              ["人数", current.count, future?.count],
              ["单兵伤害", current.damage, future?.damage],
              ["单兵生命", current.hp, future?.hp],
            ]
          : [
              ["单发伤害", current.damage, future?.damage],
              [
                "射程",
                Math.round(current.range),
                future ? Math.round(future.range) : null,
              ],
              [
                "攻速/秒",
                1 / current.interval,
                future ? 1 / future.interval : null,
              ],
            ];
      const number = (value) => Math.round(value * 10) / 10;
      return `<dl class="ct-tower-stats">${rows.map(([label, value, after]) => `<div><dt>${label}</dt><dd>${number(value)}${after != null && number(after) !== number(value) ? `<span>→${number(after)}</span>` : ""}</dd></div>`).join("")}</dl>`;
    }

    /* 目的：手机将菜单停靠在战场下方，桌面菜单跟随塔位并避开控制栏；编写时间：2026-11-14。 */
    function positionContext(pad) {
      const footerTop = $("#ct-bottom").getBoundingClientRect().top;
      const headerBottom = $(".ct-top").getBoundingClientRect().bottom;
      const compact = width > 650 && height <= 500;
      context.classList.toggle("is-landscape", compact);
      context.classList.remove("is-rail");
      if (width <= 650) {
        context.style.width = `${width - 16}px`;
        context.style.left = "8px";
        context.style.top = "auto";
        context.style.bottom = `${height - footerTop + 10}px`;
        context.style.maxHeight = `${Math.min(270, view.panelSpace || 270)}px`;
      } else {
        const sideSpace = (width - W * view.scale) / 2;
        if (compact && sideSpace >= 172) {
          const railWidth = Math.min(180, sideSpace - 12);
          context.classList.add("is-rail");
          context.style.width = `${railWidth}px`;
          context.style.left = `${width - railWidth - 8}px`;
          context.style.top = `${headerBottom + 10}px`;
          context.style.bottom = "auto";
          context.style.maxHeight = `${footerTop - headerBottom - 20}px`;
          return;
        }
        const boxWidth = Math.min(
          compact && context.classList.contains("is-build") ? 450 : 320,
          width - 24,
        );
        context.style.width = `${boxWidth}px`;
        context.style.bottom = "auto";
        context.style.maxHeight = `${Math.max(180, footerTop - headerBottom - 30)}px`;
        context.style.left = `${clamp(view.x + pad.x * view.scale + 30, 12, width - boxWidth - 12)}px`;
        const boxHeight = context.getBoundingClientRect().height;
        context.style.top = `${clamp(view.y + pad.y * view.scale - 125, headerBottom + 10, Math.max(headerBottom + 10, footerTop - boxHeight - 10))}px`;
      }
    }

    /* 目的：根据所选塔位显示建造、升阶或清障操作；编写时间：2026-11-14。 */
    function showContext(pad) {
      const previous = context.contains(document.activeElement)
        ? document.activeElement
        : null;
      if (previous)
        queueMicrotask(() => {
          if (
            !alive ||
            phase !== "playing" ||
            context.hidden ||
            (document.activeElement !== document.body &&
              document.activeElement !== previous)
          )
            return;
          const same = previous.id
            ? document.getElementById(previous.id)
            : previous.dataset.ctBranch
              ? context.querySelector(
                  `[data-ct-branch="${previous.dataset.ctBranch}"]`,
                )
              : null;
          const candidates = [
            same,
            ...[
              "#ct-upgrade",
              "[data-ct-branch]",
              "#ct-target",
              "[data-ct-build]",
              "[data-close]",
            ].flatMap((selector) => [...context.querySelectorAll(selector)]),
          ];
          candidates
            .find(
              (node) =>
                node &&
                context.contains(node) &&
                !node.disabled &&
                node.getClientRects().length,
            )
            ?.focus({ preventScroll: true });
        });
      cancelAim();
      selected = pad.id;
      const t = s.towers.find((t) => t.pad === pad.id);
      context.hidden = false;
      context.classList.toggle("is-build", !pad.obstacle && !t);
      context.classList.toggle("is-branches", t?.level === 3);
      let html = "";
      if (pad.obstacle) {
        focusObstacle = pad.id;
        markedEnemy = null;
        html = `<div class="ct-context-title"><strong>封存的补给箱</strong><button data-close aria-label="关闭">×</button></div><p>附近炮塔会优先清理。奖励${pad.obstacle.reward}金币并解锁塔位。</p><button class="ct-primary" id="ct-clear-focus">${focusObstacle === pad.id ? "取消优先清障" : "标记清障"}</button>`;
      } else if (!t) {
        html = `<div class="ct-context-title"><strong>选择防御塔</strong><button data-close aria-label="关闭">×</button></div><div class="ct-build-grid">${Object.entries(
          types,
        )
          .map(
            ([id, spec], index) =>
              `<button data-ct-build="${id}" aria-keyshortcuts="${index + 1}" ${s.gold < spec.cost ? "disabled" : ""}>${icon(spec.icon)}<strong>${spec.name}</strong><span>${spec.cost}金币</span></button>`,
          )
          .join("")}</div>`;
      } else {
        const branch = types[t.type].branches.find((b) => b[0] === t.branch),
          cost = rules.upgradeCost(t.level);
        html = `<div class="ct-context-title"><strong>${branch?.[1] || types[t.type].name} · ${t.level}级</strong><button data-close aria-label="关闭">×</button></div>${t.level === 3 ? "" : `<p>${branch?.[2] || types[t.type].text}</p>${towerStatsMarkup(t)}`}${t.level < 3 ? `<button class="ct-primary" id="ct-upgrade" ${s.gold < cost ? "disabled" : ""}>升级 · ${cost}金币</button>` : t.level === 3 ? `<div class="ct-branches">${types[t.type].branches.map(([id, name, text]) => `<button data-ct-branch="${id}" ${s.gold < cost ? "disabled" : ""}><strong>${name}</strong><span>${text}</span><b>${cost}金币</b></button>`).join("")}</div>` : '<div class="ct-maxed">专精能力自动生效</div>'}<div class="ct-context-foot"><button id="ct-target">${t.type === "barracks" ? "调整集合点" : { front: "优先前排", strong: "优先强敌", air: "优先飞行" }[t.target]}</button><button id="ct-sell">${sellCaption(t)}</button></div>`;
      }
      context.innerHTML = html;
      positionContext(pad);
      $("[data-close]", context).onclick = closeContext;
      $$("[data-ct-build]").forEach(
        (b) => (b.onclick = () => build(b.dataset.ctBuild)),
      );
      if ($("#ct-upgrade")) $("#ct-upgrade").onclick = () => upgradeTower();
      $$("[data-ct-branch]").forEach(
        (b) => (b.onclick = () => upgradeTower(b.dataset.ctBranch)),
      );
      if ($("#ct-sell"))
        $("#ct-sell").onclick = () => {
          s.gold += sellValue(t);
          s.towers = s.towers.filter((v) => v !== t);
          s.soldiers = s.soldiers.filter((v) => v.tower !== t.id);
          if (!s.wave && !s.towers.length && !t.hasFired) s.countdown = null;
          showContext(pad);
          hud();
        };
      if ($("#ct-target"))
        $("#ct-target").onclick = () => {
          if (t.type === "barracks") {
            armAim({ kind: "rally", tower: t.id });
            say("点一下路面，士兵会去新的集合点。");
          } else {
            const order = canHitFlying(t) ? ["front", "strong", "air"] : ["front", "strong"];
            t.target = order[(order.indexOf(t.target) + 1) % order.length];
            showContext(pad);
          }
        };
      if ($("#ct-clear-focus"))
        $("#ct-clear-focus").onclick = () => {
          focusObstacle = null;
          context.hidden = true;
          say("恢复正常攻击顺序。");
        };
    }

    /* 目的：暂停战场并提供三选一的局内祝福；编写时间：2026-11-14。 */
    function chooseRelic() {
      cancelAim();
      phase = "relic";
      context.hidden = true;
      const available = relics.filter((r) => !s.perks.includes(r.id)),
        shuffle = [...available].sort(() => Math.random() - 0.5).slice(0, 3);
      s.relicChoices = shuffle;
      showOverlay(true);
      overlay.innerHTML = `<div class="ct-dialog ct-relic"><h1 id="ct-relic-heading" tabindex="-1">获得一次战场祝福</h1><p>这次远征中持续生效。选一种，让阵容继续成长。</p><div class="ct-relic-grid">${shuffle.map((r, i) => `<button data-relic="${i}">${icon(r.icon, "ct-skill")}<h2>${r.name}</h2><p>${r.text}</p></button>`).join("")}</div></div>`;
      $("#ct-relic-heading").focus();
      $$("[data-relic]").forEach(
        (b) =>
          (b.onclick = () => {
            const r = shuffle[+b.dataset.relic];
            s.perks.push(r.id);
            s.relicChoices = [];
            phase = "playing";
            showOverlay(false);
            canvas.focus({ preventScroll: true });
            say(r.name + " · 已生效");
          }),
      );
    }

    /* 目的：结算实际胜负与星章，清除待放技能并提供下一步入口；编写时间：2026-11-14。 */
    function finish(win) {
      cancelAim();
      phase = win ? "won" : "lost";
      context.hidden = true;
      showOverlay(true);
      let stars = 0;
      if (win) {
        stars = s.lives >= 18 ? 3 : s.lives >= 10 ? 2 : 1;
        progress.stars[selectedLevel] = Math.max(
          stars,
          progress.stars[selectedLevel] || 0,
        );
        save();
      }
      const full = s.cleared === s.levelData.blocked.length;
      const next = win && selectedLevel < levels.length - 1;
      overlay.innerHTML = `<div class="ct-dialog ct-result" data-result="${phase}">
        ${win ? `<div class="ct-result-stars">${"★".repeat(stars) + "☆".repeat(3 - stars)}</div>` : ""}
        <h1 id="ct-result-heading" tabindex="-1">${win ? s.levelData.title + " · 守住了" : "防线失守"}</h1>
        <p>剩余${Math.max(0, s.lives)}生命 · 击破${s.kills} · 清障${s.cleared}/${s.levelData.blocked.length}${full ? " · 全清勋章" : ""}</p>
        ${s.kite.flown ? `<p>放飞纸鸢 ${s.kite.flown} 次 · 收线换得 ${s.kite.earned} 金币</p>` : ""}
        ${s.perks.length ? `<div class="ct-result-perks">${s.perks.map((id) => relics.find((r) => r.id === id)?.name).join(" / ")}</div>` : ""}
        <div class="ct-dialog-actions"><button id="ct-retry">再战本关</button><button class="ct-primary" id="ct-result-next"${next ? " data-next-stage" : ""}>${next ? "下一关" : "远征地图"}</button></div>
        <a href="#/arcade">返回游戏大厅</a>
      </div>`;
      $("#ct-retry").onclick = start;
      $("#ct-result-next").onclick = () =>
        next ? brief(selectedLevel + 1) : mapScreen(`[data-stage="${selectedLevel}"]`);
      $("#ct-result-heading").focus();
      tone(win ? 1000 : 140);
    }

    function useKite(point) {
      if (phase !== "playing") return;
      const kite = s.kite;
      if (kite.field) {
        const { x, y } = kite.field;
        const coins = rules.reelKite(kite, s.enemies);
        if (!coins) return say("风圈里还没有敌人，等他们进圈再收线。");
        s.gold += coins;
        number(x, y - 30, `+${coins} 金币`, "#ffdc7d");
        fx(x, y, rules.kite.radius, "#ffe5a4", "reel");
        say(`收线得到 ${coins} 金币，风圈已散。`);
        tone(760);
      } else {
        if (kite.charge < rules.kite.cost) return say(`再击破 ${rules.kite.cost - kite.charge} 名敌人就能放纸鸢。`);
        if (!s.queue.length && !s.enemies.length) return say("等敌人进场，再放纸鸢让他们慢下来。");
        if (!point) {
          forecast.open = false;
          if (armAim({ kind: "kite" })) say("风圈能减速 6 秒。提前收线，圈里的敌人越多，金币越多。");
          return;
        }
        if (!rules.launchKite(kite, point)) return;
        cancelAim();
        say("点「收线」可换金币。想多拦一会儿，就让风圈自行散去。");
        tone(640);
      }
      hud();
    }

    /* 目的：只在有效落点释放技能，瞄准和取消均不消耗冷却；编写时间：2026-11-14。 */
    function cast(kind, p) {
      if (kind === "kite") return useKite(p);
      if (phase !== "playing" || s.countdown === null || s.casts[kind] > 0) return;
      if (!p) {
        if (!armAim({ kind })) return;
        say(
          kind === "meteor"
            ? "点选敌群落下陨星。"
            : "点一下道路，派出援军拦截。",
        );
        return;
      }
      if (kind === "meteor") {
        const boost = s.perks.includes("spells") ? 1.25 : 1;
        for (const e of s.enemies)
          if (e.hp > 0 && dist(e, p) < 140)
            damage(e, 210 * boost, "pure", { burn: true });
        fx(p.x, p.y, 145, "#ffbd6a", "meteor");
        s.casts.meteor =
          40 *
          (1 - (progress.upgrades.spell || 0) * 0.07) *
          (s.perks.includes("spells") ? 0.65 : 1);
      } else {
        const q = closestPoint(s.paths, p);
        for (let i = 0; i < 3; i++)
          s.soldiers.push({
            tower: null,
            x: q.x + (i - 1) * 15,
            y: q.y + 8,
            hp: 130,
            max: 130,
            timer: 0,
            life: 18,
            damage: 12,
          });
        fx(q.x, q.y, 65, "#aeeacf");
        s.casts.reinforce = 23 * (1 - (progress.upgrades.spell || 0) * 0.07);
      }
      if (castMode?.kind === kind) cancelAim();
      tone(350);
      hud();
    }

    /* 目的：按固定上限时间推进敌人、防御、英雄与自动援助；编写时间：2026-11-14。 */
    function step(dt) {
      clock += dt;
      if (s.countdown === null) return;
      s.time += dt;
      s.waveElapsed += dt;
      rules.advanceKite(s.kite, dt);
      for (const key in s.casts) s.casts[key] = Math.max(0, s.casts[key] - dt);
      if (s.queue.length) {
        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const entry = s.queue.shift();
          spawn(entry.type, entry.path);
          s.spawnTimer =
            0.6 - Math.min(0.26, selectedLevel * 0.025 + s.wave * 0.012);
        }
      }
      if (rules.relicReady(s)) {
        s.nextRelic += 3;
        chooseRelic();
        return;
      }
      if (!s.queue.length && !s.enemies.some((e) => e.hp > 0)) {
        if (castMode?.kind === "kite") cancelAim();
        if (s.wave === s.levelData.waves) {
          finish(true);
          return;
        }
        if (s.countdown < 0) s.countdown = 7;
        s.countdown -= dt;
        if (s.countdown <= 0) nextWave();
      }
      for (const t of s.towers) {
        t.recoil = Math.max(0, (t.recoil || 0) - dt);
        if (t.type === "barracks") {
          const soldier = rules.soldierStats(t, progress.upgrades, s.perks);
          const count = soldier.count;
          for (let i = 0; i < count; i++) {
            if (
              s.soldiers.some(
                (u) => u.tower === t.id && u.slot === i && u.hp > 0,
              )
            )
              continue;
            t.soldierTimers[i] = (t.soldierTimers[i] ?? 0) - dt;
            if (t.soldierTimers[i] <= 0) {
              const max = soldier.hp;
              s.soldiers.push({
                tower: t.id,
                slot: i,
                x: t.rally.x + (i - 1) * 18,
                y: t.rally.y + 9,
                hp: max,
                max,
                timer: 0,
                life: Infinity,
                damage: soldier.damage,
              });
              t.soldierTimers[i] = s.perks.includes("soldiers") ? 8 : 12;
            }
          }
          continue;
        }
        t.timer -= dt;
        if (t.timer > 0) continue;
        const range = effectiveRange(t);
        let target =
          focusObstacle !== null &&
          s.pads[focusObstacle].obstacle &&
          dist(t, s.pads[focusObstacle]) < range
            ? s.pads[focusObstacle]
            : null;
        const candidates = s.enemies.filter(e => inFiringRange(t, e, range));
        candidates.sort((a, b) => {
          if (a === markedEnemy) return -1;
          if (b === markedEnemy) return 1;
          if (t.target === "strong") return b.hp - a.hp;
          if (t.target === "air" && !!a.spec.flying !== !!b.spec.flying)
            return b.spec.flying ? 1 : -1;
          return b.d / b.travel - a.d / a.travel;
        });
        target ||= candidates[0];
        if (!target)
          target = s.pads.find((p) => p.obstacle && dist(t, p) < range);
        if (!target) continue;
        t.hasFired = true;
        const stats = rules.towerStats(t, progress.upgrades, s.perks);
        const raw = stats.damage,
          kind = stats.kind;
        t.timer = stats.interval;
        t.recoil = 0.18;
        const extra = {
          pierce: t.branch === "sniper",
          slow:
            t.branch === "frost" ||
            (s.perks.includes("frost") && t.type === "mage"),
          poison: t.branch === "ranger",
          burn:
            t.branch === "flame" ||
            (s.perks.includes("burn") && t.type === "cannon"),
          splash:
            t.type === "cannon"
              ? t.branch === "siege"
                ? 100
                : 65
              : t.branch === "frost"
                ? 50
                : 0,
          knock: t.branch === "siege" ? 15 : 0,
        };
        shoot(t, target, raw, kind, extra);
        if (target.spec) {
          if (s.perks.includes("arrows") && t.type === "arrow")
            shoot(t, candidates[1] || target, raw * 0.65, kind, extra);
          if (
            t.branch === "storm" ||
            (s.perks.includes("conduct") && t.type === "mage")
          ) {
            for (const e of candidates.slice(1, t.branch === "storm" ? 4 : 2)) {
              damage(e, raw * 0.65 * (e.slow > 0 ? 1.35 : 1), "magic");
              fx(target.x, target.y, 0, "#c6c3ff", "line", e.x, e.y);
            }
          }
        }
      }
      const h = s.hero;
      h.timer -= dt;
      h.skill -= dt;
      if (h.dead > 0) {
        h.dead -= dt;
        if (h.dead <= 0) {
          h.hp = h.max;
          const p = position(s.paths[0], s.paths[0].total * 0.75);
          h.x = h.tx = p.x;
          h.y = h.ty = p.y;
        }
      } else {
        const threats = s.enemies
            .filter((e) => e.hp > 0)
            .sort((a, b) => b.d / b.travel - a.d / a.travel),
          front = threats[0];
        if (h.auto && front) {
          const p = position(
            s.paths[front.path],
            clamp(
              front.d + 60,
              s.paths[front.path].total * 0.4,
              s.paths[front.path].total * 0.88,
            ),
          );
          h.tx = p.x;
          h.ty = p.y + 20;
        }
        const d = Math.hypot(h.tx - h.x, h.ty - h.y);
        if (d > 8) {
          h.x += ((h.tx - h.x) / d) * 130 * dt;
          h.y += ((h.ty - h.y) / d) * 130 * dt;
        }
        const target = threats.find(
          (e) => dist(e, h) < (progress.hero === 1 ? 140 : 180),
        );
        if (target && h.timer <= 0) {
          h.timer = 0.8;
          damage(
            target,
            25 *
              (1 + (progress.upgrades.guard || 0) * 0.06) *
              (s.perks.includes("hero") ? 1.5 : 1),
            progress.hero === 1 ? "magic" : "physical",
          );
          fx(h.x, h.y - 22, 0, "#b4e8f6", "line", target.x, target.y);
          if (h.skill <= 0) {
            h.skill = s.perks.includes("hero") ? 5 : 8;
            for (const e of threats)
              if (dist(e, target) < 100)
                damage(e, 38, "magic", { slow: progress.hero === 1 });
            fx(
              target.x,
              target.y,
              90,
              progress.hero === 1 ? "#a5f0c7" : "#b9d6ff",
            );
          }
        }
        h.hp = Math.min(h.max, h.hp + dt * 2);
      }
      for (const u of s.soldiers) {
        if (u.hp <= 0) continue;
        u.life -= dt;
        if (u.life <= 0) {
          u.hp = 0;
          continue;
        }
        u.timer -= dt;
        const t = s.towers.find((t) => t.id === u.tower);
        if (t) {
          const base = t.rally,
            i = u.slot;
          const desired = { x: base.x + (i - 1) * 17, y: base.y + 8 },
            d = dist(u, desired);
          if (d > 12) {
            u.x += ((desired.x - u.x) / d) * 75 * dt;
            u.y += ((desired.y - u.y) / d) * 75 * dt;
          }
          if (t.branch === "paladin") u.hp = Math.min(u.max, u.hp + dt * 5);
        }
        const e = s.enemies.find(
          (e) => e.hp > 0 && !e.spec.flying && dist(e, u) < 53,
        );
        if (e && u.timer <= 0) {
          u.timer = 0.85;
          damage(e, u.damage, "physical");
          fx(e.x, e.y, 14, "#ffe7b1");
        }
      }
      for (const e of [...s.enemies]) {
        if (e.hp <= 0) continue;
        e.attack -= dt;
        e.flash = Math.max(0, e.flash - dt);
        e.slow = Math.max(0, e.slow - dt);
        e.freeze = Math.max(0, e.freeze - dt);
        if (e.poison > 0) {
          e.poison -= dt;
          damage(e, dt * 10, "pure");
        }
        if (e.burn > 0) {
          e.burn -= dt;
          damage(e, dt * 14, "pure");
        }
        if (e.hp <= 0) continue;
        if (e.spec.heal) {
          e.heal -= dt;
          if (e.heal <= 0) {
            e.heal = 2.5;
            for (const other of s.enemies)
              if (other.hp > 0 && dist(other, e) < 110)
                other.hp = Math.min(other.max, other.hp + other.max * 0.07);
            fx(e.x, e.y, 100, "#9bdf9b");
          }
        }
        if (e.spec.boss) {
          e.summon -= dt;
          if (e.summon <= 0) {
            e.summon = 9;
            spawn("skeleton", e.path, e.d - 30, e.wave);
            spawn("skeleton", e.path, e.d - 50, e.wave);
            fx(e.x, e.y, 75, "#dda3ff");
          }
        }
        if (
          !e.spec.flying &&
          h.dead <= 0 &&
          dist(e, h) < (e.spec.boss ? 85 : 42) &&
          e.attack <= 0
        ) {
          h.hp -= e.spec.attack;
          e.attack = 0.9;
          if (h.hp <= 0) {
            h.dead = 12;
            say("英雄暂时撤退，12秒后重返战场。");
          }
        }
        const block = !e.spec.flying
          ? s.soldiers.find((u) => u.hp > 0 && dist(u, e) < 43)
          : null;
        if (block) {
          if (e.attack <= 0) {
            e.attack = 0.9;
            block.hp -= e.spec.attack;
            if (e.spec.boss)
              for (const u of s.soldiers)
                if (u !== block && dist(u, e) < 70) u.hp -= e.spec.attack * 0.5;
            fx(block.x, block.y, 13, "#f6aaa0");
          }
        } else {
          e.d += e.spec.speed * rules.travelRate(s.kite.field, e) * dt;
          if (e.spec.flying) {
            const a = s.paths[e.path].segments[0].a,
              b = s.paths[e.path].segments.at(-1).b,
              t = clamp(e.d / e.travel, 0, 1);
            e.x = a.x + (b.x - a.x) * t;
            e.y = a.y + (b.y - a.y) * t;
          } else Object.assign(e, position(s.paths[e.path], e.d));
        }
        if (e.d >= e.travel) {
          const cost = rules.lifeCost(e.type);
          s.lives -= cost;
          e.hp = 0;
          number(e.x - 25, e.y - 30, "−" + cost, "#fa8d80");
          if (s.lives <= 0) {
            finish(false);
            return;
          }
        }
      }
      for (const shot of s.shots) {
        shot.t -= dt;
        const target = shot.target;
        if (target.hp <= 0) {
          shot.t = 0;
          continue;
        }
        const d = dist(shot, target);
        if (d < shot.speed * dt + 8) {
          shot.t = 0;
          if (shot.extra.splash) {
            for (const e of s.enemies)
              if (
                e.hp > 0 &&
                (!e.spec.flying || shot.hitsFlying) &&
                dist(e, target) < shot.extra.splash
              )
                damage(e, shot.damage, shot.kind, shot.extra);
            fx(target.x, target.y, shot.extra.splash, "#f4ba75");
          } else damage(target, shot.damage, shot.kind, shot.extra);
        } else {
          shot.x += ((target.x - shot.x) / d) * shot.speed * dt;
          shot.y += ((target.y - shot.y) / d) * shot.speed * dt;
        }
      }
      if (automatic) {
        const threats = s.enemies
          .filter((e) => e.hp > 0)
          .sort((a, b) => b.d / b.travel - a.d / a.travel);
        if (
          (threats.length > 6 || threats.some((e) => e.spec.boss)) &&
          s.casts.meteor <= 0 &&
          castMode?.kind !== "meteor"
        ) {
          const target =
            threats.find(
              (e) => threats.filter((v) => dist(e, v) < 125).length >= 5,
            ) || threats.find((e) => e.spec.boss);
          if (target) cast("meteor", target);
        }
        if (
          s.casts.reinforce <= 0 &&
          castMode?.kind !== "reinforce" &&
          threats.some((e) => !e.spec.flying && e.d / e.travel > 0.65)
        ) {
          const e = threats.find(
            (e) => !e.spec.flying && e.d / e.travel > 0.65,
          );
          cast(
            "reinforce",
            position(
              s.paths[e.path],
              Math.min(s.paths[e.path].total - 80, e.d + 35),
            ),
          );
        }
      }
      for (const f of s.fx) f.t -= dt;
      for (const n of s.numbers) {
        n.t -= dt;
        n.y -= dt * 22;
      }
      s.enemies = s.enemies.filter((e) => e.hp > 0);
      if (markedEnemy && markedEnemy.hp <= 0) markedEnemy = null;
      s.soldiers = s.soldiers.filter((u) => u.hp > 0);
      s.shots = s.shots.filter((p) => p.t > 0);
      s.fx = s.fx.filter((f) => f.t > 0);
      s.numbers = s.numbers.filter((n) => n.t > 0);
    }
    /* 目的：瞄准时预览真实覆盖范围，援军和集合点会显示在道路上；编写时间：2026-11-14。 */
    function drawAimPreview() {
      if (!castMode || !aimPoint || phase !== "playing") return;
      if (castMode.kind === "kite") return drawKite(aimPoint, true);
      const target =
        castMode.kind === "meteor" ? aimPoint : closestPoint(s.paths, aimPoint);
      const tower =
        castMode.kind === "rally"
          ? s.towers.find((t) => t.id === castMode.tower)
          : null;
      const valid = !tower || dist(tower, aimPoint) < 210;
      ctx.save();
      ctx.fillStyle = valid ? "#e8dca825" : "#e1716325";
      ctx.strokeStyle = valid ? "#ffefb4bb" : "#f29a86";
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(
        target.x,
        target.y,
        castMode.kind === "meteor" ? 140 : 48,
        0,
        TAU,
      );
      ctx.fill();
      ctx.stroke();
      if (tower) {
        ctx.beginPath();
        ctx.arc(tower.x, tower.y, 210, 0, TAU);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(tower.x, tower.y);
        ctx.lineTo(target.x, target.y);
        ctx.stroke();
      }
      atlas(
        ctx,
        images.skills,
        castMode.kind === "meteor" ? 5 : 2,
        target.x,
        target.y,
        48,
        0.65,
      );
      ctx.restore();
    }

    // 仅在布防和主动查看下一波时标路，交战期间给战场让出空间。
    function drawForecast() {
      if (!s.upcoming.length || (s.wave && !forecast.open) || castMode) return;
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const offset = reducedMotion.matches ? 0 : -clock * 40;
      for (const { route, flying } of s.forecastPaths) {
        ctx.setLineDash(flying ? [2, 13] : [14, 16]);
        ctx.lineDashOffset = offset;
        ctx.strokeStyle = flying ? "#183947ad" : "#643d22ab";
        ctx.lineWidth = 7;
        ctx.stroke(route);
        ctx.strokeStyle = flying ? "#98f0ff" : "#ffe592";
        ctx.lineWidth = 3;
        ctx.stroke(route);
      }
      ctx.restore();
    }
    // 风带标出实际控制范围，金边按剩余时间缩短。预览和落点使用同一半径。
    function drawKite(field, preview = false) {
      const { radius, duration } = rules.kite;
      const turn = reducedMotion.matches || preview ? 0 : clock;
      const ratio = preview ? 1 : field.left / duration;
      ctx.save();
      ctx.translate(field.x, field.y);
      ctx.lineCap = "round";
      ctx.strokeStyle = "#194e4ebf";
      ctx.lineWidth = 5;
      ctx.fillStyle = preview ? "#dfffea47" : "#06576655";
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = preview ? "#fff4c6" : "#ffdd8d";
      ctx.lineWidth = 3;
      if (preview) ctx.setLineDash([7, 9]);
      ctx.beginPath();
      ctx.arc(0, 0, radius, -TAU / 4, TAU * (ratio - 0.25));
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 8; i++) {
        const a = turn * (0.98 + (i % 2) * 0.52) + i * 2.4;
        const r = radius - 6 - (i % 3) * 9;
        ctx.lineWidth = i % 3 + 1;
        ctx.strokeStyle = i % 2 ? "#c0fff5cf" : "#75efd9";
        ctx.beginPath();
        ctx.arc(0, 0, r, a, a + 0.42);
        ctx.stroke();
      }
      // 避开出入口和血条，将纸鸢留在战场内。
      const x = (field.x > W - 118 ? -1 : 1) * (76 + Math.sin(turn * 2.8) * 9);
      const y = (field.y < 132 ? 1 : -1) * (89 + Math.cos(turn * 3.8) * 5);
      ctx.strokeStyle = "#fff8c1c9";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(x * 0.75, y * 0.23, x, y);
      ctx.stroke();
      ctx.translate(x, y);
      ctx.rotate(0.24 + 0.18 * Math.sin(turn * 4));
      ctx.lineJoin = "round";
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.fillStyle = "#b33428";
        ctx.strokeStyle = "#fff2ba";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -18);
        ctx.quadraticCurveTo(10, -6, 33, -16);
        ctx.quadraticCurveTo(26, 0, 7, 3);
        ctx.lineTo(19, 21);
        ctx.lineTo(0, 10);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffd87a";
        ctx.beginPath();
        ctx.moveTo(4, -10);
        ctx.lineTo(23, -8);
        ctx.lineTo(6, -2);
        ctx.fill();
        ctx.strokeStyle = "#ffcb7d";
        ctx.beginPath();
        ctx.moveTo(18, 21);
        ctx.bezierCurveTo(12, 32, 22, 37, 12 + Math.sin(turn * 7 + side) * 8, 49);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#142c26";
      ctx.fillRect(0, 0, width, height);
      if (!ground) return;
      ctx.save();
      ctx.translate(view.x, view.y);
      ctx.scale(view.scale, view.scale);
      ctx.drawImage(ground, 0, 0);
      if (!s) {
        ctx.restore();
        return;
      }
      drawForecast();
      if (s.kite.field) drawKite(s.kite.field);
      for (const route of s.paths) {
        const start = route.segments[0].a;
        ctx.fillStyle = "#ad4832";
        ctx.beginPath();
        ctx.moveTo(start.x, start.y - 35);
        ctx.lineTo(start.x + 32, start.y - 23);
        ctx.lineTo(start.x, start.y - 10);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#6e5032";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(start.x, start.y - 37);
        ctx.lineTo(start.x, start.y + 14);
        ctx.stroke();
      }
      for (const p of s.pads) {
        if (p.obstacle) {
          atlas(ctx, images.skills, 15, p.x, p.y + 8, 83);
          ctx.fillStyle = "#433621b0";
          ctx.fillRect(p.x - 25, p.y - 60, 50, 5);
          ctx.fillStyle = "#e3bf79";
          ctx.fillRect(
            p.x - 25,
            p.y - 60,
            (50 * p.obstacle.hp) / p.obstacle.max,
            5,
          );
          if (focusObstacle === p.id) {
            ctx.strokeStyle = "#fff3b0";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(p.x, p.y - 7, 46 + Math.sin(clock * 5) * 3, 0, TAU);
            ctx.stroke();
          }
          continue;
        }
        if (s.towers.some((t) => t.pad === p.id)) continue;
        ctx.fillStyle = "#403b2c77";
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 4, 33, 17, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#ddd1a4";
        ctx.strokeStyle = "#948766";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 31, 17, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#75694e";
        ctx.font = "700 26px " + fontFamily;
        ctx.textAlign = "center";
        ctx.fillText("+", p.x, p.y + 8);
      }
      const selectedTower = s.towers.find((t) => t.pad === selected);
      if (selectedTower && !context.hidden) {
        ctx.fillStyle = "#f5e7aa14";
        ctx.strokeStyle = "#f9e6a263";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(
          selectedTower.x,
          selectedTower.y,
          effectiveRange(selectedTower),
          0,
          TAU,
        );
        ctx.fill();
        ctx.stroke();
        if (selectedTower.type === "barracks") {
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(selectedTower.x, selectedTower.y);
          ctx.lineTo(selectedTower.rally.x, selectedTower.rally.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      drawAimPreview();
      if (markedEnemy?.hp > 0) {
        ctx.save();
        ctx.lineWidth = 3;
        for (const tower of s.towers) {
          if (tower.type === "barracks" || !inFiringRange(tower, markedEnemy, effectiveRange(tower))) continue;
          ctx.strokeStyle = types[tower.type].color;
          ctx.beginPath();
          ctx.ellipse(tower.x, tower.y + 12, 33, 12, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
      const objects = [
        ...s.towers.map((t) => ({ ...t, drawType: "tower" })),
        ...s.soldiers.map((u) => ({ ...u, drawType: "soldier" })),
        ...s.enemies.map((e) => ({ ...e, drawType: "enemy" })),
        ...(s.hero.dead <= 0 ? [{ ...s.hero, drawType: "hero" }] : []),
      ].sort((a, b) => a.y - b.y);
      for (const o of objects) {
        const bounce =
          o.drawType === "enemy" && !reducedMotion.matches ? Math.sin(clock * 9 + o.id) * 2 : 0;
        if (o.drawType === "tower") {
          const index =
            o.branch === "frost"
              ? 2
              : o.branch === "storm"
                ? 3
                : types[o.type].icon;
          atlas(
            ctx,
            images.buildings,
            index,
            o.x,
            o.y + 10 - (o.recoil || 0) * 18,
            88 + o.level * 5,
          );
          ctx.fillStyle = "#fff0be";
          ctx.textAlign = "center";
          ctx.font = "700 13px " + fontFamily;
          ctx.fillText(
            o.level === 4 ? "✦" : "Ⅰ".repeat(o.level),
            o.x,
            o.y + 25,
          );
        } else {
          const index =
              o.drawType === "hero"
                ? 8 + progress.hero
                : o.drawType === "soldier"
                  ? 12
                  : o.spec.icon,
            size =
              o.drawType === "hero"
                ? 78
                : o.drawType === "soldier"
                  ? 50
                  : o.spec.boss
                    ? 125
                    : o.type === "golem"
                      ? 80
                      : 62;
          if (o.drawType === "enemy" && o.spec.flying) {
            ctx.fillStyle = "#183b3b33";
            ctx.beginPath();
            ctx.ellipse(o.x, o.y + 9, 18, 8, 0, 0, TAU);
            ctx.fill();
          }
          if (o.drawType === "enemy" && (o.slow > 0 || rules.inWind(s.kite.field, o))) {
            ctx.strokeStyle = o.slow > 0 ? "#98deff" : "#bcfff0";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(o.x, o.y + 8, 22, 10, 0, 0, TAU);
            ctx.stroke();
          }
          ctx.save();
          if (o.flash > 0) ctx.filter = "brightness(1.7)";
          atlas(
            ctx,
            images.units,
            index,
            o.x,
            o.y + bounce - (o.spec?.flying ? 12 : 0),
            size,
          );
          ctx.restore();
          if (o.drawType === "enemy" && o.id === markedEnemy?.id) {
            const top = o.y - size - (o.spec.flying ? 12 : 0);
            ctx.beginPath();
            ctx.moveTo(o.x - 11, top - 10);
            ctx.lineTo(o.x + 11, top - 10);
            ctx.lineTo(o.x, top + 3);
            ctx.closePath();
            ctx.fillStyle = "#ffd66b";
            ctx.fill();
            ctx.strokeStyle = "#513c24";
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          if (o.hp < o.max) {
            const bw = o.spec?.boss ? 85 : 38;
            ctx.fillStyle = "#273c38bb";
            ctx.fillRect(o.x - bw / 2, o.y - size * 0.8 - 6, bw, 5);
            ctx.fillStyle = o.drawType === "enemy" ? "#e59672" : "#9cddb0";
            ctx.fillRect(
              o.x - bw / 2,
              o.y - size * 0.8 - 6,
              (bw * Math.max(0, o.hp)) / o.max,
              5,
            );
          }
        }
      }
      const end = s.paths[0].segments.at(-1).b;
      atlas(ctx, images.skills, 13, end.x, end.y + 12, 105);
      ctx.fillStyle = "#fff4ce";
      ctx.textAlign = "center";
      ctx.font = "700 18px " + fontFamily;
      ctx.fillText("守护之心", end.x - 35, end.y + 48);
      for (const p of s.shots) {
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      for (const f of s.fx) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, f.t / f.max);
        if (f.kind === "line") {
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.tx, f.ty);
          ctx.stroke();
        } else if (f.kind === "reel") {
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (reducedMotion.matches ? 1 : f.t / f.max), 0, TAU);
          ctx.stroke();
        } else if (f.kind === "meteor") {
          atlas(ctx, images.skills, 5, f.x, f.y, f.r * 2.1, 1);
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (1 - (f.t / f.max) * 0.5), 0, TAU);
          ctx.stroke();
        } else {
          ctx.strokeStyle = f.color;
          ctx.fillStyle = f.color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (1 - (f.t / f.max) * 0.45), 0, TAU);
          ctx.globalAlpha *= 0.22;
          ctx.fill();
          ctx.globalAlpha *= 3;
          ctx.stroke();
        }
        ctx.restore();
      }
      for (const n of s.numbers) {
        ctx.globalAlpha = clamp(n.t * 2, 0, 1);
        ctx.font = "700 19px " + fontFamily;
        ctx.fillStyle = n.color;
        ctx.textAlign = "center";
        ctx.fillText(n.text, n.x, n.y);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    let uiTimer = 0;
    const hudMarkup = new WeakMap();
    function updateMarkup(element, html) {
      if (hudMarkup.get(element) === html) return;
      element.innerHTML = html;
      hudMarkup.set(element, html);
    }

    function syncForecast() {
      const number = s.wave + 1;
      forecast.hidden = number > s.levelData.waves;
      if (forecast.hidden) return;
      const caption = s.countdown === null ? "布防中 · 查看敌情"
        : s.countdown > 0 ? `敌情 · ${Math.ceil(s.countdown)}秒` : `第${number}波敌情`;
      if (forecastCaption.textContent !== caption) forecastCaption.textContent = caption;
      const key = `${selectedLevel}:${number}`;
      if (forecastPreview.dataset.wave === key) return;
      forecastPreview.dataset.wave = key;
      const queue = s.upcoming, counts = new Map();
      const ground = new Path2D(), sky = new Path2D(), lanes = new Set();
      for (const { type, path } of queue) {
        counts.set(type, (counts.get(type) || 0) + 1);
        const flying = !!enemies[type].flying, lane = path + (flying ? "a" : "g");
        if (lanes.has(lane)) continue;
        lanes.add(lane);
        const points = s.levelData.paths[path], route = flying ? sky : ground;
        route.moveTo(...points[0]);
        if (flying) route.lineTo(...points.at(-1));
        else for (let i = 1; i < points.length; i++) route.lineTo(...points[i]);
      }
      s.forecastPaths = [{ route: ground, flying: false }, { route: sky, flying: true }];
      const air = queue.some(({ type }) => enemies[type].flying);
      forecastPreview.innerHTML = `
        <header><strong>第${number}波</strong><small>${queue.length} 个敌人</small></header>
        <ul>${[...counts].map(([id, count]) => `<li>${icon(enemies[id].icon, "ct-unit")}
          <span>${enemies[id].name}</span><b>×${count}</b></li>`).join("")}</ul>
        <p>金色虚线标出地面路线。${air ? "蓝色点线是飞行路线，弩塔和法塔可以对空。" : ""}</p>
      `;
    }

    function syncKite() {
      const { field, charge } = s.kite;
      const payout = rules.kiteValue(s.kite, s.enemies);
      const kiteLabel = field ? `收线 +${payout}` : charge < rules.kite.cost ? `纸鸢 ${charge}/${rules.kite.cost}` : "放纸鸢";
      const kiteState = field ? "aloft" : charge < rules.kite.cost ? "charging" : "ready";
      if (kiteButton.dataset.state !== kiteState) kiteButton.dataset.state = kiteState;
      updateMarkup(kiteButton, `<span>${kiteLabel}</span><kbd>R</kbd>`);
      const unavailable = phase !== "playing" || (field ? !payout : charge < rules.kite.cost || (!s.enemies.length && !s.queue.length));
      if (kiteButton.disabled !== unavailable) kiteButton.disabled = unavailable;
    }
    /* 目的：同步实际资源、波次、技能冷却与可购买状态；编写时间：2026-11-14。 */
    function hud() {
      if (!s) return;
      syncKite();
      updateMarkup($("#ct-stats"), `<span>${esc(s.levelData.title)}</span><b>${Math.floor(s.gold)}金币</b><span>♥ ${Math.max(0, s.lives)}</span><span>${s.wave}/${s.levelData.waves}波</span>`);
      updateMarkup($("#ct-meteor"),
        icon(5, "ct-skill") +
        (s.casts.meteor > 0
          ? Math.ceil(s.casts.meteor) + "秒"
          : "陨星 <kbd>E</kbd>"));
      updateMarkup($("#ct-reinforce"),
        icon(2, "ct-skill") +
        (s.casts.reinforce > 0
          ? Math.ceil(s.casts.reinforce) + "秒"
          : "援军 <kbd>Q</kbd>"));
      $("#ct-meteor").disabled = phase !== "playing" || s.countdown === null || s.casts.meteor > 0;
      $("#ct-reinforce").disabled =
        phase !== "playing" || s.countdown === null || s.casts.reinforce > 0;
      updateAim();
      $("#ct-assist").textContent = automatic ? "自动援助 开" : "自动援助 关";
      $("#ct-hero").textContent = s.hero.auto ? "英雄自动" : "英雄驻守";
      syncForecast();
      $("#ct-next-wave").disabled =
        !!s.queue.length || s.wave >= s.levelData.waves;
      const bonus = rules.earlyBonus(s);
      const nextLabel = s.wave >= s.levelData.waves ? "守住最后一波" :
        s.queue.length ? "敌人正在进场" :
          s.wave ? "提前迎敌" : "开始第一波";
      const caption = bonus ? nextLabel + " +" + bonus + " 金币" : nextLabel;
      const next = $("#ct-next-wave");
      if (next.textContent !== caption) next.textContent = caption;
      if (!context.hidden && selected !== null) {
        const t = s.towers.find((t) => t.pad === selected);
        for (const button of $$("[data-ct-build]", context))
          button.disabled = s.gold < types[button.dataset.ctBuild].cost;
        if (t) {
          const sell = $("#ct-sell");
          const caption = sellCaption(t);
          if (sell && sell.textContent !== caption) sell.textContent = caption;
          const cost = rules.upgradeCost(t.level);
          const button = $("#ct-upgrade");
          if (button) button.disabled = s.gold < cost;
          $$("[data-ct-branch]").forEach((b) => (b.disabled = s.gold < cost));
        }
      }
    }

    /* 目的：暂停时清除瞄准意图，继续时恢复一致的操作状态；编写时间：2026-11-14。 */
    function pause() {
      if (phase === "paused") {
        phase = "playing";
        showOverlay(false);
        $("#ct-pause").textContent = "暂停";
        hud();
        const target =
          pauseReturnFocus?.isConnected &&
          !pauseReturnFocus.disabled &&
          pauseReturnFocus.getClientRects().length
            ? pauseReturnFocus
            : canvas;
        target.focus({ preventScroll: true });
        return;
      }
      if (phase !== "playing") return;
      pauseReturnFocus = document.activeElement;
      phase = "paused";
      cancelAim();
      forecast.open = false;
      context.hidden = true;
      showOverlay(true);
      $("#ct-pause").textContent = "继续";
      overlay.innerHTML =
        '<div class="ct-dialog"><h1>稍作整顿</h1><p>塔位、阵容和技能都在这里等你。</p><button class="ct-primary" id="ct-resume">继续战斗</button><div class="ct-dialog-actions"><button id="ct-pause-retry">重试本关</button><button id="ct-exit-map">远征地图</button></div></div>';
      $("#ct-resume").onclick = pause;
      $("#ct-pause-retry").onclick = start;
      $("#ct-exit-map").onclick = () => mapScreen(`[data-stage="${selectedLevel}"]`);
      hud();
      $("#ct-resume").focus({ preventScroll: true });
    }

    /* 目的：以非负时间驱动战斗和绘制，后台恢复不会推进异常时间；编写时间：2026-11-14。 */
    function frame(now) {
      if (!alive) return;
      const dt = clamp((now - last) / 1000 || 0.016, 0, 0.05);
      last = now;
      if (window.RoamPageGuide?.active()) {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (phase === "playing") {
        const ticks = speed === 3 ? 3 : speed === 2 ? 2 : 1;
        for (let i = 0; i < ticks && phase === "playing"; i++) step(dt);
        if (s.kite.field || kiteButton.dataset.state === "aloft") syncKite();
      }
      if (phase === "playing" || paintedPhase !== phase || paintNeeded) {
        draw();
        uiTimer += dt;
        if (uiTimer > 0.18 || paintedPhase !== phase || paintNeeded) {
          uiTimer = 0;
          hud();
        }
        paintNeeded = false;
        paintedPhase = phase;
      }
      if (say.until < now) $("#ct-tip").classList.remove("show");
      raf = requestAnimationFrame(frame);
    }
    canvas.oncontextmenu = (e) => {
      if (phase !== "playing" || window.RoamPageGuide?.active()) return;
      e.preventDefault();
      if (castMode) cancelAim();
      else if (!context.hidden) closeContext();
    };
    canvas.onpointerdown = (e) => {
      if (phase !== "playing" || !e.isPrimary || e.button !== 0 || window.RoamPageGuide?.active()) return;
      canvas.focus({ preventScroll: true });
      const p = {
        x: (e.clientX - view.x) / view.scale,
        y: (e.clientY - view.y) / view.scale,
      };
      if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return;
      if (castMode) {
        if (castMode.kind === "rally") {
          const t = s.towers.find((t) => t.id === castMode.tower);
          if (t && dist(t, p) < 210) {
            t.rally = closestPoint(s.paths, p);
            cancelAim();
          } else say("集合点需要靠近兵营。");
        } else cast(castMode.kind, p);
        return;
      }
      let hit = null, distance = Math.max(21, 14 / view.scale);
      for (const enemy of s.enemies) {
        if (enemy.hp <= 0) continue;
        const size = enemy.spec.boss ? 125 : enemy.type === "golem" ? 80 : 62;
        const d = Math.hypot(enemy.x - p.x, enemy.y - (enemy.spec.flying ? 12 : 0) - size * .42 - p.y);
        if (d < distance) { hit = enemy; distance = d; }
      }
      if (hit) return markEnemy(hit);
      const nearest = s.pads
        .map((pad) => ({ pad, d: dist(pad, p) }))
        .sort((a, b) => a.d - b.d)[0];
      if (nearest && nearest.d < Math.max(45, 23 / view.scale)) {
        showContext(nearest.pad);
        return;
      }
      context.hidden = true;
      selected = null;
      s.hero.tx = clamp(p.x, 30, W - 30);
      s.hero.ty = clamp(p.y, 80, H - 50);
      s.hero.auto = false;
      say("英雄前往驻守 · 点击“英雄驻守”可恢复自动指挥");
      hud();
    };
    canvas.onpointermove = (e) => {
      const p = {
        x: (e.clientX - view.x) / view.scale,
        y: (e.clientY - view.y) / view.scale,
      };
      aimPoint = p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H ? p : null;
    };
    canvas.onpointerleave = () => {
      aimPoint = null;
    };
    $("#ct-next-wave").onclick = nextWave;
    kiteButton.onclick = () => useKite();
    $("#ct-meteor").onclick = () => cast("meteor");
    $("#ct-reinforce").onclick = () => cast("reinforce");
    $("#ct-assist").onclick = () => {
      automatic = !automatic;
      A.save("campaign-assist", automatic);
      hud();
    };
    $("#ct-hero").onclick = () => {
      if (s) {
        s.hero.auto = !s.hero.auto;
        hud();
      }
    };
    $("#ct-pause").onclick = pause;
    $("#ct-speed").onclick = () => {
      speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
      A.save("campaign-speed", speed);
      $("#ct-speed").textContent = speed + "×";
    };
    const releaseSound = window.RoamGameSettings.bindSound(
      $("#ct-sound"),
      (enabled) => (muted = !enabled),
      () => tone(),
    );

    /* 目的：将键盘快捷键交给技能、取消或暂停，避免一次输入触发多个动作；编写时间：2026-11-14。 */
    function key(e) {
      if (e.repeat || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
          window.RoamPageGuide?.active() || e.target.closest?.("input,select,textarea,[contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (phase === "playing" && !context.hidden && /^[1-9]$/.test(k)) {
        const choice = context.querySelector(`[data-ct-build][aria-keyshortcuts="${k}"]`);
        if (choice) {
          e.preventDefault();
          if (choice.disabled) say("金币还不够，可以先选另一座塔。");
          else choice.click();
        }
        return;
      }
      if (k === "escape") {
        if (phase === "camp" || phase === "brief") {
          $(phase === "camp" ? "#ct-map-back" : "#ct-brief-back").click();
          return;
        }
        if (forecast.open) {
          forecast.open = false;
          $("summary", forecast).focus({ preventScroll: true });
          return;
        }
        if (castMode) {
          cancelAim();
          return;
        } else if (!context.hidden) closeContext();
        else pause();
      }
      if (k === "p") pause();
      if (k === "r") useKite();
      if (k === "f" && phase === "playing" && !castMode) {
        const front = s.enemies.reduce((best, enemy) => enemy.hp > 0 && (!best || enemy.d / enemy.travel > best.d / best.travel) ? enemy : best, null);
        if (markedEnemy || front) markEnemy(markedEnemy || front);
      }
      if (k === "q") cast("reinforce");
      if (k === "e") cast("meteor");
      if (k === " " && phase === "playing") {
        if (
          e.target.closest?.("button,a,summary")
        )
          return;
        e.preventDefault();
        nextWave();
      }
    }

    /* 目的：离开游戏窗口时暂停当前战斗；编写时间：2026-11-14。 */
    function blur() {
      if (phase === "playing") pause();
    }
    addEventListener("resize", resize);
    addEventListener("keydown", key);
    addEventListener("blur", blur);
    assets().then((result) => {
      if (!alive) return;
      images = result;
      ground = background(images, levels[0]);
      mapScreen();
    });
    raf = requestAnimationFrame(frame);
    active = {
      inspect: () =>
        s
          ? {
              phase,
              mode: progress.mode,
              heroType: progress.hero,
              challenge: selectedChallenge,
              camp: { ...progress.upgrades },
              level: s.level,
              wave: s.wave,
              waves: s.levelData.waves,
              time: s.time,
              gold: s.gold,
              lives: s.lives,
              kills: s.kills,
              remaining: s.enemies.length,
              queued: s.queue.length,
              earlyBonus: rules.earlyBonus(s),
              upcoming: s.upcoming.map((entry) => ({ ...entry })),
              countdown: s.countdown,
              casts: { ...s.casts },
              kite: { ...s.kite, field: s.kite.field && { ...s.kite.field }, payout: rules.kiteValue(s.kite, s.enemies) },
              aim: castMode ? { ...castMode } : null,
              markedEnemy: markedEnemy?.id ?? null,
              shots: s.shots.map(shot => shot.target?.id ?? null),
              soldiers: s.soldiers.map((u) => ({
                tower: u.tower,
                slot: u.slot,
                hp: u.hp,
                max: u.max,
                damage: u.damage,
              })),
              perks: [...s.perks],
              relicChoices: s.relicChoices.map((r) => r.id),
              pads: s.pads.map((p) => ({
                id: p.id,
                x: p.x,
                y: p.y,
                blocked: !!p.obstacle,
              })),
              towers: s.towers.map((t) => ({
                id: t.id,
                pad: t.pad,
                type: t.type,
                level: t.level,
                branch: t.branch,
                target: t.target,
              })),
              threats: s.enemies.map((e) => ({
                id: e.id,
                wave: e.wave,
                path: e.path,
                type: e.type,
                x: e.x,
                y: e.y,
                hp: e.hp,
                d: e.d,
              })),
              view: { ...view },
              hero: { x: s.hero.x, y: s.hero.y, auto: s.hero.auto },
              stars: { ...progress.stars },
            }
          : {
              phase,
              mode: progress.mode,
              heroType: progress.hero,
              camp: { ...progress.upgrades },
              stars: { ...progress.stars },
            },
    };
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      releaseSound();
      audio?.close();
      removeEventListener("resize", resize);
      removeEventListener("keydown", key);
      removeEventListener("blur", blur);
      chromeObserver.disconnect();
      active = null;
    };
  }
  window.RoamTower = { mount, inspect: () => active?.inspect() };
})();
