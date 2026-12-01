"""Read published fictional character records from Bangumi's public v0 API."""
from datetime import date
import re
from unicodedata import normalize
from urllib.parse import urlsplit

from . import catalog


SOURCE = "Bangumi 公开角色资料"
SEARCH_LIMIT = 32
SEARCH_PATH = f"/v0/search/characters?limit={SEARCH_LIMIT}&offset=0"
DETAIL_TTL = 86400
# Full-name queries whose upstream fuzzy results omit these actual character pages.
EXACT_LOOKUPS = {
    "富冈义勇": 57309, "冨岡義勇": 57309, "富岡義勇": 57309,
    "罗小黑": 26123, "羅小黑": 26123, "萧炎": 99637, "蕭炎": 99637,
    "乔苓": 98247, "喬苓": 98247, "陆光": 98248, "陸光": 98248, "程小时": 98249, "程小時": 98249,
}
NAME_LABELS = ("简体中文名", "中文名", "繁体中文名", "繁體中文名")
ALIAS_LABELS = {
    *NAME_LABELS, "别名", "別名", "英文名", "日文名", "昵称", "暱稱",
    "纯假名", "純假名", "罗马字", "羅馬字", "alias", "职阶", "職階",
}
NAME_SEPARATOR = re.compile(r"[,、;/()]+")
HAN = r"[\u3400-\u4dbf\u4e00-\u9fff]"
KANA = r"[\u3041-\u30ff]"
MIXED_NAME = re.compile(rf"({HAN}{{2,}})({KANA}{{2,}})|({KANA}{{2,}})({HAN}{{2,}})")
BIRTH_LABELS = {"生日", "誕生日", "诞生日", "出生日期", "出生年月日", "生年月日", "birthday", "date of birth"}
PRIVATE_TERMS = re.compile(
    r"住址|门牌号|家庭地址|收件地址|身份证|联系电话|电话号码|手机号|邮箱|学号|微信号|账号|邮编|"
    r"经纬度|经度|纬度|北纬|南纬|东经|西经|坐标|访问令牌|api\s*(?:密钥|key)|"
    r"(?<![a-z])(?:gps|cookie|bearer)(?![a-z])|\bsk-[a-z0-9-]{8,}|\bwww\.|\.(?:com|net|org|cn|io|tv|edu|gov)\b",
    re.I,
)
ADDRESS_OR_COORDINATES = re.compile(
    r"[路街巷弄]\s*[0-9]+|[0-9]+\s*(?:栋|幢|单元|号院)|"
    r"(?:^| )[0-9]{1,3}(?:\.[0-9]+)? +[0-9]{1,3}(?:\.[0-9]+)?(?: |$)"
)
EAST_ASIAN_DATE = re.compile(
    r"(?:(?P<year>[0-9]{1,4})\s*年\s*)?(?P<month>[0-9]{1,2})\s*月\s*(?P<day>[0-9]{1,2})\s*日?"
)
NUMERIC_DATE = re.compile(
    r"(?P<year>[0-9]{4})(?P<separator>[-/.])(?P<month>[0-9]{1,2})(?P=separator)(?P<day>[0-9]{1,2})"
)
SHORT_DATE = re.compile(r"([0-9]{1,2})[./-]([0-9]{1,2})")
AVATAR_PATH = re.compile(
    r"(?:/r/[0-9]{1,4})?/pic/crt/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.(?:jpeg|jpg|png|webp|gif)", re.I
)


class InvalidInput(ValueError):
    """Input cannot be used as a public character lookup."""


def _keyword(value):
    if not isinstance(value, str) or len(value) > 64:
        raise InvalidInput("请输入 1 至 48 个字符的公开角色名。")
    name = normalize("NFKC", value).strip()
    if not 1 <= len(name) <= 48:
        raise InvalidInput("请输入 1 至 48 个字符的公开角色名。")
    if (
        not any(char.isalpha() for char in name)
        or any(not (char.isalnum() or char in " .·・-'’") for char in name)
        or sum(char.isdigit() for char in name) > 5
        or PRIVATE_TERMS.search(name)
        or ADDRESS_OR_COORDINATES.search(name)
    ):
        raise InvalidInput("请输入公开动漫角色名，避免包含联系方式或位置信息。")
    return " ".join(name.split())


def _identifier(value):
    return type(value) is int and 0 < value <= 999_999_999


def _text(value, limit):
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def _facts(raw, labels):
    rows = raw.get("infobox")
    if not isinstance(rows, list):
        return
    for row in rows:
        if not isinstance(row, dict) or _text(row.get("key"), 40).casefold() not in labels:
            continue
        value = row.get("value")
        if isinstance(value, list):
            for entry in value:
                yield entry.get("v") if isinstance(entry, dict) else entry
        else:
            yield value


def _aliases(raw):
    names = {}
    for value in _facts(raw, ALIAS_LABELS):
        for alias in NAME_SEPARATOR.split(normalize("NFKC", _text(value, 300))):
            key = catalog.search_key(alias)
            if key and len(alias) <= 100:
                names.setdefault(key, alias.strip())
    return list(names.values())[:24]


def _avatar(images, identifier):
    if not isinstance(images, dict):
        return ""
    for size in ("medium", "large", "small", "grid"):
        value = images.get(size)
        if not isinstance(value, str):
            continue
        try:
            url = urlsplit(value)
        except ValueError:
            continue
        if (
            url.scheme not in {"http", "https"}
            or url.netloc.lower() != "lain.bgm.tv"
            or not AVATAR_PATH.fullmatch(url.path)
        ):
            continue
        # Bangumi's character image file names start with the same numeric ID.
        if not url.path.rsplit("/", 1)[-1].startswith(f"{identifier}_"):
            continue
        return "https://lain.bgm.tv" + url.path
    return ""


def _character(raw, summary_limit=420):
    if not isinstance(raw, dict) or not _identifier(raw.get("id")) or raw.get("nsfw"):
        return None
    identifier = raw["id"]
    original = _text(raw.get("name"), 100)
    if not original:
        return None
    name = _text(raw.get("name_cn"), 100)
    if not name:
        name = next((
            localized for label in NAME_LABELS for value in _facts(raw, {label})
            if (localized := _text(value, 100))
        ), original)
    return {
        "id": identifier, "name": name, "original": original,
        "aliases": _aliases(raw),
        "image": _avatar(raw.get("images"), identifier),
        "summary": _text(raw.get("summary"), summary_limit),
        "url": f"https://bgm.tv/character/{identifier}",
    }


def _month_day(month, day, year=2000):
    try:
        confirmed = date(year, month, day)
    except (TypeError, ValueError):
        return None
    return confirmed.month, confirmed.day


def _explicit_date(value, known_month, known_day):
    if not isinstance(value, str):
        return None
    text = normalize("NFKC", value).strip()
    match = EAST_ASIAN_DATE.fullmatch(text) or NUMERIC_DATE.fullmatch(text)
    if match:
        return _month_day(int(match["month"]), int(match["day"]), int(match["year"] or 2000))
    short = SHORT_DATE.fullmatch(text)
    if not short:
        return None
    first, second = map(int, short.groups())
    possibilities = {_month_day(first, second), _month_day(second, first)} - {None}
    matching = {pair for pair in possibilities
                if (known_month is None or known_month == pair[0])
                and (known_day is None or known_day == pair[1])}
    return matching.pop() if len(matching) == 1 else None


def _birthday(raw, url):
    month, day = raw.get("birth_mon"), raw.get("birth_day")
    for value, limit in ((month, 12), (day, 31)):
        if value is not None and (type(value) is not int or not 1 <= value <= limit):
            return None
    candidates = set()
    if month is not None and day is not None:
        structured = _month_day(month, day, raw.get("birth_year") or 2000)
        if not structured:
            return None
        candidates.add(structured)
    for value in _facts(raw, BIRTH_LABELS):
        confirmed = _explicit_date(value, month, day)
        if not confirmed:
            return None
        candidates.add(confirmed)
    if len(candidates) != 1:
        return None
    confirmed_month, confirmed_day = candidates.pop()
    if (month is not None and month != confirmed_month) or (day is not None and day != confirmed_day):
        return None
    return {"month": confirmed_month, "day": confirmed_day, "source": url, "sourceName": "Bangumi 角色资料"}


def _anime_subjects(rows):
    if not isinstance(rows, list):
        raise ValueError("作品关联格式异常。")
    subjects = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("type") != 2 or row.get("nsfw") or not _identifier(row.get("id")):
            continue
        original = _text(row.get("name"), 150)
        title = _text(row.get("name_cn"), 150) or original
        if not title:
            continue
        identifier = row["id"]
        subjects.setdefault(identifier, {
            "id": identifier, "title": title, "original": original,
            "url": f"https://bgm.tv/subject/{identifier}",
        })
        if len(subjects) == 20:
            break
    return list(subjects.values())


def _read_character(identifier, summary_limit):
    raw, fetched, stale = catalog.public_json(f"/v0/characters/{identifier}", ttl=DETAIL_TTL)
    entry = _character(raw, summary_limit=summary_limit)
    if not entry or entry["id"] != identifier:
        raise ValueError("角色资料未找到。")
    return raw, entry, fetched, stale


def search(value):
    keyword = _keyword(value)
    identifier = EXACT_LOOKUPS.get(keyword)
    if identifier:
        _, entry, fetched, stale = _read_character(identifier, 420)
        verified = [name for name, reference in EXACT_LOOKUPS.items() if reference == identifier]
        entry["aliases"] = list(dict.fromkeys(verified + entry["aliases"]))
        entry["matchRank"] = 0
        return {"items": [entry], "fetchedAt": fetched, "stale": stale, "source": SOURCE}
    raw, fetched, stale = catalog.public_json(SEARCH_PATH, {"keyword": keyword, "filter": {"nsfw": False}})
    if not isinstance(raw, dict) or not isinstance(raw.get("data"), list):
        raise ValueError("角色搜索格式异常。")
    term = catalog.search_key(keyword)
    mixed = MIXED_NAME.fullmatch(term)
    parts = tuple(part for part in mixed.groups() if part) if mixed else ()
    matches = {}
    for row in raw["data"][:SEARCH_LIMIT]:
        entry = _character(row)
        if not entry or entry["id"] in matches:
            continue
        keys = [catalog.search_key(entry[field]) for field in ("name", "original")]
        aliases = [catalog.search_key(alias) for alias in entry["aliases"]]
        names = keys + aliases
        display_match = any(term in name for name in keys)
        if term in keys:
            rank = 0
        elif display_match or term in aliases:
            rank = 1
        elif any(term in alias for alias in aliases):
            rank = 2
        elif parts and any(name.startswith(parts[0]) for name in names) and any(
            name.endswith(parts[1]) for name in names
        ):
            rank = 3
        else:
            continue
        stats = row.get("stat")
        collected = stats.get("collects") if isinstance(stats, dict) else None
        entry["matchRank"] = rank
        entry["collected"] = collected if type(collected) is int and collected >= 0 else 0
        matches[entry["id"]] = (entry, display_match)
    ranked = sorted(matches.values(), key=lambda match: (match[0]["matchRank"], -match[0]["collected"], not match[1]))
    return {"items": [entry for entry, _ in ranked[:8]], "fetchedAt": fetched, "stale": stale, "source": SOURCE}


def detail(value):
    if not re.fullmatch(r"[1-9][0-9]{0,8}", str(value)):
        raise InvalidInput("角色编号无效。")
    identifier = int(value)
    raw, entry, fetched, stale = _read_character(identifier, 900)
    rows, related_fetched, related_stale = catalog.public_json(f"/v0/characters/{identifier}/subjects", ttl=DETAIL_TTL)
    entry["birthday"] = _birthday(raw, entry["url"])
    entry["subjects"] = _anime_subjects(rows)
    return {"item": entry, "fetchedAt": min(fetched, related_fetched),
            "stale": stale or related_stale, "source": SOURCE}
