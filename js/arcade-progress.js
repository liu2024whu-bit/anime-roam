/* 大厅只读进度摘要，载入牌面、地图和场景仍由各自的游戏负责。 */
(() => {
  "use strict";
  const count = n => Number.isSafeInteger(n) && n > 0;
  const startedRound = round => count(round?.level) && Number.isSafeInteger(round.seed) &&
    Number.isFinite(round.elapsed) && round.elapsed >= 0 && Array.isArray(round.types) &&
    Array.isArray(round.removed) && count(round.moves) && round.moves === round.removed.length &&
    round.moves < round.types.length && Array.isArray(round.tray) && !!round.tools;

  function canRestoreCamp(saved) {
    const state = saved?.state;
    return saved?.version === 1 && state?.base?.hp > 0 &&
      Number.isFinite(state.base.hp) && Number.isFinite(state.base.x) && Number.isFinite(state.base.y) &&
      Array.isArray(state.towers) && Array.isArray(state.enemies) &&
      ["day", "dusk", "night"].includes(state.dayPhase) && !!state.perk &&
      (!state.world?.nodes || Array.isArray(state.world.nodes));
  }

  function canRestoreWorkshop(saved) {
    return saved?.version === 2 && count(saved.stage) && Number.isSafeInteger(saved.seed) &&
      saved.upgrades != null && typeof saved.upgrades === "object" && !Array.isArray(saved.upgrades) &&
      (saved.remaining == null || Array.isArray(saved.remaining));
  }

  function summary(read, today) {
    const camp = read("defense-v1", null);
    const state = camp?.state;
    const workshop = read("needle-factory-v2", null);
    const round = read("tiles-round", null);
    const daily = read("tiles-daily-round", null);
    const record = read("survival-record", null);
    const stars = read("campaign-v1", null)?.stars;
    const passed = Array.from({ length: 8 }, (_, i) => stars?.[i]).filter(count).length;
    const progress = { tower: {}, needle: {}, tiles: {}, play: {} };
    if (canRestoreCamp(camp) && count(state.day) && !["lost", "won"].includes(camp.phase)) {
      progress.tower = {
        note: "营地 · 第 " + state.day + (state.dayPhase === "night" ? " 夜" : " 天"),
        resume: ["defense", "继续守城"],
      };
    } else if (passed) progress.tower.note = "远征 · 已过 " + passed + " 关";
    if (count(record?.score)) progress.play.note = "最高 " + record.score.toLocaleString("zh-CN") + " 分";
    if (canRestoreWorkshop(workshop) && workshop.remaining?.length &&
        (workshop.stage > 1 || workshop.harvested > 0 || workshop.orders > 0)) {
      progress.needle = { note: "第 " + workshop.stage + " 垛", resume: ["needle", "继续经营"] };
    }
    if (startedRound(round) && [1, 2, 3].includes(round.version) && !round.day && round.level <= 6) {
      progress.tiles = { note: "第 " + round.level + " 关 · " + round.moves + " 步", resume: ["tiles", "继续叠牌"] };
    }
    if (startedRound(daily) && daily.version === 4 && daily.day === today) {
      progress.tiles.daily = true;
      progress.tiles.note ||= "今日 · " + daily.moves + " 步";
    }
    return progress;
  }

  function actions(game, progress) {
    const launches = game.launches.map(([id, label, query = ""]) => {
      if (progress.daily && query === "?mode=daily") label = "继续今日牌局";
      if (progress.resume && id === "needle") label = "选择节奏";
      return { id, label, query };
    });
    if (progress.resume) {
      const [id, label] = progress.resume;
      launches.unshift({ id, label, query: "?resume=1", resume: true });
    }
    return launches;
  }

  window.RoamArcadeProgress = { summary, actions, canRestoreCamp, canRestoreWorkshop };
})();
