"""只读取境内媒体检索结果第一页的公开标题、发布时间和原文地址。"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from html import unescape
import json
import re
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from bs4 import BeautifulSoup

from . import cn_sources
from .activity_search import matches_work

CN_TIME = timezone(timedelta(hours=8))
LIMIT = 1_000_000
ENDPOINTS = {
    "chinanews": "https://sou.chinanews.com.cn/search/news",
    "bjnews": "https://s.bjnews.com.cn/bjnews/getlist",
    "filmnews": "https://www.chinafilmnews.cn/search.php",
}
PUBLISHERS = {
    "chinanews": ("中国新闻网", re.compile(r"www\.chinanews\.com(?:\.cn)?/(?:[a-zA-Z0-9_-]+/)+[0-9]+\.shtml")),
    "bjnews": ("新京报", re.compile(r"(?:www|m)\.bjnews\.com\.cn/detail/[0-9]+\.html")),
    "filmnews": ("中国电影报", re.compile(r"www\.chinafilmnews\.cn/Html/\d{4}-\d{2}-\d{2}/\d+\.html")),
}


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def search_url(provider, scope):
    title = scope.entry.get("title", scope.query)
    # Use the published Chinese title even for translated names. Keep qualifiers
    # for local verification because the sites tokenize them differently.
    keyword = re.sub(r"[。·《》]", "", title).strip()
    if provider == "bjnews":
        params = {"from": "bw", "page": 1, "orderby": 1, "bwsk": keyword, "ft": 0}
    elif provider == "filmnews":
        params = {"Key": keyword}
    else:
        params = {"q": keyword, "searchField": "title"}
    return ENDPOINTS[provider] + "?" + urlencode(params)


def _entries(provider, payload):
    if not isinstance(payload, bytes) or len(payload) > LIMIT:
        raise ValueError("检索页无效或过大")
    text = payload.decode("utf-8-sig")
    if provider == "filmnews":
        page = BeautifulSoup(text, "html.parser")
        if not page.title or "文章搜索" not in page.title.get_text():
            raise ValueError("中国电影报检索格式有变")
        for anchor in page.find_all("a", href=True, limit=80):
            path = re.fullmatch(r"(?:\.\./|/)?Html/(\d{4}-\d{2}-\d{2})/(\d+)\.html", anchor["href"])
            if path:
                date, article = path.groups()
                url = f"https://www.chinafilmnews.cn/Html/{date}/{article}.html"
                yield anchor.get_text(strip=True), (url,), date
        return
    if provider == "bjnews":
        result = json.loads(text)
        if not isinstance(result, dict) or result.get("status") is not True:
            raise ValueError("新京报暂未返回结果")
        data = result.get("data")
        rows = data.get("data") if isinstance(data, dict) else None
    else:
        marker = re.search(r"\bvar\s+docArr\s*=\s*", text)
        if not marker:
            raise ValueError("中新搜索格式有变")
        # Only decode the JSON literal. Never evaluate scripts on a result page.
        rows, _ = json.JSONDecoder().raw_decode(text, marker.end())
    if not isinstance(rows, list):
        raise ValueError("检索格式有变")
    for row in rows[:20]:
        if not isinstance(row, dict):
            continue
        if provider == "bjnews":
            info = row.get("_source")
            links = info.get("detail_url") if isinstance(info, dict) else None
            if isinstance(links, dict):
                yield info.get("title"), (links.get("pc_url"), links.get("m_url")), info.get("publish_time")
        else:
            yield row.get("title"), (row.get("url"),), row.get("pubtime") or row.get("createtime")


def _article(links, allowed):
    for link in links:
        if not isinstance(link, str) or len(link) > 2048 or not link.isprintable():
            continue
        try:
            parts = urlsplit(link.strip())
        except ValueError:
            continue
        path = parts.netloc.lower() + parts.path
        if parts.scheme in {"https", "http"} and allowed.fullmatch(path):
            return "https://" + path
    return None


def parse(provider, payload, scope):
    label, allowed = PUBLISHERS[provider]
    items, seen = [], set()
    for title, links, published in _entries(provider, payload):
        if isinstance(title, list):
            title = next((s for s in title if isinstance(s, str) and s.strip()), "")
        if not isinstance(title, str) or len(title) > 2048:
            continue
        title = " ".join(re.sub("<[^>]*>", "", unescape(title)).split())[:240]
        if not title or not title.isprintable():
            continue
        url = _article(links, allowed)
        if not url or url in seen:
            continue
        try:
            pattern = "%Y-%m-%d" if provider == "filmnews" else "%Y-%m-%d %H:%M:%S"
            stamp = datetime.strptime(published, pattern).replace(tzinfo=CN_TIME)
            utc = None if provider == "filmnews" else stamp.astimezone(timezone.utc).isoformat()
        except (TypeError, ValueError, OverflowError):
            continue
        if not scope.matches(title, url):
            continue
        seen.add(url)
        items.append({
            "id": "web-news-" + sha256(url.encode()).hexdigest()[:20],
            "title": title, "url": url, "source": label, "sourceTier": "press",
            "published": stamp.date().isoformat(), "publishedAt": utc,
            "language": "zh-CN", "provider": provider, "kind": "network-news", "category": "媒体报道",
            "isEvent": False, "official": False, "linkType": "publisher",
        })
    return items


def _download(url):
    request = Request(url, headers={
        "User-Agent": "AnimeRoam/2.0 (noncommercial WebGIS course project)",
        "Accept": "text/html, application/json",
    })
    with build_opener(_NoRedirect()).open(request, timeout=4) as response:
        if response.status != 200 or response.url != request.full_url:
            raise ValueError("媒体检索地址或响应异常")
        payload = response.read(LIMIT + 1)
    if len(payload) > LIMIT:
        raise ValueError("检索页过大")
    return payload


def read(provider, scope):
    return parse(provider, _download(search_url(provider, scope)), scope)


def account_source(scope):
    for source in cn_sources.SOURCES:
        if source["kind"] != "cn-sina":
            continue
        if scope.entry.get("work") == source["work"] or matches_work(source["work"], scope.query):
            return source
    return None


def account_posts(scope, activities, *, download=_download):
    """Read the registered publisher's public feed without sending it the user's query."""
    source = account_source(scope)
    if not source:
        return []

    def article(origin, title, url, published):
        return {
            "id": "web-news-" + sha256(url.encode()).hexdigest()[:20],
            "title": title, "url": url, "source": origin["name"], "sourceTier": "official",
            "published": published, "provider": "sina", "kind": "network-news",
            "official": True, "linkType": "publisher",
        }

    rows = cn_sources.fetch_source(source, download, article)
    selected, seen = [], set()
    for row in rows:
        text = row["title"] + " " + row["series"]
        if not scope.contains_terms(text):
            continue
        if activities and not row.get("offlineAnnouncement"):
            continue
        # 同一集的预告和上线通知常共用一行片名，保留日期更近的那条。
        episode = re.match(r"^第[一二三四五六七八九十百零〇\d]+[集话話]", row["title"])
        if episode:
            key = episode.group() + row["title"][episode.end():].strip()[:6]
            if key in seen:
                continue
            seen.add(key)
        selected.append(row)
    return selected[:5]
