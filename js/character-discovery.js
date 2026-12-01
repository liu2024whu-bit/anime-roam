/* 搜索前先展示站内已收录的人物专题。 */
(() => {
  "use strict";
  const { $, $$, esc, icon, contentWork, mountTitleArt } = window.Roam;
  const motion = window.RoamPageMotion;
  const recommendations = window.RoamRecommendations;
  const scenes = {
    hei: [
      ["hei", "hei-scene-3.jpg"],
      ["wuxian", "topic-wuxian-1.jpg"],
      ["fengxi", "topic-fengxi-1.jpg"],
      ["luozhu", "topic-luozhu-1.jpg"],
    ],
    naruto: [
      ["kakashi", "topic-naruto-kannabi-01.jpg"],
      ["obito", "topic-naruto-obito-340.jpg"],
      ["naruto", "naruto-001.jpg"],
      ["sakura", "naruto-005.jpg"],
    ],
    kimetsu: [
      ["giyu", "giyu-episode02-03.jpg"],
      ["tanjiro", "giyu-episode02-01.jpg"],
      ["sanemi", "hashira-sanemi-official.jpg"],
      ["obanai", "hashira-obanai-official.jpg"],
    ],
  };
  const works = Object.keys(scenes);
  const roleImage = (person, loading) =>
    `<img src="assets/media/${esc(person.image)}" alt="" loading="${loading}" decoding="async">`;
  const roleHref = (work, person) => "#/work/" + work + "?" + new URLSearchParams({
    panel: "cast", person, from: "/discover?mode=characters",
  });

  function mount(root) {
    const restored = history.state?.roamRoleSeries;
    let recommended = recommendations.preferredTopic(works);
    let chosen = Object.hasOwn(scenes, restored);
    let current = chosen ? restored : recommended || works[0];
    root.innerHTML = `<section class="role-editorial" aria-labelledby="role-editorial-title">
      <header class="role-editorial-head">
        <div class="role-editorial-title"><h2 id="role-editorial-title" class="editorial-title" data-title-art="character-topics">角色<span class="title-accent">专题</span></h2>
          <span class="role-editorial-reason" hidden>根据本机浏览偏好优先展示</span></div>
        <div class="role-work-tabs" role="group" aria-label="按作品浏览角色">
          ${works.map((id) => `<button type="button" data-role-work="${id}" aria-pressed="false">${esc(contentWork(id).title)}</button>`).join("")}
        </div>
      </header>
      <div class="role-editorial-scenes"></div>
    </section>`;
    mountTitleArt(root);
    const rail = $(".role-work-tabs", root), stage = $(".role-editorial-scenes", root);
    const buttons = $$("[data-role-work]", rail);
    const reason = $(".role-editorial-reason", root);

    function draw(animate = false) {
      const [lead, ...cast] = scenes[current].map(([id, file]) =>
        window.RoamCharacterTopics.discoveryCard(current, id, file));
      stage.dataset.roleSeries = current;
      stage.innerHTML = `<a class="role-editorial-lead" data-featured-person="${lead.id}" href="${esc(roleHref(current, lead.id))}">
        ${roleImage(lead, "eager")}
        <div class="role-editorial-copy">
          <span>${esc(lead.subtitle)}</span>
          <h3>${esc(lead.name)}</h3>
          <span class="role-editorial-link">读人物故事 ${icon("right")}</span>
        </div>
      </a>
      <ul class="role-editorial-cast" aria-label="同作品角色">${cast.map((person) => `<li>
        <a data-featured-person="${person.id}" href="${esc(roleHref(current, person.id))}">
          ${roleImage(person, "lazy")}
          <div><h3>${esc(person.name)}</h3><span>${esc(person.subtitle)}</span></div>
          ${icon("right")}
        </a>
      </li>`).join("")}</ul>`;
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.roleWork === current));
      reason.hidden = current !== recommended;
      if (animate) {
        motion.reveal(stage, { duration: 235, distance: 7 });
        motion.text($(".role-editorial-copy h3", stage));
      }
    }

    rail.onclick = (event) => {
      const id = event.target.closest("[data-role-work]")?.dataset.roleWork;
      if (!Object.hasOwn(scenes, id)) return;
      chosen = true;
      current = id;
      history.replaceState({ ...history.state, roamRoleSeries: id }, "");
      if (stage.dataset.roleSeries === id) return;
      draw(true);
    };
    rail.onkeydown = (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      const index = buttons.indexOf(event.target);
      if (index < 0) return;
      event.preventDefault();
      const next = buttons[(index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];
      next.focus();
      next.click();
    };
    stage.onclick = (event) => {
      const role = event.target.closest("[data-featured-person]")?.dataset.featuredPerson;
      if (role && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        recommendations.recordPerson(current, role);
      }
    };
    const stopPreferences = recommendations.watchStorage(() => {
      recommended = recommendations.preferredTopic(works);
      if (!chosen && current !== (recommended || works[0])) {
        current = recommended || works[0];
        draw();
      } else {
        reason.hidden = current !== recommended;
      }
    });
    const stopMotion = motion.followTabs(rail);
    draw();
    return () => {
      stopPreferences();
      stopMotion();
    };
  }

  window.RoamCharacterDiscovery = { mount };
})();
