/* 编辑数据：官方剧照、可追溯活动记录与设定生日。日期状态在浏览器按当天计算。 */
window.RoamData = (() => {
  const popupSource = 'https://www.sina.cn/news/detail/5325337237652858.html';
  const works = [
    { id: 'naruto', title: '火影忍者', english: 'NARUTO', kind: '热血 · 羁绊 · 成长', color: '#e9542f', image: 'naruto-003.jpg', feature: '卡卡西与第七班', subtitle: '从两只铃铛说起', description: '鸣人、佐助和小樱刚凑成一队的时候，连抢两只铃铛都凑不到一起。后来他们第一次出村去波之国，老师卡卡西也有了需要学生来救的时候', source: 'https://naruto-official.com/en/news/01_1308', site: 'https://naruto-official.com/en', gallery: ['naruto-001.jpg','naruto-002.jpg','naruto-004.jpg','naruto-005.jpg'], people: ['旗木卡卡西','宇智波带土','漩涡鸣人','春野樱','宇智波佐助'], sections: [
      ['抢铃铛的那天','第一次演习，卡卡西只带了两只铃铛。鸣人、佐助和小樱都想着先抢到再说，直到有人被绑在木桩上挨饿，大家才明白这场试炼到底在考什么。'],
      ['给上忍的贺礼','卡卡西和带土少年时是同班伙伴，见面总要拌几句嘴。在神无毗桥的那场任务里，带土终于送出了迟到的晋升礼物。卡卡西带着它，又走了许多年。'],
      ['又抢了一次铃铛','鸣人修行回来，和小樱再次站到卡卡西面前。铃铛还是熟悉的两只。这回老师早早就亮出了写轮眼，三个人对彼此的本事都有了新的认识。']
    ]},
    { id: 'hei', title: '罗小黑战记', english: 'THE LEGEND OF HEI', kind: '国创 · 妖精 · 日常', color: '#4b8157', image: 'hei-keyvisual.jpg', feature: '小黑离开森林以后', subtitle: '岛上的朋友，路上的师父', description: '风息把流浪的小黑带到岛上。后来无限带他走过大海，也走进人类的城市。走了这么远，小黑终于可以自己想一想，想和谁待在一起，想把哪里当作家', source: 'https://luoxiaohei-movie.com/1st/', site: 'https://luoxiaohei-movie.com/', gallery: ['hei-keyvisual.jpg'], people: ['罗小黑','无限','风息'], sections: [
      ['岛上可以先住下','离开森林后，小黑在外面流浪。风息遇见他，把他带去一座岛。新朋友给这只小猫张罗欢迎会，他总算有空坐下来吃点东西。'],
      ['沿着海往前走','小黑一开始满心提防无限。两个人慢慢走过海和城市，无限教他用自己的能力，小黑也愿意停下来听听这个人怎么说。再后来，他开口叫了师父。']
    ]},
    { id: 'kimetsu', title: '鬼灭之刃', english: 'DEMON SLAYER', kind: '冒险 · 战斗 · 家人', color: '#2b737e', image: 'kimetsu-04.jpg', feature: '炭治郎和祢豆子的路', subtitle: '从雪地走到鬼杀队', description: '祢豆子成了鬼，炭治郎背起妹妹去找能救她的人。水柱义勇先给兄妹指了路，善逸和伊之助后来也走到他们身边。这条路很难走，幸好一路渐渐热闹起来', source: 'https://kimetsu.com/anime/risshihen/story/', site: 'https://kimetsu.com/anime/', gallery: ['kimetsu-01.jpg','kimetsu-03.jpg','kimetsu-02.jpg'], people: ['灶门炭治郎','灶门祢豆子','我妻善逸','嘴平伊之助','栗花落香奈乎'], sections: [
      ['背着妹妹上路','义勇在雪地里放过祢豆子，让炭治郎去找鳞泷。白天，祢豆子就躲进哥哥背上的木箱。炭治郎跟着鳞泷练剑，心里一直记着上路时的念头，要让妹妹变回来。'],
      ['越走越热闹','善逸一紧张就喊，伊之助见了谁都想比一场。炭治郎陪着这两个吵吵闹闹的家伙跑任务，不知什么时候起，三个人连养伤和练习都在一起了。']
    ]}
  ];
  const cities = [
    ['上海市','上海来福士广场','上海来福士1F来福士厅'],
    ['武汉市','武汉K11购物艺术中心','武汉K11购物艺术中心Ⅰ馆1楼中庭'],
    ['成都市','龙湖成都上城天街','龙湖成都上城天街L1层中庭'],
    ['北京市','北京来福士购物中心','北京来福士购物中心一层中庭'],
    ['杭州市','杭州乐堤港','拱墅区大关路58号乐堤港2号门L1中庭'],
    ['广州市','时尚天河商业广场','广州时尚天河商业广场东区东二街LS，东二街006A小米之家旁']
  ];
  const events = cities.map(([city, venue, address], index) => ({ id: `kimetsu-popup-${index}`, work: 'kimetsu', title: '鬼灭之刃：无限城篇 · 六城快闪', type: '主题快闪', city, country: '中国', venue, address, start: '2026-08-08', end: '2026-09-06', source: popupSource, sourceName: 'ULTRIZON奥创视界官方公告', description: '主办方公告列出的六城快闪。场馆依据官方名单整理，地图定位到商业场馆，不代表展位的精确位置。', verified: true }));
  events.push(
    { id: 'hei-shanghai-newyear', work: 'hei', title: '“嘿！新年好”罗小黑新春主题快闪', type: '主题快闪', city: '上海市', country: '中国', venue: '上海苏河湾万象天地', address: '东里LG2室内中庭', start: '2025-12-20', end: '2026-03-03', source: 'https://cmp.whlyj.sh.gov.cn/CMP/news_view.ac?id=a5442e0d84184b579291eaeac0e09785', sourceName: '上海市文化和旅游局', description: '官方文旅清单收录的罗小黑新春主题活动。日期与场馆经官方清单及活动报道交叉核对。', verified: true },
    { id: 'hei-beijing-premiere', work: 'hei', title: '罗小黑战记2 · 夏日首映与主题快闪', type: '首映活动', city: '北京市', country: '中国', venue: '北京朝阳公园', address: '朝阳公园，活动范围以当时官方布置为准', start: '2025-07-11', end: '2025-07-11', source: 'https://www.chinafilmnews.cn/Html/2025-07-15/18428.html', sourceName: '中国电影报', description: '电影北京首映包含露天放映、主题快闪和互动游戏。此条为已结束活动的历史记录。', verified: true },
    { id: 'kakashi-ninja-dogs', work: 'naruto', title: '卡卡西生日祭 · 八忍犬召唤体验', type: '生日主题活动', city: '淡路市', country: '日本', venue: '二次元之森', address: '兵库县立淡路岛公园 NARUTO & BORUTO 忍里', start: '2026-08-15', end: '2026-09-30', source: 'https://naruto-official.com/en/news/01_2674', sourceName: 'NARUTO官方', description: '为卡卡西生日举办的限时八忍犬召唤体验。海外活动保留官方场馆信息，定位和路线以当地服务支持情况为准。', verified: true },
    { id: 'kimetsu-jumpfesta2027', work: 'kimetsu', title: 'Jump Festa 2027 · 鬼灭舞台展台', type: '展会活动', city: '千叶市', country: '日本', venue: '幕张国际展览中心', address: '幕张MESSE，Nelke Planning展台；具体展区见官方公告', start: '2026-12-19', end: '2026-12-20', source: 'https://kimetsu.com/news/?id=71568', sourceName: '鬼灭之刃官方门户', description: '官方确认舞台《鬼灭之刃》参加Jump Festa 2027，包含服装、道具展示；12月20日另有舞台交流安排。', verified: true },
    {
      id: 'linkclick-qsquare-2026', work: 'linkclick',
      title: '时光代理人 · 台北京站快闪店', type: '主题快闪',
      city: '台北市', country: '中国', venue: '京站时尚广场',
      address: '台北京站时尚广场 1F 经典大道大门口',
      start: '2026-11-14', end: '2026-12-14',
      source: 'https://www.qsquare.com.tw/event-detail.php?lv01_id=P26111000022731&lv01_type=A05',
      sourceName: '京站时尚广场官方',
      description: 'Ani-Mall TAIWAN 在京站 1 楼带来「时光照相馆」主题快闪，展售《时光代理人》相关周边。',
      cover: 'event-linkclick-qsquare-2026.jpg',
      verified: true
    },
    {
      id: 'naruto-shinobi-christmas-2026', work: 'naruto',
      title: '火影忍者 · 忍里圣诞节', type: '主题活动',
      city: '淡路市', country: '日本', venue: '二次元之森 NARUTO & BORUTO 忍里',
      address: '兵库县立淡路岛公园 · 火影岩前',
      start: '2026-11-20', end: '2026-12-27',
      source: 'https://www.nijigennomori.com/2026/11/04/narutoboruto-1263/',
      sourceName: '二次元之森官方',
      venueAccess: 'https://www.nijigennomori.com/access/',
      description: '火影岩前设置圣诞树，12 月周六、周日 14:00 安排鸣人见面环节。需另购园区门票，见面活动受天气影响。',
      cover: 'event-naruto-shinobi-christmas-2026.jpg',
      verified: true
    },
    {
      id: 'eva-shanghai-30th-2026', work: 'general', workTitle: '新世纪福音战士',
      title: '新世纪福音战士 · 30 周年纪念活动', type: '纪念展',
      city: '上海市', country: '中国', venue: '上海新世界城',
      address: '黄浦区南京西路 2–68 号 · 11 楼 E 展空间',
      start: '2026-09-24', end: '2027-01-03',
      source: 'https://sina.cn/news/detail/5335861585249353.html',
      sourceName: '新世纪福音战士中国官方',
      description: '上海新世界城 E 展空间举办 30 周年线下纪念活动，购票及当天入场安排见活动方公告。',
      cover: 'event-eva-shanghai-30th-2026.jpg',
      verified: true
    },
    {
      id: 'shanghai-comics-century-2026', work: 'general',
      title: '中国漫画百年回眸巡展', type: '漫画展',
      city: '上海市', country: '中国', venue: '刘海粟美术馆',
      address: '长宁区延安西路1609号', start: '2026-11-06', end: '2027-01-10',
      source: 'https://www1.meet-in-shanghai.net/cn/news/dont-miss-these-major-yearend-exhibitions-in-shanghai-free-%E2%86%92-with-no-reservation-required-277483/',
      sourceName: '上海市文旅推广网',
      keywords: ['中国动画', '国漫', '大闹天宫', '原画手稿'],
      description: '展出百年来的漫画作品、历史文献，以及《大闹天宫》等国漫手稿。免费参观，周二至周日 9:00 至 17:00 开放，节假日安排见场馆公告。',
      verified: true
    },
    {
      id: 'hei-beijing-goodsmile-2026', work: 'hei',
      title: '罗小黑战记「晚安喵」 · 北京店首发', type: '新品首发',
      city: '北京市', country: '中国', venue: '北京王府井喜悦购物中心',
      address: 'B2 D034–D035 · GoodSmile Moment 北京店',
      start: '2026-11-15', end: '2026-11-15',
      source: 'https://www.sina.cn/news/detail/5364746917777004.html',
      sourceName: 'GoodSmile Moment 官方',
      description: 'GoodSmile Moment 北京店开业时先行发售《罗小黑战记》「晚安喵」系列。这里保留首发日期和门店位置。',
      verified: true
    },
    {
      id: 'fanren-xian-joycity-2026', work: 'general', workTitle: '凡人修仙传',
      title: '凡人修仙传 · 悦见不凡主题展', type: '主题展',
      city: '西安市', country: '中国', venue: '西安大悦城',
      address: '西安大悦城 B1 拾光中庭',
      start: '2026-11-28', end: '2027-02-21',
      source: 'https://www.sina.cn/news/detail/5367424773784827.html',
      sourceName: '凡人修仙传动画官方',
      description: '主展区在 B1 拾光中庭。展期和活动安排见动画官方公告。',
      verified: true
    },
    {
      id: 'yirenzhixia-chengdu-2026', work: 'general', workTitle: '一人之下',
      title: '《一人之下》十周年漫画原画展', type: '原画展',
      city: '成都市', country: '中国', venue: '成都东郊记忆', address: '26 号楼东 2 楼艺术空间',
      start: '2026-01-24', end: '2026-03-15', verified: true,
      source: 'https://www.nbd.com.cn/articles/2026-01-22/4231278.html', sourceName: '每日经济新闻',
      description: '巡展成都首站展出漫画原画和创作资料，现场设有表现八奇技的数字互动区。',
    },
    {
      id: 'yirenzhixia-guangzhou-2026', work: 'general', workTitle: '一人之下',
      title: '《一人之下》十周年漫画原画展', type: '原画展',
      city: '广州市', country: '中国', venue: '时尚天河商业广场', address: '负一层型动街区 Y22',
      start: '2026-07-11', end: '2026-08-25', verified: true,
      source: 'https://www.sina.cn/news/detail/5318721867612177.html', sourceName: '磨铁图书官方',
      description: '巡展广州站。展厅靠近体育中心地铁站 D3 出口，展期内开放时间为 10:00 至 21:00。',
    },
    {
      id: 'modao-chongqing-2025', work: 'general', workTitle: '魔道祖师',
      title: '《魔道祖师》动画七周年限定快闪', type: '主题快闪',
      city: '重庆市', country: '中国', venue: '重庆方圆LIVE', address: 'B1 秘境花园主中庭',
      start: '2025-06-20', end: '2025-07-20', verified: true,
      source: 'https://www.sina.cn/news/detail/5178927220002456.html', sourceName: '重庆方圆LIVE官方',
      description: '「天涯同游」重庆站在主中庭设有动画主题陈列、纪念集章和周边展售。',
    },
    {
      id: 'havoc-suzhou-library-2026', work: 'general', workTitle: '大闹天宫',
      title: '逐光造梦 · 《大闹天宫》的东方美学之路', type: '原画展',
      city: '苏州市', country: '中国', venue: '苏州图书馆人民路馆', address: '姑苏区人民路 858 号，南广场三楼展厅',
      start: '2026-08-11', end: '2026-10-31', verified: true,
      closedDates: ['2026-08-17', '2026-08-24', '2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21',
        '2026-09-28', '2026-10-12', '2026-10-19', '2026-10-26'],
      source: 'https://visitsz.wglj.suzhou.com.cn/festival-detail.aspx?id=2026081214301901', sourceName: '苏州市旅游咨询中心',
      description: '展出《大闹天宫》的造型手稿、分镜和赛璐珞片。通常周一闭馆，2026 年国庆假期按馆方公告正常开放。',
    },
    {
      id: 'shiguang-nanning-museum-2025', work: 'general',
      title: '光影拾梦 · 中国动画经典回顾展', type: '原画展',
      city: '南宁市', country: '中国', venue: '广西壮族自治区博物馆', address: '一层 12 号展厅和历史小剧场',
      start: '2025-07-01', end: '2025-10-31', verified: true,
      source: 'https://www.sina.cn/news/detail/5182555273037883.html', sourceName: '广西壮族自治区博物馆官方',
      keywords: ['上海美术电影制片厂', '小蝌蚪找妈妈', '一幅僮锦'],
      description: '博物馆与上海美术电影制片厂合办，展出原画和分镜，回顾《一幅僮锦》等取材于广西的动画。',
    },
    {
      id: 'shiguang-yibin-museum-2026', work: 'general',
      title: '光影拾梦 · 中国动画经典回顾展', type: '原画展',
      city: '宜宾市', country: '中国', venue: '宜宾市博物院', address: '一楼临展厅',
      start: '2026-07-18', end: '2026-11-17', verified: true,
      source: 'https://www.sohu.com/a/1081916326_121106884', sourceName: '宜宾市博物院公告',
      keywords: ['上海美术电影制片厂', '小蝌蚪找妈妈', '葫芦兄弟'],
      description: '宜宾站展出水墨、剪纸和折纸动画的原画与分镜，并用老式电视复现过去的观影场景。',
    },
    {
      id: 'zijin-nanjing-2025', work: 'general',
      title: '首届紫金山国潮漫文化嘉年华', type: '漫展',
      city: '南京市', country: '中国', venue: '南京国际展览中心', address: '玄武区龙蟠路 88 号',
      start: '2025-10-02', end: '2025-10-03', verified: true,
      source: 'https://www.nanjing.gov.cn/njxx/202510/t20251010_5662823.html', sourceName: '南京市人民政府网',
      description: '南京报业传媒集团旗下南报优选主办的国潮漫展。',
    }
  );
  const btthCheckIn = "https://sina.cn/news/detail/5367057140161822.html";
  events.push(...[
    ["beijing", "北京市", "奇谷米甜谷店（北京798店）", "朝阳区酒仙桥恒通国际创新园 C7 栋 012 室"],
    ["chengdu", "成都市", "奇谷米次元街区成都站", "秋子谷子"],
    ["changsha", "长沙市", "奇谷米次元街区长沙站", "4 楼 yatta 中古店"],
    ["qingdao", "青岛市", "上街里 MALL 容匯城", "市南区中山路 60 号，4 楼元气 purr"],
    ["xiamen", "厦门市", "厦门集美银泰", "1 楼顾客中心"],
    ["shanghai", "上海市", "迪美购物中心", "黄浦区武胜路 218 号，B1K26 繁花谷"],
    ["zhengzhou", "郑州市", "TK360 广场", "金水区西太康路 58 号，2 楼亿谷"],
    ["kunming", "昆明市", "瑞鼎城悦容汇购物公园", "盘龙区东华街道，A 馆 B1 易乐谷店"],
    ["hefei", "合肥市", "站前路原创基地", "瑶海区，7 号楼 1 楼 美至文创"],
    ["nanning", "南宁市", "五象航洋城", "良庆区，4 楼魔方城市书房"],
    ["zhongshan", "中山市", "大信新都汇（石岐店）", "石岐区大信南路 1–3 号，B 座 4 楼谷来也"],
    ["shenyang", "沈阳市", "中街大悦城", "大东区，D 馆 2 楼 209 MAGICWOW"],
    ["hangzhou", "杭州市", "西湖文化广场银泰百货", "拱墅区朝晖街道，1 楼客服台"],
    ["jinhua", "金华市", "金华之心银泰百货", "婺城区，中庭舞台旁花车"],
    ["ningbo", "宁波市", "东门银泰百货", "海曙区，二次元街区中庭"],
    ["xian", "西安市", "西安 IDS 创世岛", "雁塔区小寨西路 26 号，3 楼谷 de 猫宁"],
  ].map(([key, city, venue, address]) => ({
    id: `btth-qigumi-${key}-2026`, work: "btth", workTitle: "斗破苍穹",
    title: "《斗破苍穹剧场版 双帝之战》奇谷米线下打卡", type: "线下打卡",
    city, country: "中国", venue, address, start: "2026-11-22", end: "2026-11-24",
    source: btthCheckIn, sourceName: "斗破苍穹动画官方",
    description: "档期和门店来自动画官方公告的长图。11 月 22 日至 24 日凭预约参与打卡，25 日仅在还有物料时开放现场领取。",
    verified: true,
  })));
  const birthdays = [
    { id: 'kakashi', name: '旗木卡卡西', work: 'naruto', month: 9, day: 15,
      source: 'https://naruto-official.com/en/news/01_1903', portrait: 'naruto-003.jpg', position: '50% 42%' },
    { id: 'obito', name: '宇智波带土', work: 'naruto', month: 2, day: 10,
      source: 'https://naruto-official.com/en/news/01_1706', portrait: 'topic-naruto-kannabi-02.jpg', position: '50% 42%' },
    { id: 'naruto', name: '漩涡鸣人', work: 'naruto', month: 10, day: 10,
      source: 'https://naruto-official.com/en/news/01_1610', portrait: 'naruto-001.jpg', position: '50% 45%' },
    { id: 'hei', name: '罗小黑', work: 'hei', month: 11, day: 1,
      source: 'https://luoxiaohei-movie.com/1st/news/?id=69008', note: '电影官网的生日纪念公告确认了这一日期。',
      portrait: 'hei-scene-3.jpg', position: '55% 50%' },
    { id: 'tanjiro', name: '灶门炭治郎', work: 'kimetsu', month: 7, day: 14,
      source: 'https://kimetsu.com/news/?id=70408', portrait: 'kimetsu-04.jpg', position: '68% 40%' },
    { id: 'nezuko', name: '灶门祢豆子', work: 'kimetsu', month: 12, day: 28,
      source: 'https://kimetsu.com/news/?id=68566', portrait: 'kimetsu-nezuko-official.jpg', position: '42% 50%' },
    { id: 'muichiro', name: '时透无一郎', work: 'kimetsu', month: 8, day: 8,
      source: 'https://kimetsu.com/news/?id=70409', portrait: 'kimetsu-muichiro-official.jpg', position: '72% 50%' },
    { id: 'uzui', name: '宇髓天元', work: 'kimetsu', month: 10, day: 31,
      source: 'https://kimetsu.com/news/?id=71448', portrait: 'kimetsu-uzui-official.jpg', position: '78% 50%' },
    { id: 'sanemi', name: '不死川实弥', work: 'kimetsu', month: 11, day: 29,
      source: 'https://www.ufotable.com/news/article/2467/', portrait: 'hashira-sanemi-official.jpg', position: '84% 46%' },
    { id: 'giyu', name: '富冈义勇', work: 'kimetsu', month: 2, day: 8,
      source: 'https://kimetsu.com/anime/news/?id=69606', portrait: 'giyu-character-official.jpg', position: '72% 45%' },
    { id: 'obanai', name: '伊黑小芭内', work: 'kimetsu', month: 9, day: 15,
      source: 'https://www.ufotable.com/news/article/2353/', portrait: 'hashira-obanai-official.jpg', position: '30% 46%' },
    { id: 'cheng-xiaoshi', name: '程小时', work: 'linkclick', month: 4, day: 15,
      source: 'https://www.bilibili.com/list/514978269?bvid=BV1qE421M71S&oid=1652843235', sourceName: '时光代理人动画官方',
      portrait: 'linkclick-cheng-xiaoshi.jpg', position: '50% 0%', zoom: 2.5, whiteBackground: true },
    { id: 'lu-guang', name: '陆光', work: 'linkclick', month: 10, day: 24,
      source: 'https://www.bilibili.com/list/514978269?bvid=BV1sx4y1t7jN&oid=1005987830', sourceName: '时光代理人动画官方',
      portrait: 'linkclick-lu-guang.jpg', position: '50% 0%', zoom: 2.5, whiteBackground: true },
    { id: 'qiao-ling', name: '乔苓', work: 'linkclick', month: 3, day: 16,
      source: 'https://www.bilibili.com/opus/1180237621207498771', sourceName: 'bilibiliGoods',
      portrait: 'linkclick-qiao-ling.jpg', position: '50% 0%', zoom: 2.3, whiteBackground: true },
  ];
  const [kakashiSpotlight, heiSpotlight, giyuSpotlight] = [
    {
      work: "naruto", person: "kakashi", tab: "卡卡西",
      title: ["卡卡西", "和他的第七班"], image: "assets/media/naruto-002.jpg",
      illustration: "assets/game/tower-pass.webp",
      titleArt: "spotlight-title-kakashi",
      focus: "center 33%",
      artwork: [
        { file: "naruto-003.jpg", label: "林间演习 · 卡卡西" },
        { file: "topic-naruto-duel-01.jpg", label: "水门班的对练 · 剧照" },
      ],
    },
    {
      work: "hei", person: "hei", tab: "罗小黑",
      title: ["罗小黑", "森林之外"], image: "assets/media/hei-keyvisual-cover.webp",
      illustration: "assets/media/assistant-cel-1600.webp",
      titleArt: "spotlight-title-luoxiaohei",
      foreground: true,
      imageFallback: "assets/media/hei-keyvisual.jpg",
      thumb: "assets/media/hei-keyvisual-thumb.webp", focus: "center 15%",
      artwork: [
        { file: "hei-scene-2.jpg", label: "罗小黑战记 · 剧照" },
        { file: "hei-sequel-xiaohei.png", label: "罗小黑战记 2 · 小黑立绘" },
      ],
    },
    {
      work: "kimetsu", person: "giyu", tab: "富冈义勇",
      title: ["富冈义勇", "水柱的心事"], image: "assets/media/giyu-episode02-03.jpg",
      illustration: "assets/game/survival-ravine.webp",
      titleArt: "spotlight-title-giyu",
      thumb: "assets/media/giyu-episode02-03-thumb.webp", focus: "center 42%",
      artwork: [
        { file: "giyu-episode02-04.jpg", label: "富冈义勇 · 剧照" },
        { file: "giyu-character-official.jpg", label: "富冈义勇 · 人物图" },
      ],
    },
  ].map(({ person, ...entry }) => ({
    ...entry,
    href: "#/work/" + entry.work + "?" + new URLSearchParams({ panel: "cast", person }),
  }));
  const folktalesSpotlight = {
    work: "folktales", tab: "中国奇谭", label: "中国奇谭", title: ["小妖怪的夏天"],
    titleArt: "spotlight-title-folktales",
    foreground: true,
    image: "assets/media/folktales-summer-bamboo.webp", thumb: "assets/media/folktales-summer-thumb.webp",
    illustration: "assets/media/assistant-river.webp",
    imageFallback: "assets/media/folktales-summer-official.webp", focus: "center 36%",
    artwork: [
      { file: "folktales-summer-official.webp", label: "小妖怪的夏天 · 官方节目封面" },
      { file: "featured/358660-c1a23656fe51.jpg", label: "中国奇谭 · 作品海报" },
    ],
    href: "#/subject/358660", openLabel: "看作品资料", mapQuery: "中国奇谭",
  };
  const spotlights = [heiSpotlight, folktalesSpotlight, kakashiSpotlight, giyuSpotlight];
  const classicSpotlights = [kakashiSpotlight, heiSpotlight, giyuSpotlight, folktalesSpotlight];

  return { works, events, birthdays, spotlights, classicSpotlights, work: id => works.find(item=>item.id===id) };
})();
