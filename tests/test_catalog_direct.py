"""直连、断网和异步周表的可重复验证，测试过程不依赖外网。"""
from datetime import date, datetime
from pathlib import Path
import re
from threading import Event
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from backend import catalog, characters
from backend.catalog_bilibili import WEEK_PATH, releases
from backend.catalog_heat import SHANGHAI
from backend.catalog_index import base, candidates, title_key
from backend.catalog_season import WeeklyReads, combine, season_week


MONDAY = date(2026, 12, 14)
AT = int(datetime(2026, 12, 14, 11, tzinfo=SHANGHAI).timestamp())
IMAGE = "https://i0.hdslb.com/bfs/bangumi/image/" + "a" * 40 + ".jpg"


def week(*episodes):
    return {"code": 0, "result": [{"date": "12-14", "date_ts": AT - 11 * 3600, "day_of_week": 1,
                                    "episodes": list(episodes)}]}


def entry(**changes):
    return {"season_id": 321, "title": "模拟动画", "pub_index": "第34话", "pub_time": "11:00",
            "pub_ts": AT, "cover": IMAGE, **changes}


class TestCatalogDirect(TestCase):
    def test_real_dates_required_and_untrusted_art_rejected(self):
        rows = releases(week(entry(), entry(), entry(season_id=0), entry(pub_ts=AT+86400),
                             entry(season_id=322, cover="https://example.org/photo.png", delay=1)), MONDAY, "4")
        first, second = rows["1"]
        assert first["id"] == "bili-321" and first["image"] == IMAGE
        assert first["broadcast"]["url"] == "https://www.bilibili.com/bangumi/play/ss321"
        assert first["broadcast"]["time"] == "11:00" and first["broadcast"]["episode"] == "第34话"
        assert not second["image"] and not second["broadcast"]["time"] and second["broadcast"]["delayed"]
        for invalid in (week(entry(pub_ts=AT)), {"code": -1}, [], None):
            with self.assertRaises(ValueError):
                releases(invalid, date(2026, 12, 21), "4")

    def test_cross_platform_edition_and_ambiguous_parts(self):
        direct, = releases(week(entry()), MONDAY, "4")["1"]
        mirror = {"id": "tvmaze-22", "title": "模拟动画之番外", "domestic": True,
                  "broadcast": {"platform": "bilibili", "url": "https://www.bilibili.com/bangumi/media/md555/",
                                "episode": "第34集", "time": "11:00"}}
        combined, = combine({}, {1: [mirror, direct]}, title_key)[0]["items"]
        assert combined["id"] == "bili-321" and combined["alternateIds"] == ["tvmaze-22"]
        for change in ({"time": "18:00"}, {"episode": "第33集"}):
            other = {**mirror, "broadcast": {**mirror["broadcast"], **change}}
            assert len(combine({}, {1: [direct, other]}, title_key)[0]["items"]) == 2
        assert [r["title"] for r in candidates([{"title": "模拟动画 第二季"}, {"title": "模拟动画 第二十季"},
                                                {"title": "模拟动画 2023"}], "模拟动画 Season 02", [])] == ["模拟动画 第二季"]

    def test_first_arrival_slow_release_and_partial_failure(self):
        gate = Event()
        queue = WeeklyReads(first=0.4, grace=0.01)
        calls = []

        def reader(path, ttl):
            calls.append(path)
            if path == WEEK_PATH + "4/" + MONDAY.isoformat():
                return releases(week(entry()), MONDAY, "4"), "2026-12-14T01:00:00Z", False
            if path == "/calendar":
                assert gate.wait(3)
                return [{"weekday": {"id": 1}, "items": [{"id": 22, "name": "补充动画"}]}], "2026-12-14T01:00:00Z", False
            raise TimeoutError()

        def query():
            return season_week(reader, catalog.item, title_key, today=MONDAY, queue=queue)

        try:
            first = query()
            assert first["loadingMore"] and [r["id"] for r in first["items"]] == ["bili-321"]
            assert query()["loadingMore"]
        finally:
            gate.set()
            queue.pool.shutdown()
        final = query()
        assert not final["loadingMore"] and final["sources"]["tvmaze"] == "unavailable"
        assert [r["id"] for r in final["items"]] == ["bili-321", 22]
        assert len(calls) == len(set(calls)) == 10

    def test_timeout_backoff_preserves_local_results_and_recovers(self):
        tmp_path = Path(self.enterContext(TemporaryDirectory()))
        with patch.object(catalog, "CACHE", tmp_path), patch.object(catalog, "SEARCH_RESPONSES", {}), \
                patch.object(catalog, "RETRY_AFTER", 0), patch.object(catalog, "LAST_REQUEST", 0), \
                patch.object(catalog.time, "monotonic", return_value=30) as clock, \
                patch.object(catalog, "urlopen", side_effect=TimeoutError) as request:
            for title in ("罗小黑战记", "一人之下", "斗罗大陆"):
                assert catalog.query({"mode": ["search"], "q": [title]})["localFallback"]
            assert request.call_count == 1
            clock.return_value += 16
            assert catalog.query({"mode": ["search"], "q": ["时光代理人"]})["localFallback"]
            assert request.call_count == 2 and not list(tmp_path.iterdir())

    def test_local_title_alias_season_and_character_queries(self):
        # 分组固定抽样，核对作品和角色编号，不能只看是否非空。
        entries = sorted(base().values(), key=lambda row: row["id"])
        titles = [(row["title"], row["id"]) for row in entries if row.get("image")][:40]
        aliases = [(alias, row["id"]) for row in entries for alias in row.get("aliases", ())[:1]
                   if 3 <= len(alias) <= 14 and alias != row["title"]][:30]
        seasons = [(m[1] + " S02", row["id"]) for row in entries
                   if (m := re.fullmatch(r"([一-鿿]{2,10})\s*第二季", row["title"]))][:30]
        people = list(characters._library()[0].values())[::7][:40]
        assert len({q for q, _ in titles+aliases+seasons}) >= 90 and len(people) == 40
        with patch.object(catalog, "public_json", side_effect=AssertionError("离线查询触发外部请求")):
            for keyword, expected in titles + aliases + seasons:
                rows = catalog.query({"mode": ["search"], "scope": ["local"], "q": [keyword]})["items"]
                assert expected in [row["id"] for row in rows], keyword
            for person in people:
                rows = characters.search(person["name"], local_only=True)["items"]
                assert person["id"] in [row["id"] for row in rows], person["name"]
