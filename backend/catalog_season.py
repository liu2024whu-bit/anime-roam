"""Combine the weekly catalogue with dated episodes from the streaming listings."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from itertools import zip_longest

from .catalog_heat import SHANGHAI
from .catalog_tvmaze import STREAMING_URL


WEEKDAYS = ('周一', '周二', '周三', '周四', '周五', '周六', '周日')
DOMESTIC_TAGS = {'中国', '中国大陆', '国产动画', '国漫'}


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


def combine(catalog, broadcasts, key):
    # A platform season can reuse a catalogue entry when the title identifies it uniquely.
    matches = {}
    for items in catalog.values():
        for row in items:
            for title in (row['title'], row.get('original'), *row.get('aliases', ())):
                if title and (name := key(title)):
                    matches.setdefault(name, {})[row['id']] = row
    episode_days, platform_ids = {}, set()
    for day, items in broadcasts.items():
        distinct = {}
        identities = {}
        for row in items:
            name = key(row['title'])
            identities.setdefault(name, {}).setdefault(row['broadcast']['platform'], set()).add(row['id'])
        for row in items:
            name = key(row['title'])
            candidates = matches.get(name, {})
            match = next(iter(candidates.values())) if len(candidates) == 1 else None
            unambiguous = bool(name) and all(len(ids) == 1 for ids in identities[name].values())
            if match:
                platform_ids.add(match['id'])
                row = {**match, 'domestic': True, 'broadcast': row['broadcast'], 'image': match['image'] or row['image']}
            identity = ('title', name) if unambiguous else ('id', row['id'])
            first = distinct.setdefault(identity, {**row, 'broadcasts': []})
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
        domestic = [*episode_days.get(day, ()), *(row for row in catalog_rows if row.get('domestic'))]
        shared = (row for row in catalog_rows if not row.get('domestic'))
        items = [row for pair in zip_longest(domestic, shared) for row in pair if row is not None]
        days.append({'day': day, 'name': name, 'items': items})
    return days


def season_week(reader, convert, key, *, today=None, refresh=False):
    today = today or datetime.now(SHANGHAI).date()
    week = today - timedelta(days=today.weekday())
    ttl = 60 if refresh else 3600

    def read(path, adapt):
        try:
            data, stamp, stale = reader(path, ttl=ttl)
            return adapt(data), stamp, 'stale' if stale else 'ok'
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            return {}, '', 'unavailable'

    with ThreadPoolExecutor(max_workers=5) as pool:
        bgm = pool.submit(read, '/calendar', lambda data: bangumi_days(data, convert))
        streaming = [pool.submit(read, STREAMING_URL + (week + timedelta(days=offset)).isoformat(), list)
                     for offset in range(7)]
        catalog, bgm_stamp, bgm_status = bgm.result()
        platform_days = [request.result() for request in streaming]
    broadcasts, stamps = {}, [bgm_stamp]
    platform_states = set()
    for day, (rows, stamp, status) in enumerate(platform_days, 1):
        if rows:
            broadcasts.setdefault(day, []).extend(rows)
        stamps.append(stamp)
        platform_states.add(status)
    if not catalog and not broadcasts and platform_states == {'unavailable'}:
        raise ValueError('暂时读不到新番时间表，可以稍后更新。')
    days = combine(catalog, broadcasts, key)
    return {
        'weekOf': week.isoformat(),
        'days': days,
        'items': [row for day in days for row in day['items']],
        'fetchedAt': max(stamps),
        'sources': {'bangumi': bgm_status,
                    'tvmaze': 'partial' if 'unavailable' in platform_states and len(platform_states) > 1
                    else ('stale' if 'stale' in platform_states else next(iter(platform_states)))},
        'source': 'Bangumi · TVmaze',
        'stale': 'stale' in platform_states or bgm_status == 'stale',
    }
