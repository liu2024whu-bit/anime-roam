"""On-demand public headlines. Prefer direct mainland articles and keep official notices distinct."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
from html import unescape
import re
import time
from urllib.parse import parse_qsl, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree

from . import news_domestic
from .news_providers import NewsDesk, NewsProvider
from .news_relevance import mentions, name_key, names, scope_for
from .public_queries import validate_query

PROVIDER = "google-news-rss"
BASE = "https://news.google.com/rss/search"
MAX_ITEMS = 20
MAX_BYTES = 1_000_000
TIMEOUT = 3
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
    r"巡展|巡演|主题店|主題店|艺术展|藝術展|原画展|原畫展|特展|主题展|主題展|pop.up|screening|exhibition|fan meeting", re.I)
WORK_NEWS = {
    975: (
        ("《THE ONE PIECE》公布上线日期和新预告",
         "2026-12-03", "https://one-piece.com/news/83709/index.html",
         "官方宣布新动画将于 2027 年 2 月 4 日在 Netflix 全球上线，并公布索隆、娜美等角色的日语配音。"),
    ),
    160209: (
        ("《你的名字。》十周年 4K 修复版发布预告，8 月起在北美复映",
         "2026-07-29", "https://gkids.com/2026/07/29/tickets-on-sale-and-trailer-released-for-your-name/",
         "北美发行方公布 4K 修复版预告，8 月 14 日起在北美院线上映。"),
        ("新海诚《你的名字。》在中国内地重映，公布制式预告",
         "2024-07-17", "https://www.chinafilmnews.cn/Html/2024-07-17/15375.html",
         "中国电影报报道当年的重映预售，IMAX、CINITY 和 CGS 中国巨幕制式在内地首次亮相。"),
    ),
}
# Classify the link a reader opens, never a publisher name supplied by an aggregator.
DOMESTIC_SITES = (
    "sina.cn", "gov.cn", "ani-sh.com", "ewang.com", "qq.com", "bilibili.com", "youku.com",
    "iqiyi.com", "mgtv.com", "maoyan.com", "taopiaopiao.com", "douban.com", "news.cn",
    "xinhuanet.com", "people.com.cn", "cctv.com", "cnr.cn", "chinanews.com.cn", "chinanews.com",
    "gmw.cn", "thepaper.cn", "bjnews.com.cn", "1905.com", "jfdaily.com", "jiemian.com",
    "chinadaily.com.cn", "sina.com.cn", "chinafilmnews.cn",
)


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


def _article_key(url):
    # 去掉跟踪参数和页内锚点，保留由 id 等查询参数区分的不同公告。
    parts = urlsplit(url)
    query = tuple((k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                  if k.lower() not in {"from", "spm"} and not k.lower().startswith("utm_"))
    return parts.netloc.lower(), parts.path, query


def _publication(url):
    host = _host(url)
    for tier, domains in PUBLICATIONS.items():
        for domain, name in domains.items():
            if host == domain or host.endswith("." + domain):
                return domain, tier, name
    return None


def _priority(row):
    tier = row["sourceTier"]
    straight_headline = tier == "official" or not DISCUSSION_TITLE.search(row["title"])
    return (RANK[tier], straight_headline, row.get("linkType") != "news-aggregator", row.get("language") == "zh-CN",
            row.get("publishedAt") or row.get("published") or "")


def _rank(rows):
    return sorted(rows, key=_priority, reverse=True)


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


def _domestic_link(row):
    host = _host(row["url"])
    return any(host == site or host.endswith("." + site) for site in DOMESTIC_SITES)


def _select(items, terms=()):
    # 先为同一篇报道选链接，再把不同报道放在一起排，避免旧文章靠域名压过新消息。
    def link_priority(row):
        return (_domestic_link(row), row.get("linkType") != "news-aggregator",
                row.get("published") or row.get("publishedAt") or "", _priority(row))

    qualifiers = tuple(map(name_key, terms))
    selected, titles, urls = [], set(), set()
    counts = {}
    for row in sorted(items, key=link_priority, reverse=True):
        fingerprint = name_key(row["title"])
        key = _article_key(row["url"])
        if not fingerprint or fingerprint in titles or key in urls:
            continue
        titles.add(fingerprint)
        urls.add(key)
        domestic = _domestic_link(row)
        published = row.get("published") or row.get("publishedAt") or ""
        exact = all(term in fingerprint for term in qualifiers)
        # 同月内优先展示每家最新的两篇，连续更新不会占满首屏。
        month = published[:7]
        key = exact, month, row.get("source") or _host(row["url"])
        counts[key] = counts.get(key, 0) + 1
        order = exact, month, counts[key] <= 2, domestic, published
        selected.append((order, {**row, "domestic": True} if domestic else row))
    selected.sort(key=lambda pair: pair[0], reverse=True)
    return [row for _, row in selected[:MAX_ITEMS]]


def _activity_hint(row):
    return (row.get("offlineAnnouncement") or row.get("eventCandidates")
            or OFFLINE_ACTIVITY.search(f"{row['title']} {row.get('excerpt') or ''}"))


def _matches_notice(scope, record, url):
    # 已核对的公告可以按原文、时间和场馆查询，无需标题再写一遍“动画”。
    fields = ("title", "series", "excerpt", "category", "published")
    article = " ".join(str(record.get(key) or "") for key in fields)
    same_work = bool(scope.entry.get("work") and scope.entry["work"] == record.get("work"))
    labels = names(scope.entry)

    def matches(text):
        if not scope.contains_terms(text):
            return False
        return same_work or not labels or any(mentions(text, label) for label in labels)

    if same_work or record.get("archived") or record.get("offlineAnnouncement"):
        if matches(article):
            return True
    elif scope.matches(article, url):
        return True
    for event in record.get("eventCandidates") or ():
        if not isinstance(event, dict) or event.get("status") != "ready":
            continue
        details = " ".join(str(event.get(key) or "") for key in ("title", "venue", "city", "start", "end"))
        if matches(f"{record.get('title', '')} {details}"):
            return True
    return False


def with_notices(result, records, sources, *, activities=False):
    """Use direct official notices when they match the same public query."""
    registered = {source["id"]: source for source in sources}
    scope = scope_for(result["query"])
    local = []
    for record in records:
        origin = registered.get(record.get("sourceId"))
        url = _url(record.get("url"))
        if not origin or not url:
            continue
        if _host(url) != _host(origin["url"]) and url not in origin.get("articles", ()):
            continue
        if _matches_notice(scope, record, url):
            local.append({**record, "sourceTier": "official"})
    local_urls = {_article_key(row["url"]) for row in local}
    # 有些聚合源会把发布方附在标题后。只把已匹配公告的署名当作后缀。
    signed_titles = {
        name_key(row["title"] + " - " + registered[row["sourceId"]]["name"])
        for row in local if registered[row["sourceId"]].get("name")
    }
    combined = local + [row for row in result["items"]
                        if _article_key(row["url"]) not in local_urls and name_key(row["title"]) not in signed_titles]
    if activities:
        combined = [row for row in combined if _activity_hint(row)]
    selected = _select(combined, scope.terms)
    update = {"items": selected}
    if selected and result.get("error") and not result.get("providers"):
        update["error"] = "暂时连不上媒体网站，先看已收录的资讯。"
    return {**result, **update}


def _rss(scope, activities):
    query = scope.provider_query
    if activities:
        query += " (线下 OR 快闪 OR 漫展 OR 首映礼 OR 展映 OR 联动 OR 见面会)"
    return parse_rss(_read_rss(search_url(query)), scope)


def _press_source(provider, interval=1.05):
    return NewsProvider(news_domestic.PUBLISHERS[provider][0], lambda scope, _: news_domestic.read(provider, scope),
                        interval=interval, shared_activities=True, work_headlines=True)


DESK = NewsDesk((
    _press_source("chinanews"), _press_source("bjnews", interval=5.1), _press_source("filmnews", interval=2),
    NewsProvider("新浪公开转载", news_domestic.account_posts, applicable=news_domestic.account_source),
    NewsProvider("Google 新闻", _rss, supplemental=True),
))


def search(query, *, refresh=False, activities=False, desk=DESK):
    scope = scope_for(validate_query(query))
    feeds = desk.lookup(scope, activities, refresh)
    rows = _verified_work_news(scope)
    for feed in feeds.values():
        rows.extend(deepcopy(feed.rows))
    if activities:
        rows = [row for row in rows if _activity_hint(row)]
    stamp = None
    if feeds:
        age = time.monotonic() - max(feed.at for feed in feeds.values())
        stamp = (datetime.now(timezone.utc) - timedelta(seconds=age)).isoformat()
    result = {
        "query": scope.query, "subject": scope.subject, "items": _select(rows, scope.terms),
        "fetchedAt": stamp, "stale": any(feed.stale for feed in feeds.values()),
        "provider": "public-news", "source": "、".join(feeds), "providers": list(feeds),
        "official": False, "maxItems": MAX_ITEMS,
    }
    if not feeds:
        result.update(error="暂时连不上资讯来源，稍后可以重新搜索。", retryAfter=2)
    return result
