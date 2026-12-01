/* 游戏大厅只负责选择、预览和开局，游戏引擎由 game-loader.js 按需读取。 */
(() => {
  "use strict";
  const A = window.Roam;
  const motion = window.RoamPageMotion;
  const games = [
    {
      id: "tower", title: "守望塔防", genre: "策略塔防", image: "tower-cover-v2.webp", tone: "#1e3026",
      description: "开矿、造塔，守住营地。你可以自由布防，或沿预设路线挑战八关。",
      controls: "点空地或塔位建造。",
      landscapeHint: "横过手机，可以多看一段防线。",
      launches: [["defense", "自由建造"], ["tower", "路线关卡"]],
    },
    {
      id: "play", title: "忍术无双", genre: "生存动作", image: "survival-cover-v3.webp", tone: "#222c3b",
      description: "在围上来的敌人之间找空隙，学新招，留着奥义打首领。一局约五分钟。",
      controls: "用 WASD 或方向键移动，角色会自动攻击。",
      touchControls: "左手拖摇杆移动，右手点按钮闪避或放奥义。",
      landscapeHint: "横着玩，双手不用挤在一起。",
      launches: [["play", "选角色"]],
    },
    {
      id: "needle", title: "清草工坊", genre: "经营模拟", image: "factory-cover-v2.webp", tone: "#3b3221",
      description: "剪下的草能卖钱，攒够了就能换把好用的剪刀。每堆草里还藏着几根银针。",
      controls: "点击剪草，按住鼠标右键拖动可转视角。",
      touchControls: "轻点剪草，按住拖动可转视角。",
      launches: [["needle", "进入工坊"]],
    },
    {
      id: "tiles", title: window.RoamGames.title("tiles"), shortTitle: "叠牌", genre: "消除解谜", image: "tiles-cover-v3.webp", tone: "#3a2c24",
      description: "三张同图一起消。第二关摆着 144 张牌，桌边只有 6 个暂存位。",
      controls: "点击或用方向键选牌，Esc 暂停。",
      touchControls: "轻点露出来的牌，注意下方暂存栏。",
      launches: [["tiles", "今日牌局", "?mode=daily"], ["tiles", "选择关卡"]],
    },
  ];
  const imagePath = (game) => "assets/game/" + game.image;
  function stageTitle(game) {
    if (game.id !== "tiles") return A.esc(game.title);
    const [lead, punchline] = window.RoamGames.titleLines(game.id);
    return `<span class="arcade-title-lead">${A.esc(lead)}</span>${A.esc(punchline).replace(/第二关$/, "<em>第二关</em>")}`;
  }
  const gameForRoute = (route) => games.find((game) => game.launches.some(([id]) => id === route));
  const returnHref = (route) => "#/arcade?" + new URLSearchParams({ game: gameForRoute(route)?.id || games[0].id });

  function mount(root, fromGame) {
    const fromAddress = games.find((game) => game.id === A.routeParams().get("game"));
    let current = fromAddress || gameForRoute(fromGame) || games[0];
    root.innerHTML = `<section class="arcade-page wrap" aria-labelledby="arcade-title">
      <header class="arcade-heading"><h1 id="arcade-title" class="editorial-title" data-motion-title data-title-art="arcade">游戏<span class="title-accent">大厅</span></h1></header>
      <div class="arcade-program">
        <div class="arcade-selection" role="group" aria-label="选择游戏">
          ${games.map((game) => `<button type="button" class="arcade-choice" data-arcade-game="${game.id}" style="--arcade-choice-tone:${game.tone}" aria-pressed="false" aria-controls="arcade-stage">
            <strong data-title-art="arcade-${game.id}-menu">${game.shortTitle || game.title}</strong><small>${game.genre}</small>
          </button>`).join("")}
        </div>
        <div id="arcade-stage" class="arcade-stage" data-motion-panel></div>
      </div>
    </section>`;
    const page = root.firstElementChild;
    const stage = page.querySelector(".arcade-stage");
    const rail = page.querySelector(".arcade-selection");
    const choices = [...rail.querySelectorAll("[data-arcade-game]")];

    function render(game) {
      current = game;
      stage.style.setProperty("--arcade-tone", game.tone);
      stage.dataset.game = game.id;
      stage.innerHTML = `<div class="arcade-info">
        <h2 data-title-art="${game.id === "tiles" ? "tiles-title" : `arcade-${game.id}`}" aria-label="${A.esc(game.title)}">${stageTitle(game)}</h2>
        <p class="arcade-description">${game.description}</p>
        <p class="arcade-instructions"><span class="arcade-mouse-help">${game.controls}</span>
          ${game.touchControls ? `<span class="arcade-touch-help">${game.touchControls}</span>` : ""}
          ${game.landscapeHint ? `<span class="arcade-rotate-hint">${game.landscapeHint}</span>` : ""}</p>
        <div class="arcade-launches">${game.launches.map(([route, label, query = ""], index) =>
          `<a class="arcade-launch${index ? " is-secondary" : ""}" data-arcade-launch="${route}" href="#/${route}${query}">
            ${label} ${A.icon("right")}
          </a>`,
        ).join("")}</div>
      </div>
      <figure class="arcade-preview"><img src="${imagePath(game)}" alt="${game.title}玩法预览" decoding="async" fetchpriority="high"></figure>`;
      A.mountTitleArt(stage);
      for (const choice of choices) choice.setAttribute("aria-pressed", String(choice.dataset.arcadeGame === game.id));
    }

    render(current);
    choices.forEach((choice, index) => {
      choice.onclick = () => {
        const next = games[index];
        if (next === current) return;
        const direction = Math.sign(index - games.indexOf(current));
        render(next);
        history.replaceState(history.state, "", returnHref(next.id));
        motion.reveal(stage.querySelector(".arcade-preview"), { scope: "panel", direction, distance: 0, duration: 315 });
        motion.text(stage.querySelector(".arcade-info"), { direction });
      };
      choice.onkeydown = (event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        const next = choices[(index + step + choices.length) % choices.length];
        next.focus();
        next.click();
      };
    });
    if (fromGame) {
      const launch = stage.querySelector(`[data-arcade-launch="${fromGame}"]`);
      launch?.focus({ preventScroll: true });
      launch?.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }

  window.RoamArcade = { mount, returnHref };
})();
