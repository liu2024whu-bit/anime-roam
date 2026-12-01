/* 自由塔防规则：设施、地形与敌袭配置，和界面/战斗状态分开维护。 */
(() => {
  const W = 3200,
    H = 2400,
    STEP = 50,
    COLS = W / STEP,
    ROWS = H / STEP,
    TAU = Math.PI * 2;
  const types = {
    arrow: {
      name: "连射箭塔",
      cost: 45,
      damage: 17,
      range: 285,
      rate: 0.7,
      energy: 0,
      icon: 0,
      group: "fire",
      family: "arrow",
      text: "不耗能的可靠火力，适合铺开防线。",
    },
    cannon: {
      name: "焰火炮台",
      cost: 110,
      damage: 65,
      range: 300,
      rate: 2,
      energy: 4,
      icon: 1,
      group: "fire",
      family: "cannon",
      text: "炮弹范围爆炸，优先应对密集敌群。",
    },
    ice: {
      name: "霜华晶塔",
      cost: 85,
      damage: 10,
      range: 255,
      rate: 1.1,
      energy: 1,
      icon: 2,
      group: "fire",
      family: "ice",
      text: "冰弹命中后减速目标。被减速的目标更易受雷击。",
    },
    lightning: {
      name: "雷鸣祭塔",
      cost: 135,
      damage: 29,
      range: 275,
      rate: 1.4,
      energy: 4,
      icon: 3,
      group: "fire",
      family: "lightning",
      text: "连锁命中多个敌人，与冰塔组合增伤。",
    },
    sniper: {
      name: "远望狙击塔",
      cost: 155,
      damage: 120,
      range: 500,
      rate: 2.8,
      energy: 0,
      icon: 9,
      group: "fire",
      family: "sniper",
      text: "射程远、单发强，能穿透重甲。优先锁定强敌。",
    },
    flame: {
      name: "熔火喷射塔",
      cost: 125,
      damage: 25,
      range: 190,
      rate: 0.7,
      energy: 3,
      icon: 10,
      group: "fire",
      family: "flame",
      text: "近距离扇区灼烧，留下持续燃烧效果。",
    },
    wall: {
      name: "守护城墙",
      cost: 20,
      damage: 0,
      range: 0,
      rate: 1,
      energy: 0,
      icon: 4,
      group: "defense",
      text: "连续拖动铺设城墙，保护脆弱的经济设施。",
    },
    spikes: {
      name: "寒铁地刺",
      cost: 40,
      damage: 13,
      range: 72,
      rate: 0.65,
      energy: 0,
      icon: 12,
      group: "defense",
      family: "spikes",
      text: "敌人可走过的地面陷阱，减速并穿刺周围目标。",
    },
    repair: {
      name: "复苏灯塔",
      cost: 105,
      damage: 0,
      range: 230,
      rate: 1,
      energy: 1,
      icon: 7,
      group: "defense",
      text: "消耗能量修复附近建筑与核心，损坏时才耗能。",
    },
    support: {
      name: "共鸣增幅塔",
      cost: 125,
      damage: 0,
      range: 210,
      rate: 1,
      energy: 0,
      icon: 8,
      group: "defense",
      text: "提升附近炮塔的火力与射程；多个共鸣增幅塔取最高增幅，升级扩大作用范围。",
    },
    storm: {
      name: "风暴法阵",
      cost: 180,
      damage: 22,
      range: 300,
      rate: 1.5,
      energy: 7,
      icon: 11,
      group: "defense",
      family: "lightning",
      text: "一次连锁六名敌人，与霜华晶塔组成控场防线。",
    },
    mine: {
      name: "晶石矿场",
      cost: 80,
      damage: 0,
      range: 0,
      rate: 1,
      energy: 0,
      icon: 5,
      group: "economy",
      text: "建在金色矿脉上，白天开采，夜间维持少量生产。",
    },
    solar: {
      name: "日耀能源塔",
      cost: 70,
      damage: 0,
      range: 0,
      rate: 1,
      energy: 0,
      icon: 6,
      group: "economy",
      text: "白天储能，夜间缓慢发电，同时提升能量容量。",
    },
    bank: {
      name: "营地商会",
      cost: 120,
      damage: 0,
      range: 0,
      rate: 1,
      energy: 0,
      icon: 13,
      group: "economy",
      text: "可建在空地，持续获得金币，白天经营效率更高。",
    },
  };
  const groups = { fire: "火力", defense: "防线", economy: "经营" };
  const worlds = {
    meadow: {
      name: "林间盆地",
      description: "开阔地形，适合铺开大型营地。",
      terrain: 0,
    },
    rivers: {
      name: "双河原野",
      description: "利用渡口收束进攻，也要防备飞行敌人。",
      terrain: 0,
    },
    quarry: {
      name: "环形矿谷",
      description: "岩壁围出四个入口，矿区分布在内外两侧。",
      terrain: 1,
    },
  };
  function cellTerrain(gx, gy, id = "meadow") {
    const x = gx * STEP + 25,
      y = gy * STEP + 25,
      dx = x - 1625,
      dy = y - 1225;
    if (Math.hypot(dx, dy) < 220) return false;
    if (id === "rivers") {
      const river =
        Math.abs(x - (1075 + Math.sin(y / 220) * 65)) < 70 ||
        Math.abs(x - (2225 + Math.cos(y / 240) * 65)) < 70;
      const crossing = Math.abs(y - 975) < 85 || Math.abs(y - 1575) < 85;
      return river && !crossing;
    }
    if (id === "quarry") {
      const radius = Math.hypot(dx, dy);
      return (
        radius > 535 && radius < 635 && Math.abs(dx) > 125 && Math.abs(dy) > 125
      );
    }
    return (
      Math.hypot(x - 1025, y - 625) < 90 || Math.hypot(x - 2325, y - 1775) < 105
    );
  }

  const branches = {
    arrow: {
      power: ["重弩", "单发伤害提高45%"],
      craft: ["散射", "命中后追击邻近一名敌人"],
    },
    cannon: {
      power: ["重炮", "直接伤害提高45%"],
      craft: ["燃烧弹", "扩大爆炸范围并点燃敌人"],
    },
    ice: {
      power: ["冰刺", "直接伤害提高45%"],
      craft: ["寒霜", "攻击可短暂冻结敌人"],
    },
    lightning: {
      power: ["雷暴", "单段雷击提高45%"],
      craft: ["链导", "每次额外弹跳两名敌人"],
    },
    sniper: {
      power: ["穿甲弹", "单发伤害提高45%"],
      craft: ["贯穿弹", "打击目标附近的另一名敌人"],
    },
    flame: {
      power: ["炽焰", "直接伤害提高45%"],
      craft: ["扩散", "扇区扩大，燃烧持续更久"],
    },
    storm: {
      power: ["雷核", "单段雷击提高45%"],
      craft: ["共振", "每次额外连锁四名敌人"],
    },
    spikes: {
      power: ["锋刃", "地刺伤害提高45%"],
      craft: ["缠足", "进一步延长减速时间"],
    },
    wall: {
      power: ["磐石", "受到伤害降低30%"],
      craft: ["荆棘", "反击近战攻击者"],
    },
    mine: {
      power: ["深井", "开采收入提高35%"],
      craft: ["加固", "耐久翻倍，夜间收入提高"],
    },
    solar: {
      power: ["蓄能", "储能容量额外提高40%"],
      craft: ["月辉", "夜间发电效率提高"],
    },
    bank: {
      power: ["通商", "金币收入提高35%"],
      craft: ["补给", "夜间维持更高的收入"],
    },
    repair: {
      power: ["复苏", "修复量提高60%"],
      craft: ["广域", "修复范围提高40%"],
    },
    support: {
      power: ["聚能", "进一步提高周围塔伤害"],
      craft: ["回响", "增幅覆盖范围提高40%"],
    },
  };
  const wavePlans = [
    { count: 34, label: "林地探袭", hint: "散兵与疾行兽 · 准备环形基础火力" },
    {
      count: 62,
      label: "铁甲试探",
      hint: "重甲与飞行敌人 · 箭塔搭配狙击和雷塔",
    },
    { count: 100, label: "双翼围城", hint: "飞行小队与攻城兽 · 保护经济建筑" },
    {
      count: 154,
      label: "破阵之夜",
      hint: "集中冲锋与双首领 · 储存能源，安排控场",
    },
    {
      count: 220,
      label: "最后的长夜",
      hint: "三轮首领和密集兽潮 · 为核心留出修复与支援",
    },
  ];
  function wavePlan(day) {
    const plan = wavePlans[Math.min(4, day - 1)];
    return { ...plan, count: day > 5 ? 220 + (day - 5) * 70 : plan.count };
  }
  function nightCount(day, mode) {
    return Math.floor(
      wavePlan(day).count *
        (mode === "hard" ? 1.35 : mode === "relaxed" ? 0.7 : 1),
    );
  }
  function range(tower, perk = 1, buff = 1) {
    const spec = types[tower.type],
      level = tower.level || 1;
    if (tower.type === "support")
      return (
        spec.range *
        (1 + (level - 1) * 0.2) *
        (tower.branch === "craft" ? 1.4 : 1)
      );
    if (tower.type === "repair")
      return spec.range * (tower.branch === "craft" ? 1.4 : 1);
    return spec.range * perk * buff * (level === 4 ? 1.45 : 1);
  }
  function power(tower, perk = 1, buff = 1) {
    const factor =
      tower.level === 4 ? 8 : Math.pow(1.65, (tower.level || 1) - 1);
    return (
      types[tower.type].damage *
      factor *
      perk *
      buff *
      (tower.branch === "power" ? 1.45 : 1)
    );
  }
  const interval = (tower) =>
    types[tower.type].rate /
    (tower.branch === "craft" ? 1.25 : 1) /
    (tower.level === 4 ? 1.3 : 1);
  function income(tower, phase, perk = 1) {
    const night = phase === "night",
      branch = tower.branch;
    const base =
      tower.type === "mine"
        ? night
          ? branch === "craft"
            ? 1.5
            : 0.5
          : 4
        : tower.type === "bank"
          ? night
            ? branch === "craft"
              ? 2.8
              : 1.1
            : 2.8
          : 0;
    return base * tower.level * perk * (branch === "power" ? 1.35 : 1);
  }
  const energyRate = (tower, phase) =>
    tower.type === "solar"
      ? (phase === "night" ? (tower.branch === "craft" ? 3 : 0.5) : 6) *
        tower.level
      : 0;
  const storage = (tower) =>
    tower.type === "solar"
      ? tower.level * 100 * (tower.branch === "power" ? 1.4 : 1)
      : 0;
  const repairAmount = (tower) =>
    10 * tower.level * (tower.branch === "power" ? 1.6 : 1);
  const supportBoost = (tower) =>
    1.18 + tower.level * 0.06 + (tower.branch === "power" ? 0.12 : 0);
  window.RoamDefenseRules = {
    types,
    groups,
    worlds,
    branches,
    cellTerrain,
    wavePlan,
    nightCount,
    range,
    power,
    interval,
    income,
    energyRate,
    storage,
    repairAmount,
    supportBoost,
  };
})();
