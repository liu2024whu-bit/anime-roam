/* Parse map requests locally and extract public place queries. */
(() => {
  "use strict";
  const maxTargets = 12;
  const nearbyRadius = 3000;
  const { containsPrivate, publicQuery } = window.RoamMapState;
  const dateTokens = /\d{4}[-\/]\d{1,2}[-\/]\d{1,2}|(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]|(?:(?:下个|这个|本|这|下)\s*)?(?:周|星期|礼拜)[一二三四五六日天末]|大后天|后天|明天|今天|今日/g;
  const dateRange = new RegExp("("+dateTokens.source+")\\s*(?:至|到|[~–—-])\\s*("+dateTokens.source+"|\\d{1,2}\\s*[日号])", "g");
  const clockToken = /(?:清晨|早上|上午|中午|下午|傍晚|晚上|凌晨)?\s*(?:\d{1,2}:\d{2}|(?:\d{1,2}|[零〇一二两三四五六七八九十]{1,3})[点时](?:半|一刻|三刻|(?:\d{1,2}|[零〇一二两三四五六七八九十]{1,3})分?)?)/u;
  const nextDayPrefix = "(?:(次日|翌日|第二天|隔天)\\s*)?";
  const dayHours = new RegExp("(" + clockToken.source + ")\\s*(?:至|到|[~–—-])\\s*" +
    nextDayPrefix + "(" + clockToken.source + ")", "gu");
  const repeatDay = /每天|每日|每晚/u;
  const returnVerb = "(?:(?:按|沿)?原路(?:返回|回去|折返)|返回(?:到|至)?|回到|回至|折返(?:到)?|折回(?:到)?|回)";
  const returnReference = "(?:(?:原(?:来|先|本)?|刚才|当天|当日|最初|同一(?:个)?)(?:的)?)?" +
    "(?:起点|原点|原地|出发(?:地点|地|点|处|位置)|来时的地方)";
  const dayBoundary = new RegExp("(?:(" + repeatDay.source + ")\\s*)?" + nextDayPrefix +
    "(" + clockToken.source + ")\\s*(?:钟)?\\s*(?:之前|以前|前)?\\s*(?:要|想|得|需要)?\\s*" +
    "(出发(?!地点|地|点|处|位置)|开始|结束|" + returnVerb + "|到(?=\\s*" + returnReference + "))", "gu");
  const departureBeforePlace = new RegExp("(" + clockToken.source + ")\\s*(?=从\\s*[\\p{L}\\uE000])", "gu");
  const travelTime = /(?:(?:需要|还要|要|大概|大约|预计|约|用|花|得)\s*)*(?:多久|多长时间|多远|多少(?:分钟|公里)|几(?:分钟|个?小时))/u;
  const returnNegation = /不(?:用|必|需要?|要|想|打算)?|无需|没必要|别/u;
  const returnQualifier = "((?:(?:" + repeatDay.source + "|" + returnNegation.source +
    "|然后|随后|接着|之后|以后|最后(?:一天)?|最终|(?:看完|逛完|参观完|散场)(?:后|了)?|结束后|" +
    "晚上|傍晚|夜里|都|还要|要|也|仍|再|就)\\s*)*)";
  const returnDirective = new RegExp(returnQualifier +
    "((?:按|沿)?原路(?:返回|回去|折返)|折返|折回|(?:原路)?(?:来回|往返)(?:\\s*(?:一次|一趟|一下))?|" +
    "(?:" + returnVerb + "|到|至)\\s*" + returnReference + "|返回|回去)" +
    "(?:\\s*(?:(?:后|以后)?再?结束(?:行程)?|就好|就行|即可))?" +
    "(?=\\s*(?:$|[,、;。!?啊呀哈吗么呢吧]|怎么走|如何走|" + travelTime.source + "))", "gu");
  const namedReturn = new RegExp("^" + returnQualifier + "(" + returnVerb + ")\\s*(.+)$", "u");
  const routeQuestion = new RegExp("(?:怎么|怎样|如何)(?:从|走|去|换乘|[坐乘搭](?:地铁|公交))|" +
    travelTime.source + "[啊呀哈吗么呢吧\\s!?。]*$", "u");
  const driveWords = /自驾|驾车|开车|打车|出租车|网约车/g;
  const walkWords = /步行(?!\s*(?:街|道|桥|区|隧道))|徒步(?!\s*(?:道|路线))|走路/g;
  const transitWords = new RegExp("(?:(?:坐|乘|搭)\\s*)?(?:公共交通|公交地铁|公交和地铁|公交出行|地铁出行)|" +
    "(?:坐|乘|搭)\\s*(?:公交|地铁)|(?:地铁|公交)(?=\\s*(?:去|到|换乘|怎么走|怎么去|" + travelTime.source + "))", "g");
  const placeEnd = /(?:馆|院|中心|宫|坛|大学|学院|校区|学部|园|景区|景点|度假区|古镇|古城|广场|商场|商圈|街区|书城|书局|店|餐厅|餐馆|饭店|剧场|影院|影城|酒店|宾馆|大世界|新天地|大桥|机场|码头|外滩|站|地铁口|天安门|长城|城墙|陵|寺|庙|湖|遗址|基地|街|路|展会|漫展|快闪|展览)(?:\s*(?:\d+\s*号馆|站点))?$/u;
  const venueQualifier = /\s*\([^()]{1,24}\)$/u;
  const streetNameTail = /^[东南西北中]?(?:路|街|大道|巷|弄|胡同)/u;
  const performanceEnd = /^.{2,}(?:音乐会|交响乐|演唱会|演奏会|见面会|舞台剧|音乐剧|展映|放映)$/u;
  const branchEnd = /[东西南北新旧主总本分][馆区]$/u;
  const venueName = (name) =>
    name.length >= 2 && (placeEnd.test(name) || placeEnd.test(name.replace(venueQualifier, "").replace(branchEnd, "")));
  const placeMarker = /\uE000(\d+)\uE001/g;
  const leading = /^(?:(?:请你|请|麻烦|帮我|带我|我想|我们|我(?=\s*(?:要|想|打算|准备|计划|希望|先|从|在|去|找))|想要|想|可以|能不能|打算|准备|计划|希望|先|从|在|到达|走到|到|至|往返(?:于)?|来回(?:于)?|往|要|有哪些|查询|搜一下|搜索|寻找|找一下|找|去|逛|看看|看|前往|游览|参观|途经|路过|安排行程|安排路线|规划路线|规划|安排|推荐|全程|一起|住在|入住|住宿在|住|返回|回到|每天|每日)\s*)+/u;
  const trailing = new RegExp("(?:(?:这(?:几个|些)(?:公开)?(?:点位|地点|地方)|几个点位|怎么(?:走|去|坐|乘|搭|换乘)?|怎样(?:走|去)?|如何(?:走|去)?|" +
    travelTime.source + "|在哪里|在哪|的地址|的位置|的路线|出发|帮我安排一下|安排一下|一起走|走走|逛逛|就这些|谢谢|啥的|什么的|之类(?:的)?|吧|呢|吗|啊|呀|哈)\\s*)+$", "u");
  const sequence = /先.+(?:再|然后|随后|接着|最后)|从.+(?:到|至|往|去|出发)|→|->/u;
  const routeCue = /路线|行程|怎么走|依次|途经/u;
  const visitAction = /看看?|逛逛?|参观|参加|拍照|打卡|取票|领票|买票|买周边/gu;
  const connections = /(?:前往|到达|走到|往返(?:于)?|来回(?:于)?|到|至|去|往)(?=\s*[\p{L}\uE000])/gu;
  const roundTripConnector = /^(?:往返|来回)/u;
  const directStart = /(?:^|[\s想先要市])(?:每天|每日)?从\s*[^化]/u;
  const routeDelimiters = /([,、;。！？!?\u2192]|->|(?:然后|随后|接着)(?:再)?|再(?=\s*(?:去|到|找|看|逛|参观|回|返|折返))|并(?:且)?(?=\s*[回返折])|还要|最后(?:一天(?=\s*[回返折]))?|出发(?!地点|地|点|处|位置))/g;

  function normalize(value) {
    return typeof value === "string"
      ? value.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim()
      : "";
  }

  const shortPlace = (name) => /^[\p{Script=Han}]{2,10}$/u.test(name) &&
    !/玩|看看|什么|随便|哪里|其他|别的|找个|地方|点位|同学|朋友|老师|家里|宿舍|^(?:过去|现在|以前|未来|当时|这里|那里)$/.test(name);

  const transitTarget = (name) => !/加油站|收费站|驿站/.test(name) &&
    /(?:地铁|轻轨|公交|火车站|高铁站|车站|机场|航站楼|站(?:\([^)]+\))?$)/.test(name);
  const placeKey = (value) => normalize(value).toLowerCase().replace(/[\p{P}\p{Z}]/gu, "");
  const subwaySuffix = /(?:地铁|轻轨)站$/u;
  const facility = (name) => {
    const label = normalize(name);
    return /(?:停车[场库楼]|售票[处厅点亭]|售票窗口|检票口|出入口|入口|出口|游客(?:服务)?中心|吸烟区|号门|[东南西北正]\d{0,3}门)(?:\s*\([^)]*\))?$/u.test(label) ||
      /(?:(?:会展|博览|展览)中心|博览馆|展览馆)[\s(—-]*(?:[a-z]\d{0,3}(?:号?[馆厅]|区)?|\d{1,3}号?[馆厅])\)?$/iu.test(label);
  };
  const indirectStop = (place, name) => ["transport", "street", "residential"].includes(place?.poiKind) ||
    (facility(place?.venue) && !facility(name));

  function subwayLookupAlias(value) {
    const name = publicQuery(value);
    if (subwaySuffix.test(name)) {
      const station = name.replace(subwaySuffix, "");
      if (station.length < 2) return "";
      return station.endsWith("站") ? station : station + "站";
    }
    if (!name.endsWith("站")) return "";
    const base = name.slice(0, -1);
    // Unqualified rail terminals keep the original query. A civic place name can also name a subway stop.
    return !base.endsWith("站") && venueName(base) &&
      !/火车|高铁|铁路|汽车|客运|公交|地铁|轻轨/u.test(base) ? base + "地铁站" : "";
  }

  function matchesStation(place, name, city, { subwayOnly = false } = {}) {
    const region = placeKey(city).replace(/市$/u, "");
    if (!region || placeKey(place?.providerCity).replace(/市$/u, "") !== region) return false;
    const query = placeKey(name);
    const label = placeKey(place.title || place.venue);
    if (place.stationKind === "subway") {
      const base = (key) => key.replace(/(?:(?:地铁|轻轨)?站)$/u, "");
      const target = base(query);
      return target.length >= 2 && (label === target || base(label) === target);
    }
    return !subwayOnly && place.stationKind === "bus" && !subwaySuffix.test(query) && label === query;
  }

  function matchesPlace(place, name) {
    const query = placeKey(name);
    const label = normalize(place?.title || place?.venue);
    if (!query || !label) return false;
    const title = placeKey(label);
    if (title.includes(query)) return true;
    if (place.poiKind === "transport") {
      const stop = query.replace(/(?:地铁站|地铁口|轻轨站|公交车站|公交站)$/u, "");
      if (stop !== query && stop.length >= 2 && title.includes(stop)) return true;
      const station = title.replace(/(?:地铁站|轻轨站|公交车站|公交站|站)(?:[a-z]\d*口|\d+号口)?$/u, "");
      if (station.length >= 2 && query === station + "站") return true;
    }
    const campus = /^([\p{Script=Han}]{2})(大学|学院)$/u.exec(label.replace(venueQualifier, ""));
    return Boolean(campus && query === campus[1][0] + campus[2][0]);
  }

  function distinctStop(a, b) {
    if (![a?.lng, a?.lat, b.lng, b.lat].every(Number.isFinite)) return false;
    const parallel = Math.cos((a.lat + b.lat) * Math.PI / 360);
    return Math.hypot((a.lng - b.lng) * parallel, a.lat - b.lat) * 111_200 >= 500;
  }

  const addressKey = (value) => value === "详细地址见百度地图" ? "" : placeKey(
    normalize(value).split(" · ")[0].replace(/\s*\((?:近|靠近|邻近|毗邻)[^()]+\)\s*$/u, ""),
  );
  const placeName = (place) => placeKey(place?.title || place?.venue);

  function samePlaceAddress(a, b) {
    const first = addressKey(a?.address), second = addressKey(b?.address);
    if (!first || !second || distinctStop(a, b)) return false;
    const city = (place) => placeKey(place?.city).replace(/市$/u, "");
    if (city(a) && city(b) && city(a) !== city(b)) return false;
    if (first === second) return true;
    const [shorter, longer] = first.length < second.length ? [first, second] : [second, first];
    return /(?:路|街|巷|大道|道)\d+号/u.test(shorter) && longer.endsWith(shorter) &&
      /^(?:[\p{Script=Han}]{1,15}(?:省|自治区|市|自治州|区|县|旗)){1,4}$/u.test(longer.slice(0, -shorter.length));
  }

  function samePublicPlace(a, b) {
    return Boolean(a?.place && b?.place && !a.local && !b.local && a.city && b.city &&
      placeName(a) && placeName(a) === placeName(b) && samePlaceAddress(a, b));
  }

  function orderPlaces(places, name, intent) {
    const exact = placeKey(name);
    const matchesName = (place) => {
      const venue = normalize(place.venue);
      return placeKey(venue) === exact || placeKey(venue.replace(venueQualifier, "")) === exact;
    };
    const transit = transitTarget(name);
    const wantsFacility = facility(name);
    const specific = /(?:小区|社区|路口|交叉口)\s*$/.test(name);
    const quality = (place) => {
      const kind = place.poiKind;
      if (transit) return kind === "transport" ? 0 : 1;
      if (kind === "transport") return 5;
      if (intent !== "route" || specific) return 0;
      if (kind === "residential" || kind === "street") return kind === "residential" ? 4 : 3;
      if (facility(place.venue) !== wantsFacility) return 2;
      return kind === "destination" || matchesName(place) ? 0 : 1;
    };
    const ranked = [...new Map(places.map((place) => [place.id, place])).values()].sort((a, b) =>
      quality(a) - quality(b) ||
      Number(matchesName(b)) - Number(matchesName(a)));
    const unique = [];
    for (const place of ranked) {
      const index = unique.findIndex(candidate => placeName(candidate) === placeName(place) && samePlaceAddress(candidate, place));
      if (index < 0) unique.push(place);
      else if (place.address.length > unique[index].address.length) unique[index] = place;
    }
    return unique;
  }

  function nearbyCenters(places, name) {
    const ranked = orderPlaces(places.filter(place => matchesPlace(place, name)), name, "route");
    const label = normalize(name);
    const branch = venueQualifier.test(label) || branchEnd.test(label) || /(?:校区|学部|分校|分馆|分院)$/.test(label);
    if (!branch) return ranked;
    const key = placeKey(label);
    const exact = ranked.filter(place => placeKey(place.venue || place.title) === key && !indirectStop(place, label));
    return exact.length ? exact : ranked;
  }

  function needsPlaceChoice(record, name, intent, candidates = []) {
    const title = placeName(record), address = addressKey(record?.address);
    const sameName = title && address && candidates.some((candidate) => {
      if (intent === "route" && !transitTarget(name) && !indirectStop(record, name) &&
          candidate.poiKind === "transport") return false;
      return candidate.id !== record.id && addressKey(candidate.address) && placeName(candidate) === title &&
        !samePlaceAddress(record, candidate);
    });
    if (sameName) return true;
    if (intent !== "route" || transitTarget(name) || /(?:小区|社区|路口|交叉口)\s*$/.test(name)) return false;
    if (indirectStop(record, name)) return true;
    // Close aliases can describe the same stop. Campus and district matches farther apart need a choice.
    return matchesPlace(record, name) && candidates.some((candidate) =>
      candidate.id !== record.id && !indirectStop(candidate, name) &&
      matchesPlace(candidate, name) && distinctStop(record, candidate));
  }

  function cityAliases(city, cities, events) {
    const aliases = new Map();
    const names = [city, ...cities, ...events.map((event) => event?.city)]
      .filter((name) => typeof name === "string" && /^[\p{L}]{2,18}$/u.test(name) && name !== "all")
      .sort((a, b) => b.length - a.length);
    for (const name of names) {
      const short = name.replace(/(?:特别行政区|自治州|地区|市|县|州|都|府)$/, "");
      for (const alias of [name, short]) {
        if (alias.length >= 2 && !aliases.has(alias)) aliases.set(alias, name);
      }
    }
    return aliases;
  }

  function activityAliases(event) {
    const title = placeKey(event.title);
    const generic = [event.workTitle, event.venue, event.type].map(placeKey);
    return (Array.isArray(event.keywords) ? event.keywords : []).map(normalize).filter((word) => {
      const key = placeKey(word);
      return key.length >= 4 && title.includes(key) && !generic.includes(key);
    });
  }

  function identifyPlaces(text, events, cities, activityStops = false) {
    const names = new Map();
    for (const event of events) {
      const city = cities.get(event?.city);
      if (!city) continue;
      const candidates = [event.venue, event.title, ...(activityStops ? activityAliases(event) : [])];
      for (const value of candidates) {
        const name = normalize(value);
        if (name.length < 3 || !publicQuery(name)) continue;
        const shortCity = city.replace(/(?:特别行政区|自治州|地区|市|县|州|都|府)$/, "");
        const prefix = [city, shortCity].find((prefix) => name.startsWith(prefix));
        const short = prefix ? name.slice(prefix.length) : "";
        const aliases = short.length >= 4 ? [name, short] : [name];
        for (const alias of aliases) {
          if (!names.has(alias)) names.set(alias, []);
          names.get(alias).push({ city, name });
        }
      }
    }
    const hits = [];
    for (const [alias, options] of [...names].sort(([left], [right]) => right.length - left.length)) {
      for (let at = text.indexOf(alias); at >= 0; at = text.indexOf(alias, at + alias.length)) {
        const end = at + alias.length;
        if (hits.some((hit) => at < hit.end && hit.at < end)) continue;
        hits.push({ at, end, alias, options });
      }
    }
    hits.sort((a, b) => a.at - b.at);
    let cursor = 0, marked = "";
    hits.forEach(({ at, end }, index) => {
      marked += text.slice(cursor, at) + "\uE000" + index + "\uE001";
      cursor = end;
    });
    return { hits, text: marked + text.slice(cursor) };
  }

  function resolveCity(text, hits, aliases, current) {
    const matched = new Set();
    const longestFirst = [...aliases].sort(([left], [right]) => right.length - left.length);
    const clauses = text.replace(dateTokens, " ")
      .split(/[,、;。！？!?→]|->|然后|接着|随后|最后|出发|(?:前往|到达|到|至|去)(?=\s*[\p{L}\uE000])/gu);
    for (const clause of clauses) {
      for (const part of splitConjunctions(clause, (value) => value.trim(), (value) => venueName(value) || /\uE001$/.test(value))) {
        const place = part.trim().replace(/^(?:(?:这个|这|本|下个?|近)(?:周|星期|礼拜)|最近|近期|现在|目前)\s*/, "").replace(leading, "");
        const prefix = longestFirst.find(([name, city]) =>
          place.startsWith(name) && (name === city || !streetNameTail.test(place.slice(name.length))));
        if (prefix) matched.add(prefix[1]);
      }
    }
    for (const { alias, options } of hits) {
      // Masking known names for tokenization also masks an explicitly named city.
      const candidateCities = new Set(options.map((place) => place.city));
      const prefix = longestFirst.find(([name, city]) => alias.startsWith(name) && candidateCities.has(city));
      if (prefix) matched.add(prefix[1]);
    }
    if (matched.size > 1) return null;
    if (matched.size) return matched.values().next().value;
    // A local snapshot is incomplete. A venue recorded elsewhere may also
    // have a namesake in the city the visitor is currently searching.
    if (aliases.has(current)) return aliases.get(current);
    const known = hits.map((hit) => new Set(hit.options.map((place) => place.city)));
    const common = known.length ? [...known[0]].filter((city) => known.every((options) => options.has(city))) : [];
    if (known.length && !common.length) return null;
    return common.length === 1 ? common[0] : "";
  }

  function calendarDate(year, month, day) {
    const value = [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
  }

  function parseDate(token, today) {
    const exact = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/.exec(token);
    if (exact) return calendarDate(...exact.slice(1));
    const base = new Date(today + "T00:00:00Z");
    const chinese = /^(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]$/.exec(token);
    if (chinese) {
      if (chinese[1]) return calendarDate(...chinese.slice(1));
      const year = base.getUTCFullYear();
      for (let advance = 0; advance <= 8; advance++) {
        const date = calendarDate(year + advance, chinese[2], chinese[3]);
        if (date && date >= today) return date;
      }
      return "";
    }
    if (!Number.isFinite(base.getTime())) return "";
    const relative = { 今天: 0, 今日: 0, 明天: 1, 后天: 2, 大后天: 3 };
    const weekday = (base.getUTCDay() + 6) % 7;
    const name = token.at(-1), nextDay = name === "末" ? 5 : "一二三四五六日".indexOf(name === "天" ? "日" : name);
    let offset = relative[token];
    if (offset === undefined) {
      if (token.startsWith("下")) offset = 7 - weekday + nextDay;
      else if (/^[本这]/.test(token)) offset = nextDay - weekday;
      else offset = (7 + nextDay - weekday) % 7;
    }
    base.setUTCDate(base.getUTCDate() + offset);
    return base.toISOString().slice(0, 10);
  }

  function rangeEnd(token, first, today) {
    if (!first) return "";
    const [year, month, day] = first.split("-").map(Number);
    const shortDay = /^(\d{1,2})\s*[日号]$/.exec(token);
    if (!shortDay) {
      const monthDay = /^(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]$/.exec(token);
      if (monthDay) {
        const endMonth = Number(monthDay[1]);
        const endYear = month === 12 && endMonth === 1 ? year + 1 : year;
        return calendarDate(endYear, endMonth, Number(monthDay[2]));
      }
      // An unqualified Sunday in "下周五至周日" belongs to the same trip.
      return parseDate(token, /^(?:周|星期|礼拜)/.test(token) ? first : today);
    }
    const end = Number(shortDay[1]);
    if (end >= day) return calendarDate(year, month, end);
    const next = calendarDate(month === 12 ? year + 1 : year, month % 12 + 1, end);
    // Infer a new month only within the supported one-week itinerary.
    return Date.parse(next) - Date.parse(first) < 7 * 86400000 ? next : "";
  }

  function spokenNumber(value) {
    if (/^\d+$/.test(value)) return Number(value);
    const digit = (part) => "零一二三四五六七八九".indexOf(part.replace("两", "二").replace("〇", "零"));
    const parts = value.split("十");
    if (parts.length === 1) return parts[0].length === 1 ? digit(parts[0]) : NaN;
    if (parts.length !== 2 || parts.some((part) => part.length > 1)) return NaN;
    return (parts[0] ? digit(parts[0]) : 1) * 10 + (parts[1] ? digit(parts[1]) : 0);
  }

  function parseClock(token) {
    const parts = /^(清晨|早上|上午|中午|下午|傍晚|晚上|凌晨)?\s*([^:点时]+)[:点时](.*?)分?$/.exec(token.trim());
    if (!parts) return "";
    const [, period, h, m] = parts;
    let hour = spokenNumber(h);
    const minute = !m ? 0 : ({ 半: 30, 一刻: 15, 三刻: 45 })[m] ?? spokenNumber(m);
    if (period && hour <= 12) {
      if (/下午|傍晚|晚上/.test(period) && hour < 12 || period === "中午" && hour < 6) hour += 12;
      if (period === "凌晨" && hour === 12) hour = 0;
    }
    return hour >= 0 && hour < 24 && minute >= 0 && minute < 60
      ? String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0") : "";
  }

  function clean(segment, cities, city) {
    let value = segment.trim().replace(/^[「『"'“‘]+|[」』"'”’]+$/g, "")
      .replace(/^(?:怎么|怎样|如何)\s*(?=从)/u, "").replace(leading, "");
    value = value.replace(/^.*(?:其他(?:几个)?(?:地点|地方|景点)|(?:有意思|好玩)的(?:地方|景点))\s*(?:比如|例如|像)\s*/, "");
    for (const [alias, name] of [...cities].sort(([left], [right]) => right.length - left.length)) {
      if (name !== city || !value.startsWith(alias)) continue;
      const after = value.slice(alias.length);
      if (!after || /^[\s的]/.test(after) || leading.test(after)) value = after.trim().replace(/^的/, "").replace(leading, "");
      break;
    }
    return value.replace(trailing, "").trim();
  }

  function splitConjunctions(fragment, cleanTarget, looksPublic) {
    const parts = [];
    let start = 0;
    for (const match of fragment.matchAll(/[和与及跟]/g)) {
      const part = fragment.slice(start, match.index);
      if (!looksPublic(cleanTarget(part), part)) continue;
      parts.push(part);
      start = match.index + 1;
    }
    return [...parts, fragment.slice(start)];
  }

  function splitConnections(fragment, hasStart) {
    const parts = [];
    let start = 0;
    for (const match of fragment.matchAll(connections)) {
      if (!hasStart(fragment.slice(start, match.index))) continue;
      parts.push(fragment.slice(start, match.index));
      start = match.index;
    }
    return [...parts, fragment.slice(start)];
  }

  function routeClauses(text) {
    const fragments = text.split(routeDelimiters);
    const clauses = [];
    for (let index = 0; index < fragments.length; index += 2) {
      const fragment = fragments[index];
      const back = namedReturn.exec(fragment.trim());
      const returning = back && (back[2] !== "回" || back[1] || /最后|再|然后|接着|随后|并/.test(fragments[index - 1] || ""));
      if (!returning) clauses.push({ text: fragment });
      else if (!returnNegation.test(back[1])) clauses.push({ text: back[3], returnQualifiers: back[1] });
    }
    return clauses;
  }

  function announcementFields(value) {
    const fields = new Map();
    const groups = {
      city: /^(?:活动城市|举办城市|城市)$/,
      venue: /^(?:活动(?:地点|场馆)|举办(?:地点|场馆)|展览地点|地点|场馆)$/,
      date: /^(?:活动(?:时间|日期)|举办(?:时间|日期)|展期|日期)$/,
      transport: /^(?:出行(?:方式)?|交通(?:方式)?)$/,
    };
    for (const line of value.split(/[\r\n;；]+/)) {
      const field = /^([^:]{1,12}):\s*(.+)$/.exec(normalize(line));
      if (!field) continue;
      const key = Object.keys(groups).find((group) => groups[group].test(field[1].trim()));
      if (!key) continue;
      if (key === "transport" && !/^(?:公交|地铁|公交地铁|公共交通|步行|驾车|自驾)$/.test(field[2])) continue;
      const text = key === "transport" && /^(?:公交|地铁)$/.test(field[2]) ? "公交地铁" : field[2];
      fields.set(key, [...(fields.get(key) || []), text]);
    }
    // Prefer labeled event fields when a notice includes a venue. Ignore adjacent
    // publishing and ticket-release fields.
    return fields.has("venue")
      ? ["city", "date", "venue", "transport"].flatMap((key) => fields.get(key) || []).join(",")
      : "";
  }

  function parse(value, { city = "", cities = [], events = [], today = "" } = {}) {
    const raw = normalize(value);
    if (!raw) return { error: "说说想找哪些公开地点" };
    if (containsPrivate(raw)) {
      return { error: "请只写公开地点名，去掉私人地址、联系方式、坐标或密钥" };
    }
    if (raw.length > 640) return { error: "这段文字有点长，先留城市、时间和几个公开地点" };
    const aliases = cityAliases(city, cities, events);
    const notice = announcementFields(value);
    const marked = identifyPlaces(notice || raw, events, aliases, true);
    const dates = new Set();
    let rangeDays, invalidRange = false;
    let text = marked.text.replace(dateRange, (_, start, end) => {
      const first = parseDate(start, today), last = rangeEnd(end, first, today);
      const length = (Date.parse(last) - Date.parse(first)) / 86400000 + 1;
      if (rangeDays || !Number.isInteger(length) || length < 1 || length > 7) invalidRange = true;
      rangeDays = length;
      dates.add(first);
      return " ";
    }).replace(dateTokens, (token) => {
      dates.add(parseDate(token, today));
      return " ";
    });
    if (invalidRange) return { error: "请写一段连续的 1 至 7 天日期，例如 12月5日到12月7日" };
    if (dates.has("")) return { error: "没看懂这一天，请写成完整日期，例如 2026-11-28" };
    if (dates.size > 1) return { error: "请写一个起始日加天数，或写一段连续日期" };

    const hours = {};
    let conflictingHours = false, nextDay = false, earlyEnd = false;
    function setHour(key, token, next) {
      const clock = parseClock(token);
      if (!clock || hours[key] && hours[key] !== clock || next && key === "departure") conflictingHours = true;
      hours[key] = clock;
      if (key === "targetEnd") {
        nextDay ||= Boolean(next);
        earlyEnd ||= /^\s*凌晨/u.test(token);
      }
    }
    text = text.replace(dayHours, (_, start, next, end) => {
      // Opening hours in a copied notice are not the visitor's travel window.
      if (!notice) { setHour("departure", start); setHour("targetEnd", end, next); }
      return " ";
    }).replace(dayBoundary, (match, repeat, next, clock, verb, at, source) => {
      const evening = repeat === "每晚" && /^\s*[\d零〇一二两三四五六七八九十]/u.test(clock);
      setHour(/出发|开始/.test(verb) ? "departure" : "targetEnd", evening ? "晚上" + clock.trim() : clock, next);
      if (!/出发|开始|结束/.test(verb) && (repeat || verb.includes("原路") ||
          /^\s*[\p{L}\uE000]/u.test(source.slice(at + match.length))))
        return "," + (repeat || "") + verb;
      return " ";
    }).replace(departureBeforePlace, (_, clock) => {
      if (!notice) setHour("departure", clock);
      return " ";
    });
    const { departure, targetEnd } = hours;
    const overnight = nextDay || earlyEnd && departure && targetEnd && departure > targetEnd;
    if (conflictingHours || departure && targetEnd && departure >= targetEnd && !overnight)
      return { error: "请核对出发和结束时间。如果跨过零点，可以写「次日凌晨一点结束」。" };
    const count = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7 };
    let days;
    text = text.replace(/(?:用|玩|待|逛|游|安排|规划|共|住)?\s*([1-7一二两三四五六七])\s*天(?=\s*(?:[，,。！!？?。 ]|$|行程|的行程|游|玩|时间|去|在|从|先|每天|每日))/u, (_, value) => {
      days = count[value] || Number(value);
      return " ";
    });
    if (rangeDays && days && rangeDays !== days) return { error: "输入的天数与日期范围不一致，请核对一下" };
    days ||= rangeDays;
    const lodging = publicQuery(/(?:住在|入住|住宿在|住|每天从|每日从)\s*([^，,、。；;]{2,35}?(?:饭店|酒店|宾馆|旅馆|民宿))/u.exec(raw)?.[1]);
    let drives = false, walks = false, transit = false;
    text = text.replace(driveWords, () => { drives = true; return " "; })
      .replace(walkWords, () => { walks = true; return " "; })
      .replace(transitWords, () => { transit = true; return " "; });
    if ((drives && (walks || transit)) || /骑车|骑行|骑自行车/.test(text)) {
      return { error: "请选择步行、公交地铁或驾车其中一种方式" };
    }
    let ordered = sequence.test(text);
    let returnToStart;
    function closeLoop(qualifier) {
      const repeated = repeatDay.test(qualifier);
      if (repeated || !returnToStart) returnToStart = repeated ? "daily" : "final";
    }
    text = text.replace(returnDirective, (phrase, qualifiers, command) => {
      if (/^(?:返回|回去)$/.test(command) && !repeatDay.test(qualifiers)) return phrase;
      if (!returnNegation.test(qualifiers)) closeLoop(qualifiers);
      return " ";
    });
    const clauses = routeClauses(text);
    const cityText = clauses.map(clause => clause.text).join(",");
    const retained = new Set(Array.from(cityText.matchAll(placeMarker), match => Number(match[1])));
    const selectedCity = resolveCity(cityText, marked.hits.filter((_, index) => retained.has(index)), aliases, city);
    if (selectedCity === null) return { error: "这句话里有不同城市，先选一座城市来找地点" };

    const replaceMarkers = (segment) => segment.replace(placeMarker, (_, index) => {
      const { options, alias } = marked.hits[Number(index)];
      return options.find((option) => option.city === selectedCity)?.name || alias;
    });
    const looksPublic = (part) => {
      if (part && /^\uE000\d+\uE001$/.test(part)) return true;
      const name = replaceMarkers(part);
      const nearby = /^(.+?)(?:附近|周边)(?:的)?(.+)$/.exec(name);
      if (nearby) return venueName(nearby[1].trim()) && venueName(nearby[2].trim());
      return venueName(name) || performanceEnd.test(name);
    };
    const routeDescription = ordered || returnToStart || routeCue.test(text);
    const cleanTarget = (part) => {
      const name = clean(part, aliases, selectedCity);
      if (!routeDescription) return name;
      for (const action of name.matchAll(visitAction)) {
        const destination = name.slice(0, action.index).trim();
        if (looksPublic(destination)) return destination;
      }
      return name;
    };
    const shortDestination = (name, part, returning) => selectedCity &&
      (returning || /(?:从|去|逛|参观|到|至|往|途经)/.test(part)) && shortPlace(name);
    const names = [];
    let explicitStart = "";
    for (const { text: query, returnQualifiers } of clauses) {
      const returning = returnQualifiers !== undefined;
      const connected = splitConnections(query, (part) => {
        const name = cleanTarget(part);
        return looksPublic(name) || (selectedCity && /从/.test(part) && shortPlace(name));
      });
      ordered ||= connected.length > 1;
      if (connected.some(part => roundTripConnector.test(part.trim()))) closeLoop(query);
      for (const piece of connected) {
        for (const part of splitConjunctions(piece, cleanTarget, (name, part) =>
          looksPublic(name) || shortDestination(name, part, returning))) {
          const name = cleanTarget(part);
          if (!looksPublic(name) && name !== lodging && !shortDestination(name, part, returning)) continue;
          const target = publicQuery(replaceMarkers(name));
          if (!target) continue;
          if (returning) {
            const origin = explicitStart || lodging || names[0];
            if (origin && placeKey(target) === placeKey(origin)) {
              closeLoop(returnQualifiers);
              continue;
            }
            if (names.length) ordered = true;
          } else if (!explicitStart && (names.length === 0 || names.every(item => item === lodging)) &&
              directStart.test(part.trim())) explicitStart = target;
          names.push(target);
        }
      }
    }
    const fixedStart = returnToStart && explicitStart;
    const targets = [...new Set([fixedStart, lodging, ...names].filter(Boolean))];
    const routeRequested = ordered || returnToStart || days > 1 && (!rangeDays || targets.length > 1) || routeCue.test(text);
    if (targets.length > maxTargets) return { error: "一次最多找 12 个地点，可以把剩下的另写一条" };
    if (!targets.length) return { error: "地图助手可以查活动、找公开场馆和排路线。可以写城市、活动名、场馆名或想去的几站。" };
    if (!selectedCity) return { error: "还差一个城市名。" };
    if (routeRequested && targets.length < 2) return { error: "再说一个地点，就能一起排路线。" };
    return {
      city: selectedCity, date: dates.values().next().value || "", mode: drives ? "drive" : transit ? "transit" : "walk",
      intent: targets.length > 1 && (routeRequested || drives || walks || transit) ? "route" : "search", targets,
      ...(days ? { days, keepOrder: ordered } : {}),
      ...(lodging && (!fixedStart || fixedStart === lodging) ? { lodging } : {}),
      ...(returnToStart ? { returnToStart } : {}),
      ...(departure ? { departure } : {}),
      ...(targetEnd ? { targetEnd } : {}),
      ...(overnight ? { overnight: true } : {}),
    };
  }

  const activityTypes = /快闪|同人展|漫展|联动|展映|观影会|首映|放映|音乐会|演奏会|舞台剧|音乐剧|话剧|原画展|演出|联名(?:主题)?店|周边店|手办展|(?:限时|期间限定)(?:主题)?店/;
  const activityTypeOnly = new RegExp("^(?:" + activityTypes.source + ")$");
  function explicitActivityStop(name, event) {
    const kind = activityTypes.exec(name)?.[0];
    const key = placeKey(name);
    return key === placeKey(event.title) || activityAliases(event).some((alias) => placeKey(alias) === key) ||
      (kind && !kind.endsWith("店")) || /同人\s*only(?:展)?$/i.test(name);
  }
  const weekToken = /(?:下个?|这个|这|本)(?:周|星期|礼拜)/;

  function activityCity(value, topics, current) {
    const found = new Set();
    const aliases = [...topics].sort(([left], [right]) => right.length - left.length);
    const literal = value.replace(/《[^》]+》|「[^」]+」|『[^』]+』/g, " ");
    for (const [alias, city] of aliases) {
      for (let at = literal.indexOf(alias); at >= 0; at = literal.indexOf(alias, at + alias.length)) {
        const before = literal.slice(0, at);
        if (!before || /[在到去往或跟和与、，,\s]$|(?:还是|以及|或者)$/.test(before)) found.add(city);
      }
    }
    if (found.size > 1) return null;
    const requested = /^([\p{Script=Han}]{2,12}[市县])(?=$|[\s，,、]|想|有|能|哪里|哪儿|的)/u.exec(literal.trim().replace(leading, ""))?.[1];
    if (requested && !topics.has(requested)) return null;
    return found.values().next().value || resolveCity(literal, [], topics, current);
  }

  function activityReply(raw, { city, events, today, publicWorks }, topics, semantic) {
    const range = raw.matchAll(dateRange).next().value;
    const undated = range ? raw.replace(range[0], " ") : raw;
    const cityName = activityCity(undated.replace(dateTokens, " ").replace(weekToken, " "), topics, city);
    if (cityName === null) return { title: "想查哪座城市？", message: "可以先说一座城市，也可以在活动地图里查看全部城市。" };
    const date = undated.match(dateTokens) || [];
    const day = date.length === 1 ? parseDate(date[0], today) : "";
    const firstDay = range ? parseDate(range[1], today) : "";
    const lastDay = range ? rangeEnd(range[2], firstDay, today) : "";
    if (date.length > 1 || range && (date.length || !firstDay || !lastDay || lastDay < firstDay) || date.length && !day)
      return { title: "核对活动日期", message: "请写一天或一段连续日期，例如 12月5日到12月7日。" };

    const calendar = window.RoamCalendarModel;
    const week = !range && !day && weekToken.exec(raw)?.[0];
    const offsetDate = (value, offset) => new Date(Date.parse(value + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
    const scopeDay = firstDay || day || (week && calendar.validDate(today) ? offsetDate(calendar.weekStart(today), week.startsWith("下") ? 7 : 0) : "") ||
      (/现在|正在|目前/.test(raw) ? today : "");
    const weekend = Boolean(day && date[0].endsWith("末"));
    const end = lastDay || (scopeDay && (weekend || week) ? offsetDate(scopeDay, weekend ? 1 : 6) : scopeDay);
    const quoted = publicQuery(raw.match(/《([^》]{2,40})》|「([^」]{2,40})」|『([^』]{2,40})』/)?.slice(1).find(Boolean));
    const work = publicWorks.find((item) => item.id !== "general" &&
      [item.title, ...(item.aliases || [])].some((name) => name && raw.includes(name)));
    const category = activityTypes.exec(raw)?.[0];
    let text = undated.replace(dateTokens, "").replace(week || "", "").trim();
    for (const [alias, name] of topics) {
      if (name === cityName) text = text.replaceAll(alias, "");
    }
    const topic = publicQuery(text.replace(/[?？!！。吗呢呀\s]+$/g, "")
      .replace(/(?:请问|想知道|帮我看看|帮我查|有没有|有什么|有哪些|有啥|哪儿有|哪里有|最近|近期|现在|正在|目前|还有|相关|线下|二次元|动漫|动画)/g, "")
      .replace(/^(?:[\s,;、。]|从|在|有|办)+|[\s,;、。]+$/g, "")
      .replace(/(?:的|有)?(?:活动|快闪|漫展|联动|展映|观影会)+$/, "")
      .replace(/(?:的|有|办|了)\s*$/g, ""));
    const term = work?.title || quoted || topic || category;
    const anchors = semantic ? identifyPlaces(undated, events, topics).hits : [];

    const checked = new Map();
    for (const event of events) {
      if (!window.RoamMapState.publicEventId(event?.id) || !event.title ||
          (cityName && event.city !== cityName) || !calendar.validDate(event.start) || !calendar.validDate(event.end) ||
          event.end < event.start || calendar.eventChange(event)) continue;
      const fields = [event.title, event.type, event.workTitle, event.venue];
      const has = (label) => fields.some((field) => field?.includes(label));
      const workMatches = work && (event.work === work.id || has(work.title));
      if (work && !workMatches || !work && quoted && !has(quoted)) continue;
      if (!semantic && (term && !workMatches && !has(term) || category && (work || quoted) && !has(category))) continue;
      if (anchors.some(({ options }) => !options.some(({ city, name }) =>
        city === event.city && (event.title === name || event.venue === name)))) continue;
      const relevance = semantic ? semantic.rank(event) : 1;
      if (relevance > (checked.get(event.id)?.relevance || 0)) checked.set(event.id, { event, relevance });
    }

    const visibleFrom = scopeDay || today;
    const firstVisible = (event) => calendar.firstOpenDay(event, visibleFrom);
    const evidenceRank = (event) => event.venueSchedule || event.announcementId ? 2 : Number(Boolean(event.verified || event.detailVerified));
    const candidates = [...checked.values()];
    const soon = candidates.filter(({ event }) => calendar.firstOpenDay(event, visibleFrom, scopeDay ? end : event.end))
      .sort((left, right) => right.relevance - left.relevance || firstVisible(left.event).localeCompare(firstVisible(right.event)) ||
        right.event.start.localeCompare(left.event.start) || evidenceRank(right.event) - evidenceRank(left.event));
    const pastBefore = scopeDay && scopeDay < today ? scopeDay : today;
    const past = candidates.filter(({ event }) => event.end < pastBefore)
      .sort((left, right) => right.relevance - left.relevance || right.event.end.localeCompare(left.event.end));
    const shown = soon.length ? soon : past;
    const { rangeText } = calendar;
    const dateLabel = scopeDay && !week && !weekend ? rangeText(scopeDay, end) + "。" : "";
    const period = range ? "活动" : week ? week.startsWith("下") ? "下周活动" : "本周活动"
      : scopeDay ? weekend ? "周末活动" : "当日活动" : "近期活动";
    const title = semantic ? `${semantic.title} · ${cityName || "全部城市"}` : (cityName || "所有城市") + period;
    const links = shown.slice(0, 3).map(({ event }) => ({
      title: event.title,
      detail: [event.venue, rangeText(event.start, event.end), event.sourceName].filter(Boolean).join(" · "),
      href: "#/map?event=" + encodeURIComponent(event.id),
    }));
    const filters = new URLSearchParams({ city: cityName || "all" });
    if (work) filters.set("work", work.id);
    else if (!semantic && term) filters.set("q", term);
    window.RoamMapState.setDates(filters, scopeDay, end);
    return {
      kind: "activities", title, links,
      ...(semantic ? { localMatch: true } : {}),
      message: dateLabel + (soon.length ? `${semantic ? "按你的描述找到" : "目录中有"} ${soon.length} 场相关活动。`
        : past.length ? "这段时间暂未收录符合条件的活动。这里是往期记录。"
          : "目录里暂时没有符合条件的记录。可以去活动列表查公开公告。"),
      action: { title: semantic ? "打开活动地图" : "查看活动列表", href: "#/map?" + filters },
    };
  }

  function answer(value, { city = "", cities = [], events = [], today = "", publicWorks = [] } = {}) {
    const raw = normalize(value);
    if (!raw || raw.length > 640 || containsPrivate(raw)) return null;
    const range = raw.matchAll(dateRange).next().value;
    const undated = range ? raw.replace(range[0], " ") : raw;
    if (sequence.test(undated)) return null;
    const isQuestion = /[?？]|[吗么]$|怎么|如何|哪些|几种|有没有|有啥|有什么|几点|几号|星期几|是否|哪儿|哪里|在哪|多久|能不能|什么时候/.test(raw);
    const topics = cityAliases(city, cities, events);
    const selectedCity = resolveCity(undated.replace(/^(?:怎么|如何|请|帮我)?(?:下载|导出)\s*/, ""), [], topics, city);
    const date = raw.match(dateTokens)?.[0];
    const day = date ? parseDate(date, today) : "";
    const show = (title, message, extra) => ({ title, message, ...extra });
    const download = /下载|导出/.test(raw);
    const asksForHelp = isQuestion || /^(?:打开|查看|看看|下载|导出)/.test(raw);
    const statistics = /地图统计|活动统计|巡展巡演|巡回顺序|档期图|城市观察|按月看活动|按月看档期|活动分布/.test(raw) ||
      download && /图表|活动明细|逛展动线|逛展路线|巡[展演]/.test(raw);
    if (asksForHelp && statistics) {
      const tour = /巡展|巡演|巡回|按月看档期|档期图/.test(raw);
      const sources = /来源|哪(?:儿|里)来|怎么算|怎么统计|如何统计/.test(raw);
      const route = tour ? /顺序|连线|箭头|路线|流向/.test(raw) : /逛展动线|逛展路线/.test(raw);
      const mode = route ? "flow" : /逐月|按月|月份/.test(raw) ? "dynamic" : "static";
      const filters = new URLSearchParams({ atlas: mode });
      if (tour) filters.set("dataset", "tours");
      if (selectedCity) {
        filters.set("city", selectedCity);
        if (tour) filters.set("tourCity", selectedCity.replace(/(?:市|特别行政区)$/, ""));
      }
      const action = { title: tour ? "查看巡展巡演档期" : "打开地图统计", href: "#/map?" + filters };
      if (download) return show(tour ? "下载巡展档期" : "导出地图统计",
        tour ? "展开「档期、出处和下载」，可点「下载档期（JSON）」或「下载图表（SVG）」。"
          : `展开「${route ? "站点与路段" : "明细与来源"}」，可点「下载明细（XML）」或「下载图表（SVG）」。`,
        { action });
      if (sources) return show("地图统计从哪里来？",
        "线下活动来自公开票务、场馆排期和活动公告。巡展巡演按各站开场时间统计。展开明细可以查到原文。", { action });
      if (tour && route) return show("怎么看巡回顺序？",
        "箭头指向同一巡回项目的下一站。可以换月份，也可以点一条线看相接的两站。", { action });
      if (mode === "dynamic") return show("换个月份看",
        tour ? "拖动图表上方的月份刻度，地图会亮出当月有新站开幕的城市。也可以点「播放」连续看。"
          : "拖动图表上方的月份刻度，折线和地图会一起换月。要连着看，点「播放」。", { action });
      return show("地图统计有哪些？",
        "「线下活动」有活动分布、按月看活动和逛展路线。「巡展巡演」有城市分布、按月看档期和巡回顺序。", { action });
    }
    if (asksForHelp && /侧(?:边)?栏|左侧面板/.test(raw) && /宽|调窄|变窄/.test(raw))
      return show("调整侧栏宽度", "拖动左栏和地图之间的分隔线即可。用 Tab 选中分隔线后，按左右方向键也能调整。双击或按回车恢复默认宽度。");
    if (asksForHelp && download && /行程|当天时间表/.test(raw)) {
      const filters = new URLSearchParams({ trip: "1" });
      if (selectedCity) filters.set("city", selectedCity);
      return show("下载行程", "打开「行程」并选好日期，点「下载行程」即可保存站点和当天时间表。", {
        action: { title: "打开我的行程", href: "#/map?" + filters },
      });
    }
    if (isQuestion && /收藏/.test(raw) && /活动|场馆|地点|想去的地方|^(?:怎么|如何)收藏[?。]*$/.test(raw))
      return show("收藏活动或地点", "先点「加入行程」。如果弹出日期选择，可以点「只收藏」。之后在行程的「想去的地方」就能找回。");
    if (/^(你好|您好|嗨|hi|hello)[!！。\s]*$/i.test(raw) || /你(?:是|会|能做|怎么用)|(?:助手|地图).{0,6}(?:怎么用|能做|有什么用)/.test(raw))
      return show("我可以帮你找活动和地点", "可以问某个城市哪天有活动、场馆在哪儿，也可以告诉我想去哪几站。我会让你先确认地点，再加入行程。");
    if (isQuestion && /在家|线上|線上|网上|網上|网站|網站|平台/.test(raw) && /看片|看动画|看動畫|看番|追番|观看|觀看/.test(raw))
      return show("查找动画作品", "可以到探索动画搜索片名，再查看作品资料和公开来源。", {
        action: { title: "探索动画", href: "#/discover" },
      });
    if (isQuestion && /怎么|如何/.test(raw)) {
      if (/更新|刷新/.test(raw) && /活动列表|活动(?:数据|目录|档期)|(?:更新|刷新)(?:一下)?(?:本站)?(?:的)?活动|活动(?:怎么|如何)(?:更新|刷新)/.test(raw))
        return show("更新活动", "打开左侧活动列表，点列表标题旁的「更新」。检查过程中可以继续浏览地图，进度显示在列表上方。");
      if (/行程|站点|出行方式/.test(raw) && /收藏|加入|添加|保存|调整/.test(raw))
        return show("管理行程", "从活动或场馆详情点「加入行程」，再到「分日行程」里选日期、调整站点顺序和出行方式。");
      if (/返回|回到/.test(raw) && /活动列表|地图列表|搜索结果|(?:活动|场馆|地图)详情/.test(raw))
        return show("返回活动列表", "从点位详情点顶部的返回按钮，可以回到刚才那组搜索结果。");
    }
    if (day && /几号|哪一?天|星期几|周几|什么日期/.test(raw)) {
      const format = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long", timeZone: "UTC" });
      return show(format.format(new Date(day + "T00:00:00Z")), "可以在活动日历里查看这一天的安排。", {
        links: [{ title: "看当天日历", href: "#/calendar?date=" + day }],
      });
    }
    if (activityTypeOnly.test(raw) ||
        (isQuestion || /帮我(?:查|找|看看)/.test(raw)) && (/活动/.test(raw) || activityTypes.test(raw)))
      return activityReply(raw, { city, events, today, publicWorks }, topics);
    if (isQuestion && /(?:公交|地铁|骑行|步行|驾车|打车|交通).{0,12}(?:合适|方便|多久|省时|能|可以|怎么)|(?:怎么|怎样|如何|能不能).{0,10}(?:公交|地铁|骑行|步行|驾车|打车|交通)/.test(raw)) {
      return show("选择出行方式", "先定好起点和终点。行程可以查询百度地图的步行、公交地铁和驾车用时。长距离可以先看看换乘方案。");
    }
    const nearby = /^(.*?)(?:附近|周边)\s*(?:的\s*)?(?:有哪些|有什么|有没有|有啥|找一下|找)?\s*(.+?)[?？。吗呢呀\s]*$/.exec(raw);
    if (nearby) {
      const anchor = publicQuery(clean(nearby[1], topics, selectedCity));
      const category = publicQuery(nearby[2]);
      if (anchor && category && placeEnd.test(category)) {
        if (!selectedCity) return show("想查哪座城市？", "先告诉我在哪座城市，再查这个地点附近。");
        return show(anchor + "附近", "", {
          searches: [{ city: selectedCity, name: anchor, nearby: category, label: "附近" + category, date: day }],
        });
      }
    }
    if (/(?:有什么|有哪些|哪里有|哪儿有).{0,6}(?:好玩|景点|可逛)|推荐.{0,8}(?:景点|地方)|(?:哪里|哪儿).{0,4}好玩|(?:哪一?个|什么地方).{0,4}好玩/.test(raw)) {
      if (!selectedCity) return show("你想逛哪座城市？", "说一个城市，再告诉我喜欢博物馆、公园、逛街还是二次元店。我可以查找公开地点。");
      return show(`在${selectedCity}逛逛`, "想看展可以从博物馆开始，想散散步可以找城市公园，逛街可以查步行街。选一个方向看看百度地图上的地点。", {
        searches: ["博物馆", "公园", "步行街"].map((name) => ({ city: selectedCity, name })),
      });
    }
    const venueQuestion = /^(.*?)(几点(?:开门|关门|闭馆)|(?:开放|营业)时间|开放|开门|闭馆|(?:要不要|需不需要|用不用|需要|要|用)?预约|门票(?:多少钱|多少|免费吗)?|怎么(?:走|去)|在哪(?:儿|里)?)[吗么呢呀?？。\s]*$/.exec(raw);
    if (venueQuestion) {
      const name = clean(venueQuestion[1].replace(dateTokens, "").replace(/(?:现在|目前|早上|上午|中午|下午|晚上)\s*$/, ""), topics, selectedCity);
      if (selectedCity && venueName(name) && publicQuery(name)) {
        const directions = /^怎么[走去]$/.test(venueQuestion[2]);
        const locate = venueQuestion[2].startsWith("在哪");
        const venueInfo = !directions && !locate;
        return show(directions ? "从哪里出发？" : locate ? "查找地点" : "查看场馆的当日信息",
          directions ? "补一个公开起点，就能排到这里的路线。也可以先在地图上找到这个地点。"
            : locate ? "核对地点后，可以直接在地图上定位。" : "选中场馆后，打开地点信息核对开放时间、预约或票价。",
          { searches: [{ city: selectedCity, name, date: day, venueInfo }] });
      }
    }
    return null;
  }

  function interpret(text, scope) {
    const request = parse(text, scope);
    if (request.intent === "route") {
      const raw = normalize(text);
      if (request.targets.length === 2 && !(request.days > 1) && !request.lodging &&
          routeQuestion.test(raw) && !/安排|规划|加入行程|保存/.test(raw)) request.routePreview = true;
      return { request };
    }
    const reply = answer(text, scope);
    return reply ? { reply } : { request };
  }

  function canInferActivity(text, result) {
    const raw = normalize(text);
    const describesActivity = result.request?.intent === "search" && activityTypes.test(raw) &&
      /想(?:找|逛|买|看)|(?:哪里|哪儿).{0,6}(?:有|能|卖)|有没有/u.test(raw);
    return raw.length >= 3 && raw.length <= 640 && !containsPrivate(raw) &&
      !sequence.test(raw.replace(dateRange, " ")) &&
      !/在家|线上|線上|在网上|在網上|哪个网站|哪个平台|下载|下載|不想|不要|不去|排除|免费|免費|免票|无障碍|無障礙|轮椅|輪椅|限龄|附近|周边(?:有啥|有什么|有哪些|有没有)/.test(raw) &&
      (result.reply?.kind === "activities" && !result.reply.links?.length || Boolean(result.request?.error) || describesActivity);
  }

  function needsActivityRead(text, result) {
    return result.reply?.kind === "activities" || canInferActivity(text, result);
  }

  let modelRequest;
  async function inferActivity(raw, { city, cities = [], events = [] }) {
    try {
      modelRequest ||= import("./map-activity-intent.js");
      const model = await modelRequest;
      const topics = cityAliases(city, cities, events);
      const selectedCity = activityCity(raw.replace(dateTokens, " ").replace(weekToken, " "), topics, city);
      let text = raw.replace(dateTokens, " ").replace(weekToken, " ");
      for (const [alias, name] of topics) {
        if (name === selectedCity) text = text.replaceAll(alias, " ");
      }
      const intent = model.recognize(text);
      if (!intent) return null;
      const terms = model.searchTerms(text);
      return { title: intent.title, rank: (event) => model.match(event, intent, terms) };
    } catch {
      return null;
    }
  }

  async function resolveActivities(value, initial, { context, load, signal, onLoad }) {
    const raw = normalize(value);
    const ordinary = initial.reply?.kind === "activities";
    const intent = !ordinary && canInferActivity(raw, initial) ? await inferActivity(raw, context()) : null;
    if (signal?.aborted || !ordinary && !intent) return initial;
    onLoad?.();
    let snapshot;
    try { snapshot = await load(); } catch { snapshot = { error: true }; }
    if (signal?.aborted) return initial;
    const scope = context();
    const fresh = interpret(raw, scope);
    if (!canInferActivity(raw, fresh)) return { ...fresh, snapshot };
    const semantic = intent || await inferActivity(raw, scope);
    if (signal?.aborted || !semantic) return { ...fresh, snapshot };
    const { city = "", cities = [], events = [], today = "", publicWorks = [] } = scope;
    const topics = cityAliases(city, cities, events);
    const reply = activityReply(raw, { city, events, today, publicWorks }, topics, semantic);
    return { reply, snapshot };
  }

  window.RoamMapLanguage = { parse, answer, interpret, needsActivityRead, resolveActivities, publicQuery,
    matchesPlace, subwayLookupAlias, matchesStation, orderPlaces, nearbyCenters, needsPlaceChoice, samePublicPlace,
    addressKey, explicitActivityStop, nearbyRadius };
})();
