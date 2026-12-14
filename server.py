"""次元漫游本地服务：静态页面、公开公告与运行时地图配置。"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import argparse
from getpass import getpass
from functools import lru_cache
from hashlib import sha256
import json
import os
import re
import sys
import webbrowser
from threading import Timer

from backend import activities, activity_lookup, announcement_ai, beijing_ai, catalog, character_ai, characters, crawler, news_search, trip_ai
from backend import baidu_map_proxy, whu_maas, windows_credentials
from backend import character_similarity, venue_schedules
from backend.paths import ROOT

SITE_DIRECTORIES = {"assets", "data", "insights", "js", "styles"}
SHARE_SUFFIXES = {".css", ".html", ".jpg", ".js", ".json", ".ogg", ".png", ".svg", ".webp", ".woff2"}
SHARE_DATA = {"activity-candidates.json", "anime-tours.json", "beijing-case.txt", "featured-shelf.json",
              "national-shelf.json", "platform-index.json", "platform-titles.json", "animation-index.json"}
PRIVATE_LAN = tuple(map(IPv4Network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))
BAIDU_CREDENTIAL = "AnimeRoam/Baidu-Maps"


class LocalHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"
    lan_preview = False
    portable = False
    share_access = None
    # A page starts many local asset requests together; concurrent Edge checks
    # must not exhaust the default five-connection accept queue.
    request_queue_size = 64

    def handle_error(self, request, client_address):
        # A page change can cancel a local response while it is being written.
        if not isinstance(sys.exc_info()[1], ConnectionError):
            super().handle_error(request, client_address)


def map_config():
    key = os.environ.get("BAIDU_MAP_JS_AK", "").strip() or windows_credentials.read(BAIDU_CREDENTIAL)
    return {"available": bool(key), "ak": key}


@lru_cache(maxsize=1024)
def static_validator(path, modified_ns, size):
    # 各版 ZIP 内的文件日期一致。弱标签允许同一资源在网关压缩后继续复用。
    return 'W/"' + sha256(path.read_bytes()).hexdigest()[:32] + '"'


class Handler(SimpleHTTPRequestHandler):
    server_version = "AnimeRoam/2"
    sys_version = ""
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".webp": "image/webp"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def allowed(self):
        host = self.headers.get("Host", "").lower()
        if self.server.share_access is not None:
            return self.server.share_access.is_gateway(self.headers.get("X-Roam-Gateway", ""))
        if self.server.lan_preview:
            address, port = self.server.server_address
            return host == (address if port == 80 else f"{address}:{port}")
        return host.split(":")[0] in {"127.0.0.1", "localhost"}

    def expected_origin(self):
        share = getattr(getattr(self, "server", None), "share_access", None)
        return share.origin if share else "http://" + self.headers.get("Host", "")

    def demo_ai_key(self):
        access = self.server.share_access
        return whu_maas.demo_key() if access and access.demo else ""

    def online_status(self, guest):
        status = {**guest.status(), "managedMap": bool(baidu_map_proxy.managed_key()),
                  "managedAi": bool(self.demo_ai_key())}
        if character_similarity.cloud_enabled(self.server.share_access):
            status["recognitionAvailable"] = character_similarity.available()
        return status

    def send_json(self, data, status=200, *, cookie=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        if cookie is not None:
            self.send_header("Set-Cookie", cookie)
        try:
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            # A browser may leave the view before its outstanding request finishes.
            pass

    def send_map_resource(self, path, key, form=None):
        try:
            status, content_type, cache, body = baidu_map_proxy.read(
                path, urlsplit(self.path).query, self.expected_origin(), key, form,
            )
        except ValueError:
            self.send_json({"error": "地图请求无法读取。"}, 400)
            return
        except OSError:
            self.send_json({"error": "暂时连不上百度地图。"}, 502)
            return
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass

    def do_HEAD(self):
        if urlsplit(self.path).path == "/healthz":
            return self.do_GET()
        return super().do_HEAD()

    def do_GET(self):
        if not self.allowed():
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path == "/healthz":
            return self.send_json({"status": "ok"})
        share = self.server.share_access
        guest = share.read(self.headers.get("Cookie", "")) if share else None
        local = not share and not self.server.lan_preview
        managed_map = baidu_map_proxy.managed_key()
        if path.startswith(baidu_map_proxy.PREFIX):
            if not managed_map:
                self.send_error(404)
                return
            self.send_map_resource(path, guest.map_key if guest and guest.map_key else managed_map)
            return
        if path == "/api/map-config":
            if managed_map:
                config = {"available": True, "proxyPath": baidu_map_proxy.PREFIX}
            elif guest and guest.map_key:
                config = {"available": True, "ak": guest.map_key}
            else:
                config = map_config() if local else {"available": False}
            self.send_json(config)
        elif path in {"/api/beijing-ai", "/api/announcement-ai", "/api/trip-ai"}:
            ai_available = bool(guest.ai_key or self.demo_ai_key()) if guest else local and whu_maas.available()
            self.send_json({"available": ai_available, "model": whu_maas.MODEL})
        elif path == "/api/character-ai":
            self.send_json({"available": bool(guest.ai_key or self.demo_ai_key()) if guest else local and whu_maas.available(), "roles": {
                identifier: role[0] for identifier, role in character_ai.ROLES.items()
            }})
        elif path == "/api/online-services":
            self.send_json(self.online_status(guest) if guest else {"sharing": False})
        elif path == character_similarity.API_PATH:
            permitted = local or character_similarity.cloud_enabled(share)
            self.send_json({"available": permitted and character_similarity.available()})
        elif path == "/api/feed":
            params = parse_qs(urlsplit(self.path).query)
            self.send_json(crawler.snapshot(include_items=params.get("view") != ["sources"]))
        elif path == "/api/activities":
            self.send_json({**activities.snapshot(), "announcementEvents": crawler.activity_records(),
                            "venueSchedules": venue_schedules.cached()})
        elif path == "/api/activity-schedules":
            self.send_json(venue_schedules.catalog())
        elif path == "/api/activity-refresh-status":
            self.send_json({"activities": activities.refresh_status(), "notices": crawler.refresh_status()})
        elif path == "/api/activity-search":
            query = parse_qs(urlsplit(self.path).query).get("q", [""])[0]
            try:
                self.send_json(activity_lookup.search(query))
            except ValueError as error:
                self.send_json({"error": str(error)}, 400)
        elif path == "/api/news-search":
            params = parse_qs(urlsplit(self.path).query)
            query = params.get("q", [""])[0]
            activity_search = params.get("view") == ["activities"]
            try:
                results = news_search.search(query, refresh=params.get("refresh") == ["1"], activities=activity_search)
                self.send_json(news_search.with_notices(results, crawler.snapshot()["items"], crawler.SOURCES,
                                                       activities=activity_search))
            except ValueError as error:
                self.send_json({"items": [], "error": str(error)}, 400)
            except Exception:
                self.send_json({"items": [], "error": "公开资讯暂时未能读取，请稍后重试。"}, 503)
        elif path == "/api/activity-cities":
            query = parse_qs(urlsplit(self.path).query).get("q", [""])[0].strip()
            if len(query) > 40:
                self.send_json({"error": "城市名称过长，请重新输入。"}, 400)
                return
            try:
                self.send_json(activities.city_directory(query))
            except (ValueError, TypeError):
                self.send_json({"error": "请使用城市名称或首字母检索。"}, 400)
            except Exception:
                self.send_json({"error": "城市目录暂未连上，请稍后重试。"}, 503)
        elif path == '/api/catalog':
            try:
                self.send_json(catalog.query(parse_qs(urlsplit(self.path).query)))
            except (ValueError, TypeError):
                self.send_json({'error': '资料暂时未能读取，请调整关键词或稍后重试。'}, 503)
        elif path == '/api/characters' or path.startswith('/api/character/'):
            self.character_data(path)
        elif re.fullmatch(r'/api/subject/\d{1,9}/series', path):
            try:
                self.send_json(catalog.series(path.split('/')[3]))
            except (ValueError, TypeError):
                self.send_json({"error": "系列资料暂未读到，仍可查看当前作品。"}, 503)
        elif re.fullmatch(r'/api/subject/\d{1,9}(/characters)?', path):
            try:
                identifier = path.split('/')[3]
                if path.endswith('/characters'):
                    local = parse_qs(urlsplit(self.path).query).get("scope") == ["local"]
                    self.send_json(characters.subject_cast(identifier, local_only=local))
                else:
                    self.send_json(catalog.detail(identifier))
            except ValueError as error:
                self.send_json({'error': str(error)}, 503)
        else:
            super().do_GET()

    def character_data(self, path):
        try:
            if path == '/api/characters':
                query = urlsplit(self.path).query
                if len(query) > 1024:
                    raise characters.InvalidInput("请输入 1 至 48 个字符的公开角色名。")
                try:
                    params = parse_qs(query, keep_blank_values=True, max_num_fields=8)
                    terms = params.get('q', [])
                except ValueError:
                    raise characters.InvalidInput("请只提交一个公开角色名。") from None
                if len(terms) != 1:
                    raise characters.InvalidInput("请只提交一个公开角色名。")
                result = characters.search(terms[0], local_only=params.get('scope') == ['local'])
            else:
                result = characters.detail(path.removeprefix('/api/character/'))
        except characters.InvalidInput as error:
            self.send_json({'error': str(error)}, 400)
        except (ValueError, TypeError):
            self.send_json({'error': '暂时无法读取角色资料，请稍后重试。'}, 503)
        else:
            self.send_json(result)

    def do_POST(self):
        share = self.server.share_access
        origin = self.expected_origin()
        if not self.allowed() or not origin or self.headers.get("Origin") != origin:
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        if path == baidu_map_proxy.STYLE_PATH:
            managed_map = baidu_map_proxy.managed_key()
            if not managed_map:
                self.send_error(404)
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if self.headers.get_content_type() != "application/x-www-form-urlencoded" or not 0 < length <= 2048:
                    raise ValueError("Invalid map style form")
            except ValueError:
                self.send_error(400)
                return
            guest = share.read(self.headers.get("Cookie", "")) if share else None
            key = guest.map_key if guest and guest.map_key else managed_map
            self.send_map_resource(path, key, self.rfile.read(length))
            return
        if share:
            if path == "/api/online-services":
                self.save_online_services(share)
                return
            if path == character_similarity.API_PATH:
                return self.compare_characters()
            personal = share.read(self.headers.get("Cookie", "")).ai_key
            with whu_maas.visitor_credentials(personal or self.demo_ai_key()):
                self.post_api(path)
            return
        if self.server.lan_preview and path != "/api/announcement-ai":
            self.send_json({"error": "此功能可在配置了个人服务的电脑预览中使用。"}, 403)
            return
        self.post_api(path)

    def save_online_services(self, share):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if (self.headers.get_content_type() != "application/json" or not 0 < length <= 1024):
                raise ValueError("配置请求格式有误。")
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, RecursionError):
            self.send_json({"error": "配置请求格式有误。"}, 400)
            return
        try:
            keys, cookie = share.write(self.headers.get("Cookie", ""), payload)
        except ValueError as error:
            self.send_json({"error": str(error)}, 400)
        except OverflowError as error:
            self.send_json({"error": str(error)}, 429)
        else:
            self.send_json(self.online_status(keys), cookie=cookie)

    def post_api(self, path):
        if path == "/api/beijing-ai":
            if not whu_maas.available():
                self.send_json({"error": "武大 AI 暂未配置"}, 503)
                return
            if self.headers.get("Content-Length", "0") != "0":
                self.send_json({"error": "此接口处理站内北京题干"}, 400)
                return
            try:
                self.send_json(beijing_ai.extract())
            except (OSError, ValueError, KeyError, TypeError, IndexError):
                self.send_json({"error": "暂时无法读取武大 AI 的提取结果"}, 502)
        elif path == "/api/announcement-ai":
            self.summarize_announcement(source_only=self.server.lan_preview)
        elif path == "/api/character-ai":
            self.introduce_character()
        elif path == character_similarity.API_PATH:
            self.compare_characters()
        elif path == "/api/trip-ai":
            self.arrange_trip()
        elif path == "/api/refresh":
            self.send_json({"started": crawler.start_refresh()}, 202)
        elif urlsplit(self.path).path == "/api/refresh-activities":
            self.send_json({"started": activities.start_refresh()}, 202)
        elif urlsplit(self.path).path == "/api/activity-city":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 256:
                    raise ValueError("城市请求格式无效。")
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                identifier = body.get("id") if isinstance(body, dict) else None
                if isinstance(identifier, bool) or not isinstance(identifier, int) or not 0 < identifier < 1_000_000_000:
                    raise ValueError("请选择目录中的一座城市。")
                result = activities.request_city(identifier)
            except (ValueError, TypeError) as error:
                self.send_json({"error": str(error) or "请选择有效的城市。"}, 400)
                return
            except Exception:
                self.send_json({"error": "城市活动暂未能更新，请稍后重试。"}, 503)
                return
            accepted = result.get("queued") or result.get("refreshing") or result.get("status") in {"queued", "refreshing"}
            self.send_json(result, 202 if accepted else 200)
        else:
            self.send_error(404)

    def compare_characters(self):
        share = self.server.share_access
        if share and not character_similarity.cloud_enabled(share):
            self.send_json({"error": "请先用浏览器识别。"}, 403)
            return
        if self.headers.get("Origin") != self.expected_origin():
            self.send_error(403)
            return
        length = character_similarity.PIXEL_BYTES
        if (self.headers.get("Content-Length") != str(length) or self.headers.get("Transfer-Encoding") or
                self.headers.get_content_type() != "application/octet-stream"):
            self.send_json({"error": "请提交当前识图选区"}, 400)
            return
        if not character_similarity.available():
            self.send_json({"error": "角色比对模型尚未就绪"}, 503)
            return
        try:
            self.connection.settimeout(6)
            frame = self.rfile.read(length)
            if len(frame) != length:
                self.send_json({"error": "选区读取不完整"}, 400)
                return
            submitted = urlsplit(self.path).query == "crop=selected"
            self.send_json(character_similarity.compare(frame, submitted=submitted))
        except character_similarity.Busy:
            self.send_json({"error": "角色比对模型正忙，请稍后再试。"}, 429)
        except Exception:
            self.send_json({"error": "暂时无法比对角色，请稍后再试。"}, 503)

    def summarize_announcement(self, *, source_only=False):
        if self.headers.get("Origin") != self.expected_origin():
            self.send_error(403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 128:
                raise ValueError()
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(body, dict) or not (set(body) == {"id"} or
                    (set(body) == {"id", "mode"} and body["mode"] == "source")):
                raise ValueError()
            notice_id = body["id"]
            if not isinstance(notice_id, str) or not announcement_ai.RECORD_ID.fullmatch(notice_id):
                raise ValueError()
        except (ValueError, UnicodeError):
            self.send_json({"error": "请选择站内公开公告。"}, 400)
            return
        try:
            self.send_json(announcement_ai.summarize(
                notice_id, use_ai=not source_only and body.get("mode") != "source"))
        except announcement_ai.AnnouncementUnavailable:
            self.send_json({"error": "这条公告暂不可用，请重新选择。"}, 404)
        except (OSError, ValueError, TypeError, LookupError):
            self.send_json({"error": "暂时无法取得武大 AI 的结果，可以重试。"}, 502)

    def introduce_character(self):
        if (self.headers.get("Origin") != self.expected_origin() or
                self.headers.get_content_type() != "application/json"):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 96:
                raise ValueError()
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(body, dict) or set(body) != {"id"}:
                raise ValueError()
            identifier = body["id"]
            if not isinstance(identifier, str) or identifier not in character_ai.ROLES:
                raise ValueError()
        except (ValueError, RecursionError):
            self.send_json({"error": "请从已识别的公开角色中选择。"}, 400)
            return
        if not whu_maas.available():
            self.send_json({"error": "武大 AI 暂时不可用，可先打开人物专题。"}, 503)
            return
        try:
            introduce = character_ai.introduce.__wrapped__ if whu_maas.uses_visitor_credentials() else character_ai.introduce
            self.send_json(introduce(identifier))
        except (OSError, ValueError, TypeError, LookupError):
            self.send_json({"error": "暂时无法取得武大 AI 的解读，可以重试。"}, 502)

    def arrange_trip(self):
        if (self.headers.get("Origin") != self.expected_origin() or
                self.headers.get_content_type() != "application/json"):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 1024:
                raise ValueError()
            payload = trip_ai.validate(json.loads(self.rfile.read(length).decode("utf-8")))
        except (ValueError, TypeError, RecursionError):
            self.send_json({"error": "行程地点有误，请重新选择"}, 400)
            return
        if not whu_maas.available():
            self.send_json({"error": "尚未配置武大 MaaS。", "code": "maas_not_configured"}, 503)
            return
        try:
            self.send_json(trip_ai.arrange(payload))
        except (OSError, ValueError, TypeError, LookupError):
            self.send_json({"error": "暂时无法取得停留建议，可以再试一次。"}, 502)

    def local_home(self):
        # 个人邮箱只随本机首页返回，静态资源和共享预览不包含它。
        try:
            address = (ROOT / "private/site-contact.txt").read_text(encoding="utf-8-sig").strip()
            if not re.fullmatch(r"[A-Za-z0-9_.+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", address):
                return super().send_head()
            html = (ROOT / "index.html").read_bytes()
        except (OSError, UnicodeError):
            return super().send_head()
        meta = f'<meta name="roam-contact" content="{address}">'.encode("ascii")
        body = html.replace(b"</head>", meta + b"\n</head>", 1)
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        return BytesIO(body)

    def send_head(self):
        if not self.allowed():
            self.send_error(403)
            return None
        try:
            parts = Path(self.translate_path(self.path)).resolve().relative_to(ROOT).parts
        except (OSError, ValueError):
            self.send_error(404)
            return None
        if parts in {("coursework", "3-data"), ("coursework", "3-data", "index.html")}:
            self.send_response(308)
            self.send_header("Location", "/insights/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        if parts and parts != ("index.html",) and parts[0] not in SITE_DIRECTORIES:
            self.send_error(404)
            return None
        if self.server.share_access and parts and parts != ("insights",):
            if parts[0] == "data":
                public_file = len(parts) == 2 and parts[1] in SHARE_DATA
            elif parts == ("assets", "fonts", "OFL.txt"):
                public_file = True
            else:
                public_file = (Path(parts[-1]).suffix.lower() in SHARE_SUFFIXES and
                               not any(part.startswith(".") for part in parts) and
                               not parts[-1].endswith("-generation.json"))
            if not public_file:
                self.send_error(404)
                return None
        del self.headers["If-Modified-Since"]
        if parts in ((), ("index.html",)) and not (self.server.share_access or self.server.lan_preview):
            return self.local_home()
        file = ROOT.joinpath(*parts)
        if file.suffix in {".json", ".jpg", ".png", ".webp", ".woff2", ".ogg", ".svg", ".txt"} and file.is_file():
            try:
                info = file.stat()
                self.static_tag = static_validator(file, info.st_mtime_ns, info.st_size)
            except OSError:
                self.send_error(404)
                return None
            if self.static_tag in (s.strip() for s in self.headers.get("If-None-Match", "").split(",")):
                self.send_response(304)
                self.end_headers()
                return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        path = urlsplit(self.path).path
        if getattr(self, "static_tag", None):
            self.send_header("ETag", self.static_tag)
            self.send_header("Cache-Control", "private, no-cache")
            self.static_tag = None
        elif path in {"/", "/insights", "/insights/"} or Path(path).suffix in {".html", ".js", ".css"}:
            self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer" if self.server.lan_preview else "strict-origin-when-cross-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, format, *args):
        pass


def configure_portable_services():
    if not (sys.stdin.isatty() and sys.stderr.isatty()):
        print("请直接打开配置窗口，在命令行中输入密钥。")
        return False
    print("输入密钥后即可试用。直接按回车会沿用当前配置。")
    fields = (
        ("百度地图浏览器 AK", "BAIDU_MAP_JS_AK", BAIDU_CREDENTIAL, "Baidu Maps", r"[A-Za-z0-9]{16,64}"),
        ("武大 AI 密钥", "ROAM_WHU_API_KEY", whu_maas.CREDENTIAL_TARGET, "MaaS", r"[^\s\x00-\x1f\x7f]{1,256}"),
    )
    entries = []
    try:
        for label, variable, target, account, pattern in fields:
            while True:
                value = getpass(f"{label}  ").strip()
                if not value or re.fullmatch(pattern, value):
                    if value:
                        entries.append((label, variable, target, account, value))
                    break
                print("格式有误，请重新输入，或按回车沿用当前配置。")
        remember = False
        if entries and windows_credentials.available():
            remember = input("在当前 Windows 帐户中记住这次输入？输入 Y 保存，回车仅用本次  ").strip().lower() == "y"
    except (EOFError, KeyboardInterrupt):
        return False
    for label, variable, target, account, value in entries:
        os.environ[variable] = value
        if remember:
            saved = windows_credentials.save(target, value, account=account)
            print(f"{label}已保存到 Windows 凭据管理器。" if saved else f"{label}暂未保存，本次仍可使用。")
    return True


def bind_preview(address, port, *, portable):
    candidates = range(port, min(port + 10, 65536)) if portable and port else (port,)
    for candidate in candidates:
        try:
            return LocalHTTPServer((address, candidate), Handler)
        except OSError as error:
            last_error = error
    raise last_error


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int)
    parser.add_argument("--open", action="store_true")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--lan", type=IPv4Address, metavar="IPV4", help="bind a public-content preview to one private LAN address")
    mode.add_argument("--share", action="store_true", help="run a separate public HTTPS instance")
    mode.add_argument("--dev-origin", metavar="DOMAIN", help=argparse.SUPPRESS)
    mode.add_argument("--cloud-origin", metavar="HTTPS_URL", help="serve the demo behind the cloud platform's HTTPS ingress")
    mode.add_argument("--cloud", action="store_true", help="use ROAM_CLOUD_ORIGIN behind an HTTPS ingress")
    parser.add_argument("--loopback", action="store_true", help="only accept cloud traffic from a local reverse proxy")
    mode.add_argument("--portable", action="store_true", help="start the self-contained, loopback-only Windows edition")
    parser.add_argument("--configure-online", action="store_true", help="enter keys for this portable session")
    parser.add_argument("--relay", choices=["cloudflare", "ssh", "github"], default="cloudflare", help="relay for --share")
    parser.add_argument("--cloudflared", type=Path, metavar="EXE", help="cloudflared executable for --share")
    parser.add_argument("--devtunnel", type=Path, metavar="EXE", help="Microsoft relay executable for --relay github")
    parser.add_argument("--hostname", metavar="DOMAIN", help="public hostname for a named Cloudflare tunnel")
    parser.add_argument("--tunnel-id", metavar="ID", help="Cloudflare tunnel UUID or Microsoft Dev Tunnel ID")
    args = parser.parse_args()
    if args.cloud:
        args.cloud_origin = os.environ.get("ROAM_CLOUD_ORIGIN", "").strip()
    if args.cloud_origin is not None and not args.cloud_origin.strip():
        parser.error("请先设置 ROAM_CLOUD_ORIGIN，填写独立站点的 HTTPS 域名。")
    if args.loopback and not args.cloud_origin:
        parser.error("--loopback requires --cloud or --cloud-origin")
    if args.port is None:
        try:
            args.port = int(os.environ.get("PORT", "4174")) if args.cloud_origin else 4174
        except ValueError:
            parser.error("PORT must be a valid port number")
    if args.configure_online and not args.portable:
        parser.error("--configure-online requires --portable")
    if not 0 <= args.port <= 65535:
        parser.error("--port must be between 0 and 65535")
    if args.hostname is not None or args.tunnel_id is not None:
        cloudflare_route = args.relay == "cloudflare" and args.hostname and args.tunnel_id
        dev_route = args.relay == "github" and args.hostname is None and args.tunnel_id
        if not args.share or not (cloudflare_route or dev_route):
            parser.error("use --share --hostname DOMAIN --tunnel-id UUID or --share --relay github --tunnel-id ID")
    if args.share:
        from backend.share_gateway import run_share
        executable = {"github": args.devtunnel, "cloudflare": args.cloudflared, "ssh": None}[args.relay]
        return run_share(LocalHTTPServer, Handler, relay=args.relay, executable=executable, open_browser=args.open,
                         hostname=args.hostname or "", tunnel_id=args.tunnel_id or "")
    if args.dev_origin:
        from backend.share_gateway import serve_dev_origin
        return serve_dev_origin(LocalHTTPServer, Handler, args.dev_origin)
    if args.cloud_origin:
        from backend.share_gateway import serve_cloud_origin
        host = "127.0.0.1" if args.loopback else "0.0.0.0"
        return serve_cloud_origin(LocalHTTPServer, Handler, args.cloud_origin, args.port, host=host)
    if args.lan and not any(args.lan in network for network in PRIVATE_LAN):
        parser.error("--lan requires a private LAN IPv4 address")
    if args.portable and args.configure_online and not configure_portable_services():
        return 1
    address = str(args.lan) if args.lan else "127.0.0.1"
    url = f"http://{address}:{args.port}"
    try:
        server = bind_preview(address, args.port, portable=args.portable)
    except OSError:
        if args.portable:
            print("端口暂不可用。关闭占用端口的程序，或以 --port 指定另一个本机端口。", flush=True)
            return 1
        print(f"Unable to listen at {url}. Check the address and port.")
        if args.open and not args.lan:
            webbrowser.open(url)
        return
    port = server.server_address[1]
    if args.portable and args.port and port != args.port:
        print(f"{args.port} 端口已占用，已切换到 {port}。", flush=True)
    url = f"http://{address}:{port}"
    server.portable = args.portable
    server.lan_preview = args.lan is not None
    if server.portable:
        map_ready = baidu_map_proxy.managed_key() or map_config()["available"]
        map_status = "已配置" if map_ready else "待配置"
        ai_status = "已配置" if whu_maas.available() else "待配置"
        print(f"百度地图{map_status} · 武大 AI {ai_status}", flush=True)
    if not server.lan_preview:
        crawler.start()
        activities.start()
    print(f"Preview: {url}", flush=True)
    if args.open:
        Timer(.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if not server.lan_preview:
            crawler.STOP.set()
            activities.stop()
        character_similarity.close()
        server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
