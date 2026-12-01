# 字体许可

本目录为站点字体和其本地生成源，沿用 SIL Open Font License 1.1，全文见 `OFL.txt`。字体许可独立于程序许可，不可单独售卖字体文件。

| 文件 | 字体与来源 | 版权 |
|---|---|---|
| `NotoSansSC-500.woff2`、`NotoSansSC-700.woff2`、`NotoSansSC-900.woff2` | Noto Sans SC，Google Fonts；复用本机已有的 GB2312 静态子集 | © 2014–2021 Adobe，Reserved Font Name “Source” |
| `RoamSans-500.woff2`、`RoamSans-700.woff2`、`RoamSans-900.woff2` | 从上述 Noto Sans SC 生成的站点子集 | © 2014–2021 Adobe，Reserved Font Name “Source” |
| `Anton-400.woff2` | Anton，Google Fonts；复用本机已有文件 | © 2020 The Anton Project Authors |
| `RoamDisplay-500.woff2` | 霞鹜文楷 Medium（LXGW WenKai）；从本机副本生成的标题子集 | © 2021–2025 LXGW、© 2020 The Klee Project Authors |

原 Noto Sans SC WOFF2 由既有 WOFF 无损重封装。站点子集保留常用汉字、现有界面用字和版权/许可信息，其他字由系统字体显示。字体内部名称未使用保留名 “Source”。在有 FontTools 和 Brotli 的 Python 环境运行 `python tools/subset_ui_fonts.py` 可更新子集。

字体可按 OFL 随软件嵌入和分发。若以后修改带保留名的字体，应继续遵守 OFL 的命名及再分发条件。

标题字形可用 `python tools/subset_ui_fonts.py --display-source <本机霞鹜文楷 Medium 字体文件>` 更新。子集保留原版权与许可记录，内部字体名称为 Roam Display。上游项目见 [LXGW WenKai](https://github.com/lxgw/LxgwWenKai)。
