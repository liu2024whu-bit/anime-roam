/* 已核实的版本说明；不覆盖公开资料中的集数、体裁或评分。 */
(() => {
  "use strict";
  const editions = {
    45089: {
      label: "动画短片",
      note: "水墨动画短片。来源中的“剧场版”是平台分类。",
      sources: ["https://www.bilibili.com/bangumi/media/md28235435"],
    },
    13603: {
      label: "网络连载",
      note: "2011年开始的网络版。原资料对应早期28话条目，系列另有后续更新，不代表当前全集总数。",
      sources: ["https://luoxiaohei-movie.com/tv/"],
    },
    244008: {
      label: "10集＋4番外",
      note: "本资料条目收录10集正篇和4集番外。",
      sources: ["https://bgm.tv/subject/244008/ep"],
    },
    1424: {
      label: "12集＋2番外",
      note: "2009年第一季：12集正篇，另含《冬日！》与《Live House！》两集番外。",
      sources: [
        "https://www.tbs.co.jp/anime/k-on/k-on_tv/story/story00.html",
        "https://www.tbs.co.jp/tbs-ch/item/a0198/",
      ],
    },
  };

  function edition(item) {
    return Object.hasOwn(editions, item.id) ? editions[item.id] : null;
  }

  function label(item) {
    const known = edition(item);
    if (known) return known.label;
    if (["剧场版", "电影"].includes(item.format)) return "电影";
    if (["短片", "动画短片"].includes(item.format)) return "动画短片";
    return item.episodes ? `${item.episodes}集` : "";
  }

  window.RoamCatalogLabels = { edition, label };
})();
