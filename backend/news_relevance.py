"""Identify works in the local animation shelves and scope public news to them."""
from dataclasses import dataclass
from functools import lru_cache
import json
import re
import unicodedata
from urllib.parse import urlsplit

from .paths import ROOT

ANIMATION = re.compile(r"动画|動畫|动漫|動漫|国漫|國漫|番剧|番劇|新番|漫画|漫畫|剧场版|劇場版|声优|聲優|连载|連載|二次元|漫展|手游|游戏|\b(?:anime|manga|animated|animation|cosplay)\b|アニメ|コミック|声優", re.I)
RELEASE = re.compile(r"重映|复映|復映|上映|预售|預售|预告|預告|发行|發行|开播|開播|票房|首映|公映|提档|定档|改档|制作决定|製作決定|再上映|公開|\b(?:remaster|trailer|re-release|theatrical)\b", re.I)
QUOTED = re.compile(r'《([^》]+)》|〈([^〉]+)〉|「([^」]+)」|『([^』]+)』|[“"]([^”"]+)[”"]')
SEARCH_CONTEXT = "(动画 OR 动漫 OR 番剧 OR 漫画 OR 游戏 OR anime)"
SPECIALIST_HOSTS = {"animenewsnetwork.com", "animeanime.jp", "gkids.com"}
TITLE_EDGES = " \t《》〈〉「」『』“”\"【】[]。.!！?？"

# Work-specific names and sources are precise anchors for titles used in everyday speech.
WORK_REFERENCES = {
    160209: {"title": "你的名字。", "original": "君の名は。", "year": "2016", "format": "动画电影",
             "aliases": ("Your Name.", "Kimi no Na wa"), "url": "https://www.kiminona.com/",
             "people": ("新海诚", "新海誠", "Makoto Shinkai", "宫水三叶", "宮水三葉", "立花泷", "立花瀧"),
             "hosts": ("kiminona.com", "cwfilms.jp"),
             "context": "(动画 OR 動畫 OR 新海诚 OR 新海誠 OR Makoto Shinkai)"},
    975: {"title": "航海王", "original": "ONE PIECE", "year": "1999", "format": "电视动画",
          "aliases": ("海贼王", "海賊王"), "url": "https://one-piece.com/", "hosts": ("one-piece.com",)},
    3425: {"url": "https://naruto-official.com/", "hosts": ("naruto-official.com",), "work": "naruto",
           "aliases": ("Naruto",)},
    245665: {"url": "https://kimetsu.com/", "hosts": ("kimetsu.com",), "work": "kimetsu",
             "aliases": ("鬼滅之刃", "Demon Slayer")},
    159725: {"work": "hei", "aliases": ("罗小黑", "羅小黑戰記", "The Legend of Hei")},
    320224: {"work": "linkclick", "hosts": ("link-click.jp",), "aliases": ("LINK CLICK", "時光代理人")},
    153197: {"work": "btth", "title": "斗破苍穹", "aliases": ("鬥破蒼穹", "Battle Through the Heavens")},
    383308: {"aliases": ("哪吒2", "哪吒二")},
}


def normalize(value):
    return unicodedata.normalize("NFKC", value or "").casefold()


def name_key(value):
    return re.sub(r"[\W_]+", "", normalize(value))


FILTER_GROUPS = (
    ("电影", "電影", "剧场版", "劇場版", "映画", "film", "movie"),
    ("重映", "复映", "復映", "再上映", "重新上映", "re-release"),
    ("预告", "預告", "予告", "trailer"),
    ("活动", "活動", "イベント", "event"),
    ("原画展", "原畫展", "原画展览"),
    ("音乐剧", "音樂劇", "ミュージカル", "musical"),
    ("快闪", "快閃", "pop-up"),
)
FILTERS = {name_key(label): group for group in FILTER_GROUPS for label in group}
for label in ("展览", "展覽"):
    FILTERS[label] = ("展览", "展覽", "特展", "巡展", "原画展", "原畫展", "主题展", "主題展", "漫展", "exhibition")
ART_SHOW = re.compile(r"原[画畫](?:艺术|藝術|巡回|巡迴|主题|主題|作品|特别|特別){0,3}[特大联聯巡]?展")
JOINED_FILTERS = sorted(
    (label for label in FILTERS if not label.isascii()), key=len, reverse=True,
)


def names(row):
    return tuple(dict.fromkeys(value for value in (row.get("title"), row.get("original"), *(row.get("aliases") or ())) if value))


def _quoted_query(values):
    phrases = list(dict.fromkeys(value.strip(TITLE_EDGES).replace('"', " ").strip() for value in values))
    quoted = [f'"{phrase}"' for phrase in phrases if phrase]
    return f"({' OR '.join(quoted)})" if len(quoted) > 1 else next(iter(quoted), "")


def mentions(text, phrase):
    label = normalize(phrase).strip(TITLE_EDGES)
    if not label or not name_key(label):
        return False
    if label.isascii():
        pattern = r"\s+".join(re.escape(word) for word in label.split())
        return bool(re.search(r"(?<![a-z0-9])" + pattern + r"(?![a-z0-9])", normalize(text)))
    return name_key(label) in name_key(text)


def _matches_term(text, term):
    key = name_key(term)
    if key in {"原画展", "原畫展", "展览", "展覽"} and ART_SHOW.search(text):
        return True
    return any(mentions(text, label) for label in FILTERS.get(key, (term,)))


def is_host(url, domains):
    host = (urlsplit(url).hostname or "").rstrip(".").lower()
    return any(host == domain or host.endswith("." + domain) for domain in domains)


@lru_cache(maxsize=1)
def _subjects_by_title():
    rows = {}
    for filename in ("featured-shelf.json", "national-shelf.json"):
        try:
            shelf = json.loads((ROOT / "data" / filename).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for row in shelf.get("items", []):
            rows.setdefault(row["id"], {key: row[key] for key in ("title", "original", "year", "format", "aliases") if key in row})
    for identifier, context in WORK_REFERENCES.items():
        rows.setdefault(identifier, {}).update(context)
    by_title = {}
    for identifier, row in rows.items():
        if row.get("title"):
            for label in names(row):
                by_title.setdefault(name_key(label), (identifier, row))
    # 片单以外的译名以站内已有的播出索引为准。同名的多部作品不能随意指定一部。
    try:
        titles = json.loads((ROOT / "data" / "platform-titles.json").read_text(encoding="utf-8"))["titles"]
    except (OSError, ValueError, KeyError, TypeError):
        return by_title
    indexed = {}
    for code, values in titles.items() if isinstance(titles, dict) else ():
        if not re.fullmatch(r"[1-9][0-9]{0,8}", code) or not isinstance(values, list) or len(values) < 2:
            continue
        year, *labels = values
        if not all(isinstance(text, str) and 0 < len(text) <= 100 for text in labels):
            continue
        identifier = int(code)
        known = rows.get(identifier, {})
        row = known if known.get("title") else {"title": labels[0], "year": year, "aliases": tuple(labels[1:])}
        for label in labels:
            key = name_key(label)
            if len(key) < 3 or key in by_title:
                continue
            if key in indexed and indexed[key] != (identifier, row):
                indexed[key] = None
            else:
                indexed[key] = (identifier, row)
    by_title.update({key: item for key, item in indexed.items() if item})
    return by_title


@dataclass(frozen=True)
class NewsScope:
    query: str
    identifier: int | None
    entry: dict
    terms: tuple

    @property
    def subject(self):
        if self.identifier is None:
            return None
        fields = ("title", "original", "year", "format", "url")
        return {"id": self.identifier, **{field: self.entry[field] for field in fields if self.entry.get(field)}}

    @property
    def provider_query(self):
        pieces = []
        if self.identifier:
            pieces.append(_quoted_query(names(self.entry)[:4]))
        for term in self.terms:
            pieces.append(_quoted_query(FILTERS.get(name_key(term), (term,))))
        if not self.identifier or not any(name_key(term) in FILTERS for term in self.terms):
            pieces.append(self.entry.get("context", SEARCH_CONTEXT))
        return " ".join(filter(None, pieces))

    def contains_terms(self, text):
        return all(_matches_term(text, term) for term in self.terms)

    def matches(self, title, source=""):
        if not self.contains_terms(title):
            return False
        contextual = bool(ANIMATION.search(title)) or is_host(source, SPECIALIST_HOSTS)
        if self.identifier is None:
            return contextual
        labels = names(self.entry)
        if not any(mentions(title, label) for label in labels):
            return False
        if is_host(source, self.entry.get("hosts", ())) or any(mentions(title, person) for person in self.entry.get("people", ())):
            return True
        keys = {name_key(label) for label in labels}
        quoted = [name_key(next(text for text in group if text)) for group in QUOTED.findall(title) if any(group)]
        named = any(text in keys for text in quoted)
        if contextual and any(text.startswith(label) for text in quoted for label in keys if len(label) >= 4):
            return True
        # Short or single-word works need an explicit title marker or a tightly attached work type.
        name_types = ("动画电影", "動畫電影", "动画", "動漫", "动漫", "剧场版", "劇場版", "电影")
        title_key = name_key(title)
        exact_work = any(kind + key in title_key for key in keys for kind in name_types)
        ambiguous = len(name_key(self.entry["title"])) <= 4 or bool(self.entry.get("people"))
        if ambiguous:
            return exact_work or (named and (contextual or bool(RELEASE.search(title))))
        return contextual or exact_work or (named and bool(RELEASE.search(title)))


def scope_for(query):
    words = tuple(part.strip(TITLE_EDGES) for part in query.split() if name_key(part))
    subjects = _subjects_by_title()
    keys = tuple(map(name_key, words))
    # 先找完整作品名。城市与类型可以放在片名前后，余下条件仍逐个匹配。
    for count in range(len(words), 0, -1):
        for start in range(len(words) - count + 1):
            end = start + count
            term = "".join(keys[start:end])
            rest = words[:start] + words[end:]
            if term in subjects:
                identifier, row = subjects[term]
                return NewsScope(query, identifier, row, rest)
            for label in JOINED_FILTERS:
                subject = term.removesuffix(label).removeprefix(label)
                if subject in subjects:
                    identifier, row = subjects[subject]
                    return NewsScope(query, identifier, row, (label, *rest))
    return NewsScope(query, None, {}, words or (query,))
