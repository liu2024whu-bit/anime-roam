/* 远征关卡、波次编排与战斗数值。 */
(() => {
  "use strict";
  const types = {
    arrow: {
      name: "疾风弩塔",
      icon: 0,
      cost: 70,
      damage: 12,
      rate: 0.55,
      range: 175,
      color: "#e6c56b",
      text: "快速射击，可对空；克制轻甲。",
      branches: [
        ["ranger", "游侠哨塔", "双箭与持续毒伤"],
        ["sniper", "鹰眼重弩", "超远射程，贯穿重甲"],
      ],
    },
    mage: {
      name: "灵晶法塔",
      icon: 3,
      cost: 95,
      damage: 31,
      rate: 1.15,
      range: 155,
      color: "#b4b5ff",
      text: "法术伤害，可对空；克制重甲。",
      branches: [
        ["storm", "雷霆尖塔", "连锁雷击，追打集群"],
        ["frost", "霜华圣所", "范围冰冻与减速"],
      ],
    },
    cannon: {
      name: "烈火炮台",
      icon: 1,
      cost: 120,
      damage: 38,
      rate: 1.9,
      range: 165,
      color: "#e6a05e",
      text: "地面爆破；成群敌人越多越划算。",
      branches: [
        ["siege", "陨星重炮", "大范围爆破，震退敌群"],
        ["flame", "焰流工坊", "快速燃烧，持续清场"],
      ],
    },
    barracks: {
      name: "守望兵营",
      icon: 4,
      cost: 75,
      damage: 8,
      rate: 0.8,
      range: 145,
      color: "#9de0c1",
      text: "派出士兵拦截，让炮塔安心输出。",
      branches: [
        ["paladin", "圣盾营地", "士兵回复、护甲和群体治疗"],
        ["berserker", "破阵战团", "四名战士，强力近战与反击"],
      ],
    },
  };
  const enemies = {
    goblin: {
      name: "林地游匪",
      icon: 0,
      hp: 35,
      speed: 42,
      gold: 7,
      attack: 9,
      armor: 0,
      magic: 0,
    },
    wolf: {
      name: "疾行狼",
      icon: 1,
      hp: 29,
      speed: 78,
      gold: 8,
      attack: 8,
      armor: 0,
      magic: 0,
    },
    armored: {
      name: "铁甲卫士",
      icon: 2,
      hp: 108,
      speed: 31,
      gold: 17,
      attack: 17,
      armor: 0.68,
      magic: 0,
    },
    bat: {
      name: "夜翼",
      icon: 3,
      hp: 40,
      speed: 64,
      gold: 10,
      attack: 0,
      armor: 0,
      magic: 0.2,
      flying: true,
    },
    mage: {
      name: "暗影术士",
      icon: 4,
      hp: 65,
      speed: 37,
      gold: 15,
      attack: 12,
      armor: 0,
      magic: 0.72,
    },
    healer: {
      name: "林地医师",
      icon: 5,
      hp: 89,
      speed: 32,
      gold: 20,
      attack: 7,
      armor: 0,
      magic: 0.3,
      heal: true,
    },
    golem: {
      name: "晶岩巨像",
      icon: 6,
      hp: 250,
      speed: 26,
      gold: 32,
      attack: 26,
      armor: 0.4,
      magic: 0.4,
    },
    boss: {
      name: "裂隙领主",
      icon: 7,
      hp: 1700,
      speed: 23,
      gold: 150,
      attack: 38,
      armor: 0.25,
      magic: 0.15,
      boss: true,
    },
    skeleton: {
      name: "碎骨军团",
      icon: 14,
      hp: 42,
      speed: 49,
      gold: 8,
      attack: 11,
      armor: 0.15,
      magic: 0,
    },
    slime: {
      name: "分裂黏液",
      icon: 15,
      hp: 65,
      speed: 34,
      gold: 11,
      attack: 9,
      armor: 0.1,
      magic: 0.1,
      split: true,
    },
  };
  const levels = [
    {
      title: "林间初阵",
      biome: 0,
      waves: 7,
      brief: "拦住沿小路前进的游匪。弩塔配合兵营，试着清开宝箱。",
      paths: [
        [
          [35, 260],
          [310, 260],
          [310, 480],
          [680, 480],
          [680, 280],
          [1230, 280],
        ],
      ],
      pads: [
        [180, 350],
        [390, 345],
        [540, 395],
        [565, 565],
        [770, 390],
        [955, 360],
        [1030, 190],
      ],
      blocked: [2, 5],
      pool: ["goblin", "wolf"],
      gold: 330,
    },
    {
      title: "双岔谷道",
      biome: 0,
      waves: 8,
      brief: "两条道路在谷口汇合。铁甲怕法术，士兵能拖住他们。",
      paths: [
        [
          [30, 200],
          [360, 200],
          [360, 365],
          [730, 365],
          [730, 530],
          [1230, 530],
        ],
        [
          [30, 580],
          [360, 580],
          [360, 365],
          [730, 365],
          [730, 530],
          [1230, 530],
        ],
      ],
      pads: [
        [210, 280],
        [210, 490],
        [445, 280],
        [445, 470],
        [620, 275],
        [640, 510],
        [820, 440],
        [995, 435],
        [1090, 610],
      ],
      blocked: [4, 7],
      pool: ["goblin", "wolf", "armored"],
      gold: 350,
    },
    {
      title: "金叶空袭",
      biome: 1,
      waves: 8,
      brief: "飞行敌人会越过士兵。弩塔和法塔都能对空，炮台负责地面。",
      paths: [
        [
          [30, 510],
          [260, 510],
          [260, 235],
          [570, 235],
          [570, 480],
          [930, 480],
          [930, 250],
          [1230, 250],
        ],
      ],
      pads: [
        [160, 380],
        [350, 365],
        [440, 155],
        [465, 560],
        [650, 345],
        [780, 570],
        [845, 350],
        [1025, 385],
        [1090, 160],
      ],
      blocked: [2, 5, 7],
      pool: ["goblin", "armored", "bat", "wolf"],
      gold: 370,
    },
    {
      title: "赤岩围城",
      biome: 1,
      waves: 9,
      brief: "术士抵抗魔法。用物理火力压制，留技能迎接首领。",
      paths: [
        [
          [25, 180],
          [285, 180],
          [285, 550],
          [650, 550],
          [650, 310],
          [1230, 310],
        ],
        [
          [25, 565],
          [285, 565],
          [285, 550],
          [650, 550],
          [650, 310],
          [1230, 310],
        ],
      ],
      pads: [
        [190, 355],
        [365, 280],
        [390, 470],
        [530, 635],
        [555, 405],
        [730, 425],
        [890, 230],
        [1060, 400],
        [1080, 190],
      ],
      blocked: [2, 4, 8],
      pool: ["goblin", "armored", "mage", "bat"],
      boss: true,
      gold: 390,
    },
    {
      title: "霜桥追影",
      biome: 2,
      waves: 10,
      brief: "疾行狼与医师结伴而来。优先击破医师，冰冻可以争取时间。",
      paths: [
        [
          [25, 240],
          [260, 240],
          [420, 460],
          [760, 460],
          [940, 230],
          [1230, 230],
        ],
        [
          [25, 570],
          [380, 570],
          [420, 460],
          [760, 460],
          [940, 230],
          [1230, 230],
        ],
      ],
      pads: [
        [180, 340],
        [330, 360],
        [450, 550],
        [540, 375],
        [690, 565],
        [770, 345],
        [940, 385],
        [1060, 140],
        [1080, 340],
      ],
      blocked: [3, 5, 7],
      pool: ["wolf", "armored", "healer", "bat", "slime"],
      gold: 410,
    },
    {
      title: "冰原回廊",
      biome: 2,
      waves: 10,
      brief: "长路给远程火力更多机会。巨像很慢，但会轻易击倒单个士兵。",
      paths: [
        [
          [30, 190],
          [460, 190],
          [460, 375],
          [220, 375],
          [220, 570],
          [850, 570],
          [850, 320],
          [1230, 320],
        ],
      ],
      pads: [
        [200, 270],
        [365, 285],
        [550, 260],
        [325, 470],
        [550, 485],
        [735, 480],
        [760, 655],
        [940, 470],
        [1050, 230],
      ],
      blocked: [2, 4, 6],
      pool: ["skeleton", "mage", "golem", "healer", "bat"],
      gold: 430,
    },
    {
      title: "古城裂隙",
      biome: 3,
      waves: 11,
      brief: "三路敌潮。清障能解锁交叉火力，搭配两次祝福形成自己的阵容。",
      paths: [
        [
          [25, 190],
          [360, 190],
          [540, 360],
          [900, 360],
          [900, 525],
          [1230, 525],
        ],
        [
          [25, 590],
          [360, 590],
          [540, 360],
          [900, 360],
          [900, 525],
          [1230, 525],
        ],
        [
          [630, 80],
          [630, 210],
          [540, 360],
          [900, 360],
          [900, 525],
          [1230, 525],
        ],
      ],
      pads: [
        [260, 290],
        [260, 490],
        [465, 260],
        [455, 475],
        [650, 455],
        [730, 270],
        [820, 470],
        [1000, 410],
        [1100, 610],
        [1030, 225],
      ],
      blocked: [1, 4, 7, 9],
      pool: ["skeleton", "slime", "golem", "mage", "healer", "bat"],
      gold: 470,
    },
    {
      title: "守护之心",
      biome: 3,
      waves: 12,
      brief: "最后的守护石。首领会召唤援军，多线布防和技能配合决定胜负。",
      paths: [
        [
          [20, 170],
          [340, 170],
          [340, 370],
          [850, 370],
          [850, 550],
          [1230, 550],
        ],
        [
          [20, 600],
          [340, 600],
          [340, 370],
          [850, 370],
          [850, 550],
          [1230, 550],
        ],
        [
          [720, 60],
          [720, 190],
          [640, 370],
          [850, 370],
          [850, 550],
          [1230, 550],
        ],
      ],
      pads: [
        [230, 285],
        [230, 495],
        [440, 250],
        [440, 495],
        [600, 285],
        [665, 475],
        [800, 245],
        [770, 615],
        [950, 455],
        [1090, 620],
        [1100, 320],
      ],
      blocked: [2, 5, 7, 10],
      pool: ["wolf", "armored", "mage", "healer", "golem", "bat", "slime"],
      boss: true,
      gold: 500,
    },
  ];
  const relics = [
    {
      id: "arrows",
      name: "分裂箭袋",
      icon: 1,
      text: "弩塔额外射出一箭，造成65%伤害。",
    },
    {
      id: "conduct",
      name: "导电晶核",
      icon: 0,
      text: "法塔连锁一名敌人；被减速敌人额外受伤。",
    },
    {
      id: "burn",
      name: "余烬火种",
      icon: 4,
      text: "炮台留下燃烧，清障效率提高。",
    },
    {
      id: "frost",
      name: "寒霜印记",
      icon: 7,
      text: "法塔命中减速；配合导电晶核触发共鸣。",
    },
    {
      id: "soldiers",
      name: "不屈战旗",
      icon: 2,
      text: "士兵生命与伤害提高35%，更快重返战场。",
    },
    {
      id: "bounty",
      name: "商旅契约",
      icon: 15,
      text: "击杀与清障金币增加25%。",
    },
    {
      id: "range",
      name: "远见之眼",
      icon: 14,
      text: "所有远程塔射程增加15%。",
    },
    {
      id: "spells",
      name: "流星碎片",
      icon: 5,
      text: "陨星冷却缩短35%，伤害提高25%。",
    },
    {
      id: "hero",
      name: "英雄之证",
      icon: 10,
      text: "英雄伤害提高50%，技能更频繁。",
    },
  ];

  /* 目的：集中维护升阶费用，让界面报价与实际扣费保持一致；编写时间：2026-11-14。 */
  function upgradeCost(level) {
    return [0, 85, 145, 235][level] || 0;
  }

  /* 目的：使用既有系数计算远程塔的实际伤害、间隔与射程；编写时间：2026-11-14。 */
  function towerStats(tower, upgrades = {}, perks = []) {
    const spec = types[tower.type];
    const power = 1 + (upgrades.power || 0) * 0.06;
    return {
      damage:
        spec.damage *
        Math.pow(1.6, tower.level - 1) *
        power *
        (tower.branch === "sniper" ? 2.1 : 1),
      kind: tower.type === "mage" ? "magic" : "physical",
      interval:
        (spec.rate /
          (tower.branch === "ranger" || tower.branch === "flame" ? 1.6 : 1)) *
        (tower.branch === "sniper" ? 2 : 1),
      range:
        spec.range *
        (1 + (tower.level - 1) * 0.07) *
        (tower.branch === "sniper" ? 1.5 : 1) *
        (perks.includes("range") ? 1.15 : 1),
    };
  }

  /* 目的：让现存士兵升阶与后续补员共用同一套生命、伤害和人数规则；编写时间：2026-11-14。 */
  function soldierStats(tower, upgrades = {}, perks = []) {
    return {
      count: tower.branch === "berserker" ? 4 : tower.level >= 2 ? 3 : 2,
      hp:
        (75 + tower.level * 35) *
        (1 + (upgrades.guard || 0) * 0.12) *
        (perks.includes("soldiers") ? 1.35 : 1) *
        (tower.branch === "paladin" ? 1.65 : 1),
      damage:
        (5 + tower.level * 3) *
        (1 + (upgrades.power || 0) * 0.06) *
        (perks.includes("soldiers") ? 1.35 : 1) *
        (tower.branch === "berserker" ? 1.5 : 1),
    };
  }

  // 预告和实际出场共用一张排班表，连续多波也能按出生波次结算祝福。
  function planWave(stage, wave) {
    const level = levels[stage];
    if (!level || wave < 1 || wave > level.waves) return [];
    const count = 8 + wave * 2 + Math.floor(stage * 1.5);
    const roster = stage === 0 && wave < 3 ? ["goblin"] : level.pool;
    const queue = [];
    for (let i = 0; i < count; i++) {
      // 每轮走完敌人池再换起点。旧步长 3 遇到 3 或 6 种敌人会漏掉大半。
      const type = roster[(wave + i + Math.floor(i / roster.length)) % roster.length];
      queue.push(type);
    }
    if (level.boss && wave === level.waves) queue.push("boss");
    if (stage >= 4 && wave % 4 === 0) queue.push("golem");
    return queue.map((type, i) => ({
      type, path: (wave + queue.length - 1 - i) % level.paths.length,
    }));
  }

  function earlyBonus(state) {
    if (state.queue.length || state.wave >= state.levelData.waves) return 0;
    if (state.countdown > 0) return Math.min(30, Math.ceil(state.countdown));
    return state.enemies.some((enemy) => enemy.hp > 0) ? 12 : 0;
  }

  function relicReady({ wave, nextRelic, levelData, queue, enemies }) {
    if (nextRelic > wave || nextRelic >= levelData.waves) return false;
    if (nextRelic === wave && queue.length) return false;
    return !enemies.some((enemy) => enemy.hp > 0 && enemy.wave <= nextRelic);
  }

  const lifeCost = (type) => type === "boss" ? 20 : type === "golem" ? 2 : 1;

  // 纸鸢每次只存一只。风圈里击破的敌人也计入下一只的进度。
  const kite = { duration: 6, radius: 120, cost: 8, coins: 3, limit: 6 };
  function newKite() {
    return { charge: kite.cost, field: null, earned: 0, flown: 0 };
  }
  function launchKite(state, point) {
    if (state.field || state.charge < kite.cost) return false;
    state.field = { x: point.x, y: point.y, left: kite.duration };
    state.charge = 0;
    state.flown++;
    return true;
  }
  function advanceKite(state, dt) {
    if (!state.field) return;
    state.field.left -= dt;
    if (state.field.left <= 0) state.field = null;
  }
  function inWind(field, enemy) {
    return !!field && enemy.hp > 0 &&
      (enemy.x - field.x) ** 2 + (enemy.y - field.y) ** 2 <= kite.radius ** 2;
  }
  function travelRate(field, enemy) {
    if (enemy.freeze > 0) return 0;
    if (enemy.slow > 0) return 0.5;
    if (!inWind(field, enemy)) return 1;
    return enemy.spec.boss ? 0.75 : 0.5;
  }
  function kiteValue(state, enemies) {
    if (!state.field) return 0;
    let count = 0;
    for (const enemy of enemies)
      if (inWind(state.field, enemy) && ++count === kite.limit) break;
    return count * kite.coins;
  }
  function reelKite(state, enemies) {
    const payout = kiteValue(state, enemies);
    if (!payout) return 0;
    state.field = null;
    state.earned += payout;
    return payout;
  }

  window.RoamCampaignRules = {
    kite, newKite, launchKite, advanceKite, inWind, travelRate, kiteValue, reelKite,
    planWave,
    earlyBonus,
    relicReady,
    lifeCost,
    types,
    enemies,
    levels,
    relics,
    upgradeCost,
    towerStats,
    soldierStats,
  };
})();
