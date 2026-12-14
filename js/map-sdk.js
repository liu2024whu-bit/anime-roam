/* The activity map and course itinerary use one Baidu Maps connection. */
(() => {
  "use strict";
  let pending;

  function load() {
    if (window.BMap?.Map) return Promise.resolve();
    if (pending) return pending;
    pending = (async () => {
      const response = await fetch("/api/map-config", { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw new Error("地图服务暂未连接。");
      const config = await response.json();
      if (!config.available) {
        const error = new Error(location.protocol === "https:" ? "配置百度地图后可看点位和路线。" : "百度底图尚未配置。");
        if (location.protocol === "https:") error.code = "map-credentials";
        throw error;
      }
      const proxy = config.proxyPath === "/_BMapService/" ? new URL(config.proxyPath, location.origin).href : "";
      if (proxy) window._BMapSecurityConfig = { ...window._BMapSecurityConfig, serviceHost: proxy };
      else if (window._BMapSecurityConfig) delete window._BMapSecurityConfig.serviceHost;
      const source = new URL("api", proxy || "https://api.map.baidu.com/");
      source.search = new URLSearchParams({ v: "4.0", callback: "__roamMapReady" });
      if (!proxy) source.searchParams.set("ak", config.ak);
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.dataset.roamBaiduSdk = "";
        let done = false;
        const finish = (error) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (error) {
            script.remove();
            reject(error);
          } else resolve();
        };
        const timer = setTimeout(
          () => finish(new Error("连接百度地图超时，请检查网络后重试。")),
          20000,
        );
        window.__roamMapReady = () =>
          finish(window.BMap?.Map ? null : new Error("地图尚未就绪。"));
        script.src = source.href;
        script.onerror = () => finish(new Error("暂时无法连接百度地图。"));
        document.head.append(script);
      });
    })().catch((error) => {
      pending = null;
      throw error;
    });
    return pending;
  }

  window.RoamBaiduMap = { load };
})();
