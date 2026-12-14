"""Normalize the public ticket search used by the catalog and on-demand lookup.

Only the already-observed public search parameters are used. The ongoing
catalog excludes past events, while an explicit search can surface them.
Requests are bounded to the public first page and require no authentication.
"""
from datetime import datetime
import re
from urllib.parse import urlencode

SEARCH_SCOPES = (
    ("naruto", "火影忍者"), ("hei", "罗小黑"),
    ("kimetsu", "鬼灭之刃"), ("linkclick", "时光代理人"),
    ("btth", "斗破苍穹"),
)
MAX_SEARCH_RECORDS = 20
WORK_TITLES = {
    "naruto": re.compile(r"火影(?:忍者|同人|only|[ ·・×xX+]|$)|(?<![A-Za-z])NARUTO(?![A-Za-z])", re.I),
    "hei": re.compile(r"罗小黑|羅小黑"),
    "kimetsu": re.compile(r"鬼[灭滅](?:之刃|の刃|同人|only|[ ·・×xX+]|$)|Demon\s+Slayer", re.I),
    "linkclick": re.compile(r"时光代理人|時光代理人|(?<![A-Za-z])Link\s+Click(?![A-Za-z])", re.I),
    "btth": re.compile(r"斗破苍穹|鬥破蒼穹|双帝之战|雙帝之戰|Battle\s+Through\s+the\s+Heavens", re.I),
}


def positive_id(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,18}", value):
        identifier = int(value)
        return identifier if identifier > 0 else None
    return None


def matches_work(work, title):
    pattern = WORK_TITLES.get(work)
    return bool(pattern and isinstance(title, str) and pattern.search(title))


def search_url(keyword, version, *, on_demand=False):
    if not on_demand and keyword not in {keyword for _, keyword in SEARCH_SCOPES}:
        raise ValueError("作品搜索词不在固定公开白名单内")
    return "https://show.bilibili.com/api/ticket/search/list?" + urlencode({
        "version": version, "keyword": keyword, "pagesize": 16,
        "page": 1, "platform": "web",
    })


def source_date(value):
    """Prefer the explicit displayed event time; never use sale timestamps."""
    if not isinstance(value, str):
        return None
    if re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}", value):
        pattern = "%Y-%m-%d %H:%M:%S"
    elif re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        pattern = "%Y-%m-%d"
    else:
        return None
    try:
        return datetime.strptime(value, pattern).date().isoformat()
    except ValueError:
        return None


def parse_page(data, work, today, *, matches=None, include_ended=False):
    if not isinstance(data.get("result"), list) or (matches is None and work not in WORK_TITLES):
        raise ValueError("作品搜索缺少可识别的首屏列表")
    matches = matches or (lambda title: matches_work(work, title))
    records = data["result"][:MAX_SEARCH_RECORDS]
    stats = {"directoryRecords": len(records), "matchedRecords": 0,
             "expiredRecords": 0, "mismatchedRecords": 0, "invalidRecords": 0,
             "unavailableRecords": 0, "duplicateRecords": 0}
    normalized, seen, identifiers = [], set(), []
    for record in records:
        if not isinstance(record, dict):
            stats["invalidRecords"] += 1
            continue
        identifier = positive_id(record.get("id"))
        title = record.get("project_name")
        if not identifier or not isinstance(title, str) or not title.strip():
            stats["invalidRecords"] += 1
            continue
        identifiers.append(identifier)
        if identifier in seen:
            stats["duplicateRecords"] += 1
            continue
        seen.add(identifier)
        if not matches(title):
            stats["mismatchedRecords"] += 1
            continue
        stats["matchedRecords"] += 1
        start, end = source_date(record.get("start_time")), source_date(record.get("end_time"))
        reversed_time = (isinstance(record.get("start_time"), str) and isinstance(record.get("end_time"), str)
                         and len(record["start_time"]) == len(record["end_time"]) == 19
                         and record["start_time"] > record["end_time"])
        if not start or not end or end < start or reversed_time:
            stats["invalidRecords"] += 1
            continue
        ended = end < today
        if ended:
            stats["expiredRecords"] += 1
            if not include_ended:
                continue
        sale_flag = str(record.get("sale_flag", ""))
        cancelled = re.search(r"已取消|已撤销|已撤銷", sale_flag) or re.search(r"[（(]取消[）)]", title)
        inconsistent = not ended and re.search(r"已结束|已結束", sale_flag)
        if cancelled or inconsistent:
            stats["unavailableRecords"] += 1
            continue
        # Only business fields needed by the existing item builder are copied.
        normalized.append({
            "id": identifier, "project_name": title, "start_time": start, "end_time": end,
            "city": record.get("city"), "cityId": positive_id(record.get("city_id") or record.get("cityId")),
            "venue_name": record.get("venue_name"), "venueId": positive_id(record.get("venue_id") or record.get("venueId")),
            "district_name": record.get("district_name"), "price_low": record.get("price_low"),
            "third_category_name": record.get("third_category_name"), "coordinate": record.get("coordinate"),
            "sale_flag": record.get("sale_flag"),
            "sourceStartTime": record.get("start_time"), "sourceEndTime": record.get("end_time"),
        })
    return normalized, identifiers, stats
