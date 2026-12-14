"""TVmaze animation ratings and streaming schedules."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
import json
import re
from threading import Lock
from time import monotonic
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from .catalog_heat import SHANGHAI


SHOWS = {
    "cn": {
        55050: "时光代理人",
        45530: "伍六七",
        24837: "全职高手",
        46240: "仙王的日常生活",
        51670: "天官赐福",
        49314: "雾山五行",
        35551: "斗罗大陆",
        69679: "斗罗大陆Ⅱ 绝世唐门",
        49302: "凡人修仙传之凡人风起天南",
        70766: "诡秘之主",
    },
    "intl": {
        488: "火影忍者 疾风传",
        41469: "鬼灭之刃",
        69956: "葬送的芙莉莲",
        55138: "英雄联盟：双城之战",
        48450: "咒术回战",
        73023: "胆大党",
        59698: "间谍过家家",
        64632: "我独自升级",
        1505: "航海王",
        555: "降世神通：最后的气宗",
    },
}
MAX_STALE = 86400
_CACHE = {}
_LOCK = Lock()
STREAMING_URL = "https://api.tvmaze.com/schedule/web?date="
# TVmaze publishes the streaming schedules and alternate titles under CC BY-SA.
STREAMERS = {
    "Bilibili": ("bilibili", {"www.bilibili.com", "bilibili.com"}),
    "Tencent QQ": ("tencent", {"v.qq.com"}),
    "iQIYI": ("iqiyi", {"www.iqiyi.com", "www.iq.com"}),
    "Youku": ("youku", {"www.youku.com", "v.youku.com", "list.youku.com"}),
}
GENRE_TAGS = {
    "Action": "战斗", "Adventure": "冒险", "Comedy": "搞笑", "Fantasy": "奇幻",
    "Food": "美食", "History": "历史", "Music": "音乐", "Mystery": "悬疑",
    "Romance": "恋爱", "Science-Fiction": "科幻", "Sports": "运动",
}
CHINESE_TITLES = {
    **SHOWS["cn"],
    7750: "罗小黑战记", 20734: "狐妖小红娘", 80527: "牧神记",
    49652: "一念永恒", 52178: "吞噬星空", 59405: "大王饶命", 62143: "逆天至尊",
    63490: "诛仙", 67773: "炼气十万年", 68583: "遮天", 69742: "大主宰年番",
    71442: "逆天邪神", 71544: "仙逆", 73611: "丹道至尊", 76750: "绝世战魂",
    78992: "灵武大陆", 80626: "都市古仙医", 88572: "九阳武神", 89284: "光阴之外",
    92283: "灵境行者", 93193: "东大高武学院", 93208: "择日飞升", 93322: "一斩苍穹",
    94914: "大夏守墓人", 69998: "沧元图",
}


def _https(value, hosts):
    try:
        parsed = urlsplit(value) if isinstance(value, str) else None
    except ValueError:
        return ""
    if not parsed or parsed.scheme not in {"https", "http"} or parsed.netloc not in hosts or parsed.path in {"", "/"}:
        return ""
    return parsed._replace(scheme="https", query="", fragment="").geturl()


def _genre_tags(genres):
    if not isinstance(genres, list):
        return []
    return list(dict.fromkeys(GENRE_TAGS[g] for g in genres if isinstance(g, str) and g in GENRE_TAGS))


def _time(episode, day):
    airtime = episode.get("airtime")
    if not isinstance(airtime, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", airtime):
        return ""
    stamp = episode.get("airstamp")
    try:
        parsed = datetime.fromisoformat(stamp) if isinstance(stamp, str) else None
    except ValueError:
        return airtime
    local = parsed.astimezone(SHANGHAI) if parsed and parsed.tzinfo else None
    return local.strftime("%H:%M") if local and local.date().isoformat() == day else airtime


def streaming_releases(rows, day):
    if not isinstance(rows, list):
        raise ValueError("TVmaze 放送表格式有变")
    shows = {}
    for episode in rows:
        if not isinstance(episode, dict) or episode.get("airdate") != day or episode.get("type") != "regular":
            continue
        embedded = episode.get("_embedded") or {}
        show = embedded.get("show") if isinstance(embedded, dict) else None
        if not isinstance(show, dict) or show.get("type") != "Animation":
            continue
        channel = show.get("webChannel")
        provider = STREAMERS.get(channel.get("name")) if isinstance(channel, dict) else None
        identifier, name = show.get("id"), show.get("name")
        if not provider or type(identifier) is not int or not 0 < identifier < 10**9 or not isinstance(name, str) or not name.strip():
            continue
        if show.get("language") != "Chinese" and not (not show.get("language") and identifier in CHINESE_TITLES):
            continue
        platform, hosts = provider
        outlet = _https(show.get("officialSite"), hosts)
        if platform == "tencent":
            cover = re.match(r"(https://v\.qq\.com/x/cover/\w+)/\w+\.html$", outlet)
            if cover:
                outlet = cover[1] + ".html"
        source = f"https://www.tvmaze.com/shows/{identifier}"
        images = show.get("image")
        image = _https(images.get("medium"), {"static.tvmaze.com"}) if isinstance(images, dict) else ""
        title = CHINESE_TITLES.get(identifier, name.strip()[:150])
        label = episode.get("name")
        match = re.fullmatch(r"Episode (\d{1,5})", label, re.I) if isinstance(label, str) else None
        number = int(match[1]) if match else episode.get("number")
        release = {
            "platform": platform, "url": outlet or source, "source": source,
            "time": _time(episode, day), "episode": f"第{number}集" if type(number) is int and number > 0 else "",
        }
        row, entries = shows.setdefault(identifier, ({
            "id": f"tvmaze-{identifier}", "title": title, "original": name.strip()[:150],
            "image": image, "domestic": True, "broadcast": release, "tags": _genre_tags(show.get("genres")),
            "season": episode.get("season") if type(episode.get("season")) is int else None,
        }, set()))
        entries.add(episode["id"] if type(episode.get("id")) is int else release["episode"])
        if len(entries) > 1:
            row["broadcast"]["episode"] = f"更新 {len(entries)} 集"
    return [row for row, _ in shows.values()]


def download_streaming_day(path):
    day = date.fromisoformat(path.removeprefix(STREAMING_URL)).isoformat()
    url = STREAMING_URL + day
    request = Request(url, headers={
        "User-Agent": "AnimeRoam/2.0 (noncommercial WebGIS course project)",
        "Accept": "application/json",
    })
    with urlopen(request, timeout=6) as response:
        if urlsplit(response.url).hostname != "api.tvmaze.com":
            raise ValueError("TVmaze 放送表地址异常")
        raw = response.read(1_000_001)
    if len(raw) > 1_000_000:
        raise ValueError("TVmaze 放送表超过读取限制")
    return streaming_releases(json.loads(raw), day)


def _show(identifier):
    url = f"https://api.tvmaze.com/shows/{identifier}"
    request = Request(url, headers={
        "User-Agent": "AnimeRoam/2.0 (noncommercial WebGIS course project)",
        "Accept": "application/json",
    })
    try:
        with urlopen(request, timeout=5) as response:
            if response.url != url:
                return None
            raw = response.read(100_001)
        result = json.loads(raw) if len(raw) <= 100_000 else None
        if isinstance(result, dict) and result.get("id") == identifier and result.get("type") == "Animation":
            return result
    except (OSError, ValueError):
        pass
    return None


def _snapshot(region, refresh):
    # At most ten documented show lookups per region and a cooldown shared by visitors.
    with _LOCK:
        now = monotonic()
        attempted, previous, stale = _CACHE.get(region, (None, {}, False))
        complete = len(previous) == len(SHOWS[region]) and not stale
        ttl = 120 if refresh else (3600 if complete else 180)
        if attempted is not None and now - attempted < ttl:
            if previous:
                return previous, stale
            raise ValueError("暂时无法读取 TVmaze 评分")

        identifiers = SHOWS[region]
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = pool.map(_show, identifiers)
            fetched = {identifier: show for identifier, show in zip(identifiers, results) if show is not None}
        checked = monotonic()
        stamp = datetime.now(timezone.utc).isoformat()
        shows = {
            identifier: entry for identifier, entry in previous.items()
            if identifier not in fetched and checked - entry[1] < MAX_STALE
        }
        stale = bool(shows)
        shows.update({identifier: (show, checked, stamp) for identifier, show in fetched.items()})
        _CACHE[region] = checked, shows, stale
        if not shows:
            raise ValueError("暂时无法读取 TVmaze 评分")
        return shows, stale


def _rating_row(identifier, title, show):
    rating = show.get("rating")
    score = rating.get("average") if isinstance(rating, dict) else None
    if type(score) not in (int, float) or not 0 < score <= 10:
        return None
    published = show.get("premiered")
    try:
        premiered = date.fromisoformat(published).isoformat()
    except (TypeError, ValueError):
        premiered = ""
    url = show.get("url")
    try:
        parsed = urlsplit(url) if isinstance(url, str) else None
    except ValueError:
        parsed = None
    if (not parsed or parsed.scheme != "https" or parsed.netloc != "www.tvmaze.com" or
            parsed.path.split("/")[1:3] != ["shows", str(identifier)] or parsed.query or parsed.fragment):
        url = f"https://www.tvmaze.com/shows/{identifier}"
    return {
        "id": identifier, "title": title, "date": premiered, "format": "动画剧集",
        "score": score, "ratingCount": None, "url": url,
    }


def selected_scores(*, days=0, region="cn", board="score", refresh=False, reader=None):
    if days != 0 or region not in SHOWS or board != "score":
        raise ValueError("TVmaze 支持国漫或国际剧集的历年评分榜")
    shows, stale = (reader or _snapshot)(region, refresh)
    titles = SHOWS[region]
    rows = [
        row for identifier, (show, _, _) in shows.items()
        if (row := _rating_row(identifier, titles[identifier], show)) is not None
    ]
    rows.sort(key=lambda row: (-row["score"], row["id"]))
    return {
        "items": rows, "region": region, "board": board, "metric": "score", "days": days,
        "start": "", "end": "", "fetchedAt": min((entry[2] for entry in shows.values()), default=""),
        "source": "TVmaze", "sourceKey": "tvmaze", "sourceUrl": "https://www.tvmaze.com/api#licensing",
        "license": "CC BY-SA 4.0", "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
        "total": len(titles), "unrated": len(shows) - len(rows), "incomplete": len(titles) - len(shows),
        "stale": stale,
    }
