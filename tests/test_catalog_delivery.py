from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest import TestCase
from unittest.mock import patch

from backend import catalog
from server import Handler


class CatalogDeliveryTests(TestCase):
    def test_webp_poster_opens_directly_as_an_image(self):
        handler = object.__new__(Handler)
        self.assertEqual(handler.guess_type("assets/media/poster.webp"), "image/webp")

    def test_duplicate_misses_share_a_read_and_a_different_request_can_finish_first(self):
        first_entered, release = Event(), Event()
        calls = []

        def download(path, body):
            calls.append(path)
            if path == '/slow':
                first_entered.set()
                if not release.wait(5):
                    raise TimeoutError('test timed out waiting for release')
            return {'path': path}

        with TemporaryDirectory() as cache, patch.object(catalog, 'CACHE', Path(cache)), patch.object(catalog, '_download_json', download):
            with ThreadPoolExecutor(max_workers=3) as pool:
                first = pool.submit(catalog.public_json, '/slow')
                try:
                    self.assertTrue(first_entered.wait(3))
                    duplicate = pool.submit(catalog.public_json, '/slow')
                    other = pool.submit(catalog.public_json, '/fast')
                    self.assertEqual(other.result(timeout=3)[0], {'path': '/fast'})
                finally:
                    release.set()
                self.assertEqual(first.result(timeout=3), duplicate.result(timeout=3))
            self.assertCountEqual(calls, ['/slow', '/fast'])

    def test_upstream_result_is_available_with_read_only_cache(self):
        with TemporaryDirectory() as cache, patch.object(catalog, 'CACHE', Path(cache)), \
                patch.object(catalog, '_download_json', return_value={'items': [1]}), \
                patch.object(catalog, 'write_json', side_effect=PermissionError):
            result, stamp, stale = catalog.public_json('/uncached')
        self.assertEqual(result, {'items': [1]})
        self.assertTrue(stamp)
        self.assertFalse(stale)

    def test_independent_searches_reuse_only_their_own_short_lived_response(self):
        def read(path, body):
            return {"data": [body["keyword"]]}

        with TemporaryDirectory() as cache, patch.object(catalog, "CACHE", Path(cache)), \
                patch.object(catalog, "SEARCH_RESPONSES", {}), \
                patch.object(catalog, "_download_json", side_effect=read) as request, \
                patch.object(catalog.time, "time", return_value=500) as clock:
            search = lambda name: catalog.public_json("/v0/search/subjects", {"keyword": name})[0]
            first = search("罗小黑战记")
            second = search("时光代理人")
            self.assertEqual(search("罗小黑战记"), first)
            self.assertNotEqual(first, second)
            self.assertEqual(request.call_count, 2)
            clock.return_value += catalog.SEARCH_RESPONSE_TTL + 1
            self.assertEqual(search("罗小黑战记"), first)
            self.assertEqual(request.call_count, 3)
            self.assertEqual(len(catalog.SEARCH_RESPONSES), 1)
            self.assertEqual(list(Path(cache).iterdir()), [])

    def test_home_card_view_preserves_tags_and_excludes_large_detail_fields(self):
        shelf = {'items': [{'id': 1, 'title': '甲', 'summary': '详细资料', 'tags': ['玄幻']},
                           {'id': 2, 'title': '乙', 'tags': ['音乐']}],
                 'stale': False, 'homeCollections': [{'id': 'recent', 'ids': [1]}]}
        with patch.object(catalog, 'featured_shelf', return_value=shelf):
            regular = catalog.query({'mode': ['featured'], 'view': ['home']})
            expanded = catalog.query({'mode': ['featured'], 'view': ['all'], 'fields': ['cards']})
            full = catalog.query({'mode': ['featured'], 'view': ['all']})
        self.assertEqual([row['id'] for row in regular['items']], [1])
        self.assertEqual([row['id'] for row in expanded['items']], [1, 2])
        self.assertEqual(expanded['items'][0]['tags'], ['玄幻'])
        self.assertNotIn('summary', expanded['items'][0])
        self.assertIn('summary', full['items'][0])
