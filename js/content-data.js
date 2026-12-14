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
 const langlangshan = { work: 'bgm-440095', workTitle: '浪浪山小妖怪',
   keywords: ['中国奇谭', '小妖怪的夏天', '小猪妖'] };
 const longhuaScreenings = 'https://www.szlhq.gov.cn/lhq/fwztgb/jmsh/wthd/dyzx/content/post_13015211.html';
 const beijingConcert = 'https://weibo.com/2/detail/5372471368745004';
 const shenzhenConcert = 'https://www.lg.gov.cn/zwfw/zdyw/calendar/content/post_12666999.html';
 const hangzhouYiren = 'https://ori.hangzhou.com.cn/ornews/content/2026-07/10/content_9252969.htm';
 const suzhouYiren = 'https://visitsz.wglj.suzhou.com.cn/festival-detail.aspx?id=2026071610073801';
 const nanjingHuyao = 'https://www.douban.com/event/38056139/';
 const nanjingFanren = 'https://show.bilibili.com/platform/detail.html?id=1008325';
 const hangzhouJianlai = 'https://hznews.hangzhou.com.cn/wenti/content/2026-10/26/content_9354282.htm';
 const hangzhouJianlaiTickets = 'https://detail.damai.cn/item.htm?id=1094340373058';
 const goodnightRelease = 'https://www.sina.cn/news/detail/5372357063217041.html';
 const animationStudio = {
   city: '上海市', venue: '美影源618动漫园区', address: '静安区万航渡路618号'
 };
 const animationProgrammes = [
   {
     id: 'bilibili-show-1007722', work: 'general', workTitle: '世界线动漫展',
     title: '第二十六届世界线动漫展 · 新春国漫武侠节', type: '漫展',
     city: '成都市', venue: '中国西部国际博览城', address: '天府新区福州路东段88号',
     start: '2027-01-23', end: '2027-01-25',
     source: 'https://www.sina.cn/news/detail/5369229293388985.html',
     sourceName: '世界线动漫展官方', sourceType: 'official-announcement',
     venueSchedule: { source: 'https://show.bilibili.com/platform/detail.html?id=1007722', sourceName: '会员购 · 总展票务' },
     sourceLocation: { system: 'GCJ02', lng: 104.081331291, lat: 30.420689415 },
     keywords: ['国漫', '武侠', '成都漫展'],
     description: '每天 9:00 至 17:00 开展，16:30 停止入场。'
   },
   {
     id: 'jianlai-concert-hangzhou-2026', work: 'general', workTitle: '剑来',
     title: '一息春风 · 《剑来》动画国漫音乐会', type: '音乐会',
     city: '杭州市', venue: '杭州大剧院', address: '上城区新业路39号 · 歌剧院',
     start: '2026-12-11', end: '2026-12-12',
     source: hangzhouJianlai, sourceName: '杭州网 · 演出公告', sourceType: 'official-announcement',
     venueSchedule: { source: hangzhouJianlaiTickets, sourceName: '大麦 · 演出场次',
       sessionTimes: ['2026-12-11 19:30:00', '2026-12-12 19:30:00'] },
     keywords: ['国漫', '剑来', '动画配乐', '杭州爱乐乐团'],
     description: '杭州爱乐乐团演奏《剑来》动画配乐，配合水墨影像、舞蹈和原版声优表演。'
   },
   {
     id: 'eka-toy-carnival-2026', work: 'hei', workTitle: '罗小黑战记',
     title: '首届海上文创潮玩嘉年华', type: '文创市集',
     city: '上海市', venue: 'EKA·天物', address: '浦东新区金桥路535号',
     start: '2026-12-04', end: '2026-12-06',
     source: 'https://www.sina.cn/news/detail/5371994674568747.html',
     sourceName: 'GoodSmile Moment · 参展公告', sourceType: 'official-announcement',
     keywords: ['晚安喵', '浪浪山小妖怪', '中国奇谭', '葫芦兄弟', '黑猫警长', '潮玩嘉年华'],
     description: '每天 10:00 至 21:30。良刻带来《罗小黑战记》的「晚安喵」系列，展台开到 21:00。上影元品现场也有《浪浪山小妖怪》和《葫芦兄弟》的周边。'
   },
   ...[
     ['hangzhou', '杭州市', '杭州工联CC', 'B2 · GoodSmile Store'],
     ['chongqing', '重庆市', '重百·造梦场', '观音桥步行街 · L1-15 GoodSmile Moment'],
     ['beijing', '北京市', '北京王府井喜悦购物中心', 'B2 D034–D035 · GoodSmile Moment'],
   ].map(([slug, city, venue, address]) => ({
     id: 'hei-goodnight-release-' + slug + '-2026', work: 'hei', workTitle: '罗小黑战记',
     title: '罗小黑战记「晚安喵」门店开售', type: '门店开售', city, venue, address,
     start: '2026-12-05', end: '2026-12-05',
     source: goodnightRelease, sourceName: 'GoodSmile Moment · 开售公告', sourceType: 'official-announcement',
     keywords: ['晚安喵', '良笑', '良刻', 'GoodSmile'],
     description: '12 月 5 日起可到店选购。库存和营业时间请以门店消息为准。'
   })),
   {
     id: 'linkclick-echo-guangzhou-2026', work: 'linkclick', workTitle: '时光代理人',
     title: '《时光代理人》五周年 · 时序回响原画展（广州站）', type: '原画展',
     city: '广州市', venue: '北京路天河城B区', address: '越秀区北京路21号 · B1展览厅',
     start: '2026-12-18', end: '2027-02-21',
     closedDates: ['2026-12-22', '2026-12-29', '2027-01-05', '2027-01-12', '2027-01-19', '2027-02-05', '2027-02-06', '2027-02-07'],
     source: 'https://www.sina.cn/news/detail/5371284998589441.html', sourceName: '时光代理人官方',
     sourceType: 'official-announcement', cover: 'event-linkclick-guangzhou-echo.webp',
     keywords: ['时序回响', '五周年', '原画艺术巡回特展', '北京路天河城', '国漫'],
     description: '五周年原画展巡回至广州。12月18日至1月22日逢周二闭馆，2月5日至7日春节闭展。'
   },
   {
     id: 'yuewen-starlight-shanghai-2026', work: 'bgm-153196', workTitle: '全职高手',
     title: '阅文好物「时空星汇」主题快闪', type: '主题快闪',
     city: '上海市', venue: '上海静安大悦城南座', address: '静安区西藏北路166号 · 3F中庭',
     start: '2026-11-27', end: '2026-12-20',
     source: 'https://www.sina.cn/news/detail/5369536548179518.html',
     sourceName: '阅文好物 · 活动公告', sourceType: 'official-announcement',
     keywords: ['全职高手', '一人之下', '诡秘之主', '狐妖小红娘', '道诡异仙', '重生之将门毒后', '国漫'],
     description: '《全职高手》《一人之下》《诡秘之主》等作品同场展售。主题场景与周边分周更新，具体安排见主办方活动日历。'
   },
   {
     id: 'powerlong-monkey-king-2026', work: 'bgm-1962', workTitle: '大闹天宫',
     title: '东方光影志 · 《大闹天宫》跨媒介艺术巡展', type: '主题展览',
     city: '上海市', venue: '宝龙美术馆', address: '闵行区漕宝路3055号 · 1、2号厅',
     start: '2026-10-31', end: '2027-03-21',
     source: 'https://art.powerlongmuseum.com/exhibition_detail/144.html', sourceName: '宝龙美术馆',
     sourceLocation: { system: 'GCJ02', lng: 121.357859, lat: 31.158382 },
     keywords: ['原画手稿', '分镜', '国漫', '中国动画', '孙悟空'],
     description: '沿着美术设定、分镜台本和制作档案回看《大闹天宫》。开放日期按场馆展览目录收录。'
   },
   {
     ...animationStudio,
     id: 'meiyingyuan-studio-exhibition-2026', work: 'bgm-1962', workTitle: '大闹天宫',
     title: '帧·源特展与《大闹天宫》XR', type: '主题展览',
     start: '2026-06-18', end: '2026-09-30',
     source: 'https://whlyj.sh.gov.cn/cysc/20260904/416f9aea667449759fcceeb7d4457f20.html', sourceName: '上海市文化和旅游局',
     keywords: ['上海美影源', '国漫', '中国动画学派', '原画手稿', '水墨动画', '上美影'],
     description: '在上美影原厂址 6 号楼二、三楼看手稿和剪纸动画技法，三楼设《大闹天宫》XR 体验。展期见上海旅游节公告。'
   },
   {
     id: 'bilibili-show-1006965', work: 'bgm-269537', workTitle: '灵笼',
     title: '成都 · 2026 灵笼盛典', type: '线下盛典',
     city: '成都市', venue: '东安湖体育公园多功能体育馆', address: '龙泉驿区 · 东安湖体育公园',
     start: '2026-12-05', end: '2026-12-05', startTime: '2026-12-05 19:00:00', endTime: '2026-12-05 21:00:00',
     source: 'https://www.sina.cn/news/detail/5356870286181645.html', sourceName: '灵笼官方',
     keywords: ['灵笼盛典', '艺画开天', '国漫'],
     description: '《灵笼》动画的线下盛典，官方定于 12 月 5 日在成都东安湖体育公园举行。'
   },
   {
     id: 'bilibili-show-1007454', work: 'general', workTitle: '凡人修仙传',
     title: '凡人修仙传动画视听音乐会', type: '音乐会',
     city: '北京市', venue: '中山公园音乐堂', address: '东城区 · 中山公园内',
     start: '2026-12-05', end: '2026-12-06',
     source: beijingConcert, sourceName: '保利院线 · 演出公告',
     venueSchedule: { source: beijingConcert, sourceName: '保利院线 · 演出公告', sessionTimes: ['2026-12-05 19:30:00', '2026-12-06 14:00:00'] },
     keywords: ['凡人修仙传', '国漫', '动画配乐', '交响乐'],
     description: '2026 巡演北京站。两场分别于 12 月 5 日 19:30 和 6 日 14:00 开始。'
   },
   {
     id: 'fanren-concert-shenzhen-2026', work: 'general', workTitle: '凡人修仙传',
     title: '凡人修仙传动画视听音乐会（深圳站）', type: '音乐会',
     city: '深圳市', venue: '龙岗国际艺术中心', address: '龙岗区贝尔路4号',
     start: '2026-04-17', end: '2026-04-18', source: shenzhenConcert,
     sourceName: '深圳市龙岗区文化广电旅游体育局', sourceType: 'official-announcement',
     keywords: ['凡人修仙传', '国漫', '动画配乐', '巡演首站'],
     description: '2026 巡演从深圳龙岗启程，演出选取动画的主题曲和配乐。'
   },
   {
     id: 'bilibili-show-1008325', work: 'general', workTitle: '凡人修仙传',
     title: '凡人修仙传动画视听音乐会2026巡演 · 跨年安可站', type: '音乐会',
     city: '南京市', venue: '南京保利大剧院', address: '建邺区邺城路6号 · 大剧场',
     start: '2026-12-31', end: '2026-12-31',
     source: nanjingFanren, sourceName: '哔哩哔哩会员购', sourceType: 'public-ticket-directory',
     venueSchedule: { source: nanjingFanren, sessionTimes: ['2026-12-31 22:20:00'] },
     keywords: ['国漫', '动画配乐', '跨年音乐会'],
   },
   {
     id: 'yirenzhixia-stage-hangzhou-2026', work: 'general', workTitle: '一人之下',
     title: '《一人之下》舞台剧第一部（杭州站）', type: '舞台剧',
     city: '杭州市', venue: '浙话艺术剧院',
     start: '2026-12-05', end: '2026-12-05', source: hangzhouYiren,
     sourceName: '浙话艺术剧院 · 延期公告', sourceType: 'official-announcement',
     venueSchedule: { source: hangzhouYiren, sessionTimes: ['2026-12-05 14:30:00'] },
     keywords: ['一人之下', '国漫', '真人舞台剧', '浙话'],
     description: '原定 7 月 11 日的演出因台风改期。剧院公布的新场次为 12 月 5 日 14:30。'
   },
   {
     id: 'yirenzhixia-stage-wenzhou-2026', work: 'general', workTitle: '一人之下',
     title: '【取消】《一人之下》舞台剧第一部（温州站）', type: '舞台剧',
     city: '温州市', venue: '温州大剧院', start: '2026-12-06', end: '2026-12-06',
     source: 'https://www.sina.cn/news/detail/5372349513204761.html',
     sourceName: '温州大剧院 · 取消公告', sourceType: 'official-announcement',
     keywords: ['一人之下', '国漫', '真人舞台剧', '取消'],
     description: '温州大剧院已取消原定 12 月 6 日的演出。已购票可按剧院公告联系原渠道处理。'
   },
   {
     id: 'yirenzhixia-stage-suzhou-2026', work: 'general', workTitle: '一人之下',
     title: '《一人之下》舞台剧第一部（苏州站）', type: '舞台剧',
     city: '苏州市', venue: '苏州开明大戏院', address: '大剧场',
     start: '2026-12-19', end: '2026-12-19',
     source: suzhouYiren, sourceName: '苏州文旅', sourceType: 'official-announcement',
     venueSchedule: { source: suzhouYiren, sessionTimes: ['2026-12-19 14:30:00'] },
     keywords: ['国漫', '2.5次元', '真人舞台剧'],
   },
   {
     id: 'bilibili-show-1008532', work: 'general', workTitle: '一人之下',
     title: '《一人之下》XR沉浸互动主题展', type: '沉浸展览',
     city: '上海市', venue: '美罗城', address: '徐汇区肇嘉浜路1111号 · 6楼影元社',
     start: '2026-12-19', end: '2027-02-21',
     source: 'https://show.bilibili.com/platform/detail.html?id=1008532',
     sourceName: '哔哩哔哩会员购', sourceType: 'public-ticket-directory',
     sourceLocation: { system: 'GCJ02', lng: 121.439651, lat: 31.19295 },
     keywords: ['国漫', '虚拟现实', '互动展'],
     description: '在电影空间体验《一人之下》的互动故事。具体入场时段需预约。'
   },
   {
     id: 'huyao-music-nanjing-2026', work: 'general', workTitle: '狐妖小红娘',
     title: '《狐妖小红娘》第三部音乐互动演唱会（南京站）', type: '音乐会',
     city: '南京市', venue: '1701 Live House', address: '雨花台区安德门大街57号',
     start: '2026-12-27', end: '2026-12-27',
     source: nanjingHuyao, sourceName: '猫眼演出 · 豆瓣同城', sourceType: 'public-ticket-directory',
     venueSchedule: { source: nanjingHuyao, sessionTimes: ['2026-12-27 13:30:00'] },
     keywords: ['国漫', '2.5次元', '涂山'],
   },
   {
     id: 'bilibili-show-1006376', work: 'general', workTitle: '狐妖小红娘',
     title: '正版国漫2.5次元《狐妖小红娘 第三部》演唱会2026巡演（取消）', type: '音乐会',
     city: '上海市', venue: 'MAO Livehouse上海', address: '黄浦区重庆南路308号3楼',
     start: '2026-12-26', end: '2026-12-26',
     source: 'https://show.bilibili.com/platform/detail.html?id=1006376',
     sourceName: '哔哩哔哩会员购', sourceType: 'public-ticket-directory',
     keywords: ['国漫', '2.5次元', '涂山', '取消'],
     description: '会员购已标记原定 12 月 26 日的上海场取消。已购票可查看原购票渠道的公告。'
   },
   {
     id: 'ccam-cels-first-2026', work: 'general', workTitle: '中国动画',
     title: '珍品拾遗 · 光影塑梦的赛璐璐', type: '原画展',
     city: '杭州市', venue: '中国动漫博物馆', address: '4楼艺美空间',
     start: '2026-05-01', end: '2026-06-30',
     source: 'https://ccam.hzxcw.gov.cn/m/article/705.html', sourceName: '中国动漫博物馆',
     keywords: ['手绘动画', '赛璐璐', '原画手稿', '国漫'],
     description: '博物馆藏品轮展第一期，展出海内外手绘动画中的赛璐璐原稿。'
   },
   {
     ...langlangshan,
     ...animationStudio,
     id: 'langlangshan-meiyingyuan-2026', title: '《浪浪山小妖怪》出山节周年庆', type: '周年活动',
     start: '2026-08-02', end: '2026-08-02', keywords: [...langlangshan.keywords, '上海美影源'],
     source: 'https://www.shanghai.gov.cn/nw4411/20260803/0244450231244be0b9fa40315a583ca5.html',
     sourceName: '上海市政府门户 · 解放日报',
     description: '周年活动在美影源开场，导演於水参加创作分享，现场设置了作品主题场景。'
   },
   {
     ...langlangshan,
     id: 'langlangshan-taopu-2026', title: '《浪浪山小妖怪》主创分享会', type: '创作分享',
     city: '上海市', venue: '桃浦中央公园', address: 'The Garden 二楼展演空间',
     start: '2026-08-16', end: '2026-08-16',
     source: 'https://www.shpt.gov.cn/lxtp-top/20260817/972259.html',
     sourceName: '上海市普陀区人民政府',
     description: '「夏之书香」的第五场活动，监制兼艺术总监陈廖宇谈动画改编和国画技法。'
   },
   {
     ...langlangshan,
     id: 'langlangshan-putuo-screening-2026', title: '《浪浪山小妖怪》普陀公益放映', type: '动画放映',
     city: '上海市', venue: '普陀区文化馆', address: '兰溪路138号五楼小剧场',
     start: '2026-08-26', end: '2026-08-26',
     source: 'https://www.shpt.gov.cn/bm-ms/20260824/972390.html',
     sourceName: '上海市普陀区人民政府',
     description: '区文化馆的公益电影场。原排期为 8 月 26 日 13:30。'
   },
   {
     id: 'zjam-animation-heroes-2026', work: 'general', workTitle: '中国动画',
     title: '繁天录 · 中国动画英雄潮流特展', type: '主题展览',
     city: '杭州市', venue: '浙江美术馆', address: '4、5、6号展厅',
     start: '2026-07-10', end: '2026-09-06',
     source: 'https://www.zjam.org.cn/site/exbition/ExbitionDetail.aspx?etid=2904&type=1',
     sourceName: '浙江美术馆',
     keywords: ['中国动画', '国漫', '大闹天宫', '哪吒', '天书奇谭', '铁扇公主', '长安三万里', '原画手稿'],
     description: '浙江美术馆与中国美术学院主办，以手稿、赛璐珞片和动画文献呈现中国动画中的英雄形象。'
   },
   {
     ...langlangshan,
     id: 'langlangshan-hongkong-2026', title: '中国内地电影展 · 《浪浪山小妖怪》香港开幕放映', type: '动画放映',
     city: '香港', venue: '香港大会堂', address: '剧院',
     start: '2026-10-06', end: '2026-10-06',
     source: 'https://www.hmo.gov.cn/2026/10/08/ARTIOZvgRxEkVtbpUDUyhRdb261008.shtml',
     sourceName: '国务院港澳事务办公室 · 新华网',
     description: '中国内地电影展 2026 的开幕影片，公开排期为 10 月 6 日 19:45。'
   },
   ...[
     ['nezha-1979', 13012, '哪吒闹海', '2026-10-01', '9:30、14:30', '一楼儿童影厅'],
     ['white-snake-origin', 265554, '白蛇：缘起', '2026-10-05', '9:30、14:30、18:30', ''],
     ['white-snake-floating', 443857, '白蛇：浮生', '2026-10-07', '9:30、14:30、18:30', ''],
   ].map(([slug, subject, workTitle, date, sessions, address]) => ({
     id: 'longhua-screening-' + slug + '-2026', work: 'bgm-' + subject, workTitle,
     title: '《' + workTitle + '》龙华公益放映', type: '动画放映',
     city: '深圳市', venue: '龙华图书馆（新馆）', address, start: date, end: date,
     source: longhuaScreenings, sourceName: '深圳市龙华区文化广电旅游体育局',
     description: '「龙图共影」动画名作展。原排期为 ' + sessions + '。'
   })),
 ];
 D.events.push(...animationProgrammes.map(event => ({ ...event, country: '中国', verified: true })));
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
 ['luye','hei','鹿野','鹿野比小黑更早拜无限为师。《罗小黑战记2》里，小黑第一次跟师姐一起出门。','御灵系 · 金','https://luoxiaohei-movie.com/2nd/character/'],
 ['tanjiro','kimetsu','灶门炭治郎','炭治郎把妹妹背在身上，一边做鬼杀队的任务，一边打听怎样让她变回来。遇上曾经害过人的鬼，有时他也能体会到对方还活着时的难处。','水之呼吸','https://kimetsu.com/anime/risshihen/character/'],
 ['nezuko','kimetsu','灶门祢豆子','白天，祢豆子躲进哥哥背上的木箱。碰上需要保护的人，她也会从箱子里出来。兄妹在雪地里就这样护过彼此，后来还是一样。','血鬼术','https://kimetsu.com/anime/risshihen/character/'],
 ['zenitsu','kimetsu','我妻善逸','什么动静都逃不过善逸的耳朵，这也让他格外容易吓一跳。怕到昏过去时，他练熟的那一式雷之呼吸，反倒能稳稳使出来。','雷之呼吸','https://kimetsu.com/anime/risshihen/character/'],
 ['inosuke','kimetsu','嘴平伊之助','戴着野猪头套的伊之助喜欢找人较量，连着急关心别人时也会大声嚷嚷。和炭治郎待久了，渐渐有人听得懂他那些藏在嚷嚷里的好意。','兽之呼吸','https://kimetsu.com/anime/risshihen/character/'],
 ['kanao','kimetsu','栗花落香奈乎','香奈乎从前遇事会抛硬币。蝶屋里，炭治郎也替她抛过一次，希望她以后做决定时能多听听自己的心意。','花之呼吸','https://kimetsu.com/anime/risshihen/character/']
 ].map(([id,work,name,description,ability,source])=>({id,work,name,description,ability,source}));
 D.characterExamples = [
  { person: 'luye', file: 'hei-sequel-luye.png' },
  { person: 'wuxian', file: 'hei-keyvisual-cover.webp', caption: '多人同框', source: 'https://luoxiaohei-movie.com/1st/' },
 ];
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
