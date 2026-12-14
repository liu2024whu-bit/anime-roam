const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const runtime = vm.createContext({ window: {}, TextEncoder, URL, URLSearchParams });
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/calendar-model.js"), "utf8"), runtime);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/map-state.js"), "utf8"), runtime);
const { calendarFile, eventDay, monthRecords, monthsSpanned, overlapsDates, overlapsMonth, project, rangeText } = runtime.window.RoamCalendarModel;

test("formats a Chinese date range without losing a change of month or year", () => {
  assert.equal(rangeText("2026-12-05"), "12月5日");
  assert.equal(rangeText("2026-12-05", "2026-12-06", { year: true }), "2026年12月5日至6日");
  assert.equal(rangeText("2026-11-28", "2026-12-06"), "11月28日至12月6日");
  assert.equal(rangeText("2026-12-30", "2027-01-02"), "2026年12月30日至2027年1月2日");
});

test("activity month filters include the full event span, even across New Year", () => {
  const event = { start: "2026-11-30", end: "2027-01-02" };
  assert.deepEqual(Array.from(monthsSpanned([event, { start: "2027-02-30", end: "2027-04-01" }])),
    ["2027-01", "2026-12", "2026-11"]);
  assert.equal(overlapsMonth(event, "2026-12"), true);
  assert.equal(overlapsMonth(event, "2027-01"), true);
  assert.equal(overlapsMonth(event, "2027-02"), false);
});

test("map and atlas retain the difference between opening and hosting months", () => {
  const { format, parse, matches, statsHref } = runtime.window.RoamMapState;
  const old = { start:"2026-12-29", end:"2027-01-02" };
  const delayed = { ...old, start:"2026-12-31", closedDates:["2026-12-31"] };
  const cancelled = { ...old, title:"动画展（已取消）" };
  const online = { ...old, venue:"线上放映厅" };
  for (const [monthBy, expected] of [["opening", [delayed]], ["hosting", [old, delayed]], ["", [old, delayed, cancelled, online]]]) {
    for (const href of [format, statsHref]) {
      const state = parse(new URLSearchParams(href({ city:"all", month:"2027-01", monthBy }).split("?")[1]));
      assert.equal(state.monthBy, monthBy);
      assert.deepEqual([old, delayed, cancelled, online].filter(event => matches(event, state, () => true)), expected);
    }
  }
  assert.equal(parse(new URLSearchParams("monthBy=opening")).monthBy, "");
});

test("editing an activity period as one day clears both previous bounds in the address and results", () => {
  const { dateRange, matches, parse, setDates, statsHref } = runtime.window.RoamMapState;
  const params = new URLSearchParams(statsHref({ date: "2026-12-11", endDate: "2026-12-13" }).split("?")[1]);
  const dates = [10, 11, 13, 15].map(day => "2026-12-" + day);
  const selected = () => dates.filter(day => matches({ start:day, end:day }, parse(params), () => true));
  assert.deepEqual(selected(), [dates[1], dates[2]]);
  for (const day of [dates[0], dates[3]]) {
    const range = dateRange(day);
    setDates(params, range.date, range.endDate);
    assert.deepEqual(selected(), [day]);
    assert.equal(params.toString(), "atlas=static&date=" + day);
    setDates(params, dates[1], dates[2]);
    assert.equal(params.has("date"), false);
  }
  setDates(params, dates[3], dates[1]);
  assert.deepEqual(selected(), [dates[3]]);
  setDates(params, "", dates[2]);
  assert.deepEqual(selected(), dates);
});

test("confirmed venue closures hide only the affected days on the calendar and map date filters", () => {
  const { matches } = runtime.window.RoamMapState;
  const event = {
    id: "sourced-gallery", title: "动画原画展", start: "2026-08-11", end: "2026-10-31",
    closedDates: ["2026-08-17", "2026-08-18", "2026-08-18"], source: "https://example.org/program",
  };
  const calendar = project({ events: [event] });
  assert.equal(calendar.forDate("2026-08-17").length, 0);
  assert.equal(calendar.forDate("2026-08-19")[0].id, event.id);
  assert.equal(eventDay(event, "2026-08-17", "2026-08-18"), "2026-08-19");
  assert.equal(overlapsDates(event, "2026-08-17", "2026-08-18"), false);
  const search = { status: "all", type: "all", date: "2026-08-17" };
  assert.equal(matches(event, search, () => true), false);
  assert.equal(matches(event, { ...search, endDate: "2026-08-19" }, () => true), true);
  assert.equal(matches({ ...event, closedDates: undefined }, search, () => true), true);
  assert.equal(overlapsMonth(event, "2026-10"), true);
  assert.equal(calendar.events[0].source, event.source);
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

test("exports confirmed closed days as date exceptions while keeping separately opened days", () => {
  const event = {
    id: "example-schedule", title: "动画原画展", start: "2026-09-28", end: "2026-10-12",
    closedDates: ["2026-09-28", "2026-10-12", "2026-10-12", "2026-10-19"],
    source: "https://example.org/exhibit",
  };
  const rows = monthRecords({ year: 2026, month: 9, work: "all", kind: "event", events: [event] });
  const file = calendarFile(rows, stamp);
  assert.equal(overlapsDates(event, "2026-10-05"), true);
  assert.equal(overlapsMonth({ ...event, end: "2026-09-28" }, "2026-09"), false);
  assert.match(file, /DTSTART;VALUE=DATE:20260928\r\nDTEND;VALUE=DATE:20260929/);
  assert.match(file, /RRULE:FREQ=DAILY;COUNT=15/);
  assert.match(file, /EXDATE;VALUE=DATE:20260928,20261012\r\n/);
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

test("public performance openings export as sourced local appointments with no estimated end", () => {
  const event = {
    id: "performance", title: "动画音乐会", start: "2026-12-05", end: "2026-12-06",
    city: "北京市", country: "中国", venue: "音乐厅", source: "https://example.org/tickets",
    venueSchedule: { source: "https://example.org/schedule", sessionTimes: ["2026-12-05 19:30:00", "2026-12-06 14:00:00"] },
  };
  const rows = monthRecords({ year: 2026, month: 11, work: "all", kind: "event", events: [event] });
  const ics = calendarFile(rows, stamp);
  assert.equal(rows.length, 2);
  assert.match(ics, /DTSTART:20261205T113000Z/);
  assert.match(ics, /DTSTART:20261206T060000Z/);
  assert.equal(ics.match(/URL:https:\/\/example.org\/schedule/g).length, 2);
  assert(!ics.includes("DTEND"));
});

test("changed notices stay on their original day while only confirmed sessions export", () => {
  const cancelled = {
    id: "cancelled", title: "【取消】原定动画音乐会", start: "2026-12-06", end: "2026-12-06",
    city: "北京市", country: "中国", source: "https://example.org/cancelled",
    venueSchedule: { sessionTimes: ["2026-12-06 14:00:00"] },
  };
  const waiting = {
    ...cancelled, id: "postponed", title: "原定动画见面会（已延期）", source: "https://example.org/change",
  };
  const confirmed = {
    ...cancelled, id: "confirmed", title: "动画音乐会", start: "2026-12-20", end: "2026-12-20",
    venueSchedule: { source: "https://example.org/new-schedule", sessionTimes: ["2026-12-20 15:30:00"] },
  };
  const events = [cancelled, waiting, confirmed];
  const calendar = project({ events });
  assert.deepEqual(Array.from(calendar.forDate("2026-12-06"), item => item.id), ["cancelled", "postponed"]);
  const rows = monthRecords({ year: 2026, month: 11, work: "all", kind: "event", events });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].session, "2026-12-20 15:30:00");
  const ics = calendarFile(rows, stamp);
  assert.match(ics, /DTSTART:20261220T073000Z/);
  assert.match(ics, /URL:https:\/\/example\.org\/new-schedule/);
  assert.doesNotMatch(ics, /20261206|example\.org\/(?:cancelled|change)/);
});
