---
version: "alpha"
name: 次元漫游
description: 动画剧照、国漫题字与城市活动地图的桌面界面
colors:
  paper: "#F8F5EF"
  paper-raised: "#FFFDFA"
  ink: "#292823"
  forest: "#1A251B"
  vermilion: "#984537"
  cartography: "#27445E"
  guide-cream: "#FFFAEF"
typography:
  page-heading:
    fontFamily: "RoamDisplay, RoamSans"
    fontSize: 51px
    lineHeight: 1.16
  body:
    fontFamily: RoamSans
    fontSize: 15px
    lineHeight: 1.6
  annotation:
    fontFamily: RoamSans
    fontSize: 13px
    lineHeight: 1.5
rounded:
  preview: 13px
  control: 6px
  guide: 22px
spacing:
  control-gap: 8px
  reading-column-gap: 24px
  desk-margin: 56px
motion:
  response:
    duration: 180ms
    timingFunction: "cubic-bezier(.19,1,.34,1)"
  section:
    duration: 295ms
    timingFunction: "cubic-bezier(.18,.74,.28,1)"
  picture:
    duration: 500ms
    timingFunction: "cubic-bezier(.22,.73,.27,1)"
---

## Overview

首页先让人看一幅动画画面，然后从作品去看人物、找活动。地图回答发生在哪里、哪天能去，漫游助手把公告和截图放在手边核对。视觉以剧照的真实色彩和手绘题字为主。朱砂指向选择，靛蓝帮助在复杂底图上找到命令和数据。

## Colors

桌面基础值来自 [palette.css](styles/palette.css)，墨青画框用在首页专题。「开始做什么」与「现在选中什么」之间用明暗和线条分开，地图和游戏各有一套景色，页头、正文与键盘轮廓沿用全站规则。

统计侧栏沿用暖纸和窄分隔线。活动分布用墨绿的排名与点位。排行在图上说清展示的范围，完整类别留在明细。月份用朱砂连起所选月份、折线标记和地图。选定城市后先把本范围的场馆纳入视野，换月时只改变点位与折线选点。比较过用同一张桑基图展示全部与单条巡回，单条会变成一条横带。查看一段时改用靛青与赭金的两个站点和一枚箭头，侧栏和底图用同色标出前站和后站。多条接续用桑基带比较次数。可定位场次与收录总量分别标出。

## Typography

页面题字用站内作品字图和 RoamDisplay。作者自建专题用可读的中文标题，正文、按钮、日期与路线信息统一用 RoamSans，长活动名保留完整换行。可变字号与本地字体回退见 [typography.css](styles/typography.css)。

## Layout

1440 和 1060 宽的测试使用相同的功能分区。首页上半是剧照，选画和搜索各有固定高度。地图保留搜索带、可调整的侧栏和同一画布，侧栏只呈现当前任务。现场指引把气泡放在亮区一侧，若结果也是讲解对象，就给两个区域都留位置。浏览器放大到 125% 时仍能从目录跳章。横向空间较紧时，气泡可收窄到侧边空处。游戏大厅主画面优先，四款的启动反馈反映各自真实玩法。

## Motion

- **首页换画**。对照原来的前后画叠化和切窗取景。目标方案让上一镜在新镜加载期间持住，下一镜沿选中方向打开并由远处走到常态。分层视差只移动画面和题字图层，链接停在原来位置。 [共享元素案例](https://60fps.design/shots/filter/shared-element) · [Scrolltide 分层案例](https://www.scrolltide.co/academy/spotlight-hover-reveal-effect-claude-code)
- **地图**。场馆选中从实点向外显现，线沿真实坐标展开。月份调整时，原折线留在原地，选点和导线滑到所选月份，再突出增加的场次。巡回顺序进入跨城视角后按箭头方向亮一次，点击其中一段再看两个城市。图表下方的月份控制在窄投影上需要滚动。把播放、刻度和年月收成同一行，放到数字与图表之间，地图和图表也能同时看清。比较过直接换景和百度飞行，实录都出现大块瓦片占位。大幅换景用浏览器的局部过渡守住上一幅底图，新图到齐后用 210 毫秒淡入。侧栏与讲解框可以继续使用，长时间等不到瓦片时可以先看场馆索引。 [局部过渡说明](https://developer.chrome.com/blog/element-scoped-view-transitions) · [百度地图状态接口](https://lbsyun.baidu.com/docs/jsapi?title=jsapi4/guide/map/state)
- **地图侧栏**。拖动时地图保留原中心，线路和站点随底图移动。对照逐步重设两个 ECharts 绘制面的做法，保留地图图层已有的绘制面，侧栏图表分段调整。百度地图先更新尺寸，下一帧校正中心，连续拖动也能走完。松手或用键盘设定宽度后，两处图表贴合新尺寸，字号保持可读。底图还在加载时，地图和统计也分别记住选过的视角。
- **指引**。亮区先到位，边缘与气泡分开动，正文从进场就保持较高对比。比较过用 CSS 平滑移动再单独缩放气泡，以及让一次动画接管气泡的落点和缩放。采用后者，快退时随时从屏幕上的位置接着移动，经过亮区时直接找安全落点。地图换景时先亮路线结果，底图稳定后再移到路线上。瓦片较慢时，沿已经返回的真实道路先显示站序示意。静态分布和逐月播放会在薄幕上给地图留出清楚的画面。气泡收进侧栏，亮框仍对准图表和当前操作。公告的展期和原文、识图的截图和结论也各有亮区。更换章节时仍可跳过、返回和重开。 [CSS 变换顺序](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/transform)
- **游戏与工具**。复杂动作在本部件内完成。大厅海报切换时先更新开局按钮，再衔接画面。山口飞鸟、峡谷火星、草垛花粉与木牌落叶只短暂出现，开指引、切到后台或启用减弱动效时停止。局内用金线表示回风落点，叠牌用红签标同款、箭头指下一手。图片取景、公告换篇与模型出结果各用自己的落点。

入口反馈主要用 CSS 与浏览器动画。将本机 Motion 的弹簧、SVG 描边或可中断序列与浏览器原生实现做实机比较，再决定接入范围。每页静止时可以阅读和操作，动作结束回到常态，系统减少动态效果时直接显示结果。 [Motion 播放控制](https://motion.dev/docs/animate#controls)

## Do's and Don'ts

重要反馈有字、有轮廓且留得住。每个页面至少保有一个明确焦点，画面和数字素材能追溯到作品、场馆或数据源。两档桌面都检查实际内容、投影可读性、键盘及快速操作。 [DESIGN.md 规范](https://github.com/google-labs-code/design.md)
