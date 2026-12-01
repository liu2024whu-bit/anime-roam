"""On-demand public news RSS lookup, separate from verified official notices.

Only a committed work/topic query is sent. No accounts, cookies, geolocation,
article crawling or background refresh. Publisher dates remain publisher dates.
"""
from copy import deepcopy
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
from html import unescape
import re
from threading import Lock
import time
import unicodedata
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

from .news_relevance import name_key, scope_for
PROVIDER = "google-news-rss"
BASE = "https://news.google.com/rss/search"
TTL = 600
RETRY = 60
MAX_CACHE = 48
MAX_ITEMS = 20
MAX_BYTES = 1_000_000
TIMEOUT = 7
MIN_INTERVAL = 1.05
STALE_TTL = 30 * 60
PUBLICATIONS = {
    "official": {
        "naruto-official.com": "火影忍者官网", "kimetsu.com": "鬼灭之刃官网",
        "luoxiaohei-movie.com": "罗小黑战记电影官网", "link-click.jp": "时光代理人动画官网",
        "one-piece.com": "ONE PIECE 官网", "shueisha.co.jp": "集英社",
        "toei-anim.co.jp": "东映动画", "ufotable.com": "ufotable",
        "aniplex.co.jp": "Aniplex", "nijigennomori.com": "二次元之森",
        "shonenjump.com": "少年 Jump", "ani-sh.com": "上海美术电影制片厂",
        "kiminona.com": "《你的名字。》官网", "cwfilms.jp": "CoMix Wave Films", "gkids.com": "GKIDS",
        "ewang.com": "光线传媒", "hyrz.qq.com": "火影忍者手游官网", "gov.cn": "政府门户",
    },
    "press": {
        "news.cn": "新华网", "xinhuanet.com": "新华网", "people.com.cn": "人民网",
        "cctv.com": "央视网", "cnr.cn": "央广网", "chinanews.com.cn": "中国新闻网",
        "chinanews.com": "中国新闻网", "gmw.cn": "光明网", "thepaper.cn": "澎湃新闻",
        "bjnews.com.cn": "新京报", "1905.com": "1905 电影网", "jfdaily.com": "上观新闻",
        "jiemian.com": "界面新闻", "chinadaily.com.cn": "中国日报网",
        "ent.sina.com.cn": "新浪娱乐", "news.qq.com": "腾讯新闻", "new.qq.com": "腾讯新闻",
        "oricon.co.jp": "ORICON NEWS", "animenewsnetwork.com": "Anime News Network",
        "animeanime.jp": "アニメ！アニメ！", "chinafilmnews.cn": "中国电影报",
    },
    "platform": {
        "bilibili.com": "哔哩哔哩", "iqiyi.com": "爱奇艺", "v.qq.com": "腾讯视频",
        "youku.com": "优酷", "mgtv.com": "芒果 TV", "maoyan.com": "猫眼",
        "taopiaopiao.com": "淘票票", "movie.douban.com": "豆瓣电影",
    },
}
RANK = {"official": 3, "press": 2, "platform": 1}
DISCUSSION_TITLE = re.compile(r"[?？]|网传|據傳|据传|传闻|傳聞")
OFFLINE_ACTIVITY = re.compile(
    r"线下|線下|快闪|快閃|漫展|见面会|見面會|首映礼|首映禮|观影会|觀影會|展映|展演|公演|"
    r"巡展|巡演|主题店|主題店|艺术展|藝術展|主题展|主題展|pop.up|screening|exhibition|fan meeting", re.I)
LOCAL_PATH = re.compile(
    r"\\|^/|/$|/.*/|(?:^|\s)[a-z]:\s*/|(?:^|/)\.\.?(?:/|$)|"
    r"(?:^|/)(?:users|appdata|desktop|documents|downloads|home|mnt)\s*/|"
    r"\.(?:png|jpe?g|webp|pdf|docx?|txt|json|zip)(?:\s|$)", re.I)
WORK_NEWS = {
    160209: (
        ("《你的名字。》十周年 4K 修复版发布预告，8 月起在北美复映",
         "2026-07-29", "https://gkids.com/2026/07/29/tickets-on-sale-and-trailer-released-for-your-name/",
         "北美发行方公布 4K 修复版预告，8 月 14 日起在北美院线上映。"),
        ("新海诚《你的名字。》在中国内地重映，公布制式预告",
         "2024-07-17", "https://www.chinafilmnews.cn/Html/2024-07-17/15375.html",
         "中国电影报报道当年的重映预售，IMAX、CINITY 和 CGS 中国巨幕制式在内地首次亮相。"),
    ),
}
_FETCH_LOCK = Lock()
_CACHE_LOCK = Lock()
_cached_searches = {}
_STATE_LOCK = Lock()
_last_started = 0.0
_paused_until = 0.0


def validate_query(value):
    if not isinstance(value, str) or any(unicodedata.category(char).startswith("C") for char in value):
        raise ValueError("请输入公开作品名或主题词，不要填写个人资料。")
    query = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value)).strip()
    if not 2 <= len(query) <= 48:
        raise ValueError("请输入2至48个字的公开作品名或主题词。")
    lowered = query.lower()
    sensitive = (
        r"https?\s*:|www\.|\.(?:com|cn|net|org|io|tv|edu|gov)(?:\b|/)|@|"
        r"(?:api[ _-]?key|access[ _-]?token|bearer|password|secret)\b|"
        r"\b(?:sk|ghp|github_pat)[_-][a-z0-9_-]{8,}|\b(?:AIza|AKIA)[a-z0-9_-]{12,}|"
        r"住址|收件|收货|门牌|手机号|电话|身份证|银行卡|验证码|密码|密钥|令牌|"
        r"邮箱|账号|学号|经纬度|坐标|实时位置|家庭地址|小区|单元|病历|诊断|GPS|"
        r"\d{5,}|(?:\d[ .()+-]*){7,}|"
        r"(?:路|街|巷|弄|村)\s*\d+|\d+\s*(?:号|栋|幢|室)|"
        r"(?:省|自治区|市|县|区).{0,18}(?:市|县|区|镇|乡|路|街|巷)|"
        r"[a-z0-9_-]{28,}"
    )
    if re.search(sensitive, lowered, re.I) or LOCAL_PATH.search(query) or re.search(r"[<>{}=;|`$]", query):
        raise ValueError("只支持公开作品或主题词，请移除地址、联系方式、链接和密钥。")
    if not re.search(r"[A-Za-z\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]", query):
        raise ValueError("请输入公开作品名或主题词。")
    return query


def search_url(query):
    return BASE + "?" + urlencode({"q": query, "hl": "zh-CN", "gl": "CN", "ceid": "CN:zh-Hans"})


class _RSSRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parts = urlsplit(newurl)
        if parts.scheme != "https" or parts.netloc != "news.google.com" or not parts.path.startswith("/rss/"):
            raise ValueError("新闻来源跳转无效")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _read_rss(url):
    request = Request(url, headers={"User-Agent": "AnimeRoam/2.0 (public news lookup)",
                                   "Accept": "application/rss+xml, application/xml, text/xml"})
    with build_opener(_RSSRedirect()).open(request, timeout=TIMEOUT) as response:
        parts = urlsplit(response.url)
        if parts.scheme != "https" or parts.netloc != "news.google.com" or not parts.path.startswith("/rss/"):
            raise ValueError("新闻来源地址无效")
        payload = response.read(MAX_BYTES + 1)
    if len(payload) > MAX_BYTES:
        raise ValueError("新闻来源内容过大")
    return payload


def _text(value, limit):
    value = re.sub(r"<[^>]*>", " ", unescape(value or ""))
    return re.sub(r"\s+", " ", value).strip()[:limit]


def _url(value):
    if not isinstance(value, str) or len(value) > 8192:
        return ""
    try:
        parts = urlsplit(value.strip())
        if parts.scheme not in {"https", "http"} or not parts.netloc or parts.username or parts.password:
            return ""
    except ValueError:
        return ""
    return value.strip()


def _host(url):
    return (urlsplit(url).hostname or "").rstrip(".")


def _publication(url):
    host = _host(url)
    for tier, domains in PUBLICATIONS.items():
        for domain, name in domains.items():
            if host == domain or host.endswith("." + domain):
                return domain, tier, name
    return None


def _rank(rows):
    def priority(row):
        tier = row["sourceTier"]
        straight_headline = tier == "official" or not DISCUSSION_TITLE.search(row["title"])
        return (RANK[tier], straight_headline, row.get("linkType") != "news-aggregator", row.get("language") == "zh-CN",
                row.get("publishedAt") or row.get("published") or "")
    return sorted(rows, key=priority, reverse=True)


def _confirmed_source(link, source_url):
    source = _publication(source_url)
    if not source:
        return None
    parts = urlsplit(link)
    if parts.hostname == "news.google.com" and parts.scheme == "https" and parts.path.startswith(("/rss/articles/", "/articles/")):
        return source
    destination = _publication(link)
    return source if destination and destination[1:] == source[1:] else None


def _headline(title, *source_names):
    body, separator, source = title.rpartition(" - ")
    return body if separator and body and name_key(source) in {name_key(name) for name in source_names if name} else title


def parse_rss(payload, scope=None):
    if not isinstance(payload, bytes) or len(payload) > MAX_BYTES or b"<!DOCTYPE" in payload.upper():
        raise ValueError("新闻来源格式无效")
    root = ElementTree.fromstring(payload)
    if root.tag.lower() != "rss" or root.find("channel") is None:
        raise ValueError("新闻来源不是RSS")
    items, seen = [], set()
    for row in root.findall("./channel/item")[:100]:
        title, url = _text(row.findtext("title"), 240), _url(row.findtext("link"))
        if not title or not url or url in seen:
            continue
        source = row.find("source")
        source_url = _url(source.get("url")) if source is not None else ""
        publication = _confirmed_source(url, source_url)
        if not publication:
            continue
        _, tier, source_name = publication
        title = _headline(title, source_name, source.text)
        if scope and not scope.matches(title, source_url):
            continue
        published = published_at = None
        raw_date = row.findtext("pubDate")
        try:
            stamp = parsedate_to_datetime(raw_date)
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=timezone.utc)
            published = stamp.date().isoformat()
            published_at = stamp.astimezone(timezone.utc).isoformat()
        except (TypeError, ValueError, OverflowError):
            pass
        items.append({"id": "web-news-" + sha256(url.encode("utf-8")).hexdigest()[:20],
                      "title": title, "url": url, "source": source_name,
                      "sourceUrl": source_url, "sourceTier": tier,
                      "published": published, "publishedAt": published_at,
                      "provider": PROVIDER, "category": "网络资讯", "kind": "network-news",
                      "isEvent": False, "official": tier == "official",
                      "linkType": "news-aggregator" if _host(url) == "news.google.com" else "publisher"})
        seen.add(url)
    return _rank(items)[:MAX_ITEMS]


def _cached(key, now):
    with _CACHE_LOCK:
        for expired in [name for name, result in _cached_searches.items() if now - result["successAt"] >= STALE_TTL]:
            _cached_searches.pop(expired)
        return _cached_searches.get(key)


def _remember(key, value):
    with _CACHE_LOCK:
        _cached_searches.pop(key, None)
        _cached_searches[key] = value
        if len(_cached_searches) > MAX_CACHE:
            _cached_searches.pop(next(iter(_cached_searches)))


def _verified_work_news(scope):
    items = []
    for title, date, url, excerpt in WORK_NEWS.get(scope.identifier, ()):
        if not scope.contains_terms(f"{title} {excerpt}"):
            continue
        _, tier, label = _publication(url)
        items.append({"id": "web-news-" + sha256(url.encode()).hexdigest()[:20], "title": title,
                      "url": url, "source": label, "sourceTier": tier, "excerpt": excerpt,
                      "published": date, "kind": "network-news", "category": "作品资讯", "linkType": "publisher"})
    return items


def _result(scope, cached=None, *, stale=False, error=None, retry_after=None):
    items = _verified_work_news(scope)
    if cached:
        items.extend(deepcopy(row) for row in cached.get("items", []) if scope.matches(row["title"], row.get("sourceUrl", "")))
    value = {"items": _rank(items)[:MAX_ITEMS], "query": scope.query, "subject": scope.subject,
             "fetchedAt": cached.get("fetchedAt") if cached else None,
             "provider": PROVIDER, "source": "Google 新闻 RSS · 网络资讯",
             "stale": bool(stale), "official": False, "maxItems": MAX_ITEMS}
    if error:
        value["error"] = error
    if retry_after:
        value["retryAfter"] = max(1, int(retry_after))
    return value


def with_notices(result, records, sources, *, activities=False):
    """Use direct official notices when they match the same public query."""
    registered = {source["id"]: source for source in sources}
    scope = scope_for(result["query"])
    work = scope.entry.get("work")
    local = []
    for record in records:
        origin = registered.get(record.get("sourceId"))
        url = _url(record.get("url"))
        if not origin or not url or _host(url) != _host(origin["url"]):
            continue
        text = " ".join(str(record.get(field) or "") for field in ("title", "series"))
        exact_offline_series = (activities and record.get("offlineAnnouncement") and
                                name_key(result["query"]) == name_key(record.get("series")))
        if exact_offline_series or (work and work == record.get("work") and scope.contains_terms(text)) or scope.matches(text, url):
            local.append({**record, "sourceTier": "official"})
    seen = set()
    items = []
    for row in local + result["items"]:
        if activities and not (row.get("offlineAnnouncement") or row.get("eventCandidates") or
                               OFFLINE_ACTIVITY.search(f"{row['title']} {row.get('excerpt') or ''}")):
            continue
        fingerprint = re.sub(r"[\W_]+", "", row["title"].split(" - ")[0].casefold())
        if fingerprint in seen:
            continue
        seen.add(fingerprint)
        items.append(row)
    return {**result, "items": _rank(items)[:MAX_ITEMS]}


def search(query, *, refresh=False, activities=False):
    """Called only after the user submits a public work/topic query."""
    global _last_started, _paused_until
    scope = scope_for(validate_query(query))
    provider_query = scope.provider_query
    if activities:
        provider_query += " (线下 OR 快闪 OR 漫展 OR 首映礼 OR 展映 OR 联动 OR 见面会)"
    key, now = provider_query.casefold(), time.time()
    cached = _cached(key, now)
    lifetime = MIN_INTERVAL if refresh else TTL
    if cached and isinstance(cached.get("successAt"), (int, float)) and 0 <= now - cached["successAt"] < lifetime:
        return _result(scope, cached)
    with _STATE_LOCK:
        paused = _paused_until
    if paused > now:
        return _result(scope, cached, stale=bool(cached and cached.get("fetchedAt")),
                       error="网络资讯暂时不可用，请稍后重试。", retry_after=paused - now)
    if not _FETCH_LOCK.acquire(blocking=False):
        return _result(scope, cached, stale=bool(cached and cached.get("fetchedAt")),
                       error="正在读取网络资讯，请稍后再试。", retry_after=2)
    try:
        time.sleep(max(0, MIN_INTERVAL - (time.monotonic() - _last_started)))
        _last_started = time.monotonic()
        try:
            items = parse_rss(_read_rss(search_url(provider_query)), scope)
            finished = time.time()
            saved = {"items": items, "successAt": finished,
                     "fetchedAt": datetime.fromtimestamp(finished, timezone.utc).isoformat()}
            _remember(key, saved)
            return _result(scope, saved)
        except Exception:
            finished = time.time()
            with _STATE_LOCK:
                _paused_until = finished + RETRY
            return _result(scope, cached, stale=bool(cached and cached.get("fetchedAt")),
                           error="网络资讯暂时不可用，请稍后重试。", retry_after=RETRY)
    finally:
        _FETCH_LOCK.release()
