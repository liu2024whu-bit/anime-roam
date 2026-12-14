/* Export the visible public activity records with their original coordinate system made explicit. */
(() => {
  "use strict";
  const namespace = "urn:roam:public-activities";
  const geography = "http://www.opengis.net/gml/3.2";

  function activityXML(events, mapped) {
    const xml = document.implementation.createDocument(namespace, "activities");
    const root = xml.documentElement;
    root.setAttribute("count", String(events.length));
    function field(parent, name, value) {
      if (!value) return;
      const node = xml.createElementNS(namespace, name);
      node.textContent = value;
      parent.append(node);
    }
    for (const event of events) {
      const item = xml.createElementNS(namespace, "activity");
      item.setAttribute("id", event.id);
      for (const name of ["title", "city", "venue", "type", "start", "end"]) field(item, name, event[name]);
      field(item, "status", window.RoamCalendarModel.eventChange(event) || window.Roam.status(event));
      const source = window.Roam.safeURL(event.source);
      if (source.startsWith("http")) field(item, "source", source);
      const scheduleSource = window.Roam.safeURL(event.venueSchedule?.source);
      if (scheduleSource.startsWith("http") && scheduleSource !== source) field(item, "scheduleSource", scheduleSource);
      const locationSource = window.Roam.safeURL(event.locationSource);
      if (locationSource.startsWith("https://") && locationSource !== source) field(item, "locationSource", locationSource);
      for (const session of window.RoamCalendarModel.sessionTimes(event))
        field(item, "session", session.replace(" ", "T") + "+08:00");
      const coordinate = mapped.get(event.id);
      if (coordinate) {
        const point = xml.createElementNS(geography, "gml:Point");
        const position = xml.createElementNS(geography, "gml:pos");
        point.setAttribute("srsName", "urn:roam:crs:BD-09");
        point.setAttribute("srsDimension", "2");
        position.textContent = coordinate.lng.toFixed(6) + " " + coordinate.lat.toFixed(6);
        point.append(position);
        item.append(point);
      }
      root.append(item);
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(xml);
  }

  function saveXML(events, mapped) {
    if (!events.length) return false;
    return window.RoamFiles.save(new Blob([activityXML(events, mapped)], { type: "application/xml;charset=utf-8" }),
      "次元漫游-活动明细.xml");
  }
  function saveSVG(chart) {
    if (!chart) return false;
    return window.RoamFiles.save(new Blob([chart.svg()], { type: "image/svg+xml;charset=utf-8" }),
      "次元漫游-统计图.svg");
  }

  window.RoamMobilityExport = { saveXML, saveSVG };
})();
