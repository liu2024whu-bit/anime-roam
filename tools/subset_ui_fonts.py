"""Build the body fonts, or the display subset from a local LXGW WenKai Medium file."""

import argparse
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont


ROOT = Path(__file__).resolve().parents[1]
FONT_DIR = ROOT / "assets" / "fonts"
DISPLAY_TITLES = (
    "你来你也过不了第二关叠牌 热热手 七层深局 双塔牵制 错位回廊 四庭迷阵 环廊终局"
    "通过 暂存槽满了 牌局被封住了 牌局已暂停 休息一下 第一关"
    "次元漫游 剧情回顾 相关网址 卡卡西和他的第七班 罗小黑森林之外 富冈义勇水柱的心事"
    "中国奇谭 小妖怪的夏天"
    "游戏大厅 守望塔防 忍术无双 清草工坊 活动日历 漫游工具 我的专题 我的片单"
    "探索动画 动画热榜 新番时间表 作品专题 角色搜索 情报站"
    "角色识图 读公告 图片整理 活动统计 公告统计 总览"
    "角色与图片 地图与活动 公告资料 漫游助手 地点与路线 识别角色 查活动公告 整理图片 场馆影像"
    "活动地图 地图统计 城市分布 按月看档期 巡回顺序 年月日至"
    "正闰冬腊初廿一二三四五六七八九十"
    "0123456789 ！？。，、·－"
)


def build_display(source: Path):
    destination = FONT_DIR / "RoamDisplay-500.woff2"
    names = {1: "Roam Display", 3: "RoamDisplay-Medium", 4: "Roam Display Medium",
             6: "RoamDisplay-Medium", 16: "Roam Display"}
    with TTFont(source, recalcTimestamp=False) as font:
        missing = set(DISPLAY_TITLES).difference(map(chr, font.getBestCmap()))
        if missing:
            raise ValueError(f"Display source is missing {''.join(sorted(missing))!r}")
        options = subset.Options()
        options.name_IDs = ["*"]
        font_subset = subset.Subsetter(options=options)
        font_subset.populate(text=DISPLAY_TITLES)
        font_subset.subset(font)
        for entry in font["name"].names:
            if entry.nameID in names:
                entry.string = names[entry.nameID]
        font.flavor = "woff2"
        font.save(destination)
    print(f"{destination.name}: {destination.stat().st_size:,} bytes", flush=True)


def build_body():
    sources = [ROOT / "index.html", *sorted((ROOT / "js").glob("*.js"))]
    characters = set("".join(path.read_text(encoding="utf-8") for path in sources))
    # Keep Latin text and the common GB2312 Chinese characters used by live feeds.
    characters.update(chr(codepoint) for codepoint in range(0x20, 0x250))
    for lead in range(0xB0, 0xD8):
        for trail in range(0xA1, 0xFF):
            characters.update(bytes((lead, trail)).decode("gb2312", errors="ignore"))

    for weight in (500, 700, 900):
        original = FONT_DIR / f"NotoSansSC-{weight}.woff2"
        destination = FONT_DIR / f"RoamSans-{weight}.woff2"
        with TTFont(original, recalcTimestamp=False) as font:
            options = subset.Options()
            options.name_IDs = ["*"]
            font_subset = subset.Subsetter(options=options)
            font_subset.populate(text="".join(sorted(characters)))
            font_subset.subset(font)
            font.save(destination)
        print(f"{destination.name}: {destination.stat().st_size:,} bytes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--display-source", type=Path, help="Local LXGW WenKai Medium font")
    args = parser.parse_args()
    if args.display_source:
        build_display(args.display_source)
    else:
        build_body()
