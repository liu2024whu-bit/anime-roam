/* 日夜守望：可连续放置设施的大地图经营塔防。 */
(() => {
  const A = window.Roam,
    { $, $$ } = A,
    W = 3200,
    H = 2400,
    STEP = 50,
    COLS = W / STEP,
    ROWS = H / STEP,
    TAU = Math.PI * 2;
  const Rules = window.RoamDefenseRules,
    Land = window.RoamDefenseLand,
    Entry = window.RoamDefenseEntry,
    { types, groups, worlds } = Rules;
  const SAVE = "defense-v1";
  const groupKeys = { fire: "Z", defense: "X", economy: "C" };
  const formatNumber = new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: 1,
  });
  const number = (value) => formatNumber.format(value);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let active;
  function mount(container, { resume = false } = {}) {
    const enemyIndex = new window.RoamSpatialIndex(150);
    const buildingIndex = new window.RoamSpatialIndex(100);
    const towerByCell = new Map();
    let savePending = null;
    let supportTowers = [];
    let alive = true,
      raf,
      last = 0,
      phase = "intro",
      s,
      selectedType = null,
      selectedTower = null,
      selectedNode = null,
      landTool = false,
      images = {},
      zoom = 1,
      camera = { x: W / 2, y: H / 2 },
      width = innerWidth,
      height = innerHeight,
      dpr = 1,
      speed = 1,
      keys = new Set(),
      drag = null,
      touchPress = null,
      hover = null,
      muted = true,
      audio,
      lastSound = 0,
      flow = new Int32Array(COLS * ROWS),
      terrainFlow = new Int32Array(COLS * ROWS),
      mode = "normal",
      panMode = false,
      pauseReturnFocus = null,
      category = "fire",
      saveTimer = 0,
      worldId = "meadow",
      oreDensity = "normal",
      gridMode = A.read("defense-grid", "build"),
      terrainCells = new Set(),
      fixedTerrainCells = new Set(),
      landCells = {},
      flowRebuilds = 0,
      terrainRebuilds = 0,
      routesEnabled = A.read("defense-routes", true),
      routeCache = null,
      worldLayer = null;
    const dayLength = () =>
      mode === "relaxed" ? 60 : mode === "hard" ? 35 : 45;
    container.innerHTML = `<section class="tower-shell free-defense"><canvas id="tower-canvas" tabindex="0" aria-label="日夜守望自由建造塔防地图"></canvas><header class="tower-top"><a href="#/tower">关卡远征</a><strong>日夜守望</strong><span id="tower-day">第1天</span><span id="tower-gold">金币</span><span id="tower-energy">能量</span><span id="tower-base">核心</span><button id="tower-speed" aria-label="切换游戏速度">1×</button><button id="tower-pause">暂停</button><button id="tower-sound">声音关</button></header><aside class="defense-status"><h2 id="tower-phase">白昼 · 准备防线</h2><p id="tower-timer"></p><button id="tower-night">提前入夜</button><button id="defense-home">回到核心</button><div class="defense-map-controls"><button id="defense-grid">网格：建造时</button><button id="defense-zoom-out" aria-label="缩小地图">−</button><button id="defense-zoom-in" aria-label="放大地图">+</button></div></aside><section id="tower-detail" class="tower-detail" hidden></section><div class="defense-actions"><button id="tower-pan">拖动视角</button><button id="tower-cancel">取消建造</button><button id="tower-strike">Q · 星落</button><button id="tower-freeze">E · 冰封</button></div><div class="defense-palette"><nav aria-label="建造分类">${Object.entries(
      groups,
    )
      .map(
        ([id, name]) =>
          `<button data-build-group="${id}" aria-keyshortcuts="${groupKeys[id]}" aria-pressed="${id === category}">${name}</button>`,
      )
      .join(
        "",
      )}<button id="defense-help" aria-label="打开建造说明">玩法</button></nav><div id="tower-build-menu" class="tower-build-menu"></div><p id="tower-message" role="status">点选建筑后连续放置，空地拖动视角，滚轮缩放。</p></div><div id="tower-overlay" class="tower-overlay"></div></section>`;
    const canvas = $("#tower-canvas"),
      ctx = canvas.getContext("2d"),
      overlay = $("#tower-overlay");
    const fontFamily = getComputedStyle(canvas).fontFamily;
    const paintLight = window.RoamDefenseTerrain.lighting();
    const overview = window.RoamDefenseOverview.mount(
      $(".free-defense"), W, H, STEP, (target) => {
        if (phase !== "playing" || drag || touchPress || planner.active || pinch.active) return;
        hover = null;
        Object.assign(camera, target || { x: s.base.x, y: s.base.y + 50 });
        overview.draw(s, terrainCells, nodes, camera, zoom, width, height);
      },
    );
    const nodes = [
      { x: 1325, y: 975 },
      { x: 1925, y: 1025 },
      { x: 1275, y: 1425 },
      { x: 1975, y: 1425 },
      { x: 1625, y: 1625 },
      { x: 1675, y: 775 },
      { x: 1075, y: 1225 },
      { x: 2225, y: 1225 },
      { x: 1225, y: 625 },
      { x: 2075, y: 1825 },
      { x: 875, y: 1825 },
      { x: 2475, y: 675 },
    ].map((n) => ({ ...n, cooldown: 0 }));
    let paintNeeded = true, paintedPhase = "";
    function resize() {
      paintNeeded = true;
      width = innerWidth;
      height = innerHeight;
      dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
    }
    resize();
    $("#tower-message").insertAdjacentHTML(
      "beforebegin",
      '<div class="defense-plan-tools"><button id="defense-land" aria-pressed="false">整理地块</button><button id="defense-undo-plan" disabled>撤回上段</button><button id="defense-routes" aria-pressed="true">路线示意</button></div>',
    );
    const planner = window.RoamDefensePlanning.create({
      read: () => ({ state: s, phase, land: landCells, types }),
      valid: (cell, tool) =>
        tool === "clear"
          ? s.dayPhase === "day" &&
            Boolean(landCells[Land.key(cell)]) &&
            !towerByCell.has(Land.key(cell))
          : validPlacement(cell.gx, cell.gy, tool),
      apply: (plan) => {
        s.gold -= plan.cost;
        selectedTower = selectedNode = null;
        if (plan.tool === "clear") {
          const removed = plan.accepted.map((p) => ({
            gx: p.gx,
            gy: p.gy,
            kind: p.kind,
          }));
          removed.forEach((p) => delete landCells[Land.key(p)]);
          s.world.land = landCells;
          return removed;
        }
        const added = plan.accepted.map((p) =>
          makeTower(plan.tool, p.gx, p.gy),
        );
        s.towers.push(...added);
        return added;
      },
      revert: (record) => {
        s.gold += record.cost;
        if (record.tool === "clear") {
          record.entries.forEach((p) => (landCells[Land.key(p)] = p.kind));
          s.world.land = landCells;
        } else s.towers = s.towers.filter((t) => !record.entries.includes(t));
        selectedTower = selectedNode = null;
      },
      changed: (change) => {
        if (change.committed) {
          if (change.terrain) refreshTerrain();
          rebuildFlow();
          detail();
          hud();
          tone(470);
          snapshot(true);
        }
        if (change.message) say(change.message);
        if (change.preview) showPlanMessage();
        syncPlanningControls();
      },
    });
    const paletteObserver = new ResizeObserver(() => {
      const h = $(".defense-palette").getBoundingClientRect().height;
      if (h > 0)
        $(".free-defense").style.setProperty(
          "--defense-palette-height",
          h + "px",
        );
    });
    paletteObserver.observe($(".defense-palette"));
    function syncPlanningControls() {
      $("#defense-land").setAttribute("aria-pressed", String(landTool));
      $("#defense-routes").setAttribute("aria-pressed", String(routesEnabled));
      $("#defense-undo-plan").disabled = !s || !planner.canUndo();
      $("#defense-undo-plan").title =
        "限同一白昼，仍完整未升级的最近一段；入夜、升级或拆除后失效。";
    }
    function showPlanMessage() {
      const plan = planner.preview();
      if (!plan) return;
      say(
        `${plan.tool === "clear" ? "整理" : types[plan.tool].name}：${plan.accepted.length}格可用${plan.invalid ? `，${plan.invalid}格跳过` : ""} · ${plan.cost}金币${plan.affordable ? " · 松手提交" : " · 金币不足，整段不提交"}${plan.tool === "wall" ? "。封路敌人会拆墙。" : ""}`,
      );
    }
    function tone(f = 300) {
      if (muted || performance.now() - lastSound < 60) return;
      lastSound = performance.now();
      try {
        audio ||= new AudioContext();
        const o = audio.createOscillator(),
          g = audio.createGain();
        o.type = "triangle";
        o.frequency.value = f;
        g.gain.setValueAtTime(0.025, audio.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.1);
        o.connect(g);
        g.connect(audio.destination);
        o.start();
        o.stop(audio.currentTime + 0.11);
      } catch {}
    }
    function say(text) {
      $("#tower-message").textContent = text;
    }
    const cellTerrain = (gx, gy, id = worldId) => Rules.cellTerrain(gx, gy, id);
    function setupWorld() {
      worldId = s?.world?.id || worldId;
      oreDensity = s?.world?.ore || oreDensity;
      terrainCells = new Set();
      for (let gy = 4; gy < ROWS - 4; gy++)
        for (let gx = 4; gx < COLS - 4; gx++)
          if (cellTerrain(gx, gy)) terrainCells.add(gy * COLS + gx);
      fixedTerrainCells = new Set(terrainCells);
      if (s?.world?.nodes)
        nodes.splice(
          0,
          nodes.length,
          ...s.world.nodes.map((n) => ({ ...n, cooldown: clamp(Number(n.cooldown) || 0, 0, 3) })),
        );
      else {
        const count =
            oreDensity === "sparse" ? 8 : oreDensity === "rich" ? 18 : 12,
          list = [];
        const add = (x, y) => {
          const gx = Math.floor(x / STEP),
            gy = Math.floor(y / STEP),
            p = { x: gx * STEP + 25, y: gy * STEP + 25 };
          if (
            gx < 5 ||
            gx >= COLS - 5 ||
            gy < 5 ||
            gy >= ROWS - 5 ||
            terrainCells.has(gy * COLS + gx) ||
            Math.hypot(p.x - 1625, p.y - 1225) < 140 ||
            list.some((n) => dist(n, p) < 90)
          )
            return;
          list.push(p);
        };
        for (const [dx, dy] of [
          [-300, -250],
          [300, -200],
          [-350, 200],
          [350, 200],
          [0, 400],
          [50, -450],
          [-550, 0],
          [600, 0],
        ])
          add(1625 + dx, 1225 + dy);
        for (let i = 0; list.length < count && i < 140; i++) {
          const angle = i * 2.39996 + (s?.world?.seed || 1) * 0.01,
            r = 420 + (i % 5) * 125;
          add(1625 + Math.cos(angle) * r, 1225 + Math.sin(angle) * r);
        }
        nodes.splice(
          0,
          nodes.length,
          ...list.slice(0, count).map((n) => ({ ...n, cooldown: 0 })),
        );
        if (s?.world) s.world.nodes = nodes.map(({ x, y }) => ({ x, y }));
      }
      landCells = Land.normalize(s.world?.land);
      if (s.world?.landVersion === 1 && !Object.hasOwn(s.world, "land"))
        landCells = Land.generate(
          s.world.seed,
          fixedTerrainCells,
          nodes,
          s.base,
        );
      if (s.world?.landVersion === 1) s.world.land = landCells;
      refreshTerrain();
    }
    function refreshTerrain() {
      terrainRebuilds++;
      terrainCells = new Set([
        ...fixedTerrainCells,
        ...Object.keys(landCells).map(Number),
      ]);
      terrainFlow = window.RoamFlowField.create(
        COLS,
        ROWS,
        Math.floor(s.base.y / STEP) * COLS + Math.floor(s.base.x / STEP),
        terrainCells,
      );
      worldLayer = window.RoamDefenseTerrain.create(
        images,
        worldId,
        fixedTerrainCells,
        landCells,
      );
      routeCache = null;
    }
    function validPlacement(gx, gy, type = selectedType) {
      const p = { x: gx * STEP + 25, y: gy * STEP + 25 };
      return (
        gx >= 4 &&
        gx < COLS - 4 &&
        gy >= 4 &&
        gy < ROWS - 4 &&
        !terrainCells.has(gy * COLS + gx) &&
        dist(p, s.base) >= 90 &&
        !towerByCell.has(gy * COLS + gx) &&
        (type !== "mine" || nodes.some((n) => dist(n, p) < 30))
      );
    }
    function worldOptions() {
      return `<div class="defense-world-options"><div class="defense-world-grid">${Object.entries(
        worlds,
      )
        .map(
          ([id, w]) =>
            `<button data-defense-world="${id}" aria-pressed="${worldId === id}"><canvas width="210" height="105" data-world-preview="${id}" aria-hidden="true"></canvas><strong>${w.name}</strong><span>${w.description}</span></button>`,
        )
        .join(
          "",
        )}</div><label>矿脉分布<select id="defense-ore"><option value="sparse" ${oreDensity === "sparse" ? "selected" : ""}>稀疏</option><option value="normal" ${oreDensity === "normal" ? "selected" : ""}>标准</option><option value="rich" ${oreDensity === "rich" ? "selected" : ""}>丰富</option></select></label></div>`;
    }
    function bindWorldOptions() {
      $$("[data-defense-world]").forEach(
        (b) =>
          (b.onclick = () => {
            worldId = b.dataset.defenseWorld;
            intro();
          }),
      );
      $("#defense-ore").onchange = (e) => (oreDensity = e.target.value);
      $$("[data-world-preview]").forEach((c) => {
        const g = c.getContext("2d"),
          id = c.dataset.worldPreview;
        g.fillStyle = id === "quarry" ? "#7e8354" : "#57754c";
        g.fillRect(0, 0, 210, 105);
        for (let gy = 0; gy < ROWS; gy++)
          for (let gx = 0; gx < COLS; gx++)
            if (cellTerrain(gx, gy, id)) {
              g.fillStyle = id === "rivers" ? "#9bbeb1" : "#b8b892";
              g.fillRect(
                (gx / COLS) * 210,
                (gy / ROWS) * 105,
                210 / COLS + 1,
                105 / ROWS + 1,
              );
            }
        g.fillStyle = "#efd692";
        g.beginPath();
        g.arc((1625 / W) * 210, (1225 / H) * 105, 4, 0, TAU);
        g.fill();
      });
    }
    function rebuildFlow() {
      flowRebuilds++;
      routeCache = null;
      const living = s.towers.filter((t) => t.hp > 0);
      towerByCell.clear();
      living.forEach((t) => towerByCell.set(t.gy * COLS + t.gx, t));
      buildingIndex.rebuild(living);
      supportTowers = living.filter((t) => t.type === "support");
      const blocked = new Set(terrainCells);
      living
        .filter((t) => t.type !== "spikes")
        .forEach((t) => blocked.add(t.gy * COLS + t.gx));
      flow = window.RoamFlowField.create(
        COLS,
        ROWS,
        Math.floor(s.base.y / STEP) * COLS + Math.floor(s.base.x / STEP),
        blocked,
      );
    }
    function reset() {
      s = {
        world: {
          id: worldId,
          ore: oreDensity,
          seed: Math.floor(Math.random() * 10000),
          landVersion: 1,
        },
        day: 1,
        dayPhase: "day",
        time: 0,
        remaining: dayLength(),
        gold: 440,
        energy: 180,
        energyMax: 300,
        base: { x: 1625, y: 1225, hp: 1200, max: 1200 },
        towers: [],
        enemies: [],
        shots: [],
        fx: [],
        numbers: [],
        kills: 0,
        toSpawn: 0,
        spawn: 0,
        nightElapsed: 0,
        perk: { damage: 1, income: 1, range: 1 },
        strikeCD: 0,
        freezeCD: 0,
        slowAll: 0,
      };
      phase = "playing";
      planner.cancel();
      planner.invalidateUndo();
      landTool = false;
      selectedNode = null;
      selectedType = null;
      selectedTower = null;
      camera = { x: s.base.x, y: s.base.y + 50 };
      zoom = width < 700 ? 0.64 : 0.88;
      overlay.hidden = true;
      setupWorld();
      rebuildFlow();
      menu();
      detail();
      hud();
      say("先在金色矿脉上建矿场，再沿营地布置火力。");
    }
    function snapshot(force = false) {
      if (!s || ["intro", "lost"].includes(phase)) return;
      if (!force) {
        clearTimeout(savePending);
        savePending = setTimeout(() => snapshot(true), 450);
        return;
      }
      clearTimeout(savePending);
      savePending = null;
      const state = { ...s, world: { ...s.world, nodes: nodes.map(({ x, y, cooldown }) => ({ x, y, cooldown })) },
        shots: [], fx: [], numbers: [] };
      A.save(SAVE, {
        version: 1,
        state,
        mode,
        phase,
        zoom,
        camera,
        speed,
        savedAt: Date.now(),
      });
    }
    const canRestore = window.RoamArcadeProgress.canRestoreCamp;
    function restore() {
      const saved = A.read(SAVE, null);
      if (!canRestore(saved)) return false;
      s = saved.state;
      planner.cancel();
      planner.invalidateUndo();
      landTool = false;
      selectedNode = null;
      mode = saved.mode || "normal";
      zoom = clamp(saved.zoom || 0.88, 0.4, 1.6);
      camera = saved.camera || { x: s.base.x, y: s.base.y };
      speed = saved.speed || 1;
      s.shots = [];
      s.fx = [];
      s.numbers = [];
      s.towers = s.towers.filter((t) => types[t.type]);
      setupWorld();
      phase =
        saved.phase === "won"
          ? "won"
          : saved.phase === "reward"
            ? "reward"
            : "playing";
      selectedType = null;
      selectedTower = null;
      overlay.hidden = true;
      rebuildFlow();
      menu();
      detail();
      hud();
      $("#tower-speed").textContent = speed + "×";
      if (phase === "reward") reward();
      if (phase === "won") finish(true);
      if (phase === "playing" && s.dayPhase === "night") pause();
      say("已回到上次的营地。");
      return true;
    }
    function intro() {
      phase = "intro";
      paintNeeded = true;
      overlay.hidden = false;
      const saved = A.read(SAVE, null);
      overlay.innerHTML = `<div class="tower-intro"><span class="defense-kicker">自由守城</span><h1 data-title-art="tower-field">日夜守望</h1><p>选块地，建一座守得住的营地。</p><div class="defense-intro-facilities"><span class="building-icon" style="--i:0"></span><span class="building-icon" style="--i:5"></span><span class="building-icon" style="--i:6"></span><span class="building-icon" style="--i:3"></span></div>${worldOptions()}<div class="tower-mode"><button data-tower-mode="relaxed" aria-pressed="${mode === "relaxed"}">休闲</button><button data-tower-mode="normal" aria-pressed="${mode === "normal"}">标准</button><button data-tower-mode="hard" aria-pressed="${mode === "hard"}">严峻</button></div><p>白天开矿造塔，夜里守住核心。<br>撑过五夜，还能继续挑战无尽围攻。</p><div class="defense-start-actions">${canRestore(saved) ? '<button class="tower-primary" id="defense-continue">继续上次营地</button>' : ""}<button class="${canRestore(saved) ? "tower-secondary" : "tower-primary"}" id="tower-start">新建营地</button></div><a href="#/tower">切换到关卡远征</a><a href="#/arcade">返回游戏大厅</a></div>`;
      A.mountTitleArt(overlay);
      $$("[data-tower-mode]").forEach(
        (b) =>
          (b.onclick = () => {
            mode = b.dataset.towerMode;
            intro();
          }),
      );
      bindWorldOptions();
      $("#tower-start").onclick = () => {
        reset();
        snapshot();
      };
      if ($("#defense-continue"))
        $("#defense-continue").onclick = () => {
          if (!restore()) intro();
        };
    }
    function menu() {
      $$("[data-build-group]").forEach((b) => {
        b.setAttribute(
          "aria-pressed",
          String(category === b.dataset.buildGroup),
        );
        b.onclick = () => {
          if (category === b.dataset.buildGroup) return;
          if (selectedType) {
            planner.cancel();
            selectedType = null;
            detail();
          }
          category = b.dataset.buildGroup;
          menu();
        };
      });
      $("#tower-build-menu").innerHTML = Object.entries(types)
        .filter(([, t]) => t.group === category)
        .map(
          ([id, t], index) =>
            `<button data-build="${id}" aria-keyshortcuts="${index + 1}" aria-pressed="${selectedType === id}" title="${t.text}"><span class="building-icon" style="background-position:${((t.icon % 4) * 100) / 3}% ${(Math.floor(t.icon / 4) * 100) / 3}%"></span><strong>${t.name}</strong><span>${t.cost}金币</span></button>`,
        )
        .join("");
      $$("[data-build]").forEach(
        (b) =>
          (b.onclick = (event) => {
            planner.cancel();
            landTool = false;
            selectedNode = null;
            selectedType =
              selectedType === b.dataset.build ? null : b.dataset.build;
            selectedTower = null;
            panMode = false;
            $("#tower-pan").classList.remove("selected");
            menu();
            detail();
            syncPlanningControls();
            if (!event.detail) {
              canvas.focus({ preventScroll: true });
              if (selectedType) moveCursor(0, 0);
            }
            if (selectedType) {
              const spec = types[selectedType];
              say(
                spec.text +
                  (spec.energy && spec.damage
                    ? ` 每次攻击消耗${spec.energy}能量。`
                    : "") + (!event.detail ? " 方向键选格，按回车建造。" : ""),
              );
            }
          }),
      );
    }
    function upgradeCost(t) {
      return Math.floor(types[t.type].cost * (t.level === 1 ? 0.8 : 1.4));
    }
    function mainStat(t) {
      if (types[t.type].damage)
        return ["伤害", Rules.power(t, s.perk.damage, support(t))];
      if (["mine", "bank"].includes(t.type))
        return ["白天收入", Rules.income(t, "day", s.perk.income)];
      if (t.type === "solar") return ["白天发电", Rules.energyRate(t, "day")];
      if (t.type === "repair") return ["每秒修复", Rules.repairAmount(t)];
      if (t.type === "support")
        return ["增幅", (Rules.supportBoost(t) - 1) * 100];
      return ["最大耐久", t.max];
    }
    function upgradePreview(t) {
      const next = { ...t, level: t.level + 1, max: t.max * 1.6 };
      const [label, value] = mainStat(t),
        [, future] = mainStat(next);
      return `${label} ${number(value)} → ${number(future)}`;
    }
    function metrics(t) {
      const spec = types[t.type],
        buff = support(t),
        rows = [];
      if (spec.damage)
        rows.push(
          ["伤害", number(Rules.power(t, s.perk.damage, buff))],
          ["间隔", number(Rules.interval(t)) + "秒"],
          ["射程", number(Rules.range(t, s.perk.range, buff) / STEP) + "格"],
        );
      else if (["mine", "bank"].includes(t.type))
        rows.push(
          ["白天收入", number(Rules.income(t, "day", s.perk.income)) + "/秒"],
          ["夜晚收入", number(Rules.income(t, "night", s.perk.income)) + "/秒"],
        );
      else if (t.type === "solar")
        rows.push(
          ["白天发电", number(Rules.energyRate(t, "day")) + "/秒"],
          ["夜晚发电", number(Rules.energyRate(t, "night")) + "/秒"],
          ["储能", "+" + number(Rules.storage(t))],
        );
      else if (t.type === "repair")
        rows.push(
          ["修复", number(Rules.repairAmount(t)) + "/秒"],
          ["范围", number(Rules.range(t) / STEP) + "格"],
        );
      else if (t.type === "support")
        rows.push(
          ["增幅", number((Rules.supportBoost(t) - 1) * 100) + "%"],
          ["覆盖", number(Rules.range(t) / STEP) + "格"],
        );
      else if (t.type === "wall")
        rows.push(
          ["防护", t.branch === "power" ? "减伤30%" : "阻挡敌人"],
          ["反击", t.branch === "craft" ? number(17 * t.level) : "无"],
        );
      if (spec.energy)
        rows.push([
          "耗能",
          spec.energy + (t.type === "repair" ? "/次修复" : "/次攻击"),
        ]);
      if (spec.damage && buff > 1)
        rows.push(["共鸣覆盖", "+" + number((buff - 1) * 100) + "%"]);
      return `<dl class="defense-building-metrics">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>${spec.damage && t.offline ? '<p class="defense-energy-warning">缺少能量，正在等待充能。可建日耀能源塔。</p>' : ""}`;
    }
    function detail() {
      const t = selectedTower;
      const box = $("#tower-detail");
      const previous = box.contains(document.activeElement)
        ? document.activeElement
        : null;
      if (previous)
        queueMicrotask(() => {
          if (
            !alive ||
            phase !== "playing" ||
            (document.activeElement !== document.body &&
              document.activeElement !== previous)
          )
            return;
          if (box.hidden) {
            canvas.focus({ preventScroll: true });
            return;
          }
          const same = previous.id
            ? document.getElementById(previous.id)
            : previous.dataset.branch
              ? box.querySelector(`[data-branch="${previous.dataset.branch}"]`)
              : null;
          const candidates = [
            same,
            ...[
              "#tower-upgrade",
              "[data-branch]",
              "#tower-fuse",
              "#tower-target",
              "#defense-develop-mine",
              "#defense-close-detail",
            ].flatMap((selector) => [...box.querySelectorAll(selector)]),
          ];
          candidates
            .find(
              (node) =>
                node &&
                box.contains(node) &&
                !node.disabled &&
                node.getClientRects().length,
            )
            ?.focus({ preventScroll: true });
        });
      box.hidden = !(t?.hp > 0 || selectedNode);
      $(".free-defense").classList.toggle(
        "has-tower-detail",
        Boolean(t?.hp > 0 || selectedNode),
      );
      if (t && t.hp > 0) {
        const u = types[t.type],
          branches = Rules.branches[t.type];
        $("#tower-detail").innerHTML =
          `<button id="defense-close-detail" aria-label="关闭建筑详情">×</button><h3>${u.name} · ${t.level === 4 ? "终极融合" : "Lv." + t.level}</h3><p class="defense-building-health" id="defense-building-health">生命 ${Math.ceil(t.hp)} / ${Math.ceil(t.max)}${t.branch ? " · " + (branches[t.branch]?.[0] || "") : ""}</p><div id="defense-building-metrics">${metrics(t)}</div>${t.level < 2 ? `<button id="tower-upgrade"><b>升级 · ${upgradeCost(t)}金币</b><span class="defense-upgrade-preview">${upgradePreview(t)}</span></button>` : t.level === 2 ? `<button data-branch="power"><b>${branches.power[0]} · ${upgradeCost(t)}金</b><span>${branches.power[1]}</span></button><button data-branch="craft"><b>${branches.craft[0]} · ${upgradeCost(t)}金</b><span>${branches.craft[1]}</span></button>` : ""}${t.level === 3 && u.damage ? '<button id="tower-fuse">融合近邻同类三级塔 · 180金币</button>' : ""}${u.damage ? '<label>目标<select id="tower-target"><option value="core">最接近核心</option><option value="strong">血量最高</option><option value="near">最近目标</option></select></label>' : ""}<button id="tower-sell">拆除返还 ${Math.floor(t.spent * 0.65)}金币</button>`;
        $("#defense-close-detail").onclick = () => {
          selectedTower = null;
          detail();
        };
        if ($("#tower-upgrade"))
          $("#tower-upgrade").onclick = () => upgrade(t, "");
        $$("[data-branch]").forEach(
          (b) => (b.onclick = () => upgrade(t, b.dataset.branch)),
        );
        if ($("#tower-fuse")) $("#tower-fuse").onclick = () => fuse(t);
        $("#tower-sell").onclick = () => {
          planner.invalidateUndo("拆除后，上一段已不能撤回。");
          s.gold += Math.floor(t.spent * 0.65);
          t.hp = 0;
          selectedTower = null;
          rebuildFlow();
          detail();
          hud();
          snapshot();
        };
        if ($("#tower-target")) {
          $("#tower-target").value = t.target;
          $("#tower-target").onchange = (e) => (t.target = e.target.value);
        }
      } else if (selectedNode) {
        const n = selectedNode,
          cell = { gx: Math.floor(n.x / STEP), gy: Math.floor(n.y / STEP) },
          mine = { type: "mine", level: 1 },
          price = types.mine.cost;
        box.innerHTML = `<button id="defense-close-detail" aria-label="关闭矿脉详情">×</button><h3>金色矿脉</h3><p>每3秒可采集一次。建矿场后会自动生产，无需反复点击。</p><dl class="defense-building-metrics"><div><dt>白昼收入</dt><dd>${number(Rules.income(mine, "day", s.perk.income))}金/秒</dd></div><div><dt>夜间收入</dt><dd>${number(Rules.income(mine, "night", s.perk.income))}金/秒</dd></div></dl><button id="defense-develop-mine">建造晶石矿场 · ${price}金币</button>`;
        $("#defense-close-detail").onclick = () => {
          selectedNode = null;
          detail();
        };
        $("#defense-develop-mine").disabled =
          s.gold < price || !validPlacement(cell.gx, cell.gy, "mine");
        $("#defense-develop-mine").onclick = () => {
          if (build(n.x, n.y, "mine")) {
            selectedTower = s.towers[s.towers.length - 1];
            selectedNode = null;
            detail();
          }
        };
      } else if (selectedType) {
        const placement = ["wall", "spikes"].includes(selectedType) ? "沿空地拖出一段，松手建造。"
          : (selectedType === "mine" ? "轻点金色矿脉建造。" : "轻点空地建造。") +
            (matchMedia("(pointer: coarse)").matches ? "拖动画面可移动视角。" : "");
        $("#tower-detail").innerHTML =
          `<h3>${types[selectedType].name}</h3><p>${types[selectedType].text}</p><p>${placement}</p>`;
      } else
        $("#tower-detail").innerHTML =
          "<h3>先经营，再守城</h3><p>选建筑后点击空地建造。点已有建筑可以升级、选择分支或拆除。</p>";
    }
    function upgrade(t, branch) {
      if (phase !== "playing" || t.hp <= 0 || t.level >= 3) return;
      const price = upgradeCost(t);
      if (s.gold < price) {
        say("金币不足，先经营或消灭敌人。");
        return;
      }
      s.gold -= price;
      planner.invalidateUndo("升级后，上一段已不能撤回。");
      t.spent += price;
      t.level++;
      t.max *= 1.6;
      t.hp = t.max;
      t.branch = branch || t.branch;
      if (t.type === "mine" && branch === "craft") {
        t.max *= 2;
        t.hp = t.max;
      }
      s.fx.push({ x: t.x, y: t.y, r: 65, t: 0.6, color: "#c8e9a5" });
      tone(600);
      detail();
      hud();
      snapshot();
    }
    function fuse(t) {
      if (phase !== "playing" || t.hp <= 0 || t.level !== 3) return;
      const others = s.towers.filter(
        (o) =>
          o !== t &&
          o.hp > 0 &&
          o.type === t.type &&
          o.level === 3 &&
          dist(o, t) <= 160,
      );
      if (others.length < 2) {
        say("需要在160范围内再有两座同类三级塔。");
        return;
      }
      if (s.gold < 180) {
        say("融合需要180金币。");
        return;
      }
      s.gold -= 180;
      planner.invalidateUndo("融合后，上一段已不能撤回。");
      const consumed = others.slice(0, 2);
      consumed.forEach((o) => (o.hp = 0));
      t.level = 4;
      t.max *= 2;
      t.hp = t.max;
      t.spent += 180 + consumed.reduce((sum, o) => sum + o.spent, 0);
      s.fx.push({ x: t.x, y: t.y, r: 180, t: 1.2, color: "#f2d791" });
      rebuildFlow();
      detail();
      say("终极融合完成，射程、伤害和特殊效果大幅增强。");
      hud();
      snapshot();
    }
    function makeTower(type, gx, gy) {
      const max = type === "wall" ? 520 : type === "spikes" ? 180 : 185;
      return {
        ...Land.center({ gx, gy }),
        gx,
        gy,
        type,
        level: 1,
        hp: max,
        max,
        timer: 0,
        age: 0,
        spent: types[type].cost,
        target: type === "sniper" ? "strong" : "core",
        branch: "",
      };
    }
    function build(x, y, type = selectedType) {
      if (phase !== "playing" || !type) return false;
      const gx = Math.floor(x / STEP),
        gy = Math.floor(y / STEP),
        center = { x: gx * STEP + STEP / 2, y: gy * STEP + STEP / 2 };
      if (!validPlacement(gx, gy, type)) {
        say(
          type === "mine"
            ? "矿场只能建在空闲的金色矿脉上。"
            : "此处不能建造：河道、岩壁、未整理地块、核心或已有设施。",
        );
        return;
      }
      const spec = types[type];
      if (s.gold < spec.cost) {
        say("金币不足。");
        return;
      }
      if (type === "mine" && !nodes.some((n) => dist(n, center) < 30)) {
        say("晶石矿场需要建在金色矿脉上。");
        return;
      }
      s.gold -= spec.cost;
      planner.invalidateUndo();
      s.towers.push(makeTower(type, gx, gy));
      s.fx.push({ ...center, r: 45, t: 0.4, color: "#b8e4b5" });
      selectedTower = null;
      selectedNode = null;
      rebuildFlow();
      detail();
      hud();
      tone(470);
      snapshot();
      say(`已建造${spec.name} · ${spec.cost}金币。`);
      return true;
    }
    function startNight() {
      if (phase !== "playing" || s.dayPhase === "night") return;
      planner.cancel();
      planner.invalidateUndo();
      const bonus = Math.floor(Math.max(0, s.remaining) * 1.2);
      s.gold += bonus;
      s.dayPhase = "night";
      s.remaining = 45;
      s.nightElapsed = 0;
      s.toSpawn = Rules.nightCount(s.day, mode);
      s.nightTotal = s.toSpawn;
      s.spawned = 0;
      s.spawn = 0.1;
      delete s.pendingSpawnType;
      say(
        `第${s.day}夜 · 敌军从世界四边入场${bonus ? " · 提前准备奖励" + bonus + "金币" : ""}`,
      );
      hud();
    }
    function reward() {
      s.towers = s.towers.filter((t) => t.hp > 0);
      s.shots = [];
      rebuildFlow();
      phase = "reward";
      overlay.hidden = false;
      const choices = [
        { key: "damage", name: "火力扩充", text: "所有炮台伤害增加18%。" },
        {
          key: "income",
          name: "繁荣营地",
          text: "基础收入与矿场收入增加25%。",
        },
        { key: "range", name: "远见", text: "炮台射程增加12%，更早接触敌人。" },
      ];
      overlay.innerHTML = `<div class="tower-reward"><h1>守住了第${s.day}夜</h1><p>下一轮围攻前，选择营地强化。</p><div>${choices.map((c, i) => `<button data-tower-perk="${i}"><span class="skill-icon" style="background-position:${(((i === 0 ? 0 : i === 1 ? 15 : 14) % 4) * 100) / 3}% ${(Math.floor((i === 0 ? 0 : i === 1 ? 15 : 14) / 4) * 100) / 3}%"></span><h2>${c.name}</h2><p>${c.text}</p></button>`).join("")}</div></div>`;
      $$("[data-tower-perk]").forEach(
        (b) =>
          (b.onclick = () => {
            const c = choices[+b.dataset.towerPerk];
            s.perk[c.key] *=
              c.key === "income" ? 1.25 : c.key === "damage" ? 1.18 : 1.12;
            s.day++;
            s.dayPhase = "day";
            s.remaining = dayLength();
            s.gold += 85 + s.day * 15;
            s.base.hp = Math.min(s.base.max, s.base.hp + 65);
            phase = "playing";
            overlay.hidden = true;
            say(`第${s.day}天 · ${c.name}已生效，白昼整备。`);
            hud();
            snapshot();
          }),
      );
    }
    function finish(won) {
      phase = won ? "won" : "lost";
      if (!won) A.save(SAVE, null);
      if (won)
        A.save("defense-record", {
          day: s.day,
          kills: s.kills,
          mode,
          date: A.today(),
        });
      overlay.hidden = false;
      overlay.innerHTML = `<div class="tower-intro"><h1>${won ? "五夜之后，营地仍在" : "核心失守"}</h1><p>守到第${s.day}天 · 击破 ${s.kills} · ${s.towers.filter((t) => t.hp > 0).length}座建筑存续</p><button id="tower-again" class="tower-primary">重新部署</button>${won ? '<button id="tower-endless" class="tower-secondary">继续无尽围攻</button>' : ""}<a href="#/arcade">返回游戏大厅</a></div>`;
      if (won) snapshot();
      $("#tower-again").onclick = intro;
      if ($("#tower-endless"))
        $("#tower-endless").onclick = () => {
          s.endless = true;
          phase = "playing";
          overlay.hidden = true;
          reward();
        };
    }
    function spawn() {
      const index = s.spawned || 0;
      const bossIndexes =
        s.day >= 5
          ? [
              Math.floor(s.nightTotal * 0.25),
              Math.floor(s.nightTotal * 0.62),
              s.nightTotal - 1,
            ]
          : s.day === 4
            ? [Math.floor(s.nightTotal * 0.5), s.nightTotal - 1]
            : s.day % 2 === 0
              ? [s.nightTotal - 1]
              : [];
      const roll = Math.random();
      const type =
        s.pendingSpawnType ||
        (bossIndexes.includes(index)
          ? "boss"
          : s.day >= 3 && roll < 0.1
            ? "siege"
            : s.day >= 2 && roll < 0.22
              ? "bat"
              : roll < 0.42
                ? "runner"
                : roll < 0.64
                  ? "armored"
                  : "grunt");
      s.pendingSpawnType = type;
      const entry = Entry.choose({
        index,
        day: s.day,
        terrainFlow,
        occupied: new Set(towerByCell.keys()),
        flying: type === "bat",
      });
      if (!entry) {
        say("世界边缘暂无通往核心的地面入口，敌军仍在边缘等待。");
        return false;
      }
      delete s.pendingSpawnType;
      s.spawned = index + 1;
      const hp =
        (type === "boss"
          ? 1000 + s.day * 230
          : type === "siege"
            ? 200 + s.day * 45
            : type === "armored"
              ? 80 + s.day * 28
              : type === "bat"
                ? 40 + s.day * 15
                : 32 + s.day * 16) *
        (mode === "hard" ? 1.35 : mode === "relaxed" ? 0.72 : 1);
      s.enemies.push({
        x: entry.x,
        y: entry.y,
        spawn: { ...entry, index, day: s.day },
        type,
        hp,
        max: hp,
        r: type === "boss" ? 30 : 14,
        speed:
          (type === "runner"
            ? 82
            : type === "bat"
              ? 75
              : type === "boss"
                ? 33
                : 45) *
          (1 + s.day * 0.04),
        attack: 0,
        slow: 0,
        freeze: 0,
        burn: 0,
      });
      return true;
    }
    function damage(e, amount, kind = "arrow") {
      if (e.hp <= 0) return;
      const before = e.hp;
      e.hp -= Math.max(
        0.01,
        amount - (e.type === "armored" && kind === "arrow" ? 6 : 0),
      );
      e.flash = 0.08;
      if (amount >= 1 && s.numbers.length < 60)
        s.numbers.push({
          x: e.x,
          y: e.y - 20,
          text: Math.round(before - e.hp),
          t: 0.5,
        });
      if (e.hp <= 0) {
        s.kills++;
        s.gold += e.type === "boss" ? 80 : e.type === "armored" ? 7 : 4;
        s.fx.push({
          x: e.x,
          y: e.y,
          r: e.type === "boss" ? 70 : 20,
          t: 0.3,
          color: "#d9d6a4",
        });
      }
    }
    function support(t) {
      return supportTowers.reduce(
        (buff, a) =>
          a.hp > 0 && a.type === "support" && dist(a, t) < Rules.range(a)
            ? Math.max(buff, Rules.supportBoost(a))
            : buff,
        1,
      );
    }
    function step(dt) {
      s.time += dt;
      s.remaining -= dt;
      s.strikeCD = Math.max(0, s.strikeCD - dt);
      s.freezeCD = Math.max(0, s.freezeCD - dt);
      s.slowAll = Math.max(0, s.slowAll - dt);
      for (const n of nodes) n.cooldown = Math.max(0, n.cooldown - dt);
      s.energyMax =
        300 +
        s.towers
          .filter((t) => t.hp > 0 && t.type === "solar")
          .reduce((a, t) => a + Rules.storage(t), 0);
      s.energy = Math.min(
        s.energyMax,
        s.energy + dt * (s.dayPhase === "night" ? 1 : 9),
      );
      if (s.dayPhase === "day") {
        s.gold += 3 * s.perk.income * dt;
        if (s.remaining <= 3) {
          s.dayPhase = "dusk";
          say("暮色将近，检查能源储备与防线缺口。");
        }
      } else if (s.dayPhase === "dusk" && s.remaining <= 0) startNight();
      else if (s.dayPhase === "night") {
        s.nightElapsed += dt;
        s.spawn -= dt;
        if (s.toSpawn > 0 && s.spawn <= 0) {
          if (spawn()) s.toSpawn--;
          s.spawn = Math.max(
            0.11,
            42 / Math.max(1, s.nightTotal || Rules.nightCount(s.day, mode)),
          );
        }
        if (
          s.remaining <= 0 &&
          s.toSpawn === 0 &&
          s.enemies.every((e) => e.hp <= 0)
        ) {
          if (s.day >= 5 && !s.endless) finish(true);
          else reward();
          return;
        }
      }
      enemyIndex.rebuild(s.enemies.filter((e) => e.hp > 0));
      for (const t of s.towers) {
        if (t.hp <= 0) continue;
        t.age += dt;
        const spec = types[t.type];
        if (t.type === "mine" || t.type === "bank") {
          s.gold += dt * Rules.income(t, s.dayPhase, s.perk.income);
          continue;
        }
        if (t.type === "solar") {
          s.energy = Math.min(
            s.energyMax,
            s.energy + dt * Rules.energyRate(t, s.dayPhase),
          );
          continue;
        }
        if (t.type === "repair") {
          t.timer -= dt;
          if (t.timer <= 0 && s.energy >= 1) {
            t.timer = 1;
            const damaged = [
              ...buildingIndex.within(t.x, t.y, Rules.range(t)),
              s.base,
            ].filter(
              (o) => o.hp > 0 && o.hp < o.max && dist(o, t) < Rules.range(t),
            );
            if (damaged.length) {
              s.energy--;
              for (const o of damaged)
                o.hp = Math.min(o.max, o.hp + Rules.repairAmount(t));
            }
          }
          continue;
        }
        if (!spec.damage) continue;
        t.timer -= dt;
        t.offline = s.energy < spec.energy;
        if (t.timer > 0 || t.offline) continue;
        const buff = support(t),
          range = Rules.range(t, s.perk.range, buff),
          enemies = enemyIndex.within(
            t.x,
            t.y,
            range,
            (e) =>
              e.hp > 0 &&
              !(e.type === "bat" && ["flame", "spikes"].includes(t.type)),
          );
        if (!enemies.length) continue;
        enemies.sort((a, b) =>
          t.target === "strong"
            ? b.hp - a.hp
            : t.target === "near"
              ? dist(a, t) - dist(b, t)
              : dist(a, s.base) - dist(b, s.base),
        );
        const target = enemies[0],
          power = Rules.power(t, s.perk.damage, buff);
        t.timer = Rules.interval(t);
        s.energy -= spec.energy;
        if (spec.family === "spikes") {
          for (const e of enemies) {
            damage(e, power, "spikes");
            e.slow = Math.max(e.slow, t.branch === "craft" ? 1.5 : 0.8);
          }
          s.fx.push({ x: t.x, y: t.y, r: range, t: 0.25, color: "#d8e8cb" });
        } else if (spec.family === "flame") {
          const aim = Math.atan2(target.y - t.y, target.x - t.x);
          for (const e of enemies) {
            const angle = Math.atan2(e.y - t.y, e.x - t.x),
              delta = Math.atan2(Math.sin(angle - aim), Math.cos(angle - aim));
            if (Math.abs(delta) < (t.branch === "craft" ? 1.2 : 0.85)) {
              damage(e, power, "flame");
              e.burn = t.branch === "craft" ? 5 : 3.5;
            }
          }
          s.fx.push({
            x: t.x,
            y: t.y,
            tx: target.x,
            ty: target.y,
            t: 0.25,
            color: "#ffb465",
            line: true,
          });
        } else if (spec.family === "lightning") {
          let last = t;
          const wet = buildingIndex
              .within(t.x, t.y, 180)
              .some((o) => o.hp > 0 && o.type === "ice" && dist(o, t) < 180),
            targets = enemies.slice(
              0,
              (t.level === 4 ? 10 : t.type === "storm" ? 6 : 3) +
                (wet ? 1 : 0) +
                (t.branch === "craft" ? (t.type === "storm" ? 4 : 2) : 0),
            );
          for (const e of targets) {
            damage(e, power * (e.slow > 0 ? 1.3 : 1), "lightning");
            s.fx.push({
              x: last.x,
              y: last.y,
              tx: e.x,
              ty: e.y,
              t: 0.16,
              color: "#b9e4ff",
              line: true,
            });
            last = e;
          }
        } else
          s.shots.push({
            x: t.x,
            y: t.y,
            target,
            kind: spec.family || t.type,
            power,
            level: t.level,
            branch: t.branch,
            from: t,
            t: 4,
          });
        tone(t.type === "cannon" ? 130 : 420);
      }
      for (const b of s.shots) {
        b.t -= dt;
        if (b.target.hp <= 0) {
          b.t = 0;
          continue;
        }
        const d = dist(b, b.target),
          v = b.kind === "cannon" ? 320 : 510;
        if (d < Math.max(15, v * dt)) {
          if (b.kind === "cannon") {
            const radius =
              b.level === 4 ? 160 : b.branch === "craft" ? 110 : 80;
            for (const e of s.enemies)
              if (e.hp > 0 && dist(e, b.target) < radius) {
                damage(e, b.power, "cannon");
                if (b.branch === "craft" || b.level === 4) e.burn = 3;
              }
            s.fx.push({
              x: b.target.x,
              y: b.target.y,
              r: radius,
              t: 0.45,
              color: "#ffd69a",
            });
          } else {
            damage(b.target, b.power, b.kind);
            if (b.branch === "craft" && ["arrow", "sniper"].includes(b.kind)) {
              const other = s.enemies.find(
                (e) =>
                  e !== b.target &&
                  e.hp > 0 &&
                  dist(e, b.target) < (b.kind === "sniper" ? 100 : 75),
              );
              if (other) {
                damage(other, b.power * 0.7, b.kind);
                s.fx.push({
                  x: b.target.x,
                  y: b.target.y,
                  tx: other.x,
                  ty: other.y,
                  t: 0.15,
                  color: "#e6d8a6",
                  line: true,
                });
              }
            }
            if (b.kind === "ice") {
              b.target.slow = 3;
              if (b.level === 4) b.target.freeze = 1.2;
              else if (b.branch === "craft") b.target.freeze = 0.38;
            }
          }
          b.t = 0;
        } else {
          b.x += ((b.target.x - b.x) / d) * v * dt;
          b.y += ((b.target.y - b.y) / d) * v * dt;
        }
      }
      s.shots = s.shots.filter((b) => b.t > 0);
      for (const e of s.enemies) {
        if (e.hp <= 0) continue;
        e.slow = Math.max(0, e.slow - dt);
        e.freeze = Math.max(0, e.freeze - dt);
        e.flash = Math.max(0, (e.flash || 0) - dt);
        if (e.burn > 0) {
          e.burn -= dt;
          damage(e, 9 * dt, "cannon");
        }
        if (e.freeze > 0 || s.slowAll > 0) continue;
        e.attack -= dt;
        const gx = clamp(Math.floor(e.x / STEP), 0, COLS - 1),
          gy = clamp(Math.floor(e.y / STEP), 0, ROWS - 1),
          cell = gy * COLS + gx;
        const field = flow[cell] >= 0 ? flow : terrainFlow;
        let target = s.base,
          best = field[cell];
        if (e.type === "bat") {
          target = s.base;
        } else if (best >= 0) {
          for (const [nx, ny] of [
            [gx + 1, gy],
            [gx - 1, gy],
            [gx, gy + 1],
            [gx, gy - 1],
          ]) {
            if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
            const d = field[ny * COLS + nx];
            if (d >= 0 && d < best) {
              best = d;
              target = { x: nx * STEP + 25, y: ny * STEP + 25 };
            }
          }
        }
        const nearby =
          e.type === "bat"
            ? null
            : buildingIndex
                .within(e.x, e.y, 38)
                .find(
                  (t) => t.hp > 0 && t.type !== "spikes" && dist(t, e) < 38,
                );
        if (nearby) {
          if (e.attack <= 0) {
            planner.invalidateUndo("防线受损，上一段已不能撤回。");
            nearby.hp -=
              (e.type === "boss" ? 55 : e.type === "siege" ? 30 : 12) *
              (nearby.type === "wall" && nearby.branch === "power" ? 0.7 : 1);
            if (nearby.type === "wall" && nearby.branch === "craft")
              damage(e, 17 * nearby.level, "spikes");
            e.attack = 0.9;
            if (nearby.hp <= 0) {
              rebuildFlow();
              s.fx.push({
                x: nearby.x,
                y: nearby.y,
                r: 45,
                t: 0.5,
                color: "#f8ba90",
              });
            }
          }
        } else if (dist(e, s.base) < 50) {
          if (e.attack <= 0) {
            s.base.hp -= e.type === "boss" ? 65 : 15;
            e.attack = 0.9;
            if (s.base.hp <= 0) {
              finish(false);
              return;
            }
          }
        } else {
          const d = dist(e, target) || 1;
          e.x +=
            ((target.x - e.x) / d) * e.speed * (e.slow > 0 ? 0.45 : 1) * dt;
          e.y +=
            ((target.y - e.y) / d) * e.speed * (e.slow > 0 ? 0.45 : 1) * dt;
        }
      }
      s.enemies = s.enemies.filter((e) => e.hp > 0);
      for (const f of s.fx) f.t -= dt;
      s.fx = s.fx.filter((f) => f.t > 0);
      for (const n of s.numbers) {
        n.t -= dt;
        n.y -= 20 * dt;
      }
      s.numbers = s.numbers.filter((n) => n.t > 0);
    }
    function screenToWorld(x, y) {
      return {
        x: (x - width / 2) / zoom + camera.x,
        y: (y - height / 2) / zoom + camera.y,
      };
    }
    function drawIcon(index, x, y, size, skill = false) {
      const im = images[skill ? "weapons" : "icons"];
      if (!im) {
        ctx.fillStyle = "#b6d4a6";
        ctx.beginPath();
        ctx.arc(x, y, size * 0.3, 0, TAU);
        ctx.fill();
        return;
      }
      const cell = im.width / 4,
        ch = im.height / 4;
      ctx.drawImage(
        im,
        (index % 4) * cell,
        Math.floor(index / 4) * ch,
        cell,
        ch,
        x - size / 2,
        y - size / 2,
        size,
        size,
      );
    }
    function plannedRoutes(plan) {
      if (routeCache?.revision === planner.revision) return routeCache.paths;
      const terrain = new Set(terrainCells),
        blocked = new Set(terrainCells);
      if (plan.tool === "clear")
        for (const p of plan.accepted) {
          terrain.delete(Land.key(p));
          blocked.delete(Land.key(p));
        }
      for (const t of s.towers)
        if (t.hp > 0 && t.type !== "spikes") blocked.add(t.gy * COLS + t.gx);
      if (plan.tool !== "clear" && plan.tool !== "spikes")
        plan.accepted.forEach((p) => blocked.add(Land.key(p)));
      const root =
          Math.floor(s.base.y / STEP) * COLS + Math.floor(s.base.x / STEP),
        projected = window.RoamFlowField.create(COLS, ROWS, root, blocked),
        fallback =
          plan.tool === "clear"
            ? window.RoamFlowField.create(COLS, ROWS, root, terrain)
            : terrainFlow,
        paths = [];
      for (let direction = 0; direction < 4; direction++) {
        const entry = Entry.choose({
          side: direction,
          terrainFlow: fallback,
          occupied: blocked,
          random: () => 0.5,
        });
        if (!entry) continue;
        if (paths.some((path) => path.side === entry.side)) continue;
        const siege = projected[Land.key(entry)] < 0;
        paths.push({
          siege,
          side: entry.side,
          points: [
            { x: entry.x, y: entry.y },
            ...Land.route(siege ? fallback : projected, entry),
          ],
        });
      }
      routeCache = { revision: planner.revision, paths };
      return paths;
    }
    function drawPlan() {
      const plan = planner.preview();
      if (landTool)
        for (const [index, kind] of Object.entries(landCells)) {
          const p = Land.center(Land.cell(Number(index)));
          ctx.fillStyle = "#142e27e8";
          ctx.fillRect(p.x - 22, p.y - 9, 44, 18);
          ctx.font = "12px " + fontFamily;
          ctx.textAlign = "center";
          ctx.fillStyle = "#fff0bf";
          ctx.fillText(Land.kinds[kind].cost + "金", p.x, p.y + 5);
        }
      if (!plan) return;
      if (routesEnabled)
        for (const path of plannedRoutes(plan)) {
          if (!path.points.length) continue;
          ctx.strokeStyle = path.siege ? "#f5ae8cbf" : "#d9e8a5a8";
          ctx.lineWidth = 2 / zoom;
          ctx.setLineDash([7 / zoom, 7 / zoom]);
          ctx.beginPath();
          path.points.forEach((p, i) =>
            i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
          );
          ctx.stroke();
          ctx.setLineDash([]);
        }
      for (const p of plan.entries) {
        const x = p.gx * STEP,
          y = p.gy * STEP;
        ctx.fillStyle = !p.valid
          ? "#ce786348"
          : plan.affordable
            ? "#bfd89966"
            : "#e5b56c66";
        ctx.strokeStyle = !p.valid
          ? "#ffc2af"
          : plan.affordable
            ? "#e7f8c5"
            : "#f6d492";
        ctx.lineWidth = 2 / zoom;
        ctx.fillRect(x + 2, y + 2, STEP - 4, STEP - 4);
        ctx.strokeRect(x + 2, y + 2, STEP - 4, STEP - 4);
        ctx.beginPath();
        if (p.valid) {
          ctx.moveTo(x + 14, y + 25);
          ctx.lineTo(x + 22, y + 33);
          ctx.lineTo(x + 36, y + 17);
        } else {
          ctx.moveTo(x + 16, y + 16);
          ctx.lineTo(x + 34, y + 34);
          ctx.moveTo(x + 34, y + 16);
          ctx.lineTo(x + 16, y + 34);
        }
        ctx.stroke();
      }
    }
    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#14332c";
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      ctx.translate(width / 2 - camera.x * zoom, height / 2 - camera.y * zoom);
      ctx.scale(zoom, zoom);
      if (images.ground)
        ctx.drawImage(
          images.ground,
          ((worlds[worldId].terrain % 2) * images.ground.width) / 2,
          (Math.floor(worlds[worldId].terrain / 2) * images.ground.height) / 2,
          images.ground.width / 2,
          images.ground.height / 2,
          0,
          0,
          W,
          H,
        );
      else {
        ctx.fillStyle = "#426443";
        ctx.fillRect(0, 0, W, H);
      }
      if (!s) {
        ctx.restore();
        return;
      }
      if (worldLayer) ctx.drawImage(worldLayer, 0, 0);
      const visible = (p, margin = 90) =>
        Math.abs(p.x - camera.x) <= width / (zoom * 2) + margin &&
        Math.abs(p.y - camera.y) <= height / (zoom * 2) + margin;
      paintLight(ctx, s, nodes, visible);
      if (
        gridMode === "all" ||
        (gridMode === "build" && (selectedType || landTool || planner.active))
      ) {
        ctx.strokeStyle = "#e5efd045";
        ctx.lineWidth = 1;
        for (let x = 200; x < W - 150; x += STEP) {
          ctx.beginPath();
          ctx.moveTo(x, 200);
          ctx.lineTo(x, H - 200);
          ctx.stroke();
        }
        for (let y = 200; y < H - 150; y += STEP) {
          ctx.beginPath();
          ctx.moveTo(200, y);
          ctx.lineTo(W - 200, y);
          ctx.stroke();
        }
      }
      for (const n of nodes) {
        ctx.fillStyle = "#ffe19d20";
        ctx.beginPath();
        ctx.arc(n.x, n.y, 32, 0, TAU);
        ctx.fill();
        drawIcon(15, n.x, n.y, 44, false);
        if (
          selectedType === "mine" &&
          validPlacement(Math.floor(n.x / STEP), Math.floor(n.y / STEP), "mine")
        ) {
          ctx.strokeStyle = "#f9de8c";
          ctx.lineWidth = 2 / zoom;
          ctx.strokeRect(n.x - 24, n.y - 24, 48, 48);
        }
      }
      drawPlan();
      ctx.fillStyle = "#8cd5e818";
      ctx.beginPath();
      ctx.arc(s.base.x, s.base.y, 78, 0, TAU);
      ctx.fill();
      drawIcon(14, s.base.x, s.base.y, 105, false);
      ctx.fillStyle = "#143d32";
      ctx.fillRect(s.base.x - 42, s.base.y + 52, 84, 7);
      ctx.fillStyle = "#9ce4aa";
      ctx.fillRect(
        s.base.x - 42,
        s.base.y + 52,
        84 * Math.max(0, s.base.hp / s.base.max),
        7,
      );
      for (const t of s.towers) {
        if (t.hp <= 0 || !visible(t)) continue;
        const factor = Math.min(1, t.age * 4);
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.scale(factor, factor);
        ctx.fillStyle = t.level === 4 ? "#f1daa650" : "#102d2a99";
        ctx.beginPath();
        ctx.ellipse(0, 10, 27, 17, 0, 0, TAU);
        ctx.fill();
        if (t.offline) ctx.globalAlpha = 0.5;
        drawIcon(types[t.type].icon, 0, -5, t.level === 4 ? 82 : 64, true);
        ctx.globalAlpha = 1;
        if (t.offline) {
          ctx.fillStyle = "#e7b17c";
          ctx.font = "700 14px " + fontFamily;
          ctx.textAlign = "center";
          ctx.fillText("!", 0, -33);
        }
        ctx.fillStyle = "#e6efc9";
        for (let i = 0; i < t.level; i++)
          ctx.fillRect(-t.level * 5 + i * 10, 26, 6, 3);
        if (t.hp < t.max) {
          ctx.fillStyle = "#203e2a";
          ctx.fillRect(-22, -37, 44, 4);
          ctx.fillStyle = "#a8da9a";
          ctx.fillRect(-22, -37, (44 * t.hp) / t.max, 4);
        }
        ctx.restore();
      }
      const focus =
        selectedTower?.hp > 0
          ? selectedTower
          : hover && selectedType
            ? {
                x: Math.floor(hover.x / STEP) * STEP + 25,
                y: Math.floor(hover.y / STEP) * STEP + 25,
                type: selectedType,
              }
            : null;
      if (focus) {
        const buff = support(focus),
          range = Rules.range(focus, s.perk.range, buff);
        const valid =
          !selectedType ||
          validPlacement(
            Math.floor(focus.x / STEP),
            Math.floor(focus.y / STEP),
          );
        ctx.strokeStyle = valid ? "#d9f2c77a" : "#f28c7ca0";
        ctx.fillStyle = "#c9e9b90b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(focus.x, focus.y, range || 30, 0, TAU);
        ctx.fill();
        ctx.stroke();
        if (selectedType) {
          ctx.fillStyle = valid ? "#abd3a650" : "#e4867655";
          ctx.fillRect(focus.x - 25, focus.y - 25, 50, 50);
          ctx.globalAlpha = 0.65;
          drawIcon(types[selectedType].icon, focus.x, focus.y, 64, true);
          ctx.globalAlpha = 1;
        }
        if (types[focus.type].damage && buff > 1) {
          ctx.font = `${13 / zoom}px ${fontFamily}`;
          ctx.textAlign = "center";
          ctx.fillStyle = "#fff0b7";
          ctx.fillText(
            `共鸣覆盖 +${number((buff - 1) * 100)}%`,
            focus.x,
            focus.y - 50 / zoom,
          );
        }
      }
      for (const e of s.enemies) {
        if (!visible(e)) continue;
        ctx.fillStyle = "#091e2855";
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + 14, e.r, 7, 0, 0, TAU);
        ctx.fill();
        const im = images.units;
        if (im) {
          const index =
              e.type === "boss"
                ? 7
                : e.type === "bat"
                  ? 3
                  : e.type === "armored"
                    ? 2
                    : e.type === "siege"
                      ? 6
                      : e.type === "runner"
                        ? 1
                        : 0,
            cw = im.width / 4,
            ch = im.height / 4,
            size = e.type === "boss" ? 86 : e.type === "siege" ? 63 : 47;
          ctx.save();
          if (e.flash > 0) ctx.filter = "brightness(1.7)";
          ctx.drawImage(
            im,
            (index % 4) * cw,
            Math.floor(index / 4) * ch,
            cw,
            ch,
            e.x - size / 2,
            e.y - size * 0.67 + Math.sin(s.time * 8 + e.x) * 2,
            size,
            size,
          );
          ctx.restore();
        }
        if (e.type === "boss" || e.hp < e.max) {
          const w = e.type === "boss" ? 66 : 34;
          ctx.fillStyle = "#213c32";
          ctx.fillRect(e.x - w / 2, e.y - 43, w, 4);
          ctx.fillStyle = "#eab699";
          ctx.fillRect(e.x - w / 2, e.y - 43, (w * e.hp) / e.max, 4);
        }
      }
      for (const b of s.shots) {
        ctx.fillStyle =
          b.kind === "cannon"
            ? "#ffd797"
            : b.kind === "ice"
              ? "#a6eaff"
              : "#e6d7a7";
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.kind === "cannon" ? 7 : 4, 0, TAU);
        ctx.fill();
      }
      for (const f of s.fx) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, f.t * 3);
        ctx.strokeStyle = f.color;
        ctx.fillStyle = f.color;
        ctx.lineWidth = 3;
        if (f.line) {
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.tx, f.ty);
          ctx.stroke();
        } else {
          ctx.globalAlpha *= 0.22;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * (1 - f.t * 0.3), 0, TAU);
          ctx.fill();
          ctx.globalAlpha *= 3;
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.font = "14px " + fontFamily;
      ctx.textAlign = "center";
      for (const n of s.numbers) {
        ctx.fillStyle = "#f8e6b9";
        ctx.fillText(n.text, n.x, n.y);
      }
      ctx.restore();
    }
    let uiTimer = 0;
    const panelMarkup = new WeakMap();
    function hud() {
      if (!s) return;
      overview.draw(s, terrainCells, nodes, camera, zoom, width, height);
      syncPlanningControls();
      if (planner.active) showPlanMessage();
      if (selectedNode && $("#defense-develop-mine")) {
        const gx = Math.floor(selectedNode.x / STEP),
          gy = Math.floor(selectedNode.y / STEP);
        $("#defense-develop-mine").disabled =
          phase !== "playing" ||
          s.gold < types.mine.cost ||
          !validPlacement(gx, gy, "mine");
      }
      if (selectedTower && selectedTower.hp <= 0) {
        selectedTower = null;
        detail();
      }
      if (selectedTower) {
        const t = selectedTower;
        const panel = $("#defense-building-metrics"), nextMetrics = metrics(t);
        if (panelMarkup.get(panel) !== nextMetrics) {
          panel.innerHTML = nextMetrics;
          panelMarkup.set(panel, nextMetrics);
        }
        const preview = $(".defense-upgrade-preview");
        if (preview) preview.textContent = upgradePreview(t);
        $("#defense-building-health").textContent =
          `生命 ${Math.ceil(t.hp)} / ${Math.ceil(t.max)}${t.branch ? " · " + (Rules.branches[t.type][t.branch]?.[0] || "") : ""}`;
        const price = upgradeCost(selectedTower);
        $$("#tower-upgrade,[data-branch]").forEach((b) => {
          b.disabled = s.gold < price || phase !== "playing";
        });
        const fusion = $("#tower-fuse");
        if (fusion) {
          const count =
            s.towers.filter(
              (t) =>
                t !== selectedTower &&
                t.hp > 0 &&
                t.type === selectedTower.type &&
                t.level === 3 &&
                dist(t, selectedTower) <= 160,
            ).length + 1;
          fusion.disabled = s.gold < 180 || count < 3;
          fusion.textContent = `融合 · 同类三级塔 ${Math.min(3, count)}/3 · 180金币`;
        }
      }
      $$("[data-build]").forEach((b) =>
        b.classList.toggle(
          "unaffordable",
          s.gold < types[b.dataset.build].cost,
        ),
      );
      $("#tower-day").textContent =
        `第${s.day}${s.dayPhase === "night" ? "夜" : "天"}`;
      $("#tower-gold").textContent = "金币 " + Math.floor(s.gold);
      const offline = s.towers.reduce(
        (count, t) => count + (t.hp > 0 && t.offline ? 1 : 0),
        0,
      );
      $("#tower-energy").textContent =
        `能量 ${Math.floor(s.energy)} / ${Math.ceil(s.energyMax)}${offline ? ` · ${offline}塔停火` : ""}`;
      $("#tower-energy").classList.toggle("energy-shortage", Boolean(offline));
      $("#tower-energy").title = offline
        ? "有炮塔等待充能；建日耀能源塔或减少耗能炮塔。"
        : "炮塔开火时消耗能量，日耀能源塔在日间和夜间都可发电。";
      $("#tower-base").textContent =
        "核心 " + Math.max(0, Math.ceil(s.base.hp));
      $("#tower-phase").textContent =
        s.dayPhase === "day"
          ? "白昼 · 经营建造"
          : s.dayPhase === "dusk"
            ? "暮色 · 最后准备"
            : "夜袭 · 守住核心";
      const threatHint =
        "敌军从世界四边入场；全部入场并清除后结束夜战。" +
        Rules.wavePlan(s.day).hint;
      $("#tower-phase").title = threatHint;
      $("#tower-timer").textContent =
        `${s.dayPhase === "night" && s.remaining <= 0 ? (s.toSpawn > 0 ? "敌军仍在入场" : "清剿剩余敌人") : Math.max(0, Math.ceil(s.remaining)) + "秒"} · ${s.enemies.length}敌人 · ${s.towers.filter((t) => t.hp > 0).length}座设施`;
      const night = $("#tower-night"), defending = s.dayPhase === "night";
      if (night.dataset.phase !== s.dayPhase) {
        night.dataset.phase = s.dayPhase;
        night.textContent = defending ? "F · 定位来敌" : "提前入夜";
        night.title = defending ? "查看最靠近核心的敌人，按 Q 在标记处放星落" : threatHint;
      }
      night.disabled = defending && !s.enemies.some(enemy => enemy.hp > 0);
      $("#tower-day").title =
        Rules.wavePlan(s.day).label +
        " · " +
        Rules.nightCount(s.day, mode) +
        "名敌人";
      $("#tower-strike").textContent =
        s.strikeCD > 0 ? "星落 " + Math.ceil(s.strikeCD) + "秒" : "Q · 星落";
      $("#tower-freeze").textContent =
        s.freezeCD > 0 ? "冰封 " + Math.ceil(s.freezeCD) + "秒" : "E · 冰封";
    }
    function locateThreat() {
      if (phase !== "playing" || s.dayPhase !== "night" || planner.active || drag || touchPress || window.RoamPageGuide?.active()) return;
      let first, nearest = Infinity;
      for (const enemy of s.enemies) {
        if (enemy.hp <= 0) continue;
        const d = dist(enemy, s.base);
        if (d < nearest) {
          nearest = d;
          first = enemy;
        }
      }
      if (!first) return;
      camera.x = clamp(first.x, 250, W - 250);
      camera.y = clamp(first.y, 200, H - 200);
      hover = { x: first.x, y: first.y };
      s.fx.push({ ...hover, r: 84, t: 1.1, color: "#ffcd78" });
      overview.draw(s, terrainCells, nodes, camera, zoom, width, height);
    }
    function cast(kind) {
      if (phase !== "playing") return;
      if (kind === "strike") {
        if (s.strikeCD > 0 || s.energy < 65) {
          say("星落需要65能量，冷却24秒。");
          return;
        }
        s.energy -= 65;
        s.strikeCD = 24;
        const target = hover || s.base;
        for (const e of s.enemies)
          if (dist(e, target) < 210) damage(e, 180, "cannon");
        s.fx.push({ ...target, r: 210, t: 0.7, color: "#e4c2ff" });
        tone(95);
      } else {
        if (s.freezeCD > 0 || s.energy < 45) {
          say("冰封需要45能量，冷却32秒。");
          return;
        }
        s.energy -= 45;
        s.freezeCD = 32;
        s.slowAll = 4;
        s.fx.push({ ...s.base, r: 550, t: 1, color: "#a9eaff" });
        tone(260);
      }
    }
    function pause() {
      if (phase === "playing") {
        pauseReturnFocus = document.activeElement;
        clearMovement();
        phase = "paused";
        keys.clear();
        overlay.hidden = false;
        overlay.innerHTML =
          '<div class="tower-intro"><h1>暂歇一下</h1><button id="tower-resume" class="tower-primary">继续守城</button><button id="tower-reset" class="tower-secondary">重新部署</button><a href="#/arcade">返回大厅</a></div>';
        $("#tower-resume").onclick = pause;
        $("#tower-reset").onclick = intro;
        $("#tower-resume").focus({ preventScroll: true });
      } else if (phase === "paused") {
        phase = "playing";
        overlay.hidden = true;
        const target =
          pauseReturnFocus?.isConnected &&
          !pauseReturnFocus.disabled &&
          pauseReturnFocus.getClientRects().length
            ? pauseReturnFocus
            : canvas;
        target.focus({ preventScroll: true });
      }
    }
    function setViewAt(anchor, center, next) {
      zoom = clamp(next, .4, 1.6);
      camera.x = clamp(anchor.x - (center.x - width / 2) / zoom, 250, W - 250);
      camera.y = clamp(anchor.y - (center.y - height / 2) / zoom, 200, H - 200);
    }
    const pinch = window.RoamGamePinch.create(center => {
      planner.cancel("双指调整视角，已取消规划，未扣费。");
      drag = touchPress = hover = null;
      const anchor = screenToWorld(center.x, center.y), initial = zoom;
      return (point, ratio) => setViewAt(anchor, point, initial * ratio);
    });
    canvas.onpointerdown = (e) => {
      if (phase !== "playing" || window.RoamPageGuide?.active() || pinch.down(e) ||
          planner.active || drag || touchPress || !e.isPrimary) return;
      canvas.focus();
      if (e.pointerType !== "touch") canvas.setPointerCapture(e.pointerId);
      const p = screenToWorld(e.clientX, e.clientY);
      hover = p;
      if (e.button === 2) {
        planner.cancel();
        landTool = false;
        selectedType = null;
        selectedTower = null;
        selectedNode = null;
        menu();
        detail();
        syncPlanningControls();
        return;
      }
      if (panMode || e.shiftKey) {
        drag = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
        return;
      }
      if (landTool || selectedType === "wall" || selectedType === "spikes") {
        planner.begin(
          landTool ? "clear" : selectedType,
          { gx: Math.floor(p.x / STEP), gy: Math.floor(p.y / STEP) },
          e.pointerId,
        );
        return;
      }
      if (e.pointerType === "touch") {
        touchPress = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
        return;
      }
      activateCell(p, e);
    };
    function activateCell(p, e) {
      const t = s.towers.find((t) => t.hp > 0 && dist(t, p) < 26);
      if (t) {
        selectedTower = t;
        selectedNode = null;
        selectedType = null;
        menu();
        detail();
        return;
      }
      if (selectedType) {
        build(p.x, p.y);
        return;
      }
      const n = nodes.find((n) => dist(n, p) < 30);
      if (n) {
        if (n.cooldown <= 0) {
          n.cooldown = 3;
          s.gold += 8;
          tone(650);
          say("矿脉采集 +8金币 · 可直接开发为矿场。");
        }
        selectedTower = null;
        selectedNode = n;
        detail();
        hud();
      } else {
        selectedTower = null;
        selectedNode = null;
        detail();
        if (e.pointerType !== "touch") drag = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      }
    }
    canvas.onpointermove = (e) => {
      if (phase !== "playing" || window.RoamPageGuide?.active() || pinch.move(e) || !e.isPrimary) return;
      hover = screenToWorld(e.clientX, e.clientY);
      if (touchPress?.pointerId === e.pointerId) {
        if (Math.hypot(e.clientX - touchPress.x, e.clientY - touchPress.y) <= 8) return;
        drag = touchPress;
        touchPress = null;
      }
      if (planner.ownsPointer(e.pointerId)) {
        planner.extend({
          gx: Math.floor(hover.x / STEP),
          gy: Math.floor(hover.y / STEP),
        });
        return;
      }
      if (drag && drag.pointerId === e.pointerId) {
        camera.x = clamp(camera.x - (e.clientX - drag.x) / zoom, 250, W - 250);
        camera.y = clamp(camera.y - (e.clientY - drag.y) / zoom, 200, H - 200);
        drag = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      }
    };
    canvas.onpointerup = (e) => {
      if (pinch.release(e)) return;
      if (touchPress?.pointerId === e.pointerId) {
        const press = touchPress;
        touchPress = null;
        if (phase === "playing" && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 8)
          activateCell(screenToWorld(e.clientX, e.clientY), e);
      }
      if (planner.ownsPointer(e.pointerId)) {
        const p = screenToWorld(e.clientX, e.clientY);
        planner.extend({
          gx: Math.floor(p.x / STEP),
          gy: Math.floor(p.y / STEP),
        });
        planner.finish(e.pointerId);
      }
      if (drag?.pointerId === e.pointerId) drag = null;
    };
    canvas.onpointercancel = (e) => {
      if (pinch.release(e)) return;
      if (touchPress?.pointerId === e.pointerId) touchPress = null;
      if (planner.ownsPointer(e.pointerId))
        planner.cancel("规划已取消，未扣费。");
      if (drag?.pointerId === e.pointerId) drag = null;
    };
    canvas.onlostpointercapture = canvas.onpointercancel;
    canvas.oncontextmenu = (e) => {
      e.preventDefault();
      planner.cancel("规划已取消，未扣费。");
    };
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (window.RoamPageGuide?.active() || e.ctrlKey || e.metaKey || !e.deltaY || phase !== "playing") return;
        e.preventDefault();
        const before = screenToWorld(e.clientX, e.clientY);
        const next = clamp(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.4, 1.6);
        if (next === zoom) return;
        planner.cancel("视角已调整，规划取消、未扣费。");
        setViewAt(before, { x: e.clientX, y: e.clientY }, next);
        hover = screenToWorld(e.clientX, e.clientY);
      },
      { passive: false },
    );
    function moveCursor(dx, dy) {
      const point = hover || { x: camera.x + STEP * 2, y: camera.y };
      const center = (value, delta, limit) => (clamp(Math.floor(value / STEP) + delta, 0, limit - 1) + .5) * STEP;
      hover = { x: center(point.x, dx, COLS), y: center(point.y, dy, ROWS) };
      // 键盘选格靠近工具栏时滚动画面，保持建造位置可见。
      const bottom = $(".defense-palette").getBoundingClientRect();
      const sidePanel = bottom.left > width / 2;
      const edgeX = sidePanel ? bottom.left : width;
      const edgeY = sidePanel ? height - 50 : bottom.top;
      const x = clamp((hover.x - camera.x) * zoom + width / 2, 42, edgeX - 42);
      const y = clamp((hover.y - camera.y) * zoom + height / 2, 145, Math.max(145, edgeY - 42));
      setViewAt(hover, { x, y }, zoom);
    }
    function buildKey(e, k) {
      if (phase !== "playing" || pinch.active || drag || touchPress || planner.active) return false;
      const shortcut = /^[1-6zxc]$/.test(k) && $(`.defense-palette [aria-keyshortcuts="${k.toUpperCase()}"]`);
      if (shortcut) {
        if (!e.repeat && shortcut.getClientRects().length) shortcut.click();
        return true;
      }
      if (!selectedType || e.target !== canvas) return false;
      if (k.startsWith("arrow")) {
        moveCursor(Number(k === "arrowright") - Number(k === "arrowleft"),
          Number(k === "arrowdown") - Number(k === "arrowup"));
        return true;
      }
      if (k !== "enter" || !hover) return false;
      if (e.repeat) return true;
      if (selectedType === "wall" || selectedType === "spikes") {
        planner.begin(selectedType, { gx: Math.floor(hover.x / STEP), gy: Math.floor(hover.y / STEP) }, "keyboard");
        planner.finish("keyboard");
      } else build(hover.x, hover.y);
      return true;
    }
    function down(e) {
      if (e.defaultPrevented || e.isComposing || window.RoamPageGuide?.active() || e.ctrlKey || e.metaKey || e.altKey ||
          e.target.closest?.("input,select,textarea,[contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (buildKey(e, k)) return e.preventDefault();
      keys.add(k);
      if (e.repeat && ["escape", "p", "q", "e", "f"].includes(k)) return;
      if (k === "f") return locateThreat();
      if (
        k === "escape" &&
        phase === "playing" &&
        (selectedType ||
          selectedTower ||
          selectedNode ||
          landTool ||
          planner.active)
      ) {
        planner.cancel("规划已取消，未扣费。");
        landTool = false;
        selectedType = null;
        selectedTower = null;
        selectedNode = null;
        menu();
        detail();
        syncPlanningControls();
      } else if (k === "p" || k === "escape") pause();
      if (k === "q") cast("strike");
      if (k === "e") cast("freeze");
      if (e.key.startsWith("Arrow")) e.preventDefault();
    }
    function up(e) {
      keys.delete(e.key.toLowerCase());
    }
    function clearMovement() {
      keys.clear();
      planner.cancel();
      drag = touchPress = null;
      pinch.reset();
    }
    function blur() {
      clearMovement();
      if (phase === "playing") pause();
    }
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    document.addEventListener("roam-guide-open", clearMovement);
    addEventListener("resize", resize);
    addEventListener("blur", blur);
    function gridLabel() {
      $("#defense-grid").textContent =
        "网格：" +
        ({ all: "常显", build: "建造时", off: "隐藏" }[gridMode] || "建造时");
    }
    $("#defense-grid").onclick = () => {
      gridMode =
        { build: "all", all: "off", off: "build" }[gridMode] || "build";
      A.save("defense-grid", gridMode);
      gridLabel();
    };
    gridLabel();
    $("#defense-zoom-out").onclick = () => {
      planner.cancel("视角已调整，规划取消、未扣费。");
      zoom = clamp(zoom / 1.18, 0.4, 1.6);
    };
    $("#defense-zoom-in").onclick = () => {
      planner.cancel("视角已调整，规划取消、未扣费。");
      zoom = clamp(zoom * 1.18, 0.4, 1.6);
    };
    $("#defense-home").onclick = () => {
      planner.cancel("视角已调整，规划取消、未扣费。");
      hover = null;
      Object.assign(camera, { x: s?.base.x || W / 2, y: (s?.base.y || H / 2) + 50 });
    };
    $("#defense-help").onclick = () => {
      if (phase === "playing") pause();
      if (phase !== "paused") return;
      overlay.innerHTML = `<div class="tower-intro defense-help">
        <h1>自由建造，组合守城</h1>
        <p>按 Z、X、C 切换火力、防线、经营，数字键选设施，再用方向键选格、回车建造。触屏可用双指移动和缩放地图。</p>
        <p id="defense-help-building">选好设施后，可以连续点击空地建造。城墙和地刺可以拖出一段，松手前先看格数和总价。红叉格会跳过，金币不足时整段都不会建。Esc、右键或手势取消都不扣费。最近铺好的一段仍然完整、没有升级时，可以在同一白昼内整段撤回。</p>
        <p>整理灌木和碎石能腾出位置，也可能给敌人开近路。地面敌人遇到死路会拆墙，空中的敌人能直接越过墙和地刺。</p>
        <p class="defense-overview-help">点小地图巡视远处，滚轮放大鼠标指向的位置。金色是矿脉，青色是设施，红色是来敌。夜里按 F 找到最靠近核心的敌人，接着按 Q 在标记处放星落。</p>
        <p id="defense-help-power">点金色矿脉可以建矿场，商会不受位置限制。日耀塔储存的能量能支撑夜间法术火力。能量用完时，箭塔、狙击塔和地刺仍能守住一部分路。</p>
        <p>冰塔减速后，雷击能打出更高伤害。增幅塔照顾周围炮塔，复苏塔可以修复核心和受损设施。</p>
        <p>点已有建筑可以升级。三座相邻的同类三级火力塔可合成终极塔。建造、升级、拆除和离开页面时会自动存档。</p>
        <button class="tower-primary" id="defense-help-back">继续守城</button>
      </div>`;
      $("#defense-help-back").onclick = pause;
      $("#defense-help-back").focus({ preventScroll: true });
    };
    $("#tower-speed").onclick = () => {
      speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
      $("#tower-speed").textContent = speed + "×";
    };
    $("#tower-pause").onclick = pause;
    $("#tower-night").onclick = () => s?.dayPhase === "night" ? locateThreat() : startNight();
    $("#tower-cancel").onclick = () => {
      planner.cancel("规划已取消，未扣费。");
      landTool = false;
      selectedType = null;
      selectedTower = null;
      selectedNode = null;
      menu();
      detail();
      syncPlanningControls();
    };
    $("#tower-pan").onclick = () => {
      planner.cancel("规划已取消，未扣费。");
      panMode = !panMode;
      $("#tower-pan").classList.toggle("selected", panMode);
    };
    $("#tower-strike").onclick = () => cast("strike");
    $("#tower-freeze").onclick = () => cast("freeze");
    $("#defense-land").onclick = () => {
      planner.cancel();
      landTool = !landTool;
      selectedType = selectedTower = selectedNode = null;
      panMode = false;
      $("#tower-pan").classList.remove("selected");
      menu();
      detail();
      syncPlanningControls();
      say(
        landTool
          ? "白昼点选或拖线整理：灌木6金/格，碎石10金/格。松手提交；右键或Esc取消。"
          : "已退出地块整理。",
      );
    };
    $("#defense-undo-plan").onclick = () => planner.undo();
    $("#defense-routes").onclick = () => {
      routesEnabled = !routesEnabled;
      A.save("defense-routes", routesEnabled);
      syncPlanningControls();
      say(
        routesEnabled
          ? "拖线规划时显示世界四边入口的地面路线。封路后敌人会拆墙，飞行敌人直达核心。"
          : "已隐藏规划路线。",
      );
    };
    const releaseSound = window.RoamGameSettings.bindSound(
      $("#tower-sound"),
      (enabled) => (muted = !enabled),
      () => tone(600),
    );
    function pagehide() {
      snapshot(true);
    }
    addEventListener("pagehide", pagehide);
    function frame(now) {
      if (!alive) return;
      const dt = Math.min(0.04, (now - last) / 1000 || 0.016);
      last = now;
      if (window.RoamPageGuide?.active()) {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (phase === "playing") {
        if (!planner.active && !pinch.active) {
          camera.x = clamp(
            camera.x +
              ((keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0)) * 450 * dt,
            250,
            W - 250,
          );
          camera.y = clamp(
            camera.y +
              ((keys.has("s") ? 1 : 0) - (keys.has("w") ? 1 : 0)) * 450 * dt,
            200,
            H - 200,
          );
        }
        step(dt * speed);
        saveTimer += dt;
        if (saveTimer > 10) {
          saveTimer = 0;
          snapshot();
        }
      }
      if (phase === "playing" || paintedPhase !== phase || paintNeeded) {
        draw();
        uiTimer += dt;
        if (uiTimer > 0.15 || paintedPhase !== phase || paintNeeded) {
          uiTimer = 0;
          hud();
        }
        paintNeeded = false;
        paintedPhase = phase;
      }
      raf = requestAnimationFrame(frame);
    }
    Promise.all(
      [
        ["ground", "campaign-terrain-v1.png"],
        ["terrain", "terrain-tiles-v1.webp"],
        ["units", "campaign-units-v2.png"],
        ["icons", "defense-facilities-v2.png"],
        ["weapons", "defense-facilities-v2.png"],
      ].map(
        ([id, name]) =>
          new Promise((resolve) => {
            const im = new Image();
            im.onload = () => {
              images[id] = im;
              resolve();
            };
            im.onerror = () => resolve();
            im.src = "assets/game/" + name;
          }),
      ),
    ).then(() => {
      if (!alive) return;
      if (!resume || !restore()) intro();
    });
    raf = requestAnimationFrame(frame);
    active = {
      inspect: () =>
        s
          ? {
              phase,
              day: s.day,
              dayPhase: s.dayPhase,
              time: s.time,
              gold: s.gold,
              energy: s.energy,
              baseHP: s.base.hp,
              kills: s.kills,
              toSpawn: s.toSpawn,
              remaining: s.remaining,
              nightElapsed: s.nightElapsed,
              spawned: s.spawned || 0,
              nightTotal: s.nightTotal || 0,
              enemies: s.enemies.length,
              threats: s.enemies.slice(0, 800).map((e) => ({
                x: e.x,
                y: e.y,
                type: e.type,
                hp: e.hp,
                spawn: e.spawn ? { ...e.spawn } : null,
              })),
              towers: s.towers
                .filter((t) => t.hp > 0)
                .map((t) => ({
                  x: t.x,
                  y: t.y,
                  type: t.type,
                  level: t.level,
                  hp: t.hp,
                  max: t.max,
                  spent: t.spent,
                  branch: t.branch,
                })),
              camera: { ...camera },
              zoom,
              width,
              height,
              nodes: nodes.map((n) => ({ ...n })),
              planning: planner.inspect(),
              landTool,
              selectedNode: selectedNode
                ? { x: selectedNode.x, y: selectedNode.y }
                : null,
              rebuilds: { flow: flowRebuilds, terrain: terrainRebuilds },
              selectedType,
              selectedTower:
                selectedTower?.hp > 0
                  ? {
                      type: selectedTower.type,
                      level: selectedTower.level,
                      range: Rules.range(
                        selectedTower,
                        s.perk.range,
                        support(selectedTower),
                      ),
                      power: Rules.power(
                        selectedTower,
                        s.perk.damage,
                        support(selectedTower),
                      ),
                    }
                  : null,
              map: {
                width: W,
                height: H,
                id: worldId,
                ore: oreDensity,
                landVersion: s.world?.landVersion || 0,
                land: Object.entries(landCells).map(([index, kind]) => ({
                  ...Land.cell(Number(index)),
                  kind,
                  cost: Land.kinds[kind].cost,
                })),
                blocked: [...terrainCells].map((cell) => ({
                  gx: cell % COLS,
                  gy: Math.floor(cell / COLS),
                })),
              },
              gridMode,
              types: Object.entries(types).map(([id, t]) => ({
                id,
                name: t.name,
                cost: t.cost,
                group: t.group,
              })),
              perks: { ...s.perk },
            }
          : { phase },
      inspectCell: (gx, gy) => ({
        terrainDistance: terrainFlow[gy * COLS + gx],
        distance: flow[gy * COLS + gx],
        land: landCells[gy * COLS + gx] || null,
        buildable: s ? validPlacement(gx, gy, "arrow") : false,
      }),
    };
    return () => {
      snapshot(true);
      clearTimeout(savePending);
      alive = false;
      paletteObserver.disconnect();
      removeEventListener("pagehide", pagehide);
      cancelAnimationFrame(raf);
      releaseSound();
      audio?.close();
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      document.removeEventListener("roam-guide-open", clearMovement);
      removeEventListener("resize", resize);
      removeEventListener("blur", blur);
      active = null;
    };
  }
  window.RoamDefense = {
    mount,
    inspect: () => active?.inspect(),
    inspectCell: (gx, gy) => active?.inspectCell(gx, gy),
  };
})();
