"""Reader counts for a curated set of animation articles on Chinese Wikipedia."""
from collections import Counter
from datetime import date, datetime, timedelta, timezone
import json
from threading import Lock
from time import monotonic
from urllib.error import URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen


WINDOWS = {7, 14, 30}
DEFAULT_DAYS = 30
HOST = "zh.wikipedia.org"
SOURCE = "https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/reference/page-views.html"

# Display names and public article titles are paired explicitly. Series articles can cover multiple seasons.
ARTICLES = {
    "cn": {
        "series": {
            "罗小黑战记": "罗小黑战记",
            "时光代理人": "时光代理人",
            "伍六七": "伍六七",
            "一人之下": "一人之下",
            "灵笼": "灵笼",
            "雾山五行": "雾山五行",
            "中国奇谭": "中國奇譚",
            "有兽焉": "有兽焉",
            "眷思量": "眷思量",
            "秦时明月": "秦时明月 (动画)",
            "画江湖之不良人": "画江湖之不良人",
        },
        "films": {
            "罗小黑战记（电影）": "罗小黑战记 (电影)",
            "罗小黑战记2": "罗小黑战记2",
            "哪吒之魔童降世": "哪吒之魔童降世",
            "哪吒之魔童闹海": "哪吒之魔童闹海",
            "白蛇：缘起": "白蛇：缘起",
            "白蛇2：青蛇劫起": "白蛇2：青蛇劫起",
            "白蛇：浮生": "白蛇：浮生",
            "长安三万里": "长安三万里",
            "深海": "深海 (電影)",
            "大鱼海棠": "大鱼海棠",
            "浪浪山小妖怪": "浪浪山小妖怪",
            "雄狮少年2": "雄狮少年2",
            "秦时明月3D电影龙腾万里": "秦时明月3D电影龙腾万里",
        },
    },
    "intl": {
        "series": {
            "火影忍者 疾风传": "火影忍者疾風傳",
            "鬼灭之刃": "鬼滅之刃 (動畫)",
            "咒术回战": "咒術迴戰 (動畫)",
            "葬送的芙莉莲": "葬送的芙莉蓮 (動畫)",
            "间谍过家家": "SPY×FAMILY間諜家家酒 (動畫)",
            "胆大党": "膽大黨 (動畫)",
            "怪兽8号": "怪獸8號 (動畫)",
            "进击的巨人": "進擊的巨人 (動畫)",
            "降世神通：最后的气宗": "降世神通：最後的氣宗",
        },
        "films": {
            "鬼灭之刃 无限列车篇": "劇場版「鬼滅之刃」無限列車篇",
            "鬼灭之刃 无限城篇 第一章": "劇場版「鬼滅之刃」無限城篇 第一章 猗窩座再襲",
            "链锯人 蕾塞篇": "劇場版『鏈鋸人 蕾潔篇』",
            "排球少年！！垃圾场决战": "劇場版 排球少年！！ 垃圾場的決戰",
            "你的名字。": "你的名字。",
            "铃芽之旅": "鈴芽之旅",
            "你想活出怎样的人生": "蒼鷺與少年",
            "蜘蛛侠：纵横宇宙": "蜘蛛俠：飛躍蜘蛛宇宙",
            "心灵奇旅": "靈魂奇遇記",
            "Kpop 猎魔女团": "Kpop 獵魔女團",
            "蓦然回首": "驀然回首 (2024年電影)",
        },
    },
}
_CACHE = {}
_LOCK = Lock()


def _read(titles):
    args = {
        "action": "query", "format": "json", "formatversion": 2,
        "prop": "pageviews", "pvipdays": 36, "redirects": 1,
        "converttitles": 1, "titles": "|".join(titles),
    }
    pages, aliases, continuation = {}, {}, {}
    for _ in range(6):
        request = Request(
            f"https://{HOST}/w/api.php?{urlencode(args | continuation)}",
            headers={"User-Agent": "AnimeRoam/2.0 (noncommercial WebGIS course project; article pageviews)",
                     "Accept": "application/json"},
        )
        with urlopen(request, timeout=8) as response:
            origin = urlsplit(response.url)
            if origin.scheme != "https" or origin.hostname != HOST:
                raise ValueError("维基百科接口跳转异常")
            raw = response.read(250_001)
            if len(raw) > 250_000:
                raise ValueError("维基百科响应过长")
            payload = json.loads(raw)
        query = payload.get("query", {})
        if not isinstance(query.get("pages"), list):
            raise ValueError("维基百科暂未返回阅读统计")
        for key in ("normalized", "converted", "redirects"):
            for entry in query.get(key, []):
                aliases[entry["from"]] = entry["to"]
        for page in query["pages"]:
            if type(page.get("pageid")) is int and isinstance(page.get("pageviews"), dict):
                pages[page["title"]] = page
        continuation = payload.get("continue")
        if not continuation:
            break
        if set(continuation) - {"continue", "pvipcontinue"}:
            raise ValueError("维基百科续页格式异常")
    else:
        raise ValueError("维基百科阅读数据未读取完整")

    results = {}
    for title in titles:
        canonical = title
        seen = set()
        while canonical in aliases and canonical not in seen:
            seen.add(canonical)
            canonical = aliases[canonical]
        if canonical in pages:
            results[title] = pages[canonical]
    if not results:
        raise ValueError("维基百科暂未返回阅读统计")
    return results


def _snapshot(titles, refresh):
    with _LOCK:
        cached = _CACHE.get(titles)
        if cached and monotonic() - cached[0] < (60 if refresh else 900):
            return cached[1], cached[2], False
        try:
            data = _read(titles)
        except (URLError, TimeoutError, OSError, ValueError, TypeError, KeyError, AttributeError):
            if cached and monotonic() - cached[0] < 86400:
                return cached[1], cached[2], True
            raise ValueError("暂时连不上维基百科，稍后可重新刷新") from None
        stamp = datetime.now(timezone.utc).isoformat()
        _CACHE[titles] = (monotonic(), data, stamp)
        return data, stamp, False


def _valid_count(value):
    return type(value) is int and value >= 0


def recent_reads(*, days=DEFAULT_DAYS, region="cn", board="heat", refresh=False, reader=None):
    if days not in WINDOWS:
        raise ValueError("维基阅读榜支持近 7、14、30 天")
    if region not in {*ARTICLES, "all"} or board not in {"heat", "rising", "series", "films"}:
        raise ValueError("没有这个维基阅读榜")
    rising = board == "rising"
    if rising and days != 7:
        raise ValueError("升温榜比较两个连续的 7 日时段")
    scopes = ARTICLES if region == "all" else (region,)
    entries = [(kind, name, title) for scope in scopes for kind, records in ARTICLES[scope].items()
               for name, title in records.items()]
    pages, stamp, stale = (reader or _snapshot)(tuple(title for _, _, title in entries), refresh)

    # New days may arrive at different times per article. Choose the most complete recent day.
    scoped = [row for row in entries if board in {"heat", "rising", row[0]}]
    canonical = {pages[title]["pageid"]: pages[title] for _, _, title in scoped if title in pages}
    available = Counter(day for page in (canonical or pages).values() for day, views in page["pageviews"].items()
                        if _valid_count(views))
    if not available:
        raise ValueError("维基百科暂未发布这些条目的阅读数")
    end_text = max(sorted(available)[-4:], key=lambda day: (available[day], day))
    end = date.fromisoformat(end_text)
    start = end - timedelta(days=days - 1)
    first_day = start - timedelta(days=days if rising else 0)
    dates = [(first_day + timedelta(days=offset)).isoformat() for offset in range((end - first_day).days + 1)]
    items, skipped, total, used = [], 0, 0, set()
    for kind, name, title in scoped:
        page = pages.get(title, {})
        identifier = page.get("pageid")
        if identifier in used:
            continue
        if identifier is not None:
            used.add(identifier)
        total += 1
        views = [page.get("pageviews", {}).get(day) for day in dates]
        if not all(map(_valid_count, views)):
            skipped += 1
            continue
        metrics = {}
        heat = sum(views)
        if rising:
            previous, current = sum(views[:days]), sum(views[days:])
            heat = current - previous
            metrics = {"previousViews": previous, "currentViews": current}
        if heat <= 0:
            continue
        items.append({
            "id": identifier, "title": name,
            "url": f"https://{HOST}/wiki/" + quote(page["title"].replace(" ", "_"), safe=""),
            "format": "动画电影" if kind == "films" else "动画剧集", "heat": heat, **metrics,
        })
    items.sort(key=lambda item: (-item["heat"], -item.get("currentViews", 0), item["id"]))
    return {
        "source": "中文维基百科", "sourceKey": "wikimedia", "sourceUrl": SOURCE,
        "days": days, "region": region, "board": board, "metric": "heat",
        "start": start.isoformat(), "end": end.isoformat(), "fetchedAt": stamp,
        "stale": stale, "total": total, "incomplete": skipped, "items": items,
    }
