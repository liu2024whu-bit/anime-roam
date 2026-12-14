# 游戏美术生成记录

游戏大厅题字和游戏开局题字在 `assets/title-art/` 中。大厅预览里的游戏名使用网页文字。四款游戏的主画面是按选择加载的 ImageGen 主题插画。游戏选择用 222 × 148 像素的实机裁图，分别呈现布塔和路线、小黑移动和迎敌、工坊草料以及叠牌的牌面和暂存位。

| 大厅插画 | 画面与规格 |
| --- | --- |
| `tower-pass.webp` | 中式山地烽火台和晨光里的山脊，1260 × 840 像素。 |
| `survival-ravine.webp` | 水墨石峡里的原创行者与一束飞火，1260 × 840 像素。 |
| `factory-keyart.webp` | 窗边的草铡与青草，768 × 512 像素。 |
| `tiles-keyart.webp` | 梅子色桌布上的飞鸟与柿子木牌，768 × 512 像素。 |

使用内置 imagegen；未使用额外API密钥。原始生成文件保留在工具的默认输出目录，交付使用的副本均在当前目录。生成内容为游戏插画素材，动画人物图仍从官方来源取得。

| 文件 | 生成规格 |
| --- | --- |
| `painted-icons-v1.png` | 4×4透明图集：绿叶、雷电晶石、黑猫、水浪、月亮、火焰、铜铃、折扇、星石、卷轴、干草、剪刀、磁铁、爆破包、宝箱、经验宝石。 |
| `weapon-icons-v1.png` | 4×4透明图集：雷切、苦无、御金剑阵、水龙、焰尾、星落、手里剑、冰晶、分身、引力裂隙、雷电漩涡、剑刃旋风、日轮火龙、红心、沙漏、宝箱。 |
| `weapon-icons-v2.png` | 以v1为背景提取编辑目标，保留1254×1254、16格及技能顺序，清掉灰白方底与漩涡内部的雾状填充，保留紧贴技能的半透明光效。全透明像素40706→527612；用于共用技能图标、割草特效及关卡援助。完整提示词在 `weapon-icons-v2-generation.json`。 |
| `building-icons-v1.png` | 4×4透明图集：弩塔、炮塔、冰塔、雷塔、石墙、金矿、日耀能源塔、治疗泉、增幅石碑、背篓、草剪、输送带、机械鼠、吸草机、压草机、探测器。 |
| `forest-arena-v1.png` | 正上方俯视森林清场，中央75%留作可读的战斗区域，外缘树冠、根系、石片、蕨类和角落池塘；无人物、文字或界面。 |
| `campaign-units-v1.png` | 4×4透明图集：敌军、首领、三名原创守护者和兵营士兵。用于塔防单位与通用敌人，不作为动画原作人物截图。 |
| `campaign-units-v2.png` | 对v1执行背景提取编辑，保留1254×1254、4×4格位和16个单位的顺序，移除各格周围的浅色雾底。两种塔防与割草敌人共用；v1保留供回退。完整提示词与编辑参数见 `campaign-units-v2-generation.json`。 |
| `campaign-terrain-v1.png` | 2×2手绘战场：森林、秋谷、雪地、遗迹。中央留出布防与道路区域。 |
| `defense-facilities-v1.png` | 4×4透明设施图集：14类自由守城设施、守护核心、矿脉。设施具有清楚的缩小轮廓，按格直接绘制。 |
| `defense-facilities-v2.png` | 以v1为编辑目标，清理建筑周围脱离轮廓的彩色/浅色雾底，保留1261×1247、16格建筑及其原格位。透明像素由460253增至620199；原v1留回退，完整编辑参数见 `defense-facilities-v2-generation.json`。 |
| `anime-heroes-v1.png` | 4列×4行透明同人角色动画图集：卡卡西、带土、小黑、炭治郎；每行4帧跑动，统一俯视角度。 |
| `anime-extra-heroes-v1.png` | 4列×5行透明同人图集：实弥、义勇、小芭内、无限、风息；每行4帧。义勇、无限、风息作为可玩角色，风/蛇两柱用于援护形象。 |
| `terrain-tiles-v1.png` | 4×4正俯视手绘地表材质：草地、阴影草地、浅水、深水、泥路、木桥、岩石、碎石、秋草、雪、石板、湿地、低叶、花草、裂土、落叶。用于纹理重复与地形缓存绘制。 |
| `tiles-table-plum-v1.webp` | ImageGen 原创牌桌布面，1536×1024，约 37 KB。深梅色棉麻，旧铜边与少量干印柿叶只在边角。中心宽 72%、高 82% 留作安静低对比度的出牌区。桌面和手机共用。 |

提示词的共同要求：production-ready game assets；polished hand-painted fantasy/cozy mobile game art；dimensional painted materials；warm highlights；clear silhouettes at small sizes；not flat vector outlines；not pixel art；no typography；no UI frames。图集要求exact 4×4 equal cells、透明背景、独立图形、四周留白且不跨格。场景要求strict orthographic top-down、no horizon、easy-to-read medium-dark jade/teal ground。

图集由CSS与Canvas直接按格取用，保留PNG透明度；三维草料与经营逻辑为代码生成。生成素材没有被当作官方作品截图或原作游戏资源。

同人角色动画的提示要求：top-down anime fan-game atlas；full-body centered in equal cells；consistent feet baseline；four consecutive running frames；crisp anime hair and clothing；actual transparent background。角色名称与服装特征用于同人创作，生成结果不是官方动画截图。

地表材质提示要求：strict top-down、seamless repeating square cells、fine hand-painted raster detail、restrained natural colors、no perspective、no labels、no UI、no separating borders。河道、桥梁和岩壁由独立地形渲染模块按实际规则组合，地形阻挡仍来自网格规则。

单位v2通过内置imagegen以透明背景编辑模式生成，意图为background-extraction，不改动玩法或图集裁切。保留人物、姿态、配色和格位，要求所有未使用区域alpha为0，仅轮廓与猫/史莱姆紧贴的光效允许柔边。原图几乎整张带有半透明底，新图有776558个全透明像素；已核对16格轮廓及实际战场显示。
