"""Summarize the published fields of an official announcement with WHU MaaS."""
from datetime import date
from functools import lru_cache
import json
import re
from unicodedata import normalize
from urllib.parse import urlsplit

from . import whu_maas, crawler, notice_extraction

RECORD_ID = re.compile(r"[a-f0-9]{14}")
ISO_DATE = re.compile(r"20\d{2}-\d{2}-\d{2}")
DATE_MENTION = re.compile(r"(?<!\d)(?:(20\d{2})\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)")
SHORT_RANGE_END = re.compile(r"\s*[日号]?\s*(?:至|到|[~～–—])\s*(\d{1,2})\s*[日号]")
PUBLICATION_TARGET = r"(?:公告(?:原文)?|通知|原文|新闻稿)"
PUBLICATION_VERB = r"(?:发布|刊载|刊登|发出)"
PUBLICATION_PREFIX = re.compile(
    rf"{PUBLICATION_TARGET}\s*(?:(?:的\s*)?{PUBLICATION_VERB}(?:日期|时间)\s*(?:是|为)?\s*[:：]?"
    rf"|(?:已|正式)?\s*{PUBLICATION_VERB}\s*(?:于|在|[:：]))\s*$"
)
PUBLICATION_SUBJECT = re.compile(rf"{PUBLICATION_TARGET}\s*(?:已\s*)?(?:于|在)\s*$")
PUBLICATION_FOLLOWS = re.compile(
    rf"^(?:[,，]\s*)?(?:(?:官方|主办方)\s*)?(?:已|正式)?\s*{PUBLICATION_VERB}\s*"
    rf"(?:(?:的|了)\s*)?(?:(?:这则|该|本)\s*)?{PUBLICATION_TARGET}"
)
PUBLICATION_TRAIL = re.compile(rf"^(?:正式\s*)?{PUBLICATION_VERB}(?:了)?(?=\s*(?:[,，。；;！!？?]|$))")
EVENT_DAY_REUSE = re.compile(
    r"(?:同一[天日]|同日|当日|当天)\s*(?:将|正式|即|也|可)*\s*"
    r"(?:开幕|开展|开放|开场|开始|举行|举办|开票|开售|上映|播出|入场|展出|启幕)"
)
UNVERIFIED_DETAIL = re.compile(r"\d{1,2}:\d{2}|(?:上午|下午|晚上|早上|凌晨)\s*\d{1,2}\s*[时点]|\d+(?:\.\d+)?\s*(?:日元|元)")
WORKS = {"naruto": "火影忍者", "kimetsu": "鬼灭之刃", "hei": "罗小黑战记", "linkclick": "时光代理人"}
CATEGORIES = {"活动", "生日", "影像", "作品资讯", "官方游戏资讯"}
TOPICS = {name for name, _ in notice_extraction.TERMS}
PUBLIC_SOURCES = {source["id"]: source["name"] for source in crawler.SOURCES}
PUBLIC_VENUES = {name: city for city, _, name, _ in notice_extraction.VENUES}
CHECKS = ("举办日期", "具体场馆", "票务与入场", "影像发布", "周边详情", "公告更新")
SYSTEM = (
    '你负责整理动漫作品的公开公告。用简洁自然的中文概括给出的事实，最多100字。'
    '资料没有提供的信息请留空或提示核对原公告。只引用给定场次的日期地点，并区分公告发布日期与举办日期。'
    '日期使用 YYYY-MM-DD 或 M月D日。不要猜测入场时间、营业时间、票价或预约方式。'
    '从“举办日期、具体场馆、票务与入场、影像发布、周边详情、公告更新”中选择一至三项供读者核对。'
    '只输出 JSON 对象 {"summary":"中文摘要","checks":["公告更新"]}。'
)


class AnnouncementUnavailable(LookupError):
    """The requested record does not have a current public source."""


def _day(value):
    if isinstance(value, str) and ISO_DATE.fullmatch(value):
        try:
            return date.fromisoformat(value).isoformat()
        except ValueError:
            pass
    return ""


def public_fields(item):
    """Build the outbound record from dates and fixed public vocabularies."""
    topics = list(dict.fromkeys(word for word in item.get("keywords") or ()
                               if isinstance(word, str) and word in TOPICS))[:6]
    events = []
    for row in item.get("eventCandidates") or ():
        if not isinstance(row, dict):
            continue
        venue, city = row.get("venue"), row.get("city")
        if row.get("status") != "ready" or venue not in PUBLIC_VENUES or PUBLIC_VENUES[venue] != city:
            continue
        start, end = _day(row.get("start")), _day(row.get("end"))
        if start and end >= start and len(events) < 3:
            event = {"city": city, "venue": venue, "start": start, "end": end}
            if event not in events:
                events.append(event)
    return {
        "work": WORKS.get(item.get("work"), "动漫资讯"),
        "category": item["category"] if item.get("category") in CATEGORIES else "作品资讯",
        "published": _day(item.get("published")),
        "topics": topics,
        "events": events,
    }


@lru_cache(maxsize=64)
def _answer(content):
    body = whu_maas.complete(SYSTEM, content)
    result = whu_maas.response_object(body)
    summary, checks = result["summary"], result["checks"]
    if not isinstance(summary, str):
        raise ValueError("Invalid announcement summary")
    summary = " ".join(summary.split())
    if not 8 <= len(summary) <= 180 or re.search(r"https?://|www\.|[<>{}@]|\d{6,}", summary, re.I):
        raise ValueError("Invalid announcement summary")
    if not isinstance(checks, list) or not 1 <= len(checks) <= 3 or any(check not in CHECKS for check in checks):
        raise ValueError("Invalid announcement checks")
    if not _supported_dates(summary, json.loads(content)):
        raise ValueError("Unverified information in announcement summary")
    return summary, tuple(dict.fromkeys(checks)), body.get("model", whu_maas.MODEL)


def _publication_context(text, mention):
    before = text[:mention.start()]
    after = re.sub(r"^\s*[日号]?\s*", "", text[mention.end():], count=1)
    next_date = DATE_MENTION.search(after)
    until_next_date = after[:next_date.start()] if next_date else after
    if EVENT_DAY_REUSE.search(until_next_date):
        return False
    if PUBLICATION_PREFIX.search(before) and (not after or after[0] in ",，。；;！!？?"):
        return True
    return bool(PUBLICATION_FOLLOWS.match(after) or
                PUBLICATION_SUBJECT.search(before) and PUBLICATION_TRAIL.match(after))


def _supported_dates(summary, fields):
    published = date.fromisoformat(fields["published"]) if fields["published"] else None
    dates = {date.fromisoformat(event[key]) for event in fields["events"] for key in ("start", "end")}
    text = normalize("NFKC", summary)
    if UNVERIFIED_DETAIL.search(text):
        return False
    for mention in DATE_MENTION.finditer(text):
        year, month, day = mention.groups()
        allowed_days = {item.day for item in dates if item.month == int(month) and
                        (not year or item.year == int(year))}
        short_end = SHORT_RANGE_END.match(text, mention.end())
        if short_end and int(short_end[1]) not in allowed_days:
            return False
        if int(day) not in allowed_days:
            matches_publication = (published and (published.month, published.day) == (int(month), int(day))
                                   and (not year or published.year == int(year)))
            if not matches_publication or short_end or not _publication_context(text, mention):
                return False
    return True


def _original_notes(fields):
    if fields["events"]:
        return (f"从公告中核对到 {len(fields['events'])} 场活动。日期和场馆见下方。",
                ("举办日期", "具体场馆", "票务与入场"))
    return ("暂未从公告中查到可确认的日期和场馆。详情可打开原文查看。", ("公告更新",))


def summarize(notice_id, *, use_ai=True):
    if not isinstance(notice_id, str) or not RECORD_ID.fullmatch(notice_id):
        raise ValueError("Invalid announcement id")
    item = next((item for item in crawler.snapshot()["items"] if item.get("id") == notice_id), None)
    if item is None:
        raise AnnouncementUnavailable()
    source_name = PUBLIC_SOURCES.get(item.get("sourceId"))
    original = item.get("url")
    if not source_name or not isinstance(original, str):
        raise AnnouncementUnavailable()
    try:
        url = urlsplit(original)
        if url.scheme not in {"https", "http"} or url.hostname not in crawler.PUBLIC_HOSTS or url.username is not None:
            raise AnnouncementUnavailable()
    except ValueError as error:
        raise AnnouncementUnavailable() from error
    fields = public_fields(item)
    if use_ai and whu_maas.available():
        try:
            answer = _answer.__wrapped__ if whu_maas.uses_visitor_credentials() else _answer
            summary, checks, model = answer(json.dumps(fields, ensure_ascii=False, separators=(",", ":")))
        except (OSError, ValueError, TypeError, LookupError):
            summary, checks = _original_notes(fields)
            model = ""
    else:
        summary, checks = _original_notes(fields)
        model = ""
    excerpt = item.get("excerpt")
    return {
        "summary": summary,
        "excerpt": excerpt.strip() if isinstance(excerpt, str) else "",
        "checks": checks,
        "published": fields["published"],
        "events": fields["events"],
        "source": {"name": source_name, "url": url.geturl()},
        "model": model,
        "kind": "ai" if model else "source",
    }
