/* 叠牌进度：位置由关卡布局重建，封牌阈值随牌面一起保存。 */
(() => {
  const Rules = window.RoamTilesRules;
  const reviewLimit = 6;
  const classicTools = [
    { undo: 3, shuffle: 2, hint: 3 },
    { undo: 2, shuffle: 1, hint: 2 },
    { undo: 2, shuffle: 1, hint: 2 },
    { undo: 2, shuffle: 1, hint: 1 },
    { undo: 1, shuffle: 1, hint: 1 },
    { undo: 1, shuffle: 1, hint: 1 },
  ];
  function settings(level, classic) {
    const config = Rules.levelInfo(level);
    return classic ? { ...config, bridge: false, slots: 7, seals: 0, tools: classicTools[level - 1] } : config;
  }
  const integer = (value, min, max) =>
    Number.isInteger(value) && value >= min && value <= max;

  // 老存档无连消记录。可选的成绩损坏时只舍弃这一项，不丢掉整副牌。
  function savedLamp({ lamp, clears }) {
    if (!lamp || !integer(lamp.peak, 0, clears) || !integer(lamp.chain, 0, lamp.peak) ||
        !integer(lamp.left, 0, 3) || Boolean(lamp.left) !== Boolean(lamp.chain)) return {};
    const { chain, left, peak } = lamp;
    return { lamp: { chain, left, peak } };
  }

  function restore(saved) {
    const isDaily = saved?.version === 4;
    const daily = isDaily ? window.RoamTilesDaily.forDate(saved.day) : null;
    if (
      ![1, 2, 3, 4].includes(saved?.version) ||
      (isDaily ? !daily || saved.level !== daily.level || saved.seed !== daily.seed
        : !integer(saved.level, 1, saved.version === 1 ? 2 : Rules.levels.length)) ||
      !integer(saved.seed, 0, 2147483646) ||
      !Number.isFinite(saved.elapsed) ||
      saved.elapsed < 0 ||
      saved.elapsed > 604800000
    )
      return null;
    const classic = saved.version < 3;
    const config = settings(saved.level, classic);
    const tiles = Rules.layout(saved.level);
    const count = tiles.length;
    const seals = classic ? [] : saved.seals;
    if (
      !Array.isArray(saved.types) ||
      saved.types.length !== count ||
      saved.types.some((type) => !Object.hasOwn(Rules.iconIndex, type)) ||
      !Array.isArray(seals) ||
      seals.length > config.seals
    )
      return null;
    for (const seal of seals) {
      if (!Array.isArray(seal) || seal.length !== 2) return null;
      const [id, threshold] = seal;
      if (!integer(id, 0, count - 1) || !integer(threshold, 1, count / 3 - 1) || tiles[id].seal) return null;
      tiles[id].seal = threshold;
    }
    const counts = {};
    saved.types.forEach((type, id) => {
      tiles[id].type = type;
      counts[type] = (counts[type] || 0) + 1;
    });
    if (Object.values(counts).some((amount) => amount % 3)) return null;

    function state(value) {
      if (
        !value ||
        !Array.isArray(value.removed) ||
        value.removed.length >= count ||
        !value.removed.every((id) => integer(id, 0, count - 1)) ||
        new Set(value.removed).size !== value.removed.length ||
        !Array.isArray(value.tray) ||
        value.tray.length > config.slots ||
        !value.tray.every((id) => value.removed.includes(id)) ||
        new Set(value.tray).size !== value.tray.length ||
        !integer(value.moves, 0, count) ||
        value.moves !== value.removed.length ||
        !integer(value.clears, 0, count / 3) ||
        value.clears * 3 !== value.removed.length - value.tray.length ||
        value.removed.some((id) => Rules.isSealed(tiles[id], value.clears))
      )
        return null;
      const tray = value.tray.map((id) => ({ id, type: saved.types[id] }));
      const held = {};
      tray.forEach((tile) => (held[tile.type] = (held[tile.type] || 0) + 1));
      if (Object.values(held).some((amount) => amount > 2)) return null;
      const remaining = { ...held };
      const removed = new Set(value.removed);
      const bridgeFrom = value.bridgeFrom ?? null;
      if (value.tray.length === config.slots) {
        if (!config.bridge || !integer(bridgeFrom, 0, count - 1) || !value.tray.includes(bridgeFrom)) return null;
        const board = tiles.map((tile) => ({ ...tile, removed: removed.has(tile.id) }));
        if (!Rules.bridgeTargets(board, Rules.coverGraph(board), board[bridgeFrom], new Map(Object.entries(held)), value.clears).length) return null;
      } else if (bridgeFrom !== null) return null;
      for (const { type, id } of tiles)
        if (!removed.has(id)) remaining[type] = (remaining[type] || 0) + 1;
      if (Object.values(remaining).some((amount) => amount % 3)) return null;
      return {
        bridgeFrom,
        ...savedLamp(value),
        removed: tiles.map((tile) => removed.has(tile.id)),
        tray,
        moves: value.moves,
        clears: value.clears,
      };
    }
    const current = state(saved);
    if (
      !current ||
      !saved.tools ||
      Object.keys(config.tools).some((key) => !integer(saved.tools[key], 0, config.tools[key])) ||
      !integer(saved.toolsUsed, 0, 8) ||
      !Array.isArray(saved.history) ||
      saved.history.length > 3
    )
      return null;
    const history = saved.history.map(state);
    if (history.some((item) => !item)) return null;
    const review = Array.isArray(saved.review) && saved.review.length && saved.review.length <= reviewLimit
      ? saved.review.map(state) : history;
    const recent = [];
    let after = current;
    // Rebuild the last consecutive picks from their positions, independently of undo tools.
    for (const before of [...review].reverse()) {
      if (!before || before.moves + 1 !== after.moves ||
          before.removed.some((removed, id) => removed && !after.removed[id])) break;
      const picked = after.removed.findIndex((removed, id) => removed && !before.removed[id]);
      const { type } = tiles[picked];
      const cleared = before.tray.filter((tile) => tile.type === type).length === 2;
      if (after.clears - before.clears !== Number(cleared)) break;
      recent.push({ before, type, cleared, free: config.slots - after.tray.length });
      after = before;
    }
    return {
      ...current,
      ...(current.tray.some(t => t.type === saved.tracked) && {
        tracked: saved.tracked, following: saved.following === true && saved.toolsUsed > 0,
      }),
      classic,
      day: daily?.day || "",
      level: saved.level,
      seed: saved.seed,
      tiles: tiles.map((tile) => ({
        ...tile,
        removed: current.removed[tile.id],
      })),
      solution: [],
      tools: { ...saved.tools },
      toolsUsed: saved.toolsUsed,
      elapsed: saved.elapsed,
      history,
      recent: recent.reverse(),
    };
  }

  function capture(round) {
    const compact = (state) => ({
      ...(state.bridgeFrom != null && { bridgeFrom: state.bridgeFrom }),
      ...savedLamp(state),
      removed: state.removed.flatMap((removed, id) => (removed ? [id] : [])),
      tray: state.tray.map((tile) => tile.id),
      moves: state.moves,
      clears: state.clears,
    });
    return {
      version: round.day ? 4 : round.classic ? 2 : 3,
      ...(round.tracked && { tracked: round.tracked, following: Boolean(round.following) }),
      ...(round.day && { day: round.day }),
      seed: round.seed,
      level: round.level,
      types: round.tiles.map((tile) => tile.type),
      ...(!round.classic && { seals: round.tiles.flatMap(({ id, seal }) => seal ? [[id, seal]] : []) }),
      ...compact({
        ...round,
        removed: round.tiles.map((tile) => tile.removed),
      }),
      tools: { ...round.tools },
      toolsUsed: round.toolsUsed,
      elapsed: Math.round(round.elapsed),
      history: round.tools.undo
        ? round.history.slice(-round.tools.undo).map(compact)
        : [],
      ...(round.recent?.length && { review: round.recent.slice(-reviewLimit).map(({ before }) => compact(before)) }),
    };
  }

  function betterRecord(next, previous) {
    if (!previous || !Number.isFinite(previous.seconds)) return true;
    const previousTools = Number.isInteger(previous.toolsUsed)
      ? previous.toolsUsed
      : 8;
    return (
      next.toolsUsed < previousTools ||
      (next.toolsUsed === previousTools && next.seconds < previous.seconds)
    );
  }

  window.RoamTilesSession = { restore, capture, settings, betterRecord, reviewLimit };
})();
