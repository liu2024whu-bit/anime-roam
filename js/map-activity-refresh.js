/* Share one refresh flow between the activity views. Poll only the workers' status. */
(() => {
  "use strict";
  const A = window.Roam;
  const jobs = [
    { key: "activities", url: "/api/refresh-activities" },
    { key: "notices", url: "/api/refresh" },
  ];
  const clock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit" });

  function outcome(states, incomplete) {
    const successes = states.filter((job) => ["ok", "partial"].includes(job.status));
    if (!successes.length) return "暂时无法更新，正在显示已收录的活动";
    if (incomplete || successes.some((job) => job.status === "partial"))
      return "已更新可读取的活动，部分来源暂未连上";
    const latest = Math.max(...successes.map((job) => Date.parse(job.lastAttemptAt || job.updatedAt) || 0));
    return latest ? `已检查更新 · ${clock.format(latest)}` : "已检查更新";
  }

  function mount(button, status, applyActivities) {
    let pending, retryTimer;
    const label = status.querySelector("p");
    const meter = status.querySelector(".map-journey-meter");
    const progress = A.progressMeter(meter.querySelector("progress"), meter.querySelector("span"));

    function say(message) {
      status.hidden = !message;
      if (label.textContent !== message) label.textContent = message;
    }
    function finish(message, complete = false) {
      pending = null;
      button.disabled = false;
      button.removeAttribute("aria-busy");
      meter.hidden = !complete;
      if (complete) schedule(() => { meter.hidden = true; }, 700);
      say(message);
    }
    function schedule(callback, delay) {
      retryTimer = setTimeout(callback, delay);
    }
    async function poll(controller, accepted, failures = 0) {
      if (pending !== controller) return;
      let states;
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]);
        const response = await fetch("/api/activity-refresh-status", { signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const snapshot = await response.json();
        states = accepted.map(({ key }) => snapshot[key]);
        if (states.some((job) => typeof job?.refreshing !== "boolean")) throw new Error();
      } catch {
        if (pending !== controller) return;
        if (failures < 2) return schedule(() => poll(controller, accepted, failures + 1), 1600);
        return finish("暂时读不到更新结果，可以稍后再试");
      }
      if (pending !== controller) return;
      const active = states.some((job) => job.refreshing);
      const done = states.reduce((total, job) => total + (job.refreshing ? (job.progress ?? 0) : 1), 0);
      if (done) progress.set(Math.min(96, done * 96 / states.length));
      if (active) return schedule(() => poll(controller, accepted), 1200);

      say("正在同步活动");
      let latest;
      try {
        latest = await A.loadActivitiesWithSchedules(true);
        if (pending !== controller) return;
        const applied = await applyActivities(latest);
        if (pending !== controller) return;
        if (latest.error || applied === false) return finish("活动已检查，暂时读不到更新结果");
      } catch {
        if (pending === controller) finish("暂时读不到更新结果，可以稍后再试");
        return;
      }
      if (pending !== controller) return;
      await progress.set(100);
      if (pending === controller) finish(outcome(states, accepted.length < jobs.length ||
        states.some((job) => !["ok", "partial"].includes(job.status)) ||
        ["partial", "unavailable"].includes(latest?.venueStatus)), true);
    }
    async function start() {
      if (pending || button.disabled) return;
      if (location.protocol === "file:") return say("通过本机预览服务打开后即可更新活动");
      const controller = new AbortController();
      pending = controller;
      clearTimeout(retryTimer);
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      progress.reset({ pending: true });
      meter.hidden = false;
      say("正在更新活动");
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
      const results = await Promise.allSettled(jobs.map(({ url }) => fetch(url, { method: "POST", signal })));
      if (pending !== controller) return;
      const accepted = jobs.filter((_, index) => results[index].status === "fulfilled" && results[index].value.ok);
      if (!accepted.length) return finish("暂时连不上活动来源，可以再试一次");
      await poll(controller, accepted);
    }
    button.addEventListener("click", start);
    return () => {
      pending?.abort();
      pending = null;
      clearTimeout(retryTimer);
      progress.reset();
      button.removeEventListener("click", start);
    };
  }

  window.RoamMapActivityRefresh = { mount };
})();
