/* 人物专题的策展内容。仅使用官方人物资料，不修改共享作品与生日数据。 */
(() => {
  "use strict";
  const { D, esc, icon, motion, routeParams, availableImage } = window.Roam;
  const media = "assets/media/";
  const sceneImage = file => file ? availableImage(media + file) : "";
  const narutoSource = "https://naruto-official.com/en/news/01_1903";
  const obitoSource = "https://naruto-official.com/en/news/01_1706";
  const kimetsuSource = "https://kimetsu.com/anime/hashirageikohen/character/";
  const heiSource = "https://luoxiaohei-movie.com/1st/character/";
  const heiSequelSource = "https://luoxiaohei-movie.com/2nd/character/";
  const kakashiChronicles = "https://naruto-official.com/en/anime/naruto2/list/01_564";
  const kakashiObitoAnime =
    "https://naruto-official.com/en/anime/naruto2/list/01_819";
  const profiles = {
    kakashi: {
      name: "旗木卡卡西",
      subtitle: "第七班的老师",
      image: "topic-naruto-kannabi-01.jpg",
      caption: "《卡卡西外传》前篇",
      source: narutoSource,
      role: "kakashi",
      description:
        "卡卡西平时懒洋洋地眯着眼，演习时还有空翻书。佐助和小樱把午饭递给被绑在木桩上的鸣人，他板起脸，最后宣布三个人一起过关。年少时的卡卡西比谁都讲规矩，在神无毗桥任务里，最先决定回头救琳的是带土。",
      abilities: ["写轮眼", "雷切", "团队战术"],
      moments: [
        [
          "两只铃铛，三名学生",
          "三个人起初各打各的，卡卡西还有空腾出一只手看书。休息时，佐助和小樱把饭递给绑在木桩上的鸣人。卡卡西板着脸走过来，吓了他们一跳，接着宣布第七班全员通过。",
          "漫画第2卷 · 第8话",
          narutoSource,
        ],
        [
          "波之国，老师也需要援手",
          "再不斩用水牢困住卡卡西。鸣人和佐助临时想出办法，逼他松开了手。第一次抢铃铛时，他们还各打各的。这回，他们合力救出了老师。",
          "漫画第2卷 · 第12—17话",
          narutoSource,
        ],
        [
          "把千鸟交给佐助",
          "为了让佐助赶上中忍考试，卡卡西带他练体术，也把自己少年时创出的千鸟教给了他。后来，佐助和鸣人在医院屋顶交手，卡卡西赶来拦住了两个人。",
          "漫画第13卷 · 第111—113话",
          narutoSource,
        ],
        [
          "神无毗桥，回去救琳",
          "卡卡西刚升上忍，就接下了神无毗桥的任务。琳被掳走后，带土执意去救她，卡卡西起初坚持原来的计划。他最后也转过身，跟上带土一起去找琳。",
          "漫画第27卷 · 第239—244话",
          obitoSource,
        ],
        [
          "相信鸣人会走得更远",
          "卡卡西让鸣人用影分身一起练习，把许多份练习的经验攒到一个人身上。鸣人琢磨着怎么让螺旋丸带上风，卡卡西已经在期待，有一天这个学生会超过四代火影。",
          "漫画第36卷 · 第321话",
          narutoSource,
        ],
        [
          "再次站在带土面前",
          "神威空间里，两个人一动手，画面就切回他们小时候的对练。招式还很熟悉，能说的话已经很少。卡卡西还记得小时候的带土，也知道自己这一次得拦住他。",
          "动画官方剧情 · 卡卡西VS带土",
          kakashiObitoAnime,
        ],
      ],
      relations: [
        ["obito", "宇智波带土", "水门班的队友。临别前，带土把左眼留给了他"],
        ["naruto", "漩涡鸣人", "第七班的学生。后来在卡卡西的指导下修炼风遁"],
        ["sasuke", "宇智波佐助", "中忍考试前，曾跟着卡卡西学千鸟"],
      ],
    },
    obito: {
      name: "宇智波带土",
      subtitle: "水门班队员",
      image: "topic-naruto-obito-340.jpg",
      caption: "《卡卡西外传》后篇",
      source: obitoSource,
      role: "obito",
      description:
        "隔着老远，就看得见带土那副橙色护目镜。他遇上需要帮忙的人就停下来，集合迟到还要跟卡卡西拌几句嘴。这个一急就红了眼眶的少年，认真想过将来当上火影，要把护目镜也刻到火影岩上。",
      abilities: ["写轮眼", "神威", "时空间忍术"],
      abilitySource: "https://naruto-official.com/en/news/01_1355",
      moments: [
        [
          "那个总是迟到的少年",
          "去集合的路上，带土遇见需要帮忙的人，总要停下来。水门班出任务那天，他又迟到了，没少挨卡卡西数落。他也爱逞强，眼泪都快掉下来了，还说是沙子进了眼睛。",
          "漫画第27卷 · 第239—240话",
          obitoSource,
        ],
        [
          "先去救琳",
          "琳被掳走，带土想立即去救她。卡卡西还惦记着任务，谁也说服不了谁。带土一个人走了，后来卡卡西跟了上来。等他们真赶到琳身边，早已顾不上计较谁刚才说得更有道理。",
          "漫画第27卷 · 第241话",
          obitoSource,
        ],
        [
          "一份迟到的晋升礼物",
          "卡卡西替带土挡下攻击，伤了左眼。后来岩石落下来，换带土推开了卡卡西。他说上忍的贺礼还没送，就把自己的左眼留给卡卡西，请他照看琳。",
          "漫画第27卷 · 第242—244话",
          obitoSource,
        ],
        [
          "重逢之后的分岔",
          "受伤后，带土一心想重新站起来，赶回卡卡西和琳身边。等他终于跑到他们所在的地方，迎来的却是琳的死。那以后，他连自己的名字也舍下了。",
          "漫画第63卷 · 第602—606话",
          obitoSource,
        ],
        [
          "从鸣人身上看见自己",
          "鸣人谈起当火影时，带土仿佛看见了那个戴护目镜的自己。他想起琳如何替他加油，也想起他说过，等当上火影就要保护大家。原来这些事他一直记得。",
          "漫画第68卷 · 第651—653话",
          obitoSource,
        ],
        [
          "留给卡卡西的最后一份礼物",
          "临别时，带土把成为火影的愿望托付给鸣人，又回到卡卡西身边，送出第二份礼物。两人终于能像小时候那样，说上一会儿话。",
          "漫画第71卷 · 第687—688话",
          obitoSource,
        ],
        [
          "与卡卡西再次交锋",
          "这一回两人站在神威空间里，像又回到水门班的对练。小时候，打完还可以结和解之印。眼前的两个人，各自打定了主意。",
          "动画官方剧情 · 卡卡西VS带土",
          kakashiObitoAnime,
        ],
      ],
      relations: [
        ["kakashi", "旗木卡卡西", "少年时常拌嘴，神无毗桥上却都回头救过对方"],
      ],
    },
    giyu: {
      name: "富冈义勇",
      subtitle: "水柱",
      image: "giyu-episode02-03.jpg",
      caption: "《鬼灭之刃》柱训练篇第 2 话",
      source: kimetsuSource,
      role: "giyu",
      description:
        "雪地里那件两边花纹不同的羽织，很容易认出来。义勇话少，出手利落，看见祢豆子拼命护着哥哥，才收刀让炭治郎去找鳞泷。柱训练开始后，炭治郎一趟趟去找他。这位平时很少谈自己的水柱，那回说了很久。",
      abilities: ["水之呼吸", "拾壹之型 · 凪"],
      moments: [
        [
          "雪地里的兄妹",
          "那天，义勇先看见炭治郎拼命护住妹妹。炭治郎倒下后，变成鬼的妹妹又挡在了哥哥前面。义勇把刀收了起来，让炭治郎去找鳞泷。",
          "动画官方人物介绍",
          "https://kimetsu.com/anime/character/risshihen/",
        ],
        [
          "水柱的心事",
          "柱训练开始后，义勇一直没去。炭治郎收到主公的信，便上门找他，一连去了好几回。义勇最后说起锖兔。两人曾一起参加最终选拔，锖兔在那场选拔中丧生。",
          "柱训练篇 · 第2话官方剧情",
          "https://kimetsu.com/anime/hashirageikohen/story/?id=ep02",
        ],
      ],
      relations: [
        ["tanjiro", "灶门炭治郎", "初遇时得到义勇指点，后来又去劝他参加柱训练"],
        ["sanemi", "不死川实弥", "风柱，与义勇同在鬼杀队"],
        ["obanai", "伊黑小芭内", "蛇柱，身边总带着白蛇"],
      ],
    },
    sanemi: {
      name: "不死川实弥",
      subtitle: "风柱",
      image: "hashira-sanemi-official.jpg",
      caption: "《鬼灭之刃》柱训练篇",
      description: "实弥见到鬼，几乎从来不给对方开口的机会。碰上想追随自己的弟弟玄弥，他的话也一样冲。知道了兄弟俩的过去，才读得懂他为什么总想把玄弥推得离战场远一点。",
      source: kimetsuSource,
      abilities: ["风之呼吸"],
      relations: [["giyu", "富冈义勇", "回到水柱专题"]],
    },
    obanai: {
      name: "伊黑小芭内",
      subtitle: "蛇柱",
      image: "hashira-obanai-official.jpg",
      caption: "《鬼灭之刃》柱训练篇",
      description: "小芭内肩上总趴着一条白蛇。柱训练轮到他教剑，木桩上还绑着队友，挥刀时稍有偏差就会伤到人。剑士得先把这一刀练准。",
      source: kimetsuSource,
      abilities: ["蛇之呼吸"],
      relations: [["giyu", "富冈义勇", "回到水柱专题"]],
    },
    hei: {
      name: "罗小黑",
      subtitle: "黑猫妖精",
      image: "hei-sequel-xiaohei.png",
      caption: "小黑 ·《罗小黑战记2》官方立绘",
      portraitType: "sheet",
      source: heiSource,
      role: "hei",
      description:
        "小黑一身乌黑，眼睛圆溜溜，饿急了还得在街上找吃的。风息带他到了岛上，那顿欢迎饭总算能坐下来慢慢吃。后来跟着无限过海，他起初一心想溜，渐渐也肯挨近一点，学着把金属悬在空中。",
      abilities: ["御灵系 · 金", "空间系 · 转送"],
      abilitySource: heiSequelSource,
      moments: [
        ["岛上的新朋友", "小黑流浪时遇见风息，跟着他上了岛。岛上住着几个妖精，洛竹还张罗着给小黑办欢迎会。跑了这么久，小黑总算能坐下来吃顿饭。", "首部电影官方人物资料", heiSource],
        ["小白家来了只猫", "番剧从罗小白收留小黑讲起。她带回来的这只猫身上有不少古怪，小白倒很快就习惯了。有山新来串门，还有阿根和那只叫小皇的猫，大冒险也可以从一户普通人家的日常开始。", "番剧官方人物资料", "https://luoxiaohei-movie.com/tv/character/"],
        ["海上的那段路", "小黑跟着无限赶路时，起初总在找机会溜走。相处久了，他愿意跟无限学着操纵金属，也肯听他讲城里的人和事。两人走完这段路，小黑已经愿意叫他一声师父。", "无限 · 电影官方人物资料", heiSource + "?page=chara02"],
        ["跟师姐一起出门", "第二部电影里，小黑和鹿野一起接下新任务。鹿野也是无限教出来的，找人、赶路各有自己的办法。小黑这回有机会跑在师父前面，和师姐一起想办法。", "续作官方人物资料", heiSequelSource],
      ],
      relations: [
        ["wuxian", "无限", "小黑的师父，会馆的执行者"],
        ["fengxi", "风息", "在流浪途中帮助过小黑的妖精"],
        ["xiaobai", "罗小白", "收留受伤黑猫的少女"],
      ],
    },
    wuxian: {
      name: "无限",
      subtitle: "会馆执行者",
      image: "topic-wuxian-1.jpg",
      caption: "无限 · 电影官网动画场景",
      source: heiSource + "?page=chara02",
      role: "wuxian",
      description:
        "无限说话慢，出手很快，平时在妖精会馆做执行者。刚见面时，小黑满脑子都是怎么逃。海上的路长，两个人有了说话和练习的时间，无限就从怎么操纵金属教起。",
      abilities: ["御灵系 · 金", "空间系 · 己界（吞噬）"],
      abilitySource: heiSequelSource,
      moments: [
        ["同行的第一段路", "小黑起初处处防着无限，在海上还想着怎么溜掉。一路进了城，无限带他看人怎样生活，也教他试着用自己的能力。等再回想两人初见的场面，已经很难把他们和后来那对师徒放在一块儿想。", "无限 · 电影官方人物资料", heiSource + "?page=chara02"],
        ["人类和妖精之间", "无限在妖精会馆做事，经常要在两边打交道。风息在意妖精失去的住处，两个人在这件事上一直谈不拢。小黑跟过他们两个，知道他们各自惦记着什么。", "首部电影官方人物资料", heiSource],
      ],
      relations: [
        ["hei", "罗小黑", "从旅伴成为师徒"],
        ["luye", "鹿野", "在续作中登场，小黑的师姐"],
      ],
    },
    fengxi: {
      name: "风息",
      subtitle: "岛上的妖精",
      image: "topic-fengxi-1.jpg",
      caption: "风息 · 电影官网动画场景",
      source: heiSource + "?page=chara03",
      role: "fengxi",
      description:
        "风息能让藤蔓飞快地长起来，和几个朋友住在岛上。他待流浪的小黑很温和，带他回岛上住。说到妖精原先的家园，风息的语气就硬了，他一直想带伙伴们回去。",
      abilities: ["操纵植物", "木属性"],
      moments: [
        ["给小黑腾个地方", "风息把小黑领到岛上，大家很快就忙活着欢迎他。电影在这里慢下来，给几位妖精留了些吃东西、说闲话的时间。能安心待在一起，对这些常要搬家的朋友来说很珍贵。", "风息 · 电影官方人物资料", heiSource + "?page=chara03"],
        ["放不下的故乡", "风息一直惦记着妖精原先住的地方，也认定有些东西得靠自己夺回来。他越想让同伴有地方可去，和无限之间的分歧就越深。夹在中间的小黑，喜欢过岛上的生活，也记得路上遇到的那些人。", "首部电影官方人物资料", heiSource],
      ],
      relations: [
        ["hei", "罗小黑", "岛上的相遇，让小黑暂时有了落脚处"],
        ["luozhu", "洛竹", "一起生活的妖精伙伴"],
      ],
    },
    luozhu: {
      name: "洛竹",
      subtitle: "风息的伙伴",
      image: "topic-luozhu-1.jpg",
      caption: "洛竹 · 电影官网动画场景",
      source: heiSource + "?page=chara05",
      description:
        "提议给小黑办欢迎会的是洛竹。风息把人带回岛上，洛竹就想着，得让刚来的小家伙自在一点。他会操纵植物，也能借种灵看看周围的动静。",
      abilities: ["御灵系 · 木"],
      moments: [
        ["新朋友来了", "洛竹一见小黑，就想到要和大家一起给他办个欢迎会。岛上的人已经在一起生活了很久，他还是特地为刚到的那一个张罗了一回。", "洛竹 · 电影官方人物资料", heiSource + "?page=chara05"],
      ],
      relations: [
        ["fengxi", "风息", "一同生活的伙伴"],
        ["hei", "罗小黑", "想为新朋友办一场欢迎会"],
      ],
    },
    nezha: {
      name: "哪吒",
      subtitle: "会馆执行者",
      image: "topic-nezha-1.jpg",
      caption: "哪吒 · 电影官网动画场景",
      source: heiSource + "?page=chara08",
      description:
        "顶着两个发髻的哪吒，是会馆总部派来的执行者。看上去一脸不耐烦，真有事要出手时，他往往已经到了。",
      abilities: ["会馆执行者"],
      relations: [["wuxian", "无限", "同为会馆的执行者"]],
    },
    xiaobai: {
      name: "罗小白",
      subtitle: "小黑的朋友",
      image: "hei-tv-xiaobai-official.jpg",
      caption: "罗小白 ·《罗小黑战记》番剧官方人物图",
      source: "https://luoxiaohei-movie.com/tv/character/",
      description:
        "罗小白把受伤的小黑猫抱回家，就这样多了个伙伴。等发现他身上那些稀奇古怪的事，她还是照样留他在身边。",
      relations: [
        ["hei", "罗小黑", "一起生活的黑猫伙伴"],
        ["shanxin", "山新", "同校的好朋友"],
      ],
    },
    shanxin: {
      name: "山新",
      subtitle: "小白的同学",
      image: "hei-tv-shanxin-official.jpg",
      caption: "山新 ·《罗小黑战记》番剧官方人物图",
      source: "https://luoxiaohei-movie.com/tv/character/",
      description:
        "山新喜欢动画和游戏，常来找小白玩。她也有一只猫，名字叫小皇。两个朋友凑到一起，再加上两只脾气各不相同的猫，一下子就热闹了。",
      relations: [["xiaobai", "罗小白", "常在一起玩的好朋友"]],
    },
    luye: {
      name: "鹿野",
      subtitle: "小黑的师姐",
      image: "hei-sequel-luye.png",
      caption: "鹿野 ·《罗小黑战记2》官方立绘",
      portraitType: "sheet",
      source: heiSequelSource,
      description: "鹿野比小黑更早拜无限为师，既会操纵金属，也擅长追踪灵。续作轮到她带小黑出门。第一次跟师姐走，许多事小黑得学着自己拿主意。",
      abilities: ["御灵系 · 金", "生灵系 · 追毫"],
      relations: [
        ["wuxian", "无限", "师父"],
        ["hei", "罗小黑", "小黑的师姐"],
      ],
    },
  };
  const viewingNotes = {
    kakashi: ["鸣人修行回来，又和小樱抢了一次铃铛。这一次卡卡西从一开始就把书收了起来。"],
    obito: ["少年带土说过想当火影，琳答应会一直看着他。鸣人说起相同的梦想时，带土又想起了这句话。"],
    giyu: ["义勇的羽织有两种花色。了解锖兔的故事后，可以再看一眼那半幅龟甲纹。"],
    hei: ["想接着看小黑的日常，可以从番剧第一集看起。小白在雨里捡到他的那天，就是故事的开头。"],
  };
  // Existing files and their checked pages are recorded in character-story-
  // sources.json, character-sources.json and SOURCES.json. Unmatched passages
  // stay text-only instead of borrowing a different episode's illustration.
  const storyScenes = {
    kakashi: {
      3: [
        "topic-naruto-kannabi-03.jpg",
        "少年卡卡西与带土 · 卡卡西外传前篇官方动画剧照",
        "https://naruto-official.com/en/anime/naruto2/list/01_563",
      ],
      5: [
        "topic-naruto-duel-02.jpg",
        "再次交锋的带土 ·《卡卡西VS带土》官方动画剧照",
        kakashiObitoAnime,
      ],
    },
    obito: {
      0: [
        "topic-naruto-kannabi-02.jpg",
        "少年带土 · 卡卡西外传前篇官方动画剧照",
        "https://naruto-official.com/en/anime/naruto2/list/01_563",
      ],
      1: ["topic-naruto-kannabi-340.jpg", "卡卡西与琳 · 卡卡西外传后篇官方剧照", kakashiChronicles],
      6: [
        "topic-naruto-duel-02.jpg",
        "带土与卡卡西交锋 · 官方动画剧照",
        kakashiObitoAnime,
      ],
    },
    giyu: {
      1: [
        "giyu-episode02-04.jpg",
        "义勇与炭治郎 · 柱训练篇第2话官方动画剧照",
        "https://kimetsu.com/anime/hashirageikohen/story/?id=ep02",
      ],
    },
    hei: {
      0: ["hei-scene-3.jpg", "黑猫形态的小黑 · 电影官方动画场景", heiSource],
      2: ["topic-wuxian-2.jpg", "小黑与无限 · 电影官网动画场景", heiSource + "?page=chara02"],
      3: ["hei-sequel-luye.png", "鹿野 · 电影续作官方立绘", heiSequelSource],
    },
    wuxian: {
      0: ["topic-wuxian-2.jpg", "无限与小黑 · 电影官网动画场景", heiSource + "?page=chara02"],
      1: ["topic-wuxian-1.jpg", "无限 · 电影官网人物场景", heiSource + "?page=chara02"],
    },
    fengxi: {
      0: ["topic-fengxi-2.jpg", "风息与小黑 · 电影官网动画场景", heiSource + "?page=chara03"],
      1: ["topic-fengxi-1.jpg", "风息 · 电影官网人物场景", heiSource + "?page=chara03"],
    },
    luozhu: {
      0: ["topic-luozhu-1.jpg", "洛竹 · 电影官网人物场景", heiSource + "?page=chara05"],
    },
  };
  const extraScenes = {
    kakashi: { 3: ["topic-naruto-kannabi-01.jpg", "年少的卡卡西 · 卡卡西外传前篇", "https://naruto-official.com/en/anime/naruto2/list/01_563"] },
    obito: {
      1: ["topic-naruto-obito-340.jpg", "带土 · 卡卡西外传后篇官方剧照", kakashiChronicles],
      6: ["topic-naruto-duel-01.jpg", "水门班的对练 ·《卡卡西VS带土》中的回忆画面", kakashiObitoAnime],
    },
    giyu: { 1: ["giyu-episode02-01.jpg", "前来拜访的炭治郎 · 柱训练篇第2话", "https://kimetsu.com/anime/hashirageikohen/story/?id=ep02"] },
  };
  const momentCues = {
    giyu: { 1: "炭治郎还提议比赛吃荞麦面。难得看见义勇把烦恼放一放，跟他好好吃顿饭。" },
  };
  const storyOrder = {
    kakashi: [3, 0, 1, 2, 4, 5],
    obito: [0, 1, 2, 3, 6, 4, 5],
    hei: [0, 2, 3, 1],
  };
  const storyPeople = {
    kakashi: { 3: ["obito"], 2: ["sasuke"], 4: ["naruto"], 5: ["obito"] },
    obito: { 1: ["kakashi"], 2: ["kakashi"], 6: ["kakashi"], 5: ["kakashi"] },
    giyu: { 1: ["tanjiro"] },
    hei: { 0: ["fengxi"], 1: ["xiaobai", "shanxin"], 2: ["wuxian"], 3: ["luye"] },
    wuxian: { 0: ["hei"], 1: ["fengxi"] },
    fengxi: { 0: ["luozhu", "hei"], 1: ["wuxian"] },
    luozhu: { 0: ["hei", "fengxi"] },
  };
  const groups = {
    naruto: [
      ["第七班与水门班", ["kakashi", "obito", "naruto", "sasuke", "sakura"]],
    ],
    kimetsu: [
      ["水柱与身边的人", ["giyu", "tanjiro", "sanemi", "obanai"]],
      ["旅途同伴", ["nezuko", "zenitsu", "inosuke", "kanao"]],
    ],
    hei: [
      ["小黑与师友", ["hei", "wuxian", "fengxi"]],
      ["电影伙伴", ["luozhu", "nezha", "luye"]],
      ["番剧日常", ["xiaobai", "shanxin"]],
    ],
  };
  const narutoAnniversary = "https://naruto-official.com/en/news/01_1308",
    chroniclesFirst = "https://naruto-official.com/en/anime/naruto2/list/01_563",
    hashiraEpisode = "https://kimetsu.com/anime/hashirageikohen/story/?id=ep02",
    kimetsuStory = "https://kimetsu.com/anime/risshihen/story/",
    heiStills = "https://luoxiaohei-movie.com/character/",
    heiFilm = "https://luoxiaohei-movie.com/1st/";

  // 按实际出镜人物标记画面。出处沿用本地素材清单记录的作品官网页面。
  const framesByWork = {
    naruto: [
      ["topic-naruto-kannabi-03.jpg", "少年卡卡西与带土", "卡卡西外传 · 前篇", chroniclesFirst, "kakashi", "obito"],
      ["naruto-003.jpg", "面罩下的卡卡西", "《火影忍者》官方纪念回顾", narutoAnniversary, "kakashi"],
      ["naruto-002.jpg", "重回演习场", "《火影忍者》官方纪念回顾", narutoAnniversary, "kakashi", "naruto", "sakura"],
      ["topic-naruto-kannabi-02.jpg", "护目镜下的带土", "卡卡西外传 · 前篇", chroniclesFirst, "obito"],
      ["topic-naruto-kannabi-01.jpg", "少年卡卡西的雷光", "卡卡西外传 · 前篇", chroniclesFirst, "kakashi"],
      ["topic-naruto-duel-01.jpg", "水门班的对练", "卡卡西 VS 带土 · 回忆", kakashiObitoAnime, "kakashi", "obito"],
      ["topic-naruto-kannabi-340.jpg", "卡卡西与琳", "卡卡西外传 · 后篇", kakashiChronicles, "kakashi"],
      ["topic-naruto-obito-340.jpg", "带土的写轮眼", "卡卡西外传 · 后篇", kakashiChronicles, "obito"],
      ["topic-naruto-duel-02.jpg", "再次交锋的带土", "卡卡西 VS 带土", kakashiObitoAnime, "obito"],
      ["naruto-001.jpg", "少年鸣人", "《火影忍者》官方纪念回顾", narutoAnniversary, "naruto"],
      ["naruto-004.jpg", "卡卡西的眼神", "《火影忍者》官方纪念回顾", narutoAnniversary, "kakashi"],
      ["naruto-005.jpg", "鸣人与小樱", "《火影忍者》官方纪念回顾", narutoAnniversary, "naruto", "sakura"],
      ["kakashi-official-recap-01.jpg", "卡卡西人物回顾", "官方漫画配图", narutoSource, "kakashi"],
      ["obito-official-recap-01.png", "带土人物回顾", "官方漫画配图", obitoSource, "obito"],
    ],
    hei: [
      ["hei-scene-3.jpg", "小黑猫在林间", "《罗小黑战记》电影剧照", heiStills, "hei"],
      ["topic-wuxian-2.jpg", "和无限一起上路", "《罗小黑战记》电影剧照", profiles.wuxian.source, "wuxian", "hei"],
      ["hei-scene-1.jpg", "人形的小黑", "《罗小黑战记》电影剧照", heiStills, "hei"],
      ["hei-scene-2.jpg", "小黑的日常", "《罗小黑战记》电影剧照", heiStills, "hei"],
      ["topic-wuxian-1.jpg", "晴空下的无限", "《罗小黑战记》电影剧照", profiles.wuxian.source, "wuxian"],
      ["topic-fengxi-1.jpg", "夜色里的风息", "《罗小黑战记》电影剧照", profiles.fengxi.source, "fengxi"],
      ["topic-fengxi-2.jpg", "风息与小黑", "《罗小黑战记》电影剧照", profiles.fengxi.source, "fengxi", "hei"],
      ["topic-luozhu-1.jpg", "洛竹", "《罗小黑战记》电影剧照", profiles.luozhu.source, "luozhu"],
      ["topic-luozhu-2.jpg", "并肩同行的伙伴", "《罗小黑战记》电影剧照", profiles.luozhu.source, "luozhu"],
      ["topic-nezha-1.jpg", "回身的哪吒", "《罗小黑战记》电影剧照", profiles.nezha.source, "nezha"],
      ["topic-nezha-2.jpg", "出手的哪吒", "《罗小黑战记》电影剧照", profiles.nezha.source, "nezha"],
      ["hei-keyvisual.jpg", "妖精与人类的旅程", "《罗小黑战记》电影海报", heiFilm],
      ["hei-sequel-xiaohei.png", "小黑的续作立绘", "《罗小黑战记2》官方立绘", heiSequelSource, "hei"],
      ["hei-sequel-luye.png", "鹿野的续作立绘", "《罗小黑战记2》官方立绘", heiSequelSource, "luye"],
      ["hei-tv-xiaobai-official.jpg", "收留小黑的罗小白", "罗小黑战记 · 番剧人物图", profiles.xiaobai.source, "xiaobai"],
      ["hei-tv-shanxin-official.jpg", "山新与她的猫", "罗小黑战记 · 番剧人物图", profiles.shanxin.source, "shanxin"],
    ],
    kimetsu: [
      ["giyu-episode02-03.jpg", "沉默的水柱", "柱训练篇 · 第2话", hashiraEpisode, "giyu"],
      ["giyu-episode02-04.jpg", "义勇与炭治郎", "柱训练篇 · 第2话", hashiraEpisode, "giyu", "tanjiro"],
      ["giyu-episode02-01.jpg", "前来拜访的炭治郎", "柱训练篇 · 第2话", hashiraEpisode, "tanjiro"],
      ["giyu-episode02-05.jpg", "义勇身边的炭治郎", "柱训练篇 · 第2话", hashiraEpisode, "tanjiro", "giyu"],
      ["giyu-character-official.jpg", "富冈义勇", "柱训练篇 · 官方人物视觉", kimetsuSource, "giyu"],
      ["hashira-sanemi-official.jpg", "风柱不死川实弥", "柱训练篇 · 官方人物图", kimetsuSource, "sanemi"],
      ["hashira-obanai-official.jpg", "蛇柱伊黑小芭内", "柱训练篇 · 官方人物图", kimetsuSource, "obanai"],
      ["kimetsu-04.jpg", "炭治郎的侧影", "立志篇 · 官方动画剧照", kimetsuStory, "tanjiro"],
      ["kimetsu-01.jpg", "善逸与伊之助", "立志篇 · 官方动画剧照", kimetsuStory, "zenitsu", "inosuke"],
      ["kimetsu-02.jpg", "香奈乎", "立志篇 · 官方动画剧照", kimetsuStory, "kanao"],
      ["kimetsu-03.jpg", "蝶屋的日常", "立志篇 · 官方动画剧照", kimetsuStory],
    ],
  };
  function person(id) {
    return profiles[id] || D.cast.find((p) => p.id === id);
  }
  function enhance(root, workId, openGallery) {
    const section = root.querySelector(".cast-section"),
      pictured = new Set(framesByWork[workId]?.flatMap((frame) => frame.slice(4)));
    if (!groups[workId] || !section) return;
    let selected = routeParams().get("person") || groups[workId][0][1][0],
      detailTab = "about",
      group = 0;
    const available = groups[workId].flatMap((g) => g[1]);
    const reading = new Map();
    function readingState(id = selected) {
      if (!reading.has(id))
        reading.set(id, { tab: "about", open: storyOrder[id]?.[0] ?? 0 });
      return reading.get(id);
    }
    if (!available.includes(selected)) selected = available[0];
    section.classList.add("ct-section");
    section.innerHTML =
      '<div class="ct-head sr-only"><h2 id="ct-section-title">人物专题</h2></div><div class="ct-groups" role="group" aria-label="人物分组"></div><div class="cast-tabs ct-people" role="group" aria-label="选择人物"></div><article id="cast-detail" class="ct-profile"></article>';
    section.setAttribute("aria-labelledby", "ct-section-title");
    const find = (selector) => section.querySelector(selector);
    function updateURL() {
      const query = routeParams();
      query.set("panel", "cast");
      query.set("person", selected);
      history.replaceState(history.state, "", "#/work/" + workId + "?" + query);
    }
    function revealSelectedPerson() {
      const rail = find(".ct-people");
      if (
        !rail?.isConnected ||
        !rail.clientWidth ||
        rail.scrollWidth <= rail.clientWidth
      )
        return;
      const button = rail.querySelector('[aria-pressed="true"]');
      if (!button) return;
      const bounds = rail.getBoundingClientRect(),
        item = button.getBoundingClientRect(),
        inset = 7;
      // Reveal only along the name rail; page position and keyboard focus stay put.
      if (item.left < bounds.left + inset)
        rail.scrollLeft += item.left - bounds.left - inset;
      else if (item.right > bounds.right - inset)
        rail.scrollLeft += item.right - bounds.right + inset;
    }
    function select(id) {
      if (!available.includes(id)) return;
      const active = document.activeElement,
        wasPerson =
          section.contains(active) && active.hasAttribute("data-cast"),
        wasGroup =
          section.contains(active) && active.hasAttribute("data-topic-group");
      readingState().tab = detailTab;
      selected = id;
      detailTab = readingState(id).tab;
      group = groups[workId].findIndex((g) => g[1].includes(id));
      draw();
      updateURL();
      if (wasPerson)
        find(`[data-cast="${selected}"]`)?.focus({ preventScroll: true });
      else if (wasGroup)
        find(`[data-topic-group="${group}"]`)?.focus({ preventScroll: true });
    }
    function draw() {
      group = groups[workId].findIndex((g) => g[1].includes(selected));
      find(".ct-groups").innerHTML =
        groups[workId].length > 1
          ? groups[workId]
              .map(
                ([name], i) =>
                  `<button data-topic-group="${i}" aria-pressed="${i === group}">${esc(name)}</button>`,
              )
              .join("")
          : "";
      find(".ct-people").innerHTML = groups[workId][group][1]
        .map(
          (id) =>
            `<button data-cast="${id}" aria-pressed="${id === selected}">${esc(person(id)?.name || id)}</button>`,
        )
        .join("");
      find(".ct-groups")
        .querySelectorAll("[data-topic-group]")
        .forEach(
          (b) =>
            (b.onclick = () =>
              select(groups[workId][+b.dataset.topicGroup][1][0])),
        );
      find(".ct-people")
        .querySelectorAll("[data-cast]")
        .forEach((b) => (b.onclick = () => select(b.dataset.cast)));
      const p = person(selected),
        hasExtras = Boolean(p.moments || p.relations);
      const birthday = D.birthdays.find(
        (item) => item.id === selected && item.source,
      );
      const scanQuery = new URLSearchParams({ work: workId, person: selected }),
        credit = framesByWork[workId].find(([file]) => file === p.image)?.[3],
        portraitClass = p.portraitType === "sheet"
          ? " ct-character-sheet"
          : p.caption?.includes("漫画") ? " ct-manga" : "";
      const portraitURL = sceneImage(p.image);
      const portrait = portraitURL
        ? `<figure class="ct-portrait${portraitClass}" data-person="${esc(selected)}">
            <img src="${esc(portraitURL)}" alt="${esc(p.caption)}" decoding="async">
            <figcaption><span>${esc(p.caption)}</span>${credit ? `<a href="${esc(credit)}" target="_blank" rel="noopener noreferrer">出处 ${icon("external")}</a>` : ""}</figcaption>
          </figure>`
        : "";
      const tabs = hasExtras
        ? `<div class="ct-detail-tabs" role="group" aria-label="人物内容">${[
            ["about", "简介"],
            ...(p.moments ? [["moments", "故事片段"]] : []),
            ...(p.relations ? [["relations", "相关人物"]] : []),
          ].map(([id, label]) => `<button type="button" data-person-tab="${id}" aria-pressed="${id === detailTab}">${label}</button>`).join("")}</div>`
        : "";
      find("#cast-detail").innerHTML =
        `${portrait}<div class="ct-profile-copy">
          <h3>${esc(p.name)}</h3>
          ${p.subtitle ? `<p class="ct-subtitle">${esc(p.subtitle)}</p>` : ""}
          ${tabs}<div id="ct-person-content"></div>
          <div class="ct-actions">
            ${pictured.has(selected) ? `<button type="button" class="ct-open-gallery" data-open-person-gallery aria-label="查看${esc(p.name)}的剧照">查看剧照 ${icon("right")}</button>` : ""}
            ${p.role ? `<a class="ct-play-link" href="#/play?role=${p.role}">在游戏中出战 ${icon("right")}</a>` : ""}
            ${birthday ? `<a class="ct-birthday" href="#/calendar?birthday=${esc(selected)}">生日 · ${birthday.month}月${birthday.day}日 ${icon("right")}</a>` : ""}
            <a class="ct-official" href="insights/?${esc(scanQuery)}#characters">角色识图 ${icon("right")}</a>
            <a class="ct-official" href="${esc(p.source)}" target="_blank" rel="noopener noreferrer">官方资料 ${icon("external")}</a>
          </div>
        </div>`;
      find("#cast-detail").classList.toggle("ct-text-only", !portraitURL);
      find("[data-open-person-gallery]")?.addEventListener("click", () =>
        openGallery(selected),
      );
      find("#cast-detail")
        .querySelectorAll("[data-person-tab]")
        .forEach(
          (b) =>
            (b.onclick = () => {
              detailTab = b.dataset.personTab;
              drawContent(p);
            }),
        );
      drawContent(p);
      requestAnimationFrame(revealSelectedPerson);
    }
    function drawContent(p) {
      readingState().tab = detailTab;
      find("#cast-detail").classList.toggle(
        "ct-reading",
        detailTab === "moments",
      );
      find("#cast-detail")
        .querySelectorAll("[data-person-tab]")
        .forEach((b) =>
          b.setAttribute(
            "aria-pressed",
            String(b.dataset.personTab === detailTab),
          ),
        );
      const body = find("#ct-person-content");
      if (detailTab === "moments") {
        const personId = selected,
          state = readingState(),
          order = storyOrder[selected] || p.moments.map((_, index) => index);
        body.innerHTML = `<div class="ct-moments">${order
          .map((index, position) => {
            const [title, copy, reference, url] = p.moments[index],
              scene = storyScenes[selected]?.[index],
              extra = extraScenes[selected]?.[index],
              shot = sceneImage(scene?.[0]), extraShot = sceneImage(extra?.[0]),
              cue = momentCues[selected]?.[index],
              next = order[position + 1],
              related = storyPeople[selected]?.[index] || [],
              illustration = shot
                ? `<figure class="ct-story-figure"><img src="${esc(shot)}" alt="${esc(scene[1])}" loading="${state.open === index ? "eager" : "lazy"}" decoding="async"><figcaption>${esc(scene[1])} <a href="${esc(scene[2])}" target="_blank" rel="noopener noreferrer">画面出处 ${icon("external")}</a></figcaption></figure>`
                : "";
            const mainSource = reference && url ? [reference, url] : !shot && scene ? ["画面出处", scene[2]] : null;
            const more = extraShot
              ? `<details class="ct-story-extra"><summary>再看一幅画面 ${icon("right")}</summary><figure class="ct-story-figure"><img src="${esc(extraShot)}" alt="${esc(extra[1])}" loading="lazy" decoding="async"><figcaption>${esc(extra[1])} <a href="${esc(extra[2])}" target="_blank" rel="noopener noreferrer">画面出处 ${icon("external")}</a></figcaption></figure></details>`
              : extra ? `<a class="ct-story-source" href="${esc(extra[2])}" target="_blank" rel="noopener noreferrer">${esc(extra[1])} ${icon("external")}</a>` : "";
            return `<details class="ct-moment" data-moment="${index}" name="ct-${esc(selected)}-stories"${state.open === index ? " open" : ""}>
              <summary><h4>${esc(title)}</h4>${icon("right")}</summary>
              <div class="ct-moment-copy${shot ? " ct-illustrated" : ""}">${illustration}<div class="ct-story-text">
                <p>${esc(copy)}</p>${cue ? `<p class="ct-reading-cue">${esc(cue)}</p>` : ""}
                ${mainSource ? `<a class="ct-story-source" href="${esc(mainSource[1])}" target="_blank" rel="noopener noreferrer">${esc(mainSource[0])} ${icon("external")}</a>` : ""}
                <nav class="ct-story-next" aria-label="继续阅读">
                  ${next !== undefined ? `<button type="button" data-next-moment="${next}">下一段 · ${esc(p.moments[next][0])} ${icon("right")}</button>` : ""}
                  ${related.map((id) => `<button type="button" data-related-person="${id}">了解${esc(person(id)?.name || id)} ${icon("right")}</button>`).join("")}
                </nav>
              </div>${more}</div>
            </details>`;
          })
          .join("")}</div>`;
        body.querySelectorAll("[data-moment]").forEach((detail) =>
          detail.addEventListener("toggle", () => {
            if (!detail.isConnected || selected !== personId) return;
            if (detail.open) state.open = Number(detail.dataset.moment);
            else if (
              state.open === Number(detail.dataset.moment) &&
              !body.querySelector(".ct-moment[open]")
            )
              state.open = null;
          }),
        );
        body.querySelectorAll("[data-next-moment]").forEach(
          (button) =>
            (button.onclick = () => {
              state.open = Number(button.dataset.nextMoment);
              const next = body.querySelector(`[data-moment="${state.open}"]`);
              body
                .querySelectorAll("[data-moment]")
                .forEach((detail) => (detail.open = detail === next));
              const summary = next.querySelector("summary");
              summary.focus({ preventScroll: true });
              summary.scrollIntoView({ block: "start" });
            }),
        );
      } else if (detailTab === "relations") {
        body.innerHTML = `<div class="ct-relations">${p.relations.map(([id, name, copy]) => `<button data-related-person="${id}"><span><strong>${esc(name)}</strong><span>${esc(copy)}</span></span>${icon("right")}</button>`).join("")}</div>`;
      } else
        body.innerHTML = `<p class="ct-description">${esc(p.description)}</p>${viewingNotes[selected]?.length ? `<details class="ct-viewing-notes"><summary>重看笔记 ${icon("right")}</summary><ul>${viewingNotes[selected].map((note) => `<li>${esc(note)}</li>`).join("")}</ul></details>` : ""}${p.moments?.length ? `<button type="button" class="ct-open-story" data-open-story>读故事 ${icon("right")}</button>` : ""}${(p.abilities || []).length ? `<div class="ct-abilities">${p.abilities.map((a) => `<a href="${esc(p.abilitySource || p.source)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(a)}，查看官方资料">${esc(a)}</a>`).join("")}</div>` : p.ability ? `<p class="ct-ability-copy">${esc(p.ability)}</p>` : ""}`;
      body.querySelector("[data-open-story]")?.addEventListener("click", () => {
        detailTab = "moments";
        drawContent(p);
        const summary = body.querySelector(".ct-moment[open] > summary");
        summary?.focus({ preventScroll: true });
        summary?.scrollIntoView({ block: "nearest" });
      });
      body.querySelectorAll("[data-related-person]").forEach(
        (button) =>
          (button.onclick = () => {
            select(button.dataset.relatedPerson);
            focusHeading();
          }),
      );
    }
    function focusHeading() {
      const heading = find("#cast-detail h3");
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "nearest", behavior: motion.matches ? "instant" : "smooth" });
    }
    draw();
    return { select, focusHeading };
  }
  function galleryFrames(workId, personId = "") {
    return (framesByWork[workId] || []).map(
      ([file, title, caption, source, ...people]) => ({
        file, title, caption, source, people,
      }),
    ).filter((scene) => !personId || scene.people.includes(personId));
  }
  function galleryPerson(workId, name) {
    return (groups[workId] || []).flatMap(([, ids]) => ids)
      .find((id) => person(id)?.name === name) || "";
  }
  // 自建专题沿用这里的分组和出镜标记，避免再维护一份较短的人物名单。
  function castFor(work) {
    const frames = galleryFrames(work);
    return (groups[work] || []).flatMap(([, ids]) => ids.map(id => {
      const row = person(id);
      const solo = frames.find(scene => scene.people.length === 1 && scene.people[0] === id && sceneImage(scene.file));
      return {
        id, work, name: row.name, description: row.description, source: row.source,
        subtitle: row.subtitle || row.ability, cover: sceneImage(solo?.file) || sceneImage(row.image),
      };
    }));
  }
  function discoveryCard(workId, id, image) {
    const entry = person(id);
    const scene = galleryFrames(workId, id).find((frame) => frame.file === image);
    return {
      id, name: entry.name, subtitle: entry.subtitle || entry.ability || "",
      image: scene.file, characterSheet: scene.file === entry.image && entry.portraitType === "sheet",
    };
  }
  function enhanceGallery(section, work, options) {
    return mountGallery(section, galleryFrames(work.id), {
      ...options, title: work.title, workId: work.id,
    });
  }
  function mountGallery(section, scenes, {
    title: galleryTitle, heading: headingText = "剧照", workId = "", firstFrame = "", allowFilters = true,
    changeFilter = () => {}, changeFrame = () => {}, openPerson,
  }) {
    const pictured = new Set(scenes.flatMap((scene) => scene.people)),
      filters = allowFilters ? (groups[workId] || []).flatMap(([, ids]) => ids).filter((id) => pictured.has(id)) : [],
      publicFrames = new Set((framesByWork[workId] || []).map(([file]) => file)),
      scanQuery = new URLSearchParams({ work: workId }),
      headingId = section.id ? section.id + "-heading" : "work-gallery-heading";
    section.setAttribute("aria-labelledby", headingId);
    section.classList.add("ct-gallery");
    section.innerHTML = `
      <header class="ct-gallery-header">
        <h2 id="${headingId}" tabindex="-1">${esc(headingText)}</h2>
        ${filters.length ? `<div class="ct-scene-filters" role="group" aria-label="按人物筛选">
          <button type="button" data-scene-filter="" aria-pressed="true">全部</button>
          ${filters.map((id) => `<button type="button" data-scene-filter="${id}" aria-pressed="false">${esc(person(id).name)}</button>`).join("")}
        </div>` : ""}
      </header>
      <div class="ct-scenes" role="group" aria-roledescription="轮播" aria-label="${esc(galleryTitle)}画面">
        <figure class="ct-scene-main">
          <div class="ct-scene-viewport" tabindex="0" aria-label="画面，使用左右方向键换图">
            <button class="ct-scene-frame" type="button" aria-hidden="true" hidden></button>
            <div class="ct-scene-feedback" hidden>
              <span data-scene-message aria-hidden="true"></span>
              <button type="button" data-scene-retry hidden>重试</button>
            </div>
          </div>
          <figcaption class="ct-scene-copy">
            <h3 data-scene-title></h3>
            <p data-scene-caption></p>
            <div class="ct-scene-controls">
              <span data-scene-count aria-hidden="true"></span>
              <button type="button" data-scene-prev aria-label="上一幅画面">${icon("left")}</button>
              <button type="button" data-scene-next aria-label="下一幅画面">${icon("right")}</button>
            </div>
            <div class="ct-scene-links" hidden>
              <button type="button" data-scene-person></button>
              <a data-scene-source target="_blank" rel="noopener noreferrer">原始出处 ${icon("external")}</a>
              ${workId ? `<a class="ct-scene-scan" href="insights/?${esc(scanQuery)}#characters">角色识图 ${icon("right")}</a>` : ""}
            </div>
          </figcaption>
        </figure>
        <div class="ct-scene-thumbs" role="group" aria-label="画面缩略图"></div>
        <span class="sr-only" data-scene-status role="status"></span>
      </div>`;
    const find = (selector) => section.querySelector(selector),
      heading = find(".ct-gallery-header h2"),
      gallery = find(".ct-scenes"),
      viewport = find(".ct-scene-viewport"),
      frame = find(".ct-scene-frame"),
      feedback = find(".ct-scene-feedback"),
      message = find("[data-scene-message]"),
      retryButton = find("[data-scene-retry]"),
      thumbs = find(".ct-scene-thumbs"),
      title = find("[data-scene-title]"),
      caption = find("[data-scene-caption]"),
      count = find("[data-scene-count]"),
      controls = find(".ct-scene-controls"),
      links = find(".ct-scene-links"),
      source = find("[data-scene-source]"),
      personLink = find("[data-scene-person]"),
      scan = find(".ct-scene-scan"),
      status = find("[data-scene-status]"),
      prev = find("[data-scene-prev]"),
      next = find("[data-scene-next]"),
      filterButtons = [...section.querySelectorAll("[data-scene-filter]")];
    const images = new Map();
    let displayed = [], filter = "", rememberFilter = false, active, pending;
    let pictureTurn, recedingImage;

    function hideBrokenPicture(event) {
      event.currentTarget.hidden = true;
    }

    function photo(scene) {
      let entry = images.get(scene.file);
      if (!entry) {
        const image = new Image();
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
        image.draggable = false;
        image.addEventListener("error", hideBrokenPicture);
        const src = sceneImage(scene.file);
        if (src) image.src = src;
        entry = { image, src, decoded: null };
        images.set(scene.file, entry);
      }
      return entry;
    }

    function thumbnail(image) {
      const copy = image.cloneNode();
      copy.alt = "";
      copy.loading = "lazy";
      copy.addEventListener("error", hideBrokenPicture);
      return copy;
    }

    function showFeedback(text = "", failed = false) {
      feedback.hidden = !text;
      message.textContent = text;
      retryButton.hidden = !failed;
      if (text) status.textContent = text;
    }

    function clearPending() {
      pending?.button.removeAttribute("aria-busy");
      pending = null;
      showFeedback();
    }

    function syncThumbnails() {
      const selected = !active && pending?.failed ? pending.index : displayed.indexOf(active);
      const focused = pending?.index ?? Math.max(0, selected);
      [...thumbs.children].forEach((button, i) => {
        button.setAttribute("aria-pressed", String(i === selected));
        button.tabIndex = i === focused ? 0 : -1;
      });
      const button = thumbs.children[focused];
      if (thumbs.hidden || !button) return;
      const strip = thumbs.getBoundingClientRect(), item = button.getBoundingClientRect();
      if (item.left < strip.left) thumbs.scrollLeft += item.left - strip.left - 4;
      else if (item.right > strip.right) thumbs.scrollLeft += item.right - strip.right + 4;
    }

    function stopPictureTurn() {
      const animation = pictureTurn;
      pictureTurn = null;
      animation?.cancel();
      if (!recedingImage) return;
      recedingImage.remove();
      recedingImage.classList.remove("ct-scene-receding");
      recedingImage.removeAttribute("aria-hidden");
      recedingImage = null;
    }

    function describe(scene, i, hasImage) {
      const selectedPerson = filter || scene.people[0];
      title.textContent = scene.title;
      caption.textContent = scene.caption;
      count.textContent = `${i + 1} / ${displayed.length}`;
      links.hidden = false;
      source.href = scene.source;
      source.firstChild.textContent = hasImage ? "原始出处 " : "查看原剧照 ";
      if (scan) {
        scan.hidden = !hasImage;
        if (hasImage && publicFrames.has(scene.file)) scanQuery.set("frame", scene.file);
        else scanQuery.delete("frame");
        scan.href = "insights/?" + scanQuery + "#characters";
        scan.firstChild.textContent = scanQuery.has("frame") ? "识别这张图 " : "角色识图 ";
      }
      personLink.hidden = !selectedPerson || !openPerson;
      personLink.textContent = selectedPerson ? person(selectedPerson).name : "";
      personLink.setAttribute("aria-label", "查看人物 " + personLink.textContent);
      personLink.onclick = () => openPerson?.(selectedPerson);
    }

    function describeSource(scene, i) {
      const hadFocus = frame === document.activeElement;
      active = null;
      stopPictureTurn();
      frame.replaceChildren();
      frame.hidden = true;
      frame.setAttribute("aria-hidden", "true");
      delete frame.dataset.artView;
      gallery.dataset.sourceOnly = "";
      viewport.tabIndex = 0;
      viewport.setAttribute("aria-label", "剧照索引，按左右方向键换一幅");
      describe(scene, i, false);
      status.textContent = `${scene.title}，第 ${i + 1} 幅。可打开原剧照。`;
      syncThumbnails();
      if (hadFocus) viewport.focus({ preventScroll: true });
      window.RoamPageMotion.text(title);
    }

    function reveal(scene, i, image, direction = 0) {
      clearPending();
      const previous = active;
      active = scene;
      const outgoing = frame.firstElementChild;
      if (image !== outgoing) {
        stopPictureTurn();
        // Move the already decoded thumbnail into the frame. Its small copy shares the same asset.
        if (thumbs.contains(image)) image.before(thumbnail(image));
        frame.replaceChildren(image);
        const animation = outgoing && window.RoamPageMotion.turnPicture(outgoing, direction, image);
        if (animation) {
          pictureTurn = animation;
          recedingImage = outgoing;
          outgoing.classList.add("ct-scene-receding");
          outgoing.setAttribute("aria-hidden", "true");
          frame.before(outgoing);
          const finish = () => { if (pictureTurn === animation) stopPictureTurn(); };
          animation.finished.then(finish, finish);
        } else if (previous && !motion.matches) {
          image.animate?.([{ opacity: .85 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
        }
      }
      image.alt = scene.title;
      image.hidden = false;
      gallery.removeAttribute("data-source-only");
      frame.dataset.artView = scene.file;
      frame.setAttribute("aria-label", "看全图 " + scene.title);
      frame.setAttribute("aria-hidden", "false");
      frame.hidden = false;
      viewport.tabIndex = -1;
      viewport.setAttribute("aria-label", "画面，使用左右方向键换图");
      if (document.activeElement === viewport) frame.focus({ preventScroll: true });

      describe(scene, i, true);
      if (previous && previous !== scene) {
        window.RoamPageMotion.text(title);
        window.RoamPageMotion.text(caption, { delay: 32 });
      }
      status.textContent = `${scene.title}，第 ${i + 1} 幅，共 ${displayed.length} 幅`;
      syncThumbnails();
      if (rememberFilter) {
        rememberFilter = false;
        changeFilter(filter);
      }
      changeFrame(scene.file);
    }

    function moveTo(i, retry = false) {
      const length = displayed.length;
      if (!length) return;
      const direction = retry ? pending?.direction : Math.sign(i - targetIndex());
      i = (i + length) % length;
      const scene = displayed[i];
      if (!retry && pending?.index === i && !pending.failed) return i;
      if (document.activeElement === retryButton) (active ? frame : viewport).focus({ preventScroll: true });
      clearPending();
      if (scene === active) {
        reveal(scene, i, frame.firstElementChild);
        return i;
      }
      let entry = photo(scene);
      if (!entry.src) {
        pending = { index:i, button:thumbs.children[i], direction, failed:true };
        describeSource(scene, i);
        return i;
      }
      if (retry || entry.failed) {
        const failed = entry.image;
        images.delete(scene.file);
        entry = photo(scene);
        failed.replaceWith(entry.image);
      }
      const request = pending = { index: i, button: thumbs.children[i], direction };
      request.button.setAttribute("aria-busy", "true");
      const { image } = entry;
      if (!active) describe(scene, i, false);
      if (!image.complete || !image.naturalWidth) showFeedback(`正在加载「${scene.title}」`);
      syncThumbnails();
      if (!entry.decoded) {
        image.loading = "eager";
        entry.decoded = image.decode();
      }
      entry.decoded.then(() => {
        if (pending === request) reveal(scene, i, image, direction);
      }, () => {
        entry.failed = true;
        if (pending !== request) return;
        request.failed = true;
        request.button.removeAttribute("aria-busy");
        image.hidden = true;
        if (!active) {
          describeSource(scene, i);
          showFeedback("剧照暂未载入。", true);
        } else showFeedback(`「${scene.title}」暂时无法打开`, true);
      });
      return i;
    }

    function open(personId, fromFilterButton = false) {
      const chosen = pictured.has(personId) ? personId : "";
      if (displayed.length && chosen === filter) return;
      clearPending();
      filter = chosen;
      rememberFilter = fromFilterButton;
      displayed = filter ? scenes.filter((scene) => scene.people.includes(filter)) : scenes;
      const current = active?.file || firstFrame;
      const opening = Math.max(0, displayed.findIndex((scene) => scene.file === current));
      filterButtons.forEach((button) =>
        button.setAttribute("aria-pressed", String(button.dataset.sceneFilter === filter)),
      );
      controls.hidden = thumbs.hidden = displayed.length < 2;
      viewport.setAttribute("aria-label", displayed.length > 1 ? "画面，使用左右方向键换图" : "画面");
      thumbs.innerHTML = displayed.map((scene, i) =>
        `<button type="button" data-scene="${i}" aria-label="${esc(scene.title)}" title="${esc(scene.title)}"><span>${esc(scene.title)}</span></button>`,
      ).join("");
      displayed.forEach((scene, i) => {
        const { image, src } = photo(scene);
        if (src) thumbs.children[i].prepend(viewport.contains(image) ? thumbnail(image) : image);
      });
      moveTo(opening);
    }

    const targetIndex = () => pending?.index ?? Math.max(0, displayed.indexOf(active));
    prev.onclick = () => moveTo(targetIndex() - 1);
    next.onclick = () => moveTo(targetIndex() + 1);
    retryButton.onclick = () => moveTo(targetIndex(), true);
    thumbs.onclick = (event) => {
      const button = event.target.closest("[data-scene]");
      if (!button) return;
      event.preventDefault();
      moveTo(Number(button.dataset.scene));
    };
    filterButtons.forEach((button) => {
      button.onclick = () => open(button.dataset.sceneFilter, true);
    });
    gallery.addEventListener("keydown", (event) => {
      const fromThumb = event.target.closest("[data-scene]");
      if (!(fromThumb || viewport.contains(event.target) || event.target.closest(".ct-scene-controls"))) return;
      const target = {
        ArrowLeft: targetIndex() - 1,
        ArrowRight: targetIndex() + 1,
        Home: 0,
        End: displayed.length - 1,
      }[event.key];
      if (target === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const nextIndex = moveTo(target);
      if (fromThumb) thumbs.children[nextIndex]?.focus({ preventScroll: true });
    });
    let touchStart, skipClick = false;
    viewport.addEventListener("pointerdown", (event) => {
      skipClick = false;
      if (event.pointerType !== "touch" || !event.isPrimary || event.target.closest("[data-scene-retry]")) return;
      touchStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    viewport.addEventListener("pointercancel", () => { touchStart = null; });
    viewport.addEventListener("pointerup", (event) => {
      if (touchStart?.id !== event.pointerId) return;
      const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y;
      touchStart = null;
      if (displayed.length < 2 || Math.abs(dx) < Math.max(42, Math.abs(dy) * 1.4)) return;
      skipClick = true;
      moveTo(targetIndex() - Math.sign(dx));
    });
    viewport.addEventListener("click", (event) => {
      if (skipClick && event.detail) event.preventDefault();
      skipClick = false;
    }, true);
    let wheelAt = 0, wheelDistance = 0, wheelMoved = false;
    viewport.addEventListener("wheel", (event) => {
      const dx = event.shiftKey ? event.deltaX || event.deltaY : event.deltaX;
      if (event.ctrlKey || displayed.length < 2 || !dx || (!event.shiftKey && Math.abs(dx) <= Math.abs(event.deltaY))) return;
      event.preventDefault();
      if (event.timeStamp - wheelAt > 170) {
        wheelDistance = 0;
        wheelMoved = false;
      }
      wheelAt = event.timeStamp;
      wheelDistance += dx;
      if (wheelMoved || (event.deltaMode === 0 && Math.abs(wheelDistance) < 36)) return;
      wheelMoved = true;
      moveTo(targetIndex() + Math.sign(wheelDistance));
    }, { passive: false });
    return {
      open,
      focusHeading() {
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: "nearest", behavior: motion.matches ? "instant" : "smooth" });
      },
      destroy() {
        clearPending();
        stopPictureTurn();
      },
    };
  }
  window.RoamCharacterTopics = { enhance, enhanceGallery, galleryFrames, galleryPerson, castFor, mountGallery, discoveryCard };
})();
