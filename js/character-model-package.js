/* The browser accepts only data exported for its fixed character CNN. */
(() => {
  "use strict";
  const format = "roam-character-cnn-v1";
  const key = "roam.character-model-v1";
  const limit = 256 * 1024;
  const size = 64;
  const slug = /^[a-z0-9][a-z0-9-]{0,63}$/i;
  const label = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const finite = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

  function validate(input) {
    if (input?.format !== format || !Array.isArray(input.classes) || input.classes.length < 2 || input.classes.length > 64) {
      throw new Error("请选择角色 CNN 训练脚本导出的模型包");
    }
    const ids = new Set();
    const classes = input.classes.map((row) => {
      if (typeof row?.id !== "string" || !slug.test(row.id) || ids.has(row.id) || !label(row.name, 60)) {
        throw new Error("角色名称或编号无效");
      }
      ids.add(row.id);
      const route = (value) => typeof value === "string" && slug.test(value) ? value : "";
      return { id: row.id, name: label(row.name, 60), title: label(row.title, 60), work: route(row.work), person: route(row.person) };
    });
    const pack = input.model;
    if (pack?.version !== 1 || pack.architecture !== "cnn" || pack.size !== size || pack.structure?.stages !== 3 ||
        !Array.isArray(pack.mean) || pack.mean.length !== 3 || !pack.mean.every((value) => finite(value, 0, 1)) ||
        !Array.isArray(pack.std) || pack.std.length !== 3 || !pack.std.every((value) => finite(value, .0009, 1))) {
      throw new Error("模型结构或图像参数不兼容");
    }
    const shapes = {
      "stages.0.weight": [16, 3, 3, 3], "stages.0.bias": [16],
      "stages.1.weight": [32, 16, 3, 3], "stages.1.bias": [32],
      "stages.2.weight": [64, 32, 3, 3], "stages.2.bias": [64],
      "head.weight": [classes.length, 256], "head.bias": [classes.length],
    };
    const tensors = {};
    let length = 0;
    for (const [name, shape] of Object.entries(shapes)) {
      const tensor = Object.hasOwn(pack.tensors || {}, name) ? pack.tensors[name] : null;
      if (!Array.isArray(tensor?.shape) || tensor.shape.length !== shape.length ||
          !shape.every((value, index) => tensor.shape[index] === value) || tensor.offset !== length ||
          !finite(tensor.scale, Number.MIN_VALUE, 10000)) {
        throw new Error("模型权重与角色清单不匹配");
      }
      tensors[name] = { shape, offset: length, scale: tensor.scale };
      length += shape.reduce((product, value) => product * value, 1);
    }
    if (typeof pack.values !== "string" || pack.values.length !== Math.ceil(length / 3) * 4) {
      throw new Error("模型权重不完整");
    }
    try {
      if (atob(pack.values).length !== length) throw new Error();
    } catch {
      throw new Error("模型权重不完整");
    }
    const data = { format, classes, model: {
      version: 1, architecture: "cnn", size, mean: pack.mean, std: pack.std,
      structure: { stages: 3 }, tensors, values: pack.values,
    } };
    const stats = input.metrics;
    const split = ["train", "validation", "test"];
    if (split.every((name) => Number.isSafeInteger(stats?.counts?.[name]) && stats.counts[name] > 0) &&
        Number.isSafeInteger(stats.testCorrect) && finite(stats.testCorrect, 0, stats.counts.test) &&
        finite(stats.validationAccuracy, 0, 1)) {
      data.metrics = { counts: Object.fromEntries(split.map((name) => [name, stats.counts[name]])),
        testCorrect: stats.testCorrect, validationAccuracy: stats.validationAccuracy };
    }
    return data;
  }

  function read() {
    try {
      const data = localStorage.getItem(key);
      return data && data.length <= limit ? validate(JSON.parse(data)) : null;
    } catch {
      return null;
    }
  }

  globalThis.RoamCharacterPackage = { key, limit, validate, read };
})();
