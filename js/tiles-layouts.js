/* 六关的布局、暂存空间和道具。棋盘始终为七格宽。 */
(() => {
  const levels = [
    {
      id: 1,
      name: "热热手",
      count: 12,
      palette: 4,
      slots: 7,
      seals: 0,
      icon: "leaf",
      text: "练习遮挡与三张消除。",
      tools: { undo: 3, shuffle: 2, hint: 3 },
    },
    {
      id: 2,
      name: "七层深局",
      bridge: true,
      count: 144,
      palette: 14,
      slots: 6,
      seals: 0,
      icon: "bell",
      text: "最后一格若能翻出第三张，便可接着取牌。",
      tools: { undo: 2, shuffle: 1, hint: 1 },
    },
    {
      id: 3,
      name: "双塔牵制",
      bridge: true,
      count: 168,
      palette: 14,
      slots: 6,
      seals: 0,
      icon: "moon",
      text: "配对跨越两座塔，洗牌机会用完即止。",
      tools: { undo: 1, shuffle: 1, hint: 1 },
    },
    {
      id: 4,
      name: "错位回廊",
      count: 180,
      palette: 14,
      slots: 5,
      seals: 4,
      icon: "fan",
      text: "出现封牌，累计消除后才能取走。",
      tools: { undo: 1, shuffle: 0, hint: 1 },
    },
    {
      id: 5,
      name: "四庭迷阵",
      count: 216,
      palette: 16,
      slots: 4,
      seals: 8,
      icon: "magnet",
      text: "四座牌庭，封牌翻倍，只能撤回一次。",
      tools: { undo: 1, shuffle: 0, hint: 0 },
    },
    {
      id: 6,
      name: "环廊终局",
      count: 252,
      palette: 16,
      slots: 4,
      seals: 16,
      icon: "chest",
      text: "十三层环廊，靠四格走完，无道具。",
      tools: { undo: 0, shuffle: 0, hint: 0 },
    },
  ];
  function positions(id) {
    const result = [],
      add = (x, y, z) => result.push({ x, y, z });
    if (id === 1) {
      for (let z = 0; z < 2; z++)
        for (let y = 0; y < 2; y++)
          for (let x = 0; x < 3; x++) add(x + 1 + z * 0.4, y + 1 + z * 0.4, z);
    } else if (id === 2) {
      for (let z = 1; z <= 6; z++) {
        const n = 8 - z,
          offset = (7 - n) / 2;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) add(x + offset, y + offset, z);
      }
      for (const [x, y] of [
        [1.5, 1.5],
        [4.5, 1.5],
        [1.5, 4.5],
        [4.5, 4.5],
        [3, 3],
      ])
        add(x, y, 0);
    } else if (id === 3) {
      const sizes = [
        [3, 7],
        [3, 7],
        [3, 6],
        [2, 5],
        [2, 4],
        [1, 3],
        [1, 2],
        [1, 1],
      ];
      sizes.forEach(([w, h], z) => {
        for (const center of [1, 5])
          for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++)
              add(center - (w - 1) / 2 + x, 3 - (h - 1) / 2 + y, z);
      });
    } else if (id === 4) {
      for (let z = 0; z < 8; z++) {
        const n = z === 0 ? 7 : 8 - z,
          offset = (7 - n) / 2;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            if (z === 0 && x < 3 && y < 3) continue;
            add(x + offset, y + offset, z);
          }
      }
    } else if (id === 5) {
      for (let z = 0; z < 8; z++) {
        const n = z < 5 ? 3 : z < 7 ? 2 : 1;
        for (const cy of [1, 5])
          for (const cx of [1, 5])
            for (let y = 0; y < n; y++)
              for (let x = 0; x < n; x++)
                add(cx - (n - 1) / 2 + x, cy - (n - 1) / 2 + y, z);
      }
    } else if (id === 6) {
      for (let z = 0; z < 12; z++) {
        const n = z % 2 ? 5 : 7,
          offset = z % 2 ? 0.75 : 0,
          stride = z % 2 ? 1.125 : 1;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++)
            if (!x || !y || x === n - 1 || y === n - 1)
              add(offset + x * stride, offset + y * stride, z);
      }
      for (const v of [1.5, 3, 4.5])
        for (const [x, y] of [
          [0.75, v],
          [5.25, v],
          [v, 0.75],
          [v, 5.25],
        ])
          add(x, y, 12);
    }
    return result;
  }
  window.RoamTilesLayouts = { levels, positions };
})();
