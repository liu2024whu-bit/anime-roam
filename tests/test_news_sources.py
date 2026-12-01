import json
import unittest
from unittest.mock import Mock, patch
from xml.sax.saxutils import escape

from backend import crawler, news_search
from backend.news_relevance import scope_for


class NewsSourceTests(unittest.TestCase):
    def test_work_activity_search_keeps_verified_social_notice_and_ignores_release(self):
        source = next(row for row in crawler.SOURCES if row["id"] == "cn-btth-sina")
        html = """
        <a class="post-link" href="/news/detail/5367057140161822.html">
          <span class="uname">斗破苍穹动画官方</span><span class="time">2026-11-19 20:00</span>
          <span class="post-text">#斗破苍穹动画# 奇谷米线下打卡预约已开启。</span>
        </a>
        <a class="post-link" href="/news/detail/5367615821973405.html">
          <span class="uname">斗破苍穹动画官方</span><span class="time">2026-11-22 12:00</span>
          <span class="post-text">《斗破苍穹剧场版》腾讯视频正式上线。</span>
        </a>
        """
        with patch.object(crawler, "read_url", return_value=html.encode()):
            records = crawler.fetch_source(source)
        self.assertEqual(len(records), 2)
        events = news_search.with_notices({"query": "斗破苍穹", "items": []}, records, [source], activities=True)
        self.assertEqual([item["category"] for item in events["items"]], ["活动公告"])
        self.assertFalse(events["items"][0]["isEvent"])

    def test_discovers_culture_articles_from_official_index_only(self):
        source = next(row for row in crawler.SOURCES if row["id"] == "shanghai-culture")
        first = "/yshd/20261106/66296a9919534fd4afc618bd90ae1b66.html"
        second = "/yshd/20261029/e148e2ad39a04f67949ce83b8e98df24.html"
        html = f"""
        <a href="{second}">以漫画观时代</a>
        <a href="{first}?from=index">中国漫画百年回眸巡展</a>
        <a href="/yshd/20261113/{'c' * 32}.html">绘画和雕塑展</a>
        <a href="https://example.test{first}">动漫展</a>
        """
        with patch.object(crawler, "read_url", return_value=html.encode()):
            self.assertEqual(crawler.discover_culture_articles(source), [
                "https://whlyj.sh.gov.cn" + first, "https://whlyj.sh.gov.cn" + second,
            ])

    def test_failed_refresh_keeps_last_success_time_and_records(self):
        source = {"id": "sample", "work": "general", "name": "公开公告", "url": "https://example.test/news", "kind": "html"}
        stamp = "2026-11-12T08:00:00+00:00"
        item = crawler.make_item(source, "漫画展公告", source["url"] + "/article", "2026-11-12")
        item["fetchedAt"] = stamp
        state = {"items": [item], "sources": [{"id": "sample", "ok": True, "updatedAt": stamp}],
                 "updatedAt": stamp, "refreshing": False}
        cache = Mock()
        with patch.multiple(crawler, state=state, SOURCES=[source], CACHE=cache), \
                patch.object(crawler, "fetch_source", side_effect=OSError):
            self.assertTrue(crawler.refresh())
            snapshot = crawler.snapshot()
            self.assertEqual(snapshot["updatedAt"], stamp)
            self.assertEqual(snapshot["status"], "cached")
            self.assertEqual(snapshot["items"][0]["url"], item["url"])
            (health,) = snapshot["sources"]
            self.assertEqual(health["updatedAt"], stamp)
            self.assertNotEqual(health["checkedAt"], stamp)
            self.assertEqual(health["status"], "cached")
            self.assertNotIn("items", crawler.snapshot(include_items=False))
            persisted = json.loads(cache.with_suffix.return_value.write_text.call_args.args[0])
            self.assertEqual(persisted["updatedAt"], stamp)
            cache.with_suffix.return_value.replace.assert_called_once_with(cache)

    def test_rank_matches_domain_instead_of_rss_source_name(self):
        rows = [
            ("名字冒充官网", "https://news.google.com/rss/articles/untrusted", "https://one-piece.com.example.org"),
            ("知名平台", "https://www.bilibili.com/video/fixture", "https://www.bilibili.com"),
            ("错误跳转", "https://example.org/fixture", "https://one-piece.com"),
            ("媒体报道", "https://news.google.com/rss/articles/press", "https://www.news.cn"),
            ("官方公告", "https://news.google.com/rss/articles/official", "https://one-piece.com"),
        ]
        entries = "".join(
            f'<item><title>{escape(title)}</title><link>{url}</link><source url="{source}">伪造显示名</source></item>'
            for title, url, source in rows
        )
        results = news_search.parse_rss(f"<rss><channel>{entries}</channel></rss>".encode("utf-8"))
        self.assertEqual([row["sourceTier"] for row in results], ["official", "press", "platform"])
        self.assertEqual(results[0]["source"], "ONE PIECE 官网")
        self.assertEqual([row["linkType"] for row in results], ["news-aggregator", "news-aggregator", "publisher"])

    def test_keeps_original_notice_before_aggregated_duplicate(self):
        source = {"id": "sample", "name": "官网", "url": "https://one-piece.com/news"}
        item = {"sourceId": "sample", "title": "ONE PIECE 电影消息", "url": "https://one-piece.com/news/sample"}
        duplicate = {**item, "url": "https://news.google.com/rss/articles/sample", "sourceTier": "official", "title": item["title"] + " - 官网"}
        results = news_search.with_notices({"query": "ONE PIECE", "items": [duplicate]}, [item], [source])
        self.assertEqual([row["url"] for row in results["items"]], [item["url"]])

    def test_same_words_in_unrelated_headlines_do_not_count_as_film_news(self):
        scope = scope_for("你的名字")
        self.assertEqual(scope.subject["id"], 160209)
        self.assertEqual(scope.provider_query, scope_for("《你的名字。》").provider_query)
        titles = (
            "我想记住你的名字 - 新华网",
            "我的身份证上有你的名字 | 平凡与英雄同行 - 新华网",
            "你的名字 - 新华网",
            "新海诚《你的名字。》动画电影重映 - 新华网",
        )
        items = "".join(
            f'<item><title>{escape(title)}</title><link>https://news.google.com/rss/articles/{i}</link>'
            '<source url="https://www.news.cn">新华网</source></item>'
            for i, title in enumerate(titles)
        )
        rows = news_search.parse_rss(f"<rss><channel>{items}</channel></rss>".encode(), scope)
        self.assertEqual([row["title"] for row in rows], ["新海诚《你的名字。》动画电影重映"])

    def test_title_alias_and_generic_anime_topic(self):
        self.assertEqual(scope_for("海贼王").subject["id"], scope_for("航海王").subject["id"])
        self.assertTrue(scope_for("海贼王").matches("漫画《ONE PIECE》连载纪念"))
        self.assertTrue(scope_for("机甲 原画").matches("机甲动画公布两张原画"))
        self.assertFalse(scope_for("机甲 原画").matches("机甲机器人白皮书附产品原画"))

    def test_joined_film_query_keeps_the_work_and_qualifier(self):
        scope = scope_for("《你的名字。》重映")
        self.assertEqual(scope.subject["id"], 160209)
        self.assertEqual(scope.provider_query, scope_for("你的名字重映").provider_query)
        self.assertTrue(scope.matches("《你的名字。》十周年在北美复映"))
        self.assertFalse(scope.matches("新海诚公布《你的名字。》新画集"))
        self.assertFalse(scope.matches("我想记住你的名字"))

    def test_film_qualifier_checks_original_title_and_aliases(self):
        scope = scope_for("海贼王电影")
        self.assertEqual(scope.subject["id"], 975)
        self.assertIn('"海贼王"', scope.provider_query)
        self.assertIn('"ONE PIECE"', scope.provider_query)
        self.assertTrue(scope.matches("ONE PIECE FILM RED 上映決定", "https://one-piece.com"))
        self.assertFalse(scope.matches("ONE PIECE 漫画连载", "https://one-piece.com"))

    def test_work_punctuation_still_filters_private_path_formats(self):
        title = "Fate/stay night [Unlimited Blade Works]"
        self.assertEqual(news_search.validate_query(title), title)
        self.assertEqual(news_search.validate_query("Home"), "Home")
        for private in ("C:/sample", "../sample", "documents/example", "folder/example.txt", "/example",
                        "example@example.invalid", "https://example.invalid", "示例路 22号"):
            with self.subTest(private=private), self.assertRaises(ValueError):
                news_search.validate_query(private)

    def test_reporting_comes_before_open_questions_within_a_source_tier(self):
        question = {"title": "《海贼王》下一部电影讲什么？", "sourceTier": "press", "published": "2026-11-25"}
        reporting = {"title": "剧场版《航海王之黄金城》登陆中国", "sourceTier": "press", "published": "2016-11-09"}
        self.assertEqual(news_search._rank([question, reporting]), [reporting, question])

    def test_unavailable_feed_keeps_verified_results_for_joined_title(self):
        with (
            patch.object(news_search, "_cached_searches", {}),
            patch.object(news_search, "_paused_until", 0.0),
            patch.object(news_search, "_last_started", 0.0),
            patch.object(news_search, "_read_rss", side_effect=OSError("test feed unavailable")),
        ):
            result = news_search.search("你的名字重映")
        self.assertEqual(result["subject"]["id"], 160209)
        self.assertEqual([row["source"] for row in result["items"]], ["GKIDS", "中国电影报"])
        self.assertTrue(result["error"])
