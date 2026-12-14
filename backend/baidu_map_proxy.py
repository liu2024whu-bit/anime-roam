"""Keep the demo's Baidu browser AK in the server process."""

import re
from urllib.parse import parse_qsl, quote, unquote, unquote_plus, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .service_secrets import service_secret


PREFIX = "/_BMapService/"
STYLE_PATH = PREFIX + "custom/v2/mapstyle"
UPSTREAM = "https://api.map.baidu.com"
MAX_RESPONSE = 16 * 1024 * 1024


class MapServiceRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, newurl):
        return None


def managed_key():
    key = service_secret("ROAM_BAIDU_PROXY_AK")
    return key if re.fullmatch(r"[A-Za-z0-9]{16,64}", key) else ""


def service_origin(origin):
    value = origin.strip().rstrip("/")
    url = urlsplit(value)
    if (not url.hostname or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]+)?", url.netloc)
            or url.path or url.query or url.fragment):
        raise ValueError("Expected a map service origin")
    if url.scheme != "https" and not (url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"}):
        raise ValueError("Expected HTTPS or a loopback browser origin")
    port = url.port
    if port == 0:
        raise ValueError("Invalid public port")
    default = 443 if url.scheme == "https" else 80
    suffix = f":{port}" if port and port != default else ""
    return f"{url.scheme}://{url.hostname}{suffix}"


def upstream_request(path, query, origin, key, form=None):
    if not path.startswith(PREFIX) or len(path) + len(query) > 3072:
        raise ValueError("Invalid map resource")
    resource = unquote(path.removeprefix(PREFIX))
    segments = resource.split("/")
    if "\\" in resource or any(part in {".", ".."} for part in segments):
        raise ValueError("Invalid map resource")
    if any(ord(character) < 32 for character in resource):
        raise ValueError("Invalid map resource")
    for name, value in parse_qsl(query, keep_blank_values=True, max_num_fields=40):
        if name in {"callback", "cb"} and value and not re.fullmatch(r"[\w$]+(?:\.[\w$]+)*", value, re.ASCII):
            raise ValueError("Invalid map callback")
    # Preserve the SDK's encoding for the fields covered by its signature.
    parameters = [field for field in query.split("&") if field and unquote_plus(field.split("=", 1)[0]).lower() != "ak"]
    parameters.append(urlencode({"ak": key}))
    target = f"{UPSTREAM}/{quote(resource.lstrip('/'), safe='/-._~')}?{'&'.join(parameters)}"
    headers = {
        "Accept-Encoding": "identity",
        "BMAP_PROXY_URL": origin + PREFIX.rstrip("/"),
        "Referer": origin + "/",
    }
    if form is not None:
        if path != STYLE_PATH:
            raise ValueError("Only the map style accepts a form")
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    return Request(target, data=form, headers=headers)


def cache_policy(path, upstream):
    if path in {PREFIX, PREFIX + "api", STYLE_PATH}:
        return "no-store"
    directives = [part.strip().lower() for part in upstream.split(",")]
    if "no-store" in directives:
        return "no-store"
    if "no-cache" not in directives:
        for part in directives:
            if re.fullmatch(r"max-age=\d{1,10}", part):
                return "private, " + part + ", must-revalidate"
    return "private, no-cache"


def read(path, query, origin, key, form=None):
    request = upstream_request(path, query, service_origin(origin), key, form)
    with build_opener(MapServiceRedirect()).open(request, timeout=10) as response:
        body = response.read(MAX_RESPONSE + 1)
        if len(body) > MAX_RESPONSE or key.encode("ascii") in body:
            raise OSError("Invalid map response")
        encoding = response.headers.get("Content-Encoding")
        if encoding and encoding.lower() != "identity":
            raise OSError("Unexpected map response encoding")
        content_type = response.headers.get("Content-Type", "application/octet-stream")
        if response.headers.get_content_type() == "text/html":
            raise OSError("Unexpected map resource type")
        source_cache = response.headers.get("Cache-Control", "no-store")
        cache = cache_policy(path, source_cache)
        return response.status, content_type, cache, body
