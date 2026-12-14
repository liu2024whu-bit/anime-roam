/* 清草、出售、升级与自动化；3D草垛中的针需要显露、拾取并送回展台。 */
(() => {
  const A = window.Roam,
    { $, $$ } = A;
  let economy, upgrades, sceneArt, pileRules;
  const economyReady = import("./factory-economy.js");
  const artReady = import("./factory-scene.js");
  const pileReady = import("./factory-pile.js");
  const RING_RADIUS = 0.6;
  const SCAN_SEGMENTS = 180;
  const homeView = { theta: .65, phi: .77, distance: 35 };
  const icon = (i) =>
    `<span class="workshop-icon" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%" aria-hidden="true"></span>`;
  let active;

  /* 目的：挂载工坊场景、操作界面与已有经营进度；编写时间：2026-11-14。 */
  function mount(container, { resume: autoResume = false } = {}) {
    let working = false,
      shopTab = "tools",
      shopMarkup = "",
      nextSale = Infinity,
      machines = { mouse: null, blower: null, cutter: null };
    let alive = true,
      raf,
      THREE,
      renderer,
      scene,
      camera,
      mesh,
      ring,
      scanArc,
      particles,
      clock = 0,
      last = 0,
      phase = "loading",
      held = false,
      pointer = { x: 0, y: 0 },
      fieldPointer = null,
      touchStart = null,
      rotateDrag = null,
      tool = "shovel",
      { theta, phi, distance } = homeView,
      hover = null,
      digging = null,
      attackTimer = 0,
      autoTimer = 0,
      saveTimer = 0,
      carrying = null,
      needleMeshes = [],
      grassVisual = null,
      grainVisual = null,
      grainCells = [],
      updateSquirrel,
      machinePoint,
      digTimer = 0,
      cellTransform,
      scan = null,
      effects = [],
      soundOn = false,
      audio = null,
      soundLast = 0;
    const previous = A.read("needle-factory-v2", null);
    const saved = window.RoamArcadeProgress.canRestoreWorkshop(previous) ? previous : null;
    const priorSize = saved?.remaining?.length || 0;
    let data = saved || {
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
    let cells = [], columns,
      needleCells = [],
      total = 0, remaining = 0,
      width = innerWidth,
      height = innerHeight;
    container.innerHTML = `<section class="factory-shell">
      <div id="factory-world" class="factory-world"><i id="factory-grain-example" aria-hidden="true" hidden></i></div>
      <div id="factory-pin" hidden aria-hidden="true"><i></i><span>定点深挖</span></div>
      <div class="factory-field-actions">
        <button id="factory-collect" class="factory-collect" type="button" hidden>拾取银针</button>
        <div class="factory-grain" id="factory-grain">
          ${icon(9)}<span><strong id="grain-count"></strong><small id="grain-info"></small></span>
          <div id="grain-options" hidden>
            <button type="button" id="grain-hunt">松鼠找针</button>
            <button type="button" id="grain-sale"></button>
          </div>
        </div>
      </div>
      <header class="factory-top">
        <a href="#/arcade?game=needle">游戏大厅</a><strong>清草工坊</strong>
        <span id="factory-coins">金币 0</span><span id="factory-bag">背篓 0 / 250</span>
        <button id="factory-sound" type="button">声音关</button>
        <button id="factory-shop-toggle" type="button" aria-controls="factory-shop" aria-expanded="false">工具工坊</button>
      </header>
      <aside class="factory-shop" id="factory-shop">
        <div class="factory-shop-head">
          <h2>工具工坊</h2>
          <div class="factory-shop-actions">
            <button class="page-guide-launch" type="button" data-page-guide aria-label="使用指引" title="使用指引"><span aria-hidden="true">?</span></button>
            <button id="factory-shop-close" type="button" aria-label="关闭工坊">×</button>
          </div>
        </div>
        <div class="factory-stage"><strong id="factory-stage"></strong><p id="factory-remaining"></p><div><i id="factory-progress"></i></div></div>
        <div id="factory-shop-tabs" class="factory-shop-tabs" role="group" aria-label="选择设备种类"></div>
        <div id="factory-upgrades"></div>
        <details class="factory-orders" open><summary><h3>这一垛的订单</h3></summary><p id="factory-order"></p></details>
      </aside>
      <div class="factory-notice" id="factory-notice" role="status"></div>
      <div class="factory-tools">
        <button id="factory-work" type="button" aria-pressed="false">开始清理</button>
        <button id="factory-sell" type="button" title="卖出当前背篓里的全部草料">出售草料</button>
        <button data-factory-tool="shovel" type="button" aria-pressed="true">草剪</button>
        <button data-factory-tool="fire" id="factory-fire" type="button" disabled>清理器</button>
        <button id="factory-buy-bomb" type="button" aria-pressed="false">爆破包</button>
        <button id="factory-deliver" type="button" hidden>送回展台</button>
        <button id="factory-detect" type="button">探测</button>
        <button id="factory-rotate-left" type="button" aria-label="左转视角">左转</button>
        <button id="factory-rotate-right" type="button" aria-label="右转视角">右转</button>
        <button id="factory-home" type="button" aria-keyshortcuts="0" title="恢复初始角度和距离（0）">视角复位</button>
        <button id="factory-help" type="button">玩法</button>
      </div>
      <div id="factory-overlay" class="factory-overlay"><div class="factory-intro"><h1>正在走进清草工坊…</h1></div></div>
    </section>`;
    const world = $("#factory-world"),
      grainExample = $("#factory-grain-example"),
      pin = $("#factory-pin"),
      detector = $("#factory-detect"),
      overlay = $("#factory-overlay"),
      notice = $("#factory-notice");
    const shell = $(".factory-shell");
    $(".factory-orders", shell).open = !matchMedia("(max-width: 700px), (max-height: 500px) and (orientation: landscape)").matches;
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
    const sellButton = $("#factory-sell");
    $("#factory-work").onclick = () => {
      if (phase !== "playing") return;
      if (working || held) {
        stopDigging();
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
    const fieldActions = $(".factory-field-actions");
    const grainCount = $("#grain-count"), grainInfo = $("#grain-info"),
      grainOptions = $("#grain-options"), grainSale = $("#grain-sale"), grainHunt = $("#grain-hunt");
    const trade = () => economy.grainTrade(data.stage,
      grainCells.filter(id => cells[id].qty <= 0).length, data.grainTrades);
    const buriedNeedle = () => pileRules.deepestNeedle(cells, columns, needleCells, data.delivered, data.taken);
    const digLayer = () => pileRules.diggingLayer(columns, cells[data.grainHunt]);
    function syncGrain() {
      const { spent, count, available, price } = trade();
      const searching = data.grainHunt != null;
      const done = (spent + 1) * economy.BUNDLE_SIZE > grainCells.length;
      const hasTarget = available && !searching && buriedNeedle() != null;
      grainCount.textContent = searching ? "松鼠在找针" : done ? "金穗已兑换" : `金穗 ${count} 束`;
      grainInfo.textContent = searching ? "银针露出来后就能拾取" :
        done ? (count ? "这垛的金穗收齐了" : "最后一束也有金币") :
        !available ? `再收 ${economy.BUNDLE_SIZE - count} 束就能兑换` :
        hasTarget ? "每次用三束" : "没有埋着的针了，可以换金币";
      grainOptions.hidden = !available;
      grainHunt.disabled = !hasTarget;
      grainSale.textContent = `换 ${price} 金币`;
    }
    function redeemGrain(hunt) {
      if (phase !== "playing") return;
      const { spent, available, price } = trade();
      if (!available) return;
      if (hunt) {
        const target = buriedNeedle();
        if (data.grainHunt != null || target == null) return;
        data.grainHunt = target;
        digTimer = 1;
        note("松鼠出发了，看看它会在哪儿停下。", "grain");
      } else {
        data.coins += price;
        note(`卖出三束金穗，收入 ${price} 金币`, "grain");
        shop();
      }
      data.grainTrades = spent + 1;
      tone(880);
      hud();
      persist();
    }
    grainSale.onclick = () => redeemGrain(false);
    grainHunt.onclick = () => redeemGrain(true);

    function dig(dt) {
      if (data.grainHunt == null) return;
      digTimer -= dt;
      if (digTimer > 0) return;
      const layer = digLayer();
      // 沿这一列逐层清理。使用同一套收割和出售规则，防止一格重复计数。
      if (layer) harvest(layer.id, layer.qty, 0, true);
      if (digLayer()) digTimer = .77;
      else {
        data.grainHunt = null;
        hud();
        persist();
      }
    }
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

    const quantity = new Intl.NumberFormat("zh-CN");
    const fmt = (value) => quantity.format(Math.floor(value));

    function note(text, kind = "") {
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
              tabs.dataset.categoryChosen = "";
              shop();
            }),
        );
      }
      $$("[data-shop-tab]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.shopTab === shopTab)),
      );
      nextSale = Infinity;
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
          const price = cost(id);
          const grass = capped || locked ? 0 : economy.grassForUpgrade(price, data.coins, level("processor"));
          const canTrade = grass > 0 && grass <= data.bag;
          if (grass > data.bag) nextSale = Math.min(nextSale, grass);
          const action = level(id) >= u.max ? "已满级" : capped ? "下一垛开放新等级" :
            locked ? "完成第一张订单后开放" : canTrade ? `卖 ${fmt(grass)} 草料补足 · ${fmt(price)} 金币` : fmt(price) + " 金币";
          return `<button class="factory-upgrade ${grass && !canTrade ? "is-unaffordable" : ""}" data-buy-upgrade="${id}" ${canTrade ? `data-sell="${grass}"` : ""} ${capped || locked ? "disabled" : ""}>${icon(u.icon)}<span><strong>${u.name} <b>${level(id)}/${u.max}</b></strong><span>${text}</span><em>${action}</em></span></button>`;
        })
        .join("");
      if (markup === shopMarkup) return;
      const focused = panel.contains(document.activeElement)
        ? document.activeElement.dataset.buyUpgrade
        : null;
      shopMarkup = markup;
      panel.innerHTML = markup;
      $$("[data-buy-upgrade]").forEach(
        (b) => (b.onclick = () => buy(b.dataset.buyUpgrade, Number(b.dataset.sell || 0))),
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
    function buy(id, offered) {
      if (phase !== "playing" || level(id) >= economy.availableLevel(id, data.stage)) return;
      if (id === "burner" && data.orders === 0) return;
      const price = cost(id);
      const grass = economy.grassForUpgrade(price, data.coins, level("processor"));
      if (grass > data.bag) {
        note(`再清理 ${fmt(grass - data.bag)} 草料，就够升级${upgrades[id].name}了。`);
        return;
      }
      // 收割可能刚好让背篓达标，仅在按钮已明确列出卖出数量时兑现。
      if (grass && offered !== grass) return shop();
      if (grass) {
        creditSale(grass);
        data.bag -= grass;
      }
      data.coins = Math.max(0, data.coins - price);
      data.upgrades[id] = level(id) + 1;
      tone(720);
      note((grass ? `卖出 ${fmt(grass)} 草料，` : "") + upgrades[id].name + "已升级！");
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
      if (data.bag >= nextSale) shop();
      const progress = 1 - remaining / (total || 1);
      const activeWork = remaining > 0 && (working || held);
      const work = $("#factory-work");
      work.disabled = remaining <= 0;
      work.textContent = remaining <= 0 ? "草料已清完" : digging ? "停止深挖" : activeWork ? "暂停清理" : remaining < total ? "继续清理" : "开始清理";
      work.title = digging ? "按 Esc 停止深挖" : "Shift + 单击草垛，或将鼠标移到草垛上按 D，沿同一处挖到底。";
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
      const percent = Math.floor(progress * 1000) / 10;
      $("#factory-remaining").textContent = `还剩 ${fmt(remaining)} 草料 · 已清理 ${percent}%`;
      $("#factory-progress").style.setProperty("--factory-cut", progress);
      const blast = $("#factory-buy-bomb");
      blast.textContent = tool === "bomb" ? "取消爆破" : data.bombs
        ? "爆破包 ×" + data.bombs
        : "爆破 · " + economy.blastCost(data.stage, level("processor"));
      blast.setAttribute("aria-pressed", String(tool === "bomb"));
      $("#factory-fire").disabled = !level("burner");
      $("#factory-fire").hidden = !level("burner");
      $("#factory-deliver").hidden = carrying === null;
      const targets = economy.ORDER_TARGETS,
        target = targets[data.orders];
      $("#factory-order").textContent = target
        ? `清理${Math.round(target * 100)}%草料 · 奖励${economy.ORDER_REWARDS[data.orders]}金币`
        : "本垛订单全部完成";
      detector.disabled = detector.hidden = !level("detector");
      syncGrain();
      if (needleCells.length && data.delivered.length === needleCells.length) {
        if (!$("#factory-next")) {
          fieldActions.insertAdjacentHTML("beforeend", `
            <div class="factory-settlement"><div><strong>银针已归位</strong><small id="factory-settled-orders"></small></div>
            <button id="factory-next" class="factory-primary">换下一垛 ${A.icon("right")}</button></div>
          `);
          $("#factory-next").onclick = nextStage;
        }
        const { available, price } = trade();
        $("#factory-settled-orders").textContent = `订单 ${data.orders} / ${targets.length}` +
          (available ? ` · 换垛时金穗折合 ${available * price} 金币` : "");
      }
    }

    /* 目的：保留永久设备并创建实际更大的下一垛；编写时间：2026-11-14。 */
    function nextStage() {
      if (phase !== "playing" || data.delivered.length !== needleCells.length) return;
      claimOrders();
      if (data.bag > 0) sell();
      stopDigging();
      working = false;
      held = false;
      hover = null;
      attackTimer = 0;
      stopScan();
      delete data.pileRadius;
      delete data.pileHeight;
      const { available, price } = trade();
      data.coins += available * price;
      data.grainTrades = 0;
      data.grainHunt = null;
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

    function updateCell(cell, loading = false) {
      cellTransform.position.set(cell.x, cell.y, cell.z);
      cellTransform.scale.setScalar(cell.qty > 0 ? .94 : 0);
      cellTransform.updateMatrix();
      mesh.setMatrixAt(cell.id, cellTransform.matrix);
      if (!loading) {
        mesh.instanceMatrix.addUpdateRange(cell.id * 16, 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (cell.grainIndex !== undefined) {
        grainVisual.setMatrixAt(cell.grainIndex, cellTransform.matrix);
        if (!loading) {
          grainVisual.instanceMatrix.addUpdateRange(cell.grainIndex * 16, 16);
          grainVisual.instanceMatrix.needsUpdate = true;
        }
      }
    }

    /* 目的：重建可恢复的草垛和藏针位置，同时释放旧场景对象；编写时间：2026-11-14。 */
    function makePile() {
      if (grainVisual) {
        scene.remove(grainVisual);
        grainVisual.dispose();
        grainVisual.geometry.dispose();
        grainVisual.material.dispose();
      }
      if (grassVisual) {
        scene.remove(grassVisual);
        grassVisual.dispose();
        grassVisual.geometry.dispose();
        grassVisual.material.dispose();
        grassVisual = null;
      }
      if (mesh) {
        scene.remove(mesh);
        mesh.dispose();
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
      columns = pileRules.pileColumns(cells);
      grainCells = pile.golden;
      grainCells.forEach((id, index) => { cells[id].grainIndex = index; });
      grainVisual = sceneArt.grainHeads(THREE, grainCells.length);
      grainVisual.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      cellTransform ||= new THREE.Object3D();
      needleCells = pile.needles;
      if (!needleCells.includes(data.grainHunt) || !digLayer()) data.grainHunt = null;
      digTimer = 1;
      total = pile.total;
      remaining = cells.reduce((sum, cell) => sum + cell.qty, 0);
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
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const color = new THREE.Color();
      for (const cell of cells) {
        updateCell(cell, true);
        color.setHSL(0.13 + r() * 0.055, 0.35 + r() * 0.2, 0.46 + r() * 0.15);
        mesh.setColorAt(cell.id, color);
      }
      mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      grassVisual = new THREE.InstancedMesh(
        sceneArt.strawGeometry(THREE, pileRules.seededRandom(923)),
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
        if (c.qty > 0 || columns.top(c)?.y > c.y)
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
        if (scan?.target === c.id) stopScan();
        scene.add(m);
        note("草垛里露出银针，拾取后就会归位。");
      }
      $("#factory-collect").hidden = carrying !== null || !needleMeshes.length;
    }

    /* 目的：为实际清理位置生成短暂草屑反馈；编写时间：2026-11-14。 */
    function debris(c, count = 7) {
      if (A.motion.matches) return;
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
    function harvest(
      id,
      amount = power(),
      radius = level("radius") * 0.5,
      automatic = false,
    ) {
      if (phase !== "playing") return;
      const center = cells[id];
      if (!center || center.qty <= 0) return;
      const candidates = columns.near(center, radius, automatic);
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
          columns.clear(c);
          updateCell(c);
          debris(c, automatic ? 3 : 7);
        } else if (!automatic) debris(c, 2);
        if (budget <= 0) break;
      }
      remaining = columns.surface.size ? Math.max(0, remaining - moved) : 0;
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

    function autoTarget(kind) {
      const available = [...columns.surface.values()];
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
    function adjacentWorkCell() {
      const origin = cells[hover] || { x: 0, z: 0 };
      const sameColumn = columns.top(origin);
      if (sameColumn) return sameColumn;
      let nearest = null,
        best = Infinity;
      for (const cell of columns.surface.values()) {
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
    function pick(x, y, headRadius = 0) {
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
      if (!headRadius || hit?.object.userData.needle !== undefined || cells[hit?.instanceId]?.grainIndex !== undefined)
        return hit || null;
      // 麦粒之间存在缝隙。只在第一次点下时吸附附近的可见金穗，连续割草不改目标。
      let nearest, reach = headRadius;
      const head = new THREE.Vector3();
      for (const id of grainCells) {
        const c = cells[id];
        if (c.qty <= 0) continue;
        head.set(c.x, c.y + .85, c.z);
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

    const pinch = window.RoamGamePinch.create(() => {
      const initial = distance;
      touchStart = rotateDrag = fieldPointer = null;
      if (!digging) working = false;
      return (_, ratio) => setDistance(initial / ratio);
    });
    function pointerMove(e) {
      if (window.RoamPageGuide?.active() || pinch.move(e)) return;
      if (e.pointerType === "touch" || touchStart?.shift) {
        if (touchStart?.id !== e.pointerId) return;
        if (!rotateDrag) {
          if (Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) < 9) return;
          rotateDrag = touchStart;
          if (!digging) working = false;
        }
      }
      if (!digging && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 5)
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
      stopDigging();
      pointer = { x, y };
      const hit = pick(x, y, touch ? 16 : 12);
      working = Boolean(hit);
      if (hit) take(hit);
    }
    function releasePointer(e) {
      if (pinch.release(e) || fieldPointer !== e.pointerId) return;
      const tap = touchStart && !rotateDrag && e.type === "pointerup" && phase === "playing" && !window.RoamPageGuide?.active();
      const deep = tap && (touchStart.shift || e.timeStamp - touchStart.time >= 450);
      stopFieldInput();
      if (deep) digAt(e.clientX, e.clientY);
      else if (tap) clearAt(e.clientX, e.clientY, true);
    }
    function stopFieldInput() {
      pinch.reset();
      const canvas = renderer?.domElement;
      const id = fieldPointer;
      fieldPointer = null;
      held = false;
      touchStart = null;
      rotateDrag = null;
      if (id !== null && canvas?.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    // 固定草垛中的一列。转动视角不改变目标，也不会顺手挖到隔壁。
    function stopDigging() {
      if (!digging) return;
      digging = null;
      pin.hidden = true;
      working = false;
      hover = null;
    }
    function digAt(x, y) {
      if (tool === "bomb") return note("先取消爆破，再选一处深挖。");
      const hit = pick(x, y, 12);
      const target = cells[hit?.instanceId];
      if (!target) return note("把鼠标移到草垛上，再按 D。");
      digging = columns.top(target);
      if (!digging) return;
      working = true;
      hover = digging.id;
      attackTimer = 0;
      note("沿着这里往下剪，挖到底或碰到银针就停。");
      hud();
    }
    function digColumn() {
      const top = columns.top(digging);
      if (top) harvest(top.id, power(), 0);
      const next = columns.top(digging);
      const exposed = needleMeshes.some(m => m.position.x === digging.x && m.position.z === digging.z);
      if (!next || exposed) {
        stopDigging();
        if (!exposed) note("这里到底了，换个地方试试。");
        hud();
      } else hover = next.id;
    }
    function focusedKey(event) {
      if (phase !== "playing" || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
          event.defaultPrevented || window.RoamPageGuide?.active() || fieldPointer !== null || pinch.active) return;
      if (event.key === "0") return resetView();
      if (event.code === "KeyD") digAt(pointer.x, pointer.y);
      else if (event.key === "Escape" && digging) {
        stopDigging();
        hud();
      }
    }
    function projectedGrain() {
      return grainCells.filter(id => cells[id].qty > 0).map(id => {
        const cell = cells[id], point = new THREE.Vector3(cell.x, cell.y + .85, cell.z).project(camera);
        return { id, x: (point.x + 1) * width / 2, y: (1 - point.y) * height / 2 };
      });
    }
    // 指引和玩家点击沿用同一套命中判断，转动镜头或换屏后不再框选旧位置。
    function guideGrain() {
      stopFieldInput();
      grainExample.hidden = true;
      if (phase !== "playing" || !camera) return;
      const canvas = renderer.domElement.getBoundingClientRect();
      const right = $("#factory-shop-toggle").offsetWidth ? width : $("#factory-shop").offsetLeft;
      const side = Math.max(30, 2.1 * height * camera.zoom / (distance * 2 * Math.tan(camera.fov * Math.PI / 360)));
      const target = projectedGrain()
        .filter(({ x, y }) => x > side && x < right - side && y > height * .24 && y < height * .73)
        .sort((a, b) => b.x - a.x)
        .find(({ id, x, y }) => pick(canvas.left + x, canvas.top + y, 12)?.instanceId === id);
      if (!target) return;
      grainExample.style.width = side + "px";
      grainExample.style.left = target.x - side / 2 + "px";
      grainExample.style.top = target.y - side / 2 + "px";
      grainExample.hidden = false;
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
        progress = 1 - remaining / (total || 1);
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
          working = held = false;
          hud();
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
      camera.updateMatrixWorld();
    }
    function setDistance(next) {
      distance = Math.max(18, Math.min(58, next));
      positionCamera();
    }
    function resetView() {
      stopFieldInput();
      if (!digging) working = false;
      ({ theta, phi, distance } = homeView);
      positionCamera();
      hud();
    }

    function stopScan() {
      if (!scan) return;
      scan = null;
      scanArc.visible = ring.visible = false;
      detector.textContent = "探测";
      detector.removeAttribute("data-scanning");
      detector.removeAttribute("title");
    }

    // 清理和自动收割都会改变表面高度。其余帧只需更新圆弧，不遍历整垛。
    function showScanSignal() {
      const left = scan.until - data.stageSeconds;
      if (left <= 0) return stopScan();
      const { x, z, radius, seconds } = scan.signal;
      if (scan.remaining !== remaining) {
        let surface = 0;
        for (const cell of columns.surface.values()) {
          if ((cell.x - x) ** 2 + (cell.z - z) ** 2 <= radius ** 2) surface = Math.max(surface, cell.y);
        }
        scan.remaining = remaining;
        ring.position.set(x, surface + 0.5, z);
        ring.scale.setScalar(radius / RING_RADIUS);
      }
      const count = Math.ceil(left);
      if (scan.count !== count) {
        scan.count = count;
        detector.textContent = `探测 ${count}秒`;
      }
      const progress = (A.motion.matches ? count : left) / seconds;
      scanArc.geometry.setDrawRange(0, 6 * Math.ceil(SCAN_SEGMENTS * progress));
      scanArc.visible = ring.visible = true;
    }

    /* 目的：让三维画布适应当前游戏区域的尺寸；编写时间：2026-11-14。 */
    function resize() {
      width = world.clientWidth || innerWidth;
      height = world.clientHeight || innerHeight;
      if (renderer) {
        renderer.setSize(width, height);
        const shop = $("#factory-shop");
        const inset = $("#factory-shop-toggle").offsetWidth ? 0 : Math.max(0, width - shop.offsetLeft);
        // 在竖屏或偏窄的窗口中也能完整看见草垛，两侧保留取穗空间。
        camera.zoom = Math.min(1, (width - inset) * 1.18 / height);
        camera.setViewOffset(width, height, inset / 2, 0, width, height);
        const guiding = window.RoamPageGuide?.active();
        if (phase === "intro" || guiding) renderer.render(scene, camera);
        if (guiding) guideGrain();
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
        world.append(renderer.domElement);
        scene = new THREE.Scene();
        scene.fog = new THREE.Fog("#c8d8ba", 55, 95);
        camera = new THREE.PerspectiveCamera(42, 1, 0.1, 150);
        positionCamera();
        updateSquirrel = sceneArt.buildWorkshop(
          THREE, scene, pileRules.seededRandom(9473), () => alive,
        );
        sceneArt.loadMachines(THREE, scene, machines, () => alive);
        ring = new THREE.Mesh(
          new THREE.TorusGeometry(RING_RADIUS, 0.035, 8, 40),
          new THREE.MeshBasicMaterial({ color: "#f9f1c2" }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.visible = false;
        scanArc = new THREE.Mesh(
          new THREE.RingGeometry(.45, .54, SCAN_SEGMENTS, 1, Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: "#246955", side: THREE.DoubleSide }),
        );
        scanArc.visible = false;
        ring.add(scanArc);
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
        machinePoint = new THREE.Vector3();
        resize();
        intro();
        shop();
        hud();
        renderer.domElement.onpointerdown = (e) => {
          if (phase !== "playing" || window.RoamPageGuide?.active() || pinch.down(e) ||
              fieldPointer !== null || !e.isPrimary || ![0, 2].includes(e.button)) return;
          if (e.pointerType !== "touch") renderer.domElement.setPointerCapture(e.pointerId);
          fieldPointer = e.pointerId;
          if (e.pointerType === "touch" || (e.shiftKey && e.button === 0)) {
            touchStart = { id: e.pointerId, x: e.clientX, y: e.clientY, shift: e.shiftKey, time: e.timeStamp };
            return;
          }
          if (e.button === 2) {
            if (!digging) working = false;
            rotateDrag = { x: e.clientX, y: e.clientY };
            return;
          }
          held = true;
          clearAt(e.clientX, e.clientY);
        };
        renderer.domElement.onpointermove = pointerMove;
        renderer.domElement.onpointerup = releasePointer;
        renderer.domElement.onpointercancel = releasePointer;
        renderer.domElement.onlostpointercapture = releasePointer;
        renderer.domElement.oncontextmenu = (e) => e.preventDefault();
        renderer.domElement.addEventListener(
          "wheel",
          (e) => {
            if (e.ctrlKey || e.metaKey || phase !== "playing" || window.RoamPageGuide?.active()) return;
            e.preventDefault();
            setDistance(distance + e.deltaY * 0.025);
          },
          { passive: false },
        );
        raf = requestAnimationFrame(frame);
        if (autoResume && priorSize === cells.length) $("#factory-start").click();
      } catch (e) {
        if (!alive) return;
        overlay.innerHTML =
          location.protocol === "file:"
            ? '<div class="factory-intro"><h1>请从本地预览打开工坊</h1><p>工坊的3D资源需要通过本地服务加载。<br>请先在项目文件夹双击「启动预览.cmd」，再打开下方入口。</p><a class="factory-primary" href="http://127.0.0.1:4174/#/needle">打开本地预览工坊</a><a href="#/arcade">返回游戏大厅</a></div>'
            : '<div class="factory-intro"><h1>工坊暂时打不开</h1><p>可以先重新加载。若仍打不开，请检查浏览器的 WebGL 和硬件加速。</p><button id="factory-retry" class="factory-primary" type="button">重新加载工坊</button><a href="#/arcade">返回游戏大厅</a></div>';
        const retry = $("#factory-retry", overlay);
        if (retry) retry.onclick = () => location.reload();
      }
    }

    function intro(paused = false) {
      stopDigging();
      working = false;
      stopFieldInput();
      attackTimer = 0;
      phase = "intro";
      overlay.hidden = false;
      overlay.dataset.scene = paused ? "pause" : "welcome";
      overlay.innerHTML = `<div class="factory-intro">
        <a class="factory-menu-back" href="#/arcade?game=needle">${A.icon("left")} 游戏大厅</a>
        <h1 data-title-art="arcade-needle">清草工坊</h1>
        <p class="factory-intro-lead">${paused ? `第 ${data.stage} 垛 · 找回 ${data.delivered.length} 根银针，共 ${needleCells.length} 根`
          : "剪草卖钱，换一套能自己干活的机器。找齐银针，就能换下一垛。"}</p>
        <div class="factory-mode" role="group" aria-label="经营节奏">
          <button type="button" data-factory-mode="relaxed" aria-pressed="${data.mode === "relaxed"}"><strong>慢慢经营</strong><small>常规产量</small></button>
          <button type="button" data-factory-mode="burst" aria-pressed="${data.mode === "burst"}"><strong>快速清理</strong><small>手动 +70% · 自动 +35%</small></button>
        </div>
        <button type="button" id="factory-start" class="factory-primary">${saved || paused ? "继续经营" : "开工"}</button>
        <p class="factory-intro-controls"><span>单击剪草，Shift ＋ 单击往下挖。右键拖动转向，滚轮缩放，按 0 复位。</span><span>轻点剪草，长按松开往下挖。单指拖动转向，双指缩放。</span></p>
      </div>`;
      A.mountTitleArt(overlay);
      const modes = $$("[data-factory-mode]", overlay);
      for (const button of modes) button.onclick = () => {
        data.mode = button.dataset.factoryMode;
        for (const choice of modes) choice.setAttribute("aria-pressed", String(choice === button));
        shop();
      };
      const startButton = $("#factory-start", overlay);
      if (paused) startButton.focus({ preventScroll: true });
      startButton.onclick = (event) => {
        last = performance.now();
        phase = "playing";
        if (raf == null) raf = requestAnimationFrame(frame);
        overlay.hidden = true;
        window.RoamPageMotion.sequence([$(".factory-top"), $(".factory-tools")], { distance: 7, duration: 225, step: 48 });
        if (!event.detail) $("#factory-work").focus({ preventScroll: true });
        if (carrying !== null) deliverNeedle();
        if (!paused && remaining === total)
          note(`点草垛就能开剪。每束金穗另赚 ${economy.GOLDEN_TUFT_REWARD} 金币，三束能请松鼠找针。`);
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
      if (window.RoamPageGuide?.active()) {
        raf = requestAnimationFrame(frame);
        return;
      }
      clock += dt;
      attackTimer =
        phase === "playing" && (held || working) ? attackTimer - dt : 0;
      if (phase === "playing") {
        data.playSeconds += dt;
        data.stageSeconds += dt;
        if ((held || working) && !rotateDrag && attackTimer <= 0) {
          let work = 0;
          while ((held || working) && attackTimer <= 0 && work++ < 8) {
            attackTimer += tool === "fire" ? 0.09 : 0.12;
            if (digging) {
              digColumn();
              continue;
            }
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
        dig(dt);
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
      const reduced = A.motion.matches;
      updateSquirrel(dt, clock, theta, digLayer(), reduced);
      if (digging && hover != null) {
        const cell = cells[hover];
        const p = machinePoint.set(cell.x, cell.y + .55, cell.z).project(camera);
        pin.hidden = false;
        pin.style.transform = `translate3d(${(1 + p.x) * width / 2}px,${(1 - p.y) * height / 2}px,0)`;
        const layers = Math.round((digging.y - cell.y) / .48);
        if (pin.dataset.layers !== String(layers)) {
          pin.dataset.layers = String(layers);
          pin.lastElementChild.textContent = layers ? `已挖 ${layers} 层` : "定点深挖";
        }
      }
      if (!reduced) needleMeshes.forEach((m) => {
        m.rotation.y += dt;
        m.material.emissiveIntensity = 0.3 + Math.sin(clock * 4) * 0.3;
      });
      if (scan) {
        showScanSignal();
      } else if (hover !== null && cells[hover]?.qty > 0) {
        ring.visible = !digging && (held || working);
        const c = cells[hover];
        ring.position.set(c.x, c.y + 0.26, c.z);
        ring.scale.setScalar(1 + level("radius") * 0.3);
      } else ring.visible = false;
      for (const kind in machines) {
        const machine = machines[kind];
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
            const target = machine.userData.target;
            target.x = c.x;
            target.y = c.y + .8;
            target.z = c.z;
            machine.material.rotation = reduced ? 0 : Math.sin(clock * 18) * 0.12;
          }
          const target = machine.userData.target;
          machine.position.lerp(
            machinePoint.set(
              target.x,
              target.y + (reduced ? 0 : Math.sin(clock * 5) * 0.12),
              target.z,
            ),
            Math.min(1, dt * 3),
          );
        }
      }
      const wind = grassVisual?.material.userData.shader;
      if (wind && !reduced) wind.uniforms.factoryTime.value = clock;
      renderer.render(scene, camera);
      if (note.until && note.until < now) {
        notice.classList.remove("show");
        note.until = 0;
      }
      raf = requestAnimationFrame(frame);
    }
    sellButton.onclick = sell;
    $("#factory-buy-bomb").onclick = () => {
      if (phase !== "playing") return;
      if (tool === "bomb") {
        setTool(level("burner") ? "fire" : "shovel");
        hud();
        return;
      }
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
        shop();
      }
      stopDigging();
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
    detector.onclick = () => {
      if (phase !== "playing" || !level("detector")) return;
      const target = pileRules.detectorTarget(cells, columns, needleCells, data.delivered, data.taken);
      if (target === null) {
        note(needleMeshes.length ? "银针都露出来了，点「拾取银针」收好。" : "这一垛的银针都已找到。");
        return;
      }
      const signal = economy.detectorSignal(level("detector"), data.seed, target, cells[target]);
      if (!signal) return;
      stopDigging();
      working = false;
      held = false;
      hover = null;
      attackTimer = 0;
      scan = { signal, target, until: data.stageSeconds + signal.seconds };
      detector.setAttribute("data-scanning", "");
      detector.title = "再点一次，重新计时";
      hud();
      showScanSignal();
      note("银针就埋在圈里。选一处往下挖，信号快消失时可再探一次。");
    };
    $("#factory-rotate-left").onclick = () => {
      theta -= 0.45;
      positionCamera();
    };
    $("#factory-rotate-right").onclick = () => {
      theta += 0.45;
      positionCamera();
    };
    $("#factory-home").onclick = resetView;
    const shopToggle = $("#factory-shop-toggle"), shopPanel = $("#factory-shop");
    function setShopOpen(open) {
      shopPanel.classList.toggle("open", open);
      shopToggle.setAttribute("aria-expanded", String(open));
      (open ? $("#factory-shop-close") : shopToggle).focus({ preventScroll: true });
      if (open) window.RoamPageMotion.reveal(shopPanel, { scope: "panel", distance: 8, duration: 210 });
    }
    shopToggle.onclick = () => setShopOpen(!shopPanel.classList.contains("open"));
    $("#factory-shop-close").onclick = () => setShopOpen(false);
    shopPanel.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && shopPanel.classList.contains("open")) {
        event.preventDefault();
        setShopOpen(false);
      }
    });
    const releaseSound = window.RoamGameSettings.bindSound(
      $("#factory-sound"),
      (enabled) => (soundOn = enabled),
      () => tone(500),
    );
    $("#factory-help").onclick = () => intro(true);
    addEventListener("resize", resize);
    addEventListener("keydown", focusedKey);
    addEventListener("blur", suspend);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("roam-guide-open", guideGrain);
    init();
    active = {
      inspect: () => ({
        phase,
        clock,
        elapsed: data.playSeconds,
        stageElapsed: data.stageSeconds,
        view: { theta, phi, distance },
        mode: data.mode,
        held,
        working,
        focusedColumn: digging?.id ?? null,
        attackTimer,
        tool,
        hoveredCellId: hover,
        scanning: Boolean(scan),
        signal:
          scan && ring && camera
            ? (() => {
                const projected = ring.position.clone().project(camera),
                  bounds = renderer.domElement.getBoundingClientRect();
                return {
                  ...scan.signal,
                  y: ring.position.y,
                  remainingSeconds: Math.max(
                    0,
                    scan.until - data.stageSeconds,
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
        remaining,
        total,
        delivered: [...data.delivered],
        grain: economy && cells.length ? {
          ...trade(), digging: data.grainHunt != null,
          heads: projectedGrain(),
        } : null,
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
      stopFieldInput();
      cancelAnimationFrame(raf);
      persist();
      releaseSound();
      audio?.close();
      removeEventListener("resize", resize);
      removeEventListener("keydown", focusedKey);
      removeEventListener("blur", suspend);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("roam-guide-open", guideGrain);
      removeEventListener("pagehide", saveOnPageHide);
      layoutObserver.disconnect();
      sceneArt?.disposeToolTextures(machines);
      scene?.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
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
