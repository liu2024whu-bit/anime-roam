from datetime import date, datetime, timedelta
from unittest import TestCase
from unittest.mock import patch

from backend import catalog
from backend.catalog_season import CALENDAR_PATH, season_week
from backend.catalog_tvmaze import STREAMING_URL, streaming_releases


MONDAY = date(2026, 11, 30)
STAMP = '2026-12-01T06:00:00+00:00'


def listing(day, *items):
    return {'weekday': {'id': day}, 'items': list(items)}


def subject(identifier, title, **fields):
    return {'id': identifier, 'name': title, **fields}


def airing(identifier, title, day=MONDAY, *, channel='Tencent QQ', site=None, **fields):
    return {'id': identifier * 10, 'name': 'Episode 8', 'airtime': '10:00', 'airdate': day.isoformat(),
            'type': 'regular', '_embedded': {'show': {'id': identifier, 'name': title,
            'webChannel': {'name': channel}, 'type': 'Animation', 'language': 'Chinese',
            'officialSite': site}}, **fields}


def sample_catalog(day_rows, release_days, *, stale=(), refresh=False, calendar_stamp=STAMP):
    def read(path, ttl):
        assert ttl == (60 if refresh else 3600)
        if path.startswith(STREAMING_URL):
            day = date.fromisoformat(path.removeprefix(STREAMING_URL))
            rows = release_days.get(day, [])
            if rows is None:
                raise ValueError('平台排期暂时不可用')
            return streaming_releases(rows, day.isoformat()), STAMP, day in stale
        return day_rows, calendar_stamp, CALENDAR_PATH in stale

    return season_week(read, catalog.item, catalog.search_key, today=MONDAY, refresh=refresh)


class ScheduleTests(TestCase):
    def test_previous_week_calendar_does_not_relabel_finished_shows(self):
        bgm = [listing(1, subject(10, '上周完结作品'))]
        for stamp in ('2026-11-29T15:59:59Z', '2026-11-30T09:00:00', '', 'invalid'):
            with self.subTest(stamp=stamp):
                current = airing(202, '本周节目')
                result = sample_catalog(bgm, {MONDAY: [current]}, calendar_stamp=stamp, stale=[CALENDAR_PATH])
                self.assertEqual([item['title'] for item in result['items']], ['本周节目'])
                self.assertEqual(result['sources']['bangumi'], 'outdated')
                self.assertEqual(result['fetchedAt'], STAMP)
                self.assertFalse(result['stale'])

    def test_same_week_cache_at_shanghai_midnight_is_still_usable(self):
        result = sample_catalog([listing(1, subject(10, '本周节目'))], {},
                                calendar_stamp='2026-11-29T16:00:00Z', stale=[CALENDAR_PATH])
        self.assertEqual(result['sources']['bangumi'], 'stale')
        self.assertEqual([item['id'] for item in result['items']], [10])

    def test_calendar_expires_at_monday_even_with_time_left_on_ttl(self):
        class Monday(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2026, 11, 30, 0, 0, tzinfo=tz)
        cached = {'time': 100, 'fetchedAt': '2026-11-29T15:59:59Z', 'data': []}
        with patch('backend.catalog_season.datetime', Monday), patch.object(catalog.time, 'time', return_value=101):
            self.assertFalse(catalog._fresh(cached, 3600, CALENDAR_PATH))
            self.assertTrue(catalog._fresh(cached, 3600, '/v0/subjects/10'))

    def test_verified_dates_keep_bangumi_collection_id_and_merge_platforms(self):
        bgm = [listing(1, subject(10, '夜行记'), subject(11, '其余动画'))]
        wednesday = MONDAY + timedelta(days=2)
        data = sample_catalog(bgm, {wednesday: [
            airing(111, '夜行记', wednesday, site='https://v.qq.com/x/cover/title/older.html?track=test'),
            airing(222, '夜行记', wednesday, channel='Bilibili', site='https://www.bilibili.com/bangumi/media/md22/'),
        ]}, refresh=True)
        self.assertEqual(data['weekOf'], MONDAY.isoformat())
        self.assertEqual([item['id'] for item in data['days'][0]['items']], [11])
        entry, = data['days'][2]['items']
        self.assertEqual(entry['id'], 10)
        self.assertTrue(entry['domestic'])
        self.assertEqual([(row['platform'], row['url']) for row in entry['broadcasts']], [
            ('tencent', 'https://v.qq.com/x/cover/title.html'),
            ('bilibili', 'https://www.bilibili.com/bangumi/media/md22/'),
        ])

    def test_domestic_and_other_shows_stay_in_same_listing(self):
        bgm = [listing(1, subject(10, '未标地区'), subject(12, '已有国家标签', meta_tags=['中国']))]
        first = airing(440, '海边的小镇')
        second = airing(445, '山间小剧场', channel='iQIYI', site='https://www.iqiyi.com/a_id.html')
        wrong_date = airing(446, '上周节目', MONDAY - timedelta(days=7))
        data = sample_catalog(bgm, {MONDAY: [first, second, first, wrong_date]})
        rows = data['days'][0]['items']
        self.assertEqual([row['id'] for row in rows], ['tvmaze-440', 10, 'tvmaze-445', 12])
        self.assertTrue(rows[3]['domestic'])

    def test_platform_work_retains_recognized_genres_for_recommendations(self):
        first = airing(440, '海边的小镇')
        first['_embedded']['show']['genres'] = ['Fantasy', 'Science-Fiction', 'Fantasy', {}, 'Other']
        second = airing(445, '山间小剧场', channel='iQIYI')
        second['_embedded']['show']['genres'] = 'Music'
        rows = sample_catalog(None, {MONDAY: [first, second]})['days'][0]['items']
        self.assertEqual({row['id']: row['tags'] for row in rows}, {
            'tvmaze-440': ['奇幻', '科幻'], 'tvmaze-445': [],
        })

    def test_partial_week_and_stale_day_preserve_successful_sources(self):
        bgm = [listing(1, subject(10, '周一节目'))]
        tuesday = MONDAY + timedelta(days=1)
        data = sample_catalog(bgm, {MONDAY: None, tuesday: [airing(340, '周二节目', tuesday)]}, stale=[tuesday])
        self.assertEqual(data['sources'], {'bangumi': 'ok', 'tvmaze': 'partial'})
        self.assertTrue(data['stale'])
        self.assertEqual([row['id'] for row in data['items']], [10, 'tvmaze-340'])

    def test_bangumi_failure_still_leaves_schedule_with_official_links(self):
        saturday = MONDAY + timedelta(days=5)
        data = sample_catalog(None, {saturday: [
            airing(202, '周六节目', saturday, channel='Youku', site='https://v.youku.com/v_show/id_demo.html'),
        ]})
        self.assertEqual(data['sources'], {'bangumi': 'unavailable', 'tvmaze': 'ok'})
        self.assertEqual(data['days'][5]['items'][0]['broadcast']['url'], 'https://v.youku.com/v_show/id_demo.html')

    def test_exact_episode_date_only_deduplicates_releases_and_preserves_unknown_time(self):
        first = airing(94914, 'The Guardian of Daxia', airtime='', airstamp='2026-11-30T12:00:00+00:00')
        first['_embedded']['show']['language'] = None
        second = {**first, 'id': 2, 'name': 'Episode 9'}
        imported = airing(33, 'Imported', channel='Youku')
        imported['_embedded']['show']['language'] = 'Japanese'
        row, = streaming_releases([first, second, first, imported], MONDAY.isoformat())
        self.assertEqual(row['title'], '大夏守墓人')
        self.assertEqual(row['broadcast']['time'], '')
        self.assertEqual(row['broadcast']['episode'], '更新 2 集')
        self.assertEqual(row['broadcast']['url'], 'https://www.tvmaze.com/shows/94914')

    def test_verified_editions_merge_and_resolve_their_own_subjects(self):
        friday = MONDAY + timedelta(days=4)
        bgm = [listing(5, subject(593863, '罗小黑战记 学前篇'), subject(21, '其他动画'))]
        data = sample_catalog(bgm, {friday: [
            airing(7750, 'The Legend of Luoxiaohei', friday, channel='Bilibili', airtime='', season=3,
                   name='Episode 6', site='https://www.bilibili.com/bangumi/media/md1733/'),
            airing(69998, 'Cang Yuan Tu', friday, channel='Youku', season=3),
        ]})
        rows = {row['id']: row for row in data['days'][4]['items']}
        self.assertEqual(set(rows), {21, 593863, 575244})
        self.assertEqual(rows[593863]['broadcast']['episode'], '第6集')
        self.assertEqual(rows[593863]['broadcast']['time'], '12:00')
        self.assertEqual(rows[575244]['title'], '沧元图 第三季')
        self.assertEqual(rows[575244]['url'], 'https://bgm.tv/subject/575244')

    def test_cached_release_matches_only_inside_the_verified_edition(self):
        friday = MONDAY + timedelta(days=4)
        saturday = friday + timedelta(days=1)
        first = airing(7750, 'The Legend of Luoxiaohei', friday, channel='Bilibili', airtime='')
        other = airing(7750, 'The Legend of Luoxiaohei', saturday, channel='Bilibili', airtime='', season=4)
        data = sample_catalog([], {friday: [first], saturday: [other]})
        self.assertEqual(data['days'][4]['items'][0]['id'], 593863)
        self.assertEqual(data['days'][5]['items'][0]['id'], 'tvmaze-7750')

    def test_matching_name_does_not_collapse_two_different_shows_from_the_same_platform(self):
        bgm = [listing(1, subject(900, '同名节目'))]
        data = sample_catalog(bgm, {MONDAY: [airing(901, '同名节目'), airing(902, '同名节目')]})
        self.assertEqual({row['id'] for row in data['days'][0]['items']}, {900, 'tvmaze-901', 'tvmaze-902'})
