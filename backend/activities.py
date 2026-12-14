"""Read the public Bilibili activity directory without login or session data.

The public city/list and 16-record listV2 pagination were checked on 2026-11-14
without Cookie or Authorization. Requested rounds advance city cursors in
memory under one request budget. Fixed work searches and details stay bounded.
The full type-2 public city directory is cached 24h. GD
coordinates remain labelled evidence; they are never treated as Baidu points.
"""
from __future__ import annotations

from concurrent.futures import Future
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from http.client import HTTPException
import json
import math
import re
from threading import Event, Lock, Thread, current_thread
from time import monotonic
from urllib.parse import urlencode, urlsplit
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from .activity_search import SEARCH_SCOPES, matches_work, parse_page as parse_search_page, positive_id, search_url
from .activity_cache import latest_timestamp, select_local_ranges, scope_key as _scope_key, timestamp
from .news_relevance import mentions, name_key, names, scope_for
from .news_search import validate_query
from .activity_discovery import (
    CITY_READY_SECONDS, MAX_REQUESTED_PAGES, MAX_ROUND_PAGES, MAX_SCOPE_PAGES,
    begin_scan, logical_cities, matches_city, normalize_cities, page_progress,
    public_directory, public_provinces, round_city_ids, _transliterate,
)


from .paths import ROOT

CACHE = ROOT / ".cache" / "activities.json"
SEED = ROOT / "data" / "activity-candidates.json"
INTERVAL = 2 * 60 * 60
CHINA_TZ = timezone(timedelta(hours=8))
BASE = "https://show.bilibili.com"
SOURCE_ID = "bilibili-show"
SOURCE_NAME = "哔哩哔哩会员购"
SOURCE_URL = BASE + "/platform/home.html"
PAGE_SIZE = 16
MAX_DETAILS = 6
CITY_CACHE_SECONDS = 24 * 60 * 60
DETAIL_CACHE_SECONDS = 24 * 60 * 60
DETAIL_RETRY_SECONDS = 15 * 60
DETAIL_RETRY_MAX_SECONDS = 6 * 60 * 60
DETAIL_FAILURE_FIELDS = ("detailRefreshFailed", "detailFailureCount", "detailNextRetryAt", "detailLastError")
# These city IDs and the public frontend version were observed in its city UI.
CITY_SCOPES = (("北京", 110100), ("上海", 310100), ("广州", 440100),
               ("成都", 510100), ("南昌", 360100))
PUBLIC_FRONTEND_VERSION = 134
MAX_BYTES = 2_000_000
PUBLIC_PATHS = {"/api/ticket/city/list", "/api/ticket/project/listV2", "/api/ticket/project/getV2", "/api/ticket/search/list"}
RELEVANT = re.compile(
    r"同人|漫展|动漫|动画|二次元|国漫|ACG|cosplay|cosACG|"
    r"animate\s*cafe|谷子咖啡|初音|Love\s*Live|BanG\s*Dream|魔法少女小圆", re.I
)
COS_EVENT = re.compile(r"(?<![A-Za-z])cos(?=$|[^A-Za-z])", re.I)
LOCK = Lock()
STOP = Event()
_started = False
_refresh_progress = None
_city_worker = None
_live_pending = {}
_live_cache = {}
_live_retry_at = 0.0
_live_next_read = 0.0
LIVE_TTL = 180
LIVE_STALE_TTL = 30 * 60
LIVE_READ_TIMEOUT = 6
LIVE_CACHE_SIZE = 24
MAX_ROUND_SECONDS = 110
BACKFILL_INTERVAL = 120
MAX_PUBLIC_REQUESTS_HOUR = 120
state = {
    "items": [], "sources": [], "updatedAt": None, "lastAttemptAt": None,
    "lastSuccessAt": None, "refreshing": False, "intervalHours": 2,
    "status": "idle", "lastError": None,
    "rangeSnapshots": {}, "cityDirectory": {}, "attemptedRangeKeys": [], "schemaVersion": 3,
    "cityQueue": [], "cityRefreshes": {}, "activeCityId": None, "discovery": {},
}


def _now():
    return datetime.now(timezone.utc)


def _text(value, limit=200):
    return re.sub(r"\s+", " ", value).strip()[:limit] if isinstance(value, str) else ""


def _date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        return None


def _china_date(timestamp):
    """Unix seconds are converted in UTC+8, never the machine's local zone."""
    if isinstance(timestamp, bool) or not isinstance(timestamp, (int, float)):
        return None
    try:
        return datetime.fromtimestamp(timestamp, CHINA_TZ).date().isoformat()
    except (ValueError, OverflowError, OSError):
        return None


def _coordinate(value):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return None
    if not isinstance(value, dict):
        return None
    coor, kind = _text(value.get("coor"), 100), _text(value.get("type"), 12)
    try:
        lng, lat = [float(v) for v in coor.split(",")]
        if not kind or not all(math.isfinite(v) for v in (lng, lat)) or not (-180 <= lng <= 180 and -90 <= lat <= 90):
            return None
    except (ValueError, TypeError):
        return None
    return {"type": kind, "coor": coor}


def _public_url(url, expected_search=None):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc != "show.bilibili.com" or parts.path not in PUBLIC_PATHS:
        return False
    if parts.path == "/api/ticket/search/list":
        return url == expected_search or url in {search_url(keyword, PUBLIC_FRONTEND_VERSION) for _, keyword in SEARCH_SCOPES}
    return True


class _PublicRedirect(HTTPRedirectHandler):
    def __init__(self, expected_search):
        self.expected_search = expected_search

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if self.expected_search or not _public_url(newurl):
            raise ValueError("活动来源跳转超出公开目录")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class SourceRefused(ValueError):
    """A public source rejection stops this batch; no alternate requests follow."""


def read_json(url, *, expected_search=None, timeout=12):
    """A fresh urllib opener has no cookie jar or authentication handler."""
    if not _public_url(url, expected_search):
        raise ValueError("活动来源不在公开目录白名单")
    request = Request(url, headers={
        "User-Agent": "AnimeRoam-CoursePreview/1.0", "Accept": "application/json",
    })
    try:
        with build_opener(_PublicRedirect(expected_search)).open(request, timeout=timeout) as response:
            if not _public_url(response.url, expected_search):
                raise ValueError("活动来源返回了意外地址")
            payload = response.read(MAX_BYTES + 1)
    except HTTPError as error:
        if error.code in {401, 403, 412, 418, 429} or error.code >= 500:
            raise SourceRefused("活动来源暂时拒绝公开请求，请稍后重试") from None
        raise
    if len(payload) > MAX_BYTES:
        raise ValueError("活动来源内容过大")
    result = json.loads(payload.decode("utf-8"))
    if not isinstance(result, dict):
        raise ValueError("活动来源格式无效")
    for key in ("errno", "code"):
        if key in result and result[key] != 0:
            raise SourceRefused("活动来源暂时拒绝公开请求，请稍后重试")
    if not isinstance(result.get("data"), dict):
        raise ValueError("活动来源缺少公开数据")
    return result["data"]


def list_url(page=1, area=-1):
    params = {"version": PUBLIC_FRONTEND_VERSION} if area != -1 else {}
    params.update({
        "page": page, "pagesize": PAGE_SIZE, "area": area, "filter": "",
        "platform": "web", "p_type": "全部类型",
    })
    return BASE + "/api/ticket/project/listV2?" + urlencode(params)


def city_url():
    return BASE + "/api/ticket/city/list?channel=4"


def detail_url(project_id):
    return BASE + "/api/ticket/project/getV2?" + urlencode({
        "id": project_id, "project_id": project_id, "requestSource": "pc-new",
    })


def _infer_work(title):
    return next((work for work, _ in SEARCH_SCOPES if matches_work(work, title)), "general")


@lru_cache(maxsize=1)
def _featured_ips():
    names = {"排球少年", "名侦探柯南", "咒术回战"}
    try:
        shelf = json.loads((ROOT / "data" / "featured-shelf.json").read_text(encoding="utf-8"))
        for item in shelf.get("items", []):
            if isinstance(item, dict):
                for key in ("title", "original"):
                    name = _text(item.get(key), 120)
                    if len(name) >= 2:
                        names.add(name)
    except (OSError, ValueError, TypeError):
        pass
    return tuple(names)


def _list_item(record, url, checked_at, *, work="general", matched_search=False):
    if not isinstance(record, dict):
        return None
    identifier = positive_id(record.get("id"))
    title, category = _text(record.get("project_name"), 180), _text(record.get("third_category_name"), 50)
    if not identifier or not title:
        return None
    cos_event = COS_EVENT.search(title) and re.search(r"摄影|同好|漫|次元|派对|嘉年华", title + " " + category)
    if work != "general" and not matches_work(work, title):
        return None
    inferred_from_title = False
    if work == "general":
        inferred = _infer_work(title)
        ip_context = re.search(r"主题餐厅|动漫|漫展|联名|同人|快闪|音乐会|音乐剧|展览|主题店|观影|见面会", title + " " + category)
        curated_ip = ip_context and (matched_search or any(name.casefold() in title.casefold() for name in _featured_ips()))
        if not (inferred != "general" or RELEVANT.search(title) or re.search(r"漫展|同人|动漫", category, re.I) or cos_event or curated_ip):
            return None
        work = inferred
        inferred_from_title = work != "general"
    start, end = _date(record.get("start_time")), _date(record.get("end_time"))
    if not start or not end or end < start:
        return None
    price = record.get("price_low")
    return {
        "id": f"bilibili-show-{identifier}", "projectId": identifier, "title": title,
        "url": BASE + f"/platform/detail.html?id={identifier}",
        "source": SOURCE_NAME, "sourceId": SOURCE_ID, "sourceUrl": SOURCE_URL,
        "listUrl": url, "isEvent": True, "work": work,
        **({"workInferred": True} if inferred_from_title else {}),
        "category": "联名主题店" if category == "主题餐厅" else "同人展" if "同人" in category or "同人" in title else "漫展" if "漫展" in category else "ACG活动",
        "sourceCategory": category, "eventStart": start, "eventEnd": end,
        "sourceStartTime": _text(record.get("sourceStartTime") or record.get("start_time"), 19),
        "sourceEndTime": _text(record.get("sourceEndTime") or record.get("end_time"), 19),
        "city": _text(record.get("city"), 50) or None,
        "cityId": positive_id(record.get("cityId")),
        "district": _text(record.get("district_name"), 50) or None,
        "venue": _text(record.get("venue_name"), 160) or None,
        "venueId": positive_id(record.get("venueId")),
        "address": None, "venueAddressText": None,
        "sourceCoordinate": _coordinate(record.get("coordinate")),
        "priceFrom": price / 100 if isinstance(price, (int, float)) and not isinstance(price, bool) and math.isfinite(price) and 0 <= price <= 100_000_000 else None,
        "currency": "CNY", "ticketStatus": _text(record.get("sale_flag"), 40) or None,
        "fetchedAt": checked_at, "detailVerified": False, "detailVerifiedAt": None,
        "dateState": "票务目录明确日期", "dateEvidenceUrl": url,
    }


def _read_tickets(lookup, aliases, now, directory):
    url = search_url(lookup, PUBLIC_FRONTEND_VERSION, on_demand=True)
    data = read_json(url, expected_search=url, timeout=LIVE_READ_TIMEOUT)
    rows, _, _ = parse_search_page(data, "general", now.astimezone(CHINA_TZ).date().isoformat(),
                                   matches=lambda title: any(mentions(title, alias) for alias in aliases),
                                   include_ended=True)
    stamp = now.isoformat()
    items = [item for row in rows if (item := _list_item(row, url, stamp, matched_search=True))
             and item.get("city") and item.get("venue") and not re.search(r"线上|線上|online", item["venue"], re.I)]
    _normalize_item_cities(items, directory)
    # Retain the event's public detail link. A keyword URL is only transport metadata.
    for item in items:
        item.update(listUrl=SOURCE_URL, dateEvidenceUrl=item["url"])
    return {"items": items, "checkedAt": stamp}


def _ticket_page(lookup, aliases):
    """Share one public page across equivalent requests, before applying local filters."""
    global _live_retry_at, _live_next_read
    key = lookup.casefold()
    with LOCK:
        at = monotonic()
        for old in [k for k, (saved, _) in _live_cache.items() if at - saved >= LIVE_STALE_TTL]:
            del _live_cache[old]
        cached = _live_cache.get(key)
        if cached and at - cached[0] < LIVE_TTL:
            return {**cached[1], "status": "cached"}
        fallback = {**cached[1], "stale": True} if cached else {"items": []}
        pending = _live_pending.get(key)
        if pending is None:
            now = _now()
            discovery = state.get("discovery") or {}
            retry = timestamp(discovery.get("providerRetryAt"))
            began, used, reset = _request_window(discovery, now)
            if at < _live_retry_at or (retry and retry > now) or used >= MAX_PUBLIC_REQUESTS_HOUR:
                return {**fallback, "status": "unavailable"}
            if _live_pending or state["refreshing"] or at < _live_next_read:
                return {**fallback, "status": "busy"}
            _live_next_read = at + 2
            state["discovery"] = {**discovery, "requestWindowStartedAt": began.isoformat(),
                                  "requestWindowResetsAt": reset.isoformat(), "requestsInWindow": used + 1}
            directory = state.get("cityDirectory") or {}
            _live_pending[key] = job = Future()
    if pending is not None:
        try:
            return pending.result(timeout=LIVE_READ_TIMEOUT)
        except TimeoutError:
            return {**fallback, "status": "busy"}

    result = {**fallback, "status": "unavailable"}
    try:
        page = _read_tickets(lookup, aliases, now, directory)
        with LOCK:
            _live_cache.pop(key, None)
            _live_cache[key] = (monotonic(), page)
            if len(_live_cache) > LIVE_CACHE_SIZE:
                _live_cache.pop(next(iter(_live_cache)))
        result = {**page, "status": "ok"}
    except (OSError, HTTPException, ValueError, TypeError):
        with LOCK:
            _live_retry_at = monotonic() + 60
    finally:
        job.set_result(result)
        with LOCK:
            del _live_pending[key]
    return result


def search_live(query):
    """Read matching current and past ticket listings on demand."""
    scope = scope_for(validate_query(query))
    keyword = next((word for work, word in SEARCH_SCOPES if work == scope.entry.get("work")), None)
    lookup = keyword or scope.entry.get("title") or scope.query.strip("《》")
    page = _ticket_page(lookup, names(scope.entry) or (lookup,))
    items = page["items"]
    if scope.identifier is not None and scope.terms:
        fields = ("title", "city", "district", "venue", "sourceCategory")
        # All items here have a public offline venue, even if the title omits it.
        items = [item for item in items if scope.contains_terms(
            "线下活动 " + " ".join(item.get(field) or "" for field in fields))]
    return {**page, "items": deepcopy(items)}


def _enrich(item, detail, checked_at):
    if not isinstance(detail, dict) or positive_id(detail.get("id")) != item["projectId"]:
        raise ValueError("活动详情与目录ID不符")
    url = detail_url(item["projectId"])
    start, end = _china_date(detail.get("start_time")), _china_date(detail.get("end_time"))
    if not start or not end or end < start:
        raise ValueError("活动详情缺少可核对的日期")
    item.update(eventStart=start, eventEnd=end, dateState="票务详情明确日期", dateEvidenceUrl=url)
    venue = detail.get("venue_info")
    if isinstance(venue, dict):
        item["venue"] = _text(venue.get("name"), 160) or item["venue"]
        address = _text(venue.get("address_detail"), 240)
        item["address"] = address if address and address != item["venue"] else None
        item["sourceCoordinate"] = _coordinate(venue.get("coordinate")) or item["sourceCoordinate"]
        item["addressEvidenceUrl"] = url
    modules = detail.get("performance_desc", {})
    fields = modules.get("list", []) if isinstance(modules, dict) else []
    for module in fields if isinstance(fields, list) else []:
        if isinstance(module, dict) and module.get("module") == "base_info" and isinstance(module.get("details"), list):
            for field in module["details"]:
                if isinstance(field, dict) and field.get("title") == "场馆地址":
                    item["venueAddressText"] = _text(field.get("content"), 300) or None
    item.update(detailVerified=True, detailVerifiedAt=checked_at, detailEvidenceUrl=url, detailStale=False)
    for field in DETAIL_FAILURE_FIELDS:
        item.pop(field, None)
    return item


def _recent(timestamp, now, seconds):
    try:
        previous = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        return previous.tzinfo is not None and 0 <= (now - previous).total_seconds() < seconds
    except (AttributeError, TypeError, ValueError):
        return False


def _city_directory(reader, previous, now, checked_at):
    cached = deepcopy(previous.get("cityDirectory") or {})
    reads = 0
    interval = CITY_CACHE_SECONDS
    migrate = previous.get("directoryMigrationRequested") is True
    if migrate or not _recent(cached.get("lastAttemptAt") or cached.get("updatedAt"), now, interval):
        reads = 1
        try:
            data = reader(city_url())
            cities = public_directory(data)
            provinces = public_provinces(data, cities)
            cached = {"url": city_url(), "cities": cities, "updatedAt": checked_at,
                      "lastAttemptAt": checked_at, "ok": True, "cacheHours": 24,
                      "directoryVersion": 2, "complete": bool(data.get("more")), "provinces": provinces,
                      "pinyinSource": "local-transliteration" if _transliterate else "source-initial-only"}
        except SourceRefused:
            raise
        except Exception:
            cached.update(url=city_url(), lastAttemptAt=checked_at, ok=False, cacheHours=24, directoryVersion=2,
                          message="城市目录暂不可用，沿用已核公开城市范围")
    cached["cities"] = normalize_cities(cached.get("cities"), legacy=True)
    known = {row["sourceName"]: row for row in logical_cities(cached["cities"])}
    scopes = [("全国", -1)]
    for name, identifier in CITY_SCOPES:
        city = known.get(name)
        scopes.append((city["name"], city["id"]) if city else (name, identifier))
    return cached, scopes, reads


def _reuse_detail(item, old, now):
    if not old:
        return
    # 同一票务项目可能改城或换场馆。旧详情的地址和失败冷却都不能沿用。
    old_city, new_city = positive_id(old.get("cityId")), positive_id(item.get("cityId"))
    if old_city and new_city:
        if old_city != new_city:
            return
    elif old.get("city") and item.get("city") and old["city"].removesuffix("市") != item["city"].removesuffix("市"):
        return
    old_venue, new_venue = positive_id(old.get("venueId")), positive_id(item.get("venueId"))
    if old_venue and new_venue and old_venue != new_venue:
        return
    old_attempt = timestamp(old.get("detailAttemptedAt"), now=now)
    current_attempt = timestamp(item.get("detailAttemptedAt"), now=now)
    old_success = timestamp(old.get("detailVerifiedAt"), now=now) if old.get("detailVerified") else None
    current_success = timestamp(item.get("detailVerifiedAt"), now=now) if item.get("detailVerified") else None
    if old_attempt and not (current_success and current_success > old_attempt) and (current_attempt is None or old_attempt > current_attempt or
                        (old_attempt == current_attempt and
                         ((old_success and old_success >= old_attempt) or
                          (old.get("detailRefreshFailed") and not (current_success and current_success >= current_attempt))))):
        item["detailAttemptedAt"] = old["detailAttemptedAt"]
        for field in DETAIL_FAILURE_FIELDS:
            if field in old:
                item[field] = old[field]
            else:
                item.pop(field, None)
    if not old.get("detailVerified") or old.get("detailEvidenceUrl") != detail_url(item["projectId"]):
        return
    if current_success and old_success and current_success > old_success and item.get("detailVerified"):
        return
    listed_at = timestamp(item.get("fetchedAt"), now=now)
    detail_is_newer = bool(old_success and listed_at and old_success >= listed_at)
    old_name, listed_name = name_key(old.get("venue")), name_key(item.get("venue"))
    if old_venue is not None and new_venue is not None:
        if old_name and listed_name and old_name != listed_name and not detail_is_newer:
            return
    elif not old.get("venue") or not item.get("venue") or old["venue"] != item["venue"]:
        return
    stale = _stale_detail(old, now)
    keep_listed_location = stale and not detail_is_newer and _coordinate(item.get("sourceCoordinate"))
    latest_attempt = timestamp(item.get("detailAttemptedAt"), now=now)
    if old_success and (latest_attempt is None or old_success >= latest_attempt):
        for field in DETAIL_FAILURE_FIELDS:
            item.pop(field, None)
    # 保留历史日期核对记录，过期地址不能与新目录的坐标拼在一起。
    fields = ("detailVerifiedAt", "detailEvidenceUrl")
    if not keep_listed_location:
        fields += ("address", "venueAddressText", "addressEvidenceUrl")
        item["sourceCoordinate"] = _coordinate(old.get("sourceCoordinate")) or item.get("sourceCoordinate")
    for key in fields:
        if old.get(key) is not None:
            item[key] = old[key]
    if detail_is_newer and old.get("venue"):
        item["venue"] = old["venue"]
    else:
        item["venue"] = item.get("venue") or old.get("venue")
    same_dates = (old.get("eventStart"), old.get("eventEnd")) == (item["eventStart"], item["eventEnd"])
    # A detail just checked after this list is the fresher date evidence. A
    # later list change still invalidates an older detail until it is rechecked.
    if not same_dates and detail_is_newer:
        start, end = _date(old.get("eventStart")), _date(old.get("eventEnd"))
        if start and end and end >= start:
            item.update(eventStart=start, eventEnd=end)
            same_dates = True
    item["detailVerified"] = same_dates
    item["detailStale"] = stale or not same_dates
    if same_dates and old.get("dateState") == "票务详情明确日期":
        item.update(dateState=old["dateState"], dateEvidenceUrl=old.get("dateEvidenceUrl") or detail_url(item["projectId"]))


def _has_detail_evidence(item, now):
    identifier = positive_id(item.get("projectId"))
    return bool(identifier and item.get("detailVerified") is True and
                item.get("detailEvidenceUrl") == detail_url(identifier) and
                timestamp(item.get("detailVerifiedAt"), now=now))


def _stale_detail(item, now):
    return bool(item.get("detailStale")) or not _recent(item.get("detailVerifiedAt"), now, DETAIL_CACHE_SECONDS)


def _needs_detail(item, now, today):
    end = _date(item.get("eventEnd"))
    return bool(end and end >= today and
                (not _has_detail_evidence(item, now) or _stale_detail(item, now)))


def _next_detail_time(items, now, today):
    ready = [max(now, timestamp(item.get("detailNextRetryAt")) or now)
             for item in items if _needs_detail(item, now, today)]
    return min(ready) if ready else None


def _detail_failed(item, checked_at, now):
    count = item.get("detailFailureCount", 0)
    count = count if isinstance(count, int) and not isinstance(count, bool) and count >= 0 else 0
    count = min(count + 1, 6)
    item.update(detailAttemptedAt=checked_at, detailRefreshFailed=True, detailFailureCount=count,
                detailNextRetryAt=(now + timedelta(seconds=min(DETAIL_RETRY_MAX_SECONDS, DETAIL_RETRY_SECONDS * 2 ** (count - 1)))).isoformat(),
                detailLastError="详情暂未读取，保留已有资料")


def _detail_candidates(items, now, today):
    near = (date.fromisoformat(today) + timedelta(days=14)).isoformat()
    minimum = datetime.min.replace(tzinfo=timezone.utc)
    pending = sorted(
        (item for item in items if _needs_detail(item, now, today) and
         not ((retry := timestamp(item.get("detailNextRetryAt"))) and retry > now)),
        key=lambda item: (item["eventStart"] > near,
                          timestamp(item.get("detailAttemptedAt"), now=now) or timestamp(item.get("detailVerifiedAt"), now=now) or minimum,
                          item["eventStart"], item["projectId"]),
    )
    selected, cities = [], set()
    for item in pending:
        city = item.get("cityId") or item.get("city")
        if city not in cities:
            selected.append(item)
            cities.add(city)
        if len(selected) == MAX_DETAILS:
            return selected
    selected_ids = {item["projectId"] for item in selected}
    return (selected + [item for item in pending if item["projectId"] not in selected_ids])[:MAX_DETAILS]


def _verification_summary(value, items, now):
    today = now.astimezone(CHINA_TZ).date().isoformat()
    verified = [item for item in items if _has_detail_evidence(item, now)]
    pending = [item for item in items if _needs_detail(item, now, today)]
    waiting = sum(bool((retry := timestamp(item.get("detailNextRetryAt"))) and retry > now) for item in pending)
    next_at = _next_detail_time(pending, now, today)
    discovery = value.get("discovery") or {}
    blocked = None
    if next_at is not None:
        last = timestamp(value.get("lastAttemptAt"), now=now)
        if last:
            next_at = max(next_at, last + timedelta(seconds=BACKFILL_INTERVAL))
        provider_retry = timestamp(discovery.get("providerRetryAt"))
        if provider_retry and provider_retry > now:
            next_at, blocked = max(next_at, provider_retry), "provider"
        _, used, reset = _request_window(discovery, now)
        if used >= MAX_PUBLIC_REQUESTS_HOUR:
            next_at, blocked = max(next_at, reset), "budget"
    return {"total": len(items), "verified": len(verified), "pending": len(items) - len(verified),
            "latestListAt": latest_timestamp((scope.get("updatedAt") for scope in value.get("rangeSnapshots", {}).values()), now=now),
            "stale": sum(_stale_detail(item, now) for item in verified),
            "due": len(pending) - waiting, "retryWaiting": waiting, "blocked": blocked,
            "lastProgressAt": latest_timestamp([discovery.get("detailLastProgressAt"), *[item.get("detailVerifiedAt") for item in verified]], now=now),
            "nextRetryAt": next_at.isoformat() if next_at else None}


def _stored_items(rows):
    """Normalize legacy IDs once; malformed cached rows cannot break merging."""
    result = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        identifier = positive_id(row.get("projectId"))
        if not identifier and isinstance(row.get("id"), str) and row["id"].startswith("bilibili-show-"):
            identifier = positive_id(row["id"].removeprefix("bilibili-show-"))
        start, end, title = _date(row.get("eventStart")), _date(row.get("eventEnd")), _text(row.get("title"), 180)
        if not identifier or not start or not end or end < start or not title:
            continue
        item = deepcopy(row)
        work = row.get("work")
        item.update(projectId=identifier, id=f"bilibili-show-{identifier}", title=title,
                    eventStart=start, eventEnd=end, city=_text(row.get("city"), 50) or None,
                    cityId=positive_id(row.get("cityId")), venueId=positive_id(row.get("venueId")),
                    venue=_text(row.get("venue"), 160) or None,
                    work=work if isinstance(work, str) and work in {work for work, _ in SEARCH_SCOPES} else "general",
                    sourceCoordinate=_coordinate(row.get("sourceCoordinate")),
                    detailVerified=row.get("detailVerified") is True and row.get("detailEvidenceUrl") == detail_url(identifier)
                    and timestamp(row.get("detailVerifiedAt")) is not None)
        result.append(item)
    return result


def _scope_plans(scopes=None):
    scopes = scopes if scopes is not None else [("全国", -1), *CITY_SCOPES]
    plans = [{"kind": "city", "name": name, "area": area, "url": list_url(1, area)}
             for name, area in scopes]
    plans.extend({"kind": "search", "name": keyword + "（作品搜索）", "keyword": keyword,
                  "work": work, "url": search_url(keyword, PUBLIC_FRONTEND_VERSION)}
                 for work, keyword in SEARCH_SCOPES)
    return plans


def _all_scope_plans(values, scopes=None):
    """Old or on-demand city ranges survive a newer narrower seed on restart."""
    plans = {_scope_key(plan): plan for plan in _scope_plans(scopes)}
    for value in values:
        if not isinstance(value, dict):
            continue
        raw = value.get("rangeSnapshots")
        for scope in raw.values() if isinstance(raw, dict) else []:
            if not isinstance(scope, dict) or scope.get("kind") == "search":
                continue
            area = positive_id(scope.get("area"))
            name = _text(scope.get("name"), 80)
            if area and name:
                plans.setdefault(str(area), {"kind": "city", "name": name, "area": area, "url": list_url(1, area)})
        directory = value.get("cityDirectory")
        known = {city["id"]: city for city in normalize_cities(directory.get("cities"), legacy=True)} if isinstance(directory, dict) else {}
        for row in _stored_items(value.get("items")):
            for area in row.get("sourceRanges", []) if isinstance(row.get("sourceRanges"), list) else []:
                if isinstance(area, int) and not isinstance(area, bool) and area in known:
                    plans.setdefault(str(area), {"kind": "city", "name": known[area]["name"], "area": area, "url": list_url(1, area)})
    return list(plans.values())


def _scope_items(scope, today):
    items = scope["items"]
    if scope.get("kind") != "search":
        return [item for item in items if item["eventEnd"] >= today]
    # A failed search keeps its successful snapshot, but expired cached events
    # must not be projected back onto the current map or work topic.
    return [item for item in items if item["eventEnd"] >= today and
            matches_work(scope["work"], item.get("title"))]


def _project_ranges(snapshots, *, now, evidence=()):
    """Build one public item per ID while preserving the scope's own list fields."""
    today = now.astimezone(CHINA_TZ).date().isoformat()
    by_id, memberships, search_memberships = {}, {}, {}
    minimum = datetime.min.replace(tzinfo=timezone.utc)
    ordered = sorted(snapshots.values(), key=lambda scope: timestamp(scope.get("updatedAt"), now=now) or minimum, reverse=True)
    details = {}
    for item in [*_stored_items(list(evidence)), *(item for scope in ordered for item in scope["items"])]:
        details.setdefault(item["projectId"], []).append(item)
    for scope in ordered:
        for item in _scope_items(scope, today):
            identifier = item["projectId"]
            by_id.setdefault(identifier, deepcopy(item))
            if scope.get("kind") == "search":
                search_memberships.setdefault(identifier, []).append(scope)
            else:
                memberships.setdefault(identifier, set()).add(scope["area"])
    for identifier, item in by_id.items():
        item["sourceRanges"] = sorted(memberships.get(identifier, set()))
        searches = [scope for scope in search_memberships.get(identifier, [])
                    if item["eventEnd"] >= today and matches_work(scope["work"], item["title"])]
        if searches:
            item["work"] = searches[0]["work"]
            item["sourceSearches"] = sorted({scope["keyword"] for scope in searches})
            for candidate in searches[0]["items"]:
                if candidate["projectId"] == identifier and (candidate["eventStart"], candidate["eventEnd"]) == (item["eventStart"], item["eventEnd"]):
                    for field in ("sourceStartTime", "sourceEndTime"):
                        if candidate.get(field) is not None:
                            item.setdefault(field, candidate[field])
                    break
        else:
            item["work"] = _infer_work(item.get("title"))
            item.pop("sourceSearches", None)
        # Old snapshots can hold newer detail checks than their selected list.
        # Reuse each candidate under the same venue/date rules as a live refresh.
        candidates = sorted(details.get(identifier, []), key=lambda row: timestamp(row.get("detailVerifiedAt"), now=now) or minimum)
        for candidate in candidates:
            _reuse_detail(item, candidate, now)
        attempted_at = latest_timestamp((candidate.get("detailAttemptedAt") for candidate in candidates), now=now)
        if attempted_at:
            item["detailAttemptedAt"] = attempted_at
    return by_id


def _projected_count(scope, by_id):
    if scope["kind"] == "search":
        return sum(scope["keyword"] in item.get("sourceSearches", []) for item in by_id.values())
    return sum(scope["area"] in item.get("sourceRanges", []) for item in by_id.values())


def _normalize_item_cities(items, directory):
    if not directory.get("complete"):
        return
    aliases = {identifier: city for city in logical_cities(directory.get("cities", []))
               for identifier in [city["id"], *city["aliasIds"]]}
    for item in items:
        city = aliases.get(item.get("cityId"))
        if city and item.get("city") != city["name"]:
            if item.get("city"):
                item.setdefault("sourceCityName", item["city"])
            item["city"] = city["name"]


def _city_scope(value, city):
    ranges = value.get("rangeSnapshots") or {}
    found = [ranges.get(str(identifier), {}) for identifier in [city["id"], *city["aliasIds"]]]
    return max(found, key=lambda scope: timestamp(scope.get("lastAttemptAt")) or timestamp(scope.get("updatedAt")) or datetime.min.replace(tzinfo=timezone.utc), default={})


def _sync_city_refreshes(value, *, now=None):
    now = now or _now()
    today = now.astimezone(CHINA_TZ).date().isoformat()
    cities = logical_cities((value.get("cityDirectory") or {}).get("cities", []))
    previous = value.get("cityRefreshes") or {}
    previous = previous if isinstance(previous, dict) else {}
    queued = set(value.get("cityQueue", []))
    active = value.get("activeCityId")
    statuses = {}
    for city in cities:
        ids = {city["id"], *city["aliasIds"]}
        rows = [item for item in value.get("items", []) if item.get("eventEnd", "") >= today and
                (item.get("cityId") in ids or item.get("city") in city["aliases"])]
        scope = _city_scope(value, city)
        prior = previous.get(str(city["id"]), {})
        if not isinstance(prior, dict):
            prior = {}
        if not (rows or scope.get("updatedAt") or scope.get("lastAttemptAt") or prior or city["id"] in queued or city["id"] == active):
            continue
        status = "refreshing" if city["id"] == active else "queued" if city["id"] in queued else prior.get("status", "ready")
        if status not in {"ready", "error", "queued", "refreshing"}:
            status = "ready"
        if status in {"queued", "refreshing"} and city["id"] not in queued and city["id"] != active:
            status = "ready"
        statuses[str(city["id"])] = {"id": city["id"], "name": city["name"], "status": status,
                                     "refreshing": status in {"queued", "refreshing"},
                                     "updatedAt": scope.get("updatedAt") or prior.get("updatedAt") or latest_timestamp((row.get("fetchedAt") for row in rows), now=now),
                                     "count": len({row["projectId"] for row in rows}),
                                     "lastError": prior.get("lastError") if status == "error" else None}
        for field in ("requestedAt", "retryAfter", "retryAt"):
            if field in prior:
                statuses[str(city["id"])][field] = prior[field]
    value["cityRefreshes"] = statuses


def _national_page_due(value, now):
    scope = (value.get("rangeSnapshots") or {}).get("-1", {})
    retry = timestamp(scope.get("nextRetryAt"))
    return (not (retry and retry > now)
            and not _recent(scope.get("lastAttemptAt") or scope.get("updatedAt"), now, INTERVAL))


def city_directory(query=""):
    """Open the map from memory. Only the initial directory lookup may refresh the overview."""
    now = _now()
    if not query:
        start_refresh(overview=True)
    with LOCK:
        warming = state.get("refreshing", False)
        value = deepcopy(state)
    directory = value.get("cityDirectory") or {}
    _sync_city_refreshes(value, now=now)
    cities = []
    for city in logical_cities(directory.get("cities", [])):
        status = value["cityRefreshes"].get(str(city["id"]), {})
        scope = _city_scope(value, city)
        row = {key: city[key] for key in ("id", "name", "sourceName", "firstLetter", "pinyin", "short", "aliases", "aliasIds", "provinceId", "provinceName")}
        row.update(eventCount=status.get("count", 0), covered=bool(scope.get("updatedAt")),
                   queued=status.get("status") == "queued", refreshing=status.get("refreshing", False))
        cities.append(row)
    matched = [city for city in cities if matches_city(city, query)]
    complete = bool(directory.get("directoryVersion") == 2 and directory.get("complete"))
    province_ids = {city.get("provinceId") for city in cities}
    return {"cities": matched, "provinces": [province for province in directory.get("provinces", []) if province.get("id") in province_ids],
            "total": len(cities), "matched": len(matched),
            "rawCityIdCount": len(directory.get("cities", [])), "updatedAt": directory.get("updatedAt"),
            "directoryReady": complete, "complete": complete, "refreshing": bool(warming),
            "pinyinAvailable": bool(_transliterate), "pinyinSource": "local-transliteration" if _transliterate else "source-initial-only",
            "source": {"id": SOURCE_ID, "name": SOURCE_NAME, "url": city_url()},
            "coverageLowerBound": True, "message": directory.get("message")}


def request_city(city_id):
    """Queue a verified logical city; never fetch or geolocate the HTTP caller."""
    if not isinstance(city_id, int) or isinstance(city_id, bool) or city_id <= 0:
        raise ValueError("请选择公开城市目录中的有效城市")
    now = _now()
    with LOCK:
        cities = logical_cities((state.get("cityDirectory") or {}).get("cities", []))
        city = next((city for city in cities if city_id in [city["id"], *city["aliasIds"]]), None)
        if city is None:
            raise ValueError("请选择公开城市目录中的有效城市")
        identifier = city["id"]
        queue = state.setdefault("cityQueue", [])
        _sync_city_refreshes(state, now=now)
        scope = _city_scope(state, city)
        provider_retry = timestamp((state.get("discovery") or {}).get("providerRetryAt"))
        _, used, reset = _request_window(state.get("discovery") or {}, now)
        retry = max((stamp for stamp in (provider_retry, timestamp(scope.get("nextRetryAt")), reset if used >= MAX_PUBLIC_REQUESTS_HOUR else None) if stamp), default=None)
        if state.get("activeCityId") == identifier:
            status, message = "refreshing", "正在补充所选城市的公开活动"
        elif identifier in queue:
            status, message = "queued", "该城市已在补充队列中"
        elif retry and retry > now:
            status, message = "error", "公开来源暂时不可用，保留已收录活动，稍后重试"
        elif _recent(scope.get("updatedAt"), now, CITY_READY_SECONDS) and not scope.get("lastError"):
            status, message = "ready", "已显示该城市近期读取的公开活动"
        else:
            queue.append(identifier)
            status, message = "queued", "已加入城市活动补充队列"
        previous = state.setdefault("cityRefreshes", {}).get(str(identifier), {})
        job = {**previous, "id": identifier, "name": city["name"], "status": status,
               "refreshing": status in {"queued", "refreshing"}, "lastError": message if status == "error" else None}
        if status == "queued":
            job["requestedAt"] = now.isoformat()
        if status == "error" and retry:
            job.update(retryAt=retry.isoformat(), retryAfter=max(1, math.ceil((retry - now).total_seconds())))
        state["cityRefreshes"][str(identifier)] = job
        _sync_city_refreshes(state, now=now)
        result = {"city": {key: city[key] for key in ("id", "name", "sourceName", "aliasIds", "provinceId", "provinceName")},
                  **state["cityRefreshes"][str(identifier)], "queued": status == "queued", "message": message}
    if status in {"queued", "refreshing"}:
        _kick_city_worker()
    return result


def merge_local_snapshots(values, *, now=None):
    """Migrate local cache/seed data per range, without fetching or persisting."""
    now = now or _now()
    values = [value for value in values if isinstance(value, dict)]
    plans = _all_scope_plans(values)
    ranges, directory, evidence, attempted_at = select_local_ranges(values, plans, normalize_items=_stored_items, now=now)
    by_id = _project_ranges(ranges, now=now, evidence=evidence)
    _normalize_item_cities(by_id.values(), directory)
    items = sorted(by_id.values(), key=lambda item: (item["eventStart"], item["city"] or "", item["title"]))
    today = now.astimezone(CHINA_TZ).date().isoformat()
    health = []
    for plan in plans:
        scope = ranges[_scope_key(plan)]
        active = _scope_items(scope, today)
        health.append({**plan, "ok": False, "status": "cached" if scope["updatedAt"] or scope["items"] else "unavailable",
                       "count": _projected_count(scope, by_id), "updatedAt": scope["updatedAt"],
                       "checkedAt": scope["lastAttemptAt"], "directoryRecords": scope["directoryRecords"],
                       "coverageLowerBound": True, "isLastBrush": scope["isLastBrush"],
                       **{field: scope[field] for field in ("matchedRecords", "expiredRecords", "mismatchedRecords", "invalidRecords", "unavailableRecords", "duplicateRecords") if plan["kind"] == "search"},
                       **({"expiredCachedRecords": len(scope["items"]) - len(active)} if plan["kind"] == "search" else {})})
    updated_at = latest_timestamp([*[scope["updatedAt"] for scope in ranges.values()],
                                   *[item.get("detailVerifiedAt") for item in items if _has_detail_evidence(item, now)]], now=now)
    identifiers = [identifier for scope in ranges.values() for identifier in scope["projectIds"]]
    source = {"id": SOURCE_ID, "name": SOURCE_NAME, "url": SOURCE_URL, "ok": False,
              "count": len(items), "updatedAt": updated_at, "pages": [], "ranges": health,
              "directoryRecords": sum(scope["directoryRecords"] for scope in ranges.values()),
              "distinctDirectoryRecords": len(set(identifiers)),
              "duplicateDirectoryRecords": len(identifiers) - len(set(identifiers)),
              "paginationRepeated": False, "detailReads": 0, "detailVerified": 0, "detailFailures": 0,
              "detailCacheReused": sum(bool(item.get("detailVerified")) for item in items),
              "freshCount": 0, "cachedCount": len(items),
              "notEndedCount": sum(item["eventEnd"] >= today for item in items),
              "rangeCount": len(plans), "cityRangeCount": len(plans) - len(SEARCH_SCOPES),
              "searchRangeCount": len(SEARCH_SCOPES), "successfulRanges": 0,
              "searchRecords": sum(scope["directoryRecords"] for scope in ranges.values() if scope["kind"] == "search"),
              "searchExpiredRecords": sum(scope["expiredRecords"] for scope in ranges.values() if scope["kind"] == "search"),
              "searchMatchedRecords": sum(scope["matchedRecords"] for scope in ranges.values() if scope["kind"] == "search"),
              "coverageLowerBound": True, "cityDirectoryReads": 0,
              "message": "已载入公开活动范围本地缓存；各范围保留原核验时间，覆盖为已读取样本下界"}
    latest = max(values, key=lambda value: timestamp(value.get("lastAttemptAt"), now=now) or timestamp(value.get("updatedAt"), now=now) or datetime.min.replace(tzinfo=timezone.utc), default={})
    cities = logical_cities(directory.get("cities", []))
    aliases = {identifier: city for city in cities for identifier in [city["id"], *city["aliasIds"]]}
    queued = []
    for value in values:
        raw_queue = value.get("cityQueue", [])
        if not isinstance(raw_queue, list):
            raw_queue = []
        active = positive_id(value.get("activeCityId"))
        for raw in [*raw_queue, *([active] if active else [])]:
            city = aliases.get(positive_id(raw))
            if city and city["id"] not in queued:
                queued.append(city["id"])
    refreshes = deepcopy(latest.get("cityRefreshes")) if isinstance(latest.get("cityRefreshes"), dict) else {}
    result = {"items": items, "sources": [source], "rangeSnapshots": ranges, "cityDirectory": directory,
            "updatedAt": updated_at, "lastSuccessAt": updated_at, "lastAttemptAt": attempted_at,
            "attemptedRangeKeys": [], "schemaVersion": 3, "refreshing": False, "intervalHours": 2,
            "status": "cached" if items or updated_at else "idle", "lastError": None,
            "cityQueue": queued, "cityRefreshes": refreshes, "activeCityId": None,
            "discovery": deepcopy(latest.get("discovery")) if isinstance(latest.get("discovery"), dict) else {}}
    _sync_city_refreshes(result, now=now)
    return result


def _request_window(discovery, now):
    began = timestamp(discovery.get("requestWindowStartedAt"), now=now)
    used = discovery.get("requestsInWindow", 0)
    used = used if isinstance(used, int) and not isinstance(used, bool) and used >= 0 else 0
    if began is None or (now - began).total_seconds() >= 3600:
        began, used = now, 0
    return began, used, began + timedelta(hours=1)


def _retry_scope(scope, checked_at, now, message="公开活动范围暂不可用，保留上次成功记录"):
    failures = scope.get("failureCount", 0)
    failures = failures if isinstance(failures, int) and not isinstance(failures, bool) else 0
    failures = min(5, failures + 1)
    scope.update(lastAttemptAt=checked_at, failureCount=failures, lastError=message,
                 nextRetryAt=(now + timedelta(seconds=min(24 * 3600, INTERVAL * 2 ** (failures - 1)))).isoformat())


def fetch_public(reader=None, *, now=None, previous=None, city_ids=None, on_progress=None, overview=False):
    """A bounded increment; recommendation totals are never claimed as inventory.

    A regular round reads up to twelve city pages, one page per fixed search and six
    details. A requested-city batch reads up to four pages and two details.
    The map overview only checks the directory and one national page when due.
    Successful pages add verified records; failed/unvisited scopes keep theirs.
    """
    reader, now = reader or read_json, now or _now()
    report = on_progress or (lambda fraction: None)
    if previous is None:
        with LOCK:
            previous = deepcopy(state)
    checked_at = now.astimezone(timezone.utc).isoformat()
    today = now.astimezone(CHINA_TZ).date().isoformat()
    began, deadline = monotonic(), MAX_ROUND_SECONDS
    discovery = deepcopy(previous.get("discovery") or {})
    window, requests_used, window_reset = _request_window(discovery, now)
    transport = reader
    def bounded_read(url):
        nonlocal requests_used
        if requests_used >= MAX_PUBLIC_REQUESTS_HOUR:
            raise ValueError("本小时公开请求预算已用完")
        if monotonic() - began >= deadline:
            raise TimeoutError("本批公开读取时间预算已用完")
        requests_used += 1
        return transport(url)
    reader = bounded_read
    retry = timestamp(discovery.get("providerRetryAt"))
    refused = bool(retry and retry > now)
    dictionary_reads = 0
    directory = deepcopy(previous.get("cityDirectory") or {})
    scopes = [("全国", -1), *CITY_SCOPES]
    if not refused and requests_used < MAX_PUBLIC_REQUESTS_HOUR:
        try:
            directory, scopes, dictionary_reads = _city_directory(reader, previous, now, checked_at)
        except SourceRefused:
            refused = True
            dictionary_reads = 1
            directory.update(lastAttemptAt=checked_at, directoryVersion=2, ok=False,
                             message="公开城市目录暂不可用，保留已核目录")
    report(.08)
    cities = logical_cities(directory.get("cities", []))
    aliases = {identifier: city for city in cities for identifier in [city["id"], *city["aliasIds"]]}
    plans = _all_scope_plans([previous], scopes)
    plans_by_key = {_scope_key(plan): plan for plan in plans}
    target = [] if overview else None
    if city_ids is not None:
        target = []
        for identifier in city_ids:
            city = aliases.get(positive_id(identifier))
            if city is None:
                raise ValueError("请选择公开城市目录中的有效城市")
            if city["id"] not in target:
                target.append(city["id"])
    backfill = target is None and directory.get("complete") and _recent(previous.get("lastAttemptAt"), now, INTERVAL)
    added_cities, cursor = ([], discovery.get("cityCursor", 0)) if target is not None else round_city_ids(cities, plans_by_key, discovery.get("cityCursor", 0))
    if backfill:
        added_cities = [identifier for identifier in added_cities if aliases[identifier].get("sourceCountHint")]
    for identifier in target if target is not None else added_cities:
        city = aliases[identifier]
        plans_by_key.setdefault(str(identifier), {"kind": "city", "name": city["name"], "area": identifier, "url": list_url(1, identifier)})
    plans = list(plans_by_key.values())
    snapshots, _, _, _ = select_local_ranges([previous], plans, normalize_items=_stored_items, now=now)
    minimum = datetime.min.replace(tzinfo=timezone.utc)
    def order(plan):
        scope = snapshots[_scope_key(plan)]
        return timestamp(scope.get("lastAttemptAt"), now=now) or timestamp(scope.get("updatedAt"), now=now) or minimum
    if overview:
        city_plans = [plans_by_key["-1"]] if _national_page_due(previous, now) else []
    elif target is not None:
        city_plans = [plans_by_key[str(identifier)] for identifier in target]
    else:
        def eligible(plan):
            scope = snapshots[_scope_key(plan)]
            scan = scope.get("scan") or {}
            retry_at = timestamp(scope.get("nextRetryAt"))
            if retry_at and retry_at > now:
                return False
            if plan["area"] != -1 and plan["area"] not in aliases and plan["area"] not in {identifier for _, identifier in CITY_SCOPES}:
                return False
            return (not backfill or not _recent(scope.get("lastAttemptAt") or scope.get("updatedAt"), now, INTERVAL)
                    or not scope.get("updatedAt") or (not scan and not scope.get("isLastBrush"))
                    or (scan.get("nextPage", 1) > 1 and not scan.get("complete") and not scan.get("stalled")))
        existing = sorted([plan for plan in plans if plan["kind"] == "city" and plan["area"] not in added_cities and eligible(plan)], key=lambda plan: (plan["area"] != -1, order(plan)))[:6]
        city_plans = [*existing, *[plans_by_key[str(identifier)] for identifier in added_cities]]
    selected_searches = [plan for plan in plans if plan["kind"] == "search" and (not backfill or not _recent(snapshots[_scope_key(plan)].get("lastAttemptAt") or snapshots[_scope_key(plan)].get("updatedAt"), now, INTERVAL))] if target is None else []
    success, failed, attempted, stopped = set(), set(), [], set()
    pages, directory_seen = [], set()
    records_read = valid_records = 0
    city_reads = 0
    page_budget, per_scope = MAX_ROUND_PAGES, MAX_SCOPE_PAGES
    if target is not None:
        page_budget = per_scope = 1 if overview else MAX_REQUESTED_PAGES
    def allowed(scope):
        retry_at = timestamp(scope.get("nextRetryAt"))
        return not refused and requests_used < MAX_PUBLIC_REQUESTS_HOUR and monotonic() - began < deadline and not (retry_at and retry_at > now)
    # These remain fixed public search strings and one observed page each.
    for index, plan in enumerate(selected_searches, 1):
        key, url = _scope_key(plan), plan["url"]
        scope = snapshots[key]
        if not allowed(scope):
            continue
        attempted.append(key)
        try:
            data = reader(url)
            normalized, identifiers, stats = parse_search_page(data, plan["work"], today)
            rows = []
            for row in normalized:
                item = _list_item(row, url, checked_at, work=plan["work"])
                if item:
                    item.update(sourceStartTime=row["sourceStartTime"], sourceEndTime=row["sourceEndTime"])
                    rows.append(item)
            scope.update(plan, items=rows, projectIds=sorted(set(identifiers)), updatedAt=checked_at,
                         lastAttemptAt=checked_at, failureCount=0, nextRetryAt=None, lastError=None,
                         isLastBrush=data.get("isLastBrush") is True, **stats)
            success.add(key)
            pages.append(url)
            records_read += stats["directoryRecords"]
            valid_records += len(identifiers)
            directory_seen.update(identifiers)
        except Exception as error:
            _retry_scope(scope, checked_at, now)
            failed.add(key)
            refused = isinstance(error, SourceRefused)
        finally:
            report(.08 + .20 * index / len(selected_searches))
    report(.28)
    # One page per city per pass prevents early scopes from consuming the round.
    city_budget = max(1, min(page_budget, len(city_plans) * per_scope))
    for _ in range(per_scope):
        for plan in city_plans:
            key = _scope_key(plan)
            scope = snapshots[key]
            if key in stopped or key in failed or city_reads >= page_budget or not allowed(scope):
                continue
            scan = scope.get("scan") if key in attempted else begin_scan(scope, now)
            scope["scan"] = scan
            requested = scan["nextPage"]
            url = list_url(requested, plan["area"])
            if key not in attempted:
                attempted.append(key)
            city_reads += 1
            try:
                data = reader(url)
                rows = data.get("result")
                if not isinstance(rows, list):
                    raise ValueError("活动目录缺少可识别列表")
                city = aliases.get(plan["area"])
                accepted_ids = {plan["area"], *([city["id"], *city["aliasIds"]] if city else [])}
                if plan["area"] != -1 and any(isinstance(row, dict) and positive_id(row.get("cityId")) and positive_id(row["cityId"]) not in accepted_ids for row in rows):
                    raise ValueError("活动目录与所选城市不符")
                progress = page_progress(data, requested, scan, page_size=PAGE_SIZE)
                if not progress["accept"]:
                    scan.update(stopReason=progress["stop"], complete=False, stalled=True)
                    _retry_scope(scope, checked_at, now, "公开分页返回重复或不匹配，已停止本轮；保留已核记录")
                    failed.add(key)
                    stopped.add(key)
                    continue
                merged = {item["projectId"]: item for item in _scope_items(scope, today)}
                for row in rows:
                    item = _list_item(row, url, checked_at)
                    if item and item["eventEnd"] >= today:
                        merged[item["projectId"]] = item
                    elif isinstance(row, dict):
                        identifier = positive_id(row.get("id"))
                        end = _date(row.get("end_time"))
                        if identifier and ((end and end < today) or re.search(r"已取消|已撤销|已撤銷", str(row.get("sale_flag", "")))):
                            merged.pop(identifier, None)
                scan.update(nextPage=progress["nextPage"], seenIds=progress["seenIds"],
                            pagesRead=scan.get("pagesRead", 0) + 1, complete=progress["complete"],
                            stalled=progress["stalled"], stopReason=progress["stop"] or "round-budget")
                scan["signatures"] = [*scan.get("signatures", []), progress["signature"]][-32:]
                scope.update(plan, items=list(merged.values()), incremental=True,
                             baselineAt=scope.get("baselineAt") or scope.get("updatedAt") or checked_at,
                             projectIds=sorted(set(merged) | set(scan["seenIds"])),
                             directoryRecords=len(set(merged) | set(scan["seenIds"])),
                             updatedAt=checked_at, lastAttemptAt=checked_at, lastError=None,
                             failureCount=0, nextRetryAt=None, isLastBrush=data.get("isLastBrush") is True,
                             lastPage=requested, sourceTotalHint=data.get("total"),
                             coverageLowerBound=True)
                records_read += len(rows)
                valid_records += len(progress["ids"])
                directory_seen.update(progress["ids"])
                pages.append(url)
                success.add(key)
                if progress["stop"]:
                    stopped.add(key)
            except Exception as error:
                _retry_scope(scope, checked_at, now)
                failed.add(key)
                stopped.add(key)
                refused = isinstance(error, SourceRefused)
            finally:
                report(.28 + .45 * city_reads / city_budget)
    report(.73)
    by_id = _project_ranges(snapshots, now=now, evidence=_stored_items(previous.get("items", [])))
    items = list(by_id.values())
    _normalize_item_cities(items, directory)
    detail_errors = detail_successes = 0
    detail_only = target is None and not attempted
    detail_limit = MAX_DETAILS if detail_only else 2 if target is not None or backfill else MAX_DETAILS
    detail_items = items
    if target is not None:
        target_ids = {identifier for selected in target for identifier in [selected, *aliases[selected]["aliasIds"]]}
        target_names = {name for selected in target for name in aliases[selected]["aliases"]}
        detail_items = [item for item in items if item.get("cityId") in target_ids or item.get("city") in target_names]
    candidates = _detail_candidates(detail_items, now, today)[:detail_limit] if (success or detail_only) and not refused else []
    details_read = 0
    for item in candidates:
        if monotonic() - began >= deadline or requests_used >= MAX_PUBLIC_REQUESTS_HOUR:
            break
        details_read += 1
        item["detailAttemptedAt"] = checked_at
        try:
            _enrich(item, reader(detail_url(item["projectId"])), checked_at)
            detail_successes += 1
        except Exception as error:
            detail_errors += 1
            _detail_failed(item, checked_at, now)
            if isinstance(error, SourceRefused):
                refused = True
                break
        finally:
            report(.73 + .21 * details_read / len(candidates))
    report(.94)
    for scope in snapshots.values():
        for item in scope["items"]:
            _reuse_detail(item, by_id.get(item["projectId"]), now)
    health = []
    for plan in plans:
        key, scope = _scope_key(plan), snapshots[_scope_key(plan)]
        status = "partial" if key in success and key in failed else "ok" if key in success else "cached" if scope.get("updatedAt") else "unavailable"
        health.append({**plan, "ok": key in success and key not in failed, "status": status,
                       "count": _projected_count(scope, by_id), "directoryRecords": scope.get("directoryRecords", 0),
                       "updatedAt": scope.get("updatedAt"), "checkedAt": scope.get("lastAttemptAt"),
                       "coverageLowerBound": True, "isLastBrush": scope.get("isLastBrush", False),
                       "nextPage": (scope.get("scan") or {}).get("nextPage", 1),
                       "stopReason": (scope.get("scan") or {}).get("stopReason"),
                       **{field: scope.get(field, 0) for field in ("matchedRecords", "expiredRecords", "mismatchedRecords", "invalidRecords", "unavailableRecords", "duplicateRecords") if plan["kind"] == "search"},
                       **({"expiredCachedRecords": len(scope["items"]) - len(_scope_items(scope, today))} if plan["kind"] == "search" and key not in success else {})})
    items.sort(key=lambda item: (item["eventStart"], item["city"] or "", item["title"]))
    old_ids = {item["projectId"] for item in _stored_items(previous.get("items")) if item["eventEnd"] >= today}
    fresh_ids = {item["projectId"] for key in success for item in _scope_items(snapshots[key], today)} & set(by_id)
    discovery.update(cityCursor=cursor, addedLastRefresh=len(set(by_id) - old_ids),
                     pagesRead=len(pages), cityPagesRead=city_reads, lastProgressAt=checked_at if success or detail_successes else discovery.get("lastProgressAt"),
                     detailLastProgressAt=checked_at if detail_successes else discovery.get("detailLastProgressAt"),
                     directoryCityCount=len(cities), rawCityIdCount=len(directory.get("cities", [])),
                     coveredCityCount=sum(any(snapshots.get(str(identifier), {}).get("updatedAt") for identifier in [city["id"], *city["aliasIds"]]) for city in cities),
                     roundPageBudget=page_budget, maxPagesPerScope=per_scope, coverageLowerBound=True)
    discovery.update(requestWindowStartedAt=window.isoformat(), requestsInWindow=requests_used,
                     requestLimitPerHour=MAX_PUBLIC_REQUESTS_HOUR, requestWindowResetsAt=window_reset.isoformat(),
                     backfillIntervalSeconds=BACKFILL_INTERVAL, backgroundPhase="details" if detail_only and details_read else "backfill" if backfill else "regular")
    if not success and attempted and failed:
        refused = True
    if refused:
        discovery["providerRetryAt"] = (now + timedelta(seconds=INTERVAL)).isoformat() if not (retry and retry > now) else retry.isoformat()
    elif success or detail_successes:
        discovery.pop("providerRetryAt", None)
    updated_at = latest_timestamp([*[scope.get("updatedAt") for scope in snapshots.values()],
                                   *[item.get("detailVerifiedAt") for item in items if _has_detail_evidence(item, now)]], now=now)
    ok_count = len(success - failed)
    message = f"单一公开来源 · 本轮读取{len(pages)}个列表页，新增{discovery['addedLastRefresh']}项；已读城市范围{discovery['coveredCityCount']}个 · 增量样本，不代表全国全量"
    if details_read:
        message += f"；详情读取{details_read}项，成功核验{detail_successes}项"
    if failed or refused:
        message += "；失败范围保留成功记录并退避"
    elif detail_errors:
        message += "；失败详情保留已有资料并稍后重试"
    progressed = bool(success or detail_successes)
    source = {"id": SOURCE_ID, "name": SOURCE_NAME, "url": SOURCE_URL, "ok": progressed,
              "count": len(items), "updatedAt": updated_at, "pages": pages, "ranges": health,
              "directoryRecords": records_read, "distinctDirectoryRecords": len(directory_seen),
              "duplicateDirectoryRecords": valid_records - len(directory_seen),
              "paginationRepeated": any((scope.get("scan") or {}).get("stopReason") == "repeated-page" for scope in snapshots.values()),
              "detailReads": details_read, "detailVerified": detail_successes, "detailFailures": detail_errors,
              "detailCacheReused": sum(bool(item.get("detailVerified")) and item.get("detailVerifiedAt") != checked_at for item in items),
              "freshCount": len(fresh_ids), "cachedCount": len(items) - len(fresh_ids), "notEndedCount": len(items),
              "rangeCount": len(plans), "cityRangeCount": sum(plan["kind"] == "city" for plan in plans),
              "searchRangeCount": len(SEARCH_SCOPES), "successfulRanges": ok_count,
              "searchRecords": sum(scope.get("directoryRecords", 0) for scope in snapshots.values() if scope.get("kind") == "search"),
              "searchExpiredRecords": sum(scope.get("expiredRecords", 0) for scope in snapshots.values() if scope.get("kind") == "search"),
              "searchMatchedRecords": sum(scope.get("matchedRecords", 0) for scope in snapshots.values() if scope.get("kind") == "search"),
              "coverageLowerBound": True, "cityDirectoryReads": dictionary_reads, "message": message}
    return {"items": items, "sources": [source], "rangeSnapshots": snapshots, "cityDirectory": directory,
            "schemaVersion": 3, "updatedAt": updated_at, "lastSuccessAt": updated_at,
            "attemptedRangeKeys": attempted, "discovery": discovery, "directoryMigrationRequested": False,
            "status": "partial" if progressed and (failed or refused or detail_errors) else "ok" if progressed else "cached" if items else "unavailable",
            "lastError": "公开活动来源暂不可用，保留已核记录" if failed or refused else "部分详情暂未读取，保留已有资料并稍后重试" if detail_errors else None}


def _kick_city_worker():
    global _city_worker
    with LOCK:
        if STOP.is_set() or (_city_worker is not None and _city_worker.is_alive()):
            return
        _city_worker = Thread(target=_city_worker_loop, name="public-activity-cities", daemon=True)
        _city_worker.start()


def _city_worker_loop():
    global _city_worker
    try:
        while not STOP.is_set():
            with LOCK:
                busy = state.get("refreshing", False)
                queue = state.setdefault("cityQueue", [])
                if not busy and not queue:
                    return
                if not busy:
                    identifier = queue.pop(0)
                    state.update(refreshing=True, activeCityId=identifier)
                    _sync_city_refreshes(state)
            if busy:
                if STOP.wait(.25):
                    return
                continue
            _refresh_claimed(city_ids=[identifier])
    finally:
        with LOCK:
            if _city_worker is current_thread():
                _city_worker = None
            pending = bool(state.get("cityQueue")) and not STOP.is_set()
        if pending:
            _kick_city_worker()


def _set_refresh_progress(fraction):
    global _refresh_progress
    with LOCK:
        _refresh_progress = fraction


def refresh_status():
    with LOCK:
        status = {key: state.get(key) for key in ("refreshing", "status", "lastAttemptAt", "updatedAt")}
        return {**status, "progress": _refresh_progress}


def _refresh_claimed(*, city_ids=None, overview=False):
    global _refresh_progress
    attempt = _now().isoformat()
    with LOCK:
        previous = deepcopy(state)
        state["lastAttemptAt"] = attempt
        if overview:
            state["attemptedRangeKeys"] = ["-1"] if _national_page_due(previous, _now()) else []
        elif city_ids is not None:
            state["attemptedRangeKeys"] = [str(identifier) for identifier in city_ids]
        else:
            state["attemptedRangeKeys"] = [_scope_key(plan) for plan in _all_scope_plans([state])]
    try:
        result = fetch_public(previous=previous, city_ids=city_ids, on_progress=_set_refresh_progress, overview=overview)
        _set_refresh_progress(.97)
        with LOCK:
            state.update(result, lastAttemptAt=attempt, status=result.get("status", "ok"), lastError=result.get("lastError"))
            cities = logical_cities((state.get("cityDirectory") or {}).get("cities", []))
            aliases = {identifier: city for city in cities for identifier in [city["id"], *city["aliasIds"]]}
            checked = set(result.get("attemptedRangeKeys", []))
            checked.update(str(identifier) for identifier in city_ids or [])
            for key in checked:
                city = aliases.get(positive_id(key))
                if not city:
                    continue
                identifier = city["id"]
                scope = _city_scope(state, city)
                _, used, reset = _request_window(state.get("discovery") or {}, _now())
                blocked = timestamp((state.get("discovery") or {}).get("providerRetryAt"))
                error = scope.get("lastError") or ("公开来源正在退避，保留已收录活动" if blocked and blocked > _now() else "公开读取预算已用完，稍后继续" if used >= MAX_PUBLIC_REQUESTS_HOUR and key not in result.get("attemptedRangeKeys", []) else None)
                job = state.setdefault("cityRefreshes", {}).setdefault(str(identifier), {})
                job.update(id=identifier, name=city["name"], status="error" if error else "ready", refreshing=False, lastError=error)
                retry = max((stamp for stamp in (timestamp(scope.get("nextRetryAt")), blocked, reset if used >= MAX_PUBLIC_REQUESTS_HOUR else None) if stamp), default=None)
                if error and retry:
                    job.update(retryAt=retry.isoformat(), retryAfter=max(1, math.ceil((retry - _now()).total_seconds())))
                else:
                    job.pop("retryAt", None)
                    job.pop("retryAfter", None)
                state["cityQueue"] = [queued for queued in state.get("cityQueue", []) if queued not in [identifier, *city["aliasIds"]]]
            if city_ids is not None:
                state["activeCityId"] = None
            _sync_city_refreshes(state)
        return state["status"] in ("ok", "partial")
    except Exception:
        with LOCK:
            message = "公开活动来源暂时不可用，保留上次成功记录" if state["items"] else "公开活动来源暂时不可用"
            state.update(lastAttemptAt=attempt, status="cached" if state["items"] else "unavailable", lastError=message)
            state["sources"] = [{"id": SOURCE_ID, "name": SOURCE_NAME, "url": SOURCE_URL,
                                 "ok": False, "count": len(state["items"]),
                                 "updatedAt": state["updatedAt"], "checkedAt": attempt, "message": message}]
            if city_ids is not None:
                for identifier in city_ids:
                    job = state.setdefault("cityRefreshes", {}).get(str(identifier), {})
                    job.update(status="error", refreshing=False, lastError=message)
                state["activeCityId"] = None
        return False
    finally:
        with LOCK:
            state["refreshing"] = False
            _refresh_progress = None


def refresh():
    with LOCK:
        if state["refreshing"]:
            return False
        state["refreshing"] = True
    return _refresh_claimed()


def snapshot(*, now=None):
    now = now or _now()
    with LOCK:
        value = deepcopy(state)
    _sync_city_refreshes(value, now=now)
    result = {key: value for key, value in value.items()
              if key not in {"rangeSnapshots", "cityDirectory", "attemptedRangeKeys", "cityQueue", "activeCityId", "directoryMigrationRequested"}}
    result["discovery"] = {**result.get("discovery", {}), "queuedCityIds": value.get("cityQueue", []),
                           "activeCityId": value.get("activeCityId"), "coverageLowerBound": True}
    today = now.astimezone(CHINA_TZ).date().isoformat()
    visible = []
    for item in result["items"]:
        start, end = _date(item.get("eventStart")), _date(item.get("eventEnd"))
        if not end or end < today:
            continue
        if item.get("detailVerified"):
            item["detailStale"] = _stale_detail(item, now)
        item["dateStatus"] = "upcoming" if start and start > today else "ongoing" if start else "unknown"
        visible.append(item)
    for source in result["sources"]:
        if source.get("id") != SOURCE_ID:
            continue
        source["count"] = len(visible)
        source["notEndedCount"] = sum(item.get("eventEnd", "") >= today for item in visible)
        ranges = source.get("ranges")
        if isinstance(ranges, list):
            by_id = {item["projectId"]: item for item in visible}
            fresh = set()
            for scope in ranges:
                scope["count"] = _projected_count(scope, by_id)
                if scope.get("ok"):
                    fresh.update(identifier for identifier, item in by_id.items()
                                 if scope.get("keyword") in item.get("sourceSearches", []) or
                                 scope.get("area") in item.get("sourceRanges", []))
            source.update(freshCount=len(fresh), cachedCount=len(visible) - len(fresh))
    result["items"] = visible
    result["verification"] = _verification_summary(value, visible, now)
    return result


def start_refresh(*, overview=False):
    with LOCK:
        if state["refreshing"] or STOP.is_set():
            return False
        if overview:
            now = _now()
            discovery = state.get("discovery") or {}
            blocked = timestamp(discovery.get("providerRetryAt"))
            _, used, _ = _request_window(discovery, now)
            if used >= MAX_PUBLIC_REQUESTS_HOUR or (blocked and blocked > now):
                return False
            directory = state.get("cityDirectory") or {}
            migrate = directory.get("directoryVersion") != 2 or (
                not directory.get("complete") and not _recent(directory.get("lastAttemptAt"), now, INTERVAL))
            if not migrate and not _national_page_due(state, now):
                return False
            state["directoryMigrationRequested"] = migrate
        state["refreshing"] = True
    try:
        Thread(target=_refresh_claimed, kwargs={"overview": overview}, name="public-activities-refresh", daemon=True).start()
    except RuntimeError:
        with LOCK:
            state["refreshing"] = False
        raise
    return True


def start():
    """Initialize optional reference data. Only an explicit lookup or refresh fetches traffic."""
    global _started
    with LOCK:
        if _started:
            return False
        saved_values = []
        for path in (CACHE, SEED):
            try:
                value = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(value, dict) and (isinstance(value.get("items"), list) or isinstance(value.get("rangeSnapshots"), dict)):
                    saved_values.append(value)
            except (OSError, ValueError):
                continue
        if saved_values:
            state.update(merge_local_snapshots(saved_values))
        state.update(cityQueue=[], activeCityId=None, refreshing=False)
        STOP.clear()
        _started = True
    return True


def stop():
    STOP.set()
