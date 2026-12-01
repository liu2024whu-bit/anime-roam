"""Identify works in the local animation shelves and scope public news to them."""
from dataclasses import dataclass
from functools import lru_cache
import json
import re
import unicodedata
from urllib.parse import urlsplit

from .paths import ROOT

ANIMATION = re.compile(r"动画|動畫|动漫|動漫|番剧|番劇|新番|漫画|漫畫|剧场版|劇場版|声优|聲優|连载|連載|二次元|漫展|手游|游戏|\b(?:anime|manga|animated|animation|cosplay)\b|アニメ|コミック|声優", re.I)
RELEASE = re.compile(r"重映|复映|復映|上映|预售|預售|预告|預告|发行|發行|开播|開播|票房|首映|公映|制作决定|製作決定|再上映|公開|\b(?:remaster|trailer|re-release|theatrical)\b", re.I)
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
    3425: {"url": "https://naruto-official.com/", "hosts": ("naruto-official.com",), "work": "naruto"},
    245665: {"url": "https://kimetsu.com/", "hosts": ("kimetsu.com",), "work": "kimetsu"},
    159725: {"work": "hei"},
    320224: {"work": "linkclick", "hosts": ("link-click.jp",)},
}


def normalize(value):
    return unicodedata.normalize("NFKC", value or "").casefold()


def name_key(value):
    return "".join(char for char in normalize(value) if char.isalnum())


FILTER_GROUPS = (
    ("电影", "電影", "剧场版", "劇場版", "映画", "film", "movie"),
    ("重映", "复映", "復映", "再上映", "重新上映", "re-release"),
    ("预告", "預告", "予告", "trailer"),
    ("活动", "活動", "イベント", "event"),
)
FILTERS = {name_key(label): group for group in FILTER_GROUPS for label in group}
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
        return all(any(mentions(text, label) for label in FILTERS.get(name_key(term), (term,)))
                   for term in self.terms)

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
        named = any(name_key(next(text for text in group if text)) in keys for group in QUOTED.findall(title) if any(group))
        # Short or single-word works need an explicit title marker or a tightly attached work type.
        name_types = ("动画电影", "動畫電影", "动画", "動漫", "动漫", "剧场版", "劇場版", "电影")
        exact_work = any(name_key(kind + label) in name_key(title) for label in labels for kind in name_types)
        ambiguous = len(name_key(self.entry["title"])) <= 4 or bool(self.entry.get("people"))
        if ambiguous:
            return exact_work or (named and (contextual or bool(RELEASE.search(title))))
        return contextual or exact_work or (named and bool(RELEASE.search(title)))


def scope_for(query):
    words = tuple(part.strip(TITLE_EDGES) for part in query.split() if name_key(part))
    subjects = _subjects_by_title()
    for count in range(len(words), 0, -1):
        term = name_key(" ".join(words[:count]))
        tail = words[count:]
        if term in subjects:
            identifier, row = subjects[term]
            return NewsScope(query, identifier, row, tail)
        for suffix in JOINED_FILTERS:
            if term.endswith(suffix) and term[:-len(suffix)] in subjects:
                identifier, row = subjects[term[:-len(suffix)]]
                return NewsScope(query, identifier, row, (suffix, *tail))
    return NewsScope(query, None, {}, words or (query,))
