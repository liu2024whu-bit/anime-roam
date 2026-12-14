import model from "./map-activity-weights.js";

const formats = {
  art: {
    name: "原画与漫画展",
    types: ["漫画展"],
    evidence: /原画|原畫|手稿|分镜|分鏡|设定稿|設定稿|漫画(?:史|百年)|漫畫(?:史|百年)|作画过程|制作展|美术设定|美術設定/u,
  },
  cosplay: {
    name: "角色扮演活动",
    evidence: /\b(?:coser|cosplay)\b|cos\s*(?:嘉年华|摄影|自由行|约拍|竞演)|角色扮演|妆造|妝造|场照|場照|约拍|約拍/u,
  },
  dining: {
    name: "主题餐饮",
    evidence: /咖啡|café|cafe|主题餐厅|主題餐廳|主题餐饮|主題餐飲|(?:角色|联名|聯名|联动|聯動).{0,10}(?:茶饮|茶飲|奶茶|甜品|特调|特調|冰淇淋|套餐)/u,
  },
  doujin: {
    name: "同人创作活动",
    types: ["同人展"],
    evidence: /同人(?:志|誌|本|刊|展|摊|攤|市集|创作|創作|交流)|作者摊|作者攤|独立(?:创作|出版|刊物)|獨立(?:創作|出版|刊物)|画师摊|畫師攤|签绘|簽繪|原创摊|原創攤|自制本|自製本/u,
  },
  merch: {
    name: "周边与主题店",
    types: ["联名主题店", "主题快闪", "新品首发", "动漫联名", "门店开售"],
    evidence: /限定(?:周边|周邊|商品)|(?:周边|周邊|商品)(?:首发|首發|发售|發售)|徽章|立牌|谷子店|主题商店|主題商店|手办|手辦|新品首发|新品首發/u,
  },
  music: {
    name: "音乐与配乐现场",
    types: ["音乐会", "演奏会", "演唱会", "交响音乐会"],
    evidence: /音乐会|音樂會|交响|交響|演唱会|演唱會|乐团|樂團|演奏会|演奏會|\bost\b|管弦乐|管弦樂/u,
  },
  screen: {
    name: "动画放映",
    types: ["首映活动", "展映", "观影会", "放映"],
    evidence: /观影|觀影|展映|首映|重映|公映|放映|排片|电影节|電影節/u,
  },
  stage: {
    name: "舞台与戏剧",
    types: ["音乐剧", "舞台剧", "话剧"],
    evidence: /舞台剧|舞臺劇|话剧|話劇|音乐剧|音樂劇|戏剧|戲劇|剧团|劇團|剧目|劇目/u,
  },
};

function grams(text, widths) {
  const terms = new Set();
  const words = text.normalize("NFKC").toLowerCase().match(/[a-z]+|[\u3400-\u4dbf\u4e00-\u9fff]+/gu) || [];
  for (const word of words) {
    if (/^[a-z]/.test(word)) terms.add(word);
    else for (const width of widths) {
      for (let i = 0; i + width <= word.length; i++) terms.add(word.slice(i, i + width));
    }
  }
  return terms;
}

export function recognize(text) {
  const features = [...grams(text, [1, 2, 3])].flatMap(gram => Object.hasOwn(model.terms, gram) ? [model.terms[gram]] : []);
  if (features.length < 2) return null;
  const scale = Math.sqrt(features.reduce((sum, feature) => sum + feature[0] ** 2, 0));
  const logits = model.bias.map((bias, index) =>
    features.reduce((score, feature) => score + feature[0] / scale * feature[index + 1], bias));
  const order = logits.map((_, i) => i).sort((a, b) => logits[b] - logits[a]);
  const best = order[0], format = model.labels[best];
  const probability = 1 / logits.reduce((sum, logit) => sum + Math.exp(logit - logits[best]), 0);
  if (!Object.hasOwn(formats, format) || probability < .54 || logits[best] - logits[order[1]] < 1) return null;
  return { format, title: formats[format].name };
}

const literal = (text) => String(text || "").normalize("NFKC").toLowerCase();

export function match(event, intent, terms) {
  const format = formats[intent.format];
  const title = literal(event.title);
  const description = literal(event.description || event.excerpt);
  const exactType = format.types?.includes(event.type) ?? false;
  const titleEvidence = format.evidence.test(title), bodyEvidence = format.evidence.test(description);
  if (!exactType && !titleEvidence && !bodyEvidence) return 0;
  const termOverlap = [...searchTerms(title)].filter(term => terms.has(term)).length;
  return Number(exactType) + 4 * Number(titleEvidence) + 2 * Number(bodyEvidence) + Math.min(termOverlap, 6) / 10;
}

export const searchTerms = (text) => grams(text, [2, 3]);
