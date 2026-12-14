/* Public map records and user pins stay in the browser that created them. */
(() => {
  "use strict";
  const A = window.Roam;
  const localKey = "map-local-places";
  const eventKey = "topic-map-events";
  const localId = (id) => typeof id === "string" && /^place-local-[a-f0-9]{32}$/.test(id);
  const directoryId = (id) => typeof id === "string" && id.startsWith("place-catalog-") &&
    window.RoamMapState.publicEventId(id.slice("place-catalog-".length));
  const pinId = (id) => localId(id) || directoryId(id) || (typeof id === "string" &&
    !id.startsWith("place-local-") && !id.startsWith("place-catalog-") &&
    /^place-[a-z0-9][a-z0-9._-]{0,94}$/i.test(id));
  const list = (key) => {
    const records = A.read(key, []);
    return Array.isArray(records) ? records : [];
  };
  const validPoint = ({ lng, lat }) => Number.isFinite(lng) && Math.abs(lng) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90;
  function publicVenue(record) {
    if (!record || typeof record.venue !== "string" || !/^https:\/\//.test(record.source)) return false;
    if (record.directory) return window.RoamMapState.publicEventId(record.eventId) && record.id === "place-catalog-" + record.eventId;
    if (!record.place || record.local || !validPoint(record)) return false;
    const reference = window.RoamEventCatalog.referenceVenue(record.city, record.venue);
    return reference && record.id === "place-catalog-" + reference.id;
  }

  function localPlaces() {
    return list(localKey).filter((record) => record && localId(record.id) && validPoint(record) && typeof record.venue === "string");
  }

  function addLocal(name, point, city) {
    const venue = name.trim().slice(0, 40);
    if (!venue || !validPoint(point)) return null;
    const id = "place-local-" + crypto.randomUUID().replaceAll("-", "");
    const record = { id, title: venue, venue, city: city === "all" ? "" : city, place: true, local: true, lng: point.lng, lat: point.lat };
    A.save(localKey, [record, ...localPlaces()].slice(0, 100));
    return localPlaces().some((item) => item.id === id) ? record : null;
  }

  function removeLocal(id) {
    A.save(localKey, localPlaces().filter((item) => item.id !== id));
    return !localPlaces().some((item) => item.id === id);
  }

  function findPin(id) {
    if (!pinId(id)) return null;
    return (localId(id) ? localPlaces() : list("map-places")).find((item) =>
      item?.id === id && (directoryId(id) ? publicVenue(item) : validPoint(item))) || null;
  }

  function rememberPlace(record) {
    if (!record.place || record.local || (!validPoint(record) && !publicVenue(record))) return;
    A.save("map-places", [record, ...list("map-places").filter((item) => item?.id !== record.id)].slice(0, 100));
  }

  function rememberEvent(record) {
    if (!record.live) return;
    A.save(eventKey, [record, ...list(eventKey).filter((item) => item?.id !== record.id)].slice(0, 100));
  }

  function eventRecords() {
    const catalog = window.RoamEventCatalog;
    return catalog.restore(catalog.restore(A.D.events, list(eventKey)), list("map-event-records"));
  }

  window.RoamMapSavedPlaces = { localPlaces, addLocal, removeLocal, pinId, findPin, rememberPlace, rememberEvent, eventRecords };
})();
