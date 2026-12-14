from datetime import date
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from backend import catalog


class CatalogSearchOrderTests(unittest.TestCase):
    @staticmethod
    def subject(identifier, title, premiere='2017-01-01', collected=2):
        return {'id': identifier, 'name': title, 'date': premiere, 'collection_total': collected}

    def test_shared_cover_fields_keep_original_and_previews_distinct(self):
        subject = self.subject(1, '样例动画')
        subject['images'] = {
            'large': 'https://lain.bgm.tv/pic/cover/l/example.jpg',
            'common': 'https://lain.bgm.tv/pic/cover/c/example.jpg',
        }
        normalized = catalog.item(subject)
        self.assertEqual(normalized['image'], subject['images']['large'])
        self.assertEqual(normalized['thumbnail'], subject['images']['common'])

        del subject['images']['common']
        without_preview = catalog.item(subject)
        self.assertEqual(without_preview['image'], normalized['image'])
        self.assertEqual(without_preview['thumbnail'], '')

    def test_latest_and_heat_are_sorted_before_pagination(self):
        subjects = [self.subject(i, f'样例动画 第{i}季') for i in range(1, 21)]
        subjects += [self.subject(21, '样例动画 续篇', '2024-07-01', 20),
                     self.subject(22, '样例动画', '2000-01-01', 90),
                     self.subject(23, '同字误匹配', '2025-01-01', 900)]

        def read(path, body):
            self.assertEqual(body['sort'], 'match')
            args = parse_qs(urlsplit(path).query)
            offset, size = int(args['offset'][0]), int(args['limit'][0])
            return {'data': subjects[offset:offset + size], 'total': len(subjects)}, '2026-11-28', False

        params = {'mode': ['search'], 'q': ['样例动画']}
        with patch('backend.catalog.public_json', side_effect=read):
            latest = catalog.query({**params, 'sort': ['latest']})
            second = catalog.query({**params, 'sort': ['latest'], 'page': ['2']})
            hot = catalog.query({**params, 'sort': ['heat']})
            recommended = catalog.query({**params, 'sort': ['recommended']})
        self.assertEqual(latest['items'][0]['id'], 21)
        self.assertEqual(latest['total'], 22)
        self.assertTrue(latest['more'])
        self.assertFalse(second['more'])
        self.assertFalse({row['id'] for row in latest['items']} & {row['id'] for row in second['items']})
        self.assertEqual([row['id'] for row in hot['items'][:2]], [22, 21])
        self.assertEqual([row['id'] for row in recommended['items'][:2]], [22, 21])
        self.assertNotIn(22, [row['id'] for row in latest['items']])
        self.assertEqual({row['id'] for row in latest['matchingWorks']}, set(range(1, 23)))
        self.assertEqual(latest['matchingWorks'], second['matchingWorks'])
        self.assertTrue(all('summary' not in row and 'image' not in row for row in latest['matchingWorks']))

    def test_identical_public_titles_do_not_resolve_to_one_work_automatically(self):
        rows = [self.subject(1, '样例动画'), self.subject(2, '样例动画'), self.subject(3, '样例动画第二季')]
        with patch('backend.catalog.public_json', return_value=({'data': rows, 'total': 3}, '2026-11-28', False)):
            result = catalog.query({'mode': ['search'], 'sort': ['recommended'], 'q': ['样例动画']})
        self.assertEqual(result['total'], 3)
        self.assertEqual(result['matchingWorks'], [])

    def test_subtitle_and_latest_known_premiere(self):
        rows = [catalog.item(self.subject(*args)) for args in (
            (1, '样例动画', '2017-01-01'),
            (2, '样例动画剧场版 再会', '2024-11-22'),
            (3, '样例动画剧场版 再会 后篇', '2028-01-01'),
            (4, '样例动画剧场版 再会 特别篇', None),
        )]
        for keyword in ('样例动画 再会', '样例动画再会'):
            with self.subTest(keyword=keyword):
                results, approximate = catalog.search_order(rows, keyword, 'latest', date(2026, 11, 28))
                self.assertEqual([row['id'] for row in results], [2, 3, 4])
                self.assertFalse(approximate)

    def test_later_source_failure_keeps_readable_rows_and_marks_incomplete(self):
        batch = {'data': [self.subject(i, '样例动画') for i in range(1, 21)], 'total': 25}
        with patch('backend.catalog.public_json', side_effect=[
            (batch, '2026-11-28', False), ValueError('source unavailable'),
        ]):
            result = catalog.query({'mode': ['search'], 'sort': ['latest'], 'q': ['样例动画']})
        self.assertTrue(result['incomplete'])
        self.assertEqual(result['total'], 20)

    def test_offline_search_finds_local_editions_and_does_not_return_unrelated_cards(self):
        shelf = {'items': [
            {'id': 31, 'title': '罗小黑战记', 'original': '罗小黑战记', 'date': '2019-09-07', 'tags': ['奇幻']},
            {'id': 32, 'title': '罗小黑战记2', 'date': '2025-07-18', 'tags': ['冒险']},
            {'id': 33, 'title': '另一部动画', 'date': '2026-01-01'},
        ], 'fetchedAt': '2026-11-28'}
        with patch('backend.catalog.public_json', side_effect=ValueError('source unavailable')), \
             patch('backend.catalog.local_shelf', return_value=shelf):
            params = {'mode': ['search'], 'q': ['罗小黑战记'], 'page': ['3']}
            available = catalog.query({**params, 'sort': ['latest']})
            self.assertTrue(available['localFallback'])
            self.assertTrue(available['incomplete'])
            self.assertEqual(available['page'], 1)
            self.assertEqual([row['id'] for row in available['items']], [32, 31])
            filtered = catalog.query({**params, 'tag': ['奇幻']})
            self.assertEqual([row['id'] for row in filtered['items']], [31])
            with self.assertRaisesRegex(ValueError, 'source unavailable'):
                catalog.query({**params, 'q': ['未收录作品']})

    def test_offline_work_details_use_the_same_verified_subject_id(self):
        shelf = {'items': [{'id': 31, 'title': '罗小黑战记', 'summary': '站内资料'}], 'fetchedAt': '2026-11-28'}
        with patch('backend.catalog.public_json', side_effect=ValueError('source unavailable')), \
             patch('backend.catalog.local_shelf', return_value=shelf):
            details = catalog.detail('31')
            self.assertTrue(details['localFallback'])
            self.assertTrue(details['stale'])
            self.assertEqual(details['item']['summary'], '站内资料')
            self.assertEqual(details['item']['facts'], [])
            with self.assertRaisesRegex(ValueError, 'source unavailable'):
                catalog.detail('32')
            with self.assertRaisesRegex(ValueError, 'source unavailable'):
                catalog.detail('31', cast=True)

    def test_public_titles_with_aliases_punctuation_and_unrelated_provider_hits(self):
        cases = (
            ("你的名字", 160209, "你的名字。", "君の名は。", "我想记住你的名字"),
            ("君の名は", 160209, "你的名字。", "君の名は。", "思い出した君の名は"),
            ("Fate/stay night", 884, "命运之夜", "Fate/stay night", "Fate/Grand Order"),
            ("海贼王", 975, "航海王", "ONE PIECE", "海底总动员"),
            ("时光代理人 英都篇", 443730, "时光代理人 英都篇", "时光代理人 英都篇", "时光代理人"),
        )
        for keyword, identifier, title, original, other in cases:
            with self.subTest(keyword=keyword):
                exact = catalog.item({**self.subject(identifier, original), "name_cn": title})
                broad = catalog.item(self.subject(1, other, collected=800))
                for order in ("recommended", "latest", "heat"):
                    rows, approximate = catalog.search_order([broad, exact], keyword, order, date(2026, 11, 28))
                    self.assertEqual(rows[0]["id"], identifier)
                    self.assertFalse(approximate)
