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
  function bind(button, key, fallback, label, onChange, preview) {
    let enabled = readBoolean(key, fallback);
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
    render();
    button.addEventListener("click", toggle);
    return () => button.removeEventListener("click", toggle);
  }
  window.RoamGameSettings = {
    shakeEnabled,
    bindSound: (button, onChange, preview) =>
      bind(button, soundKey, false, "声音", onChange, preview),
    bindShake: (button, onChange) =>
      bind(button, shakeKey, !A.motion.matches, "屏幕震动：", onChange),
  };
})();
