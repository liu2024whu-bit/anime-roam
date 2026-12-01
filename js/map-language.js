/* Parse map requests locally and extract public place queries. */
(() => {
  "use strict";
  const maxTargets = 12;
  const privacy = [
    /我家|家住|家门口|住址|收件地址|收货地址|家庭地址|家庭住处|私人地址|门牌号|宿舍号|身份证|联系方式|手机号|电话号码|邮箱|精确位置|实时位置|定位信息|经纬度|坐标|经度|纬度|北纬|南纬|东经|西经|GPS/i,
    /密码|密钥|验证码|访问令牌|授权令牌|(?:api[ _-]*key|access[ _-]*token|authorization|cookie|bearer)\b|\bsk-[a-z0-9-]{8,}|\b(?:token|secret|ak)\s*[:=]/i,
    /@|https?:|\d{6,}|[a-z0-9_-]{24,}|\b1[3-9]\d(?:[\s,、.-]*\d){8}(?!\d)|\b(?:lat|lng|lon|latitude|longitude)\s*[:=]/i,
    /(?:^|[^\d.])[-+]?\d{1,3}(?:\.\d+)?\s*[,、;]\s*[-+]?\d{1,3}(?:\.\d+)?(?:[^\d.]|$)|(?:^|[^\d.])[-+]?\d{1,3}\.\d+\s*(?:\/|\s)\s*[-+]?\d{1,3}\.\d+(?:[^\d.]|$)/,
    /(?:路|街|弄|巷|胡同|道|村|小区|公寓|宿舍|大厦|花园)\s*[0-9零〇一二三四五六七八九十百千两]+(?:\s*-\s*\d+)?\s*(?:号(?!馆)|栋|幢|单元|室)|[0-9零〇一二三四五六七八九十百千两]+\s*(?:号楼|栋|幢|单元|室)/u,
  ];
  const dateTokens = /\d{4}[-\/]\d{1,2}[-\/]\d{1,2}|(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]|(?:(?:下个|这个|本|这|下)\s*)?(?:周|星期|礼拜)[一二三四五六日天末]|大后天|后天|明天|今天|今日/g;
  const dateRange = new RegExp("("+dateTokens.source+")\\s*(?:至|到|[~–—-])\\s*("+dateTokens.source+")", "g");
  const driveWords = /自驾|驾车|开车|打车|出租车|网约车/g;
  const walkWords = /步行(?!\s*(?:街|道|桥|区|隧道))|徒步(?!\s*(?:道|路线))|走路/g;
  const transitWords = /(?:(?:坐|乘|搭)\s*)?(?:公共交通|公交地铁|公交和地铁|公交出行|地铁出行)|(?:坐|乘|搭)\s*(?:公交|地铁)|(?:地铁|公交)(?=\s*(?:去|到|换乘|怎么走|怎么去|多久|要多久))/g;
  const placeEnd = /(?:馆|院|中心|宫|坛|大学|学院|校区|园|景区|景点|度假区|古镇|古城|广场|商场|商圈|街区|书城|书局|店|餐厅|餐馆|饭店|剧场|影院|影城|酒店|宾馆|大世界|新天地|大桥|机场|码头|外滩|站|地铁口|天安门|长城|城墙|陵|寺|庙|湖|遗址|基地|街|路|展会|漫展|快闪|展览)(?:\s*(?:\d+\s*号馆|站点))?$/u;
  const venueQualifier = /\s*\([^()]{1,24}\)$/u;
  const branchEnd = /[东西南北新旧主总本分][馆区]$/u;
  const venueName = (name) =>
    name.length >= 2 && (placeEnd.test(name) || placeEnd.test(name.replace(venueQualifier, "").replace(branchEnd, "")));
  const placeMarker = /\uE000(\d+)\uE001/g;
  const leading = /^(?:(?:请你|请|麻烦|帮我|带我|我想|我们|我(?=\s*(?:要|想|打算|准备|计划|希望|先|从|在|去|找))|想要|想|可以|能不能|打算|准备|计划|希望|先|从|在|到达|到|至|往|要|有哪些|查询|搜一下|搜索|寻找|找一下|找|去|逛|看看|看|前往|游览|参观|途经|路过|安排行程|安排路线|规划路线|规划|安排|推荐|全程|一起|住在|入住|住宿在|住|返回|回到|每天|每日)\s*)+/u;
  const trailing = /(?:(?:这(?:几个|些)(?:公开)?(?:点位|地点|地方)|几个点位|怎么(?:走|去|坐|乘|搭|换乘)?|怎样(?:走|去)?|如何(?:走|去)?|(?:需要|要|大概|大约)?\s*(?:多久|多长时间|多少分钟|几分钟)|在哪里|在哪|的地址|的位置|的路线|出发|帮我安排一下|安排一下|一起走|走走|逛逛|就这些|谢谢|啥的|什么的|之类(?:的)?|吧|呢|吗)\s*)+$/u;
  const sequence = /先.+(?:再|然后|随后|接着|最后)|从.+(?:到|至|往|去|出发)|→|->/u;
  const connections = /(?:前往|到达|到|至|去|往)(?=\s*[\p{L}\uE000])/gu;

  function normalize(value) {
    return typeof value === "string"
      ? value.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim()
      : "";
  }

  function containsPrivate(value) {
    return /[\u0000-\u001f\u007f\uE000\uE001]/.test(value) || privacy.some((check) => check.test(value));
  }

  function publicQuery(value) {
    const query = normalize(value);
    if (!query || containsPrivate(query)) return "";
    return window.RoamMapState.safeQuery(query);
  }

  const shortPlace = (name) => /^[\p{Script=Han}]{2,10}$/u.test(name) &&
    !/玩|看看|什么|随便|哪里|其他|别的|找个|地方|点位|同学|朋友|老师|家里|宿舍|^(?:过去|现在|以前|未来|当时|这里|那里)$/.test(name);

  const transitTarget = (name) => !/加油站|收费站|驿站/.test(name) &&
    /(?:地铁|轻轨|公交|火车站|高铁站|车站|机场|航站楼|站(?:\([^)]+\))?$)/.test(name);
  const placeKey = (value) => normalize(value).toLowerCase().replace(/[\p{P}\p{Z}]/gu, "");
  const facility = (name) => /(?:停车[场库楼]|售票[处厅点亭]|售票窗口|检票口|出入口|入口|出口|游客(?:服务)?中心|吸烟区|号门|[东南西北正]门)(?:\s*\([^)]*\))?$/u.test(normalize(name));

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
    return [...new Map(places.map((place) => [place.id, place])).values()].sort((a, b) =>
      quality(a) - quality(b) ||
      Number(matchesName(b)) - Number(matchesName(a)));
  }

  function needsPlaceChoice(record, name, intent, candidates = []) {
    const knownAddress = (address) => address === "详细地址见百度地图" ? "" : placeKey(address);
    const title = placeKey(record?.title || record?.venue), address = knownAddress(record?.address);
    const sameName = title && address && candidates.some((candidate) => {
      const otherAddress = knownAddress(candidate.address);
      return candidate.id !== record.id && otherAddress && otherAddress !== address &&
        placeKey(candidate.title || candidate.venue) === title;
    });
    if (sameName) return true;
    return intent === "route" && !transitTarget(name) && !/(?:小区|社区|路口|交叉口)\s*$/.test(name) &&
      (["transport", "street", "residential"].includes(record?.poiKind) || (facility(record?.venue) && !facility(name)));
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

  function identifyPlaces(text, events, cities) {
    const names = new Map();
    for (const event of events) {
      const city = cities.get(event?.city);
      if (!city) continue;
      for (const value of [event.venue, event.title]) {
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
        hits.push({ at, end, options });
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
        const prefix = longestFirst.find(([name]) => place.startsWith(name));
        if (prefix) matched.add(prefix[1]);
      }
    }
    const known = hits.map((hit) => new Set(hit.options.map((place) => place.city)));
    const common = known.length ? [...known[0]].filter((city) => known.every((options) => options.has(city))) : [];
    if (matched.size > 1 || (known.length && !common.length)) return null;
    const explicit = matched.values().next().value;
    if (explicit && known.length && !common.includes(explicit)) return null;
    return explicit || (common.length === 1 ? common[0] : aliases.get(current)) || "";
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

  function clean(segment, cities, city) {
    let value = segment.trim().replace(/^[「『"'“‘]+|[」』"'”’]+$/g, "").replace(leading, "");
    value = value.replace(/^.*(?:其他(?:几个)?(?:地点|地方|景点)|(?:有意思|好玩)的(?:地方|景点))\s*(?:比如|例如|像)\s*/, "");
    for (const [alias, name] of [...cities].sort(([left], [right]) => right.length - left.length)) {
      if (name !== city || !value.startsWith(alias)) continue;
      const after = value.slice(alias.length);
      if (!after || /^\s/.test(after) || leading.test(after)) value = after.trim().replace(leading, "");
      break;
    }
    return value.replace(trailing, "").trim();
  }

  function splitConjunctions(fragment, cleanTarget, looksPublic) {
    const parts = [];
    let start = 0;
    for (const match of fragment.matchAll(/[和与及跟]/g)) {
      if (!looksPublic(cleanTarget(fragment.slice(start, match.index)))) continue;
      parts.push(fragment.slice(start, match.index));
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
    const marked = identifyPlaces(announcementFields(value) || raw, events, aliases);
    const dates = new Set();
    let rangeDays, invalidRange = false;
    let text = marked.text.replace(dateRange, (_, start, end) => {
      const first = parseDate(start, today), last = parseDate(end, today);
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

    const count = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7 };
    let days, departure, targetEnd;
    text = text.replace(/(?:用|玩|待|逛|游|安排|规划|共|住)?\s*([1-7一二两三四五六七])\s*天(?=\s*(?:[，,。！!？?。 ]|$|行程|的行程|游|玩|时间|去|在))/u, (_, value) => {
      days = count[value] || Number(value);
      return " ";
    }).replace(/(?:每日|每天)?\s*(上午|早上|下午|晚上)?\s*(\d{1,2})(?:[:：](\d{2})|点(?:(半)|(\d{1,2})分?)?)\s*(出发|开始|结束|返回)/g,
      (match, period, h, m, half, spoken, verb) => {
        let hour = Number(h);
        if (["下午", "晚上"].includes(period) && hour < 12) hour += 12;
        const minute = Number(m || spoken || (half ? 30 : 0));
        if (hour > 23 || minute > 59) return match;
        const value = String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
        if (["出发", "开始"].includes(verb)) departure = value;
        else targetEnd = value;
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
    const selectedCity = resolveCity(text, marked.hits, aliases, city);
    if (selectedCity === null) return { error: "这句话里有不同城市，先选一座城市来找地点" };

    const replaceMarkers = (segment) => segment.replace(placeMarker, (_, index) => {
      const { options } = marked.hits[Number(index)];
      return (options.find((option) => option.city === selectedCity) || options[0]).name;
    });
    const cleanTarget = (part) => clean(part, aliases, selectedCity);
    const looksPublic = (part) => {
      if (part && /^\uE000\d+\uE001$/.test(part)) return true;
      const name = replaceMarkers(part);
      const nearby = /^(.*?)附近(?:的)?(.+)$/.exec(name);
      if (nearby) return venueName(nearby[1].trim()) && venueName(nearby[2].trim());
      return venueName(name);
    };
    const delimiters = /[,、;。！？!?\u2192]|->|(?:然后|随后|接着)(?:再)?|再(?=\s*(?:去|到|找|逛|参观))|还要|最后|出发/g;
    const pieces = text.split(delimiters).flatMap((fragment) => {
      const connected = splitConnections(fragment, (part) => {
        const name = cleanTarget(part);
        return looksPublic(name) || (selectedCity && /从/.test(part) && shortPlace(name));
      });
      ordered ||= connected.length > 1;
      return connected.flatMap((piece) => splitConjunctions(piece, cleanTarget, looksPublic));
    });
    const names = pieces.flatMap((part) => {
      const name = cleanTarget(part);
      const shortDestination = ordered && selectedCity && /(?:从|去|逛|参观|到|至|往|途经)/.test(part) && shortPlace(name);
      return looksPublic(name) || name === lodging || shortDestination ? [replaceMarkers(name)] : [];
    });
    const targets = [...new Set([lodging, ...names.map(publicQuery)].filter(Boolean))];
    const routeRequested = ordered || days > 1 && (!rangeDays || targets.length > 1) ||
      /路线|行程|怎么走|依次|途经/.test(text);
    if (targets.length > maxTargets) return { error: "一次最多找 12 个地点，可以把剩下的另写一条" };
    if (!targets.length) return { error: "没找到明确的公开地点，可以写全名，例如上海图书馆" };
    if (!selectedCity) return { error: "先告诉我在哪座城市，再找这些地点" };
    if (routeRequested && targets.length < 2) return { error: "再说一个公开地点，就能一起排路线" };
    return {
      city: selectedCity, date: dates.values().next().value || "", mode: drives ? "drive" : transit ? "transit" : "walk",
      intent: targets.length > 1 && (routeRequested || drives || walks || transit) ? "route" : "search", targets,
      ...(days ? { days, keepOrder: ordered } : {}),
      ...(lodging ? { lodging } : {}),
      ...(departure ? { departure } : {}),
      ...(targetEnd ? { targetEnd } : {}),
    };
  }

  function answer(value, { city = "", cities = [], events = [], today = "", publicWorks = [] } = {}) {
    const raw = normalize(value);
    if (!raw || raw.length > 640 || containsPrivate(raw)) return null;
    const range = raw.matchAll(dateRange).next().value;
    const undated = range ? raw.replace(range[0], " ") : raw;
    if (sequence.test(undated)) return null;
    const isQuestion = /[?？]|[吗么]$|怎么|如何|哪些|有没有|有啥|有什么|几点|几号|星期几|是否|哪儿|哪里|在哪|多久|能不能|什么时候/.test(raw);
    const topics = cityAliases(city, cities, events);
    const selectedCity = resolveCity(undated, [], topics, city);
    const date = raw.match(dateTokens)?.[0];
    const day = date ? parseDate(date, today) : "";
    const links = [];
    const show = (title, message, extra) => ({ title, message, ...extra });
    if (/^(你好|您好|嗨|hi|hello)[!！。\s]*$/i.test(raw) || /你(?:是|会|能做|怎么用)|(?:助手|地图).{0,6}(?:怎么用|能做|有什么用)/.test(raw))
      return show("我可以帮你找活动和地点", "可以问某个城市哪天有活动、场馆在哪儿，也可以告诉我想去哪几站。我会让你先确认地点，再加入行程。");
    if (/^(?:怎么|如何).{0,8}(?:使用|更新|刷新|收藏|加入|添加|保存|调整|导出|看|打开|返回)/.test(raw)) {
      if (/更新|刷新/.test(raw))
        return show("更新活动", "打开左侧活动列表，点列表标题旁的「更新」。检查过程中可以继续浏览地图，进度显示在列表上方。");
      if (/收藏|加入|添加|保存|调整|导出/.test(raw))
        return show("管理行程", "从活动或场馆详情点「加入行程」，再到「分日行程」里选日期、调整站点顺序和出行方式。");
      if (/返回|详情/.test(raw))
        return show("返回活动列表", "从点位详情点顶部的返回按钮，可以回到刚才那组搜索结果。");
    }
    if (day && /几号|哪一?天|星期几|周几|什么日期/.test(raw)) {
      const format = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long", timeZone: "UTC" });
      return show(format.format(new Date(day + "T00:00:00Z")), "可以在活动日历里查看这一天的安排。", {
        links: [{ title: "看当天日历", href: "#/calendar?date=" + day }],
      });
    }
    if ((isQuestion || /帮我(?:查|找|看看)/.test(raw)) && /活动|快闪|漫展|联动|展映|观影会/.test(raw)) {
      if (selectedCity === null) return show("想查哪座城市？", "可以先说一座城市，也可以在活动地图里查看全部城市。");
      const firstDay = range ? parseDate(range[1], today) : "";
      const lastDay = range ? parseDate(range[2], today) : "";
      if (range && (!firstDay || !lastDay || lastDay < firstDay)) {
        return show("核对活动日期", "请把较早日期放在前面，例如 12月5日到12月7日。");
      }
      const work = publicWorks.find((item) => item.id !== "general" &&
        [item.title, ...(item.aliases || [])].some((name) => name && raw.includes(name)));
      const week = !range && !day && /(?:下个?|这个|这|本)(?:周|星期|礼拜)/.exec(raw)?.[0];
      let topic = undated.replace(dateTokens, "").replace(week || "", "").trim();
      for (const [alias, name] of topics) {
        if (name === selectedCity) topic = topic.replaceAll(alias, "");
      }
      const category = /快闪|漫展|联动|展映|观影会/.exec(raw)?.[0] || "";
      topic = topic.replace(/[?？!！。吗呢呀\s]+$/g, "")
        .replace(/(?:请问|想知道|帮我看看|帮我查|有没有|有什么|有哪些|有啥|哪儿有|哪里有|最近|近期|现在|正在|目前|还有|相关|线下|二次元|动漫|动画)/g, "")
        .replace(/^(?:[\s,;、。]|从|在|有|办)+|[\s,;、。]+$/g, "")
        .replace(/(?:的|有)?(?:活动|快闪|漫展|联动|展映|观影会)+$/, "")
        .replace(/(?:的|有|办|了)\s*$/g, "");
      const term = work?.title || raw.match(/《([^》]{2,40})》/)?.[1] || publicQuery(topic) || category;
      const offsetDate = (value, offset) => new Date(Date.parse(value + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
      const scopeDay = firstDay || day || (week && today ? offsetDate(window.RoamCalendarModel.weekStart(today), week.startsWith("下") ? 7 : 0) : "") ||
        (/现在|正在|目前/.test(raw) ? today : "");
      const matching = (event) => (!selectedCity || event.city === selectedCity) &&
        !window.RoamCalendarModel.eventChange(event) &&
        (!term || [event.title, event.type, event.workTitle, event.venue].some((field) => field?.includes(term)) || (work && event.work === work.id));
      const weekend = !range && day && date.endsWith("末");
      const end = lastDay || (scopeDay && (weekend || week) ? offsetDate(scopeDay, weekend ? 1 : 6) : scopeDay);
      const scope = events.filter(matching);
      const soon = scope.filter((event) => scopeDay ? event.start <= end && event.end >= scopeDay : event.end >= today)
        .sort((left, right) => left.start.localeCompare(right.start));
      const previous = scope.filter((event) => event.end < (scopeDay || today))
        .sort((left, right) => right.end.localeCompare(left.end));
      const title = (selectedCity || "所有城市") + (range ? "活动" : week ? week.startsWith("下") ? "下周活动" : "本周活动"
        : scopeDay ? weekend ? "周末活动" : "当日活动" : "近期活动");
      const rows = (soon.length ? soon : previous).slice(0, 3);
      for (const item of rows) links.push({
        title: item.title, detail: [item.venue, item.start === item.end ? item.start : item.start + " 至 " + item.end].filter(Boolean).join(" · "),
        href: "#/map?event=" + encodeURIComponent(item.id),
      });
      const filters = new URLSearchParams({ city: selectedCity || "all" });
      if (work) filters.set("work", work.id);
      else if (term) filters.set("q", term);
      if (scopeDay && (!range || firstDay === lastDay) && !weekend && !week && soon.length) filters.set("date", scopeDay);
      const dateLabel = range ? firstDay + " 至 " + lastDay + "。" : "";
      return show(title, dateLabel + (soon.length ? `目录中有 ${soon.length} 场符合条件的活动。`
        : previous.length ? "这段时间暂未收录符合条件的活动。这里是往期记录。"
        : "目录里暂时没有符合条件的记录。可以去活动列表查公开公告。"), {
        links, action: { title: "查看活动列表", href: "#/map?" + filters },
      });
    }
    if (isQuestion && /(?:公交|地铁|骑行|步行|驾车|打车|交通).{0,12}(?:合适|方便|多久|省时|能|可以|怎么)|(?:怎么|怎样|如何|能不能).{0,10}(?:公交|地铁|骑行|步行|驾车|打车|交通)/.test(raw)) {
      return show("选择出行方式", "先定好起点和终点。行程可以查询百度地图的步行、公交地铁和驾车用时。长距离可以先看看换乘方案。");
    }
    const nearby = /^(.*?)(?:附近|周边)\s*(?:的)?\s*(?:有哪些|有什么|有没有|有啥|找一下|找)\s*(.+?)[?？。吗呢呀\s]*$/.exec(raw);
    if (nearby) {
      const anchor = publicQuery(clean(nearby[1], topics, selectedCity));
      const category = publicQuery(nearby[2]);
      if (anchor && category && placeEnd.test(category)) {
        if (!selectedCity) return show("想查哪座城市？", "先告诉我在哪座城市，再查这个地点附近。");
        const target = publicQuery(anchor + "附近的" + category);
        if (target) return show(anchor + "附近", "可以用百度地图查看周边的公开地点。", {
          searches: [{ city: selectedCity, name: target, label: "附近" + category, date: day }],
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

  window.RoamMapLanguage = { parse, answer, publicQuery, orderPlaces, needsPlaceChoice };
})();
