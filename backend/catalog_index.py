"""站内检索只按作品编号合并。年份相同或片名相近不能证明是同一版。"""
from functools import lru_cache
import json
import re
from unicodedata import normalize

from . import catalog_shelf
from .paths import ROOT


def _read(path):
    try:
        value = json.loads((ROOT / path).read_text("utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _season(match):
    digits = "零一二三四五六七八九十"
    value = match[1]
    if value.isdecimal():
        return str(int(value))
    if value in digits and len(value) == 1:
        return str(digits.index(value))
    if re.fullmatch("[一二三四五六七八九]?十[一二三四五六七八九]?", value):
        tens, _, units = value.partition("十")
        return str((digits.index(tens) or 1) * 10 + digits.index(units))
    return match[0]


def title_key(text):
    name = "".join(c for c in normalize("NFKC", text).casefold() if c.isalnum())
    name = re.sub("^海[贼賊]王", "航海王", name)
    name = re.sub(r"第?([一二三四五六七八九十]{1,3}|[0-9]{1,2})季", _season, name)
    name = re.sub(r"第([一二三四五六七八九十]{1,3}|[0-9]{1,2})部", _season, name)
    name = re.sub(r"(?<=[一-鿿]{2})(?:season|s)0?([0-9]{1,2})$", r"\1", name)
    # 只处理中文片名之后的编号，保留英文片名中的 I、V 等字母。
    numerals = {"ii": "2", "iii": "3", "iv": "4", "贰": "2", "貳": "2", "叁": "3"}
    return re.sub(r"(?<=[一-鿿]{2})(iii|ii|iv|[贰貳叁])(?=$|[一-鿿])", lambda m: numerals[m[1]], name)


def release_filter(keyword):
    """只有片名后单独标出的四位年份才作筛选，保留《长安三万里》等原名。"""
    match = re.fullmatch(r"(.+?)(?:\s+|\s*\()((?:19|20)[0-9]{2})(?:年版|版|年)?\)?",
                         normalize("NFKC", keyword).strip())
    return (match[1].strip(), match[2]) if match else (keyword, "")


def released_in(row, year):
    return not year or str(row.get("year") or row.get("date") or "")[:4] == year


def title_parts(keyword):
    parts = [p for word in keyword.split() if (p := title_key(word))]
    # 数字紧跟片名才表示季数。副标题单独出现的同一数字不算命中。
    return parts if len(parts) > 1 and not parts[-1].isdecimal() else []


def matches_title(name, term, *, prefix=False):
    start = name.find(term)
    if start < 0 or (prefix and start != 0):
        return False
    # 《动画》第二季不能同时命中第二十季或 2024 年特辑。
    return not (term[-1].isdigit() and name[start + len(term):][:1].isdigit())


def combine(left, right):
    """更新描述和封面时保留不同来源的别名，空字段不覆盖已有值。"""
    if not left:
        return right
    row = {**left, **{k: v for k, v in right.items() if v not in (None, "", (), [])}}
    names = [left["title"], left.get("original"), *left.get("aliases", ()), *right.get("aliases", ())]
    row["aliases"] = list(dict.fromkeys(n for n in names if n and n not in (row["title"], row.get("original"))))
    return row


@lru_cache(maxsize=1)
def _platform_catalog():
    platforms = _read("data/platform-index.json")
    archive = _read("data/platform-titles.json")
    if (archive.get("version") and archive["version"] == platforms.get("version")
            and isinstance(archive.get("titles"), dict) and isinstance(platforms.get("editions"), dict)):
        return archive["titles"], platforms["editions"]
    return {}, {}


def bilibili_edition(identifier):
    titles, editions = _platform_catalog()
    row = editions.get(identifier)
    return row.get("b") if identifier in titles and isinstance(row, dict) else None


@lru_cache(maxsize=1)
def base():
    entries = {}
    titles, editions = _platform_catalog()
    for identifier, labels in titles.items():
        if (not re.fullmatch("[1-9][0-9]{0,8}", identifier) or identifier not in editions
                or not isinstance(labels, list) or len(labels) < 2 or not all(isinstance(v, str) for v in labels)):
            continue
        year, title, *aliases = labels
        entries[int(identifier)] = {"id": int(identifier), "year": year, "title": title, "aliases": aliases}
    cn = _read("data/animation-index.json")
    for key in ("works", "items"):
        for row in cn.get(key, []):
            if not isinstance(row, dict) or type(row.get("id")) is not int or not row.get("title"):
                continue
            identifier = row["id"]
            if key == "works" and identifier in entries:
                continue
            entries[identifier] = combine(entries.get(identifier), row)
    for identifier, row in entries.items():
        aliases = cn.get("aliases", {}).get(str(identifier), ())
        if aliases:
            row["aliases"] = list(dict.fromkeys([*row.get("aliases", ()), *aliases]))
        row.setdefault("url", f"https://bgm.tv/subject/{identifier}")
        row.setdefault("year", row.get("date", "")[:4])
    return entries


def local_shelf():
    shelf = catalog_shelf.local_shelf() or {}
    items = base().copy()
    for row in shelf.get("items", []):
        items[row["id"]] = combine(items.get(row["id"]), row)
    return {"items": list(items.values()), "fetchedAt": shelf.get("fetchedAt", "")}


@lru_cache(maxsize=16000)
def _indexed_name(name):
    return title_key(name)


def candidates(rows, keyword, tags):
    keyword, year = release_filter(keyword)
    term = title_key(keyword)
    if not term:
        return
    parts = title_parts(keyword)
    for row in rows:
        if not released_in(row, year) or (tags and not all(tag in row.get("tags", ()) for tag in tags)):
            continue
        for name in (row["title"], row.get("original"), row.get("shelfTitle"), *row.get("aliases", ())):
            if not name:
                continue
            key = _indexed_name(name)
            if (matches_title(key, term) or (parts and all(part in key for part in parts))
                    or ("版" in key and matches_title(re.sub(r"剧场版|劇場版|动画电影|動畫電影|大电影|大電影", "", key), term))):
                yield row
                break
