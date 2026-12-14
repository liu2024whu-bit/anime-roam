"""Public exhibition schedules. Search terms are matched locally."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from functools import partial
from hashlib import sha256
import re
from threading import Lock
from time import monotonic
from urllib.parse import urljoin
from urllib.request import HTTPRedirectHandler, Request, build_opener

from bs4 import BeautifulSoup

from .news_relevance import name_key, scope_for
from .notice_extraction import clean, date_spans


SOURCE_ID = "necc-shanghai"
URL = "https://www.neccsh.com/cecsh/exhibitioninfo/exhibitionlist.jspx"
VENUE = "国家会展中心（上海）"
HEADER = ("展览名称", "展览日期", "展馆号")
SHENZHEN_ID = "szcec-futian"
SHENZHEN_URL = "https://www.szcec.com/szcec/cn-schedule/zl/index.html"
SHENZHEN_VENUE = "深圳会展中心（福田）"
SHENZHEN_HEADER = ("序号", "展会名称", "展览时间")
WUHAN_ID = "wuhan-commerce"
WUHAN_URL = "https://sw.wuhan.gov.cn/xwdt/gzdt/"
WUHAN_ARTICLE = re.compile(re.escape(WUHAN_URL) + r"20\d{4}/t(?P<published>20\d{6})_\d+\.shtml")
WUHAN_VENUES = {
    name_key("武汉国际博览中心"): ("wuhan-expo", "武汉国际博览中心"),
    name_key("中国光谷科技会展中心"): ("wuhan-optics-expo", "中国光谷科技会展中心"),
    name_key("中国（武汉）文化博览中心"): ("wuhan-culture-expo", "中国（武汉）文化博览中心"),
    name_key("武汉客厅中国文化博览中心"): ("wuhan-culture-expo", "中国（武汉）文化博览中心"),
}
GUANGZHOU_ID = "guangzhou-exhibitions"
GUANGZHOU_URL = "https://www.mice-gz.org/"
GUANGZHOU_ARTICLE = re.compile(re.escape(GUANGZHOU_URL) + r"(?:hz/)?a/48/\d{12,20}\.html")
GUANGZHOU_VENUES = {
    name_key("保利世贸博览馆"): ("guangzhou-poly-expo", "保利世贸博览馆"),
    name_key("海珠国际会展中心"): ("guangzhou-haizhu-expo", "海珠国际会展中心"),
    name_key("灵感创新展馆"): ("guangzhou-lic-expo", "灵感创新展馆"),
}
BEIJING_ID = "beijing-performances"
BEIJING_URL = "https://whlyj.beijing.gov.cn/ggfw/wh/202009/t20200904_1997492.html"
BEIJING_HEADER = ("序号", "演出时间", "剧场名称", "剧种", "演出剧目")
BEIJING_VENUES = {
    name_key("中山公园音乐堂"): ("beijing-zhongshan-hall", "中山公园音乐堂"),
    name_key("五棵松爱乐汇艺术空间都市音乐厅"): ("beijing-wukesong-concert", "五棵松爱乐汇艺术空间都市音乐厅"),
    name_key("天坛南门剧场"): ("beijing-tiantan-theatre", "天坛南门剧场"),
}
VENUE_NAMES = dict([*WUHAN_VENUES.values(), *GUANGZHOU_VENUES.values(), *BEIJING_VENUES.values()])
RELEVANT = re.compile(r"动漫|動漫|漫画|漫畫|二次元|同人|漫展|动画|動畫|游戏|遊戲|(?<![a-z])weplay(?![a-z])|鹰角嘉年华", re.I)
OFFLINE_EXCLUDED = re.compile(r"取消|延期|线上|停办")
EDITION = re.compile(r"首届|第[〇零一二三四五六七八九十百两\d]+届")
TIME_LABEL = re.compile(r"^(?:展会|展览|活动)时间\s*[:：]\s*(.+)$")
PLACE_LABEL = re.compile(r"^(?:展会|展览|活动)地点\s*[:：]\s*(.+)$")
RANGE = re.compile(r"(20\d{2}-\d{2}-\d{2})\s*(?:-|~|至|–|—)\s*(20\d{2}-\d{2}-\d{2})")
SECTION = re.compile(r"(20\d{2})年\s*(\d{1,2})月")
MONTH_RANGE = re.compile(r"(\d{1,2})月\s*(\d{1,2})日\s*(?:-|~|至|–|—)\s*(\d{1,2})月\s*(\d{1,2})日")
TTL = 3600
RETRY_SECONDS = 120
STALE_TTL = 6 * TTL
MAX_BYTES = 1_500_000


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _read(url, timeout=6):
    request = Request(url, headers={"User-Agent": "AnimeRoam-CoursePreview/1.0", "Accept": "text/html"})
    with build_opener(_NoRedirect()).open(request, timeout=timeout) as response:
        if response.headers.get_content_type() != "text/html":
            raise ValueError("展会排期返回的格式有变")
        data = response.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("展会排期超出读取大小限制")
        return data


def _table(payload, header):
    document = BeautifulSoup(payload, "html.parser")
    for table in document.find_all("table"):
        rows = [tuple(cell.get_text(" ", strip=True)
                      for cell in row.find_all(("th", "td"), recursive=False, limit=len(header)))
                for row in table.select("tr")]
        try:
            return rows[rows.index(header) + 1:]
        except ValueError:
            continue
    raise ValueError("找不到展会排期表")


def _event(title, start, end, hall, source_id, url, prefix, checked_at, venue_id=None):
    if len(title) > 160 or not RELEVANT.search(title):
        return None
    try:
        duration = (date.fromisoformat(end) - date.fromisoformat(start)).days
    except ValueError:
        return None
    if not 0 <= duration <= 90:
        return None
    identity = f"{name_key(title)}:{start}:{end}" + (f":{venue_id}" if venue_id else "")
    identifier = prefix + sha256(identity.encode()).hexdigest()[:18]
    result = {"id": identifier, "sourceId": source_id, "url": url,
              "title": title, "eventStart": start, "eventEnd": end,
              "hall": hall[:100], "fetchedAt": checked_at}
    if venue_id:
        result["venueId"] = venue_id
    return result


def _events(rows, source_id, url, prefix, checked_at):
    events = {event["id"]: event for title, start, end, hall in rows
              if (event := _event(title, start, end, hall, source_id, url, prefix, checked_at))}
    return list(events.values())


def parse(payload, checked_at):
    rows = ((title, *period.groups(), hall)
            for title, dates, hall in (row for row in _table(payload, HEADER) if len(row) == 3)
            if hall and (period := RANGE.fullmatch(dates)))
    return _events(rows, SOURCE_ID, URL, "venue-necc-", checked_at)


def parse_shenzhen(payload, checked_at):
    section = None
    rows = []
    for row in _table(payload, SHENZHEN_HEADER):
        month = next((m for cell in row if (m := SECTION.fullmatch(cell))), None)
        if month:
            section = tuple(map(int, month.groups()))
            continue
        if not section or len(row) != 3 or not row[0].isdigit():
            continue
        _, title, dates = row
        period = MONTH_RANGE.fullmatch(dates)
        if not period:
            continue
        year, section_month = section
        start_month, start_day, end_month, end_day = map(int, period.groups())
        if start_month != section_month:
            continue
        end_year = year + (end_month < start_month)
        rows.append((title, f"{year}-{start_month:02d}-{start_day:02d}",
                     f"{end_year}-{end_month:02d}-{end_day:02d}", ""))
    if not section:
        raise ValueError("排期表缺少带年份的月份")
    return _events(rows, SHENZHEN_ID, SHENZHEN_URL, "venue-szcec-", checked_at)


def wuhan_articles(payload):
    listings, previews = set(), set()
    for anchor in BeautifulSoup(payload, "html.parser").find_all("a", href=True):
        link = urljoin(WUHAN_URL, anchor["href"])
        if not WUHAN_ARTICLE.fullmatch(link):
            continue
        listings.add(link)
        if clean(anchor.get_text()).startswith("展会预告"):
            previews.add(link)
    if not listings:
        raise ValueError("找不到武汉商务公开预告目录")
    return previews


def parse_wuhan(payload, url, checked_at):
    source = WUHAN_ARTICLE.fullmatch(url)
    article = BeautifulSoup(payload, "html.parser").select_one("#textbody .trs_editor_view")
    if not source or not article:
        raise ValueError("找不到武汉商务公开预告正文")
    year = source["published"][:4]
    blocks = [(line, bool(node.find(["strong", "b"]))) for node in article.find_all("p")
              if (line := clean(node.get_text()))]
    items, structured = [], False
    for offset, (line, _) in enumerate(blocks[:-1]):
        period = TIME_LABEL.fullmatch(line)
        place = PLACE_LABEL.fullmatch(blocks[offset + 1][0])
        if not period or not place:
            continue
        structured = True
        venue = WUHAN_VENUES.get(name_key(place[1]))
        if not venue:
            continue
        parts = []
        for title, heading in reversed(blocks[max(0, offset - 3):offset]):
            if not heading or len(title) > 120 or TIME_LABEL.fullmatch(title) or PLACE_LABEL.fullmatch(title):
                break
            parts.insert(0, title)
        # Dates in parentheses here describe registration, not the exhibition.
        spans = date_spans(period[1].split("(", 1)[0], year)
        if not parts or len(spans) != 1:
            continue
        start, end = spans[0]
        title = " ".join(parts)
        if OFFLINE_EXCLUDED.search(title):
            continue
        event = _event(title, start, end, "", WUHAN_ID, url, "venue-wuhan-", checked_at, venue[0])
        if event:
            event["published"] = source["published"]
            items.append(event)
    if not structured:
        raise ValueError("武汉商务预告未返回展期和场馆字段")
    return items


def _read_wuhan(checked_at):
    indexes = [WUHAN_URL, *[urljoin(WUHAN_URL, f"index_{page}.shtml") for page in range(1, 3)]]
    read = partial(_read, timeout=3)
    with ThreadPoolExecutor(max_workers=3) as pool:
        links = set().union(*(wuhan_articles(page) for page in pool.map(read, indexes)))
        recent = sorted(links, key=lambda url: WUHAN_ARTICLE.fullmatch(url)["published"], reverse=True)[:3]
        items = [row for url, payload in zip(recent, pool.map(read, recent))
                 for row in parse_wuhan(payload, url, checked_at)]
    records, ids, editions = [], set(), {}
    for row in items:
        if row["id"] in ids:
            continue
        ids.add(row["id"])
        name = name_key(row["title"])
        latest = editions.get(name)
        if latest and latest["published"] > row["published"]:
            latest.setdefault("previousSchedules", []).append(row)
            continue
        records.append(row)
        if EDITION.search(row["title"]):
            editions.setdefault(name, row)
    return records


def parse_guangzhou(payload, checked_at):
    document = BeautifulSoup(payload, "html.parser")
    items, structured = {}, False
    for row in document.select('[id^="month_"] li'):
        cells = row.find_all("div", recursive=False)
        if len(cells) != 3:
            continue
        link = cells[1].find("a", href=True)
        location = next((line for part in cells[1].find_all("p", recursive=False)
                         if (line := clean(part.get_text()).partition("地址:")[2].strip())), "")
        period = RANGE.fullmatch(cells[2].get_text(" ", strip=True))
        if not link or not location or not period:
            continue
        url = urljoin(GUANGZHOU_URL, link["href"])
        if not GUANGZHOU_ARTICLE.fullmatch(url):
            continue
        structured = True
        title = clean(link.get_text())
        venue = GUANGZHOU_VENUES.get(name_key(location))
        if not venue or OFFLINE_EXCLUDED.search(title):
            continue
        event = _event(title, *period.groups(), "", GUANGZHOU_ID, url, "venue-guangzhou-", checked_at, venue[0])
        if event:
            items.setdefault(event["id"], event)
    if not structured:
        raise ValueError("广州会展公开目录缺少展期或场馆")
    return list(items.values())


def parse_beijing(payload, checked_at):
    sessions = {}
    has_dated_rows = False
    for row in _table(payload, BEIJING_HEADER):
        if len(row) != 5 or not row[0].isdigit():
            continue
        _, stamp, location, _, title = row
        try:
            opening = datetime.strptime(stamp, "%Y/%m/%d %H:%M")
        except ValueError:
            continue
        has_dated_rows = True
        venue = BEIJING_VENUES.get(name_key(location))
        if venue and RELEVANT.search(title) and not OFFLINE_EXCLUDED.search(title):
            sessions.setdefault((venue[0], clean(title)), set()).add(opening)
    if not has_dated_rows:
        raise ValueError("北京公开演出表缺少分场时间")

    events = []
    for (venue, title), openings in sessions.items():
        periods = []
        for opening in sorted(openings):
            if not periods or (opening.date() - periods[-1][-1].date()).days > 1:
                periods.append([])
            periods[-1].append(opening)
        for period in periods:
            first, last = (item.date().isoformat() for item in (period[0], period[-1]))
            event = _event(title, first, last, "", BEIJING_ID, BEIJING_URL, "venue-beijing-", checked_at, venue)
            if event:
                event["sessionTimes"] = [item.isoformat(sep=" ") for item in period]
                events.append(event)
    return events


class _Feed:
    def __init__(self, source_id, url, context, parser=None, *, load=None):
        self.id = source_id
        self.url = url
        self.context = context
        self.load = load or (lambda checked_at: parser(_read(url), checked_at))
        self.cache = None
        self.retry_at = 0
        self.lock = Lock()

    def cached(self):
        value = self.cache
        return value[1] if value and monotonic() - value[0] < STALE_TTL else []

    def state(self):
        now, value = monotonic(), self.cache
        if value and now - value[0] < TTL:
            return value[1], "cached"
        if now < self.retry_at:
            return self.cached(), "unavailable"
        return None

    def read(self):
        result = self.state()
        if result is not None:
            return result
        with self.lock:
            result = self.state()
            if result is not None:
                return result
            try:
                rows = self.load(datetime.now(timezone.utc).isoformat())
            except (OSError, ValueError):
                self.retry_at = monotonic() + RETRY_SECONDS
                return self.cached(), "unavailable"
            self.cache = (monotonic(), rows)
            self.retry_at = 0
            return rows, "ok"


_feeds = (
    _Feed(SOURCE_ID, URL, f"{VENUE} 上海市 国展", parse),
    _Feed(SHENZHEN_ID, SHENZHEN_URL, f"{SHENZHEN_VENUE} 深圳市 福田", parse_shenzhen),
    _Feed(WUHAN_ID, WUHAN_URL, "武汉市", load=_read_wuhan),
    _Feed(GUANGZHOU_ID, GUANGZHOU_URL, "广州市", parse_guangzhou),
    _Feed(BEIJING_ID, BEIJING_URL, "北京市", parse_beijing),
)


def cached():
    return [row for feed in _feeds for row in feed.cached()]


def catalog():
    items, statuses = [], {}
    with ThreadPoolExecutor(max_workers=len(_feeds)) as pool:
        replies = pool.map(_Feed.read, _feeds)
        for feed, (rows, status) in zip(_feeds, replies):
            statuses[feed.id] = status
            items.extend(rows)
    ready = sum(state in {"ok", "cached"} for state in statuses.values())
    if ready == len(statuses):
        status = "ok" if "ok" in statuses.values() else "cached"
    elif ready:
        status = "partial"
    else:
        status = "unavailable"
    return {"items": items, "status": status, "bySource": statuses}


def search(query):
    scope = scope_for(query)
    key = name_key(query)
    result = catalog()
    contexts = {feed.id: feed.context for feed in _feeds}
    matches = []
    for row in result["items"]:
        title = re.sub(r"^20\d{2}\s*年?\s*", "", row["title"])
        venue = VENUE_NAMES.get(row.get("venueId"), "")
        text = f"{title} {contexts[row['sourceId']]} {venue} 动漫展 漫展 活动"
        if key and (key in name_key(row["title"]) or scope.matches(text, row["url"])):
            matches.append(row)
    return {**result, "items": matches}
