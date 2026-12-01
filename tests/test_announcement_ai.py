import json
from io import BytesIO
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

from backend import announcement_ai, crawler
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
        with patch.object(announcement_ai.beijing_ai, "available", return_value=False), \
                patch.object(announcement_ai.beijing_ai, "complete") as complete:
            notes = announcement_ai.summarize(self.item["id"])
        complete.assert_not_called()
        self.assertEqual(notes["kind"], "source")
        self.assertEqual(notes["model"], "")
        self.assertEqual(notes["events"][0]["start"], "2026-12-05")

    def test_dates_in_the_record_can_be_used_in_the_summary(self):
        summary = "公告发布于2026-11-30，活动安排在12月5日到12月6日。"
        with patch.object(announcement_ai.beijing_ai, "available", return_value=True), \
                patch.object(announcement_ai.beijing_ai, "complete", return_value=self.response(summary)):
            notes = announcement_ai.summarize(self.item["id"])
        self.assertEqual(notes["kind"], "ai")
        self.assertEqual(notes["summary"], summary)

    def test_explicit_original_notes_do_not_call_a_configured_provider(self):
        with patch.object(announcement_ai.beijing_ai, "available", return_value=True), \
                patch.object(announcement_ai.beijing_ai, "complete") as complete:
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
        with patch.object(announcement_ai.beijing_ai, "available", return_value=True), \
                patch.object(announcement_ai.beijing_ai, "complete") as complete:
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
        with patch.object(announcement_ai.beijing_ai, "available", return_value=True), \
                patch.object(announcement_ai.beijing_ai, "complete", side_effect=responses) as complete:
            for _ in responses:
                notes = announcement_ai.summarize(self.item["id"])
                self.assertEqual(notes["kind"], "source")
                self.assertNotIn("12月9日", notes["summary"])
                self.assertEqual(len(notes["events"]), 1)
        self.assertEqual(complete.call_count, len(responses))
