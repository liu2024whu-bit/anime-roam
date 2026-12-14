"""Extract dated venue records from public announcements without guessing missing fields."""
from __future__ import annotations

from collections import Counter
from datetime import date
from hashlib import sha256
from math import log
import re
import unicodedata
from urllib.parse import urljoin, urlsplit


ARTICLE = (
    ".Article_content .trout-region-content", ".Article_content", ".event_detail",
    ".news_text", ".entry-content", ".news-body", ".news_article", ".p-news_detail",
    ".article-content", ".news_detail", "main .blocks .c-gallery", "article", "main",
)
VENUES = (
    ("上海市", "中国", "国家会展中心（上海）", ("上海国家会展中心", "国家会展中心(上海)")),
    ("上海市", "中国", "上海新国际博览中心", ("上海新国际博览中心",)),
    ("上海市", "中国", "上海世博展览馆", ("上海世博展览馆",)),
    ("上海市", "中国", "上海新世界城", ("上海新世界城", "新世界城", "FUN肆街区")),
    ("上海市", "中国", "上海静安嘉里中心", ("上海静安嘉里中心", "静安嘉里中心")),
    ("上海市", "中国", "上海苏河湾万象天地", ("上海苏河湾万象天地", "苏河湾万象天地")),
    ("上海市", "中国", "上海杨浦复兴岛", ("上海杨浦复兴岛", "杨浦复兴岛")),
    ("杭州市", "中国", "杭州白马湖国际会展中心", ("杭州白马湖国际会展中心", "白马湖国际会展中心")),
    ("广州市", "中国", "广州保利世贸博览馆", ("广州保利世贸博览馆", "保利世贸博览馆")),
    ("广州市", "中国", "北京路天河城B区", ("北京路天河城B区", "北京路天河城 B 区")),
    ("千叶市", "日本", "幕张国际展览中心", ("幕張メッセ", "幕张国际展览中心", "Makuhari Messe")),
    ("淡路市", "日本", "二次元之森", ("ニジゲンノモリ", "二次元之森", "Nijigen no Mori")),
)
DATE_FIELD = r"活动时间|举办时间|举办日期|演出日期|演出时间|展期|会期|開催期間|開催日時|開催日|公演日時|公演日|event dates?|event period|implementation period|schedule|period|date"
PLACE_FIELD = r"活动地点|活动场馆|举办地点|演出地点|场馆|会场|開催場所|会場|実施場所|event location|venue|location|place"
CITY_FIELD = r"活动城市|举办城市|城市|開催都市|city"
TIME_FIELD = r"入场时间|开放时间|入場時間|開場時間|admission|opening hours|opening time"
TRANSPORT_FIELD = r"交通方式|交通指引|交通|アクセス|getting there|access|transport"
FIELD = re.compile(rf"^(?:[■●◆【\[\s]*)(?P<key>{DATE_FIELD}|{PLACE_FIELD}|{CITY_FIELD}|{TIME_FIELD}|{TRANSPORT_FIELD})(?:[】\]]?\s*[:：]\s*(?P<value>.*)|[】\]]?\s*$)", re.I)
EVENT = re.compile(r"活动|活動|快闪|快閃|漫展|动漫节|嘉年华|巡展|展会|特展|音乐会|公演|展覧|出展|開催|フェスタ|イベント|pop[ -]?up|festival|event|exhibition|bilibili\s*world|chinajoy", re.I)
EVENT_ACTION = re.compile(r"举办|举行|展出|展览|落地|开展|亮相|登陆|開催|出展|takes place|will be held", re.I)
NON_EVENT = re.compile(r"开票|售票|预售|受付期間|販売期間|抽選|予約期間|附送|配信|上线|上線|网上|线上|オンライン|online only", re.I)
UNSETTLED = re.compile(r"(?:延期|取消|停办|停辦|中止|開催見送り|postponed|cancelled|canceled)", re.I)
RELATIVE_DATE = re.compile(r"即日[起から]*|至今|另行通知|starting today|from today", re.I)
WEEKDAY = re.compile(r"\s*\((?:周|星期)?(?:[月火水木金土日一二三四五六天](?:祝)?|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon\.?|Tue\.?|Wed\.?|Thu\.?|Fri\.?|Sat\.?|Sun\.?)\)", re.I)
NUMBER_DATE = re.compile(
    r"(?<![\d:])(?:(?P<year>20\d{2})\s*[年./-]\s*)?"
    r"(?P<month>\d{1,2})\s*[月./-]\s*(?P<day>\d{1,2})\s*日?"
    r"(?:\s*(?:至|到|[〜~–—-])\s*(?:(?P<end_year>20\d{2})\s*[年./-]\s*)?"
    r"(?:(?P<end_month>\d{1,2})\s*[月./-]\s*)?(?P<end_day>\d{1,2})\s*日?)?(?!\d)"
)
MONTHS = "January February March April May June July August September October November December".split()
MONTH_NUMBER = {name.lower(): index for index, name in enumerate(MONTHS, 1)}
MONTH = "|".join(MONTHS)
ENGLISH_DATE = re.compile(
    rf"\b(?P<month>{MONTH})\s+(?P<day>\d{{1,2}})(?:st|nd|rd|th)?"
    rf"(?:\s*(?:to|through|[~–—-])\s*(?:(?P<end_month>{MONTH})\s+)?(?P<end_day>\d{{1,2}})(?:st|nd|rd|th)?)?"
    r"\s*,?\s*(?P<year>20\d{2})\b", re.I,
)
TERMS = (
    ("火影忍者", r"火影忍者|NARUTO|ナルト"), ("鬼灭之刃", r"鬼灭之刃|鬼滅の刃"),
    ("罗小黑战记", r"罗小黑|羅小黒|羅小黑|Luoxiaohei"),
    ("时光代理人", r"时光代理人|時光代理人|LINK\s*CLICK"),
    ("卡卡西", r"卡卡西|Kakashi|カカシ"), ("带土", r"带土|Obito|オビト"),
    ("富冈义勇", r"富冈义勇|冨岡義勇|Giyu"), ("Jump Festa", r"Jump\s*Festa|ジャンプフェスタ"),
    ("Bilibili World", r"Bilibili\s*World|哔哩哔哩上海国际数字娱乐动漫文化博览会"),
    ("ChinaJoy", r"ChinaJoy|中国国际数码互动娱乐展览会"),
    ("快闪", r"快闪|快閃|ポップアップ|pop[ -]?up"), ("展览", r"展览|展覧|特展|exhibition"),
    ("同人", r"同人|オンリー"), ("音乐会", r"音乐会|音楽会|コンサート|concert"),
    ("观影", r"观影|上映|首映|screening"), ("预告", r"预告|予告|trailer|\bPV\b"),
    ("周年", r"周年|anniversary"), ("联名", r"联名|聯名|コラボ|collaboration"),
    ("周边", r"周边|グッズ|merchandise"), ("生日", r"生日|誕生日|birthday"),
    ("中国国际动漫节", r"中国国际动漫节"), ("忍里", r"忍里|SHINOBI[ -]ZATO|Shinobi Village"),
    ("海报", r"海报|キービジュアル|poster"), ("限定放映", r"応援上映|限定放映"),
)
TOPIC_PATTERNS = [(name, re.compile(pattern, re.I)) for name, pattern in TERMS]
NOTICE_BOILERPLATE = re.compile(
    r"^[\s・•※*]*(?:please be aware that some news articles contain machine.translated"
    r"|(?:this site includes|some news articles contain) machine.translated"
    r"|unless otherwise specified,? all dates and times are displayed in Japan"
    r"|(?:本サイト|当サイト)の.{0,23}機械翻訳"
    r"|(?:部分|本网站的部分)(?:新闻|资讯)(?:文章|内容)?.{0,12}机器翻译)",
    re.I,
)
CJK_LETTER = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]")


def clean(value):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", str(value or ""))).strip()


def public_excerpt(value, limit=115):
    text = clean(value)
    if (len(text) < 28 and len(CJK_LETTER.findall(text)) < 14) or FIELD.match(text) or NOTICE_BOILERPLATE.search(text):
        return ""
    if len(text) <= limit:
        return text
    lead = text[:limit].rstrip()
    if re.search(r"[a-zA-Z]\Z", lead) and text[limit].isascii() and text[limit].isalpha():
        complete = lead.rpartition(" ")[0]
        if len(complete) >= limit - 24:
            lead = complete
    return lead.rstrip(" ,;，、；") + "…"


def article_blocks(soup):
    """Use paragraph and heading boundaries from article bodies, not page navigation."""
    article = next((node for selector in ARTICLE if (node := soup.select_one(selector))), None)
    if article is None:
        return []
    for node in article.select("script,style,header,footer,nav,iframe,noscript"):
        node.decompose()
    for br in article.find_all("br"):
        br.replace_with("\n")
    tags = ("p", "div", "li", "h2", "h3", "h4", "h5", "dt", "dd", "td")
    nodes = [node for node in article.find_all(tags) if not node.find(tags)] or [article]
    return [(text, node.name in ("h2", "h3", "h4", "h5") or bool(node.find(["b", "strong"])) and len(text) <= 92)
            for node in nodes for line in node.get_text().splitlines() if (text := clean(line)) and len(text) <= 2500][:160]


def image_source(soup, url):
    meta = soup.select_one('meta[property="og:image"],meta[name="twitter:image"]')
    if not meta or not meta.get("content"):
        return ""
    candidate = urljoin(url, meta["content"])
    parts = urlsplit(candidate)
    if parts.scheme != "https" or parts.hostname != urlsplit(url).hostname or parts.query or parts.fragment:
        return ""
    if re.search(r"(?:logo|default|placeholder|common|favicon|ogp|ogimg|noimage)", parts.path, re.I):
        return ""
    return candidate[:360] if re.search(r"\.(?:png|jpe?g|webp)$", parts.path, re.I) else ""


def date_spans(text, edition_year=None):
    text = WEEKDAY.sub("", clean(text))
    if RELATIVE_DATE.search(text):
        return []
    intervals = []
    for pattern in (NUMBER_DATE, ENGLISH_DATE):
        for date_match in pattern.finditer(text):
            fields = date_match.groupdict()
            if not fields.get("end_day") and re.match(r"\s*(?:至|到|[〜~–—-])", text[date_match.end():]):
                continue
            year = fields.get("year") or edition_year
            if not year:
                continue
            raw_month = fields["month"]
            month = int(raw_month) if raw_month.isdigit() else MONTH_NUMBER[raw_month.lower()]
            last = fields.get("end_month")
            end_month = (int(last) if last.isdigit() else MONTH_NUMBER[last.lower()]) if last else month
            try:
                start = date(int(year), month, int(fields["day"]))
                end = date(int(fields.get("end_year") or year), end_month, int(fields.get("end_day") or fields["day"]))
            except ValueError:
                continue
            if start <= end and (end - start).days <= 366:
                intervals.append((start.isoformat(), end.isoformat()))
    return list(dict.fromkeys(intervals))


def venues(text):
    return [(city, country, name) for city, country, name, aliases in VENUES
            if any(alias.casefold() in text.casefold() for alias in aliases)]


def _field(key, choices):
    return re.fullmatch(choices, key, re.I) is not None


def _sections(item, blocks):
    title = item["title"]
    fields = []
    waiting = None
    for text, heading in blocks:
        label = FIELD.match(text)
        if label:
            key = label["key"]
            value = label["value"]
            if value:
                fields.append((key, value, text))
            waiting = None if value else (key, text)
        elif waiting:
            key, label_text = waiting
            fields.append((key, text, label_text + " " + text))
            waiting = None
        elif heading and (EVENT.search(text) or re.fullmatch(r"[\u4e00-\u9fff]{2,8}站", text)):
            if fields:
                yield title, fields
            title = re.sub(r"\s+(?:Overview|概要)$", "", text, flags=re.I)
            fields = []
        else:
            fields.append(("", text, text))
    if fields:
        yield title, fields


def _entry(item, title, interval, location, date_evidence, place_evidence, extras=(), reason=""):
    start, end = interval or ("", "")
    city, country, venue = location or ("", "", "")
    identity = "|".join((item["id"], title, start, end, city, venue))
    key = "notice-" + sha256(identity.encode("utf-8")).hexdigest()[:18]
    evidence = [("举办日期", date_evidence), ("场馆", place_evidence), *extras]
    return {"id": key, "title": title[:150], "work": item["work"],
            "announcementId": item["id"], "city": city, "country": country, "venue": venue,
            "start": start, "end": end, "status": "pending" if reason else "ready", "reason": reason,
            "evidence": [{"field": field, "text": text[:150]} for field, text in evidence if text]}


def _event_title(text, fallback):
    for match in re.finditer(r"[《“「]([^》”」]{2,95})[》”」](?:\s*((?:限定|线下)?(?:主题)?快闪))?", text):
        name = match[1]
        if EVENT.search(name) or re.search(r"CHIIKAWA|RED LAND", name, re.I):
            return name + (f" · {match[2]}" if match[2] else "")
    if "RED LAND" in fallback.upper():
        return "RED LAND 次元乐园"
    if "CHINAJOY" in fallback.upper():
        return "ChinaJoy"
    return fallback


def extract_events(item, blocks, edition_year=None):
    if not blocks or not item.get("isEvent"):
        return []
    result = {}
    for title, fields in _sections(item, blocks):
        time_fields = [(value, text) for key, value, text in fields if _field(key, DATE_FIELD)]
        place_fields = [(value, text) for key, value, text in fields if _field(key, PLACE_FIELD)]
        cities = [value for key, value, _ in fields if _field(key, CITY_FIELD) and re.fullmatch(r"[\u4e00-\u9fff]{2,10}市", value)]
        extras = [("入场时间" if _field(key, TIME_FIELD) else "交通", text) for key, _, text in fields
                  if _field(key, TIME_FIELD) or _field(key, TRANSPORT_FIELD)][:3]
        year = edition_year or (match[0] if (match := re.search(r"(?<!\d)(20\d{2})(?=年|\s|$)", title)) else None)
        suspended = bool(UNSETTLED.search(item["title"]) or UNSETTLED.search(title))
        intervals = [(span, text) for value, text in time_fields if not NON_EVENT.search(value)
                     for span in date_spans(value, year)]
        locations = [(location, text) for value, text in place_fields for location in venues(value)]
        if len(cities) == 1 and len(place_fields) == 1 and not locations:
            value, text = place_fields[0]
            if 3 <= len(value) <= 85 and re.search(r"中心|馆|館|剧场|劇場|商场|广场|公园|展厅|书店|场馆", value) and not re.search(r"待定|另行|或|[、/；]", value):
                locations = [((cities[0], "中国", value), text)]
        locations = list({location: (location, text) for location, text in locations}.values())
        if len({value for value, _ in place_fields}) > 1:
            locations = []
        if len(locations) == 1 and cities and locations[0][0][0] not in cities:
            locations = []
        if time_fields or place_fields:
            reason = "公告涉及取消或改期" if suspended else "日期或场馆需要核对" if not intervals or len(locations) != 1 else ""
            where, venue_text = locations[0] if len(locations) == 1 else (None, place_fields[0][1] if place_fields else "")
            for interval, time_text in (intervals or [(None, time_fields[0][1] if time_fields else "")]):
                row = _entry(item, title, interval, where, time_text, venue_text, extras, reason)
                result[row["id"]] = row
        elif not suspended and EVENT.search(title):
            for key, value, _ in fields:
                if key or not EVENT_ACTION.search(value):
                    continue
                for sentence in re.split(r"[。!?！？]", value):
                    if NON_EVENT.search(sentence) or UNSETTLED.search(sentence):
                        continue
                    where = venues(sentence)
                    when = date_spans(sentence, year)
                    if len(where) == 1 and EVENT_ACTION.search(sentence):
                        event_title = _event_title(sentence, title)
                        if len(when) == 1:
                            row = _entry(item, event_title, when[0], where[0], sentence, "", extras)
                        elif RELATIVE_DATE.search(sentence):
                            row = _entry(item, event_title, None, where[0], sentence, "", extras, "原文使用相对日期，起止日期待核")
                        else:
                            continue
                        result[row["id"]] = row
    return list(result.values())[:12]


def enrich(item, soup, *, edition_year=None):
    blocks = article_blocks(soup)
    excerpt = next((lead for text, heading in blocks
                    if not heading and text != item["title"] and (lead := public_excerpt(text))), "")
    if excerpt:
        item["excerpt"] = excerpt
    else:
        item.pop("excerpt", None)
    if thumbnail := image_source(soup, item["url"]):
        item["image"] = thumbnail
    item["eventCandidates"] = extract_events(item, blocks, edition_year)
    ready = [row for row in item["eventCandidates"] if row["status"] == "ready"]
    if len(ready) == 1:
        item.update(eventStart=ready[0]["start"], eventEnd=ready[0]["end"], venue=ready[0]["venue"],
                    city=ready[0]["city"], dateState="原文列明日期和场馆")
    return item


def publish_keywords(items):
    """Rank matched anime phrases with TF–IDF over the current announcement snapshot."""
    documents = []
    frequencies = Counter()
    for item in items:
        title = str(item.get("title", ""))
        detail = " ".join(str(item.get(field, "") or "") for field in ("excerpt", "series"))
        counts = {name: 2 * len(pattern.findall(title)) + len(pattern.findall(detail)) for name, pattern in TOPIC_PATTERNS}
        counts = {name: count for name, count in counts.items() if count}
        frequencies.update(counts.keys())
        documents.append(counts)
    for item, counts in zip(items, documents):
        item["keywords"] = sorted(counts, key=lambda name: (-counts[name] * (1 + log((1 + len(items)) / (1 + frequencies[name]))), name))[:4]
