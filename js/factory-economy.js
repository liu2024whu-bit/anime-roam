/* 清草工坊的纯数值规则；存档与渲染不依赖此模块的内部实现。 */
export const UPGRADES = {
  power: {
    name: "合金草剪",
    text: "清理效率提升55%",
    base: 18,
    max: 10,
    icon: 10,
  },
  capacity: {
    name: "大号背篓",
    text: "背篓容量提升，减少往返",
    base: 60,
    max: 6,
    icon: 9,
  },
  radius: {
    name: "宽幅刀头",
    text: "清理范围与效率一起提升",
    base: 120,
    max: 5,
    icon: 10,
  },
  mouse: {
    name: "机械鼠",
    text: "自动寻找草料，独立工作",
    base: 100,
    max: 8,
    icon: 12,
  },
  belt: {
    name: "自动输送带",
    text: "装满背篓后自动出售",
    base: 0,
    max: 1,
    icon: 11,
  },
  blower: {
    name: "旋风吸草机",
    text: "持续吸取表层草料",
    base: 480,
    max: 6,
    icon: 13,
  },
  processor: {
    name: "压草工坊",
    text: "草料售价提高25%",
    base: 240,
    max: 6,
    icon: 14,
  },
  detector: {
    name: "金属探测器",
    text: "地表信号圈，帮你寻找藏针",
    base: 700,
    max: 3,
    icon: 15,
  },
  burner: {
    name: "火焰清理器",
    text: "宽幅清理，更容易深入草垛",
    base: 1100,
    max: 1,
    icon: 1,
  },
};

export const ORDER_TARGETS = [0.15, 0.4, 0.75, 1];
export const ORDER_REWARDS = [60, 140, 300, 600];
const PRODUCTION_UPGRADES = new Set([
  "power",
  "radius",
  "mouse",
  "blower",
  "processor",
]);
const DETECTOR_LEVELS = [
  null,
  { label: "大圈", radius: 2.6, maxOffset: 1.25, seconds: 6 },
  { label: "小圈", radius: 1.6, maxOffset: 0.45, seconds: 9 },
  { label: "精确落点", radius: 0.85, maxOffset: 0, seconds: 12 },
];

/* 目的：让探测升级同时提高精度和持续时间；编写时间：2026-11-14。 */
export function detectorSpec(level) {
  const spec = Number.isInteger(level) ? DETECTOR_LEVELS[level] : null;
  return spec ? { ...spec } : null;
}

/* 目的：同一藏针的偏移固定，避免重复探测重抽位置；信号始终包含真实针位；编写时间：2026-11-14。 */
export function detectorSignal(level, seed, needleId, position) {
  const spec = detectorSpec(level);
  if (!spec || !Number.isFinite(position?.x) || !Number.isFinite(position?.z))
    return null;
  let value = ((seed | 0) ^ Math.imul((needleId | 0) + 1, 0x9e3779b1) ^ 0x51ed270b) || 1;
  const random = () => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) / 4294967296;
  };
  const angle = random() * Math.PI * 2,
    distance = spec.maxOffset * (0.45 + random() * 0.55);
  return {
    x: position.x + Math.cos(angle) * distance,
    z: position.z + Math.sin(angle) * distance,
    radius: spec.radius,
    seconds: spec.seconds,
  };
}

/* 目的：让爆破提供固定规模的清场，不再随火焰工具产生范围连乘；编写时间：2026-11-14。 */
export function blastYield(stage) {
  return 1000 + 120 * Math.min(9, stage - 1);
}

/* 目的：让爆破的便捷消耗一小部分经营收益，避免买入再出售无限赚币；编写时间：2026-11-14。 */
export function blastCost(stage, processorLevel) {
  return Math.max(
    160,
    Math.ceil((saleValue(blastYield(stage), processorLevel) * 1.35) / 5) * 5,
  );
}

/* 目的：让设备等级随新草垛逐步开放，避免第一垛用完全部成长；编写时间：2026-11-14。 */
export function availableLevel(id, stage) {
  const limits = {
    power: stage + 2,
    radius: 1 + Math.floor((stage - 1) / 2),
    capacity: 1 + Math.floor(stage / 2),
    mouse: stage + 1,
    blower: stage,
    processor: stage,
    detector: stage,
    burner: 1,
    belt: 1,
  };
  return Math.min(UPGRADES[id].max, limits[id]);
}

/* 目的：首购保持轻松，生产设备逐级增加投入；倍率封顶，保留后期自动化的可达性；编写时间：2026-11-14。 */
export function upgradeCost(id, level) {
  const investment = PRODUCTION_UPGRADES.has(id)
    ? Math.min(8, 1 + 0.8 * level * (level + 1))
    : 1;
  return Math.floor(
    UPGRADES[id].base *
      Math.pow(id === "power" ? 1.85 : 1.95, level) *
      investment,
  );
}

/* 目的：将草料产量转换为金币，保留经营多步升级的空间；编写时间：2026-11-14。 */
export function saleValue(grass, processorLevel) {
  return grass * 0.12 * (1 + processorLevel * 0.25);
}

// 草料按整份出售，浮点尾差不能让刚好够买的升级多卖一份。
export function grassForUpgrade(price, coins, processorLevel) {
  return Math.max(0, Math.ceil((price - coins) / saleValue(1, processorLevel) - 1e-8));
}

export const GOLDEN_TUFT_REWARD = 12;
export const BUNDLE_SIZE = 3;

// 每垛另外做两次选择。只保存已兑换次数，收获量由原地剩余的金穗反推。
export function grainTrade(stage, harvested, trades) {
  const earned = Math.floor(harvested / BUNDLE_SIZE);
  const spent = Number.isInteger(trades) ? Math.min(earned, Math.max(0, trades)) : 0;
  return {
    spent,
    available: earned - spent,
    count: harvested - spent * BUNDLE_SIZE,
    price: 90 + 15 * Math.min(9, stage - 1),
  };
}

/* 目的：限制一次手动清理的总产能，范围升级不再逐格重复倍增；编写时间：2026-11-14。 */
export function manualYield(
  powerLevel,
  radiusLevel,
  mode,
  stars,
  fire = false,
) {
  return (
    4 *
    Math.pow(1.55, powerLevel) *
    (1 + radiusLevel * 0.18) *
    (mode === "burst" ? 1.7 : 1) *
    (1 + Math.min(10, stars) * 0.08) *
    (fire ? 2.2 : 1)
  );
}

/* 目的：返回半秒生产预算，自动机升级产生持续而可控的收益；编写时间：2026-11-14。 */
export function automaticYield(kind, level, mode) {
  if (!level) return 0;
  const amount =
    kind === "mouse" ? 6 * Math.pow(1.8, level) : 25 * Math.pow(1.9, level);
  return amount * (mode === "burst" ? 1.35 : 1);
}

/* 目的：旧存档保留原尺寸，新草垛逐步扩大实际可清理的区域；编写时间：2026-11-14。 */
export function pileDimensions(data) {
  const legacy = Boolean(data.remaining);
  return {
    radius:
      data.pileRadius ??
      (legacy ? 10.8 : 10.8 + Math.min(2.5, (data.stage - 1) * 0.35)),
    height:
      data.pileHeight ??
      (legacy ? 6.8 : 6.8 + Math.min(2, (data.stage - 1) * 0.3)),
  };
}
