const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const runtime = vm.createContext({ window: {}, TextEncoder, URL });
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/calendar-model.js"), "utf8"), runtime);
const { calendarFile, monthRecords, monthsSpanned, overlapsMonth } = runtime.window.RoamCalendarModel;

test("activity month filters include the full event span, even across New Year", () => {
  const event = { start: "2026-11-30", end: "2027-01-02" };
  assert.deepEqual(Array.from(monthsSpanned([event, { start: "2027-02-30", end: "2027-04-01" }])),
    ["2027-01", "2026-12", "2026-11"]);
  assert.equal(overlapsMonth(event, "2026-12"), true);
  assert.equal(overlapsMonth(event, "2027-01"), true);
  assert.equal(overlapsMonth(event, "2027-02"), false);
});
const stamp = new Date("2026-11-30T04:00:00Z");

test("exports a sourced event with its complete date span and UTF-8 venue", () => {
  const event = {
    id: "example-show", title: "纸灯动画展", start: "2026-12-30", end: "2027-01-02",
    city: "武汉市", venue: "星轨艺术馆".repeat(6) + "、一厅,二厅", source: "https://example.org/program?id=12",
  };
  const rows = monthRecords({ year: 2026, month: 11, work: "all", kind: "event", events: [event] });
  const file = calendarFile(rows, stamp);
  assert(file.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  const unfolded = file.replace(/\r\n /g, "");
  assert(unfolded.includes("LOCATION:武汉市 · " + event.venue.replace(",", "\\,")));
  assert(unfolded.includes("URL:" + event.source));
  assert(unfolded.includes("DTSTART;VALUE=DATE:20261230"));
  assert(unfolded.includes("DTEND;VALUE=DATE:20270103"));
});

test("a manually entered birthday imports with a yearly rule and no empty URI", () => {
  const rows = monthRecords({ year: 2026, month: 11, work: "all", kind: "birthday",
    birthdays: [{ id: "manual-character", name: "纸灯", month: 12, day: 18 }] });
  const file = calendarFile(rows, stamp);
  assert(file.includes("SUMMARY:纸灯的生日"));
  assert(file.includes("RRULE:FREQ=YEARLY"));
  assert(!file.includes("\r\nURL:"));
  assert(!file.includes("undefined"));
});
