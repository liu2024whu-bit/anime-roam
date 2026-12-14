"""按上海日期校验哔哩哔哩公开周表，缓存中只存已验证的排期。"""
from datetime import date, datetime
import json
import re
from urllib.request import Request, urlopen

from .catalog_heat import SHANGHAI
from .catalog_posters import cover_url

WEEK_PATH = "/bilibili-week/"
CHANNELS = {"4": "guochuang", "1": "anime"}


def _day(stamp):
    if type(stamp) is not int or not 0 < stamp < 4_102_444_800:
        return None
    return datetime.fromtimestamp(stamp, SHANGHAI)


def _release(entry, day, channel):
    if not isinstance(entry, dict):
        return None
    season, title = entry.get("season_id"), entry.get("title")
    if (type(season) is not int or not 0 < season < 10**9 or not isinstance(title, str)
            or not title.strip() or len(title) > 150):
        return None
    at = _day(entry.get("pub_ts"))
    delayed = entry.get("delay") == 1
    if at and at.date() != day:
        return None
    label = entry.get("pub_index")
    image = cover_url(entry.get("cover"))
    release = {
        "platform": "bilibili", "url": f"https://www.bilibili.com/bangumi/play/ss{season}",
        "source": f"https://www.bilibili.com/{CHANNELS[channel]}/timeline/",
        "time": at.strftime("%H:%M") if at and not delayed and entry.get("pub_time") == at.strftime("%H:%M") else "",
        "episode": label.strip() if isinstance(label, str) and len(label) <= 24 else "",
        "delayed": delayed,
    }
    return {"id": f"bili-{season}", "title": title.strip(), "image": image,
            "thumbnail": image + "@400w.webp" if image else "", "domestic": channel == "4", "broadcast": release}


def releases(data, week, channel):
    if not isinstance(data, dict) or data.get("code") != 0 or not isinstance(data.get("result"), list):
        raise ValueError("暂时读不到哔哩哔哩放送表")
    days = {}
    for entry in data["result"]:
        if not isinstance(entry, dict) or not isinstance(entry.get("episodes"), list):
            continue
        stamp = _day(entry.get("date_ts"))
        if not stamp or entry.get("date") != stamp.strftime("%m-%d"):
            continue
        day = (stamp.date() - week).days + 1
        if not 1 <= day <= 7 or day != entry.get("day_of_week"):
            continue
        rows = days.setdefault(str(day), {})
        for episode in entry["episodes"]:
            row = _release(episode, stamp.date(), channel)
            if row:
                rows.setdefault(row["id"], row)
    if not days:
        raise ValueError("哔哩哔哩放送表与本周日期不符")
    return {day: list(rows.values()) for day, rows in days.items()}


def timeline_url(channel, week):
    before = (datetime.now(SHANGHAI).date() - week).days
    if channel not in CHANNELS or week.weekday() or not 0 <= before < 7:
        raise ValueError("放送表日期有误")
    return f"https://api.bilibili.com/pgc/web/timeline?types={channel}&before={before}&after={6-before}"


def download_week(path):
    channel, start = path.removeprefix(WEEK_PATH).split("/")
    week = date.fromisoformat(start)
    url = timeline_url(channel, week)
    request = Request(url, headers={"User-Agent": "AnimeRoam/2.0 (Local WebGIS course project)",
                                    "Accept": "application/json"})
    with urlopen(request, timeout=3.5) as response:
        if response.url != url:
            raise ValueError("放送表地址异常")
        raw = response.read(1_000_001)
    if len(raw) > 1_000_000:
        raise ValueError("放送表超过读取限制")
    return releases(json.loads(raw), week, channel)
