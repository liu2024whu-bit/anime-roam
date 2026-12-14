/* 自动攻击生存游戏：五分钟、十类武器、六格配装、进化与首领。 */
(() => {
  const A = window.Roam,
    { $, $$, esc } = A,
    W = 3600,
    H = 2800,
    TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    rand = (a, b) => a + Math.random() * (b - a);
  const {
    roles,
    specs,
    passives,
    synergies,
    builds,
    roleGroups,
    supports,
    skillIndices,
    resonanceRounds,
    hasSynergy,
    chooseUpgrades,
    evolutionProgress,
    dashDuration,
    settleRun,
    rewardTimedDodge,
    crossedHitbox,
    compactGems,
  } = window.RoamSurvivalRules;
  const Guide = window.RoamSurvivalGuide;
  const Wind = window.RoamReturn;
  const modes = { normal: "标准生存", frenzy: "狂潮挑战", endless: "无尽试炼" };
  const maxCampLevel = 3;
  let assetPromise, active;

  function readCamp() {
    const bank = A.read("survival-meta", {});
    const amount = (value) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
    return {
      crystals: amount(bank.crystals),
      power: Math.min(maxCampLevel, amount(bank.power)),
      vitality: Math.min(maxCampLevel, amount(bank.vitality)),
    };
  }
  function assets() {
    return (
      assetPromise ||
      (assetPromise = Promise.all(
        [
          "ninja",
          "guard",
          "guard-elite",
          "floor",
          "village",
          "forest-arena-v1",
          "painted-icons-v1",
          "weapon-icons-v2",
          "campaign-units-v2",
          "anime-heroes-v1",
          "anime-extra-heroes-v1",
        ].map((name) => {
          const src = A.availableImage(`assets/game/${name}.png`);
          if (!src) return [name, null];
          return new Promise((resolve) => {
            const im = new Image();
            im.onload = () => resolve([name, im]);
            im.onerror = () => resolve([name, null]);
            im.src = src;
          });
        }),
      ).then(Object.fromEntries))
    );
  }
  function makeGround(img) {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const x = c.getContext("2d");
    x.imageSmoothingEnabled = false;
    x.fillStyle = "#284f43";
    x.fillRect(0, 0, W, H);
    if (img.floor)
      for (let yy = 0; yy < H; yy += 48)
        for (let xx = 0; xx < W; xx += 48)
          x.drawImage(img.floor, 32, 192, 16, 16, xx, yy, 48, 48);
    x.globalCompositeOperation = "multiply";
    x.fillStyle = "#467c70";
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = "source-over";
    x.strokeStyle = "#b6c68d25";
    x.lineWidth = 2;
    x.beginPath();
    x.ellipse(W / 2, H / 2, 540, 400, 0, 0, TAU);
    x.stroke();
    for (let i = 0; i < 2600; i++) {
      const px = (i * 719) % W,
        py = (i * 331) % H;
      x.fillStyle = i % 5 ? "#a7bf701b" : "#e1d7a740";
      x.fillRect(px, py, 2, (i % 4) + 2);
    }
    for (let i = 0; i < 55; i++) {
      const px = (i * 613 + 31) % W,
        py = (i * 431 + 27) % H;
      if (img.village && (px < 160 || px > W - 160 || py < 140 || py > H - 140))
        x.drawImage(img.village, 64, 64, 48, 48, px - 20, py - 40, 86, 86);
    }
    if (img["forest-arena-v1"]) x.drawImage(img["forest-arena-v1"], 0, 0, W, H);
    return c;
  }
  function mount(container) {
    // v2 gives existing automatic-mode users the new manual default once.
    // Legacy preferences and every camp/loadout record remain untouched.
    const upgradeMode = A.read("survival-upgrade-mode-v2", null);
    const selectedMode = A.read("survival-mode", "normal");
    if (!["manual", "auto"].includes(upgradeMode))
      A.save("survival-upgrade-mode-v2", "manual");
    let autoBuild = upgradeMode === "auto",
      buildIndex = A.read("survival-build", 0),
      pointerTarget = null,
      supportChoice = A.read("survival-support", "wind");
    let customWeapons = A.read("survival-loadout", null),
      customResonances = A.read("survival-resonance-plan", null),
      guideCleanup,
      closeGuide;
    let alive = true,
      raf,
      images = {},
      ground,
      phase = "loading",
      pendingResult = null,
      role =
        roles.find((r) => r.id === A.routeParams().get("role")) ||
        roles.find((r) => r.id === A.read("survival-role", "kakashi")) ||
        roles[0],
      mode = Object.hasOwn(modes, selectedMode) ? selectedMode : "normal",
      state = null,
      previous = 0,
      selectedUpgrade = [],
      choiceLock = false,
      keys = new Set(),
      stick = { x: 0, y: 0 },
      touchId = null,
      lastSound = 0,
      audio = null,
      muted = true,
      shakeEnabled = window.RoamGameSettings.shakeEnabled(),
      releaseShake;
    function configuredBuild() {
      const base = builds[buildIndex] || builds[0];
      return Array.isArray(customWeapons)
        ? Guide.build(role.weapon, customWeapons, base, customResonances)
        : base;
    }
    function showGuide(editable = true, initialTab = "weapons") {
      const destination = phase,
        preview = destination === "intro",
        returnScroll = overlay.scrollTop,
        triggerId = document.activeElement?.id,
        disclosure = preview ? ".survival-camp" : destination === "paused" ? ".survival-build" : "",
        wasExpanded = disclosure && $(disclosure, overlay)?.open;
      stopMovement();
      phase = "guide";
      showOverlay(true);
      closeGuide = () => {
        guideCleanup?.();
        guideCleanup = null;
        if (destination === "intro") intro();
        else if (destination === "upgrade" || destination === "resonance") {
          if (destination === "upgrade") renderUpgradeChoices();
          else showResonance();
        } else {
          phase = "playing";
          pause();
        }
        if (wasExpanded) $(disclosure, overlay).open = true;
        overlay.scrollTop = returnScroll;
        const returnId =
          destination === "upgrade" || destination === "resonance"
            ? "survival-choice-guide"
            : destination === "intro"
              ? "survival-guide"
              : "survival-build-book";
        const trigger =
          (triggerId && $("#" + CSS.escape(triggerId), overlay)) ||
          $("#" + returnId, overlay);
        if (trigger) {
          trigger.focus({ preventScroll: true });
          const bounds = trigger.getBoundingClientRect(),
            viewport = overlay.getBoundingClientRect();
          if (bounds.top < viewport.top || bounds.bottom > viewport.bottom)
            trigger.scrollIntoView({
              block: "nearest",
              inline: "nearest",
              behavior: "instant",
            });
        }
      };
      guideCleanup = Guide.mount(overlay, {
        role,
        initialTab,
        chosen: editable
          ? configuredBuild().weapons
          : preview ? [role.weapon] : Object.keys(state.weapons),
        resonance: editable || preview
          ? configuredBuild().resonance
          : state.build.resonance,
        state: editable || preview ? null : state,
        skillVisual,
        returnLabel:
          destination === "upgrade"
            ? "返回强化选择"
            : destination === "resonance"
              ? "返回共鸣选择"
              : preview ? "返回角色选择" : "返回暂停页",
        onBack: closeGuide,
        onApply: editable
          ? (chosen, resonance) => {
              customWeapons = chosen;
              A.save("survival-loadout", chosen);
              customResonances = resonance;
              A.save("survival-resonance-plan", resonance);
              closeGuide();
            }
          : null,
      });
    }
    container.innerHTML = `<section class="survival-shell"><canvas id="survival-canvas" tabindex="0" aria-label="忍术无双，自动攻击生存游戏"></canvas><div class="survival-top"><a href="#/arcade" class="game-back">游戏大厅</a><div class="survival-vitals"><div class="life-track"><i id="survival-hp"></i><span id="survival-health">100 / 100</span></div><div class="xp-track"><i id="survival-xp"></i></div></div><strong id="survival-clock">00:00 / 05:00</strong><button id="survival-pause" aria-label="暂停">Ⅱ</button><button id="survival-sound" aria-pressed="false">声音关</button></div><div class="survival-stats"><span id="survival-level">等级 1</span><span id="survival-kills">击破 0</span><span id="survival-combo"></span></div><canvas class="survival-minimap" id="survival-minimap" width="164" height="124" aria-label="战场小地图"></canvas><div class="survival-boss" id="survival-boss" hidden><strong>赤眼守望者</strong><div><i></i></div></div><div class="survival-weapons" id="survival-weapons"></div><div id="survival-banner" class="survival-banner" role="status"></div><div class="survival-bottom"><div class="survival-joystick" id="survival-joystick" aria-label="拖动移动"><i></i></div><div class="survival-actions"><button id="survival-dash">冲刺<span>空格</span></button><button id="survival-ult">奥义<span id="survival-energy">0%</span></button></div></div><div class="survival-overlay" id="survival-overlay"></div></section>`;
    $("#survival-dash").insertAdjacentHTML(
      "beforebegin",
      '<button id="survival-extra" hidden>共鸣<span>Q</span></button>',
    );
    bindAction("#survival-extra", extraSkill);
    $(".survival-shell").insertAdjacentHTML(
      "beforeend",
      '<button id="survival-station" class="survival-station" hidden><strong></strong><span></span></button>',
    );
    bindAction("#survival-station", interactStation);
    const canvas = $("#survival-canvas"),
      ctx = canvas.getContext("2d"),
      minimap = $("#survival-minimap"),
      mini = minimap.getContext("2d"),
      overlay = $("#survival-overlay"),
      stationButton = $("#survival-station");
    const inset = 5, mapWidth = minimap.width - 2 * inset, mapHeight = minimap.height - 2 * inset;
    const mapX = v => inset + v.x * mapWidth / W, mapY = v => inset + v.y * mapHeight / H;
    minimap.title = "点小地图前往花灯或补给点，按方向键接手，右键停下";
    minimap.setAttribute("aria-label", "战场小地图。" + minimap.title);
    function showOverlay(open) {
      overlay.hidden = !open;
      minimap.inert = canvas.inert = open;
    }
    const fontFamily = getComputedStyle(canvas).fontFamily;
    const drawLanterns = window.RoamLanterns.renderer();
    const lampCounter = document.createElement("span");
    lampCounter.id = "survival-lamps";
    lampCounter.hidden = true;
    $(".survival-stats").append(lampCounter);
    const dashButton = $("#survival-dash"), dashLabel = dashButton.querySelector("span");
    const touchControls = matchMedia("(pointer: coarse)");
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const camera = { left: 0, top: 0, zoom: 1 };
    let paintNeeded = true, paintedPhase = "";
    let width = innerWidth,
      height = innerHeight,
      dpr = 1;
    function resize() {
      width = container.clientWidth || innerWidth;
      height = innerHeight;
      dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      paintNeeded = true;
    }
    resize();
    function sound(freq = 480, type = "sine", duration = 0.05, vol = 0.025) {
      if (muted || performance.now() - lastSound < 45) return;
      lastSound = performance.now();
      try {
        audio ||= new AudioContext();
        const o = audio.createOscillator(),
          g = audio.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, audio.currentTime);
        o.frequency.exponentialRampToValueAtTime(
          Math.max(45, freq * 0.55),
          audio.currentTime + duration,
        );
        g.gain.setValueAtTime(vol, audio.currentTime);
        g.gain.exponentialRampToValueAtTime(
          0.001,
          audio.currentTime + duration,
        );
        o.connect(g);
        g.connect(audio.destination);
        o.start();
        o.stop(audio.currentTime + duration);
      } catch {}
    }
    function intro() {
      phase = "intro";
      const allies = [["none", "独自出战"], ["wind", "风柱 · 实弥"], ["serpent", "蛇柱 · 小芭内"]];
      const upgrades = [["camp-power", "power", "力量"], ["camp-health", "vitality", "生命"]];
      const startLabel = () => mode === "endless" ? "开始无尽试炼" : "开始五分钟挑战";
      showOverlay(true);
      overlay.innerHTML = `<div class="survival-intro">
        <a class="survival-intro-back" href="#/arcade">${A.icon("left")} 返回大厅</a>
        <h1 data-title-art="arcade-play">忍术无双</h1>
        <p>躲开包围，攒经验学招式，撑到首领登场。</p>
        <button type="button" id="survival-codex" class="survival-codex-entry"><strong>技能图鉴</strong><span>天赋、进化与搭配</span></button>
        <nav class="survival-work-tabs" aria-label="按作品选择角色">
          ${Object.entries(roleGroups).map(([id, name]) =>
            `<button type="button" data-survival-work="${id}" aria-pressed="${role.work === id}">${name}</button>`).join("")}
        </nav>
        <div class="survival-role-grid" role="group" aria-label="选择角色"></div>
        <div class="survival-support"><span>援护</span>${allies.map(([id, name]) => {
          const support = supports[id];
          const portrait = support ? Guide.rolePortrait({ id, atlas: "anime-extra-heroes-v1", row: support.row, rows: 5 }, "survival-support-portrait") : "";
          return `<button type="button" data-support="${id}" aria-pressed="${supportChoice === id}" title="${support?.text || "不携带援护"}">${portrait}${name}</button>`;
        }).join("")}
        </div>
        <div class="survival-simplify">
          <div>${builds.map((item, index) =>
            `<button type="button" data-build-preset="${index}" aria-pressed="${!Array.isArray(customWeapons) && buildIndex === index}">${item.name}</button>`).join("")}
            <button type="button" id="survival-guide" aria-pressed="${Array.isArray(customWeapons)}">自选搭配</button>
          </div>
          <button type="button" id="survival-auto" aria-pressed="${autoBuild}">${autoBuild ? "自动选技能与放招" : "自己选技能"}</button>
        </div>
        <div class="survival-start-row">
          <div class="survival-mode" role="group" aria-label="挑战模式">
            ${Object.entries(modes).map(([id, name]) =>
              `<button type="button" data-survival-mode="${id}" aria-pressed="${mode === id}">${name}</button>`).join("")}
          </div>
          <button type="button" class="survival-primary" id="survival-start">${startLabel()}</button>
        </div>
        <details class="survival-camp"><summary></summary><div>
          ${upgrades.map(([id]) => `<button type="button" id="${id}"></button>`).join("")}
          <span class="survival-keyboard-help">WASD / 方向键移动 · 空格冲刺，再按折返 · E 奥义 · P 暂停</span>
          <span class="survival-touch-help">左手拖摇杆。冲刺后趁金线还在，再点一下就能折返。</span>
        </div></details>
      </div>`;
      A.mountTitleArt(overlay);
      const roster = $(".survival-role-grid", overlay);
      const startButton = $("#survival-start", overlay);
      const guide = $("#survival-guide", overlay);
      function setSelected(attribute, value) {
        for (const button of $$(`[${attribute}]`, overlay)) {
          button.setAttribute("aria-pressed", String(button.getAttribute(attribute) === String(value)));
        }
      }
      function drawRoster() {
        const entries = roles.filter((entry) => entry.work === role.work);
        roster.className = `survival-role-grid roster-${entries.length}`;
        roster.innerHTML = entries.map((entry) =>
          `<button type="button" data-survival-role="${entry.id}" aria-pressed="${entry.id === role.id}">
            <div class="survival-role-art">${Guide.rolePortrait(entry)}</div>
            <h2>${entry.name}</h2><strong>${entry.skill}</strong><p>${entry.text}</p>
          </button>`).join("");
      }
      drawRoster();
      roster.onclick = (event) => {
        const button = event.target.closest("[data-survival-role]");
        if (!button) return;
        role = roles.find((entry) => entry.id === button.dataset.survivalRole);
        A.save("survival-role", role.id);
        setSelected("data-survival-role", role.id);
      };
      for (const button of $$("[data-survival-work]", overlay)) button.onclick = () => {
        if (role.work === button.dataset.survivalWork) return;
        role = roles.find((entry) => entry.work === button.dataset.survivalWork);
        A.save("survival-role", role.id);
        setSelected("data-survival-work", role.work);
        drawRoster();
        window.RoamPageMotion.reveal(roster, { scope: "panel", distance: 6, duration: 210 });
      };
      for (const button of $$("[data-survival-mode]", overlay)) button.onclick = () => {
        mode = button.dataset.survivalMode;
        A.save("survival-mode", mode);
        setSelected("data-survival-mode", mode);
        startButton.textContent = startLabel();
      };
      for (const button of $$("[data-support]", overlay)) button.onclick = () => {
        supportChoice = button.dataset.support;
        A.save("survival-support", supportChoice);
        setSelected("data-support", supportChoice);
      };
      for (const button of $$("[data-build-preset]", overlay)) button.onclick = () => {
        buildIndex = Number(button.dataset.buildPreset);
        customWeapons = null;
        customResonances = null;
        A.save("survival-loadout", null);
        A.save("survival-resonance-plan", null);
        A.save("survival-build", buildIndex);
        setSelected("data-build-preset", buildIndex);
        guide.setAttribute("aria-pressed", "false");
      };
      startButton.onclick = start;
      $("#survival-codex", overlay).onclick = () => showGuide(false, "talents");
      guide.onclick = () => showGuide();
      $("#survival-auto", overlay).onclick = (event) => {
        autoBuild = !autoBuild;
        A.save("survival-upgrade-mode-v2", autoBuild ? "auto" : "manual");
        event.currentTarget.setAttribute("aria-pressed", String(autoBuild));
        event.currentTarget.textContent = autoBuild ? "自动选技能与放招" : "自己选技能";
      };
      const campLabel = $(".survival-camp summary", overlay);
      function drawCamp(bank) {
        campLabel.textContent = `营地 · ${bank.crystals}晶石`;
        for (const [id, key, label] of upgrades) {
          const button = $("#" + id, overlay);
          button.disabled = bank[key] >= maxCampLevel;
          button.textContent = `${label} ${bank[key]}/${maxCampLevel} · ${button.disabled ? "已升满" : 40 * (bank[key] + 1) + "晶石"}`;
        }
      }
      drawCamp(readCamp());
      for (const [id, key] of upgrades) $("#" + id, overlay).onclick = (event) => {
        const bank = readCamp();
        const cost = 40 * (bank[key] + 1);
        if (bank.crystals < cost) {
          A.toast("挑战中获得的晶石可以用于营地提升。");
          return;
        }
        bank.crystals -= cost;
        bank[key]++;
        A.save("survival-meta", bank);
        drawCamp(bank);
        if (event.currentTarget.disabled) campLabel.focus({ preventScroll: true });
      };
    }
    function interactStation() {
      if (phase !== "playing") return;
      const p = state.player,
        station = state.stations.find((v) => distance(p, v) < 90);
      if (!station) {
        banner("靠近小地图上的泉水、宝箱或传送门后按F");
        return;
      }
      if (station.used >= state.time) {
        banner(
          station.type === "chest"
            ? "这只宝箱已经开启"
            : `${station.type === "heal" ? "泉水" : "裂隙"}恢复中 · ${Math.ceil(station.used - state.time)}秒`,
        );
        return;
      }
      if (station.type === "heal" && p.hp >= p.max) {
        banner("生命已满，受伤再来喝泉水吧");
        return;
      }
      station.used = state.time + (station.type === "heal" ? 60 : 99999);
      if (station.type === "heal") {
        p.hp = Math.min(p.max, p.hp + 55);
        banner("泉水 · 恢复55生命");
      }
      if (station.type === "chest") {
        state.xp += 90;
        state.rerolls++;
        state.energy = 100;
        for (let i = 0; i < 3; i++) spawn("tank");
        banner("遗迹宝箱 · 经验、重选与奥义充能");
      }
      if (station.type === "gate") {
        Wind.cancel(state.wind);
        p.x = W - p.x;
        p.y = H - p.y;
        p.iframes = 2;
        station.used = state.time + 20;
        pointerTarget = null;
        banner("裂隙传送");
      }
      updateStationControl(state, p);
    }
    function start() {
      pendingResult = null;
      lampCounter.hidden = true;
      lampCounter.textContent = "";
      const meta = readCamp();
      state = {
        build: configuredBuild(),
        customBuild: Array.isArray(customWeapons),
        time: 0,
        lanterns: window.RoamLanterns.create(),
        wind: Wind.create(),
        supportAt: 12,
        guardUntil: 0,
        parries: 0,
        dodges: 0,
        companion: supportChoice,
        kills: 0,
        level: 1,
        xp: 0,
        need: 10,
        player: {
          x: W / 2,
          y: H / 2,
          hp: 100 + meta.vitality * 10 + (role.id === "tanjiro" ? 20 : 0),
          max: 100 + meta.vitality * 10 + (role.id === "tanjiro" ? 20 : 0),
          dir: 0,
          iframes: 0,
          dash: 0,
          dashCD: 0,
        },
        weapons: { [role.weapon]: 1 },
        passives: {},
        evolved: new Set(),
        timers: {},
        enemies: [],
        shots: [],
        gems: [],
        effects: [],
        particles: [],
        numbers: [],
        enemyShots: [],
        hazards: [],
        spawn: 0,
        eliteStage: 0,
        resonances: {},
        resonanceStage: 0,
        extraSkill: null,
        extraCD: 0,
        spiritCount: 0,
        chainDepth: 0,
        bossSpawned: false,
        bossStage: 0,
        nextBossAt: 270,
        rerolls: 2,
        ultUntil: 0,
        ultTick: 0,
        clones: [],
        stations: [
          { x: 700, y: 620, type: "heal", used: 0 },
          { x: 2900, y: 660, type: "chest", used: 0 },
          { x: 2850, y: 2130, type: "chest", used: 0 },
          { x: 760, y: 2160, type: "gate", used: 0 },
        ],
        energy: 0,
        shake: 0,
        combo: 0,
        comboUntil: 0,
        damageDone: 0,
        seed: Math.random(),
        metaPower: meta.power * 0.05,
      };
      for (let i = 0; i < 8; i++) spawn("grunt");
      stopMovement();
      $("#survival-extra").hidden = true;
      updateWeapons();
      showResonance();
    }
    function stats() {
      const p = state.passives;
      return {
        power: 1 + (p.damage || 0) * 0.18 + state.metaPower,
        haste: Math.max(
          0.38,
          1 - (p.haste || 0) * 0.09 - (role.id === "kakashi" ? 0.1 : 0),
        ),
        speed: 190 * (1 + (p.speed || 0) * 0.1),
        magnet:
          150 * (1 + (p.magnet || 0) * 0.35 + (role.id === "hei" ? 0.4 : 0)),
        armor: (p.armor || 0) * 2 + (role.id === "giyu" ? 1 : 0),
        crit: 0.08 + (p.luck || 0) * 0.08,
      };
    }
    function banner(text) {
      $("#survival-banner").textContent = text;
      $("#survival-banner").classList.add("show");
      banner.until = performance.now() + 2700;
    }
    function burst(x, y, color, count = 12) {
      for (let i = 0; i < count && state.particles.length < 420; i++) {
        const a = rand(0, TAU),
          v = rand(30, 220);
        state.particles.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          t: rand(0.2, 0.6),
          color,
        });
      }
    }
    function hit(e, value, knock = 0, secondary = false) {
      if (e.hp <= 0) return;
      const critical = Math.random() < stats().crit,
        damage = Math.round(
          value *
            stats().power *
            (critical ? 1.8 : 1) *
            (state.resonances?.phase &&
            state.player.hp < state.player.max * 0.35
              ? 1.4
              : 1),
        );
      e.hp -= damage;
      e.flash = 0.09;
      if (!secondary) {
        if (state.resonances?.poison) {
          e.poison = Math.min(5, (e.poison || 0) + 1);
          e.poisonUntil = state.time + 3;
        }
        if (critical && state.resonances?.echo)
          for (const key in state.timers)
            state.timers[key] = Math.max(0, state.timers[key] - 0.12);
      }
      state.damageDone += damage;
      state.numbers.push({
        x: e.x + rand(-8, 8),
        y: e.y - 22,
        text: String(damage),
        t: 0.7,
        crit: critical,
      });
      if (state.numbers.length > 85) state.numbers.shift();
      if (knock) {
        const a = Math.atan2(e.y - state.player.y, e.x - state.player.x);
        e.x += Math.cos(a) * knock;
        e.y += Math.sin(a) * knock;
      }
      if (e.hp <= 0) {
        state.kills++;
        state.combo++;
        if (state.resonances?.overload && state.chainDepth < 3) {
          state.chainDepth++;
          area(e.x, e.y, 85, 22, "#f3d0a2", 8);
          state.chainDepth--;
        }
        state.comboUntil = state.time + 1.6;
        state.energy = Math.min(
          100,
          state.energy +
            (state.resonances?.twin ? 1.35 : 1) *
              (e.type === "boss"
                ? 30
                : e.type === "elite"
                  ? 18
                  : e.type === "champion"
                    ? 50
                    : 0.95),
        );
        const value =
          e.type === "elite"
            ? 20
            : e.type === "champion"
              ? 45
              : e.type === "boss"
                ? 70
                : 0.75;
        state.gems.push({
          x: e.x,
          y: e.y,
          value,
          chest: value >= 20,
          color: value > 1 ? "#f8d584" : "#61dbd9",
        });
        burst(
          e.x,
          e.y,
          e.type === "boss" ? "#ffca6f" : specs[role.weapon].color,
          e.type === "elite" ? 24 : 7,
        );
        if (e.type === "elite") {
          state.player.hp = Math.min(state.player.max, state.player.hp + 18);
          banner("精英击破 · 生命恢复 · 高额经验");
          sound(760, "triangle", 0.18, 0.08);
        }
        if (e.type === "boss") {
          if (mode === "endless") {
            state.bossSpawned = false;
            state.nextBossAt = state.time + 60;
            state.player.hp = Math.min(state.player.max, state.player.hp + 45);
            banner("首领击破 · 下一轮狂潮开始");
          } else {
            requestFinish("won");
          }
        }
        if (
          (e.slowUntil || 0) > state.time &&
          hasSynergy(state, "碎冰风暴") &&
          state.chainDepth < 2
        ) {
          state.chainDepth++;
          area(e.x, e.y, 85, 25, "#b6edff", 10);
          state.chainDepth--;
        }
        if (e.type === "champion") {
          state.player.hp = Math.min(state.player.max, state.player.hp + 30);
          state.energy = 100;
          banner("阶段首领击破 · 奥义充能完成");
        }
        if (Math.random() < 0.018)
          state.gems.push({
            x: e.x,
            y: e.y,
            value: 0,
            vacuum: true,
            color: "#d7b8ff",
          });
        if (Math.random() < 0.014)
          state.gems.push({
            x: e.x,
            y: e.y,
            value: 0,
            heal: true,
            color: "#ef9d9c",
          });
      }
    }
    function hurt(value, timedAttack = true) {
      const p = state.player;
      if (p.dash > 0) {
        const before = state.energy;
        if (timedAttack && rewardTimedDodge(state)) {
          const gain = Math.ceil(state.energy) - Math.ceil(before);
          state.numbers.push({ x: p.x, y: p.y - 46, text: gain ? `瞬闪 +${gain}%` : "瞬闪", t: 0.95, dodge: true });
          burst(p.x, p.y, "#9af5e1", 7);
          sound(830, "sine", 0.09, 0.025);
        }
        return;
      }
      if (p.iframes > 0) return;
      if (
        role.id === "giyu" &&
        (state.guardUntil <= state.time || state.ultUntil > state.time)
      ) {
        state.guardUntil = state.time + 12;
        state.parries++;
        p.iframes = 0.7;
        burst(p.x, p.y, "#c6eeff", 16);
        area(p.x, p.y, 90, 12, "#a5deef", 15);
        return;
      }
      p.hp -= Math.max(
        1,
        value -
          stats().armor -
          (state.resonances?.bastion && p.hp < p.max * 0.35 ? 3 : 0),
      );
      p.iframes = state.resonances?.phase ? 1 : 0.65;
      state.shake = 8;
      burst(p.x, p.y, "#ff9182", 12);
      sound(110, "sawtooth", 0.12, 0.04);
      if (p.hp <= 0) requestFinish("defeated");
    }
    function spawn(type, kind = "") {
      const p = state.player,
        a = rand(0, TAU),
        r = Math.min(Math.max(width, height) * 0.45, 540) + 40;
      const multiplier = mode === "frenzy" ? 1.65 : 1;
      let hp =
        (type === "tank"
          ? 70
          : type === "runner"
            ? 15
            : type === "ranger"
              ? 28
              : type === "elite"
                ? 220 + state.time
                : type === "boss"
                  ? 4200
                  : type === "champion"
                    ? 350 + state.time * 3
                    : 20) *
        (1 + state.time / 190) *
        multiplier;
      if (type === "boss")
        hp = (6000 + Math.max(0, state.time - 270) * 14) * multiplier;
      state.enemies.push({
        x: clamp(p.x + Math.cos(a) * r, 40, W - 40),
        y: clamp(p.y + Math.sin(a) * r, 40, H - 40),
        hp,
        max: hp,
        type,
        kind,
        r:
          type === "boss"
            ? 37
            : type === "champion"
              ? 30
              : type === "elite"
                ? 24
                : type === "tank"
                  ? 17
                  : 12,
        speed:
          (type === "runner"
            ? 120
            : type === "tank"
              ? 42
              : type === "ranger"
                ? 60
                : type === "boss"
                  ? 58
                  : type === "champion"
                    ? kind === "hunter"
                      ? 105
                      : 52
                    : 62) +
          state.time * 0.08,
        phase: rand(0, 5),
        flash: 0,
        cooldown: rand(2, 5),
        ticks: {},
      });
    }
    function nearest() {
      let result,
        best = Infinity;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const d = distance(e, state.player);
        if (d < best) {
          best = d;
          result = e;
        }
      }
      return result;
    }
    function area(x, y, r, damage, color, knock = 16) {
      state.effects.push({
        type: "circle",
        x,
        y,
        r,
        t: 0.35,
        max: 0.35,
        color,
      });
      for (const e of state.enemies)
        if (e.hp > 0 && distance(e, { x, y }) < r + e.r) hit(e, damage, knock);
    }
    function fireWeapon(name, level) {
      const s = state,
        p = s.player,
        target = nearest();
      if (!target) return;
      if (s.resonances?.spirit && ++s.spiritCount % 8 === 0)
        area(p.x, p.y, 180, 70, "#b7f0d3", 30);
      const evo = s.evolved.has(name),
        a = Math.atan2(target.y - p.y, target.x - p.x);
      if (name === "lightning") {
        let last = p,
          used = new Set();
        for (let i = 0; i < level + 1 + (evo ? 4 : 0); i++) {
          let next,
            best = i ? 220 : 360 + (evo ? 70 : 0);
          for (const e of s.enemies) {
            const d = distance(last, e);
            if (e.hp > 0 && !used.has(e) && d < best) {
              next = e;
              best = d;
            }
          }
          if (!next) break;
          used.add(next);
          s.effects.push({
            type: "line",
            x: last.x,
            y: last.y,
            tx: next.x,
            ty: next.y,
            t: 0.18,
            max: 0.18,
            color: "#b2d8ff",
          });
          hit(next, 15 + level * 5, evo ? 10 : 2);
          if (hasSynergy(s, "雷水共鸣")) next.slowUntil = s.time + 1.5;
          last = next;
        }
        sound(360, "triangle", 0.045, 0.018);
      }
      if (name === "kunai") {
        const count =
          2 + level + (evo ? 4 : 0) + (s.resonances?.thousand ? 2 : 0);
        for (let i = 0; i < count; i++) {
          const angle = a + (i - (count - 1) / 2) * 0.15;
          s.shots.push({
            x: p.x,
            y: p.y,
            vx: Math.cos(angle) * 560,
            vy: Math.sin(angle) * 560,
            t: 1.5,
            damage: 10 + level * 3,
            pierce: level > 2 ? 2 : 1,
            seen: new Set(),
            color: "#eeddaf",
            r: 4,
          });
        }
      }
      if (name === "water") {
        s.effects.push({
          type: "arc",
          x: p.x,
          y: p.y,
          a,
          r: 95 + level * 14 + (evo ? 80 : 0),
          t: 0.35,
          max: 0.35,
          color: "#76e6ff",
        });
        for (const e of s.enemies) {
          const d = distance(e, p),
            angle = Math.atan2(e.y - p.y, e.x - p.x),
            diff = Math.atan2(Math.sin(angle - a), Math.cos(angle - a));
          if (
            d < 120 + level * 14 + (evo ? 80 : 0) &&
            Math.abs(diff) < (evo ? Math.PI : 1.6)
          )
            hit(e, 28 + level * 11, 38);
        }
        sound(280, "sine", 0.08, 0.025);
      }
      if (name === "fire")
        s.hazards.push({
          x: p.x,
          y: p.y,
          r: (55 + level * 10) * (evo ? 1.7 : 1),
          t: 3 + level * 0.3 + (evo ? 3 : 0),
          tick: 0,
          damage: 8 + level * 4,
          type: "fire",
          color: "#ffb16c",
        });
      if (name === "meteor") {
        for (let i = 0; i < (evo ? 4 : 1 + Math.floor(level / 3)); i++) {
          const e =
            s.enemies[Math.floor(Math.random() * s.enemies.length)] || target;
          s.hazards.push({
            x: e.x,
            y: e.y,
            r: 80 + level * 13,
            t: 0.65,
            tick: 0,
            damage: (50 + level * 20) * (evo ? 1.5 : 1),
            type: "meteor",
            color: "#cab2ff",
          });
        }
      }
      if (name === "shuriken") {
        for (
          let i = 0;
          i <
          (evo ? 4 : 1 + Math.floor(level / 2)) +
            (s.resonances?.thousand ? 2 : 0);
          i++
        ) {
          const angle = a + (i - Math.floor(level / 2) / 2) * 0.35;
          s.shots.push({
            x: p.x,
            y: p.y,
            vx: Math.cos(angle) * 340,
            vy: Math.sin(angle) * 340,
            t: 2.6,
            age: 0,
            returning: true,
            damage: 14 + level * 6,
            pierce: 30,
            seen: new Set(),
            color: "#b2e9ce",
            r: 10,
          });
        }
      }
      if (name === "ice") {
        const count =
          6 + level * 2 + (evo ? 8 : 0) + (s.resonances?.thousand ? 4 : 0);
        for (let i = 0; i < count; i++) {
          const angle = (i * TAU) / count;
          s.shots.push({
            x: p.x,
            y: p.y,
            vx: Math.cos(angle) * 290,
            vy: Math.sin(angle) * 290,
            t: 1.6,
            damage: 10 + level * 5,
            pierce: evo ? 5 : 2,
            seen: new Set(),
            color: "#b4f3ff",
            r: 6,
            ice: true,
          });
        }
        s.effects.push({
          type: "circle",
          x: p.x,
          y: p.y,
          r: 120 + level * 15,
          t: 0.45,
          max: 0.45,
          color: "#b4f3ff",
        });
      }
      if (name === "clone") {
        const count = evo ? 5 : Math.min(3, 1 + Math.floor(level / 2));
        for (let i = 0; i < count; i++) {
          const angle = (i * TAU) / count;
          s.clones.push({
            x: p.x + Math.cos(angle) * 90,
            y: p.y + Math.sin(angle) * 90,
            until: s.time + 4 + level,
            timer: 0,
            level,
            angle,
          });
        }
        if (s.clones.length > 8) s.clones.splice(0, s.clones.length - 8);
      }
      if (name === "vortex")
        s.hazards.push({
          x: target.x,
          y: target.y,
          r: 90 + level * 14 + (evo ? 55 : 0),
          t: 2.5 + level * 0.3,
          tick: 0,
          damage: 5 + level * 3,
          type: "vortex",
          color: "#b994f6",
        });
    }
    function skillVisual(id) {
      const i = skillIndices[id] ?? 15;
      return `<span class="skill-icon" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%" aria-hidden="true"></span>`;
    }
    function skillImage(index, x, y, size, angle = 0, alpha = 1) {
      const im = images["weapon-icons-v2"];
      if (!im) return;
      const cell = im.width / 4;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.drawImage(
        im,
        (index % 4) * cell,
        Math.floor(index / 4) * cell,
        cell,
        cell,
        -size / 2,
        -size / 2,
        size,
        size,
      );
      ctx.restore();
    }
    function updateWeapons() {
      if (!state) return;
      $("#survival-weapons").innerHTML = Object.entries(state.weapons)
        .map(
          ([name, level]) =>
            `<span style="--weapon:${specs[name].color}" title="${specs[name].name}">${skillVisual(name)}${state.evolved.has(name) ? "进化" : "Lv." + level}</span>`,
        )
        .join("");
    }
    function choices() {
      const options = [];
      for (const [id, spec] of Object.entries(specs)) {
        const level = state.weapons[id] || 0;
        if (
          autoBuild &&
          state.customBuild &&
          !level &&
          !state.build.weapons.includes(id)
        )
          continue;
        if (level < 5 && (level || Object.keys(state.weapons).length < 6))
          options.push({
            kind: "weapon",
            id,
            title: spec.name,
            text: level ? spec.text : "获得新武器：" + spec.text,
            badge: level ? "Lv." + level + " → " + (level + 1) : "新武器",
            mark: spec.mark,
            color: spec.color,
          });
        else if (
          level >= 5 &&
          !state.evolved.has(id) &&
          (state.passives[spec.pair] || 0) >= 2
        )
          options.push({
            kind: "evolve",
            id,
            title: spec.evo,
            text: "突破形态，扩大攻击范围并强化清场能力。",
            badge: "武器进化",
            mark: spec.mark,
            color: spec.color,
          });
      }
      for (const [id, spec] of Object.entries(passives))
        if ((state.passives[id] || 0) < 5)
          options.push({
            kind: "passive",
            id,
            title: spec.name,
            text: spec.text,
            badge: "强化 " + ((state.passives[id] || 0) + 1),
            mark: "＋",
            color: "#c5db9a",
          });
      if (!options.length)
        options.push({
          kind: "heal",
          id: "heal",
          title: "恢复",
          text: "恢复40点生命。",
          badge: "补给",
          mark: "＋",
          color: "#a3e9a0",
        });
      return options;
    }
    function levelUp() {
      phase = "upgrade";
      const options = choices();
      selectedUpgrade = autoBuild ? options : chooseUpgrades(options, state);
      if (autoBuild) {
        const b = state.build,
          score = (c) =>
            c.kind === "evolve"
              ? 500
              : c.kind === "passive" &&
                  c.id === "health" &&
                  state.player.hp < state.player.max * 0.55
                ? 400
                : c.kind === "passive" &&
                    c.id === "regen" &&
                    state.player.hp < state.player.max * 0.75
                  ? 300
                  : c.kind === "weapon" && b.weapons.includes(c.id)
                    ? 120 +
                      (state.weapons[c.id] || 0) * 8 -
                      b.weapons.indexOf(c.id) * 3
                    : c.kind === "passive" &&
                        Object.entries(state.weapons).some(
                          ([id, lv]) =>
                            lv >= 3 &&
                            specs[id].pair === c.id &&
                            (state.passives[c.id] || 0) < 2,
                        )
                      ? 220
                      : c.kind === "passive" && b.passives.includes(c.id)
                        ? 110 - b.passives.indexOf(c.id) * 3
                        : c.kind === "weapon"
                          ? -30
                          : 30;
        const ranked = selectedUpgrade
          .map((c, i) => ({ i, score: score(c) }))
          .sort((a, b) => b.score - a.score);
        choiceLock = false;
        upgrade(ranked[0].i);
        if (state.level % 5 === 0)
          banner("流派成长 · " + b.name + " · 等级" + state.level);
        return;
      }
      renderUpgradeChoices();
    }
    function upgradeCard(option, index) {
      const path = evolutionProgress(state, option);
      const clue = path ? (path.level >= 5 && path.talent >= 2
        ? `选择后解锁「${path.evolution}」`
        : `进化进度 · 武器 ${Math.min(path.level, 5)}/5 · ${path.pair} ${Math.min(path.talent, 2)}/2`) : "";
      return `<button data-upgrade="${index}" style="--choice:${option.color}">
        <span>${option.badge}</span>${skillVisual(option.id)}<h3>${option.title}</h3><p>${option.text}</p>
        ${clue ? `<small class="survival-upgrade-path">${clue}</small>` : ""}<strong>${index + 1}</strong>
      </button>`;
    }
    function renderUpgradeChoices(moveFocus = false) {
      phase = "upgrade";
      showOverlay(true);
      const remaining = choices().length > selectedUpgrade.length;
      overlay.innerHTML = `<div class="survival-upgrade"><h2>等级 ${state.level} · 选一个强化</h2><p>最多携带六种武器。武器5级 + 对应天赋2级，可选择进化。</p><div class="survival-choice-grid">${selectedUpgrade.map(upgradeCard).join("")}</div><div class="survival-choice-actions"><button id="survival-reroll" class="survival-reroll" ${state.rerolls && remaining ? "" : "disabled"}>重选 ${state.rerolls}</button><button id="survival-choice-guide" class="survival-choice-guide">进化手册</button></div><p class="evolution-help">当前组合：${synergies(state).join(" / ") || "将两种武器升至3级，激活雷水共鸣、赤金环、碎冰风暴等组合效果。"}</p></div>`;
      $("#survival-choice-guide").onclick = () => showGuide(false);
      $$("[data-upgrade]").forEach(
        (b) => (b.onclick = () => upgrade(+b.dataset.upgrade)),
      );
      $("#survival-reroll").onclick = () => {
        if (!state.rerolls || choiceLock) return;
        const next = chooseUpgrades(choices(), state, selectedUpgrade);
        if (next === selectedUpgrade) return;
        selectedUpgrade = next;
        state.rerolls--;
        renderUpgradeChoices(true);
      };
      if (moveFocus) $("[data-upgrade='0']", overlay)?.focus({ preventScroll: true });
      choiceLock = true;
      setTimeout(() => (choiceLock = false), 180);
    }
    function upgrade(index) {
      if (phase !== "upgrade" || choiceLock || !selectedUpgrade[index]) return;
      const c = selectedUpgrade[index];
      if (c.kind === "weapon")
        state.weapons[c.id] = (state.weapons[c.id] || 0) + 1;
      else if (c.kind === "evolve") {
        state.evolved.add(c.id);
        banner("进化完成 · " + c.title);
        burst(state.player.x, state.player.y, c.color, 60);
      } else if (c.kind === "passive") {
        state.passives[c.id] = (state.passives[c.id] || 0) + 1;
        if (c.id === "health") {
          state.player.max += 25;
          state.player.hp = Math.min(state.player.max, state.player.hp + 25);
        }
      } else state.player.hp = Math.min(state.player.max, state.player.hp + 40);
      updateWeapons();
      showOverlay(false);
      phase = "playing";
      sound(720, "sine", 0.15, 0.05);
      canvas.focus();
    }
    function startReturn() {
      pointerTarget = null;
      sound(480, "sine", 0.14);
    }
    function dash() {
      if (phase !== "playing" || state.wind.flight) return;
      if (Wind.request(state)) return startReturn();
      if (state.player.dashCD > 0 || state.player.dash > 0) return;
      Wind.mark(state);
      state.player.dodgeReady = state.player.iframes <= 0;
      state.player.dashX = state.player.x;
      state.player.dashY = state.player.y;
      state.player.dash = dashDuration;
      if (role.id === "obito")
        state.player.iframes = Math.max(state.player.iframes, 0.65);
      state.player.dashCD = state.resonances?.flash ? 1.5 : 2.3;
      burst(state.player.x, state.player.y, role.color, 12);
      if (state.resonances?.flash)
        area(state.player.x, state.player.y, 150, 45, "#fff0a8", 30);
      sound(180, "triangle", 0.1, 0.025);
    }
    let resonanceOptions = [];
    function showResonance() {
      phase = "resonance";
      const round = state.resonanceStage;
      resonanceOptions = resonanceRounds[round];
      if (autoBuild) {
        const desired = state.build.resonance[round],
          i = Math.max(
            0,
            resonanceOptions.findIndex((c) => c.id === desired),
          );
        chooseResonance(i);
        return;
      }
      showOverlay(true);
      const title = round === 0
        ? "选一个开局共鸣"
        : `第${round + 1}轮共鸣 · ${round === 1 ? "主动技能" : "构筑特性"}`;
      const prompt = round === 0
        ? "选好第一项能力，再进入战斗"
        : "把其他流派的能力，接进你的技能组合";
      overlay.innerHTML = `<div class="survival-upgrade"><h2>${title}</h2><p>${prompt}</p><div class="survival-choice-grid">${resonanceOptions.map((c, i) => `<button data-resonance="${i}" style="--choice:#d7c1fc"><span>${round === 1 ? "Q技能" : "常驻共鸣"}</span>${skillVisual(c.id)}<h3>${c.title}</h3><p>${c.text}</p><strong>${i + 1}</strong></button>`).join("")}</div><div class="survival-choice-actions"><button id="survival-choice-guide" class="survival-choice-guide">进化手册</button></div></div>`;
      $("#survival-choice-guide").onclick = () => showGuide(false);
      $$("[data-resonance]").forEach(
        (b) => (b.onclick = () => chooseResonance(+b.dataset.resonance)),
      );
      overlay.scrollTop = 0;
      $("[data-resonance]").focus({ preventScroll: true });
    }
    function chooseResonance(i) {
      if (phase !== "resonance" || !resonanceOptions[i]) return;
      const choice = resonanceOptions[i];
      state.resonances[choice.id] = true;
      if (state.resonanceStage === 1) {
        state.extraSkill = choice.id;
        $("#survival-extra").hidden = false;
        $("#survival-extra").innerHTML =
          choice.title + "<span>Q · 就绪</span>";
      }
      state.resonanceStage++;
      showOverlay(false);
      phase = "playing";
      banner("共鸣生效 · " + choice.title);
      canvas.focus();
    }
    function extraSkill() {
      if (phase !== "playing" || !state.extraSkill || state.extraCD > 0) return;
      const s = state,
        p = s.player,
        target = nearest() || p;
      if (s.extraSkill === "gravity") {
        s.hazards.push({
          x: target.x,
          y: target.y,
          r: 230,
          t: 5,
          tick: 0,
          damage: 25,
          type: "vortex",
          color: "#c69eff",
        });
        s.extraCD = 14;
      }
      if (s.extraSkill === "mirrors") {
        for (let i = 0; i < 4; i++)
          s.clones.push({
            x: p.x + Math.cos((i * TAU) / 4) * 100,
            y: p.y + Math.sin((i * TAU) / 4) * 100,
            until: s.time + 8,
            timer: 0,
            level: 5,
            angle: (i * TAU) / 4,
          });
        s.extraCD = 18;
      }
      if (s.extraSkill === "sanctuary") {
        s.hazards.push({
          x: p.x,
          y: p.y,
          r: 240,
          t: 5,
          tick: 0,
          damage: 45,
          type: "fire",
          color: "#ffce8a",
        });
        p.iframes = 2;
        s.enemyShots = [];
        s.extraCD = 16;
      }
      burst(p.x, p.y, "#e6caff", 35);
      sound(140, "triangle", 0.2, 0.045);
    }
    function updateStationControl(s, p) {
      const nearby = s.stations.find(
        (station) => station.used < s.time && distance(p, station) < 90,
      );
      stationButton.hidden = phase !== "playing" || !nearby;
      if (nearby && stationButton.dataset.kind !== nearby.type) {
        const info = {
          heal: ["泉水 · 治疗", "恢复55生命 · F", "使用泉水恢复55生命"],
          chest: [
            "遗迹宝箱",
            "开箱迎敌 · F",
            "获得经验、重选和奥义充能，并引来3名重甲敌人",
          ],
          gate: ["裂隙传送", "前往对侧 · F", "传送到地图对侧，获得短暂保护"],
        }[nearby.type];
        stationButton.dataset.kind = nearby.type;
        stationButton.querySelector("strong").textContent = info[0];
        stationButton.querySelector("span").textContent = info[1];
        stationButton.setAttribute("aria-label", info[2]);
        stationButton.title = info[2];
      }
    }
    function extraAttacks(dt) {
      const s = state,
        p = s.player;
      s.extraCD = Math.max(0, s.extraCD - dt);
      if (s.time >= s.supportAt) {
        s.supportAt = s.time + (supportChoice === "serpent" ? 20 : 24);
        if (supportChoice === "wind") {
          fireWeapon("shuriken", 2);
          area(p.x, p.y, 170, 35 + s.level * 2, "#c3e9c5", 35);
        }
        if (supportChoice === "serpent") {
          for (let i = 0; i < 3; i++) {
            const target = nearest();
            if (target) {
              const a =
                Math.atan2(target.y - p.y, target.x - p.x) + (i - 1) * 0.3;
              s.shots.push({
                x: p.x,
                y: p.y,
                vx: Math.cos(a) * 340,
                vy: Math.sin(a) * 340,
                t: 2.4,
                damage: 30 + s.level * 2,
                pierce: 2,
                seen: new Set(),
                color: "#d9ecc2",
                r: 5,
                serpent: true,
                target,
              });
            }
          }
        }
      }
      if (role.id === "wuxian" && s.time >= (s.metalAt || 8)) {
        s.metalAt = s.time + 8;
        fireWeapon("kunai", Math.min(5, 1 + Math.floor(s.level / 5)));
      }

      if (
        s.resonanceStage < 4 &&
        s.time >= [0, 60, 140, 220][s.resonanceStage] &&
        phase === "playing"
      ) {
        showResonance();
        return;
      }
      if (s.ultUntil > s.time) {
        s.ultTick -= dt;
        const tier = 1 + (s.level >= 9 ? 1 : 0) + (s.level >= 18 ? 1 : 0);
        if (s.ultTick <= 0) {
          s.ultTick = role.id === "kakashi" ? 0.2 : 0.38;
          if (role.id === "kakashi") {
            fireWeapon("lightning", 5 + tier);
            if (tier === 3) {
              const target = nearest();
              if (target)
                s.hazards.push({
                  x: target.x,
                  y: target.y,
                  r: 150,
                  t: 0.5,
                  tick: 0,
                  damage: 30,
                  type: "vortex",
                  color: "#afb8ff",
                });
            }
          }
          if (role.ult === "metal") {
            const a = s.time * 6;
            for (let i = 0; i < 6 + tier; i++) {
              const aa = a + (i * TAU) / (6 + tier);
              s.shots.push({
                x: p.x,
                y: p.y,
                vx: Math.cos(aa) * 450,
                vy: Math.sin(aa) * 450,
                t: 1.1,
                damage: 35 + tier * 15,
                pierce: 8,
                seen: new Set(),
                color: "#b8ffdd",
                r: 6,
              });
            }
          }
          if (role.ult === "water") {
            fireWeapon("water", 5 + tier);
            if (tier === 3)
              s.hazards.push({
                x: p.x,
                y: p.y,
                r: 160,
                t: 1.3,
                tick: 0,
                damage: 32,
                type: "fire",
                color: "#ffd48f",
              });
          }
          if (role.ult === "calm") {
            fireWeapon("water", 4 + tier);
            s.enemyShots = s.enemyShots.filter(
              (b) => distance(b, p) > 240 + tier * 25,
            );
            for (const e of s.enemies)
              if (distance(e, p) < 180 + tier * 20) e.slowUntil = s.time + 0.65;
          }
          if (role.ult === "void" || role.ult === "forest") {
            const t = nearest() || p;
            s.hazards.push({
              x: t.x,
              y: t.y,
              r: role.ult === "forest" ? 170 : 210,
              t: 1.05,
              tick: 0,
              damage: 20 + tier * 10,
              type: "vortex",
              color: role.color,
              wood: role.ult === "forest",
            });
            if (role.ult === "forest") {
              p.hp = Math.min(p.max, p.hp + 1.5);
              for (const e of s.enemies)
                if (distance(e, t) < 190) e.slowUntil = s.time + 1;
            }
          }
        }
      }
      for (const clone of s.clones) {
        clone.timer -= dt;
        clone.x +=
          (p.x + Math.cos(clone.angle + s.time * 0.3) * 110 - clone.x) * dt * 2;
        clone.y +=
          (p.y + Math.sin(clone.angle + s.time * 0.3) * 110 - clone.y) * dt * 2;
        if (clone.timer <= 0) {
          clone.timer = 0.65;
          const target = nearest();
          if (target) {
            const a = Math.atan2(target.y - clone.y, target.x - clone.x),
              count = hasSynergy(s, "影刃齐发") ? 3 : 1;
            for (let i = 0; i < count; i++)
              s.shots.push({
                x: clone.x,
                y: clone.y,
                vx: Math.cos(a + (i - (count - 1) / 2) * 0.18) * 430,
                vy: Math.sin(a + (i - (count - 1) / 2) * 0.18) * 430,
                t: 1.8,
                damage: 13 + clone.level * 5,
                pierce: 2,
                seen: new Set(),
                color: "#d1bfff",
                r: 4,
              });
          }
        }
      }
      s.clones = s.clones.filter((c) => c.until > s.time);
      for (const e of s.enemies) {
        if (e.hp <= 0) continue;
        if ((e.burnUntil || 0) > s.time) {
          e.burnTick = (e.burnTick || 0) - dt;
          if (e.burnTick <= 0) {
            e.burnTick = 0.5;
            hit(e, 8, 0);
          }
        }
        if ((e.poisonUntil || 0) > s.time) {
          e.poisonTick = (e.poisonTick || 0) - dt;
          if (e.poisonTick <= 0) {
            e.poisonTick = 0.65;
            hit(e, Math.min(5, e.poison || 0) * 3, 0, true);
          }
        }
      }
      if (s.resonances.bastion && p.hp < p.max * 0.35)
        p.hp = Math.min(p.max, p.hp + 2 * dt);
      for (const shot of s.shots)
        if (shot.returning) {
          shot.age += dt;
          if (shot.age > 1.1) {
            if (!shot.turned) {
              shot.seen.clear();
              shot.turned = true;
            }
            const d = distance(shot, p) || 1;
            shot.vx = ((p.x - shot.x) / d) * 440;
            shot.vy = ((p.y - shot.y) / d) * 440;
            if (d < 18) shot.t = 0;
          }
        }
    }
    function ultimate() {
      if (phase !== "playing" || state.energy < 100) return;
      const tier = 1 + (state.level >= 9 ? 1 : 0) + (state.level >= 18 ? 1 : 0);
      state.energy = 0;
      state.ultUntil =
        state.time + (4 + tier * 2) * (state.resonances?.twin ? 1.5 : 1);
      state.ultTick = 0;
      state.player.iframes = 1.2;
      state.shake = 12;
      state.enemyShots = [];
      if (role.ult === "metal") {
        state.gems.forEach((g) => (g.pull = true));
        for (let i = 0; i < 12 + tier * 6; i++) {
          const a = (i * TAU) / (12 + tier * 6);
          state.shots.push({
            x: state.player.x,
            y: state.player.y,
            vx: Math.cos(a) * 460,
            vy: Math.sin(a) * 460,
            t: 2,
            damage: 45 + tier * 20,
            pierce: 15,
            seen: new Set(),
            color: "#a6fbd1",
            r: 6,
          });
        }
      } else if (role.ult === "water") {
        state.player.hp = Math.min(
          state.player.max,
          state.player.hp + 15 * tier,
        );
        area(
          state.player.x,
          state.player.y,
          260 + tier * 60,
          100 + tier * 65,
          tier === 3 ? "#ffca7f" : role.color,
          65,
        );
      } else {
        area(
          state.player.x,
          state.player.y,
          350 + tier * 75,
          90 + tier * 60,
          role.color,
          45,
        );
      }
      banner("奥义 " + tier + "阶 · " + role.ultNames[tier - 1]);
      sound(70, "sawtooth", 0.35, 0.08);
    }
    function requestFinish(outcome) {
      if (pendingResult !== null || phase === "won" || phase === "lost") return;
      pendingResult = outcome;
      phase = "ending";
    }
    function finish(outcome) {
      if (phase === "won" || phase === "lost") return;
      pendingResult = null;
      phase = outcome === "won" ? "won" : "lost";
      const { earned, score, best, improved, record } = settleRun(
        state, outcome, mode, role.name, A.read("survival-record", null),
      );
      if (earned) {
        const bank = readCamp();
        bank.crystals += earned;
        A.save("survival-meta", bank);
      }
      if (improved) A.save("survival-record", record);
      stopMovement();
      showOverlay(true);
      const title = { won: "清场完成", defeated: "挑战结束", retired: "本局已结算" }[outcome];
      const minutes = Math.floor(state.time / 60);
      const seconds = String(Math.floor(state.time % 60)).padStart(2, "0");
      const scoreText = !best ? "" : improved ? `新纪录 ${score} 分` : `${score} 分 · 最高 ${best.score} 分`;
      const weapons = Object.entries(state.weapons).map(([key, level]) =>
        `${specs[key].name} ${state.evolved.has(key) ? "· 进化" : "Lv." + level}`,
      ).join(" / ");
      overlay.innerHTML = `<section class="survival-result${improved ? " is-record" : ""}" aria-labelledby="survival-result-title">
        <h1 id="survival-result-title" tabindex="-1">${title}</h1>
        <p class="survival-result-meta"><span>${role.name} · ${modes[mode]}</span>${scoreText ? `<span>${scoreText}</span>` : ""}</p>
        <div class="survival-result-grid">
          <div><strong>${minutes}:${seconds}</strong><span>生存时间</span></div>
          <div><strong>${state.kills}</strong><span>击破</span></div>
          <div><strong>${state.level}</strong><span>等级</span></div>
          <div><strong>+${earned}</strong><span>晶石</span></div>
        </div>
        <div class="result-actions"><button class="survival-primary" id="survival-again">再来一局</button><button id="survival-select">选择角色</button><a href="#/arcade">返回大厅</a></div>
        <details class="survival-result-weapons"><summary>本局招式</summary><p>${weapons}</p><p>瞬闪 ${state.dodges} 次 · 集齐花灯 ${state.lanterns.completed} 轮</p>
          ${state.wind.trips ? `<p>回风折返 ${state.wind.trips} 次，减速 ${state.wind.slowed} 个敌人</p>` : ""}
        </details>
      </section>`;
      overlay.scrollTop = 0;
      $("#survival-again").onclick = start;
      $("#survival-select").onclick = intro;
      $("#survival-result-title").focus({ preventScroll: true });
      window.RoamPageMotion.reveal(overlay.firstElementChild, { scope: "panel", distance: 8, duration: 240 });
    }
    function pause() {
      if (!["playing", "paused"].includes(phase)) return;
      if (phase === "paused") {
        phase = "playing";
        showOverlay(false);
        canvas.focus();
        return;
      }
      phase = "paused";
      stopMovement();
      showOverlay(true);
      overlay.scrollTop = 0;
      overlay.innerHTML = `<div class="survival-pause"><h1>稍作休息</h1><p>冲刺结束后 1.2 秒内再按一次，就能折返，收回沿途经验并让敌人减速。折返后，下次冲刺要多等 1 秒。恰好闪开攻击，就能免去这 1 秒，还能攒 12% 奥义。${state.dodges ? "本局瞬闪 " + state.dodges + " 次。" : ""}</p><button id="survival-resume" class="survival-primary">继续挑战</button><button id="survival-build-book">技能图鉴</button><details class="survival-build"><summary>查看配装、共鸣与进化</summary>${Object.entries(
        state.weapons,
      )
        .map(
          ([id, level]) =>
            `<p><strong>${specs[id].name} ${state.evolved.has(id) ? "· 已进化" : "Lv." + level}</strong><span>进化：武器5级 + ${passives[specs[id].pair].name}2级（当前${state.passives[specs[id].pair] || 0}）</span></p>`,
        )
        .join("")}<p>共鸣：${
        resonanceRounds
          .flat()
          .filter((c) => state.resonances[c.id])
          .map((c) => c.title)
          .join(" / ") || "尚未选择"
      }</p><p>组合：${synergies(state).join(" / ") || "尚未激活"}</p><p>伤害倍率 ${stats().power.toFixed(2)} · 冷却倍率 ${stats().haste.toFixed(2)} · 暴击 ${Math.round(stats().crit * 100)}%</p></details><button id="survival-restart">重新开始</button><button id="survival-cashout">结束并结算</button><button id="survival-shake">屏幕震动：${shakeEnabled ? "开" : "关"}</button><a href="#/arcade">返回游戏大厅</a></div>`;
      $("#survival-resume").onclick = pause;
      $("#survival-build-book").onclick = () => showGuide(false);
      $("#survival-restart").onclick = start;
      $("#survival-cashout").onclick = () => requestFinish("retired");
      releaseShake?.();
      releaseShake = window.RoamGameSettings.bindShake(
        $("#survival-shake"),
        (enabled) => (shakeEnabled = enabled),
      );
      $("#survival-resume").focus({ preventScroll: true });
    }
    function updateLanterns(s, p) {
      const action = window.RoamLanterns.step(s, W, H);
      if (action === "start") banner("十二秒内点亮三盏灯，收回全场经验");
      if (action === "lit" || action === "complete") {
        burst(p.x, p.y, "#ffda85", 14);
        sound(action === "complete" ? 960 : 730, "sine", 0.14);
      }
      if (action === "complete") {
        s.effects.push({ type: "circle", x: p.x, y: p.y, t: 0.5, max: 0.5, r: 122, color: "#ffe78d" });
        banner("三灯齐明 · 经验飞来，冲刺已就绪");
      }
      if (!action) return;
      const points = s.lanterns.points;
      lampCounter.hidden = !points.length;
      lampCounter.textContent = points.length ? `花灯 ${points.filter((point) => point.lit).length}/3` : "";
    }
    function movePlayer(s, p, speed, dt) {
      if (Wind.advance(s)) {
        if (s.wind.ripple) {
          const count = s.wind.ripple.slowed;
          if (count) s.numbers.push({ x: p.x, y: p.y - 38, text: `减速 ×${count}`, t: 0.9, dodge: true });
          sound(720, "sine", 0.12);
        }
        return;
      }
      // 末帧只按剩余冲刺时间加速，避免低帧率下少走一截。
      const dashTime = Math.min(dt, p.dash);
      p.dash = Math.max(0, p.dash - dt);
      let dx =
          (keys.has("d") || keys.has("arrowright") ? 1 : 0) -
          (keys.has("a") || keys.has("arrowleft") ? 1 : 0) +
          stick.x,
        dy =
          (keys.has("s") || keys.has("arrowdown") ? 1 : 0) -
          (keys.has("w") || keys.has("arrowup") ? 1 : 0) +
          stick.y;
      if (pointerTarget && !dx && !dy) {
        const tx = pointerTarget.x - p.x,
          ty = pointerTarget.y - p.y,
          td = Math.hypot(tx, ty);
        if (td > 0.5) {
          const distancePerStep = Math.max(td, speed * dt);
          dx = tx / distancePerStep;
          dy = ty / distancePerStep;
        } else pointerTarget = null;
      }
      const n = Math.hypot(dx, dy);
      if (n > 0.08) {
        dx /= Math.max(1, n);
        dy /= Math.max(1, n);
        p.dir = Math.atan2(dy, dx);
      }
      p.walk = Math.hypot(dx, dy) > 0.05;
      if (dashTime > 0) {
        dx = Math.cos(p.dir);
        dy = Math.sin(p.dir);
      }
      const stride = speed * (dashTime > 0 ? 3.9 * dashTime + (p.walk ? dt - dashTime : 0) : dt);
      if (pointerTarget && distance(p, pointerTarget) <= stride) pointerTarget = null;
      p.x = clamp(p.x + dx * stride, 32, W - 32);
      p.y = clamp(p.y + dy * stride, 32, H - 32);
      if (dashTime > 0 && Wind.land(s)) startReturn();
    }
    function step(dt) {
      const s = state,
        p = s.player,
        st = stats();
      s.time += dt;
      extraAttacks(dt);
      if (phase !== "playing") return;
      p.iframes = Math.max(0, p.iframes - dt);
      p.dashCD = Math.max(0, p.dashCD - dt);
      s.shake = Math.max(0, s.shake - dt * 35);
      p.hp = Math.min(p.max, p.hp + (s.passives.regen || 0) * 0.6 * dt);
      const previousX = p.x, previousY = p.y;
      movePlayer(s, p, st.speed, dt);
      updateLanterns(s, p);
      if (autoBuild) {
        if (
          s.energy >= 100 &&
          (s.enemies.length > 7 ||
            s.enemies.some((e) => e.type === "boss" || e.type === "champion"))
        )
          ultimate();
        if (s.extraSkill && s.extraCD <= 0 && s.enemies.length > 7)
          extraSkill();
        const station = s.stations.find(
          (v) => v.type !== "gate" && (v.type !== "heal" || p.hp < p.max) &&
            distance(p, v) < 85 && v.used < s.time,
        );
        if (station) interactStation();
      }
      s.spawn -= dt;
      if (s.spawn <= 0 && s.enemies.length < 230) {
        const count = 2 + Math.floor(s.time / 50) + (mode === "frenzy" ? 3 : 0);
        for (let i = 0; i < count; i++)
          spawn(
            s.time > 40 && Math.random() < 0.15
              ? "tank"
              : s.time > 65 && Math.random() < 0.15
                ? "ranger"
                : Math.random() < 0.23
                  ? "runner"
                  : "grunt",
          );
        s.spawn = Math.max(0.6, 1.3 - s.time / 500);
      }
      if (s.time > (s.eliteStage + 1) * 60 && s.eliteStage < 3) {
        spawn("elite");
        s.eliteStage++;
        banner("精英来袭 · 注意脚下预警");
      }
      if (s.time >= 90 * (s.bossStage + 1) && s.bossStage < 2) {
        spawn("champion", s.bossStage === 0 ? "hunter" : "poison");
        banner(
          s.bossStage === 0 ? "阶段首领 · 风牙追猎者" : "阶段首领 · 毒域守卫",
        );
        s.bossStage++;
      }
      if (s.time >= s.nextBossAt && !s.bossSpawned) {
        s.bossSpawned = true;
        spawn("boss");
        banner((mode === "endless" ? "首领来袭" : "最终首领") + " · 赤眼守望者");
      }
      if (
        mode !== "endless" && s.time >= 300 &&
        s.bossSpawned &&
        Math.floor(s.time) % 15 === 0 &&
        s.time % 1 < dt
      )
        banner("决战延时 · 击破首领完成挑战");
      const hash = new Map();
      for (const e of s.enemies) {
        if (e.hp <= 0) continue;
        e.flash = Math.max(0, e.flash - dt);
        const slowed = (e.slowUntil || 0) > s.time ? 0.45 : 1;
        const a = Math.atan2(p.y - e.y, p.x - e.x),
          d = distance(p, e),
          cell = Math.floor(e.x / 44) + "," + Math.floor(e.y / 44);
        let vx = Math.cos(a),
          vy = Math.sin(a);
        for (const other of hash.get(cell) || []) {
          const dd = distance(e, other);
          if (dd < e.r + other.r && dd > 0.1) {
            vx += ((e.x - other.x) / dd) * 0.9;
            vy += ((e.y - other.y) / dd) * 0.9;
          }
        }
        if (!hash.has(cell)) hash.set(cell, []);
        hash.get(cell).push(e);
        if (e.type !== "ranger" || (d > 300 && e.aim == null)) {
          e.x = clamp(e.x + vx * e.speed * slowed * dt, 15, W - 15);
          e.y = clamp(e.y + vy * e.speed * slowed * dt, 15, H - 15);
        }
        e.cooldown -= dt;
        if (
          (e.type === "boss" || e.type === "elite" || e.type === "champion") &&
          e.cooldown <= 0
        ) {
          e.cooldown = e.type === "boss" ? 3.2 : 5;
          for (
            let i = 0;
            i < (e.type === "boss" ? 3 : e.type === "champion" ? 2 : 1);
            i++
          )
            s.hazards.push({
              x: p.x + rand(-90, 90),
              y: p.y + rand(-90, 90),
              r: e.type === "boss" ? 75 : e.kind === "poison" ? 100 : 60,
              t: 1.1,
              tick: 0,
              type: e.kind === "poison" ? "poison-telegraph" : "danger",
              damage: 24,
              color: "#ff727c",
            });
        }
        if (e.type === "ranger" && e.cooldown <= 0.65 && e.aim == null) e.aim = a;
        if (e.type === "ranger" && e.cooldown <= 0) {
          e.cooldown = 2.8;
          s.enemyShots.push({
            x: e.x,
            y: e.y,
            vx: Math.cos(e.aim) * 165,
            vy: Math.sin(e.aim) * 165,
            t: 5,
          });
          e.aim = null;
        }
        if (d < e.r + 12)
          hurt(e.type === "boss" ? 26 : e.type === "tank" ? 17 : 11);
      }
      for (const [name, level] of Object.entries(s.weapons)) {
        if (name === "orbit") {
          const count =
              2 + Math.ceil(level / 2) + (s.evolved.has(name) ? 3 : 0),
            r = 55 + level * 8;
          for (let i = 0; i < count; i++) {
            const a = s.time * 2.8 + (i * TAU) / count,
              x = p.x + Math.cos(a) * r,
              y = p.y + Math.sin(a) * r;
            for (const e of s.enemies)
              if (
                e.hp > 0 &&
                Math.hypot(e.x - x, e.y - y) < e.r + 15 &&
                (e.ticks.orbit || 0) < s.time
              ) {
                e.ticks.orbit = s.time + 0.28;
                hit(e, (7 + level * 3) * (s.evolved.has(name) ? 1.7 : 1), 3);
                if (hasSynergy(s, "赤金环")) {
                  e.burnUntil = s.time + 2;
                  e.burnTick = 0;
                }
              }
          }
          continue;
        }
        s.timers[name] = (s.timers[name] || 0) - dt;
        if (s.timers[name] <= 0) {
          fireWeapon(name, level);
          s.timers[name] =
            {
              lightning: 1.05,
              kunai: 0.95,
              water: 1.5,
              fire: 1.9,
              meteor: 2.7,
              shuriken: 1.8,
              ice: 2.1,
              clone: 5.5,
              vortex: 3.5,
            }[name] * st.haste;
        }
      }
      for (const b of s.shots) {
        if (b.serpent && b.target?.hp > 0) {
          const d = distance(b, b.target) || 1;
          b.vx += ((b.target.x - b.x) / d) * 650 * dt;
          b.vy += ((b.target.y - b.y) / d) * 650 * dt;
          const len = Math.hypot(b.vx, b.vy) || 1;
          b.vx = (b.vx / len) * 340;
          b.vy = (b.vy / len) * 340;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.t -= dt;
        for (const e of s.enemies)
          if (e.hp > 0 && !b.seen.has(e) && distance(b, e) < e.r + 7) {
            b.seen.add(e);
            hit(e, b.damage * (s.resonances?.thousand ? 1.25 : 1), 6);
            if (b.ice || b.serpent) e.slowUntil = s.time + 2.5;
            b.pierce--;
            if (b.pierce <= 0) {
              b.t = 0;
              break;
            }
          }
      }
      s.shots = s.shots.filter((b) => b.t > 0);
      for (const b of s.enemyShots) {
        const startX = b.x - previousX, startY = b.y - previousY;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.t -= dt;
        if (b.t > 0 && crossedHitbox(startX, startY, b.x - p.x, b.y - p.y, 16)) {
          hurt(12);
          b.t = 0;
        }
      }
      s.enemyShots = s.enemyShots.filter((b) => b.t > 0);
      for (const h of s.hazards) {
        h.t -= dt;
        h.tick -= dt;
        if (h.type === "fire" && h.tick <= 0) {
          h.tick = 0.42;
          for (const e of s.enemies)
            if (e.hp > 0 && distance(e, h) < h.r) hit(e, h.damage, 0);
        }
        if (h.type === "vortex" && h.tick <= 0) {
          h.tick = 0.2;
          for (const e of s.enemies) {
            const d = distance(e, h);
            if (d < h.r && d > 5) {
              e.x += (h.x - e.x) * dt * 8;
              e.y += (h.y - e.y) * dt * 8;
              hit(e, h.damage, 0);
            }
          }
        }
        if (h.type === "poison" && h.tick <= 0) {
          h.tick = 0.6;
          if (distance(p, h) < h.r) hurt(10, false);
        }
        if (h.t <= 0) {
          if (h.type === "poison-telegraph") {
            s.hazards.push({ ...h, type: "poison", t: 5, tick: 0 });
          }
          if (h.type === "meteor") {
            area(h.x, h.y, h.r, h.damage, h.color, 24);
            burst(h.x, h.y, h.color, 25);
            if (hasSynergy(s, "引力坠星"))
              s.hazards.push({
                x: h.x,
                y: h.y,
                r: h.r * 1.3,
                t: 2,
                tick: 0,
                damage: 15,
                type: "vortex",
                color: "#bda5fb",
              });
          }
          if (h.type === "danger") {
            s.effects.push({
              type: "circle",
              x: h.x,
              y: h.y,
              r: h.r,
              t: 0.35,
              max: 0.35,
              color: h.color,
            });
            if (distance(p, h) < h.r + 9) hurt(h.damage);
          }
        }
      }
      s.hazards = s.hazards.filter((h) => h.t > 0);
      for (const g of s.gems) {
        const d = distance(g, p);
        if (d < st.magnet || g.pull) {
          g.pull = true;
          const speed = 380 + (s.passives.magnet || 0) * 100;
          g.x += ((p.x - g.x) / (d || 1)) * Math.min(d, speed * dt);
          g.y += ((p.y - g.y) / (d || 1)) * Math.min(d, speed * dt);
        }
        if (distance(g, p) < 18) {
          s.xp += g.value;
          if (g.vacuum) {
            s.gems.forEach((other) => (other.pull = true));
            banner("引力吸收 · 全场经验回收");
          }
          if (g.heal) {
            p.hp = Math.min(p.max, p.hp + 25);
            banner("恢复补给 · +25生命");
          }
          if (g.chest) {
            p.hp = Math.min(p.max, p.hp + 15);
            s.energy = Math.min(100, s.energy + 20);
            s.rerolls++;
            banner("宝箱 · 经验、恢复、奥义能量与重选机会");
          }
          g.taken = true;
          sound(640 + Math.random() * 120, "sine", 0.025, 0.012);
        }
      }
      s.gems = compactGems(s.gems.filter((g) => !g.taken));
      s.enemies = s.enemies.filter((e) => e.hp > 0);
      for (const a of s.effects) a.t -= dt;
      s.effects = s.effects.filter((a) => a.t > 0);
      for (const a of s.particles) {
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.vx *= 0.96;
        a.vy *= 0.96;
        a.t -= dt;
      }
      s.particles = s.particles.filter((a) => a.t > 0);
      for (const n of s.numbers) {
        n.t -= dt;
        n.y -= 30 * dt;
      }
      s.numbers = s.numbers.filter((n) => n.t > 0);
      if (s.xp >= s.need && phase === "playing") {
        s.xp -= s.need;
        s.level++;
        s.need = Math.floor(12 + s.level * 4);
        levelUp();
      }
    }
    function paintedUnit(index, x, y, size) {
      const im = images["campaign-units-v2"];
      if (!im) return;
      const cw = im.width / 4,
        ch = im.height / 4;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      const bob = Math.sin((state?.time || 0) * 9 + x * 0.04) * 1.3;
      ctx.drawImage(
        im,
        (index % 4) * cw,
        Math.floor(index / 4) * ch,
        cw,
        ch,
        x - size / 2,
        y - size * 0.75 + bob,
        size,
        size,
      );
      ctx.restore();
    }
    function sprite(image, x, y, size, tint = 0, index) {
      if (images["campaign-units-v2"]) {
        paintedUnit(
          index ??
            (image === images.ninja
              ? 8
              : image === images["guard-elite"]
                ? 2
                : 0),
          x,
          y,
          size * 1.25,
        );
        return;
      }
      if (!image) {
        ctx.fillStyle = "#b9d5b4";
        ctx.fillRect(x - size / 2, y - size, size, size);
        return;
      }
      ctx.save();
      if (tint) ctx.filter = `hue-rotate(${tint}deg)`;
      ctx.drawImage(
        image,
        0,
        (Math.floor((state?.time || 0) * 7) % 4) * 16,
        16,
        16,
        x - size / 2,
        y - size * 0.75,
        size,
        size,
      );
      ctx.restore();
    }
    function drawHero(player, x, y, time) {
      const hero = images[role.atlas];
      if (!hero) {
        sprite(images.ninja, x, y, 48, 0, Guide.fallbackSlot(role));
        return;
      }
      const cw = hero.width / 4, ch = hero.height / role.rows;
      const frame = player.walk || player.dash > 0 ? Math.floor(time * 10) % 4 : 0;
      const size = role.id === "hei" ? 56 : 68;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.translate(x, y);
      if (Math.cos(player.dir) < 0) ctx.scale(-1, 1);
      ctx.drawImage(hero, frame * cw, role.row * ch, cw, ch, -size / 2, -size * 0.76, size, size);
      ctx.restore();
    }
    function render() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#112821";
      ctx.fillRect(0, 0, width, height);
      if (!ground) return;
      const p = state?.player || { x: W / 2, y: H / 2 },
        zoom = width < 700 ? 0.88 : 1.08,
        cx = width >= W * zoom ? W / 2 : clamp(p.x, width / (2 * zoom), W - width / (2 * zoom)),
        cy = height >= H * zoom ? H / 2 : clamp(p.y, height / (2 * zoom), H - height / (2 * zoom)),
        shake = shakeEnabled ? state?.shake || 0 : 0;
      ctx.save();
      camera.zoom = zoom;
      camera.left = width / 2 - cx * zoom + rand(-shake, shake);
      camera.top = height / 2 - cy * zoom + rand(-shake, shake);
      ctx.translate(camera.left, camera.top);
      ctx.scale(zoom, zoom);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(ground, 0, 0);
      if (!state) {
        ctx.restore();
        return;
      }
      const s = state;
      if (pointerTarget) {
        ctx.strokeStyle = "#faf0b4";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(pointerTarget.x, pointerTarget.y, 9, 5, 0, 0, TAU);
        ctx.stroke();
      }
      for (const h of s.hazards) {
        if (h.type === "vortex")
          skillImage(h.wood ? 0 : 9, h.x, h.y, h.r * 2, s.time * 0.8, 0.72);
        if (h.type === "fire") skillImage(4, h.x, h.y, h.r * 1.8, 0, 0.72);
        if (h.type === "meteor")
          skillImage(5, h.x, h.y - h.t * 220, 100, 0, 1 - h.t * 0.5);
        ctx.save();
        const warning = h.type === "danger" || h.type === "poison-telegraph";
        ctx.globalAlpha = warning ? 0.12 + 0.16 * (1 - h.t / 1.1) : 0.22;
        ctx.fillStyle = h.color;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = h.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r, 0, TAU);
        ctx.stroke();
        if (warning) {
          ctx.strokeStyle = "#ffdbac";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(h.x, h.y, h.r * clamp(1 - h.t / 1.1, 0, 1), 0, TAU);
          ctx.stroke();
        }
        if (h.type === "meteor") {
          ctx.beginPath();
          ctx.arc(h.x, h.y, h.r * (1 - h.t / 0.65), 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
      for (const v of s.stations) {
        const ready = v.used < s.time;
        ctx.globalAlpha = ready ? 1 : 0.35;
        ctx.strokeStyle =
          v.type === "heal"
            ? "#a4f0b7"
            : v.type === "chest"
              ? "#f2ce87"
              : "#c6b1ee";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(v.x, v.y, 42, 0, TAU);
        ctx.stroke();
        if (images["painted-icons-v1"]) {
          const icon = v.type === "heal" ? 0 : v.type === "chest" ? 14 : 4,
            im = images["painted-icons-v1"],
            cell = im.width / 4;
          ctx.drawImage(
            im,
            (icon % 4) * cell,
            Math.floor(icon / 4) * cell,
            cell,
            cell,
            v.x - 27,
            v.y - 27,
            54,
            54,
          );
        }
        if (distance(p, v) < 100 && ready) {
          ctx.fillStyle = "#ecf8e9";
          ctx.font = "15px " + fontFamily;
          ctx.textAlign = "center";
          ctx.fillText("F 交互", v.x, v.y - 55);
        }
        ctx.globalAlpha = 1;
      }
      drawLanterns(ctx, s);
      Wind.draw(ctx, s, A.motion.matches);
      if (Wind.ready(s) && (!s.wind.trips || s.dodges > s.wind.anchor.dodges)) {
        const anchor = s.wind.anchor;
        const free = s.dodges > anchor.dodges;
        const hint = (touchControls.matches ? "再点折返" : "空格折返") + (free ? " · 冷却不变" : " · 冷却多 1 秒");
        const x = clamp(anchor.x, 105, W - 105);
        const y = anchor.y + (anchor.y > H - 62 ? -34 : 44);
        ctx.save();
        ctx.textAlign = "center";
        ctx.font = "600 15px " + fontFamily;
        ctx.strokeStyle = "#12322b";
        ctx.lineWidth = 4;
        ctx.strokeText(hint, x, y);
        ctx.fillStyle = free ? "#b3ffe2" : "#fff0b9";
        ctx.fillText(hint, x, y);
        ctx.restore();
      }
      for (const g of s.gems) {
        if (Math.abs(g.x - cx) > width / (2 * zoom) + 10 ||
            Math.abs(g.y - cy) > height / (2 * zoom) + 10) continue;
        ctx.fillStyle = g.color;
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-4, -4, 8, 8);
        ctx.fillStyle = "#ffffff88";
        ctx.fillRect(-3, -3, 3, 3);
        ctx.restore();
      }
      for (const e of s.enemies) {
        if (
          Math.abs(e.x - cx) > width / (2 * zoom) + 60 ||
          Math.abs(e.y - cy) > height / (2 * zoom) + 60
        )
          continue;
        ctx.fillStyle = "#071c2380";
        ctx.beginPath();
        ctx.ellipse(e.x, e.y + 12, e.r, 0.4 * e.r, 0, 0, TAU);
        ctx.fill();
        if (e.aim != null) {
          const reach = 190 + 110 * clamp(1 - e.cooldown / 0.65, 0, 1);
          ctx.save();
          ctx.setLineDash([7, 6]);
          ctx.strokeStyle = "#ffd098";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(e.x, e.y);
          ctx.lineTo(e.x + Math.cos(e.aim) * reach, e.y + Math.sin(e.aim) * reach);
          ctx.stroke();
          ctx.restore();
        }
        sprite(
          e.type === "elite" || e.type === "boss" || e.type === "champion"
            ? images["guard-elite"]
            : images.guard,
          e.x,
          e.y,
          e.type === "boss"
            ? 89
            : e.type === "champion"
              ? 74
              : e.type === "elite"
                ? 60
                : e.type === "tank"
                  ? 43
                  : 32,
          e.type === "runner" ? 60 : e.type === "ranger" ? 150 : 0,
          {
            runner: 1,
            ranger: 4,
            tank: 2,
            elite: 6,
            champion: 7,
            boss: 7,
            grunt: 0,
          }[e.type],
        );
        if (e.flash) {
          ctx.fillStyle = "#ffffffaa";
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.r, 0, TAU);
          ctx.fill();
        }
        if (e.type === "tank" || e.type === "elite") {
          ctx.fillStyle = "#152d32";
          ctx.fillRect(e.x - 18, e.y - 37, 36, 4);
          ctx.fillStyle = "#ed9894";
          ctx.fillRect(e.x - 18, e.y - 37, 36 * Math.max(0, e.hp / e.max), 4);
        }
      }
      for (const b of s.shots) {
        if (b.returning) skillImage(6, b.x, b.y, 28, s.time * 10);
        else if (b.ice) skillImage(7, b.x, b.y, 22, s.time * 3);
        else skillImage(1, b.x, b.y, 24, Math.atan2(b.vy, b.vx) + 0.7);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(b.x - b.vx * 0.025, b.y - b.vy * 0.025);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (const b of s.enemyShots) {
        ctx.strokeStyle = "#662b3d";
        ctx.fillStyle = "#ffbd8d";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, 9, 4.5, Math.atan2(b.vy, b.vx), 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      if (s.weapons.orbit) {
        const level = s.weapons.orbit,
          count = 2 + Math.ceil(level / 2) + (s.evolved.has("orbit") ? 3 : 0),
          r = 55 + level * 8;
        ctx.strokeStyle = "#85e4b327";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.stroke();
        for (let i = 0; i < count; i++) {
          const a = s.time * 2.8 + (i * TAU) / count;
          ctx.save();
          ctx.translate(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
          ctx.rotate(a);
          skillImage(2, 0, 0, 43, 0, 0.9);
          ctx.restore();
        }
      }
      ctx.save();
      if (p.iframes > 0 && !s.wind.flight && !A.motion.matches && Math.floor(s.time * 18) % 2) ctx.globalAlpha = 0.45;
      ctx.strokeStyle = role.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 12, 19, 8, 0, 0, TAU);
      ctx.stroke();
      if (p.dash > 0 && !A.motion.matches) {
        const alpha = ctx.globalAlpha;
        const dx = p.dashX - p.x, dy = p.dashY - p.y;
        const spacing = Math.min(0.3, 14 / (Math.hypot(dx, dy) || 1));
        for (let i = 2; i > 0; i--) {
          ctx.globalAlpha = alpha * (i === 2 ? 0.16 : 0.34);
          drawHero(p, p.x + dx * spacing * i, p.y + dy * spacing * i, s.time);
        }
        ctx.globalAlpha = alpha;
      }
      drawHero(p, p.x, p.y, s.time);
      ctx.restore();
      if (s.ultUntil > s.time)
        skillImage(
          role.ult === "metal"
            ? 11
            : ["water", "calm"].includes(role.ult)
              ? 12
              : role.ult === "forest"
                ? 0
                : 10,
          p.x,
          p.y,
          220,
          s.time * 0.8,
          0.45,
        );
      for (const clone of s.clones) {
        ctx.save();
        ctx.globalAlpha = 0.5;
        sprite(images.ninja, clone.x, clone.y, 38, 180);
        ctx.restore();
      }
      for (const e of s.effects) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, e.t / e.max);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = e.type === "line" ? 4 : 5;
        if (e.type === "line") {
          ctx.beginPath();
          ctx.moveTo(e.x, e.y);
          for (let i = 1; i < 5; i++) {
            const f = i / 4;
            ctx.lineTo(
              e.x + (e.tx - e.x) * f + rand(-10, 10),
              e.y + (e.ty - e.y) * f + rand(-10, 10),
            );
          }
          ctx.stroke();
        } else if (e.type === "arc") {
          skillImage(
            3,
            e.x + Math.cos(e.a) * e.r * 0.5,
            e.y + Math.sin(e.a) * e.r * 0.5,
            e.r * 1.45,
            e.a + 0.7,
            0.85,
          );
          ctx.lineWidth = 12;
          ctx.beginPath();
          ctx.arc(
            e.x,
            e.y,
            e.r * (1 - (e.t / e.max) * 0.3),
            e.a - 1.5,
            e.a + 1.5,
          );
          ctx.stroke();
        } else {
          ctx.fillStyle = e.color;
          ctx.globalAlpha *= 0.17;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.r * (1 - (e.t / e.max) * 0.2), 0, TAU);
          ctx.fill();
          ctx.globalAlpha *= 4;
          ctx.stroke();
        }
        ctx.restore();
      }
      for (const a of s.particles) {
        ctx.globalAlpha = Math.min(1, a.t * 3);
        ctx.fillStyle = a.color;
        ctx.fillRect(a.x - 2, a.y - 2, 4, 4);
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = "center";
      for (const n of s.numbers) {
        ctx.globalAlpha = Math.min(1, n.t * 3);
        ctx.fillStyle = n.dodge ? "#affbe4" : n.crit ? "#ffe093" : "#eef8f8";
        ctx.font = (n.dodge || n.crit ? "700 19px " : "14px ") + fontFamily;
        if (n.dodge) {
          ctx.strokeStyle = "#16352e";
          ctx.lineWidth = 3;
          ctx.strokeText(n.text, n.x, n.y);
        }
        ctx.fillText(n.text, n.x, n.y);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    let uiTime = 0;
    function dashControl(s) {
      const ready = Wind.ready(s), free = ready && s.dodges > s.wind.anchor.dodges;
      const queued = s.wind.anchor?.queued;
      const mode = queued ? "queued" : ready ? (free ? "free" : "return") : s.player.dashCD > 0 ? "cooling" : "normal";
      if (dashButton.dataset.wind !== mode) {
        dashButton.dataset.wind = mode;
        dashButton.firstChild.nodeValue = ready || queued ? "折返" : "冲刺";
        dashButton.classList.toggle("cooling", mode === "cooling");
        dashButton.title = ready ? (free ? "瞬闪成功，折返不增加冷却时间" : "折返能收回经验并让敌人减速，下次冲刺多等 1 秒") :
          "连按两次空格可以冲刺后立即折返，也可以等金线快消失时再按";
      }
      const remaining = ready ? s.wind.anchor.until - s.time : s.player.dashCD;
      const caption = queued ? "已准备" : remaining > 0 ? (Math.ceil(remaining * 10) / 10).toFixed(1) + " 秒" :
        touchControls.matches ? "就绪" : "空格";
      if (dashLabel.textContent !== caption) dashLabel.textContent = caption;
    }
    function hud(dt) {
      if (!state) return;
      dashControl(state);
      uiTime += dt;
      if (uiTime < 0.1) return;
      uiTime = 0;
      const s = state,
        p = s.player;
      updateStationControl(s, p);
      $("#survival-hp").style.width = (100 * Math.max(0, p.hp)) / p.max + "%";
      $("#survival-health").textContent =
        `${Math.ceil(Math.max(0, p.hp))} / ${p.max}`;
      $("#survival-xp").style.width = Math.min(100, (100 * s.xp) / s.need) + "%";
      $("#survival-clock").textContent =
        `${String(Math.floor(s.time / 60)).padStart(2, "0")}:${String(Math.floor(s.time % 60)).padStart(2, "0")} / ${mode === "endless" ? "∞" : "05:00"}`;
      $("#survival-level").textContent = "等级 " + s.level;
      $("#survival-kills").textContent = "击破 " + s.kills;
      $("#survival-combo").textContent =
        s.comboUntil > s.time && s.combo > 3 ? s.combo + " 连击" : "";
      if (s.comboUntil < s.time) s.combo = 0;
      $("#survival-energy").textContent =
        s.energy >= 100
          ? "E · " + (s.level >= 18 ? "终式" : s.level >= 9 ? "二阶" : "已就绪")
          : Math.floor(s.energy) + "%";
      $("#survival-ult").classList.toggle("ready", s.energy >= 100);
      if (s.extraSkill) {
        $("#survival-extra span").textContent =
          s.extraCD > 0 ? s.extraCD.toFixed(1) + "秒" : "Q · 就绪";
        $("#survival-extra").classList.toggle("cooling", s.extraCD > 0);
      }
      const boss = s.enemies.find(
        (e) => e.type === "boss" || e.type === "champion",
      );
      $("#survival-boss").hidden = !boss;
      if (boss) {
        $("#survival-boss strong").textContent =
          boss.type === "boss"
            ? "赤眼守望者"
            : boss.kind === "hunter"
              ? "风牙追猎者"
              : "毒域守卫";
      }
      mini.clearRect(0, 0, minimap.width, minimap.height);
      mini.fillStyle = "#13332ddf";
      mini.fillRect(0, 0, minimap.width, minimap.height);
      mini.strokeStyle = "#5b8c7299";
      mini.strokeRect(inset, inset, mapWidth, mapHeight);
      if (pointerTarget) {
        mini.save();
        mini.strokeStyle = "#fff1bc";
        mini.setLineDash([3, 3]);
        if (!reducedMotion.matches) mini.lineDashOffset = -s.time * 8;
        mini.beginPath();
        mini.moveTo(mapX(p), mapY(p));
        mini.lineTo(mapX(pointerTarget), mapY(pointerTarget));
        mini.stroke();
        mini.setLineDash([]);
        mini.beginPath();
        mini.arc(mapX(pointerTarget), mapY(pointerTarget), 5, 0, TAU);
        mini.stroke();
        mini.restore();
      }
      for (const v of s.stations) {
        mini.fillStyle =
          v.used > s.time ? "#81928c" : v.type === "heal"
            ? "#a7ee9c"
            : v.type === "chest"
              ? "#f5d087"
              : "#c9afff";
        mini.fillRect(mapX(v) - 3, mapY(v) - 3, 6, 6);
      }
      for (const e of s.enemies) {
        mini.fillStyle =
          e.type === "boss" || e.type === "champion" ? "#ff9b94" : "#c6948050";
        mini.fillRect(mapX(e) - 1.5, mapY(e) - 1.5, 3, 3);
      }
      mini.fillStyle = "#ffde81";
      for (const lamp of s.lanterns.points)
        if (!lamp.lit) mini.fillRect(mapX(lamp) - 3, mapY(lamp) - 3, 6, 6);
      mini.fillStyle = "#e7fff1";
      mini.beginPath();
      mini.arc(mapX(p), mapY(p), 4, 0, TAU);
      mini.fill();
      if (boss)
        $("#survival-boss i").style.width =
          100 * Math.max(0, boss.hp / boss.max) + "%";
    }
    function frame(now) {
      if (!alive) return;
      const dt = Math.min(0.035, (now - previous) / 1000 || 0.016);
      previous = now;
      if (window.RoamPageGuide?.active()) {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (phase === "playing") step(dt);
      // One attack can defeat several enemies; settle after its frame is complete.
      if (pendingResult !== null) finish(pendingResult);
      if (phase === "playing" || phase !== paintedPhase || paintNeeded) {
        render();
        hud(dt);
        paintNeeded = false;
        paintedPhase = phase;
      }
      if (banner.until && banner.until < now) {
        $("#survival-banner").classList.remove("show");
        banner.until = 0;
      }
      raf = requestAnimationFrame(frame);
    }
    function keydown(e) {
      if (window.RoamPageGuide?.active() || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (phase === "guide") {
        if (k === "escape") {
          e.preventDefault();
          closeGuide?.();
        }
        return;
      }
      if (e.target?.matches("input,select,textarea,[contenteditable=true]"))
        return;
      if (e.code === "Space" && e.target?.closest("button,a,summary")) return;
      if (
        phase === "playing" &&
        ["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
          e.code,
        )
      )
        e.preventDefault();
      if (e.repeat) return;
      if (phase === "upgrade" && ["1", "2", "3"].includes(k)) {
        upgrade(+k - 1);
        return;
      }
      if (phase === "resonance" && ["1", "2", "3"].includes(k)) {
        chooseResonance(+k - 1);
        return;
      }
      if (k === "p" || k === "escape") return pause();
      if (phase !== "playing") {
        if (k === "r" && ["lost", "won"].includes(phase)) start();
        return;
      }
      if (
        [
          "w",
          "a",
          "s",
          "d",
          "arrowup",
          "arrowleft",
          "arrowdown",
          "arrowright",
        ].includes(k)
      )
        pointerTarget = null;
      keys.add(k);
      if (e.code === "Space" || k === "shift") dash();
      if (k === "e") ultimate();
      if (k === "q") extraSkill();
      if (k === "f") interactStation();
    }
    function keyup(e) {
      keys.delete(e.key.toLowerCase());
    }
    function blur() {
      if (phase === "playing") pause();
      else stopMovement();
    }
    addEventListener("keydown", keydown);
    addEventListener("keyup", keyup);
    addEventListener("blur", blur);
    addEventListener("resize", resize);
    document.addEventListener("visibilitychange", visibility);
    function visibility() {
      if (document.hidden) blur();
    }
    $("#survival-pause").onclick = pause;
    const releaseSound = window.RoamGameSettings.bindSound(
      $("#survival-sound"),
      (enabled) => (muted = !enabled),
      () => sound(520, "sine", 0.1),
    );
    function bindAction(selector, action) {
      const button = $(selector);
      button.onpointerdown = (event) => {
        if (event.pointerType !== "touch" && event.pointerType !== "pen")
          return;
        event.preventDefault();
        action();
      };
      button.onclick = (event) => {
        if (
          event.pointerType === "touch" ||
          event.pointerType === "pen" ||
          event.sourceCapabilities?.firesTouchEvents
        )
          return;
        action();
      };
    }
    bindAction("#survival-dash", dash);
    bindAction("#survival-ult", ultimate);
    minimap.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0 || phase !== "playing" || touchId !== null || window.RoamPageGuide?.active()) return;
      const rect = minimap.getBoundingClientRect();
      const x = (event.clientX - rect.left) * minimap.width / rect.width;
      const y = (event.clientY - rect.top) * minimap.height / rect.height;
      let nearest, radius = event.pointerType === "touch" ? 12 : 7;
      for (const point of [...state.lanterns.points, ...state.stations]) {
        if (point.lit || point.used > state.time) continue;
        const d = Math.hypot(x - mapX(point), y - mapY(point));
        if (d < radius) {
          radius = d;
          nearest = point;
        }
      }
      pointerTarget = nearest ? { x: nearest.x, y: nearest.y } : {
        x: clamp((x - inset) * W / mapWidth, 32, W - 32),
        y: clamp((y - inset) * H / mapHeight, 32, H - 32),
      };
      canvas.focus({ preventScroll: true });
    };
    minimap.oncontextmenu = canvas.oncontextmenu = event => {
      if (phase !== "playing" || window.RoamPageGuide?.active()) return;
      event.preventDefault();
      pointerTarget = null;
    };
    function pointAt(event) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerTarget = {
        x: clamp(((event.clientX - rect.left) * width / rect.width - camera.left) / camera.zoom, 32, W - 32),
        y: clamp(((event.clientY - rect.top) * height / rect.height - camera.top) / camera.zoom, 32, H - 32),
      };
    }
    canvas.onpointerdown = (event) => {
      if (event.button === 0 && phase === "playing" && touchId === null) pointAt(event);
    };
    canvas.onpointermove = (event) => {
      if (event.buttons === 1 && phase === "playing" && touchId === null) pointAt(event);
    };
    const joystick = $("#survival-joystick"),
      thumb = joystick.querySelector("i");
    function stopStick() {
      const pointer = touchId;
      touchId = null;
      stick = { x: 0, y: 0 };
      thumb.style.transform = "";
      if (pointer !== null && joystick.hasPointerCapture(pointer)) joystick.releasePointerCapture(pointer);
    }
    function releaseMovementInput() {
      keys.clear();
      if (state?.wind.anchor) state.wind.anchor.queued = false;
      stopStick();
    }
    function stopMovement() {
      pointerTarget = null;
      releaseMovementInput();
    }
    document.addEventListener("roam-guide-open", releaseMovementInput);
    function joystickMove(e) {
      if (e.pointerId !== touchId) return;
      const b = joystick.getBoundingClientRect(),
        travel = Math.max(1, (Math.min(b.width, b.height) - thumb.offsetWidth) / 2),
        x = (e.clientX - b.left - b.width / 2) / travel,
        y = (e.clientY - b.top - b.height / 2) / travel,
        n = Math.max(1, Math.hypot(x, y));
      stick = { x: x / n, y: y / n };
      thumb.style.transform = `translate(${stick.x * travel}px,${stick.y * travel}px)`;
    }
    joystick.onpointerdown = (e) => {
      if (phase !== "playing" || touchId !== null) return;
      pointerTarget = null;
      touchId = e.pointerId;
      joystick.setPointerCapture(touchId);
      joystickMove(e);
    };
    joystick.onpointermove = joystickMove;
    joystick.onpointerup = joystick.onpointercancel = joystick.onlostpointercapture = (event) => {
      if (event.pointerId === touchId) stopStick();
    };
    showOverlay(true);
    overlay.innerHTML =
      '<div class="survival-pause"><h1>正在布置战场…</h1></div>';
    assets().then((result) => {
      if (!alive) return;
      images = result;
      ground = makeGround(images);
      intro();
    });
    raf = requestAnimationFrame(frame);
    active = {
      inspect: () =>
        state
          ? {
              phase,
              role: role.id,
              companion: supportChoice,
              ultUntil: state.ultUntil,
              parries: state.parries,
              dodges: state.dodges,
              wind: {
                ready: Wind.ready(state), returning: !!state.wind.flight,
                until: state.wind.anchor?.until || 0,
                trips: state.wind.trips, slowed: state.wind.slowed,
              },
              lanterns: { ...state.lanterns, points: state.lanterns.points.map(point => ({ ...point })) },
              time: state.time,
              kills: state.kills,
              level: state.level,
              hp: state.player.hp,
              player: { x: state.player.x, y: state.player.y },
              destination: pointerTarget && { ...pointerTarget },
              weapons: { ...state.weapons },
              build: { ...state.build, weapons: [...state.build.weapons] },
              customBuild: state.customBuild,
              passives: { ...state.passives },
              gems: state.gems.slice(0, 300).map((g) => ({ x: g.x, y: g.y })),
              threats: state.enemies
                .slice(0, 200)
                .map((e) => ({ x: e.x, y: e.y, type: e.type })),
              energy: state.energy,
              dashCD: state.player.dashCD,
              synergies: synergies(state),
              evolved: [...state.evolved],
              enemies: state.enemies.length,
              resonanceStage: state.resonanceStage,
              resonanceOptions: resonanceOptions.map((c) => ({ id: c.id })),
              resonances: { ...state.resonances },
              extraCD: state.extraCD,
              choices: selectedUpgrade.map((c) => ({ kind: c.kind, id: c.id })),
              bossSpawned: state.bossSpawned,
            }
          : { phase },
    };
    return () => {
      alive = false;
      guideCleanup?.();
      cancelAnimationFrame(raf);
      releaseSound();
      releaseShake?.();
      audio?.close();
      removeEventListener("keydown", keydown);
      removeEventListener("keyup", keyup);
      document.removeEventListener("roam-guide-open", releaseMovementInput);
      removeEventListener("blur", blur);
      removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", visibility);
      active = null;
    };
  }
  window.RoamGame = { mount, inspect: () => active?.inspect() };
})();
