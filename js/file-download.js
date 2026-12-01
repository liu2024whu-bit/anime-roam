/* Save browser-generated files through an attached link. */
(() => {
  "use strict";

  function safeName(value, fallback = "次元漫游") {
    const name = String(value || "").normalize("NFC")
      .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, "_").replace(/^[.\s]+|[.\s]+$/gu, "").slice(0, 100);
    if (!name) return fallback;
    return /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name) ? "_" + name : name;
  }

  function save(blob, filename) {
    if (!blob?.size) return false;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = safeName(filename);
    link.hidden = true;
    document.body.append(link);
    try { link.click(); }
    finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    return true;
  }

  window.RoamFiles = { save, safeName };
})();
