/* Route and game assets share requests while retaining their source order. */
(() => {
  "use strict";
  const scripts = new Map(), styles = new Map(), routes = new Map();
  const absolute = (source) => new URL(source, document.baseURI).href;

  function load(cache, url, node, attach) {
    if (cache.has(url)) return cache.get(url);
    const task = new Promise((resolve, reject) => {
      node.onload = resolve;
      node.onerror = () => {
        cache.delete(url);
        node.remove();
        reject(new Error("页面文件暂时无法打开"));
      };
    });
    cache.set(url, task);
    attach(node);
    return task;
  }

  function script(source) {
    const url = absolute(source);
    if (scripts.has(url)) return scripts.get(url);
    const node = document.createElement("script");
    node.src = url;
    return load(scripts, url, node, (asset) => document.head.append(asset));
  }

  function stylesheet(template, link = template?.content.querySelector("link[href]")) {
    if (!link) return Promise.reject(new Error("页面样式尚未准备好"));
    const url = absolute(link.getAttribute("href"));
    if (styles.has(url)) return styles.get(url);
    const node = link.cloneNode(true);
    node.href = url;
    return load(styles, url, node, (asset) => template.before(asset));
  }

  async function orderedScripts(paths, onLoaded) {
    const sources = paths.map(absolute);
    const preload = sources.filter((url) => !scripts.has(url)).map((url) => {
      const link = document.createElement("link");
      link.rel = "preload";
      link.as = "script";
      link.href = url;
      return link;
    });
    document.head.append(...preload);
    try {
      for (const url of sources) {
        await script(url);
        onLoaded?.();
      }
    } finally {
      preload.forEach((link) => link.remove());
    }
  }

  function route(name) {
    if (routes.has(name)) return routes.get(name).task;
    const source = document.querySelector(`template[data-route-scripts="${name}"]`);
    const sources = [...source.content.querySelectorAll("script[src]")].map((node) => node.getAttribute("src"));
    const css = [...document.querySelectorAll(`template[data-route-styles="${name}"]`)].flatMap((template) =>
      [...template.content.querySelectorAll("link[href]")].map((link) => stylesheet(template, link)));
    const entry = { ready: false };
    entry.task = Promise.all([orderedScripts(sources), ...css]).then(() => {
      entry.ready = true;
    }).catch((error) => {
      routes.delete(name);
      throw error;
    });
    routes.set(name, entry);
    return entry.task;
  }

  window.RoamAssets = { script, orderedScripts, stylesheet, route, routeReady: (name) => routes.get(name)?.ready === true };
})();
