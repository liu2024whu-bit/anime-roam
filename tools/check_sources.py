"""用公开片名与角色名检查当前机器能否直连各检索站点。加 --online 才会联网。"""
from argparse import ArgumentParser
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from http.client import HTTPException, HTTPSConnection
import json
from pathlib import Path
import re
from socket import gaierror
from ssl import SSLError
import sys
from time import monotonic, sleep
from urllib.parse import quote, urljoin, urlsplit

from bs4 import BeautifulSoup

if __name__ == "__main__":
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import activities, activity_search, catalog_bilibili, news_domestic
from backend.news_relevance import NewsScope, mentions


@dataclass(frozen=True)
class Source:
    name: str
    title: str
    url: str
    detail: str = ""
    provider: str = ""
    identifier: int = 0


def page(name, title, url, detail):
    return Source(name, title, url.format(quote(title)), detail)


# Do not derive search terms from the site, browser, command line or environment.
NEWS = NewsScope("罗小黑战记", 159725, {"title": "罗小黑战记"}, ())
def weekly_sources():
    today = datetime.now(activities.CHINA_TZ).date()
    monday = today - timedelta(days=today.weekday())
    for channel, name in (("4", "国创"), ("1", "番剧")):
        yield Source("哔哩哔哩" + name, "", catalog_bilibili.timeline_url(channel, monday),
                     monday.isoformat(), provider="week-" + channel)


SOURCES = (
    Source("腾讯视频", "", "https://v.qq.com/", provider="tls"),
    Source("哔哩哔哩", "", "https://search.bilibili.com/", provider="tls"),
    *weekly_sources(),
    page("爱奇艺", "罗小黑战记", "https://so.iqiyi.com/so/q_{}", r"www\.iqiyi\.com/[av]_"),
    page("优酷", "罗小黑战记", "https://so.youku.com/search_video/q_{}", r"(?:v\.youku\.com/v_show|list\.youku\.com/show)/"),
    Source("芒果TV", "", "https://so.mgtv.com/", provider="tls"),
    page("AcFun", "新世纪福音战士", "https://www.acfun.cn/search?keyword={}", r"www\.acfun\.cn/(?:bangumi|v)/"),
    Source("会员购", "时光代理人", activity_search.search_url(
        "时光代理人", activities.PUBLIC_FRONTEND_VERSION, on_demand=True), provider="tickets"),
    *(Source(news_domestic.PUBLISHERS[key][0], NEWS.query, news_domestic.search_url(key, NEWS), provider=key)
      for key in ("chinanews", "bjnews", "filmnews")),
    Source("Bangumi 作品", "罗小黑战记", "https://api.bgm.tv/v0/search/subjects?limit=20&offset=0",
           provider="subjects", identifier=159725),
    Source("Bangumi 角色", "风息", "https://api.bgm.tv/v0/search/characters?limit=32&offset=0",
           provider="characters", identifier=71748),
)
CONFIRMED, CHARACTER, RETURNED = "片名确认", "角色确认", "页面返回"
CONNECTED, EVENT, SCHEDULE = "仅连通", "活动确认", "排期确认"
REDIRECT, FAILED, SKIPPED = "跳转待核", "不可用", "已跳过"
LIMIT = 2_000_000
BLOCKED = re.compile(r"安全验证|人机验证|访问受限|访问被拒绝|请求过于频繁|验证码|access denied|just a moment|captcha", re.I)


def fetch(source):
    """One public lookup per endpoint. No redirects, sessions or retries."""
    url = urlsplit(source.url)
    conn = HTTPSConnection(url.hostname, timeout=6)
    try:
        # 这些站的搜索页面只在用户浏览器打开，诊断只做 TLS 握手。
        if source.provider == "tls":
            conn.connect()
            return None, b""
        target = url.path + ("?" + url.query if url.query else "")
        headers = {"User-Agent": "AnimeRoam/2.0 (Local WebGIS course project)"}
        if source.identifier:
            data = {"keyword": source.title, "filter": {"nsfw": False}}
            if source.provider == "subjects":
                data["sort"] = "match"
                data["filter"]["type"] = [2]
            headers.update({"Accept": "application/json", "Content-Type": "application/json"})
            conn.request("POST", target, body=json.dumps(data).encode(), headers=headers)
        else:
            headers["Accept"] = "text/html, application/json"
            conn.request("GET", target, headers=headers)
        response = conn.getresponse()
        return response.status, response.read(LIMIT + 1) if response.status == 200 else b""
    finally:
        conn.close()


def classify(source, status, body):
    if source.provider == "tls" and status is None:
        return CONNECTED, "仅验证 HTTPS 连接，请在浏览器中搜索"
    if 300 <= status < 400:
        return REDIRECT, f"HTTP {status}，未跟随跳转"
    if status != 200:
        return FAILED, f"HTTP {status}"
    if not body.strip() or len(body) > LIMIT:
        return FAILED, "内容为空或超出读取上限"
    if source.provider.startswith("week-"):
        rows = catalog_bilibili.releases(json.loads(body), date.fromisoformat(source.detail), source.provider[-1])
        total = sum(len(day) for day in rows.values())
        return (SCHEDULE, f"本周有 {total} 条分季排期") if total else (RETURNED, "本周未查到可确认的排期")
    if source.identifier:
        payload = json.loads(body)
        if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
            return FAILED, "未返回检索列表"
        for row in payload["data"]:
            if not isinstance(row, dict) or row.get("id") != source.identifier or row.get("nsfw"):
                continue
            if source.title not in (row.get("name"), row.get("name_cn")):
                continue
            if source.provider == "characters":
                return CHARACTER, f"角色编号 {source.identifier} 与姓名一致"
            if row.get("type") == 2:
                return CONFIRMED, f"动画编号 {source.identifier} 与片名一致"
        return RETURNED, "检索列表中未确认对应条目"
    if source.provider == "tickets":
        payload = json.loads(body)
        if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict) or any(
                payload.get(field, 0) != 0 for field in ("code", "errno")):
            return FAILED, "未返回公开票务目录"
        rows, _, _ = activity_search.parse_page(
            payload["data"], "general", datetime.now(activities.CHINA_TZ).date().isoformat(),
            matches=lambda name: mentions(name, source.title), include_ended=True)
        if any(row.get("city") and row.get("venue_name") for row in rows):
            return EVENT, "票务目录中有匹配的活动和场馆，含往期活动"
        return RETURNED, "已取得票务目录，未匹配到活动与场馆"
    if source.provider:
        matches = news_domestic.parse(source.provider, body, NEWS)
        return (CONFIRMED, "报道标题与原文链接") if matches else (RETURNED, "未找到匹配报道")
    document = BeautifulSoup(body.decode("utf-8-sig"), "html.parser")
    if not document.find(["html", "body", "title", "a"]):
        return FAILED, "未返回网页"
    if BLOCKED.search(document.get_text(" ", strip=True)[:200]):
        return FAILED, "页面要求验证或限制访问"
    # The search field, page title and suggestions can echo the keyword on an empty page.
    for link in document.find_all("a", href=True):
        dest = urlsplit(urljoin(source.url, link["href"]))
        if dest.scheme not in {"http", "https"} or not re.match(source.detail, dest.netloc + dest.path):
            continue
        if mentions(link.get_text(strip=True), source.title) or mentions(link.get("title"), source.title):
            return CONFIRMED, "匹配的详情链接"
    return RETURNED, "请在浏览器中确认结果"


def check(source):
    start = monotonic()
    try:
        status, reason = classify(source, *fetch(source))
    except TimeoutError:
        status, reason = FAILED, "连接或读取超时"
    except gaierror:
        status, reason = FAILED, "域名解析失败"
    except SSLError:
        status, reason = FAILED, "HTTPS 连接失败"
    except (OSError, HTTPException):
        status, reason = FAILED, "连接中断或服务无响应"
    except (TypeError, ValueError):
        status, reason = FAILED, "返回格式无法识别"
    return status, reason, monotonic() - start


def checks():
    pages = [source for source in SOURCES if not source.identifier]
    with ThreadPoolExecutor(max_workers=4) as pool:
        yield from zip(pages, pool.map(check, pages))

    # The two Bangumi queries share a host. Stop on failure or redirect.
    previous = None
    for source in SOURCES:
        if not source.identifier:
            continue
        if previous in {FAILED, REDIRECT}:
            yield source, (SKIPPED, "同站前一项未通过，未发送请求", 0)
            continue
        if previous:
            sleep(1)
        result = check(source)
        previous = result[0]
        yield source, result


def main(argv=None):
    parser = ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--online", action="store_true", help="使用固定的公开片名和角色名，每个检索入口读取一次")
    if not parser.parse_args(argv).online:
        print("尚未联网。加 --online 检查" + "、".join(source.name for source in SOURCES) + "。")
        return 0
    counts = Counter()
    for source, (status, reason, seconds) in checks():
        title = (f"「{source.title}」" if source.provider == "characters" else
                 f"《{source.title}》" if source.title else "")
        print(f"{status}  {source.name}{title}  {seconds:.2f} 秒  {reason}")
        counts[status] += 1
    labels = (CONFIRMED, EVENT, SCHEDULE, CHARACTER, CONNECTED, RETURNED, REDIRECT, FAILED, SKIPPED)
    print("，".join(f"{label} {counts[label]} 个" for label in labels if counts[label]) + "。")
    print("仅测试本机 HTTPS 直连。浏览器或后端使用系统代理时，结果可能不同。")
    print("页面返回时可能还需浏览器加载。片名确认不代表可播放或有票。")
    return int(bool(counts[FAILED]))


if __name__ == "__main__":
    sys.exit(main())
