/* A local library of public portraits indexed with the browser's frozen image features. */
(() => {
  "use strict";
  const base = new URL("./data/", document.currentScript.src);
  const id = (value) => Number.isSafeInteger(value) && value > 0 && value < 1e9;
  const label = (value) => typeof value === "string" && value.trim() && value.length <= 100;
  const endpoint = new URL("/api/character-similarity", base);
  const local = endpoint.protocol === "http:" && ["127.0.0.1", "localhost"].includes(endpoint.hostname);
  const hosted = endpoint.protocol === "https:" && endpoint.origin === window.location?.origin;
  const request = { mode: "same-origin", redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };
  let pending, capability, probeAfter = 0;

  async function cloudAvailable() {
    if (!hosted) return false;
    try {
      const url = new URL("/api/online-services", endpoint);
      const response = await fetch(url, { ...request, signal: AbortSignal.timeout(10000) });
      return response.ok && (await response.json())?.recognitionAvailable === true;
    } catch { return false; }
  }

  function vectorAt(bytes, dimensions, row) {
    const vector = bytes.subarray(row * dimensions, (row + 1) * dimensions);
    let energy = 0;
    for (const value of vector) energy += value * value;
    return { vector, length: Math.sqrt(energy) };
  }

  function decodeGameVariants(data, entries, profile, dimensions) {
    const ids = data?.ids;
    if (data?.profile !== profile || data.dimensions !== dimensions ||
        !Array.isArray(ids) || !ids.length || ids.length > 64 ||
        typeof data.vectors !== "string" || data.vectors.length !== 4 * Math.ceil(ids.length * dimensions / 3))
      return [];
    const roles = new Map(entries.map(entry => [entry.id, entry]));
    if (ids.some(id => !roles.has(id))) return [];
    try {
      const bytes = Int8Array.from(atob(data.vectors), character => character.charCodeAt(0));
      if (bytes.length !== ids.length * dimensions) return [];
      return ids.map((id, row) => ({ ...roles.get(id), ...vectorAt(bytes, dimensions, row) }));
    } catch { return []; }
  }

  function decodePortraits(value, count) {
    const sheets = Array.isArray(value) ? value : [{ ...value, count }];
    const portraits = [];
    for (const sheet of sheets) {
      const { file, columns, rows, count: length } = sheet || {};
      if (!/^reference-portraits-[0-9a-f]{12}\.webp$/.test(file) ||
          !Number.isInteger(columns) || columns < 1 || columns > 16 ||
          !Number.isInteger(length) || length < 1 || length > count - portraits.length ||
          rows !== Math.ceil(length / columns)) return [];
      const sprite = { file, columns, rows, url: new URL(file, base).href };
      for (let row = 0; row < length; row++) portraits.push({ sprite, row });
    }
    return portraits.length === count ? portraits : [];
  }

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
    const tiles = decodePortraits(portraits, roles.length);
    const entries = roles.map((role, row) => ({
      id: role.id, work: role.work, name: role.name, title: titles.get(role.work),
      original: label(role.original) ? role.original : "", portrait: tiles[row], ...vectorAt(bytes, dimensions, row),
    }));
    const gameVariants = decodeGameVariants(data.gameVariants, entries, profile, dimensions);
    return { entries, titles, profile, dimensions, gameVariants };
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

  function gameMatch(index, features, profile, work) {
    const samples = index.gameVariants;
    if (!samples?.length) return null;
    const ranking = match({ ...index, entries: samples }, features, profile, 0, samples.length);
    const first = ranking[0];
    if (!first || first.similarity < .80 || work && first.entry.work !== work) return null;
    const other = ranking.find(({ entry }) => entry.id !== first.entry.id);
    return other && first.similarity - other.similarity >= .06 ? first.entry : null;
  }

  async function compare(frame, signal, retry = false, { submitted = false, consent = false } = {}) {
    if (signal.aborted) return null;
    if (!local && !(hosted && consent && frame?.byteLength === 320 * 320 * 4)) return null;
    if (retry || !capability || Date.now() >= probeAfter) {
      probeAfter = Infinity;
      const probe = fetch(endpoint, { ...request, signal: AbortSignal.timeout(10000) })
        .then((response) => response.ok ? response.json() : null)
        .then((data) => data?.available === true).catch(() => false);
      capability = probe;
      probe.then((available) => {
        if (!available && capability === probe) probeAfter = Date.now() + 15_000;
      });
    }
    if (!await capability || signal.aborted) return null;
    try {
      const destination = submitted ? new URL("?crop=selected", endpoint) : endpoint;
      const response = await fetch(destination, {
        ...request, method: "POST", body: frame, headers: { "Content-Type": "application/octet-stream" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(28000)]),
      });
      if (!response.ok) return null;
      const { distances, trainedRole, cropCandidate, trainedCoverage } = await response.json();
      if (!Array.isArray(distances) || !distances.length || distances.length > 2000 ||
          distances.some((pair) => !Array.isArray(pair) || pair.length !== 2 || !id(pair[0]) ||
            !Number.isFinite(pair[1]) || pair[1] < 0 || pair[1] > 1)) return null;
      const scores = new Map(distances);
      if (scores.size !== distances.length) return null;
      const validRole = role => typeof role === "string" && /^[a-z0-9-]{1,40}$/.test(role);
      const { roleCount, cropCount } = trainedCoverage || {};
      const validCoverage = Number.isInteger(roleCount) && roleCount >= 2 && roleCount <= 60 &&
        Number.isInteger(cropCount) && cropCount >= roleCount && cropCount <= 2000;
      return { distances: scores, trainedRole: trainedRole === null || validRole(trainedRole) ? trainedRole : undefined,
        cropCandidate: submitted && trainedRole === null && validRole(cropCandidate) ? cropCandidate : undefined,
        trainedCoverage: validCoverage ? { roleCount, cropCount } : undefined };
    } catch { return null; }
  }

  function candidates(index, ranking, work, distances) {
    const visual = work ? ranking.filter(({ entry }) => entry.work === work) : ranking;
    const [first, second] = visual;
    // A near-duplicate should survive compression and thumbnail resizing.
    if (first?.similarity >= .93 && first.similarity - (second?.similarity || 0) >= .13)
      return { matches: [first.entry], nearDuplicate: true };
    if (distances && distances.size === index.entries.length && index.entries.every((entry) => distances.has(entry.id))) {
      // A strong thumbnail match can corroborate the anime model's wider band.
      if (first?.similarity >= .80 && first.similarity - (second?.similarity || 0) >= .16 &&
          distances.get(first.entry.id) <= .26) return { matches: [first.entry], nearDuplicate: false };
      const ranked = visual.map((row) => ({ ...row, distance: distances.get(row.entry.id) }))
        .sort((a, b) => a.distance - b.distance);
      const [nearest] = ranked;
      // Close distances alone also occur on landscapes and graphic patterns.
      const distinct = nearest?.distance <= (work ? .18 : .15) && nearest.similarity >= .32 &&
        ![...distances].some(([id, distance]) => id !== nearest.entry.id && distance - nearest.distance < .035);
      // Keep visually plausible alternatives close to the best reference for this image.
      const nearby = (nearest?.distance ?? 0) + (work ? .04 : .025);
      const limit = Math.min(nearby, work ? .20 : .178);
      const matches = ranked.filter((row) => (row === nearest && distinct) ||
        (row.distance <= limit && row.similarity >= (work ? .43 : .47)))
        .slice(0, 4).map(({ entry }) => entry);
      return { matches, nearDuplicate: false };
    }
    const matches = visual.slice(0, 4).filter((row) => row.similarity >= (work ? .62 : .70)).map(({ entry }) => entry);
    return { matches, nearDuplicate: false };
  }

  window.RoamCharacterReference = { load, match, gameMatch, compare, candidates, source, localComparison: local,
    cloudComparison: hosted, cloudAvailable };
})();
