"""Run the public preview through a bounded, loopback-only HTTPS gateway."""
from base64 import b64decode, b64encode
from collections import deque
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
from shutil import which
from socket import timeout as SocketTimeout
from subprocess import PIPE, STDOUT, Popen, TimeoutExpired, run
from tempfile import TemporaryDirectory
from threading import Event, Lock, Thread
from time import monotonic
from urllib.error import URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen
from uuid import UUID
import webbrowser
from zlib import compressobj

from .paths import ROOT
from . import character_similarity
from .baidu_map_proxy import STYLE_PATH, service_origin
from .share_access import ShareAccess
from .share_assets import prepare


QUICK_HOST = re.compile(r"\|\s+(https://([a-z0-9-]+\.trycloudflare\.com))\s+\|")
DEV_HOST = re.compile(r"https://([a-z0-9-]+-\d+\.[a-z0-9-]+\.devtunnels\.ms)/")
DEV_PORT = 4176
SSH_HOST = re.compile(r"https://([a-f0-9]{10,32}\.(?:app\.)?lhr\.life)(?=[\s/\x1b]|$)")
DNS_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
SHARE_INSTANCE_HEADER = "X-Roam-Share-Instance"
# https://localhost.run/docs/security
SSH_FINGERPRINT = "pG6qrBxubYfWa1Zadu/V0NUgjEDiBds/7e2xzte/QNM"
RESPONSE_HEADERS = {
    "cache-control", "content-length", "content-type", "last-modified", "location", "etag",
    "referrer-policy", "set-cookie", "x-content-type-options",
}
COMPRESSIBLE = {"text/css", "text/html", "text/javascript", "application/javascript", "image/svg+xml", "application/json"}
FORM_LIMIT = 2048
COMPARISONS_PER_MINUTE = 60


def _message(start_response, status, message, headers=()):
    body = json.dumps({"error": message}, ensure_ascii=False).encode("utf-8")
    start_response(status, [
        ("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"),
        ("Content-Length", str(len(body))), *headers,
    ])
    return [body]


def _body(response, connection, *, gzip=False):
    encoder = compressobj(wbits=31) if gzip else None
    try:
        while chunk := response.read(65536):
            yield encoder.compress(chunk) if encoder else chunk
        if encoder:
            yield encoder.flush()
    except (OSError, HTTPException):
        return
    finally:
        connection.close()


def _accepts_gzip(environ):
    for entry in environ.get("HTTP_ACCEPT_ENCODING", "").lower().split(","):
        coding, _, quality = entry.strip().partition(";")
        if coding.strip() == "gzip":
            try:
                return not quality or float(quality.strip().removeprefix("q=")) > 0
            except ValueError:
                return False
    return False


def _asset_response(start_response, asset, method, gzip):
    body = asset.gzip_body if gzip else asset.body
    headers = [
        ("Content-Type", asset.mime), ("Content-Length", str(len(body))), ("Vary", "Accept-Encoding"),
        ("Cache-Control", "public, max-age=31536000, immutable" if asset.immutable else "no-store"),
        ("Referrer-Policy", "strict-origin-when-cross-origin"),
        ("X-Content-Type-Options", "nosniff"), ("X-Robots-Tag", "noindex, nofollow"),
    ]
    if gzip:
        headers.append(("Content-Encoding", "gzip"))
    start_response("200 OK", headers)
    return [] if method == "HEAD" else [body]


class _ComparisonWindow:
    """Cap use of the one CPU worker without collecting visitor identifiers."""

    def __init__(self):
        self.times = deque()
        self.lock = Lock()

    def admit(self):
        with self.lock:
            now = monotonic()
            while self.times and self.times[0] <= now - 60:
                self.times.popleft()
            if len(self.times) >= COMPARISONS_PER_MINUTE:
                return False
            self.times.append(now)
            return True


def public_portal(access, port, assets=None):
    comparisons = _ComparisonWindow()

    def app(environ, start_response):
        host = environ.get("HTTP_HOST", "").lower().removesuffix(":443")
        method = environ["REQUEST_METHOD"]
        path, query = environ["PATH_INFO"], environ.get("QUERY_STRING", "")
        # Platform probes may use the internal container address as Host.
        probe = access.demo and path == "/healthz" and not query and method in {"GET", "HEAD"}
        if not access.host or (not probe and host != access.host):
            return _message(start_response, "403 Forbidden", "这个地址未启用外网分享。")
        if method not in {"GET", "HEAD", "POST"}:
            return _message(start_response, "405 Method Not Allowed", "请求方法无效。")
        if (not path.startswith("/") or path.startswith("//") or "\\" in path or "\0" in path or
                len(path) + len(query) > 3072 or query.count("&") > 30):
            return _message(start_response, "400 Bad Request", "地址格式有误。")
        target = quote(path, safe="/-._~", encoding="latin-1")
        if query:
            target += "?" + query
        if environ["wsgi.url_scheme"] != "https":
            if method in {"GET", "HEAD"}:
                return _message(start_response, "308 Permanent Redirect", "请使用 HTTPS。", (
                    ("Location", access.origin + target),
                ))
            return _message(start_response, "403 Forbidden", "请从 HTTPS 分享页面提交。")
        gzip = _accepts_gzip(environ)
        if method in {"GET", "HEAD"} and assets and path in assets:
            return _asset_response(start_response, assets[path], method, gzip)
        headers = {"X-Roam-Gateway": access.bridge_key, "Connection": "close"}
        for field in ("Cookie", "If-None-Match"):
            value = environ.get("HTTP_" + field.upper().replace("-", "_"))
            if value:
                headers[field] = value
        body = None
        if method == "POST":
            if environ.get("HTTP_ORIGIN") != access.origin or not (path.startswith("/api/") or path == STYLE_PATH):
                return _message(start_response, "403 Forbidden", "请从当前分享页面提交。")
            headers["Origin"] = access.origin
            headers["Content-Type"] = environ.get("CONTENT_TYPE", "application/octet-stream")
            try:
                length = int(environ.get("CONTENT_LENGTH") or "0")
            except ValueError:
                return _message(start_response, "400 Bad Request", "请求长度无效。")
            if path == character_similarity.API_PATH:
                if not character_similarity.cloud_enabled(access):
                    return _message(start_response, "403 Forbidden", "请先用浏览器识别。")
                if (length != character_similarity.PIXEL_BYTES or query not in {"", "crop=selected"}
                        or environ.get("CONTENT_TYPE") != "application/octet-stream"):
                    return _message(start_response, "400 Bad Request", "请提交当前识图选区。")
                if not comparisons.admit():
                    return _message(start_response, "429 Too Many Requests", "比对次数较多，请稍后再试。")
            elif not 0 <= length <= FORM_LIMIT:
                return _message(start_response, "413 Payload Too Large", "提交内容过长。")
            body = environ["wsgi.input"].read(length)
            if len(body) != length:
                return _message(start_response, "400 Bad Request", "提交内容不完整。")
            headers["Content-Length"] = str(len(body))
        connection = HTTPConnection("127.0.0.1", port, timeout=30 if path == character_similarity.API_PATH else 24)
        try:
            connection.request(method, target, body=body, headers=headers)
            response = connection.getresponse()
        except (OSError, HTTPException, ValueError):
            connection.close()
            return _message(start_response, "502 Bad Gateway", "本机的预览服务暂未响应。")
        response_headers = [(name, value) for name, value in response.getheaders() if name.lower() in RESPONSE_HEADERS]
        response_headers.append(("X-Robots-Tag", "noindex, nofollow"))
        if path == "/api/online-services":
            response_headers.append((SHARE_INSTANCE_HEADER, access.instance_id))
        compressible = (not path.startswith(("/api/", "/_BMapService/")) and response.status == 200 and
                        response.headers.get_content_type() in COMPRESSIBLE)
        if compressible:
            response_headers.append(("Vary", "Accept-Encoding"))
            if gzip:
                response_headers = [(name, value) for name, value in response_headers if name.lower() != "content-length"]
                response_headers.append(("Content-Encoding", "gzip"))
        start_response(f"{response.status} {response.reason}", response_headers)
        if method == "HEAD" or response.status in {204, 304}:
            connection.close()
            return []
        return _body(response, connection, gzip=compressible and gzip)
    return app


def _client(relay, executable):
    names = {"github": "devtunnel", "cloudflare": "cloudflared", "ssh": "ssh"}
    command = executable or (os.environ.get("ROAM_CLOUDFLARED") if relay == "cloudflare" else None) or which(names[relay])
    path = Path(command) if command else None
    tools = os.environ.get("ROAM_SHARE_TOOLS_ROOT")
    if not path and tools:
        root = Path(tools)
        if relay == "github":
            path = root / "microsoft-devtunnel" / "devtunnel.exe"
        elif relay == "cloudflare":
            path = max((root / "cloudflared").glob("*/cloudflared-windows-amd64.exe"), default=None)
    if not path or not path.is_file():
        name = "OpenSSH" if relay == "ssh" else names[relay]
        raise ValueError(f"找不到 {name}。请指定官方客户端的位置。")
    return str(path.resolve())


def _observe(process, access, finished, relay, diagnostics, *, discover_host=True):
    pattern = {"github": DEV_HOST, "cloudflare": QUICK_HOST, "ssh": SSH_HOST}[relay]
    for line in process.stdout:
        match = pattern.search(line)
        if discover_host and match:
            access.host = match[2 if relay == "cloudflare" else 1]
        if "status 429" in line:
            diagnostics["message"] = "Cloudflare 临时分享服务正在限流（429）。"
        elif relay == "github" and "user login" in line.lower():
            diagnostics["message"] = "请先在微软 Dev Tunnels 客户端用 GitHub 官方登录。"
    finished.set()


def _cloudflare_route(hostname, tunnel_id):
    try:
        host = hostname.strip().removesuffix(".").encode("idna").decode("ascii").lower()
        identifier = str(UUID(tunnel_id))
    except ValueError as error:
        raise ValueError("请填写已绑定的域名和 Cloudflare 隧道 UUID。") from error
    if (len(host) > 253 or not re.fullmatch(rf"(?:{DNS_LABEL}\.)+{DNS_LABEL}", host) or
            not any(char.isalpha() for char in host.rsplit(".", 1)[1])):
        raise ValueError("请填写域名，例如 roam.example.com。")
    credentials = Path.home() / ".cloudflared" / f"{identifier}.json"
    if not credentials.is_file():
        raise ValueError("找不到这个隧道的本机授权。请先通过 Cloudflare 官方客户端完成绑定。")
    return host, identifier, credentials


def _cloudflare_command(binary, port, temporary, route=None):
    config = Path(temporary) / "tunnel.yml"
    command = [binary, "tunnel", "--config", str(config), "--no-autoupdate", "--protocol", "http2",
               "--metrics", "127.0.0.1:0"]
    service = f"http://127.0.0.1:{port}"
    if route is None:
        config.write_text("{}\n", encoding="utf-8")
        return [*command, "--url", service]
    host, identifier, credentials = route
    values = {
        "tunnel": identifier,
        "credentials-file": str(credentials),
        "ingress": [{"hostname": host, "service": service}, {"service": "http_status:404"}],
    }
    config.write_text(json.dumps(values), encoding="utf-8")
    return [*command, "run", identifier]


def _check_dev_port(binary, tunnel_id):
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{2,127}", tunnel_id, re.I):
        raise ValueError("请填写次元漫游专用的微软隧道 ID。")
    result = run([binary, "port", "list", tunnel_id, "--json"], stdout=PIPE, stderr=PIPE, timeout=20)
    if result.returncode:
        output = result.stdout + result.stderr
        if re.search(rb"not logged|not signed|unauthenticated|not authenticated|user login", output, re.I):
            raise ValueError("微软隧道的授权已失效，请通过官方客户端重新登录。")
        raise ValueError("暂时无法读取微软固定隧道的端口，请检查授权和隧道 ID。")
    ports = json.loads(result.stdout)
    if isinstance(ports, dict):
        ports = ports.get("ports")
    if not (isinstance(ports, list) and len(ports) == 1 and isinstance(ports[0], dict) and
            ports[0].get("portNumber") == DEV_PORT and ports[0].get("protocol") == "http"):
        raise ValueError(f"次元漫游的微软隧道只支持一个 HTTP 分享端口 {DEV_PORT}。")


def _ssh_command(binary, port, temporary):
    scanner = which("ssh-keyscan")
    if not scanner:
        raise ValueError("找不到 OpenSSH 的主机校验工具。")
    try:
        keys = run([scanner, "-T", "5", "-t", "ed25519", "localhost.run"], stdout=PIPE, stderr=PIPE, timeout=10)
    except (OSError, TimeoutExpired) as error:
        raise ValueError("SSH 分享服务暂未连通。") from error
    for line in keys.stdout.decode("ascii", "ignore").splitlines():
        fields = line.split()
        if len(fields) != 3 or fields[:2] != ["localhost.run", "ssh-ed25519"]:
            continue
        try:
            actual = b64encode(sha256(b64decode(fields[2], validate=True)).digest()).decode("ascii").rstrip("=")
        except ValueError:
            continue
        if actual == SSH_FINGERPRINT:
            known = Path(temporary) / "known_hosts"
            known.write_text(line + "\n", encoding="ascii")
            return [
                binary, "-F", "none", "-T", "-o", "BatchMode=yes", "-o", "IdentityFile=none",
                "-o", "IdentityAgent=none", "-o", "PubkeyAuthentication=no", "-o", "StrictHostKeyChecking=yes",
                "-o", f'UserKnownHostsFile="{known}"', "-o", "GlobalKnownHostsFile=none",
                "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "ExitOnForwardFailure=yes",
                "-o", "ConnectTimeout=8", "-o", "ServerAliveInterval=20", "-o", "ServerAliveCountMax=2",
                "-R", f"80:127.0.0.1:{port}", "nokey@localhost.run", "--", "--inject-http-proxy-headers",
            ]
    raise ValueError("SSH 分享服务的主机身份未通过校验。")


def _confirm(access, finished, timeout=45):
    deadline = monotonic() + timeout
    while monotonic() < deadline and not finished.is_set():
        if access.host:
            url = access.origin + "/api/online-services"
            try:
                request = Request(url, headers={"Accept": "application/json"})
                with urlopen(request, timeout=3) as response:
                    data = json.loads(response.read(2048))
                    if (response.url == url and response.headers.get(SHARE_INSTANCE_HEADER) == access.instance_id and
                            isinstance(data, dict) and
                            data.get("sharing") is True and data.get("map") is False and data.get("ai") is False):
                        return True
            except (OSError, URLError, ValueError, SocketTimeout):
                pass
        finished.wait(1)
    return False


def _stop(process):
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=4)
        except TimeoutExpired:
            process.kill()
            process.wait()


def _start_gateway(origin, access, port, *, host="127.0.0.1", https_ingress=False):
    from waitress import create_server

    origin.share_access = access
    proxy = {} if https_ingress else {
        "trusted_proxy": "127.0.0.1",
        "trusted_proxy_headers": {"x-forwarded-proto", "x-forwarded-host"},
    }
    # Waitress rejects bodies at the threshold itself. Keep accepted crops in RAM.
    limit = character_similarity.PIXEL_BYTES if character_similarity.cloud_enabled(access) else FORM_LIMIT
    gateway = create_server(
        public_portal(access, origin.server_port, prepare(ROOT)),
        host=host, port=port, threads=8, connection_limit=64,
        max_request_body_size=limit + 1, inbuf_overflow=limit + 1,
        max_request_header_size=16384, channel_timeout=30,
        url_scheme="https" if https_ingress else "http", ident="AnimeRoam", **proxy,
    )
    Thread(target=origin.serve_forever, daemon=True).start()
    Thread(target=gateway.run, daemon=True).start()
    return gateway


def _serve_public_origin(server_type, handler, access, port, *, host="127.0.0.1", https_ingress=False):
    with server_type(("127.0.0.1", 0), handler) as origin:
        try:
            gateway = _start_gateway(origin, access, port, host=host, https_ingress=https_ingress)
        except (ImportError, OSError):
            print("无法启动访客网关。请检查 Waitress 和服务端口。", flush=True)
            return 1
        try:
            if https_ingress:
                from . import activities, crawler
                activities.start()
                crawler.start()
                print(f"演示服务 {access.origin}，入口端口 {gateway.effective_port}。", flush=True)
            else:
                print(access.instance_id, flush=True)
            wait = Event()
            while not wait.wait(10):
                access.expire()
        except KeyboardInterrupt:
            return 0
        finally:
            gateway.task_dispatcher.shutdown()
            gateway.close()
            origin.shutdown()
            character_similarity.close()


def serve_dev_origin(server_type, handler, hostname):
    match = DEV_HOST.fullmatch(f"https://{hostname}/")
    if not match or not hostname.split(".", 1)[0].endswith(f"-{DEV_PORT}"):
        print("固定地址与专用微软隧道端口不匹配。", flush=True)
        return 1
    access = ShareAccess()
    access.host = hostname
    return _serve_public_origin(server_type, handler, access, DEV_PORT)


def serve_cloud_origin(server_type, handler, origin, port, *, host="0.0.0.0"):
    try:
        address = urlsplit(service_origin(origin))
        if address.scheme != "https":
            raise ValueError("Expected an HTTPS origin")
    except ValueError:
        print("请指定云平台的完整 HTTPS 网址，只填写协议与域名。", flush=True)
        return 1
    access = ShareAccess(demo=True)
    access.host = address.netloc
    return _serve_public_origin(server_type, handler, access, port, host=host, https_ingress=True)


def run_share(server_type, handler, *, relay="cloudflare", executable=None, open_browser=False,
              hostname="", tunnel_id=""):
    try:
        from waitress import create_server
        binary = _client(relay, executable)
        fixed_route = _cloudflare_route(hostname, tunnel_id) if hostname else None
    except ImportError:
        print("外网分享需要 Waitress。请先安装项目的 requirements.txt。", flush=True)
        return 1
    except ValueError as error:
        print(error, flush=True)
        return 1
    dev_tunnel = tunnel_id if relay == "github" else ""
    if dev_tunnel:
        try:
            _check_dev_port(binary, dev_tunnel)
        except (OSError, TimeoutExpired, json.JSONDecodeError):
            print("暂时无法检查微软固定隧道端口，请稍后重试。", flush=True)
            return 1
        except ValueError as error:
            print(error, flush=True)
            return 1
    elif relay == "github":
        try:
            status = run([binary, "user", "show"], stdout=PIPE, stderr=STDOUT, timeout=7)
        except (OSError, TimeoutExpired):
            print("暂时无法检查微软 Dev Tunnels 登录状态。", flush=True)
            return 1
        if status.returncode or re.search(rb"not logged|not signed|not authenticated|unauthenticated", status.stdout, re.I):
            print("请先在微软 Dev Tunnels 客户端用 GitHub 官方登录（devtunnel user login -g）。", flush=True)
            return 1

    access, finished, diagnostics = ShareAccess(), Event(), {}
    if fixed_route:
        access.host = fixed_route[0]
    process = None
    with server_type(("127.0.0.1", 0), handler) as origin, TemporaryDirectory(prefix="roam-share-") as temporary:
        try:
            gateway = _start_gateway(origin, access, DEV_PORT if dev_tunnel else 0)
        except OSError:
            print("无法打开本机分享端口。请检查是否已运行同一个分享服务。", flush=True)
            return 1
        try:
            child_env = {
                name: value for name, value in os.environ.items()
                if not name.upper().startswith(("TUNNEL_", "CF_", "ROAM_", "BAIDU_"))
            }
            port = gateway.effective_port
            if relay == "github":
                command = [binary, "host", dev_tunnel] if dev_tunnel else [
                    binary, "host", "-p", str(port), "--protocol", "http", "--allow-anonymous",
                    "--host-header", "unchanged", "--origin-header", "unchanged",
                ]
            elif relay == "ssh":
                command = _ssh_command(binary, port, temporary)
            else:
                command = _cloudflare_command(binary, port, temporary, fixed_route)
            process = Popen(command, stdout=PIPE, stderr=STDOUT, text=True, encoding="utf-8", errors="replace", env=child_env)
            Thread(target=_observe, args=(process, access, finished, relay, diagnostics),
                   kwargs={"discover_host": fixed_route is None}, daemon=True).start()
            print("正在建立外网分享，正在核对 HTTPS 接口…", flush=True)
            if not _confirm(access, finished):
                unavailable = ("固定地址暂未连到本机。请检查域名绑定和隧道状态。" if fixed_route or dev_tunnel
                               else "外网分享暂未连通。请检查网络，再启动一次。")
                print(diagnostics.get("message", unavailable), flush=True)
                return 1
            origin_url = access.origin
            url = origin_url + "/#/"
            print(f"外网分享已就绪 {url}", flush=True)
            print("分享窗口保持运行时，手机可打开这个链接。按 Ctrl+C 结束分享。", flush=True)
            if open_browser:
                webbrowser.open(url)
            while not finished.wait(10):
                access.expire()
                if access.origin != origin_url and _confirm(access, finished, timeout=12):
                    origin_url = access.origin
                    print(f"外网分享地址已更新 {origin_url}/#/", flush=True)
            message = ("固定地址已暂停。重新启动分享即可恢复原地址。" if fixed_route or dev_tunnel
                       else "外网隧道已结束。重新启动可生成新的链接。")
            print(message, flush=True)
            return 1
        except KeyboardInterrupt:
            return 0
        except ValueError as error:
            print(error, flush=True)
            return 1
        except OSError:
            print("无法启动外网分享。请检查客户端和本机网络。", flush=True)
            return 1
        finally:
            _stop(process)
            gateway.close()
            origin.shutdown()
