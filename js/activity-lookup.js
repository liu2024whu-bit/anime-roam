/* Explicit public activity searches are shared by the map, statistics and calendar. */
(() => {
  "use strict";
  let recent;

  function update(previous, reply) {
    const ready = status => status === "ok" || status === "cached";
    function merge(field, key, complete, refreshed = () => false) {
      const current = Array.isArray(reply[field]) ? reply[field] : [];
      if (complete || !previous?.[field]?.length) return current;
      return [...new Map([...previous[field].filter(item => !refreshed(item)), ...current]
        .map(item => [item[key], item])).values()];
    }
    return {
      ...reply,
      items: merge("items", "id", ready(reply.sources?.tickets)),
      schedules: merge("schedules", "id", ready(reply.sources?.venues),
        item => ready(reply.venueSources?.[item.sourceId])),
      notices: merge("notices", "url", reply.sources?.notices === "ok"),
    };
  }

  async function read(value, cancelled) {
    const term = window.RoamMapState.publicQuery(value);
    if (term.length < 2 || term.length > 48) throw Error("请输入公开作品、活动或场馆名");
    const query = new URLSearchParams({ q: term });
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(14000)]);
    const request = await fetch("/api/activity-search?" + query, { signal, cache: "no-store" });
    if (!request.ok) throw Error("活动来源暂不可用");
    const result = await request.json();
    if (!Array.isArray(result?.items) || !Array.isArray(result?.notices)) throw Error("活动查询结果不完整");
    return result;
  }

  function incomplete(response) {
    return Boolean(response?.error || [response?.sources?.tickets, response?.sources?.venues]
      .some(status => status === "busy" || status === "unavailable" || status === "partial") ||
      response?.sources?.notices === "unavailable");
  }

  async function settled({ response, pending }) {
    return pending ? update(response, await pending.catch(() => ({ error: true }))) : response;
  }

  function preserve(term, response) {
    if (response.items.length || response.schedules.length) recent = { term, response };
    else if (recent?.term === term && !incomplete(response)) recent = null;
  }

  function handoff(term) {
    return term && recent?.term === term ? recent : null;
  }

  window.RoamActivityLookup = { read, update, incomplete, settled, preserve, handoff };
})();
