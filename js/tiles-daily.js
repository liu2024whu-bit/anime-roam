/* Seven short boards rotate by date. Each mask is a centered layer of tiles. */
(() => {
  "use strict";
  const designs = [
    {
      name: "守灯塔", icon: "bell", slots: 7, palette: 7, seals: 0,
      text: "从塔顶向下取牌，先找齐三张腾出槽位。",
      tools: { undo: 2, shuffle: 0, hint: 2 },
      layers: [
        ["..###..", ".#####.", ".#####.", "..###.."],
        ["..###..", "..###..", "..###.."],
        ["...#...", "..###..", "...#..."],
      ],
    },
    {
      name: "渡桥", icon: "water", slots: 6, palette: 8, seals: 0,
      text: "两岸的牌可以交替拿，桥面下也藏着配对。",
      tools: { undo: 1, shuffle: 1, hint: 1 },
      layers: [
        [".##.##.", ".##.##.", ".#####.", ".#####.", ".##.##.", ".##.##."],
        ["..##...", ".#####.", "...##.."],
        ["..###..", "..####."],
      ],
    },
    {
      name: "回声门", icon: "scroll", slots: 5, palette: 9, seals: 2,
      text: "两张封牌随进度解锁。先用现在能拿到的牌凑成组。",
      tools: { undo: 1, shuffle: 0, hint: 1 },
      layers: [
        [".#####.", ".#####.", ".##.##.", ".##.##.", ".##.##.", ".##.##."],
        ["..###..", ".##.##.", ".#...#.", ".#...#."],
        ["..###..", "...###.", "..#.#.."],
      ],
    },
    {
      name: "折扇", icon: "fan", slots: 6, palette: 10, seals: 2,
      text: "先展开扇面。被压在扇骨下的配对可以稍后处理。",
      tools: { undo: 0, shuffle: 0, hint: 1 },
      layers: [
        ["...#...", "..###..", ".#####.", "#######", "#######", ".#####."],
        ["..###..", ".#####.", ".#####.", "..###.."],
        ["..##...", "...##.."],
      ],
    },
    {
      name: "双峰", icon: "moon", slots: 5, palette: 11, seals: 3,
      text: "两座山峰共用五格暂存槽。先确认第三张在哪一侧。",
      tools: { undo: 1, shuffle: 0, hint: 0 },
      layers: [
        [".##.##.", ".##.##.", "#######", "#######", ".##.##.", ".##.##."],
        [".##.##.", ".##.##.", ".##.##.", "..#.#.."],
        ["..#.#..", ".##.##.", "..#.#.."],
        ["..#.#.."],
      ],
    },
    {
      name: "环潮", icon: "cat", slots: 4, palette: 12, seals: 3,
      text: "从环廊两侧找配对，留出空间等封牌打开。",
      tools: { undo: 1, shuffle: 0, hint: 0 },
      layers: [
        ["#######", "#######", "##...##", "##...##", "##...##", "#######", "#######"],
        [".#####.", ".#...#.", ".#####."],
        ["..###..", "...#...", "..###..", "...#..."],
      ],
    },
    {
      name: "落星庭", icon: "star", slots: 4, palette: 13, seals: 6,
      text: "从庭心向四周打开层叠牌。四格暂存槽，无道具。",
      tools: { undo: 0, shuffle: 0, hint: 0 },
      layers: [
        ["..###..", ".#####.", "#######", "#######", "#######", ".#####.", "..###.."],
        ["..###..", ".#####.", "..###..", ".#####.", "..###.."],
        ["..###..", "..#.#..", "..###.."],
        ["..#.#.."],
      ],
    },
  ];
  const boards = designs.map(({ layers, ...design }, index) => {
    const points = layers.flatMap((layer, z) => {
      const offset = (7 - layer.length) / 2;
      return layer.flatMap((row, y) => [...row].flatMap((cell, x) =>
        cell === "#" ? [{ x, y: offset + y, z }] : [],
      ));
    });
    if (points.length % 3 || points.length < design.palette * 3)
      throw new RangeError("今日牌局的牌数有误");
    return { ...design, id: 101 + index, points, count: points.length, pressure: index + 2 };
  });

  function forDate(day) {
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const time = Date.parse(day + "T00:00:00Z");
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== day) return null;
    const epochDay = time / 86400000;
    const index = ((epochDay % boards.length) + boards.length) % boards.length;
    const seed = (Math.imul(epochDay, 2654435761) >>> 0) % 2147483647;
    return { day, level: boards[index].id, seed };
  }

  window.RoamTilesDaily = { forDate, board: (id) => boards.find((item) => item.id === id) };
})();
