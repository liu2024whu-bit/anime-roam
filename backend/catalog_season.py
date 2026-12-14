"""Combine the weekly catalogue with dated episodes from the streaming listings."""
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import date, datetime, timedelta
from itertools import zip_longest
import re
from threading import Lock
from time import monotonic

from .catalog_bilibili import CHANNELS, WEEK_PATH
from .catalog_heat import SHANGHAI
from .catalog_tvmaze import STREAMING_URL


WEEKDAYS = ('周一', '周二', '周三', '周四', '周五', '周六', '周日')
DOMESTIC_TAGS = {'中国', '中国大陆', '国产动画', '国漫'}
CALENDAR_PATH = '/calendar'


def broadcast_week(today=None):
    today = today or datetime.now(SHANGHAI).date()
    return today - timedelta(days=today.weekday())


def same_broadcast_week(stamp, week=None):
    # Bangumi only supplies weekdays. A Sunday cache cannot describe next Monday.
    try:
        fetched = datetime.fromisoformat(stamp.replace('Z', '+00:00'))
        return fetched.tzinfo is not None and broadcast_week(fetched.astimezone(SHANGHAI).date()) == (week or broadcast_week())
    except (AttributeError, TypeError, ValueError, OverflowError):
        return False

# Broad streaming entries can span several catalogue titles. These links are
# scoped to the published edition and also repair cached rows made before
# the streaming season number was recorded.
VERIFIED_EDITIONS = {
    'tvmaze-7750': [{
        'season': 3, 'subject': 593863, 'title': '罗小黑战记 学前篇',
        'start': date(2026, 10, 30), 'end': date(2026, 12, 4),
        'airtime': '12:00', 'weekday': 4, 'source': 'https://www.bilibili.com/video/BV1Ssau6fEff/',
    }],
    'tvmaze-69998': [{
        'season': 3, 'subject': 575244, 'title': '沧元图 第三季',
        'start': date(2026, 4, 3), 'verified_through': date(2026, 12, 18),
    }],
}


def match_edition(row, day):
    season = row.get('season')
    for edition in VERIFIED_EDITIONS.get(row['id'], ()):
        end = edition.get('end')
        if season is None:
            end = end or edition.get('verified_through')
            if end is None:
                continue
        elif season != edition['season']:
            continue
        if day < edition['start'] or end is not None and day > end:
            continue
        release = row['broadcast']
        if not release.get('time') and edition.get('airtime') and day.weekday() == edition['weekday']:
            release = {**release, 'time': edition['airtime'], 'timeSource': edition['source']}
        return {**row, 'title': edition['title'], 'subject': edition['subject'],
                'date': edition['start'].isoformat(), 'broadcast': release}
    return row


def bangumi_days(data, convert):
    if not isinstance(data, list):
        raise ValueError('Bangumi 放送表格式有变')
    days = {}
    for entry in data:
        if not isinstance(entry, dict) or not isinstance(entry.get('weekday'), dict):
            continue
        day, subjects = entry['weekday'].get('id'), entry.get('items')
        if type(day) is not int or not 1 <= day <= 7 or not isinstance(subjects, list):
            continue
        rows = days.setdefault(day, [])
        for subject in subjects:
            if (not isinstance(subject, dict) or type(subject.get('id')) is not int or
                    subject['id'] < 1 or subject.get('nsfw')):
                continue
            try:
                row = convert(subject)
            except (AttributeError, KeyError, TypeError, ValueError):
                continue
            tags = subject.get('meta_tags')
            if DOMESTIC_TAGS.intersection(row['tags']) or (isinstance(tags, list) and any(
                    isinstance(tag, str) and tag in DOMESTIC_TAGS for tag in tags)):
                row['domestic'] = True
            if row['title']:
                rows.append(row)
    if not days:
        raise ValueError('暂时读不到 Bangumi 放送表')
    return days


def _same_release(official, alternative, key):
    left, right = official['broadcast'], alternative['broadcast']
    if left['url'].rstrip('/') == right['url'].rstrip('/'):
        return True
    # 平台目录和剧集库可能分别用 ss 和 md 编号。仅在同日、同集、同时间时允许副标题差异。
    if not left.get('time') or left['time'] != right.get('time'):
        return False
    episode = re.fullmatch(r'第(\d+)[话集]', left['episode'])
    if not episode or right['episode'] != f'第{episode[1]}集':
        return False
    title, other = key(official['title']), key(alternative['title'])
    return title == other or (len(title) >= 4 and other.startswith(title + '之'))


def _prioritize_official(items, key):
    official = {row['id']: row for row in items if row['id'].startswith('bili-')}
    remaining = []
    for row in items:
        if row['id'] in official:
            continue
        if row['broadcast']['platform'] == 'bilibili':
            matches = [entry for entry in official.values() if _same_release(entry, row, key)]
            if len(matches) == 1:
                first, = matches
                official[first['id']] = {**row, **first, 'alternateIds': [row['id']]}
                continue
        remaining.append(row)
    return [*official.values(), *remaining]


def combine(catalog, broadcasts, key):
    # A platform season can reuse a catalogue entry when the title identifies it uniquely.
    matches, by_id = {}, {}
    for items in catalog.values():
        for row in items:
            by_id[row['id']] = row
            for title in (row['title'], row.get('original'), *row.get('aliases', ())):
                if title and (name := key(title)):
                    matches.setdefault(name, {})[row['id']] = row
    episode_days, platform_ids = {}, set()
    for day, items in broadcasts.items():
        items = _prioritize_official(items, key)
        distinct = {}
        identities = {}
        for row in items:
            name = key(row['title'])
            identities.setdefault(name, {}).setdefault(row['broadcast']['platform'], set()).add(row['id'])
        for row in items:
            name = key(row['title'])
            candidates = matches.get(name, {})
            aliases = [row['id'], *row.get('alternateIds', ())]
            subject = row.get('subject')
            unambiguous = bool(name) and all(len(ids) == 1 for ids in identities[name].values())
            match = by_id.get(subject)
            if not subject and unambiguous and len(candidates) == 1:
                match = next(iter(candidates.values()))
            if match:
                direct = row['id'].startswith('bili-') and row.get('image')
                row = {**match, 'domestic': row.get('domestic', False), 'broadcast': row['broadcast'],
                       'image': direct or match['image'] or row['image'],
                       'thumbnail': row.get('thumbnail') if direct else match.get('thumbnail')}
            elif subject:
                row = {**row, 'id': subject, 'url': f'https://bgm.tv/subject/{subject}'}
            if match or subject:
                platform_ids.add(row['id'])
                identity = ('subject', row['id'])
            elif unambiguous and len(candidates) < 2:
                identity = ('title', name)
            else:
                identity = ('id', row['id'])
            first = distinct.setdefault(identity, {**row, 'alternateIds': [], 'broadcasts': []})
            first['alternateIds'].extend(code for code in aliases if code != first['id'])
            release = row['broadcast']
            if all(old['platform'] != release['platform'] for old in first['broadcasts']):
                first['broadcasts'].append(release)
        episode_days[day] = sorted(distinct.values(), key=lambda row: row['broadcast']['time'] or '99:00')
    days = []
    for day, name in enumerate(WEEKDAYS, 1):
        catalog_rows = sorted(
            (row for row in catalog.get(day, ()) if row['id'] not in platform_ids),
            key=lambda row: -(row.get('collected') or 0),
        )
        combined = [*episode_days.get(day, ()), *catalog_rows]
        domestic = (row for row in combined if row.get('domestic'))
        shared = (row for row in combined if not row.get('domestic'))
        items = [row for pair in zip_longest(domestic, shared) for row in pair if row is not None]
        days.append({'day': day, 'name': name, 'items': items})
    return days


class WeeklyReads:
    """所有访客共享本周请求。先送达能显示的排期，余下来源独立补齐。"""

    def __init__(self, first=4.5, grace=0.22):
        self.pool = ThreadPoolExecutor(max_workers=6, thread_name_prefix='week')
        self.lock = Lock()
        self.tasks = {}
        self.first = first
        self.grace = grace

    def collect(self, week, read, paths):
        with self.lock:
            now = monotonic()
            for path in list(self.tasks):
                previous, started, task = self.tasks[path]
                if previous != week or (task.done() and now - started >= 30):
                    del self.tasks[path]
            for path in paths:
                if path not in self.tasks:
                    self.tasks[path] = week, now, self.pool.submit(read, path)
            tasks = {path: self.tasks[path][2] for path in paths}

        deadline = monotonic() + self.first
        remaining = set(tasks.values())
        while remaining:
            done, remaining = wait(remaining, timeout=max(0, deadline - monotonic()), return_when=FIRST_COMPLETED)
            if not done:
                break
            if any(any(task.result()[0].values()) for task in done):
                if remaining:
                    wait(remaining, timeout=self.grace)
                break
        return {path: task.result() if task.done() else ({}, '', 'pending') for path, task in tasks.items()}


def _source_state(states):
    if 'pending' in states:
        return 'pending'
    if 'unavailable' in states:
        return 'partial' if len(states) > 1 else 'unavailable'
    return 'stale' if 'stale' in states else 'ok'


def _validated_rows(rows):
    if not isinstance(rows, list):
        raise ValueError('排期格式有误')
    valid = [row for row in rows if isinstance(row, dict) and isinstance(row.get('id'), str)
             and isinstance(row.get('title'), str) and row['title'] and isinstance(row.get('image'), str)
             and isinstance(row.get('broadcast'), dict) and all(isinstance(row['broadcast'].get(field), str)
             for field in ('time', 'platform', 'episode', 'url'))]
    if rows and not valid:
        raise ValueError('排期缺少播出信息')
    return valid


def season_week(reader, convert, key, *, today=None, refresh=False, queue=None):
    today = today or datetime.now(SHANGHAI).date()
    week = broadcast_week(today)
    ttl = 60 if refresh else 3600
    channels = [f'{WEEK_PATH}{kind}/{week.isoformat()}' for kind in CHANNELS]
    dates = {STREAMING_URL + (week + timedelta(days=(today.weekday() + i) % 7)).isoformat():
             (today.weekday() + i) % 7 + 1 for i in range(7)}

    def read(path):
        try:
            data, stamp, stale = reader(path, ttl=ttl)
            if path == CALENDAR_PATH:
                if not same_broadcast_week(stamp, week):
                    return {}, '', 'outdated'
                days = bangumi_days(data, convert)
            elif path in dates:
                day = dates[path]
                days = {day: [match_edition(row, week + timedelta(days=day-1)) for row in _validated_rows(data)]}
            else:
                days = {int(day): _validated_rows(rows) for day, rows in data.items() if 1 <= int(day) <= 7}
                if not days:
                    raise ValueError('本周日期不匹配')
            return days, stamp, 'stale' if stale else 'ok'
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return {}, '', 'unavailable'

    paths = [*channels, CALENDAR_PATH, *dates]
    results = queue.collect(week, read, paths) if queue else {path: read(path) for path in paths}
    catalog, _, bgm_status = results[CALENDAR_PATH]
    broadcasts = {}
    for path in (*channels, *dates):
        for day, rows in results[path][0].items():
            if rows:
                broadcasts.setdefault(day, []).extend(rows)
    states = {result[2] for result in results.values()}
    sources = {'bangumi': bgm_status, 'tvmaze': _source_state({results[path][2] for path in dates})}
    bili = _source_state({results[path][2] for path in channels})
    if bili != 'unavailable':
        sources['bilibili'] = bili
    if not catalog and not broadcasts and states <= {'unavailable', 'outdated'}:
        raise ValueError('暂时读不到新番时间表，可以稍后更新。')
    days = combine(catalog, broadcasts, key)
    labels = [('bilibili', '哔哩哔哩'), ('bangumi', 'Bangumi'), ('tvmaze', 'TVmaze')]
    return {
        'weekOf': week.isoformat(),
        'days': days,
        'items': [row for day in days for row in day['items']],
        'fetchedAt': max(stamp for _, stamp, _ in results.values()),
        'sources': sources,
        'source': ' · '.join(label for site, label in labels if sources.get(site) in {'ok', 'partial', 'stale'}),
        'loadingMore': 'pending' in states,
        'incomplete': bool(states - {'ok'}),
        'stale': 'stale' in states,
    }
