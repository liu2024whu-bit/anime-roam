/* 一段拖建/清理是一笔事务；取消、预算检查和白昼撤回集中管理。 */
(() => {
  function create({ read, valid, apply, revert, changed }) {
    const Land = window.RoamDefenseLand;
    let stroke = null, record = null, revision = 0;
    function preview() {
      if (!stroke) return null;
      const { state, land, types } = read();
      return { ...Land.assess(stroke.cells, stroke.tool, land, types, valid, state.gold), tool: stroke.tool };
    }
    function extend(p) {
      if (!stroke) return false;
      p = { gx: Math.max(0, Math.min(63, p.gx)), gy: Math.max(0, Math.min(47, p.gy)) };
      let added = false;
      for (const next of Land.line(stroke.last || p, p)) {
        const index = Land.key(next);
        if (stroke.seen.has(index)) continue;
        stroke.seen.add(index);
        stroke.cells.push(next);
        added = true;
      }
      stroke.last = p;
      if (added) { revision++; changed({ preview: true }); }
      return added;
    }
    function begin(tool, p, pointerId) {
      const { state, phase } = read();
      if (phase !== "playing") return false;
      if (tool === "clear" && state.dayPhase !== "day") {
        changed({ message: "地块整理在白昼进行，夜间先守住营地。" });
        return false;
      }
      stroke = { tool, pointerId, cells: [], seen: new Set(), last: null, day: state.day, dayPhase: state.dayPhase };
      extend(p);
      return true;
    }
    function cancel(message = "") {
      if (!stroke) return;
      stroke = null;
      revision++;
      changed({ message });
    }
    function finish(pointerId) {
      if (!stroke || stroke.pointerId !== pointerId) return false;
      const { state, phase } = read(), plan = preview(), transaction = stroke;
      stroke = null;
      revision++;
      if (phase !== "playing" || transaction.day !== state.day || transaction.dayPhase !== state.dayPhase) {
        changed({ message: "规划已取消，未扣费。" }); return false;
      }
      if (!plan.accepted.length || !plan.affordable) {
        changed({ message: !plan.accepted.length ? "这段没有可操作地块，未扣费。" : `需要${plan.cost}金币，整段未提交、未扣费。` });
        return false;
      }
      const entries = apply(plan);
      record = state.dayPhase === "day" ? { tool: plan.tool, entries, cost: plan.cost, day: state.day } : null;
      changed({ committed: true, terrain: plan.tool === "clear",
        message: `${plan.tool === "clear" ? "已整理" : "已建造"}${entries.length}格 · ${plan.cost}金币${plan.invalid ? ` · 跳过${plan.invalid}个无效格` : ""}${record ? " · 白昼可撤回上段" : ""}` });
      return true;
    }
    function canUndo() {
      const { state, phase, land } = read();
      if (stroke || !record || phase !== "playing" || state.dayPhase !== "day" || state.day !== record.day) return false;
      return record.entries.every((entry) => record.tool === "clear"
        ? !land[Land.key(entry)] && !state.towers.some((t) => t.hp > 0 && t.gx === entry.gx && t.gy === entry.gy)
        : state.towers.includes(entry) && entry.hp === entry.max && entry.level === 1 && !entry.branch);
    }
    function undo() {
      if (!canUndo()) {
        record = null;
        changed({ message: "只能撤回同一白昼内仍完整、未升级的最近一段。" });
        return false;
      }
      const previous = record;
      record = null;
      revert(previous);
      changed({ committed: true, terrain: previous.tool === "clear", message: `已撤回${previous.entries.length}格 · 返还${previous.cost}金币。` });
      return true;
    }
    return { begin, extend, finish, cancel, preview, canUndo, undo,
      invalidateUndo(message = "") {
        const hadRecord = Boolean(record);
        record = null;
        if (hadRecord && message) changed({ message });
      },
      ownsPointer: (id) => stroke?.pointerId === id,
      get revision() { return revision; },
      get active() { return Boolean(stroke); },
      inspect: () => ({ revision, tool: stroke?.tool || null, pointerId: stroke?.pointerId,
        preview: preview(), undo: record ? { tool: record.tool, day: record.day, count: record.entries.length, cost: record.cost, eligible: canUndo() } : null }),
    };
  }
  window.RoamDefensePlanning = { create };
})();
