/* A local library of public portraits indexed with the browser's frozen image features. */
(() => {
  "use strict";
  const base = new URL("./data/", document.currentScript.src);
  const id = (value) => Number.isSafeInteger(value) && value > 0 && value < 1e9;
  const label = (value) => typeof value === "string" && value.trim() && value.length <= 100;
  const endpoint = new URL("/api/character-similarity", base);
  const local = endpoint.protocol === "http:" && ["127.0.0.1", "localhost"].includes(endpoint.hostname);
  let pending, capability, probeAfter = 0;

  function decode(data) {
    const { version, profile, dimensions, works, roles, vectors, portraits } = data;
    if (version !== 1 || typeof profile !== "string" ||
        !Number.isInteger(dimensions) || dimensions < 32 || dimensions > 4096 ||
        !Array.isArray(works) || !works.length || works.length > 500 ||
        !Array.isArray(roles) || !roles.length || roles.length > 2000 ||
        typeof vectors !== "string" || vectors.length !== 4 * Math.ceil(dimensions * roles.length / 3))
      throw new Error("Invalid role reference index");
    const titles = new Map(works.map((work) => {
      if (!id(work?.id) || !label(work.title)) throw new Error("Invalid reference title");
      return [work.id, work.title];
    }));
    const known = new Set();
    for (const role of roles) {
      if (!id(role?.id) || known.has(role.id) || !titles.has(role.work) || !label(role.name))
        throw new Error("Invalid reference role");
      known.add(role.id);
    }
    const bytes = Int8Array.from(atob(vectors), (character) => character.charCodeAt(0));
    if (bytes.length !== dimensions * roles.length) throw new Error("Invalid reference vectors");
    const entries = roles.map((role, row) => {
      const vector = bytes.subarray(row * dimensions, (row + 1) * dimensions);
      let energy = 0;
      for (const value of vector) energy += value * value;
      return {
        id: role.id, work: role.work, name: role.name, title: titles.get(role.work),
        original: label(role.original) ? role.original : "", row, vector, length: Math.sqrt(energy),
      };
    });
    const sprite = portraits && /^reference-portraits-[0-9a-f]{12}\.webp$/.test(portraits.file) &&
      Number.isInteger(portraits.columns) && portraits.columns > 0 && portraits.columns <= 16 &&
      portraits.rows === Math.ceil(roles.length / portraits.columns)
      ? { ...portraits, url: new URL(portraits.file, base).href } : null;
    return { entries, titles, profile, dimensions, sprite };
  }

  function load() {
    if (!pending) pending = fetch(new URL("references.json", base), { cache: "no-cache", signal: AbortSignal.timeout(10000) })
      .then((response) => {
        if (!response.ok) throw new Error("Reference library unavailable");
        return response.json();
      })
      .then(decode)
      .catch((error) => { pending = null; throw error; });
    return pending;
  }

  function match(index, features, profile, scope = 0, limit = 5) {
    if (profile !== index.profile || !features || features.length !== index.dimensions) return [];
    let energy = 0;
    for (const value of features) energy += value * value;
    const length = Math.sqrt(energy);
    if (!Number.isFinite(length) || length === 0) return [];
    const found = [];
    for (const entry of index.entries) {
      if (!entry.length || scope && scope !== entry.work) continue;
      let dot = 0;
      for (let slot = 0; slot < features.length; slot++) dot += features[slot] * entry.vector[slot];
      found.push({ entry, similarity: dot / (length * entry.length) });
    }
    return found.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
  }

  function source(role) { return "https://bgm.tv/character/" + role.id; }

  async function compare(frame, signal) {
    if (!local || signal.aborted) return null;
    if (!capability || Date.now() >= probeAfter) {
      probeAfter = Infinity;
      capability = fetch(endpoint, { signal: AbortSignal.timeout(2400), cache: "no-store" })
        .then((response) => response.ok ? response.json() : null)
        .then((data) => data?.available === true).catch(() => false)
        .then((available) => {
          if (!available) probeAfter = Date.now() + 15_000;
          return available;
        });
    }
    if (!await capability || signal.aborted) return null;
    try {
      const response = await fetch(endpoint, {
        method: "POST", body: frame, headers: { "Content-Type": "application/octet-stream" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
      });
      if (!response.ok) return null;
      const { distances } = await response.json();
      if (!Array.isArray(distances) || !distances.length || distances.length > 2000 ||
          distances.some((pair) => !Array.isArray(pair) || pair.length !== 2 || !id(pair[0]) ||
            !Number.isFinite(pair[1]) || pair[1] < 0 || pair[1] > 1)) return null;
      const scores = new Map(distances);
      return scores.size === distances.length ? scores : null;
    } catch { return null; }
  }

  function candidates(index, features, profile, work, distances) {
    const visual = match(index, features, profile, work, index.entries.length);
    const [first, second] = visual;
    // A near-duplicate should survive compression and thumbnail resizing.
    if (first?.similarity >= .93 && first.similarity - (second?.similarity || 0) >= .13)
      return [first.entry];
    if (distances && distances.size === index.entries.length && index.entries.every((entry) => distances.has(entry.id))) {
      // A strong thumbnail match can corroborate the anime model's wider band.
      if (first?.similarity >= .80 && first.similarity - (second?.similarity || 0) >= .16 &&
          distances.get(first.entry.id) <= .26) return [first.entry];
      const ranked = visual.map((row) => ({ ...row, distance: distances.get(row.entry.id) }))
        .sort((a, b) => a.distance - b.distance);
      const [nearest] = ranked;
      // Close distances alone also occur on landscapes and graphic patterns.
      const distinct = nearest?.distance <= (work ? .18 : .15) && nearest.similarity >= .32 &&
        ![...distances].some(([id, distance]) => id !== nearest.entry.id && distance - nearest.distance < .035);
      return ranked.filter((row) => (row === nearest && distinct) ||
        (row.distance <= (work ? .20 : .178) && row.similarity >= (work ? .43 : .47)))
        .slice(0, 4).map(({ entry }) => entry);
    }
    return visual.slice(0, 4).filter((row) => row.similarity >= (work ? .62 : .70)).map(({ entry }) => entry);
  }

  window.RoamCharacterReference = { load, match, compare, candidates, source };
})();
