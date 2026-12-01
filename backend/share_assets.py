"""Compress the preview's entry pages and combine their adjacent local resources."""

from dataclasses import dataclass
from gzip import compress
from hashlib import sha256
import posixpath
import re
from urllib.parse import urlsplit

from bs4 import BeautifulSoup


CSS_URL = re.compile(r"url\(\s*(?P<quote>['\"]?)(?P<url>[^'\"\s)]+)(?P=quote)\s*\)", re.I)


@dataclass(frozen=True, slots=True)
class Asset:
    mime: str
    body: bytes
    gzip_body: bytes
    immutable: bool

    @classmethod
    def from_text(cls, mime, text, *, immutable=False):
        body = text.encode("utf-8")
        return cls(mime + "; charset=utf-8", body, compress(body, compresslevel=5, mtime=0), immutable)


def _absolute_css_urls(text, folder):
    def resolve(match):
        source = match.group("url")
        if source.startswith(("/", "#")) or urlsplit(source).scheme:
            return match[0]
        path = posixpath.normpath(posixpath.join(folder, source))
        return f'url("/{path}")'

    return CSS_URL.sub(resolve, text)


def _source(root, folder, node):
    if node.name == "link" and node.get("rel") == ["stylesheet"] and set(node.attrs) == {"rel", "href"}:
        kind, source = "css", node["href"]
    elif node.name == "script" and "defer" in node.attrs and set(node.attrs) <= {"src", "defer", "blocking"}:
        kind, source = "js", node.get("src", "")
    else:
        return None
    if not re.fullmatch(r"[a-zA-Z0-9./_-]+\.(?:css|js)", source):
        return None
    path = (root / folder / source).resolve()
    if not path.is_relative_to(root) or path.suffix != "." + kind:
        return None
    try:
        text = path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError):
        return None
    if kind == "css":
        if re.search(r"@(?:import|charset)\b", text, re.I):
            return None
        text = _absolute_css_urls(text, path.parent.relative_to(root).as_posix())
    elif "document.currentScript" in text or re.search(r"\bimport\s*\(", text):
        return None
    return kind, text


def _combine(document, nodes, kind, assets):
    if len(nodes) < 2:
        return
    is_css = kind == "css"
    text = ("\n" if is_css else "\n;\n").join(text for _, text in nodes)
    asset = Asset.from_text("text/css" if is_css else "text/javascript", text, immutable=True)
    digest = sha256(asset.body).hexdigest()[:24]
    url = f"/_preview/{digest}.{kind}"
    assets[url] = asset
    if is_css:
        tag = document.new_tag("link", rel="stylesheet", href=url)
    else:
        tag = document.new_tag("script", src=url, defer="")
        if any(node.get("blocking") == "render" for node, _ in nodes):
            tag["blocking"] = "render"
    nodes[0][0].replace_with(tag)
    for node, _ in nodes[1:]:
        node.decompose()


def prepare(root):
    assets = {}
    for url, name in (("/", "index.html"), ("/insights/", "insights/index.html")):
        folder = posixpath.dirname(name)
        document = BeautifulSoup((root / name).read_text(encoding="utf-8-sig"), "html.parser")
        for preload in document.select('link[rel="preload"][as="font"]'):
            preload.decompose()
        kind, pending = "", []
        for node in list(document.head.children):
            if not node.name:
                continue
            source = _source(root, folder, node)
            if not source or source[0] != kind:
                _combine(document, pending, kind, assets)
                pending = []
            if source:
                kind, text = source
                pending.append((node, text))
        _combine(document, pending, kind, assets)
        assets[url] = Asset.from_text("text/html", str(document))
        assets["/" + name] = assets[url]
    return assets
