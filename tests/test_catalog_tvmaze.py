import unittest
from unittest.mock import patch

from backend import catalog_tvmaze as tvmaze
from backend.catalog import query


STAMP = "2026-11-26T00:00:00Z"


class TVmazeRankingTests(unittest.TestCase):
    def test_scores_keep_source_ids_and_omit_unrated(self):
        shows = {
            55050: ({"rating": {"average": 7.7}, "premiered": "2021-04-30",
                     "url": "https://www.tvmaze.com/shows/55050/link-click"}, 100, STAMP),
            45530: ({"rating": {"average": None}}, 100, STAMP),
            35551: ({"rating": {"average": 7.4}, "url": "https://other.example/shows/35551"}, 100, STAMP),
        }
        report = tvmaze.selected_scores(reader=lambda *_: (shows, True))
        self.assertEqual([row["id"] for row in report["items"]], [55050, 35551])
        self.assertEqual(report["items"][1]["url"], "https://www.tvmaze.com/shows/35551")
        self.assertIsNone(report["items"][0]["ratingCount"])
        self.assertEqual(report["unrated"], 1)
        self.assertEqual(report["incomplete"], len(tvmaze.SHOWS["cn"]) - 3)
        self.assertTrue(report["stale"])

    def test_outage_reuses_recent_records_and_drops_expired_records(self):
        cached = {"cn": (1, {55050: ({"rating": {"average": 7.7}}, 1000, STAMP)}, False)}
        with patch.object(tvmaze, "_CACHE", cached), patch.object(tvmaze, "_show", return_value=None), (
            patch.object(tvmaze, "monotonic", return_value=2000)
        ):
            entries, stale = tvmaze._snapshot("cn", refresh=True)
            self.assertTrue(stale)
            self.assertEqual(set(entries), {55050})
        with patch.object(tvmaze, "_CACHE", cached), patch.object(tvmaze, "_show", return_value=None), (
            patch.object(tvmaze, "monotonic", return_value=tvmaze.MAX_STALE + 1002)
        ):
            with self.assertRaises(ValueError):
                tvmaze._snapshot("cn", refresh=True)

    def test_public_dispatch_defaults_to_all_years_and_score(self):
        with patch.object(tvmaze, "_snapshot", return_value=({}, False)) as read:
            empty = query({"mode": ["heat"], "source": ["tvmaze"], "region": ["intl"]})
        read.assert_called_once_with("intl", False)
        self.assertEqual(empty["items"], [])
        self.assertEqual((empty["days"], empty["board"], empty["start"], empty["end"]), (0, "score", "", ""))
        with self.assertRaises(ValueError):
            query({"mode": ["heat"], "source": ["tvmaze"], "days": ["90"]})


if __name__ == "__main__":
    unittest.main()
