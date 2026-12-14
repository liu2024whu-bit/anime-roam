/* Walkthroughs for the game menus, live rounds and decision screens. */
(() => {
  "use strict";

  const step = (target, title, body, options = {}) => ({ target, title, body, ...options });
  const otherChoices = [".survival-choice-grid > button:nth-child(2)", ".survival-choice-grid > button:nth-child(3)",
    "#survival-choice-guide"];
  const factoryCategory = '#factory-shop-tabs [aria-pressed="true"]';
  const factoryWorkshopStep = '.factory-shell:has(> #factory-overlay[hidden]) :is(.factory-shop.open #factory-shop-tabs, #factory-shop-tabs[data-category-chosen]) [aria-pressed="true"]';
  const factoryUpgrades = ':is([data-buy-upgrade="power"], [data-buy-upgrade="mouse"], [data-buy-upgrade="detector"])';
  const factoryUpgradeGuide = {
    tools: "先看看草剪还可以升几级。草剪升级后每次能清掉更多草料，扩大范围能同时照顾相邻的草层。清理器在完成第一张订单后开放。",
    auto: "机械鼠会自己找草料，吸草机会清理表层，压草可以提高售价。设备卡上写着价钱和升级后的效果。",
    explore: "大号背篓能多装草料。买到探测器后，从下方点「探测」就能看见信号圈。升级会让圈更小，也会多留几秒找针。",
  };
  const soundSetting = step('body.game-mode main button[id$="-sound"]', "想安静玩，可以关掉声音",
    "点一下关闭声音，再点一下打开。几款游戏共用这个开关，换个游戏也会记住你的选择。",
    { optional: true, section: "游戏声音" });
  const games = {
    play: {
      overlay: "#survival-overlay",
      intro: [
        step([".survival-role-grid [aria-pressed='true']", ".survival-work-tabs", "#survival-overlay h1"],
          "先挑一个熟悉的角色", "上面按作品分组。选中角色后看看他的起手招式，想试远程还是近身，这一步就能决定。",
          { section: "挑人出战", avoid: [".survival-work-tabs", ".survival-support"] }),
        step([".survival-support [aria-pressed='true']", ".survival-support"],
          "给角色找个照应", "援护会在战斗中定时赶到。想在包围里多些余地，可以选一位队友，停在名字上能看他的招式。"),
        step(["#survival-guide", "#survival-codex"], "想试的招式可以先搭好",
          "不熟悉时可以用预设。想细挑，再打开「自选搭配」，先选武器和四轮共鸣。技能图鉴能查两招放在一起有什么效果。",
          { section: "选好这一局的打法", avoid: ["#survival-codex", "#survival-start"] }),
        step([".survival-mode [aria-pressed='true']", "#survival-start"], "先试一场标准生存",
          "标准生存是五分钟，适合先熟悉走位和冲刺。想试更久可以选无尽。自己选技能时，开打前还会先挑一项开局共鸣。",
          { avoid: ["#survival-start", "#survival-auto"] }),
      ],
      round: [
        step(".survival-vitals", "顺着空地走，等机会捡经验",
          "用 WASD 或方向键走位，也可以点一下地面让角色过去。敌人聚过来时，先沿空处绕开，等退路空出来再回去捡经验。\n\n左上能看到生命和经验。经验攒满后，战斗会暂停，让你选一招。",
          { section: "走位与脱身", avoid: ["#survival-clock", "#survival-minimap"] }),
        step("#survival-dash", "把冲刺留给快被围住的时候",
          "按空格冲出包围。冲刺结束后，趁金线还亮着再按一次，就能折返拾取经验，让沿途的敌人减速。机会只有 1.2 秒。折返后，下次冲刺要多等 1 秒。瞬闪成功能省下这 1 秒，还能攒奥义，攒满后按 E。",
          { avoid: ["#survival-ult"] }),
        step("#survival-minimap", "点小地图，沿路收花灯",
          "点一下花灯或补给点，角色就会朝那里走。路上遇到敌人，用方向键或摇杆绕开，也可以右键停下。灰色的补给点暂时不能用。\n\n开局十秒后，三盏花灯会出现在附近。十二秒内走进三个光圈，就能收回地上的经验，冲刺也能立刻再用。",
          { avoid: ["#survival-clock", "#survival-pause"] }),
        step(["#survival-weapons button", "#survival-weapons", "#survival-level"], "从手里已有的招式挑升级",
          "这里能看这一局已经带了哪些武器。比如这一轮打得顺，就沿着已经常用的招式升级，再给它需要的天赋留个位置。想换一种打法，可以在选招页面先翻进化手册。",
          { section: "把这一局的招式搭起来", avoid: ["#survival-pause", "#survival-ult"] }),
        step("#survival-pause", "拿不定主意，先暂停查一眼",
          "按 P 或点暂停，能看本局配装和技能图鉴。看好下一步想补什么，再回到刚才的位置继续。"),
      ],
      scenes: [
        [".survival-guide", [
          step(".survival-guide-tabs", "按武器、天赋和共鸣查搭配", "先选要查的分类。武器卡上写着进化需要几级武器和天赋。「组合」里能看哪些招式能搭在一起。"),
          step(["#guide-apply", "#guide-return", "#guide-back"], "查完可以回到刚才的地方",
            () => document.querySelector("#guide-apply")
              ? "在出战前配好了招式，可以点「使用这套技能」。只想翻翻图鉴，就用上面的返回按钮。"
              : "看好以后，点图鉴里的「返回」。从共鸣、强化或暂停进来的，都能回到刚才那一页。"),
        ]],
        [".survival-choice-grid [data-resonance]", [
          step("[data-resonance]", "从这三种共鸣里选一种",
            "常驻共鸣会自己生效，标着「Q 技能」的要按 Q。选好后，收起讲解，再按卡片上的数字键确认。",
            { avoid: otherChoices }),
          step("#survival-choice-guide", "手边的招式能否搭上", "进化手册可以随时翻，选之前先看这项共鸣能不能帮到当前阵容。"),
        ]],
        [".survival-choice-grid", [
          step(".survival-choice-grid button", "升级了，给这一局选一招",
            "强化旧招或补新招。武器 5 级加对应天赋 2 级可进化。收起讲解，按卡上的数字键。",
            { avoid: otherChoices }),
          step(["#survival-reroll:not(:disabled)", "#survival-choice-guide"], "想换个思路，先查再选", "进化手册能查武器搭什么天赋。现有几项都不合适时，有剩余次数就可以换一批。"),
        ]],
        ["#survival-resume", [
          step("#survival-resume", "歇一会儿，再接着打", "「继续挑战」会回到刚才的位置。想先想想下一步要练哪一招，可以展开本局配装，或者翻技能图鉴。",
            { avoid: [".survival-build", "#survival-build-book"] }),
          step(".survival-build > summary", "核对这一局已经选了什么", "展开可以看武器等级、已经添过的共鸣和进化条件。想查还没选到的招式，再打开旁边的技能图鉴。"),
          step("#survival-shake", "想看得稳一点，可以关掉震动",
            "冲刺和受到攻击时，画面可能会晃。容易看花眼的话，把「屏幕震动」关掉，下次开局也会沿用这个设置。",
            { section: "调整画面，或结束挑战", avoid: ["#survival-cashout", "#survival-resume"] }),
          step("#survival-cashout", "想收手了，可以在这里结算",
            "点「结束并结算」，这局就结束了，会显示撑过的时间和拿到的晶石。想接着打，用「继续挑战」。",
            { avoid: ["#survival-resume", "#survival-shake"] }),
        ]],
        [".survival-result", [
          step(".survival-result-grid", "看看这次撑了多久", "这里能看坚持的时间、击破数、等级和拿到的晶石。想知道这次练了哪几招，可以展开下方的「本局招式」。",
            { avoid: [".survival-result-weapons > summary", ".result-actions"] }),
          step("#survival-select", "换个角色，或者再试一次", "点「再来一局」会继续用原来的角色和模式。想换人或换搭配，从「选择角色」回出战页。"),
        ]],
      ],
    },
    needle: {
      overlay: "#factory-overlay",
      intro: [
        step([".factory-intro h1", "#factory-start"], "边剪草，边找埋在里面的银针",
          "先用草剪清出第一片草料。卖草换来的金币能添工具，找到的针则要送回展台。针都回去了，才会开下一垛。",
          { section: "弄清这一垛要做什么" }),
        step([".factory-intro-controls", "#factory-start"], "转到背面看看",
          "按住鼠标右键拖动，就能绕着草垛看一圈。看到金穗时，点一下就能剪。"),
        step(["[data-factory-mode][aria-pressed='true']", "#factory-start"], "选个自己舒服的清理速度",
          "想一边找针一边看设备，就选慢慢经营。想让手动清理和机器都快一点，就选快速清理。",
          { section: "选好节奏，再开工", avoid: ["#factory-start"] }),
        step("#factory-start", "上一垛还剩一点时，可以接着来",
          "初次进来从第一垛开工。回来看到「继续经营」，就能接上当前浏览器保存的进度。"),
      ],
      round: [
        step("#factory-work", "从哪儿下剪都行",
          "按住左键连续剪草，点「开始清理」让草剪自己干活。想朝一个地方深挖，按住 Shift 单击草垛，或把鼠标移过去按 D。触屏上长按再松手就行。挖到针会自动停，也可以随时点一下停下来。",
          { section: "把草料换成金币", avoid: ["#factory-sell", "#factory-bag"] }),
        step(["#factory-sell", "#factory-bag"], "腾出背篓再接着剪",
          "背篓装满后，输送带会自动卖出草料。想早点凑够升级的钱，随时可以点「出售」。",
          { avoid: ["#factory-work", "#factory-shop-toggle"] }),
        step("#factory-grain", "草垛上藏着七束金穗",
          "每剪下一束就有金币。攒满三束，可以再换一笔钱添设备，或请松鼠帮忙挖出一根银针。针露出来后，记得拾取。",
          { also: "#factory-grain-example", avoid: ["#factory-collect", "#factory-work"] }),
        step(["#factory-detect", '[data-shop-tab="explore"]', "#factory-shop-toggle"], "朝有反光的地方找针",
          "草剪开后留意金属反光。工具工坊的「探索」能添探测器，装好后点「探测」，沿标出的区域继续清理。",
          { section: "找针，再送回展台", avoid: ["#factory-deliver", "#factory-collect"] }),
        step(["#factory-next", "#factory-collect", "#factory-stage", "#factory-shop-toggle"], "找齐银针，再换一垛", () => {
          if (document.querySelector("#factory-next"))
            return "这一垛的银针都归位了。点「换下一垛」能继续找针，已经买下的工具和设备会一起带过去。";
          return "银针露出来后，点「拾取银针」就会直接归位。右侧能看到还缺几根。一时找不着，可以转到草垛背面，或用探测器缩小范围。";
        }, { avoid: ["#factory-coins", "#factory-detect", "#factory-work"] }),
      ],
      scenes: [
        ["#factory-retry", [
          step("#factory-retry", "再试一次打开工坊",
            "点「重新加载工坊」，从这一步再试一次。成功打开后可以继续上次的草垛。也可以返回大厅，先玩另一款。"),
        ]],
        ['#factory-overlay[data-scene="pause"]', [
          step("#factory-start", "这垛草还在原地", "上面能看到已经找回多少根银针。准备好了点「继续经营」，回到刚才那垛草。",
            { avoid: [".factory-mode", ".factory-intro-lead"] }),
          step('#factory-overlay [data-factory-mode][aria-pressed="true"]', "重新开工前也能换速度",
            "想把这一垛剪得快一些，可以切到「快速清理」。草垛、工具和已送回的银针都会保留。"),
        ]],
        [factoryWorkshopStep, [
          step(factoryCategory, "先认这一栏的设备",
            "「清理」能换一把更快的草剪，「自动化」能让机器帮着剪草和卖草，「探索」能扩背篓、添探测器。",
            { avoid: ["#factory-upgrades", "#factory-coins"] }),
          step(factoryUpgrades, "看清这一项能帮什么忙",
            () => factoryUpgradeGuide[document.querySelector(factoryCategory)?.dataset.shopTab] || "",
            { avoid: ["#factory-shop-tabs", "#factory-detect", `#factory-upgrades .factory-upgrade:not(${factoryUpgrades})`] }),
        ]],
      ],
    },
    tiles: {
      overlay: "#tiles-overlay",
      get intro() {
        const begin = document.querySelector("#tiles-continue")
          ? step("#tiles-continue", "从上次的那副牌接着玩",
            "「继续」会带你回到上次的牌面，暂存槽和道具次数也在。想挑战另一关，可以点下面的关卡。普通关卡只保留最近开的一局。",
            { section: "选一副牌", avoid: [".tiles-today", ".tiles-level-grid"] })
          : step("#tiles-start", "第一关只有十二张牌",
            "先拿露在外面的牌。三张图案一样就会消掉，也会给暂存槽腾位置。小牌盘适合练习怎么把下层翻出来。",
            { section: "先试一副小牌", avoid: ["#tiles-direct", ".tiles-today-copy"] });
        return [
          begin,
          step("#tiles-daily-start", "有一会儿空闲，就试试今日牌局",
            "今日牌局每天换一副牌。当天玩到一半，点「继续短局」就能接上。今日牌局和普通关卡各自保存进度。",
            { avoid: [".tiles-level-grid", ".tiles-today-copy"] }),
          step(["#tiles-direct", "#tiles-start"], "第二关一百四十四张，只有六格",
            "这一关牌叠得深，暂存位只有六格。看到两张一样的，可以先找第三张在哪一层。如果为了翻它还要多拿几张，就先算算槽位装不装得下。想看这一关的布局，可以从这里直接开始。",
            { section: "进第二关前先看槽位", avoid: ["#tiles-start", "#tiles-daily-start"] }),
          step(["#tiles-direct .tiles-level-rule", "#tiles-direct"], "最后一格还有机会接牌",
            "第二关遇到金角时，拿走那张会翻出第三张同图牌，可以再接一手消掉。进入牌局后看槽位旁的提示。"),
        ];
      },
      get round() {
        const hint = "#tiles-board .hinted:not([hidden])";
        const begin = document.querySelector(hint)
          ? step(hint, "先拿带箭头的那张",
            "箭头指向下一手，暂存槽下方写着怎么配对。退出讲解后，点这张牌就能接着玩。",
            { section: "拿牌与消除", avoid: ["#tiles-tray", "#tiles-message", ".tiles-tools"] })
          : step(["#tiles-board button[tabindex='0']", "#tiles-progress"], "沿着亮出来的牌往下拿",
            "直接点一张，或用方向键选牌、回车取牌。下面的牌被遮住时，先取压在它上面的牌，露出来才能拿。",
            { section: "拿牌与消除", avoid: ["#tiles-board", "#tiles-tray"] });
        return [
          begin,
          step("#tiles-tray", "槽里有一对时，优先找第三张",
            "点槽里的一张牌，或按对应的数字，同图的牌就会挂上红签。再点「找牌」，如果三步内能凑齐一组，箭头会带你一步步拿。找不到时不扣提示次数。",
            { avoid: ["#tiles-board", ".tiles-tools"] }),
          step("#tiles-lamp", "三步内再消一组，灯笼就亮了",
            "灯亮时，把鼠标移到牌上，就能预览拿走它会翻出哪些牌。看见金星，说明下面正好有一张能凑成三张。每次消除后都有三步续灯，慢慢想，时间不限。",
            { avoid: ["#tiles-board", "#tiles-tray", "#tiles-level"] }),
          step([".bridge-start", ".bridge-end", "#tiles-space"], "只剩一格，先看看有没有金角",
            "最后一格优先用来凑三张。出现带金角的牌时，拿走它能翻出第三张，接着取亮着金边的那张就能消开。",
            { section: "槽位快满时", avoid: ["#tiles-tray", "#tiles-message"] }),
          step(["#tiles-undo:not([hidden])", "#tiles-hint:not([hidden])", "#tiles-pause"], "卡住时先想好要撤哪一步",
            "有撤回次数时可以收回刚才一手。提示能帮你找下一张，洗牌会重排图案并清掉旧的撤回记录。每关提供的道具和次数写在下方。",
            { avoid: ["#tiles-tray", "#tiles-shuffle", "#tiles-hint", "#tiles-pause"] }),
        ];
      },
      scenes: [
        ["#tiles-practice-exit:not([hidden])", [
          step(["#tiles-board .hinted:not([hidden])", "#tiles-board button[tabindex='0']", "#tiles-progress"], "三步里试着消掉一组",
            () => document.querySelector("#tiles-board .hinted")
              ? "跟着箭头拿牌。每拿对一张，箭头就会移到下一张。练习只重走这三步。"
              : "先想办法翻出同图的牌。拿不准就多试几种顺序，这段练习从原来的牌局单独取出。",
            { avoid: ["#tiles-tray", "#tiles-message", "#tiles-practice-exit"] }),
          step("#tiles-practice-exit", "想对照刚才的走法，可以回看", "返回复盘，就能看原本的牌槽和最近几步。练习中的取牌会留在这段练习里。"),
        ]],
        ["#tiles-resume", [step("#tiles-resume", "这副牌先留着",
          () => document.querySelector("#tiles-practice-exit:not([hidden])")
            ? "继续可以回到练习中的这一步。「重置残局」会回到练习起点，想重看失败经过就点「返回复盘」。"
            : "暂停会保存当前牌面和暂存槽。回到选关后也能点「继续」接着玩。想从头排一遍，可以重新开始。",
          { avoid: [".tiles-result-actions"] })]],
        ["#tiles-practice-again", [step("#tiles-practice-again", "用三步再试一次",
          () => document.querySelector("#tiles-practice-guide")
            ? "可以自己换个顺序再试。想看牌怎么拿，「跟着走一遍」会依次标出要拿的牌。"
            : "这一手已经消开了。可以再练一遍，也可以回到原来的败局，看看当时有哪些走法。",
          { avoid: ["#tiles-practice-guide", "#tiles-practice-review"] })]],
        ['#tiles-overlay[data-scene="review"]', [
          step([".tiles-review", ".tiles-result h1"], "先回看槽位怎么被占满", "最近取过的牌和当时还剩几格都列在这里。出现「练这个残局」时，可以专练卡住的几步。",
            { avoid: ["#tiles-revive", ".tiles-result-actions"] }),
          step("#tiles-revive", "从出错那一步接回去", "点「撤回最后一步」会用掉一次撤回，回到拿最后一张牌之前。前面的走法会保留，可以从这里换个顺序。",
            { optional: true, avoid: [".tiles-review", ".tiles-result-actions"] }),
          step(".tiles-result-actions", "还想玩这副，还是挑一副新的？",
            () => document.querySelector("#tiles-new")
              ? "重玩会按这副牌开局时的排法重新开始。想试新的排法，点「换一副新牌」。想练别的关，再点「选择关卡」。"
              : "「重玩这副牌」会回到这一局的起点。想试别的关卡，可以回选关。",
            { avoid: ["#tiles-revive", ".tiles-review"] }),
        ]],
        ["#tiles-next", [step("#tiles-next", "过关后可以接着玩",
          () => {
            const scene = document.querySelector("#tiles-overlay").dataset.scene;
            if (scene === "daily-complete")
              return "今天的成绩已经记下。可以重玩今日牌局，或回到选关看看其他牌局。";
            if (scene === "final-complete")
              return "这已经是最后一关。「再挑战一副终局」会换一套排法。想试刚才那副，可以点「重玩本关」。";
            return "点这里进入下一关。想把同一副牌玩得更顺手，可以点「重玩本关」。";
          }, { avoid: [".tiles-result-actions"] })]],
      ],
    },
    tower: {
      overlay: "#ct-overlay",
      intro: [
        step(["[data-stage]:not(:disabled)", "#ct-overlay h1"], "先选今天要守的路线",
          "路线卡上写着波数和入口数量。点一关会先看到简报，可以读完来敌再开始布防。通关后能解锁下一条路线。",
          { section: "挑路线，读简报" }),
        step([".ct-mode [aria-pressed='true']", "[data-stage]:not(:disabled)"], "难度先按自己熟悉的节奏选",
          "想仔细认路口，可以先选轻松。熟悉了敌人从哪来，再用标准或精英试同一条路线。"),
        step([".ct-heroes [aria-pressed='true']", "[data-stage]:not(:disabled)"], "进场前选一位守护者",
          "守护者随队出发。选好阵容后再看关卡简报，碰到陌生敌人，先确认哪些路口需要多留一座塔。",
          { section: "带着阵容出发", avoid: [".ct-level-grid"] }),
        step(["#ct-camp", "#ct-overlay h1"], "攒到星星再考虑营地强化",
          "通关拿到的星能给营地添强化。刚开局可以先打一条路线，遇到确实难守的关，再回来挑适合的强化。"),
      ],
      round: [
        step(["#ct-wave-info[open]:not([hidden]) .ct-wave-preview", "#ct-wave-info:not([hidden]) > summary", "#ct-stats"], "看看接下来有哪些敌人",
          () => {
            const forecast = document.querySelector("#ct-wave-info");
            if (forecast?.hidden) return "最后一波已经开始。战场上方能看剩余生命和波次，先守好还在漏怪的那段路。";
            if (forecast?.open) return "这里列着下一波敌人的种类和数量。沿金色虚线找拐角，沿蓝色点线看飞行敌人会经过哪里。讲解结束后，按 Esc 收起情报。";
            return "点开敌情，下一波的路线会亮起来。金色虚线沿着山路走，蓝色点线是飞行路线，可以提前留一座能对空的塔。";
          },
          { section: "认路与布防", avoid: ["#ct-bottom", "#ct-stats"] }),
        step(["#ct-context:not([hidden])", "#ct-stats"], "算好金币，再决定造塔还是升级",
          "点空塔位能看造价，点已有的塔能看射程和升级效果。已有火力够守一条路时，可以把金币留给另一处缺口。"),
        step(["#ct-next-wave:enabled", "#ct-speed"], "按看得清的节奏开波",
          () => document.querySelector("#ct-next-wave:disabled")
            ? "敌人正在进场时，可以把速度切回 1×，看清从哪段路漏过去。拿不准就点旁边的暂停，看好再接着守。"
            : "塔放在拐角附近，敌人在射程里的时间更长。敌人还没清完就提前迎敌，可以多拿 12 金币，但要同时守住两波。打完再开，倒计时每剩一秒多拿 1 金币。",
          { section: "把握开波节奏", avoid: ["#ct-wave-info", "#ct-pause"] }),
        step(["#ct-reinforce", "#ct-meteor"], "来不及补塔时，把援军落在路上",
          "按 Q 叫援军，按 E 选陨星。选了技能后还要在地图上定落点。援军能堵缺口，敌人挤在一处时更适合落陨星。",
          { avoid: ["#ct-meteor", "#ct-next-wave"] }),
        step("#ct-kite", "在拐角放一只纸鸢",
          "按 R 或点「放纸鸢」，再选一段路。风圈能让敌人慢下来，最多持续 6 秒。圈里敌人多时，提前收线可以换金币。击败 8 个敌人后，又能放一只。",
          { avoid: ["#ct-next-wave", "#ct-meteor"] }),
      ],
      scenes: [
        [".ct-camp-grid", [
          step(".ct-camp-grid", "通关后用星章换强化",
            () => document.querySelector("[data-camp]:enabled")
              ? "升一级需要两颗星。开局缺金币就看远征补给，想更早再次用援军或陨星就看法术研修。强化会带到后面的关卡。"
              : "升一级需要两颗星，每项最多三级。现在可以先看强化效果，再回地图打一关拿星。",
            { avoid: ["#ct-map-back"] }),
        ]],
        [".ct-brief", [
          step(".ct-threats", "先记住最难拦的一类敌人", "简报列出了这条路会出现的敌人。飞行敌人需要能对空的塔，遇到血厚的敌人，可以把火力留在他们经过的拐角。",
            { avoid: ["#ct-start", "#ct-brief-back", "#ct-challenge"] }),
          step("#ct-start", "阵容看好，就进场布防", "先看看入口和拐角在哪儿。这里进的是布防阶段，可以先放好塔，再决定何时开始第一波。",
            { avoid: ["#ct-brief-back", ".ct-threats", "#ct-challenge"] }),
        ]],
        ["#ct-resume", [step("#ct-resume", "布好的塔还在", "继续会回到现在的波次，塔位、金币和技能也都在。重试会从本关起点再来，回远征地图，本场也会结束。",
          { avoid: ["#ct-pause-retry", "#ct-exit-map"] })]],
        [".ct-relic", [
          step("[data-relic]", "先挑一种最能帮上忙的祝福",
            "每次可以从三种里选一种。先对照已经布好的塔。弩塔多，可以留意额外箭矢和射程，炮台多就看看有没有能加强清障的祝福。",
            { avoid: ["#ct-relic-heading", "#ct-stats", '[data-relic="1"]', '[data-relic="2"]'] }),
          step(".ct-relic-grid", "选定后接着守这一关",
            "可以直接点卡片，也可以按 Tab 找到想选的那张，再按回车。选完回到原来的波次，祝福会陪你守到本关结束。",
            { avoid: ["#ct-relic-heading"] }),
        ]],
        [".ct-result", [
          step(".ct-result > p", "看看刚才的战果",
            () => document.querySelector('.ct-result[data-result="won"]')
              ? "剩余生命决定这次拿几颗星。远征地图会保留这关的最高星数，累积的星章还能拿到营地换强化。"
              : "这里记下防线失守前击破了多少敌人、清开了多少障碍。再战时，可以先在刚才最容易漏怪的地方补火力。",
            { avoid: [".ct-result-stars", ".ct-result .ct-dialog-actions"] }),
          step(".ct-result .ct-dialog-actions", "决定下一场怎么守",
            () => document.querySelector("#ct-result-next[data-next-stage]")
              ? "点「下一关」能先看下一段路的简报。想用另一套阵容守这一关，可以点「再战本关」。下方也能回游戏大厅。"
              : "想马上重来，可以点「再战本关」。回到「远征地图」后，还能换难度或守护者。下方也能回游戏大厅。",
            { avoid: [".ct-result > p", ".ct-result > a"] }),
        ]],
      ],
    },
    defense: {
      overlay: "#tower-overlay",
      intro: [
        step(["[data-defense-world][aria-pressed='true']", "#tower-start"], "先从地形图找个能守的营地",
          "可以在不同地形上自由布防。白天开矿、建塔，夜里护住核心。选地形时看看开阔地和障碍离核心有多远。",
          { section: "挑一块地建营", avoid: ["#tower-start"] }),
        step(["#defense-ore", "[data-defense-world][aria-pressed='true']"], "想先练建造，可以多留几处矿脉",
          "矿脉分布也能在开局前选。想熟悉矿场和布防，先挑容易找到矿脉的开局，进场后再逐步铺开。"),
        step([".tower-mode [aria-pressed='true']", "#tower-start"], "看看要用多紧的节奏守夜",
          "初次熟悉可以选休闲。想试布局能不能撑住，再提高难度。守过五夜后还可以继续打无尽。",
          { section: "选难度，开新营地或接着守" }),
        step(["#defense-continue", "#tower-start"], "已经建好的营地，可以继续守",
          "营地保存在当前浏览器。要接着原来的布局就点「继续上次营地」，要换地形就点「新建营地」。"),
      ],
      round: [
        step(["#tower-build-menu button", ".defense-palette nav"], "有了收入，才能把火力一点点铺开",
          "从建造栏选设施，再点地图放置。矿场要建在金色矿脉上。铺城墙和地刺可以拖出一段，松手前能看到格数和总价。",
          { section: "开矿与布防", avoid: ["#tower-message", "#tower-gold"] }),
        step(["#defense-home", "#tower-pan"], "巡一圈外围，再回到核心",
          "拖空地或切换「拖动视角」能挪地图，滚轮缩放。「回到核心」带你回营地中心，便于看哪侧还留着缺口。",
          { avoid: ["#tower-night", "#tower-base"] }),
        step("#defense-overview", "看看下一批敌人从哪儿来",
          "敌人会从箭头那一侧进场。金色是矿脉，青色是设施，红点是敌人。点一下小地图就能过去，也可以拖动白框巡视营地。",
          { optional: true, avoid: ["#tower-night", "#defense-home"] }),
        step(["#tower-night:enabled", "#tower-timer"], "绕核心看一圈，有没有缺口",
          () => document.querySelector('#tower-night[data-phase="night"]')
            ? "夜里按 F 或点「定位来敌」，就能看到最靠近核心的敌人。金色圆圈标出它刚才的位置，能量够时可以紧接着按 Q 放星落。倒数结束后，还要清掉剩余的敌人。"
            : "倒计时告诉你还剩多久入夜。可以趁白天绕核心看一圈，把敌人常来的方向留给射程够的塔。布好之后，也可以提前入夜。",
          { section: "入夜与应急", avoid: ["#defense-home", "#tower-timer"] }),
        step(["#tower-strike", "#tower-freeze"], "危急时看能量，选一招解围",
          "把鼠标放到要照顾的地方，按 Q 放星落。按 E 冰封能让场上的敌人暂时慢下来。两招都需要能量，也会冷却。",
          { avoid: ["#tower-energy", "#tower-freeze"] }),
      ],
      scenes: [
        ["#defense-help-back", [
          step("#defense-help-building", "查好规则，再回营地试一手", "想铺一段墙或地刺，可以先看拖放怎么收费、刚建错的一段怎么撤回。准备清理地形时，再看下一段，免得顺手给敌人开了近路。",
            { avoid: ["#defense-help-back"] }),
          step("#defense-help-power", "看看哪种塔入夜后还撑得住", "开矿和商会负责攒金币，日耀塔负责攒能量。选好了火力，回营地可以点已有的塔核对射程和升级花费。",
            { avoid: ["#defense-help-back"] }),
          step("#defense-help-back", "接着守刚才的营地", "点继续守城或按 Esc，就能回到刚才的营地。之前选好的建筑还在，可以接着放。"),
        ]],
        ["#tower-resume", [step("#tower-resume", "暂停一下，等你继续", "歇一会儿再回原营地。想换布局，也可以重新部署。")]],
        [".tower-reward", [step("[data-tower-perk]", "守住一夜，选一项强化", "看看下一晚缺什么。选中的强化会帮营地抵御后面的围攻。")]],
        ["#tower-again", [step(["#tower-endless", "#tower-again"], "看看这座营地守到了哪一夜",
          () => document.querySelector("#tower-endless")
            ? "五夜守下来了，可以接着打无尽围攻。想换地形或重排火力，也可以点「重新部署」。"
            : "这里记录守到第几天、击破的敌人和还在的建筑。想再试一次，可以点「重新部署」，先补上刚才容易失守的位置。")]],
      ],
    },
  };

  function current(kind) {
    const game = games[kind];
    if (!game) return null;
    if (document.querySelector(".game-loading #retry-game")) return [
      step("#retry-game", "这次没能打开游戏", "点「重新加载」再试一下，也可以返回大厅，先玩另一款。"),
    ];
    if (document.querySelector(".game-loading")) return [
      step(".game-loading-copy, .game-loading h1", "正在准备这一局", "先等场景和玩法资源读完。也可以返回游戏大厅，换一款先玩。"),
    ];
    const screen = game.scenes?.find(([selector]) => {
      const element = document.querySelector(selector);
      return element?.getClientRects().length && !element.closest("[hidden], [inert]");
    });
    if (screen) return screen[1];
    return document.querySelector(game.overlay)?.hidden ? [...game.round, soundSetting] : game.intro;
  }

  window.RoamGameGuide = { current };
})();
