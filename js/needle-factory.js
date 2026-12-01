/* 清草、出售、升级与自动化；3D草垛中的针需要显露、拾取并送回展台。 */
(() => {
  const A = window.Roam,
    { $, $$ } = A;
  let economy, upgrades, sceneArt, pileRules;
  const economyReady = import("./factory-economy.js");
  const artReady = import("./factory-scene.js");
  const pileReady = import("./factory-pile.js");
  const RING_RADIUS = 0.6;
  const icon = (i) =>
    `<span class="workshop-icon" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%" aria-hidden="true"></span>`;
  let active;

  /* 目的：挂载工坊场景、操作界面与已有经营进度；编写时间：2026-11-14。 */
  function mount(container) {
    let working = false,
      shopTab = "tools",
      shopMarkup = "",
      machines = { mouse: null, blower: null, cutter: null };
    let alive = true,
      raf,
      THREE,
      renderer,
      scene,
      camera,
      mesh,
      ground,
      ring,
      particles,
      clock = 0,
      last = 0,
      phase = "loading",
      held = false,
      pointer = { x: 0, y: 0 },
      touchStart = null,
      rotateDrag = null,
      tool = "shovel",
      theta = 0.65,
      phi = 0.77,
      distance = 35,
      hover = null,
      attackTimer = 0,
      autoTimer = 0,
      saveTimer = 0,
      carrying = null,
      needleMeshes = [],
      grassVisual = null,
      grainVisual = null,
      grainCells = [],
      cellTransform,
      scanUntil = 0,
      scanSignal = null,
      effects = [],
      soundOn = false,
      audio = null,
      soundLast = 0;
    const saved = A.read("needle-factory-v2", null);
    let data =
      saved && saved.version === 2
        ? saved
        : {
            version: 2,
            needleLayout: 1,
            stage: 1,
            seed: Math.floor(Math.random() * 1000000) + 1,
            coins: 0,
            bag: 0,
            harvested: 0,
            upgrades: {},
            remaining: null,
            delivered: [],
            taken: [],
            orders: 0,
            bombs: 0,
            stars: 0,
            mode: "relaxed",
          };
    carrying = data.carrying ?? null;
    data.upgrades.belt = 1;
    data.playSeconds ??= 0;
    data.stageSeconds ??= 0;
    let cells = [],
      needleCells = [],
      total = 0,
      width = innerWidth,
      height = innerHeight;
    container.innerHTML = `<section class="factory-shell"><div id="factory-world" class="factory-world"></div><header class="factory-top"><a href="#/arcade">游戏大厅</a><strong>清草工坊</strong><span id="factory-coins">金币 0</span><span id="factory-bag">背篓 0 / 250</span><button id="factory-sound">声音关</button><button id="factory-shop-toggle">工具工坊</button></header><aside class="factory-shop" id="factory-shop"><div class="factory-shop-head"><h2>工具工坊</h2><button id="factory-shop-close" aria-label="关闭工坊">×</button></div><div class="factory-stage"><strong id="factory-stage"></strong><p id="factory-remaining"></p><div><i id="factory-progress"></i></div></div><div id="factory-upgrades"></div><div class="factory-orders"><h3>这一垛的订单</h3><p id="factory-order"></p><button id="factory-claim">领取订单奖励</button></div></aside><div class="factory-notice" id="factory-notice" role="status"></div><div class="factory-tools"><button id="factory-sell" class="factory-primary">出售草料</button><button data-factory-tool="shovel" aria-pressed="true">草剪</button><button data-factory-tool="fire" id="factory-fire" disabled>清理器</button><button id="factory-buy-bomb">买爆破包 · 160</button><button data-factory-tool="bomb" id="factory-bomb">爆破 0</button><button id="factory-deliver" hidden>送回展台</button><button id="factory-detect">探测</button><button id="factory-rotate-left" aria-label="左转视角">↶</button><button id="factory-rotate-right" aria-label="右转视角">↷</button><button id="factory-help">玩法</button></div><div id="factory-overlay" class="factory-overlay"><div class="factory-intro"><h1>正在走进清草工坊…</h1></div></div></section>`;
    const world = $("#factory-world"),
      overlay = $("#factory-overlay");
    const shell = $(".factory-shell");
    /* 目的：按照真实工具栏高度留出手机面板空间，避免升级后按钮相互遮挡；编写时间：2026-11-14。 */
    function syncPanelLayout() {
      if (!alive) return;
      const header = $(".factory-top").getBoundingClientRect();
      const toolbar = $(".factory-tools").getBoundingClientRect();
      shell.style.setProperty(
        "--factory-header-bottom",
        `${header.bottom - shell.getBoundingClientRect().top}px`,
      );
      shell.style.setProperty(
        "--factory-controls-height",
        `${toolbar.height}px`,
      );
    }
    const layoutObserver = new ResizeObserver(syncPanelLayout);
    layoutObserver.observe($(".factory-top"));
    layoutObserver.observe($(".factory-tools"));
    $(".factory-tools").insertAdjacentHTML(
      "afterbegin",
      '<button id="factory-work" aria-pressed="false">继续清理</button>',
    );
    const sellButton = $("#factory-sell");
    sellButton.classList.remove("factory-primary");
    sellButton.title = "卖出当前背篓里的全部草料";
    $("#factory-rotate-left").textContent = "左转";
    $("#factory-rotate-right").textContent = "转向";
    $("#factory-bomb").hidden = true;
    $("#factory-work").onclick = () => {
      if (phase !== "playing") return;
      if (working || held) {
        working = false;
        held = false;
        note("清理已暂停，点一下草垛也能继续。");
      } else {
        const next = cells[hover]?.qty > 0 ? cells[hover] : adjacentWorkCell();
        if (next) {
          hover = next.id;
          working = true;
          attackTimer = 0;
        }
      }
      hud();
    };

    /* 目的：在关闭或离开页面前保存当前经营进度；编写时间：2026-11-14。 */
    function saveOnPageHide() {
      if (alive && cells.length) persist();
    }
    addEventListener("pagehide", saveOnPageHide);
    world.insertAdjacentHTML(
      "afterend",
      '<div class="factory-field-actions"><button id="factory-collect" class="factory-collect" hidden>拾取银针</button></div>',
    );
    const fieldActions = $(".factory-field-actions");
    $("#factory-collect").onclick = () => {
      if (carrying === null && needleMeshes.length)
        take({ object: needleMeshes[0] });
    };

    /* 目的：读取设备已经购买的等级；编写时间：2026-11-14。 */
    function level(id) {
      return data.upgrades[id] || 0;
    }

    /* 目的：根据背篓等级计算可携带草料总量；编写时间：2026-11-14。 */
    function capacity() {
      return Math.floor(250 * Math.pow(2.4, level("capacity")));
    }

    /* 目的：将当前工具、等级和模式转换为一次清理的总预算；编写时间：2026-11-14。 */
    function power() {
      return economy.manualYield(
        level("power"),
        level("radius"),
        data.mode,
        data.stars,
        tool === "fire",
      );
    }

    /* 目的：从独立经济规则中取得下一次升级价格；编写时间：2026-11-14。 */
    function cost(id) {
      return economy.upgradeCost(id, level(id));
    }

    /* 目的：以简短数字显示金币和草料数量；编写时间：2026-11-14。 */
    function fmt(value) {
      return value >= 1e6
        ? (value / 1e6).toFixed(1) + "M"
        : value >= 10000
          ? (value / 1000).toFixed(1) + "k"
          : Math.floor(value).toLocaleString("zh-CN");
    }

    /* 目的：短暂提示玩家刚完成的操作或下一步行动；编写时间：2026-11-14。 */
    function note(text, kind = "") {
      const notice = $("#factory-notice");
      notice.textContent = text;
      notice.dataset.kind = kind;
      notice.classList.add("show");
      note.until = performance.now() + 2800;
    }

    /* 目的：在玩家开启声音时播放轻量操作音效；编写时间：2026-11-14。 */
    function tone(freq) {
      if (!soundOn || performance.now() - soundLast < 65) return;
      soundLast = performance.now();
      try {
        audio ||= new AudioContext();
        const o = audio.createOscillator(),
          g = audio.createGain();
        o.type = "triangle";
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.035, audio.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.08);
        o.connect(g);
        g.connect(audio.destination);
        o.start();
        o.stop(audio.currentTime + 0.1);
      } catch {}
    }

    /* 目的：把每格剩余草料与永久升级一起保存到本机；编写时间：2026-11-14。 */
    function persist() {
      if (!cells.length) return;
      data.carrying = carrying;
      data.tool = tool;
      data.remaining = cells.map((c) => Math.max(0, c.qty));
      A.save("needle-factory-v2", data);
    }
    /* 目的：按用途显示少量升级，避免在工坊里反复下滑；编写时间：2026-11-14。 */
    function shop() {
      const groups = {
        tools: ["power", "radius", "burner"],
        auto: ["mouse", "blower", "processor"],
        explore: ["capacity", "detector"],
      };
      if (!$("#factory-shop-tabs"))
        $(".factory-stage").insertAdjacentHTML(
          "afterend",
          '<div id="factory-shop-tabs" class="factory-shop-tabs"></div>',
        );
      const tabs = $("#factory-shop-tabs"),
        panel = $("#factory-upgrades");
      if (!tabs.children.length) {
        tabs.innerHTML = [
          ["tools", "清理"],
          ["auto", "自动化"],
          ["explore", "探索"],
        ]
          .map(([id, name]) => `<button data-shop-tab="${id}">${name}</button>`)
          .join("");
        $$("[data-shop-tab]").forEach(
          (b) =>
            (b.onclick = () => {
              shopTab = b.dataset.shopTab;
              shop();
            }),
        );
      }
      $$("[data-shop-tab]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.shopTab === shopTab)),
      );
      const markup = groups[shopTab]
        .map((id) => {
          const u = upgrades[id],
            max = economy.availableLevel(id, data.stage),
            capped = level(id) >= max,
            locked = id === "burner" && data.orders === 0;
          let text = u.text;
          if (id === "mouse" || id === "blower") {
            const output = fmt(
              economy.automaticYield(id, level(id), data.mode) * 2,
            );
            const next = fmt(
              economy.automaticYield(id, level(id) + 1, data.mode) * 2,
            );
            text = capped
              ? `每秒清理${output}草料`
              : `每秒${output}草料 · 升级后${next}`;
          } else if (id === "processor") {
            text = `每百草料出售${economy.saleValue(100, level(id)).toFixed(0)}金币`;
          } else if (id === "capacity") {
            text = `当前可装${fmt(capacity())}草料`;
          } else if (id === "detector") {
            const current = economy.detectorSpec(level(id)),
              next = economy.detectorSpec(level(id) + 1);
            text =
              current && next
                ? `${current.label}${current.seconds}秒 → ${next.label}${next.seconds}秒`
                : current || next
                  ? `${(current || next).label} · ${(current || next).seconds}秒`
                  : u.text;
          }
          return `<button class="factory-upgrade ${!capped && !locked && data.coins < cost(id) ? "is-unaffordable" : ""}" data-buy-upgrade="${id}" ${capped || locked ? "disabled" : ""}>${icon(u.icon)}<span><strong>${u.name} <b>${level(id)}/${u.max}</b></strong><span>${text}</span><em>${level(id) >= u.max ? "已满级" : capped ? "下一垛开放新等级" : locked ? "完成第一张订单后开放" : fmt(cost(id)) + "金币"}</em></span></button>`;
        })
        .join("");
      if (markup === shopMarkup) return;
      const focused = panel.contains(document.activeElement)
        ? document.activeElement.dataset.buyUpgrade
        : null;
      shopMarkup = markup;
      panel.innerHTML = markup;
      $$("[data-buy-upgrade]").forEach(
        (b) => (b.onclick = () => buy(b.dataset.buyUpgrade)),
      );
      if (focused) {
        const next = panel.querySelector(`[data-buy-upgrade="${focused}"]`);
        (next && !next.disabled
          ? next
          : tabs.querySelector('[aria-pressed="true"]')
        )?.focus({ preventScroll: true });
      }
    }

    /* 目的：校验阶段上限与金币，再完成设备升级；编写时间：2026-11-14。 */
    function buy(id) {
      if (level(id) >= economy.availableLevel(id, data.stage)) return;
      if (id === "burner" && data.orders === 0) return;
      const price = cost(id);
      if (data.coins < price) {
        note("还差" + fmt(price - data.coins) + "金币，继续清理就能攒够。");
        return;
      }
      data.coins -= price;
      data.upgrades[id] = level(id) + 1;
      tone(720);
      note(upgrades[id].name + "已升级！");
      if (id === "burner") {
        tool = "fire";
        $$("[data-factory-tool]").forEach((b) =>
          b.setAttribute(
            "aria-pressed",
            String(b.dataset.factoryTool === "fire"),
          ),
        );
      }
      shop();
      hud();
      persist();
    }

    /* 目的：自动回收背篓草料并按加工等级结算收益；编写时间：2026-11-14。 */
    function creditSale(amount) {
      const income = economy.saleValue(amount, level("processor"));
      data.coins += income;
      return income;
    }

    function sell() {
      if (phase !== "playing") return;
      if (data.bag <= 0) {
        note("点一下草垛开始清理，装满后会自动出售。");
        return;
      }
      const income = creditSale(data.bag);
      data.bag = 0;
      tone(900);
      note("草料售出，收入 " + income.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " 金币");
      shop();
      hud();
      persist();
    }

    /* 目的：同步金币、草量、操作状态和本垛任务进度；编写时间：2026-11-14。 */
    function hud() {
      if (!alive) return;
      const remain = cells.reduce((n, c) => n + c.qty, 0),
        progress = 1 - remain / (total || 1);
      const activeWork = remain > 0 && (working || held);
      const work = $("#factory-work");
      work.disabled = remain <= 0;
      work.textContent = remain <= 0 ? "草料已清完" : activeWork ? "暂停清理" : data.harvested ? "继续清理" : "开始清理";
      work.setAttribute("aria-pressed", String(activeWork));
      $("#factory-collect").hidden = carrying !== null || !needleMeshes.length;
      $("#factory-coins").textContent = "金币 " + fmt(data.coins);
      $("#factory-bag").textContent =
        "背篓 " + fmt(data.bag) + " / " + fmt(capacity());
      const sale = economy.saleValue(data.bag, level("processor")).toLocaleString("zh-CN", { maximumFractionDigits: 1 });
      sellButton.textContent = data.bag > 0 ? "出售 +" + sale : "出售草料";
      sellButton.disabled = data.bag <= 0;
      $("#factory-stage").textContent =
        `第${data.stage}垛 · 已送回 ${data.delivered.length} / ${needleCells.length} 根针`;
      $("#factory-remaining").textContent = "剩余草料 " + fmt(remain);
      $("#factory-progress").style.width = 100 * progress + "%";
      $("#factory-bomb").textContent = "爆破 " + data.bombs;
      $("#factory-buy-bomb").textContent = data.bombs
        ? "使用爆破 ×" + data.bombs
        : "爆破 · " + economy.blastCost(data.stage, level("processor"));
      $("#factory-fire").disabled = !level("burner");
      $("#factory-fire").hidden = !level("burner");
      $("#factory-deliver").hidden = carrying === null;
      const targets = economy.ORDER_TARGETS,
        target = targets[data.orders];
      $("#factory-order").textContent = target
        ? `清理${Math.round(target * 100)}%草料 · 奖励${economy.ORDER_REWARDS[data.orders]}金币`
        : "本垛订单全部完成";
      $("#factory-claim").disabled = !target || progress < target;
      $("#factory-detect").disabled = !level("detector");
      $("#factory-detect").hidden = !level("detector");
      if (needleCells.length && data.delivered.length === needleCells.length) {
        if (!$("#factory-next")) {
          fieldActions.insertAdjacentHTML("beforeend", `
            <div class="factory-settlement"><div><strong>银针已归位</strong><small id="factory-settled-orders"></small></div>
            <button id="factory-next" class="factory-primary">换下一垛 ${A.icon("right")}</button></div>
          `);
          $("#factory-next").onclick = nextStage;
        }
        $("#factory-settled-orders").textContent = `订单 ${data.orders} / ${targets.length}`;
      }
    }

    /* 目的：保留永久设备并创建实际更大的下一垛；编写时间：2026-11-14。 */
    function nextStage() {
      if (phase !== "playing" || data.delivered.length !== needleCells.length) return;
      claimOrders();
      if (data.bag > 0) sell();
      working = false;
      held = false;
      hover = null;
      attackTimer = 0;
      scanUntil = 0;
      scanSignal = null;
      delete data.pileRadius;
      delete data.pileHeight;
      data.stage++;
      data.needleLayout = 1;
      data.stageSeconds = 0;
      data.seed += 7919;
      data.delivered = [];
      data.taken = [];
      data.remaining = null;
      data.orders = 0;
      data.coins += 100 * data.stage;
      if (data.stage % 3 === 1) data.stars++;
      carrying = null;
      $(".factory-settlement", fieldActions)?.remove();
      makePile();
      shop();
      hud();
      persist();
      note("新的草垛 · 工具和自动化全部保留");
    }

    /* 目的：仅在草料耗尽时隐藏对应实例，减少三维更新开销；编写时间：2026-11-14。 */
    function updateCell(cell) {
      cellTransform.position.set(cell.x, cell.y, cell.z);
      cellTransform.scale.setScalar(cell.qty > 0 ? .94 : 0);
      cellTransform.updateMatrix();
      mesh.setMatrixAt(cell.id, cellTransform.matrix);
      mesh.instanceMatrix.needsUpdate = true;
      if (cell.grainIndex !== undefined) {
        grainVisual.setMatrixAt(cell.grainIndex, cellTransform.matrix);
        grainVisual.instanceMatrix.needsUpdate = true;
      }
    }

    /* 目的：以少量交叉草叶构成可随风摆动的草束；编写时间：2026-11-14。 */
    function strawGeometry() {
      const r = pileRules.seededRandom(923),
        vertices = [],
        colors = [];
      for (let i = 0; i < 10; i++) {
        const x = (r() - 0.5) * 0.77,
          z = (r() - 0.5) * 0.77,
          y = -0.24,
          h = 0.4 + r() * 0.34,
          dx = (r() - 0.5) * 0.3,
          dz = (r() - 0.5) * 0.3,
          w = 0.024 + r() * 0.02;
        for (const axis of [0, 1]) {
          const a = axis ? [x, y, z - w] : [x - w, y, z],
            b = axis ? [x, y, z + w] : [x + w, y, z],
            d = axis
              ? [x + dx, y + h, z + dz - w]
              : [x + dx - w, y + h, z + dz],
            e = axis
              ? [x + dx, y + h, z + dz + w]
              : [x + dx + w, y + h, z + dz];
          vertices.push(...a, ...b, ...d, ...b, ...e, ...d);
          for (let k = 0; k < 6; k++) {
            const light = 0.7 + r() * 0.3;
            colors.push(light, light * 0.85, light * 0.46);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      g.computeVertexNormals();
      return g;
    }

    /* 目的：重建可恢复的草垛和藏针位置，同时释放旧场景对象；编写时间：2026-11-14。 */
    function makePile() {
      if (grainVisual) {
        scene.remove(grainVisual);
        grainVisual.geometry.dispose();
        grainVisual.material.dispose();
      }
      if (grassVisual) {
        scene.remove(grassVisual);
        grassVisual.geometry.dispose();
        grassVisual.material.dispose();
        grassVisual = null;
      }
      if (mesh) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.map?.dispose();
        mesh.material.dispose();
      }
      for (const m of needleMeshes) {
        scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
      needleMeshes = [];
      cells = [];
      const { radius, height } = economy.pileDimensions(data);
      data.pileRadius = radius;
      data.pileHeight = height;
      const pile = pileRules.createPile(data, { radius, height }),
        r = pile.random;
      cells = pile.cells;
      grainCells = pile.golden;
      grainCells.forEach((id, index) => { cells[id].grainIndex = index; });
      grainVisual = sceneArt.grainHeads(THREE, grainCells.length);
      cellTransform ||= new THREE.Object3D();
      needleCells = pile.needles;
      total = pile.total;
      mesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.76, 0.46, 0.76),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
        cells.length,
      );
      mesh.receiveShadow = true;
      // Keep the hit boxes raycastable without drawing transparent geometry.
      mesh.visible = false;
      const color = new THREE.Color();
      for (const cell of cells) {
        updateCell(cell);
        color.setHSL(0.13 + r() * 0.055, 0.35 + r() * 0.2, 0.46 + r() * 0.15);
        mesh.setColorAt(cell.id, color);
      }
      mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      grassVisual = new THREE.InstancedMesh(
        strawGeometry(),
        sceneArt.strawMaterial(THREE),
        cells.length,
      );
      grassVisual.instanceMatrix = mesh.instanceMatrix;
      grassVisual.instanceColor = mesh.instanceColor;
      grassVisual.receiveShadow = false;
      grassVisual.computeBoundingSphere();
      scene.add(grassVisual);
      grainVisual.computeBoundingSphere();
      scene.add(grainVisual);
      revealNeedles();
    }

    /* 目的：只有藏针格及上层草料清空后才显露银针；编写时间：2026-11-14。 */
    function revealNeedles() {
      for (let i = 0; i < needleCells.length; i++) {
        if (
          data.delivered.includes(i) ||
          data.taken.includes(i) ||
          needleMeshes.some((m) => m.userData.needle === i)
        )
          continue;
        const c = cells[needleCells[i]];
        if (
          c.qty > 0 ||
          cells.some(
            (v) => v.qty > 0 && v.x === c.x && v.z === c.z && v.y > c.y,
          )
        )
          continue;
        const m = new THREE.Mesh(
          new THREE.CylinderGeometry(0.025, 0.005, 0.7, 7),
          new THREE.MeshStandardMaterial({
            color: "#e3e8e9",
            metalness: 0.95,
            roughness: 0.14,
            emissive: "#b5a65f",
            emissiveIntensity: 0.25,
          }),
        );
        m.position.set(c.x, c.y + 0.45, c.z);
        m.rotation.z = 0.65;
        m.userData.needle = i;
        needleMeshes.push(m);
        scene.add(m);
        note("草垛里露出金属反光，拾取银针送回展台。");
      }
      $("#factory-collect").hidden = carrying !== null || !needleMeshes.length;
    }

    /* 目的：为实际清理位置生成短暂草屑反馈；编写时间：2026-11-14。 */
    function debris(c, count = 7) {
      for (let i = 0; i < count && effects.length < 220; i++)
        effects.push({
          x: c.x,
          y: c.y + 0.3,
          z: c.z,
          vx: (Math.random() - 0.5) * 4,
          vy: 2 + Math.random() * 3,
          vz: (Math.random() - 0.5) * 4,
          t: 0.6 + Math.random() * 0.5,
        });
    }
    /* 目的：处理手动范围清理与自动设备的总产能预算；编写时间：2026-11-14。 */
    function harvest(
      id,
      amount = power(),
      radius = level("radius") * 0.5,
      automatic = false,
    ) {
      if (phase !== "playing") return;
      const center = cells[id];
      if (!center || center.qty <= 0) return;
      let candidates = radius
        ? cells
            .filter(
              (c) =>
                c.qty > 0 &&
                Math.hypot(c.x - center.x, c.z - center.z) < radius + 0.4 &&
                Math.abs(c.y - center.y) < 0.8,
            )
            .sort(
              (a, b) =>
                Math.hypot(a.x - center.x, a.z - center.z) -
                Math.hypot(b.x - center.x, b.z - center.z),
            )
        : [center];
      if (automatic) {
        const top = new Map();
        for (const c of cells) {
          if (c.qty <= 0) continue;
          const key = c.x + "," + c.z;
          if (!top.has(key) || top.get(key).y < c.y) top.set(key, c);
        }
        candidates = candidates.filter((c) => top.get(c.x + "," + c.z) === c);
      }
      const space = capacity();
      let moved = 0, golden = 0,
        budget = level("belt") ? amount : Math.min(amount, space - data.bag);
      for (const c of candidates) {
        const n = Math.min(c.qty, budget);
        if (n <= 0) break;
        c.qty -= n;
        moved += n;
        budget -= n;
        if (c.qty <= 0) {
          if (c.grainIndex !== undefined) golden++;
          updateCell(c);
          debris(c, automatic ? 3 : 7);
        } else if (!automatic) debris(c, 2);
        if (budget <= 0) break;
      }
      data.harvested += moved;
      data.bag += moved;
      if (level("belt") && data.bag >= space) {
        const shipped = Math.floor(data.bag / space) * space;
        data.bag -= shipped;
        const income = creditSale(shipped);
        note("输送带已发货，收入 " + fmt(income) + " 金币");
        shop();
      }
      if (moved && !automatic) tone(200 + Math.random() * 100);
      revealNeedles();
      if (golden) {
        const bonus = golden * economy.GOLDEN_TUFT_REWARD;
        data.coins += bonus;
        note(`收下金穗 · +${bonus} 金币`, "grain");
        shop();
        hud();
      }
    }

    /* 目的：为自动设备选择可到达的表层草料并更新移动目标；编写时间：2026-11-14。 */
    function autoTarget(kind) {
      const top = new Map();
      for (const c of cells) {
        if (c.qty <= 0) continue;
        const key = c.x + "," + c.z;
        if (!top.has(key) || top.get(key).y < c.y) top.set(key, c);
      }
      const available = [...top.values()];
      if (!available.length) return null;
      const cell = available[Math.floor(Math.random() * available.length)];
      if (machines[kind])
        machines[kind].userData.target = {
          x: cell.x,
          y: cell.y + 1.1,
          z: cell.z,
        };
      return cell.id;
    }
    /* 目的：一列清空后沿相邻草料继续清理，避免持续按钮亮着却停在空洞；编写时间：2026-11-14。 */
    function adjacentWorkCell() {
      const origin = cells[hover] || { x: 0, z: 0 };
      const top = new Map();
      for (const cell of cells) {
        if (cell.qty <= 0) continue;
        const key = cell.x + "," + cell.z;
        if (!top.has(key) || top.get(key).y < cell.y) top.set(key, cell);
      }
      let nearest = null,
        best = Infinity;
      for (const cell of top.values()) {
        const distance = Math.hypot(cell.x - origin.x, cell.z - origin.z);
        if (distance < best) {
          nearest = cell;
          best = distance;
        }
      }
      return nearest;
    }

    /* 目的：消耗已购买的爆破包并清理选中区域；编写时间：2026-11-14。 */
    function explode(id) {
      if (!data.bombs) {
        note("先在下方购买爆破包。");
        return;
      }
      data.bombs--;
      harvest(id, economy.blastYield(data.stage), 4.2);
      note("爆破清场！");
      tone(90);
    }
    let raycaster, mouse;

    /* 目的：把画布坐标转换为草垛或银针的实际射线命中；编写时间：2026-11-14。 */
    function pick(x, y, touch = false) {
      if (!renderer || !mesh) return null;
      const b = renderer.domElement.getBoundingClientRect();
      mouse.set(
        ((x - b.left) / b.width) * 2 - 1,
        (-(y - b.top) / b.height) * 2 + 1,
      );
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects([mesh, grainVisual, ...needleMeshes], false);
      const hit = hits.find((entry) => entry.instanceId === undefined ||
        cells[entry.object === grainVisual ? grainCells[entry.instanceId] : entry.instanceId]?.qty > 0);
      if (hit?.object === grainVisual) hit.instanceId = grainCells[hit.instanceId];
      if (!touch || hit?.object.userData.needle !== undefined || cells[hit?.instanceId]?.grainIndex !== undefined)
        return hit || null;
      // The ears are smaller than fingertips on a landscape phone. Offer only
      // nearby, front-facing tufts on the initial tap; dragging still rotates.
      let nearest, reach = 13;
      const head = new THREE.Vector3();
      for (const id of grainCells) {
        const c = cells[id];
        if (c.qty <= 0) continue;
        head.set(c.x, c.y + .8, c.z);
        if (hit && head.distanceTo(camera.position) > hit.distance + .65) continue;
        head.project(camera);
        const gap = Math.hypot((head.x - mouse.x) * b.width / 2, (head.y - mouse.y) * b.height / 2);
        if (gap < reach) {
          reach = gap;
          nearest = { object: grainVisual, instanceId: id };
        }
      }
      return nearest || hit || null;
    }

    /* 目的：让鼠标改变清理位置，并处理拖动旋转视角；编写时间：2026-11-14。 */
    function pointerMove(e) {
      if (e.pointerType === "touch") {
        if (touchStart?.id !== e.pointerId) return;
        if (!rotateDrag) {
          if (Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) < 9) return;
          rotateDrag = touchStart;
          working = false;
        }
      }
      if (Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 5)
        hover = null;
      pointer = { x: e.clientX, y: e.clientY };
      if (rotateDrag) {
        theta -= (e.clientX - rotateDrag.x) * 0.006;
        phi = Math.max(
          0.35,
          Math.min(1.2, phi + (e.clientY - rotateDrag.y) * 0.004),
        );
        rotateDrag = { x: e.clientX, y: e.clientY };
        positionCamera();
      }
    }
    function clearAt(x, y, touch = false) {
      pointer = { x, y };
      const hit = pick(x, y, touch);
      working = Boolean(hit);
      if (hit) take(hit);
    }
    function releasePointer(e) {
      if (e.pointerType === "touch") {
        if (touchStart?.id !== e.pointerId) return;
        touchStart = null;
        if (!rotateDrag && e.type === "pointerup" && phase === "playing") clearAt(e.clientX, e.clientY, true);
      }
      held = false;
      rotateDrag = null;
    }
    /* 目的：一次拾取完成银针交付，并防止重复领取奖励；编写时间：2026-11-14。 */
    function deliverNeedle() {
      if (carrying === null) return;
      const needle = carrying;
      carrying = null;
      data.carrying = null;
      data.taken = data.taken.filter((i) => i !== needle);
      if (!data.delivered.includes(needle)) {
        data.delivered.push(needle);
        const reward = 150 * data.stage;
        data.coins += reward;
        note("银针入展台 · +" + fmt(reward) + "金币");
        tone(1100);
      }
      shop();
      hud();
      persist();
    }
    /* 目的：自动结算已经完成的订单，减少重复点击；编写时间：2026-11-14。 */
    function claimOrders() {
      if (phase !== "playing") return;
      const targets = economy.ORDER_TARGETS,
        rewards = economy.ORDER_REWARDS,
        progress = 1 - cells.reduce((n, c) => n + c.qty, 0) / (total || 1);
      let reward = 0;
      while (data.orders < targets.length && progress >= targets[data.orders]) {
        reward += rewards[data.orders];
        data.orders++;
      }
      if (reward) {
        data.coins += reward;
        note("订单完成 · +" + fmt(reward) + "金币");
        tone(1000);
        shop();
        persist();
      }
    }

    /* 目的：同步实际工具与按钮选中状态；编写时间：2026-11-14。 */
    function setTool(next) {
      tool =
        next === "shovel" ||
        (next === "fire" && level("burner") > 0) ||
        (next === "bomb" && data.bombs > 0)
          ? next
          : "shovel";
      $$("[data-factory-tool]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.factoryTool === tool)),
      );
      persist();
    }
    /* 目的：将实际射线命中交给清草、爆破或银针拾取；编写时间：2026-11-14。 */
    function take(hit) {
      if (hit.object.userData.needle !== undefined) {
        if (carrying !== null) deliverNeedle();
        carrying = hit.object.userData.needle;
        data.taken.push(carrying);
        scene.remove(hit.object);
        needleMeshes = needleMeshes.filter((m) => m !== hit.object);
        hit.object.geometry.dispose();
        hit.object.material.dispose();
        $("#factory-collect").hidden = true;
        deliverNeedle();
        return;
      }
      if (hit.instanceId !== undefined) {
        hover = hit.instanceId;
        if (tool === "bomb") {
          explode(hover);
          setTool(level("burner") ? "fire" : "shovel");
          held = false;
        } else
          harvest(
            hover,
            power(),
            tool === "fire" ? 2.8 : level("radius") * 0.5,
          );
      }
    }

    /* 目的：按旋转角度和缩放距离更新三维视角；编写时间：2026-11-14。 */
    function positionCamera() {
      if (!camera) return;
      camera.position.set(
        Math.sin(theta) * Math.cos(phi) * distance,
        Math.sin(phi) * distance,
        Math.cos(theta) * Math.cos(phi) * distance,
      );
      camera.lookAt(0, 2, 0);
    }

    /* 目的：把探测圈放在当前草料表层，信号不充当清理目标；编写时间：2026-11-14。 */
    function showScanSignal() {
      if (!ring || !scanSignal) return;
      let surface = 0;
      for (const cell of cells)
        if (
          cell.qty > 0 &&
          Math.hypot(cell.x - scanSignal.x, cell.z - scanSignal.z) <=
            scanSignal.radius
        )
          surface = Math.max(surface, cell.y);
      ring.visible = true;
      ring.position.set(scanSignal.x, surface + 0.5, scanSignal.z);
      ring.scale.setScalar(scanSignal.radius / RING_RADIUS);
    }

    /* 目的：让三维画布适应当前游戏区域的尺寸；编写时间：2026-11-14。 */
    function resize() {
      width = world.clientWidth || innerWidth;
      height = world.clientHeight || innerHeight;
      if (renderer) {
        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        if (phase === "intro") renderer.render(scene, camera);
      }
    }

    /* 目的：按需加载规则和三维资源，再启动可交互的工坊；编写时间：2026-11-14。 */
    async function init() {
      try {
        [economy, sceneArt, pileRules] = await Promise.all([
          economyReady,
          artReady,
          pileReady,
        ]);
        upgrades = economy.UPGRADES;
        THREE = await import("../assets/vendor/three.module.min.js");
        if (!alive) return;
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: false,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
        renderer.setClearColor("#c8d8ba");
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.shadowMap.enabled = false;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        world.append(renderer.domElement);
        scene = new THREE.Scene();
        scene.fog = new THREE.Fog("#c8d8ba", 55, 95);
        camera = new THREE.PerspectiveCamera(42, 1, 0.1, 150);
        positionCamera();
        scene.add(new THREE.HemisphereLight("#fff8dc", "#718762", 1.3));
        const sun = new THREE.DirectionalLight("#fff3d0", 2.3);
        sun.position.set(-12, 28, 12);
        sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.camera.left = -22;
        sun.shadow.camera.right = 22;
        sun.shadow.camera.top = 22;
        sun.shadow.camera.bottom = -22;
        scene.add(sun);
        ground = new THREE.Mesh(
          new THREE.PlaneGeometry(100, 90),
          new THREE.MeshStandardMaterial({ color: "#889d73", roughness: 1 }),
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.05;
        ground.receiveShadow = true;
        scene.add(ground);
        sceneArt.loadMachines(THREE, scene, machines, () => alive);
        const wood = new THREE.MeshStandardMaterial({
          color: "#9d774d",
          roughness: 0.9,
        });
        for (const x of [-13, 13]) {
          const beam = new THREE.Mesh(
            new THREE.BoxGeometry(0.35, 7, 0.35),
            wood,
          );
          beam.position.set(x, 3.5, -12);
          beam.castShadow = true;
          scene.add(beam);
        }
        const back = new THREE.Mesh(new THREE.BoxGeometry(27, 1.6, 0.4), wood);
        back.position.set(0, 0.8, -12);
        back.receiveShadow = true;
        scene.add(back);
        const path = new THREE.Mesh(
          new THREE.BoxGeometry(4, 0.08, 25),
          new THREE.MeshStandardMaterial({ color: "#cbb68b", roughness: 1 }),
        );
        path.position.set(12, 0, 1);
        path.receiveShadow = true;
        scene.add(path);
        sceneArt.paintWorkshop(THREE, ground, wood, path, () => alive);
        const bin = new THREE.Mesh(
          new THREE.BoxGeometry(3, 1.4, 2.2),
          new THREE.MeshStandardMaterial({
            color: "#517a70",
            roughness: 0.7,
            metalness: 0.15,
          }),
        );
        bin.position.set(11, 0.7, 9);
        bin.castShadow = true;
        scene.add(bin);
        const conveyor = new THREE.Mesh(
          new THREE.BoxGeometry(3.5, 0.3, 8),
          new THREE.MeshStandardMaterial({ color: "#365b52", roughness: 0.75 }),
        );
        conveyor.position.set(10, 0.55, 5);
        scene.add(conveyor);
        for (let i = 0; i < 8; i++) {
          const roller = new THREE.Mesh(
            new THREE.CylinderGeometry(0.12, 0.12, 3.4, 10),
            new THREE.MeshStandardMaterial({
              color: "#9aab94",
              metalness: 0.5,
              roughness: 0.45,
            }),
          );
          roller.rotation.z = Math.PI / 2;
          roller.position.set(10, 0.76, 2 + i * 0.8);
          scene.add(roller);
        }
        ring = new THREE.Mesh(
          new THREE.TorusGeometry(RING_RADIUS, 0.035, 8, 40),
          new THREE.MeshBasicMaterial({ color: "#f9f1c2" }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.visible = false;
        scene.add(ring);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          "position",
          new THREE.BufferAttribute(new Float32Array(660), 3),
        );
        particles = new THREE.Points(
          geometry,
          new THREE.PointsMaterial({
            color: "#e9cf83",
            size: 0.09,
            transparent: true,
            opacity: 0.9,
          }),
        );
        geometry.setDrawRange(0, 0);
        particles.visible = false;
        particles.frustumCulled = false;
        scene.add(particles);
        makePile();
        setTool(data.tool);
        raycaster = new THREE.Raycaster();
        mouse = new THREE.Vector2();
        resize();
        intro();
        shop();
        hud();
        renderer.domElement.onpointerdown = (e) => {
          if (phase !== "playing" || touchStart) return;
          renderer.domElement.setPointerCapture(e.pointerId);
          if (e.pointerType === "touch") {
            touchStart = { id: e.pointerId, x: e.clientX, y: e.clientY };
            return;
          }
          if (e.button === 2 || e.shiftKey) {
            working = false;
            rotateDrag = { x: e.clientX, y: e.clientY };
            return;
          }
          clearAt(e.clientX, e.clientY);
          held = true;
        };
        renderer.domElement.onpointermove = pointerMove;
        renderer.domElement.onpointerup = releasePointer;
        renderer.domElement.onpointercancel = releasePointer;
        renderer.domElement.onlostpointercapture = releasePointer;
        renderer.domElement.oncontextmenu = (e) => e.preventDefault();
        renderer.domElement.addEventListener(
          "wheel",
          (e) => {
            e.preventDefault();
            distance = Math.max(18, Math.min(58, distance + e.deltaY * 0.025));
            positionCamera();
          },
          { passive: false },
        );
        raf = requestAnimationFrame(frame);
      } catch (e) {
        if (!alive) return;
        overlay.innerHTML =
          location.protocol === "file:"
            ? '<div class="factory-intro"><h1>请从本地预览打开工坊</h1><p>工坊的3D资源需要通过本地服务加载。<br>请先在项目文件夹双击「启动预览.cmd」，再打开下方入口。</p><a class="factory-primary" href="http://127.0.0.1:4174/#/needle">打开本地预览工坊</a><a href="#/arcade">返回游戏大厅</a></div>'
            : '<div class="factory-intro"><h1>3D场景暂未启动</h1><p>请使用支持WebGL的浏览器，并开启硬件加速后重试。</p><a href="#/arcade">返回游戏大厅</a></div>';
      }
    }

    /* 目的：说明低操作经营方式并暂停场景内的清理行为；编写时间：2026-11-14。 */
    function intro(paused = false) {
      working = false;
      held = false;
      touchStart = null;
      rotateDrag = null;
      attackTimer = 0;
      phase = "intro";
      overlay.hidden = false;
      overlay.innerHTML = `<div class="factory-intro"><h1 data-title-art="arcade-needle">清草工坊</h1><p>${paused ? "工坊已暂停，可以接着当前草垛清理。" : "从一把草剪起步，卖草料换机器。"}</p><div class="factory-intro-steps"><span>${icon(10)}清草装篓</span><span>${icon(14)}出售升级</span><span>${icon(12)}自动清理</span></div><p>点草垛开工。触屏拖动或按住鼠标右键转向。<br>找齐银针再换一垛，设备可以继续用。</p><div class="factory-mode"><button data-factory-mode="relaxed" aria-pressed="${data.mode === "relaxed"}">慢慢经营</button><button data-factory-mode="burst" aria-pressed="${data.mode === "burst"}">爆爽清场</button></div><button id="factory-start" class="factory-primary">${saved || paused ? "继续经营" : "开工"}</button><a href="#/arcade">返回游戏大厅</a></div>`;
      A.mountTitleArt(overlay);
      $$("[data-factory-mode]").forEach(
        (b) =>
          (b.onclick = () => {
            data.mode = b.dataset.factoryMode;
            intro(paused);
          }),
      );
      $("#factory-start").onclick = () => {
        last = performance.now();
        phase = "playing";
        if (raf == null) raf = requestAnimationFrame(frame);
        overlay.hidden = true;
        if (carrying !== null) deliverNeedle();
        note(`点一下草垛持续清理。剪下高出的金穗，另赚 ${economy.GOLDEN_TUFT_REWARD} 金币。`);
      };
    }

    function suspend() {
      if (!alive || phase !== "playing") return;
      intro(true);
      persist();
    }
    function visibility() {
      if (document.hidden) suspend();
    }

    /* 目的：按实际游戏时间推进清理、自动生产、保存与场景动效；编写时间：2026-11-14。 */
    function frame(now) {
      raf = null;
      if (!alive) return;
      if (phase === "intro") {
        renderer.render(scene, camera);
        return;
      }
      const dt = Math.min(1, (now - last) / 1000 || 0.016);
      last = now;
      clock += dt;
      attackTimer =
        phase === "playing" && (held || working) ? attackTimer - dt : 0;
      if (phase === "playing") {
        data.playSeconds += dt;
        data.stageSeconds += dt;
        if ((held || working) && !rotateDrag && attackTimer <= 0) {
          let work = 0;
          while (attackTimer <= 0 && work++ < 8) {
            attackTimer += tool === "fire" ? 0.09 : 0.12;
            if (hover !== null && cells[hover]?.qty > 0)
              harvest(
                hover,
                power(),
                tool === "fire" ? 2.8 : level("radius") * 0.5,
              );
            else {
              const hit = pick(pointer.x, pointer.y);
              if (hit) take(hit);
              else {
                const next = adjacentWorkCell();
                if (next) {
                  hover = next.id;
                  harvest(
                    hover,
                    power(),
                    tool === "fire" ? 2.8 : level("radius") * 0.5,
                  );
                } else {
                  working = false;
                  held = false;
                  attackTimer = 0.12;
                  break;
                }
              }
            }
          }
        }
        autoTimer -= dt;
        if (autoTimer <= 0) {
          do {
            autoTimer += 0.5;
            for (const kind of ["mouse", "blower"]) {
              const amount = economy.automaticYield(kind, level(kind), data.mode);
              if (!amount) continue;
              const id = autoTarget(kind);
              if (id !== null) harvest(id, amount, kind === "mouse" ? 0.4 : 1.4, true);
            }
          } while (autoTimer <= 0);
          claimOrders();
          hud();
        }
        saveTimer += dt;
        if (saveTimer > 5) {
          saveTimer = 0;
          persist();
          shop();
        }
      }
      const position = particles.geometry.attributes.position;
      let count = 0;
      for (const e of effects) {
        e.t -= dt;
        if (e.t <= 0) continue;
        e.vy -= 8 * dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.z += e.vz * dt;
        position.setXYZ(count, e.x, e.y, e.z);
        effects[count++] = e;
      }
      effects.length = count;
      particles.visible = count > 0;
      if (count) {
        particles.geometry.setDrawRange(0, count);
        position.needsUpdate = true;
      }
      needleMeshes.forEach((m) => {
        m.rotation.y += dt;
        m.material.emissiveIntensity = 0.3 + Math.sin(clock * 4) * 0.3;
      });
      if (scanUntil > now && scanSignal) {
        showScanSignal();
      } else if (hover !== null && cells[hover]?.qty > 0) {
        ring.visible = held || working;
        const c = cells[hover];
        ring.position.set(c.x, c.y + 0.26, c.z);
        ring.scale.setScalar(1 + level("radius") * 0.3);
      } else ring.visible = false;
      for (const [kind, machine] of Object.entries(machines)) {
        if (!machine) continue;
        machine.visible =
          kind === "cutter"
            ? phase === "playing" &&
              (working || held) &&
              hover !== null &&
              cells[hover]?.qty > 0
            : level(kind) > 0;
        if (machine.visible) {
          if (kind === "cutter" && cells[hover]) {
            const map =
              machine.userData.tools[tool === "fire" ? "fire" : "shovel"];
            if (machine.material.map !== map) {
              machine.material.map = map;
              machine.material.needsUpdate = true;
            }
            const c = cells[hover];
            machine.userData.target = { x: c.x, y: c.y + 0.8, z: c.z };
            machine.material.rotation = Math.sin(clock * 18) * 0.12;
          }
          const target = machine.userData.target;
          machine.position.lerp(
            new THREE.Vector3(
              target.x,
              target.y + Math.sin(clock * 5) * 0.12,
              target.z,
            ),
            Math.min(1, dt * 3),
          );
        }
      }
      const wind = grassVisual?.material.userData.shader;
      if (wind) wind.uniforms.factoryTime.value = clock;
      renderer.render(scene, camera);
      if (note.until < now) $("#factory-notice").classList.remove("show");
      raf = requestAnimationFrame(frame);
    }
    sellButton.onclick = sell;
    $("#factory-buy-bomb").onclick = () => {
      if (phase !== "playing") return;
      if (!data.bombs) {
        const price = economy.blastCost(data.stage, level("processor"));
        if (data.coins < price) {
          note(
            "爆破包需要" +
              price +
              "金币，当前还差" +
              fmt(price - data.coins) +
              "金币。",
          );
          return;
        }
        data.coins -= price;
        data.bombs++;
      }
      working = false;
      held = false;
      setTool("bomb");
      note("点一下草垛投放爆破包。");
      hud();
      persist();
    };
    $$("[data-factory-tool]").forEach(
      (b) => (b.onclick = () => setTool(b.dataset.factoryTool)),
    );
    $("#factory-deliver").onclick = deliverNeedle;
    $("#factory-detect").onclick = () => {
      if (phase !== "playing" || !level("detector")) return;
      working = false;
      held = false;
      hover = null;
      attackTimer = 0;
      scanSignal = null;
      scanUntil = 0;
      hud();
      const id = needleCells.find(
        (id, i) => !data.delivered.includes(i) && !data.taken.includes(i),
      );
      if (id === undefined) {
        note("这一垛的银针都已找到。");
        return;
      }
      scanSignal = economy.detectorSignal(
        level("detector"),
        data.seed,
        id,
        cells[id],
      );
      if (!scanSignal) return;
      scanUntil = performance.now() + scanSignal.seconds * 1000;
      showScanSignal();
      note("圈内有金属信号，点表层草料继续清理。");
    };
    $("#factory-claim").onclick = () => {
      claimOrders();
      hud();
    };
    $("#factory-rotate-left").onclick = () => {
      theta -= 0.45;
      positionCamera();
    };
    $("#factory-rotate-right").onclick = () => {
      theta += 0.45;
      positionCamera();
    };
    const shopToggle = $("#factory-shop-toggle"), shopPanel = $("#factory-shop");
    shopToggle.setAttribute("aria-controls", shopPanel.id);
    shopToggle.setAttribute("aria-expanded", "false");
    function setShopOpen(open) {
      shopPanel.classList.toggle("open", open);
      shopToggle.setAttribute("aria-expanded", String(open));
      (open ? $("#factory-shop-close") : shopToggle).focus({ preventScroll: true });
    }
    shopToggle.onclick = () => setShopOpen(!shopPanel.classList.contains("open"));
    $("#factory-shop-close").onclick = () => setShopOpen(false);
    shopPanel.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && shopPanel.classList.contains("open")) setShopOpen(false);
    });
    const releaseSound = window.RoamGameSettings.bindSound(
      $("#factory-sound"),
      (enabled) => (soundOn = enabled),
      () => tone(500),
    );
    $("#factory-help").onclick = () => intro(true);
    addEventListener("resize", resize);
    addEventListener("blur", suspend);
    document.addEventListener("visibilitychange", visibility);
    init();
    active = {
      inspect: () => ({
        phase,
        clock,
        elapsed: data.playSeconds,
        stageElapsed: data.stageSeconds,
        mode: data.mode,
        held,
        working,
        attackTimer,
        tool,
        hoveredCellId: hover,
        scanning: scanUntil > performance.now(),
        signal:
          scanUntil > performance.now() && scanSignal && ring && camera
            ? (() => {
                const projected = ring.position.clone().project(camera),
                  bounds = renderer.domElement.getBoundingClientRect();
                return {
                  ...scanSignal,
                  y: ring.position.y,
                  remainingSeconds: Math.max(
                    0,
                    (scanUntil - performance.now()) / 1000,
                  ),
                  screenX: ((projected.x + 1) / 2) * bounds.width + bounds.left,
                  screenY: ((1 - projected.y) / 2) * bounds.height + bounds.top,
                };
              })()
            : null,
        pileRadius: data.pileRadius,
        pileHeight: data.pileHeight,
        orders: data.orders,
        machines: Object.fromEntries(
          Object.entries(machines).map(([id, m]) => [id, !!(m && m.visible)]),
        ),
        stage: data.stage,
        seed: data.seed,
        needleLayout: data.needleLayout || 0,
        coins: data.coins,
        bag: data.bag,
        capacity: capacity(),
        upgrades: { ...data.upgrades },
        remaining: cells.reduce((n, c) => n + c.qty, 0),
        total,
        delivered: [...data.delivered],
        needles: needleCells.map((id, i) => ({
          id,
          qty: cells[id]?.qty,
          taken: data.taken.includes(i),
          delivered: data.delivered.includes(i),
        })),
        visibleCells: cells
          .filter((c) => c.qty > 0 && c.y > 2)
          .slice(-30)
          .map((c) => {
            if (!camera) return { id: c.id };
            const p = new THREE.Vector3(c.x, c.y, c.z).project(camera),
              b = renderer.domElement.getBoundingClientRect();
            return {
              id: c.id,
              x: ((p.x + 1) / 2) * b.width + b.left,
              y: ((1 - p.y) / 2) * b.height + b.top,
            };
          }),
      }),
    };
    return () => {
      alive = false;
      held = false;
      cancelAnimationFrame(raf);
      persist();
      releaseSound();
      audio?.close();
      removeEventListener("resize", resize);
      removeEventListener("blur", suspend);
      document.removeEventListener("visibilitychange", visibility);
      removeEventListener("pagehide", saveOnPageHide);
      layoutObserver.disconnect();
      sceneArt?.disposeToolTextures(machines);
      scene?.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
      renderer?.dispose();
      active = null;
    };
  }
  window.RoamNeedle = { mount, inspect: () => active?.inspect() };
})();
