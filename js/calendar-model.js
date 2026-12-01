/* 月历的数据归并与导出规则；公告发布日期不作为活动日期。 */
(() => {
  const iso = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
    const date = new Date(`${value}T12:00:00`);
    return Number.isFinite(date.getTime()) && iso(date) === value;
  }
  function rangeText(start, end = start) {
    if (!validDate(start) || !validDate(end) || start > end) return "";
    const showYear = start.slice(0, 4) !== end.slice(0, 4);
    const format = (value) => {
      const [year, month, day] = value.split("-").map(Number);
      return `${showYear ? `${year}年` : ""}${month}月${day}日`;
    };
    return start === end ? format(start) : `${format(start)}至${format(end)}`;
  }
  function overlapsMonth(event, month) {
    return event.start.slice(0, 7) <= month && month <= event.end.slice(0, 7);
  }
  function monthsSpanned(events) {
    const months = new Set();
    const serial = (value) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
    for (const { start, end } of events) {
      if (!validDate(start) || !validDate(end) || start > end) continue;
      const last = serial(end);
      for (let i = serial(start); i <= last; i++) {
        months.add(Math.floor(i / 12) + "-" + String(i % 12 + 1).padStart(2, "0"));
      }
    }
    return [...months].sort().reverse();
  }
  function birthdayDate(person, year) {
    if (!Number.isInteger(person?.month) || !Number.isInteger(person.day)) return "";
    const value = `${year}-${String(person.month).padStart(2, "0")}-${String(person.day).padStart(2, "0")}`;
    return validDate(value) ? value : "";
  }
  function nextBirthday(person, today) {
    if (!validDate(today) || !birthdayDate(person, 2000)) return "";
    const first = Number(today.slice(0, 4));
    // 世纪整年可能跳过闰年，仍须等到实际存在的 2 月 29 日。
    for (let year = first; year <= first + 8; year++) {
      const value = birthdayDate(person, year);
      if (value >= today) return value;
    }
    return "";
  }
  function upcomingBirthdays(people, today) {
    const since = Date.parse(today + "T00:00:00Z");
    return people.flatMap((person) => {
      const date = nextBirthday(person, today);
      if (!date) return [];
      const days = (Date.parse(date + "T00:00:00Z") - since) / 86400000;
      return [{ ...person, date, days }];
    }).sort((a, b) => a.days - b.days);
  }
  function webURL(value, hostname) {
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
      if (hostname && url.hostname !== hostname) return "";
      if (hostname) url.protocol = "https:";
      return url.href;
    } catch {
      return "";
    }
  }
  function birthdayItem(item) {
    const text = (value) => typeof value === "string" ? value.trim() : "";
    const name = text(item?.name), birthday = item?.birthday;
    const source = webURL(birthday?.source);
    if (!Number.isSafeInteger(item?.id) || item.id < 1 || !name || !source ||
        !birthdayDate(birthday, 2000)) {
      return null;
    }
    const subjects = Array.isArray(item.subjects) ? item.subjects : [];
    return {
      id: item.id,
      name,
      original: text(item.original),
      image: webURL(item.image, "lain.bgm.tv"),
      birthday: {
        month: birthday.month,
        day: birthday.day,
        source,
        sourceName: text(birthday.sourceName),
      },
      subjects: subjects.filter((subject) =>
        subject && Number.isSafeInteger(subject.id) && subject.id > 0,
      ).map((subject) => ({
        id: subject.id,
        title: text(subject.title),
        original: text(subject.original),
      })),
    };
  }
  function weekStart(value) {
    if (!validDate(value)) return "";
    const date = new Date(value + "T12:00:00");
    date.setDate(date.getDate() - (date.getDay() + 6) % 7);
    return iso(date);
  }
  function canonical(value) {
    try {
      const url = new URL(value);
      const article =
        url.searchParams.get("article_id") || url.searchParams.get("id");
      let path = url.pathname;
      if (url.hostname === "kimetsu.com")
        path = path.replace(/^\/anime(?=\/news)/, "");
      return `${url.hostname}${path}${article ? `?id=${article}` : ""}`;
    } catch {
      return value;
    }
  }
  function eventDay(event, day, today) {
    const during = (value) => event.start <= value && value <= event.end;
    return during(day) ? day : during(today) ? today : event.start;
  }
  function eventChange(event) {
    const change = /[（(【]\s*(?:已)?(取消|停办|延期|cancelled|canceled|postponed)\s*[）)】]/i
      .exec(event.title)?.[1]?.toLowerCase();
    return change ? (change === "延期" || change === "postponed" ? "已延期" : "已取消") : "";
  }
  const searchKey = (value) => String(value ?? "")
    .normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "");
  const eventIndexes = new WeakMap();
  function searchEvents(events, query, { day, today, limit = 5 }) {
    const words = query.normalize("NFKC").split(/\s+/u).map(searchKey).filter(Boolean);
    if (!words.length) return { total: 0, rows: [] };
    let index = eventIndexes.get(events);
    if (!index) {
      index = events.filter((event) =>
        event?.id && validDate(event.start) && validDate(event.end) && event.start <= event.end,
      ).map((event) => {
        const title = searchKey(event.title), venue = searchKey(event.venue);
        const fields = [title, venue, searchKey(event.city), searchKey(event.workTitle), searchKey(event.type)];
        return { event, title, venue, fields };
      });
      eventIndexes.set(events, index);
    }
    const exact = words.join("");
    const matches = [];
    for (const { event, title, venue, fields } of index) {
      if (!words.every((word) => fields.some((field) => field.includes(word)))) continue;
      const relevance = title === exact ? 0 : title.includes(exact) ? 1 : venue.includes(exact) ? 2 : 3;
      const timing = eventChange(event) ? 3 : event.end < today ? 2 : event.start > today ? 1 : 0;
      matches.push({ event, date: eventDay(event, day, today), relevance, timing });
    }
    matches.sort((a, b) =>
      a.relevance - b.relevance || a.timing - b.timing ||
      (a.timing === 2 ? b.event.end.localeCompare(a.event.end) : a.date.localeCompare(b.date)),
    );
    return { total: matches.length, rows: matches.slice(0, limit) };
  }
  function project({ events = [], birthdays = [], work = "all", kind = "all", savedIds = null }) {
    const saved = savedIds === null ? null : new Set(Array.isArray(savedIds) ? savedIds : []);
    const visibleEvents = kind === "birthday" ? [] : events.filter((item) =>
      item && validDate(item.start) && validDate(item.end) && item.start <= item.end &&
      (work === "all" || item.work === work) && (!saved || saved.has(item.id)));
    const eventItems = visibleEvents.map((item) => ({ ...item, calendarType: "event" }));
    const people = kind === "event" ? [] : birthdays.filter((person) =>
      birthdayDate(person, 2000) && (work === "all" || person.work === work),
    );
    const dates = new Map();
    return {
      events: visibleEvents,
      forDate(value) {
        if (!validDate(value)) return [];
        if (dates.has(value)) return dates.get(value);
        const date = new Date(value + "T12:00:00");
        const items = eventItems.filter((item) => item.start <= value && item.end >= value);
        people
          .filter((person) => person.month === date.getMonth() + 1 && person.day === date.getDate())
          .forEach((person) => items.push({
            ...person, title: person.name + "的生日", calendarType: "birthday",
          }));
        const priority = (item) => item.calendarType === "birthday"
          ? 0 : item.start === value || item.end === value ? 1 : 2;
        items.sort((a, b) => priority(a) - priority(b));
        // Keep only a few visited months; the projection itself lives with the view.
        if (dates.size >= 126) dates.clear();
        dates.set(value, items);
        return items;
      },
    };
  }
  function monthRecords({ year, month, work, kind, events, birthdays }) {
    const first = iso(new Date(year, month, 1));
    const last = iso(new Date(year, month + 1, 0));
    const records = [];
    if (kind !== "birthday") {
      for (const item of events) {
        if (
          (work !== "all" && item.work !== work) ||
          item.start > last ||
          item.end < first
        )
          continue;
        const end = new Date(`${item.end}T12:00:00`);
        end.setDate(end.getDate() + 1);
        records.push({ ...item, end: iso(end) });
      }
    }
    if (kind !== "event") {
      for (const person of birthdays) {
        if (
          (work !== "all" && person.work !== work) ||
          person.month !== month + 1
        )
          continue;
        const start = birthdayDate(person, year);
        if (!start) continue;
        records.push({
          id: `birthday-${person.id}`,
          title: `${person.name}的生日`,
          birthday: true,
          start,
          end: iso(new Date(year, month, person.day + 1)),
          source: person.source,
        });
      }
    }
    return records;
  }
  const escapeText = (text) =>
    String(text ?? "")
      .replaceAll("\\", "\\\\")
      .replaceAll("\r", "")
      .replaceAll("\n", "\\n")
      .replaceAll(",", "\\,")
      .replaceAll(";", "\\;");
  // RFC 5545 §3.1: fold at 75 UTF-8 octets without splitting a character.
  function fold(line) {
    const encoder = new TextEncoder();
    const parts = [];
    let part = "",
      bytes = 0;
    for (const character of line) {
      const size = encoder.encode(character).length;
      if (bytes + size > 75) {
        parts.push(part);
        part = " ";
        bytes = 1;
      }
      part += character;
      bytes += size;
    }
    parts.push(part);
    return parts.join("\r\n");
  }
  function calendarFile(records, stamp = new Date()) {
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//AnimeRoam//Calendar//CN",
      "CALSCALE:GREGORIAN",
    ];
    for (const item of records) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:${encodeURIComponent(item.id)}@anime-roam.local`,
        `DTSTAMP:${stamp
          .toISOString()
          .replace(/[-:]/g, "")
          .replace(/\.\d{3}/, "")}`,
        `DTSTART;VALUE=DATE:${item.start.replaceAll("-", "")}`,
        `DTEND;VALUE=DATE:${item.end.replaceAll("-", "")}`,
        `SUMMARY:${escapeText(item.title)}`,
      );
      const location = [...new Set([item.city, item.venue].filter(Boolean))].join(" · ");
      if (location) lines.push(`LOCATION:${escapeText(location)}`);
      const source = webURL(item.source);
      if (source) lines.push(`DESCRIPTION:${escapeText(`资料来源：${source}`)}`, `URL:${source}`);
      if (item.birthday) lines.push("RRULE:FREQ=YEARLY");
      lines.push("END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
  }
  window.RoamCalendarModel = {
    iso,
    validDate,
    rangeText,
    overlapsMonth,
    monthsSpanned,
    birthdayDate,
    nextBirthday,
    upcomingBirthdays,
    birthdayItem,
    weekStart,
    canonical,
    eventDay,
    eventChange,
    searchEvents,
    project,
    monthRecords,
    calendarFile,
  };
})();
