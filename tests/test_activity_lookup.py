from concurrent.futures import Future, ThreadPoolExecutor
from datetime import datetime, timezone
from threading import Event
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

from backend import activities, activity_lookup, activity_search, news_search, venue_schedules


NOW = datetime(2026, 11, 27, tzinfo=timezone.utc)


class ActivityLookupTests(unittest.TestCase):
    def setUp(self):
        patcher = patch.multiple(activities, state={"refreshing": False, "discovery": {}},
                                 _live_cache={}, _live_pending={}, _live_next_read=0, _live_retry_at=0)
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

    def test_concurrent_filters_share_the_same_provider_request_and_last_slot(self):
        rows = [
            {"id": 201, "project_name": "音乐剧《时光代理人》", "city": "上海市", "venue_name": "公开剧场",
             "start_time": "2026-12-08", "end_time": "2026-12-09"},
            {"id": 202, "project_name": "时光代理人快闪店", "city": "广州市", "venue_name": "公开展馆",
             "start_time": "2026-12-10", "end_time": "2026-12-11"},
        ]
        activities.state["discovery"] = {"requestWindowStartedAt": NOW.isoformat(),
                                         "requestsInWindow": activities.MAX_PUBLIC_REQUESTS_HOUR - 1}
        started, joined = Event(), Event()

        def read(*args, **kwargs):
            started.set()
            self.assertTrue(joined.wait(2))
            return {"result": rows}

        class SharedRequest(Future):
            def result(self, timeout=None):
                joined.set()
                return super().result(timeout)

        with (patch.object(activities, "_now", return_value=NOW), patch.object(activities, "Future", SharedRequest),
              patch.object(activities, "read_json", side_effect=read) as reader, ThreadPoolExecutor(2) as pool):
            first = pool.submit(activities.search_live, "时光代理人 音乐剧")
            self.assertTrue(started.wait(2))
            other = activities.search_live("另一部动画")
            second = pool.submit(activities.search_live, "时光代理人 广州")
            self.assertEqual([item["projectId"] for item in first.result()["items"]], [201])
            self.assertEqual([item["projectId"] for item in second.result()["items"]], [202])
            broad = activities.search_live("《时光代理人》")
            self.assertEqual(broad["status"], "cached")
            self.assertEqual([item["projectId"] for item in broad["items"]], [201, 202])
            self.assertEqual(other["status"], "unavailable")
            self.assertEqual(activities.state["discovery"]["requestsInWindow"], activities.MAX_PUBLIC_REQUESTS_HOUR)
            self.assertFalse(activities._live_pending)
            reader.assert_called_once()

    def test_aliases_reuse_ticket_page_without_sharing_mutable_results(self):
        ticket = {"id": 301, "project_name": "海贼王动画展", "city": "青岛市", "venue_name": "公开展厅",
                  "start_time": "2026-12-01", "end_time": "2026-12-08"}
        with (patch.object(activities, "_now", return_value=NOW),
              patch.object(activities, "read_json", return_value={"result": [ticket]}) as reader):
            hit = activities.search_live("海贼王")
            hit["items"][0]["title"] = "已修改"
            repeat = activities.search_live("ＯＮＥ　ＰＩＥＣＥ")
            self.assertEqual(repeat["items"][0]["title"], ticket["project_name"])
            self.assertEqual(activities.search_live("航海王 演唱会")["items"], [])
            self.assertEqual(activities.search_live("另一部动画")["status"], "busy")
            reader.assert_called_once()

    def test_ticket_scope_matches_work_alias_city_and_category_but_not_unrelated_venues(self):
        ticket = {"id": 302, "project_name": "罗小黑动画联动展览", "city": "杭州市", "venue_name": "公开美术馆",
                  "start_time": "2026-12-01", "end_time": "2026-12-08"}
        with (patch.object(activities, "_now", return_value=NOW),
              patch.object(activities, "read_json", return_value={"result": [ticket]}) as reader):
            for query in ["罗小黑战记", "杭州 罗小黑", "罗小黑 线下活动", "The Legend of Hei 美术馆"]:
                self.assertEqual([item["projectId"] for item in activities.search_live(query)["items"]], [302], query)
            self.assertEqual(activities.search_live("罗小黑 剧场")["items"], [])
            reader.assert_called_once()
            self.assertEqual(parse_qs(urlsplit(reader.call_args.args[0]).query)["keyword"], ["罗小黑"])

    def test_a_successful_empty_page_replaces_older_activity_results(self):
        ticket = {"id": 303, "project_name": "虚构动画快闪", "city": "南京市", "venue_name": "公开展厅",
                  "start_time": "2026-12-01", "end_time": "2026-12-08"}
        with (patch.object(activities, "monotonic", return_value=101) as clock,
              patch.object(activities, "_now", return_value=NOW),
              patch.object(activities, "read_json", side_effect=[{"result": [ticket]}, {"result": []}]) as reader):
            self.assertTrue(activities.search_live("虚构动画")["items"])
            clock.return_value += activities.LIVE_TTL + 1
            self.assertFalse(activities.search_live("虚构动画")["items"])
            cached = activities.search_live("虚构动画")
            self.assertEqual((cached["items"], cached["status"]), ([], "cached"))
            self.assertEqual(reader.call_count, 2)

    def test_stale_fallback_expires_without_renewing_its_fetch_time(self):
        ticket = {"id": 401, "project_name": "虚构动画见面会", "city": "上海市", "venue_name": "公开展馆",
                  "start_time": "2026-12-01", "end_time": "2026-12-08"}
        with (patch.object(activities, "monotonic", return_value=100) as clock,
              patch.object(activities, "_now", return_value=NOW),
              patch.object(activities, "read_json", side_effect=[{"result": [ticket]}, TimeoutError]) as reader):
            live = activities.search_live("虚构动画")
            clock.return_value += activities.LIVE_TTL + 1
            for _ in range(2):
                stale = activities.search_live("虚构动画")
                self.assertEqual(stale["status"], "unavailable")
                self.assertTrue(stale["stale"])
                self.assertEqual(stale["items"], live["items"])
                self.assertEqual(stale["checkedAt"], live["checkedAt"])
            activities.state["refreshing"] = True
            clock.return_value = 100 + activities.LIVE_STALE_TTL
            self.assertEqual(activities.search_live("虚构动画"), {"items": [], "status": "busy"})
            self.assertFalse(activities._live_cache)
            self.assertEqual(reader.call_count, 2)

    def test_slow_venues_do_not_hold_up_ticket_and_local_notice_results(self):
        started, release = Event(), Event()

        def blocked_venue(_):
            started.set()
            release.wait(3)
            return {"status": "ok", "items": []}

        notice = {"title": "虚构动画线下展览", "series": "虚构动画", "offlineAnnouncement": True,
                  "url": "https://example.invalid/article", "sourceId": "sample"}
        origins = [{"id": "sample", "url": "https://example.invalid/"}]
        with (patch.object(activity_lookup, "LOOKUP_TIMEOUT", .3),
              patch.object(activities, "read_json", return_value={"result": []}),
              patch.object(news_search, "search", side_effect=TimeoutError),
              patch.object(activity_lookup.crawler, "snapshot", return_value={"items": [notice]}),
              patch.object(activity_lookup.crawler, "SOURCES", origins),
              patch.object(venue_schedules, "search", side_effect=blocked_venue)):
            try:
                result = activity_lookup.search("虚构动画")
            finally:
                release.set()
        self.assertTrue(started.is_set())
        self.assertEqual(result["sources"], {"tickets": "ok", "notices": "unavailable", "venues": "unavailable"})
        self.assertEqual([row["title"] for row in result["notices"]], [notice["title"]])

    def test_corrupt_local_snapshot_preserves_fetched_news(self):
        online = {"title": "虚构动画线下展览", "url": "https://example.invalid/public"}
        with (patch.object(activities, "read_json", return_value={"result": []}),
              patch.object(news_search, "search", return_value={"query": "虚构动画", "items": [online]}),
              patch.object(activity_lookup.crawler, "snapshot", side_effect=ValueError),
              patch.object(venue_schedules, "search", return_value={"status": "cached", "items": []})):
            result = activity_lookup.search("虚构动画")
        self.assertEqual(result["sources"]["notices"], "unavailable")
        self.assertEqual(result["notices"], [online])

    def test_refused_ticket_source_backs_off_and_keeps_available_notices(self):
        notice = {"title": "虚构动画线下展览", "url": "https://example.invalid/public", "sourceTier": "press"}
        schedule = {"title": "虚构动画线下展览", "id": "venue-necc-6d52cc31c242c374c3"}
        with patch.object(activities, "read_json", side_effect=activities.SourceRefused) as read, \
                patch.object(news_search, "search", return_value={"query": "虚构动画", "items": [notice]}), \
                patch.object(activity_lookup.crawler, "snapshot", return_value={"items": []}), \
                patch.object(venue_schedules, "search", return_value={"items": [schedule], "status": "ok"}):
            result = activity_lookup.search("虚构动画")
            repeat = activities.search_live("另一部动画")
        self.assertEqual(result["sources"], {"tickets": "unavailable", "notices": "ok", "venues": "ok"})
        self.assertEqual(result["notices"], [notice])
        self.assertEqual(result["schedules"], [schedule])
        self.assertEqual(repeat["status"], "unavailable")
        read.assert_called_once()

    def test_named_lookup_keeps_past_public_listings_out_of_the_current_catalog(self):
        ended = {"id": 12345, "project_name": "虚构动画巡展", "start_time": "2026-11-16",
                 "end_time": "2026-11-26", "sale_flag": "已结束", "city": "上海市", "venue_name": "公开展馆"}
        cancelled = {**ended, "id": 12346, "sale_flag": "已取消"}
        inconsistent = {**ended, "id": 12347, "end_time": "2026-11-28"}
        live = {**ended, "id": 12348, "end_time": "2026-11-28", "sale_flag": "售票中"}
        raw = {"result": [ended, cancelled, inconsistent, live]}
        with patch.object(activities, "_now", return_value=NOW), patch.object(activities, "read_json", return_value=raw):
            found = activities.search_live("虚构动画")
        self.assertEqual([item["projectId"] for item in found["items"]], [12345, 12348])
        self.assertEqual(found["items"][0]["eventEnd"], "2026-11-26")
        rows, _, _ = activity_search.parse_page(raw, "general", "2026-11-27", matches=lambda _: True)
        self.assertEqual([item["id"] for item in rows], [12348])

    def test_invalid_query_never_reaches_transport(self):
        with (patch.object(activities, "read_json") as read,
              patch.object(news_search, "search") as news,
              patch.object(venue_schedules, "search") as venue):
            with self.assertRaises(ValueError):
                activity_lookup.search("私人住址查询")
        read.assert_not_called()
        news.assert_not_called()
        venue.assert_not_called()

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

    def test_newer_detail_keeps_its_venue_name_and_address_together(self):
        item = {"projectId": 12345, "eventStart": "2026-12-26", "eventEnd": "2026-12-27",
                "venueId": 25, "venue": "最初预告展馆", "fetchedAt": "2026-11-23T01:00:00Z"}
        verified = {**item, "venue": "最新场馆", "address": "展馆公开地址",
                    "detailVerified": True, "detailVerifiedAt": "2026-11-26T12:00:00Z",
                    "detailEvidenceUrl": activities.detail_url(item["projectId"])}
        newer_list = {**item, "fetchedAt": "2026-11-26T14:00:00Z"}
        activities._reuse_detail(item, verified, NOW)
        activities._reuse_detail(newer_list, verified, NOW)
        self.assertEqual((item["venue"], item["address"]), ("最新场馆", "展馆公开地址"))
        self.assertNotIn("address", newer_list)
        self.assertEqual(newer_list["venue"], "最初预告展馆")

    def test_reused_venue_id_cannot_transfer_another_city_or_its_retry_delay(self):
        item = {"projectId": 12345, "venueId": 25, "venue": "动画馆", "city": "杭州市", "cityId": 330100}
        old = {**item, "city": "南京市", "cityId": 320100, "address": "旧址",
               "detailVerified": True, "detailVerifiedAt": "2026-11-26T12:00:00Z",
               "detailAttemptedAt": "2026-11-26T13:00:00Z", "detailRefreshFailed": True,
               "detailEvidenceUrl": activities.detail_url(item["projectId"])}
        for city_id in (320100, None):
            current = item.copy()
            activities._reuse_detail(current, {**old, "cityId": city_id}, NOW)
            self.assertEqual(current, item)

    def test_expired_detail_cannot_overwrite_a_newer_list_position(self):
        item = {"projectId": 12345, "venueId": 25, "city": "上海市", "venue": "动画馆",
                "eventStart": "2026-12-26", "eventEnd": "2026-12-27", "fetchedAt": "2026-11-26T20:00:00Z",
                "address": "新馆", "sourceCoordinate": {"type": "GD", "coor": "121.5,31.2"}}
        old = {**item, "address": "旧馆", "sourceCoordinate": {"type": "GD", "coor": "121.6,31.2"},
               "detailVerified": True, "detailVerifiedAt": "2026-11-24T09:00:00Z",
               "detailEvidenceUrl": activities.detail_url(item["projectId"])}
        current = item.copy()
        activities._reuse_detail(current, old, NOW)
        self.assertTrue(current["detailStale"])
        self.assertTrue(current["detailVerified"])
        self.assertEqual(current["sourceCoordinate"], item["sourceCoordinate"])
        self.assertEqual(current["address"], item["address"])
