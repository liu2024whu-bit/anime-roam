/* 把公开活动快照归并为地图和月历共用的数据；不把高德坐标当百度坐标。 */
(() => {
  const Model = window.RoamCalendarModel;
  const wuhanCommerce = {
    sourceId: "wuhan-commerce", prefix: "venue-wuhan-", sourceName: "武汉市商务局", city: "武汉市",
    articleURL: /^https:\/\/sw\.wuhan\.gov\.cn\/xwdt\/gzdt\/20\d{4}\/t20\d{6}_\d+\.shtml$/,
  };
  const guangzhouExhibitions = {
    sourceId: "guangzhou-exhibitions", prefix: "venue-guangzhou-", sourceName: "广州市会展业公共服务平台", city: "广州市", district: "海珠区",
    articleURL: /^https:\/\/www\.mice-gz\.org\/(?:hz\/)?a\/48\/\d{12,20}\.html$/,
  };
  const beijingPerformances = {
    sourceId: "beijing-performances", prefix: "venue-beijing-", sourceName: "北京市文化和旅游局", city: "北京市",
    url: "https://whlyj.beijing.gov.cn/ggfw/wh/202009/t20200904_1997492.html",
  };
  const guangzhouCulture = {
    city: "广州市", sourceName: "广州市文化广电旅游局",
    url: "https://wglj.gz.gov.cn/ggfw/wh/whcgylb/content/post_10276258.html",
  };
  const scheduleVenues = [
    { id: "necc-shanghai", prefix: "venue-necc-", name: "国家会展中心（上海）", city: "上海市", district: "青浦区",
      address: "上海市青浦区崧泽大道333号", url: "https://www.neccsh.com/cecsh/exhibitioninfo/exhibitionlist.jspx",
      aliases: ["国家会展中心", "国家会展中心上海", "上海国家会展中心"] },
    { id: "szcec-futian", prefix: "venue-szcec-", name: "深圳会展中心（福田）", city: "深圳市", district: "福田区",
      address: "深圳市福田区福华三路111号", url: "https://www.szcec.com/szcec/cn-schedule/zl/index.html",
      aliases: ["深圳会展中心", "深圳会展中心福田", "福田会展中心"] },
    { ...wuhanCommerce, id: "wuhan-expo", name: "武汉国际博览中心", district: "汉阳区",
      address: "武汉市汉阳区鹦鹉大道619号", aliases: ["武汉国际博览中心"] },
    { ...wuhanCommerce, id: "wuhan-optics-expo", name: "中国光谷科技会展中心", district: "洪山区",
      address: "武汉市东湖新技术开发区高新大道787号", aliases: ["中国光谷科技会展中心", "武汉中国光谷科技会展中心"] },
    { ...wuhanCommerce, id: "wuhan-culture-expo", name: "中国（武汉）文化博览中心", district: "东西湖区",
      address: "武汉市东西湖区宏图路8号", aliases: ["中国武汉文化博览中心", "武汉客厅中国文化博览中心", "中国文化博览中心武汉客厅"] },
    { ...guangzhouExhibitions, id: "guangzhou-poly-expo", name: "保利世贸博览馆",
      address: "广州市海珠区新港东路1000号", aliases: ["保利世贸博览馆", "琶洲保利世贸博览馆", "广州琶洲保利世贸博览馆", "广州保利世贸博览馆"] },
    { ...guangzhouExhibitions, id: "guangzhou-haizhu-expo", name: "海珠国际会展中心",
      address: "广州市海珠区新港东路630-638号", aliases: ["海珠国际会展中心", "广州海珠国际会展中心", "南丰国际会展中心"] },
    { ...guangzhouExhibitions, id: "guangzhou-lic-expo", name: "灵感创新展馆",
      address: "广州市海珠区新港东路628号", aliases: ["灵感创新展馆", "广州灵感创新馆", "lic灵感创新展馆", "灵感创新馆"] },
    { ...beijingPerformances, id: "beijing-zhongshan-hall", name: "中山公园音乐堂", district: "东城区",
      address: "北京市东城区中山公园内", aliases: ["中山公园音乐堂", "北京中山公园音乐堂", "北京中山音乐堂"] },
    { ...beijingPerformances, id: "beijing-wukesong-concert", name: "五棵松爱乐汇艺术空间都市音乐厅", district: "海淀区",
      address: "北京市海淀区复兴路69号五棵松万达广场6层", aliases: ["五棵松爱乐汇艺术空间都市音乐厅", "爱乐汇五棵松剧场都市音乐厅"] },
    { ...beijingPerformances, id: "beijing-tiantan-theatre", name: "天坛南门剧场", district: "东城区",
      address: "北京市东城区永定门内东大街中里1号", aliases: ["天坛南门剧场", "天坛市民文化活动中心天坛南门剧场"] },
  ];
  const publicVenues = [
    { id: "shanghai-museum-square", city: "上海市", district: "黄浦区", name: "上海博物馆（人民广场馆）",
      address: "上海市黄浦区人民大道201号", url: "https://www.shanghaimuseum.net/mu/frontend/pg/service/visit-west", sourceName: "上海博物馆",
      aliases: ["上海博物馆人民广场馆", "上海博物馆人民广场", "上博人民广场馆"], group: "上海博物馆" },
    { id: "shanghai-museum-east", city: "上海市", district: "浦东新区", name: "上海博物馆（东馆）",
      address: "上海市浦东新区世纪大道1952号", url: "https://www.shanghaimuseum.net/mu/frontend/pg/service/visit-east", sourceName: "上海博物馆",
      aliases: ["上海博物馆东馆", "上博东馆"], group: "上海博物馆" },
    { id: "shanghai-science", city: "上海市", district: "浦东新区", name: "上海科技馆",
      address: "上海市浦东新区世纪大道2000号", url: "https://www.sstm.org.cn/visit/temporaryExhibit", sourceName: "上海科技馆",
      aliases: ["上海科技馆", "上海科技馆主馆"] },
    { id: "nanjing-south-railway", city: "南京市", district: "雨花台区", name: "南京南站", poiKind: "transport",
      address: "南京市雨花台区玉兰路98号", url: "https://szb.njxzc.edu.cn/aa/2f/c8296a109103/page.htm", sourceName: "南京晓庄学院",
      aliases: ["南京南站", "南京火车南站", "南京南火车站", "南京高铁南站"] },
    { id: "hangzhou-east-railway", city: "杭州市", district: "上城区", name: "杭州东站", poiKind: "transport",
      address: "杭州市上城区全福桥路2号", url: "https://zjnews.zjol.com.cn/zjnews/202303/t20230317_25535549.shtml", sourceName: "浙江在线",
      aliases: ["杭州东站", "杭州火车东站", "杭州铁路东站"] },
    { id: "hangzhou-ccam", city: "杭州市", district: "滨江区", name: "中国动漫博物馆",
      address: "杭州市滨江区白马湖路375号", url: "https://ccam.hzxcw.gov.cn/", sourceName: "中国动漫博物馆",
      aliases: ["中国动漫博物馆", "杭州中国动漫博物馆"] },
    { id: "hangzhou-baima-expo", city: "杭州市", district: "滨江区", name: "白马湖国际会展中心",
      address: "杭州市滨江区长江路336号", url: "https://www.cicaf.com/pdf/20210827.pdf#page=5", sourceName: "中国国际动漫节",
      aliases: ["白马湖国际会展中心", "杭州白马湖国际会展中心", "白马湖动漫广场会展中心", "白马湖会展中心"] },
    { id: "wuhan-hubei-museum", city: "武汉市", district: "武昌区", name: "湖北省博物馆",
      address: "武汉市武昌区东湖路160号", url: "https://www.hbww.org.cn/bwgzc/p/8026.html", sourceName: "湖北省博物馆",
      aliases: ["湖北省博物馆", "湖北博物馆"] },
    { id: "wuhan-university-main", city: "武汉市", district: "武昌区", name: "武汉大学文理学部",
      address: "武汉市武昌区八一路299号", url: "https://www.whu.edu.cn/xxgk/wdzc.htm", sourceName: "武汉大学",
      aliases: ["武汉大学文理学部", "武大文理学部"] },
    { id: "nanjing-international-expo", city: "南京市", district: "建邺区", name: "南京国际博览中心",
      address: "南京市建邺区江东中路300号", url: "https://shows.nanjingexpo.com.cn/home/index/about", sourceName: "南京国际博览中心官网",
      aliases: ["南京国际博览中心", "南京国博中心"] },
    { ...guangzhouCulture, id: "guangdong-museum", district: "天河区", name: "广东省博物馆",
      address: "广州市天河区珠江东路2号", aliases: ["广东省博物馆", "广东博物馆", "广东省博物馆新馆"] },
    { ...guangzhouCulture, id: "nanyue-king-tomb", district: "越秀区", name: "南越王博物院（王墓展区）",
      address: "广州市越秀区解放北路867号", aliases: ["南越王博物院王墓展区", "南越王博物馆王墓展区", "南越王墓博物馆"], group: "南越王博物院" },
    { ...guangzhouCulture, id: "nanyue-king-palace", district: "越秀区", name: "南越王博物院（王宫展区）",
      address: "广州市越秀区中山四路316号", aliases: ["南越王博物院王宫展区", "南越王博物馆王宫展区", "南越王宫博物馆"], group: "南越王博物院" },
  ];
  const venuesById = new Map(scheduleVenues.map(venue => [venue.id, venue]));
  const text = (value, max = 200) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";
  function sourceLocation(value) {
    if (value?.type !== "GD" || typeof value.coor !== "string") return null;
    const coordinates = value.coor.split(",").map(Number);
    if (coordinates.length !== 2) return null;
    const [lng, lat] = coordinates;
    if (
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lng < 73 ||
      lng > 136 ||
      lat < 17 ||
      lat > 54
    )
      return null;
    return { system: "GCJ02", lng, lat };
  }
  function normalize(raw, cities) {
    const projectId = raw.projectId;
    if (
      raw.sourceId !== "bilibili-show" ||
      !Number.isSafeInteger(projectId) ||
      projectId <= 0
    )
      return null;
    let url;
    try {
      url = new URL(raw.url);
    } catch {
      return null;
    }
    if (
      url.protocol !== "https:" ||
      url.hostname !== "show.bilibili.com" ||
      url.pathname !== "/platform/detail.html" ||
      url.searchParams.get("id") !== String(projectId)
    )
      return null;
    const start = raw.eventStart,
      end = raw.eventEnd;
    if (!Model.validDate(start) || !Model.validDate(end) || start > end)
      return null;
    const title = text(raw.title, 180),
      originalCity = text(raw.city, 50),
      venue = text(raw.venue, 160);
    if (!title || !originalCity || !venue || /线上|線上|online/i.test(venue))
      return null;
    const cityInfo = cities.get(originalCity.replace(/[市县]$/, ""));
    const inferred = /火影|NARUTO/i.test(title)
      ? "naruto"
      : /鬼灭|鬼滅/i.test(title)
        ? "kimetsu"
        : /罗小黑|羅小黑/.test(title)
          ? "hei"
          : /时光代理人|時光代理人/.test(title)
            ? "linkclick"
            : /斗破苍穹|鬥破蒼穹|双帝之战|雙帝之戰/.test(title) ? "btth" : "general";
    const work = ["naruto", "kimetsu", "hei", "linkclick", "btth"].includes(raw.work) ? raw.work : inferred;
    return {
      id: `bilibili-show-${projectId}`,
      work,
      workTitle:
        work === "general"
          ? raw.category === "联名主题店"
            ? "动漫联名"
            : "动漫活动"
          : null,
      title,
      type: text(raw.category, 50) || "动漫活动",
      city: cityInfo?.city || originalCity,
      country: cityInfo?.country || "",
      venue,
      address: text(raw.address || raw.venueAddressText, 240) || venue,
      start,
      end,
      source: url.href,
      sourceName: "哔哩哔哩会员购",
      sourceType: "public-ticket-directory",
      live: true,
      detailVerified: Boolean(raw.detailVerified),
      detailVerifiedAt: text(raw.detailVerifiedAt, 80),
      detailStale: Boolean(raw.detailStale),
      startTime: text(raw.sourceStartTime, 19),
      endTime: text(raw.sourceEndTime, 19),
      fetchedAt: text(raw.fetchedAt, 80),
      sourceLocation: sourceLocation(raw.sourceCoordinate),
    };
  }
  const validScheduleId = (venue, id) => typeof id === "string" && id.startsWith(venue.prefix) &&
    /^[a-f0-9]{18}$/.test(id.slice(venue.prefix.length));
  const sourceMatches = (venue, url) => typeof url === "string" &&
    (venue.url ? url === venue.url : venue.articleURL.test(url));
  function decodeSchedule(raw) {
    const venue = venuesById.get(raw?.venueId || raw?.sourceId);
    if (!venue || raw.sourceId !== (venue.sourceId || venue.id) ||
        !validScheduleId(venue, raw.id) || !sourceMatches(venue, raw.url)) return null;
    const start = raw.eventStart, end = raw.eventEnd, title = text(raw.title, 160);
    if (!title || !Model.validDate(start) || !Model.validDate(end) || start > end) return null;
    return { venue, title, start, end };
  }
  function scheduleEvent(raw, location = null) {
    const fields = decodeSchedule(raw);
    if (!fields) return null;
    const { venue, title, start, end } = fields;
    const sessions = Model.sessionTimes({ start, end, venueSchedule: raw });
    const previous = (Array.isArray(raw.previousSchedules) ? raw.previousSchedules.slice(0, 3) : []).flatMap(row => {
      const earlier = decodeSchedule(row);
      if (!earlier || row.id === raw.id || row.sourceId !== raw.sourceId || row.url === raw.url ||
          earlier.venue.city !== venue.city || compact(earlier.title) !== compact(title)) return [];
      return [{ id: row.id, sourceId: row.sourceId, venueId: earlier.venue.id, url: row.url,
        title: earlier.title, eventStart: earlier.start, eventEnd: earlier.end, venue: earlier.venue.name }];
    });
    return {
      id: raw.id, work: "general", title, type: sessions.length ? "演出" : /同人/.test(title) ? "同人展" : "动漫展",
      city: venue.city, country: "中国",
      venue: venue.name, address: venue.address, start, end, live: true, detailVerified: true,
      source: raw.url, sourceName: venue.sourceName || venue.name, sourceType: "venue-schedule",
      venueSchedule: { id: raw.id, source: raw.url, sourceId: raw.sourceId, venueId: venue.id,
        sourceName: venue.sourceName || venue.name, hall: text(raw.hall, 100), checkedAt: text(raw.fetchedAt, 60),
        ...(sessions.length ? { sessionTimes: sessions } : {}), previous },
      detailVerifiedAt: text(raw.fetchedAt, 60), sourceLocation: location,
    };
  }
  const cityName = value => text(value).replace(/市$/, "");
  function knownVenue(event) {
    const schedule = event?.venueSchedule;
    if (!schedule) return null;
    const venue = venuesById.get(schedule.venueId) ||
      scheduleVenues.find(item => !item.sourceId && item.url && item.url === schedule.source);
    return venue && sourceMatches(venue, schedule.source) && validScheduleId(venue, schedule.id) &&
      cityName(event.city) === cityName(venue.city) ? venue : null;
  }
  const compact = value => text(value).normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  function numberedStreet(address) {
    const normalized = text(address, 240).normalize("NFKC").replace(/\s+/g, "").replace(/[‐‑‒–—−~至]/gu, "-");
    const numbered = normalized.match(/[\p{L}]+(?:路|街|巷|道)\d+(?:-\d+|弄\d+)?号/u);
    return numbered ? numbered[0].split(/省|市|区|县|街道/u).at(-1) : "";
  }
  function addressDistrict(address) {
    const district = text(address).replace(/\s+/gu, "").replace(/^[\p{L}]{2,8}?省/u, "").replace(/^[\p{L}]{2,8}?市/u, "")
      .match(/^[\p{L}]{2,10}?(?:区|县)/u)?.[0] || "";
    return /(?:街|展|景|园|片|商)区$/u.test(district) ? "" : district;
  }
  // 楼层、展位可不同。只有同城、同名、门牌一致的公开记录才能共用坐标。
  function withVenueLocations(events) {
    const positions = new Map(), missing = [];
    for (const event of events.values()) {
      if (event.local || event.place || !event.city || !event.venue || !/^https:\/\//.test(event.source) ||
          (event.country && event.country !== "中国") || event.detailStale || Model.eventChange(event) ||
          !(event.live ? event.detailVerified : event.verified)) continue;
      const street = numberedStreet(event.address);
      if (!street) continue;
      const key = JSON.stringify([cityName(event.city), compact(event.venue), street]);
      const loc = event.sourceLocation;
      if (!loc) {
        missing.push([key, event]);
        continue;
      }
      if (loc.system !== "GCJ02" || ![loc.lng, loc.lat].every(Number.isFinite) ||
          loc.lng < 73 || loc.lng > 136 || loc.lat < 17 || loc.lat > 54) continue;
      const other = positions.get(key)?.sourceLocation;
      if (!positions.has(key)) positions.set(key, event);
      else if (other && (loc.lng !== other.lng || loc.lat !== other.lat)) positions.set(key, null);
    }
    for (const [key, event] of missing) {
      const donor = positions.get(key);
      if (!donor) continue;
      const district = addressDistrict(event.address), other = addressDistrict(donor.address);
      if (district && other && district !== other) continue;
      events.set(event.id, { ...event, sourceLocation: donor.sourceLocation, locationSource: donor.source });
    }
    return [...events.values()];
  }
  function matchesVenueName(venue, value) {
    const label = compact(value), names = venue.aliases || [compact(venue.name)];
    const city = compact(cityName(venue.city));
    return names.includes(label) || Boolean(city && label.startsWith(city) &&
      names.includes(label.slice(city.length).replace(/^市/u, "")));
  }
  function referenceVenue(city, name) {
    const match = (venue) => cityName(venue.city) === cityName(city) && matchesVenueName(venue, name);
    return scheduleVenues.find(match) || publicVenues.find(match);
  }
  function referenceVenues(city, name) {
    const exact = referenceVenue(city, name);
    if (exact) return [exact];
    const label = compact(name);
    return publicVenues.filter(venue => venue.group && cityName(venue.city) === cityName(city) &&
      matchesVenueName({ name: venue.group, city: venue.city }, label));
  }
  function venueForCampus(item) {
    const city = cityName(item?.city), venueName = compact(item?.venue);
    const withoutHall = venueName.replace(/(?:[a-z]\d{0,2}|\d{1,2}|[一二三四五六七八九十]+)(?:号?[馆厅])$/, "");
    return scheduleVenues.find(venue => cityName(venue.city) === city &&
      (venue.aliases.includes(venueName) || venue.aliases.includes(withoutHall)));
  }
  function occurrenceKey(item) {
    const city = cityName(item.city);
    if (!city || !Model.validDate(item.start) || !Model.validDate(item.end)) return "";
    const withoutCity = (name) => name.startsWith(city + "市") ? name.slice(city.length + 1)
      : name.startsWith(city) ? name.slice(city.length) : name;
    const original = withoutCity(compact(item.title));
    const year = item.start.slice(0, 4);
    const title = original.startsWith(year)
      ? withoutCity(original.slice(4).replace(/^年/, "")) : original;
    const edition = /^(第[〇零一二三四五六七八九十百两\d]+届)/.exec(title)?.[1];
    const name = edition ? edition + withoutCity(title.slice(edition.length)) : title
      .replace(/((?:音乐|演奏|演唱)会)(?:20\d{2}年?)?(?:全国)?巡演收官站$/, "$1");
    return name ? [city, item.start, item.end, name].join("|") : "";
  }
  function scheduleKey(item) {
    const venue = venueForCampus(item);
    const occurrence = venue && occurrenceKey(item);
    return occurrence ? venue.id + "|" + occurrence : "";
  }
  function samePublishedSchedule(ticket, previous) {
    if (!previous?.venueSchedule) return false;
    const key = scheduleKey(ticket);
    if (key && key === scheduleKey(previous)) return true;
    return Boolean(Model.sessionTimes(previous).length &&
      !Model.eventChange(previous) && !Model.eventChange(ticket) &&
      occurrenceKey(ticket) === occurrenceKey(previous) &&
      compact(ticket.venue) === compact(previous.venue) &&
      Model.canonical(ticket.source) === Model.canonical(previous.source));
  }
  function earlierVenueMatches(ticket, official) {
    if (ticket?.sourceType !== "public-ticket-directory" || !official?.venueSchedule?.previous?.length ||
        occurrenceKey(ticket) !== occurrenceKey(official)) return false;
    const campus = venueForCampus(ticket);
    if (!campus || !official.venueSchedule.previous.some(record => record.venueId === campus.id)) return false;
    const address = compact(ticket.address);
    return !ticket.detailVerified || ticket.detailStale || (address.length >= 5 && compact(official.address).endsWith(address));
  }
  function withScheduledVenue(ticket, schedule) {
    return { ...ticket, venue: schedule.venue, address: schedule.address, country: schedule.country, verified: true,
      sourceLocation: schedule.sourceLocation, venueSchedule: schedule.venueSchedule };
  }

  const checkedAt = (item) => Date.parse(item?.detailVerifiedAt || item?.fetchedAt || "");

  function merge(seed, items = [], schedules = []) {
    const cities = new Map(
      seed.map((item) => [
        item.city?.replace(/[市县]$/, ""),
        { city: item.city, country: item.country },
      ]),
    );
    // 目录变化后重新核对同址来源，避免旧位置通过收藏或上一次搜索留存。
    const events = new Map(seed.map((item) => {
      if (!item.locationSource) return [item.id, item];
      const { locationSource, ...original } = item;
      return [item.id, { ...original, sourceLocation: null }];
    }));
    for (const raw of Array.isArray(items) ? items : []) {
      if (!raw || typeof raw !== "object") continue;
      let item = normalize(raw, cities);
      if (!item) continue;
      const previous = events.get(item.id);
      if (previous?.detailVerified && !previous.detailStale &&
          (!item.detailVerified || (checkedAt(item) || 0) < (checkedAt(previous) || 0))) continue;
      if (previous?.verified && Model.eventChange(previous) && !Model.eventChange(item) &&
          !(item.detailVerified && checkedAt(item) > checkedAt(previous))) continue;
      const verifiedOccurrence = previous?.verified && occurrenceKey(previous);
      if (verifiedOccurrence && verifiedOccurrence === occurrenceKey(item)) {
        if (item.work === "general" && previous.work) item.work = previous.work;
        if (previous.workTitle) item.workTitle = previous.workTitle;
        if (Array.isArray(previous.keywords)) item.keywords = previous.keywords;
      }
      if (samePublishedSchedule(item, previous)) {
        item.venueSchedule = previous.venueSchedule;
        item.country ||= previous.country;
        if (item.address === item.venue && previous.address) item.address = previous.address;
        item.verified = true;
      }
      else if (earlierVenueMatches(item, previous)) item = withScheduledVenue(item, previous);
      events.set(item.id, item);
    }
    if (Array.isArray(schedules) && schedules.length) {
      const positions = new Map();
      for (const item of events.values()) {
        if (!(item.detailVerified || item.verified) || item.detailStale || Model.eventChange(item) ||
            item.sourceLocation?.system !== "GCJ02") continue;
        const venue = venueForCampus(item);
        if (venue && !positions.has(venue.id)) positions.set(venue.id, item.sourceLocation);
      }
      for (const raw of schedules) {
        const item = scheduleEvent(raw, positions.get(raw?.venueId || raw?.sourceId));
        if (item) events.set(item.id, item);
      }
    }
    const campusEvents = new Map();
    for (const item of events.values()) {
      const key = scheduleKey(item);
      if (key && item.sourceType !== "venue-schedule" && !campusEvents.has(key))
        campusEvents.set(key, item);
    }
    for (const item of events.values()) {
      if (item.sourceType !== "venue-schedule") continue;
      for (const older of item.venueSchedule?.previous || []) {
        if (events.get(older.id)?.sourceType === "venue-schedule") events.delete(older.id);
      }
      let existing = campusEvents.get(scheduleKey(item));
      if (!existing && item.venueSchedule?.previous?.length) {
        const occurrence = occurrenceKey(item);
        const matches = new Set(item.venueSchedule.previous
          .map(row => campusEvents.get(row.venueId + "|" + occurrence))
          .filter(ticket => earlierVenueMatches(ticket, item)));
        if (matches.size === 1) [existing] = matches;
      }
      if (!existing) continue;
      // The ticket or curated detail stays primary. The schedule ID remains usable in saved plans and links.
      events.set(existing.id, earlierVenueMatches(existing, item) ? withScheduledVenue(existing, item) : {
        ...existing, verified: true, venueSchedule: item.venueSchedule, country: existing.country || item.country,
        sourceLocation: existing.sourceLocation || item.sourceLocation,
      });
      events.delete(item.id);
    }
    return withVenueLocations(events);
  }
  function announcement(raw) {
    if (!raw || raw.status !== "ready" || !/^notice-[a-f0-9]{18}$/.test(raw.id) ||
        !/^[a-f0-9]{14}$/.test(raw.announcementId) || !Model.validDate(raw.start) ||
        !Model.validDate(raw.end) || raw.start > raw.end) return null;
    const city = text(raw.city, 50), venue = text(raw.venue, 120), title = text(raw.title, 160);
    let origin;
    try {
      origin = new URL(raw.source);
    } catch {
      return null;
    }
    if (!title || !city || !venue || origin.protocol !== "https:") return null;
    const evidence = (Array.isArray(raw.evidence) ? raw.evidence : []).slice(0, 5)
      .map((item) => ({ field: text(item?.field, 20), text: text(item?.text, 150) }))
      .filter((item) => item.field && item.text);
    if (!evidence.length) return null;
    return {
      id: raw.id,
      noticeId: raw.id,
      announcementId: raw.announcementId,
      work: text(raw.work, 30) || "general",
      title,
      city,
      country: text(raw.country, 25),
      venue,
      address: venue,
      start: raw.start,
      end: raw.end,
      type: /快闪|pop[ -]?up/i.test(title) ? "主题快闪" : "官方公告活动",
      source: origin.href,
      sourceName: text(raw.sourceName, 90) || "公开公告",
      sourceType: "official-announcement",
      evidence,
      verified: true,
    };
  }
  function sharedRecords(snapshot, lookup) {
    const key = row => row?.sourceId === "bilibili-show" ? row.projectId : row?.id;
    const extras = new Map((Array.isArray(lookup) ? lookup : []).filter(row => key(row)).map(row => [key(row), row]));
    const records = (Array.isArray(snapshot) ? snapshot : []).map(row => {
      const online = extras.get(key(row));
      extras.delete(key(row));
      if (row?.detailVerified && !row.detailStale && !online?.detailVerified) return row;
      return checkedAt(online) > checkedAt(row) ? online : row;
    });
    return [...records, ...extras.values()];
  }

  function fromSnapshot(seed, snapshot = {}, lookup) {
    const events = lookup
      ? merge(seed, sharedRecords(snapshot.items, lookup.items), sharedRecords(snapshot.venueSchedules, lookup.schedules))
      : merge(seed, snapshot.items, snapshot.venueSchedules);
    const rows = Array.isArray(snapshot.announcementEvents) ? snapshot.announcementEvents : [];
    for (const raw of rows) {
      const event = announcement(raw);
      if (!event) continue;
      const index = events.findIndex((item) => item.id === event.id ||
        (item.city === event.city && item.start === event.start && item.end === event.end &&
          item.venue === event.venue && Model.canonical(item.source) === Model.canonical(event.source)));
      if (index < 0) events.push(event);
      else events[index] = { ...event, ...events[index], noticeId: event.id,
        announcementId: event.announcementId, evidence: event.evidence };
    }
    return events;
  }
  function find(events, id) {
    return id ? events.find((event) => event.id === id || event.noticeId === id || event.venueSchedule?.id === id) ||
      events.find((event) => event.venueSchedule?.previous?.some(row => row.id === id)) : undefined;
  }
  function restore(seed, records) {
    const stored = (Array.isArray(records) ? records : []).slice(0, 100);
    const raw = stored
      .flatMap((record) => {
        if (!record || typeof record !== "object") return [];
        const match = /^bilibili-show-(\d+)$/.exec(record.id);
        if (!match) return [];
        return [
          {
            sourceId: "bilibili-show",
            projectId: Number(match[1]),
            url: record.source,
            title: record.title,
            city: record.city,
            venue: record.venue,
            address: record.address,
            category: record.type,
            eventStart: record.start,
            eventEnd: record.end,
            detailVerified: record.detailVerified,
            detailVerifiedAt: record.detailVerifiedAt,
            detailStale: record.detailStale,
            sourceStartTime: record.startTime,
            sourceEndTime: record.endTime,
            fetchedAt: record.fetchedAt,
            sourceCoordinate:
              !record.locationSource && record.sourceLocation?.system === "GCJ02"
                ? {
                    type: "GD",
                    coor: `${record.sourceLocation.lng},${record.sourceLocation.lat}`,
                  }
                : null,
          },
        ];
      });
    const schedules = stored.flatMap(record => {
      const venue = knownVenue(record);
      if (!venue) return [];
      const { id, source, hall, checkedAt, previous, sessionTimes } = record.venueSchedule;
      return [{
        id, sourceId: venue.sourceId || venue.id, venueId: venue.id, url: source, title: record.title,
        eventStart: record.start, eventEnd: record.end, hall, fetchedAt: checkedAt || record.detailVerifiedAt,
        previousSchedules: previous, sessionTimes,
      }];
    });
    return merge(seed, raw, schedules);
  }
  function featured(events, today, limit = 3) {
    if (!Model.validDate(today)) return [];
    const selected = [],
      seen = new Set(),
      cities = new Set(),
      count = Math.max(0, Math.min(6, Math.floor(limit)));
    const valid = events.filter(
      (event) =>
        event.id &&
        Model.validDate(event.start) &&
        Model.validDate(event.end) &&
        event.start <= event.end,
    );
    const domestic = (event) => !event.country || event.country === "中国";
    const current = (local) =>
      valid
        .filter(
          (event) =>
            domestic(event) === local &&
            event.start <= today &&
            event.end >= today,
        )
        .sort((a, b) => a.end.localeCompare(b.end));
    const upcoming = (local) =>
      valid
        .filter((event) => domestic(event) === local && event.start > today)
        .sort((a, b) => a.start.localeCompare(b.start));
    const add = (event) => {
      if (!event || selected.length >= count || seen.has(event.id)) return;
      selected.push(event);
      seen.add(event.id);
      cities.add(event.city?.replace(/[市县]$/, ""));
    };
    function addUpcoming(pool) {
      pool = pool.filter((event) => !seen.has(event.id));
      while (pool.length && selected.length < count) {
        // 相邻一周内优先换一座城市，不为凑城市跳过最近的活动。
        const week = Date.parse(pool[0].start) + 7 * 86400000;
        const index = pool.findIndex(
          (event) =>
            Date.parse(event.start) <= week &&
            !cities.has(event.city?.replace(/[市县]$/, "")),
        );
        add(pool.splice(index < 0 ? 0 : index, 1)[0]);
      }
    }
    const ongoing = current(true);
    // 保留一场仍可前往的活动，余下位置留给近期新日程。
    add(ongoing[0]);
    addUpcoming(upcoming(true));
    ongoing.forEach(add);
    current(false).forEach(add);
    addUpcoming(upcoming(false));
    valid
      .filter((event) => event.end < today)
      .sort((a, b) => b.end.localeCompare(a.end))
      .forEach(add);
    return selected;
  }
  function cover(event) {
    const name = typeof event?.cover === "string" ? event.cover : "";
    const source = /^[a-z0-9][a-z0-9_.-]*\.(?:jpe?g|png|webp)$/i.test(name) ? `assets/media/${name}` : "";
    return window.Roam?.availableImage?.(source) ?? source;
  }
  window.RoamEventCatalog = { merge, fromSnapshot, find, restore, featured, cover, knownVenue, referenceVenue, referenceVenues,
    matchesVenueName, numberedStreet, addressDistrict };
})();
