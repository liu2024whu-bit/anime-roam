from contextlib import redirect_stderr
from io import StringIO
import gzip
import json
import os
import sys
from threading import Thread
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import urlsplit
from wsgiref.util import setup_testing_defaults

from backend.baidu_map_proxy import service_origin
from backend.share_access import ShareAccess
from backend.share_gateway import public_portal
import server
from tools.check_cloud import configured_host, fetch, require_full
from tools.course_entry import entry_html


class CloudDeliveryTests(TestCase):
    def setUp(self):
        self.site = ShareAccess(demo=True)
        self.site.host = urlsplit(service_origin("https://Roam.example.test:443/")).netloc
        self.local = server.LocalHTTPServer(("127.0.0.1", 0), server.Handler)
        self.local.share_access = self.site
        self.app = public_portal(self.site, self.local.server_port)
        worker = Thread(target=self.local.serve_forever, args=(0.02,), daemon=True)
        worker.start()
        self.addCleanup(self.local.server_close)
        self.addCleanup(worker.join, 2)
        self.addCleanup(self.local.shutdown)

    def request(self, path, host="roam.example.test", method="GET", query=""):
        env = {}
        setup_testing_defaults(env)
        env.update(HTTP_HOST=host, PATH_INFO=path, REQUEST_METHOD=method, QUERY_STRING=query)
        env["wsgi.url_scheme"] = "https"
        status = []
        body = b"".join(self.app(env, lambda code, headers: status.append(int(code.split()[0]))))
        return status[0], body

    def test_health_is_available_to_platform_probes_only_on_its_own_path(self):
        internal = "127.0.0.1:4174"
        code, body = self.request("/healthz", internal)
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(body), {"status": "ok"})
        self.assertEqual(self.request("/healthz", internal, "HEAD"), (200, b""))
        for path in ("/api/feed", "/healthz/other", "/"):
            self.assertEqual(self.request(path, internal)[0], 403)
        self.assertEqual(self.request("/healthz", internal, query="test=1")[0], 403)
        self.assertEqual(self.request("/healthz", internal, "POST")[0], 403)

    def test_public_index_revalidates_by_content_across_releases(self):
        def read_index(**extra):
            env = {}
            setup_testing_defaults(env)
            env.update(HTTP_HOST=self.site.host, PATH_INFO="/data/platform-titles.json",
                       HTTP_ACCEPT_ENCODING="gzip", **extra)
            env["wsgi.url_scheme"] = "https"
            result = []
            body = b"".join(self.app(env, lambda code, pairs: result.extend([int(code.split()[0]), dict(pairs)])))
            return result[0], result[1], body

        code, headers, body = read_index(HTTP_IF_MODIFIED_SINCE="Thu, 01 Jan 2099 00:00:00 GMT")
        self.assertEqual(code, 200)
        self.assertEqual(headers["Content-Encoding"], "gzip")
        self.assertEqual(headers["Cache-Control"], "private, no-cache")
        original = (server.ROOT / "data" / "platform-titles.json").read_bytes()
        self.assertEqual(gzip.decompress(body), original)
        self.assertLess(len(body), len(original) / 2)
        matched, cached, empty = read_index(HTTP_IF_NONE_MATCH=headers["ETag"])
        self.assertEqual((matched, cached["ETag"], empty), (304, headers["ETag"], b""))
        self.assertEqual(read_index(HTTP_IF_NONE_MATCH='W/"old-version"')[0], 200)

    def test_https_default_port_and_license(self):
        self.assertEqual(self.site.host, "roam.example.test")
        self.assertEqual(service_origin("https://roam.example.test:8443"), "https://roam.example.test:8443")
        for host in ("roam.example.test", "ROAM.example.test:443"):
            self.assertEqual(self.request("/assets/fonts/OFL.txt", host)[0], 200)
        self.assertEqual(self.request("/api/feed", "roam.example.test:8443")[0], 403)

    def test_self_check_rejects_an_html_page_in_place_of_json(self):
        with self.assertRaisesRegex(ValueError, "text/html"):
            fetch(f"127.0.0.1:{self.local.server_port}", self.local.server_port, "/", "application/json")


class CloudLaunchTests(TestCase):
    def test_entry_is_a_separate_https_origin_and_never_forwards_the_query(self):
        with patch.dict(os.environ, {"ROAM_CLOUD_ORIGIN": "https://Example.TEST:443/"}):
            page = entry_html(configured_host())
        self.assertIn('href="https://example.test/"', page)
        self.assertIn("location.replace", page)
        self.assertNotIn("location.search", page)
        self.assertNotIn("ROAM_", page)
        for invalid in ("http://localhost", "https://course.test/sub/", "https://course.test/?q=1", ""):
            with patch.dict(os.environ, {"ROAM_CLOUD_ORIGIN": invalid}), self.assertRaises(ValueError):
                configured_host()
        with self.assertRaises(ValueError):
            entry_html('example.test"><script>')

    def test_full_requires_both_services_and_a_complete_library(self):
        ready = {"managedMap": True, "managedAi": True, "recognitionAvailable": True}
        inventory = {"files": ["a", "b"], "available": ["b", "a"]}
        require_full(ready, inventory)
        for key in ready:
            with self.subTest(key=key), self.assertRaises(ValueError):
                require_full({**ready, key: False}, inventory)
        for invalid in ({}, {"files": [], "available": []}, {**inventory, "available": ["a", "a"]}):
            with self.assertRaises(ValueError):
                require_full(ready, invalid)

    def test_sample_probe_cannot_leave_loopback(self):
        with self.assertRaisesRegex(ValueError, "本机"):
            fetch("example.test", None, "/api/character-similarity?crop=selected",
                  "application/json", sample=b"test")

    def test_cloud_mode_uses_platform_port_and_loopback(self):
        settings = {"ROAM_CLOUD_ORIGIN": "https://roam.example.test", "PORT": "9123"}
        with patch.dict(os.environ, settings), patch.object(sys, "argv", ["server.py", "--cloud", "--loopback"]), \
                patch("backend.share_gateway.serve_cloud_origin", return_value=0) as serve:
            self.assertEqual(server.main(), 0)
        serve.assert_called_once_with(server.LocalHTTPServer, server.Handler, settings["ROAM_CLOUD_ORIGIN"],
                                      9123, host="127.0.0.1")

    def test_no_origin_never_falls_back_to_local_mode(self):
        with patch.dict(os.environ, {"ROAM_CLOUD_ORIGIN": ""}), patch.object(sys, "argv", ["server.py", "--cloud"]), \
                redirect_stderr(StringIO()) as log, self.assertRaises(SystemExit):
            server.main()
        self.assertIn("ROAM_CLOUD_ORIGIN", log.getvalue())
