"""读取公开官方公告元数据。只抓白名单来源，不登录、不读取个人会话。"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from functools import lru_cache
from hashlib import sha256
import json
import re
from threading import Lock, Thread, Event
import unicodedata
from urllib.parse import urljoin, urlsplit, parse_qs
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

from bs4 import BeautifulSoup
from . import cn_sources, notice_extraction
from .activity_cache import latest_timestamp
from .paths import ROOT
from .refresh_timing import run_refresh_loop

CACHE = ROOT / ".cache" / "announcements.json"
ANNOUNCEMENT_SELECTION = ROOT / "data" / "announcement-selection.json"
INTERVAL = 2 * 60 * 60
TEXT_EXTRACTION_VERSION = 6
SOURCES = [
    {"id": "kimetsu", "name": "鬼灭之刃官方门户", "work": "kimetsu", "url": "https://kimetsu.com/news/", "kind": "html", "pages": 8},
    {"id": "hei", "name": "罗小黑电影官方网站", "work": "hei", "url": "https://luoxiaohei-movie.com/news/", "kind": "html", "pages": 5},
    {"id": "kimetsu-anime", "name": "鬼灭动画官方网站", "work": "kimetsu", "url": "https://kimetsu.com/anime/news/", "kind": "html", "pages": 5},
    {"id": "hei-first", "name": "罗小黑首部电影官方网站", "work": "hei", "url": "https://luoxiaohei-movie.com/1st/news/", "kind": "html", "pages": 5},
    {"id": "ufotable", "name": "ufotable 官方活动", "work": "kimetsu", "url": "https://www.ufotable.com/news/", "kind": "ufotable", "pages": 5},
    {"id": "nijigen", "name": "二次元之森 · 忍里官方", "work": "naruto", "url": "https://nijigennomori.com/en/feed/", "kind": "rss", "pages": 4},
    {"id": "naruto", "name": "火影忍者官网", "work": "naruto", "url": "https://naruto-official.com/en/news", "kind": "sitemap", "index": "https://naruto-official.com/sitemap/en/sitemap.xml", "limit": 18, "referenceArticles": ["01_1903", "01_1706"]},
    {"id": "linkclick", "name": "时光代理人官方公告（日语版）", "work": "linkclick", "url": "https://link-click.jp/news/", "kind": "html", "pages": 5},
    {"id": "aniplex", "name": "Aniplex 官方动画资讯", "work": "general", "url": "https://www.aniplex.co.jp/news/", "kind": "html", "pages": 5},
    {"id": "shanghai-culture", "name": "上海文旅 · 节庆展演", "work": "general",
     "url": "https://whlyj.sh.gov.cn/jqzy/", "kind": "culture-articles", "articles": [
         "https://www.shanghai.gov.cn/nw4411/20261001/01b3274b61d04ae98b5591390837b3e1.html",
         "https://www.shanghai.gov.cn/nw4411/20260921/ad95f07267f14baf942de0fb3918750f.html",
         "https://www.shanghai.gov.cn/nw4411/20260728/2cf7ddbf3b5f4e02a1dc328e0a598946.html",
         "https://www.shanghai.gov.cn/nw4411/20260703/29c8436b3bdf499da9d324cd7225266c.html",
     ]},
]
SOURCES.extend(cn_sources.SOURCES)
SOURCE_LANGUAGES = {
    "naruto": "en", "nijigen": "en", "kimetsu": "ja", "kimetsu-anime": "ja", "ufotable": "ja",
    "hei": "ja", "hei-first": "ja", "linkclick": "ja", "aniplex": "ja", "shanghai-culture": "zh-CN",
}
PUBLIC_HOSTS = ({urlsplit(source["url"]).hostname for source in SOURCES} |
                {urlsplit(url).hostname for source in SOURCES for url in source.get("articles", []) if url.startswith("https://")} |
                cn_sources.PUBLIC_HOSTS)
DATE = re.compile(r"(20\d{2})[.年/\-](\d{1,2})[.月/\-](\d{1,2})日?")
EVENT_WORDS = re.compile(r"イベント|開催|展覧|フェスタ|出展|参加決定|誕生祭|快闪|快閃|展会|展會|POP.?UP|collab|birthday event|limited.?time|festival|comic con", re.I)
COMICS_TITLE = re.compile(r"动漫|漫画|动画|漫展|二次元|国创|番剧")
CULTURE_ARTICLE = re.compile(r"/(?:yshd|jqzy)/(20\d{6})/[a-f0-9]{32}\.html", re.I)
LOCK = Lock()
STOP = Event()
_worker = None
_refresh_progress = None
state = {"items": [], "sources": [], "updatedAt": None, "lastAttemptAt": None,
         "refreshing": False, "intervalHours": INTERVAL // 3600, "status": "idle"}


def read_url(url: str, limit=4_000_000, *, body=None, headers=None) -> bytes:
    """使用固定白名单和有限大小读取公共页面。"""
    if urlsplit(url).hostname not in PUBLIC_HOSTS:
        raise ValueError("来源不在公开抓取白名单中")
    extra = headers or {}
    if any(name.lower() not in {'referer', 'content-type', 'x-requested-with'} for name in extra):
        raise ValueError("公开来源请求不接受认证或会话头")
    request = Request(url, data=body, headers={"User-Agent": "AnimeRoam-CoursePreview/1.0", "Accept": "text/html,application/json,application/rss+xml,application/xml", **extra})
    with urlopen(request, timeout=16) as response:
        if urlsplit(response.url).hostname not in PUBLIC_HOSTS:
            raise ValueError("来源跳转至白名单外地址")
        payload = response.read(limit + 1)
        if len(payload) > limit:
            raise ValueError("页面超过读取大小限制")
        return payload


def safe_date(year, month, day):
    try:
        return datetime(int(year), int(month), int(day)).strftime("%Y-%m-%d")
    except ValueError:
        return None


def make_item(source, title, url, published):
    return {"id": sha256(canonical(url).encode()).hexdigest()[:14], "work": source["work"], "title": title[:190], "url": url,
            "published": published, "source": source["name"], "sourceId": source["id"],
            "language": SOURCE_LANGUAGES.get(source["id"], ""),
            "isEvent": bool(EVENT_WORDS.search(title)), "eventStart": None, "eventEnd": None,
            "venue": None, "dateState": "未核定活动日期", "category": "活动" if EVENT_WORDS.search(title) else "生日" if re.search(r"birthday|バースデー|誕生",title,re.I) else "影像" if re.search(r"movie|PV|映像|上映|配信",title,re.I) else "作品资讯", "fetchedAt": datetime.now(timezone.utc).isoformat()}


def parse_html(source, body):
    soup = BeautifulSoup(body.decode("utf-8", errors="replace") if isinstance(body, bytes) else body, "html.parser")
    items = []
    seen = set()
    for anchor in soup.select('a[href*="?id="],a[href*="article_id="],a[href*="/news/article/"]'):
        link = urljoin(source["url"], anchor.get("href", ""))
        if link in seen or urlsplit(link).hostname not in PUBLIC_HOSTS:
            continue
        node = anchor if '/news/article/' in link or anchor.select_one('.p-news-article__date,.p-news__list-date') else anchor.find_parent("li") or anchor.parent
        text = unicodedata.normalize("NFKC", node.get_text("\n", strip=True))
        text = re.sub(r'(20\d{2})\s*\n\s*(\d{1,2})[.](\d{1,2})',r'\1/\2/\3',text)
        if source['kind']=='ufotable' and not re.search(r'鬼滅|鬼灭',text):continue
        date_node = node.select_one('time[datetime],.p-news-article__date,.p-news__list-date,.news_date,.news-list__date,.p-news_list__item-date,.news_list__item-date,.date')
        date_text = date_node.get('datetime') or date_node.get_text(' ', strip=True) if date_node else text
        date_text = re.sub(r'(20\d{2})\s+(\d{1,2})[.](\d{1,2})', r'\1/\2/\3', date_text)
        date = DATE.search(date_text)
        if not date:
            continue
        title_node = node.select_one(".news_title, .news_list__item-title, .p-news_list__item-title, .news-list__title, .p-news-article__title, .p-news__list-ttl, h3, h2")
        title = title_node.get_text(" ", strip=True) if title_node else " ".join(part for part in text.splitlines() if not DATE.fullmatch(part.strip()) and part.strip() not in {"アニメ", "舞台", "ゲーム", "原作"})
        title = title.strip()
        if len(title) < 4:
            continue
        seen.add(link)
        item = make_item(source, title, link, safe_date(*date.groups()))
        series = node.select_one('.p-news-article__category')
        if series:
            item['series'] = series.get_text(' ', strip=True)[:100]
        items.append(item)
    return items[:30]


def parse_rss(source, body):
    root = ET.fromstring(body)
    items = []
    for node in root.findall(".//item"):
        title = node.findtext("title", "").strip()
        if not re.search(r"NARUTO|SHINOBI|Kakashi|Obito|Naruto|忍里|ナルト", title, re.I):
            continue
        link = node.findtext("link", "")
        if urlsplit(link).hostname not in PUBLIC_HOSTS:
            continue
        from email.utils import parsedate_to_datetime
        try:
            published = parsedate_to_datetime(node.findtext("pubDate")).date().isoformat()
        except (TypeError, ValueError):
            published = None
        items.append(make_item(source, title, link, published))
    return items[:30]


def canonical(url):
    parts=urlsplit(url);query=parse_qs(parts.query);identity=(query.get('id') or query.get('article_id') or query.get('aid') or [None])[0]
    return parts.hostname+(':'+identity if identity else parts.path.rstrip('/'))


def parse_article(source, body, url):
    soup=BeautifulSoup(body.decode('utf-8', errors='replace') if isinstance(body,bytes) else body,'html.parser');title=soup.find('h1')
    title=title.get_text(' ',strip=True) if title else soup.title.get_text(' ',strip=True).split('|')[0]
    text=soup.get_text('\n',strip=True);match=re.search(r'\b(\d{2})/(\d{2})/(20\d{2})\b',text)
    published=safe_date(match[3],match[1],match[2]) if match else None
    if not published:
        meta=soup.select_one('meta[property="article:published_time"],meta[itemprop="datePublished"],time[datetime]')
        value=(meta.get('content') or meta.get('datetime') or '') if meta else ''
        published=value[:10] if re.fullmatch(r'20\d{2}-\d{2}-\d{2}', value[:10]) else None
    if source["kind"] == "culture-articles":
        article_date = re.search(r"/(20\d{2})(\d{2})(\d{2})/", urlsplit(url).path)
        if article_date:
            published = safe_date(*article_date.groups())
        title = title.split("_")[0].strip()
        item = make_item(source, title, url, published)
        item.update(language="zh-CN", isEvent=True, category="活动")
        # These selected Shanghai reports describe the edition identified by their date and title.
        return notice_extraction.enrich(item, soup, edition_year=published[:4] if published else None)
    return notice_extraction.enrich(make_item(source, title, url, published), soup)


def discover_articles(source):
    """读取官网提供的公开站点地图，按修改日期选取新文章；不猜测内部接口。"""
    namespaces={'s':'http://www.sitemaps.org/schemas/sitemap/0.9'}
    pending=[source['index']]
    records={}
    for _ in range(5):
        if not pending:
            break
        root=ET.fromstring(read_url(pending.pop(0)))
        if root.tag.endswith('sitemapindex'):
            for node in root.findall('s:sitemap', namespaces):
                url=node.findtext('s:loc', namespaces=namespaces)
                if url and urlsplit(url).hostname in PUBLIC_HOSTS and '/sitemap/en/' in url:
                    pending.append(url)
        else:
            for node in root.findall('s:url', namespaces):
                url=node.findtext('s:loc', namespaces=namespaces) or ''
                if re.fullmatch(r'https://naruto-official\.com/en/news/\d+_\d+',url):
                    records[url]=node.findtext('s:lastmod', default='', namespaces=namespaces)
    if not records:
        raise ValueError('未发现可识别的官方新文章索引')
    urls=sorted(records, key=lambda url:(records[url],int(url.rsplit('_',1)[1])), reverse=True)[:source.get('limit',18)]
    for identifier in source.get('referenceArticles',[]):
        url=source['url'].rstrip('/')+'/'+identifier
        if url not in urls:
            urls.append(url)
    return urls


def discover_culture_articles(source):
    """从公开展演列表收录动漫、漫画相关报道，控制每轮读取量。"""
    soup = BeautifulSoup(read_url(source["url"]).decode("utf-8", errors="replace"), "html.parser")
    listings, relevant = set(), {}
    for anchor in soup.find_all("a", href=True):
        url = urlsplit(urljoin(source["url"], anchor["href"]))
        match = CULTURE_ARTICLE.fullmatch(url.path)
        if url.scheme != "https" or url.netloc != "whlyj.sh.gov.cn" or not match:
            continue
        href = url._replace(query="", fragment="").geturl()
        listings.add(href)
        title = anchor.get_text(" ", strip=True) or anchor.get("title", "")
        if COMICS_TITLE.search(title):
            relevant[href] = match[1]
    if not listings:
        raise ValueError("文旅展演列表暂未读到")
    return sorted(relevant, key=relevant.get, reverse=True)[:6]


def enrich_event(item):
    """Read a bounded public article and keep its excerpt and event evidence."""
    try:
        soup = BeautifulSoup(read_url(item["url"]).decode('utf-8', errors='replace'), "html.parser")
        return notice_extraction.enrich(item, soup)
    except Exception:
        pass
    return item


def fetch_source(source):
    kind = source["kind"]
    if kind.startswith('cn-'):
        items = cn_sources.fetch_source(source, read_url, make_item)
        return [enrich_event(item) if kind in {"cn-safs", "cn-enlight"} and index < 2 else item
                for index, item in enumerate(items)]
    if kind == "culture-articles":
        discovered = discover_culture_articles(source)
        urls = list(dict.fromkeys([*discovered, *source["articles"]]))
    elif kind=='sitemap':
        urls=discover_articles(source)
    elif source['kind']=='articles':
        urls=[source['url'].rstrip('/')+'/'+article for article in source['articles']]
    elif source['kind']=='ufotable':urls=[source['url']+str(page)+'/' for page in range(1,source['pages']+1)]
    else:urls=[source['url']+('?paged='+str(page) if source['kind']=='rss' else '?p='+str(page)) for page in range(1,source.get('pages',1)+1)]
    article_feed = kind in {'articles', 'sitemap', 'culture-articles'}
    items=[];seen=set()
    for url in urls:
        try:
            body=read_url(url)
            records=[parse_article(source,body,url)] if article_feed else parse_rss(source,body) if kind=='rss' else parse_html(source,body)
            new=[item for item in records if canonical(item['url']) not in seen]
            if not new and not article_feed:break
            for item in new:seen.add(canonical(item['url']));items.append(item)
        except Exception:
            continue
    if not items:
        raise ValueError("页面未返回可识别公告，保留上次缓存")
    if kind == "culture-articles" and discovered and not any(item["url"] in discovered for item in items):
        raise ValueError("文旅新公告暂未读到，保留上次缓存")
    if not article_feed:
        detail_indices = list(dict.fromkeys([0, 1] + [i for i, item in enumerate(items) if item["isEvent"]][:4]))
        for index in detail_indices[:5]:
            if index < len(items):
                items[index] = enrich_event(items[index])
    return items


def refresh():
    with LOCK:
        if state["refreshing"]:
            return False
        state["refreshing"] = True
    return _refresh_claimed()


def _health(source, rows, *, ok, checked_at=None, updated_at=None, message):
    status = "ok" if ok else "cached" if rows else "unavailable" if checked_at else "pending"
    return {**{key: source[key] for key in ("id", "name", "url")}, "ok": ok, "status": status,
            "count": len(rows), "updatedAt": updated_at, "checkedAt": checked_at, "message": message}


def _source_summary(health, items):
    successes = sum(source["ok"] for source in health)
    if successes:
        status = "ok" if successes == len(health) else "partial"
    elif items:
        status = "cached"
    else:
        status = "unavailable" if any(source.get("checkedAt") for source in health) else "idle"
    return {"sources": health, "updatedAt": latest_timestamp(row.get("updatedAt") for row in health), "status": status}


def _restore_health():
    sources = state.get("sources")
    previous = {row["id"]: row for row in sources if isinstance(row, dict) and "id" in row} if isinstance(sources, list) else {}
    health = []
    for source in SOURCES:
        prior = previous.get(source["id"], {})
        rows = [item for item in state["items"] if item.get("sourceId") == source["id"]]
        checked_at = prior.get("checkedAt") or (state.get("lastAttemptAt") if prior else None)
        updated_at = latest_timestamp([prior.get("updatedAt"), *(row.get("fetchedAt") for row in rows)])
        health.append(_health(source, rows, ok=prior.get("ok") is True, checked_at=checked_at,
                              updated_at=updated_at, message=prior.get("message") or "等待检查"))
    state.update(_source_summary(health, state["items"]))


def _refresh_claimed():
    global _refresh_progress
    with LOCK:
        state["lastAttemptAt"] = datetime.now(timezone.utc).isoformat()
        previous = list(state["items"])
        previous_health = {row["id"]: row for row in state["sources"]}
    items, health = [], []
    messages = {
        "sitemap": "已检查官方索引",
        "culture-articles": "已检查上海文旅展演列表",
        "cn-sina": "已读取官方账号公开转载",
        "cn-hyrz": "已读取官方游戏资讯",
    }
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            pending = {pool.submit(fetch_source, source): source for source in SOURCES}
            for future in as_completed(pending):
                source = pending[future]
                checked_at = datetime.now(timezone.utc).isoformat()
                try:
                    records = future.result()
                    if not records:
                        raise ValueError("本轮没有读到公告")
                    items.extend(records)
                    health.append(_health(source, records, ok=True, checked_at=checked_at, updated_at=checked_at,
                                          message=messages.get(source["kind"], "已读取公开资讯")))
                except Exception:
                    cached = [item for item in previous if item["sourceId"] == source["id"]]
                    items.extend(cached)
                    prior = previous_health.get(source["id"], {})
                    updated_at = latest_timestamp([prior.get("updatedAt"), *(row.get("fetchedAt") for row in cached)])
                    health.append(_health(source, cached, ok=False, checked_at=checked_at, updated_at=updated_at,
                                          message="本轮未能更新，保留已收录公告" if cached else "本轮未能读取公告"))
                with LOCK:
                    _refresh_progress = .94 * len(health) / len(SOURCES)
        prior = {canonical(item["url"]): item for item in previous}
        unique={}
        for item in items:
            key=canonical(item['url'])
            cached = prior.get(key, {})
            if "eventCandidates" not in item and "eventCandidates" in cached and item["title"] == cached["title"]:
                item = {**item, **{field: cached[field] for field in ("excerpt", "image", "eventCandidates", "eventStart", "eventEnd", "venue", "city", "dateState") if field in cached}}
            best = unique.get(key)
            if best is None or (bool(item.get("eventCandidates")), bool(item.get("excerpt"))) > (bool(best.get("eventCandidates")), bool(best.get("excerpt"))):
                unique[key] = item
        items = sorted((dict(item) for item in unique.values()), key=lambda item: item.get("published") or "", reverse=True)
        notice_extraction.publish_keywords(items)
        with LOCK:
            by_id = {row["id"]: row for row in health}
            ordered_health = [by_id[source["id"]] for source in SOURCES]
            state.update(items=items, **_source_summary(ordered_health, items),
                         intervalHours=INTERVAL // 3600, textExtractionVersion=TEXT_EXTRACTION_VERSION)
            _refresh_progress = .97
            saved = {**state, "refreshing": False}
        try:
            CACHE.parent.mkdir(exist_ok=True)
            temp = CACHE.with_suffix(".tmp")
            temp.write_text(json.dumps(saved, ensure_ascii=False, indent=2), encoding="utf-8")
            temp.replace(CACHE)
        except OSError:
            pass
    finally:
        with LOCK:
            state["refreshing"] = False
            _refresh_progress = None
    return True


@lru_cache(maxsize=1)
def _selected_notices():
    try:
        rows = json.loads(ANNOUNCEMENT_SELECTION.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    sources = {source["id"]: source for source in SOURCES}
    items = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or not all(isinstance(row.get(key), str) for key in
               ("sourceId", "url", "title", "published", "category", "summary")):
            continue
        source = sources.get(row["sourceId"])
        try:
            link = urlsplit(row["url"])
        except ValueError:
            continue
        if not source or link.scheme != "https" or link.hostname not in PUBLIC_HOSTS or link.username is not None:
            continue
        item = make_item(source, row["title"], row["url"], row["published"])
        item.pop("fetchedAt")
        item.update(excerpt=row["summary"], category=row["category"], archived=True,
                    isEvent=row["category"] == "活动")
        if candidate_rows := row.get("eventCandidates"):
            item["eventCandidates"] = candidate_rows
        items.append(item)
    return sorted(items, key=lambda item: item["published"], reverse=True)


def _with_selected_events(items, selected):
    verified = {notice["id"]: notice["eventCandidates"] for notice in selected if notice.get("eventCandidates")}
    return [
        {**notice, "eventCandidates": verified[notice["id"]]}
        if not notice.get("eventCandidates") and notice.get("id") in verified else notice
        for notice in items
    ]


def snapshot(*, include_items=True):
    selected = _selected_notices() if include_items else ()
    with LOCK:
        value = dict(state)
        if include_items:
            if items := state["items"]:
                value["items"] = _with_selected_events(items, selected)
            elif selected:
                value.update(items=selected, selection=True)
        else:
            value.pop("items", None)
        return json.loads(json.dumps(value))


def refresh_status():
    with LOCK:
        status = {key: state.get(key) for key in ("refreshing", "status", "lastAttemptAt", "updatedAt")}
        return {**status, "progress": _refresh_progress}


def activity_records():
    """Use the same evidence-backed rows in the activity catalog and in the news UI."""
    selected = _selected_notices()
    with LOCK:
        items = _with_selected_events(state["items"], selected) if state["items"] else selected
        return [
            {**row, "source": item["url"], "sourceName": item["source"], "fetchedAt": item.get("fetchedAt")}
            for item in items for row in item.get("eventCandidates", [])
            if row.get("status") == "ready"
        ]


def start_refresh():
    with LOCK:
        if state["refreshing"]:
            return False
        state["refreshing"] = True
    try:
        Thread(target=_refresh_claimed, name="public-announcements-refresh", daemon=True).start()
    except RuntimeError:
        with LOCK:
            state["refreshing"] = False
        raise
    return True


def start():
    global _worker
    with LOCK:
        if _worker is not None and _worker.is_alive():
            return
        try:
            cached = json.loads(CACHE.read_text(encoding="utf-8"))
            if isinstance(cached, dict) and isinstance(cached.get("items"), list):
                state.update(cached)
                if cached.get("textExtractionVersion") != TEXT_EXTRACTION_VERSION:
                    names = {source["id"]: source["name"] for source in SOURCES}
                    for item in state["items"]:
                        source = item.get("sourceId")
                        if source in names:
                            item["source"] = names[source]
                        if not item.get("language"):
                            item["language"] = SOURCE_LANGUAGES.get(source, "")
                        excerpt = item.get("excerpt")
                        if excerpt and notice_extraction.NOTICE_BOILERPLATE.search(notice_extraction.clean(excerpt)):
                            item.pop("excerpt", None)
                notice_extraction.publish_keywords(state["items"])
        except (OSError, ValueError):
            pass
        state.update(refreshing=False, intervalHours=INTERVAL // 3600)
        _restore_health()
        upgrade = bool(state["items"]) and state.get("textExtractionVersion") != TEXT_EXTRACTION_VERSION
        STOP.clear()

        def worker():
            if upgrade and not STOP.is_set():
                refresh()
            run_refresh_loop(STOP, LOCK, state, INTERVAL, refresh)

        _worker = Thread(target=worker, name="public-announcements", daemon=True)
        _worker.start()
