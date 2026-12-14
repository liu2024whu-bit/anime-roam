/* Activities and itineraries use the same venue records as the map. */
(() => {
  "use strict";
  const metrics = {events:["活动数", "场"], venues:["场馆数", "处"]};
  const editorialStops = ["bilibili-show-1006686", "bilibili-show-1005507", "bilibili-show-1007085"];
  const trailCache=new WeakMap();
  const format = new Intl.NumberFormat("zh-CN", {maximumFractionDigits:1}).format;
  const ranking = rows => rows.slice().sort((a,b) => b.value - a.value || a.name.localeCompare(b.name,"zh-CN"));
  const venueKey = name => name.trim().normalize("NFKC").replace(/\s+/g, "").toLowerCase();

  // Only the coordinate systems explicitly identified in the event/trip contracts are accepted.
  function point(lng,lat,system) {
    if (![lng,lat].every(Number.isFinite) || Math.abs(lng) > 180 || Math.abs(lat) >= 85 || (!lng && !lat)) return null;
    if (system === "BD09") return {lng,lat};
    if (system !== "GCJ02" || lng < 73 || lng > 136 || lat < 17 || lat > 54) return null;
    const scale = Math.PI * 3000 / 180;
    const radius = Math.hypot(lng,lat) + .00002 * Math.sin(lat * scale);
    const angle = Math.atan2(lat,lng) + .000003 * Math.cos(lng * scale);
    return {lng:radius*Math.cos(angle)+.0065, lat:radius*Math.sin(angle)+.006};
  }

  function eventPoint(event) {
    const loc = event.sourceLocation;
    return loc ? point(loc.lng,loc.lat,loc.system) : point(event.lng,event.lat,event.coordinateSystem);
  }
  function publicRecords(events) {
    const unique = new Map();
    const validDate = window.RoamCalendarModel.validDate;
    for (const event of events) {
      if (event?.id && !event.place && !event.local && validDate(event.start) &&
          validDate(event.end) && event.start <= event.end) unique.set(event.id, event);
    }
    return [...unique.values()];
  }
  function monthSerial(month) {
    return Number(month.slice(0,4))*12 + Number(month.slice(5,7)) - 1;
  }
  function monthLabel(month) {
    return Math.floor(month/12) + "-" + String(month%12+1).padStart(2,"0");
  }
  function periodsFor(event, hosted) {
    const calendar = window.RoamCalendarModel;
    const hasClosures = Boolean(event.closedDates?.length);
    const opening = hasClosures ? calendar.firstOpenDay(event) : event.start;
    if (!opening) return [];
    const start = monthSerial(opening);
    const last = hosted && calendar.validDate(event.end) ? monthSerial(event.end) : start;
    const months = Array.from({ length: Math.max(1, last - start + 1) }, (_, index) => monthLabel(start + index));
    return hasClosures && hosted ? months.filter(month => calendar.overlapsMonth(event, month)) : months;
  }

  function prepare(events, { timeline } = {}) {
    const cities = new Map(), byId = new Map(), datedMonths = new Set();
    const calendar = window.RoamCalendarModel;
    const hosted = timeline === "hosting";
    for (const event of events) {
      if (!event?.id || byId.has(event.id) || event.place || event.local || !event.source ||
          !event.city || !event.venue || event.venue === event.city || /线上|線上|online/i.test(event.venue) ||
          !calendar.validDate(event.start) || calendar.eventChange(event)) continue;
      const location = eventPoint(event);
      if (!location) continue;
      const periods = periodsFor(event, hosted);
      if (!periods.length) continue;
      const name = event.city.trim(), venue = event.venue.trim();
      const stop = {name:venue,...location,source:event.source};
      byId.set(event.id,stop);
      if (!cities.has(name)) cities.set(name,{name,...location,venues:new Map(), months:new Map(), events:0});
      const city = cities.get(name);
      const key = venueKey(venue);
      if (!city.venues.has(key)) city.venues.set(key, { ...stop, events:0, months:new Map() });
      const venueStats = city.venues.get(key);
      venueStats.events++;
      for (const month of periods) {
        city.months.set(month, (city.months.get(month) || 0) + 1);
        venueStats.months.set(month, (venueStats.months.get(month) || 0) + 1);
        datedMonths.add(month);
      }
      city.events++;
    }
    // The calendar includes known dates even when a venue is still unlocated.
    const scheduled = timeline ? new Map() : null;
    if (scheduled) for (const event of publicRecords(events)) {
      if (calendar.eventChange(event) || /线上|線上|online/i.test(event.venue || "")) continue;
      for (const month of periodsFor(event, hosted)) {
        datedMonths.add(month);
        if (!scheduled.has(month)) scheduled.set(month, new Map());
        const counts = scheduled.get(month);
        const city = event.city || "";
        counts.set(city, (counts.get(city) || 0) + 1);
      }
    }
    const sorted = [...datedMonths].sort();
    const months = [];
    if (sorted.length) {
      for (let i=monthSerial(sorted[0]), end=monthSerial(sorted.at(-1)); i<=end; i++) months.push(monthLabel(i));
    }
    const orderedCities=[...cities.values()].sort((a,b)=>a.name.localeCompare(b.name,"zh-CN"));
    const monthlyPeak = orderedCities.reduce((peak,c)=>Math.max(peak,...c.months.values()),0);
    return {cities:orderedCities,months,byId,monthlyPeak,scheduled,hosted};
  }

  // 按活动开始月汇总，同一城市序列用于折线和环比。次元漫游项目组，2026-12-02。
  function eventView(data,state) {
    const dynamic = state.mode === "dynamic", selected = state.selected;
    const hosted = dynamic && data.hosted;
    const [metricLabel,unit] = dynamic ? [hosted ? "举办活动" : "新开活动","场"] : metrics[state.metric];
    const timeLabels = dynamic ? data.months : [], month = timeLabels[state.month];
    const months = selected ? data.cities.filter(c=>c.name===selected) : data.cities;
    const trend = dynamic ? timeLabels.map(label => {
      if (!data.scheduled) return months.reduce((n,c)=>n+(c.months.get(label)||0),0);
      const counts = data.scheduled.get(label);
      return selected ? counts?.get(selected) || 0 : [...(counts?.values() || [])].reduce((n,v)=>n+v,0);
    }) : [];
    const points = data.cities.map(c => ({ name:c.name, lng:c.lng, lat:c.lat, value:dynamic
      ? (c.months.get(month) || 0)
      : state.metric==="venues" ? c.venues.size : c.events }));
    const ranked = ranking(points), chosen = points.find(p=>p.name===selected);
    const venuePoints = selected ? ranking(months.flatMap(city => [...city.venues.values()].map(venue => ({
      name:venue.name, lng:venue.lng, lat:venue.lat, value:dynamic ? (venue.months.get(month) || 0) : venue.events,
    })))) : null;
    const venuePeak = dynamic && selected ? months.reduce((peak, city) => {
      for (const venue of city.venues.values()) for (const value of venue.months.values()) peak = Math.max(peak, value);
      return peak;
    }, 0) : venuePoints?.[0]?.value;
    const headline = dynamic ? trend[state.month] || 0 :
      selected ? (chosen?.value ?? 0) : points.reduce((total,p)=>total+p.value,0);
    const previous = dynamic && state.month > 0 ? trend[state.month - 1] : null;
    const change = previous === null ? null : headline - previous;
    let note="当前目录还没有可定位的活动。";
    if (trend.length && dynamic) {
      const peak=trend.indexOf(Math.max(...trend));
      const tied=trend.filter(n=>n===trend[peak]).length;
      const verb = hosted ? "举办" : "开场";
      if (trend[peak] <= 0) note = "这个范围暂无可统计场次，已收录的条目见明细。";
      else if (tied > 1) note = tied + " 个月并列最多，各 " + format(trend[peak]) + " 场。";
      else if (state.month === peak) note = "这是图中" + verb + "最多的一个月。";
      else note = timeLabels[peak] + " " + verb + "最多，共 " + format(trend[peak]) + " 场。";
    } else if (chosen) {
      note="按"+metricLabel+"排列，"+selected+"在 "+points.length+" 座城市中列第 "+(ranked.findIndex(r=>r.name===selected)+1)+"。";
    } else if(ranked.length){
      note=ranked[0].name+"收录最多，共 "+format(ranked[0].value)+" "+unit+"。";
    }
    return {mode:state.mode,month,selected,points,venuePoints,venuePeak,routes:[],ranking:ranked,trend,timeLabels,metricLabel,unit,headline,change,hosted,
      maxValue:dynamic?data.monthlyPeak:ranked[0]?.value||0,
      headlineLabel:(selected||"全部城市") + " · " + metricLabel, note};
  }

  // Prefer more distinct stops, then a shorter walk. Road routing subsequently verifies each leg.
  function nearbyTrail(city) {
    const venues=[...city.venues.values()].sort((a,b)=>a.name.localeCompare(b.name,"zh-CN"));
    let best=[], shortest=Infinity;
    for(const start of venues) {
      const stops=[start];
      let length=0;
      while(stops.length<4) {
        let next, nearest=Infinity;
        for(const p of venues) {
          if(stops.includes(p)) continue;
          const km=distance(stops.at(-1),p);
          if(km>=.05 && km<=2 && length+km<=4.5 && km<nearest) {next=p; nearest=km;}
        }
        if(!next) break;
        stops.push(next);
        length+=nearest;
      }
      if(stops.length>=2 && (stops.length>best.length || (stops.length===best.length && length<shortest))){
        best=stops; shortest=length;
      }
    }
    return best;
  }
  function editorial(data) {
    if(trailCache.has(data)) return trailCache.get(data);
    const routes=[], shanghai=editorialStops.map(id=>data.byId.get(id));
    if(shanghai.every(Boolean)) routes.push({id:"shanghai-walk",city:"上海市",label:"上海 · 动漫街区散步",stops:shanghai});
    for(const city of data.cities) {
      if(city.venues.size<2 || (routes[0]?.id==="shanghai-walk" && /^上海市?$/.test(city.name))) continue;
      const stops=nearbyTrail(city);
      if(stops.length) routes.push({id:city.name,city:city.name,label:city.name.replace(/市$/,"")+" · 场馆散步",stops});
    }
    trailCache.set(data,routes);
    return routes;
  }
  function personal(days) {
    if (!Array.isArray(days)) return [];
    return days.filter(d=>Array.isArray(d?.stops)).map((day,i)=>({
      active: day.active, travelMode: day.travelMode, reviewedSegments: day.segments, reviewedAt: day.reviewedAt, excluded: day.excluded,
      label:day.label||("第 "+(i+1)+" 天"),stops:day.stops.map(s=>{
        if (!s?.name) return null;
        const loc = point(s.lng,s.lat,s.system);
        return loc ? {name:String(s.name),...loc} : null;
      }),
    }));
  }
  function distance(a,b) {
    const rad = Math.PI/180;
    const hav = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
    return 12742*Math.asin(Math.sqrt(Math.min(1,hav)));
  }

  function flowView(day,state) {
    const stops = day?.stops || [], points = [], keys = new Map(), routes = [], segments = [];
    const ordered = stops.map((stop,index)=>{
      if (!stop) return null;
      const key = [stop.name,stop.lng,stop.lat].join("|");
      if (keys.has(key)) return keys.get(key);
      const name = points.some(p=>p.name===stop.name) ? stop.name+"（第 "+(index+1)+" 站）" : stop.name;
      const p = {...stop,name,order:index+1,value:0,departures:0,arrivals:0};
      keys.set(key,p);
      points.push(p);
      return p;
    });
    for (let i=1;i<ordered.length;i++) {
      const from=ordered[i-1], to=ordered[i];
      if (!from || !to || from === to) continue;
      const segment = {from:from.name,to:to.name,value:1,dist:distance(from,to),order:i};
      segments.push(segment);
      if (state.selected && from.name !== state.selected && to.name !== state.selected) continue;
      if (state.selected && state.direction === "outbound" && from.name !== state.selected) continue;
      if (state.selected && state.direction === "inbound" && to.name !== state.selected) continue;
      routes.push(segment);
      from.value++;
      to.value++;
      from.departures++;
      to.arrivals++;
    }
    const gapCount = stops.length - ordered.filter(Boolean).length;
    const origin=state.origin, shape=JSON.stringify([day?.travelMode, day?.reviewedAt,
      ordered.map(p=>p?[p.name,p.lng,p.lat]:null)]);
    let hash=2166136261;
    for(let i=0;i<shape.length;i++) hash=Math.imul(hash^shape.charCodeAt(i),16777619);
    return {mode:"flow",private:origin==="personal",extentKey:origin+"-"+(hash>>>0).toString(36),selected:state.selected,points,routes,segments,ordered,ranking:ranking(points),trend:[],timeLabels:[],
      metricLabel:"相连路段",unit:"段",headline:routes.length,headlineLabel:state.selected||day?.label||"我的分日行程",
      travelMode:day?.travelMode, reviewedSegments:day?.reviewedSegments,
      note:(!stops.length ? day?.excluded ? "当天的停靠点都需要调整" : origin==="personal"?"先在活动地图的行程里添加停靠点。":"当前目录中还没有可串联的附近场馆。" : gapCount ? gapCount+" 站待补位置" : ordered.length+" 个停靠点") +
        (day?.excluded && stops.length ? " · 已略过 "+day.excluded+" 站" : ""),
      routeCount:segments.length};
  }
  window.RoamMobilityData = {metrics,format,point,venueKey,publicRecords,prepare,eventView,editorial,personal,flowView};
})();
