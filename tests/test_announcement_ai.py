import json
from io import BytesIO
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

from backend import announcement_ai, crawler, notice_extraction
from server import Handler


class AnnouncementNotesTests(unittest.TestCase):
    def setUp(self):
        source = crawler.SOURCES[0]
        venue, city = next(iter(announcement_ai.PUBLIC_VENUES.items()))
        self.item = {
            "id": "aaaaaaaaaaaaaa",
            "url": "https://" + urlsplit(source["url"]).hostname + "/public-notice",
            "sourceId": source["id"],
            "work": "naruto",
            "published": "2026-11-30",
            "category": "活动",
            "excerpt": "两天的展览开放日期和场馆已公布。",
            "eventCandidates": [
                {"city": city, "venue": venue, "start": "2026-12-05", "end": "2026-12-06", "status": "ready"},
            ],
        }
        snapshot = patch.object(crawler, "snapshot", return_value={"items": [self.item]})
        snapshot.start()
        self.addCleanup(snapshot.stop)
        announcement_ai._answer.cache_clear()
        self.addCleanup(announcement_ai._answer.cache_clear)

    @staticmethod
    def response(summary):
        return {"model": "test-model", "choices": [
            {"message": {"content": json.dumps({"summary": summary, "checks": ["举办日期"]}, ensure_ascii=False)}},
        ]}

    def test_unconfigured_reader_still_shows_verified_public_notes(self):
        with patch.object(announcement_ai.whu_maas, "available", return_value=False), \
                patch.object(announcement_ai.whu_maas, "complete") as complete:
            notes = announcement_ai.summarize(self.item["id"])
        complete.assert_not_called()
        self.assertEqual(notes["kind"], "source")
        self.assertEqual(notes["model"], "")
        self.assertEqual(notes["events"][0]["start"], "2026-12-05")
        self.assertEqual(notes["excerpt"], self.item["excerpt"])

    def test_dates_in_the_record_can_be_used_in_the_summary(self):
        summary = "公告发布于2026-11-30，活动安排在12月5日到12月6日。"
        with patch.object(announcement_ai.whu_maas, "available", return_value=True), \
                patch.object(announcement_ai.whu_maas, "complete", return_value=self.response(summary)) as complete:
            notes = announcement_ai.summarize(self.item["id"])
        self.assertEqual(notes["kind"], "ai")
        self.assertEqual(notes["summary"], summary)
        self.assertNotIn(self.item["excerpt"], complete.call_args.args[1])

    def test_publication_only_date_as_an_opening_date_uses_the_original_notes(self):
        summaries = (
            "活动于2026-11-30开幕，展览持续至12月6日。",
            "公告发布于11月30日，活动同日开幕。",
            "展览将在11月30日正式开放。",
        )
        with patch.object(announcement_ai.whu_maas, "available", return_value=True), \
                patch.object(announcement_ai.whu_maas, "complete",
                             side_effect=[self.response(summary) for summary in summaries]) as complete:
            for summary in summaries:
                with self.subTest(summary=summary):
                    notes = announcement_ai.summarize(self.item["id"])
                    self.assertEqual(notes["kind"], "source")
                    self.assertEqual(notes["model"], "")
                    self.assertEqual(notes["published"], "2026-11-30")
                    self.assertEqual(notes["events"][0]["start"], "2026-12-05")
                    self.assertNotEqual(notes["summary"], summary)
        self.assertEqual(complete.call_count, len(summaries))

    def test_accepts_clear_publication_context_and_rejects_a_short_range_using_it(self):
        fields = announcement_ai.public_fields(self.item)
        for summary in (
            "公告发布日期为2026年11月30日。展览从12月5日至6日开放。",
            "本公告于11月30日发布，活动安排在12月5日。",
            "11月30日发布的公告列出了12月5日至6日的展期。",
        ):
            with self.subTest(summary=summary):
                self.assertTrue(announcement_ai._supported_dates(summary, fields))
        fields["published"] = "2026-12-07"
        self.assertFalse(announcement_ai._supported_dates("展览从12月5日至7日开放。", fields))

    def test_explicit_original_notes_do_not_call_a_configured_provider(self):
        with patch.object(announcement_ai.whu_maas, "available", return_value=True), \
                patch.object(announcement_ai.whu_maas, "complete") as complete:
            notes = announcement_ai.summarize(self.item["id"], use_ai=False)
        complete.assert_not_called()
        self.assertEqual(notes["kind"], "source")

    def test_http_reader_accepts_original_only_mode(self):
        request = json.dumps({"id": self.item["id"], "mode": "source"}).encode()
        handler = object.__new__(Handler)
        handler.headers = {"Origin": "http://127.0.0.1:4174", "Host": "127.0.0.1:4174", "Content-Length": str(len(request))}
        handler.rfile = BytesIO(request)
        sent = []
        handler.send_json = lambda payload, status=200: sent.append((status, payload))
        handler.send_error = lambda status: sent.append((status, {}))
        with patch.object(announcement_ai.whu_maas, "available", return_value=True), \
                patch.object(announcement_ai.whu_maas, "complete") as complete:
            handler.summarize_announcement()
        complete.assert_not_called()
        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0][0], 200)
        self.assertEqual(sent[0][1]["kind"], "source")

    def test_unconfirmed_dates_prices_or_network_failure_use_original_notes(self):
        responses = [
            self.response("活动将在12月9日开放。"),
            self.response("现场展览从12月5日至9日举办。"),
            self.response("活动于12月5日10:00开始，票价100元。"),
            OSError("unavailable"),
        ]
        with patch.object(announcement_ai.whu_maas, "available", return_value=True), \
                patch.object(announcement_ai.whu_maas, "complete", side_effect=responses) as complete:
            for _ in responses:
                notes = announcement_ai.summarize(self.item["id"])
                self.assertEqual(notes["kind"], "source")
                self.assertNotIn("12月9日", notes["summary"])
                self.assertEqual(len(notes["events"]), 1)
        self.assertEqual(complete.call_count, len(responses))


class AnnouncementExcerptTests(unittest.TestCase):
    def test_naruto_original_uses_the_article_lead(self):
        source = next(source for source in crawler.SOURCES if source["id"] == "naruto")
        text = "A new exhibition featuring illustrations from the series will open next month."
        html = f"""<h1>Series exhibition announced</h1><time datetime="2026-11-30"></time>
            <main><div class="blocks"><div class="c-gallery"><h2>Exhibition</h2>
            <div>{text}<br>Further details will be released next week.</div></div></div>
            <p>※ Please be aware that some news articles contain machine-translated text.</p>
            <p>・Unless otherwise specified, all dates and times are displayed in Japan Standard Time.</p></main>"""
        notice = crawler.parse_article(source, html, "https://naruto-official.com/en/news/example")
        self.assertEqual(notice["excerpt"], text)
        self.assertEqual(notice["language"], "en")
        self.assertEqual(notice["published"], "2026-11-30")

    def test_short_chinese_lead_remains_and_boilerplate_is_ignored(self):
        lead = "本次巡展将展出原创手稿和角色设计稿。"
        self.assertEqual(notice_extraction.public_excerpt(lead), lead)
        self.assertEqual(notice_extraction.public_excerpt("本网站的部分新闻文章为机器翻译，请以正式发布为准。"), "")
        self.assertEqual(notice_extraction.public_excerpt("※当サイトの記事には機械翻訳が含まれる場合があります。"), "")
        self.assertEqual(notice_extraction.public_excerpt("・Unless otherwise specified, all dates and times are displayed in Japan Standard Time."), "")
