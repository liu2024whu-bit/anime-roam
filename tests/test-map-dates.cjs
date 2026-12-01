const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const runtime = vm.createContext({ window: {} });
for (const file of ["calendar-model.js", "map-date-explorer.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), runtime);
}
const { rangesFor, nearest, daysOfWeek } = runtime.window.RoamMapDateExplorer;

test("daily counts include each day of an ongoing event and respect the month filter", () => {
  const ranges = rangesFor([
    { start: "2024-02-27", end: "2024-03-01" },
    { start: "2024-02-29", end: "2024-02-29" },
    { start: "2024-02-30", end: "2024-03-01" },
    { start: "2024-02-29", end: "2024-02-27" },
  ], "2024-02");
  assert.deepEqual(Array.from(daysOfWeek(ranges, "2024-02-26"), (day) => day.count), [0, 1, 1, 2, 0, 0, 0]);
});

test("week navigation skips empty periods and can open a catalog of past activities", () => {
  const ranges = rangesFor([
    { start: "2025-12-01", end: "2025-12-16" },
    { start: "2026-04-01", end: "2026-04-02" },
  ]);
  assert.equal(nearest(ranges, "2025-12-08", true), "2025-12-08");
  assert.equal(nearest(ranges, "2026-01-15", true), "2026-04-01");
  assert.equal(nearest(ranges, "2026-01-15", false), "2025-12-16");
  assert.equal(nearest(ranges, "2026-12-01", true), "");
  assert.equal(nearest(ranges, "2026-12-01", false), "2026-04-02");
  assert.equal(nearest([], "2026-12-01", false), "");
});
