/* 叠牌界面与单局交互。 */
(() => {
  const A = window.Roam,
    { $, $$ } = A;
  const Rules = window.RoamTilesRules,
    Session = window.RoamTilesSession,
    Daily = window.RoamTilesDaily,
    { iconIndex, labels } = Rules;
  const lobby = "#/arcade?game=tiles";
  const regularRound = "tiles-round";
  const dailyRound = "tiles-daily-round";
  const dailyBest = "tiles-daily-best";
  const symbol = (name) => {
    const i = iconIndex[name] ?? 0;
    return `<span class="painted-icon" aria-hidden="true" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%"></span>`;
  };
  let active;
  function mount(container) {
    let level = 1,
      seed = Date.now() % 2147483647,
      day = "",
      classic = false,
      tiles = [],
      tray = [],
      history = [],
      recent = [],
      practice = null,
      bridgeFrom = null,
      phase = "intro",
      moves = 0,
      clears = 0,
      tools = { undo: 3, shuffle: 2, hint: 3 },
      solution = [],
      started = 0,
      elapsed = 0,
      toolsUsed = 0,
      saveTimer,
      focusId = null,
      pauseReturnFocus = null,
      muted = true,
      audio = null;
    container.innerHTML = `<section class="tiles-shell">
      <header class="tiles-top"><a href="${lobby}">${A.icon("left")} 游戏大厅</a><strong>叠牌</strong><button id="tiles-sound">声音关</button></header>
      <div class="tiles-status">
        <h1 id="tiles-level"><span id="tiles-stage-number"></span><span id="tiles-stage-name"></span></h1>
        <p><span id="tiles-progress"></span><span id="tiles-space"></span></p>
      </div>
      <div class="tiles-board-wrap"><div id="tiles-board" class="tiles-board" role="group" aria-label="叠放的图案牌，方向键选牌，回车取牌"></div></div>
      <div class="tiles-tray" id="tiles-tray" role="group" aria-label="暂存槽"></div>
      <p id="tiles-message" class="tiles-message" role="status"></p>
      <div class="tiles-tools"><button id="tiles-undo">撤回</button><button id="tiles-shuffle">洗牌</button><button id="tiles-hint">提示</button><button id="tiles-practice-exit" hidden>返回复盘</button><button id="tiles-pause" title="暂停（Esc）" aria-keyshortcuts="Escape">暂停</button></div>
      <div class="tiles-overlay" id="tiles-overlay"></div>
    </section>`;
    const overlay = $("#tiles-overlay");
    const board = $("#tiles-board");
    const boardWrap = board.parentElement;
    let renderedDeck, coverGraph, tileNodes = [], columns = 7, rows = 7, hintedButton;
    const bridgeOptions = new Set(), bridgeEnds = new Set();
    const bridgeMessage = "下层翻出了第三张，取亮着金边的牌即可消除。";
    const boardSizeObserver = new ResizeObserver(sizeBoard);
    boardSizeObserver.observe(boardWrap);
    const trayElement = $("#tiles-tray");
    const boardControls = [...overlay.parentElement.children].filter(
      (element) => element !== overlay,
    );
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", window.RoamGames.title("tiles"));
    overlay.setAttribute("aria-modal", "true");
    overlay.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const actions = overlay.querySelectorAll("button:not(:disabled), a[href]");
      const first = actions[0], last = actions[actions.length - 1];
      if (document.activeElement !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    });
    function setOverlayOpen(open, scene = "") {
      overlay.dataset.scene = scene;
      overlay.hidden = !open;
      for (const element of boardControls) element.inert = open;
      if (open) {
        overlay.scrollTop = 0;
        $$(".tile-flight").forEach((node) => node.remove());
      }
    }
    const recordStore = (useClassic) => useClassic ? "tiles-records" : "tiles-challenge-records";
    function readRecords(key) {
      const saved = A.read(key, {});
      return saved && typeof saved === "object" && !Array.isArray(saved) ? { ...saved } : {};
    }
    const challengeRecords = readRecords(recordStore(false));
    const classicRecords = readRecords(recordStore(true));
    const legacyBest = A.read("tiles-best", null);
    if (!classicRecords[2] && Number.isFinite(legacyBest?.seconds)) classicRecords[2] = legacyBest;
    const stage = () => Session.settings(level, classic);
    const roundKey = () => day ? dailyRound : regularRound;
    const stageLabel = () => practice ? "残局练习" : day ? "今日牌局" : `第${level}关`;
    function position() {
      return { removed: tiles.map(({ removed }) => removed), tray: [...tray], moves, clears, bridgeFrom };
    }
    function applyPosition(position) {
      tiles.forEach((tile, index) => { tile.removed = position.removed[index]; });
      coverGraph = Rules.coverGraph(tiles);
      ({ moves, clears } = position);
      bridgeFrom = position.bridgeFrom ?? null;
      tray = [...position.tray];
    }
    function syncMode(daily) {
      const params = A.routeParams();
      if (daily) params.set("mode", "daily");
      else params.delete("mode");
      const hash = "#/tiles" + (params.size ? "?" + params : "");
      if (hash !== location.hash) window.history.replaceState(window.history.state, "", hash);
    }
    function dailyRecord(date) {
      const record = A.read(dailyBest, null);
      return record?.date === date && Number.isFinite(record.seconds) ? record : null;
    }
    function dailyProgress(date) {
      const pending = Session.restore(A.read(dailyRound, null));
      return pending?.day === date ? pending : null;
    }
    const roundTime = () =>
      elapsed + (phase === "playing" ? performance.now() - started : 0);
    function persist() {
      clearTimeout(saveTimer);
      if (practice || !["playing", "paused"].includes(phase)) return;
      A.save(
        roundKey(),
        Session.capture({
          seed,
          level,
          classic,
          day,
          tiles,
          tray,
          history,
          moves,
          clears,
          bridgeFrom,
          tools,
          toolsUsed,
          elapsed: roundTime(),
        }),
      );
    }
    function queueSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persist, 180);
    }
    function clearRound() {
      clearTimeout(saveTimer);
      A.save(roundKey(), null);
    }
    function tone(freq) {
      if (muted) return;
      try {
        audio ||= new AudioContext();
        const o = audio.createOscillator(),
          g = audio.createGain();
        o.type = "sine";
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.045, audio.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
        o.connect(g);
        g.connect(audio.destination);
        o.start();
        o.stop(audio.currentTime + 0.13);
      } catch {}
    }
    const blocked = (tile) => Boolean(coverGraph.counts[tile.id]) || Rules.isSealed(tile, clears);
    function build(target) {
      $$(".tile-flight").forEach((n) => n.remove());
      level = target;
      classic = false;
      const generated = Rules.generate(target, seed);
      tiles = generated.tiles;
      solution = generated.solution;
      tray = [];
      history = [];
      recent = [];
      practice = null;
      bridgeFrom = null;
      moves = 0;
      clears = 0;
      tools = { ...stage().tools };
      toolsUsed = 0;
      elapsed = 0;
      focusId = null;
      phase = "playing";
      started = performance.now();
      setOverlayOpen(false);
      draw();
      persist();
      $("#tiles-message").textContent = stage().text;
      focusTile();
    }

    function resume(pending) {
      ({
        seed, level, classic, day, tiles, tray, history, moves, clears, bridgeFrom,
        tools, toolsUsed, elapsed, solution,
      } = pending);
      recent = [];
      practice = null;
      focusId = null;
      syncMode(Boolean(day));
      started = performance.now();
      phase = "playing";
      setOverlayOpen(false);
      draw();
      persist();
      $("#tiles-message").textContent = bridgeFrom !== null ? bridgeMessage : classic ? "已继续旧版牌局，暂存槽为七格。" : stage().text;
      focusTile();
    }

    function startDaily() {
      const game = Daily.forDate(A.today());
      const pending = dailyProgress(game.day);
      if (pending) return resume(pending);
      ({ day, seed } = game);
      syncMode(true);
      build(game.level);
    }

    function startLevel(target) {
      day = "";
      seed = Date.now() % 2147483647;
      syncMode(false);
      build(target);
    }
    function sizeBoard() {
      const width = boardWrap.clientWidth, height = boardWrap.clientHeight;
      if (Math.min(width, height) < 32) return;
      const unit = Math.min(columns < 5 ? 88 : 70, (width - 4) / columns, (height - 4) / rows);
      board.style.setProperty("--unit", unit + "px");
      board.style.setProperty("--size", unit - 4 + "px");
      board.style.width = unit * columns - 4 + "px";
      board.style.height = unit * rows - 4 + "px";
    }
    function mountDeck() {
      const xs = tiles.map((t) => t.x), ys = tiles.map((t) => t.y);
      const left = Math.min(...xs), top = Math.min(...ys);
      columns = Math.max(...xs) - left + 1;
      rows = Math.max(...ys) - top + 1;
      tileNodes = tiles.map((tile) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "puzzle-tile";
        button.dataset.tile = tile.id;
        button.style.setProperty("--x", tile.x - left);
        button.style.setProperty("--y", tile.y - top);
        button.style.setProperty("--z", tile.z);
        button.innerHTML = symbol(tile.type) + (tile.seal ? `<span class="tile-seal" aria-hidden="true">封 ${tile.seal}</span>` : "");
        return button;
      });
      board.replaceChildren(...tileNodes);
      renderedDeck = tiles;
      coverGraph = Rules.coverGraph(tiles);
      sizeBoard();
    }
    function focusTile() {
      $("[data-tile][tabindex='0']", board)?.focus({ preventScroll: true });
    }
    board.addEventListener("focusin", (event) => {
      const target = event.target;
      if (!target.matches("[data-tile]:not(:disabled, [aria-disabled='true'])")) return;
      const previous = $("[data-tile][tabindex='0']", board);
      if (previous && previous !== target) previous.tabIndex = -1;
      target.tabIndex = 0;
      focusId = Number(target.dataset.tile);
    });
    function draw(newlyCleared = false) {
      const focusedTile = board.contains(document.activeElement);
      if (renderedDeck !== tiles) mountDeck();
      if (hintedButton) {
        hintedButton.classList.remove("hinted");
        hintedButton.removeAttribute("aria-describedby");
        hintedButton = null;
      }
      const origin = focusId === null ? null : tiles[focusId];
      const config = stage();
      const free = config.slots - tray.length;
      const held = new Map();
      for (const tile of tray) held.set(tile.type, (held.get(tile.type) || 0) + 1);
      bridgeOptions.clear();
      bridgeEnds.clear();
      if (bridgeFrom !== null) {
        for (const id of Rules.bridgeTargets(tiles, coverGraph, tiles[bridgeFrom], held, clears)) bridgeEnds.add(id);
      }
      let distance = Infinity;
      const remain = [];
      focusId = null;
      for (const tile of tiles) {
        const button = tileNodes[tile.id];
        if (button.hidden !== tile.removed) button.hidden = tile.removed;
        if (tile.removed) {
          if (button.tabIndex !== -1) button.tabIndex = -1;
          if (!button.disabled) button.disabled = true;
          continue;
        }
        const covered = Boolean(coverGraph.counts[tile.id]);
        const sealed = Rules.isSealed(tile, clears);
        remain.push({ tile, covered, sealed });
        if (covered || sealed) continue;
        if (bridgeFrom !== null && !bridgeEnds.has(tile.id)) continue;
        if (!practice && config.bridge && free === 1 && Rules.bridgeTargets(tiles, coverGraph, tile, held, clears).length) bridgeOptions.add(tile.id);
        const cost = origin ? (tile.x - origin.x) ** 2 + (tile.y - origin.y) ** 2 : 0;
        if (cost >= distance) continue;
        focusId = tile.id;
        distance = cost;
      }
      $("#tiles-stage-number").textContent = stageLabel();
      $("#tiles-stage-name").textContent = config.name;
      $("#tiles-progress").textContent = practice ? `还有 ${3 - (moves - practice.start.moves)} 步` :
        `已消除 ${clears}组 · 剩 ${remain.length}张${classic ? " · 旧版牌局" : ""}`;
      const space = $("#tiles-space");
      space.textContent = bridgeFrom === null ? `空槽 ${free}/${config.slots}` : "接一手";
      space.classList.toggle("is-tight", free <= 2);
      board.classList.toggle("bridge-active", bridgeFrom !== null);
      for (const { tile: t, covered, sealed } of remain) {
          const button = tileNodes[t.id];
          const opened = newlyCleared && t.seal === clears && !covered;
          const pair = (level === 1 || classic) && held.get(t.type) === 2 && !covered && !sealed;
          const bridge = bridgeOptions.has(t.id), end = bridgeEnds.has(t.id);
          const disabled = covered || (bridgeFrom !== null && !end);
          const label = labels[t.type] + (covered ? "，被遮挡" : "") + (sealed ? `，消除${t.seal}组后解封` : "") +
            (bridge ? "，可翻出第三张" : end ? "，接牌消除" : "");
          const classes = `puzzle-tile${covered ? " covered" : ""}${sealed ? " sealed" : ""}${opened ? " seal-opened" : ""}${pair ? " pair-ready" : ""}${bridge ? " bridge-start" : end ? " bridge-end" : ""}`;
          if (button.className !== classes) button.className = classes;
          if (button.disabled !== disabled) button.disabled = disabled;
          if (sealed !== button.hasAttribute("aria-disabled")) {
            if (sealed) button.setAttribute("aria-disabled", "true");
            else button.removeAttribute("aria-disabled");
          }
          if (button.getAttribute("aria-label") !== label) button.setAttribute("aria-label", label);
          if (t.seal) button.lastElementChild.hidden = !sealed;
          const tabIndex = t.id === focusId ? 0 : -1;
          if (button.tabIndex !== tabIndex) button.tabIndex = tabIndex;
      }
      trayElement.style.setProperty("--slots", config.slots);
      trayElement.setAttribute("aria-label", `暂存槽，已用${tray.length}格，共${config.slots}格`);
      trayElement.innerHTML = Array.from({ length: config.slots }, (_, index) => {
        const tile = tray[index];
        return `<div class="tray-slot${tile ? " occupied" : ""}${tile && held.get(tile.type) === 2 ? " has-pair" : ""}"${tile ? ` role="img" aria-label="${labels[tile.type]}"` : ""}>${tile ? symbol(tile.type) : ""}</div>`;
      }).join("");
      trayElement.classList.toggle("tray-danger", free <= 2);
      for (const key of ["undo", "shuffle", "hint"]) {
        const button = $("#tiles-" + key);
        button.textContent = { undo: "撤回", shuffle: "洗牌", hint: "提示" }[key] + " " + tools[key];
        button.hidden = Boolean(practice) || !config.tools[key];
        button.disabled = !tools[key] || (key === "undo" ? !history.length : bridgeFrom !== null);
      }
      $("#tiles-practice-exit").hidden = !practice;
      if (focusedTile && phase === "playing") focusTile();
    }
    board.onclick = (event) => {
      const tile = event.target.closest("[data-tile]");
      if (tile) select(Number(tile.dataset.tile));
    };
    board.onkeydown = (event) => {
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      const current = tiles[event.target.dataset.tile];
      if (!direction || !current || phase !== "playing") return;
      event.preventDefault();
      const [x, y] = direction;
      let nearest, distance = Infinity;
      for (const tile of tiles) {
        const dx = tile.x - current.x, dy = tile.y - current.y;
        const forward = dx * x + dy * y;
        const cost = forward + 2 * Math.abs(dx * y - dy * x);
        if (forward <= 0 || cost >= distance || tile.removed || blocked(tile) || (bridgeFrom !== null && !bridgeEnds.has(tile.id))) continue;
        nearest = tile;
        distance = cost;
      }
      if (nearest) $(`[data-tile="${nearest.id}"]`, board)?.focus({ preventScroll: true });
    };
    function select(id) {
      if (phase !== "playing") return;
      const tile = tiles[id],
        origin = $(`[data-tile="${id}"]`)?.getBoundingClientRect();
      if (!tile || tile.removed || coverGraph.counts[id] || (bridgeFrom !== null && !bridgeEnds.has(id))) return;
      if (Rules.isSealed(tile, clears)) {
        $("#tiles-message").textContent = `这张牌还需消除 ${tile.seal - clears} 组才能解封。`;
        return;
      }
      const before = practice ? null : position();
      const completingBridge = bridgeFrom !== null;
      bridgeFrom = bridgeOptions.has(id) ? id : null;
      if (before && tools.undo) {
        history.push(before);
        if (history.length > tools.undo) history.shift();
      }
      tile.removed = true;
      for (const lower of coverGraph.opens[id]) coverGraph.counts[lower]--;
      tray.push({ id, type: tile.type });
      const order = [...new Set(tray.map((t) => t.type))];
      tray.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
      moves++;
      const cleared = tray.filter((t) => t.type === tile.type).length === 3;
      const landing = cleared ? tray.findIndex((t) => t.type === tile.type) + 1 : tray.findIndex((t) => t.id === id);
      if (cleared) {
        tray = tray.filter((t) => t.type !== tile.type);
        clears++;
        const opened = tiles.filter((t) => t.seal === clears).length;
        $("#tiles-message").textContent = completingBridge ? "接上了！三张消除，槽位腾出来了。" : opened ? `三张消除，已解封 ${opened} 张牌。` : "三张消除！";
        tone(700);
        if (!A.motion.matches)
          trayElement.animate([{ scale: "1" }, { scale: "1.035" }, { scale: "1" }], {
            duration: 210,
          });
      } else {
        tone(350 + tray.length * 35);
        const free = stage().slots - tray.length;
        $("#tiles-message").textContent = free === 1
          ? "只剩一格，下一张必须凑成三张。"
          : free === 2 ? "还有两格，先想好接下来两步。"
          : stage().seals ? "封牌按累计消除组数打开。" : "";
      }
      const free = stage().slots - tray.length;
      const won = tiles.every((t) => t.removed);
      const sealed = Boolean(!won && stage().seals && !tiles.some((t) => !t.removed && !blocked(t)));
      if (before) {
        recent.push({ before, type: tile.type, cleared, free });
        if (recent.length > 6) recent.shift();
      }
      draw(cleared);
      if (bridgeFrom !== null) $("#tiles-message").textContent = bridgeMessage;
      else if (bridgeOptions.size) $("#tiles-message").textContent = "只剩一格。拿金角牌能翻出第三张，再接一手。";
      if (practice) {
        if (cleared) return practiceResult(true);
        if (moves - practice.start.moves >= 3 || !free || sealed) return practiceResult(false);
        if (practice.guided) {
          if (practice.line[moves - practice.start.moves - 1] === id) guidePractice();
          else {
            practice.guided = false;
            $("#tiles-message").textContent = "换个走法也可以，试着在剩余步数内凑齐三张。";
          }
        }
      } else {
        if (won) return complete();
        if ((!free && bridgeFrom === null) || sealed) return lose(sealed && free > 0);
        queueSave();
      }
      if (origin && !A.motion.matches) {
        const ghost = document.createElement("div");
        ghost.className = "tile-flight";
        ghost.innerHTML = symbol(tile.type);
        Object.assign(ghost.style, {
          left: origin.left + "px",
          top: origin.top + "px",
          width: origin.width + "px",
          height: origin.height + "px",
        });
        document.body.append(ghost);
        const destination = trayElement.children[landing].getBoundingClientRect();
        const x = destination.left - origin.left + (destination.width - origin.width) / 2;
        const y = destination.top - origin.top + (destination.height - origin.height) / 2;
        const scale = Math.min(.92, destination.width / origin.width, destination.height / origin.height);
        ghost.animate(
          [
            { transform: "translate(0,0) scale(1)", opacity: 1 },
            {
              transform: `translate(${x}px,${y}px) scale(${scale})`,
              opacity: 0.5,
            },
          ],
          { duration: 260, easing: "cubic-bezier(.2,.8,.3,1)" },
        ).onfinish = () => ghost.remove();
      }
    }
    function complete() {
      elapsed = roundTime();
      phase = "complete";
      setOverlayOpen(true);
      clearRound();
      const records = classic ? classicRecords : challengeRecords;
      const seconds = Math.round(elapsed / 1000),
        record = { moves, seconds, toolsUsed, date: day || A.today() },
        best = Session.betterRecord(record, day ? dailyRecord(day) : records[level]);
      if (best) {
        if (day) A.save(dailyBest, record);
        else {
          records[level] = record;
          A.save(recordStore(classic), records);
          if (classic && level === 2) A.save("tiles-best", record);
        }
      }
      const final = level === Rules.levels.length;
      const headline = day ? "今日牌局，通过！"
        : final ? "环廊终局，通过！" : level === 2 ? "你过了第二关！" : `第${level}关，通过`;
      overlay.innerHTML = `<div class="tiles-result"><div class="tile-trophy">${symbol(stage().icon)}</div><h1>${headline}</h1>
        <p>${clears}组消除 · ${seconds}秒<br>${toolsUsed ? `使用 ${toolsUsed}次道具` : "独立完成，未用道具"}${best ? day ? " · 今日最佳" : " · 本关最佳" : ""}</p>
        <button class="tiles-primary" id="tiles-next">${day ? "回到选关" : final ? "再挑战一副终局" : `进入第${level + 1}关`}</button>
        <div class="tiles-result-actions"><button id="tiles-replay">重玩${day ? "今日牌局" : "本关"}</button>${day ? "" : '<button id="tiles-levels">选择关卡</button>'}<a href="${lobby}">回到大厅</a></div></div>`;
      $("#tiles-next").onclick = () => {
        if (day) return showIntro();
        if (final) seed = (seed + 9719) % 2147483647;
        build(final ? level : level + 1);
      };
      $("#tiles-replay").onclick = () => build(level);
      if (!day) $("#tiles-levels").onclick = showIntro;
      $("#tiles-next").focus({ preventScroll: true });
    }
    function lose(sealed = false) {
      elapsed = roundTime();
      phase = "lost";
      clearRound();
      showLoss(sealed);
    }
    function showLoss(sealed) {
      setOverlayOpen(true, "review");
      const canUndo = tools.undo && history.length;
      // Prefer the start of the final three moves; back up if the loss was already forced.
      const lastThree = Math.max(0, recent.length - 3);
      const starts = [...recent.slice(lastThree), ...recent.slice(0, lastThree).reverse()];
      let exercise;
      for (const { before } of starts) {
        const line = Rules.practiceLine(tiles, before, stage().slots);
        if (line.length) { exercise = { start: before, line }; break; }
      }
      const review = recent.length ? `<section class="tiles-review">
        <h2>最近取牌</h2>
        <ol>${recent.slice(-3).map(({ type, cleared, free }) =>
          `<li><span class="tiles-review-tile">${symbol(type)}</span><span><strong>${labels[type]}</strong>
            <small>${cleared ? "消除一组" : free ? "余 " + free + " 格" : "槽位已满"}</small></span></li>`).join("")}</ol>
        ${exercise ? '<button id="tiles-practice">练这个残局</button>' : ""}
      </section>` : "";
      overlay.innerHTML = `<div class="tiles-result"><h1>${sealed ? "牌局被封住了" : "暂存槽满了"}</h1>
        <p>${sealed ? "剩余可见牌都未达到解封组数。<br>" : ""}消除 ${clears} 组 · 还剩 ${tiles.length - moves} 张</p>
        ${review}
        ${canUndo ? '<button class="tiles-primary" id="tiles-revive">撤回最后一步</button>' : ""}
        <div class="tiles-result-actions"><button id="tiles-retry"${canUndo ? "" : ' class="tiles-primary"'}>${classic ? "重玩本关" : "重玩这副牌"}</button>
          ${day ? "" : '<button id="tiles-new">换一副新牌</button>'}<button id="tiles-levels">选择关卡</button><a href="${lobby}">返回大厅</a>
        </div></div>`;
      if (exercise) $("#tiles-practice").onclick = () => {
        practice = { ...exercise, end: position(), elapsed, sealed };
        restartPractice();
      };
      if (canUndo) $("#tiles-revive").onclick = () => {
        phase = "playing";
        started = performance.now();
        setOverlayOpen(false);
        undo();
        focusTile();
      };
      $("#tiles-retry").onclick = () => build(level);
      if (!day) $("#tiles-new").onclick = () => {
        seed = (seed + 9719) % 2147483647;
        build(level);
      };
      $("#tiles-levels").onclick = showIntro;
      ($("#tiles-revive") || $("#tiles-retry")).focus({ preventScroll: true });
    }
    function guidePractice() {
      const step = moves - practice.start.moves;
      const tile = tiles[practice.line[step]];
      if (!tile) return;
      hintedButton = tileNodes[tile.id];
      hintedButton.classList.add("hinted");
      hintedButton.setAttribute("aria-describedby", "tiles-message");
      hintedButton.focus({ preventScroll: true });
      $("#tiles-message").textContent = `第 ${step + 1} 步，取亮框里的「${labels[tile.type]}」。`;
    }
    function restartPractice(guided = false) {
      practice.guided = guided === true;
      applyPosition(practice.start);
      elapsed = 0;
      started = performance.now();
      phase = "playing";
      focusId = null;
      setOverlayOpen(false);
      draw();
      $("#tiles-message").textContent = "试着在三步内消除一组牌。";
      focusTile();
      if (practice.guided) guidePractice();
    }
    function returnToReview() {
      const ending = practice;
      practice = null;
      applyPosition(ending.end);
      elapsed = ending.elapsed;
      phase = "lost";
      showLoss(ending.sealed);
      $("#tiles-practice")?.focus({ preventScroll: true });
    }
    function practiceResult(cleared) {
      phase = "practice-result";
      setOverlayOpen(true, "review");
      overlay.innerHTML = `<div class="tiles-result">
        <h1>${cleared ? "这一手消开了" : "再试个顺序"}</h1>
        <p>${cleared ? "消除一组，暂存槽还有 " + (stage().slots - tray.length) + " 格。"
          : "看一眼槽里的图案，先找能凑成三张的牌。"}</p>
        <div class="tiles-result-actions">
          <button class="tiles-primary" id="tiles-practice-again">再练一次</button>
          ${cleared ? "" : '<button id="tiles-practice-guide">跟着走一遍</button>'}
          <button id="tiles-practice-review">返回复盘</button>
        </div></div>`;
      $("#tiles-practice-again").onclick = restartPractice;
      if (!cleared) $("#tiles-practice-guide").onclick = () => restartPractice(true);
      $("#tiles-practice-review").onclick = returnToReview;
      $(cleared ? "#tiles-practice-review" : "#tiles-practice-again").focus({ preventScroll: true });
    }
    $("#tiles-practice-exit").onclick = returnToReview;
    function undo() {
      if (practice || phase !== "playing" || !tools.undo || !history.length) return;
      const button = $("#tiles-undo");
      const wasFocused = document.activeElement === button;
      const old = history.pop();
      applyPosition(old);
      recent = recent.filter(({ before }) => before.moves < moves);
      tools.undo--;
      toolsUsed++;
      draw();
      if (wasFocused && button.disabled) focusTile();
      queueSave();
      $("#tiles-message").textContent = bridgeFrom !== null ? bridgeMessage : bridgeOptions.size ? "已撤回。拿金角牌可翻出第三张。" : "已撤回上一步。";
    }
    function hint(event) {
      if (practice || phase !== "playing" || !tools.hint || bridgeFrom !== null) return;
      if (bridgeOptions.size) {
        const button = tileNodes[bridgeOptions.values().next().value];
        $("#tiles-message").textContent = "拿金角牌可翻出第三张。这一步保留提示次数。";
        if (event?.detail === 0) button.focus({ preventScroll: true });
        return;
      }
      const suggestion = Rules.chooseHint(tiles, tray, stage().slots, clears);
      if (!suggestion) {
        const recovery = [tools.undo && history.length ? "撤回" : "", tools.shuffle ? "洗牌" : ""].filter(Boolean);
        $("#tiles-message").textContent = recovery.length
          ? `暂存槽快满了，先${recovery.join("或")}再找配对。提示次数已保留。`
          : "暂存槽快满了，当前没有可安全提示的牌。提示次数已保留。";
        return;
      }
      const { tile: best, held, releases, next } = suggestion;
      tools.hint--;
      toolsUsed++;
      draw();
      queueSave();
      const b = $(`[data-tile="${best.id}"]`);
      hintedButton = b;
      b.classList.add("hinted");
      const reason = held === 2 ? "拿下这张即可三张消除。" :
        next ? `拿下这张，再取「${labels[next.type]}」可消除一组。` :
        held === 1 ? "槽内已有1张，配成对子后再找第3张。" :
        releases ? `可露出${releases}张下层牌，留意同类配对。` :
        "先看同类牌，给暂存槽留空位。";
      $("#tiles-message").textContent = `提示：${labels[best.type]}。${reason}`;
      b.setAttribute("aria-label", `${labels[best.type]}，提示目标`);
      b.setAttribute("aria-describedby", "tiles-message");
      if (event?.detail === 0) b.focus({ preventScroll: true });
    }
    function shuffle() {
      if (practice || phase !== "playing" || !tools.shuffle || bridgeFrom !== null) return;
      const button = $("#tiles-shuffle");
      const wasFocused = document.activeElement === button;
      const next = Rules.reshuffle(
        tiles,
        tray,
        seed + moves * 29 + tools.shuffle,
        stage().slots,
      );
      if (!next) {
        $("#tiles-message").textContent =
          "暂存槽里缺少对子，先撤回一步再整理牌局。";
        return;
      }
      tools.shuffle--;
      toolsUsed++;
      tiles = next.tiles;
      solution = next.solution;
      history = [];
      recent = [];
      draw();
      if (wasFocused && button.disabled) focusTile();
      queueSave();
      $("#tiles-message").textContent =
        "剩余牌已重排，槽内牌不变；旧撤回记录已清空，可继续消除。";
    }
    $("#tiles-undo").onclick = undo;
    $("#tiles-hint").onclick = hint;
    $("#tiles-shuffle").onclick = shuffle;
    $("#tiles-shuffle").title = "重排剩余图案并清空旧撤回记录，暂存槽不变。";
    const releaseSound = window.RoamGameSettings.bindSound(
      $("#tiles-sound"),
      (enabled) => (muted = !enabled),
      () => tone(600),
    );
    function pause(automatic = false) {
      if (phase !== "playing") return;
      pauseReturnFocus = document.activeElement;
      elapsed = roundTime();
      phase = "paused";
      persist();
      setOverlayOpen(true);
      overlay.innerHTML = `<div class="tiles-result"><h1>${automatic ? "牌局已暂停" : "休息一下"}</h1>
        <p>${stageLabel()} · ${stage().name}<br>${practice ? "三步内消除一组牌。" : "进度已保存，暂停不计时。"}</p>
        <button class="tiles-primary" id="tiles-resume" aria-keyshortcuts="Escape">${practice ? "继续练习" : "继续叠牌"}</button>
        <div class="tiles-result-actions"><button id="tiles-reset">${practice ? "重置残局" : "重新开始"}</button>
        <button id="tiles-levels">${practice ? "返回复盘" : "选择关卡"}</button><a href="${lobby}">返回大厅</a></div></div>`;
      $("#tiles-resume").onclick = () => {
        phase = "playing";
        started = performance.now();
        setOverlayOpen(false);
        if (!practice) queueSave();
        if (
          pauseReturnFocus?.isConnected &&
          !pauseReturnFocus.disabled &&
          pauseReturnFocus.getClientRects().length
        )
          pauseReturnFocus.focus({ preventScroll: true });
        else focusTile();
      };
      $("#tiles-reset").onclick = practice ? restartPractice : () => build(level);
      $("#tiles-levels").onclick = practice ? returnToReview : showIntro;
      $("#tiles-resume").focus({ preventScroll: true });
    }
    $("#tiles-pause").onclick = () => pause();
    function pauseKey(event) {
      if (event.key !== "Escape" || event.repeat || !["playing", "paused"].includes(phase)) return;
      event.preventDefault();
      if (phase === "playing") pause();
      else $("#tiles-resume").click();
    }
    function hidden() {
      if (document.hidden) pause(true);
    }
    addEventListener("keydown", pauseKey);
    document.addEventListener("visibilitychange", hidden);
    addEventListener("pagehide", persist);
    function showIntro() {
      phase = "intro";
      syncMode(false);
      setOverlayOpen(true);
      const saved = Session.restore(A.read(regularRound, null));
      const pending = saved && !saved.day ? saved : null;
      const daily = Daily.forDate(A.today());
      const dailyBoard = Rules.levelInfo(daily.level);
      const todayPending = dailyProgress(daily.day);
      const todayRecord = dailyRecord(daily.day);
      const stars = (record) =>
        !Number.isFinite(record?.seconds)
          ? ""
          : record.toolsUsed === 0
            ? "★★★"
            : record.toolsUsed <= 1
              ? "★★☆"
              : "★☆☆";
      const title = window.RoamGames.titleLines("tiles").map((line) => `<span>${line}</span>`).join("");
      overlay.innerHTML = `<div class="tiles-level-menu">
        <header class="tiles-menu-heading"><a class="tiles-menu-back" href="${lobby}">${A.icon("left")} 返回大厅</a>
          <h1 data-title-art="tiles-title" aria-label="${A.esc(window.RoamGames.title("tiles"))}">${title}</h1><p>凑齐三张就能消除。第二关只有 6 个暂存位，拿牌前多看一层。</p></header>
        <section class="tiles-today" aria-labelledby="tiles-today-title">
          <div class="tiles-today-copy">
            <h2 id="tiles-today-title"><small>今日牌局</small><strong>${dailyBoard.name}</strong></h2>
            <p>${dailyBoard.count} 张 · ${dailyBoard.slots} 槽${dailyBoard.seals ? ` · ${dailyBoard.seals} 张封牌` : ""}${todayRecord ? ` · 已通关 ${todayRecord.seconds} 秒` : ""}</p>
          </div>
          <button class="tiles-primary" id="tiles-daily-start">${todayPending ? "继续短局" : todayRecord ? "重玩今日" : "开始短局"}</button>
        </section>
        ${pending ? `<button class="tiles-primary" id="tiles-continue">继续第${pending.level}关 · 还剩${pending.tiles.filter((t) => !t.removed).length}张${pending.classic ? " · 旧版" : ""}</button>` : ""}
        <div class="tiles-level-grid" role="group" aria-label="选择叠牌关卡">
          ${Rules.levels.map((item) => {
            const grade = stars(challengeRecords[item.id]);
            const id = item.id === 1 ? 'id="tiles-start"' : item.id === 2 ? 'id="tiles-direct"' : "";
            return `<button type="button" data-tiles-level="${item.id}" ${id}>
              <span class="sr-only">第${item.id}关</span><span class="tiles-level-order" aria-hidden="true">${String(item.id).padStart(2, "0")}</span>
              <span class="tiles-level-main"><strong>${item.name}</strong>
                <small>${item.slots}槽 · ${item.count}张${item.seals ? ` · ${item.seals}张封牌` : ""}</small>
                <span class="tiles-level-rule">${item.text}</span>${grade ? `<span class="tiles-level-record" aria-label="通关星级">${grade}</span>` : ""}
              </span><span class="tiles-level-art">${symbol(item.icon)}</span></button>`;
          }).join("")}
        </div>
      </div>`;
      A.mountTitleArt(overlay);
      $("#tiles-daily-start").onclick = startDaily;
      $$("[data-tiles-level]", overlay).forEach(
        (button) => (button.onclick = () => startLevel(+button.dataset.tilesLevel)),
      );
      if (pending) $("#tiles-continue").onclick = () => resume(pending);
      ($("#tiles-continue") || $("#tiles-direct")).focus({ preventScroll: true });
    }
    if (A.routeParams().get("mode") === "daily") startDaily();
    else showIntro();
    active = {
      inspect: () => ({
        phase,
        practicing: Boolean(practice),
        bridgeFrom,
        level,
        seed,
        day,
        clears,
        capacity: stage().slots,
        classic,
        tray: tray.map((t) => ({ ...t })),
        tiles: tiles.map((t) => ({ ...t, blocked: blocked(t) })),
        solution: [...solution],
        tools: { ...tools },
        toolsUsed,
        elapsed: roundTime(),
      }),
    };
    return () => {
      persist();
      clearTimeout(saveTimer);
      $$(".tile-flight").forEach((n) => n.remove());
      releaseSound();
      audio?.close();
      boardSizeObserver.disconnect();
      removeEventListener("pagehide", persist);
      removeEventListener("keydown", pauseKey);
      document.removeEventListener("visibilitychange", hidden);
      active = null;
    };
  }
  window.RoamTiles = { symbol, mount, inspect: () => active?.inspect() };
})();
