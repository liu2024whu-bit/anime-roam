from io import BytesIO
from json import loads
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest import TestCase
from unittest.mock import MagicMock, patch
from wsgiref.util import setup_testing_defaults

from backend import beijing_ai
from backend.share_access import ShareAccess, Services
from backend.share_gateway import SHARE_INSTANCE_HEADER, _cloudflare_command, _cloudflare_route, _confirm, public_portal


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
        with patch.dict(beijing_ai.os.environ, {"ROAM_WHU_API_KEY": "test-host-only"}):
            self.assertEqual(beijing_ai.api_key(), "test-host-only")
            with beijing_ai.visitor_credentials(""):
                self.assertFalse(beijing_ai.available())
                with beijing_ai.visitor_credentials("test-guest-only"):
                    self.assertEqual(beijing_ai.api_key(), "test-guest-only")
            self.assertEqual(beijing_ai.api_key(), "test-host-only")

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
