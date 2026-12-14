"""本地构造媒体响应和时钟，测试过程中不访问外部服务。"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
import json
from threading import Event
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

from backend import news_domestic as media, news_providers as providers
from backend.news_relevance import scope_for


def chinanews(*rows):
    text = "<script>var docArr = " + json.dumps(rows) + "; render(docArr);</script>"
    return text.encode("utf-8-sig")


def bjnews(*rows):
    return json.dumps({"status": True, "data": {"data": rows}}).encode()


class DomesticArticleTests(unittest.TestCase):
    scope = scope_for("你的名字重映")
    stamp = "2026-01-01 03:04:05"
    article = "www.chinanews.com.cn/cul/2026/01-01/12345.shtml"
    title = "动画电影《你的名字。》复映"

    def test_only_request_the_chinese_work_name_and_encode_query_values(self):
        scope = scope_for("Your Name. 重映")
        for source, host, path, key in (
            ("chinanews", "sou.chinanews.com.cn", "/search/news", "q"),
            ("bjnews", "s.bjnews.com.cn", "/bjnews/getlist", "bwsk"),
        ):
            url = urlsplit(media.search_url(source, scope))
            self.assertEqual((url.scheme, url.netloc, url.path), ("https", host, path))
            self.assertEqual(parse_qs(url.query)[key], ["你的名字"])
            topic = scope_for("动画 & 音乐")
            self.assertEqual(parse_qs(urlsplit(media.search_url(source, topic)).query)[key], [topic.query])

    def test_chinanews_local_day_title_highlights_filter_and_deduplication(self):
        row = {"title": [None, "", "动画电影《&lt;em&gt;你的名字。&lt;/em&gt;》复映"],
               "url": "http://" + self.article + "?from=search#top", "createtime": self.stamp}
        payload = chinanews(
            None, False, {}, {**row, "title": "动画电影《你的名字。》发行画册"},
            {**row, "pubtime": "0001-01-01 00:00:00"}, {**row, "pubtime": {"unexpected": 1}},
            row, {**row, "url": "https://" + self.article},
        )
        result, = media.parse("chinanews", payload, self.scope)
        self.assertEqual(result["title"], self.title)
        self.assertEqual(result["published"], "2026-01-01")
        self.assertEqual(result["publishedAt"], "2025-12-31T19:04:05+00:00")
        self.assertEqual(result["url"], "https://" + self.article)
        self.assertEqual((result["source"], result["linkType"]), ("中国新闻网", "publisher"))
        self.assertFalse(result["official"] or result["isEvent"])

    def test_bjnews_uses_checked_mobile_link_if_desktop_link_is_invalid(self):
        mobile = "https://m.bjnews.com.cn/detail/123456.html"
        info = {"detail_url": {"pc_url": "https://example.invalid/detail/123456.html", "m_url": mobile},
                "title": self.title, "publish_time": self.stamp}
        payload = bjnews(None, {}, {"_source": []}, {"_source": {"detail_url": 1}}, {"_source": info})
        result, = media.parse("bjnews", payload, self.scope)
        self.assertEqual((result["source"], result["url"]), ("新京报", mobile))

    def test_only_direct_article_links_from_the_publisher(self):
        links = ("//" + self.article, "file://" + self.article, "https://[" + self.article,
                 "https://www.chinanews.com.cn.example.invalid/a/123.shtml",
                 "https://www.chinanews.com.cn@other.invalid/a/123.shtml",
                 "https://www.chinanews.com.cn/../a/123.shtml",
                 "https://www.chinanews.com.cn/a/123.shtml/extra",
                 "https://www.bjnews.com.cn/detail/1234.html")
        payload = chinanews(*({"title": self.title, "url": link, "pubtime": self.stamp} for link in links))
        self.assertEqual(media.parse("chinanews", payload, self.scope), [])

    def test_invalid_pages_are_distinguished_from_valid_empty_results(self):
        for provider, payload in (
            ("bjnews", b'{"status":true,"data":null}'), ("bjnews", b'{"status":false}'),
            ("bjnews", b'{"status":true,"data":{"data":{}}}'), ("bjnews", b"\xff"),
            ("chinanews", b"var docArr = load()"), ("chinanews", b"<html>error</html>"),
            ("chinanews", b"var docArr=[];" + b" " * media.LIMIT), ("bjnews", None),
        ):
            with self.subTest(provider=provider), self.assertRaises(ValueError):
                media.parse(provider, payload, self.scope)
        self.assertEqual(media.parse("chinanews", chinanews(), self.scope), [])
        self.assertEqual(media.parse("bjnews", bjnews(), self.scope), [])

    @patch.object(media, "build_opener")
    def test_read_checks_response_before_reading_and_never_follows_redirects(self, opener):
        url = media.search_url("bjnews", self.scope)
        response = Mock(status=200, url=url)
        response.read.return_value = bjnews()
        opener.return_value.open.return_value = nullcontext(response)
        self.assertEqual(media.read("bjnews", self.scope), [])
        response.read.assert_called_once_with(media.LIMIT + 1)
        self.assertEqual(opener.return_value.open.call_args.kwargs["timeout"], 4)
        handler, = opener.call_args.args
        self.assertIsNone(handler.redirect_request(None, None, 302, "", {}, "https://example.invalid"))
        for response.status, response.url in ((206, url), (200, "https://example.invalid/")):
            with self.assertRaises(ValueError):
                media.read("bjnews", self.scope)
        self.assertEqual(response.read.call_count, 1)


class NewsProviderTests(unittest.TestCase):
    first, second, third = map(scope_for, ("你的名字", "航海王", "机甲 动画"))

    def setUp(self):
        self.now = 10.0
        clock = patch.multiple(providers, monotonic=lambda: self.now, sleep=self.advance)
        clock.start()
        self.addCleanup(clock.stop)

    def advance(self, seconds):
        self.now += seconds

    def desk(self, *sources):
        desk = providers.NewsDesk(sources)
        self.addCleanup(desk.close)
        return desk

    def test_quick_switch_waits_for_short_cooldown_only(self):
        calls = []

        def read(scope, _):
            calls.append((scope.query, self.now))
            return [{"title": scope.query}]

        slow = Mock(return_value=[])
        desk = self.desk(providers.NewsProvider("短间隔", read), providers.NewsProvider("长间隔", slow, interval=5.1))
        self.assertEqual(len(desk.lookup(self.first, False, False)), 2)
        results = desk.lookup(self.second, False, False)
        self.assertEqual(results["短间隔"].rows[0]["title"], self.second.query)
        self.assertEqual(calls, [(self.first.query, 10.0), (self.second.query, 11.05)])
        self.assertNotIn("长间隔", results)
        slow.assert_called_once()

    def test_media_fetches_one_work_and_filters_each_city_without_mutating_cache(self):
        rows = [{"title": "《时光代理人》广州原画展"}, {"title": "《时光代理人》上海音乐剧"}]
        read = Mock(return_value=rows)
        desk = self.desk(providers.NewsProvider("本地媒体", read, interval=5, shared_activities=True, work_headlines=True))
        for query, expected, activity in (("上海 LINK CLICK", rows[1:], False), ("时光代理人 原画展", rows[:1], True),
                                          ("时光代理人 北京", [], False), ("时光代理人", rows, False)):
            self.assertEqual(desk.lookup(scope_for(query), activity, False)["本地媒体"].rows, expected)
        read.assert_called_once()
        self.assertEqual(read.call_args.args[0].terms, ())

    def test_stale_work_response_is_filtered_for_the_current_query(self):
        rows = [{"title": "《罗小黑战记》上海"}, {"title": "《罗小黑战记》北京"}]
        read = Mock(side_effect=[rows, OSError()])
        desk = self.desk(providers.NewsProvider("本地媒体", read, ttl=2, work_headlines=True))
        desk.lookup(scope_for("罗小黑 上海"), False, False)
        self.advance(6)
        result = desk.lookup(scope_for("北京 罗小黑战记"), False, False)["本地媒体"]
        self.assertEqual(result.rows, rows[1:])
        self.assertTrue(result.stale)

    def test_first_usable_report_does_not_block_for_a_slow_primary_source(self):
        release = Event()
        def slow(*args):
            release.wait(3)
            return [{"title": "稍后报道"}]
        desk = self.desk(providers.NewsProvider("慢源", slow),
                         providers.NewsProvider("快源", lambda *_: [{"title": "首发"}]))
        desk.followup = .05
        with ThreadPoolExecutor(max_workers=1) as pool:
            result = pool.submit(desk.lookup, self.first, False, False)
            try:
                self.assertEqual(list(result.result(timeout=1)), ["快源"])
            finally:
                release.set()
        self.assertEqual(desk.lookup(self.first, False, False)["慢源"].rows, [{"title": "稍后报道"}])

    def test_share_activities_only_when_supported_and_keep_qualifiers_separate(self):
        domestic, rss = Mock(return_value=[]), Mock(return_value=[])
        desk = self.desk(providers.NewsProvider("媒体", domestic, interval=0, shared_activities=True),
                         providers.NewsProvider("聚合", rss, interval=0))
        for query, activities in (("你的名字", False), ("你的名字", True), ("你的名字重映", False),
                                  ("你的名字预告", False), ("你的名字 复映", False)):
            desk.lookup(scope_for(query), activities, False)
        self.assertEqual(domestic.call_count, 3)
        self.assertEqual(rss.call_count, 4)

    def test_inflight_lookup_is_shared_with_one_extra_slot_for_new_query(self):
        entered, release = Event(), Event()
        calls = []

        def read(scope, _):
            calls.append(scope.query)
            entered.set()
            release.wait(3)
            return [{"title": scope.query}]

        source = providers.NewsProvider("媒体", read)
        with ThreadPoolExecutor(max_workers=2) as pool:
            try:
                first = source.submit(pool, self.first, False, False)
                self.assertTrue(entered.wait(1))
                self.assertIs(first, source.submit(pool, self.first, False, True))
                second = source.submit(pool, self.second, False, False)
                self.assertIs(second, source.submit(pool, self.second, False, False))
                self.assertIsNone(source.submit(pool, self.third, False, False).result(timeout=0.1))
                self.assertEqual(calls, [self.first.query])
            finally:
                release.set()
            self.assertEqual(second.result(timeout=2).rows[0]["title"], self.second.query)
        self.assertEqual(calls, [self.first.query, self.second.query])

    def test_first_failure_stops_waiting_query_and_keeps_other_provider_available(self):
        entered, release = Event(), Event()

        def fail(*args):
            entered.set()
            release.wait(3)
            raise OSError("unavailable")

        read = Mock(side_effect=fail)
        source = providers.NewsProvider("异常", read)
        with ThreadPoolExecutor(max_workers=2) as pool:
            try:
                first = source.submit(pool, self.first, False, False)
                self.assertTrue(entered.wait(1))
                second = source.submit(pool, self.second, False, False)
            finally:
                release.set()
            self.assertIsNone(first.result(timeout=2))
            self.assertIsNone(second.result(timeout=2))
        desk = self.desk(source, providers.NewsProvider("正常", lambda *_: []))
        self.assertEqual(list(desk.lookup(self.third, False, False)), ["正常"])
        read.assert_called_once()

    def test_timeout_can_only_fall_back_to_the_same_query(self):
        entered, release = Event(), Event()

        def read(*args):
            if entered.is_set():
                release.wait(3)
            return [{"title": "缓存标题"}]

        source = providers.NewsProvider("媒体", read, interval=0)
        desk = self.desk(source)
        original = desk.lookup(self.first, False, False)["媒体"]
        entered.set()
        self.advance(5)
        desk.timeout = 0.04
        try:
            result = desk.lookup(self.first, False, True)["媒体"]
            self.assertTrue(result.stale)
            self.assertEqual((result.at, result.rows), (original.at, original.rows))
            # 另一个用户正常浏览时，尚在有效期内的缓存不必等强制刷新。
            self.assertEqual(desk.lookup(self.first, False, False)["媒体"], original)
            self.assertEqual(desk.lookup(self.second, False, False), {})
        finally:
            release.set()

    def test_invalid_refresh_does_not_replace_cache_and_expiration_is_enforced(self):
        read = Mock(side_effect=[[{"title": "上次成功"}], None])
        source = providers.NewsProvider("媒体", read, ttl=4, stale_ttl=10)
        desk = self.desk(source)
        original = desk.lookup(self.first, False, False)["媒体"]
        self.assertEqual(desk.lookup(self.first, False, True)["媒体"], original)
        self.advance(4)
        result = desk.lookup(self.first, False, False)["媒体"]
        self.assertTrue(result.stale)
        self.assertEqual(result.at, original.at)
        self.advance(6)
        self.assertEqual(desk.lookup(self.first, False, False), {})
        self.assertEqual(read.call_count, 2)

    def test_cache_evicts_oldest_and_remembers_successful_empty_results(self):
        read = Mock(return_value=[])
        desk = self.desk(providers.NewsProvider("媒体", read, interval=0, limit=2))
        for scope in (self.first, self.second, self.second, self.third, self.first):
            self.assertEqual(desk.lookup(scope, False, False)["媒体"].rows, [])
        self.assertEqual(read.call_count, 4)


if __name__ == "__main__":
    unittest.main()
