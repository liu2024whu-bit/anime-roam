/* 全国活动名单依据主办方原图逐行核对，保留每个场馆的实际展期。 */
(() => {
 const D=window.RoamData;
 const source='https://www.sina.cn/news/detail/5232822634940311.html';
 const rows=[
 ['北京市','西单大悦城','3F南侧展厅','2026-01-04'],['成都市','成都大悦城','2F','2026-01-04'],['上海市','上海长宁来福士广场','东区1层中庭','2026-01-04'],['深圳市','深圳中洲湾C Future City','B2层中庭','2026-01-04'],['上海市','百联ZX创趣场','L1-B1；L1中庭另为11月16日至28日'],
 ['合肥市','合肥银泰in77','B1扶梯旁'],['重庆市','重庆方圆LIVE','B1层'],['重庆市','龙湖重庆时代天街','E馆1F'],['福州市','福州万象城','L5中庭'],['厦门市','厦门大悦城','L1东连廊'],['厦门市','SM厦门城市广场','二三期连廊L4'],['东莞市','东莞松山湖万象汇','L1连廊'],['佛山市','佛山顺德万象汇','L1东区连廊'],['广州市','广州百信广场','西区L1'],['汕头市','汕头万象汇','L1中庭'],['珠海市','珠海万象汇','L5'],['中山市','中山石岐万象汇','L1'],['南宁市','龙湖南宁青秀天街','L1连廊'],['海口市','龙湖海口天街','LG'],['石家庄市','石家庄高新万象汇','L1'],['郑州市','郑州二七万象城','L1的1号门连廊'],['郑州市','郑州郑东万象城','南区L1中庭'],['哈尔滨市','哈尔滨松北万象汇','L1东北中庭'],['武汉市','武汉楚河汉街','户外天桥下'],['长沙市','长沙万象城','L3封面空间'],['常州市','龙湖常州龙城天街','L1'],
 ['苏州市','苏州大悦城','L1水中庭'],['苏州市','苏州星悦汇','1F中庭'],['无锡市','无锡江南大悦城','L1靠1号门中央中庭'],['扬州市','扬州万象汇','一楼东中庭'],['南昌市','南昌大悦城','L2潮流街区'],['沈阳市','沈阳大悦城','E馆L3'],['天津市','天津大悦城','北区1F公区，近11号门'],['天津市','天津和平大悦城','1F南京路入口'],['济南市','济南万象城','L4东北厅'],['烟台市','烟台大悦城','4F中庭'],['太原市','太原万象城','L3'],['西安市','西安大悦城','一层5号门连廊'],['昆明市','昆明恒隆广场','L2中庭'],['杭州市','龙湖杭州金沙天街','B2'],['杭州市','杭州大悦城','1F东中庭'],['宁波市','龙湖宁波海曙天街','L1西厅，近2号门'],['嘉兴市','桐乡万象汇','1F'],['温州市','温州滨江万象城','三号门内连廊L1'],['贵阳市','贵阳万象汇','LG中庭','2025-12-09']
 ];
 rows.forEach(([city,venue,address,end],index)=>D.events.push({id:'kimetsu-nation-'+index,work:'kimetsu',title:'无限城篇 · 全国主题快闪',type:'主题快闪',city,country:'中国',venue,address,start:'2025-11-14',end:end||'2025-12-14',source,sourceName:'ULTRIZON奥创视界官方名单',description:'主办方全国快闪名单收录的场馆。展期以该场馆所在分组为准；已结束活动保留为巡礼记录。',verified:true}));
 const add=(id,work,title,type,city,country,venue,address,start,end,source,sourceName,description)=>D.events.push({id,work,title,type,city,country,venue,address,start,end,source,sourceName,description,verified:true});
 add('hei-lanxi','hei','罗小黑战记与蓝溪镇 · 上海首站','主题快闪','上海市','中国','上海静安大悦城','北座2楼N204','2025-04-25','2025-05-25','https://www.sina.cn/news/detail/5155301791896876.html','主办方公开活动公告','师徒、蓝溪镇与乐队主题系列的线下快闪。');
 add('naruto-chongqing','naruto','影燃新生 · 火影全剧集重庆首展','主题展览','重庆市','中国','重庆时代广场','商场主题展区','2025-01-21','2025-03-09','https://cq.people.com.cn/n2/2025/0122/c365415-41117377.html','人民网重庆','三部剧集主题实景空间，重温经典任务与人物羁绊。');
 add('naruto-bw2026','naruto','火影忍者手游 · BilibiliWorld 2026','展会活动','上海市','中国','国家会展中心（上海）','5号馆5A05展台','2026-07-10','2026-07-12','https://www.taptap.cn/moment/817438919669842283?group_id=1066','火影忍者手游官方社区','展台安排包含互动体验、嘉宾与限定周边，活动已结束。');
 add('naruto-finals2026','naruto','火影忍者手游 · 春季赛总决赛','电竞赛事','北京市','中国','首钢园速滑馆','首钢园电竞中心','2026-07-10','2026-07-12','https://www.taptap.cn/moment/817438919669842283?group_id=1066','火影忍者手游官方社区','官方公布的春季赛线下观赛场馆。');
 add('naruto-jump2027','naruto','Jump Festa 2027 · 火影特别舞台','展会活动','千叶市','日本','幕张国际展览中心','Jump Super Stage，详情见官方节目表','2026-12-19','2026-12-20','https://naruto-official.com/en/news/01_2696','NARUTO官方','官方预告将在此舞台继续公布作品信息，具体场次以节目表为准。');
 const winter='https://naruto-official.com/en/news/01_2711';
 add('naruto-winter-vote','naruto','忍里冬季归乡祭 · 特别任务投票','主题活动','淡路市','日本','二次元之森','NARUTO & BORUTO 忍里','2026-11-06','2026-11-30',winter,'NARUTO官方','到访忍里的游客可投票选择希望复刻的特别任务，需另有园区门票。');
 add('naruto-winter-revival','naruto','忍里冬季归乡祭 · 特别任务复刻','主题活动','淡路市','日本','二次元之森','NARUTO & BORUTO 忍里','2026-12-24','2027-02-28',winter,'NARUTO官方','获选的往期特别任务限时回归，含解谜体验。');
 add('naruto-lantern2026','naruto','与鸣人跨年 · 忍里灯笼祭','主题活动','淡路市','日本','二次元之森','忍里跨年限定区域','2026-12-31','2026-12-31',winter,'NARUTO官方','限跨年夜举行的灯笼拍照与共同制作木叶标志活动。');
 add('naruto-newyear2027','naruto','忍里新年 · 鸣人见面与互动大会','主题活动','淡路市','日本','二次元之森','NARUTO & BORUTO 忍里','2027-01-01','2027-01-03',winter,'NARUTO官方','新年三天安排合影、撒年糕和猜拳互动，时间以官方原文为准。');

 const summerParty = 'https://weibo.com/7587837369/R7RtNwNYl';
 const genshinEvents = [
   {
     id: 'genshin-fes-shanghai-2026', title: '原神☆FES 2026', type: '展会活动',
     city: '上海市', venue: '国家会展中心（上海）',
     address: '青浦区崧泽大道333号 · 3号馆、4.1号馆',
     start: '2026-01-01', end: '2026-01-04',
     source: 'https://ys.mihoyo.com/main/m/news/detail/160991', sourceName: '原神官网',
     description: '原神年度线下庆典，以提瓦特场景、舞台演出和现场互动组成四天展会。'
   },
   {
     id: 'genshin-klee-shanghai-2025', title: '火花骑士的生日大冒险', type: '角色主题活动',
     city: '上海市', venue: '鑫耀·光环Live', address: '徐汇区漕宝路261号 · 元界游戏街区',
     start: '2025-07-26', end: '2025-07-27',
     source: 'https://www.shanghai.gov.cn/nw17239/20250722/a97167ea86d648bc8c82f982321fe9a7.html',
     sourceName: '徐汇区人民政府',
     description: '元界夏日嘉年华的《原神》主题周末，围绕可莉的生日安排线下庆生活动。'
   },
   {
     id: 'genshin-newyear-market-shanghai-2026', title: '徐汇新春好市 · 派蒙互动', type: '联动市集',
     city: '上海市', venue: '美罗城', address: '徐汇区肇嘉浜路1111号 · 新春好市',
     start: '2026-01-24', end: '2026-01-24',
     source: 'https://www.xuhui.gov.cn/xwzx_zwxx/20260127/568775.html',
     sourceName: '徐汇区人民政府',
     description: '美罗城新春国风季开幕当天，市集安排《原神》派蒙见面互动。'
   },
   {
     id: 'genshin-lakeside-shanghai-2026', title: '原神「湖光入画」主题快闪', type: '主题快闪',
     city: '上海市', venue: '上海新世界城', address: '黄浦区南京西路2–68号 · 4B20–21',
     start: '2026-07-03', end: '2026-07-26',
     source: 'https://www.shanghai.gov.cn/nw4411/20260703/29c8436b3bdf499da9d324cd7225266c.html',
     sourceName: '上海市人民政府门户网站',
     description: '新世界城动漫嘉年华的限时快闪，曾展售「湖光入画」系列周边，并开放现场打卡。'
   },
   {
     id: 'genshin-summer-shanghai-2026', title: '原神「仲夏派对」上海快闪', type: '主题快闪',
     city: '上海市', venue: '上海龙之梦城市生活中心', address: '长宁区长宁路1018号 · 1楼红中庭',
     start: '2026-07-24', end: '2026-08-09',
     source: summerParty, sourceName: '原神官方 · 派蒙的工作笔记',
     description: '「仲夏派对」上海站，设系列周边、打卡互动和可莉主题挑战。'
   },
   {
     id: 'genshin-summer-beijing-2026', title: '原神「仲夏派对」北京快闪', type: '主题快闪',
     city: '北京市', venue: '北京朝阳大悦城', address: '朝阳区朝阳北路101号 · 1楼中庭',
     start: '2026-07-24', end: '2026-08-09',
     source: summerParty, sourceName: '原神官方 · 派蒙的工作笔记',
     description: '「仲夏派对」北京站，与上海站同期，包含系列周边和现场互动。'
   },
   {
     id: 'genshin-cpop-jiaxing-2026', title: 'CPOPwave 沉浸群像展 · 原神', type: '联动展览',
     city: '嘉兴市', venue: '濮院时尚古镇', address: '桐乡市濮院时尚古镇 · 群像展',
     start: '2026-11-02', end: '2026-11-08',
     source: 'https://www.sina.cn/news/detail/5358608977756947.html', sourceName: '原神官方 · 派蒙的工作笔记',
     description: '总台央视频主办的多作品联展，《原神》为参展作品之一。'
   }
 ];
 D.events.push(...genshinEvents.map(event => ({
   ...event, work: 'bgm-401777', workTitle: '原神', country: '中国', verified: true
 })));

 D.works.find(w=>w.id==='hei').gallery=['hei-scene-1.jpg','hei-scene-2.jpg','hei-scene-3.jpg'];
 D.cast=[
 ['kakashi','naruto','旗木卡卡西','拷贝忍者，也是第七班的老师。散漫的外表下，他把任务与同伴的重量记得很清楚。','雷切 · 写轮眼','https://naruto-official.com/en/news/01_1903'],
 ['obito','naruto','宇智波带土','水门班中向往成为火影的少年。他与卡卡西的选择，贯穿了故事中关于失去和守护的讨论。','神威 · 宇智波','https://naruto-official.com/en/news/01_1706'],
 ['naruto','naruto','漩涡鸣人','鸣人最爱抢着说自己将来要当火影。小时候村里很少有人愿意理他，后来进了第七班，他倒总是那个先跑过去帮同伴的人。','影分身 · 螺旋丸','https://naruto-official.com/en/news/01_1610'],
 ['sakura','naruto','春野樱','小樱跟着纲手学会医疗忍术，也练出了一拳砸碎地面的本事。三年后再抢铃铛，连卡卡西都得重新想想该怎么应付这个学生。','医疗忍术 · 怪力','https://naruto-official.com/en/news/01_1308'],
 ['sasuke','naruto','宇智波佐助','佐助很早就惦记着追上哥哥鼬。进了第七班，同伴中又多了个总想追上他的鸣人。两人谁都不服谁，真碰上难事时，也常是对方最先赶到。','千鸟 · 写轮眼','https://naruto-official.com/en/news/01_1308'],
 ['hei','hei','罗小黑','能够化成人形的黑猫妖精。离开森林后，他开始认识人类的生活，也认真寻找自己的归属。','御金 · 空间','https://luoxiaohei-movie.com/character/'],
 ['wuxian','hei','无限','实力强大的执行者。与小黑同行时，他既教小黑运用能力，也给他自己作出选择的空间。','御灵 · 执行者','https://luoxiaohei-movie.com/character/?chara=02'],
 ['fengxi','hei','风息','小黑在流浪中遇见的妖精。他对家园的执着，与无限看待人类的方式形成了分歧。','木系 · 妖精','https://luoxiaohei-movie.com/1st/'],
 ['tanjiro','kimetsu','灶门炭治郎','炭治郎把妹妹背在身上，一边做鬼杀队的任务，一边打听怎样让她变回来。遇上曾经害过人的鬼，有时他也能体会到对方还活着时的难处。','水之呼吸','https://kimetsu.com/anime/risshihen/character/'],
 ['nezuko','kimetsu','灶门祢豆子','白天，祢豆子躲进哥哥背上的木箱。碰上需要保护的人，她也会从箱子里出来。兄妹在雪地里就这样护过彼此，后来还是一样。','血鬼术','https://kimetsu.com/anime/risshihen/character/'],
 ['zenitsu','kimetsu','我妻善逸','什么动静都逃不过善逸的耳朵，这也让他格外容易吓一跳。怕到昏过去时，他练熟的那一式雷之呼吸，反倒能稳稳使出来。','雷之呼吸','https://kimetsu.com/anime/risshihen/character/'],
 ['inosuke','kimetsu','嘴平伊之助','戴着野猪头套的伊之助喜欢找人较量，连着急关心别人时也会大声嚷嚷。和炭治郎待久了，渐渐有人听得懂他那些藏在嚷嚷里的好意。','兽之呼吸','https://kimetsu.com/anime/risshihen/character/'],
 ['kanao','kimetsu','栗花落香奈乎','香奈乎从前遇事会抛硬币。蝶屋里，炭治郎也替她抛过一次，希望她以后做决定时能多听听自己的心意。','花之呼吸','https://kimetsu.com/anime/risshihen/character/']
 ].map(([id,work,name,description,ability,source])=>({id,work,name,description,ability,source}));
 D.chapters = {
  naruto: [
   ['抢铃试炼','三个学生面对两只铃铛。最后，先开口说他们通过的，是一直在旁边观察的老师。'],
   ['波之国任务','护送造桥师傅达兹纳回乡的路上，第七班遇上再不斩和白。出村前，这趟差事看起来可没这么难。'],
   ['中忍考试','小李、我爱罗和别村的忍者先后登场。佐助跟着卡卡西特训，把千鸟带进了考试。'],
   ['疾风传再会','离开村子修行的鸣人回到木叶，和小樱再次一起抢铃铛。老师还记得他们小时候的打法，学生也记得老师的弱点。'],
  ],
  hei: [
   ['离开森林','熟悉的住处没了，小黑只好四处流浪。风息请他上岛，那里有等着和他打招呼的妖精。'],
   ['和无限同行','小黑和无限从海上走进城，见过冒险，也有吃饭和练习的时候。信任是这些小事一点点攒出来的。'],
   ['自己的选择','小黑记得风息给过他的住处，也记得一路上无限怎样待他。等大家都要他作决定时，他已经有话想自己说。'],
  ],
  kimetsu: [
   ['兄妹启程','祢豆子变成鬼后，炭治郎带着她去找鳞泷。还没有学会用刀的时候，他心里已经有了要护住的人。'],
   ['最终选拔','炭治郎带着师父做的狐狸面具走上藤袭山。在这里熬过七天，才算真正踏进鬼杀队。'],
   ['与伙伴相遇','善逸先来，伊之助随后闯进来。三个人第一回碰头就闹得不可开交，往后一遇上难事，又总在一起。'],
   ['蝶屋修行','伤好一点，炭治郎就开始练习。蝶屋里还有总比他快一步的香奈乎，和她常用来拿主意的那枚硬币。'],
  ],
 };
})();
