/* 叠牌的牌局生成、遮挡与重排规则；独立于界面，便于核验可解性。 */
(() => {
  const iconIndex = {
    leaf: 0,
    bolt: 1,
    cat: 2,
    water: 3,
    moon: 4,
    fire: 5,
    bell: 6,
    fan: 7,
    star: 8,
    scroll: 9,
    hay: 10,
    shears: 11,
    gem: 15,
    chest: 14,
    magnet: 12,
    bomb: 13,
  };
  const labels = {
    leaf: "木叶印记",
    bolt: "雷切符",
    cat: "小黑",
    water: "水之纹",
    moon: "月影",
    fire: "焰火",
    bell: "试炼铃铛",
    fan: "团扇",
    star: "星辰",
    scroll: "任务卷轴",
    hay: "草束",
    shears: "剪刀",
    gem: "灵石",
    chest: "补给箱",
    magnet: "磁石",
    bomb: "爆破包",
  };
  const symbols = Object.keys(iconIndex);
  function rng(seed) {
    let n = seed || 11;
    return () => {
      n ^= n << 13;
      n ^= n >>> 17;
      n ^= n << 5;
      return (n >>> 0) / 4294967296;
    };
  }
  function shuffled(list, random) {
    const result = [...list];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  const isSealed = (tile, clears) => tile.seal > clears;
  const overlies = (upper, lower) => upper.z > lower.z &&
    Math.abs(upper.x - lower.x) < 0.87 && Math.abs(upper.y - lower.y) < 0.87;
  const covered = (tile, list) => list.some((other) => !other.removed && overlies(other, tile));
  const blocked = (tile, list, clears = 0) => isSealed(tile, clears) || covered(tile, list);

  function coverGraph(tiles) {
    const live = tiles.flatMap((tile, index) => (tile.removed ? [] : [index])),
      counts = new Int16Array(tiles.length),
      opens = tiles.map(() => []);
    for (const lower of live)
      for (const upper of live) {
        const a = tiles[lower],
          b = tiles[upper];
        if (overlies(b, a)) {
          counts[lower]++;
          opens[upper].push(lower);
        }
      }
    return { live, counts, opens };
  }
  function removalOrder(tiles, random, graph = coverGraph(tiles)) {
    const counts = graph.counts.slice(),
      available = graph.live.filter((index) => !counts[index]),
      result = [];
    while (available.length) {
      const index = available.splice(
        Math.floor(random() * available.length),
        1,
      )[0];
      result.push(tiles[index].id);
      for (const lower of graph.opens[index])
        if (!--counts[lower]) available.push(lower);
      available.sort((a, b) => a - b);
    }
    if (result.length !== graph.live.length) throw Error("牌局的遮挡关系有误");
    return result;
  }
  const { levels, positions } = window.RoamTilesLayouts;
  const daily = window.RoamTilesDaily;
  const levelInfo = (id) => levels.find((level) => level.id === id) || daily?.board(id);
  const layout = (id) => (daily?.board(id)?.points || positions(id))
    .map((point, index) => ({ ...point, id: index, removed: false }));

  function dealTypes(config, types, random) {
    if (config.id === 1) return shuffled(types, random).flatMap((type) => [type, type, type]);
    const hand = new Map();
    const uses = new Map(types.map((type) => [type, 0]));
    const sequence = [];
    const maxHeld = config.slots - 1;
    const pressure = config.pressure ?? 2 ** (config.id - 1);
    let groups = config.count / 3;
    let occupied = 0;
    while (sequence.length < config.count) {
      const singles = [], pairs = [];
      for (const [type, count] of hand) (count === 1 ? singles : pairs).push(type);
      const room = occupied < maxHeld;
      // The last free place on the solution path must always leave a pair to clear.
      const openWeight = groups && room && (occupied < maxHeld - 1 || pairs.length) ? pressure : 0;
      const pairWeight = room && singles.length ? pressure / 2 : 0;
      const roll = random() * (openWeight + pairWeight + pairs.length);
      let type;
      if (roll < openWeight) {
        const available = types.filter((item) => !hand.has(item));
        const least = Math.min(...available.map((item) => uses.get(item)));
        const preferred = available.filter((item) => uses.get(item) === least);
        type = preferred[Math.floor(random() * preferred.length)];
        uses.set(type, least + 1);
        groups--;
      } else if (roll < openWeight + pairWeight) {
        type = singles[Math.floor(random() * singles.length)];
      } else {
        type = pairs[Math.floor(random() * pairs.length)];
      }
      const count = (hand.get(type) || 0) + 1;
      sequence.push(type);
      if (count === 3) {
        hand.delete(type);
        occupied -= 2;
      } else {
        hand.set(type, count);
        occupied++;
      }
    }
    return sequence;
  }

  function placeSeals(tiles, solution, graph, count, random) {
    const opens = new Uint16Array(tiles.length);
    const cleared = [0], held = {};
    solution.forEach((id, index) => {
      for (const lower of graph.opens[id]) opens[lower] = index + 1;
      const type = tiles[id].type;
      const copies = (held[type] || 0) + 1;
      held[type] = copies % 3;
      cleared.push(cleared[index] + Number(copies === 3));
    });
    const candidates = solution.flatMap((id, index) =>
      cleared[index] > cleared[opens[id]] ? [{ id, threshold: cleared[index] }] : [],
    );
    // Spread seals through the round. Each one can be revealed before it unlocks.
    const seals = Math.min(count, candidates.length);
    for (let i = 0; i < seals; i++) {
      const from = Math.floor((i * candidates.length) / seals);
      const to = Math.floor(((i + 1) * candidates.length) / seals);
      const { id, threshold } = candidates[from + Math.floor(random() * (to - from))];
      tiles[id].seal = threshold;
    }
  }

  function generate(level, seed) {
    const config = levelInfo(level);
    if (!config) throw new RangeError("关卡不存在");
    const random = rng(seed + level * 713);
    const tiles = layout(level);
    const graph = coverGraph(tiles);
    const solution = removalOrder(tiles, random, graph);
    const sequence = dealTypes(config, symbols.slice(0, config.palette), random);
    solution.forEach((id, index) => (tiles[id].type = sequence[index]));
    if (config.seals) placeSeals(tiles, solution, graph, config.seals, random);
    return { tiles, solution };
  }
  function reshuffle(tiles, tray, seed, capacity = 7) {
    const random = rng(seed),
      remaining = tiles.filter((t) => !t.removed),
      counts = {},
      held = {};
    remaining.forEach((t) => (counts[t.type] = (counts[t.type] || 0) + 1));
    tray.forEach((t) => (held[t.type] = (held[t.type] || 0) + 1));
    if (tray.length === capacity - 1 && !Object.values(held).includes(2)) return null;
    const sequence = [];
    for (const [type, count] of Object.entries(held).sort(
      (a, b) => b[1] - a[1],
    )) {
      const need = 3 - count;
      if ((counts[type] || 0) < need) return null;
      for (let j = 0; j < need; j++) sequence.push(type);
      counts[type] -= need;
    }
    while (Object.values(counts).some((n) => n > 0)) {
      const group = shuffled(
        Object.keys(counts).filter((type) => counts[type] >= 3),
        random,
      ).slice(0, Math.floor((capacity - 1) / 2));
      if (!group.length) return null;
      sequence.push(
        ...shuffled([...group, ...group], random),
        ...shuffled(group, random),
      );
      group.forEach((type) => (counts[type] -= 3));
    }
    const solution = removalOrder(tiles, random),
      byId = new Map(tiles.map((t) => [t.id, { ...t }]));
    if (solution.length !== sequence.length) return null;
    solution.forEach((id, i) => (byId.get(id).type = sequence[i]));
    return { tiles: tiles.map((t) => byId.get(t.id)), solution };
  }
  // 每消一组，接下来的三次取牌都可以续灯。读指引、暂停都不消耗步数。
  function advanceLamp({ chain = 0, left = 0, peak = 0 } = {}, cleared) {
    if (cleared) {
      const next = chain + 1;
      return { chain: next, left: 3, peak: Math.max(next, peak) };
    }
    return { chain: left > 1 ? chain : 0, left: Math.max(0, left - 1), peak };
  }
  // 只看恰好被这张牌压住的下一层，封牌按这一步消除后的组数计算。
  function willUncover(tiles, graph, index, clears) {
    return graph.opens[index].filter((id) =>
      graph.counts[id] === 1 && !isSealed(tiles[id], clears));
  }
  // A bridge earns exactly one pick from the layer it uncovers. Predict it before
  // selection or reconstruct it from the full tray after resuming a game.
  function bridgeTargets(tiles, graph, upper, held, clears) {
    const taking = !upper.removed;
    if (taking && held.get(upper.type) === 2) return [];
    const underneath = taking ? willUncover(tiles, graph, upper.id, clears) :
      graph.live.filter((id) => !graph.counts[id] && overlies(upper, tiles[id]) && !isSealed(tiles[id], clears));
    return underneath.filter((id) => (held.get(tiles[id].type) || 0) +
      Number(taking && upper.type === tiles[id].type) === 2);
  }
  function chooseHint(tiles, tray, capacity = 7, clears = 0) {
    const counts = {};
    tray.forEach((t) => (counts[t.type] = (counts[t.type] || 0) + 1));
    const graph = coverGraph(tiles);
    const available = graph.live.filter((index) => graph.counts[index] === 0 && !isSealed(tiles[index], clears));
    const free = capacity - tray.length;
    let best = null;
    for (const index of available) {
      const tile = tiles[index];
      const held = counts[tile.type] || 0;
      const clearsNow = held === 2;
      if (free <= 1 && !clearsNow) continue;
      const released = willUncover(tiles, graph, index, clears + Number(clearsNow));
      // With two places left, the next pick must complete a triple.
      const next = clearsNow ? null : [...released, ...available].find((other) => {
        if (other === index) return false;
        const type = tiles[other].type;
        return (counts[type] || 0) + Number(type === tile.type) === 2;
      });
      if (free === 2 && !clearsNow && next === undefined) continue;
      const priority = clearsNow ? 3 : next !== undefined ? 2 : held ? 1 : 0;
      if (!best || priority > best.priority || priority === best.priority && released.length > best.releases) {
        best = { tile, held, releases: released.length, next: next == null ? null : tiles[next], priority };
      }
    }
    return best;
  }
  // A review exercise ends on its first triple, so seals stay fixed until the target is reached.
  function practiceLine(tiles, position, capacity, wanted = null) {
    const board = tiles.map((tile, i) => ({ ...tile, removed: position.removed[i] }));
    const graph = coverGraph(board);
    const held = new Map();
    for (const tile of position.tray) held.set(tile.type, (held.get(tile.type) || 0) + 1);
    const free = capacity - position.tray.length;
    if (free <= 0) return [];
    let candidates = graph.live.filter((id) => !isSealed(board[id], position.clears));
    if (wanted) {
      if (!held.has(wanted)) return [];
      // 三步之内只需要考虑目标牌和它上方最多两层的遮挡牌。
      const useful = new Set(candidates.filter(id => board[id].type === wanted));
      for (let layer = 1; layer < 3; layer++) {
        const blockers = candidates.filter(id => graph.opens[id].some(next => useful.has(next)));
        for (const id of blockers) useful.add(id);
      }
      candidates = candidates.filter(id => useful.has(id));
    }
    const path = [];
    function search(depth) {
      for (const id of candidates) {
        if (board[id].removed || graph.counts[id]) continue;
        const type = board[id].type;
        const count = held.get(type) || 0;
        if (count === 2) {
          if (!wanted || type === wanted) return [...path, id];
          continue;
        }
        if (depth === 1) continue;
        board[id].removed = true;
        for (const lower of graph.opens[id]) graph.counts[lower]--;
        held.set(type, count + 1);
        path.push(id);
        const found = search(depth - 1);
        if (found) return found;
        path.pop();
        held.set(type, count);
        for (const lower of graph.opens[id]) graph.counts[lower]++;
        board[id].removed = false;
      }
      return null;
    }
    for (let depth = 1; depth <= Math.min(free, 3); depth++) {
      const result = search(depth);
      if (result) return result;
    }
    return [];
  }
  window.RoamTilesRules = {
    iconIndex,
    labels,
    symbols,
    levels,
    levelInfo,
    layout,
    rng,
    covered,
    coverGraph,
    blocked,
    isSealed,
    generate,
    reshuffle,
    chooseHint,
    advanceLamp,
    willUncover,
    bridgeTargets,
    practiceLine,
  };
})();
