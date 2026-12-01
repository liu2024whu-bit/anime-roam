"""中文公开来源的短元数据适配；网络限制与缓存由主 crawler 负责。"""
from __future__ import annotations

from datetime import datetime, timedelta
import json
import re
import unicodedata
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit

from bs4 import BeautifulSoup


PUBLIC_HOSTS = {
    "www.sina.cn", "www.ani-sh.com", "www.ewang.com",
    "apps.game.qq.com", "hyrz.qq.com",
}

SOURCES = [
    {"id": "cn-hei-sina", "name": "罗小黑CAT · 官方账号公开转载（新浪）",
     "work": "hei", "url": "https://www.sina.cn/media/2019071187",
     "kind": "cn-sina", "uid": "2019071187", "author": "罗小黑CAT", "limit": 8},
    {"id": "cn-linkclick-sina", "name": "时光代理人官方 · 官方账号公开转载（新浪）",
     "work": "linkclick", "url": "https://www.sina.cn/media/7405254778",
     "kind": "cn-sina", "uid": "7405254778", "author": "时光代理人官方", "limit": 8},
    {"id": "cn-btth-sina", "name": "斗破苍穹动画官方 · 官方账号公开转载（新浪）",
     "work": "btth", "url": "https://www.sina.cn/media/5898310988",
     "kind": "cn-sina", "uid": "5898310988", "author": "斗破苍穹动画官方", "limit": 14},
    {"id": "cn-safs", "name": "上海美术电影制片厂 · 官方新闻",
     "work": "general", "url": "https://www.ani-sh.com/news.html", "kind": "cn-safs", "limit": 8},
    {"id": "cn-enlight", "name": "光线传媒 · 官方电影资讯",
     "work": "general", "url": "https://www.ewang.com/news/lists/", "kind": "cn-enlight", "limit": 6},
    {"id": "cn-hyrz-game", "name": "火影忍者手游 · 官方游戏资讯",
     "work": "naruto", "url": "https://hyrz.qq.com/web202003/newsList.html",
     "kind": "cn-hyrz", "limit": 3},
]

_SINA_AUTHORS = {source["uid"]: source["author"] for source in SOURCES if source["kind"] == "cn-sina"}
_SINA_TOPICS = {
    "hei": ("罗小黑战记", r"罗小黑|羅小黑|小黑|蓝溪镇|藍溪鎮|君清篇|众生之门|眾生之門|番外|第[一二三四五六七八九十百\d]+[集话話]"),
    "linkclick": ("时光代理人", r"时光代理人|時光代理人|Link\s*Click|程小时|程小時|陆光|陸光|乔苓|喬苓|英都篇|照相馆|照相館"),
    "btth": ("斗破苍穹", r"斗破苍穹|鬥破蒼穹|双帝之战|雙帝之戰|萧炎|蕭炎"),
}
_OFFLINE = re.compile(r"线下(?:打卡|活动|联动|观影|展映)|快闪|观影会|见面会|首映礼|主题店|漫展|公演")
_DATE = re.compile(r"\b(20\d{2})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?\b")
_SOCIAL_TOPIC = re.compile(r"#[^#\n]{1,100}#")
_URL = re.compile(r"https?://\S+")
_SUBSTANTIVE = re.compile(
    r"更新|开播|開播|上线|上線|播出|首映|定档|定檔|预告|預告|PV|MV|"
    r"影像|特辑|特輯|番外|第[一二三四五六七八九十百零〇\d]+[集话話期]|"
    r"歌曲|专辑|專輯|主题曲|主題曲|发布|發佈|公開|公开|配音|周年|生日|"
    r"获奖|獲獎|荣获|榮獲|入围|入圍|优秀|優秀|案例|征集|徵集|企划|企劃|"
    r"巡演|公演|演唱会|演唱會|音乐会|音樂會|漫画|漫畫", re.I)
_PROMO = re.compile(r"抽奖|抽獎|抽[\d一二三四五六七八九十]+位|转发.{0,8}(?:送|抽)|轉發.{0,8}(?:送|抽)")
_COMPANY_ONLY = re.compile(
    r"招聘|校招|人才引进|人才引進|诚邀.{0,8}加入|誠邀.{0,8}加入|社会责任报告|社會責任報告|"
    r"股东大会|股東大會|董事会|董事會|年度报告|年度報告|半年报|半年報|财务|財務|"
    r"审计|審計|党建|黨建|党支部|黨支部|党课|黨課|读书会|讀書會|员工大会|員工大會")
_KNOWN_ANIMATION = (
    "星游记", "大鱼海棠", "深海", "哪吒之魔童", "哪吒2", "姜子牙", "大护法", "妙先生", "小倩",
    "昨日青空", "俑之城", "冲出地球", "茶啊二中", "罗小黑", "燃比娃", "中国奇谭", "浪浪山",
    "大闹天宫", "天书奇谭", "葫芦兄弟", "黑猫警长", "宝莲灯", "小蝌蚪找妈妈",
    "长安三万里", "白蛇：缘起", "白蛇:缘起", "青蛇劫起", "白蛇：浮生", "白蛇:浮生",
    "喜羊羊", "熊出没", "灵笼", "秦时明月", "吞噬星空", "牧神记",
)
_ENLIGHT_PUBLISHERS = {"光线影业", "光线传媒", "光线动画", "彩条屋影业", "彩条屋", "光线娱乐", "光线"}
_LIST_API = "https://apps.game.qq.com/wmp/v3.1/"
_DETAIL_API = "https://apps.game.qq.com/wmp/v3.1/public/searchNews.php"


def _text(body):
    return body.decode("utf-8-sig", errors="replace") if isinstance(body, bytes) else str(body).lstrip("\ufeff")


def _clean(value):
    value = unicodedata.normalize("NFKC", str(value or ""))
    return re.sub(r"\s+", " ", re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", value)).strip()


def _stamp(value):
    match = _DATE.search(str(value or ""))
    if not match:
        return None
    parts = [int(part or 0) for part in match.groups()]
    try:
        return datetime(*parts)
    except ValueError:
        return None


def _identifier(value):
    value = str(value or "")
    return value if re.fullmatch(r"[1-9]\d{0,21}", value) else None


def _limit(source, maximum=8):
    return max(1, min(maximum, int(source.get("limit", maximum))))


def _category(title):
    if re.search(r"生日|诞辰|誕辰|生誕", title):
        return "生日"
    if re.search(r"预告|預告|PV|MV|影像|特辑|特輯|主题曲|主題曲|歌曲|开播|開播|上映", title, re.I):
        return "影像"
    return "作品资讯"


def _metadata(source, make_item, title, url, stamp, *, category=None, title_kind="headline", **extra):
    """覆盖通用事件猜测；这里没有经过场馆核验的线下活动。"""
    item = make_item(source, title[:190], url, stamp.date().isoformat())
    item.update(category=category or _category(title), titleKind=title_kind, language="zh-CN",
                isEvent=False, eventStart=None, eventEnd=None, venue=None,
                dateState="资讯发布日期；未核定线下活动")
    item.update(extra)
    return item


def _series(title):
    match = re.search(r"《([^》]{1,60})》", title)
    return match.group(1) if match else None


def _animation(title, *, animation_studio=False, category=""):
    if _COMPANY_ONLY.search(title):
        return False
    if re.search(r"动画|動畫|动漫|動漫|国漫|國漫", title):
        return True
    if any(work in title for work in _KNOWN_ANIMATION):
        return True
    if category == "news_cartoon":
        return True
    return bool(animation_studio and _series(title) and _SUBSTANTIVE.search(title))


def _excerpt(value):
    # 摘取原句，不改写为新的新闻标题；链接、话题标签和抽奖尾句不进入标题。
    value = _URL.sub("", _SOCIAL_TOPIC.sub(" ", value))
    value = re.split(r"关注并转发|關注並轉發|转发本条微博|轉發本條微博", value, 1)[0]
    value = _PROMO.split(value, 1)[0]
    value = _clean(value).strip(" :：;；、|·")
    return value[:80].rstrip() + ("…" if len(value) > 80 else "")


def _sina(source, read_url, make_item):
    uid = str(source.get("uid", ""))
    if _SINA_AUTHORS.get(uid) != source.get("author"):
        raise ValueError("中文账号来源不在已核验白名单内")
    series, signals = _SINA_TOPICS[source["work"]]
    soup = BeautifulSoup(_text(read_url(source["url"])), "html.parser")
    candidates = []
    for card in soup.select("a.post-link"):
        author, time, content = card.select_one(".uname"), card.select_one(".time"), card.select_one(".post-text")
        if not author or _clean(author.get_text()) != source["author"] or not time or not content:
            continue
        if content.find_parent(class_="post-repost"):
            continue
        stamp = _stamp(time.get_text(" ", strip=True))
        link = urlsplit(urljoin(source["url"], card.get("href", "")))
        post = re.fullmatch(r"/news/detail/(\d{12,22})\.html", link.path)
        if not stamp or link.scheme != "https" or link.hostname != "www.sina.cn" or not post:
            continue
        text = _clean(content.get_text(" ", strip=True))
        offline = bool(_OFFLINE.search(text))
        if not re.search(signals, text, re.I) or not (offline or _SUBSTANTIVE.search(text)):
            continue
        if _COMPANY_ONLY.search(text):
            continue
        if not offline and _PROMO.search(text) and not re.search(
                r"更新|开播|開播|上线|上線|预告|預告|PV|MV|发布|發佈|公开|公開|番外", text, re.I):
            continue
        title = _excerpt(text)
        if len(title) < 6:
            continue
        url = "https://www.sina.cn" + link.path
        item = _metadata(source, make_item, title, url, stamp, title_kind="excerpt",
                         category="活动公告" if offline else None, offlineAnnouncement=offline,
                         sourceType="official-social-reprint", originalUrl=f"https://weibo.com/{uid}/{post[1]}",
                         series=series)
        candidates.append((stamp, item))
    if not candidates:
        return []
    # 置顶内容可能多年前发布；窗口相对本页最新发文，不用当前年份补造日期。
    cutoff = max(stamp for stamp, _ in candidates) - timedelta(days=366)
    recent = [(stamp, item) for stamp, item in candidates if stamp >= cutoff]
    # Preserve offline announcements when an account posts many teasers for the same release.
    recent.sort(key=lambda pair: (pair[1]["offlineAnnouncement"], pair[0]), reverse=True)
    return [item for _, item in recent[:_limit(source, 16)]]


def _safs(source, read_url, make_item):
    soup = BeautifulSoup(_text(read_url(source["url"])), "html.parser")
    items = []
    for node in soup.select(".news-main .list")[:12]:
        anchor, date = node.select_one(".text h3 a"), node.select_one(".text > span")
        if not anchor or not date:
            continue
        title, stamp = _clean(anchor.get_text(" ", strip=True)), _stamp(date.get_text())
        link = urlsplit(urljoin(source["url"], anchor.get("href", "")))
        identifier = _identifier((parse_qs(link.query).get("id") or [None])[0])
        if (not stamp or not identifier or link.scheme != "https" or link.hostname != "www.ani-sh.com"
                or link.path != "/new-detail.html" or not _animation(title, animation_studio=True)):
            continue
        item = _metadata(source, make_item, title, f"https://www.ani-sh.com/new-detail.html?id={identifier}", stamp,
                         sourceType="official-studio")
        if series := _series(title):
            item["series"] = series
        items.append(item)
    return items[:_limit(source)]


def _enlight(source, read_url, make_item):
    body = urlencode({"page": 1, "pageSize": 10, "movieType": "", "movieYear": "", "type": ""}).encode("ascii")
    raw = _text(read_url("https://www.ewang.com/news/newsList", body=body,
                         headers={"Referer": source["url"], "X-Requested-With": "XMLHttpRequest",
                                  "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"})).strip()
    if not re.match(r"^[0-9a-fA-F]{32}\{", raw):
        raise ValueError("光线公开列表响应包装已改变")
    payload = json.loads(raw[32:])
    if str(payload.get("status")) != "200" or not isinstance(payload.get("data", {}).get("list"), list):
        raise ValueError("光线公开列表未返回有效结果")
    items = []
    for record in payload["data"]["list"][:10]:
        title, publisher = _clean(record.get("title")), _clean(record.get("from"))
        identifier, stamp = _identifier(record.get("news_id")), _stamp(record.get("add_date"))
        if (not identifier or not stamp or publisher not in _ENLIGHT_PUBLISHERS
                or not _animation(title, category=record.get("category_key", ""))):
            continue
        item = _metadata(source, make_item, title, f"https://www.ewang.com/n/{identifier}.html", stamp,
                         sourceType="official-publisher", originalPublisher=publisher)
        if series := _series(title):
            item["series"] = series
        items.append(item)
    return items[:_limit(source)]


def _hyrz(source, read_url, make_item):
    query = urlencode({"p0": 25, "p1": "searchNewsKeywordsList", "page": 1, "pagesize": 6,
                       "order": "sIdxTime", "r0": "script", "r1": "NewsObj0", "type": "iTag", "id": 18812})
    raw = _text(read_url(_LIST_API + "?" + query, headers={"Referer": "https://hyrz.qq.com/"})).strip()
    wrapper = re.fullmatch(r"var\s+NewsObj0\s*=\s*(\{.*\})\s*;?", raw, re.S)
    if not wrapper:
        raise ValueError("火影官方游戏列表响应包装已改变")
    payload = json.loads(wrapper[1])
    if payload.get("status") != 0 or not isinstance(payload.get("msg", {}).get("result"), list):
        raise ValueError("火影官方游戏列表未返回有效结果")
    items, seen = [], set()
    detail_reads = 0
    for record in payload["msg"]["result"][:6]:
        identifier = _identifier(record.get("iNewsId"))
        if not identifier or identifier in seen or _clean(record.get("sAuthor")) not in {"火影忍者手游", "火影忍者"}:
            continue
        if detail_reads >= 3:
            break
        seen.add(identifier)
        # 列表时间可能是索引更新时间，详情的 sCreated 才是原始发文时间。
        detail_url = _DETAIL_API + "?" + urlencode({"p0": 25, "p1": 1, "source": "web_ingame", "id": identifier})
        detail_reads += 1
        detail = json.loads(_text(read_url(detail_url)))
        article = detail.get("msg")
        if (detail.get("status") != 0 or not isinstance(article, dict)
                or str(article.get("iNewsId")) != identifier
                or _clean(article.get("sAuthor")) not in {"火影忍者手游", "火影忍者"}):
            raise ValueError("火影官方游戏详情身份或结构不匹配")
        title, stamp = _clean(article.get("sTitle")), _stamp(article.get("sCreated"))
        if not title or not stamp or _COMPANY_ONLY.search(title):
            continue
        items.append(_metadata(source, make_item, title,
                               "https://hyrz.qq.com/web202003/newsDetails.html?aid=" + identifier, stamp,
                               category="官方游戏资讯", sourceType="official-game", series="火影忍者手游"))
        if len(items) >= _limit(source, maximum=3):
            break
    return items


def fetch_source(source, read_url, make_item):
    """仅抓首屏和有限详情；异常交给主 crawler 保留该源的缓存。"""
    adapters = {"cn-sina": _sina, "cn-safs": _safs, "cn-enlight": _enlight, "cn-hyrz": _hyrz}
    if source.get("kind") not in adapters:
        raise ValueError("未知中文来源适配器")
    records = adapters[source["kind"]](source, read_url, make_item)
    unique = {item["url"]: item for item in records}
    if not unique:
        raise ValueError("公开来源未返回可识别的动漫元数据，保留上次缓存")
    return sorted(unique.values(), key=lambda item: item.get("published") or "", reverse=True)
