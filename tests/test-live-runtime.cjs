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

test("announcement cards keep dates in the excerpt and preserve formal headlines", () => {
  const { Roam } = runSource("core.js", {
    window: { RoamData: { works: [] } },
    matchMedia: () => ({ matches: false }),
  });
  const post = "新一期展览,下周见 ✨ 原画公开展出 📍地点：城市展厅 📅 11月20日开放";
  const social = Roam.announcementCopy({ title: post, titleKind: "excerpt" });
  assert.equal(social.heading, "新一期展览，下周见");
  assert.match(social.excerpt, /城市展厅.*11月20日/);
  const official = Roam.announcementCopy({ title: post, excerpt: post });
  assert.equal(official.heading, post);
  assert.equal(official.excerpt, "");
  const long = "动画原画公开展出".repeat(8);
  const clipped = Roam.announcementCopy({ title: long, titleKind: "excerpt" });
  assert.equal([...clipped.heading].length, 46);
  assert.equal(clipped.excerpt, long);
});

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

test("a cold venue read does not hold up the initial activity catalogue", async () => {
  const catalogue = { items: [{ id: "ticket" }], venueSchedules: [] };
  const venues = { items: [{ id: "venue" }], status: "partial", bySource: { first: "ok", second: "unavailable" } };
  let finishVenue, calls = [];
  const { Roam } = runSource("core.js", {
    window: { RoamData: { works: [] } },
    matchMedia: () => ({ matches: false }),
    AbortSignal,
    fetch(url) {
      calls.push(url);
      if (url === "/api/activities") return Promise.resolve({ ok: true, json: async () => catalogue });
      assert.equal(url, "/api/activity-schedules");
      return new Promise(resolve => { finishVenue = () => resolve({ ok: true, json: async () => venues }); });
    },
  });
  const ready = Roam.loadActivitiesWithSchedules();
  assert.equal(await Roam.loadActivities(), catalogue);
  const together = Roam.loadActivitiesWithSchedules();
  finishVenue();
  for (const snapshot of await Promise.all([ready, together])) {
    assert.equal(snapshot.items, catalogue.items);
    assert.equal(snapshot.venueSchedules, venues.items);
    assert.equal(snapshot.venueSources, venues.bySource);
    assert.match(Roam.activityCoverageHint(snapshot), /部分活动来源/);
  }
  assert.deepEqual(calls, ["/api/activities", "/api/activity-schedules"]);
});

test("defense directions preserve distances and leave fenced cells unreachable", () => {
  const { RoamFlowField } = runSource("flow-field.js", { window: {} });
  assert.deepEqual(Array.from(RoamFlowField.create(4, 3, 0, new Set([1, 5, 9]))),
    [0, -1, -1, -1, 1, -1, -1, -1, 2, -1, -1, -1]);
  assert.deepEqual(Array.from(RoamFlowField.create(4, 3, 0, new Set([1, 9]))),
    [0, -1, 4, 5, 1, 2, 3, 4, 2, -1, 4, 5]);
});
