/* 游戏大厅只负责选择、预览和开局，游戏引擎由 game-loader.js 按需读取。 */
(() => {
  "use strict";
  const A = window.Roam;
  const motion = window.RoamPageMotion;
  const games = [
    {
      id: "tower", title: "守望塔防", genre: "策略塔防", art: "tower-pass", lettering: "arcade-tower", alt: "云雾从山谷升起，山脊上的烽火台连成一道防线", tone: "#253027",
      description: "白天筑营，入夜守城。也可以放飞纸鸢，沿山路连闯八关。",
      controls: "点空地或塔位建造。守得住时，提前迎敌能多赚金币。",
      landscapeHint: "横过手机，可以多看一段防线。",
      launches: [["defense", "自由建造"], ["tower", "路线关卡"]],
    },
    {
      id: "play", title: "忍术无双", genre: "生存动作", art: "survival-ravine", lettering: "arcade-play", alt: "夜雾笼罩石峡，行者身旁掠过一道飞火", tone: "#23343b",
      description: "冲出去点亮花灯，沿着金线折返，把一路散落的经验带回来。",
      controls: "方向键或 WASD 移动，空格冲刺，再按一次折返。",
      touchControls: "左手拖摇杆移动，右手点按钮闪避或放奥义。",
      landscapeHint: "横着玩，双手不用挤在一起。",
      launches: [["play", "选角色"]],
    },
    {
      id: "needle", title: "清草工坊", genre: "经营模拟", art: "factory-keyart", lettering: "arcade-needle", alt: "窗边的铜制草铡落在一捆刚收来的青草上", tone: "#3b3020",
      description: "草垛里藏着银针。剪下三束金穗，换钱添设备，或请松鼠来帮忙找针。",
      controls: "单击剪草，按住 Shift 单击向下挖，右键拖动转视角。",
      touchControls: "轻点剪草，长按松开向下挖，拖动转视角。",
      launches: [["needle", "进入工坊"]],
    },
    {
      id: "tiles", title: window.RoamGames.title("tiles"), shortTitle: "叠牌", genre: "消除解谜", art: "tiles-keyart", lettering: "tiles-title", alt: "月牙、飞鸟和柿子木牌层层叠在绛紫色桌面上", tone: "#34232d",
      description: "三张同图一起消。趁灯笼还亮着，先看看牌底藏着什么，再决定下一手。",
      controls: "点牌收进暂存槽。想找同款，点槽里的牌或按对应数字。",
      touchControls: "轻点露出来的牌，注意下方暂存栏。",
      launches: [["tiles", "今日牌局", "?mode=daily"], ["tiles", "选择关卡"]],
    },
  ];
  const imagePath = (game, size = "") => `assets/game/${game.art}${size}.webp`;
  const posterHintDelay = 260;
  const posterWait = 8000;
  const posterDepth = matchMedia("(min-width: 980px) and (min-height: 550px) and (min-aspect-ratio: 11/10) and (hover: hover) and (pointer: fine)");
  const canAnimate = () => !A.motion.matches && !document.hidden && !window.RoamPageGuide?.active();
  const stagePose = (y, z, tilt, scale) =>
    `perspective(1170px) translate3d(0,${y}px,${z}px) rotateX(${tilt}deg) scale(${scale})`;
  function stageTitle(game) {
    if (game.id !== "tiles") return A.esc(game.title);
    const [lead, punchline] = window.RoamGames.titleLines(game.id);
    return `<span class="arcade-title-lead">${A.esc(lead)}</span>${A.esc(punchline).replace(/第二关$/, "<em>第二关</em>")}`;
  }
  const gameForRoute = (route) => games.find((game) => game.launches.some(([id]) => id === route));
  const returnHref = (route) => "#/arcade?" + new URLSearchParams({ game: gameForRoute(route)?.id || games[0].id });

  function mount(root, fromGame) {
    const fromAddress = games.find((game) => game.id === A.routeParams().get("game"));
    let current = fromAddress || gameForRoute(fromGame?.kind) || games[0];
    const progress = window.RoamArcadeProgress.summary(A.read, A.today());
    root.innerHTML = `<section class="arcade-page wrap" aria-labelledby="arcade-title">
      <header class="arcade-heading"><h1 id="arcade-title" class="editorial-title" data-motion-title data-title-art="arcade">游戏<span class="title-accent">大厅</span></h1></header>
      <div class="arcade-program">
        <div class="arcade-selection" role="group" aria-label="选择游戏">
          ${games.map((game) => `<button type="button" class="arcade-choice" data-arcade-game="${game.id}" aria-pressed="false" aria-controls="arcade-stage" style="--scene-tone:${game.tone}">
            <span class="arcade-choice-picture">
              <img src="${imagePath(game, "-preview")}" width="480" height="320" alt="" decoding="async" fetchpriority="low">
            </span>
            <span class="arcade-choice-label"><strong>${game.shortTitle || game.title}</strong><small>${progress[game.id].note || game.genre}</small></span>
          </button>`).join("")}
        </div>
        <div id="arcade-stage" class="arcade-stage" data-motion-panel>
          <div class="arcade-preview"></div><p class="arcade-cover-status" role="status" hidden></p><div class="arcade-info"></div>
        </div>
      </div>
    </section>`;
    const page = root.firstElementChild;
    const stage = page.querySelector(".arcade-stage");
    const preview = stage.querySelector(".arcade-preview");
    const notice = stage.querySelector(".arcade-cover-status");
    const info = stage.querySelector(".arcade-info");
    const rail = page.querySelector(".arcade-selection");
    const choices = [...rail.querySelectorAll("[data-arcade-game]")];
    const thumbnails = new Map(choices.map(choice => [choice.dataset.arcadeGame, choice.querySelector("img")]));
    for (const game of games) {
      const thumb = thumbnails.get(game.id);
      thumb.onerror = () => {
        thumb.onerror = () => { thumb.hidden = true; };
        thumb.src = imagePath(game, "-thumb");
      };
    }
    const pointer = new AbortController();
    motion.followPointer(stage, pointer.signal);
    let coverDeadline = 0, handoff, drawnCover, coverVersion = 0;
    stage.addEventListener("click", (event) => {
      const launch = event.target.closest("[data-arcade-launch]");
      if (!launch || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      window.RoamNavigation.rememberPosition(launch, { keepScroll: true });
    });

    function settleHandoff(keep) {
      if (!handoff) return;
      const { prior, animations } = handoff;
      handoff = null;
      delete preview.dataset.sceneHandoff;
      for (const animation of animations) animation.cancel();
      if (prior !== keep) prior.remove();
    }

    function interruptMotion() {
      settleHandoff();
      preview.querySelectorAll(".arcade-air").forEach(field => field.remove());
      drawnCover?.querySelector(".arcade-refine")?.classList.remove("arcade-refine");
    }

    function stirScene() {
      if (posterDepth.matches && canAnimate() && drawnCover?.dataset.game === current.id)
        window.RoamArcadeAir.play(drawnCover);
    }

    function paintCover(game, direction) {
      clearTimeout(coverDeadline);
      const version = ++coverVersion;
      const leaving = handoff?.prior;
      const progress = handoff?.animations[0]?.effect.getComputedTiming().progress ?? 0;
      let prior = drawnCover?.isConnected ? drawnCover : null;
      if (leaving && progress < .48) prior = leaving;
      settleHandoff(prior);
      drawnCover = prior;
      prior?.querySelector(".arcade-refine")?.classList.remove("arcade-refine");
      notice.hidden = true;
      notice.textContent = "";
      const thumbnail = thumbnails.get(game.id);
      thumbnail.fetchPriority = "high";
      const layer = document.createElement("figure");
      layer.className = "arcade-scene";
      layer.dataset.game = game.id;
      layer.style.setProperty("--scene-tone", game.tone);
      const picture = document.createElement("div");
      picture.className = "arcade-picture";
      picture.setAttribute("role", "img");
      picture.setAttribute("aria-label", game.alt);
      picture.hidden = true;
      const image = new Image(768, 512);
      image.alt = "";
      image.decoding = "async";
      image.fetchPriority = "high";
      image.hidden = true;
      image.src = imagePath(game);
      picture.append(image);
      layer.append(picture);
      if (prior) {
        prior.setAttribute("aria-hidden", "true");
        prior.classList.add("arcade-outgoing");
        preview.replaceChildren(layer, prior);
      } else {
        preview.replaceChildren(layer);
      }
      let quality = -1, revealed = false, fullFailed = false;

      function reveal() {
        if (revealed) return;
        revealed = true;
        clearTimeout(coverDeadline);
        stirScene();
        if (!prior?.isConnected) return;
        if (!direction || !canAnimate()) {
          prior.remove();
          return;
        }
        const animations = [];
        if (quality >= 0 && posterDepth.matches) {
          preview.dataset.sceneHandoff = "";
          const closed = direction > 0 ? "inset(0% 0% 100% 0%)" : "inset(100% 0% 0% 0%)";
          const half = direction > 0 ? "inset(0% 0% 45% 0%)" : "inset(45% 0% 0% 0%)";
          animations.push(prior.animate([
            { clipPath: "inset(0% 0% 0% 0%)", transform: stagePose(0, 0, 0, 1) },
            { clipPath: half, offset: .42 },
            { clipPath: closed, transform: stagePose(-32 * direction, -30, 7 * direction, 1.09) },
          ], { duration: 460, easing: "cubic-bezier(.21,.65,.26,1)", fill: "forwards" }));
          animations.push(layer.animate([
            { transform: stagePose(36 * direction, -80, -12 * direction, 1.18) },
            { transform: stagePose(0, 0, 0, 1) },
          ], { duration: 500, easing: "cubic-bezier(.21,.65,.26,1)" }));
        } else {
          animations.push(prior.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 335, easing: "cubic-bezier(.23,.72,.3,1)", fill: "forwards",
          }));
        }
        const change = handoff = { prior, animations };
        Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
          if (handoff === change) settleHandoff();
        });
      }

      function showDepth(url) {
        layer.style.setProperty("--scene-detail", `url("${url}")`);
        layer.dataset.sceneDepth = "";
      }

      function present(source, rank) {
        if (version !== coverVersion || rank <= quality) return;
        const url = source.currentSrc || source.src;
        if (source === image) {
          image.hidden = false;
          if (quality >= 0 && canAnimate()) image.classList.add("arcade-refine");
        } else {
          picture.style.setProperty("--scene-base", `url("${url}")`);
        }
        if (source === image || (rank === 1 && fullFailed)) showDepth(url);
        quality = rank;
        layer.dataset.sceneSource = url;
        picture.hidden = false;
        notice.hidden = true;
        drawnCover = layer;
        reveal();
      }

      function unavailable() {
        if (version !== coverVersion || revealed) return;
        if (thumbnail?.complete && thumbnail.naturalWidth) return present(thumbnail, 0);
        notice.hidden = false;
        notice.textContent = "海报暂时无法显示";
        reveal();
      }

      coverDeadline = setTimeout(() => {
        if (thumbnail?.naturalWidth) {
          present(thumbnail, 0);
          return;
        }
        prior?.classList.add("arcade-waiting");
        notice.hidden = false;
        notice.textContent = "海报载入中";
        coverDeadline = setTimeout(unavailable, posterWait - posterHintDelay);
      }, posterHintDelay);
      const decoding = [
        thumbnail.decode().catch(() => thumbnail.decode()).then(() => present(thumbnail, 1)),
        image.decode().then(() => present(image, 2), () => {
          fullFailed = true;
          if (version === coverVersion && quality === 1) showDepth(layer.dataset.sceneSource);
        }),
      ];
      Promise.allSettled(decoding).then(() => {
        if (version !== coverVersion) return;
        if (quality < 0) unavailable();
      });
    }

    function render(game, direction = 0) {
      current = game;
      const actions = window.RoamArcadeProgress.actions(game, progress[game.id]);
      const copy = document.createElement("div");
      copy.innerHTML = `
        <h2 data-title-art="${game.lettering}" aria-label="${A.esc(game.title)}">${stageTitle(game)}</h2>
        <p class="arcade-description">${game.description}</p>
        <p class="arcade-instructions"><span class="arcade-mouse-help">${game.controls}</span>
          ${game.touchControls ? `<span class="arcade-touch-help">${game.touchControls}</span>` : ""}
          ${game.landscapeHint ? `<span class="arcade-rotate-hint">${game.landscapeHint}</span>` : ""}</p>
        <div class="arcade-launches">${actions.map(({ id, label, query, resume }, index) =>
          `<a class="arcade-launch${index ? " is-secondary" : ""}" data-arcade-launch="${id}" ${resume ? "data-arcade-resume" : ""} href="#/${id}${query}">
            ${label} ${A.icon("right")}
          </a>`,
        ).join("")}</div>`;
      for (const choice of choices) choice.setAttribute("aria-pressed", String(choice.dataset.arcadeGame === game.id));
      A.mountTitleArt(copy);
      stage.style.setProperty("--arcade-tone", game.tone);
      stage.dataset.game = game.id;
      info.replaceChildren(...copy.children);
      paintCover(game, direction);
      if (direction && canAnimate()) {
        motion.text(info.querySelector("h2"), { direction, flip: posterDepth.matches });
        motion.sequence(info.querySelectorAll(":scope > :not(h2)"), { distance: 7, duration: 245, step: 28 });
      }
    }

    render(current);
    const stopRail = motion.bindChoiceKeys(rail, { activate: true, verticalKeys: true });
    const motionEvents = { signal: pointer.signal };
    A.motion.addEventListener("change", interruptMotion, motionEvents);
    posterDepth.addEventListener("change", interruptMotion, motionEvents);
    document.addEventListener("roam-guide-open", interruptMotion, motionEvents);
    stage.addEventListener("pointerenter", stirScene, motionEvents);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) interruptMotion();
    }, motionEvents);
    choices.forEach((choice, index) => {
      const next = games[index];
      choice.onclick = () => {
        if (next === current) return;
        const direction = Math.sign(index - games.indexOf(current));
        render(next, direction);
        history.replaceState(history.state, "", returnHref(next.id));
      };
    });
    if (fromGame) {
      const links = [...stage.querySelectorAll(".arcade-launch")];
      const launch = links.find(link => link.getAttribute("href") === fromGame.hash) ||
        links.find(link => link.dataset.arcadeLaunch === fromGame.kind) || links[0];
      launch.focus({ preventScroll: true });
      launch.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
    return () => {
      coverVersion++;
      clearTimeout(coverDeadline);
      settleHandoff();
      pointer.abort();
      stopRail();
    };
  }

  function prelude(route) {
    const game = gameForRoute(route);
    const poster = document.querySelector(`.arcade-scene[data-game="${game.id}"]:not(.arcade-outgoing)`);
    const image = poster?.dataset.sceneSource || new URL(imagePath(game, "-preview"), document.baseURI).href;
    return { tone: game.tone, image };
  }
  window.RoamArcade = { mount, returnHref, prelude };
})();
