"""搜索海报补图。只读取随站收录的哔哩哔哩分季资料页，不按相似片名猜图。"""
from functools import lru_cache
from http.client import HTTPException
import re
from threading import BoundedSemaphore
from time import time
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup
from .catalog_index import base, bilibili_edition, title_key


_SLOTS = BoundedSemaphore(2)
_COVER = re.compile(r"https://i[012]\.hdslb\.com/bfs/bangumi/(?:image/)?[a-fA-F0-9]{32,64}\.(?:jpe?g|png|webp)")


def cover_url(value):
    if not isinstance(value, str):
        return ""
    url = re.sub(r"^(?:http:)?//", "https://", value)
    return url if _COVER.fullmatch(url) else ""


def verified_cover(head, item):
    tags = {tag.get("property"): tag.get("content", "") for tag in
            BeautifulSoup(head, "html.parser").find_all("meta")}
    title = title_key(tags.get("og:title") or "")
    image = cover_url(tags.get("og:image"))
    if not title or not image:
        return ""
    names = [item["title"], item.get("original"), *item.get("aliases", ())]
    return image if any(name and title == title_key(name) for name in names) else ""


@lru_cache(maxsize=256)
def _read_cover(identifier, media, period):
    url = f"https://www.bilibili.com/bangumi/media/md{media}/"
    request = Request(url, headers={"User-Agent": "AnimeRoam/2.0 (Local WebGIS course project)"})
    if not _SLOTS.acquire(blocking=False):
        raise TimeoutError()
    try:
        with urlopen(request, timeout=2.5) as response:
            if response.url.rstrip("/") != url.rstrip("/"):
                return ""
            head = response.read(16_384).decode("utf-8", errors="ignore").split("</head>", 1)[0]
        return verified_cover(head, base()[identifier])
    finally:
        _SLOTS.release()


def poster(identifier):
    if not isinstance(identifier, str) or not re.fullmatch("[1-9][0-9]{0,8}", identifier):
        return {}
    media = bilibili_edition(identifier)
    if not isinstance(media, str) or not re.fullmatch("[1-9][0-9]{0,9}", media) or int(identifier) not in base():
        return {}
    try:
        image = _read_cover(int(identifier), media, int(time() // 1800))
    except (OSError, HTTPException, ValueError):
        return {"incomplete": True}
    return {"image": image, "thumbnail": image + "@400w.webp", "source": "哔哩哔哩"} if image else {}
