/* 播出页按版本编号关联。跨季度的合辑单独放在搜索栏，不能代替某一季。 */
(() => {
  "use strict";
  const platforms = {
    b: ["bilibili", "哔哩哔哩", /^\d+$/, "https://www.bilibili.com/bangumi/media/md@/"],
    t: ["tencent", "腾讯视频", /^[a-z0-9]\/[a-zA-Z0-9]+$/, "https://v.qq.com/detail/@.html"],
    i: ["iqiyi", "爱奇艺", /^[av]_[a-zA-Z0-9]+$/, "https://www.iqiyi.com/@.html"],
    y: ["youku", "优酷", /^[a-zA-Z0-9]+$/, "https://list.youku.com/show/id_z@.html"],
    m: ["mgtv", "芒果TV", /^\d+$/, "https://www.mgtv.com/h/@.html"],
    a: ["acfun", "AcFun", /^\d+$/, "https://www.acfun.cn/bangumi/aa@"],
  };
  const episodes = new Map([
    [513977, "video/BV1Xs4meLEWL"], [13603, "bangumi/play/ss1733"], [159725, "bangumi/play/ep287966"],
    [442114, "bangumi/media/md25417049/"], [320224, "bangumi/media/md28230742/"],
    [341311, "bangumi/media/md28235360/"], [245665, "bangumi/play/ss26801"],
    [305515, "bangumi/play/ss33323"], [358660, "bangumi/play/ep706666"],
    [400602, "bangumi/media/md21087073/"], [45089, "bangumi/media/md28235435/"],
    [336268, "bangumi/media/md21123554/"], [403430, "bangumi/media/md28412536/"],
    [443039, "video/BV1aX4y147FY"], [593863, "video/BV1Ssau6fEff/"],
    [456165, "bangumi/play/ss48143"], [223147, "bangumi/media/md28223043/"], [183957, "bangumi/media/md28227527/"],
  ]);
  const domestic = new Map([
    [244008, { i: "a_19rrgy3qtx" }], [199425, { t: "m/m441e3rjq9kwpsc" }],
    [286339, { t: "g/gehpfier9upkqz5" }], [328514, { t: "m/mzc00200i4w61eb" }],
  ]);
  const series = new Map([
    ["斗破苍穹", "mzc0020027yzd9e"], ["斗罗大陆", "m441e3rjq9kwpsc"], ["斗罗大陆Ⅱ绝世唐门", "mzc00200xf3rir6"],
    ["仙逆", "mzc00200aaogpgh"], ["全职高手", "mzc00200p49magn"], ["吞噬星空", "324olz7ilvo2j5f"],
    ["遮天", "mzc00200n53vkqc"], ["诛仙", "mzc00200w9z1axf"], ["一念永恒", "mzc00200y0aavbe"],
    ["完美世界", "mcv8hkc8zk8lnov"], ["诡秘之主", "mzc00200x6fq63h"], ["魔道祖师", "k4mutekomtrdbux"],
    ["大王饶命", "mzc002001zvj4ts"], ["逆天至尊", "mzc00200azkttu2"], ["炼气十万年", "mzc002006n62s11"],
    ["枕刀歌", "mzc00200i4w61eb"], ["眷思量", "gehpfier9upkqz5"],
  ]);
  const overseas = new Map([
    [3425, "GY9PJ5KWR/naruto"], [2782, "GYQ4MW246/naruto-shippuden"],
  ]);
  const searches = {
    b: "https://search.bilibili.com/all?keyword=", t: "https://v.qq.com/x/search/?q=",
    i: "https://so.iqiyi.com/so/q_", y: "https://so.youku.com/search_video/q_",
  };
  let editions = {}, version, loading, titles;
  function ready() {
    if (!loading) loading = fetch("data/platform-index.json", { signal: AbortSignal.timeout(2200) })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!data?.editions || Array.isArray(data.editions) || typeof data.editions !== "object") throw new Error();
        editions = data.editions;
        version = data.version;
      }).catch(() => { loading = null; });
    return loading;
  }
  function direct(value) {
    if (!/^[1-9]\d{0,8}$/.test(String(value))) return [];
    const id = Number(value), entry = { ...editions[id], ...domestic.get(id) };
    const links = [];
    for (const [code, [platform, name, pattern, template]] of Object.entries(platforms)) {
      if (code === "b" && episodes.has(id)) {
        links.push({ platform, name, url: "https://www.bilibili.com/" + episodes.get(id) });
      } else if (typeof entry[code] === "string" && pattern.test(entry[code])) {
        links.push({ platform, name, url: template.replace("@", entry[code]) });
      }
    }
    return links;
  }
  const seriesName = value => value.normalize("NFKC").replace(/[《》\s]/gu, "").replace(/II/giu, "2");
  function collection(value) {
    if (typeof value !== "string") return null;
    const text = seriesName(value);
    for (const [title, id] of series) {
      const name = seriesName(title);
      if (text === name || (text.startsWith(name) && /^(年番\d*|第[一二三四五六七八九十\d]+季)$/.test(text.slice(name.length))))
        return { platform: "tencent", name: "腾讯视频", title, url: "https://v.qq.com/x/cover/" + id + ".html" };
    }
    return null;
  }
  // 按需加入站内检索，只有版本号一致时才能将片名关联到对应播出页。
  async function titleIndex(request, signal) {
    if (titles) return titles;
    const [, data] = await Promise.all([
      ready(), request("data/platform-titles.json", AbortSignal.any([signal, AbortSignal.timeout(3000)])),
    ]);
    if (!version || data?.version !== version || !data.titles) return [];
    titles = Object.entries(data.titles).flatMap(([id, row]) => {
      if (!/^[1-9]\d{0,8}$/.test(id) || !editions[id] || !Array.isArray(row) ||
          row.length < 2 || row.some(part => typeof part !== "string")) return [];
      const [year, title, ...aliases] = row;
      return [{ id: Number(id), title, year, aliases }];
    });
    return titles;
  }
  function lookup(value) {
    const query = globalThis.RoamPublicSearch.title(value);
    if (!query) return [];
    return Object.entries(searches).map(([code, base]) => ({
      platform: platforms[code][0], name: platforms[code][1], url: base + encodeURIComponent(query),
    }));
  }
  function international(id) {
    const slug = overseas.get(Number(id));
    return slug ? { name: "Crunchyroll", url: "https://www.crunchyroll.com/series/" + slug } : null;
  }
  globalThis.RoamPlatforms = { ready, direct, lookup, collection, international, titleIndex };
})();
