from io import BytesIO
from http.client import HTTPConnection
from json import loads
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
from unittest import TestCase
from unittest.mock import MagicMock, patch
from wsgiref.util import setup_testing_defaults

from backend import whu_maas
from backend.share_access import ShareAccess, Services
from backend.share_gateway import SHARE_INSTANCE_HEADER, _cloudflare_command, _cloudflare_route, _confirm, public_portal
from server import Handler, LocalHTTPServer


class ShareAccessTests(TestCase):
    def test_credentials_are_isolated_updated_and_cleared(self):
        access = ShareAccess()
        _, first = access.write("", {"ai": "test-visitor-a"})
        _, second = access.write("", {"ai": "test-visitor-b"})
        first, second = (cookie.split(";", 1)[0] for cookie in (first, second))
        self.assertEqual(access.read(first).ai_key, "test-visitor-a")
        self.assertEqual(access.read(second).ai_key, "test-visitor-b")
        self.assertEqual(access.read(""), Services())
        _, updated = access.write(first, {"map": "testMap00000000000"})
        self.assertEqual(access.read(first), Services())
        updated = updated.split(";", 1)[0]
        self.assertEqual(access.read(updated).ai_key, "test-visitor-a")
        self.assertTrue(access.read(updated).status()["map"])
        _, cleared = access.write(updated, {"clear": True})
        self.assertIn("Max-Age=0", cleared)
        self.assertEqual(access.read(updated), Services())
        self.assertEqual(access.read(second).ai_key, "test-visitor-b")

    def test_invalid_updates_preserve_keys_and_expired_cookies_do_not_work(self):
        access = ShareAccess()
        with patch("backend.share_access.monotonic", return_value=1):
            _, cookie = access.write("", {"ai": "test-visitor-a"})
            self.assertIn("Secure; HttpOnly; SameSite=Strict", cookie)
            self.assertNotIn("Max-Age", cookie)
            with self.assertRaises(ValueError):
                access.write(cookie, {"ai": "test\ninvalid"})
            self.assertTrue(access.read(cookie).status()["ai"])
        with patch("backend.share_access.monotonic", return_value=9999):
            access.expire()
            self.assertEqual(access.read(cookie), Services())

    def test_guest_context_never_falls_back_to_installed_credentials(self):
        with patch.dict(whu_maas.os.environ, {"ROAM_WHU_API_KEY": "test-host-only"}):
            self.assertEqual(whu_maas.api_key(), "test-host-only")
            with whu_maas.visitor_credentials(""):
                self.assertFalse(whu_maas.available())
                with whu_maas.visitor_credentials("test-guest-only"):
                    self.assertEqual(whu_maas.api_key(), "test-guest-only")
            self.assertEqual(whu_maas.api_key(), "test-host-only")

    def test_cloud_demo_ai_is_shared_without_replacing_a_visitors_credentials(self):
        access = ShareAccess(demo=True)
        access.host = "visit.example"
        _, personal_cookie = access.write("", {"ai": "test-visitor-only"})
        sent = []

        def extract():
            sent.append(whu_maas.api_key())
            return {"places": ["故宫博物院"]}

        with LocalHTTPServer(("127.0.0.1", 0), Handler) as server, \
                patch.dict(whu_maas.os.environ, {
                    "ROAM_WHU_API_KEY": "test-host-only", "ROAM_WHU_DEMO_KEY": "test-demo-only",
                }), patch("server.beijing_ai.extract", side_effect=extract):
            server.share_access = access
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()

            def request(method, path, cookie=""):
                connection = HTTPConnection("127.0.0.1", server.server_port, timeout=4)
                try:
                    connection.request(method, path, headers={"X-Roam-Gateway": access.bridge_key,
                                                               "Origin": access.origin, "Cookie": cookie})
                    response = connection.getresponse()
                    return response.status, loads(response.read())
                finally:
                    connection.close()

            try:
                status, services = request("GET", "/api/online-services")
                self.assertEqual(status, 200)
                self.assertTrue(services["managedAi"])
                self.assertFalse(services["ai"])
                self.assertTrue(request("GET", "/api/beijing-ai")[1]["available"])
                self.assertEqual(request("POST", "/api/beijing-ai"),
                                 (200, {"places": ["故宫博物院"]}))
                self.assertEqual(request("POST", "/api/beijing-ai", personal_cookie.split(";", 1)[0])[0], 200)
                self.assertEqual(sent, ["test-demo-only", "test-visitor-only"])
                access.demo = False
                self.assertFalse(request("GET", "/api/beijing-ai")[1]["available"])
                self.assertEqual(request("POST", "/api/beijing-ai")[0], 503)
            finally:
                server.shutdown()
                thread.join(timeout=4)

    def test_gateway_rejects_unrecognized_hosts_and_cross_origin_writes(self):
        access = ShareAccess()
        access.host = "share.example"
        gateway = public_portal(access, 1234)
        env = {}
        setup_testing_defaults(env)
        env.update(HTTP_HOST="another.example", HTTP_ORIGIN="https://another.example",
                   REQUEST_METHOD="POST", PATH_INFO="/api/online-services", CONTENT_LENGTH="2",
                   **{"wsgi.input": BytesIO(b"{}"), "wsgi.url_scheme": "https"})
        statuses = []

        def start(status, headers):
            statuses.append(status.split()[0])

        with patch("backend.share_gateway.HTTPConnection") as connect:
            list(gateway(env, start))
            env["HTTP_HOST"] = access.host
            list(gateway(env, start))
            env["wsgi.url_scheme"] = "http"
            env["REQUEST_METHOD"] = "GET"
            list(gateway(env, start))
            self.assertEqual(statuses, ["403", "403", "308"])
            connect.assert_not_called()

    def test_named_tunnel_only_routes_the_configured_hostname(self):
        identifier = "52da4743-ab60-4cce-9f70-f3b1af76ab4f"
        with TemporaryDirectory() as temporary, patch("backend.share_gateway.Path.home", return_value=Path(temporary)):
            with self.assertRaisesRegex(ValueError, "本机授权"):
                _cloudflare_route("roam.example.org", identifier)
            folder = Path(temporary) / ".cloudflared"
            folder.mkdir()
            credentials = folder / f"{identifier}.json"
            credentials.write_text("{}", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "请填写域名"):
                _cloudflare_route("https://roam.example.org/path", identifier)
            route = _cloudflare_route("Roam.Example.org.", identifier)
            command = _cloudflare_command("cloudflared", 4176, temporary, route)
            self.assertEqual(command[-2:], ["run", identifier])
            values = loads((Path(temporary) / "tunnel.yml").read_text(encoding="utf-8"))
            self.assertEqual(values["ingress"], [
                {"hostname": "roam.example.org", "service": "http://127.0.0.1:4176"},
                {"service": "http_status:404"},
            ])
            self.assertEqual(values["credentials-file"], str(credentials))

    def test_ready_check_distinguishes_this_launch_from_another_instance(self):
        access = ShareAccess()
        access.host = "roam.example.org"
        response = MagicMock(url=access.origin + "/api/online-services")
        response.read.return_value = b'{"sharing":true,"map":false,"ai":false}'
        response.headers = {SHARE_INSTANCE_HEADER: "another-instance"}
        finished = Event()
        with patch("backend.share_gateway.urlopen") as open_url, patch.object(finished, "wait", side_effect=lambda _: finished.set()):
            open_url.return_value.__enter__.return_value = response
            self.assertFalse(_confirm(access, finished))
            finished.clear()
            response.headers[SHARE_INSTANCE_HEADER] = access.instance_id
            self.assertTrue(_confirm(access, finished))
