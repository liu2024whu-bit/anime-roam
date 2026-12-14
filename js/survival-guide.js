/* 配装手册独立于战斗；调用者决定何时应用开局选择。 */
(() => {
  const R = window.RoamSurvivalRules;
  const fallbackSlots = { hei: 9, tanjiro: 10 };
  const fallbackSlot = role => fallbackSlots[role.id] ?? 8;

  function rolePortrait(role, className = "") {
    const original = window.Roam.availableImage(`assets/game/${role.atlas}.png`);
    const image = original || "assets/game/campaign-units-v2.png";
    const index = original ? role.row * 4 : fallbackSlot(role);
    const rows = original ? role.rows : 4;
    const x = (index % 4) * 100 / 3;
    const y = Math.floor(index / 4) * 100 / (rows - 1);
    return `<span${className ? ` class="${className}"` : ""} aria-hidden="true" style="background-image:url(${image});background-size:400% ${rows * 100}%;background-position:${x}% ${y}%"></span>`;
  }
  // Values follow the per-level effects in survivor.js; all bonuses last one run.
  const talentNotes = {
    damage: "Lv.5 累计伤害加成 +90%，与营地力量叠加。",
    haste: "Lv.5 攻击间隔累计缩短45%；卡卡西额外缩短10%。",
    magnet: "Lv.5 拾取半径增加175%，经验吸取速度也会随等级提高。",
    health: "Lv.5 累计增加125点最大生命；每次选取恢复25点，最多至当前上限。",
    speed: "Lv.5 移速累计增加50%，冲刺同样受益。",
    armor: "Lv.5 每次受击减伤10点；每次受击仍至少损失1点生命。",
    regen: "Lv.5 每秒恢复3点生命，不会超过生命上限。",
    luck: "每级增加8个百分点；基础暴击率8%，Lv.5 为48%，暴击伤害为1.8倍。",
  };
  function loadout(starter, chosen) {
    return [...new Set([starter, ...(Array.isArray(chosen) ? chosen : [])])]
      .filter((id) => Object.hasOwn(R.specs, id))
      .slice(0, 6);
  }
  function build(starter, chosen, base, plan) {
    const weapons = loadout(starter, chosen);
    return {
      name: "自选流派",
      weapons,
      passives: [...new Set(weapons.map((id) => R.specs[id].pair))],
      resonance: R.resonanceRounds.map((round, index) =>
        round.some((item) => item.id === plan?.[index])
          ? plan[index]
          : base.resonance[index],
      ),
    };
  }
  function mount(
    root,
    {
      role,
      chosen,
      resonance,
      state,
      initialTab = "weapons",
      skillVisual,
      onBack,
      onApply,
      returnLabel = "返回暂停页",
    },
  ) {
    let selected = loadout(role.weapon, chosen),
      tab = "weapons",
      page = 0,
      roundPage = 0;
    const plan = R.resonanceRounds.map((round, index) =>
      round.some((item) => item.id === resonance?.[index])
        ? resonance[index]
        : round[0].id,
    );
    const phone = matchMedia("(max-width:700px)");
    const editable = Boolean(onApply);
    const tabs = [
      ["weapons", "技能进化"],
      ["talents", "天赋图鉴"],
      ["combinations", "武器组合"],
      ["resonance", "四轮共鸣"],
      ["ultimate", "角色奥义"],
    ];
    if (tabs.some(([id]) => id === initialTab)) tab = initialTab;
    root.classList.add("survival-guide-open");
    const level = (id) => state?.weapons[id] || 0;
    const passiveLevel = (id) => state?.passives[id] || 0;
    function talentBook() {
      return `<p class="survival-talent-intro">天赋在本局升级时选择，每种最高5级。对应技能5级 + 天赋2级后，后续强化候选会出现进化。</p><div class="survival-guide-grid survival-talent-grid">${Object.entries(R.passives).map(([id, spec]) => {
        const pairs = Object.entries(R.specs).filter(([, weapon]) => weapon.pair === id);
        return `<article class="survival-guide-talent" data-guide-talent="${id}"><div class="guide-weapon-name">${skillVisual(id)}<h2>${spec.name}</h2></div><strong class="guide-talent-level">${state ? passiveLevel(id) ? `本局 Lv.${passiveLevel(id)}/5` : "本局尚未获得" : "局内升级获取 · 最高5级"}</strong><p>${spec.text}</p><p class="guide-talent-limit">${talentNotes[id] || "每次选取提升一级，最高5级。"}</p><div class="guide-evolution"><strong>对应进化</strong>${pairs.map(([weaponId, weapon]) => `<span>${weapon.name}5级 + ${spec.name}2级 → ${weapon.evo}</span>${state?.evolved.has(weaponId) ? '<small>本局已进化</small>' : state && level(weaponId) >= 5 && passiveLevel(id) >= 2 ? '<small>条件已齐，后续强化可选进化</small>' : ""}`).join("")}</div></article>`;
      }).join("")}</div>`;
    }
    function resonanceBook() {
      return `<nav class="resonance-round-tabs" aria-label="共鸣轮次">${R.resonanceRounds.map((_, i) => `<button type="button" data-guide-round="${i}" aria-pressed="${i === roundPage}">第${i + 1}轮</button>`).join("")}</nav><div class="survival-guide-grid resonance-book-grid">${R.resonanceRounds[roundPage].map((item) => `<article class="survival-guide-combination ${(editable ? plan[roundPage] === item.id : state?.resonances?.[item.id]) ? "chosen" : ""}"><div>${skillVisual(item.id)}<h2>${item.title}</h2></div><p>${item.text}</p>${editable ? `<button type="button" data-guide-resonance="${item.id}" aria-pressed="${plan[roundPage] === item.id}">${plan[roundPage] === item.id ? "已预选" : "预选这个"}</button>` : `<strong>${state ? state.resonances[item.id] ? "本局已获得" : "本局尚未获得" : "本局升级时选择"}</strong>`}</article>`).join("")}</div><p class="resonance-plan-note">${editable ? "轻松操作会依次获得预选共鸣；手动搭配可在战斗中重新选择。" : "每轮选择一种共鸣，第二轮获得Q主动技能。"}</p>`;
    }
    function draw(preserveScroll = false) {
      const active = document.activeElement,
        focusAttribute = root.contains(active)
          ? [
              "id",
              "data-guide-tab",
              "data-guide-weapon",
              "data-guide-round",
              "data-guide-resonance",
            ].find((name) => active.hasAttribute(name))
          : null,
        focusValue = focusAttribute ? active.getAttribute(focusAttribute) : null,
        scrollTop = preserveScroll
          ? root.querySelector(".survival-guide-body")?.scrollTop || 0
          : 0;
      const pageSize = phone.matches ? 4 : 6,
        ids = Object.keys(R.specs),
        pages = Math.ceil(ids.length / pageSize);
      if (preserveScroll && focusAttribute === "data-guide-weapon") {
        const index = ids.indexOf(focusValue);
        if (index >= 0) page = Math.floor(index / pageSize);
      }
      page = Math.max(0, Math.min(page, pages - 1));
      let body;
      if (tab === "weapons") {
        body = `<div class="survival-guide-grid">${ids
          .slice(page * pageSize, (page + 1) * pageSize)
          .map((id) => {
            const spec = R.specs[id],
              equipped = selected.includes(id),
              evolved = state?.evolved.has(id);
            const ready = level(id) >= 5 && passiveLevel(spec.pair) >= 2;
            const label =
              id === role.weapon
                ? "角色初始技能"
                : editable
                  ? equipped
                    ? "已加入"
                    : "加入配装"
                  : level(id)
                    ? `持有 Lv.${level(id)}`
                    : state ? "本局未持有" : "局内升级获取";
            return `<article class="survival-guide-weapon ${equipped ? "chosen" : ""}" style="--choice:${spec.color}"><div class="guide-weapon-name">${skillVisual(id)}<h2>${spec.name}</h2></div><p>${spec.text}</p><div class="guide-evolution"><strong>${spec.evo}</strong><span>技能5级 + ${R.passives[spec.pair].name}2级</span>${state ? `<small>${evolved ? "本局已进化" : ready ? "条件已齐，下次升级可选进化" : `当前技能 ${level(id)}/5 · 天赋 ${passiveLevel(spec.pair)}/2`}</small>` : ""}</div><button type="button" data-guide-weapon="${id}" aria-pressed="${equipped}" ${!editable || id === role.weapon || (!equipped && selected.length >= 6) ? "disabled" : ""}>${label}</button></article>`;
          })
          .join(
            "",
          )}</div><nav class="survival-guide-pages" aria-label="技能页码"><button id="guide-prev" ${page === 0 ? "disabled" : ""}>上一页</button><span id="guide-page-status" tabindex="-1" aria-live="polite">${page + 1} / ${pages}</span><button id="guide-next" ${page === pages - 1 ? "disabled" : ""}>下一页</button></nav>`;
      } else if (tab === "talents") {
        body = talentBook();
      } else if (tab === "combinations") {
        body = `<div class="survival-guide-grid combination-grid">${R.combinations.map((item) => `<article class="survival-guide-combination"><div>${item.weapons.map(skillVisual).join('<span class="guide-plus">+</span>')}</div><h2>${item.name}</h2><p>${item.text}</p><strong>${item.weapons.map((id) => `${R.specs[id].name}3级`).join(" + ")}</strong>${state ? `<span class="guide-combo-state">${R.hasSynergy(state, item.name) ? "本局已激活" : "达到等级后自动生效"}</span>` : ""}</article>`).join("")}</div>`;
      } else if (tab === "resonance") {
        body = resonanceBook();
      } else {
        body = `<div class="survival-ultimate-book">${rolePortrait(role, "guide-role-portrait")}<h2>${role.name}</h2><p>${role.text}</p><ol>${role.ultNames.map((name, index) => `<li><span>第${index + 1}阶</span><strong>${name}</strong></li>`).join("")}</ol><p>击破敌人积攒能量，充满后释放奥义。奥义随本局等级成长。轻松操作会自动寻找施放时机。</p></div>`;
      }
      root.innerHTML = `<section class="survival-guide" aria-label="技能与天赋图鉴"><header><div><h1>${editable ? "配一套喜欢的技能" : state ? "本局技能与天赋" : "技能与天赋图鉴"}</h1><p>${editable ? `最多六种，${role.name}的初始技能会保留。` : state ? "查看当前等级、进化条件与已选共鸣。" : "查看本局可获得的天赋、武器与进化组合。"}</p></div><button type="button" id="guide-back" aria-label="${returnLabel}">返回</button></header><nav class="survival-guide-tabs" aria-label="手册分类">${tabs.map(([id, label]) => `<button type="button" data-guide-tab="${id}" aria-pressed="${tab === id}">${label}</button>`).join("")}</nav><div class="survival-guide-body">${body}</div><footer><div class="survival-loadout-slots" aria-label="${editable ? "已选择的技能" : state ? "本局持有的技能" : "角色初始技能"}">${selected.map((id) => `<span title="${R.specs[id].name}">${skillVisual(id)}</span>`).join("")}${Array.from({ length: 6 - selected.length }, () => '<span class="empty-slot" aria-hidden="true"></span>').join("")}</div>${editable ? `<button type="button" class="survival-primary" id="guide-apply">使用这套技能 · ${selected.length}/6</button>` : `<button type="button" class="survival-primary" id="guide-return">${returnLabel}</button>`}</footer></section>`;
      root.querySelector("#guide-back").onclick = onBack;
      root.querySelector("#guide-return")?.addEventListener("click", onBack);
      root
        .querySelector("#guide-apply")
        ?.addEventListener("click", () => onApply([...selected], [...plan]));
      root.querySelectorAll("[data-guide-tab]").forEach(
        (button) =>
          (button.onclick = () => {
            tab = button.dataset.guideTab;
            draw();
          }),
      );
      root.querySelectorAll("[data-guide-weapon]").forEach(
        (button) =>
          (button.onclick = () => {
            const id = button.dataset.guideWeapon;
            if (!editable || id === role.weapon) return;
            if (selected.includes(id))
              selected = selected.filter((value) => value !== id);
            else if (selected.length < 6) selected.push(id);
            draw(true);
          }),
      );
      const prev = root.querySelector("#guide-prev"),
        next = root.querySelector("#guide-next");
      root.querySelectorAll("[data-guide-round]").forEach(
        (button) =>
          (button.onclick = () => {
            roundPage = +button.dataset.guideRound;
            draw();
          }),
      );
      root.querySelectorAll("[data-guide-resonance]").forEach(
        (button) =>
          (button.onclick = () => {
            plan[roundPage] = button.dataset.guideResonance;
            draw(true);
          }),
      );
      if (prev)
        prev.onclick = () => {
          page--;
          draw();
        };
      if (next)
        next.onclick = () => {
          page++;
          draw();
        };
      root.querySelector(".survival-guide-body").scrollTop = scrollTop;
      if (focusAttribute) {
        let target = root.querySelector(
          `[${focusAttribute}="${CSS.escape(focusValue)}"]`,
        );
        if (!target || target.disabled)
          target = root.querySelector("#guide-page-status");
        target?.focus({ preventScroll: true });
      }
    }
    const resize = () => draw(true);
    phone.addEventListener("change", resize);
    draw();
    root.querySelector("#guide-back").focus({ preventScroll: true });
    return () => {
      phone.removeEventListener("change", resize);
      root.classList.remove("survival-guide-open");
    };
  }
  window.RoamSurvivalGuide = { mount, loadout, build, rolePortrait, fallbackSlot };
})();
