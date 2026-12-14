from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import unquote, urlsplit

from tools import check_sources as probe


class SourceCheckTests(TestCase):
    def test_no_requests_without_explicit_opt_in_or_with_custom_query(self):
        with (patch.object(probe, "fetch") as fetch, redirect_stdout(StringIO()),
              redirect_stderr(StringIO())):
            self.assertEqual(probe.main([]), 0)
            for args in (["--on"], ["--online", "--query", "额外输入"]):
                with self.assertRaises(SystemExit):
                    probe.main(args)
        fetch.assert_not_called()

    def test_fixed_public_sources_each_receive_a_single_anonymous_lookup(self):
        hosts = {urlsplit(source.url).hostname for source in probe.SOURCES}
        self.assertEqual(hosts, {
            "v.qq.com", "search.bilibili.com", "so.iqiyi.com", "so.youku.com", "so.mgtv.com",
            "www.acfun.cn", "api.bgm.tv", "show.bilibili.com", "sou.chinanews.com.cn",
            "s.bjnews.com.cn", "www.chinafilmnews.cn", "api.bilibili.com",
        })
        self.assertEqual(len({s.url for s in probe.SOURCES}), 14)
        for source in probe.SOURCES:
            with self.subTest(site=source.name), patch.object(probe, "HTTPSConnection") as connection:
                url = urlsplit(source.url)
                self.assertEqual(url.scheme, "https")
                self.assertFalse(url.username or url.password)
                client = connection.return_value
                response = client.getresponse.return_value
                response.status = 302
                state, reason, _ = probe.check(source)
                if source.provider == "tls":
                    self.assertEqual(state, probe.CONNECTED)
                    client.connect.assert_called_once()
                    client.request.assert_not_called()
                    client.close.assert_called_once()
                    continue
                self.assertEqual(state, probe.REDIRECT)
                self.assertIn("302", reason)
                client.request.assert_called_once()
                request = client.request.call_args
                headers = {"User-Agent", "Accept"}
                if url.hostname == "api.bgm.tv":
                    headers.add("Content-Type")
                    self.assertEqual(request.args[0], "POST")
                    self.assertEqual(url.path, "/v0/search/" + source.provider)
                    data = json.loads(request.kwargs["body"])
                    self.assertEqual(data["keyword"], source.title)
                    self.assertFalse(data["filter"]["nsfw"])
                    if source.provider == "subjects":
                        self.assertEqual(data["filter"]["type"], [2])
                else:
                    self.assertEqual(request.args[0], "GET")
                    self.assertIn(source.title, unquote(source.url))
                self.assertEqual(set(request.kwargs["headers"]), headers)
                response.read.assert_not_called()
                client.close.assert_called_once()

    def test_echoed_query_script_and_outside_links_are_not_hits(self):
        source = next(item for item in probe.SOURCES if item.name == "爱奇艺")
        echo = """<html><title>搜索 罗小黑战记</title><input value="罗小黑战记">
                  <script>let q = '罗小黑战记';</script><a href="/subject_search/1">罗小黑战记</a>
                  <a href="https://www.iqiyi.com.example.invalid/v_123.html">罗小黑战记</a></html>"""
        self.assertEqual(probe.classify(source, 200, echo.encode())[0], probe.RETURNED)
        found = '<a href="https://www.iqiyi.com/v_123.html"><b>罗小黑</b>战记</a>'
        self.assertEqual(probe.classify(source, 200, found.encode())[0], probe.CONFIRMED)

    def test_bangumi_requires_id_and_name_on_the_same_public_entry(self):
        for source in (s for s in probe.SOURCES if s.identifier):
            unseen = [{"id": source.identifier, "name": "同名误选", "type": 2},
                      {"id": 123, "name": source.title, "type": 2},
                      {"id": source.identifier, "name": source.title, "type": 2, "nsfw": True}]
            if source.provider == "subjects":
                unseen.append({"id": source.identifier, "name": source.title, "type": 1})
            def encoded():
                return json.dumps({"data": unseen}).encode()
            self.assertEqual(probe.classify(source, 200, b'{"error":true}')[0], probe.FAILED)
            self.assertEqual(probe.classify(source, 200, encoded())[0], probe.RETURNED)
            unseen.append({"id": source.identifier, "name": source.title, "type": 2})
            expected = probe.CHARACTER if source.provider == "characters" else probe.CONFIRMED
            self.assertEqual(probe.classify(source, 200, encoded())[0], expected)

    def test_bangumi_checks_are_sequential_and_stop_after_refusal(self):
        sources = [s for s in probe.SOURCES if s.identifier]
        with patch.object(probe, "SOURCES", sources), patch.object(probe, "sleep") as wait:
            with patch.object(probe, "fetch", return_value=(429, b"")) as lookup:
                self.assertEqual([r[0] for _, r in probe.checks()], [probe.FAILED, probe.SKIPPED])
                lookup.assert_called_once()
                wait.assert_not_called()
            with patch.object(probe, "fetch", return_value=(200, b'{"data":[]}')):
                self.assertEqual([r[0] for _, r in probe.checks()], [probe.RETURNED, probe.RETURNED])
                wait.assert_called_once_with(1)
            with patch.object(probe, "fetch", return_value=(302, b"")), redirect_stdout(StringIO()) as out:
                self.assertEqual(probe.main(["--online"]), 0)
                self.assertIn("跳转待核", out.getvalue())
                self.assertNotIn("不可用", out.getvalue())

    def test_news_uses_the_actual_article_parser(self):
        source = next(item for item in probe.SOURCES if item.provider == "filmnews")
        page = '<title>文章搜索</title><a href="/Html/2026-08-09/123.html">动画《罗小黑战记》上映</a>'
        self.assertEqual(probe.classify(source, 200, page.encode())[0], probe.CONFIRMED)
        self.assertEqual(probe.classify(source, 200, page.replace("123.html", "redirect").encode())[0],
                         probe.RETURNED)

    def test_ticket_page_must_match_title_dates_and_venue(self):
        source = next(s for s in probe.SOURCES if s.provider == "tickets")
        row = {"id": 123, "project_name": "上海·时光代理人音乐剧", "city": "上海", "venue_name": "上海大剧院",
               "start_time": "2025-11-11", "end_time": "2025-11-13"}
        def state():
            data = json.dumps({"data": {"result": [row]}}).encode()
            return probe.classify(source, 200, data)[0]
        self.assertEqual(state(), probe.EVENT)
        row["venue_name"] = ""
        self.assertEqual(state(), probe.RETURNED)

    def test_refusal_and_connection_errors_do_not_hide_other_results(self):
        pages = [s for s in probe.SOURCES if not s.provider]
        for code, body in [(429, b""), (200, b""), (200, b"invalid"), (200, b"x" * (probe.LIMIT + 1)),
                           (200, "<html>请完成安全验证</html>".encode())]:
            self.assertEqual(probe.classify(pages[0], code, body)[0], probe.FAILED)

        def download(source):
            if source == probe.SOURCES[0]:
                raise TimeoutError("private details")
            return 200, b"<html><body></body></html>"
        with (patch.object(probe, "SOURCES", pages[:2]),
              patch.object(probe, "fetch", side_effect=download) as fetch, redirect_stdout(StringIO()) as out):
            self.assertEqual(probe.main(["--online"]), 1)
        self.assertEqual(fetch.call_count, 2)
        self.assertIn("超时", out.getvalue())
        self.assertNotIn("private details", out.getvalue())
        self.assertIn("页面返回 1 个", out.getvalue())
