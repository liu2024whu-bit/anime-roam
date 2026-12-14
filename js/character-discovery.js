/* 搜索前先展示站内已收录的人物专题。 */
(() => {
  "use strict";
  const { D, $, $$, esc, icon, contentWork, mountTitleArt } = window.Roam;
  const motion = window.RoamPageMotion;
  const recommendations = window.RoamRecommendations;
  const scenes = {
    hei: [
      ["hei", "hei-scene-3.jpg"],
      ["wuxian", "topic-wuxian-1.jpg"],
      ["fengxi", "topic-fengxi-1.jpg"],
      ["luye", "hei-sequel-luye.png"],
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
  function roleImage(person, loading) {
    if (!person.src) return "";
    return `<img src="${esc(person.src)}" alt="" loading="${loading}" decoding="async"${person.characterSheet ? " data-character-sheet" : ""}>`;
  }
  const roleHref = (work, person) => "#/work/" + work + "?" + new URLSearchParams({
    panel: "cast", person, from: "/discover?mode=characters",
  });

  function mount(root) {
    const restored = history.state?.roamRoleSeries;
    let chosen = Object.hasOwn(scenes, restored);
    let current = chosen ? restored : recommendations.preferredTopic(works) || works[0];
    root.innerHTML = `<section class="role-editorial" aria-labelledby="role-editorial-title">
      <header class="role-editorial-head">
        <h2 id="role-editorial-title" class="editorial-title" data-title-art="character-topics">角色<span class="title-accent">专题</span></h2>
        <div class="role-work-tabs" role="group" aria-label="按作品浏览角色">
          ${works.map((id) => `<button type="button" data-role-work="${id}" aria-pressed="false">${esc(contentWork(id).title)}</button>`).join("")}
        </div>
      </header>
      <div class="role-editorial-scenes"></div>
    </section>`;
    mountTitleArt(root);
    const rail = $(".role-work-tabs", root), stage = $(".role-editorial-scenes", root);
    const buttons = $$("[data-role-work]", rail);

    function draw(animate = false) {
      const topics = window.RoamCharacterTopics;
      const covers = topics.castFor(current);
      const [lead, ...cast] = scenes[current].map(([id, file]) => {
        const person = topics.discoveryCard(current, id, file);
        const src = window.Roam.availableImage("assets/media/" + person.image) || covers.find(row => row.id === id)?.cover;
        return { ...person, src };
      });
      const titleArt = D.classicSpotlights.find((entry) => entry.work === current && lead.name.endsWith(entry.title[0]))?.titleArt;
      stage.dataset.roleSeries = current;
      stage.innerHTML = `<a class="role-editorial-lead" data-featured-person="${lead.id}" href="${esc(roleHref(current, lead.id))}">
        ${roleImage(lead, "eager")}
        <div class="role-editorial-copy">
          <span>${esc(lead.subtitle)}</span>
          <h3${titleArt ? ` data-title-art="${esc(titleArt)}"` : ""}>${esc(lead.name)}</h3>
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
      mountTitleArt(stage);
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.roleWork === current));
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
    stage.addEventListener("error", event => {
      if (event.target.matches("a[data-featured-person] > img")) event.target.remove();
    }, true);
    stage.onclick = (event) => {
      const role = event.target.closest("[data-featured-person]")?.dataset.featuredPerson;
      if (role && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        recommendations.recordPerson(current, role);
      }
    };
    const stopPreferences = recommendations.watchStorage(() => {
      const preferred = recommendations.preferredTopic(works) || works[0];
      if (!chosen && current !== preferred) {
        current = preferred;
        draw();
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
