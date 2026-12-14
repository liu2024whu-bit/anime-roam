/* 生存玩法数据：角色、武器、天赋、流派与共鸣。 */
(() => {
  const roles = [
    {
      id: "kakashi",
      name: "卡卡西",
      image: "naruto-003.jpg",
      weapon: "lightning",
      skill: "连锁雷切",
      text: "雷电在敌人之间跳跃，初始冷却缩短10%。",
      color: "#a5c9ff",
      work: "naruto",
      atlas: "anime-heroes-v1",
      row: 0,
      rows: 4,
      ult: "lightning",
      ultNames: ["雷霆领域", "雷切追影", "神威·雷霆裂隙"],
    },
    {
      id: "obito",
      name: "带土",
      work: "naruto",
      weapon: "vortex",
      skill: "神威·虚空裂隙",
      text: "漩涡聚怪，冲刺后短暂虚化；奥义扩大空间漩涡。",
      color: "#c4a1ed",
      atlas: "anime-heroes-v1",
      row: 1,
      rows: 4,
      ult: "void",
      ultNames: ["神威牵引", "虚空轮转", "神威·万象归寂"],
    },
    {
      id: "hei",
      name: "罗小黑",
      image: "hei-scene-1.jpg",
      weapon: "orbit",
      skill: "御金剑阵",
      text: "金属刃环绕护身，初始拾取范围增加40%。",
      color: "#76e0bb",
      work: "hei",
      atlas: "anime-heroes-v1",
      row: 2,
      rows: 4,
      ult: "metal",
      ultNames: ["金属风暴", "御金剑域", "御金·无界"],
    },
    {
      id: "tanjiro",
      name: "炭治郎",
      image: "kimetsu-04.jpg",
      weapon: "water",
      skill: "水之呼吸",
      text: "水刃横扫前方，初始生命增加20点。",
      color: "#58d8ed",
      work: "kimetsu",
      atlas: "anime-heroes-v1",
      row: 3,
      rows: 4,
      ult: "water",
      ultNames: ["水龙之舞", "生生流转", "日轮·圆舞"],
    },
    {
      id: "giyu",
      name: "富冈义勇",
      work: "kimetsu",
      weapon: "water",
      skill: "水之呼吸·凪",
      text: "每隔12秒抵挡一次伤害；奥义展开止水领域，清除弹幕。",
      color: "#86cbe6",
      atlas: "anime-extra-heroes-v1",
      row: 1,
      rows: 5,
      ult: "calm",
      ultNames: ["凪·止水", "凪·静流", "水之呼吸·十一之型"],
    },
    {
      id: "wuxian",
      name: "无限",
      work: "hei",
      weapon: "orbit",
      skill: "御金·飞刃",
      text: "环刃与飞刃协同攻击，奥义展开密集御金剑雨。",
      color: "#afdcc9",
      atlas: "anime-extra-heroes-v1",
      row: 3,
      rows: 5,
      ult: "metal",
      ultNames: ["御金剑雨", "金属洪流", "御金·天地一线"],
    },
    {
      id: "fengxi",
      name: "风息",
      work: "hei",
      weapon: "vortex",
      skill: "控木·缚生",
      text: "束缚领域牵引并减速敌群，奥义以木灵守护周身。",
      color: "#a1c69d",
      atlas: "anime-extra-heroes-v1",
      row: 4,
      rows: 5,
      ult: "forest",
      ultNames: ["木灵结界", "缚生之域", "万木归林"],
    },
  ];
  const specs = {
    lightning: {
      name: "连锁雷切",
      mark: "ϟ",
      color: "#a5c9ff",
      text: "连锁攻击，额外弹跳并提高雷击伤害。",
      pair: "haste",
      evo: "雷切·千鸟流",
    },
    kunai: {
      name: "追影苦无",
      mark: "✧",
      color: "#ead9a4",
      text: "自动瞄准，增加投射物与贯穿次数。",
      pair: "speed",
      evo: "千刃追影",
    },
    orbit: {
      name: "御金剑阵",
      mark: "◇",
      color: "#8ee5b9",
      text: "刀刃环绕身体，持续切割身边敌人。",
      pair: "magnet",
      evo: "御金·万剑归流",
    },
    water: {
      name: "水之呼吸",
      mark: "≈",
      color: "#6bdcf5",
      text: "向敌群挥出宽阔水刃，击退近处敌人。",
      pair: "damage",
      evo: "水龙巡游",
    },
    fire: {
      name: "焰尾",
      mark: "♨",
      color: "#ffb467",
      text: "留下持续燃烧的区域，封住追来的路线。",
      pair: "armor",
      evo: "不熄之焰",
    },
    meteor: {
      name: "星落",
      mark: "✦",
      color: "#ceb0ff",
      text: "锁定敌群，落下范围伤害并制造爆炸。",
      pair: "luck",
      evo: "群星坠落",
    },
    shuriken: {
      name: "风魔手里剑",
      mark: "✥",
      color: "#a8dec8",
      text: "大型旋转飞刃穿过敌群，再折返身边。",
      pair: "speed",
      evo: "风魔·轮回刃",
    },
    ice: {
      name: "霜华",
      mark: "❄",
      color: "#acf2ff",
      text: "冰刺环状爆发，减速命中的敌人。",
      pair: "regen",
      evo: "极寒·碎晶领域",
    },
    clone: {
      name: "影分身",
      mark: "◈",
      color: "#d4c6fb",
      text: "召唤独立攻击的分身，自动射出追踪忍具。",
      pair: "health",
      evo: "多重影分身",
    },
    vortex: {
      name: "引力漩涡",
      mark: "◎",
      color: "#c2a0f5",
      text: "在敌群中心制造漩涡，聚怪并持续造成伤害。",
      pair: "magnet",
      evo: "神隐·虚空裂隙",
    },
  };
  const passives = {
    damage: {
      name: "力量",
      text: "所有伤害增加18%。",
    },
    haste: {
      name: "疾速结印",
      text: "攻击间隔缩短9%。",
    },
    magnet: {
      name: "引力",
      text: "经验拾取范围增加35%，移动吸取更快。",
    },
    health: {
      name: "生命之芽",
      text: "最大生命增加25，并恢复25生命。",
    },
    speed: {
      name: "轻身",
      text: "移动速度增加10%，冲刺距离更远。",
    },
    armor: {
      name: "护甲",
      text: "受到的伤害减少2点。",
    },
    regen: {
      name: "生息",
      text: "每秒恢复0.6生命。",
    },
    luck: {
      name: "会心",
      text: "暴击率增加8%。",
    },
  };
  const builds = [
    {
      name: "雷水连锁",
      weapons: ["lightning", "water", "ice", "vortex", "shuriken", "orbit"],
      passives: ["haste", "damage", "regen", "magnet", "speed", "health"],
      resonance: ["phase", "gravity", "echo", "overload"],
    },
    {
      name: "御金回旋",
      weapons: ["orbit", "shuriken", "kunai", "clone", "fire", "lightning"],
      passives: ["magnet", "speed", "health", "armor", "haste", "damage"],
      resonance: ["spirit", "mirrors", "bastion", "thousand"],
    },
    {
      name: "星火聚怪",
      weapons: ["meteor", "vortex", "fire", "water", "ice", "lightning"],
      passives: ["luck", "magnet", "armor", "damage", "haste", "regen"],
      resonance: ["flash", "sanctuary", "poison", "twin"],
    },
  ];
  const roleGroups = {
    naruto: "火影忍者",
    kimetsu: "鬼灭之刃",
    hei: "罗小黑战记",
  };
  const supports = {
    wind: {
      name: "风柱援护",
      person: "不死川实弥",
      text: "每24秒释放一圈风刃，击退周围敌人。",
      row: 0,
    },
    serpent: {
      name: "蛇柱援护",
      person: "伊黑小芭内",
      text: "每20秒释放追踪蛇行刃，并减速命中目标。",
      row: 2,
    },
  };
  const skillIndices = {
    lightning: 0,
    kunai: 1,
    orbit: 2,
    water: 3,
    fire: 4,
    meteor: 5,
    shuriken: 6,
    ice: 7,
    clone: 8,
    vortex: 9,
    health: 13,
    regen: 13,
    haste: 14,
    speed: 6,
    magnet: 9,
    armor: 2,
    damage: 12,
    luck: 15,
    phase: 10,
    flash: 0,
    spirit: 11,
    gravity: 9,
    mirrors: 8,
    sanctuary: 12,
    poison: 4,
    echo: 6,
    bastion: 13,
    overload: 5,
    twin: 8,
    thousand: 1,
  };
  const resonanceRounds = [
    [
      {
        id: "phase",
        title: "虚化之身",
        text: "受击后的无敌时间延长；低血量时伤害额外提高40%。",
      },
      {
        id: "flash",
        title: "雷光一闪",
        text: "冲刺冷却缩短，发动冲刺时释放范围雷光。",
      },
      {
        id: "spirit",
        title: "御灵回响",
        text: "每施放8次自动技能，身边触发一次能量爆发。",
      },
    ],
    [
      {
        id: "gravity",
        title: "神威牵引",
        text: "Q制造持续聚怪的引力场；冷却14秒。",
      },
      {
        id: "mirrors",
        title: "水镜分身",
        text: "Q召唤四个独立攻击的分身；冷却18秒。",
      },
      {
        id: "sanctuary",
        title: "炎舞结界",
        text: "Q创造燃烧结界、清除敌方飞弹并短暂无敌；冷却16秒。",
      },
    ],
    [
      {
        id: "poison",
        title: "叠毒印记",
        text: "每次命中叠加毒印，最多5层，持续造成伤害。",
      },
      {
        id: "echo",
        title: "暴击再动",
        text: "暴击返还所有自动技能0.12秒冷却。",
      },
      {
        id: "bastion",
        title: "坚守之心",
        text: "生命低于35%时每秒恢复2生命，受到的伤害额外减少3。",
      },
    ],
    [
      {
        id: "overload",
        title: "连锁过载",
        text: "敌人被击破时爆炸，小范围伤害可继续触发连锁。",
      },
      {
        id: "twin",
        title: "双生奥义",
        text: "奥义持续时间增加50%，充能速度增加35%。",
      },
      {
        id: "thousand",
        title: "千刃共鸣",
        text: "苦无、手里剑与冰刺增加额外弹道，所有投射物伤害提高25%。",
      },
    ],
  ];
  const combinations = [
    {
      name: "雷水共鸣",
      weapons: ["lightning", "water"],
      text: "连锁雷击附带减速，留出下一次走位的空间。",
    },
    {
      name: "赤金环",
      weapons: ["orbit", "fire"],
      text: "御金剑阵命中时附带持续燃烧。",
    },
    {
      name: "碎冰风暴",
      weapons: ["ice", "shuriken"],
      text: "击破减速中的敌人，触发范围碎冰爆发。",
    },
    {
      name: "影刃齐发",
      weapons: ["clone", "kunai"],
      text: "分身每次发射三枚追踪忍具。",
    },
    {
      name: "引力坠星",
      weapons: ["vortex", "meteor"],
      text: "陨星落地后留下持续聚怪的漩涡。",
    },
  ];
  const combinationByName = Object.fromEntries(
    combinations.map((item) => [item.name, item]),
  );
  const hasSynergy = (state, name) =>
    combinationByName[name]?.weapons.every(
      (id) => (state.weapons[id] || 0) >= 3,
    ) || false;
  const synergies = (state) =>
    combinations
      .filter((item) => hasSynergy(state, item.name))
      .map((item) => item.name);

  function evolutionProgress(state, option) {
    const weapon = option.kind === "weapon" ? option.id :
      option.kind === "passive" ? Object.keys(state.weapons)
        .filter((id) => specs[id].pair === option.id && !state.evolved.has(id))
        .sort((a, b) => state.weapons[b] - state.weapons[a])[0] : null;
    if (!weapon || state.evolved.has(weapon)) return null;
    const spec = specs[weapon];
    const level = (state.weapons[weapon] || 0) + Number(option.kind === "weapon");
    const talent = (state.passives[spec.pair] || 0) + Number(option.kind === "passive");
    return { level, talent, pair: passives[spec.pair].name, evolution: spec.evo };
  }

  function chooseUpgrades(options, state, previous = [], random = Math.random) {
    const ordered = [...options];
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
    const old = new Set(previous.map(({ kind, id }) => kind + ":" + id));
    const fresh = previous.length && ordered.find(({ kind, id }) => !old.has(kind + ":" + id));
    if (previous.length && !fresh) return previous;
    const progress = ordered.find((option) => {
      if (option.kind !== "passive" || (state.passives[option.id] || 0) >= 2) return false;
      return evolutionProgress(state, option)?.level >= 3;
    });
    const anchor = ordered.find(({ kind }) => kind === "evolve") || progress ||
      ordered.find(({ kind, id }) => kind === "weapon" && state.weapons[id]);
    return [...new Set([anchor, fresh, ...ordered].filter(Boolean))].slice(0, 3);
  }

  const dashDuration = 0.19;
  function settleRun({ time, kills, level }, outcome, mode, role, previous) {
    const won = outcome === "won";
    const earned = Math.floor(kills / 7) + (won ? 90 : outcome === "defeated" ? 15 : 0);
    const score = kills * 10 + level * 40 + (won ? 2000 : 0);
    const priorBest = previous?.modes?.[mode];
    const improved = (kills > 0 || time >= 30 || won) && !(priorBest?.score >= score);
    if (!improved) return { earned, score, best: priorBest, improved, record: previous };
    const best = { score, kills, time, role, mode };
    // Older saves kept one overall record without the mode. Keep it intact when appropriate.
    const overall = previous?.score >= score ? previous : best;
    const record = { ...overall, modes: { ...previous?.modes, [mode]: best } };
    return { earned, score, best, improved, record };
  }

  function rewardTimedDodge(state) {
    const player = state.player;
    if (!player.dodgeReady || player.dash < dashDuration - 0.11) return false;
    player.dodgeReady = false;
    state.dodges++;
    state.energy = Math.min(100, state.energy + 12);
    return true;
  }

  // Use the closest point during the frame, including a fast dash across a shot.
  function crossedHitbox(startX, startY, endX, endY, radius) {
    const dx = endX - startX, dy = endY - startY;
    const lengthSquared = dx * dx + dy * dy;
    const time = lengthSquared ? Math.max(0, Math.min(1, -(startX * dx + startY * dy) / lengthSquared)) : 0;
    return (startX + dx * time) ** 2 + (startY + dy * time) ** 2 <= radius * radius;
  }

  // 只合并普通经验。保留正在吸取的掉落、宝箱和两类补给的属性与位置。
  function compactGems(gems) {
    if (gems.length <= 500) return gems;
    let packed = null, count = 0;
    return gems.filter((gem) => {
      if (gem.pull || gem.heal || gem.vacuum || gem.chest || count >= 100) return true;
      count++;
      if (!packed) {
        packed = gem;
        return true;
      }
      packed.value += gem.value;
      return false;
    });
  }

  window.RoamSurvivalRules = {
    roles,
    specs,
    passives,
    builds,
    roleGroups,
    supports,
    skillIndices,
    resonanceRounds,
    combinations,
    hasSynergy,
    synergies,
    chooseUpgrades,
    evolutionProgress,
    dashDuration,
    settleRun,
    rewardTimedDodge,
    crossedHitbox,
    compactGems,
  };
})();
