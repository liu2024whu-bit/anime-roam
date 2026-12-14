/* 作品目录允许单字片名，资讯需要两个字。生成外站链接时只接受片名字符。 */
(() => {
  "use strict";
  const excluded = /收件|收[货貨]|宿舍[号號]|[联聯]系[电電][话話]|[电電][话話][号號][码碼]|[学學][号號]|微信[号號]|[账帳賬][号號]|[邮郵]箱|[门門]牌[号號]|[访訪][问問]令牌|银行卡|令牌|病历|诊断|联系地址|secret|password|api\s*(?:密[钥鑰]|key)/iu;
  const address = /(?:大道|路|街|巷|弄|村)\s*\d+|\d+\s*(?:[栋棟]|幢|[单單]元|[号號]\s*(?:院|[楼樓]|室))/u;
  const localPath = /^\/|\/$|\/.*\/|(?:^|\s)[a-z]:\s*\/|(?:^|\/)\.\.?(?:\/|$)|(?:^|\/)(?:users|appdata|desktop|documents|downloads|home|mnt)\//iu;
  const linkOrFile = /www\.|\.(?:cn|tv|com|net|org|gov|io|edu)\b|\.(?:png|jpe?g|webp|pdf|docx?|txt|json|zip)(?:\s|$)/iu;

  function catalog(value) {
    if (typeof value !== "string") return false;
    const term = value.normalize("NFKC").trim();
    if (!term || term.length > 60 || /[\p{Cf}\\<>{}=;|$\x60]|\d{5,}/u.test(term)) return false;
    return !window.RoamMapState.containsPrivate(term) && !excluded.test(term) &&
      !address.test(term) && !localPath.test(term) && !linkOrFile.test(term);
  }

  function news(value) {
    return catalog(value) && value.trim().length >= 2 && value.trim().length <= 48 && /\p{L}/u.test(value);
  }

  function title(value) {
    if (!catalog(value)) return "";
    const safe = window.RoamMapState.safeQuery(value);
    const query = safe.normalize("NFKC").replace(/^《(.+)》$/u, "$1").trim().replace(/\s+/gu, " ");
    return query.length <= 48 && /\p{L}/u.test(query) &&
      /^[\p{L}\p{M}\p{N} .。・·'’!?:、()「」『』【】\[\]\/+&~〜☆★×-]+$/u.test(query) ? query : "";
  }

  window.RoamPublicSearch = Object.freeze({ catalog, news, title });
})();
