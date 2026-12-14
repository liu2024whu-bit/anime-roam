from datetime import date, datetime
import unittest
from unittest.mock import Mock, patch

from backend import catalog
from backend.catalog_heat import SHANGHAI, recent_cover, recent_heat


class CatalogHeatTests(unittest.TestCase):
    date = date(2026, 11, 25)
    stamp = "2026-11-25T06:00:00+00:00"

    @staticmethod
    def subject(identifier, tags, platform="TV", heat=80, score=7.5, voters=24):
        return {
            "id": identifier, "type": 2, "date": "2026-11-01", "name_cn": f"作品 {identifier}",
            "collection_total": heat, "meta_tags": tags, "platform": platform,
            "rating": {"score": score, "total": voters},
        }

    def test_uses_public_counts_and_bounds_for_recent_animation(self):
        def subject(identifier, premiered, heat, **extra):
            return {"id": identifier, "type": 2, "date": premiered,
                    "name_cn": f"作品 {identifier}", "collection_total": heat,
                    "summary": "只供来源页面阅读", **extra}

        reader = Mock(return_value=({"data": [
            subject(3, "2026-09-01", 19),
            subject(2, "2026-10-06", 1, collection={"wish": 9, "collect": 6, "doing": 42, "on_hold": 2, "dropped": 1}),
            subject(3, "2026-09-01", 16),
            subject(4, "2026-08-27", 8000),
            subject(5, "2026-11-26", 2000),
            subject(6, "2026-11-01", 9000, nsfw=True),
            subject(7, "2026-11-04", True),
        ]}, "2026-11-25T06:00:00+00:00", False))

        result = recent_heat(reader, date(2026, 11, 25))
        self.assertEqual([row["id"] for row in result["items"]], [2, 3])
        self.assertEqual([row["heat"] for row in result["items"]], [60, 19])
        self.assertNotIn("summary", result["items"][0])
        self.assertEqual(reader.call_args.args[1]["filter"]["air_date"], [">=2026-08-28", "<=2026-11-25"])

    def test_period_and_explicit_refresh_use_the_same_source_with_shorter_cache(self):
        reader = Mock(return_value=({"data": []}, "2026-11-25T06:00:00+00:00", False))
        result = recent_heat(reader, date(2026, 11, 25), days=30, refresh=True)
        self.assertEqual((result["start"], result["end"], result["days"]), ("2026-10-27", "2026-11-25", 30))
        self.assertEqual(reader.call_args.kwargs["ttl"], 60)
        with self.assertRaises(ValueError):
            recent_heat(reader, days=1000)

    def test_entrance_uses_ranked_large_images_from_the_same_public_heat_response(self):
        today = datetime.now(SHANGHAI).date().isoformat()
        large = "https://lain.bgm.tv/pic/cover/l/12/ab/2.jpg"
        thumbnail = "https://lain.bgm.tv/pic/cover/c/12/ab/2.jpg"
        subjects = {"data": [
            dict(self.subject(1, [], heat=500), date=today, images={"large": "https://example.org/1.jpg", "common": "https://example.org/1.jpg"}),
            dict(self.subject(2, [], heat=250), date=today, images={"large": large, "common": thumbnail}),
            dict(self.subject(3, ["中国"]), date=today, images={"large": large.replace("/2.jpg", "/3.jpg")}),
            dict(self.subject(4, []), date=today, images={"common": large}),
            dict(self.subject(5, []), date=today, images=[large]),
            dict(self.subject(6, [], heat=1000), date=today, images={"large": large}, nsfw=True),
        ]}
        with patch.object(catalog, "public_json", return_value=(subjects, self.stamp, False)) as reader:
            cover = catalog.query({"mode": ["heat"], "view": ["cover"]})
            ranking = catalog.query({"mode": ["heat"]})
        self.assertEqual(reader.call_args_list[0], reader.call_args_list[1])
        self.assertEqual(cover["fetchedAt"], self.stamp)
        self.assertEqual([row["id"] for row in cover["items"]], [2, 3])
        self.assertEqual(cover["items"][0]["image"], large)
        self.assertEqual([row["domestic"] for row in cover["items"]], [False, True])
        self.assertEqual([row["id"] for row in ranking["items"]], [1, 2, 3, 4, 5])
        self.assertNotIn("image", ranking["items"][1])
        self.assertNotIn("thumbnail", ranking["items"][0])
        self.assertEqual(ranking["items"][1]["thumbnail"], thumbnail)

    def test_entrance_adds_a_recent_domestic_cover_when_the_global_ranking_has_none(self):
        image = {"large": "https://lain.bgm.tv/pic/cover/l/12/ab/10.jpg"}
        global_subjects = {"data": [dict(self.subject(10, ["日本"]), images=image)]}
        domestic_subjects = {"data": [
            dict(self.subject(11, ["中国"], heat=55), images=image),
            dict(self.subject(12, ["中国"], heat=150), images=image),
        ]}
        reader = Mock(side_effect=[(global_subjects, self.stamp, False), (domestic_subjects, self.stamp, False)])
        result = recent_cover(reader, catalog.image_url, self.date)
        self.assertEqual([row["id"] for row in result["items"]], [10, 12])
        self.assertEqual(reader.call_args.args[1]["filter"]["meta_tags"], ["中国"])
        self.assertTrue(result["items"][1]["domestic"])

        reader = Mock(side_effect=[(global_subjects, self.stamp, False), ValueError("unavailable")])
        partial = recent_cover(reader, catalog.image_url, self.date)
        self.assertEqual([row["id"] for row in partial["items"]], [10])

    def test_intl_merges_positive_region_searches_and_excludes_domestic(self):
        shared = self.subject(2, ["日本", "欧美"], heat=120)
        reader = Mock(side_effect=[
            ({"data": [self.subject(1, ["日本", "中国"], heat=800), shared]}, self.stamp, False),
            ({"data": [shared, self.subject(3, ["欧美"], heat=95)]}, self.stamp, False),
            ({"data": [self.subject(4, ["韩国"], heat=140)]}, self.stamp, False),
        ])
        result = recent_heat(reader, self.date, region="intl")
        self.assertEqual([row["id"] for row in result["items"]], [4, 2, 3])
        self.assertEqual(result["items"][1]["regions"], ["日本", "欧美"])
        self.assertEqual([call.args[1]["filter"]["meta_tags"] for call in reader.call_args_list],
                         [["日本"], ["欧美"], ["韩国"]])
        self.assertEqual(result["coveredRegions"], ["日本", "欧美", "韩国"])

    def test_score_checks_rating_count_and_breaks_ties_by_voters(self):
        reader = Mock(return_value=({"data": [
            self.subject(1, ["中国"], score=9.8, voters=1),
            self.subject(2, ["中国"], score=7.5, voters=35),
            self.subject(3, ["中国"], score=7.5, voters=400),
            self.subject(4, ["中国"], heat=0, score=8.1, voters=100),
            self.subject(5, ["日本"], score=8.9, voters=1000),
        ]}, self.stamp, False))
        result = recent_heat(reader, self.date, region="cn", board="score")
        self.assertEqual([row["id"] for row in result["items"]], [4, 3, 2])
        self.assertEqual(result["metric"], "score")
        self.assertEqual(reader.call_args.args[1]["filter"]["rating_count"], [">=20"])
        self.assertEqual(reader.call_args.args[1]["sort"], "score")

    def test_film_and_series_boards_use_public_format(self):
        subjects = {"data": [
            self.subject(2, ["中国"], platform="剧场版"),
            self.subject(3, ["中国"], platform="WEB"),
            self.subject(4, ["中国"], platform="TV"),
            self.subject(5, ["中国"], platform="其他"),
        ]}
        reader = Mock(return_value=(subjects, self.stamp, False))
        films = recent_heat(reader, self.date, region="cn", board="films")
        self.assertEqual([row["id"] for row in films["items"]], [2])
        self.assertEqual(reader.call_args.args[1]["filter"]["meta_tags"], ["中国", "剧场版"])
        series = recent_heat(reader, self.date, region="cn", board="series")
        self.assertEqual([row["id"] for row in series["items"]], [3, 4])
        self.assertEqual(reader.call_args.args[1]["filter"]["meta_tags"], ["中国"])

    def test_partial_region_failure_and_oldest_snapshot_are_reported(self):
        reader = Mock(side_effect=[
            ({"data": []}, self.stamp, False),
            ValueError("source unavailable"),
            ({"data": [self.subject(4, ["韩国"])]}, "2026-11-25T05:00:00+00:00", True),
        ])
        result = recent_heat(reader, self.date, region="intl")
        self.assertEqual(result["missingRegions"], ["欧美"])
        self.assertEqual(result["coveredRegions"], ["日本", "韩国"])
        self.assertEqual(result["fetchedAt"], "2026-11-25T05:00:00+00:00")
        self.assertTrue(result["stale"])
        with self.assertRaises(ValueError):
            recent_heat(reader, self.date, region="unknown")
        with self.assertRaises(ValueError):
            recent_heat(reader, self.date, board="unknown")
