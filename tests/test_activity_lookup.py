from datetime import datetime, timezone
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

from backend import activities, activity_lookup, news_search


NOW = datetime(2026, 11, 27, tzinfo=timezone.utc)


class ActivityLookupTests(unittest.TestCase):
    def setUp(self):
        patcher = patch.multiple(activities, state={"refreshing": False, "discovery": {}},
                                 _live_cache={}, _live_next_read=0, _live_retry_at=0)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_unpinned_keyword_reads_once_with_no_snapshot_and_reuses_memory(self):
        ticket = {"id": 12345, "project_name": "虚构动画联动快闪", "start_time": "2026-11-28 09:30:00",
                  "end_time": "2026-12-02 19:00:00", "city": "上海市", "venue_name": "公开展馆"}
        rows = [ticket, {**ticket, "id": 12346, "project_name": "另一部动画展"},
                {**ticket, "id": 12347, "venue_name": "线上"}]
        with (patch.object(activities, "_now", return_value=NOW),
              patch.object(activities, "read_json", return_value={"result": rows}) as read):
            result = activities.search_live("虚构动画")
            again = activities.search_live("虚构动画")
        self.assertEqual(result["status"], "ok")
        self.assertEqual([item["projectId"] for item in result["items"]], [12345])
        self.assertEqual(result["items"][0]["sourceStartTime"], ticket["start_time"])
        self.assertEqual(again["status"], "cached")
        read.assert_called_once()
        target = read.call_args.args[0]
        self.assertEqual(parse_qs(urlsplit(target).query)["keyword"], ["虚构动画"])
        self.assertEqual(read.call_args.kwargs["expected_search"], target)

    def test_refused_ticket_source_backs_off_and_keeps_available_notices(self):
        notice = {"title": "虚构动画线下展览", "url": "https://example.invalid/public", "sourceTier": "press"}
        with patch.object(activities, "read_json", side_effect=activities.SourceRefused) as read, \
                patch.object(news_search, "search", return_value={"query": "虚构动画", "items": [notice]}), \
                patch.object(activity_lookup.crawler, "snapshot", return_value={"items": []}):
            result = activity_lookup.search("虚构动画")
            repeat = activities.search_live("另一部动画")
        self.assertEqual(result["sources"], {"tickets": "unavailable", "notices": "ok"})
        self.assertEqual(result["notices"], [notice])
        self.assertEqual(repeat["status"], "unavailable")
        read.assert_called_once()

    def test_invalid_query_never_reaches_transport(self):
        with patch.object(activities, "read_json") as read:
            with self.assertRaises(ValueError):
                activity_lookup.search("私人住址查询")
        read.assert_not_called()

    def test_start_can_use_bundled_reference_without_a_writable_cache(self):
        cache = Mock()
        cache.read_text.side_effect = FileNotFoundError
        with patch.multiple(activities, CACHE=cache, _started=False, STOP=Mock()), \
                patch.object(activities, "read_json") as read:
            self.assertTrue(activities.start())
            self.assertIsInstance(activities.snapshot(now=NOW)["items"], list)
            self.assertFalse(activities.start())
        read.assert_not_called()
        cache.write_text.assert_not_called()
