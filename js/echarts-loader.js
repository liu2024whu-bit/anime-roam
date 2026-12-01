/* Both the announcement charts and the animation ranking use this local build. */
(() => {
  "use strict";
  const url = new URL("../assets/vendor/echarts-6.1.0.simple.min.js", document.currentScript.src);
  let loading;

  function load() {
    if (window.echarts) return Promise.resolve(window.echarts);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = url.href;
        script.onload = () => window.echarts ? resolve(window.echarts) : reject(new Error("ECharts unavailable"));
        script.onerror = () => { script.remove(); reject(new Error("ECharts unavailable")); };
        document.head.append(script);
      }).catch((error) => { loading = null; throw error; });
    }
    return loading;
  }
  window.RoamECharts = { load };
})();
