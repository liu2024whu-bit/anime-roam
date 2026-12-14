/* 次元漫游项目组，2026-12-02：在已核实的步行路段上演示站序。 */
(() => {
  "use strict";
  const radians = Math.PI / 180;
  const distance = (a,b) => Math.hypot((b.lng-a.lng)*Math.cos((a.lat+b.lat)*radians/2), b.lat-a.lat);

  // 每条道路独立累计长度；多段 geometry 的间隙不参与插值。
  function makeJourney(routes, roads) {
    const legs = [], byOrder = new Map(roads.map(leg => [leg.order,leg]));
    for (const route of routes) {
      const road = byOrder.get(route.order), last = legs.at(-1);
      if (!road || (last && (last.route.order+1 !== route.order || last.route.to !== route.from))) return null;
      const edges = [];
      let length = 0;
      for (const path of road.paths || []) {
        for (let i=1; i<path.length; i++) {
          const a=path[i-1], b=path[i];
          const span=distance(a,b);
          if (!(span>0 && Number.isFinite(span))) continue;
          length+=span;
          edges.push({a,b,span,end:length});
        }
      }
      if (!edges.length) return null;
      legs.push({route,edges,length,seconds:road.seconds});
    }
    if (!legs.length) return null;
    const timed = legs.every(leg => Number.isFinite(leg.seconds) && leg.seconds>0);
    let total = 0;
    for (const leg of legs) {
      leg.start = total;
      total += timed ? leg.seconds : leg.length;
      leg.end = total;
    }
    return {legs,total,timed,duration:Math.min(20000, Math.max(7000, legs.length*5500))};
  }

  // 按路段预计耗时分配播放进度，再按累计距离定位到同一道路的相邻折点。
  function sample(journey, fraction) {
    const at = Math.max(0,Math.min(1,fraction))*journey.total;
    const leg = journey.legs.find(item => at<=item.end) || journey.legs.at(-1);
    const target = (at-leg.start)/(leg.end-leg.start)*leg.length;
    let lo=0, hi=leg.edges.length-1;
    while (lo<hi) {
      const mid = (lo+hi)>>>1;
      if (leg.edges[mid].end<target) lo=mid+1;
      else hi=mid;
    }
    const {a,b,span,end} = leg.edges[lo];
    const weight = Math.min(1,Math.max(0,1-(end-target)/span));
    return {lng:a.lng+(b.lng-a.lng)*weight,lat:a.lat+(b.lat-a.lat)*weight,leg};
  }

  function mount(host, showPoint) {
    host.hidden=true;
    host.innerHTML=`<div class="mobility-replay-top"><strong>路线演示</strong><span data-leg></span><button type="button">播放</button></div>
      <div class="mobility-replay-time"><input type="range" min="0" max="1000" step="1" value="0" aria-label="路线演示进度"><span data-time aria-hidden="true"></span></div>`;
    const button=host.querySelector("button"), slider=host.querySelector("input"), label=host.querySelector("[data-leg]");
    const time = host.querySelector("[data-time]");
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
    let journey=null, source=null, routeKey="", fraction=0, playing=false, frame=0, start=0, engaged=false;
    function paint() {
      if (!journey) return;
      const p=sample(journey,fraction), order=p.leg.route.order;
      if (engaged) showPoint(p);
      const progress=Math.round(fraction*1000);
      slider.value=String(progress);
      if (label.dataset.order!==String(order)) {
        label.textContent=[p.leg.route.from, p.leg.route.to].join(" 到 ");
        label.dataset.order=String(order);
      }
      const percent=fraction>=1 ? 100 : Math.min(99,Math.round(progress/10));
      if (slider.dataset.percent!==String(percent)) {
        slider.dataset.percent=String(percent);
        slider.setAttribute("aria-valuetext",percent+"%，"+label.textContent);
        const endMinute = Math.ceil(journey.total/60);
        const minute = fraction>=1 ? endMinute : Math.floor(fraction*journey.total/60);
        time.textContent=journey.timed ? minute+" / "+endMinute+" 分钟" : percent+"%";
      }
    }
    function caption() {
      button.textContent=playing?"暂停":fraction>=1?"重播":motion.matches?"下一站":fraction>0?"继续":"播放";
    }
    function pause() {playing=false; cancelAnimationFrame(frame); frame=0; caption();}
    function tick(time) {
      fraction=Math.min(1,(time-start)/journey.duration);
      paint();
      if (fraction>=1) pause();
      else frame=requestAnimationFrame(tick);
    }
    function toggle() {
      if (!journey) return;
      if (playing) {pause();return;}
      if (fraction>=1) fraction=0;
      engaged=true;
      if (motion.matches) {
        const leg = journey.legs.find(item=>item.end/journey.total>fraction+1e-9);
        fraction=leg ? leg.end/journey.total : 1;
        paint(); caption(); return;
      }
      start=performance.now()-fraction*journey.duration;
      playing=true;caption();paint();
      frame=requestAnimationFrame(tick);
    }
    function scrub() {pause();engaged=true;fraction=Number(slider.value)/1000;paint();caption();}
    function visibility() {if (document.hidden) pause();}
    button.addEventListener("click",toggle);
    slider.addEventListener("input",scrub);
    document.addEventListener("visibilitychange",visibility);
    motion.addEventListener("change",pause);
    return {
      pause,
      update(view,road) {
        const routes=view.mode==="flow"?view.routes||[]:[];
        const key=routes.map(r=>r.order).join("/");
        if (source===road && routeKey===key) return;
        source=road;routeKey=key;pause();engaged=false;
        journey=road?.legs?.length ? makeJourney(routes,road.legs) : null;
        fraction=0;host.hidden=!journey;delete slider.dataset.percent;delete label.dataset.order;showPoint(null);paint();caption();
      },
      destroy() {
        pause();showPoint(null);
        button.removeEventListener("click",toggle);slider.removeEventListener("input",scrub);
        document.removeEventListener("visibilitychange",visibility);motion.removeEventListener("change",pause);
      }
    };
  }
  window.RoamMobilityReplay={mount};
})();
