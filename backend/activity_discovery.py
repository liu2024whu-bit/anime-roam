"""Bounded public-city discovery rules; no network, cookies, or user locations.

The source supplies an initial, not full pinyin. Optional existing transliteration
libraries add a local search aid; Chinese/initial lookup still works without one.
"""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
import re

from .activity_search import positive_id

try:
    from text_unidecode import unidecode as _transliterate
except ImportError:
    try:
        from unidecode import unidecode as _transliterate
    except ImportError:
        _transliterate = None

MAX_ROUND_PAGES = 12
MAX_SCOPE_PAGES = 2
MAX_REQUESTED_PAGES = 4
MAX_SCAN_PAGES = 32
NEW_CITIES_PER_ROUND = 3
CITY_READY_SECONDS = 10 * 60
SCAN_SECONDS = 24 * 60 * 60
PINYIN_READINGS = {
    "重庆": "chong qing", "厦门": "xia men", "长沙": "chang sha", "长春": "chang chun",
    "长治": "chang zhi", "六安": "lu an", "蚌埠": "beng bu", "朝阳": "chao yang",
    "乐山": "le shan", "乐东": "le dong", "乐清": "yue qing", "台州": "tai zhou",
    "儋州": "dan zhou", "亳州": "bo zhou", "丽水": "li shui", "漯河": "luo he",
}


def _text(value, limit=80):
    return re.sub(r"\s+", " ", value).strip()[:limit] if isinstance(value, str) else ""


def phonetic(name):
    value = PINYIN_READINGS.get(name)
    if value is None and _transliterate:
        value = _transliterate(name)
    words = re.findall(r"[a-z]+", (value or "").lower())
    return "".join(words), "".join(word[0] for word in words)


def normalize_cities(rows, *, legacy=False):
    """Retain every verified type-2 ID, even zero source hints or shared names."""
    found = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or (row.get("type") != 2 and not (legacy and "type" not in row)):
            continue
        identifier = positive_id(row.get("id"))
        source_name = _text(row.get("sourceName") or row.get("name"))
        name = _text(row.get("fullname") or row.get("name"))
        if not identifier or not name or not source_name:
            continue
        initial = _text(row.get("first_letter") or row.get("firstLetter"), 1).upper()
        initial = initial if re.fullmatch("[A-Z]", initial) else ""
        pinyin, short = phonetic(source_name)
        hint = row.get("num", row.get("sourceCountHint", 0))
        hint = hint if isinstance(hint, int) and not isinstance(hint, bool) and hint >= 0 else 0
        city = {"id": identifier, "name": name, "fullname": name, "sourceName": source_name,
                "type": 2, "firstLetter": initial, "parentId": positive_id(row.get("parent_id") or row.get("parentId")),
                "sourceCountHint": hint, "pinyin": pinyin, "short": short,
                "provinceId": positive_id(row.get("parent_id") or row.get("parentId") or row.get("provinceId")),
                "provinceName": _text(row.get("provinceName"))}
        if identifier not in found:
            found[identifier] = city
    return list(found.values())


def public_directory(data):
    if not isinstance(data, dict) or not isinstance(data.get("list"), list) or not isinstance(data.get("more", []), list):
        raise ValueError("公开城市目录格式无效")
    rows = list(data["list"])
    for group in data.get("more", []):
        if not isinstance(group, dict) or not isinstance(group.get("list"), list):
            raise ValueError("公开城市目录分组无效")
        rows.extend(group["list"])
    cities = normalize_cities(rows)
    if not cities:
        raise ValueError("公开城市目录未含有效城市")
    return cities


def public_provinces(data, cities):
    rows = list(data.get("list", []))
    for group in data.get("more", []):
        if isinstance(group, dict) and isinstance(group.get("list"), list):
            rows.extend(group["list"])
    provinces = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("type") != 1:
            continue
        identifier = positive_id(row.get("id"))
        name, short = _text(row.get("fullname") or row.get("name")), _text(row.get("name"))
        if identifier and name and short:
            provinces[identifier] = {"id": identifier, "name": name, "sourceName": short,
                                     "firstLetter": _text(row.get("first_letter"), 1), "sourceType": "type1"}
    # These six labels and their parent IDs come from the actual source city
    # rows. They are explicit derived groups, never fabricated source type-1 rows.
    parent_labels = {"北京", "上海", "天津", "重庆", "香港", "澳门"}
    for city in cities:
        parent = city.get("parentId")
        if parent and parent not in provinces and city["sourceName"] in parent_labels:
            provinces[parent] = {"id": parent, "name": city["name"], "sourceName": city["sourceName"],
                                 "firstLetter": city["firstLetter"], "sourceType": "city-parent",
                                 "derivedFromCityId": city["id"]}
    for city in cities:
        parent = city.get("parentId")
        if parent and parent not in provinces:
            provinces[parent] = {"id": parent, "name": f"来源分组 {parent}", "sourceName": "",
                                 "firstLetter": "", "sourceType": "unlabelled-source-parent"}
        city["provinceId"] = parent
        city["provinceName"] = provinces.get(parent, {}).get("name", "")
    return sorted(provinces.values(), key=lambda province: (province["firstLetter"], province["id"]))


def logical_cities(rows):
    """Stable logical choices, while retaining every source alias ID internally."""
    groups = {}
    for city in normalize_cities(rows, legacy=True):
        # This public type-2 row is an overseas aggregate, not a selectable city.
        if city["id"] == 900001 and city["sourceName"] == "海外":
            continue
        groups.setdefault((city["name"], city.get("parentId")), []).append(city)
    result = []
    for cities in groups.values():
        active = [city for city in cities if city["sourceCountHint"] > 0]
        chosen = deepcopy((active or cities)[0])
        chosen["aliasIds"] = [city["id"] for city in cities if city["id"] != chosen["id"]]
        chosen["aliases"] = sorted({city["name"] for city in cities} | {city["sourceName"] for city in cities})
        result.append(chosen)
    return sorted(result, key=lambda city: (city["firstLetter"], city["pinyin"], city["name"], city["id"]))


def matches_city(city, query):
    query = re.sub(r"\s+", "", _text(query)).lower()
    if not query:
        return True
    values = [city.get(key, "") for key in ("name", "sourceName", "pinyin", "short", "firstLetter")]
    values.extend(city.get("aliases", []))
    return any(query in re.sub(r"\s+", "", str(value)).lower() for value in values)


def begin_scan(scope, now):
    scan = deepcopy(scope.get("scan") or {})
    try:
        age = (now - datetime.fromisoformat(scan["startedAt"].replace("Z", "+00:00"))).total_seconds()
    except (KeyError, AttributeError, TypeError, ValueError):
        age = SCAN_SECONDS
    page = scan.get("nextPage")
    if (not isinstance(page, int) or isinstance(page, bool) or not 1 <= page <= MAX_SCAN_PAGES
            or scan.get("complete") or scan.get("stalled") or not 0 <= age < SCAN_SECONDS):
        scan = {"startedAt": now.isoformat(), "nextPage": 1, "seenIds": [], "signatures": [],
                "pagesRead": 0, "complete": False, "stalled": False}
    return scan


def page_progress(data, requested, scan, *, page_size=16):
    """The observed growing total/numPages=0 never proves a terminal page."""
    if not isinstance(data.get("result"), list):
        raise ValueError("活动目录缺少可识别列表")
    records = data["result"]
    if len(records) > page_size:
        raise ValueError("活动目录返回超出已核分页长度")
    echo = data.get("page")
    if echo is not None and (not isinstance(echo, int) or isinstance(echo, bool) or echo != requested):
        return {"stop": "page-mismatch", "complete": False, "stalled": True, "accept": False}
    identifiers = [identifier for row in records if isinstance(row, dict)
                   if (identifier := positive_id(row.get("id"))) is not None]
    if records and not identifiers:
        raise ValueError("活动目录未含有效项目ID")
    signature = hashlib.sha256(",".join(map(str, identifiers)).encode("ascii")).hexdigest()
    seen = set(scan.get("seenIds", []))
    if identifiers and (signature in scan.get("signatures", []) or not set(identifiers) - seen):
        return {"stop": "repeated-page", "complete": False, "stalled": True, "accept": False}
    if not records:
        stop, complete = "empty-page", True
    elif data.get("isLastBrush") is True:
        stop, complete = "source-last-page", True
    elif echo is None:
        stop, complete = "pagination-unverified", False
    elif requested >= MAX_SCAN_PAGES:
        stop, complete = "scan-budget", False
    else:
        stop, complete = "", False
    return {"stop": stop, "complete": complete, "stalled": stop in {"pagination-unverified", "scan-budget"},
            "accept": True, "ids": identifiers, "signature": signature,
            "nextPage": requested + 1, "seenIds": sorted(seen | set(identifiers))}


def round_city_ids(cities, scopes, cursor, *, new_limit=NEW_CITIES_PER_ROUND):
    """Only a few new cities join a round; the full directory is never swept."""
    ids = [city["id"] for city in sorted(cities, key=lambda city: not bool(city.get("sourceCountHint")))]
    if not ids:
        return [], 0
    start = cursor % len(ids) if isinstance(cursor, int) else 0
    chosen, visited = [], 0
    for offset in range(len(ids)):
        visited = offset + 1
        identifier = ids[(start + offset) % len(ids)]
        if str(identifier) not in scopes:
            chosen.append(identifier)
            if len(chosen) == new_limit:
                break
    return chosen, (start + visited) % len(ids)
