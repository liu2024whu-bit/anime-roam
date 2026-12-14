"""云包验收。默认只在本机运行，--online 检查已部署的 HTTPS 入口。"""
from argparse import ArgumentParser
from contextlib import contextmanager
from hashlib import sha256
from http.client import HTTPConnection, HTTPSConnection, HTTPException
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.baidu_map_proxy import service_origin

SAMPLE = "insights/character-recognition/data/wuxian.jpg"


def configured_host():
    try:
        address = urlsplit(service_origin(os.environ.get("ROAM_CLOUD_ORIGIN", "")))
        if address.scheme == "https":
            return address.netloc
    except ValueError:
        pass
    raise ValueError("请设置 ROAM_CLOUD_ORIGIN，填写 HTTPS 域名，不带作品目录。")


@contextmanager
def offline_gateway():
    from backend.share_access import ShareAccess
    from backend.share_gateway import _start_gateway
    from server import Handler, LocalHTTPServer

    access = ShareAccess(demo=True)
    access.host = "roam.example.test"
    with LocalHTTPServer(("127.0.0.1", 0), Handler) as origin:
        gateway = _start_gateway(origin, access, 0, https_ingress=True)
        try:
            yield access.host, int(gateway.effective_port)
        finally:
            gateway.task_dispatcher.shutdown()
            gateway.close()
            origin.shutdown()


def fetch(host, port, path, mime, *, sample=None):
    if sample is not None and (not port or path != "/api/character-similarity?crop=selected"):
        raise ValueError("样图仅用于本机自检。")
    conn = HTTPConnection("127.0.0.1", port, timeout=35 if sample else 15) if port else HTTPSConnection(host, timeout=15)
    try:
        headers = {"Host": host, "Accept-Encoding": "identity"}
        if sample is not None:
            headers.update({"Content-Type": "application/octet-stream", "Origin": "https://" + host})
        conn.request("POST" if sample is not None else "GET", path, body=sample, headers=headers)
        response = conn.getresponse()
        content = response.headers.get_content_type()
        accepted = {"text/javascript", "application/javascript"} if mime == "text/javascript" else {mime}
        if response.status != 200 or content not in accepted:
            raise ValueError(f"{path} 返回 {response.status} {content}，预期 200 {mime}。请检查域名和转发路径。")
        data = response.read()
        if not data:
            raise ValueError(f"{path} 没有返回内容。")
        return data
    except (OSError, HTTPException) as exc:
        raise ValueError(f"{path} 连接失败（{type(exc).__name__}）。请核对 HTTPS 和服务进程。") from None
    finally:
        conn.close()


def check_model(host, port):
    from PIL import Image, ImageOps
    from backend import character_similarity

    try:
        with Image.open(ROOT / SAMPLE) as picture:
            crop = ImageOps.fit(picture.convert("RGBA"), (320, 320)).tobytes()
        result = json.loads(fetch(host, port, "/api/character-similarity?crop=selected",
                                  "application/json", sample=crop))
        roles = result["trainedCoverage"]["roleCount"]
        count = len(result["distances"])
        if roles < 12 or count < 289 or result.get("trainedRole") != "wuxian":
            raise ValueError("随包样图识别结果与预期不符，请核对模型与参考库。")
        print(f"已在本机试认「无限」，分类模型覆盖 {roles} 个角色，参考库含 {count} 个角色。")
    finally:
        character_similarity.close()


def require_full(status, inventory):
    missing = []
    if (not inventory.get("files") or
            sorted(inventory["files"]) != sorted(inventory.get("available", []))):
        missing.append("完整图集")
    for key, label in (("recognitionAvailable", "增强识图"), ("managedMap", "百度地图 ROAM_BAIDU_PROXY_AK"),
                       ("managedAi", "武大 AI ROAM_WHU_DEMO_KEY")):
        if status.get(key) is not True:
            missing.append(label)
    if missing:
        raise ValueError("完整部署仍缺少" + "、".join(missing) + "。请补齐后重试，保留原站入口。")


def check(host, port=None, *, full=False):
    def api(path):
        try:
            result = json.loads(fetch(host, port, path, "application/json"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise ValueError(f"{path} 未返回有效的 JSON。") from None
        if not isinstance(result, dict):
            raise ValueError(f"{path} 返回的数据格式异常。")
        return result

    if api("/healthz").get("status") != "ok":
        raise ValueError("后端健康检查失败。")
    works = api("/api/catalog?mode=search&scope=local&q=" + quote("斗破苍穹"))
    if not any(w.get("id") == 153197 for w in works.get("items", [])):
        raise ValueError("站内检索缺少《斗破苍穹》正篇。")
    if not api("/api/subject/153197/characters?scope=local").get("characters"):
        raise ValueError("站内角色列表未就绪。")
    status = api("/api/online-services")
    if status.get("sharing") is not True:
        raise ValueError("当前服务没有通过云端网关启动。")
    for path in ["/api/feed", "/api/activities"]:
        if not isinstance(api(path).get("items"), list):
            raise ValueError(f"{path} 的列表缺失。")
    for path, key in [("/api/map-config", "managedMap"), ("/api/announcement-ai", "managedAi")]:
        if api(path).get("available") is not status.get(key, False):
            raise ValueError(f"{path} 与服务配置状态不一致。")
    bundles = set()
    for page in ["/", "/insights/"]:
        html = fetch(host, port, page, "text/html").decode("utf-8")
        links = re.findall(r'"/_preview/([a-f0-9]{24}\.(?:js|css))"', html)
        if not any(link.endswith(".js") for link in links):
            raise ValueError(f"{page} 未找到云端合并脚本。请确认使用同一版本的 Python 服务。")
        bundles.update(links)
    expected = {}
    if full and not port:
        from backend.share_assets import prepare
        expected = prepare(ROOT)
        if {"/_preview/" + name for name in bundles} != {path for path in expected if path.startswith("/_preview/")}:
            raise ValueError("网站脚本或样式版本与交接包不同，请确认代理目标并清理旧页面缓存。")
    for name in sorted(bundles):
        path = "/_preview/" + name
        payload = fetch(host, port, path, "text/css" if name.endswith(".css") else "text/javascript")
        if expected and expected[path].body != payload:
            raise ValueError("网站返回的资源与当前版本不一致。")
    for name in ["platform-index", "platform-titles", "animation-index", "anime-tours", "activity-candidates"]:
        path = "data/" + name + ".json"
        payload = fetch(host, port, "/" + path, "application/json")
        json.loads(payload)
        if full and not port and payload != (ROOT / path).read_bytes():
            raise ValueError(f"{name} 数据版本与部署包不同，请核对网关缓存。")
    fetch(host, port, "/assets/fonts/OFL.txt", "text/plain")
    print(f"首页、漫游助手、{len(bundles)} 个合并资源、站内数据和后端接口已通过。")
    inventory = {}
    if port and (ROOT / "tools/build_cloud_demo.py").exists():
        print("当前为源码目录，可选图片清单在构建云端包时生成。")
    else:
        js = fetch(host, port, "/assets/optional-media.js", "text/javascript").decode("utf-8")
        inventory = json.loads(js.removeprefix("window.RoamOptionalMedia = ").strip().removesuffix(";"))
        print(f"可选图片已导入 {len(inventory['available'])}/{len(inventory['files'])} 张。")
    for key, label in [("managedMap", "百度地图"), ("managedAi", "武大 AI")]:
        print(label + ("已配置。" if status.get(key) else "未配置站点共用服务。"))
    if full:
        require_full(status, inventory)
        if api("/api/character-similarity").get("available") is not True:
            raise ValueError("增强识图接口未启用。")
        from tools.prepare_full_assets import verify
        print(f"本地发布文件校验通过，共 {verify(ROOT)} 个素材与模型文件。")
        if not port and sorted(inventory["available"]) != json.loads(
                (ROOT / "assets/optional-resources.json").read_text(encoding="utf-8"))["files"]:
            raise ValueError("线上素材清单与本次交接包不一致。")
        for name in (SAMPLE, "assets/game/tiles-table-plum-v1.webp"):
            mime = "image/jpeg" if name.endswith(".jpg") else "image/webp"
            if sha256(fetch(host, port, "/" + name, mime)).digest() != sha256((ROOT / name).read_bytes()).digest():
                raise ValueError(f"{name} 与交接包不一致。")
        if port:
            check_model(host, port)
    print("检查未调用付费服务。实际配额、域名授权和第三方连通性需在网页中复核。")


def main():
    parser = ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--online", action="store_true", help="检查 ROAM_CLOUD_ORIGIN 指定的站点")
    action.add_argument("--start", action="store_true", help="自检成功后启动云端服务")
    parser.add_argument("--full", action="store_true", help="要求地图、AI、图集和增强识图全部就绪")
    parser.add_argument("--loopback", action="store_true", help="只监听本机，供同机反向代理使用")
    args = parser.parse_args()
    if args.loopback and not args.start:
        parser.error("--loopback 需要搭配 --start")
    full = args.full or os.environ.get("ROAM_CLOUD_RECOGNITION") == "1"
    if full and not args.online:
        os.environ["ROAM_CLOUD_RECOGNITION"] = "1"
    try:
        if args.online or args.start:
            target = configured_host()
        if args.online:
            check(target, full=full)
        else:
            with offline_gateway() as (host, port):
                check(host, port, full=full)
        if args.start:
            sys.stdout.flush()
            command = [sys.executable, "-B", str(ROOT / "server.py"), "--cloud"]
            if args.loopback:
                command.append("--loopback")
            os.execv(sys.executable, command)
    except ImportError as exc:
        parser.error(f"缺少 {exc.name}。请先运行 python -m pip install -r requirements.txt")
    except (ValueError, KeyError, OSError, RuntimeError, TypeError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
