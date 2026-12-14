/* 游戏共用本机偏好；读取设置只更新界面，不启动任何音频。 */
(() => {
  const A = window.Roam,
    soundKey = "game-sound-enabled",
    shakeKey = "game-shake-enabled";
  function readBoolean(key, fallback) {
    const value = A.read(key, null);
    return typeof value === "boolean" ? value : fallback;
  }
  const shakeEnabled = () => readBoolean(shakeKey, !A.motion.matches);
  function bind(button, key, label, onChange, preview) {
    const current = key === shakeKey ? shakeEnabled : () => readBoolean(key, false);
    let enabled = current();
    function render() {
      button.textContent = label + (enabled ? "开" : "关");
      button.setAttribute("aria-pressed", String(enabled));
      onChange(enabled);
    }
    function toggle() {
      enabled = !enabled;
      A.save(key, enabled);
      render();
      if (enabled) preview?.();
    }
    function sync() {
      const next = current();
      if (next === enabled) return;
      enabled = next;
      render();
    }
    function storageChanged(event) {
      if (event.key === null || event.key === "roam." + key) sync();
    }
    render();
    button.addEventListener("click", toggle);
    window.addEventListener("storage", storageChanged);
    if (key === shakeKey) A.motion.addEventListener("change", sync);
    return () => {
      button.removeEventListener("click", toggle);
      window.removeEventListener("storage", storageChanged);
      if (key === shakeKey) A.motion.removeEventListener("change", sync);
    };
  }
  window.RoamGameSettings = {
    shakeEnabled,
    bindSound: (button, onChange, preview) =>
      bind(button, soundKey, "声音", onChange, preview),
    bindShake: (button, onChange) =>
      bind(button, shakeKey, "屏幕震动：", onChange),
  };
})();
