from datetime import date, timedelta
import json
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from backend import catalog_wikimedia as wiki


def page(identifier, title, views):
    return {"pageid": identifier, "title": title, "pageviews": views}


class WikimediaRankingTests(unittest.TestCase):
    def test_equal_windows_rank_actual_reads_and_exclude_missing_days(self):
        selection = {
            "cn": {"series": {"Test series": "Series", "Test incomplete": "Incomplete"},
                   "films": {"Test film": "Film"}},
        }
        start = date(2026, 11, 17)
        dates = [(start + timedelta(days=offset)).isoformat() for offset in range(7)]
        newer = "2026-11-24"
        pages = {
            "Series": page(1, "Series", dict.fromkeys(dates, 30) | {newer: 999}),
            "Film": page(3, "Film title", dict.fromkeys(dates, 20) | {dates[1]: 0}),
            "Incomplete": page(2, "Incomplete", dict.fromkeys(dates, 50) | {dates[2]: None}),
        }

        def read(titles, refresh):
            self.assertEqual(set(titles), set(pages))
            self.assertTrue(refresh)
            return pages, "2026-11-26T00:00:00Z", False

        with patch.object(wiki, "ARTICLES", selection):
            report = wiki.recent_reads(days=7, refresh=True, reader=read)
            films = wiki.recent_reads(days=7, board="films", refresh=True, reader=read)
        self.assertEqual((report["start"], report["end"]), (dates[0], dates[-1]))
        self.assertEqual((report["total"], report["incomplete"]), (3, 1))
        self.assertEqual([(row["id"], row["heat"]) for row in report["items"]], [(1, 210), (3, 120)])
        self.assertEqual(films["items"][0]["url"], "https://zh.wikipedia.org/wiki/Film_title")

    def test_unknown_provider_filters_do_not_reach_reader(self):
        def read(*_args):
            self.fail("invalid source filter attempted a request")

        for params in [{"days": 90}, {"region": "unknown"}, {"board": "score"}]:
            with self.subTest(params=params), self.assertRaises(ValueError):
                wiki.recent_reads(reader=read, **params)

    def test_continued_counts_and_canonical_title(self):
        batches = iter([
            {"query": {"redirects": [{"from": "First", "to": "Canonical"}],
                       "pages": [{"pageid": 1, "title": "Canonical"}]},
             "continue": {"continue": "||", "pvipcontinue": "Canonical"}},
            {"query": {"pages": [page(1, "Canonical", {"2026-11-23": 32})]}},
        ])
        requests = []

        class Response:
            url = "https://zh.wikipedia.org/w/api.php"

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _limit):
                return json.dumps(next(batches)).encode()

        def open_api(request, **_options):
            requests.append(parse_qs(urlsplit(request.full_url).query))
            return Response()

        with patch.object(wiki, "urlopen", open_api):
            data = wiki._read(("First",))
        self.assertEqual(data["First"]["title"], "Canonical")
        self.assertEqual(data["First"]["pageviews"]["2026-11-23"], 32)
        self.assertEqual(requests[1]["pvipcontinue"], ["Canonical"])


if __name__ == "__main__":
    unittest.main()
