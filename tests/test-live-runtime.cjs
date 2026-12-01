const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function runSource(file, globals) {
  const runtime = vm.createContext(globals);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), runtime);
  return runtime.window;
}

test("snapshot calls time out together, keep the last catalogue, and allow a retry", async () => {
  const controllers = [];
  let pending = false, calls = 0;
  const initial = { items: [{ id: "older" }] };
  const recovered = { items: [{ id: "newer" }] };
  let data = initial;
  const { Roam } = runSource("core.js", {
    window: { RoamData: { works: [] } },
    matchMedia: () => ({ matches: false }),
    AbortSignal: {
      timeout(ms) {
        assert.equal(ms, 10000);
        const controller = new AbortController();
        controllers.push(controller);
        return controller.signal;
      },
    },
    fetch(url, { signal }) {
      assert.equal(url, "/api/activities");
      calls++;
      if (!pending) return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    },
  });
  assert.equal(await Roam.loadActivities(), initial);
  pending = true;
  const first = Roam.loadActivities(true);
  assert.equal(Roam.loadActivities(true), first);
  controllers.at(-1).abort(new Error("Timeout"));
  const stale = await first;
  assert.equal(stale.stale, true);
  assert.equal(stale.items, initial.items);
  assert.equal(calls, 2);

  pending = false;
  data = recovered;
  assert.equal(await Roam.loadActivities(true), recovered);
  assert.equal(calls, 3);
});

test("defense directions preserve distances and leave fenced cells unreachable", () => {
  const { RoamFlowField } = runSource("flow-field.js", { window: {} });
  assert.deepEqual(Array.from(RoamFlowField.create(4, 3, 0, new Set([1, 5, 9]))),
    [0, -1, -1, -1, 1, -1, -1, -1, 2, -1, -1, -1]);
  assert.deepEqual(Array.from(RoamFlowField.create(4, 3, 0, new Set([1, 9]))),
    [0, -1, 4, 5, 1, 2, 3, 4, 2, -1, 4, 5]);
});
