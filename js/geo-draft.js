/* Handoff for reviewed public place names, in this browser tab only. */
(() => {
  "use strict";
  const storageKey = "roam.geo-draft";
  const validCity = (value) => typeof value === "string" && /^[\p{L}]{2,18}$/u.test(value) && value !== "all";

  function clean(value) {
    const language = window.RoamMapLanguage, trip = window.RoamMapTripModel;
    if (!validCity(value?.city) || language.publicQuery(value.city) !== value.city || !Array.isArray(value.targets) ||
        value.targets.length < 1 || value.targets.length > 12) return null;
    const targets = [...new Set(value.targets.map(language.publicQuery))];
    if (targets.includes("")) return null;
    const days = Number.isInteger(value.days) && value.days >= 1 && value.days <= 7 ? value.days : 1;
    const mode = trip.mode(value.mode);
    const intent = targets.length > 1 && value.intent === "route" ? "route" : "search";
    const lodging = language.publicQuery(value.lodging);
    return {
      city: value.city, targets, days, mode, intent,
      ...(window.RoamCalendarModel.validDate(value.date) ? { date: value.date } : {}),
      ...(trip.time(value.departure) ? { departure: value.departure } : {}),
      ...(trip.time(value.targetEnd) ? { targetEnd: value.targetEnd } : {}),
      ...(targets.includes(lodging) && targets.length > 1 ? { lodging } : {}),
      ...(typeof value.keepOrder === "boolean" ? { keepOrder: value.keepOrder } : {}),
    };
  }

  function save(value) {
    const draft = clean(value);
    if (!draft) return false;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ draft, expires: Date.now() + 120000 }));
      return true;
    } catch { return false; }
  }

  function take(city) {
    try {
      const stored = sessionStorage.getItem(storageKey);
      const value = JSON.parse(stored);
      if (!Number.isFinite(value?.expires) || value.expires <= Date.now() ||
          value.expires > Date.now() + 120000) {
        sessionStorage.removeItem(storageKey);
        return null;
      }
      const draft = clean(value.draft);
      if (draft && draft.city !== city) return null;
      sessionStorage.removeItem(storageKey);
      return draft;
    } catch {
      try { sessionStorage.removeItem(storageKey); } catch {}
      return null;
    }
  }

  window.RoamGeoDraft = { save, take, clean };
})();
